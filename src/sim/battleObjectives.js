// Dynamic Contested Battlefield Drop-Zone Objectives (Pure Simulation Layer)
// Zero DOM, zero Math.random/Date.now/performance.now — 100% deterministic lockstep & replay safe.
// Spawns periodic high-stakes midfield Drop Zones that both humans, AI & Agents can contest
// for War Vault funds, Orbital Veteran Reinforcements, or Army-Wide Sector Overdrive.

import { HERO_SKILLS, TICK_RATE, UNITS } from '../config.js';
import { dist } from './util.js';
import { nearestOpen } from './pathfind.js';
import { addSurge } from './rewards.js';
import { recordChronicle } from './chronicle.js';

export const OBJECTIVE_RULES = {
  firstAt: 60 * TICK_RATE,
  interval: 75 * TICK_RATE,
  duration: 55 * TICK_RATE,
  captureTicks: 8 * TICK_RATE,
  radius: 5.0,
};

export const OBJECTIVE_REWARDS = [
  { id: 'vault',     nameZh: '战略金库空投', nameEn: 'War Vault (+$1,200 & -25% CD)' },
  { id: 'orbital',   nameZh: '轨道精锐空投', nameEn: 'Orbital Veteran Drop (×2)' },
  { id: 'overdrive', nameZh: '战区超频信标', nameEn: 'Sector Overdrive (15s Army Boost)' },
  { id: 'prototype', nameZh: '截获敌方试验旗舰', nameEn: 'Classified Cross-Faction Prototype' },
  { id: 'supercharge', nameZh: '轨道超武充能信标', nameEn: 'Orbital Recharge (-35s Super & Ult Reset)' },
];

export function initObjectives(world) {
  const enabled = !world.rift && !world.mode?.campaign && !world.mode?.survival;
  world.activeObjective = null;
  world.nextObjectiveAt = enabled ? OBJECTIVE_RULES.firstAt : Infinity;
  world._nextObjectiveId = 1;
  world._objectiveIdx = 0;
}

function pickDropZoneSpot(world, idx) {
  const cx = Math.floor(world.w * 0.5);
  const cy = Math.floor(world.h * 0.5);
  const offsets = [
    [0, 0],
    [-11, -9],
    [11, 9],
    [10, -10],
    [-10, 10],
  ];
  for (let attempt = 0; attempt < offsets.length; attempt++) {
    const [ox, oy] = offsets[(idx + attempt) % offsets.length];
    const spot = nearestOpen(world, cx + ox, cy + oy, 6);
    if (spot) return { x: spot.x + 0.5, y: spot.y + 0.5 };
  }
  return { x: cx + 0.5, y: cy + 0.5 };
}

export function spawnDropZoneObjective(world, forcedRewardId = null) {
  if (!world || world.winner || world.activeObjective) return null;
  const idx = world._objectiveIdx || 0;
  world._objectiveIdx = idx + 1;
  const spot = pickDropZoneSpot(world, idx);
  const reward = forcedRewardId
    ? (OBJECTIVE_REWARDS.find(r => r.id === forcedRewardId) || OBJECTIVE_REWARDS[0])
    : OBJECTIVE_REWARDS[idx % OBJECTIVE_REWARDS.length];

  const obj = {
    id: world._nextObjectiveId++,
    x: spot.x,
    y: spot.y,
    radius: OBJECTIVE_RULES.radius,
    reward: reward.id,
    rewardZh: reward.nameZh,
    rewardEn: reward.nameEn,
    progress: 0,
    goal: OBJECTIVE_RULES.captureTicks,
    capturingSide: null,
    contested: false,
    ttl: OBJECTIVE_RULES.duration,
    maxTtl: OBJECTIVE_RULES.duration,
    spawnTick: world.tickCount,
  };
  world.activeObjective = obj;
  world.fx.push({ type: 'pulse', side: 'neutral', x: obj.x, y: obj.y, r: obj.radius, ttl: 26, max: 26 });
  world.events.push({ type: 'crateDrop', x: obj.x, y: obj.y });
  if (!world.observing) {
    world.alerts.push({ x: obj.x, y: obj.y, ttl: 150, max: 150, side: world.localSide, kind: 'objective' });
    world.messages.push({
      side: world.localSide,
      text: `✦ 战略空投热点激活「${reward.nameZh}」！派地面部队占领中央光圈 8 秒夺取重奖！`,
      ttl: 180,
    });
  }
  world.recordCombatEvent?.({ kind: 'objective', state: 'spawn', reward: reward.id, x: Math.round(obj.x * 10) / 10, y: Math.round(obj.y * 10) / 10 });
  recordChronicle(world, 'objective', {
    zh: `战略空投热点「${reward.nameZh}」在中场激活，双方部队展开争夺！`,
    en: `Strategic Drop Zone (${reward.nameEn}) activated in midfield — forces racing to capture!`,
    x: obj.x,
    y: obj.y,
  });
  return obj;
}

