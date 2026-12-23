// NcGcodeExporter.js — Bộ sinh đường chạy dao CAM & Xuất G-Code (.nc) chuẩn xưởng (N2G Studio Engine)
// Hỗ trợ đầy đủ:
//   - Bảng khai báo Dao vật lý trên máy (T1..T12)
//   - Gán Dao & Độ sâu theo từng Layer (ABF_CHOT_D5, ABF_CAM_D16, ABF_CHAN_CHO, ABF_KhuDao, ABF_RANH_*, _ABF_CUTTING_LINES)
//   - 3 bộ Post-Processor thực tế xưởng: DUNG GIANG 4 -12 [LNC] 2 | TA VAN CHINH | CNC TRUNG TAM (+ thêm/sửa/nhập JSON)
//   - Bộ phân tích G-Code thật -> dữ liệu mô phỏng đường dao trực quan từng bước (parseGcodeToSimSegments)

export const DEFAULT_WORKSHOP_POSTS = [
  {
    unit: 'G21',
    safe_z: 40,
    clear_z: 40,
    ext: '.nc',
    comment: 'off',
    spindle_on: 'M03',
    spindle_off: 'M05',
    cool_on: '',
    cool_off: '',
    header: 'T{tool_number}\nG90 G54\nG43 H{tool_number}\n{spindle_on} S{rpm}\nG04 P1500',
    toolchange: 'G00 {safe_z}\n{spindle_off}\nG90 G54\nT{tool_number}\nG43 H{tool_number}\n{spindle_on} S{rpm}\nG04 P2000',
    footer: '{spindle_off}\nG00 Z50.000\nG53 Z0.000\nG53 X600.000 Y2100.000\nG49 H0\nM30',
    name: 'DUNG GIANG 4 -12 [LNC] 2',
    id: 'post_1787126308505',
  },
  {
    unit: 'G21',
    safe_z: 40,
    clear_z: 40,
    ext: '.nc',
    comment: 'off',
    spindle_on: 'M03',
    spindle_off: 'M05',
    cool_on: '',
    cool_off: '',
    header: 'G90\nG54\nT{tool_number}\nG43 H{tool_number}\n{spindle_on} S{rpm}',
    toolchange: '{spindle_off}\nT{tool_number}\nG43 H{tool_number}\n{spindle_on} S{rpm}',
    footer: 'G00 Z50.0\n{spindle_off}\nG0 X400.000 Y2400.000\nM30',
    name: 'TA VAN CHINH',
    id: 'post_1784084555309',
  },
  {
    unit: 'G21',
    safe_z: 40,
    clear_z: 40,
    ext: '.nc',
    comment: '( ... )',
    spindle_on: 'M03',
    spindle_off: 'M05',
    cool_on: 'M16',
    cool_off: 'M17',
    header: 'G90\nG54\n{clamp}\n{tool_notes}\n{spindle_on} S{rpm}',
    toolchange: '{spindle_off}\n{tool_notes}\n{spindle_on} S{rpm}',
    footer: '{spindle_off}\nG0 Z{safe_z}\n{unclamp}\nG0 X600.000 Y2460.000\nM30',
    name: 'CNC TRUNG TAM',
    id: 'post_1781925553581',
  },
];

// Bảng khai báo Dao vật lý trên máy (mặc định chuẩn xưởng: T4 = Dao cắt/khoan Ø5, T5 = Dao bào rãnh Ø6...)
export const DEFAULT_TOOL_DATABASE = [
  { id: 'tool_t1', number: 1, name: 'Dao cắt Ø6',       type: 'endmill', diaMm: 6.0,  stepoverPct: 50, passDepthMm: 20.0, rpm: 18000, feed: 12000, plunge: 3000, slowFeed: 6000, spindleOn: '', spindleOff: '', note: 'Cắt phá / Dự phòng' },
  { id: 'tool_t2', number: 2, name: 'Dao khoan Ø8',     type: 'drill',   diaMm: 8.0,  stepoverPct: 50, passDepthMm: 20.0, rpm: 18000, feed: 8000,  plunge: 3000, slowFeed: 4000, spindleOn: '', spindleOff: '', note: 'Khoan chốt Ø8' },
  { id: 'tool_t3', number: 3, name: 'Dao thẳng Ø10',    type: 'endmill', diaMm: 10.0, stepoverPct: 50, passDepthMm: 15.0, rpm: 18000, feed: 12000, plunge: 3000, slowFeed: 6000, spindleOn: '', spindleOff: '', note: 'Phay rãnh lớn / Nẹp' },
  { id: 'tool_t4', number: 4, name: 'Dao chính Ø5 (T4)', type: 'endmill', diaMm: 5.0,  stepoverPct: 50, passDepthMm: 20.0, rpm: 18000, feed: 12000, plunge: 3000, slowFeed: 6000, spindleOn: '', spindleOff: '', note: 'Dao chuẩn xưởng: Cắt tấm, Chốt D5, Cam D16, Chân chó, Khử dao' },
  { id: 'tool_t5', number: 5, name: 'Dao rãnh Ø6 (T5)', type: 'endmill', diaMm: 6.0,  stepoverPct: 50, passDepthMm: 15.0, rpm: 18000, feed: 12000, plunge: 3000, slowFeed: 6000, spindleOn: '', spindleOff: '', note: 'Hạ nền / Rãnh LED 18mm & Rãnh rộng ≥ 10mm' },
  { id: 'tool_t6', number: 6, name: 'Dao V-Bit 90°',    type: 'vbit',    diaMm: 12.0, stepoverPct: 40, passDepthMm: 10.0, rpm: 16000, feed: 9000,  plunge: 2500, slowFeed: 5000, spindleOn: '', spindleOff: '', note: 'Soi chỉ huỳnh / Vát mép' },
];

// Bảng màu & Danh sách Kiểu gia công thống nhất duy nhất (Single Source of Truth cho toàn bộ CAM Studio)
export const STRATEGY_COLORS = {
  drill:   '#0f172a', // Khoan — Đen than (tách biệt hoàn toàn với Cắt trong & Điểm xuống dao)
  outside: '#16a34a', // Cắt ngoài — Xanh lá
  inside:  '#2563eb', // Cắt trong — Xanh dương
  on:      '#f97316', // Cắt giữa (Trên đường) — Cam tươi
  center:  '#f97316', // Alias tương thích ngược cho 'on'
  pocket:  '#9333ea', // Hạ nền (Cam, Chân chó, Rãnh...) — Tím
};

export const SIM_EXTRA_COLORS = {
  rapid:  '#eab308', // Đường nhấc dao — Vàng nét đứt
  plunge: '#ef4444', // Điểm xuống dao — Đỏ tươi
};

export const STRATEGY_OPTIONS = [
  { value: 'drill',   label: 'Khoan (Drill)' },
  { value: 'pocket',  label: 'Hạ nền / Rãnh' },
  { value: 'outside', label: 'Cắt ngoài' },
  { value: 'inside',  label: 'Cắt trong' },
  { value: 'on',      label: 'Trên đường (Cắt giữa)' },
];

// Hướng cắt thống nhất duy nhất theo từng kiểu gia công (Single Source of Truth)
export const CUT_DIRECTION_OPTIONS = {
  pocket: [
    { value: 'in_out', label: 'Trong ra ngoài' },
    { value: 'out_in', label: 'Ngoài vào trong' },
  ],
  profile: [
    { value: 'cw',  label: 'Thuận kim đồng hồ' },
    { value: 'ccw', label: 'Ngược kim đồng hồ' },
  ],
};

export function getCutDirectionOptions(strategy) {
  if (strategy === 'drill') return [];
  if (strategy === 'pocket') return CUT_DIRECTION_OPTIONS.pocket;
  return CUT_DIRECTION_OPTIONS.profile;
}

export function normalizeCutDirection(strategy, cutDir) {
  if (strategy === 'drill') return '';
  if (strategy === 'pocket') {
    return cutDir === 'out_in' ? 'out_in' : 'in_out';
  }
  return cutDir === 'ccw' ? 'ccw' : 'cw';
}

/**
 * Phân tích biểu thức độ sâu xuống dao chuẩn N2G (Z = mặt bàn làm chuẩn):
 *  - "Z + 1" / "Z+0.1" / "Z" : Cắt xuyên qua mặt bàn thêm <số> mm (zBed = -số, totalDepth = thkMm + số)
 *  - "Z - 1" / "Z-0.5"       : Tụt ngược lên cách mặt bàn <số> mm (zBed = +số, totalDepth = thkMm - số)
 *  - "12.5" (số thường)      : Ăn xuống từ mặt trên tấm ván <số> mm (zBed = thkMm - số, totalDepth = số)
 */
export function parseDepthSpec(depthExpr, fallbackDepthMm, through, thkMm, zZeroMode = 'bed', extraThroughMm = 0.05) {
  const thk = Math.max(1, Number(thkMm) || 17.5);
  const extraDef = Number(extraThroughMm) || 0.05;
  const raw = String(depthExpr ?? '').trim();

  if (raw) {
    // Khớp Z, Z+0.1, Z + 1, Z-1, Z - 0.5 (hỗ trợ cả dấu phẩy thập phân)
    const m = raw.replace(/,/g, '.').match(/^z\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/i);
    if (m) {
      const sign = m[1] || '+';
      const num = m[2] != null ? Math.max(0, parseFloat(m[2])) : 0;
      if (sign === '+') {
        // Z + số -> xuyên qua mặt bàn thêm <num> mm
        const totalDepth = thk + num;
        const zVal = zZeroMode === 'top' ? -totalDepth : -num;
        return { zVal, totalDepth, isFormula: true, isThrough: true, normalizedExpr: num > 0 ? `Z+${num}` : 'Z' };
      } else {
        // Z - số -> tụt ngược lên trên mặt bàn <num> mm (còn cách mặt bàn <num> mm)
        const clearance = Math.min(thk - 0.2, num);
        const totalDepth = Math.max(0.2, thk - clearance);
        const zVal = zZeroMode === 'top' ? -totalDepth : clearance;
        return { zVal, totalDepth, isFormula: true, isThrough: false, normalizedExpr: `Z-${num}` };
      }
    }
    const asNum = parseFloat(raw.replace(/,/g, '.'));
    if (Number.isFinite(asNum) && asNum > 0) {
      const d = Math.max(0.2, Math.min(thk + 5, asNum));
      const zVal = zZeroMode === 'top' ? -d : (thk - d);
      return { zVal, totalDepth: d, isFormula: false, isThrough: d >= thk, normalizedExpr: String(asNum) };
    }
  }

  if (through) {
    const totalDepth = thk + extraDef;
    const zVal = zZeroMode === 'top' ? -totalDepth : -extraDef;
    return { zVal, totalDepth, isFormula: true, isThrough: true, normalizedExpr: `Z+${extraDef}` };
  }

  const d = Math.max(0.2, Math.min(thk - 0.2, Number(fallbackDepthMm) || 9.0));
  const zVal = zZeroMode === 'top' ? -d : (thk - d);
  return { zVal, totalDepth: d, isFormula: false, isThrough: false, normalizedExpr: String(d) };
}

