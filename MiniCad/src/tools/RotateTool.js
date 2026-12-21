// Công cụ Xoay (RotateTool — Phím Q) với Thước đo độ (Protractor) chuẩn SketchUp:
// - Bước 1: Đặt tâm xoay (màu vòng tròn theo trục xoay: Lam Z, Đỏ X, Lục Y; đổi bằng phím mũi tên ↑ → ←)
// - Bước 2: Click đặt tia chuẩn 0°
// - Bước 3: Kéo xoay trực tiếp (tự hút bội 15°) hoặc gõ góc vào VCB (VD: 90, -45, 180 + Enter)
// - Nhấn Ctrl bật/tắt chế độ Rotate + Copy!

import { BaseTool } from './BaseTool.js';
import { AXIS_CSS, fmtMm } from '../core/Constants.js';
import { v3, buildPlaneBasis } from '../core/GeomMath.js';
import { VcbController } from '../core/VcbController.js';

const AXIS_NORMALS = {
  z: [0, 0, 1],
  x: [1, 0, 0],
  y: [0, 1, 0],
};

export class RotateTool extends BaseTool {
  constructor(app) {
    super(app, 'rotate', 'Xoay đối tượng (Rotate)', 'Q');
    this.cursor = 'crosshair';
    this.copyMode = false;
    this.planeLock = null;
    this.step = 'pivot'; // 'pivot' | 'ref' | 'angle'
    this.pivot = null;
    this.rotAxis = [0, 0, 1];
    this.refDir = null;
    this.curAngleDeg = 0;
    this.targets = [];
    this.beforeSnaps = [];
    this.previewCopies = [];
    this.hoverSnap = null;
    this.lastMouse = null;
    this.lastCommit = null;
  }

  activate() {
    this._reset();
    this.lastCommit = null;
    this.app.vcb.setLabel('Góc xoay');
    this.app.vcb.setLiveValue('0°');
    this._updateStatus();
  }

  deactivate() {
    this._abort();
  }

  onCancel() {
    this._abort();
    this.app.vcb.setLiveValue('0°');
    this._updateStatus();
  }

  _reset() {
    this.step = 'pivot';
    this.pivot = null;
    this.rotAxis = [0, 0, 1];
    this.refDir = null;
    this.curAngleDeg = 0;
    this.targets = [];
    this.beforeSnaps = [];
    this.previewCopies = [];
    this.hoverSnap = null;
  }

  _abort() {
    if (this.previewCopies.length > 0) {
      this.previewCopies.forEach((c) => this.app.model.removeSolid(c.id, true));
    }
    if (this.step === 'angle' && this.targets.length > 0) {
      this.targets.forEach((s, i) => s.restoreGeometry(this.beforeSnaps[i]));
      this.app.model.emit('change', { reason: 'rotate_abort' });
    }
    this._reset();
    this.app.viewport.render();
  }

  _detectAxis(snap) {
    if (this.planeLock && AXIS_NORMALS[this.planeLock]) {
      return AXIS_NORMALS[this.planeLock];
    }
    if (snap && snap.normal) return v3.norm(snap.normal);
    return [0, 0, 1];
  }

  _axisColor() {
    const n = this.rotAxis;
    if (Math.abs(n[2]) > 0.95) return AXIS_CSS.z;
    if (Math.abs(n[0]) > 0.95) return AXIS_CSS.x;
    if (Math.abs(n[1]) > 0.95) return AXIS_CSS.y;
    return '#7c3aed';
  }

  _projectToRotPlane(mx, my, snap) {
    if (snap && snap.type !== 'ground') {
      const rel = v3.sub(snap.point, this.pivot);
      return v3.sub(snap.point, v3.scale(this.rotAxis, v3.dot(rel, this.rotAxis)));
    }
    return this.app.viewport.raycastPlane(mx, my, this.rotAxis, this.pivot) || this.pivot;
  }

  _ensurePreviewCopies() {
    if (this.copyMode && this.previewCopies.length === 0) {
      this.targets.forEach((s, i) => s.restoreGeometry(this.beforeSnaps[i]));
      this.previewCopies = this.targets.map((s) => {
        const c = s.clone(true);
        c.name = `${s.name}_Rot`;
        this.app.model.addSolid(c, true);
        return c;
      });
    } else if (!this.copyMode && this.previewCopies.length > 0) {
      this.previewCopies.forEach((c) => this.app.model.removeSolid(c.id, true));
      this.previewCopies = [];
    }
  }

  _applyPreview(deg) {
    this.curAngleDeg = deg;
    const rad = (deg * Math.PI) / 180;
    this._ensurePreviewCopies();

    const list = this.copyMode ? this.previewCopies : this.targets;
    list.forEach((s, i) => {
      s.restoreGeometry(this.beforeSnaps[i]);
      s.rotate(this.pivot, this.rotAxis, rad);
    });
    this.app.model.emit('change', { reason: 'rotate_preview' });
  }

