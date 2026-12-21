// Công cụ Vẽ Hình Chữ Nhật (RectangleTool — Phím R) chuẩn SketchUp:
// - Tự bám theo mặt phẳng đang rê chuột (mặt sàn XY hoặc mặt đứng/nghiêng của khối có sẵn)
// - Phím mũi tên khóa mặt phẳng vẽ: ↑ (XY Lam), → (YZ Đỏ), ← (XZ Lục), ↓ (Tự động)
// - Hỗ trợ gõ VCB trực tiếp: "800,600" + Enter (cả lúc đang kéo LẪN ngay sau khi click xong!)
// - Mặc định tạo Mặt phẳng 2D (sẵn sàng Push/Pull với phím P); nhấn Ctrl để chuyển nhanh sang Tạo tấm 17.5mm

import { BaseTool } from './BaseTool.js';
import { AXIS_CSS, fmtMm, tagNameFor } from '../core/Constants.js';
import { v3, buildPlaneBasis } from '../core/GeomMath.js';
import { SolidEntity } from '../core/SceneModel.js';
import { VcbController } from '../core/VcbController.js';

const PLANE_NORMALS = {
  z: [0, 0, 1], // ↑ Mặt ngang XY (Lam)
  x: [1, 0, 0], // → Mặt đứng YZ (Đỏ)
  y: [0, 1, 0], // ← Mặt đứng XZ (Lục)
};

export class RectangleTool extends BaseTool {
  constructor(app) {
    super(app, 'rect', 'Hình chữ nhật (Rect)', 'R');
    this.cursor = 'crosshair';
    this.quickPanelMode = false; // false = Mặt 2D chuẩn SketchUp | true = Tạo nhanh tấm 17.5mm
    this.quickThickness = 17.5;
    this._resetState();
    this.lastCreated = null; // Cho phép gõ VCB ngay sau khi vẽ xong để chỉnh lại kích thước!
  }

  _resetState() {
    this.p1 = null;
    this.planeNormal = [0, 0, 1];
    this.basis = buildPlaneBasis([0, 0, 1]);
    this.planeLock = null; // 'x' | 'y' | 'z' | null
    this.hoverSnap = null;
    this.curDu = 0;
    this.curDv = 0;
    this.lastMouse = null;
  }

  activate() {
    this._resetState();
    this.lastCreated = null;
    this.app.vcb.setLabel('Kích thước');
    this.app.vcb.setLiveValue('0, 0 mm');
    this._updateStatus();
  }

  deactivate() {
    this._resetState();
    this.lastCreated = null;
  }

  onCancel() {
    this._resetState();
    this.app.vcb.setLiveValue('0, 0 mm');
    this._updateStatus();
    this.app.viewport.render();
  }

  _detectPlaneNormal(snap) {
    if (this.planeLock && PLANE_NORMALS[this.planeLock]) {
      return PLANE_NORMALS[this.planeLock];
    }
    if (snap && snap.normal) {
      return v3.norm(snap.normal);
    }
    return [0, 0, 1];
  }

  _projectToActivePlane(mx, my, snap) {
    // Nếu đang bắt vào điểm thật trên không gian, chiếu vuông góc lên mặt phẳng vẽ
    if (snap && snap.type !== 'ground') {
      const rel = v3.sub(snap.point, this.p1);
      const distN = v3.dot(rel, this.basis.axisN);
      return v3.sub(snap.point, v3.scale(this.basis.axisN, distN));
    }
    const rayHit = this.app.viewport.raycastPlane(mx, my, this.basis.axisN, this.p1);
    return rayHit || (snap ? snap.point : this.p1);
  }

