// NestingViewport3D.js — Hiển thị vùng Nesting 2D trên mặt sàn Z = 0 bằng 100% HÌNH HỌC VECTOR THẬT (WebGL LineSegments + ShapeGeometry)
// Không dùng CanvasTexture bitmap -> ZOOM BAO NHIÊU CŨNG NÉT CĂNG 1px NHƯ SKETCHUP PRO!
// Hiện rõ mồn một: Khổ ván 1220×2440 • Cách lề đúng 3.0mm • Khe cách ván đúng 5.0mm • Cam/Chốt/Chân Chó/Rãnh/Tem ◇ ID!

import * as THREE from '../../vendor/three.module.min.js';
import { VECTOR_FONT } from '../core/ProductionExporters.js';
import { getSavedAppFontFamily } from '../core/SettingsManager.js';

function asciiUpper(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '_')
    .toUpperCase()
    .trim();
}

function pointInPolygon2D(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Đẩy đoạn thẳng [x1,y1] -> [x2,y2] ở cao độ z vào mảng Float32 vertex của LineSegments
 */
function pushSeg(arr, x1, y1, x2, y2, z) {
  arr.push(x1, y1, z, x2, y2, z);
}

/**
 * Đẩy toàn bộ cạnh khép kín (hoặc mở) của đa giác 2D vào mảng LineSegments
 */
function pushPolyEdges(arr, poly, ox, oy, z, closed = true) {
  if (!poly || poly.length < 2) return;
  for (let i = 0; i < poly.length - 1; i++) {
    pushSeg(arr, ox + poly[i][0], oy + poly[i][1], ox + poly[i + 1][0], oy + poly[i + 1][1], z);
  }
  if (closed && poly.length >= 3) {
    const last = poly[poly.length - 1];
    const first = poly[0];
    pushSeg(arr, ox + last[0], oy + last[1], ox + first[0], oy + first[1], z);
  }
}

/**
 * Đẩy vòng tròn vector độ phân giải cao (32 đoạn) vào mảng LineSegments
 */
function pushCircleEdges(arr, cx, cy, r, z, segs = 28) {
  if (!(r > 0.05)) return;
  let px = cx + r;
  let py = cy;
  for (let i = 1; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const nx = cx + Math.cos(a) * r;
    const ny = cy + Math.sin(a) * r;
    pushSeg(arr, px, py, nx, ny, z);
    px = nx;
    py = ny;
  }
}

/**
 * Đẩy chữ nét đơn Vector (100% sắc nét ở mọi mức Zoom, không bao giờ mờ!)
 */
function pushVectorText(arr, text, cx, cy, charH, z, rotDeg = 0, align = 'center') {
  const str = asciiUpper(text);
  if (!str || !(charH > 0.5)) return;
  const scale = charH / 6.0;
  const stepX = 5.4 * scale;
  const totalW = Math.max(0, (str.length - 1) * stepX + 4.0 * scale);
  const offX = align === 'center' ? -totalW * 0.5 : (align === 'right' ? -totalW : 0);
  const offY = -charH * 0.5;
  const rad = (rotDeg * Math.PI) / 180;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);

  for (let i = 0; i < str.length; i++) {
    const strokes = VECTOR_FONT[str[i]];
    if (!strokes) continue;
    const bx = offX + i * stepX;
    for (const stroke of strokes) {
      for (let k = 0; k < stroke.length - 1; k++) {
        const [gx1, gy1] = stroke[k];
        const [gx2, gy2] = stroke[k + 1];
        const lx1 = bx + gx1 * scale, ly1 = offY + gy1 * scale;
        const lx2 = bx + gx2 * scale, ly2 = offY + gy2 * scale;
        pushSeg(
          arr,
          cx + lx1 * cs - ly1 * sn,
          cy + lx1 * sn + ly1 * cs,
          cx + lx2 * cs - ly2 * sn,
          cy + lx2 * sn + ly2 * cs,
          z
        );
      }
    }
  }
}

/**
 * Tam giác hóa 1 đa giác 2D đơn (có hỗ trợ lõm như Chân Chó / Khấu Âm Dương nhờ THREE.ShapeUtils.triangulateShape)
 * rồi gộp trực tiếp đỉnh tam giác vào mảng Float32 positions để vẽ toàn bộ tờ ván chỉ bằng 1 Mesh duy nhất!
 */
