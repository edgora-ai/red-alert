// Red Alert L4 Unit Tactical Orders, Formation Deployment, Movement, Field Repair & Capture
// Pure modular subsystem operating on the SimWorld contract.

import { T, PASSABLE, UNITS, BUILDINGS, WEAPONS, buildTicks, TICK_RATE, CRATES, UNIT_SKILLS, HERO_SKILLS, TERRAIN_RULES } from "../config.js";
import { dist, clamp } from "./util.js";
import { findPath, nearestOpen } from "./pathfind.js";
import { updatePower, findNearestOre, findRefinery } from "./economy.js";
import { isStealthDetectedBySide } from "./visibility.js";
import { canTargetLayer, effectiveRange, applyDamage } from "./combat.js";
import { TACTIC_RULES, ACE_AURA_RULES, isInspiredByAce, cleanseRepairDebuffs } from "./combatTactics.js";
import { forEachInRadius } from "./spatial.js";
import { isHijackableChassis, cmdHijack, applyCaptureSabotageBonus } from "./tricks.js";
import { deployMinefield, isMineDetectedBySide, MINE_RULES } from "./mines.js";
import { addSurge } from "./rewards.js";
import { bridgeById, hasTechUplink, repairBridge, findNearestDeployFootprint } from "./terrainOps.js";
import { computeFormationSlots } from "./formation.js";
import {
  canUnitGarrison, canUnitEmbark, evacuateGarrison, evacuateGarrisonOne,
  unloadTransport, unloadTransportOne,
  isNearLandShore, findNearestShoreTile,
} from "./garrison.js";
import { REVERSE_SPEED_MUL } from "./teamplay.js";
import { recordChronicle } from "./chronicle.js";
import {
  isHarvester,
  isCommandHub,
  isDeployer,
  isRefinery,
  isUnitProducer,
  isVehicleProducer,
  isFieldHospital,
  isTechUplink,
  isOilDerrick,
} from "../data/entityTraits.js";

// 重型履带/机甲载具：行进中可直接碾压敌方步兵
const CRUSH_UNITS = new Set(["cheetah", "tyrant", "apoc", "titan", "harvester"]);

// 群体移动的分散落点
const OFFSETS = (() => {
  const out = [{ x: 0, y: 0 }];
  for (let r = 1; r <= 4; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) out.push({ x: dx * 0.9, y: dy * 0.9 });
  return out;
})();

export function groupOffsets(n) {
  return Array.from({ length: n }, (_, i) => OFFSETS[i % OFFSETS.length]);
}

export function cmdMove(world, side, ids, x, y, mode, queued = false, offs = groupOffsets(ids.length), matchSpeed = false) {
  // P2-11 塔防威胁提示：attackmove 落点 9 格内有"迷雾中"的敌方防御塔 → 预警（防无准备推进被瞬吃）
  if (side === world.humanSide && mode === 'attackmove' && world.tickCount - (world.turretTipTick ?? -9999) > 1200) {
    let hidden = 0;
    for (const b of world.entities.values()) {
      if (b.kind !== 'building' || !world.hostile(side, b.side) || b.dead || !b.weapon) continue;
      if (Math.hypot(b.x - x, b.y - y) > 9) continue;
      if (world.fog[world.idx(Math.floor(b.x), Math.floor(b.y))] === 2) continue; // 可见的不用提醒
      hidden++;
    }
    if (hidden >= 2) {
      world.turretTipTick = world.tickCount;
      world.messages.push({ side: 'player', text: `⚠ 目标区域疑似有 ${hidden} 座敌方防御塔（迷雾中），建议先侦察再推进！`, ttl: 200 });
      world.events.push({ type: 'error' });
    }
  }
  let convoySpeed = 0;
  if (matchSpeed && ids.length >= 2) {
    let slowest = Infinity;
    for (const id of ids) {
      const u = world.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
      if (isHarvester(u) && mode === 'attackmove') continue;
      if (u.speed > 0 && u.speed < slowest) slowest = u.speed;
    }
    if (Number.isFinite(slowest)) convoySpeed = slowest;
  }
  ids.forEach((id, i) => {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) return;
    if (isHarvester(u) && mode === 'attackmove') return; // 采矿车不理会攻击移动，继续干活
    const order = convoySpeed > 0
      ? { type: mode, x: x + offs[i].x, y: y + offs[i].y, convoySpeed }
      : { type: mode, x: x + offs[i].x, y: y + offs[i].y };
    if (queued && u.order && u.order.type !== 'idle') { world.queueOrder(u, order); return; }
    if (isHarvester(u) && mode === 'move') u.harvest = { state: 'idle', timer: 0 }; // 手动打断采矿
    if (u.sieged) u.sieged = false; // 移动/攻击移动自动收起架设支架，手感丝滑不卡壳
    u.oq = []; // 新指令清空旧队列（Shift 追加走 queued 分支）
    u.order = order;
    u.targetId = null;
    world.setPath(u, x + offs[i].x, y + offs[i].y, mode === 'move');
  });
  if (side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
}

// PR #24+V75 右键拖拽战术阵型展开（前坦/中锋/后炮/空军自动分排，支持水平横排、凹形包抄弧形阵与 Ctrl 匀速协同推进）
export function cmdFormation(world, side, ids, x0, y0, x1, y1, mode = 'move', arc = false, queued = false, matchSpeed = false) {
  const orderType = mode === 'attackmove' ? 'attackmove' : 'move';
  const units = [];
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    if (orderType === 'attackmove' && isHarvester(u)) continue;
    units.push(u);
  }
  if (!units.length) return false;
  let convoySpeed = 0;
  if (matchSpeed && units.length >= 2) {
    let slowest = Infinity;
    for (const u of units) if (u.speed > 0 && u.speed < slowest) slowest = u.speed;
    if (Number.isFinite(slowest)) convoySpeed = slowest;
  }
  const plan = computeFormationSlots(units, x0, y0, x1, y1, world, { arc });
  for (const slot of plan.slots) {
    const u = world.entities.get(slot.id);
    if (!u) continue;
    if (u.sieged) u.sieged = false;
    const ord = convoySpeed > 0
      ? { type: orderType, x: slot.x, y: slot.y, facing: plan.facing, convoySpeed }
      : { type: orderType, x: slot.x, y: slot.y, facing: plan.facing };
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, ord);
      continue;
    }
    u.oq = [];
    u.targetId = null;
    u.order = ord;
    world.setPath(u, slot.x, slot.y);
  }
  if (side === world.humanSide) {
    world.events.push({ type: 'move', heavy: world.idsHeavy(units.map(u => u.id)), unitClass: world.idsVoiceClass(units.map(u => u.id)) });
  }
  return true;
}

// 排队指令：Shift+右键追加，不打断当前任务
export function queueOrder(world, u, order) {
  u.oq ??= [];
  if (u.oq.length >= 12) u.oq.shift();
  u.oq.push(order);
}

