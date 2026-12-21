// SanXuatStudioBuilders.js — Bộ dựng đầy đủ 4 nhóm sản phẩm chuẩn SanXuat CNC (100% tương đương bản SketchUp PC)
// 1. Tủ Áo (C1 + C2 + Chân đế + Phào nóc + Cánh mở / Cánh lùa)
// 2. Tủ Bếp (Tủ dưới xà trên / Tủ trên nóc liền + chia nhiều khoang rời)
// 3. Giường (Vai kẹp + Đầu giường hộp + Thang ngang + Giát + Ngăn kéo hông)
// 4. Bàn (5 Template phổ thông: 1 hộc, 2 hồi cổ điển, 2 hộc giám đốc, Bàn học giá sách, Bàn trang điểm)

import { SolidEntity } from './SceneModel.js';

function makeBox(name, min, max, kind, grpId, grpName) {
  const xa = Math.min(min[0], max[0]), xb = Math.max(min[0], max[0]);
  const ya = Math.min(min[1], max[1]), yb = Math.max(min[1], max[1]);
  const za = Math.min(min[2], max[2]), zb = Math.max(min[2], max[2]);
  if (xb - xa < 1 || yb - ya < 1 || zb - za < 1) return null;
  return new SolidEntity({
    name,
    min: [xa, ya, za],
    max: [xb, yb, zb],
    kind,
    materialKey: kind,
    groupId: grpId,
    groupName: grpName,
  });
}

function addDrawerBox(items, prefix, x0, x1, yFront, yBack, z0, z1, T, backT, grpId, grpName) {
  const push = (n, a, b, k = 'carcass') => {
    const s = makeBox(n, a, b, k, grpId, grpName);
    if (s) items.push(s);
  };
  const clearance = 13; // Ray bi 13mm mỗi bên
  const bx0 = x0 + clearance;
  const bx1 = x1 - clearance;
  const by0 = yFront + T + 4;
  const by1 = Math.max(by0 + 120, yBack - 25);
  const bz0 = z0 + 10;
  const bz1 = Math.max(bz0 + 60, z1 - 22);

  // Mặt ngăn kéo (Cánh)
  push(`${prefix}_Mat_NK`, [x0 + 2, yFront, z0 + 2], [x1 - 2, yFront + T, z1 - 2], 'door');
  // 2 thành hông + trước + sau + đáy hộp NK
  if (bx1 - bx0 > 2 * T + 20) {
    push(`${prefix}_Thanh_Trai`, [bx0, by0, bz0], [bx0 + T, by1, bz1]);
    push(`${prefix}_Thanh_Phai`, [bx1 - T, by0, bz0], [bx1, by1, bz1]);
    push(`${prefix}_Thanh_Truoc`, [bx0 + T, by0, bz0], [bx1 - T, by0 + T, bz1]);
    push(`${prefix}_Thanh_Sau`, [bx0 + T, by1 - T, bz0], [bx1 - T, by1, bz1]);
    push(`${prefix}_Day_NK`, [bx0 + T, by0 + T, bz0 + 6], [bx1 - T, by1 - T, bz0 + 6 + backT], 'back');
  }
}

