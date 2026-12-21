// NestingEngine.js — Giai đoạn 3: Trải phẳng tấm 3D -> 2D chuẩn CNC (giữ nguyên Chân chó / Khấu Âm Dương / Lỗ Cam-Chốt / Rãnh Tag)
// + Tự trừ độ dày chỉ dán cạnh (1.0 / 0.5 mm) + Thuật toán xếp ván 2D MaxRects (khổ 1220x2440, mạch dao, khóa chiều vân gỗ)

import { v3 } from './GeomMath.js';

function domAxisIdx(vec) {
  const a0 = Math.abs(vec[0] || 0);
  const a1 = Math.abs(vec[1] || 0);
  const a2 = Math.abs(vec[2] || 0);
  return a0 >= a1 && a0 >= a2 ? 0 : (a1 >= a2 ? 1 : 2);
}

function ensureCCW(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area < 0 ? [...poly].reverse() : poly.map((p) => [p[0], p[1]]);
}

function polyBounds(poly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

/**
 * Xây dựng đa giác mộng âm ABF_CHAN_CHO 4 góc khử dao Ø5 (khớp 100% công thức build_dogbone_rect_pts bên SketchUp!)
 * - Chiều dài thân mộng = đúng lenMm (VD: 50.5mm), chiều dày thân mộng = đúng thkMm (VD: 18.0mm)
 * - 4 cung bán nguyệt bán kính rDb (2.5mm cho dao Ø5) khử dao tại 4 góc nhô ra 2 đầu ±hl (F=1, E=28)
 */
function buildDogboneMortise2D(cx, cy, lenMm, thkMm, rDb, rot90 = false) {
  const hl = lenMm * 0.5;
  const ht = thkMm * 0.5;
  const r = Number(rDb) || 2.5;

  const localPts = [];
  if (r <= 0.4 || r >= ht * 0.48) {
    localPts.push([-hl, -ht], [hl, -ht], [hl, ht], [-hl, ht]);
  } else {
    const segs = 6;
    // 1. Góc dưới-trái (-hl, -ht + r) -> cung khử dao lồi về -X
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI * 0.5 + (Math.PI * k) / segs;
      localPts.push([-hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]);
    }
    // 2. Góc dưới-phải (+hl, -ht + r) -> cung khử dao lồi về +X
    for (let k = 0; k <= segs; k++) {
      const a = -Math.PI * 0.5 + (Math.PI * k) / segs;
      localPts.push([hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]);
    }
    // 3. Góc trên-phải (+hl, +ht - r) -> cung khử dao lồi về +X
    for (let k = 0; k <= segs; k++) {
      const a = -Math.PI * 0.5 + (Math.PI * k) / segs;
      localPts.push([hl + r * Math.cos(a), ht - r + r * Math.sin(a)]);
    }
    // 4. Góc trên-trái (-hl, +ht - r) -> cung khử dao lồi về -X
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI * 0.5 + (Math.PI * k) / segs;
      localPts.push([-hl + r * Math.cos(a), ht - r + r * Math.sin(a)]);
    }
  }

  return localPts.map(([lx, ly]) => {
    const rx = rot90 ? -ly : lx;
    const ry = rot90 ? lx : ly;
    return [Number((cx + rx).toFixed(2)), Number((cy + ry).toFixed(2))];
  });
}

/**
 * Trải phẳng 1 tấm ván SolidEntity từ 3D về tọa độ 2D [0..W, 0..H] với:
 * - Đường cắt bao ngoài thật (giữ nguyên Chân chó, Khấu Âm Dương, vát góc!)
 * - Tự trừ độ dày chỉ dán cạnh (1.0 / 0.5 mm) trên các mép có dán chỉ (KHÔNG đụng vào rãnh Khấu / Chân Chó!)
 * - Chiếu toàn bộ lỗ Cam D16, Chốt D5, Mộng âm ABF_CHAN_CHO, Rãnh Tag 2D (ABF_RANH_*) về đúng tọa độ 2D!
 */
