// InferenceEngine: Bộ bắt điểm 3D & suy luận trục thông minh kiểu SketchUp
// - Bắt: Origin, Endpoint, Midpoint (kèm hướng cạnh), Guide Line/Point, On Edge (kèm hướng cạnh), On Face, Mặt sàn Z=0
// - Ưu tiên điểm gần camera (ndcZ) tránh hút nhầm góc khuất phía sau
// - Hỗ trợ khóa trục X/Y/Z bằng phím mũi tên (→, ←, ↑) hoặc Shift

import { AXIS_CSS, SNAP_STYLES } from '../core/Constants.js';
import { v3 } from '../core/GeomMath.js';

const AXIS_VECS = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

export class InferenceEngine {
  constructor(viewport, sceneModel) {
    this.viewport = viewport;
    this.model = sceneModel;
    this.nesting3d = null;
    this.snapRadiusPx = 11.5;
  }

  _effectiveSnapRadiusPx() {
    const isCoarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return isCoarse ? this.snapRadiusPx + 4.5 : this.snapRadiusPx;
  }

  _snapToClosestAxisRay(mx, my, origin, maxPx = 12) {
    let best = null;
    for (const axis of ['x', 'y', 'z']) {
      const vec = AXIS_VECS[axis];
      const pt = this._closestPointOnLineFromRay(mx, my, origin, vec);
      if (!pt) continue;
      const len = Math.hypot(pt[0] - origin[0], pt[1] - origin[1], pt[2] - origin[2]);
      if (len < 2) continue;
      const sp = this.viewport.projectToScreen(pt);
      if (!sp) continue;
      const distPx = Math.hypot(sp.x - mx, sp.y - my);
      if (distPx <= maxPx && (!best || distPx < best.distPx)) {
        best = { axis, pt, distPx };
      }
    }
    return best;
  }

  setNesting3D(nesting3d) {
    this.nesting3d = nesting3d || null;
  }