export function buildWardrobePanels(p) {
  const W = Math.max(300, Number(p.w) || 1800);
  const D = Math.max(250, Number(p.d) || 600);
  const H = Math.max(600, Number(p.h) || 2860);
  const T = Math.max(9, Number(p.tCarcass) || 17.5);
  const tDoor = Math.max(9, Number(p.tDoor) || 17.5);
  const tBack = Math.max(3, Number(p.tBack) || 7.0);
  const gap = Math.max(0, Number(p.doorGap) ?? 3);

  const plinthType = p.plinthType || 'side_to_floor'; // side_to_floor | separate | none
  const plinthH = plinthType === 'none' ? 0 : Math.max(20, Number(p.plinthH) || 50);
  const hasCrown = p.hasCrown !== false;
  const crownH = hasCrown ? Math.max(25, Number(p.crownH) || 60) : 0;

  const hasUpper = p.hasUpper !== false;
  const upperH = hasUpper ? Math.max(220, Math.min(H - plinthH - crownH - 400, Number(p.upperH) || 600)) : 0;
  const bayCount = Math.max(1, Math.min(8, parseInt(p.bayCount ?? 2, 10) || 2));
  const shelfCount = Math.max(0, Math.min(12, parseInt(p.shelfCount ?? 0, 10) || 0));
  const upperBayCount = Math.max(1, Math.min(8, parseInt(p.upperBayCount ?? 4, 10) || 4));

  const doorType = p.doorType || 'hinged'; // hinged | sliding | none
  const lowerDoorCount = Math.max(0, Math.min(12, parseInt(p.lowerDoorCount ?? 4, 10) || 0));
  const upperDoorCount = Math.max(0, Math.min(12, parseInt(p.upperDoorCount ?? 4, 10) || 0));

  const grpId = `grp_wardrobe_${Date.now()}`;
  const grpName = `Tu_Ao_${W}x${D}x${H}`;
  const items = [];
  const push = (n, a, b, k = 'carcass') => {
    const s = makeBox(n, a, b, k, grpId, grpName);
    if (s) items.push(s);
  };

  const zTopCarcass = H - crownH;
  const zC1Top = hasUpper ? (zTopCarcass - upperH) : zTopCarcass;
  const yDoorRecess = doorType === 'sliding' ? 80 : tDoor;
  const yBackPos = D - 10 - tBack;

  // --- C1: THÙNG DƯỚI ---
  const zSideStart = plinthType === 'side_to_floor' ? 0 : plinthH;
  push('C1_Hoi_Trai', [0, 0, zSideStart], [T, D, zC1Top]);
  push('C1_Hoi_Phai', [W - T, 0, zSideStart], [W, D, zC1Top]);
  push('C1_Day', [T, 0, plinthH], [W - T, D, plinthH + T]);
  push('C1_Noc', [T, 0, zC1Top - T], [W - T, D, zC1Top]);

  // Chân đế (trước + sau + 2 chân giữa)
  if (plinthH >= 20) {
    const px0 = plinthType === 'side_to_floor' ? T : 0;
    const px1 = plinthType === 'side_to_floor' ? W - T : W;
    push('C1_Chan_Truoc', [px0, 20, 0], [px1, 20 + T, plinthH]);
    push('C1_Chan_Sau', [px0, D - T - 20, 0], [px1, D - 20, plinthH]);
    const spanX = px1 - px0;
    if (spanX > 800) {
      const m1 = px0 + spanX / 3;
      const m2 = px0 + (spanX * 2) / 3;
      push('C1_Chan_Giua_1', [m1 - T * 0.5, 20 + T, 0], [m1 + T * 0.5, D - T - 20, plinthH]);
      push('C1_Chan_Giua_2', [m2 - T * 0.5, 20 + T, 0], [m2 + T * 0.5, D - T - 20, plinthH]);
    }
  }

  // Hậu C1
  push('C1_Hau', [T, yBackPos, plinthH + T], [W - T, yBackPos + tBack, zC1Top - T], 'back');

  // Hồi giữa C1 & Đợt ngang từng khoang C1
  const innerW = W - 2 * T;
  const bayW = (innerW - (bayCount - 1) * T) / bayCount;
  const yInnerFront = doorType === 'sliding' ? yDoorRecess : 20;

  for (let i = 1; i < bayCount; i++) {
    const xDiv = T + i * bayW + (i - 1) * T;
    push(`C1_Hoi_Giua_${i}`, [xDiv, yInnerFront, plinthH + T], [xDiv + T, yBackPos, zC1Top - T]);
  }

  if (shelfCount > 0) {
    const zMin = plinthH + T;
    const zMax = zC1Top - T;
    const step = (zMax - zMin - shelfCount * T) / (shelfCount + 1);
    for (let b = 0; b < bayCount; b++) {
      const bx0 = T + b * (bayW + T);
      const bx1 = bx0 + bayW;
      for (let s = 0; s < shelfCount; s++) {
        const z0 = zMin + step * (s + 1) + s * T;
        push(`C1_K${b + 1}_Dot_${s + 1}`, [bx0, yInnerFront + 5, z0], [bx1, yBackPos, z0 + T]);
      }
    }
  }

  // Cánh dưới C1
  if (doorType !== 'none' && lowerDoorCount > 0) {
    if (doorType === 'sliding') {
      const overlap = 20;
      const dw = (W - 2 * T + overlap * (lowerDoorCount - 1)) / lowerDoorCount;
      for (let i = 0; i < lowerDoorCount; i++) {
        const x0 = T + i * (dw - overlap);
        const y0 = (i % 2 === 0) ? 12 : (12 + tDoor + 16);
        push(`C1_Canh_Lua_${i + 1}`, [x0, y0, plinthH + T + 2], [x0 + dw, y0 + tDoor, zC1Top - T - 2], 'door');
      }
    } else {
      const dw = (W - gap * (lowerDoorCount + 1)) / lowerDoorCount;
      for (let i = 0; i < lowerDoorCount; i++) {
        const x0 = gap + i * (dw + gap);
        push(`C1_Canh_${i + 1}`, [x0, -tDoor - 2, plinthH + 2], [x0 + dw, -2, zC1Top - 2], 'door');
      }
    }
  }

  // --- C2: KHOANG TRÊN RỜI ---
  if (hasUpper && upperH >= 200) {
    const zU0 = zC1Top;
    const zU1 = zTopCarcass;
    push('C2_Hoi_Trai', [0, 0, zU0], [T, D, zU1]);
    push('C2_Hoi_Phai', [W - T, 0, zU0], [W, D, zU1]);
    push('C2_Day', [T, 0, zU0], [W - T, D, zU0 + T]);
    push('C2_Noc', [T, 0, zU1 - T], [W - T, D, zU1]);
    push('C2_Hau', [T, yBackPos, zU0 + T], [W - T, yBackPos + tBack, zU1 - T], 'back');

    const uBayW = (W - 2 * T - (upperBayCount - 1) * T) / upperBayCount;
    for (let i = 1; i < upperBayCount; i++) {
      const xDiv = T + i * uBayW + (i - 1) * T;
      push(`C2_Hoi_Giua_${i}`, [xDiv, 20, zU0 + T], [xDiv + T, yBackPos, zU1 - T]);
    }

    if (doorType !== 'none' && upperDoorCount > 0) {
      const udw = (W - gap * (upperDoorCount + 1)) / upperDoorCount;
      for (let i = 0; i < upperDoorCount; i++) {
        const x0 = gap + i * (udw + gap);
        push(`C2_Canh_${i + 1}`, [x0, -tDoor - 2, zU0 + 2], [x0 + udw, -2, zU1 - 2], 'door');
      }
    }
  }

  // --- PHÀO NÓC ---
  if (crownH >= 25) {
    push('Phao_Noc_Truoc', [0, -tDoor - 2, zTopCarcass], [W, -2, H], 'door');
    push('Chan_Phao_Noc', [T, 0, zTopCarcass], [W - T, 60, zTopCarcass + T]);
  }

  return { grpId, grpName, items };
}

