// PR #25 城市巷战驻防（可驻守步兵堡垒 + 射击孔火力 + 喷火/狙击清楼克制）与两栖气垫登陆艇运载系统
// 纯模拟层模块：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { T, UNITS, BUILDINGS, WEAPONS, TERRAIN_RULES } from '../config.js';
import { clamp, dist } from './util.js';
import { nearestOpen } from './pathfind.js';
import { indexEntity } from './spatial.js';
import { isStealthDetectedBySide } from './visibility.js';

// ================== 1. 城市战术堡垒驻防 ==================

export function isGarrisonBuilding(b) {
  return !!(b && b.kind === 'building' && !b.dead && (BUILDINGS[b.type]?.garrisonCap || 0) > 0);
}

export function canUnitGarrison(u, b) {
  if (!u || u.kind !== 'unit' || u.dead || !isGarrisonBuilding(b)) return false;
  const udef = UNITS[u.type];
  if (!udef?.inf || udef.capture) return false;
  if (b.side !== 'neutral' && b.side !== u.side) return false;
  const cap = BUILDINGS[b.type].garrisonCap || 0;
  return (b.garrison?.length || 0) < cap;
}

const IDENTITY_FIELDS = [
  'customPersona', '_assignedPersona', 'viewerOwner', 'carriedVeteran', 'missionsServed', 'memories', 'bondPartner',
  'miracleMedal', 'scrapLevel', 'holdFire', 'hijacked', 'stolenPrototype', 'ironCurtain', 'overclock',
];

function copyIdentity(from, to) {
  for (const k of IDENTITY_FIELDS) {
    if (from[k] !== undefined) {
      to[k] = Array.isArray(from[k]) ? [...from[k]]
        : (from[k] && typeof from[k] === 'object') ? { ...from[k] }
        : from[k];
    }
  }
}

export function enterGarrison(world, u, b) {
  if (!canUnitGarrison(u, b)) return false;
  b.garrison ??= [];
  const wasNeutral = b.side === 'neutral';
  const snap = {
    id: u.id,
    type: u.type,
    side: u.side,
    hp: u.hp,
    maxHp: u.maxHp,
    level: u.level || 0,
    xp: u.xp || 0,
    weapon: u.weapon,
    dmgMul: u.dmgMul || 1,
    bornTick: u.bornTick ?? world.tickCount,
    kills: u.kills || 0,
    cooldown: 0,
    skillCd: u.skillCd || 0,
    shield: u.shield || 0,
    maxShield: u.maxShield || 0,
  };
  copyIdentity(u, snap);
  b.garrison.push(snap);
  u.dead = true;
  world.entities.delete(u.id);
  if (wasNeutral) {
    b.side = u.side;
    world.fogVersion++;
  }
  world.fx.push({ type: 'pulse', side: b.side, x: b.x, y: b.y, r: 1.5, ttl: 14, max: 14 });
  if (b.side === world.humanSide) {
    world.events.push({ type: 'place', x: b.x, y: b.y });
    if (wasNeutral) {
      world.fx.push({ type: 'text', text: '🏰 堡垒已驻防!', color: '#7ef9ff', x: b.x, y: b.y - 1.9, ttl: 65, max: 65 });
      world.messages.push({ side: b.side, text: `🏰 步兵已进驻「${BUILDINGS[b.type].name}」（${b.garrison.length}/${BUILDINGS[b.type].garrisonCap}）：射程 +${TERRAIN_RULES.garrison.rangeBonus} · 减伤 35%（按 D 撤离）`, ttl: 130 });
    }
  }
  return true;
}

function findExitSpots(world, cx, cy, count, maxRadius = 4) {
  const spots = [];
  const used = new Set();
  const tx0 = Math.floor(cx), ty0 = Math.floor(cy);
  for (let r = 1; r <= maxRadius && spots.length < count; r++) {
    for (let dy = -r; dy <= r && spots.length < count; dy++) {
      for (let dx = -r; dx <= r && spots.length < count; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = tx0 + dx, ny = ty0 + dy;
        const key = `${nx},${ny}`;
        if (used.has(key) || !world.inBounds(nx, ny)) continue;
        if (world.isBlocked(nx, ny, false)) continue;
        used.add(key);
        spots.push({ x: nx + 0.5, y: ny + 0.5 });
      }
    }
  }
  return spots;
}