export function flattenSolidToPanel2D(solid, opts = {}) {
  if (!solid || (solid.isFace2D && solid.isFace2D())) return null;
  if (solid.attributes && solid.attributes.isBendVisualSlat) return null;
  const bMin = solid.bounds.min;
  const bMax = solid.bounds.max;
  const sz = [bMax[0] - bMin[0], bMax[1] - bMin[1], bMax[2] - bMin[2]];
  if (sz[0] < 1 || sz[1] < 1 || sz[2] < 1) return null;

  // Tìm trục chiều dày nhỏ nhất (thkAxis) và 2 trục mặt phẳng lớn (uAx, vAx)
  const sortedIdx = [0, 1, 2].sort((a, b) => sz[a] - sz[b]);
  const thkAxis = sortedIdx[0];
  const thkMm = Number(sz[thkAxis].toFixed(1));
  // Quy ước chuẩn xưởng: trục dài hơn làm trục Y (chiều vân dọc 0°), trục ngắn hơn làm trục X
  const shortAx = sortedIdx[1];
  const longAx = sortedIdx[2];

  // Hệ trục mặt phẳng 2D cục bộ của tấm:
  // xVec = hướng X trên bản trải phẳng (chiều rộng R), yVec = hướng Y (chiều dài D = chiều vân 0°)
  const xVec = [0, 0, 0]; xVec[shortAx] = 1;
  const yVec = [0, 0, 0]; yVec[longAx] = 1;
  const nVec = [0, 0, 0]; nVec[thkAxis] = 1;

  // Kiểm tra góc xoay tem/chiều vân (grainRotation: 0° = vân dọc theo cạnh dài, 90° = vân ngang theo cạnh ngắn)
  const attrs = solid.attributes || {};
  const grainRot = Number(attrs.grainRotation || 0) === 90 ? 90 : 0;

  // Lấy biên dạng 2D gốc của tấm trên mặt (shortAx, longAx)
  let rawPoly = null;
  if (solid.geomType === 'extruded' && Array.isArray(solid.profile) && solid.profile.length >= 3) {
    const extAxis = domAxisIdx(solid.axisN);
    if (extAxis === thkAxis) {
      // Tấm đã đùn đúng theo chiều dày -> chiếu thẳng từng đỉnh profile 2D giữ nguyên 100% Chân Chó / Khấu Âm Dương!
      rawPoly = solid.profile.map(([pu, pv]) => {
        const wp = solid.toWorld(pu, pv, 0);
        return [wp[shortAx] - bMin[shortAx], wp[longAx] - bMin[longAx]];
      });
    }
  }
  if (!rawPoly) {
    // Tấm hình hộp chuẩn hoặc mesh: dựng hình chữ nhật bao ngoài
    rawPoly = [
      [0, 0],
      [sz[shortAx], 0],
      [sz[shortAx], sz[longAx]],
      [0, sz[longAx]],
    ];
  }
  rawPoly = ensureCCW(rawPoly);

  // Tọa độ gốc thế giới ứng với (0, 0) của bản trải phẳng
  const originX = bMin[shortAx];
  const originY = bMin[longAx];
  const worldTo2D = (pt) => [pt[shortAx] - originX, pt[longAx] - originY];

  // Phân tích 4 mép dán cạnh (Left: -shortAx, Right: +shortAx, Bottom: -longAx, Top: +longAx)
  const edgeInfo = { left: 0, right: 0, bottom: 0, top: 0 }; // giá trị mm (1.0 / 0.5 / 0)
  const edgeArrows = []; // Tam giác mũi tên chỉ cạnh dán _ABF_EDGE_BANDING
  const bands = Array.isArray(attrs.cncEdgeBands) ? attrs.cncEdgeBands : [];
  let totalEdge10Mm = 0;
  let totalEdge05Mm = 0;

  for (const b of bands) {
    if (!b || !b.normal || b.thkMm <= 0) continue;
    const t = Number(b.thkMm) || 0;
    const nAx = domAxisIdx(b.normal);
    const nSign = b.normal[nAx] >= 0 ? 1 : -1;
    const len = Number(b.lenMm) || 0;
    if (t <= 0.6) totalEdge05Mm += len;
    else totalEdge10Mm += len;

    if (nAx === shortAx) {
      if (nSign < 0) edgeInfo.left = Math.max(edgeInfo.left, t);
      else edgeInfo.right = Math.max(edgeInfo.right, t);
    } else if (nAx === longAx) {
      if (nSign < 0) edgeInfo.bottom = Math.max(edgeInfo.bottom, t);
      else edgeInfo.top = Math.max(edgeInfo.top, t);
    }
  }

  // Trừ độ dày chỉ dán cạnh (nếu bật subtractEdgeBand) trực tiếp vào biên ngoài (chỉ co đúng đỉnh nằm trên mép ngoài, KHÔNG đụng rãnh Khấu/Chân Chó!)
  const subtractBand = opts.subtractEdgeBand !== false;
  const trimL = subtractBand ? edgeInfo.left : 0;
  const trimR = subtractBand ? edgeInfo.right : 0;
  const trimB = subtractBand ? edgeInfo.bottom : 0;
  const trimT = subtractBand ? edgeInfo.top : 0;

  const pb0 = polyBounds(rawPoly);
  const cutPoly = rawPoly.map(([x, y]) => {
    let nx = x;
    let ny = y;
    if (trimL > 0 && Math.abs(x - pb0.minX) < 0.25) nx += trimL;
    if (trimR > 0 && Math.abs(x - pb0.maxX) < 0.25) nx -= trimR;
    if (trimB > 0 && Math.abs(y - pb0.minY) < 0.25) ny += trimB;
    if (trimT > 0 && Math.abs(y - pb0.maxY) < 0.25) ny -= trimT;
    return [Number(nx.toFixed(2)), Number(ny.toFixed(2))];
  });

  // Đưa về gốc [0, 0] sạch sẽ (dịch mọi lỗ/rãnh/mộng theo cùng độ lệch shiftX, shiftY để tâm lỗ giữ nguyên vị trí chính xác so với cạnh cắt!)
  const pb = polyBounds(cutPoly);
  const shiftX = -pb.minX;
  const shiftY = -pb.minY;
  const finalPoly = cutPoly.map(([x, y]) => [Number((x + shiftX).toFixed(2)), Number((y + shiftY).toFixed(2))]);
  const cutW = Number(pb.w.toFixed(2));
  const cutH = Number(pb.h.toFixed(2));

  // Sinh mũi tên tam giác dán cạnh ABF (chỉ vào đúng mép dán)
  const arrowSize = 10;
  if (edgeInfo.left > 0) {
    const my = cutH * 0.5;
    edgeArrows.push([[0, my], [arrowSize, my - arrowSize * 0.55], [arrowSize, my + arrowSize * 0.55]]);
  }
  if (edgeInfo.right > 0) {
    const my = cutH * 0.5;
    edgeArrows.push([[cutW, my], [cutW - arrowSize, my - arrowSize * 0.55], [cutW - arrowSize, my + arrowSize * 0.55]]);
  }
  if (edgeInfo.bottom > 0) {
    const mx = cutW * 0.5;
    edgeArrows.push([[mx, 0], [mx - arrowSize * 0.55, arrowSize], [mx + arrowSize * 0.55, arrowSize]]);
  }
  if (edgeInfo.top > 0) {
    const mx = cutW * 0.5;
    edgeArrows.push([[mx, cutH], [mx - arrowSize * 0.55, cutH - arrowSize], [mx + arrowSize * 0.55, cutH - arrowSize]]);
  }

  // Xác định hướng pháp tuyến Mặt 1 (mặt có Tem nhãn 3D hoặc mặc định +thkAxis) để phân tách chuẩn xác Gia công 2 mặt!
  const midThk = (bMin[thkAxis] + bMax[thkAxis]) * 0.5;
  let topSign = 1;
  if (solid.label && Array.isArray(solid.label.faceNormal) && Math.abs(solid.label.faceNormal[thkAxis]) > 0.5) {
    topSign = solid.label.faceNormal[thkAxis] >= 0 ? 1 : -1;
  }
  const detectSide = (feat) => {
    if (feat && Array.isArray(feat.normal) && Math.abs(feat.normal[thkAxis]) > 0.5) {
      return (feat.normal[thkAxis] * topSign > 0) ? 'top' : 'bottom';
    }
    if (feat && Array.isArray(feat.center)) {
      const d = Number(feat.center[thkAxis]) - midThk;
      if (Math.abs(d) > 0.5) return (d * topSign > 0) ? 'top' : 'bottom';
    }
    return 'top';
  };

  // Chiếu toàn bộ lỗ Cam D16, Chốt D5 & Khử dao ABF_KhuDao lên 2D (tách riêng Mặt 1 & Mặt 2)
  let topHoles = [];
  let botHoles = [];
  if (Array.isArray(attrs.cncHoles)) {
    for (const h of attrs.cncHoles) {
      if (!h || !h.center) continue;
      const tagKey = h.tag || h.layer;
      if (tagKey && opts.tags && opts.tags.has(tagKey) && !opts.tags.get(tagKey)) continue;
      const [hx, hy] = worldTo2D(h.center);
      // Vòng tròn ABF_KhuDao luôn ưu tiên gia công trên Mặt 1 (mặt gắn Tem nhãn)
      const side = h.type === 'khudao' ? 'top' : detectSide(h);
      const obj = {
        type: h.type || 'cam',
        tag: h.tag || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5')))),
        x: Number((hx + shiftX).toFixed(2)),
        y: Number((hy + shiftY).toFixed(2)),
        r: Number(((Number(h.diaMm) || 16) * 0.5).toFixed(2)),
        diaMm: Number(h.diaMm) || 16,
        depthMm: h.depthMm != null ? Number(h.depthMm) : undefined,
        side,
      };
      if (side === 'bottom') botHoles.push(obj);
      else topHoles.push(obj);
    }
  }

  // Chiếu toàn bộ Mộng âm ABF_CHAN_CHO lên 2D (tách riêng Mặt 1 & Mặt 2 — chuẩn 4 tai khử dao Ø5!)
  let topMortises = [];
  let botMortises = [];
  if (Array.isArray(attrs.cncMortises)) {
    for (const m of attrs.cncMortises) {
      if (!m || !m.center) continue;
      const [mx, my] = worldTo2D(m.center);
      const uAx = m.uAxis ? domAxisIdx(m.uAxis) : longAx;
      const rot90 = uAx === longAx;
      const side = detectSide(m);
      const poly = buildDogboneMortise2D(
        mx + shiftX,
        my + shiftY,
        Number(m.lenMm) || 40.1,
        Number(m.thkMm) || 17.5,
        Number(m.dogboneR) || 2.5,
        rot90
      );
      const obj = {
        tag: 'ABF_CHAN_CHO',
        cx: Number((mx + shiftX).toFixed(2)),
        cy: Number((my + shiftY).toFixed(2)),
        side,
        poly,
      };
      if (side === 'bottom') botMortises.push(obj);
      else topMortises.push(obj);
    }
  }

  // Chiếu toàn bộ Rãnh Tag 2D (Tool 6 Bào rãnh — tách riêng Mặt 1 & Mặt 2!)
  let topGrooves = [];
  let botGrooves = [];
  if (Array.isArray(attrs.cncGrooves)) {
    for (const g of attrs.cncGrooves) {
      if (!g) continue;
      const hasPolyPath = g.isPolyline && Array.isArray(g.points3D) && g.points3D.length >= 2;
      if (!g.center && !hasPolyPath) continue;
      const fallbackCenter = hasPolyPath ? g.points3D[Math.floor(g.points3D.length / 2)] : g.center;
      const [gx, gy] = worldTo2D(g.center || fallbackCenter);
      const uAx = g.uAxis ? domAxisIdx(g.uAxis) : longAx;
      const len = Number(g.lenMm) || 100;
      const wid = Number(g.widthMm) || 18;
      const hx = (uAx === shortAx ? len : wid) * 0.5;
      const hy = (uAx === shortAx ? wid : len) * 0.5;
      const cx = gx + shiftX;
      const cy = gy + shiftY;
      const side = detectSide(g);
      let path2D = null;
      if (g.isPolyline && Array.isArray(g.points3D) && g.points3D.length >= 2) {
        path2D = g.points3D.map((pt) => {
          const [px, py] = worldTo2D(pt);
          return [Number((px + shiftX).toFixed(2)), Number((py + shiftY).toFixed(2))];
        });
      }
      const obj = {
        layer: g.layer || 'ABF_RANH',
        name: g.name || 'Ranh',
        side,
        isCenterline: Boolean(g.isCenterline),
        isPolyline: Boolean(path2D),
        path2D,
        depthMm: g.depthMm != null ? Number(g.depthMm) : undefined,
        poly: [
          [Number((cx - hx).toFixed(2)), Number((cy - hy).toFixed(2))],
          [Number((cx + hx).toFixed(2)), Number((cy - hy).toFixed(2))],
          [Number((cx + hx).toFixed(2)), Number((cy + hy).toFixed(2))],
          [Number((cx - hx).toFixed(2)), Number((cy + hy).toFixed(2))],
        ],
      };
      if (side === 'bottom') botGrooves.push(obj);
      else topGrooves.push(obj);
    }
  }

  // Nếu tấm CHỈ có liên kết ở Mặt dưới (0 liên kết ở Mặt trên) -> tự lật ngửa tấm lên Mặt 1 (giống ABF/KSU) để cắt 1 mặt không tốn tờ lật!
  const topFeatCnt = topHoles.length + topMortises.length + topGrooves.length;
  const botFeatCnt = botHoles.length + botMortises.length + botGrooves.length;
  let finalPolyAdj = finalPoly;
  let edgeArrowsAdj = edgeArrows;
  let edgeInfoAdj = edgeInfo;
  if (topFeatCnt === 0 && botFeatCnt > 0) {
    const mirrorPt = ([x, y]) => [Number((cutW - x).toFixed(2)), y];
    finalPolyAdj = ensureCCW(finalPoly.map(mirrorPt));
    edgeArrowsAdj = edgeArrows.map((tri) => tri.map(mirrorPt));
    edgeInfoAdj = { ...edgeInfo, left: edgeInfo.right, right: edgeInfo.left };
    topHoles = botHoles.map((h) => ({ ...h, x: Number((cutW - h.x).toFixed(2)), side: 'top' }));
    topMortises = botMortises.map((m) => ({
      ...m,
      cx: Number((cutW - m.cx).toFixed(2)),
      side: 'top',
      poly: ensureCCW(m.poly.map(mirrorPt)),
    }));
    topGrooves = botGrooves.map((g) => ({
      ...g,
      side: 'top',
      poly: ensureCCW(g.poly.map(mirrorPt)),
      path2D: Array.isArray(g.path2D) ? g.path2D.map(mirrorPt) : null,
    }));
    botHoles = [];
    botMortises = [];
    botGrooves = [];
  }

  const isDoubleSided = (topHoles.length + topMortises.length + topGrooves.length) > 0 &&
    (botHoles.length + botMortises.length + botGrooves.length) > 0;

  const matInfo = solid.getMaterialInfo ? solid.getMaterialInfo() : { name: 'Default', hex: 0xffffff };
  const matHex = matInfo.hex != null ? Number(matInfo.hex) : 0xffffff;
  const hexKey = `#${(matHex & 0xffffff).toString(16).padStart(6, '0').toLowerCase()}`;
  const rawMatName = String(matInfo.name || 'Default').trim();
  const isDefaultStructuralMat = !solid.customMaterial || /^(SX_Van_|SX_Chan_|SX_Ngan_)/i.test(rawMatName);
  // Chuẩn xưởng: xếp ván theo MÀU SẮC thực tế + ĐỘ DÀY ván (không tách riêng Thùng / Cánh / Chân đế khi cùng màu!)
  const displayMatName = isDefaultStructuralMat ? 'Mac_Dinh' : rawMatName;
  const groupKey = `${hexKey}__${thkMm}mm`;

  return {
    solidId: solid.id,
    panelId: solid.panelId != null ? solid.panelId : 0,
    name: solid.name || 'Tam_Van',
    groupName: solid.groupName || '',
    tag: displayMatName,
    materialName: displayMatName,
    materialHex: matHex,
    groupKey,
    thkMm,
    isDoubleSided,
    rawW: Number(sz[shortAx].toFixed(1)),
    rawH: Number(sz[longAx].toFixed(1)),
    w: cutW,
    h: cutH,
    grainRot, // 0° = chiều vân dọc theo h (Y); 90° = chiều vân ngang theo w (X)
    poly: finalPolyAdj,
    edgeInfo: edgeInfoAdj,
    edgeArrows: edgeArrowsAdj,
    totalEdge10Mm,
    totalEdge05Mm,
    holes: topHoles,
    mortises: topMortises,
    grooves: topGrooves,
    backHoles: botHoles,
    backMortises: botMortises,
    backGrooves: botGrooves,
    khauCount: Array.isArray(attrs.cncKhauSlots) ? attrs.cncKhauSlots.length : 0,
  };
}