// 从队列取下一条指令并执行；返回 false 表示队列已空
export function popQueued(world, u) {
  const oq = u.oq;
  if (!oq || !oq.length) return false;
  const nx = oq.shift();
  if (nx.type === 'move' || nx.type === 'attackmove') {
    if (isHarvester(u) && nx.type === 'attackmove') return world.popQueued(u);
    u.order = nx; u.targetId = nx.targetId ?? null;
    world.setPath(u, nx.x, nx.y, nx.type === 'move');
    return true;
  }
  if (nx.type === 'attack' || nx.type === 'capture') {
    const t = world.entities.get(nx.targetId);
    if (!t || t.dead || world.allied(u.side, t.side)) return world.popQueued(u);
    u.order = nx; u.targetId = nx.targetId;
    return true;
  }
  if (nx.type === 'garrison' || nx.type === 'embark') {
    const t = world.entities.get(nx.targetId);
    if (!t || t.dead) return world.popQueued(u);
    u.order = nx; u.targetId = null; u.path = null; u.repathCd = 0;
    return true;
  }
  if (nx.type === 'unloadAt') {
    if (!u.cargo?.length || !Number.isFinite(nx.x) || !Number.isFinite(nx.y)) return world.popQueued(u);
    u.order = { type: 'unloadAt', x: nx.x, y: nx.y };
    u.targetId = null;
    world.setPath(u, nx.x, nx.y);
    return true;
  }
  if (nx.type === 'fieldRepair') {
    const t = world.entities.get(nx.targetId);
    if (!t || t.dead || !world.allied(u.side, t.side) || t.hp >= t.maxHp - 0.5) return world.popQueued(u);
    u.order = { type: 'fieldRepair', targetId: t.id };
    u.targetId = null; u.path = null; u.repathCd = 0;
    return true;
  }
  if (nx.type === 'hijack') {
    const t = world.entities.get(nx.targetId);
    if (!t || t.dead || !isHijackableChassis(world, u.side, t)) return world.popQueued(u);
    u.order = { type: 'hijack', targetId: t.id };
    u.targetId = null; u.path = null; u.repathCd = 0;
    return true;
  }
  if (nx.type === 'attackBridge') {
    const br = bridgeById(world, nx.bridgeId);
    if (!br || !br.destructible || br.broken) return world.popQueued(u);
    u.order = { type: 'attackBridge', bridgeId: br.id };
    u.targetId = null; u.path = null; u.repathCd = 0;
    return true;
  }
  if (nx.type === 'patrol') { u.order = nx; u.targetId = null; world.setPath(u, nx.x2, nx.y2); return true; }
  if (nx.type === 'forceFire') {
    u.order = { type: 'forceFire', x: nx.x, y: nx.y };
    u.targetId = null; u.path = null; u.repathCd = 0;
    return true;
  }
  if (nx.type === 'guard' || nx.type === 'hold') { u.order = nx; u.path = null; u.targetId = null; return true; }
  if (nx.type === 'escort') {
    const vip = world.entities.get(nx.targetId);
    if (!vip || vip.dead || !world.allied(u.side, vip.side)) return world.popQueued(u);
    u.order = { type: 'escort', targetId: vip.id, x: vip.x, y: vip.y };
    u.targetId = null;
    u.repathCd = 0;
    return true;
  }
  if (nx.type === 'harvest') {
    if (Number.isFinite(nx.x) && Number.isFinite(nx.y)) {
      const ore = findNearestOre(world, nx.x, nx.y, u.id, u.side);
      if (ore) {
        u.harvest = { state: 'toOre', oreTx: ore.x, oreTy: ore.y, timer: 0, prefX: ore.x + 0.5, prefY: ore.y + 0.5 };
        u.order = { type: 'harvest' };
        world.setPath(u, ore.x + 0.5, ore.y + 0.5);
        return true;
      }
    }
    u.harvest = { state: 'idle', timer: 0 }; u.order = { type: 'harvest' }; return true;
  }
  return false;
}

export function cmdPatrol(world, side, ids, x, y, queued = false) {
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    if (isHarvester(u)) continue;
    const order = { type: 'patrol', x1: u.x, y1: u.y, x2: x, y2: y, leg: 1 };
    if (queued && u.order && u.order.type !== 'idle') { world.queueOrder(u, order); continue; }
    if (u.sieged) u.sieged = false;
    u.oq = [];
    u.order = order; u.targetId = null;
    world.setPath(u, x, y);
  }
  if (side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
}

// V141 静默停火开关（[Alt+H]）：关闭自动索敌防止潜行单位提前破隐，但仍严格执行手动右键点名攻击与强制炮击
export function cmdToggleHoldFire(world, side, ids) {
  const eligible = [];
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !u.weapon) continue;
    eligible.push(u);
  }
  if (!eligible.length) return false;
  const enable = eligible.some(u => !u.holdFire);
  for (const u of eligible) {
    u.holdFire = enable;
    if (enable && u.order?.type !== 'attack' && u.order?.type !== 'forceFire') {
      u.targetId = null;
    }
  }
  if (side === world.humanSide) {
    world.events.push({ type: 'holdFire', on: enable, x: eligible[0].x, y: eligible[0].y });
    world.messages.push({
      side,
      text: enable
        ? '🔇 已开启静默停火（仅响应手动右键点名，伏击潜行绝不提前破隐）'
        : '🔥 已恢复自由开火（自动索敌交战）',
      ttl: 110,
    });
  }
  return true;
}

export function cmdHold(world, side, ids, queued = false) {
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    const order = { type: u.order?.type === 'hold' ? 'guard' : 'hold', x: u.x, y: u.y };
    // hold = 原地坚守（只打射程内）；再按一次 = guard = 小范围追击后返回
    if (queued && u.order && u.order.type !== 'idle') { world.queueOrder(u, order); continue; }
    u.oq = [];
    u.order = order; u.path = null; u.targetId = null;
  }
  if (side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
}

// V119: 动态护航指令（右键友军矿车/MCV/英雄/旗舰 → 贴身伴随护航并在 8.5 格拴绳内自动拦截来敌）
export function cmdEscort(world, side, ids, targetId, queued = false) {
  const vip = world.entities.get(targetId);
  if (!vip || vip.dead || vip.kind !== 'unit' || !world.allied(side, vip.side)) return false;
  const sentIds = [];
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon || u.id === vip.id) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'escort', targetId: vip.id });
      sentIds.push(u.id);
      continue;
    }
    if (u.sieged) u.sieged = false;
    u.oq = [];
    u.order = { type: 'escort', targetId: vip.id, x: vip.x, y: vip.y };
    u.targetId = null;
    u.repathCd = 0;
    const ang = ((u.id * 2.39996) % (Math.PI * 2));
    world.setPath(u, clamp(vip.x + Math.cos(ang) * 2.2, 1, world.w - 2), clamp(vip.y + Math.sin(ang) * 2.2, 1, world.h - 2));
    sentIds.push(u.id);
  }
  if (sentIds.length && side === world.humanSide) {
    world.events.push({ type: 'move', heavy: world.idsHeavy(sentIds), unitClass: world.idsVoiceClass(sentIds) });
    const vName = UNITS[vip.type]?.name || vip.type;
    world.messages.push({ side, text: `🛡 ${sentIds.length} 支护航部队已绑定护卫「${vName}」`, ttl: 95 });
  }
  return sentIds.length > 0;
}

// V133 经典红警矿车立即返厂卸矿（右键己方精炼厂或按 D，不受 50% 载矿阈值限制，急救变现/避险！）
export function cmdReturnOre(world, side, ids, refineryId = null) {
  const fixedRef = refineryId != null ? world.entities.get(refineryId) : null;
  const validFixed = fixedRef && !fixedRef.dead && fixedRef.kind === 'building'
    && fixedRef.side === side && !fixedRef.poweredOff && BUILDINGS[fixedRef.type]?.refinery
    ? fixedRef : null;
  const sent = [];
  let totalOre = 0;
  let missingRef = false;
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !isHarvester(u)) continue;
    if (!((u.load || 0) > 0)) continue;
    const ref = validFixed || findRefinery(world, u);
    if (!ref) { missingRef = true; continue; }
    u.oq = [];
    u.order = { type: 'harvest' };
    u.harvest = {
      ...(u.harvest || {}),
      state: 'toRefinery',
      refId: ref.id,
      timer: 0,
      stallN: 0,
      stallX: u.x,
      stallY: u.y,
    };
    world.setPath(u, ref.x, ref.y);
    sent.push(u.id);
    totalOre += u.load || 0;
  }
  if (!sent.length && missingRef && side === world.humanSide) {
    world.messages.push({ side, text: '⚠ 无在线精炼厂可供卸矿！请恢复精炼厂供电或补建精炼厂', ttl: 105 });
    world.events.push({ type: 'error' });
  } else if (sent.length && side === world.humanSide) {
    world.events.push({ type: 'move', heavy: true, unitClass: world.idsVoiceClass(sent) });
    world.messages.push({ side, text: `🚛 ${sent.length} 辆矿车立即返厂卸矿（+$${Math.round(totalOre)}）`, ttl: 90 });
  }
  return sent.length > 0;
}

