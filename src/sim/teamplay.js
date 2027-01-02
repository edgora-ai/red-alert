// PR #26 团战配合（4 向战术信号 + AI 队友同步合流 + 盟友军费援助 + 光棱充能折射）与高上限微操（倒车护前甲 / 战术烟雾弹 / 一键散兵）
// 纯模拟层模块：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { UNITS, TICK_RATE } from '../config.js';
import { clamp, dist } from './util.js';
import { nearestOpen } from './pathfind.js';

export const PING_KINDS = {
  attack: { id: 'attack', zh: '进攻集火', en: 'ATTACK', color: '#ff5c52', hex: 0xff5c52 },
  defend: { id: 'defend', zh: '紧急协防', en: 'DEFEND', color: '#4ecbff', hex: 0x4ecbff },
  rally:  { id: 'rally',  zh: '集结合流', en: 'RALLY',  color: '#7ee787', hex: 0x7ee787 },
  danger: { id: 'danger', zh: '敌情警告', en: 'DANGER', color: '#ffd866', hex: 0xffd866 },
};

export const SMOKE_RULES = {
  units: new Set(['cheetah', 'tyrant', 'hunter', 'prism', 'mirage', 'aurora', 'hovercraft', 'apoc', 'titan']),
  radius: 3.4,
  duration: Math.round(6.5 * TICK_RATE),
  cooldown: 28 * TICK_RATE,
  dmgMul: 0.75,      // 烟雾内远程直击减伤 25%
  visionDist: 2.6,   // 敌军须近身 2.6 格内才能锁定烟雾中目标
};

export const COMBO_RULES = {
  superconductDmgMul: 1.35,   // EMP/磁暴瘫痪 + 重炮/光棱触发「超导破甲」+35% 爆伤
  superconductArcDmg: 45,     // 超导二次感生电弧伤害
  superconductArcRange: 3.6,  // 感生电弧跳跃半径
  superconductMaxArcs: 2,
  prismLinkRange: 4.5,        // 光棱坦克充能折射支援半径（含队友光棱！）
  prismLinkBonus: 0.25,       // 每台充能光棱 +25% 伤害
  prismLinkMax: 3,            // 最多 3 台串联（最高 +75%！）
};

export const REVERSE_SPEED_MUL = 0.78;
export const TRANSFER_AMOUNT = 500;

export function initTeamplay(world) {
  world.pings = [];
  world.lastTeamPing = {};
  world.pingCd = {};
  world.smokeClouds = [];
  world._nextPingId = 1;
}

export function tickTeamplay(world) {
  for (let i = world.pings.length - 1; i >= 0; i--) {
    if (--world.pings[i].ttl <= 0) world.pings.splice(i, 1);
  }
  for (let i = world.smokeClouds.length - 1; i >= 0; i--) {
    if (--world.smokeClouds[i].ttl <= 0) world.smokeClouds.splice(i, 1);
  }
  for (const u of world.entities.values()) {
    if (u.kind === 'unit' && !u.dead && (u.smokeCd || 0) > 0) u.smokeCd--;
  }
}

// ================== 1. 团战 4 向战术信号 ==================

export function issuePing(world, side, kind = 'attack', x = 48, y = 48) {
  if (world.winner || !world.sides[side] || world.eliminated.has(side)) return false;
  const spec = PING_KINDS[kind] || PING_KINDS.attack;
  if (world.tickCount - (world.pingCd[side] ?? -999) < 15) return false;
  world.pingCd[side] = world.tickCount;

  const px = clamp(Number(x) || world.w * 0.5, 1, world.w - 1);
  const py = clamp(Number(y) || world.h * 0.5, 1, world.h - 1);
  const team = world.teamOf(side);
  const ping = {
    id: world._nextPingId++,
    side, team,
    kind: spec.id,
    x: px, y: py,
    tick: world.tickCount,
    ttl: 240, max: 240,
  };
  world.pings.push(ping);
  if (world.pings.length > 12) world.pings.shift();
  world.lastTeamPing[team] = ping;

  // 仅向同队玩家或观战推送战术提示与信号音
  const visibleToLocal = world.spectating || world.allied(world.localSide, side);
  if (visibleToLocal) {
    const senderName = side === world.localSide ? '我方' : (world.sides[side]?.name || '盟友');
    world.messages.push({ side: world.localSide, text: `📡 [${senderName}] 战术信号：${spec.zh}`, ttl: 120 });
    world.alerts.push({ x: px, y: py, ttl: 160, max: 160, side: world.localSide, pingKind: spec.id });
    world.events.push({ type: 'ping', kind: spec.id, x: px, y: py });
  }
  return true;
}