/**
 * Xoay một điểm 2D trong hộp (origW, origH) theo chiều kim đồng hồ (CW) góc 0°, 90°, 180°, 270°
 * Hệ trục (+X sang phải, +Y lên trên) khớp chuẩn mặt phẳng Z=0 trong 3D và DXF!
 */
export function rotatePtCW(x, y, origW, origH, rotDeg) {
  const deg = ((Number(rotDeg) % 360) + 360) % 360;
  if (deg === 90)  return [Number(y.toFixed(2)), Number((origW - x).toFixed(2))];
  if (deg === 180) return [Number((origW - x).toFixed(2)), Number((origH - y).toFixed(2))];
  if (deg === 270) return [Number((origH - y).toFixed(2)), Number(x.toFixed(2))];
  return [Number(x.toFixed(2)), Number(y.toFixed(2))];
}

/**
 * Biến đổi toàn bộ hình học 2D của panel khi đặt lên tờ ván tại (ox, oy)
 * Hỗ trợ góc xoay 0° / 90° / 180° / 270° theo chiều kim đồng hồ (hoặc boolean rotated tương thích cũ)
 */
export function placePanelGeometry(panel, ox, oy, rotDegOrBool = 0) {
  let rotDeg = 0;
  if (typeof rotDegOrBool === 'boolean') {
    rotDeg = rotDegOrBool ? 90 : 0;
  } else {
    rotDeg = (((Math.round(Number(rotDegOrBool) / 90) * 90) % 360) + 360) % 360;
  }
  const swapped = (rotDeg === 90 || rotDeg === 270);
  const tx = (x, y) => {
    const [rx, ry] = rotatePtCW(x, y, panel.w, panel.h, rotDeg);
    return [Number((ox + rx).toFixed(2)), Number((oy + ry).toFixed(2))];
  };

  return {
    panel,
    x: Number(ox.toFixed(2)),
    y: Number(oy.toFixed(2)),
    w: swapped ? panel.h : panel.w,
    h: swapped ? panel.w : panel.h,
    rotated: swapped,
    rotDeg,
    poly: panel.poly.map(([x, y]) => tx(x, y)),
    edgeArrows: panel.edgeArrows.map((tri) => tri.map(([x, y]) => tx(x, y))),
    holes: (panel.holes || []).map((h) => {
      const [nx, ny] = tx(h.x, h.y);
      return { ...h, x: nx, y: ny };
    }),
    mortises: (panel.mortises || []).map((m) => {
      const [ncx, ncy] = tx(m.cx, m.cy);
      return { ...m, cx: ncx, cy: ncy, poly: m.poly.map(([x, y]) => tx(x, y)) };
    }),
    grooves: (panel.grooves || []).map((g) => ({
      ...g,
      poly: g.poly.map(([x, y]) => tx(x, y)),
      path2D: Array.isArray(g.path2D) ? g.path2D.map(([x, y]) => tx(x, y)) : null,
    })),
    backHoles: (panel.backHoles || []).map((h) => {
      const [nx, ny] = tx(h.x, h.y);
      return { ...h, x: nx, y: ny };
    }),
    backMortises: (panel.backMortises || []).map((m) => {
      const [ncx, ncy] = tx(m.cx, m.cy);
      return { ...m, cx: ncx, cy: ncy, poly: m.poly.map(([x, y]) => tx(x, y)) };
    }),
    backGrooves: (panel.backGrooves || []).map((g) => ({
      ...g,
      poly: g.poly.map(([x, y]) => tx(x, y)),
      path2D: Array.isArray(g.path2D) ? g.path2D.map(([x, y]) => tx(x, y)) : null,
    })),
  };
}

