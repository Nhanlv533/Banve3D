// SolidOperations: Các lệnh xử lý khối chuẩn CAD (Boolean Subtract / Union / Intersect, Group Ctrl+G, Component G, Explode, Make Unique)
// Tất cả đều bọc trong CommandStack hỗ trợ hoàn tác 1 bước bằng Ctrl+Z!

import { nextEntityId } from './SceneModel.js';
import { solidKernel } from '../engine/SolidKernel.js';

export function runBooleanOp(app, op) {
  if (!solidKernel.isReady()) {
    app.setStatus('Nhân WASM SolidKernel đang nạp, vui lòng thử lại sau 1 giây.');
    return false;
  }

  const selected = app.model.getSelectedSolids().filter((s) => !s.isFace2D());
  if (selected.length < 2) {
    app.setStatus('Hãy chọn ít nhất 2 khối 3D Solid (giữ Shift click chọn: khối 1 = khối đích, khối 2+ = khối cắt/hợp).');
    return false;
  }

  const target = selected[0];
  const others = selected.slice(1);
  const opLabels = {
    subtract: 'Trừ khối (Subtract)',
    union: 'Hợp khối (Union)',
    intersect: 'Giao khối (Intersect)',
  };

  try {
    const res = solidKernel.booleanOp(op, target, others);
    if (!res || res.empty) {
      app.setStatus(`Phép ${opLabels[op]} tạo ra khối rỗng — thao tác đã bị hủy.`);
      return false;
    }

    const targetBefore = target.snapshotGeometry();
    const removedClones = others.map((s) => s.clone(false));
    const siblings = app.model.getComponentSiblings(target);
    const sibBefores = siblings.map((s) => s.snapshotGeometry());

    target.setMeshGeometry(res.meshData);
    const targetAfter = target.snapshotGeometry();
    app.model.syncComponentFrom(target);
    const sibAfters = siblings.map((s) => s.snapshotGeometry());

    const model = app.model;
    app.commands.execute({
      label: `${opLabels[op]}: ${target.name}`,
      execute() {
        target.restoreGeometry(targetAfter);
        siblings.forEach((s, i) => s.restoreGeometry(sibAfters[i]));
        removedClones.forEach((c) => model.removeSolid(c.id, true));
        model.setSelection([target.id], []);
        model.emit('change', { reason: `boolean_${op}` });
      },
      undo() {
        target.restoreGeometry(targetBefore);
        siblings.forEach((s, i) => s.restoreGeometry(sibBefores[i]));
        removedClones.forEach((c) => model.addSolid(c.clone(false), true));
        model.setSelection([target.id, ...removedClones.map((c) => c.id)], []);
        model.emit('change', { reason: `boolean_${op}_undo` });
      },
    });

    app.setStatus(`✔ ${opLabels[op]} thành công → ${target.name} (100% Manifold Solid, ${target.getVolumeCm3()} cm³). Nhấn Ctrl+Z hoàn tác.`);
    return true;
  } catch (err) {
    app.setStatus(`Lỗi ${opLabels[op]}: ${err.message}`);
    return false;
  }
}

export function groupSelection(app) {
  const selected = app.model.getSelectedSolids();
  if (selected.length < 2) {
    app.setStatus('Chọn ít nhất 2 khối (Shift+Click hoặc quét hộp) để gom Group (Ctrl+G).');
    return false;
  }

  const groupId = nextEntityId('grp');
  const groupNum = app.model.groups.size + 1;
  const groupName = `Group_${groupNum}`;
  const prev = selected.map((s) => ({ id: s.id, groupId: s.groupId, groupName: s.groupName }));
  const model = app.model;

  app.commands.execute({
    label: `Gom ${groupName} (${selected.length} khối)`,
    execute() {
      model.groups.set(groupId, { id: groupId, name: groupName });
      selected.forEach((s) => {
        s.groupId = groupId;
        s.groupName = groupName;
      });
      model.emit('change', { reason: 'group_create' });
    },
    undo() {
      model.groups.delete(groupId);
      prev.forEach((p, i) => {
        selected[i].groupId = p.groupId;
        selected[i].groupName = p.groupName;
      });
      model.emit('change', { reason: 'group_undo' });
    },
  });

  app.setStatus(`✔ Đã gom ${selected.length} khối vào "${groupName}" — Double-click vào Group để mở sửa bên trong!`);
  return true;
}

