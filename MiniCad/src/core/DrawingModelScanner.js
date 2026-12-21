// DrawingModelScanner.js — Quét mô hình 3D trực tiếp từ MiniDraw SceneModel sang định dạng chuẩn
// của Studio "Xuất Bản Vẽ - PDF - WEB VIEW" (100% tương thích PDF A4, Web 3D WebGL & GitHub Pages Cloud).

import { v3 } from './GeomMath.js';

export const DEFAULT_DRAWING_RULES = {
  carcass: ['thung', 'thùng', 'carcass', 'hoi', 'hồi', 'dot', 'đợt', 'noc', 'nóc', 'day', 'đáy', 'hau', 'hậu', 'vach', 'vách', 'chan', 'chân', 'len', 'phào', 'phao', 'sx_van_thung', 'sx_van_hau', 'sx_chan_de'],
  door: ['canh', 'cánh', 'door', 'mat canh', 'mặt cánh', 'cua', 'cửa', 'sx_van_canh'],
  drawer_front: ['mat ngan keo', 'mặt ngăn kéo', 'mat hoc', 'mặt hộc', 'mat_nk', 'drawer front', 'mat_keo'],
  drawer_box: ['ngan keo', 'ngăn kéo', 'hoc keo', 'hộc kéo', 'thanh keo', 'thành kéo', 'day keo', 'đáy kéo', 'drawer', 'thanh_nk', 'day_nk'],
  glass: ['kinh', 'kính', 'glass', 'guong', 'gương', 'canh kinh', 'cánh kính', 'nhom kinh'],
  hinge: ['ban le', 'bản lề', 'hinge', 'abf_bl', 'abf_ble', 'abf-d35', 'hingecup', 'chen ban le', 'chén bản lề'],
  slide: ['ray', 'slide', 'bi 3 tang', 'bi 3 tầng', 'ray am', 'ray âm', 'giam chan', 'giảm chấn'],
  handle: ['tay nam', 'tay nắm', 'handle', 'num', 'núm', 'tay am', 'tay âm'],
  led: ['led', 'den', 'đèn', 'abf_led', 'abf_ranh_led', 'ranh_led'],
  rod: ['suot', 'suốt', 'thanh treo', 'treo ao', 'treo áo', 'moc ao', 'móc áo', 'rod'],
  accessory: ['gia bat', 'giá bát', 'gia xoong', 'giá xoong', 'gia dao', 'giá dao', 'mam xoay', 'mâm xoay', 'ke goc', 'kệ góc', 'phu kien', 'phụ kiện'],
};

const NON_DOOR_KEYWORDS = ['chan canh', 'chặn cánh', 'nep canh', 'nẹp cánh', 'ke canh', 'kê cánh', 'do canh', 'đỡ cánh', 'giam chan', 'giảm chấn'];