  /**
   * Tìm điểm bắt 3D tốt nhất tại tọa độ màn hình (mx, my).
   * @param {number} mx
   * @param {number} my
   * @param {{ origin?: number[]|null, axisLock?: 'x'|'y'|'z'|null, ignoreIds?: Set<string>|null }} opts
   */
  snap(mx, my, opts = {}) {
    const origin = opts.origin || null;
    const axisLock = opts.axisLock || null;
    const ignoreIds = opts.ignoreIds || null;

    const raw = this._pickRawSnap(mx, my, origin, ignoreIds);
    if (!raw) return null;

    // Nếu người dùng khóa trục (→ X, ← Y, ↑ Z) và đã có điểm gốc `origin`
    if (origin && axisLock && AXIS_VECS[axisLock]) {
      const axisVec = AXIS_VECS[axisLock];
      const isDiscreteRef =
        raw.type === 'endpoint' ||
        raw.type === 'midpoint' ||
        raw.type === 'center' ||
        raw.type === 'edge' ||
        raw.type === 'guide' ||
        raw.type === 'origin';
      let projected;

      if (isDiscreteRef) {
        const t =
          (raw.point[0] - origin[0]) * axisVec[0] +
          (raw.point[1] - origin[1]) * axisVec[1] +
          (raw.point[2] - origin[2]) * axisVec[2];
        projected = [
          origin[0] + axisVec[0] * t,
          origin[1] + axisVec[1] * t,
          origin[2] + axisVec[2] * t,
        ];
      } else {
        projected = this._closestPointOnLineFromRay(mx, my, origin, axisVec);
      }

      const scr = this.viewport.projectToScreen(projected);
      return {
        point: projected,
        screen: scr || raw.screen,
        type: isDiscreteRef ? raw.type : 'ground',
        alignedAxis: axisLock,
        locked: true,
        edgeDir: raw.edgeDir || null,
        edgeOrigin: raw.edgeOrigin || null,
        isCncSnap: Boolean(raw.isCncSnap),
        cncLayer: raw.cncLayer || null,
        refPoint: isDiscreteRef ? raw.point : null,
        label: isDiscreteRef
          ? `Khóa trục ${axisLock.toUpperCase()} ← ${SNAP_STYLES[raw.type]?.label || ''}`
          : `Khóa trục ${axisLock.toUpperCase()}`,
      };
    }

    // Tự động suy luận bắt mềm theo trục X/Y/Z (kể cả trục đứng Z ngoài khoảng trống giống SketchUp)
    let alignedAxis = null;
    let finalPt = raw.point;

    if (origin) {
      const allowSoftSnap = raw.type === 'ground' || raw.type === 'face';
      if (allowSoftSnap) {
        const axisHit = this._snapToClosestAxisRay(mx, my, origin, 12.5);
        if (axisHit) {
          finalPt = axisHit.pt;
          alignedAxis = axisHit.axis;
        }
      }

      if (!alignedAxis) {
        const dx = finalPt[0] - origin[0];
        const dy = finalPt[1] - origin[1];
        const dz = finalPt[2] - origin[2];
        const len = Math.hypot(dx, dy, dz);

        if (len > 3) {
          const candidates = [
            { axis: 'x', cos: Math.abs(dx) / len, pt: [origin[0] + dx, origin[1], origin[2]] },
            { axis: 'y', cos: Math.abs(dy) / len, pt: [origin[0], origin[1] + dy, origin[2]] },
            { axis: 'z', cos: Math.abs(dz) / len, pt: [origin[0], origin[1], origin[2] + dz] },
          ].sort((a, b) => b.cos - a.cos);

          const best = candidates[0];
          if (best.cos > 0.9985) {
            alignedAxis = best.axis;
          } else if (allowSoftSnap && best.cos > 0.99) {
            const sp = this.viewport.projectToScreen(best.pt);
            if (sp && Math.hypot(sp.x - mx, sp.y - my) <= 14) {
              finalPt = best.pt;
              alignedAxis = best.axis;
            }
          }
        }
      }
    }

    const scr = this.viewport.projectToScreen(finalPt);
    const style = SNAP_STYLES[raw.type] || SNAP_STYLES.ground;
    return {
      point: finalPt,
      screen: scr || raw.screen,
      type: raw.type,
      alignedAxis,
      locked: false,
      solidId: raw.solidId || null,
      normal: raw.normal || null,
      edgeDir: raw.edgeDir || null,
      edgeOrigin: raw.edgeOrigin || null,
      isCncSnap: Boolean(raw.isCncSnap),
      cncLayer: raw.cncLayer || null,
      refPoint: null,
      label: alignedAxis
        ? `${raw.cncLayer ? `${raw.cncLayer} • ` : ''}${style.label} • Trục ${alignedAxis.toUpperCase()}`
        : `${raw.cncLayer ? `${raw.cncLayer} • ` : ''}${style.label}`,
    };
  }