export function explodeSelection(app) {
  const selected = app.model.getSelectedSolids();
  const grouped = selected.filter((s) => !!s.groupId);
  if (grouped.length === 0) {
    app.setStatus('Đối tượng đang chọn không thuộc Group nào để tách (Explode).');
    return false;
  }

  const groupIds = Array.from(new Set(grouped.map((s) => s.groupId)));
  const targets = [];
  for (const s of app.model.solids.values()) {
    if (s.groupId && groupIds.includes(s.groupId)) targets.push(s);
  }
  const prev = targets.map((s) => ({ groupId: s.groupId, groupName: s.groupName }));
  const prevGroups = groupIds.map((gid) => app.model.groups.get(gid)).filter(Boolean);
  const model = app.model;

  app.commands.execute({
    label: `Tách Group (Explode ${targets.length} khối)`,
    execute() {
      if (model.activeGroupId && groupIds.includes(model.activeGroupId)) {
        model.activeGroupId = null;
      }
      targets.forEach((s) => { s.groupId = null; s.groupName = null; });
      groupIds.forEach((gid) => model.groups.delete(gid));
      model.emit('change', { reason: 'explode' });
    },
    undo() {
      prevGroups.forEach((g) => model.groups.set(g.id, { ...g }));
      targets.forEach((s, i) => {
        s.groupId = prev[i].groupId;
        s.groupName = prev[i].groupName;
      });
      model.emit('change', { reason: 'explode_undo' });
    },
  });

  app.setStatus(`✔ Đã tách (Explode) ${targets.length} khối thành đối tượng độc lập.`);
  return true;
}

export function makeComponentSelection(app) {
  const selected = app.model.getSelectedSolids();
  if (selected.length !== 1) {
    app.setStatus('Hãy chọn 1 khối để chuyển thành Component (G) — khi Copy ra, sửa 1 bản sẽ tự cập nhật tất cả!');
    return false;
  }
  const s = selected[0];
  if (s.componentId) {
    app.setStatus(`"${s.name}" đã là Component (${s.componentId}). Dùng Move + Ctrl để nhân bản liên kết!`);
    return false;
  }

  const compId = nextEntityId('comp');
  const model = app.model;
  app.commands.execute({
    label: `Tạo Component ${s.name}`,
    execute() {
      s.componentId = compId;
      model.emit('change', { reason: 'make_component' });
    },
    undo() {
      s.componentId = null;
      model.emit('change', { reason: 'make_component_undo' });
    },
  });

  app.setStatus(`✔ "${s.name}" đã thành Component ◆ (${compId}) — Copy bằng Move+Ctrl rồi Push/Pull hay Khoét 1 bản, tất cả sẽ tự cập nhật theo!`);
  return true;
}

export function makeUniqueSelection(app) {
  const selected = app.model.getSelectedSolids().filter((s) => !!s.componentId);
  if (selected.length === 0) {
    app.setStatus('Đối tượng đang chọn không phải là Component liên kết.');
    return false;
  }
  const prevIds = selected.map((s) => s.componentId);
  const model = app.model;
  app.commands.execute({
    label: `Make Unique (${selected.length} khối)`,
    execute() {
      selected.forEach((s) => { s.componentId = null; });
      model.emit('change', { reason: 'make_unique' });
    },
    undo() {
      selected.forEach((s, i) => { s.componentId = prevIds[i]; });
      model.emit('change', { reason: 'make_unique_undo' });
    },
  });

  app.setStatus(`✔ Đã tách riêng (Make Unique) ${selected.length} khối khỏi liên kết Component.`);
  return true;
}

export function hideSelection(app) {
  const selected = app.model.getSelectedSolids();
  if (selected.length === 0) {
    app.setStatus('Chưa chọn khối nào để ẩn (phím H).');
    return false;
  }
  const targets = [...selected];
  const model = app.model;
  app.commands.execute({
    label: `Ẩn ${targets.length} đối tượng`,
    execute() {
      targets.forEach((s) => { s.visible = false; });
      model.clearSelection();
      model.emit('change', { reason: 'hide' });
    },
    undo() {
      targets.forEach((s) => { s.visible = true; });
      model.setSelection(targets.map((s) => s.id), []);
      model.emit('change', { reason: 'unhide' });
    },
  });
  app.setStatus(`✔ Đã ẩn ${targets.length} đối tượng (nhấn Alt+A để hiện tất cả hoặc Ctrl+Z).`);
  return true;
}

