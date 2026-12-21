// SolidKernel: Nhân hình học 3D Manifold Solid dùng manifold-3d (C++ WASM chạy 100% offline)
// - Đảm bảo toán học 100% Solid kín khối (Manifold) sau mọi phép Trừ khối (Subtract), Hợp khối (Union), Giao khối (Intersect)
// - Hỗ trợ Push/Pull đục lỗ xuyên tấm, khoét rãnh hậu 3D, cắt khuyết góc (Chân chó), và Offset đa giác lõm

import Module from '../../vendor/manifold/manifold.js';
import { v3 } from '../core/GeomMath.js';

class SolidKernelEngine {
  constructor() {
    this.wasm = null;
    this.ready = false;
    this._initPromise = null;
  }

  async init() {
    if (this.ready) return this.wasm;
    if (!this._initPromise) {
      this._initPromise = Module().then((m) => {
        m.setup();
        this.wasm = m;
        this.ready = true;
        return m;
      });
    }
    return this._initPromise;
  }

  isReady() {
    return this.ready && this.wasm != null;
  }

  /**
   * Chuyển đổi một SolidEntity ('extruded' hoặc 'mesh') sang đối tượng C++ Manifold ở hệ tọa độ thế giới (mm).
   * Lưu ý: Caller phải gọi `.delete()` sau khi dùng xong để giải phóng RAM WASM!
   */
  entityToManifold(solid) {
    if (!this.isReady() || !solid || solid.isFace2D()) return null;
    const { Manifold, CrossSection, Mesh } = this.wasm;

    if (solid.geomType === 'mesh' && solid.meshData) {
      const mesh = new Mesh({
        numProp: 3,
        vertProperties: new Float32Array(solid.meshData.positions),
        triVerts: new Uint32Array(solid.meshData.indices),
      });
      return new Manifold(mesh);
    }

    // Dạng 'extruded': tạo CrossSection 2D -> extrude(depth) -> transform(basis + origin)
    const cs = new CrossSection([solid.profile]);
    const localM = cs.extrude(solid.depth);
    cs.delete();

    const u = solid.axisU;
    const v = solid.axisV;
    const n = solid.axisN;
    const o = solid.origin;
    const mat = [
      u[0], u[1], u[2], 0,
      v[0], v[1], v[2], 0,
      n[0], n[1], n[2], 0,
      o[0], o[1], o[2], 1,
    ];
    const worldM = localM.transform(mat);
    localM.delete();
    return worldM;
  }

  /**
   * Tạo khối dao cắt (cutter Manifold) từ một mặt đa giác 2D (origin, axisU, axisV, axisN, profile)
   * đùn dọc theo hướng đẩy (wMin .. wMax). Dùng cho Push/Pull đục lỗ / khoét rãnh trực tiếp trên mặt khối!
   */
  buildExtrudedManifold(origin, axisU, axisV, axisN, profile, wMin, wMax) {
    if (!this.isReady()) return null;
    const { CrossSection } = this.wasm;
    const h = wMax - wMin;
    if (h < 0.05) return null;

    const cs = new CrossSection([profile]);
    const localM = cs.extrude(h);
    cs.delete();

    const o = v3.add(origin, v3.scale(axisN, wMin));
    const mat = [
      axisU[0], axisU[1], axisU[2], 0,
      axisV[0], axisV[1], axisV[2], 0,
      axisN[0], axisN[1], axisN[2], 0,
      o[0], o[1], o[2], 1,
    ];
    const worldM = localM.transform(mat);
    localM.delete();
    return worldM;
  }

