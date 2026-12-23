// Công cụ Push/Pull (PushPullTool — Phím P) Giai đoạn 3:
// - Đẩy Mặt 2D thành khối 3D Solid hoặc chỉnh kích thước 6+ mặt khối
// - TỰ ĐỘNG KHOÉT RÃNH / ĐỤC LỖ XUYÊN TẤM / CẮT KHUYẾT GÓC BẰNG WASM SOLIDKERNEL:
//   Khi vẽ Mặt 2D (Rect / Line / Offset) ngay trên bề mặt một khối 3D rồi đẩy NGƯỢC VÀO TRONG khối đó -> tự cắt Boolean 100% Manifold Solid!
// - Tự động đồng bộ tới mọi bản sao Component nếu khối được sửa là Component!

import { BaseTool } from './BaseTool.js';
import { fmtMm, tagNameFor } from '../core/Constants.js';
import { v3, polygonSignedArea2D, intersectLines2D } from '../core/GeomMath.js';
import { VcbController } from '../core/VcbController.js';
import { solidKernel } from '../engine/SolidKernel.js';

export class PushPullTool extends BaseTool {
  constructor(app) {
    super(app, 'pushpull', 'Đẩy / Kéo & Khoét khối (Push/Pull)', 'P');
    this.cursor = 'ns-resize';
    this.hoverFace = null;
    this.activeDrag = null;
    this.lastDistance = 17.5;
    this.lastCommit = null;
    this._lastClickTime = 0;
    this._lastClickKey = '';
  }

  activate() {
    this.hoverFace = null;
    this.activeDrag = null;
    this.app.vcb.setLabel('Khoảng đẩy');
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
  }

  deactivate() {
    if (this.activeDrag) this._abortDrag();
    this.hoverFace = null;
  }

  onCancel() {
    if (this.activeDrag) {
      this._abortDrag();
      this.app.vcb.setLiveValue('0 mm');
      this._updateStatus();
    }
  }

  _abortDrag() {
    if (!this.activeDrag) return;
    const { solid, beforeSnap } = this.activeDrag;
    solid.restoreGeometry(beforeSnap);
    this.app.model.notifyGeometryChanged([solid.id]);
    this.activeDrag = null;
    this.app.viewport.render();
  }

  _pickFace(mx, my) {
    const hit = this.app.viewport.raycastSolids(mx, my);
    if (!hit) return null;
    const solid = this.app.model.solids.get(hit.solidId);
    if (!solid) return null;
    const face = solid.findFaceFromHit(hit.point, hit.normal);
    if (!face) return null;
    return { solid, face, hitPoint: hit.point };
  }

  /**
   * Kiểm tra xem Mặt 2D `faceSolid` có đang nằm áp sát trên bề mặt của một Khối 3D Solid nào không.
   * Trả về { hostSolid, inwardSign: +1 | -1 } (inwardSign là dấu dọc theo faceSolid.axisN hướng ĐI VÀO trong hostSolid!)
   */
  _findHostSolidFor2DFace(faceSolid) {
    if (!faceSolid || !faceSolid.isFace2D()) return null;

    // Tâm 3D của mặt 2D
    let su = 0, sv = 0;
    for (const [u, v] of faceSolid.profile) { su += u; sv += v; }
    const center2D = faceSolid.toWorld(su / faceSolid.profile.length, sv / faceSolid.profile.length, 0);

    const candidates = [];
    const hintId = faceSolid.attributes && faceSolid.attributes.hostSolidId;
    if (hintId && this.app.model.solids.has(hintId)) {
      candidates.push(this.app.model.solids.get(hintId));
    }
    for (const s of this.app.model.getVisibleSolids()) {
      if (s.id === faceSolid.id || s.isFace2D()) continue;
      if (s.id !== hintId) candidates.push(s);
    }

    const n = faceSolid.axisN;
    for (const host of candidates) {
      // Kiểm tra tâm mặt 2D có nằm sát trong/trên bounding box của host không (dung sai 2mm)
      const b = host.bounds;
      if (
        center2D[0] < b.min[0] - 2 || center2D[0] > b.max[0] + 2 ||
        center2D[1] < b.min[1] - 2 || center2D[1] > b.max[1] + 2 ||
        center2D[2] < b.min[2] - 2 || center2D[2] > b.max[2] + 2
      ) {
        continue;
      }

      // Xác định hướng đi vào trong thân hostSolid: so sánh vector (hostCenter - center2D) với axisN
      const hostCenter = host.getCenter();
      const dot = v3.dot(v3.sub(hostCenter, center2D), n);
      if (Math.abs(dot) < 1.0) continue;
      const inwardSign = dot > 0 ? 1 : -1;
      return { hostSolid: host, inwardSign };
    }
    return null;
  }