export function unhideAll(app) {
  const model = app.model;
  const hidden = Array.from(model.solids.values()).filter((s) => !s.visible);
  if (hidden.length === 0) {
    app.setStatus('Không có đối tượng nào đang bị ẩn.');
    return false;
  }
  app.commands.execute({
    label: `Hiện tất cả (${hidden.length} đối tượng)`,
    execute() {
      hidden.forEach((s) => { s.visible = true; });
      model.emit('change', { reason: 'unhide_all' });
    },
    undo() {
      hidden.forEach((s) => { s.visible = false; });
      model.emit('change', { reason: 'hide_undo' });
    },
  });
  app.setStatus(`✔ Đã hiện lại ${hidden.length} đối tượng đang ẩn.`);
  return true;
}

// Đồng bộ các vòng tròn ABF_KhuDao (khử dao góc vuông xuyên tấm) luôn ưu tiên nằm trên đúng mặt gắn Tem nhãn 3D!
function syncKhuDaoHolesToLabelFace(solid) {
  if (!solid || solid.geomType !== 'extruded') return;
  if (!solid.label || !solid.label.enabled || !Array.isArray(solid.label.faceNormal)) return;
  const holes = solid.attributes?.cncHoles;
  if (!Array.isArray(holes) || holes.length === 0) return;

  const nPos = solid.axisN;
  const ln = solid.label.faceNormal;
  const dot = ln[0] * nPos[0] + ln[1] * nPos[1] + ln[2] * nPos[2];
  const targetW = dot >= 0 ? (Number(solid.depth) || 17.5) : 0;
  const targetNormal = dot >= 0
    ? [nPos[0], nPos[1], nPos[2]]
    : [-nPos[0], -nPos[1], -nPos[2]];

  for (const h of holes) {
    if (!h || h.type !== 'khudao' || !h.center) continue;
    const loc = solid.toLocal(h.center);
    const wp = solid.toWorld(loc[0], loc[1], targetW);
    h.center = wp.map((v) => Number(v.toFixed(2)));
    h.normal = targetNormal.map((v) => Number(v.toFixed(4)));
  }
}

export function autoLabelAll(app, renumber = false) {
  const model = app.model;
  const targets = model.getVisibleSolids().filter((s) => !s.isFace2D());
  if (targets.length === 0) {
    app.setStatus('Không có khối 3D Solid nào để gắn tem nhãn.');
    return false;
  }

  const prevStates = targets.map((s) => ({
    panelId: s.panelId,
    label: s.label ? JSON.parse(JSON.stringify(s.label)) : null,
  }));

  let nextNum = 1;
  const nextStates = targets.map((s) => {
    const pid = (renumber || s.panelId == null) ? nextNum++ : s.panelId;
    if (pid >= nextNum) nextNum = pid + 1;
    return {
      panelId: pid,
      label: s.computeLabelPlacement(),
    };
  });

  app.commands.execute({
    label: `Gắn tem nhãn cho ${targets.length} tấm`,
    execute() {
      targets.forEach((s, i) => {
        s.panelId = nextStates[i].panelId;
        s.label = nextStates[i].label ? JSON.parse(JSON.stringify(nextStates[i].label)) : null;
        syncKhuDaoHolesToLabelFace(s);
      });
      app.viewport.setShowLabels(true);
      model.emit('change', { reason: 'auto_label' });
    },
    undo() {
      targets.forEach((s, i) => {
        s.panelId = prevStates[i].panelId;
        s.label = prevStates[i].label ? JSON.parse(JSON.stringify(prevStates[i].label)) : null;
      });
      model.emit('change', { reason: 'auto_label_undo' });
    },
  });

  app.setStatus(`✔ Đã đánh số & dán tem nhãn 3D cho ${targets.length} tấm (xuất .skmini.json sang SketchUp PC sẽ hiện đầy đủ tem 3D + tên __ID. Tên!).`);
  return true;
}

export function clearAllLabels(app) {
  const model = app.model;
  const labeled = Array.from(model.solids.values()).filter((s) => s.label && s.label.enabled);
  if (labeled.length === 0) {
    app.setStatus('Hiện không có tem nhãn 3D nào đang dán.');
    return false;
  }
  const prevLabels = labeled.map((s) => JSON.parse(JSON.stringify(s.label)));
  app.commands.execute({
    label: `Gỡ ${labeled.length} tem nhãn`,
    execute() {
      labeled.forEach((s) => { s.label = null; });
      model.emit('change', { reason: 'clear_labels' });
    },
    undo() {
      labeled.forEach((s, i) => { s.label = JSON.parse(JSON.stringify(prevLabels[i])); });
      model.emit('change', { reason: 'clear_labels_undo' });
    },
  });
  app.setStatus(`✔ Đã gỡ ${labeled.length} tem nhãn 3D (Ctrl+Z để hoàn tác).`);
  return true;
}