  _refresh(mx, my) {
    this.lastMouse = { x: mx, y: my };
    this.hoverSnap = this.app.inference.snap(mx, my, { origin: this.pivot });

    if (this.step === 'pivot') {
      this.rotAxis = this._detectAxis(this.hoverSnap);
      this.app.viewport.render();
      return;
    }

    if (this.step === 'ref') {
      this.app.viewport.render();
      return;
    }

    if (this.step === 'angle') {
      const pt = this._projectToRotPlane(mx, my, this.hoverSnap);
      const vec = v3.sub(pt, this.pivot);
      if (v3.len(vec) > 2) {
        const curDir = v3.norm(vec);
        const cross = v3.cross(this.refDir, curDir);
        const sin = v3.dot(cross, this.rotAxis);
        const cos = v3.dot(this.refDir, curDir);
        let deg = (Math.atan2(sin, cos) * 180) / Math.PI;
        // Bắt nhẹ bội 15° giống SketchUp
        const snap15 = Math.round(deg / 15) * 15;
        if (Math.abs(deg - snap15) < 3.0) deg = snap15;
        this._applyPreview(deg);
        this.app.vcb.setLiveValue(`${fmtMm(deg, 1)}°`);
      }
    }
  }

  onMouseMove(ev) {
    this._refresh(ev.x, ev.y);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this._refresh(ev.x, ev.y);
    if (!this.hoverSnap) return;

    if (this.step === 'pivot') {
      let targets = this.app.model.getSelectedSolids();
      if (targets.length === 0) {
        const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
        if (!hit) {
          this.app.setStatus('Hãy chọn đối tượng trước (Space) hoặc click vào 1 khối để xoay.');
          return;
        }
        const s = this.app.model.solids.get(hit.solidId);
        if (!s) return;
        this.app.model.setSelection([s.id]);
        targets = [s];
      }

      this.targets = targets;
      this.beforeSnaps = targets.map((s) => s.snapshotGeometry());
      this.pivot = [...this.hoverSnap.point];
      this.rotAxis = this._detectAxis(this.hoverSnap);
      this.step = 'ref';
      this.lastCommit = null;
      this._updateStatus();
      this.app.viewport.render();
      return;
    }

    if (this.step === 'ref') {
      const pt = this._projectToRotPlane(ev.x, ev.y, this.hoverSnap);
      const vec = v3.sub(pt, this.pivot);
      if (v3.len(vec) < 2) return;
      this.refDir = v3.norm(vec);
      this.curAngleDeg = 0;
      this.step = 'angle';
      this._updateStatus();
      this.app.viewport.render();
      return;
    }

    if (this.step === 'angle') {
      if (Math.abs(this.curAngleDeg) < 0.05) {
        this._abort();
        this._updateStatus();
        return;
      }
      this._commitRotate(this.targets, this.beforeSnaps, this.previewCopies, this.pivot, this.rotAxis, this.curAngleDeg, this.copyMode);
      this._reset();
    }
  }

  _commitRotate(targets, beforeSnaps, previewCopies, pivot, axis, deg, isCopy) {
    const model = this.app.model;
    const rad = (deg * Math.PI) / 180;

    if (isCopy) {
      previewCopies.forEach((c) => model.removeSolid(c.id, true));
      const copies = targets.map((s, i) => {
        const c = s.clone(true);
        c.restoreGeometry(beforeSnaps[i]);
        c.rotate(pivot, axis, rad);
        c.name = `${s.name}_Rot`;
        return c;
      });
      this.app.commands.execute({
        label: `Xoay & Copy ${copies.length} khối (${fmtMm(deg)}°)`,
        execute() {
          copies.forEach((c) => model.addSolid(c, true));
          model.setSelection(copies.map((c) => c.id));
          model.emit('change', { reason: 'rotate_copy' });
        },
        undo() {
          copies.forEach((c) => model.removeSolid(c.id, true));
          model.setSelection(targets.map((s) => s.id));
          model.emit('change', { reason: 'rotate_copy_undo' });
        },
      });
      this.lastCommit = {
        isCopy: true,
        targets,
        beforeSnaps,
        firstCopies: copies,
        extraCopies: [],
        pivot: [...pivot],
        axis: [...axis],
        deg,
      };
      this.app.setStatus(`✔ Đã Xoay & Copy ${copies.length} khối góc ${fmtMm(deg)}° — Gõ xN (nhân xoay) hoặc /N (chia đều góc).`);
    } else {
      const afterSnaps = targets.map((s, i) => {
        s.restoreGeometry(beforeSnaps[i]);
        s.rotate(pivot, axis, rad);
        return s.snapshotGeometry();
      });
      this.app.commands.execute({
        label: `Xoay ${targets.length} khối (${fmtMm(deg)}°)`,
        execute() {
          targets.forEach((s, i) => s.restoreGeometry(afterSnaps[i]));
          model.emit('change', { reason: 'rotate_commit' });
        },
        undo() {
          targets.forEach((s, i) => s.restoreGeometry(beforeSnaps[i]));
          model.emit('change', { reason: 'rotate_undo' });
        },
      });
      this.lastCommit = { targets, beforeSnaps, pivot: [...pivot], axis: [...axis] };
      this.app.setStatus(`✔ Đã xoay ${targets.length} khối góc ${fmtMm(deg)}° — Gõ góc mới + Enter để chỉnh lại (VD: 90).`);
    }
  }

