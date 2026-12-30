import { RIFT, RIFT_MODULES, T, TICK_RATE, UNITS } from '../config.js';
import { applyDamage } from './combat.js';
import { nearestOpen } from './pathfind.js';
import { PAINTS } from './roster.js';
import { hasRiftModule, addNovaCharge } from './riftState.js';
export { hasRiftModule, addNovaCharge };

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const orbDistance = RIFT.orb.offset * Math.SQRT2;
const angles = [157.5, 337.5, 22.5, 202.5, 112.5, 292.5, 67.5, 247.5];

function formationPoint(world, side, site, depth, flank) {
  const angle = angles[world.sides[side].position - 1] * Math.PI / 180;
  return {
    x: site.x + Math.cos(angle) * depth - Math.sin(angle) * flank,
    y: site.y + Math.sin(angle) * depth + Math.cos(angle) * flank,
  };
}

export function initRift(w) {
  const flanks = w.bridges
    ? w.bridges.map(bridge => ({ x: bridge.x, y: 48.5 }))
    : [{ x: 32.5, y: 32.5 }, { x: 63.5, y: 63.5 }];
  const sites = [{ x: 48.5, y: 48.5 }, ...flanks];
  w.rift = {
    sites, index: 0, until: RIFT.rotation, control: null, score: Object.fromEntries(w.teams.map(team => [team, 0])),
    pilots: w.perSide(() => ({})),
    charge: w.perSide(() => 0),
    novas: [],
    orb: null,
    nextOrbAt: RIFT.orb.firstAt,
    orbSide: 0,
    streak: { count: 0, until: 0 },
    modules: w.perSide(() => []),
    pendingModule: w.perSide(() => null),
    moduleTier: w.perSide(() => 0),
    burnZones: [],
  };
  // 河图的两侧桥面在圆盘处加宽；中央平台是第三条通路。
  for (const p of sites) {
    const radius = p === sites[0] ? 10 : Math.ceil(orbDistance);
    for (let y = p.y - radius; y <= p.y + radius; y++) {
      for (let x = p.x - radius; x <= p.x + radius; x++) {
        if (Math.hypot(x - p.x, y - p.y) > radius) continue;
        const i = w.idx(Math.floor(x), Math.floor(y));
        if (!w.ore[i]) w.tiles[i] = T.GRASS;
      }
    }
  }
  for (const side of w.sideIds) {
    const dir = side === 'player' ? -1 : 1;
    const p = sites[0];
    // 三辆轻型与两辆重型的总耐久接近；指挥机前方留出折跃通道。
    if (w.sides[side].faction === 'player') w.addUnit(side, 'cheetah', p.x, p.y);
    const squad = w.unitsOf(side).filter(u => u.weapon);
    squad.forEach((u, i) => {
      if (!w.standardDuel) {
        const point = formationPoint(w, side, p, i < 2 ? 7.4 : 8.5, i === 4 ? 0 : (i % 2 ? 1 : -1) * 1.5);
        u.x = point.x; u.y = point.y;
        u.dir = Math.atan2(p.y - u.y, p.x - u.x);
        return;
      }
      const flank = i === 4 ? 0 : (i % 2 ? 1 : -1) * (i < 2 ? 1.5 : 2.35);
      const offset = dir * (i < 2 ? 5 : 6.1);
      u.x = p.x + offset + flank;
      u.y = p.y - offset + flank;
      u.dir = dir < 0 ? -Math.PI / 4 : Math.PI * 0.75;
    });
    deployPilot(w, side);
  }
}