export function formatDepthSpecForUi(rule, defaultExtra = 0.05) {
  if (!rule) return '0';
  const raw = String(rule.depthExpr ?? '').trim();
  if (raw) return raw;
  if (rule.through) return `Z+${defaultExtra}`;
  return String(rule.depthMm ?? 0);
}

export function getStrategyColor(strategy) {
  return STRATEGY_COLORS[strategy] || STRATEGY_COLORS.pocket;
}

// Gán Dao & Độ sâu mặc định theo từng Layer CNC (khớp 100% sheet-3.nc & sheet-4.nc)
export const DEFAULT_LAYER_RULES = {
  _ABF_CUTTING_LINES: { enabled: true,  toolNum: 4, strategy: 'outside', depthMm: 0,    through: true,  label: 'Cắt đứt biên dạng tấm', color: STRATEGY_COLORS.outside, order: 90 },
  ABF_CHOT_D5:        { enabled: true,  toolNum: 4, strategy: 'drill',   depthMm: 12.0, through: false, label: 'Khoan chốt Ø5',         color: STRATEGY_COLORS.drill,   order: 10 },
  ABF_KM:             { enabled: true,  toolNum: 4, strategy: 'drill',   depthMm: 6.0,  through: false, label: 'Khoan mồi bản lề (ABF_KM)', color: STRATEGY_COLORS.drill, order: 11 },
  ABF_KhuDao:         { enabled: true,  toolNum: 4, strategy: 'drill',   depthMm: 0,    through: true,  label: 'Khử góc dao Ø5',        color: STRATEGY_COLORS.drill,   order: 12 },
  ABF_CAM_D16:        { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 14.0, through: false, label: 'Phay lỗ Cam Ø16',       color: STRATEGY_COLORS.pocket,  order: 20 },
  ABF_BLE:            { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 12.5, through: false, label: 'Bản lề chén Ø35 (ABF_BLE)', color: STRATEGY_COLORS.pocket, order: 25 },
  ABF_CHAN_CHO:       { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 11.5, through: false, label: 'Phay mộng Chân Chó',    color: STRATEGY_COLORS.pocket,  order: 30 },
  ABF_RANH_HAU_7MM:   { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 9.0,  through: false, label: 'Bào rãnh hậu 7mm',      color: STRATEGY_COLORS.pocket,  order: 40 },
  ABF_BVE:            { enabled: true,  toolNum: 4, strategy: 'on',      depthMm: 15.5, through: false, label: 'Đường bảo vệ xẻ rãnh (ABF_BVE)', color: STRATEGY_COLORS.on, order: 41 },
  ABF_XE_RANH:        { enabled: true,  toolNum: 4, strategy: 'on',      depthMm: 15.5, through: false, label: 'Zigzag xẻ rãnh uốn cong (ABF_XE_RANH)', color: STRATEGY_COLORS.on, order: 42 },
  ABF_RANH_XUONG:     { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 7.0,  through: false, label: 'Rãnh khấu xương vào dưỡng (ABF_RANH_XUONG)', color: STRATEGY_COLORS.pocket, order: 43 },
  ABF_RANH_LED18MM:   { enabled: true,  toolNum: 5, strategy: 'pocket',  depthMm: 7.0,  through: false, label: 'Bào rãnh LED 18mm',     color: STRATEGY_COLORS.pocket,  order: 50 },
  ABF_RANH_NEP_18MM:  { enabled: true,  toolNum: 5, strategy: 'pocket',  depthMm: 7.0,  through: false, label: 'Bào rãnh nẹp 18mm',     color: STRATEGY_COLORS.pocket,  order: 52 },
  ABF_RANH_NEP_40MM:  { enabled: true,  toolNum: 5, strategy: 'pocket',  depthMm: 7.0,  through: false, label: 'Bào rãnh nẹp 40mm',     color: STRATEGY_COLORS.pocket,  order: 54 },
  ABF_RANH_NEP_T:     { enabled: true,  toolNum: 4, strategy: 'pocket',  depthMm: 5.0,  through: false, label: 'Bào rãnh nẹp T',        color: STRATEGY_COLORS.pocket,  order: 45 },
};

export const NON_CUTTING_LAYERS = [
  { name: '_ABF_SHEET_BORDER', label: 'Khổ ván 1220×2440', color: '#94a3b8' },
  { name: '_ABF_LABEL',        label: 'Tem nhãn & Chiều vân', color: '#64748b' },
  { name: '_ABF_EDGE_BANDING', label: 'Mũi tên dán cạnh', color: '#ec4899' },
  { name: '_ABF_PART_BORDER',  label: 'Khung tham chiếu Mặt 2', color: '#0ea5e9' },
  { name: 'ABF_MO_CANH',       label: 'Hướng mở cánh (Không gia công)', color: '#16a34a' },
];

export const NAMING_TOKEN_OPTIONS = [
  { value: 'none', label: '(Không dùng)' },
  { value: 'seq3', label: 'Số thứ tự (001)' },
  { value: 'seq2', label: 'Số thứ tự (01)' },
  { value: 'seq', label: 'Số thứ tự (1)' },
  { value: 'sheet_code', label: 'Mã tấm (SHEET-01)' },
  { value: 'material', label: 'Màu sắc' },
  { value: 'thickness', label: 'Độ dày' },
  { value: 'face', label: 'Mặt gia công' },
  { value: 'project', label: 'Tên dự án' },
  { value: 'tag', label: 'Tag / Nhóm' },
  { value: 'size', label: 'Khổ ván (1220x2440)' },
];

export const DEFAULT_NAMING_SLOTS = ['seq3', 'material', 'thickness', 'face'];
export const DEFAULT_NAMING_SEPS = ['_', '_', '_'];

export const DEFAULT_NC_SETTINGS = {
  activePostId: 'post_1787126308505', // Mặc định: DUNG GIANG 4 -12 [LNC] 2 (khớp sheet-3.nc / sheet-4.nc)
  zZeroMode: 'bed', // 'bed' (Z=0 mặt bàn máy, mặt ván = thkMm) | 'top' (Z=0 mặt trên ván)
  namingMode: 'material', // 'sheet' -> sheet-1.nc, sheet-2.nc... | 'material' -> Nau_17.5mm_01.nc
  customNamingEnabled: true,
  namingSlots: [...DEFAULT_NAMING_SLOTS],
  namingSeps: [...DEFAULT_NAMING_SEPS],
  stripAccent: true,
  suffixMat1: '1',
  suffixMat2: '2',

  // Tham số dự phòng tương thích ngược
  mainToolNum: 4,
  mainToolDiaMm: 5.0,
  mainRpm: 18000,
  mainCutFeed: 12000,
  mainSlowFeed: 6000,
  mainPlungeFeed: 3000,
  cutExtraThroughMm: 0.05, // Cắt âm xuống mặt bàn 0.05mm -> Z-0.050
  cutPasses: 1,
  slowdownLastMm: 100.0,   // Giảm tốc 100mm cuối trên tấm nhỏ chống xê dịch phôi

  useGrooveTool: true,
  grooveToolNum: 5,
  grooveToolDiaMm: 6.0,
  grooveToolMinWidthMm: 10.0,
  grooveRpm: 18000,
  grooveFeed: 12000,
  groovePlungeFeed: 3000,

  chotDepthMm: 12.0,
  camDepthMm: 14.0,
  chanChoDepthMm: 11.5,
  smallGrooveDepthMm: 9.0,
  bigGrooveDepthMm: 7.0,
  khuDaoThrough: true,

  clampCode: '',
  unclampCode: '',
};

function fmt3(n) {
  return (Number(n) || 0).toFixed(3);
}

function fmtSafeZ(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(1) : '40.0';
}

function formatComment(post, text) {
  const mode = String(post?.comment || 'off').trim().toLowerCase();
  if (!mode || mode === 'off' || mode === 'none') return '';
  const clean = String(text || '').replace(/[()]/g, '').trim();
  if (!clean) return '';
  if (mode.startsWith(';')) return `; ${clean}`;
  return `( ${clean} )`;
}

