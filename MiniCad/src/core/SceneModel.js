// Mô hình dữ liệu cốt lõi (SceneModel) — Giai đoạn 3:
// - Hỗ trợ cả Khối tham số (geomType = 'extruded': Mặt 2D & Khối đùn) và Khối Boolean WASM (geomType = 'mesh': 100% Manifold Solid)
// - Hỗ trợ Group (Ctrl+G, Double-click mở/đóng Group, Explode) & Component (sửa 1 bản sao tự cập nhật mọi bản cùng định nghĩa, Make Unique)
// - Hỗ trợ Serialize / Deserialize JSON đầy đủ cho Auto-Save & Lưu/Mở file

import { tagNameFor, resolveMaterial } from './Constants.js';
import { v3, ensureCCW2D, polygonSignedArea2D } from './GeomMath.js';
import { computeSharpFeatures } from '../engine/SolidKernel.js';

let _idCounter = 1;
export function nextEntityId(prefix = 'solid') {
  return `${prefix}_${_idCounter++}`;
}

export function syncIdCounterFromIds(ids) {
  for (const id of ids) {
    const m = String(id || '').match(/_(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= _idCounter) _idCounter = n + 1;
    }
  }
}

export class SolidEntity {
  constructor(opts = {}) {
    this.id = opts.id || nextEntityId('solid');
    this.panelId = opts.panelId != null ? Number(opts.panelId) : null; // Số ID tem nhãn (1, 2, 3...)
    this.name = opts.name || 'Tam_Van';
    this.label = opts.label ? JSON.parse(JSON.stringify(opts.label)) : null; // { enabled, facePoint, faceNormal, axisU, axisV, lengthMm, widthMm, note }
    this.groupId = opts.groupId || null;
    this.groupName = opts.groupName || null;
    this.componentId = opts.componentId || null; // Cùng componentId -> sửa 1 cập nhật tất cả bản sao!
    this.kind = opts.kind || 'carcass';
    this.materialKey = opts.materialKey || this.kind;
    this.customMaterial = opts.customMaterial ? { ...opts.customMaterial } : null;
    this.visible = opts.visible !== false;
    this.locked = !!opts.locked;
    this.attributes = opts.attributes ? JSON.parse(JSON.stringify(opts.attributes)) : {};

    // 'extruded' | 'mesh'
    this.geomType = opts.geomType === 'mesh' && opts.meshData ? 'mesh' : 'extruded';
    this.meshData = null;

    if (this.geomType === 'mesh') {
      this.origin = opts.origin ? [...opts.origin] : [0, 0, 0];
      this.axisU = v3.norm(opts.axisU || [1, 0, 0]);
      this.axisV = v3.norm(opts.axisV || [0, 1, 0]);
      this.axisN = v3.norm(opts.axisN || v3.cross(this.axisU, this.axisV));
      this.profile = [[0, 0], [1, 0], [1, 1], [0, 1]];
      this.depth = 1;
      this.setMeshGeometry(opts.meshData, true);
    } else if (opts.profile && opts.origin) {
      this.origin = [...opts.origin];
      this.axisU = v3.norm(opts.axisU || [1, 0, 0]);
      this.axisV = v3.norm(opts.axisV || [0, 1, 0]);
      this.axisN = v3.norm(opts.axisN || v3.cross(this.axisU, this.axisV));
      this.profile = ensureCCW2D(opts.profile);
      this.depth = Math.max(0, Number(opts.depth) || 0);
    } else {
      const [x0, y0, z0] = opts.min || [0, 0, 0];
      const [x1, y1, z1] = opts.max || [100, 100, 17.5];
      const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
      const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
      const za = Math.min(z0, z1), zb = Math.max(z0, z1);
      this.origin = [xa, ya, za];
      this.axisU = [1, 0, 0];
      this.axisV = [0, 1, 0];
      this.axisN = [0, 0, 1];
      this.profile = [[0, 0], [xb - xa, 0], [xb - xa, yb - ya], [0, yb - ya]];
      this.depth = Math.max(0, zb - za);
    }

    this.thicknessMm = opts.thicknessMm != null ? Number(opts.thicknessMm) : this._inferThickness();
    // Tấm ván mặc định để Untagged (chuẩn SketchUp/ABF — không tự gắn tag VAN_*); chỉ các chi tiết CNC mới dùng tag ABF_*
    this.tag = opts.tag || 'Untagged';
    this.bounds = this.computeWorldBounds();
  }

  getMaterialInfo() {
    return resolveMaterial(this.customMaterial || this.materialKey);
  }

  setMaterial(matObj) {
    this.customMaterial = {
      id: matObj.id || 'custom',
      name: matObj.name || 'Custom',
      hex: matObj.hex,
      opacity: matObj.opacity != null ? Number(matObj.opacity) : 1,
    };
    this.materialKey = this.customMaterial.id;
  }

  isFace2D() {
    return this.geomType === 'extruded' && this.depth < 0.05;
  }

  isManifoldSolid() {
    return !this.isFace2D();
  }

  /**
   * Nạp dữ liệu lưới Manifold 3D (sau các phép Boolean Subtract / Union / Intersect hoặc Push/Pull khoét lỗ)
   */
  setMeshGeometry(meshData, skipBounds = false) {
    this.geomType = 'mesh';
    const positions = Array.from(meshData.positions);
    const indices = Array.from(meshData.indices);
    const features = (meshData.sharpEdges && meshData.cornerVerts)
      ? { sharpEdges: meshData.sharpEdges.map(([a, b]) => [[...a], [...b]]), cornerVerts: meshData.cornerVerts.map((p) => [...p]) }
      : computeSharpFeatures(positions, indices);

    this.meshData = {
      positions,
      indices,
      sharpEdges: features.sharpEdges,
      cornerVerts: features.cornerVerts,
      redTriFlags: Array.isArray(meshData.redTriFlags) ? Array.from(meshData.redTriFlags) : null,
      volume: meshData.volume != null ? Number(meshData.volume) : 0,
      surfaceArea: meshData.surfaceArea != null ? Number(meshData.surfaceArea) : 0,
    };
    if (!skipBounds) {
      this.refreshBounds();
    }
  }

  toWorld(u, v, w = 0) {
    return [
      this.origin[0] + this.axisU[0] * u + this.axisV[0] * v + this.axisN[0] * w,
      this.origin[1] + this.axisU[1] * u + this.axisV[1] * v + this.axisN[1] * w,
      this.origin[2] + this.axisU[2] * u + this.axisV[2] * v + this.axisN[2] * w,
    ];
  }

  toLocal(worldPt) {
    const rel = v3.sub(worldPt, this.origin);
    return [
      v3.dot(rel, this.axisU),
      v3.dot(rel, this.axisV),
      v3.dot(rel, this.axisN),
    ];
  }