function deployPilot(w, side) {
  const r = w.rift, p = r.sites[r.index];
  const dir = side === 'player' ? -1 : 1;
  const bridge = w.mapType === 'river' && r.index !== 0;
  let x = p.x + dir * (bridge ? 0 : 4.5), y = p.y - dir * (bridge ? 7 : 4.5);
  if (!w.standardDuel) ({ x, y } = formationPoint(w, side, p, 6.35, 0));
  if (w.isBlocked(Math.floor(x), Math.floor(y))) {
    const tile = nearestOpen(w, Math.floor(x), Math.floor(y), 6);
    if (!tile) return;
    x = tile.x + 0.5; y = tile.y + 0.5;
  }
  const u = w.addUnit(side, 'falcon', x, y);
  u.dir = Math.atan2(p.y - y, p.x - x);
  u.blinkReady = u.fieldReady = 0;
  u.blinkCharges = hasRiftModule(w, side, 'doubleBlink') ? 2 : 1;
  u.blinkRecharge = 0;
  r.pilots[side] = { unit: u };
  if (w.tickCount) {
    w.fx.push({ type: 'pulse', side, x, y, r: 1.6, ttl: 12, max: 12 });
    if (side === w.humanSide) w.events.push({ type: 'ready' });
  }
}

export function blinkPoint(w, u, x, y) {
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  const k = Math.min(1, RIFT.blink.range / (d || 1));
  x = u.x + dx * k; y = u.y + dy * k;
  return { x, y, valid: Number.isFinite(d) && d > 0.1 && !w.isBlocked(Math.floor(x), Math.floor(y)) };
}

// 回斩以回溯线段为轴，两端为半圆；普通冲击是线段长度为零的特例。
function pulse(w, u, radius, damage, end = u, stun = 0) {
  if (end === u) w.fx.push({ type: 'pulse', x: u.x, y: u.y, side: u.side, r: radius, ttl: 15, max: 15 });
  const dx = end.x - u.x, dy = end.y - u.y, len2 = dx * dx + dy * dy;
  let hits = 0;
  for (const t of w.entities.values()) {
    if (t.kind !== 'unit' || !w.hostile(u.side, t.side)) continue;
    const x = t.x - u.x, y = t.y - u.y;
    const k = len2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / len2)) : 0;
    if (Math.hypot(x - k * dx, y - k * dy) > radius) continue;
    if (stun > 0) t.stun = Math.max(t.stun || 0, stun);
    applyDamage(w, t, damage, 'energy', u);
    hits++;
  }
  return hits;
}

export function pickRiftModule(w, side, id) {
  const r = w.rift;
  if (!r || w.winner || !RIFT_MODULES.pool[id]) return false;
  const owned = r.modules?.[side];
  if (!owned || owned.includes(id)) return false;
  const pending = r.pendingModule?.[side];
  if (w.multiHuman && w.isHumanSeat(side) && !pending) return false;
  if (pending && !pending.choices.includes(id)) return false;
  owned.push(id);
  if (r.pendingModule) r.pendingModule[side] = null;
  const hero = r.pilots[side]?.unit;
  if (id === 'doubleBlink' && hero && !hero.dead) {
    hero.blinkCharges = 2;
    hero.blinkReady = Math.min(hero.blinkReady || 0, w.tickCount);
  }
  if (side === w.humanSide) {
    const mod = RIFT_MODULES.pool[id];
    w.messages.push({ side, text: `✦ 已装配战术模组「${mod.name}」：${mod.desc}`, ttl: 150 });
    w.events.push({ type: 'promote', x: hero?.x ?? 48, y: hero?.y ?? 48 });
    if (hero) w.fx.push({ type: 'text', text: `模组：${mod.name}`, color: '#7df9ff', x: hero.x, y: hero.y - 0.8, ttl: 75, max: 75 });
  }
  return true;
}

