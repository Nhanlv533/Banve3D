// MiniDraw CAM — Studio Xuất G-Code (.NC) & Mô Phỏng Đường Dao Trực Quan (Chuẩn N2G)
import {
  DEFAULT_WORKSHOP_POSTS,
  DEFAULT_TOOL_DATABASE,
  DEFAULT_LAYER_RULES,
  NON_CUTTING_LAYERS,
  STRATEGY_COLORS,
  SIM_EXTRA_COLORS,
  STRATEGY_OPTIONS,
  getCutDirectionOptions,
  normalizeCutDirection,
  formatDepthSpecForUi,
  getStrategyColor,
  NAMING_TOKEN_OPTIONS,
  DEFAULT_NAMING_SLOTS,
  DEFAULT_NAMING_SEPS,
  DEFAULT_NC_SETTINGS,
  collectLayersFromSheets,
  resolveToolByNumber,
  computeSheetFileNames,
  computeSheetRelativePath,
  computeSheetCutOrder,
  getCutItemKey,
  buildSheetNCWithMeta,
  buildAllSheetsNC,
  parseGcodeToSimSegments,
} from '../src/core/NcGcodeExporter.js';

const api = window.ncStudioApi;

function getAppFontStack() {
  try {
    const f = window.localStorage.getItem('minidraw_app_font_v1');
    if (f && f.trim()) return f.trim();
  } catch (_e) {}
  return '"Segoe UI", Tahoma, Arial, sans-serif';
}

function syncNcStudioFont() {
  document.documentElement.style.setProperty('--app-font', getAppFontStack());
}
syncNcStudioFont();
window.addEventListener('storage', (e) => {
  if (e.key === 'minidraw_app_font_v1') {
    syncNcStudioFont();
    if (state.view === 'detail') drawDetailCanvas();
  }
});