function restoreUnit(world, snap, x, y, hpMul = 1) {
  const u = world.addUnit(snap.side, snap.type, x, y);
  // P1-B: 完整保留原实体 id（1-9 战术编队进出堡垒/登陆艇绝不失联）与护盾余量（禁止进出地堡白嫖满盾）
  // addUnit 已将 u 引用注册进 _spatial，绝不二次 indexEntity（否则退驻当帧承受双倍溅射）
  if (snap.id != null && snap.id !== u.id && !world.entities.has(snap.id)) {
    world.entities.delete(u.id);
    u.id = snap.id;
    world.entities.set(u.id, u);
  }
  // 尽量保持老兵等级、经验、身份履历、废料改装、停火姿态、冷却与生命值连续性
  u.hp = Math.max(1, Math.min(snap.maxHp, snap.hp * hpMul));
  u.maxHp = snap.maxHp;
  u.level = snap.level || 0;
  if (u.level >= 2 && world._spatial?.tick === world.tickCount && !world._spatial.officers.includes(u)) {
    world._spatial.officers.push(u);
  }
  u.xp = snap.xp || 0;
  u.dmgMul = snap.dmgMul || 1;
  u.bornTick = snap.bornTick ?? world.tickCount;
  u.kills = snap.kills || 0;
  u.skillCd = snap.skillCd || 0;
  if (snap.load) u.load = snap.load;
  if (snap.maxShield) {
    u.maxShield = snap.maxShield;
    u.shield = Math.max(0, Math.min(snap.maxShield, (snap.shield ?? 0) * hpMul));
  }
  copyIdentity(snap, u);
  return u;
}

export const GARRISON_AUTO_EVAC_HP = 0.16;

export function evacuateGarrison(world, side, b, collapse = false, silent = false) {
  if (!b || b.kind !== 'building' || !b.garrison?.length) return false;
  if (!collapse && side && b.side !== side) return false;
  const crew = b.garrison.splice(0, b.garrison.length);
  const spots = findExitSpots(world, b.x, b.y, crew.length, 4);
  const deployed = [];
  crew.forEach((snap, idx) => {
    const pt = spots[idx] || spots[0] || nearestOpen(world, Math.floor(b.x), Math.floor(b.y), 5, false);
    if (!pt) return;
    const x = pt.x > Math.floor(pt.x) ? pt.x : pt.x + 0.5;
    const y = pt.y > Math.floor(pt.y) ? pt.y : pt.y + 0.5;
    deployed.push(restoreUnit(world, snap, x, y, collapse ? 0.45 : 1));
  });
  if (!b.dead) {
    b.side = 'neutral';
    world.fogVersion++;
  }
  world.fx.push({ type: 'pulse', side: side || crew[0]?.side || 'neutral', x: b.x, y: b.y, r: 1.6, ttl: 14, max: 14 });
  if (!collapse && !silent && side === world.humanSide && deployed.length) {
    world.messages.push({ side, text: `🏰 ${deployed.length} 名驻守步兵已撤出堡垒`, ttl: 90 });
    world.events.push({ type: 'move', heavy: false, unitClass: 'inf' });
  }
  return deployed;
}

