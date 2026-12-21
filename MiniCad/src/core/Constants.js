// Quy chuẩn hệ trục tọa độ, đơn vị mm, thư viện màu & vật liệu đầy đủ chuẩn SketchUp + QUY_CHUAN.md

export const UNIT = 'mm';

export const AXIS_COLORS = {
  x: 0xe11d48, // Đỏ (Ngang - Width W)
  y: 0x16a34a, // Xanh lá (Sâu - Depth D)
  z: 0x2563eb, // Xanh dương (Cao - Height H)
};

export const AXIS_CSS = {
  x: '#e11d48',
  y: '#16a34a',
  z: '#2563eb',
  none: '#334155',
};

// Vật liệu mặc định trắng tinh như SketchUp Pro (người dùng tự đổi màu gỗ/melamine bằng Tô màu B)
export const MATERIALS = {
  carcass: { id: 'carcass', name: 'SX_Van_Thung', label: 'Ván thùng', hex: 0xffffff, opacity: 1 },
  door:    { id: 'door',    name: 'SX_Van_Canh',  label: 'Ván cánh',  hex: 0xffffff, opacity: 1 },
  back:    { id: 'back',    name: 'SX_Van_Hau',   label: 'Ván hậu',   hex: 0xffffff, opacity: 1 },
  plinth:  { id: 'plinth',  name: 'SX_Chan_De',   label: 'Chân đế',   hex: 0xffffff, opacity: 1 },
  drawer:  { id: 'drawer',  name: 'SX_Ngan_Keo',  label: 'Ngăn kéo',  hex: 0xffffff, opacity: 1 },
  default: { id: 'default', name: 'Default',      label: 'Mặc định',  hex: 0xffffff, opacity: 1 },
};

// Bộ màu chuẩn SketchUp Pro "Colors" (9 cột × 12 hàng = 108 ô màu đậm-nhạt đầy đủ sắc độ + dải xám trắng-đen)
const SKETCHUP_COLORS_HEX = [
  // Hàng 1: Đỏ -> Đỏ thẫm -> Hồng đào nhạt
  0xffb3b3, 0xff8080, 0xff5252, 0xff2a2a, 0xff0000, 0xcc0000, 0x990000, 0x660000, 0xffd6cc,
  // Hàng 2: Cam đỏ -> Nâu đỏ
  0xffad99, 0xff8566, 0xff5c33, 0xff3d00, 0xcc3300, 0x992600, 0x661a00, 0xffe0cc, 0xffc299,
  // Hàng 3: Cam -> Nâu gỗ -> Vàng kem
  0xffa366, 0xff8533, 0xff6600, 0xcc5200, 0x993d00, 0x662900, 0xffebcc, 0xffd699, 0xffc266,
  // Hàng 4: Vàng cam -> Vàng đất -> Vàng chanh nhạt
  0xffad33, 0xff9900, 0xcc7a00, 0x995c00, 0x663d00, 0xffffcc, 0xffff99, 0xffff66, 0xffff33,
  // Hàng 5: Vàng rực -> Ô-liu -> Xanh lá nhạt
  0xffff00, 0xcccc00, 0x999900, 0x666600, 0xd9f99d, 0xbef264, 0xa3e635, 0x84cc16, 0x65a30d,
  // Hàng 6: Xanh lá đậm -> Xanh lục tươi
  0x4d7c0f, 0x3f6212, 0x365314, 0xbbf7d0, 0x86efac, 0x4ade80, 0x22c55e, 0x16a34a, 0x15803d,
  // Hàng 7: Lục đậm -> Ngọc lam (Cyan / Teal)
  0x166534, 0x14532d, 0xcffafe, 0xa5f3fc, 0x67e8f9, 0x22d3ee, 0x06b6d4, 0x0891b2, 0x0e7490,
  // Hàng 8: Xanh cổ vịt -> Xanh dương (Blue)
  0x155e75, 0xc7d2fe, 0xa5b4fc, 0x818cf8, 0x3b82f6, 0x2563eb, 0x1d4ed8, 0x1e40af, 0x1e3a8a,
  // Hàng 9: Tím nhạt -> Tím đậm -> Tím than
  0xe9d5ff, 0xd8b4fe, 0xc084fc, 0xa855f7, 0x9333ea, 0x7e22ce, 0x6b21a8, 0x4c1d95, 0xf5d0fe,
  // Hàng 10: Hồng tím (Magenta / Fuchsia)
  0xf0abfc, 0xe879f9, 0xd946ef, 0xc026d3, 0xa21caf, 0x86198f, 0x701a75, 0xfce7f3, 0xfbcfe8,
  // Hàng 11: Hồng sen -> Đỏ rượu -> Trắng & Xám sáng
  0xf472b6, 0xec4899, 0xdb2777, 0xbe185d, 0x9d174d, 0x831843, 0xffffff, 0xe5e7eb, 0xd1d5db,
  // Hàng 12: Dải xám đậm -> Đen tuyền + Màu chỉ CNC
  0x9ca3af, 0x6b7280, 0x4b5563, 0x374151, 0x1f2937, 0x111827, 0x000000, 0xeb2626, 0x2563eb,
];

