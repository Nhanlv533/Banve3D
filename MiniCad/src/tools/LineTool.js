// Công cụ Vẽ Đường & Đa giác kín (LineTool — Phím L) chuẩn SketchUp:
// - Vẽ chuỗi cạnh 3D liên tiếp với bắt điểm Inference + khóa trục (→ X, ← Y, ↑ Z, Shift)
// - Gõ trực tiếp độ dài mm vào VCB (VD: 500 Enter) để vẽ từng cạnh chính xác
// - Khi nối khép kín về điểm đầu (≥ 3 đỉnh đồng phẳng), tự động tạo Mặt phẳng 2D (sẵn sàng nhấn P để Push/Pull thành khối Solid, kể cả hình chữ L / hồi khấu góc!)

import { BaseTool } from './BaseTool.js';
import { AXIS_CSS, fmtMm } from '../core/Constants.js';
import { v3, buildPlaneBasis, computePolygonPlane3D } from '../core/GeomMath.js';
import { SolidEntity } from '../core/SceneModel.js';
import { VcbController } from '../core/VcbController.js';

export class LineTool extends BaseTool {
  constructor(app) {
    super(app, 'line', 'Vẽ cạnh / Đa giác (Line)', 'L');
    this.cursor = 'crosshair';
    this.points = [];
    this.hoverSnap = null;
    this.lastMouse = null;
    this.shiftAxisLock = null;
    this.closingHover = false;
  }

  activate() {
    this._reset();
    this.app.vcb.setLabel('Chiều dài');
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
  }

  deactivate() {
    this._reset();
  }

  _reset() {
    this.points = [];
    this.hoverSnap = null;
    this.axisLock = null;
    this.shiftAxisLock = null;
    this.closingHover = false;
  }

  onCancel() {
    this._reset();
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
    this.app.viewport.render();
  }

  _effectiveLock() {
    return this.axisLock || this.shiftAxisLock || null;
  }

  _refreshSnap(mx, my) {
    this.lastMouse = { x: mx, y: my };
    const origin = this.points.length > 0 ? this.points[this.points.length - 1] : null;
    this.closingHover = false;

    // Ưu tiên hút khép vòng về điểm đầu tiên points[0] nếu đã có >= 3 đỉnh
    if (this.points.length >= 3) {
      const s0 = this.app.viewport.projectToScreen(this.points[0]);
      if (s0 && Math.hypot(s0.x - mx, s0.y - my) <= 15) {
        this.closingHover = true;
        this.hoverSnap = {
          point: [...this.points[0]],
          screen: s0,
          type: 'endpoint',
          alignedAxis: this._detectAxis(origin, this.points[0]),
          locked: false,
          label: 'Khép kín mặt (Close Loop)',
        };
        const d = v3.dist(origin, this.points[0]);
        this.app.vcb.setLiveValue(`${fmtMm(d)} mm`);
        this.app.viewport.render();
        return;
      }
    }

    this.hoverSnap = this.app.inference.snap(mx, my, {
      origin,
      axisLock: this._effectiveLock(),
    });

    if (origin && this.hoverSnap) {
      const d = v3.dist(origin, this.hoverSnap.point);
      this.app.vcb.setLiveValue(`${fmtMm(d)} mm`);
    }
    this.app.viewport.render();
  }

  _detectAxis(a, b) {
    const d = v3.sub(b, a);
    const len = v3.len(d);
    if (len < 1e-4) return null;
    if (Math.abs(d[0]) / len > 0.998) return 'x';
    if (Math.abs(d[1]) / len > 0.998) return 'y';
    if (Math.abs(d[2]) / len > 0.998) return 'z';
    return null;
  }

  onMouseMove(ev) {
    this._refreshSnap(ev.x, ev.y);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this._refreshSnap(ev.x, ev.y);
    if (!this.hoverSnap) return;

    this._addVertex(this.hoverSnap.point);
  }

  _addVertex(pt) {
    // Kiểm tra khép kín về điểm đầu
    if (this.points.length >= 3 && v3.dist(pt, this.points[0]) < 2.0) {
      this._tryClosePolygon();
      return;
    }

    // Tránh trùng điểm vừa click
    if (this.points.length > 0 && v3.dist(pt, this.points[this.points.length - 1]) < 0.5) {
      return;
    }

    this.points.push([...pt]);
    this.axisLock = null;
    this.shiftAxisLock = null;
    this._updateStatus();
    this.app.viewport.render();
  }

  _tryClosePolygon() {
    const plane = computePolygonPlane3D(this.points);
    if (!plane) {
      this.app.setStatus('Không thể tạo mặt (các đỉnh thẳng hàng hoặc diện tích bằng 0).');
      this._reset();
      this.app.viewport.render();
      return;
    }
    if (plane.maxDev > 3.0) {
      this.app.setStatus(`Các điểm chưa đồng phẳng (lệch ${fmtMm(plane.maxDev)} mm) — hãy khóa trục/bám cùng 1 mặt phẳng để tạo mặt kín!`);
      return;
    }

    const basis = buildPlaneBasis(plane.normal);
    const origin = plane.origin;
    const profile = this.points.map((p) => {
      const rel = v3.sub(p, origin);
      return [v3.dot(rel, basis.axisU), v3.dot(rel, basis.axisV)];
    });

    const count = this.app.model.solids.size + 1;
    const solid = new SolidEntity({
      name: `Da_Giac_${count}`,
      kind: 'carcass',
      materialKey: 'carcass',
      origin,
      axisU: basis.axisU,
      axisV: basis.axisV,
      axisN: basis.axisN,
      profile,
      depth: 0,
      tag: 'Untagged',
    });

    const model = this.app.model;
    const vCount = this.points.length;
    this.app.commands.execute({
      label: `Vẽ mặt đa giác ${vCount} đỉnh`,
      execute() {
        model.addSolid(solid);
        model.setSelection([solid.id]);
      },
      undo() {
        model.removeSolid(solid.id);
      },
    });

    this._reset();
    this.app.setStatus(`✔ Đã tạo mặt đa giác kín (${vCount} đỉnh) — Nhấn P để Push/Pull thành khối 3D Solid!`);
    this.app.viewport.render();
  }