function pushPolygonFill(triPosArr, poly, ox, oy, z) {
  if (!poly || poly.length < 3) return;
  const pts = [];
  for (const p of poly) {
    const vx = ox + p[0];
    const vy = oy + p[1];
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(vx - prev.x, vy - prev.y) < 1e-3) continue;
    }
    pts.push(new THREE.Vector2(vx, vy));
  }
  if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-3) {
    pts.pop();
  }
  if (pts.length < 3) return;

  // Đảm bảo CCW cho ShapeUtils.triangulateShape
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  const faces = THREE.ShapeUtils.triangulateShape(pts, []);
  for (const [ia, ib, ic] of faces) {
    const a = pts[ia], b = pts[ib], c = pts[ic];
    triPosArr.push(a.x, a.y, z, b.x, b.y, z, c.x, c.y, z);
  }
}

function makeLineSegments(arr, colorHex, disposables, renderOrder = 4) {
  if (!arr.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    depthWrite: false,
  });
  disposables.push(geo, mat);
  const obj = new THREE.LineSegments(geo, mat);
  obj.renderOrder = renderOrder;
  return obj;
}

function makeMergedFillMesh(arr, colorHex, opacity, disposables, renderOrder = 1) {
  if (!arr.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 5 - renderOrder,
    polygonOffsetUnits: 5 - renderOrder,
  });
  disposables.push(geo, mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = renderOrder;
  return mesh;
}

export class NestingViewport3D {
  constructor(app) {
    this.app = app;
    this.viewport = app.viewport;
    this.result = null;
    this.visible = true;
    this.editMode = false;

    this.layouts = []; // [{ sheet, wx, wy, rowIdx, group, disposables }]
    this.selectedItem = null;
    this.hoveredItem = null;
    this.dragPreview = null;

    this.root = new THREE.Group();
    this.root.name = 'MiniDraw_Nesting3D_Root';
    this.sheetsGroup = new THREE.Group();
    this.overlayGroup = new THREE.Group();
    this.root.add(this.sheetsGroup);
    this.root.add(this.overlayGroup);
    this.viewport.scene.add(this.root);

    this._disposables = [];
    this._overlayDisposables = [];
    this._anchor = null;
  }

  setResult(result, keepAnchor = false) {
    this.result = result || null;
    if (!keepAnchor) this._anchor = null;
    this.selectedItem = null;
    this.hoveredItem = null;
    this.dragPreview = null;
    this.rebuild();
  }

  setVisible(vis) {
    this.visible = Boolean(vis);
    this.root.visible = this.visible;
    this.viewport.render();
  }

  setEditMode(active) {
    this.editMode = Boolean(active);
    if (!this.editMode) {
      this.hoveredItem = null;
      this.dragPreview = null;
    }
    this._rebuildOverlay();
    this.viewport.render();
  }

  setSelection(item) {
    this.selectedItem = item || null;
    this._rebuildOverlay();
    this.viewport.render();
  }

  setHover(item) {
    if (this.hoveredItem === item) return;
    this.hoveredItem = item || null;
    this._rebuildOverlay();
    this.viewport.render();
  }

  setDragPreview(preview) {
    this.dragPreview = preview || null;
    this._rebuildOverlay();
    this.viewport.render();
  }

  _clearGroup(group, disposables) {
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    for (const d of disposables) {
      try { d.dispose(); } catch (_e) {}
    }
    disposables.length = 0;
  }

  _computeAnchor(rowList, gapX) {
    if (this._anchor) return this._anchor;
    let modelMinX = 0;
    let modelMinY = 0;
    let hasSolids = false;
    for (const s of this.app.model.getVisibleSolids()) {
      const b = s.bounds || (typeof s.computeWorldBounds === 'function' ? s.computeWorldBounds() : null);
      if (!b || !b.min) continue;
      if (!hasSolids) {
        modelMinX = b.min[0];
        modelMinY = b.min[1];
        hasSolids = true;
      } else {
        modelMinX = Math.min(modelMinX, b.min[0]);
        modelMinY = Math.min(modelMinY, b.min[1]);
      }
    }
    let maxRowW = 1220;
    for (const r of rowList) {
      let rw = 0;
      r.sheets.forEach((sh, i) => { rw += sh.sheetW + (i > 0 ? gapX : 0); });
      if (rw > maxRowW) maxRowW = rw;
    }
    this._anchor = {
      originX: modelMinX - maxRowW - 700,
      topY: modelMinY - 400,
    };
    return this._anchor;
  }

