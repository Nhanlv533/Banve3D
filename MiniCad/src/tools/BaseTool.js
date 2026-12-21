// Lớp cơ sở mô phỏng Sketchup::Tool cho toàn bộ các công cụ dựng hình trên Web

export class BaseTool {
  constructor(app, id, name, shortcut = '') {
    this.app = app;
    this.id = id;
    this.name = name;
    this.shortcut = shortcut;
    this.cursor = 'default';
    this.axisLock = null; // 'x' | 'y' | 'z' | null
  }

  activate() {}
  deactivate() {
    this.axisLock = null;
  }

  onCancel() {
    this.axisLock = null;
  }

  onMouseMove(_ev) {}
  onMouseDown(_ev) {}
  onMouseUp(_ev) {}
  onKeyDown(_e) { return false; }
  onKeyUp(_e) { return false; }
  onVcbInput(_rawText) { return false; }
  drawOverlay(_ctx, _width, _height) {}

  /**
   * Tiện ích dùng chung cho mọi công cụ: khóa trục X/Y/Z bằng phím mũi tên giống SketchUp.
   * → : Trục X (Đỏ) | ← : Trục Y (Xanh lá) | ↑ : Trục Z (Xanh dương) | ↓ : Mở khóa
   */
  handleAxisLockKey(e) {
    let next = undefined;
    if (e.key === 'ArrowRight') next = 'x';
    else if (e.key === 'ArrowLeft') next = 'y';
    else if (e.key === 'ArrowUp') next = 'z';
    else if (e.key === 'ArrowDown') next = null;

    if (next === undefined) return false;
    e.preventDefault();
    this.axisLock = (this.axisLock === next) ? null : next;
    return true;
  }
}