// V278 堡垒危损自动紧急撤离（耐久 <= 16% 时抢在坍塌前全员满血保命撤出，100% 确定性）
export function checkGarrisonAutoEvacuate(world, b) {
  if (!b || b.dead || b.kind !== 'building' || !b.garrison?.length || b.side === 'neutral' || b.noAutoEvac) return null;
  if (!b.maxHp || b.hp <= 0 || (b.hp / b.maxHp) > GARRISON_AUTO_EVAC_HP) return null;
  const owner = b.side;
  const deployed = evacuateGarrison(world, owner, b, false, true);
  if (!deployed || !deployed.length) return null;
  if (owner === world.humanSide) {
    world.fx.push({ type: 'text', text: '🚨 堡垒危急·紧急撤离!', color: '#ffae42', x: b.x, y: b.y - 2.1, ttl: 70, max: 70 });
    world.messages.push({ side: owner, text: `🚨 堡垒危损，${deployed.length} 名驻守步兵已自动紧急撤离保命！`, ttl: 120 });
    world.events.push({ type: 'move', heavy: false, unitClass: 'inf' });
  }
  return deployed;
}

// V175 选择性单兵撤出堡垒（保留其余驻军火力，支持残血抽调回医或精准换防，100% 确定性）
export function evacuateGarrisonOne(world, side, b, idx) {
  if (!b || b.kind !== 'building' || b.dead || !b.garrison?.length) return null;
  if (side && b.side !== side) return null;
  if (!Number.isInteger(idx) || idx < 0 || idx >= b.garrison.length) return null;
  const pt = findExitSpots(world, b.x, b.y, 1, 4)[0] || nearestOpen(world, Math.floor(b.x), Math.floor(b.y), 5, false);
  if (!pt) return null;
  const [snap] = b.garrison.splice(idx, 1);
  const x = pt.x > Math.floor(pt.x) ? pt.x : pt.x + 0.5;
  const y = pt.y > Math.floor(pt.y) ? pt.y : pt.y + 0.5;
  const u = restoreUnit(world, snap, x, y, 1);
  if (b.garrison.length === 0) {
    b.side = 'neutral';
    world.fogVersion++;
  }
  world.fx.push({ type: 'pulse', side: side || snap.side || 'neutral', x: b.x, y: b.y, r: 1.3, ttl: 12, max: 12 });
  if (side === world.humanSide) {
    world.events.push({ type: 'move', heavy: false, unitClass: 'inf' });
  }
  return u;
}

// 烈焰喷火兵 / 幽灵狙击手清楼克制：无视掩体直接击杀堡垒内驻军
export function clearGarrisonOccupants(world, b, count, src, kind = 'flame') {
  if (!b || !b.garrison?.length || count <= 0) return 0;
  const killed = Math.min(count, b.garrison.length);
  const owner = b.side;
  for (let i = 0; i < killed; i++) {
    const victim = b.garrison.pop();
    if (src?.side && world.stats?.[src.side]) {
      world.stats[src.side].kills++;
      world.stats[src.side].killsValue = (world.stats[src.side].killsValue || 0) + (UNITS[victim.type]?.cost || 150);
    }
    if (owner && world.stats?.[owner]) world.stats[owner].lost++;
  }
  if (b.garrison.length === 0 && !b.dead) {
    b.side = 'neutral';
    world.fogVersion++;
  }
  const label = kind === 'sniper' ? `🎯 狙杀驻军 ×${killed}` : `🔥 烈焰清楼 ×${killed}!`;
  const color = kind === 'sniper' ? '#ffe878' : '#ff7a2e';
  if (src?.side === world.humanSide || owner === world.humanSide) {
    world.fx.push({ type: 'text', text: label, color, x: b.x, y: b.y - 2.0, ttl: 58, max: 58 });
  }
  world.fx.push({ type: 'carpetFlame', x: b.x, y: b.y, r: 1.5, ttl: 26, max: 26 });
  return killed;
}

// ================== 2. 两栖气垫登陆艇运载系统 ==================

const HEAVY_EXCLUDED = new Set(['titan', 'apoc', 'mcv', 'hovercraft']);

export function transportWeight(type) {
  const def = UNITS[type];
  if (!def || def.fly || def.transportCap || def.deploys || HEAVY_EXCLUDED.has(type)) return 0;
  return def.inf ? 1 : 2;
}

export function cargoUsed(t) {
  return (t?.cargo || []).reduce((sum, item) => sum + (item.weight || 1), 0);
}