/**
 * Tạo tờ gia công Mặt 2 (Lật phôi ngang qua trục X = sheetW/2 chuẩn ABF & KSU!)
 * Tờ Mặt 2 CHỈ chứa các lỗ/mộng/rãnh của Mặt dưới + đường bao tham chiếu (_ABF_PART_BORDER, KHÔNG cắt đứt!)
 */
export function buildFlipSheetFromFront(frontSheet) {
  const W = frontSheet.sheetW;
  const mx = (x) => Number((W - x).toFixed(2));
  const mirrorPoly = (poly) => ensureCCW(poly.map(([x, y]) => [mx(x), y]));

  const flipItems = frontSheet.items.map((it) => ({
    panel: it.panel,
    x: Number((W - it.x - it.w).toFixed(2)),
    y: it.y,
    w: it.w,
    h: it.h,
    rotated: it.rotated,
    rotDeg: it.rotDeg || 0,
    sheetId: frontSheet.sheetId,
    isFlipItem: true,
    poly: mirrorPoly(it.poly),
    edgeArrows: [],
    holes: (it.backHoles || []).map((h) => ({ ...h, x: mx(h.x), y: h.y })),
    mortises: (it.backMortises || []).map((m) => ({
      ...m,
      cx: mx(m.cx),
      cy: m.cy,
      poly: mirrorPoly(m.poly),
    })),
    grooves: (it.backGrooves || []).map((g) => ({
      ...g,
      poly: mirrorPoly(g.poly),
      path2D: Array.isArray(g.path2D) ? g.path2D.map(([x, y]) => [mx(x), y]) : null,
    })),
    backHoles: [],
    backMortises: [],
    backGrooves: [],
  }));

  return {
    sheetId: frontSheet.sheetId,
    rowIdx: frontSheet.rowIdx,
    indexInGroup: frontSheet.indexInGroup,
    codeLabel: `${frontSheet.rowIdx}-${frontSheet.indexInGroup} (M2)`,
    groupKey: frontSheet.groupKey,
    tag: frontSheet.tag,
    thkMm: frontSheet.thkMm,
    materialName: frontSheet.materialName,
    materialHex: frontSheet.materialHex,
    sheetW: frontSheet.sheetW,
    sheetH: frontSheet.sheetH,
    usedAreaMm2: frontSheet.usedAreaMm2,
    efficiencyPct: frontSheet.efficiencyPct,
    isFlipSheet: true,
    faceSide: 'back',
    frontRef: frontSheet,
    items: flipItems,
    fileBaseName: `${frontSheet.fileBaseName}_MAT2_LAT`,
  };
}