  onKeyDown(e) {
    if (this.handleAxisLockKey(e)) {
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      this._updateStatus();
      return true;
    }

    if (e.key === 'Shift' && !e.repeat && this.points.length > 0 && this.hoverSnap && this.hoverSnap.alignedAxis) {
      this.shiftAxisLock = this.hoverSnap.alignedAxis;
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      return true;
    }

    // Backspace lùi lại 1 đỉnh vừa vẽ
    if (e.key === 'Backspace' && this.points.length > 0) {
      e.preventDefault();
      this.points.pop();
      this._updateStatus();
      this.app.viewport.render();
      return true;
    }

    return false;
  }

  onKeyUp(e) {
    if (e.key === 'Shift' && this.shiftAxisLock) {
      this.shiftAxisLock = null;
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      return true;
    }
    return false;
  }

  onVcbInput(rawText) {
    if (this.points.length === 0 || !this.hoverSnap) return false;
    const lenMm = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(lenMm) || Math.abs(lenMm) < 0.5) return false;

    const origin = this.points[this.points.length - 1];
    const dir = v3.sub(this.hoverSnap.point, origin);
    const curLen = v3.len(dir);
    if (curLen < 1e-4) return false;

    const nextPt = v3.add(origin, v3.scale(dir, lenMm / curLen));
    this.app.vcb.setLiveValue(`${fmtMm(Math.abs(lenMm))} mm`);
    this._addVertex(nextPt);
    return true;
  }

  _updateStatus() {
    const lock = this._effectiveLock();
    const lockTxt = lock ? ` • Khóa trục ${lock.toUpperCase()}` : '';
    if (this.points.length === 0) {
      this.app.setStatus('[Vẽ cạnh / Đa giác - L] Click điểm đầu tiên để bắt đầu vẽ (khép kín ≥ 3 đỉnh để tạo mặt phẳng 2D).');
    } else {
      this.app.setStatus(`[Vẽ cạnh - L | Đã có ${this.points.length} đỉnh${lockTxt}] Click đỉnh tiếp theo hoặc gõ số mm + Enter | →/←/↑ khóa trục | Backspace lùi 1 đỉnh | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    // 1. Vẽ các cạnh đã chốt
    if (this.points.length >= 2) {
      ctx.save();
      ctx.lineWidth = 2.2;
      for (let i = 0; i < this.points.length - 1; i++) {
        const s1 = this.app.viewport.projectToScreen(this.points[i]);
        const s2 = this.app.viewport.projectToScreen(this.points[i + 1]);
        if (!s1 || !s2) continue;
        const ax = this._detectAxis(this.points[i], this.points[i + 1]);
        ctx.strokeStyle = AXIS_CSS[ax] || '#0f172a';
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Vẽ các điểm đỉnh đã chốt (điểm đầu to hơn để dễ nhắm khép vòng)
    for (let i = 0; i < this.points.length; i++) {
      const sp = this.app.viewport.projectToScreen(this.points[i]);
      if (!sp) continue;
      ctx.save();
      ctx.fillStyle = i === 0 ? '#16a34a' : '#0f172a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, i === 0 ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3. Vẽ đoạn đang kéo từ đỉnh cuối -> trỏ chuột
    if (this.points.length > 0 && this.hoverSnap) {
      const origin = this.points[this.points.length - 1];
      const s1 = this.app.viewport.projectToScreen(origin);
      const s2 = this.app.viewport.projectToScreen(this.hoverSnap.point);
      if (s1 && s2) {
        const col = AXIS_CSS[this.hoverSnap.alignedAxis] || '#0f172a';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = this._effectiveLock() ? 2.8 : 2;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();

        // Tô nhẹ vùng đa giác dự kiến nếu đang hover vào điểm khép vòng
        if (this.closingHover && this.points.length >= 3) {
          const polyPts = this.points.map((p) => this.app.viewport.projectToScreen(p));
          if (polyPts.every(Boolean)) {
            ctx.fillStyle = 'rgba(22, 163, 74, 0.18)';
            ctx.beginPath();
            ctx.moveTo(polyPts[0].x, polyPts[0].y);
            for (let i = 1; i < polyPts.length; i++) ctx.lineTo(polyPts[i].x, polyPts[i].y);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Nhãn độ dài đoạn đang vẽ
        const d = v3.dist(origin, this.hoverSnap.point);
        if (d > 1) {
          const mx = (s1.x + s2.x) * 0.5;
          const my = (s1.y + s2.y) * 0.5;
          const lbl = `${fmtMm(d)} mm`;
          ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
          const tw = ctx.measureText(lbl).width + 10;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.beginPath();
          ctx.roundRect(mx - tw / 2, my - 22, tw, 18, 4);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(lbl, mx - tw / 2 + 5, my - 9);
        }
        ctx.restore();
      }
    }

    if (this.hoverSnap) {
      this.app.inference.drawSnapMarker(ctx, this.hoverSnap);
    }
  }
}
