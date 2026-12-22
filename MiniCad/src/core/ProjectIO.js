// ProjectIO: Auto-Save (localStorage), Lưu / Mở file dự án (.skmini.json) & Xuất mô hình 3D (.STL) chuẩn mm

import { solidKernel } from '../engine/SolidKernel.js';

const AUTOSAVE_KEY = 'sketchup_mini_autosave_v3';

export class ProjectIO {
  constructor(app) {
    this.app = app;
    this._saveTimer = null;
    this._periodicTimer = null;
    this.lastAutoSaveAt = null;
    this.restartPeriodicAutoSave();
  }

  restartPeriodicAutoSave() {
    if (this._periodicTimer) {
      window.clearInterval(this._periodicTimer);
      this._periodicTimer = null;
    }
    const enabled = this.app.settings ? this.app.settings.autoSaveEnabled !== false : true;
    const mins = Math.max(1, Number(this.app.settings?.autoSaveMinutes) || 1);
    if (!enabled) return;
    this._periodicTimer = window.setInterval(() => {
      if (this.app.model && this.app.model.solids.size > 0) {
        this.saveToLocalStorage(true);
      }
    }, mins * 60 * 1000);
  }

  scheduleAutoSave() {
    if (this.app.settings && this.app.settings.autoSaveEnabled === false) return;
    if (this._saveTimer) window.clearTimeout(this._saveTimer);
    this._saveTimer = window.setTimeout(() => {
      this._saveTimer = null;
      this.saveToLocalStorage(false);
    }, 1500);
  }

  saveToLocalStorage(announce = false) {
    try {
      const json = JSON.stringify(this.app.model.toJSON());
      // Tránh vượt hạn mức ~5MB của localStorage khi scene cực lớn
      if (json.length < 4_500_000) {
        window.localStorage.setItem(AUTOSAVE_KEY, json);
        this.lastAutoSaveAt = new Date();
        if (announce && this.app.setStatus) {
          const hh = String(this.lastAutoSaveAt.getHours()).padStart(2, '0');
          const mm = String(this.lastAutoSaveAt.getMinutes()).padStart(2, '0');
          this.app.setStatus(`💾 Đã tự động lưu dự án lúc ${hh}:${mm}.`);
        }
      }
    } catch (_err) {
      // Bỏ qua nếu trình duyệt chặn storage hoặc đầy quota
    }
  }

