// Red Alert L4 Unit Motion, Pathing, Stances, Separation, Field Repair & Capture
// Pure deterministic simulation subsystem operating on the SimWorld contract.

import { UNITS, BUILDINGS, WEAPONS, TICK_RATE, CRATES, HERO_SKILLS, TERRAIN_RULES } from "../config.js";
import { dist, clamp } from "./util.js";
import { findPath, nearestOpen } from "./pathfind.js";
import { TACTIC_RULES, ACE_AURA_RULES, isInspiredByAce } from "./combatTactics.js";
import { forEachInRadius } from "./spatial.js";
import { applyCaptureSabotageBonus } from "./tricks.js";
import { isMineDetectedBySide, MINE_RULES } from "./mines.js";
import { addSurge } from "./rewards.js";
import { bridgeById, hasTechUplink, repairBridge } from "./terrainOps.js";
import { evacuateGarrison } from "./garrison.js";
import { REVERSE_SPEED_MUL } from "./teamplay.js";
import { recordChronicle } from "./chronicle.js";
import {
  isHarvester,
  isFieldHospital,
  isTechUplink,
  isOilDerrick,
} from "../data/entityTraits.js";

// 重型履带/机甲载具：行进中可直接碾压敌方步兵
const CRUSH_UNITS = new Set(["cheetah", "tyrant", "apoc", "titan", "harvester"]);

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
  const R_GROUND = 0.42;
  const heavyAirTypes = new Set(['kirov', 'carrier', 'gunship']);
  for (const [k, cell] of grid) {
    const cx = Math.floor(k / 1000), cy = k % 1000;
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i];
      const aFly = !!UNITS[a.type]?.fly;
      const aHeavyAir = aFly && heavyAirTypes.has(a.type);
      const cellRange = aFly ? 3 : 1;
      // 本格 + 右/下方向邻格（方向去重保证每对只算一次，避免双向重复推挤加倍）
      for (let gy = 0; gy <= cellRange; gy++) {
        for (let gx = -cellRange; gx <= cellRange; gx++) {
          if (gy === 0 && gx < 0) continue; // 左/上邻格由对方格子处理
          const nk = (cx + gx) * 1000 + (cy + gy);
          const other = nk === k ? cell : grid.get(nk);
          if (!other) continue;
          for (let j = nk === k ? i + 1 : 0; j < other.length; j++) {
            const b = other[j];
            if (b.id === a.id || !!UNITS[b.type]?.fly !== aFly) continue; // 空地分层
            const R = aFly ? ((aHeavyAir || heavyAirTypes.has(b.type)) ? 1.15 : 0.78) : R_GROUND;
            const dx = b.x - a.x, dy = b.y - a.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= R * R) continue;
            const d = Math.sqrt(d2), push = (R - d) * (aFly ? 0.09 : 0.06);
            // 生产集结点可能完全重合；固定初始方向，不消耗对局随机数。
            const px = d ? dx / d * push : push, py = d ? dy / d * push : 0;
            // 前向阻挡检查：分离不许把单位推进建筑/岩石（否则会卡在 footprint 里），空军严守地图边界
            const aAmp = !!UNITS[a.type]?.amphibious;
            const bAmp = !!UNITS[b.type]?.amphibious;
            const nax = aFly ? clamp(a.x - px, 1, world.w - 1) : a.x - px;
            const nay = aFly ? clamp(a.y - py, 1, world.h - 1) : a.y - py;
            if (aFly || !world.isBlocked(Math.floor(nax), Math.floor(nay), aAmp)) { a.x = nax; a.y = nay; }
            const nbx = aFly ? clamp(b.x + px, 1, world.w - 1) : b.x + px;
            const nby = aFly ? clamp(b.y + py, 1, world.h - 1) : b.y + py;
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
  const rawTx = clamp(Math.floor(x), 0, world.w - 1), rawTy = clamp(Math.floor(y), 0, world.h - 1);
  let tx = rawTx, ty = rawTy;
  let snappedGoal = false;
  if (!def.fly && snap && world.isBlocked(tx, ty, amp) && !world.buildingAt(tx, ty)) {
    const alt = nearestOpen(world, tx, ty, 4, amp);
    if (alt) { tx = alt.x; ty = alt.y; snappedGoal = (tx !== rawTx || ty !== rawTy); }
  }
  let reach = def.buildingReach;
  if (!world.standardDuel && u.weapon && (u.order?.type === 'attackmove' || u.order?.type === 'attack')) {
    const target = world.buildingAt(tx, ty);
    if (target && world.hostile(u.side, target.side)) {
      const halfDiagonal = Math.hypot(target.w, target.h) / 2;
      reach = Math.max(Math.SQRT1_2, WEAPONS[u.weapon].range - halfDiagonal);
    }
  }
  // P0-D: 每帧超过 12 次全图精搜时改入确定性顺延队列（1-3 tick 后完整寻路），并清空旧路防覆盖
  if (++world._pathOps > 12) {
    u.path = null; u.pathi = 0;
    u._deferredPath = { x, y, snap };
    u.repathCd = Math.max(1, Math.min(6, Math.ceil((world._pathOps - 12) / 10)));
    return true;
  }
  u._deferredPath = null;
  const path = findPath(world, u.x, u.y, tx, ty, def.fly, Infinity, reach, amp);
  if (path && path.length > 0) { u.path = path; u.pathi = 0; u._pathFailed = 0; return true; }
  u.path = path ?? []; u.pathi = 0;
  // 不可通行目标若已到达最近可达边界（path === []），标记到达避免死循环重寻
  u._pathFailed = path === null ? (u._pathFailed || 0) + 1 : (snappedGoal && dist(u.x, u.y, x, y) > 2.2 ? 3 : 0);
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
  if (u.sieged) { u.path = null; u._deferredPath = null; return; }
  if (u._deferredPath) {
    if ((u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      const dp = u._deferredPath;
      u._deferredPath = null;
      world.setPath(u, dp.x, dp.y, dp.snap);
    }
    if (!u.path) return;
  }
  if (!u.path) return;
  const wp = u.path[u.pathi];
  if (!wp) { // 空路径：同格到达才推进队列；远距目标不可达时做确定性退避重试，绝不静默删指令
    u.path = null;
    if (u.order?.type === 'move' || u.order?.type === 'attackmove') {
      const nearGoal = Number.isFinite(u.order.x) && dist(u.x, u.y, u.order.x, u.order.y) <= 2.2;
      if (nearGoal || (u._pathFailed || 0) >= 3) {
        u._pathFailed = 0;
        world.arriveAdvance(u);
      } else {
        u._deferredPath = { x: u.order.x, y: u.order.y, snap: true };
        u.repathCd = 12;
      }
    }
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
      if (u.order?.type === 'move' || u.order?.type === 'attackmove') {
        const nearGoal = !Number.isFinite(u.order.x) || dist(u.x, u.y, u.order.x, u.order.y) <= 2.2;
        if (nearGoal || (u._pathFailed || 0) >= 3) {
          u._pathFailed = 0;
          world.arriveAdvance(u);
        } else {
          u._deferredPath = { x: u.order.x, y: u.order.y, snap: true };
          u.repathCd = 10;
        }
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
  // 禁止工程师占领民用驻防堡垒（杜绝 neutral 模式进出堡垒无限刷钱/刷狂热漏洞）
  if (BUILDINGS[t.type]?.garrisonCap > 0 && t.side === 'neutral') {
    u.order = { type: 'idle' };
    u.path = null;
    return;
  }
  // 中立建筑可直接占领；敌方建筑需先打残（<50%）
  if (t.side === 'neutral' || t.hp < t.maxHp * 0.5) {
    const wasNeutral = t.side === 'neutral';
    const firstCapture = wasNeutral && !t._captureBonusPaid;
    if (firstCapture) t._captureBonusPaid = true;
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
    // 玩法模式占领奖金 + 战略油井首次占领启动奖金 (+$500) — 每座中立设施每局限领一次，杜绝刷钱
    const bonus = (firstCapture ? (world.mode?.captureBonus || 0) : 0) + (firstCapture ? (bDef.captureBonus || 0) : 0);
    if (bonus) world.credits[u.side] += bonus;
    // 确定性锁步：对全部真人席无条件充能战术狂热（显式传 u.side，不依赖客户端本地 humanSide）
    if (firstCapture || !wasNeutral) addSurge(world, 22, t.x, t.y, u.side);
    if (u.side === world.humanSide) {
      const fxTxt = isOilDerrick(t) && bonus ? `🛢 油井启用 +$${bonus}`
        : isTechUplink(t) ? '🛰 卫星站上线!'
        : isFieldHospital(t) ? '✚ 野战医院上线!'
        : wasNeutral ? (bonus ? `占领！+$${bonus}` : '占领！') : '夺占！';
      world.fx.push({ type: 'text', text: fxTxt, color: isTechUplink(t) ? '#6df2ff' : '#7ee787', x: t.x, y: t.y - 1, ttl: 95, max: 95 });
      const msgTxt = isOilDerrick(t)
        ? `🛢 已占领${label}！${bonus ? `获启采奖金 +$${bonus}，` : ''}持续产出 +$${TERRAIN_RULES.derrick.income}/5s`
        : isTechUplink(t)
          ? `🛰 已占领${label}！解锁 13 格雷达视野、指挥官冷却 -20%、全军移速 +10%！`
          : isFieldHospital(t)
            ? `✚ 已占领${label}！全军步兵持续自愈 +${TERRAIN_RULES.hospital.globalHeal} HP/s（院区 ${TERRAIN_RULES.hospital.nearRadius} 格内三倍速 +${TERRAIN_RULES.hospital.nearHeal} HP/s）！`
            : `${wasNeutral ? '已占领中立' : '已占领敌方'}${label}！`;
      world.messages.push({ side: u.side, text: msgTxt, ttl: 165 });
      world.events.push({ type: 'capture' });
      if (isOilDerrick(t) || isTechUplink(t) || isFieldHospital(t)) {
        const enLabel = isOilDerrick(t) ? 'Oil Derrick' : isTechUplink(t) ? 'Tech Uplink' : 'Field Hospital';
        recordChronicle(world, 'capture', {
          zh: `成功占领${label}${bonus ? `（启采奖金 +$${bonus}）` : ''}！`,
          en: `Captured strategic ${enLabel}${bonus ? ` (+$${bonus} bonus)` : ''}!`,
          x: t.x, y: t.y,
        });
      }
    }
    u.dead = true;
    world.entities.delete(u.id);
  } else {
    if (u.side === world.humanSide) world.messages.push({ side: u.side, text: '目标血量过高，无法占领（需低于50%）', ttl: 120 });
    u.order = { type: 'idle' };
  }
}