export function grantObjectiveReward(world, side, obj) {
  if (!world || !side || !obj) return;
  const faction = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
  if (obj.reward === 'vault') {
    world.credits[side] = (world.credits[side] || 0) + 1200;
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.75);
    addSurge(world, 20, obj.x, obj.y, side);
  } else if (obj.reward === 'orbital') {
    const types = faction === 'enemy' ? ['tyrant', 'tyrant'] : ['aurora', 'prism'];
    types.forEach((ut, idx) => {
      const alt = nearestOpen(world, Math.floor(obj.x + (idx === 0 ? -1.5 : 1.5)), Math.floor(obj.y), 5)
        || { x: Math.floor(obj.x), y: Math.floor(obj.y) };
      const u = world.addUnit(side, ut, alt.x + 0.5, alt.y + 0.5);
      if (u) {
        u.dropPod = u.maxDropPod = 26;
        world.addXp(u, 260);
        world.stats[side].built++;
        world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.2, ttl: 22, max: 22 });
      }
    });
    addSurge(world, 20, obj.x, obj.y, side);
  } else if (obj.reward === 'prototype') {
    const protoType = faction === 'enemy' ? 'gunship' : 'apoc';
    const alt = nearestOpen(world, Math.floor(obj.x), Math.floor(obj.y), 5)
      || { x: Math.floor(obj.x), y: Math.floor(obj.y) };
    const u = world.addUnit(side, protoType, alt.x + 0.5, alt.y + 0.5);
    if (u) {
      u.dropPod = u.maxDropPod = 26;
      world.addXp(u, 260);
      world.stats[side].built++;
      world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.8, ttl: 26, max: 26 });
    }
    addSurge(world, 25, obj.x, obj.y, side);
  } else if (obj.reward === 'supercharge') {
    for (const u of world.unitsOf(side)) {
      if (!u.dead && HERO_SKILLS[u.type]) u.skillCd = 0;
    }
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.5);
    if (world.doctrineCd?.[side] > 0) world.doctrineCd[side] = Math.floor(world.doctrineCd[side] * 0.5);
    if (world.upgrades?.[side]?.owned?.has('super') && (world.superCd?.[side] || 0) > 0) {
      world.superCd[side] = Math.max(0, world.superCd[side] - 35 * TICK_RATE);
    } else {
      world.credits[side] = (world.credits[side] || 0) + 600;
    }
    if (Array.isArray(world.scans)) {
      const dur = 12 * TICK_RATE;
      world.scans.push({ side, x: world.w / 2, y: world.h / 2, r: Math.hypot(world.w, world.h), ttl: dur, max: dur });
    }
    addSurge(world, 25, obj.x, obj.y, side);
  } else {
    for (const u of world.unitsOf(side)) {
      if (!u.weapon || u.dead) continue;
      u.overclock = Math.max(u.overclock || 0, 15 * TICK_RATE);
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.30);
      if (u.maxShield > 0) u.shield = u.maxShield;
    }
    addSurge(world, 35, obj.x, obj.y, side);
  }
  world.fx.push({ type: 'pulse', side, x: obj.x, y: obj.y, r: obj.radius * 1.15, ttl: 28, max: 28 });
  world.events.push({ type: 'podLand', x: obj.x, y: obj.y });
  world.recordCombatEvent?.({ kind: 'objective', state: 'claimed', side, reward: obj.reward, x: Math.round(obj.x * 10) / 10, y: Math.round(obj.y * 10) / 10 });
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: `✦ 夺取「${obj.rewardZh}」!`, color: '#ffe46b', x: obj.x, y: obj.y - 0.8, ttl: 85, max: 85 });
    world.messages.push({ side, text: `🏆 成功占领战略热点！已获得「${obj.rewardZh}」奖励！`, ttl: 180 });
  } else if (!world.observing && world.hostile(world.localSide, side)) {
    world.messages.push({ side: world.localSide, text: `⚠ 敌军夺取了中场战略热点「${obj.rewardZh}」！`, ttl: 150 });
  }
}