export function buildKitchenPanels(p) {
  const kType = p.kType || 'base'; // base | upper
  const W = Math.max(300, Number(p.w) || 2000);
  const D = Math.max(250, Number(p.d) || (kType === 'upper' ? 350 : 580));
  const H = Math.max(350, Number(p.h) || (kType === 'upper' ? 750 : 810));
  const T = Math.max(9, Number(p.tCarcass) || 17.5);
  const tDoor = Math.max(9, Number(p.tDoor) || 17.5);
  const tBack = Math.max(3, Number(p.tBack) || 7.0);
  const gap = Math.max(0, Number(p.doorGap) ?? 3);
  const plinthH = kType === 'upper' ? 0 : Math.max(0, Number(p.plinthH) ?? 100);
  const shelfCount = Math.max(0, Math.min(6, parseInt(p.shelfCount ?? 1, 10) || 0));
  const doorCountOverride = Math.max(0, parseInt(p.doorCount ?? 0, 10) || 0);
  const noDoor = !!p.noDoor;

  // Danh sách độ rộng từng khoang (cục rời)
  let widths = [];
  if (p.splitMode === 'custom' && String(p.customWidths || '').trim()) {
    widths = String(p.customWidths).split(',').map((s) => parseFloat(s.trim())).filter((n) => n >= 200);
    const sum = widths.reduce((a, b) => a + b, 0);
    if (W - sum >= 200) widths.push(W - sum);
  }
  if (widths.length === 0) {
    const cnt = Math.max(1, Math.min(12, parseInt(p.moduleCount ?? 2, 10) || 2));
    const mw = W / cnt;
    for (let i = 0; i < cnt; i++) widths.push(mw);
  }

  const grpId = `grp_kitchen_${Date.now()}`;
  const grpName = `Tu_Bep_${kType === 'upper' ? 'Tren' : 'Duoi'}_${W}x${D}x${H}`;
  const items = [];
  const push = (n, a, b, k = 'carcass') => {
    const s = makeBox(n, a, b, k, grpId, grpName);
    if (s) items.push(s);
  };

  let curX = 0;
  const yBack = D - 10 - tBack;
  widths.forEach((mw, idx) => {
    const pre = `K${idx + 1}`;
    const x0 = curX;
    const x1 = curX + mw;
    curX = x1;

    push(`${pre}_Hoi_Trai`, [x0, 0, 0], [x0 + T, D, H]);
    push(`${pre}_Hoi_Phai`, [x1 - T, 0, 0], [x1, D, H]);
    push(`${pre}_Day`, [x0 + T, 0, plinthH], [x1 - T, D, plinthH + T]);

    if (kType === 'base') {
      // Tủ bếp dưới: Xà trước đứng 70mm + Xà sau đứng 150mm
      push(`${pre}_Xa_Truoc`, [x0 + T, 0, H - 70], [x1 - T, T, H]);
      push(`${pre}_Xa_Sau`, [x0 + T, D - T, H - 150], [x1 - T, D, H]);
      if (plinthH >= 30) {
        push(`${pre}_Chan_Truoc`, [x0 + T, 35, 0], [x1 - T, 35 + T, plinthH]);
        push(`${pre}_Chan_Sau`, [x0 + T, D - T - 35, 0], [x1 - T, D - 35, plinthH]);
      }
    } else {
      push(`${pre}_Noc`, [x0 + T, 0, H - T], [x1 - T, D, H]);
    }

    push(`${pre}_Hau`, [x0 + T, yBack, plinthH + T], [x1 - T, yBack + tBack, H - T], 'back');

    if (shelfCount > 0) {
      const zMin = plinthH + T;
      const zMax = kType === 'base' ? H - 70 : H - T;
      const step = (zMax - zMin - shelfCount * T) / (shelfCount + 1);
      for (let s = 0; s < shelfCount; s++) {
        const z0 = zMin + step * (s + 1) + s * T;
        push(`${pre}_Dot_${s + 1}`, [x0 + T, 20, z0], [x1 - T, yBack, z0 + T]);
      }
    }

    if (!noDoor) {
      const dc = doorCountOverride > 0 ? doorCountOverride : (mw >= 650 ? 2 : 1);
      const dw = (mw - gap * (dc + 1)) / dc;
      for (let d = 0; d < dc; d++) {
        const dx0 = x0 + gap + d * (dw + gap);
        push(`${pre}_Canh_${d + 1}`, [dx0, -tDoor - 2, plinthH + 2], [dx0 + dw, -2, H - 2], 'door');
      }
    }
  });

  return { grpId, grpName, items };
}