  getLocalBounds() {
    if (this.geomType === 'mesh' && this.meshData) {
      let minU = Infinity, maxU = -Infinity;
      let minV = Infinity, maxV = -Infinity;
      let minW = Infinity, maxW = -Infinity;
      const pos = this.meshData.positions;
      for (let i = 0; i < pos.length; i += 3) {
        const [u, v, w] = this.toLocal([pos[i], pos[i + 1], pos[i + 2]]);
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
        if (w < minW) minW = w; if (w > maxW) maxW = w;
      }
      if (!Number.isFinite(minU)) return { minU: 0, maxU: 1, minV: 0, maxV: 1, minW: 0, maxW: 1 };
      return { minU, maxU, minV, maxV, minW, maxW };
    }

    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [u, v] of this.profile) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    return { minU, maxU, minV, maxV, minW: 0, maxW: this.depth };
  }

  _inferThickness() {
    const lb = this.getLocalBounds();
    const dims = [lb.maxU - lb.minU, lb.maxV - lb.minV, lb.maxW - lb.minW].filter((d) => d > 0.1);
    if (dims.length === 0) return 0;
    return Number(Math.min(...dims).toFixed(1));
  }

  getVolumeCm3() {
    if (this.isFace2D()) return 0;
    if (this.geomType === 'mesh' && this.meshData && this.meshData.volume > 0) {
      return Number((this.meshData.volume / 1000).toFixed(1));
    }
    const areaMm2 = Math.abs(polygonSignedArea2D(this.profile));
    return Number(((areaMm2 * this.depth) / 1000).toFixed(1));
  }

  computeWorldBounds() {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    if (this.geomType === 'mesh' && this.meshData) {
      const pos = this.meshData.positions;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    } else {
      const verts = this.getVertices();
      for (const p of verts) {
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
      }
    }

    if (!Number.isFinite(minX)) {
      minX = minY = minZ = 0;
      maxX = maxY = maxZ = 0;
    }
    this.bounds = { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
    return this.bounds;
  }

  refreshBounds() {
    this.computeWorldBounds();
    if (!this.isFace2D()) {
      this.thicknessMm = this._inferThickness();
    }
    return this.bounds;
  }

  getSize() {
    const { min, max } = this.bounds;
    return [
      +(max[0] - min[0]).toFixed(1),
      +(max[1] - min[1]).toFixed(1),
      +(max[2] - min[2]).toFixed(1),
    ];
  }

  getLocalSize() {
    const lb = this.getLocalBounds();
    return [
      +(lb.maxU - lb.minU).toFixed(1),
      +(lb.maxV - lb.minV).toFixed(1),
      +(lb.maxW - lb.minW).toFixed(1),
    ];
  }

  getCenter() {
    const { min, max } = this.bounds;
    return [
      (min[0] + max[0]) * 0.5,
      (min[1] + max[1]) * 0.5,
      (min[2] + max[2]) * 0.5,
    ];
  }

  getVertices() {
    if (this.geomType === 'mesh' && this.meshData) {
      return this.meshData.cornerVerts || [];
    }
    const bottom = this.profile.map(([u, v]) => this.toWorld(u, v, 0));
    if (this.isFace2D()) return bottom;
    const top = this.profile.map(([u, v]) => this.toWorld(u, v, this.depth));
    return bottom.concat(top);
  }

  getEdges() {
    if (this.geomType === 'mesh' && this.meshData) {
      return this.meshData.sharpEdges || [];
    }
    const n = this.profile.length;
    const verts = this.getVertices();
    const edges = [];
    for (let i = 0; i < n; i++) {
      edges.push([verts[i], verts[(i + 1) % n]]);
    }
    if (!this.isFace2D()) {
      for (let i = 0; i < n; i++) {
        edges.push([verts[n + i], verts[n + ((i + 1) % n)]]);
        edges.push([verts[i], verts[n + i]]);
      }
    }
    return edges;
  }

  getFaces() {
    if (this.geomType === 'mesh') return [];

    const n = this.profile.length;
    const bottomPts = this.profile.map(([u, v]) => this.toWorld(u, v, 0));
    if (this.isFace2D()) {
      return [{
        kind: 'face2d',
        normal: [...this.axisN],
        points: bottomPts,
      }];
    }

    const topPts = this.profile.map(([u, v]) => this.toWorld(u, v, this.depth));
    const faces = [
      { kind: 'top', normal: [...this.axisN], points: topPts },
      { kind: 'bottom', normal: v3.scale(this.axisN, -1), points: [...bottomPts].reverse() },
    ];

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = this.profile[i];
      const b = this.profile[j];
      const du = b[0] - a[0];
      const dv = b[1] - a[1];
      const elen = Math.hypot(du, dv);
      if (elen < 1e-5) continue;
      const nu = dv / elen;
      const nv = -du / elen;
      const sideNormal = v3.norm(v3.add(v3.scale(this.axisU, nu), v3.scale(this.axisV, nv)));
      faces.push({
        kind: 'side',
        edgeIndex: i,
        normal: sideNormal,
        localNormal2D: [nu, nv],
        points: [bottomPts[i], bottomPts[j], topPts[j], topPts[i]],
      });
    }
    return faces;
  }

  findFaceFromHit(hitPoint, hitNormal) {
    if (this.geomType === 'mesh') return null;
    const faces = this.getFaces();
    if (faces.length === 1) return faces[0];

    let best = null;
    let bestScore = Infinity;
    for (const f of faces) {
      const dot = v3.dot(f.normal, hitNormal);
      if (dot < 0.88) continue;
      const planeDist = Math.abs(v3.dot(v3.sub(hitPoint, f.points[0]), f.normal));
      const score = planeDist + (1 - dot) * 50;
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  /**
   * Tính toán vị trí & hệ trục mặt lớn nhất để dán Tem nhãn 3D (ưu tiên mặt nhìn thấy: -Y cho cánh, +Z cho đợt/đáy, -X/+X cho hồi)
   */
  computeLabelPlacement(preferredNormal = null, preferredPoint = null) {
    if (this.isFace2D()) return null;

    // Ưu tiên chọn mặt thực từ getFaces() nếu là khối 'extruded'
    const faces = this.getFaces();
    let bestFace = null;

    if (faces.length > 0) {
      if (preferredNormal) {
        bestFace = faces.find((f) => v3.dot(f.normal, preferredNormal) > 0.92) || null;
      }
      if (!bestFace) {
        // Chọn mặt có diện tích lớn nhất; nếu bằng nhau (2 mặt đối diện của tấm ván), ưu tiên mặt hướng -Y (mặt trước) -> +Z (mặt trên) -> -X (mặt trái)
        let bestScore = -Infinity;
        for (const f of faces) {
          if (!f.points || f.points.length < 3) continue;
          const p0 = f.points[0];
          const e1 = v3.sub(f.points[1], p0);
          const e2 = v3.sub(f.points[f.points.length - 1], p0);
          const area = v3.len(v3.cross(e1, e2));
          const n = f.normal;
          const pref = (n[1] < -0.8 ? 1.08 : 1.0) * (n[2] > 0.8 ? 1.06 : 1.0) * (n[0] < -0.8 ? 1.03 : 1.0);
          const score = area * pref;
          if (score > bestScore) {
            bestScore = score;
            bestFace = f;
          }
        }
      }
    }

    if (bestFace && bestFace.points.length >= 3) {
      const pts = bestFace.points;
      let cx = 0, cy = 0, cz = 0;
      for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
      const center = [cx / pts.length, cy / pts.length, cz / pts.length];

      // Tìm cạnh dài nhất làm trục U (hướng chữ & chiều vân)
      const n = v3.norm(bestFace.normal);
      let longestVec = v3.sub(pts[1], pts[0]);
      let longestLen = v3.len(longestVec);
      for (let i = 1; i < pts.length; i++) {
        const vec = v3.sub(pts[(i + 1) % pts.length], pts[i]);
        const l = v3.len(vec);
        if (l > longestLen) { longestLen = l; longestVec = vec; }
      }
      let axisU = v3.norm(longestVec);
      // Nếu mặt đứng: ưu tiên chữ nằm ngang hoặc hướng lên dễ đọc (tránh lộn ngược đầu)
      if (Math.abs(n[2]) < 0.5) {
        const horiz = v3.norm(v3.cross([0, 0, 1], n));
        if (v3.len(horiz) > 0.5) {
          axisU = horiz;
        }
      } else if (axisU[0] < -0.5) {
        axisU = v3.scale(axisU, -1);
      }
      const axisV = v3.norm(v3.cross(n, axisU));

      // Tính chiều dài & chiều rộng mặt dán tem dọc theo axisU / axisV
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const p of pts) {
        const rel = v3.sub(p, center);
        const pu = v3.dot(rel, axisU);
        const pv = v3.dot(rel, axisV);
        if (pu < minU) minU = pu; if (pu > maxU) maxU = pu;
        if (pv < minV) minV = pv; if (pv > maxV) maxV = pv;
      }

      const [lx, ly, lz] = this.getLocalSize();
      const sortedDims = [lx, ly, lz].sort((a, b) => b - a);
      return {
        enabled: true,
        facePoint: preferredPoint ? [...preferredPoint] : center,
        faceNormal: n,
        axisU,
        axisV,
        spanU: +(maxU - minU).toFixed(1),
        spanV: +(maxV - minV).toFixed(1),
        lengthMm: sortedDims[0],
        widthMm: sortedDims[1],
        thkMm: sortedDims[2],
      };
    }

    // Fallback cho khối Boolean 'mesh': dùng bounding box để đặt tem lên mặt lớn nhất
    const b = this.bounds;
    const dx = b.max[0] - b.min[0];
    const dy = b.max[1] - b.min[1];
    const dz = b.max[2] - b.min[2];
    const center = this.getCenter();
    const sortedDims = [dx, dy, dz].sort((a, b2) => b2 - a);

    let facePoint, faceNormal, axisU, axisV, spanU, spanV;
    if (preferredNormal && preferredPoint) {
      faceNormal = v3.norm(preferredNormal);
      facePoint = [...preferredPoint];
      axisU = Math.abs(faceNormal[2]) < 0.5 ? v3.norm(v3.cross([0, 0, 1], faceNormal)) : [1, 0, 0];
      axisV = v3.norm(v3.cross(faceNormal, axisU));
      spanU = sortedDims[0];
      spanV = sortedDims[1];
    } else if (dx <= dy && dx <= dz) {
      faceNormal = [-1, 0, 0];
      facePoint = [b.min[0], center[1], center[2]];
      axisU = [0, -1, 0];
      axisV = [0, 0, 1];
      spanU = dy; spanV = dz;
    } else if (dy <= dx && dy <= dz) {
      faceNormal = [0, -1, 0];
      facePoint = [center[0], b.min[1], center[2]];
      axisU = [1, 0, 0];
      axisV = [0, 0, 1];
      spanU = dx; spanV = dz;
    } else {
      faceNormal = [0, 0, 1];
      facePoint = [center[0], center[1], b.max[2]];
      axisU = [1, 0, 0];
      axisV = [0, 1, 0];
      spanU = dx; spanV = dy;
    }

    return {
      enabled: true,
      facePoint,
      faceNormal,
      axisU,
      axisV,
      spanU: +spanU.toFixed(1),
      spanV: +spanV.toFixed(1),
      lengthMm: +sortedDims[0].toFixed(1),
      widthMm: +sortedDims[1].toFixed(1),
      thkMm: +sortedDims[2].toFixed(1),
    };
  }

  // --- Phép biến đổi hình học (áp dụng chung cho cả 'extruded' lẫn 'mesh'!) ---
  translate(deltaVec) {
    this.origin = v3.add(this.origin, deltaVec);
    if (this.label && this.label.facePoint) {
      this.label.facePoint = v3.add(this.label.facePoint, deltaVec);
    }
    if (this.attributes) {
      if (Array.isArray(this.attributes.cncEdgeBands)) {
        for (const b of this.attributes.cncEdgeBands) {
          if (b && b.center) b.center = v3.add(b.center, deltaVec);
        }
      }
      if (Array.isArray(this.attributes.cncHoles)) {
        for (const h of this.attributes.cncHoles) {
          if (h && h.center) h.center = v3.add(h.center, deltaVec);
        }
      }
      if (Array.isArray(this.attributes.cncMortises)) {
        for (const m of this.attributes.cncMortises) {
          if (m && m.center) m.center = v3.add(m.center, deltaVec);
        }
      }
      if (Array.isArray(this.attributes.cncGrooves)) {
        for (const g of this.attributes.cncGrooves) {
          if (g && g.center) g.center = v3.add(g.center, deltaVec);
        }
      }
      if (this.attributes.doorSwing) {
        const sw = this.attributes.doorSwing;
        if (sw.apex) sw.apex = v3.add(sw.apex, deltaVec);
        if (sw.corner1) sw.corner1 = v3.add(sw.corner1, deltaVec);
        if (sw.corner2) sw.corner2 = v3.add(sw.corner2, deltaVec);
      }
      if (Array.isArray(this.attributes.cncKhauSlots)) {
        for (const sl of this.attributes.cncKhauSlots) {
          if (sl && sl.sideAxis != null) {
            sl.gapMin += deltaVec[sl.sideAxis];
            sl.gapMax += deltaVec[sl.sideAxis];
          }
          if (sl && sl.entryAxis != null && sl.lLow != null && sl.lHigh != null) {
            sl.lLow += deltaVec[sl.entryAxis];
            sl.lHigh += deltaVec[sl.entryAxis];
          }
        }
      }
      if (this.attributes._khauBackup) {
        const bk = new SolidEntity(this.attributes._khauBackup);
        bk.translate(deltaVec);
        this.attributes._khauBackup = bk.toJSON();
      }
      if (this.attributes._chanChoBackup) {
        const bk2 = new SolidEntity(this.attributes._chanChoBackup);
        bk2.translate(deltaVec);
        this.attributes._chanChoBackup = bk2.toJSON();
      }
      if (this.attributes._grooveBackup) {
        const bk3 = new SolidEntity(this.attributes._grooveBackup);
        bk3.translate(deltaVec);
        this.attributes._grooveBackup = bk3.toJSON();
      }
    }
    if (this.geomType === 'mesh' && this.meshData) {
      const pos = this.meshData.positions;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += deltaVec[0];
        pos[i + 1] += deltaVec[1];
        pos[i + 2] += deltaVec[2];
      }
      this.meshData.sharpEdges = this.meshData.sharpEdges.map(([a, b]) => [v3.add(a, deltaVec), v3.add(b, deltaVec)]);
      this.meshData.cornerVerts = this.meshData.cornerVerts.map((p) => v3.add(p, deltaVec));
    }
    this.refreshBounds();
  }

  rotate(pivot, axis, rad) {
    this.origin = v3.rotatePoint(this.origin, pivot, axis, rad);
    this.axisU = v3.norm(v3.rotateAroundAxis(this.axisU, axis, rad));
    this.axisV = v3.norm(v3.rotateAroundAxis(this.axisV, axis, rad));
    this.axisN = v3.norm(v3.cross(this.axisU, this.axisV));
    if (this.label && this.label.facePoint) {
      this.label.facePoint = v3.rotatePoint(this.label.facePoint, pivot, axis, rad);
      this.label.faceNormal = v3.norm(v3.rotateAroundAxis(this.label.faceNormal, axis, rad));
      this.label.axisU = v3.norm(v3.rotateAroundAxis(this.label.axisU, axis, rad));
      this.label.axisV = v3.norm(v3.rotateAroundAxis(this.label.axisV, axis, rad));
    }
    if (this.attributes) {
      if (Array.isArray(this.attributes.cncEdgeBands)) {
        for (const b of this.attributes.cncEdgeBands) {
          if (!b) continue;
          if (b.center) b.center = v3.rotatePoint(b.center, pivot, axis, rad);
          if (b.normal) b.normal = v3.norm(v3.rotateAroundAxis(b.normal, axis, rad));
          if (b.uAxis) b.uAxis = v3.norm(v3.rotateAroundAxis(b.uAxis, axis, rad));
          if (b.vAxis) b.vAxis = v3.norm(v3.rotateAroundAxis(b.vAxis, axis, rad));
        }
      }
      if (Array.isArray(this.attributes.cncHoles)) {
        for (const h of this.attributes.cncHoles) {
          if (!h) continue;
          if (h.center) h.center = v3.rotatePoint(h.center, pivot, axis, rad);
          if (h.normal) h.normal = v3.norm(v3.rotateAroundAxis(h.normal, axis, rad));
        }
      }
      if (Array.isArray(this.attributes.cncMortises)) {
        for (const m of this.attributes.cncMortises) {
          if (!m) continue;
          if (m.center) m.center = v3.rotatePoint(m.center, pivot, axis, rad);
          if (m.normal) m.normal = v3.norm(v3.rotateAroundAxis(m.normal, axis, rad));
          if (m.uAxis) m.uAxis = v3.norm(v3.rotateAroundAxis(m.uAxis, axis, rad));
          if (m.vAxis) m.vAxis = v3.norm(v3.rotateAroundAxis(m.vAxis, axis, rad));
        }
      }
      if (Array.isArray(this.attributes.cncGrooves)) {
        for (const g of this.attributes.cncGrooves) {
          if (!g) continue;
          if (g.center) g.center = v3.rotatePoint(g.center, pivot, axis, rad);
          if (g.normal) g.normal = v3.norm(v3.rotateAroundAxis(g.normal, axis, rad));
          if (g.uAxis) g.uAxis = v3.norm(v3.rotateAroundAxis(g.uAxis, axis, rad));
          if (g.vAxis) g.vAxis = v3.norm(v3.rotateAroundAxis(g.vAxis, axis, rad));
        }
      }
      if (this.attributes.doorSwing) {
        const sw = this.attributes.doorSwing;
        if (sw.apex) sw.apex = v3.rotatePoint(sw.apex, pivot, axis, rad);
        if (sw.corner1) sw.corner1 = v3.rotatePoint(sw.corner1, pivot, axis, rad);
        if (sw.corner2) sw.corner2 = v3.rotatePoint(sw.corner2, pivot, axis, rad);
        if (sw.normal) sw.normal = v3.norm(v3.rotateAroundAxis(sw.normal, axis, rad));
      }
      if (this.attributes._khauBackup) {
        const bk = new SolidEntity(this.attributes._khauBackup);
        bk.rotate(pivot, axis, rad);
        this.attributes._khauBackup = bk.toJSON();
      }
      if (this.attributes._chanChoBackup) {
        const bk2 = new SolidEntity(this.attributes._chanChoBackup);
        bk2.rotate(pivot, axis, rad);
        this.attributes._chanChoBackup = bk2.toJSON();
      }
      if (this.attributes._grooveBackup) {
        const bk3 = new SolidEntity(this.attributes._grooveBackup);
        bk3.rotate(pivot, axis, rad);
        this.attributes._grooveBackup = bk3.toJSON();
      }
    }
    if (this.geomType === 'mesh' && this.meshData) {
      const pos = this.meshData.positions;
      for (let i = 0; i < pos.length; i += 3) {
        const rp = v3.rotatePoint([pos[i], pos[i + 1], pos[i + 2]], pivot, axis, rad);
        pos[i] = rp[0]; pos[i + 1] = rp[1]; pos[i + 2] = rp[2];
      }
      this.meshData.sharpEdges = this.meshData.sharpEdges.map(([a, b]) => [
        v3.rotatePoint(a, pivot, axis, rad),
        v3.rotatePoint(b, pivot, axis, rad),
      ]);
      this.meshData.cornerVerts = this.meshData.cornerVerts.map((p) => v3.rotatePoint(p, pivot, axis, rad));
    }
    this.refreshBounds();
  }

  scaleLocal(anchorLocal, su, sv, sw) {
    const oldMin = this.bounds ? [...this.bounds.min] : [0, 0, 0];
    const oldMax = this.bounds ? [...this.bounds.max] : [0, 0, 0];
    const [au, av, aw] = anchorLocal;
    if (this.geomType === 'mesh' && this.meshData) {
      const flipWinding = (su * sv * sw) < 0;
      const scalePt = (p) => {
        const [u, v, w] = this.toLocal(p);
        return this.toWorld(au + (u - au) * su, av + (v - av) * sv, aw + (w - aw) * sw);
      };
      const pos = this.meshData.positions;
      for (let i = 0; i < pos.length; i += 3) {
        const sp = scalePt([pos[i], pos[i + 1], pos[i + 2]]);
        pos[i] = sp[0]; pos[i + 1] = sp[1]; pos[i + 2] = sp[2];
      }
      if (flipWinding) {
        const idx = this.meshData.indices;
        for (let i = 0; i < idx.length; i += 3) {
          const tmp = idx[i + 1];
          idx[i + 1] = idx[i + 2];
          idx[i + 2] = tmp;
        }
      }
      this.meshData.sharpEdges = this.meshData.sharpEdges.map(([a, b]) => [scalePt(a), scalePt(b)]);
      this.meshData.cornerVerts = this.meshData.cornerVerts.map(scalePt);
      if (this.meshData.volume) {
        this.meshData.volume = Math.abs(this.meshData.volume * su * sv * sw);
      }
      this.refreshBounds();
    } else {
      const newProfile = this.profile.map(([u, v]) => [
        au + (u - au) * su,
        av + (v - av) * sv,
      ]);
      const w0 = aw + (0 - aw) * sw;
      const w1 = aw + (this.depth - aw) * sw;
      const minW = Math.min(w0, w1);
      const maxW = Math.max(w0, w1);

      this.origin = this.toWorld(0, 0, minW);
      this.profile = ensureCCW2D(newProfile);
      this.depth = Math.max(0, maxW - minW);
      this.refreshBounds();
    }

    // --- ĐỒNG BỘ THAM SỐ CNC KHI SCALE (DI CHUYỂN THEO MÀ KHÔNG BIẾN DẠNG LỖ / MỘNG / RÃNH!) ---
    this._syncCncAttributesAfterScale(oldMin, oldMax, this.bounds.min, this.bounds.max, anchorLocal, su, sv, sw);
  }

  _syncCncAttributesAfterScale(oldMin, oldMax, newMin, newMax, anchorLocal, su, sv, sw) {
    const mapAxisEdgePinned = (val, ax) => {
      const oSpan = oldMax[ax] - oldMin[ax];
      const nSpan = newMax[ax] - newMin[ax];
      if (oSpan < 1e-4) return newMin[ax];
      if (Math.abs(val - oldMin[ax]) <= 1.5) return newMin[ax];
      if (Math.abs(val - oldMax[ax]) <= 1.5) return newMax[ax];
      const dMin = val - oldMin[ax];
      const dMax = oldMax[ax] - val;
      // Giữ nguyên khoảng cách chuẩn xưởng (<= 80mm, VD: thụt Cam 34mm, cách đầu 50mm, rãnh hậu 10mm)
      if (dMin <= 80 && dMin < dMax && nSpan > dMin + 10) return newMin[ax] + dMin;
      if (dMax <= 80 && dMax <= dMin && nSpan > dMax + 10) return newMax[ax] - dMax;
      return newMin[ax] + ((val - oldMin[ax]) / oSpan) * nSpan;
    };

    const mapAxisLinear = (val, ax) => {
      const oSpan = oldMax[ax] - oldMin[ax];
      const nSpan = newMax[ax] - newMin[ax];
      if (oSpan < 1e-4) return newMin[ax];
      return newMin[ax] + ((val - oldMin[ax]) / oSpan) * nSpan;
    };

    const domAxis = (vec) => {
      const a0 = Math.abs(vec[0]), a1 = Math.abs(vec[1]), a2 = Math.abs(vec[2]);
      return a0 >= a1 && a0 >= a2 ? 0 : (a1 >= a2 ? 1 : 2);
    };

    // 1. Cập nhật Tem nhãn 3D (tự căn giữa & cập nhật kích thước mới)
    if (this.label && this.label.enabled) {
      const fresh = this.computeLabelPlacement();
      if (fresh) this.label = fresh;
    }

    if (!this.attributes) return;

    // 2. Lỗ Cam D16 & Chốt D5 -> GIỮ NGUYÊN ĐƯỜNG KÍNH TRÒN 100%, chỉ neo vị trí chuẩn mép!
    if (Array.isArray(this.attributes.cncHoles)) {
      for (const h of this.attributes.cncHoles) {
        if (!h || !h.center) continue;
        h.center = [
          Number(mapAxisEdgePinned(h.center[0], 0).toFixed(2)),
          Number(mapAxisEdgePinned(h.center[1], 1).toFixed(2)),
          Number(mapAxisEdgePinned(h.center[2], 2).toFixed(2)),
        ];
      }
    }

    // 3. Mộng âm Chân Chó (ABF_CHAN_CHO) -> GIỮ NGUYÊN 40×17.5mm & Ø5, neo vị trí chuẩn mép!
    if (Array.isArray(this.attributes.cncMortises)) {
      for (const m of this.attributes.cncMortises) {
        if (!m || !m.center) continue;
        m.center = [
          Number(mapAxisEdgePinned(m.center[0], 0).toFixed(2)),
          Number(mapAxisEdgePinned(m.center[1], 1).toFixed(2)),
          Number(mapAxisEdgePinned(m.center[2], 2).toFixed(2)),
        ];
      }
    }

    // 4. Rãnh Tag 2D (Rãnh LED / Rãnh Hậu) -> GIỮ NGUYÊN BỀ RỘNG RÃNH (18mm/7mm) & CÁCH MÉP, chỉ co giãn chiều dài rãnh!
    if (Array.isArray(this.attributes.cncGrooves)) {
      for (const g of this.attributes.cncGrooves) {
        if (!g || !g.center || !g.uAxis || !g.vAxis || !g.normal) continue;
        const runAx = domAxis(g.uAxis);
        const offAx = domAxis(g.vAxis);
        const faceAx = domAxis(g.normal);
        const oldRunSpan = oldMax[runAx] - oldMin[runAx];
        const newRunSpan = newMax[runAx] - newMin[runAx];
        const deltaLen = newRunSpan - oldRunSpan;
        g.lenMm = Number(Math.max(10, (Number(g.lenMm) || oldRunSpan) + deltaLen).toFixed(1));
        const nc = [...g.center];
        nc[runAx] = Number(mapAxisLinear(g.center[runAx], runAx).toFixed(2));
        nc[offAx] = Number(mapAxisEdgePinned(g.center[offAx], offAx).toFixed(2));
        nc[faceAx] = Number(mapAxisEdgePinned(g.center[faceAx], faceAx).toFixed(2));
        g.center = nc;
      }
    }

    // 5. Dán cạnh (Hồng / Chặn Đỏ) -> bám sát mép mới & tự giãn chiều dài cạnh!
    if (Array.isArray(this.attributes.cncEdgeBands)) {
      for (const b of this.attributes.cncEdgeBands) {
        if (!b || !b.center || !b.normal || !b.uAxis || !b.vAxis) continue;
        const uAx = domAxis(b.uAxis);
        const vAx = domAxis(b.vAxis);
        const nAx = domAxis(b.normal);
        const oU = Math.max(1, oldMax[uAx] - oldMin[uAx]);
        const nU = Math.max(1, newMax[uAx] - newMin[uAx]);
        const oV = Math.max(1, oldMax[vAx] - oldMin[vAx]);
        const nV = Math.max(1, newMax[vAx] - newMin[vAx]);
        b.lenMm = Number(((Number(b.lenMm) || oU) * (nU / oU)).toFixed(1));
        b.widthMm = Number(((Number(b.widthMm) || oV) * (nV / oV)).toFixed(1));
        b.center = [
          Number((nAx === 0 ? mapAxisEdgePinned(b.center[0], 0) : mapAxisLinear(b.center[0], 0)).toFixed(2)),
          Number((nAx === 1 ? mapAxisEdgePinned(b.center[1], 1) : mapAxisLinear(b.center[1], 1)).toFixed(2)),
          Number((nAx === 2 ? mapAxisEdgePinned(b.center[2], 2) : mapAxisLinear(b.center[2], 2)).toFixed(2)),
        ];
      }
    }

    // 6. Rãnh Khấu Âm Dương (cập nhật tọa độ tạm cho preview realtime; sẽ được cắt lại chuẩn không biến dạng khi chốt Scale!)
    if (Array.isArray(this.attributes.cncKhauSlots)) {
      for (const sl of this.attributes.cncKhauSlots) {
        if (!sl) continue;
        if (sl.sideAxis != null) {
          const midS = mapAxisLinear((sl.gapMin + sl.gapMax) * 0.5, sl.sideAxis);
          const hw = (Number(sl.slotWidthMm) || (sl.gapMax - sl.gapMin)) * 0.5;
          sl.gapMin = Number((midS - hw).toFixed(2));
          sl.gapMax = Number((midS + hw).toFixed(2));
        }
        if (sl.entryAxis != null && sl.lLow != null && sl.lHigh != null) {
          sl.lLow = Number(mapAxisLinear(sl.lLow, sl.entryAxis).toFixed(2));
          sl.lHigh = Number(mapAxisLinear(sl.lHigh, sl.entryAxis).toFixed(2));
        }
      }
    }

    // 7. Cập nhật kích thước bản gốc Backup để bước tái tạo hình học không biến dạng lấy đúng khổ ván mới
    const scaleBackup = (bkJson) => {
      const bk = new SolidEntity(bkJson);
      const bMin = bk.bounds.min;
      const bMax = bk.bounds.max;
      // Quy về đúng hộp bao mới của tấm (trừ phần mộng dương đùn ra ngoài nếu có)
      const hasTenonSpecs = Array.isArray(this.attributes.chanChoSpecs) && this.attributes.chanChoSpecs.length > 0;
      const targetMin = [...newMin];
      const targetMax = [...newMax];
      if (hasTenonSpecs) {
        for (const sp of this.attributes.chanChoSpecs) {
          if (sp.edgeSign > 0) targetMax[sp.edgeAxis] -= (Number(sp.depthMm) || 11);
          else targetMin[sp.edgeAxis] += (Number(sp.depthMm) || 11);
        }
      }
      // Dựng lại hộp phẳng gốc khớp tuyệt đối [targetMin, targetMax]
      const axU = domAxis(bk.axisU), axV = domAxis(bk.axisV), axN = domAxis(bk.axisN);
      const sx = (targetMax[axU] - targetMin[axU]) / Math.max(0.1, bMax[axU] - bMin[axU]);
      const sy = (targetMax[axV] - targetMin[axV]) / Math.max(0.1, bMax[axV] - bMin[axV]);
      const sz = (targetMax[axN] - targetMin[axN]) / Math.max(0.1, bMax[axN] - bMin[axN]);
      const lb = bk.getLocalBounds();
      bk.scaleLocal([lb.minU, lb.minV, lb.minW], sx, sy, sz);
      const shift = [
        targetMin[0] - bk.bounds.min[0],
        targetMin[1] - bk.bounds.min[1],
        targetMin[2] - bk.bounds.min[2],
      ];
      bk.translate(shift);
      return bk.toJSON();
    };

    if (this.attributes._khauBackup) {
      this.attributes._khauBackup = scaleBackup(this.attributes._khauBackup);
    }
    if (this.attributes._chanChoBackup) {
      this.attributes._chanChoBackup = scaleBackup(this.attributes._chanChoBackup);
    }
  }

  snapshotGeometry() {
    return {
      geomType: this.geomType,
      origin: [...this.origin],
      axisU: [...this.axisU],
      axisV: [...this.axisV],
      axisN: [...this.axisN],
      profile: this.profile.map((p) => [p[0], p[1]]),
      depth: this.depth,
      label: this.label ? JSON.parse(JSON.stringify(this.label)) : null,
      attributes: this.attributes ? JSON.parse(JSON.stringify(this.attributes)) : {},
      meshData: this.meshData ? {
        positions: [...this.meshData.positions],
        indices: [...this.meshData.indices],
        sharpEdges: this.meshData.sharpEdges.map(([a, b]) => [[...a], [...b]]),
        cornerVerts: this.meshData.cornerVerts.map((p) => [...p]),
        redTriFlags: this.meshData.redTriFlags ? [...this.meshData.redTriFlags] : null,
        volume: this.meshData.volume,
        surfaceArea: this.meshData.surfaceArea,
      } : null,
      thicknessMm: this.thicknessMm,
      tag: this.tag,
    };
  }

  restoreGeometry(snap) {
    this.geomType = snap.geomType || 'extruded';
    this.origin = [...snap.origin];
    this.axisU = [...snap.axisU];
    this.axisV = [...snap.axisV];
    this.axisN = [...snap.axisN];
    this.profile = snap.profile.map((p) => [p[0], p[1]]);
    this.depth = snap.depth;
    if (snap.label !== undefined) {
      this.label = snap.label ? JSON.parse(JSON.stringify(snap.label)) : null;
    }
    if (snap.attributes !== undefined) {
      this.attributes = snap.attributes ? JSON.parse(JSON.stringify(snap.attributes)) : {};
    }
    this.meshData = snap.meshData ? {
      positions: [...snap.meshData.positions],
      indices: [...snap.meshData.indices],
      sharpEdges: snap.meshData.sharpEdges.map(([a, b]) => [[...a], [...b]]),
      cornerVerts: snap.meshData.cornerVerts.map((p) => [...p]),
      redTriFlags: snap.meshData.redTriFlags ? [...snap.meshData.redTriFlags] : null,
      volume: snap.meshData.volume,
      surfaceArea: snap.meshData.surfaceArea,
    } : null;
    this.thicknessMm = snap.thicknessMm;
    this.tag = snap.tag;
    this.refreshBounds();
  }

  clone(withNewId = false) {
    return new SolidEntity({
      id: withNewId ? nextEntityId('solid') : this.id,
      panelId: withNewId ? null : this.panelId,
      name: this.name,
      label: this.label ? JSON.parse(JSON.stringify(this.label)) : null,
      groupId: this.groupId,
      groupName: this.groupName,
      componentId: this.componentId,
      kind: this.kind,
      thicknessMm: this.thicknessMm,
      tag: this.tag,
      materialKey: this.materialKey,
      customMaterial: this.customMaterial ? { ...this.customMaterial } : null,
      visible: this.visible,
      locked: this.locked,
      attributes: this.attributes ? JSON.parse(JSON.stringify(this.attributes)) : {},
      geomType: this.geomType,
      origin: [...this.origin],
      axisU: [...this.axisU],
      axisV: [...this.axisV],
      axisN: [...this.axisN],
      profile: this.profile.map((p) => [p[0], p[1]]),
      depth: this.depth,
      meshData: this.meshData ? {
        positions: [...this.meshData.positions],
        indices: [...this.meshData.indices],
        sharpEdges: this.meshData.sharpEdges.map(([a, b]) => [[...a], [...b]]),
        cornerVerts: this.meshData.cornerVerts.map((p) => [...p]),
        volume: this.meshData.volume,
        surfaceArea: this.meshData.surfaceArea,
      } : null,
    });
  }

  toJSON() {
    return {
      id: this.id,
      panelId: this.panelId,
      name: this.name,
      label: this.label,
      groupId: this.groupId,
      groupName: this.groupName,
      componentId: this.componentId,
      kind: this.kind,
      thicknessMm: this.thicknessMm,
      tag: this.tag,
      materialKey: this.materialKey,
      customMaterial: this.customMaterial,
      visible: this.visible,
      locked: this.locked,
      attributes: this.attributes ? JSON.parse(JSON.stringify(this.attributes)) : {},
      geomType: this.geomType,
      origin: this.origin,
      axisU: this.axisU,
      axisV: this.axisV,
      axisN: this.axisN,
      profile: this.profile,
      depth: this.depth,
      meshData: this.meshData ? {
        positions: this.meshData.positions,
        indices: this.meshData.indices,
        redTriFlags: this.meshData.redTriFlags || null,
        volume: this.meshData.volume,
        surfaceArea: this.meshData.surfaceArea,
      } : null,
    };
  }
}