// V133 一键呼叫最近空闲友军护航（矿车 / MCV 选中栏直接召来 1–2 支就近空闲战力伴随护卫）
export function cmdCallEscort(world, side, targetId, maxEscorts = 2) {
  const vip = world.entities.get(targetId);
  if (!vip || vip.dead || vip.kind !== 'unit' || !world.allied(side, vip.side)) return false;
  const idleCombat = world.unitsOf(side)
    .filter(u => u.weapon && u.id !== vip.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length))
    .sort((a, b) => dist(a.x, a.y, vip.x, vip.y) - dist(b.x, b.y, vip.x, vip.y) || a.id - b.id)
    .slice(0, Math.max(1, Math.min(4, maxEscorts | 0)));
  if (!idleCombat.length) {
    if (side === world.humanSide) {
      world.messages.push({ side, text: 'ℹ 附近无空闲作战单位可派往护航', ttl: 85 });
    }
    return false;
  }
  return world.cmdEscort(side, idleCombat.map(u => u.id), vip.id, false);
}

export function cmdAttack(world, side, ids, targetId, queued = false) {
  const t = world.entities.get(targetId);
  if (!t || world.allied(side, t.side)) return false;
  // V192: 未被反隐侦测到的敌方隐形单位不可通过手动右键指令远距点名锁定
  if (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, side)) return false;
  const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    const def = UNITS[u.type];
    if (def.capture && t.kind === 'building' && !isTrap) { world.cmdCapture(side, [id], targetId, queued); continue; }
    if (def.capture && isHijackableChassis(world, side, t)) { cmdHijack(world, side, [id], targetId, queued); continue; }
    if (t.side === 'neutral' && !isTrap) continue;
    if (isTrap && (!u.weapon || WEAPONS[u.weapon]?.airOnly)) continue;
    if (queued && u.order && u.order.type !== 'idle') { world.queueOrder(u, { type: 'attack', targetId }); continue; }
    u.oq = [];
    u.order = { type: 'attack' };
    u.targetId = targetId;
    // 已架设单位若目标在架设射程内则保持阵地开火；否则收起支架追击
    if (u.sieged) {
      const w = WEAPONS[u.weapon];
      if (w && dist(u.x, u.y, t.x, t.y) <= effectiveRange(u, w, world)) { u.path = null; continue; }
      u.sieged = false;
    }
    // 立刻向目标寻路：远距离点名也要马上动身（ combat 层 chase 分支负责后续重寻路）
    world.setPath(u, t.x, t.y);
  }
  if (side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
}

// V112 经典红警防御塔手动点名集火（选定光棱/激光/磁暴/轨炮/防空塔右键敌军强制锁定优先目标）
export function cmdTurretFocus(world, side, ids, targetId) {
  const t = world.entities.get(targetId);
  if (!t || t.dead) return false;
  const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
  if (!world.hostile(side, t.side) && !isTrap) return false;
  const isAir = !!world.unitDef(t)?.fly;
  let locked = 0;
  for (const id of ids || []) {
    const b = world.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead || !b.weapon) continue;
    const w = WEAPONS[b.weapon];
    if (!w || !canTargetLayer(w, isAir)) continue;
    b.focusTargetId = t.id;
    b.targetId = t.id;
    locked++;
  }
  if (locked > 0 && side === world.humanSide) {
    world.events.push({ type: 'turretLock' });
    world.messages.push({ side, text: '🎯 防御塔已锁定集火目标', ttl: 75 });
  }
  return locked > 0;
}

// V128 经典红警强制炮击地面（Alt+G）：无视视野盲炸烟雾/树林伏兵、引爆敌方雷场与油料堆、炸出战术弹坑掩体
export function cmdForceFire(world, side, ids, x, y, queued = false) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const tx = clamp(x, 1, world.w - 1);
  const ty = clamp(y, 1, world.h - 1);
  const sentIds = [];
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon) continue;
    const w = WEAPONS[u.weapon];
    if (!w || w.airOnly) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'forceFire', x: tx, y: ty });
      sentIds.push(u.id);
      continue;
    }
    u.oq = [];
    u.order = { type: 'forceFire', x: tx, y: ty };
    u.targetId = null;
    u.repathCd = 0;
    const effRange = effectiveRange(u, w, world);
    if (u.sieged) {
      if (dist(u.x, u.y, tx, ty) <= effRange) { u.path = null; sentIds.push(u.id); continue; }
      u.sieged = false;
    }
    if (dist(u.x, u.y, tx, ty) > effRange) world.setPath(u, tx, ty);
    else u.path = null;
    sentIds.push(u.id);
  }
  if (sentIds.length && side === world.humanSide) {
    world.events.push({ type: 'move', heavy: world.idsHeavy(sentIds), unitClass: world.idsVoiceClass(sentIds) });
    world.messages.push({ side, text: `💣 ${sentIds.length} 支火力单位开始强制炮击目标坐标（按 S 停止）`, ttl: 95 });
  }
  return sentIds.length > 0;
}

export function cmdAttackBridge(world, side, ids, bridgeId, queued = false) {
  const br = bridgeById(world, bridgeId);
  if (!br || !br.destructible || br.broken) return false;
  let issued = false;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon) continue;
    if (WEAPONS[u.weapon]?.airOnly) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'attackBridge', bridgeId: br.id });
      issued = true;
      continue;
    }
    u.oq = [];
    u.targetId = null;
    u.path = null;
    u.repathCd = 0;
    u.order = { type: 'attackBridge', bridgeId: br.id };
    issued = true;
  }
  if (issued && side === world.humanSide) {
    world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
    world.messages.push({ side, text: '🎯 部队正在轰炸河谷大桥！', ttl: 95 });
  }
  return issued;
}

export function cmdHarvest(world, side, ids, x, y, queued = false) {
  const hasPoint = Number.isFinite(x) && Number.isFinite(y);
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || !isHarvester(u) || u.side !== side || u.dead) continue;
    if (queued && u.order && u.order.type !== 'idle' && u.order.type !== 'harvest') {
      world.queueOrder(u, hasPoint ? { type: 'harvest', x, y } : { type: 'harvest' });
      continue;
    }
    u.oq = [];
    // V66 响应玩家右键指定矿区：精确派往点击点最近的矿脉并记忆首选矿场，直到该矿区采空才回退默认矿区
    const ore = hasPoint ? findNearestOre(world, x, y, u.id, side) : null;
    if (ore) {
      u.harvest = { state: 'toOre', oreTx: ore.x, oreTy: ore.y, timer: 0, prefX: ore.x + 0.5, prefY: ore.y + 0.5, oreStallN: 0, oreStallX: u.x, oreStallY: u.y };
      u.order = { type: 'harvest' };
      world.setPath(u, ore.x + 0.5, ore.y + 0.5);
    } else {
      u.harvest = { state: 'idle', timer: 0 };
      u.order = { type: 'harvest' };
    }
  }
  if (side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
}

