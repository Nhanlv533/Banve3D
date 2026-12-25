// SanXuatUiController.js — Thanh công cụ SanXuat CNC nổi & Bảng cấu hình HUD kiểu ZSU trên bản Web
// Tích hợp trọn bộ 6 công cụ từ SketchUp PC:
//   1. Studio dựng tủ 3D (Tủ áo, Tủ bếp, Bàn)
//   2. Chia ván (Đợt ngang / Hồi đứng)
//   3. Dán cạnh thông minh (Tự bật X-Ray, Hồng 1.0/0.5mm & Chặn Đỏ, Alt+A)
//   4. Rải Cam & Chốt ABF (Né Camera, Chân chỉ bắt Đáy, bỏ qua ngăn kéo & cánh)
//   5. Mộng Chân Chó CNC (ABF_CHAN_CHO khử dao Ø6)
//   6. Khấu Âm Dương CNC (WASM Solid 3D + khử dao ăn đáy chuẩn ZSU)
//   + Đồng bộ Tên tấm & Chiều vân ABF (0° / 90°) + Xuất thẳng .skmini.json sang SketchUp PC

import { SolidEntity } from '../core/SceneModel.js';
import {
  buildWardrobePanels,
  buildKitchenPanels,
  buildBedPanels,
  buildDeskPanels,
} from '../core/SanXuatStudioBuilders.js';
import { StudioPreview3D } from './StudioPreview3D.js';

const CUSTOM_LIBRARY_LS_KEY = 'minidraw_custom_library_v1';

