// Công cụ Tạo biên dạng song song (OffsetTool — Phím F) chuẩn SketchUp:
// - Rê chuột lên Mặt 2D hoặc bất kỳ mặt phẳng nào của khối 3D -> highlight biên dạng mặt
// - Click 1 & kéo vào trong / ra ngoài (hoặc gõ số mm + Enter vào VCB, VD: 60 Enter cho đố cánh pano 60mm)
// - Dùng C++ WASM CrossSection.offset (hỗ trợ cả đa giác lõm) -> sinh Mặt 2D đồng phẳng sẵn sàng nhấn P để khoét lõm / đục lỗ xuyên tấm!

import { BaseTool } from './BaseTool.js';
import { fmtMm } from '../core/Constants.js';
import { v3, buildPlaneBasis, ensureCCW2D } from '../core/GeomMath.js';
import { SolidEntity } from '../core/SceneModel.js';
import { VcbController } from '../core/VcbController.js';
import { solidKernel } from '../engine/SolidKernel.js';

export class OffsetTool extends BaseTool {
  constructor(app) {
    super(app, 'offset', 'Biên dạng song song (Offset)', 'F');
    this.cursor = 'crosshair';
    this.hoverFace = null; // { solid, face, origin, basis, profile2D, center3D }
    this.drag = null;      // { ...hoverFace, startDist, curDelta, previewPoly2D }
    this.lastCommit = null;
  }

  activate() {
    this.hoverFace = null;
    this.drag = null;
    this.lastCommit = null;
    this.app.vcb.setLabel('Khoảng Offset');
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
  }

  deactivate() {
    this.hoverFace = null;
    this.drag = null;
  }

  onCancel() {
    this.drag = null;
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
    this.app.viewport.render();
  }

  _pickFaceInfo(mx, my) {
    const hit = this.app.viewport.raycastSolids(mx, my);
    if (!hit) return null;
    const solid = this.app.model.solids.get(hit.solidId);
    if (!solid) return null;
    const face = solid.findFaceFromHit(hit.point, hit.normal);
    if (!face || !face.points || face.points.length < 3) return null;

    const basis = buildPlaneBasis(face.normal);
    const origin = [...face.points[0]];
    const rawPoly = face.points.map((p) => {
      const rel = v3.sub(p, origin);
      return [v3.dot(rel, basis.axisU), v3.dot(rel, basis.axisV)];
    });
    const profile2D = ensureCCW2D(rawPoly);

    // Tâm 2D & 3D của mặt để xác định kéo vào trong (âm) hay ra ngoài (dương)
    let su = 0, sv = 0;
    for (const [u, v] of profile2D) { su += u; sv += v; }
    const cu = su / profile2D.length;
    const cv = sv / profile2D.length;
    const center3D = v3.add(origin, v3.add(v3.scale(basis.axisU, cu), v3.scale(basis.axisV, cv)));

    return { solid, face, origin, basis, profile2D, center2D: [cu, cv], center3D };
  }

