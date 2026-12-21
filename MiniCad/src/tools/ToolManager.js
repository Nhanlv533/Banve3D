// ToolManager: Quản lý vòng đời công cụ, sự kiện chuột/bàn phím & phím tắt tùy biến từ SettingsManager

export class ToolManager {
  constructor(app) {
    this.app = app;
    this.tools = new Map();
    this.activeTool = null;
    this.listeners = new Set();
    this.suspendedForCapture = false; // Tạm khóa phím tắt khi người dùng đang gán phím mới trong Settings!

    this.app.vcb.onSubmit = (raw) => {
      if (this.activeTool && typeof this.activeTool.onVcbInput === 'function') {
        this.activeTool.onVcbInput(raw);
      }
    };

    this.app.viewport.onDrawOverlay = (ctx, w, h) => {
      if (this.activeTool && typeof this.activeTool.drawOverlay === 'function') {
        this.activeTool.drawOverlay(ctx, w, h);
      }
    };

    this._bindEvents();
  }

  register(tool) {
    this.tools.set(tool.id, tool);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  activate(toolId) {
    const next = this.tools.get(toolId);
    if (!next) return;
    if (this.activeTool === next) return;

    if (this.activeTool) {
      this.activeTool.deactivate();
    }
    this.app.vcb.clearTyping();
    this.activeTool = next;
    this.activeTool.activate();
    this.app.viewport.renderer.domElement.style.cursor = next.cursor || 'default';
    this.app.viewport.render();

    this.listeners.forEach((fn) => fn(this.activeTool));
  }

  _dispatchShortcutAction(actionId) {
    if (actionId.startsWith('tool:')) {
      const toolId = actionId.slice(5);
      if (this.tools.has(toolId)) {
        this.activate(toolId);
        return true;
      }
      return false;
    }

    if (actionId === 'action:hide') { this.app.ops?.hideSelection(); return true; }
    if (actionId === 'action:unhide_all') { this.app.ops?.unhideAll(); return true; }
    if (actionId === 'action:group') { this.app.ops?.groupSelection(); return true; }
    if (actionId === 'action:explode') { this.app.ops?.explodeSelection(); return true; }
    if (actionId === 'action:component') { this.app.ops?.makeComponentSelection(); return true; }
    if (actionId === 'action:auto_label') { this.app.ops?.autoLabelAll(); return true; }
    if (actionId === 'action:new_file') {
      this.app.model.clearAll();
      this.app.commands.clear();
      if (this.app.nesting3d) this.app.nesting3d.setResult(null);
      if (window.miniDrawDesktop?.setCurrentFile) window.miniDrawDesktop.setCurrentFile(null);
      if (window.miniDrawDesktop?.setDirty) window.miniDrawDesktop.setDirty(false);
      this.app.setStatus('Đã tạo file mới (Ctrl+N).');
      return true;
    }
    if (actionId === 'action:open_file') {
      if (typeof this.app.desktopOpen === 'function') this.app.desktopOpen();
      else document.getElementById('file-open-input')?.click();
      return true;
    }
    if (actionId === 'action:save') {
      if (typeof this.app.desktopSave === 'function') this.app.desktopSave(false);
      else this.app.io?.exportProjectJSON();
      return true;
    }
    if (actionId === 'action:zoom_extents') {
      this.app.viewport.zoomExtents();
      this.app.setStatus('Đã thu phóng vừa khít toàn bộ mô hình (Zoom Extents).');
      return true;
    }
    return false;
  }

  _bindEvents() {
    const dom = this.app.viewport.renderer.domElement;

    const wrapPtr = (e) => {
      const pt = this.app.viewport.getLocalCoords(e.clientX, e.clientY);
      return {
        x: pt.x,
        y: pt.y,
        button: e.button,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        raw: e,
      };
    };

    dom.addEventListener('pointerdown', (e) => {
      if (this.app.viewport.isNavigating()) return;
      if (e.button !== 0) return;
      if (e.altKey) return;
      if (this.activeTool) this.activeTool.onMouseDown(wrapPtr(e));
    });

    dom.addEventListener('pointermove', (e) => {
      if (this.app.viewport.isNavigating()) return;
      if (this.activeTool) this.activeTool.onMouseMove(wrapPtr(e));
    });

    dom.addEventListener('pointerup', (e) => {
      if (this.app.viewport.isNavigating()) return;
      if (e.button !== 0) return;
      if (this.activeTool) this.activeTool.onMouseUp(wrapPtr(e));
    });

    window.addEventListener('keydown', (e) => {
      if (this.suspendedForCapture) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      // 1. Hoàn tác / Làm lại cố định (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          const cmd = this.app.commands.undo();
          if (cmd) this.app.setStatus(`Hoàn tác: ${cmd.label}`);
          return;
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          e.preventDefault();
          const cmd = this.app.commands.redo();
          if (cmd) this.app.setStatus(`Làm lại: ${cmd.label}`);
          return;
        }
      }

      // 2. Ưu tiên VCB bắt ký tự số / Enter / Backspace khi đang gõ
      if (this.app.vcb.handleKeyDown(e)) return;

      // 3. Phím Space thoát lệnh của mọi công cụ trên toolbar -> quay về Select (giống SketchUp)
      if ((e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.target && typeof e.target.blur === 'function' && tag === 'button') {
          e.target.blur();
        }
        if (this.activeTool && this.activeTool.id !== 'select') {
          this.activeTool.onCancel?.();
          this.activate('select');
          return;
        }
      }

      // 3b. Phím Escape hủy thao tác đang dở của công cụ
      if (e.key === 'Escape') {
        if (this.activeTool) this.activeTool.onCancel();
        return;
      }

      // 4. Cho công cụ hiện tại xử lý trước (mũi tên khóa trục, Delete, Ctrl copy...)
      if (this.activeTool && this.activeTool.onKeyDown(e)) return;

      // 5. Khớp phím tắt tùy biến từ SettingsManager (bao gồm H=Hide, Alt+A=Unhide All, Ctrl+G, Ctrl+E, K=Tem...)
      if (this.app.settings) {
        const actionId = this.app.settings.matchAction(e);
        if (actionId) {
          e.preventDefault();
          this._dispatchShortcutAction(actionId);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.suspendedForCapture) return;
      if (this.activeTool && this.activeTool.onKeyUp) {
        this.activeTool.onKeyUp(e);
      }
    });
  }
}