const state = {
  sheets: [],
  projectName: 'MiniDraw',
  selectedSheetIndices: new Set(),
  posts: JSON.parse(JSON.stringify(DEFAULT_WORKSHOP_POSTS)),
  tools: JSON.parse(JSON.stringify(DEFAULT_TOOL_DATABASE)),
  layerRules: JSON.parse(JSON.stringify(DEFAULT_LAYER_RULES)),
  toolProfiles: [],
  activeToolProfileId: 'default',
  tcSearch: '',
  history: [],
  selectedHistoryIds: new Set(),
  cfg: { ...DEFAULT_NC_SETTINGS },

  // Trạng thái màn hình Chi tiết tờ (3 Tab: cad | sim | layers)
  view: 'grid', // 'grid' | 'detail' | 'toolconfig' | 'history'
  activeSheetIdx: 0,
  detailTab: 'cad', // 'cad' | 'sim' (Mô phỏng & G-Code)
  selectedPanelId: null,
  hiddenOpIds: new Set(),
  hiddenDetailLayers: new Set(),

  // Camera 2D cho Canvas Chi tiết tờ
  zoom: 0.28,
  panX: 80,
  panY: 40,
  dragging: false,
  dragStart: null,

  // Trạng thái Bộ Mô Phỏng Đường Dao thật (Tab 2)
  simData: null,       // { gcode, opSpans, segments, totalCutLenMm, totalRapidLenMm, estSeconds }
  simPlaying: false,
  simProgress: 1.0,    // 0..1 (tỉ lệ tổng độ dài đường chạy dao)
  simSpeed: 6,         // 1..25x
  simRafId: null,
  simLastTs: 0,

  editingPostId: null,
  editingLayerName: null,
  editingToolIdx: null,
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('nc-toast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3400);
}

function getActivePost() {
  return state.posts.find((p) => p.id === state.cfg.activePostId) || state.posts[0] || DEFAULT_WORKSHOP_POSTS[0];
}

function getSheetFileName(_sheet, idx) {
  const post = getActivePost();
  let ext = String(post.ext || '.nc').trim();
  if (!ext.startsWith('.')) ext = `.${ext}`;
  const names = computeSheetFileNames(state.sheets, state.cfg.namingMode, ext, {
    ...state.cfg,
    projectName: state.projectName,
  });
  return names[idx] || `sheet-${String(idx + 1).padStart(2, '0')}${ext}`;
}

async function loadPersistedConfig() {
  let loaded = null;
  if (api && typeof api.loadConfig === 'function') {
    try { loaded = await api.loadConfig(); } catch (_err) {}
  }
  if (!loaded) {
    try {
      const raw = window.localStorage.getItem('minidraw_nc_config_v1');
      if (raw) loaded = JSON.parse(raw);
    } catch (_err) {}
  }
  if (loaded && typeof loaded === 'object') {
    if (Array.isArray(loaded.posts) && loaded.posts.length > 0) {
      const merged = [...loaded.posts];
      for (const dp of DEFAULT_WORKSHOP_POSTS) {
        if (!merged.some((p) => p && p.id === dp.id)) merged.push({ ...dp });
      }
      state.posts = merged;
    }
    if (Array.isArray(loaded.tools) && loaded.tools.length > 0) {
      state.tools = loaded.tools;
    }
    if (loaded.layerRules && typeof loaded.layerRules === 'object') {
      state.layerRules = { ...DEFAULT_LAYER_RULES, ...loaded.layerRules };
    }
    if (Array.isArray(loaded.toolProfiles) && loaded.toolProfiles.length > 0) {
      state.toolProfiles = loaded.toolProfiles;
      state.activeToolProfileId = loaded.activeToolProfileId || loaded.toolProfiles[0].id;
    }
    if (loaded.cfg && typeof loaded.cfg === 'object') {
      state.cfg = { ...DEFAULT_NC_SETTINGS, ...loaded.cfg };
    }
  }
  ensureToolProfilesInitialized();
}

function rulesObjToRows(rulesObj) {
  return Object.entries(rulesObj || {})
    .map(([layer, r], i) => {
      const strat = (r.strategy === 'center' ? 'on' : r.strategy) || 'pocket';
      return {
        layer,
        enabled: r.enabled !== false,
        toolNum: parseInt(r.toolNum, 10) || 4,
        strategy: strat,
        cutDir: normalizeCutDirection(strat, r.cutDir),
        through: Boolean(r.through),
        depthMm: Number(r.depthMm) || 0,
        depthExpr: String(r.depthExpr ?? '').trim(),
        passes: parseInt(r.passes, 10) || 1,
        rpm: Number(r.rpm) > 0 ? Number(r.rpm) : '',
        feed: Number(r.feed) > 0 ? Number(r.feed) : '',
        plunge: Number(r.plunge) > 0 ? Number(r.plunge) : '',
        label: r.label || layer,
        color: r.color || '#16a34a',
        order: Number(r.order) || (i + 1) * 10,
      };
    })
    .sort((a, b) => a.order - b.order);
}

function rowsToRulesObj(rows) {
  const out = {};
  (rows || []).forEach((row, idx) => {
    const key = String(row.layer || '').trim();
    if (!key) return;
    const strat = (row.strategy === 'center' ? 'on' : row.strategy) || 'pocket';
    out[key] = {
      enabled: row.enabled !== false,
      toolNum: parseInt(row.toolNum, 10) || 4,
      strategy: strat,
      cutDir: normalizeCutDirection(strat, row.cutDir),
      through: Boolean(row.through),
      depthMm: Math.max(0, Number(row.depthMm) || 0),
      depthExpr: String(row.depthExpr ?? '').trim(),
      passes: Math.max(1, Math.min(5, parseInt(row.passes, 10) || 1)),
      rpm: Number(row.rpm) > 0 ? Number(row.rpm) : 0,
      feed: Number(row.feed) > 0 ? Number(row.feed) : 0,
      plunge: Number(row.plunge) > 0 ? Number(row.plunge) : 0,
      label: row.label || key,
      color: row.color || '#16a34a',
      order: (idx + 1) * 10,
    };
  });
  return out;
}

function ensureToolProfilesInitialized() {
  if (!Array.isArray(state.toolProfiles) || state.toolProfiles.length === 0) {
    state.toolProfiles = [
      {
        id: 'default',
        name: 'Mặc định xưởng',
        rows: rulesObjToRows(state.layerRules),
      },
    ];
    state.activeToolProfileId = 'default';
  }
  const active = getActiveToolProfile();
  if (active && Array.isArray(active.rows)) {
    state.layerRules = rowsToRulesObj(active.rows);
  }
}

function getActiveToolProfile() {
  return state.toolProfiles.find((p) => p.id === state.activeToolProfileId) || state.toolProfiles[0] || null;
}

function savePersistedConfig() {
  const payload = {
    posts: state.posts,
    tools: state.tools,
    layerRules: state.layerRules,
    toolProfiles: state.toolProfiles,
    activeToolProfileId: state.activeToolProfileId,
    cfg: state.cfg,
  };
  try { window.localStorage.setItem('minidraw_nc_config_v1', JSON.stringify(payload)); } catch (_err) {}
  if (api && typeof api.saveConfig === 'function') {
    api.saveConfig(payload);
  }
}

async function loadHistoryFromDisk() {
  let list = [];
  if (api && typeof api.loadHistory === 'function') {
    try {
      const loaded = await api.loadHistory();
      if (Array.isArray(loaded)) list = loaded;
    } catch (_err) {}
  }
  if (!list.length) {
    try {
      const raw = window.localStorage.getItem('minidraw_nc_history_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) list = parsed;
    } catch (_err) {}
  }
  state.history = list;
}

function saveHistoryToDisk() {
  const trimmed = state.history.slice(0, 80);
  state.history = trimmed;
  try { window.localStorage.setItem('minidraw_nc_history_v1', JSON.stringify(trimmed)); } catch (_err) {}
  if (api && typeof api.saveHistory === 'function') {
    api.saveHistory(trimmed);
  }
}

function recordExportHistory({ projectName, sheets, postName, postId, profileName, outputDir, fileNames }) {
  const safeSheets = (sheets || []).map((sh) => {
    const { frontRef, ...rest } = sh;
    return JSON.parse(JSON.stringify(rest));
  });
  const totalParts = safeSheets.reduce((acc, s) => acc + (s.items?.length || 0), 0);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const timeStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const entry = {
    id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    projectName: projectName || state.projectName || 'MiniDraw',
    timeStr,
    timestamp: now.getTime(),
    sheetCount: safeSheets.length,
    partCount: totalParts,
    postName: postName || getActivePost().name,
    postId: postId || getActivePost().id,
    profileName: profileName || (getActiveToolProfile()?.name || 'Mặc định xưởng'),
    outputDir: outputDir || '',
    fileNames: Array.isArray(fileNames) ? fileNames : [],
    sheets: safeSheets,
  };
  state.history.unshift(entry);
  saveHistoryToDisk();
  if (state.view === 'history') renderHistoryView();
}

async function syncSheetsFromMiniDraw(silent = false) {
  if (!api || typeof api.requestSheets !== 'function') return;
  const res = await api.requestSheets();
  if (!res || res.error) {
    showToast(res?.error || 'Không thể lấy dữ liệu Nesting từ MiniDraw.');
    renderAll();
    return;
  }
  state.sheets = Array.isArray(res.sheets) ? res.sheets : [];
  state.projectName = res.projectName || 'MiniDraw';
  state.selectedSheetIndices = new Set(state.sheets.map((_, i) => i));
  if (state.activeSheetIdx >= state.sheets.length) state.activeSheetIdx = 0;

  // Khởi tạo rule mặc định cho các layer mới phát hiện (VD: ABF_RANH_*)
  const detected = collectLayersFromSheets(state.sheets, state.layerRules);
  for (const lay of detected) {
    if (!state.layerRules[lay.name]) {
      state.layerRules[lay.name] = {
        enabled: lay.enabled,
        toolNum: lay.toolNum,
        strategy: lay.strategy,
        depthMm: lay.depthMm,
        through: lay.through,
        label: lay.label,
        color: lay.color,
        order: lay.order,
      };
    }
  }

  renderAll();
  if (!silent) {
    showToast(`✔ Đã đồng bộ ${state.sheets.length} tấm ván từ MiniDraw.`);
  }
}

// =========================================================================
// VẼ VECTOR 2D TỜ VÁN (DÙNG CHUNG CHO THUMBNAIL LƯỚI & CANVAS CHI TIẾT)
// =========================================================================
function drawSheet2D(ctx, sheet, originX, originY, scale, opts = {}) {
  const sw = Number(sheet.sheetW) || 1220;
  const sh = Number(sheet.sheetH) || 2440;
  const hiddenLayers = opts.hiddenLayers || null;
  const isThumb = Boolean(opts.isThumb);
  const selectedPanelId = opts.selectedPanelId || null;

  // Đổi tọa độ CNC (gốc 0,0 ở góc trái-dưới, Y hướng lên) -> tọa độ Canvas (Y hướng xuống)
  const tx = (x) => originX + x * scale;
  const ty = (y) => originY + (sh - y) * scale;

  // 1. Nền & Viền khổ ván 1220×2440 (_ABF_SHEET_BORDER)
  ctx.fillStyle = sheet.isFlipSheet ? '#f0f9ff' : '#ffffff';
  ctx.fillRect(tx(0), ty(sh), sw * scale, sh * scale);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = isThumb ? 1.0 : 1.3;
  ctx.strokeRect(tx(0), ty(sh), sw * scale, sh * scale);

  const showCut = !hiddenLayers || !hiddenLayers.has('_ABF_CUTTING_LINES');
  const shouldCutProfile = sheet.isFlipSheet ? true : !sheet.hasFlipPartner;
  const cutOrderMap = new Map();
  if (!isThumb && opts.showCutOrder && shouldCutProfile) {
    for (const entry of computeSheetCutOrder(sheet)) {
      cutOrderMap.set(entry.idx, entry);
    }
  }

  // 2. Các tấm ván & chi tiết CNC
  const sheetItems = sheet.items || [];
  for (let itemIdx = 0; itemIdx < sheetItems.length; itemIdx++) {
    const item = sheetItems[itemIdx];
    const p = item.panel || {};
    const isSelPanel = selectedPanelId != null && p.panelId === selectedPanelId;
    const orderEntry = cutOrderMap.get(itemIdx) || null;

    if (showCut && Array.isArray(item.poly) && item.poly.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(tx(item.poly[0][0]), ty(item.poly[0][1]));
      for (let i = 1; i < item.poly.length; i++) {
        ctx.lineTo(tx(item.poly[i][0]), ty(item.poly[i][1]));
      }
      ctx.closePath();
      ctx.fillStyle = orderEntry?.isManual
        ? 'rgba(124, 58, 237, 0.11)'
        : (isSelPanel ? 'rgba(37, 99, 235, 0.14)' : (sheet.isFlipSheet ? 'rgba(224, 242, 254, 0.72)' : 'rgba(248, 250, 252, 0.92)'));
      ctx.fill();
      ctx.strokeStyle = orderEntry?.isManual
        ? '#7c3aed'
        : (isSelPanel ? '#2563eb' : (sheet.isFlipSheet ? '#0284c7' : '#a16207'));
      ctx.lineWidth = (orderEntry?.isManual || isSelPanel) ? 1.9 : (isThumb ? 0.85 : 1.15);
      ctx.stroke();
    }

    // Mũi tên dán cạnh (_ABF_EDGE_BANDING)
    if (!sheet.isFlipSheet && Array.isArray(item.edgeArrows)) {
      ctx.fillStyle = '#ec4899';
      for (const tri of item.edgeArrows) {
        if (!tri || tri.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(tx(tri[0][0]), ty(tri[0][1]));
        ctx.lineTo(tx(tri[1][0]), ty(tri[1][1]));
        ctx.lineTo(tx(tri[2][0]), ty(tri[2][1]));
        ctx.closePath();
        ctx.fill();
      }
    }

    // Bào rãnh / Zigzag xẻ rãnh (ABF_XE_RANH) / Đường bảo vệ (ABF_BVE)
    for (const g of (item.grooves || [])) {
      const lay = g.layer || 'ABF_RANH';
      if (hiddenLayers && hiddenLayers.has(lay)) continue;
      const rule = state.layerRules[lay];
      const defStrat = (g.isPolyline || g.isCenterline) ? 'on' : 'pocket';
      const gCol = opts.isSimBackground ? '#64748b' : getStrategyColor(rule?.strategy || defStrat);
      if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(tx(g.path2D[0][0]), ty(g.path2D[0][1]));
        for (let i = 1; i < g.path2D.length; i++) ctx.lineTo(tx(g.path2D[i][0]), ty(g.path2D[i][1]));
        ctx.strokeStyle = gCol;
        ctx.lineWidth = isThumb ? 0.65 : 1.1;
        ctx.stroke();
        continue;
      }
      if (!g.poly || g.poly.length < 3) continue;
      if (g.isCenterline && g.poly.length >= 4) {
        const [p0, p1, p2, p3] = g.poly;
        const l01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const l12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const a = l01 >= l12 ? [(p0[0] + p3[0]) * 0.5, (p0[1] + p3[1]) * 0.5] : [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5];
        const b = l01 >= l12 ? [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5] : [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5];
        ctx.beginPath();
        ctx.moveTo(tx(a[0]), ty(a[1]));
        ctx.lineTo(tx(b[0]), ty(b[1]));
        ctx.strokeStyle = gCol;
        ctx.lineWidth = isThumb ? 0.7 : 1.2;
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(tx(g.poly[0][0]), ty(g.poly[0][1]));
      for (let i = 1; i < g.poly.length; i++) ctx.lineTo(tx(g.poly[i][0]), ty(g.poly[i][1]));
      ctx.closePath();
      ctx.fillStyle = `${gCol}28`;
      ctx.fill();
      ctx.strokeStyle = gCol;
      ctx.lineWidth = isThumb ? 0.7 : 1.2;
      ctx.stroke();
    }

    // Mộng âm Chân Chó (ABF_CHAN_CHO) -> cùng màu kiểu cắt (Hạ nền = tím #9333ea)
    if (!hiddenLayers || !hiddenLayers.has('ABF_CHAN_CHO')) {
      const mCol = getStrategyColor(state.layerRules.ABF_CHAN_CHO?.strategy || 'pocket');
      for (const mt of (item.mortises || [])) {
        if (!mt.poly || mt.poly.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(tx(mt.poly[0][0]), ty(mt.poly[0][1]));
        for (let i = 1; i < mt.poly.length; i++) ctx.lineTo(tx(mt.poly[i][0]), ty(mt.poly[i][1]));
        ctx.closePath();
        ctx.fillStyle = `${mCol}28`;
        ctx.fill();
        ctx.strokeStyle = mCol;
        ctx.lineWidth = isThumb ? 0.7 : 1.15;
        ctx.stroke();
      }
    }

    // Lỗ Cam / Chốt / Bản lề / ABF_KhuDao
    const isSimBg = Boolean(opts.isSimBackground);
    for (const h of (item.holes || [])) {
      const lay = h.tag || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5'))));
      if (hiddenLayers && hiddenLayers.has(lay)) continue;
      const rule = state.layerRules[lay];
      const defStrat = (h.type === 'cam' || h.type === 'hinge_cup') ? 'pocket' : 'drill';
      const hCol = isSimBg ? '#475569' : getStrategyColor(rule?.strategy || defStrat);
      const rPx = Math.max(isThumb ? 1.1 : 1.6, (Number(h.r) || 2.5) * scale);
      ctx.save();
      if (isSimBg) ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(tx(h.x), ty(h.y), rPx, 0, Math.PI * 2);
      ctx.strokeStyle = hCol;
      ctx.lineWidth = isThumb ? 0.7 : (isSimBg ? 1.0 : 1.25);
      ctx.stroke();
      ctx.restore();
    }

    // Nhãn ID & Tên tấm + Vòng tròn số thứ tự cắt (giống N2G)
    const pwPx = (Number(item.w) || 0) * scale;
    const phPx = (Number(item.h) || 0) * scale;
    const cx = tx(item.x + item.w * 0.5);
    const cy = ty(item.y + item.h * 0.5);
    if (pwPx >= 18 && phPx >= 14) {
      ctx.save();
      ctx.translate(cx, cy);
      if (phPx > pwPx * 1.4) ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#475569';
      const fontSize = Math.max(7.5, Math.min(isThumb ? 9.5 : 12.5, Math.min(pwPx, phPx) * 0.17));
      ctx.font = `700 ${fontSize}px ${getAppFontStack()}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lbl = isThumb ? `#${p.panelId ?? ''}` : `◇${p.panelId ?? ''}  ${p.name || ''}`;
      ctx.fillText(lbl, 0, orderEntry ? 12 : 0, Math.max(16, Math.max(pwPx, phPx) - 10));
      ctx.restore();
    }

    if (orderEntry && Math.min(pwPx, phPx) >= 14) {
      const rBadge = Math.max(8, Math.min(13, Math.min(pwPx, phPx) * 0.22));
      const bx = cx;
      const by = cy - (phPx >= 42 ? 12 : 0);
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, rBadge, 0, Math.PI * 2);
      ctx.fillStyle = orderEntry.isManual ? '#7c3aed' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = orderEntry.isManual ? 2 : 1.6;
      ctx.strokeStyle = orderEntry.isManual ? '#ffffff' : '#64748b';
      ctx.stroke();
      ctx.fillStyle = orderEntry.isManual ? '#ffffff' : '#334155';
      ctx.font = `800 ${Math.max(9, Math.round(rBadge * 1.05))}px ${getAppFontStack()}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(orderEntry.orderNum), bx, by + 0.5);
      ctx.restore();
    }
  }
}

// =========================================================================
// RENDER MÀN HÌNH 1: LƯỚI TỜ VÁN + CỘT LAYERS
// =========================================================================
function renderGridView() {
  // 1. Cột Layers trái
  const layers = collectLayersFromSheets(state.sheets, state.layerRules);
  const layListEl = document.getElementById('grid-layer-list');
  if (layers.length === 0) {
    layListEl.innerHTML = '<div style="font-size:11.5px;color:#94a3b8;padding:8px 4px;">Chưa có dữ liệu Layer gia công.</div>';
  } else {
    layListEl.innerHTML = layers.map((l) => {
      const rule = state.layerRules[l.name] || l;
      const tool = resolveToolByNumber(rule.toolNum, state.tools, state.cfg);
      const depthTxt = rule.through ? 'Xuyên' : `${rule.depthMm}mm`;
      const stratCol = getStrategyColor(rule.strategy || l.strategy || 'pocket');
      return `
        <div class="nc-layer-row ${rule.enabled === false ? 'disabled' : ''}" data-edit-layer="${l.name.replace(/"/g, '&quot;')}" title="Click để gán Dao vật lý &amp; độ sâu cho ${l.name}">
          <span class="nc-dot" style="background:${stratCol};"></span>
          <span class="nc-layer-name">${l.name}</span>
          <span class="nc-pill tool">T${tool.number}•Ø${tool.diaMm}</span>
          <span class="nc-pill">${depthTxt}</span>
          <span class="nc-chev">›</span>
        </div>
      `;
    }).join('');

    layListEl.querySelectorAll('[data-edit-layer]').forEach((row) => {
      row.addEventListener('click', () => openLayerRuleModal(row.dataset.editLayer));
    });
  }

  document.getElementById('grid-noncut-list').innerHTML = NON_CUTTING_LAYERS.map((nc) => `
    <div class="nc-layer-row" style="cursor:default;">
      <span class="nc-dot" style="background:${nc.color};"></span>
      <span class="nc-layer-name" style="color:#64748b;font-weight:500;">${nc.name}</span>
    </div>
  `).join('');

  // 2. Post-Processor dropdown trên toolbar lưới
  const postSel = document.getElementById('sel-active-post');
  const activePost = getActivePost();
  postSel.innerHTML = state.posts.map((p) => `
    <option value="${p.id.replace(/"/g, '&quot;')}" ${p.id === activePost.id ? 'selected' : ''}>${p.name}</option>
  `).join('');

  // 3. Checkbox Chọn tất cả
  const chkAll = document.getElementById('chk-select-all');
  chkAll.checked = state.sheets.length > 0 && state.selectedSheetIndices.size === state.sheets.length;
  document.getElementById('lbl-selected-count').textContent = `(${state.selectedSheetIndices.size} / ${state.sheets.length} tấm)`;

  // 4. Lưới thẻ Tấm ván
  const gridEl = document.getElementById('sheets-grid');
  if (state.sheets.length === 0) {
    gridEl.innerHTML = `
      <div class="nc-empty-box">
        <div style="font-size:15px;font-weight:700;color:#334155;margin-bottom:6px;">Chưa có tấm ván Nesting nào từ MiniDraw</div>
        <div style="margin-bottom:14px;">Hãy dựng tủ &amp; gắn tem trong MiniDraw rồi bấm <b>Đồng bộ từ MiniDraw</b> ở góc trên phải.</div>
        <button id="btn-empty-sync" class="nc-btn primary">🔄 Đồng bộ &amp; Nesting ngay</button>
      </div>
    `;
    gridEl.querySelector('#btn-empty-sync')?.addEventListener('click', () => syncSheetsFromMiniDraw(false));
  } else {
    gridEl.innerHTML = state.sheets.map((sh, idx) => {
      const checked = state.selectedSheetIndices.has(idx);
      const fname = getSheetFileName(sh, idx);
      const sheetNoStr = `SHEET-${String(sh.sheetId || (idx + 1)).padStart(2, '0')}`;
      const matLine = `${sheetNoStr} • ${sh.materialName || sh.tag || 'VAN'} • ${sh.thkMm || 17.5}mm`;
      const partsCnt = (sh.items || []).length;
      return `
        <div class="nc-sheet-card ${checked ? '' : 'unchecked'}" data-sheet-card="${idx}">
          <div class="nc-sc-head">
            <div class="nc-sc-head-info">
              <div class="nc-sc-title" title="${fname.replace(/"/g, '&quot;')}">${fname}</div>
              <div class="nc-sc-sub" title="${matLine.replace(/"/g, '&quot;')} • ${partsCnt} chi tiết">${matLine} • ${partsCnt} chi tiết</div>
            </div>
            <span class="nc-sc-badge ${sh.isFlipSheet ? 'flip' : ''}">${sh.isFlipSheet ? 'MẶT 2' : `${sh.efficiencyPct || 0}%`}</span>
          </div>
          <div class="nc-sc-preview" data-open-detail="${idx}" title="Click chuột trái để mở chi tiết Bản vẽ, Mô phỏng &amp; Đường dao">
            <canvas data-thumb-idx="${idx}"></canvas>
            <span class="nc-sc-hover-tip">🔍 Click xem Bản vẽ &amp; Mô phỏng dao</span>
          </div>
          <div class="nc-sc-foot">
            <button class="nc-btn sm" data-open-detail="${idx}">🔍 Chi tiết</button>
            <label class="nc-sc-chk">
              <input type="checkbox" data-chk-sheet="${idx}" ${checked ? 'checked' : ''} />
              <span>Xuất G-Code</span>
            </label>
          </div>
        </div>
      `;
    }).join('');

    // Vẽ thumbnail HiDPI cho từng tờ ván
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    gridEl.querySelectorAll('canvas[data-thumb-idx]').forEach((cv) => {
      const idx = parseInt(cv.dataset.thumbIdx, 10);
      const sh = state.sheets[idx];
      if (!sh) return;
      const rect = cv.getBoundingClientRect();
      const w = Math.max(160, Math.floor(rect.width || 195));
      const h = Math.max(210, Math.floor(rect.height || 234));
      cv.width = Math.floor(w * dpr);
      cv.height = Math.floor(h * dpr);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const sw = Number(sh.sheetW) || 1220;
      const shH = Number(sh.sheetH) || 2440;
      const sc = Math.min((w - 10) / sw, (h - 10) / shH);
      const ox = (w - sw * sc) * 0.5;
      const oy = (h - shH * sc) * 0.5;
      drawSheet2D(ctx, sh, ox, oy, sc, { isThumb: true });
    });

    gridEl.querySelectorAll('[data-open-detail]').forEach((el) => {
      el.addEventListener('click', () => openSheetDetail(parseInt(el.dataset.openDetail, 10)));
    });
    gridEl.querySelectorAll('input[data-chk-sheet]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const idx = parseInt(chk.dataset.chkSheet, 10);
        if (chk.checked) state.selectedSheetIndices.add(idx);
        else state.selectedSheetIndices.delete(idx);
        updateGridSelectionUi();
      });
    });
  }

  updateGridSelectionUi();
}

function updateGridSelectionUi() {
  const selCnt = state.selectedSheetIndices.size;
  const totCnt = state.sheets.length;
  const totPanels = state.sheets.reduce((acc, s) => acc + (s.isFlipSheet ? 0 : (s.items?.length || 0)), 0);
  const post = getActivePost();
  document.getElementById('chk-select-all').checked = totCnt > 0 && selCnt === totCnt;
  document.getElementById('lbl-selected-count').textContent = `(${selCnt} / ${totCnt} tấm)`;

  document.querySelectorAll('.nc-sheet-card[data-sheet-card]').forEach((card) => {
    const idx = parseInt(card.dataset.sheetCard, 10);
    card.classList.toggle('unchecked', !state.selectedSheetIndices.has(idx));
  });

  document.getElementById('footer-summary').textContent =
    `Tổng: ${totCnt} tấm ván (${totPanels} chi tiết) • Post: ${post.name} • Gốc Z=0: ${state.cfg.zZeroMode === 'bed' ? 'Mặt bàn máy' : 'Mặt trên phôi'}`;
  const expBtn = document.getElementById('btn-export-all-nc');
  expBtn.textContent = `▶ Xuất G-Code (${selCnt} file ${post.ext || '.nc'})`;
  expBtn.disabled = selCnt === 0;
}

// =========================================================================
// MÀN HÌNH 2: CHI TIẾT TỜ VÁN (3 TAB: BẢN VẼ | MÔ PHỎNG | ĐƯỜNG DAO)
// =========================================================================
function openSheetDetail(sheetIdx, tab = 'cad') {
  if (!state.sheets[sheetIdx]) return;
  stopSimulation();
  state.view = 'detail';
  state.activeSheetIdx = sheetIdx;
  state.detailTab = tab === 'layers' ? 'sim' : tab;
  state.selectedPanelId = null;
  state.hiddenOpIds.clear();
  state.hiddenDetailLayers.clear();

  activateMainView('detail', 'grid');

  rebuildActiveSheetSimulationData();
  renderDetailChrome();
  fitDetailCanvas();
  renderDetailRightPanel();
  drawDetailCanvas();
}

function backToGridView() {
  activateMainView('grid', 'grid');
  renderGridView();
}

// =========================================================================
// MÀN HÌNH 3: TAB CẤU HÌNH DAO (LAYER -> QUY TẮC GIA CÔNG KIỂU N2G)
// =========================================================================
function openToolConfigView() {
  ensureToolProfilesInitialized();
  activateMainView('toolconfig', 'toolconfig');
  renderToolConfigView();
}

// =========================================================================
// MÀN HÌNH 4: TAB LỊCH SỬ GIA CÔNG (XUẤT LẠI / XEM / MỞ THƯ MỤC / CHỌN XÓA)
// =========================================================================
function openHistoryView() {
  activateMainView('history', 'history');
  renderHistoryView();
}

function renderHistoryView() {
  const listEl = document.getElementById('hist-list');
  const subEl = document.getElementById('hist-subtitle');
  const chkAll = document.getElementById('chk-hist-all');
  const delSelBtn = document.getElementById('btn-hist-del-selected');
  if (!listEl) return;

  // Dọn các id đã xóa khỏi selectedHistoryIds
  const validIds = new Set(state.history.map((h) => h.id));
  for (const id of Array.from(state.selectedHistoryIds)) {
    if (!validIds.has(id)) state.selectedHistoryIds.delete(id);
  }

  const total = state.history.length;
  const selCnt = state.selectedHistoryIds.size;
  if (subEl) subEl.textContent = `${total} bản ghi`;
  if (chkAll) {
    chkAll.checked = total > 0 && selCnt === total;
    chkAll.indeterminate = selCnt > 0 && selCnt < total;
  }
  if (delSelBtn) {
    delSelBtn.style.display = selCnt > 0 ? 'inline-flex' : 'none';
    delSelBtn.textContent = `🗑 Xóa đã chọn (${selCnt})`;
  }

  if (total === 0) {
    listEl.innerHTML = `<div class="nc-hist-empty">Chưa có lịch sử xuất G-Code nào.<br/>Mỗi khi bạn bấm <b>Xuất G-Code</b>, thông tin dự án và đường dẫn thư mục chứa file <b>.nc</b> sẽ tự động được lưu tại đây.</div>`;
    return;
  }

  listEl.innerHTML = state.history.map((h) => {
    const isSel = state.selectedHistoryIds.has(h.id);
    return `
      <div class="nc-hist-card ${isSel ? 'selected' : ''}" data-hist-id="${h.id}">
        <div class="nc-hist-info">
          <div class="nc-hist-name">${h.projectName || 'MiniDraw'}</div>
          <div class="nc-hist-meta">
            <span>🕒 ${h.timeStr || ''}</span>
            <span>• ${h.sheetCount || 0} tấm</span>
            <span>• ${h.partCount || 0} chi tiết</span>
          </div>
          <div class="nc-hist-dir" title="${h.outputDir || ''}">
            🔧 ${h.profileName || 'Mặc định xưởng'} &nbsp;•&nbsp; ${h.postName || ''}
            ${h.outputDir ? ` &nbsp;•&nbsp; 📁 ${h.outputDir}` : ''}
          </div>
        </div>
        <div class="nc-hist-btns">
          <button class="nc-btn primary sm" data-hist-act="reexport" type="button" title="Xuất lại bộ file .nc của lần gia công này">▶ Xuất lại</button>
          <button class="nc-btn sm" data-hist-act="view" type="button" title="Mở lại các tấm của bản ghi này để xem bản vẽ &amp; mô phỏng">👁 Xem</button>
          <button class="nc-hist-icon-btn" data-hist-act="open-dir" type="button" title="Mở trực tiếp thư mục chứa file .nc" ${h.outputDir ? '' : 'disabled'}>📂</button>
          <button class="nc-hist-icon-btn del" data-hist-act="delete" type="button" title="Xóa bản ghi này">🗑</button>
          <input class="nc-hist-chk" type="checkbox" data-hist-chk="${h.id}" ${isSel ? 'checked' : ''} title="Tích chọn để xóa nhiều bản ghi" />
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.nc-hist-card[data-hist-id]').forEach((card) => {
    const id = card.dataset.histId;
    const entry = state.history.find((h) => h.id === id);
    if (!entry) return;

    card.querySelector('[data-hist-chk]')?.addEventListener('change', (e) => {
      if (e.target.checked) state.selectedHistoryIds.add(id);
      else state.selectedHistoryIds.delete(id);
      renderHistoryView();
    });

    card.querySelector('[data-hist-act="open-dir"]')?.addEventListener('click', async () => {
      if (!entry.outputDir) return;
      if (api && typeof api.openFolder === 'function') {
        const res = await api.openFolder(entry.outputDir);
        if (res && !res.ok) showToast(`Không mở được thư mục: ${res.error || ''}`);
      }
    });

    card.querySelector('[data-hist-act="delete"]')?.addEventListener('click', () => {
      state.history = state.history.filter((h) => h.id !== id);
      state.selectedHistoryIds.delete(id);
      saveHistoryToDisk();
      renderHistoryView();
      showToast('Đã xóa bản ghi lịch sử.');
    });

    card.querySelector('[data-hist-act="view"]')?.addEventListener('click', () => {
      if (!Array.isArray(entry.sheets) || entry.sheets.length === 0) {
        showToast('Bản ghi này không có dữ liệu tấm để xem lại.');
        return;
      }
      state.sheets = JSON.parse(JSON.stringify(entry.sheets));
      state.projectName = entry.projectName || 'MiniDraw';
      state.selectedSheetIndices = new Set(state.sheets.map((_, i) => i));
      state.activeSheetIdx = 0;
      backToGridView();
      showToast(`✔ Đã nạp lại "${entry.projectName}" (${entry.sheets.length} tấm) từ lịch sử.`);
    });

    card.querySelector('[data-hist-act="reexport"]')?.addEventListener('click', async () => {
      if (!Array.isArray(entry.sheets) || entry.sheets.length === 0) {
        showToast('Bản ghi này không có dữ liệu tấm để xuất lại.');
        return;
      }
      const post = state.posts.find((p) => p.id === entry.postId) || getActivePost();
      const names = computeSheetFileNames(entry.sheets, state.cfg.namingMode, post.ext || '.nc', {
        ...state.cfg,
        projectName: entry.projectName,
      });
      const built = buildAllSheetsNC({ sheets: entry.sheets }, post, state.cfg, state.tools, state.layerRules).map((item, k) => ({
        name: computeSheetRelativePath(item.sheet, names[k] || item.name, state.cfg),
        content: item.content,
      }));
      if (api && typeof api.saveMultipleFiles === 'function') {
        const res = await api.saveMultipleFiles(built, `Xuất lại ${built.length} file G-Code (${entry.projectName})`);
        if (res && !res.canceled) {
          recordExportHistory({
            projectName: entry.projectName,
            sheets: entry.sheets,
            postName: post.name,
            postId: post.id,
            profileName: getActiveToolProfile()?.name,
            outputDir: res.dirPath || '',
            fileNames: built.map((b) => b.name),
          });
          showToast(`✔ Đã xuất lại ${res.count} file ${post.ext || '.nc'} vào ${res.dirPath}`);
        }
      }
    });
  });
}

