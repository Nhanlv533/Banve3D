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

    // Điều khiển cảm ứng thông minh (điện thoại / iPad) — không ảnh hưởng chuột PC!
    const touches = new Map();
    let touchState = null; // { mode: 'tap_or_orbit'|'orbit'|'tool'|'pinch', ... }

    const touchCenterDist = () => {
      const vals = Array.from(touches.values());
      if (vals.length < 2) return null;
      const a = vals[0];
      const b = vals[1];
      return {
        mx: (a.x + b.x) * 0.5,
        my: (a.y + b.y) * 0.5,
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
      };
    };

    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        e.preventDefault();
        try { dom.setPointerCapture(e.pointerId); } catch (_err) {}
        const pt = this.app.viewport.getLocalCoords(e.clientX, e.clientY);
        touches.set(e.pointerId, { x: pt.x, y: pt.y });

        if (touches.size === 1) {
          const isMobileMoveTap = this.activeTool && this.activeTool.id === 'move' && window.innerWidth <= 900;
          if (this.activeTool && ((this.activeTool.id === 'select' && !this.mobileBoxSelect) || this.activeTool.id === 'sx_cnc' || isMobileMoveTap)) {
            touchState = { mode: 'tap_or_orbit', startX: pt.x, startY: pt.y, lastX: pt.x, lastY: pt.y, raw: e };
          } else {
            touchState = { mode: 'tool', lastX: pt.x, lastY: pt.y };
            if (this.activeTool) this.activeTool.onMouseDown(wrapPtr(e));
          }
        } else if (touches.size === 2) {
          // Chuyển sang 2 ngón zoom/pan ngay lập tức
          if (touchState && touchState.mode === 'tool' && this.activeTool?.onCancel) {
            this.activeTool.onCancel();
          }
          const cd = touchCenterDist();
          touchState = { mode: 'pinch', ...cd };
        }
        return;
      }

      if (this.app.viewport.isNavigating()) return;
      if (e.button !== 0) return;
      if (e.altKey) return;
      if (this.activeTool) this.activeTool.onMouseDown(wrapPtr(e));
    }, { passive: false });

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (!touches.has(e.pointerId) || !touchState) return;
        e.preventDefault();
        const pt = this.app.viewport.getLocalCoords(e.clientX, e.clientY);
        touches.set(e.pointerId, { x: pt.x, y: pt.y });

        if (touchState.mode === 'pinch' && touches.size >= 2) {
          const cd = touchCenterDist();
          if (!cd) return;
          const dx = cd.mx - touchState.mx;
          const dy = cd.my - touchState.my;
          this.app.viewport.panByPixels(dx, dy);
          if (touchState.dist > 10 && cd.dist > 10) {
            const zoomFactor = touchState.dist / cd.dist;
            if (Math.abs(zoomFactor - 1) > 0.004) {
              this.app.viewport.zoomAtPixel(cd.mx, cd.my, zoomFactor);
            }
          }
          this.app.viewport.render();
          touchState.mx = cd.mx;
          touchState.my = cd.my;
          touchState.dist = cd.dist;
          return;
        }

        if (touchState.mode === 'tap_or_orbit') {
          if (Math.hypot(pt.x - touchState.startX, pt.y - touchState.startY) > 6) {
            touchState.mode = 'orbit';
          }
        }
        if (touchState.mode === 'orbit') {
          const dx = pt.x - touchState.lastX;
          const dy = pt.y - touchState.lastY;
          touchState.lastX = pt.x;
          touchState.lastY = pt.y;
          this.app.viewport.orbitByPixels(dx, dy);
          this.app.viewport.render();
          return;
        }
        if (touchState.mode === 'tool' && this.activeTool) {
          this.activeTool.onMouseMove(wrapPtr(e));
        }
        return;
      }

      if (this.app.viewport.isNavigating()) return;
      if (this.activeTool) this.activeTool.onMouseMove(wrapPtr(e));
    }, { passive: false });

    const endTouch = (e) => {
      if (e.pointerType !== 'touch') return;
      if (!touches.has(e.pointerId)) return;
      const pt = this.app.viewport.getLocalCoords(e.clientX, e.clientY);
      touches.delete(e.pointerId);

      if (touchState && touchState.mode === 'tap_or_orbit' && touches.size === 0) {
        const fakeEvt = { x: pt.x, y: pt.y, button: 0, shiftKey: false, ctrlKey: false, altKey: false, raw: e };
        if (this.activeTool) {
          this.activeTool.onMouseDown(fakeEvt);
          this.activeTool.onMouseUp(fakeEvt);
        }
      } else if (touchState && touchState.mode === 'tool' && touches.size === 0 && this.activeTool) {
        this.activeTool.onMouseUp(wrapPtr(e));
      }

      if (touches.size === 0) {
        touchState = null;
      } else if (touches.size === 1) {
        const rem = Array.from(touches.values())[0];
        touchState = { mode: 'orbit', lastX: rem.x, lastY: rem.y };
      }
    };

    dom.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') {
        endTouch(e);
        return;
      }
      if (this.app.viewport.isNavigating()) return;
      if (e.button !== 0) return;
      if (this.activeTool) this.activeTool.onMouseUp(wrapPtr(e));
    });
    dom.addEventListener('pointercancel', endTouch);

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