// ================== 2. 盟友军费应急援助 ==================

export function transferCredits(world, fromSide, toSide, amount = TRANSFER_AMOUNT) {
  if (world.winner || !world.sides[fromSide] || !world.sides[toSide]) return false;
  if (fromSide === toSide || !world.allied(fromSide, toSide) || world.eliminated.has(fromSide) || world.eliminated.has(toSide)) return false;
  const rawAmt = Number(amount);
  if (!Number.isFinite(rawAmt)) return false;
  const amt = Math.max(100, Math.min(2000, Math.floor(rawAmt)));
  if ((world.credits[fromSide] || 0) < amt) {
    if (fromSide === world.humanSide) {
      world.messages.push({ side: fromSide, text: `资金不足，无法向盟友援助 $${amt}`, ttl: 80 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  world.credits[fromSide] -= amt;
  world.credits[toSide] += amt;
  const allyBase = world.buildingsOf(toSide).find(b => b.type === 'yard') || world.buildingsOf(toSide)[0];
  if (allyBase) {
    world.fx.push({ type: 'text', text: `+$${amt} 盟友援助`, color: '#ffd866', x: allyBase.x, y: allyBase.y - 1.3, ttl: 75, max: 75 });
  }
  if (fromSide === world.humanSide) {
    const targetName = world.sides[toSide]?.name || '盟友';
    world.messages.push({ side: world.localSide, text: `💰 已向「${targetName}」划拨应急军费 $${amt}！`, ttl: 110 });
    world.events.push({ type: 'ready' });
  } else if (toSide === world.humanSide) {
    const senderName = world.sides[fromSide]?.name || '盟友';
    world.messages.push({ side: world.localSide, text: `💰 收到来自「${senderName}」的应急军费 $${amt}！`, ttl: 110 });
    world.events.push({ type: 'ready' });
  }
  return true;
}

// ================== 3. 光棱充能折射联动（含跨队友协同！） ==================

export function findPrismSupporters(world, shooter) {
  if (!shooter || shooter.type !== 'prism' || shooter.dead) return [];
  const out = [];
  const bonusRange = world.subFaction?.[shooter.side]?.prismLinkBonusRange || 0;
  const maxRange = COMBO_RULES.prismLinkRange + bonusRange;
  for (const ally of world.entities.values()) {
    if (ally.dead || ally.id === shooter.id || ally.kind !== 'unit' || ally.type !== 'prism') continue;
    if (!world.allied(ally.side, shooter.side)) continue;
    if (ally.stun > 0 || ally.poweredOff || (ally.cooldown || 0) > 10) continue;
    const d = dist(shooter.x, shooter.y, ally.x, ally.y);
    if (d <= maxRange) out.push({ ally, d });
  }
  out.sort((a, b) => a.d - b.d);
  return out.slice(0, COMBO_RULES.prismLinkMax).map(entry => entry.ally);
}

// V93: 蓝军专属「光棱防御塔串联增幅网」——周边最多 3 座在线友方光棱塔汇聚光束，每座 +40% 伤害（最高 +120%）
export function findPrismTowerSupporters(world, shooter) {
  if (!shooter || shooter.type !== 'prism_tower' || shooter.dead) return [];
  const out = [];
  const bonusRange = world.subFaction?.[shooter.side]?.prismLinkBonusRange || 0;
  const maxRange = 7.8 + bonusRange;
  for (const ally of world.entities.values()) {
    if (ally.dead || ally.id === shooter.id || ally.kind !== 'building' || ally.type !== 'prism_tower') continue;
    if (!world.allied(ally.side, shooter.side)) continue;
    if (ally.stun > 0 || ally.poweredOff || (ally.cooldown || 0) > 10) continue;
    if (world.power?.[ally.side]?.low && !(ally.overcharged > 0)) continue;
    if ((ally.cooldown || 0) > 10) continue;
    const d = dist(shooter.x, shooter.y, ally.x, ally.y);
    if (d <= maxRange) out.push({ ally, d });
  }
  out.sort((a, b) => a.d - b.d);
  return out.slice(0, 3).map(entry => entry.ally);
}

// ================== 4. 装甲战术烟雾弹 ==================

export function isInSmoke(world, x, y) {
  for (const c of world.smokeClouds || []) {
    if (dist(x, y, c.x, c.y) <= c.r) return c;
  }
  return null;
}

export function canUseSmoke(u) {
  return !!(u && u.kind === 'unit' && !u.dead && SMOKE_RULES.units.has(u.type));
}

export function deploySmoke(world, side, ids = []) {
  if (world.winner || !world.sides[side] || world.eliminated.has(side)) return false;
  if (!Array.isArray(ids) || !ids.length) return false;
  let deployed = 0;
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!canUseSmoke(u) || u.side !== side || (u.smokeCd || 0) > 0 || u.stun > 0) continue;
    u.smokeCd = SMOKE_RULES.cooldown;
    const cloud = {
      id: world._nextPingId++,
      side, x: u.x, y: u.y,
      r: SMOKE_RULES.radius,
      ttl: SMOKE_RULES.duration,
      max: SMOKE_RULES.duration,
    };
    world.smokeClouds.push(cloud);
    // 立刻打断锁定烟雾区内己方载具的追踪导弹，并解除远处敌方单位/炮塔的既有锁定！
    for (const p of world.projectiles || []) {
      if (!p.homing || !world.hostile(side, p.side)) continue;
      const tgt = p.targetId != null ? world.entities.get(p.targetId) : null;
      if (tgt && dist(tgt.x, tgt.y, u.x, u.y) <= SMOKE_RULES.radius) {
        p.homing = false;
      }
    }
    for (const foe of world.entities.values()) {
      if (foe.dead || !world.hostile(side, foe.side)) continue;
      const tid = foe.targetId ?? foe.focusTargetId;
      if (tid == null) continue;
      const tgt = world.entities.get(tid);
      if (!tgt || tgt.dead || tgt.kind !== 'unit') continue;
      if (dist(tgt.x, tgt.y, u.x, u.y) > SMOKE_RULES.radius) continue;
      if (dist(foe.x, foe.y, tgt.x, tgt.y) <= SMOKE_RULES.visionDist) continue;
      const scanned = (world.scans || []).some(sc => world.allied(sc.side, foe.side) && dist(tgt.x, tgt.y, sc.x, sc.y) <= sc.r);
      if (!scanned) {
        if (foe.targetId === tid) foe.targetId = null;
        if (foe.focusTargetId === tid) foe.focusTargetId = null;
      }
    }
    world.fx.push({ type: 'smokePop', side, x: u.x, y: u.y, r: SMOKE_RULES.radius, ttl: 24, max: 24 });
    deployed++;
  }
  if (deployed > 0) {
    if (world.stats?.[side]) world.stats[side].powersUsed = (world.stats[side].powersUsed || 0) + 1;
    if (side === world.humanSide) {
      const lead = world.entities.get(ids.find(id => canUseSmoke(world.entities.get(id))));
      if (lead) world.fx.push({ type: 'text', text: '💨 战术烟幕!', color: '#b4e8ff', x: lead.x, y: lead.y - 1.1, ttl: 55, max: 55 });
      world.events.push({ type: 'smoke', x: lead?.x ?? 48, y: lead?.y ?? 48 });
    }
    return true;
  }
  if (side === world.humanSide) {
    const cdList = ids.map(id => world.entities.get(id)).filter(u => canUseSmoke(u) && u.side === side && u.smokeCd > 0);
    if (cdList.length) {
      const minSec = Math.ceil(Math.min(...cdList.map(u => u.smokeCd)) / TICK_RATE);
      world.messages.push({ side, text: `战术烟雾弹冷却中（${minSec}s）`, ttl: 70 });
      world.events.push({ type: 'error' });
    }
  }
  return false;
}

// ================== 5. 经典红警一键散兵（智能躲避 Boss 蓄力红圈 / 核弹 / 空袭 / 炮击） ==================

function collectActiveDangerZones(world, side) {
  const zones = [];
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !e.telegraph) continue;
    if (!world.hostile(side, e.side)) continue;
    zones.push({ x: e.telegraph.x, y: e.telegraph.y, r: Math.max(2.0, e.telegraph.r || 3.0) });
  }
  for (const st of world.airStrikes || []) {
    if (!world.hostile(side, st.side)) continue;
    zones.push({ x: st.x, y: st.y, r: Math.max(1.8, st.splash || 2.4) });
  }
  for (const st of world.strikes || []) {
    if (!world.hostile(side, st.side)) continue;
    zones.push({ x: st.x, y: st.y, r: 5.5 });
  }
  return zones;
}