export function cmdCapture(world, side, ids, targetId, queued = false) {
  const target = world.entities.get(targetId);
  if (target?.kind !== 'building' || world.allied(side, target.side) || BUILDINGS[target.type]?.explosiveTrap) return false;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || u.dead || !UNITS[u.type]?.capture) continue;
    if (queued && u.order && u.order.type !== 'idle') { world.queueOrder(u, { type: 'capture', targetId }); continue; }
    u.oq = [];
    u.path = null;
    u.targetId = null;
    u.repathCd = 0;
    u.order = { type: 'capture', targetId };
  }
  if (side === world.humanSide && ids.length) world.events.push({ type: 'move', heavy: false, unitClass: 'eng' });
}

// PR #31 工程师战地焊修（右键受损友军地面载具/机甲免费前线焊修；右键受损友军建筑立即抢修 +35% HP）
export function cmdFieldRepair(world, side, ids, targetId, queued = false) {
  const t = world.entities.get(targetId);
  if (!t || t.dead || !world.allied(side, t.side) || t.hp >= t.maxHp - 0.5) return false;
  const validVeh = t.kind === 'unit' && !UNITS[t.type]?.inf && !UNITS[t.type]?.fly;
  const validBld = t.kind === 'building' && !BUILDINGS[t.type]?.indestructible;
  if (!validVeh && !validBld) return false;
  let sent = 0;
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || u.dead || !UNITS[u.type]?.capture || u.id === t.id) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'fieldRepair', targetId });
      sent++;
      continue;
    }
    u.oq = [];
    u.path = null;
    u.targetId = null;
    u.repathCd = 0;
    u.order = { type: 'fieldRepair', targetId };
    sent++;
  }
  if (sent && side === world.humanSide) world.events.push({ type: 'move', heavy: false, unitClass: 'eng' });
  return sent > 0;
}

// PR #25 步兵进驻城市战术堡垒（中立或己方）
export function cmdGarrison(world, side, ids, targetId, queued = false) {
  const b = world.entities.get(targetId);
  if (!b || b.dead || b.kind !== 'building') return false;
  let sent = 0;
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || !canUnitGarrison(u, b)) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'garrison', targetId });
      sent++;
      continue;
    }
    u.oq = [];
    u.path = null;
    u.targetId = null;
    u.repathCd = 0;
    u.order = { type: 'garrison', targetId };
    sent++;
  }
  if (sent && side === world.humanSide) world.events.push({ type: 'move', heavy: false, unitClass: 'inf' });
  return sent > 0;
}

// PR #25 地面单位登乘两栖气垫登陆艇
export function cmdEmbark(world, side, ids, targetId, queued = false) {
  const t = world.entities.get(targetId);
  if (!t || t.dead || t.kind !== 'unit' || t.side !== side) return false;
  let sent = 0;
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || !canUnitEmbark(u, t)) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'embark', targetId });
      sent++;
      continue;
    }
    u.oq = [];
    u.path = null;
    u.targetId = null;
    u.repathCd = 0;
    u.order = { type: 'embark', targetId };
    sent++;
  }
  if (sent && side === world.humanSide) world.events.push({ type: 'move', heavy: world.idsHeavy(ids), unitClass: world.idsVoiceClass(ids) });
  return sent > 0;
}

// PR #25 一键撤离堡垒或卸载登陆艇
export function cmdUnloadOne(world, side, id, index) {
  const e = world.entities.get(id);
  if (!e || e.dead || e.side !== side) return null;
  if (e.kind === 'building') return evacuateGarrisonOne(world, side, e, index);
  if (e.kind === 'unit') return unloadTransportOne(world, side, e, index);
  return null;
}

export function cmdEvacuate(world, side, ids) {
  let any = false;
  for (const id of ids || []) {
    const e = world.entities.get(id);
    if (!e || e.dead || e.side !== side) continue;
    if (e.kind === 'building' && e.garrison?.length) {
      if (evacuateGarrison(world, side, e, false)) any = true;
    } else if (e.kind === 'unit' && e.cargo?.length) {
      if (unloadTransport(world, side, e, false)) any = true;
    }
  }
  return any;
}

export function cmdDeploy(world, side, ids) {
  let anySiege = false;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || u.dead) continue;
    // PR #25 统一 D 键：驻防堡垒撤离 / 两栖气垫登陆艇靠岸卸载
    if (u.kind === 'building' && u.garrison?.length) {
      evacuateGarrison(world, side, u, false);
      continue;
    }
    if (u.kind === 'building' && isUnitProducer(u)) {
      world.cmdToggleLoop(side, [u.id]);
      continue;
    }
    // V111 经典红警：建造厂按 [D] 重新打包为机动基地车（MCV），保留血量比例并退还排产/待放费用！
    if (u.kind === 'building' && isCommandHub(u)) {
      const yards = world.buildingsOf(side).filter(b => isCommandHub(b));
      if (world.rift && yards.length <= 1) {
        if (side === world.humanSide) {
          world.messages.push({ side, text: '星核模式需保留至少一座建造厂用于白隼复活', ttl: 90 });
          world.events.push({ type: 'error' });
        }
        continue;
      }
      // V191: 严格按实际队列项退还一次（已完工待放项仍在 u.queue[0]，绝不二次退款，亦绝不残留免费 placing）
      const pItem = world.sides[side]?.placing || null;
      const ownsPlacing = !!(pItem && u.queue?.[0] === pItem && (u.progress || 0) >= buildTicks(BUILDINGS[pItem] || { buildTime: 1 }));
      const refundedPlacing = !!(pItem && (u.queue || []).includes(pItem));
      for (const qItem of u.queue || []) {
        world.refundProduction(side, qItem);
      }
      u.queue = [];
      u.progress = 0;
      if (ownsPlacing) {
        world.sides[side].placing = null;
      } else if (yards.length <= 1 && pItem) {
        // 仅当 placing 不在本厂已退队列中（如孤立待放态）时补退 1×，绝不双倍退款
        if (!refundedPlacing) world.refundProduction(side, pItem);
        world.sides[side].placing = null;
      }
      for (let dy = 0; dy < u.h; dy++) {
        for (let dx = 0; dx < u.w; dx++) {
          const ci = world.idx(u.tx + dx, u.ty + dy);
          if (world.bgrid[ci] === u.id) world.bgrid[ci] = -1;
        }
      }
      const hpRatio = u.hp / Math.max(1, u.maxHp);
      const cx = u.x, cy = u.y;
      const oldId = u.id;
      world.entities.delete(u.id);
      const mcv = world.addUnit(side, 'mcv', cx, cy);
      mcv.hp = Math.max(1, Math.min(mcv.maxHp, Math.round(mcv.maxHp * hpRatio)));
      mcv._repackedFrom = oldId;
      world.terrainVersion++;
      updatePower(world);
      world.fx.push({ type: 'pulse', side, x: cx, y: cy, r: 1.85, ttl: 16, max: 16 });
      if (side === world.humanSide) {
        world.events.push({ type: 'siege', x: cx, y: cy });
        world.messages.push({ side, text: '🚛 建造厂已打包为机动基地车！可转移至新矿区后按 D 重新展开', ttl: 130 });
      }
      continue;
    }
    if (u.kind === 'unit' && u.cargo?.length) {
      if (isNearLandShore(world, u.x, u.y, 2)) {
        unloadTransport(world, side, u, false);
      } else {
        const shore = findNearestShoreTile(world, u.x, u.y, 24);
        if (shore) {
          u.oq = [];
          u.order = { type: 'unloadAt', x: shore.x, y: shore.y };
          world.setPath(u, shore.x, shore.y);
          if (side === world.humanSide) {
            world.messages.push({ side, text: '🚤 两栖登陆艇正自动驶向最近海岸抢滩卸载！', ttl: 105 });
            world.events.push({ type: 'move', heavy: true });
          }
        } else {
          unloadTransport(world, side, u, false);
        }
      }
      continue;
    }
    // V133 采矿车载矿时按 [D] 立即中断采矿奔赴最近在线精炼厂卸矿变现
    if (u.kind === 'unit' && isHarvester(u) && (u.load || 0) > 0) {
      world.cmdReturnOre(side, [u.id]);
      continue;
    }
    // PR #32 工程师按 [D] 在前方布设 3 枚反装甲潜伏地雷阵（$200，12s CD）
    if (u.kind === 'unit' && UNITS[u.type]?.capture) {
      deployMinefield(world, side, u);
      continue;
    }
    // M5 远程火箭炮/长剑导弹车：D 键切换架设模式（固定阵地，射程 +2.5，装填 -20%）
    if (UNIT_SKILLS.siege.units.includes(u.type)) {
      u.sieged = !u.sieged;
      u.path = null;
      u.oq = [];
      if (u.sieged) {
        u.order = { type: 'hold', x: u.x, y: u.y };
        world.fx.push({ type: 'pulse', side, x: u.x, y: u.y, r: 1.15, ttl: 12, max: 12 });
        if (side === world.humanSide) {
          world.events.push({ type: 'siege', x: u.x, y: u.y });
          if (!anySiege) world.messages.push({ side, text: `⚙ ${UNITS[u.type].name}已架设：射程 +${UNIT_SKILLS.siege.rangeBonus}、装填 -20%（再按 D 收起）`, ttl: 110 });
        }
      } else {
        u.order = { type: 'idle' };
        if (side === world.humanSide) {
          world.events.push({ type: 'select', heavy: true });
          if (!anySiege) world.messages.push({ side, text: `${UNITS[u.type].name}已收起支架，恢复机动`, ttl: 80 });
        }
      }
      anySiege = true;
      continue;
    }
    const deploys = UNITS[u.type]?.deploys;
    if (!deploys) continue;
    const def = BUILDINGS[deploys];
    const spot = findNearestDeployFootprint(world, Math.floor(u.x) - 1, Math.floor(u.y) - 1, def.w, def.h, 2);
    if (!spot) {
      if (side === world.humanSide) { world.messages.push({ side, text: '此处无法展开', ttl: 60 }); world.events.push({ type: 'error' }); }
      continue;
    }
    const { tx, ty } = spot;
    // 脚印内的单位先推出去（与 cmdPlace 一致）：哨兵先占位，防止被推进同脚印相邻格
    for (let dy = 0; dy < def.h; dy++)
      for (let dx = 0; dx < def.w; dx++)
        world.bgrid[world.idx(tx + dx, ty + dy)] = -2;
    for (const v of world.unitsInFootprint(tx, ty, def.w, def.h)) {
      const alt = nearestOpen(world, Math.floor(v.x), Math.floor(v.y), 6);
      if (alt) { v.x = alt.x + 0.5; v.y = alt.y + 0.5; v.path = null; }
    }
    const hpRatio = u.hp / Math.max(1, u.maxHp);
    const oldId = u.id;
    world.entities.delete(u.id);
    const nb = world.addBuilding(side, deploys, tx, ty);
    nb.hp = Math.max(1, Math.min(nb.maxHp, Math.round(nb.maxHp * hpRatio)));
    nb._unpackedFrom = oldId;
    nb.buildAnim = nb.maxBuildAnim = 24;
    world.fx.push({ type: 'buildUnfold', x: nb.x, y: nb.y, w: nb.w, h: nb.h, side, ttl: 24, max: 24 });
    if (side === world.humanSide) world.events.push({ type: 'place' });
  }
}