function sheetHasBackFeatures(sh) {
  return sh.items.some((it) =>
    (it.backHoles && it.backHoles.length > 0) ||
    (it.backMortises && it.backMortises.length > 0) ||
    (it.backGrooves && it.backGrooves.length > 0)
  );
}

/**
 * Cập nhật lại thống kê diện tích, tỷ lệ tận dụng, số tờ & tự đồng bộ lại tờ Mặt 2 (Lật phôi) sau khi chỉnh sửa thủ công
 */
export function recalcNestingStats(result) {
  if (!result || !Array.isArray(result.sheets)) return;
  // Giữ lại danh sách các tờ Mặt 1 rồi tự sinh lại cặp tờ Mặt 2 lật gương chuẩn xác 100%!
  const frontSheets = result.sheets.filter((sh) => !sh.isFlipSheet);
  const rebuilt = [];
  let effSum = 0;
  let totalPanels = 0;
  let sheetNum = 1;
  const byGroupCount = new Map();

  for (const sh of frontSheets) {
    sh.sheetId = sheetNum++;
    const gIdx = byGroupCount.get(sh.rowIdx) || 0;
    sh.indexInGroup = gIdx;
    byGroupCount.set(sh.rowIdx, gIdx + 1);

    const hasBack = sheetHasBackFeatures(sh);
    sh.isFlipSheet = false;
    sh.faceSide = 'front';
    sh.hasFlipPartner = hasBack;
    sh.codeLabel = hasBack ? `${sh.rowIdx}-${gIdx} (M1)` : `${sh.rowIdx}-${gIdx}`;

    const cleanTag = String(sh.tag || 'VAN')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || 'VAN';
    sh.fileBaseName = `${cleanTag}___${Number(sh.thkMm)}MM_${String(sh.sheetId).padStart(3, '0')}`;

    let used = 0;
    for (const it of sh.items) {
      it.sheetId = sh.sheetId;
      used += it.w * it.h;
      totalPanels++;
    }
    sh.usedAreaMm2 = used;
    sh.efficiencyPct = Number(((used / Math.max(1, sh.sheetW * sh.sheetH)) * 100).toFixed(1));
    effSum += sh.efficiencyPct;

    rebuilt.push(sh);
    if (hasBack) {
      rebuilt.push(buildFlipSheetFromFront(sh));
    }
  }

  result.sheets = rebuilt;
  if (result.summary) {
    result.summary.totalSheets = frontSheets.length;
    result.summary.totalFlipSheets = rebuilt.length - frontSheets.length;
    result.summary.totalPanels = totalPanels;
    result.summary.avgEfficiencyPct = frontSheets.length
      ? Number((effSum / frontSheets.length).toFixed(1))
      : 0;
  }
}