/**
 * Đảo mặt dán Tem nhãn 3D sang mặt đối diện cho các tấm đang chọn (chỉ hoạt động khi đã chọn tấm)
 */
export function flipLabelFaceSelection(app) {
  const model = app.model;
  const targets = model.getSelectedSolids().filter((s) => !s.isFace2D());
  if (targets.length === 0) {
    app.setStatus('Hãy chọn ít nhất 1 tấm ván để Đảo mặt tem nhãn.');
    return false;
  }

  let maxId = 0;
  for (const s of model.solids.values()) {
    if (s.panelId != null && Number(s.panelId) > maxId) maxId = Number(s.panelId);
  }

  const prevStates = targets.map((s) => ({
    panelId: s.panelId,
    label: s.label ? JSON.parse(JSON.stringify(s.label)) : null,
  }));

  const nextStates = targets.map((s) => {
    const pid = s.panelId != null ? s.panelId : ++maxId;
    const baseLabel = (s.label && s.label.faceNormal) ? s.label : s.computeLabelPlacement();
    const n = baseLabel?.faceNormal || [0, -1, 0];
    const oppNormal = [-n[0], -n[1], -n[2]];
    const flipped = s.computeLabelPlacement(oppNormal) || baseLabel;
    return { panelId: pid, label: flipped };
  });

  app.commands.execute({
    label: `Đảo mặt tem cho ${targets.length} tấm`,
    execute() {
      targets.forEach((s, i) => {
        s.panelId = nextStates[i].panelId;
        s.label = nextStates[i].label ? JSON.parse(JSON.stringify(nextStates[i].label)) : null;
        syncKhuDaoHolesToLabelFace(s);
      });
      app.viewport.setShowLabels(true);
      model.emit('change', { reason: 'flip_label_face' });
    },
    undo() {
      targets.forEach((s, i) => {
        s.panelId = prevStates[i].panelId;
        s.label = prevStates[i].label ? JSON.parse(JSON.stringify(prevStates[i].label)) : null;
      });
      model.emit('change', { reason: 'flip_label_face_undo' });
    },
  });

  app.setStatus(`✔ Đã đảo mặt tem nhãn sang mặt đối diện cho ${targets.length} tấm (Ctrl+Z để hoàn tác).`);
  return true;
}

/**
 * Cập nhật lại toàn bộ Tem nhãn 3D sau khi sửa kích thước / thêm / xóa tấm trong bản vẽ
 * (Giữ nguyên mặt tem đã đảo & chiều vân, tính lại đúng tâm/kích thước mới, gắn bổ sung tấm mới!)
 */
export function refreshAllLabels(app) {
  const model = app.model;
  const targets = model.getVisibleSolids().filter((s) => !s.isFace2D());
  if (targets.length === 0) {
    app.setStatus('Không có tấm ván 3D nào để cập nhật tem nhãn.');
    return false;
  }

  const prevStates = targets.map((s) => ({
    panelId: s.panelId,
    label: s.label ? JSON.parse(JSON.stringify(s.label)) : null,
  }));

  // Giữ ID cũ hợp lệ, đánh số tiếp cho tấm mới hoặc bị trùng
  const usedIds = new Set();
  let nextNum = 1;
  const nextStates = targets.map((s) => {
    let pid = s.panelId != null ? Number(s.panelId) : null;
    if (!Number.isFinite(pid) || pid <= 0 || usedIds.has(pid)) {
      while (usedIds.has(nextNum)) nextNum++;
      pid = nextNum++;
    }
    usedIds.add(pid);
    const keepNormal = s.label && s.label.faceNormal ? s.label.faceNormal : null;
    const updatedLabel = s.computeLabelPlacement(keepNormal);
    return { panelId: pid, label: updatedLabel };
  });

  app.commands.execute({
    label: `Cập nhật tem nhãn (${targets.length} tấm)`,
    execute() {
      targets.forEach((s, i) => {
        s.panelId = nextStates[i].panelId;
        s.label = nextStates[i].label ? JSON.parse(JSON.stringify(nextStates[i].label)) : null;
      });
      app.viewport.setShowLabels(true);
      model.emit('change', { reason: 'refresh_labels' });
    },
    undo() {
      targets.forEach((s, i) => {
        s.panelId = prevStates[i].panelId;
        s.label = prevStates[i].label ? JSON.parse(JSON.stringify(prevStates[i].label)) : null;
      });
      model.emit('change', { reason: 'refresh_labels_undo' });
    },
  });

  app.setStatus(`✔ Đã cập nhật lại tem nhãn & kích thước cho ${targets.length} tấm (đồng bộ sau chỉnh sửa bản vẽ).`);
  return true;
}