  /**
   * Trích xuất dữ liệu mesh (positions, indices, sharpEdges, cornerVerts, volume, surfaceArea) từ Manifold.
   */
  extractMeshData(manifold) {
    if (!manifold || manifold.isEmpty()) return null;
    const out = manifold.getMesh();
    const numProp = out.numProp || 3;
    const vertCount = Math.floor(out.vertProperties.length / numProp);
    const positions = new Array(vertCount * 3);

    if (numProp === 3) {
      for (let i = 0; i < positions.length; i++) {
        positions[i] = Number(out.vertProperties[i].toFixed(3));
      }
    } else {
      for (let i = 0; i < vertCount; i++) {
        positions[i * 3] = Number(out.vertProperties[i * numProp].toFixed(3));
        positions[i * 3 + 1] = Number(out.vertProperties[i * numProp + 1].toFixed(3));
        positions[i * 3 + 2] = Number(out.vertProperties[i * numProp + 2].toFixed(3));
      }
    }

    const indices = Array.from(out.triVerts);
    const { sharpEdges, cornerVerts } = computeSharpFeatures(positions, indices);
    const volume = Number(manifold.volume().toFixed(1));
    const surfaceArea = Number(manifold.surfaceArea().toFixed(1));

    return {
      positions,
      indices,
      sharpEdges,
      cornerVerts,
      volume,
      surfaceArea,
    };
  }

  /**
   * Thực hiện phép Boolean Solid giữa targetSolid và danh sách otherSolids:
   * op: 'subtract' | 'union' | 'intersect'
   */
  booleanOp(op, targetSolid, otherSolids) {
    if (!this.isReady()) throw new Error('SolidKernel WASM chưa sẵn sàng.');
    if (!targetSolid || !otherSolids || otherSolids.length === 0) return null;

    let acc = this.entityToManifold(targetSolid);
    if (!acc) return null;

    try {
      for (const other of otherSolids) {
        const mOther = this.entityToManifold(other);
        if (!mOther) continue;
        let next = null;
        try {
          if (op === 'subtract') next = acc.subtract(mOther);
          else if (op === 'union') next = acc.add(mOther);
          else if (op === 'intersect') next = acc.intersect(mOther);
        } finally {
          mOther.delete();
        }
        acc.delete();
        acc = next;
        if (!acc || acc.isEmpty()) return { empty: true };
      }

      const meshData = this.extractMeshData(acc);
      if (!meshData) return { empty: true };
      return { empty: false, meshData };
    } finally {
      if (acc) acc.delete();
    }
  }

  /**
   * Khoét rãnh / Đục lỗ xuyên tấm trực tiếp trên targetSolid bằng một mặt 2D (faceSolid) đẩy sâu vào khối.
   * Mở rộng nhẹ 0.2mm ở mặt vào (để cắt sạch mặt biên không bị trùng coplanar) và nếu đẩy xuyên gần tới mặt đối diện -> tự cộng thêm 0.5mm để đục thủng sạch sẽ!
   */
  carveFaceIntoSolid(targetSolid, faceSolid, pushDistSigned) {
    if (!this.isReady()) return null;
    const targetM = this.entityToManifold(targetSolid);
    if (!targetM) return null;

    // Hướng đùn cắt từ faceSolid đi vào trong targetSolid
    const eps = 0.25;
    const wMin = pushDistSigned >= 0 ? -eps : (pushDistSigned - eps);
    const wMax = pushDistSigned >= 0 ? (pushDistSigned + eps) : eps;

    const cutterM = this.buildExtrudedManifold(
      faceSolid.origin,
      faceSolid.axisU,
      faceSolid.axisV,
      faceSolid.axisN,
      faceSolid.profile,
      wMin,
      wMax
    );
    if (!cutterM) {
      targetM.delete();
      return null;
    }

    let res = null;
    try {
      res = targetM.subtract(cutterM);
      if (!res || res.isEmpty()) return { empty: true };
      const meshData = this.extractMeshData(res);
      return meshData ? { empty: false, meshData } : { empty: true };
    } finally {
      targetM.delete();
      cutterM.delete();
      if (res) res.delete();
    }
  }

