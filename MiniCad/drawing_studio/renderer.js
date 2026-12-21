/* global window */
// Bộ dựng bản vẽ kỹ thuật SVG khổ A4 ngang (297 x 210 mm)
// Hỗ trợ: Hình chiếu trực giao + DIM tự động + DIM bằng tay (snap cạnh chuẩn mm) + Trang List cấu kiện (3 cột) + Phụ kiện

(function () {
  const PAGE_W = 297;
  const PAGE_H = 210;
  const MARGIN = 6;
  const TB_H = 22;
  const WORK_W = PAGE_W - MARGIN * 2;
  const STD_SCALES = [10, 15, 20, 25, 30, 40, 50, 75, 100];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtMm(v) {
    return String(Math.round(Number(v) || 0));
  }

  function createDefaultCabinetLayout() {
    return {
      p1: [
        { id: 'plan',        type: 'top',         title: 'MẶT BẰNG',     x: 10,  y: 12,  w: 92,  h: 72,  scale: 'auto' },
        { id: 'front',       type: 'front',       title: 'MẶT ĐỨNG',     x: 106, y: 12,  w: 95,  h: 158, scale: 'auto' },
        { id: 'left',        type: 'left',        title: 'MẶT BÊN TRÁI', x: 205, y: 12,  w: 80,  h: 158, scale: 'auto' },
        { id: 'perspective', type: 'perspective', title: 'PHỐI CẢNH',    x: 10,  y: 90,  w: 92,  h: 80,  scale: 'auto' }
      ],
      p2: [
        { id: 'front_open',  type: 'front_open',  title: 'MẶT ĐỨNG KHÔNG CÁNH', x: 14,  y: 14, w: 148, h: 156, scale: 'auto' },
        { id: 'right',       type: 'right',       title: 'MẶT BÊN PHẢI',        x: 172, y: 14, w: 108, h: 156, scale: 'auto' }
      ]
    };
  }

  function pickScale(modelW, modelH, boxW, boxH, requestedScale) {
    if (requestedScale && requestedScale !== 'auto') {
      return Number(requestedScale) || 25;
    }
    const availW = Math.max(20, boxW - 22);
    const availH = Math.max(20, boxH - 24);
    const rawScale = Math.max(modelW / availW, modelH / availH);
    for (let i = 0; i < STD_SCALES.length; i++) {
      if (STD_SCALES[i] >= rawScale) return STD_SCALES[i];
    }
    return Math.ceil(rawScale / 10) * 10;
  }

  function getProjectionConfig(viewType, dims) {
    const W = dims.width || 1000;
    const D = dims.depth || 600;
    const H = dims.height || 2000;

    switch (viewType) {
      case 'front':
      case 'front_open':
        return { modelW: W, modelH: H, viewDir: [0, -1, 0], project: (p) => ({ u: p[0], v: p[2], depth: -p[1] }) };
      case 'top':
        return { modelW: W, modelH: D, viewDir: [0, 0, 1], project: (p) => ({ u: p[0], v: p[1], depth: p[2] }) };
      case 'left':
        return { modelW: D, modelH: H, viewDir: [-1, 0, 0], project: (p) => ({ u: D - p[1], v: p[2], depth: -p[0] }) };
      case 'right':
        return { modelW: D, modelH: H, viewDir: [1, 0, 0], project: (p) => ({ u: p[1], v: p[2], depth: p[0] }) };
      default:
        return { modelW: W, modelH: H, viewDir: [0, -1, 0], project: (p) => ({ u: p[0], v: p[2], depth: -p[1] }) };
    }
  }

  function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function tintColor(hex, role, useColor) {
    if (role === 'glass') return '#e6f5ff';
    if (!useColor) return '#ffffff';
    if (!hex || hex.toLowerCase() === '#ffffff') return '#f9f9f7';
    return hex;
  }

  function hexLuminance(hex) {
    const clean = (hex || '#ffffff').replace('#', '');
    if (clean.length !== 6 && clean.length !== 3) return 1.0;
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const n = parseInt(full, 16);
    if (isNaN(n)) return 1.0;
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  function drawDimH(x1, x2, yDim, yRef1, yRef2, label, color, fontSize) {
    const strokeCol = color || '#334155';
    const textCol = color || '#0f172a';
    const fs = Number(fontSize) || 2.5;
    const ext = 1.6;
    const tick = Math.max(0.8, fs * 0.42);
    const dir1 = yDim < yRef1 ? -1 : 1;
    const dir2 = yDim < yRef2 ? -1 : 1;
    const midX = (x1 + x2) / 2;
    const txtY = yDim - Math.max(0.9, fs * 0.42);

    return [
      `<g class="dim-line" stroke="${strokeCol}" stroke-width="0.16" fill="none">`,
      `<line x1="${x1.toFixed(2)}" y1="${yRef1.toFixed(2)}" x2="${x1.toFixed(2)}" y2="${(yDim + dir1 * ext).toFixed(2)}" />`,
      `<line x1="${x2.toFixed(2)}" y1="${yRef2.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${(yDim + dir2 * ext).toFixed(2)}" />`,
      `<line x1="${(x1 - 1.2).toFixed(2)}" y1="${yDim.toFixed(2)}" x2="${(x2 + 1.2).toFixed(2)}" y2="${yDim.toFixed(2)}" />`,
      `<line x1="${(x1 - tick).toFixed(2)}" y1="${(yDim + tick).toFixed(2)}" x2="${(x1 + tick).toFixed(2)}" y2="${(yDim - tick).toFixed(2)}" stroke-width="0.28" />`,
      `<line x1="${(x2 - tick).toFixed(2)}" y1="${(yDim + tick).toFixed(2)}" x2="${(x2 + tick).toFixed(2)}" y2="${(yDim - tick).toFixed(2)}" stroke-width="0.28" />`,
      `<text x="${midX.toFixed(2)}" y="${txtY.toFixed(2)}" text-anchor="middle" font-size="${fs.toFixed(2)}" font-weight="600" fill="${textCol}" stroke="#ffffff" stroke-width="0.9" paint-order="stroke">${esc(label)}</text>`,
      `</g>`
    ].join('');
  }

  function drawDimV(y1, y2, xDim, xRef1, xRef2, label, color, fontSize) {
    const strokeCol = color || '#334155';
    const textCol = color || '#0f172a';
    const fs = Number(fontSize) || 2.5;
    const ext = 1.6;
    const tick = Math.max(0.8, fs * 0.42);
    const dir1 = xDim < xRef1 ? -1 : 1;
    const dir2 = xDim < xRef2 ? -1 : 1;
    const midY = (y1 + y2) / 2;
    const txtX = xDim - Math.max(0.9, fs * 0.45);

    return [
      `<g class="dim-line" stroke="${strokeCol}" stroke-width="0.16" fill="none">`,
      `<line x1="${xRef1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${(xDim + dir1 * ext).toFixed(2)}" y2="${y1.toFixed(2)}" />`,
      `<line x1="${xRef2.toFixed(2)}" y1="${y2.toFixed(2)}" x2="${(xDim + dir2 * ext).toFixed(2)}" y2="${y2.toFixed(2)}" />`,
      `<line x1="${xDim.toFixed(2)}" y1="${(y1 - 1.2).toFixed(2)}" x2="${xDim.toFixed(2)}" y2="${(y2 + 1.2).toFixed(2)}" />`,
      `<line x1="${(xDim - tick).toFixed(2)}" y1="${(y1 + tick).toFixed(2)}" x2="${(xDim + tick).toFixed(2)}" y2="${(y1 - tick).toFixed(2)}" stroke-width="0.28" />`,
      `<line x1="${(xDim - tick).toFixed(2)}" y1="${(y2 + tick).toFixed(2)}" x2="${(xDim + tick).toFixed(2)}" y2="${(y2 - tick).toFixed(2)}" stroke-width="0.28" />`,
      `<text x="${txtX.toFixed(2)}" y="${midY.toFixed(2)}" text-anchor="middle" font-size="${fs.toFixed(2)}" font-weight="600" fill="${textCol}" stroke="#ffffff" stroke-width="0.9" paint-order="stroke" transform="rotate(-90 ${txtX.toFixed(2)} ${midY.toFixed(2)})">${esc(label)}</text>`,
      `</g>`
    ].join('');
  }

  // Vẽ một DIM thủ công (hỗ trợ chọn, kéo ra/vào, chỉnh cỡ chữ, xóa bằng phím Delete)
  function drawManualDim(d, isPreview, isSelected) {
    const col = isPreview ? '#2563eb' : (isSelected ? '#ea580c' : '#1d4ed8');
    const fs = Number(d.fontSize) || 2.5;
    const cls = `manual-dim-item${isSelected ? ' selected' : ''}`;
    const wrapAttr = isPreview ? 'pointer-events="none"' : `class="${cls}" data-dim-id="${esc(d.id)}"`;

    if (d.dir === 'h') {
      const hitX = Math.min(d.x1, d.x2) - 1;
      const hitW = Math.max(4, Math.abs(d.x2 - d.x1) + 2);
      const hitRect = isPreview
        ? ''
        : `<rect x="${hitX.toFixed(2)}" y="${(d.dimPos - fs - 2.5).toFixed(2)}" width="${hitW.toFixed(2)}" height="${(fs + 5).toFixed(2)}" fill="transparent" />`;
      return `<g ${wrapAttr}>${hitRect}${drawDimH(d.x1, d.x2, d.dimPos, d.y1, d.y2, fmtMm(d.lenMm), col, fs)}</g>`;
    }
    if (d.dir === 'v') {
      const hitY = Math.min(d.y1, d.y2) - 1;
      const hitH = Math.max(4, Math.abs(d.y2 - d.y1) + 2);
      const hitRect = isPreview
        ? ''
        : `<rect x="${(d.dimPos - fs - 2.5).toFixed(2)}" y="${hitY.toFixed(2)}" width="${(fs + 5).toFixed(2)}" height="${hitH.toFixed(2)}" fill="transparent" />`;
      return `<g ${wrapAttr}>${hitRect}${drawDimV(d.y1, d.y2, d.dimPos, d.x1, d.x2, fmtMm(d.lenMm), col, fs)}</g>`;
    }

    return '';
  }

  // Kiểm tra điểm (px, py) có nằm trong đa giác 2D (ray-casting) để lọc bỏ các cạnh bị che khuất phía sau tấm ván
  function pointInLoop(px, py, loop) {
    let inside = false;
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const xi = loop[i].sx;
      const yi = loop[i].sy;
      const xj = loop[j].sx;
      const yj = loop[j].sy;
      const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInPolygonLoops(px, py, loops) {
    if (!loops || loops.length === 0) return false;
    // Kiểm tra nằm trong vòng ngoài (loop 0) và KHÔNG nằm trong lỗ rỗng (loops 1..n)
    if (!pointInLoop(px, py, loops[0])) return false;
    for (let i = 1; i < loops.length; i++) {
      if (pointInLoop(px, py, loops[i])) return false;
    }
    return true;
  }

  function isEdgeOccluded(edge, sortedPolygons) {
    // Kiểm tra 3 điểm dọc theo cạnh (25%, 50%, 75%) xem có bị tấm nào phía trước che khuất hoàn toàn không
    const samples = [
      { x: edge.x1 + (edge.x2 - edge.x1) * 0.25, y: edge.y1 + (edge.y2 - edge.y1) * 0.25 },
      { x: (edge.x1 + edge.x2) * 0.5,            y: (edge.y1 + edge.y2) * 0.5 },
      { x: edge.x1 + (edge.x2 - edge.x1) * 0.75, y: edge.y1 + (edge.y2 - edge.y1) * 0.75 }
    ];

    let hiddenCount = 0;
    for (let s = 0; s < samples.length; s++) {
      const pt = samples[s];
      let ptHidden = false;
      for (let i = sortedPolygons.length - 1; i >= 0; i--) {
        const pg = sortedPolygons[i];
        // Chỉ xét các mặt ở phía TRƯỚC cạnh (depth lớn hơn ít nhất 1.5mm model) và không phải kính trong suốt
        if (pg.depth <= edge.depth + 1.5) break;
        if (pg.role === 'glass') continue;
        // Bỏ qua nhanh nếu ngoài bbox 2D (thu hẹp 0.12mm để không tự che cạnh biên của tấm cùng mặt phẳng)
        if (pt.x <= pg.minX + 0.12 || pt.x >= pg.maxX - 0.12 || pt.y <= pg.minY + 0.12 || pt.y >= pg.maxY - 0.12) {
          continue;
        }
        if (pointInPolygonLoops(pt.x, pt.y, pg.loops2d)) {
          ptHidden = true;
          break;
        }
      }
      if (ptHidden) hiddenCount += 1;
    }
    return hiddenCount === samples.length;
  }

  function renderOrthoView(cabinet, viewCfg, opts, isSelected, edgesOut) {
    const dims = cabinet.dimensions || { width: 1000, depth: 600, height: 2000 };
    const proj = getProjectionConfig(viewCfg.type, dims);
    const scale = pickScale(proj.modelW, proj.modelH, viewCfg.w, viewCfg.h, viewCfg.scale);
    const drawW = proj.modelW / scale;
    const drawH = proj.modelH / scale;

    const ox = viewCfg.x + (viewCfg.w - drawW) / 2;
    const oy = viewCfg.y + (viewCfg.h - 8 - drawH) / 2 + 4;

    const toSvgX = (u) => ox + u / scale;
    const toSvgY = (v) => oy + drawH - v / scale;

    const parts = (cabinet.parts || []).filter((p) => {
      if (viewCfg.type === 'front_open') {
        return p.role !== 'door' && p.role !== 'drawer_front' && p.role !== 'glass';
      }
      return true;
    });

    const polygons = [];
    const candidateEdges = [];
    const seenEdgeKeys = new Set();

    parts.forEach((part) => {
      (part.faces || []).forEach((f) => {
        if (dot3(f.n, proj.viewDir) <= 0.05) return;
        let depthSum = 0;
        let ptCount = 0;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const pathParts = [];
        const loops2d = [];

        (f.loops || []).forEach((loop) => {
          if (!loop || loop.length < 3) return;
          const projPts = loop.map((pt) => {
            const pr = proj.project(pt);
            const sx = toSvgX(pr.u);
            const sy = toSvgY(pr.v);
            depthSum += pr.depth;
            ptCount += 1;
            if (sx < minX) minX = sx;
            if (sx > maxX) maxX = sx;
            if (sy < minY) minY = sy;
            if (sy > maxY) maxY = sy;
            return { u: pr.u, v: pr.v, depth: pr.depth, sx, sy };
          });
          loops2d.push(projPts);

          const coords = projPts.map((p) => `${p.sx.toFixed(2)},${p.sy.toFixed(2)}`);
          pathParts.push(`M${coords[0]} L${coords.slice(1).join(' L')} Z`);
        });

        if (pathParts.length > 0 && ptCount > 0) {
          const avgDepth = depthSum / ptCount;
          polygons.push({
            depth: avgDepth,
            d: pathParts.join(' '),
            fill: tintColor(part.color, part.role, opts.useColor),
            role: part.role,
            loops2d,
            minX,
            maxX,
            minY,
            maxY
          });

          if (edgesOut) {
            loops2d.forEach((projPts) => {
              for (let i = 0; i < projPts.length; i++) {
                const a = projPts[i];
                const b = projPts[(i + 1) % projPts.length];
                const realLen = Math.hypot(b.u - a.u, b.v - a.v);
                if (realLen < 5) continue;
                const svgLen = Math.hypot(b.sx - a.sx, b.sy - a.sy);
                if (svgLen < 1.2) continue;

                let dir = 'd';
                if (Math.abs(a.sy - b.sy) < 0.25) dir = 'h';
                else if (Math.abs(a.sx - b.sx) < 0.25) dir = 'v';

                candidateEdges.push({
                  viewId: viewCfg.id,
                  x1: a.sx,
                  y1: a.sy,
                  x2: b.sx,
                  y2: b.sy,
                  u1: a.u,
                  v1: a.v,
                  u2: b.u,
                  v2: b.v,
                  depth: (a.depth + b.depth) * 0.5,
                  lenMm: Math.round(realLen),
                  dir
                });
              }
            });
          }
        }
      });
    });

    polygons.sort((a, b) => a.depth - b.depth);

    // Chỉ giữ lại các cạnh THỰC SỰ NHÌN THẤY (loại bỏ hoàn toàn cạnh bị che khuất sau tấm hồi/cánh)
    if (edgesOut && candidateEdges.length > 0) {
      candidateEdges.forEach((edge) => {
        if (isEdgeOccluded(edge, polygons)) return;
        const k1 = `${Math.round(edge.x1 * 10)},${Math.round(edge.y1 * 10)}|${Math.round(edge.x2 * 10)},${Math.round(edge.y2 * 10)}`;
        const k2 = `${Math.round(edge.x2 * 10)},${Math.round(edge.y2 * 10)}|${Math.round(edge.x1 * 10)},${Math.round(edge.y1 * 10)}`;
        if (seenEdgeKeys.has(k1) || seenEdgeKeys.has(k2)) return;
        seenEdgeKeys.add(k1);
        edgesOut.push(edge);
      });
    }
    const strokeW = Number(opts.strokeWidth || 0.22);
    const polySvg = polygons
      .map((pg) => {
        // Nếu bật Màu trên vật liệu tối (xám đậm / đen) -> dùng viền sáng tương phản để khe cánh & đường chia nổi rõ 100%
        const isDark = opts.useColor && hexLuminance(pg.fill) < 0.42;
        const edgeCol = isDark ? '#cbd5e1' : '#111827';
        const sw = isDark ? Math.max(strokeW, 0.26) : strokeW;
        return `<path d="${pg.d}" fill="${pg.fill}" fill-rule="evenodd" stroke="${edgeCol}" stroke-width="${sw}" stroke-linejoin="round" />`;
      })
      .join('');

    let symbolsSvg = '';
    if (opts.showSwing !== false && viewCfg.type === 'front') {
      parts.forEach((part) => {
        const bb = part.bbox;
        if (!bb) return;
        const x0 = toSvgX(bb.min_x);
        const x1 = toSvgX(bb.max_x);
        const y0 = toSvgY(bb.max_z);
        const y1 = toSvgY(bb.min_z);
        const ym = (y0 + y1) / 2;
        const xm = (x0 + x1) / 2;
        const fillCol = tintColor(part.color, part.role, opts.useColor);
        const swingCol = opts.useColor && hexLuminance(fillCol) < 0.42 ? '#e2e8f0' : '#64748b';

        if (part.role === 'door' || part.role === 'glass') {
          if (part.hinge_side === 'left') {
            symbolsSvg += `<polyline points="${x1.toFixed(2)},${y0.toFixed(2)} ${x0.toFixed(2)},${ym.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}" fill="none" stroke="${swingCol}" stroke-width="0.18" stroke-dasharray="1.8 1.2" />`;
          } else if (part.hinge_side === 'right') {
            symbolsSvg += `<polyline points="${x0.toFixed(2)},${y0.toFixed(2)} ${x1.toFixed(2)},${ym.toFixed(2)} ${x0.toFixed(2)},${y1.toFixed(2)}" fill="none" stroke="${swingCol}" stroke-width="0.18" stroke-dasharray="1.8 1.2" />`;
          }
        } else if (part.role === 'drawer_front') {
          symbolsSvg += `<line x1="${(xm - 3).toFixed(2)}" y1="${ym.toFixed(2)}" x2="${(xm + 3).toFixed(2)}" y2="${ym.toFixed(2)}" stroke="${swingCol}" stroke-width="0.25" />`;
        }
      });
    }

    let dimsSvg = '';
    if (opts.showDim) {
      dimsSvg += drawDimH(ox, ox + drawW, oy + drawH + 5.5, oy + drawH + 0.5, oy + drawH + 0.5, fmtMm(proj.modelW));
      dimsSvg += drawDimV(oy, oy + drawH, ox - 5.5, ox - 0.5, ox - 0.5, fmtMm(proj.modelH));

      if (viewCfg.type === 'front') {
        const doors = parts
          .filter((p) => (p.role === 'door' || p.role === 'glass') && p.bbox && p.bbox.dx > 80)
          .sort((a, b) => a.bbox.min_x - b.bbox.min_x);
        const distinctDoors = [];
        doors.forEach((d) => {
          const dup = distinctDoors.some((o) => Math.abs(o.bbox.min_x - d.bbox.min_x) < 15 && Math.abs(o.bbox.max_x - d.bbox.max_x) < 15);
          if (!dup) distinctDoors.push(d);
        });
        if (distinctDoors.length > 1) {
          distinctDoors.forEach((d) => {
            dimsSvg += drawDimH(toSvgX(d.bbox.min_x), toSvgX(d.bbox.max_x), oy - 4.5, oy - 0.5, oy - 0.5, fmtMm(d.bbox.dx));
          });
        }
      }

      if (viewCfg.type === 'front_open') {
        const verticals = parts
          .filter((p) => p.bbox && p.bbox.dx <= 40 && p.bbox.dz >= dims.height * 0.35)
          .sort((a, b) => a.bbox.min_x - b.bbox.min_x);
        if (verticals.length >= 2) {
          for (let i = 0; i < verticals.length - 1; i++) {
            const gap = verticals[i + 1].bbox.min_x - verticals[i].bbox.max_x;
            if (gap > 60) {
              dimsSvg += drawDimH(toSvgX(verticals[i].bbox.max_x), toSvgX(verticals[i + 1].bbox.min_x), oy - 4.5, oy - 0.5, oy - 0.5, fmtMm(gap));
            }
          }
        }
      }
    }

    const titleY = oy + drawH + (opts.showDim ? 11.5 : 5.5);
    const titleX = ox + drawW / 2;

    return [
      `<g class="svg-view-group ${isSelected ? 'selected' : ''}" data-view-id="${esc(viewCfg.id)}">`,
      `<rect class="view-frame-hover" x="${viewCfg.x.toFixed(2)}" y="${viewCfg.y.toFixed(2)}" width="${viewCfg.w.toFixed(2)}" height="${viewCfg.h.toFixed(2)}" fill="transparent" stroke="none" />`,
      polySvg,
      symbolsSvg,
      dimsSvg,
      `<text x="${titleX.toFixed(2)}" y="${titleY.toFixed(2)}" text-anchor="middle" font-size="3.1" font-weight="700" fill="#0f172a">${esc(viewCfg.title)} <tspan font-weight="400" font-size="2.4" fill="#475569">(1:${scale})</tspan></text>`,
      `</g>`
    ].join('');
  }

  function renderPerspectiveView(cabinet, viewCfg, isSelected) {
    const imgPad = 3;
    const imgX = viewCfg.x + imgPad;
    const imgY = viewCfg.y + imgPad;
    const imgW = viewCfg.w - imgPad * 2;
    const imgH = viewCfg.h - 10;
    const titleX = viewCfg.x + viewCfg.w / 2;
    const titleY = viewCfg.y + viewCfg.h - 2.2;

    const inner = cabinet.perspective_image
      ? `<image href="${cabinet.perspective_image}" x="${imgX.toFixed(2)}" y="${imgY.toFixed(2)}" width="${imgW.toFixed(2)}" height="${imgH.toFixed(2)}" preserveAspectRatio="xMidYMid meet" />`
      : `<rect x="${imgX.toFixed(2)}" y="${imgY.toFixed(2)}" width="${imgW.toFixed(2)}" height="${imgH.toFixed(2)}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.2" stroke-dasharray="1.5 1.5" />
         <text x="${titleX.toFixed(2)}" y="${(imgY + imgH / 2).toFixed(2)}" text-anchor="middle" font-size="2.6" fill="#64748b">Bấm "Chụp view" để lấy ảnh 3D</text>`;

    return [
      `<g class="svg-view-group ${isSelected ? 'selected' : ''}" data-view-id="${esc(viewCfg.id)}">`,
      `<rect class="view-frame-hover" x="${viewCfg.x.toFixed(2)}" y="${viewCfg.y.toFixed(2)}" width="${viewCfg.w.toFixed(2)}" height="${viewCfg.h.toFixed(2)}" fill="transparent" stroke="none" />`,
      inner,
      `<text x="${titleX.toFixed(2)}" y="${titleY.toFixed(2)}" text-anchor="middle" font-size="3.1" font-weight="700" fill="#0f172a">${esc(viewCfg.title)}</text>`,
      `</g>`
    ].join('');
  }

  function formatHardwareShort(cabinet) {
    const list = cabinet.hardware || [];
    if (list.length === 0) return '';
    return list
      .map((h) => {
        const shortName = h.name
          .replace('Bản lề thẳng (Loại A)', 'BL Thẳng(A)')
          .replace('Bản lề cong vừa (Loại B)', 'BL Cong vừa(B)')
          .replace('Bản lề cong hẳn (Loại C)', 'BL Cong hẳn(C)')
          .replace('Bản lề khung nhôm', 'BL Nhôm')
          .replace('Dây LED + Máng nhôm LED', 'LED')
          .replace('Ray ngăn kéo ', 'Ray ');
        return `${shortName} ×${h.qty}${h.unit === 'm' ? 'm' : ''}`;
      })
      .join(' | ');
  }

  // Khung tên tinh giản (chỉ giữ Tên dự án, Khách hàng, Tên sản phẩm, Phụ kiện, SL, A4 • mm, Trang)
  function renderTitleBlock(tb, pageMeta) {
    const x = MARGIN;
    const y = PAGE_H - MARGIN - TB_H;
    const w = WORK_W;
    const h = TB_H;

    const c1 = 92;
    const c2 = 136;
    const c3 = w - c1 - c2;

    const x1 = x + c1;
    const x2 = x1 + c2;
    const midY = y + h / 2;

    return [
      `<g class="title-block" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#0f172a" stroke-width="0.4" />`,
      `<line x1="${x1}" y1="${y}" x2="${x1}" y2="${y + h}" stroke="#0f172a" stroke-width="0.25" />`,
      `<line x1="${x2}" y1="${y}" x2="${x2}" y2="${y + h}" stroke="#0f172a" stroke-width="0.25" />`,
      `<line x1="${x}" y1="${midY}" x2="${x + w}" y2="${midY}" stroke="#0f172a" stroke-width="0.22" />`,

      `<text x="${x + 2.5}" y="${y + 3.6}" font-size="2.0" fill="#64748b">CÔNG TRÌNH / KHÁCH HÀNG</text>`,
      `<text x="${x + 2.5}" y="${y + 8.8}" font-size="3.1" font-weight="700" fill="#0f172a">${esc(tb.projectName || 'Dự án nội thất')}</text>`,
      `<text x="${x + 2.5}" y="${midY + 3.6}" font-size="2.0" fill="#64748b">ĐỊA CHỈ • SĐT</text>`,
      `<text x="${x + 2.5}" y="${midY + 8.8}" font-size="2.55" font-weight="600" fill="#0f172a">${esc([tb.address, tb.phone].filter(Boolean).join(' • ') || tb.client || '—')}</text>`,

      `<text x="${x1 + 2.5}" y="${y + 3.6}" font-size="2.0" fill="#64748b">TÊN SẢN PHẨM</text>`,
      `<text x="${x1 + 2.5}" y="${y + 8.8}" font-size="3.2" font-weight="700" fill="#0f172a">${esc(pageMeta.productName || 'DANH MỤC SẢN PHẨM')}</text>`,
      `<text x="${x1 + 2.5}" y="${midY + 3.6}" font-size="2.0" fill="#64748b">PHỤ KIỆN / GHI CHÚ</text>`,
      `<text x="${x1 + 2.5}" y="${midY + 8.6}" font-size="2.4" fill="#1e293b">${esc(pageMeta.hardwareNote || 'Đơn vị: mm')}</text>`,

      `<text x="${x2 + 2.5}" y="${y + 3.6}" font-size="2.0" fill="#64748b">SỐ LƯỢNG • KHỔ</text>`,
      `<text x="${x2 + c3 / 2}" y="${y + 8.8}" text-anchor="middle" font-size="3.1" font-weight="700" fill="#0f172a">${esc(pageMeta.qtyLabel || '—')}  •  A4 (mm)</text>`,
      `<text x="${x2 + 2.5}" y="${midY + 3.6}" font-size="2.0" fill="#64748b">TRANG</text>`,
      `<text x="${x2 + c3 / 2}" y="${midY + 8.8}" text-anchor="middle" font-size="3.2" font-weight="700" fill="#0f172a">${esc(pageMeta.pageNumberLabel || '1/1')}</text>`,
      `</g>`
    ].join('');
  }

  // Trang 00: Ảnh tổng thể phòng (Key Plan) + Ghim đánh số [01], [02], [03] tự động theo tọa độ 3D (kéo thả chỉnh vị trí được)
  function renderRoomOverviewSvg(project, pageNumberLabel) {
    const tb = project.titleBlock || {};
    const room = project.roomOverview || {};
    const cabinets = project.cabinets || [];

    const frameX = MARGIN + 4;
    const frameY = MARGIN + 13;
    const frameW = WORK_W - 8;
    const legendH = 14;
    const frameH = PAGE_H - MARGIN - TB_H - frameY - legendH - 3;

    // Tính khung ảnh thực tế khớp tỷ lệ aspect để tọa độ (u, v) khớp chính xác từng mm
    const aspect = Number(room.aspect) || (frameW / frameH);
    let imgW = frameW;
    let imgH = imgW / aspect;
    if (imgH > frameH) {
      imgH = frameH;
      imgW = imgH * aspect;
    }
    const imgX = frameX + (frameW - imgW) / 2;
    const imgY = frameY + (frameH - imgH) / 2;

    const imgSvg = room.image
      ? `<image href="${room.image}" x="${imgX.toFixed(2)}" y="${imgY.toFixed(2)}" width="${imgW.toFixed(2)}" height="${imgH.toFixed(2)}" preserveAspectRatio="none" />`
      : `<rect x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.3" stroke-dasharray="2 2" />
         <text x="${PAGE_W / 2}" y="${frameY + frameH / 2}" text-anchor="middle" font-size="3.4" fill="#64748b">Xoay SketchUp nhìn bao quát cả phòng rồi bấm "🏠 Chụp phòng"</text>`;

    // Vẽ các ghim đánh số [01] Tủ áo, [02] Giường, [03] Bàn...
    const markers = room.markers || [];
    let pinsSvg = '';
    markers.forEach((mk) => {
      const idx = cabinets.findIndex((c) => c.id === mk.cabinetId);
      if (idx < 0) return;
      const cab = cabinets[idx];
      const stt = String(idx + 1).padStart(2, '0');
      const px = imgX + (Number(mk.u) || 0.5) * imgW;
      const py = imgY + (Number(mk.v) || 0.5) * imgH;
      const label = `${stt}. ${cab.name || 'Sản phẩm'}`;
      const pillW = Math.min(56, Math.max(20, label.length * 1.55 + 7));

      pinsSvg += [
        `<g class="room-pin-item" data-pin-cab="${esc(mk.cabinetId)}" style="cursor:move;">`,
        `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="1.4" fill="#7c3aed" stroke="#ffffff" stroke-width="0.5" />`,
        `<rect x="${(px - pillW / 2).toFixed(2)}" y="${(py - 8.2).toFixed(2)}" width="${pillW.toFixed(2)}" height="6.2" rx="3.1" fill="#7c3aed" stroke="#ffffff" stroke-width="0.45" />`,
        `<text x="${px.toFixed(2)}" y="${(py - 4.1).toFixed(2)}" text-anchor="middle" font-size="2.6" font-weight="700" fill="#ffffff">${esc(label.slice(0, 28))}</text>`,
        `</g>`
      ].join('');
    });

    // Dải chú thích vị trí ngay phía trên Khung tên
    const legY = PAGE_H - MARGIN - TB_H - legendH - 1.5;
    let legSvg = `<rect x="${frameX}" y="${legY.toFixed(2)}" width="${frameW}" height="${legendH}" fill="#f8fafc" stroke="#0f172a" stroke-width="0.22" />`;
    legSvg += `<text x="${frameX + 2.5}" y="${(legY + 4.3).toFixed(2)}" font-size="2.2" font-weight="700" fill="#475569">CHÚ THÍCH VỊ TRÍ LẮP ĐẶT (Kéo thả nhãn tím trên ảnh nếu cần chỉnh vị trí):</text>`;

    const legendItems = cabinets.map((c, i) => {
      const d = c.dimensions || {};
      return `[${String(i + 1).padStart(2, '0')}] ${c.name} (${fmtMm(d.width)}×${fmtMm(d.depth)}×${fmtMm(d.height)})`;
    });
    const legendLine = legendItems.join('   •   ');
    legSvg += `<text x="${frameX + 2.5}" y="${(legY + 10.2).toFixed(2)}" font-size="2.55" font-weight="600" fill="#0f172a">${esc(legendLine.slice(0, 155))}</text>`;

    return {
      svg: [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
        `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
        `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
        `<text x="${PAGE_W / 2}" y="${MARGIN + 9.5}" text-anchor="middle" font-size="4.6" font-weight="700" fill="#0f172a">TỔNG THỂ PHÒNG &amp; ĐỊNH VỊ LẮP ĐẶT (KEY PLAN)</text>`,
        `<rect x="${imgX.toFixed(2)}" y="${imgY.toFixed(2)}" width="${imgW.toFixed(2)}" height="${imgH.toFixed(2)}" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.25" />`,
        imgSvg,
        pinsSvg,
        legSvg,
        renderTitleBlock(tb, {
          productName: 'TỔNG THỂ PHÒNG (KEY PLAN)',
          qtyLabel: `${cabinets.length} món`,
          pageNumberLabel,
          hardwareNote: 'Sơ đồ vị trí lắp đặt các hạng mục trong phòng'
        }),
        `</svg>`
      ].join(''),
      imgRect: { x: imgX, y: imgY, w: imgW, h: imgH }
    };
  }

  // Trang 0: Danh mục sản phẩm
  function renderCatalogSvg(project, pageNumberLabel) {
    const cabinets = project.cabinets || [];
    const tb = project.titleBlock || {};
    const startX = MARGIN + 7;
    const startY = MARGIN + 17;
    const tableW = WORK_W - 14;
    const cols = [
      { label: 'STT', w: 12, align: 'middle' },
      { label: 'TÊN SẢN PHẨM', w: 68, align: 'start' },
      { label: 'R × S × C (mm)', w: 42, align: 'middle' },
      { label: 'SL', w: 12, align: 'middle' },
      { label: 'PHỤ KIỆN KÈM THEO', w: 92, align: 'start' },
      { label: 'GHI CHÚ', w: tableW - 226, align: 'start' }
    ];

    let rowsSvg = '';
    let curY = startY;
    const headerH = 8.5;
    const rowH = 8.2;

    rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${headerH}" fill="#e2e8f0" stroke="#0f172a" stroke-width="0.28" />`;
    let cx = startX;
    cols.forEach((col) => {
      const tx = col.align === 'middle' ? cx + col.w / 2 : cx + 2;
      rowsSvg += `<line x1="${cx}" y1="${curY}" x2="${cx}" y2="${curY + headerH}" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${tx}" y="${curY + 5.5}" text-anchor="${col.align}" font-size="2.6" font-weight="700" fill="#0f172a">${col.label}</text>`;
      cx += col.w;
    });
    curY += headerH;

    if (cabinets.length === 0) {
      rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="18" fill="#f8fafc" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${startX + tableW / 2}" y="${curY + 10.5}" text-anchor="middle" font-size="3.1" fill="#64748b">Chưa có tủ nào — Chọn tủ trong SketchUp rồi bấm "📥 Nạp tủ"</text>`;
    } else {
      cabinets.forEach((cab, idx) => {
        const d = cab.dimensions || {};
        const hw = formatHardwareShort(cab) || '—';
        const vals = [
          String(idx + 1).padStart(2, '0'),
          cab.name || 'Tủ nội thất',
          `${fmtMm(d.width)} × ${fmtMm(d.depth)} × ${fmtMm(d.height)}`,
          String(cab.quantity || 1),
          hw,
          cab.note || ''
        ];
        rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${rowH}" fill="${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}" stroke="#0f172a" stroke-width="0.2" />`;
        let rx = startX;
        cols.forEach((col, ci) => {
          const tx = col.align === 'middle' ? rx + col.w / 2 : rx + 2;
          rowsSvg += `<line x1="${rx}" y1="${curY}" x2="${rx}" y2="${curY + rowH}" stroke="#0f172a" stroke-width="0.18" />`;
          rowsSvg += `<text x="${tx}" y="${curY + 5.3}" text-anchor="${col.align}" font-size="2.45" fill="#0f172a">${esc(vals[ci])}</text>`;
          rx += col.w;
        });
        curY += rowH;
      });
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
      `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
      `<text x="${PAGE_W / 2}" y="${MARGIN + 10.5}" text-anchor="middle" font-size="5.0" font-weight="700" fill="#0f172a">DANH MỤC SẢN PHẨM NỘI THẤT</text>`,
      rowsSvg,
      renderTitleBlock(tb, {
        productName: 'DANH MỤC SẢN PHẨM',
        qtyLabel: `${cabinets.length} mục`,
        pageNumberLabel,
        hardwareNote: tb.note || 'Đơn vị: mm'
      }),
      `</svg>`
    ].join('');
  }

  // Chia danh sách cấu kiện thành nhiều trang: mỗi trang gồm 2 bảng song song x 18 dòng = 36 tấm/trang
  function paginateCabinetParts(cabinet) {
    const parts = cabinet.parts || [];
    const MAX_PER_PAGE = 36;
    if (parts.length === 0) return [{ items: [] }];

    const chunks = [];
    for (let i = 0; i < parts.length; i += MAX_PER_PAGE) {
      chunks.push({ items: parts.slice(i, i + MAX_PER_PAGE) });
    }
    return chunks;
  }

  // Trang List cấu kiện của Group: dàn 2 bảng 3 cột song song (ID TẤM | TÊN TẤM | GHI CHÚ) tận dụng tối đa khổ A4 ngang
  function renderPartListSheetSvg(project, cabinet, pageNumberLabel, chunkIndex) {
    const tb = project.titleBlock || {};
    const parts = cabinet.parts || [];
    const chunks = paginateCabinetParts(cabinet);
    const chunk = chunks[chunkIndex] || { items: [] };
    const list = chunk.items;

    const startX = MARGIN + 5;
    const startY = MARGIN + 15;
    const totalW = WORK_W - 10;
    const gap = 5;
    const halfW = (totalW - gap) / 2;
    const ROWS_PER_COL = 18;
    const headerH = 8.0;
    const rowH = 7.7;

    function buildTableBlock(x, y, w, items) {
      const cId = 15;
      const cName = 62;
      let svg = '';
      svg += `<rect x="${x.toFixed(2)}" y="${y}" width="${w.toFixed(2)}" height="${headerH}" fill="#e2e8f0" stroke="#0f172a" stroke-width="0.28" />`;
      svg += `<line x1="${(x + cId).toFixed(2)}" y1="${y}" x2="${(x + cId).toFixed(2)}" y2="${y + headerH}" stroke="#0f172a" stroke-width="0.2" />`;
      svg += `<line x1="${(x + cId + cName).toFixed(2)}" y1="${y}" x2="${(x + cId + cName).toFixed(2)}" y2="${y + headerH}" stroke="#0f172a" stroke-width="0.2" />`;
      svg += `<text x="${(x + cId / 2).toFixed(2)}" y="${y + 5.3}" text-anchor="middle" font-size="2.5" font-weight="700" fill="#0f172a">ID TẤM</text>`;
      svg += `<text x="${(x + cId + 2).toFixed(2)}" y="${y + 5.3}" font-size="2.5" font-weight="700" fill="#0f172a">TÊN TẤM</text>`;
      svg += `<text x="${(x + cId + cName + 2).toFixed(2)}" y="${y + 5.3}" font-size="2.5" font-weight="700" fill="#0f172a">GHI CHÚ</text>`;

      let cy = y + headerH;
      items.forEach((p, idx) => {
        svg += `<rect x="${x.toFixed(2)}" y="${cy.toFixed(2)}" width="${w.toFixed(2)}" height="${rowH.toFixed(2)}" fill="${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}" stroke="#0f172a" stroke-width="0.18" />`;
        svg += `<line x1="${(x + cId).toFixed(2)}" y1="${cy.toFixed(2)}" x2="${(x + cId).toFixed(2)}" y2="${(cy + rowH).toFixed(2)}" stroke="#0f172a" stroke-width="0.16" />`;
        svg += `<line x1="${(x + cId + cName).toFixed(2)}" y1="${cy.toFixed(2)}" x2="${(x + cId + cName).toFixed(2)}" y2="${(cy + rowH).toFixed(2)}" stroke="#0f172a" stroke-width="0.16" />`;
        const ty = cy + 5.2;
        svg += `<text x="${(x + cId / 2).toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="middle" font-size="2.45" font-weight="700" fill="#0f172a">${esc(p.panel_id || p.id)}</text>`;
        svg += `<text x="${(x + cId + 2).toFixed(2)}" y="${ty.toFixed(2)}" font-size="2.35" fill="#0f172a">${esc(p.name)}</text>`;
        svg += `<text x="${(x + cId + cName + 2).toFixed(2)}" y="${ty.toFixed(2)}" font-size="2.25" fill="#334155">${esc(p.note || '')}</text>`;
        cy += rowH;
      });
      return svg;
    }

    const leftItems = list.slice(0, ROWS_PER_COL);
    const rightItems = list.slice(ROWS_PER_COL, ROWS_PER_COL * 2);

    let tablesSvg = buildTableBlock(startX, startY, halfW, leftItems);
    // Luôn dàn sẵn bảng thứ 2 bên phải cho cân đối khổ A4 ngang (nếu có dữ liệu thì điền, chưa có thì giữ khung header gọn)
    tablesSvg += buildTableBlock(startX + halfW + gap, startY, halfW, rightItems);

    const hwShort = formatHardwareShort(cabinet) || (tb.note || 'Đơn vị: mm');
    const chunkLabel = chunks.length > 1 ? ` — Trang ${chunkIndex + 1}/${chunks.length}` : '';

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
      `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
      `<text x="${PAGE_W / 2}" y="${MARGIN + 10}" text-anchor="middle" font-size="4.4" font-weight="700" fill="#0f172a">DANH SÁCH CẤU KIỆN — ${esc(cabinet.name).toUpperCase()} (${parts.length} TẤM${chunkLabel})</text>`,
      tablesSvg,
      renderTitleBlock(tb, {
        productName: `${cabinet.name} (List cấu kiện)`,
        qtyLabel: String(cabinet.quantity || 1),
        pageNumberLabel,
        hardwareNote: hwShort
      }),
      `</svg>`
    ].join('');
  }

  // Trang riêng: Bảng thống kê Phụ kiện kèm theo của sản phẩm
  function renderHardwareSheetSvg(project, cabinet, pageNumberLabel) {
    const tb = project.titleBlock || {};
    const hardware = cabinet.hardware || [];
    const cabQty = Number(cabinet.quantity || 1);

    const startX = MARGIN + 8;
    const startY = MARGIN + 18;
    const tableW = WORK_W - 16;
    const cols = [
      { label: 'STT', w: 14, align: 'middle' },
      { label: 'NHÓM PHỤ KIỆN', w: 38, align: 'start' },
      { label: 'TÊN PHỤ KIỆN', w: 96, align: 'start' },
      { label: 'SL / 1 TỦ', w: 24, align: 'middle' },
      { label: 'TỔNG SL', w: 24, align: 'middle' },
      { label: 'ĐƠN VỊ', w: 20, align: 'middle' },
      { label: 'GHI CHÚ', w: tableW - 216, align: 'start' }
    ];

    let rowsSvg = '';
    let curY = startY;
    const headerH = 9.0;
    const rowH = 8.8;

    rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${headerH}" fill="#e2e8f0" stroke="#0f172a" stroke-width="0.28" />`;
    let cx = startX;
    cols.forEach((col) => {
      const tx = col.align === 'middle' ? cx + col.w / 2 : cx + 2.5;
      rowsSvg += `<line x1="${cx}" y1="${curY}" x2="${cx}" y2="${curY + headerH}" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${tx}" y="${curY + 5.8}" text-anchor="${col.align}" font-size="2.7" font-weight="700" fill="#0f172a">${col.label}</text>`;
      cx += col.w;
    });
    curY += headerH;

    if (hardware.length === 0) {
      rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="18" fill="#f8fafc" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${startX + tableW / 2}" y="${curY + 10.5}" text-anchor="middle" font-size="3.0" fill="#64748b">Chưa phát hiện phụ kiện nào trong tủ này — Kiểm tra từ khóa ở tab "Nhận diện".</text>`;
    } else {
      hardware.forEach((h, idx) => {
        const totalQty = Math.round(Number(h.qty || 0) * cabQty * 100) / 100;
        const vals = [
          String(idx + 1).padStart(2, '0'),
          h.category || 'Phụ kiện',
          h.name || '',
          String(h.qty),
          String(totalQty),
          h.unit || 'cái',
          h.note || ''
        ];
        rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${rowH}" fill="${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}" stroke="#0f172a" stroke-width="0.2" />`;
        let rx = startX;
        cols.forEach((col, ci) => {
          const tx = col.align === 'middle' ? rx + col.w / 2 : rx + 2.5;
          const fw = ci === 2 || ci === 4 ? '600' : '400';
          rowsSvg += `<line x1="${rx}" y1="${curY}" x2="${rx}" y2="${curY + rowH}" stroke="#0f172a" stroke-width="0.18" />`;
          rowsSvg += `<text x="${tx}" y="${curY + 5.8}" text-anchor="${col.align}" font-size="2.7" font-weight="${fw}" fill="#0f172a">${esc(vals[ci])}</text>`;
          rx += col.w;
        });
        curY += rowH;
      });
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
      `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
      `<text x="${PAGE_W / 2}" y="${MARGIN + 11}" text-anchor="middle" font-size="4.8" font-weight="700" fill="#0f172a">BẢNG TỔNG HỢP PHỤ KIỆN — ${esc(cabinet.name).toUpperCase()}</text>`,
      rowsSvg,
      renderTitleBlock(tb, {
        productName: `${cabinet.name} (Phụ kiện)`,
        qtyLabel: String(cabQty),
        pageNumberLabel,
        hardwareNote: `${hardware.length} hạng mục phụ kiện`
      }),
      `</svg>`
    ].join('');
  }

  // Trang 1/3 & 2/3 của tủ (trả về { svg, edges })
  function renderCabinetSheetSvg(project, cabinet, pageKey, pageNumberLabel, selectedViewId, selectedDimId, manualDimOverlay) {
    const tb = project.titleBlock || {};
    const opts = project.viewOptions || { showDim: true, showSwing: true, useColor: false, strokeWidth: 0.22 };
    if (!cabinet.layout) cabinet.layout = createDefaultCabinetLayout();
    const views = cabinet.layout[pageKey] || [];

    const edges = [];
    const viewsSvg = views
      .map((v) => {
        const isSel = selectedViewId && selectedViewId === v.id;
        if (v.type === 'perspective') return renderPerspectiveView(cabinet, v, isSel);
        return renderOrthoView(cabinet, v, opts, isSel, edges);
      })
      .join('');

    const manualDims = (cabinet.manualDims && cabinet.manualDims[pageKey]) || [];
    const manualDimsSvg = manualDims.map((d) => drawManualDim(d, false, selectedDimId === d.id)).join('');
    const overlaySvg = manualDimOverlay || '';

    const hwText = formatHardwareShort(cabinet) || cabinet.note || tb.note || 'Đơn vị: mm';

    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
      `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
      viewsSvg,
      `<g class="manual-dims-layer">${manualDimsSvg}</g>`,
      `<g id="dim-preview-layer">${overlaySvg}</g>`,
      renderTitleBlock(tb, {
        productName: cabinet.name,
        qtyLabel: String(cabinet.quantity || 1),
        pageNumberLabel,
        hardwareNote: hwText
      }),
      `</svg>`
    ].join('');

    return { svg, edges };
  }

  // Gom tổng hợp phụ kiện toàn bộ công trình (cộng dồn tất cả Group/Tủ + ghi rõ phân bổ từng tủ)
  function aggregateProjectHardware(project) {
    const map = new Map();
    (project.cabinets || []).forEach((cab) => {
      const cQty = Math.max(1, Number(cab.quantity || 1));
      const cName = cab.name || 'Sản phẩm';
      (cab.hardware || []).forEach((h) => {
        const addQty = Number(h.qty || 0) * cQty;
        if (addQty <= 0) return;
        const key = `${h.category || 'Phụ kiện'}|${h.name || ''}|${h.unit || 'cái'}`;
        if (!map.has(key)) {
          map.set(key, {
            category: h.category || 'Phụ kiện',
            name: h.name || '',
            unit: h.unit || 'cái',
            totalQty: 0,
            byCab: new Map()
          });
        }
        const entry = map.get(key);
        entry.totalQty += addQty;
        entry.byCab.set(cName, (entry.byCab.get(cName) || 0) + addQty);
      });
    });

    return Array.from(map.values()).map((e) => {
      const totalRounded = Math.round(e.totalQty * 100) / 100;
      const breakdown = Array.from(e.byCab.entries())
        .map(([cn, q]) => `${cn}: ${Math.round(q * 100) / 100}`)
        .join(' • ');
      return {
        category: e.category,
        name: e.name,
        unit: e.unit,
        totalQty: totalRounded,
        breakdown
      };
    });
  }

  // Trang Tổng hợp Phụ kiện toàn công trình (để cầm 1 tờ đi nhặt đồ kho cho cả nhà)
  function renderProjectHardwareSheetSvg(project, pageNumberLabel) {
    const tb = project.titleBlock || {};
    const items = aggregateProjectHardware(project);
    const totalCabs = (project.cabinets || []).reduce((s, c) => s + Math.max(1, Number(c.quantity || 1)), 0);

    const startX = MARGIN + 8;
    const startY = MARGIN + 18;
    const tableW = WORK_W - 16;
    const cols = [
      { label: 'STT', w: 14, align: 'middle' },
      { label: 'NHÓM PHỤ KIỆN', w: 36, align: 'start' },
      { label: 'TÊN PHỤ KIỆN', w: 86, align: 'start' },
      { label: 'TỔNG SL', w: 22, align: 'middle' },
      { label: 'ĐƠN VỊ', w: 18, align: 'middle' },
      { label: 'PHÂN BỔ THEO TỦ / GHI CHÚ', w: tableW - 176, align: 'start' }
    ];

    let rowsSvg = '';
    let curY = startY;
    const headerH = 9.0;
    const rowH = 8.6;

    rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${headerH}" fill="#e2e8f0" stroke="#0f172a" stroke-width="0.28" />`;
    let cx = startX;
    cols.forEach((col) => {
      const tx = col.align === 'middle' ? cx + col.w / 2 : cx + 2.5;
      rowsSvg += `<line x1="${cx}" y1="${curY}" x2="${cx}" y2="${curY + headerH}" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${tx}" y="${curY + 5.8}" text-anchor="${col.align}" font-size="2.65" font-weight="700" fill="#0f172a">${col.label}</text>`;
      cx += col.w;
    });
    curY += headerH;

    if (items.length === 0) {
      rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="18" fill="#f8fafc" stroke="#0f172a" stroke-width="0.22" />`;
      rowsSvg += `<text x="${startX + tableW / 2}" y="${curY + 10.5}" text-anchor="middle" font-size="3.0" fill="#64748b">Chưa phát hiện phụ kiện nào trong công trình — Kiểm tra từ khóa ở tab "Nhận diện".</text>`;
    } else {
      const maxRows = 16;
      items.slice(0, maxRows).forEach((h, idx) => {
        const noteStr = h.breakdown.length > 54 ? `${h.breakdown.slice(0, 52)}…` : h.breakdown;
        const vals = [
          String(idx + 1).padStart(2, '0'),
          h.category,
          h.name,
          String(h.totalQty),
          h.unit,
          noteStr
        ];
        rowsSvg += `<rect x="${startX}" y="${curY}" width="${tableW}" height="${rowH}" fill="${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}" stroke="#0f172a" stroke-width="0.2" />`;
        let rx = startX;
        cols.forEach((col, ci) => {
          const tx = col.align === 'middle' ? rx + col.w / 2 : rx + 2.5;
          const fw = ci === 2 || ci === 3 ? '700' : '400';
          const fs = ci === 5 ? '2.35' : '2.65';
          const fill = ci === 5 ? '#334155' : '#0f172a';
          rowsSvg += `<line x1="${rx}" y1="${curY}" x2="${rx}" y2="${curY + rowH}" stroke="#0f172a" stroke-width="0.18" />`;
          rowsSvg += `<text x="${tx}" y="${curY + 5.7}" text-anchor="${col.align}" font-size="${fs}" font-weight="${fw}" fill="${fill}">${esc(vals[ci])}</text>`;
          rx += col.w;
        });
        curY += rowH;
      });
    }

    const projTitle = tb.projectName ? ` — ${esc(tb.projectName).toUpperCase()}` : '';

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Segoe UI, Arial, sans-serif">`,
      `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff" />`,
      `<rect x="${MARGIN}" y="${MARGIN}" width="${WORK_W}" height="${PAGE_H - MARGIN * 2}" fill="none" stroke="#0f172a" stroke-width="0.45" />`,
      `<text x="${PAGE_W / 2}" y="${MARGIN + 11}" text-anchor="middle" font-size="4.8" font-weight="700" fill="#0f172a">BẢNG TỔNG HỢP PHỤ KIỆN TOÀN CÔNG TRÌNH${projTitle}</text>`,
      rowsSvg,
      renderTitleBlock(tb, {
        productName: 'Tổng hợp phụ kiện toàn công trình',
        qtyLabel: `${totalCabs} SP`,
        pageNumberLabel,
        hardwareNote: `${items.length} hạng mục phụ kiện • ${(project.cabinets || []).length} nhóm sản phẩm`
      }),
      `</svg>`
    ].join('');
  }

  window.SheetRenderer = {
    PAGE_W,
    PAGE_H,
    createDefaultCabinetLayout,
    paginateCabinetParts,
    aggregateProjectHardware,
    renderRoomOverviewSvg,
    renderCatalogSvg,
    renderProjectHardwareSheetSvg,
    renderCabinetSheetSvg,
    renderPartListSheetSvg,
    renderHardwareSheetSvg,
    drawManualDim
  };
})();
