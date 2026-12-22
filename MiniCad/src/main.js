// Điểm khởi chạy chính của SketchUp Mini Web (Flat Studio • Tem nhãn 3D • Solid WASM • Cài đặt Theme & Phím tắt)

import { installWebBridge } from './core/WebBridge.js';
installWebBridge();

import { MATERIALS } from './core/Constants.js';
import { SceneModel } from './core/SceneModel.js';
import { CommandStack } from './core/CommandStack.js';
import { VcbController } from './core/VcbController.js';
import { SettingsManager } from './core/SettingsManager.js';
import { ProjectIO } from './core/ProjectIO.js';
import { SanXuatCncEngine } from './core/SanXuatCncEngine.js';
import {
  runBooleanOp,
  groupSelection,
  explodeSelection,
  makeComponentSelection,
  makeUniqueSelection,
  hideSelection,
  unhideAll,
  autoLabelAll,
  clearAllLabels,
  flipLabelFaceSelection,
  refreshAllLabels,
} from './core/SolidOperations.js';
import { Viewport3D } from './engine/Viewport3D.js';
import { NestingViewport3D } from './engine/NestingViewport3D.js';
import { InferenceEngine } from './engine/InferenceEngine.js';
import { solidKernel } from './engine/SolidKernel.js';
import { ToolManager } from './tools/ToolManager.js';
import { SelectTool } from './tools/SelectTool.js';
import { LineTool } from './tools/LineTool.js';
import { RectangleTool } from './tools/RectangleTool.js';
import { PushPullTool } from './tools/PushPullTool.js';
import { OffsetTool } from './tools/OffsetTool.js';
import { MoveTool } from './tools/MoveTool.js';
import { RotateTool } from './tools/RotateTool.js';
import { ScaleTool } from './tools/ScaleTool.js';
import { EraserTool } from './tools/EraserTool.js';
import { PaintBucketTool } from './tools/PaintBucketTool.js';
import { TapeMeasureTool } from './tools/TapeMeasureTool.js';
import { LabelTool } from './tools/LabelTool.js';
import { SanXuatInteractiveTool } from './tools/SanXuatInteractiveTool.js';
import { NestingEditTool } from './tools/NestingEditTool.js';
import { HudController } from './ui/HudController.js';
import { ContextMenu } from './ui/ContextMenu.js';
import { SanXuatUiController } from './ui/SanXuatUiController.js';
import { NestingUiController } from './ui/NestingUiController.js';
import { scanCabinetFromMiniDraw, scanRoomShellFromMiniDraw } from './core/DrawingModelScanner.js';