export const MATERIAL_CATEGORIES = {
  colors: {
    label: 'Colors (Bảng màu đầy đủ)',
    items: SKETCHUP_COLORS_HEX.map((hex, idx) => {
      const code = hex.toString(16).padStart(6, '0').toUpperCase();
      return {
        id: `color_${idx}_${code}`,
        name: `Color_${String(idx + 1).padStart(2, '0')} (#${code})`,
        hex,
        opacity: 1,
      };
    }),
  },
  wood: {
    label: 'Gỗ & Nội thất (Xưởng CNC)',
    items: [
      { id: 'carcass', name: 'SX_Van_Thung (Trắng mặc định)', hex: 0xffffff, opacity: 1 },
      { id: 'door',    name: 'SX_Van_Canh (Trắng mặc định)',  hex: 0xffffff, opacity: 1 },
      { id: 'back',    name: 'SX_Van_Hau (Trắng mặc định)',   hex: 0xffffff, opacity: 1 },
      { id: 'plinth',  name: 'SX_Chan_De (Trắng mặc định)',   hex: 0xffffff, opacity: 1 },
      { id: 'drawer',  name: 'SX_Ngan_Keo (Trắng mặc định)',  hex: 0xffffff, opacity: 1 },
      { id: 'wood_ash',      name: 'Gỗ Tần bì (Ash trắng)',   hex: 0xefe6d5, opacity: 1 },
      { id: 'wood_oak_lt',   name: 'Gỗ Sồi sáng (Light Oak)', hex: 0xd9b98b, opacity: 1 },
      { id: 'wood_oak_md',   name: 'Gỗ Sồi vàng (Honey Oak)', hex: 0xc4955a, opacity: 1 },
      { id: 'wood_teak',     name: 'Gỗ Teak / Xoan đào',      hex: 0xa66e43, opacity: 1 },
      { id: 'wood_walnut_l', name: 'Óc chó nhạt (Walnut)',    hex: 0x7c5338, opacity: 1 },
      { id: 'wood_walnut_d', name: 'Óc chó đậm (Dark Walnut)',hex: 0x4f3424, opacity: 1 },
      { id: 'wood_ebony',    name: 'Gỗ Mun / Nâu đen',        hex: 0x2f241f, opacity: 1 },
      { id: 'mel_white',     name: 'Acrylic Trắng bóng',      hex: 0xffffff, opacity: 1 },
      { id: 'mel_cream',     name: 'Melamine Kem ấm',         hex: 0xf5efe2, opacity: 1 },
      { id: 'mel_beige',     name: 'Melamine Cát / Beige',    hex: 0xdcd3c4, opacity: 1 },
      { id: 'mel_grey_l',    name: 'Melamine Ghi sáng',       hex: 0xcbd5e1, opacity: 1 },
      { id: 'mel_grey_m',    name: 'Melamine Ghi xi măng',    hex: 0x94a3b8, opacity: 1 },
      { id: 'mel_anthracite',name: 'Melamine Ghi chì đậm',    hex: 0x475569, opacity: 1 },
      { id: 'mel_black',     name: 'Melamine Đen mờ',         hex: 0x1e293b, opacity: 1 },
      { id: 'mel_sage',      name: 'Xanh Bơ / Sage Pastel',   hex: 0x9fb8a0, opacity: 1 },
      { id: 'mel_navy',      name: 'Xanh Navy Cổ điển',       hex: 0x283e59, opacity: 1 },
      { id: 'mel_blush',     name: 'Hồng Phấn Pastel',        hex: 0xe8c4c4, opacity: 1 },
      { id: 'chi_10',        name: 'SX_Chi_1.0mm (Đỏ tươi)',  hex: 0xeb2626, opacity: 1 },
      { id: 'chi_05',        name: 'SX_Chi_0.5mm (Xanh dương)',hex: 0x2563eb, opacity: 1 },
    ],
  },
  glass_metal: {
    label: 'Kính & Kim loại (Glass / Metal)',
    items: [
      { id: 'glass_clear',  name: 'Kính trong (Clear 35%)',    hex: 0xdbeafe, opacity: 0.35 },
      { id: 'glass_blue',   name: 'Kính xanh biển (40%)',      hex: 0x93c5fd, opacity: 0.40 },
      { id: 'glass_tea',    name: 'Kính màu trà (45%)',        hex: 0xa16207, opacity: 0.45 },
      { id: 'glass_smoke',  name: 'Kính xám khói (50%)',       hex: 0x475569, opacity: 0.50 },
      { id: 'glass_frost',  name: 'Kính mờ (Frosted 72%)',     hex: 0xe2e8f0, opacity: 0.72 },
      { id: 'mirror',       name: 'Gương soi (Mirror)',        hex: 0xcbd5e1, opacity: 0.92 },
      { id: 'metal_alu',    name: 'Nhôm Anode Bạc',            hex: 0xd1d5db, opacity: 1 },
      { id: 'metal_champ',  name: 'Nhôm Champagne',            hex: 0xc7b299, opacity: 1 },
      { id: 'metal_gold',   name: 'Inox Vàng xước',            hex: 0xd4af37, opacity: 1 },
      { id: 'metal_rose',   name: 'Đồng Hồng (Rose Gold)',     hex: 0xc88d7c, opacity: 1 },
      { id: 'metal_steel',  name: 'Thép không gỉ (Inox 304)',  hex: 0x9ca3af, opacity: 1 },
      { id: 'metal_black',  name: 'Khung Nhôm Đen mờ',         hex: 0x18181b, opacity: 1 },
    ],
  },
};