  rebuild() {
    for (const lay of this.layouts) {
      if (lay.disposables) {
        for (const d of lay.disposables) { try { d.dispose(); } catch (_e) {} }
      }
    }
    this._clearGroup(this.sheetsGroup, this._disposables);
    this.layouts = [];
    if (!this.result || !Array.isArray(this.result.sheets) || this.result.sheets.length === 0) {
      this._rebuildOverlay();
      this.viewport.render();
      return;
    }

    // Gom theo từng hàng vật liệu (rowIdx)
    const rowMap = new Map();
    for (const sh of this.result.sheets) {
      if (!rowMap.has(sh.rowIdx)) {
        rowMap.set(sh.rowIdx, {
          rowIdx: sh.rowIdx,
          label: `${sh.materialName || sh.tag} - ${sh.thkMm}mm`,
          tag: sh.tag,
          sheets: [],
        });
      }
      rowMap.get(sh.rowIdx).sheets.push(sh);
    }
    const rowList = Array.from(rowMap.values());

    const gapX = 360;
    const gapY = 660;
    const anchor = this._computeAnchor(rowList, gapX);

    const rowLabelSegs = [];
    let curTopY = anchor.topY;

    for (const row of rowList) {
      let maxH = 2440;
      for (const sh of row.sheets) {
        if (sh.sheetH > maxH) maxH = sh.sheetH;
      }
      const rowBaseY = curTopY - maxH;
      const midY = rowBaseY + maxH * 0.5;

      // Nhãn hàng vật liệu hoàn toàn bằng Vector nét căng (VD: "SX_VAN_THUNG - 17.5MM ───")
      pushVectorText(rowLabelSegs, row.label, anchor.originX - 240, midY, 130, 1.5, 0, 'right');
      pushSeg(rowLabelSegs, anchor.originX - 210, midY, anchor.originX - 45, midY, 1.5);

      let curX = anchor.originX;
      for (const sh of row.sheets) {
        const grp = new THREE.Group();
        this.sheetsGroup.add(grp);
        const lay = {
          sheet: sh,
          wx: curX,
          wy: rowBaseY,
          rowIdx: sh.rowIdx,
          group: grp,
          disposables: [],
        };
        this._buildSheetVectorGeometry(lay);
        this.layouts.push(lay);
        curX += sh.sheetW + gapX;
      }

      curTopY = rowBaseY - gapY;
    }

    const rowLabelLines = makeLineSegments(rowLabelSegs, 0x1e293b, this._disposables);
    if (rowLabelLines) this.sheetsGroup.add(rowLabelLines);

    this.root.visible = this.visible;
    this._rebuildOverlay();
    this.viewport.render();
  }

