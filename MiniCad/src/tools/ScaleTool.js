// Công cụ Co giãn & Lật đối xứng (ScaleTool — Phím S) chuẩn SketchUp:
// - Hỗ trợ co giãn 1 đối tượng HOẶC nhiều đối tượng / cả Group tủ cùng lúc!
// - Hiển thị khung bao vàng + 14 tay nắm xanh lá (6 tâm mặt co giãn 1 trục + 8 góc co giãn đồng tỉ lệ)
// - Giữ Ctrl để co giãn đối xứng từ tâm
// - Phím Tab: bật/tắt chế độ "Giữ nguyên độ dày ván" (kiểu FredoScale cho tủ nội thất)
// - Hỗ trợ gõ VCB: hệ số tỉ lệ (VD: 2, 0.5, -1 để Lật đối xứng) HOẶC kích thước tuyệt đối có mm (VD: 1200mm)!

import { BaseTool } from './BaseTool.js';
import { fmtMm } from '../core/Constants.js';
import { v3 } from '../core/GeomMath.js';

export class ScaleTool extends BaseTool {
  constructor(app) {
    super(app, 'scale', 'Co giãn / Lật (Scale)', 'S');
    this.cursor = 'default';
    this.hoverGrip = null;
    this.drag = null;
    this.lastSnap = null;
    this.lastCommit = null;
    this.preserveThickness = false; // Phím Tab: Giữ nguyên độ dày ván (17.5mm / 7mm) khi kéo nhiều tấm
  }

  activate() {
    this.hoverGrip = null;
    this.drag = null;
    this.lastCommit = null;
    this.app.vcb.setLabel('Tỉ lệ Scale');
    this.app.vcb.setLiveValue('1.00');
    this._updateStatus();
    this.app.viewport.render();
  }

  deactivate() {
    if (this.drag) this._abort();
    this.hoverGrip = null;
    this.lastSnap = null;
  }

  onCancel() {
    if (this.drag) {
      this._abort();
      this.lastSnap = null;
      this.app.vcb.setLiveValue('1.00');
      this._updateStatus();
    }
  }

  onKeyDown(e) {
    if (e.key === 'Tab' && !e.repeat) {
      e.preventDefault();
      this.preserveThickness = !this.preserveThickness;
      if (this.drag) {
        this._applyScaleMulti(this.drag.solids, this.drag.beforeSnaps, this.drag.box, this.drag.grip, this.drag.curFactor, this.drag.fromCenter);
        this.app.model.notifyGeometryChanged(this.drag.solids.map((s) => s.id));
      }
      this._updateStatus();
      this.app.viewport.render();
      return true;
    }
    return false;
  }

  _abort() {
    if (!this.drag) return;
    this.drag.solids.forEach((s, i) => s.restoreGeometry(this.drag.beforeSnaps[i]));
    this.app.model.notifyGeometryChanged(this.drag.solids.map((s) => s.id));
    this.drag = null;
  }

  _getActiveSolids() {
    return this.app.model.getSelectedSolids();
  }

  _computeSelectionBox(solids) {
    if (!solids || solids.length === 0) return null;
    if (solids.length === 1) {
      const s = solids[0];
      const lb = s.getLocalBounds();
      return {
        isSingle: true,
        solid: s,
        minU: lb.minU, maxU: lb.maxU,
        minV: lb.minV, maxV: lb.maxV,
        minW: lb.minW, maxW: lb.maxW,
        is2D: s.isFace2D(),
        toWorld: (u, v, w) => s.toWorld(u, v, w),
      };
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of solids) {
      const b = s.bounds || s.computeWorldBounds?.();
      if (!b || !b.min || !b.max) continue;
      if (b.min[0] < minX) minX = b.min[0];
      if (b.min[1] < minY) minY = b.min[1];
      if (b.min[2] < minZ) minZ = b.min[2];
      if (b.max[0] > maxX) maxX = b.max[0];
      if (b.max[1] > maxY) maxY = b.max[1];
      if (b.max[2] > maxZ) maxZ = b.max[2];
    }
    if (!Number.isFinite(minX)) return null;
    const is2D = (maxZ - minZ) < 0.5;
    return {
      isSingle: false,
      solid: null,
      minU: minX, maxU: maxX,
      minV: minY, maxV: maxY,
      minW: minZ, maxW: maxZ,
      is2D,
      toWorld: (x, y, z) => [x, y, z],
    };
  }