// Font nét đơn vector gọn (tọa độ chuẩn hóa [0..1] x [0..1]) để vẽ sắc nét Số ID & Tên tấm lên Tem nhãn 3D
const LABEL_FONT = {
  '0': [[0,0,1,0],[1,0,1,1],[1,1,0,1],[0,1,0,0],[0,0,1,1]],
  '1': [[0.25,0.8,0.55,1],[0.55,1,0.55,0],[0.2,0,0.85,0]],
  '2': [[0,0.8,0.2,1],[0.2,1,0.8,1],[0.8,1,1,0.8],[1,0.8,1,0.58],[1,0.58,0,0],[0,0,1,0]],
  '3': [[0,0.9,0.2,1],[0.2,1,0.8,1],[0.8,1,1,0.82],[1,0.82,0.8,0.52],[0.35,0.52,0.8,0.52],[0.8,0.52,1,0.25],[1,0.25,0.8,0],[0.8,0,0.2,0],[0.2,0,0,0.12]],
  '4': [[0.78,0,0.78,1],[0.78,1,0,0.32],[0,0.32,1,0.32]],
  '5': [[1,1,0.08,1],[0.08,1,0.08,0.55],[0.08,0.55,0.8,0.55],[0.8,0.55,1,0.38],[1,0.38,1,0.15],[1,0.15,0.8,0],[0.8,0,0,0]],
  '6': [[0.9,0.95,0.25,1],[0.25,1,0,0.7],[0,0.7,0,0.15],[0,0.15,0.25,0],[0.25,0,0.8,0],[0.8,0,1,0.2],[1,0.2,1,0.45],[1,0.45,0.8,0.56],[0.8,0.56,0,0.56]],
  '7': [[0,1,1,1],[1,1,0.35,0]],
  '8': [[0.2,0.52,0,0.72],[0,0.72,0.2,1],[0.2,1,0.8,1],[0.8,1,1,0.72],[1,0.72,0.8,0.52],[0.2,0.52,0.8,0.52],[0.2,0.52,0,0.25],[0,0.25,0.2,0],[0.2,0,0.8,0],[0.8,0,1,0.25],[1,0.25,0.8,0.52]],
  '9': [[1,0.45,0.2,0.45],[0.2,0.45,0,0.62],[0,0.62,0,0.85],[0,0.85,0.2,1],[0.2,1,0.8,1],[0.8,1,1,0.82],[1,0.82,1,0.2],[1,0.2,0.75,0],[0.75,0,0.15,0]],
  'A': [[0,0,0.5,1],[0.5,1,1,0],[0.22,0.38,0.78,0.38]],
  'B': [[0,0,0,1],[0,1,0.72,1],[0.72,1,0.95,0.82],[0.95,0.82,0.72,0.54],[0,0.54,0.78,0.54],[0.78,0.54,1,0.32],[1,0.32,0.78,0],[0.78,0,0,0]],
  'C': [[1,0.85,0.75,1],[0.75,1,0.25,1],[0.25,1,0,0.75],[0,0.75,0,0.25],[0,0.25,0.25,0],[0.25,0,0.75,0],[0.75,0,1,0.15]],
  'D': [[0,0,0,1],[0,1,0.65,1],[0.65,1,1,0.72],[1,0.72,1,0.28],[1,0.28,0.65,0],[0.65,0,0,0]],
  'E': [[1,1,0,1],[0,1,0,0],[0,0,1,0],[0,0.52,0.75,0.52]],
  'F': [[1,1,0,1],[0,1,0,0],[0,0.52,0.75,0.52]],
  'G': [[1,0.85,0.75,1],[0.75,1,0.25,1],[0.25,1,0,0.75],[0,0.75,0,0.25],[0,0.25,0.25,0],[0.25,0,0.85,0],[0.85,0,1,0.25],[1,0.25,1,0.48],[1,0.48,0.55,0.48]],
  'H': [[0,0,0,1],[1,0,1,1],[0,0.52,1,0.52]],
  'I': [[0.2,1,0.8,1],[0.5,1,0.5,0],[0.2,0,0.8,0]],
  'J': [[0.2,1,0.9,1],[0.65,1,0.65,0.2],[0.65,0.2,0.45,0],[0.45,0,0.1,0],[0.1,0,0,0.2]],
  'K': [[0,0,0,1],[1,1,0,0.45],[0.25,0.58,1,0]],
  'L': [[0,1,0,0],[0,0,1,0]],
  'M': [[0,0,0,1],[0,1,0.5,0.42],[0.5,0.42,1,1],[1,1,1,0]],
  'N': [[0,0,0,1],[0,1,1,0],[1,0,1,1]],
  'O': [[0.2,0,0.8,0],[0.8,0,1,0.25],[1,0.25,1,0.75],[1,0.75,0.8,1],[0.8,1,0.2,1],[0.2,1,0,0.75],[0,0.75,0,0.25],[0,0.25,0.2,0]],
  'P': [[0,0,0,1],[0,1,0.75,1],[0.75,1,1,0.8],[1,0.8,1,0.62],[1,0.62,0.75,0.48],[0.75,0.48,0,0.48]],
  'Q': [[0.2,0,0.8,0],[0.8,0,1,0.25],[1,0.25,1,0.75],[1,0.75,0.8,1],[0.8,1,0.2,1],[0.2,1,0,0.75],[0,0.75,0,0.25],[0,0.25,0.2,0],[0.6,0.3,1,0]],
  'R': [[0,0,0,1],[0,1,0.75,1],[0.75,1,1,0.82],[1,0.82,1,0.62],[1,0.62,0.75,0.48],[0.75,0.48,0,0.48],[0.55,0.48,1,0]],
  'S': [[1,0.85,0.8,1],[0.8,1,0.2,1],[0.2,1,0,0.82],[0,0.82,0.2,0.56],[0.2,0.56,0.8,0.45],[0.8,0.45,1,0.22],[1,0.22,0.8,0],[0.8,0,0.2,0],[0.2,0,0,0.15]],
  'T': [[0,1,1,1],[0.5,1,0.5,0]],
  'U': [[0,1,0,0.22],[0,0.22,0.22,0],[0.22,0,0.78,0],[0.78,0,1,0.22],[1,0.22,1,1]],
  'V': [[0,1,0.5,0],[0.5,0,1,1]],
  'W': [[0,1,0.22,0],[0.22,0,0.5,0.55],[0.5,0.55,0.78,0],[0.78,0,1,1]],
  'X': [[0,1,1,0],[0,0,1,1]],
  'Y': [[0,1,0.5,0.5],[1,1,0.5,0.5],[0.5,0.5,0.5,0]],
  'Z': [[0,1,1,1],[1,1,0,0],[0,0,1,0]],
  '-': [[0.15,0.5,0.85,0.5]],
  '_': [[0,0,1,0]],
  '.': [[0.42,0,0.58,0],[0.58,0,0.58,0.14],[0.58,0.14,0.42,0.14],[0.42,0.14,0.42,0]],
  '/': [[0.15,0,0.85,1]],
};

function stripViAccentsUpper(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase();
}

function pushVectorTextEdges(text, startU, startV, charH, mkPt, outEdges, maxEdges = 900) {
  const clean = stripViAccentsUpper(text);
  const charW = charH * 0.62;
  const stepU = charH * 0.84;
  let curU = startU;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const strokes = LABEL_FONT[ch];
    if (strokes) {
      for (const [x0, y0, x1, y1] of strokes) {
        if (outEdges.length >= maxEdges) return;
        const a = mkPt(curU + x0 * charW, startV + y0 * charH);
        const b = mkPt(curU + x1 * charW, startV + y1 * charH);
        outEdges.push([a[0], a[1], a[2], b[0], b[1], b[2]]);
      }
    }
    curU += stepU;
  }
}

