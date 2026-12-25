// SanXuatCncEngine.js — Trọn bộ nhân xử lý SanXuat CNC trên Web (đồng bộ 100% sang SketchUp PC & ABF Nesting)
// Bao gồm:
//  1. Studio dựng tủ nhanh (Tủ Áo / Tủ Bếp / Giường / Bàn chuẩn Solid)
//  2. Tạo / Chia ván (Chia khoang N đợt / N hồi tự động giữa 2 ván đối diện)
//  3. Dán cạnh thông minh (Quét vùng chọn -> Hồng 1.0/0.5mm & Chặn Đỏ -1.0, tự bật X-Ray)
//  4. Rải Cam & Chốt ABF (Né góc nhìn Camera, Chân chỉ bắt Đáy, bỏ qua ngăn kéo & cánh)
//  5. Mộng Chân Chó CNC (Mộng âm ABF_CHAN_CHO khử dao Ø6 + Chặn dán cạnh Đỏ)
//  6. Khấu Âm Dương CNC (Cắt Solid 3D thật bằng WASM manifold-3d + khử dao ăn đáy chuẩn ZSU)

import { SolidEntity } from './SceneModel.js';
import { v3 } from './GeomMath.js';
import { solidKernel } from '../engine/SolidKernel.js';
import {
  buildWardrobePanels,
  buildKitchenPanels,
  buildBedPanels,
  buildDeskPanels,
} from './SanXuatStudioBuilders.js';

const SKIP_NAME_PATTERNS = [
  'tem_nhan', 'abf_label', 'abf_cam', 'abf_chot', 'abf_chan_cho',
];

function isDrawerPanel(solid) {
  const txt = `${solid.name || ''} ${solid.groupName || ''} ${solid.tag || ''}`.toLowerCase();
  if (
    txt.includes('ngan_keo') || txt.includes('ngankeo') || txt.includes('hoc_keo') ||
    txt.includes('drawer') || txt.includes('hop_nk') || txt.includes('thanh_nk') ||
    txt.includes('day_nk') || txt.includes('mat_nk') || txt.includes('hau_nk')
  ) return true;
  return /(^|_)nk(_|$|\d)/.test((solid.name || '').toLowerCase());
}

function isDoorPanel(solid) {
  if (solid.kind === 'door') return true;
  const tag = String(solid.tag || '').toUpperCase();
  if (tag.includes('_CANH')) return true;
  const nm = String(solid.name || '').toLowerCase();
  return nm.includes('canh') || nm.includes('phao') || nm.includes('door');
}

function isPlinthPanel(solid) {
  const txt = `${solid.name || ''} ${solid.tag || ''} ${solid.materialKey || ''}`.toLowerCase();
  if (
    txt.includes('chan_truoc') || txt.includes('chan_sau') || txt.includes('chan_giua') ||
    txt.includes('chan_de') || txt.includes('chande') || txt.includes('chan_tu') ||
    txt.includes('plinth') || txt.includes('toe_kick')
  ) return true;
  return /(^|_)chan(_|$|\d)/.test((solid.name || '').toLowerCase());
}

function analyzeBoard(solid) {
  if (!solid || solid.isFace2D() || !solid.visible) return null;
  const nm = String(solid.name || '').toLowerCase();
  if (SKIP_NAME_PATTERNS.some((p) => nm.includes(p))) return null;

  const min = solid.bounds.min;
  const max = solid.bounds.max;
  const sx = max[0] - min[0];
  const sy = max[1] - min[1];
  const sz = max[2] - min[2];
  const dims = [
    { idx: 0, len: sx, vec: [1, 0, 0] },
    { idx: 1, len: sy, vec: [0, 1, 0] },
    { idx: 2, len: sz, vec: [0, 0, 1] },
  ].sort((a, b) => a.len - b.len);

  const thk = dims[0].len;
  if (thk < 4 || thk > 65 || dims[1].len < 20) return null;

  const center = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];

  return {
    solid,
    min,
    max,
    size: [sx, sy, sz],
    center,
    thkAxisIdx: dims[0].idx,
    thkVec: dims[0].vec,
    thkMm: thk,
    axis1Idx: dims[1].idx,
    axis1Vec: dims[1].vec,
    len1Mm: dims[1].len,
    axis2Idx: dims[2].idx,
    axis2Vec: dims[2].vec,
    len2Mm: dims[2].len,
  };
}

function getSelectedBoards(app) {
  const ids = app.model.getSelectedIds();
  if (ids.length === 0) return [];
  const boards = [];
  for (const id of ids) {
    const s = app.model.solids.get(id);
    if (!s) continue;
    const b = analyzeBoard(s);
    if (b) boards.push(b);
  }
  return boards;
}

function getAllVisibleBoards(app) {
  const boards = [];
  for (const s of app.model.getVisibleSolids()) {
    const b = analyzeBoard(s);
    if (b) boards.push(b);
  }
  return boards;
}

function rangeOverlap(a0, a1, b0, b1) {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi > lo ? [lo, hi, hi - lo] : null;
}

export class SanXuatCncEngine {
  constructor(app) {
    this.app = app;
    this.cfg = {
      // Tool 1: Tạo / Chia ván
      panelThkMm: 17.5,
      divideCount: 2,
      divideAxis: 'auto', // 'auto' | 'z' (đợt ngang) | 'x' (hồi đứng)
      divideRecessFrontMm: 0,

      // Tool 2: Dán cạnh
      edgeThkMm: 1.0, // 1.0 | 0.5 | -1.0 (chặn đỏ)
      edgeSkipCovered: true,
      edgeSkipFloor: false,
      edgeSkipThinBack: true,
      edgeMinThkMm: 10.0,
      edgeMinLenMm: 50.0,

      // Tool 3: Cam & Chốt
      camDiaMm: 16.0,
      camSetbackMm: 34.0,
      chotDiaMm: 5.0,
      camMarginMm: 50.0,
      camMaxSpacingMm: 320.0,
      camFixedCount: false,
      camCount: 2,
      camSkipDoors: true,
      camSkipDrawers: true,
      camHideFromCamera: true,
      camPlinthBottomOnly: true,

      // Tool 4: Mộng Chân Chó
      ccCount: 2,
      ccMarginMm: 50.0,
      ccLenMm: 40.0,
      ccDepthMm: 11.0,
      ccDogboneDiaMm: 5.0,
      ccBlockEdge: true,

      // Tool 5: Khấu Âm Dương
      khauDogbone: true,
      khauToolDiaMm: 5.0,
      khauExtraDepthMm: 0.1,
      khauExtraGapMm: 0.0,
      khauBlockEdge: true,
      khauFlipped: false,

      // Tool 7: Khấu Ván (Boolean Trim — Giữ nguyên Dao khấu Vàng, cắt sạch phần giao trên tấm Bị khấu Xám + Auto Chặn dán cạnh Đỏ)
      trimGapMm: 0.0,

      // Tool 8: Khử Dao riêng (Đóng vòng tròn Tag "ABF_KhuDao" ưu tiên trên mặt gắn Tem nhãn + Auto Chặn dán cạnh Đỏ chuẩn ZSU)
      khuDaoBlockEdge: true,
      khuDaoDiaMm: 5.0,
      khuDaoExtraDepthMm: 0.0,
      khuDaoAngleTolDeg: 15.0,
      khuDaoMultiPanel: true,
      khuDaoLayer: 'ABF_KhuDao',

      // Tool 9: Gắn bản lề (Layer ABF_BLE — Chén Ø35 sâu 12.5, tâm cách mép 22.5, 2 lỗ mồi bước 48mm)
      hingeCupDiaMm: 35.0,
      hingeCupDepthMm: 12.5,
      hingeCupSetbackMm: 22.5,
      hingeEndMarginMm: 100.0,
      hingeCountMode: 'auto', // 'auto' | 'fixed'
      hingeFixedCount: 2,
      hingePilotEnabled: true,
      hingePilotDiaMm: 3.0,
      hingePilotDepthMm: 6.0,
      hingePilotSpacingMm: 48.0,
      hingePilotOffsetMm: 6.0,
      hingeLayer: 'ABF_BLE',
      hingePilotLayer: 'ABF_KM',

      // Tool 10: Bo góc & Trải mặt uốn cong (Xẻ rãnh zigzag ăn qua ván 3mm 2 đầu + đường bảo vệ ABF_BVE cách mép ngoài 1mm)
      bendRadiusMm: 150.0,
      bendBoardThkMm: 17.5,
      bendToolDiaMm: 5.0,
      bendWebMm: 4.0,
      bendOverhangMm: 3.0,
      bendBveOffsetMm: 1.0,
      bendKerfDepthMm: 15.5,
      bendRibWidthMm: 80.0,
      bendLayer: 'ABF_XE_RANH',
      bendBackOpen: true,

      // Tool 6: Bào Rãnh CNC kiểu ZSU (Đóng mặt 2D + Tag lên bề mặt ván — không khoét 3D, không cần độ sâu)
      groovePresetId: 'Ranh_Led18MM',
      camPresetId: 'Cam16_Chot5_Chuan',
      chanchoPresetId: 'ChanCho_40_Dao5',
      presets: {
        groove: [
          { id: 'Ranh_Hau7MM', label: 'Ranh_Hau7MM', instance: 'ABF_RANH_HAU_7', layer: 'ABF_RANH_HAU_7MM', widthMm: 7, offsetEdgeMm: 10, trimFrontMm: 0, trimBackMm: 0, count: 1, fixedLen: false, fixedLenMm: 400, ledSim: false, showDim: true },
          { id: 'Ranh_Led18MM', label: 'Ranh_Led18MM', instance: 'ABF_RANH_LED18MM', layer: 'ABF_RANH_LED18MM', widthMm: 18, offsetEdgeMm: 200, trimFrontMm: -3, trimBackMm: -3, count: 1, fixedLen: false, fixedLenMm: 400, ledSim: false, showDim: true },
          { id: 'Ranh_Nep_Dong4cm', label: 'Ranh_Nep_Dong4cm', instance: 'ABF_RANH_NEP_40', layer: 'ABF_RANH_NEP_40MM', widthMm: 40, offsetEdgeMm: 100, trimFrontMm: 0, trimBackMm: 0, count: 1, fixedLen: false, fixedLenMm: 400, ledSim: false, showDim: true },
          { id: 'Ranh_Nep_Dong18mm', label: 'Ranh_Nep_Dong18mm', instance: 'ABF_RANH_NEP_18', layer: 'ABF_RANH_NEP_18MM', widthMm: 18, offsetEdgeMm: 100, trimFrontMm: 0, trimBackMm: 0, count: 1, fixedLen: false, fixedLenMm: 400, ledSim: false, showDim: true },
          { id: 'Ranh_NEP_T', label: 'Ranh_NEP_T', instance: 'ABF_RANH_NEP_T', layer: 'ABF_RANH_NEP_T', widthMm: 3, offsetEdgeMm: 50, trimFrontMm: 0, trimBackMm: 0, count: 1, fixedLen: false, fixedLenMm: 400, ledSim: false, showDim: true },
        ],
        cam: [
          { id: 'Cam16_Chot5_Chuan', label: 'Cam16_Chot5_Chuan', camDiaMm: 16, camSetbackMm: 34, chotDiaMm: 5, camMarginMm: 50, camMaxSpacingMm: 320, camFixedCount: false, camCount: 2, camHideFromCamera: true, camPlinthBottomOnly: true, camSkipDrawers: true, camSkipDoors: true },
          { id: 'Cam15_Chot8', label: 'Cam15_Chot8', camDiaMm: 15, camSetbackMm: 34, chotDiaMm: 8, camMarginMm: 50, camMaxSpacingMm: 320, camFixedCount: false, camCount: 2, camHideFromCamera: true, camPlinthBottomOnly: true, camSkipDrawers: true, camSkipDoors: true },
          { id: 'Cam_2Lo_CoDinh', label: 'Cam_2Lo_CoDinh', camDiaMm: 16, camSetbackMm: 34, chotDiaMm: 5, camMarginMm: 50, camMaxSpacingMm: 500, camFixedCount: true, camCount: 2, camHideFromCamera: true, camPlinthBottomOnly: true, camSkipDrawers: true, camSkipDoors: true },
        ],
        chancho: [
          { id: 'ChanCho_40_Dao5', label: 'ChanCho_40_Dao5', ccCount: 2, ccMarginMm: 50, ccLenMm: 40, ccDepthMm: 11, ccDogboneDiaMm: 5 },
          { id: 'ChanCho_3Mong_Dao5', label: 'ChanCho_3Mong_Dao5', ccCount: 3, ccMarginMm: 50, ccLenMm: 40, ccDepthMm: 11, ccDogboneDiaMm: 5 },
          { id: 'ChanCho_50_Dao6', label: 'ChanCho_50_Dao6', ccCount: 2, ccMarginMm: 60, ccLenMm: 50, ccDepthMm: 11, ccDogboneDiaMm: 6 },
        ],
      },
      grooveSpaceCalc: true,
      grooveNotchMid: 0,
      grooveStats: true,
      grooveDisplayName: 'Ranh_Led18MM',
      grooveInstance: 'ABF_RANH_LED18MM',
      grooveLayer: 'ABF_RANH_LED18MM',
      grooveCount: 1,
      grooveFixedLen: false,
      grooveFixedLenMm: 400,
      grooveWidthMm: 18,
      grooveBothEndsMm: 0,
      grooveTrimFrontMm: -3,
      grooveTrimBackMm: -3,
      grooveOffsetEdgeMm: 200,
      grooveWireChannel: false,
      grooveThroughHole: false,
      grooveMinEdgeMm: 100,
      grooveMinThkMm: 15,
      grooveLedSim: false,
      grooveShowDim: true,
    };
    this._lastKhau = null;
    this._loadPersistedPresets();
  }

  _recordUndo(label, before, after) {
    const cmds = this.app.commands;
    if (!cmds) return;
    cmds.undoStack.push({
      label,
      execute: () => this.app.model.loadFromJSON(after),
      undo: () => this.app.model.loadFromJSON(before),
    });
    if (cmds.undoStack.length > cmds.maxSize) cmds.undoStack.shift();
    cmds.redoStack.length = 0;
    cmds.emit();
  }

  // =========================================================================
  // 1. STUDIO DỰNG TỦ 4 TAB ĐẦY ĐỦ (TỦ ÁO / TỦ BẾP / GIƯỜNG / BÀN — CHUẨN SKETCHUP PC)
  // =========================================================================
  buildFromStudio(tab, params = {}) {
    let built;
    if (tab === 'kitchen') built = buildKitchenPanels(params);
    else if (tab === 'bed') built = buildBedPanels(params);
    else if (tab === 'desk') built = buildDeskPanels(params);
    else built = buildWardrobePanels(params);

    if (!built || !built.items || built.items.length === 0) return 0;
    const { grpId, grpName, items } = built;

    const before = this.app.model.toJSON();
    this.app.model.groups.set(grpId, { id: grpId, name: grpName });
    for (const s of items) this.app.model.addSolid(s, true);
    this.app.model.setSelection(items.map((s) => s.id));
    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(`Dựng ${grpName}`, before, after);

    this.app.viewport.zoomExtents();
    this.app.setStatus(`✔ Đã dựng ${grpName} (${items.length} tấm Solid chuẩn CNC).`);
    return items.length;
  }

  buildCabinetPreset(params = {}) {
    return this.buildFromStudio(params.type || 'wardrobe', params);
  }

  // =========================================================================
  // 2. TOOL 1 — CHIA VÁN (ĐỢT NGANG / HỒI ĐỨNG) GIỮA 2 TẤM ĐỐI DIỆN
  // =========================================================================
  divideBetweenSelected() {
    const boards = getSelectedBoards(this.app);
    if (boards.length < 2) {
      this.app.setStatus('Chọn 2 tấm ván song song đối diện (vd: 2 Hồi để chia Đợt, hoặc Đáy + Nóc để chia Hồi giữa).');
      return 0;
    }

    // Tìm cặp song song cùng phương chiều dày
    let pair = null;
    for (let i = 0; i < boards.length - 1 && !pair; i++) {
      for (let j = i + 1; j < boards.length; j++) {
        if (boards[i].thkAxisIdx === boards[j].thkAxisIdx) {
          pair = [boards[i], boards[j]];
          break;
        }
      }
    }
    if (!pair) {
      this.app.setStatus('Hãy chọn 2 tấm song song nhau (cùng phương mặt ván) để chia khoang.');
      return 0;
    }

    const [b1, b2] = pair;
    const ax = b1.thkAxisIdx; // Trục vuông góc 2 tấm: 0 (X -> chia Hồi đứng), 2 (Z -> chia Đợt ngang)
    const first = b1.center[ax] < b2.center[ax] ? b1 : b2;
    const second = first === b1 ? b2 : b1;

    const spanStart = first.max[ax];
    const spanEnd = second.min[ax];
    const clearSpan = spanEnd - spanStart;
    const N = Math.max(1, Math.min(12, parseInt(this.cfg.divideCount, 10) || 1));
    const thk = Math.max(4, Number(this.cfg.panelThkMm) || 17.5);
    if (clearSpan <= N * thk + 10) {
      this.app.setStatus(`Khoảng trống (${clearSpan.toFixed(0)} mm) quá nhỏ để chia ${N} tấm dày ${thk} mm.`);
      return 0;
    }

    // Xác định vùng giao theo 2 trục còn lại
    const others = [0, 1, 2].filter((k) => k !== ax);
    const ov0 = rangeOverlap(first.min[others[0]], first.max[others[0]], second.min[others[0]], second.max[others[0]]);
    const ov1 = rangeOverlap(first.min[others[1]], first.max[others[1]], second.min[others[1]], second.max[others[1]]);
    if (!ov0 || !ov1) {
      this.app.setStatus('Hai tấm được chọn không đối diện nhau.');
      return 0;
    }

    const step = (clearSpan - N * thk) / (N + 1);
    const created = [];
    const baseName = ax === 2 ? 'Dot_Chia' : (ax === 0 ? 'Hoi_Giua' : 'Vach_Chia');
    const recess = Math.max(0, Number(this.cfg.divideRecessFrontMm) || 0);

    const before = this.app.model.toJSON();
    for (let i = 0; i < N; i++) {
      const p0 = spanStart + step * (i + 1) + thk * i;
      const p1 = p0 + thk;
      const min = [0, 0, 0];
      const max = [0, 0, 0];
      min[ax] = p0;
      max[ax] = p1;
      min[others[0]] = ov0[0];
      max[others[0]] = ov0[1];
      min[others[1]] = ov1[0];
      max[others[1]] = ov1[1];
      if (recess > 0 && ax !== 1) {
        min[1] += recess;
      }

      const solid = new SolidEntity({
        name: `${baseName}_${i + 1}`,
        min,
        max,
        kind: 'carcass',
        materialKey: 'carcass',
        groupId: first.solid.groupId || null,
        groupName: first.solid.groupName || null,
      });
      this.app.model.addSolid(solid, true);
      created.push(solid);
    }

    this.app.model.setSelection(created.map((s) => s.id));
    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(`Chia ${N} tấm ${baseName}`, before, after);

    this.app.setStatus(`✔ Đã chia ${N} tấm (${baseName}) — lọt lòng mỗi khoang ${step.toFixed(1)} mm.`);
    return created.length;
  }

  // =========================================================================
  // 3. TOOL 2 — DÁN CẠNH THÔNG MINH (CHỈ TRÊN VÙNG CHỌN, ĐỒNG BỘ ABF)
  // =========================================================================
  autoEdgeBandSelection(mode = 'band') {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào! Quét chọn các tấm ván cần dán cạnh rồi bấm Dán cạnh (Alt+A).');
      return 0;
    }

    const allBoards = getAllVisibleBoards(this.app);
    const isBlock = mode === 'block' || this.cfg.edgeThkMm < 0;
    const thkMm = isBlock ? -1.0 : Number(this.cfg.edgeThkMm) || 1.0;
    const colorHex = isBlock ? '#e52521' : (thkMm <= 0.6 ? '#f472b6' : '#e170b5');

    const before = this.app.model.toJSON();
    let count = 0;

    for (const b of selBoards) {
      if (this.cfg.edgeSkipThinBack && b.thkMm < this.cfg.edgeMinThkMm) continue;

      const edgeSpecs = [
        { axis: b.axis1Idx, sign: -1, lenAxis: b.axis2Idx },
        { axis: b.axis1Idx, sign:  1, lenAxis: b.axis2Idx },
        { axis: b.axis2Idx, sign: -1, lenAxis: b.axis1Idx },
        { axis: b.axis2Idx, sign:  1, lenAxis: b.axis1Idx },
      ];

      // Lấy danh sách rãnh Khấu Âm Dương trên tấm để tách chỉ dán cạnh tránh bắc cầu qua khe rãnh
      const khauSlots = Array.isArray(b.solid.attributes.cncKhauSlots)
        ? b.solid.attributes.cncKhauSlots
        : [];

      const existing = Array.isArray(b.solid.attributes.cncEdgeBands)
        ? [...b.solid.attributes.cncEdgeBands]
        : [];

      for (const es of edgeSpecs) {
        const edgeLen = b.size[es.lenAxis];
        if (edgeLen < this.cfg.edgeMinLenMm) continue;

        const normal = [0, 0, 0];
        normal[es.axis] = es.sign;

        // Kiểm tra bỏ qua cạnh chạm sàn Z = 0
        if (!isBlock && this.cfg.edgeSkipFloor && es.axis === 2 && es.sign === -1 && b.min[2] <= 2.5) {
          continue;
        }

        // Kiểm tra cạnh bị che khuất bởi tấm kề
        if (!isBlock && this.cfg.edgeSkipCovered && this._isEdgeCovered(b, es, allBoards)) {
          continue;
        }

        // CẤM dán cạnh lên cạnh đã khoét Mộng Chân Chó hoặc rãnh Khấu (auto khóa Đỏ) hoặc cạnh đã Chặn đỏ (-1.0)
        const matchingOuter = existing.filter(
          (e) => !e.lockedByKhau && v3.dot(e.normal, normal) > 0.92
        );
        if (matchingOuter.some((e) => e.lockedByChanCho)) continue;
        if (!isBlock && matchingOuter.some((e) => e.thkMm < 0)) continue;

        // Xóa các dải cũ trên cùng mặt cạnh ngoài này (giữ nguyên các dải lockedByKhau nằm bên trong rãnh)
        for (let idx = existing.length - 1; idx >= 0; idx--) {
          if (!existing[idx].lockedByKhau && v3.dot(existing[idx].normal, normal) > 0.92) {
            existing.splice(idx, 1);
          }
        }

        // Trừ các khoảng hở của rãnh Khấu Âm Dương mở ra trên đúng cạnh này -> tách thành các đoạn độc lập!
        let segments = [[b.min[es.lenAxis], b.max[es.lenAxis]]];
        for (const sl of khauSlots) {
          if (sl.entryAxis === es.axis && sl.entrySign === es.sign && sl.sideAxis === es.lenAxis) {
            const nextSegs = [];
            for (const [s0, s1] of segments) {
              if (sl.gapMax <= s0 + 0.5 || sl.gapMin >= s1 - 0.5) {
                nextSegs.push([s0, s1]);
              } else {
                if (sl.gapMin - s0 > 5.0) nextSegs.push([s0, sl.gapMin]);
                if (s1 - sl.gapMax > 5.0) nextSegs.push([sl.gapMax, s1]);
              }
            }
            segments = nextSegs;
          }
        }

        const uAxis = [0, 0, 0]; uAxis[es.lenAxis] = 1;
        const vAxis = [0, 0, 0]; vAxis[b.thkAxisIdx] = 1;

        for (const [s0, s1] of segments) {
          const segLen = s1 - s0;
          if (segLen < 5.0) continue;
          const center = [...b.center];
          center[es.axis] = es.sign > 0 ? b.max[es.axis] : b.min[es.axis];
          center[es.lenAxis] = (s0 + s1) * 0.5;
          existing.push({
            normal: [...normal],
            thkMm,
            colorHex,
            center,
            uAxis: [...uAxis],
            vAxis: [...vAxis],
            lenMm: Number(segLen.toFixed(1)),
            widthMm: Number(b.thkMm.toFixed(1)),
          });
          count++;
        }
      }

      b.solid.attributes.cncEdgeBands = existing;
    }

    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(isBlock ? 'Chặn dán cạnh (Đỏ)' : `Dán cạnh ${thkMm}mm (ABF)`, before, after);