export function tickEndgameSweep(world) {
  if (!world || world.winner || world.rift || world.mode?.campaign || world.mode?.survival) return;
  if (world.tickCount < 90 * TICK_RATE || world.tickCount % (15 * TICK_RATE) !== 0) return;
  const activeSides = (world.sideIds || []).filter(s => !world.eliminated?.has(s));
  if (activeSides.length < 2) return;
  world._endgameSwept ??= new Set();
  for (const targetSide of activeSides) {
    const blds = world.buildingsOf(targetSide);
    const units = world.unitsOf(targetSide);
    if (blds.length > 2) continue;
    if (blds.some(b => b.type === 'yard') || units.some(u => u.type === 'mcv')) continue;
    const targets = blds.length ? blds : units.slice(0, 3);
    if (!targets.length) continue;
    const dur = 10 * TICK_RATE;
    for (const hunter of activeSides) {
      if (!world.hostile(hunter, targetSide)) continue;
      for (const t of targets) {
        world.scans?.push({ side: hunter, x: t.x, y: t.y, r: 9, ttl: dur, max: dur });
      }
    }
    if (!world._endgameSwept.has(targetSide)) {
      world._endgameSwept.add(targetSide);
      const focus = targets[0];
      world.recordCombatEvent?.({
        kind: 'endgameSweep',
        targetSide,
        x: Math.round(focus.x * 10) / 10,
        y: Math.round(focus.y * 10) / 10,
      });
    }
  }
}

export function tickObjectives(world) {
  if (!world || world.winner || world.rift || world.mode?.campaign || world.mode?.survival) return;
  tickEndgameSweep(world);
  if (!world.activeObjective) {
    if (world.tickCount >= (world.nextObjectiveAt ?? Infinity)) {
      spawnDropZoneObjective(world);
    }
    return;
  }

  const obj = world.activeObjective;
  const teamsPresent = new Map(); // teamSide -> { side, count }
  for (const u of world.entities.values()) {
    if (u.dead || u.kind !== 'unit' || !u.weapon || UNITS[u.type]?.fly) continue;
    if (dist(u.x, u.y, obj.x, obj.y) > obj.radius) continue;
    const team = world.sides[u.side]?.teamSide || u.side;
    const cur = teamsPresent.get(team);
    if (!cur) teamsPresent.set(team, { side: u.side, count: 1 });
    else cur.count++;
  }

  if (teamsPresent.size >= 2) {
    obj.contested = true;
  } else if (teamsPresent.size === 1) {
    obj.contested = false;
    const [[team, { side }]] = [...teamsPresent.entries()];
    const curTeam = obj.capturingTeam || (obj.capturingSide ? (world.sides[obj.capturingSide]?.teamSide || obj.capturingSide) : null);
    if (curTeam === team) {
      obj.capturingTeam = team;
      obj.capturingSide = side;
      obj.progress = Math.min(obj.goal, obj.progress + 1);
      if (obj.progress >= obj.goal) {
        grantObjectiveReward(world, side, obj);
        world.activeObjective = null;
        world.nextObjectiveAt = world.tickCount + Math.max(900, Math.round(OBJECTIVE_RULES.interval * (world.mode?.eventTempoMul ?? 1)));
        return;
      }
    } else if (obj.progress > 0) {
      obj.progress = Math.max(0, obj.progress - 2);
      if (obj.progress === 0) { obj.capturingTeam = team; obj.capturingSide = side; }
    } else {
      obj.capturingTeam = team;
      obj.capturingSide = side;
      obj.progress = 1;
    }
  } else {
    obj.contested = false;
    if (obj.progress > 0) obj.progress = Math.max(0, obj.progress - 0.5);
    if (obj.progress === 0) { obj.capturingTeam = null; obj.capturingSide = null; }
  }

  // Only expire when not actively contested or being captured near completion
  if (!obj.contested && obj.progress < obj.goal * 0.5) {
    obj.ttl--;
  }
  if (obj.ttl <= 0) {
    world.activeObjective = null;
    world.nextObjectiveAt = world.tickCount + Math.max(900, Math.round(OBJECTIVE_RULES.interval * (world.mode?.eventTempoMul ?? 1)));
  }
}