  _pickRawSnap(mx, my, origin, ignoreIds = null) {
    const R = this._effectiveSnapRadiusPx();
    const solids = this.model.getVisibleSolids();

    const pointCands = [];
    const edgeCands = [];

    // 1. Gốc tọa độ (0, 0, 0)
    const originScr = this.viewport.projectToScreen([0, 0, 0]);
    if (originScr) {
      const d = Math.hypot(originScr.x - mx, originScr.y - my);
      if (d <= R) {
        pointCands.push({ type: 'origin', point: [0, 0, 0], screen: originScr, distPx: d, ndcZ: originScr.ndcZ, priority: 0 });
      }
    }

    // 2. Điểm & cạnh của tất cả Solid đang hiển thị (có lọc nhanh khung bao 2D trên màn hình để tăng tốc độ bắt điểm)
    const padPx = R + 24;
    for (const solid of solids) {
      if (ignoreIds && ignoreIds.has(solid.id)) continue;

      // Lọc nhanh AABB trên màn hình: nếu con trỏ nằm hẳn ngoài khung chiếu 2D của khối -> bỏ qua toàn bộ đỉnh/cạnh!
      const b = solid.bounds;
      if (b && b.min && b.max) {
        let minSx = Infinity, minSy = Infinity, maxSx = -Infinity, maxSy = -Infinity;
        let anyInFront = false;
        const bx0 = b.min[0], by0 = b.min[1], bz0 = b.min[2];
        const bx1 = b.max[0], by1 = b.max[1], bz1 = b.max[2];
        for (let ci = 0; ci < 8; ci++) {
          const cs = this.viewport.projectToScreen([
            (ci & 1) ? bx1 : bx0,
            (ci & 2) ? by1 : by0,
            (ci & 4) ? bz1 : bz0,
          ]);
          if (cs) {
            anyInFront = true;
            if (cs.x < minSx) minSx = cs.x;
            if (cs.y < minSy) minSy = cs.y;
            if (cs.x > maxSx) maxSx = cs.x;
            if (cs.y > maxSy) maxSy = cs.y;
          }
        }
        if (anyInFront && (mx < minSx - padPx || mx > maxSx + padPx || my < minSy - padPx || my > maxSy + padPx)) {
          continue;
        }
      }

      const verts = solid.getVertices().map((p) => ({ pt: p, type: 'endpoint', isCncSnap: false, cncLayer: null }));
      const edges = solid.getEdges().map(([a, b]) => ({ a, b, isCncSnap: false, cncLayer: null }));

      const attrs = solid.attributes || {};
      const pushRectSnap = (rect, cncLayer = 'ABF_RANH', includeCenter = false) => {
        if (!rect || !rect.center || !rect.uAxis || !rect.vAxis) return;
        const hl = (Number(rect.lenMm) || 0) * 0.5;
        const hw = (Number(rect.widthMm != null ? rect.widthMm : rect.thkMm) || 0) * 0.5;
        if (hl < 1 || hw < 0.5) return;
        const c = rect.center;
        const u = rect.uAxis;
        const v = rect.vAxis;
        if (includeCenter) {
          verts.push({ pt: c, type: 'center', isCncSnap: true, cncLayer });
        }
        const p0 = [c[0] - u[0] * hl - v[0] * hw, c[1] - u[1] * hl - v[1] * hw, c[2] - u[2] * hl - v[2] * hw];
        const p1 = [c[0] + u[0] * hl - v[0] * hw, c[1] + u[1] * hl - v[1] * hw, c[2] + u[2] * hl - v[2] * hw];
        const p2 = [c[0] + u[0] * hl + v[0] * hw, c[1] + u[1] * hl + v[1] * hw, c[2] + u[2] * hl + v[2] * hw];
        const p3 = [c[0] - u[0] * hl + v[0] * hw, c[1] - u[1] * hl + v[1] * hw, c[2] - u[2] * hl + v[2] * hw];
        verts.push(
          { pt: p0, type: 'endpoint', isCncSnap: true, cncLayer },
          { pt: p1, type: 'endpoint', isCncSnap: true, cncLayer },
          { pt: p2, type: 'endpoint', isCncSnap: true, cncLayer },
          { pt: p3, type: 'endpoint', isCncSnap: true, cncLayer }
        );
        edges.push(
          { a: p0, b: p1, isCncSnap: true, cncLayer },
          { a: p1, b: p2, isCncSnap: true, cncLayer },
          { a: p2, b: p3, isCncSnap: true, cncLayer },
          { a: p3, b: p0, isCncSnap: true, cncLayer }
        );
      };

      if (Array.isArray(attrs.cncGrooves)) {
        for (const g of attrs.cncGrooves) {
          if (!g) continue;
          const gLay = g.layer || 'ABF_RANH';
          if (gLay && this.model.tags && this.model.tags.has(gLay) && !this.model.tags.get(gLay)) continue;
          if (g.isPolyline && Array.isArray(g.points3D) && g.points3D.length >= 2) {
            for (let k = 0; k < g.points3D.length; k++) {
              verts.push({ pt: g.points3D[k], type: 'endpoint', isCncSnap: true, cncLayer: gLay });
              if (k + 1 < g.points3D.length) {
                edges.push({ a: g.points3D[k], b: g.points3D[k + 1], isCncSnap: true, cncLayer: gLay });
              }
            }
          } else if (g.isCenterline && g.center && g.uAxis) {
            const hl = (Number(g.lenMm) || 0) * 0.5;
            if (hl >= 0.5) {
              const c = g.center;
              const u = g.uAxis;
              const p0 = [c[0] - u[0] * hl, c[1] - u[1] * hl, c[2] - u[2] * hl];
              const p1 = [c[0] + u[0] * hl, c[1] + u[1] * hl, c[2] + u[2] * hl];
              verts.push(
                { pt: p0, type: 'endpoint', isCncSnap: true, cncLayer: gLay },
                { pt: p1, type: 'endpoint', isCncSnap: true, cncLayer: gLay }
              );
              edges.push({ a: p0, b: p1, isCncSnap: true, cncLayer: gLay });
            }
          } else {
            pushRectSnap(g, gLay, false);
          }
        }
      }
      if (Array.isArray(attrs.cncMortises)) {
        for (const m of attrs.cncMortises) {
          const mLay = (m && (m.tag || m.layer)) || 'ABF_CHAN_CHO';
          if (mLay && this.model.tags && this.model.tags.has(mLay) && !this.model.tags.get(mLay)) continue;
          pushRectSnap(m, mLay, true);
        }
      }
      if (Array.isArray(attrs.cncHoles)) {
        for (const h of attrs.cncHoles) {
          if (!h || !h.center) continue;
          const tagKey = h.tag || h.layer || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : (h.type === 'hinge_cup' ? 'ABF_BLE' : (h.type === 'hinge_pilot' ? 'ABF_KM' : 'ABF_CHOT_D5'))));
          if (tagKey && this.model.tags && this.model.tags.has(tagKey) && !this.model.tags.get(tagKey)) continue;
          verts.push({ pt: h.center, type: 'center', isCncSnap: true, cncLayer: tagKey });
          const rMm = (Number(h.diaMm) || 0) * 0.5;
          if (rMm >= 1.5 && Array.isArray(h.normal)) {
            const n = v3.norm(h.normal);
            const ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
            const u = v3.norm(v3.cross(ref, n));
            const v = v3.norm(v3.cross(n, u));
            const c = h.center;
            verts.push(
              { pt: [c[0] + u[0] * rMm, c[1] + u[1] * rMm, c[2] + u[2] * rMm], type: 'endpoint', isCncSnap: true, cncLayer: tagKey },
              { pt: [c[0] - u[0] * rMm, c[1] - u[1] * rMm, c[2] - u[2] * rMm], type: 'endpoint', isCncSnap: true, cncLayer: tagKey },
              { pt: [c[0] + v[0] * rMm, c[1] + v[1] * rMm, c[2] + v[2] * rMm], type: 'endpoint', isCncSnap: true, cncLayer: tagKey },
              { pt: [c[0] - v[0] * rMm, c[1] - v[1] * rMm, c[2] - v[2] * rMm], type: 'endpoint', isCncSnap: true, cncLayer: tagKey }
            );
          }
        }
      }