export function buildBedPanels(p) {
  const mW = Math.max(900, Number(p.w) || 1800);
  const mD = Math.max(1600, Number(p.d) || 2000);
  const railH = Math.max(240, Number(p.railH) || 300);
  const headH = Math.max(500, Number(p.headH) || 900);
  const slats = Math.max(1, Math.min(8, parseInt(p.slats ?? 2, 10) || 2));
  const drawerSide = p.drawerSide || 'none'; // none | left | right | both
  const drawerCount = Math.max(1, Math.min(3, parseInt(p.drawers ?? 2, 10) || 2));
  const T = Math.max(9, Number(p.tCarcass) || 17.5);
  const tBack = Math.max(3, Number(p.tBack) || 7.0);

  const railThk = T * 2; // Vai kẹp đôi 35mm
  const headThk = 100;
  const totalW = mW + 2 * railThk;
  const totalD = mD + headThk + railThk;

  const grpId = `grp_bed_${Date.now()}`;
  const grpName = `Giuong_${mW}x${mD}`;
  const items = [];
  const push = (n, a, b, k = 'carcass') => {
    const s = makeBox(n, a, b, k, grpId, grpName);
    if (s) items.push(s);
  };

  // Đầu giường hộp (phía sau Y = mD + railThk .. totalD)
  const yHead0 = mD + railThk;
  push('Dau_Giuong_Truoc', [0, yHead0, 0], [totalW, yHead0 + T, headH]);
  push('Dau_Giuong_Sau', [0, totalD - T, 0], [totalW, totalD, headH]);
  push('Dau_Giuong_Noc', [0, yHead0, headH - T], [totalW, totalD, headH]);
  push('Dau_Giuong_Hoi_Trai', [0, yHead0 + T, 0], [T, totalD - T, headH - T]);
  push('Dau_Giuong_Hoi_Phai', [totalW - T, yHead0 + T, 0], [totalW, totalD - T, headH - T]);

  // Vai đuôi giường (phía trước Y = 0..railThk)
  push('Vai_Duoi_Ngoai', [0, 0, 0], [totalW, T, railH]);
  push('Vai_Duoi_Trong', [railThk, T, 0], [totalW - railThk, railThk, railH]);

  // 2 Vai hông kẹp đôi
  push('Vai_Trai_Ngoai', [0, T, 0], [T, yHead0, railH]);
  push('Vai_Trai_Trong', [T, railThk, 0], [railThk, yHead0, railH]);
  push('Vai_Phai_Ngoai', [totalW - T, T, 0], [totalW, yHead0, railH]);
  push('Vai_Phai_Trong', [totalW - railThk, railThk, 0], [totalW - T, yHead0, railH]);

  // Thang ngang + Thang giữa + 2 tấm Giát phản
  const slatZ0 = railH - 80;
  const slatZ1 = railH - T - 20;
  const stepY = mD / (slats + 1);
  for (let i = 1; i <= slats; i++) {
    const y = railThk + stepY * i;
    push(`Thang_Ngang_${i}`, [railThk, y - T * 0.5, slatZ0], [totalW - railThk, y + T * 0.5, slatZ1]);
  }
  push('Thang_Giua', [totalW * 0.5 - T * 0.5, railThk, 0], [totalW * 0.5 + T * 0.5, yHead0, slatZ1]);

  // 2 tấm Giát giường nằm trên thang
  const giatZ0 = slatZ1;
  const giatZ1 = giatZ0 + T;
  const halfD = mD * 0.5;
  push('Giat_Giuong_1', [railThk + 2, railThk + 2, giatZ0], [totalW - railThk - 2, railThk + halfD - 2, giatZ1]);
  push('Giat_Giuong_2', [railThk + 2, railThk + halfD + 2, giatZ0], [totalW - railThk - 2, yHead0 - 2, giatZ1]);

  // Ngăn kéo hông (chừa 400mm phía đầu giường cho táp)
  const buildSideDrawers = (side) => {
    const yStart = railThk + 40;
    const yEnd = yHead0 - 400;
    const span = yEnd - yStart;
    if (span < 300) return;
    const dw = span / drawerCount;
    for (let i = 0; i < drawerCount; i++) {
      const y0 = yStart + i * dw + 3;
      const y1 = yStart + (i + 1) * dw - 3;
      if (side === 'left') {
        push(`NK_Trai_${i + 1}_Mat`, [-T, y0, 20], [0, y1, railH - 40], 'door');
        push(`NK_Trai_${i + 1}_Hop`, [railThk, y0 + 15, 25], [railThk + 420, y1 - 15, railH - 60], 'carcass');
      } else {
        push(`NK_Phai_${i + 1}_Mat`, [totalW, y0, 20], [totalW + T, y1, railH - 40], 'door');
        push(`NK_Phai_${i + 1}_Hop`, [totalW - railThk - 420, y0 + 15, 25], [totalW - railThk, y1 - 15, railH - 60], 'carcass');
      }
    }
  };
  if (drawerSide === 'left' || drawerSide === 'both') buildSideDrawers('left');
  if (drawerSide === 'right' || drawerSide === 'both') buildSideDrawers('right');

  return { grpId, grpName, items };
}

