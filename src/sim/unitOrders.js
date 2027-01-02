// Red Alert L4 Unit Tactical Orders, Formation Deployment, Movement, Field Repair & Capture
// Pure modular subsystem operating on the SimWorld contract.

import { T, UNITS, BUILDINGS, WEAPONS, buildTicks, UNIT_SKILLS } from "../config.js";
import { dist, clamp } from "./util.js";
import { nearestOpen } from "./pathfind.js";
import { updatePower, findNearestOre, findRefinery } from "./economy.js";
import { isStealthDetectedBySide } from "./visibility.js";
import { canTargetLayer, effectiveRange } from "./combat.js";
import { isHijackableChassis, cmdHijack } from "./tricks.js";
import { deployMinefield } from "./mines.js";
import { bridgeById, findNearestDeployFootprint } from "./terrainOps.js";
import { computeFormationSlots } from "./formation.js";
import {
  canUnitGarrison, canUnitEmbark, evacuateGarrison, evacuateGarrisonOne,
  unloadTransport, unloadTransportOne,
  isNearLandShore, findNearestShoreTile,
} from "./garrison.js";
import {
  isHarvester,
  isCommandHub,
  isUnitProducer,
} from "../data/entityTraits.js";
export {
  separateUnits,
  setPath,
  updatePatrol,
  updateStance,
  updateEscort,
  arriveAdvance,
  updateMovement,
  updateFieldRepair,
  updateCapture,
} from "./unitMotion.js";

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

export function cmdMove(world, side, ids, x, y, mode, queued = false, offs = null, matchSpeed = false) {
  if (!Array.isArray(ids) || !ids.length || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (!offs) offs = groupOffsets(ids.length);
  // 塔防威胁提示：仅单机模式且仅针对「已侦察探索过但当前无实时视野(fog === 1)」的敌塔预警，绝不透视未探索黑雾(fog === 0)
  if (!world.multiHuman && side === world.humanSide && mode === 'attackmove' && world.tickCount - (world.turretTipTick ?? -9999) > 1200) {
    let scouted = 0;
    for (const b of world.entities.values()) {
      if (b.kind !== 'building' || !world.hostile(side, b.side) || b.dead || !b.weapon) continue;
      if (Math.hypot(b.x - x, b.y - y) > 9) continue;
      if (world.fog[world.idx(Math.floor(b.x), Math.floor(b.y))] !== 1) continue;
      scouted++;
    }
    if (scouted >= 2) {
      world.turretTipTick = world.tickCount;
      world.messages.push({ side, text: `⚠ 目标区域侦察记忆中仍有 ${scouted} 座敌方防御塔，建议重新侦察再推进！`, ttl: 200 });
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
    if (mode === 'move') u.burst = null;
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
  if (!Array.isArray(ids) || !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return false;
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
    if (!t || t.dead || world.allied(u.side, t.side) || (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, u.side))) return world.popQueued(u);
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
    if (!t || t.dead || !isHijackableChassis(world, u.side, t) || (UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, u.side))) return world.popQueued(u);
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
  if (!Array.isArray(ids) || !ids.length || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  x = clamp(x, 1, world.w - 1);
  y = clamp(y, 1, world.h - 1);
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const eligible = [];
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const vip = world.entities.get(targetId);
  if (!vip || vip.dead || vip.kind !== 'unit' || !world.allied(side, vip.side)) return false;
  const sentIds = [];
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const fixedRef = refineryId != null ? world.entities.get(refineryId) : null;
  const validFixed = fixedRef && !fixedRef.dead && fixedRef.kind === 'building'
    && fixedRef.side === side && !fixedRef.poweredOff && BUILDINGS[fixedRef.type]?.refinery
    ? fixedRef : null;
  const sent = [];
  let totalOre = 0;
  let missingRef = false;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const t = world.entities.get(targetId);
  if (!t || world.allied(side, t.side)) return false;
  // V192: 未被反隐侦测到的敌方隐形单位不可通过手动右键指令远距点名锁定
  if (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, side)) return false;
  const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
  const targetIsAir = t.kind === 'unit' && !!UNITS[t.type]?.fly;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    const def = UNITS[u.type];
    if (def.capture && t.kind === 'building' && !isTrap) { world.cmdCapture(side, [id], targetId, queued); continue; }
    if (def.capture && isHijackableChassis(world, side, t)) { cmdHijack(world, side, [id], targetId, queued); continue; }
    if (t.side === 'neutral' && !isTrap) continue;
    if (!u.weapon || !canTargetLayer(WEAPONS[u.weapon], targetIsAir)) continue;
    if (isTrap && WEAPONS[u.weapon]?.airOnly) continue;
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const t = world.entities.get(targetId);
  if (!t || t.dead) return false;
  if (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, side)) return false;
  const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
  if (!world.hostile(side, t.side) && !isTrap) return false;
  const isAir = !!world.unitDef(t)?.fly;
  let locked = 0;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const tx = clamp(x, 1, world.w - 1);
  const ty = clamp(y, 1, world.h - 1);
  const sentIds = [];
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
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
  if (!Array.isArray(ids) || !ids.length) return false;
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const target = world.entities.get(targetId);
  if (target?.kind !== 'building' || world.allied(side, target.side) || BUILDINGS[target.type]?.explosiveTrap
    || (target.side === 'neutral' && BUILDINGS[target.type]?.garrisonCap > 0)) return false;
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const t = world.entities.get(targetId);
  if (!t || t.dead || !world.allied(side, t.side) || t.hp >= t.maxHp - 0.5) return false;
  const validVeh = t.kind === 'unit' && !UNITS[t.type]?.inf && !UNITS[t.type]?.fly;
  const validBld = t.kind === 'building' && !BUILDINGS[t.type]?.indestructible;
  if (!validVeh && !validBld) return false;
  let sent = 0;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const b = world.entities.get(targetId);
  if (!b || b.dead || b.kind !== 'building') return false;
  let sent = 0;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
  const t = world.entities.get(targetId);
  if (!t || t.dead || t.kind !== 'unit' || t.side !== side) return false;
  let sent = 0;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
  let any = false;
  for (const id of ids) {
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
  if (!Array.isArray(ids) || !ids.length) return false;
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
  if (!Array.isArray(ids) || !ids.length) return false;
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
    u.path = null; u._deferredPath = null; u.targetId = null; u.burst = null;
    if (isHarvester(u)) u.order = { type: 'harvest' };
  }
}

// V163 指定海滩坐标自动抢滩卸载（到达近岸即刻自动放下全部载员）
export function cmdUnloadAt(world, side, ids, x, y, queued = false) {
  if (!Array.isArray(ids) || !ids.length || !Number.isFinite(x) || !Number.isFinite(y)) return false;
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
  if (!b || b.dead || b.kind !== 'building' || b.side !== side) return false;
  const anchor = followId != null ? world.entities.get(followId) : null;
  if (anchor && anchor.kind === 'unit' && !anchor.dead && world.allied(side, anchor.side)) {
    b.rally = { x: anchor.x, y: anchor.y, followId: anchor.id, attackMove: !!attackMove };
    if (side === world.humanSide) {
      const uName = UNITS[anchor.type]?.name || anchor.type;
      world.messages.push({ side, text: `🚩 ${BUILDINGS[b.type].name}集结点已跟随「${uName}」（出兵自动增援并归队）`, ttl: 105 });
    }
    return true;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  x = clamp(x, 1, world.w - 1);
  y = clamp(y, 1, world.h - 1);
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
