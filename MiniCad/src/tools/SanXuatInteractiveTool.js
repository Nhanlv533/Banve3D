// SanXuatInteractiveTool.js — Giai đoạn 2: Tương tác chuột 3D trực tiếp cho cả 5 Tool CNC
// Hỗ trợ: Hover 3D Ghost Preview -> Click áp dụng trực tiếp từng vị trí -> Tab đảo hướng / Alt đảo mặt / 1-2-4 chọn chỉ / VCB /N xN / Esc thoát

import { BaseTool } from './BaseTool.js';
import { VcbController } from '../core/VcbController.js';
import { v3 } from '../core/GeomMath.js';

export class SanXuatInteractiveTool extends BaseTool {
  constructor(app) {
    super(app, 'sx_cnc', 'SanXuat CNC 3D', '');
    this.cursor = 'crosshair';
    this.mode = null; // 'divide' | 'edge' | 'cam' | 'chancho' | 'khau' | 'groove' | 'trim' | 'khudao'
    this.hoverHit = null;
    this.hoverPreview = null;
    this.camFlip = false;
    this.khauFlip = false;
    this.grooveSwapDir = false;
    this.trimCutterIds = new Set();
    this.lastMouse = null;
  }

  setMode(mode) {
    this.mode = mode;
    this.hoverHit = null;
    this.hoverPreview = null;
    this.camFlip = false;
    this.khauFlip = !!this.app.cnc?.cfg?.khauFlipped;
    this.grooveSwapDir = false;
    this.trimCutterIds.clear();
    if (mode === 'trim') {
      // Nếu người dùng đã chọn sẵn 1 hoặc nhiều tấm trước khi bấm Khấu ván -> đặt luôn làm Dao khấu màu Vàng!
      const sel = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
      for (const s of sel) this.trimCutterIds.add(s.id);
      this._syncTrimRoleTints(null);
    } else {
      this.app.viewport.clearRoleTints();
    }
    this._updateVcbPrompt();
    this._updateStatusHint();
    if (this.lastMouse) {
      this._refreshHover(this.lastMouse.x, this.lastMouse.y);
    }
    this.app.viewport.render();
  }

  activate() {
    this.hoverHit = null;
    this.hoverPreview = null;
    this._updateVcbPrompt();
    this._updateStatusHint();
  }

  deactivate() {
    super.deactivate();
    this.hoverHit = null;
    this.hoverPreview = null;
    this.trimCutterIds.clear();
    if (this.app.viewport) this.app.viewport.clearRoleTints();
  }

  onCancel() {
    this.hoverHit = null;
    this.hoverPreview = null;
    this.trimCutterIds.clear();
    if (this.app.viewport) this.app.viewport.clearRoleTints();
    if (this.app.sxUi) this.app.sxUi.closePanel();
    this.app.tools.activate('select');
  }

  getTrimCutters() {
    const out = [];
    for (const id of Array.from(this.trimCutterIds)) {
      const s = this.app.model.solids.get(id);
      if (s && !s.isFace2D()) out.push(s);
      else this.trimCutterIds.delete(id);
    }
    return out;
  }

  resetTrimCutter() {
    this.trimCutterIds.clear();
    this._syncTrimRoleTints(this.hoverHit?.solid?.id || null);
    this._updateStatusHint();
    if (this.app.sxUi && this.app.sxUi.activeTool === 'trim') this.app.sxUi.refreshPanel();
    this.app.viewport.render();
  }