function r1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}
function r3(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

function mergeRules(customRules) {
  if (!customRules || typeof customRules !== 'object') return DEFAULT_DRAWING_RULES;
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_DRAWING_RULES)) {
    out[k] = Array.isArray(customRules[k]) && customRules[k].length > 0 ? customRules[k] : v;
  }
  return out;
}

function matchesAny(keywords, strings) {
  if (!Array.isArray(keywords) || keywords.length === 0) return false;
  const joined = strings.filter(Boolean).map((s) => String(s).toLowerCase()).join(' | ');
  return keywords.some((kw) => {
    const k = String(kw || '').trim().toLowerCase();
    return k.length > 0 && joined.includes(k);
  });
}

function classifySolidRole(solid, rules) {
  const mat = solid.getMaterialInfo ? solid.getMaterialInfo() : { name: '' };
  const nameStr = String(solid.name || '');
  const tagStr = String(solid.tag || '');
  const matStr = String(mat?.name || '');
  const kindStr = String(solid.kind || '');
  const haystack = [nameStr, tagStr, matStr, kindStr];

  if (matchesAny(NON_DOOR_KEYWORDS, [nameStr])) return 'carcass';
  if (matchesAny(rules.drawer_front, haystack)) return 'drawer_front';
  if (matchesAny(rules.drawer_box, haystack)) return 'drawer_box';
  if (matchesAny(rules.glass, haystack) || (mat && Number(mat.opacity) < 0.75)) return 'glass';
  if (matchesAny(rules.door, haystack) || kindStr === 'door') return 'door';
  if (matchesAny(rules.led, haystack)) return 'led';
  return 'carcass';
}

function hexToColorString(hex) {
  if (typeof hex === 'string' && hex.startsWith('#')) return hex;
  const n = Number(hex);
  if (!Number.isFinite(n)) return '#ffffff';
  return '#' + (n & 0xffffff).toString(16).padStart(6, '0');
}

function rotXY(x, y, rad) {
  if (Math.abs(rad) < 1e-6) return [x, y];
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [x * c - y * s, x * s + y * c];
}

function buildBoxFaces(x0, x1, y0, y1, z0, z1) {
  return [
    { n: [0, -1, 0], loops: [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]] },
    { n: [0, 1, 0],  loops: [[[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]] },
    { n: [-1, 0, 0], loops: [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]] },
    { n: [1, 0, 0],  loops: [[[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]] },
    { n: [0, 0, 1],  loops: [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]] },
    { n: [0, 0, -1], loops: [[[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]] },
  ];
}

function extractSolidFacesLocal(solid, toCabPt, toCabDir, minX, maxX, minY, maxY, minZ, maxZ) {
  // 1. Khối đùn tham số (đa số tấm ván nội thất -> chỉ 6 mặt siêu nhẹ, siêu sắc nét)
  if (solid.geomType !== 'mesh' && Array.isArray(solid.profile) && solid.profile.length >= 3) {
    const prof = solid.profile;
    const nPts = prof.length;
    const d = Number(solid.depth) || 0;
    const faces = [];

    const botLoop = [];
    const topLoop = [];
    for (let i = 0; i < nPts; i++) {
      const [u, v] = prof[i];
      botLoop.push(toCabPt(solid.toWorld(u, v, 0)));
      topLoop.push(toCabPt(solid.toWorld(u, v, d)));
    }
    const nTop = toCabDir(solid.axisN);
    const nBot = [-nTop[0], -nTop[1], -nTop[2]];
    faces.push({ n: nTop, loops: [topLoop] });
    if (d > 0.05) {
      faces.push({ n: nBot, loops: [[...botLoop].reverse()] });
      for (let i = 0; i < nPts; i++) {
        const j = (i + 1) % nPts;
        const p0 = botLoop[i];
        const p1 = botLoop[j];
        const p2 = topLoop[j];
        const p3 = topLoop[i];
        const e1 = v3.sub(p1, p0);
        const e2 = v3.sub(p3, p0);
        const sn = v3.norm(v3.cross(e1, e2));
        if (v3.len(sn) > 1e-4) {
          faces.push({ n: [r3(sn[0]), r3(sn[1]), r3(sn[2])], loops: [[p0, p1, p2, p3]] });
        }
      }
    }
    return faces;
  }

  // 2. Khối Boolean WASM (geomType === 'mesh'): xuất nguyên tam giác chuẩn lên đến 2400 mặt (không hạ về hộp thô làm mất mộng/khấu!)
  if (solid.geomType === 'mesh' && solid.meshData && Array.isArray(solid.meshData.indices)) {
    const pos = solid.meshData.positions;
    const idx = solid.meshData.indices;
    const triCount = Math.floor(idx.length / 3);
    if (triCount > 0 && triCount <= 2400) {
      const faces = [];
      for (let i = 0; i < triCount; i++) {
        const i0 = idx[i * 3] * 3;
        const i1 = idx[i * 3 + 1] * 3;
        const i2 = idx[i * 3 + 2] * 3;
        const p0 = toCabPt([pos[i0], pos[i0 + 1], pos[i0 + 2]]);
        const p1 = toCabPt([pos[i1], pos[i1 + 1], pos[i1 + 2]]);
        const p2 = toCabPt([pos[i2], pos[i2 + 1], pos[i2 + 2]]);
        const cr = v3.cross(v3.sub(p1, p0), v3.sub(p2, p0));
        const len = v3.len(cr);
        if (len < 1e-4) continue;
        const nn = [r3(cr[0] / len), r3(cr[1] / len), r3(cr[2] / len)];
        faces.push({ n: nn, loops: [[p0, p1, p2]] });
      }
      if (faces.length > 0) return faces;
    }
  }

  return buildBoxFaces(minX, maxX, minY, maxY, minZ, maxZ);
}

