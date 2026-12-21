// Công cụ Gắn Tem Nhãn 3D (LabelTool — Phím K):
// - Click vào bất kỳ mặt nào của khối 3D để dán/chuyển vị trí Tem nhãn CNC (ID, Tên, Kích thước, Chiều vân) ngay trên mặt đó
// - Khi xuất .skmini.json sang SketchUp PC, tem nhãn hiển thị chính xác đúng mặt & vị trí bằng 3D Text + Tag SX_TEM_NHAN!

import { BaseTool } from './BaseTool.js';

export class LabelTool extends BaseTool {
  constructor(app) {
    super(app, 'label', 'Gắn Tem nhãn (Label)', 'K');
    this.cursor = 'crosshair';
    this.hoverHit = null;
  }

  activate() {
    this.hoverHit = null;
    this.app.vcb.setLabel('Tem nhãn');
    this.app.vcb.setLiveValue('Click mặt ván');
    this.app.setStatus('[Gắn Tem nhãn - K] Click vào mặt tấm ván muốn dán tem (hoặc vào Khối Solid ▾ > Đánh số & Gắn tem toàn bộ).');
  }

  deactivate() {
    this.hoverHit = null;
    this.app.viewport.setHoveredSolid(null);
  }

  onMouseMove(ev) {
    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    this.hoverHit = hit;
    this.app.viewport.setHoveredSolid(hit ? hit.solidId : null);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    if (!hit) return;

    const solid = this.app.model.solids.get(hit.solidId);
    if (!solid || solid.isFace2D()) {
      this.app.setStatus('Chỉ gắn tem nhãn lên khối 3D Solid (hãy Push/Pull mặt 2D trước).');
      return;
    }

    const prevLabel = solid.label ? JSON.parse(JSON.stringify(solid.label)) : null;
    const prevId = solid.panelId;
    const nextId = solid.panelId != null ? solid.panelId : this.app.model.nextPanelId();
    const placement = solid.computeLabelPlacement(hit.normal, null);
    if (!placement) return;

    const model = this.app.model;
    this.app.commands.execute({
      label: `Gắn tem #${nextId} (${solid.name})`,
      execute() {
        solid.panelId = nextId;
        solid.label = JSON.parse(JSON.stringify(placement));
        model.notifyGeometryChanged([solid.id]);
      },
      undo() {
        solid.panelId = prevId;
        solid.label = prevLabel ? JSON.parse(JSON.stringify(prevLabel)) : null;
        model.notifyGeometryChanged([solid.id]);
      },
    });

    this.app.vcb.setLiveValue(`#${nextId}.${solid.name}`);
    this.app.setStatus(`✔ Đã dán tem nhãn #${nextId} (${solid.name} • ${Math.round(placement.lengthMm)}×${Math.round(placement.widthMm)} mm).`);
  }
}