  onKeyDown(e) {
    let lock = undefined;
    if (e.key === 'ArrowUp') lock = 'z';
    else if (e.key === 'ArrowRight') lock = 'x';
    else if (e.key === 'ArrowLeft') lock = 'y';
    else if (e.key === 'ArrowDown') lock = null;

    if (lock !== undefined && this.step === 'pivot') {
      e.preventDefault();
      this.planeLock = (this.planeLock === lock) ? null : lock;
      if (this.planeLock && AXIS_NORMALS[this.planeLock]) {
        this.rotAxis = AXIS_NORMALS[this.planeLock];
      }
      if (this.lastMouse) this._refresh(this.lastMouse.x, this.lastMouse.y);
      this._updateStatus();
      return true;
    }

    if (e.key === 'Control' && !e.repeat) {
      this.copyMode = !this.copyMode;
      if (this.step === 'angle') this._applyPreview(this.curAngleDeg);
      this._updateStatus();
      this.app.viewport.render();
      return true;
    }

    return false;
  }

  onVcbInput(rawText) {
    // Hỗ trợ nhân bản xoay dãy tròn xN / chia đều /N sau khi Rotate + Ctrl Copy
    const arrSpec = VcbController.parseArraySpec(rawText);
    if (arrSpec && this.lastCommit && this.lastCommit.isCopy) {
      const { targets, beforeSnaps, firstCopies, extraCopies, pivot, axis, deg } = this.lastCommit;
      const model = this.app.model;
      const prevExtra = [...extraCopies];
      const created = [];

      if (arrSpec.mode === 'multiply') {
        for (let k = 2; k <= arrSpec.count; k++) {
          const rad = (deg * k * Math.PI) / 180;
          targets.forEach((s, i) => {
            const c = s.clone(true);
            c.restoreGeometry(beforeSnaps[i]);
            c.rotate(pivot, axis, rad);
            c.name = `${s.name}_R${k}`;
            created.push(c);
          });
        }
      } else if (arrSpec.mode === 'divide') {
        for (let k = 1; k < arrSpec.count; k++) {
          const rad = ((deg * k) / arrSpec.count) * (Math.PI / 180);
          targets.forEach((s, i) => {
            const c = s.clone(true);
            c.restoreGeometry(beforeSnaps[i]);
            c.rotate(pivot, axis, rad);
            c.name = `${s.name}_RD${k}`;
            created.push(c);
          });
        }
      }

      this.app.commands.execute({
        label: arrSpec.mode === 'multiply' ? `Xoay nhân bản ×${arrSpec.count}` : `Xoay chia đều /${arrSpec.count}`,
        execute() {
          prevExtra.forEach((c) => model.removeSolid(c.id, true));
          created.forEach((c) => model.addSolid(c, true));
          model.setSelection(firstCopies.concat(created).map((c) => c.id));
          model.emit('change', { reason: 'rotate_array' });
        },
        undo() {
          created.forEach((c) => model.removeSolid(c.id, true));
          prevExtra.forEach((c) => model.addSolid(c, true));
          model.setSelection(firstCopies.map((c) => c.id));
          model.emit('change', { reason: 'rotate_array_undo' });
        },
      });
      this.lastCommit.extraCopies = created;
      this.app.vcb.setLiveValue(rawText.trim());
      this.app.setStatus(`✔ Đã ${arrSpec.mode === 'multiply' ? `xoay nhân bản ×${arrSpec.count}` : `xoay chia đều /${arrSpec.count}`} (${created.length + firstCopies.length} bản sao).`);
      return true;
    }

    const deg = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(deg)) return false;

    if (this.step === 'angle') {
      const signed = (deg > 0 && this.curAngleDeg < -1) ? -deg : deg;
      this._commitRotate(this.targets, this.beforeSnaps, this.previewCopies, this.pivot, this.rotAxis, signed, this.copyMode);
      this._reset();
      this.app.vcb.setLiveValue(`${fmtMm(signed)}°`);
      return true;
    }