export function expandPostTemplate(tplStr, post, vars = {}) {
  if (!tplStr) return [];
  const safeVal = fmtSafeZ(post?.safe_z ?? 40);
  const clearVal = fmtSafeZ(post?.clear_z ?? post?.safe_z ?? 40);
  const toolNote = formatComment(post, vars.toolNote || `T${vars.toolNum} - Dao ${vars.toolDia}mm`);

  let s = String(tplStr)
    .replace(/([Zz])\s*\{safe_z\}/g, `$1${safeVal}`)
    .replace(/\{safe_z\}/g, `Z${safeVal}`)
    .replace(/([Zz])\s*\{clear_z\}/g, `$1${clearVal}`)
    .replace(/\{clear_z\}/g, `Z${clearVal}`)
    .replace(/\{tool_number\}/g, String(vars.toolNum ?? 1))
    .replace(/\{rpm\}/g, String(vars.rpm ?? 18000))
    .replace(/\{spindle_on\}/g, String(vars.spindleOn || post?.spindle_on || 'M03'))
    .replace(/\{spindle_off\}/g, String(vars.spindleOff || post?.spindle_off || 'M05'))
    .replace(/\{cool_on\}/g, String(post?.cool_on || ''))
    .replace(/\{cool_off\}/g, String(post?.cool_off || ''))
    .replace(/\{clamp\}/g, String(vars.clamp || ''))
    .replace(/\{unclamp\}/g, String(vars.unclamp || ''))
    .replace(/\{tool_notes\}/g, toolNote);

  return s
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function sortNearestNeighbor(items, getXY, startX = 0, startY = 0) {
  const rem = items.slice();
  const out = [];
  let cx = startX;
  let cy = startY;
  while (rem.length > 0) {
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < rem.length; i++) {
      const [ix, iy] = getXY(rem[i]);
      const dx = ix - cx;
      const dy = iy - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    const picked = rem.splice(bestIdx, 1)[0];
    const [px, py] = getXY(picked);
    cx = px;
    cy = py;
    out.push(picked);
  }
  return out;
}

function polygonSignedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function cleanClosedPolygon(rawPts) {
  if (!Array.isArray(rawPts) || rawPts.length < 3) return [];
  const dedup = [];
  for (const p of rawPts) {
    const x = Number(p[0]), y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (dedup.length === 0 || Math.hypot(x - dedup[dedup.length - 1][0], y - dedup[dedup.length - 1][1]) > 0.02) {
      dedup.push([x, y]);
    }
  }
  if (dedup.length > 2 && Math.hypot(dedup[0][0] - dedup[dedup.length - 1][0], dedup[0][1] - dedup[dedup.length - 1][1]) <= 0.02) {
    dedup.pop();
  }
  if (dedup.length < 3) return dedup;

  const out = [];
  const n = dedup.length;
  for (let i = 0; i < n; i++) {
    const prev = dedup[(i - 1 + n) % n];
    const curr = dedup[i];
    const next = dedup[(i + 1) % n];
    const v1x = curr[0] - prev[0], v1y = curr[1] - prev[1];
    const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 0.02 || l2 < 0.02) continue;
    const cross = Math.abs((v1x * v2y - v1y * v2x) / (l1 * l2));
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    if (cross < 1e-3 && dot > 0.999) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : dedup;
}

export function offsetPolygonOutwardCW(rawPts, offsetDist) {
  let pts = cleanClosedPolygon(rawPts);
  if (pts.length < 3) return [];
  if (polygonSignedArea(pts) < 0) pts = pts.slice().reverse();

  const n = pts.length;
  const r = Math.max(0, Number(offsetDist) || 0);
  if (r < 1e-4) return pts.slice().reverse();

  const outCCW = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const dx1 = curr[0] - prev[0], dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
    const l1 = Math.hypot(dx1, dy1) || 1;
    const l2 = Math.hypot(dx2, dy2) || 1;
    const e1x = dx1 / l1, e1y = dy1 / l1;
    const e2x = dx2 / l2, e2y = dy2 / l2;

    const n1x = e1y, n1y = -e1x;
    const n2x = e2y, n2y = -e2x;

    const denom = e1x * e2y - e1y * e2x;
    if (Math.abs(denom) < 1e-4) {
      outCCW.push([curr[0] + n1x * r, curr[1] + n1y * r]);
    } else {
      const rx = (n2x - n1x) * r;
      const ry = (n2y - n1y) * r;
      const t = (rx * e2y - ry * e2x) / denom;
      const tClamped = Math.max(-r * 2.5, Math.min(r * 2.5, t));
      outCCW.push([
        curr[0] + n1x * r + e1x * tClamped,
        curr[1] + n1y * r + e1y * tClamped,
      ]);
    }
  }

  const cw = outCCW.reverse();
  let startIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < cw.length; i++) {
    const score = cw[i][1] - cw[i][0] * 0.25;
    if (score > bestScore) {
      bestScore = score;
      startIdx = i;
    }
  }
  return [...cw.slice(startIdx), ...cw.slice(0, startIdx)];
}

/**
 * Sinh tập điểm ứng viên xuống dao trên biên dạng cắt kín đã offset (ưu tiên nằm trên cạnh thẳng cách góc >= cornerMarginMm).
 */
export function buildContourEntryCandidates(pts, cornerMarginMm = 20) {
  const n = Array.isArray(pts) ? pts.length : 0;
  if (n < 3) return [];
  const margin = Math.max(0, Number(cornerMarginMm) || 0);
  const cands = [];

  for (let ei = 0; ei < n; ei++) {
    const a = pts[ei];
    const b = pts[(ei + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) continue;

    if (len >= margin * 2 && margin > 0) {
      const tMin = margin / len;
      const tMax = 1 - tMin;
      const usableLen = len - margin * 2;
      const steps = Math.max(2, Math.min(8, Math.ceil(usableLen / 60)));
      for (let s = 0; s <= steps; s++) {
        const t = tMin + ((tMax - tMin) * s) / steps;
        cands.push({
          edgeIdx: ei,
          t,
          tMin,
          tMax,
          ax: a[0],
          ay: a[1],
          bx: b[0],
          by: b[1],
          x: a[0] + dx * t,
          y: a[1] + dy * t,
        });
      }
    } else if (len >= 10) {
      const t = 0.5;
      cands.push({
        edgeIdx: ei,
        t,
        tMin: t,
        tMax: t,
        ax: a[0],
        ay: a[1],
        bx: b[0],
        by: b[1],
        x: a[0] + dx * t,
        y: a[1] + dy * t,
      });
    }
  }

  if (cands.length === 0) {
    for (let i = 0; i < n; i++) {
      cands.push({
        edgeIdx: i,
        t: 0,
        tMin: 0,
        tMax: 0,
        ax: pts[i][0],
        ay: pts[i][1],
        bx: pts[i][0],
        by: pts[i][1],
        x: pts[i][0],
        y: pts[i][1],
      });
    }
  }
  return cands;
}

/**
 * Tối ưu toàn cục điểm xuống dao cho chuỗi biên dạng cắt theo đúng thứ tự cắt cố định (DP + tinh chỉnh liên tục):
 * Tối thiểu hóa tổng quãng đường chạy không G0: dist(startXY, e_0) + sum(dist(e_k, e_{k+1})).
 */
export function optimizeCuttingEntryPoints(contours, startXY = [0, 0], cornerMarginMm = 20) {
  const m = Array.isArray(contours) ? contours.length : 0;
  if (m === 0) return [];

  const candLists = contours.map((pts) => buildContourEntryCandidates(pts, cornerMarginMm));
  const dp = new Array(m);
  const parent = new Array(m);

  // Bước 1: Quy hoạch động toàn cục (DP) chọn cạnh & điểm khởi đầu tốt nhất trên toàn tờ ván
  const c0 = candLists[0];
  dp[0] = new Float64Array(c0.length);
  parent[0] = new Int32Array(c0.length);
  for (let j = 0; j < c0.length; j++) {
    dp[0][j] = Math.hypot(c0[j].x - startXY[0], c0[j].y - startXY[1]);
    parent[0][j] = -1;
  }

  for (let k = 1; k < m; k++) {
    const prevC = candLists[k - 1];
    const currC = candLists[k];
    const prevDp = dp[k - 1];
    const currDp = new Float64Array(currC.length);
    const currPar = new Int32Array(currC.length);
    for (let j = 0; j < currC.length; j++) {
      const cx = currC[j].x;
      const cy = currC[j].y;
      let bestCost = Infinity;
      let bestP = 0;
      for (let p = 0; p < prevC.length; p++) {
        const cost = prevDp[p] + Math.hypot(cx - prevC[p].x, cy - prevC[p].y);
        if (cost < bestCost) {
          bestCost = cost;
          bestP = p;
        }
      }
      currDp[j] = bestCost;
      currPar[j] = bestP;
    }
    dp[k] = currDp;
    parent[k] = currPar;
  }

  let bestLast = 0;
  let bestTotal = Infinity;
  const lastDp = dp[m - 1];
  for (let j = 0; j < lastDp.length; j++) {
    if (lastDp[j] < bestTotal) {
      bestTotal = lastDp[j];
      bestLast = j;
    }
  }

  const chosen = new Array(m);
  let idx = bestLast;
  for (let k = m - 1; k >= 0; k--) {
    chosen[k] = { ...candLists[k][idx] };
    idx = parent[k][idx];
  }

  // Bước 2: Tinh chỉnh liên tục dọc trên từng cạnh an toàn [tMin, tMax] (tìm cực tiểu lồi bằng golden-section search)
  const phi = (Math.sqrt(5) - 1) * 0.5;
  for (let iter = 0; iter < 4; iter++) {
    for (let k = 0; k < m; k++) {
      const c = chosen[k];
      if (!(c.tMax > c.tMin + 1e-6)) continue;
      const prevPt = k === 0 ? startXY : [chosen[k - 1].x, chosen[k - 1].y];
      const nextPt = k < m - 1 ? [chosen[k + 1].x, chosen[k + 1].y] : null;
      const dx = c.bx - c.ax;
      const dy = c.by - c.ay;
      const evalCost = (t) => {
        const px = c.ax + dx * t;
        const py = c.ay + dy * t;
        let d = Math.hypot(px - prevPt[0], py - prevPt[1]);
        if (nextPt) d += Math.hypot(px - nextPt[0], py - nextPt[1]);
        return d;
      };

      let lo = c.tMin;
      let hi = c.tMax;
      let x1 = hi - phi * (hi - lo);
      let x2 = lo + phi * (hi - lo);
      let f1 = evalCost(x1);
      let f2 = evalCost(x2);
      for (let step = 0; step < 18; step++) {
        if (f1 < f2) {
          hi = x2;
          x2 = x1;
          f2 = f1;
          x1 = hi - phi * (hi - lo);
          f1 = evalCost(x1);
        } else {
          lo = x1;
          x1 = x2;
          f1 = f2;
          x2 = lo + phi * (hi - lo);
          f2 = evalCost(x2);
        }
      }
      const tOpt = (lo + hi) * 0.5;
      c.t = tOpt;
      c.x = c.ax + dx * tOpt;
      c.y = c.ay + dy * tOpt;
    }
  }

  return chosen;
}

/**
 * Xoay lại vòng cắt kín bắt đầu đúng tại điểm xuống dao `entry` (kể cả khi nằm giữa cạnh thẳng).
 */
export function rotateContourToEntry(pts, entry) {
  const n = pts.length;
  if (!entry || n < 3) return pts;
  const ei = entry.edgeIdx;
  const raw = [];
  if (entry.t <= 1e-5) {
    for (let i = 0; i < n; i++) raw.push(pts[(ei + i) % n]);
  } else if (entry.t >= 1 - 1e-5) {
    for (let i = 0; i < n; i++) raw.push(pts[(ei + 1 + i) % n]);
  } else {
    raw.push([entry.x, entry.y]);
    for (let i = 1; i <= n; i++) raw.push(pts[(ei + i) % n]);
  }

  const out = [];
  for (const p of raw) {
    if (out.length === 0 || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 1e-3) {
      out.push(p);
    }
  }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-3) {
    out.pop();
  }
  return out;
}