export function cmdStop(world, side, ids) {
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.side !== side || u.dead) continue;
    if (u.kind === 'building') {
      if (u.weapon) {
        u.focusTargetId = null;
        u.targetId = null;
      }
      continue;
    }
    if (u.kind !== 'unit') continue;
    u.oq = []; // 停止=清空队列
    u.order = { type: 'idle' };
    u.path = null; u.targetId = null;
    if (isHarvester(u)) u.order = { type: 'harvest' };
  }
}

// V163 指定海滩坐标自动抢滩卸载（到达近岸即刻自动放下全部载员）
export function cmdUnloadAt(world, side, ids, x, y, queued = false) {
  const gx = clamp(x, 1, world.w - 1), gy = clamp(y, 1, world.h - 1);
  const shore = isNearLandShore(world, gx, gy, 1) ? { x: gx, y: gy } : findNearestShoreTile(world, gx, gy, 16);
  if (!shore) return false;
  let any = false;
  for (const id of ids || []) {
    const u = world.entities.get(id);
    if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !u.cargo?.length) continue;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, { type: 'unloadAt', x: shore.x, y: shore.y });
    } else {
      u.oq = [];
      u.order = { type: 'unloadAt', x: shore.x, y: shore.y };
      world.setPath(u, shore.x, shore.y);
    }
    any = true;
  }
  if (any && side === world.humanSide) {
    world.events.push({ type: 'unloadAt', x: shore.x, y: shore.y });
  }
  return any;
}

export function cmdClearRally(world, side, id) {
  const b = world.entities.get(id);
  if (!b || b.kind !== 'building' || b.side !== side || b.dead || !b.rally) return false;
  b.rally = null;
  if (side === world.humanSide) {
    world.messages.push({ side, text: `🚩 ${BUILDINGS[b.type].name}集结点已清除`, ttl: 95 });
  }
  return true;
}

export function cmdRally(world, side, id, x, y, attackMove = false, followId = null, oreRally = false) {
  const b = world.entities.get(id);
  if (!b || b.kind !== 'building' || b.side !== side) return false;
  const anchor = followId != null ? world.entities.get(followId) : null;
  if (anchor && anchor.kind === 'unit' && !anchor.dead && world.allied(side, anchor.side)) {
    b.rally = { x: anchor.x, y: anchor.y, followId: anchor.id, attackMove: !!attackMove };
    if (side === world.humanSide) {
      const uName = UNITS[anchor.type]?.name || anchor.type;
      world.messages.push({ side, text: `🚩 ${BUILDINGS[b.type].name}集结点已跟随「${uName}」（出兵自动增援并归队）`, ttl: 105 });
    }
    return true;
  }
  if (oreRally && world.tileAt(Math.floor(x), Math.floor(y)) === T.ORE) {
    b.rally = { x, y, oreRally: true };
    if (side === world.humanSide) {
      world.messages.push({ side, text: `⛏ ${BUILDINGS[b.type].name}集结点已定向至指定矿区（新矿车自动前往）`, ttl: 100 });
    }
    return true;
  }
  b.rally = attackMove ? { x, y, attackMove: true } : { x, y };
  if (attackMove && side === world.humanSide) {
    world.messages.push({ side, text: `⚔ ${BUILDINGS[b.type].name}已设为「攻击移动」前线集结点！`, ttl: 95 });
  }
  return true;
}