    const lbl = isBlock ? 'chặn dán cạnh (Đỏ)' : `dán cạnh ${thkMm} mm (Hồng ABF)`;
    this.app.setStatus(`✔ Đã ${lbl} cho ${count} cạnh hở trên ${selBoards.length} tấm đã chọn.`);
    return count;
  }

  clearEdgeBandSelection() {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào để xóa dán cạnh.');
      return 0;
    }
    const before = this.app.model.toJSON();
    let cleared = 0;
    for (const b of selBoards) {
      const bands = b.solid.attributes.cncEdgeBands;
      if (bands && bands.length > 0) {
        // Giữ nguyên các cạnh đã bị khóa Chặn đỏ bởi Mộng Chân Chó hoặc rãnh Khấu Âm Dương
        const locked = bands.filter((e) => e.lockedByChanCho || e.lockedByKhau);
        cleared += bands.length - locked.length;
        if (locked.length > 0) b.solid.attributes.cncEdgeBands = locked;
        else delete b.solid.attributes.cncEdgeBands;
      }
    }
    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo('Xóa dán cạnh vùng chọn', before, after);
    this.app.setStatus(`✔ Đã xóa ${cleared} cạnh dán trên ${selBoards.length} tấm đã chọn.`);
    return cleared;
  }

  _isEdgeCovered(b, es, allBoards) {
    // Cánh tủ & mặt ngăn kéo (kind === 'door') LUÔN dán đủ 4 cạnh (không bao giờ bị bỏ qua ở khe hở giữa 2 cánh!)
    if (b.solid.kind === 'door' || /^(canh|mat_nk|phao)/i.test(b.solid.name || '')) {
      return false;
    }
    const coord = es.sign > 0 ? b.max[es.axis] : b.min[es.axis];
    for (const other of allBoards) {
      if (other.solid.id === b.solid.id) continue;
      // Chỉ coi là bị che khuất khi áp sát thực sự <= 1.2 mm (khe hở 2–3 mm giữa 2 cánh là cạnh hở, PHẢI dán!)
      const dist = es.sign > 0
        ? Math.abs(other.min[es.axis] - coord)
        : Math.abs(other.max[es.axis] - coord);
      const inside = coord >= other.min[es.axis] - 1.2 && coord <= other.max[es.axis] + 1.2;
      if (dist > 1.2 && !inside) continue;

      const ovLen = rangeOverlap(b.min[es.lenAxis], b.max[es.lenAxis], other.min[es.lenAxis], other.max[es.lenAxis]);
      const ovThk = rangeOverlap(b.min[b.thkAxisIdx], b.max[b.thkAxisIdx], other.min[b.thkAxisIdx], other.max[b.thkAxisIdx]);
      if (ovLen && ovThk && ovLen[2] > b.size[es.lenAxis] * 0.55 && ovThk[2] > b.thkMm * 0.55) {
        return true;
      }
    }
    return false;
  }

  // =========================================================================
  // 4. TOOL 3 — RẢI CAM & CHỐT ABF (NÉ CAMERA + CHÂN CHỈ BẮT ĐÁY + BỎ NGĂN KÉO)
  // =========================================================================
  _findButtJoints(selBoards, allBoards, opts = {}) {
    const joints = [];
    const seen = new Set();
    const skipDoors = opts.skipDoors ?? this.cfg.camSkipDoors;
    const skipDrawers = opts.skipDrawers ?? this.cfg.camSkipDrawers;
    const plinthBottomOnly = opts.plinthBottomOnly ?? this.cfg.camPlinthBottomOnly;

    for (const pa of selBoards) {
      if (pa.thkMm < 14.0) continue;
      if (skipDoors && isDoorPanel(pa.solid)) continue;
      if (skipDrawers && isDrawerPanel(pa.solid)) continue;

      const edges = [
        { axis: pa.axis1Idx, sign: -1, lenAxis: pa.axis2Idx },
        { axis: pa.axis1Idx, sign:  1, lenAxis: pa.axis2Idx },
        { axis: pa.axis2Idx, sign: -1, lenAxis: pa.axis1Idx },
        { axis: pa.axis2Idx, sign:  1, lenAxis: pa.axis1Idx },
      ];

      for (const ed of edges) {
        const coord = ed.sign > 0 ? pa.max[ed.axis] : pa.min[ed.axis];

        for (const pb of allBoards) {
          if (pb.solid.id === pa.solid.id) continue;
          if (pb.thkMm < 14.0) continue;
          if (pb.thkAxisIdx !== ed.axis) continue; // Mặt lớn của B vuông góc cạnh của A
          if (skipDoors && isDoorPanel(pb.solid)) continue;
          if (skipDrawers && isDrawerPanel(pb.solid)) continue;

          // Quy tắc Chân đế: chỉ bắt từ Đáy xuống (mép trên +Z của chân chạm tấm ngang Đáy)
          if (plinthBottomOnly) {
            if (isPlinthPanel(pa.solid)) {
              if (!(ed.axis === 2 && ed.sign === 1 && pb.thkAxisIdx === 2)) continue;
            } else if (isPlinthPanel(pb.solid)) {
              continue;
            }
          }

          const dist = ed.sign > 0
            ? Math.abs(pb.min[ed.axis] - coord)
            : Math.abs(pb.max[ed.axis] - coord);
          if (dist > 3.0) continue;

          const ovLen = rangeOverlap(pa.min[ed.lenAxis], pa.max[ed.lenAxis], pb.min[ed.lenAxis], pb.max[ed.lenAxis]);
          const ovThk = rangeOverlap(pa.min[pa.thkAxisIdx], pa.max[pa.thkAxisIdx], pb.min[pa.thkAxisIdx], pb.max[pa.thkAxisIdx]);
          if (!ovLen || !ovThk || ovLen[2] < 50.0 || ovThk[2] < pa.thkMm * 0.6) continue;

          const key = `${pa.solid.id}_${pb.solid.id}_${ed.axis}_${ed.sign}_${Math.round(ovLen[0])}`;
          if (seen.has(key)) continue;
          seen.add(key);

          const pStart = [0, 0, 0];
          const pEnd = [0, 0, 0];
          pStart[ed.axis] = coord;
          pEnd[ed.axis] = coord;
          pStart[pa.thkAxisIdx] = pa.center[pa.thkAxisIdx];
          pEnd[pa.thkAxisIdx] = pa.center[pa.thkAxisIdx];
          pStart[ed.lenAxis] = ovLen[0];
          pEnd[ed.lenAxis] = ovLen[1];

          const mid = [
            (pStart[0] + pEnd[0]) * 0.5,
            (pStart[1] + pEnd[1]) * 0.5,
            (pStart[2] + pEnd[2]) * 0.5,
          ];
          const dirL = [0, 0, 0]; dirL[ed.lenAxis] = 1;
          const intoB = [0, 0, 0]; intoB[ed.axis] = ed.sign;
          const intoA = [0, 0, 0]; intoA[ed.axis] = -ed.sign;

          joints.push({
            key,
            pa,
            pb,
            pStart,
            pEnd,
            mid,
            dirL,
            intoB,
            intoA,
            lenMm: ovLen[2],
            coordB: ed.sign > 0 ? pb.min[ed.axis] : pb.max[ed.axis],
            edAxis: ed.axis,
            edSign: ed.sign,
          });
        }
      }
    }
    return joints;
  }

  _chooseCamFaceNormal(pa, jointMid) {
    const tw = [...pa.thkVec];
    if (this.cfg.camHideFromCamera && this.app.viewport && this.app.viewport.camera) {
      const camPos = this.app.viewport.camera.position;
      const toCam = v3.norm([
        camPos.x - jointMid[0],
        camPos.y - jointMid[1],
        camPos.z - jointMid[2],
      ]);
      const dot = v3.dot(tw, toCam);
      if (Math.abs(dot) > 0.08) {
        return dot > 0 ? [-tw[0], -tw[1], -tw[2]] : tw;
      }
    }
    // Fallback: mặt dưới/sau
    if (pa.thkAxisIdx === 2) return pa.center[2] < 15 ? [0, 0, 1] : [0, 0, -1];
    if (pa.thkAxisIdx === 1) return [0, 1, 0];
    return [1, 0, 0];
  }

  _computePositions(lenMm, marginMm, maxSpacingMm, fixedCount, countVal) {
    const m = Math.min(marginMm, lenMm * 0.35);
    const span = lenMm - 2 * m;
    if (span < 10) return [lenMm * 0.5];

    let n = fixedCount ? Math.max(1, countVal) : Math.max(2, Math.ceil(span / maxSpacingMm) + 1);
    if (n === 1) return [lenMm * 0.5];
    const pts = [];
    for (let i = 0; i < n; i++) {
      pts.push(m + (span * i) / (n - 1));
    }
    return pts;
  }

  scatterCamChotSelection(flipFace = false) {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào! Quét chọn các tấm/tủ cần rải Cam & Chốt trước.');
      return 0;
    }

    const allBoards = getAllVisibleBoards(this.app);
    const joints = this._findButtJoints(selBoards, allBoards);
    if (joints.length === 0) {
      this.app.setStatus('Không tìm thấy khớp vuông góc hợp lệ nào trong vùng đã chọn (đã bỏ qua ngăn kéo, cánh & khớp ngang chân đế).');
      return 0;
    }

    const before = this.app.model.toJSON();
    let totalCams = 0;
    let totalChots = 0;

    for (const j of joints) {
      const positions = this._computePositions(
        j.lenMm,
        this.cfg.camMarginMm,
        this.cfg.camMaxSpacingMm,
        this.cfg.camFixedCount,
        this.cfg.camCount
      );

      let camFn = this._chooseCamFaceNormal(j.pa, j.mid);
      if (flipFace) camFn = [-camFn[0], -camFn[1], -camFn[2]];

      const paHoles = (j.pa.solid.attributes.cncHoles || []).filter((h) => h.jointKey !== j.key);
      const pbHoles = (j.pb.solid.attributes.cncHoles || []).filter((h) => h.jointKey !== j.key);

      const paHalf = j.pa.thkMm * 0.5;
      for (const s of positions) {
        const ptOnEdge = v3.add(j.pStart, v3.scale(j.dirL, s));

        // 1. Lỗ Cam D16 trên mặt lớn của Panel A (né góc nhìn Camera!)
        const camCenter = v3.add(
          v3.add(ptOnEdge, v3.scale(j.intoA, this.cfg.camSetbackMm)),
          v3.scale(camFn, paHalf)
        );
        paHoles.push({
          type: 'cam',
          tag: `ABF_CAM_D${Math.round(this.cfg.camDiaMm)}`,
          center: camCenter.map((v) => Number(v.toFixed(2))),
          normal: camFn,
          diaMm: this.cfg.camDiaMm,
          jointKey: j.key,
        });
        totalCams++;

        // 2. Lỗ Chốt D5 trên mặt lớn tiếp xúc của Panel B
        const chotCenter = [...ptOnEdge];
        chotCenter[j.edAxis] = j.coordB;
        pbHoles.push({
          type: 'chot',
          tag: `ABF_CHOT_D${Math.round(this.cfg.chotDiaMm)}`,
          center: chotCenter.map((v) => Number(v.toFixed(2))),
          normal: j.intoA, // Pháp tuyến mặt tiếp xúc của Panel B hướng về Panel A
          diaMm: this.cfg.chotDiaMm,
          jointKey: j.key,
        });
        totalChots++;
      }

      j.pa.solid.attributes.cncHoles = paHoles;
      j.pb.solid.attributes.cncHoles = pbHoles;
    }

    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(flipFace ? 'Đảo mặt Cam & Chốt' : 'Rải Cam & Chốt ABF', before, after);

    this.app.setStatus(`✔ Đã rải ${totalCams} lỗ Cam D${this.cfg.camDiaMm} (né Camera) + ${totalChots} lỗ Chốt D${this.cfg.chotDiaMm} trên ${joints.length} khớp.`);
    return joints.length;
  }

  clearCamChotSelection() {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào để xóa Cam & Chốt.');
      return 0;
    }
    const before = this.app.model.toJSON();
    let removed = 0;
    let partnerRemoved = 0;
    const removedJointKeys = new Set();

    // 1. Xóa toàn bộ lỗ trên các tấm đang chọn và thu thập jointKey của chúng
    for (const b of selBoards) {
      const holes = b.solid.attributes.cncHoles;
      if (holes && holes.length > 0) {
        for (const h of holes) {
          if (h.jointKey) removedJointKeys.add(h.jointKey);
        }
        removed += holes.length;
        delete b.solid.attributes.cncHoles;
      }
    }

    // 2. Xóa luôn lỗ đối ứng (Cam D16 <-> Chốt D5 cùng jointKey) trên các tấm liên kết còn lại!
    if (removedJointKeys.size > 0) {
      for (const s of this.app.model.solids.values()) {
        const holes = s.attributes && s.attributes.cncHoles;
        if (!holes || holes.length === 0) continue;
        const kept = holes.filter((h) => !h.jointKey || !removedJointKeys.has(h.jointKey));
        if (kept.length !== holes.length) {
          partnerRemoved += holes.length - kept.length;
          if (kept.length > 0) s.attributes.cncHoles = kept;
          else delete s.attributes.cncHoles;
        }
      }
    }

    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo('Xóa Cam & Chốt vùng chọn', before, after);
    const total = removed + partnerRemoved;
    this.app.setStatus(
      `✔ Đã xóa ${total} lỗ Cam & Chốt (${removed} trên vùng chọn + ${partnerRemoved} lỗ đối ứng trên tấm liên kết).`
    );
    return total;
  }

  // =========================================================================
  // 5. TOOL 4 — MỘNG CHÂN CHÓ CNC (MỘNG DƯƠNG 3D THẬT + MỘNG ÂM ABF_CHAN_CHO)
  // =========================================================================
  async createChanChoSelection(specificJoints = null) {
    let joints = specificJoints;
    if (!joints) {
      const selBoards = getSelectedBoards(this.app);
      if (selBoards.length === 0) {
        this.app.setStatus('Chưa chọn tấm nào! Quét chọn 2 tấm vuông góc nhau cần tạo Mộng Chân Chó.');
        return 0;
      }
      const allBoards = getAllVisibleBoards(this.app);
      joints = this._findButtJoints(selBoards, allBoards, {
        skipDoors: true,
        skipDrawers: true,
        plinthBottomOnly: false,
      });
    } else {
      joints = joints.filter((j) => j && !isDoorPanel(j.pa.solid) && !isDoorPanel(j.pb.solid));
    }

    if (!solidKernel.ready) {
      await solidKernel.init();
    }

    if (!joints || joints.length === 0) {
      this.app.setStatus('Không tìm thấy khớp vuông góc tiếp xúc nào (cạnh 1 tấm phải chạm sát mặt tấm kia <= 3mm).');
      return 0;
    }

    const before = this.app.model.toJSON();
    let count = 0;

    for (const j of joints) {
      const positions = this._computePositions(j.lenMm, this.cfg.ccMarginMm, 320, true, this.cfg.ccCount);
      const pbMortises = (j.pb.solid.attributes.cncMortises || []).filter((m) => m.jointKey !== j.key);
      const tenonSolids = [];
      const halfLen = (Number(this.cfg.ccLenMm) || 40.0) * 0.5;
      const tenonDepth = Math.max(4.0, Number(this.cfg.ccDepthMm) || 11.0);
      const rDb = (Number(this.cfg.ccDogboneDiaMm) || 6.0) * 0.5;

      // Hệ trục dựng khối mộng dương trên tấm A (u = dọc khớp dirL, v = hướng đùn vào tấm B intoB, n = chiều dày tấm A)
      const uVec = [...j.dirL];
      const vVec = [...j.intoB];
      const nVec = v3.cross(uVec, vVec);
      const thkAxis = j.pa.thkAxisIdx;
      const nSign = nVec[thkAxis] >= 0 ? 1 : -1;
      const exactThk = Math.max(0.5, j.pa.max[thkAxis] - j.pa.min[thkAxis]);

      // Biên dạng 2D liền khối của mộng dương ĐÃ BAO GỒM 2 rãnh khử dao Ø6 ăn vào thân mộng (tránh tiếp xúc tiếp tuyến tại y=0 gây sọc tam giác!)
      const buildTenonProfile = () => {
        const useDogbone = rDb > 0.5 && tenonDepth > rDb * 2.15 && halfLen > rDb + 1.5;
        if (!useDogbone) {
          return [
            [-halfLen, -1.0],
            [halfLen, -1.0],
            [halfLen, tenonDepth],
            [-halfLen, tenonDepth],
          ];
        }
        const yClear = 0.08; // Tách nhẹ khỏi mép y=0 tránh điểm tiếp tuyến suy biến trong CSG
        const cy = yClear + rDb;
        const arcSegs = 6;
        const pts = [
          [-halfLen, -1.0],
          [halfLen, -1.0],
          [halfLen, yClear],
        ];
        // Cung khử dao bên phải (ăn vào trong thân mộng dương x <= +halfLen, y in [yClear .. yClear + 2*rDb])
        for (let k = 1; k < arcSegs; k++) {
          const a = -Math.PI * 0.5 + (Math.PI * k) / arcSegs;
          pts.push([halfLen - Math.cos(a) * rDb, cy + Math.sin(a) * rDb]);
        }
        pts.push([halfLen, yClear + 2 * rDb]);
        pts.push([halfLen, tenonDepth]);
        pts.push([-halfLen, tenonDepth]);
        pts.push([-halfLen, yClear + 2 * rDb]);
        // Cung khử dao bên trái (ăn vào trong thân mộng dương x >= -halfLen)
        for (let k = 1; k < arcSegs; k++) {
          const a = Math.PI * 0.5 - (Math.PI * k) / arcSegs;
          pts.push([-halfLen + Math.cos(a) * rDb, cy + Math.sin(a) * rDb]);
        }
        pts.push([-halfLen, yClear]);
        return pts;
      };
      const tenonProfile = buildTenonProfile();

      for (const s of positions) {
        const ptOnEdge = v3.add(j.pStart, v3.scale(j.dirL, s));
        const center = [...ptOnEdge];
        center[j.edAxis] = j.coordB;

        // 1. Mộng âm ABF_CHAN_CHO trên tấm B
        pbMortises.push({
          center: center.map((v) => Number(v.toFixed(2))),
          uAxis: j.dirL,
          vAxis: j.pa.thkVec,
          normal: j.intoA,
          lenMm: Number((this.cfg.ccLenMm + 0.1).toFixed(2)),
          thkMm: Number(exactThk.toFixed(2)),
          dogboneR: Number(rDb.toFixed(2)),
          jointKey: j.key,
        });

        // 2. Khối Mộng dương 3D liền khử dao Ø6 trên tấm A (1 lần Union sạch sẽ, 0 sọc chéo!)
        const tOrigin = [...ptOnEdge];
        tOrigin[thkAxis] = nSign > 0 ? j.pa.min[thkAxis] : j.pa.max[thkAxis];
        tenonSolids.push(new SolidEntity({
          name: '_tenon_tab',
          origin: tOrigin,
          axisU: uVec,
          axisV: vVec,
          axisN: nVec,
          profile: tenonProfile,
          depth: exactThk,
        }));
        count++;
      }

      // Lưu bản gốc trước khi đùn mộng dương (_chanChoBackup) + thông số tham số (chanChoSpecs) để hỗ trợ Xóa & Scale không biến dạng!
      if (!j.pa.solid.attributes._chanChoBackup) {
        const snap = JSON.parse(JSON.stringify(j.pa.solid.toJSON()));
        if (snap.attributes) {
          delete snap.attributes._chanChoBackup;
          delete snap.attributes.chanChoSpecs;
        }
        j.pa.solid.attributes._chanChoBackup = snap;
      }
      const paKeys = new Set(Array.isArray(j.pa.solid.attributes.chanChoJointKeys) ? j.pa.solid.attributes.chanChoJointKeys : []);
      paKeys.add(j.key);
      j.pa.solid.attributes.chanChoJointKeys = Array.from(paKeys);

      const specs = Array.isArray(j.pa.solid.attributes.chanChoSpecs)
        ? j.pa.solid.attributes.chanChoSpecs.filter((sp) => sp.jointKey !== j.key)
        : [];
      const edgeAxis = [0, 1, 2].find((k) => Math.abs(j.intoB[k]) > 0.9);
      const spanAxis = [0, 1, 2].find((k) => Math.abs(j.dirL[k]) > 0.9);
      specs.push({
        jointKey: j.key,
        edgeAxis,
        edgeSign: j.intoB[edgeAxis] >= 0 ? 1 : -1,
        spanAxis,
        count: this.cfg.ccCount,
        marginMm: this.cfg.ccMarginMm,
        lenMm: this.cfg.ccLenMm,
        depthMm: tenonDepth,
        dogboneDiaMm: this.cfg.ccDogboneDiaMm,
      });
      j.pa.solid.attributes.chanChoSpecs = specs;

      // ƯU TIÊN 1: Hợp khối Mộng dương bằng 2D CrossSection.union() -> GIỮ NGUYÊN 'extruded' sạch 100%, 0 vệt chéo, 0 rác tam giác!
      let unionDone = false;
      if (j.pa.solid.geomType === 'extruded' && this._normalizeBoardToFaceExtrusion(j.pa)) {
        const sPa = j.pa.solid;
        const tenonPolysLocal = [];
        for (const sPos of positions) {
          const ptOnEdge = v3.add(j.pStart, v3.scale(j.dirL, sPos));
          const polyL = tenonProfile.map(([tu, tv]) => {
            const wp = v3.add(v3.add(ptOnEdge, v3.scale(uVec, tu)), v3.scale(vVec, tv));
            const rel = v3.sub(wp, sPa.origin);
            return [v3.dot(rel, sPa.axisU), v3.dot(rel, sPa.axisV)];
          });
          tenonPolysLocal.push(polyL);
        }
        const mergedProf = solidKernel.booleanPolygon2D('union', sPa.profile, tenonPolysLocal);
        if (mergedProf && mergedProf.length >= 3) {
          sPa.profile = mergedProf;
          sPa.refreshBounds();
          unionDone = true;
        }
      }

      // DỰ PHÒNG: Nếu tấm đã là 'mesh' -> dùng Boolean 3D WASM
      if (!unionDone && tenonSolids.length > 0) {
        const uRes = solidKernel.booleanOp('union', j.pa.solid, tenonSolids);
        if (uRes && !uRes.empty && uRes.meshData) {
          j.pa.solid.setMeshGeometry(uRes.meshData);
        }
      }

      j.pb.solid.attributes.cncMortises = pbMortises;

      // BẮT BUỘC Auto Chặn dán cạnh Đỏ (khóa cứng lockedByChanCho) trên mép mộng dương của Panel A
      {
        const bands = Array.isArray(j.pa.solid.attributes.cncEdgeBands)
          ? [...j.pa.solid.attributes.cncEdgeBands]
          : [];
        const idx = bands.findIndex((e) => v3.dot(e.normal, j.intoB) > 0.92);
        const edgeCenter = [...j.mid];
        const bandObj = {
          normal: j.intoB,
          thkMm: -1.0,
          colorHex: '#e52521',
          lockedByChanCho: true,
          center: edgeCenter,
          uAxis: j.dirL,
          vAxis: j.pa.thkVec,
          lenMm: Number(j.lenMm.toFixed(1)),
          widthMm: Number(exactThk.toFixed(1)),
        };
        if (idx >= 0) bands[idx] = bandObj;
        else bands.push(bandObj);
        j.pa.solid.attributes.cncEdgeBands = bands;
      }
    }

    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo('Tạo Mộng Chân Chó ABF', before, after);

    this.app.setStatus(`✔ Đã tạo ${count} Mộng Chân Chó 3D (Mộng dương khử dao Ø${this.cfg.ccDogboneDiaMm} + Mộng âm ABF_CHAN_CHO) trên ${joints.length} khớp!`);
    return count;
  }

  clearChanChoSelection() {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào để xóa Mộng Chân Chó.');
      return 0;
    }
    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    const selIds = new Set(selBoards.map((b) => b.solid.id));
    const removedJointKeys = new Set();

    // 1. Thu thập toàn bộ jointKey liên quan từ các tấm đang chọn (cả tấm A mộng dương lẫn tấm B mộng âm)
    for (const b of selBoards) {
      const attrs = b.solid.attributes || {};
      if (Array.isArray(attrs.cncMortises)) {
        for (const m of attrs.cncMortises) {
          if (m && m.jointKey) removedJointKeys.add(m.jointKey);
        }
      }
      if (Array.isArray(attrs.chanChoJointKeys)) {
        for (const k of attrs.chanChoJointKeys) removedJointKeys.add(k);
      }
    }

    let removedMortises = 0;
    let restoredPanels = 0;

    // 2. Xóa mộng âm ABF_CHAN_CHO trên tấm đang chọn & tấm đối ứng + khôi phục hình khối 3D gốc & gỡ khóa Đỏ trên tấm mộng dương!
    for (const [id, solid] of Array.from(this.app.model.solids.entries())) {
      const attrs = solid.attributes || {};
      const isSelected = selIds.has(id);

      // Xóa mộng âm trên tấm B
      if (Array.isArray(attrs.cncMortises) && attrs.cncMortises.length > 0) {
        const kept = isSelected
          ? []
          : attrs.cncMortises.filter((m) => !m.jointKey || !removedJointKeys.has(m.jointKey));
        if (kept.length !== attrs.cncMortises.length) {
          removedMortises += attrs.cncMortises.length - kept.length;
          if (kept.length > 0) attrs.cncMortises = kept;
          else delete attrs.cncMortises;
        }
      }

      // Khôi phục khối 3D gốc (bỏ phần mộng dương đùn ra + gỡ khóa Chặn Đỏ Chân Chó) trên tấm A
      const paKeys = Array.isArray(attrs.chanChoJointKeys) ? attrs.chanChoJointKeys : [];
      const matchesPa = isSelected || paKeys.some((k) => removedJointKeys.has(k));
      if (matchesPa && (attrs._chanChoBackup || paKeys.length > 0)) {
        if (attrs._chanChoBackup) {
          const bk = JSON.parse(JSON.stringify(attrs._chanChoBackup));
          const restored = new SolidEntity(bk);
          restored.id = solid.id;
          // Giữ lại các lỗ Cam/Chốt hoặc chỉ dán cạnh thường hiện tại (trừ khóa Đỏ của Chân Chó)
          if (Array.isArray(attrs.cncHoles) && attrs.cncHoles.length > 0) {
            restored.attributes.cncHoles = JSON.parse(JSON.stringify(attrs.cncHoles));
          }
          if (Array.isArray(attrs.cncEdgeBands)) {
            const cleanBands = attrs.cncEdgeBands.filter((e) => !e.lockedByChanCho);
            if (cleanBands.length > 0) restored.attributes.cncEdgeBands = JSON.parse(JSON.stringify(cleanBands));
            else delete restored.attributes.cncEdgeBands;
          }
          delete restored.attributes._chanChoBackup;
          delete restored.attributes.chanChoJointKeys;
          this.app.model.solids.set(id, restored);
        } else {
          if (Array.isArray(attrs.cncEdgeBands)) {
            const cleanBands = attrs.cncEdgeBands.filter((e) => !e.lockedByChanCho);
            if (cleanBands.length > 0) attrs.cncEdgeBands = cleanBands;
            else delete attrs.cncEdgeBands;
          }
          delete attrs.chanChoJointKeys;
        }
        restoredPanels++;
      }
    }

    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo('Xóa Mộng Chân Chó', before, after);
    this.app.setStatus(`✔ Đã xóa sạch ${removedMortises} mộng âm ABF_CHAN_CHO & khôi phục ${restoredPanels} tấm mộng dương 3D (gỡ luôn Chặn Đỏ).`);
    return removedMortises + restoredPanels;
  }

  // =========================================================================
  // 6. TOOL 5 — KHẤU ÂM DƯƠNG CNC 3D THẬT (WASM MANIFOLD-3D + KHỬ DAO ZSU)
  // =========================================================================
  async cutKhauAmDuongSelection(flip = false) {
    let boards = getSelectedBoards(this.app);
    if (boards.length < 2) {
      this.app.setStatus('Chọn ít nhất 2 tấm ván cắt xuyên vuông góc nhau để thực hiện Khấu âm dương.');
      return 0;
    }

    if (!solidKernel.ready) {
      await solidKernel.init();
    }

    const beforeUndo = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    const selIds = boards.map((b) => b.solid.id);

    // Nếu các tấm đang chọn đã từng bị Khấu Âm Dương trước đó -> khôi phục lại hình khối & dán cạnh gốc từ _khauBackup
    // trước khi cắt hướng mới -> TUYỆT ĐỐI không bao giờ cắt đứt đôi tấm hoặc chồng 2 lớp chỉ đỏ!
    let restoredAny = false;
    for (const id of selIds) {
      const s = this.app.model.solids.get(id);
      if (!s || !s.attributes || !s.attributes._khauBackup) continue;
      const bk = JSON.parse(JSON.stringify(s.attributes._khauBackup));
      const restored = new SolidEntity(bk);
      restored.id = s.id;
      restored.attributes._khauBackup = bk;
      this.app.model.solids.set(s.id, restored);
      restoredAny = true;
    }
    if (restoredAny) {
      boards = getSelectedBoards(this.app);
    }

    // Tìm các cặp cắt xuyên vuông góc
    const pairs = [];
    for (let i = 0; i < boards.length - 1; i++) {
      for (let j = i + 1; j < boards.length; j++) {
        const b1 = boards[i];
        const b2 = boards[j];
        if (b1.thkAxisIdx === b2.thkAxisIdx) continue;

        const ov0 = rangeOverlap(b1.min[0], b1.max[0], b2.min[0], b2.max[0]);
        const ov1 = rangeOverlap(b1.min[1], b1.max[1], b2.min[1], b2.max[1]);
        const ov2 = rangeOverlap(b1.min[2], b1.max[2], b2.min[2], b2.max[2]);
        if (!ov0 || !ov1 || !ov2) continue;

        const ovs = [ov0, ov1, ov2];
        const lAxis = [0, 1, 2].find((k) => k !== b1.thkAxisIdx && k !== b2.thkAxisIdx);
        if (ovs[b1.thkAxisIdx][2] < b1.thkMm * 0.6) continue;
        if (ovs[b2.thkAxisIdx][2] < b2.thkMm * 0.6) continue;
        if (ovs[lAxis][2] < 20.0) continue;

        pairs.push({ b1, b2, lAxis, ovs });
      }
    }

    if (pairs.length === 0) {
      if (restoredAny) {
        this.app.model.loadFromJSON(beforeUndo);
        this.app.model.setSelection(selIds);
      }
      this.app.setStatus('Không tìm thấy cặp tấm nào cắt xuyên vuông góc nhau trong vùng đang chọn.');
      return 0;
    }

    // Lưu bản sao nguyên gốc (_khauBackup) lên từng tấm tham gia khấu nếu chưa có
    const saveBackupIfNeeded = (solid) => {
      if (!solid.attributes) solid.attributes = {};
      if (!solid.attributes._khauBackup) {
        const snap = JSON.parse(JSON.stringify(solid.toJSON()));
        if (snap.attributes) delete snap.attributes._khauBackup;
        solid.attributes._khauBackup = snap;
      }
    };

    const nextFlipped = flip ? !this.cfg.khauFlipped : this.cfg.khauFlipped;
    this.cfg.khauFlipped = nextFlipped;

    const extraD = Number(this.cfg.khauExtraDepthMm) || 0.1;
    const extraG = Number(this.cfg.khauExtraGapMm) || 0.0;
    const rTool = this.cfg.khauDogbone ? (Number(this.cfg.khauToolDiaMm) || 5.0) * 0.5 : 0;

    let cutPairs = 0;
    for (const p of pairs) {
      const { b1, b2, lAxis, ovs } = p;
      saveBackupIfNeeded(b1.solid);
      saveBackupIfNeeded(b2.solid);
      const lMid = (ovs[lAxis][0] + ovs[lAxis][1]) * 0.5;

      const ok1 = this._subtractCrossLapSlot(b1, b2.thkAxisIdx, lAxis, ovs[b2.thkAxisIdx], lMid, !nextFlipped, extraD, extraG, rTool);
      const ok2 = this._subtractCrossLapSlot(b2, b1.thkAxisIdx, lAxis, ovs[b1.thkAxisIdx], lMid, nextFlipped, extraD, extraG, rTool);
      if (ok1 || ok2) cutPairs++;
    }

    this.app.model.emit('change');
    const afterUndo = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo(flip ? 'Đảo hướng Khấu Âm Dương CNC' : 'Khấu Âm Dương CNC (3D Solid)', beforeUndo, afterUndo);

    this.app.setStatus(`✔ Đã ${flip ? 'đảo hướng & ' : ''}cắt Khấu Âm Dương 3D (khử dao Ø${this.cfg.khauToolDiaMm} chuẩn ZSU) cho ${cutPairs} cặp tấm Solid!`);
    return cutPairs;
  }

  /**
   * Đưa tấm ván dạng 'extruded' về hệ trục chuẩn hóa có axisN = chiều dày tấm (thkAxis)
   * để mọi phép cắt 2D CrossSection (Khấu Âm Dương / Chân Chó) đều giữ nguyên 100% 'extruded' sạch cho SketchUp & ABF Nesting!
   */
  _normalizeBoardToFaceExtrusion(board) {
    const s = board.solid;
    if (s.geomType !== 'extruded') return false;
    const thkAxis = board.thkAxisIdx;
    // Nếu axisN hiện tại đã trùng chiều dày tấm -> giữ nguyên hệ trục!
    if (Math.abs(s.axisN[thkAxis]) > 0.95) return true;

    // Nếu tấm được tạo kiểu box mặc định (origin = min, axisN = Z) nhưng là tấm đứng (thkAxis = X hoặc Y):
    // Kiểm tra xem profile có phải hình chữ nhật đơn giản không -> chuyển sang (axis1, axis2, thkAxis) chuẩn xác!
    const ax1 = board.axis1Idx;
    const ax2 = board.axis2Idx;
    const uVec = [0, 0, 0]; uVec[ax1] = 1;
    const vVec = [0, 0, 0]; vVec[ax2] = 1;
    let nVec = v3.cross(uVec, vVec);
    if (nVec[thkAxis] < 0) {
      vVec[ax2] = -1;
      nVec = v3.cross(uVec, vVec);
    }
    const min = board.min;
    const max = board.max;
    const origin = [0, 0, 0];
    origin[ax1] = min[ax1];
    origin[ax2] = vVec[ax2] > 0 ? min[ax2] : max[ax2];
    origin[thkAxis] = min[thkAxis];

    const w1 = max[ax1] - min[ax1];
    const w2 = max[ax2] - min[ax2];
    const thk = max[thkAxis] - min[thkAxis];

    s.origin = origin;
    s.axisU = uVec;
    s.axisV = vVec;
    s.axisN = nVec;
    s.profile = [[0, 0], [w1, 0], [w1, w2], [0, w2]];
    s.depth = thk;
    s.refreshBounds();
    return true;
  }

  _subtractCrossLapSlot(board, sideAxis, lAxis, sideOv, lMid, cutFromMin, extraD, extraG, rTool) {
    const sEntry = cutFromMin ? board.min[lAxis] - 2.0 : board.max[lAxis] + 2.0;
    const sBottom = cutFromMin ? (lMid + extraD) : (lMid - extraD);
    const slotDepth = Math.abs(sBottom - sEntry);
    if (slotDepth < 5.0) return false;

    const sideMid = (sideOv[0] + sideOv[1]) * 0.5;
    const halfW = (sideOv[1] - sideOv[0]) * 0.5 + extraG;
    const rEff = Math.min(rTool, halfW * 0.48);
    const entrySign = cutFromMin ? -1 : 1;
    const entryCoord = cutFromMin ? board.min[lAxis] : board.max[lAxis];
    const gapMin = sideMid - halfW;
    const gapMax = sideMid + halfW;

    // Dựng biên dạng 2D của dao cắt rãnh Khấu (u = hướng vào rãnh từ sEntry -> sBottom, v = hướng chiều rộng khe)
    // Cung khử dao ăn sâu vào đáy (+u), nằm gọn trong [-halfW, +halfW] chuẩn ZSU (8 đoạn mượt, không răng cưa)
    const pts2d = [];
    pts2d.push([0, -halfW]);
    pts2d.push([slotDepth, -halfW]);

    if (rEff > 0.4) {
      const segs = 8;
      // Cung khử dao góc 1: từ (slotDepth, -halfW) vòng sâu vào đáy -> (slotDepth, -halfW + 2*rEff)
      for (let k = 1; k <= segs; k++) {
        const ang = Math.PI - (Math.PI * k) / segs;
        pts2d.push([slotDepth + rEff * Math.sin(ang), (-halfW + rEff) + rEff * Math.cos(ang)]);
      }
      if (halfW - 2 * rEff > 0.15) {
        pts2d.push([slotDepth, halfW - 2 * rEff]);
      }
      // Cung khử dao góc 2: từ (slotDepth, halfW - 2*rEff) vòng sâu vào đáy -> (slotDepth, +halfW)
      for (let k = 1; k <= segs; k++) {
        const ang = Math.PI - (Math.PI * k) / segs;
        pts2d.push([slotDepth + rEff * Math.sin(ang), (halfW - rEff) + rEff * Math.cos(ang)]);
      }
    } else {
      pts2d.push([slotDepth, halfW]);
    }
    pts2d.push([0, halfW]);

    const uVec = [0, 0, 0]; uVec[lAxis] = cutFromMin ? 1 : -1;
    const vVec = [0, 0, 0]; vVec[sideAxis] = 1;
    const thkAxis = board.thkAxisIdx;

    // ƯU TIÊN 1: Cắt 2D CrossSection trên mặt phẳng tấm -> GIỮ NGUYÊN 'extruded' (add_face + pushpull chuẩn ZSU/ABF!)
    let cutSuccess = false;
    if (board.solid.geomType === 'extruded' && this._normalizeBoardToFaceExtrusion(board)) {
      const s = board.solid;
      // Đổi các đỉnh của dao cắt sang hệ tọa độ 2D (axisU, axisV) của tấm ván
      const cutterPolyLocal = pts2d.map(([cu, cv]) => {
        const wp = [0, 0, 0];
        wp[lAxis] = sEntry + uVec[lAxis] * cu;
        wp[sideAxis] = sideMid + vVec[sideAxis] * cv;
        wp[thkAxis] = s.origin[thkAxis];
        const rel = v3.sub(wp, s.origin);
        return [v3.dot(rel, s.axisU), v3.dot(rel, s.axisV)];
      });
      const newProfile = solidKernel.booleanPolygon2D('subtract', s.profile, [cutterPolyLocal]);
      if (newProfile && newProfile.length >= 3) {
        s.profile = newProfile;
        s.refreshBounds();
        cutSuccess = true;
      }
    }

    // DỰ PHÒNG: Nếu tấm đã là 'mesh' (từ phép Boolean 3D khác trước đó) thì cắt 3D WASM
    if (!cutSuccess) {
      // Bảo toàn các mặt tam giác Đỏ (chặn dán cạnh / vết khấu trước đó)
      const prevRedTris = [];
      if (board.solid.geomType === 'mesh' && board.solid.meshData && Array.isArray(board.solid.meshData.redTriFlags)) {
        const pPos = board.solid.meshData.positions;
        const pIdx = board.solid.meshData.indices;
        const pFlags = board.solid.meshData.redTriFlags;
        const pCnt = Math.floor(pIdx.length / 3);
        for (let t = 0; t < pCnt; t++) {
          if (pFlags[t] !== 1) continue;
          const a = pIdx[t * 3] * 3, b = pIdx[t * 3 + 1] * 3, d = pIdx[t * 3 + 2] * 3;
          prevRedTris.push([
            (pPos[a] + pPos[b] + pPos[d]) / 3,
            (pPos[a + 1] + pPos[b + 1] + pPos[d + 1]) / 3,
            (pPos[a + 2] + pPos[b + 2] + pPos[d + 2]) / 3,
          ]);
        }
      }

      const nVec = v3.cross(uVec, vVec);
      const nSign = nVec[thkAxis] >= 0 ? 1 : -1;
      const origin = [0, 0, 0];
      origin[lAxis] = sEntry;
      origin[sideAxis] = sideMid;
      origin[thkAxis] = nSign > 0 ? (board.min[thkAxis] - 2.0) : (board.max[thkAxis] + 2.0);
      const cutter = new SolidEntity({
        name: '_cutter_khau',
        origin,
        axisU: uVec,
        axisV: vVec,
        axisN: nVec,
        profile: pts2d,
        depth: board.thkMm + 4.0,
      });
      const res = solidKernel.booleanOp('subtract', board.solid, [cutter]);
      if (!res || res.empty || !res.meshData) return false;
      if (prevRedTris.length > 0) {
        const pos = res.meshData.positions;
        const idx = res.meshData.indices;
        const triCnt = Math.floor(idx.length / 3);
        const redFlags = new Array(triCnt).fill(0);
        for (let t = 0; t < triCnt; t++) {
          const i0 = idx[t * 3] * 3, i1 = idx[t * 3 + 1] * 3, i2 = idx[t * 3 + 2] * 3;
          const cx = (pos[i0] + pos[i1] + pos[i2]) / 3;
          const cy = (pos[i0 + 1] + pos[i1 + 1] + pos[i2 + 1]) / 3;
          const cz = (pos[i0 + 2] + pos[i1 + 2] + pos[i2 + 2]) / 3;
          for (const pr of prevRedTris) {
            if (Math.hypot(cx - pr[0], cy - pr[1], cz - pr[2]) < 2.0) {
              redFlags[t] = 1;
              break;
            }
          }
        }
        res.meshData.redTriFlags = redFlags;
      }
      board.solid.setMeshGeometry(res.meshData);
    }

    // 1. Lưu đầy đủ vùng rãnh Khấu (cncKhauSlots) để:
    //    - Viewport3D tô Đỏ trực tiếp toàn bộ thành rãnh + 2 cung trụ khử dao Ø5 (chuẩn ZSU!)
    //    - Tool Dán cạnh tự tách đôi chỉ hồng ở miệng rãnh, không bắc cầu qua khe
    const lLow = cutFromMin ? (entryCoord + 0.25) : (sBottom - rEff - 0.8);
    const lHigh = cutFromMin ? (sBottom + rEff + 0.8) : (entryCoord - 0.25);

    const slots = Array.isArray(board.solid.attributes.cncKhauSlots)
      ? [...board.solid.attributes.cncKhauSlots]
      : [];
    slots.push({
      entryAxis: lAxis,
      entrySign,
      sideAxis,
      thkAxis,
      gapMin: Number(gapMin.toFixed(2)),
      gapMax: Number(gapMax.toFixed(2)),
      lLow: Number(lLow.toFixed(2)),
      lHigh: Number(lHigh.toFixed(2)),
      slotWidthMm: Number((halfW * 2).toFixed(2)),
      slotDepthMm: Number(Math.abs(sBottom - entryCoord).toFixed(2)),
      rEff: Number(rEff.toFixed(2)),
      cutFromMin: !!cutFromMin,
      ratioSide: Number(((sideMid - board.min[sideAxis]) / Math.max(1, board.size[sideAxis])).toFixed(4)),
      distFromMinSide: Number((sideMid - board.min[sideAxis]).toFixed(2)),
      distFromMaxSide: Number((board.max[sideAxis] - sideMid).toFixed(2)),
      ratioDepth: Number((Math.abs(sBottom - entryCoord) / Math.max(1, board.size[lAxis])).toFixed(4)),
    });
    board.solid.attributes.cncKhauSlots = slots;

    // 2. Nếu cạnh ngoài đã dán chỉ hồng trước đó -> cắt tách đôi ngay tại khe rãnh!
    const bands = Array.isArray(board.solid.attributes.cncEdgeBands)
      ? [...board.solid.attributes.cncEdgeBands]
      : [];
    const entryNormal = [0, 0, 0];
    entryNormal[lAxis] = entrySign;

    for (let idx = bands.length - 1; idx >= 0; idx--) {
      const bnd = bands[idx];
      // Giữ nguyên các chặn dán cạnh Đỏ từ Khấu ván / Khử dao / Thủ công (chỉ tách đôi nếu rãnh cắt qua chính cạnh đó)
      if (v3.dot(bnd.normal, entryNormal) <= 0.92) continue;
      const bMin = bnd.center[sideAxis] - bnd.lenMm * 0.5;
      const bMax = bnd.center[sideAxis] + bnd.lenMm * 0.5;
      if (gapMax <= bMin + 0.5 || gapMin >= bMax - 0.5) continue;
      bands.splice(idx, 1);
      if (gapMin - bMin > 5.0) {
        const c1 = [...bnd.center];
        c1[sideAxis] = (bMin + gapMin) * 0.5;
        bands.push({ ...bnd, center: c1, lenMm: Number((gapMin - bMin).toFixed(1)) });
      }
      if (bMax - gapMax > 5.0) {
        const c2 = [...bnd.center];
        c2[sideAxis] = (gapMax + bMax) * 0.5;
        bands.push({ ...bnd, center: c2, lenMm: Number((bMax - gapMax).toFixed(1)) });
      }
    }

    board.solid.attributes.cncEdgeBands = bands;
    return true;
  }

  // =========================================================================
  // 7. HELPER CHO TƯƠNG TÁC 3D TRỰC TIẾP (GIAI ĐOẠN 2 — HOVER PREVIEW & CLICK)
  // =========================================================================
  analyzeSolid(solid) {
    return analyzeBoard(solid);
  }

  /**
   * Dò khoảng trống từ mặt tấm đang rê chuột tới tấm song song đối diện (Tool 1 — Chia ván 3D)
   */
  findDividePreviewForSolid(solid, hitNormal) {
    const b1 = analyzeBoard(solid);
    if (!b1 || !hitNormal) return null;
    const nAbs = [Math.abs(hitNormal[0]), Math.abs(hitNormal[1]), Math.abs(hitNormal[2])];
    const spanAxis = nAbs[0] >= nAbs[1] && nAbs[0] >= nAbs[2] ? 0 : (nAbs[1] >= nAbs[2] ? 1 : 2);
    if (spanAxis !== b1.thkAxisIdx) return null; // Phải rê vào mặt lớn của tấm ván
    const dirSign = hitNormal[spanAxis] >= 0 ? 1 : -1;

    const allBoards = getAllVisibleBoards(this.app);
    const otherAxes = [0, 1, 2].filter((k) => k !== spanAxis);
    let bestB2 = null;
    let bestDist = Infinity;

    for (const cand of allBoards) {
      if (cand.solid.id === b1.solid.id) continue;
      if (cand.thkAxisIdx !== spanAxis) continue;
      const dist = dirSign > 0
        ? (cand.min[spanAxis] - b1.max[spanAxis])
        : (b1.min[spanAxis] - cand.max[spanAxis]);
      if (dist < 40 || dist > 3000) continue;

      const ovA = rangeOverlap(b1.min[otherAxes[0]], b1.max[otherAxes[0]], cand.min[otherAxes[0]], cand.max[otherAxes[0]]);
      const ovB = rangeOverlap(b1.min[otherAxes[1]], b1.max[otherAxes[1]], cand.min[otherAxes[1]], cand.max[otherAxes[1]]);
      if (!ovA || !ovB || ovA[2] < 40 || ovB[2] < 40) continue;

      if (dist < bestDist) {
        bestDist = dist;
        bestB2 = cand;
      }
    }
    if (!bestB2) return null;

    const lo = dirSign > 0 ? b1 : bestB2;
    const hi = dirSign > 0 ? bestB2 : b1;
    const spanStart = lo.max[spanAxis];
    const spanEnd = hi.min[spanAxis];
    const clearSpan = spanEnd - spanStart;
    const N = Math.max(1, Math.min(12, Math.round(Number(this.cfg.divideCount) || 1)));
    const thk = Math.max(5, Number(this.cfg.panelThkMm) || 17.5);
    if (clearSpan <= N * thk + 10) return null;

    const ov0 = rangeOverlap(lo.min[otherAxes[0]], lo.max[otherAxes[0]], hi.min[otherAxes[0]], hi.max[otherAxes[0]]);
    const ov1 = rangeOverlap(lo.min[otherAxes[1]], lo.max[otherAxes[1]], hi.min[otherAxes[1]], hi.max[otherAxes[1]]);
    if (!ov0 || !ov1) return null;

    const recess = Math.max(0, Number(this.cfg.divideRecessFrontMm) || 0);
    const step = (clearSpan - N * thk) / (N + 1);
    const boxes = [];

    for (let i = 1; i <= N; i++) {
      const pMin = [0, 0, 0];
      const pMax = [0, 0, 0];
      const pos0 = spanStart + i * step + (i - 1) * thk;
      pMin[spanAxis] = pos0;
      pMax[spanAxis] = pos0 + thk;
      pMin[otherAxes[0]] = ov0[0];
      pMax[otherAxes[0]] = ov0[1];
      pMin[otherAxes[1]] = ov1[0];
      pMax[otherAxes[1]] = ov1[1];
      if (spanAxis !== 1 && recess > 0 && pMax[1] - pMin[1] > recess + 30) {
        pMin[1] += recess;
      }
      boxes.push({ min: pMin, max: pMax });
    }

    return {
      lo,
      hi,
      spanAxis,
      clearSpan,
      step,
      N,
      thk,
      boxes,
    };
  }

  /**
   * Tạo các tấm chia ván từ preview tương tác 3D (có Undo Ctrl+Z)
   */
  commitDividePreview(preview) {
    if (!preview || !preview.boxes || preview.boxes.length === 0) return 0;
    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    const isShelf = preview.spanAxis === 2;
    const baseName = isShelf ? 'Dot' : 'Hoi_Giua';
    const grpId = preview.lo.solid.groupId || preview.hi.solid.groupId || null;
    const grpName = preview.lo.solid.groupName || preview.hi.solid.groupName || null;
    const createdIds = [];

    preview.boxes.forEach((bx, idx) => {
      const s = new SolidEntity({
        name: `${baseName}_${idx + 1}`,
        groupId: grpId,
        groupName: grpName,
        kind: 'carcass',
        thicknessMm: preview.thk,
        materialKey: 'carcass',
        min: bx.min,
        max: bx.max,
      });
      this.app.model.addSolid(s, true);
      createdIds.push(s.id);
    });

    this.app.model.setSelection(createdIds);
    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo(`Chia ${preview.N} ${isShelf ? 'đợt ngang' : 'hồi đứng'}`, before, after);
    this.app.setStatus(`✔ Đã chia ${preview.N} ${isShelf ? 'đợt ngang' : 'hồi đứng'} (lọt lòng mỗi khoang = ${preview.step.toFixed(1)} mm).`);
    return createdIds.length;
  }

  /**
   * Dán / Chặn / Gỡ chỉ dán cạnh trực tiếp lên 1 cạnh mỏng duy nhất của tấm ván (Tool 2 tương tác 3D)
   */
  applySingleEdgeBand(solid, edgeNormal, thkMmOverride = null, hitPoint = null) {
    const b = analyzeBoard(solid);
    if (!b || !edgeNormal) return { ok: false, reason: 'invalid' };
    // Chặn tuyệt đối nếu click trực tiếp vào thành rãnh / góc khấu đã khóa Đỏ (lockedByKhau)
    if (hitPoint && Array.isArray(b.solid.attributes?.cncEdgeBands)) {
      for (const eb of b.solid.attributes.cncEdgeBands) {
        if (!eb || !eb.lockedByKhau || !eb.normal || !eb.center || !eb.uAxis) continue;
        if (v3.dot(eb.normal, edgeNormal) < 0.88) continue;
        const rel = v3.sub(hitPoint, eb.center);
        const distPlane = Math.abs(v3.dot(rel, eb.normal));
        const projU = Math.abs(v3.dot(rel, eb.uAxis));
        if (distPlane <= 2.0 && projU <= (Number(eb.lenMm) || 0) * 0.5 + 2.0) {
          this.app.setStatus('🔒 Mặt khấu này đã tự động Chặn dán cạnh (Đỏ) — không cho phép dán cạnh vào đây!');
          return { ok: false, reason: 'locked_khau' };
        }
      }
    }
    const nAbs = [Math.abs(edgeNormal[0]), Math.abs(edgeNormal[1]), Math.abs(edgeNormal[2])];
    const axis = nAbs[0] >= nAbs[1] && nAbs[0] >= nAbs[2] ? 0 : (nAbs[1] >= nAbs[2] ? 1 : 2);
    if (axis === b.thkAxisIdx) return { ok: false, reason: 'face_not_edge' };

    const sign = edgeNormal[axis] >= 0 ? 1 : -1;
    const normal = [0, 0, 0];
    normal[axis] = sign;
    const lenAxis = [0, 1, 2].find((k) => k !== axis && k !== b.thkAxisIdx);
    const thkMm = thkMmOverride != null ? Number(thkMmOverride) : (Number(this.cfg.edgeThkMm) || 1.0);
    const isBlock = thkMm < 0;
    const colorHex = isBlock ? '#e52521' : (thkMm <= 0.6 ? '#f472b6' : '#e170b5');

    const existing = Array.isArray(b.solid.attributes.cncEdgeBands)
      ? [...b.solid.attributes.cncEdgeBands]
      : [];

    const matching = existing.filter((e) => !e.lockedByKhau && v3.dot(e.normal, normal) > 0.92);
    if (matching.some((e) => e.lockedByChanCho)) {
      this.app.setStatus('🔒 Cạnh này đã khoét Mộng Chân Chó (khóa Chặn Đỏ) — không thể dán cạnh đè!');
      return { ok: false, reason: 'locked_chan_cho' };
    }

    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));

    // Nếu cạnh đã có đúng loại chỉ này -> click lại để gỡ nhanh (toggle)
    const sameAlready = matching.length > 0 && Math.abs(matching[0].thkMm - thkMm) < 0.05;
    for (let i = existing.length - 1; i >= 0; i--) {
      if (!existing[i].lockedByKhau && v3.dot(existing[i].normal, normal) > 0.92) {
        existing.splice(i, 1);
      }
    }

    if (!sameAlready) {
      const khauSlots = Array.isArray(b.solid.attributes.cncKhauSlots) ? b.solid.attributes.cncKhauSlots : [];
      let segments = [[b.min[lenAxis], b.max[lenAxis]]];
      for (const sl of khauSlots) {
        if (sl.entryAxis === axis && sl.entrySign === sign && sl.sideAxis === lenAxis) {
          const nextSegs = [];
          for (const [s0, s1] of segments) {
            if (sl.gapMax <= s0 + 0.5 || sl.gapMin >= s1 - 0.5) nextSegs.push([s0, s1]);
            else {
              if (sl.gapMin - s0 > 5.0) nextSegs.push([s0, sl.gapMin]);
              if (s1 - sl.gapMax > 5.0) nextSegs.push([sl.gapMax, s1]);
            }
          }
          segments = nextSegs;
        }
      }
      const uAxis = [0, 0, 0]; uAxis[lenAxis] = 1;
      const vAxis = [0, 0, 0]; vAxis[b.thkAxisIdx] = 1;
      for (const [s0, s1] of segments) {
        if (s1 - s0 < 5.0) continue;
        const center = [...b.center];
        center[axis] = sign > 0 ? b.max[axis] : b.min[axis];
        center[lenAxis] = (s0 + s1) * 0.5;
        existing.push({
          normal: [...normal],
          thkMm,
          colorHex,
          center,
          uAxis: [...uAxis],
          vAxis: [...vAxis],
          lenMm: Number((s1 - s0).toFixed(1)),
          widthMm: Number(b.thkMm.toFixed(1)),
        });
      }
    }

    b.solid.attributes.cncEdgeBands = existing;
    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo(sameAlready ? 'Gỡ dán cạnh' : (isBlock ? 'Chặn dán cạnh Đỏ' : `Dán cạnh ${thkMm}mm`), before, after);
    this.app.setStatus(
      sameAlready
        ? `✔ Đã gỡ chỉ trên cạnh [${b.solid.name}].`
        : `✔ Đã ${isBlock ? 'Chặn dán cạnh (Đỏ)' : `dán chỉ ${thkMm} mm`} lên cạnh [${b.solid.name}].`
    );
    return { ok: true, toggledOff: sameAlready };
  }

  /**
   * Tìm khớp vuông góc gần điểm rê chuột nhất cho Tool 3 (Cam-Chốt) & Tool 4 (Chân Chó)
   */
  findJointNearPoint(solid, worldPt, forChanCho = false) {
    const b = analyzeBoard(solid);
    if (!b) return null;
    const allBoards = getAllVisibleBoards(this.app);
    const joints = this._findButtJoints([b], allBoards, forChanCho
      ? { skipDoors: true, skipDrawers: true, plinthBottomOnly: false }
      : {});
    if (joints.length === 0) return null;

    let best = joints[0];
    let bestD = Infinity;
    for (const j of joints) {
      const d = worldPt ? v3.dist(worldPt, j.mid) : 0;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    return best;
  }

  /**
   * Tính danh sách tọa độ Preview Cam-Chốt cho 1 khớp duy nhất (Tool 3 tương tác 3D)
   */
  previewCamChotForJoint(j, flipFace = false) {
    if (!j) return null;
    const positions = this._computePositions(
      j.lenMm,
      this.cfg.camMarginMm,
      this.cfg.camMaxSpacingMm,
      this.cfg.camFixedCount,
      this.cfg.camCount
    );
    let camFn = this._chooseCamFaceNormal(j.pa, j.mid);
    if (flipFace) camFn = [-camFn[0], -camFn[1], -camFn[2]];
    const paHalf = j.pa.thkMm * 0.5;
    const cams = [];
    const chots = [];
    for (const s of positions) {
      const ptOnEdge = v3.add(j.pStart, v3.scale(j.dirL, s));
      const camCenter = v3.add(
        v3.add(ptOnEdge, v3.scale(j.intoA, this.cfg.camSetbackMm)),
        v3.scale(camFn, paHalf)
      );
      cams.push({ center: camCenter, normal: camFn, diaMm: this.cfg.camDiaMm });
      const chotCenter = [...ptOnEdge];
      chotCenter[j.edAxis] = j.coordB;
      chots.push({ center: chotCenter, normal: j.intoA, diaMm: this.cfg.chotDiaMm });
    }
    return { joint: j, camFn, cams, chots };
  }

  /**
   * Đặt Cam & Chốt cho đúng 1 khớp duy nhất (Tool 3 click trực tiếp)
   */
  applyCamChotSingleJoint(j, flipFace = false) {
    if (!j) return 0;
    const prev = this.previewCamChotForJoint(j, flipFace);
    if (!prev) return 0;
    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    const paHoles = (j.pa.solid.attributes.cncHoles || []).filter((h) => h.jointKey !== j.key);
    const pbHoles = (j.pb.solid.attributes.cncHoles || []).filter((h) => h.jointKey !== j.key);

    for (const c of prev.cams) {
      paHoles.push({
        type: 'cam',
        tag: `ABF_CAM_D${Math.round(this.cfg.camDiaMm)}`,
        center: c.center.map((v) => Number(v.toFixed(2))),
        normal: c.normal,
        diaMm: this.cfg.camDiaMm,
        jointKey: j.key,
      });
    }
    for (const d of prev.chots) {
      pbHoles.push({
        type: 'chot',
        tag: `ABF_CHOT_D${Math.round(this.cfg.chotDiaMm)}`,
        center: d.center.map((v) => Number(v.toFixed(2))),
        normal: d.normal,
        diaMm: this.cfg.chotDiaMm,
        jointKey: j.key,
      });
    }
    j.pa.solid.attributes.cncHoles = paHoles;
    j.pb.solid.attributes.cncHoles = pbHoles;

    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo(`Đặt Cam & Chốt (${j.pa.solid.name} → ${j.pb.solid.name})`, before, after);
    this.app.setStatus(`✔ Đã đặt ${prev.cams.length} bộ Cam D${this.cfg.camDiaMm} + Chốt D${this.cfg.chotDiaMm} trên khớp [${j.pa.solid.name} ↔ ${j.pb.solid.name}].`);
    return prev.cams.length;
  }

  /**
   * Tính Preview Mộng Chân Chó cho 1 khớp duy nhất (Tool 4 tương tác 3D)
   */
  previewChanChoForJoint(j) {
    if (!j) return null;
    const positions = this._computePositions(j.lenMm, this.cfg.ccMarginMm, 320, true, this.cfg.ccCount);
    const tenons = [];
    for (const s of positions) {
      const ptOnEdge = v3.add(j.pStart, v3.scale(j.dirL, s));
      const center = [...ptOnEdge];
      center[j.edAxis] = j.coordB;
      tenons.push({ center, lenMm: this.cfg.ccLenMm, thkMm: j.pa.thkMm, uAxis: j.dirL, vAxis: j.pa.thkVec, normal: j.intoA });
    }
    return { joint: j, tenons };
  }

  /**
   * Tạo Mộng Chân Chó 3D cho ĐÚNG 1 khớp duy nhất nơi người dùng vừa click (TUYỆT ĐỐI không tự đánh lan sang các khớp khác!)
   */
  async applyChanChoSingleJoint(j) {
    if (!j) return 0;
    return await this.createChanChoSelection([j]);
  }

  /**
   * Tìm cặp tấm cắt xuyên vuông góc liên quan tới tấm đang rê chuột (Tool 5 tương tác 3D)
   */
  findCrossPairNearPoint(solid, worldPt) {
    const b1 = analyzeBoard(solid);
    if (!b1) return null;
    const allBoards = getAllVisibleBoards(this.app);
    let best = null;
    let bestDist = Infinity;

    for (const b2 of allBoards) {
      if (b2.solid.id === b1.solid.id) continue;
      if (b1.thkAxisIdx === b2.thkAxisIdx) continue;
      const ov0 = rangeOverlap(b1.min[0], b1.max[0], b2.min[0], b2.max[0]);
      const ov1 = rangeOverlap(b1.min[1], b1.max[1], b2.min[1], b2.max[1]);
      const ov2 = rangeOverlap(b1.min[2], b1.max[2], b2.min[2], b2.max[2]);
      if (!ov0 || !ov1 || !ov2) continue;

      const ovs = [ov0, ov1, ov2];
      const lAxis = [0, 1, 2].find((k) => k !== b1.thkAxisIdx && k !== b2.thkAxisIdx);
      if (ovs[b1.thkAxisIdx][2] < b1.thkMm * 0.6) continue;
      if (ovs[b2.thkAxisIdx][2] < b2.thkMm * 0.6) continue;
      if (ovs[lAxis][2] < 20.0) continue;

      const mid = [(ov0[0] + ov0[1]) * 0.5, (ov1[0] + ov1[1]) * 0.5, (ov2[0] + ov2[1]) * 0.5];
      const d = worldPt ? v3.dist(worldPt, mid) : 0;
      if (d < bestDist) {
        bestDist = d;
        best = { b1, b2, lAxis, ovs, mid };
      }
    }
    return best;
  }

  /**
   * Cắt Khấu Âm Dương 3D cho đúng 1 cặp tấm đang rê chuột (Tool 5 click trực tiếp)
   */
  async applyKhauSinglePair(pair, flipped = false) {
    if (!pair) return 0;
    this.cfg.khauFlipped = flipped;
    const prevSel = this.app.model.getSelectedIds();
    this.app.model.setSelection([pair.b1.solid.id, pair.b2.solid.id]);
    const res = await this.cutKhauAmDuongSelection(false);
    this.app.model.setSelection(prevSel);
    return res;
  }

  // =========================================================================
  // 8. HỆ THỐNG CÀI ĐẶT MẪU LƯU VĨNH VIỄN (BÀO RÃNH • CAM-CHỐT • CHÂN CHÓ)
  //    & TOOL 6 — BÀO RÃNH CNC ĐÓNG TAG 2D LÊN MẶT VÁN (CHUẨN ABF/ZSU)
  // =========================================================================
  async _loadPersistedPresets() {
    try {
      let saved = null;
      if (window.miniDrawDesktop && typeof window.miniDrawDesktop.loadPresets === 'function') {
        saved = await window.miniDrawDesktop.loadPresets();
      }
      if (!saved) {
        const raw = window.localStorage.getItem('minidraw_cnc_presets_v1');
        if (raw) saved = JSON.parse(raw);
      }
      if (saved && typeof saved === 'object') {
        for (const cat of ['groove', 'cam', 'chancho']) {
          if (Array.isArray(saved[cat]) && saved[cat].length > 0) {
            this.cfg.presets[cat] = saved[cat];
          }
        }
        if (saved.activeIds) {
          if (saved.activeIds.groove) this.cfg.groovePresetId = saved.activeIds.groove;
          if (saved.activeIds.cam) this.cfg.camPresetId = saved.activeIds.cam;
          if (saved.activeIds.chancho) this.cfg.chanchoPresetId = saved.activeIds.chancho;
        }
        this.applyPreset('groove', this.cfg.groovePresetId);
        this.applyPreset('cam', this.cfg.camPresetId);
        this.applyPreset('chancho', this.cfg.chanchoPresetId);
        if (this.app.sxUi) this.app.sxUi.refreshPanel();
      }
    } catch (_err) {
      // Bỏ qua nếu chưa có file presets
    }
  }

  async persistPresets() {
    const payload = {
      groove: this.cfg.presets.groove,
      cam: this.cfg.presets.cam,
      chancho: this.cfg.presets.chancho,
      activeIds: {
        groove: this.cfg.groovePresetId,
        cam: this.cfg.camPresetId,
        chancho: this.cfg.chanchoPresetId,
      },
    };
    try {
      window.localStorage.setItem('minidraw_cnc_presets_v1', JSON.stringify(payload));
    } catch (_err) {}
    if (window.miniDrawDesktop && typeof window.miniDrawDesktop.savePresets === 'function') {
      await window.miniDrawDesktop.savePresets(payload);
    }
  }

  getActivePresetId(cat) {
    if (cat === 'groove') return this.cfg.groovePresetId;
    if (cat === 'cam') return this.cfg.camPresetId;
    if (cat === 'chancho') return this.cfg.chanchoPresetId;
    return null;
  }

  applyPreset(cat, presetId) {
    const list = this.cfg.presets[cat] || [];
    const p = list.find((it) => it.id === presetId) || list[0];
    if (!p) return false;
    if (cat === 'groove') {
      this.cfg.groovePresetId = p.id;
      this.cfg.grooveDisplayName = p.label || p.id;
      this.cfg.grooveInstance = p.instance || `ABF_${p.id}`;
      this.cfg.grooveLayer = p.layer || `ABF_${p.id}`;
      this.cfg.grooveWidthMm = Number(p.widthMm) || 18;
      this.cfg.grooveOffsetEdgeMm = Number(p.offsetEdgeMm) || 0;
      this.cfg.grooveTrimFrontMm = Number(p.trimFrontMm != null ? p.trimFrontMm : (p.trimStartMm || 0));
      this.cfg.grooveTrimBackMm = Number(p.trimBackMm != null ? p.trimBackMm : (p.trimEndMm || 0));
      this.cfg.grooveCount = Number(p.count) || 1;
      this.cfg.grooveFixedLen = !!p.fixedLen;
      this.cfg.grooveFixedLenMm = Number(p.fixedLenMm) || 400;
      this.cfg.grooveLedSim = !!p.ledSim;
      this.cfg.grooveShowDim = p.showDim !== false;
    } else if (cat === 'cam') {
      this.cfg.camPresetId = p.id;
      this.cfg.camDiaMm = Number(p.camDiaMm) || 16;
      this.cfg.camSetbackMm = Number(p.camSetbackMm) || 34;
      this.cfg.chotDiaMm = Number(p.chotDiaMm) || 5;
      this.cfg.camMarginMm = Number(p.camMarginMm) || 50;
      this.cfg.camMaxSpacingMm = Number(p.camMaxSpacingMm) || 320;
      this.cfg.camFixedCount = !!p.camFixedCount;
      this.cfg.camCount = Number(p.camCount) || 2;
      this.cfg.camHideFromCamera = p.camHideFromCamera !== false;
      this.cfg.camPlinthBottomOnly = p.camPlinthBottomOnly !== false;
      this.cfg.camSkipDrawers = p.camSkipDrawers !== false;
      this.cfg.camSkipDoors = p.camSkipDoors !== false;
    } else if (cat === 'chancho') {
      this.cfg.chanchoPresetId = p.id;
      this.cfg.ccCount = Number(p.ccCount) || 2;
      this.cfg.ccMarginMm = Number(p.ccMarginMm) || 50;
      this.cfg.ccLenMm = Number(p.ccLenMm) || 40;
      this.cfg.ccDepthMm = Number(p.ccDepthMm) || 11;
      this.cfg.ccDogboneDiaMm = Number(p.ccDogboneDiaMm) || 5;
    }
    this.persistPresets();
    return true;
  }

  _buildPresetSnapshot(cat, id, label) {
    if (cat === 'groove') {
      return {
        id,
        label,
        instance: this.cfg.grooveInstance,
        layer: this.cfg.grooveLayer,
        widthMm: this.cfg.grooveWidthMm,
        offsetEdgeMm: this.cfg.grooveOffsetEdgeMm,
        trimFrontMm: this.cfg.grooveTrimFrontMm,
        trimBackMm: this.cfg.grooveTrimBackMm,
        count: this.cfg.grooveCount,
        fixedLen: this.cfg.grooveFixedLen,
        fixedLenMm: this.cfg.grooveFixedLenMm,
        ledSim: this.cfg.grooveLedSim,
        showDim: this.cfg.grooveShowDim,
      };
    }
    if (cat === 'cam') {
      return {
        id,
        label,
        camDiaMm: this.cfg.camDiaMm,
        camSetbackMm: this.cfg.camSetbackMm,
        chotDiaMm: this.cfg.chotDiaMm,
        camMarginMm: this.cfg.camMarginMm,
        camMaxSpacingMm: this.cfg.camMaxSpacingMm,
        camFixedCount: this.cfg.camFixedCount,
        camCount: this.cfg.camCount,
        camHideFromCamera: this.cfg.camHideFromCamera,
        camPlinthBottomOnly: this.cfg.camPlinthBottomOnly,
        camSkipDrawers: this.cfg.camSkipDrawers,
        camSkipDoors: this.cfg.camSkipDoors,
      };
    }
    return {
      id,
      label,
      ccCount: this.cfg.ccCount,
      ccMarginMm: this.cfg.ccMarginMm,
      ccLenMm: this.cfg.ccLenMm,
      ccDepthMm: this.cfg.ccDepthMm,
      ccDogboneDiaMm: this.cfg.ccDogboneDiaMm,
    };
  }

  addPreset(cat, rawName) {
    const label = String(rawName || '').trim();
    if (!label) return null;
    const id = label.replace(/\s+/g, '_');
    const list = this.cfg.presets[cat] || [];
    const existingIdx = list.findIndex((p) => p.id === id);
    const snap = this._buildPresetSnapshot(cat, id, label);
    if (existingIdx >= 0) list[existingIdx] = snap;
    else list.push(snap);
    this.cfg.presets[cat] = list;
    this.applyPreset(cat, id);
    this.app.setStatus(`✔ Đã thêm & lưu vĩnh viễn mẫu "${label}".`);
    return snap;
  }

  saveCurrentPreset(cat, newLabel = null) {
    const curId = this.getActivePresetId(cat);
    const list = this.cfg.presets[cat] || [];
    const idx = list.findIndex((p) => p.id === curId);
    if (idx < 0) return false;
    const label = (newLabel && String(newLabel).trim()) || list[idx].label || curId;
    list[idx] = this._buildPresetSnapshot(cat, curId, label);
    this.persistPresets();
    this.app.setStatus(`✔ Đã cập nhật & lưu vĩnh viễn mẫu "${label}".`);
    return true;
  }

  deletePreset(cat, presetId) {
    const list = this.cfg.presets[cat] || [];
    if (list.length <= 1) {
      this.app.setStatus('Cần giữ lại ít nhất 1 mẫu mặc định.');
      return false;
    }
    const nextList = list.filter((p) => p.id !== presetId);
    this.cfg.presets[cat] = nextList;
    this.applyPreset(cat, nextList[0].id);
    this.app.setStatus(`✔ Đã xóa mẫu "${presetId}".`);
    return true;
  }

  /**
   * Tính danh sách rãnh Preview trên mặt lớn của 1 tấm ván tại điểm rê chuột (bám theo mép gần nhất, Tab xoay hướng)
   */
  computeGroovePreview(solid, hitPoint, hitNormal, swapDir = false) {
    let b = analyzeBoard(solid);
    if (!b || !hitPoint || !hitNormal) return null;
    // Nếu tấm có mộng dương Chân Chó đùn ra ngoài (11mm) -> lấy kích thước thân ván thực từ _chanChoBackup
    // để Cách trước = -3 / Cách sau = -3 chỉ lồi ra ĐÚNG 3.0 mm tính từ mép ván thật (không cộng nhầm 11mm mộng!)
    if (solid.attributes && solid.attributes._chanChoBackup) {
      const bkBoard = analyzeBoard(new SolidEntity(solid.attributes._chanChoBackup));
      if (bkBoard) b = { ...bkBoard, solid };
    }
    if (b.thkMm < (Number(this.cfg.grooveMinThkMm) || 0)) return null;

    const nAbs = [Math.abs(hitNormal[0]), Math.abs(hitNormal[1]), Math.abs(hitNormal[2])];
    const faceAxis = nAbs[0] >= nAbs[1] && nAbs[0] >= nAbs[2] ? 0 : (nAbs[1] >= nAbs[2] ? 1 : 2);
    if (faceAxis !== b.thkAxisIdx) return null;
    const faceSign = hitNormal[faceAxis] >= 0 ? 1 : -1;
    const faceNormal = [0, 0, 0];
    faceNormal[faceAxis] = faceSign;
    const faceCoord = faceSign > 0 ? b.max[faceAxis] : b.min[faceAxis];

    const axA = b.axis1Idx;
    const axB = b.axis2Idx;
    const dists = [
      { edgeAxis: axA, edgeSign: -1, d: Math.abs(hitPoint[axA] - b.min[axA]) },
      { edgeAxis: axA, edgeSign:  1, d: Math.abs(b.max[axA] - hitPoint[axA]) },
      { edgeAxis: axB, edgeSign: -1, d: Math.abs(hitPoint[axB] - b.min[axB]) },
      { edgeAxis: axB, edgeSign:  1, d: Math.abs(b.max[axB] - hitPoint[axB]) },
    ].sort((x, y) => x.d - y.d);

    let chosen = dists[0];
    if (swapDir) {
      const alt = dists.find((it) => it.edgeAxis !== chosen.edgeAxis);
      if (alt) chosen = alt;
    }

    const offsetAxis = chosen.edgeAxis;
    const runAxis = offsetAxis === axA ? axB : axA;
    const edgeSpan = b.size[runAxis];
    if (edgeSpan < (Number(this.cfg.grooveMinEdgeMm) || 50)) return null;

    const widthMm = Math.max(1.5, Number(this.cfg.grooveWidthMm) || 18);
    const count = Math.max(1, Math.min(10, Math.round(Number(this.cfg.grooveCount) || 1)));
    const offsetEdge = Math.max(0, Number(this.cfg.grooveOffsetEdgeMm) || 0);
    const trimFront = Number(this.cfg.grooveTrimFrontMm) || 0;
    const trimBack = Number(this.cfg.grooveTrimBackMm) || 0;
    const fixedLen = !!this.cfg.grooveFixedLen;
    const fixedLenMm = Math.max(20, Number(this.cfg.grooveFixedLenMm) || 400);

    let runStart = b.min[runAxis] + trimFront;
    let runEnd = b.max[runAxis] - trimBack;
    if (fixedLen) {
      const midR = (b.min[runAxis] + b.max[runAxis]) * 0.5;
      runStart = midR - fixedLenMm * 0.5;
      runEnd = midR + fixedLenMm * 0.5;
    }
    const lenMm = Math.max(10, runEnd - runStart);
    const runCenter = (runStart + runEnd) * 0.5;

    const uAxis = [0, 0, 0]; uAxis[runAxis] = 1;
    const vAxis = [0, 0, 0]; vAxis[offsetAxis] = 1;
    const items = [];

    for (let i = 0; i < count; i++) {
      let offCenter;
      if (count === 1) {
        offCenter = chosen.edgeSign < 0
          ? (b.min[offsetAxis] + offsetEdge + widthMm * 0.5)
          : (b.max[offsetAxis] - offsetEdge - widthMm * 0.5);
      } else {
        const usableStart = b.min[offsetAxis] + offsetEdge + widthMm * 0.5;
        const usableEnd = b.max[offsetAxis] - offsetEdge - widthMm * 0.5;
        const t = count > 1 ? i / (count - 1) : 0.5;
        offCenter = usableStart + (usableEnd - usableStart) * t;
      }
      offCenter = Math.max(b.min[offsetAxis] + widthMm * 0.5, Math.min(b.max[offsetAxis] - widthMm * 0.5, offCenter));

      const center = [0, 0, 0];
      center[faceAxis] = faceCoord;
      center[runAxis] = runCenter;
      center[offsetAxis] = offCenter;

      items.push({
        id: `grv_${Date.now()}_${i}`,
        name: this.cfg.grooveDisplayName || this.cfg.groovePresetId || 'Ranh_CNC',
        layer: this.cfg.grooveLayer || 'ABF_RANH',
        instance: this.cfg.grooveInstance || 'ABF_RANH',
        center: center.map((v) => Number(v.toFixed(2))),
        normal: [...faceNormal],
        uAxis: [...uAxis],
        vAxis: [...vAxis],
        lenMm: Number(lenMm.toFixed(1)),
        widthMm: Number(widthMm.toFixed(1)),
        ledSim: !!this.cfg.grooveLedSim,
        showDim: this.cfg.grooveShowDim !== false,
      });
    }

    return { board: b, items };
  }

  /**
   * Đóng mặt Tag rãnh 2D trực tiếp lên bề mặt tấm ván (giữ nguyên khối ván 6 mặt chuẩn ABF/N2G/Aspire + tự đăng ký Tag!)
   */
  async commitGroovePreview(preview) {
    if (!preview || !preview.board || !preview.items || preview.items.length === 0) return 0;
    const solid = preview.board.solid;
    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));

    if (!solid.attributes) solid.attributes = {};
    const existing = Array.isArray(solid.attributes.cncGrooves) ? [...solid.attributes.cncGrooves] : [];
    for (const g of preview.items) {
      existing.push(g);
      // Tự đăng ký Tag (Layer) rãnh vào bảng Tags của dự án (như ABF_RANH_LED18MM)
      if (g.layer && this.app.model && this.app.model.tags && !this.app.model.tags.has(g.layer)) {
        this.app.model.tags.set(g.layer, true);
      }
    }
    solid.attributes.cncGrooves = existing;

    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo(`Đóng rãnh ${preview.items[0].layer}`, before, after);
    this.app.setStatus(`✔ Đã đóng ${preview.items.length} rãnh Tag [${preview.items[0].layer}] (${preview.items[0].lenMm} × ${preview.items[0].widthMm} mm) lên mặt [${solid.name}].`);
    return preview.items.length;
  }

  /**
   * Xóa toàn bộ rãnh Tag trên các tấm đang chọn
   */
  clearGroovesSelection() {
    const selBoards = getSelectedBoards(this.app);
    if (selBoards.length === 0) {
      this.app.setStatus('Chưa chọn tấm nào để xóa rãnh.');
      return 0;
    }
    const before = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    let removed = 0;
    for (const b of selBoards) {
      const attrs = b.solid.attributes || {};
      if (Array.isArray(attrs.cncGrooves) && attrs.cncGrooves.length > 0) {
        removed += attrs.cncGrooves.length;
        delete attrs.cncGrooves;
      }
    }
    this.app.model.emit('change');
    const after = JSON.parse(JSON.stringify(this.app.model.toJSON()));
    this._recordUndo('Xóa rãnh CNC vùng chọn', before, after);
    this.app.setStatus(`✔ Đã xóa ${removed} rãnh Tag trên vùng đã chọn.`);
    return removed;
  }

  // =========================================================================
  // 9. TÁI TẠO HÌNH HỌC CNC KHÔNG BIẾN DẠNG SAU KHI SCALE (PARAMETRIC CNC SCALE)
  // =========================================================================
  rebuildParametricCncAfterScale(solid) {
    if (!solid || !solid.attributes || !solidKernel.isReady()) return false;
    const attrs = solid.attributes;
    const hasTenon = Array.isArray(attrs.chanChoSpecs) && attrs.chanChoSpecs.length > 0 && attrs._chanChoBackup;
    const hasKhau = Array.isArray(attrs.cncKhauSlots) && attrs.cncKhauSlots.length > 0 && attrs._khauBackup;
    if (!hasTenon && !hasKhau) return false;

    // 1. Lấy lại hình hộp phẳng gốc ĐÃ SCALE theo đúng kích thước mới (không bị kéo méo mộng/rãnh)
    const baseSnap = JSON.parse(JSON.stringify(hasTenon ? attrs._chanChoBackup : attrs._khauBackup));
    const baseSolid = new SolidEntity(baseSnap);
    solid.geomType = baseSolid.geomType;
    solid.origin = [...baseSolid.origin];
    solid.axisU = [...baseSolid.axisU];
    solid.axisV = [...baseSolid.axisV];
    solid.axisN = [...baseSolid.axisN];
    solid.profile = baseSolid.profile.map((p) => [p[0], p[1]]);
    solid.depth = baseSolid.depth;
    solid.meshData = null;
    solid.refreshBounds();

    const board = analyzeBoard(solid);
    if (!board || !this._normalizeBoardToFaceExtrusion(board)) return false;

    // 2. Tái tạo toàn bộ Mộng Dương Chân Chó với đúng kích thước 40×11mm + khử dao Ø5 chuẩn (KHÔNG méo!)
    if (hasTenon) {
      for (const sp of attrs.chanChoSpecs) {
        const spanLen = board.max[sp.spanAxis] - board.min[sp.spanAxis];
        const positions = this._computePositions(spanLen, sp.marginMm || 50, 320, true, sp.count || 2);
        const halfLen = (Number(sp.lenMm) || 40) * 0.5;
        const tenonDepth = Math.max(4, Number(sp.depthMm) || 11);
        const rDb = (Number(sp.dogboneDiaMm) || 5) * 0.5;
        const useDogbone = rDb > 0.5 && tenonDepth > rDb * 2.15 && halfLen > rDb + 1.5;

        const tenonProfile = [];
        if (!useDogbone) {
          tenonProfile.push([-halfLen, -1.0], [halfLen, -1.0], [halfLen, tenonDepth], [-halfLen, tenonDepth]);
        } else {
          const yClear = 0.08;
          const cy = yClear + rDb;
          const arcSegs = 6;
          tenonProfile.push([-halfLen, -1.0], [halfLen, -1.0], [halfLen, yClear]);
          for (let k = 1; k < arcSegs; k++) {
            const a = -Math.PI * 0.5 + (Math.PI * k) / arcSegs;
            tenonProfile.push([halfLen - Math.cos(a) * rDb, cy + Math.sin(a) * rDb]);
          }
          tenonProfile.push([halfLen, yClear + 2 * rDb], [halfLen, tenonDepth], [-halfLen, tenonDepth], [-halfLen, yClear + 2 * rDb]);
          for (let k = 1; k < arcSegs; k++) {
            const a = Math.PI * 0.5 - (Math.PI * k) / arcSegs;
            tenonProfile.push([-halfLen + Math.cos(a) * rDb, cy + Math.sin(a) * rDb]);
          }
          tenonProfile.push([-halfLen, yClear]);
        }

        const uVec = [0, 0, 0]; uVec[sp.spanAxis] = 1;
        const vVec = [0, 0, 0]; vVec[sp.edgeAxis] = sp.edgeSign;
        const edgeCoord = sp.edgeSign > 0 ? board.max[sp.edgeAxis] : board.min[sp.edgeAxis];
        const polys = [];
        for (const sPos of positions) {
          const ptOnEdge = [board.center[0], board.center[1], board.center[2]];
          ptOnEdge[sp.edgeAxis] = edgeCoord;
          ptOnEdge[sp.spanAxis] = board.min[sp.spanAxis] + sPos;
          polys.push(tenonProfile.map(([tu, tv]) => {
            const wp = v3.add(v3.add(ptOnEdge, v3.scale(uVec, tu)), v3.scale(vVec, tv));
            const rel = v3.sub(wp, solid.origin);
            return [v3.dot(rel, solid.axisU), v3.dot(rel, solid.axisV)];
          }));
        }
        const merged = solidKernel.booleanPolygon2D('union', solid.profile, polys);
        if (merged && merged.length >= 3) {
          solid.profile = merged;
          solid.refreshBounds();
        }
      }
    }

    // 3. Tái tạo toàn bộ Rãnh Khấu Âm Dương với đúng bề rộng khe gốc (VD: 17.5mm) + cung khử dao Ø5 tròn trịa!
    if (hasKhau) {
      const oldSlots = JSON.parse(JSON.stringify(attrs.cncKhauSlots));
      attrs.cncKhauSlots = [];
      const freshBoard = analyzeBoard(solid);
      for (const sl of oldSlots) {
        const halfW = (Number(sl.slotWidthMm) || 17.5) * 0.5;
        const sideSpan = freshBoard.size[sl.sideAxis];
        const sideMid = freshBoard.min[sl.sideAxis] + (sl.ratioSide != null ? sl.ratioSide * sideSpan : sideSpan * 0.5);
        const lSpan = freshBoard.size[sl.entryAxis];
        const depthMm = sl.ratioDepth != null ? sl.ratioDepth * lSpan : (Number(sl.slotDepthMm) || lSpan * 0.5);
        const lMid = sl.cutFromMin
          ? (freshBoard.min[sl.entryAxis] + depthMm)
          : (freshBoard.max[sl.entryAxis] - depthMm);
        const rTool = Number(sl.rEff) || (Number(this.cfg.khauToolDiaMm) || 5.0) * 0.5;
        this._subtractCrossLapSlot(
          freshBoard,
          sl.sideAxis,
          sl.entryAxis,
          [sideMid - halfW, sideMid + halfW],
          lMid,
          !!sl.cutFromMin,
          0,
          0,
          rTool
        );
      }
    }

    solid.refreshBounds();
    return true;
  }

  // =========================================================================
  // 10. ĐỒNG BỘ LIÊN KẾT ĐỐI ỨNG (CAM ↔ CHỐT & MỘNG DƯƠNG ↔ MỘNG ÂM CHÂN CHÓ)
  //     KHI SCALE HOẶC MOVE TẤM VÁN:
  //     - Nếu vẫn tiếp xúc tấm đối tác -> Lỗ Chốt D5 & Mộng âm ABF_CHAN_CHO tự chạy theo 100%!
  //     - Nếu đã kéo tách rời khỏi tấm đối tác -> Tự động dọn sạch cả 2 bên (không bỏ lại đồ thừa)!
  // =========================================================================
  syncPartnerJointsForSolids(movedSolids) {
    if (!Array.isArray(movedSolids) || movedSolids.length === 0) return [];
    const affectedIds = new Set();
    const movedIds = new Set(movedSolids.map((s) => s.id));
    const allSolids = Array.from(this.app.model.solids.values());

    // Tìm tất cả jointKey liên quan đến các tấm vừa di chuyển/scale
    const touchedJointKeys = new Set();
    for (const s of movedSolids) {
      const a = s.attributes || {};
      if (Array.isArray(a.cncHoles)) a.cncHoles.forEach((h) => h?.jointKey && touchedJointKeys.add(h.jointKey));
      if (Array.isArray(a.cncMortises)) a.cncMortises.forEach((m) => m?.jointKey && touchedJointKeys.add(m.jointKey));
      if (Array.isArray(a.chanChoSpecs)) a.chanChoSpecs.forEach((sp) => sp?.jointKey && touchedJointKeys.add(sp.jointKey));
    }
    if (touchedJointKeys.size === 0) return [];

    // Với mỗi jointKey, tìm cặp tấm (panelA, panelB) tham gia khớp đó
    for (const jKey of touchedJointKeys) {
      const members = allSolids.filter((s) => {
        const a = s.attributes || {};
        return (
          (Array.isArray(a.cncHoles) && a.cncHoles.some((h) => h.jointKey === jKey)) ||
          (Array.isArray(a.cncMortises) && a.cncMortises.some((m) => m.jointKey === jKey)) ||
          (Array.isArray(a.chanChoSpecs) && a.chanChoSpecs.some((sp) => sp.jointKey === jKey))
        );
      });
      if (members.length < 2) continue;

      const s1 = members[0];
      const s2 = members[1];
      const b1 = analyzeBoard(s1);
      const b2 = analyzeBoard(s2);
      if (!b1 || !b2) continue;

      // Tìm khớp vuông góc hiện tại giữa s1 và s2 (kiểm tra còn tiếp xúc không)
      // Lưu ý: nếu tấm có mộng dương Chân Chó thì dùng bản gốc _chanChoBackup để đo mép chạm chính xác!
      const boardForContact = (solid) => {
        if (solid.attributes && solid.attributes._chanChoBackup) {
          return analyzeBoard(new SolidEntity(solid.attributes._chanChoBackup));
        }
        return analyzeBoard(solid);
      };
      const cb1 = boardForContact(s1);
      const cb2 = boardForContact(s2);
      const liveJoints = (cb1 && cb2)
        ? this._findButtJoints([cb1, cb2], [cb1, cb2], { skipDoors: false, skipDrawers: false, plinthBottomOnly: false })
        : [];

      // Xác định đâu là tấm A (nhận Cam / đùn mộng dương) và đâu là tấm B (nhận Chốt D5 / mộng âm)
      const s1IsPa =
        (Array.isArray(s1.attributes?.cncHoles) && s1.attributes.cncHoles.some((h) => h.jointKey === jKey && h.type === 'cam')) ||
        (Array.isArray(s1.attributes?.chanChoSpecs) && s1.attributes.chanChoSpecs.some((sp) => sp.jointKey === jKey));
      const paSolid = s1IsPa ? s1 : s2;
      const pbSolid = s1IsPa ? s2 : s1;

      // Tìm khớp khớp đúng chiều pa -> pb
      const liveJ = liveJoints.find((j) =>
        (j.pa.solid.id === paSolid.id && j.pb.solid.id === pbSolid.id) ||
        (cb1 && cb2 && j.pa === (paSolid === s1 ? cb1 : cb2) && j.pb === (pbSolid === s1 ? cb1 : cb2))
      );

      // --- A. ĐỒNG BỘ CAM D16 ↔ CHỐT D5 ---
      const hasCamJoint = Array.isArray(paSolid.attributes?.cncHoles) &&
        paSolid.attributes.cncHoles.some((h) => h.jointKey === jKey && h.type === 'cam');
      if (hasCamJoint) {
        if (liveJ) {
          // Vẫn tiếp xúc -> Cập nhật lại toàn bộ lỗ Cam D16 (trên paSolid) & Chốt D5 (trên pbSolid) khớp 100%!
          const oldCam = paSolid.attributes.cncHoles.find((h) => h.jointKey === jKey && h.type === 'cam');
          const oldChot = pbSolid.attributes?.cncHoles?.find((h) => h.jointKey === jKey && h.type === 'chot');
          const camDia = oldCam?.diaMm || this.cfg.camDiaMm;
          const chotDia = oldChot?.diaMm || this.cfg.chotDiaMm;
          const camNormal = oldCam?.normal || this._chooseCamFaceNormal(liveJ.pa, liveJ.mid);
          const positions = this._computePositions(
            liveJ.lenMm,
            this.cfg.camMarginMm,
            this.cfg.camMaxSpacingMm,
            this.cfg.camFixedCount,
            this.cfg.camCount
          );

          const paHoles = (paSolid.attributes.cncHoles || []).filter((h) => h.jointKey !== jKey);
          const pbHoles = (pbSolid.attributes.cncHoles || []).filter((h) => h.jointKey !== jKey);
          const paHalf = liveJ.pa.thkMm * 0.5;

          for (const sPos of positions) {
            const ptOnEdge = v3.add(liveJ.pStart, v3.scale(liveJ.dirL, sPos));
            const camCenter = v3.add(
              v3.add(ptOnEdge, v3.scale(liveJ.intoA, this.cfg.camSetbackMm)),
              v3.scale(camNormal, paHalf)
            );
            paHoles.push({
              type: 'cam',
              tag: `ABF_CAM_D${Math.round(camDia)}`,
              center: camCenter.map((v) => Number(v.toFixed(2))),
              normal: [...camNormal],
              diaMm: camDia,
              jointKey: jKey,
            });
            const chotCenter = [...ptOnEdge];
            chotCenter[liveJ.edAxis] = liveJ.coordB;
            pbHoles.push({
              type: 'chot',
              tag: `ABF_CHOT_D${Math.round(chotDia)}`,
              center: chotCenter.map((v) => Number(v.toFixed(2))),
              normal: [...liveJ.intoA],
              diaMm: chotDia,
              jointKey: jKey,
            });
          }
          paSolid.attributes.cncHoles = paHoles;
          pbSolid.attributes.cncHoles = pbHoles;
          affectedIds.add(paSolid.id);
          affectedIds.add(pbSolid.id);
        } else {
          // Đã kéo tách rời khỏi tấm đối tác -> Xóa sạch cả Cam D16 lẫn Chốt D5 của khớp bị đứt!
          paSolid.attributes.cncHoles = (paSolid.attributes.cncHoles || []).filter((h) => h.jointKey !== jKey);
          if (paSolid.attributes.cncHoles.length === 0) delete paSolid.attributes.cncHoles;
          if (Array.isArray(pbSolid.attributes?.cncHoles)) {
            pbSolid.attributes.cncHoles = pbSolid.attributes.cncHoles.filter((h) => h.jointKey !== jKey);
            if (pbSolid.attributes.cncHoles.length === 0) delete pbSolid.attributes.cncHoles;
          }
          affectedIds.add(paSolid.id);
          affectedIds.add(pbSolid.id);
        }
      }

      // --- B. ĐỒNG BỘ MỘNG DƯƠNG CHÂN CHÓ ↔ MỘNG ÂM ABF_CHAN_CHO ---
      const ccSpec = Array.isArray(paSolid.attributes?.chanChoSpecs)
        ? paSolid.attributes.chanChoSpecs.find((sp) => sp.jointKey === jKey)
        : null;
      if (ccSpec) {
        if (liveJ) {
          // Vẫn tiếp xúc -> Cập nhật vị trí mộng âm ABF_CHAN_CHO trên pbSolid khớp 100% với mộng dương của paSolid!
          const positions = this._computePositions(liveJ.lenMm, ccSpec.marginMm || 50, 320, true, ccSpec.count || 2);
          const rDb = (Number(ccSpec.dogboneDiaMm) || 5.0) * 0.5;
          const pbMortises = (pbSolid.attributes.cncMortises || []).filter((m) => m.jointKey !== jKey);
          for (const sPos of positions) {
            const ptOnEdge = v3.add(liveJ.pStart, v3.scale(liveJ.dirL, sPos));
            const center = [...ptOnEdge];
            center[liveJ.edAxis] = liveJ.coordB;
            pbMortises.push({
              center: center.map((v) => Number(v.toFixed(2))),
              uAxis: [...liveJ.dirL],
              vAxis: [...liveJ.pa.thkVec],
              normal: [...liveJ.intoA],
              lenMm: Number(((ccSpec.lenMm || 40) + 0.1).toFixed(2)),
              thkMm: Number(liveJ.pa.thkMm.toFixed(2)),
              dogboneR: Number(rDb.toFixed(2)),
              jointKey: jKey,
            });
          }
          pbSolid.attributes.cncMortises = pbMortises;
          affectedIds.add(pbSolid.id);
        } else {
          // Đã kéo tách rời hoàn toàn khỏi tấm đối tác -> Không chia cách bỏ lại mộng thừa!
          // Xóa mộng âm trên pbSolid VÀ gỡ mộng dương + khóa Đỏ của khớp này trên paSolid!
          if (Array.isArray(pbSolid.attributes?.cncMortises)) {
            pbSolid.attributes.cncMortises = pbSolid.attributes.cncMortises.filter((m) => m.jointKey !== jKey);
            if (pbSolid.attributes.cncMortises.length === 0) delete pbSolid.attributes.cncMortises;
          }
          paSolid.attributes.chanChoSpecs = (paSolid.attributes.chanChoSpecs || []).filter((sp) => sp.jointKey !== jKey);
          if (Array.isArray(paSolid.attributes.chanChoJointKeys)) {
            paSolid.attributes.chanChoJointKeys = paSolid.attributes.chanChoJointKeys.filter((k) => k !== jKey);
          }
          if (Array.isArray(paSolid.attributes.cncEdgeBands)) {
            const eNorm = [0, 0, 0];
            eNorm[ccSpec.edgeAxis] = ccSpec.edgeSign;
            paSolid.attributes.cncEdgeBands = paSolid.attributes.cncEdgeBands.filter(
              (b) => !(b.lockedByChanCho && v3.dot(b.normal, eNorm) > 0.9)
            );
          }
          if (paSolid.attributes.chanChoSpecs.length === 0) {
            // Không còn mộng Chân Chó nào trên tấm A -> khôi phục khối phẳng gốc (giữ nguyên Khấu nếu có)
            if (paSolid.attributes._chanChoBackup) {
              const bk = new SolidEntity(paSolid.attributes._chanChoBackup);
              paSolid.geomType = bk.geomType;
              paSolid.origin = [...bk.origin];
              paSolid.axisU = [...bk.axisU];
              paSolid.axisV = [...bk.axisV];
              paSolid.axisN = [...bk.axisN];
              paSolid.profile = bk.profile.map((p) => [p[0], p[1]]);
              paSolid.depth = bk.depth;
              paSolid.meshData = null;
              paSolid.refreshBounds();
              delete paSolid.attributes._chanChoBackup;
              delete paSolid.attributes.chanChoSpecs;
              delete paSolid.attributes.chanChoJointKeys;
              if (Array.isArray(paSolid.attributes.cncKhauSlots) && paSolid.attributes.cncKhauSlots.length > 0) {
                this.rebuildParametricCncAfterScale(paSolid);
              }
            }
          } else {
            this.rebuildParametricCncAfterScale(paSolid);
          }
          affectedIds.add(paSolid.id);
          affectedIds.add(pbSolid.id);
        }
      }
    }

    return Array.from(affectedIds);
  }

  // =========================================================================
  // TOOL 7: KHẤU VÁN (BOOLEAN TRIM — DAO KHẤU VÀNG GIỮ NGUYÊN, TẤM BỊ KHẤU XÁM CẮT SẠCH + AUTO CHẶN ĐỎ)
  // =========================================================================
  previewTrimOverlap(cutterSolid, targetSolid, gapMm = null) {
    if (!cutterSolid || !targetSolid || cutterSolid.id === targetSolid.id) return null;
    const cb = cutterSolid.bounds || cutterSolid.computeWorldBounds();
    const tb = targetSolid.bounds || targetSolid.computeWorldBounds();
    if (!cb || !tb) return null;
    const g = Math.max(0, Number(gapMm != null ? gapMm : this.cfg.trimGapMm) || 0);
    const min = [
      Math.max(cb.min[0] - g, tb.min[0]),
      Math.max(cb.min[1] - g, tb.min[1]),
      Math.max(cb.min[2] - g, tb.min[2]),
    ];
    const max = [
      Math.min(cb.max[0] + g, tb.max[0]),
      Math.min(cb.max[1] + g, tb.max[1]),
      Math.min(cb.max[2] + g, tb.max[2]),
    ];
    const dx = max[0] - min[0];
    const dy = max[1] - min[1];
    const dz = max[2] - min[2];
    if (dx <= 0.15 || dy <= 0.15 || dz <= 0.15) return null;
    return {
      min,
      max,
      size: [dx, dy, dz],
      mid: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5],
    };
  }

  /**
   * Tạo object Chặn dán cạnh Đỏ (-1.0, lockedByKhau) cho 1 đoạn cạnh [a2d -> b2d] trên solid.profile (extruded)
   */
  _makeExtrudedEdgeBlockBand(solid, a2d, b2d) {
    const dx = b2d[0] - a2d[0];
    const dy = b2d[1] - a2d[1];
    const lenMm = Math.hypot(dx, dy);
    if (lenMm < 1.0) return null;
    // solid.profile hướng CCW trong (axisU, axisV), axisN = axisU x axisV -> pháp tuyến hướng ra ngoài cạnh [a->b] là (dy, -dx)/len
    const nu = dy / lenMm;
    const nv = -dx / lenMm;
    const normal = v3.norm([
      solid.axisU[0] * nu + solid.axisV[0] * nv,
      solid.axisU[1] * nu + solid.axisV[1] * nv,
      solid.axisU[2] * nu + solid.axisV[2] * nv,
    ]);
    const tu = dx / lenMm;
    const tv = dy / lenMm;
    const uAxis = v3.norm([
      solid.axisU[0] * tu + solid.axisV[0] * tv,
      solid.axisU[1] * tu + solid.axisV[1] * tv,
      solid.axisU[2] * tu + solid.axisV[2] * tv,
    ]);
    const vAxis = [...solid.axisN];
    const midU = (a2d[0] + b2d[0]) * 0.5;
    const midV = (a2d[1] + b2d[1]) * 0.5;
    const center = solid.toWorld(midU, midV, (Number(solid.depth) || 0) * 0.5);
    return {
      normal: normal.map((v) => Number(v.toFixed(4))),
      thkMm: -1.0,
      colorHex: '#e52521',
      center: center.map((v) => Number(v.toFixed(2))),
      uAxis: uAxis.map((v) => Number(v.toFixed(4))),
      vAxis: vAxis.map((v) => Number(v.toFixed(4))),
      lenMm: Number(lenMm.toFixed(1)),
      widthMm: Number((Number(solid.depth) || 17.5).toFixed(1)),
      lockedByKhau: true,
    };
  }

  /**
   * Đồng bộ Chặn dán cạnh Đỏ cho toàn bộ các mặt thành vừa bị cắt khấu trên tấm `extruded`,
   * đồng thời giữ nguyên các khóa Đỏ từ lần khấu trước & cắt gọn chỉ Hồng ngoài mép để không lơ lửng qua vết khấu!
   */
  _syncExtrudedNotchEdgeBands(solid, cutterBoxes2D) {
    const prof = solid.profile;
    if (!Array.isArray(prof) || prof.length < 3) return;
    const oldBands = Array.isArray(solid.attributes?.cncEdgeBands) ? solid.attributes.cncEdgeBands : [];
    const nextBands = [];

    const isInsideAnyCutter = (mu, mv) => {
      for (const bx of cutterBoxes2D) {
        if (mu >= bx.u0 - 0.9 && mu <= bx.u1 + 0.9 && mv >= bx.v0 - 0.9 && mv <= bx.v1 + 0.9) {
          return true;
        }
      }
      return false;
    };

    for (let i = 0; i < prof.length; i++) {
      const a = prof[i];
      const b = prof[(i + 1) % prof.length];
      const segBand = this._makeExtrudedEdgeBlockBand(solid, a, b);
      if (!segBand) continue;
      const mu = (a[0] + b[0]) * 0.5;
      const mv = (a[1] + b[1]) * 0.5;

      // 1. Cạnh mới sinh ra do dao khấu cắt vào -> Tự động khóa Chặn Đỏ!
      if (isInsideAnyCutter(mu, mv)) {
        nextBands.push(segBand);
        continue;
      }

      // 2. Kiểm tra cạnh này trước đó đã có dải dán cạnh / chặn đỏ / chân chó nào trùng mặt phẳng không
      for (const ob of oldBands) {
        if (!ob || !ob.normal || !ob.center || !ob.uAxis) continue;
        if (v3.dot(ob.normal, segBand.normal) < 0.92) continue;
        const rel = v3.sub(segBand.center, ob.center);
        const distPlane = Math.abs(v3.dot(rel, ob.normal));
        if (distPlane > 1.6) continue;
        const projU = Math.abs(v3.dot(rel, ob.uAxis));
        if (projU <= (Number(ob.lenMm) || 0) * 0.5 + segBand.lenMm * 0.5 + 1.5) {
          nextBands.push({
            ...ob,
            center: segBand.center,
            normal: segBand.normal,
            uAxis: segBand.uAxis,
            vAxis: segBand.vAxis,
            lenMm: segBand.lenMm,
            widthMm: segBand.widthMm,
          });
          break;
        }
      }
    }

    solid.attributes.cncEdgeBands = nextBands;
  }

  /**
   * Cắt khấu nội bộ 1 tấm `targetSolid` bởi danh sách 1 hoặc nhiều `cutterSolids` (không ghi Undo lẻ để gom chung 1 bước Undo)
   */
  _trimSingleTargetWithCutters(targetSolid, cutterSolids, gap) {
    const activeCutters = cutterSolids.filter(
      (c) => c && c.id !== targetSolid.id && this.previewTrimOverlap(c, targetSolid, gap)
    );
    if (activeCutters.length === 0) return false;

    let trimmed = false;
    const targetBoard = this.analyzeSolid(targetSolid);

    // ƯU TIÊN 1: Nếu tất cả các dao đang cắt đều xuyên suốt chiều dày tấm `extruded` -> trừ đa giác 2D giữ nguyên `extruded` siêu sạch!
    if (
      targetBoard &&
      targetSolid.geomType === 'extruded' &&
      this._normalizeBoardToFaceExtrusion(targetBoard)
    ) {
      const thkAxis = targetBoard.thkAxisIdx;
      const allThrough = activeCutters.every((c) => {
        const cb = c.bounds || c.computeWorldBounds();
        return (
          cb.min[thkAxis] - gap <= targetBoard.min[thkAxis] + 0.6 &&
          cb.max[thkAxis] + gap >= targetBoard.max[thkAxis] - 0.6
        );
      });

      if (allThrough) {
        const subtractPolys = [];
        const cutterBoxes2D = [];
        for (const c of activeCutters) {
          const verts = c.getVertices();
          let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
          for (const vp of verts) {
            const rel = v3.sub(vp, targetSolid.origin);
            const u = v3.dot(rel, targetSolid.axisU);
            const v = v3.dot(rel, targetSolid.axisV);
            if (u < minU) minU = u;
            if (u > maxU) maxU = u;
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }
          if (Number.isFinite(minU) && maxU - minU > 0.2 && maxV - minV > 0.2) {
            const u0 = minU - gap, u1 = maxU + gap;
            const v0 = minV - gap, v1 = maxV + gap;
            subtractPolys.push([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
            cutterBoxes2D.push({ u0, u1, v0, v1 });
          }
        }

        if (subtractPolys.length > 0) {
          const newProfile = solidKernel.booleanPolygon2D('subtract', targetSolid.profile, subtractPolys);
          if (newProfile && newProfile.length >= 3) {
            targetSolid.profile = newProfile;
            targetSolid.refreshBounds();
            this._syncExtrudedNotchEdgeBands(targetSolid, cutterBoxes2D);
            trimmed = true;
          }
        }
      }
    }

    // DỰ PHÒNG 2: Khấu lửng / khối nghiêng / khối Mesh -> Boolean 3D WASM + tô Đỏ (redTriFlags = 1) toàn bộ mặt vết cắt!
    if (!trimmed) {
      const cutterArgs = [];
      const cutterBounds = [];
      for (const c of activeCutters) {
        const cb = c.bounds || c.computeWorldBounds();
        const exMin = [cb.min[0] - gap, cb.min[1] - gap, cb.min[2] - gap];
        const exMax = [cb.max[0] + gap, cb.max[1] + gap, cb.max[2] + gap];
        cutterBounds.push({ min: exMin, max: exMax });
        cutterArgs.push(gap > 0.01 ? new SolidEntity({ name: '_trim_cutter_gap', min: exMin, max: exMax }) : c);
      }

      // Lưu các mặt tam giác vốn đã Đỏ trước khi khấu tiếp lần 2, lần 3
      const prevRedTris = [];
      if (targetSolid.geomType === 'mesh' && targetSolid.meshData && Array.isArray(targetSolid.meshData.redTriFlags)) {
        const pPos = targetSolid.meshData.positions;
        const pIdx = targetSolid.meshData.indices;
        const pFlags = targetSolid.meshData.redTriFlags;
        const pCnt = Math.floor(pIdx.length / 3);
        for (let t = 0; t < pCnt; t++) {
          if (pFlags[t] !== 1) continue;
          const a = pIdx[t * 3] * 3, b = pIdx[t * 3 + 1] * 3, d = pIdx[t * 3 + 2] * 3;
          prevRedTris.push([
            (pPos[a] + pPos[b] + pPos[d]) / 3,
            (pPos[a + 1] + pPos[b + 1] + pPos[d + 1]) / 3,
            (pPos[a + 2] + pPos[b + 2] + pPos[d + 2]) / 3,
          ]);
        }
      }

      const res = solidKernel.booleanOp('subtract', targetSolid, cutterArgs);
      if (!res || res.empty || !res.meshData) return false;

      const pos = res.meshData.positions;
      const idx = res.meshData.indices;
      const triCnt = Math.floor(idx.length / 3);
      const redFlags = new Array(triCnt).fill(0);
      for (let t = 0; t < triCnt; t++) {
        const i0 = idx[t * 3] * 3, i1 = idx[t * 3 + 1] * 3, i2 = idx[t * 3 + 2] * 3;
        const cx = (pos[i0] + pos[i1] + pos[i2]) / 3;
        const cy = (pos[i0 + 1] + pos[i1 + 1] + pos[i2 + 1]) / 3;
        const cz = (pos[i0 + 2] + pos[i1 + 2] + pos[i2 + 2]) / 3;
        let isCutFace = false;
        for (const bx of cutterBounds) {
          if (
            cx >= bx.min[0] - 0.8 && cx <= bx.max[0] + 0.8 &&
            cy >= bx.min[1] - 0.8 && cy <= bx.max[1] + 0.8 &&
            cz >= bx.min[2] - 0.8 && cz <= bx.max[2] + 0.8
          ) {
            isCutFace = true;
            break;
          }
        }
        if (!isCutFace && prevRedTris.length > 0) {
          for (const pr of prevRedTris) {
            if (Math.hypot(cx - pr[0], cy - pr[1], cz - pr[2]) < 2.0) {
              isCutFace = true;
              break;
            }
          }
        }
        if (isCutFace) redFlags[t] = 1;
      }
      res.meshData.redTriFlags = redFlags;
      targetSolid.setMeshGeometry(res.meshData);
      trimmed = true;
    }

    if (trimmed && targetSolid.label && targetSolid.label.enabled) {
      const b = targetSolid.bounds || targetSolid.computeWorldBounds();
      targetSolid.label.facePoint = [
        (b.min[0] + b.max[0]) * 0.5,
        (b.min[1] + b.max[1]) * 0.5,
        targetSolid.label.facePoint ? targetSolid.label.facePoint[2] : (b.min[2] + b.max[2]) * 0.5,
      ];
    }
    return trimmed;
  }

  /**
   * Khấu 1 hoặc NHIỀU tấm `targetSolids` bằng 1 hoặc NHIỀU tấm `cutterSolids` (kèm Auto Chặn dán cạnh Đỏ!)
   */
  async trimBoardsByCutters(cutterSolids, targetSolids) {
    const cutters = (Array.isArray(cutterSolids) ? cutterSolids : [cutterSolids]).filter(Boolean);
    const cutterIdSet = new Set(cutters.map((c) => c.id));
    const targets = (Array.isArray(targetSolids) ? targetSolids : [targetSolids]).filter(
      (t) => t && !cutterIdSet.has(t.id)
    );
    if (cutters.length === 0 || targets.length === 0) {
      this.app.setStatus('Hãy chọn ít nhất 1 tấm Dao khấu (Vàng) và 1 tấm Bị khấu (Xám).');
      return 0;
    }

    if (!solidKernel.ready) {
      await solidKernel.init();
    }

    const gap = Math.max(0, Number(this.cfg.trimGapMm) || 0);
    const before = this.app.model.toJSON();
    let cutCount = 0;

    for (const target of targets) {
      if (this._trimSingleTargetWithCutters(target, cutters, gap)) {
        cutCount++;
      }
    }

    if (cutCount === 0) {
      this.app.setStatus('Không có tấm nào giao với Dao khấu đang chọn.');
      return 0;
    }

    const after = this.app.model.toJSON();
    this._recordUndo(`Khấu ván (${cutCount} tấm)`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(
      `✔ Đã khấu xong ${cutCount} tấm + Auto Chặn dán cạnh Đỏ (Dao khấu giữ nguyên${gap > 0 ? `, hở ${gap}mm` : ''}).`
    );
    return cutCount;
  }

  async trimBoardByCutter(cutterSolid, targetSolid) {
    const cnt = await this.trimBoardsByCutters([cutterSolid], [targetSolid]);
    return cnt > 0;
  }

  // =========================================================================
  // TOOL 8: KHỬ DAO RIÊNG (TAG "ABF_KhuDao" ƯU TIÊN TRÊN MẶT TEM NHÃN + AUTO CHẶN ĐỎ)
  // =========================================================================
  /**
   * Xác định mặt rộng ưu tiên để đóng Tag "ABF_KhuDao":
   *   1. Ưu tiên tuyệt đối mặt đang gắn Tem nhãn 3D (solid.label.faceNormal) để gia công 1 mặt!
   *   2. Nếu chưa gắn tem, ưu tiên mặt rộng đã có sẵn rãnh/lỗ CNC khác.
   *   3. Mặc định lấy mặt hướng về phía Camera hiện tại.
   */
  _resolvePreferredCncFaceOnExtruded(solid) {
    const nPos = v3.norm(solid.axisN); // Mặt w = depth
    const nNeg = [-nPos[0], -nPos[1], -nPos[2]]; // Mặt w = 0
    const d = Number(solid.depth) || 17.5;

    if (solid.label && solid.label.enabled && Array.isArray(solid.label.faceNormal)) {
      return v3.dot(solid.label.faceNormal, nPos) >= 0
        ? { w: d, normal: nPos }
        : { w: 0, normal: nNeg };
    }

    const attrs = solid.attributes || {};
    let posVotes = 0;
    let negVotes = 0;
    for (const h of (attrs.cncHoles || [])) {
      if (!h || !h.normal) continue;
      if (v3.dot(h.normal, nPos) > 0.7) posVotes++;
      else if (v3.dot(h.normal, nNeg) > 0.7) negVotes++;
    }
    for (const g of (attrs.cncGrooves || [])) {
      if (!g || !g.normal) continue;
      if (v3.dot(g.normal, nPos) > 0.7) posVotes++;
      else if (v3.dot(g.normal, nNeg) > 0.7) negVotes++;
    }
    if (posVotes !== negVotes) {
      return posVotes > negVotes ? { w: d, normal: nPos } : { w: 0, normal: nNeg };
    }

    const camPos = this.app.viewport?.camera?.position;
    if (camPos) {
      const b = solid.bounds || solid.computeWorldBounds();
      const center = [(b.min[0] + b.max[0]) * 0.5, (b.min[1] + b.max[1]) * 0.5, (b.min[2] + b.max[2]) * 0.5];
      const toCam = [camPos.x - center[0], camPos.y - center[1], camPos.z - center[2]];
      return v3.dot(toCam, nPos) >= 0 ? { w: d, normal: nPos } : { w: 0, normal: nNeg };
    }
    return { w: d, normal: nPos };
  }

  /**
   * Quét toàn bộ các góc vuông lõm liền khối (concave inner corners ~90°) trên 1 tấm ván
   */
  getConcaveCornersForSolid(solid) {
    if (!solid || solid.isFace2D()) return [];
    const results = [];
    const tolDeg = Math.max(2, Math.min(40, Number(this.cfg.khuDaoAngleTolDeg) || 15));
    const maxCos = Math.sin((tolDeg * Math.PI) / 180);
    const extraDepth = Number(this.cfg.khuDaoExtraDepthMm) || 0;
    const diaMm = Math.max(2.0, Number(this.cfg.khuDaoDiaMm) || 5.0);
    const layerName = String(this.cfg.khuDaoLayer || 'ABF_KhuDao').trim() || 'ABF_KhuDao';

    if (solid.geomType === 'extruded' && Array.isArray(solid.profile) && solid.profile.length >= 4) {
      const prof = solid.profile;
      const nP = prof.length;
      const d = Number(solid.depth) || 17.5;
      const pref = this._resolvePreferredCncFaceOnExtruded(solid);
      const holes = Array.isArray(solid.attributes?.cncHoles) ? solid.attributes.cncHoles : [];

      for (let i = 0; i < nP; i++) {
        const prev = prof[(i - 1 + nP) % nP];
        const curr = prof[i];
        const next = prof[(i + 1) % nP];

        const dx1 = curr[0] - prev[0], dy1 = curr[1] - prev[1];
        const dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
        const l1 = Math.hypot(dx1, dy1);
        const l2 = Math.hypot(dx2, dy2);
        if (l1 < 2.0 || l2 < 2.0) continue;

        const e1x = dx1 / l1, e1y = dy1 / l1;
        const e2x = dx2 / l2, e2y = dy2 / l2;
        // Trên biên dạng CCW: góc lồi ngoài có cross > 0, góc LÕM LIỀN KHỐI (khấu ván / khấu ÂD) có cross < 0!
        const cross = e1x * e2y - e1y * e2x;
        const dot = e1x * e2x + e1y * e2y;
        if (cross >= -0.35 || Math.abs(dot) > maxCos) continue;

        // Phân giác hướng sâu vào thịt gỗ (nếu người dùng nhập Khấu sâu thêm > 0; mặc định 0 = tâm nằm đúng đỉnh góc vuông như ảnh mẫu!)
        let bx = e1x - e2x;
        let by = e1y - e2y;
        const bLen = Math.hypot(bx, by) || 1;
        bx /= bLen;
        by /= bLen;

        const cu = curr[0] + bx * extraDepth;
        const cv = curr[1] + by * extraDepth;

        const pt0 = solid.toWorld(cu, cv, 0);
        const pt1 = solid.toWorld(cu, cv, d);
        const mid = [(pt0[0] + pt1[0]) * 0.5, (pt0[1] + pt1[1]) * 0.5, (pt0[2] + pt1[2]) * 0.5];
        const drillCenter = solid.toWorld(cu, cv, pref.w);

        // Kiểm tra góc này đã đóng ABF_KhuDao chưa
        let existingIdx = -1;
        for (let hi = 0; hi < holes.length; hi++) {
          const h = holes[hi];
          if (!h || h.type !== 'khudao' || !h.center) continue;
          const loc = solid.toLocal(h.center);
          if (Math.hypot(loc[0] - cu, loc[1] - cv) <= 3.0) {
            existingIdx = hi;
            break;
          }
        }

        results.push({
          solid,
          vertexIdx: i,
          prevPt2D: prev,
          currPt2D: curr,
          nextPt2D: next,
          cu,
          cv,
          pt0,
          pt1,
          mid,
          axisDir: v3.norm(solid.axisN),
          drillCenter: drillCenter.map((v) => Number(v.toFixed(2))),
          drillNormal: pref.normal.map((v) => Number(v.toFixed(4))),
          diaMm,
          layer: layerName,
          existingIdx,
        });
      }
    }
    return results;
  }

  /**
   * Tìm góc vuông lõm gần con trỏ chuột (mx, my) để hiển thị 2 vòng tròn mô phỏng mũi khoan!
   * Nếu bật `khuDaoMultiPanel`, tự gom luôn các tấm chập sát có góc khấu đồng trục để click 1 phát ăn cả nhiều tấm!
   */
  findKhuDaoPreviewAtScreen(mx, my) {
    const vp = this.app.viewport;
    if (!vp) return null;
    const solids = this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    const allCorners = [];
    for (const s of solids) {
      const list = this.getConcaveCornersForSolid(s);
      for (const c of list) allCorners.push(c);
    }
    if (allCorners.length === 0) return null;

    let best = null;
    let bestDistPx = 30; // Bán kính hút từ tính 30px quanh góc vuông lõm

    for (const c of allCorners) {
      const s0 = vp.projectToScreen(c.pt0);
      const s1 = vp.projectToScreen(c.pt1);
      const sm = vp.projectToScreen(c.mid);
      let dPx = Infinity;
      if (s0) dPx = Math.min(dPx, Math.hypot(s0.x - mx, s0.y - my));
      if (s1) dPx = Math.min(dPx, Math.hypot(s1.x - mx, s1.y - my));
      if (sm) dPx = Math.min(dPx, Math.hypot(sm.x - mx, sm.y - my));
      if (s0 && s1) {
        const vx = s1.x - s0.x, vy = s1.y - s0.y;
        const l2 = vx * vx + vy * vy;
        if (l2 > 1) {
          const t = Math.max(0, Math.min(1, ((mx - s0.x) * vx + (my - s0.y) * vy) / l2));
          dPx = Math.min(dPx, Math.hypot(s0.x + t * vx - mx, s0.y + t * vy - my));
        }
      }
      if (dPx < bestDistPx) {
        bestDistPx = dPx;
        best = c;
      }
    }

    if (!best) return null;

    // Nếu 2 hoặc nhiều tấm ghép sát nhau cùng bị khấu chung 1 rãnh -> gom tất cả các góc đồng trục!
    const targets = [best];
    if (this.cfg.khuDaoMultiPanel) {
      for (const c of allCorners) {
        if (c === best || c.solid.id === best.solid.id) continue;
        if (Math.abs(v3.dot(c.axisDir, best.axisDir)) < 0.96) continue;
        const rel = v3.sub(c.mid, best.mid);
        const along = v3.dot(rel, best.axisDir);
        const perp = v3.sub(rel, v3.scale(best.axisDir, along));
        if (v3.len(perp) <= 2.5 && Math.abs(along) <= 120) {
          targets.push(c);
        }
      }
    }

    return {
      primary: best,
      targets,
      allExisting: targets.every((t) => t.existingIdx >= 0),
    };
  }

  /**
   * Đảm bảo 2 mặt thành tạo nên góc vuông lõm trên tấm `extruded` đều được khóa Chặn dán cạnh Đỏ (-1.0)
   */
  _ensureCornerWallsBlockedRed(corner) {
    const s = corner.solid;
    if (!s || s.geomType !== 'extruded') return;
    if (!Array.isArray(s.attributes.cncEdgeBands)) s.attributes.cncEdgeBands = [];
    const bands = s.attributes.cncEdgeBands;

    const segs = [
      [corner.prevPt2D, corner.currPt2D],
      [corner.currPt2D, corner.nextPt2D],
    ];
    for (const [a, b] of segs) {
      const redBand = this._makeExtrudedEdgeBlockBand(s, a, b);
      if (!redBand) continue;
      for (let i = bands.length - 1; i >= 0; i--) {
        const eb = bands[i];
        if (!eb || !eb.normal || !eb.center) continue;
        if (v3.dot(eb.normal, redBand.normal) < 0.92) continue;
        const rel = v3.sub(redBand.center, eb.center);
        if (Math.abs(v3.dot(rel, eb.normal)) <= 1.6 && Math.abs(v3.dot(rel, eb.uAxis)) <= (Number(eb.lenMm) || 0) * 0.5 + 1.5) {
          bands.splice(i, 1);
        }
      }
      bands.push(redBand);
    }
  }

  /**
   * Click áp dụng Khử dao: đóng vòng tròn Tag "ABF_KhuDao" lên mặt gắn tem nhãn + Chặn dán cạnh Đỏ!
   * (Click lại vào góc đã có ABF_KhuDao sẽ gỡ nhanh vòng tròn đó)
   */
  applyKhuDaoPreview(preview) {
    if (!preview || !Array.isArray(preview.targets) || preview.targets.length === 0) return false;
    const before = this.app.model.toJSON();
    const layerName = String(this.cfg.khuDaoLayer || 'ABF_KhuDao').trim() || 'ABF_KhuDao';

    if (this.app.model.tags && !this.app.model.tags.has(layerName)) {
      this.app.model.tags.set(layerName, true);
    }

    if (preview.allExisting) {
      for (const t of preview.targets) {
        const holes = Array.isArray(t.solid.attributes?.cncHoles) ? t.solid.attributes.cncHoles : [];
        t.solid.attributes.cncHoles = holes.filter((h) => {
          if (!h || h.type !== 'khudao' || !h.center) return true;
          const loc = t.solid.toLocal(h.center);
          return Math.hypot(loc[0] - t.cu, loc[1] - t.cv) > 3.0;
        });
      }
      const after = this.app.model.toJSON();
      this._recordUndo('Gỡ ABF_KhuDao', before, after);
      this.app.model.emit('change');
      this.app.setStatus(`Đã gỡ vòng tròn khử dao "${layerName}" tại góc vừa chọn.`);
      return true;
    }

    let added = 0;
    for (const t of preview.targets) {
      if (!Array.isArray(t.solid.attributes.cncHoles)) t.solid.attributes.cncHoles = [];
      t.solid.attributes.cncHoles = t.solid.attributes.cncHoles.filter((h) => {
        if (!h || h.type !== 'khudao' || !h.center) return true;
        const loc = t.solid.toLocal(h.center);
        return Math.hypot(loc[0] - t.cu, loc[1] - t.cv) > 3.0;
      });
      t.solid.attributes.cncHoles.push({
        type: 'khudao',
        tag: layerName,
        layer: layerName,
        instance: 'ABF_KD',
        diaMm: t.diaMm,
        center: [...t.drillCenter],
        normal: [...t.drillNormal],
      });
      if (this.cfg.khuDaoBlockEdge) {
        this._ensureCornerWallsBlockedRed(t);
      }
      added++;
    }

    const after = this.app.model.toJSON();
    this._recordUndo(`Khử dao ${layerName} (${added} góc)`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(
      `✔ Đã đóng khử dao Ø${this.cfg.khuDaoDiaMm} [Tag: ${layerName}] ưu tiên mặt Tem nhãn${this.cfg.khuDaoBlockEdge ? ' + Auto Chặn dán cạnh Đỏ' : ''}${added > 1 ? ` (${added} tấm)` : ''}.`
    );
    return true;
  }

  /**
   * Tự động đóng Khử dao (ABF_KhuDao) + Chặn Đỏ cho toàn bộ góc vuông lõm trên các tấm đang chọn (hoặc toàn mô hình)
   */
  autoKhuDaoSelection() {
    const selected = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const panels = selected.length > 0 ? selected : this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    const allCorners = [];
    for (const s of panels) {
      for (const c of this.getConcaveCornersForSolid(s)) allCorners.push(c);
    }
    if (allCorners.length === 0) {
      this.app.setStatus('Không tìm thấy góc vuông lõm nào trên ván để đóng Khử dao.');
      return 0;
    }

    const before = this.app.model.toJSON();
    const layerName = String(this.cfg.khuDaoLayer || 'ABF_KhuDao').trim() || 'ABF_KhuDao';
    if (this.app.model.tags && !this.app.model.tags.has(layerName)) {
      this.app.model.tags.set(layerName, true);
    }

    let count = 0;
    for (const t of allCorners) {
      if (!Array.isArray(t.solid.attributes.cncHoles)) t.solid.attributes.cncHoles = [];
      t.solid.attributes.cncHoles = t.solid.attributes.cncHoles.filter((h) => {
        if (!h || h.type !== 'khudao' || !h.center) return true;
        const loc = t.solid.toLocal(h.center);
        return Math.hypot(loc[0] - t.cu, loc[1] - t.cv) > 3.0;
      });
      t.solid.attributes.cncHoles.push({
        type: 'khudao',
        tag: layerName,
        layer: layerName,
        instance: 'ABF_KD',
        diaMm: t.diaMm,
        center: [...t.drillCenter],
        normal: [...t.drillNormal],
      });
      if (this.cfg.khuDaoBlockEdge) {
        this._ensureCornerWallsBlockedRed(t);
      }
      count++;
    }

    const after = this.app.model.toJSON();
    this._recordUndo(`Khử dao hàng loạt (${count} góc)`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(`✔ Đã đóng ${count} vòng tròn Tag "${layerName}" lên mặt Tem nhãn + Auto Chặn dán cạnh Đỏ!`);
    return count;
  }

  clearKhuDaoSelection() {
    const selected = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const panels = selected.length > 0 ? selected : this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    let hasAny = false;
    for (const s of panels) {
      if (Array.isArray(s.attributes?.cncHoles) && s.attributes.cncHoles.some((h) => h && h.type === 'khudao')) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) {
      this.app.setStatus('Không có vòng tròn ABF_KhuDao nào để xóa.');
      return 0;
    }
    const before = this.app.model.toJSON();
    let removed = 0;
    for (const s of panels) {
      if (!Array.isArray(s.attributes?.cncHoles)) continue;
      const prevLen = s.attributes.cncHoles.length;
      s.attributes.cncHoles = s.attributes.cncHoles.filter((h) => !h || h.type !== 'khudao');
      removed += prevLen - s.attributes.cncHoles.length;
    }
    const after = this.app.model.toJSON();
    this._recordUndo(`Xóa ${removed} ABF_KhuDao`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(`Đã xóa ${removed} vòng tròn ABF_KhuDao.`);
    return removed;
  }

  // =========================================================================
  // TOOL 9: GẮN BẢN LỀ (Layer ABF_BLE — Chén Ø35 sâu 12.5, tâm cách mép 22.5, 2 lỗ mồi bước 48mm)
  // =========================================================================
  computeHingeCount(edgeLenMm) {
    const cfg = this.cfg;
    if (cfg.hingeCountMode === 'fixed') {
      return Math.max(1, Math.min(10, parseInt(cfg.hingeFixedCount, 10) || 2));
    }
    if (edgeLenMm <= 900) return 2;
    if (edgeLenMm <= 1600) return 3;
    if (edgeLenMm <= 2100) return 4;
    return 5;
  }

  _detectHingeInnerFaceSign(board) {
    // Ưu tiên tìm xem mặt nào (+thk hay -thk) quay vào phía thùng tủ / tấm ván liền kề gần nhất
    const ax = board.thkAxisIdx;
    const uAx = board.axis1Idx;
    const vAx = board.axis2Idx;
    const allBoards = getAllVisibleBoards(this.app);

    let scorePos = 0;
    let scoreNeg = 0;
    for (const other of allBoards) {
      if (other.solid.id === board.solid.id) continue;
      if (!rangeOverlap(board.min[uAx] - 30, board.max[uAx] + 30, other.min[uAx], other.max[uAx])) continue;
      if (!rangeOverlap(board.min[vAx] - 30, board.max[vAx] + 30, other.min[vAx], other.max[vAx])) continue;
      const distPos = other.min[ax] - board.max[ax];
      const distNeg = board.min[ax] - other.max[ax];
      if (distPos >= -25 && distPos <= 120) scorePos += 1;
      if (distNeg >= -25 && distNeg <= 120) scoreNeg += 1;
    }

    if (scorePos > scoreNeg) return 1;
    if (scoreNeg > scorePos) return -1;

    // Nếu không có thùng phía sau: cửa chuẩn SketchUp nằm mặt trước (-Y) nên mặt trong là +Y
    if (ax === 1) return 1;

    // Còn lại: chọn mặt quay lưng lại với camera hiện tại (mặt trong)
    const cam = this.app.viewport?.camera?.position;
    if (cam) {
      const camVal = ax === 0 ? cam.x : (ax === 1 ? cam.y : cam.z);
      return camVal >= board.center[ax] ? -1 : 1;
    }
    return 1;
  }

  _buildHingePreviewFromSpec(board, edgeAxis, inwardAxis, inwardSign, faceSign) {
    const cfg = this.cfg;
    const thkAx = board.thkAxisIdx;
    const edgeLenMm = board.size[edgeAxis];
    const widthMm = board.size[inwardAxis];
    if (edgeLenMm < 120 || widthMm < 60) return null;

    const cupDia = Math.max(15, Number(cfg.hingeCupDiaMm) || 35);
    const cupDepth = Math.max(2, Number(cfg.hingeCupDepthMm) || 12.5);
    const setback = Math.max(cupDia * 0.5 + 1, Number(cfg.hingeCupSetbackMm) || 22.5);
    const endMargin = Math.max(25, Number(cfg.hingeEndMarginMm) || 100);
    const count = this.computeHingeCount(edgeLenMm);

    const effMargin = Math.min(endMargin, Math.max(30, edgeLenMm * 0.25));
    const positions = [];
    if (count === 1) {
      positions.push(edgeLenMm * 0.5);
    } else {
      const usable = Math.max(10, edgeLenMm - 2 * effMargin);
      const step = usable / (count - 1);
      for (let i = 0; i < count; i++) {
        positions.push(effMargin + i * step);
      }
    }

    const normal = [0, 0, 0];
    normal[thkAx] = faceSign;
    const faceCoord = faceSign > 0 ? board.max[thkAx] : board.min[thkAx];
    const edgeCoord = inwardSign > 0 ? board.min[inwardAxis] : board.max[inwardAxis];

    const layer = String(cfg.hingeLayer || 'ABF_BLE').trim() || 'ABF_BLE';
    const pilotLayer = String(cfg.hingePilotLayer || 'ABF_KM').trim() || 'ABF_KM';
    const hingeEdgeKey = `ble_${board.solid.id}_e${edgeAxis}_i${inwardAxis}_${inwardSign > 0 ? 'min' : 'max'}`;

    const pilotEnabled = cfg.hingePilotEnabled !== false;
    const pilotDia = Math.max(1.5, Number(cfg.hingePilotDiaMm) || 3.0);
    const pilotDepth = Math.max(1, Number(cfg.hingePilotDepthMm) || 6.0);
    const pilotSpacing = Math.max(20, Number(cfg.hingePilotSpacingMm) || 48.0);
    const pilotOffset = Number(cfg.hingePilotOffsetMm ?? 6.0);

    const holes = [];
    for (const pos of positions) {
      const c = [0, 0, 0];
      c[thkAx] = faceCoord;
      c[edgeAxis] = board.min[edgeAxis] + pos;
      c[inwardAxis] = edgeCoord + inwardSign * setback;

      holes.push({
        type: 'hinge_cup',
        tag: layer,
        instance: layer,
        center: c,
        normal: [...normal],
        diaMm: cupDia,
        depthMm: cupDepth,
        hingeEdgeKey,
      });

      if (pilotEnabled) {
        const hs = pilotSpacing * 0.5;
        for (const sgn of [-1, 1]) {
          const pc = [0, 0, 0];
          pc[thkAx] = faceCoord;
          pc[edgeAxis] = board.min[edgeAxis] + pos + sgn * hs;
          pc[inwardAxis] = edgeCoord + inwardSign * (setback + pilotOffset);
          holes.push({
            type: 'hinge_pilot',
            tag: pilotLayer,
            instance: pilotLayer,
            center: pc,
            normal: [...normal],
            diaMm: pilotDia,
            depthMm: pilotDepth,
            hingeEdgeKey,
          });
        }
      }
    }

    const edgeStart = [0, 0, 0];
    const edgeEnd = [0, 0, 0];
    edgeStart[thkAx] = faceCoord;
    edgeEnd[thkAx] = faceCoord;
    edgeStart[inwardAxis] = edgeCoord;
    edgeEnd[inwardAxis] = edgeCoord;
    edgeStart[edgeAxis] = board.min[edgeAxis];
    edgeEnd[edgeAxis] = board.max[edgeAxis];

    // Hướng mở cánh (Layer ABF_MO_CANH — nét đứt trên mặt ngoài cánh, đỉnh V ở trung điểm cạnh bản lề)
    const outerFaceSign = -faceSign;
    const outerCoord = outerFaceSign > 0 ? board.max[thkAx] : board.min[thkAx];
    const outerNormal = [0, 0, 0];
    outerNormal[thkAx] = outerFaceSign;
    const oppCoord = inwardSign > 0 ? board.max[inwardAxis] : board.min[inwardAxis];
    const swingApex = [0, 0, 0];
    swingApex[thkAx] = outerCoord;
    swingApex[inwardAxis] = edgeCoord;
    swingApex[edgeAxis] = (board.min[edgeAxis] + board.max[edgeAxis]) * 0.5;
    const swingCorner1 = [0, 0, 0];
    swingCorner1[thkAx] = outerCoord;
    swingCorner1[inwardAxis] = oppCoord;
    swingCorner1[edgeAxis] = board.min[edgeAxis];
    const swingCorner2 = [0, 0, 0];
    swingCorner2[thkAx] = outerCoord;
    swingCorner2[inwardAxis] = oppCoord;
    swingCorner2[edgeAxis] = board.max[edgeAxis];
    const doorSwing = {
      layer: 'ABF_MO_CANH',
      hingeEdgeKey,
      apex: swingApex,
      corner1: swingCorner1,
      corner2: swingCorner2,
      normal: outerNormal,
    };

    return {
      solid: board.solid,
      board,
      edgeAxis,
      inwardAxis,
      inwardSign,
      faceSign,
      normal,
      edgeStart,
      edgeEnd,
      edgeLenMm,
      count,
      layer,
      pilotLayer,
      holes,
      doorSwing,
      hingeEdgeKey,
    };
  }

  findHingePreviewForSolid(solid, hitPoint, flipFace = false) {
    const b = analyzeBoard(solid);
    if (!b || !hitPoint) return null;
    const uAx = b.axis1Idx;
    const vAx = b.axis2Idx;

    // Tính khoảng cách từ con trỏ tới 4 mép của tấm ván -> chọn mép gần nhất
    const candidates = [
      { edgeAxis: vAx, inwardAxis: uAx, inwardSign: 1, dist: Math.abs(hitPoint[uAx] - b.min[uAx]) },
      { edgeAxis: vAx, inwardAxis: uAx, inwardSign: -1, dist: Math.abs(b.max[uAx] - hitPoint[uAx]) },
      { edgeAxis: uAx, inwardAxis: vAx, inwardSign: 1, dist: Math.abs(hitPoint[vAx] - b.min[vAx]) },
      { edgeAxis: uAx, inwardAxis: vAx, inwardSign: -1, dist: Math.abs(b.max[vAx] - hitPoint[vAx]) },
    ];
    candidates.sort((a, b2) => a.dist - b2.dist);
    const best = candidates[0];

    let faceSign = this._detectHingeInnerFaceSign(b);
    if (flipFace) faceSign = -faceSign;

    return this._buildHingePreviewFromSpec(b, best.edgeAxis, best.inwardAxis, best.inwardSign, faceSign);
  }

  applyHingePreview(preview) {
    if (!preview || !preview.solid || !Array.isArray(preview.holes) || preview.holes.length === 0) return 0;
    const solid = preview.solid;
    const before = this.app.model.toJSON();

    if (!solid.attributes) solid.attributes = {};
    const prev = Array.isArray(solid.attributes.cncHoles) ? solid.attributes.cncHoles : [];
    // Xóa bản lề cũ trên cùng mép (nếu bấm gắn lại để cập nhật thông số)
    const kept = prev.filter((h) => !h || h.hingeEdgeKey !== preview.hingeEdgeKey);
    solid.attributes.cncHoles = [...kept, ...preview.holes.map((h) => JSON.parse(JSON.stringify(h)))];
    if (preview.doorSwing) {
      solid.attributes.doorSwing = JSON.parse(JSON.stringify(preview.doorSwing));
    }

    if (typeof this.app.model.ensureTag === 'function') {
      this.app.model.ensureTag(preview.layer || 'ABF_BLE');
      this.app.model.ensureTag('ABF_MO_CANH');
      if (this.cfg.hingePilotEnabled !== false) {
        this.app.model.ensureTag(preview.pilotLayer || this.cfg.hingePilotLayer || 'ABF_KM');
      }
    }
    const after = this.app.model.toJSON();
    this._recordUndo(`Gắn ${preview.count} bản lề (${solid.name})`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(
      `✔ Đã gắn ${preview.count} bản lề Ø${this.cfg.hingeCupDiaMm} (Layer "${preview.layer}") cho "${solid.name}"${this.cfg.hingePilotEnabled ? ` + ${preview.count * 2} lỗ mồi bước ${this.cfg.hingePilotSpacingMm}mm` : ''}.`
    );
    return preview.count;
  }

  autoApplyHingesSelection() {
    const selected = getSelectedBoards(this.app);
    const allBoards = getAllVisibleBoards(this.app);
    const pool = selected.length > 0 ? selected : allBoards;

    // 1. Lọc TUYỆT ĐỐI chỉ nhận tấm CÁNH mở bản lề (loại sạch Hồi, Đáy, Đợt, Hậu, Xà, Chân, Phào, Chắn cánh, Mặt ngăn kéo, Cánh lùa...)
    const isStrictHingedDoor = (b) => {
      if (!b || !b.solid) return false;
      // Cánh mở phải đứng (trục độ dày là X hoặc Y, KHÔNG nằm ngang Z)
      if (b.thkAxisIdx === 2) return false;
      if (b.size[2] < 120) return false;
      const nm = String(b.solid.name || '').toLowerCase();
      const tag = String(b.solid.tag || '').toUpperCase();
      const excluded = [
        'hoi', 'vach', 'day', 'dot', 'dinh', 'noc', 'hau', 'xa_', '_xa',
        'chan_', '_chan', 'chande', 'phao', 'mat_nk', 'ngan_keo', 'canh_lua', 'lua',
        'yem', 'vai', 'dat_', 'thang', 'duong', 'xuong', 'trai',
      ];
      if (excluded.some((k) => nm.includes(k))) return false;
      if (nm.includes('canh') || nm.includes('door')) return true;
      if (b.solid.kind === 'door' || tag.includes('_CANH')) return true;
      return false;
    };

    // 2. Lọc TUYỆT ĐỐI chỉ nhận tấm HỒI đứng áp sát vuông góc sau cánh (loại Hậu, Đáy, Đợt, Xà, Cánh...)
    const isStrictSideHoi = (other, doorBoard, inwardAxis) => {
      if (!other || !other.solid || other.solid.id === doorBoard.solid.id) return false;
      if (other.thkAxisIdx !== inwardAxis) return false; // Hồi đứng vuông góc mặt cánh
      if (other.thkMm < 10) return false;                // Loại tấm hậu mỏng (6-9mm)
      if (isStrictHingedDoor(other)) return false;       // Không bắt bản lề vào 1 tấm cánh khác
      const nm = String(other.solid.name || '').toLowerCase();
      const nonHoi = ['hau', 'mat_nk', 'ngan_keo', 'canh', 'phao', 'chan_', 'xa_', 'dot', 'day', 'noc', 'dinh'];
      if (nonHoi.some((k) => nm.includes(k)) && !nm.includes('hoi') && !nm.includes('vach')) return false;

      // Chiều sâu hồi (dọc trục độ dày của cánh) phải đủ là tấm Hồi thực tế (>= 100mm)
      const thkAx = doorBoard.thkAxisIdx;
      if (other.size[thkAx] < 100) return false;

      // Phải giao chiều cao đáng kể với cánh (tránh bắt nhầm hồi cục trên/dưới khác tầng)
      const ovZ = Math.min(doorBoard.max[2], other.max[2]) - Math.max(doorBoard.min[2], other.min[2]);
      if (ovZ < Math.min(doorBoard.size[2], 140) * 0.5) return false;

      // Hồi phải nằm sát ngay phía sau cánh (phủ bì hở <= 25mm) hoặc ôm cạnh cánh (lọt lòng giao nhau trên trục thkAx)
      const depthGap = Math.max(
        0,
        other.min[thkAx] - doorBoard.max[thkAx],
        doorBoard.min[thkAx] - other.max[thkAx]
      );
      if (depthGap > 25) return false;
      return true;
    };

    const candidates = pool.filter(isStrictHingedDoor);
    if (candidates.length === 0) {
      this.app.setStatus('Không có tấm Cánh nào trong vùng chọn để gắn bản lề tự động (chỉ gắn trên Cánh có Hồi áp sát).');
      return 0;
    }

    const before = this.app.model.toJSON();
    let totalCups = 0;
    let appliedPanels = 0;
    const layer = String(this.cfg.hingeLayer || 'ABF_BLE').trim() || 'ABF_BLE';

    for (const b of candidates) {
      const edgeAxis = 2; // Cạnh đứng Z của cánh
      const inwardAxis = b.axis1Idx === 2 ? b.axis2Idx : b.axis1Idx;
      const thkAx = b.thkAxisIdx;

      // Tìm đúng tấm Hồi đứng áp sát mép trái (min) hoặc mép phải (max) của cánh
      let bestSign = 0;
      let bestDist = Infinity;
      let bestSide = null;
      for (const other of allBoards) {
        if (!isStrictSideHoi(other, b, inwardAxis)) continue;
        const dMin = Math.abs(other.center[inwardAxis] - b.min[inwardAxis]);
        const dMax = Math.abs(other.center[inwardAxis] - b.max[inwardAxis]);
        if (dMin < bestDist && dMin <= 45) { bestDist = dMin; bestSign = 1; bestSide = other; }
        if (dMax < bestDist && dMax <= 45) { bestDist = dMax; bestSign = -1; bestSide = other; }
      }

      // TUYỆT ĐỐI KHÔNG ĐÁNH nếu không tìm thấy tấm Hồi đứng nào áp sát mép cánh!
      if (!bestSide || bestSign === 0) continue;

      // Mặt gắn chén bản lề luôn quay vào phía Hồi; nét đứt ABF_MO_CANH quay ra mặt ngoài
      const faceSign = bestSide.center[thkAx] >= b.center[thkAx] ? 1 : -1;

      const pv = this._buildHingePreviewFromSpec(b, edgeAxis, inwardAxis, bestSign, faceSign);
      if (!pv) continue;
      if (!b.solid.attributes) b.solid.attributes = {};
      const prev = Array.isArray(b.solid.attributes.cncHoles) ? b.solid.attributes.cncHoles : [];
      const kept = prev.filter((h) => !h || (h.type !== 'hinge_cup' && h.type !== 'hinge_pilot'));
      b.solid.attributes.cncHoles = [...kept, ...pv.holes];
      if (pv.doorSwing) {
        b.solid.attributes.doorSwing = JSON.parse(JSON.stringify(pv.doorSwing));
      }
      totalCups += pv.count;
      appliedPanels++;
    }

    if (appliedPanels === 0) {
      this.app.setStatus('Không tìm thấy cặp Cánh ↔ Hồi nào áp sát nhau để gắn bản lề tự động.');
      return 0;
    }

    if (typeof this.app.model.ensureTag === 'function') {
      this.app.model.ensureTag(layer);
      this.app.model.ensureTag('ABF_MO_CANH');
      if (this.cfg.hingePilotEnabled !== false) {
        this.app.model.ensureTag(String(this.cfg.hingePilotLayer || 'ABF_KM').trim() || 'ABF_KM');
      }
    }
    const after = this.app.model.toJSON();
    this._recordUndo(`Gắn bản lề tự động (${totalCups} chén / ${appliedPanels} cánh)`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(`✔ Đã gắn tự động ${totalCups} bản lề (Layer "${layer}") chỉ trên ${appliedPanels} cánh có Hồi áp sát!`);
    return totalCups;
  }

  clearHingesSelection() {
    const selected = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    const panels = selected.length > 0 ? selected : this.app.model.getVisibleSolids().filter((s) => !s.isFace2D());
    const layer = String(this.cfg.hingeLayer || 'ABF_BLE').trim();
    const pilotLayer = String(this.cfg.hingePilotLayer || 'ABF_KM').trim();
    const isHingeHole = (h) => h && (h.type === 'hinge_cup' || h.type === 'hinge_pilot' || (layer && h.tag === layer) || (pilotLayer && h.tag === pilotLayer));

    let hasAny = false;
    for (const s of panels) {
      if ((Array.isArray(s.attributes?.cncHoles) && s.attributes.cncHoles.some(isHingeHole)) || s.attributes?.doorSwing) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) {
      this.app.setStatus('Không có bản lề nào trong vùng chọn để xóa.');
      return 0;
    }
    const before = this.app.model.toJSON();
    let removed = 0;
    for (const s of panels) {
      if (s.attributes?.doorSwing) {
        delete s.attributes.doorSwing;
      }
      if (!Array.isArray(s.attributes?.cncHoles)) continue;
      const prevLen = s.attributes.cncHoles.length;
      s.attributes.cncHoles = s.attributes.cncHoles.filter((h) => !isHingeHole(h));
      removed += prevLen - s.attributes.cncHoles.length;
    }
    const after = this.app.model.toJSON();
    this._recordUndo(`Xóa bản lề (${removed} lỗ)`, before, after);
    this.app.model.emit('change');
    this.app.setStatus(`Đã xóa ${removed} lỗ bản lề (${layer}).`);
    return removed;
  }

  // =========================================================================
  // TOOL 10: BO GÓC & TRẢI MẶT UỐN CONG (DƯỠNG + XƯƠNG ĐỠ 80mm + TẤM TRẢI XẺ RÃNH ABF_XE_RANH)
  // =========================================================================
  _buildRoundedRectProfile2D(w, d, cornerSet, radiusMm, arcSegs = 32) {
    const r = Math.max(0, Math.min(radiusMm, w * 0.48, d * 0.48));
    const pts = [];
    const pushArc = (cx, cy, a0, a1) => {
      for (let i = 0; i <= arcSegs; i++) {
        const a = a0 + ((a1 - a0) * i) / arcSegs;
        pts.push([Number((cx + Math.cos(a) * r).toFixed(3)), Number((cy + Math.sin(a) * r).toFixed(3))]);
      }
    };

    // Đi ngược chiều kim đồng hồ (CCW) quanh hình chữ nhật [0..w] x [0..d]:
    // 1. Góc Trước-Trái (FL): (0, 0)
    if (cornerSet.has('FL') && r > 1) pushArc(r, r, Math.PI, Math.PI * 1.5);
    else pts.push([0, 0]);

    // 2. Góc Trước-Phải (FR): (w, 0)
    if (cornerSet.has('FR') && r > 1) pushArc(w - r, r, -Math.PI * 0.5, 0);
    else pts.push([w, 0]);

    // 3. Góc Sau-Phải (BR): (w, d)
    if (cornerSet.has('BR') && r > 1) pushArc(w - r, d - r, 0, Math.PI * 0.5);
    else pts.push([w, d]);

    // 4. Góc Sau-Trái (BL): (0, d)
    if (cornerSet.has('BL') && r > 1) pushArc(r, d - r, Math.PI * 0.5, Math.PI);
    else pts.push([0, d]);

    return pts;
  }

  findBendCornerPreview(solid, hitPoint) {
    if (!solid || solid.isFace2D() || !hitPoint) return null;
    const min = solid.bounds.min;
    const max = solid.bounds.max;
    const W = max[0] - min[0];
    const D = max[1] - min[1];
    const H = max[2] - min[2];
    if (W < 60 || D < 60 || H < 40) return null;

    const corners = [
      { key: 'FL', label: 'Trước-Trái', x: min[0], y: min[1] },
      { key: 'FR', label: 'Trước-Phải', x: max[0], y: min[1] },
      { key: 'BR', label: 'Sau-Phải',   x: max[0], y: max[1] },
      { key: 'BL', label: 'Sau-Trái',   x: min[0], y: max[1] },
    ];
    let best = corners[0];
    let bestD = Infinity;
    for (const c of corners) {
      const dist = Math.hypot(hitPoint[0] - c.x, hitPoint[1] - c.y);
      if (dist < bestD) { bestD = dist; best = c; }
    }
    const maxR = Math.max(20, Math.min(W, D) * 0.48);
    const R = Math.max(20, Math.min(Number(this.cfg.bendRadiusMm) || 150, maxR));
    const existingCorners = Array.isArray(solid.attributes?.bendMeta?.corners)
      ? solid.attributes.bendMeta.corners
      : [];

    // Tính trước cung tròn 3D (mặt đỉnh + mặt đáy) & 2 vạch đứng tiếp tuyến để mô phỏng trực quan trước khi bấm bo
    const arcSpec = {
      FL: { cx: min[0] + R, cy: min[1] + R, a0: Math.PI, a1: Math.PI * 1.5 },
      FR: { cx: max[0] - R, cy: min[1] + R, a0: Math.PI * 1.5, a1: Math.PI * 2.0 },
      BR: { cx: max[0] - R, cy: max[1] - R, a0: 0, a1: Math.PI * 0.5 },
      BL: { cx: min[0] + R, cy: max[1] - R, a0: Math.PI * 0.5, a1: Math.PI },
    }[best.key];

    const topArc3D = [];
    const botArc3D = [];
    const segs = 24;
    for (let i = 0; i <= segs; i++) {
      const ang = arcSpec.a0 + (arcSpec.a1 - arcSpec.a0) * (i / segs);
      const px = arcSpec.cx + Math.cos(ang) * R;
      const py = arcSpec.cy + Math.sin(ang) * R;
      topArc3D.push([px, py, max[2]]);
      botArc3D.push([px, py, min[2]]);
    }

    return {
      solid,
      cornerKey: best.key,
      cornerLabel: best.label,
      alreadyRounded: existingCorners.includes(best.key),
      edgeStart: [best.x, best.y, min[2]],
      edgeEnd: [best.x, best.y, max[2]],
      topArc3D,
      botArc3D,
      tan1Bot: botArc3D[0],
      tan1Top: topArc3D[0],
      tan2Bot: botArc3D[botArc3D.length - 1],
      tan2Top: topArc3D[topArc3D.length - 1],
      radiusMm: R,
      bounds: { min: [...min], max: [...max] },
    };
  }

  roundSolidCorner(solid, cornerKey = 'FR') {
    if (!solid || solid.isFace2D()) return false;
    const prevMeta = solid.attributes?.bendMeta || null;
    const min = prevMeta ? prevMeta.min : solid.bounds.min;
    const max = prevMeta ? prevMeta.max : solid.bounds.max;
    const W = max[0] - min[0];
    const D = max[1] - min[1];
    const H = max[2] - min[2];
    if (W < 60 || D < 60 || H < 40) {
      this.app.setStatus('Khối quá nhỏ để bo góc (tối thiểu 60×60×40 mm).');
      return false;
    }

    const cornerSet = new Set(Array.isArray(prevMeta?.corners) ? prevMeta.corners : []);
    if (cornerSet.has(cornerKey)) cornerSet.delete(cornerKey);
    else cornerSet.add(cornerKey);

    const R = Math.max(20, Math.min(Number(this.cfg.bendRadiusMm) || 150, W * 0.48, D * 0.48));
    const prof = this._buildRoundedRectProfile2D(W, D, cornerSet, R, 32);

    const before = this.app.model.toJSON();
    const rounded = new SolidEntity({
      name: cornerSet.size > 0 ? `${(prevMeta?.baseName || solid.name || 'Khoi')}_BoGoc_R${Math.round(R)}` : (prevMeta?.baseName || solid.name || 'Khoi'),
      geomType: 'extruded',
      origin: [min[0], min[1], min[2]],
      axisU: [1, 0, 0],
      axisV: [0, 1, 0],
      axisN: [0, 0, 1],
      profile: prof,
      depth: H,
      kind: solid.kind || 'carcass',
      materialKey: solid.materialKey || 'carcass',
      customMaterial: solid.customMaterial ? { ...solid.customMaterial } : null,
      groupId: solid.groupId || null,
      groupName: solid.groupName || '',
      attributes: {
        bendMeta: {
          baseName: prevMeta?.baseName || solid.name || 'Khoi',
          min: [...min],
          max: [...max],
          corners: Array.from(cornerSet),
          radiusMm: R,
        },
      },
    });

    this.app.model.removeSolid(solid.id, true);
    this.app.model.addSolid(rounded, true);
    this.app.model.setSelection([rounded.id]);
    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(`Bo góc R${Math.round(R)} (${cornerKey})`, before, after);
    this.app.setStatus(
      cornerSet.size > 0
        ? `✔ Bước 1 xong: Đã bo góc ${Array.from(cornerSet).join(', ')} (R${Math.round(R)}mm). Click góc khác để bo thêm hoặc bấm "Bóc kết cấu & Trải mặt uốn cong"!`
        : 'Đã khôi phục lại khối vuông nguyên bản.'
    );
    return true;
  }

  /**
   * Bước 2 + 3: Bóc khối đã bo góc thành:
   *  - 2 tấm Dưỡng bo cong trên/dưới (thụt vào đúng độ dày ván uốn t ở các mặt được bọc)
   *  - Hệ thanh Xương đỡ đứng (bản rộng mặc định 80mm, kẹp giữa 2 dưỡng)
   *  - Phần nan bọc cong 3D hiển thị trực quan
   *  - 1 tấm phẳng trải dài đặt ngay bên cạnh khối (Tam_Trai_Bo_Goc) có sẵn các đường xẻ rãnh CNC (ABF_XE_RANH)
   */
  async unfoldBentBlockSelection() {
    const sel = this.app.model.getSelectedSolids().filter((s) => !s.isFace2D());
    if (sel.length === 0) {
      this.app.setStatus('Hãy chọn khối nguyên hoặc khối đã bo góc trước khi trải mặt.');
      return 0;
    }
    if (!solidKernel.ready) {
      await solidKernel.init();
    }
    const src = sel[0];
    const meta = src.attributes?.bendMeta || null;
    const min = meta ? meta.min : src.bounds.min;
    const max = meta ? meta.max : src.bounds.max;
    const W = max[0] - min[0];
    const D = max[1] - min[1];
    const H = max[2] - min[2];

    const cfg = this.cfg;
    const t = Math.max(5, Number(cfg.bendBoardThkMm) || 17.5);
    const ribW = Math.max(30, Number(cfg.bendRibWidthMm) || 80.0);
    const toolDia = Math.max(2, Number(cfg.bendToolDiaMm) || 5.0);
    const webMm = Math.max(1, Number(cfg.bendWebMm) || 4.0);
    const overhangMm = Number(cfg.bendOverhangMm ?? 3.0);
    const bveOffsetMm = Number(cfg.bendBveOffsetMm ?? 1.0);
    const kerfDepth = Math.max(1, Math.min(t - 0.5, Number(cfg.bendKerfDepthMm) || (t - 2.0)));
    const pitch = Number((toolDia + webMm).toFixed(2)); // VD: 5 + 4 = 9.0 mm
    const layer = String(cfg.bendLayer || 'ABF_XE_RANH').trim() || 'ABF_XE_RANH';

    if (W < 2 * t + 60 || D < 2 * t + 60 || H < 2 * t + 20) {
      this.app.setStatus(`Kích thước khối (${Math.round(W)}×${Math.round(D)}×${Math.round(H)}) quá nhỏ so với độ dày ván ${t}mm.`);
      return 0;
    }

    // Mặc định nếu chưa bo góc nào -> bo góc Trước-Phải (FR) giống mẫu
    const cornersArr = (meta && Array.isArray(meta.corners) && meta.corners.length > 0) ? meta.corners : ['FR'];
    const cornerSet = new Set(cornersArr);
    const R = Math.max(t + 25, Math.min(Number(meta?.radiusMm || cfg.bendRadiusMm) || 150, W * 0.45, D * 0.45));

    const hasFL = cornerSet.has('FL');
    const hasFR = cornerSet.has('FR');
    const hasBL = cornerSet.has('BL');
    const hasBR = cornerSet.has('BR');
    const backOpen = cfg.bendBackOpen !== false;

    // Xác định các mặt được bọc bằng tấm uốn (mặt sau áp tường không bọc nếu backOpen=true)
    const wrapFront = hasFL || hasFR || true;
    const wrapRight = hasFR || hasBR;
    const wrapLeft = hasFL || hasBL;
    const wrapBack = !backOpen && (hasBL || hasBR);

    // Kích thước 2 tấm Dưỡng bo cong (thụt vào t ở những mặt có tấm bọc uốn)
    const dX0 = min[0] + (wrapLeft ? t : 0);
    const dX1 = max[0] - (wrapRight ? t : 0);
    const dY0 = min[1] + (wrapFront ? t : 0);
    const dY1 = max[1] - (wrapBack ? t : 0);
    const dW = dX1 - dX0;
    const dD = dY1 - dY0;
    const rInner = Math.max(15, R - t);

    const grpId = `grp_bend_${Date.now()}`;
    const baseName = meta?.baseName || src.name || 'Khoi_Bo_Goc';
    const grpName = `${baseName}_BoGoc_R${Math.round(R)}`;

    const created = [];
    const duongProf = this._buildRoundedRectProfile2D(dW, dD, cornerSet, rInner, 32);

    // 1. Các thanh Xương đỡ đứng:
    //    - Cao SUỐT phủ bì từ đáy đến đỉnh (min[2] .. max[2]) -> KHẤU XUYÊN HẾT 2 tấm Dưỡng trên & dưới!
    //    - TUYỆT ĐỐI KHÔNG GIAO NHAU ở các góc (xương hông dừng chạm khít mặt trong xương trước/sau).
    const zRib0 = min[2];
    const zRib1 = max[2];
    let ribIdx = 1;
    const ribSolids = [];
    const ribSubPolys = [];
    const addRib = (rx0, ry0, rx1, ry1, labelSuffix = '') => {
      const xa = Math.min(rx0, rx1), xb = Math.max(rx0, rx1);
      const ya = Math.min(ry0, ry1), yb = Math.max(ry0, ry1);
      const sx = xb - xa, sy = yb - ya;
      if (sx < 5 || sy < 5 || zRib1 - zRib0 < 10) return;
      const ribName = `Xuong_Do_${ribIdx++}${labelSuffix ? `_${labelSuffix}` : ''}`;
      ribSolids.push(new SolidEntity({
        name: ribName,
        min: [xa, ya, zRib0],
        max: [xb, yb, zRib1],
        kind: 'carcass',
        materialKey: 'carcass',
        groupId: grpId,
        groupName: grpName,
      }));
      // Đa giác cắt khấu xuyên vào biên dạng 2D của Dưỡng (nới 0.5mm ở cạnh ngoài biên Dưỡng để cắt sạch không dính màng mỏng)
      const lx0 = xa - dX0 - (Math.abs(xa - dX0) < 0.5 ? 0.5 : 0);
      const lx1 = xb - dX0 + (Math.abs(xb - dX1) < 0.5 ? 0.5 : 0);
      const ly0 = ya - dY0 - (Math.abs(ya - dY0) < 0.5 ? 0.5 : 0);
      const ly1 = yb - dY0 + (Math.abs(yb - dY1) < 0.5 ? 0.5 : 0);
      ribSubPolys.push([
        [lx0, ly0],
        [lx1, ly0],
        [lx1, ly1],
        [lx0, ly1],
      ]);
    };

    const effRibW = Math.min(ribW, Math.max(35, dW * 0.25), Math.max(35, dD * 0.25));
    // a) Xương mặt trước (trái, phải sát cung cong, và giữa nếu dài)
    const fStartX = dX0 + (hasFL ? rInner : 0);
    const fEndX = dX1 - (hasFR ? rInner : 0);
    let hasFrontLeftRib = false;
    let hasFrontRightRib = false;
    if (fEndX - fStartX >= effRibW) {
      addRib(fStartX, dY0, fStartX + effRibW, dY0 + t, 'Truoc_Trai');
      hasFrontLeftRib = !hasFL;
      if (fEndX - fStartX >= effRibW * 2 + 40) {
        addRib(fEndX - effRibW, dY0, fEndX, dY0 + t, 'Truoc_Phai');
        hasFrontRightRib = !hasFR;
      }
      if (fEndX - fStartX > 650) {
        const mx = (fStartX + fEndX) * 0.5;
        addRib(mx - effRibW * 0.5, dY0, mx + effRibW * 0.5, dY0 + t, 'Truoc_Giua');
      }
    }
    // b) Xương mặt sau (áp tường: 2 góc sau)
    const bStartX = dX0 + (hasBL ? rInner : 0);
    const bEndX = dX1 - (hasBR ? rInner : 0);
    let hasBackLeftRib = false;
    let hasBackRightRib = false;
    if (bEndX - bStartX >= effRibW * 2 + 40) {
      addRib(bStartX, dY1 - t, bStartX + effRibW, dY1, 'Sau_Trai');
      addRib(bEndX - effRibW, dY1 - t, bEndX, dY1, 'Sau_Phai');
      hasBackLeftRib = !hasBL;
      hasBackRightRib = !hasBR;
    }
    // c) Xương hông phải — dừng chạm khít mặt trong xương trước/sau, KHÔNG giao nhau!
    const rStartY = hasFR ? (dY0 + rInner) : (hasFrontRightRib ? dY0 + t : dY0);
    const rEndY = hasBR ? (dY1 - rInner) : (hasBackRightRib ? dY1 - t : dY1);
    if (rEndY - rStartY >= effRibW) {
      addRib(dX1 - t, rStartY, dX1, rStartY + effRibW, 'Hong_Phai_1');
      if (rEndY - rStartY >= effRibW * 2 + 40) {
        addRib(dX1 - t, rEndY - effRibW, dX1, rEndY, 'Hong_Phai_2');
      }
    }
    // d) Xương hông trái — dừng chạm khít mặt trong xương trước/sau, KHÔNG giao nhau!
    const lStartY = hasFL ? (dY0 + rInner) : (hasFrontLeftRib ? dY0 + t : dY0);
    const lEndY = hasBL ? (dY1 - rInner) : (hasBackLeftRib ? dY1 - t : dY1);
    if (lEndY - lStartY >= effRibW) {
      addRib(dX0, lStartY, dX0 + t, lStartY + effRibW, 'Hong_Trai_1');
      if (lEndY - lStartY >= effRibW * 2 + 40) {
        addRib(dX0, lEndY - effRibW, dX0 + t, lEndY, 'Hong_Trai_2');
      }
    }

    // 2. Cắt KHẤU XUYÊN HẾT các vị trí xương ra khỏi biên dạng 2D của 2 tấm Dưỡng trên & dưới!
    let notchedDuongProf = duongProf;
    if (ribSubPolys.length > 0 && solidKernel.isReady()) {
      const subRes = solidKernel.booleanPolygon2D('subtract', duongProf, ribSubPolys);
      if (Array.isArray(subRes) && subRes.length >= 3) {
        notchedDuongProf = subRes;
      }
    }

    const duongDuoi = new SolidEntity({
      name: 'Duong_Bo_Cong_Duoi',
      geomType: 'extruded',
      origin: [dX0, dY0, min[2]],
      axisU: [1, 0, 0], axisV: [0, 1, 0], axisN: [0, 0, 1],
      profile: notchedDuongProf,
      depth: t,
      kind: 'carcass',
      materialKey: 'carcass',
      groupId: grpId,
      groupName: grpName,
    });
    const duongTren = new SolidEntity({
      name: 'Duong_Bo_Cong_Tren',
      geomType: 'extruded',
      origin: [dX0, dY0, max[2] - t],
      axisU: [1, 0, 0], axisV: [0, 1, 0], axisN: [0, 0, 1],
      profile: notchedDuongProf,
      depth: t,
      kind: 'carcass',
      materialKey: 'carcass',
      groupId: grpId,
      groupName: grpName,
    });
    created.push(duongDuoi, duongTren, ...ribSolids);

    // 3. Tính chiều dài khai triển tấm bọc uốn cong (trục trung hòa gần mặt ngoài R_neutral = R - 1.0mm)
    const rNeutral = Math.max(10, R - 1.0);
    const arcLen = (Math.PI * 0.5) * rNeutral;
    const straightFrontLen = Math.max(0, W - (hasFL ? R : 0) - (hasFR ? R : 0));
    const straightLeftLen = wrapLeft ? Math.max(0, D - (hasFL ? R : 0) - (hasBL ? R : 0)) : 0;
    const straightRightLen = wrapRight ? Math.max(0, D - (hasFR ? R : 0) - (hasBR ? R : 0)) : 0;

    // Danh sách các vùng cung cong [startU, endU] dọc theo chiều dài tấm trải phẳng
    const arcZones = [];
    let cursorU = 0;
    if (wrapLeft) cursorU += straightLeftLen;
    if (hasFL) {
      arcZones.push([cursorU, cursorU + arcLen]);
      cursorU += arcLen;
    }
    cursorU += straightFrontLen;
    if (hasFR) {
      arcZones.push([cursorU, cursorU + arcLen]);
      cursorU += arcLen;
    }
    if (wrapRight) cursorU += straightRightLen;
    const totalUnfoldLen = Number(Math.max(100, cursorU).toFixed(1));

    // 4. Dựng TẤM TRẢI PHẲNG XẺ RÃNH CNC (Tam_Trai_Bo_Goc) đặt ngay bên cạnh khối:
    //    - Đường ZIGZAG liền mạch (ABF_XE_RANH): ăn QUA mép ván +3mm cả 2 đầu trên/dưới (khử bán kính dao như rãnh LED!)
    //    - 2 Đường bảo vệ trên & dưới (ABF_BVE): cách mép ván LÊN +1mm (ra ngoài mép ván 1mm cả trên & dưới)
    const flatX0 = max[0] + 60;
    const flatY0 = min[1];
    const flatZ0 = min[2];
    const zZigBot = Number((flatZ0 - overhangMm).toFixed(3));
    const zZigTop = Number((flatZ0 + H + overhangMm).toFixed(3));
    const zBveBot = Number((flatZ0 - bveOffsetMm).toFixed(3));
    const zBveTop = Number((flatZ0 + H + bveOffsetMm).toFixed(3));
    const bveLayer = 'ABF_BVE';
    const kerfGrooves = [];
    let totalVerticalCuts = 0;

    for (let zi = 0; zi < arcZones.length; zi++) {
      const [uA, uB] = arcZones[zi];
      const span = uB - uA;
      const nCuts = Math.max(2, Math.floor(span / pitch) + 1);
      const usedSpan = (nCuts - 1) * pitch;
      const startU = uA + (span - usedSpan) * 0.5;
      const endU = startU + usedSpan;
      totalVerticalCuts += nCuts;

      // a) Đường ZIGZAG liền mạch (ABF_XE_RANH): ăn qua mép ván +3mm cả 2 đầu trên dưới
      const zigzagPts3D = [];
      for (let i = 0; i < nCuts; i++) {
        const xPos = Number((flatX0 + startU + i * pitch).toFixed(3));
        if (i % 2 === 0) {
          zigzagPts3D.push([xPos, flatY0 + t, zZigTop]);
          zigzagPts3D.push([xPos, flatY0 + t, zZigBot]);
        } else {
          zigzagPts3D.push([xPos, flatY0 + t, zZigBot]);
          zigzagPts3D.push([xPos, flatY0 + t, zZigTop]);
        }
      }
      kerfGrooves.push({
        layer,
        instance: layer,
        displayName: `Zigzag_Xe_Ranh_${zi + 1}`,
        center: [flatX0 + (startU + endU) * 0.5, flatY0 + t, flatZ0 + H * 0.5],
        normal: [0, 1, 0],
        uAxis: [1, 0, 0],
        vAxis: [0, 0, 1],
        lenMm: Math.max(10, usedSpan),
        widthMm: Math.max(10, zZigTop - zZigBot),
        overhangMm,
        isPolyline: true,
        points3D: zigzagPts3D,
      });

      // b) 2 Đường bảo vệ trên & dưới (layer ABF_BVE) cách mép ván ra ngoài +1mm cả trên & dưới
      const bveSpan = Math.max(10, usedSpan + toolDia * 2);
      const bveMidX = flatX0 + (startU + endU) * 0.5;
      kerfGrooves.push({
        layer: bveLayer,
        instance: bveLayer,
        displayName: `Bao_Ve_Tren_${zi + 1}`,
        center: [bveMidX, flatY0 + t, zBveTop],
        normal: [0, 1, 0],
        uAxis: [1, 0, 0],
        vAxis: [0, 0, 1],
        lenMm: bveSpan,
        widthMm: toolDia,
        isCenterline: true,
      });
      kerfGrooves.push({
        layer: bveLayer,
        instance: bveLayer,
        displayName: `Bao_Ve_Duoi_${zi + 1}`,
        center: [bveMidX, flatY0 + t, zBveBot],
        normal: [0, 1, 0],
        uAxis: [1, 0, 0],
        vAxis: [0, 0, 1],
        lenMm: bveSpan,
        widthMm: toolDia,
        isCenterline: true,
      });
    }

    const flatPanel = new SolidEntity({
      name: `Tam_Trai_Bo_Goc_${Math.round(totalUnfoldLen)}x${Math.round(H)}`,
      min: [flatX0, flatY0, flatZ0],
      max: [flatX0 + totalUnfoldLen, flatY0 + t, flatZ0 + H],
      kind: 'door',
      materialKey: 'door',
      groupId: grpId,
      groupName: grpName,
      attributes: {
        cncGrooves: kerfGrooves,
        bendUnfoldInfo: {
          radiusMm: R,
          totalUnfoldLen,
          pitchMm: pitch,
          toolDiaMm: toolDia,
          webMm: webMm,
          overhangMm,
          bveOffsetMm,
          kerfDepthMm: kerfDepth,
          kerfCount: totalVerticalCuts,
        },
      },
    });
    created.push(flatPanel);

    const before = this.app.model.toJSON();
    this.app.model.removeSolid(src.id, true);
    this.app.model.groups.set(grpId, { id: grpId, name: grpName });
    for (const s of created) this.app.model.addSolid(s, true);
    if (typeof this.app.model.ensureTag === 'function') {
      this.app.model.ensureTag(layer);
      this.app.model.ensureTag(bveLayer);
    }
    this.app.model.setSelection(created.map((s) => s.id));
    this.app.model.emit('change');
    const after = this.app.model.toJSON();
    this._recordUndo(`Trải mặt bo góc R${Math.round(R)} (${totalVerticalCuts} đường zigzag)`, before, after);

    this.app.setStatus(
      `✔ Đã bóc kết cấu: 2 Dưỡng cong (khấu xuyên hết xương) + ${ribIdx - 1} Xương đỡ (${ribW}mm) + Tấm trải ${Math.round(totalUnfoldLen)}×${Math.round(H)}mm (Zigzag ${layer} ăn qua ván +${overhangMm}mm + 2 đường ${bveLayer} cách mép +${bveOffsetMm}mm)!`
    );
    return created.length;
  }
}