  async trimAllIntersectingWithCutters() {
    const cutters = this.getTrimCutters();
    if (cutters.length === 0) {
      this.app.setStatus('Hãy chọn ít nhất 1 tấm Dao khấu (Màu Vàng) trước.');
      return 0;
    }
    const allSolids = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D() && !this.trimCutterIds.has(s.id));
    const cnt = await this.app.cnc.trimBoardsByCutters(cutters, allSolids);
    if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
    else this._syncTrimRoleTints(null);
    if (this.app.sxUi && this.app.sxUi.activeTool === 'trim') this.app.sxUi.refreshPanel();
    this.app.viewport.render();
    return cnt;
  }

  _syncTrimRoleTints(hoverSolidId) {
    if (this.mode !== 'trim') {
      this.app.viewport.clearRoleTints();
      return;
    }
    const tints = [];
    const cutters = this.getTrimCutters();
    if (cutters.length > 0) {
      for (const c of cutters) {
        tints.push({ id: c.id, fillHex: 0xeab308, edgeHex: 0x854d0e });
      }
      if (hoverSolidId && !this.trimCutterIds.has(hoverSolidId)) {
        tints.push({ id: hoverSolidId, fillHex: 0x52525b, edgeHex: 0x18181b });
      }
    } else if (hoverSolidId) {
      tints.push({ id: hoverSolidId, fillHex: 0xfacc15, edgeHex: 0xa16207 });
    }
    this.app.viewport.setRoleTints(tints);
  }

  _updateVcbPrompt() {
    if (!this.app.vcb) return;
    if (this.mode === 'divide') {
      this.app.vcb.setLabel('Chia ván (/N)');
      this.app.vcb.setLiveValue(`/${this.app.cnc.cfg.divideCount}`);
    } else if (this.mode === 'edge') {
      const thk = this.app.cnc.cfg.edgeThkMm;
      this.app.vcb.setLabel('Dán cạnh');
      this.app.vcb.setLiveValue(thk < 0 ? 'Chặn Đỏ' : `${thk} mm`);
    } else if (this.mode === 'cam') {
      this.app.vcb.setLabel('Cam-Chốt');
      this.app.vcb.setLiveValue(`D${this.app.cnc.cfg.camDiaMm}/D${this.app.cnc.cfg.chotDiaMm}`);
    } else if (this.mode === 'chancho') {
      this.app.vcb.setLabel('Chân Chó');
      this.app.vcb.setLiveValue(`Ø${this.app.cnc.cfg.ccDogboneDiaMm}`);
    } else if (this.mode === 'khau') {
      this.app.vcb.setLabel('Khấu ÂD');
      this.app.vcb.setLiveValue(`Ø${this.app.cnc.cfg.khauToolDiaMm}`);
    } else if (this.mode === 'groove') {
      this.app.vcb.setLabel('Bào rãnh');
      this.app.vcb.setLiveValue(`Rộng ${this.app.cnc.cfg.grooveWidthMm} mm`);
    } else if (this.mode === 'trim') {
      this.app.vcb.setLabel('Khấu ván (Hở)');
      this.app.vcb.setLiveValue(`${this.app.cnc.cfg.trimGapMm || 0} mm`);
    } else if (this.mode === 'khudao') {
      this.app.vcb.setLabel('Khử dao (Ø)');
      this.app.vcb.setLiveValue(`Ø${this.app.cnc.cfg.khuDaoDiaMm || 5} mm`);
    } else if (this.mode === 'hinge') {
      const cfg = this.app.cnc.cfg;
      this.app.vcb.setLabel('Bản lề (SL)');
      this.app.vcb.setLiveValue(
        cfg.hingeCountMode === 'fixed'
          ? `${cfg.hingeFixedCount} cái • Ø${cfg.hingeCupDiaMm}`
          : `Auto • Ø${cfg.hingeCupDiaMm}`
      );
    } else if (this.mode === 'bend') {
      const cfg = this.app.cnc.cfg;
      this.app.vcb.setLabel('Bo góc (R)');
      this.app.vcb.setLiveValue(`R${cfg.bendRadiusMm || 150} mm`);
    }
  }

  _updateStatusHint() {
    const hints = {
      divide: '[Tool 1 — Chia ván 3D] Rê chuột lên mặt trong ván để xem trước -> Click tạo | Gõ /N hoặc xN đổi số đợt | Esc thoát.',
      edge: '[Tool 2 — Dán cạnh 3D] Rê chuột lên cạnh mỏng -> Click dán/gỡ | Phím 1 (1.0mm), 2 (0.5mm), 4 (Chặn Đỏ) | Alt+A dán vùng chọn | Esc thoát.',
      cam: '[Tool 3 — Cam & Chốt 3D] Rê chuột vào khớp vuông góc -> Nhấn [Alt] đảo mặt Cam -> Click đặt trực tiếp | Esc thoát.',
      chancho: '[Tool 4 — Mộng Chân Chó Ø5] Rê chuột vào khớp vuông góc -> Click tạo mộng dương 3D + ABF_CHAN_CHO + Auto Chặn Đỏ | Esc thoát.',
      khau: '[Tool 5 — Khấu Âm Dương Ø5] Rê chuột vào giao điểm 2 tấm cắt xuyên -> Nhấn [Tab] đảo hướng -> Click cắt 3D chuẩn ZSU | Esc thoát.',
      groove: '[Tool 6 — Bào Rãnh ZSU] Rê chuột lên mặt ván gần mép chuẩn -> Nhấn [Tab] xoay hướng rãnh -> Click bào rãnh 3D | Gõ số = Cách mép (mm) | Esc thoát.',
      trim: this.trimCutterIds.size > 0
        ? `[Khấu ván — Đã chọn ${this.trimCutterIds.size} Dao VÀNG] Click tấm BỊ KHẤU (Xám) để cắt + Auto Chặn Đỏ | Ctrl+Click chọn thêm Dao | [Tab] đổi Dao | Esc thoát.`
        : '[Khấu ván — Bước 1/2] Click chọn 1 (hoặc giữ Ctrl chọn nhiều) tấm DAO KHẤU màu VÀNG | Gõ số = Độ hở (mm) | Esc thoát.',
      khudao: `[Khử dao — Tag ABF_KhuDao] Di chuột vào góc vuông lõm để hiện 2 vòng tròn mũi khoan Ø${this.app.cnc?.cfg?.khuDaoDiaMm || 5} -> Click đóng Tag lên mặt Tem + Auto Chặn Đỏ | Gõ số = Đường kính dao.`,
      hinge: `[Tool 9 — Gắn Bản Lề (${this.app.cnc?.cfg?.hingeLayer || 'ABF_BLE'})] Rê chuột gần mép cánh (trái/phải/trên/dưới) -> Click đóng chén Ø${this.app.cnc?.cfg?.hingeCupDiaMm || 35} | [Tab] đảo mặt | Gõ số (2..8) = SL cố định | Esc thoát.`,
      bend: `[Tool 10 — Bo góc & Trải mặt uốn cong] Bước 1: Click góc đứng của khối để bo R${this.app.cnc?.cfg?.bendRadiusMm || 150} | Bước 2: Bấm "Bóc kết cấu & Trải mặt" | Gõ số = Bán kính R (mm).`,
    };
    if (this.mode && hints[this.mode]) {
      this.app.setStatus(hints[this.mode]);
    }
  }

  _refreshHover(mx, my) {
    this.lastMouse = { x: mx, y: my };
    this.hoverHit = null;
    this.hoverPreview = null;
    if (!this.mode || !this.app.cnc) return;

    const cnc = this.app.cnc;
    // Khử dao: bắt từ tính trực tiếp vào góc vuông lõm ngay cả khi con trỏ trượt nhẹ ra khe không khí cạnh góc!
    if (this.mode === 'khudao') {
      this.hoverPreview = cnc.findKhuDaoPreviewAtScreen(mx, my);
      return;
    }

    const hit = this.app.viewport.raycastSolids(mx, my);
    if (!hit) {
      if (this.mode === 'trim') this._syncTrimRoleTints(null);
      return;
    }
    const solid = this.app.model.solids.get(hit.solidId);
    if (!solid || (solid.isFace2D && solid.isFace2D())) {
      if (this.mode === 'trim') this._syncTrimRoleTints(null);
      return;
    }
    this.hoverHit = { ...hit, solid };
    if (this.mode === 'divide') {
      this.hoverPreview = cnc.findDividePreviewForSolid(solid, hit.normal);
    } else if (this.mode === 'edge') {
      const b = cnc.analyzeSolid(solid);
      if (b) {
        const nAbs = [Math.abs(hit.normal[0]), Math.abs(hit.normal[1]), Math.abs(hit.normal[2])];
        const axis = nAbs[0] >= nAbs[1] && nAbs[0] >= nAbs[2] ? 0 : (nAbs[1] >= nAbs[2] ? 1 : 2);
        if (axis !== b.thkAxisIdx) {
          const sign = hit.normal[axis] >= 0 ? 1 : -1;
          const normal = [0, 0, 0];
          normal[axis] = sign;
          const lenAxis = [0, 1, 2].find((k) => k !== axis && k !== b.thkAxisIdx);
          const existing = Array.isArray(solid.attributes?.cncEdgeBands) ? solid.attributes.cncEdgeBands : [];
          const locked = existing.some((e) => e.lockedByChanCho && v3.dot(e.normal, normal) > 0.92);
          this.hoverPreview = {
            board: b,
            axis,
            sign,
            normal,
            lenAxis,
            lenMm: b.size[lenAxis],
            locked,
          };
        }
      }
    } else if (this.mode === 'cam') {
      const j = cnc.findJointNearPoint(solid, hit.point, false);
      if (j) this.hoverPreview = cnc.previewCamChotForJoint(j, this.camFlip);
    } else if (this.mode === 'chancho') {
      const j = cnc.findJointNearPoint(solid, hit.point, true);
      if (j) this.hoverPreview = cnc.previewChanChoForJoint(j);
    } else if (this.mode === 'khau') {
      const pair = cnc.findCrossPairNearPoint(solid, hit.point);
      if (pair) this.hoverPreview = { pair, flipped: this.khauFlip };
    } else if (this.mode === 'groove') {
      this.hoverPreview = cnc.computeGroovePreview(solid, hit.point, hit.normal, this.grooveSwapDir);
    } else if (this.mode === 'trim') {
      const cutters = this.getTrimCutters();
      this._syncTrimRoleTints(solid.id);
      if (cutters.length > 0 && !this.trimCutterIds.has(solid.id)) {
        const overlaps = cutters
          .map((c) => cnc.previewTrimOverlap(c, solid))
          .filter(Boolean);
        this.hoverPreview = { stage: 'target', cutters, target: solid, overlaps };
      } else {
        this.hoverPreview = { stage: 'cutter', solid };
      }
    } else if (this.mode === 'hinge') {
      this.hoverPreview = cnc.findHingePreviewForSolid(solid, hit.point, Boolean(this.hingeFlip));
    } else if (this.mode === 'bend') {
      this.hoverPreview = cnc.findBendCornerPreview(solid, hit.point);
    }
  }

  onMouseMove(ev) {
    this._refreshHover(ev.x, ev.y);
    this.app.viewport.render();
  }

  async commitCurrentPreview() {
    if (!this.mode || !this.hoverPreview) return false;
    const cnc = this.app.cnc;
    let committed = false;

    if (this.mode === 'divide') {
      cnc.commitDividePreview(this.hoverPreview);
      this.hoverPreview = null;
      committed = true;
    } else if (this.mode === 'edge' && this.hoverHit?.solid) {
      cnc.applySingleEdgeBand(this.hoverHit.solid, this.hoverPreview.normal, null, this.hoverHit.point);
      committed = true;
    } else if (this.mode === 'cam' && this.hoverPreview.joint) {
      cnc.applyCamChotSingleJoint(this.hoverPreview.joint, this.camFlip);
      committed = true;
    } else if (this.mode === 'chancho' && this.hoverPreview.joint) {
      await cnc.applyChanChoSingleJoint(this.hoverPreview.joint);
      committed = true;
    } else if (this.mode === 'khau' && this.hoverPreview.pair) {
      await cnc.applyKhauSinglePair(this.hoverPreview.pair, this.khauFlip);
      committed = true;
    } else if (this.mode === 'groove' && this.hoverPreview.items) {
      await cnc.commitGroovePreview(this.hoverPreview);
      committed = true;
    } else if (this.mode === 'khudao') {
      cnc.applyKhuDaoPreview(this.hoverPreview);
      committed = true;
    } else if (this.mode === 'hinge') {
      cnc.applyHingePreview(this.hoverPreview);
      committed = true;
    } else if (this.mode === 'bend') {
      cnc.roundSolidCorner(this.hoverPreview.solid, this.hoverPreview.cornerKey);
      committed = true;
    }

    if (committed) {
      if (this.lastMouse && this.mode !== 'divide') {
        this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      }
      if (this.app.sxUi?.syncMobileConfirmBar) this.app.sxUi.syncMobileConfirmBar(this);
      this.app.viewport.render();
    }
    return committed;
  }

  flipCurrentPreview() {
    if (this.mode === 'cam') {
      this.camFlip = !this.camFlip;
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this.app.setStatus(`[Cam & Chốt] Đã đảo mặt đặt Cam.`);
    } else {
      this.onKeyDown({ key: 'Tab', code: 'Tab', repeat: false, preventDefault: () => {} });
    }
    if (this.app.sxUi?.syncMobileConfirmBar) this.app.sxUi.syncMobileConfirmBar(this);
    this.app.viewport.render();
  }

  clearMobilePreview() {
    this.hoverPreview = null;
    this.hoverHit = null;
    if (this.app.sxUi?.syncMobileConfirmBar) this.app.sxUi.syncMobileConfirmBar(this);
    this.app.viewport.render();
  }

  async onMouseDown(ev) {
    if (ev.button === 2 && this.mode === 'trim' && this.trimCutterId) {
      this.resetTrimCutter();
      return;
    }
    if (ev.button !== 0 || !this.mode) return;
    this._refreshHover(ev.x, ev.y);
    const cnc = this.app.cnc;

    // Trên điện thoại / cảm ứng màn hình nhỏ: Chạm 1 lần để XEM PREVIEW 3D trước (không đặt mù!) -> bấm ✓ trên thanh xác nhận mới chốt
    const isMobileTouch = Boolean(ev.raw && ev.raw.pointerType === 'touch') && window.innerWidth <= 900;
    if (isMobileTouch && this.mode !== 'trim') {
      if (this.app.sxUi?.syncMobileConfirmBar) this.app.sxUi.syncMobileConfirmBar(this);
      if (this.hoverPreview) {
        this.app.setStatus('✔ Đã khóa Preview 3D — Xoay soi kỹ rồi bấm nút ✓ bên dưới để đặt (hoặc chạm điểm khác để dời).');
      } else {
        this.app.setStatus('Chạm trực tiếp lên mặt/cạnh tấm ván để xem Preview 3D trước khi đặt.');
      }
      this.app.viewport.render();
      return;
    }

    if (this.mode === 'trim' && this.hoverHit?.solid) {
      const clicked = this.hoverHit.solid;
      const cutters = this.getTrimCutters();
      const addMulti = Boolean(ev.ctrlKey || ev.shiftKey);

      if (cutters.length === 0 || addMulti) {
        if (this.trimCutterIds.has(clicked.id)) {
          this.trimCutterIds.delete(clicked.id);
        } else {
          this.trimCutterIds.add(clicked.id);
        }
        this._syncTrimRoleTints(null);
        this._updateStatusHint();
        if (this.app.sxUi && this.app.sxUi.activeTool === 'trim') this.app.sxUi.refreshPanel();
        this.app.viewport.render();
        return;
      }
      if (this.trimCutterIds.has(clicked.id)) {
        this.trimCutterIds.delete(clicked.id);
        this._syncTrimRoleTints(null);
        this._updateStatusHint();
        if (this.app.sxUi && this.app.sxUi.activeTool === 'trim') this.app.sxUi.refreshPanel();
        this.app.viewport.render();
        return;
      }
      await cnc.trimBoardsByCutters(cutters, [clicked]);
      this._refreshHover(ev.x, ev.y);
      if (this.app.sxUi && this.app.sxUi.activeTool === 'trim') this.app.sxUi.refreshPanel();
      this.app.viewport.render();
      return;
    }

    await this.commitCurrentPreview();
  }

  onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.onCancel();
      return true;
    }
    if (this.mode === 'cam' && e.key === 'Alt') {
      e.preventDefault();
      this.camFlip = !this.camFlip;
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this.app.setStatus(`[Tool 3 — Cam & Chốt] Đã đảo mặt đặt Cam (${this.camFlip ? 'Mặt đối diện' : 'Né Camera mặc định'}) — Click để đặt.`);
      this.app.viewport.render();
      return true;
    }
    if (this.mode === 'khau' && e.key === 'Tab') {
      e.preventDefault();
      this.khauFlip = !this.khauFlip;
      this.app.cnc.cfg.khauFlipped = this.khauFlip;
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this.app.setStatus('[Tool 5 — Khấu Âm Dương] Đã đảo hướng rãnh cắt trên Preview — Click để thực hiện.');
      this.app.viewport.render();
      return true;
    }
    if (this.mode === 'groove' && e.key === 'Tab') {
      e.preventDefault();
      this.grooveSwapDir = !this.grooveSwapDir;
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this.app.setStatus('[Tool 6 — Bào Rãnh] Đã xoay hướng rãnh (Dọc ↔ Ngang) — Click để bào rãnh.');
      this.app.viewport.render();
      return true;
    }
    if (this.mode === 'trim' && e.key === 'Tab') {
      e.preventDefault();
      this.resetTrimCutter();
      return true;
    }
    if (this.mode === 'hinge' && e.key === 'Tab') {
      e.preventDefault();
      this.hingeFlip = !this.hingeFlip;
      if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
      this.app.setStatus(`[Gắn Bản Lề] Đã đảo mặt đặt bản lề (${this.hingeFlip ? 'Mặt đối diện' : 'Mặt trong mặc định'}) — Click để gắn.`);
      this.app.viewport.render();
      return true;
    }
    if (this.mode === 'edge' && !e.ctrlKey && !e.altKey) {
      if (e.key === '1') {
        this.app.cnc.cfg.edgeThkMm = 1.0;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        this.app.setStatus('[Tool 2 — Dán cạnh] Đã chọn chỉ 1.0 mm (Hồng đậm).');
        this.app.viewport.render();
        return true;
      }
      if (e.key === '2') {
        this.app.cnc.cfg.edgeThkMm = 0.5;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        this.app.setStatus('[Tool 2 — Dán cạnh] Đã chọn chỉ 0.5 mm (Hồng nhạt).');
        this.app.viewport.render();
        return true;
      }
      if (e.key === '4') {
        this.app.cnc.cfg.edgeThkMm = -1.0;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        this.app.setStatus('[Tool 2 — Dán cạnh] Đã chọn Chặn dán cạnh Đỏ (-1.0).');
        this.app.viewport.render();
        return true;
      }
    }
    return false;
  }

  onVcbInput(rawText) {
    if (this.mode === 'divide') {
      const spec = VcbController.parseArraySpec(rawText);
      const n = spec ? spec.count : Math.round(Number(rawText));
      if (Number.isFinite(n) && n >= 1 && n <= 12) {
        this.app.cnc.cfg.divideCount = n;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Tool 1 — Chia ván] Đã đổi số tấm chia = ${n}. Click lên mặt ván để tạo!`);
        return true;
      }
    }
    if (this.mode === 'groove') {
      const mm = VcbController.parseLengthMm(rawText);
      if (Number.isFinite(mm) && mm >= 0) {
        this.app.cnc.cfg.grooveOffsetEdgeMm = mm;
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Tool 6 — Bào Rãnh] Đã đặt Cách mép = ${mm} mm.`);
        return true;
      }
    }
    if (this.mode === 'trim') {
      const mm = VcbController.parseLengthMm(rawText);
      if (Number.isFinite(mm) && mm >= 0 && mm <= 50) {
        this.app.cnc.cfg.trimGapMm = mm;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Khấu ván] Đã đặt Độ hở khấu = ${mm} mm.`);
        return true;
      }
    }
    if (this.mode === 'khudao') {
      const mm = VcbController.parseLengthMm(rawText);
      if (Number.isFinite(mm) && mm >= 1.5 && mm <= 35) {
        this.app.cnc.cfg.khuDaoDiaMm = mm;
        this._updateVcbPrompt();
        this._updateStatusHint();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Khử dao] Đã đổi Đường kính dao = Ø${mm} mm.`);
        return true;
      }
    }
    if (this.mode === 'hinge') {
      const n = parseInt(String(rawText || '').trim(), 10);
      if (Number.isFinite(n) && n >= 1 && n <= 10) {
        this.app.cnc.cfg.hingeCountMode = 'fixed';
        this.app.cnc.cfg.hingeFixedCount = n;
        this._updateVcbPrompt();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Gắn Bản Lề] Đã chuyển sang chia đều ${n} bản lề cố định.`);
        return true;
      }
    }
    if (this.mode === 'bend') {
      const mm = VcbController.parseLengthMm(rawText);
      if (Number.isFinite(mm) && mm >= 20 && mm <= 2000) {
        this.app.cnc.cfg.bendRadiusMm = mm;
        this._updateVcbPrompt();
        this._updateStatusHint();
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
        if (this.lastMouse) this._refreshHover(this.lastMouse.x, this.lastMouse.y);
        this.app.viewport.render();
        this.app.setStatus(`[Bo góc] Đã đặt Bán kính bo R = ${mm} mm.`);
        return true;
      }
    }
    return false;
  }

  // --- Vẽ 3D Ghost Preview & Nhãn HUD sắc nét trên Canvas Overlay ---
  _drawBox3D(ctx, min, max, strokeColor, fillColor) {
    const vp = this.app.viewport;
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ].map((p) => vp.projectToScreen(p));
    if (corners.some((c) => !c)) return;

    const faces = [
      [0, 1, 2, 3], [4, 5, 6, 7],
      [0, 1, 5, 4], [2, 3, 7, 6],
      [1, 2, 6, 5], [0, 3, 7, 4],
    ];
    ctx.save();
    ctx.fillStyle = fillColor;
    for (const f of faces) {
      ctx.beginPath();
      ctx.moveTo(corners[f[0]].x, corners[f[0]].y);
      for (let i = 1; i < f.length; i++) ctx.lineTo(corners[f[i]].x, corners[f[i]].y);
      ctx.closePath();
      ctx.fill();
    }
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (const [a, b] of edges) {
      ctx.moveTo(corners[a].x, corners[a].y);
      ctx.lineTo(corners[b].x, corners[b].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawPill(ctx, x, y, text, bg = 'rgba(30, 34, 42, 0.92)', fg = '#f5c443') {
    ctx.save();
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    const tw = ctx.measureText(text).width;
    const px = Math.round(x - tw / 2 - 8);
    const py = Math.round(y - 26);
    const pw = Math.round(tw + 16);
    const ph = 22;
    ctx.fillStyle = bg;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
    ctx.restore();
  }

  _drawCircle3D(ctx, center, normal, radiusMm, color, lineWidth = 2.4) {
    const vp = this.app.viewport;
    const n = v3.norm(normal);
    const ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = v3.norm(v3.cross(n, ref));
    const v = v3.norm(v3.cross(n, u));
    const segs = 20;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const a = (Math.PI * 2 * i) / segs;
      const p = v3.add(
        v3.add(center, v3.scale(u, Math.cos(a) * radiusMm)),
        v3.scale(v, Math.sin(a) * radiusMm)
      );
      const sp = vp.projectToScreen(p);
      if (!sp) return;
      pts.push(sp);
    }
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  }

  drawOverlay(ctx) {
    if (!this.hoverPreview) return;
    const vp = this.app.viewport;

    // 1. Preview Tool 1 — Chia ván
    if (this.mode === 'divide') {
      const p = this.hoverPreview;
      for (const bx of p.boxes) {
        this._drawBox3D(ctx, bx.min, bx.max, '#f5c443', 'rgba(245, 196, 67, 0.22)');
      }
      const midBx = p.boxes[Math.floor(p.boxes.length / 2)];
      const midPt = [
        (midBx.min[0] + midBx.max[0]) * 0.5,
        (midBx.min[1] + midBx.max[1]) * 0.5,
        (midBx.min[2] + midBx.max[2]) * 0.5,
      ];
      const sp = vp.projectToScreen(midPt);
      if (sp) {
        this._drawPill(ctx, sp.x, sp.y, `Chia ${p.N} tấm • Lọt lòng [ ${p.step.toFixed(1)} mm ]`);
      }
      return;
    }

    // 2. Preview Tool 2 — Dán cạnh
    if (this.mode === 'edge') {
      const p = this.hoverPreview;
      const b = p.board;
      const min = [...b.min];
      const max = [...b.max];
      if (p.sign > 0) min[p.axis] = b.max[p.axis] - 1.5;
      else max[p.axis] = b.min[p.axis] + 1.5;
      const isBlock = this.app.cnc.cfg.edgeThkMm < 0 || p.locked;
      const col = p.locked ? '#ef4444' : (isBlock ? '#ef4444' : '#f472b6');
      this._drawBox3D(ctx, min, max, col, p.locked ? 'rgba(239,68,68,0.35)' : (isBlock ? 'rgba(239,68,68,0.28)' : 'rgba(244,114,182,0.35)'));
      const sp = vp.projectToScreen(this.hoverHit.point);
      if (sp) {
        const txt = p.locked
          ? '🔒 Khóa Chân Chó (Cấm dán)'
          : `Cạnh ${Math.round(p.lenMm)} mm • ${isBlock ? 'Chặn Đỏ' : `${this.app.cnc.cfg.edgeThkMm} mm`}`;
        this._drawPill(ctx, sp.x, sp.y, txt, 'rgba(30,34,42,0.92)', col);
      }
      return;
    }

    // 3. Preview Tool 3 — Cam & Chốt
    if (this.mode === 'cam') {
      const p = this.hoverPreview;
      for (const c of p.cams) {
        this._drawCircle3D(ctx, c.center, c.normal, c.diaMm * 0.5, '#f5c443', 2.8);
      }
      for (const d of p.chots) {
        this._drawCircle3D(ctx, d.center, d.normal, d.diaMm * 0.5, '#22c55e', 2.6);
      }
      const sp = vp.projectToScreen(p.joint.mid);
      if (sp) {
        this._drawPill(ctx, sp.x, sp.y, `${p.cams.length} Cam D${this.app.cnc.cfg.camDiaMm} + Chốt D${this.app.cnc.cfg.chotDiaMm} • [Alt] Đảo mặt`);
      }
      return;
    }

    // 4. Preview Tool 4 — Mộng Chân Chó
    if (this.mode === 'chancho') {
      const p = this.hoverPreview;
      for (const t of p.tenons) {
        const halfL = t.lenMm * 0.5;
        const halfT = t.thkMm * 0.5;
        const corners = [
          v3.add(v3.add(t.center, v3.scale(t.uAxis, -halfL)), v3.scale(t.vAxis, -halfT)),
          v3.add(v3.add(t.center, v3.scale(t.uAxis, halfL)), v3.scale(t.vAxis, -halfT)),
          v3.add(v3.add(t.center, v3.scale(t.uAxis, halfL)), v3.scale(t.vAxis, halfT)),
          v3.add(v3.add(t.center, v3.scale(t.uAxis, -halfL)), v3.scale(t.vAxis, halfT)),
        ].map((pt) => vp.projectToScreen(pt));
        if (corners.every(Boolean)) {
          ctx.save();
          ctx.fillStyle = 'rgba(34, 197, 94, 0.35)';
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(corners[0].x, corners[0].y);
          for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      const sp = vp.projectToScreen(p.joint.mid);
      if (sp) {
        this._drawPill(ctx, sp.x, sp.y, `${p.tenons.length} Mộng Chân Chó Ø${this.app.cnc.cfg.ccDogboneDiaMm} • Click tạo`, 'rgba(30,34,42,0.92)', '#22c55e');
      }
      return;
    }

    // 5. Preview Tool 5 — Khấu Âm Dương
    if (this.mode === 'khau') {
      const { pair, flipped } = this.hoverPreview;
      const { b1, b2, lAxis, ovs, mid } = pair;
      const lMid = (ovs[lAxis][0] + ovs[lAxis][1]) * 0.5;

      const buildHalfBox = (board, sideAxis, sideOv, cutFromMin) => {
        const min = [...board.min];
        const max = [...board.max];
        min[sideAxis] = sideOv[0];
        max[sideAxis] = sideOv[1];
        if (cutFromMin) max[lAxis] = lMid;
        else min[lAxis] = lMid;
        return { min, max };
      };

      const bx1 = buildHalfBox(b1, b2.thkAxisIdx, ovs[b2.thkAxisIdx], !flipped);
      const bx2 = buildHalfBox(b2, b1.thkAxisIdx, ovs[b1.thkAxisIdx], flipped);
      this._drawBox3D(ctx, bx1.min, bx1.max, '#38bdf8', 'rgba(56, 189, 248, 0.30)');
      this._drawBox3D(ctx, bx2.min, bx2.max, '#f472b6', 'rgba(244, 114, 182, 0.30)');
      const sp = vp.projectToScreen(mid);
      if (sp) {
        this._drawPill(ctx, sp.x, sp.y, `Khấu Âm Dương Ø${this.app.cnc.cfg.khauToolDiaMm} • [Tab] Đảo hướng • Click cắt`);
      }
      return;
    }

    // 6. Preview Tool 6 — Bào Rãnh ZSU (Rãnh màu xanh tím + nhãn trắng bo tròn chiều dài y hệt ZSU!)
    if (this.mode === 'groove' && this.hoverPreview.items) {
      for (const g of this.hoverPreview.items) {
        const halfL = g.lenMm * 0.5;
        const halfW = g.widthMm * 0.5;
        const lift = v3.scale(g.normal, 0.5);
        const corners = [
          v3.add(v3.add(v3.add(g.center, lift), v3.scale(g.uAxis, -halfL)), v3.scale(g.vAxis, -halfW)),
          v3.add(v3.add(v3.add(g.center, lift), v3.scale(g.uAxis, halfL)), v3.scale(g.vAxis, -halfW)),
          v3.add(v3.add(v3.add(g.center, lift), v3.scale(g.uAxis, halfL)), v3.scale(g.vAxis, halfW)),
          v3.add(v3.add(v3.add(g.center, lift), v3.scale(g.uAxis, -halfL)), v3.scale(g.vAxis, halfW)),
        ].map((pt) => vp.projectToScreen(pt));
        if (corners.every(Boolean)) {
          ctx.save();
          ctx.fillStyle = g.ledSim ? 'rgba(250, 204, 21, 0.42)' : 'rgba(99, 102, 241, 0.32)';
          ctx.strokeStyle = g.ledSim ? '#eab308' : '#312e81';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(corners[0].x, corners[0].y);
          for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        if (g.showDim) {
          const sp = vp.projectToScreen(g.center);
          if (sp) {
            this._drawPill(ctx, sp.x, sp.y + 12, `${Math.round(g.lenMm)}`, '#ffffff', '#1e293b');
          }
        }
      }
      return;
    }

    // 7. Preview Tool 7 — Khấu Ván (Dao khấu Vàng + Tấm bị khấu Xám đậm + hộp giao sắp cắt)
    if (this.mode === 'trim' && this.hoverPreview) {
      const p = this.hoverPreview;
      if (p.stage === 'cutter' && p.solid) {
        const pt = this.hoverHit?.point || [(p.solid.bounds.min[0] + p.solid.bounds.max[0]) * 0.5, (p.solid.bounds.min[1] + p.solid.bounds.max[1]) * 0.5, (p.solid.bounds.min[2] + p.solid.bounds.max[2]) * 0.5];
        const sp = vp.projectToScreen(pt);
        if (sp) {
          const isSelectedCutter = this.trimCutterIds.has(p.solid.name) || this.trimCutterIds.has(p.solid.id);
          const lbl = isSelectedCutter
            ? `DAO KHẤU: ${p.solid.name} • Click để bỏ chọn (Ctrl+Click thêm Dao)`
            : `DAO KHẤU (Vàng): ${p.solid.name} • Click chọn`;
          this._drawPill(ctx, sp.x, sp.y, lbl, 'rgba(133, 77, 14, 0.94)', '#fef08a');
        }
      } else if (p.stage === 'target' && p.target) {
        const overlaps = p.overlaps || [];
        if (overlaps.length > 0) {
          for (const ov of overlaps) {
            this._drawBox3D(ctx, ov.min, ov.max, '#facc15', 'rgba(234, 179, 8, 0.34)');
          }
          const sp = vp.projectToScreen(overlaps[0].mid);
          if (sp) {
            const sz = overlaps[0].size;
            const labelTxt = overlaps.length > 1
              ? `KHẤU "${p.target.name}" (${overlaps.length} vết cắt + Chặn Đỏ) • Click cắt`
              : `KHẤU "${p.target.name}" (${Math.round(sz[0])}×${Math.round(sz[1])}×${Math.round(sz[2])} + Chặn Đỏ) • Click cắt`;
            this._drawPill(ctx, sp.x, sp.y, labelTxt, 'rgba(39, 39, 42, 0.95)', '#fde047');
          }
        } else {
          const pt = this.hoverHit?.point;
          const sp = pt ? vp.projectToScreen(pt) : null;
          if (sp) {
            this._drawPill(ctx, sp.x, sp.y, `"${p.target.name}" không giao với Dao khấu`, 'rgba(127, 29, 29, 0.92)', '#fecaca');
          }
        }
      }
      return;
    }

    // 8. Preview Tool 8 — Khử Dao (2 vòng tròn hai đầu cạnh góc vuông lõm mô phỏng mũi khoan y hệt ảnh mẫu!)
    if (this.mode === 'khudao' && this.hoverPreview && this.hoverPreview.targets) {
      const isRemove = this.hoverPreview.allExisting;
      const strokeCol = isRemove ? '#ef4444' : '#0284c7';
      const glowCol = isRemove ? 'rgba(239, 68, 68, 0.35)' : 'rgba(56, 189, 248, 0.42)';

      for (const t of this.hoverPreview.targets) {
        const r = (Number(t.diaMm) || 5) * 0.5;
        const s0 = vp.projectToScreen(t.pt0);
        const s1 = vp.projectToScreen(t.pt1);
        if (s0 && s1) {
          ctx.save();
          // Vệt sáng xanh ngọc dọc cạnh góc vuông nối giữa 2 vòng tròn mũi khoan (y hệt ảnh trái!)
          ctx.strokeStyle = glowCol;
          ctx.lineWidth = 6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();

          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.9;
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();
          ctx.restore();
        }
        // Vẽ đúng 2 đường tròn tại 2 đầu cạnh góc vuông (mô phỏng mũi khoan xuyên tấm)
        this._drawCircle3D(ctx, t.pt0, t.axisDir, r, strokeCol, 2.1);
        this._drawCircle3D(ctx, t.pt1, t.axisDir, r, strokeCol, 2.1);
      }

      const prim = this.hoverPreview.primary;
      const sp = vp.projectToScreen(prim.drillCenter || prim.mid);
      if (sp) {
        const cnt = this.hoverPreview.targets.length;
        const hasLbl = Boolean(prim.solid.label && prim.solid.label.enabled);
        const txt = isRemove
          ? `Đã có ${prim.layer} • Click để gỡ`
          : `Khử dao Ø${prim.diaMm} [${prim.layer}]${hasLbl ? ' (Mặt Tem)' : ''}${cnt > 1 ? ` • ${cnt} tấm` : ''} • Click đóng`;
        this._drawPill(ctx, sp.x, sp.y - 6, txt, 'rgba(15, 23, 42, 0.93)', isRemove ? '#fca5a5' : '#7dd3fc');
      }
      return;
    }

    // 9. Preview Tool 9 — Gắn Bản Lề (Chén Ø35 + 2 lỗ mồi bước 48mm + vệt mép cánh)
    if (this.mode === 'hinge' && this.hoverPreview && Array.isArray(this.hoverPreview.holes)) {
      const pv = this.hoverPreview;
      const s0 = vp.projectToScreen(pv.edgeStart);
      const s1 = vp.projectToScreen(pv.edgeEnd);
      if (s0 && s1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.45)';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.stroke();

        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.stroke();
        ctx.restore();
      }

      for (const h of pv.holes) {
        const isCup = h.type === 'hinge_cup';
        const r = (Number(h.diaMm) || 35) * 0.5;
        this._drawCircle3D(ctx, h.center, h.normal, r, isCup ? '#a855f7' : '#facc15', isCup ? 2.4 : 1.8);
      }

      if (pv.doorSwing && pv.doorSwing.apex && pv.doorSwing.corner1 && pv.doorSwing.corner2) {
        const sa = vp.projectToScreen(pv.doorSwing.apex);
        const sc1 = vp.projectToScreen(pv.doorSwing.corner1);
        const sc2 = vp.projectToScreen(pv.doorSwing.corner2);
        if (sa && sc1 && sc2) {
          ctx.save();
          ctx.strokeStyle = '#16a34a';
          ctx.lineWidth = 2.1;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.moveTo(sa.x, sa.y);
          ctx.lineTo(sc1.x, sc1.y);
          ctx.moveTo(sa.x, sa.y);
          ctx.lineTo(sc2.x, sc2.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      const midEdge = [
        (pv.edgeStart[0] + pv.edgeEnd[0]) * 0.5,
        (pv.edgeStart[1] + pv.edgeEnd[1]) * 0.5,
        (pv.edgeStart[2] + pv.edgeEnd[2]) * 0.5,
      ];
      const sp = vp.projectToScreen(midEdge);
      if (sp) {
        const modeTxt = this.app.cnc.cfg.hingeCountMode === 'fixed' ? 'Cố định' : 'Auto';
        const txt = `${pv.count} bản lề (${modeTxt}) • Ø${this.app.cnc.cfg.hingeCupDiaMm} [${pv.layer}] • Click gắn`;
        this._drawPill(ctx, sp.x, sp.y - 8, txt, 'rgba(30, 27, 75, 0.94)', '#e9d5ff');
      }
      return;
    }

    // 10. Preview Tool 10 — Bo góc & Trải mặt uốn cong (mô phỏng cung cong 3D + 2 vạch đứng + phủ bóng xanh mờ)
    if (this.mode === 'bend' && this.hoverPreview && this.hoverPreview.edgeStart) {
      const pv = this.hoverPreview;
      const top2D = Array.isArray(pv.topArc3D) ? pv.topArc3D.map((p) => vp.projectToScreen(p)).filter(Boolean) : [];
      const bot2D = Array.isArray(pv.botArc3D) ? pv.botArc3D.map((p) => vp.projectToScreen(p)).filter(Boolean) : [];
      const s0 = vp.projectToScreen(pv.edgeStart);
      const s1 = vp.projectToScreen(pv.edgeEnd);
      const mainCol = pv.alreadyRounded ? '#ef4444' : '#2563eb';
      const fillCol = pv.alreadyRounded ? 'rgba(239, 68, 68, 0.18)' : 'rgba(37, 99, 235, 0.20)';

      ctx.save();
      if (top2D.length >= 2 && bot2D.length >= 2) {
        // Phủ bóng xanh dương mờ lên dải mặt cong sắp bo
        ctx.beginPath();
        ctx.moveTo(top2D[0].x, top2D[0].y);
        for (let i = 1; i < top2D.length; i++) ctx.lineTo(top2D[i].x, top2D[i].y);
        for (let i = bot2D.length - 1; i >= 0; i--) ctx.lineTo(bot2D[i].x, bot2D[i].y);
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();

        // Nét cong trên & dưới sắc nét
        ctx.strokeStyle = mainCol;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(top2D[0].x, top2D[0].y);
        for (let i = 1; i < top2D.length; i++) ctx.lineTo(top2D[i].x, top2D[i].y);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bot2D[0].x, bot2D[0].y);
        for (let i = 1; i < bot2D.length; i++) ctx.lineTo(bot2D[i].x, bot2D[i].y);
        ctx.stroke();

        // 2 vạch đứng ranh giới đầu & cuối cung cong
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(top2D[0].x, top2D[0].y);
        ctx.lineTo(bot2D[0].x, bot2D[0].y);
        ctx.moveTo(top2D[top2D.length - 1].x, top2D[top2D.length - 1].y);
        ctx.lineTo(bot2D[bot2D.length - 1].x, bot2D[bot2D.length - 1].y);
        ctx.stroke();
      }

      // Gợi ý nét đứt mờ ở cạnh góc vuông gốc (nếu chưa bo)
      if (s0 && s1 && !pv.alreadyRounded) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      const midTop = top2D.length > 0 ? top2D[Math.floor(top2D.length / 2)] : s1;
      const midBot = bot2D.length > 0 ? bot2D[Math.floor(bot2D.length / 2)] : s0;
      if (midTop && midBot) {
        const midX = (midTop.x + midBot.x) * 0.5;
        const midY = (midTop.y + midBot.y) * 0.5;
        const txt = pv.alreadyRounded
          ? `Góc ${pv.cornerLabel} đã bo • Click để bỏ bo`
          : `Bo góc ${pv.cornerLabel} (R${Math.round(pv.radiusMm)}mm) • Click để bo`;
        this._drawPill(ctx, midX, midY - 6, txt, 'rgba(15, 23, 42, 0.92)', pv.alreadyRounded ? '#fca5a5' : '#93c5fd');
      }
    }
  }
}