  // Tính khoảng cách có dấu từ điểm 2D (u, v) tới cạnh gần nhất của đa giác CCW (âm = nằm trong, dương = nằm ngoài)
  _signedEdgeDist2D(poly, pt) {
    let minAbs = Infinity;
    let inside = false;
    const n = poly.length;

    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > pt[1]) !== (yj > pt[1])) &&
        (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi);
      if (intersect) inside = !inside;

      const dx = xj - xi, dy = yj - yi;
      const len2 = dx * dx + dy * dy;
      let t = 0;
      if (len2 > 1e-9) {
        t = Math.max(0, Math.min(1, ((pt[0] - xi) * dx + (pt[1] - yi) * dy) / len2));
      }
      const px = xi + t * dx;
      const py = yi + t * dy;
      const d = Math.hypot(pt[0] - px, pt[1] - py);
      if (d < minAbs) minAbs = d;
    }

    return inside ? -minAbs : minAbs;
  }

  onMouseMove(ev) {
    if (!this.drag) {
      this.hoverFace = this._pickFaceInfo(ev.x, ev.y);
      this.app.viewport.render();
      return;
    }

    const d = this.drag;
    const planePt = this.app.viewport.raycastPlane(ev.x, ev.y, d.basis.axisN, d.origin);
    if (!planePt) return;

    const rel = v3.sub(planePt, d.origin);
    const pt2 = [v3.dot(rel, d.basis.axisU), v3.dot(rel, d.basis.axisV)];
    const delta = this._signedEdgeDist2D(d.profile2D, pt2);
    d.curDelta = delta;
    d.previewPoly2D = solidKernel.isReady() ? solidKernel.offsetPolygon2D(d.profile2D, delta) : null;
    this.app.vcb.setLiveValue(`${fmtMm(Math.abs(delta))} mm`);
    this.app.viewport.render();
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;

    if (!solidKernel.isReady()) {
      this.app.setStatus('Đang nạp nhân WASM SolidKernel, vui lòng thử lại sau 1 giây...');
      return;
    }

    if (!this.drag) {
      const info = this._pickFaceInfo(ev.x, ev.y);
      if (!info) return;
      this.drag = {
        ...info,
        curDelta: 0,
        previewPoly2D: null,
      };
      this.lastCommit = null;
      this._updateStatus();
      this.app.viewport.render();
    } else {
      const d = this.drag;
      this.drag = null;
      if (!d.previewPoly2D || Math.abs(d.curDelta) < 0.5) {
        this._updateStatus();
        this.app.viewport.render();
        return;
      }
      this._commitOffset(d, d.curDelta, d.previewPoly2D);
    }
  }

  onVcbInput(rawText) {
    if (!solidKernel.isReady()) return false;
    const val = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(val) || Math.abs(val) < 0.5) return false;

    if (this.drag) {
      const d = this.drag;
      // Mặc định kéo vào trong (delta âm) nếu người dùng đang rê phía trong hoặc nhập số dương
      const signed = (val > 0 && d.curDelta <= 0) ? -val : val;
      const poly = solidKernel.offsetPolygon2D(d.profile2D, signed);
      this.drag = null;
      if (!poly) {
        this.app.setStatus('Khoảng Offset quá lớn vượt qua tâm mặt!');
        this.app.viewport.render();
        return true;
      }
      this._commitOffset(d, signed, poly);
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(signed))} mm`);
      return true;
    }

    if (this.lastCommit && this.app.model.solids.has(this.lastCommit.createdSolid.id)) {
      const { createdSolid, info, lastSigned } = this.lastCommit;
      const signed = (val > 0 && lastSigned < 0) ? -val : val;
      const poly = solidKernel.offsetPolygon2D(info.profile2D, signed);
      if (!poly) {
        this.app.setStatus('Khoảng Offset quá lớn!');
        return true;
      }
      const before = createdSolid.snapshotGeometry();
      const model = this.app.model;
      this.app.commands.execute({
        label: `Chỉnh Offset ${fmtMm(Math.abs(signed))} mm`,
        execute() {
          createdSolid.profile = ensureCCW2D(poly);
          createdSolid.refreshBounds();
          model.notifyGeometryChanged([createdSolid.id]);
        },
        undo() {
          createdSolid.restoreGeometry(before);
          model.notifyGeometryChanged([createdSolid.id]);
        },
      });
      this.lastCommit.lastSigned = signed;
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(signed))} mm`);
      this.app.setStatus(`✔ Đã chỉnh Offset thành ${fmtMm(Math.abs(signed))} mm — Nhấn P để Push/Pull khoét lõm hoặc đục lỗ!`);
      return true;
    }

    return false;
  }

  _commitOffset(info, signedDelta, poly2D) {
    const count = this.app.model.solids.size + 1;
    const isOn3DSolid = !info.solid.isFace2D();
    const created = new SolidEntity({
      name: `Offset_2D_${count}`,
      kind: info.solid.kind,
      materialKey: 'default',
      origin: [...info.origin],
      axisU: [...info.basis.axisU],
      axisV: [...info.basis.axisV],
      axisN: [...info.basis.axisN],
      profile: poly2D,
      depth: 0,
      tag: 'Untagged',
      attributes: isOn3DSolid ? { hostSolidId: info.solid.id } : {},
    });

    const model = this.app.model;
    this.app.commands.execute({
      label: `Offset ${fmtMm(Math.abs(signedDelta))} mm`,
      execute() {
        model.addSolid(created);
        model.setSelection([created.id], []);
      },
      undo() {
        model.removeSolid(created.id);
      },
    });

    this.lastCommit = { createdSolid: created, info, lastSigned: signedDelta };
    this.app.setStatus(`✔ Đã tạo mặt Offset ${fmtMm(Math.abs(signedDelta))} mm — Nhấn P đẩy vào trong để KHOÉT LÕM / ĐỤC LỖ (hoặc gõ số + Enter để chỉnh lại)!`);
  }

  _updateStatus() {
    if (!this.drag) {
      this.app.setStatus('[Offset - F] Rê & click lên bất kỳ mặt phẳng nào để tạo biên dạng song song (VD: khung đố cánh 60mm).');
    } else {
      this.app.setStatus('[Offset - F] Kéo vào trong / ra ngoài rồi click, hoặc gõ khoảng cách mm + Enter (VD: 60) | Esc hủy.');
    }
  }

  drawOverlay(ctx) {
    // Highlight mặt đang hover
    if (!this.drag && this.hoverFace) {
      const pts = this.hoverFace.face.points.map((p) => this.app.viewport.projectToScreen(p));
      if (pts.every(Boolean)) {
        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Preview biên dạng Offset live
    if (this.drag && this.drag.previewPoly2D) {
      const d = this.drag;
      const worldPts = d.previewPoly2D.map(([u, v]) =>
        v3.add(d.origin, v3.add(v3.scale(d.basis.axisU, u), v3.scale(d.basis.axisV, v)))
      );
      const scrPts = worldPts.map((p) => this.app.viewport.projectToScreen(p));
      if (scrPts.every(Boolean) && scrPts.length >= 3) {
        ctx.save();
        ctx.fillStyle = d.curDelta < 0 ? 'rgba(234, 88, 12, 0.18)' : 'rgba(22, 163, 74, 0.16)';
        ctx.strokeStyle = d.curDelta < 0 ? '#ea580c' : '#16a34a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(scrPts[0].x, scrPts[0].y);
        for (let i = 1; i < scrPts.length; i++) ctx.lineTo(scrPts[i].x, scrPts[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Nhãn kem gọn kiểu SketchUp
        const cScr = this.app.viewport.projectToScreen(d.center3D);
        if (cScr) {
          const lbl = `Offset: ${fmtMm(Math.abs(d.curDelta))} mm`;
          ctx.font = '600 11.5px "Segoe UI", sans-serif';
          const tw = ctx.measureText(lbl).width + 10;
          ctx.fillStyle = '#fffbeb';
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1;
          ctx.fillRect(cScr.x - tw / 2, cScr.y - 10, tw, 20);
          ctx.strokeRect(cScr.x - tw / 2, cScr.y - 10, tw, 20);
          ctx.fillStyle = '#0f172a';
          ctx.fillText(lbl, cScr.x - tw / 2 + 5, cScr.y + 4);
        }
        ctx.restore();
      }
    }
  }
}