  _buildGrips(box) {
    if (!box) return [];
    const cu = (box.minU + box.maxU) * 0.5;
    const cv = (box.minV + box.maxV) * 0.5;
    const cw = (box.minW + box.maxW) * 0.5;

    const grips = [];
    const add = (id, kind, u, v, w, au, av, aw, axes) => {
      const world = box.toWorld(u, v, w);
      const scr = this.app.viewport.projectToScreen(world);
      if (!scr) return;
      grips.push({
        id,
        kind, // 'axis' | 'corner'
        local: [u, v, w],
        oppAnchor: [au, av, aw],
        centerAnchor: [cu, cv, cw],
        axes, // [useU, useV, useW]
        world,
        screen: scr,
      });
    };

    // 6 tay nắm tâm mặt (co giãn 1 trục)
    add('px', 'axis', box.maxU, cv, cw, box.minU, cv, cw, [1, 0, 0]);
    add('nx', 'axis', box.minU, cv, cw, box.maxU, cv, cw, [1, 0, 0]);
    add('py', 'axis', cu, box.maxV, cw, cu, box.minV, cw, [0, 1, 0]);
    add('ny', 'axis', cu, box.minV, cw, cu, box.maxV, cw, [0, 1, 0]);
    if (!box.is2D) {
      add('pz', 'axis', cu, cv, box.maxW, cu, cv, box.minW, [0, 0, 1]);
      add('nz', 'axis', cu, cv, box.minW, cu, cv, box.maxW, [0, 0, 1]);
    }

    // 8 (hoặc 4 nếu 2D) tay nắm góc (co giãn đồng tỉ lệ)
    const ws = box.is2D ? [[box.minW, box.minW]] : [[box.minW, box.maxW], [box.maxW, box.minW]];
    let ci = 0;
    for (const [w, ow] of ws) {
      add(`c${ci++}`, 'corner', box.minU, box.minV, w, box.maxU, box.maxV, ow, [1, 1, box.is2D ? 0 : 1]);
      add(`c${ci++}`, 'corner', box.maxU, box.minV, w, box.minU, box.maxV, ow, [1, 1, box.is2D ? 0 : 1]);
      add(`c${ci++}`, 'corner', box.maxU, box.maxV, w, box.minU, box.minV, ow, [1, 1, box.is2D ? 0 : 1]);
      add(`c${ci++}`, 'corner', box.minU, box.maxV, w, box.maxU, box.minV, ow, [1, 1, box.is2D ? 0 : 1]);
    }

    return grips;
  }

  _hitGrip(mx, my, box) {
    const grips = this._buildGrips(box);
    let best = null;
    let bestScore = Infinity;
    for (const g of grips) {
      const d = Math.hypot(g.screen.x - mx, g.screen.y - my);
      if (d <= 11) {
        const score = d + g.screen.ndcZ * 400;
        if (score < bestScore) {
          bestScore = score;
          best = g;
        }
      }
    }
    return best;
  }

  _mapWorldScaleToLocal(solid, sx, sy, sz) {
    const pick = (ax) => {
      const ax0 = Math.abs(ax[0]), ax1 = Math.abs(ax[1]), ax2 = Math.abs(ax[2]);
      if (ax0 >= ax1 && ax0 >= ax2) return sx;
      if (ax1 >= ax0 && ax1 >= ax2) return sy;
      return sz;
    };
    return [pick(solid.axisU), pick(solid.axisV), pick(solid.axisN)];
  }