function extractSharpEdgesLocal(solid, toCabPt) {
  if (solid.geomType !== 'mesh' || !solid.meshData || !Array.isArray(solid.meshData.sharpEdges)) {
    return null;
  }
  const out = [];
  for (const [a, b] of solid.meshData.sharpEdges) {
    const pa = toCabPt(a);
    const pb = toCabPt(b);
    out.push([pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]]);
  }
  return out;
}

function buildDetailEdgesLocal(solid, toCabPt) {
  const edges = [];
  const attrs = solid.attributes || {};
  const MAX_EDGES = 260;

  // Lỗ khoan Cam / Chốt / Bản lề -> vẽ đa giác tròn 10 cạnh ngay trên mặt ván
  if (Array.isArray(attrs.cncHoles)) {
    for (const h of attrs.cncHoles) {
      if (edges.length >= MAX_EDGES) break;
      if (!h || !h.center || !h.normal) continue;
      const rad = Math.max(1.5, (Number(h.diaMm) || 5) * 0.5);
      const n = v3.norm(h.normal);
      const ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const u = v3.norm(v3.cross(n, ref));
      const v = v3.norm(v3.cross(n, u));
      const segs = rad >= 10 ? 12 : 8;
      const pts = [];
      for (let k = 0; k < segs; k++) {
        const ang = (k / segs) * Math.PI * 2;
        const ca = Math.cos(ang) * rad;
        const sa = Math.sin(ang) * rad;
        const wp = [
          h.center[0] + u[0] * ca + v[0] * sa + n[0] * 0.3,
          h.center[1] + u[1] * ca + v[1] * sa + n[1] * 0.3,
          h.center[2] + u[2] * ca + v[2] * sa + n[2] * 0.3,
        ];
        pts.push(toCabPt(wp));
      }
      for (let k = 0; k < segs && edges.length < MAX_EDGES; k++) {
        const a = pts[k];
        const b = pts[(k + 1) % segs];
        edges.push([a[0], a[1], a[2], b[0], b[1], b[2]]);
      }
    }
  }

  const pushRect = (rect) => {
    if (!rect || !rect.center || !rect.uAxis || !rect.vAxis) return;
    const hl = (Number(rect.lenMm) || 0) * 0.5;
    const hw = (Number(rect.widthMm != null ? rect.widthMm : rect.thkMm) || 0) * 0.5;
    if (hl < 1 || hw < 0.5) return;
    const c = rect.center;
    const u = rect.uAxis;
    const v = rect.vAxis;
    const n = rect.normal ? v3.norm(rect.normal) : [0, 0, 0];
    const lift = 0.3;
    const mk = (su, sv) => toCabPt([
      c[0] + u[0] * su + v[0] * sv + n[0] * lift,
      c[1] + u[1] * su + v[1] * sv + n[1] * lift,
      c[2] + u[2] * su + v[2] * sv + n[2] * lift,
    ]);
    const p0 = mk(-hl, -hw);
    const p1 = mk(hl, -hw);
    const p2 = mk(hl, hw);
    const p3 = mk(-hl, hw);
    if (edges.length + 4 <= MAX_EDGES) {
      edges.push(
        [p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]],
        [p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]],
        [p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]],
        [p3[0], p3[1], p3[2], p0[0], p0[1], p0[2]]
      );
    }
  };

  if (Array.isArray(attrs.cncMortises)) {
    for (const m of attrs.cncMortises) {
      if (!m || !m.center || !m.uAxis || !m.vAxis) continue;
      const hl = Math.max(4, Number(m.lenMm) || 40.1) * 0.5;
      const ht = Math.max(3, Number(m.thkMm) || 17.5) * 0.5;
      const r = Number(m.dogboneR) || 2.5;
      const c = m.center, u = m.uAxis, v = m.vAxis;
      const n = m.normal ? v3.norm(m.normal) : [0, 0, 0];
      const lift = 0.35;
      const mk = (su, sv) => toCabPt([
        c[0] + u[0] * su + v[0] * sv + n[0] * lift,
        c[1] + u[1] * su + v[1] * sv + n[1] * lift,
        c[2] + u[2] * su + v[2] * sv + n[2] * lift,
      ]);
      const pts2 = [];
      if (r <= 0.4 || r >= ht * 0.48) {
        pts2.push([-hl, -ht], [hl, -ht], [hl, ht], [-hl, ht]);
      } else {
        const segs = 4;
        for (let k = 0; k <= segs; k++) { const a = Math.PI * 0.5 + (Math.PI * k) / segs; pts2.push([-hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]); }
        for (let k = 0; k <= segs; k++) { const a = -Math.PI * 0.5 + (Math.PI * k) / segs; pts2.push([hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]); }
        for (let k = 0; k <= segs; k++) { const a = -Math.PI * 0.5 + (Math.PI * k) / segs; pts2.push([hl + r * Math.cos(a), ht - r + r * Math.sin(a)]); }
        for (let k = 0; k <= segs; k++) { const a = Math.PI * 0.5 + (Math.PI * k) / segs; pts2.push([-hl + r * Math.cos(a), ht - r + r * Math.sin(a)]); }
      }
      const wPts = pts2.map(([su, sv]) => mk(su, sv));
      for (let k = 0; k < wPts.length && edges.length < MAX_EDGES; k++) {
        const a = wPts[k], b = wPts[(k + 1) % wPts.length];
        edges.push([a[0], a[1], a[2], b[0], b[1], b[2]]);
      }
    }
  }
  if (Array.isArray(attrs.cncGrooves)) {
    for (const g of attrs.cncGrooves) pushRect(g);
  }

  return edges;
}

