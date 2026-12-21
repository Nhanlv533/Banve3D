// NestingEditTool.js — Công cụ Sửa Nesting trực tiếp ngay trong khung vẽ 3D (chỉ mở khóa khi kích hoạt!)
// Tính năng:
//  1. Click tấm trong vùng Nesting -> Tự động chọn tấm tương ứng trên tủ 3D (đồng bộ 2 chiều)
//  2. Kéo xếp tự do trong cùng tờ HOẶC kéo chuyển từ tờ này sang tờ khác
//  3. Tự động khóa cứng ranh giới khổ ván (không cho ra ngoài lề 3mm) & giữ khoảng cách "Ván cách ván = kerf (5mm)"
//  4. Phím Tab: Xoay tấm đang chọn 90° theo chiều kim đồng hồ (CW: 0° -> 90° -> 180° -> 270°)

import { BaseTool } from './BaseTool.js';
import {
  placePanelGeometry,
  recalcNestingStats,
  addBlankSheetToGroup,
  removeEmptySheets,
} from '../core/NestingEngine.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Bộ giải vị trí hợp lệ trên tờ ván:
 * - Bắt buộc nằm trong [margin .. sheetW - margin] × [margin .. sheetH - margin]
 * - Bắt buộc cách mọi tấm khác tối thiểu kerf (mặc định 5mm)
 * - Tự hút từ tính (magnetic snap) vào đúng khe 5mm và mép lề 3mm khi kéo gần
 */