export class GuideEntity {
  constructor(opts) {
    this.id = opts.id || nextEntityId('guide');
    this.type = opts.type || 'point';
    this.p1 = [...opts.p1];
    this.p2 = opts.p2 ? [...opts.p2] : null;
    this.dir = opts.dir ? v3.norm(opts.dir) : null;
    this.label = opts.label || '';
  }

  getSegmentEndpoints() {
    if (this.type === 'infinite_line' && this.dir) {
      const span = 25000;
      return [
        v3.sub(this.p1, v3.scale(this.dir, span)),
        v3.add(this.p1, v3.scale(this.dir, span)),
      ];
    }
    if (this.p2) return [this.p1, this.p2];
    return null;
  }

  clone() {
    return new GuideEntity({
      id: this.id,
      type: this.type,
      p1: [...this.p1],
      p2: this.p2 ? [...this.p2] : null,
      dir: this.dir ? [...this.dir] : null,
      label: this.label,
    });
  }

  toJSON() {
    return {
      id: this.id,
      type: this.type,
      p1: this.p1,
      p2: this.p2,
      dir: this.dir,
      label: this.label,
    };
  }
}

export class SceneModel {
  constructor() {
    this.solids = new Map();
    this.guides = new Map();
    this.groups = new Map(); // groupId -> { id, name }
    this.activeGroupId = null; // Khi double-click mở 1 Group để sửa bên trong
    this.activeSolidId = null; // Khi double-click mở sâu vào 1 Tấm ván để xem/sửa chi tiết CNC bên trong (ABF_KhuDao, Rãnh, Chân chó, Cam...)
    this.selectedSubFeature = null; // { solidId, kind: 'hole'|'mortise'|'groove', index }
    this.selectedEdge = null; // { solidId, p0: [x,y,z], p1: [x,y,z], lengthMm }
    this.selection = new Set();
    this.selectedGuides = new Set();
    this.tags = new Map([['Untagged', true]]);
    this.listeners = {
      change: new Set(),
      selection: new Set(),
      guides: new Set(),
    };
  }