function buildLabelEdgesLocal(solid, toCabPt, fallbackPanelCode = '') {
  const lbl = solid.label;
  if (!lbl || !lbl.enabled || !lbl.facePoint || !lbl.axisU || !lbl.axisV) return [];
  const c = lbl.facePoint;
  const u = v3.norm(lbl.axisU);
  const v = v3.norm(lbl.axisV);
  const n = lbl.faceNormal ? v3.norm(lbl.faceNormal) : [0, 0, 0];
  const lift = 0.7;
  const mk = (du, dv) => toCabPt([
    c[0] + u[0] * du + v[0] * dv + n[0] * lift,
    c[1] + u[1] * du + v[1] * dv + n[1] * lift,
    c[2] + u[2] * du + v[2] * dv + n[2] * lift,
  ]);

  // Tính tỉ lệ vừa vặn kích thước mặt tấm ván (không tràn mép trên thanh hẹp)
  const faceL = Math.max(80, Number(lbl.lengthMm) || 300);
  const faceW = Math.max(40, Number(lbl.widthMm) || 200);
  const sc = Math.max(0.45, Math.min(1.0, Math.min(faceL / 180, faceW / 85)));

  const edges = [];
  // 1. Hình thoi chứa Số ID (◇ ID) chuẩn Tem nhãn ABF
  const idStr = solid.panelId != null ? String(solid.panelId) : String(fallbackPanelCode || '');
  const diaHalfW = (idStr.length >= 3 ? 22 : idStr.length === 2 ? 18 : 15) * sc;
  const diaHalfH = 14 * sc;
  const diaCx = -32 * sc;
  const d0 = mk(diaCx - diaHalfW, 0);
  const d1 = mk(diaCx, diaHalfH);
  const d2 = mk(diaCx + diaHalfW, 0);
  const d3 = mk(diaCx, -diaHalfH);
  edges.push(
    [d0[0], d0[1], d0[2], d1[0], d1[1], d1[2]],
    [d1[0], d1[1], d1[2], d2[0], d2[1], d2[2]],
    [d2[0], d2[1], d2[2], d3[0], d3[1], d3[2]],
    [d3[0], d3[1], d3[2], d0[0], d0[1], d0[2]]
  );

  // Vẽ chính xác chữ số ID căn giữa trong hình thoi!
  if (idStr) {
    const idH = 11 * sc;
    const idTotalW = (idStr.length - 1) * (idH * 0.84) + idH * 0.62;
    pushVectorTextEdges(idStr, diaCx - idTotalW * 0.5, -idH * 0.5, idH, mk, edges, 900);
  }

  // 2. Mũi tên chỉ hướng vân gỗ (→) ngay bên phải hình thoi
  const arrowX0 = diaCx + diaHalfW + 6 * sc;
  const arrowX1 = arrowX0 + 46 * sc;
  const a0 = mk(arrowX0, 0);
  const a1 = mk(arrowX1, 0);
  const a2 = mk(arrowX1 - 11 * sc, 7 * sc);
  const a3 = mk(arrowX1 - 11 * sc, -7 * sc);
  edges.push(
    [a0[0], a0[1], a0[2], a1[0], a1[1], a1[2]],
    [a1[0], a1[1], a1[2], a2[0], a2[1], a2[2]],
    [a1[0], a1[1], a1[2], a3[0], a3[1], a3[2]]
  );

  // 3. Tên tấm ván (VD: HOI_TRAI, CANH_1, DAY) đặt gọn bên dưới hình thoi + mũi tên
  const rawName = String(solid.name || '').trim().slice(0, 16);
  if (rawName && faceW >= 55) {
    const nameH = 8.5 * sc;
    const nameTotalW = (rawName.length - 1) * (nameH * 0.84) + nameH * 0.62;
    const centerU = (diaCx - diaHalfW + arrowX1) * 0.5;
    pushVectorTextEdges(rawName, centerU - nameTotalW * 0.5, -diaHalfH - nameH - 5 * sc, nameH, mk, edges, 900);
  }

  return edges;
}

/**
 * Xác định danh sách tấm mục tiêu và tên cụm tủ từ vùng chọn (hoặc toàn cảnh nếu chưa chọn gì)
 */
