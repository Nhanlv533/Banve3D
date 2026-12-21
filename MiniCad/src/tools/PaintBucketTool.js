// Công cụ Đổ màu / Vật liệu (PaintBucketTool — Phím B) chuẩn SketchUp:
// - Click vào bất kỳ khối 3D nào để đổ vật liệu đang chọn (nếu đang chọn nhiều khối và click vào 1 trong số đó -> đổ cả nhóm!)
// - Hỗ trợ Chế độ Hút màu (Eyedropper — bấm icon ống hút trong bảng Vật liệu) để lấy mẫu màu từ bất kỳ tấm nào
// - Hoàn tác 1 bước bằng Ctrl+Z

import { BaseTool } from './BaseTool.js';

export class PaintBucketTool extends BaseTool {
  constructor(app) {
    super(app, 'paint', 'Đổ màu / Vật liệu (Paint)', 'B');
    this.cursor = 'crosshair';
    this.eyedropperMode = false;
    this.hoverId = null;
  }

  activate() {
    this.hoverId = null;
    if (this.app.hud) {
      this.app.hud.switchTrayTab('materials');
    }
    this.app.vcb.setLabel('Vật liệu');
    this._syncVcb();
    this._updateStatus();
  }

  deactivate() {
    this.eyedropperMode = false;
    this.hoverId = null;
    this.app.viewport.setHoveredSolid(null);
    if (this.app.hud) this.app.hud.syncEyedropperUi(false);
  }

  setEyedropper(enabled) {
    this.eyedropperMode = !!enabled;
    this.app.viewport.renderer.domElement.style.cursor = this.eyedropperMode ? 'cell' : 'crosshair';
    if (this.app.hud) this.app.hud.syncEyedropperUi(this.eyedropperMode);
    this._updateStatus();
  }

  onCancel() {
    if (this.eyedropperMode) {
      this.setEyedropper(false);
    }
  }

  onMouseMove(ev) {
    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    this.hoverId = hit ? hit.solidId : null;
    this.app.viewport.setHoveredSolid(this.hoverId);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    if (!hit) return;

    const solid = this.app.model.solids.get(hit.solidId);
    if (!solid) return;

    // Chế độ Hút màu (Eyedropper)
    if (this.eyedropperMode) {
      const mat = solid.getMaterialInfo();
      this.app.setActiveMaterial(mat);
      this.setEyedropper(false);
      this._syncVcb();
      this.app.setStatus(`✔ Đã hút màu "${mat.name}" từ ${solid.name} — Click các khối khác để đổ màu!`);
      return;
    }

    // Chế độ Đổ màu: nếu solid nằm trong vùng đang chọn nhiều khối -> đổ toàn bộ selection
    const baseTargets = this.app.model.selection.has(solid.id)
      ? this.app.model.getSelectedSolids()
      : [solid];

    // Tự động bao gồm mọi bản sao Component liên kết!
    const targetSet = new Set(baseTargets);
    for (const s of baseTargets) {
      this.app.model.getComponentSiblings(s).forEach((sib) => targetSet.add(sib));
    }
    const targets = Array.from(targetSet);

    const newMat = { ...this.app.activeMaterial };
    const prevStates = targets.map((s) => ({
      materialKey: s.materialKey,
      customMaterial: s.customMaterial ? { ...s.customMaterial } : null,
    }));

    const model = this.app.model;
    this.app.commands.execute({
      label: `Đổ màu ${newMat.name} (${targets.length} khối)`,
      execute() {
        targets.forEach((s) => s.setMaterial(newMat));
        model.notifyGeometryChanged(targets.map((s) => s.id));
      },
      undo() {
        targets.forEach((s, i) => {
          s.materialKey = prevStates[i].materialKey;
          s.customMaterial = prevStates[i].customMaterial ? { ...prevStates[i].customMaterial } : null;
        });
        model.notifyGeometryChanged(targets.map((s) => s.id));
      },
    });

    this.app.setStatus(`✔ Đã đổ màu "${newMat.name}" cho ${targets.length} khối (Ctrl+Z hoàn tác).`);
  }

  _syncVcb() {
    const mat = this.app.activeMaterial;
    this.app.vcb.setLiveValue(mat ? mat.name : 'Default');
  }

  _updateStatus() {
    const mat = this.app.activeMaterial;
    if (this.eyedropperMode) {
      this.app.setStatus('[Hút màu - Eyedropper] Click vào bất kỳ khối nào để lấy mẫu màu (Esc hủy).');
    } else {
      this.app.setStatus(`[Đổ màu - B | ${mat ? mat.name : 'Default'}] Click vào bất kỳ khối 3D nào để tô màu | Chọn màu ở bảng Vật liệu bên phải.`);
    }
  }
}