function checkModuleOffers(w) {
  const r = w.rift;
  const allIds = Object.keys(RIFT_MODULES.pool);
  const leadScore = Math.max(0, ...Object.values(r.score || {}));
  const timeGates = RIFT_MODULES.timeThresholds || [65 * TICK_RATE, 140 * TICK_RATE];
  for (const side of w.sideIds) {
    if (w.eliminated.has(side) || r.pendingModule[side]) continue;
    const tier = r.moduleTier[side];
    if (tier >= RIFT_MODULES.thresholds.length) continue;
    const ownScore = r.score[w.teamOf(side)] || 0;
    const scoreReady = Math.max(ownScore, leadScore) >= RIFT_MODULES.thresholds[tier];
    const timeReady = w.tickCount >= (timeGates[tier] ?? Infinity);
    if (!scoreReady && !timeReady) continue;
    const isCatchup = ownScore < RIFT_MODULES.thresholds[tier] && scoreReady;
    r.moduleTier[side] = tier + 1;
    const pool = allIds.filter(id => !r.modules[side].includes(id));
    // 确定性 Fisher-Yates 洗牌取 3 项
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(w.rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const choices = pool.slice(0, 3);
    if (!choices.length) continue;
    if (w.isHumanSeat(side)) {
      r.pendingModule[side] = { tier: r.moduleTier[side], choices, catchup: isCatchup };
      if (side === w.humanSide) {
        const msg = isCatchup
          ? `✦ 反击模组空投解锁（阶段 ${r.moduleTier[side]}）：在下方三选一强化白隼扳回局势！`
          : `✦ 白隼战术模组解锁（阶段 ${r.moduleTier[side]}）：在下方三选一强化`;
        w.messages.push({ side, text: msg, ttl: 180 });
        w.events.push({ type: 'novaReady' });
      }
    } else {
      pickRiftModule(w, side, choices[Math.floor(w.rng() * choices.length)]);
    }
  }
}

function releaseField(w, u, anchor) {
  const absorbed = u.field.charge;
  const damage = RIFT.field.damage + absorbed;
  u.field = null;
  const stun = hasRiftModule(w, u.side, 'fieldStun') ? 36 : 0;
  const hits = pulse(w, u, anchor ? RIFT.field.echoRadius : RIFT.field.radius, damage, anchor, stun);
  if (hasRiftModule(w, u.side, 'fieldHeal') && absorbed > 0) {
    const healAmt = absorbed * 0.45;
    for (const ally of w.entities.values()) {
      if (ally.kind !== 'unit' || ally.dead || !w.allied(ally.side, u.side) || UNITS[ally.type]?.fly) continue;
      if (distance(ally, u) > RIFT.field.radius + 1) continue;
      const h = Math.min(ally.maxHp - ally.hp, healAmt);
      if (h > 0) {
        ally.hp += h;
        w.fx.push({ type: 'repair', side: u.side, x: ally.x, y: ally.y, ttl: 10, max: 10 });
      }
    }
  }
  if (anchor && hits && u.side === w.humanSide) {
    w.fx.push({ type: 'text', text: `回斩 ×${hits}`, color: '#ffcf70', x: u.x, y: u.y, ttl: 60, max: 60 });
  }
  w.events.push({ type: 'release', x: u.x, y: u.y, echo: !!anchor });
}

export function anchorBlocked(w, anchor) {
  return w.isBlocked(Math.floor(anchor.x), Math.floor(anchor.y));
}

export function novaPoint(w, u, x, y) {
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  const k = Math.min(1, RIFT.nova.range / (d || 1));
  x = u.x + dx * k; y = u.y + dy * k;
  return { x, y, valid: Number.isFinite(d) && w.inBounds(Math.floor(x), Math.floor(y)) };
}

export function onRiftKill(w, victim, killer) {
  const r = w.rift;
  if (!r || !killer || !killer.side || killer.side === victim.side || victim.kind !== 'unit') return;
  const side = killer.side;
  const hero = r.pilots[side]?.unit;
  // 白隼参与击杀（亲手或 6 格内助攻）：缩减基础技能冷却 2s + 大招充能
  if (hero && !hero.dead && (killer === hero || distance(hero, victim) <= 6)) {
    hero.blinkReady = Math.max(w.tickCount, hero.blinkReady - RIFT.killCdRefund);
    hero.fieldReady = Math.max(w.tickCount, hero.fieldReady - RIFT.killCdRefund);
    addNovaCharge(w, side, killer === hero ? RIFT.nova.killBonus : RIFT.nova.killBonus * 0.5);
  }
  const killedPilot = victim.type === 'falcon';
  if (killedPilot) {
    w.credits[side] += RIFT.pilotBounty;
    if (side === w.humanSide) {
      w.fx.push({ type: 'text', text: `击坠指挥机 +$${RIFT.pilotBounty}`, color: '#ffd866', x: victim.x, y: victim.y, ttl: 75, max: 75 });
    }
  }
  if (side === w.humanSide && victim.weapon) {
    if (w.tickCount <= r.streak.until) r.streak.count++;
    else r.streak.count = 1;
    r.streak.until = w.tickCount + RIFT.streakWindow;
    if (r.streak.count >= 2 || killedPilot) {
      const names = { 2: '双杀 · DOUBLE KILL', 3: '三杀 · TRIPLE KILL', 4: '四杀 · QUADRA KILL', 5: '五杀 · PENTA KILL' };
      const label = r.streak.count >= 6 ? '主宰战场 · UNSTOPPABLE' : (names[r.streak.count] || '击坠敌方指挥机');
      const sub = killedPilot ? `悬赏 +$${RIFT.pilotBounty} · 技能冷却 -2s` : '白隼冷却 -2s · 星核充能加速';
      w.events.push({ type: 'streak', label, sub, tier: killedPilot ? Math.max(3, r.streak.count) : Math.min(5, r.streak.count) });
    }
  }
}

function spawnOrb(w) {
  const r = w.rift, p = r.sites[r.index];
  const sign = (r.orbSide++ % 2) ? 1 : -1;
  const bridge = w.mapType === 'river' && r.index !== 0;
  let x = p.x + sign * (bridge ? orbDistance : RIFT.orb.offset);
  let y = p.y + (bridge ? 0 : sign * RIFT.orb.offset);
  if (w.isBlocked(Math.floor(x), Math.floor(y))) {
    const tile = nearestOpen(w, Math.floor(x), Math.floor(y), 5);
    if (!tile) { r.nextOrbAt = w.tickCount + RIFT.orb.interval; return; }
    x = tile.x + 0.5; y = tile.y + 0.5;
  }
  r.orb = { x, y, spawnTick: w.tickCount };
  w.events.push({ type: 'orbSpawn', x, y });
  w.messages.push({ side: w.localSide, text: '✦ 战术能量核已投放 · 抢夺获 +$300 与 30% 终极充能', ttl: 130 });
}

function detonateNova(w, n) {
  const caster = w.rift.pilots[n.side]?.unit || { side: n.side, dead: false, id: -1 };
  let hits = 0;
  for (const t of [...w.entities.values()]) {
    if (t.dead || t.side === 'neutral') continue;
    if (distance(t, n) > RIFT.nova.radius) continue;
    if (!w.allied(t.side, n.side)) {
      const dmg = t.kind === 'building' ? RIFT.nova.damage * 0.5 : RIFT.nova.damage;
      if (t.kind === 'unit') {
        t.stun = Math.max(t.stun || 0, RIFT.nova.stun);
        hits++;
      }
      applyDamage(w, t, dmg, 'energy', caster);
    } else if (t.kind === 'unit' && t.weapon && !UNITS[t.type]?.fly) {
      const heal = Math.min(t.maxHp - t.hp, RIFT.nova.heal);
      if (heal > 0) {
        t.hp += heal;
        w.fx.push({ type: 'repair', side: n.side, x: t.x, y: t.y, ttl: 10, max: 10 });
      }
    }
  }
  w.fx.push({ type: 'novaHit', side: n.side, x: n.x, y: n.y, r: RIFT.nova.radius, ttl: 28, max: 28 });
  if (hasRiftModule(w, n.side, 'novaBurn')) {
    w.rift.burnZones.push({ side: n.side, x: n.x, y: n.y, r: RIFT.nova.radius * 0.9, ttl: 5 * TICK_RATE, max: 5 * TICK_RATE });
  }
  if (n.side === w.humanSide && hits >= 2) {
    w.fx.push({ type: 'text', text: `星穹裂变 ×${hits}`, color: '#7df9ff', x: n.x, y: n.y, ttl: 65, max: 65 });
  }
  w.events.push({ type: 'novaHit', side: n.side, x: n.x, y: n.y });
}

export function castRiftSkill(w, side, cmd) {
  const u = w.rift?.pilots[side]?.unit, now = w.tickCount;
  if (w.winner || !u || u.dead || u.stun > 0) return false;
  if (cmd.type === 'nova') {
    if (w.rift.charge[side] < RIFT.nova.maxCharge) return false;
    const dest = novaPoint(w, u, cmd.x, cmd.y);
    if (!dest.valid) return false;
    w.rift.charge[side] = 0;
    w.rift.novas.push({ side, x: dest.x, y: dest.y, t: RIFT.nova.delay, max: RIFT.nova.delay });
    w.events.push({ type: 'novaCast', side, x: dest.x, y: dest.y });
    if (!w.observing && w.hostile(w.localSide, side) && w.fog[w.idx(Math.floor(dest.x), Math.floor(dest.y))] === 2) {
      w.messages.push({ side: w.localSide, text: '⚠ 敌方白隼启动星穹裂变，注意规避预警圈！', ttl: 90 });
    }
    return true;
  }
  const cdMul = hasRiftModule(w, side, 'overcharge') ? 0.8 : 1;
  if (cmd.type === 'field') {
    if (now < u.fieldReady) return false;
    u.field = { until: now + RIFT.field.duration, charge: 0 };
    u.fieldReady = now + Math.round(RIFT.field.cooldown * cdMul);
  } else {
    const a = u.anchor;
    const double = hasRiftModule(w, side, 'doubleBlink');
    if (double) {
      if (!a && (u.blinkCharges ?? 1) <= 0) return false;
    } else if (!a && now < u.blinkReady) return false;
    const dest = a || blinkPoint(w, u, cmd.x, cmd.y);
    if (a ? anchorBlocked(w, a) : !dest.valid) return false;
    const echo = !!(a && u.field);
    if (a) {
      u.hp += Math.max(0, a.hp - u.hp) * RIFT.blink.recovery;
      u.anchor = null;
      if (echo) releaseField(w, u, a);
    } else {
      u.anchor = { x: u.x, y: u.y, hp: u.hp, at: now, until: now + RIFT.blink.recall };
      const blinkCd = Math.round(RIFT.blink.cooldown * cdMul);
      if (double) {
        u.blinkCharges = Math.max(0, (u.blinkCharges ?? 2) - 1);
        if (!u.blinkRecharge || u.blinkRecharge <= now) u.blinkRecharge = now + blinkCd;
        u.blinkReady = u.blinkCharges > 0 ? now : u.blinkRecharge;
      } else {
        u.blinkReady = now + blinkCd;
      }
    }
    const ttl = echo ? 26 : 14;
    w.fx.push({ type: 'beam', side, echo, blink: true, x1: u.x, y1: u.y, x2: dest.x, y2: dest.y, alt1: 0.65, alt2: 0.65,
      color: echo ? '#ffca66' : PAINTS[w.paint(side)].color, ttl, max: ttl });
    // 全息残影特效：沿折跃/回溯路径生成 3 枚渐隐机影
    w.fx.push({ type: 'ghost', side, echo, x1: u.x, y1: u.y, x2: dest.x, y2: dest.y, dir: Math.atan2(dest.y - u.y, dest.x - u.x), ttl: 20, max: 20 });
    w.cmdStop(side, [u.id]);
    u.dir = Math.atan2(dest.y - u.y, dest.x - u.x);
    u.x = dest.x; u.y = dest.y;
    u.scanCd = 0;
    if (!a) pulse(w, u, RIFT.blink.radius, RIFT.blink.damage);
    else w.fx.push({ type: 'repair', side, x: u.x, y: u.y, ttl: 6, max: 6 });
    if (w.allied(w.localSide, side)) w.updateFog();
  }
  w.events.push({ type: cmd.type, x: u.x, y: u.y });
  return true;
}

function separatePilots(w) {
  const pilots = w.rift.pilots;
  for (let index = 0; index < w.sideIds.length; index++) {
    const first = pilots[w.sideIds[index]].unit;
    if (!first) continue;
    for (let next = index + 1; next < w.sideIds.length; next++) {
      const second = pilots[w.sideIds[next]].unit;
      if (second) separatePair(w, first, second);
    }
  }
}

function separatePair(w, a, b) {
  const d = distance(a, b), gap = RIFT.pilotSpacing - d;
  if (gap < 1e-6) return;
  const nx = d ? (b.x - a.x) / d : Math.SQRT1_2;
  const ny = d ? (b.y - a.y) / d : -Math.SQRT1_2;

  // 折跃可使两机同点。分段检查整段位移，贴墙时由另一方让出剩余间距。
  function slide(u, amount) {
    const steps = Math.ceil(Math.abs(amount) * 4);
    let moved = 0;
    for (let i = 1; i <= steps; i++) {
      const t = amount * i / steps;
      if (w.isBlocked(Math.floor(u.x + nx * t), Math.floor(u.y + ny * t))) break;
      moved = t;
    }
    u.x += nx * moved; u.y += ny * moved;
    return Math.abs(moved);
  }
  const left = gap - slide(a, -gap / 2);
  const rest = left - slide(b, left);
  if (rest > 1e-6) slide(a, -rest);
}

export function updateRift(w) {
  const r = w.rift, now = w.tickCount;
  if (now >= r.until) {
    r.index = (r.index + 1) % r.sites.length;
    r.until = now + RIFT.rotation;
    const site = r.sites[r.index];
    for (const e of w.entities.values()) {
      if (e.rally?.followRift) Object.assign(e.rally, site);
      // 标记只随出厂移动指令存活，换区当帧出厂的增援也能跟上。玩家排队后不改航线。
      if (e.order?.followRift && !e.oq?.length) {
        Object.assign(e.order, site);
        w.setPath(e, site.x, site.y);
      }
    }
    w.events.push({ type: 'shift' });
    w.messages.push({ side: w.localSide, text: '星核已转移 · 按 U 集结部队', ttl: 120 });
    if (r.orb && distance(r.orb, site) > 12) {
      r.orb = null;
      r.nextOrbAt = Math.min(r.nextOrbAt, now + 10 * TICK_RATE);
    }
  }
  for (let i = r.novas.length - 1; i >= 0; i--) {
    const n = r.novas[i];
    if (--n.t <= 0) {
      r.novas.splice(i, 1);
      detonateNova(w, n);
    }
  }
  // 余烬裂变残留灼烧区（每 10 tick 结算一次 28 DPS 能量灼伤）
  for (let i = r.burnZones.length - 1; i >= 0; i--) {
    const z = r.burnZones[i];
    if (z.ttl % 10 === 0) {
      const caster = r.pilots[z.side]?.unit || { side: z.side, dead: false, id: -1 };
      for (const t of [...w.entities.values()]) {
        if (t.dead || t.kind !== 'unit' || !w.hostile(z.side, t.side)) continue;
        if (distance(t, z) <= z.r) applyDamage(w, t, 28 / 3, 'energy', caster);
      }
    }
    if (--z.ttl <= 0) r.burnZones.splice(i, 1);
  }
  for (const side of w.sideIds) {
    const { unit: u, respawnAt } = r.pilots[side];
    if (!u) {
      if (now >= respawnAt && w.buildingsOf(side).some(b => b.type === 'yard')) deployPilot(w, side);
      continue;
    }
    if (hasRiftModule(w, side, 'doubleBlink') && (u.blinkCharges ?? 1) < 2 && now >= (u.blinkRecharge || 0)) {
      u.blinkCharges = Math.min(2, (u.blinkCharges ?? 0) + 1);
      const cdMul = hasRiftModule(w, side, 'overcharge') ? 0.8 : 1;
      u.blinkRecharge = u.blinkCharges < 2 ? now + Math.round(RIFT.blink.cooldown * cdMul) : 0;
      u.blinkReady = u.blinkCharges > 0 ? now : u.blinkRecharge;
    }
    if (u.anchor && now >= u.anchor.until) u.anchor = null;
    if (u.field && now >= u.field.until) releaseField(w, u);
  }
  separatePilots(w);
  if (!r.orb && now >= r.nextOrbAt) spawnOrb(w);
  if (r.orb) {
    for (const u of w.entities.values()) {
      if (u.kind !== 'unit' || u.dead || !u.weapon || UNITS[u.type].fly || u.side === 'neutral') continue;
      if (distance(u, r.orb) > RIFT.orb.pickupRadius) continue;
      const side = u.side, ox = r.orb.x, oy = r.orb.y;
      r.orb = null;
      r.nextOrbAt = now + RIFT.orb.interval;
      w.credits[side] += RIFT.orb.credits;
      addNovaCharge(w, side, RIFT.orb.charge);
      for (const ally of w.entities.values()) {
        if (ally.kind !== 'unit' || ally.dead || !w.allied(ally.side, side) || !ally.weapon || UNITS[ally.type].fly) continue;
        if (distance(ally, { x: ox, y: oy }) > RIFT.orb.healRadius) continue;
        const heal = Math.min(ally.maxHp - ally.hp, RIFT.orb.heal);
        if (heal > 0) {
          ally.hp += heal;
          w.fx.push({ type: 'repair', side, x: ally.x, y: ally.y, ttl: 8, max: 8 });
        }
      }
      w.fx.push({ type: 'pulse', side, x: ox, y: oy, r: 2.8, ttl: 16, max: 16 });
      if (side === w.humanSide) {
        w.fx.push({ type: 'text', text: `+$${RIFT.orb.credits} · 充能 +${RIFT.orb.charge}%`, color: '#7df9ff', x: ox, y: oy, ttl: 75, max: 75 });
      }
      w.events.push({ type: 'orbPickup', side, x: ox, y: oy });
      break;
    }
  }
  const p = r.sites[r.index];
  r.control = null;
  const holders = new Set();
  for (const u of w.entities.values()) {
    if (u.kind !== 'unit' || !u.weapon || UNITS[u.type].fly || u.side === 'neutral' || distance(u, p) > RIFT.radius) continue;
    const team = w.teamOf(u.side);
    if (r.control && r.control !== team) { r.control = 'contested'; break; }
    r.control = team;
    holders.add(u.side);
  }
  if (r.control && r.control !== 'contested') {
    for (const side of holders) addNovaCharge(w, side, RIFT.nova.holdRate);
    if (++r.score[r.control] >= RIFT.goal) w.checkWinner();
  }
  checkModuleOffers(w);
}

export function pilotNeedsRally(rift, side) {
  const pilot = rift.pilots[side].unit;
  return !!pilot && !pilot.path && !pilot.anchor && !pilot.stun && distance(pilot, rift.sites[rift.index]) > RIFT.radius;
}

// 两侧以星核为中心镜像展开。路径终点吸附到格心，偏移量必须用整数格。
const slots = [[-2, 0], [0, 2], [-3, -1], [1, 3], [-2, 2], [-3, 1], [-1, 3], [-1, -1], [1, 1], [-2, -2], [2, 2]];
export function rallyRift(w, side, auto = false) {
  const r = w.rift;
  if (!r || w.winner) return false;
  const p = r.sites[r.index], dir = side === 'player' ? 1 : -1;
  const ids = [], offsets = [];
  let i = 0;
  for (const u of w.unitsOf(side)) {
    if (!u.weapon) continue;
    const [x, y] = u.type === 'falcon' ? [-1, 1] : slots[i++ % slots.length];
    if (auto && (u.stun || distance(u, p) <= RIFT.radius - .5 || u.order.type === 'attack'
      || u.order.type === 'attackmove' || (u.path && u.riftIndex === r.index))) continue;
    u.riftIndex = r.index;
    ids.push(u.id);
    if (w.standardDuel) offsets.push({ x: x * dir, y: y * dir });
    else {
      const point = formationPoint(w, side, p, (y - x) * Math.SQRT1_2, (x + y) * Math.SQRT1_2);
      offsets.push({ x: Math.round(point.x - p.x), y: Math.round(point.y - p.y) });
    }
  }
  if (ids.length) w.cmdMove(side, ids, p.x, p.y, 'move', false, offsets);
  return ids.length > 0;
}

// AI 走进圈内而非在射程边缘停下；与玩家使用同一个技能入口。
export function contestRift(w, side, difficulty, graceMul = 1) {
  const r = w.rift, p = r.sites[r.index], now = w.tickCount;
  if (now < (difficulty < 1 ? 8 : difficulty > 1 ? 2 : 4) * TICK_RATE * graceMul) return;
  const hero = r.pilots[side].unit;
  if (hero && difficulty >= 1) {
    const foes = w.opponents(side, 'unit')
      .filter(u => u.weapon && distance(u, hero) < RIFT.nova.range && (!UNITS[u.type].stealth || u.cloak > 0))
      .sort((a, b) => distance(a, hero) - distance(b, hero));
    const foe = foes.find(u => distance(u, hero) < RIFT.blink.range);
    if (r.charge[side] >= RIFT.nova.maxCharge && foes.length) {
      const need = difficulty > 1 ? 2 : 3;
      const cluster = foes.find(u => foes.filter(o => distance(o, u) <= RIFT.nova.radius).length >= need)
        || (difficulty > 1 ? foes.find(u => u.type === 'falcon') : null);
      if (cluster) w.issueCommand(side, { type: 'nova', x: cluster.x, y: cluster.y });
    }
    if (foe && !hero.field && now >= hero.fieldReady && hero.hp < hero.maxHp * 0.9) w.issueCommand(side, { type: 'field' });
    const echoHit = hero.anchor && hero.field && foes.some(f => distance(f, hero.anchor) <= RIFT.field.echoRadius);
    if (hero.anchor && (hero.hp < hero.anchor.hp * 0.62 || (echoHit && now - hero.anchor.at >= 18))) {
      w.issueCommand(side, { type: 'blink' });
    } else if (!hero.anchor && r.orb && now >= hero.blinkReady && distance(hero, r.orb) < RIFT.blink.range && distance(hero, r.orb) > RIFT.orb.pickupRadius) {
      w.issueCommand(side, { type: 'blink', x: r.orb.x, y: r.orb.y });
    } else if (!hero.anchor && foe && now >= hero.blinkReady && distance(foe, p) < RIFT.radius && distance(hero, foe) > RIFT.pilotSpacing + .1) {
      const k = RIFT.pilotSpacing / distance(hero, foe);
      w.issueCommand(side, { type: 'blink', x: foe.x + (hero.x - foe.x) * k, y: foe.y + (hero.y - foe.y) * k });
    }
  }
  rallyRift(w, side, true);
}