/**
 * Thêm 1 tờ ván trống vào cùng hàng vật liệu với tờ refSheet (tiện kéo ván từ tờ này sang tờ khác)
 */
export function addBlankSheetToGroup(result, refSheet) {
  if (!result || !Array.isArray(result.sheets) || !refSheet) return null;
  let insertAt = result.sheets.length;
  for (let i = result.sheets.length - 1; i >= 0; i--) {
    if (result.sheets[i].rowIdx === refSheet.rowIdx) {
      insertAt = i + 1;
      break;
    }
  }
  const newSheet = {
    sheetId: result.sheets.length + 1,
    rowIdx: refSheet.rowIdx,
    indexInGroup: 0,
    codeLabel: '',
    groupKey: refSheet.groupKey,
    tag: refSheet.tag,
    thkMm: refSheet.thkMm,
    materialName: refSheet.materialName,
    materialHex: refSheet.materialHex,
    sheetW: refSheet.sheetW,
    sheetH: refSheet.sheetH,
    usedAreaMm2: 0,
    efficiencyPct: 0,
    items: [],
    fileBaseName: '',
  };
  result.sheets.splice(insertAt, 0, newSheet);
  recalcNestingStats(result);
  return newSheet;
}

/**
 * Xóa các tờ ván đang trống (giữ lại ít nhất 1 tờ nếu tất cả đều trống)
 */
export function removeEmptySheets(result) {
  if (!result || !Array.isArray(result.sheets)) return 0;
  const before = result.sheets.length;
  const nonEmpty = result.sheets.filter((sh) => sh.items.length > 0);
  if (nonEmpty.length === 0) return 0;
  result.sheets = nonEmpty;
  recalcNestingStats(result);
  return before - result.sheets.length;
}

/**
 * Bộ xếp hộp 2D MaxRects (Best-Short-Side-Fit) cho 1 tờ ván khổ (sheetW × sheetH)
 */
class MaxRectsBin {
  constructor(sheetW, sheetH, marginMm, kerfMm) {
    this.sheetW = sheetW;
    this.sheetH = sheetH;
    this.margin = marginMm;
    this.kerf = kerfMm;
    this.freeRects = [
      {
        x: marginMm,
        y: marginMm,
        w: Math.max(10, sheetW - marginMm * 2),
        h: Math.max(10, sheetH - marginMm * 2),
      },
    ];
    this.placed = [];
  }

  /**
   * Thử đặt tấm (pw × ph) theo chiến lược Dồn góc Bottom-Left (BL: ưu tiên Y thấp nhất -> X nhỏ nhất -> khít cạnh nhất)
   * Đảm bảo dồn chặt vào góc đã chọn, tuyệt đối KHÔNG còn tấm nhỏ bị bay lơ lửng phía trên!
   */
  insert(pw, ph, allow0, allow90) {
    const kw = pw + this.kerf;
    const kh = ph + this.kerf;
    let bestY = Infinity;
    let bestX = Infinity;
    let bestShort = Infinity;
    let bestNode = null;
    let bestRot = false;

    const consider = (rx, ry, rw, rh, w, h, rot) => {
      const shortSide = Math.min(Math.abs(rw - w), Math.abs(rh - h));
      const isBetter =
        ry < bestY - 0.5 ||
        (Math.abs(ry - bestY) <= 0.5 && rx < bestX - 0.5) ||
        (Math.abs(ry - bestY) <= 0.5 && Math.abs(rx - bestX) <= 0.5 && shortSide < bestShort);
      if (isBetter) {
        bestY = ry;
        bestX = rx;
        bestShort = shortSide;
        bestNode = {
          x: rx,
          y: ry,
          w: Math.min(rw, rot ? kh : kw),
          h: Math.min(rh, rot ? kw : kh),
        };
        bestRot = rot;
      }
    };

    for (const r of this.freeRects) {
      if (allow0 && pw <= r.w + 0.01 && ph <= r.h + 0.01) {
        consider(r.x, r.y, r.w, r.h, pw, ph, false);
      }
      if (allow90 && ph <= r.w + 0.01 && pw <= r.h + 0.01) {
        consider(r.x, r.y, r.w, r.h, ph, pw, true);
      }
    }

    if (!bestNode) return null;
    this._splitFreeRects(bestNode);
    this._pruneFreeRects();
    return { x: bestNode.x, y: bestNode.y, rotated: bestRot };
  }