  _refreshHover(mx, my) {
    this.lastMouse = { x: mx, y: my };
    this.hoverSnap = this.app.inference.snap(mx, my, { origin: this.p1 });

    if (!this.p1) {
      this.planeNormal = this._detectPlaneNormal(this.hoverSnap);
      this.basis = buildPlaneBasis(this.planeNormal);
    } else if (this.hoverSnap) {
      const pt = this._projectToActivePlane(mx, my, this.hoverSnap);
      const rel = v3.sub(pt, this.p1);
      this.curDu = v3.dot(rel, this.basis.axisU);
      this.curDv = v3.dot(rel, this.basis.axisV);
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(this.curDu))}, ${fmtMm(Math.abs(this.curDv))} mm`);
    }
    this.app.viewport.render();
  }

  onMouseMove(ev) {
    this._refreshHover(ev.x, ev.y);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this._refreshHover(ev.x, ev.y);
    if (!this.hoverSnap) return;

    if (!this.p1) {
      this.p1 = [...this.hoverSnap.point];
      this.hostSolidId = (this.hoverSnap.solidId && !this.app.model.solids.get(this.hoverSnap.solidId)?.isFace2D())
        ? this.hoverSnap.solidId
        : null;
      this.planeNormal = this._detectPlaneNormal(this.hoverSnap);
      this.basis = buildPlaneBasis(this.planeNormal);
      this.curDu = 0;
      this.curDv = 0;
      this.lastCreated = null;
      this._updateStatus();
      this.app.viewport.render();
    } else {
      if (Math.abs(this.curDu) < 1 || Math.abs(this.curDv) < 1) {
        this.app.setStatus('Hình chữ nhật quá nhỏ (cần ≥ 1 mm mỗi cạnh).');
        return;
      }
      this._commitRectangle(this.p1, this.basis, this.curDu, this.curDv);
      this._resetState();
      this.app.viewport.render();
    }
  }

  onKeyDown(e) {
    // Khóa mặt phẳng vẽ bằng phím mũi tên giống SketchUp: ↑ XY, → YZ, ← XZ, ↓ Tự động
    let lock = undefined;
    if (e.key === 'ArrowUp') lock = 'z';
    else if (e.key === 'ArrowRight') lock = 'x';
    else if (e.key === 'ArrowLeft') lock = 'y';
    else if (e.key === 'ArrowDown') lock = null;

    if (lock !== undefined) {
      e.preventDefault();
      this.planeLock = (this.planeLock === lock) ? null : lock;
      if (this.planeLock && PLANE_NORMALS[this.planeLock]) {
        this.planeNormal = PLANE_NORMALS[this.planeLock];
        this.basis = buildPlaneBasis(this.planeNormal);
      }
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this._updateStatus();
      return true;
    }

    // Nhấn Ctrl bật/tắt chế độ tạo nhanh tấm ván 17.5mm hay mặt phẳng 2D
    if (e.key === 'Control' && !e.repeat) {
      this.quickPanelMode = !this.quickPanelMode;
      this._updateStatus();
      this.app.viewport.render();
      return true;
    }

    return false;
  }

  onVcbInput(rawText) {
    const pair = VcbController.parsePairMm(rawText);
    if (!pair) return false;
    const [wRaw, hRaw] = pair;
    if (Math.abs(wRaw) < 1 || Math.abs(hRaw) < 1) return false;

    // Trường hợp 1: Đang kéo điểm 2 -> chốt ngay với kích thước nhập
    if (this.p1) {
      const signU = this.curDu < 0 ? -1 : 1;
      const signV = this.curDv < 0 ? -1 : 1;
      const du = wRaw > 0 ? wRaw * signU : wRaw;
      const dv = hRaw > 0 ? hRaw * signV : hRaw;
      this._commitRectangle(this.p1, this.basis, du, dv);
      this._resetState();
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(du))}, ${fmtMm(Math.abs(dv))} mm`);
      this.app.viewport.render();
      return true;
    }

    // Trường hợp 2: Vừa vẽ xong -> gõ VCB để cập nhật lại kích thước hình vừa tạo!
    if (this.lastCreated && this.app.model.solids.has(this.lastCreated.solid.id)) {
      const { solid, signU, signV, p1, basis } = this.lastCreated;
      const du = wRaw > 0 ? wRaw * signU : wRaw;
      const dv = hRaw > 0 ? hRaw * signV : hRaw;
      const before = solid.snapshotGeometry();
      const updated = this._buildRectGeometry(p1, basis, du, dv);
      const model = this.app.model;
      this.app.commands.execute({
        label: `Chỉnh kích thước ${fmtMm(Math.abs(du))}×${fmtMm(Math.abs(dv))} mm`,
        execute() {
          solid.origin = [...updated.origin];
          solid.profile = updated.profile.map((p) => [p[0], p[1]]);
          solid.refreshBounds();
          model.notifyGeometryChanged([solid.id]);
        },
        undo() {
          solid.restoreGeometry(before);
          model.notifyGeometryChanged([solid.id]);
        },
      });
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(du))}, ${fmtMm(Math.abs(dv))} mm`);
      this.app.setStatus(`Đã cập nhật hình chữ nhật: ${fmtMm(Math.abs(du))} × ${fmtMm(Math.abs(dv))} mm.`);
      return true;
    }

    return false;
  }

  _buildRectGeometry(p1, basis, du, dv) {
    const u0 = Math.min(0, du), u1 = Math.max(0, du);
    const v0 = Math.min(0, dv), v1 = Math.max(0, dv);
    const origin = v3.add(v3.add(p1, v3.scale(basis.axisU, u0)), v3.scale(basis.axisV, v0));
    const w = u1 - u0;
    const h = v1 - v0;
    return {
      origin,
      profile: [[0, 0], [w, 0], [w, h], [0, h]],
      w,
      h,
    };
  }

  _commitRectangle(p1, basis, du, dv) {
    const g = this._buildRectGeometry(p1, basis, du, dv);
    const depth = this.quickPanelMode ? this.quickThickness : 0;
    const count = this.app.model.solids.size + 1;
    const solid = new SolidEntity({
      name: depth > 0 ? `Tam_Van_${count}` : `Mat_2D_${count}`,
      kind: 'carcass',
      materialKey: 'carcass',
      origin: g.origin,
      axisU: basis.axisU,
      axisV: basis.axisV,
      axisN: basis.axisN,
      profile: g.profile,
      depth,
      tag: 'Untagged',
      attributes: (depth === 0 && this.hostSolidId) ? { hostSolidId: this.hostSolidId } : {},
    });

    const model = this.app.model;
    this.app.commands.execute({
      label: depth > 0
        ? `Tạo tấm ${fmtMm(g.w)}×${fmtMm(g.h)}×${fmtMm(depth)} mm`
        : `Vẽ mặt ${fmtMm(g.w)}×${fmtMm(g.h)} mm`,
      execute() {
        model.addSolid(solid);
        model.setSelection([solid.id]);
      },
      undo() {
        model.removeSolid(solid.id);
      },
    });

    this.lastCreated = {
      solid,
      p1: [...p1],
      basis: { axisU: [...basis.axisU], axisV: [...basis.axisV], axisN: [...basis.axisN] },
      signU: du < 0 ? -1 : 1,
      signV: dv < 0 ? -1 : 1,
    };
    this.app.setStatus(
      depth > 0
        ? `✔ Đã tạo tấm Solid ${fmtMm(g.w)} × ${fmtMm(g.h)} × ${fmtMm(depth)} mm (gõ W,D + Enter để sửa hoặc P để Push/Pull).`
        : `✔ Đã vẽ mặt 2D ${fmtMm(g.w)} × ${fmtMm(g.h)} mm — Nhấn P để Push/Pull thành khối 3D (hoặc gõ W,D + Enter để đổi kích thước).`
    );
  }

  _planeColor() {
    const n = this.basis.axisN;
    if (Math.abs(n[2]) > 0.95) return AXIS_CSS.z; // Lam (XY)
    if (Math.abs(n[0]) > 0.95) return AXIS_CSS.x; // Đỏ (YZ)
    if (Math.abs(n[1]) > 0.95) return AXIS_CSS.y; // Lục (XZ)
    return '#7c3aed';
  }

  _updateStatus() {
    const mode = this.quickPanelMode ? `TẠO TẤM NHANH ${this.quickThickness}mm` : 'MẶT 2D (nhấn P để đùn khối)';
    const lockTxt = this.planeLock ? ` • Khóa mặt phẳng ${this.planeLock.toUpperCase()}` : '';
    if (!this.p1) {
      this.app.setStatus(`[Hình chữ nhật - R | ${mode}${lockTxt}] Click góc 1 | ↑/→/← khóa mặt phẳng XY/YZ/XZ | Ctrl đổi chế độ tấm 17.5mm.`);
    } else {
      this.app.setStatus(`[Hình chữ nhật - R | ${mode}${lockTxt}] Kéo & click góc 2 hoặc gõ "Rộng,Sâu" + Enter (VD: 800,600) | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    // Khung preview hình chữ nhật khi đang kéo
    if (this.p1 && (Math.abs(this.curDu) > 0.5 || Math.abs(this.curDv) > 0.5)) {
      const b0 = this.p1;
      const b1 = v3.add(this.p1, v3.scale(this.basis.axisU, this.curDu));
      const b2 = v3.add(b1, v3.scale(this.basis.axisV, this.curDv));
      const b3 = v3.add(this.p1, v3.scale(this.basis.axisV, this.curDv));
      const pts = [b0, b1, b2, b3].map((p) => this.app.viewport.projectToScreen(p));

      if (pts.every(Boolean)) {
        const col = this._planeColor();
        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Đường chéo phụ kiểu SketchUp
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Nhãn kích thước ở tâm hình chữ nhật
        const cx = (pts[0].x + pts[2].x) * 0.5;
        const cy = (pts[0].y + pts[2].y) * 0.5;
        const lbl = `${fmtMm(Math.abs(this.curDu))} × ${fmtMm(Math.abs(this.curDv))} mm`;
        ctx.font = '700 11.5px "Segoe UI", system-ui, sans-serif';
        const tw = ctx.measureText(lbl).width + 12;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(cx - tw / 2, cy - 11, tw, 22, 4);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(lbl, cx - tw / 2 + 6, cy + 4);
        ctx.restore();
      }
    } else if (!this.p1 && this.hoverSnap && this.hoverSnap.screen) {
      // Ký hiệu ô vuông màu mặt phẳng cạnh con trỏ giống SketchUp
      const { x, y } = this.hoverSnap.screen;
      ctx.save();
      ctx.strokeStyle = this._planeColor();
      ctx.lineWidth = 1.8;
      ctx.strokeRect(x + 8, y + 8, 12, 9);
      ctx.restore();
    }

    if (this.hoverSnap) {
      this.app.inference.drawSnapMarker(ctx, this.hoverSnap);
    }
  }
}
