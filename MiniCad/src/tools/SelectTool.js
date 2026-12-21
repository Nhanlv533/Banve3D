// Công cụ Chọn (SelectTool — Phím Space) giống SketchUp:
// - Click chọn 1 khối | Shift+Click thêm/bỏ chọn
// - Kéo hộp Trái → Phải (viền liền): chọn đối tượng nằm TRỌN trong khung
// - Kéo hộp Phải → Trái (viền nét đứt): chọn đối tượng CHẠM/CẮT khung
// - Phím Delete: xóa các khối đang chọn (hoàn tác được bằng Ctrl+Z)

import { BaseTool } from './BaseTool.js';

export class SelectTool extends BaseTool {
  constructor(app) {
    super(app, 'select', 'Chọn (Select)', 'Space');
    this.cursor = 'default';
    this.dragBox = null; // { x0, y0, x1, y1, moved }
    this._lastClickTime = 0;
    this._lastClickSolidId = null;
    this.app.model.on('selection', () => {
      if (this.app.tools && this.app.tools.activeTool === this) {
        this._syncVcbCount();
      }
    });
  }

  activate() {
    this.dragBox = null;
    this.app.vcb.setLabel('Đang chọn');
    this._syncVcbCount();
    this.app.setStatus('[Chọn - Space] Click chọn tấm | Shift+Click chọn nhiều | Kéo hộp Trái→Phải (trọn khối) / Phải→Trái (chạm cắt) | Delete để xóa.');
  }

  deactivate() {
    this.dragBox = null;
    this.app.viewport.setHoveredSolid(null);
  }

  onCancel() {
    if (this.dragBox) {
      this.dragBox = null;
      this.app.viewport.render();
    } else if (this.app.model.activeSolidId) {
      this.app.model.exitSolidDetail();
      this.app.setStatus('Đã thoát chế độ xem chi tiết bên trong tấm.');
    } else if (this.app.model.activeGroupId) {
      this.app.model.exitGroup();
      this.app.setStatus('Đã thoát khỏi chế độ sửa Group.');
    } else {
      this.app.model.clearSelection();
      this._syncVcbCount();
    }
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this.dragBox = {
      x0: ev.x, y0: ev.y,
      x1: ev.x, y1: ev.y,
      moved: false,
      shiftKey: ev.shiftKey,
      ctrlKey: ev.ctrlKey,
    };
  }

  onMouseMove(ev) {
    if (this.dragBox) {
      this.dragBox.x1 = ev.x;
      this.dragBox.y1 = ev.y;
      if (Math.hypot(ev.x - this.dragBox.x0, ev.y - this.dragBox.y0) > 5) {
        this.dragBox.moved = true;
      }
      this.app.viewport.render();
      return;
    }

    const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
    this.app.viewport.setHoveredSolid(hit ? hit.solidId : null);
  }