export function scatterUnits(world, side, ids = []) {
  if (!Array.isArray(ids) || !ids.length) return false;
  const units = [];
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead || u.stun > 0) continue;
    units.push(u);
  }
  if (!units.length) return false;
  const cx = units.reduce((s, u) => s + u.x, 0) / units.length;
  const cy = units.reduce((s, u) => s + u.y, 0) / units.length;
  const dangerZones = collectActiveDangerZones(world, side);
  let dodgedTelegraph = false;

  units.forEach((u, idx) => {
    if (u.sieged) u.sieged = false;
    // V48 智能避红圈：若单位身处敌方 Boss 蓄力圈/空袭/核弹预警内，直接沿预警中心径向向外逃离至安全圈外！
    let threat = null;
    for (const z of dangerZones) {
      if (dist(u.x, u.y, z.x, z.y) <= z.r + 0.65) { threat = z; break; }
    }
    let dx, dy, len, step;
    if (threat) {
      dodgedTelegraph = true;
      dx = u.x - threat.x; dy = u.y - threat.y;
      len = Math.hypot(dx, dy);
      if (len < 0.15) {
        const ang = (idx / Math.max(1, units.length)) * Math.PI * 2 + 0.4;
        dx = Math.cos(ang); dy = Math.sin(ang); len = 1;
      }
      step = Math.max(UNITS[u.type]?.inf ? 2.8 : 3.2, (threat.r + 1.65) - len);
    } else {
      dx = u.x - cx; dy = u.y - cy;
      len = Math.hypot(dx, dy);
      if (len < 0.15) {
        const ang = (idx / Math.max(1, units.length)) * Math.PI * 2 + 0.35;
        dx = Math.cos(ang); dy = Math.sin(ang); len = 1;
      }
      step = UNITS[u.type]?.inf ? 2.8 : 3.2;
    }
    let tx = clamp(u.x + (dx / len) * step, 1.2, world.w - 1.2);
    let ty = clamp(u.y + (dy / len) * step, 1.2, world.h - 1.2);
    const def = UNITS[u.type];
    if (!def?.fly && world.isBlocked(Math.floor(tx), Math.floor(ty), !!def?.amphibious)) {
      const open = nearestOpen(world, Math.floor(tx), Math.floor(ty), 3, !!def?.amphibious);
      if (open) { tx = open.x + 0.5; ty = open.y + 0.5; }
    }
    u.oq = [];
    u.targetId = null;
    u.order = { type: 'move', x: tx, y: ty };
    world.setPath(u, tx, ty);
  });
  if (side === world.humanSide) {
    world.fx.push({ type: 'pulse', side, x: cx, y: cy, r: 2.4, ttl: 14, max: 14 });
    if (dodgedTelegraph) {
      world.fx.push({ type: 'dodgeFx', x: cx, y: cy, ttl: 18, max: 18 });
    }
    world.events.push({ type: 'move', heavy: world.idsHeavy(units.map(u => u.id)), unitClass: world.idsVoiceClass(units.map(u => u.id)) });
  }
  return true;
}

