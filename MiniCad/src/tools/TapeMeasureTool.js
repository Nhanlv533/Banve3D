// Công cụ Thước đo & Đường gióng (TapeMeasureTool — Phím T) chuẩn SketchUp Pro:
// - Click vào CẠNH hoặc TRUNG ĐIỂM CẠNH (hoặc đường gióng sẵn có) rồi kéo ra -> tạo ĐƯỜNG GIÓNG SONG SONG VÔ TẬN (nét đứt đen mảnh chuẩn SketchUp)
// - Click vào ĐỈNH (Endpoint) hoặc Mặt rồi kéo -> đo khoảng cách & tạo ĐIỂM GIÓNG (Guide Point)
// - Phím Ctrl: bật/tắt chế độ tạo đường gióng (có dấu + cạnh con trỏ)
// - Phím →/←/↑ hoặc Shift: khóa hướng đo theo trục X / Y / Z
// - Nhãn kích thước màu kem gọn kiểu SketchUp ("1289 mm") ngay cạnh con trỏ + nhập số VCB (VD: 500 Enter)

import { BaseTool } from './BaseTool.js';
import { AXIS_CSS, fmtMm } from '../core/Constants.js';
import { v3 } from '../core/GeomMath.js';
import { GuideEntity } from '../core/SceneModel.js';
import { VcbController } from '../core/VcbController.js';

export class TapeMeasureTool extends BaseTool {
  constructor(app) {
    super(app, 'tape', 'Thước đo & Gióng (Tape)', 'T');
    this.cursor = 'crosshair';
    this.createGuide = true;
    this.mode = null;      // 'parallel_guide' | 'point' | null
    this.startPt = null;
    this.startIsCnc = false;
    this.guideDir = null;  // Hướng đường gióng song song (khi click từ cạnh / trung điểm)
    this.hoverSnap = null;
    this.lastMouse = null;
    this.shiftAxisLock = null;
    this.lastPlaced = null; // Cho phép gõ VCB ngay sau khi đặt đường gióng để chỉnh lại khoảng cách!
  }

  activate() {
    this._reset();
    this.lastPlaced = null;
    this.app.vcb.setLabel('Chiều dài');
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
  }

  deactivate() {
    this._reset();
    this.lastPlaced = null;
  }

  _reset() {
    this.mode = null;
    this.startPt = null;
    this.startIsCnc = false;
    this.guideDir = null;
    this.hoverSnap = null;
    this.axisLock = null;
    this.shiftAxisLock = null;
  }

  onCancel() {
    this._reset();
    this.app.vcb.setLiveValue('0 mm');
    this._updateStatus();
    this.app.viewport.render();
  }

  _effectiveAxisLock() {
    return this.axisLock || this.shiftAxisLock || null;
  }

  // Với chế độ đường gióng song song: chiếu vuông góc vector kéo khỏi phương `guideDir` để đo đúng khoảng cách song song
  _computeTargetPoint() {
    if (!this.startPt || !this.hoverSnap) return null;
    const rawPt = this.hoverSnap.point;
    if (this.mode === 'parallel_guide' && this.guideDir) {
      const vec = v3.sub(rawPt, this.startPt);
      const parallelComp = v3.dot(vec, this.guideDir);
      const perpVec = v3.sub(vec, v3.scale(this.guideDir, parallelComp));
      return v3.add(this.startPt, perpVec);
    }
    return rawPt;
  }

  _refreshSnap(x, y) {
    this.lastMouse = { x, y };
    this.hoverSnap = this.app.inference.snap(x, y, {
      origin: this.startPt,
      axisLock: this._effectiveAxisLock(),
    });

    if (this.startPt && this.hoverSnap) {
      const targetPt = this._computeTargetPoint();
      const d = v3.dist(this.startPt, targetPt);
      this.app.vcb.setLiveValue(`${fmtMm(d, 1)} mm`);
    }
    this.app.viewport.render();
  }

  onMouseMove(ev) {
    this._refreshSnap(ev.x, ev.y);
  }

  onMouseDown(ev) {
    if (ev.button !== 0) return;
    this._refreshSnap(ev.x, ev.y);
    if (!this.hoverSnap) return;

    if (!this.startPt) {
      this.startPt = [...this.hoverSnap.point];
      this.startIsCnc = Boolean(this.hoverSnap.isCncSnap);
      // Đúng cơ chế SketchUp: click từ Cạnh / Trung điểm / Đường gióng (trừ chi tiết CNC) -> kéo Đường gióng song song vô tận!
      if (!this.startIsCnc && this.hoverSnap.edgeDir && (this.hoverSnap.type === 'edge' || this.hoverSnap.type === 'midpoint' || this.hoverSnap.type === 'guide')) {
        this.mode = 'parallel_guide';
        this.guideDir = [...this.hoverSnap.edgeDir];
      } else {
        this.mode = 'point';
        this.guideDir = null;
      }
      this.axisLock = null;
      this.shiftAxisLock = null;
      this.lastPlaced = null;
      this._updateStatus();
      this.app.viewport.render();
    } else {
      const targetPt = this._computeTargetPoint();
      const dist = v3.dist(this.startPt, targetPt);
      let showedMsg = false;
      const isCncMeasure = this.startIsCnc || Boolean(this.hoverSnap.isCncSnap);

      if (dist > 0.2) {
        if (this.createGuide && !isCncMeasure) {
          this._commitGuide(this.mode, this.startPt, targetPt, this.guideDir, dist);
          showedMsg = true;
        } else {
          this.app.setStatus(`📏 Khoảng cách đo: ${fmtMm(dist, 1)} mm${isCncMeasure ? ' (chi tiết CNC)' : ' (nhấn Ctrl để bật tạo đường gióng)'}.`);
          showedMsg = true;
        }
      }

      this._reset();
      if (!showedMsg) this._updateStatus();
      this.app.viewport.render();
    }
  }

