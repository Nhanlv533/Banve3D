// SettingsManager: Quản lý Giao diện (5 bộ Theme CAD chuyên nghiệp) & Phím tắt tùy biến (lưu localStorage)

const STORAGE_KEY = 'minicad_web_settings_v1';

export const THEMES = {
  flat_gold: {
    id: 'flat_gold',
    name: 'Xám – Vàng (Flat Studio)',
    desc: 'Tông xám dịu mắt nhấn vàng CNC đồng bộ với Toolbar SanXuat',
    swatches: ['#1e222a', '#2b303a', '#f5c443', '#dce2ea'],
    viewportBg: 0xdce2ea,
    gridMinor: 0xcad3df,
    gridMajor: 0xb1becd,
    vars: {
      '--bg': '#1c2026',
      '--surface': '#252a33',
      '--surface-alt': '#1e222a',
      '--surface-elev': '#2e3440',
      '--border': '#383f4d',
      '--text': '#e8edf5',
      '--muted': '#9aa5b8',
      '--primary': '#f5c443',
      '--primary-hover': '#eab308',
      '--primary-text': '#18181b',
      '--primary-soft': 'rgba(245, 196, 67, 0.16)',
      '--hover': '#313744',
      '--badge-bg': '#353c4a',
      '--input-bg': '#1c2026',
      '--tray-tabs-bg': '#1b1f26',
      '--hint-bg': 'rgba(30, 34, 42, 0.86)',
      '--hint-text': '#e2e8f0',
    },
  },
  sketchup_light: {
    id: 'sketchup_light',
    name: 'SketchUp Sáng (Classic Light)',
    desc: 'Nền trắng xám sáng quen thuộc của SketchUp Desktop',
    swatches: ['#ffffff', '#eef2f7', '#2563eb', '#0f172a'],
    viewportBg: 0xeef2f7,
    gridMinor: 0xdbe3ee,
    gridMajor: 0xc2cedd,
    vars: {
      '--bg': '#eef2f7',
      '--surface': '#ffffff',
      '--surface-alt': '#f8fafc',
      '--surface-elev': '#ffffff',
      '--border': '#d5dde8',
      '--text': '#0f172a',
      '--muted': '#64748b',
      '--primary': '#2563eb',
      '--primary-hover': '#1d4ed8',
      '--primary-text': '#ffffff',
      '--primary-soft': 'rgba(37, 99, 235, 0.12)',
      '--hover': '#f1f5f9',
      '--badge-bg': '#e2e8f0',
      '--input-bg': '#f8fafc',
      '--tray-tabs-bg': '#e9eff6',
      '--hint-bg': 'rgba(255, 255, 255, 0.88)',
      '--hint-text': '#334155',
    },
  },
  dark_cad: {
    id: 'dark_cad',
    name: 'AutoCAD Tối (Dark Blueprint)',
    desc: 'Nền đen than & xanh dương dịu mắt chuyên làm việc ban đêm',
    swatches: ['#11141a', '#1b202b', '#38bdf8', '#e2e8f0'],
    viewportBg: 0x1a202c,
    gridMinor: 0x262f40,
    gridMajor: 0x354259,
    vars: {
      '--bg': '#11141a',
      '--surface': '#181c24',
      '--surface-alt': '#12151c',
      '--surface-elev': '#222834',
      '--border': '#2d3545',
      '--text': '#e2e8f0',
      '--muted': '#8b98b0',
      '--primary': '#38bdf8',
      '--primary-hover': '#0ea5e9',
      '--primary-text': '#0b1120',
      '--primary-soft': 'rgba(56, 189, 248, 0.16)',
      '--hover': '#242b38',
      '--badge-bg': '#283040',
      '--input-bg': '#11141a',
      '--tray-tabs-bg': '#12151c',
      '--hint-bg': 'rgba(17, 20, 26, 0.86)',
      '--hint-text': '#cbd5e1',
    },
  },
  nord_slate: {
    id: 'nord_slate',
    name: 'Nordic Slate (Xám Xanh Bắc Âu)',
    desc: 'Bảng màu Nord dịu mắt phổ biến trong thiết kế & lập trình',
    swatches: ['#2e3440', '#3b4252', '#88c0d0', '#d8dee9'],
    viewportBg: 0xd8dee9,
    gridMinor: 0xc8d0de,
    gridMajor: 0xb1bccf,
    vars: {
      '--bg': '#242933',
      '--surface': '#2e3440',
      '--surface-alt': '#272c36',
      '--surface-elev': '#3b4252',
      '--border': '#434c5e',
      '--text': '#eceff4',
      '--muted': '#a5b1c5',
      '--primary': '#88c0d0',
      '--primary-hover': '#81a1c1',
      '--primary-text': '#1d222b',
      '--primary-soft': 'rgba(136, 192, 208, 0.18)',
      '--hover': '#3b4252',
      '--badge-bg': '#434c5e',
      '--input-bg': '#242933',
      '--tray-tabs-bg': '#242933',
      '--hint-bg': 'rgba(46, 52, 64, 0.88)',
      '--hint-text': '#eceff4',
    },
  },
  warm_wood: {
    id: 'warm_wood',
    name: 'Xưởng Mộc (Warm Workshop)',
    desc: 'Tông xám nâu ấm áp kết hợp điểm nhấn hổ phách',
    swatches: ['#1c1917', '#292524', '#f59e0b', '#e7e2da'],
    viewportBg: 0xe7e2da,
    gridMinor: 0xd9d2c7,
    gridMajor: 0xc4baa9,
    vars: {
      '--bg': '#1c1917',
      '--surface': '#292524',
      '--surface-alt': '#211e1c',
      '--surface-elev': '#35302e',
      '--border': '#44403c',
      '--text': '#f5f5f4',
      '--muted': '#a8a29e',
      '--primary': '#f59e0b',
      '--primary-hover': '#d97706',
      '--primary-text': '#1c1917',
      '--primary-soft': 'rgba(245, 158, 11, 0.17)',
      '--hover': '#36312f',
      '--badge-bg': '#3f3a37',
      '--input-bg': '#1c1917',
      '--tray-tabs-bg': '#1c1917',
      '--hint-bg': 'rgba(28, 25, 23, 0.86)',
      '--hint-text': '#f5f5f4',
    },
  },
};