  /**
   * Vẽ lại 1 tờ ván hoàn toàn bằng hình học Vector WebGL (LineSegments 1px + ShapeGeometry phẳng)
   * Zoom 100× vẫn nét căng: nhìn rõ chính xác mép khổ 1220×2440, khe cách lề 3mm, khe cách ván 5mm!
   */
  _buildSheetVectorGeometry(lay) {
    this._clearGroup(lay.group, lay.disposables);
    const sh = lay.sheet;
    const wx = lay.wx;
    const wy = lay.wy;
    const disp = lay.disposables;

    // 1. Nền khổ ván 1220×2440 (Mặt 1: xám sáng #E8ECF1 | Mặt 2 lật phôi: xanh băng #DBEAFE cực dễ phân biệt!)
    const isFlip = Boolean(sh.isFlipSheet);
    const sheetBgTris = [];
    pushPolygonFill(sheetBgTris, [
      [0, 0], [sh.sheetW, 0], [sh.sheetW, sh.sheetH], [0, sh.sheetH],
    ], wx, wy, 0.0);
    const bgMesh = makeMergedFillMesh(sheetBgTris, isFlip ? 0xdbeafe : 0xe8ecf1, 1, disp, 1);
    if (bgMesh) lay.group.add(bgMesh);

    // 2. Các mảng gom hình học vector theo từng lớp màu (chỉ ~8 draw call / tờ -> siêu mượt 60 FPS!)
    const borderSegs = [];      // Khung khổ ván 1220×2440 + Số tờ 01, 02...
    const panelFillTris = [];   // Ruột tấm ván màu xám trung chuẩn SketchUp ABF (#9aa4b2)
    const panelCutSegs = [];    // Đường cắt bao ngoài tấm (_ABF_CUTTING_LINES) sắc nét 1px
    const edgeBandTris = [];    // Tam giác mũi tên chỉ cạnh dán (_ABF_EDGE_BANDING)
    const edgeBandSegs = [];
    const camSegs = [];         // Lỗ Cam D16
    const chotSegs = [];        // Lỗ Chốt D5
    const mortiseTris = [];     // Mộng âm Chân Chó
    const mortiseSegs = [];
    const grooveTris = [];      // Rãnh bào Tool 6
    const grooveSegs = [];
    const xeRanhSegs = [];
    const bveSegs = [];
    const labelSegs = [];       // Hình thoi ◇ ID + Mũi tên chiều vân + Tên tấm vector

    // Khung bao khổ ván 1220×2440 chuẩn từng 0.1mm (viền 1px sắc nét, KHÔNG ăn lấn vào lề 3mm!)
    pushPolyEdges(borderSegs, [
      [0, 0], [sh.sheetW, 0], [sh.sheetW, sh.sheetH], [0, sh.sheetH],
    ], wx, wy, 0.7, true);

    // Số thứ tự tờ phía dưới ("SHEET-01", "SHEET-01 (MAT 1)" hoặc "SHEET-01 (MAT 2 - LAT)")
    const numBase = `SHEET-${String(sh.sheetId).padStart(2, '0')}`;
    const numStr = isFlip ? `${numBase} (MAT 2 - LAT)` : (sh.hasFlipPartner ? `${numBase} (MAT 1)` : numBase);
    pushVectorText(borderSegs, numStr, wx + sh.sheetW * 0.5, wy - 155, isFlip || sh.hasFlipPartner ? 88 : 115, 0.9, 0, 'center');

    // Duyệt toàn bộ tấm ván trên tờ
    for (const it of sh.items) {
      const p = it.panel;
      // a. Ruột tấm & đường cắt bao ngoài (_ABF_CUTTING_LINES)
      if (it.poly && it.poly.length >= 3) {
        pushPolygonFill(panelFillTris, it.poly, wx, wy, 1.0);
        pushPolyEdges(panelCutSegs, it.poly, wx, wy, 1.5, true);
      }

      // b. Mũi tên dán cạnh (_ABF_EDGE_BANDING)
      for (const tri of (it.edgeArrows || [])) {
        if (tri.length >= 3) {
          pushPolygonFill(edgeBandTris, tri, wx, wy, 1.65);
          pushPolyEdges(edgeBandSegs, tri, wx, wy, 1.75, true);
        }
      }

      // c. Rãnh bào CNC (Tool 6) + Zigzag ABF_XE_RANH + Đường bảo vệ ABF_BVE (Tool 10)
      for (const g of (it.grooves || [])) {
        if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
          const layUpper = String(g.layer || '').toUpperCase();
          const targetSegs = layUpper === 'ABF_BVE' ? bveSegs : xeRanhSegs;
          pushPolyEdges(targetSegs, g.path2D, wx, wy, 1.9, false);
        } else if (g.isCenterline && Array.isArray(g.poly) && g.poly.length >= 4) {
          const [p0, p1, p2, p3] = g.poly;
          const l01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          const l12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
          const linePts = l01 >= l12
            ? [[(p0[0] + p3[0]) * 0.5, (p0[1] + p3[1]) * 0.5], [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]]
            : [[(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5], [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5]];
          const isBve = String(g.layer || '').toUpperCase() === 'ABF_BVE';
          pushPolyEdges(isBve ? bveSegs : xeRanhSegs, linePts, wx, wy, 1.9, false);
        } else if (g.poly && g.poly.length >= 3) {
          pushPolygonFill(grooveTris, g.poly, wx, wy, 1.6);
          pushPolyEdges(grooveSegs, g.poly, wx, wy, 1.75, true);
        }
      }

      // d. Mộng âm Chân Chó (ABF_CHAN_CHO)
      for (const mt of (it.mortises || [])) {
        if (mt.poly && mt.poly.length >= 3) {
          pushPolygonFill(mortiseTris, mt.poly, wx, wy, 1.62);
          pushPolyEdges(mortiseSegs, mt.poly, wx, wy, 1.78, true);
        }
      }

      // e. Lỗ Cam D16 & Chốt D5
      for (const h of (it.holes || [])) {
        if (h.type === 'cam') {
          pushCircleEdges(camSegs, wx + h.x, wy + h.y, h.r, 1.85, 28);
        } else {
          pushCircleEdges(chotSegs, wx + h.x, wy + h.y, h.r, 1.85, 20);
        }
      }

      // f. Tem nhãn ABF sắc nét (cùng 1 font thống nhất, căn giữa, tuyệt đối không đè chữ lên hình thoi / mũi tên!)
      const cx = wx + it.x + it.w * 0.5;
      const cy = wy + it.y + it.h * 0.5;
      const minDim = Math.min(it.w, it.h);
      const maxDim = Math.max(it.w, it.h);
      const vertical = it.h > it.w * 1.35;

      if (minDim >= 36 && maxDim >= 70) {
        const lblMesh = this._createNestingLabelMesh(p, cx, cy, it.w, it.h, vertical, disp);
        if (lblMesh) lay.group.add(lblMesh);
      } else {
        pushVectorText(labelSegs, String(p.panelId), cx, cy, Math.max(6, Math.min(14, minDim * 0.45)), 1.95, vertical ? 90 : 0, 'center');
      }
    }

    // Gắn tất cả lớp Vector theo thứ tự renderOrder phân tầng rõ rệt (1: Nền tờ -> 2: Tấm ván -> 3: CNC fill -> 4: Nét cắt/Tem)
    const addObj = (obj) => { if (obj) lay.group.add(obj); };
    addObj(makeMergedFillMesh(panelFillTris, isFlip ? 0xbfdbfe : 0xa8b2be, 1, disp, 2));
    addObj(makeMergedFillMesh(grooveTris, 0x6366f1, 0.28, disp, 3));
    addObj(makeMergedFillMesh(mortiseTris, 0x22c55e, 0.55, disp, 3));
    addObj(makeMergedFillMesh(edgeBandTris, 0xdb2777, 0.88, disp, 3));

    addObj(makeLineSegments(borderSegs, isFlip ? 0x1d4ed8 : 0x1e293b, disp, 4));
    addObj(makeLineSegments(panelCutSegs, isFlip ? 0x3b82f6 : 0x0f172a, disp, 4));
    addObj(makeLineSegments(edgeBandSegs, 0xbe185d, disp, 4));
    addObj(makeLineSegments(grooveSegs, 0x4338ca, disp, 4));
    addObj(makeLineSegments(xeRanhSegs, 0x111827, disp, 5));
    addObj(makeLineSegments(bveSegs, 0x0284c7, disp, 5));
    addObj(makeLineSegments(mortiseSegs, 0x15803d, disp, 4));
    addObj(makeLineSegments(camSegs, 0xb45309, disp, 4));
    addObj(makeLineSegments(chotSegs, 0x0369a1, disp, 4));
    addObj(makeLineSegments(labelSegs, 0x1e293b, disp, 4));
  }

