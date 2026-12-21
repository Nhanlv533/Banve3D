// Công cụ điều hướng trực tiếp bằng chuột trái: Orbit (O) và Pan (H)

import { BaseTool } from './BaseTool.js';

export class OrbitTool extends BaseTool {
  constructor(app) {
    super(app, 'orbit', 'Xoay góc nhìn (Orbit)', 'O');
    this.cursor = 'grab';
    this.drag = null;
  }

  activate() {
    this.drag = null;
    this.app.vcb.setLabel('Camera');
    this.app.vcb.setLiveValue('Orbit');
    this.app.setStatus('[Xoay - O] Kéo chuột trái để xoay | Giữ Shift + kéo để di chuyển (Pan) | Nhấn Space để về công cụ Chọn.');
  }

  deactivate() {
    this.drag = null;
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this.drag = { lastX: ev.x, lastY: ev.y, pan: ev.shiftKey };
  }

  onMouseMove(ev) {
    if (!this.drag) return;
    const dx = ev.x - this.drag.lastX;
    const dy = ev.y - this.drag.lastY;
    this.drag.lastX = ev.x;
    this.drag.lastY = ev.y;
    if (ev.shiftKey || this.drag.pan) {
      this.app.viewport.panByPixels(dx, dy);
    } else {
      this.app.viewport.orbitByPixels(dx, dy);
    }
    this.app.viewport.render();
  }

  onMouseUp() {
    this.drag = null;
  }
}

export class PanTool extends BaseTool {
  constructor(app) {
    super(app, 'pan', 'Dịch chuyển (Pan)', 'H');
    this.cursor = 'grab';
    this.drag = null;
  }

  activate() {
    this.drag = null;
    this.app.vcb.setLabel('Camera');
    this.app.vcb.setLiveValue('Pan');
    this.app.setStatus('[Di chuyển - H] Kéo chuột trái để dịch chuyển khung nhìn | Nhấn Space để về công cụ Chọn.');
  }

  deactivate() {
    this.drag = null;
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this.drag = { lastX: ev.x, lastY: ev.y };
  }

  onMouseMove(ev) {
    if (!this.drag) return;
    const dx = ev.x - this.drag.lastX;
    const dy = ev.y - this.drag.lastY;
    this.drag.lastX = ev.x;
    this.drag.lastY = ev.y;
    this.app.viewport.panByPixels(dx, dy);
    this.app.viewport.render();
  }

  onMouseUp() {
    this.drag = null;
  }
}