export const SHORTCUT_META = [
  { id: 'tool:select',         label: 'Chọn đối tượng (Select)',    defaultKey: 'Space',   group: 'Công cụ' },
  { id: 'tool:eraser',         label: 'Cục tẩy (Eraser)',           defaultKey: 'E',       group: 'Công cụ' },
  { id: 'tool:paint',          label: 'Đổ màu / Vật liệu (Paint)',  defaultKey: 'B',       group: 'Công cụ' },
  { id: 'tool:line',           label: 'Vẽ cạnh / Đa giác (Line)',   defaultKey: 'L',       group: 'Công cụ' },
  { id: 'tool:rect',           label: 'Hình chữ nhật (Rect)',       defaultKey: 'R',       group: 'Công cụ' },
  { id: 'tool:pushpull',       label: 'Đẩy / Kéo & Khoét (Push)',   defaultKey: 'P',       group: 'Công cụ' },
  { id: 'tool:offset',         label: 'Biên dạng song song (Offset)', defaultKey: 'F',     group: 'Công cụ' },
  { id: 'tool:move',           label: 'Di chuyển / Copy (Move)',    defaultKey: 'M',       group: 'Công cụ' },
  { id: 'tool:rotate',         label: 'Xoay đối tượng (Rotate)',    defaultKey: 'Q',       group: 'Công cụ' },
  { id: 'tool:scale',          label: 'Co giãn / Lật (Scale)',      defaultKey: 'S',       group: 'Công cụ' },
  { id: 'tool:tape',           label: 'Thước đo & Gióng (Tape)',    defaultKey: 'T',       group: 'Công cụ' },
  { id: 'tool:label',          label: 'Gắn Tem nhãn 3D (Label)',    defaultKey: 'K',       group: 'Công cụ' },
  { id: 'action:hide',         label: 'Ẩn đối tượng đang chọn (Hide)', defaultKey: 'H',    group: 'Thao tác' },
  { id: 'action:unhide_all',   label: 'Hiện tất cả đối tượng ẩn (Unhide)', defaultKey: 'Alt+A', group: 'Thao tác' },
  { id: 'action:group',        label: 'Make Group',                 defaultKey: 'Ctrl+G',  group: 'Thao tác' },
  { id: 'action:explode',      label: 'Tách Group (Explode)',       defaultKey: 'Ctrl+E',  group: 'Thao tác' },
  { id: 'action:component',    label: 'Tạo Component',              defaultKey: 'G',       group: 'Thao tác' },
  { id: 'action:auto_label',   label: 'Đánh số & Gắn tem toàn bộ',  defaultKey: 'Alt+L',   group: 'Thao tác' },
  { id: 'action:zoom_extents', label: 'Vừa khung hình (Zoom Extents)', defaultKey: 'Shift+Z', group: 'Thao tác' },
  { id: 'action:new_file',     label: 'Tạo file mới',               defaultKey: 'Ctrl+N',  group: 'Tệp' },
  { id: 'action:open_file',    label: 'Mở dự án',                   defaultKey: 'Ctrl+O',  group: 'Tệp' },
  { id: 'action:save',         label: 'Lưu dự án',                  defaultKey: 'Ctrl+S',  group: 'Tệp' },
];

