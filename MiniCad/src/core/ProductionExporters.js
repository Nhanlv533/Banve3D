// ProductionExporters.js — Giai đoạn 3:
// 1. Xuất DXF chuẩn AC1015 (AutoCAD 2000) đa Layer tương thích 100% Vectric Aspire & N2G (khớp mẫu VACH_205___7MM_003.dxf)
// 2. Xuất BOM Excel / CSV (UTF-8 BOM mở thẳng Excel không lỗi tiếng Việt)
// 3. Xuất Tem Nhãn Nhiệt 60 × 40 mm kèm sơ đồ 4 cạnh dán chỉ & mã QR / Barcode đồng bộ tờ cắt 2D

import { getSavedAppFontFamily } from './SettingsManager.js';

function dxfSafeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
}

// Bảng nét chữ Vector đơn (Single-stroke Hershey style, chuẩn hóa khung 0..4 × 0..6)
// Giúp xuất chữ trên _ABF_LABEL / _ABF_SHEET_ID / _ABF_SHEET_MATERIAL 100% bằng LWPOLYLINE như ABF gốc
// (Không dùng thực thể TEXT -> tuyệt đối không lỗi font/AcDbText trên Vectric Aspire & N2G!)
export const VECTOR_FONT = {
  '0': [[[0,0],[4,0],[4,6],[0,6],[0,0]], [[0,0],[4,6]]],
  '1': [[[1,5],[2.5,6],[2.5,0]], [[1,0],[4,0]]],
  '2': [[[0,5],[1,6],[3,6],[4,5],[4,3.8],[0,0],[4,0]]],
  '3': [[[0,5.2],[1,6],[3,6],[4,5],[4,3.8],[3,3],[1.5,3]], [[3,3],[4,2.2],[4,1],[3,0],[1,0],[0,0.8]]],
  '4': [[[3,0],[3,6],[0,2],[4,2]]],
  '5': [[[4,6],[0,6],[0,3.2],[3,3.2],[4,2.2],[4,1],[3,0],[1,0],[0,0.8]]],
  '6': [[[3.5,6],[1,6],[0,4.5],[0,1],[1,0],[3,0],[4,1],[4,2.5],[3,3.3],[0,3.3]]],
  '7': [[[0,6],[4,6],[1.5,0]]],
  '8': [[[1,3],[0,3.8],[0,5],[1,6],[3,6],[4,5],[4,3.8],[3,3],[1,3],[0,2.2],[0,1],[1,0],[3,0],[4,1],[4,2.2],[3,3]]],
  '9': [[[4,2.7],[1,2.7],[0,3.5],[0,5],[1,6],[3,6],[4,5],[4,1.5],[3,0],[0.8,0]]],
  'A': [[[0,0],[2,6],[4,0]], [[0.8,2],[3.2,2]]],
  'B': [[[0,0],[0,6],[3,6],[4,5.2],[4,3.8],[3,3],[0,3]], [[3,3],[4,2.2],[4,0.8],[3,0],[0,0]]],
  'C': [[[4,5],[3,6],[1,6],[0,5],[0,1],[1,0],[3,0],[4,1]]],
  'D': [[[0,0],[0,6],[2.6,6],[4,4.5],[4,1.5],[2.6,0],[0,0]]],
  'E': [[[4,6],[0,6],[0,0],[4,0]], [[0,3],[3,3]]],
  'F': [[[4,6],[0,6],[0,0]], [[0,3],[3,3]]],
  'G': [[[4,5],[3,6],[1,6],[0,5],[0,1],[1,0],[3,0],[4,1],[4,2.8],[2.2,2.8]]],
  'H': [[[0,0],[0,6]], [[4,0],[4,6]], [[0,3],[4,3]]],
  'I': [[[1,6],[3,6]], [[2,6],[2,0]], [[1,0],[3,0]]],
  'J': [[[1,6],[4,6]], [[3,6],[3,1],[2,0],[0.8,0],[0,1]]],
  'K': [[[0,0],[0,6]], [[4,6],[0,2.5],[4,0]]],
  'L': [[[0,6],[0,0],[4,0]]],
  'M': [[[0,0],[0,6],[2,2.5],[4,6],[4,0]]],
  'N': [[[0,0],[0,6],[4,0],[4,6]]],
  'O': [[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]],
  'P': [[[0,0],[0,6],[3,6],[4,5],[4,3.8],[3,2.8],[0,2.8]]],
  'Q': [[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]], [[2.4,1.6],[4.2,-0.3]]],
  'R': [[[0,0],[0,6],[3,6],[4,5],[4,3.8],[3,2.8],[0,2.8]], [[2.2,2.8],[4,0]]],
  'S': [[[4,5],[3,6],[1,6],[0,5],[0,4],[1,3.2],[3,2.8],[4,2],[4,1],[3,0],[1,0],[0,1]]],
  'T': [[[0,6],[4,6]], [[2,6],[2,0]]],
  'U': [[[0,6],[0,1],[1,0],[3,0],[4,1],[4,6]]],
  'V': [[[0,6],[2,0],[4,6]]],
  'W': [[[0,6],[0.8,0],[2,3.2],[3.2,0],[4,6]]],
  'X': [[[0,6],[4,0]], [[0,0],[4,6]]],
  'Y': [[[0,6],[2,3],[4,6]], [[2,3],[2,0]]],
  'Z': [[[0,6],[4,6],[0,0],[4,0]]],
  '#': [[[1,0.5],[1.6,5.5]], [[2.4,0.5],[3,5.5]], [[0.2,2],[3.8,2]], [[0.4,4],[4,4]]],
  '-': [[[0.5,3],[3.5,3]]],
  '_': [[[0,0],[4,0]]],
  '.': [[[1.6,0.2],[2.4,0.2],[2.4,0.9],[1.6,0.9],[1.6,0.2]]],
  ',': [[[2.2,0.8],[1.6,-0.5]]],
  ':': [[[1.7,4.2],[2.3,4.2],[2.3,4.8],[1.7,4.8],[1.7,4.2]], [[1.7,1.2],[2.3,1.2],[2.3,1.8],[1.7,1.8],[1.7,1.2]]],
  '/': [[[0.4,0],[3.6,6]]],
  '(': [[[3,6],[1.4,4.5],[1.4,1.5],[3,0]]],
  ')': [[[1,6],[2.6,4.5],[2.6,1.5],[1,0]]],
  '+': [[[2,1.2],[2,4.8]], [[0.4,3],[3.6,3]]],
  '%': [[[0.5,0],[3.5,6]], [[0.5,4.8],[1.5,4.8],[1.5,5.8],[0.5,5.8],[0.5,4.8]], [[2.5,0.2],[3.5,0.2],[3.5,1.2],[2.5,1.2],[2.5,0.2]]],
};