/**
 * Phát lệnh G1 chạy trọn 1 vòng cắt kín bắt đầu/kết thúc tại loopPts[0],
 * có hỗ trợ giảm tốc mượt đúng `slowDist` mm cuối (tự nối mượt qua góc khi điểm xuống dao nằm trên cạnh).
 */
function emitClosedContourPass(writer, loopPts, feed, slowFeed, slowDist) {
  const m = loopPts.length;
  if (m < 2) return;
  const useSlow = slowDist > 1 && slowFeed > 0 && slowFeed < feed;
  if (!useSlow) {
    for (let i = 1; i <= m; i++) {
      const p = loopPts[i % m];
      writer.feedXY(p[0], p[1], feed);
    }
    return;
  }

  let totalLen = 0;
  const segLens = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const a = loopPts[i];
    const b = loopPts[(i + 1) % m];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLens[i] = l;
    totalLen += l;
  }

  if (slowDist >= totalLen - 5) {
    for (let i = 1; i <= m; i++) {
      const p = loopPts[i % m];
      writer.feedXY(p[0], p[1], slowFeed);
    }
    return;
  }

  const fullLimit = totalLen - slowDist;
  let acc = 0;
  for (let i = 0; i < m; i++) {
    const a = loopPts[i];
    const b = loopPts[(i + 1) % m];
    const l = segLens[i];
    if (l < 1e-4) continue;
    if (acc + l <= fullLimit + 1e-3) {
      writer.feedXY(b[0], b[1], feed);
    } else if (acc < fullLimit - 1e-3) {
      const ratio = (fullLimit - acc) / l;
      writer.feedXY(a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, feed);
      writer.feedXY(b[0], b[1], slowFeed);
    } else {
      writer.feedXY(b[0], b[1], slowFeed);
    }
    acc += l;
  }
}

class ModalGcodeWriter {
  constructor(safeZ) {
    this.safeZStr = fmtSafeZ(safeZ);
    this.lines = [];
    this.opSpans = []; // Ghi lại dải dòng cho từng nguyên công để Simulator chia nhóm cực chuẩn!
    this.resetModal();
  }

  beginOpSpan(id, label, layer, toolNum, toolDia, color, strategy = 'pocket') {
    this.opSpans.push({
      id,
      label,
      layer,
      toolNum,
      toolDia,
      color,
      strategy,
      startLine: this.lines.length,
      endLine: this.lines.length,
    });
  }

  endOpSpan() {
    if (this.opSpans.length > 0) {
      this.opSpans[this.opSpans.length - 1].endLine = this.lines.length;
    }
  }

  resetModal() {
    this.cx = null;
    this.cy = null;
    this.cz = null;
    this.cf = null;
  }

  pushRaw(lineOrArr) {
    if (Array.isArray(lineOrArr)) {
      for (const l of lineOrArr) {
        if (l) this.lines.push(l);
      }
    } else if (lineOrArr) {
      this.lines.push(lineOrArr);
    }
  }

  retractSafeZ() {
    this.lines.push(`G0 Z${this.safeZStr}`);
    this.cz = Number(this.safeZStr);
  }

  rapidXY(x, y) {
    const sx = fmt3(x);
    const sy = fmt3(y);
    const parts = ['G0'];
    if (this.cx !== sx) { parts.push(`X${sx}`); this.cx = sx; }
    if (this.cy !== sy) { parts.push(`Y${sy}`); this.cy = sy; }
    if (parts.length > 1) this.lines.push(parts.join(' '));
  }

  plungeZ(z, feed) {
    const sz = fmt3(z);
    const sf = Math.round(Number(feed) || 3000);
    if (this.cf !== sf) {
      this.lines.push(`G1 Z${sz} F${sf}`);
      this.cf = sf;
    } else {
      this.lines.push(`G1 Z${sz}`);
    }
    this.cz = Number(sz);
  }

  feedXY(x, y, feed) {
    const sx = fmt3(x);
    const sy = fmt3(y);
    const sf = Math.round(Number(feed) || 12000);
    const parts = ['G1'];
    if (this.cx !== sx) { parts.push(`X${sx}`); this.cx = sx; }
    if (this.cy !== sy) { parts.push(`Y${sy}`); this.cy = sy; }
    if (parts.length === 1) return;
    if (this.cf !== sf) {
      parts.push(`F${sf}`);
      this.cf = sf;
    }
    this.lines.push(parts.join(' '));
  }

  toString() {
    return this.lines.join('\r\n') + '\r\n';
  }
}

function emitRectToolpath(writer, cx, cy, halfU, halfV, uVec, vVec, toolRadius, zTarget, plungeFeed, cutFeed, strategy = 'pocket', stepoverRatio = 0.72, cutDir = '', isCenterline = false) {
  const toXY = (du, dv) => [
    cx + uVec[0] * du + vVec[0] * dv,
    cy + uVec[1] * du + vVec[1] * dv,
  ];
  const dir = normalizeCutDirection(strategy, cutDir);

  // 0. Đường xẻ rãnh uốn cong (ABF_XE_RANH) hoặc cắt giữa trên rãnh hẹp <= đường kính dao -> chạy ĐÚNG 1 đường tâm thẳng
  if (isCenterline || ((strategy === 'on' || strategy === 'center') && halfV <= toolRadius + 0.25)) {
    const [x0, y0] = toXY(-halfU, 0);
    const [x1, y1] = toXY(halfU, 0);
    writer.rapidXY(x0, y0);
    writer.plungeZ(zTarget, plungeFeed);
    writer.feedXY(x1, y1, cutFeed);
    writer.retractSafeZ();
    return;
  }

  // 1. Cắt ngoài / Cắt trong / Trên đường (Cắt giữa): chạy ĐÚNG 1 vòng biên dạng chuẩn theo offset bán kính dao & hướng CW/CCW
  if (strategy === 'outside' || strategy === 'inside' || strategy === 'on' || strategy === 'center') {
    const offset = strategy === 'outside' ? toolRadius : (strategy === 'inside' ? -toolRadius : 0);
    const ru = Math.max(0.1, halfU + offset);
    const rv = Math.max(0.1, halfV + offset);
    if (rv <= 0.12 && ru > 0.12) {
      const [x0, y0] = toXY(-ru, 0);
      const [x1, y1] = toXY(ru, 0);
      writer.rapidXY(x0, y0);
      writer.plungeZ(zTarget, plungeFeed);
      writer.feedXY(x1, y1, cutFeed);
      writer.retractSafeZ();
      return;
    }
    if (ru <= 0.12 && rv > 0.12) {
      const [x0, y0] = toXY(0, -rv);
      const [x1, y1] = toXY(0, rv);
      writer.rapidXY(x0, y0);
      writer.plungeZ(zTarget, plungeFeed);
      writer.feedXY(x1, y1, cutFeed);
      writer.retractSafeZ();
      return;
    }
    const p0 = toXY(ru, rv);
    const p1 = toXY(-ru, rv);
    const p2 = toXY(-ru, -rv);
    const p3 = toXY(ru, -rv);
    const loop = dir === 'ccw' ? [p0, p1, p2, p3, p0] : [p0, p3, p2, p1, p0];
    writer.rapidXY(loop[0][0], loop[0][1]);
    writer.plungeZ(zTarget, plungeFeed);
    for (let i = 1; i < loop.length; i++) {
      writer.feedXY(loop[i][0], loop[i][1], cutFeed);
    }
    writer.retractSafeZ();
    return;
  }

  // 2. Hạ nền (Pocket): vét kín toàn bộ lòng hình chữ nhật (Trong ra ngoài / Ngoài vào trong)
  const effU = Math.max(0, halfU - toolRadius);
  const effV = Math.max(0, halfV - toolRadius);

  if (effV <= 0.08 && effU > 0.1) {
    const [x0, y0] = toXY(-effU, 0);
    const [x1, y1] = toXY(effU, 0);
    writer.rapidXY(x0, y0);
    writer.plungeZ(zTarget, plungeFeed);
    writer.feedXY(x1, y1, cutFeed);
    writer.retractSafeZ();
    return;
  }
  if (effU <= 0.08 && effV > 0.1) {
    const [x0, y0] = toXY(0, -effV);
    const [x1, y1] = toXY(0, effV);
    writer.rapidXY(x0, y0);
    writer.plungeZ(zTarget, plungeFeed);
    writer.feedXY(x1, y1, cutFeed);
    writer.retractSafeZ();
    return;
  }

  const step = Math.max(1.2, toolRadius * 2 * Math.max(0.25, Math.min(0.95, stepoverRatio)));
  const minSpan = Math.min(effU, effV);
  const ringCount = Math.max(1, Math.ceil(minSpan / step));
  const ringIndices = [];
  for (let rIdx = 1; rIdx <= ringCount; rIdx++) ringIndices.push(rIdx);
  if (dir === 'out_in') ringIndices.reverse();

  let started = false;
  for (const rIdx of ringIndices) {
    const t = rIdx / ringCount;
    const ru = Math.max(0.2, effU - minSpan * (1 - t));
    const rv = Math.max(0.2, effV - minSpan * (1 - t));
    const p0 = toXY(ru, rv);
    const p1 = toXY(-ru, rv);
    const p2 = toXY(-ru, -rv);
    const p3 = toXY(ru, -rv);
    if (!started) {
      writer.rapidXY(p0[0], p0[1]);
      writer.plungeZ(zTarget, plungeFeed);
      started = true;
    } else {
      writer.feedXY(p0[0], p0[1], cutFeed);
    }
    writer.feedXY(p3[0], p3[1], cutFeed);
    writer.feedXY(p2[0], p2[1], cutFeed);
    writer.feedXY(p1[0], p1[1], cutFeed);
    writer.feedXY(p0[0], p0[1], cutFeed);
  }
  if (started) writer.retractSafeZ();
}

/**
 * Tìm dao vật lý theo số ổ dao (T) trong bảng khai báo dao
 */
