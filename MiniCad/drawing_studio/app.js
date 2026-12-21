/* global window, document, Image, SheetRenderer */

(function () {
  const syncAppFont = () => {
    try {
      const f = window.localStorage.getItem('minidraw_app_font_v1');
      if (f && f.trim()) document.documentElement.style.setProperty('--app-font', f.trim());
    } catch (_e) {}
  };
  syncAppFont();
  window.addEventListener('storage', (e) => {
    if (e.key === 'minidraw_app_font_v1') syncAppFont();
  });

  const todayStr = () => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  };

  const DEFAULT_RULES = {
    door: ['1.cánh', '1.canh', 'cánh', 'canh', 'door', 'shaker'],
    drawer_front: ['1.mặt hộc', '1.mat hoc', 'mặt hộc', 'mat hoc', 'mat_hoc', 'drawer_front'],
    drawer_box: ['4.hoc keo', '3.thung hoc keo', 'hộc kéo', 'hoc keo', 'drawer'],
    hinge: ['abf_bl', '_abf_hingecup', 'abf_hingecup', 'abf-d35', 'abf_d35', 'banle', 'bản lề', 'hinge', 'd35', 'chén bản lề'],
    glass: ['cánh_kính', 'canh_kinh', 'kính', 'kinh', 'glass'],
    led: ['abf_led', 'máng led', 'mang led', 'dây led', 'day led', 'đèn led', 'den led', 'led'],
    slide: ['ray', 'slide', 'rail', 'tandem'],
    handle: ['tay nắm', 'tay nam', 'handle', 'núm', 'num'],
    rod: ['suốt', 'suot', 'thanh treo', 'treo áo', 'treo ao', 'hanger_rod'],
    piston: ['piston', 'tay nâng', 'tay nang', 'ben hơi', 'aventos']
  };

  let houseSeq = 1;
  function createEmptyHouseProject(name, rulesOverride) {
    const id = `house_${Date.now()}_${houseSeq++}`;
    return {
      id,
      titleBlock: {
        projectName: name || 'Nhà 1',
        address: '',
        phone: '',
        client: '',
        designer: '',
        approver: '',
        date: todayStr(),
        note: 'Đơn vị: mm'
      },
      viewOptions: {
        showDim: true,
        showSwing: true,
        useColor: false,
        strokeWidth: 0.22
      },
      rules: Object.assign({}, DEFAULT_RULES, rulesOverride || {}),
      cabinets: [],
      roomShell: null,
      cloudFileName: '',
      cloudUrl: '',
      cloudUpdatedAt: '',
      cloudRevisions: []
    };
  }

  const initialHouse = createEmptyHouseProject('Nhà 1');

  const state = {
    houses: [initialHouse],
    activeHouseId: initialHouse.id,
    project: initialHouse,
    activePageId: 'catalog',
    selectedViewId: null,
    selectedDimId: null,
    zoom: 1.0,
    drag: null,
    dragDim: null,
    dragPin: null,
    roomImgRect: null,
    // Trạng thái công cụ Quét DIM (kéo thả khung chữ nhật như quét chọn folder)
    manualDimMode: false,
    dimFontSize: 2.5,
    currentEdges: [],
    sweepBox: null,
    previewDims: [],
    // Trạng thái Cloud GitHub (2 tab: đẩy hàng loạt & quản lý xóa)
    cloud: {
      activeTab: 'publish',
      selectedHouseIds: new Set([initialHouse.id]),
      lastBatchResults: [],
      remoteFiles: [],
      selectedDeleteFiles: new Set(),
      pendingDeleteTargets: [],
      expandedHistoryFiles: new Set(),
      hasLoadedRemote: false
    }
  };

  function getHouseById(id) {
    return state.houses.find((h) => h.id === id) || null;
  }

  function switchActiveHouse(houseId) {
    const h = getHouseById(houseId);
    if (!h) return;
    state.activeHouseId = h.id;
    state.project = h;
    state.activePageId = 'catalog';
    state.selectedViewId = null;
    state.selectedDimId = null;
    state.sweepBox = null;
    state.previewDims = [];
    const btnRoom = document.getElementById('btn-load-room');
    if (btnRoom) btnRoom.classList.toggle('btn-accent', Boolean(h.roomShell));
    renderAll();
    scheduleAutoSave();
    setStatus(`Đang làm việc trên "${h.titleBlock.projectName || 'Chưa đặt tên'}" (${h.cabinets.length} tủ).`);
  }

  function addNewHouse() {
    const nextNum = state.houses.length + 1;
    const h = createEmptyHouseProject(`Nhà ${nextNum}`, state.project ? state.project.rules : null);
    state.houses.push(h);
    state.cloud.selectedHouseIds.add(h.id);
    switchActiveHouse(h.id);
    // Focus nhẹ vào ô Tên công trình để người dùng đặt tên nhà ngay nếu muốn
    const tbProj = document.getElementById('tb-project');
    if (tbProj) {
      tbProj.value = h.titleBlock.projectName;
    }
    setStatus(`Đã tạo thêm "${h.titleBlock.projectName}". Chọn tủ trong MiniDraw rồi bấm "📥 Nạp Group" để nạp vào nhà này.`);
  }

  function deleteActiveHouse() {
    if (state.houses.length <= 1) {
      setStatus('Phải giữ ít nhất 1 Nhà trong dự án.');
      return;
    }
    const cur = state.project;
    const removedName = cur?.titleBlock?.projectName || 'Nhà';
    state.houses = state.houses.filter((h) => h.id !== cur.id);
    state.cloud.selectedHouseIds.delete(cur.id);
    switchActiveHouse(state.houses[0].id);
    setStatus(`Đã xóa "${removedName}" khỏi danh sách bản vẽ.`);
  }

  function moveCabinetToNextHouse(cabId) {
    if (state.houses.length < 2) return;
    const curIdx = state.houses.findIndex((h) => h.id === state.activeHouseId);
    if (curIdx < 0) return;
    const targetHouse = state.houses[(curIdx + 1) % state.houses.length];
    const cabIdx = state.project.cabinets.findIndex((c) => c.id === cabId);
    if (cabIdx < 0) return;
    const [cab] = state.project.cabinets.splice(cabIdx, 1);
    targetHouse.cabinets.push(cab);
    if (state.activePageId && state.activePageId.startsWith(`${cabId}__`)) {
      state.activePageId = 'catalog';
    }
    renderAll();
    scheduleAutoSave();
    setStatus(`Đã chuyển "${cab.name}" sang "${targetHouse.titleBlock.projectName}".`);
  }

  function renderHouseBar() {
    const sel = document.getElementById('sel-active-house');
    const delBtn = document.getElementById('btn-delete-house');
    if (!sel) return;
    sel.innerHTML = state.houses
      .map((h, i) => {
        const name = (h.titleBlock && h.titleBlock.projectName) || `Nhà ${i + 1}`;
        const cnt = (h.cabinets || []).length;
        const selected = h.id === state.activeHouseId ? 'selected' : '';
        return `<option value="${h.id}" ${selected}>${escapeHtmlText(name)} (${cnt} tủ)</option>`;
      })
      .join('');
    if (delBtn) delBtn.disabled = state.houses.length <= 1;
  }

  function escapeHtmlText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function slugifyVi(str) {
    let s = String(str || '').toLowerCase();
    const map = [
      [/[àáạảãâầấậẩẫăằắặẳẵ]/g, 'a'],
      [/[èéẹẻẽêềếệểễ]/g, 'e'],
      [/[ìíịỉĩ]/g, 'i'],
      [/[òóọỏõôồốộổỗơờớợởỡ]/g, 'o'],
      [/[ùúụủũưừứựửữ]/g, 'u'],
      [/[ỳýỵỷỹ]/g, 'y'],
      [/đ/g, 'd']
    ];
    map.forEach(([re, rep]) => { s = s.replace(re, rep); });
    return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
  }

  function copyTextSilent(text) {
    const ta = document.createElement('textarea');
    ta.value = String(text || '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, 999999);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function callRuby(action, payload) {
    if (window.sketchup && typeof window.sketchup[action] === 'function') {
      if (payload === undefined) window.sketchup[action]();
      else window.sketchup[action](typeof payload === 'string' ? payload : JSON.stringify(payload));
    } else {
      setStatus(`[Xem thử] Ruby: ${action}`);
    }
  }

  function setStatus(msg) {
    const el = document.getElementById('status-bar');
    if (el) el.textContent = msg;
  }

  function getPages() {
    const pages = [];
    if (state.project.roomOverview && state.project.roomOverview.image) {
      pages.push({
        id: 'room_overview',
        kind: 'room_overview',
        title: '00 • Tổng thể phòng',
        sub: `${state.project.cabinets.length} món đã định vị`,
        enabled: state.project.roomOverview.enabled !== false
      });
    }
    pages.push({
      id: 'catalog',
      kind: 'catalog',
      title: state.modelTitle || 'Danh mục sản phẩm',
      sub: `${state.project.cabinets.length} sản phẩm`,
      enabled: true
    });
    if (state.project.cabinets.length > 0) {
      const projHw = SheetRenderer.aggregateProjectHardware(state.project);
      pages.push({
        id: 'project_hardware',
        kind: 'project_hardware',
        title: '📦 Tổng hợp phụ kiện',
        sub: `${projHw.length} hạng mục (toàn công trình)`,
        enabled: state.project.projectHardwareEnabled !== false
      });
    }
    state.project.cabinets.forEach((cab, idx) => {
      const stt = String(idx + 1).padStart(2, '0');
      const chunks = SheetRenderer.paginateCabinetParts(cab);
      const removed = cab.removedPages || {};
      const cabPages = [];

      if (!removed.p1) {
        cabPages.push({
          id: `${cab.id}__p1`,
          kind: 'cabinet',
          cabinetId: cab.id,
          pageKey: 'p1',
          rawTitle: cab.name,
          sub: 'Bằng • Đứng • Hông • 3D',
          enabled: cab.enabledP1 !== false
        });
      }
      if (!removed.p2) {
        cabPages.push({
          id: `${cab.id}__p2`,
          kind: 'cabinet',
          cabinetId: cab.id,
          pageKey: 'p2',
          rawTitle: cab.name,
          sub: 'Đứng không cánh • Hông phải',
          enabled: cab.enabledP2 !== false
        });
      }

      chunks.forEach((ch, ci) => {
        const pkey = `p3_${ci}`;
        if (removed[pkey]) return;
        const suffix = chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : '';
        cabPages.push({
          id: `${cab.id}__${pkey}`,
          kind: 'partlist',
          cabinetId: cab.id,
          pageKey: pkey,
          chunkIndex: ci,
          rawTitle: `List cấu kiện${suffix}`,
          sub: `${ch.items.length} tấm (2 bảng song song)`,
          enabled: !(cab.disabledPages && cab.disabledPages[pkey])
        });
      });

      if (!removed.p4_hw) {
        cabPages.push({
          id: `${cab.id}__p4_hw`,
          kind: 'hardware',
          cabinetId: cab.id,
          pageKey: 'p4_hw',
          rawTitle: 'List phụ kiện',
          sub: `${(cab.hardware || []).length} nhóm phụ kiện`,
          enabled: !(cab.disabledPages && cab.disabledPages.p4_hw)
        });
      }

      const totalSub = cabPages.length;
      cabPages.forEach((pg, pi) => {
        pg.title = `${stt} - ${pi + 1}/${totalSub} • ${pg.rawTitle}`;
        pages.push(pg);
      });
    });
    return pages;
  }

  function getActivePage() {
    const pages = getPages();
    return pages.find((p) => p.id === state.activePageId) || pages[0];
  }

  function getCabinetById(id) {
    return state.project.cabinets.find((c) => c.id === id) || null;
  }

  let autoSaveTimer = null;
  function scheduleAutoSave() {
    if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
    autoSaveTimer = window.setTimeout(() => {
      autoSaveTimer = null;
      callRuby('save_project', {
        version: 2,
        activeHouseId: state.activeHouseId,
        houses: state.houses
      });
    }, 850);
  }

  function renderAll() {
    renderHouseBar();
    renderPageList();
    renderCanvas();
    syncInspector();
  }

  const GROUP_ACCENTS = ['#2563eb', '#7c3aed', '#059669', '#d97706', '#db2777', '#0891b2'];

  function renderPageList() {
    const pages = getPages();
    const listEl = document.getElementById('page-list');
    document.getElementById('page-count-badge').textContent = String(pages.length);

    const topPages = pages.filter((p) => !p.cabinetId);
    let html = '';

    // 1. Các trang tổng (Danh mục sản phẩm / Tổng thể phòng nếu có)
    topPages.forEach((p) => {
      const activeCls = p.id === state.activePageId ? 'active' : '';
      const delBtn = (p.kind === 'catalog' || p.kind === 'project_hardware') ? '' : `<button class="page-del-btn" data-del-page="${p.id}" title="Xóa trang này">✕</button>`;
      html += `
        <div class="page-item ${activeCls}" data-page-id="${p.id}">
          <div class="page-item-top">
            <input type="checkbox" class="page-chk" data-page-id="${p.id}" ${p.enabled ? 'checked' : ''} />
            <div class="page-item-title">${p.title}</div>
            ${delBtn}
          </div>
          <div class="page-item-sub">${p.sub}</div>
        </div>
      `;
    });

    // 2. Cây thư mục Cha - Con cho từng Group (mỗi Group 1 màu highlight riêng)
    state.project.cabinets.forEach((cab, idx) => {
      const cabPages = pages.filter((p) => p.cabinetId === cab.id);
      if (cabPages.length === 0) return;

      const accent = GROUP_ACCENTS[idx % GROUP_ACCENTS.length];
      const stt = String(idx + 1).padStart(2, '0');
      const isCollapsed = !!cab.treeCollapsed;
      const hasActiveChild = cabPages.some((p) => p.id === state.activePageId);

      const childrenHtml = cabPages
        .map((p, ci) => {
          const activeCls = p.id === state.activePageId ? 'active' : '';
          const shortTitle = `${ci + 1}. ${p.rawTitle || p.title}`;
          return `
            <div class="page-item ${activeCls}" data-page-id="${p.id}">
              <div class="page-item-top">
                <input type="checkbox" class="page-chk" data-page-id="${p.id}" ${p.enabled ? 'checked' : ''} />
                <div class="page-item-title">${shortTitle}</div>
                <button class="page-del-btn" data-del-page="${p.id}" title="Xóa trang này">✕</button>
              </div>
              <div class="page-item-sub">${p.sub}</div>
            </div>
          `;
        })
        .join('');

      const moveBtnHtml = state.houses.length > 1
        ? `<button class="tree-move-btn" data-move-cab="${cab.id}" title="Chuyển tủ này sang Nhà tiếp theo">⇄</button>`
        : '';

      html += `
        <div class="tree-group ${isCollapsed ? 'collapsed' : ''}" style="border-left-color:${accent};${hasActiveChild ? `box-shadow:0 0 0 1px ${accent}55;` : ''}">
          <div class="tree-group-head" data-toggle-cab="${cab.id}">
            <span class="tree-arrow">${isCollapsed ? '▸' : '▾'}</span>
            <span class="tree-stt" style="background:${accent};">${stt}</span>
            <span class="tree-group-name" title="${cab.name}">${cab.name}</span>
            ${moveBtnHtml}
            <button class="page-del-btn" data-del-cab="${cab.id}" title="Xóa toàn bộ Group này">✕</button>
          </div>
          <div class="tree-children">${childrenHtml}</div>
        </div>
      `;
    });

    listEl.innerHTML = html;

    // Thu gọn / mở rộng Group cha
    listEl.querySelectorAll('.tree-group-head').forEach((head) => {
      head.addEventListener('click', (e) => {
        if (e.target.dataset.delCab || e.target.dataset.moveCab) return;
        const cab = getCabinetById(head.dataset.toggleCab);
        if (!cab) return;
        cab.treeCollapsed = !cab.treeCollapsed;
        renderPageList();
      });
    });

    // Chuyển nhanh Group sang Nhà tiếp theo
    listEl.querySelectorAll('[data-move-cab]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveCabinetToNextHouse(btn.dataset.moveCab);
      });
    });

    // Xóa toàn bộ Group từ nút ✕ trên đầu mục cha
    listEl.querySelectorAll('[data-del-cab]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cid = btn.dataset.delCab;
        state.project.cabinets = state.project.cabinets.filter((c) => c.id !== cid);
        if (state.activePageId && state.activePageId.startsWith(`${cid}__`)) {
          state.activePageId = 'catalog';
        }
        state.selectedViewId = null;
        state.selectedDimId = null;
        renderAll();
        scheduleAutoSave();
        setStatus('Đã xóa Group khỏi danh sách bản vẽ.');
      });
    });

    listEl.querySelectorAll('.page-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('page-chk') || e.target.classList.contains('page-del-btn')) return;
        state.activePageId = item.dataset.pageId;
        state.selectedViewId = null;
        state.selectedDimId = null;
        state.sweepBox = null;
        state.previewDims = [];
        renderAll();
      });
    });

    listEl.querySelectorAll('.page-del-btn[data-del-page]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pid = btn.dataset.delPage;
        if (pid === 'room_overview') {
          delete state.project.roomOverview;
          state.activePageId = 'catalog';
          renderAll();
          scheduleAutoSave();
          return;
        }
        if (!pid || !pid.includes('__')) return;
        const [cid, pkey] = pid.split('__');
        const cab = getCabinetById(cid);
        if (!cab) return;
        if (!cab.removedPages) cab.removedPages = {};
        cab.removedPages[pkey] = true;

        const remaining = getPages().filter((pg) => pg.cabinetId === cid);
        if (remaining.length === 0) {
          state.project.cabinets = state.project.cabinets.filter((c) => c.id !== cid);
        }
        if (state.activePageId === pid) {
          const allAfter = getPages();
          state.activePageId = allAfter[0] ? allAfter[0].id : 'catalog';
        }
        renderAll();
        scheduleAutoSave();
        setStatus('Đã xóa trang khỏi danh sách bản vẽ.');
      });
    });

    listEl.querySelectorAll('.page-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const pid = chk.dataset.pageId;
        if (pid === 'room_overview' && state.project.roomOverview) {
          state.project.roomOverview.enabled = chk.checked;
          scheduleAutoSave();
          return;
        }
        if (pid === 'project_hardware') {
          state.project.projectHardwareEnabled = chk.checked;
          scheduleAutoSave();
          return;
        }
        if (pid.includes('__')) {
          const [cid, pkey] = pid.split('__');
          const cab = getCabinetById(cid);
          if (cab) {
            if (pkey === 'p1') cab.enabledP1 = chk.checked;
            else if (pkey === 'p2') cab.enabledP2 = chk.checked;
            else {
              if (!cab.disabledPages) cab.disabledPages = {};
              cab.disabledPages[pkey] = !chk.checked;
            }
            scheduleAutoSave();
          }
        }
      });
    });
  }

  function buildPageSvg(page, pageIndex, totalPages, forPrint) {
    const pageNumLabel = `${pageIndex + 1}/${totalPages}`;
    if (page.kind === 'room_overview') {
      const r = SheetRenderer.renderRoomOverviewSvg(state.project, pageNumLabel);
      return { svg: r.svg, edges: [], imgRect: r.imgRect };
    }
    if (page.kind === 'catalog') {
      return { svg: SheetRenderer.renderCatalogSvg(state.project, pageNumLabel), edges: [] };
    }
    if (page.kind === 'project_hardware') {
      return { svg: SheetRenderer.renderProjectHardwareSheetSvg(state.project, pageNumLabel), edges: [] };
    }
    const cab = getCabinetById(page.cabinetId);
    if (!cab) return { svg: '', edges: [] };

    if (page.kind === 'partlist') {
      return { svg: SheetRenderer.renderPartListSheetSvg(state.project, cab, pageNumLabel, page.chunkIndex || 0), edges: [] };
    }
    if (page.kind === 'hardware') {
      return { svg: SheetRenderer.renderHardwareSheetSvg(state.project, cab, pageNumLabel), edges: [] };
    }

    return SheetRenderer.renderCabinetSheetSvg(
      state.project,
      cab,
      page.pageKey,
      pageNumLabel,
      forPrint ? null : state.selectedViewId,
      forPrint ? null : state.selectedDimId,
      ''
    );
  }

  function renderCanvas() {
    const pages = getPages();
    const active = getActivePage();
    const idx = Math.max(0, pages.findIndex((p) => p.id === active.id));
    const container = document.getElementById('sheet-container');
    const res = buildPageSvg(active, idx, pages.length, false);
    container.innerHTML = res.svg;
    state.currentEdges = res.edges || [];
    state.roomImgRect = res.imgRect || null;
    container.classList.toggle('dim-mode', state.manualDimMode && active.kind === 'cabinet');
    applyZoom();
    bindSvgInteractions();
  }

  function applyZoom() {
    const container = document.getElementById('sheet-container');
    container.style.transform = `scale(${state.zoom})`;
    document.getElementById('zoom-label').textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function clientToSvgMm(svg, clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * SheetRenderer.PAGE_W,
      y: ((clientY - rect.top) / rect.height) * SheetRenderer.PAGE_H
    };
  }

  // Tính chuỗi DIM tự động từ khung quét chuột (marquee box) đi qua các cạnh
  function computeSweepDims(box) {
    if (!box) return [];
    const xMin = Math.min(box.x1, box.x2);
    const xMax = Math.max(box.x1, box.x2);
    const yMin = Math.min(box.y1, box.y2);
    const yMax = Math.max(box.y1, box.y2);
    const bw = xMax - xMin;
    const bh = yMax - yMin;
    if (bw < 1.5 && bh < 1.5) return [];

    const fs = state.dimFontSize || 2.5;
    const preferHorizontal = bw >= bh;

    function buildHorizontalChain() {
      // Tìm tất cả các cạnh đứng (dir === 'v') cắt ngang qua vùng quét
      const hits = state.currentEdges.filter((e) => {
        if (e.dir !== 'v') return false;
        const ex = (e.x1 + e.x2) / 2;
        const eyMin = Math.min(e.y1, e.y2);
        const eyMax = Math.max(e.y1, e.y2);
        return ex >= xMin && ex <= xMax && eyMax >= yMin && eyMin <= yMax;
      });
      if (hits.length < 2) return [];

      // Lấy view có nhiều cạnh trúng nhất để tránh trộn lẫn 2 hình chiếu khác nhau
      const viewCounts = {};
      hits.forEach((h) => { viewCounts[h.viewId] = (viewCounts[h.viewId] || 0) + 1; });
      const topView = Object.keys(viewCounts).sort((a, b) => viewCounts[b] - viewCounts[a])[0];
      const vHits = hits.filter((h) => h.viewId === topView).sort((a, b) => a.x1 - b.x1);

      // Gộp các cạnh trùng X (trong sai số 0.35mm giấy)
      const unique = [];
      vHits.forEach((h) => {
        const last = unique[unique.length - 1];
        if (!last || Math.abs(h.x1 - last.x) > 0.35) {
          unique.push({ x: h.x1, u: h.u1, yRef: (yMin + yMax) / 2 });
        }
      });

      const rawSegments = [];
      const dimY = (yMin + yMax) / 2;
      for (let i = 0; i < unique.length - 1; i++) {
        const a = unique[i];
        const b = unique[i + 1];
        const realLen = Math.round(Math.abs(b.u - a.u));
        if (realLen < 5) continue;
        rawSegments.push({ a, b, realLen, paperSpan: Math.abs(b.x - a.x) });
      }

      // Nếu quét nhiều khoang có kích thước lớn (> 25mm) thì tự bỏ qua các khe độ dày ván (<= 25mm) tránh chồng chữ
      const hasLarge = rawSegments.some((s) => s.realLen > 25);
      const filtered = hasLarge ? rawSegments.filter((s) => s.realLen > 25) : rawSegments;

      const dims = [];
      filtered.forEach((seg, idx) => {
        // Nếu 2 đoạn kề nhau quá hẹp trên giấy (< 5mm), tự so le nhẹ để không đè chữ
        const stagger = seg.paperSpan < 5.0 && idx % 2 === 1 ? -4.2 : 0;
        dims.push({
          id: `mdim_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`,
          dir: 'h',
          x1: seg.a.x,
          y1: seg.a.yRef,
          x2: seg.b.x,
          y2: seg.b.yRef,
          dimPos: dimY + stagger,
          lenMm: seg.realLen,
          fontSize: fs
        });
      });
      return dims;
    }

    function buildVerticalChain() {
      // Tìm tất cả các cạnh ngang (dir === 'h') nhìn thấy cắt ngang qua vùng quét
      const hits = state.currentEdges.filter((e) => {
        if (e.dir !== 'h') return false;
        const ey = (e.y1 + e.y2) / 2;
        const exMin = Math.min(e.x1, e.x2);
        const exMax = Math.max(e.x1, e.x2);
        return ey >= yMin && ey <= yMax && exMax >= xMin && exMin <= xMax;
      });
      if (hits.length < 2) return [];

      const viewCounts = {};
      hits.forEach((h) => { viewCounts[h.viewId] = (viewCounts[h.viewId] || 0) + 1; });
      const topView = Object.keys(viewCounts).sort((a, b) => viewCounts[b] - viewCounts[a])[0];
      const hHits = hits.filter((h) => h.viewId === topView).sort((a, b) => a.y1 - b.y1);

      const unique = [];
      hHits.forEach((h) => {
        const last = unique[unique.length - 1];
        if (!last || Math.abs(h.y1 - last.y) > 0.35) {
          unique.push({ y: h.y1, v: h.v1, xRef: (xMin + xMax) / 2 });
        }
      });

      const rawSegments = [];
      const dimX = (xMin + xMax) / 2;
      for (let i = 0; i < unique.length - 1; i++) {
        const a = unique[i];
        const b = unique[i + 1];
        const realLen = Math.round(Math.abs(b.v - a.v));
        if (realLen < 5) continue;
        rawSegments.push({ a, b, realLen, paperSpan: Math.abs(b.y - a.y) });
      }

      const hasLarge = rawSegments.some((s) => s.realLen > 25);
      const filtered = hasLarge ? rawSegments.filter((s) => s.realLen > 25) : rawSegments;

      const dims = [];
      filtered.forEach((seg, idx) => {
        const stagger = seg.paperSpan < 5.0 && idx % 2 === 1 ? -4.2 : 0;
        dims.push({
          id: `mdim_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`,
          dir: 'v',
          x1: seg.a.xRef,
          y1: seg.a.y,
          x2: seg.b.xRef,
          y2: seg.b.y,
          dimPos: dimX + stagger,
          lenMm: seg.realLen,
          fontSize: fs
        });
      });
      return dims;
    }

    if (preferHorizontal) {
      const hChain = buildHorizontalChain();
      return hChain.length > 0 ? hChain : buildVerticalChain();
    }
    const vChain = buildVerticalChain();
    return vChain.length > 0 ? vChain : buildHorizontalChain();
  }

  function updateDimPreviewLayer() {
    const layer = document.getElementById('dim-preview-layer');
    if (!layer) return;

    if (!state.sweepBox) {
      layer.innerHTML = '';
      return;
    }

    const bx = Math.min(state.sweepBox.x1, state.sweepBox.x2);
    const by = Math.min(state.sweepBox.y1, state.sweepBox.y2);
    const bw = Math.abs(state.sweepBox.x2 - state.sweepBox.x1);
    const bh = Math.abs(state.sweepBox.y2 - state.sweepBox.y1);

    const rectSvg = `<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" fill="rgba(37,99,235,0.10)" stroke="#2563eb" stroke-width="0.3" stroke-dasharray="1.6 1.2" pointer-events="none" />`;
    const dimsSvg = (state.previewDims || []).map((d) => SheetRenderer.drawManualDim(d, true, false)).join('');
    layer.innerHTML = rectSvg + dimsSvg;
  }

  function getSelectedDimObj() {
    const page = getActivePage();
    if (page.kind !== 'cabinet' || !state.selectedDimId) return null;
    const cab = getCabinetById(page.cabinetId);
    const list = cab && cab.manualDims && cab.manualDims[page.pageKey];
    return list ? list.find((d) => d.id === state.selectedDimId) || null : null;
  }

  function deleteSelectedDim() {
    const page = getActivePage();
    if (page.kind !== 'cabinet' || !state.selectedDimId) return;
    const cab = getCabinetById(page.cabinetId);
    if (!cab || !cab.manualDims || !cab.manualDims[page.pageKey]) return;
    cab.manualDims[page.pageKey] = cab.manualDims[page.pageKey].filter((d) => d.id !== state.selectedDimId);
    state.selectedDimId = null;
    renderCanvas();
    syncInspector();
    setStatus('Đã xóa DIM đang chọn.');
  }

  function bindSvgInteractions() {
    const svg = document.querySelector('#sheet-container svg');
    if (!svg) return;
    const page = getActivePage();

    // Kéo thả các ghim [01], [02], [03] trên trang Tổng thể phòng
    if (page.kind === 'room_overview' && state.project.roomOverview) {
      svg.querySelectorAll('.room-pin-item').forEach((g) => {
        g.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const cid = g.dataset.pinCab;
          const mk = (state.project.roomOverview.markers || []).find((m) => m.cabinetId === cid);
          if (!mk || !state.roomImgRect) return;
          state.dragPin = { mk };
        });
      });
      return;
    }

    // Chọn & kéo ra/vào từng DIM thủ công (hoạt động ở cả chế độ thường lẫn chế độ Quét DIM)
    svg.querySelectorAll('.manual-dim-item').forEach((g) => {
      g.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (page.kind !== 'cabinet') return;
        const cab = getCabinetById(page.cabinetId);
        const list = cab && cab.manualDims && cab.manualDims[page.pageKey];
        if (!list) return;
        const dim = list.find((d) => d.id === g.dataset.dimId);
        if (!dim) return;

        state.selectedDimId = dim.id;
        state.selectedViewId = null;
        const pt = clientToSvgMm(svg, e.clientX, e.clientY);
        state.dragDim = { dim, startX: pt.x, startY: pt.y, origPos: dim.dimPos };
        renderCanvas();
        syncInspector();
        setStatus(`Đang chọn DIM ${dim.lenMm} mm — Kéo chuột để đẩy ra/vào, chỉnh cỡ chữ bên phải, hoặc nhấn Delete để xóa.`);
      });
    });

    // Chế độ Quét DIM: kéo thả khung chọn giống quét thư mục trên màn hình
    if (state.manualDimMode && page.kind === 'cabinet') {
      svg.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const pt = clientToSvgMm(svg, e.clientX, e.clientY);
        state.selectedDimId = null;
        state.sweepBox = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
        state.previewDims = [];
        updateDimPreviewLayer();
      });
      return;
    }

    // Chế độ thường: chọn & kéo di chuyển hình chiếu
    svg.querySelectorAll('.svg-view-group').forEach((g) => {
      g.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const viewId = g.dataset.viewId;
        state.selectedViewId = viewId;
        state.selectedDimId = null;

        if (page.kind !== 'cabinet') return;
        const cab = getCabinetById(page.cabinetId);
        const viewCfg = cab && cab.layout && cab.layout[page.pageKey].find((v) => v.id === viewId);
        if (!viewCfg) return;

        const pt = clientToSvgMm(svg, e.clientX, e.clientY);
        state.drag = { viewCfg, startMouseX: pt.x, startMouseY: pt.y, origX: viewCfg.x, origY: viewCfg.y };
        renderCanvas();
        syncInspector();
      });
    });

    svg.addEventListener('mousedown', (e) => {
      if (e.target === svg || e.target.tagName === 'rect') {
        if ((state.selectedViewId !== null || state.selectedDimId !== null) && !state.drag && !state.dragDim) {
          state.selectedViewId = null;
          state.selectedDimId = null;
          renderCanvas();
          syncInspector();
        }
      }
    });
  }

  window.addEventListener('mousemove', (e) => {
    const svg = document.querySelector('#sheet-container svg');
    if (!svg) return;

    if (state.dragPin && state.roomImgRect) {
      const pt = clientToSvgMm(svg, e.clientX, e.clientY);
      const r = state.roomImgRect;
      state.dragPin.mk.u = Math.max(0.03, Math.min(0.97, (pt.x - r.x) / r.w));
      state.dragPin.mk.v = Math.max(0.05, Math.min(0.96, (pt.y - r.y) / r.h));
      renderCanvas();
      return;
    }

    if (state.dragDim) {
      const pt = clientToSvgMm(svg, e.clientX, e.clientY);
      const d = state.dragDim.dim;
      if (d.dir === 'h') {
        d.dimPos = Math.round((state.dragDim.origPos + (pt.y - state.dragDim.startY)) * 2) / 2;
      } else {
        d.dimPos = Math.round((state.dragDim.origPos + (pt.x - state.dragDim.startX)) * 2) / 2;
      }
      renderCanvas();
      return;
    }

    if (state.sweepBox) {
      const pt = clientToSvgMm(svg, e.clientX, e.clientY);
      state.sweepBox.x2 = pt.x;
      state.sweepBox.y2 = pt.y;
      state.previewDims = computeSweepDims(state.sweepBox);
      updateDimPreviewLayer();
      if (state.previewDims.length > 0) {
        setStatus(`Quét được ${state.previewDims.length} kích thước — Thả chuột để chốt DIM.`);
      }
      return;
    }

    if (state.drag) {
      const pt = clientToSvgMm(svg, e.clientX, e.clientY);
      state.drag.viewCfg.x = Math.round((state.drag.origX + (pt.x - state.drag.startMouseX)) * 2) / 2;
      state.drag.viewCfg.y = Math.round((state.drag.origY + (pt.y - state.drag.startMouseY)) * 2) / 2;
      renderCanvas();
    }
  });

  window.addEventListener('mouseup', () => {
    const didMove = !!(state.drag || state.dragDim || state.dragPin);
    if (state.drag) state.drag = null;
    if (state.dragDim) state.dragDim = null;
    if (state.dragPin) state.dragPin = null;
    if (didMove) scheduleAutoSave();

    if (state.sweepBox) {
      const page = getActivePage();
      const cab = page.kind === 'cabinet' ? getCabinetById(page.cabinetId) : null;
      const created = state.previewDims || [];
      if (cab && created.length > 0) {
        if (!cab.manualDims) cab.manualDims = { p1: [], p2: [] };
        if (!cab.manualDims[page.pageKey]) cab.manualDims[page.pageKey] = [];
        created.forEach((d) => cab.manualDims[page.pageKey].push(d));
        state.selectedDimId = created[created.length - 1].id;
        scheduleAutoSave();
        setStatus(`Đã tạo ${created.length} DIM — Click vào từng DIM để kéo ra/vào, chỉnh cỡ chữ hoặc bấm Delete để xóa.`);
      } else {
        setStatus('Không có cạnh nào được quét qua — Hãy kéo khung rộng hơn qua ít nhất 2 cạnh.');
      }
      state.sweepBox = null;
      state.previewDims = [];
      renderCanvas();
      syncInspector();
    }
  });

  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape' && state.manualDimMode) {
      toggleManualDimMode(false);
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && !isTyping && state.selectedDimId) {
      e.preventDefault();
      deleteSelectedDim();
    }
  });

  function toggleManualDimMode(forceVal) {
    state.manualDimMode = typeof forceVal === 'boolean' ? forceVal : !state.manualDimMode;
    state.sweepBox = null;
    state.previewDims = [];
    const btn = document.getElementById('btn-manual-dim');
    btn.classList.toggle('btn-active', state.manualDimMode);
    if (state.manualDimMode) {
      setStatus('Chế độ Quét DIM: Kéo thả khung chuột quét ngang hoặc dọc qua các cạnh muốn đo (Esc để tắt).');
    } else {
      setStatus('Đã tắt chế độ Quét DIM.');
    }
    renderCanvas();
  }

  // --- Inspector ---
  function syncInspector() {
    const page = getActivePage();
    const cab = page.cabinetId ? getCabinetById(page.cabinetId) : null;

    const viewControls = document.getElementById('view-controls');
    const viewEmpty = document.getElementById('view-empty-hint');
    if (page.kind === 'cabinet' && cab && state.selectedViewId) {
      const viewCfg = cab.layout[page.pageKey].find((v) => v.id === state.selectedViewId);
      if (viewCfg) {
        viewControls.classList.remove('hidden');
        viewEmpty.classList.add('hidden');
        document.getElementById('inp-view-title').value = viewCfg.title || '';
        document.getElementById('sel-view-scale').value = String(viewCfg.scale || 'auto');
        document.getElementById('sel-stroke-width').value = String(state.project.viewOptions.strokeWidth || 0.22);
      }
    } else {
      viewControls.classList.add('hidden');
      viewEmpty.classList.remove('hidden');
    }

    const cabControls = document.getElementById('cab-controls');
    const cabEmpty = document.getElementById('cab-empty-hint');
    if (cab) {
      cabControls.classList.remove('hidden');
      cabEmpty.classList.add('hidden');
      document.getElementById('inp-cab-name').value = cab.name || '';
      document.getElementById('inp-cab-qty').value = cab.quantity || 1;
      document.getElementById('inp-cab-note').value = cab.note || '';
      const d = cab.dimensions || {};
      const partCount = (cab.parts || []).length;
      const doorCount = (cab.parts || []).filter((p) => p.role === 'door' || p.role === 'glass').length;
      document.getElementById('cab-summary-box').innerHTML =
        `<b>Kích thước:</b> ${Math.round(d.width || 0)} × ${Math.round(d.depth || 0)} × ${Math.round(d.height || 0)} mm<br/>` +
        `<b>Tổng cấu kiện:</b> ${partCount} tấm (${doorCount} cánh)`;

      const hwList = cab.hardware || [];
      const hwBox = document.getElementById('cab-hardware-box');
      if (hwList.length === 0) {
        hwBox.innerHTML = '<div class="muted-hint">Chưa phát hiện phụ kiện (kiểm tra Tag/tên trong tab Nhận diện).</div>';
      } else {
        hwBox.innerHTML = hwList
          .map(
            (h) =>
              `<div class="hw-item"><span>${h.name}${h.note ? ` <small style="color:#94a0b8">(${h.note})</small>` : ''}</span><span class="hw-qty">${h.qty} ${h.unit}</span></div>`
          )
          .join('');
      }
    } else {
      cabControls.classList.add('hidden');
      cabEmpty.classList.remove('hidden');
    }

    const tb = state.project.titleBlock;
    document.getElementById('tb-project').value = tb.projectName || '';
    document.getElementById('tb-address').value = tb.address || '';
    document.getElementById('tb-phone').value = tb.phone || '';

    const r = state.project.rules;
    ['door', 'drawer_front', 'drawer_box', 'hinge', 'led', 'slide', 'handle', 'rod', 'piston'].forEach((k) => {
      const el = document.getElementById(`rule-${k}`);
      if (el) el.value = (r[k] || []).join(', ');
    });

    document.getElementById('chk-dim').checked = !!state.project.viewOptions.showDim;
    document.getElementById('chk-color').checked = !!state.project.viewOptions.useColor;

    const selDim = getSelectedDimObj();
    const curFs = selDim ? (Number(selDim.fontSize) || 2.5) : state.dimFontSize;
    document.getElementById('inp-dim-font').value = String(curFs);
    document.getElementById('dim-font-val').textContent = `${curFs.toFixed(1)} mm`;
  }

  function readRulesFromUi() {
    const out = {
      glass: state.project.rules.glass || ['cánh_kính', 'canh_kinh', 'kính', 'kinh', 'glass']
    };
    ['door', 'drawer_front', 'drawer_box', 'hinge', 'led', 'slide', 'handle', 'rod', 'piston'].forEach((k) => {
      const el = document.getElementById(`rule-${k}`);
      out[k] = (el ? el.value : '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    });
    state.project.rules = out;
    return out;
  }

  // Chuyển 1 chuỗi SVG khổ A4 ngang sang ảnh JPEG độ phân giải cao (2376x1680 px) để đóng gói thành file .pdf thật
  function renderSvgToJpeg(svgString, widthPx, heightPx) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const sizedSvg = svgString.replace('<svg ', `<svg width="${widthPx}" height="${heightPx}" `);
      const svgBase64 = window.btoa(unescape(encodeURIComponent(sizedSvg)));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = widthPx;
        canvas.height = heightPx;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, widthPx, heightPx);
        ctx.drawImage(img, 0, 0, widthPx, heightPx);
        resolve({
          dataUri: canvas.toDataURL('image/jpeg', 0.92),
          width: widthPx,
          height: heightPx
        });
      };
      img.onerror = () => reject(new Error('Không thể render SVG sang ảnh để đóng gói PDF.'));
      img.src = `data:image/svg+xml;base64,${svgBase64}`;
    });
  }

  async function exportDirectPdf() {
    const enabledPages = getPages().filter((p) => p.enabled);
    if (enabledPages.length === 0) {
      setStatus('Không có trang nào được chọn để xuất PDF.');
      return;
    }

    setStatus(`Đang dựng ${enabledPages.length} trang PDF độ nét cao...`);
    try {
      const rendered = [];
      for (let i = 0; i < enabledPages.length; i++) {
        const res = buildPageSvg(enabledPages[i], i, enabledPages.length, true);
        const jpeg = await renderSvgToJpeg(res.svg, 2376, 1680);
        rendered.push(jpeg);
      }
      callRuby('export_pdf_direct', {
        defaultName: state.project.titleBlock.projectName || 'Ban_Ve_Lap_Rap',
        pages: rendered
      });
    } catch (err) {
      setStatus(`Lỗi dựng PDF: ${err.message}`);
    }
  }

  function bindUiEvents() {
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(tab.dataset.tab).classList.add('active');
      });
    });

    document.getElementById('btn-load-cabinet').addEventListener('click', () => {
      setStatus('Đang quét tủ 3D, bản lề & phụ kiện từ SketchUp...');
      callRuby('load_cabinet', { rules: readRulesFromUi() });
    });

    document.getElementById('btn-load-room').addEventListener('click', () => {
      setStatus('Đang quét vỏ phòng (tường + sàn) từ SketchUp...');
      callRuby('load_room_shell');
    });

    document.getElementById('btn-refresh-cabinet').addEventListener('click', () => {
      const page = getActivePage();
      if (!page.cabinetId) {
        setStatus('Hãy chọn một trang tủ để cập nhật.');
        return;
      }
      const cab = getCabinetById(page.cabinetId);
      setStatus('Đang cập nhật hình học & phụ kiện từ SketchUp...');
      callRuby('refresh_cabinet', {
        cabinetId: cab.id,
        persistentId: cab.persistent_id,
        frontRotation: cab.front_rotation_deg || 0,
        rules: readRulesFromUi()
      });
    });

    document.getElementById('btn-manual-dim').addEventListener('click', () => toggleManualDimMode());

    document.getElementById('inp-dim-font').addEventListener('input', (e) => {
      const val = Number(e.target.value) || 2.5;
      state.dimFontSize = val;
      document.getElementById('dim-font-val').textContent = `${val.toFixed(1)} mm`;
      const selDim = getSelectedDimObj();
      if (selDim) {
        selDim.fontSize = val;
        renderCanvas();
      }
    });

    document.getElementById('btn-apply-dim-font-all').addEventListener('click', () => {
      const page = getActivePage();
      if (page.kind !== 'cabinet') return;
      const cab = getCabinetById(page.cabinetId);
      const list = cab && cab.manualDims && cab.manualDims[page.pageKey];
      if (!list || list.length === 0) return;
      list.forEach((d) => { d.fontSize = state.dimFontSize; });
      renderCanvas();
      setStatus(`Đã đổi cỡ chữ ${state.dimFontSize.toFixed(1)} mm cho toàn bộ ${list.length} DIM trên trang.`);
    });

    document.getElementById('btn-delete-selected-dim').addEventListener('click', () => deleteSelectedDim());

    document.getElementById('btn-clear-manual-dims').addEventListener('click', () => {
      const page = getActivePage();
      if (page.kind !== 'cabinet') return;
      const cab = getCabinetById(page.cabinetId);
      if (cab && cab.manualDims) {
        cab.manualDims[page.pageKey] = [];
        state.selectedDimId = null;
        renderCanvas();
        syncInspector();
        setStatus('Đã xóa toàn bộ DIM tay trên trang hiện tại.');
      }
    });

    document.getElementById('chk-dim').addEventListener('change', (e) => {
      state.project.viewOptions.showDim = e.target.checked;
      renderCanvas();
      scheduleAutoSave();
    });
    document.getElementById('chk-color').addEventListener('change', (e) => {
      state.project.viewOptions.useColor = e.target.checked;
      renderCanvas();
      scheduleAutoSave();
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      state.zoom = Math.min(2.2, +(state.zoom + 0.15).toFixed(2));
      applyZoom();
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      state.zoom = Math.max(0.45, +(state.zoom - 0.15).toFixed(2));
      applyZoom();
    });
    document.getElementById('btn-zoom-fit').addEventListener('click', () => {
      const vp = document.getElementById('canvas-viewport');
      const zx = (vp.clientWidth - 56) / 891;
      const zy = (vp.clientHeight - 76) / 630;
      state.zoom = Math.max(0.5, Math.min(1.5, +Math.min(zx, zy).toFixed(2)));
      applyZoom();
    });

    document.getElementById('canvas-viewport').addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        state.zoom = Math.max(0.45, Math.min(2.2, +(state.zoom + (e.deltaY < 0 ? 0.1 : -0.1)).toFixed(2)));
        applyZoom();
      },
      { passive: false }
    );

    document.getElementById('btn-delete-cabinet').addEventListener('click', () => {
      const page = getActivePage();
      if (!page.cabinetId) return;
      state.project.cabinets = state.project.cabinets.filter((c) => c.id !== page.cabinetId);
      state.activePageId = 'catalog';
      state.selectedViewId = null;
      renderAll();
      setStatus('Đã xóa tủ khỏi bản vẽ.');
    });

    document.getElementById('inp-view-title').addEventListener('input', (e) => {
      const page = getActivePage();
      const cab = page.kind === 'cabinet' ? getCabinetById(page.cabinetId) : null;
      const v = cab && cab.layout[page.pageKey].find((x) => x.id === state.selectedViewId);
      if (v) {
        v.title = e.target.value;
        renderCanvas();
      }
    });
    document.getElementById('sel-view-scale').addEventListener('change', (e) => {
      const page = getActivePage();
      const cab = page.kind === 'cabinet' ? getCabinetById(page.cabinetId) : null;
      const v = cab && cab.layout[page.pageKey].find((x) => x.id === state.selectedViewId);
      if (v) {
        v.scale = e.target.value;
        renderCanvas();
      }
    });
    document.getElementById('sel-stroke-width').addEventListener('change', (e) => {
      state.project.viewOptions.strokeWidth = Number(e.target.value);
      renderCanvas();
    });
    document.getElementById('btn-reset-layout').addEventListener('click', () => {
      const page = getActivePage();
      const cab = page.cabinetId ? getCabinetById(page.cabinetId) : null;
      if (cab) {
        cab.layout = SheetRenderer.createDefaultCabinetLayout();
        renderCanvas();
      }
    });

    document.getElementById('inp-cab-name').addEventListener('input', (e) => {
      const page = getActivePage();
      const cab = page.cabinetId ? getCabinetById(page.cabinetId) : null;
      if (cab) {
        cab.name = e.target.value;
        renderPageList();
        renderCanvas();
      }
    });
    document.getElementById('inp-cab-qty').addEventListener('input', (e) => {
      const page = getActivePage();
      const cab = page.cabinetId ? getCabinetById(page.cabinetId) : null;
      if (cab) {
        cab.quantity = Math.max(1, Number(e.target.value) || 1);
        renderCanvas();
      }
    });
    document.getElementById('inp-cab-note').addEventListener('input', (e) => {
      const page = getActivePage();
      const cab = page.cabinetId ? getCabinetById(page.cabinetId) : null;
      if (cab) {
        cab.note = e.target.value;
        renderCanvas();
      }
    });

    [
      ['tb-project', 'projectName'],
      ['tb-address', 'address'],
      ['tb-phone', 'phone']
    ].forEach(([elId, prop]) => {
      document.getElementById(elId).addEventListener('input', (e) => {
        state.project.titleBlock[prop] = e.target.value;
        if (prop === 'projectName') renderHouseBar();
        renderCanvas();
        scheduleAutoSave();
      });
    });

    // Thanh chọn / thêm / xóa Nhà trong cột trái
    document.getElementById('sel-active-house').addEventListener('change', (e) => {
      switchActiveHouse(e.target.value);
    });
    document.getElementById('btn-add-house').addEventListener('click', () => addNewHouse());
    document.getElementById('btn-delete-house').addEventListener('click', () => deleteActiveHouse());

    document.getElementById('btn-save-rules').addEventListener('click', () => {
      const rules = readRulesFromUi();
      setStatus('Đang lưu từ khóa nhận diện mặc định vào SketchUp...');
      callRuby('save_rules', rules);
    });

    document.getElementById('btn-apply-rules').addEventListener('click', () => {
      readRulesFromUi();
      const page = getActivePage();
      if (page.cabinetId) {
        const cab = getCabinetById(page.cabinetId);
        callRuby('refresh_cabinet', {
          cabinetId: cab.id,
          persistentId: cab.persistent_id,
          rules: state.project.rules
        });
      } else {
        setStatus('Đã áp dụng từ khóa nhận diện.');
      }
    });

    // Nút Xuất 3D Web (.html tương tác offline)
    document.getElementById('btn-export-html').addEventListener('click', () => {
      if (state.project.cabinets.length === 0) {
        setStatus('Hãy nạp ít nhất 1 tủ trước khi xuất 3D Web.');
        return;
      }
      const enabledPages = getPages().filter((p) => p.enabled);
      const svgPages = enabledPages.map((p, i) => ({
        title: p.title,
        svg: buildPageSvg(p, i, enabledPages.length, true).svg
      }));
      setStatus('Đang đóng gói file Web 3D + 2D tương tác (.html)...');
      callRuby('export_interactive_html', {
        project: state.project,
        svgPages
      });
    });

    // =========================================================================
    // MODAL GITHUB PAGES 2 TAB: ĐẨY NHIỀU NHÀ (GHI ĐÈ GIỮ QR) & QUẢN LÝ XÓA
    // =========================================================================
    const cloudModal = document.getElementById('cloud-modal');
    const cloudStatus = document.getElementById('cloud-status');
    const cloudConfigSec = document.getElementById('cloud-config-section');
    const cloudPanePublish = document.getElementById('cloud-pane-publish');
    const cloudPaneManage = document.getElementById('cloud-pane-manage');
    const cloudBatchResult = document.getElementById('cloud-batch-result');
    const cloudResultCards = document.getElementById('cloud-result-cards');
    const cloudDeleteConfirm = document.getElementById('cloud-delete-confirm');
    const cloudManageQrPreview = document.getElementById('cloud-manage-qr-preview');

    function setCloudStatus(msg, isError) {
      cloudStatus.textContent = msg;
      cloudStatus.style.color = isError ? '#fca5a5' : '#93c5fd';
      cloudStatus.classList.remove('hidden');
    }

    function readCloudConfigFromUi() {
      return {
        username: (document.getElementById('gh-user').value || '').trim(),
        repo: (document.getElementById('gh-repo').value || '').trim(),
        branch: 'main',
        token: (document.getElementById('gh-token').value || '').trim()
      };
    }

    function hasFullCloudConfig() {
      const cfg = readCloudConfigFromUi();
      return Boolean(cfg.username && cfg.repo && cfg.token);
    }

    function switchCloudTab(tabName) {
      state.cloud.activeTab = tabName;
      document.getElementById('cloud-tab-btn-publish').classList.toggle('active', tabName === 'publish');
      document.getElementById('cloud-tab-btn-manage').classList.toggle('active', tabName === 'manage');
      cloudPanePublish.classList.toggle('hidden', tabName !== 'publish');
      cloudPaneManage.classList.toggle('hidden', tabName !== 'manage');
      if (tabName === 'publish') {
        renderCloudHouseList();
      } else if (tabName === 'manage') {
        if (!state.cloud.hasLoadedRemote && hasFullCloudConfig()) {
          requestCloudFileList();
        } else {
          renderCloudManageList();
        }
      }
    }

    function renderCloudHouseList() {
      const box = document.getElementById('cloud-house-list');
      if (!box) return;
      const createNew = Boolean(document.getElementById('chk-cloud-create-new')?.checked);
      const html = state.houses.map((h, i) => {
        const name = (h.titleBlock && h.titleBlock.projectName) || `Nhà ${i + 1}`;
        const cnt = (h.cabinets || []).length;
        const canPush = cnt > 0;
        const checked = canPush && state.cloud.selectedHouseIds.has(h.id);
        const targetFile = h.cloudFileName || `${slugifyVi(name) || 'ban-ve-3d'}.html`;
        const remoteMatch = state.cloud.remoteFiles.find((f) => f.fileName === targetFile);
        let pillHtml = '';
        if (!canPush) {
          pillHtml = `<span class="cloud-pill cloud-pill-empty">Chưa có tủ</span>`;
        } else if (createNew) {
          pillHtml = `<span class="cloud-pill cloud-pill-new">Tạo link mới</span>`;
        } else if (h.cloudFileName || remoteMatch) {
          pillHtml = `<span class="cloud-pill cloud-pill-overwrite" title="Sẽ ghi đè file ${escapeHtmlText(targetFile)} để giữ nguyên Link & QR cũ">Ghi đè giữ QR cũ</span>`;
        } else {
          pillHtml = `<span class="cloud-pill cloud-pill-new">Đẩy mới</span>`;
        }
        const subText = canPush
          ? `${cnt} tủ • File: <code>${escapeHtmlText(createNew ? `${slugifyVi(name) || 'ban-ve-3d'}-<ngày-giờ>.html` : targetFile)}</code>${h.cloudUpdatedAt ? ` • Sửa gần nhất: ${escapeHtmlText(h.cloudUpdatedAt)}` : ''}`
          : 'Chuyển sang nhà này và bấm "📥 Nạp Group" để thêm tủ trước khi đẩy.';

        return `
          <label class="cloud-house-row ${canPush ? '' : 'disabled'}">
            <input type="checkbox" class="cloud-house-chk" data-house-id="${h.id}" ${checked ? 'checked' : ''} ${canPush ? '' : 'disabled'} />
            <div class="cloud-house-info">
              <div class="cloud-house-name">
                <span>🏠 ${escapeHtmlText(name)}</span>
                ${pillHtml}
              </div>
              <div class="cloud-house-sub">${subText}</div>
            </div>
          </label>
        `;
      }).join('');
      box.innerHTML = html;

      box.querySelectorAll('.cloud-house-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          const hid = chk.dataset.houseId;
          if (chk.checked) state.cloud.selectedHouseIds.add(hid);
          else state.cloud.selectedHouseIds.delete(hid);
        });
      });
    }

    function renderCloudBatchResults() {
      const results = state.cloud.lastBatchResults || [];
      if (results.length === 0) {
        cloudBatchResult.classList.add('hidden');
        return;
      }
      cloudBatchResult.classList.remove('hidden');
      cloudResultCards.innerHTML = results.map((r, idx) => {
        if (!r.ok) {
          return `
            <div class="cloud-result-card is-error">
              <div class="form-stack" style="flex:1;">
                <b style="color:#fca5a5;">✕ ${escapeHtmlText(r.projectName || r.fileName || 'Nhà')}</b>
                <div class="muted-hint" style="margin:0;color:#fecaca;">${escapeHtmlText(r.error || 'Lỗi không xác định')}</div>
              </div>
            </div>
          `;
        }
        const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(r.url)}`;
        const badge = r.overwritten
          ? `<span class="cloud-pill cloud-pill-overwrite">Đã ghi đè • Giữ nguyên QR cũ</span>`
          : `<span class="cloud-pill cloud-pill-new">Link mới tạo</span>`;
        return `
          <div class="cloud-result-card">
            <div class="cloud-result-qr">
              <img src="${qrSrc}" alt="QR ${escapeHtmlText(r.projectName)}" />
            </div>
            <div class="form-stack" style="flex:1;min-width:0;">
              <div class="cloud-house-name">
                <span>🏠 ${escapeHtmlText(r.projectName)}</span>
                ${badge}
              </div>
              <div class="muted-hint" style="margin:0;">🕒 Cập nhật: <b>${escapeHtmlText(r.updatedAt || '')}</b> • File: <code>${escapeHtmlText(r.fileName)}</code></div>
              <input type="text" class="cloud-res-url" value="${escapeHtmlText(r.url)}" readonly style="background:var(--bg-input);border:1px solid var(--border);border-radius:4px;color:var(--text);padding:4px 7px;font-size:11px;" />
              <div class="field-row">
                <button class="btn btn-accent btn-xs" data-copy-res-idx="${idx}" style="flex:1;">📋 Copy link Zalo</button>
                <button class="btn btn-primary btn-xs" data-open-res-idx="${idx}">🌐 Mở thử</button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      cloudResultCards.querySelectorAll('[data-copy-res-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = results[Number(btn.dataset.copyResIdx)];
          if (r && r.url && copyTextSilent(r.url)) {
            setCloudStatus(`✔ Đã copy link "${r.projectName}"! Nhấn Ctrl+V để dán vào Zalo.`, false);
          }
        });
      });
      cloudResultCards.querySelectorAll('[data-open-res-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = results[Number(btn.dataset.openResIdx)];
          if (r && r.url) callRuby('open_external_url', r.url);
        });
      });
    }

    function triggerCloudBatchPublish() {
      const cfg = readCloudConfigFromUi();
      if (!cfg.username || !cfg.repo || !cfg.token) {
        cloudConfigSec.classList.remove('hidden');
        setCloudStatus('Vui lòng nhập đầy đủ GitHub Username, Tên Repo và Token.', true);
        return;
      }
      const createNew = Boolean(document.getElementById('chk-cloud-create-new')?.checked);
      const selectedHouses = state.houses.filter(
        (h) => (h.cabinets || []).length > 0 && state.cloud.selectedHouseIds.has(h.id)
      );
      if (selectedHouses.length === 0) {
        setCloudStatus('Hãy tích chọn ít nhất 1 Nhà (đã nạp tủ) để đẩy lên GitHub.', true);
        return;
      }

      const payloadHouses = selectedHouses.map((h) => ({
        houseId: h.id,
        project: h,
        targetFileName: createNew ? '' : (h.cloudFileName || ''),
        createNew
      }));

      setCloudStatus(`Đang đẩy ${payloadHouses.length} nhà lên GitHub Pages... Vui lòng chờ giây lát.`, false);
      document.getElementById('btn-publish-cloud').disabled = true;
      if (state.cloud.pendingTimer) window.clearTimeout(state.cloud.pendingTimer);
      state.cloud.pendingTimer = window.setTimeout(() => {
        document.getElementById('btn-publish-cloud').disabled = false;
        setCloudStatus('Quá thời gian phản hồi từ MiniDraw. Nếu bạn vừa cập nhật phần mềm, hãy tắt hẳn MiniDraw rồi mở lại nhé!', true);
      }, 60000);
      callRuby('publish_cloud_batch', { config: cfg, houses: payloadHouses });
    }

    function requestCloudFileList() {
      const cfg = readCloudConfigFromUi();
      if (!cfg.username || !cfg.repo || !cfg.token) {
        cloudConfigSec.classList.remove('hidden');
        setCloudStatus('Vui lòng nhập đầy đủ GitHub Username, Tên Repo và Token để tải danh sách.', true);
        return;
      }
      setCloudStatus('Đang tải danh sách bản vẽ trực tiếp từ GitHub...', false);
      if (state.cloud.listTimer) window.clearTimeout(state.cloud.listTimer);
      state.cloud.listTimer = window.setTimeout(() => {
        setCloudStatus('Không nhận được phản hồi từ tiến trình chính MiniDraw. Hãy tắt hẳn MiniDraw và mở lại để nạp bản cập nhật mới!', true);
      }, 20000);
      callRuby('list_cloud_3d', { config: cfg });
    }

    function updateCloudDeleteBtnState() {
      const cnt = state.cloud.selectedDeleteFiles.size;
      const btn = document.getElementById('btn-cloud-delete-selected');
      const span = document.getElementById('cloud-selected-del-count');
      if (span) span.textContent = String(cnt);
      if (btn) btn.disabled = cnt === 0;
    }

    function askConfirmDeleteCloud(targets) {
      if (!targets || targets.length === 0) return;
      state.cloud.pendingDeleteTargets = targets;
      const txtEl = document.getElementById('cloud-delete-confirm-text');
      if (targets.length === 1) {
        txtEl.textContent = `Xác nhận xóa vĩnh viễn "${targets[0].projectName || targets[0].fileName}" khỏi GitHub?`;
      } else {
        txtEl.textContent = `Xác nhận xóa vĩnh viễn ${targets.length} bản vẽ đã chọn khỏi GitHub?`;
      }
      cloudDeleteConfirm.classList.remove('hidden');
    }

    function renderCloudManageList() {
      const box = document.getElementById('cloud-manage-list');
      const countBadge = document.getElementById('cloud-manage-count');
      if (!box) return;
      const allFiles = state.cloud.remoteFiles || [];
      if (countBadge) countBadge.textContent = String(allFiles.length);

      const q = String(document.getElementById('inp-cloud-search')?.value || '').trim().toLowerCase();
      const filtered = q
        ? allFiles.filter(
            (f) =>
              String(f.projectName || '').toLowerCase().includes(q) ||
              String(f.fileName || '').toLowerCase().includes(q)
          )
        : allFiles;

      if (!state.cloud.hasLoadedRemote) {
        box.innerHTML = `<div class="muted-hint" style="text-align:center;padding:18px;">Bấm <b>🔄 Tải lại từ GitHub</b> để xem danh sách các nhà đang có trên Repo.</div>`;
        updateCloudDeleteBtnState();
        return;
      }

      if (filtered.length === 0) {
        box.innerHTML = `<div class="muted-hint" style="text-align:center;padding:18px;">${allFiles.length === 0 ? 'Chưa có file bản vẽ 3D (.html) nào trên GitHub.' : 'Không tìm thấy nhà nào khớp từ khóa.'}</div>`;
        updateCloudDeleteBtnState();
        return;
      }

      box.innerHTML = filtered.map((f) => {
        const checked = state.cloud.selectedDeleteFiles.has(f.fileName) ? 'checked' : '';
        const revs = Array.isArray(f.revisions) ? f.revisions : [];
        const isExpanded = state.cloud.expandedHistoryFiles.has(f.fileName);
        const revLabel = f.updatedAt
          ? `🕒 Cập nhật: <b>${escapeHtmlText(f.updatedAt)}</b>${revs.length > 1 ? ` (${revs.length} lần)` : ''}`
          : 'File cũ (chưa có lịch sử ngày giờ)';
        const cabInfo = typeof f.cabinetCount === 'number' ? ` • ${f.cabinetCount} tủ` : '';
        const revBtnHtml = revs.length > 0
          ? `<button class="btn btn-xs" data-toggle-rev="${escapeHtmlText(f.fileName)}" title="Xem lịch sử ngày giờ chỉnh sửa">🕒 Lịch sử (${revs.length})</button>`
          : '';
        const revBoxHtml = isExpanded && revs.length > 0
          ? `<div class="cloud-rev-box">
              ${revs.map((rv, i) => `
                <div class="cloud-rev-item">
                  <span>#${revs.length - i} • <b>${escapeHtmlText(rv.action || 'Cập nhật')}</b>${typeof rv.cabinetCount === 'number' ? ` (${rv.cabinetCount} tủ)` : ''}</span>
                  <span style="color:#93c5fd;">${escapeHtmlText(rv.at || '')}</span>
                </div>
              `).join('')}
            </div>`
          : '';

        return `
          <div class="cloud-file-row">
            <div class="cloud-file-main">
              <input type="checkbox" class="cloud-del-chk" data-file-name="${escapeHtmlText(f.fileName)}" ${checked} />
              <div class="cloud-file-meta">
                <div class="cloud-file-title">
                  <span>🏠 ${escapeHtmlText(f.projectName)}</span>
                  <span class="badge">${formatBytes(f.size)}</span>
                </div>
                <div class="cloud-file-sub">
                  <code>${escapeHtmlText(f.fileName)}</code>${cabInfo} • ${revLabel}
                </div>
              </div>
              <div class="cloud-file-actions">
                ${revBtnHtml}
                <button class="btn btn-xs" data-qr-file="${escapeHtmlText(f.fileName)}" title="Xem lại Mã QR">📱 QR</button>
                <button class="btn btn-accent btn-xs" data-copy-file="${escapeHtmlText(f.fileName)}" title="Copy link gửi Zalo">📋 Link</button>
                <button class="btn btn-primary btn-xs" data-open-file="${escapeHtmlText(f.fileName)}" title="Mở xem trên trình duyệt">🌐</button>
                <button class="btn btn-danger btn-xs" data-del-file="${escapeHtmlText(f.fileName)}" title="Xóa khỏi GitHub">🗑️</button>
              </div>
            </div>
            ${revBoxHtml}
          </div>
        `;
      }).join('');

      box.querySelectorAll('.cloud-del-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          const fn = chk.dataset.fileName;
          if (chk.checked) state.cloud.selectedDeleteFiles.add(fn);
          else state.cloud.selectedDeleteFiles.delete(fn);
          updateCloudDeleteBtnState();
        });
      });

      box.querySelectorAll('[data-toggle-rev]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fn = btn.dataset.toggleRev;
          if (state.cloud.expandedHistoryFiles.has(fn)) state.cloud.expandedHistoryFiles.delete(fn);
          else state.cloud.expandedHistoryFiles.add(fn);
          renderCloudManageList();
        });
      });

      box.querySelectorAll('[data-qr-file]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = allFiles.find((x) => x.fileName === btn.dataset.qrFile);
          if (!f) return;
          document.getElementById('cloud-manage-qr-title').textContent = `🏠 ${f.projectName}`;
          document.getElementById('cloud-manage-qr-meta').textContent =
            `${f.fileName}${f.updatedAt ? ` • Cập nhật: ${f.updatedAt}` : ''}`;
          document.getElementById('cloud-manage-qr-url').value = f.url;
          document.getElementById('cloud-manage-qr-img').src =
            `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(f.url)}`;
          cloudManageQrPreview.classList.remove('hidden');
        });
      });

      box.querySelectorAll('[data-copy-file]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = allFiles.find((x) => x.fileName === btn.dataset.copyFile);
          if (f && copyTextSilent(f.url)) {
            setCloudStatus(`✔ Đã copy link "${f.projectName}"! Dán thẳng vào Zalo (Ctrl+V).`, false);
          }
        });
      });

      box.querySelectorAll('[data-open-file]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = allFiles.find((x) => x.fileName === btn.dataset.openFile);
          if (f && f.url) callRuby('open_external_url', f.url);
        });
      });

      box.querySelectorAll('[data-del-file]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = allFiles.find((x) => x.fileName === btn.dataset.delFile);
          if (f) askConfirmDeleteCloud([f]);
        });
      });

      updateCloudDeleteBtnState();
    }

    window.__renderCloudHouseList = renderCloudHouseList;
    window.__renderCloudBatchResults = renderCloudBatchResults;
    window.__renderCloudManageList = renderCloudManageList;

    document.getElementById('btn-share-cloud').addEventListener('click', () => {
      cloudStatus.classList.add('hidden');
      cloudDeleteConfirm.classList.add('hidden');
      // Tự động thu gọn phần cấu hình nếu đã lưu sẵn Username/Repo/Token
      cloudConfigSec.classList.toggle('hidden', hasFullCloudConfig());
      // Mặc định tích chọn nhà đang mở (nếu có tủ)
      if ((state.project.cabinets || []).length > 0) {
        state.cloud.selectedHouseIds.add(state.activeHouseId);
      }
      renderCloudHouseList();
      renderCloudBatchResults();
      cloudModal.classList.remove('hidden');
      if (hasFullCloudConfig() && !state.cloud.hasLoadedRemote) {
        callRuby('list_cloud_3d', { config: readCloudConfigFromUi() });
      }
    });

    document.getElementById('btn-close-cloud').addEventListener('click', () => cloudModal.classList.add('hidden'));
    cloudModal.addEventListener('click', (e) => {
      if (e.target === cloudModal) cloudModal.classList.add('hidden');
    });

    document.getElementById('cloud-tab-btn-publish').addEventListener('click', () => switchCloudTab('publish'));
    document.getElementById('cloud-tab-btn-manage').addEventListener('click', () => switchCloudTab('manage'));
    document.getElementById('btn-toggle-gh-config').addEventListener('click', () => {
      cloudConfigSec.classList.toggle('hidden');
    });

    document.getElementById('btn-save-cloud').addEventListener('click', () => {
      const cfg = readCloudConfigFromUi();
      setCloudStatus('Đang lưu cấu hình GitHub...', false);
      callRuby('save_cloud_config', cfg);
    });

    document.getElementById('btn-cloud-select-all').addEventListener('click', () => {
      const pushable = state.houses.filter((h) => (h.cabinets || []).length > 0);
      const allSelected = pushable.length > 0 && pushable.every((h) => state.cloud.selectedHouseIds.has(h.id));
      if (allSelected) {
        state.cloud.selectedHouseIds.clear();
      } else {
        pushable.forEach((h) => state.cloud.selectedHouseIds.add(h.id));
      }
      renderCloudHouseList();
    });

    document.getElementById('chk-cloud-create-new').addEventListener('change', () => renderCloudHouseList());
    document.getElementById('btn-publish-cloud').addEventListener('click', () => triggerCloudBatchPublish());

    document.getElementById('btn-copy-all-cloud-links').addEventListener('click', () => {
      const okList = (state.cloud.lastBatchResults || []).filter((r) => r.ok && r.url);
      if (okList.length === 0) return;
      const lines = okList.map((r) => `🏠 ${r.projectName}: ${r.url}`).join('\n');
      if (copyTextSilent(lines)) {
        setCloudStatus(`✔ Đã copy ${okList.length} link (kèm tên nhà)! Nhấn Ctrl+V để gửi vào Zalo.`, false);
      }
    });

    document.getElementById('inp-cloud-search').addEventListener('input', () => renderCloudManageList());
    document.getElementById('btn-cloud-refresh-list').addEventListener('click', () => requestCloudFileList());
    document.getElementById('btn-cloud-delete-selected').addEventListener('click', () => {
      const targets = (state.cloud.remoteFiles || []).filter((f) => state.cloud.selectedDeleteFiles.has(f.fileName));
      askConfirmDeleteCloud(targets);
    });

    document.getElementById('btn-cloud-confirm-no').addEventListener('click', () => {
      state.cloud.pendingDeleteTargets = [];
      cloudDeleteConfirm.classList.add('hidden');
    });

    document.getElementById('btn-cloud-confirm-yes').addEventListener('click', () => {
      const targets = state.cloud.pendingDeleteTargets || [];
      cloudDeleteConfirm.classList.add('hidden');
      if (targets.length === 0) return;
      const cfg = readCloudConfigFromUi();
      setCloudStatus(`Đang xóa ${targets.length} file khỏi GitHub...`, false);
      callRuby('delete_cloud_3d', {
        config: cfg,
        files: targets.map((t) => ({ fileName: t.fileName, sha: t.sha }))
      });
    });

    document.getElementById('btn-close-manage-qr').addEventListener('click', () => {
      cloudManageQrPreview.classList.add('hidden');
    });
    document.getElementById('btn-copy-manage-qr-url').addEventListener('click', () => {
      const u = document.getElementById('cloud-manage-qr-url').value;
      if (u && copyTextSilent(u)) {
        setCloudStatus('✔ Đã copy link! Nhấn Ctrl+V để dán vào Zalo.', false);
      }
    });
    document.getElementById('btn-open-manage-qr-url').addEventListener('click', () => {
      const u = document.getElementById('cloud-manage-qr-url').value;
      if (u) callRuby('open_external_url', u);
    });

    // Nút Xuất file PDF -> lưu trực tiếp file .pdf thật
    document.getElementById('btn-export-pdf').addEventListener('click', () => exportDirectPdf());

    // Nút In A4 -> in trực tiếp ra giấy khổ A4
    document.getElementById('btn-print-a4').addEventListener('click', () => {
      const enabledPages = getPages().filter((p) => p.enabled);
      if (enabledPages.length === 0) return;
      const printEl = document.getElementById('print-container');
      printEl.innerHTML = enabledPages
        .map((p, i) => `<div class="print-page">${buildPageSvg(p, i, enabledPages.length, true).svg}</div>`)
        .join('');
      window.print();
    });
  }

  window.AppBridge = {
    onInit(payload) {
      const mTitle = payload.modelName || payload.modelTitle || '';
      if (mTitle) {
        state.modelTitle = mTitle;
      }
      const incomingRules = payload.rules || payload.defaultRules || null;
      if (incomingRules) {
        state.project.rules = Object.assign({}, state.project.rules, incomingRules);
      }
      if (payload.cloudConfig) {
        document.getElementById('gh-user').value = payload.cloudConfig.username || '';
        document.getElementById('gh-repo').value = payload.cloudConfig.repo || '';
        document.getElementById('gh-token').value = payload.cloudConfig.token || '';
      }

      let restored = null;
      if (payload.project && typeof payload.project === 'object') {
        restored = payload.project;
      } else if (payload.savedProjectJson) {
        try { restored = JSON.parse(payload.savedProjectJson); } catch (_err) { restored = null; }
      }

      if (restored && restored.version === 2 && Array.isArray(restored.houses) && restored.houses.length > 0) {
        state.houses = restored.houses;
        const active = state.houses.find((h) => h.id === restored.activeHouseId) || state.houses[0];
        state.activeHouseId = active.id;
        state.project = active;
        state.cloud.selectedHouseIds = new Set(state.houses.filter((h) => (h.cabinets || []).length > 0).map((h) => h.id));
        const totalCabs = state.houses.reduce((sum, h) => sum + ((h.cabinets || []).length), 0);
        setStatus(`Đã khôi phục ${state.houses.length} nhà (${totalCabs} tủ).`);
      } else if (restored && Array.isArray(restored.cabinets)) {
        if (!restored.id) restored.id = state.project.id;
        state.houses = [restored];
        state.activeHouseId = restored.id;
        state.project = restored;
        state.cloud.selectedHouseIds = new Set([restored.id]);
        setStatus(`Đã khôi phục ${restored.cabinets.length} tủ.`);
      } else if (mTitle) {
        state.project.titleBlock.projectName = mTitle;
      }
      renderAll();
    },

    onCabinetLoaded(res) {
      if (!res || res.cancelled) {
        setStatus('Đã hủy nạp tủ.');
        return;
      }
      if (res.error) {
        setStatus(`Lỗi: ${res.error}`);
        return;
      }
      const cab = res.cabinet;
      cab.layout = SheetRenderer.createDefaultCabinetLayout();
      cab.manualDims = { p1: [], p2: [] };
      cab.enabledP1 = true;
      cab.enabledP2 = true;
      cab.enabledP3 = true;
      state.project.cabinets.push(cab);
      state.activePageId = `${cab.id}__p1`;
      state.selectedViewId = null;
      renderAll();
      scheduleAutoSave();
      const hwCount = (cab.hardware || []).length;
      setStatus(`Đã nạp "${cab.name}" (${cab.parts.length} tấm, ${cab.hinge_count || 0} bản lề, ${hwCount} nhóm phụ kiện) — Tự động lưu.`);
    },

    onCabinetRefreshed(res) {
      if (!res || res.error) {
        setStatus(`Lỗi cập nhật: ${res ? res.error : 'Không rõ'}`);
        return;
      }
      const idx = state.project.cabinets.findIndex((c) => c.id === res.cabinetId);
      if (idx >= 0) {
        const old = state.project.cabinets[idx];
        const updated = res.cabinet;
        updated.name = old.name;
        updated.quantity = old.quantity;
        updated.note = old.note;
        updated.layout = old.layout || SheetRenderer.createDefaultCabinetLayout();
        updated.manualDims = old.manualDims || { p1: [], p2: [] };
        updated.enabledP1 = old.enabledP1;
        updated.enabledP2 = old.enabledP2;
        updated.enabledP3 = old.enabledP3;
        state.project.cabinets[idx] = updated;
        renderAll();
        setStatus(`Đã cập nhật "${updated.name}" (${updated.hinge_count || 0} bản lề).`);
      }
    },

    onViewCaptured(res) {
      if (!res || res.error) {
        setStatus(`Lỗi chụp view: ${res ? res.error : 'Không rõ'}`);
        return;
      }
      const cab = getCabinetById(res.cabinetId);
      if (cab) {
        cab.perspective_image = res.image;
        renderCanvas();
        setStatus(`Đã cập nhật ảnh Phối cảnh cho "${cab.name}".`);
      }
    },

    onRoomShellLoaded(res) {
      if (!res || res.error) {
        setStatus(`Lỗi nạp vỏ phòng: ${res ? res.error : 'Không rõ'}`);
        return;
      }
      state.project.roomShell = res.roomShell;
      const wCnt = (res.roomShell.wall_faces || []).length;
      const fCnt = (res.roomShell.floor_faces || []).length;
      const btn = document.getElementById('btn-load-room');
      if (btn) btn.classList.add('btn-accent');
      scheduleAutoSave();
      setStatus(`✔ Đã nạp tường "${res.roomShell.name}" (${wCnt} mặt tường, ${fCnt} mặt sàn) — Bấm "🔗 Lấy link ĐT" hoặc "🌐 Xuất 3D Web" để xem Toàn phòng 3D!`);
    },

    onRoomCaptured(res) {
      if (!res || res.error) {
        setStatus(`Lỗi chụp tổng thể phòng: ${res ? res.error : 'Không rõ'}`);
        return;
      }
      state.project.roomOverview = {
        image: res.image,
        aspect: res.aspect,
        markers: res.markers || [],
        enabled: true
      };
      state.activePageId = 'room_overview';
      renderAll();
      setStatus(`Đã tạo trang Tổng thể phòng với ${(res.markers || []).length} ghim định vị (kéo thả nhãn tím để chỉnh vị trí nếu muốn).`);
    },

    onProjectSaved(_res) {
      // Auto-save chạy ngầm nhẹ nhàng, không làm phiền thanh trạng thái
    },

    onExcelExported(res) {
      if (res && res.ok) setStatus(`Đã xuất Excel: ${res.path}`);
      else if (res && res.error) setStatus(`Lỗi xuất Excel: ${res.error}`);
    },

    onPdfExported(res) {
      if (res && res.ok) setStatus(`Đã xuất file PDF (${res.pageCount} trang): ${res.path}`);
      else if (res && res.error) setStatus(`Lỗi xuất PDF: ${res.error}`);
    },

    onHtmlExported(res) {
      if (res && res.ok) setStatus(`Đã xuất file 3D Web tương tác: ${res.path}`);
      else if (res && res.error) setStatus(`Lỗi xuất 3D Web: ${res.error}`);
    },

    onRulesSaved(res) {
      if (res && res.ok) setStatus(res.message);
      else if (res && res.error) setStatus(`Lỗi lưu từ khóa: ${res.error}`);
    },

    onCloudConfigSaved(res) {
      const box = document.getElementById('cloud-status');
      if (box) {
        box.textContent = res && res.ok ? `✔ ${res.message}` : `Lỗi: ${res ? res.error : 'Không rõ'}`;
        box.style.color = res && res.ok ? '#86efac' : '#fca5a5';
        box.classList.remove('hidden');
      }
    },

    onCloudPublished(res) {
      // Tương thích ngược nếu gọi publish đơn lẻ
      window.AppBridge.onCloudBatchPublished(
        res && res.ok
          ? { ok: true, results: [res], successCount: 1, totalCount: 1, message: res.message }
          : { ok: false, results: [], error: res ? res.error : 'Không thể đẩy lên GitHub.' }
      );
    },

    onCloudBatchPublished(res) {
      if (state.cloud.pendingTimer) {
        window.clearTimeout(state.cloud.pendingTimer);
        state.cloud.pendingTimer = null;
      }
      const btnPub = document.getElementById('btn-publish-cloud');
      if (btnPub) btnPub.disabled = false;
      const box = document.getElementById('cloud-status');
      if (res && Array.isArray(res.results) && res.results.length > 0) {
        state.cloud.lastBatchResults = res.results;
        res.results.forEach((r) => {
          if (r && r.ok && r.houseId) {
            const h = getHouseById(r.houseId);
            if (h) {
              h.cloudFileName = r.fileName || h.cloudFileName;
              h.cloudUrl = r.url || h.cloudUrl;
              h.cloudUpdatedAt = r.updatedAt || h.cloudUpdatedAt;
              h.cloudRevisions = Array.isArray(r.revisions) ? r.revisions : (h.cloudRevisions || []);
            }
          }
        });
        scheduleAutoSave();
      }
      if (res && res.ok) {
        if (box) {
          box.textContent = `✔ ${res.message}`;
          box.style.color = '#86efac';
          box.classList.remove('hidden');
        }
        setStatus(res.message);
        // Đồng bộ lại danh sách file GitHub ở nền để tab Quản lý luôn mới nhất
        const cfg = {
          username: (document.getElementById('gh-user').value || '').trim(),
          repo: (document.getElementById('gh-repo').value || '').trim(),
          branch: 'main',
          token: (document.getElementById('gh-token').value || '').trim()
        };
        if (cfg.username && cfg.repo && cfg.token) {
          callRuby('list_cloud_3d', { config: cfg });
        }
      } else if (box) {
        box.textContent = `Lỗi: ${res ? res.error : 'Không thể đẩy lên GitHub.'}`;
        box.style.color = '#fca5a5';
        box.classList.remove('hidden');
      }
      // Cập nhật lại giao diện kết quả & danh sách nhà
      const modal = document.getElementById('cloud-modal');
      if (modal && !modal.classList.contains('hidden')) {
        document.getElementById('chk-cloud-create-new').dispatchEvent(new Event('change'));
        // Gọi render batch results thông qua helper
        if (typeof window.__renderCloudBatchResults === 'function') window.__renderCloudBatchResults();
      }
    },

    onCloudListLoaded(res) {
      if (state.cloud.listTimer) {
        window.clearTimeout(state.cloud.listTimer);
        state.cloud.listTimer = null;
      }
      const box = document.getElementById('cloud-status');
      if (res && res.ok && Array.isArray(res.files)) {
        state.cloud.remoteFiles = res.files;
        state.cloud.hasLoadedRemote = true;
        // Giữ lại các checkbox chọn xóa vẫn còn tồn tại
        const validSet = new Set(res.files.map((f) => f.fileName));
        state.cloud.selectedDeleteFiles.forEach((fn) => {
          if (!validSet.has(fn)) state.cloud.selectedDeleteFiles.delete(fn);
        });
        if (box && box.textContent.includes('Đang tải danh sách')) {
          box.textContent = `✔ Đã tải ${res.files.length} bản vẽ đang lưu trên GitHub.`;
          box.style.color = '#86efac';
          box.classList.remove('hidden');
        }
        if (typeof window.__renderCloudManageList === 'function') window.__renderCloudManageList();
        if (typeof window.__renderCloudHouseList === 'function') window.__renderCloudHouseList();
      } else if (res && res.error && box) {
        box.textContent = `Lỗi: ${res.error}`;
        box.style.color = '#fca5a5';
        box.classList.remove('hidden');
      }
    },

    onCloudFilesDeleted(res) {
      const box = document.getElementById('cloud-status');
      if (res && res.ok) {
        const delSet = new Set(res.deleted || []);
        state.cloud.remoteFiles = state.cloud.remoteFiles.filter((f) => !delSet.has(f.fileName));
        delSet.forEach((fn) => {
          state.cloud.selectedDeleteFiles.delete(fn);
          state.cloud.expandedHistoryFiles.delete(fn);
          // Nếu nhà trong phiên hiện tại từng trỏ tới file vừa xóa -> gỡ liên kết cloudFileName
          state.houses.forEach((h) => {
            if (h.cloudFileName === fn) {
              h.cloudFileName = '';
              h.cloudUrl = '';
            }
          });
        });
        scheduleAutoSave();
        const qrUrl = document.getElementById('cloud-manage-qr-url')?.value || '';
        if (qrUrl && (res.deleted || []).some((fn) => qrUrl.endsWith(`/${fn}`))) {
          document.getElementById('cloud-manage-qr-preview')?.classList.add('hidden');
        }
        if (box) {
          box.textContent = `✔ ${res.message}`;
          box.style.color = '#86efac';
          box.classList.remove('hidden');
        }
        setStatus(res.message);
        if (typeof window.__renderCloudManageList === 'function') window.__renderCloudManageList();
        if (typeof window.__renderCloudHouseList === 'function') window.__renderCloudHouseList();
      } else if (box) {
        box.textContent = `Lỗi: ${res ? res.error : 'Không xóa được file trên GitHub.'}`;
        box.style.color = '#fca5a5';
        box.classList.remove('hidden');
      }
    },

    onQrLabelsExported(res) {
      const box = document.getElementById('cloud-status');
      if (res && res.ok) {
        if (box) {
          box.textContent = `✔ Đã mở trang in ${res.count} tem QR (chọn khổ A4 / 50×30 / 70×40 rồi nhấn Ctrl+P để in).`;
          box.style.color = '#86efac';
          box.classList.remove('hidden');
        }
      } else if (res && res.error && box) {
        box.textContent = `Lỗi: ${res.error}`;
        box.style.color = '#fca5a5';
        box.classList.remove('hidden');
      }
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    bindUiEvents();
    renderAll();
    callRuby('ready');
  });
})();