export function defaultShortcuts() {
  const map = {};
  for (const item of SHORTCUT_META) map[item.id] = item.defaultKey;
  return map;
}

/**
 * Chuẩn hóa KeyboardEvent -> chuỗi phím tắt sạch (VD: "H", "Space", "Alt+A", "Ctrl+G", "Shift+Z")
 */
export function eventToCombo(e) {
  const k = e.key;
  if (!k || k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta') return null;

  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let main = '';
  if (e.code === 'Space' || k === ' ') {
    main = 'Space';
  } else if (k.length === 1) {
    main = k.toUpperCase();
  } else {
    main = k;
  }
  parts.push(main);
  return parts.join('+');
}

export const FONT_STORAGE_KEY = 'minidraw_app_font_v1';

export const APP_FONTS = {
  segoe: {
    id: 'segoe',
    name: 'Segoe UI (Chuẩn SketchUp PC)',
    desc: 'Font hệ thống mặc định giống SketchUp trên Windows — rõ nét, cân đối, hỗ trợ tiếng Việt hoàn hảo',
    stack: '"Segoe UI", Tahoma, Arial, sans-serif',
  },
  tahoma: {
    id: 'tahoma',
    name: 'Tahoma (Gọn sắc nét)',
    desc: 'Nét chữ gọn gàng, mật độ chữ cao, rất dễ đọc trên thanh công cụ và bảng thông số',
    stack: '"Tahoma", "Segoe UI", Arial, sans-serif',
  },
  arial: {
    id: 'arial',
    name: 'Arial (Kỹ thuật CAD)',
    desc: 'Font kỹ thuật phổ biến trên bản vẽ CAD/PDF và tem nhãn xưởng',
    stack: '"Arial", "Segoe UI", sans-serif',
  },
  calibri: {
    id: 'calibri',
    name: 'Calibri (Mềm mại hiện đại)',
    desc: 'Bo tròn nhẹ, dễ chịu khi nhìn bản vẽ thời gian dài',
    stack: '"Calibri", "Segoe UI", Arial, sans-serif',
  },
  verdana: {
    id: 'verdana',
    name: 'Verdana (Khoảng chữ thoáng)',
    desc: 'Chữ rộng và rõ ràng ở kích thước nhỏ, dễ phân biệt số đo',
    stack: '"Verdana", "Segoe UI", Arial, sans-serif',
  },
  consolas: {
    id: 'consolas',
    name: 'Consolas (Đơn cách kỹ thuật)',
    desc: 'Font monospace thẳng hàng số đo kích thước và mã G-Code',
    stack: '"Consolas", "Segoe UI", monospace',
  },
};

export function getSavedAppFontFamily() {
  try {
    const stack = window.localStorage.getItem(FONT_STORAGE_KEY);
    if (stack && stack.trim()) return stack.trim();
  } catch (_e) {}
  return APP_FONTS.segoe.stack;
}

export class SettingsManager {
  constructor(app) {
    this.app = app;
    this.themeId = 'sketchup_light'; // Mặc định: SketchUp Sáng chuẩn PC!
    this.fontId = 'segoe';      // Mặc định: Segoe UI giống SketchUp PC
    this.fontSizePx = 12.5;     // Cỡ chữ giao diện MiniDraw (độc lập với CAM Studio G-Code)
    this.shortcuts = defaultShortcuts();
    this.autoSaveEnabled = true;
    this.autoSaveMinutes = 1; // Mặc định tự động lưu mỗi 1 phút (chỉnh sửa được trong Cài đặt)
    this.listeners = new Set();
    this._load();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    this.listeners.forEach((fn) => fn(this));
  }

  _load() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.themeId && THEMES[saved.themeId]) {
        this.themeId = saved.themeId;
      }
      if (saved.fontId && APP_FONTS[saved.fontId]) {
        this.fontId = saved.fontId;
      }
      if (Number.isFinite(Number(saved.fontSizePx))) {
        this.fontSizePx = Math.max(11, Math.min(15, Number(saved.fontSizePx)));
      }
      if (saved.shortcuts && typeof saved.shortcuts === 'object') {
        this.shortcuts = { ...defaultShortcuts(), ...saved.shortcuts };
      }
      if (typeof saved.autoSaveEnabled === 'boolean') {
        this.autoSaveEnabled = saved.autoSaveEnabled;
      }
      if (Number.isFinite(Number(saved.autoSaveMinutes))) {
        this.autoSaveMinutes = Math.max(1, Math.min(60, Math.round(Number(saved.autoSaveMinutes))));
      }
    } catch (_err) {
      // ignore
    }
  }

  _save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        themeId: this.themeId,
        fontId: this.fontId,
        fontSizePx: this.fontSizePx,
        shortcuts: this.shortcuts,
        autoSaveEnabled: this.autoSaveEnabled,
        autoSaveMinutes: this.autoSaveMinutes,
      }));
      const f = APP_FONTS[this.fontId] || APP_FONTS.segoe;
      window.localStorage.setItem(FONT_STORAGE_KEY, f.stack);
    } catch (_err) {
      // ignore
    }
  }

  setAutoSave(enabled, minutes) {
    this.autoSaveEnabled = Boolean(enabled);
    if (minutes != null && Number.isFinite(Number(minutes))) {
      this.autoSaveMinutes = Math.max(1, Math.min(60, Math.round(Number(minutes))));
    }
    this._save();
    if (this.app.io && typeof this.app.io.restartPeriodicAutoSave === 'function') {
      this.app.io.restartPeriodicAutoSave();
    }
    this._emit();
  }

  applyTheme(themeId = this.themeId) {
    const theme = THEMES[themeId] || THEMES.flat_gold;
    this.themeId = theme.id;
    const root = document.documentElement;
    for (const [varName, val] of Object.entries(theme.vars)) {
      root.style.setProperty(varName, val);
    }
    root.dataset.theme = theme.id;

    if (this.app.viewport) {
      this.app.viewport.setViewportTheme(theme.viewportBg, theme.gridMinor, theme.gridMajor);
    }
    this._save();
    this._emit();
  }

  getFontFamily() {
    return (APP_FONTS[this.fontId] || APP_FONTS.segoe).stack;
  }

  applyFont(fontId = this.fontId) {
    const f = APP_FONTS[fontId] || APP_FONTS.segoe;
    this.fontId = f.id;
    document.documentElement.style.setProperty('--app-font', f.stack);
    try {
      window.localStorage.setItem(FONT_STORAGE_KEY, f.stack);
    } catch (_e) {}
    this._save();
    if (this.app.viewport) {
      this.app.viewport.rebuildSolids();
      this.app.viewport.rebuildLabels();
      this.app.viewport.render();
    }
    if (this.app.nesting3d && this.app.nesting3d.result) {
      this.app.nesting3d.setNestingResult(this.app.nesting3d.result);
    }
    this._emit();
  }

  applyFontSize(px = this.fontSizePx) {
    const sz = Math.max(11, Math.min(15, Number(px) || 12.5));
    this.fontSizePx = sz;
    const zoomScale = (sz / 12.5).toFixed(3);
    document.documentElement.style.setProperty('--app-font-size', `${sz}px`);
    document.documentElement.style.setProperty('--md-ui-zoom', zoomScale);
    if (document.body) {
      document.body.style.fontSize = `${sz}px`;
    }
    this._save();
    this._emit();
  }

  setShortcut(actionId, combo) {
    if (!combo) return;
    // Nếu phím mới đang trùng với lệnh khác -> xóa phím cũ ở lệnh trùng để tránh xung đột
    for (const [id, cur] of Object.entries(this.shortcuts)) {
      if (id !== actionId && cur && cur.toLowerCase() === combo.toLowerCase()) {
        this.shortcuts[id] = '';
      }
    }
    this.shortcuts[actionId] = combo;
    this._save();
    this._emit();
  }

  resetShortcuts() {
    this.shortcuts = defaultShortcuts();
    this._save();
    this._emit();
  }

  getShortcut(actionId) {
    return this.shortcuts[actionId] || '';
  }

  matchAction(e) {
    const combo = eventToCombo(e);
    if (!combo) return null;
    const low = combo.toLowerCase();
    for (const [id, bound] of Object.entries(this.shortcuts)) {
      if (bound && bound.toLowerCase() === low) return id;
    }
    return null;
  }
}