function renderToolConfigView() {
  const prof = getActiveToolProfile();
  if (!prof) return;

  // 1. Sidebar bộ cấu hình
  const profListEl = document.getElementById('tc-profile-list');
  if (profListEl) {
    profListEl.innerHTML = state.toolProfiles.map((p) => {
      const isAct = p.id === prof.id;
      const cnt = Array.isArray(p.rows) ? p.rows.length : 0;
      return `
        <button class="nc-tc-prof-item ${isAct ? 'active' : ''}" data-tc-prof="${p.id}" type="button">
          <span class="nc-tc-prof-dot"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${p.name}</span>
          <span class="nc-tc-prof-cnt">${cnt}</span>
        </button>
      `;
    }).join('');
    profListEl.querySelectorAll('[data-tc-prof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeToolProfileId = btn.dataset.tcProf;
        const nextProf = getActiveToolProfile();
        if (nextProf) {
          state.layerRules = rowsToRulesObj(nextProf.rows);
          savePersistedConfig();
        }
        renderToolConfigView();
      });
    });
  }

  const titleEl = document.getElementById('tc-active-profile-name');
  if (titleEl) titleEl.textContent = prof.name;
  const delBtn = document.getElementById('btn-tc-del-profile');
  if (delBtn) delBtn.disabled = state.toolProfiles.length <= 1;

  // 2. Bảng quy tắc Layer -> Dao cắt
  const tbody = document.getElementById('tc-rules-tbody');
  if (!tbody) return;
  const q = String(state.tcSearch || '').trim().toLowerCase();
  const rows = Array.isArray(prof.rows) ? prof.rows : [];
  const toolOptsHtml = (selNum) => state.tools.map((t) =>
    `<option value="${t.number}" ${Number(selNum) === Number(t.number) ? 'selected' : ''}>T${t.number} — ${t.name} (Ø${t.diaMm})</option>`
  ).join('');
  const stratOpts = STRATEGY_OPTIONS.map((o) => [o.value, o.label]);

  tbody.innerHTML = rows.map((row, idx) => {
    if (q && !String(row.layer || '').toLowerCase().includes(q) && !String(row.label || '').toLowerCase().includes(q)) {
      return '';
    }
    const baseTool = resolveToolByNumber(row.toolNum, state.tools, state.cfg);
    return `
      <tr class="${row.enabled === false ? 'tc-disabled' : ''}" data-tc-idx="${idx}" draggable="true">
        <td style="text-align:center;">
          <span class="nc-tc-drag-handle" title="Kéo thả để đổi thứ tự ưu tiên">⋮⋮ ${idx + 1}</span>
        </td>
        <td>
          <div class="nc-tc-act-cell">
            <button class="nc-tc-toggle ${row.enabled !== false ? 'on' : ''}" data-tc-act="toggle" type="button" title="Bật / Tắt gia công layer này">✓</button>
            <button class="nc-tc-del" data-tc-act="del" type="button" title="Xóa dòng này">✕</button>
          </div>
        </td>
        <td>
          <input class="nc-tc-inp" data-tc-field="layer" list="tc-layer-suggestions" value="${String(row.layer || '').replace(/"/g, '&quot;')}" placeholder="VD: ABF_CAM_D16" />
        </td>
        <td>
          <select class="nc-tc-inp" data-tc-field="toolNum">${toolOptsHtml(row.toolNum)}</select>
        </td>
        <td>
          <select class="nc-tc-inp" data-tc-field="strategy">
            ${stratOpts.map(([v, l]) => `<option value="${v}" ${row.strategy === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </td>
        <td>
          ${(() => {
            const dirOpts = getCutDirectionOptions(row.strategy);
            if (dirOpts.length === 0) return '<span style="color:#94a3b8;font-size:11px;display:block;text-align:center;">—</span>';
            const curDir = normalizeCutDirection(row.strategy, row.cutDir);
            return `<select class="nc-tc-inp" data-tc-field="cutDir">${dirOpts.map((o) => `<option value="${o.value}" ${curDir === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}</select>`;
          })()}
        </td>
        <td style="text-align:center;">
          <input type="checkbox" data-tc-field="through" ${row.through ? 'checked' : ''} />
        </td>
        <td>
          <input class="nc-tc-inp" type="text" data-tc-field="depthExpr" value="${formatDepthSpecForUi(row, state.cfg.cutExtraThroughMm ?? 0.05).replace(/"/g, '&quot;')}" placeholder="12.5 | Z+0.1 | Z-1" title="Nhập số mm (VD: 12.5) hoặc công thức mặt bàn: Z+1 (xuyên bàn 1mm), Z-1 (cách bàn 1mm)" />
        </td>
        <td>
          <input class="nc-tc-inp" type="number" step="1" min="1" max="5" data-tc-field="passes" value="${row.passes || 1}" />
        </td>
        <td>
          <input class="nc-tc-inp" type="number" step="500" min="0" data-tc-field="rpm" value="${row.rpm || ''}" placeholder="${baseTool.rpm}" />
        </td>
        <td>
          <input class="nc-tc-inp" type="number" step="500" min="0" data-tc-field="feed" value="${row.feed || ''}" placeholder="${baseTool.feed}" />
        </td>
        <td>
          <input class="nc-tc-inp" type="number" step="500" min="0" data-tc-field="plunge" value="${row.plunge || ''}" placeholder="${baseTool.plunge}" />
        </td>
      </tr>
    `;
  }).join('');

  // Sự kiện chỉnh sửa & kéo thả từng dòng
  let dragFromIdx = -1;
  tbody.querySelectorAll('tr[data-tc-idx]').forEach((tr) => {
    const idx = parseInt(tr.dataset.tcIdx, 10);
    const row = prof.rows[idx];
    if (!row) return;

    tr.querySelector('[data-tc-act="toggle"]')?.addEventListener('click', () => {
      row.enabled = row.enabled === false;
      renderToolConfigView();
    });
    tr.querySelector('[data-tc-act="del"]')?.addEventListener('click', () => {
      prof.rows.splice(idx, 1);
      renderToolConfigView();
    });
    tr.querySelectorAll('[data-tc-field]').forEach((inp) => {
      const f = inp.dataset.tcField;
      const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        if (f === 'through') {
          row.through = inp.checked;
          const extra = Number(state.cfg.cutExtraThroughMm) || 0.05;
          row.depthExpr = inp.checked ? `Z+${extra}` : String(row.depthMm || 9);
          const depthInp = tr.querySelector('[data-tc-field="depthExpr"]');
          if (depthInp) depthInp.value = row.depthExpr;
        } else if (f === 'strategy') {
          row.strategy = inp.value;
          row.cutDir = normalizeCutDirection(row.strategy, row.cutDir);
          renderToolConfigView();
        } else if (f === 'cutDir') {
          row.cutDir = inp.value;
        } else if (f === 'toolNum') {
          row.toolNum = parseInt(inp.value, 10) || 4;
          renderToolConfigView();
        } else if (f === 'passes') {
          row.passes = Math.max(1, Math.min(5, parseInt(inp.value, 10) || 1));
        } else if (f === 'depthExpr') {
          const val = String(inp.value || '').trim();
          row.depthExpr = val;
          const isZPlus = /^z\s*(\+\s*\d*(?:\.\d+)?)?$/i.test(val.replace(/,/g, '.'));
          const isZMinus = /^z\s*-\s*\d+(?:\.\d+)?$/i.test(val.replace(/,/g, '.'));
          if (isZPlus) {
            row.through = true;
          } else if (isZMinus) {
            row.through = false;
          } else {
            const num = parseFloat(val.replace(/,/g, '.'));
            if (Number.isFinite(num) && num >= 0) {
              row.depthMm = num;
              row.through = false;
            }
          }
          const thruChk = tr.querySelector('[data-tc-field="through"]');
          if (thruChk) thruChk.checked = Boolean(row.through);
        } else if (f === 'rpm' || f === 'feed' || f === 'plunge') {
          row[f] = Number(inp.value) > 0 ? Number(inp.value) : '';
        } else {
          row[f] = inp.value;
        }
      });
    });

    tr.addEventListener('dragstart', (e) => {
      dragFromIdx = idx;
      e.dataTransfer.effectAllowed = 'move';
    });
    tr.addEventListener('dragover', (e) => {
      e.preventDefault();
      tr.classList.add('tc-drag-over');
    });
    tr.addEventListener('dragleave', () => tr.classList.remove('tc-drag-over'));
    tr.addEventListener('drop', (e) => {
      e.preventDefault();
      tr.classList.remove('tc-drag-over');
      if (dragFromIdx < 0 || dragFromIdx === idx) return;
      const [moved] = prof.rows.splice(dragFromIdx, 1);
      prof.rows.splice(idx, 0, moved);
      dragFromIdx = -1;
      renderToolConfigView();
    });
  });

  const enabledCnt = rows.filter((r) => r.enabled !== false).length;
  const footEl = document.getElementById('tc-footer-info');
  if (footEl) {
    footEl.textContent = `Bộ "${prof.name}": ${enabledCnt} / ${rows.length} dòng layer đang bật • Kéo thả cột STT để đổi thứ tự ưu tiên gia công`;
  }
}

function rebuildActiveSheetSimulationData() {
  const sheet = state.sheets[state.activeSheetIdx];
  if (!sheet) {
    state.simData = null;
    return;
  }
  const post = getActivePost();
  const { gcode, opSpans } = buildSheetNCWithMeta(sheet, post, state.cfg, state.tools, state.layerRules);
  const parsed = parseGcodeToSimSegments(gcode, opSpans, post.safe_z ?? 40);

  // Tính mảng độ dài cộng dồn để scrubber & animation mượt 60fps
  let cum = 0;
  for (const seg of parsed.segments) {
    seg.cumStart = cum;
    cum += Math.max(0.5, seg.dist);
    seg.cumEnd = cum;
  }
  state.simData = {
    gcode,
    opSpans,
    ...parsed,
    totalDist: Math.max(1, cum),
  };
  state.simProgress = 1.0;
}

function renderDetailChrome() {
  const sh = state.sheets[state.activeSheetIdx];
  if (!sh) return;
  const fname = getSheetFileName(sh, state.activeSheetIdx);
  document.getElementById('detail-sheet-title').textContent = fname;
  document.getElementById('detail-sheet-meta').textContent =
    `${sh.tag || 'VAN'} • ${sh.thkMm || 17.5}mm (${sh.sheetW || 1220}×${sh.sheetH || 2440}) • ${(sh.items || []).length} chi tiết${sh.isFlipSheet ? ' • MẶT 2 (LẬT)' : ''}`;

  document.getElementById('sim-legend-bar').style.display = state.detailTab === 'sim' ? 'flex' : 'none';
  document.getElementById('detail-dro').style.display = state.detailTab === 'sim' ? 'block' : 'none';

  document.querySelectorAll('.nc-dtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.dtab === state.detailTab);
  });

  // Cột trái: Danh sách toàn bộ tấm ván (tự scale chiều rộng theo độ dài tên tấm, không chồng chéo)
  const listEl = document.getElementById('detail-sheet-list');
  listEl.innerHTML = state.sheets.map((s, idx) => {
    const labelName = getSheetFileName(s, idx);
    return `
    <button class="nc-ds-item ${idx === state.activeSheetIdx ? 'active' : ''}" data-jump-sheet="${idx}" title="${labelName.replace(/"/g, '&quot;')}">
      <span class="nc-ds-name">${labelName}</span>
      <small class="nc-ds-cnt">${(s.items || []).length} chi tiết</small>
    </button>
  `;
  }).join('');
  listEl.querySelectorAll('[data-jump-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => openSheetDetail(parseInt(btn.dataset.jumpSheet, 10), state.detailTab));
  });
}