  onMouseUp(ev) {
    if (!this.dragBox || ev.button !== 0) return;
    const box = this.dragBox;
    this.dragBox = null;

    if (!box.moved) {
      // 0. Nếu đang ở trong chế độ xem chi tiết bên trong 1 Tấm (activeSolidId):
      //    Ưu tiên click chọn trực tiếp chi tiết CNC con (ABF_KhuDao, Bào rãnh, Chân chó, Cam/Chốt)!
      const activeSid = this.app.model.activeSolidId;
      if (activeSid) {
        const subFeat = this.app.viewport.pickSubFeatureAt(activeSid, ev.x, ev.y);
        if (subFeat) {
          this.app.model.setSelectedSubFeature(subFeat);
          this.app.viewport.render();
          return;
        }
        const edgeHit = typeof this.app.viewport.pickEdgeSegmentAt === 'function'
          ? this.app.viewport.pickEdgeSegmentAt(activeSid, ev.x, ev.y, 9)
          : null;
        if (edgeHit) {
          this.app.model.setSelectedEdge(edgeHit);
          const lenStr = Number.isInteger(edgeHit.lengthMm) ? `${edgeHit.lengthMm} mm` : `~ ${edgeHit.lengthMm.toFixed(1)} mm`;
          const prefix = edgeHit.isCurve ? `Curve (${edgeHit.segments} đoạn)` : 'Edge';
          this.app.setStatus(`${prefix} — Độ dài (Length): ${lenStr}`);
          this.app.viewport.render();
          return;
        }
        const hitCheck = this.app.viewport.raycastSolids(ev.x, ev.y);
        if (hitCheck && hitCheck.solidId === activeSid) {
          // Click lên mặt trống của chính tấm đang mở -> bỏ chọn chi tiết con / cạnh nhưng vẫn ở trong tấm
          this.app.model.setSelectedSubFeature(null);
          this.app.model.setSelectedEdge(null);
          this.app.viewport.render();
          return;
        }
        // Click ra ngoài tấm -> thoát khỏi tấm!
        this.app.model.exitSolidDetail();
        if (!hitCheck) {
          this.app.setStatus('Đã thoát chế độ xem chi tiết bên trong tấm.');
          this._syncVcbCount();
          this.app.viewport.render();
          return;
        }
      }

      // Ưu tiên kiểm tra click trực tiếp lên đường gióng (Guide) để dễ chọn & xóa bằng Delete
      const guideId = this.app.viewport.pickGuideAt(ev.x, ev.y, 8);
      if (guideId) {
        if (box.shiftKey) {
          this.app.model.toggleGuideSelection(guideId);
        } else if (box.ctrlKey) {
          const curG = new Set(this.app.model.getSelectedGuideIds());
          curG.add(guideId);
          this.app.model.setSelection(this.app.model.getSelectedIds(), Array.from(curG));
        } else {
          this.app.model.setSelection([], [guideId]);
        }
        this._syncVcbCount();
        this.app.viewport.render();
        return;
      }

      // Click đơn lên khối Solid (hỗ trợ chọn cả Group & Double-click mở sửa bên trong Group!)
      const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
      if (hit) {
        const solid = this.app.model.solids.get(hit.solidId);
        const now = performance.now();
        const isDbl = (now - this._lastClickTime < 340) && (this._lastClickSolidId === hit.solidId);
        this._lastClickTime = now;
        this._lastClickSolidId = hit.solidId;

        // Nếu đang ở trong Edit Group và click ra khối ngoài Group -> thoát Group trước
        if (this.app.model.activeGroupId && solid && solid.groupId !== this.app.model.activeGroupId) {
          this.app.model.exitGroup();
        }

        // Double-click vào Group -> mở vào bên trong để sửa từng tấm rời!
        if (isDbl && solid && solid.groupId && this.app.model.activeGroupId !== solid.groupId) {
          this.app.model.enterGroup(solid.groupId);
          this.app.model.setSelection([solid.id], []);
          this.app.setStatus(`Đang sửa bên trong "${solid.groupName}" — Nháy đúp thêm lần nữa vào tấm để xem chi tiết CNC bên trong tấm.`);
          this._syncVcbCount();
          this.app.viewport.render();
          return;
        }

        // Double-click trực tiếp vào 1 Tấm ván -> mở xem & chỉnh Tag / Instance của từng chi tiết CNC bên trong tấm (giống SketchUp!)
        if (isDbl && solid && !solid.isFace2D() && (!solid.groupId || this.app.model.activeGroupId === solid.groupId)) {
          this.app.model.enterSolidDetail(solid.id);
          this.app.setStatus(`🔍 Đang xem bên trong tấm "${solid.name}" — Click vào vòng tròn Khử dao / Rãnh / Chân chó / Lỗ Cam để xem & sửa Tag, Instance (Esc thoát).`);
          this._syncVcbCount();
          this.app.viewport.render();
          return;
        }

        const idsToPick = (solid && solid.groupId && this.app.model.activeGroupId !== solid.groupId)
          ? this.app.model.getGroupMemberIds(solid.groupId)
          : [hit.solidId];

        if (box.shiftKey) {
          const cur = new Set(this.app.model.getSelectedIds());
          const allSelected = idsToPick.every((id) => cur.has(id));
          idsToPick.forEach((id) => (allSelected ? cur.delete(id) : cur.add(id)));
          this.app.model.setSelection(Array.from(cur), this.app.model.getSelectedGuideIds());
        } else if (box.ctrlKey) {
          const cur = new Set(this.app.model.getSelectedIds());
          idsToPick.forEach((id) => cur.add(id));
          this.app.model.setSelection(Array.from(cur), this.app.model.getSelectedGuideIds());
        } else {
          this.app.model.setSelection(idsToPick, []);
        }
      } else if (!box.shiftKey && !box.ctrlKey) {
        if (this.app.model.activeGroupId) {
          this.app.model.exitGroup();
          this.app.setStatus('Đã thoát khỏi chế độ sửa Group.');
        } else {
          this.app.model.clearSelection();
        }
      }
    } else {
      // Quét hộp chọn (Window vs Crossing)
      const isCrossing = box.x1 < box.x0; // Phải -> Trái = Crossing
      const minX = Math.min(box.x0, box.x1);
      const maxX = Math.max(box.x0, box.x1);
      const minY = Math.min(box.y0, box.y1);
      const maxY = Math.max(box.y0, box.y1);

      const matched = [];
      for (const solid of this.app.model.getVisibleSolids()) {
        const verts = solid.getVertices();
        let sMinX = Infinity, sMinY = Infinity, sMaxX = -Infinity, sMaxY = -Infinity;
        let allInside = true;
        let anyVisible = false;

        for (const v of verts) {
          const p = this.app.viewport.projectToScreen(v);
          if (!p) { allInside = false; continue; }
          anyVisible = true;
          sMinX = Math.min(sMinX, p.x); sMaxX = Math.max(sMaxX, p.x);
          sMinY = Math.min(sMinY, p.y); sMaxY = Math.max(sMaxY, p.y);
          if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) {
            allInside = false;
          }
        }
        if (!anyVisible) continue;

        const overlaps = !(sMaxX < minX || sMinX > maxX || sMaxY < minY || sMinY > maxY);
        if (isCrossing ? overlaps : allInside) {
          matched.push(solid.id);
        }
      }

      if (box.shiftKey || box.ctrlKey) {
        const cur = new Set(this.app.model.getSelectedIds());
        matched.forEach((id) => cur.add(id));
        this.app.model.setSelection(Array.from(cur));
      } else {
        this.app.model.setSelection(matched);
      }
    }

