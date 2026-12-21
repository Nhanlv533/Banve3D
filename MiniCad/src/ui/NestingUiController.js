// NestingUiController.js — Giao diện MiniDraw Nesting 2D phong cách KSU Dark Studio
// Hiển thị toàn bộ các nhóm vật liệu & tờ ván trên 1 Canvas 2D tối vô tận (Zoom/Pan mượt, Double-click soi từng tờ)
// Tích hợp đầy đủ: 5 Tab icon trái • Stepper (- val +) • Switch xanh lá • Tìm kiếm trực tiếp • Xuất DXF (Aspire/N2G) • BOM Excel • Tem 60×40 QR

import { runProjectNesting } from '../core/NestingEngine.js';
import {
  buildSheetDXF,
  buildBomCSV,
  buildLabels60x40HTML,
  renderStandardLabelCardHTML,
  STANDARD_LABEL_CSS,
} from '../core/ProductionExporters.js';
import {
  DEFAULT_WORKSHOP_POSTS,
  DEFAULT_NC_SETTINGS,
  buildSheetNC,
  buildAllSheetsNC,
} from '../core/NcGcodeExporter.js';

export class NestingUiController {
  constructor(app) {
    this.app = app;
    this.cfg = {
      sheetW: 1220,
      sheetH: 2440,
      kerfMm: 5,
      marginMm: 3,
      doubleSideMarginMm: 3,
      skipHidden: true,
      splitDoubleSided: false,
      lockGrain: true,
      subtractEdgeBand: true,
      selectedOnly: false,
      packCorner: 'bottom-left',
      sortOrder: 'area',
    };

    this.activeTab = 'nest'; // 'nest' | 'nc' | 'dxf' | 'labels' | 'bom' | 'settings'
    this.ncPosts = JSON.parse(JSON.stringify(DEFAULT_WORKSHOP_POSTS));
    this.ncCfg = { ...DEFAULT_NC_SETTINGS };
    this._loadPersistedNcConfig();
    this.showPanelNames = false; // Mặc định tắt tên tấm (chỉ hiện ID); bật switch "Tên tấm" mới hiện đầy đủ tên!
    this.showLayerColors = true;
    this.showListDrawer = false;
    this.sidebarCollapsed = false;
    this.searchQuery = '';

    this.result = null;
    this.sheetLayouts = []; // [{ sheet, wx, wy, rowLabel, rowColor }]
    this.selectedSheet = null;
    this.selectedItem = null;
    this.projectName = 'MiniDraw';
    this.dxfSelectedSheets = new Set();
    this.labelsDiagramMode = false;
    this.labelSelectedIds = new Set();
    this.labelOpts = {
      widthMm: 60,
      heightMm: 40,
      showQr: true,
      showMaterial: true,
      showThk: true,
      showNote: true,
      showIndex: true,
      shopName: 'Nội Thất Đại An',
      shopPhone: '',
    };

    // Camera 2D cho Infinite Dark Canvas (tọa độ thế giới mm)
    this.zoom = 0.25;
    this.panX = 220;
    this.panY = 80;
    this._dragging = false;
    this._dragMoved = false;
    this._dragStart = null;

    this.modalEl = null;
    this.minDockEl = null;
    this.isMinimized = false;
    this.isMaximized = false;
    this.canvasEl = null;
    this.ctx = null;
    this._ensureModalDom();
  }

  _ensureModalDom() {
    const old = document.getElementById('nesting-modal');
    if (old) old.remove();

    const wrap = document.createElement('div');
    wrap.id = 'nesting-modal';
    wrap.className = 'ksu-overlay';
    wrap.style.display = 'none';
    wrap.innerHTML = `
      <!-- THANH TIÊU ĐỀ CỬA SỔ NỔI KÉO DI CHUYỂN ĐƯỢC (ĐỂ XEM ĐỒNG THỜI BẢN VẼ 3D BÊN TRÁI + KSU BÊN PHẢI) -->
      <div id="ksu-win-bar" class="ksu-win-bar" title="Kéo thanh này để di chuyển cửa sổ Nesting">
        <div class="ksu-win-title">
          <span class="ksu-win-dot"></span>
          <strong>MiniDraw Nesting 2D</strong>
          <span class="ksu-win-sub">— Đồng bộ trực tiếp với bản vẽ 3D</span>
        </div>
        <div class="ksu-win-ctrls">
          <button id="ksu-btn-minimize" class="ksu-win-btn" title="Thu nhỏ cửa sổ Nesting">−</button>
          <button id="ksu-btn-maximize" class="ksu-win-btn" title="Phóng to toàn màn hình / Thu về cửa sổ nổi">□</button>
          <button id="ksu-btn-close" class="ksu-win-btn close" title="Đóng bảng KSU (vùng Nesting trên bản vẽ 3D vẫn giữ nguyên)">✕</button>
        </div>
      </div>
      <div class="ksu-shell">
        <!-- CỘT TRÁI PHONG CÁCH KSU DARK STUDIO -->
        <aside id="ksu-sidebar" class="ksu-sidebar">
          <div class="ksu-icon-tabs">
            <button class="ksu-itab active" data-ktab="nest" title="Xếp ván Nesting 2D">
              <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="11" y1="3" x2="11" y2="21"/><line x1="11" y1="12" x2="21" y2="12"/></svg>
            </button>
            <button class="ksu-itab" data-ktab="dxf" title="Xuất DXF chuẩn Aspire / N2G">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 15h8M8 12h5"/></svg>
            </button>
            <button class="ksu-itab" data-ktab="labels" title="In Tem Nhãn 60×40mm (QR)">
              <svg viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            </button>
            <button class="ksu-itab" data-ktab="bom" title="Thống kê BOM & Xuất Excel">
              <svg viewBox="0 0 24 24"><path d="M3 3v18h18"/><rect x="7" y="10" width="3" height="7"/><rect x="12" y="6" width="3" height="11"/><rect x="17" y="13" width="3" height="4"/></svg>
            </button>
            <button class="ksu-itab" data-ktab="settings" title="Tùy chọn nâng cao">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
          </div>

          <div id="ksu-tab-body" class="ksu-tab-body"></div>

          <div class="ksu-side-footer">
            <button id="ksu-btn-sync" class="ksu-foot-btn">Đồng bộ từ 3D</button>
          </div>
        </aside>

        <!-- KHUNG CHÍNH BÊN PHẢI -->
        <main class="ksu-main">
          <!-- THANH TRÊN CÙNG GỌN SẠCH -->
          <header class="ksu-topbar">
            <div class="ksu-tb-left">
              <button id="ksu-toggle-side" class="ksu-icon-btn" title="Ẩn/hiện cột cấu hình">◧</button>
              <div class="ksu-search-wrap">
                <span class="ksu-search-ic">🔍</span>
                <input id="ksu-search" type="text" placeholder="Tìm kiếm tên tấm hoặc #ID..." />
              </div>
            </div>
            <div class="ksu-tb-right">
              <span id="ksu-part-count" class="ksu-meta-txt">0 chi tiết</span>
              <span class="ksu-sep">|</span>
              <button id="ksu-btn-refresh" class="ksu-top-btn">Cập nhật</button>
              <button id="ksu-btn-drawer" class="ksu-top-btn">Danh sách</button>
              <button id="ksu-btn-diagram" class="ksu-top-btn" style="display:none;" title="Chuyển giữa Bảng lưới tem và Sơ đồ Nesting có tem từng tấm">Sơ đồ</button>
            </div>
          </header>

          <!-- KHÔNG GIAN CANVAS 2D TỐI VÔ TẬN + LƯỚI TEM IN + DRAWER DANH SÁCH -->
          <div class="ksu-stage-row">
            <div id="ksu-canvas-wrap" class="ksu-canvas-wrap">
              <canvas id="ksu-canvas"></canvas>
            </div>
            <div id="ksu-labels-grid" class="ksu-labels-grid" style="display:none;"></div>
            <aside id="ksu-list-drawer" class="ksu-drawer" style="display:none;">
              <div class="ksu-drawer-head">
                <strong>Danh sách tấm &amp; chi tiết</strong>
                <button id="ksu-drawer-close" class="ksu-icon-btn">✕</button>
              </div>
              <div id="ksu-drawer-body" class="ksu-drawer-body"></div>
            </aside>
          </div>

          <!-- THANH TRẠNG THÁI DƯỚI CÙNG KIỂU KSU -->
          <footer class="ksu-statusbar">
            <div id="ksu-status-msg" class="ksu-status-left">
              <span>⌄ Thông báo</span>
              <span id="ksu-notif-badge" class="ksu-notif-pill">0</span>
              <span id="ksu-inspector-txt" class="ksu-insp-inline">Lăn chuột Zoom • Kéo Pan • Double-click tờ ván để phóng to</span>
            </div>
            <div class="ksu-status-right">
              <label class="ksu-mini-tog"><span>Tên tấm</span><input id="ksu-tog-names" type="checkbox" class="ksu-switch" /></label>
              <span class="ksu-sep">|</span>
              <label class="ksu-mini-tog"><span>Màu layer</span><input id="ksu-tog-colors" type="checkbox" class="ksu-switch" checked /></label>
              <span class="ksu-sep">|</span>
              <span id="ksu-eff-txt" class="ksu-meta-txt">Tận dụng: 0%</span>
              <button id="ksu-btn-fit" class="ksu-icon-btn" title="Thu phóng vừa toàn bộ sơ đồ">[ ]</button>
            </div>
          </footer>
        </main>
      </div>
      <!-- 3 GÓC KÉO CO GIÃN KÍCH THƯỚC CỬA SỔ NỔI (NÉ GÓC PHẢI-TRÊN CÓ NÚT ĐÓNG X!) -->
      <div class="ksu-rh ksu-rh-nw" data-rh="nw" title="Kéo góc trên-trái để co giãn cửa sổ"></div>
      <div class="ksu-rh ksu-rh-sw" data-rh="sw" title="Kéo góc dưới-trái để co giãn cửa sổ"></div>
      <div class="ksu-rh ksu-rh-se" data-rh="se" title="Kéo góc dưới-phải để co giãn cửa sổ"></div>
    `;
    document.body.appendChild(wrap);
    this.modalEl = wrap;
    this.canvasEl = wrap.querySelector('#ksu-canvas');
    this.ctx = this.canvasEl.getContext('2d');

    // Thanh thu nhỏ nổi (Minimize Dock) góc dưới-phải khi thu nhỏ cửa sổ Nesting 2D
    const oldDock = document.getElementById('ksu-min-dock');
    if (oldDock) oldDock.remove();
    const dock = document.createElement('div');
    dock.id = 'ksu-min-dock';
    dock.className = 'ksu-min-dock';
    dock.style.display = 'none';
    dock.innerHTML = `
      <span class="ksu-dock-dot"></span>
      <span id="ksu-dock-title" class="ksu-dock-title">Nesting 2D</span>
      <button id="ksu-dock-restore" class="ksu-dock-btn primary" title="Mở lại cửa sổ Nesting 2D">◱ Mở lại</button>
      <button id="ksu-dock-close" class="ksu-dock-btn" title="Đóng hẳn Nesting 2D">✕</button>
    `;
    document.body.appendChild(dock);
    this.minDockEl = dock;

    if (!document.getElementById('md-std-label-style')) {
      const st = document.createElement('style');
      st.id = 'md-std-label-style';
      st.textContent = STANDARD_LABEL_CSS;
      document.head.appendChild(st);
    }
    this._renderSidebarTab();
    this._bindEvents();
  }

