// Công cụ Di chuyển & Nhân bản Mảng (MoveTool — Phím M) chuẩn SketchUp:
// - Di chuyển 1 hoặc nhiều khối đang chọn (nếu chưa chọn, click trực tiếp vào khối để kéo luôn)
// - Nhấn Ctrl bật/tắt chế độ Copy (+)
// - Đầy đủ bắt điểm 3D Inference + khóa trục →/←/↑ & Shift
// - Gõ VCB: "500" + Enter để di chuyển/copy đúng 500 mm
// - Ngay sau khi Copy xong: gõ "*4" (hoặc "x4") để nhân bản 4 bản nối tiếp, hoặc "/4" để chia đều 4 khoảng!

import { BaseTool } from './BaseTool.js';
import { AXIS_CSS, fmtMm } from '../core/Constants.js';
import { v3 } from '../core/GeomMath.js';
import { VcbController } from '../core/VcbController.js';

export class MoveTool extends BaseTool {
  constructor(app) {
    super(app, 'move', 'Di chuyển / Copy (Move)', 'M');
    this.cursor = 'move';
    this.copyMode = false;
    this.drag = null; // { targets, basePt, beforeSnaps, previewCopies, delta, hoverSnap }
    this.lastAction = null; // { mode: 'move'|'copy', sources, copies, delta, beforeSnaps }
    this.hoverSnap = null;
    this.lastMouse = null;
    this.shiftAxisLock = null;
    this._mobAxis = 'x';
    this._mobSign = 1;
    this._mobPanelEl = null;
    this._mobSelUnsub = null;
  }

  _isMobileLayout() {
    return typeof window !== 'undefined' && window.innerWidth <= 900;
  }

  activate() {
    this.drag = null;
    this.hoverSnap = null;
    this.axisLock = null;
    this.shiftAxisLock = null;
    this.app.vcb.setLabel('Khoảng cách');
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
    if (this._isMobileLayout()) {
      this._showMobileMovePanel(true);
      if (!this._mobSelUnsub && this.app.model && typeof this.app.model.on === 'function') {
        this._mobSelUnsub = this.app.model.on('selection', () => this._syncMobileMoveCount());
      }
      this._syncMobileMoveCount();
    }
  }

  deactivate() {
    if (this.drag) this._abortDrag();
    this.app.viewport.setHoveredSolid(null);
    this.hoverSnap = null;
    this._showMobileMovePanel(false);
    if (this._mobSelUnsub) {
      this._mobSelUnsub();
      this._mobSelUnsub = null;
    }
  }

  onCancel() {
    if (this.drag) {
      this._abortDrag();
      this.app.vcb.setLiveValue('0 mm');
      this._updateStatus();
    } else if (this._isMobileLayout() && this.app.tools && typeof this.app.tools.activate === 'function') {
      this.app.tools.activate('select');
    }
  }