function bootstrap() {
  const statusEl = document.getElementById('status-text');
  const viewportEl = document.getElementById('viewport-container');

  const app = {
    model: new SceneModel(),
    commands: new CommandStack(100),
    vcb: new VcbController(
      document.getElementById('vcb-label'),
      document.getElementById('vcb-value'),
      document.getElementById('vcb-box')
    ),
    activeMaterial: { ...MATERIALS.default },
    solidKernel,
    settings: null,
    io: null,
    ops: null,
    viewport: null,
    inference: null,
    tools: null,
    hud: null,
    contextMenu: null,
    setStatus(msg) {
      if (statusEl) statusEl.textContent = msg;
    },
    setActiveMaterial(matObj) {
      this.activeMaterial = {
        id: matObj.id || 'custom',
        name: matObj.name || 'Custom',
        hex: matObj.hex,
        opacity: matObj.opacity != null ? Number(matObj.opacity) : 1,
      };
      if (this.hud) this.hud.syncActiveMaterialUi();
      if (this.tools && this.tools.activeTool && this.tools.activeTool.id === 'paint') {
        this.vcb.setLiveValue(this.activeMaterial.name);
      }
    },
  };

  app.settings = new SettingsManager(app);
  app.io = new ProjectIO(app);
  app.cnc = new SanXuatCncEngine(app);
  app.ops = {
    booleanOp: (op) => runBooleanOp(app, op),
    groupSelection: () => groupSelection(app),
    explodeSelection: () => explodeSelection(app),
    makeComponentSelection: () => makeComponentSelection(app),
    makeUniqueSelection: () => makeUniqueSelection(app),
    hideSelection: () => hideSelection(app),
    unhideAll: () => unhideAll(app),
    autoLabelAll: (renumber = false) => autoLabelAll(app, renumber),
    clearAllLabels: () => clearAllLabels(app),
    flipLabelFace: () => flipLabelFaceSelection(app),
    refreshAllLabels: () => refreshAllLabels(app),
  };

  // 1. Nạp tủ mẫu chuẩn QUY_CHUAN.md
  app.model.loadSampleCabinet();

  // Tự động lưu nền sau mỗi thay đổi
  app.model.on('change', () => app.io.scheduleAutoSave());
  app.model.on('guides', () => app.io.scheduleAutoSave());

  // 2. Khởi tạo Viewport 3D (Z-up), vùng Nesting 3D trên mặt sàn & Bộ bắt điểm InferenceEngine
  app.viewport = new Viewport3D(viewportEl, app.model);
  app.nesting3d = new NestingViewport3D(app);
  app.inference = new InferenceEngine(app.viewport, app.model);
  app.inference.setNesting3D(app.nesting3d);

  // Áp dụng Theme, Font chữ & Cỡ chữ MiniDraw đã lưu (độc lập với CAM Studio)
  app.settings.applyTheme();
  app.settings.applyFont();
  app.settings.applyFontSize();

  // 3. Khởi tạo ToolManager & đăng ký bộ công cụ dựng hình + Tem nhãn (bỏ Orbit/Pan thừa)
  app.tools = new ToolManager(app);
  app.tools.register(new SelectTool(app));
  app.tools.register(new LineTool(app));
  app.tools.register(new RectangleTool(app));
  app.tools.register(new PushPullTool(app));
  app.tools.register(new OffsetTool(app));
  app.tools.register(new MoveTool(app));
  app.tools.register(new RotateTool(app));
  app.tools.register(new ScaleTool(app));
  app.tools.register(new EraserTool(app));
  app.tools.register(new PaintBucketTool(app));
  app.tools.register(new TapeMeasureTool(app));
  app.tools.register(new LabelTool(app));
  app.tools.register(new SanXuatInteractiveTool(app));
  app.tools.register(new NestingEditTool(app));

  // 4. Khởi tạo thanh HUD / Default Tray / Settings Modal / Menu Chuột phải & Thanh SanXuat CNC
  app.hud = new HudController(app);
  app.contextMenu = new ContextMenu(app);
  app.sxUi = new SanXuatUiController(app);
  app.nestingUi = new NestingUiController(app);

  // 5. Kích hoạt Select mặc định & căn khung hình
  app.tools.activate('select');
  app.viewport.setViewPreset('iso');
  app.viewport.zoomExtents();

  // 5b. Thanh hiển thị % Zoom góc dưới bên trái (đồng bộ 2 chiều theo thang log mượt 10% – 2000%)
  const zoomSliderEl = document.getElementById('zoom-slider');
  const zoomPctBtn = document.getElementById('btn-zoom-pct');
  const zoomOutBtn = document.getElementById('btn-zoom-out');
  const zoomInBtn = document.getElementById('btn-zoom-in');
  const syncZoomHud = () => {
    if (!app.viewport) return;
    const pct = app.viewport.getZoomPercent();
    const { minPct, maxPct } = app.viewport.getZoomLimits();
    if (zoomPctBtn) zoomPctBtn.textContent = `${pct}%`;
    if (zoomSliderEl) {
      const logMin = Math.log(Math.max(1, minPct));
      const logMax = Math.log(Math.max(minPct + 1, maxPct));
      const t = (Math.log(Math.max(1, pct)) - logMin) / Math.max(1e-5, logMax - logMin);
      zoomSliderEl.value = String(Math.round(Math.max(0, Math.min(1, t)) * 1000));
    }
  };
  app.viewport.onCameraChange = syncZoomHud;
  syncZoomHud();

  if (zoomSliderEl) {
    zoomSliderEl.addEventListener('input', () => {
      const { minPct, maxPct } = app.viewport.getZoomLimits();
      const logMin = Math.log(Math.max(1, minPct));
      const logMax = Math.log(Math.max(minPct + 1, maxPct));
      const t = Number(zoomSliderEl.value) / 1000;
      const pct = Math.round(Math.exp(logMin + t * (logMax - logMin)));
      app.viewport.setZoomPercent(pct);
    });
  }
  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      app.viewport.setZoomPercent(Math.round(app.viewport.getZoomPercent() * 0.8));
    });
  }
  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      app.viewport.setZoomPercent(Math.round(app.viewport.getZoomPercent() * 1.25));
    });
  }
  if (zoomPctBtn) {
    zoomPctBtn.addEventListener('click', () => {
      app.viewport.zoomExtents();
    });
  }

  // 6. Khởi động nhân C++ WASM manifold-3d (100% offline)
  solidKernel.init()
    .then(() => {
      if (app.hud) app.hud.setKernelReady(true);
    })
    .catch((err) => {
      console.error('Lỗi khởi động manifold-3d WASM:', err);
      if (app.hud) app.hud.setKernelReady(false, err.message);
    });

  window.__SKETCHUP_MINI__ = app;
  window.__MINIDRAW__ = app;
  app.drawingScan = { scanCabinetFromMiniDraw, scanRoomShellFromMiniDraw };

  // 7. Kết nối cầu nối Desktop Windows hoặc WebBridge (Lưu / Mở file & Hỏi lưu khi thoát)
  if (window.miniDrawDesktop && (window.miniDrawDesktop.isDesktop || window.miniDrawDesktop.isWeb)) {
    const desktop = window.miniDrawDesktop;

    // Theo dõi thay đổi mô hình để hỏi lưu trước khi tắt MiniCAD
    const markDirty = () => {
      if (desktop.setDirty) desktop.setDirty(app.model.solids.size > 0);
    };
    app.model.on('change', markDirty);
    app.model.on('guides', markDirty);
    if (desktop.setDirty) desktop.setDirty(false);

    async function desktopSave(saveAs = false) {
      const payload = app.io.buildProjectPayload ? app.io.buildProjectPayload() : app.model.toJSON();
      const json = JSON.stringify(payload, null, 2);
      const res = await desktop.saveProject(json, { saveAs, defaultName: 'DuAn_Moi.minicad' });
      if (res && !res.canceled) {
        if (desktop.setDirty) desktop.setDirty(false);
        const sheetCount = payload.nesting?.result?.sheets?.length || 0;
        const nestNote = sheetCount > 0 ? ` • kèm ${sheetCount} tấm Nesting` : '';
        app.setStatus(`✔ Đã lưu "${res.fileName}" (${app.model.solids.size} đối tượng)${nestNote}.`);
        return true;
      }
      return false;
    }

    async function desktopOpen() {
      const res = await desktop.openProject();
      if (!res || res.canceled) return;
      try {
        const data = JSON.parse(String(res.content || '{}'));
        app.model.loadFromJSON(data);
        app.commands.clear();
        const nestState = app.io.restoreNestingFromData ? app.io.restoreNestingFromData(data) : 'none';
        app.viewport.zoomExtents();
        app.io.saveToLocalStorage();
        if (desktop.resetDrawingProject) desktop.resetDrawingProject();
        if (desktop.setDirty) desktop.setDirty(false);
        const nestMsg = nestState === 'restored'
          ? ' • Đã khôi phục Nesting'
          : (nestState === 'recomputed' ? ' • Đã tự hiện lại Nesting từ tem nhãn' : '');
        app.setStatus(`✔ Đã mở "${res.fileName}" (${app.model.solids.size} đối tượng)${nestMsg}.`);
      } catch (err) {
        app.setStatus(`Lỗi mở file: ${err.message}`);
      }
    }

    app.desktopSave = desktopSave;
    app.desktopOpen = desktopOpen;

    // Menu Tệp ▾ (toggle đã được HudController._bindDropdownMenus xử lý) + Phím tắt Ctrl+S / Ctrl+Shift+S / Ctrl+O
    const menuFile = document.getElementById('menu-file');
    if (menuFile) {
      menuFile.querySelectorAll('[data-file-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          menuFile.classList.remove('open');
          const act = btn.getAttribute('data-file-act');
          if (act === 'new') {
            app.model.clearAll();
            app.commands.clear();
            if (app.nesting3d) app.nesting3d.setResult(null);
            if (desktop.resetActiveFile) desktop.resetActiveFile();
            if (desktop.setDirty) desktop.setDirty(false);
            app.setStatus('Đã tạo file trống mới.');
          } else if (act === 'open') {
            desktopOpen();
          } else if (act === 'merge') {
            const mergeInput = document.getElementById('file-merge-input');
            if (mergeInput) {
              mergeInput.value = '';
              mergeInput.click();
            }
          } else if (act === 'save') {
            desktopSave(false);
          } else if (act === 'save-as') {
            desktopSave(true);
          } else if (act === 'export-skmini') {
            app.io.exportProjectJSON('MiniCAD_Export.skmini.json');
          }
        });
      });
    }

    const fileMergeInput = document.getElementById('file-merge-input');
    if (fileMergeInput) {
      fileMergeInput.addEventListener('change', async () => {
        const file = fileMergeInput.files && fileMergeInput.files[0];
        fileMergeInput.value = '';
        if (!file) return;
        await app.io.importMergeProjectJSONFile(file);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        desktopSave(e.shiftKey);
      } else if (key === 'o') {
        e.preventDefault();
        desktopOpen();
      } else if (key === 'g' && e.shiftKey) {
        e.preventDefault();
        if (desktop.openNcStudio) desktop.openNcStudio();
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        if (desktop.openDrawingStudio) desktop.openDrawingStudio();
      }
    });

    // Tối ưu cảm giác như SketchUp PC trên trình duyệt (chặn chuột phải/giữa/cuộn Space mặc định)
    const isEditableTarget = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };
    document.addEventListener('contextmenu', (e) => {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
      }
    });
    document.addEventListener('mousedown', (e) => {
      if (e.button === 1 && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === 'Space') {
        e.preventDefault();
      } else if (e.code === 'Tab' && (document.activeElement === document.body || document.activeElement?.tagName === 'CANVAS')) {
        e.preventDefault();
      }
    });

    // Thu gọn / mở lại khay bên phải (giống Default Tray SketchUp PC)
    const workspaceEl = document.querySelector('.workspace');
    const btnToggleTray = document.getElementById('btn-toggle-tray');
    const btnShowTray = document.getElementById('btn-show-tray');
    const mobBackdrop = document.getElementById('mob-backdrop');
    const mobMoreSheet = document.getElementById('mob-more-sheet');
    const btnMobMore = document.getElementById('btn-mob-more');
    const btnMobMoreClose = document.getElementById('btn-mob-more-close');
    const sxToolbarDock = document.getElementById('sx-cnc-toolbar');
    const btnMobCnc = document.getElementById('btn-mob-cnc');

    const isMobileView = () => window.innerWidth <= 900;
    const syncMobBackdrop = () => {
      if (!mobBackdrop) return;
      const trayOpen = isMobileView() && workspaceEl && !workspaceEl.classList.contains('tray-collapsed');
      const moreOpen = Boolean(mobMoreSheet?.classList.contains('open'));
      const cncOpen = Boolean(sxToolbarDock?.classList.contains('mob-open'));
      mobBackdrop.classList.toggle('open', Boolean(trayOpen || moreOpen || cncOpen));
    };

    const closeMobOverlays = () => {
      if (mobMoreSheet) {
        mobMoreSheet.classList.remove('open');
        mobMoreSheet.setAttribute('aria-hidden', 'true');
      }
      if (sxToolbarDock) sxToolbarDock.classList.remove('mob-open');
      if (btnMobCnc) btnMobCnc.classList.remove('active');
      if (isMobileView() && workspaceEl && !workspaceEl.classList.contains('tray-collapsed')) {
        workspaceEl.classList.add('tray-collapsed');
        if (btnShowTray) btnShowTray.style.display = 'inline-flex';
      }
      document.querySelectorAll('.dropdown-menu.open').forEach((m) => m.classList.remove('open'));
      syncMobBackdrop();
    };

    const applyTrayCollapsed = (collapsed) => {
      if (!workspaceEl) return;
      if (!collapsed && isMobileView()) {
        mobMoreSheet?.classList.remove('open');
        sxToolbarDock?.classList.remove('mob-open');
        btnMobCnc?.classList.remove('active');
      }
      workspaceEl.classList.toggle('tray-collapsed', collapsed);
      if (btnShowTray) btnShowTray.style.display = collapsed ? 'inline-flex' : 'none';
      if (!isMobileView()) {
        try { window.localStorage.setItem('minicad_tray_collapsed', collapsed ? '1' : '0'); } catch (_e) {}
      }
      syncMobBackdrop();
      window.setTimeout(() => app.viewport.resize(), 0);
    };
    if (btnToggleTray && btnShowTray) {
      btnToggleTray.addEventListener('click', () => applyTrayCollapsed(true));
      btnShowTray.addEventListener('click', () => applyTrayCollapsed(false));
      if (isMobileView()) {
        workspaceEl?.classList.add('tray-collapsed');
        btnShowTray.style.display = 'inline-flex';
        window.setTimeout(() => app.viewport.resize(), 0);
      } else {
        try {
          if (window.localStorage.getItem('minicad_tray_collapsed') === '1') {
            applyTrayCollapsed(true);
          }
        } catch (_e) {}
      }
    }

    if (mobBackdrop) {
      mobBackdrop.addEventListener('click', closeMobOverlays);
    }

    if (btnMobMore && mobMoreSheet) {
      btnMobMore.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !mobMoreSheet.classList.contains('open');
        closeMobOverlays();
        if (willOpen) {
          mobMoreSheet.classList.add('open');
          mobMoreSheet.setAttribute('aria-hidden', 'false');
          syncMobBackdrop();
        }
      });
    }
    if (btnMobMoreClose) btnMobMoreClose.addEventListener('click', closeMobOverlays);

    if (mobMoreSheet) {
      mobMoreSheet.querySelectorAll('[data-mob-cam]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelector(`.topbar [data-cam="${btn.dataset.mobCam}"]`)?.click();
          closeMobOverlays();
        });
      });
      mobMoreSheet.querySelectorAll('[data-mob-click]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById(btn.dataset.mobClick)?.click();
          closeMobOverlays();
        });
      });
      mobMoreSheet.querySelectorAll('[data-mob-solid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelector(`#menu-solid [data-act="${btn.dataset.mobSolid}"]`)?.click();
          closeMobOverlays();
        });
      });
    }

    if (btnMobCnc && sxToolbarDock) {
      btnMobCnc.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !sxToolbarDock.classList.contains('mob-open');
        closeMobOverlays();
        if (willOpen) {
          sxToolbarDock.classList.add('mob-open');
          btnMobCnc.classList.add('active');
          syncMobBackdrop();
        }
      });
      sxToolbarDock.addEventListener('click', (e) => {
        if (!isMobileView()) return;
        const btn = e.target.closest('button');
        if (btn && !btn.disabled) {
          window.setTimeout(() => {
            sxToolbarDock.classList.remove('mob-open');
            btnMobCnc.classList.remove('active');
            syncMobBackdrop();
          }, 0);
        }
      });
    }

    window.addEventListener('resize', () => {
      if (!isMobileView()) {
        mobMoreSheet?.classList.remove('open');
        sxToolbarDock?.classList.remove('mob-open');
        btnMobCnc?.classList.remove('active');
        mobBackdrop?.classList.remove('open');
      }
    });

    // Thanh nút tắt nhanh & ô nhập kích thước VCB nổi cho Điện thoại / iPad
    const mobBox = document.getElementById('mob-box');
    const mobAll = document.getElementById('mob-all');
    const mobEsc = document.getElementById('mob-esc');
    const mobTab = document.getElementById('mob-tab');
    const mobVcbPop = document.getElementById('mob-vcb-pop');
    const mobVcbToggle = document.getElementById('mob-vcb-toggle');
    const mobVcbClose = document.getElementById('mob-vcb-close');
    const mobVcbInp = document.getElementById('mob-vcb-input');
    const mobVcbOk = document.getElementById('mob-vcb-ok');
    const setMobBoxMode = (on) => {
      if (app.tools) app.tools.mobileBoxSelect = Boolean(on);
      if (mobBox) mobBox.classList.toggle('active', Boolean(on));
    };
    const setMobVcbOpen = (open) => {
      if (!mobVcbPop) return;
      mobVcbPop.style.display = open ? 'flex' : 'none';
      if (open && mobVcbInp) {
        const lbl = document.getElementById('vcb-label')?.textContent || 'Kích thước';
        const mobLbl = document.getElementById('mob-vcb-lbl');
        if (mobLbl) mobLbl.textContent = lbl;
        window.setTimeout(() => mobVcbInp.focus(), 20);
      } else if (mobVcbInp) {
        mobVcbInp.blur();
      }
    };
    if (mobBox) {
      mobBox.addEventListener('click', () => {
        const next = !app.tools?.mobileBoxSelect;
        if (next && app.tools?.activeTool?.id !== 'select') {
          app.tools.activate('select');
        }
        setMobBoxMode(next);
        app.setStatus(next ? 'Chế độ Quét chọn: kéo 1 ngón vẽ khung chọn nhiều tấm (2 ngón zoom/pan).' : 'Đã tắt Quét chọn: kéo 1 ngón xoay 3D.');
      });
    }
    if (mobAll) {
      mobAll.addEventListener('click', () => {
        const ids = app.model.getVisibleSolids().map((s) => s.id);
        app.model.setSelection(ids, []);
        app.setStatus(`Đã chọn toàn bộ ${ids.length} đối tượng.`);
        app.viewport.render();
      });
    }
    if (mobEsc) {
      mobEsc.addEventListener('click', () => {
        setMobBoxMode(false);
        setMobVcbOpen(false);
        closeMobOverlays();
        if (app.tools?.activeTool?.onCancel) app.tools.activeTool.onCancel();
        if (app.tools?.activeTool && app.tools.activeTool.id !== 'select') {
          app.tools.activate('select');
        }
      });
    }
    if (mobTab) {
      mobTab.addEventListener('click', () => {
        const t = app.tools?.activeTool;
        if (t && typeof t.onKeyDown === 'function') {
          t.onKeyDown({ key: 'Tab', code: 'Tab', repeat: false, preventDefault: () => {} });
        }
      });
    }
    if (mobVcbToggle) {
      mobVcbToggle.addEventListener('click', () => {
        const isOpen = mobVcbPop && mobVcbPop.style.display !== 'none';
        setMobVcbOpen(!isOpen);
      });
    }
    if (mobVcbClose) mobVcbClose.addEventListener('click', () => setMobVcbOpen(false));
    const submitMobVcb = () => {
      if (!mobVcbInp) return;
      const val = String(mobVcbInp.value || '').trim();
      if (!val) return;
      if (app.vcb && typeof app.vcb.onSubmit === 'function') {
        app.vcb.onSubmit(val);
      }
      mobVcbInp.value = '';
      setMobVcbOpen(false);
    };
    if (mobVcbOk) mobVcbOk.addEventListener('click', submitMobVcb);
    if (mobVcbInp) {
      mobVcbInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitMobVcb();
        } else if (e.key === 'Escape') {
          setMobVcbOpen(false);
        }
      });
    }
    document.getElementById('vcb-box')?.addEventListener('click', () => {
      if (isMobileView()) setMobVcbOpen(true);
    });

    if (desktop.onNcSheetsRequest) {
      desktop.onNcSheetsRequest(({ reqId }) => {
        try {
          let res = null;
          if (app.nesting3d?.result?.sheets?.length > 0) {
            res = app.nesting3d.result;
          } else if (app.nestingUi?.result?.sheets?.length > 0) {
            res = app.nestingUi.result;
          } else if (app.nestingUi) {
            const has3DPanels = app.model.getVisibleSolids().some((s) => !s.isFace2D());
            if (has3DPanels) {
              const missingLabels = app.model
                .getVisibleSolids()
                .some((s) => !s.isFace2D() && (!s.label || !s.label.enabled || s.panelId == null));
              if (missingLabels && app.ops?.autoLabelAll) {
                app.ops.autoLabelAll(false);
              }
              res = app.nestingUi.runHeadlessAndSync3D();
            }
          }
          const safeSheets = JSON.parse(JSON.stringify(res?.sheets || []));
          desktop.sendNcSheetsResult(reqId, {
            sheets: safeSheets,
            projectName: 'MiniDraw',
          });
        } catch (err) {
          desktop.sendNcSheetsResult(reqId, {
            sheets: [],
            error: `Lỗi đồng bộ dữ liệu Nesting sang CAM Studio: ${err.message}`,
          });
        }
      });
    }

    if (desktop.onDrawingScanRequest) {
      desktop.onDrawingScanRequest(({ reqId, scanType, payload }) => {
        try {
          let result;
          if (scanType === 'load_cabinet') {
            result = scanCabinetFromMiniDraw(app, { rules: payload?.rules });
          } else if (scanType === 'refresh_cabinet') {
            result = scanCabinetFromMiniDraw(app, {
              rules: payload?.rules,
              persistentId: payload?.persistent_id || null,
              frontRotationDeg: payload?.front_rotation_deg || 0,
            });
          } else if (scanType === 'load_room_shell') {
            result = scanRoomShellFromMiniDraw(app);
          } else {
            result = { error: `Không hỗ trợ tác vụ quét: ${scanType}` };
          }
          desktop.sendDrawingScanResult(reqId, result);
        } catch (err) {
          desktop.sendDrawingScanResult(reqId, { error: `Lỗi quét mô hình MiniDraw: ${err.message}` });
        }
      });
    }

    if (desktop.onSaveBeforeQuit) {
      desktop.onSaveBeforeQuit(async () => {
        const saved = await desktopSave(false);
        if (saved && desktop.confirmQuit) {
          desktop.confirmQuit();
        }
      });
    }

    if (desktop.onMenuAction) desktop.onMenuAction((action) => {
      switch (action) {
        case 'file-new':
          app.model.clearAll();
          app.commands.clear();
          if (app.nesting3d) app.nesting3d.setResult(null);
          if (desktop.resetDrawingProject) desktop.resetDrawingProject();
          if (desktop.setDirty) desktop.setDirty(false);
          app.setStatus('Đã tạo file trống mới.');
          break;
        case 'file-sample':
          app.model.loadSampleCabinet();
          app.commands.clear();
          app.viewport.zoomExtents();
          app.setStatus('Đã nạp tủ mẫu chuẩn QUY_CHUAN.');
          break;
        case 'file-open':
          desktopOpen();
          break;
        case 'file-save':
          desktopSave(false);
          break;
        case 'file-save-as':
          desktopSave(true);
          break;
        case 'export-skmini':
          app.io.exportProjectJSON('MiniDraw_Export.skmini.json');
          break;
        case 'edit-undo':
          app.commands.undo();
          break;
        case 'edit-redo':
          app.commands.redo();
          break;
        case 'group-make':
          app.ops.groupSelection();
          break;
        case 'group-explode':
          app.ops.explodeSelection();
          break;
        case 'view-extents':
          app.viewport.zoomExtents();
          break;
        case 'view-iso':
          app.viewport.setViewPreset('iso');
          break;
        case 'view-front':
          app.viewport.setViewPreset('front');
          break;
        case 'view-top':
          app.viewport.setViewPreset('top');
          break;
        case 'toggle-xray':
          document.getElementById('btn-xray')?.click();
          break;
        case 'toggle-grid':
          app.viewport.setShowGrid(!app.viewport.showGrid);
          break;
        case 'sx-studio':
          document.querySelector('[data-sx-tool="studio"]')?.click();
          break;
        case 'sx-nesting':
          app.nestingUi?.open();
          break;
        case 'sx-export-nc':
          if (desktop.openNcStudio) desktop.openNcStudio();
          else app.nestingUi?.open('nc');
          break;
        case 'sx-export-dxf':
          app.nestingUi?.open('dxf');
          break;
        case 'sx-export-bom':
          app.nestingUi?.open('bom');
          break;
        case 'sx-print-labels':
          app.nestingUi?.open('labels');
          break;
        case 'open-settings':
          app.hud?.openSettingsModal();
          break;
        default:
          break;
      }
    });
  }
}

window.addEventListener('DOMContentLoaded', bootstrap);