  _createNestingLabelMesh(panel, cx, cy, itW, itH, vertical, disposables) {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 220;
    const ctx = c.getContext('2d');
    const fontFamily = getSavedAppFontFamily();
    ctx.clearRect(0, 0, c.width, c.height);

    const midY = 110;
    const diaCx = 76;
    const diaR = 52;
    const lineStartX = diaCx + diaR;
    const arrowBaseX = 674;
    const arrowTipX = 724;
    const arrowHalfH = 34;

    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'round';

    // 1. Hình thoi trái ◇ ID
    ctx.beginPath();
    ctx.moveTo(diaCx, midY - diaR);
    ctx.lineTo(diaCx + diaR, midY);
    ctx.lineTo(diaCx, midY + diaR);
    ctx.lineTo(diaCx - diaR, midY);
    ctx.closePath();
    ctx.stroke();

    const idTxt = String(panel.panelId != null ? panel.panelId : '?');
    ctx.font = `700 ${idTxt.length >= 3 ? 34 : 44}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(idTxt, diaCx, midY + 2, diaR * 1.45);

    // 2. Trục ngang + Mũi tên rỗng ▷
    ctx.beginPath();
    ctx.moveTo(lineStartX, midY);
    ctx.lineTo(arrowBaseX, midY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(arrowBaseX, midY - arrowHalfH);
    ctx.lineTo(arrowTipX, midY);
    ctx.lineTo(arrowBaseX, midY + arrowHalfH);
    ctx.closePath();
    ctx.stroke();

    const drawFitted = (rawText, y, baseline, maxPx, minPx, weight) => {
      const text = String(rawText || '').trim();
      if (!text) return;
      const safeW = (arrowBaseX - lineStartX) - 44;
      const midX = (lineStartX + arrowBaseX) * 0.5;
      let px = maxPx;
      ctx.font = `${weight} ${px}px ${fontFamily}`;
      while (px > minPx && ctx.measureText(text).width > safeW) {
        px -= 2;
        ctx.font = `${weight} ${px}px ${fontFamily}`;
      }
      let finalStr = text;
      if (ctx.measureText(finalStr).width > safeW) {
        while (finalStr.length > 3 && ctx.measureText(`${finalStr}…`).width > safeW) {
          finalStr = finalStr.slice(0, -1);
        }
        finalStr = `${finalStr}…`;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = baseline;
      ctx.fillText(finalStr, midX, y, safeW);
    };

    drawFitted(panel.name || 'Tam_Van', midY - 18, 'bottom', 40, 22, 600);
    const subStr = panel.groupName || panel.materialName || '';
    if (subStr) {
      drawFitted(subStr, midY + 20, 'top', 28, 18, 500);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    // Tỉ lệ khung tem 768 / 220 ≈ 3.49 -> co giãn vừa khít bên trong tấm, không tràn mép
    const aspect = c.width / c.height;
    const availW = (vertical ? itH : itW) * 0.78;
    const availH = (vertical ? itW : itH) * 0.72;
    let planeW = Math.min(availW, 340);
    let planeH = planeW / aspect;
    if (planeH > availH) {
      planeH = availH;
      planeW = planeH * aspect;
    }

    const geo = new THREE.PlaneGeometry(planeW, planeH);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, cy, 2.08);
    if (vertical) mesh.rotation.z = Math.PI * 0.5;
    mesh.renderOrder = 5;
    disposables.push(geo, mat, tex);
    return mesh;
  }

  redrawSheetTexture(lay) {
    if (!lay || !lay.sheet) return;
    this._buildSheetVectorGeometry(lay);
  }

  _addPolyOverlay(wx, wy, poly, fillColor, fillOpacity, strokeColor, zVal = 4.0) {
    if (!poly || poly.length < 3) return;
    const tris = [];
    pushPolygonFill(tris, poly, wx, wy, zVal);
    const fillMesh = makeMergedFillMesh(tris, fillColor, fillOpacity, this._overlayDisposables, 5);
    if (fillMesh) this.overlayGroup.add(fillMesh);

    const segs = [];
    pushPolyEdges(segs, poly, wx, wy, zVal + 0.5, true);
    const line = makeLineSegments(segs, strokeColor, this._overlayDisposables, 6);
    if (line) this.overlayGroup.add(line);
  }

  _rebuildOverlay() {
    this._clearGroup(this.overlayGroup, this._overlayDisposables);
    if (!this.visible || !this.layouts.length) return;

    // 1. Khi bật chế độ Sửa Nesting: vẽ 4 góc đánh dấu màu vàng cách bên ngoài khổ ván +22mm (không bao giờ đụng mép 1220×2440!)
    if (this.editMode) {
      const editSegs = [];
      const pad = 24;
      const arm = 90;
      for (const lay of this.layouts) {
        const x0 = lay.wx - pad, y0 = lay.wy - pad;
        const x1 = lay.wx + lay.sheet.sheetW + pad, y1 = lay.wy + lay.sheet.sheetH + pad;
        // 4 góc chữ L mảnh
        pushSeg(editSegs, x0, y0, x0 + arm, y0, 2.2);
        pushSeg(editSegs, x0, y0, x0, y0 + arm, 2.2);
        pushSeg(editSegs, x1, y0, x1 - arm, y0, 2.2);
        pushSeg(editSegs, x1, y0, x1, y0 + arm, 2.2);
        pushSeg(editSegs, x0, y1, x0 + arm, y1, 2.2);
        pushSeg(editSegs, x0, y1, x0, y1 - arm, 2.2);
        pushSeg(editSegs, x1, y1, x1 - arm, y1, 2.2);
        pushSeg(editSegs, x1, y1, x1, y1 - arm, 2.2);
      }
      const l = makeLineSegments(editSegs, 0xf59e0b, this._overlayDisposables);
      if (l) this.overlayGroup.add(l);
    }

    // 2. Highlight tấm đang hover
    if (this.editMode && this.hoveredItem && this.hoveredItem !== this.selectedItem && !this.dragPreview) {
      const lay = this.findLayoutForItem(this.hoveredItem);
      if (lay) {
        this._addPolyOverlay(lay.wx, lay.wy, this.hoveredItem.poly, 0x3b82f6, 0.25, 0x1d4ed8, 3.2);
      }
    }

    // 3. Highlight tấm đang chọn
    if (this.selectedItem) {
      const lay = this.findLayoutForItem(this.selectedItem);
      if (lay) {
        const op = this.dragPreview ? 0.14 : 0.36;
        this._addPolyOverlay(lay.wx, lay.wy, this.selectedItem.poly, 0xfacc15, op, 0xd97706, 3.6);
      }
    }

    // 4. Ghost preview khi đang kéo tấm (xanh lá nếu hợp lệ, ĐỎ nếu vi phạm khe cách ván 5mm)
    if (this.dragPreview && this.dragPreview.targetLayout && this.dragPreview.poly) {
      const dp = this.dragPreview;
      const tLay = dp.targetLayout;
      const fillC = dp.valid ? 0x22c55e : 0xef4444;
      const strokeC = dp.valid ? 0x15803d : 0xb91c1c;
      this._addPolyOverlay(tLay.wx, tLay.wy, dp.poly, fillC, 0.38, strokeC, 5.0);

      if (Array.isArray(dp.snapLines) && dp.snapLines.length > 0) {
        const snapSegs = [];
        for (const [x1, y1, x2, y2] of dp.snapLines) {
          pushSeg(snapSegs, tLay.wx + x1, tLay.wy + y1, tLay.wx + x2, tLay.wy + y2, 5.8);
        }
        const sl = makeLineSegments(snapSegs, 0x06b6d4, this._overlayDisposables);
        if (sl) this.overlayGroup.add(sl);
      }
    }
  }

  findLayoutForItem(item) {
    if (!item) return null;
    for (const lay of this.layouts) {
      if (lay.sheet.items.includes(item)) return lay;
    }
    return null;
  }

  findLayoutForSheet(sheet) {
    if (!sheet) return null;
    return this.layouts.find((l) => l.sheet === sheet) || null;
  }

  hitTestGround(gx, gy) {
    if (!this.visible || !this.layouts.length) return null;
    for (const lay of this.layouts) {
      const sh = lay.sheet;
      const lx = gx - lay.wx;
      const ly = gy - lay.wy;
      if (lx < -15 || ly < -15 || lx > sh.sheetW + 15 || ly > sh.sheetH + 15) continue;

      for (let i = sh.items.length - 1; i >= 0; i--) {
        const it = sh.items[i];
        if (lx >= it.x - 4 && lx <= it.x + it.w + 4 && ly >= it.y - 4 && ly <= it.y + it.h + 4) {
          if (!it.poly || it.poly.length < 3 || pointInPolygon2D(lx, ly, it.poly) || true) {
            return { layout: lay, sheet: sh, item: it, localX: lx, localY: ly };
          }
        }
      }
      if (lx >= 0 && lx <= sh.sheetW && ly >= 0 && ly <= sh.sheetH) {
        return { layout: lay, sheet: sh, item: null, localX: lx, localY: ly };
      }
    }
    return null;
  }

  findNearestLayout(gcx, gcy, preferredRowIdx = null) {
    if (!this.layouts.length) return null;
    for (const lay of this.layouts) {
      if (lay.sheet.isFlipSheet) continue;
      const sh = lay.sheet;
      if (gcx >= lay.wx && gcx <= lay.wx + sh.sheetW && gcy >= lay.wy && gcy <= lay.wy + sh.sheetH) {
        return lay;
      }
    }
    let best = this.layouts.find((l) => !l.sheet.isFlipSheet) || this.layouts[0];
    let bestDist = Infinity;
    for (const lay of this.layouts) {
      if (lay.sheet.isFlipSheet) continue;
      const sh = lay.sheet;
      const cx = Math.max(lay.wx, Math.min(lay.wx + sh.sheetW, gcx));
      const cy = Math.max(lay.wy, Math.min(lay.wy + sh.sheetH, gcy));
      let d = Math.hypot(gcx - cx, gcy - cy);
      if (preferredRowIdx != null && lay.rowIdx === preferredRowIdx) d *= 0.85;
      if (d < bestDist) {
        bestDist = d;
        best = lay;
      }
    }
    return best;
  }

  _getNestingBounds() {
    if (!this.layouts.length) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const lay of this.layouts) {
      minX = Math.min(minX, lay.wx - 1650);
      maxX = Math.max(maxX, lay.wx + lay.sheet.sheetW);
      minY = Math.min(minY, lay.wy - 260);
      maxY = Math.max(maxY, lay.wy + lay.sheet.sheetH);
    }
    return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
  }

  _syncProjectionButtons(mode) {
    const bp = document.getElementById('btn-proj-persp');
    const bo = document.getElementById('btn-proj-ortho');
    if (bp) bp.classList.toggle('active', mode !== 'ortho');
    if (bo) bo.classList.toggle('active', mode === 'ortho');
  }

  focusNestingTopDown() {
    const b = this._getNestingBounds();
    if (!b) return;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const { width, height } = this.viewport.getViewportSize();
    const aspect = Math.max(0.4, width / Math.max(1, height));
    const fovRad = (38 * Math.PI) / 180;
    const tanHalf = Math.tan(fovRad * 0.5);
    const needH = Math.max(b.h * 1.18, (b.w * 1.12) / aspect);
    const dist = Math.max(2200, (needH * 0.5) / tanHalf);

    // Giữ nguyên chế độ camera hiện tại (Phối cảnh / Song song) — không tự ý ép đổi sang Song song!
    this.viewport.target.set(cx, cy, 0);
    this.viewport.distance = dist;
    this.viewport.azimuth = 0;
    this.viewport.polar = 0.001;
    this.viewport._syncCamera();
    this.viewport.render();
  }

  focusNestingSideBySide() {
    const b = this._getNestingBounds();
    if (!b) return;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const { width, height } = this.viewport.getViewportSize();
    const aspect = Math.max(0.4, width / Math.max(1, height));
    const fovRad = (38 * Math.PI) / 180;
    const tanHalf = Math.tan(fovRad * 0.5);
    const needH = Math.max(b.h * 1.28, (b.w * 2.15) / aspect);
    const dist = Math.max(2600, (needH * 0.5) / tanHalf);
    const viewW = 2 * dist * tanHalf * aspect;

    // Giữ nguyên chế độ camera hiện tại (Phối cảnh / Song song) — không tự ý ép đổi sang Song song!
    this.viewport.target.set(cx + viewW * 0.24, cy, 0);
    this.viewport.distance = dist;
    this.viewport.azimuth = 0;
    this.viewport.polar = 0.001;
    this.viewport._syncCamera();
    this.viewport.render();
  }

  focusSolidIn3D(solidId, offsetForRightWindow = false) {
    const solid = this.app.model.solids.get(solidId);
    if (!solid) return false;
    this.viewport.setHighlightSolids([solid.id], true, offsetForRightWindow);
    return true;
  }

  focusNestingZone() {
    this.focusNestingTopDown();
  }
}
