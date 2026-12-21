// ContextMenu: Menu chuột phải chuẩn SketchUp trực tiếp trên Viewport 3D
// Tích hợp: Tạo Component, Tách riêng (Make Unique), Gom Group (Ctrl+G), Tách Group (Ctrl+E), Sửa Group, Boolean, Ẩn/Hiện & Xóa

export class ContextMenu {
  constructor(app) {
    this.app = app;
    this.el = document.createElement('div');
    this.el.id = 'viewport-context-menu';
    this.el.className = 'context-menu';
    document.body.appendChild(this.el);

    this._bindEvents();
  }

  _bindEvents() {
    const dom = this.app.viewport.renderer.domElement;

    dom.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._openAt(e.clientX, e.clientY);
    });

    window.addEventListener('pointerdown', (e) => {
      if (!this.el.classList.contains('open')) return;
      if (!this.el.contains(e.target)) {
        this.close();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.el.classList.contains('open')) {
        this.close();
      }
    });

    window.addEventListener('blur', () => this.close());
  }

  close() {
    this.el.classList.remove('open');
  }

  _openAt(clientX, clientY) {
    const pt = this.app.viewport.getLocalCoords(clientX, clientY);
    const model = this.app.model;

    // 1. Kiểm tra chuột phải có đang chỉ vào Đường gióng hay Khối 3D không
    const guideId = this.app.viewport.pickGuideAt(pt.x, pt.y, 9);
    const hit = guideId ? null : this.app.viewport.raycastSolids(pt.x, pt.y);

    if (guideId) {
      if (!model.selectedGuides.has(guideId)) {
        model.setSelection([], [guideId]);
      }
    } else if (hit) {
      const solid = model.solids.get(hit.solidId);
      if (solid && !model.selection.has(solid.id)) {
        // Nếu solid thuộc Group và đang không mở sửa Group đó -> chọn cả Group
        const ids = (solid.groupId && model.activeGroupId !== solid.groupId)
          ? model.getGroupMemberIds(solid.groupId)
          : [solid.id];
        model.setSelection(ids, []);
      }
    }

    const items = this._buildItems(hit, guideId);
    if (items.length === 0) {
      this.close();
      return;
    }

    this.el.innerHTML = items.map((it, idx) => {
      if (it.sep) return '<div class="dd-sep"></div>';
      const dis = it.disabled ? 'disabled' : '';
      const kbd = it.kbd ? `<small>${it.kbd}</small>` : '';
      return `<button class="dd-item ${it.danger ? 'danger' : ''}" data-ctx-idx="${idx}" ${dis}><span>${it.label}</span>${kbd}</button>`;
    }).join('');

    this.el.querySelectorAll('.dd-item[data-ctx-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.ctxIdx);
        const item = items[idx];
        this.close();
        if (item && typeof item.action === 'function') item.action();
      });
    });

    this.el.classList.add('open');

    // Tự căn vị trí tránh tràn mép phải / mép dưới màn hình
    const rect = this.el.getBoundingClientRect();
    const maxX = Math.max(6, window.innerWidth - rect.width - 8);
    const maxY = Math.max(6, window.innerHeight - rect.height - 8);
    this.el.style.left = `${Math.min(clientX, maxX)}px`;
    this.el.style.top = `${Math.min(clientY, maxY)}px`;
  }

  _buildItems(hit, guideId) {
    const model = this.app.model;
    const selSolids = model.getSelectedSolids();
    const selGuides = model.getSelectedGuides();
    const items = [];

    // Trường hợp chuột phải vào đường gióng
    if (guideId && selGuides.length > 0) {
      items.push({
        label: '🗑 Xóa đường gióng này',
        kbd: 'Del',
        danger: true,
        action: () => this._deleteSelected(),
      });
      if (model.guides.size > 1) {
        items.push({
          label: 'Xóa toàn bộ đường gióng',
          action: () => {
            const snap = Array.from(model.guides.values()).map((g) => g.clone());
            this.app.commands.execute({
              label: `Xóa toàn bộ ${snap.length} đường gióng`,
              execute() { model.clearGuides(); },
              undo() { snap.forEach((g) => model.addGuide(g.clone())); },
            });
            this.app.setStatus(`Đã xóa toàn bộ ${snap.length} đường gióng.`);
          },
        });
      }
      return items;
    }

    // Trường hợp đang chọn khối Solid
    if (selSolids.length > 0) {
      const hasGroup = selSolids.some((s) => !!s.groupId);
      const firstGroupId = selSolids.find((s) => !!s.groupId)?.groupId || null;
      const isSingle = selSolids.length === 1;
      const isComp = selSolids.some((s) => !!s.componentId);
      const solid3DCount = selSolids.filter((s) => !s.isFace2D()).length;

      // Component & Make Unique (tích hợp trực tiếp vào chuột phải theo yêu cầu!)
      if (isSingle && !selSolids[0].componentId) {
        items.push({
          label: '◆ Tạo Component',
          kbd: 'G',
          action: () => this.app.ops.makeComponentSelection(),
        });
      }
      if (isComp) {
        items.push({
          label: '◇ Tách riêng (Make Unique)',
          action: () => this.app.ops.makeUniqueSelection(),
        });
      }

      // Make Group & Tách Group (Explode: chỉ mở khóa khi chuột phải vào Group, ngược lại mờ & không tương tác)
      if (selSolids.length >= 1) {
        items.push({
          label: '▣ Make Group',
          kbd: 'Ctrl+G',
          action: () => this.app.ops.groupSelection(),
        });
      }
      if (firstGroupId && model.activeGroupId !== firstGroupId) {
        items.push({
          label: '✎ Sửa bên trong Group',
          kbd: 'Dbl-Click',
          action: () => {
            model.enterGroup(firstGroupId);
            const grp = model.groups.get(firstGroupId);
            this.app.setStatus(`Đang sửa bên trong "${grp ? grp.name : firstGroupId}" — Esc hoặc click vùng trống để thoát.`);
          },
        });
      }
      items.push({
        label: '◫ Tách Group (Explode)',
        kbd: 'Ctrl+E',
        disabled: !hasGroup,
        action: () => { if (hasGroup) this.app.ops.explodeSelection(); },
      });

      if (hasGroup) {
        items.push({
          label: '⭐ Lưu vào Thư viện mẫu',
          action: () => {
            if (this.app.sanxuatUi && typeof this.app.sanxuatUi.promptSaveSelectionToLibrary === 'function') {
              this.app.sanxuatUi.promptSaveSelectionToLibrary(firstGroupId);
            }
          },
        });
      }

      // Phép Boolean khi đang chọn >= 2 khối 3D
      if (solid3DCount >= 2) {
        items.push({ sep: true });
        items.push({
          label: '✂ Trừ khối (Subtract)',
          action: () => this.app.ops.booleanOp('subtract'),
        });
        items.push({
          label: '⊕ Hợp khối (Union)',
          action: () => this.app.ops.booleanOp('union'),
        });
        items.push({
          label: '⊗ Giao khối (Intersect)',
          action: () => this.app.ops.booleanOp('intersect'),
        });
      }

      items.push({ sep: true });
      if (isSingle && !selSolids[0].isFace2D()) {
        items.push({
          label: selSolids[0].label?.enabled ? '🏷 Cập nhật tem nhãn 3D' : '🏷 Gắn tem nhãn 3D cho tấm này',
          action: () => {
            const s = selSolids[0];
            const prev = s.label ? JSON.parse(JSON.stringify(s.label)) : null;
            const next = s.computeLabelPlacement();
            if (!next) return;
            this.app.commands.execute({
              label: `Gắn tem #${s.panelId} (${s.name})`,
              execute() { s.label = JSON.parse(JSON.stringify(next)); model.notifyGeometryChanged([s.id]); },
              undo() { s.label = prev ? JSON.parse(JSON.stringify(prev)) : null; model.notifyGeometryChanged([s.id]); },
            });
            this.app.setStatus(`✔ Đã dán tem #${s.panelId}.${s.name} trên mặt lớn nhất.`);
          },
        });
      }
      items.push({
        label: '👁 Ẩn đối tượng (Hide)',
        kbd: this.app.settings?.getShortcut('action:hide') || 'H',
        action: () => this.app.ops.hideSelection(),
      });
      items.push({
        label: '🗑 Xóa đối tượng',
        kbd: 'Del',
        danger: true,
        action: () => this._deleteSelected(),
      });
    } else {
      // Chuột phải vào vùng trống
      if (model.activeGroupId) {
        items.push({
          label: '↩ Thoát chế độ sửa Group',
          kbd: 'Esc',
          action: () => {
            model.exitGroup();
            this.app.setStatus('Đã thoát chế độ sửa Group.');
          },
        });
      }

      const hiddenCount = Array.from(model.solids.values()).filter((s) => !s.visible).length;
      if (hiddenCount > 0) {
        items.push({
          label: `👁 Hiện tất cả đối tượng ẩn (${hiddenCount})`,
          kbd: this.app.settings?.getShortcut('action:unhide_all') || 'Alt+A',
          action: () => this.app.ops.unhideAll(),
        });
      }

      items.push({
        label: '⤢ Vừa khung hình (Zoom Extents)',
        kbd: 'Shift+Z',
        action: () => this.app.viewport.zoomExtents(),
      });
    }

    return items;
  }

  _deleteSelected() {
    const model = this.app.model;
    const solidClones = model.getSelectedSolids().map((s) => s.clone());
    const guideClones = model.getSelectedGuides().map((g) => g.clone());
    const total = solidClones.length + guideClones.length;
    if (total === 0) return;

    this.app.commands.execute({
      label: `Xóa ${total} đối tượng`,
      execute() {
        solidClones.forEach((s) => model.removeSolid(s.id, true));
        guideClones.forEach((g) => model.removeGuide(g.id));
        model.emit('change', { reason: 'ctx_delete' });
        model.emit('selection', model.getSelectedIds());
      },
      undo() {
        solidClones.forEach((s) => model.addSolid(s.clone(), true));
        guideClones.forEach((g) => model.addGuide(g.clone()));
        model.setSelection(solidClones.map((s) => s.id), guideClones.map((g) => g.id));
        model.emit('change', { reason: 'ctx_delete_undo' });
      },
    });
    this.app.setStatus(`Đã xóa ${total} đối tượng (Ctrl+Z để hoàn tác).`);
  }
}