export function canUnitEmbark(u, t) {
  if (!u || !t || u.dead || t.dead || u.id === t.id) return false;
  if (u.kind !== 'unit' || t.kind !== 'unit' || u.side !== t.side) return false;
  const cap = UNITS[t.type]?.transportCap || 0;
  if (!cap) return false;
  const w = transportWeight(u.type);
  if (!w) return false;
  return cargoUsed(t) + w <= cap;
}

export function embarkUnit(world, u, t) {
  if (!canUnitEmbark(u, t)) return false;
  t.cargo ??= [];
  const weight = transportWeight(u.type);
  const snap = {
    id: u.id,
    type: u.type,
    side: u.side,
    hp: u.hp,
    maxHp: u.maxHp,
    level: u.level || 0,
    xp: u.xp || 0,
    weapon: u.weapon,
    dmgMul: u.dmgMul || 1,
    bornTick: u.bornTick ?? world.tickCount,
    kills: u.kills || 0,
    load: u.load || 0,
    shield: u.shield || 0,
    maxShield: u.maxShield || 0,
    skillCd: u.skillCd || 0,
    weight,
  };
  copyIdentity(u, snap);
  t.cargo.push(snap);
  u.dead = true;
  world.entities.delete(u.id);
  world.fx.push({ type: 'pulse', side: t.side, x: t.x, y: t.y, r: 1.15, ttl: 10, max: 10 });
  if (t.side === world.humanSide) {
    world.events.push({ type: 'select', heavy: false });
    world.messages.push({ side: t.side, text: `🚤 ${UNITS[u.type].name}已登艇（载员 ${cargoUsed(t)}/${UNITS[t.type].transportCap}，靠岸按 D 卸载）`, ttl: 95 });
  }
  return true;
}

export function isNearLandShore(world, x, y, radius = 2) {
  const tx0 = Math.floor(x), ty0 = Math.floor(y);
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = tx0 + dx, ny = ty0 + dy;
        if (!world.inBounds(nx, ny)) continue;
        if (!world.isBlocked(nx, ny, false)) return true;
      }
    }
  }
  return false;
}