export function buildDeskPanels(p) {
  const tpl = p.template || 'one_pedestal';
  const W = Math.max(700, Number(p.w) || 1200);
  const D = Math.max(380, Number(p.d) || 600);
  const H = Math.max(650, Number(p.h) || 750);
  const T = Math.max(9, Number(p.tCarcass) || 17.5);
  const tBack = Math.max(3, Number(p.tBack) || 7.0);
  const pedW = Math.max(300, Math.min(W * 0.45, Number(p.pedW) || 400));
  const pedSide = p.pedSide || 'right';
  const drwCnt = Math.max(1, Math.min(5, parseInt(p.drawerCount ?? 3, 10) || 3));
  const apronH = Math.max(150, Math.min(H - 120, Number(p.apronH) || 300));
  const shelfH = Math.max(500, Number(p.shelfH) || 850);

  const grpId = `grp_desk_${Date.now()}`;
  const grpName = `Ban_${tpl}_${W}x${D}x${H}`;
  const items = [];
  const push = (n, a, b, k = 'carcass') => {
    const s = makeBox(n, a, b, k, grpId, grpName);
    if (s) items.push(s);
  };

  // Mặt bàn phủ bì
  push('Mat_Ban', [0, 0, H - T], [W, D, H]);

  const addPedestal = (pre, x0, x1) => {
    const plinth = 50;
    push(`${pre}_Hoi_Trai`, [x0, 0, 0], [x0 + T, D, H - T]);
    push(`${pre}_Hoi_Phai`, [x1 - T, 0, 0], [x1, D, H - T]);
    push(`${pre}_Day`, [x0 + T, 0, plinth], [x1 - T, D, plinth + T]);
    push(`${pre}_Hau`, [x0 + T, D - 10 - tBack, plinth + T], [x1 - T, D - 10, H - T], 'back');
    push(`${pre}_Chan_Truoc`, [x0 + T, 25, 0], [x1 - T, 25 + T, plinth]);
    const hAvail = (H - T) - (plinth + T);
    const dh = hAvail / drwCnt;
    for (let i = 0; i < drwCnt; i++) {
      const z0 = plinth + T + i * dh;
      const z1 = z0 + dh;
      addDrawerBox(items, `${pre}_NK_${i + 1}`, x0 + T, x1 - T, 0, D - 20, z0, z1, T, tBack, grpId, grpName);
    }
  };

  if (tpl === 'double_pedestal') {
    addPedestal('Hoc_Trai', 0, pedW);
    addPedestal('Hoc_Phai', W - pedW, W);
    push('Yem_Sau', [pedW, D - T - 30, H - T - apronH], [W - pedW, D - 30, H - T]);
  } else if (tpl === 'classic_yem') {
    push('Hoi_Trai', [0, 0, 0], [T, D, H - T]);
    push('Hoi_Phai', [W - T, 0, 0], [W, D, H - T]);
    push('Yem_Sau', [T, D - T - 30, H - T - apronH], [W - T, D - 30, H - T]);
    // Ngăn kéo dưới mặt bàn
    const nkH = 120;
    push('Day_Khoang_NK', [T, 0, H - T - nkH - T], [W - T, D - 30, H - T - nkH]);
    const nw = (W - 2 * T) / Math.min(3, drwCnt);
    for (let i = 0; i < Math.min(3, drwCnt); i++) {
      addDrawerBox(items, `NK_DuoiMat_${i + 1}`, T + i * nw, T + (i + 1) * nw, 0, D - 40, H - T - nkH, H - T, T, tBack, grpId, grpName);
    }
  } else {
    // one_pedestal | study_bookshelf | vanity_table
    if (pedSide === 'left') {
      addPedestal('Hoc_Trai', 0, pedW);
      push('Hoi_Phai', [W - T, 0, 0], [W, D, H - T]);
      push('Yem_Sau', [pedW, D - T - 30, H - T - apronH], [W - T, D - 30, H - T]);
      if (tpl === 'vanity_table') {
        const nkH = 110;
        push('Day_NK_MyPham', [pedW, 0, H - T - nkH - T], [W - T, D - 30, H - T - nkH]);
        addDrawerBox(items, 'NK_MyPham', pedW, W - T, 0, D - 40, H - T - nkH, H - T, T, tBack, grpId, grpName);
      }
    } else {
      push('Hoi_Trai', [0, 0, 0], [T, D, H - T]);
      addPedestal('Hoc_Phai', W - pedW, W);
      push('Yem_Sau', [T, D - T - 30, H - T - apronH], [W - pedW, D - 30, H - T]);
      if (tpl === 'vanity_table') {
        const nkH = 110;
        push('Day_NK_MyPham', [T, 0, H - T - nkH - T], [W - pedW, D - 30, H - T - nkH]);
        addDrawerBox(items, 'NK_MyPham', T, W - pedW, 0, D - 40, H - T - nkH, H - T, T, tBack, grpId, grpName);
      }
    }

    // Giá sách trên mặt bàn cho template study_bookshelf
    if (tpl === 'study_bookshelf') {
      const gsD = Math.min(280, D * 0.5);
      const y0 = D - gsD;
      const z0 = H;
      const z1 = H + shelfH;
      push('GS_Hoi_Trai', [0, y0, z0], [T, D, z1]);
      push('GS_Hoi_Phai', [W - T, y0, z0], [W, D, z1]);
      push('GS_Noc', [T, y0, z1 - T], [W - T, D, z1]);
      push('GS_Hau', [T, D - tBack, z0], [W - T, D, z1 - T], 'back');
      const zMid = z0 + shelfH * 0.45;
      push('GS_Dot_1', [T, y0, zMid], [W - T, D - tBack, zMid + T]);
      push('GS_Vach_Giua', [W * 0.5 - T * 0.5, y0, zMid + T], [W * 0.5 + T * 0.5, D - tBack, z1 - T]);
    }
  }

  return { grpId, grpName, items };
}