  _splitFreeRects(used) {
    const next = [];
    for (const r of this.freeRects) {
      if (
        used.x >= r.x + r.w ||
        used.x + used.w <= r.x ||
        used.y >= r.y + r.h ||
        used.y + used.h <= r.y
      ) {
        next.push(r);
        continue;
      }
      if (used.x > r.x) {
        next.push({ x: r.x, y: r.y, w: used.x - r.x, h: r.h });
      }
      if (used.x + used.w < r.x + r.w) {
        next.push({ x: used.x + used.w, y: r.y, w: (r.x + r.w) - (used.x + used.w), h: r.h });
      }
      if (used.y > r.y) {
        next.push({ x: r.x, y: r.y, w: r.w, h: used.y - r.y });
      }
      if (used.y + used.h < r.y + r.h) {
        next.push({ x: r.x, y: used.y + used.h, w: r.w, h: (r.y + r.h) - (used.y + used.h) });
      }
    }
    this.freeRects = next.filter((r) => r.w > 15 && r.h > 15);
  }

  _pruneFreeRects() {
    const rects = this.freeRects;
    const keep = [];
    for (let i = 0; i < rects.length; i++) {
      let contained = false;
      const a = rects[i];
      for (let j = 0; j < rects.length; j++) {
        if (i === j) continue;
        const b = rects[j];
        if (a.x >= b.x - 0.01 && a.y >= b.y - 0.01 && a.x + a.w <= b.x + b.w + 0.01 && a.y + a.h <= b.y + b.h + 0.01) {
          contained = true;
          break;
        }
      }
      if (!contained) keep.push(a);
    }
    this.freeRects = keep;
  }
}

/**
 * Chạy Nesting 2D toàn bộ dự án (tự tách theo nhóm Tag độ dày + Vật liệu)
 */