      for (let i = 0; i < verts.length; i++) {
        const item = verts[i];
        const scr = this.viewport.projectToScreen(item.pt);
        if (!scr) continue;
        const dx = scr.x - mx;
        const dy = scr.y - my;
        if (dx * dx + dy * dy <= R * R) {
          pointCands.push({
            type: item.type,
            point: item.pt,
            screen: scr,
            distPx: Math.hypot(dx, dy),
            ndcZ: scr.ndcZ,
            priority: 1,
            solidId: solid.id,
            isCncSnap: item.isCncSnap,
            cncLayer: item.cncLayer,
          });
        }
      }

      for (let i = 0; i < edges.length; i++) {
        const ed = edges[i];
        const a = ed.a;
        const b = ed.b;

        // Trung điểm (Midpoint — chỉ tính edgeDir khi con trỏ thực sự lọt vào bán kính bắt điểm)
        const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
        const mScr = this.viewport.projectToScreen(mid);
        if (mScr) {
          const mdx = mScr.x - mx;
          const mdy = mScr.y - my;
          if (mdx * mdx + mdy * mdy <= R * R) {
            pointCands.push({
              type: 'midpoint',
              point: mid,
              screen: mScr,
              distPx: Math.hypot(mdx, mdy),
              ndcZ: mScr.ndcZ,
              priority: 2,
              solidId: solid.id,
              edgeDir: v3.norm(v3.sub(b, a)),
              edgeOrigin: a,
              isCncSnap: ed.isCncSnap,
              cncLayer: ed.cncLayer,
            });
          }
        }

        // Bắt trên cạnh (On Edge)
        const sa = this.viewport.projectToScreen(a);
        const sb = this.viewport.projectToScreen(b);
        if (!sa || !sb) continue;
        const sdx = sb.x - sa.x;
        const sdy = sb.y - sa.y;
        const len2 = sdx * sdx + sdy * sdy;
        if (len2 < 4) continue;

        const t = Math.max(0, Math.min(1, ((mx - sa.x) * sdx + (my - sa.y) * sdy) / len2));
        const px = sa.x + t * sdx;
        const py = sa.y + t * sdy;
        const edx = px - mx;
        const edy = py - my;
        const rEdge = R - 1.5;
        if (edx * edx + edy * edy <= rEdge * rEdge) {
          const pt3 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
          const nz = sa.ndcZ + t * (sb.ndcZ - sa.ndcZ);
          edgeCands.push({
            type: 'edge',
            point: pt3,
            screen: { x: px, y: py, ndcZ: nz },
            distPx: Math.hypot(edx, edy),
            ndcZ: nz,
            solidId: solid.id,
            edgeDir: v3.norm(v3.sub(b, a)),
            edgeOrigin: a,
            isCncSnap: ed.isCncSnap,
            cncLayer: ed.cncLayer,
          });
        }
      }
    }

    // 2.5. Bắt điểm / cạnh / trung điểm / tâm lỗ trên vùng Nesting 3D (hỗ trợ thước [T] đo trực tiếp khổ 1220×2440, lề 3mm, khe 5mm, lỗ khoan!)
    if (this.nesting3d && this.nesting3d.visible && Array.isArray(this.nesting3d.layouts) && this.nesting3d.layouts.length > 0) {
      const gCur = this.viewport.raycastPlane(mx, my, [0, 0, 1], [0, 0, 0]);
      const pushNestPoly = (poly, wx, wy, z) => {
        if (!poly || poly.length < 2) return;
        const n = poly.length;
        for (let i = 0; i < n; i++) {
          const a = [wx + poly[i][0], wy + poly[i][1], z];
          const b = [wx + poly[(i + 1) % n][0], wy + poly[(i + 1) % n][1], z];
          const sa = this.viewport.projectToScreen(a);
          if (sa) {
            const da = Math.hypot(sa.x - mx, sa.y - my);
            if (da <= R) {
              pointCands.push({ type: 'endpoint', point: a, screen: sa, distPx: da, ndcZ: sa.ndcZ, priority: 1 });
            }
          }
          const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, z];
          const sm = this.viewport.projectToScreen(mid);
          if (sm) {
            const dm = Math.hypot(sm.x - mx, sm.y - my);
            if (dm <= R) {
              pointCands.push({
                type: 'midpoint', point: mid, screen: sm, distPx: dm, ndcZ: sm.ndcZ, priority: 2,
                edgeDir: v3.norm(v3.sub(b, a)), edgeOrigin: a,
              });
            }
          }
          const sb = this.viewport.projectToScreen(b);
          if (sa && sb) {
            const sdx = sb.x - sa.x, sdy = sb.y - sa.y;
            const len2 = sdx * sdx + sdy * sdy;
            if (len2 >= 4) {
              const t = Math.max(0, Math.min(1, ((mx - sa.x) * sdx + (my - sa.y) * sdy) / len2));
              const px = sa.x + t * sdx, py = sa.y + t * sdy;
              const de = Math.hypot(px - mx, py - my);
              if (de <= R - 2) {
                const pt3 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), z];
                const nz = sa.ndcZ + t * (sb.ndcZ - sa.ndcZ);
                edgeCands.push({
                  type: 'edge', point: pt3, screen: { x: px, y: py, ndcZ: nz }, distPx: de, ndcZ: nz,
                  edgeDir: v3.norm(v3.sub(b, a)), edgeOrigin: a,
                });
              }
            }
          }
        }
      };

      for (const lay of this.nesting3d.layouts) {
        const sh = lay.sheet;
        // Lọc nhanh các tờ gần con trỏ chuột (tránh duyệt thừa tờ xa)
        if (gCur) {
          const pad = 450;
          if (gCur[0] < lay.wx - pad || gCur[0] > lay.wx + sh.sheetW + pad ||
              gCur[1] < lay.wy - pad || gCur[1] > lay.wy + sh.sheetH + pad) {
            continue;
          }
        }
        // Khung khổ ván 1220×2440
        pushNestPoly([[0, 0], [sh.sheetW, 0], [sh.sheetW, sh.sheetH], [0, sh.sheetH]], lay.wx, lay.wy, 1.0);
        for (const it of sh.items) {
          pushNestPoly(it.poly, lay.wx, lay.wy, 1.5);
          for (const g of (it.grooves || [])) {
            if (g.isPolyline && Array.isArray(g.path2D) && g.path2D.length >= 2) {
              for (let k = 0; k < g.path2D.length; k++) {
                const p3 = [lay.wx + g.path2D[k][0], lay.wy + g.path2D[k][1], 1.9];
                const sc = this.viewport.projectToScreen(p3);
                if (sc) {
                  const dc = Math.hypot(sc.x - mx, sc.y - my);
                  if (dc <= R) {
                    pointCands.push({ type: 'endpoint', point: p3, screen: sc, distPx: dc, ndcZ: sc.ndcZ, priority: 1, isCncSnap: true, cncLayer: g.layer || 'ABF_XE_RANH' });
                  }
                }
                if (k + 1 < g.path2D.length) {
                  const a = p3;
                  const b = [lay.wx + g.path2D[k + 1][0], lay.wy + g.path2D[k + 1][1], 1.9];
                  const sa = this.viewport.projectToScreen(a);
                  const sb = this.viewport.projectToScreen(b);
                  if (sa && sb) {
                    const sdx = sb.x - sa.x, sdy = sb.y - sa.y, len2 = sdx * sdx + sdy * sdy;
                    if (len2 >= 4) {
                      const t = Math.max(0, Math.min(1, ((mx - sa.x) * sdx + (my - sa.y) * sdy) / len2));
                      const px = sa.x + t * sdx, py = sa.y + t * sdy;
                      const de = Math.hypot(px - mx, py - my);
                      if (de <= R - 1.5) {
                        const pt3 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), 1.9];
                        const nz = sa.ndcZ + t * (sb.ndcZ - sa.ndcZ);
                        edgeCands.push({ type: 'edge', point: pt3, screen: { x: px, y: py, ndcZ: nz }, distPx: de, ndcZ: nz, edgeDir: v3.norm(v3.sub(b, a)), edgeOrigin: a, isCncSnap: true, cncLayer: g.layer || 'ABF_XE_RANH' });
                      }
                    }
                  }
                }
              }
            } else if (g.isCenterline && Array.isArray(g.poly) && g.poly.length >= 4) {
              const [p0, p1, p2, p3] = g.poly;
              const l01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
              const l12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
              const pts2 = l01 >= l12
                ? [[(p0[0] + p3[0]) * 0.5, (p0[1] + p3[1]) * 0.5], [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]]
                : [[(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5], [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5]];
              const a = [lay.wx + pts2[0][0], lay.wy + pts2[0][1], 1.9];
              const b = [lay.wx + pts2[1][0], lay.wy + pts2[1][1], 1.9];
              for (const ep of [a, b]) {
                const sc = this.viewport.projectToScreen(ep);
                if (sc) {
                  const dc = Math.hypot(sc.x - mx, sc.y - my);
                  if (dc <= R) pointCands.push({ type: 'endpoint', point: ep, screen: sc, distPx: dc, ndcZ: sc.ndcZ, priority: 1, isCncSnap: true, cncLayer: g.layer || 'ABF_BVE' });
                }
              }
              const sa = this.viewport.projectToScreen(a);
              const sb = this.viewport.projectToScreen(b);
              if (sa && sb) {
                const sdx = sb.x - sa.x, sdy = sb.y - sa.y, len2 = sdx * sdx + sdy * sdy;
                if (len2 >= 4) {
                  const t = Math.max(0, Math.min(1, ((mx - sa.x) * sdx + (my - sa.y) * sdy) / len2));
                  const px = sa.x + t * sdx, py = sa.y + t * sdy;
                  const de = Math.hypot(px - mx, py - my);
                  if (de <= R - 1.5) {
                    const pt3 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), 1.9];
                    const nz = sa.ndcZ + t * (sb.ndcZ - sa.ndcZ);
                    edgeCands.push({ type: 'edge', point: pt3, screen: { x: px, y: py, ndcZ: nz }, distPx: de, ndcZ: nz, edgeDir: v3.norm(v3.sub(b, a)), edgeOrigin: a, isCncSnap: true, cncLayer: g.layer || 'ABF_BVE' });
                  }
                }
              }
            } else {
              pushNestPoly(g.poly, lay.wx, lay.wy, 1.6);
            }
          }
          for (const mt of (it.mortises || [])) pushNestPoly(mt.poly, lay.wx, lay.wy, 1.6);
          for (const h of (it.holes || [])) {
            const c3 = [lay.wx + h.x, lay.wy + h.y, 1.8];
            const sc = this.viewport.projectToScreen(c3);
            if (sc) {
              const dc = Math.hypot(sc.x - mx, sc.y - my);
              if (dc <= R) {
                pointCands.push({ type: 'center', point: c3, screen: sc, distPx: dc, ndcZ: sc.ndcZ, priority: 1, isCncSnap: true, cncLayer: h.tag || 'CNC' });
              }
            }
            const hr = Number(h.r) || 0;
            if (hr >= 1.5) {
              for (const [ox, oy] of [[hr, 0], [-hr, 0], [0, hr], [0, -hr]]) {
                const q3 = [lay.wx + h.x + ox, lay.wy + h.y + oy, 1.8];
                const sq = this.viewport.projectToScreen(q3);
                if (sq) {
                  const dq = Math.hypot(sq.x - mx, sq.y - my);
                  if (dq <= R) pointCands.push({ type: 'endpoint', point: q3, screen: sq, distPx: dq, ndcZ: sq.ndcZ, priority: 1, isCncSnap: true, cncLayer: h.tag || 'CNC' });
                }
              }
            }
          }
        }
      }
    }

    // 3. Điểm gióng & Đường gióng vô tận (Guides)
    for (const g of this.model.guides.values()) {
      if (g.type === 'point' && g.p2) {
        const scr = this.viewport.projectToScreen(g.p2);
        if (scr) {
          const d = Math.hypot(scr.x - mx, scr.y - my);
          if (d <= R) {
            pointCands.push({ type: 'guide', point: g.p2, screen: scr, distPx: d, ndcZ: scr.ndcZ, priority: 1 });
          }
        }
      } else if (g.type === 'infinite_line' && g.dir) {
        const seg = g.getSegmentEndpoints();
        const clipped = seg ? this.viewport._projectSegmentClipped(seg[0], seg[1]) : null;
        if (clipped) {
          const [sa, sb] = clipped;
          const sdx = sb.x - sa.x;
          const sdy = sb.y - sa.y;
          const len2 = sdx * sdx + sdy * sdy;
          if (len2 >= 4) {
            const t = Math.max(0, Math.min(1, ((mx - sa.x) * sdx + (my - sa.y) * sdy) / len2));
            const px = sa.x + t * sdx;
            const py = sa.y + t * sdy;
            const de = Math.hypot(px - mx, py - my);
            if (de <= R - 2) {
              const pt3 = this._closestPointOnLineFromRay(mx, my, g.p1, g.dir);
              const pScr = this.viewport.projectToScreen(pt3) || { x: px, y: py, ndcZ: 0 };
              edgeCands.push({
                type: 'guide',
                point: pt3,
                screen: pScr,
                distPx: de,
                ndcZ: pScr.ndcZ,
                edgeDir: g.dir,
                edgeOrigin: g.p1,
              });
            }
          }
        }
      }
    }

    // Chọn điểm (Endpoint / Midpoint / Origin / Guide Point) ưu tiên gần camera
    if (pointCands.length > 0) {
      let minZ = Infinity;
      for (const c of pointCands) {
        if (c.ndcZ < minZ) minZ = c.ndcZ;
      }
      pointCands.sort((a, b) => {
        const sa = a.distPx + a.priority * 2.2 + Math.max(0, a.ndcZ - minZ) * 900;
        const sb = b.distPx + b.priority * 2.2 + Math.max(0, b.ndcZ - minZ) * 900;
        return sa - sb;
      });
      return pointCands[0];
    }

    // Chọn cạnh / đường gióng tốt nhất
    if (edgeCands.length > 0) {
      let minZ = Infinity;
      for (const c of edgeCands) {
        if (c.ndcZ < minZ) minZ = c.ndcZ;
      }
      edgeCands.sort((a, b) => {
        const sa = a.distPx + Math.max(0, a.ndcZ - minZ) * 900;
        const sb = b.distPx + Math.max(0, b.ndcZ - minZ) * 900;
        return sa - sb;
      });
      return edgeCands[0];
    }

    // 4. Bắt trên mặt khối (On Face)
    const faceHit = this.viewport.raycastSolids(mx, my, ignoreIds);
    if (faceHit && (!ignoreIds || !ignoreIds.has(faceHit.solidId))) {
      return {
        type: 'face',
        point: faceHit.point,
        normal: faceHit.normal,
        solidId: faceHit.solidId,
        screen: this.viewport.projectToScreen(faceHit.point) || { x: mx, y: my, ndcZ: 0 },
      };
    }

    // 5. Fallback: mặt phẳng ngang qua origin (hoặc Z = 0)
    const planeZ = origin ? origin[2] : 0;
    const groundPt = this.viewport.raycastPlane(mx, my, [0, 0, 1], [0, 0, planeZ]);
    if (groundPt) {
      return {
        type: 'ground',
        point: groundPt,
        screen: this.viewport.projectToScreen(groundPt) || { x: mx, y: my, ndcZ: 0 },
      };
    }

    return null;
  }

  _closestPointOnLineFromRay(mx, my, lineOrigin, lineDir) {
    const ray = this.viewport.getRayFromPixel(mx, my);
    const p1 = [ray.origin.x, ray.origin.y, ray.origin.z];
    const d1 = [ray.direction.x, ray.direction.y, ray.direction.z];
    const p2 = lineOrigin;
    const d2 = lineDir;

    const r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
    const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
    const e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
    const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];

    const denom = a * e - b * b;
    let t2 = 0;
    if (Math.abs(denom) > 1e-6) {
      t2 = (a * f - b * c) / denom;
    }
    return [
      p2[0] + d2[0] * t2,
      p2[1] + d2[1] * t2,
      p2[2] + d2[2] * t2,
    ];
  }

  /**
   * Vẽ ký hiệu bắt điểm Inference & tooltip lên 2D overlay canvas
   */
  drawSnapMarker(ctx, snap, opts = {}) {
    if (!snap || !snap.screen) return;
    const { x, y } = snap.screen;
    const style = SNAP_STYLES[snap.type] || SNAP_STYLES.ground;

    ctx.save();

    if (snap.refPoint) {
      const rScr = this.viewport.projectToScreen(snap.refPoint);
      if (rScr) {
        ctx.strokeStyle = AXIS_CSS[snap.alignedAxis] || '#64748b';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rScr.x, rScr.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.fillStyle = style.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;

    if (style.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (style.shape === 'square') {
      ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.strokeRect(x - 4, y - 4, 8, 8);
    } else if (style.shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(x, y - 5.5);
      ctx.lineTo(x + 5.5, y);
      ctx.lineTo(x, y + 5.5);
      ctx.lineTo(x - 5.5, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (style.shape === 'cross') {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5);
      ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!opts.hideTooltip && (snap.type !== 'ground' || snap.locked || snap.alignedAxis)) {
      const txt = snap.label || style.label;
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      const padX = 6;
      const w = ctx.measureText(txt).width + padX * 2;
      const h = 19;
      const bx = x + 11;
      const by = y - 22;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.beginPath();
      ctx.roundRect(bx, by, w, h, 4);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.fillText(txt, bx + padX, by + 13);
    }

    ctx.restore();
  }
}