  loadFromLocalStorage() {
    try {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.solids)) return false;
      this.app.model.loadFromJSON(data);
      return true;
    } catch (_err) {
      return false;
    }
  }

  clearAutoSave() {
    try {
      window.localStorage.removeItem(AUTOSAVE_KEY);
    } catch (_err) {
      // ignore
    }
  }

  buildProjectPayload() {
    const payload = this.app.model.toJSON();
    const nestingResult = this.app.nesting3d?.result || this.app.nestingUi?.result || null;
    if (nestingResult && Array.isArray(nestingResult.sheets) && nestingResult.sheets.length > 0) {
      try {
        payload.nesting = {
          result: JSON.parse(JSON.stringify(nestingResult)),
          anchor: this.app.nesting3d?._anchor ? { ...this.app.nesting3d._anchor } : null,
          cfg: this.app.nestingUi?.cfg ? JSON.parse(JSON.stringify(this.app.nestingUi.cfg)) : null,
          visible: this.app.nesting3d ? Boolean(this.app.nesting3d.visible) : true,
        };
      } catch (_err) {
        // Bỏ qua nếu không thể serialize snapshot nesting
      }
    }
    return payload;
  }

  restoreNestingFromData(data) {
    const saved = data && data.nesting && data.nesting.result;
    if (saved && Array.isArray(saved.sheets) && saved.sheets.length > 0) {
      if (this.app.nestingUi && typeof this.app.nestingUi.restoreResult === 'function') {
        this.app.nestingUi.restoreResult(
          saved,
          data.nesting.anchor || null,
          data.nesting.cfg || null,
          data.nesting.visible !== false
        );
      } else if (this.app.nesting3d) {
        if (data.nesting.anchor) this.app.nesting3d._anchor = { ...data.nesting.anchor };
        this.app.nesting3d.setResult(saved, Boolean(data.nesting.anchor));
        this.app.nesting3d.setVisible(data.nesting.visible !== false);
      }
      return 'restored';
    }

    if (this.app.nestingUi && this.app.nesting3d) {
      const panels3d = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
      const hasAnyLabel = panels3d.some((s) => s.label && s.label.enabled && s.panelId != null);
      if (hasAnyLabel) {
        this.app.nestingUi.runHeadlessAndSync3D();
        this.app.nesting3d.setVisible(true);
        return 'recomputed';
      }
      this.app.nesting3d.setResult(null);
      this.app.nestingUi.result = null;
    }
    return 'none';
  }

  _expandBendGroovesForSketchUp(payload, hairlineMm = 0.2) {
    if (!payload || !Array.isArray(payload.solids)) return payload;
    const cross = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const norm = (v) => {
      const l = Math.hypot(v[0], v[1], v[2]);
      return l > 1e-6 ? [v[0] / l, v[1] / l, v[2] / l] : null;
    };

    const nextSolids = payload.solids.map((solid) => {
      const attrs = solid && solid.attributes;
      if (!attrs || !Array.isArray(attrs.cncGrooves) || attrs.cncGrooves.length === 0) return solid;

      let changed = false;
      const expanded = [];
      for (const g of attrs.cncGrooves) {
        if (g && g.isPolyline && Array.isArray(g.points3D) && g.points3D.length >= 2) {
          changed = true;
          const nVec = Array.isArray(g.normal) && g.normal.length === 3 ? norm(g.normal) || [0, 1, 0] : [0, 1, 0];
          const fallbackV = Array.isArray(g.vAxis) && g.vAxis.length === 3 ? g.vAxis : [0, 0, 1];
          for (let i = 0; i < g.points3D.length - 1; i++) {
            const a = g.points3D[i];
            const b = g.points3D[i + 1];
            const dx = b[0] - a[0];
            const dy = b[1] - a[1];
            const dz = b[2] - a[2];
            const segLen = Math.hypot(dx, dy, dz);
            if (segLen < 0.05) continue;
            const uAxis = [dx / segLen, dy / segLen, dz / segLen];
            const vAxis = norm(cross(nVec, uAxis)) || fallbackV;
            expanded.push({
              layer: g.layer || 'ABF_XE_RANH',
              instance: g.instance || g.layer || 'ABF_XE_RANH',
              displayName: `${g.displayName || 'Xe_Ranh'}_${i + 1}`,
              center: [
                Number(((a[0] + b[0]) * 0.5).toFixed(3)),
                Number(((a[1] + b[1]) * 0.5).toFixed(3)),
                Number(((a[2] + b[2]) * 0.5).toFixed(3)),
              ],
              normal: nVec,
              uAxis: uAxis.map((c) => Number(c.toFixed(6))),
              vAxis: vAxis.map((c) => Number(c.toFixed(6))),
              lenMm: Number(segLen.toFixed(3)),
              widthMm: hairlineMm,
              overhangMm: g.overhangMm,
              fromPolyline: true,
            });
          }
        } else if (g && g.isCenterline) {
          changed = true;
          expanded.push({
            ...g,
            widthMm: hairlineMm,
          });
        } else {
          expanded.push(g);
        }
      }

      if (!changed) return solid;
      return {
        ...solid,
        attributes: {
          ...attrs,
          cncGrooves: expanded,
        },
      };
    });

    return {
      ...payload,
      solids: nextSolids,
    };
  }

  exportProjectJSON(filename = 'sketchup_mini_model.skmini.json') {
    const rawPayload = this.buildProjectPayload();
    const isSkmini = String(filename || '').toLowerCase().endsWith('.skmini.json');
    const finalPayload = isSkmini ? this._expandBendGroovesForSketchUp(rawPayload, 0.2) : rawPayload;
    const json = JSON.stringify(finalPayload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    this._downloadBlob(blob, filename);
    this.app.setStatus(`✔ Đã lưu file dự án "${filename}" (${this.app.model.solids.size} đối tượng).`);
  }

  importProjectJSONFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || '{}'));
          this.app.model.loadFromJSON(data);
          this.app.commands.clear();
          const nestState = this.restoreNestingFromData(data);
          this.app.viewport.zoomExtents();
          this.saveToLocalStorage();
          const nestMsg = nestState === 'restored'
            ? ' • Đã khôi phục Nesting'
            : (nestState === 'recomputed' ? ' • Đã tự hiện lại Nesting từ tem nhãn' : '');
          this.app.setStatus(`✔ Đã mở file "${file.name}" (${this.app.model.solids.size} đối tượng)${nestMsg}.`);
          resolve(true);
        } catch (err) {
          this.app.setStatus(`Lỗi mở file: ${err.message}`);
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Không đọc được file.'));
      reader.readAsText(file, 'utf-8');
    });
  }

  /**
   * Xuất sang SketchUp chuẩn COLLADA (.DAE) — File > Import trực tiếp trong SketchUp Pro 2023/2026:
   * - Dùng đúng đơn vị gốc của SketchUp (<unit name="inch" meter="0.0254"/>) & tọa độ thế giới (KHÔNG lỗi lệch scale matrix / Z-fighting!)
   * - Đính kèm đầy đủ vector pháp tuyến mặt hướng ra ngoài (NORMAL) + mặt phẳng tứ giác/đa giác sạch (KHÔNG sọc chéo, KHÔNG lật mặt xanh!)
   * - Mỗi tấm ván là 1 Group độc lập có đúng tên & màu sắc / kính trong suốt
   */
  exportSketchUpDAE(filename = 'sketchup_mini_model.dae') {
    const solids = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    if (solids.length === 0) {
      this.app.setStatus('Không có khối 3D Solid nào để xuất sang SketchUp (.DAE).');
      return;
    }

    const INCH = 25.4;
    const esc = (str) => String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    const safeId = (str) => String(str || 'id').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fmtIn = (mm) => Number((mm / INCH).toFixed(6));

    // 1. Gom danh sách vật liệu duy nhất (chuẩn SketchUp COLLADA profile_COMMON)
    const matMap = new Map();
    const getMatEntry = (solid) => {
      const m = solid.getMaterialInfo();
      const hex = Number(m.hex) & 0xffffff;
      const op = m.opacity != null ? Math.max(0.05, Math.min(1, Number(m.opacity))) : 1;
      const key = `${hex}_${Math.round(op * 100)}`;
      if (!matMap.has(key)) {
        const idx = matMap.size + 1;
        matMap.set(key, {
          id: `ID_MAT_${idx}`,
          effId: `ID_EFF_${idx}`,
          name: m.name || `Material_${idx}`,
          r: (((hex >> 16) & 255) / 255).toFixed(4),
          g: (((hex >> 8) & 255) / 255).toFixed(4),
          b: ((hex & 255) / 255).toFixed(4),
          opacity: op,
        });
      }
      return matMap.get(key);
    };

    // 2. Xây dựng <library_geometries> với tọa độ thế giới theo inch + pháp tuyến rõ ràng
    const geomXmlList = [];
    const nodeEntries = [];

    solids.forEach((s, idx) => {
      const matEntry = getMatEntry(s);
      const geomId = `ID_GEOM_${safeId(s.id)}_${idx + 1}`;
      const posId = `${geomId}_pos`;
      const posArrId = `${geomId}_pos_arr`;
      const normId = `${geomId}_norm`;
      const normArrId = `${geomId}_norm_arr`;
      const vertId = `${geomId}_verts`;

      if (s.geomType === 'mesh' && s.meshData) {
        const posMm = s.meshData.positions;
        const indices = s.meshData.indices;
        const triCount = Math.floor(indices.length / 3);
        const posIn = posMm.map(fmtIn);
        const norms = [];
        const pList = [];

        for (let t = 0; t < triCount; t++) {
          const ia = indices[t * 3], ib = indices[t * 3 + 1], ic = indices[t * 3 + 2];
          const ax = posMm[ia * 3], ay = posMm[ia * 3 + 1], az = posMm[ia * 3 + 2];
          const bx = posMm[ib * 3], by = posMm[ib * 3 + 1], bz = posMm[ib * 3 + 2];
          const cx = posMm[ic * 3], cy = posMm[ic * 3 + 1], cz = posMm[ic * 3 + 2];
          const ux = bx - ax, uy = by - ay, uz = bz - az;
          const vx = cx - ax, vy = cy - ay, vz = cz - az;
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz) || 1;
          norms.push(+(nx / len).toFixed(5), +(ny / len).toFixed(5), +(nz / len).toFixed(5));
          pList.push(ia, t, ib, t, ic, t);
        }

        geomXmlList.push(`
    <geometry id="${geomId}" name="${esc(s.name)}">
      <mesh>
        <source id="${posId}">
          <float_array id="${posArrId}" count="${posIn.length}">${posIn.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${posArrId}" count="${Math.floor(posIn.length / 3)}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="${normId}">
          <float_array id="${normArrId}" count="${norms.length}">${norms.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${normArrId}" count="${triCount}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${vertId}"><input semantic="POSITION" source="#${posId}"/></vertices>
        <triangles material="MAT_SLOT" count="${triCount}">
          <input semantic="VERTEX" source="#${vertId}" offset="0"/>
          <input semantic="NORMAL" source="#${normId}" offset="1"/>
          <p>${pList.join(' ')}</p>
        </triangles>
      </mesh>
    </geometry>`);
        nodeEntries.push({ solid: s, geomId, matEntry });
      } else {
        // Khối Extruded -> tọa độ thế giới theo inch + đa giác/tứ giác sạch + pháp tuyến hướng ra ngoài 100%
        const n = s.profile.length;
        const posIn = [];
        for (let i = 0; i < n; i++) {
          const wp = s.toWorld(s.profile[i][0], s.profile[i][1], 0);
          posIn.push(fmtIn(wp[0]), fmtIn(wp[1]), fmtIn(wp[2]));
        }
        for (let i = 0; i < n; i++) {
          const wp = s.toWorld(s.profile[i][0], s.profile[i][1], s.depth);
          posIn.push(fmtIn(wp[0]), fmtIn(wp[1]), fmtIn(wp[2]));
        }

        const norms = [];
        const vcounts = [];
        const pList = [];
        let normIdx = 0;

        // Mặt đáy (-axisN)
        norms.push(+(-s.axisN[0]).toFixed(5), +(-s.axisN[1]).toFixed(5), +(-s.axisN[2]).toFixed(5));
        vcounts.push(n);
        for (let i = n - 1; i >= 0; i--) pList.push(i, normIdx);
        normIdx++;

        // Mặt đỉnh (+axisN)
        norms.push(+(s.axisN[0]).toFixed(5), +(s.axisN[1]).toFixed(5), +(s.axisN[2]).toFixed(5));
        vcounts.push(n);
        for (let i = 0; i < n; i++) pList.push(n + i, normIdx);
        normIdx++;

        // Các mặt cạnh hông (tứ giác sạch, pháp tuyến ngoài)
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const du = s.profile[j][0] - s.profile[i][0];
          const dv = s.profile[j][1] - s.profile[i][1];
          const elen = Math.hypot(du, dv) || 1;
          const nu = dv / elen, nv = -du / elen;
          const nx = s.axisU[0] * nu + s.axisV[0] * nv;
          const ny = s.axisU[1] * nu + s.axisV[1] * nv;
          const nz = s.axisU[2] * nu + s.axisV[2] * nv;
          const nlen = Math.hypot(nx, ny, nz) || 1;
          norms.push(+(nx / nlen).toFixed(5), +(ny / nlen).toFixed(5), +(nz / nlen).toFixed(5));
          vcounts.push(4);
          pList.push(i, normIdx, j, normIdx, n + j, normIdx, n + i, normIdx);
          normIdx++;
        }

        geomXmlList.push(`
    <geometry id="${geomId}" name="${esc(s.name)}">
      <mesh>
        <source id="${posId}">
          <float_array id="${posArrId}" count="${posIn.length}">${posIn.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${posArrId}" count="${n * 2}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="${normId}">
          <float_array id="${normArrId}" count="${norms.length}">${norms.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${normArrId}" count="${normIdx}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${vertId}"><input semantic="POSITION" source="#${posId}"/></vertices>
        <polylist material="MAT_SLOT" count="${vcounts.length}">
          <input semantic="VERTEX" source="#${vertId}" offset="0"/>
          <input semantic="NORMAL" source="#${normId}" offset="1"/>
          <vcount>${vcounts.join(' ')}</vcount>
          <p>${pList.join(' ')}</p>
        </polylist>
      </mesh>
    </geometry>`);
        nodeEntries.push({ solid: s, geomId, matEntry });
      }
    });

    // 3. Effects & Materials chuẩn SketchUp Pro (dùng technique sid="COMMON" & chỉ thêm transparency khi là kính!)
    const effectsXml = [];
    const matsXml = [];
    for (const m of matMap.values()) {
      const transXml = m.opacity < 0.99
        ? `\n            <transparent opaque="A_ONE"><color>0 0 0 ${m.opacity.toFixed(3)}</color></transparent>\n            <transparency><float>${m.opacity.toFixed(3)}</float></transparency>`
        : '';
      effectsXml.push(`
    <effect id="${m.effId}">
      <profile_COMMON>
        <technique sid="COMMON">
          <lambert>
            <diffuse><color>${m.r} ${m.g} ${m.b} 1</color></diffuse>${transXml}
          </lambert>
        </technique>
      </profile_COMMON>
    </effect>`);
      matsXml.push(`
    <material id="${m.id}" name="${esc(m.name)}">
      <instance_effect url="#${m.effId}"/>
    </material>`);
    }

    // 4. Scene Tree (tách riêng từng tấm + giữ nguyên Group lồng nhau)
    const renderLeafNode = (entry, indent = '      ') => {
      const nodeId = `ID_NODE_${safeId(entry.solid.id)}`;
      return `${indent}<node id="${nodeId}" name="${esc(entry.solid.name)}" type="NODE">
${indent}  <instance_geometry url="#${entry.geomId}">
${indent}    <bind_material>
${indent}      <technique_common>
${indent}        <instance_material symbol="MAT_SLOT" target="#${entry.matEntry.id}"/>
${indent}      </technique_common>
${indent}    </bind_material>
${indent}  </instance_geometry>
${indent}</node>`;
    };

    const groupedBuckets = new Map();
    const topLevelXml = [];
    for (const entry of nodeEntries) {
      if (entry.solid.groupId) {
        if (!groupedBuckets.has(entry.solid.groupId)) {
          groupedBuckets.set(entry.solid.groupId, {
            name: entry.solid.groupName || entry.solid.groupId,
            items: [],
          });
        }
        groupedBuckets.get(entry.solid.groupId).items.push(entry);
      } else {
        topLevelXml.push(renderLeafNode(entry, '      '));
      }
    }

    for (const [gid, bucket] of groupedBuckets.entries()) {
      const kids = bucket.items.map((e) => renderLeafNode(e, '        ')).join('\n');
      topLevelXml.push(`      <node id="ID_GRP_${safeId(gid)}" name="${esc(bucket.name)}" type="NODE">
${kids}
      </node>`);
    }

    const daeXml = `<?xml version="1.0" encoding="UTF-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor>
      <authoring_tool>SketchUp Mini Web (QUY_CHUAN.md)</authoring_tool>
    </contributor>
    <created>${new Date().toISOString()}</created>
    <modified>${new Date().toISOString()}</modified>
    <unit meter="0.0254" name="inch"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_effects>${effectsXml.join('')}
  </library_effects>
  <library_materials>${matsXml.join('')}
  </library_materials>
  <library_geometries>${geomXmlList.join('')}
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="ID_SCENE" name="SketchUpMiniScene">
${topLevelXml.join('\n')}
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#ID_SCENE"/>
  </scene>
</COLLADA>`;

    const blob = new Blob([daeXml], { type: 'model/vnd.collada+xml;charset=utf-8' });
    this._downloadBlob(blob, filename);
    this.app.setStatus(`✔ Đã xuất "${filename}" (${solids.length} khối, chuẩn đơn vị inch & pháp tuyến mặt trắng) — Hoặc lưu .skmini.json để nhập 100% gốc qua SanXuat!`);
  }

  /**
   * Xuất tất cả khối Solid 3D đang hiển thị ra file Binary STL (đơn vị mm) chuẩn cho in 3D / CAD / CNC
   */
  exportBinarySTL(filename = 'sketchup_mini_solid.stl') {
    const solids = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    if (solids.length === 0) {
      this.app.setStatus('Không có khối 3D Solid nào để xuất STL.');
      return;
    }

    const tris = []; // mỗi phần tử: [ax,ay,az, bx,by,bz, cx,cy,cz]
    for (const s of solids) {
      let pos = null;
      let idx = null;
      if (s.geomType === 'mesh' && s.meshData) {
        pos = s.meshData.positions;
        idx = s.meshData.indices;
      } else if (solidKernel.isReady()) {
        const m = solidKernel.entityToManifold(s);
        if (m) {
          const out = m.getMesh();
          pos = out.vertProperties;
          idx = out.triVerts;
          m.delete();
        }
      }
      if (!pos || !idx) continue;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        tris.push([
          pos[a], pos[a + 1], pos[a + 2],
          pos[b], pos[b + 1], pos[b + 2],
          pos[c], pos[c + 1], pos[c + 2],
        ]);
      }
    }

    if (tris.length === 0) {
      this.app.setStatus('Chưa trích xuất được lưới tam giác (đang nạp WASM).');
      return;
    }

    const buf = new ArrayBuffer(84 + tris.length * 50);
    const dv = new DataView(buf);
    const header = 'SketchUp Mini Web Binary STL (mm)';
    for (let i = 0; i < header.length && i < 80; i++) {
      dv.setUint8(i, header.charCodeAt(i));
    }
    dv.setUint32(80, tris.length, true);

    let offset = 84;
    for (const t of tris) {
      const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2];
      const vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      dv.setFloat32(offset, nx, true); offset += 4;
      dv.setFloat32(offset, ny, true); offset += 4;
      dv.setFloat32(offset, nz, true); offset += 4;
      for (let k = 0; k < 9; k++) {
        dv.setFloat32(offset, t[k], true);
        offset += 4;
      }
      dv.setUint16(offset, 0, true); offset += 2;
    }

    const blob = new Blob([buf], { type: 'application/octet-stream' });
    this._downloadBlob(blob, filename);
    this.app.setStatus(`✔ Đã xuất file 3D "${filename}" (${solids.length} khối Solid, ${tris.length} tam giác).`);
  }

  _downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