  _syncStageMode() {
    const m = this.modalEl;
    if (!m) return;
    const isLabels = this.activeTab === 'labels';
    const showGrid = isLabels && !this.labelsDiagramMode;
    const cvWrap = m.querySelector('#ksu-canvas-wrap');
    const lblGrid = m.querySelector('#ksu-labels-grid');
    const btnDiag = m.querySelector('#ksu-btn-diagram');
    if (cvWrap) cvWrap.style.display = showGrid ? 'none' : 'block';
    if (lblGrid) lblGrid.style.display = showGrid ? 'block' : 'none';
    if (btnDiag) {
      btnDiag.style.display = isLabels ? 'inline-flex' : 'none';
      btnDiag.classList.toggle('accent', this.labelsDiagramMode);
      btnDiag.textContent = this.labelsDiagramMode ? 'Bảng tem' : 'Sơ đồ';
    }
    if (showGrid) {
      this._renderLabelsGrid();
    } else {
      this._resizeCanvas();
      this.drawAllSheets();
    }
  }

  _renderLabelsGrid() {
    const gridEl = this.modalEl?.querySelector('#ksu-labels-grid');
    if (!gridEl) return;
    const sheets = (this.result?.sheets || []).filter((sh) => !sh.isFlipSheet);
    if (sheets.length === 0) {
      gridEl.innerHTML = `<div class="ksu-lbl-empty">Chưa có dữ liệu Nesting để hiển thị tem.</div>`;
      return;
    }
    if (this.labelSelectedIds.size === 0) {
      for (const sh of sheets) {
        for (const it of (sh.items || [])) {
          if (it.panel?.panelId != null) this.labelSelectedIds.add(it.panel.panelId);
        }
      }
    }
    const q = (this.searchQuery || '').trim().toLowerCase();
    const groups = new Map();
    for (const sh of sheets) {
      const gKey = `${sh.materialName || sh.tag || 'Mac_Dinh'} - ${sh.thkMm || 17.5}mm`;
      if (!groups.has(gKey)) groups.set(gKey, []);
      for (const it of (sh.items || [])) {
        const p = it.panel || {};
        if (q && !`${p.panelId} ${p.name} ${p.groupName || ''}`.toLowerCase().includes(q)) continue;
        groups.get(gKey).push({ sh, it });
      }
    }

    const htmlParts = [];
    let grpIdx = 0;
    const groupEntries = [];
    for (const [gName, list] of groups.entries()) {
      if (list.length === 0) continue;
      const gId = grpIdx++;
      const pids = list.map(({ it }) => it.panel?.panelId).filter((v) => v != null);
      const selInGrp = pids.filter((pid) => this.labelSelectedIds.has(pid)).length;
      const allSel = pids.length > 0 && selInGrp === pids.length;
      groupEntries.push({ gId, gName, list, pids, selInGrp, allSel });
      htmlParts.push(`
        <div class="ksu-lbl-group">
          <div class="ksu-lbl-group-head">
            <label class="ksu-lbl-grp-toggle" title="Chọn / bỏ chọn toàn bộ tem của nhóm màu này">
              <input type="checkbox" class="ksu-lbl-grp-chk" data-lbl-grp="${gId}" ${allSel ? 'checked' : ''} />
              <span>${gName}</span>
            </label>
            <small>${selInGrp}/${list.length} tem</small>
          </div>
          <div class="ksu-lbl-cards">
            ${list.map(({ sh, it }, idxInG) => {
              const pid = it.panel?.panelId;
              const sel = this.labelSelectedIds.has(pid);
              return `
                <div class="ksu-lbl-tile ${sel ? 'selected' : 'unselected'}" data-lbl-pid="${pid ?? ''}" data-lbl-g="${gId}" data-lbl-i="${idxInG}" title="Click chọn in • Click đúp để phóng to vừa cửa sổ">
                  ${renderStandardLabelCardHTML(sh, it, { ...this.labelOpts, projectName: this.projectName })}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `);
    }
    gridEl.innerHTML = htmlParts.join('') || `<div class="ksu-lbl-empty">Không có tem nào khớp tìm kiếm.</div>`;

    // Đặt trạng thái indeterminate cho các nhóm chỉ chọn 1 phần & gắn sự kiện tích chọn cả nhóm
    groupEntries.forEach((ge) => {
      const chk = gridEl.querySelector(`.ksu-lbl-grp-chk[data-lbl-grp="${ge.gId}"]`);
      if (!chk) return;
      chk.indeterminate = ge.selInGrp > 0 && ge.selInGrp < ge.pids.length;
      chk.addEventListener('change', () => {
        if (chk.checked) {
          ge.pids.forEach((pid) => this.labelSelectedIds.add(pid));
        } else {
          ge.pids.forEach((pid) => this.labelSelectedIds.delete(pid));
        }
        this._renderLabelsGrid();
        this._renderSidebarTab();
      });
    });

    // Click chọn/bỏ chọn tem | Click đúp phóng to tem fit vừa cửa sổ (click đúp lại thu nhỏ!)
    gridEl.querySelectorAll('.ksu-lbl-tile[data-lbl-pid]').forEach((tile) => {
      let clickTimer = null;
      tile.addEventListener('click', () => {
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => {
          const pid = Number(tile.dataset.lblPid);
          if (this.labelSelectedIds.has(pid)) this.labelSelectedIds.delete(pid);
          else this.labelSelectedIds.add(pid);
          this._renderLabelsGrid();
          this._renderSidebarTab();
        }, 180);
      });
      tile.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        clearTimeout(clickTimer);
        const ge = groupEntries[Number(tile.dataset.lblG)];
        const pair = ge?.list?.[Number(tile.dataset.lblI)];
        if (pair) this._openLabelZoomModal(pair.sh, pair.it);
      });
    });
  }

  _openLabelZoomModal(sheet, item) {
    const old = document.getElementById('ksu-lbl-zoom-overlay');
    if (old) old.remove();
    const ov = document.createElement('div');
    ov.id = 'ksu-lbl-zoom-overlay';
    ov.className = 'ksu-lbl-zoom-overlay';
    const wMm = Number(this.labelOpts.widthMm) || 60;
    const hMm = Number(this.labelOpts.heightMm) || 40;
    ov.innerHTML = `
      <div class="ksu-lbl-zoom-stage" style="aspect-ratio:${wMm}/${hMm};" title="Click đúp lại để quay về bảng tem">
        ${renderStandardLabelCardHTML(sheet, item, { ...this.labelOpts, projectName: this.projectName })}
      </div>
      <div class="ksu-lbl-zoom-tip">Click đúp vào tem hoặc nhấn Esc để quay về bảng tem</div>
    `;
    const closeZoom = () => {
      document.removeEventListener('keydown', onEsc);
      ov.remove();
    };
    const onEsc = (e) => { if (e.key === 'Escape') closeZoom(); };
    document.addEventListener('keydown', onEsc);
    ov.addEventListener('dblclick', closeZoom);
    ov.addEventListener('click', (e) => { if (e.target === ov) closeZoom(); });
    document.body.appendChild(ov);
  }

  _bindEvents() {
    const m = this.modalEl;
    m.querySelectorAll('.ksu-itab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.ktab;
        if (this.activeTab === 'labels') this.labelsDiagramMode = false;
        m.querySelectorAll('.ksu-itab').forEach((b) => b.classList.toggle('active', b === btn));
        this._renderSidebarTab();
        this._syncStageMode();
      });
    });

    m.querySelector('#ksu-btn-minimize').addEventListener('click', () => this.minimize());
    m.querySelector('#ksu-btn-maximize').addEventListener('click', () => this.toggleMaximize());
    m.querySelector('#ksu-btn-close').addEventListener('click', () => this.close());

    // Kéo di chuyển cửa sổ nổi KSU bằng thanh tiêu đề trên cùng
    const winBar = m.querySelector('#ksu-win-bar');
    if (winBar) {
      let winDrag = null;
      winBar.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button') || this.isMaximized) return;
        const rect = m.getBoundingClientRect();
        m.style.left = `${rect.left}px`;
        m.style.top = `${rect.top}px`;
        m.style.right = 'auto';
        winDrag = { startX: e.clientX, startY: e.clientY, left: rect.left, top: rect.top };
        winBar.setPointerCapture?.(e.pointerId);
      });
      winBar.addEventListener('pointermove', (e) => {
        if (!winDrag) return;
        const nx = Math.max(0, Math.min(window.innerWidth - 220, winDrag.left + (e.clientX - winDrag.startX)));
        const ny = Math.max(40, Math.min(window.innerHeight - 80, winDrag.top + (e.clientY - winDrag.startY)));
        m.style.left = `${nx}px`;
        m.style.top = `${ny}px`;
      });
      winBar.addEventListener('pointerup', () => { winDrag = null; });
      winBar.addEventListener('dblclick', (e) => {
        if (!e.target.closest('button')) this.toggleMaximize();
      });
    }

    // Kéo co giãn kích thước cửa sổ từ 3 góc (Trên-Trái, Dưới-Trái, Dưới-Phải — khóa tối thiểu 820×580px!)
    const MIN_W = 820;
    const MIN_H = 580;
    m.querySelectorAll('.ksu-rh[data-rh]').forEach((handle) => {
      let rs = null;
      handle.addEventListener('pointerdown', (e) => {
        if (this.isMaximized) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = m.getBoundingClientRect();
        m.style.left = `${rect.left}px`;
        m.style.top = `${rect.top}px`;
        m.style.width = `${rect.width}px`;
        m.style.height = `${rect.height}px`;
        m.style.right = 'auto';
        rs = {
          dir: handle.dataset.rh,
          sx: e.clientX,
          sy: e.clientY,
          left: rect.left,
          top: rect.top,
          w: rect.width,
          h: rect.height,
        };
        handle.setPointerCapture?.(e.pointerId);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!rs) return;
        const dx = e.clientX - rs.sx;
        const dy = e.clientY - rs.sy;
        let nl = rs.left, nt = rs.top, nw = rs.w, nh = rs.h;

        if (rs.dir.includes('w')) {
          nw = Math.max(MIN_W, rs.w - dx);
          nl = rs.left + (rs.w - nw);
          if (nl < 6) { nw -= (6 - nl); nl = 6; nw = Math.max(MIN_W, nw); }
        } else if (rs.dir.includes('e')) {
          nw = Math.max(MIN_W, Math.min(window.innerWidth - rs.left - 6, rs.w + dx));
        }

        if (rs.dir.includes('n')) {
          nh = Math.max(MIN_H, rs.h - dy);
          nt = rs.top + (rs.h - nh);
          if (nt < 44) { nh -= (44 - nt); nt = 44; nh = Math.max(MIN_H, nh); }
        } else if (rs.dir.includes('s')) {
          nh = Math.max(MIN_H, Math.min(window.innerHeight - rs.top - 6, rs.h + dy));
        }

        m.style.left = `${nl}px`;
        m.style.top = `${nt}px`;
        m.style.width = `${nw}px`;
        m.style.height = `${nh}px`;
      });
      handle.addEventListener('pointerup', () => { rs = null; });
    });

    // Tự động vẽ lại canvas 2D khi người dùng kéo co giãn kích thước cửa sổ nổi KSU
    const cvWrap = m.querySelector('#ksu-canvas-wrap');
    if (cvWrap && typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        if (this.isOpen()) {
          this._resizeCanvas();
          this.drawAllSheets();
        }
      });
      this._ro.observe(cvWrap);
    }
    if (this.minDockEl) {
      this.minDockEl.querySelector('#ksu-dock-restore').addEventListener('click', () => this.restore());
      this.minDockEl.querySelector('#ksu-dock-title').addEventListener('click', () => this.restore());
      this.minDockEl.querySelector('#ksu-dock-close').addEventListener('click', () => this.close());
    }
    m.querySelector('#ksu-btn-sync')?.addEventListener('click', () => this.runAndRender());
    m.querySelector('#ksu-btn-refresh')?.addEventListener('click', () => this.runAndRender());
    m.querySelector('#ksu-btn-diagram')?.addEventListener('click', () => {
      this.labelsDiagramMode = !this.labelsDiagramMode;
      this._syncStageMode();
    });
    m.querySelector('#ksu-btn-fit').addEventListener('click', () => this.fitAllSheets());

    m.querySelector('#ksu-toggle-side').addEventListener('click', () => {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      m.querySelector('#ksu-sidebar').style.display = this.sidebarCollapsed ? 'none' : 'flex';
      this._resizeCanvas();
      this.drawAllSheets();
    });

    const toggleDrawer = (force) => {
      this.showListDrawer = force != null ? force : !this.showListDrawer;
      m.querySelector('#ksu-list-drawer').style.display = this.showListDrawer ? 'flex' : 'none';
      m.querySelector('#ksu-btn-drawer').classList.toggle('active', this.showListDrawer);
      this._resizeCanvas();
      this.drawAllSheets();
    };
    m.querySelector('#ksu-btn-drawer').addEventListener('click', () => toggleDrawer());
    m.querySelector('#ksu-drawer-close').addEventListener('click', () => toggleDrawer(false));

    m.querySelector('#ksu-search').addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this._renderDrawerList();
      if (this.activeTab === 'labels' && !this.labelsDiagramMode) {
        this._renderLabelsGrid();
      } else {
        this.drawAllSheets();
      }
    });

    m.querySelector('#ksu-tog-names').addEventListener('change', (e) => {
      this.showPanelNames = e.target.checked;
      this.drawAllSheets();
    });
    m.querySelector('#ksu-tog-colors').addEventListener('change', (e) => {
      this.showLayerColors = e.target.checked;
      this.drawAllSheets();
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen()) {
        e.preventDefault();
        this.close();
      }
    });

    // Tương tác Infinite Dark Canvas (Zoom bám chuột, Pan, Click chọn tấm, Double-click phóng to tờ)
    const cv = this.canvasEl;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.max(0.03, Math.min(3.5, this.zoom * factor));
      this.panX = mx - ((mx - this.panX) * nextZoom) / this.zoom;
      this.panY = my - ((my - this.panY) * nextZoom) / this.zoom;
      this.zoom = nextZoom;
      this.drawAllSheets();
    }, { passive: false });

    cv.addEventListener('pointerdown', (e) => {
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      this._dragging = true;
      this._dragMoved = false;
      this._dragStart = { x: mx, y: my, px: this.panX, py: this.panY };
    });

    window.addEventListener('pointermove', (e) => {
      if (!this._dragging || !this._dragStart) return;
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (Math.hypot(mx - this._dragStart.x, my - this._dragStart.y) > 3) {
        this._dragMoved = true;
      }
      this.panX = this._dragStart.px + (mx - this._dragStart.x);
      this.panY = this._dragStart.py + (my - this._dragStart.y);
      this.drawAllSheets();
    });

    window.addEventListener('pointerup', (e) => {
      if (!this._dragging) return;
      const wasDrag = this._dragMoved;
      this._dragging = false;
      this._dragStart = null;
      if (!wasDrag && e.target === cv) {
        const rect = cv.getBoundingClientRect();
        const hit = this._pickAt(e.clientX - rect.left, e.clientY - rect.top);
        this.selectedSheet = hit ? hit.sheet : null;
        this.selectedItem = hit ? hit.item : null;
        this._updateInspector();
        this.drawAllSheets();
      }
    });

    cv.addEventListener('dblclick', (e) => {
      const rect = cv.getBoundingClientRect();
      const hit = this._pickAt(e.clientX - rect.left, e.clientY - rect.top);
      if (hit && hit.layout) {
        this.focusSheetLayout(hit.layout);
      } else {
        this.fitAllSheets();
      }
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('resize', () => {
      if (this.isOpen()) {
        this._resizeCanvas();
        this.drawAllSheets();
      }
    });
  }

  _stepperHtml(id, label, val, step = 1) {
    return `
      <div class="ksu-row">
        <span>${label}</span>
        <div class="ksu-stepper" data-step="${step}">
          <button type="button" class="ksu-st-btn" data-dec="${id}">−</button>
          <input id="${id}" type="number" value="${val}" step="${step}" />
          <button type="button" class="ksu-st-btn" data-inc="${id}">+</button>
        </div>
      </div>
    `;
  }

  _renderSidebarTab() {
    const body = this.modalEl.querySelector('#ksu-tab-body');
    if (!body) return;
    const c = this.cfg;

    if (this.activeTab === 'nest') {
      body.innerHTML = `
        <div class="ksu-card">
          ${this._stepperHtml('k-sw', 'Chiều rộng ván', c.sheetW, 10)}
          ${this._stepperHtml('k-sh', 'Chiều dài ván', c.sheetH, 10)}
          <div class="ksu-card-hint">Cài đặt khổ ván (mm).</div>
        </div>

        <div class="ksu-card">
          ${this._stepperHtml('k-kerf', 'Tấm cách nhau', c.kerfMm, 1)}
          ${this._stepperHtml('k-mar', 'Tấm cách lề', c.marginMm, 1)}
          ${this._stepperHtml('k-dmar', 'Lề hai mặt', c.doubleSideMarginMm, 1)}
          <div class="ksu-card-hint">Khoảng hở mạch dao giữa các tấm &amp; lề ván.</div>
        </div>

        <div class="ksu-card">
          <div class="ksu-row"><span>Bỏ qua đối tượng ẩn</span><input id="k-skip-hid" type="checkbox" class="ksu-switch" ${c.skipHidden ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Tách nhóm hai mặt</span><input id="k-split2" type="checkbox" class="ksu-switch" ${c.splitDoubleSided ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Khóa chiều vân gỗ</span><input id="k-grain" type="checkbox" class="ksu-switch" ${c.lockGrain ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Trừ chỉ dán cạnh</span><input id="k-sub-ed" type="checkbox" class="ksu-switch" ${c.subtractEdgeBand ? 'checked' : ''} /></div>
          <div class="ksu-card-hint">Tùy chọn xử lý tấm khi nesting.</div>
        </div>

        <div class="ksu-card">
          <div class="ksu-row">
            <span>Góc dồn ván</span>
            <select id="k-corner" class="ksu-sel">
              <option value="bottom-left" ${c.packCorner === 'bottom-left' ? 'selected' : ''}>Trái dưới</option>
              <option value="top-left" ${c.packCorner === 'top-left' ? 'selected' : ''}>Trái trên</option>
              <option value="bottom-right" ${c.packCorner === 'bottom-right' ? 'selected' : ''}>Phải dưới</option>
              <option value="top-right" ${c.packCorner === 'top-right' ? 'selected' : ''}>Phải trên</option>
            </select>
          </div>
          <div class="ksu-row">
            <span>Thứ tự dồn</span>
            <select id="k-sort" class="ksu-sel">
              <option value="area" ${c.sortOrder === 'area' ? 'selected' : ''}>Mặc định</option>
              <option value="max-side" ${c.sortOrder === 'max-side' ? 'selected' : ''}>Cạnh dài trước</option>
              <option value="width" ${c.sortOrder === 'width' ? 'selected' : ''}>Rộng trước</option>
              <option value="height" ${c.sortOrder === 'height' ? 'selected' : ''}>Cao trước</option>
            </select>
          </div>
          <div class="ksu-card-hint">Tùy chỉnh sắp tấm trên ván khi nesting.</div>
        </div>
      `;

      const sync = () => {
        c.sheetW = Math.max(300, Number(body.querySelector('#k-sw').value) || 1220);
        c.sheetH = Math.max(300, Number(body.querySelector('#k-sh').value) || 2440);
        c.kerfMm = Math.max(0, Number(body.querySelector('#k-kerf').value) || 0);
        c.marginMm = Math.max(0, Number(body.querySelector('#k-mar').value) || 0);
        c.doubleSideMarginMm = Math.max(0, Number(body.querySelector('#k-dmar').value) || 0);
        c.skipHidden = body.querySelector('#k-skip-hid').checked;
        c.splitDoubleSided = body.querySelector('#k-split2').checked;
        c.lockGrain = body.querySelector('#k-grain').checked;
        c.subtractEdgeBand = body.querySelector('#k-sub-ed').checked;
        c.packCorner = body.querySelector('#k-corner').value;
        c.sortOrder = body.querySelector('#k-sort').value;
      };
      body.querySelectorAll('input, select').forEach((el) => {
        el.addEventListener('change', sync);
        el.addEventListener('input', sync);
      });
      body.querySelectorAll('.ksu-st-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetId = btn.dataset.inc || btn.dataset.dec;
          const inp = body.querySelector(`#${targetId}`);
          if (!inp) return;
          const step = Number(btn.parentElement.dataset.step) || 1;
          const next = (Number(inp.value) || 0) + (btn.dataset.inc ? step : -step);
          inp.value = Math.max(0, next);
          sync();
        });
      });
    } else if (this.activeTab === 'nc') {
      const cnt = this.result ? this.result.sheets.length : 0;
      const nc = this.ncCfg;
      const activePost = this.getActiveNcPost();
      const selName = this.selectedSheet ? `Tấm ${this.selectedSheet.codeLabel}` : 'Tấm đầu tiên';
      const postOpts = this.ncPosts
        .map((p) => `<option value="${p.id.replace(/"/g, '&quot;')}" ${p.id === activePost.id ? 'selected' : ''}>${p.name}</option>`)
        .join('');

      body.innerHTML = `
        <div class="ksu-card">
          <div class="ksu-card-title">Post-Processor Máy CNC Xưởng</div>
          <div class="ksu-row" style="flex-direction:column;align-items:stretch;gap:5px;">
            <select id="k-nc-post" class="ksu-select" style="width:100%;">${postOpts}</select>
            <div style="display:flex;gap:5px;">
              <button id="k-nc-edit-post" class="ksu-top-btn" style="flex:1;height:24px;font-size:11px;">✏️ Sửa / Xem Post</button>
              <button id="k-nc-import-post" class="ksu-top-btn" style="flex:1;height:24px;font-size:11px;">📥 Nhập JSON Post</button>
            </div>
          </div>
          <div class="ksu-row" style="margin-top:6px;">
            <span>Gốc Z = 0</span>
            <select id="k-nc-zmode" class="ksu-select">
              <option value="bed" ${nc.zZeroMode === 'bed' ? 'selected' : ''}>Mặt bàn máy (Chuẩn xưởng)</option>
              <option value="top" ${nc.zZeroMode === 'top' ? 'selected' : ''}>Mặt trên tấm ván</option>
            </select>
          </div>
          <div class="ksu-row">
            <span>Tên file xuất</span>
            <select id="k-nc-naming" class="ksu-select">
              <option value="sheet" ${nc.namingMode === 'sheet' ? 'selected' : ''}>sheet-1.nc, sheet-2.nc</option>
              <option value="material" ${nc.namingMode === 'material' ? 'selected' : ''}>Theo tên vật liệu</option>
            </select>
          </div>
          <button id="k-act-nc-all" class="ksu-foot-btn primary" style="margin-top:8px;">⚙️ Xuất toàn bộ (${cnt} file ${activePost.ext || '.nc'})</button>
          <button id="k-act-nc-one" class="ksu-foot-btn" style="margin-top:6px;">📄 Xuất riêng: ${selName}</button>
        </div>

        <div class="ksu-card">
          <div class="ksu-card-title">Dao cắt &amp; Khoan chính (Mặc định T4 = Ø5)</div>
          <div class="ksu-row"><span>Số thứ tự ổ dao (T)</span><input id="k-nc-tmain" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.mainToolNum}" min="1" max="24" /></div>
          <div class="ksu-row"><span>Đường kính dao (mm)</span><input id="k-nc-dmain" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.mainToolDiaMm}" step="0.5" min="2" /></div>
          <div class="ksu-row"><span>Tốc độ trục (RPM)</span><input id="k-nc-rpm" type="number" class="ksu-txt-inp" style="width:76px;" value="${nc.mainRpm}" step="1000" /></div>
          <div class="ksu-row"><span>Tốc độ cắt F (mm/p)</span><input id="k-nc-feed" type="number" class="ksu-txt-inp" style="width:76px;" value="${nc.mainCutFeed}" step="1000" /></div>
          <div class="ksu-row"><span>Giảm tốc cuối F</span><input id="k-nc-sfeed" type="number" class="ksu-txt-inp" style="width:76px;" value="${nc.mainSlowFeed}" step="1000" /></div>
          <div class="ksu-row"><span>Tốc độ hạ dao Z</span><input id="k-nc-plunge" type="number" class="ksu-txt-inp" style="width:76px;" value="${nc.mainPlungeFeed}" step="500" /></div>
          <div class="ksu-row"><span>Ăn âm mặt bàn (mm)</span><input id="k-nc-thru" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.cutExtraThroughMm}" step="0.05" /></div>
        </div>

        <div class="ksu-card">
          <div class="ksu-card-title">Dao bào rãnh rộng ≥ ${nc.grooveToolMinWidthMm}mm (T5)</div>
          <div class="ksu-row"><span>Dùng dao rãnh riêng</span><input id="k-nc-usegrv" type="checkbox" class="ksu-switch" ${nc.useGrooveTool ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Ổ dao rãnh (T)</span><input id="k-nc-tgrv" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.grooveToolNum}" min="1" max="24" /></div>
          <div class="ksu-row"><span>Đường kính dao (mm)</span><input id="k-nc-dgrv" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.grooveToolDiaMm}" step="0.5" min="2" /></div>
        </div>

        <div class="ksu-card">
          <div class="ksu-card-title">Độ sâu gia công từ mặt ván (mm)</div>
          <div class="ksu-row"><span>Lỗ Chốt D5</span><input id="k-nc-zchot" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.chotDepthMm}" step="0.5" /></div>
          <div class="ksu-row"><span>Lỗ Cam D16</span><input id="k-nc-zcam" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.camDepthMm}" step="0.5" /></div>
          <div class="ksu-row"><span>Mộng âm Chân Chó</span><input id="k-nc-zcc" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.chanChoDepthMm}" step="0.5" /></div>
          <div class="ksu-row"><span>Rãnh nhỏ (Hậu 7mm)</span><input id="k-nc-zsg" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.smallGrooveDepthMm}" step="0.5" /></div>
          <div class="ksu-row"><span>Rãnh rộng (LED 18mm)</span><input id="k-nc-zbg" type="number" class="ksu-txt-inp" style="width:68px;" value="${nc.bigGrooveDepthMm}" step="0.5" /></div>
          <div class="ksu-row"><span>ABF_KhuDao xuyên tấm</span><input id="k-nc-zkd" type="checkbox" class="ksu-switch" ${nc.khuDaoThrough ? 'checked' : ''} /></div>
        </div>
      `;

      const syncNc = () => {
        nc.activePostId = body.querySelector('#k-nc-post').value;
        nc.zZeroMode = body.querySelector('#k-nc-zmode').value;
        nc.namingMode = body.querySelector('#k-nc-naming').value;
        nc.mainToolNum = Math.max(1, parseInt(body.querySelector('#k-nc-tmain').value, 10) || 4);
        nc.mainToolDiaMm = Math.max(1.5, Number(body.querySelector('#k-nc-dmain').value) || 5);
        nc.mainRpm = Math.max(1000, parseInt(body.querySelector('#k-nc-rpm').value, 10) || 18000);
        nc.mainCutFeed = Math.max(200, parseInt(body.querySelector('#k-nc-feed').value, 10) || 12000);
        nc.mainSlowFeed = Math.max(200, parseInt(body.querySelector('#k-nc-sfeed').value, 10) || 6000);
        nc.mainPlungeFeed = Math.max(100, parseInt(body.querySelector('#k-nc-plunge').value, 10) || 3000);
        nc.cutExtraThroughMm = Number(body.querySelector('#k-nc-thru').value) || 0;
        nc.useGrooveTool = body.querySelector('#k-nc-usegrv').checked;
        nc.grooveToolNum = Math.max(1, parseInt(body.querySelector('#k-nc-tgrv').value, 10) || 5);
        nc.grooveToolDiaMm = Math.max(2, Number(body.querySelector('#k-nc-dgrv').value) || 6);
        nc.chotDepthMm = Math.max(1, Number(body.querySelector('#k-nc-zchot').value) || 12);
        nc.camDepthMm = Math.max(1, Number(body.querySelector('#k-nc-zcam').value) || 14);
        nc.chanChoDepthMm = Math.max(1, Number(body.querySelector('#k-nc-zcc').value) || 11.5);
        nc.smallGrooveDepthMm = Math.max(1, Number(body.querySelector('#k-nc-zsg').value) || 9);
        nc.bigGrooveDepthMm = Math.max(1, Number(body.querySelector('#k-nc-zbg').value) || 7);
        nc.khuDaoThrough = body.querySelector('#k-nc-zkd').checked;
        this._persistNcConfig();
      };
      body.querySelectorAll('input, select').forEach((el) => {
        el.addEventListener('change', syncNc);
        el.addEventListener('input', syncNc);
      });
      body.querySelector('#k-act-nc-all').addEventListener('click', () => { syncNc(); this.exportAllNC(); });
      body.querySelector('#k-act-nc-one').addEventListener('click', () => { syncNc(); this.exportSelectedSheetNC(); });
      body.querySelector('#k-nc-edit-post').addEventListener('click', () => this._openPostEditorModal(this.getActiveNcPost()));
      body.querySelector('#k-nc-import-post').addEventListener('click', () => this._openPostJsonImportModal());
    } else if (this.activeTab === 'dxf') {
      const sheets = this.result?.sheets || [];
      if (this.dxfSelectedSheets.size === 0 && sheets.length > 0) {
        sheets.forEach((sh) => this.dxfSelectedSheets.add(sh.codeLabel || sh.sheetId));
      }
      const selCount = sheets.filter((sh) => this.dxfSelectedSheets.has(sh.codeLabel || sh.sheetId)).length;

      // Quét ĐỘNG toàn bộ Layer thực tế có trong các tấm Nesting (đồng bộ 100% với CAM Studio!)
      const dynamicLayerMap = new Map();
      const addDynLayer = (name, color) => {
        if (!dynamicLayerMap.has(name)) {
          dynamicLayerMap.set(name, { name, color, count: 0 });
        }
        dynamicLayerMap.get(name).count++;
      };
      const hasFlip = sheets.some((sh) => sh.isFlipSheet);
      for (const sh of sheets) {
        for (const it of (sh.items || [])) {
          for (const h of (it.holes || [])) {
            const lay = h.tag || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5'))));
            const col = lay === 'ABF_BLE' ? '#a855f7' : (lay === 'ABF_KM' || lay === 'ABF_CHOT_D5' || lay === 'ABF_KhuDao' ? '#06b6d4' : '#9333ea');
            addDynLayer(lay, col);
          }
          for (const m of (it.mortises || [])) {
            addDynLayer(m.tag || 'ABF_CHAN_CHO', '#9333ea');
          }
          for (const g of (it.grooves || [])) {
            const gLay = g.layer || 'ABF_RANH';
            const gUpper = String(gLay).toUpperCase();
            const gCol = gUpper === 'ABF_BVE' ? '#0284c7' : (gUpper === 'ABF_XE_RANH' ? '#111827' : '#9333ea');
            addDynLayer(gLay, gCol);
          }
        }
      }
      const dynLayersHtml = Array.from(dynamicLayerMap.values())
        .map((l) => `<div><i style="background:${l.color};"></i><span>${l.name}</span><small style="margin-left:auto;opacity:0.7;">(${l.count})</small></div>`)
        .join('');

      body.innerHTML = `
        <div class="ksu-card">
          <div class="ksu-card-title" style="display:flex;justify-content:space-between;align-items:center;">
            <span>Chọn tấm xuất DXF (${selCount}/${sheets.length} tấm)</span>
            <button id="k-dxf-toggle-all" class="ksu-top-btn" style="height:22px;padding:0 6px;font-size:10.5px;">${selCount === sheets.length ? 'Bỏ chọn' : 'Chọn hết'}</button>
          </div>
          <div class="ksu-dxf-sheet-list" style="max-height:190px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;margin-top:6px;">
            ${sheets.map((sh) => {
              const sk = sh.codeLabel || sh.sheetId;
              const chk = this.dxfSelectedSheets.has(sk);
              return `
                <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;padding:4px 6px;border-radius:5px;background:rgba(255,255,255,0.04);cursor:pointer;">
                  <input type="checkbox" data-dxf-sk="${sk}" ${chk ? 'checked' : ''} style="accent-color:#f5c443;" />
                  <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Tấm ${sh.codeLabel} (${sh.materialName || sh.tag} ${sh.thkMm}mm)</span>
                </label>
              `;
            }).join('') || '<div class="ksu-card-hint">Chưa có tấm ván nào.</div>'}
          </div>
          <button id="k-act-dxf-sel" class="ksu-foot-btn primary" style="margin-top:8px;" ${selCount === 0 ? 'disabled' : ''}>📐 Xuất DXF đã chọn (${selCount} tấm)</button>
        </div>
        <div class="ksu-card">
          <div class="ksu-card-title">Các Layer DXF đầu ra (${4 + (hasFlip ? 1 : 0) + dynamicLayerMap.size})</div>
          <div class="ksu-layer-list">
            ${dynLayersHtml}
            <div><i style="background:#16a34a;"></i>_ABF_CUTTING_LINES</div>
            <div><i style="background:#cbd5e1;"></i>_ABF_SHEET_BORDER</div>
            <div><i style="background:#ec4899;"></i>_ABF_EDGE_BANDING</div>
            <div><i style="background:#22c55e;"></i>_ABF_LABEL / SHEET_ID</div>
            ${hasFlip ? '<div><i style="background:#0ea5e9;"></i>_ABF_PART_BORDER</div>' : ''}
          </div>
        </div>
      `;
      body.querySelectorAll('[data-dxf-sk]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const sk = inp.dataset.dxfSk;
          if (inp.checked) this.dxfSelectedSheets.add(sk);
          else this.dxfSelectedSheets.delete(sk);
          this._renderSidebarTab();
        });
      });
      body.querySelector('#k-dxf-toggle-all')?.addEventListener('click', () => {
        if (selCount === sheets.length) this.dxfSelectedSheets.clear();
        else sheets.forEach((sh) => this.dxfSelectedSheets.add(sh.codeLabel || sh.sheetId));
        this._renderSidebarTab();
      });
      body.querySelector('#k-act-dxf-sel')?.addEventListener('click', () => this.exportSelectedSheetsDXF());
    } else if (this.activeTab === 'labels') {
      const lo = this.labelOpts;
      const totalCnt = this.result ? this.result.summary.totalPanels : 0;
      const selCnt = this.labelSelectedIds.size > 0 ? this.labelSelectedIds.size : totalCnt;
      body.innerHTML = `
        <div class="ksu-card">
          <div class="ksu-card-title">Khổ tem nhiệt (mm)</div>
          <div class="ksu-row"><span>Chiều rộng</span><input id="k-lbl-w" type="number" class="ksu-txt-inp" style="width:70px;text-align:center;" min="30" max="120" value="${lo.widthMm}" /></div>
          <div class="ksu-row"><span>Chiều cao</span><input id="k-lbl-h" type="number" class="ksu-txt-inp" style="width:70px;text-align:center;" min="20" max="100" value="${lo.heightMm}" /></div>
        </div>
        <div class="ksu-card">
          <div class="ksu-card-title">Nội dung hiển thị trên tem</div>
          <div class="ksu-row"><span>Mã tem QR</span><input id="k-lbl-qr" type="checkbox" class="ksu-switch" ${lo.showQr ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Tên vật liệu</span><input id="k-lbl-mat" type="checkbox" class="ksu-switch" ${lo.showMaterial ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Độ dày ván</span><input id="k-lbl-thk" type="checkbox" class="ksu-switch" ${lo.showThk ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Số tấm / Số chi tiết</span><input id="k-lbl-idx" type="checkbox" class="ksu-switch" ${lo.showIndex ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Ghi chú xưởng</span><input id="k-lbl-note" type="checkbox" class="ksu-switch" ${lo.showNote ? 'checked' : ''} /></div>
          <div class="ksu-row"><span>Tên xưởng</span><input id="k-lbl-shop" type="text" class="ksu-txt-inp" value="${lo.shopName}" /></div>
          <div class="ksu-row"><span>SĐT / Mã đơn</span><input id="k-lbl-phone" type="text" class="ksu-txt-inp" value="${lo.shopPhone}" placeholder="VD: 0989..." /></div>
        </div>
        <div class="ksu-card">
          <button id="k-act-print" class="ksu-foot-btn primary">🖨 In tem đã chọn (${selCnt} tem)</button>
        </div>
      `;
      const syncLblOpts = () => {
        lo.widthMm = Math.max(30, Math.min(120, Number(body.querySelector('#k-lbl-w').value) || 60));
        lo.heightMm = Math.max(20, Math.min(100, Number(body.querySelector('#k-lbl-h').value) || 40));
        lo.showQr = body.querySelector('#k-lbl-qr').checked;
        lo.showMaterial = body.querySelector('#k-lbl-mat').checked;
        lo.showThk = body.querySelector('#k-lbl-thk').checked;
        lo.showIndex = body.querySelector('#k-lbl-idx').checked;
        lo.showNote = body.querySelector('#k-lbl-note').checked;
        lo.shopName = body.querySelector('#k-lbl-shop').value;
        lo.shopPhone = body.querySelector('#k-lbl-phone').value;
        if (!this.labelsDiagramMode) this._renderLabelsGrid();
      };
      body.querySelectorAll('input').forEach((el) => {
        el.addEventListener('change', syncLblOpts);
        el.addEventListener('input', syncLblOpts);
      });
      body.querySelector('#k-act-print').addEventListener('click', () => { syncLblOpts(); this.printLabels60x40(); });
    } else if (this.activeTab === 'bom') {
      const sm = this.result ? this.result.summary : { totalSheets: 0, totalPanels: 0, avgEfficiencyPct: 0, totalEdge10m: 0, totalEdge05m: 0, totalCams: 0, totalChots: 0, totalMortises: 0, totalGrooves: 0 };
      body.innerHTML = `
        <div class="ksu-card">
          <div class="ksu-card-title">Thống kê vật tư dự án</div>
          <div class="ksu-stat-line"><span>Tổng số tấm ván</span><b>${sm.totalSheets} tấm</b></div>
          <div class="ksu-stat-line"><span>Tổng số chi tiết</span><b>${sm.totalPanels} chi tiết</b></div>
          <div class="ksu-stat-line"><span>Tận dụng trung bình</span><b style="color:#22c55e;">${sm.avgEfficiencyPct}%</b></div>
          <div class="ksu-stat-line"><span>Chỉ dán cạnh 1.0 mm</span><b>${sm.totalEdge10m} m</b></div>
          <div class="ksu-stat-line"><span>Chỉ dán cạnh 0.5 mm</span><b>${sm.totalEdge05m} m</b></div>
          <div class="ksu-stat-line"><span>Cam D16 / Chốt D5</span><b>${sm.totalCams} / ${sm.totalChots}</b></div>
          <div class="ksu-stat-line"><span>Chân Chó / Rãnh CNC</span><b>${sm.totalMortises} / ${sm.totalGrooves}</b></div>
          <button id="k-act-bom" class="ksu-foot-btn primary" style="margin-top:10px;">📊 Xuất bảng kê Excel (.csv)</button>
        </div>
      `;
      body.querySelector('#k-act-bom').addEventListener('click', () => this.exportBomCSV());
    } else {
      body.innerHTML = `
        <div class="ksu-card">
          <div class="ksu-card-title">Phạm vi &amp; hiển thị</div>
          <div class="ksu-row"><span>Chỉ xếp tấm đang chọn</span><input id="k-sel-only" type="checkbox" class="ksu-switch" ${c.selectedOnly ? 'checked' : ''} /></div>
          <div class="ksu-card-hint">Bật tùy chọn này nếu chỉ muốn xếp ván riêng 1 tủ đang chọn ngoài 3D.</div>
        </div>
      `;
      body.querySelector('#k-sel-only').addEventListener('change', (e) => {
        c.selectedOnly = e.target.checked;
      });
    }
  }

  isOpen() {
    return this.modalEl && this.modalEl.style.display === 'flex';
  }

  async open(autoAction = null) {
    if (!this.modalEl) return;

    // 1. Nếu đã có kết quả Nesting trước đó -> hỏi xác nhận trước khi xóa & Nesting lại!
    const hasPrev = Boolean(
      (this.result && Array.isArray(this.result.sheets) && this.result.sheets.length > 0) ||
      (this.app.nesting3d?.result?.sheets?.length > 0)
    );
    if (hasPrev && !autoAction) {
      let overwrite = true;
      if (this.app.sxUi && typeof this.app.sxUi._showConfirmModal === 'function') {
        overwrite = await this.app.sxUi._showConfirmModal(
          'Xác nhận Nesting lại',
          'Đã tồn tại kết quả Nesting. Vẫn muốn xóa và Nesting lại?',
          'Bấm OK để xóa bản cũ và xếp lại từ đầu. Bấm Hủy để giữ nguyên bản Nesting hiện tại.'
        );
      }
      if (!overwrite) {
        // Giữ nguyên kết quả cũ và chỉ mở lại cửa sổ KSU nếu đang ẩn/thu nhỏ
        this.isMinimized = false;
        if (this.minDockEl) this.minDockEl.style.display = 'none';
        this.modalEl.style.display = 'flex';
        this._resizeCanvas();
        this.drawAllSheets();
        return;
      }
    }

    // 2. Tự phát hiện nếu người dùng đang chọn 1 hoặc nhiều tấm (không phải tất cả) -> chỉ Nesting các tấm đang chọn!
    const allPanels = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    const selPanels = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const isPartialSelection = selPanels.length > 0 && selPanels.length < allPanels.length;
    this.cfg.selectedOnly = isPartialSelection;

    // 3. Kiểm tra tấm chưa gắn Tem trên tập tấm sắp Nesting
    if (this.app.sxUi && typeof this.app.sxUi.ensureLabelsBeforeNesting === 'function') {
      const ok = await this.app.sxUi.ensureLabelsBeforeNesting(isPartialSelection);
      if (!ok) return;
    }

    // Xóa sạch bản cũ trước khi xếp lại
    if (hasPrev && this.app.nesting3d) {
      this.app.nesting3d.setResult(null);
    }

    this.isMinimized = false;
    if (this.minDockEl) this.minDockEl.style.display = 'none';
    this.modalEl.style.display = 'flex';
    this.runAndRender(true);
    if (isPartialSelection) {
      this.app.setStatus(`✔ Đã Nesting riêng ${selPanels.length}/${allPanels.length} tấm đang chọn.`);
    }
    if (autoAction === 'dxf') this.exportAllDXF();
    else if (autoAction === 'nc') {
      this.activeTab = 'nc';
      this.modalEl.querySelectorAll('.ksu-itab').forEach((b) => b.classList.toggle('active', b.dataset.ktab === 'nc'));
      this._renderSidebarTab();
    }
    else if (autoAction === 'bom') this.exportBomCSV();
    else if (autoAction === 'labels') this.printLabels60x40();
  }

  toggleMaximize() {
    if (!this.modalEl) return;
    this.isMaximized = !this.isMaximized;
    this.modalEl.classList.toggle('maximized', this.isMaximized);
    const maxBtn = this.modalEl.querySelector('#ksu-btn-maximize');
    if (maxBtn) maxBtn.textContent = this.isMaximized ? '❐' : '□';
    setTimeout(() => {
      this._resizeCanvas();
      this.fitAllSheets();
    }, 20);
  }

  minimize() {
    if (!this.modalEl) return;
    this.modalEl.style.display = 'none';
    this.isMinimized = true;
    if (this.minDockEl) {
      const titleEl = this.minDockEl.querySelector('#ksu-dock-title');
      if (titleEl && this.result) {
        const sm = this.result.summary;
        titleEl.textContent = `Nesting 2D • ${sm.totalSheets} tấm (${sm.totalPanels} chi tiết)`;
      }
      this.minDockEl.style.display = 'flex';
    }
    this.app.setStatus('Đã thu nhỏ cửa sổ Nesting 2D — bấm thanh góc dưới phải để mở lại.');
  }

  restore() {
    if (!this.modalEl) return;
    this.isMinimized = false;
    if (this.minDockEl) this.minDockEl.style.display = 'none';
    this.modalEl.style.display = 'flex';
    this._resizeCanvas();
    this.drawAllSheets();
  }

  close() {
    this.isMinimized = false;
    if (this.modalEl) this.modalEl.style.display = 'none';
    if (this.minDockEl) this.minDockEl.style.display = 'none';
  }

  restoreResult(result, anchor = null, cfg = null, visible = true) {
    if (cfg && typeof cfg === 'object') {
      this.cfg = { ...this.cfg, ...cfg };
    }
    this.result = result || null;
    this.selectedSheet = this.result?.sheets?.[0] || null;
    this.selectedItem = null;
    this._buildMultiSheetLayout();
    this._renderSidebarTab();
    this._renderDrawerList();
    this._updateHeaderAndFooter();
    if (this.app.nesting3d) {
      if (anchor && typeof anchor === 'object') {
        this.app.nesting3d._anchor = { ...anchor };
      }
      this.app.nesting3d.setResult(this.result, Boolean(anchor));
      this.app.nesting3d.setVisible(visible !== false);
    }
    return this.result;
  }

  runHeadlessAndSync3D() {
    this.result = runProjectNesting(this.app.model, this.cfg);
    this.selectedSheet = this.result.sheets[0] || null;
    this.selectedItem = null;
    this._buildMultiSheetLayout();
    this._renderSidebarTab();
    this._renderDrawerList();
    this._updateHeaderAndFooter();
    if (this.app.nesting3d) {
      this.app.nesting3d.setResult(this.result);
    }
    return this.result;
  }

  runAndRender(frameSideBySide = false) {
    this.result = runProjectNesting(this.app.model, this.cfg);
    this.selectedSheet = this.result.sheets[0] || null;
    this.selectedItem = null;
    this._buildMultiSheetLayout();
    this._renderSidebarTab();
    this._renderDrawerList();
    this._resizeCanvas();
    this.fitAllSheets();
    this._updateHeaderAndFooter();
    if (this.app.nesting3d) {
      this.app.nesting3d.setResult(this.result);
      this.app.nesting3d.setVisible(true);
      if (frameSideBySide && !this.isMaximized) {
        this.app.nesting3d.focusNestingSideBySide();
      }
    }
  }

  /**
   * Sắp xếp toàn bộ các nhóm vật liệu theo hàng ngang (chuẩn KSU 2.9.5):
   * - Mỗi nhóm vật liệu là 1 hàng (từ dưới lên hoặc trên xuống), bên trái có chấm màu + Tên vật liệu & độ dày
   * - Các tờ trong cùng nhóm xếp cạnh nhau (1-0, 1-1, 1-2...)
   */
  _buildMultiSheetLayout() {
    this.sheetLayouts = [];
    if (!this.result || this.result.sheets.length === 0) return;

    const rows = new Map();
    for (const sh of this.result.sheets) {
      if (!rows.has(sh.groupKey)) rows.set(sh.groupKey, []);
      rows.get(sh.groupKey).push(sh);
    }

    const gapX = 280;
    const gapY = 460;
    let curY = 0;

    for (const rowSheets of rows.values()) {
      let curX = 0;
      let maxH = 0;
      const first = rowSheets[0];
      const hex = '#' + (first.materialHex & 0xffffff).toString(16).padStart(6, '0');
      rowSheets.forEach((sh, idx) => {
        this.sheetLayouts.push({
          sheet: sh,
          wx: curX,
          wy: curY,
          isRowFirst: idx === 0,
          rowLabel: `${sh.materialName} — ${sh.thkMm}mm`,
          rowSub: sh.tag,
          rowColor: hex,
        });
        curX += sh.sheetW + gapX;
        if (sh.sheetH > maxH) maxH = sh.sheetH;
      });
      curY += maxH + gapY;
    }
  }

  _updateHeaderAndFooter() {
    const m = this.modalEl;
    const sm = this.result.summary;
    m.querySelector('#ksu-part-count').textContent = `${sm.totalPanels} chi tiết`;
    m.querySelector('#ksu-eff-txt').textContent = `Tận dụng: ${sm.avgEfficiencyPct}%`;
    const warnCnt = this.result.unplaced.length;
    const badge = m.querySelector('#ksu-notif-badge');
    badge.textContent = String(warnCnt);
    badge.classList.toggle('warn', warnCnt > 0);
    this._updateInspector();
  }

  _updateInspector() {
    const el = this.modalEl.querySelector('#ksu-inspector-txt');
    if (!el) return;
    if (this.result && this.result.unplaced.length > 0 && !this.selectedItem) {
      const chips = this.result.unplaced.map((p) => {
        const safeName = `${p.panelId}_${p.name}`.replace(/[<>&"]/g, '');
        return `<button type="button" class="ksu-warn-chip" data-hl-solid="${p.solidId}" title="Bấm để highlight & phóng tới tấm ${safeName} (${Math.round(p.h)}×${Math.round(p.w)} mm) trên bản vẽ 3D">${safeName} (${Math.round(p.h)}×${Math.round(p.w)})</button>`;
      }).join(' ');
      el.innerHTML = `<span class="ksu-warn-lbl">⚠ Vượt khổ (${this.result.unplaced.length}):</span> ${chips}`;
      el.querySelectorAll('[data-hl-solid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.hlSolid;
          if (this.app.nesting3d) {
            this.app.nesting3d.focusSolidIn3D(sid, !this.isMaximized);
          } else {
            this.app.model.setSelection([sid]);
          }
          this.app.setStatus(`🔍 Đang highlight tấm vượt khổ ${btn.textContent} trên bản vẽ 3D.`);
        });
      });
      return;
    }
    if (!this.selectedItem) {
      if (this.selectedSheet) {
        const sh = this.selectedSheet;
        el.innerHTML = `Đang chọn <b>Tấm ${sh.codeLabel}</b> (${sh.tag} • ${sh.items.length} chi tiết • Tận dụng <b style="color:#22c55e;">${sh.efficiencyPct}%</b>) — Double-click để phóng to tấm`;
      } else {
        el.textContent = 'Lăn chuột Zoom • Kéo Pan • Click chọn chi tiết • Double-click tấm ván để phóng to';
      }
      return;
    }
    const p = this.selectedItem.panel;
    const ei = p.edgeInfo;
    const edges = [
      ei.top ? `Tr:${ei.top}` : '',
      ei.bottom ? `D:${ei.bottom}` : '',
      ei.left ? `T:${ei.left}` : '',
      ei.right ? `P:${ei.right}` : '',
    ].filter(Boolean).join(' ') || 'Không';
    el.innerHTML = `<b>#${p.panelId} ${p.name}</b> (${p.tag}) • Cắt: <b style="color:#f5c443;">${p.h}×${p.w}×${p.thkMm}</b> mm • Dán: <b>${edges}</b> • Cam/Chốt: <b>${p.holes.length}</b> • Chân chó: <b>${p.mortises.length}</b> • Rãnh: <b>${p.grooves.length}</b>`;
  }

  _renderDrawerList() {
    const body = this.modalEl.querySelector('#ksu-drawer-body');
    if (!body || !this.result) return;
    const q = this.searchQuery;
    let html = '';
    for (const lay of this.sheetLayouts) {
      const sh = lay.sheet;
      const items = q
        ? sh.items.filter((it) => `${it.panel.panelId} ${it.panel.name} ${it.panel.tag}`.toLowerCase().includes(q))
        : sh.items;
      if (q && items.length === 0) continue;
      html += `
        <div class="ksu-dr-sheet" data-sh-id="${sh.sheetId}">
          <span class="swatch" style="background:${lay.rowColor};"></span>
          <strong>${sh.codeLabel} • ${sh.tag}</strong>
          <small>${sh.efficiencyPct}%</small>
        </div>
      `;
      for (const it of items) {
        const p = it.panel;
        const active = this.selectedItem === it;
        html += `
          <div class="ksu-dr-item ${active ? 'active' : ''}" data-sh-id="${sh.sheetId}" data-pid="${p.solidId}">
            <span>#${p.panelId} ${p.name}</span>
            <small>${Math.round(p.h)}×${Math.round(p.w)}</small>
          </div>
        `;
      }
    }
    body.innerHTML = html || '<div class="ksu-card-hint" style="padding:10px;">Không tìm thấy chi tiết nào.</div>';

    body.querySelectorAll('.ksu-dr-sheet').forEach((row) => {
      row.addEventListener('click', () => {
        const lay = this.sheetLayouts.find((l) => l.sheet.sheetId === Number(row.dataset.shId));
        if (lay) {
          this.selectedSheet = lay.sheet;
          this.selectedItem = null;
          this.focusSheetLayout(lay);
          this._updateInspector();
        }
      });
    });
    body.querySelectorAll('.ksu-dr-item').forEach((row) => {
      row.addEventListener('click', () => {
        const lay = this.sheetLayouts.find((l) => l.sheet.sheetId === Number(row.dataset.shId));
        if (!lay) return;
        const it = lay.sheet.items.find((x) => x.panel.solidId === row.dataset.pid);
        this.selectedSheet = lay.sheet;
        this.selectedItem = it || null;
        this.focusSheetLayout(lay);
        this._renderDrawerList();
        this._updateInspector();
      });
    });
  }

  _resizeCanvas() {
    const wrap = this.modalEl.querySelector('#ksu-canvas-wrap');
    if (!wrap || !this.canvasEl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(200, wrap.clientWidth);
    const h = Math.max(200, wrap.clientHeight);
    this.canvasEl.width = Math.round(w * dpr);
    this.canvasEl.height = Math.round(h * dpr);
    this.canvasEl.style.width = `${w}px`;
    this.canvasEl.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  fitAllSheets() {
    const wrap = this.modalEl.querySelector('#ksu-canvas-wrap');
    if (!wrap || this.sheetLayouts.length === 0) {
      this.drawAllSheets();
      return;
    }
    let minX = -900, minY = -200, maxX = 0, maxY = 0;
    for (const lay of this.sheetLayouts) {
      minX = Math.min(minX, lay.wx - 900);
      minY = Math.min(minY, lay.wy - 220);
      maxX = Math.max(maxX, lay.wx + lay.sheet.sheetW + 160);
      maxY = Math.max(maxY, lay.wy + lay.sheet.sheetH + 260);
    }
    const cw = Math.max(300, wrap.clientWidth);
    const ch = Math.max(300, wrap.clientHeight);
    const pad = 36;
    const worldW = Math.max(100, maxX - minX);
    const worldH = Math.max(100, maxY - minY);
    this.zoom = Math.min((cw - pad * 2) / worldW, (ch - pad * 2) / worldH);
    this.panX = (cw - worldW * this.zoom) * 0.5 - minX * this.zoom;
    this.panY = (ch - worldH * this.zoom) * 0.5 - minY * this.zoom;
    this.drawAllSheets();
  }

  focusSheetLayout(lay) {
    const wrap = this.modalEl.querySelector('#ksu-canvas-wrap');
    if (!wrap || !lay) return;
    const cw = Math.max(300, wrap.clientWidth);
    const ch = Math.max(300, wrap.clientHeight);
    const pad = 48;
    this.zoom = Math.min((cw - pad * 2) / lay.sheet.sheetW, (ch - pad * 2) / lay.sheet.sheetH);
    this.panX = (cw - lay.sheet.sheetW * this.zoom) * 0.5 - lay.wx * this.zoom;
    this.panY = (ch - lay.sheet.sheetH * this.zoom) * 0.5 - lay.wy * this.zoom;
    this.drawAllSheets();
  }

  // Đổi tọa độ thế giới (wx, wy hướng xuống) sang tọa độ màn hình Canvas
  _w2s(wx, wy) {
    return [this.panX + wx * this.zoom, this.panY + wy * this.zoom];
  }

  // Đổi tọa độ cục bộ trên 1 tờ ván (x: 0..W, y: 0..H gốc dưới-trái) sang màn hình Canvas
  _p2s(lay, px, py) {
    const wx = lay.wx + px;
    const wy = lay.wy + (lay.sheet.sheetH - py);
    return this._w2s(wx, wy);
  }

  _pickAt(sx, sy) {
    const wx = (sx - this.panX) / this.zoom;
    const wy = (sy - this.panY) / this.zoom;
    for (const lay of this.sheetLayouts) {
      const sh = lay.sheet;
      if (wx >= lay.wx && wx <= lay.wx + sh.sheetW && wy >= lay.wy && wy <= lay.wy + sh.sheetH) {
        const px = wx - lay.wx;
        const py = sh.sheetH - (wy - lay.wy);
        for (const it of sh.items) {
          if (px >= it.x && px <= it.x + it.w && py >= it.y && py <= it.y + it.h) {
            return { layout: lay, sheet: sh, item: it };
          }
        }
        return { layout: lay, sheet: sh, item: null };
      }
    }
    return null;
  }

  drawAllSheets() {
    const ctx = this.ctx;
    const wrap = this.modalEl.querySelector('#ksu-canvas-wrap');
    if (!ctx || !wrap) return;
    const cw = wrap.clientWidth;
    const ch = wrap.clientHeight;

    // Nền đen nhám tối chuẩn KSU Studio
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, cw, ch);

    if (this.sheetLayouts.length === 0) {
      ctx.fillStyle = '#71717a';
      ctx.font = '600 14px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Chưa có tấm ván nào để xếp. Bấm "Đồng bộ từ 3D" để tải mô hình.', cw / 2, ch / 2);
      return;
    }

    const q = this.searchQuery;

    for (const lay of this.sheetLayouts) {
      const sh = lay.sheet;
      const [sx0, sy0] = this._w2s(lay.wx, lay.wy);
      const swPx = sh.sheetW * this.zoom;
      const shPx = sh.sheetH * this.zoom;

      // Nhãn nhóm vật liệu bên trái hàng (chấm tròn màu + tên vật liệu & độ dày y hệt KSU!)
      if (lay.isRowFirst) {
        const lblY = sy0 + shPx * 0.5;
        const lblX = sx0 - Math.max(18, 120 * this.zoom);
        ctx.save();
        ctx.fillStyle = lay.rowColor;
        ctx.beginPath();
        ctx.arc(lblX - 140, lblY, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e4e4e7';
        ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${lay.rowLabel}`, lblX - 128, lblY - 7);
        ctx.fillStyle = '#71717a';
        ctx.font = '600 10.5px "Segoe UI", Arial, sans-serif';
        ctx.fillText(`${lay.rowSub}`, lblX - 128, lblY + 8);
        ctx.restore();
      }

      // Khổ ván trắng sạch nổi bật trên nền tối
      const isSheetSel = this.selectedSheet === sh;
      ctx.save();
      ctx.fillStyle = sh.isFlipSheet ? '#dbeafe' : '#f8fafc';
      ctx.fillRect(sx0, sy0, swPx, shPx);
      ctx.strokeStyle = isSheetSel ? '#f5c443' : (sh.isFlipSheet ? '#3b82f6' : '#3f3f46');
      ctx.lineWidth = isSheetSel ? 2.2 : 1.2;
      ctx.strokeRect(sx0, sy0, swPx, shPx);
      ctx.restore();

      // Badge mã tờ phía dưới khổ ván (1-0, 1-0 (M1), 1-0 (M2)...)
      ctx.save();
      const badgeTxt = sh.isFlipSheet ? `${sh.codeLabel} • LẬT` : `${sh.codeLabel}  •  ${sh.efficiencyPct}%`;
      ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
      const bw = Math.max(54, ctx.measureText(badgeTxt).width + 14);
      const bx = sx0 + (swPx - bw) * 0.5;
      const by = sy0 + shPx + 8;
      ctx.fillStyle = isSheetSel ? '#f5c443' : (sh.isFlipSheet ? '#1d4ed8' : '#27272a');
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 20, 4);
      ctx.fill();
      ctx.fillStyle = isSheetSel ? '#18181b' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeTxt, bx + bw * 0.5, by + 10.5);
      ctx.restore();

      // Vẽ toàn bộ tấm ván & chi tiết CNC trên tờ
      for (const it of sh.items) {
        const p = it.panel;
        const isSel = this.selectedItem === it;
        const isMatch = q && `${p.panelId} ${p.name} ${p.tag}`.toLowerCase().includes(q);

        // 1. Đường bao cắt thật (_ABF_CUTTING_LINES)
        if (it.poly.length >= 3) {
          ctx.beginPath();
          const [p0x, p0y] = this._p2s(lay, it.poly[0][0], it.poly[0][1]);
          ctx.moveTo(p0x, p0y);
          for (let i = 1; i < it.poly.length; i++) {
            const [px, py] = this._p2s(lay, it.poly[i][0], it.poly[i][1]);
            ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = isSel
            ? 'rgba(245, 196, 67, 0.55)'
            : (isMatch ? 'rgba(34, 197, 94, 0.42)' : (this.showLayerColors ? '#d6d3d1' : '#e2e8f0'));
          ctx.fill();
          ctx.strokeStyle = isSel ? '#f59e0b' : (isMatch ? '#16a34a' : '#27272a');
          ctx.lineWidth = isSel || isMatch ? 2.0 : 1.0;
          ctx.stroke();
        }

        // 2. Mũi tên chỉ cạnh dán (_ABF_EDGE_BANDING)
        if (this.showLayerColors) {
          ctx.fillStyle = '#db2777';
          for (const tri of it.edgeArrows) {
            if (tri.length < 3) continue;
            ctx.beginPath();
            const [t0x, t0y] = this._p2s(lay, tri[0][0], tri[0][1]);
            ctx.moveTo(t0x, t0y);
            for (let i = 1; i < tri.length; i++) {
              const [tx, ty] = this._p2s(lay, tri[i][0], tri[i][1]);
              ctx.lineTo(tx, ty);
            }
            ctx.closePath();
            ctx.fill();
          }
        }

        // 3. Rãnh Tag 2D (Tool 6 Bào rãnh + Tool 10 Zigzag ABF_XE_RANH & đường bảo vệ ABF_BVE)
        for (const g of it.grooves) {
          if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
            const isBve = String(g.layer || '').toUpperCase() === 'ABF_BVE';
            ctx.beginPath();
            const [p0x, p0y] = this._p2s(lay, g.path2D[0][0], g.path2D[0][1]);
            ctx.moveTo(p0x, p0y);
            for (let i = 1; i < g.path2D.length; i++) {
              const [px, py] = this._p2s(lay, g.path2D[i][0], g.path2D[i][1]);
              ctx.lineTo(px, py);
            }
            ctx.strokeStyle = this.showLayerColors ? (isBve ? '#0284c7' : '#111827') : '#334155';
            ctx.lineWidth = 1.25;
            ctx.stroke();
            continue;
          }
          if (g.isCenterline && Array.isArray(g.poly) && g.poly.length >= 4) {
            const [p0, p1, p2, p3] = g.poly;
            const l01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
            const l12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
            const linePts = l01 >= l12
              ? [[(p0[0] + p3[0]) * 0.5, (p0[1] + p3[1]) * 0.5], [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]]
              : [[(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5], [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5]];
            const [a0x, a0y] = this._p2s(lay, linePts[0][0], linePts[0][1]);
            const [a1x, a1y] = this._p2s(lay, linePts[1][0], linePts[1][1]);
            const isBve = String(g.layer || '').toUpperCase() === 'ABF_BVE';
            ctx.beginPath();
            ctx.moveTo(a0x, a0y);
            ctx.lineTo(a1x, a1y);
            ctx.strokeStyle = this.showLayerColors ? (isBve ? '#0284c7' : '#111827') : '#334155';
            ctx.lineWidth = 1.3;
            ctx.stroke();
            continue;
          }
          if (g.poly.length < 3) continue;
          ctx.beginPath();
          const [g0x, g0y] = this._p2s(lay, g.poly[0][0], g.poly[0][1]);
          ctx.moveTo(g0x, g0y);
          for (let i = 1; i < g.poly.length; i++) {
            const [gx, gy] = this._p2s(lay, g.poly[i][0], g.poly[i][1]);
            ctx.lineTo(gx, gy);
          }
          ctx.closePath();
          ctx.fillStyle = this.showLayerColors ? 'rgba(99, 102, 241, 0.35)' : 'rgba(71, 85, 105, 0.25)';
          ctx.fill();
          ctx.strokeStyle = this.showLayerColors ? '#4f46e5' : '#334155';
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }

        // 4. Mộng âm Chân Chó (ABF_CHAN_CHO)
        for (const m of it.mortises) {
          if (m.poly.length < 3) continue;
          ctx.beginPath();
          const [m0x, m0y] = this._p2s(lay, m.poly[0][0], m.poly[0][1]);
          ctx.moveTo(m0x, m0y);
          for (let i = 1; i < m.poly.length; i++) {
            const [mx, my] = this._p2s(lay, m.poly[i][0], m.poly[i][1]);
            ctx.lineTo(mx, my);
          }
          ctx.closePath();
          ctx.fillStyle = this.showLayerColors ? 'rgba(22, 163, 74, 0.38)' : 'rgba(71, 85, 105, 0.25)';
          ctx.fill();
          ctx.strokeStyle = this.showLayerColors ? '#15803d' : '#1e293b';
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }

        // 5. Lỗ Cam D16 & Chốt D5
        for (const h of it.holes) {
          const [hx, hy] = this._p2s(lay, h.x, h.y);
          const rPx = Math.max(1.4, h.r * this.zoom);
          ctx.beginPath();
          ctx.arc(hx, hy, rPx, 0, Math.PI * 2);
          ctx.strokeStyle = this.showLayerColors ? (h.type === 'cam' ? '#d97706' : '#0891b2') : '#18181b';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }

        // 6. Luôn hiển thị ID tấm gọn gàng; chỉ hiện đầy đủ Tên tấm + Kích thước khi bật switch "Tên tấm"!
        const boxW = it.w * this.zoom;
        const boxH = it.h * this.zoom;
        if (boxW > 14 && boxH > 12) {
          const [cx, cy] = this._p2s(lay, it.x + it.w * 0.5, it.y + it.h * 0.5);
          ctx.save();
          ctx.translate(cx, cy);
          const forceLabelOnDiagram = this.activeTab === 'labels' && this.labelsDiagramMode;
          const showFullLabel = this.showPanelNames || forceLabelOnDiagram;
          if (boxH > boxW * 1.9 && showFullLabel) ctx.rotate(-Math.PI / 2);
          const maxW = Math.max(boxW, boxH) - 6;
          if (showFullLabel && boxW > 26 && boxH > 16) {
            const fSz = Math.max(8.5, Math.min(13, Math.min(boxW, boxH) * 0.22));
            ctx.fillStyle = '#09090b';
            ctx.font = `700 ${fSz}px "Segoe UI", Arial, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`#${p.panelId} ${p.name}`, 0, -fSz * 0.52, maxW);
            ctx.fillStyle = '#3f3f46';
            ctx.font = `600 ${Math.max(7.5, fSz - 1.5)}px "Segoe UI", Arial, sans-serif`;
            ctx.fillText(`${Math.round(p.h)}×${Math.round(p.w)}`, 0, fSz * 0.58, maxW);
          } else {
            const idSz = Math.max(8, Math.min(13, Math.min(boxW, boxH) * 0.34));
            ctx.fillStyle = '#18181b';
            ctx.font = `800 ${idSz}px "Segoe UI", Arial, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${p.panelId}`, 0, 0, Math.max(12, boxW - 4));
          }
          ctx.restore();
        }
      }
    }
  }

  // --- CẤU HÌNH POST-PROCESSOR & XUẤT G-CODE (.NC) TRỰC TIẾP RA MÁY XƯỞNG ---
  async _loadPersistedNcConfig() {
    let loaded = null;
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.loadNcConfig === 'function') {
      try {
        loaded = await window.miniDrawDesktop.loadNcConfig();
      } catch (_err) {}
    }
    if (!loaded) {
      try {
        const raw = window.localStorage.getItem('minidraw_nc_config_v1');
        if (raw) loaded = JSON.parse(raw);
      } catch (_err) {}
    }
    if (loaded && typeof loaded === 'object') {
      if (Array.isArray(loaded.posts) && loaded.posts.length > 0) {
        // Đảm bảo 3 bộ Post gốc của xưởng luôn có mặt đầy đủ
        const merged = [...loaded.posts];
        for (const defP of DEFAULT_WORKSHOP_POSTS) {
          if (!merged.some((p) => p && p.id === defP.id)) merged.push({ ...defP });
        }
        this.ncPosts = merged;
      }
      if (loaded.cfg && typeof loaded.cfg === 'object') {
        this.ncCfg = { ...DEFAULT_NC_SETTINGS, ...loaded.cfg };
      }
      if (this.activeTab === 'nc') this._renderSidebarTab();
    }
  }

  _persistNcConfig() {
    const payload = { posts: this.ncPosts, cfg: this.ncCfg };
    try {
      window.localStorage.setItem('minidraw_nc_config_v1', JSON.stringify(payload));
    } catch (_err) {}
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveNcConfig === 'function') {
      window.miniDrawDesktop.saveNcConfig(payload);
    }
  }

  getActiveNcPost() {
    return this.ncPosts.find((p) => p.id === this.ncCfg.activePostId) || this.ncPosts[0] || DEFAULT_WORKSHOP_POSTS[0];
  }

  async exportAllNC() {
    if (!this.result || this.result.sheets.length === 0) {
      this.app.setStatus('Chưa có kết quả Nesting để xuất file .NC — hãy bấm Nesting 2D trước!');
      return;
    }
    const post = this.getActiveNcPost();
    const files = buildAllSheetsNC(this.result, post, this.ncCfg).map((f) => ({
      name: f.name,
      content: f.content,
    }));
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveMultipleFiles === 'function') {
      const res = await window.miniDrawDesktop.saveMultipleFiles(
        files,
        `Chọn thư mục xuất ${files.length} file G-Code (${post.name})`
      );
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất ${res.count} file ${post.ext || '.nc'} [Post: ${post.name}] vào: ${res.dirPath}`);
      }
      return;
    }
    for (const f of files) this._downloadText(f.name, f.content, 'text/plain;charset=utf-8');
  }

  async exportSelectedSheetNC() {
    const sh = this.selectedSheet || this.result?.sheets?.[0];
    if (!sh) return;
    const post = this.getActiveNcPost();
    let ext = String(post.ext || '.nc').trim();
    if (!ext.startsWith('.')) ext = `.${ext}`;
    const idx = Math.max(1, (this.result?.sheets?.indexOf(sh) ?? 0) + 1);
    const defaultName = this.ncCfg.namingMode === 'material' && sh.fileBaseName
      ? `${sh.fileBaseName}${ext}`
      : `sheet-${idx}${sh.isFlipSheet ? '-mat2' : ''}${ext}`;
    const content = buildSheetNC(sh, post, this.ncCfg);

    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveTextFile === 'function') {
      const res = await window.miniDrawDesktop.saveTextFile(content, {
        title: `Xuất G-Code tờ ván (${post.name})`,
        defaultName,
        filters: [{ name: `CNC G-Code (*${ext})`, extensions: [ext.replace(/^\./, '')] }],
      });
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất G-Code "${res.fileName}" [Post: ${post.name}].`);
      }
      return;
    }
    this._downloadText(defaultName, content, 'text/plain;charset=utf-8');
  }

  _openPostEditorModal(post) {
    if (!post) return;
    const old = document.getElementById('md-nc-post-modal');
    if (old) old.remove();

    const ov = document.createElement('div');
    ov.id = 'md-nc-post-modal';
    ov.className = 'md-confirm-overlay';
    ov.innerHTML = `
      <div class="md-confirm-box" style="width:520px;max-width:94vw;">
        <div class="md-confirm-head"><span>⚙️ Chỉnh sửa Post Máy CNC — ${post.name}</span></div>
        <div class="md-confirm-body" style="display:flex;flex-direction:column;gap:8px;max-height:70vh;overflow-y:auto;">
          <div style="display:grid;grid-template-columns:1fr 90px 90px;gap:8px;">
            <label style="font-size:11.5px;">Tên máy CNC<input id="pe-name" class="sx-inp" style="width:100%;margin-top:3px;" type="text" value="${(post.name || '').replace(/"/g, '&quot;')}" /></label>
            <label style="font-size:11.5px;">Safe Z<input id="pe-safez" class="sx-inp" style="width:100%;margin-top:3px;" type="number" value="${post.safe_z ?? 40}" /></label>
            <label style="font-size:11.5px;">Đuôi file<input id="pe-ext" class="sx-inp" style="width:100%;margin-top:3px;" type="text" value="${post.ext || '.nc'}" /></label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
            <label style="font-size:11.5px;">Spindle ON<input id="pe-spon" class="sx-inp" style="width:100%;margin-top:3px;" type="text" value="${post.spindle_on || 'M03'}" /></label>
            <label style="font-size:11.5px;">Spindle OFF<input id="pe-spoff" class="sx-inp" style="width:100%;margin-top:3px;" type="text" value="${post.spindle_off || 'M05'}" /></label>
            <label style="font-size:11.5px;">Comment<input id="pe-cmt" class="sx-inp" style="width:100%;margin-top:3px;" type="text" value="${post.comment || 'off'}" placeholder="off hoặc ( ... )" /></label>
          </div>
          <label style="font-size:11.5px;">Header (Đầu chương trình)
            <textarea id="pe-header" rows="4" style="width:100%;margin-top:3px;font-family:Consolas,monospace;font-size:11.5px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:6px;">${post.header || ''}</textarea>
          </label>
          <label style="font-size:11.5px;">Toolchange (Lệnh thay dao tự động ATC)
            <textarea id="pe-tc" rows="4" style="width:100%;margin-top:3px;font-family:Consolas,monospace;font-size:11.5px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:6px;">${post.toolchange || ''}</textarea>
          </label>
          <label style="font-size:11.5px;">Footer (Cuối chương trình &amp; Về gốc đỗ máy)
            <textarea id="pe-footer" rows="4" style="width:100%;margin-top:3px;font-family:Consolas,monospace;font-size:11.5px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:6px;">${post.footer || ''}</textarea>
          </label>
        </div>
        <div class="md-confirm-foot">
          <button id="pe-dup" class="sx-btn" type="button" style="margin-right:auto;">+ Nhân bản thành máy mới</button>
          <button id="pe-cancel" class="sx-btn" type="button">Đóng</button>
          <button id="pe-save" class="sx-btn primary" type="button">💾 Lưu Post</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    const readForm = () => ({
      name: ov.querySelector('#pe-name').value.trim() || 'MAY CNC MOI',
      safe_z: Number(ov.querySelector('#pe-safez').value) || 40,
      clear_z: Number(ov.querySelector('#pe-safez').value) || 40,
      ext: ov.querySelector('#pe-ext').value.trim() || '.nc',
      spindle_on: ov.querySelector('#pe-spon').value.trim() || 'M03',
      spindle_off: ov.querySelector('#pe-spoff').value.trim() || 'M05',
      comment: ov.querySelector('#pe-cmt').value.trim() || 'off',
      header: ov.querySelector('#pe-header').value,
      toolchange: ov.querySelector('#pe-tc').value,
      footer: ov.querySelector('#pe-footer').value,
    });

    ov.querySelector('#pe-cancel').addEventListener('click', () => ov.remove());
    ov.querySelector('#pe-save').addEventListener('click', () => {
      Object.assign(post, readForm());
      this._persistNcConfig();
      this._renderSidebarTab();
      ov.remove();
      this.app.setStatus(`✔ Đã lưu cấu hình Post máy "${post.name}".`);
    });
    ov.querySelector('#pe-dup').addEventListener('click', () => {
      const data = readForm();
      const newPost = {
        ...post,
        ...data,
        id: `post_${Date.now()}`,
        name: `${data.name} (Copy)`,
      };
      this.ncPosts.push(newPost);
      this.ncCfg.activePostId = newPost.id;
      this._persistNcConfig();
      this._renderSidebarTab();
      ov.remove();
      this.app.setStatus(`✔ Đã tạo Post máy mới "${newPost.name}".`);
    });
  }

  _openPostJsonImportModal() {
    const old = document.getElementById('md-nc-json-modal');
    if (old) old.remove();

    const ov = document.createElement('div');
    ov.id = 'md-nc-json-modal';
    ov.className = 'md-confirm-overlay';
    ov.innerHTML = `
      <div class="md-confirm-box" style="width:500px;max-width:94vw;">
        <div class="md-confirm-head"><span>📥 Nhập JSON Post-Processor Máy CNC</span></div>
        <div class="md-confirm-body">
          <p class="md-confirm-detail" style="margin-bottom:6px;">Dán cấu trúc JSON (1 object hoặc mảng <code>[...]</code> các Post máy xưởng) vào bên dưới:</p>
          <textarea id="pj-text" rows="10" placeholder='[{"name": "MAY CNC...", "header": "...", "toolchange": "...", "footer": "..."}]' style="width:100%;font-family:Consolas,monospace;font-size:11.5px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:8px;"></textarea>
        </div>
        <div class="md-confirm-foot">
          <button id="pj-cancel" class="sx-btn" type="button">Hủy</button>
          <button id="pj-ok" class="sx-btn primary" type="button">Nạp Post</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    ov.querySelector('#pj-cancel').addEventListener('click', () => ov.remove());
    ov.querySelector('#pj-ok').addEventListener('click', () => {
      try {
        const parsed = JSON.parse(ov.querySelector('#pj-text').value.trim());
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        let added = 0;
        for (const item of arr) {
          if (!item || typeof item !== 'object' || !item.header) continue;
          const id = item.id || `post_${Date.now()}_${added}`;
          const existingIdx = this.ncPosts.findIndex((p) => p.id === id);
          if (existingIdx >= 0) this.ncPosts[existingIdx] = { ...this.ncPosts[existingIdx], ...item, id };
          else this.ncPosts.push({ unit: 'G21', safe_z: 40, clear_z: 40, ext: '.nc', comment: 'off', spindle_on: 'M03', spindle_off: 'M05', ...item, id });
          this.ncCfg.activePostId = id;
          added++;
        }
        if (added === 0) throw new Error('Không tìm thấy trường header hợp lệ trong JSON.');
        this._persistNcConfig();
        this._renderSidebarTab();
        ov.remove();
        this.app.setStatus(`✔ Đã nạp thành công ${added} bộ Post máy CNC!`);
      } catch (err) {
        this.app.setStatus(`⚠ JSON Post không hợp lệ: ${err.message}`);
      }
    });
  }

  // --- XUẤT SẢN XUẤT (DXF ASPIRE/N2G • BOM EXCEL • TEM 60×40 QR) ---
  async exportAllDXF() {
    if (!this.result || this.result.sheets.length === 0) return;
    const files = this.result.sheets.map((sh) => ({
      name: `${sh.fileBaseName}.dxf`,
      content: buildSheetDXF(sh),
    }));
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveMultipleFiles === 'function') {
      const res = await window.miniDrawDesktop.saveMultipleFiles(files, 'Chọn thư mục xuất bộ file DXF (Aspire / N2G)');
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất ${res.count} file DXF chuẩn Aspire/N2G vào: ${res.dirPath}`);
      }
      return;
    }
    for (const f of files) this._downloadText(f.name, f.content, 'application/dxf');
  }

  async exportSelectedSheetDXF() {
    const sh = this.selectedSheet || this.result?.sheets?.[0];
    if (!sh) return;
    const content = buildSheetDXF(sh);
    const defaultName = `${sh.fileBaseName}.dxf`;
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveTextFile === 'function') {
      const res = await window.miniDrawDesktop.saveTextFile(content, {
        title: 'Xuất file DXF tờ ván (Aspire / N2G)',
        defaultName,
        filters: [{ name: 'AutoCAD DXF (*.dxf)', extensions: ['dxf'] }],
      });
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất DXF "${res.fileName}" chuẩn Aspire / N2G.`);
      }
      return;
    }
    this._downloadText(defaultName, content, 'application/dxf');
  }

  async exportBomCSV() {
    if (!this.result || this.result.sheets.length === 0) return;
    const csv = buildBomCSV(this.result, this.projectName);
    const defaultName = `BOM_${this.projectName}.csv`;
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveTextFile === 'function') {
      const res = await window.miniDrawDesktop.saveTextFile(csv, {
        title: 'Xuất bảng kê vật tư BOM Excel (.csv)',
        defaultName,
        filters: [{ name: 'Excel CSV (*.csv)', extensions: ['csv'] }],
      });
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất bảng kê BOM "${res.fileName}".`);
      }
      return;
    }
    this._downloadText(defaultName, csv, 'text/csv;charset=utf-8');
  }

  async exportSelectedSheetsDXF() {
    if (!this.result || this.result.sheets.length === 0) return;
    const chosen = this.result.sheets.filter((sh) => this.dxfSelectedSheets.has(sh.codeLabel || sh.sheetId));
    if (chosen.length === 0) {
      this.app.setStatus('Hãy tích chọn ít nhất 1 tấm ván để xuất DXF.');
      return;
    }
    const files = chosen.map((sh) => ({
      name: `${sh.fileBaseName}.dxf`,
      content: buildSheetDXF(sh),
    }));
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveMultipleFiles === 'function') {
      const res = await window.miniDrawDesktop.saveMultipleFiles(files, `Chọn thư mục xuất ${files.length} file DXF`);
      if (res && !res.canceled) {
        this.app.setStatus(`✔ Đã xuất ${res.count} file DXF vào: ${res.dirPath}`);
      }
      return;
    }
    for (const f of files) this._downloadText(f.name, f.content, 'application/dxf');
  }

  async printLabels60x40() {
    if (!this.result || this.result.sheets.length === 0) return;
    const html = buildLabels60x40HTML(this.result, this.projectName, {
      ...this.labelOpts,
      selectedPanelIds: this.labelSelectedIds.size > 0 ? this.labelSelectedIds : null,
    });
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.openPrintHtml === 'function') {
      await window.miniDrawDesktop.openPrintHtml(html, `In Tem Nhãn ${this.labelOpts.widthMm}×${this.labelOpts.heightMm}mm — ${this.projectName}`);
      this.app.setStatus(`✔ Đã mở cửa sổ In Tem ${this.labelOpts.widthMm}×${this.labelOpts.heightMm}mm.`);
      return;
    }
    const w = window.open('', '_blank', 'width=760,height=620');
    if (w) { w.document.open(); w.document.write(html); w.document.close(); }
  }

  _downloadText(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