function toggleManualCutOrder(sheet, itemKey) {
  if (!sheet || !itemKey) return;
  if (!Array.isArray(sheet.manualCutOrder)) sheet.manualCutOrder = [];
  const pos = sheet.manualCutOrder.indexOf(itemKey);
  if (pos >= 0) {
    sheet.manualCutOrder.splice(pos, 1);
  } else {
    sheet.manualCutOrder.push(itemKey);
  }
  rebuildActiveSheetSimulationData();
  renderDetailRightPanel();
  drawDetailCanvas();
}

function resetManualCutOrder(sheet) {
  if (!sheet) return;
  sheet.manualCutOrder = [];
  rebuildActiveSheetSimulationData();
  renderDetailRightPanel();
  drawDetailCanvas();
}

function renderDetailRightPanel() {
  const panelEl = document.getElementById('detail-right-panel');
  const sh = state.sheets[state.activeSheetIdx];
  if (!sh || !panelEl) return;

  panelEl.classList.toggle('is-sim', state.detailTab === 'sim');

  if (state.detailTab === 'cad') {
    const shouldCutProfile = sh.isFlipSheet ? true : !sh.hasFlipPartner;
    const cutList = computeSheetCutOrder(sh);
    const manualCount = cutList.filter((e) => e.isManual).length;
    panelEl.innerHTML = `
      <div class="nc-rp-sec">
        <div class="nc-rp-title" style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span>Thứ tự cắt <small style="font-weight:600;color:#64748b;">(${cutList.length})</small></span>
          ${shouldCutProfile ? `
            <button id="btn-reset-cut-order" class="nc-btn sm ${manualCount > 0 ? 'primary' : ''}" type="button" title="Đưa toàn bộ thứ tự cắt về mặc định (nhỏ trước, lớn sau)">
              ↺ Đặt lại thứ tự
            </button>
          ` : ''}
        </div>
        ${shouldCutProfile ? `
          <div class="nc-cut-hint">
            Mặc định: <b>nhỏ cắt trước → lớn cắt sau</b> (ngoài trước, trong sau).<br/>
            Click vào chi tiết trên bản vẽ hoặc bên dưới để chọn số thứ tự; click lại chi tiết đã chọn để bỏ sắp tay.
          </div>
        ` : `
          <div class="nc-cut-hint warn">
            <b>Mặt 1 (tấm 2 mặt):</b> Chỉ gia công khoan / phay / hạ nền, <b>giữ nguyên khổ ván để lật mặt</b> (không cắt đứt biên dạng). Hãy chuyển sang <b>Mặt 2</b> để sắp thứ tự cắt đứt!
          </div>
        `}
      </div>
      <div class="nc-rp-scroll">
        ${cutList.map((entry) => {
          const it = entry.item;
          const pid = it.panel?.panelId;
          const isManual = entry.isManual;
          return `
            <div class="nc-cut-row ${isManual ? 'is-manual' : ''} ${!shouldCutProfile ? 'is-readonly' : ''}" data-cut-key="${entry.key}" data-cut-pid="${pid ?? ''}">
              <span class="nc-cut-num ${isManual ? 'manual' : ''}">${shouldCutProfile ? entry.orderNum : '—'}</span>
              <div class="nc-cut-meta">
                <div class="nc-cut-name">${it.panel?.name || 'Tam'} <span class="nc-cut-pid">#${pid ?? ''}</span></div>
                <div class="nc-cut-dim">${Math.round(it.w)} × ${Math.round(it.h)} mm${isManual ? ' • <b>Sắp tay</b>' : ''}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    panelEl.querySelector('#btn-reset-cut-order')?.addEventListener('click', () => {
      resetManualCutOrder(sh);
    });
    if (shouldCutProfile) {
      panelEl.querySelectorAll('[data-cut-key]').forEach((el) => {
        el.addEventListener('click', () => {
          toggleManualCutOrder(sh, el.dataset.cutKey);
        });
      });
    }
  } else {
    // Tab 2 hợp nhất: Mô phỏng đường dao + Bảng mã G-Code (.nc)
    const ops = state.simData?.opSpans || [];
    const pct = Math.round(state.simProgress * 100);
    const estMin = state.simData ? `${Math.floor(state.simData.estSeconds / 60)}p ${state.simData.estSeconds % 60}s` : '0s';
    const gcodeLines = (state.simData?.gcode || '').split(/\r?\n/);
    const previewGcode = gcodeLines.slice(0, 320).join('\n') + (gcodeLines.length > 320 ? `\n... (+${gcodeLines.length - 320} dòng nữa)` : '');

    panelEl.innerHTML = `
      <div class="nc-rp-sec">
        <div class="nc-rp-title">Danh sách đường chạy dao <span>~${estMin}</span></div>
        <label class="nc-op-chk" style="margin-bottom:6px;background:#f8fafc;">
          <input id="sim-chk-all" type="checkbox" ${state.hiddenOpIds.size === 0 ? 'checked' : ''} />
          <span>Hiện tất cả đường dao (${ops.length})</span>
        </label>
        <div class="nc-sim-ops-list">
          ${ops.length === 0 ? '<div class="nc-muted-txt" style="padding:6px;">Không có đường dao nào đang bật trên tấm này.</div>' : ops.map((op) => `
            <label class="nc-op-chk">
              <input type="checkbox" data-sim-op="${op.id}" ${state.hiddenOpIds.has(op.id) ? '' : 'checked'} />
              <span class="nc-dot" style="background:${op.color};"></span>
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${op.label}</span>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="nc-sim-controls">
        <div class="nc-rp-title" style="margin-bottom:0;">Điều khiển mô phỏng <span id="sim-pct-lbl">${pct}%</span></div>
        <div class="nc-sim-slider-row">
          <span>Tiến độ</span>
          <input id="sim-scrub" type="range" min="0" max="1000" value="${Math.round(state.simProgress * 1000)}" />
        </div>
        <div class="nc-sim-btns">
          <button id="btn-sim-play" class="nc-btn primary" style="flex:1;">${state.simPlaying ? '⏸ Tạm dừng' : '▶ Chạy mô phỏng'}</button>
          <button id="btn-sim-reset" class="nc-btn" title="Đưa dao về đầu chương trình">↺ Đầu</button>
        </div>
        <div class="nc-sim-slider-row">
          <span>Tốc độ</span>
          <input id="sim-speed" type="range" min="1" max="25" value="${state.simSpeed}" />
          <b id="sim-speed-lbl" style="width:30px;text-align:right;">${state.simSpeed}×</b>
        </div>
      </div>
      <div class="nc-sim-gcode-sec">
        <div class="nc-rp-title" style="margin-bottom:0;">
          <span>Xem trước mã G-Code (${gcodeLines.length} dòng)</span>
          <button id="btn-copy-gcode" class="nc-btn sm" style="height:22px;font-size:10.5px;">📋 Copy</button>
        </div>
        <div class="nc-gcode-box">${previewGcode.replace(/</g, '&lt;')}</div>
      </div>
    `;

    panelEl.querySelector('#sim-chk-all').addEventListener('change', (e) => {
      if (e.target.checked) state.hiddenOpIds.clear();
      else for (const op of ops) state.hiddenOpIds.add(op.id);
      renderDetailRightPanel();
      drawDetailCanvas();
    });
    panelEl.querySelectorAll('[data-sim-op]').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) state.hiddenOpIds.delete(chk.dataset.simOp);
        else state.hiddenOpIds.add(chk.dataset.simOp);
        drawDetailCanvas();
      });
    });
    panelEl.querySelector('#sim-scrub').addEventListener('input', (e) => {
      stopSimulation(false);
      state.simProgress = Number(e.target.value) / 1000;
      const pctEl = document.getElementById('sim-pct-lbl');
      if (pctEl) pctEl.textContent = `${Math.round(state.simProgress * 100)}%`;
      const pBtn = document.getElementById('btn-sim-play');
      if (pBtn) pBtn.textContent = '▶ Chạy mô phỏng';
      drawDetailCanvas();
    });
    panelEl.querySelector('#sim-speed').addEventListener('input', (e) => {
      state.simSpeed = Number(e.target.value) || 6;
      const lbl = document.getElementById('sim-speed-lbl');
      if (lbl) lbl.textContent = `${state.simSpeed}×`;
    });
    panelEl.querySelector('#btn-sim-play').addEventListener('click', () => {
      if (state.simPlaying) {
        stopSimulation(true);
      } else {
        if (state.simProgress >= 0.999) state.simProgress = 0;
        startSimulation();
      }
    });
    panelEl.querySelector('#btn-sim-reset').addEventListener('click', () => {
      stopSimulation(false);
      state.simProgress = 0;
      renderDetailRightPanel();
      drawDetailCanvas();
    });
    panelEl.querySelector('#btn-copy-gcode')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(state.simData?.gcode || '');
      showToast('✔ Đã copy toàn bộ mã G-Code vào Clipboard!');
    });
  }
}

function fitDetailCanvas() {
  const wrap = document.getElementById('detail-canvas-wrap');
  const sh = state.sheets[state.activeSheetIdx];
  if (!wrap || !sh) return;
  const w = Math.max(200, wrap.clientWidth);
  const h = Math.max(200, wrap.clientHeight);
  const sw = Number(sh.sheetW) || 1220;
  const shH = Number(sh.sheetH) || 2440;
  state.zoom = Math.min((w - 60) / sw, (h - 50) / shH);
  state.panX = (w - sw * state.zoom) * 0.5;
  state.panY = (h - shH * state.zoom) * 0.5;
}

function drawDetailCanvas() {
  const cv = document.getElementById('detail-canvas');
  const wrap = document.getElementById('detail-canvas-wrap');
  const sh = state.sheets[state.activeSheetIdx];
  if (!cv || !wrap || !sh) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(100, wrap.clientWidth);
  const h = Math.max(100, wrap.clientHeight);
  if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  const hiddenLayers = state.detailTab === 'layers' ? state.hiddenDetailLayers : null;
  drawSheet2D(ctx, sh, state.panX, state.panY, state.zoom, {
    isThumb: false,
    hiddenLayers,
    showCutOrder: state.detailTab === 'cad',
    selectedPanelId: state.detailTab === 'cad' ? state.selectedPanelId : null,
    isSimBackground: state.detailTab === 'sim',
  });

  // Nếu đang ở Tab 2 (Mô phỏng đường dao) -> vẽ đường chạy dao G-Code thực tế + đầu dao động!
  if (state.detailTab === 'sim' && state.simData) {
    const shH = Number(sh.sheetH) || 2440;
    const tx = (x) => state.panX + x * state.zoom;
    const ty = (y) => state.panY + (shH - y) * state.zoom;
    const maxDist = state.simProgress * state.simData.totalDist;

    let headX = 0, headY = 0, headZ = 40, headTool = 4, headFeed = 0, headLine = 1;

    for (const seg of state.simData.segments) {
      if (state.hiddenOpIds.has(seg.opId)) continue;
      if (seg.cumStart > maxDist) break;

      const frac = seg.cumEnd <= maxDist
        ? 1.0
        : Math.max(0, Math.min(1, (maxDist - seg.cumStart) / Math.max(0.001, seg.cumEnd - seg.cumStart)));
      const ex = seg.x0 + (seg.x1 - seg.x0) * frac;
      const ey = seg.y0 + (seg.y1 - seg.y0) * frac;
      const ez = seg.z0 + (seg.z1 - seg.z0) * frac;

      headX = ex; headY = ey; headZ = ez;
      headTool = seg.tool; headFeed = seg.feed; headLine = seg.lineIdx;

      if (seg.kind === 'rapid') {
        ctx.save();
        ctx.strokeStyle = SIM_EXTRA_COLORS.rapid;
        ctx.lineWidth = 1.0;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(tx(seg.x0), ty(seg.y0));
        ctx.lineTo(tx(ex), ty(ey));
        ctx.stroke();
        ctx.restore();
      } else if (seg.kind === 'plunge') {
        if (seg.strategy === 'drill') {
          // Lỗ khoan (ABF_KM, ABF_CHOT_D5, ABF_KhuDao...) dùng đúng màu Khoan (#0f172a)
          ctx.fillStyle = seg.color || STRATEGY_COLORS.drill;
          ctx.beginPath();
          ctx.arc(tx(ex), ty(ey), Math.max(2.4, Math.min(4.8, 2.6 * state.zoom)), 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Điểm xuống dao (cắt / hạ nền) dùng màu Đỏ tươi (#ef4444)
          ctx.fillStyle = SIM_EXTRA_COLORS.plunge;
          ctx.beginPath();
          ctx.arc(tx(ex), ty(ey), Math.max(1.8, Math.min(3.4, 1.8 * state.zoom)), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (seg.kind === 'cut') {
        ctx.strokeStyle = seg.color || '#16a34a';
        ctx.lineWidth = Math.max(1.25, Math.min(2.6, 1.35 * state.zoom));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx(seg.x0), ty(seg.y0));
        ctx.lineTo(tx(ex), ty(ey));
        ctx.stroke();
      }
    }

    // Vẽ Đầu dao CNC đỏ rực tại vị trí hiện tại
    const hx = tx(headX);
    const hy = ty(headY);
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.beginPath();
    ctx.arc(hx, hy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const dro = document.getElementById('detail-dro');
    if (dro) {
      dro.textContent = `X: ${headX.toFixed(2)}   Y: ${headY.toFixed(2)}   Z: ${headZ.toFixed(2)}  |  T${headTool}  |  F${headFeed}  |  Dòng #${headLine}`;
    }
  }
}