function resolveTargetSolids(model, persistentId = null) {
  const allVisible = model.getVisibleSolids().filter((s) => !s.isFace2D());
  if (persistentId && persistentId !== '__ALL__') {
    if (String(persistentId).startsWith('grp:')) {
      const gid = String(persistentId).slice(4);
      const grpSolids = allVisible.filter((s) => s.groupId === gid);
      if (grpSolids.length > 0) {
        const gObj = model.groups?.get(gid);
        return {
          solids: grpSolids,
          persistentId,
          name: gObj?.name || grpSolids[0].groupName || 'Cụm Tủ Nội Thất',
        };
      }
    } else if (String(persistentId).startsWith('ids:')) {
      const idSet = new Set(String(persistentId).slice(4).split(',').filter(Boolean));
      const picked = allVisible.filter((s) => idSet.has(s.id));
      if (picked.length > 0) {
        return { solids: picked, persistentId, name: deriveCabinetName(model, picked) };
      }
    }
  }

  // Nếu có vùng chọn -> lấy tất cả các tấm đang chọn (và tự gom trọn Group nếu chọn thành phần trong Group)
  const selected = model.getSelectedSolids().filter((s) => !s.isFace2D());
  if (selected.length > 0) {
    const groupIds = new Set(selected.map((s) => s.groupId).filter(Boolean));
    if (groupIds.size === 1 && selected.every((s) => s.groupId)) {
      const gid = [...groupIds][0];
      const grpSolids = allVisible.filter((s) => s.groupId === gid);
      const gObj = model.groups?.get(gid);
      return {
        solids: grpSolids.length > 0 ? grpSolids : selected,
        persistentId: `grp:${gid}`,
        name: gObj?.name || selected[0].groupName || 'Tủ Nội Thất',
      };
    }
    return {
      solids: selected,
      persistentId: `ids:${selected.map((s) => s.id).join(',')}`,
      name: deriveCabinetName(model, selected),
    };
  }

  // Không chọn gì -> nạp toàn bộ mô hình đang hiện!
  return {
    solids: allVisible,
    persistentId: '__ALL__',
    name: deriveCabinetName(model, allVisible),
  };
}

function deriveCabinetName(model, solids) {
  const gids = new Set(solids.map((s) => s.groupId).filter(Boolean));
  if (gids.size === 1) {
    const gid = [...gids][0];
    const gObj = model.groups?.get(gid);
    if (gObj?.name) return gObj.name;
    if (solids[0]?.groupName) return solids[0].groupName;
  }
  return `Tủ nội thất (${solids.length} tấm)`;
}

function computeHardwareList(parts, solids, dimensions) {
  const hardware = [];
  let camCount = 0;
  let dowelCount = 0;
  let chanChoCount = 0;
  let ledLengthMm = 0;
  let doorCount = 0;
  let drawerBoxCount = 0;

  for (const p of parts) {
    if (p.role === 'door' || p.role === 'glass') doorCount++;
    if (p.role === 'drawer_front') drawerBoxCount++;
  }

  for (const s of solids) {
    const attrs = s.attributes || {};
    if (Array.isArray(attrs.cncHoles)) {
      for (const h of attrs.cncHoles) {
        const layer = String(h.layer || '').toUpperCase();
        if (layer.includes('CAM')) camCount++;
        else if (layer.includes('CHOT')) dowelCount++;
      }
    }
    if (Array.isArray(attrs.cncMortises)) {
      chanChoCount += attrs.cncMortises.length;
    }
    if (Array.isArray(attrs.cncGrooves)) {
      for (const g of attrs.cncGrooves) {
        const layer = String(g.layer || '').toUpperCase();
        if (layer.includes('LED')) {
          ledLengthMm += Number(g.lenMm) || 0;
        }
      }
    }
  }

  if (doorCount > 0) {
    const avgH = dimensions.height || 700;
    const perDoor = avgH >= 1600 ? 4 : avgH >= 1000 ? 3 : 2;
    hardware.push({
      category: 'Bản lề',
      name: 'Bản lề giảm chấn (ước tính theo cánh)',
      spec: `${perDoor} chiếc / cánh`,
      qty: doorCount * perDoor,
      unit: 'Chiếc',
    });
  }

  if (drawerBoxCount > 0) {
    const stdLens = [250, 300, 350, 400, 450, 500, 550];
    const target = Math.max(250, (dimensions.depth || 500) - 60);
    const slideLen = stdLens.reduce((best, l) => (Math.abs(l - target) < Math.abs(best - target) ? l : best), 450);
    hardware.push({
      category: 'Ray kéo',
      name: `Ray ngăn kéo giảm chấn ${slideLen}mm`,
      spec: `Dài ${slideLen} mm`,
      qty: drawerBoxCount,
      unit: 'Bộ',
    });
  }

  if (ledLengthMm > 50) {
    hardware.push({
      category: 'Đèn LED',
      name: 'Thanh nhôm / Dây LED định hình',
      spec: `Tổng dài ~${Math.round(ledLengthMm)} mm`,
      qty: Math.round((ledLengthMm / 1000) * 10) / 10,
      unit: 'Mét',
    });
  }

  if (camCount > 0) {
    hardware.push({
      category: 'Liên kết',
      name: 'Ốc Cam liên kết Ø15',
      spec: 'Từ dữ liệu CNC MiniDraw',
      qty: camCount,
      unit: 'Bộ',
    });
  }

  if (dowelCount > 0) {
    hardware.push({
      category: 'Liên kết',
      name: 'Chốt gỗ liên kết Ø8',
      spec: 'Từ dữ liệu CNC MiniDraw',
      qty: Math.max(1, Math.round(dowelCount / 2)),
      unit: 'Chiếc',
    });
  }

  if (chanChoCount > 0) {
    hardware.push({
      category: 'Liên kết',
      name: 'Mộng chân chó CNC (ABF)',
      spec: 'Khoét mộng sẵn trên tấm',
      qty: chanChoCount,
      unit: 'Vị trí',
    });
  }

  return hardware;
}