export function separateUnits(world) {
  let sep = world._sepPool;
  if (!sep) {
    sep = { grid: new Map(), cells: [], active: 0 };
    world._sepPool = sep;
  } else {
    sep.grid.clear();
    for (let i = 0; i < sep.active; i++) sep.cells[i].length = 0;
    sep.active = 0;
  }
  const { grid, cells } = sep;
  for (const u of world.entities.values()) {
    if (u.kind !== 'unit' || u.dead) continue;
    const k = (Math.floor(u.x * 2) * 1000 + Math.floor(u.y * 2));
    let cell = grid.get(k);
    if (!cell) {
      cell = sep.active < cells.length ? cells[sep.active] : (cells[sep.active] = []);
      sep.active++;
      grid.set(k, cell);
    }
    cell.push(u);
  }
  const R = 0.42, R2 = R * R;
  for (const [k, cell] of grid) {
    const cx = Math.floor(k / 1000), cy = k % 1000;
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i];
      const aFly = !!UNITS[a.type]?.fly;
      // 本格 + 右/下方向邻格（方向去重保证每对只算一次，避免双向重复推挤加倍）
      for (let gy = 0; gy <= 1; gy++) {
        for (let gx = -1; gx <= 1; gx++) {
          if (gy === 0 && gx < 0) continue; // 左/上邻格由对方格子处理
          const nk = (cx + gx) * 1000 + (cy + gy);
          const other = nk === k ? cell : grid.get(nk);
          if (!other) continue;
          for (let j = nk === k ? i + 1 : 0; j < other.length; j++) {
            const b = other[j];
            if (b.id === a.id || !!UNITS[b.type]?.fly !== aFly) continue; // 空地分层
            const dx = b.x - a.x, dy = b.y - a.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= R2) continue;
            const d = Math.sqrt(d2), push = (R - d) * 0.06;
            // 生产集结点可能完全重合；固定初始方向，不消耗对局随机数。
            const px = d ? dx / d * push : push, py = d ? dy / d * push : 0;
            // 前向阻挡检查：分离不许把单位推进建筑/岩石（否则会卡在 footprint 里）
            const aAmp = !!UNITS[a.type]?.amphibious;
            const bAmp = !!UNITS[b.type]?.amphibious;
            const nax = a.x - px, nay = a.y - py;
            if (aFly || !world.isBlocked(Math.floor(nax), Math.floor(nay), aAmp)) { a.x = nax; a.y = nay; }
            const nbx = b.x + px, nby = b.y + py;
            if (aFly || !world.isBlocked(Math.floor(nbx), Math.floor(nby), bAmp)) { b.x = nbx; b.y = nby; }
          }
        }
      }
    }
  }
}

// ---------- 寻路/移动 ----------
export function setPath(world, u, x, y, snap = true) {
  const def = UNITS[u.type];
  const amp = !!def.amphibious;
  let tx = clamp(Math.floor(x), 0, world.w - 1), ty = clamp(Math.floor(y), 0, world.h - 1);
  if (!def.fly && snap && world.isBlocked(tx, ty, amp) && !world.buildingAt(tx, ty)) {
    const alt = nearestOpen(world, tx, ty, 4, amp);
    if (alt) { tx = alt.x; ty = alt.y; }
  }
  let reach = def.buildingReach;
  if (!world.standardDuel && u.weapon && (u.order?.type === 'attackmove' || u.order?.type === 'attack')) {
    const target = world.buildingAt(tx, ty);
    if (target && world.hostile(u.side, target.side)) {
      const halfDiagonal = Math.hypot(target.w, target.h) / 2;
      reach = Math.max(Math.SQRT1_2, WEAPONS[u.weapon].range - halfDiagonal);
    }
  }
  // V51 确定性每帧寻路预算摊销：前 12 次全图精搜，大波次并发超额时改用 900 步局域精搜防 150ms 卡顿尖峰
  const maxExpand = (++world._pathOps > 12) ? 900 : Infinity;
  const path = findPath(world, u.x, u.y, tx, ty, def.fly, maxExpand, reach, amp);
  u.path = path ?? [];
  u.pathi = 0;
  return path !== null;
}

// 巡逻：两点往返，接敌停火（combat 开火不追击），战后继续走当前腿——
// 只有真正抵达腿终点才翻腿，被战斗打断只重寻同一腿，避免来回抽风
export function updatePatrol(world, u) {
  if (u.targetId) { u.path = null; return; }
  if (u.path) return;
  const tx = u.order.leg ? u.order.x2 : u.order.x1;
  const ty = u.order.leg ? u.order.y2 : u.order.y1;
  if (dist(u.x, u.y, tx, ty) > 1.2) { world.setPath(u, tx, ty); return; }
  u.order.leg = u.order.leg === 1 ? 0 : 1;
  const nx = u.order.leg ? u.order.x2 : u.order.x1;
  const ny = u.order.leg ? u.order.y2 : u.order.y1;
  world.setPath(u, nx, ny);
}

// 固守(hold)：原地开火绝不移动；警戒(guard)：锚点 8 格内追击，超出即回位
export function updateStance(world, u) {
  const o = u.order;
  if (o.type === 'hold') { u.path = null; return; }
  const ax = o.x, ay = o.y;
  const t = u.targetId != null ? world.entities.get(u.targetId) : null;
  if (t && !t.dead) {
    if (dist(t.x, t.y, ax, ay) > 8) u.targetId = null; // 牵引绳：放掉跑远的
    else if (!u.path && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 15;
      world.setPath(u, t.x, t.y);
    }
    return;
  }
  if (dist(u.x, u.y, ax, ay) > 0.8 && !u.path) world.setPath(u, ax, ay);
}

// V119: 动态护航更新 — 紧跟友军目标并在 8.5 格拴绳内拦截敌军，VIP 阵亡后自动转为原地警戒
export function updateEscort(world, u) {
  const o = u.order;
  const vip = world.entities.get(o.targetId);
  if (!vip || vip.dead || !world.allied(u.side, vip.side)) {
    u.order = { type: 'guard', x: o.x ?? u.x, y: o.y ?? u.y };
    return;
  }
  o.x = vip.x;
  o.y = vip.y;
  const t = u.targetId != null ? world.entities.get(u.targetId) : null;
  if (t && !t.dead) {
    if (dist(t.x, t.y, vip.x, vip.y) > 8.5) u.targetId = null;
    else if (!u.path && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 15;
      world.setPath(u, t.x, t.y);
    }
    return;
  }
  if (dist(u.x, u.y, vip.x, vip.y) > 3.1 && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
    u.repathCd = 12;
    const ang = ((u.id * 2.39996) % (Math.PI * 2));
    world.setPath(u, clamp(vip.x + Math.cos(ang) * 2.2, 1, world.w - 2), clamp(vip.y + Math.sin(ang) * 2.2, 1, world.h - 2));
  }
}

// 抵达后推进队列；返回 true 表示还有后续/循环指令
export function arriveAdvance(world, u) {
  if (typeof u.order?.facing === 'number') u.dir = u.order.facing;
  if (world.popQueued(u)) return true;
  u.order = isHarvester(u) ? { type: 'harvest' } : { type: 'idle' };
  return false;
}