  /**
   * Offset đa giác 2D (dương = phình ra ngoài, âm = thụt vào trong) dùng C++ CrossSection.offset (hỗ trợ cả đa giác lõm!)
   */
  offsetPolygon2D(profile, deltaMm) {
    if (!this.isReady() || !profile || profile.length < 3) return null;
    if (Math.abs(deltaMm) < 0.2) return null;

    const { CrossSection } = this.wasm;
    const cs = new CrossSection([profile]);
    let off = null;
    try {
      off = cs.offset(deltaMm, 'Miter', 4.0, 0);
      const polys = off.toPolygons();
      if (!polys || polys.length === 0) return null;
      // Lấy vòng đa giác có diện tích lớn nhất
      let best = null;
      let bestArea = 0;
      for (const poly of polys) {
        if (poly.length < 3) continue;
        let area = 0;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          area += a[0] * b[1] - b[0] * a[1];
        }
        if (Math.abs(area) > bestArea) {
          bestArea = Math.abs(area);
          best = poly;
        }
      }
      return best && bestArea > 2.0 ? best : null;
    } finally {
      cs.delete();
      if (off) off.delete();
    }
  }

  /**
   * Phép Boolean 2D sạch tuyệt đối ('subtract' | 'union') bằng C++ CrossSection của manifold-3d.
   * Giữ nguyên tấm ván ở dạng 'extruded' (add_face + pushpull) -> 100% sạch trong SketchUp & ABF Nesting, 0 rác tam giác!
   */
  booleanPolygon2D(op, basePoly, otherPolys) {
    if (!this.isReady() || !Array.isArray(basePoly) || basePoly.length < 3) return null;
    if (!Array.isArray(otherPolys) || otherPolys.length === 0) return null;
    const { CrossSection } = this.wasm;

    // BẮT BUỘC chuẩn hóa ngược chiều kim đồng hồ (CCW, diện tích > 0) cho mọi đa giác 2D
    // vì CrossSection của manifold-3d coi đa giác CW là lỗ rỗng (gây lỗi 1 bên đánh được Chân Chó 1 bên không ăn!)
    const toCCW = (pts) => {
      let area = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      return area < 0 ? [...pts].reverse() : pts;
    };

    let acc = new CrossSection([toCCW(basePoly)]);
    try {
      for (const poly of otherPolys) {
        if (!Array.isArray(poly) || poly.length < 3) continue;
        const other = new CrossSection([toCCW(poly)]);
        let next = null;
        try {
          next = op === 'union' ? acc.add(other) : acc.subtract(other);
        } finally {
          other.delete();
        }
        acc.delete();
        acc = next;
      }

      const polys = acc.toPolygons();
      if (!polys || polys.length === 0) return null;

      // Lấy biên dạng ngoài có diện tích lớn nhất và làm sạch đỉnh trùng / cạnh siêu ngắn (< 0.12mm) tránh lỗi SketchUp tolerance
      let best = null;
      let bestArea = 0;
      for (const poly of polys) {
        if (poly.length < 3) continue;
        let area = 0;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          area += a[0] * b[1] - b[0] * a[1];
        }
        if (Math.abs(area) > bestArea) {
          bestArea = Math.abs(area);
          best = poly;
        }
      }
      if (!best || bestArea < 4.0) return null;

      // Dọn đỉnh quá sát nhau (< 0.12 mm) & làm tròn 0.01 mm
      const cleaned = [];
      for (const pt of best) {
        const rx = Math.round(pt[0] * 100) / 100;
        const ry = Math.round(pt[1] * 100) / 100;
        if (cleaned.length > 0) {
          const prev = cleaned[cleaned.length - 1];
          if (Math.hypot(rx - prev[0], ry - prev[1]) < 0.12) continue;
        }
        cleaned.push([rx, ry]);
      }
      while (cleaned.length > 2) {
        const first = cleaned[0];
        const last = cleaned[cleaned.length - 1];
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.12) cleaned.pop();
        else break;
      }
      return cleaned.length >= 3 ? cleaned : null;
    } finally {
      if (acc) acc.delete();
    }
  }
}