  onMouseMove(ev) {
    if (!this.activeDrag) {
      this.hoverFace = this._pickFace(ev.x, ev.y);
      this.app.viewport.render();
      return;
    }

    const drag = this.activeDrag;
    const dist = this._computeDragDistance(ev.x, ev.y, drag);
    drag.currentDist = dist;

    // Kiểm tra đang ở chế độ KHOÉT VÀO TRONG khối chủ hay ĐÙN LỒI RA NGOÀI
    drag.isCarving = !!(drag.hostInfo && solidKernel.isReady() && (dist * drag.hostInfo.inwardSign > 0.3));

    if (drag.isCarving) {
      // Khi đang kéo khoét vào trong -> giữ mặt 2D nguyên tại chỗ, vẽ khung khối dao cắt đỏ/cam trên overlay!
      drag.solid.restoreGeometry(drag.beforeSnap);
      this.app.viewport.render();
      this.app.vcb.setLiveValue(`Khoét ${fmtMm(Math.abs(dist))} mm`);
    } else {
      this._applyPushPull(drag.solid, drag.beforeSnap, drag.face, dist, false);
      this.app.model.notifyGeometryChanged([drag.solid.id]);
      this.app.vcb.setLiveValue(`${fmtMm(dist)} mm`);
    }
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;

    if (!this.activeDrag) {
      const picked = this._pickFace(ev.x, ev.y);
      if (!picked) return;

      // Double-click lặp lại khoảng Push/Pull gần nhất
      const now = performance.now();
      const key = `${picked.solid.id}:${picked.face.kind}:${picked.face.edgeIndex ?? ''}`;
      if (now - this._lastClickTime < 340 && key === this._lastClickKey && Math.abs(this.lastDistance) >= 0.5) {
        this._lastClickTime = 0;
        const beforeSnap = picked.solid.snapshotGeometry();
        const hostInfo = this._findHostSolidFor2DFace(picked.solid);
        if (hostInfo && solidKernel.isReady() && (this.lastDistance * hostInfo.inwardSign > 0.3)) {
          this._commitCarve(hostInfo.hostSolid, picked.solid, this.lastDistance);
        } else {
          this._commitPushPull(picked.solid, beforeSnap, picked.face, this.lastDistance);
        }
        return;
      }
      this._lastClickTime = now;
      this._lastClickKey = key;

      const beforeSnap = picked.solid.snapshotGeometry();
      const hostInfo = this._findHostSolidFor2DFace(picked.solid);
      this.activeDrag = {
        solid: picked.solid,
        face: picked.face,
        beforeSnap,
        originPt: [...picked.hitPoint],
        currentDist: 0,
        refSnap: null,
        hostInfo,
        isCarving: false,
      };
      this.lastCommit = null;
      this.app.model.setSelection([picked.solid.id], []);
      this._updateStatus();
      this.app.viewport.render();
    } else {
      const drag = this.activeDrag;
      const dist = drag.currentDist;
      this.activeDrag = null;

      if (Math.abs(dist) < 0.2) {
        drag.solid.restoreGeometry(drag.beforeSnap);
        this.app.model.notifyGeometryChanged([drag.solid.id]);
        this._updateStatus();
        return;
      }

      if (drag.isCarving && drag.hostInfo) {
        drag.solid.restoreGeometry(drag.beforeSnap);
        this._commitCarve(drag.hostInfo.hostSolid, drag.solid, dist);
      } else {
        this._commitPushPull(drag.solid, drag.beforeSnap, drag.face, dist);
      }
    }
  }

  onVcbInput(rawText) {
    const val = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(val) || Math.abs(val) < 0.2) return false;