export function updateMovement(world, u) {
  if (u.sieged) { u.path = null; return; }
  if (!u.path) return;
  const wp = u.path[u.pathi];
  if (!wp) { // 空路径（同格下单）：直接推进队列而非罚站
    u.path = null;
    if (u.order?.type === 'move' || u.order?.type === 'attackmove') world.arriveAdvance(u);
    return;
  }
  const isReverse = !!(u.order?.reverse && !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
  const airSubMul = UNITS[u.type]?.fly ? ((world.subFaction?.[u.side]?.airSpeedMul || 1) * ((world.ionStormTicks || 0) > 0 ? 0.80 : 1)) : 1;
  // V75 匀速协同推进：Ctrl+右键/拖拽阵型时快车自动降速与队内最慢重甲齐头并进
  const baseSpeed = (u.order?.convoySpeed > 0) ? Math.min(u.speed, u.order.convoySpeed) : u.speed;
  const step = (baseSpeed * (world.upgrades[u.side]?.speed || 1)
    * airSubMul
    * (world.overdrivePhase ? 1.12 : 1)
    * (u.overclock > 0 ? CRATES.overclockSpeedMul : 1)
    * (isInspiredByAce(world, u) ? ACE_AURA_RULES.speedMul : 1)
    * (u.juggernaut > 0 ? HERO_SKILLS.apoc.speedMul : 1)
    * (u.cripple > 0 ? MINE_RULES.crippleSpeedMul : 1)
    * (u.suppressed > 0 ? TACTIC_RULES.suppressSpeedMul : 1)
    * (isReverse ? REVERSE_SPEED_MUL : 1)
    * (hasTechUplink(world, u.side) ? TERRAIN_RULES.uplink.speedMul : 1)) / TICK_RATE;
  const distance = dist(u.x, u.y, wp.x, wp.y);
  const reached = distance <= step;
  const nextX = reached ? wp.x : u.x + (wp.x - u.x) * step / distance;
  const nextY = reached ? wp.y : u.y + (wp.y - u.y) * step / distance;
  if (!UNITS[u.type].fly && world.isBlocked(Math.floor(nextX), Math.floor(nextY), !!UNITS[u.type].amphibious)) {
    const refinery = u.harvest?.state === 'toRefinery' && world.entities.get(u.harvest.refId);
    const destination = refinery || u.path[u.path.length - 1];
    world.setPath(u, destination.x, destination.y);
    return;
  }
  // PR #26 倒车护前甲：车尾退向目的地，厚重前甲始终正对来敌（免疫 1.45× 侧背暴击）
  if (!reached) u.dir = Math.atan2(wp.y - u.y, wp.x - u.x) + (isReverse ? Math.PI : 0);
  u.x = clamp(nextX, 0.5, world.w - 0.5);
  u.y = clamp(nextY, 0.5, world.h - 0.5);
  // PR #21 / V51 重型履带战车碾压敌方步兵（复用空间哈希 O(1) 邻域查，消除每帧数组拷贝与 O(N²) 卡顿）
  if (CRUSH_UNITS.has(u.type) && !reached) {
    const victims = [];
    forEachInRadius(world, u.x, u.y, 1.0, v => {
      if (v.dead || v.kind !== 'unit' || !UNITS[v.type]?.inf || !world.hostile(u.side, v.side)) return;
      // V89 动力重甲步兵（磁暴步兵 / 沃尔科夫等 uncrushable 或 heavy 护甲步兵）免疫坦克碾压！
      if (UNITS[v.type]?.uncrushable || UNITS[v.type]?.armor === 'heavy') return;
      if (dist(u.x, u.y, v.x, v.y) < 0.68) victims.push(v);
    });
    for (const v of victims) {
      if (v.dead) continue;
      world.fx.push({ type: 'crush', x: v.x, y: v.y, side: u.side, ttl: 16, max: 16 });
      if (u.side === world.humanSide || v.side === world.humanSide) {
        world.fx.push({ type: 'text', text: '碾压!', color: u.side === world.humanSide ? '#ffbe4d' : '#ff6b62', x: v.x, y: v.y - 0.5, ttl: 48, max: 48 });
        world.events.push({ type: 'crush', x: v.x, y: v.y });
      }
      world.killEntity(v, u);
    }
  }
  if (reached) {
    if (++u.pathi >= u.path.length) {
      u.path = null;
      if (u.order?.type === 'move') world.arriveAdvance(u);
      else if (u.order?.type === 'attackmove') {
        if (dist(u.x, u.y, u.order.x, u.order.y) <= 1.5) world.arriveAdvance(u);
        else world.setPath(u, u.order.x, u.order.y); // 被挡停就地重寻
      }
    }
  }
}

// ---------- 工程师战地焊修 & 待命自动伴随抢修 ----------
export function updateFieldRepair(world, u) {
  if (u.patchCd > 0) u.patchCd--;
  if (u.order?.type === 'fieldRepair') {
    const t = world.entities.get(u.order.targetId);
    if (!t || t.dead || !world.allied(u.side, t.side) || t.hp >= t.maxHp - 0.25) {
      u.path = null;
      world.arriveAdvance(u);
      return;
    }
    const inRange = t.kind === 'building'
      ? world.distToBuilding(u, t) <= 1.25
      : dist(u.x, u.y, t.x, t.y) <= 2.35;
    if (!inRange) {
      if (!u.path || (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
        u.repathCd = 12;
        world.setPath(u, t.x, t.y);
      }
      return;
    }
    u.path = null;
    u.dir = Math.atan2(t.y - u.y, t.x - u.x);
    if (t.kind === 'building' && (u.patchCd || 0) <= 0) {
      const gain = Math.max(1, Math.min(Math.round(t.maxHp * 0.35), Math.ceil(t.maxHp - t.hp)));
      t.hp = Math.min(t.maxHp, t.hp + gain);
      u.patchCd = 10 * TICK_RATE;
      world.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: t.x, y2: t.y, side: u.side, burst: true, ttl: 16, max: 16 });
      world.events.push({ type: 'weld', x: t.x, y: t.y, heal: gain, patch: true, side: u.side });
      if (u.side === world.humanSide) {
        world.messages.push({ side: u.side, text: `🔧 工程师紧急抢修 ${BUILDINGS[t.type].name}（+${gain} HP）`, ttl: 120 });
      }
      if (t.hp >= t.maxHp - 0.25) world.arriveAdvance(u);
      return;
    }
    const rate = t.kind === 'building' ? 18 : 24;
    const heal = Math.min(rate / TICK_RATE, t.maxHp - t.hp);
    t.hp += heal;
    if (world.tickCount % 6 === 0) {
      world.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: t.x, y2: t.y, side: u.side, ttl: 6, max: 6 });
    }
    if (world.tickCount % 24 === 0) {
      world.events.push({ type: 'weld', x: t.x, y: t.y, heal: Math.round(rate * 0.8), side: u.side });
    }
    return;
  }
  // 待命工程师被动伴随焊修：优先抢修 3.6 格内血量比例最低的受损友军地面载具；
  // V283 扩展：无伤车时自动免费焊修 3.2 格内受损友军建筑/炮塔，并主动前往 5.5 格内已侦测敌雷安全排雷（严守迷雾绝不透视未侦测地雷）
  if ((!u.order || u.order.type === 'idle') && !u.path && world.tickCount % 6 === 0) {
    let best = null, bestRatio = 0.999;
    for (const t of world.entities.values()) {
      if (t.dead || t.kind !== 'unit' || t.id === u.id || !world.allied(u.side, t.side)) continue;
      const d = UNITS[t.type];
      if (!d || d.inf || d.fly) continue;
      if (t.hp >= t.maxHp - 1) continue;
      if (dist(u.x, u.y, t.x, t.y) > 3.6) continue;
      const ratio = t.hp / t.maxHp;
      if (ratio < bestRatio) { bestRatio = ratio; best = t; }
    }
    if (best) {
      u.dir = Math.atan2(best.y - u.y, best.x - u.x);
      const heal = Math.min((24 / TICK_RATE) * 6, best.maxHp - best.hp);
      best.hp += heal;
      world.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: best.x, y2: best.y, side: u.side, ttl: 6, max: 6 });
      if (world.tickCount % 24 === 0) {
        world.events.push({ type: 'weld', x: best.x, y: best.y, heal: 19, side: u.side });
      }
      return;
    }
    // V283 Priority 2: 伴随焊修 3.2 格内受损友军建筑/防线炮塔（免费前线维护，星际 SCV/红警经典质感）
    let bestBld = null, bestBldRatio = 0.999;
    for (const b of world.entities.values()) {
      if (b.dead || b.kind !== 'building' || !world.allied(u.side, b.side)) continue;
      if (b.hp >= b.maxHp - 1) continue;
      if (world.distToBuilding(u, b) > 3.2) continue;
      const ratio = b.hp / b.maxHp;
      if (ratio < bestBldRatio || (ratio === bestBldRatio && bestBld && b.id < bestBld.id)) {
        bestBldRatio = ratio; bestBld = b;
      }
    }
    if (bestBld) {
      u.dir = Math.atan2(bestBld.y - u.y, bestBld.x - u.x);
      const heal = Math.min((18 / TICK_RATE) * 6, bestBld.maxHp - bestBld.hp);
      bestBld.hp += heal;
      world.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: bestBld.x, y2: bestBld.y, side: u.side, ttl: 6, max: 6 });
      if (world.tickCount % 24 === 0) {
        world.events.push({ type: 'weld', x: bestBld.x, y: bestBld.y, heal: 14, side: u.side });
      }
      return;
    }
    // V283 Priority 3: 自动扫除 5.5 格内已侦测的敌方潜伏地雷（绝不穿雾偷看未侦测地雷）
    if (world.mines?.length) {
      let bestMine = null, bestMineD = 5.55;
      for (const m of world.mines) {
        if (m.arm > 0 || !world.hostile(u.side, m.side)) continue;
        const d = dist(u.x, u.y, m.x, m.y);
        if (d <= MINE_RULES.disarmRadius || d >= bestMineD) continue;
        if (!isMineDetectedBySide(world, m, u.side)) continue;
        bestMineD = d;
        bestMine = m;
      }
      if (bestMine) {
        world.setPath(u, bestMine.x, bestMine.y);
        return;
      }
    }
    // V295 Priority 4: 河谷/断桥自动抢修（7.5 格内有断桥或受损 <85% 桥梁维修屋且无敌军近身把守时，待命工程师自动前往重建）
    if (world.bridges?.length) {
      let bestHut = null, bestHutD = 7.55;
      for (const b of world.entities.values()) {
        if (b.dead || b.kind !== 'building' || !BUILDINGS[b.type]?.bridgeHut) continue;
        const br = bridgeById(world, b.bridgeId);
        if (!br || !br.destructible || (!br.broken && br.hp >= br.maxHp * 0.85)) continue;
        const d = dist(u.x, u.y, b.x, b.y);
        if (d >= bestHutD) continue;
        let guarded = false;
        for (const foe of world.entities.values()) {
          if (foe.dead || foe.kind !== 'unit' || !foe.weapon || !world.hostile(u.side, foe.side)) continue;
          if (dist(foe.x, foe.y, b.x, b.y) <= 4.5) { guarded = true; break; }
        }
        if (guarded) continue;
        bestHutD = d;
        bestHut = b;
      }
      if (bestHut) {
        u.repathCd = 0;
        u.order = { type: 'capture', targetId: bestHut.id };
        world.setPath(u, bestHut.x, bestHut.y);
      }
    }
  }
}