export function resolveToolByNumber(toolNum, toolDb, fallbackCfg = DEFAULT_NC_SETTINGS) {
  const db = Array.isArray(toolDb) && toolDb.length > 0 ? toolDb : DEFAULT_TOOL_DATABASE;
  const n = parseInt(toolNum, 10) || 4;
  const found = db.find((t) => parseInt(t.number, 10) === n);
  if (found) {
    return {
      number: parseInt(found.number, 10),
      name: found.name || `Dao T${found.number}`,
      type: found.type || 'endmill',
      diaMm: Math.max(1.5, Number(found.diaMm) || 5.0),
      stepoverPct: Math.max(10, Math.min(100, Number(found.stepoverPct) || 50)),
      passDepthMm: Math.max(1, Number(found.passDepthMm ?? found.stepdownMm) || 20.0),
      rpm: Math.max(1000, parseInt(found.rpm, 10) || 18000),
      feed: Math.max(200, parseInt(found.feed, 10) || 12000),
      plunge: Math.max(100, parseInt(found.plunge, 10) || 3000),
      slowFeed: Math.max(200, parseInt(found.slowFeed, 10) || 6000),
      spindleOn: String(found.spindleOn || '').trim(),
      spindleOff: String(found.spindleOff || '').trim(),
      note: String(found.note || '').trim(),
    };
  }
  const isGrv = n === parseInt(fallbackCfg.grooveToolNum, 10);
  return {
    number: n,
    name: `Dao T${n}`,
    type: 'endmill',
    diaMm: isGrv ? (Number(fallbackCfg.grooveToolDiaMm) || 6.0) : (Number(fallbackCfg.mainToolDiaMm) || 5.0),
    stepoverPct: 50,
    passDepthMm: 20.0,
    rpm: isGrv ? (parseInt(fallbackCfg.grooveRpm, 10) || 18000) : (parseInt(fallbackCfg.mainRpm, 10) || 18000),
    feed: isGrv ? (parseInt(fallbackCfg.grooveFeed, 10) || 12000) : (parseInt(fallbackCfg.mainCutFeed, 10) || 12000),
    plunge: isGrv ? (parseInt(fallbackCfg.groovePlungeFeed, 10) || 3000) : (parseInt(fallbackCfg.mainPlungeFeed, 10) || 3000),
    slowFeed: parseInt(fallbackCfg.mainSlowFeed, 10) || 6000,
    spindleOn: '',
    spindleOff: '',
    note: '',
  };
}

/**
 * Quét toàn bộ danh sách Layer xuất hiện trên 1 hoặc nhiều tờ ván + đếm số đối tượng
 */
export function getCutItemKey(item, idx = 0) {
  if (item?.panel?.solidId) return String(item.panel.solidId);
  if (item?.panel?.panelId != null) return `pid_${item.panel.panelId}_${idx}`;
  return `idx_${idx}`;
}

/**
 * Tính thứ tự cắt biên dạng cho các chi tiết trên 1 tấm:
 * - Mặc định: Nhỏ cắt trước -> Lớn cắt sau; nếu tương đương diện tích -> Ngoài (gần mép ván) trước -> Trong sau.
 * - Nếu có `sheet.manualCutOrder` (mảng key do người dùng click chọn tay):
 *   các chi tiết được chọn tay lên đầu đúng thứ tự 1, 2, ...; các chi tiết còn lại tự xoay lại thứ tự phía sau.
 */
export function computeSheetCutOrder(sheet) {
  const items = Array.isArray(sheet?.items) ? sheet.items : [];
  const W = Number(sheet?.sheetW) || 1220;
  const H = Number(sheet?.sheetH) || 2440;

  const entries = items.map((item, idx) => {
    const key = getCutItemKey(item, idx);
    const poly = Array.isArray(item.poly) && item.poly.length >= 3 ? item.poly : null;
    const area = poly ? Math.abs(polygonSignedArea(poly)) : Math.max(0, (Number(item.w) || 0) * (Number(item.h) || 0));
    const cx = (Number(item.x) || 0) + (Number(item.w) || 0) * 0.5;
    const cy = (Number(item.y) || 0) + (Number(item.h) || 0) * 0.5;
    // Khoảng cách tới mép ngoài gần nhất của tấm ván (nhỏ = ở ngoài, lớn = ở trong)
    const edgeDist = Math.min(cx, Math.max(0, W - cx), cy, Math.max(0, H - cy));
    return { item, idx, key, area, cx, cy, edgeDist };
  });

  const defaultSorted = [...entries].sort((a, b) => {
    if (Math.abs(a.area - b.area) > 100) return a.area - b.area;
    if (Math.abs(a.edgeDist - b.edgeDist) > 5) return a.edgeDist - b.edgeDist;
    if (Math.abs(a.cy - b.cy) > 5) return a.cy - b.cy;
    return a.cx - b.cx;
  });

  const manualList = Array.isArray(sheet?.manualCutOrder) ? sheet.manualCutOrder : [];
  const manualPos = new Map();
  manualList.forEach((k, i) => {
    if (!manualPos.has(k)) manualPos.set(k, i);
  });

  const manualEntries = [];
  const autoEntries = [];
  for (const e of defaultSorted) {
    if (manualPos.has(e.key)) {
      manualEntries.push(e);
    } else {
      autoEntries.push(e);
    }
  }
  manualEntries.sort((a, b) => manualPos.get(a.key) - manualPos.get(b.key));

  const finalList = [...manualEntries, ...autoEntries];
  return finalList.map((e, i) => ({
    ...e,
    orderNum: i + 1,
    isManual: manualPos.has(e.key),
  }));
}