function startSimulation() {
  if (!state.simData) return;
  state.simPlaying = true;
  state.simLastTs = performance.now();
  const pBtn = document.getElementById('btn-sim-play');
  if (pBtn) pBtn.textContent = '⏸ Tạm dừng';

  const tick = (now) => {
    if (!state.simPlaying) return;
    const dt = Math.min(0.08, (now - state.simLastTs) / 1000);
    state.simLastTs = now;

    // Tốc độ tiến độ: ~25 giây ở 1×, tỉ lệ tuyến tính theo thanh tốc độ 1×..25×
    const mmPerSec = (state.simData.totalDist / 26) * state.simSpeed;
    state.simProgress = Math.min(1.0, state.simProgress + (mmPerSec * dt) / state.simData.totalDist);

    const scrub = document.getElementById('sim-scrub');
    const pctEl = document.getElementById('sim-pct-lbl');
    if (scrub) scrub.value = String(Math.round(state.simProgress * 1000));
    if (pctEl) pctEl.textContent = `${Math.round(state.simProgress * 100)}%`;

    drawDetailCanvas();

    if (state.simProgress >= 1.0) {
      stopSimulation(true);
      return;
    }
    state.simRafId = requestAnimationFrame(tick);
  };
  state.simRafId = requestAnimationFrame(tick);
}

function stopSimulation(updateBtn = true) {
  state.simPlaying = false;
  if (state.simRafId) {
    cancelAnimationFrame(state.simRafId);
    state.simRafId = null;
  }
  if (updateBtn) {
    const pBtn = document.getElementById('btn-sim-play');
    if (pBtn) pBtn.textContent = '▶ Chạy mô phỏng';
  }
}

// =========================================================================
// MODAL 1: BẢNG KHAI BÁO DAO VẬT LÝ (TRÊN MÁY)
// =========================================================================
function activateMainView(viewId, navKey) {
  stopSimulation();
  state.view = viewId;
  ['view-grid', 'view-detail', 'view-toolconfig', 'view-history', 'view-tools', 'view-posts', 'view-settings'].forEach((id) => {
    document.getElementById(id)?.classList.toggle('active', id === `view-${viewId}`);
  });
  document.querySelectorAll('.nc-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === navKey));
}

function openToolsModal() {
  renderToolsTable();
  activateMainView('tools', 'tools');
}

function renderToolsTable() {
  const tb = document.getElementById('tools-tbody');
  tb.innerHTML = state.tools.map((t, i) => `
    <tr data-tidx="${i}" draggable="true">
      <td style="text-align:center;">
        <span class="nc-drag-cell" title="Kéo thả để thay đổi thứ tự dao">
          <span class="nc-drag-grip">⋮⋮</span>
          <span>${i + 1}</span>
        </span>
      </td>
      <td><input type="text" data-tf="name" value="${(t.name || '').replace(/"/g, '&quot;')}" /></td>
      <td><input type="number" data-tf="number" min="1" max="99" value="${t.number}" /></td>
      <td>
        <select data-tf="type">
          <option value="endmill" ${t.type === 'endmill' ? 'selected' : ''}>Dao cắt</option>
          <option value="mill" ${t.type === 'mill' ? 'selected' : ''}>Dao phay</option>
          <option value="drill" ${t.type === 'drill' ? 'selected' : ''}>Dao khoan</option>
          <option value="vbit" ${t.type === 'vbit' ? 'selected' : ''}>Dao chữ V</option>
        </select>
      </td>
      <td><input type="number" data-tf="diaMm" step="0.5" min="1" value="${t.diaMm}" /></td>
      <td><input type="number" data-tf="stepoverPct" step="5" min="10" max="100" value="${t.stepoverPct ?? 50}" /></td>
      <td><input type="number" data-tf="passDepthMm" step="1" min="1" value="${t.passDepthMm ?? t.stepdownMm ?? 20}" /></td>
      <td><input type="number" data-tf="rpm" step="1000" value="${t.rpm}" /></td>
      <td><input type="number" data-tf="feed" step="1000" value="${t.feed}" /></td>
      <td><input type="number" data-tf="plunge" step="500" value="${t.plunge}" /></td>
      <td><input type="number" data-tf="slowFeed" step="1000" value="${t.slowFeed ?? 6000}" /></td>
      <td style="text-align:center;">
        <div class="nc-tool-actions">
          <button class="nc-icon-btn" data-edit-tool="${i}" title="Chỉnh sửa chi tiết dao">✏️</button>
          <button class="nc-icon-btn danger" data-del-tool="${i}" title="Xóa dao">✕</button>
        </div>
      </td>
    </tr>
  `).join('');

  // Kéo-thả sắp xếp thứ tự dao trực tiếp trên bảng
  let dragFromIdx = null;
  tb.querySelectorAll('tr[data-tidx]').forEach((tr) => {
    tr.addEventListener('dragstart', (e) => {
      if (e.target && ['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) {
        e.preventDefault();
        return;
      }
      dragFromIdx = parseInt(tr.dataset.tidx, 10);
      tr.classList.add('nc-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragFromIdx));
    });
    tr.addEventListener('dragover', (e) => {
      if (dragFromIdx === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = tr.getBoundingClientRect();
      const isTop = (e.clientY - rect.top) < rect.height * 0.5;
      tr.classList.toggle('nc-drag-over-top', isTop);
      tr.classList.toggle('nc-drag-over-bottom', !isTop);
    });
    tr.addEventListener('dragleave', () => {
      tr.classList.remove('nc-drag-over-top', 'nc-drag-over-bottom');
    });
    tr.addEventListener('drop', (e) => {
      if (dragFromIdx === null) return;
      e.preventDefault();
      const targetIdx = parseInt(tr.dataset.tidx, 10);
      const rect = tr.getBoundingClientRect();
      const insertAfter = (e.clientY - rect.top) >= rect.height * 0.5;
      tr.classList.remove('nc-drag-over-top', 'nc-drag-over-bottom');
      if (dragFromIdx === targetIdx) return;

      readToolsTableIntoState();
      const [moved] = state.tools.splice(dragFromIdx, 1);
      let destIdx = targetIdx;
      if (dragFromIdx < targetIdx) destIdx--;
      if (insertAfter) destIdx++;
      destIdx = Math.max(0, Math.min(state.tools.length, destIdx));
      state.tools.splice(destIdx, 0, moved);
      dragFromIdx = null;
      renderToolsTable();
    });
    tr.addEventListener('dragend', () => {
      dragFromIdx = null;
      tb.querySelectorAll('tr').forEach((r) => r.classList.remove('nc-dragging', 'nc-drag-over-top', 'nc-drag-over-bottom'));
    });
  });

  tb.querySelectorAll('[data-edit-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      readToolsTableIntoState();
      openToolDetailModal(parseInt(btn.dataset.editTool, 10));
    });
  });

  tb.querySelectorAll('[data-del-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.tools.length <= 1) {
        showToast('Cần giữ lại ít nhất 1 dao trên máy!');
        return;
      }
      readToolsTableIntoState();
      state.tools.splice(parseInt(btn.dataset.delTool, 10), 1);
      renderToolsTable();
    });
  });
}

function openToolDetailModal(idx) {
  const t = state.tools[idx];
  if (!t) return;
  state.editingToolIdx = idx;
  document.getElementById('te-badge').textContent = `T${t.number} D${t.diaMm}`;
  document.getElementById('te-num').value = t.number;
  document.getElementById('te-name').value = t.name || '';
  document.getElementById('te-dia').value = t.diaMm;
  document.getElementById('te-type').value = t.type || 'endmill';
  document.getElementById('te-stepover').value = t.stepoverPct ?? 50;
  document.getElementById('te-passdepth').value = t.passDepthMm ?? t.stepdownMm ?? 20;
  document.getElementById('te-rpm').value = t.rpm;
  document.getElementById('te-feed').value = t.feed;
  document.getElementById('te-plunge').value = t.plunge;
  document.getElementById('te-spon').value = t.spindleOn || '';
  document.getElementById('te-spoff').value = t.spindleOff || '';
  document.getElementById('te-slowfeed').value = t.slowFeed ?? 6000;
  document.getElementById('te-note').value = t.note || '';
  document.getElementById('modal-tool-edit').style.display = 'flex';
}

function readToolsTableIntoState() {
  const rows = document.querySelectorAll('#tools-tbody tr[data-tidx]');
  const next = [];
  rows.forEach((tr, i) => {
    const old = state.tools[i] || {};
    const g = (f) => tr.querySelector(`[data-tf="${f}"]`)?.value;
    next.push({
      id: old.id || `tool_${Date.now()}_${i}`,
      name: String(g('name') || `Dao T${g('number') || 1}`).trim(),
      number: Math.max(1, parseInt(g('number'), 10) || 1),
      type: g('type') || 'endmill',
      diaMm: Math.max(1, Number(g('diaMm')) || 5),
      stepoverPct: Math.max(10, Math.min(100, Number(g('stepoverPct')) || 50)),
      passDepthMm: Math.max(1, Number(g('passDepthMm')) || 20),
      rpm: Math.max(1000, parseInt(g('rpm'), 10) || 18000),
      feed: Math.max(200, parseInt(g('feed'), 10) || 12000),
      plunge: Math.max(100, parseInt(g('plunge'), 10) || 3000),
      slowFeed: Math.max(200, parseInt(g('slowFeed'), 10) || 6000),
      spindleOn: old.spindleOn || '',
      spindleOff: old.spindleOff || '',
      note: old.note || '',
    });
  });
  state.tools = next;
}

// =========================================================================
// MODAL 2: QUẢN LÝ POST-PROCESSOR MÁY XƯỞNG
// =========================================================================
function openPostsModal() {
  state.editingPostId = getActivePost().id;
  renderPostsModal();
  activateMainView('posts', 'posts');
}