// ================== 6. 装甲倒车移动（保厚重前甲防侧背暴击） ==================

export function reverseMoveUnits(world, side, ids = [], x, y, queued = false) {
  if (!Array.isArray(ids) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const units = [];
  for (const id of ids) {
    const u = world.entities.get(id);
    if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
    units.push(u);
  }
  if (!units.length) return false;
  const cols = Math.ceil(Math.sqrt(units.length));
  units.forEach((u, i) => {
    const def = UNITS[u.type];
    const canRev = !def?.inf && !def?.fly;
    const gx = x + ((i % cols) - (cols - 1) / 2) * 1.3;
    const gy = y + (Math.floor(i / cols) - (Math.ceil(units.length / cols) - 1) / 2) * 1.3;
    const order = { type: 'move', x: clamp(gx, 1, world.w - 1), y: clamp(gy, 1, world.h - 1), reverse: canRev };
    if (u.sieged) u.sieged = false;
    if (queued && u.order && u.order.type !== 'idle') {
      world.queueOrder(u, order);
      return;
    }
    u.oq = [];
    u.targetId = null;
    u.order = order;
    world.setPath(u, order.x, order.y);
  });
  if (side === world.humanSide) {
    world.events.push({ type: 'move', heavy: true, unitClass: world.idsVoiceClass(units.map(u => u.id)) });
  }
  return true;
}