/**
 * Quét cụm tủ từ MiniDraw -> trả về đúng cấu trúc cabinet của plugin Xuất Bản Vẽ PDF - WEB VIEW
 */
export function scanCabinetFromMiniDraw(app, opts = {}) {
  const model = app.model;
  const rules = mergeRules(opts.rules);
  const { solids, persistentId, name } = resolveTargetSolids(model, opts.persistentId || null);

  if (!solids || solids.length === 0) {
    return { error: 'Mô hình MiniDraw chưa có tấm ván 3D nào để nạp bản vẽ.' };
  }

  // Tính bounding box tổng trong không gian thế giới (mm)
  let wMinX = Infinity, wMinY = Infinity, wMinZ = Infinity;
  let wMaxX = -Infinity, wMaxY = -Infinity, wMaxZ = -Infinity;
  for (const s of solids) {
    const b = s.bounds || s.computeWorldBounds();
    wMinX = Math.min(wMinX, b.min[0]); wMinY = Math.min(wMinY, b.min[1]); wMinZ = Math.min(wMinZ, b.min[2]);
    wMaxX = Math.max(wMaxX, b.max[0]); wMaxY = Math.max(wMaxY, b.max[1]); wMaxZ = Math.max(wMaxZ, b.max[2]);
  }

  const frontRotDeg = Number(opts.frontRotationDeg) || 0;
  const rotRad = (-frontRotDeg * Math.PI) / 180;
  const wCx = (wMinX + wMaxX) * 0.5;
  const wCy = (wMinY + wMaxY) * 0.5;

  // Tìm gốc tủ sau xoay (min_x, min_y, min_z về 0,0,0 giống ModelScanner.rb)
  let rMinX = Infinity, rMinY = Infinity, rMinZ = Infinity;
  let rMaxX = -Infinity, rMaxY = -Infinity, rMaxZ = -Infinity;
  for (const s of solids) {
    const b = s.bounds || s.computeWorldBounds();
    const xs = [b.min[0], b.max[0]];
    const ys = [b.min[1], b.max[1]];
    const zs = [b.min[2], b.max[2]];
    for (const x of xs) {
      for (const y of ys) {
        const [rx, ry] = rotXY(x - wCx, y - wCy, rotRad);
        if (rx < rMinX) rMinX = rx;
        if (rx > rMaxX) rMaxX = rx;
        if (ry < rMinY) rMinY = ry;
        if (ry > rMaxY) rMaxY = ry;
      }
    }
    if (b.min[2] < rMinZ) rMinZ = b.min[2];
    if (b.max[2] > rMaxZ) rMaxZ = b.max[2];
  }

  const toCabPt = (wp) => {
    const [rx, ry] = rotXY(wp[0] - wCx, wp[1] - wCy, rotRad);
    return [r1(rx - rMinX), r1(ry - rMinY), r1(wp[2] - rMinZ)];
  };
  const toCabDir = (dir) => {
    const [rx, ry] = rotXY(dir[0], dir[1], rotRad);
    const n = v3.norm([rx, ry, dir[2]]);
    return [r3(n[0]), r3(n[1]), r3(n[2])];
  };

  const parts = solids.map((solid, idx) => {
    const role = classifySolidRole(solid, rules);
    const mat = solid.getMaterialInfo ? solid.getMaterialInfo() : { name: 'Ván trắng', hex: 0xffffff };
    const colorHex = hexToColorString(mat.hex);

    // Tính bbox cục bộ trong tọa độ tủ (mm)
    const b = solid.bounds || solid.computeWorldBounds();
    let pMinX = Infinity, pMinY = Infinity, pMinZ = Infinity;
    let pMaxX = -Infinity, pMaxY = -Infinity, pMaxZ = -Infinity;
    const xs = [b.min[0], b.max[0]];
    const ys = [b.min[1], b.max[1]];
    const zs = [b.min[2], b.max[2]];
    for (const x of xs) {
      for (const y of ys) {
        for (const z of zs) {
          const lp = toCabPt([x, y, z]);
          if (lp[0] < pMinX) pMinX = lp[0]; if (lp[0] > pMaxX) pMaxX = lp[0];
          if (lp[1] < pMinY) pMinY = lp[1]; if (lp[1] > pMaxY) pMaxY = lp[1];
          if (lp[2] < pMinZ) pMinZ = lp[2]; if (lp[2] > pMaxZ) pMaxZ = lp[2];
        }
      }
    }

    const dx = r1(pMaxX - pMinX);
    const dy = r1(pMaxY - pMinY);
    const dz = r1(pMaxZ - pMinZ);
    const sorted = [dx, dy, dz].sort((a, b2) => a - b2);

    const faces = extractSolidFacesLocal(solid, toCabPt, toCabDir, pMinX, pMaxX, pMinY, pMaxY, pMinZ, pMaxZ);
    const sharpEdges = extractSharpEdgesLocal(solid, toCabPt);
    const detailEdges = buildDetailEdgesLocal(solid, toCabPt);
    const panelCode = solid.panelId != null ? String(solid.panelId) : String(idx + 1);
    const labelEdges = buildLabelEdgesLocal(solid, toCabPt, panelCode);

    const matName = mat.name || 'MDF 17.5mm';
    const note = `${Math.round(sorted[2])}×${Math.round(sorted[1])}×${Math.round(sorted[0])} mm • ${matName}`;

    return {
      id: `part_${idx + 1}`,
      uid: solid.id,
      panel_id: panelCode,
      name: solid.name || `Tam_${idx + 1}`,
      note,
      tag: solid.tag || 'Untagged',
      role,
      material: matName,
      color: colorHex,
      bbox: {
        min_x: pMinX, max_x: pMaxX,
        min_y: pMinY, max_y: pMaxY,
        min_z: pMinZ, max_z: pMaxZ,
        dx, dy, dz,
      },
      cut_dims: {
        length: sorted[2],
        width: sorted[1],
        thickness: sorted[0],
      },
      hinge_side: null,
      faces,
      sharp_edges: sharpEdges,
      detail_edges: detailEdges,
      label_edges: labelEdges,
    };
  });

  const dimensions = {
    width: r1(rMaxX - rMinX),
    depth: r1(rMaxY - rMinY),
    height: r1(rMaxZ - rMinZ),
  };

  const hardware = computeHardwareList(parts, solids, dimensions);
  const perspectiveImage = app.viewport?.captureIsolatedIso
    ? app.viewport.captureIsolatedIso(solids, frontRotDeg, 960, 720)
    : '';

  // Tính góc gốc thế giới (world_origin_mm) khớp với toCabPt để chế độ "Toàn phòng" ghép chính xác nhiều tủ
  const cosInv = Math.cos(-rotRad);
  const sinInv = Math.sin(-rotRad);
  const worldOrigin = [
    r1(wCx + rMinX * cosInv - rMinY * sinInv),
    r1(wCy + rMinX * sinInv + rMinY * cosInv),
    r1(rMinZ),
  ];

  return {
    ok: true,
    cabinet: {
      id: `cab_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      persistent_id: persistentId,
      name,
      quantity: 1,
      note: '',
      front_rotation_deg: frontRotDeg,
      world_origin_mm: worldOrigin,
      world_center_mm: [r1(wCx), r1(wCy), r1((wMinZ + wMaxZ) * 0.5)],
      bounds_world: {
        min_x: r1(wMinX), max_x: r1(wMaxX),
        min_y: r1(wMinY), max_y: r1(wMaxY),
        min_z: r1(wMinZ), max_z: r1(wMaxZ),
      },
      dimensions,
      hinges: [],
      hardware,
      parts,
      perspective_image: perspectiveImage,
      scanned_at: new Date().toLocaleTimeString('vi-VN'),
    },
  };
}

/**
 * Quét Vỏ Phòng (Sàn / Tường) đang chọn trong MiniDraw cho nút "🏠 Nạp tường"
 */
export function scanRoomShellFromMiniDraw(app) {
  const model = app.model;
  const selected = model.getSelectedSolids();
  if (!selected || selected.length === 0) {
    return { error: 'Hãy chọn nhóm Sàn / Tường trong MiniDraw trước khi bấm Nạp tường.' };
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const rawFaces = [];

  const identityPt = (p) => [r1(p[0]), r1(p[1]), r1(p[2])];
  const identityDir = (d) => {
    const n = v3.norm(d);
    return [r3(n[0]), r3(n[1]), r3(n[2])];
  };

  for (const s of selected) {
    const b = s.bounds || s.computeWorldBounds();
    minX = Math.min(minX, b.min[0]); minY = Math.min(minY, b.min[1]); minZ = Math.min(minZ, b.min[2]);
    maxX = Math.max(maxX, b.max[0]); maxY = Math.max(maxY, b.max[1]); maxZ = Math.max(maxZ, b.max[2]);
    const faces = extractSolidFacesLocal(s, identityPt, identityDir, r1(b.min[0]), r1(b.max[0]), r1(b.min[1]), r1(b.max[1]), r1(b.min[2]), r1(b.max[2]));
    for (const f of faces) {
      let zSum = 0, cnt = 0;
      for (const lp of f.loops) {
        for (const pt of lp) { zSum += pt[2]; cnt++; }
      }
      rawFaces.push({ n: f.n, loops: f.loops, avgZ: cnt > 0 ? zSum / cnt : 0 });
    }
  }

  const floorFaces = [];
  const wallFaces = [];
  for (const rf of rawFaces) {
    const isFloor = Math.abs(rf.n[2]) > 0.85 && rf.avgZ <= (minZ + 120);
    if (isFloor) floorFaces.push({ n: rf.n, loops: rf.loops });
    else wallFaces.push({ n: rf.n, loops: rf.loops });
  }

  const name = selected[0]?.groupName || selected[0]?.name || 'Vỏ phòng';
  return {
    ok: true,
    roomShell: {
      name,
      min_mm: [r1(minX), r1(minY), r1(minZ)],
      max_mm: [r1(maxX), r1(maxY), r1(maxZ)],
      floor_faces: floorFaces,
      wall_faces: wallFaces,
    },
  };
}