  _applyScaleMulti(solids, beforeSnaps, box, grip, factor, fromCenter) {
    const f = Math.abs(factor) < 0.02 ? (factor < 0 ? -0.02 : 0.02) : factor;

    // 1. Trường hợp 1 đối tượng duy nhất: giữ nguyên scaleLocal chuẩn theo trục cục bộ
    if (box.isSingle && solids.length === 1) {
      const solid = solids[0];
      solid.restoreGeometry(beforeSnaps[0]);
      const anchor = fromCenter ? grip.centerAnchor : grip.oppAnchor;
      const su = grip.axes[0] ? f : 1;
      const sv = grip.axes[1] ? f : 1;
      const sw = grip.axes[2] ? f : 1;
      solid.scaleLocal(anchor, su, sv, sw);
      return;
    }

    // 2. Nhiều đối tượng cùng lúc: tính trên khung bao thế giới (World AABB)
    const anchorW = fromCenter ? grip.centerAnchor : grip.oppAnchor;
    const sx = grip.axes[0] ? f : 1;
    const sy = grip.axes[1] ? f : 1;
    const sz = grip.axes[2] ? f : 1;
    const worldScales = [sx, sy, sz];
    const boxMin = [box.minU, box.minV, box.minW];
    const boxMax = [box.maxU, box.maxV, box.maxW];

    // Chế độ Giữ nguyên độ dày ván (Tab) — chỉ áp dụng khi hệ số dương (không lật âm)
    const useSmart = this.preserveThickness && f > 0;

    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      s.restoreGeometry(beforeSnaps[i]);

      if (!useSmart) {
        const anchorLocal = s.toLocal(anchorW);
        const [su, sv, sw] = this._mapWorldScaleToLocal(s, sx, sy, sz);
        s.scaleLocal(anchorLocal, su, sv, sw);
        continue;
      }

      // Smart Cabinet Scale (FredoScale-style):
      // - Tấm có chiều dày nằm dọc trục đang kéo (<= 42mm & nhỏ hơn 45% cạnh lớn nhất): GIỮ NGUYÊN độ dày & trượt đúng vị trí
      // - Tấm nằm dọc trục đang kéo: giãn khít theo phần lọt lòng giữa các hồi biên (giữ nguyên độ lùi biên như 17.5mm)
      const b = s.bounds || s.computeWorldBounds?.();
      if (!b || !b.min || !b.max) continue;
      const sSize = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      const maxDim = Math.max(sSize[0], sSize[1], sSize[2], 1);

      const newMin = [...b.min];
      const newMax = [...b.max];
      const localScaleW = [1, 1, 1];

      for (let k = 0; k < 3; k++) {
        const sk = worldScales[k];
        if (Math.abs(sk - 1) < 1e-6) continue;
        const span = Math.max(1e-3, boxMax[k] - boxMin[k]);
        const newBoxMinK = anchorW[k] + (boxMin[k] - anchorW[k]) * sk;
        const newBoxMaxK = anchorW[k] + (boxMax[k] - anchorW[k]) * sk;
        const newSpan = Math.max(1, newBoxMaxK - newBoxMinK);

        const dimK = sSize[k];
        const isThicknessAxis = !s.isFace2D() && dimK <= 42 && dimK < maxDim * 0.45;
        const insetMin = b.min[k] - boxMin[k];
        const insetMax = boxMax[k] - b.max[k];
        const midK = (boxMin[k] + boxMax[k]) * 0.5;
        const crossesMid = b.min[k] <= midK + 1 && b.max[k] >= midK - 1;

        if (isThicknessAxis) {
          // Tấm mỏng vuông góc trục kéo (Hồi, Xà, Hậu, Cánh...): GIỮ NGUYÊN độ dày & khóa cứng vị trí theo nửa gần nhất (chuẩn FredoScale Box Stretching!)
          if (b.max[k] < midK - 1) {
            // Nằm trọn ở nửa đầu -> giữ nguyên khoảng cách gốc tới mép đầu box (VD: Xa_Truoc luôn bám sát sau Cánh & đầu Hồi!)
            newMin[k] = newBoxMinK + insetMin;
            newMax[k] = newMin[k] + dimK;
          } else if (b.min[k] > midK + 1) {
            // Nằm trọn ở nửa cuối -> giữ nguyên khoảng cách gốc tới mép cuối box (VD: Xa_Sau, Hậu luôn bám sát đuôi Hồi!)
            newMax[k] = newBoxMaxK - insetMax;
            newMin[k] = newMax[k] - dimK;
          } else {
            // Nằm ngay giữa (Hồi giữa / Đợt giữa) -> giữ nguyên độ dày & trượt theo tỉ lệ tâm
            const c0 = (b.min[k] + b.max[k]) * 0.5;
            const frac = (c0 - boxMin[k]) / span;
            const newC = newBoxMinK + frac * newSpan;
            newMin[k] = newC - dimK * 0.5;
            newMax[k] = newC + dimK * 0.5;
          }
          localScaleW[k] = 1;
        } else if (crossesMid) {
          // Tấm chạy suốt qua mặt cắt giữa (Hồi theo Y, Đáy/Đợt/Xà theo X, Hậu theo X/Z):
          // Khóa cứng cả 2 đầu theo inset gốc -> giãn đúng +delta, khít 100% không bao giờ hở!
          const targetMinK = newBoxMinK + insetMin;
          const targetMaxK = newBoxMaxK - insetMax;
          const targetLen = Math.max(2, targetMaxK - targetMinK);
          newMin[k] = targetMinK;
          newMax[k] = targetMinK + targetLen;
          localScaleW[k] = dimK > 0.1 ? (targetLen / dimK) : sk;
        } else {
          // Tấm rộng nằm 1 bên (VD: 2 cánh trái/phải theo trục X): khóa mép ngoài theo inset gốc, mép trong giãn theo tỉ lệ
          const targetMinK = insetMin <= 45
            ? (newBoxMinK + insetMin)
            : (newBoxMinK + (insetMin / span) * newSpan);
          const targetMaxK = insetMax <= 45
            ? (newBoxMaxK - insetMax)
            : (newBoxMaxK - (insetMax / span) * newSpan);
          const targetLen = Math.max(2, targetMaxK - targetMinK);
          newMin[k] = targetMinK;
          newMax[k] = targetMinK + targetLen;
          localScaleW[k] = dimK > 0.1 ? (targetLen / dimK) : sk;
        }
      }

      const [su, sv, sw] = this._mapWorldScaleToLocal(s, localScaleW[0], localScaleW[1], localScaleW[2]);
      if (Math.abs(su - 1) > 1e-5 || Math.abs(sv - 1) > 1e-5 || Math.abs(sw - 1) > 1e-5) {
        const lb = s.getLocalBounds();
        s.scaleLocal([lb.minU, lb.minV, lb.minW], su, sv, sw);
      }
      const curB = s.bounds || s.computeWorldBounds?.();
      if (curB && curB.min) {
        const shift = [
          newMin[0] - curB.min[0],
          newMin[1] - curB.min[1],
          newMin[2] - curB.min[2],
        ];
        if (Math.hypot(shift[0], shift[1], shift[2]) > 1e-4) {
          s.translate(shift);
        }
      }
    }
  }

  onMouseMove(ev) {
    const solids = this._getActiveSolids();
    if (solids.length === 0) return;

    if (!this.drag) {
      const box = this._computeSelectionBox(solids);
      this.hoverGrip = this._hitGrip(ev.x, ev.y, box);
      this.app.viewport.renderer.domElement.style.cursor = this.hoverGrip ? 'pointer' : 'default';
      this.app.viewport.render();
      return;
    }

    const d = this.drag;
    d.fromCenter = ev.ctrlKey;
    const anchorWorld = d.fromCenter ? d.centerWorld : d.oppWorld;
    const rayVec = v3.sub(d.startWorld, anchorWorld);
    const origLen = v3.len(rayVec);
    if (origLen < 1e-3) return;
    const axisDir = v3.scale(rayVec, 1 / origLen);

    // Bắt điểm thông minh (Inference Snap) vào các tấm KHÔNG nằm trong tập đang kéo
    const ignoreIds = new Set(d.solids.map((s) => s.id));
    const snap = this.app.inference.snap(ev.x, ev.y, { ignoreIds });
    let newLen = origLen;
    let snapped = false;

    if (snap && snap.type !== 'ground') {
      newLen = v3.dot(v3.sub(snap.point, anchorWorld), axisDir);
      snapped = true;
      this.lastSnap = snap;
    } else {
      this.lastSnap = null;
      const ray = this.app.viewport.getRayFromPixel(ev.x, ev.y);
      const p1 = [ray.origin.x, ray.origin.y, ray.origin.z];
      const d1 = [ray.direction.x, ray.direction.y, ray.direction.z];
      const r = v3.sub(p1, anchorWorld);
      const a = v3.dot(d1, d1);
      const b = v3.dot(d1, axisDir);
      const c = v3.dot(d1, r);
      const f = v3.dot(axisDir, r);
      const denom = a - b * b;
      if (Math.abs(denom) > 1e-6) {
        newLen = (a * f - b * c) / denom;
      }
    }

    let factor = newLen / origLen;
    if (!snapped) {
      for (const snapVal of [-1, 0.5, 1, 1.5, 2]) {
        if (Math.abs(factor - snapVal) < 0.04) factor = snapVal;
      }
    }
    d.curFactor = factor;
    d.origSpan = origLen;
    d.curGripWorld = v3.add(anchorWorld, v3.scale(axisDir, factor * origLen));

    this._applyScaleMulti(d.solids, d.beforeSnaps, d.box, d.grip, factor, d.fromCenter);
    this.app.model.notifyGeometryChanged(d.solids.map((s) => s.id));

    const dimStr = d.grip.kind === 'axis' ? ` (${fmtMm(Math.abs(factor * origLen))} mm)` : '';
    const snapTag = snapped ? ` • ${snap.label}` : '';
    const smartTag = (d.solids.length > 1 && this.preserveThickness) ? ' [Giữ dày ván]' : '';
    this.app.vcb.setLiveValue(`${factor.toFixed(2)}${dimStr}${smartTag}${snapTag}`);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;

    if (!this.drag) {
      const solids = this._getActiveSolids();
      const box = this._computeSelectionBox(solids);
      const grip = box ? this._hitGrip(ev.x, ev.y, box) : null;

      if (!grip) {
        // Click vào khối khác -> chọn khối đó (hoặc giữ Shift/Ctrl để cộng dồn nhiều đối tượng!)
        const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
        if (hit) {
          const clickedSolid = this.app.model.solids.get(hit.solidId);
          const idsToSelect = (clickedSolid && clickedSolid.groupId && this.app.model.activeGroupId !== clickedSolid.groupId)
            ? this.app.model.getGroupMemberIds(clickedSolid.groupId)
            : [hit.solidId];
          if (ev.shiftKey || ev.ctrlKey) {
            const cur = new Set(this.app.model.getSelectedIds());
            const allIn = idsToSelect.every((id) => cur.has(id));
            if (allIn) idsToSelect.forEach((id) => cur.delete(id));
            else idsToSelect.forEach((id) => cur.add(id));
            this.app.model.setSelection(Array.from(cur));
          } else {
            this.app.model.setSelection(idsToSelect);
          }
          this._updateStatus();
          this.app.viewport.render();
        }
        return;
      }

      const beforeSnaps = solids.map((s) => s.snapshotGeometry());
      const oppWorld = box.toWorld(...grip.oppAnchor);
      const centerWorld = box.toWorld(...grip.centerAnchor);
      this.drag = {
        solids: [...solids],
        box,
        grip,
        beforeSnaps,
        startWorld: [...grip.world],
        oppWorld,
        centerWorld,
        origSpan: v3.dist(grip.world, ev.ctrlKey ? centerWorld : oppWorld),
        curFactor: 1,
        fromCenter: ev.ctrlKey,
      };
      this.lastCommit = null;
      this._updateStatus();
      return;
    }

    // Click 2 chốt Scale
    const d = this.drag;
    this.drag = null;
    this.lastSnap = null;
    if (Math.abs(d.curFactor - 1) < 0.005) {
      d.solids.forEach((s, i) => s.restoreGeometry(d.beforeSnaps[i]));
      this.app.model.notifyGeometryChanged(d.solids.map((s) => s.id));
      this._updateStatus();
      return;
    }

    this._commitScale(d.solids, d.beforeSnaps, d.box, d.grip, d.curFactor, d.fromCenter, d.origSpan);
  }

  _commitScale(solids, beforeSnaps, box, grip, factor, fromCenter, origSpan) {
    const model = this.app.model;
    const solidIdSet = new Set(solids.map((s) => s.id));

    // Thu thập các Component siblings ngoài tập đang chọn (chỉ khi scale đơn lẻ)
    const siblings = [];
    if (solids.length === 1) {
      for (const sb of model.getComponentSiblings(solids[0])) {
        if (!solidIdSet.has(sb.id)) siblings.push(sb);
      }
    }
    const sibBefores = siblings.map((s) => s.snapshotGeometry());

    // Lưu trạng thái gốc các tấm đối tác liên kết (Cam-Chốt / Chân Chó) để hỗ trợ Ctrl+Z hoàn tác 1 bước!
    const partnerBeforeMap = new Map();
    for (const other of model.solids.values()) {
      if (solidIdSet.has(other.id) || siblings.some((sb) => sb.id === other.id)) continue;
      partnerBeforeMap.set(other.id, other.snapshotGeometry());
    }

    this._applyScaleMulti(solids, beforeSnaps, box, grip, factor, fromCenter);

    for (const s of solids) {
      if (this.app.cnc && typeof this.app.cnc.rebuildParametricCncAfterScale === 'function') {
        this.app.cnc.rebuildParametricCncAfterScale(s);
      }
    }

    const affectedPartnerIds = (this.app.cnc && typeof this.app.cnc.syncPartnerJointsForSolids === 'function')
      ? this.app.cnc.syncPartnerJointsForSolids(solids).filter((id) => !solidIdSet.has(id))
      : [];

    const afterSnaps = solids.map((s) => s.snapshotGeometry());
    if (solids.length === 1) model.syncComponentFrom(solids[0]);
    const sibAfters = siblings.map((s) => s.snapshotGeometry());

    const partnerEntries = affectedPartnerIds
      .map((id) => {
        const ps = model.solids.get(id);
        const pb = partnerBeforeMap.get(id);
        return (ps && pb) ? { solid: ps, before: pb, after: ps.snapshotGeometry() } : null;
      })
      .filter(Boolean);

    this.lastCommit = { solids, beforeSnaps, box, grip, fromCenter, origSpan };

    const labelTarget = solids.length === 1 ? solids[0].name : `${solids.length} đối tượng`;
    const allIds = [...solids.map((s) => s.id), ...siblings.map((s) => s.id), ...partnerEntries.map((pe) => pe.solid.id)];

    this.app.commands.execute({
      label: `Scale ${labelTarget} (×${factor.toFixed(2)})`,
      execute() {
        solids.forEach((s, i) => s.restoreGeometry(afterSnaps[i]));
        siblings.forEach((s, i) => s.restoreGeometry(sibAfters[i]));
        partnerEntries.forEach((pe) => pe.solid.restoreGeometry(pe.after));
        model.notifyGeometryChanged(allIds);
      },
      undo() {
        solids.forEach((s, i) => s.restoreGeometry(beforeSnaps[i]));
        siblings.forEach((s, i) => s.restoreGeometry(sibBefores[i]));
        partnerEntries.forEach((pe) => pe.solid.restoreGeometry(pe.before));
        model.notifyGeometryChanged(allIds);
      },
    });

    if (solids.length === 1) {
      const [dx, dy, dz] = solids[0].getLocalSize();
      this.app.setStatus(`✔ Scale ×${factor.toFixed(2)} → ${fmtMm(dx)} × ${fmtMm(dy)} × ${fmtMm(dz)} mm | Đã đồng bộ Cam-Chốt & Chân Chó!`);
    } else {
      const newBox = this._computeSelectionBox(solids);
      const dx = newBox ? (newBox.maxU - newBox.minU) : 0;
      const dy = newBox ? (newBox.maxV - newBox.minV) : 0;
      const dz = newBox ? (newBox.maxW - newBox.minW) : 0;
      const modeTxt = this.preserveThickness ? ' • Giữ nguyên độ dày ván' : '';
      this.app.setStatus(`✔ Scale ${solids.length} đối tượng (×${factor.toFixed(2)}${modeTxt}) → ${fmtMm(dx)} × ${fmtMm(dy)} × ${fmtMm(dz)} mm!`);
    }
  }

  onVcbInput(rawText) {
    const str = String(rawText || '').trim();
    const isMm = /mm$/i.test(str);
    const num = Number(str.replace(/mm$/i, '').replace(',', '.'));
    if (!Number.isFinite(num) || Math.abs(num) < 0.01) return false;

    const ctx = this.drag || this.lastCommit;
    if (!ctx) return false;

    let factor = num;
    if (isMm) {
      if (ctx.origSpan < 0.1) return false;
      const sign = (this.drag && this.drag.curFactor < 0) ? -1 : 1;
      factor = (num / ctx.origSpan) * sign;
    }

    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      this._commitScale(d.solids, d.beforeSnaps, d.box, d.grip, factor, d.fromCenter, d.origSpan);
    } else {
      const c = this.lastCommit;
      this._commitScale(c.solids, c.beforeSnaps, c.box, c.grip, factor, c.fromCenter, c.origSpan);
    }
    this.app.vcb.setLiveValue(isMm ? `${fmtMm(num)} mm` : factor.toFixed(2));
    return true;
  }

  _updateStatus() {
    const solids = this._getActiveSolids();
    const tabBadge = this.preserveThickness ? 'Chế độ: GIỮ DÀY VÁN (Tab đổi)' : 'Chế độ: Scale chuẩn (Tab giữ dày ván)';
    if (solids.length === 0) {
      this.app.setStatus(`[Scale - S] Click chọn 1 hoặc nhiều khối (Shift+Click chọn thêm) | ${tabBadge}.`);
    } else if (!this.drag) {
      const who = solids.length === 1 ? solids[0].name : `${solids.length} đối tượng`;
      this.app.setStatus(`[Scale - S | ${who}] Kéo tay nắm xanh lá | Ctrl từ tâm | ${tabBadge}.`);
    } else {
      this.app.setStatus(`[Scale - S] Click chốt hoặc gõ hệ số (2, 0.5, -1) hay kích thước (VD: 1200mm) + Enter | ${tabBadge} | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    const solids = this._getActiveSolids();
    const box = this._computeSelectionBox(solids);
    if (!box) return;

    const corners = [
      [box.minU, box.minV, box.minW], [box.maxU, box.minV, box.minW],
      [box.maxU, box.maxV, box.minW], [box.minU, box.maxV, box.minW],
      [box.minU, box.minV, box.maxW], [box.maxU, box.minV, box.maxW],
      [box.maxU, box.maxV, box.maxW], [box.minU, box.maxV, box.maxW],
    ].map((c) => this.app.viewport.projectToScreen(box.toWorld(...c)));

    // 1. Khung bao màu vàng (chuyển xanh dương khi bật Tab Giữ nguyên độ dày ván cho nhiều khối)
    if (corners.every(Boolean)) {
      const pairs = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      ctx.save();
      ctx.strokeStyle = (solids.length > 1 && this.preserveThickness) ? '#2563eb' : '#eab308';
      ctx.lineWidth = 1.5;
      for (const [a, b] of pairs) {
        ctx.beginPath();
        ctx.moveTo(corners[a].x, corners[a].y);
        ctx.lineTo(corners[b].x, corners[b].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Các tay nắm xanh lá (chuyển đỏ khi rê chuột vào)
    const grips = this._buildGrips(box);
    ctx.save();
    for (const g of grips) {
      const isHot = (this.drag && this.drag.grip.id === g.id)
        || (!this.drag && this.hoverGrip && this.hoverGrip.id === g.id);
      const r = isHot ? 5.5 : 4.2;
      ctx.fillStyle = isHot ? '#ef4444' : ((solids.length > 1 && this.preserveThickness) ? '#3b82f6' : '#22c55e');
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.fillRect(g.screen.x - r, g.screen.y - r, r * 2, r * 2);
      ctx.strokeRect(g.screen.x - r, g.screen.y - r, r * 2, r * 2);
    }
    ctx.restore();

    // 3. Điểm bắt Inference khi kéo Scale
    if (this.drag && this.lastSnap && this.lastSnap.screen) {
      const sp = this.lastSnap.screen;
      const typeColors = {
        endpoint: '#16a34a',
        midpoint: '#06b6d4',
        center: '#9333ea',
        edge: '#ef4444',
        face: '#2563eb',
        guide: '#f59e0b',
      };
      const col = typeColors[this.lastSnap.type] || '#16a34a';

      if (this.drag.curGripWorld) {
        const gScr = this.app.viewport.projectToScreen(this.drag.curGripWorld);
        if (gScr) {
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.0;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(gScr.x, gScr.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      const dimTxt = this.drag.grip.kind === 'axis' && this.drag.origSpan
        ? ` • ${fmtMm(Math.abs(this.drag.curFactor * this.drag.origSpan))} mm`
        : '';
      const badgeText = `● ${this.lastSnap.label || 'Bắt điểm'}${dimTxt}`;
      ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
      const tw = ctx.measureText(badgeText).width;
      const bx = Math.round(sp.x + 14);
      const by = Math.round(sp.y - 26);
      ctx.fillStyle = 'rgba(24, 28, 36, 0.94)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 16, 22, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + 8, by + 11.5);
      ctx.restore();
    }
  }
}