export function collectLayersFromSheets(sheets, layerRulesInput = null) {
  const rules = { ...DEFAULT_LAYER_RULES, ...(layerRulesInput || {}) };
  const map = new Map();

  const touch = (layerName, fallbackMeta) => {
    if (!map.has(layerName)) {
      const r = rules[layerName] || fallbackMeta;
      map.set(layerName, {
        name: layerName,
        count: 0,
        enabled: r.enabled !== false,
        toolNum: parseInt(r.toolNum, 10) || 4,
        strategy: r.strategy || 'pocket',
        depthMm: Number(r.depthMm) || 0,
        through: Boolean(r.through),
        label: r.label || layerName,
        color: getStrategyColor(r.strategy || 'pocket'),
        order: Number(r.order) || 55,
      });
    }
    map.get(layerName).count++;
  };

  for (const sh of (sheets || [])) {
    // Tấm 1 mặt (!hasFlipPartner && !isFlipSheet): cắt biên dạng.
    // Tấm 2 mặt: Mặt 1 (hasFlipPartner && !isFlipSheet) KHÔNG cắt biên dạng; Mặt 2 (isFlipSheet) mới cắt đứt!
    const shouldCutSheet = sh.isFlipSheet ? true : !sh.hasFlipPartner;
    for (const it of (sh.items || [])) {
      if (shouldCutSheet && it.poly && it.poly.length >= 3) {
        touch('_ABF_CUTTING_LINES', DEFAULT_LAYER_RULES._ABF_CUTTING_LINES);
      }
      for (const h of (it.holes || [])) {
        const isHingeCup = h.type === 'hinge_cup';
        const isHingePilot = h.type === 'hinge_pilot';
        const isKd = h.type === 'khudao' || String(h.tag || '').toUpperCase().includes('KHUDAO');
        const isCam = h.type === 'cam' || isHingeCup || (!isKd && !isHingePilot && (Number(h.diaMm) || 5) > 6.5);
        const lay = h.tag || (isHingeCup ? 'ABF_BLE' : (isHingePilot ? 'ABF_KM' : (isCam ? 'ABF_CAM_D16' : (isKd ? 'ABF_KhuDao' : 'ABF_CHOT_D5'))));
        touch(lay, {
          enabled: true,
          toolNum: 4,
          strategy: isCam ? 'pocket' : 'drill',
          depthMm: isKd ? 0 : (isHingeCup ? 12.5 : (isHingePilot ? 6.0 : (isCam ? 14.0 : 12.0))),
          through: isKd,
          label: lay,
          color: isKd ? '#2563eb' : (isCam ? '#d97706' : '#0891b2'),
          order: isKd ? 12 : (isHingeCup ? 25 : (isHingePilot ? 11 : (isCam ? 20 : 10))),
        });
      }
      for (const m of (it.mortises || [])) {
        touch(m.tag || 'ABF_CHAN_CHO', DEFAULT_LAYER_RULES.ABF_CHAN_CHO);
      }
      for (const g of (it.grooves || [])) {
        const lay = g.layer || 'ABF_RANH';
        const isWide = lay.toUpperCase().includes('LED') || lay.toUpperCase().includes('18') || lay.toUpperCase().includes('40');
        touch(lay, {
          enabled: true,
          toolNum: isWide ? 5 : 4,
          strategy: 'pocket',
          depthMm: isWide ? 7.0 : 9.0,
          through: false,
          label: lay,
          color: isWide ? '#9333ea' : '#ea580c',
          order: isWide ? 50 : 40,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

/**
 * Sinh toàn bộ chương trình G-Code (.nc) + danh sách nguyên công (opSpans) cho 1 tờ ván
 */
export function buildSheetNCWithMeta(sheet, postInput = null, settingsInput = {}, toolDbInput = null, layerRulesInput = null) {
  const post = postInput || DEFAULT_WORKSHOP_POSTS[0];
  const cfg = { ...DEFAULT_NC_SETTINGS, ...(settingsInput || {}) };
  const toolDb = Array.isArray(toolDbInput) && toolDbInput.length > 0 ? toolDbInput : DEFAULT_TOOL_DATABASE;
  const rules = { ...DEFAULT_LAYER_RULES, ...(layerRulesInput || {}) };
  const thkMm = Math.max(1, Number(sheet?.thkMm) || 17.5);
  const safeZ = Number(post.safe_z) || 40;

  const getRule = (layerName, fallback) => {
    const r = rules[layerName];
    if (!r) return fallback;
    return { ...fallback, ...r };
  };

  const resolveRuleDepth = (rule, overrideDepthMm = null) => {
    const expr = rule?.depthExpr != null && String(rule.depthExpr).trim() !== '' ? rule.depthExpr : '';
    const fallback = overrideDepthMm != null ? overrideDepthMm : rule?.depthMm;
    return parseDepthSpec(expr, fallback, Boolean(rule?.through), thkMm, cfg.zZeroMode, cfg.cutExtraThroughMm);
  };

  const depthToZ = (depthFromTop, through = false, depthExpr = '') => {
    return parseDepthSpec(depthExpr, depthFromTop, through, thkMm, cfg.zZeroMode, cfg.cutExtraThroughMm).zVal;
  };

  const resolveToolForRule = (rule) => {
    const base = resolveToolByNumber(rule.toolNum, toolDb, cfg);
    const rpm = Number(rule.rpm) > 0 ? Number(rule.rpm) : base.rpm;
    const feed = Number(rule.feed) > 0 ? Number(rule.feed) : base.feed;
    const plunge = Number(rule.plunge) > 0 ? Number(rule.plunge) : base.plunge;
    return { ...base, rpm, feed, plunge };
  };

  // Gom toàn bộ nguyên công theo từng (layerName + toolNum)
  const opBuckets = new Map();
  const ensureBucket = (key, meta) => {
    if (!opBuckets.has(key)) {
      opBuckets.set(key, { ...meta, drills: [], cams: [], mortises: [], grooves: [], profiles: [] });
    }
    return opBuckets.get(key);
  };

  // Tính trước bảng thứ tự cắt chi tiết (hỗ trợ cả mặc định nhỏ->lớn & sắp tay kiểu N2G)
  const cutOrderList = computeSheetCutOrder(sheet);
  const cutOrderByKey = new Map();
  cutOrderList.forEach((entry) => cutOrderByKey.set(entry.key, entry.orderNum));

  // Tấm 2 mặt: Mặt 1 (hasFlipPartner && !isFlipSheet) TUYỆT ĐỐI KHÔNG cắt đứt biên dạng để giữ nguyên khổ lật mặt!
  // Mặt 2 (isFlipSheet === true) sau khi lật nguyên khổ mới gia công mặt 2 rồi CẮT ĐỨT biên dạng!
  const shouldCutProfile = sheet?.isFlipSheet ? true : !sheet?.hasFlipPartner;

  const sheetItems = sheet?.items || [];
  for (let itemIdx = 0; itemIdx < sheetItems.length; itemIdx++) {
    const item = sheetItems[itemIdx];
    const itemKey = getCutItemKey(item, itemIdx);
    // 1. Lỗ khoan / Cam / Chốt / ABF_KhuDao
    for (const h of (item.holes || [])) {
      const dia = Number(h.diaMm) || (Number(h.r) ? Number(h.r) * 2 : 5);
      const isKhuDao = h.type === 'khudao' || String(h.tag || '').toUpperCase().includes('KHUDAO');
      const isHingeCup = h.type === 'hinge_cup';
      const isHingePilot = h.type === 'hinge_pilot';
      const isCam = h.type === 'cam' || isHingeCup || (!isKhuDao && !isHingePilot && dia > 6.5);
      const lay = h.tag || (isHingeCup ? 'ABF_BLE' : (isHingePilot ? 'ABF_KM' : (isCam ? 'ABF_CAM_D16' : (isKhuDao ? 'ABF_KhuDao' : 'ABF_CHOT_D5'))));
      const rule = getRule(lay, {
        enabled: true,
        toolNum: cfg.mainToolNum || 4,
        strategy: isCam ? 'pocket' : 'drill',
        depthMm: isHingeCup ? 12.5 : (isHingePilot ? 6.0 : (isCam ? (cfg.camDepthMm || 14.0) : (cfg.chotDepthMm || 12.0))),
        through: isKhuDao ? cfg.khuDaoThrough !== false : false,
        label: lay,
        color: isKhuDao ? '#2563eb' : (isCam ? '#d97706' : '#0891b2'),
        order: isKhuDao ? 12 : (isHingeCup ? 25 : (isHingePilot ? 11 : (isCam ? 20 : 10))),
      });
      if (rule.enabled === false) continue;

      const tool = resolveToolForRule(rule);
      const b = ensureBucket(lay, { layer: lay, rule, tool, order: rule.order || 15 });
      const zVal = depthToZ(rule.depthMm, rule.through, rule.depthExpr);
      if (isHingePilot || dia <= tool.diaMm + 0.45 || rule.strategy === 'drill') {
        b.drills.push({ x: Number(h.x), y: Number(h.y), z: zVal });
      } else {
        b.cams.push({ x: Number(h.x), y: Number(h.y), r: dia * 0.5, z: zVal });
      }
    }

    // 2. Mộng âm Chân Chó
    for (const m of (item.mortises || [])) {
      if (!m.poly || m.poly.length < 3) continue;
      const lay = m.tag || 'ABF_CHAN_CHO';
      const rule = getRule(lay, {
        enabled: true,
        toolNum: cfg.mainToolNum || 4,
        strategy: 'pocket',
        depthMm: cfg.chanChoDepthMm || 11.5,
        through: false,
        label: 'Mộng âm Chân Chó',
        color: '#15803d',
        order: 30,
      });
      if (rule.enabled === false) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [px, py] of m.poly) {
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
      const tool = resolveToolForRule(rule);
      const b = ensureBucket(lay, { layer: lay, rule, tool, order: rule.order || 30 });
      b.mortises.push({
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5,
        w: maxX - minX,
        h: maxY - minY,
        z: depthToZ(rule.depthMm, rule.through, rule.depthExpr),
      });
    }

    // 3. Bào rãnh CNC
    for (const g of (item.grooves || [])) {
      if (!g.poly || g.poly.length < 4) continue;
      const p0 = g.poly[0], p1 = g.poly[1], p3 = g.poly[3];
      const e1 = [p1[0] - p0[0], p1[1] - p0[1]];
      const e2 = [p3[0] - p0[0], p3[1] - p0[1]];
      const l1 = Math.hypot(e1[0], e1[1]);
      const l2 = Math.hypot(e2[0], e2[1]);
      if (l1 < 1 || l2 < 1) continue;
      const isL1Long = l1 >= l2;
      const len = isL1Long ? l1 : l2;
      const wid = isL1Long ? l2 : l1;
      const uVec = isL1Long ? [e1[0] / l1, e1[1] / l1] : [e2[0] / l2, e2[1] / l2];
      const vVec = isL1Long ? [e2[0] / l2, e2[1] / l2] : [e1[0] / l1, e1[1] / l1];
      let cx = 0, cy = 0;
      for (const pt of g.poly) { cx += pt[0]; cy += pt[1]; }
      cx /= g.poly.length; cy /= g.poly.length;

      const lay = g.layer || 'ABF_RANH';
      const isPathCut = Boolean(g.isCenterline || g.isPolyline);
      const defaultBig = !isPathCut && cfg.useGrooveTool && wid >= (Number(cfg.grooveToolMinWidthMm) || 10.0);
      const rule = getRule(lay, {
        enabled: true,
        toolNum: defaultBig ? (cfg.grooveToolNum || 5) : (cfg.mainToolNum || 4),
        strategy: isPathCut ? 'on' : 'pocket',
        depthMm: isPathCut ? 15.5 : (defaultBig ? (cfg.bigGrooveDepthMm || 7.0) : (cfg.smallGrooveDepthMm || 9.0)),
        through: false,
        label: lay,
        color: isPathCut ? '#e11d48' : (defaultBig ? '#9333ea' : '#ea580c'),
        order: isPathCut ? 42 : (defaultBig ? 50 : 40),
      });
      if (rule.enabled === false) continue;

      const tool = resolveToolForRule(rule);
      const b = ensureBucket(lay, { layer: lay, rule, tool, order: rule.order || (defaultBig ? 50 : 40) });
      b.grooves.push({
        cx, cy,
        halfU: len * 0.5,
        halfV: wid * 0.5,
        uVec, vVec,
        isCenterline: Boolean(g.isCenterline),
        isPolyline: Boolean(g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2),
        path2D: g.isPolyline ? g.path2D : null,
        z: depthToZ(rule.depthMm, rule.through, rule.depthExpr),
      });
    }

    // 4. Cắt biên dạng chi tiết (Tấm 1 mặt HOẶC Mặt 2 của tấm lật mặt; Mặt 1 của tấm 2 mặt tuyệt đối không cắt đứt!)
    if (shouldCutProfile && Array.isArray(item.poly) && item.poly.length >= 3) {
      const lay = '_ABF_CUTTING_LINES';
      const rule = getRule(lay, {
        enabled: true,
        toolNum: cfg.mainToolNum || 4,
        strategy: 'outside',
        depthMm: 0,
        through: true,
        label: 'Cắt đứt biên dạng tấm',
        color: '#16a34a',
        order: 90,
      });
      if (rule.enabled !== false) {
        const tool = resolveToolForRule(rule);
        const b = ensureBucket(lay, { layer: lay, rule, tool, order: 90 });
        b.profiles.push({
          poly: item.poly,
          area: Math.abs(polygonSignedArea(item.poly)),
          cutOrder: cutOrderByKey.get(itemKey) || 999999,
          panelId: item.panel?.panelId,
          panelName: item.panel?.name,
        });
      }
    }
  }

  // Sắp xếp thứ tự nguyên công tối ưu giảm thay dao:
  //   - Tất cả nguyên công khoan/phay dùng chung Dao chính T4 chạy trước -> Dao khác (T5...) -> Cắt đứt tấm (_ABF_CUTTING_LINES) cuối cùng!
  const orderedBuckets = Array.from(opBuckets.values()).sort((a, b) => {
    const aCut = a.layer === '_ABF_CUTTING_LINES' ? 1 : 0;
    const bCut = b.layer === '_ABF_CUTTING_LINES' ? 1 : 0;
    if (aCut !== bCut) return aCut - bCut;
    const aMain = a.tool.number === (cfg.mainToolNum || 4) ? 0 : 1;
    const bMain = b.tool.number === (cfg.mainToolNum || 4) ? 0 : 1;
    if (aMain !== bMain) return aMain - bMain;
    if (a.tool.number !== b.tool.number) return a.tool.number - b.tool.number;
    return a.order - b.order;
  });

  const writer = new ModalGcodeWriter(safeZ);
  let activeTool = null;

  const activateTool = (tool, noteLabel) => {
    if (activeTool === tool.number) return;
    const vars = {
      toolNum: tool.number,
      toolDia: tool.diaMm,
      rpm: tool.rpm,
      spindleOn: tool.spindleOn || '',
      spindleOff: tool.spindleOff || '',
      toolNote: tool.note || noteLabel || `T${tool.number} - ${tool.name} (${tool.diaMm}mm)`,
      clamp: cfg.clampCode || '',
      unclamp: cfg.unclampCode || '',
    };
    if (activeTool === null) {
      if (post.unit && !String(post.header || '').includes(post.unit) && post.comment !== 'off') {
        writer.pushRaw(post.unit);
      }
      writer.pushRaw(expandPostTemplate(post.header, post, vars));
      if (post.cool_on) writer.pushRaw(post.cool_on);
    } else {
      writer.pushRaw(expandPostTemplate(post.toolchange, post, vars));
    }
    activeTool = tool.number;
    writer.resetModal();
  };

  for (let bi = 0; bi < orderedBuckets.length; bi++) {
    const bk = orderedBuckets[bi];
    const tool = bk.tool;
    const tRad = tool.diaMm * 0.5;
    activateTool(tool, `T${tool.number} - ${bk.rule.label || bk.layer}`);
    writer.beginOpSpan(`op_${bi}_${bk.layer}`, `${bk.layer} (T${tool.number} • Ø${tool.diaMm})`, bk.layer, tool.number, tool.diaMm, getStrategyColor(bk.rule.strategy), bk.rule.strategy || 'pocket');

    // a. Khoan hạ thẳng
    if (bk.drills.length > 0) {
      const sorted = sortNearestNeighbor(bk.drills, (d) => [d.x, d.y]);
      for (const d of sorted) {
        writer.rapidXY(d.x, d.y);
        writer.plungeZ(d.z, tool.plunge);
        writer.retractSafeZ();
      }
    }

    // b. Gia công lỗ tròn lớn (Cam Ø16 / Bản lề D35) — Phân biệt rõ 4 kiểu cắt:
    //    - outside (Cắt ngoài): 1 vòng duy nhất bán kính R + r_dao (chạy BÊN NGOÀI đường biên)
    //    - inside  (Cắt trong): 1 vòng duy nhất bán kính R - r_dao (chạy BÊN TRONG đường biên)
    //    - center  (Trên đường / Cắt giữa): 1 vòng duy nhất bán kính R (chạy ĐÈ ĐÚNG đường biên)
    //    - pocket  (Hạ nền): nhiều vòng đồng tâm vét sạch ruột từ tâm ra R - r_dao
    if (bk.cams.length > 0) {
      const strat = bk.rule.strategy || 'pocket';
      const cutDir = normalizeCutDirection(strat, bk.rule.cutDir);
      const stepoverRatio = Math.max(20, Math.min(95, Number(tool.stepoverPct) || 75)) / 100;
      const sorted = sortNearestNeighbor(bk.cams, (h) => [h.x, h.y]);
      for (const h of sorted) {
        let rings = [];
        if (strat === 'outside') {
          rings = [h.r + tRad];
        } else if (strat === 'on' || strat === 'center') {
          rings = [Math.max(0.3, h.r)];
        } else if (strat === 'inside') {
          rings = [Math.max(0.3, h.r - tRad)];
        } else {
          // pocket (Hạ nền): nhiều vòng đồng tâm vét kín ruột (Trong ra ngoài / Ngoài vào trong)
          const targetRad = Math.max(0.3, h.r - tRad);
          const step = Math.max(1.0, tool.diaMm * stepoverRatio);
          let curR = Math.min(step, targetRad);
          while (curR < targetRad - 0.15) {
            rings.push(curR);
            curR += step;
          }
          rings.push(targetRad);
          if (cutDir === 'out_in') rings.reverse();
        }

        const segs = 48;
        const angSign = (strat !== 'pocket' && cutDir === 'ccw') ? 1 : -1;
        writer.rapidXY(h.x + rings[0], h.y);
        writer.plungeZ(h.z, tool.plunge);
        for (let ri = 0; ri < rings.length; ri++) {
          const rad = rings[ri];
          if (ri > 0) {
            writer.feedXY(h.x + rad, h.y, tool.feed);
          }
          for (let k = 1; k <= segs; k++) {
            const ang = (angSign * Math.PI * 2 * k) / segs;
            writer.feedXY(h.x + rad * Math.cos(ang), h.y + rad * Math.sin(ang), tool.feed);
          }
        }
        writer.retractSafeZ();
      }
    }

    // c. Mộng âm Chân Chó
    if (bk.mortises.length > 0) {
      const strat = bk.rule.strategy || 'pocket';
      const cutDir = normalizeCutDirection(strat, bk.rule.cutDir);
      const stepoverRatio = Math.max(20, Math.min(95, Number(tool.stepoverPct) || 75)) / 100;
      const sorted = sortNearestNeighbor(bk.mortises, (m) => [m.cx, m.cy]);
      for (const m of sorted) {
        const isHoriz = m.w >= m.h;
        const halfL = (isHoriz ? m.w : m.h) * 0.5;
        const halfT = (isHoriz ? m.h : m.w) * 0.5;
        const uVec = isHoriz ? [1, 0] : [0, 1];
        const vVec = isHoriz ? [0, 1] : [-1, 0];
        emitRectToolpath(writer, m.cx, m.cy, halfL, halfT, uVec, vVec, tRad, m.z, tool.plunge, tool.feed, strat, stepoverRatio, cutDir);
      }
    }

    // d. Bào rãnh CNC
    if (bk.grooves.length > 0) {
      const strat = bk.rule.strategy || 'pocket';
      const cutDir = normalizeCutDirection(strat, bk.rule.cutDir);
      const stepoverRatio = Math.max(20, Math.min(95, Number(tool.stepoverPct) || 75)) / 100;
      const sorted = sortNearestNeighbor(bk.grooves, (g) => [g.cx, g.cy]);
      for (const g of sorted) {
        if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
          // Đường Zigzag liền mạch (ABF_XE_RANH): hạ dao 1 lần, chạy liền toàn bộ zigzag không nhấc dao!
          const pts = cutDir === 'ccw' ? [...g.path2D].reverse() : g.path2D;
          writer.rapidXY(pts[0][0], pts[0][1]);
          writer.plungeZ(g.z, tool.plunge);
          for (let pi = 1; pi < pts.length; pi++) {
            writer.feedXY(pts[pi][0], pts[pi][1], tool.feed);
          }
          writer.retractSafeZ();
        } else {
          emitRectToolpath(writer, g.cx, g.cy, g.halfU, g.halfV, g.uVec, g.vVec, tRad, g.z, tool.plunge, tool.feed, strat, stepoverRatio, cutDir, Boolean(g.isCenterline));
        }
      }
    }

    // e. Cắt đứt biên dạng chi tiết (giữ nguyên 100% thứ tự cắt tấm + tối ưu toàn cục DP điểm xuống dao cách góc >= 20mm + giảm tốc 100mm cuối mượt qua góc)
    if (bk.profiles.length > 0) {
      bk.profiles.sort((a, b) => (a.cutOrder - b.cutOrder) || (a.area - b.area));
      const passes = Math.max(1, Math.min(5, parseInt(bk.rule.passes, 10) || parseInt(cfg.cutPasses, 10) || 1));
      const depthSpec = resolveRuleDepth(bk.rule);
      const totalCutDepth = depthSpec.totalDepth;
      const slowDist = Math.max(0, Number(cfg.slowdownLastMm) || 100.0);
      const cutDir = normalizeCutDirection(bk.rule.strategy || 'outside', bk.rule.cutDir);

      // Chuẩn bị biên dạng đã offset theo đúng chiều cắt (CW / CCW) giữ nguyên thứ tự tấm
      const preparedParts = [];
      for (const part of bk.profiles) {
        const cwPts = offsetPolygonOutwardCW(part.poly, tRad);
        if (cwPts.length < 3) continue;
        const basePts = cutDir === 'ccw' ? [cwPts[0], ...cwPts.slice(1).reverse()] : cwPts;
        preparedParts.push({ part, basePts });
      }

      // Xuất phát từ tọa độ thật của mũi dao ngay trước khi cắt (nếu chạy nối tiếp cùng dao) hoặc gốc (0, 0)
      const startXY = (writer.cx != null && writer.cy != null) ? [writer.cx, writer.cy] : [0, 0];
      const optimalEntries = optimizeCuttingEntryPoints(
        preparedParts.map((item) => item.basePts),
        startXY,
        20
      );

      for (let pi = 0; pi < preparedParts.length; pi++) {
        const { part, basePts } = preparedParts[pi];
        const pathPts = rotateContourToEntry(basePts, optimalEntries[pi]);
        if (pathPts.length < 3) continue;
        const useEndSlowdown = part.area < 550000 && slowDist > 5 && tool.slowFeed < tool.feed;
        const startPt = pathPts[0];

        writer.rapidXY(startPt[0], startPt[1]);
        for (let pIdx = 1; pIdx <= passes; pIdx++) {
          const passDepth = (totalCutDepth * pIdx) / passes;
          const passZ = cfg.zZeroMode === 'top' ? -passDepth : (thkMm - passDepth);
          writer.plungeZ(passZ, tool.plunge);
          emitClosedContourPass(
            writer,
            pathPts,
            tool.feed,
            tool.slowFeed,
            (pIdx === passes && useEndSlowdown) ? slowDist : 0
          );
        }
        writer.retractSafeZ();
      }
    }

    writer.endOpSpan();
  }

  if (activeTool === null) {
    const defTool = resolveToolByNumber(cfg.mainToolNum || 4, toolDb, cfg);
    activateTool(defTool, `T${defTool.number} - ${defTool.name}`);
  }

  if (post.cool_off) writer.pushRaw(post.cool_off);
  writer.pushRaw(
    expandPostTemplate(post.footer, post, {
      toolNum: activeTool,
      toolDia: cfg.mainToolDiaMm || 5,
      rpm: cfg.mainRpm || 18000,
      clamp: cfg.clampCode || '',
      unclamp: cfg.unclampCode || '',
    })
  );

  const gcode = writer.toString();
  return { gcode, opSpans: writer.opSpans };
}

export function buildSheetNC(sheet, postInput = null, settingsInput = {}, toolDbInput = null, layerRulesInput = null) {
  return buildSheetNCWithMeta(sheet, postInput, settingsInput, toolDbInput, layerRulesInput).gcode;
}

/**
 * Tính tên file .nc chuẩn cho toàn bộ danh sách tấm:
 * - Đồng bộ 100% số thứ tự tấm (sheetId) với Nesting 3D (SHEET-01, SHEET-02...)
 * - Tấm gia công 2 mặt (có tấm lật đi kèm): Mặt 1 & Mặt 2 giữ chung 1 số thứ tự tấm!
 * - Hỗ trợ cấu trúc đặt tên tùy chỉnh 4 thành phần + 3 ký tự phân cách kiểu N2G.
 */
function cleanFilePart(str, stripAccent = true) {
  let s = String(str || '').trim();
  if (stripAccent) {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  }
  return s.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function cleanSeparator(str) {
  const s = String(str ?? '_').replace(/[\\/:*?"<>|]+/g, '');
  return s.slice(0, 4);
}

function resolveNamingToken(token, ctx) {
  const { sheet, seq, hasFlip, stripAccent, suf1, suf2, projectName } = ctx;
  switch (token) {
    case 'seq3':
      return String(seq).padStart(3, '0');
    case 'seq2':
      return String(seq).padStart(2, '0');
    case 'seq':
      return String(seq);
    case 'sheet_code':
      return `SHEET-${String(seq).padStart(2, '0')}`;
    case 'material':
      return cleanFilePart(sheet?.materialName || sheet?.tag || 'Mac_Dinh', stripAccent) || 'Mac_Dinh';
    case 'thickness':
      return `${Number(sheet?.thkMm || 17.5)}mm`;
    case 'face':
      if (sheet?.isFlipSheet) return suf2;
      if (hasFlip) return suf1;
      return '';
    case 'project':
      return cleanFilePart(projectName || 'MiniDraw', stripAccent) || 'MiniDraw';
    case 'tag':
      return cleanFilePart(sheet?.tag || sheet?.materialName || 'VAN', stripAccent) || 'VAN';
    case 'size':
      return `${Math.round(Number(sheet?.sheetW) || 1220)}x${Math.round(Number(sheet?.sheetH) || 2440)}`;
    case 'none':
    default:
      return '';
  }
}

export function computeSheetFileNames(sheets, namingMode = 'sheet', extInput = '.nc', opts = {}) {
  const list = Array.isArray(sheets) ? sheets : [];
  let ext = String(extInput || '.nc').trim();
  if (!ext.startsWith('.')) ext = `.${ext}`;
  const stripAccent = opts?.stripAccent !== false;
  const suf1 = cleanFilePart(opts?.suffixMat1 ?? '1', stripAccent) || '1';
  const suf2 = cleanFilePart(opts?.suffixMat2 ?? '2', stripAccent) || '2';
  const projectName = opts?.projectName || 'MiniDraw';
  const useCustom = opts?.customNamingEnabled === true;
  const slots = Array.isArray(opts?.namingSlots) && opts.namingSlots.length === 4
    ? opts.namingSlots
    : DEFAULT_NAMING_SLOTS;
  const seps = Array.isArray(opts?.namingSeps) && opts.namingSeps.length === 3
    ? opts.namingSeps.map(cleanSeparator)
    : DEFAULT_NAMING_SEPS;

  // Đồng bộ số thứ tự tấm vật lý (ưu tiên sh.sheetId toàn cục từ Nesting 3D; tấm lật mặt 2 giữ nguyên số của mặt 1!)
  const frontSeqByIdx = new Array(list.length).fill(1);
  const hasFlipForFrontSeq = new Set();
  const frontSeqBySheetId = new Map();
  let nextSeq = 1;

  for (let i = 0; i < list.length; i++) {
    const sh = list[i];
    const explicitId = (sh?.sheetId != null && Number(sh.sheetId) > 0) ? Math.round(Number(sh.sheetId)) : null;
    if (!sh?.isFlipSheet) {
      const seq = explicitId != null ? explicitId : nextSeq;
      nextSeq = Math.max(nextSeq + 1, seq + 1);
      frontSeqByIdx[i] = seq;
      if (sh?.sheetId != null) frontSeqBySheetId.set(sh.sheetId, seq);
      if (sh?.hasFlipPartner) hasFlipForFrontSeq.add(seq);
    } else {
      let parentSeq = null;
      if (sh.parentSheetId != null && frontSeqBySheetId.has(sh.parentSheetId)) {
        parentSeq = frontSeqBySheetId.get(sh.parentSheetId);
      } else if (sh.sheetId != null && frontSeqBySheetId.has(sh.sheetId)) {
        parentSeq = frontSeqBySheetId.get(sh.sheetId);
      } else if (explicitId != null) {
        parentSeq = explicitId;
      } else {
        parentSeq = Math.max(1, nextSeq - 1);
      }
      frontSeqByIdx[i] = parentSeq;
      hasFlipForFrontSeq.add(parentSeq);
    }
  }

  return list.map((sh, i) => {
    const seq = frontSeqByIdx[i];
    const hasFlip = Boolean(sh?.hasFlipPartner || sh?.isFlipSheet || hasFlipForFrontSeq.has(seq));
    const faceVal = sh?.isFlipSheet ? suf2 : (hasFlip ? suf1 : '');

    if (useCustom) {
      const ctx = { sheet: sh, seq, hasFlip, stripAccent, suf1, suf2, projectName };
      let built = '';
      let hasFaceSlot = false;
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        const tok = slots[sIdx] || 'none';
        if (tok === 'face') hasFaceSlot = true;
        const val = resolveNamingToken(tok, ctx);
        if (!val) continue;
        if (!built) {
          built = val;
        } else {
          const sep = seps[sIdx - 1] ?? '_';
          built += sep + val;
        }
      }
      if (!built) {
        built = `sheet-${String(seq).padStart(2, '0')}`;
      }
      // Tránh trùng tên file giữa Mặt 1 và Mặt 2 nếu người dùng không chọn thành phần "Mặt gia công"
      if (hasFlip && !hasFaceSlot && faceVal) {
        built += `_${faceVal}`;
      }
      return `${built}${ext}`;
    }

    const faceSuffix = faceVal ? `_${faceVal}` : '';
    if (namingMode === 'material') {
      const matClean = cleanFilePart(sh?.materialName || sh?.tag || 'Mac_Dinh', stripAccent) || 'Mac_Dinh';
      const thkTxt = `${Number(sh?.thkMm || 17.5)}mm`;
      const seqPad = String(seq).padStart(2, '0');
      return `${matClean}_${thkTxt}_${seqPad}${faceSuffix}${ext}`;
    }
    return `sheet-${String(seq).padStart(2, '0')}${faceSuffix}${ext}`;
  });
}

export function computeSheetRelativePath(sheet, fileName, cfg = {}) {
  const stripAccent = cfg?.stripAccent !== false;
  const parts = [];
  if (cfg?.splitFolderByColor) {
    const matDir = cleanFilePart(sheet?.materialName || sheet?.tag || 'Mac_Dinh', stripAccent) || 'Mac_Dinh';
    parts.push(matDir);
  }
  if (cfg?.splitFolderByThk) {
    parts.push(`${Number(sheet?.thkMm || 17.5)}mm`);
  }
  parts.push(fileName);
  return parts.join('/');
}

export function buildAllSheetsNC(nestingResult, postInput = null, settingsInput = {}, toolDbInput = null, layerRulesInput = null) {
  if (!nestingResult || !Array.isArray(nestingResult.sheets) || nestingResult.sheets.length === 0) {
    return [];
  }
  const post = postInput || DEFAULT_WORKSHOP_POSTS[0];
  const cfg = { ...DEFAULT_NC_SETTINGS, ...(settingsInput || {}) };
  let ext = String(post.ext || '.nc').trim();
  if (!ext.startsWith('.')) ext = `.${ext}`;

  const names = computeSheetFileNames(nestingResult.sheets, cfg.namingMode, ext, cfg);
  return nestingResult.sheets.map((sheet, idx) => ({
    name: names[idx],
    content: buildSheetNC(sheet, post, cfg, toolDbInput, layerRulesInput),
    sheet,
  }));
}

/**
 * Phân tích mã G-Code (.nc) thực tế thành danh sách đoạn chuyển động cho Bộ Mô Phỏng Đường Dao (Tab 2 Simulator)!
 * Đảm bảo đường dao mô phỏng trùng khớp 100% với file .nc thực sự nạp vào máy CNC!
 */
export function parseGcodeToSimSegments(gcodeText, opSpans = [], safeZ = 40) {
  const lines = String(gcodeText || '').split(/\r?\n/);
  const segments = [];
  let x = 0, y = 0, z = Number(safeZ) || 40;
  let feed = 3000;
  let tool = 4;
  let modalG = 0; // 0 = G0, 1 = G1
  let totalCutLenMm = 0;
  let totalRapidLenMm = 0;
  let estSec = 0;

  const findOpForLine = (ln) => {
    for (const sp of (opSpans || [])) {
      if (ln >= sp.startLine && ln < sp.endLine) return sp;
    }
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('(') || raw.startsWith(';')) continue;
    if (/^G53\b/i.test(raw)) continue; // Bỏ qua tọa độ máy tuyệt đối ở Footer khi vẽ trên khổ ván G54

    const tMatch = raw.match(/\bT(\d+)/i);
    if (tMatch) tool = parseInt(tMatch[1], 10);

    const gMatch = raw.match(/\bG0*([01])\b/i);
    if (gMatch) modalG = parseInt(gMatch[1], 10);

    const fMatch = raw.match(/\bF([0-9.]+)/i);
    if (fMatch) feed = Math.max(100, Number(fMatch[1]) || feed);

    const xMatch = raw.match(/\bX(-?[0-9.]+)/i);
    const yMatch = raw.match(/\bY(-?[0-9.]+)/i);
    const zMatch = raw.match(/\bZ(-?[0-9.]+)/i);
    if (!xMatch && !yMatch && !zMatch) continue;

    const nx = xMatch ? Number(xMatch[1]) : x;
    const ny = yMatch ? Number(yMatch[1]) : y;
    const nz = zMatch ? Number(zMatch[1]) : z;
    const dist3D = Math.hypot(nx - x, ny - y, nz - z);
    if (dist3D < 1e-4) continue;

    let kind = 'cut';
    if (modalG === 0) {
      kind = nz > z + 0.1 ? 'retract' : 'rapid';
      totalRapidLenMm += dist3D;
      estSec += (dist3D / 25000) * 60;
    } else {
      kind = (Math.hypot(nx - x, ny - y) < 1e-3 && nz < z) ? 'plunge' : 'cut';
      totalCutLenMm += dist3D;
      estSec += (dist3D / Math.max(200, feed)) * 60;
    }

    const op = findOpForLine(i);
    segments.push({
      kind,
      x0: x, y0: y, z0: z,
      x1: nx, y1: ny, z1: nz,
      dist: dist3D,
      feed,
      tool,
      opId: op ? op.id : 'misc',
      layer: op ? op.layer : '',
      strategy: op ? (op.strategy || '') : '',
      color: op ? op.color : '#16a34a',
      lineIdx: i + 1,
      raw,
    });

    x = nx; y = ny; z = nz;
  }

  return {
    segments,
    totalCutLenMm: Math.round(totalCutLenMm),
    totalRapidLenMm: Math.round(totalRapidLenMm),
    estSeconds: Math.max(1, Math.round(estSec)),
  };
}
