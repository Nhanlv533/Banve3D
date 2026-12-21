// HudController: Đồng bộ Toolbar, Camera, Outliner [ID.Tên] + Tìm kiếm, Bảng màu 108 ô, Tem nhãn 3D & Modal Cài đặt (Theme + Phím tắt)

import { MATERIALS, MATERIAL_CATEGORIES, hexToCss, cssToHex, fmtMm } from '../core/Constants.js';
import { THEMES, APP_FONTS, SHORTCUT_META, eventToCombo } from '../core/SettingsManager.js';

const TRAY_TITLES = {
  entity: 'Thông tin đối tượng (Entity Info)',
  materials: 'Materials (Bảng màu & Vật liệu)',
  tags: 'Tags / Layers độ dày ván',
  outliner: 'Outliner [ID.Tên]',
};

export class HudController {
  constructor(app) {
    this.app = app;
    this.activeTrayTab = 'outliner';
    this.activeMatCategory = 'colors';
    this.outlinerQuery = '';
    this._collapsedGroups = new Set();
    this._capturingShortcutId = null;

    this.btnUndo = document.getElementById('btn-undo');
    this.btnRedo = document.getElementById('btn-redo');
    this.btnPersp = document.getElementById('btn-proj-persp');
    this.btnOrtho = document.getElementById('btn-proj-ortho');
    this.btnXray = document.getElementById('btn-xray');
    this.btnGrid = document.getElementById('btn-grid');
    this.btnAxes = document.getElementById('btn-axes');
    this.btnZoomExtents = document.getElementById('btn-zoom-extents');
    this.btnClearGuides = document.getElementById('btn-clear-guides');
    this.btnSettings = document.getElementById('btn-settings');

    this.wasmStatusEl = document.getElementById('wasm-status');
    this.groupBannerEl = document.getElementById('group-edit-banner');
    this.groupBannerLblEl = document.getElementById('group-edit-label');
    this.btnExitGroup = document.getElementById('btn-exit-group');
    this.btnHideRest = document.getElementById('btn-hide-rest');
    if (this.btnHideRest) {
      this.btnHideRest.addEventListener('click', () => {
        const next = !this.app.viewport.hideRestOfModel;
        this.app.viewport.setHideRestOfModel(next);
        this.btnHideRest.classList.toggle('active', next);
        this.btnHideRest.textContent = next ? 'Đang ẩn ngoài ✓' : 'Ẩn phần ngoài';
      });
    }
    this.fileOpenInput = document.getElementById('file-open-input');

    this.trayTitleEl = document.getElementById('tray-title');
    this.trayBadgeEl = document.getElementById('tray-badge');
    this.entityInfoEl = document.getElementById('entity-info');
    this.selBadgeEl = document.getElementById('sel-badge');
    this.outlinerEl = document.getElementById('outliner-list');
    this.outlinerSearchEl = document.getElementById('outliner-search');
    this.btnOutlinerClear = document.getElementById('btn-outliner-clear');
    this.solidCountEl = document.getElementById('solid-count');
    this.tagListEl = document.getElementById('tag-list');

    // Materials panel
    this.materialGridEl = document.getElementById('material-grid');
    this.matSwatchEl = document.getElementById('mat-active-swatch');
    this.matNameEl = document.getElementById('mat-active-name');
    this.matCatSelectEl = document.getElementById('mat-cat-select');
    this.btnMatInModel = document.getElementById('btn-mat-inmodel');
    this.btnMatDefault = document.getElementById('btn-mat-default');
    this.btnMatEyedropper = document.getElementById('btn-mat-eyedropper');
    this.btnMatApplySel = document.getElementById('btn-mat-apply-sel');
    this.matEditColor = document.getElementById('mat-edit-color');
    this.matEditHex = document.getElementById('mat-edit-hex');
    this.matEditOpacity = document.getElementById('mat-edit-opacity');
    this.matEditOpLbl = document.getElementById('mat-edit-op-lbl');
    this.matEditName = document.getElementById('mat-edit-name');
    this.btnMatEditApply = document.getElementById('btn-mat-edit-apply');

    // Settings Modal
    this.settingsModalEl = document.getElementById('settings-modal');
    this.themeListEl = document.getElementById('theme-list');
    this.fontListEl = document.getElementById('font-list');
    this.shortcutListEl = document.getElementById('shortcut-list');

    this._bindButtons();
    this._bindDropdownMenus();
    this._bindOutlinerSearch();
    this._bindTrayTabs();
    this._bindMaterialsPanel();
    this._bindSettingsModal();
    this._bindSubscriptions();

    this.syncShortcutBadges();
    this.syncActiveMaterialUi();
    this.renderMaterials();
    this.refreshAll();
  }

  setKernelReady(ok, errMsg = '') {
    if (!this.wasmStatusEl) return;
    if (ok) {
      this.wasmStatusEl.textContent = 'Solid WASM ✔';
      this.wasmStatusEl.classList.add('ok');
    } else {
      this.wasmStatusEl.textContent = 'WASM Lỗi';
      this.wasmStatusEl.title = errMsg;
    }
  }

  _bindOutlinerSearch() {
    if (!this.outlinerSearchEl) return;
    this.outlinerSearchEl.addEventListener('input', () => {
      this.outlinerQuery = this.outlinerSearchEl.value.trim();
      if (this.btnOutlinerClear) {
        this.btnOutlinerClear.style.display = this.outlinerQuery ? 'flex' : 'none';
      }
      this.renderOutliner();
    });
    if (this.btnOutlinerClear) {
      this.btnOutlinerClear.addEventListener('click', () => {
        this.outlinerQuery = '';
        this.outlinerSearchEl.value = '';
        this.btnOutlinerClear.style.display = 'none';
        this.renderOutliner();
        this.outlinerSearchEl.focus();
      });
    }
  }