    this._syncVcbCount();
    this.app.viewport.render();
  }

  onKeyDown(e) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      // Nếu đang chọn 1 chi tiết CNC con bên trong tấm -> xóa đúng chi tiết con đó (hỗ trợ Ctrl+Z)!
      const subData = this.app.model.getSubFeatureData();
      if (subData) {
        const { solid, listKey, index, item } = subData;
        const clonedItem = JSON.parse(JSON.stringify(item));
        const model = this.app.model;
        this.app.commands.execute({
          label: `Xóa chi tiết CNC (${clonedItem.tag || clonedItem.layer || 'ABF'})`,
          execute() {
            if (Array.isArray(solid.attributes[listKey])) {
              solid.attributes[listKey].splice(index, 1);
            }
            model.selectedSubFeature = null;
            model.emit('change', { reason: 'delete_sub_feature' });
            model.emit('selection', model.getSelectedIds());
          },
          undo() {
            if (!Array.isArray(solid.attributes[listKey])) solid.attributes[listKey] = [];
            solid.attributes[listKey].splice(index, 0, JSON.parse(JSON.stringify(clonedItem)));
            model.selectedSubFeature = { solidId: solid.id, kind: subData.kind, index };
            model.emit('change', { reason: 'undo_delete_sub_feature' });
            model.emit('selection', model.getSelectedIds());
          },
        });
        this.app.setStatus('Đã xóa chi tiết CNC bên trong tấm (Ctrl+Z để hoàn tác).');
        e.preventDefault();
        return true;
      }
      if (e.key !== 'Delete') return false;
      const selectedSolids = this.app.model.getSelectedSolids();
      const selectedGuides = this.app.model.getSelectedGuides();
      if (selectedSolids.length === 0 && selectedGuides.length === 0) return false;

      const solidClones = selectedSolids.map((s) => s.clone());
      const guideClones = selectedGuides.map((g) => g.clone());
      const total = solidClones.length + guideClones.length;
      const model = this.app.model;
      this.app.commands.execute({
        label: `Xóa ${total} đối tượng`,
        execute() {
          solidClones.forEach((s) => model.removeSolid(s.id, true));
          guideClones.forEach((g) => model.removeGuide(g.id));
          model.emit('change', { reason: 'delete_batch' });
          model.emit('selection', model.getSelectedIds());
        },
        undo() {
          solidClones.forEach((s) => model.addSolid(s.clone(), true));
          guideClones.forEach((g) => model.addGuide(g.clone()));
          model.setSelection(solidClones.map((s) => s.id), guideClones.map((g) => g.id));
          model.emit('change', { reason: 'restore_batch' });
        },
      });
      this._syncVcbCount();
      this.app.setStatus(`Đã xóa ${total} đối tượng (nhấn Ctrl+Z để hoàn tác).`);
      e.preventDefault();
      return true;
    }
    return false;
  }

  _syncVcbCount() {
    const n = this.app.model.selection.size + this.app.model.selectedGuides.size;
    this.app.vcb.setLiveValue(n > 0 ? `${n} đối tượng` : '0');
  }

  drawOverlay(ctx) {
    if (!this.dragBox || !this.dragBox.moved) return;
    const { x0, y0, x1, y1 } = this.dragBox;
    const isCrossing = x1 < x0;
    const rx = Math.min(x0, x1);
    const ry = Math.min(y0, y1);
    const rw = Math.abs(x1 - x0);
    const rh = Math.abs(y1 - y0);

    ctx.save();
    ctx.fillStyle = isCrossing ? 'rgba(22, 163, 74, 0.12)' : 'rgba(37, 99, 235, 0.12)';
    ctx.strokeStyle = isCrossing ? '#16a34a' : '#2563eb';
    ctx.lineWidth = 1.5;
    if (isCrossing) ctx.setLineDash([5, 4]);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }
}