function renderPostsModal() {
  const listEl = document.getElementById('post-list-items');
  listEl.innerHTML = state.posts.map((p) => `
    <button class="nc-post-item ${p.id === state.editingPostId ? 'active' : ''}" data-pick-post="${p.id}">
      ${p.name}
    </button>
  `).join('');
  listEl.querySelectorAll('[data-pick-post]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingPostId = btn.dataset.pickPost;
      renderPostsModal();
    });
  });

  const cur = state.posts.find((p) => p.id === state.editingPostId) || state.posts[0];
  if (!cur) return;
  document.getElementById('pf-name').value = cur.name || '';
  document.getElementById('pf-safez').value = cur.safe_z ?? 40;
  document.getElementById('pf-ext').value = cur.ext || '.nc';
  document.getElementById('pf-spon').value = cur.spindle_on || 'M03';
  document.getElementById('pf-spoff').value = cur.spindle_off || 'M05';
  document.getElementById('pf-cmt').value = cur.comment || 'off';
  document.getElementById('pf-coolon').value = cur.cool_on || '';
  document.getElementById('pf-cooloff').value = cur.cool_off || '';
  document.getElementById('pf-header').value = cur.header || '';
  document.getElementById('pf-tc').value = cur.toolchange || '';
  document.getElementById('pf-footer').value = cur.footer || '';
}

// =========================================================================
// MODAL 3: GÁN DAO CHO LAYER
// =========================================================================
function openLayerRuleModal(layerName) {
  state.editingLayerName = layerName;
  const rule = state.layerRules[layerName] || {
    enabled: true, toolNum: 4, strategy: 'pocket', depthMm: 9, through: false, label: layerName, color: '#16a34a', order: 50,
  };
  document.getElementById('ml-title').textContent = `Cấu hình Layer: ${layerName}`;
  document.getElementById('ml-enabled').checked = rule.enabled !== false;

  const tSel = document.getElementById('ml-tool');
  tSel.innerHTML = state.tools.map((t) => `
    <option value="${t.number}" ${parseInt(t.number, 10) === parseInt(rule.toolNum, 10) ? 'selected' : ''}>
      T${t.number} — ${t.name} (Ø${t.diaMm}mm • F${t.feed})
    </option>
  `).join('');

  const mlStratEl = document.getElementById('ml-strat');
  mlStratEl.innerHTML = STRATEGY_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('');
  mlStratEl.value = (rule.strategy === 'center' ? 'on' : rule.strategy) || 'pocket';

  const syncModalCutDir = (strat, preferredDir) => {
    const dirWrap = document.getElementById('ml-cutdir-wrap');
    const dirSel = document.getElementById('ml-cutdir');
    const opts = getCutDirectionOptions(strat);
    if (!dirWrap || !dirSel) return;
    if (opts.length === 0) {
      dirWrap.style.display = 'none';
      dirSel.innerHTML = '';
    } else {
      dirWrap.style.display = 'block';
      const cur = normalizeCutDirection(strat, preferredDir);
      dirSel.innerHTML = opts.map((o) => `<option value="${o.value}" ${cur === o.value ? 'selected' : ''}>${o.label}</option>`).join('');
    }
  };
  syncModalCutDir(mlStratEl.value, rule.cutDir);
  mlStratEl.onchange = () => syncModalCutDir(mlStratEl.value, '');

  const thruChk = document.getElementById('ml-through');
  thruChk.checked = Boolean(rule.through);
  document.getElementById('ml-depth').value = formatDepthSpecForUi(rule, state.cfg.cutExtraThroughMm ?? 0.05);
  document.getElementById('modal-layer').style.display = 'flex';
}

// =========================================================================
// MODAL 4: CÀI ĐẶT CHUNG
// =========================================================================
function applyNcUiFontSize(px) {
  const sz = Math.max(11, Math.min(15, Number(px) || 12));
  const z = (sz / 12).toFixed(3);
  document.documentElement.style.setProperty('--nc-ui-zoom', z);
  document.documentElement.style.fontSize = `${sz}px`;
  document.body.style.fontSize = `${sz}px`;
}

function populateNamingSlotSelects() {
  const optHtml = NAMING_TOKEN_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('');
  for (let i = 0; i < 4; i++) {
    const sel = document.getElementById(`ms-slot-${i}`);
    if (sel && sel.options.length === 0) {
      sel.innerHTML = optHtml;
    }
  }
}

function readNamingDraftFromUi() {
  const customNamingEnabled = Boolean(document.getElementById('ms-custom-naming')?.checked);
  const namingSlots = [0, 1, 2, 3].map((i) => document.getElementById(`ms-slot-${i}`)?.value || DEFAULT_NAMING_SLOTS[i]);
  const namingSeps = [0, 1, 2].map((i) => {
    const el = document.getElementById(`ms-sep-${i}`);
    return el ? el.value : DEFAULT_NAMING_SEPS[i];
  });
  const namingMode = document.getElementById('ms-naming')?.value || 'material';
  const stripAccent = Boolean(document.getElementById('ms-strip-accent')?.checked);
  const suffixMat1 = String(document.getElementById('ms-suffix-m1')?.value || '1').trim() || '1';
  const suffixMat2 = String(document.getElementById('ms-suffix-m2')?.value || '2').trim() || '2';
  return {
    customNamingEnabled,
    namingSlots,
    namingSeps,
    namingMode,
    stripAccent,
    suffixMat1,
    suffixMat2,
    projectName: state.projectName || 'MiniDraw',
  };
}

function updateNamingPreview() {
  const draft = readNamingDraftFromUi();
  const customBox = document.getElementById('ms-naming-custom-box');
  const basicBox = document.getElementById('ms-naming-basic-box');
  if (customBox) customBox.style.display = draft.customNamingEnabled ? 'block' : 'none';
  if (basicBox) basicBox.style.display = draft.customNamingEnabled ? 'none' : 'block';

  const post = getActivePost();
  let ext = String(post?.ext || '.nc').trim();
  if (!ext.startsWith('.')) ext = `.${ext}`;

  const firstReal = state.sheets.find((s) => !s?.isFlipSheet);
  const sampleMat = firstReal?.materialName || 'Nâu vân sồi';
  const sampleTag = firstReal?.tag || sampleMat;
  const sampleThk = Number(firstReal?.thkMm) || 17.5;
  const sampleSheets = [
    { sheetId: 1, materialName: sampleMat, tag: sampleTag, thkMm: sampleThk, sheetW: 1220, sheetH: 2440, isFlipSheet: false, hasFlipPartner: true },
    { sheetId: 1, parentSheetId: 1, materialName: sampleMat, tag: sampleTag, thkMm: sampleThk, sheetW: 1220, sheetH: 2440, isFlipSheet: true, hasFlipPartner: false },
    { sheetId: 2, materialName: sampleMat, tag: sampleTag, thkMm: 7, sheetW: 1220, sheetH: 2440, isFlipSheet: false, hasFlipPartner: false },
  ];
  const names = computeSheetFileNames(sampleSheets, draft.namingMode, ext, draft);
  const p1 = document.getElementById('ms-naming-preview-1');
  const p2 = document.getElementById('ms-naming-preview-2');
  const p3 = document.getElementById('ms-naming-preview-single');
  if (p1) p1.textContent = names[0] || '';
  if (p2) p2.textContent = names[1] || '';
  if (p3) p3.textContent = names[2] || '';
}

function openSettingsModal() {
  const cfg = state.cfg || {};
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

  const fsz = Number(cfg.uiFontSizePx) || 12;
  setVal('ms-fontsize', fsz);
  const fszLbl = document.getElementById('ms-fontsize-lbl');
  if (fszLbl) fszLbl.textContent = `${fsz}px`;
  document.querySelectorAll('.nc-chip-btn[data-fsize]').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.fsize) === fsz);
  });

  populateNamingSlotSelects();
  setVal('ms-zmode', cfg.zZeroMode || 'bed');
  setChk('ms-custom-naming', cfg.customNamingEnabled !== false);
  const slots = Array.isArray(cfg.namingSlots) && cfg.namingSlots.length === 4 ? cfg.namingSlots : DEFAULT_NAMING_SLOTS;
  const seps = Array.isArray(cfg.namingSeps) && cfg.namingSeps.length === 3 ? cfg.namingSeps : DEFAULT_NAMING_SEPS;
  for (let i = 0; i < 4; i++) setVal(`ms-slot-${i}`, slots[i] || DEFAULT_NAMING_SLOTS[i]);
  for (let i = 0; i < 3; i++) setVal(`ms-sep-${i}`, seps[i] ?? DEFAULT_NAMING_SEPS[i]);
  setVal('ms-naming', cfg.namingMode || 'material');
  setChk('ms-strip-accent', cfg.stripAccent !== false);
  setVal('ms-suffix-m1', cfg.suffixMat1 || '1');
  setVal('ms-suffix-m2', cfg.suffixMat2 || '2');
  updateNamingPreview();
  setChk('ms-split-color', cfg.splitFolderByColor === true);
  setChk('ms-split-thk', cfg.splitFolderByThk === true);

  setVal('ms-thru', cfg.cutExtraThroughMm ?? 0.05);
  setVal('ms-passes', cfg.cutPasses ?? 1);
  setVal('ms-slowmm', cfg.slowdownLastMm ?? 100);

  // Chống bay ván
  const cutDir = cfg.cutDirection || 'cw';
  document.getElementById('btn-cutdir-ccw')?.classList.toggle('active', cutDir === 'ccw');
  document.getElementById('btn-cutdir-cw')?.classList.toggle('active', cutDir !== 'ccw');
  setChk('ms-antifly-on', cfg.antiFlyEnabled !== false);
  setChk('ms-two-pass-last', cfg.twoPassLastEdge === true);
  setVal('ms-small-thresh', cfg.smallPartThresholdMm ?? 300);
  setVal('ms-offset-pass1', cfg.antiFlyOffsetPass1Mm ?? 2.5);
  setChk('ms-slowdown-on', cfg.slowdownNearEnd !== false);
  setChk('ms-lead-back', cfg.leadBackEnabled === true);
  setVal('ms-lead-back-mm', cfg.leadBackMm ?? 20);
  setVal('ms-lead-min-mm', cfg.leadBackMinEdgeMm ?? 5);
  setChk('ms-end-long-edge', cfg.endOnLongEdge !== false);
  setChk('ms-avoid-arc', cfg.avoidArcEntry !== false);

  // Layer bỏ qua
  const ignEl = document.getElementById('set-ignored-list');
  if (ignEl) {
    ignEl.innerHTML = NON_CUTTING_LAYERS.map((l) => `
      <div class="nc-op-chk" style="cursor:default;">
        <span style="width:10px;height:10px;border-radius:50%;background:${l.color};display:inline-block;"></span>
        <strong style="min-width:170px;">${l.name}</strong>
        <span style="color:#64748b;">${l.label}</span>
      </div>
    `).join('');
  }

  activateMainView('settings', 'settings');
}

// =========================================================================
// XUẤT FILE G-CODE (.NC)
// =========================================================================
async function exportSelectedSheetsNC() {
  const indices = Array.from(state.selectedSheetIndices).sort((a, b) => a - b);
  if (indices.length === 0) {
    showToast('Hãy tích chọn ít nhất 1 tấm ván để xuất G-Code!');
    return;
  }
  const post = getActivePost();
  const subset = { sheets: indices.map((i) => state.sheets[i]).filter(Boolean) };
  const built = buildAllSheetsNC(subset, post, state.cfg, state.tools, state.layerRules).map((item, k) => {
    const sh = state.sheets[indices[k]];
    const fname = getSheetFileName(sh, indices[k]);
    return {
      name: computeSheetRelativePath(sh, fname, state.cfg),
      content: item.content,
    };
  });

  if (api && typeof api.saveMultipleFiles === 'function') {
    const res = await api.saveMultipleFiles(built, `Chọn thư mục lưu ${built.length} file G-Code (${post.name})`);
    if (res && !res.canceled) {
      recordExportHistory({
        projectName: state.projectName,
        sheets: subset.sheets,
        postName: post.name,
        postId: post.id,
        profileName: getActiveToolProfile()?.name,
        outputDir: res.dirPath || '',
        fileNames: built.map((b) => b.name),
      });
      showToast(`✔ Đã xuất ${res.count} file ${post.ext || '.nc'} [${post.name}] vào ${res.dirPath}`);
    }
  }
}

async function exportActiveSheetNC() {
  const sh = state.sheets[state.activeSheetIdx];
  if (!sh) return;
  const post = getActivePost();
  const fname = getSheetFileName(sh, state.activeSheetIdx);
  const { gcode } = buildSheetNCWithMeta(sh, post, state.cfg, state.tools, state.layerRules);
  let ext = String(post.ext || '.nc').replace(/^\./, '') || 'nc';

  if (api && typeof api.saveSingleFile === 'function') {
    const res = await api.saveSingleFile(gcode, {
      title: `Xuất G-Code tấm ${fname} (${post.name})`,
      defaultName: fname,
      filters: [{ name: `CNC G-Code (*.${ext})`, extensions: [ext] }],
    });
    if (res && !res.canceled) {
      const dir = res.filePath ? String(res.filePath).replace(/[\\/][^\\/]+$/, '') : '';
      recordExportHistory({
        projectName: `${state.projectName} — ${fname}`,
        sheets: [sh],
        postName: post.name,
        postId: post.id,
        profileName: getActiveToolProfile()?.name,
        outputDir: dir,
        fileNames: [res.fileName || fname],
      });
      showToast(`✔ Đã lưu file "${res.fileName}" [${post.name}]!`);
    }
  }
}

function renderAll() {
  if (state.view === 'grid') {
    renderGridView();
  } else {
    rebuildActiveSheetSimulationData();
    renderDetailChrome();
    renderDetailRightPanel();
    drawDetailCanvas();
  }
}