/**
 * Tìm các cạnh sắc nét (góc giữa 2 mặt kề > 12°) và các đỉnh góc thực sự cho bắt điểm Inference & hiển thị viền CAD.
 */
export function computeSharpFeatures(positions, indices) {
  const triCount = Math.floor(indices.length / 3);
  const normals = new Array(triCount);

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const a = [positions[i0], positions[i0 + 1], positions[i0 + 2]];
    const b = [positions[i1], positions[i1 + 1], positions[i1 + 2]];
    const c = [positions[i2], positions[i2 + 1], positions[i2 + 2]];
    const cr = v3.cross(v3.sub(b, a), v3.sub(c, a));
    const crLen = v3.len(cr);
    const maxEdge = Math.max(v3.dist(a, b), v3.dist(b, c), v3.dist(c, a));
    const altitude = maxEdge > 1e-6 ? crLen / maxEdge : 0;
    // Bỏ qua tam giác suy biến / mảnh hơn 0.05mm để không vẽ nhầm sọc chéo xuyên mặt phẳng
    normals[t] = (crLen > 1e-3 && altitude > 0.05) ? [cr[0] / crLen, cr[1] / crLen, cr[2] / crLen] : null;
  }

  // Map cạnh không hướng "minIdx_maxIdx" -> danh sách các tam giác chứa nó
  const edgeMap = new Map();
  for (let t = 0; t < triCount; t++) {
    if (!normals[t]) continue;
    const a = indices[t * 3];
    const b = indices[t * 3 + 1];
    const c = indices[t * 3 + 2];
    const pairs = [[a, b], [b, c], [c, a]];
    for (const [u, w] of pairs) {
      const k = u < w ? `${u}_${w}` : `${w}_${u}`;
      let list = edgeMap.get(k);
      if (!list) {
        list = { a: Math.min(u, w), b: Math.max(u, w), tris: [] };
        edgeMap.set(k, list);
      }
      list.tris.push(t);
    }
  }

  const cosThreshold = Math.cos((15 * Math.PI) / 180);
  const sharpEdges = [];
  const vertAdj = new Map(); // vertexIdx -> danh sách vector hướng các cạnh sắc nét đi qua đỉnh đó

  const getPt = (idx) => [positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]];

  for (const entry of edgeMap.values()) {
    let isSharp = entry.tris.length !== 2;
    if (!isSharp) {
      const n0 = normals[entry.tris[0]];
      const n1 = normals[entry.tris[1]];
      if (!n0 || !n1) {
        isSharp = false;
      } else if (v3.dot(n0, n1) < cosThreshold) {
        isSharp = true;
      }
    }
    if (isSharp) {
      const pA = getPt(entry.a);
      const pB = getPt(entry.b);
      if (v3.dist(pA, pB) < 0.1) continue;
      sharpEdges.push([pA, pB]);

      const dir = v3.norm(v3.sub(pB, pA));
      if (!vertAdj.has(entry.a)) vertAdj.set(entry.a, []);
      if (!vertAdj.has(entry.b)) vertAdj.set(entry.b, []);
      vertAdj.get(entry.a).push(dir);
      vertAdj.get(entry.b).push(v3.scale(dir, -1));
    }
  }

  // Lọc đỉnh góc thực (bỏ các đỉnh nằm giữa cạnh thẳng do tam giác hóa sinh ra)
  const cornerVerts = [];
  for (const [vIdx, dirs] of vertAdj.entries()) {
    if (dirs.length === 2 && Math.abs(v3.dot(dirs[0], dirs[1])) > 0.998) {
      continue; // Đỉnh nằm thẳng hàng giữa 1 cạnh -> bỏ qua để tránh rối bắt điểm
    }
    cornerVerts.push(getPt(vIdx));
  }

  return { sharpEdges, cornerVerts };
}

export const solidKernel = new SolidKernelEngine();