export function runProjectNesting(model, config = {}) {
  const cfg = {
    sheetW: Math.max(300, Number(config.sheetW) || 1220),
    sheetH: Math.max(300, Number(config.sheetH) || 2440),
    kerfMm: Math.max(0, Number(config.kerfMm != null ? config.kerfMm : 5)),
    marginMm: Math.max(0, Number(config.marginMm != null ? config.marginMm : 3)),
    doubleSideMarginMm: Math.max(0, Number(config.doubleSideMarginMm != null ? config.doubleSideMarginMm : 3)),
    skipHidden: config.skipHidden !== false,
    splitDoubleSided: !!config.splitDoubleSided,
    lockGrain: config.lockGrain !== false,
    subtractEdgeBand: config.subtractEdgeBand !== false,
    selectedOnly: !!config.selectedOnly,
    packCorner: config.packCorner || 'bottom-left', // 'bottom-left' | 'top-left' | 'bottom-right' | 'top-right'
    sortOrder: config.sortOrder || 'area', // 'area' | 'max-side' | 'width' | 'height'
    tags: (config.skipHidden !== false && model.tags) ? model.tags : null,
  };

  const rawSolids = cfg.selectedOnly
    ? model.getSelectedSolids()
    : (cfg.skipHidden ? model.getVisibleSolids() : Array.from(model.solids.values()));

  const panels = [];
  let autoIdx = 1;
  for (const s of rawSolids) {
    const p = flattenSolidToPanel2D(s, cfg);
    if (!p) continue;
    if (!p.panelId || p.panelId <= 0) p.panelId = autoIdx;
    autoIdx++;
    panels.push(p);
  }

  // Nhóm theo Tag độ dày + Vật liệu (tách thêm nhóm 2 mặt nếu bật splitDoubleSided)
  const groups = new Map();
  for (const p of panels) {
    const gKey = (cfg.splitDoubleSided && p.isDoubleSided) ? `${p.groupKey}__2MAT` : p.groupKey;
    if (!groups.has(gKey)) {
      groups.set(gKey, {
        groupKey: gKey,
        tag: (cfg.splitDoubleSided && p.isDoubleSided) ? `${p.tag}_2MAT` : p.tag,
        thkMm: p.thkMm,
        materialName: p.materialName,
        materialHex: p.materialHex,
        isDoubleSided: cfg.splitDoubleSided && p.isDoubleSided,
        panels: [],
      });
    }
    groups.get(gKey).panels.push(p);
  }

  const sheets = [];
  const unplaced = [];
  let globalSheetIndex = 1;
  let groupRowIndex = 1;

  for (const grp of groups.values()) {
    // Sắp xếp theo thứ tự dồn (Mặc định: diện tích giảm dần | Cạnh dài | Rộng | Cao)
    const sorted = [...grp.panels].sort((a, b) => {
      if (cfg.sortOrder === 'max-side') return Math.max(b.w, b.h) - Math.max(a.w, a.h);
      if (cfg.sortOrder === 'width') return b.w - a.w || b.h - a.h;
      if (cfg.sortOrder === 'height') return b.h - a.h || b.w - a.w;
      return (b.w * b.h) - (a.w * a.h);
    });
    const bins = [];
    const activeMargin = grp.isDoubleSided ? Math.max(cfg.marginMm, cfg.doubleSideMarginMm) : cfg.marginMm;

    for (const p of sorted) {
      let allow0 = true;
      let allow90 = true;
      if (cfg.lockGrain) {
        if (p.grainRot === 90) {
          allow0 = false;
          allow90 = true;
        } else {
          allow0 = true;
          allow90 = false;
        }
        const usableW = cfg.sheetW - activeMargin * 2;
        const usableH = cfg.sheetH - activeMargin * 2;
        if (allow0 && (p.w > usableW || p.h > usableH) && (p.h <= usableW && p.w <= usableH)) {
          allow90 = true;
        }
        if (allow90 && (p.h > usableW || p.w > usableH) && (p.w <= usableW && p.h <= usableH)) {
          allow0 = true;
        }
      }

      let placement = null;
      let targetBin = null;
      for (const bin of bins) {
        const res = bin.insert(p.w, p.h, allow0, allow90);
        if (res) {
          placement = res;
          targetBin = bin;
          break;
        }
      }

      if (!placement) {
        const newBin = new MaxRectsBin(cfg.sheetW, cfg.sheetH, activeMargin, cfg.kerfMm);
        const res = newBin.insert(p.w, p.h, allow0, allow90);
        if (res) {
          bins.push(newBin);
          placement = res;
          targetBin = newBin;
        }
      }

      if (placement && targetBin) {
        // Áp dụng góc dồn ván (Trái dưới / Trái trên / Phải dưới / Phải trên)
        const placedW = placement.rotated ? p.h : p.w;
        const placedH = placement.rotated ? p.w : p.h;
        let ox = placement.x;
        let oy = placement.y;
        if (cfg.packCorner === 'top-left' || cfg.packCorner === 'top-right') {
          oy = cfg.sheetH - oy - placedH;
        }
        if (cfg.packCorner === 'bottom-right' || cfg.packCorner === 'top-right') {
          ox = cfg.sheetW - ox - placedW;
        }
        targetBin.placed.push(placePanelGeometry(p, ox, oy, placement.rotated));
      } else {
        unplaced.push(p);
      }
    }

    const sheetArea = cfg.sheetW * cfg.sheetH;
    const rowIdx = groupRowIndex++;
    bins.forEach((bin, idxInGroup) => {
      let usedArea = 0;
      for (const item of bin.placed) {
        usedArea += item.w * item.h;
      }
      const effPct = Number(((usedArea / sheetArea) * 100).toFixed(1));
      const sheetId = globalSheetIndex++;
      bin.placed.forEach((it) => { it.sheetId = sheetId; });

      const cleanTag = String(grp.tag || 'VAN')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') || 'VAN';
      const thkTxt = `${Number(grp.thkMm)}MM`;
      const frontSheet = {
        sheetId,
        rowIdx,
        indexInGroup: idxInGroup,
        codeLabel: `${rowIdx}-${idxInGroup}`,
        groupKey: grp.groupKey,
        tag: grp.tag,
        thkMm: grp.thkMm,
        materialName: grp.materialName,
        materialHex: grp.materialHex,
        sheetW: cfg.sheetW,
        sheetH: cfg.sheetH,
        usedAreaMm2: usedArea,
        efficiencyPct: effPct,
        isFlipSheet: false,
        faceSide: 'front',
        hasFlipPartner: false,
        items: bin.placed,
        fileBaseName: `${cleanTag}___${thkTxt}_${String(sheetId).padStart(3, '0')}`,
      };
      if (sheetHasBackFeatures(frontSheet)) {
        frontSheet.hasFlipPartner = true;
        frontSheet.codeLabel = `${rowIdx}-${idxInGroup} (M1)`;
        sheets.push(frontSheet);
        sheets.push(buildFlipSheetFromFront(frontSheet));
      } else {
        sheets.push(frontSheet);
      }
    });
  }

  // Tổng hợp thống kê toàn dự án (BOM — cộng đủ cả liên kết Mặt 1 & Mặt 2!)
  let totalEdge10m = 0;
  let totalEdge05m = 0;
  let totalCams = 0;
  let totalChots = 0;
  let totalMortises = 0;
  let totalGrooves = 0;
  for (const p of panels) {
    totalEdge10m += p.totalEdge10Mm / 1000;
    totalEdge05m += p.totalEdge05Mm / 1000;
    const allH = [...(p.holes || []), ...(p.backHoles || [])];
    totalCams += allH.filter((h) => h.type === 'cam').length;
    totalChots += allH.filter((h) => h.type === 'chot').length;
    totalMortises += (p.mortises?.length || 0) + (p.backMortises?.length || 0);
    totalGrooves += (p.grooves?.length || 0) + (p.backGrooves?.length || 0);
  }
  const physicalSheets = sheets.filter((sh) => !sh.isFlipSheet);
  const avgEff = physicalSheets.length > 0
    ? Number((physicalSheets.reduce((s, sh) => s + sh.efficiencyPct, 0) / physicalSheets.length).toFixed(1))
    : 0;

  return {
    cfg,
    sheets,
    panels,
    unplaced,
    summary: {
      totalSheets: physicalSheets.length,
      totalFlipSheets: sheets.length - physicalSheets.length,
      totalPanels: panels.length,
      avgEfficiencyPct: avgEff,
      totalEdge10m: Number(totalEdge10m.toFixed(2)),
      totalEdge05m: Number(totalEdge05m.toFixed(2)),
      totalCams,
      totalChots,
      totalMortises,
      totalGrooves,
    },
  };
}