function solveConstrainedPlacement(sheet, ignoreItem, w, h, rawX, rawY, margin, kerf, maxSlideDist = 200) {
  const minX = margin;
  const maxX = sheet.sheetW - margin - w;
  const minY = margin;
  const maxY = sheet.sheetH - margin - h;

  if (maxX < minX - 0.05 || maxY < minY - 0.05) {
    return {
      valid: false,
      x: minX,
      y: minY,
      snapLines: [],
      msg: `Tấm (${Math.round(w)}×${Math.round(h)}) lớn hơn khổ ván ${sheet.sheetW}×${sheet.sheetH}!`,
    };
  }

  const others = sheet.items.filter((it) => it !== ignoreItem);
  const eps = 0.05;

  const isClear = (cx, cy) => {
    if (cx < minX - eps || cx > maxX + eps || cy < minY - eps || cy > maxY + eps) return false;
    for (const o of others) {
      const sepX = (cx + w + kerf <= o.x + eps) || (o.x + o.w + kerf <= cx + eps);
      const sepY = (cy + h + kerf <= o.y + eps) || (o.y + o.h + kerf <= cy + eps);
      if (!sepX && !sepY) return false;
    }
    return true;
  };

  let x = clamp(rawX, minX, maxX);
  let y = clamp(rawY, minY, maxY);

  // 1. Hút từ tính (Magnetic Snap trong bán kính 22mm vào lề ván và đúng khoảng cách kerf 5mm của tấm lân cận)
  const snapR = 22;
  const snapLines = [];

  const xTargets = [
    { val: minX, line: [minX, 0, minX, sheet.sheetH] },
    { val: maxX, line: [sheet.sheetW - margin, 0, sheet.sheetW - margin, sheet.sheetH] },
  ];
  const yTargets = [
    { val: minY, line: [0, minY, sheet.sheetW, minY] },
    { val: maxY, line: [0, sheet.sheetH - margin, sheet.sheetW, sheet.sheetH - margin] },
  ];

  for (const o of others) {
    xTargets.push(
      { val: o.x - kerf - w, line: [o.x - kerf, Math.min(y, o.y), o.x - kerf, Math.max(y + h, o.y + o.h)] },
      { val: o.x + o.w + kerf, line: [o.x + o.w + kerf, Math.min(y, o.y), o.x + o.w + kerf, Math.max(y + h, o.y + o.h)] },
      { val: o.x, line: [o.x, Math.min(y, o.y), o.x, Math.max(y + h, o.y + o.h)] },
      { val: o.x + o.w - w, line: [o.x + o.w, Math.min(y, o.y), o.x + o.w, Math.max(y + h, o.y + o.h)] },
    );
    yTargets.push(
      { val: o.y - kerf - h, line: [Math.min(x, o.x), o.y - kerf, Math.max(x + w, o.x + o.w), o.y - kerf] },
      { val: o.y + o.h + kerf, line: [Math.min(x, o.x), o.y + o.h + kerf, Math.max(x + w, o.x + o.w), o.y + o.h + kerf] },
      { val: o.y, line: [Math.min(x, o.x), o.y, Math.max(x + w, o.x + o.w), o.y] },
      { val: o.y + o.h - h, line: [Math.min(x, o.x), o.y + o.h, Math.max(x + w, o.x + o.w), o.y + o.h] },
    );
  }

  let bestDx = snapR;
  let snapLineX = null;
  for (const t of xTargets) {
    if (t.val < minX - eps || t.val > maxX + eps) continue;
    const d = Math.abs(t.val - x);
    if (d < bestDx) {
      bestDx = d;
      x = clamp(t.val, minX, maxX);
      snapLineX = t.line;
    }
  }
  let bestDy = snapR;
  let snapLineY = null;
  for (const t of yTargets) {
    if (t.val < minY - eps || t.val > maxY + eps) continue;
    const d = Math.abs(t.val - y);
    if (d < bestDy) {
      bestDy = d;
      y = clamp(t.val, minY, maxY);
      snapLineY = t.line;
    }
  }

  if (isClear(x, y)) {
    if (snapLineX) snapLines.push(snapLineX);
    if (snapLineY) snapLines.push(snapLineY);
    return { valid: true, x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), snapLines, msg: '' };
  }

  // 2. Nếu đang đè vào vùng cấm kerf 5mm của tấm lân cận -> tự trượt ra vị trí hợp lệ gần nhất ôm đúng khe 5mm
  const candXs = new Set([x, minX, maxX]);
  const candYs = new Set([y, minY, maxY]);
  for (const o of others) {
    candXs.add(clamp(o.x - kerf - w, minX, maxX));
    candXs.add(clamp(o.x + o.w + kerf, minX, maxX));
    candYs.add(clamp(o.y - kerf - h, minY, maxY));
    candYs.add(clamp(o.y + o.h + kerf, minY, maxY));
  }

  let bestPos = null;
  let bestDist = Infinity;

  const tryCand = (cx, cy) => {
    if (!isClear(cx, cy)) return;
    const dist = Math.hypot(cx - rawX, cy - rawY);
    if (dist <= maxSlideDist && dist < bestDist) {
      bestDist = dist;
      bestPos = [cx, cy];
    }
  };

  for (const cx of candXs) tryCand(cx, y);
  for (const cy of candYs) tryCand(x, cy);
  for (const cx of candXs) {
    for (const cy of candYs) {
      tryCand(cx, cy);
    }
  }

  if (bestPos) {
    return {
      valid: true,
      x: Number(bestPos[0].toFixed(2)),
      y: Number(bestPos[1].toFixed(2)),
      snapLines: [],
      msg: '',
    };
  }

  return {
    valid: false,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    snapLines: [],
    msg: `Không đủ khe cách ván ${kerf}mm tại vị trí này!`,
  };
}

export class NestingEditTool extends BaseTool {
  constructor(app) {
    super(app);
    this.id = 'nesting_edit';
    this.name = 'Sửa Nesting';
    this.cursor = 'grab';

    this.selectedItem = null;
    this.selectedSheet = null;
    this.dragState = null; // { item, sourceLayout, grabOffX, grabOffY, rotDeg, lastSolved, targetLayout, moved }
    this.pointerScreen = null;
    this._prevProjection = null;

    this.barEl = document.getElementById('sx-nest-edit-bar');
    this.infoEl = document.getElementById('sx-neb-info');
    this._bindToolbar();
  }

