// Thư viện toán học hình học 3D chuẩn mm cho SketchUp Mini (không phụ thuộc Three.js)

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
  },
  lerp: (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ],
  // Xoay vector v quanh trục đơn vị axis một góc rad (công thức Rodrigues)
  rotateAroundAxis: (v, axis, rad) => {
    const k = v3.norm(axis);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const kxv = v3.cross(k, v);
    const kdv = v3.dot(k, v);
    return [
      v[0] * cos + kxv[0] * sin + k[0] * kdv * (1 - cos),
      v[1] * cos + kxv[1] * sin + k[1] * kdv * (1 - cos),
      v[2] * cos + kxv[2] * sin + k[2] * kdv * (1 - cos),
    ];
  },
  // Xoay điểm p quanh tâm pivot & trục axis một góc rad
  rotatePoint: (p, pivot, axis, rad) => {
    const rel = v3.sub(p, pivot);
    return v3.add(pivot, v3.rotateAroundAxis(rel, axis, rad));
  },
};

/**
 * Tạo hệ cơ sở trực chuẩn (axisU, axisV, axisN) từ vector pháp tuyến normal.
 * Đảm bảo chuẩn SketchUp: với Z=(0,0,1) -> U=(1,0,0), V=(0,1,0); với mặt đứng -> U ngang, V lên +Z.
 */
export function buildPlaneBasis(normal) {
  const n = v3.norm(normal);
  if (Math.abs(n[2]) > 0.999) {
    const sign = n[2] >= 0 ? 1 : -1;
    return {
      axisU: [1, 0, 0],
      axisV: [0, sign, 0],
      axisN: [0, 0, sign],
    };
  }
  const worldZ = [0, 0, 1];
  const u = v3.norm(v3.cross(worldZ, n));
  const v = v3.norm(v3.cross(n, u));
  return { axisU: u, axisV: v, axisN: n };
}

/**
 * Tính diện tích có dấu của đa giác 2D [[u,v], ...] (dương nếu ngược chiều kim đồng hồ CCW)
 */
export function polygonSignedArea2D(poly) {
  let area = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

/**
 * Chuẩn hóa đa giác 2D luôn ngược chiều kim đồng hồ (CCW) để pháp tuyến ExtrudeGeometry luôn hướng ra ngoài
 */
export function ensureCCW2D(poly) {
  const copy = poly.map((p) => [p[0], p[1]]);
  if (polygonSignedArea2D(copy) < 0) copy.reverse();
  return copy;
}

/**
 * Tính pháp tuyến của đa giác 3D (phương pháp Newell) & kiểm tra độ đồng phẳng
 */
export function computePolygonPlane3D(pts) {
  if (!pts || pts.length < 3) return null;
  let nx = 0, ny = 0, nz = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const c = pts[i];
    const next = pts[(i + 1) % n];
    nx += (c[1] - next[1]) * (c[2] + next[2]);
    ny += (c[2] - next[2]) * (c[0] + next[0]);
    nz += (c[0] - next[0]) * (c[1] + next[1]);
  }
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-4) return null;
  let normal = [nx / len, ny / len, nz / len];
  // Nếu mặt nằm ngang thì ưu tiên pháp tuyến hướng lên +Z
  if (Math.abs(normal[2]) > 0.99 && normal[2] < 0) {
    normal = [-normal[0], -normal[1], -normal[2]];
  }
  const origin = [...pts[0]];
  let maxDev = 0;
  for (const p of pts) {
    const dev = Math.abs(v3.dot(v3.sub(p, origin), normal));
    if (dev > maxDev) maxDev = dev;
  }
  return { origin, normal, maxDev };
}

/**
 * Tìm giao điểm 2 đường thẳng 2D (p1 + t*d1) và (p2 + s*d2)
 */
export function intersectLines2D(p1, d1, p2, d2) {
  const det = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(det) < 1e-7) return null;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const t = (dx * d2[1] - dy * d2[0]) / det;
  return [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
}