export class SanXuatUiController {
  constructor(app) {
    this.app = app;
    this.activeTool = null; // 'studio' | 'divide' | 'edge' | 'cam' | 'chancho' | 'khau' | null
    this._prevXray = null;
    this._studioPreview = null;
    this._studioActiveTab = 'wardrobe';
    this._selectedSavedLibId = null;
    this.customLibrary = [];
    this._loadCustomLibrary();

    this.toolbarEl = document.getElementById('sx-cnc-toolbar');
    this.panelEl = document.getElementById('sx-cnc-panel');
    this.panelTitleEl = document.getElementById('sx-panel-title');
    this.panelBodyEl = document.getElementById('sx-panel-body');
    this.btnCloseEl = document.getElementById('sx-panel-close');
    this.groovePresetsEl = document.getElementById('sx-groove-presets');
    this.groovePresetsListEl = document.getElementById('sx-gp-list');

    if (this.toolbarEl) this._bindToolbar();
    this._syncLabelSelectionButtons();
    this.app.model.on('selection', () => this._syncLabelSelectionButtons());
    this.app.model.on('change', () => this._syncLabelSelectionButtons());
    if (this.btnCloseEl) {
      this.btnCloseEl.addEventListener('click', () => this.closePanel());
    }
    this._initMobileCncControls();

    // Phím tắt Alt+A cho Dán cạnh tự động & phím ` (Backquote / 192) ẩn/hiện nhanh bảng HUD thông số kiểu ZSU
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.altKey && (e.key === 'a' || e.key === 'A') && this.activeTool === 'edge') {
        e.preventDefault();
        this.app.cnc.autoEdgeBandSelection('band');
      } else if ((e.code === 'Backquote' || e.keyCode === 192) && this.activeTool && this.panelEl) {
        e.preventDefault();
        const isHidden = this.panelEl.style.display === 'none';
        this.panelEl.style.display = isHidden ? 'flex' : 'none';
      } else if (e.key === 'Escape' && this.activeTool) {
        this.closePanel();
      }
    });
  }

  _initMobileCncControls() {
    // 1. Nút "👁 Xem 3D & Đặt" trên tiêu đề bảng CNC (chỉ hiện trên màn hình nhỏ <= 900px)
    const head = this.panelEl?.querySelector('.sx-panel-head');
    if (head && this.btnCloseEl && !document.getElementById('sx-mob-to-3d')) {
      const btnWrap = document.createElement('div');
      btnWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0;';
      const to3dBtn = document.createElement('button');
      to3dBtn.id = 'sx-mob-to-3d';
      to3dBtn.type = 'button';
      to3dBtn.className = 'sx-mob-only sx-mob-to3d-btn';
      to3dBtn.textContent = '👁 Xem 3D & Đặt';
      to3dBtn.addEventListener('click', () => this.setMobilePanelCollapsed(true));
      this.btnCloseEl.parentNode.insertBefore(btnWrap, this.btnCloseEl);
      btnWrap.appendChild(to3dBtn);
      btnWrap.appendChild(this.btnCloseEl);
      this.mobTo3dBtnEl = to3dBtn;
    }

    // 2. Pill nhỏ gọn ở góc trên trái khi bảng thông số đang thu gọn trên Mobile
    if (!document.getElementById('sx-mob-settings-pill')) {
      const pill = document.createElement('div');
      pill.id = 'sx-mob-settings-pill';
      pill.className = 'sx-mob-settings-pill';
      pill.style.display = 'none';
      pill.innerHTML = `
        <button id="sx-mob-open-cfg" type="button" class="sx-mob-pill-btn">⚙ <span id="sx-mob-pill-lbl">Thông số</span></button>
        <button id="sx-mob-exit-tool" type="button" class="sx-mob-pill-close" title="Thoát công cụ">✕</button>
      `;
      document.body.appendChild(pill);
      pill.querySelector('#sx-mob-open-cfg')?.addEventListener('click', () => this.setMobilePanelCollapsed(false));
      pill.querySelector('#sx-mob-exit-tool')?.addEventListener('click', () => this.closePanel());
      this.mobSettingsPillEl = pill;
      this.mobPillLblEl = pill.querySelector('#sx-mob-pill-lbl');
    }

    // 3. Thanh xác nhận nổi 2 bước (Chạm xem Preview 3D -> Bấm ✓ Đặt rãnh / ⇄ Đảo / ⚙ / ✕)
    if (!document.getElementById('sx-mob-confirm-bar')) {
      const bar = document.createElement('div');
      bar.id = 'sx-mob-confirm-bar';
      bar.className = 'sx-mob-confirm-bar';
      bar.style.display = 'none';
      bar.innerHTML = `
        <button id="sx-mob-act-apply" type="button" class="sx-mob-cfm-btn primary" disabled>✓ Chạm mặt tấm để đặt</button>
        <button id="sx-mob-act-flip" type="button" class="sx-mob-cfm-btn" title="Đảo chiều / mặt">⇄ Đảo</button>
        <button id="sx-mob-act-cfg" type="button" class="sx-mob-cfm-btn" title="Mở thông số">⚙</button>
        <button id="sx-mob-act-clr" type="button" class="sx-mob-cfm-btn" title="Xóa preview">✕</button>
      `;
      document.body.appendChild(bar);
      bar.querySelector('#sx-mob-act-apply')?.addEventListener('click', async () => {
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && typeof sxTool.commitCurrentPreview === 'function') {
          await sxTool.commitCurrentPreview();
        }
      });
      bar.querySelector('#sx-mob-act-flip')?.addEventListener('click', () => {
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && typeof sxTool.flipCurrentPreview === 'function') {
          sxTool.flipCurrentPreview();
        }
      });
      bar.querySelector('#sx-mob-act-cfg')?.addEventListener('click', () => this.setMobilePanelCollapsed(false));
      bar.querySelector('#sx-mob-act-clr')?.addEventListener('click', () => {
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && typeof sxTool.clearMobilePreview === 'function') {
          sxTool.clearMobilePreview();
        }
      });
      this.mobConfirmBarEl = bar;
      this.mobApplyBtnEl = bar.querySelector('#sx-mob-act-apply');
      this.mobFlipBtnEl = bar.querySelector('#sx-mob-act-flip');
    }
  }

  setMobilePanelCollapsed(collapsed) {
    this._mobCollapsed = Boolean(collapsed);
    const isInteractive = ['divide', 'edge', 'cam', 'chancho', 'khau', 'trim', 'khudao', 'groove', 'hinge', 'bend'].includes(this.activeTool);
    const isMob = window.innerWidth <= 900;
    if (this.panelEl) {
      this.panelEl.classList.toggle('mob-collapsed', isMob && isInteractive && this._mobCollapsed);
    }
    if (this.groovePresetsEl) {
      this.groovePresetsEl.classList.toggle('mob-collapsed', isMob && isInteractive && this._mobCollapsed);
    }
    if (this.mobSettingsPillEl) {
      this.mobSettingsPillEl.style.display = (isMob && isInteractive && this._mobCollapsed) ? 'inline-flex' : 'none';
    }
    if (this.mobConfirmBarEl) {
      this.mobConfirmBarEl.style.display = (isMob && isInteractive && this._mobCollapsed && this.activeTool !== 'trim') ? 'flex' : 'none';
    }
    if (this._mobCollapsed) {
      const sxTool = this.app.tools?.tools?.get('sx_cnc');
      if (sxTool) this.syncMobileConfirmBar(sxTool);
    }
  }

  syncMobileConfirmBar(sxTool) {
    if (!this.mobConfirmBarEl || !this.mobApplyBtnEl) return;
    const mode = sxTool?.mode || this.activeTool;
    const hasPv = Boolean(sxTool && sxTool.hoverPreview);
    const labels = {
      groove: '✓ Đặt rãnh',
      hinge: '✓ Gắn bản lề',
      bend: '✓ Bo góc',
      edge: '✓ Dán cạnh',
      cam: '✓ Đặt Cam-Chốt',
      chancho: '✓ Tạo Chân Chó',
      khau: '✓ Khấu Âm Dương',
      khudao: '✓ Đóng Khử Dao',
      divide: '✓ Chia ván',
    };
    const flipTools = new Set(['groove', 'hinge', 'cam', 'khau', 'divide']);
    if (this.mobFlipBtnEl) {
      this.mobFlipBtnEl.style.display = flipTools.has(mode) ? '' : 'none';
    }
    this.mobApplyBtnEl.disabled = !hasPv;
    this.mobApplyBtnEl.textContent = hasPv ? (labels[mode] || '✓ Áp dụng') : '👆 Chạm mặt tấm xem Preview';
  }

  _bindToolbar() {
    this.toolbarEl.querySelectorAll('[data-sx-tool]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const id = btn.dataset.sxTool;
        if (id === 'export-skp') {
          this.app.io.exportProjectJSON();
          return;
        }
        if (id === 'nc-studio') {
          const hadSheets = Boolean(
            this.app.nesting3d?.result?.sheets?.length || this.app.nestingUi?.result?.sheets?.length
          );
          if (!hadSheets) {
            const ok = await this.ensureLabelsBeforeNesting(false);
            if (!ok) return;
          }
          if (window.miniDrawDesktop && typeof window.miniDrawDesktop.openNcStudio === 'function') {
            window.miniDrawDesktop.openNcStudio();
            this.app.setStatus('🛠 Đã mở MiniDraw CAM Studio — Xuất G-Code (.NC) & Mô phỏng đường dao.');
          } else if (this.app.nestingUi) {
            await this.app.nestingUi.open('nc');
          }
          return;
        }
        if (id === 'drawing-studio') {
          if (window.miniDrawDesktop && typeof window.miniDrawDesktop.openDrawingStudio === 'function') {
            window.miniDrawDesktop.openDrawingStudio();
            this.app.setStatus('📐 Đã mở Studio Xuất Bản Vẽ PDF - WEB VIEW 3D.');
          } else {
            this.app.setStatus('Tính năng Xuất Bản Vẽ PDF - Web 3D chạy trên bản ứng dụng Desktop MiniDraw.');
          }
          return;
        }
        if (id === 'nesting') {
          if (this.app.nestingUi) await this.app.nestingUi.open();
          return;
        }
        if (id === 'nesting-edit') {
          if (this.app.tools.activeTool?.id === 'nesting_edit') {
            this.app.tools.activate('select');
            this.app.setStatus('🔒 Đã khóa lại vùng Nesting 3D.');
            return;
          }
          const ok = await this.ensureLabelsBeforeNesting();
          if (!ok) return;
          if (this.activeTool) this.closePanel();
          const hadSheets = Boolean(this.app.nesting3d?.result?.sheets?.length);
          if (!hadSheets && this.app.nestingUi) {
            this.app.nestingUi.runHeadlessAndSync3D();
          }
          this.app.tools.activate('nesting_edit');
          return;
        }
        if (id === 'auto-label') {
          this._handleAutoLabelClick(btn);
          return;
        }
        if (id === 'grain-rot') {
          this._toggleGrainRotationSelection();
          return;
        }
        if (id === 'flip-label') {
          this.app.ops.flipLabelFace();
          return;
        }
        if (id === 'refresh-labels') {
          this.app.ops.refreshAllLabels();
          return;
        }
        if (id === 'toggle-labels') {
          const next = !this.app.viewport.showLabels;
          this.app.viewport.setShowLabels(next);
          btn.classList.toggle('active', next);
          this.app.setStatus(next ? 'Đã hiện toàn bộ Tem nhãn 3D.' : 'Đã ẩn tạm Tem nhãn 3D.');
          return;
        }
        if (this.activeTool === id) {
          this.closePanel();
        } else {
          this.openPanel(id);
        }
      });
    });
  }

  _syncLabelSelectionButtons() {
    if (!this.toolbarEl) return;
    const selectedPanels = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const hasSel = selectedPanels.length > 0;
    const rotBtn = this.toolbarEl.querySelector('[data-sx-tool="grain-rot"]');
    const flipBtn = this.toolbarEl.querySelector('[data-sx-tool="flip-label"]');
    if (rotBtn) rotBtn.disabled = !hasSel;
    if (flipBtn) flipBtn.disabled = !hasSel;
    const togBtn = this.toolbarEl.querySelector('[data-sx-tool="toggle-labels"]');
    if (togBtn) togBtn.classList.toggle('active', Boolean(this.app.viewport?.showLabels));
  }

  /**
   * Kiểm tra trước khi Nesting: nếu có bất kỳ tấm 3D mục tiêu nào chưa gắn Tem -> hiện hộp thoại hỏi gắn hàng loạt
   * (Nếu đang chọn 1 phần tấm thì chỉ kiểm tra & gắn tem cho đúng các tấm đang chọn!)
   */
  async ensureLabelsBeforeNesting(selectedOnly = false) {
    const allPanels = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    const selPanels = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const panels = (selectedOnly && selPanels.length > 0) ? selPanels : allPanels;
    if (panels.length === 0) return true;
    const missing = panels.filter((s) => !s.label || !s.label.enabled || s.panelId == null);
    if (missing.length === 0) return true;

    const ok = await this._showConfirmModal(
      'Thông báo Tem nhãn',
      'Có tấm chưa được gắn Tem ! Muốn gắn Tem hàng loạt không?',
      `Phát hiện ${missing.length}/${panels.length} tấm chưa có Tem nhãn CNC.`
    );
    if (!ok) {
      this.app.setStatus('Đã hủy Nesting (chưa gắn đủ Tem nhãn cho các tấm ván).');
      return false;
    }
    this.app.ops.autoLabelAll(false);
    this.app.viewport.setShowLabels(true);
    this._syncLabelSelectionButtons();
    return true;
  }

  _showConfirmModal(title, message, detail = '') {
    return new Promise((resolve) => {
      const old = document.getElementById('md-confirm-modal');
      if (old) old.remove();

      const ov = document.createElement('div');
      ov.id = 'md-confirm-modal';
      ov.className = 'md-confirm-overlay';
      ov.innerHTML = `
        <div class="md-confirm-box" role="dialog" aria-modal="true">
          <div class="md-confirm-head">
            <span>🏷 ${title}</span>
          </div>
          <div class="md-confirm-body">
            <p class="md-confirm-msg">${message}</p>
            ${detail ? `<p class="md-confirm-detail">${detail}</p>` : ''}
          </div>
          <div class="md-confirm-foot">
            <button id="md-cf-cancel" class="sx-btn" type="button">Hủy</button>
            <button id="md-cf-ok" class="sx-btn primary" type="button">OK</button>
          </div>
        </div>
      `;
      document.body.appendChild(ov);

      const cleanup = (ans) => {
        window.removeEventListener('keydown', onKey, true);
        ov.remove();
        resolve(ans);
      };
      const onKey = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); cleanup(true); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cleanup(false); }
      };
      window.addEventListener('keydown', onKey, true);
      ov.querySelector('#md-cf-ok').addEventListener('click', () => cleanup(true));
      ov.querySelector('#md-cf-cancel').addEventListener('click', () => cleanup(false));
      ov.querySelector('#md-cf-ok').focus();
    });
  }

  _handleAutoLabelClick(btn) {
    const targets = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    if (targets.length === 0) {
      this.app.setStatus('Chưa có tấm ván nào trong mô hình để gắn tem nhãn.');
      return;
    }
    this.app.ops.autoLabelAll(false);
    this.app.viewport.setShowLabels(true);
    this._syncLabelSelectionButtons();
    if (btn) btn.classList.add('active');
    setTimeout(() => { if (btn) btn.classList.remove('active'); }, 350);
  }

  _toggleGrainRotationSelection() {
    const ids = this.app.model.getSelectedIds();
    if (ids.length === 0) {
      this.app.setStatus('Chọn ít nhất 1 tấm ván để xoay tem & chiều vân ABF (0° ↔ 90°).');
      return;
    }
    let rotVal = 90;
    let needLabel = false;
    for (const id of ids) {
      const s = this.app.model.solids.get(id);
      if (!s) continue;
      const cur = Number(s.attributes.grainRotation || 0);
      rotVal = cur === 90 ? 0 : 90;
      s.attributes.grainRotation = rotVal;
      if (!s.label) needLabel = true;
    }
    if (needLabel) {
      this.app.ops.autoLabelAll(false);
    }
    if (!this.app.viewport.showLabels) {
      this.app.viewport.setShowLabels(true);
      const lblBtn = this.toolbarEl?.querySelector('[data-sx-tool="auto-label"]');
      if (lblBtn) lblBtn.classList.add('active');
    }
    this.app.model.emit('change');
    this.app.setStatus(`✔ Đã xoay tem & chiều vân = ${rotVal}° cho ${ids.length} tấm (đồng bộ ABF label-rotation).`);
  }

  openPanel(toolId) {
    // Khôi phục X-Ray nếu thoát khỏi Dán cạnh
    if (this.activeTool === 'edge' && toolId !== 'edge' && this._prevXray !== null) {
      this.app.viewport.setXRay(this._prevXray);
      this._syncXrayBtn(this._prevXray);
      this._prevXray = null;
    }

    this.activeTool = toolId;

    // Tự bật X-Ray khi vào Dán cạnh (giống SketchUp PC)
    if (toolId === 'edge' && this._prevXray === null) {
      this._prevXray = !!this.app.viewport.xray;
      if (!this._prevXray) {
        this.app.viewport.setXRay(true);
        this._syncXrayBtn(true);
      }
    }

    this._updateActiveButtons();
    this._renderPanel(toolId);
    if (this.panelEl) this.panelEl.style.display = 'flex';

    // Kích hoạt chế độ tương tác chuột 3D trực tiếp cho 10 Tool CNC
    const interactiveIds = ['divide', 'edge', 'cam', 'chancho', 'khau', 'trim', 'khudao', 'groove', 'hinge', 'bend'];
    const isInteractive = interactiveIds.includes(toolId);
    if (this.mobTo3dBtnEl) {
      this.mobTo3dBtnEl.style.display = isInteractive ? '' : 'none';
    }
    if (this.mobPillLblEl) {
      const shortNames = {
        groove: 'Thông số Rãnh', hinge: 'Thông số Bản lề', bend: 'Thông số Bo góc',
        edge: 'Thông số Dán cạnh', cam: 'Thông số Cam-Chốt', chancho: 'Thông số Chân Chó',
        khau: 'Thông số Khấu', trim: 'Thông số Khấu ván', khudao: 'Thông số Khử dao', divide: 'Thông số Chia ván',
      };
      this.mobPillLblEl.textContent = shortNames[toolId] || 'Thông số';
    }
    // Trên Mobile: tự thu gọn bảng thông số khi mở tool CNC tương tác để thấy ngay 3D + Preview (chạm ⚙ Thông số bất cứ lúc nào để chỉnh!)
    if (window.innerWidth <= 900 && isInteractive) {
      this.setMobilePanelCollapsed(true);
    } else {
      this.setMobilePanelCollapsed(false);
    }

    const presetTools = ['groove', 'cam', 'chancho'];
    if (this.groovePresetsEl) {
      const showPresets = presetTools.includes(toolId);
      this.groovePresetsEl.style.display = showPresets ? 'flex' : 'none';
      if (showPresets) this._renderToolPresets(toolId);
    }
    if (this.app.tools) {
      if (interactiveIds.includes(toolId)) {
        const sxTool = this.app.tools.tools?.get('sx_cnc');
        if (sxTool) {
          sxTool.setMode(toolId);
          this.app.tools.activate('sx_cnc');
        }
      } else if (this.app.tools.activeTool && this.app.tools.activeTool.id === 'sx_cnc') {
        this.app.tools.activate('select');
      }
    }
  }

  refreshPanel() {
    if (this.activeTool) {
      this._renderPanel(this.activeTool);
      if (['groove', 'cam', 'chancho'].includes(this.activeTool)) {
        this._renderToolPresets(this.activeTool);
      }
    }
  }

  closePanel() {
    if (this._studioPreview) {
      this._studioPreview.dispose();
      this._studioPreview = null;
    }
    if (this.activeTool === 'edge' && this._prevXray !== null) {
      this.app.viewport.setXRay(this._prevXray);
      this._syncXrayBtn(this._prevXray);
      this._prevXray = null;
    }
    this.activeTool = null;
    this._updateActiveButtons();
    if (this.panelEl) {
      this.panelEl.classList.remove('mob-collapsed');
      this.panelEl.style.display = 'none';
    }
    if (this.groovePresetsEl) {
      this.groovePresetsEl.classList.remove('mob-collapsed');
      this.groovePresetsEl.style.display = 'none';
    }
    if (this.mobSettingsPillEl) this.mobSettingsPillEl.style.display = 'none';
    if (this.mobConfirmBarEl) this.mobConfirmBarEl.style.display = 'none';
    this._mobCollapsed = false;
    if (this.app.tools && this.app.tools.activeTool && this.app.tools.activeTool.id === 'sx_cnc') {
      this.app.tools.activate('select');
    }
  }

  _renderToolPresets(cat) {
    if (!this.groovePresetsListEl) return;
    const cnc = this.app.cnc;
    const presets = (cnc.cfg.presets && cnc.cfg.presets[cat]) || [];
    const activeId = cnc.getActivePresetId(cat);
    const titleMap = {
      groove: 'Cài đặt mẫu — Bào rãnh',
      cam: 'Cài đặt mẫu — Cam-Chốt',
      chancho: 'Cài đặt mẫu — Chân chó',
    };
    const headSpan = this.groovePresetsEl?.querySelector('.sx-gp-head span');
    if (headSpan) headSpan.textContent = titleMap[cat] || 'Cài đặt mẫu';

    this.groovePresetsListEl.innerHTML = `
      <div class="sx-gp-items">
        ${presets.map((p) => {
          const active = p.id === activeId;
          return `
            <div class="sx-gp-item ${active ? 'active' : ''}" data-gp-id="${p.id}">
              <span class="sx-gp-name">- ${p.label || p.id}</span>
              <span class="sx-gp-radio ${active ? 'on' : ''}"></span>
            </div>
          `;
        }).join('')}
      </div>
      <div id="sx-gp-add-box" class="sx-gp-add-box" style="display:none;">
        <input id="sx-gp-new-name" type="text" class="sx-inp" placeholder="Tên mẫu mới..." style="width:100%;text-align:left;" />
        <div style="display:flex;gap:4px;margin-top:4px;">
          <button id="sx-gp-confirm-add" class="sx-gp-btn primary" style="flex:1;">Tạo mẫu</button>
          <button id="sx-gp-cancel-add" class="sx-gp-btn">Hủy</button>
        </div>
      </div>
      <div class="sx-gp-actions">
        <button id="sx-gp-btn-add" class="sx-gp-btn" title="Thêm mẫu mới từ thông số hiện tại">+ Thêm</button>
        <button id="sx-gp-btn-save" class="sx-gp-btn primary" title="Lưu đè thông số hiện tại vào mẫu đang chọn">💾 Lưu mẫu</button>
        <button id="sx-gp-btn-del" class="sx-gp-btn danger" title="Xóa mẫu đang chọn">✕</button>
      </div>
    `;

    this.groovePresetsListEl.querySelectorAll('.sx-gp-item').forEach((row) => {
      row.addEventListener('click', () => {
        const pid = row.dataset.gpId;
        if (cnc.applyPreset(cat, pid)) {
          this._renderToolPresets(cat);
          this._renderPanel(cat);
          const sxTool = this.app.tools?.tools?.get('sx_cnc');
          if (sxTool && this.app.tools.activeTool === sxTool) {
            sxTool._updateVcbPrompt();
            if (sxTool.lastMouse) sxTool._refreshHover(sxTool.lastMouse.x, sxTool.lastMouse.y);
            this.app.viewport.render();
          }
        }
      });
    });

    const addBox = this.groovePresetsListEl.querySelector('#sx-gp-add-box');
    const nameInp = this.groovePresetsListEl.querySelector('#sx-gp-new-name');
    this.groovePresetsListEl.querySelector('#sx-gp-btn-add')?.addEventListener('click', () => {
      if (addBox) {
        addBox.style.display = 'block';
        if (nameInp) { nameInp.value = ''; nameInp.focus(); }
      }
    });
    this.groovePresetsListEl.querySelector('#sx-gp-cancel-add')?.addEventListener('click', () => {
      if (addBox) addBox.style.display = 'none';
    });
    const doAdd = () => {
      const nm = nameInp?.value?.trim();
      if (!nm) return;
      cnc.addPreset(cat, nm);
      this._renderToolPresets(cat);
      this._renderPanel(cat);
    };
    this.groovePresetsListEl.querySelector('#sx-gp-confirm-add')?.addEventListener('click', doAdd);
    nameInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); doAdd(); }
      else if (e.key === 'Escape') { e.preventDefault(); if (addBox) addBox.style.display = 'none'; }
    });

    this.groovePresetsListEl.querySelector('#sx-gp-btn-save')?.addEventListener('click', () => {
      cnc.saveCurrentPreset(cat);
      this._renderToolPresets(cat);
    });

    this.groovePresetsListEl.querySelector('#sx-gp-btn-del')?.addEventListener('click', () => {
      const curId = cnc.getActivePresetId(cat);
      if (cnc.deletePreset(cat, curId)) {
        this._renderToolPresets(cat);
        this._renderPanel(cat);
      }
    });
  }

  _syncXrayBtn(on) {
    const btn = document.getElementById('btn-xray');
    if (btn) btn.classList.toggle('active', !!on);
  }

  _updateActiveButtons() {
    if (!this.toolbarEl) return;
    this.toolbarEl.querySelectorAll('[data-sx-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sxTool === this.activeTool);
    });
  }

  _renderPanel(toolId) {
    if (!this.panelBodyEl || !this.panelTitleEl) return;
    const cfg = this.app.cnc.cfg;

    if (toolId === 'studio') {
      this.panelEl.classList.add('is-studio');
      this.panelTitleEl.textContent = 'SanXuat — Thư Viện Mẫu & Dựng Nội Thất CNC 3D';
      this._renderStudioFullPanel();
    } else {
      if (this._studioPreview) {
        this._studioPreview.dispose();
        this._studioPreview = null;
      }
      this.panelEl.classList.remove('is-studio');
    }

    if (toolId === 'studio') {
      return;
    } else if (toolId === 'divide') {
      this.panelTitleEl.textContent = 'Tool 1 — Chia ván (Đợt / Hồi)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">Chọn 2 tấm song song đối diện (vd: Đáy + Nóc để chia Đợt, hoặc 2 Hồi để chia Hồi giữa).</div>
        <div class="sx-row"><span>Số tấm chia (N)</span><input id="sx-div-n" type="number" class="sx-inp" value="${cfg.divideCount}" min="1" max="12" /></div>
        <div class="sx-row"><span>Độ dày ván (mm)</span><input id="sx-div-t" type="number" class="sx-inp" value="${cfg.panelThkMm}" min="4" step="0.5" /></div>
        <div class="sx-row"><span>Thụt mặt trước (mm)</span><input id="sx-div-rec" type="number" class="sx-inp" value="${cfg.divideRecessFrontMm}" min="0" step="5" /></div>
        <div class="sx-actions">
          <button id="sx-act-divide" class="sx-btn primary">Chia đều khoang đang chọn</button>
        </div>
      `;
      const syncDivide = () => {
        cfg.divideCount = Math.max(1, Math.min(12, Number(this.panelBodyEl.querySelector('#sx-div-n').value) || 1));
        cfg.panelThkMm = Number(this.panelBodyEl.querySelector('#sx-div-t').value) || 17.5;
        cfg.divideRecessFrontMm = Number(this.panelBodyEl.querySelector('#sx-div-rec').value) || 0;
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && this.app.tools.activeTool === sxTool) {
          sxTool._updateVcbPrompt();
          if (sxTool.lastMouse) sxTool._refreshHover(sxTool.lastMouse.x, sxTool.lastMouse.y);
          this.app.viewport.render();
        }
      };
      ['#sx-div-n', '#sx-div-t', '#sx-div-rec'].forEach((sel) => {
        const el = this.panelBodyEl.querySelector(sel);
        if (el) {
          el.addEventListener('input', syncDivide);
          el.addEventListener('change', syncDivide);
        }
      });
      this.panelBodyEl.querySelector('#sx-act-divide').addEventListener('click', () => {
        syncDivide();
        this.app.cnc.divideBetweenSelected();
      });
    } else if (toolId === 'edge') {
      this.panelTitleEl.textContent = 'Tool 2 — Dán cạnh thông minh (ABF)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">Đã tự bật X-Ray. Quét chọn tấm ván rồi bấm Dán cạnh (Alt+A). Xuất sang SketchUp sẽ tự gắn thuộc tính ABF!</div>
        <div class="sx-row">
          <span>Độ dày nẹp</span>
          <select id="sx-ed-thk" class="sx-inp">
            <option value="1.0" ${cfg.edgeThkMm === 1.0 ? 'selected' : ''}>1.0 mm (Hồng đậm)</option>
            <option value="0.5" ${cfg.edgeThkMm === 0.5 ? 'selected' : ''}>0.5 mm (Hồng nhạt)</option>
          </select>
        </div>
        <div class="sx-row"><span>Bỏ cạnh bị che khuất</span><input id="sx-ed-cov" type="checkbox" ${cfg.edgeSkipCovered ? 'checked' : ''} /></div>
        <div class="sx-row"><span>Bỏ cạnh chạm sàn (Z=0)</span><input id="sx-ed-flr" type="checkbox" ${cfg.edgeSkipFloor ? 'checked' : ''} /></div>
        <div class="sx-row"><span>Bỏ hậu mỏng (&lt; 10mm)</span><input id="sx-ed-back" type="checkbox" ${cfg.edgeSkipThinBack ? 'checked' : ''} /></div>
        <div class="sx-actions">
          <button id="sx-act-ed-auto" class="sx-btn primary">Tự động dán cạnh hở [Alt+A]</button>
          <button id="sx-act-ed-block" class="sx-btn danger">Chặn dán cạnh (Đỏ)</button>
          <button id="sx-act-ed-clear" class="sx-btn">Xóa dán cạnh vùng chọn</button>
        </div>
      `;
      const syncEdge = () => {
        cfg.edgeThkMm = Number(this.panelBodyEl.querySelector('#sx-ed-thk').value) || 1.0;
        cfg.edgeSkipCovered = this.panelBodyEl.querySelector('#sx-ed-cov').checked;
        cfg.edgeSkipFloor = this.panelBodyEl.querySelector('#sx-ed-flr').checked;
        cfg.edgeSkipThinBack = this.panelBodyEl.querySelector('#sx-ed-back').checked;
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && this.app.tools.activeTool === sxTool) {
          sxTool._updateVcbPrompt();
          this.app.viewport.render();
        }
      };
      ['#sx-ed-thk', '#sx-ed-cov', '#sx-ed-flr', '#sx-ed-back'].forEach((sel) => {
        const el = this.panelBodyEl.querySelector(sel);
        if (el) el.addEventListener('change', syncEdge);
      });
      this.panelBodyEl.querySelector('#sx-act-ed-auto').addEventListener('click', () => {
        syncEdge();
        this.app.cnc.autoEdgeBandSelection('band');
      });
      this.panelBodyEl.querySelector('#sx-act-ed-block').addEventListener('click', () => {
        syncEdge();
        this.app.cnc.autoEdgeBandSelection('block');
      });
      this.panelBodyEl.querySelector('#sx-act-ed-clear').addEventListener('click', () => {
        this.app.cnc.clearEdgeBandSelection();
      });
    } else if (toolId === 'cam') {
      this.panelTitleEl.textContent = 'Tool 3 — Rải Cam & Chốt ABF';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">Quét chọn các tấm/tủ rồi bấm Rải Cam-Chốt. Xuất sang SketchUp sinh đúng Group F=0, E=24 chuẩn ABF &amp; KSU.</div>
        <div class="sx-row"><span>Lỗ Cam (mm)</span><input id="sx-cam-d" type="number" class="sx-inp" value="${cfg.camDiaMm}" step="0.5" /></div>
        <div class="sx-row"><span>Tâm Cam cách mép</span><input id="sx-cam-sb" type="number" class="sx-inp" value="${cfg.camSetbackMm}" step="1" /></div>
        <div class="sx-row"><span>Lỗ Chốt (mm)</span><input id="sx-chot-d" type="number" class="sx-inp" value="${cfg.chotDiaMm}" step="0.5" /></div>
        <div class="sx-row"><span>Cách hai đầu (mm)</span><input id="sx-cam-m" type="number" class="sx-inp" value="${cfg.camMarginMm}" step="5" /></div>
        <div class="sx-row">
          <span>Số lượng</span>
          <select id="sx-cam-mode" class="sx-inp">
            <option value="auto" ${!cfg.camFixedCount ? 'selected' : ''}>Tự động (theo bước)</option>
            <option value="fixed" ${cfg.camFixedCount ? 'selected' : ''}>Cố định</option>
          </select>
        </div>
        ${cfg.camFixedCount
          ? `<div class="sx-row"><span>Số bộ Cam-Chốt</span><input id="sx-cam-cnt" type="number" class="sx-inp" value="${cfg.camCount || 2}" min="1" max="12" step="1" /></div>`
          : `<div class="sx-row"><span>Bước tối đa (mm)</span><input id="sx-cam-sp" type="number" class="sx-inp" value="${cfg.camMaxSpacingMm}" step="10" /></div>`
        }
        <div class="sx-row"><span>Né góc nhìn Camera</span><input id="sx-cam-cam" type="checkbox" ${cfg.camHideFromCamera ? 'checked' : ''} /></div>
        <div class="sx-actions">
          <button id="sx-act-cam-run" class="sx-btn primary">Rải Cam &amp; Chốt vùng chọn</button>
          <button id="sx-act-cam-flip" class="sx-btn">Đảo mặt Cam vùng chọn</button>
          <button id="sx-act-cam-clr" class="sx-btn">Xóa Cam &amp; Chốt</button>
        </div>
      `;
      const syncCam = () => {
        cfg.camDiaMm = Number(this.panelBodyEl.querySelector('#sx-cam-d').value) || 16;
        cfg.camSetbackMm = Number(this.panelBodyEl.querySelector('#sx-cam-sb').value) || 34;
        cfg.chotDiaMm = Number(this.panelBodyEl.querySelector('#sx-chot-d').value) || 5;
        cfg.camMarginMm = Number(this.panelBodyEl.querySelector('#sx-cam-m').value) || 50;
        const modeEl = this.panelBodyEl.querySelector('#sx-cam-mode');
        const prevFixed = Boolean(cfg.camFixedCount);
        if (modeEl) cfg.camFixedCount = modeEl.value === 'fixed';
        const spEl = this.panelBodyEl.querySelector('#sx-cam-sp');
        if (spEl) cfg.camMaxSpacingMm = Number(spEl.value) || 320;
        const cntEl = this.panelBodyEl.querySelector('#sx-cam-cnt');
        if (cntEl) cfg.camCount = Math.max(1, Math.min(12, Math.round(Number(cntEl.value) || 2)));
        cfg.camHideFromCamera = this.panelBodyEl.querySelector('#sx-cam-cam').checked;
        if (prevFixed !== cfg.camFixedCount) {
          this._renderPanel('cam');
        }
      };
      this.panelBodyEl.querySelectorAll('input, select').forEach((inp) => {
        inp.addEventListener('input', syncCam);
        inp.addEventListener('change', syncCam);
      });
      this.panelBodyEl.querySelector('#sx-act-cam-run').addEventListener('click', () => { syncCam(); this.app.cnc.scatterCamChotSelection(false); });
      this.panelBodyEl.querySelector('#sx-act-cam-flip').addEventListener('click', () => { syncCam(); this.app.cnc.scatterCamChotSelection(true); });
      this.panelBodyEl.querySelector('#sx-act-cam-clr').addEventListener('click', () => { this.app.cnc.clearCamChotSelection(); });
    } else if (toolId === 'chancho') {
      this.panelTitleEl.textContent = 'Tool 4 — Mộng Chân Chó CNC (ABF)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">Quét chọn các tấm vuông góc để sinh Mộng âm ABF_CHAN_CHO (khử dao Ø5, tự chặn dán cạnh Đỏ).</div>
        <div class="sx-row"><span>Số lượng mộng</span><input id="sx-cc-cnt" type="number" class="sx-inp" value="${cfg.ccCount}" min="1" max="8" /></div>
        <div class="sx-row"><span>Cách hai đầu (mm)</span><input id="sx-cc-m" type="number" class="sx-inp" value="${cfg.ccMarginMm}" step="5" /></div>
        <div class="sx-row"><span>Chiều dài mộng (mm)</span><input id="sx-cc-len" type="number" class="sx-inp" value="${cfg.ccLenMm}" step="2" /></div>
        <div class="sx-row"><span>Đường kính dao (mm)</span><input id="sx-cc-dia" type="number" class="sx-inp" value="${cfg.ccDogboneDiaMm}" step="1" /></div>
        <div class="sx-actions">
          <button id="sx-act-cc-run" class="sx-btn primary">Tạo Mộng Chân Chó vùng chọn</button>
          <button id="sx-act-cc-clr" class="sx-btn">Xóa Mộng Chân Chó</button>
        </div>
      `;
      const syncChanCho = () => {
        cfg.ccCount = Number(this.panelBodyEl.querySelector('#sx-cc-cnt').value) || 2;
        cfg.ccMarginMm = Number(this.panelBodyEl.querySelector('#sx-cc-m').value) || 50;
        cfg.ccLenMm = Number(this.panelBodyEl.querySelector('#sx-cc-len').value) || 40;
        cfg.ccDogboneDiaMm = Number(this.panelBodyEl.querySelector('#sx-cc-dia').value) || 5;
        cfg.ccBlockEdge = true;
      };
      this.panelBodyEl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', syncChanCho);
        inp.addEventListener('change', syncChanCho);
      });
      this.panelBodyEl.querySelector('#sx-act-cc-run').addEventListener('click', () => {
        syncChanCho();
        this.app.cnc.createChanChoSelection();
      });
      this.panelBodyEl.querySelector('#sx-act-cc-clr').addEventListener('click', () => {
        this.app.cnc.clearChanChoSelection();
      });
    } else if (toolId === 'khau') {
      this.panelTitleEl.textContent = 'Tool 5 — Khấu Âm Dương CNC (3D Solid)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">Chọn 2 tấm cắt xuyên vuông góc nhau để khấu Solid 3D kèm khử dao chuẩn ZSU.</div>
        <div class="sx-row"><span>Khử dao (ăn đáy ZSU)</span><input id="sx-kh-db" type="checkbox" ${cfg.khauDogbone ? 'checked' : ''} /></div>
        <div class="sx-row"><span>Đường kính dao (mm)</span><input id="sx-kh-dia" type="number" class="sx-inp" value="${cfg.khauToolDiaMm}" step="1" /></div>
        <div class="sx-row"><span>Hở cạnh thêm (mm)</span><input id="sx-kh-gap" type="number" class="sx-inp" value="${cfg.khauExtraGapMm}" step="0.1" /></div>
        <div class="sx-actions">
          <button id="sx-act-kh-run" class="sx-btn primary">Thực hiện Khấu Âm Dương</button>
          <button id="sx-act-kh-flip" class="sx-btn">Đảo hướng &amp; Khấu</button>
        </div>
      `;
      const syncKhau = () => {
        cfg.khauDogbone = this.panelBodyEl.querySelector('#sx-kh-db').checked;
        cfg.khauToolDiaMm = Number(this.panelBodyEl.querySelector('#sx-kh-dia').value) || 5;
        cfg.khauExtraGapMm = Number(this.panelBodyEl.querySelector('#sx-kh-gap').value) || 0;
      };
      this.panelBodyEl.querySelector('#sx-act-kh-run').addEventListener('click', () => { syncKhau(); this.app.cnc.cutKhauAmDuongSelection(false); });
      this.panelBodyEl.querySelector('#sx-act-kh-flip').addEventListener('click', () => { syncKhau(); this.app.cnc.cutKhauAmDuongSelection(true); });
    } else if (toolId === 'trim') {
      const sxTool = this.app.tools?.tools?.get('sx_cnc');
      const cutters = sxTool && typeof sxTool.getTrimCutters === 'function' ? sxTool.getTrimCutters() : [];
      const cutterLabel = cutters.length === 0
        ? 'Chưa chọn (Click tấm)'
        : cutters.length === 1
          ? cutters[0].name
          : `${cutters.length} tấm (${cutters.map((c) => c.name).slice(0, 2).join(', ')}${cutters.length > 2 ? '…' : ''})`;
      this.panelTitleEl.textContent = 'Tool 7 — Khấu Ván (Auto Chặn Đỏ)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">
          <b>Bước 1:</b> Click chọn tấm <b>Dao khấu</b> (<span style="color:#eab308;font-weight:700;">Vàng</span>, giữ <b>Ctrl</b> chọn nhiều).<br/>
          <b>Bước 2:</b> Click tấm <b>Bị khấu</b> (<span style="color:#a1a1aa;font-weight:700;">Xám</span>) → Cắt sạch + tự Chặn dán cạnh Đỏ.
        </div>
        <div class="sx-zsu-card" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:11.5px;">Dao khấu (Vàng):</span>
          <strong style="font-size:11.5px;color:${cutters.length ? '#eab308' : 'var(--muted)'};">${cutterLabel}</strong>
        </div>
        <div class="sx-row"><span>Độ hở khấu (mm)</span><input id="sx-tr-gap" type="number" class="sx-inp" value="${cfg.trimGapMm || 0}" min="0" max="50" step="0.1" /></div>
        <div class="sx-actions">
          <button id="sx-act-tr-all" class="sx-btn primary" ${cutters.length ? '' : 'disabled'}>⚡ Khấu tất cả tấm giao với Dao</button>
          <button id="sx-act-tr-reset" class="sx-btn" ${cutters.length ? '' : 'disabled'}>🔄 Đổi Dao khấu (Tab)</button>
        </div>
      `;
      const gapEl = this.panelBodyEl.querySelector('#sx-tr-gap');
      const syncTrim = () => {
        cfg.trimGapMm = Math.max(0, Number(gapEl.value) || 0);
      };
      gapEl.addEventListener('input', syncTrim);
      gapEl.addEventListener('change', syncTrim);
      this.panelBodyEl.querySelector('#sx-act-tr-all').addEventListener('click', () => {
        syncTrim();
        if (sxTool && typeof sxTool.trimAllIntersectingWithCutters === 'function') {
          sxTool.trimAllIntersectingWithCutters();
        }
      });
      this.panelBodyEl.querySelector('#sx-act-tr-reset').addEventListener('click', () => {
        if (sxTool && typeof sxTool.resetTrimCutter === 'function') sxTool.resetTrimCutter();
      });
    } else if (toolId === 'khudao') {
      this.panelTitleEl.textContent = 'Tool 8 — Khử Dao CNC (ABF_KhuDao)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">
          Rê chuột vào góc vuông lõm → Click để đóng lỗ khử dao <b>ABF_KhuDao</b> (độ sâu cắt theo NC Studio).
        </div>
        <div class="sx-zsu-card">
          <div class="sx-row"><span>Đường kính dao (mm)</span><input id="sx-kd-dia" type="number" class="sx-inp" value="${cfg.khuDaoDiaMm || 5}" min="2" max="35" step="0.5" /></div>
          <div class="sx-row"><span>Chặn dán cạnh (Đỏ)</span><input id="sx-kd-blk" type="checkbox" class="sx-toggle" ${cfg.khuDaoBlockEdge !== false ? 'checked' : ''} /></div>
          <div class="sx-row"><span>Khử xuyên nhiều tấm</span><input id="sx-kd-mul" type="checkbox" class="sx-toggle" ${cfg.khuDaoMultiPanel !== false ? 'checked' : ''} /></div>
        </div>
        <details class="sx-adv">
          <summary>Nâng cao</summary>
          <div class="sx-adv-body">
            <div class="sx-row"><span>Sai số góc (°)</span><input id="sx-kd-ang" type="number" class="sx-inp" value="${cfg.khuDaoAngleTolDeg || 15}" min="2" max="35" step="1" /></div>
            <div class="sx-row"><span>Tag / Layer</span><input id="sx-kd-lay" type="text" class="sx-inp" style="width:115px;" value="${cfg.khuDaoLayer || 'ABF_KhuDao'}" /></div>
          </div>
        </details>
        <div class="sx-actions">
          <button id="sx-act-kd-auto" class="sx-btn primary">⚡ Khử dao tự động (Vùng chọn)</button>
          <button id="sx-act-kd-clr" class="sx-btn">🗑 Xóa ABF_KhuDao</button>
        </div>
      `;
      const syncKhuDao = () => {
        cfg.khuDaoBlockEdge = this.panelBodyEl.querySelector('#sx-kd-blk').checked;
        cfg.khuDaoMultiPanel = this.panelBodyEl.querySelector('#sx-kd-mul').checked;
        cfg.khuDaoDiaMm = Math.max(1.5, Number(this.panelBodyEl.querySelector('#sx-kd-dia').value) || 5);
        cfg.khuDaoAngleTolDeg = Math.max(2, Number(this.panelBodyEl.querySelector('#sx-kd-ang').value) || 15);
        cfg.khuDaoLayer = String(this.panelBodyEl.querySelector('#sx-kd-lay').value || 'ABF_KhuDao').trim() || 'ABF_KhuDao';
      };
      this.panelBodyEl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', syncKhuDao);
        inp.addEventListener('change', syncKhuDao);
      });
      this.panelBodyEl.querySelector('#sx-act-kd-auto').addEventListener('click', () => {
        syncKhuDao();
        this.app.cnc.autoKhuDaoSelection();
      });
      this.panelBodyEl.querySelector('#sx-act-kd-clr').addEventListener('click', () => {
        this.app.cnc.clearKhuDaoSelection();
      });
    } else if (toolId === 'groove') {
      this.panelTitleEl.textContent = 'Tool 6 — Bào Rãnh CNC (Chuẩn ZSU)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-zsu-card">
          <div class="sx-row"><span>Chiều rộng (mm)</span><input id="sx-gr-w" type="number" class="sx-inp" value="${cfg.grooveWidthMm}" step="1" /></div>
          <div class="sx-row"><span>Cách mép (mm)</span><input id="sx-gr-off" type="number" class="sx-inp" value="${cfg.grooveOffsetEdgeMm}" step="5" /></div>
          <div class="sx-row"><span>Cách hai đầu (mm)</span><input id="sx-gr-both" type="number" class="sx-inp" value="${cfg.grooveBothEndsMm}" /></div>
          <div class="sx-row"><span>Số lượng</span><input id="sx-gr-cnt" type="number" class="sx-inp" value="${cfg.grooveCount}" min="1" max="10" /></div>
          <div class="sx-row"><span>Độ dài cố định</span><input id="sx-gr-fix" type="checkbox" class="sx-toggle" ${cfg.grooveFixedLen ? 'checked' : ''} /></div>
          ${cfg.grooveFixedLen ? `<div class="sx-row"><span>Chiều dài (mm)</span><input id="sx-gr-flen" type="number" class="sx-inp" value="${cfg.grooveFixedLenMm}" step="10" /></div>` : ''}
        </div>
        <details class="sx-adv">
          <summary>Nâng cao</summary>
          <div class="sx-adv-body">
            <div class="sx-row"><span>Cách trước (mm)</span><input id="sx-gr-tf" type="number" class="sx-inp" value="${cfg.grooveTrimFrontMm}" /></div>
            <div class="sx-row"><span>Cách sau (mm)</span><input id="sx-gr-tb" type="number" class="sx-inp" value="${cfg.grooveTrimBackMm}" /></div>
            <div class="sx-row"><span>Tính theo không gian</span><input id="sx-gr-space" type="checkbox" class="sx-toggle" ${cfg.grooveSpaceCalc ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Khấu hồi giữa</span><input id="sx-gr-mid" type="number" class="sx-inp" value="${cfg.grooveNotchMid}" /></div>
            <div class="sx-row"><span>Layer</span><input id="sx-gr-lay" type="text" class="sx-inp" style="width:120px;" value="${cfg.grooveLayer}" /></div>
            <div class="sx-row"><span>Tên hiển thị</span><input id="sx-gr-name" type="text" class="sx-inp" style="width:120px;" value="${cfg.grooveDisplayName}" /></div>
            <div class="sx-row"><span>Instance</span><input id="sx-gr-inst" type="text" class="sx-inp" style="width:120px;" value="${cfg.grooveInstance}" /></div>
            <div class="sx-row"><span>Thống kê rãnh</span><input id="sx-gr-stat" type="checkbox" class="sx-toggle" ${cfg.grooveStats ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Soi rãnh luồn dây</span><input id="sx-gr-wire" type="checkbox" class="sx-toggle" ${cfg.grooveWireChannel ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Lỗ cắt xuyên hồi</span><input id="sx-gr-thru" type="checkbox" class="sx-toggle" ${cfg.grooveThroughHole ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Cạnh dài tối thiểu</span><input id="sx-gr-mine" type="number" class="sx-inp" value="${cfg.grooveMinEdgeMm}" /></div>
            <div class="sx-row"><span>Ván dày tối thiểu</span><input id="sx-gr-mint" type="number" class="sx-inp" value="${cfg.grooveMinThkMm}" /></div>
            <div class="sx-row"><span>Mô phỏng đèn</span><input id="sx-gr-led" type="checkbox" class="sx-toggle" ${cfg.grooveLedSim ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Hiển thị kích thước</span><input id="sx-gr-dim" type="checkbox" class="sx-toggle" ${cfg.grooveShowDim ? 'checked' : ''} /></div>
          </div>
        </details>
        <div class="sx-actions">
          <button id="sx-act-gr-clr" class="sx-btn danger">Xóa rãnh vùng chọn</button>
        </div>
      `;
      const syncGroove = () => {
        cfg.grooveSpaceCalc = this.panelBodyEl.querySelector('#sx-gr-space').checked;
        cfg.grooveNotchMid = Number(this.panelBodyEl.querySelector('#sx-gr-mid').value) || 0;
        cfg.grooveStats = this.panelBodyEl.querySelector('#sx-gr-stat').checked;
        cfg.grooveDisplayName = this.panelBodyEl.querySelector('#sx-gr-name').value.trim() || 'Ranh_CNC';
        cfg.grooveInstance = this.panelBodyEl.querySelector('#sx-gr-inst').value.trim() || 'ABF_RANH';
        cfg.grooveLayer = this.panelBodyEl.querySelector('#sx-gr-lay').value.trim() || 'ABF_RANH';
        cfg.grooveCount = Math.max(1, Math.min(10, Number(this.panelBodyEl.querySelector('#sx-gr-cnt').value) || 1));
        const prevFix = cfg.grooveFixedLen;
        cfg.grooveFixedLen = this.panelBodyEl.querySelector('#sx-gr-fix').checked;
        const flenEl = this.panelBodyEl.querySelector('#sx-gr-flen');
        if (flenEl) cfg.grooveFixedLenMm = Number(flenEl.value) || 400;
        cfg.grooveWidthMm = Number(this.panelBodyEl.querySelector('#sx-gr-w').value) || 18;
        cfg.grooveBothEndsMm = Number(this.panelBodyEl.querySelector('#sx-gr-both').value) || 0;
        cfg.grooveTrimFrontMm = Number(this.panelBodyEl.querySelector('#sx-gr-tf').value) || 0;
        cfg.grooveTrimBackMm = Number(this.panelBodyEl.querySelector('#sx-gr-tb').value) || 0;
        cfg.grooveOffsetEdgeMm = Number(this.panelBodyEl.querySelector('#sx-gr-off').value) || 0;
        cfg.grooveWireChannel = this.panelBodyEl.querySelector('#sx-gr-wire').checked;
        cfg.grooveThroughHole = this.panelBodyEl.querySelector('#sx-gr-thru').checked;
        cfg.grooveMinEdgeMm = Number(this.panelBodyEl.querySelector('#sx-gr-mine').value) || 100;
        cfg.grooveMinThkMm = Number(this.panelBodyEl.querySelector('#sx-gr-mint').value) || 15;
        cfg.grooveLedSim = this.panelBodyEl.querySelector('#sx-gr-led').checked;
        cfg.grooveShowDim = this.panelBodyEl.querySelector('#sx-gr-dim').checked;
        if (prevFix !== cfg.grooveFixedLen) {
          this._renderPanel('groove');
        }
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && this.app.tools.activeTool === sxTool) {
          sxTool._updateVcbPrompt();
          if (sxTool.lastMouse) sxTool._refreshHover(sxTool.lastMouse.x, sxTool.lastMouse.y);
          this.app.viewport.render();
        }
      };
      this.panelBodyEl.querySelector('#sx-gr-both').addEventListener('input', (e) => {
        const v = Number(e.target.value) || 0;
        this.panelBodyEl.querySelector('#sx-gr-tf').value = v;
        this.panelBodyEl.querySelector('#sx-gr-tb').value = v;
        syncGroove();
      });
      this.panelBodyEl.querySelectorAll('input').forEach((inp) => {
        if (inp.id === 'sx-gr-both') return;
        inp.addEventListener('input', syncGroove);
        inp.addEventListener('change', syncGroove);
      });
      this.panelBodyEl.querySelector('#sx-act-gr-clr').addEventListener('click', () => {
        this.app.cnc.clearGroovesSelection();
      });
    } else if (toolId === 'hinge') {
      const isFixed = cfg.hingeCountMode === 'fixed';
      this.panelTitleEl.textContent = 'Tool 9 — Gắn Bản Lề (ABF_BLE)';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">
          Rê chuột gần <b>mép cánh</b> → Click để gắn. Nhấn <b>[Tab]</b> đảo mặt (độ sâu khoan chỉnh tại NC Studio).
        </div>
        <div class="sx-zsu-card">
          <div class="sx-row">
            <span>Chế độ chia</span>
            <select id="sx-hg-mode" class="sx-inp" style="width:130px;">
              <option value="auto" ${!isFixed ? 'selected' : ''}>Tự động theo chiều cao</option>
              <option value="fixed" ${isFixed ? 'selected' : ''}>Số lượng cố định</option>
            </select>
          </div>
          ${isFixed
            ? `<div class="sx-row"><span>Số bản lề (chia đều)</span><input id="sx-hg-cnt" type="number" class="sx-inp" value="${cfg.hingeFixedCount || 2}" min="1" max="10" /></div>`
            : `<div class="sx-note" style="margin:2px 0 0;font-size:10px;">≤900→2 • 901–1600→3 • 1601–2100→4 • &gt;2100→5</div>`
          }
          <div class="sx-row"><span>Cách 2 đầu (mm)</span><input id="sx-hg-m" type="number" class="sx-inp" value="${cfg.hingeEndMarginMm ?? 100}" min="25" step="5" /></div>
          <div class="sx-row"><span>Ø Chén bản lề (mm)</span><input id="sx-hg-dia" type="number" class="sx-inp" value="${cfg.hingeCupDiaMm ?? 35}" min="15" max="45" step="0.5" /></div>
          <div class="sx-row"><span>Tâm cách mép (mm)</span><input id="sx-hg-sb" type="number" class="sx-inp" value="${cfg.hingeCupSetbackMm ?? 22.5}" min="15" max="40" step="0.5" /></div>
          <div class="sx-row"><span>Khoan mồi 2 bên chén</span><input id="sx-hg-plt" type="checkbox" class="sx-toggle" ${cfg.hingePilotEnabled !== false ? 'checked' : ''} /></div>
        </div>
        <details class="sx-adv">
          <summary>Nâng cao</summary>
          <div class="sx-adv-body">
            <div class="sx-row"><span>Bước lỗ mồi (mm)</span><input id="sx-hg-psp" type="number" class="sx-inp" value="${cfg.hingePilotSpacingMm ?? 48}" min="20" max="65" step="1" /></div>
            <div class="sx-row"><span>Ø Lỗ mồi (mm)</span><input id="sx-hg-pdia" type="number" class="sx-inp" value="${cfg.hingePilotDiaMm ?? 3}" min="1.5" max="8" step="0.5" /></div>
            <div class="sx-row"><span>Lệch tâm mồi (mm)</span><input id="sx-hg-poff" type="number" class="sx-inp" value="${cfg.hingePilotOffsetMm ?? 6}" min="-10" max="20" step="0.5" /></div>
            <div class="sx-row"><span>Tag / Layer</span><input id="sx-hg-lay" type="text" class="sx-inp" style="width:115px;" value="${cfg.hingeLayer || 'ABF_BLE'}" /></div>
            <div class="sx-row"><span>Tag lỗ mồi</span><input id="sx-hg-play" type="text" class="sx-inp" style="width:115px;" value="${cfg.hingePilotLayer || 'ABF_KM'}" /></div>
          </div>
        </details>
        <div class="sx-actions">
          <button id="sx-act-hg-auto" class="sx-btn primary">⚡ Gắn tự động (Vùng chọn)</button>
          <button id="sx-act-hg-clr" class="sx-btn danger">🗑 Xóa bản lề (ABF_BLE)</button>
        </div>
      `;
      const syncHinge = (reRender = false) => {
        const prevMode = cfg.hingeCountMode;
        cfg.hingeCountMode = this.panelBodyEl.querySelector('#sx-hg-mode').value === 'fixed' ? 'fixed' : 'auto';
        const cntEl = this.panelBodyEl.querySelector('#sx-hg-cnt');
        if (cntEl) cfg.hingeFixedCount = Math.max(1, Math.min(10, parseInt(cntEl.value, 10) || 2));
        cfg.hingeEndMarginMm = Math.max(25, Number(this.panelBodyEl.querySelector('#sx-hg-m').value) || 100);
        cfg.hingeCupDiaMm = Math.max(15, Number(this.panelBodyEl.querySelector('#sx-hg-dia').value) || 35);
        cfg.hingeCupSetbackMm = Math.max(15, Number(this.panelBodyEl.querySelector('#sx-hg-sb').value) || 22.5);
        cfg.hingeLayer = String(this.panelBodyEl.querySelector('#sx-hg-lay').value || 'ABF_BLE').trim() || 'ABF_BLE';
        cfg.hingePilotEnabled = this.panelBodyEl.querySelector('#sx-hg-plt').checked;
        cfg.hingePilotSpacingMm = Math.max(20, Number(this.panelBodyEl.querySelector('#sx-hg-psp').value) || 48);
        cfg.hingePilotDiaMm = Math.max(1.5, Number(this.panelBodyEl.querySelector('#sx-hg-pdia').value) || 3);
        cfg.hingePilotOffsetMm = Number(this.panelBodyEl.querySelector('#sx-hg-poff').value);
        if (!Number.isFinite(cfg.hingePilotOffsetMm)) cfg.hingePilotOffsetMm = 6;
        cfg.hingePilotLayer = String(this.panelBodyEl.querySelector('#sx-hg-play').value || 'ABF_KM').trim() || 'ABF_KM';
        if (reRender || prevMode !== cfg.hingeCountMode) {
          this._renderPanel('hinge');
        }
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && this.app.tools.activeTool === sxTool) {
          sxTool._updateVcbPrompt();
          if (sxTool.lastMouse) sxTool._refreshHover(sxTool.lastMouse.x, sxTool.lastMouse.y);
          this.app.viewport.render();
        }
      };
      this.panelBodyEl.querySelector('#sx-hg-mode').addEventListener('change', () => syncHinge(true));
      this.panelBodyEl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', () => syncHinge(false));
        inp.addEventListener('change', () => syncHinge(false));
      });
      this.panelBodyEl.querySelector('#sx-act-hg-auto').addEventListener('click', () => {
        syncHinge(false);
        this.app.cnc.autoApplyHingesSelection();
      });
      this.panelBodyEl.querySelector('#sx-act-hg-clr').addEventListener('click', () => {
        this.app.cnc.clearHingesSelection();
      });
    } else if (toolId === 'bend') {
      const pitchMm = Number(((Number(cfg.bendToolDiaMm) || 5) + (Number(cfg.bendWebMm) || 4)).toFixed(1));
      const overhangMm = Number(cfg.bendOverhangMm ?? 3);
      const bveOffsetMm = Number(cfg.bendBveOffsetMm ?? 1);
      this.panelTitleEl.textContent = 'Tool 10 — Bo Góc & Trải Mặt Uốn Cong';
      this.panelBodyEl.innerHTML = `
        <div class="sx-note">
          <b>Bước 1:</b> Click góc đứng khối hộp để <b>Bo góc R</b>.<br/>
          <b>Bước 2:</b> Bấm nút dưới để bóc Dưỡng cong + Xương đỡ + Tấm trải phẳng Zigzag.
        </div>
        <div class="sx-zsu-card">
          <div class="sx-row"><span>Bán kính bo R (mm)</span><input id="sx-bd-r" type="number" class="sx-inp" value="${cfg.bendRadiusMm ?? 150}" min="20" max="2000" step="10" /></div>
          <div class="sx-row"><span>Độ dày ván (mm)</span><input id="sx-bd-t" type="number" class="sx-inp" value="${cfg.bendBoardThkMm ?? 17.5}" min="5" max="40" step="0.5" /></div>
          <div class="sx-row"><span>Bản rộng xương đỡ (mm)</span><input id="sx-bd-rib" type="number" class="sx-inp" value="${cfg.bendRibWidthMm ?? 80}" min="30" max="250" step="5" /></div>
          <div class="sx-row"><span>Đường kính dao xẻ (mm)</span><input id="sx-bd-dia" type="number" class="sx-inp" value="${cfg.bendToolDiaMm ?? 5}" min="2" max="16" step="0.5" /></div>
          <div class="sx-row"><span>Thịt chừa giữa 2 đường (mm)</span><input id="sx-bd-web" type="number" class="sx-inp" value="${cfg.bendWebMm ?? 4}" min="1" max="20" step="0.5" /></div>
          <div id="sx-bd-summary" class="sx-note" style="margin:4px 0 0;font-size:10.5px;color:var(--primary);">
            Bước dao: <b>${pitchMm} mm</b> • Ăn qua: <b>+${overhangMm} mm</b> • ABF_BVE: <b>+${bveOffsetMm} mm</b>
          </div>
        </div>
        <details class="sx-adv">
          <summary>Nâng cao</summary>
          <div class="sx-adv-body">
            <div class="sx-row"><span>Không bọc mặt sau tường</span><input id="sx-bd-back" type="checkbox" class="sx-toggle" ${cfg.bendBackOpen !== false ? 'checked' : ''} /></div>
            <div class="sx-row"><span>Ăn qua mép ván 2 đầu (mm)</span><input id="sx-bd-over" type="number" class="sx-inp" value="${overhangMm}" min="-20" max="20" step="0.5" /></div>
            <div class="sx-row"><span>ABF_BVE cách mép ngoài (mm)</span><input id="sx-bd-bve" type="number" class="sx-inp" value="${bveOffsetMm}" min="-20" max="20" step="0.5" /></div>
            <div class="sx-row"><span>Layer xẻ rãnh (Zigzag)</span><input id="sx-bd-lay" type="text" class="sx-inp" style="width:115px;" value="${cfg.bendLayer || 'ABF_XE_RANH'}" /></div>
          </div>
        </details>
        <div class="sx-actions">
          <button id="sx-act-bd-unfold" class="sx-btn primary">⚡ Bóc kết cấu &amp; Trải mặt uốn cong</button>
        </div>
      `;
      const syncBend = () => {
        cfg.bendRadiusMm = Math.max(20, Number(this.panelBodyEl.querySelector('#sx-bd-r').value) || 150);
        cfg.bendBoardThkMm = Math.max(5, Number(this.panelBodyEl.querySelector('#sx-bd-t').value) || 17.5);
        cfg.bendRibWidthMm = Math.max(30, Number(this.panelBodyEl.querySelector('#sx-bd-rib').value) || 80);
        cfg.bendBackOpen = this.panelBodyEl.querySelector('#sx-bd-back').checked;
        cfg.bendToolDiaMm = Math.max(2, Number(this.panelBodyEl.querySelector('#sx-bd-dia').value) || 5);
        cfg.bendWebMm = Math.max(1, Number(this.panelBodyEl.querySelector('#sx-bd-web').value) || 4);
        cfg.bendOverhangMm = Number(this.panelBodyEl.querySelector('#sx-bd-over').value);
        if (!Number.isFinite(cfg.bendOverhangMm)) cfg.bendOverhangMm = 3;
        cfg.bendBveOffsetMm = Number(this.panelBodyEl.querySelector('#sx-bd-bve').value);
        if (!Number.isFinite(cfg.bendBveOffsetMm)) cfg.bendBveOffsetMm = 1;
        cfg.bendLayer = String(this.panelBodyEl.querySelector('#sx-bd-lay').value || 'ABF_XE_RANH').trim() || 'ABF_XE_RANH';
        const pMm = Number((cfg.bendToolDiaMm + cfg.bendWebMm).toFixed(1));
        const sumEl = this.panelBodyEl.querySelector('#sx-bd-summary');
        if (sumEl) sumEl.innerHTML = `Bước dao: <b>${pMm} mm</b> • Ăn qua: <b>+${cfg.bendOverhangMm} mm</b> • ABF_BVE: <b>+${cfg.bendBveOffsetMm} mm</b>`;
        const sxTool = this.app.tools?.tools?.get('sx_cnc');
        if (sxTool && this.app.tools.activeTool === sxTool) {
          sxTool._updateVcbPrompt();
          if (sxTool.lastMouse) sxTool._refreshHover(sxTool.lastMouse.x, sxTool.lastMouse.y);
          this.app.viewport.render();
        }
      };
      this.panelBodyEl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', syncBend);
        inp.addEventListener('change', syncBend);
      });
      this.panelBodyEl.querySelector('#sx-act-bd-unfold').addEventListener('click', () => {
        syncBend();
        this.app.cnc.unfoldBentBlockSelection();
      });
    }
  }

  // =========================================================================
  // THƯ VIỆN MẪU TỰ LƯU TỪ GROUP (%APPDATA%\MiniDraw\custom_library.json)
  // =========================================================================
  async _loadCustomLibrary() {
    try {
      if (window.miniDrawDesktop && typeof window.miniDrawDesktop.loadCustomLibrary === 'function') {
        const list = await window.miniDrawDesktop.loadCustomLibrary();
        if (Array.isArray(list)) {
          this.customLibrary = list;
          if (this.activeTool === 'studio' && this._studioActiveTab === 'saved') {
            this._refreshSavedLibraryUi?.();
          }
          return;
        }
      }
    } catch (_err) {
      // fallback localStorage
    }
    try {
      const raw = window.localStorage.getItem(CUSTOM_LIBRARY_LS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      this.customLibrary = Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      this.customLibrary = [];
    }
  }

  async _persistCustomLibrary() {
    try {
      if (window.miniDrawDesktop && typeof window.miniDrawDesktop.saveCustomLibrary === 'function') {
        await window.miniDrawDesktop.saveCustomLibrary(this.customLibrary);
        return;
      }
    } catch (_err) {
      // fallback
    }
    try {
      window.localStorage.setItem(CUSTOM_LIBRARY_LS_KEY, JSON.stringify(this.customLibrary));
    } catch (_err) {
      // ignore quota
    }
  }

  promptSaveSelectionToLibrary(groupId = null) {
    const model = this.app.model;
    let solids = [];
    let defaultName = 'Mau_Tu_Luu';

    if (groupId && model.groups.has(groupId)) {
      const grp = model.groups.get(groupId);
      defaultName = grp?.name || defaultName;
      solids = Array.from(model.solids.values()).filter((s) => s.groupId === groupId);
    }
    if (solids.length === 0) {
      solids = model.getSelectedSolids();
      if (solids.length > 0 && solids[0].groupName) defaultName = solids[0].groupName;
    }
    if (solids.length === 0) {
      this.app.setStatus('Hãy chọn một Group cần lưu vào Thư viện.');
      return;
    }

    // Tính kích thước phủ bì của Group
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of solids) {
      if (!s.bounds) s.refreshBounds();
      minX = Math.min(minX, s.bounds.min[0]);
      minY = Math.min(minY, s.bounds.min[1]);
      minZ = Math.min(minZ, s.bounds.min[2]);
      maxX = Math.max(maxX, s.bounds.max[0]);
      maxY = Math.max(maxY, s.bounds.max[1]);
      maxZ = Math.max(maxZ, s.bounds.max[2]);
    }
    const W = Math.round(maxX - minX);
    const D = Math.round(maxY - minY);
    const H = Math.round(maxZ - minZ);

    const old = document.getElementById('md-lib-save-modal');
    if (old) old.remove();

    const ov = document.createElement('div');
    ov.id = 'md-lib-save-modal';
    ov.className = 'md-confirm-overlay';
    ov.innerHTML = `
      <div class="md-confirm-box" role="dialog" aria-modal="true" style="width:400px;">
        <div class="md-confirm-head">
          <span>⭐ Lưu Group vào Thư viện mẫu</span>
        </div>
        <div class="md-confirm-body" style="display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11.5px;color:var(--muted);">
            Đã chọn <b>${solids.length} tấm</b> • Kích thước: <b>${W} × ${D} × ${H} mm</b>
          </div>
          <label class="sx-fld">
            <span>Tên mẫu trong Thư viện</span>
            <input id="md-lib-name" type="text" class="sx-inp" style="text-align:left;" value="${defaultName.replace(/"/g, '&quot;')}" />
          </label>
          <label class="sx-fld">
            <span>Ghi chú (tùy chọn)</span>
            <input id="md-lib-note" type="text" class="sx-inp" style="text-align:left;" placeholder="VD: Tủ bếp góc L, Tủ áo cánh kính..." />
          </label>
        </div>
        <div class="md-confirm-foot">
          <button id="md-lib-cancel" class="sx-btn" type="button">Hủy</button>
          <button id="md-lib-ok" class="sx-btn primary" type="button">💾 Lưu vào Thư viện</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    const nameInp = ov.querySelector('#md-lib-name');
    const noteInp = ov.querySelector('#md-lib-note');
    nameInp.focus();
    nameInp.select();

    const close = () => {
      window.removeEventListener('keydown', onKey, true);
      ov.remove();
    };

    const doSave = async () => {
      const name = String(nameInp.value || '').trim() || defaultName;
      const note = String(noteInp.value || '').trim();
      const shift = [-minX, -minY, -minZ];

      const serializedSolids = solids.map((s) => {
        const clone = new SolidEntity(s.toJSON());
        clone.translate(shift);
        const j = clone.toJSON();
        j.panelId = null;
        return j;
      });

      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const createdAt = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

      const entry = {
        id: `lib_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name,
        note,
        createdAt,
        size: [W, D, H],
        panelCount: serializedSolids.length,
        solids: serializedSolids,
      };

      this.customLibrary.unshift(entry);
      this._selectedSavedLibId = entry.id;
      await this._persistCustomLibrary();
      close();

      if (this.activeTool === 'studio' && typeof this._refreshSavedLibraryUi === 'function') {
        this._refreshSavedLibraryUi();
      }
      this.app.setStatus(`⭐ Đã lưu "${name}" (${W}×${D}×${H}mm, ${entry.panelCount} tấm) vào mục "Thư viện đã lưu".`);
    };

    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doSave(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    window.addEventListener('keydown', onKey, true);
    ov.querySelector('#md-lib-ok').addEventListener('click', doSave);
    ov.querySelector('#md-lib-cancel').addEventListener('click', close);
  }

  spawnSavedLibraryItem(item) {
    if (!item || !Array.isArray(item.solids) || item.solids.length === 0) return 0;
    const model = this.app.model;
    const before = model.toJSON();

    // Tính vị trí đặt gọn cạnh các đối tượng đang có (tránh đè lên nhau)
    let offsetX = 0;
    const existing = model.getVisibleSolids();
    if (existing.length > 0) {
      let maxX = -Infinity;
      for (const s of existing) {
        if (s.bounds && Number.isFinite(s.bounds.max[0])) {
          maxX = Math.max(maxX, s.bounds.max[0]);
        }
      }
      if (Number.isFinite(maxX) && maxX > -1e6) {
        offsetX = Math.round(maxX + 300);
      }
    }

    const grpId = `grp_lib_${Date.now()}`;
    const grpName = item.name || 'Mau_Thu_Vien';
    model.groups.set(grpId, { id: grpId, name: grpName });

    const spawnedIds = [];
    for (let i = 0; i < item.solids.length; i++) {
      const raw = JSON.parse(JSON.stringify(item.solids[i]));
      delete raw.id;
      raw.panelId = null;
      raw.groupId = grpId;
      raw.groupName = grpName;
      const solid = new SolidEntity(raw);
      if (offsetX !== 0) solid.translate([offsetX, 0, 0]);
      model.addSolid(solid, true);
      spawnedIds.push(solid.id);
    }

    model.setSelection(spawnedIds);
    model.emit('change');
    const after = model.toJSON();
    this.app.commands.execute({
      label: `Bốc mẫu "${grpName}" từ Thư viện`,
      execute() { model.loadFromJSON(after); },
      undo() { model.loadFromJSON(before); },
    });

    this.app.viewport.zoomExtents();
    this.app.setStatus(`✔ Đã bốc "${grpName}" (${spawnedIds.length} tấm) từ Thư viện vào MiniDraw.`);
    return spawnedIds.length;
  }

  _renderStudioFullPanel() {
    if (this._studioPreview) {
      this._studioPreview.dispose();
      this._studioPreview = null;
    }

    let activeTab = this._studioActiveTab || 'wardrobe';
    const savedCount = this.customLibrary.length;

    this.panelBodyEl.innerHTML = `
      <div class="sx-studio-layout">
        <!-- CỘT TRÁI: THÔNG SỐ & 5 TAB -->
        <div class="sx-studio-left">
          <div class="sx-st-sec" id="sx-st-common-sec">
            <div class="sx-st-title">Thông số chung (mm)</div>
            <div class="sx-grid-3">
              <label class="sx-fld"><span>Ván thùng</span><input id="st-t-carcass" type="number" class="sx-inp" value="17.5" step="0.5" /></label>
              <label class="sx-fld"><span>Ván cánh</span><input id="st-t-door" type="number" class="sx-inp" value="17.5" step="0.5" /></label>
              <label class="sx-fld"><span>Ván hậu</span><input id="st-t-back" type="number" class="sx-inp" value="7" step="0.5" /></label>
            </div>
          </div>

          <div class="sx-st-tabs">
            <button class="sx-st-tab ${activeTab === 'wardrobe' ? 'active' : ''}" data-st-tab="wardrobe">1. Tủ Áo</button>
            <button class="sx-st-tab ${activeTab === 'kitchen' ? 'active' : ''}" data-st-tab="kitchen">2. Tủ Bếp</button>
            <button class="sx-st-tab ${activeTab === 'bed' ? 'active' : ''}" data-st-tab="bed">3. Giường</button>
            <button class="sx-st-tab ${activeTab === 'desk' ? 'active' : ''}" data-st-tab="desk">4. Bàn</button>
            <button class="sx-st-tab sx-st-tab-saved ${activeTab === 'saved' ? 'active' : ''}" data-st-tab="saved">
              <span>⭐ Thư viện đã lưu</span>
              <span id="sx-saved-count-badge" class="sx-saved-badge">${savedCount}</span>
            </button>
          </div>

          <!-- TAB 1: TỦ ÁO -->
          <div class="sx-st-pane ${activeTab === 'wardrobe' ? 'active' : ''}" data-st-pane="wardrobe">
            <div class="sx-st-sec">
              <div class="sx-st-title">Kích thước phủ bì Tủ Áo (mm)</div>
              <div class="sx-grid-3">
                <label class="sx-fld"><span>Rộng (W)</span><input id="sw-w" type="number" class="sx-inp" value="1800" step="10" /></label>
                <label class="sx-fld"><span>Sâu (D)</span><input id="sw-d" type="number" class="sx-inp" value="600" step="10" /></label>
                <label class="sx-fld"><span>Cao (H)</span><input id="sw-h" type="number" class="sx-inp" value="2860" step="10" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Chân đế &amp; Phào nóc</div>
              <div class="sx-grid-2">
                <label class="sx-fld"><span>Kiểu chân</span>
                  <select id="sw-plinth-type" class="sx-inp">
                    <option value="side_to_floor" selected>Hồi chạm đất</option>
                    <option value="separate">Chân rời</option>
                    <option value="none">Không chân</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Cao chân (mm)</span><input id="sw-plinth-h" type="number" class="sx-inp" value="50" step="5" /></label>
              </div>
              <div class="sx-grid-2" style="margin-top:6px;align-items:center;">
                <label class="sx-chk"><input id="sw-has-crown" type="checkbox" checked /><span>Có phào nóc</span></label>
                <label class="sx-fld"><span>Cao phào (mm)</span><input id="sw-crown-h" type="number" class="sx-inp" value="60" step="5" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Chia khoang C1 &amp; Khoang trên C2</div>
              <div class="sx-grid-2">
                <label class="sx-fld"><span>Khoang dọc C1</span><input id="sw-bay" type="number" class="sx-inp" value="2" min="1" max="8" /></label>
                <label class="sx-fld"><span>Đợt / khoang C1</span><input id="sw-shelf" type="number" class="sx-inp" value="2" min="0" max="12" /></label>
              </div>
              <label class="sx-chk" style="margin-top:6px;"><input id="sw-has-upper" type="checkbox" checked /><span>Có khoang trên rời C2</span></label>
              <div class="sx-grid-2" style="margin-top:6px;">
                <label class="sx-fld"><span>Cao C2 (mm)</span><input id="sw-upper-h" type="number" class="sx-inp" value="600" step="10" /></label>
                <label class="sx-fld"><span>Khoang dọc C2</span><input id="sw-upper-bay" type="number" class="sx-inp" value="4" min="1" max="8" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Hệ cánh tủ</div>
              <div class="sx-grid-3">
                <label class="sx-fld"><span>Loại cánh</span>
                  <select id="sw-door-type" class="sx-inp">
                    <option value="hinged" selected>Cánh mở</option>
                    <option value="sliding">Cánh lùa</option>
                    <option value="none">Không cánh</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Cánh dưới C1</span><input id="sw-ldoor" type="number" class="sx-inp" value="4" min="0" max="12" /></label>
                <label class="sx-fld"><span>Cánh trên C2</span><input id="sw-udoor" type="number" class="sx-inp" value="4" min="0" max="12" /></label>
              </div>
            </div>
          </div>

          <!-- TAB 2: TỦ BẾP -->
          <div class="sx-st-pane ${activeTab === 'kitchen' ? 'active' : ''}" data-st-pane="kitchen">
            <div class="sx-st-sec">
              <div class="sx-st-title">Loại Tủ Bếp &amp; Kích thước (mm)</div>
              <div class="sx-grid-2">
                <label class="sx-fld"><span>Loại bếp</span>
                  <select id="sk-type" class="sx-inp">
                    <option value="base" selected>Tủ dưới (Xà đứng 70/150)</option>
                    <option value="upper">Tủ trên (Nóc liền)</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Cao chân (mm)</span><input id="sk-plinth" type="number" class="sx-inp" value="100" step="5" /></label>
              </div>
              <div class="sx-grid-3" style="margin-top:6px;">
                <label class="sx-fld"><span>Tổng rộng W</span><input id="sk-w" type="number" class="sx-inp" value="2000" step="10" /></label>
                <label class="sx-fld"><span>Sâu (D)</span><input id="sk-d" type="number" class="sx-inp" value="580" step="10" /></label>
                <label class="sx-fld"><span>Cao (H)</span><input id="sk-h" type="number" class="sx-inp" value="810" step="10" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Chia khoang rời &amp; Cánh / Đợt</div>
              <div class="sx-grid-2">
                <label class="sx-fld"><span>Kiểu chia</span>
                  <select id="sk-split" class="sx-inp">
                    <option value="equal" selected>Chia đều khoang</option>
                    <option value="custom">Nhập rộng từng khoang</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Số khoang</span><input id="sk-mods" type="number" class="sx-inp" value="3" min="1" max="12" /></label>
              </div>
              <label class="sx-fld" style="margin-top:6px;"><span>Rộng tùy chỉnh (VD: 800, 600, 600)</span><input id="sk-custom-w" type="text" class="sx-inp" placeholder="800, 600, 600" /></label>
              <div class="sx-grid-2" style="margin-top:6px;">
                <label class="sx-fld"><span>Số cánh / khoang (0=auto)</span><input id="sk-doors" type="number" class="sx-inp" value="0" min="0" max="6" /></label>
                <label class="sx-fld"><span>Số đợt / khoang</span><input id="sk-shelves" type="number" class="sx-inp" value="1" min="0" max="6" /></label>
              </div>
              <label class="sx-chk" style="margin-top:6px;"><input id="sk-nodoor" type="checkbox" /><span>Không làm cánh</span></label>
            </div>
          </div>

          <!-- TAB 3: GIƯỜNG -->
          <div class="sx-st-pane ${activeTab === 'bed' ? 'active' : ''}" data-st-pane="bed">
            <div class="sx-st-sec">
              <div class="sx-st-title">Kích thước đệm &amp; Đầu giường (mm)</div>
              <div class="sx-grid-3">
                <label class="sx-fld"><span>Cỡ đệm</span>
                  <select id="sb-preset" class="sx-inp">
                    <option value="1800x2000" selected>1800×2000</option>
                    <option value="1600x2000">1600×2000</option>
                    <option value="1200x2000">1200×2000</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Rộng đệm</span><input id="sb-w" type="number" class="sx-inp" value="1800" step="50" /></label>
                <label class="sx-fld"><span>Dài đệm</span><input id="sb-d" type="number" class="sx-inp" value="2000" step="50" /></label>
              </div>
              <div class="sx-grid-3" style="margin-top:6px;">
                <label class="sx-fld"><span>Cao vai</span><input id="sb-rail" type="number" class="sx-inp" value="300" step="10" /></label>
                <label class="sx-fld"><span>Cao đầu giường</span><input id="sb-head" type="number" class="sx-inp" value="900" step="10" /></label>
                <label class="sx-fld"><span>Thang ngang</span><input id="sb-slats" type="number" class="sx-inp" value="2" min="1" max="8" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Ngăn kéo hông (chừa 400mm táp)</div>
              <div class="sx-grid-2">
                <label class="sx-fld"><span>Vị trí NK</span>
                  <select id="sb-side" class="sx-inp">
                    <option value="none" selected>Không ngăn kéo</option>
                    <option value="left">Bên trái</option>
                    <option value="right">Bên phải</option>
                    <option value="both">Cả 2 bên</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Số NK mỗi bên</span><input id="sb-drw" type="number" class="sx-inp" value="2" min="1" max="3" /></label>
              </div>
            </div>
          </div>

          <!-- TAB 4: BÀN (5 TEMPLATE) -->
          <div class="sx-st-pane ${activeTab === 'desk' ? 'active' : ''}" data-st-pane="desk">
            <div class="sx-st-sec">
              <div class="sx-st-title">Mẫu Bàn (5 Template phổ thông)</div>
              <label class="sx-fld"><span>Chọn mẫu bàn</span>
                <select id="sd-tpl" class="sx-inp">
                  <option value="one_pedestal" selected>1. Bàn 1 hồi + 1 hộc ngăn kéo</option>
                  <option value="classic_yem">2. Bàn 2 hồi đặc + yếm + NK dưới mặt</option>
                  <option value="double_pedestal">3. Bàn giám đốc / đôi (2 hộc 2 bên)</option>
                  <option value="study_bookshelf">4. Bàn học liền giá sách trên mặt</option>
                  <option value="vanity_table">5. Bàn trang điểm (1 hộc + NK mỹ phẩm)</option>
                </select>
              </label>
              <div class="sx-grid-3" style="margin-top:6px;">
                <label class="sx-fld"><span>Rộng (W)</span><input id="sd-w" type="number" class="sx-inp" value="1200" step="20" /></label>
                <label class="sx-fld"><span>Sâu (D)</span><input id="sd-d" type="number" class="sx-inp" value="600" step="20" /></label>
                <label class="sx-fld"><span>Cao (H)</span><input id="sd-h" type="number" class="sx-inp" value="750" step="10" /></label>
              </div>
            </div>
            <div class="sx-st-sec">
              <div class="sx-st-title">Hộc ngăn kéo, Yếm &amp; Giá sách</div>
              <div class="sx-grid-3">
                <label class="sx-fld"><span>Rộng hộc NK</span><input id="sd-pedw" type="number" class="sx-inp" value="400" step="10" /></label>
                <label class="sx-fld"><span>Vị trí hộc</span>
                  <select id="sd-side" class="sx-inp">
                    <option value="right" selected>Bên phải</option>
                    <option value="left">Bên trái</option>
                  </select>
                </label>
                <label class="sx-fld"><span>Số ngăn kéo</span><input id="sd-drw" type="number" class="sx-inp" value="3" min="1" max="5" /></label>
              </div>
              <div class="sx-grid-2" style="margin-top:6px;">
                <label class="sx-fld"><span>Cao yếm sau</span><input id="sd-apron" type="number" class="sx-inp" value="300" step="20" /></label>
                <label class="sx-fld"><span>Cao giá sách</span><input id="sd-shelfh" type="number" class="sx-inp" value="850" step="20" /></label>
              </div>
            </div>
          </div>

          <!-- TAB 5: THƯ VIỆN ĐÃ LƯU TỪ GROUP -->
          <div class="sx-st-pane ${activeTab === 'saved' ? 'active' : ''}" data-st-pane="saved">
            <div class="sx-st-sec">
              <div class="sx-st-title">Thư viện đã lưu từ Group</div>
              <input id="sx-lib-search" type="text" class="sx-inp" style="width:100%;text-align:left;box-sizing:border-box;" placeholder="🔍 Tìm tên mẫu đã lưu..." />
              <div style="font-size:10.5px;color:var(--muted);margin-top:5px;">
                Mẹo: Chuột phải vào <b>Group bất kỳ</b> trong MiniDraw → <b>⭐ Lưu vào Thư viện mẫu</b> để lưu thêm vào đây. Click đúp để bốc ra ngay.
              </div>
            </div>
            <div id="sx-lib-list" class="sx-lib-list"></div>
          </div>
        </div>

        <!-- CỘT PHẢI: KHUNG PREVIEW 3D TO CHUẨN SKETCHUP PC -->
        <div class="sx-studio-right">
          <div class="sx-preview-topbar">
            <span id="sx-pv-title" class="sx-preview-title">Đang khởi tạo Preview 3D...</span>
            <div class="sx-preview-controls">
              <label class="sx-chk"><input id="sx-pv-doors" type="checkbox" checked /><span>Cánh</span></label>
              <label class="sx-chk"><input id="sx-pv-xray" type="checkbox" /><span>X-Ray</span></label>
              <button id="sx-pv-fit" type="button" class="sx-btn" style="padding:3px 8px;font-size:11px;">Fit</button>
            </div>
          </div>
          <div class="sx-preview-canvas-wrap">
            <div id="sx-pv-canvas" style="width:100%;height:100%;"></div>
            <div id="sx-pv-empty" class="sx-preview-empty" style="display:none;">
              <span>Chưa có mẫu nào trong Thư viện đã lưu.</span>
              <span>Chuột phải vào Group bất kỳ trên MiniDraw → chọn <b>⭐ Lưu vào Thư viện mẫu</b>.</span>
            </div>
          </div>
          <div class="sx-preview-foot">
            <div id="sx-pv-hint" class="sx-preview-hint">Kéo chuột trái: Xoay 3D • Chuột phải / Shift+kéo: Di chuyển • Lăn chuột: Phóng to/thu nhỏ</div>
            <button id="sx-act-studio-build" class="sx-btn primary sx-preview-build-btn">🚀 Dựng Sản Phẩm vào MiniDraw</button>
          </div>
        </div>
      </div>
    `;

    const q = (id) => this.panelBodyEl.querySelector(id);
    const pvCanvasEl = q('#sx-pv-canvas');
    const pvTitleEl = q('#sx-pv-title');
    const pvEmptyEl = q('#sx-pv-empty');
    const pvBuildBtn = q('#sx-act-studio-build');
    const commonSecEl = q('#sx-st-common-sec');

    this._studioPreview = new StudioPreview3D(pvCanvasEl);

    const readParamsForTab = (tab) => {
      const common = {
        tCarcass: Number(q('#st-t-carcass').value) || 17.5,
        tDoor: Number(q('#st-t-door').value) || 17.5,
        tBack: Number(q('#st-t-back').value) || 7.0,
        doorGap: 3,
      };
      if (tab === 'wardrobe') {
        return {
          ...common,
          w: Number(q('#sw-w').value), d: Number(q('#sw-d').value), h: Number(q('#sw-h').value),
          plinthType: q('#sw-plinth-type').value, plinthH: Number(q('#sw-plinth-h').value),
          hasCrown: q('#sw-has-crown').checked, crownH: Number(q('#sw-crown-h').value),
          bayCount: Number(q('#sw-bay').value), shelfCount: Number(q('#sw-shelf').value),
          hasUpper: q('#sw-has-upper').checked, upperH: Number(q('#sw-upper-h').value),
          upperBayCount: Number(q('#sw-upper-bay').value),
          doorType: q('#sw-door-type').value,
          lowerDoorCount: Number(q('#sw-ldoor').value), upperDoorCount: Number(q('#sw-udoor').value),
        };
      }
      if (tab === 'kitchen') {
        return {
          ...common,
          kType: q('#sk-type').value, plinthH: Number(q('#sk-plinth').value),
          w: Number(q('#sk-w').value), d: Number(q('#sk-d').value), h: Number(q('#sk-h').value),
          splitMode: q('#sk-split').value, moduleCount: Number(q('#sk-mods').value),
          customWidths: q('#sk-custom-w').value,
          doorCount: Number(q('#sk-doors').value), shelfCount: Number(q('#sk-shelves').value),
          noDoor: q('#sk-nodoor').checked,
        };
      }
      if (tab === 'bed') {
        return {
          ...common,
          w: Number(q('#sb-w').value), d: Number(q('#sb-d').value),
          railH: Number(q('#sb-rail').value), headH: Number(q('#sb-head').value),
          slats: Number(q('#sb-slats').value),
          drawerSide: q('#sb-side').value, drawers: Number(q('#sb-drw').value),
        };
      }
      return {
        ...common,
        template: q('#sd-tpl').value,
        w: Number(q('#sd-w').value), d: Number(q('#sd-d').value), h: Number(q('#sd-h').value),
        pedW: Number(q('#sd-pedw').value), pedSide: q('#sd-side').value,
        drawerCount: Number(q('#sd-drw').value), apronH: Number(q('#sd-apron').value),
        shelfH: Number(q('#sd-shelfh').value),
      };
    };

    const updatePreview = (refit = true) => {
      if (!this._studioPreview) return;
      if (commonSecEl) commonSecEl.style.display = activeTab === 'saved' ? 'none' : '';

      if (activeTab === 'saved') {
        const item = this.customLibrary.find((x) => x.id === this._selectedSavedLibId) || this.customLibrary[0] || null;
        if (item) {
          this._selectedSavedLibId = item.id;
          const previewSolids = (item.solids || []).map((raw) => new SolidEntity(raw));
          this._studioPreview.setSolids(previewSolids, refit);
          const sz = item.size || [0, 0, 0];
          pvTitleEl.textContent = `⭐ ${item.name} — ${sz[0]}×${sz[1]}×${sz[2]} mm (${previewSolids.length} tấm)`;
          pvEmptyEl.style.display = 'none';
          pvBuildBtn.textContent = `🚀 Bốc "${item.name}" vào MiniDraw`;
          pvBuildBtn.disabled = false;
        } else {
          this._studioPreview.setSolids([], true);
          pvTitleEl.textContent = '⭐ Thư viện đã lưu (Trống)';
          pvEmptyEl.style.display = 'flex';
          pvBuildBtn.textContent = '🚀 Bốc mẫu này vào MiniDraw';
          pvBuildBtn.disabled = true;
        }
        return;
      }

      pvEmptyEl.style.display = 'none';
      pvBuildBtn.disabled = false;
      pvBuildBtn.textContent = '🚀 Dựng Sản Phẩm vào MiniDraw';

      const params = readParamsForTab(activeTab);
      let built = null;
      if (activeTab === 'wardrobe') built = buildWardrobePanels(params);
      else if (activeTab === 'kitchen') built = buildKitchenPanels(params);
      else if (activeTab === 'bed') built = buildBedPanels(params);
      else built = buildDeskPanels(params);

      const items = built?.items || [];
      this._studioPreview.setSolids(items, refit);
      pvTitleEl.textContent = `${built?.grpName || 'Preview 3D'} (${items.length} tấm)`;
    };

    const renderSavedLibraryList = () => {
      const badge = q('#sx-saved-count-badge');
      if (badge) badge.textContent = String(this.customLibrary.length);
      const listEl = q('#sx-lib-list');
      if (!listEl) return;

      const keyword = String(q('#sx-lib-search')?.value || '').trim().toLowerCase();
      const filtered = keyword
        ? this.customLibrary.filter((it) =>
            String(it.name || '').toLowerCase().includes(keyword) ||
            String(it.note || '').toLowerCase().includes(keyword)
          )
        : this.customLibrary;

      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="sx-note">${this.customLibrary.length === 0 ? 'Chưa có mẫu nào. Chuột phải vào Group bất kỳ → <b>⭐ Lưu vào Thư viện mẫu</b>.' : 'Không tìm thấy mẫu khớp từ khóa.'}</div>`;
        if (activeTab === 'saved') updatePreview(true);
        return;
      }

      if (!filtered.some((x) => x.id === this._selectedSavedLibId)) {
        this._selectedSavedLibId = filtered[0].id;
      }

      listEl.innerHTML = filtered.map((it) => {
        const isActive = it.id === this._selectedSavedLibId;
        const sz = it.size || [0, 0, 0];
        return `
          <div class="sx-lib-card ${isActive ? 'active' : ''}" data-lib-id="${it.id}">
            <div class="sx-lib-card-top">
              <span class="sx-lib-card-name" title="${it.name}">📦 ${it.name}</span>
              <div class="sx-lib-card-actions">
                <button type="button" class="sx-lib-mini-btn" data-lib-spawn="${it.id}" title="Bốc mẫu này vào MiniDraw">Bốc ra</button>
                <button type="button" class="sx-lib-mini-btn danger" data-lib-del="${it.id}" title="Xóa khỏi thư viện">✕</button>
              </div>
            </div>
            <div class="sx-lib-card-meta">${sz[0]}×${sz[1]}×${sz[2]} mm • ${it.panelCount || (it.solids || []).length} tấm${it.createdAt ? ` • ${it.createdAt}` : ''}</div>
            ${it.note ? `<div class="sx-lib-card-meta" style="color:var(--text);">${it.note}</div>` : ''}
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.sx-lib-card').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          this._selectedSavedLibId = card.dataset.libId;
          renderSavedLibraryList();
          updatePreview(true);
        });
        card.addEventListener('dblclick', (e) => {
          if (e.target.closest('button')) return;
          const it = this.customLibrary.find((x) => x.id === card.dataset.libId);
          if (it) this.spawnSavedLibraryItem(it);
        });
      });

      listEl.querySelectorAll('[data-lib-spawn]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const it = this.customLibrary.find((x) => x.id === btn.dataset.libSpawn);
          if (it) this.spawnSavedLibraryItem(it);
        });
      });

      listEl.querySelectorAll('[data-lib-del]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const id = btn.dataset.libDel;
          this.customLibrary = this.customLibrary.filter((x) => x.id !== id);
          if (this._selectedSavedLibId === id) {
            this._selectedSavedLibId = this.customLibrary[0]?.id || null;
          }
          await this._persistCustomLibrary();
          renderSavedLibraryList();
          if (activeTab === 'saved') updatePreview(true);
          this.app.setStatus('Đã xóa mẫu khỏi Thư viện đã lưu.');
        });
      });
    };

    this._refreshSavedLibraryUi = () => {
      renderSavedLibraryList();
      if (activeTab === 'saved') updatePreview(true);
    };

    // Chuyển tab 1..5
    this.panelBodyEl.querySelectorAll('[data-st-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.stTab;
        this._studioActiveTab = activeTab;
        this.panelBodyEl.querySelectorAll('[data-st-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        this.panelBodyEl.querySelectorAll('[data-st-pane]').forEach((p) => p.classList.toggle('active', p.dataset.stPane === activeTab));
        if (activeTab === 'saved') renderSavedLibraryList();
        updatePreview(true);
      });
    });

    // Tìm kiếm trong Thư viện đã lưu
    q('#sx-lib-search')?.addEventListener('input', () => renderSavedLibraryList());

    // Nút điều khiển khung Preview 3D (Cánh / X-Ray / Fit)
    q('#sx-pv-doors').addEventListener('change', (e) => this._studioPreview?.setShowDoors(e.target.checked));
    q('#sx-pv-xray').addEventListener('change', (e) => this._studioPreview?.setXRay(e.target.checked));
    q('#sx-pv-fit').addEventListener('click', () => this._studioPreview?.resetView());

    // Preset cỡ đệm giường
    q('#sb-preset').addEventListener('change', (e) => {
      const [bw, bd] = e.target.value.split('x').map(Number);
      if (bw && bd) {
        q('#sb-w').value = bw;
        q('#sb-d').value = bd;
      }
      updatePreview(false);
    });

    // Tự đổi sâu/cao khi chọn Tủ bếp trên/dưới
    q('#sk-type').addEventListener('change', (e) => {
      if (e.target.value === 'upper') {
        q('#sk-d').value = 350;
        q('#sk-h').value = 750;
        q('#sk-plinth').value = 0;
      } else {
        q('#sk-d').value = 580;
        q('#sk-h').value = 810;
        q('#sk-plinth').value = 100;
      }
      updatePreview(true);
    });

    // Live Preview 3D ngay khi đổi bất kỳ thông số nào
    let previewTimer = null;
    const scheduleLivePreview = () => {
      if (activeTab === 'saved') return;
      if (previewTimer) window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(() => {
        previewTimer = null;
        updatePreview(false);
      }, 60);
    };
    this.panelBodyEl.querySelectorAll('.sx-studio-left input, .sx-studio-left select').forEach((el) => {
      if (el.id === 'sx-lib-search' || el.id === 'sb-preset' || el.id === 'sk-type') return;
      el.addEventListener('input', scheduleLivePreview);
      el.addEventListener('change', scheduleLivePreview);
    });

    // Nút Dựng Sản Phẩm / Bốc mẫu từ Thư viện vào MiniDraw
    pvBuildBtn.addEventListener('click', () => {
      if (activeTab === 'saved') {
        const item = this.customLibrary.find((x) => x.id === this._selectedSavedLibId);
        if (item) this.spawnSavedLibraryItem(item);
        return;
      }
      this.app.cnc.buildFromStudio(activeTab, readParamsForTab(activeTab));
    });

    renderSavedLibraryList();
    updatePreview(true);
  }
}