  moveSelectedByAxis(axis, distMm, keepCopy = false) {
    const targets = this.app.model.getSelectedSolids();
    if (targets.length === 0) {
      this.app.setStatus('Chưa chọn khối nào — chạm trực tiếp vào khối trên màn hình 3D để chọn.');
      return false;
    }
    const d = Number(distMm);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-6) {
      this.app.setStatus('Nhập khoảng cách khác 0 (mm) rồi ấn OK.');
      return false;
    }
    const ax = String(axis || 'x').toLowerCase();
    const delta = ax === 'y' ? [0, d, 0] : (ax === 'z' ? [0, 0, d] : [d, 0, 0]);
    const beforeSnaps = targets.map((s) => s.snapshotGeometry());
    this._commitMoveOrCopy(targets, beforeSnaps, [], delta, Boolean(keepCopy));
    if (this.app.vcb) {
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(d))} mm`);
    }
    this._syncMobileMoveCount();
    if (this.app.viewport && typeof this.app.viewport.render === 'function') {
      this.app.viewport.render();
    }
    return true;
  }

  _ensureMobileMovePanel() {
    if (this._mobPanelEl || typeof document === 'undefined') return this._mobPanelEl;
    const el = document.createElement('div');
    el.id = 'mob-move-panel';
    el.className = 'mob-move-panel';
    el.innerHTML = `
      <div class="mob-mv-head">
        <span>Di chuyển (<b id="mob-mv-cnt">0 khối</b>)</span>
        <button type="button" class="mob-mv-x" id="mob-mv-close" title="Đóng">✕</button>
      </div>
      <div class="mob-mv-axes">
        <button type="button" class="mob-mv-ax ax-x active" data-ax="x">Trục X</button>
        <button type="button" class="mob-mv-ax ax-y" data-ax="y">Trục Y</button>
        <button type="button" class="mob-mv-ax ax-z" data-ax="z">Trục Z</button>
      </div>
      <div class="mob-mv-row">
        <button type="button" class="mob-mv-sign" id="mob-mv-sign" title="Đổi chiều dương / âm">+</button>
        <input type="text" inputmode="decimal" class="mob-mv-inp" id="mob-mv-dist" placeholder="Nhập cự li..." value="100" />
        <span class="mob-mv-unit">mm</span>
        <button type="button" class="mob-mv-ok" id="mob-mv-ok">✓ OK</button>
      </div>
      <label class="mob-mv-copy">
        <input type="checkbox" id="mob-mv-copy" />
        <span>Giữ lại bản sao (Copy)</span>
      </label>
    `;

    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    const axBtns = Array.from(el.querySelectorAll('.mob-mv-ax'));
    const syncAxisUI = () => {
      axBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.ax === this._mobAxis));
    };
    axBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this._mobAxis = btn.dataset.ax || 'x';
        syncAxisUI();
      });
    });

    const signBtn = el.querySelector('#mob-mv-sign');
    const syncSignUI = () => {
      if (!signBtn) return;
      signBtn.textContent = this._mobSign >= 0 ? '+' : '−';
      signBtn.classList.toggle('neg', this._mobSign < 0);
    };
    if (signBtn) {
      signBtn.addEventListener('click', () => {
        this._mobSign = this._mobSign >= 0 ? -1 : 1;
        syncSignUI();
      });
    }

    const distInp = el.querySelector('#mob-mv-dist');
    const copyChk = el.querySelector('#mob-mv-copy');
    const okBtn = el.querySelector('#mob-mv-ok');
    const closeBtn = el.querySelector('#mob-mv-close');

    const runApply = () => {
      const raw = String(distInp?.value || '').trim().replace(',', '.');
      const num = parseFloat(raw);
      if (!Number.isFinite(num) || Math.abs(num) < 1e-6) {
        this.app.setStatus('Nhập khoảng cách khác 0 (mm) rồi ấn OK.');
        if (distInp) distInp.focus();
        return;
      }
      const signedDist = (raw.startsWith('-') || raw.startsWith('+')) ? num : (num * this._mobSign);
      this.moveSelectedByAxis(this._mobAxis, signedDist, Boolean(copyChk?.checked));
      if (distInp) distInp.blur();
    };

    if (okBtn) okBtn.addEventListener('click', runApply);
    if (distInp) {
      distInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          runApply();
        }
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        if (this.app.tools && typeof this.app.tools.activate === 'function') {
          this.app.tools.activate('select');
        }
      });
    }

    document.body.appendChild(el);
    this._mobPanelEl = el;
    syncAxisUI();
    syncSignUI();
    return el;
  }

  _syncMobileMoveCount() {
    if (!this._mobPanelEl) return;
    const cntEl = this._mobPanelEl.querySelector('#mob-mv-cnt');
    if (!cntEl) return;
    const n = this.app.model ? this.app.model.getSelectedSolids().length : 0;
    cntEl.textContent = n > 0 ? `${n} khối` : 'Chạm khối để chọn';
  }

  _showMobileMovePanel(show) {
    if (typeof document === 'undefined') return;
    if (show) {
      const el = this._ensureMobileMovePanel();
      if (el) el.classList.add('open');
    } else if (this._mobPanelEl) {
      this._mobPanelEl.classList.remove('open');
    }
  }

  _effectiveLock() {
    return this.axisLock || this.shiftAxisLock || null;
  }

  _abortDrag() {
    if (!this.drag) return;
    const d = this.drag;
    if (d.previewCopies.length > 0) {
      d.previewCopies.forEach((c) => this.app.model.removeSolid(c.id, true));
    }
    d.targets.forEach((s, i) => s.restoreGeometry(d.beforeSnaps[i]));
    this.drag = null;
    this.axisLock = null;
    this.shiftAxisLock = null;
    this.app.model.emit('change', { reason: 'move_abort' });
  }

  _ensurePreviewCopies() {
    if (!this.drag) return;
    const d = this.drag;
    if (this.copyMode && d.previewCopies.length === 0) {
      // Khôi phục vị trí gốc và tạo bản sao để kéo
      d.targets.forEach((s, i) => s.restoreGeometry(d.beforeSnaps[i]));
      d.previewCopies = d.targets.map((s) => {
        const clone = s.clone(true);
        clone.name = `${s.name}_Copy`;
        this.app.model.addSolid(clone, true);
        return clone;
      });
    } else if (!this.copyMode && d.previewCopies.length > 0) {
      d.previewCopies.forEach((c) => this.app.model.removeSolid(c.id, true));
      d.previewCopies = [];
    }
  }

  _applyDeltaPreview(delta) {
    const d = this.drag;
    d.delta = [...delta];
    this._ensurePreviewCopies();

    if (this.copyMode) {
      d.previewCopies.forEach((c, i) => {
        c.restoreGeometry(d.beforeSnaps[i]);
        c.translate(delta);
      });
    } else {
      d.targets.forEach((s, i) => {
        s.restoreGeometry(d.beforeSnaps[i]);
        s.translate(delta);
      });
    }
    this.app.model.emit('change', { reason: 'move_preview' });
  }

  _refreshSnap(mx, my) {
    this.lastMouse = { x: mx, y: my };
    const origin = this.drag ? this.drag.basePt : null;
    let ignoreIds = null;
    if (this.drag) {
      const moving = this.drag.copyMode ? (this.drag.previewCopies || []) : (this.drag.targets || []);
      if (moving.length > 0) ignoreIds = new Set(moving.map((s) => s.id));
    }
    this.hoverSnap = this.app.inference.snap(mx, my, {
      origin,
      axisLock: this._effectiveLock(),
      ignoreIds,
    });

    if (!this.drag) {
      if (this.app.model.selection.size === 0) {
        const hit = this.app.viewport.raycastSolids(mx, my);
        this.app.viewport.setHoveredSolid(hit ? hit.solidId : null);
      } else {
        this.app.viewport.setHoveredSolid(null);
      }
      this.app.viewport.render();
      return;
    }

    if (this.hoverSnap) {
      const delta = v3.sub(this.hoverSnap.point, this.drag.basePt);
      this._applyDeltaPreview(delta);
      this.app.vcb.setLiveValue(`${fmtMm(v3.len(delta))} mm`);
    }
  }

  onMouseMove(ev) {
    this._refreshSnap(ev.x, ev.y);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;

    // Trên Mobile: chạm trực tiếp lên khối để chọn (hoặc chọn cả Group) ngay trong MoveTool,
    // còn việc di chuyển / copy thực hiện bằng bảng trục X/Y/Z phía dưới
    if (this._isMobileLayout() && ev.raw?.pointerType === 'touch') {
      const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
      if (hit) {
        const solid = this.app.model.solids.get(hit.solidId);
        if (solid) {
          const idsToPick = (solid.groupId && this.app.model.activeGroupId !== solid.groupId)
            ? this.app.model.getGroupMemberIds(solid.groupId)
            : [hit.solidId];
          this.app.model.setSelection(idsToPick, []);
          this._syncMobileMoveCount();
          this.app.setStatus(`Đã chọn ${idsToPick.length} khối — Chọn trục X/Y/Z, nhập cự li (mm) rồi ấn OK.`);
          this.app.viewport.render();
        }
      }
      return;
    }

    this._refreshSnap(ev.x, ev.y);
    if (!this.hoverSnap) return;

    if (!this.drag) {
      let targets = this.app.model.getSelectedSolids();
      if (targets.length === 0) {
        const hit = this.app.viewport.raycastSolids(ev.x, ev.y);
        if (!hit) {
          this.app.setStatus('Hãy chọn đối tượng hoặc click vào 1 khối để di chuyển.');
          return;
        }
        const s = this.app.model.solids.get(hit.solidId);
        if (!s) return;
        this.app.model.setSelection([s.id]);
        targets = [s];
      }

      this.drag = {
        targets,
        basePt: [...this.hoverSnap.point],
        beforeSnaps: targets.map((s) => s.snapshotGeometry()),
        previewCopies: [],
        delta: [0, 0, 0],
      };
      this.lastAction = null;
      this.axisLock = null;
      this.shiftAxisLock = null;
      this._updateStatus();
      this.app.viewport.render();
    } else {
      const d = this.drag;
      const dist = v3.len(d.delta);
      if (dist < 0.2) {
        this._abortDrag();
        this._updateStatus();
        return;
      }
      this._commitMoveOrCopy(d.targets, d.beforeSnaps, d.previewCopies, d.delta, this.copyMode);
      this.drag = null;
      this.axisLock = null;
      this.shiftAxisLock = null;
    }
  }

  _commitMoveOrCopy(targets, beforeSnaps, previewCopies, delta, isCopy) {
    const model = this.app.model;
    const dist = v3.len(delta);

    if (isCopy) {
      // Xóa bản preview tạm trước khi execute command để Undo/Redo sạch sẽ
      previewCopies.forEach((c) => model.removeSolid(c.id, true));
      const finalCopies = targets.map((s, i) => {
        const clone = s.clone(true);
        clone.restoreGeometry(beforeSnaps[i]);
        clone.translate(delta);
        clone.name = `${s.name}_Copy`;
        return clone;
      });

      this.app.commands.execute({
        label: `Copy ${finalCopies.length} đối tượng (${fmtMm(dist)} mm)`,
        execute() {
          finalCopies.forEach((c) => model.addSolid(c, true));
          model.setSelection(finalCopies.map((c) => c.id));
          model.emit('change', { reason: 'copy_commit' });
        },
        undo() {
          finalCopies.forEach((c) => model.removeSolid(c.id, true));
          model.setSelection(targets.map((s) => s.id));
          model.emit('change', { reason: 'copy_undo' });
        },
      });

      this.lastAction = {
        mode: 'copy',
        sources: targets,
        sourceSnaps: beforeSnaps,
        firstCopies: finalCopies,
        extraCopies: [],
        delta: [...delta],
      };
      this.app.setStatus(`✔ Đã Copy ${finalCopies.length} khối (${fmtMm(dist)} mm) — Gõ "*4" (nhân 4 bản) hoặc "/4" (chia đều 4 khoảng) + Enter để tạo mảng!`);
    } else {
      const targetIdSet = new Set(targets.map((s) => s.id));
      const partnerBeforeMap = new Map();
      for (const other of model.solids.values()) {
        if (!targetIdSet.has(other.id)) partnerBeforeMap.set(other.id, other.snapshotGeometry());
      }

      targets.forEach((s, i) => {
        s.restoreGeometry(beforeSnaps[i]);
        s.translate(delta);
      });

      const affectedPartnerIds = (this.app.cnc && typeof this.app.cnc.syncPartnerJointsForSolids === 'function')
        ? this.app.cnc.syncPartnerJointsForSolids(targets).filter((id) => !targetIdSet.has(id))
        : [];

      const afterSnaps = targets.map((s) => s.snapshotGeometry());
      const partnerEntries = affectedPartnerIds
        .map((id) => {
          const ps = model.solids.get(id);
          const pb = partnerBeforeMap.get(id);
          return (ps && pb) ? { solid: ps, before: pb, after: ps.snapshotGeometry() } : null;
        })
        .filter(Boolean);

      this.app.commands.execute({
        label: `Di chuyển ${targets.length} đối tượng (${fmtMm(dist)} mm)`,
        execute() {
          targets.forEach((s, i) => s.restoreGeometry(afterSnaps[i]));
          partnerEntries.forEach((pe) => pe.solid.restoreGeometry(pe.after));
          model.emit('change', { reason: 'move_commit' });
        },
        undo() {
          targets.forEach((s, i) => s.restoreGeometry(beforeSnaps[i]));
          partnerEntries.forEach((pe) => pe.solid.restoreGeometry(pe.before));
          model.emit('change', { reason: 'move_undo' });
        },
      });

      this.lastAction = {
        mode: 'move',
        sources: targets,
        sourceSnaps: beforeSnaps,
        delta: [...delta],
      };
      this.app.setStatus(`✔ Đã di chuyển ${targets.length} khối (${fmtMm(dist)} mm) — Gõ số mm + Enter để chỉnh lại khoảng cách.`);
    }
  }

  onKeyDown(e) {
    if (this.handleAxisLockKey(e)) {
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      this._updateStatus();
      return true;
    }

    if (e.key === 'Shift' && !e.repeat && this.drag && this.hoverSnap && this.hoverSnap.alignedAxis) {
      this.shiftAxisLock = this.hoverSnap.alignedAxis;
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      return true;
    }

    if (e.key === 'Control' && !e.repeat) {
      this.copyMode = !this.copyMode;
      if (this.drag) {
        this._applyDeltaPreview(this.drag.delta);
      }
      this._updateStatus();
      this.app.viewport.render();
      return true;
    }

    return false;
  }

  onKeyUp(e) {
    if (e.key === 'Shift' && this.shiftAxisLock) {
      this.shiftAxisLock = null;
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      return true;
    }
    return false;
  }

  onVcbInput(rawText) {
    // 1. Hỗ trợ nhân bản mảng (*N / xN / /N) ngay sau khi Copy!
    const arrSpec = VcbController.parseArraySpec(rawText);
    if (arrSpec && !this.drag && this.lastAction && this.lastAction.mode === 'copy') {
      const { sources, sourceSnaps, firstCopies, delta } = this.lastAction;
      const count = Math.min(30, arrSpec.count);
      const model = this.app.model;
      const prevExtra = this.lastAction.extraCopies || [];

      const created = [];
      if (arrSpec.mode === 'multiply') {
        // *N: bản 1 đã có ở 1*delta -> sinh thêm k = 2..N
        for (let k = 2; k <= count; k++) {
          const stepDelta = v3.scale(delta, k);
          sources.forEach((s, i) => {
            const c = s.clone(true);
            c.restoreGeometry(sourceSnaps[i]);
            c.translate(stepDelta);
            c.name = `${s.name}_M${k}`;
            created.push(c);
          });
        }
      } else {
        // /N: chia đều N khoảng giữa gốc (0) và bản copy (1*delta) -> sinh thêm k = 1..N-1 tại k/N * delta
        for (let k = 1; k < count; k++) {
          const stepDelta = v3.scale(delta, k / count);
          sources.forEach((s, i) => {
            const c = s.clone(true);
            c.restoreGeometry(sourceSnaps[i]);
            c.translate(stepDelta);
            c.name = `${s.name}_D${k}`;
            created.push(c);
          });
        }
      }

      const label = arrSpec.mode === 'multiply'
        ? `Nhân bản mảng *${count}`
        : `Chia đều mảng /${count}`;

      this.app.commands.execute({
        label,
        execute() {
          prevExtra.forEach((c) => model.removeSolid(c.id, true));
          created.forEach((c) => model.addSolid(c, true));
          model.setSelection(firstCopies.concat(created).map((c) => c.id));
          model.emit('change', { reason: 'array_commit' });
        },
        undo() {
          created.forEach((c) => model.removeSolid(c.id, true));
          prevExtra.forEach((c) => model.addSolid(c, true));
          model.setSelection(firstCopies.map((c) => c.id));
          model.emit('change', { reason: 'array_undo' });
        },
      });

      this.lastAction.extraCopies = created;
      this.app.vcb.setLiveValue(arrSpec.mode === 'multiply' ? `*${count}` : `/${count}`);
      this.app.setStatus(`✔ ${label} xong (${created.length + firstCopies.length} bản sao). Nhấn Ctrl+Z để hoàn tác.`);
      return true;
    }

    // 2. Nhập khoảng cách mm (khi đang kéo hoặc ngay sau khi di chuyển)
    const lenMm = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(lenMm)) return false;

    if (this.drag) {
      const curLen = v3.len(this.drag.delta);
      if (curLen < 1e-4) return false;
      const exactDelta = v3.scale(this.drag.delta, lenMm / curLen);
      const d = this.drag;
      this.drag = null;
      this.axisLock = null;
      this.shiftAxisLock = null;
      this._commitMoveOrCopy(d.targets, d.beforeSnaps, d.previewCopies, exactDelta, this.copyMode);
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(lenMm))} mm`);
      return true;
    }

    if (this.lastAction && this.lastAction.mode === 'move') {
      const { sources, sourceSnaps, delta } = this.lastAction;
      const curLen = v3.len(delta);
      if (curLen < 1e-4) return false;
      const exactDelta = v3.scale(delta, lenMm / curLen);
      this._commitMoveOrCopy(sources, sourceSnaps, [], exactDelta, false);
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(lenMm))} mm`);
      return true;
    }

    return false;
  }

  _updateStatus() {
    const modeTxt = this.copyMode ? 'COPY (+)' : 'DI CHUYỂN';
    const lock = this._effectiveLock();
    const lockTxt = lock ? ` • Khóa trục ${lock.toUpperCase()}` : '';
    if (!this.drag) {
      this.app.setStatus(`[Move - M | ${modeTxt}] Click điểm gốc trên đối tượng | Nhấn Ctrl bật/tắt Copy (+).`);
    } else {
      this.app.setStatus(`[Move - M | ${modeTxt}${lockTxt}] Click điểm đích hoặc gõ số mm + Enter | →/←/↑ khóa trục | Ctrl đổi Copy | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    if (this.drag && this.hoverSnap) {
      const s1 = this.app.viewport.projectToScreen(this.drag.basePt);
      const s2 = this.app.viewport.projectToScreen(this.hoverSnap.point);
      if (s1 && s2) {
        const col = AXIS_CSS[this.hoverSnap.alignedAxis] || '#0f172a';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = this._effectiveLock() ? 2.6 : 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const dist = v3.len(this.drag.delta);
        const mx = (s1.x + s2.x) * 0.5;
        const my = (s1.y + s2.y) * 0.5;
        const lbl = `${this.copyMode ? '+ ' : ''}${fmtMm(dist)} mm`;
        ctx.font = '700 11.5px "Segoe UI", system-ui, sans-serif';
        const tw = ctx.measureText(lbl).width + 12;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(mx - tw / 2, my - 24, tw, 20, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lbl, mx - tw / 2 + 6, my - 10);
        ctx.restore();
      }
    }

    if (this.hoverSnap) {
      this.app.inference.drawSnapMarker(ctx, this.hoverSnap);
      if (this.copyMode && this.hoverSnap.screen) {
        ctx.save();
        ctx.fillStyle = '#16a34a';
        ctx.font = '800 14px "Segoe UI", sans-serif';
        ctx.fillText('+', this.hoverSnap.screen.x + 8, this.hoverSnap.screen.y + 15);
        ctx.restore();
      }
    }
  }
}