export function hexToCss(hex) {
  return '#' + (Number(hex) & 0xffffff).toString(16).padStart(6, '0');
}

export function cssToHex(cssStr) {
  const clean = String(cssStr || '#ffffff').replace('#', '').trim();
  const n = parseInt(clean, 16);
  return Number.isFinite(n) ? (n & 0xffffff) : 0xffffff;
}

export function resolveMaterial(keyOrObj) {
  if (keyOrObj && typeof keyOrObj === 'object' && keyOrObj.hex != null) {
    return {
      id: keyOrObj.id || 'custom',
      name: keyOrObj.name || hexToCss(keyOrObj.hex).toUpperCase(),
      hex: keyOrObj.hex,
      opacity: keyOrObj.opacity != null ? Number(keyOrObj.opacity) : 1,
    };
  }
  const key = String(keyOrObj || 'carcass');
  if (MATERIALS[key]) return MATERIALS[key];
  for (const cat of Object.values(MATERIAL_CATEGORIES)) {
    const found = cat.items.find((it) => it.id === key);
    if (found) return found;
  }
  return MATERIALS.carcass;
}

// Màu và nhãn bắt điểm Inference giống SketchUp
export const SNAP_STYLES = {
  endpoint: { color: '#16a34a', label: 'Đỉnh (Endpoint)',      shape: 'circle' },
  midpoint: { color: '#06b6d4', label: 'Trung điểm (Midpoint)', shape: 'circle' },
  center:   { color: '#9333ea', label: 'Tâm (Center)',          shape: 'circle' },
  origin:   { color: '#f59e0b', label: 'Gốc tọa độ (Origin)',   shape: 'circle' },
  guide:    { color: '#1e293b', label: 'Đường gióng (Guide)',   shape: 'cross'  },
  edge:     { color: '#ef4444', label: 'Trên cạnh (On Edge)',   shape: 'square' },
  face:     { color: '#2563eb', label: 'Trên mặt (On Face)',    shape: 'diamond'},
  ground:   { color: '#64748b', label: 'Mặt sàn (Z = 0)',       shape: 'dot'    },
};

export function fmtThk(val) {
  const f = Number(val);
  if (!Number.isFinite(f)) return '17.5';
  if (Math.abs(f - Math.round(f)) < 0.001) return String(Math.round(f));
  return f.toFixed(1).replace(/\.0$/, '');
}

export function tagNameFor(kind, thicknessMm) {
  const thk = fmtThk(thicknessMm);
  switch (kind) {
    case 'carcass': return `VAN_${thk}_THUNG`;
    case 'door':    return `VAN_${thk}_CANH`;
    case 'back':    return `VAN_${thk}_HAU`;
    default:        return `VAN_${thk}_KHAC`;
  }
}

export function fmtMm(val, decimals = 1) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  const r = Number(n.toFixed(decimals));
  return Object.is(r, -0) ? '0' : String(r);
}