    if (this.activeDrag) {
      const drag = this.activeDrag;
      this.activeDrag = null;
      const signed = (val > 0 && drag.currentDist < -0.5) ? -val : val;
      const willCarve = !!(drag.hostInfo && solidKernel.isReady() && (signed * drag.hostInfo.inwardSign > 0.3));

      if (willCarve) {
        drag.solid.restoreGeometry(drag.beforeSnap);
        this._commitCarve(drag.hostInfo.hostSolid, drag.solid, signed);
      } else {
        this._commitPushPull(drag.solid, drag.beforeSnap, drag.face, signed);
      }
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(signed))} mm`);
      return true;
    }

    if (this.lastCommit && this.lastCommit.type === 'push' && this.app.model.solids.has(this.lastCommit.solid.id)) {
      const { solid, beforeSnap, face, lastSigned } = this.lastCommit;
      const signed = (val > 0 && lastSigned < 0) ? -val : val;
      this._commitPushPull(solid, beforeSnap, face, signed);
      this.app.vcb.setLiveValue(`${fmtMm(signed)} mm`);
      return true;
    }

    return false;
  }

  /**
   * Thực thi Boolean Khoét rãnh / Đục lỗ xuyên tấm trực tiếp trên hostSolid bằng WASM manifold-3d!
   */
  _commitCarve(hostSolid, faceSolid, signedDist) {
    try {
      const res = solidKernel.carveFaceIntoSolid(hostSolid, faceSolid, signedDist);
      if (!res || res.empty) {
        this.app.setStatus('Khối bị cắt rỗng hoàn toàn — thao tác khoét đã được hủy.');
        return;
      }

      const hostBefore = hostSolid.snapshotGeometry();
      const faceClone = faceSolid.clone(false);
      const siblings = this.app.model.getComponentSiblings(hostSolid);
      const sibBefores = siblings.map((s) => s.snapshotGeometry());

      hostSolid.setMeshGeometry(res.meshData);
      const hostAfter = hostSolid.snapshotGeometry();
      this.app.model.syncComponentFrom(hostSolid);
      const sibAfters = siblings.map((s) => s.snapshotGeometry());

      const model = this.app.model;
      this.lastDistance = signedDist;
      this.lastCommit = { type: 'carve' };

      this.app.commands.execute({
        label: `Khoét / Đục ${hostSolid.name} (sâu ${fmtMm(Math.abs(signedDist))} mm)`,
        execute() {
          hostSolid.restoreGeometry(hostAfter);
          siblings.forEach((s, i) => s.restoreGeometry(sibAfters[i]));
          model.removeSolid(faceClone.id, true);
          model.setSelection([hostSolid.id], []);
          model.emit('change', { reason: 'boolean_carve' });
        },
        undo() {
          hostSolid.restoreGeometry(hostBefore);
          siblings.forEach((s, i) => s.restoreGeometry(sibBefores[i]));
          model.addSolid(faceClone.clone(false), true);
          model.setSelection([faceClone.id], []);
          model.emit('change', { reason: 'boolean_carve_undo' });
        },
      });

      const compNote = siblings.length > 0 ? ` (+ đồng bộ ${siblings.length} bản Component)` : '';
      this.app.setStatus(`✔ Đã khoét/đục sạch trên ${hostSolid.name} sâu ${fmtMm(Math.abs(signedDist))} mm — 100% Solid Manifold${compNote}! (Ctrl+Z hoàn tác)`);
    } catch (err) {
      this.app.setStatus(`Lỗi khoét Solid WASM: ${err.message}`);
    }
  }

  _computeDragDistance(mx, my, drag) {
    const n = drag.face.normal;
    const ignoreIds = drag.solid ? new Set([drag.solid.id]) : null;
    const snap = this.app.inference.snap(mx, my, { origin: drag.originPt, ignoreIds });
    if (snap && (snap.type === 'endpoint' || snap.type === 'midpoint' || snap.type === 'center' || snap.type === 'edge' || snap.type === 'face' || snap.type === 'origin' || snap.type === 'guide')) {
      drag.refSnap = snap;
      const rel = v3.sub(snap.point, drag.face.points[0]);
      return v3.dot(rel, n);
    }
    drag.refSnap = null;

    const ray = this.app.viewport.getRayFromPixel(mx, my);
    const p1 = [ray.origin.x, ray.origin.y, ray.origin.z];
    const d1 = [ray.direction.x, ray.direction.y, ray.direction.z];
    const p2 = drag.originPt;
    const d2 = n;

    const r = v3.sub(p1, p2);
    const a = v3.dot(d1, d1);
    const e = v3.dot(d2, d2);
    const b = v3.dot(d1, d2);
    const c = v3.dot(d1, r);
    const f = v3.dot(d2, r);
    const denom = a * e - b * b;
    if (Math.abs(denom) < 1e-6) return drag.currentDist || 0;
    return (a * f - b * c) / denom;
  }

  _applyPushPull(solid, beforeSnap, face, dist, finalize) {
    solid.restoreGeometry(beforeSnap);

    if (face.kind === 'face2d') {
      const absD = Math.max(0.5, Math.abs(dist));
      if (dist >= 0) {
        solid.depth = absD;
      } else {
        solid.origin = v3.add(beforeSnap.origin, v3.scale(solid.axisN, -absD));
        solid.depth = absD;
      }
      solid.refreshBounds();
      if (finalize) {
        if (solid.name.startsWith('Mat_2D_') || solid.name.startsWith('Da_Giac_') || solid.name.startsWith('Offset_2D_')) {
          solid.name = solid.name.replace(/^(Mat_2D_|Da_Giac_|Offset_2D_)/, 'Tam_Van_');
        }
        solid.tag = solid.tag || 'Untagged';
      }
      return true;
    }

    if (face.kind === 'top') {
      solid.depth = Math.max(1.0, beforeSnap.depth + dist);
      solid.refreshBounds();
      return true;
    }

    if (face.kind === 'bottom') {
      const nextDepth = Math.max(1.0, beforeSnap.depth + dist);
      const actualDelta = nextDepth - beforeSnap.depth;
      solid.origin = v3.add(beforeSnap.origin, v3.scale(solid.axisN, -actualDelta));
      solid.depth = nextDepth;
      solid.refreshBounds();
      return true;
    }

    if (face.kind === 'side') {
      const poly = beforeSnap.profile.map((p) => [p[0], p[1]]);
      const n = poly.length;
      const i = face.edgeIndex;
      const j = (i + 1) % n;
      const prev = (i - 1 + n) % n;
      const next = (j + 1) % n;
      const [nu, nv] = face.localNormal2D;

      const pi = poly[i];
      const pj = poly[j];
      const dEdge = [pj[0] - pi[0], pj[1] - pi[1]];
      const shiftedPt = [pi[0] + nu * dist, pi[1] + nv * dist];

      const dPrev = [pi[0] - poly[prev][0], pi[1] - poly[prev][1]];
      const dNext = [poly[next][0] - pj[0], poly[next][1] - pj[1]];

      const newPi = intersectLines2D(shiftedPt, dEdge, poly[prev], dPrev) || [pi[0] + nu * dist, pi[1] + nv * dist];
      const newPj = intersectLines2D(shiftedPt, dEdge, pj, dNext) || [pj[0] + nu * dist, pj[1] + nv * dist];

      poly[i] = newPi;
      poly[j] = newPj;

      if (polygonSignedArea2D(poly) > 1.0) {
        solid.profile = poly;
        solid.refreshBounds();
        return true;
      }
      return false;
    }

    return false;
  }

  _commitPushPull(solid, beforeSnap, face, dist) {
    const beforeName = solid.name;
    const siblings = this.app.model.getComponentSiblings(solid);
    const sibBefores = siblings.map((s) => s.snapshotGeometry());

    this._applyPushPull(solid, beforeSnap, face, dist, true);
    const afterSnap = solid.snapshotGeometry();
    const afterName = solid.name;
    this.app.model.syncComponentFrom(solid);
    const sibAfters = siblings.map((s) => s.snapshotGeometry());

    const model = this.app.model;
    this.lastDistance = dist;
    this.lastCommit = { type: 'push', solid, beforeSnap, face, lastSigned: dist };

    this.app.commands.execute({
      label: `Push/Pull ${solid.name} (${fmtMm(dist)} mm)`,
      execute() {
        solid.restoreGeometry(afterSnap);
        solid.name = afterName;
        siblings.forEach((s, i) => s.restoreGeometry(sibAfters[i]));
        model.notifyGeometryChanged([solid.id, ...siblings.map((s) => s.id)]);
      },
      undo() {
        solid.restoreGeometry(beforeSnap);
        solid.name = beforeName;
        siblings.forEach((s, i) => s.restoreGeometry(sibBefores[i]));
        model.notifyGeometryChanged([solid.id, ...siblings.map((s) => s.id)]);
      },
    });

    const [dx, dy, dz] = solid.getLocalSize();
    const compNote = siblings.length > 0 ? ` (+ đồng bộ ${siblings.length} bản Component)` : '';
    this.app.setStatus(`✔ Push/Pull ${fmtMm(dist)} mm → ${solid.name} (${fmtMm(dx)} × ${fmtMm(dy)} × ${fmtMm(dz)} mm)${compNote}.`);
  }

  _updateStatus() {
    if (!this.activeDrag) {
      this.app.setStatus(`[Push/Pull - P] Rê & click mặt phẳng để đùn khối | Vẽ Rect/Offset lên mặt khối rồi đẩy NGƯỢC VÀO TRONG để KHOÉT RÃNH / ĐỤC LỖ!`);
    } else if (this.activeDrag.hostInfo) {
      this.app.setStatus('[Push/Pull - P] Kéo ra ngoài = Đùn thêm khối | Đẩy NGƯỢC VÀO TRONG khối = Khoét rãnh / Đục lỗ xuyên tấm (gõ độ sâu mm + Enter)!');
    } else {
      this.app.setStatus('[Push/Pull - P] Kéo chuột hoặc gõ số mm + Enter vào VCB | Esc hủy.');
    }
  }

  drawOverlay(ctx) {
    if (!this.activeDrag && this.hoverFace) {
      const pts = this.hoverFace.face.points.map((p) => this.app.viewport.projectToScreen(p));
      if (pts.every(Boolean) && pts.length >= 3) {
        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.22)';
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

    if (this.activeDrag) {
      const drag = this.activeDrag;
      const pEnd = v3.add(drag.originPt, v3.scale(drag.face.normal, drag.currentDist));
      const s1 = this.app.viewport.projectToScreen(drag.originPt);
      const s2 = this.app.viewport.projectToScreen(pEnd);

      // Khi đang ở chế độ KHOÉT VÀO KHỐI -> vẽ khung 3D khối cắt màu cam/đỏ cực trực quan!
      if (drag.isCarving && drag.solid.profile) {
        const basePts = drag.solid.profile.map(([u, v]) => drag.solid.toWorld(u, v, 0));
        const endPts = drag.solid.profile.map(([u, v]) => drag.solid.toWorld(u, v, drag.currentDist));
        const sBase = basePts.map((p) => this.app.viewport.projectToScreen(p));
        const sEnd = endPts.map((p) => this.app.viewport.projectToScreen(p));
        if (sBase.every(Boolean) && sEnd.every(Boolean)) {
          ctx.save();
          ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(sBase[0].x, sBase[0].y);
          for (let i = 1; i < sBase.length; i++) ctx.lineTo(sBase[i].x, sBase[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(sEnd[0].x, sEnd[0].y);
          for (let i = 1; i < sEnd.length; i++) ctx.lineTo(sEnd[i].x, sEnd[i].y);
          ctx.closePath();
          ctx.stroke();
          for (let i = 0; i < sBase.length; i++) {
            ctx.beginPath();
            ctx.moveTo(sBase[i].x, sBase[i].y);
            ctx.lineTo(sEnd[i].x, sEnd[i].y);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (s1 && s2) {
        ctx.save();
        ctx.strokeStyle = drag.isCarving ? '#dc2626' : '#2563eb';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const lbl = drag.isCarving
          ? `Khoét sâu: ${fmtMm(Math.abs(drag.currentDist))} mm`
          : `${fmtMm(drag.currentDist)} mm`;
        ctx.font = '600 11.5px "Segoe UI", sans-serif';
        const tw = ctx.measureText(lbl).width + 10;
        ctx.fillStyle = drag.isCarving ? '#fef2f2' : '#fffbeb';
        ctx.strokeStyle = drag.isCarving ? '#dc2626' : '#475569';
        ctx.lineWidth = 1;
        ctx.fillRect(s2.x + 10, s2.y - 10, tw, 20);
        ctx.strokeRect(s2.x + 10, s2.y - 10, tw, 20);
        ctx.fillStyle = drag.isCarving ? '#991b1b' : '#0f172a';
        ctx.fillText(lbl, s2.x + 15, s2.y + 4);
        ctx.restore();
      }

      if (drag.refSnap) {
        this.app.inference.drawSnapMarker(ctx, drag.refSnap);
      }
    }
  }
}