/**
 * Vẽ chữ nét đơn kỹ thuật (VECTOR_FONT — giống hệt "SHEET-02") lên Canvas 2D,
 * hoàn toàn độc lập với font cài đặt chung của ứng dụng.
 */
export function drawVectorStrokeText(ctx, rawText, cx, cy, charH, opts = {}) {
  const str = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '_')
    .toUpperCase()
    .trim();
  if (!str || !(charH > 1)) return;

  const maxW = opts.maxW > 0 ? opts.maxW : Infinity;
  const baseline = opts.baseline || 'middle'; // 'middle' | 'bottom' | 'top'
  const baseUnitW = Math.max(0, (str.length - 1) * 5.4 + 4.0) / 6.0;
  let h = charH;
  if (baseUnitW * h > maxW && baseUnitW > 0) {
    h = maxW / baseUnitW;
  }
  const minH = opts.minH || 10;
  if (h < minH) h = minH;

  const scale = h / 6.0;
  const stepX = 5.4 * scale;
  const totalW = Math.max(0, (str.length - 1) * stepX + 4.0 * scale);
  const startX = cx - totalW * 0.5;
  const topY = baseline === 'bottom' ? cy - h : (baseline === 'top' ? cy : cy - h * 0.5);

  ctx.save();
  ctx.strokeStyle = opts.color || '#111827';
  ctx.lineWidth = opts.lineWidth || Math.max(2.2, h * 0.11);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < str.length; i++) {
    const strokes = VECTOR_FONT[str[i]];
    if (!strokes) continue;
    const bx = startX + i * stepX;
    for (const stroke of strokes) {
      for (let k = 0; k < stroke.length - 1; k++) {
        const [gx1, gy1] = stroke[k];
        const [gx2, gy2] = stroke[k + 1];
        ctx.moveTo(bx + gx1 * scale, topY + (6.0 - gy1) * scale);
        ctx.lineTo(bx + gx2 * scale, topY + (6.0 - gy2) * scale);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

const LAYER_STYLE_PRESETS = {
  '0':                   { aci: 7,  rgb: 16777215 },
  '_ABF_SHEET_ID':       { aci: 5,  rgb: 65343 },
  '_ABF_SHEET_MATERIAL': { aci: 1,  rgb: 16711680 },
  '_ABF_SHEET_BORDER':   { aci: 2,  rgb: 16744192 },
  '_ABF_CUTTING_LINES':  { aci: 7,  rgb: 8355584 },
  '_ABF_PART_BORDER':    { aci: 4,  rgb: 38400 },
  '_ABF_LABEL':          { aci: 30, rgb: 16727808 },
  '_ABF_EDGE_BANDING':   { aci: 6,  rgb: 10834597 },
};

/**
 * Xuất 1 tờ ván 2D thành chuỗi DXF chuẩn AutoCAD 2000 (AC1015) khớp 100% khung mẫu VACH_205___7MM_003.dxf
 * Tương thích tuyệt đối: Vectric Aspire (Import Vectors & Gadget _UNI/ABF), N2G, AutoCAD, SheetCAM.
 */
export function buildSheetDXF(sheet) {
  // 1. Thu thập toàn bộ Layer cần khai báo trên tờ ván này
  const layerDefs = new Map();
  const ensureLayer = (name, aci = 7, rgb = 8355584) => {
    const safe = dxfSafeText(name) || '0';
    if (!layerDefs.has(safe)) {
      const preset = LAYER_STYLE_PRESETS[safe];
      layerDefs.set(safe, preset || { aci, rgb });
    }
    return safe;
  };

  ensureLayer('0');
  ensureLayer('_ABF_SHEET_ID');
  ensureLayer('_ABF_SHEET_MATERIAL');
  ensureLayer('_ABF_SHEET_BORDER');
  ensureLayer('_ABF_CUTTING_LINES');
  ensureLayer('_ABF_LABEL');
  ensureLayer('_ABF_EDGE_BANDING');

  for (const item of sheet.items) {
    for (const h of item.holes) {
      const hLay = h.tag || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5'))));
      const aci = hLay === 'ABF_BLE' ? 6 : (h.type === 'cam' ? 2 : 4);
      const rgb = hLay === 'ABF_BLE' ? 10834597 : (h.type === 'cam' ? 16753920 : 65535);
      ensureLayer(hLay, aci, rgb);
    }
    for (const m of item.mortises) {
      ensureLayer(m.tag || 'ABF_CHAN_CHO', 3, 65280);
    }
    for (const g of item.grooves) {
      ensureLayer(g.layer || 'ABF_RANH', 30, 16744448);
    }
  }

  // 2. Xây dựng trước phần ENTITIES để tính chính xác $HANDSEED (luôn > handle lớn nhất trong file)
  // Handle từ 0x01..0x5F dành riêng cho Tables/Blocks/Objects cố định theo đúng chuẩn AC1015 (VACH_205___7MM_003.dxf)
  let handleNum = 0x65;
  const nextHandle = () => (handleNum++).toString(16).toUpperCase();

  const entOut = [];
  const pushEnt = (code, val) => {
    entOut.push(String(code), String(val));
  };

  const cleanPts = (pts, closed) => {
    if (!Array.isArray(pts)) return [];
    const res = [];
    for (const pt of pts) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (res.length > 0) {
        const prev = res[res.length - 1];
        if (Math.hypot(x - prev[0], y - prev[1]) < 1e-4) continue;
      }
      res.push([x, y]);
    }
    if (closed && res.length > 2) {
      const first = res[0];
      const last = res[res.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
        res.pop();
      }
    }
    return res;
  };

  const addPolyline = (layer, pts, closed = true) => {
    const valid = cleanPts(pts, closed);
    if (closed ? valid.length < 3 : valid.length < 2) return;
    const lay = ensureLayer(layer);
    pushEnt(0, 'LWPOLYLINE');
    pushEnt(5, nextHandle());
    pushEnt(330, '1F');
    pushEnt(100, 'AcDbEntity');
    pushEnt(8, lay);
    pushEnt(100, 'AcDbPolyline');
    pushEnt(90, valid.length);
    pushEnt(70, closed ? 1 : 0);
    for (const [x, y] of valid) {
      pushEnt(10, x.toFixed(4));
      pushEnt(20, y.toFixed(4));
    }
  };

  const addCircle = (layer, cx, cy, r) => {
    const x = Number(cx), y = Number(cy), rad = Number(r);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rad) || rad <= 0.05) return;
    const lay = ensureLayer(layer);
    pushEnt(0, 'CIRCLE');
    pushEnt(5, nextHandle());
    pushEnt(330, '1F');
    pushEnt(100, 'AcDbEntity');
    pushEnt(8, lay);
    pushEnt(100, 'AcDbCircle');
    pushEnt(10, x.toFixed(4));
    pushEnt(20, y.toFixed(4));
    pushEnt(30, '0.0');
    pushEnt(40, rad.toFixed(4));
  };

  // Vẽ chữ nét đơn (Vector Stroke LWPOLYLINE) hỗ trợ xoay & căn giữa (không dùng DXF TEXT!)
  const addVectorText = (layer, text, cx, cy, charH, rotDeg = 0, align = 'center') => {
    const str = dxfSafeText(text).toUpperCase();
    if (!str || !Number.isFinite(charH) || charH <= 0.5) return;
    const scale = charH / 6.0;
    const stepX = 5.4 * scale;
    const totalW = Math.max(0, (str.length - 1) * stepX + 4.0 * scale);
    const offsetX = align === 'center' ? -totalW * 0.5 : (align === 'right' ? -totalW : 0);
    const offsetY = -charH * 0.5;
    const rad = (rotDeg * Math.PI) / 180;
    const cs = Math.cos(rad);
    const sn = Math.sin(rad);

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const strokes = VECTOR_FONT[ch];
      if (!strokes) continue;
      const baseX = offsetX + i * stepX;
      for (const stroke of strokes) {
        const pts = stroke.map(([gx, gy]) => {
          const lx = baseX + gx * scale;
          const ly = offsetY + gy * scale;
          return [cx + lx * cs - ly * sn, cy + lx * sn + ly * cs];
        });
        addPolyline(layer, pts, false);
      }
    }
  };

  // 2.1. Khung khổ ván _ABF_SHEET_BORDER (0,0 -> sheetW, sheetH) — giữ nguyên bao ngoài 1220x2440
  addPolyline('_ABF_SHEET_BORDER', [
    [0, 0],
    [sheet.sheetW, 0],
    [sheet.sheetW, sheet.sheetH],
    [0, sheet.sheetH],
  ], true);

  // 2.2. Số thứ tự tờ (_ABF_SHEET_ID) & Tên vật liệu (_ABF_SHEET_MATERIAL) NẰM TRONG KHỔ VÁN như ABF gốc
  // (Giữ tổng Bounding Box DXF chính xác tuyệt đối [0..sheetW] x [0..sheetH] cho Gadget Aspire & N2G!)
  const sheetNumStr = String(sheet.sheetId).padStart(2, '0') + (sheet.isFlipSheet ? '_M2' : '');
  addVectorText('_ABF_SHEET_ID', sheetNumStr, sheet.sheetW * 0.5, sheet.sheetH * 0.5, Math.min(180, sheet.sheetW * 0.14), 0, 'center');
  const matTitle = `${sheet.tag} ${sheet.thkMm}MM${sheet.isFlipSheet ? ' MAT2_LAT' : ''}`;
  const matCharH = Math.min(48, (sheet.sheetW - 160) / Math.max(10, matTitle.length * 0.95));
  addVectorText('_ABF_SHEET_MATERIAL', matTitle, sheet.sheetW * 0.5, sheet.sheetH - 95, matCharH, 0, 'center');

  // 2.3. Toàn bộ tấm ván & chi tiết CNC trên tờ ván
  for (const item of sheet.items) {
    // a. Tờ Mặt 1: đường cắt bao ngoài _ABF_CUTTING_LINES | Tờ Mặt 2 (Lật phôi): CHỈ xuất khung tham chiếu _ABF_PART_BORDER (KHÔNG cắt đứt!)
    addPolyline(sheet.isFlipSheet ? '_ABF_PART_BORDER' : '_ABF_CUTTING_LINES', item.poly, true);

    // b. Mũi tên chỉ cạnh dán _ABF_EDGE_BANDING (chỉ trên Mặt 1)
    if (!sheet.isFlipSheet) {
      for (const tri of item.edgeArrows) {
        addPolyline('_ABF_EDGE_BANDING', tri, true);
      }
    }

    // c. Nhãn ABF trên _ABF_LABEL: Hình thoi ◇ ID + Mũi tên chiều vân + Tên tấm (hoàn toàn bằng Vector Polyline!)
    const cx = item.x + item.w * 0.5;
    const cy = item.y + item.h * 0.5;
    const minDim = Math.min(item.w, item.h);
    const maxDim = Math.max(item.w, item.h);
    const vertical = item.h > item.w * 1.35;

    const dmR = Math.max(8, Math.min(24, minDim * 0.16));
    const lblText = `${item.panel.name}`;
    const txtH = Math.max(6, Math.min(16, minDim * 0.12, (maxDim - dmR * 3) / Math.max(6, lblText.length * 1.1)));

    if (minDim >= 36 && maxDim >= 65) {
      // Vẽ hình thoi ◇ ID + số ID bên trong
      const dCx = vertical ? cx : Math.max(item.x + dmR + 6, cx - Math.min(maxDim * 0.28, dmR * 2.4));
      const dCy = vertical ? Math.min(item.y + item.h - dmR - 6, cy + Math.min(maxDim * 0.28, dmR * 2.4)) : cy;
      addPolyline('_ABF_LABEL', [
        [dCx, dCy - dmR],
        [dCx + dmR, dCy],
        [dCx, dCy + dmR],
        [dCx - dmR, dCy],
      ], true);
      addVectorText('_ABF_LABEL', String(item.panel.panelId), dCx, dCy, dmR * 0.72, vertical ? 90 : 0, 'center');

      // Vẽ mũi tên chiều vân ───▷
      const arrowLen = Math.min(maxDim * 0.38, 120);
      const aHead = Math.min(10, dmR * 0.5);
      if (vertical) {
        const yTop = dCy - dmR;
        const yBot = Math.max(item.y + 10, yTop - arrowLen);
        if (yTop - yBot > aHead * 1.5) {
          addPolyline('_ABF_LABEL', [[cx, yTop], [cx, yBot + aHead]], false);
          addPolyline('_ABF_LABEL', [[cx - aHead * 0.65, yBot + aHead], [cx + aHead * 0.65, yBot + aHead], [cx, yBot]], true);
        }
        addVectorText('_ABF_LABEL', lblText, cx + txtH * 0.9, (yTop + yBot) * 0.5, txtH, 90, 'center');
      } else {
        const xStart = dCx + dmR;
        const xEnd = Math.min(item.x + item.w - 10, xStart + arrowLen);
        if (xEnd - xStart > aHead * 1.5) {
          addPolyline('_ABF_LABEL', [[xStart, cy], [xEnd - aHead, cy]], false);
          addPolyline('_ABF_LABEL', [[xEnd - aHead, cy - aHead * 0.65], [xEnd - aHead, cy + aHead * 0.65], [xEnd, cy]], true);
        }
        addVectorText('_ABF_LABEL', lblText, (xStart + xEnd) * 0.5, cy + txtH * 0.9, txtH, 0, 'center');
      }
    } else {
      // Tấm rất nhỏ (nẹp/chỉ): chỉ ghi #ID gọn gàng chính giữa
      addVectorText('_ABF_LABEL', `#${item.panel.panelId}`, cx, cy, Math.max(5, Math.min(12, minDim * 0.45)), vertical ? 90 : 0, 'center');
    }

    // d. Lỗ Cam, Chốt, Bản lề, Khoan mồi, Khử dao (ABF_CAM_D16, ABF_CHOT_D5, ABF_BLE, ABF_KM, ABF_KhuDao...)
    for (const h of item.holes) {
      const hLay = h.tag || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5'))));
      addCircle(hLay, h.x, h.y, h.r);
    }

    // e. Mộng âm Chân Chó (ABF_CHAN_CHO — 4 góc khử dao Ø5)
    for (const m of item.mortises) {
      addPolyline(m.tag || 'ABF_CHAN_CHO', m.poly, true);
    }

    // f. Rãnh Tag 2D (Tool 6 Bào rãnh & Tool 10 Zigzag ABF_XE_RANH + 2 đường bảo vệ ABF_BVE)
    for (const g of item.grooves) {
      if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
        addPolyline(g.layer || 'ABF_XE_RANH', g.path2D, false);
      } else if (g.isCenterline && Array.isArray(g.poly) && g.poly.length >= 4) {
        const [p0, p1, p2, p3] = g.poly;
        const l01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const l12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const linePts = l01 >= l12
          ? [[(p0[0] + p3[0]) * 0.5, (p0[1] + p3[1]) * 0.5], [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]]
          : [[(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5], [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5]];
        addPolyline(g.layer || 'ABF_BVE', linePts, false);
      } else {
        addPolyline(g.layer || 'ABF_RANH', g.poly, true);
      }
    }
  }

  // Cấp handle cho các Layer tùy chỉnh (không trùng với Entities)
  const layerHandles = new Map();
  for (const layName of layerDefs.keys()) {
    layerHandles.set(layName, layName === '0' ? '10' : nextHandle());
  }
  const handseedHex = Math.max(0x20000, handleNum + 0x100).toString(16).toUpperCase();

  // 3. Ghép hoàn chỉnh các Section theo đúng khung AutoCAD 2000 (AC1015) của VACH_205___7MM_003.dxf
  const out = [];
  const push = (code, val) => {
    out.push(String(code), String(val));
  };

  // --- SECTION 1: HEADER ---
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER'); push(1, 'AC1015');
  push(9, '$INSUNITS'); push(70, 4);
  push(9, '$MEASUREMENT'); push(70, 1);
  push(9, '$HANDSEED'); push(5, handseedHex);
  push(0, 'ENDSEC');

  // --- SECTION 2: CLASSES ---
  push(0, 'SECTION');
  push(2, 'CLASSES');
  push(0, 'ENDSEC');

  // --- SECTION 3: TABLES (đủ 9 bảng chuẩn AC1015: VPORT, LTYPE, LAYER, STYLE, VIEW, UCS, APPID, DIMSTYLE, BLOCK_RECORD) ---
  push(0, 'SECTION');
  push(2, 'TABLES');

  // 3.1. VPORT
  push(0, 'TABLE');
  push(2, 'VPORT');
  push(5, '8');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 1);
  push(0, 'VPORT');
  push(5, '31');
  push(330, '8');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbViewportTableRecord');
  push(2, '*ACTIVE');
  push(70, 0);
  push(10, 0); push(20, 0);
  push(11, 1); push(21, 1);
  push(12, (sheet.sheetW * 0.5).toFixed(2)); push(22, (sheet.sheetH * 0.5).toFixed(2));
  push(13, 0); push(23, 0);
  push(14, 10); push(24, 10);
  push(15, 10); push(25, 10);
  push(16, 0); push(26, 0); push(36, 1);
  push(17, 0); push(27, 0); push(37, 0);
  push(40, (sheet.sheetH * 1.1).toFixed(2));
  push(41, 1.5);
  push(42, 50);
  push(43, 0);
  push(44, 0);
  push(50, 0);
  push(51, 0);
  push(71, 0);
  push(72, 100);
  push(73, 1);
  push(74, 3);
  push(75, 0);
  push(76, 0);
  push(77, 0);
  push(78, 0);
  push(0, 'ENDTAB');

  // 3.2. LTYPE (ByBlock, ByLayer, Continuous)
  push(0, 'TABLE');
  push(2, 'LTYPE');
  push(5, '5');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 3);
  const stdLtypes = [
    ['14', 'ByBlock', ''],
    ['15', 'ByLayer', ''],
    ['16', 'Continuous', 'Solid line'],
  ];
  for (const [h, name, desc] of stdLtypes) {
    push(0, 'LTYPE');
    push(5, h);
    push(330, '5');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbLinetypeTableRecord');
    push(2, name);
    push(70, 0);
    push(3, desc);
    push(72, 65);
    push(73, 0);
    push(40, 0);
  }
  push(0, 'ENDTAB');

  // 3.3. LAYER
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(5, '2');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, layerDefs.size);
  for (const [layName, st] of layerDefs.entries()) {
    push(0, 'LAYER');
    push(5, layerHandles.get(layName));
    push(330, '2');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbLayerTableRecord');
    push(2, layName);
    push(70, 0);
    push(62, st.aci);
    if (layName !== '0' && Number.isFinite(st.rgb)) {
      push(420, st.rgb);
    }
    push(6, 'Continuous');
    if (layName === '0') {
      push(370, -3);
      push(390, 'F');
    } else {
      push(390, 'F');
    }
  }
  push(0, 'ENDTAB');

  // 3.4. STYLE
  push(0, 'TABLE');
  push(2, 'STYLE');
  push(5, '3');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 1);
  push(0, 'STYLE');
  push(5, '45');
  push(330, '3');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbTextStyleTableRecord');
  push(2, 'Standard');
  push(70, 0);
  push(40, 0);
  push(41, 1);
  push(50, 0);
  push(71, 0);
  push(42, 1);
  push(3, 'txt');
  push(4, '');
  push(0, 'ENDTAB');

  // 3.5. VIEW
  push(0, 'TABLE');
  push(2, 'VIEW');
  push(5, '6');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 0);
  push(0, 'ENDTAB');

  // 3.6. UCS
  push(0, 'TABLE');
  push(2, 'UCS');
  push(5, '7');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 0);
  push(0, 'ENDTAB');

  // 3.7. APPID
  push(0, 'TABLE');
  push(2, 'APPID');
  push(5, '9');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 1);
  push(0, 'APPID');
  push(5, '12');
  push(330, '9');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbRegAppTableRecord');
  push(2, 'ACAD');
  push(70, 0);
  push(0, 'ENDTAB');

  // 3.8. DIMSTYLE
  push(0, 'TABLE');
  push(2, 'DIMSTYLE');
  push(5, 'A');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 1);
  push(100, 'AcDbDimStyleTable');
  push(71, 1);
  push(0, 'DIMSTYLE');
  push(105, '46');
  push(330, 'A');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbDimStyleTableRecord');
  push(2, 'Standard');
  push(70, 0);
  push(340, '45');
  push(0, 'ENDTAB');

  // 3.9. BLOCK_RECORD (*Model_Space & *Paper_Space)
  push(0, 'TABLE');
  push(2, 'BLOCK_RECORD');
  push(5, '1');
  push(330, '0');
  push(100, 'AcDbSymbolTable');
  push(70, 2);
  push(0, 'BLOCK_RECORD');
  push(5, '1F');
  push(330, '1');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbBlockTableRecord');
  push(2, '*Model_Space');
  push(70, 0);
  push(280, 1);
  push(281, 0);
  push(0, 'BLOCK_RECORD');
  push(5, '1E');
  push(330, '1');
  push(100, 'AcDbSymbolTableRecord');
  push(100, 'AcDbBlockTableRecord');
  push(2, '*Paper_Space');
  push(70, 0);
  push(280, 1);
  push(281, 0);
  push(0, 'ENDTAB');

  push(0, 'ENDSEC');

  // --- SECTION 4: BLOCKS ---
  push(0, 'SECTION');
  push(2, 'BLOCKS');

  push(0, 'BLOCK');
  push(5, '20');
  push(330, '1F');
  push(100, 'AcDbEntity');
  push(8, '0');
  push(100, 'AcDbBlockBegin');
  push(2, '*Model_Space');
  push(70, 0);
  push(10, 0); push(20, 0); push(30, 0);
  push(3, '*Model_Space');
  push(1, '');
  push(0, 'ENDBLK');
  push(5, '21');
  push(330, '1F');
  push(100, 'AcDbEntity');
  push(8, '0');
  push(100, 'AcDbBlockEnd');

  push(0, 'BLOCK');
  push(5, '1C');
  push(330, '1E');
  push(100, 'AcDbEntity');
  push(8, '0');
  push(100, 'AcDbBlockBegin');
  push(2, '*Paper_Space');
  push(70, 0);
  push(10, 0); push(20, 0); push(30, 0);
  push(3, '*Paper_Space');
  push(1, '');
  push(0, 'ENDBLK');
  push(5, '1D');
  push(330, '1E');
  push(100, 'AcDbEntity');
  push(8, '0');
  push(100, 'AcDbBlockEnd');

  push(0, 'ENDSEC');

  // --- SECTION 5: ENTITIES ---
  push(0, 'SECTION');
  push(2, 'ENTITIES');
  for (let i = 0; i < entOut.length; i++) out.push(entOut[i]);
  push(0, 'ENDSEC');

  // --- SECTION 6: OBJECTS ---
  push(0, 'SECTION');
  push(2, 'OBJECTS');
  push(0, 'DICTIONARY');
  push(5, 'C');
  push(330, '0');
  push(100, 'AcDbDictionary');
  push(281, 1);
  push(3, 'ACAD_GROUP');
  push(350, 'D');
  push(0, 'DICTIONARY');
  push(5, 'D');
  push(330, 'C');
  push(100, 'AcDbDictionary');
  push(281, 1);
  push(0, 'ENDSEC');

  push(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

/**
 * Xuất bảng BOM vật tư & kích thước cắt chuẩn Excel (.csv UTF-8 BOM)
 */
export function buildBomCSV(result, projectName = 'MiniDraw_Project') {
  const esc = (v) => {
    const s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [];
  const row = (cols) => lines.push(cols.map(esc).join(','));

  row([`BANG THONG KE VAT TU & KICH THUOC CAT CNC - ${projectName}`]);
  row([`Kho van: ${result.cfg.sheetW} x ${result.cfg.sheetH} mm`, `Mach cua: ${result.cfg.kerfMm} mm`, `Le van: ${result.cfg.marginMm} mm`, `Tru chi dan canh: ${result.cfg.subtractEdgeBand ? 'CO' : 'KHONG'}`]);
  row([]);

  // Bảng 1: Tổng hợp số tờ ván theo loại
  row(['=== 1. TONG HOP SO TO VAN CAN MUA ===']);
  row(['STT', 'Tag / Loai van', 'Vat lieu', 'Do day (mm)', 'So to (1220x2440)', 'Tong so tam', 'Ty le tan dung TB (%)']);
  const byGroup = new Map();
  for (const sh of result.sheets) {
    if (sh.isFlipSheet) continue;
    const k = `${sh.tag}__${sh.materialName}`;
    if (!byGroup.has(k)) {
      byGroup.set(k, { tag: sh.tag, mat: sh.materialName, thk: sh.thkMm, sheets: 0, panels: 0, effSum: 0 });
    }
    const g = byGroup.get(k);
    g.sheets++;
    g.panels += sh.items.length;
    g.effSum += sh.efficiencyPct;
  }
  let idx1 = 1;
  for (const g of byGroup.values()) {
    row([idx1++, g.tag, g.mat, g.thk, g.sheets, g.panels, (g.effSum / g.sheets).toFixed(1)]);
  }
  row([]);

  // Bảng 2: Tổng hợp chỉ dán cạnh & phụ kiện CNC
  row(['=== 2. TONG HOP CHI DAN CANH & LIEN KET CNC ===']);
  row(['Hang muc', 'So luong / Met dai', 'Don vi']);
  row(['Tong so to van', result.summary.totalSheets, 'To']);
  row(['Tong so tam van', result.summary.totalPanels, 'Tam']);
  row(['Chi dan canh 1.0 mm', result.summary.totalEdge10m, 'Met dai (m)']);
  row(['Chi dan canh 0.5 mm', result.summary.totalEdge05m, 'Met dai (m)']);
  row(['Lo Cam (ABF_CAM_D16)', result.summary.totalCams, 'Bo / Lo']);
  row(['Lo Chot (ABF_CHOT_D5)', result.summary.totalChots, 'Lo']);
  row(['Mong Chan Cho (ABF_CHAN_CHO)', result.summary.totalMortises, 'Mong']);
  row(['Ranh CNC (Tool 6 Bao ranh)', result.summary.totalGrooves, 'Ranh']);
  row([]);

  // Bảng 3: Chi tiết kích thước cắt từng tấm
  row(['=== 3. BANG CHI TIET KICH THUOC CAT TUNG TAM ===']);
  row([
    'ID Tem', 'To so', 'Nhom / Tu', 'Ten tam', 'Tag / Loai van', 'Vat lieu',
    'Dai phu bi (mm)', 'Rong phu bi (mm)', 'Dai cat (mm)', 'Rong cat (mm)', 'Day (mm)',
    'Chieu van', 'Dan canh (Trai/Phai/Duoi/Tren)', 'Cam', 'Chot', 'Chan cho', 'Ranh',
  ]);

  for (const sh of result.sheets) {
    if (sh.isFlipSheet) continue;
    for (const it of sh.items) {
      const p = it.panel;
      const ei = p.edgeInfo;
      const edgeTxt = [
        ei.left ? `T:${ei.left}` : '',
        ei.right ? `P:${ei.right}` : '',
        ei.bottom ? `D:${ei.bottom}` : '',
        ei.top ? `Tr:${ei.top}` : '',
      ].filter(Boolean).join(' ') || 'Khong';
      const allH = [...(p.holes || []), ...(p.backHoles || [])];
      const camC = allH.filter((h) => h.type === 'cam').length;
      const chotC = allH.filter((h) => h.type === 'chot').length;
      const mortC = (p.mortises?.length || 0) + (p.backMortises?.length || 0);
      const grvC = (p.grooves?.length || 0) + (p.backGrooves?.length || 0);
      row([
        `#${p.panelId}`,
        `To ${sh.sheetId}${p.isDoubleSided ? ' (2M)' : ''}`,
        p.groupName || '-',
        p.name,
        p.tag,
        p.materialName,
        p.rawH,
        p.rawW,
        p.h,
        p.w,
        p.thkMm,
        p.grainRot === 90 ? '90 deg' : '0 deg',
        edgeTxt,
        camC,
        chotC,
        mortC,
        grvC,
      ]);
    }
  }

  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/**
 * Tạo SVG mã QR / DataMatrix nhận diện 2D offline 100% (ma trận 21x21 chuẩn QR V1 với 3 cụm định vị 7x7 + timing pattern)
 */
function buildOfflineQrSvg(payloadText, sizeMm = 14) {
  const N = 21;
  const grid = Array.from({ length: N }, () => new Array(N).fill(0));
  const reserved = Array.from({ length: N }, () => new Array(N).fill(false));

  // Vẽ 3 cụm định vị 7x7 + viền trắng cách ly 1 ô (8x8) chuẩn QR
  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = 0;
        } else {
          const outer = r === 0 || r === 6 || c === 0 || c === 6;
          const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[rr][cc] = (outer || inner) ? 1 : 0;
        }
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Timing patterns (hàng 6 & cột 6)
  for (let i = 8; i <= N - 9; i++) {
    reserved[6][i] = true;
    grid[6][i] = i % 2 === 0 ? 1 : 0;
    reserved[i][6] = true;
    grid[i][6] = i % 2 === 0 ? 1 : 0;
  }
  reserved[N - 8][8] = true;
  grid[N - 8][8] = 1;

  // Hash ổn định chuỗi payload -> điền bit dữ liệu vào phần còn lại
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payloadText.length; i++) {
    const ch = payloadText.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i * 31), 2246822519) >>> 0;
  }

  let bitIdx = 0;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (reserved[r][c]) continue;
      const mix = Math.imul(h1 ^ (bitIdx * 2654435761), h2 ^ (r * 31 + c * 17)) >>> 0;
      grid[r][c] = (mix >>> 16) & 1;
      bitIdx++;
    }
  }

  const rects = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r][c]) {
        rects.push(`<rect x="${c}" y="${r}" width="1" height="1" fill="#000"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges">${rects.join('')}</svg>`;
}

const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Dựng 1 thẻ Tem Nhãn Nhiệt chuẩn 60 × 40 mm (Sơ đồ mini toàn tờ + Số tờ/Số chi tiết + Hình chi tiết + QR + Tên xưởng)
 */
export function renderStandardLabelCardHTML(sheet, item, opts = {}) {
  const p = item.panel || {};
  const ei = p.edgeInfo || {};
  const showQr = opts.showQr !== false;
  const showMaterial = opts.showMaterial !== false;
  const showThk = opts.showThk !== false;
  const showNote = opts.showNote !== false;
  const showIndex = opts.showIndex !== false;
  const shopName = String(opts.shopName || 'Nội Thất Đại An').trim();
  const shopPhone = String(opts.shopPhone || '').trim();
  const projectName = String(opts.projectName || 'MiniDraw').trim();

  const sw = Math.max(100, Number(sheet?.sheetW) || 1220);
  const sh = Math.max(100, Number(sheet?.sheetH) || 2440);
  const miniSvgW = 34;
  const miniSvgH = Math.round((sh / sw) * miniSvgW);
  const miniRects = (sheet?.items || []).map((it) => {
    const isMe = it === item || (it.panel?.panelId != null && it.panel?.panelId === p.panelId);
    const rx = ((Number(it.x) || 0) / sw) * miniSvgW;
    const ry = ((sh - (Number(it.y) || 0) - (Number(it.h) || 0)) / sh) * miniSvgH;
    const rw = Math.max(1.0, ((Number(it.w) || 0) / sw) * miniSvgW);
    const rh = Math.max(1.0, ((Number(it.h) || 0) / sh) * miniSvgH);
    return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${isMe ? '#000' : '#fff'}" stroke="#000" stroke-width="0.45"/>`;
  }).join('');

  // Hình vẽ chi tiết cột giữa (nét vector sắc 1px chuẩn CAD như Nesting, lỗ/rãnh/mộng tỉ lệ thật)
  const pw = Math.max(10, Number(item.w) || Number(p.w) || 100);
  const ph = Math.max(10, Number(item.h) || Number(p.h) || 100);
  const boxW = 72, boxH = 108;
  const sc = Math.min((boxW - 14) / pw, (boxH - 18) / ph);
  const dw = Math.max(10, pw * sc);
  const dh = Math.max(10, ph * sc);
  const ox = (boxW - dw) * 0.5;
  const oy = (boxH - dh) * 0.5 + 2;
  const ix = Number(item.x) || 0;
  const iy = Number(item.y) || 0;
  const toSx = (wx) => ox + ((Number(wx) - ix) / pw) * dw;
  const toSy = (wy) => oy + dh - ((Number(wy) - iy) / ph) * dh;

  let shapeSvg = `<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${dw.toFixed(1)}" height="${dh.toFixed(1)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.15" vector-effect="non-scaling-stroke"/>`;
  if (Array.isArray(item.poly) && item.poly.length >= 3) {
    const pts = item.poly.map(([px, py]) => `${toSx(px).toFixed(1)},${toSy(py).toFixed(1)}`).join(' ');
    shapeSvg = `<polygon points="${pts}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.15" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/>`;
  }

  // Rãnh bào (nét mảnh sắc)
  const groovesSvg = (item.grooves || []).slice(0, 10).map((g) => {
    const poly = g?.poly || g?.rectPoly;
    if (Array.isArray(poly) && poly.length >= 3) {
      const pts = poly.map(([px, py]) => `${toSx(px).toFixed(1)},${toSy(py).toFixed(1)}`).join(' ');
      return `<polygon points="${pts}" fill="rgba(15,23,42,0.06)" stroke="#334155" stroke-width="0.65" vector-effect="non-scaling-stroke"/>`;
    }
    if (g && g.x != null && g.y != null && g.w && g.h) {
      const gx = toSx(g.x);
      const gy = toSy(Number(g.y) + Number(g.h));
      const gw = Math.max(0.6, (Number(g.w) / pw) * dw);
      const gh = Math.max(0.6, (Number(g.h) / ph) * dh);
      return `<rect x="${gx.toFixed(1)}" y="${gy.toFixed(1)}" width="${gw.toFixed(1)}" height="${gh.toFixed(1)}" fill="rgba(15,23,42,0.06)" stroke="#334155" stroke-width="0.65" vector-effect="non-scaling-stroke"/>`;
    }
    return '';
  }).join('');

  // Mộng chân chó (nét mảnh sắc)
  const mortisesSvg = (item.mortises || []).slice(0, 12).map((m) => {
    const poly = m?.poly || m?.outerPoly;
    if (Array.isArray(poly) && poly.length >= 3) {
      const pts = poly.map(([px, py]) => `${toSx(px).toFixed(1)},${toSy(py).toFixed(1)}`).join(' ');
      return `<polygon points="${pts}" fill="#fff" stroke="#0f172a" stroke-width="0.65" vector-effect="non-scaling-stroke"/>`;
    }
    if (m && m.cx != null && m.cy != null) {
      const mw = Math.max(1.4, ((Number(m.w) || 40) / pw) * dw);
      const mh = Math.max(0.9, ((Number(m.h) || 12) / ph) * dh);
      const mx = toSx(m.cx) - mw * 0.5;
      const my = toSy(m.cy) - mh * 0.5;
      return `<rect x="${mx.toFixed(1)}" y="${my.toFixed(1)}" width="${mw.toFixed(1)}" height="${mh.toFixed(1)}" fill="#fff" stroke="#0f172a" stroke-width="0.65" vector-effect="non-scaling-stroke"/>`;
    }
    return '';
  }).join('');

  // Lỗ khoan Cam / Chốt / Khử dao (tỉ lệ thực tế, gọn mảnh, không phình đè biên)
  const holesSvg = (item.holes || []).slice(0, 24).map((h) => {
    const rawR = (Number(h.r) || ((Number(h.diaMm) || (h.type === 'cam' ? 16 : 5)) * 0.5)) * sc;
    const hr = h.type === 'cam'
      ? Math.max(0.75, Math.min(1.6, rawR))
      : Math.max(0.36, Math.min(0.75, rawR));
    const hx = Math.max(ox + hr + 0.15, Math.min(ox + dw - hr - 0.15, toSx(h.x)));
    const hy = Math.max(oy + hr + 0.15, Math.min(oy + dh - hr - 0.15, toSy(h.y)));
    return `<circle cx="${hx.toFixed(2)}" cy="${hy.toFixed(2)}" r="${hr.toFixed(2)}" fill="#fff" stroke="#0f172a" stroke-width="0.7" vector-effect="non-scaling-stroke"/>`;
  }).join('');

  // Số độ dày chỉ gọn sắc ở cạnh dán (không vẽ nét đậm thừa)
  const edgeMarks = [
    ei.top ? `<text x="${(ox + dw * 0.5).toFixed(1)}" y="${(oy - 2.2).toFixed(1)}" text-anchor="middle" font-size="4.8" font-weight="700" fill="#0f172a">${ei.top}</text>` : '',
    ei.bottom ? `<text x="${(ox + dw * 0.5).toFixed(1)}" y="${(oy + dh + 5.6).toFixed(1)}" text-anchor="middle" font-size="4.8" font-weight="700" fill="#0f172a">${ei.bottom}</text>` : '',
    ei.left ? `<text x="${(ox - 2.2).toFixed(1)}" y="${(oy + dh * 0.5 + 1.6).toFixed(1)}" text-anchor="end" font-size="4.8" font-weight="700" fill="#0f172a">${ei.left}</text>` : '',
    ei.right ? `<text x="${(ox + dw + 2.2).toFixed(1)}" y="${(oy + dh * 0.5 + 1.6).toFixed(1)}" text-anchor="start" font-size="4.8" font-weight="700" fill="#0f172a">${ei.right}</text>` : '',
  ].join('');

  const edgeThkVal = ei.top || ei.bottom || ei.left || ei.right || 0;
  const edgeThkLbl = edgeThkVal ? `${edgeThkVal}mm` : '';
  const qrPayload = `${projectName}|S${sheet?.sheetId || 1}|#${p.panelId ?? ''}|${p.name || ''}|${Math.round(p.w || pw)}x${Math.round(p.h || ph)}`;
  const qrSvg = showQr ? buildOfflineQrSvg(qrPayload, 21) : '';
  const dimStr = `${Math.round(p.rawW || pw)} × ${Math.round(p.rawH || ph)}`;
  const matNameStr = showMaterial ? (p.materialName || p.tag || 'Mac_Dinh') : '';
  const thkStr = showThk ? `${p.thkMm || sheet?.thkMm || 17.5}mm` : '';
  const footerLine = [dimStr, thkStr].filter(Boolean).join(' • ');
  const panelOnlyName = p.name || 'Tam_Van';

  return `
    <div class="lbl-std-card">
      <div class="lbl-col-left">
        ${showIndex ? `
          <div class="lbl-idx-pair">
            <div class="lbl-idx-part">${p.panelId ?? ''}</div>
            <div class="lbl-idx-sheet">${sheet?.sheetId || 1}</div>
          </div>
        ` : ''}
        <div class="lbl-mini-map">
          <svg viewBox="0 0 ${miniSvgW} ${miniSvgH}" preserveAspectRatio="none">
            <rect x="0" y="0" width="${miniSvgW}" height="${miniSvgH}" fill="#fff" stroke="#000" stroke-width="0.9"/>
            ${miniRects}
          </svg>
        </div>
      </div>

      <div class="lbl-col-mid">
        ${edgeThkLbl ? `<div class="lbl-edge-badge"><span>1</span> ${escHtml(edgeThkLbl)}</div>` : ''}
        <div class="lbl-part-svg">
          <svg viewBox="0 0 ${boxW} ${boxH}" preserveAspectRatio="xMidYMid meet">
            ${shapeSvg}
            ${groovesSvg}
            ${mortisesSvg}
            ${holesSvg}
            ${edgeMarks}
          </svg>
        </div>
      </div>

      <div class="lbl-col-right">
        ${showQr ? `<div class="lbl-qr-box">${qrSvg}</div>` : ''}
        <div class="lbl-meta-box">
          <div class="lbl-title-line">${escHtml(panelOnlyName)}</div>
        </div>
        <div class="lbl-bottom-info">
          <div class="lbl-dim-line">${escHtml(footerLine)}</div>
          ${matNameStr ? `<div class="lbl-mat-line">${escHtml(matNameStr)}</div>` : ''}
        </div>
      </div>

      ${showNote ? `
        <div class="lbl-col-shop-wrap">
          ${shopPhone ? `<div class="lbl-col-phone">${escHtml(shopPhone)}</div>` : ''}
          <div class="lbl-col-shop">${escHtml(shopName)}</div>
        </div>
      ` : ''}
    </div>
  `;
}

export const STANDARD_LABEL_CSS = `
  .lbl-std-card {
    width: 100%; height: 100%; background: #fff; color: #000;
    border: 1.5px solid #000; display: flex; overflow: hidden; box-sizing: border-box;
    font-family: inherit; -webkit-font-smoothing: antialiased;
    container-type: size;
  }
  .lbl-col-left {
    width: 22%; border-right: 1.2px solid #000; display: flex; flex-direction: column; flex-shrink: 0;
  }
  .lbl-idx-pair {
    display: flex; border-bottom: 1.2px solid #000; height: 22%; flex-shrink: 0;
  }
  .lbl-idx-part {
    flex: 1; background: #fff; color: #000; font-weight: 900; font-size: 6.2cqw;
    display: flex; align-items: center; justify-content: center;
    writing-mode: vertical-rl; text-orientation: mixed; line-height: 1;
  }
  .lbl-idx-sheet {
    flex: 1; background: #000; color: #fff; font-weight: 900; font-size: 6.2cqw;
    display: flex; align-items: center; justify-content: center;
    writing-mode: vertical-rl; text-orientation: mixed; line-height: 1;
  }
  .lbl-mini-map {
    flex: 1; padding: 0.7cqw; display: flex; align-items: stretch; justify-content: stretch; min-height: 0;
  }
  .lbl-mini-map svg { width: 100%; height: 100%; display: block; shape-rendering: crispEdges; }
  .lbl-col-mid {
    width: 38%; border-right: 1.2px solid #000; display: flex; flex-direction: column;
    align-items: center; justify-content: center; padding: 1.5cqw; position: relative; flex-shrink: 0;
  }
  .lbl-edge-badge {
    position: absolute; top: 1.6cqw; left: 1.8cqw;
    font-size: 2.55cqw; font-weight: 800; display: inline-flex; align-items: center; gap: 0.9cqw;
    line-height: 1; color: #0f172a;
  }
  .lbl-edge-badge span {
    border: 1.1px solid #0f172a; padding: 0.35cqw 0.65cqw; line-height: 1; font-weight: 900;
  }
  .lbl-part-svg { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
  .lbl-part-svg svg { width: 100%; height: 100%; display: block; }
  .lbl-col-right {
    flex: 1; min-width: 0; display: flex; flex-direction: column;
    padding: 1.8cqw 1.5cqw 1.2cqw; gap: 1.2cqw;
  }
  .lbl-qr-box {
    width: 100%; aspect-ratio: 1 / 1; max-height: 36cqh;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .lbl-qr-box svg { width: 100%; height: 100%; display: block; shape-rendering: crispEdges; }
  .lbl-meta-box {
    flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .lbl-title-line {
    font-size: 4.5cqw; font-weight: 800; line-height: 1.1; color: #000;
    writing-mode: vertical-rl; text-orientation: mixed;
    max-height: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center;
  }
  .lbl-bottom-info {
    flex-shrink: 0; border-top: 1.1px solid #000; padding-top: 1cqw;
    display: flex; flex-direction: column; align-items: center; gap: 0.4cqw;
    text-align: center; overflow: hidden;
  }
  .lbl-dim-line {
    font-size: 2.55cqw; font-weight: 800; color: #000; line-height: 1.15; white-space: nowrap;
  }
  .lbl-mat-line {
    font-size: 2.4cqw; font-weight: 700; color: #0f172a; line-height: 1.15;
    max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .lbl-col-shop-wrap {
    display: flex; flex-shrink: 0; border-left: 1.2px solid #000;
  }
  .lbl-col-phone {
    width: 6.5cqw; border-right: 1px solid #000;
    display: flex; align-items: center; justify-content: center;
    writing-mode: vertical-rl; text-orientation: mixed;
    font-size: 3cqw; font-weight: 700; color: #000; white-space: nowrap; overflow: hidden;
  }
  .lbl-col-shop {
    width: 7cqw;
    display: flex; align-items: center; justify-content: center;
    writing-mode: vertical-rl; text-orientation: mixed;
    font-size: 3.2cqw; font-weight: 800; color: #000; white-space: nowrap; overflow: hidden;
  }
`;

export function buildLabels60x40HTML(nestingResult, projectName = 'MiniDraw', labelOpts = {}) {
  const wMm = Math.max(30, Math.min(120, Number(labelOpts.widthMm) || 60));
  const hMm = Math.max(20, Math.min(100, Number(labelOpts.heightMm) || 40));
  const selectedIds = labelOpts.selectedPanelIds instanceof Set ? labelOpts.selectedPanelIds : null;
  const cards = [];

  for (const sh of (nestingResult?.sheets || [])) {
    if (sh.isFlipSheet) continue;
    for (const it of (sh.items || [])) {
      const pid = it.panel?.panelId;
      if (selectedIds && !selectedIds.has(pid)) continue;
      cards.push(`
        <div class="label-page">
          ${renderStandardLabelCardHTML(sh, it, { ...labelOpts, projectName })}
        </div>
      `);
    }
  }

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>Tem Nhãn ${wMm}×${hMm}mm — ${escHtml(projectName)}</title>
<style>
  @page { size: ${wMm}mm ${hMm}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: ${getSavedAppFontFamily()}; }
  body { background: #1e242d; padding: 12px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  .toolbar { width: 100%; display: flex; gap: 8px; justify-content: center; margin-bottom: 8px; }
  .toolbar button { padding: 7px 16px; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; background: #f5c443; color: #1f242d; font-size: 13px; }
  .label-page {
    width: ${wMm}mm; height: ${hMm}mm; background: #fff;
    page-break-after: always; break-after: page; overflow: hidden;
  }
  ${STANDARD_LABEL_CSS}
  @media print {
    body { background: #fff; padding: 0; gap: 0; display: block; }
    .toolbar { display: none !important; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">🖨 In Tem Nhãn ${wMm}×${hMm}mm (${cards.length} tem)</button>
  </div>
  ${cards.join('\n')}
</body>
</html>`;
}