    if (this.lastCommit && !this.lastCommit.isCopy) {
      const { targets, beforeSnaps, pivot, axis } = this.lastCommit;
      this._commitRotate(targets, beforeSnaps, [], pivot, axis, deg, false);
      this.app.vcb.setLiveValue(`${fmtMm(deg)}°`);
      return true;
    }

    return false;
  }

  _updateStatus() {
    const mode = this.copyMode ? 'XOAY + COPY (+)' : 'XOAY';
    if (this.step === 'pivot') {
      this.app.setStatus(`[Rotate - Q | ${mode}] Click đặt TÂM XOAY | ↑/→/← khóa trục Z/X/Y | Ctrl bật Copy.`);
    } else if (this.step === 'ref') {
      this.app.setStatus(`[Rotate - Q | ${mode}] Click điểm thứ 2 để đặt tia chuẩn 0° | Esc hủy.`);
    } else {
      this.app.setStatus(`[Rotate - Q | ${mode}] Kéo để xoay hoặc gõ số độ + Enter (VD: 90, -45) | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    const col = this._axisColor();
    const centerPt = this.pivot || (this.hoverSnap ? this.hoverSnap.point : null);
    if (centerPt) {
      // Vẽ vòng thước đo độ 3D chiếu lên màn hình
      const basis = buildPlaneBasis(this.rotAxis);
      const rWorld = Math.max(70, this.app.viewport.distance * 0.065);
      const segs = 36;
      const ring = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = v3.add(
          centerPt,
          v3.add(v3.scale(basis.axisU, Math.cos(a) * rWorld), v3.scale(basis.axisV, Math.sin(a) * rWorld))
        );
        ring.push(this.app.viewport.projectToScreen(p));
      }
      if (ring.every(Boolean)) {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ring[0].x, ring[0].y);
        for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
        ctx.fill();
        ctx.stroke();

        // Vạch chia độ mỗi 30°
        const cScr = this.app.viewport.projectToScreen(centerPt);
        if (cScr) {
          ctx.lineWidth = 1;
          for (let i = 0; i < 12; i++) {
            const p = ring[i * 3];
            ctx.beginPath();
            ctx.moveTo(cScr.x + (p.x - cScr.x) * 0.85, cScr.y + (p.y - cScr.y) * 0.85);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Tia chuẩn 0° & tia đang xoay
      if (this.pivot && (this.step === 'ref' || this.step === 'angle')) {
        const cScr = this.app.viewport.projectToScreen(this.pivot);
        if (cScr) {
          ctx.save();
          if (this.step === 'ref' && this.hoverSnap) {
            const p2 = this._projectToRotPlane(this.lastMouse?.x || 0, this.lastMouse?.y || 0, this.hoverSnap);
            const s2 = this.app.viewport.projectToScreen(p2);
            if (s2) {
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 1.8;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(cScr.x, cScr.y);
              ctx.lineTo(s2.x, s2.y);
              ctx.stroke();
            }
          } else if (this.step === 'angle' && this.refDir) {
            const rLen = rWorld * 1.4;
            const pRef = v3.add(this.pivot, v3.scale(this.refDir, rLen));
            const curDir = v3.rotateAroundAxis(this.refDir, this.rotAxis, (this.curAngleDeg * Math.PI) / 180);
            const pCur = v3.add(this.pivot, v3.scale(curDir, rLen));
            const sRef = this.app.viewport.projectToScreen(pRef);
            const sCur = this.app.viewport.projectToScreen(pCur);
            if (sRef && sCur) {
              ctx.strokeStyle = '#64748b';
              ctx.lineWidth = 1.4;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(cScr.x, cScr.y);
              ctx.lineTo(sRef.x, sRef.y);
              ctx.stroke();

              ctx.setLineDash([]);
              ctx.strokeStyle = col;
              ctx.lineWidth = 2.4;
              ctx.beginPath();
              ctx.moveTo(cScr.x, cScr.y);
              ctx.lineTo(sCur.x, sCur.y);
              ctx.stroke();

              // Nhãn góc
              const lbl = `${fmtMm(this.curAngleDeg, 1)}°`;
              ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
              const tw = ctx.measureText(lbl).width + 12;
              ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
              ctx.beginPath();
              ctx.roundRect(sCur.x + 8, sCur.y - 12, tw, 22, 4);
              ctx.fill();
              ctx.fillStyle = '#fff';
              ctx.fillText(lbl, sCur.x + 14, sCur.y + 3);
            }
          }
          ctx.restore();
        }
      }
    }

    if (this.hoverSnap) {
      this.app.inference.drawSnapMarker(ctx, this.hoverSnap);
    }
  }
}