// ---------- 工程师占领 ----------
export function updateCapture(world, u) {
  const t = world.entities.get(u.order.targetId);
  if (!t || t.dead || world.allied(u.side, t.side)) {
    u.path = null;
    u.targetId = null;
    world.arriveAdvance(u);
    return;
  }
  if (world.distToBuilding(u, t) > UNITS[u.type].buildingReach) {
    if (!u.path && --u.repathCd <= 0) {
      u.repathCd = 15;
      world.setPath(u, t.x, t.y);
    }
    return;
  }
  u.path = null;
  // PR #23 桥梁维修小屋：工程师抵达即刻重建/加固对应跨河大桥（不转移小屋归属，保障永不锁死）
  if (BUILDINGS[t.type]?.bridgeHut) {
    const br = bridgeById(world, t.bridgeId);
    if (br && br.destructible && (br.broken || br.hp < br.maxHp)) {
      repairBridge(world, br, u.side, u);
    } else {
      if (u.side === world.humanSide) world.messages.push({ side: u.side, text: '大桥结构完好无损，无需维修', ttl: 100 });
      u.order = { type: 'idle' };
    }
    return;
  }
  // 中立建筑可直接占领；敌方建筑需先打残（<50%）
  if (t.side === 'neutral' || t.hp < t.maxHp * 0.5) {
    const wasNeutral = t.side === 'neutral';
    const prevSide = t.side;
    // V196: 占领敌方驻军堡垒前先强制驱离原敌军驻员，并重置建筑断电/暂挂私密态
    if (!wasNeutral && t.garrison?.length) {
      evacuateGarrison(world, prevSide, t, true);
    }
    world.discardProduction(t);
    t.side = u.side;
    if (isTechUplink(t) && world._spatial) world._spatial.uplinkDirty = true;
    t.poweredOff = false;
    t.prodPaused = false;
    if (!wasNeutral) applyCaptureSabotageBonus(world, u.side, prevSide, t);
    t.rally = world.defaultRally(t);
    t.repairSelf = false;
    t.targetId = null;
    t.burst = null;
    for (const other of world.entities.values()) {
      if (other === u || !world.allied(other.side, t.side)) continue;
      if (other.burst?.targetId === t.id) other.burst = null;
      const capturing = other.order?.type === 'capture' && other.order.targetId === t.id;
      if (other.targetId !== t.id && !capturing) continue;
      other.targetId = null;
      if (capturing || other.order?.type === 'attack') {
        other.path = null;
        world.arriveAdvance(other);
      }
    }
    const bDef = BUILDINGS[t.type];
    const label = bDef.name;
    // 玩法模式占领奖金 + 战略油井首次占领启动奖金 (+$500)
    const bonus = (wasNeutral ? (world.mode?.captureBonus || 0) : 0) + (wasNeutral ? (bDef.captureBonus || 0) : 0);
    if (bonus) world.credits[u.side] += bonus;
    // 确定性锁步：对全部真人席无条件充能战术狂热（显式传 u.side，不依赖客户端本地 humanSide）
    addSurge(world, 22, t.x, t.y, u.side);
    if (u.side === world.humanSide) {
      const fxTxt = isOilDerrick(t) && bonus ? `🛢 油井启用 +$${bonus}`
        : isTechUplink(t) ? '🛰 卫星站上线!'
        : isFieldHospital(t) ? '✚ 野战医院上线!'
        : wasNeutral ? (bonus ? `占领！+$${bonus}` : '占领！') : '夺占！';
      world.fx.push({ type: 'text', text: fxTxt, color: isTechUplink(t) ? '#6df2ff' : '#7ee787', x: t.x, y: t.y - 1, ttl: 95, max: 95 });
      const msgTxt = isOilDerrick(t)
        ? `🛢 已占领${label}！${bonus ? `获启采奖金 +$${bonus}，` : ''}持续产出 +$${TERRAIN_RULES.derrick.income}/5s`
        : t.type === 'uplink'
          ? `🛰 已占领${label}！解锁 13 格雷达视野、指挥官冷却 -20%、全军移速 +10%！`
          : t.type === 'hospital'
            ? `✚ 已占领${label}！全军步兵持续自愈 +${TERRAIN_RULES.hospital.globalHeal} HP/s（院区 ${TERRAIN_RULES.hospital.nearRadius} 格内三倍速 +${TERRAIN_RULES.hospital.nearHeal} HP/s）！`
            : `${wasNeutral ? '已占领中立' : '已占领敌方'}${label}！`;
      world.messages.push({ side: u.side, text: msgTxt, ttl: 165 });
      world.events.push({ type: 'capture' });
      if (t.type === 'derrick' || t.type === 'uplink' || t.type === 'hospital') {
        const enLabel = t.type === 'derrick' ? 'Oil Derrick' : t.type === 'uplink' ? 'Tech Uplink' : 'Field Hospital';
        recordChronicle(world, 'capture', {
          zh: `成功占领${label}${bonus ? `（启采奖金 +$${bonus}）` : ''}！`,
          en: `Captured strategic ${enLabel}${bonus ? ` (+$${bonus} bonus)` : ''}!`,
          x: t.x, y: t.y,
        });
      }
    }
    world.entities.delete(u.id);
  } else {
    if (u.side === world.humanSide) world.messages.push({ side: u.side, text: '目标血量过高，无法占领（需低于50%）', ttl: 120 });
    u.order = { type: 'idle' };
  }
}

// ---------- 战争迷雾 ----------