  onKeyDown(e) {
    if (this.handleAxisLockKey(e)) {
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      this._updateStatus();
      return true;
    }

    if (e.key === 'Shift' && !e.repeat && this.startPt && this.hoverSnap && this.hoverSnap.alignedAxis) {
      this.shiftAxisLock = this.hoverSnap.alignedAxis;
      if (this.lastMouse) this._refreshSnap(this.lastMouse.x, this.lastMouse.y);
      return true;
    }

    if (e.key === 'Control' && !e.repeat) {
      this.createGuide = !this.createGuide;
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
    const lenMm = VcbController.parseLengthMm(rawText);
    if (!Number.isFinite(lenMm) || Math.abs(lenMm) < 0.1) return false;

    // Đang kéo -> chốt đúng khoảng cách mm
    if (this.startPt && this.hoverSnap) {
      const targetPt = this._computeTargetPoint();
      const vec = v3.sub(targetPt, this.startPt);
      const curLen = v3.len(vec);
      if (curLen < 1e-4) return false;

      const endPt = v3.add(this.startPt, v3.scale(vec, lenMm / curLen));
      this._commitGuide(this.mode, this.startPt, endPt, this.guideDir, Math.abs(lenMm));
      this._reset();
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(lenMm), 1)} mm`);
      this.app.viewport.render();
      return true;
    }

    // Ngay sau khi đặt xong -> gõ VCB để chỉnh lại khoảng cách đường gióng vừa tạo!
    if (this.lastPlaced && this.app.model.guides.has(this.lastPlaced.guide.id)) {
      const { guide, mode, startPt, offsetDir, guideDir } = this.lastPlaced;
      const newEnd = v3.add(startPt, v3.scale(offsetDir, lenMm));
      const oldClone = guide.clone();
      const model = this.app.model;

      this.app.commands.execute({
        label: `Chỉnh đường gióng ${fmtMm(Math.abs(lenMm))} mm`,
        execute() {
          if (mode === 'parallel_guide') {
            guide.p1 = [...newEnd];
          } else {
            guide.p2 = [...newEnd];
          }
          guide.label = `${fmtMm(Math.abs(lenMm))} mm`;
          model.emit('guides', { reason: 'update', id: guide.id });
        },
        undo() {
          guide.p1 = [...oldClone.p1];
          guide.p2 = oldClone.p2 ? [...oldClone.p2] : null;
          guide.label = oldClone.label;
          model.emit('guides', { reason: 'update', id: guide.id });
        },
      });
      this.app.vcb.setLiveValue(`${fmtMm(Math.abs(lenMm), 1)} mm`);
      this.app.setStatus(`✔ Đã chỉnh đường gióng thành ${fmtMm(Math.abs(lenMm))} mm (dùng Tẩy E hoặc Chọn + Delete để xóa).`);
      return true;
    }

    return false;
  }

  _commitGuide(mode, startPt, targetPt, guideDir, dist) {
    const model = this.app.model;
    const isParallel = mode === 'parallel_guide' && guideDir;
    const guide = isParallel
      ? new GuideEntity({
          type: 'infinite_line',
          p1: [...targetPt],
          dir: [...guideDir],
          label: `${fmtMm(dist)} mm`,
        })
      : new GuideEntity({
          type: 'point',
          p1: [...startPt],
          p2: [...targetPt],
          label: `${fmtMm(dist)} mm`,
        });

    this.app.commands.execute({
      label: isParallel
        ? `Tạo đường gióng song song ${fmtMm(dist)} mm`
        : `Tạo điểm gióng ${fmtMm(dist)} mm`,
      execute() { model.addGuide(guide); },
      undo() { model.removeGuide(guide.id); },
    });

    const offsetVec = v3.sub(targetPt, startPt);
    this.lastPlaced = {
      guide,
      mode,
      startPt: [...startPt],
      offsetDir: v3.norm(offsetVec),
      guideDir: guideDir ? [...guideDir] : null,
    };

    this.app.setStatus(
      isParallel
        ? `✔ Đã đặt đường gióng song song ${fmtMm(dist)} mm (gõ số + Enter để chỉnh, dùng Tẩy E hoặc Chọn + Delete để xóa).`
        : `✔ Đã đặt điểm gióng ${fmtMm(dist)} mm (gõ số + Enter để chỉnh, dùng Tẩy E hoặc Chọn + Delete để xóa).`
    );
  }

  _detectAxisColor(a, b) {
    const d = v3.sub(b, a);
    const len = v3.len(d);
    if (len < 1e-4) return '#1e293b';
    if (Math.abs(d[0]) / len > 0.995) return AXIS_CSS.x;
    if (Math.abs(d[1]) / len > 0.995) return AXIS_CSS.y;
    if (Math.abs(d[2]) / len > 0.995) return AXIS_CSS.z;
    return '#1e293b';
  }

  _updateStatus() {
    const modeTxt = this.createGuide ? 'TẠO GIÓNG (+)' : 'CHỈ ĐO';
    const lock = this._effectiveAxisLock();
    const lockTxt = lock ? ` • Khóa trục ${lock.toUpperCase()}` : '';
    if (!this.startPt) {
      this.app.setStatus(`[Thước đo - T | ${modeTxt}] Click từ CẠNH/TRUNG ĐIỂM để kéo đường gióng song song, hoặc click ĐỈNH để đo điểm | Ctrl bật/tắt tạo gióng.`);
    } else {
      const sub = this.mode === 'parallel_guide' ? 'Đang kéo đường gióng song song' : 'Đang đo khoảng cách';
      this.app.setStatus(`[Thước đo - T | ${sub}${lockTxt}] Click để đặt hoặc gõ khoảng cách mm + Enter | →/←/↑ khóa trục | Esc hủy.`);
    }
  }

  drawOverlay(ctx) {
    if (this.startPt && this.hoverSnap) {
      const targetPt = this._computeTargetPoint();
      const s1 = this.app.viewport.projectToScreen(this.startPt);
      const s2 = this.app.viewport.projectToScreen(targetPt);

      if (s1 && s2) {
        const lineColor = this.hoverSnap.alignedAxis
          ? AXIS_CSS[this.hoverSnap.alignedAxis]
          : this._detectAxisColor(this.startPt, targetPt);

        ctx.save();

        // 1. Nếu đang kéo từ cạnh/trung điểm: vẽ ĐƯỜNG GIÓNG SONG SONG VÔ TẬN nét đứt đen mảnh chuẩn SketchUp (Ảnh 1)
        if (this.mode === 'parallel_guide' && this.guideDir && this.createGuide) {
          const span = 25000;
          const ga = v3.sub(targetPt, v3.scale(this.guideDir, span));
          const gb = v3.add(targetPt, v3.scale(this.guideDir, span));
          const clipped = this.app.viewport._projectSegmentClipped(ga, gb);
          if (clipped) {
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(clipped[0].x, clipped[0].y);
            ctx.lineTo(clipped[1].x, clipped[1].y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // 2. Nét đo mảnh màu theo trục nối từ điểm gốc đến vị trí kéo (màu Đỏ/Lục/Lam giống Ảnh 1)
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = this._effectiveAxisLock() ? 2.0 : 1.3;
        if (this.mode === 'point' && this.createGuide) {
          ctx.setLineDash([4, 4]);
        }
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Chấm tròn xanh lơ/xanh lá nhỏ ở 2 đầu giống SketchUp Ảnh 1
        ctx.fillStyle = this.mode === 'parallel_guide' ? '#06b6d4' : '#16a34a';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(s1.x, s1.y, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 3. Nhãn khoảng cách màu kem gọn nhẹ chuẩn SketchUp ngay cạnh điểm con trỏ ("1289 mm")
        const dist = v3.dist(this.startPt, targetPt);
        const lbl = `${fmtMm(dist, 1)} mm`;
        ctx.font = '600 11.5px "Segoe UI", Tahoma, sans-serif';
        const tw = ctx.measureText(lbl).width + 10;
        const bx = s2.x + 12;
        const by = s2.y + 8;

        ctx.fillStyle = '#fffbeb'; // Màu kem vàng đặc trưng tooltip SketchUp
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by, tw, 19);
        ctx.strokeRect(bx, by, tw, 19);

        ctx.fillStyle = '#0f172a';
        ctx.fillText(lbl, bx + 5, by + 13.5);

        ctx.restore();
      }
    }

    if (this.hoverSnap) {
      // Ẩn tooltip đen khi đang kéo đo để không đè lên ô vàng kem gọn kiểu SketchUp
      this.app.inference.drawSnapMarker(ctx, this.hoverSnap, { hideTooltip: !!this.startPt });
      if (this.createGuide && this.hoverSnap.screen) {
        ctx.save();
        ctx.fillStyle = '#1e293b';
        ctx.font = '700 12px "Segoe UI", sans-serif';
        ctx.fillText('+', this.hoverSnap.screen.x - 13, this.hoverSnap.screen.y + 13);
        ctx.restore();
      }
    }
  }
}