// =========================================================================
// GẮN SỰ KIỆN GIAO DIỆN
// =========================================================================
function bindEvents() {
  // Top nav
  document.querySelectorAll('.nc-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.nav;
      if (k === 'grid') backToGridView();
      else if (k === 'toolconfig') openToolConfigView();
      else if (k === 'tools') openToolsModal();
      else if (k === 'posts') openPostsModal();
      else if (k === 'settings') openSettingsModal();
      else if (k === 'history') openHistoryView();
    });
  });

  document.getElementById('btn-open-tools').addEventListener('click', openToolsModal);
  document.getElementById('btn-open-posts').addEventListener('click', openPostsModal);
  document.getElementById('btn-sync-minidraw').addEventListener('click', () => syncSheetsFromMiniDraw(false));

  document.getElementById('chk-select-all').addEventListener('change', (e) => {
    if (e.target.checked) state.selectedSheetIndices = new Set(state.sheets.map((_, i) => i));
    else state.selectedSheetIndices.clear();
    renderGridView();
  });

  document.getElementById('sel-active-post').addEventListener('change', (e) => {
    state.cfg.activePostId = e.target.value;
    savePersistedConfig();
    updateGridSelectionUi();
    showToast(`✔ Đã chuyển Post máy sang "${getActivePost().name}".`);
  });

  document.getElementById('btn-export-all-nc').addEventListener('click', exportSelectedSheetsNC);
  document.getElementById('btn-export-one-nc').addEventListener('click', exportActiveSheetNC);
  document.getElementById('btn-back-grid').addEventListener('click', backToGridView);

  // 3 Detail Tabs
  document.querySelectorAll('.nc-dtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopSimulation(false);
      state.detailTab = btn.dataset.dtab;
      if (state.detailTab === 'sim') {
        rebuildActiveSheetSimulationData();
      }
      renderDetailChrome();
      renderDetailRightPanel();
      drawDetailCanvas();
    });
  });

  document.getElementById('btn-detail-fit').addEventListener('click', () => {
    fitDetailCanvas();
    drawDetailCanvas();
  });

  // Zoom / Pan / Click tấm trên Detail Canvas
  const cv = document.getElementById('detail-canvas');
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = cv.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    const nextZ = Math.max(0.06, Math.min(4.0, state.zoom * factor));
    state.panX = mx - ((mx - state.panX) * nextZ) / state.zoom;
    state.panY = my - ((my - state.panY) * nextZ) / state.zoom;
    state.zoom = nextZ;
    drawDetailCanvas();
  }, { passive: false });

  cv.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    state.dragStart = { x: e.clientX, y: e.clientY, px: state.panX, py: state.panY, moved: false };
    cv.setPointerCapture?.(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!state.dragging || !state.dragStart) return;
    const dx = e.clientX - state.dragStart.x;
    const dy = e.clientY - state.dragStart.y;
    if (Math.hypot(dx, dy) > 4) state.dragStart.moved = true;
    state.panX = state.dragStart.px + dx;
    state.panY = state.dragStart.py + dy;
    drawDetailCanvas();
  });
  cv.addEventListener('pointerup', (e) => {
    const wasClick = state.dragging && state.dragStart && !state.dragStart.moved;
    state.dragging = false;
    state.dragStart = null;
    if (wasClick && state.detailTab === 'cad') {
      const sh = state.sheets[state.activeSheetIdx];
      if (!sh) return;
      const shouldCutProfile = sh.isFlipSheet ? true : !sh.hasFlipPartner;
      const rect = cv.getBoundingClientRect();
      const wx = (e.clientX - rect.left - state.panX) / state.zoom;
      const wy = (Number(sh.sheetH) || 2440) - (e.clientY - rect.top - state.panY) / state.zoom;
      const items = sh.items || [];
      let pickedKey = null;
      let pickedId = null;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (wx >= it.x && wx <= it.x + it.w && wy >= it.y && wy <= it.y + it.h) {
          pickedKey = getCutItemKey(it, i);
          pickedId = it.panel?.panelId ?? null;
          break;
        }
      }
      if (shouldCutProfile && pickedKey) {
        toggleManualCutOrder(sh, pickedKey);
      } else {
        state.selectedPanelId = pickedId;
        renderDetailRightPanel();
        drawDetailCanvas();
      }
    }
  });

  // Đóng modal chung
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = document.getElementById(btn.dataset.closeModal);
      if (m) m.style.display = 'none';
    });
  });

  // Modal 1: Tools DB
  document.getElementById('btn-tool-add').addEventListener('click', () => {
    readToolsTableIntoState();
    const maxT = state.tools.reduce((mx, t) => Math.max(mx, parseInt(t.number, 10) || 0), 0);
    state.tools.push({
      id: `tool_${Date.now()}`,
      number: maxT + 1,
      name: `Dao mới Ø6 (T${maxT + 1})`,
      type: 'endmill',
      diaMm: 6.0,
      stepoverPct: 50,
      passDepthMm: 20.0,
      rpm: 18000,
      feed: 12000,
      plunge: 3000,
      slowFeed: 6000,
      spindleOn: '',
      spindleOff: '',
      note: '',
    });
    renderToolsTable();
  });
  document.getElementById('btn-te-apply').addEventListener('click', () => {
    const idx = state.editingToolIdx;
    if (idx == null || !state.tools[idx]) return;
    const t = state.tools[idx];
    t.number = Math.max(1, parseInt(document.getElementById('te-num').value, 10) || 1);
    t.name = document.getElementById('te-name').value.trim() || `T${t.number} D${t.diaMm}`;
    t.diaMm = Math.max(1, Number(document.getElementById('te-dia').value) || 5);
    t.type = document.getElementById('te-type').value || 'endmill';
    t.stepoverPct = Math.max(10, Math.min(100, Number(document.getElementById('te-stepover').value) || 50));
    t.passDepthMm = Math.max(1, Number(document.getElementById('te-passdepth').value) || 20);
    t.rpm = Math.max(1000, parseInt(document.getElementById('te-rpm').value, 10) || 18000);
    t.feed = Math.max(200, parseInt(document.getElementById('te-feed').value, 10) || 12000);
    t.plunge = Math.max(100, parseInt(document.getElementById('te-plunge').value, 10) || 3000);
    t.spindleOn = document.getElementById('te-spon').value.trim();
    t.spindleOff = document.getElementById('te-spoff').value.trim();
    t.slowFeed = Math.max(200, parseInt(document.getElementById('te-slowfeed').value, 10) || 6000);
    t.note = document.getElementById('te-note').value.trim();
    document.getElementById('modal-tool-edit').style.display = 'none';
    renderToolsTable();
    showToast(`✔ Đã cập nhật thông số dao T${t.number} (${t.name}).`);
  });
  document.getElementById('btn-tool-reset').addEventListener('click', () => {
    state.tools = JSON.parse(JSON.stringify(DEFAULT_TOOL_DATABASE));
    renderToolsTable();
    showToast('Đã nạp lại Bảng dao mặc định xưởng (T4=Ø5, T5=Ø6).');
  });
  document.getElementById('btn-tool-save').addEventListener('click', () => {
    readToolsTableIntoState();
    savePersistedConfig();
    savePersistedConfig();
    renderAll();
    showToast('✔ Đã lưu Bảng khai báo dao vật lý!');
  });

  // Modal 2: Posts Manager
  document.getElementById('btn-post-save').addEventListener('click', () => {
    const cur = state.posts.find((p) => p.id === state.editingPostId);
    if (!cur) return;
    cur.name = document.getElementById('pf-name').value.trim() || 'MAY CNC';
    cur.safe_z = Number(document.getElementById('pf-safez').value) || 40;
    cur.clear_z = cur.safe_z;
    cur.ext = document.getElementById('pf-ext').value.trim() || '.nc';
    cur.spindle_on = document.getElementById('pf-spon').value.trim() || 'M03';
    cur.spindle_off = document.getElementById('pf-spoff').value.trim() || 'M05';
    cur.comment = document.getElementById('pf-cmt').value.trim() || 'off';
    cur.cool_on = document.getElementById('pf-coolon').value.trim();
    cur.cool_off = document.getElementById('pf-cooloff').value.trim();
    cur.header = document.getElementById('pf-header').value;
    cur.toolchange = document.getElementById('pf-tc').value;
    cur.footer = document.getElementById('pf-footer').value;
    state.cfg.activePostId = cur.id;
    savePersistedConfig();
    savePersistedConfig();
    renderPostsModal();
    renderAll();
    showToast(`✔ Đã lưu & áp dụng Post "${cur.name}".`);
  });
  document.getElementById('btn-post-dup').addEventListener('click', () => {
    const cur = state.posts.find((p) => p.id === state.editingPostId) || state.posts[0];
    const copy = { ...cur, id: `post_${Date.now()}`, name: `${cur.name} (Bản sao)` };
    state.posts.push(copy);
    state.editingPostId = copy.id;
    renderPostsModal();
  });
  document.getElementById('btn-post-del').addEventListener('click', () => {
    if (state.posts.length <= 1) {
      showToast('Cần giữ lại ít nhất 1 bộ Post!');
      return;
    }
    state.posts = state.posts.filter((p) => p.id !== state.editingPostId);
    state.editingPostId = state.posts[0].id;
    state.cfg.activePostId = state.posts[0].id;
    savePersistedConfig();
    renderPostsModal();
  });
  document.getElementById('btn-post-import').addEventListener('click', () => {
    document.getElementById('pj-json-inp').value = '';
    document.getElementById('modal-post-json').style.display = 'flex';
  });
  document.getElementById('btn-pj-apply').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(document.getElementById('pj-json-inp').value.trim());
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      let added = 0;
      for (const item of arr) {
        if (!item || typeof item !== 'object' || !item.header) continue;
        const id = item.id || `post_${Date.now()}_${added}`;
        const idx = state.posts.findIndex((p) => p.id === id);
        if (idx >= 0) state.posts[idx] = { ...state.posts[idx], ...item, id };
        else state.posts.push({ unit: 'G21', safe_z: 40, clear_z: 40, ext: '.nc', comment: 'off', spindle_on: 'M03', spindle_off: 'M05', ...item, id });
        state.editingPostId = id;
        state.cfg.activePostId = id;
        added++;
      }
      if (added === 0) throw new Error('Không tìm thấy trường header hợp lệ trong JSON.');
      savePersistedConfig();
      document.getElementById('modal-post-json').style.display = 'none';
      renderPostsModal();
      renderAll();
      showToast(`✔ Đã nạp ${added} bộ Post máy CNC!`);
    } catch (err) {
      showToast(`⚠ Lỗi JSON Post: ${err.message}`);
    }
  });

  // Modal 3: Layer Rule (đồng bộ 100% với bảng Cấu hình dao: Kiểu cắt + Hướng cắt + Sâu Z+/Z-)
  document.getElementById('ml-through').addEventListener('change', (e) => {
    const extra = Number(state.cfg.cutExtraThroughMm) || 0.05;
    const depthEl = document.getElementById('ml-depth');
    if (e.target.checked) {
      depthEl.value = `Z+${extra}`;
    } else if (/^z/i.test(String(depthEl.value || '').trim())) {
      const prev = state.layerRules[state.editingLayerName];
      depthEl.value = String(prev?.depthMm || 9);
    }
  });
  document.getElementById('ml-depth').addEventListener('input', (e) => {
    const val = String(e.target.value || '').trim().replace(/,/g, '.');
    const chk = document.getElementById('ml-through');
    if (/^z\s*(\+\s*\d*(?:\.\d+)?)?$/i.test(val)) chk.checked = true;
    else if (val) chk.checked = false;
  });
  document.getElementById('btn-ml-save').addEventListener('click', () => {
    const name = state.editingLayerName;
    if (!name) return;
    const prev = state.layerRules[name] || { label: name, color: '#16a34a', order: 50 };
    const strat = document.getElementById('ml-strat').value || 'pocket';
    const cutDir = normalizeCutDirection(strat, document.getElementById('ml-cutdir')?.value || '');
    const depthExpr = String(document.getElementById('ml-depth').value || '').trim();
    const asNum = parseFloat(depthExpr.replace(/,/g, '.'));
    const isZPlus = /^z\s*(\+\s*\d*(?:\.\d+)?)?$/i.test(depthExpr.replace(/,/g, '.'));
    const through = isZPlus || (document.getElementById('ml-through').checked && !/^z\s*-/i.test(depthExpr));
    state.layerRules[name] = {
      ...prev,
      enabled: document.getElementById('ml-enabled').checked,
      toolNum: parseInt(document.getElementById('ml-tool').value, 10) || 4,
      strategy: strat,
      cutDir,
      through,
      depthExpr,
      depthMm: (!/^z/i.test(depthExpr) && Number.isFinite(asNum) && asNum > 0) ? asNum : (prev.depthMm || 9),
    };
    const actProf = getActiveToolProfile();
    if (actProf) {
      actProf.rows = rulesObjToRows(state.layerRules);
    }
    savePersistedConfig();
    document.getElementById('modal-layer').style.display = 'none';
    renderAll();
    showToast(`✔ Đã cập nhật cấu hình Layer "${name}".`);
  });

  // Tab Cài đặt chung & Chống bay ván (Full-page 2 cột kiểu N2G)
  const subTitles = {
    general: 'Cài đặt chung',
    antifly: 'Chống bay ván',
    workzone: 'Vùng gia công',
    ignored: 'Layer bỏ qua',
  };
  document.querySelectorAll('.nc-set-nav[data-set-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.setSub;
      document.querySelectorAll('.nc-set-nav').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.nc-set-pane').forEach((p) => p.classList.toggle('active', p.id === `set-pane-${k}`));
      const tEl = document.getElementById('set-sub-title');
      if (tEl) tEl.textContent = subTitles[k] || 'Cài đặt chung';
    });
  });

  const fszSlider = document.getElementById('ms-fontsize');
  const syncFontSizeCtrl = (val) => {
    const sz = Math.max(11, Math.min(15, Number(val) || 12));
    if (fszSlider) fszSlider.value = String(sz);
    const lbl = document.getElementById('ms-fontsize-lbl');
    if (lbl) lbl.textContent = `${sz}px`;
    document.querySelectorAll('.nc-chip-btn[data-fsize]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.fsize) === sz);
    });
    applyNcUiFontSize(sz);
  };
  fszSlider?.addEventListener('input', () => syncFontSizeCtrl(fszSlider.value));
  document.querySelectorAll('.nc-chip-btn[data-fsize]').forEach((b) => {
    b.addEventListener('click', () => syncFontSizeCtrl(b.dataset.fsize));
  });

  document.querySelectorAll('.nc-dir-btn[data-cutdir]').forEach((b) => {
    b.addEventListener('click', () => {
      state.cfg.cutDirection = b.dataset.cutdir;
      document.querySelectorAll('.nc-dir-btn[data-cutdir]').forEach((x) => x.classList.toggle('active', x === b));
    });
  });

  document.getElementById('btn-cfg-export-all')?.addEventListener('click', () => {
    const payload = {
      posts: state.posts,
      tools: state.tools,
      layerRules: state.layerRules,
      toolProfiles: state.toolProfiles,
      activeToolProfileId: state.activeToolProfileId,
      cfg: state.cfg,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'minidraw_cam_backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('✔ Đã xuất toàn bộ dữ liệu cấu hình CAM ra file JSON!');
  });
  document.getElementById('btn-cfg-import-all')?.addEventListener('click', () => {
    document.getElementById('inp-cfg-import-all')?.click();
  });
  document.getElementById('inp-cfg-import-all')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data.posts) && data.posts.length) state.posts = data.posts;
      if (Array.isArray(data.tools) && data.tools.length) state.tools = data.tools;
      if (data.layerRules && typeof data.layerRules === 'object') state.layerRules = { ...DEFAULT_LAYER_RULES, ...data.layerRules };
      if (Array.isArray(data.toolProfiles) && data.toolProfiles.length) {
        state.toolProfiles = data.toolProfiles;
        state.activeToolProfileId = data.activeToolProfileId || data.toolProfiles[0].id;
      }
      if (data.cfg && typeof data.cfg === 'object') state.cfg = { ...DEFAULT_NC_SETTINGS, ...data.cfg };
      savePersistedConfig();
      openSettingsModal();
      showToast('✔ Đã nhập toàn bộ cấu hình CAM từ file JSON!');
    } catch (err) {
      showToast(`Lỗi nhập dữ liệu: ${err.message}`);
    }
  });

  // Cập nhật live preview khi chỉnh cấu trúc đặt tên file G-code
  [
    'ms-custom-naming', 'ms-naming', 'ms-strip-accent', 'ms-suffix-m1', 'ms-suffix-m2',
    'ms-slot-0', 'ms-slot-1', 'ms-slot-2', 'ms-slot-3',
    'ms-sep-0', 'ms-sep-1', 'ms-sep-2',
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', updateNamingPreview);
    el.addEventListener('input', updateNamingPreview);
  });

  document.getElementById('btn-ms-save')?.addEventListener('click', () => {
    const namingDraft = readNamingDraftFromUi();
    state.cfg.uiFontSizePx = Number(document.getElementById('ms-fontsize')?.value) || 12;
    state.cfg.zZeroMode = document.getElementById('ms-zmode')?.value || 'bed';
    state.cfg.customNamingEnabled = namingDraft.customNamingEnabled;
    state.cfg.namingSlots = namingDraft.namingSlots;
    state.cfg.namingSeps = namingDraft.namingSeps;
    state.cfg.namingMode = namingDraft.namingMode;
    state.cfg.stripAccent = namingDraft.stripAccent;
    state.cfg.suffixMat1 = namingDraft.suffixMat1;
    state.cfg.suffixMat2 = namingDraft.suffixMat2;
    state.cfg.splitFolderByColor = Boolean(document.getElementById('ms-split-color')?.checked);
    state.cfg.splitFolderByThk = Boolean(document.getElementById('ms-split-thk')?.checked);
    state.cfg.cutExtraThroughMm = Number(document.getElementById('ms-thru')?.value) || 0;
    state.cfg.cutPasses = Math.max(1, Math.min(5, parseInt(document.getElementById('ms-passes')?.value, 10) || 1));

    state.cfg.antiFlyEnabled = Boolean(document.getElementById('ms-antifly-on')?.checked);
    state.cfg.twoPassLastEdge = Boolean(document.getElementById('ms-two-pass-last')?.checked);
    state.cfg.smallPartThresholdMm = Number(document.getElementById('ms-small-thresh')?.value) || 300;
    state.cfg.antiFlyOffsetPass1Mm = Number(document.getElementById('ms-offset-pass1')?.value) || 2.5;
    state.cfg.slowdownNearEnd = Boolean(document.getElementById('ms-slowdown-on')?.checked);
    const rawSlow = Number(document.getElementById('ms-slowmm')?.value) || 0;
    state.cfg.slowdownLastMm = (state.cfg.antiFlyEnabled && state.cfg.slowdownNearEnd) ? rawSlow : 0;
    state.cfg.leadBackEnabled = Boolean(document.getElementById('ms-lead-back')?.checked);
    state.cfg.leadBackMm = Number(document.getElementById('ms-lead-back-mm')?.value) || 20;
    state.cfg.leadBackMinEdgeMm = Number(document.getElementById('ms-lead-min-mm')?.value) || 5;
    state.cfg.endOnLongEdge = Boolean(document.getElementById('ms-end-long-edge')?.checked);
    state.cfg.avoidArcEntry = Boolean(document.getElementById('ms-avoid-arc')?.checked);

    applyNcUiFontSize(state.cfg.uiFontSizePx);
    savePersistedConfig();
    renderAll();
    const stBadge = document.getElementById('ms-save-status');
    const saveBtn = document.getElementById('btn-ms-save');
    if (stBadge) {
      stBadge.style.display = 'inline-flex';
      clearTimeout(stBadge._t);
      stBadge._t = setTimeout(() => { stBadge.style.display = 'none'; }, 2600);
    }
    if (saveBtn) {
      const old = saveBtn.textContent;
      saveBtn.textContent = '✔ Đã lưu!';
      clearTimeout(saveBtn._t);
      saveBtn._t = setTimeout(() => { saveBtn.textContent = old; }, 1400);
    }
    showToast('✔ Đã lưu & áp dụng Cài đặt chung thành công!');
  });

  // Sự kiện Tab Cấu hình dao (kiểu N2G)
  document.getElementById('tc-search-inp')?.addEventListener('input', (e) => {
    state.tcSearch = e.target.value || '';
    renderToolConfigView();
  });

  document.getElementById('btn-tc-add-row')?.addEventListener('click', () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    const mainT = state.tools[0]?.number || 4;
    prof.rows.push({
      layer: `ABF_LAYER_${prof.rows.length + 1}`,
      enabled: true,
      toolNum: mainT,
      strategy: 'pocket',
      through: false,
      depthMm: 9.0,
      passes: 1,
      rpm: '',
      feed: '',
      plunge: '',
      label: '',
      color: '#16a34a',
      order: (prof.rows.length + 1) * 10,
    });
    renderToolConfigView();
  });

  document.getElementById('btn-tc-new-profile')?.addEventListener('click', () => {
    const base = getActiveToolProfile();
    const id = `prof_${Date.now()}`;
    const name = `Cấu hình ${state.toolProfiles.length + 1}`;
    const rows = base ? JSON.parse(JSON.stringify(base.rows)) : rulesObjToRows(DEFAULT_LAYER_RULES);
    state.toolProfiles.push({ id, name, rows });
    state.activeToolProfileId = id;
    state.layerRules = rowsToRulesObj(rows);
    savePersistedConfig();
    renderToolConfigView();
    showToast(`✔ Đã tạo bộ cấu hình "${name}".`);
  });

  // Đổi tên bộ cấu hình trực tiếp tại chỗ (không dùng window.prompt vì Electron không hỗ trợ!)
  const openInlineRename = () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    const titleEl = document.getElementById('tc-active-profile-name');
    const boxEl = document.getElementById('tc-rename-box');
    const inpEl = document.getElementById('tc-rename-inp');
    const btnRen = document.getElementById('btn-tc-rename-profile');
    if (!boxEl || !inpEl) return;
    if (titleEl) titleEl.style.display = 'none';
    if (btnRen) btnRen.style.display = 'none';
    boxEl.style.display = 'inline-flex';
    inpEl.value = prof.name || '';
    inpEl.focus();
    inpEl.select();
  };
  const closeInlineRename = () => {
    const titleEl = document.getElementById('tc-active-profile-name');
    const boxEl = document.getElementById('tc-rename-box');
    const btnRen = document.getElementById('btn-tc-rename-profile');
    if (titleEl) titleEl.style.display = '';
    if (btnRen) btnRen.style.display = '';
    if (boxEl) boxEl.style.display = 'none';
  };
  const commitInlineRename = () => {
    const prof = getActiveToolProfile();
    const inpEl = document.getElementById('tc-rename-inp');
    const next = String(inpEl?.value || '').trim();
    closeInlineRename();
    if (!prof || !next) return;
    prof.name = next;
    savePersistedConfig();
    renderToolConfigView();
    showToast(`✔ Đã đổi tên bộ cấu hình thành "${next}".`);
  };
  document.getElementById('btn-tc-rename-profile')?.addEventListener('click', openInlineRename);
  document.getElementById('btn-tc-rename-ok')?.addEventListener('click', commitInlineRename);
  document.getElementById('btn-tc-rename-cancel')?.addEventListener('click', closeInlineRename);
  document.getElementById('tc-rename-inp')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitInlineRename(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeInlineRename(); }
  });

  document.getElementById('btn-tc-dup-profile')?.addEventListener('click', () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    const id = `prof_${Date.now()}`;
    const copy = { id, name: `${prof.name} (Bản sao)`, rows: JSON.parse(JSON.stringify(prof.rows)) };
    state.toolProfiles.push(copy);
    state.activeToolProfileId = id;
    state.layerRules = rowsToRulesObj(copy.rows);
    savePersistedConfig();
    renderToolConfigView();
    showToast(`✔ Đã nhân bản thành "${copy.name}".`);
  });

  document.getElementById('btn-tc-del-profile')?.addEventListener('click', () => {
    if (state.toolProfiles.length <= 1) return;
    const prof = getActiveToolProfile();
    if (!prof) return;
    if (!window.confirm(`Xóa bộ cấu hình "${prof.name}"?`)) return;
    state.toolProfiles = state.toolProfiles.filter((p) => p.id !== prof.id);
    state.activeToolProfileId = state.toolProfiles[0].id;
    state.layerRules = rowsToRulesObj(state.toolProfiles[0].rows);
    savePersistedConfig();
    renderToolConfigView();
    showToast(`Đã xóa bộ cấu hình "${prof.name}".`);
  });

  document.getElementById('btn-tc-export')?.addEventListener('click', () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    const blob = new Blob([JSON.stringify(prof, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${prof.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_tool_config.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`✔ Đã xuất JSON bộ cấu hình "${prof.name}".`);
  });

  document.getElementById('btn-tc-import')?.addEventListener('click', () => {
    document.getElementById('inp-tc-import-file')?.click();
  });

  document.getElementById('inp-tc-import-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const rows = Array.isArray(parsed.rows)
        ? parsed.rows
        : (parsed.layerRules ? rulesObjToRows(parsed.layerRules) : null);
      if (!rows || rows.length === 0) throw new Error('File JSON không chứa danh sách layer hợp lệ.');
      const id = `prof_${Date.now()}`;
      const name = String(parsed.name || file.name.replace(/\.json$/i, '')).trim() || 'Cấu hình nhập';
      state.toolProfiles.push({ id, name, rows });
      state.activeToolProfileId = id;
      state.layerRules = rowsToRulesObj(rows);
      savePersistedConfig();
      renderToolConfigView();
      showToast(`✔ Đã nhập bộ cấu hình "${name}" (${rows.length} dòng).`);
    } catch (err) {
      showToast(`Lỗi nhập cấu hình: ${err.message}`);
    }
  });

  document.getElementById('btn-tc-reset-default')?.addEventListener('click', () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    if (!window.confirm('Khôi phục toàn bộ dòng layer của bộ cấu hình này về mặc định xưởng?')) return;
    prof.rows = rulesObjToRows(DEFAULT_LAYER_RULES);
    state.layerRules = rowsToRulesObj(prof.rows);
    savePersistedConfig();
    renderToolConfigView();
    showToast('✔ Đã khôi phục cấu hình dao mặc định xưởng!');
  });

  document.getElementById('btn-tc-save')?.addEventListener('click', async () => {
    const prof = getActiveToolProfile();
    if (!prof) return;
    // Đọc đồng bộ lại toàn bộ giá trị hiện trên bảng DOM trước khi lưu
    const tbody = document.getElementById('tc-rules-tbody');
    if (tbody) {
      tbody.querySelectorAll('tr[data-tc-idx]').forEach((tr) => {
        const idx = parseInt(tr.dataset.tcIdx, 10);
        const row = prof.rows[idx];
        if (!row) return;
        const getF = (name) => tr.querySelector(`[data-tc-field="${name}"]`);
        const layerVal = String(getF('layer')?.value || '').trim();
        if (layerVal) row.layer = layerVal;
        row.toolNum = parseInt(getF('toolNum')?.value, 10) || 4;
        row.strategy = getF('strategy')?.value || 'pocket';
        row.color = getStrategyColor(row.strategy);
        row.through = Boolean(getF('through')?.checked);
        row.depthMm = Math.max(0, Number(getF('depthMm')?.value) || 0);
        row.passes = Math.max(1, Math.min(5, parseInt(getF('passes')?.value, 10) || 1));
        const rpmV = Number(getF('rpm')?.value);
        const feedV = Number(getF('feed')?.value);
        const plungeV = Number(getF('plunge')?.value);
        row.rpm = rpmV > 0 ? rpmV : '';
        row.feed = feedV > 0 ? feedV : '';
        row.plunge = plungeV > 0 ? plungeV : '';
      });
    }
    state.layerRules = rowsToRulesObj(prof.rows);
    savePersistedConfig();
    if (state.sheets.length > 0) rebuildActiveSheetSimulationData();
    renderGridView();
    renderToolConfigView();
    const saveBtn = document.getElementById('btn-tc-save');
    if (saveBtn) {
      const oldTxt = saveBtn.textContent;
      saveBtn.textContent = '✔ Đã lưu!';
      setTimeout(() => { saveBtn.textContent = oldTxt; }, 1200);
    }
    showToast(`✔ Đã lưu bộ cấu hình "${prof.name}" (${prof.rows.length} layer)!`);
  });

  // Sự kiện Tab Lịch sử gia công
  document.getElementById('chk-hist-all')?.addEventListener('change', (e) => {
    if (e.target.checked) {
      state.selectedHistoryIds = new Set(state.history.map((h) => h.id));
    } else {
      state.selectedHistoryIds.clear();
    }
    renderHistoryView();
  });

  document.getElementById('btn-hist-del-selected')?.addEventListener('click', () => {
    const cnt = state.selectedHistoryIds.size;
    if (cnt === 0) return;
    if (!window.confirm(`Xóa ${cnt} bản ghi lịch sử đã chọn?`)) return;
    state.history = state.history.filter((h) => !state.selectedHistoryIds.has(h.id));
    state.selectedHistoryIds.clear();
    saveHistoryToDisk();
    renderHistoryView();
    showToast(`✔ Đã xóa ${cnt} bản ghi lịch sử.`);
  });

  document.getElementById('btn-hist-refresh')?.addEventListener('click', async () => {
    await loadHistoryFromDisk();
    renderHistoryView();
    showToast('✔ Đã làm mới danh sách lịch sử gia công.');
  });

  window.addEventListener('resize', () => {
    if (state.view === 'detail') drawDetailCanvas();
  });

  // Lắng nghe sự kiện MiniDraw đẩy dữ liệu Nesting mới sang khi người dùng bấm lại nút Xuất G-Code
  if (api && typeof api.onRefreshRequest === 'function') {
    api.onRefreshRequest(() => syncSheetsFromMiniDraw(true));
  }
}

async function init() {
  bindEvents();
  await loadPersistedConfig();
  applyNcUiFontSize(state.cfg.uiFontSizePx || 12);
  await loadHistoryFromDisk();
  await syncSheetsFromMiniDraw(true);
}

window.addEventListener('DOMContentLoaded', init);