  on(event, fn) {
    if (!this.listeners[event]) return () => {};
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  emit(event, payload) {
    const set = this.listeners[event];
    if (!set) return;
    set.forEach((fn) => fn(payload));
  }

  ensureTag(tag) {
    if (tag && !this.tags.has(tag)) {
      this.tags.set(tag, true);
    }
  }

  nextPanelId() {
    let maxId = 0;
    for (const s of this.solids.values()) {
      if (s.panelId != null && s.panelId > maxId) maxId = s.panelId;
    }
    return maxId + 1;
  }

  addSolid(solid, silent = false) {
    if (solid.panelId == null) {
      solid.panelId = this.nextPanelId();
    }
    this.solids.set(solid.id, solid);
    this.ensureTag(solid.tag);
    if (solid.groupId && !this.groups.has(solid.groupId)) {
      this.groups.set(solid.groupId, { id: solid.groupId, name: solid.groupName || solid.groupId });
    }
    if (!silent) this.emit('change', { reason: 'add_solid', id: solid.id });
    return solid;
  }

  removeSolid(id, silent = false) {
    const existed = this.solids.get(id);
    if (!existed) return null;
    this.solids.delete(id);
    const selChanged = this.selection.delete(id);
    if (!silent) {
      this.emit('change', { reason: 'remove_solid', id });
      if (selChanged) this.emit('selection', this.getSelectedIds());
    }
    return existed;
  }

  notifyGeometryChanged(ids = null) {
    if (Array.isArray(ids)) {
      ids.forEach((id) => {
        const s = this.solids.get(id);
        if (s) this.ensureTag(s.tag);
      });
    }
    this.emit('change', { reason: 'geometry_updated', ids });
  }

  // --- Group & Component ---
  getGroupMemberIds(groupId) {
    const out = [];
    for (const s of this.solids.values()) {
      if (s.groupId === groupId) out.push(s.id);
    }
    return out;
  }

  enterGroup(groupId) {
    if (groupId && !this.groups.has(groupId)) return;
    this.activeGroupId = groupId || null;
    this.activeSolidId = null;
    this.selectedSubFeature = null;
    this.selectedEdge = null;
    this.clearSelection();
    this.emit('change', { reason: 'active_group', groupId: this.activeGroupId });
  }

  exitGroup() {
    if (this.activeSolidId) {
      this.exitSolidDetail();
      return;
    }
    if (!this.activeGroupId) return;
    const prevGroup = this.activeGroupId;
    this.activeGroupId = null;
    this.selectedSubFeature = null;
    this.setSelection(this.getGroupMemberIds(prevGroup), []);
    this.emit('change', { reason: 'active_group', groupId: null });
  }

  enterSolidDetail(solidId) {
    const s = this.solids.get(solidId);
    if (!s || s.isFace2D()) return;
    this.activeSolidId = solidId;
    this.selectedSubFeature = null;
    this.selectedEdge = null;
    this.selection = new Set([solidId]);
    this.selectedGuides.clear();
    this.emit('change', { reason: 'active_solid', solidId });
    this.emit('selection', this.getSelectedIds());
  }

  exitSolidDetail() {
    if (!this.activeSolidId) return;
    const prevId = this.activeSolidId;
    this.activeSolidId = null;
    this.selectedSubFeature = null;
    this.selectedEdge = null;
    if (this.solids.has(prevId)) {
      this.selection = new Set([prevId]);
    }
    this.emit('change', { reason: 'active_solid', solidId: null });
    this.emit('selection', this.getSelectedIds());
  }

  setSelectedSubFeature(feat) {
    this.selectedSubFeature = feat || null;
    if (this.selectedSubFeature) this.selectedEdge = null;
    this.emit('change', { reason: 'sub_feature_select' });
    this.emit('selection', this.getSelectedIds());
  }

  setSelectedEdge(edge) {
    this.selectedEdge = edge || null;
    if (this.selectedEdge) this.selectedSubFeature = null;
    this.emit('selection', this.getSelectedIds());
  }

  getSubFeatureData(feat = this.selectedSubFeature) {
    if (!feat || !feat.solidId) return null;
    const s = this.solids.get(feat.solidId);
    if (!s || !s.attributes) return null;
    const listKey = feat.kind === 'hole' ? 'cncHoles' : (feat.kind === 'mortise' ? 'cncMortises' : 'cncGrooves');
    const arr = s.attributes[listKey];
    if (!Array.isArray(arr) || feat.index < 0 || feat.index >= arr.length) return null;
    return { solid: s, listKey, arr, item: arr[feat.index], index: feat.index, kind: feat.kind };
  }

  /**
   * Đồng bộ hình học cục bộ & vật liệu tới tất cả các bản sao Component chia sẻ cùng componentId
   * (Giữ nguyên vị trí & góc xoay riêng của từng bản sao!)
   */
  getComponentSiblings(solid) {
    if (!solid || !solid.componentId) return [];
    const out = [];
    for (const s of this.solids.values()) {
      if (s.id !== solid.id && s.componentId === solid.componentId) {
        out.push(s);
      }
    }
    return out;
  }

  syncComponentFrom(sourceSolid) {
    const siblings = this.getComponentSiblings(sourceSolid);
    if (siblings.length === 0) return [];

    for (const sib of siblings) {
      if (sourceSolid.geomType === 'extruded') {
        sib.geomType = 'extruded';
        sib.meshData = null;
        sib.profile = sourceSolid.profile.map((p) => [p[0], p[1]]);
        sib.depth = sourceSolid.depth;
        sib.tag = sourceSolid.tag;
        sib.materialKey = sourceSolid.materialKey;
        sib.customMaterial = sourceSolid.customMaterial ? { ...sourceSolid.customMaterial } : null;
        sib.refreshBounds();
      } else if (sourceSolid.geomType === 'mesh' && sourceSolid.meshData) {
        // Chuyển tọa độ từng đỉnh mesh của source sang hệ cục bộ của source -> map sang thế giới của sibling!
        const srcPos = sourceSolid.meshData.positions;
        const sibPos = new Array(srcPos.length);
        for (let i = 0; i < srcPos.length; i += 3) {
          const [u, v, w] = sourceSolid.toLocal([srcPos[i], srcPos[i + 1], srcPos[i + 2]]);
          const wp = sib.toWorld(u, v, w);
          sibPos[i] = wp[0]; sibPos[i + 1] = wp[1]; sibPos[i + 2] = wp[2];
        }
        sib.setMeshGeometry({
          positions: sibPos,
          indices: sourceSolid.meshData.indices,
          volume: sourceSolid.meshData.volume,
          surfaceArea: sourceSolid.meshData.surfaceArea,
        });
        sib.tag = sourceSolid.tag;
        sib.materialKey = sourceSolid.materialKey;
        sib.customMaterial = sourceSolid.customMaterial ? { ...sourceSolid.customMaterial } : null;
      }
    }
    return siblings;
  }

  setSolidVisible(id, visible) {
    const s = this.solids.get(id);
    if (!s) return;
    s.visible = !!visible;
    if (!s.visible) this.selection.delete(id);
    this.emit('change', { reason: 'visibility', id });
    this.emit('selection', this.getSelectedIds());
  }

  setTagVisible(tag, visible) {
    this.tags.set(tag, !!visible);
    this.emit('change', { reason: 'tag_visibility', tag });
  }

  isSolidVisible(solid) {
    if (!solid || !solid.visible) return false;
    const tagVis = this.tags.get(solid.tag);
    return tagVis !== false;
  }

  getVisibleSolids() {
    const out = [];
    for (const s of this.solids.values()) {
      if (this.isSolidVisible(s)) out.push(s);
    }
    return out;
  }

  // --- Guides ---
  addGuide(guide) {
    this.guides.set(guide.id, guide);
    this.emit('guides', { reason: 'add', id: guide.id });
    return guide;
  }

  removeGuide(id) {
    const g = this.guides.get(id);
    if (!g) return null;
    this.guides.delete(id);
    const selChg = this.selectedGuides.delete(id);
    this.emit('guides', { reason: 'remove', id });
    if (selChg) this.emit('selection', this.getSelectedIds());
    return g;
  }

  clearGuides() {
    this.guides.clear();
    const selChg = this.selectedGuides.size > 0;
    this.selectedGuides.clear();
    this.emit('guides', { reason: 'clear' });
    if (selChg) this.emit('selection', this.getSelectedIds());
  }

  // --- Selection ---
  getSelectedIds() {
    return Array.from(this.selection);
  }

  getSelectedGuideIds() {
    return Array.from(this.selectedGuides);
  }

  getSelectedSolids() {
    const arr = [];
    for (const id of this.selection) {
      const s = this.solids.get(id);
      if (s) arr.push(s);
    }
    return arr;
  }

  getSelectedGuides() {
    const arr = [];
    for (const id of this.selectedGuides) {
      const g = this.guides.get(id);
      if (g) arr.push(g);
    }
    return arr;
  }

  setSelection(ids, guideIds = []) {
    this.selection = new Set((ids || []).filter((id) => this.solids.has(id)));
    this.selectedGuides = new Set((guideIds || []).filter((id) => this.guides.has(id)));
    this.emit('selection', this.getSelectedIds());
  }

  toggleSelection(id) {
    if (!this.solids.has(id)) return;
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.emit('selection', this.getSelectedIds());
  }

  toggleGuideSelection(id) {
    if (!this.guides.has(id)) return;
    if (this.selectedGuides.has(id)) this.selectedGuides.delete(id);
    else this.selectedGuides.add(id);
    this.emit('selection', this.getSelectedIds());
  }

  clearSelection() {
    if (this.selection.size === 0 && this.selectedGuides.size === 0) return;
    this.selection.clear();
    this.selectedGuides.clear();
    this.emit('selection', []);
  }

  clearAll() {
    this.solids.clear();
    this.guides.clear();
    this.groups.clear();
    this.activeGroupId = null;
    this.activeSolidId = null;
    this.selectedSubFeature = null;
    this.selectedEdge = null;
    this.selection.clear();
    this.selectedGuides.clear();
    this.tags = new Map([['Untagged', true]]);
    this.emit('change', { reason: 'clear' });
    this.emit('guides', { reason: 'clear' });
    this.emit('selection', []);
  }

  // --- Serialize / Deserialize (.skmini.json & Auto-Save) ---
  toJSON() {
    return {
      format: 'SketchUpMini',
      version: 3,
      unit: 'mm',
      savedAt: new Date().toISOString(),
      groups: Array.from(this.groups.values()),
      tags: Array.from(this.tags.entries()),
      solids: Array.from(this.solids.values()).map((s) => s.toJSON()),
      guides: Array.from(this.guides.values()).map((g) => g.toJSON()),
    };
  }

  loadFromJSON(data) {
    if (!data || !Array.isArray(data.solids)) {
      throw new Error('File không đúng định dạng SketchUp Mini (.json).');
    }
    this.clearAll();
    if (Array.isArray(data.tags)) {
      this.tags = new Map(data.tags);
    }
    if (Array.isArray(data.groups)) {
      for (const g of data.groups) {
        if (g && g.id) this.groups.set(g.id, { id: g.id, name: g.name || g.id });
      }
    }
    const allIds = [];
    for (const sData of data.solids) {
      const solid = new SolidEntity(sData);
      this.addSolid(solid, true);
      allIds.push(solid.id);
    }
    if (Array.isArray(data.guides)) {
      for (const gData of data.guides) {
        const g = new GuideEntity(gData);
        this.guides.set(g.id, g);
        allIds.push(g.id);
      }
    }
    syncIdCounterFromIds(allIds);
    this.emit('change', { reason: 'load_json' });
    this.emit('guides', { reason: 'load_json' });
    this.emit('selection', []);
  }

  mergeFromJSON(data) {
    if (!data || !Array.isArray(data.solids)) {
      throw new Error('File không đúng định dạng MiniCAD (.minicad / .skmini.json).');
    }

    if (Array.isArray(data.tags)) {
      for (const entry of data.tags) {
        const key = Array.isArray(entry) ? entry[0] : entry;
        const vis = Array.isArray(entry) ? entry[1] !== false : true;
        if (key && !this.tags.has(key)) this.tags.set(key, vis);
      }
    }

    const groupIdMap = new Map();
    if (Array.isArray(data.groups)) {
      for (const g of data.groups) {
        if (!g || !g.id) continue;
        let newGid = g.id;
        if (this.groups.has(newGid)) {
          newGid = nextEntityId('grp');
        }
        groupIdMap.set(g.id, newGid);
        this.groups.set(newGid, { id: newGid, name: g.name || newGid });
      }
    }

    const addedIds = [];
    for (const rawSolid of data.solids) {
      if (!rawSolid) continue;
      const cloned = JSON.parse(JSON.stringify(rawSolid));
      if (!cloned.id || this.solids.has(cloned.id)) {
        cloned.id = nextEntityId('solid');
      }
      if (cloned.groupId) {
        if (groupIdMap.has(cloned.groupId)) {
          cloned.groupId = groupIdMap.get(cloned.groupId);
        } else if (!this.groups.has(cloned.groupId)) {
          this.groups.set(cloned.groupId, { id: cloned.groupId, name: cloned.groupName || cloned.groupId });
        }
      }
      if (cloned.panelId != null) {
        const existsPid = Array.from(this.solids.values()).some((s) => s.panelId === cloned.panelId);
        if (existsPid) cloned.panelId = this.nextPanelId();
      }
      const solid = new SolidEntity(cloned);
      this.addSolid(solid, true);
      addedIds.push(solid.id);
    }

    if (Array.isArray(data.guides)) {
      for (const rawGuide of data.guides) {
        if (!rawGuide) continue;
        const clonedG = JSON.parse(JSON.stringify(rawGuide));
        if (!clonedG.id || this.guides.has(clonedG.id)) {
          clonedG.id = nextEntityId('guide');
        }
        const g = new GuideEntity(clonedG);
        this.guides.set(g.id, g);
      }
    }

    this.setSelection(addedIds, []);
    this.emit('change', { reason: 'merge_json', addedIds });
    this.emit('guides', { reason: 'merge_json' });
    return addedIds;
  }

  loadSampleCabinet() {
    const groupName = 'Tu_Mau_800x560x810';
    const W = 800, D = 560, H = 810;
    const tC = 17.5, tB = 7.0, plinthH = 80;
    const yBack = D - tB;

    const specs = [
      { name: 'Hoi_Trai',   kind: 'carcass', thk: tC, min: [0, 0, 0], max: [tC, yBack, H] },
      { name: 'Hoi_Phai',   kind: 'carcass', thk: tC, min: [W - tC, 0, 0], max: [W, yBack, H] },
      { name: 'Day',        kind: 'carcass', thk: tC, min: [tC, 0, plinthH], max: [W - tC, yBack, plinthH + tC] },
      { name: 'Chan_Truoc', kind: 'carcass', matKey: 'plinth', thk: tC, min: [tC, 20, 0], max: [W - tC, 20 + tC, plinthH] },
      { name: 'Xa_Truoc',   kind: 'carcass', thk: tC, min: [tC, 0, H - 70], max: [W - tC, tC, H] },
      { name: 'Xa_Sau',     kind: 'carcass', thk: tC, min: [tC, yBack - tC, H - 150], max: [W - tC, yBack, H] },
      { name: 'Dot_1',      kind: 'carcass', thk: tC, min: [tC, 30, 440], max: [W - tC, yBack, 440 + tC] },
      { name: 'Hau',        kind: 'back',    thk: tB, min: [0, yBack, plinthH], max: [W, D, H] },
      { name: 'Canh_1',     kind: 'door',    thk: tC, min: [1.5, -tC - 1.5, plinthH], max: [W / 2 - 1.5, -1.5, H - 45] },
      { name: 'Canh_2',     kind: 'door',    thk: tC, min: [W / 2 + 1.5, -tC - 1.5, plinthH], max: [W - 1.5, -1.5, H - 45] },
    ];

    const created = specs.map((sp) => {
      const s = new SolidEntity({
        name: sp.name,
        groupName,
        kind: sp.kind,
        thicknessMm: sp.thk,
        materialKey: sp.matKey || sp.kind,
        min: sp.min,
        max: sp.max,
      });
      this.addSolid(s, true);
      return s;
    });

    this.emit('change', { reason: 'sample_loaded' });
    return created;
  }
}