  // --- MODAL CÀI ĐẶT (THEME + PHÍM TẮT) ---
  _bindSettingsModal() {
    const closeBtn = document.getElementById('btn-settings-close');
    const resetScBtn = document.getElementById('btn-reset-shortcuts');

    const closeModal = () => {
      this._stopShortcutCapture();
      if (this.settingsModalEl) this.settingsModalEl.style.display = 'none';
    };

    if (this.btnSettings) {
      this.btnSettings.addEventListener('click', () => this.openSettingsModal());
    }

    // Bắt sự kiện chỉnh Cỡ chữ MiniDraw (độc lập với CAM Studio G-Code)
    const fsRange = document.getElementById('set-font-size-range');
    const fsChips = document.getElementById('set-font-size-chips');
    if (fsRange) {
      fsRange.addEventListener('input', () => {
        const val = Number(fsRange.value) || 12.5;
        this.app.settings.applyFontSize(val);
        this.renderFontsModal();
      });
    }
    if (fsChips) {
      fsChips.querySelectorAll('[data-md-fsize]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.mdFsize) || 12.5;
          this.app.settings.applyFontSize(val);
          this.renderFontsModal();
        });
      });
    }
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (this.settingsModalEl) {
      this.settingsModalEl.addEventListener('click', (e) => {
        if (e.target === this.settingsModalEl) closeModal();
      });
    }

    document.querySelectorAll('.modal-tab[data-set-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this._stopShortcutCapture();
        const k = tab.dataset.setTab;
        document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.getElementById('set-pane-themes')?.classList.toggle('active', k === 'themes');
        document.getElementById('set-pane-fonts')?.classList.toggle('active', k === 'fonts');
        document.getElementById('set-pane-shortcuts')?.classList.toggle('active', k === 'shortcuts');
        document.getElementById('set-pane-autosave')?.classList.toggle('active', k === 'autosave');
      });
    });

    // Bắt sự kiện cài đặt Tự động lưu (Auto-Save)
    const asChk = document.getElementById('set-autosave-enabled');
    const asMin = document.getElementById('set-autosave-min');
    const asRestore = document.getElementById('btn-restore-autosave');
    if (asChk) {
      asChk.addEventListener('change', () => {
        this.app.settings.setAutoSave(asChk.checked, Number(asMin?.value) || 1);
        this.renderAutoSaveModal();
      });
    }
    if (asMin) {
      asMin.addEventListener('change', () => {
        const v = Math.max(1, Math.min(60, Math.round(Number(asMin.value) || 1)));
        asMin.value = String(v);
        this.app.settings.setAutoSave(asChk ? asChk.checked : true, v);
        this.renderAutoSaveModal();
      });
    }
    if (asRestore) {
      asRestore.addEventListener('click', () => {
        const ok = this.app.io.loadFromLocalStorage();
        if (ok) {
          this.app.commands.clear();
          this.app.viewport.zoomExtents();
          closeModal();
          this.app.setStatus(`✔ Đã khôi phục bản Auto-Save (${this.app.model.solids.size} đối tượng).`);
        } else {
          this.app.setStatus('Chưa có bản Auto-Save nào được lưu.');
        }
      });
    }

    if (resetScBtn) {
      resetScBtn.addEventListener('click', () => {
        this._stopShortcutCapture();
        this.app.settings.resetShortcuts();
        this.renderShortcutsModal();
        this.syncShortcutBadges();
        this.app.setStatus('✔ Đã khôi phục toàn bộ phím tắt mặc định (H = Hide, Alt+A = Unhide All).');
      });
    }

    // Bắt tổ hợp phím mới khi đang ghi nhận phím tắt
    window.addEventListener('keydown', (e) => {
      if (!this._capturingShortcutId) {
        if (e.key === 'Escape' && this.settingsModalEl && this.settingsModalEl.style.display === 'flex') {
          closeModal();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        this._stopShortcutCapture();
        this.renderShortcutsModal();
        return;
      }

      const combo = eventToCombo(e);
      if (!combo) return;

      const actionId = this._capturingShortcutId;
      this._stopShortcutCapture();
      this.app.settings.setShortcut(actionId, combo);
      this.renderShortcutsModal();
      this.syncShortcutBadges();
      this.app.setStatus(`✔ Đã đổi phím tắt sang [${combo}].`);
    }, true);
  }

  _stopShortcutCapture() {
    this._capturingShortcutId = null;
    if (this.app.tools) this.app.tools.suspendedForCapture = false;
  }

  renderThemesModal() {
    if (!this.themeListEl) return;
    const cur = this.app.settings.themeId;
    this.themeListEl.innerHTML = Object.values(THEMES).map((th) => `
      <button class="theme-card ${th.id === cur ? 'active' : ''}" data-theme-id="${th.id}">
        <div class="theme-card-info">
          <strong>${th.id === cur ? '✔ ' : ''}${th.name}</strong>
          <span>${th.desc}</span>
        </div>
        <div class="theme-swatches">
          ${th.swatches.map((hex) => `<span class="theme-sw" style="background:${hex};"></span>`).join('')}
        </div>
      </button>
    `).join('');

    this.themeListEl.querySelectorAll('.theme-card[data-theme-id]').forEach((card) => {
      card.addEventListener('click', () => {
        this.app.settings.applyTheme(card.dataset.themeId);
        this.renderThemesModal();
        this.app.setStatus(`✔ Đã đổi giao diện sang "${THEMES[card.dataset.themeId].name}".`);
      });
    });
  }

  openSettingsModal() {
    this.renderThemesModal();
    this.renderFontsModal();
    this.renderShortcutsModal();
    this.renderAutoSaveModal();
    if (this.settingsModalEl) this.settingsModalEl.style.display = 'flex';
  }

  renderFontsModal() {
    const fsVal = Number(this.app.settings.fontSizePx) || 12.5;
    const fsRange = document.getElementById('set-font-size-range');
    const fsValEl = document.getElementById('set-font-size-val');
    if (fsRange) fsRange.value = String(fsVal);
    if (fsValEl) fsValEl.textContent = `${fsVal}px`;
    document.querySelectorAll('#set-font-size-chips [data-md-fsize]').forEach((btn) => {
      const active = Math.abs(Number(btn.dataset.mdFsize) - fsVal) < 0.1;
      btn.style.background = active ? 'var(--accent)' : '';
      btn.style.color = active ? '#111827' : '';
      btn.style.fontWeight = active ? '700' : '';
    });

    if (!this.fontListEl) return;
    const cur = this.app.settings.fontId || 'segoe';
    this.fontListEl.innerHTML = Object.values(APP_FONTS).map((f) => `
      <button class="theme-card ${f.id === cur ? 'active' : ''}" data-font-id="${f.id}" style="font-family:${f.stack};">
        <div class="theme-card-info">
          <strong>${f.id === cur ? '✔ ' : ''}${f.name}</strong>
          <span>${f.desc}</span>
          <span style="margin-top:3px;font-size:11.5px;color:var(--text);opacity:0.9;">Xem trước: Hồi trái C1 • 580 × 2200 mm • ABF_CAM_D16</span>
        </div>
      </button>
    `).join('');

    this.fontListEl.querySelectorAll('.theme-card[data-font-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const fid = card.dataset.fontId;
        this.app.settings.applyFont(fid);
        this.renderFontsModal();
        this.app.setStatus(`✔ Đã đồng bộ font toàn hệ thống sang "${APP_FONTS[fid].name}".`);
      });
    });
  }

  renderShortcutsModal() {
    if (!this.shortcutListEl) return;
    this.shortcutListEl.innerHTML = SHORTCUT_META.map((item) => {
      const bound = this.app.settings.getShortcut(item.id) || '—';
      const isRec = this._capturingShortcutId === item.id;
      return `
        <div class="sc-row">
          <span>${item.label}</span>
          <button class="sc-key-btn ${isRec ? 'recording' : ''}" data-sc-id="${item.id}">
            ${isRec ? 'Nhấn phím...' : bound}
          </button>
        </div>
      `;
    }).join('');

    this.shortcutListEl.querySelectorAll('.sc-key-btn[data-sc-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._capturingShortcutId = btn.dataset.scId;
        if (this.app.tools) this.app.tools.suspendedForCapture = true;
        this.renderShortcutsModal();
      });
    });
  }

  renderAutoSaveModal() {
    const asChk = document.getElementById('set-autosave-enabled');
    const asMin = document.getElementById('set-autosave-min');
    const asSt = document.getElementById('set-autosave-status');
    const en = this.app.settings.autoSaveEnabled !== false;
    const mins = this.app.settings.autoSaveMinutes || 1;
    if (asChk) asChk.checked = en;
    if (asMin) {
      asMin.value = String(mins);
      asMin.disabled = !en;
    }
    if (asSt) {
      const last = this.app.io?.lastAutoSaveAt;
      const lastTxt = last
        ? ` (gần nhất: ${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')})`
        : '';
      asSt.textContent = en ? `Đang bật Auto-Save mỗi ${mins} phút${lastTxt}.` : 'Auto-Save đang tắt.';
    }
  }

  syncShortcutBadges() {
    if (!this.app.settings) return;
    document.querySelectorAll('kbd[data-kbd-for]').forEach((el) => {
      el.textContent = this.app.settings.getShortcut(el.dataset.kbdFor) || '';
    });
    document.querySelectorAll('[data-kbd-menu]').forEach((el) => {
      el.textContent = this.app.settings.getShortcut(el.dataset.kbdMenu) || '';
    });
  }

  _bindDropdownMenus() {
    const closeAll = () => {
      document.querySelectorAll('.dropdown-menu.open').forEach((m) => m.classList.remove('open'));
    };

    const toggleMenu = (btnId, menuId) => {
      const btn = document.getElementById(btnId);
      const menu = document.getElementById(menuId);
      if (!btn || !menu) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = menu.classList.contains('open');
        closeAll();
        if (!wasOpen) {
          if (menuId === 'menu-solid') {
            const selSolids = this.app.model.getSelectedSolids();
            const hasGrp = selSolids.some((s) => !!s.groupId);
            const expBtn = menu.querySelector('[data-act="group-explode"]');
            if (expBtn) expBtn.disabled = !hasGrp;
          }
          menu.classList.add('open');
        }
      });
    };

    toggleMenu('btn-solid-menu', 'menu-solid');
    toggleMenu('btn-file-menu', 'menu-file');
    document.addEventListener('click', closeAll);

    if (this.btnExitGroup) {
      this.btnExitGroup.addEventListener('click', () => {
        if (this.app.model.activeSolidId) {
          this.app.model.exitSolidDetail();
          this.app.setStatus('Đã thoát chế độ xem chi tiết bên trong tấm.');
        } else {
          this.app.model.exitGroup();
          this.app.setStatus('Đã thoát chế độ sửa Group.');
        }
      });
    }

    if (this.fileOpenInput) {
      this.fileOpenInput.addEventListener('change', async () => {
        const file = this.fileOpenInput.files && this.fileOpenInput.files[0];
        this.fileOpenInput.value = '';
        if (!file) return;
        await this.app.io.importProjectJSONFile(file);
      });
    }

    document.querySelectorAll('.dd-item[data-act]').forEach((item) => {
      item.addEventListener('click', () => {
        closeAll();
        const act = item.dataset.act;
        if (act === 'label-auto') this.app.ops.autoLabelAll(false);
        else if (act === 'label-toggle') {
          const next = !this.app.viewport.showLabels;
          this.app.viewport.setShowLabels(next);
          this.app.setStatus(next ? 'Đã hiện toàn bộ Tem nhãn 3D.' : 'Đã ẩn tạm Tem nhãn 3D.');
        } else if (act === 'label-clear') this.app.ops.clearAllLabels();
        else if (act === 'bool-subtract') this.app.ops.booleanOp('subtract');
        else if (act === 'bool-union') this.app.ops.booleanOp('union');
        else if (act === 'bool-intersect') this.app.ops.booleanOp('intersect');
        else if (act === 'group-make') this.app.ops.groupSelection();
        else if (act === 'group-explode') this.app.ops.explodeSelection();
        else if (act === 'file-empty') {
          this.app.model.clearAll();
          this.app.commands.clear();
          if (this.app.nesting3d) this.app.nesting3d.setResult(null);
          if (window.miniDrawDesktop?.setCurrentFile) window.miniDrawDesktop.setCurrentFile(null);
          if (window.miniDrawDesktop?.setDirty) window.miniDrawDesktop.setDirty(false);
          this.app.viewport.target.set(0, 0, 0);
          this.app.viewport.distance = 2000;
          this.app.viewport.setViewPreset('iso');
          this.app.tools.activate('rect');
          this.app.setStatus('Đã tạo file mới — Vẽ bằng Rect (R), Line (L) hoặc Offset (F), rồi Push/Pull (P)!');
        } else if (act === 'file-restore') {
          const ok = this.app.io.loadFromLocalStorage();
          if (ok) {
            this.app.commands.clear();
            this.app.viewport.zoomExtents();
            this.app.setStatus(`✔ Đã khôi phục bản Auto-Save (${this.app.model.solids.size} đối tượng).`);
          } else {
            this.app.setStatus('Chưa có bản Auto-Save nào được lưu trong trình duyệt.');
          }
        } else if (act === 'file-save') {
          if (typeof this.app.desktopSave === 'function') {
            this.app.desktopSave(false);
          } else {
            this.app.io.exportProjectJSON();
          }
        } else if (act === 'file-save-as') {
          if (typeof this.app.desktopSave === 'function') {
            this.app.desktopSave(true);
          } else {
            this.app.io.exportProjectJSON();
          }
        } else if (act === 'file-open') {
          if (typeof this.app.desktopOpen === 'function') {
            this.app.desktopOpen();
          } else if (this.fileOpenInput) {
            this.fileOpenInput.click();
          }
        }
      });
    });
  }

  _bindTrayTabs() {
    document.querySelectorAll('.tray-tab[data-tray-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchTrayTab(btn.dataset.trayTab);
      });
    });
  }

  switchTrayTab(tabKey) {
    if (!TRAY_TITLES[tabKey]) return;
    this.activeTrayTab = tabKey;

    document.querySelectorAll('.tray-tab[data-tray-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.trayTab === tabKey);
    });
    document.querySelectorAll('.tray-pane[data-tray-pane]').forEach((p) => {
      p.classList.toggle('active', p.dataset.trayPane === tabKey);
    });
    if (tabKey === 'materials' && this.activeMatCategory === 'in_model') {
      this.renderMaterials();
    }
    this._updateTrayHeader();
  }

  _updateTrayHeader() {
    if (this.trayTitleEl) this.trayTitleEl.textContent = TRAY_TITLES[this.activeTrayTab] || '';
    if (!this.trayBadgeEl) return;

    if (this.activeTrayTab === 'outliner') {
      this.trayBadgeEl.textContent = String(this.app.model.solids.size);
    } else if (this.activeTrayTab === 'entity') {
      this.trayBadgeEl.textContent = String(this.app.model.selection.size + this.app.model.selectedGuides.size);
    } else if (this.activeTrayTab === 'tags') {
      this.trayBadgeEl.textContent = String(this.app.model.tags.size);
    } else if (this.activeTrayTab === 'materials') {
      this.trayBadgeEl.textContent = String(this._getCurrentCategoryItems().length);
    }
  }

  _bindMaterialsPanel() {
    document.querySelectorAll('.mat-subtab[data-mat-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.matSub;
        document.querySelectorAll('.mat-subtab').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('mat-pane-select')?.classList.toggle('active', sub === 'select');
        document.getElementById('mat-pane-edit')?.classList.toggle('active', sub === 'edit');
        if (sub === 'edit') this._syncEditInputsFromActive();
      });
    });

    if (this.matCatSelectEl) {
      this.matCatSelectEl.addEventListener('change', () => {
        this.activeMatCategory = this.matCatSelectEl.value;
        this.btnMatInModel?.classList.toggle('active', this.activeMatCategory === 'in_model');
        this.renderMaterials();
        this._updateTrayHeader();
      });
    }

    if (this.btnMatInModel) {
      this.btnMatInModel.addEventListener('click', () => {
        this.activeMatCategory = 'in_model';
        if (this.matCatSelectEl) this.matCatSelectEl.value = 'in_model';
        this.btnMatInModel.classList.add('active');
        this.renderMaterials();
        this._updateTrayHeader();
      });
    }

    if (this.btnMatDefault) {
      this.btnMatDefault.addEventListener('click', () => {
        this.app.setActiveMaterial({ ...MATERIALS.default });
        this.app.tools.activate('paint');
      });
    }

    if (this.btnMatEyedropper) {
      this.btnMatEyedropper.addEventListener('click', () => {
        this.app.tools.activate('paint');
        const paintTool = this.app.tools.tools.get('paint');
        if (paintTool) paintTool.setEyedropper(!paintTool.eyedropperMode);
      });
    }

    if (this.btnMatApplySel) {
      this.btnMatApplySel.addEventListener('click', () => this._applyActiveMaterialToSelection());
    }

    const updateCustomFromEdit = () => {
      const hex = cssToHex(this.matEditColor.value);
      const css = hexToCss(hex).toUpperCase();
      if (this.matEditHex) this.matEditHex.value = css;
      const opacity = Number(this.matEditOpacity.value) / 100;
      if (this.matEditOpLbl) this.matEditOpLbl.textContent = `${Math.round(opacity * 100)}%`;
      const name = (this.matEditName.value || '').trim() || `Custom_${css}`;
      this.app.setActiveMaterial({
        id: `custom_${css.replace('#', '')}_${Math.round(opacity * 100)}`,
        name,
        hex,
        opacity,
      });
    };

    if (this.matEditColor) this.matEditColor.addEventListener('input', updateCustomFromEdit);
    if (this.matEditOpacity) this.matEditOpacity.addEventListener('input', updateCustomFromEdit);
    if (this.matEditName) this.matEditName.addEventListener('input', updateCustomFromEdit);
    if (this.matEditHex) {
      this.matEditHex.addEventListener('change', () => {
        const val = this.matEditHex.value.trim();
        if (/^#?[0-9a-fA-F]{6}$/.test(val)) {
          const norm = val.startsWith('#') ? val : `#${val}`;
          this.matEditColor.value = norm;
          updateCustomFromEdit();
        }
      });
    }

    if (this.btnMatEditApply) {
      this.btnMatEditApply.addEventListener('click', () => {
        updateCustomFromEdit();
        this._applyActiveMaterialToSelection();
      });
    }
  }

  _syncEditInputsFromActive() {
    const mat = this.app.activeMaterial;
    if (!mat) return;
    const css = hexToCss(mat.hex);
    if (this.matEditColor) this.matEditColor.value = css;
    if (this.matEditHex) this.matEditHex.value = css.toUpperCase();
    const opPct = Math.round((mat.opacity != null ? mat.opacity : 1) * 100);
    if (this.matEditOpacity) this.matEditOpacity.value = String(opPct);
    if (this.matEditOpLbl) this.matEditOpLbl.textContent = `${opPct}%`;
    if (this.matEditName) this.matEditName.value = mat.name || 'Custom';
  }

  syncEyedropperUi(active) {
    if (this.btnMatEyedropper) this.btnMatEyedropper.classList.toggle('active', !!active);
  }

  syncActiveMaterialUi() {
    const mat = this.app.activeMaterial;
    if (!mat) return;
    if (this.matNameEl) this.matNameEl.textContent = mat.name || 'Default';
    if (this.matSwatchEl) {
      const isDef = mat.id === 'default';
      this.matSwatchEl.classList.toggle('is-default', isDef);
      if (isDef) {
        this.matSwatchEl.style.background = '';
        this.matSwatchEl.style.opacity = '1';
      } else {
        this.matSwatchEl.style.background = hexToCss(mat.hex);
        this.matSwatchEl.style.opacity = String(mat.opacity != null ? mat.opacity : 1);
      }
    }
    if (this.materialGridEl) {
      this.materialGridEl.querySelectorAll('[data-mat-id]').forEach((el) => {
        el.classList.toggle('active', el.dataset.matId === mat.id);
      });
    }
  }

  _applyActiveMaterialToSelection() {
    const selected = this.app.model.getSelectedSolids();
    if (selected.length === 0) {
      this.app.setStatus('Chưa chọn khối nào — hãy bấm phím B rồi click trực tiếp vào khối trên 3D để tô màu!');
      return;
    }
    const newMat = { ...this.app.activeMaterial };
    const prevStates = selected.map((s) => ({
      materialKey: s.materialKey,
      customMaterial: s.customMaterial ? { ...s.customMaterial } : null,
    }));
    const model = this.app.model;
    this.app.commands.execute({
      label: `Đổ màu ${newMat.name} (${selected.length} khối)`,
      execute() {
        selected.forEach((s) => s.setMaterial(newMat));
        model.notifyGeometryChanged(selected.map((s) => s.id));
      },
      undo() {
        selected.forEach((s, i) => {
          s.materialKey = prevStates[i].materialKey;
          s.customMaterial = prevStates[i].customMaterial ? { ...prevStates[i].customMaterial } : null;
        });
        model.notifyGeometryChanged(selected.map((s) => s.id));
      },
    });
    this.app.setStatus(`✔ Đã đổ màu "${newMat.name}" cho ${selected.length} khối (Ctrl+Z hoàn tác).`);
  }

  _getCurrentCategoryItems() {
    if (this.activeMatCategory === 'in_model') {
      const seen = new Map();
      for (const s of this.app.model.solids.values()) {
        const m = s.getMaterialInfo();
        const key = `${m.hex}_${Math.round((m.opacity ?? 1) * 100)}_${m.name}`;
        if (!seen.has(key)) seen.set(key, m);
      }
      return Array.from(seen.values());
    }
    return MATERIAL_CATEGORIES[this.activeMatCategory]?.items || [];
  }

  renderMaterials() {
    if (!this.materialGridEl) return;
    const items = this._getCurrentCategoryItems();
    const isDenseColors = this.activeMatCategory === 'colors';

    this.materialGridEl.className = `material-grid ${isDenseColors ? 'colors-grid' : 'named-grid'}`;

    if (items.length === 0) {
      this.materialGridEl.innerHTML = '<div class="empty-msg" style="grid-column:1/-1;padding:6px;">Chưa có vật liệu nào trong mô hình.</div>';
      return;
    }

    const activeId = this.app.activeMaterial?.id;

    if (isDenseColors) {
      this.materialGridEl.innerHTML = items.map((m) => {
        const css = hexToCss(m.hex);
        return `<button class="color-tile ${m.id === activeId ? 'active' : ''}" data-mat-id="${m.id}" style="background:${css};" title="${m.name}"></button>`;
      }).join('');
    } else {
      this.materialGridEl.innerHTML = items.map((m) => {
        const css = hexToCss(m.hex);
        const op = m.opacity != null ? m.opacity : 1;
        return `
          <button class="mat-card ${m.id === activeId ? 'active' : ''}" data-mat-id="${m.id}" title="${m.name}">
            <div class="mat-preview"><div class="mat-preview-fill" style="background:${css};opacity:${op};"></div></div>
            <span class="mat-name">${m.name}</span>
          </button>
        `;
      }).join('');
    }

    this.materialGridEl.querySelectorAll('[data-mat-id]').forEach((el, idx) => {
      el.addEventListener('click', () => {
        const mat = items[idx];
        if (!mat) return;
        this.app.setActiveMaterial(mat);
        this.app.tools.activate('paint');
        this.app.setStatus(`[Đổ màu - B | ${mat.name}] Click trực tiếp lên bất kỳ khối 3D nào để tô màu.`);
      });
    });
  }

  _bindButtons() {
    this.btnUndo.addEventListener('click', () => {
      const cmd = this.app.commands.undo();
      if (cmd) this.app.setStatus(`Hoàn tác: ${cmd.label}`);
    });
    this.btnRedo.addEventListener('click', () => {
      const cmd = this.app.commands.redo();
      if (cmd) this.app.setStatus(`Làm lại: ${cmd.label}`);
    });

    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.viewport.setViewPreset(btn.dataset.cam));
    });

    this.btnZoomExtents.addEventListener('click', () => this.app.viewport.zoomExtents());

    this.btnPersp.addEventListener('click', () => {
      this.app.viewport.setProjection('perspective');
      this.btnPersp.classList.add('active');
      this.btnOrtho.classList.remove('active');
    });
    this.btnOrtho.addEventListener('click', () => {
      this.app.viewport.setProjection('ortho');
      this.btnOrtho.classList.add('active');
      this.btnPersp.classList.remove('active');
    });

    this.btnXray.addEventListener('click', () => {
      const next = !this.app.viewport.xray;
      this.app.viewport.setXRay(next);
      this.btnXray.classList.toggle('active', next);
    });

    // Tổ hợp phím Alt + X để bật/tắt nhanh chế độ X-Ray
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        const next = !this.app.viewport.xray;
        this.app.viewport.setXRay(next);
        if (this.btnXray) this.btnXray.classList.toggle('active', next);
        this.app.setStatus(next ? 'Đã BẬT chế độ X-Ray (Alt+X).' : 'Đã TẮT chế độ X-Ray (Alt+X).');
      }
    });
    if (this.btnGrid) {
      this.btnGrid.addEventListener('click', () => {
        const next = !this.app.viewport.showGrid;
        this.app.viewport.setShowGrid(next);
        this.btnGrid.classList.toggle('active', next);
      });
    }
    if (this.btnAxes) {
      this.btnAxes.addEventListener('click', () => {
        const next = !this.app.viewport.showAxes;
        this.app.viewport.setShowAxes(next);
        this.btnAxes.classList.toggle('active', next);
      });
    }

    if (this.btnClearGuides) {
      this.btnClearGuides.addEventListener('click', () => {
        if (this.app.model.guides.size === 0) {
          this.app.setStatus('Hiện không có đường gióng nào cần xóa.');
          return;
        }
        const snapshot = Array.from(this.app.model.guides.values()).map((g) => g.clone());
        const model = this.app.model;
        this.app.commands.execute({
          label: `Xóa toàn bộ ${snapshot.length} đường gióng`,
          execute() { model.clearGuides(); },
          undo() { snapshot.forEach((g) => model.addGuide(g.clone())); },
        });
        this.app.setStatus(`Đã xóa toàn bộ ${snapshot.length} đường gióng (Ctrl+Z để hoàn tác).`);
      });
    }

    document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.tools.activate(btn.dataset.tool));
    });
  }

  _bindSubscriptions() {
    this.app.commands.onChange((st) => {
      this.btnUndo.disabled = !st.canUndo;
      this.btnRedo.disabled = !st.canRedo;
      this.btnUndo.title = st.canUndo ? `Hoàn tác: ${st.undoLabel} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z)';
      this.btnRedo.title = st.canRedo ? `Làm lại: ${st.redoLabel} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)';
    });

    this.app.tools.onChange((tool) => {
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tool === tool.id);
      });
    });

    this.app.model.on('change', () => {
      this.renderOutliner();
      this.renderTags();
      this.renderEntityInfo();
      this._syncGroupBanner();
      if (this.activeMatCategory === 'in_model') this.renderMaterials();
      this._updateTrayHeader();
    });

    this.app.model.on('selection', () => {
      this.renderOutliner();
      this.renderEntityInfo();
      this._updateTrayHeader();
    });
  }

  _syncGroupBanner() {
    if (!this.groupBannerEl) return;
    const sid = this.app.model.activeSolidId;
    if (sid && this.app.model.solids.has(sid)) {
      const s = this.app.model.solids.get(sid);
      this.groupBannerEl.style.display = 'flex';
      if (this.groupBannerLblEl) this.groupBannerLblEl.textContent = `🔍 Chi tiết trong tấm: ${s.name}`;
      return;
    }
    const gid = this.app.model.activeGroupId;
    if (gid && this.app.model.groups.has(gid)) {
      const grp = this.app.model.groups.get(gid);
      this.groupBannerEl.style.display = 'flex';
      if (this.groupBannerLblEl) this.groupBannerLblEl.textContent = `▣ Đang sửa trong ${grp.name}`;
    } else {
      this.groupBannerEl.style.display = 'none';
    }
  }

  refreshAll() {
    this.renderOutliner();
    this.renderTags();
    this.renderEntityInfo();
    this._syncGroupBanner();
    this._updateTrayHeader();
  }

  renderEntityInfo() {
    // 0a. Nếu đang chọn 1 cạnh thẳng (Edge) hoặc đường cong liền mạch (Curve) bên trong tấm sau khi nháy đúp tấm:
    const selEdge = this.app.model.selectedEdge;
    if (selEdge && selEdge.solidId && selEdge.solidId === this.app.model.activeSolidId) {
      const solid = this.app.model.solids.get(selEdge.solidId);
      const lenVal = Number(selEdge.lengthMm || 0);
      const lenText = Number.isInteger(lenVal) ? `${lenVal} mm` : `~ ${lenVal.toFixed(1)} mm`;
      const isCurve = Boolean(selEdge.isCurve && selEdge.segments > 1);
      this.selBadgeEl.textContent = '1';
      this.entityInfoEl.innerHTML = `
        <div style="font-size:11.5px;font-weight:700;color:var(--text);padding-bottom:6px;margin-bottom:6px;border-bottom:1px solid var(--border);">
          ${isCurve ? `Curve (Đường cong trong "${solid ? solid.name : ''}")` : `Edge (Cạnh trong "${solid ? solid.name : ''}")`}
        </div>
        <div class="info-row"><span class="lbl">Tag</span><span class="val">${solid ? solid.tag : 'Untagged'}</span></div>
        ${isCurve ? `<div class="info-row"><span class="lbl">Segments</span><span class="val">${selEdge.segments}</span></div>` : ''}
        <div class="info-row"><span class="lbl">Length</span><span class="val" style="color:var(--primary);font-weight:700;">${lenText}</span></div>
        <div style="font-size:11px;color:var(--muted);margin-top:8px;">Click ra ngoài hoặc nhấn <b>Space / Esc</b> để thoát.</div>
      `;
      return;
    }

    // 0. Nếu đang chọn 1 chi tiết CNC con bên trong tấm (sau khi nháy đúp tấm):
    //    Hiển thị chuẩn Entity Info gọn sạch như SketchUp (chỉ gồm Tag & Instance — bỏ Type/Shadow thừa!)
    const subData = this.app.model.getSubFeatureData();
    if (subData) {
      const { solid, item, kind, listKey, index } = subData;
      const curTag = String(
        item.tag || item.layer || (kind === 'mortise' ? 'ABF_CHAN_CHO' : (item.type === 'khudao' ? 'ABF_KhuDao' : (item.type === 'cam' ? 'ABF_CAM_D16' : 'ABF_CHOT_D5')))
      );
      const defaultInst = kind === 'groove'
        ? (item.instance || item.name || curTag)
        : (kind === 'mortise'
          ? 'ABF_CHAN_CHO'
          : (item.type === 'khudao' ? 'ABF_KD' : (item.type === 'cam' ? 'ABF_CAM' : 'ABF_CHOT')));
      const curInst = String(item.instance || defaultInst);

      const sameCount = (solid.attributes[listKey] || []).filter((x) => {
        const t = x?.tag || x?.layer || '';
        return t === curTag || (kind === 'mortise' && curTag === 'ABF_CHAN_CHO');
      }).length || 1;

      const allTagOptions = Array.from(this.app.model.tags.keys())
        .map((t) => `<option value="${t.replace(/"/g, '&quot;')}"></option>`)
        .join('');

      this.selBadgeEl.textContent = '1';
      this.entityInfoEl.innerHTML = `
        <div style="font-size:11.5px;font-weight:700;color:var(--text);padding-bottom:6px;margin-bottom:6px;border-bottom:1px solid var(--border);">
          Group (${sameCount} in "${solid.name}")
        </div>
        <div class="info-row">
          <span class="lbl">Tag</span>
          <input id="sub-tag-inp" list="sub-tag-datalist" class="info-input" type="text" value="${curTag.replace(/"/g, '&quot;')}" />
          <datalist id="sub-tag-datalist">${allTagOptions}</datalist>
        </div>
        <div class="info-row">
          <span class="lbl">Instance</span>
          <input id="sub-inst-inp" class="info-input" type="text" value="${curInst.replace(/"/g, '&quot;')}" />
        </div>
        <div style="display:flex;gap:4px;margin-top:8px;">
          <button id="btn-sub-del" class="tbtn" style="flex:1;height:26px;color:#ef4444;" title="Xóa chi tiết CNC này (Delete)">🗑 Xóa chi tiết</button>
          <button id="btn-sub-back" class="tbtn" style="height:26px;padding:0 8px;" title="Quay ra tấm cha (Esc)">↩ Tấm cha</button>
        </div>
      `;

      const tagInp = document.getElementById('sub-tag-inp');
      if (tagInp) {
        tagInp.addEventListener('change', () => {
          const nextTag = tagInp.value.trim();
          if (!nextTag || nextTag === curTag) return;
          item.tag = nextTag;
          item.layer = nextTag;
          this.app.model.ensureTag(nextTag);
          this.app.model.emit('change', { reason: 'sub_feature_tag' });
          this.app.setStatus(`✔ Đã đổi Tag chi tiết thành "${nextTag}".`);
        });
      }
      const instInp = document.getElementById('sub-inst-inp');
      if (instInp) {
        instInp.addEventListener('change', () => {
          const nextInst = instInp.value.trim();
          item.instance = nextInst;
          if (kind === 'groove') item.name = nextInst;
          this.app.model.emit('change', { reason: 'sub_feature_instance' });
          this.app.setStatus(`✔ Đã đổi Instance thành "${nextInst}".`);
        });
      }
      document.getElementById('btn-sub-del')?.addEventListener('click', () => {
        const cloned = JSON.parse(JSON.stringify(item));
        const model = this.app.model;
        this.app.commands.execute({
          label: `Xóa chi tiết ${curTag}`,
          execute() {
            solid.attributes[listKey].splice(index, 1);
            model.selectedSubFeature = null;
            model.emit('change', { reason: 'delete_sub_feature' });
            model.emit('selection', model.getSelectedIds());
          },
          undo() {
            solid.attributes[listKey].splice(index, 0, JSON.parse(JSON.stringify(cloned)));
            model.selectedSubFeature = { solidId: solid.id, kind, index };
            model.emit('change', { reason: 'undo_delete_sub_feature' });
            model.emit('selection', model.getSelectedIds());
          },
        });
      });
      document.getElementById('btn-sub-back')?.addEventListener('click', () => {
        this.app.model.exitSolidDetail();
      });
      return;
    }

    const selected = this.app.model.getSelectedSolids();
    const selGuides = this.app.model.getSelectedGuides();
    const totalSel = selected.length + selGuides.length;
    this.selBadgeEl.textContent = String(totalSel);

    if (totalSel === 0) {
      this.entityInfoEl.innerHTML = '<div class="empty-msg">Chưa chọn đối tượng nào. Click 1 khối hoặc đường gióng để xem chi tiết.</div>';
      return;
    }

    if (selected.length === 0 && selGuides.length > 0) {
      const g = selGuides[0];
      this.entityInfoEl.innerHTML = `
        <div class="info-row"><span class="lbl">Loại</span><span class="val">${g.type === 'infinite_line' ? 'Đường gióng song song' : 'Điểm gióng'}</span></div>
        <div class="info-row"><span class="lbl">Khoảng cách gốc</span><span class="val">${g.label || '—'}</span></div>
      `;
      return;
    }

    if (selected.length === 1 && selGuides.length === 0) {
      const s = selected[0];
      const [dx, dy, dz] = s.getLocalSize();
      const mat = s.getMaterialInfo();
      const is2D = s.isFace2D();
      const vol = s.getVolumeCm3();
      const statusHtml = is2D
        ? '<span class="val" style="color:#f59e0b;">▭ Mặt 2D</span>'
        : (s.geomType === 'mesh'
          ? '<span class="val" style="color:#22c55e;">✔ Manifold Solid</span>'
          : '<span class="val" style="color:#22c55e;">✔ Solid Group</span>');
      const hasLbl = !!(s.label && s.label.enabled);
      const attrs = s.attributes || {};
      const bands = Array.isArray(attrs.cncEdgeBands) ? attrs.cncEdgeBands : [];
      const holes = Array.isArray(attrs.cncHoles) ? attrs.cncHoles : [];
      const mortises = Array.isArray(attrs.cncMortises) ? attrs.cncMortises : [];
      const khauSlots = Array.isArray(attrs.cncKhauSlots) ? attrs.cncKhauSlots : [];
      const grainRot = Number(attrs.grainRotation || 0);

      let band10 = 0, band05 = 0, blockCnt = 0, bandMeters = 0;
      for (const b of bands) {
        if (!b) continue;
        if (b.thkMm < 0) blockCnt++;
        else {
          if (b.thkMm <= 0.6) band05++;
          else band10++;
          bandMeters += (Number(b.lenMm) || 0) / 1000;
        }
      }
      const camCnt = holes.filter((h) => h.type === 'cam').length;
      const chotCnt = holes.filter((h) => h.type === 'chot').length;
      const edgeSummary = (band10 + band05 + blockCnt) === 0
        ? 'Chưa dán'
        : [
            band10 ? `${band10}c 1.0` : '',
            band05 ? `${band05}c 0.5` : '',
            bandMeters > 0 ? `(${bandMeters.toFixed(2)}m)` : '',
            blockCnt ? `${blockCnt} chặn Đỏ` : '',
          ].filter(Boolean).join(' • ');
      const cncJoinSummary = [
        camCnt ? `${camCnt} Cam` : '',
        chotCnt ? `${chotCnt} Chốt` : '',
        mortises.length ? `${mortises.length} Chân chó` : '',
        khauSlots.length ? `${khauSlots.length} Khấu` : '',
      ].filter(Boolean).join(' • ') || 'Không có';

      this.entityInfoEl.innerHTML = `
        <div class="info-row">
          <span class="lbl">ID tem</span>
          <input id="ent-id-inp" class="info-input" type="number" min="1" style="width:76px;" value="${s.panelId != null ? s.panelId : ''}" />
        </div>
        <div class="info-row">
          <span class="lbl">Tên đối tượng</span>
          <input id="ent-name-inp" class="info-input" type="text" value="${s.name.replace(/"/g, '&quot;')}" />
        </div>
        <div class="info-row"><span class="lbl">Nhóm (Group)</span><span class="val">${s.groupName || '—'}</span></div>
        ${s.componentId ? `<div class="info-row"><span class="lbl">Component</span><span class="val" style="color:var(--primary);">◆ ${s.componentId}</span></div>` : ''}
        <div class="info-row"><span class="lbl">Tag / Layer</span><span class="val">${s.tag}</span></div>
        <div class="info-row"><span class="lbl">Kích thước</span><span class="val">${fmtMm(dx)} × ${fmtMm(dy)} × ${fmtMm(dz)} mm</span></div>
        ${!is2D ? `<div class="info-row"><span class="lbl">Thể tích</span><span class="val">${fmtMm(vol, 1)} cm³</span></div>` : ''}
        <div class="info-row"><span class="lbl">Vật liệu</span><span class="val">${mat.name}</span></div>
        <div class="info-row"><span class="lbl">Trạng thái</span>${statusHtml}</div>
        ${!is2D ? `
        <div style="display:flex;gap:4px;margin-top:5px;">
          <button id="btn-ent-label" class="tbtn primary" style="flex:1;height:28px;">${hasLbl ? '🏷 Cập nhật tem' : '🏷 Gắn tem 3D'}</button>
          <button id="btn-ent-zoom" class="tbtn" style="height:28px;padding:0 8px;" title="Phóng to vào tấm đang chọn">⌖ Soi</button>
        </div>` : ''}
      `;

      const idInp = document.getElementById('ent-id-inp');
      if (idInp) {
        idInp.addEventListener('change', () => {
          const val = parseInt(idInp.value, 10);
          if (!Number.isFinite(val) || val < 1 || val === s.panelId) return;
          const prev = s.panelId;
          const model = this.app.model;
          this.app.commands.execute({
            label: `Đổi ID tem #${prev} → #${val}`,
            execute() { s.panelId = val; model.notifyGeometryChanged([s.id]); },
            undo() { s.panelId = prev; model.notifyGeometryChanged([s.id]); },
          });
        });
      }

      const nameInp = document.getElementById('ent-name-inp');
      if (nameInp) {
        nameInp.addEventListener('change', () => {
          const nextName = nameInp.value.trim();
          if (!nextName || nextName === s.name) return;
          const prevName = s.name;
          const model = this.app.model;
          this.app.commands.execute({
            label: `Đổi tên ${prevName} → ${nextName}`,
            execute() { s.name = nextName; model.notifyGeometryChanged([s.id]); },
            undo() { s.name = prevName; model.notifyGeometryChanged([s.id]); },
          });
        });
      }

      const lblBtn = document.getElementById('btn-ent-label');
      if (lblBtn) {
        lblBtn.addEventListener('click', () => {
          const prev = s.label ? JSON.parse(JSON.stringify(s.label)) : null;
          const next = s.computeLabelPlacement();
          if (!next) return;
          const model = this.app.model;
          this.app.commands.execute({
            label: `Gắn tem #${s.panelId} (${s.name})`,
            execute() { s.label = JSON.parse(JSON.stringify(next)); model.notifyGeometryChanged([s.id]); },
            undo() { s.label = prev ? JSON.parse(JSON.stringify(prev)) : null; model.notifyGeometryChanged([s.id]); },
          });
          this.app.setStatus(`✔ Đã gắn tem 3D cho [${s.panelId}.${s.name}].`);
        });
      }

      const rotBtn = document.getElementById('btn-ent-rot');
      if (rotBtn) {
        rotBtn.addEventListener('click', () => {
          const cur = Number(s.attributes?.grainRotation || 0);
          s.attributes.grainRotation = cur === 90 ? 0 : 90;
          if (!s.label) s.label = s.computeLabelPlacement();
          this.app.viewport.setShowLabels(true);
          this.app.model.emit('change');
          this.app.setStatus(`✔ Đã xoay tem & chiều vân [${s.name}] = ${s.attributes.grainRotation}°.`);
        });
      }

      const zoomBtn = document.getElementById('btn-ent-zoom');
      if (zoomBtn) {
        zoomBtn.addEventListener('click', () => {
          this.app.viewport.zoomToSolids([s]);
        });
      }
      return;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of selected) {
      minX = Math.min(minX, s.bounds.min[0]);
      minY = Math.min(minY, s.bounds.min[1]);
      minZ = Math.min(minZ, s.bounds.min[2]);
      maxX = Math.max(maxX, s.bounds.max[0]);
      maxY = Math.max(maxY, s.bounds.max[1]);
      maxZ = Math.max(maxZ, s.bounds.max[2]);
    }
    this.entityInfoEl.innerHTML = `
      <div class="info-row"><span class="lbl">Đang chọn</span><span class="val">${selected.length} khối</span></div>
      <div class="info-row"><span class="lbl">Bao ngoài (W×D×H)</span><span class="val">${fmtMm(maxX - minX)} × ${fmtMm(maxY - minY)} × ${fmtMm(maxZ - minZ)} mm</span></div>
    `;
  }

  /**
   * Outliner dạng cây theo Group (kiểu SketchUp) + Tìm kiếm nhanh theo ID hoặc Tên!
   */
  renderOutliner() {
    const allSolids = Array.from(this.app.model.solids.values());
    this.solidCountEl.textContent = String(allSolids.length);

    const q = this.outlinerQuery.toLowerCase();
    const filtered = q
      ? allSolids.filter((s) => {
          const idStr = s.panelId != null ? String(s.panelId) : '';
          const combined = `${idStr}.${s.name}`.toLowerCase();
          const gName = (s.groupName || '').toLowerCase();
          return idStr === q || idStr.includes(q) || s.name.toLowerCase().includes(q) || combined.includes(q) || gName.includes(q);
        })
      : allSolids;

    if (filtered.length === 0) {
      this.outlinerEl.innerHTML = `<div class="empty-msg" style="padding:8px;">${q ? `Không tìm thấy "${this.outlinerQuery}".` : 'Cảnh đang trống.'}</div>`;
      return;
    }

    const renderSolidRow = (s, indented = false) => {
      const [dx, dy, dz] = s.getLocalSize();
      const isSel = this.app.model.selection.has(s.id);
      const isVis = this.app.model.isSolidVisible(s);
      const mat = s.getMaterialInfo();
      const hex = hexToCss(mat.hex);
      const prefix = s.componentId ? '◆ ' : '';
      const idPart = s.panelId != null ? `<span class="o-id">${s.panelId}.</span>` : '';
      const hasLbl = s.label && s.label.enabled;
      const tip = `${s.panelId != null ? s.panelId + '.' : ''}${s.name} • ${fmtMm(dx)}×${fmtMm(dy)}×${fmtMm(dz)} mm • ${s.tag}${s.groupName ? ' • ' + s.groupName : ''} (Double-click để phóng to)`;
      return `
        <div class="outliner-row ${indented ? 'is-child' : ''} ${isSel ? 'selected' : ''} ${isVis ? '' : 'hidden-item'}" data-id="${s.id}" title="${tip}">
          <span class="swatch" style="background:${hex};"></span>
          <div class="o-title">${prefix}${idPart}${s.name}</div>
          ${hasLbl ? '<span class="o-tag-dot" title="Đã gắn tem 3D">🏷</span>' : ''}
          <button class="eye-btn" data-eye="${s.id}" title="${s.visible ? 'Ẩn tấm (H)' : 'Hiện tấm'}">${s.visible ? '👁' : '🙈'}</button>
        </div>
      `;
    };

    const grouped = new Map();
    const ungrouped = [];
    for (const s of filtered) {
      if (s.groupId) {
        if (!grouped.has(s.groupId)) {
          grouped.set(s.groupId, {
            id: s.groupId,
            name: s.groupName || (this.app.model.groups.get(s.groupId)?.name) || s.groupId,
            items: [],
          });
        }
        grouped.get(s.groupId).items.push(s);
      } else {
        ungrouped.push(s);
      }
    }

    let html = '';
    for (const grp of grouped.values()) {
      const collapsed = !q && this._collapsedGroups.has(grp.id);
      const allVis = grp.items.some((s) => s.visible);
      const allSel = grp.items.length > 0 && grp.items.every((s) => this.app.model.selection.has(s.id));
      const isActive = this.app.model.activeGroupId === grp.id;
      html += `
        <div class="outliner-group-row ${allSel ? 'selected' : ''} ${isActive ? 'active-group' : ''} ${allVis ? '' : 'hidden-item'}" data-gid="${grp.id}" title="Click: Chọn cả nhóm • Double-click: Vào sửa Group">
          <button class="grp-caret" data-toggle-gid="${grp.id}">${collapsed ? '▸' : '▾'}</button>
          <span class="grp-icon">▣</span>
          <div class="o-title">${grp.name} <span class="grp-cnt">(${grp.items.length})</span></div>
          <button class="eye-btn" data-eye-gid="${grp.id}" title="${allVis ? 'Ẩn cả nhóm' : 'Hiện cả nhóm'}">${allVis ? '👁' : '🙈'}</button>
        </div>
      `;
      if (!collapsed) {
        html += grp.items.map((s) => renderSolidRow(s, true)).join('');
      }
    }
    html += ungrouped.map((s) => renderSolidRow(s, false)).join('');
    this.outlinerEl.innerHTML = html;

    this.outlinerEl.querySelectorAll('.outliner-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.eye-btn')) return;
        const id = row.dataset.id;
        if (e.shiftKey || e.ctrlKey) this.app.model.toggleSelection(id);
        else this.app.model.setSelection([id], []);
      });
      row.addEventListener('dblclick', (e) => {
        if (e.target.closest('.eye-btn')) return;
        const id = row.dataset.id;
        this.app.viewport.setHighlightSolids([id], true);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openOutlinerSolidMenu(e.clientX, e.clientY, row.dataset.id);
      });
    });

    this.outlinerEl.querySelectorAll('.outliner-group-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.eye-btn') || e.target.closest('.grp-caret')) return;
        const gid = row.dataset.gid;
        const ids = this.app.model.getGroupMemberIds(gid);
        if (e.shiftKey || e.ctrlKey) {
          const cur = new Set(this.app.model.getSelectedIds());
          const allIn = ids.every((id) => cur.has(id));
          ids.forEach((id) => (allIn ? cur.delete(id) : cur.add(id)));
          this.app.model.setSelection(Array.from(cur), []);
        } else {
          this.app.model.setSelection(ids, []);
        }
      });
      row.addEventListener('dblclick', (e) => {
        if (e.target.closest('.eye-btn') || e.target.closest('.grp-caret')) return;
        this.app.model.enterGroup(row.dataset.gid);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openOutlinerGroupMenu(e.clientX, e.clientY, row.dataset.gid);
      });
    });

    this.outlinerEl.querySelectorAll('.grp-caret').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gid = btn.dataset.toggleGid;
        if (this._collapsedGroups.has(gid)) this._collapsedGroups.delete(gid);
        else this._collapsedGroups.add(gid);
        this.renderOutliner();
      });
    });

    this.outlinerEl.querySelectorAll('[data-eye]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.eye;
        const s = this.app.model.solids.get(id);
        if (s) this.app.model.setSolidVisible(id, !s.visible);
      });
    });

    this.outlinerEl.querySelectorAll('[data-eye-gid]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const ids = this.app.model.getGroupMemberIds(btn.dataset.eyeGid);
        const anyVis = ids.some((id) => this.app.model.solids.get(id)?.visible);
        for (const id of ids) {
          const s = this.app.model.solids.get(id);
          if (s) s.visible = !anyVis;
        }
        this.app.model.emit('change', { reason: 'group_visibility' });
      });
    });
  }

  renderTags() {
    const counts = new Map();
    const bump = (tagName) => {
      if (!tagName) return;
      counts.set(tagName, (counts.get(tagName) || 0) + 1);
      this.app.model.ensureTag(tagName);
    };

    for (const s of this.app.model.solids.values()) {
      bump(s.tag || 'Untagged');
      const attrs = s.attributes || {};
      if (Array.isArray(attrs.cncHoles)) {
        for (const h of attrs.cncHoles) {
          const fallback = h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : 'ABF_CHOT_D5');
          bump(h.tag || h.layer || fallback);
        }
      }
      if (Array.isArray(attrs.cncMortises)) {
        for (const m of attrs.cncMortises) {
          bump(m.tag || m.layer || 'ABF_CHAN_CHO');
        }
      }
      if (Array.isArray(attrs.cncGrooves)) {
        for (const g of attrs.cncGrooves) {
          bump(g.tag || g.layer || 'ABF_RANH');
        }
      }
      if (Array.isArray(attrs.cncKhauSlots) && attrs.cncKhauSlots.length > 0) {
        bump('ABF_KHAU_AM_DUONG');
      }
      if (Array.isArray(attrs.cncEdgeBands) && attrs.cncEdgeBands.length > 0) {
        bump('ABF_EDGE_BANDING');
      }
      if (attrs.doorSwing) {
        bump(attrs.doorSwing.layer || 'ABF_MO_CANH');
      }
      if (s.label && s.label.enabled) {
        bump('ABF_LABEL');
      }
    }

    const tagColorFor = (name) => {
      const up = String(name || '').toUpperCase();
      if (up === 'UNTAGGED') return '#94a3b8';
      if (up.includes('CAM')) return '#f59e0b';
      if (up.includes('CHOT')) return '#0891b2';
      if (up.includes('CHAN_CHO')) return '#16a34a';
      if (up.includes('KHUDAO')) return '#2563eb';
      if (up.includes('RANH')) return '#9333ea';
      if (up.includes('KHAU')) return '#dc2626';
      if (up.includes('EDGE')) return '#ec4899';
      if (up.includes('MO_CANH')) return '#16a34a';
      if (up.includes('LABEL')) return '#65a30d';
      return '#64748b';
    };

    // Sắp xếp giống SketchUp: Untagged trên cùng, các tag ABF_* theo ABC
    const entries = Array.from(this.app.model.tags.entries())
      .filter(([tag]) => tag === 'Untagged' || (counts.get(tag) || 0) > 0)
      .sort(([a], [b]) => {
        if (a === 'Untagged') return -1;
        if (b === 'Untagged') return 1;
        return a.localeCompare(b);
      });

    this.tagListEl.innerHTML = entries.map(([tag, vis]) => `
      <label class="tag-row">
        <span class="tag-row-left">
          <input type="checkbox" data-tag="${tag}" ${vis ? 'checked' : ''} />
          <span style="width:10px;height:10px;border-radius:2px;background:${tagColorFor(tag)};flex-shrink:0;"></span>
          <span>${tag}</span>
        </span>
        <span class="badge">${counts.get(tag) || 0}</span>
      </label>
    `).join('');

    this.tagListEl.querySelectorAll('input[data-tag]').forEach((chk) => {
      chk.addEventListener('change', () => {
        this.app.model.setTagVisible(chk.dataset.tag, chk.checked);
      });
    });
  }

  // --- MENU CHUỘT PHẢI TRONG OUTLINER (CHO GROUP & TỪNG TẤM) ---
  _showOutlinerMenu(clientX, clientY, items) {
    const old = document.getElementById('outliner-ctx-menu');
    if (old) old.remove();

    const menu = document.createElement('div');
    menu.id = 'outliner-ctx-menu';
    menu.className = 'context-menu open';
    menu.innerHTML = items.map((it, idx) => {
      if (it.sep) return '<div class="dd-sep"></div>';
      return `<button class="dd-item ${it.danger ? 'danger' : ''}" data-ol-idx="${idx}"><span>${it.label}</span></button>`;
    }).join('');
    document.body.appendChild(menu);

    const close = () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('keydown', onEsc, true);
      menu.remove();
    };
    const onOutside = (e) => { if (!menu.contains(e.target)) close(); };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onEsc, true);

    menu.querySelectorAll('[data-ol-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = items[Number(btn.dataset.olIdx)];
        close();
        if (it && typeof it.action === 'function') it.action();
      });
    });

    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(clientX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(6, Math.min(clientY, window.innerHeight - rect.height - 8))}px`;
  }

  _showRenameModal(title, currentName) {
    return new Promise((resolve) => {
      const old = document.getElementById('md-rename-modal');
      if (old) old.remove();
      const ov = document.createElement('div');
      ov.id = 'md-rename-modal';
      ov.className = 'md-confirm-overlay';
      ov.innerHTML = `
        <div class="md-confirm-box" role="dialog" aria-modal="true">
          <div class="md-confirm-head"><span>✏ ${title}</span></div>
          <div class="md-confirm-body">
            <input id="md-rename-inp" type="text" class="info-input" style="width:100%;height:32px;font-size:13px;" />
          </div>
          <div class="md-confirm-foot">
            <button id="md-rn-cancel" class="sx-btn" type="button">Hủy</button>
            <button id="md-rn-ok" class="sx-btn primary" type="button">Lưu tên</button>
          </div>
        </div>
      `;
      document.body.appendChild(ov);
      const inp = ov.querySelector('#md-rename-inp');
      inp.value = currentName || '';
      inp.focus();
      inp.select();

      const done = (val) => {
        window.removeEventListener('keydown', onKey, true);
        ov.remove();
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(inp.value.trim()); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
      };
      window.addEventListener('keydown', onKey, true);
      ov.querySelector('#md-rn-ok').addEventListener('click', () => done(inp.value.trim()));
      ov.querySelector('#md-rn-cancel').addEventListener('click', () => done(null));
    });
  }

  _openOutlinerGroupMenu(clientX, clientY, gid) {
    const model = this.app.model;
    const grp = model.groups.get(gid);
    if (!grp) return;
    const memberIds = model.getGroupMemberIds(gid);
    if (memberIds.length === 0) return;

    this._showOutlinerMenu(clientX, clientY, [
      {
        label: '🔍 Tìm Group (Highlight & Zoom)',
        action: () => {
          this.app.viewport.setHighlightSolids(memberIds, true);
          this.app.setStatus(`🔍 Đang highlight Group "${grp.name}" (${memberIds.length} tấm).`);
        },
      },
      {
        label: '✏ Đổi tên Group',
        action: async () => {
          const nextName = await this._showRenameModal(`Đổi tên Group "${grp.name}"`, grp.name);
          if (!nextName || nextName === grp.name) return;
          const prevName = grp.name;
          this.app.commands.execute({
            label: `Đổi tên Group → ${nextName}`,
            execute() {
              grp.name = nextName;
              memberIds.forEach((id) => { const s = model.solids.get(id); if (s) s.groupName = nextName; });
              model.emit('change', { reason: 'rename_group' });
            },
            undo() {
              grp.name = prevName;
              memberIds.forEach((id) => { const s = model.solids.get(id); if (s) s.groupName = prevName; });
              model.emit('change', { reason: 'rename_group_undo' });
            },
          });
          this.app.setStatus(`✔ Đã đổi tên Group thành "${nextName}".`);
        },
      },
      {
        label: '◫ Phá Group (Explode)',
        action: () => {
          model.setSelection(memberIds, []);
          this.app.ops.explodeSelection();
        },
      },
      { sep: true },
      {
        label: '🗑 Xóa Group',
        danger: true,
        action: () => {
          const clones = memberIds.map((id) => model.solids.get(id)?.clone(false)).filter(Boolean);
          const grpSnap = { ...grp };
          this.app.commands.execute({
            label: `Xóa Group "${grp.name}" (${clones.length} tấm)`,
            execute() {
              if (model.activeGroupId === gid) model.activeGroupId = null;
              memberIds.forEach((id) => model.removeSolid(id));
              model.groups.delete(gid);
              model.clearSelection();
              model.emit('change', { reason: 'delete_group' });
            },
            undo() {
              model.groups.set(gid, { ...grpSnap });
              clones.forEach((c) => model.addSolid(c.clone(false)));
              model.setSelection(clones.map((c) => c.id), []);
            },
          });
          this.app.setStatus(`🗑 Đã xóa Group "${grp.name}" (${clones.length} tấm — Ctrl+Z hoàn tác).`);
        },
      },
    ]);
  }

  _openOutlinerSolidMenu(clientX, clientY, solidId) {
    const model = this.app.model;
    const solid = model.solids.get(solidId);
    if (!solid) return;

    this._showOutlinerMenu(clientX, clientY, [
      {
        label: '🔍 Tìm tấm (Highlight & Zoom)',
        action: () => {
          if (solid.label) this.app.viewport.setShowLabels(true);
          this.app.viewport.setHighlightSolids([solid.id], true);
          this.app.setStatus(`🔍 Đang highlight tấm #${solid.panelId != null ? solid.panelId : '?'} "${solid.name}".`);
        },
      },
      {
        label: '✏ Đổi tên tấm',
        action: async () => {
          const nextName = await this._showRenameModal(`Đổi tên tấm "${solid.name}"`, solid.name);
          if (!nextName || nextName === solid.name) return;
          const prevName = solid.name;
          this.app.commands.execute({
            label: `Đổi tên tấm → ${nextName}`,
            execute() { solid.name = nextName; model.emit('change', { reason: 'rename_solid' }); },
            undo() { solid.name = prevName; model.emit('change', { reason: 'rename_solid_undo' }); },
          });
          this.app.setStatus(`✔ Đã đổi tên tấm thành "${nextName}".`);
        },
      },
      { sep: true },
      {
        label: '🗑 Xóa tấm',
        danger: true,
        action: () => {
          const snap = solid.clone(false);
          this.app.commands.execute({
            label: `Xóa tấm "${solid.name}"`,
            execute() { model.removeSolid(solid.id); },
            undo() { model.addSolid(snap.clone(false)); model.setSelection([snap.id], []); },
          });
          this.app.setStatus(`🗑 Đã xóa tấm "${solid.name}" (Ctrl+Z hoàn tác).`);
        },
      },
    ]);
  }
}