  _bindToolbar() {
    if (!this.barEl) return;
    this.barEl.querySelectorAll('[data-neb-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.nebAct;
        if (act === 'top-down') this.app.nesting3d?.focusNestingTopDown();
        else if (act === 'rotate-cw') this.rotateSelectedCW();
        else if (act === 'focus-3d') this.focusSelected3DPanel();
        else if (act === 'add-sheet') this.addBlankSheet();
        else if (act === 'clean-sheets') this.cleanEmptySheets();
        else if (act === 'toggle-vis') this.toggleNestingVisibility();
        else if (act === 'export-nc') this.exportEditedNC();
        else if (act === 'export-dxf') this.exportEditedDXF();
        else if (act === 'exit') this.app.tools.activate('select');
      });
    });
  }

  activate() {
    const n3d = this.app.nesting3d;
    if (!n3d) return;

    // Lưu chế độ chiếu cũ và thu nhỏ bảng KSU nếu đang mở để thao tác toàn màn hình phẳng
    this._prevProjection = this.app.viewport.projection;
    if (this.app.nestingUi && this.app.nestingUi.isOpen()) {
      this.app.nestingUi.minimize();
    }

    // Nếu chưa chạy Nesting lần nào thì tự chạy ngay để hiển thị vùng Nesting trên mặt sàn 3D
    if (!n3d.result || !n3d.result.sheets || n3d.result.sheets.length === 0) {
      if (this.app.nestingUi) {
        this.app.nestingUi.runHeadlessAndSync3D();
      }
    }
    if (!n3d.visible) n3d.setVisible(true);
    n3d.setEditMode(true);
    // Tự chuyển camera sang góc nhìn PHẲNG TOP-DOWN bao quát toàn bộ vùng Nesting
    n3d.focusNestingTopDown();

    if (this.barEl) this.barEl.style.display = 'flex';
    const tbBtn = document.querySelector('[data-sx-tool="nesting-edit"]');
    if (tbBtn) tbBtn.classList.add('active');

    this._updateInfoBar();
    this.app.vcb.setLabel('Sửa Nesting');
    this.app.vcb.setLiveValue('Tab: Xoay 90° CW');
    this.app.setStatus('🔓 Đã mở khóa vùng Nesting (góc nhìn Top-Down phẳng) — Click chọn đồng bộ 3D, kéo xếp tự do/đổi tờ (cách 5mm), Tab xoay 90° CW.');
  }

  deactivate() {
    this.dragState = null;
    this.pointerScreen = null;
    if (this.app.nesting3d) {
      this.app.nesting3d.setDragPreview(null);
      this.app.nesting3d.setHover(null);
      this.app.nesting3d.setEditMode(false);
    }
    if (this._prevProjection && this._prevProjection !== this.app.viewport.projection) {
      this.app.viewport.setProjection(this._prevProjection);
      this.app.nesting3d?._syncProjectionButtons(this._prevProjection);
    }
    this._prevProjection = null;
    if (this.barEl) this.barEl.style.display = 'none';
    const tbBtn = document.querySelector('[data-sx-tool="nesting-edit"]');
    if (tbBtn) tbBtn.classList.remove('active');
    this.app.viewport.render();
  }

  onCancel() {
    if (this.dragState) {
      this.dragState = null;
      this.app.nesting3d?.setDragPreview(null);
      this.app.setStatus('Đã hủy kéo tấm — giữ nguyên vị trí cũ.');
      return;
    }
    this.app.tools.activate('select');
    this.app.setStatus('🔒 Đã khóa lại vùng Nesting 3D.');
  }

  _getCfg() {
    const cfg = this.app.nesting3d?.result?.cfg || this.app.nestingUi?.cfg || {};
    return {
      kerfMm: cfg.kerfMm != null ? Number(cfg.kerfMm) : 5,
      marginMm: cfg.marginMm != null ? Number(cfg.marginMm) : 3,
    };
  }

  _selectItem(item, sheet) {
    this.selectedItem = item || null;
    this.selectedSheet = sheet || null;
    this.app.nesting3d?.setSelection(this.selectedItem);

    // Đồng bộ chọn ngay tấm tương ứng trên bản vẽ 3D!
    if (item && item.panel && item.panel.solidId != null) {
      if (this.app.model.solids.has(item.panel.solidId)) {
        this.app.model.setSelection([item.panel.solidId]);
      }
    }
    this._updateInfoBar();
  }

  _updateInfoBar() {
    if (!this.infoEl) return;
    const { kerfMm, marginMm } = this._getCfg();
    if (!this.selectedItem) {
      this.infoEl.textContent = `Cách ván: ${kerfMm}mm • Lề: ${marginMm}mm • Click chọn tấm, kéo đổi tờ, Tab xoay 90° CW`;
      return;
    }
    const p = this.selectedItem.panel;
    const shNum = this.selectedSheet ? String(this.selectedSheet.sheetId).padStart(2, '0') : '--';
    const rot = this.selectedItem.rotDeg || (this.selectedItem.rotated ? 90 : 0);
    this.infoEl.innerHTML =
      `<b>#${p.panelId} ${p.name}</b> (${Math.round(this.selectedItem.w)}×${Math.round(this.selectedItem.h)} mm) • Tờ <b>${shNum}</b> • Góc <b>${rot}°</b> • Khe ${kerfMm}mm`;
  }

  _syncNesting2DModal() {
    const ui = this.app.nestingUi;
    if (ui && ui.result) {
      ui._buildMultiSheetLayout();
      ui._updateHeaderAndFooter();
      ui._renderDrawerList();
      if (ui.isOpen()) ui.drawAllSheets();
    }
  }

  onMouseDown(ptr) {
    this.pointerScreen = { x: ptr.x, y: ptr.y };
    const n3d = this.app.nesting3d;
    if (!n3d || !n3d.visible) return;

    const gPt = this.app.viewport.raycastPlane(ptr.x, ptr.y, [0, 0, 1], [0, 0, 0]);
    if (!gPt) return;

    const hit = n3d.hitTestGround(gPt[0], gPt[1]);
    if (!hit) {
      this._selectItem(null, null);
      return;
    }

    if (hit.item) {
      if (hit.sheet && hit.sheet.isFlipSheet) {
        this._selectItem(hit.item, hit.sheet);
        this.app.setStatus('ℹ Tờ Mặt 2 (Lật phôi) tự động lật gương đồng bộ theo Mặt 1 — hãy kéo/xoay tấm trên tờ Mặt 1!');
        return;
      }
      this._selectItem(hit.item, hit.sheet);
      const rotDeg = hit.item.rotDeg != null ? hit.item.rotDeg : (hit.item.rotated ? 90 : 0);
      this.dragState = {
        item: hit.item,
        sourceLayout: hit.layout,
        targetLayout: hit.layout,
        grabOffX: hit.localX - hit.item.x,
        grabOffY: hit.localY - hit.item.y,
        rotDeg,
        moved: false,
        lastSolved: null,
      };
      this.app.viewport.renderer.domElement.style.cursor = 'grabbing';
    } else {
      // Click vào khoảng trống của tờ ván -> chọn tờ đó (tiện bấm "+ Tờ trống")
      this._selectItem(null, hit.sheet);
      this.app.setStatus(`Đã chọn Tờ ${String(hit.sheet.sheetId).padStart(2, '0')} (${hit.sheet.materialName} - ${hit.sheet.thkMm}mm • Tận dụng ${hit.sheet.efficiencyPct}%).`);
    }
  }

  onMouseMove(ptr) {
    this.pointerScreen = { x: ptr.x, y: ptr.y };
    const n3d = this.app.nesting3d;
    if (!n3d || !n3d.visible) return;

    const gPt = this.app.viewport.raycastPlane(ptr.x, ptr.y, [0, 0, 1], [0, 0, 0]);
    if (!gPt) return;

    if (!this.dragState) {
      const hit = n3d.hitTestGround(gPt[0], gPt[1]);
      n3d.setHover(hit?.item || null);
      this.app.viewport.renderer.domElement.style.cursor = hit?.item ? 'grab' : 'default';
      return;
    }

    this.dragState.moved = true;
    this._updateDragPreview(gPt[0], gPt[1]);
  }

  _updateDragPreview(gx, gy) {
    const ds = this.dragState;
    const n3d = this.app.nesting3d;
    if (!ds || !n3d) return;

    const { kerfMm, marginMm } = this._getCfg();
    const swapped = (ds.rotDeg === 90 || ds.rotDeg === 270);
    const w = swapped ? ds.item.panel.h : ds.item.panel.w;
    const h = swapped ? ds.item.panel.w : ds.item.panel.h;

    // Tâm tấm theo vị trí con trỏ để xác định đang kéo sang tờ nào
    const rawWorldX = gx - ds.grabOffX;
    const rawWorldY = gy - ds.grabOffY;
    const gcx = rawWorldX + w * 0.5;
    const gcy = rawWorldY + h * 0.5;

    const targetLay = n3d.findNearestLayout(gcx, gcy, ds.sourceLayout.rowIdx);
    if (!targetLay || targetLay.sheet.isFlipSheet) return;

    const rawLocalX = rawWorldX - targetLay.wx;
    const rawLocalY = rawWorldY - targetLay.wy;

    const solved = solveConstrainedPlacement(
      targetLay.sheet,
      ds.item,
      w,
      h,
      rawLocalX,
      rawLocalY,
      marginMm,
      kerfMm,
      180
    );

    const previewGeom = placePanelGeometry(ds.item.panel, solved.x, solved.y, ds.rotDeg);
    ds.targetLayout = targetLay;
    ds.lastSolved = solved;

    n3d.setDragPreview({
      targetLayout: targetLay,
      poly: previewGeom.poly,
      x: solved.x,
      y: solved.y,
      w,
      h,
      valid: solved.valid,
      snapLines: solved.snapLines,
      msg: solved.msg,
      diffMaterial: targetLay.sheet.thkMm !== ds.sourceLayout.sheet.thkMm,
    });
  }

  onMouseUp(ptr) {
    const ds = this.dragState;
    const n3d = this.app.nesting3d;
    this.dragState = null;
    this.app.viewport.renderer.domElement.style.cursor = 'grab';

    if (!ds || !n3d) return;
    n3d.setDragPreview(null);

    if (!ds.moved || !ds.lastSolved || !ds.targetLayout) return;

    const solved = ds.lastSolved;
    if (!solved.valid) {
      this.app.setStatus(`⚠ ${solved.msg || 'Không thể đặt tấm tại vị trí này (cần giữ cách ván & nằm trong khổ ván).'} Đã trả về vị trí cũ.`);
      return;
    }

    const srcLay = ds.sourceLayout;
    const dstLay = ds.targetLayout;
    const oldItem = ds.item;

    // Tạo lại hình học chuẩn tại tọa độ & góc xoay mới
    const updatedItem = placePanelGeometry(oldItem.panel, solved.x, solved.y, ds.rotDeg);
    updatedItem.sheetId = dstLay.sheet.sheetId;

    // Xóa khỏi tờ cũ, thêm vào tờ đích
    const idx = srcLay.sheet.items.indexOf(oldItem);
    if (idx >= 0) srcLay.sheet.items.splice(idx, 1);
    dstLay.sheet.items.push(updatedItem);

    recalcNestingStats(n3d.result);
    if (srcLay.sheet.hasFlipPartner || dstLay.sheet.hasFlipPartner) {
      n3d.rebuild();
    } else {
      n3d.redrawSheetTexture(srcLay);
      if (dstLay !== srcLay) n3d.redrawSheetTexture(dstLay);
    }

    this._selectItem(updatedItem, dstLay.sheet);
    this._syncNesting2DModal();

    const movedSheetNote = dstLay !== srcLay
      ? ` → chuyển sang Tờ ${String(dstLay.sheet.sheetId).padStart(2, '0')}`
      : ` trên Tờ ${String(dstLay.sheet.sheetId).padStart(2, '0')}`;
    const thkWarn = dstLay.sheet.thkMm !== srcLay.sheet.thkMm
      ? ` (⚠ Lưu ý: độ dày tờ đích ${dstLay.sheet.thkMm}mm khác tờ cũ ${srcLay.sheet.thkMm}mm!)`
      : '';
    this.app.setStatus(`✔ Đã xếp #${updatedItem.panel.panelId} ${updatedItem.panel.name}${movedSheetNote} (X:${solved.x}, Y:${solved.y})${thkWarn}.`);
  }

  onKeyDown(e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      this.rotateSelectedCW();
      return true;
    }
    return false;
  }

  /**
   * Xoay tấm đang chọn (hoặc đang kéo) 90° theo chiều kim đồng hồ (CW)
   * Tự giữ lề khổ ván & khoảng cách ván 5mm!
   */
  rotateSelectedCW() {
    const n3d = this.app.nesting3d;
    if (!n3d || !n3d.result) return;

    // Trường hợp 1: Đang giữ chuột kéo tấm -> xoay ngay ghost preview 90° CW!
    if (this.dragState) {
      this.dragState.rotDeg = (this.dragState.rotDeg + 90) % 360;
      const swapped = (this.dragState.rotDeg === 90 || this.dragState.rotDeg === 270);
      const nw = swapped ? this.dragState.item.panel.h : this.dragState.item.panel.w;
      const nh = swapped ? this.dragState.item.panel.w : this.dragState.item.panel.h;
      this.dragState.grabOffX = nw * 0.5;
      this.dragState.grabOffY = nh * 0.5;
      if (this.pointerScreen) {
        const gPt = this.app.viewport.raycastPlane(this.pointerScreen.x, this.pointerScreen.y, [0, 0, 1], [0, 0, 0]);
        if (gPt) this._updateDragPreview(gPt[0], gPt[1]);
      }
      this.app.setStatus(`↻ Xoay thử 90° CW (góc ${this.dragState.rotDeg}°) — thả chuột để đặt.`);
      return;
    }

    // Trường hợp 2: Đã chọn tấm -> xoay tại chỗ 90° CW giữ nguyên tâm, tự trượt tránh đụng 5mm & mép khổ ván
    if (!this.selectedItem) {
      this.app.setStatus('Hãy click chọn 1 tấm ván trong vùng Nesting trước khi bấm Tab xoay 90° CW.');
      return;
    }

    const lay = n3d.findLayoutForItem(this.selectedItem);
    if (!lay) return;

    const { kerfMm, marginMm } = this._getCfg();
    const curRot = this.selectedItem.rotDeg != null ? this.selectedItem.rotDeg : (this.selectedItem.rotated ? 90 : 0);
    const nextRot = (curRot + 90) % 360;
    const swapped = (nextRot === 90 || nextRot === 270);
    const newW = swapped ? this.selectedItem.panel.h : this.selectedItem.panel.w;
    const newH = swapped ? this.selectedItem.panel.w : this.selectedItem.panel.h;

    const cx = this.selectedItem.x + this.selectedItem.w * 0.5;
    const cy = this.selectedItem.y + this.selectedItem.h * 0.5;
    const targetX = cx - newW * 0.5;
    const targetY = cy - newH * 0.5;

    const solved = solveConstrainedPlacement(
      lay.sheet,
      this.selectedItem,
      newW,
      newH,
      targetX,
      targetY,
      marginMm,
      kerfMm,
      650
    );

    if (!solved.valid) {
      this.app.setStatus(`⚠ Không đủ khoảng trống xoay 90° tại chỗ (cần giữ cách ván ${kerfMm}mm & nằm trong khổ ván) — hãy kéo ra chỗ thoáng hoặc sang tờ trống rồi bấm Tab!`);
      return;
    }

    const idx = lay.sheet.items.indexOf(this.selectedItem);
    if (idx < 0) return;

    const rotatedItem = placePanelGeometry(this.selectedItem.panel, solved.x, solved.y, nextRot);
    rotatedItem.sheetId = lay.sheet.sheetId;
    lay.sheet.items[idx] = rotatedItem;

    recalcNestingStats(n3d.result);
    if (lay.sheet.hasFlipPartner) {
      n3d.rebuild();
    } else {
      n3d.redrawSheetTexture(lay);
    }
    this._selectItem(rotatedItem, lay.sheet);
    this._syncNesting2DModal();
    this.app.setStatus(`↻ Đã xoay #${rotatedItem.panel.panelId} ${rotatedItem.panel.name} → ${nextRot}° theo chiều kim đồng hồ (giữ khe ${kerfMm}mm).`);
  }

  focusSelected3DPanel() {
    if (!this.selectedItem || !this.selectedItem.panel) {
      this.app.setStatus('Chọn 1 tấm trong vùng Nesting để soi tấm tương ứng trên tủ 3D.');
      return;
    }
    const solid = this.app.model.solids.get(this.selectedItem.panel.solidId);
    if (!solid) return;
    this.app.model.setSelection([solid.id]);
    const b = solid.bounds || (typeof solid.computeWorldBounds === 'function' ? solid.computeWorldBounds() : null);
    if (!b || !b.min || !b.max) return;
    const cx = (b.min[0] + b.max[0]) * 0.5;
    const cy = (b.min[1] + b.max[1]) * 0.5;
    const cz = (b.min[2] + b.max[2]) * 0.5;
    const span = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], 400);
    this.app.viewport.target.set(cx, cy, cz);
    this.app.viewport.distance = span * 2.4;
    this.app.viewport._syncCamera();
    this.app.viewport.render();
    this.app.setStatus(`👁 Đang soi tấm #${this.selectedItem.panel.panelId} "${solid.name}" trên mô hình 3D.`);
  }

  addBlankSheet() {
    const n3d = this.app.nesting3d;
    if (!n3d || !n3d.result || !n3d.result.sheets.length) return;
    const refSheet = this.selectedSheet || n3d.result.sheets[0];
    const added = addBlankSheetToGroup(n3d.result, refSheet);
    if (!added) return;
    n3d.rebuild();
    this._syncNesting2DModal();
    this.app.setStatus(`✔ Đã thêm Tờ trống ${String(added.sheetId).padStart(2, '0')} (${added.materialName} - ${added.thkMm}mm) để kéo ván sang.`);
  }

  cleanEmptySheets() {
    const n3d = this.app.nesting3d;
    if (!n3d || !n3d.result) return;
    const removed = removeEmptySheets(n3d.result);
    if (removed <= 0) {
      this.app.setStatus('Không có tờ ván nào đang trống.');
      return;
    }
    n3d.rebuild();
    this._syncNesting2DModal();
    this.app.setStatus(`✔ Đã xóa ${removed} tờ ván trống.`);
  }

  toggleNestingVisibility() {
    const n3d = this.app.nesting3d;
    if (!n3d) return;
    n3d.setVisible(!n3d.visible);
    this.app.setStatus(n3d.visible ? 'Đã hiện vùng Nesting trên khung vẽ 3D.' : 'Đã ẩn tạm vùng Nesting trên khung vẽ 3D.');
  }

  exportEditedDXF() {
    if (this.app.nestingUi) {
      this.app.nestingUi.exportAllDXF();
    }
  }

  exportEditedNC() {
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.openNcStudio === 'function') {
      window.miniDrawDesktop.openNcStudio();
      return;
    }
    if (this.app.nestingUi) {
      this.app.nestingUi.exportAllNC();
    }
  }

  drawOverlay(ctx) {
    if (!this.dragState || !this.pointerScreen) return;
    const dp = this.app.nesting3d?.dragPreview;
    if (!dp) return;
    const { kerfMm } = this._getCfg();
    const shNum = String(dp.targetLayout.sheet.sheetId).padStart(2, '0');
    const txt = dp.valid
      ? `Tờ ${shNum} • X:${Math.round(dp.x)}  Y:${Math.round(dp.y)}  •  Cách ván ≥ ${kerfMm}mm ✔  (Tab xoay)`
      : `⚠ ${dp.msg || `Không đủ khe ${kerfMm}mm!`}`;

    ctx.save();
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    const tw = ctx.measureText(txt).width + 18;
    const bx = this.pointerScreen.x + 16;
    const by = this.pointerScreen.y - 32;
    ctx.fillStyle = dp.valid ? 'rgba(22, 101, 52, 0.94)' : 'rgba(185, 28, 28, 0.95)';
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 24, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + 9, by + 12);
    ctx.restore();
  }
}
