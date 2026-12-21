// Công cụ Cục Tẩy (EraserTool — Phím E):
// - Click hoặc giữ chuột trái quét qua các khối Solid HOẶC đường gióng / điểm gióng (Guide) để xóa nhanh trong 1 bước Undo (Ctrl+Z)

import { BaseTool } from './BaseTool.js';

export class EraserTool extends BaseTool {
  constructor(app) {
    super(app, 'eraser', 'Tẩy xóa (Eraser)', 'E');
    this.cursor = 'crosshair';
    this.swiping = false;
    this.markedSolidIds = new Set();
    this.markedGuideIds = new Set();
    this.hoverSolidId = null;
    this.hoverGuideId = null;
  }

  activate() {
    this.swiping = false;
    this.markedSolidIds.clear();
    this.markedGuideIds.clear();
    this.hoverSolidId = null;
    this.hoverGuideId = null;
    this.app.vcb.setLabel('Tẩy xóa');
    this.app.vcb.setLiveValue('0');
    this.app.setStatus('[Tẩy - E] Click hoặc giữ chuột trái quét qua khối Solid / đường gióng để xóa (Ctrl+Z hoàn tác).');
  }

  deactivate() {
    this.swiping = false;
    this.markedSolidIds.clear();
    this.markedGuideIds.clear();
    this.hoverSolidId = null;
    this.hoverGuideId = null;
    this.app.viewport.setHoveredSolid(null);
  }

  onCancel() {
    this.swiping = false;
    this.markedSolidIds.clear();
    this.markedGuideIds.clear();
    this.app.vcb.setLiveValue('0');
    this.app.viewport.render();
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this.swiping = true;
    this.markedSolidIds.clear();
    this.markedGuideIds.clear();
    this._tryMark(ev.x, ev.y);
  }

  onMouseMove(ev) {
    if (this.swiping) {
      this._tryMark(ev.x, ev.y);
      return;
    }
    const gId = this.app.viewport.pickGuideAt(ev.x, ev.y, 10);
    if (gId) {
      this.hoverGuideId = gId;
      this.hoverSolidId = null;
      this.app.viewport.setHoveredSolid(null);
      this.app.viewport.render();
      return;
    }
    this.hoverGuideId = null;
    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    this.hoverSolidId = hit ? hit.solidId : null;
    this.app.viewport.setHoveredSolid(this.hoverSolidId);
    this.app.viewport.render();
  }

  onMouseUp(ev) {
    if (!this.swiping || ev.button !== 0) return;
    this.swiping = false;

    const model = this.app.model;
    const solidClones = Array.from(this.markedSolidIds)
      .map((id) => model.solids.get(id))
      .filter(Boolean)
      .map((s) => s.clone());
    const guideClones = Array.from(this.markedGuideIds)
      .map((id) => model.guides.get(id))
      .filter(Boolean)
      .map((g) => g.clone());

    this.markedSolidIds.clear();
    this.markedGuideIds.clear();
    this.app.vcb.setLiveValue('0');

    const total = solidClones.length + guideClones.length;
    if (total === 0) return;

    const descParts = [];
    if (solidClones.length > 0) descParts.push(`${solidClones.length} khối`);
    if (guideClones.length > 0) descParts.push(`${guideClones.length} đường gióng`);
    const desc = descParts.join(' & ');

    this.app.commands.execute({
      label: `Tẩy xóa ${desc}`,
      execute() {
        solidClones.forEach((s) => model.removeSolid(s.id, true));
        guideClones.forEach((g) => model.removeGuide(g.id));
        model.emit('change', { reason: 'eraser_commit' });
        model.emit('selection', model.getSelectedIds());
      },
      undo() {
        solidClones.forEach((s) => model.addSolid(s.clone(), true));
        guideClones.forEach((g) => model.addGuide(g.clone()));
        model.setSelection(solidClones.map((s) => s.id), guideClones.map((g) => g.id));
        model.emit('change', { reason: 'eraser_undo' });
      },
    });
    this.app.setStatus(`Đã tẩy xóa ${desc} (Ctrl+Z để hoàn tác).`);
  }

  _tryMark(mx, my) {
    // Ưu tiên bắt đường gióng trước để tẩy sạch nét gióng đè trên bề mặt tấm ván!
    const gId = this.app.viewport.pickGuideAt(mx, my, 10);
    if (gId) {
      if (!this.markedGuideIds.has(gId)) {
        this.markedGuideIds.add(gId);
        const total = this.markedSolidIds.size + this.markedGuideIds.size;
        this.app.vcb.setLiveValue(`${total} đối tượng`);
        this.app.viewport.render();
      }
      return;
    }

    const hit = this.app.viewport.raycastSolids(mx, my);
    if (hit && !this.markedSolidIds.has(hit.solidId)) {
      this.markedSolidIds.add(hit.solidId);
      const total = this.markedSolidIds.size + this.markedGuideIds.size;
      this.app.vcb.setLiveValue(`${total} đối tượng`);
      this.app.viewport.render();
    }
  }

  _drawGuideHighlight(ctx, guide, color, width) {
    const seg = guide.getSegmentEndpoints();
    if (!seg) return;
    const clipped = this.app.viewport._projectSegmentClipped(seg[0], seg[1]);
    if (!clipped) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(clipped[0].x, clipped[0].y);
    ctx.lineTo(clipped[1].x, clipped[1].y);
    ctx.stroke();
  }

  drawOverlay(ctx) {
    ctx.save();
    // Highlight đường gióng đang rê chuột vào (trước khi bấm)
    if (!this.swiping && this.hoverGuideId) {
      const g = this.app.model.guides.get(this.hoverGuideId);
      if (g) this._drawGuideHighlight(ctx, g, '#ef4444', 2.4);
    }

    // Highlight các đường gióng đang được quét tẩy
    for (const gid of this.markedGuideIds) {
      const g = this.app.model.guides.get(gid);
      if (g) this._drawGuideHighlight(ctx, g, '#dc2626', 2.8);
    }

    // Highlight các khối Solid đang được quét tẩy
    if (this.markedSolidIds.size > 0) {
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2.5;
      for (const id of this.markedSolidIds) {
        const solid = this.app.model.solids.get(id);
        if (!solid) continue;
        for (const [a, b] of solid.getEdges()) {
          const s1 = this.app.viewport.projectToScreen(a);
          const s2 = this.app.viewport.projectToScreen(b);
          if (!s1 || !s2) continue;
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}