// V163 螺旋查找离指定坐标最近的可登陆岸边格（确定性、零随机，供深水按 D 自动抢滩卸载使用）
export function findNearestShoreTile(world, x, y, maxRadius = 24) {
  const tx0 = Math.floor(x), ty0 = Math.floor(y);
  let best = null, bestD2 = Infinity;
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = tx0 + dx, ny = ty0 + dy;
        if (!world.inBounds(nx, ny)) continue;
        if (!world.isBlocked(nx, ny, false)) {
          const d2 = (nx + 0.5 - x) ** 2 + (ny + 0.5 - y) ** 2;
          if (d2 < bestD2) { bestD2 = d2; best = { x: nx + 0.5, y: ny + 0.5 }; }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

export function unloadTransport(world, side, t, killed = false) {
  if (!t || t.kind !== 'unit' || !t.cargo?.length) return false;
  if (!killed && side && t.side !== side) return false;

  const onWater = world.tileAt(Math.floor(t.x), Math.floor(t.y)) === T.WATER;
  const nearShore = isNearLandShore(world, t.x, t.y, killed ? 1 : 2);
  if (!nearShore) {
    if (killed && onWater) {
      // 深水区被击沉：船上部队随艇沉没！
      const lostCount = t.cargo.length;
      if (world.stats?.[t.side]) world.stats[t.side].lost += lostCount;
      t.cargo.length = 0;
      world.fx.push({ type: 'waterSplash', x: t.x, y: t.y, r: 2.1, ttl: 26, max: 26 });
      if (t.side === world.humanSide) {
        world.fx.push({ type: 'text', text: `🌊 ${lostCount} 支登艇部队沉没!`, color: '#7eeeff', x: t.x, y: t.y - 0.8, ttl: 65, max: 65 });
      }
      return [];
    }
    if (!killed && side === world.humanSide) {
      world.messages.push({ side, text: '请驶近陆地海岸再卸载部队', ttl: 90 });
      world.events.push({ type: 'error' });
    }
    return false;
  }

  const crew = t.cargo.splice(0, t.cargo.length);
  const spots = findExitSpots(world, t.x, t.y, crew.length, 4);
  const deployed = [];
  crew.forEach((snap, idx) => {
    const pt = spots[idx] || spots[0] || nearestOpen(world, Math.floor(t.x), Math.floor(t.y), 4, false);
    if (!pt) return;
    const x = pt.x > Math.floor(pt.x) ? pt.x : pt.x + 0.5;
    const y = pt.y > Math.floor(pt.y) ? pt.y : pt.y + 0.5;
    const u = restoreUnit(world, snap, x, y, killed ? 0.45 : 1);
    u.dir = t.dir;
    deployed.push(u);
  });
  world.fx.push({ type: 'pulse', side: t.side, x: t.x, y: t.y, r: 1.4, ttl: 14, max: 14 });
  if (!killed && side === world.humanSide && deployed.length) {
    world.fx.push({ type: 'text', text: `🚤 两栖抢滩 ×${deployed.length}!`, color: '#7ef9ff', x: t.x, y: t.y - 1.9, ttl: 60, max: 60 });
    world.messages.push({ side, text: `🚤 两栖登陆完成：${deployed.length} 支突击部队已抢滩展开！`, ttl: 105 });
    world.events.push({ type: 'move', heavy: true });
  }
  return deployed;
}

// V175 选择性单兵卸载两栖登陆艇（如仅放工程兵占油井，坦克继续留艇机动，100% 确定性）
export function unloadTransportOne(world, side, t, idx) {
  if (!t || t.kind !== 'unit' || t.dead || !t.cargo?.length) return null;
  if (side && t.side !== side) return null;
  if (!Number.isInteger(idx) || idx < 0 || idx >= t.cargo.length) return null;
  if (!isNearLandShore(world, t.x, t.y, 2)) {
    if (side === world.humanSide) {
      world.messages.push({ side, text: '请驶近陆地海岸再卸载部队', ttl: 90 });
      world.events.push({ type: 'error' });
    }
    return null;
  }
  const pt = findExitSpots(world, t.x, t.y, 1, 4)[0] || nearestOpen(world, Math.floor(t.x), Math.floor(t.y), 4, false);
  if (!pt) return null;
  const [snap] = t.cargo.splice(idx, 1);
  const x = pt.x > Math.floor(pt.x) ? pt.x : pt.x + 0.5;
  const y = pt.y > Math.floor(pt.y) ? pt.y : pt.y + 0.5;
  const u = restoreUnit(world, snap, x, y, 1);
  u.dir = t.dir;
  world.fx.push({ type: 'pulse', side: t.side, x: t.x, y: t.y, r: 1.25, ttl: 12, max: 12 });
  if (side === world.humanSide) {
    world.events.push({ type: 'move', heavy: !UNITS[u.type]?.inf });
  }
  return u;
}

// ================== 3. 逐帧进驻/登艇移动推进 ==================

export function updateGarrisonAndTransportOrder(world, u) {
  const o = u.order;
  if (!o) return false;
  if (o.type === 'garrison') {
    const b = world.entities.get(o.targetId);
    if (!b || b.dead || !canUnitGarrison(u, b)) {
      u.path = null;
      world.arriveAdvance(u);
      return true;
    }
    if (world.distToBuilding(u, b) <= 1.65) {
      u.path = null;
      enterGarrison(world, u, b);
      return true;
    }
    if ((!u.path || u.pathi >= u.path.length) && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 10;
      world.setPath(u, b.x, b.y);
    }
    return true;
  }
  if (o.type === 'embark') {
    const t = world.entities.get(o.targetId);
    if (!t || t.dead || !canUnitEmbark(u, t)) {
      u.path = null;
      world.arriveAdvance(u);
      return true;
    }
    if (dist(u.x, u.y, t.x, t.y) <= 1.65) {
      u.path = null;
      embarkUnit(world, u, t);
      return true;
    }
    if ((!u.path || (u.repathCd = (u.repathCd || 0) - 1) <= 0)) {
      u.repathCd = 15;
      world.setPath(u, t.x, t.y);
    }
    return true;
  }
  if (o.type === 'unloadAt') {
    if (!u.cargo?.length) {
      u.path = null;
      world.arriveAdvance(u);
      return true;
    }
    const nearGoal = dist(u.x, u.y, o.x, o.y) <= 2.4;
    const pathDone = !u.path || u.pathi >= u.path.length;
    if (isNearLandShore(world, u.x, u.y, 2) && (nearGoal || (pathDone && dist(u.x, u.y, o.x, o.y) <= 4.5))) {
      u.path = null;
      unloadTransport(world, u.side, u, false);
      world.arriveAdvance(u);
      return true;
    }
    if (pathDone && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 12;
      world.setPath(u, o.x, o.y);
    }
    return true;
  }
  return false;
}

// 堡垒内驻军射击孔自动索敌开火（独立享受 +2.2 射程、-15% 装填与各兵种原生武器特效）
export function updateGarrisonFire(world, b, fireFn) {
  if (!b || b.dead || !b.garrison?.length || b.side === 'neutral') return;
  if (checkGarrisonAutoEvacuate(world, b)) return;
  const rangeBonus = BUILDINGS[b.type]?.garrisonRangeBonus ?? TERRAIN_RULES.garrison.rangeBonus;
  const cdMul = TERRAIN_RULES.garrison.cdMul;
  const n = b.garrison.length;
  for (let i = 0; i < n; i++) {
    const g = b.garrison[i];
    if (g.cooldown > 0) { g.cooldown--; continue; }
    const w = WEAPONS[g.weapon];
    if (!w) continue;
    const range = w.range + rangeBonus;
    let best = null, bestScore = Infinity;
    for (const t of world.entities.values()) {
      if (t.dead || !world.hostile(b.side, t.side)) continue;
      if (t.kind === 'unit' && UNITS[t.type]?.fly && !w.canAir) continue;
      if (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(world, t, b.side)) continue;
      const d = dist(b.x, b.y, t.x, t.y);
      if (d > range) continue;
      const score = d + (t.kind === 'building' ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    if (!best) continue;
    // 从堡垒四周射击孔发射（按槽位角度错开，呈现火力堡垒齐射视觉！）
    const dir = Math.atan2(best.y - b.y, best.x - b.x);
    const portAng = dir + ((i - (n - 1) / 2) * 0.28);
    const proxy = {
      id: g.id,
      kind: 'unit',
      type: g.type,
      side: b.side,
      hp: g.hp,
      maxHp: g.maxHp,
      x: clamp(b.x + Math.cos(portAng) * 0.92, 0.5, world.w - 0.5),
      y: clamp(b.y + Math.sin(portAng) * 0.92, 0.5, world.h - 0.5),
      dir,
      weapon: g.weapon,
      dmgMul: g.dmgMul || 1,
      level: g.level || 0,
      xp: g.xp || 0,
      kills: g.kills || 0,
      dead: false,
      _garrisonedIn: b.id,
    };
    const prevProjLen = world.projectiles.length;
    fireFn(world, proxy, w, best);
    // V196: 同步回写堡垒驻军直击经验/等级/击杀，并将弹道来源绑定到堡垒实体以防击杀归属丢失
    g.xp = proxy.xp || 0;
    g.level = proxy.level || 0;
    g.dmgMul = proxy.dmgMul || 1;
    g.maxHp = proxy.maxHp || g.maxHp;
    g.hp = Math.min(g.maxHp, proxy.hp ?? g.hp);
    g.kills = proxy.kills || 0;
    for (let pi = prevProjLen; pi < world.projectiles.length; pi++) {
      const p = world.projectiles[pi];
      if (p.srcId === g.id) {
        p.srcId = b.id;
        p.garrisonUnitId = g.id;
      }
    }
    g.cooldown = Math.max(6, Math.round(w.cooldown * cdMul));
  }
}
