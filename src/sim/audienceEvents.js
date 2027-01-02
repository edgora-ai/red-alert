// Red Alert L4 Deterministic Audience Interactivity & Broadcast Overtime Engine
// Pure simulation layer — zero Math.random / Date.now / DOM.
// Every audience drop, danmaku vote outcome, cheer support, and sudden-death trigger flows through
// `world.issueCommand` so all 3D spectators, replays, and lockstep hashes remain 100% deterministic.

import { CRATES, TICK_RATE, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { isCommandHub } from '../data/entityTraits.js';
import { adaptUnitForFaction } from './viewerMemory.js';

export const AUDIENCE_MUTATORS = [
  {
    id: 'crate_rain',
    icon: '🎁',
    chaos: false,
    zh: '中场传说补给雨 (×3)',
    en: 'Midfield Jackpot Crates (×3)',
    descZh: '战场中央空投 3 枚高价值补给箱，强制触发中路抢箱团战',
    descEn: 'Drop 3 high-value supply crates midfield to force an instant brawl',
  },
  {
    id: 'blizzard_surge',
    icon: '❄',
    chaos: true,
    zh: '极地暴风雪突袭 (25s)',
    en: 'Blizzard Squall (25s)',
    descZh: '全图暴风雪降临 25 秒，视野锐减，隐身突袭机会大增',
    descEn: '25s Arctic blizzard drops visibility and favors stealth ambushes',
  },
  {
    id: 'ion_overcharge',
    icon: '⚡',
    chaos: true,
    zh: '高能离子风暴 (25s)',
    en: 'Ion Storm Overcharge (25s)',
    descZh: '能量武器伤害 +15%、空军减速 20%，电闪雷鸣席卷战区',
    descEn: '+15% energy damage & -20% aircraft speed for 25s',
  },
  {
    id: 'bounty_fever',
    icon: '💰',
    chaos: true,
    zh: '军费狂潮 +$900 & 猎头赏金',
    en: 'War Chest +$900 & Headhunter',
    descZh: '全阵营立刻注入 $900 军费并刷新悬赏热战节奏',
    descEn: 'All sides receive +$900 war funds to trigger an instant surge',
  },
  {
    id: 'underdog_drop',
    icon: '🪂',
    chaos: false,
    zh: '劣势方空降救援连',
    en: 'Underdog Rescue Drop',
    descZh: '向当前军力落后的一方空投 2 台超频主战重坦制造翻盘悬念',
    descEn: 'Orbital-drop 2 overclocked heavy tanks for the trailing side',
  },
  {
    id: 'emp_shockwave',
    icon: '🧲',
    chaos: true,
    zh: '中场电磁震荡洗牌',
    en: 'Midfield EMP Shockwave',
    descZh: '在交火最密处引爆 2.5 秒电磁震荡，瞬间打乱双方阵型',
    descEn: 'Detonate a 2.5s EMP pulse at the densest frontline clash',
  },
];

export const AUDIENCE_MUTATOR_MAP = Object.fromEntries(AUDIENCE_MUTATORS.map(m => [m.id, m]));

const DROP_COOLDOWN_TICKS = 10 * TICK_RATE;
const MAX_VIEWER_UNITS_PER_SIDE = 8;
const SUPPORT_COOLDOWN_TICKS = 22 * TICK_RATE;
const T3_FLAGSHIP_DROPS = new Set(['carrier', 'gunship', 'titan', 'apoc', 'kirov']);
const FLAGSHIP_UNLOCK_TICK = 180 * TICK_RATE; // 03:00

function cleanDropLabel(raw, maxLen = 40, fallback = '') {
  const s = String(raw || '').replace(/[\u0000-\u001f\u007f<>"'&]/g, '').trim().slice(0, maxLen);
  return s || fallback;
}

export function pickPollOptions(world, roomPulse = null, pollIndex = 0) {
  const chaosRatio = Number.isFinite(roomPulse?.chaosRatio) ? roomPulse.chaosRatio : 50;
  const chaosPool = AUDIENCE_MUTATORS.filter(m => m.chaos);
  const orderPool = AUDIENCE_MUTATORS.filter(m => !m.chaos);
  const seed = Math.abs((world?.seed || 2333) + pollIndex * 31);

  const picked = [];
  const take = (pool, offset) => {
    for (let i = 0; i < pool.length; i++) {
      const item = pool[(seed + offset + i) % pool.length];
      if (!picked.some(p => p.id === item.id)) {
        picked.push(item);
        return;
      }
    }
  };
  // Viewer memory shapes poll mix: chaos-loving rooms get 2 chaos + 1 order; order-loving get 2 order + 1 chaos
  if (chaosRatio >= 55) {
    take(chaosPool, 0);
    take(chaosPool, 2);
    take(orderPool, 1);
  } else if (chaosRatio <= 45) {
    take(orderPool, 0);
    take(orderPool, 1);
    take(chaosPool, 2);
  } else {
    take(orderPool, 0);
    take(chaosPool, 1);
    take(AUDIENCE_MUTATORS, 3);
  }
  return picked.slice(0, 3).map((m, idx) => ({
    key: String(idx + 1),
    id: m.id,
    icon: m.icon,
    chaos: m.chaos,
    zh: m.zh,
    en: m.en,
    descZh: m.descZh,
    descEn: m.descEn,
  }));
}

function findSafeDropSpot(world, side, unitType) {
  const def = UNITS[unitType];
  const amp = !!def?.amphibious;
  const yard = world.buildingsOf(side).find(b => isCommandHub(b)) || world.buildingsOf(side)[0];
  const cx = world.w * 0.5, cy = world.h * 0.5;
  const bx = yard ? yard.x : cx, by = yard ? yard.y : cy;
  const dx = cx - bx, dy = cy - by;
  const len = Math.max(1, Math.hypot(dx, dy));
  const rawX = Math.max(4, Math.min(world.w - 4, bx + (dx / len) * 5.2));
  const rawY = Math.max(4, Math.min(world.h - 4, by + (dy / len) * 5.2));
  if (def?.fly) return { x: rawX, y: rawY };
  const open = nearestOpen(world, Math.floor(rawX), Math.floor(rawY), 8, amp);
  return open ? { x: open.x + 0.5, y: open.y + 0.5 } : { x: bx, y: by };
}

export function cmdAudienceDrop(world, side, cmd = {}) {
  if (!world || world.winner || !world.sides?.[side]) return false;
  if (world.eliminated?.has(side)) return false;

  const state = (world._audienceState ||= { lastDropTick: {}, lastSupportTick: {} });
  const lastAt = state.lastDropTick[side] ?? -9999;
  if (!cmd.force && (world.tickCount - lastAt) < DROP_COOLDOWN_TICKS) return false;

  const liveOwned = world.unitsOf(side).filter(u => u.viewerOwner && !u.dead).length;
  if (!cmd.force && liveOwned >= MAX_VIEWER_UNITS_PER_SIDE) return false;

  const faction = world.sides[side].faction || (side === 'enemy' ? 'enemy' : 'player');
  let unitType = adaptUnitForFaction(cmd.unitType, faction);
  // Deterministic T3 flagship anti-grief gate: block turn-1 $5,400 Sky Carrier/Kirov drops from free chat or < 03:00
  if (!cmd.force && T3_FLAGSHIP_DROPS.has(unitType)) {
    const giftVal = cmd.giftValue == null ? 30 : Number(cmd.giftValue) || 0;
    const liveFlagships = world.unitsOf(side).filter(x => x.viewerOwner && !x.dead && T3_FLAGSHIP_DROPS.has(x.type)).length;
    if (world.tickCount < FLAGSHIP_UNLOCK_TICK || giftVal < 25 || liveFlagships >= 1) {
      unitType = faction === 'enemy' ? 'tyrant' : 'prism';
    }
  }
  const spot = findSafeDropSpot(world, side, unitType);
  const u = world.addUnit(side, unitType, spot.x, spot.y);
  if (!u) return false;

  state.lastDropTick[side] = world.tickCount;
  const viewerName = cleanDropLabel(cmd.viewerName, 20, 'Viewer');
  const viewerId = String(cmd.viewerId || `local:${viewerName}`).slice(0, 64);
  const loyaltyLevel = Math.max(1, Math.min(5, Number(cmd.loyaltyLevel) || 1));
  const uZh = UNITS[unitType]?.name || unitType;
  u.viewerOwner = { viewerId, name: viewerName, loyaltyLevel };
  u.customPersona = {
    zh: cleanDropLabel(cmd.callsignZh, 36, `@${viewerName} · ${uZh}`),
    en: cleanDropLabel(cmd.callsignEn, 40, `@${viewerName} · ${unitType.toUpperCase()}`),
    bioZh: cleanDropLabel(cmd.badgeZh, 48, `直播间关注者冠名空投 (Lv${loyaltyLevel})`),
    bioEn: cleanDropLabel(cmd.badgeEn, 56, `Audience-sponsored drop (Lv${loyaltyLevel})`),
    portrait: 'armor',
  };
  u.dropPod = 18;
  if ((cmd.vetBonus || 0) >= 1) {
    world.addXp(u, 260, { silent: true });
  }
  world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.3, ttl: 24, max: 24 });
  const isRedFaction = world.sides?.[side]?.faction === 'enemy';
  world.fx.push({
    type: 'text',
    text: `🪂 @${viewerName} · ${uZh}`,
    color: isRedFaction ? '#ff8a6b' : '#70eeff',
    x: u.x,
    y: u.y - 1.4,
    ttl: 110,
    max: 110,
  });
  world.events.push({ type: 'podLand', x: u.x, y: u.y });
  world.recordCombatEvent({
    kind: 'audienceDrop',
    side,
    unitId: u.id,
    unitType,
    viewerId,
    viewerName,
    loyaltyLevel,
    x: Math.round(u.x * 10) / 10,
    y: Math.round(u.y * 10) / 10,
  });
  return true;
}

export function cmdAudienceMutator(world, _side, cmd = {}) {
  if (!world || world.winner) return false;
  const spec = AUDIENCE_MUTATOR_MAP[cmd.mutatorId];
  if (!spec) return false;
  const cx = world.w * 0.5, cy = world.h * 0.5;
  let fxX = cx, fxY = cy;

  if (spec.id === 'crate_rain') {
    const offsets = [[-4.5, -2.5], [4.5, 2.5], [0, 0]];
    const kinds = ['overclock', 'veteran', 'credits'];
    world.crates ||= [];
    const dropTicks = CRATES?.dropTicks || 45;
    for (let i = 0; i < offsets.length; i++) {
      const open = nearestOpen(world, Math.floor(cx + offsets[i][0]), Math.floor(cy + offsets[i][1]), 6, false);
      const px = open ? open.x + 0.5 : cx + offsets[i][0];
      const py = open ? open.y + 0.5 : cy + offsets[i][1];
      world.crates.push({
        id: (world.nextCrateId = (world.nextCrateId || 1) + 1),
        x: px,
        y: py,
        kind: kinds[i % kinds.length],
        ttl: 90 * TICK_RATE,
        drop: dropTicks,
        maxDrop: dropTicks,
        ...(i === 2 ? { amount: 1200, jackpot: true } : {}),
      });
      world.fx.push({ type: 'pulse', side: 'neutral', x: px, y: py, r: 2.8, ttl: 24, max: 24 });
    }
  } else if (spec.id === 'blizzard_surge') {
    world.blizzardTicks = Math.max(world.blizzardTicks || 0, 25 * TICK_RATE);
    world.weather = 'snow';
    world.events.push({ type: 'weatherShift', weather: 'snow' });
  } else if (spec.id === 'ion_overcharge') {
    world.ionStormTicks = Math.max(world.ionStormTicks || 0, 25 * TICK_RATE);
    world.weather = 'rain';
    world.events.push({ type: 'weatherShift', weather: 'rain', lightning: true });
  } else if (spec.id === 'bounty_fever') {
    for (const s of world.sideIds) {
      if (world.eliminated?.has(s)) continue;
      world.credits[s] = (world.credits[s] || 0) + 900;
    }
  } else if (spec.id === 'underdog_drop') {
    const alive = world.sideIds.filter(s => !world.eliminated?.has(s));
    if (alive.length) {
      const ranked = alive.map(s => {
        const armyVal = world.unitsOf(s).reduce((sum, u) => sum + (UNITS[u.type]?.cost || 300), 0);
        return { s, score: armyVal + (world.credits[s] || 0) * 0.4 };
      }).sort((a, b) => a.score - b.score);
      const trail = ranked[0].s;
      const fac = world.sides[trail].faction;
      const unitKey = fac === 'enemy' ? 'tyrant' : 'prism';
      const baseSpot = findSafeDropSpot(world, trail, unitKey);
      for (let i = 0; i < 2; i++) {
        const rawX = Math.max(2, Math.min(world.w - 3, Math.floor(baseSpot.x + (i ? 2 : -2))));
        const rawY = Math.max(2, Math.min(world.h - 3, Math.floor(baseSpot.y)));
        const safe = nearestOpen(world, rawX, rawY, 6, !!UNITS[unitKey]?.amphibious);
        const ux = safe ? safe.x + 0.5 : baseSpot.x;
        const uy = safe ? safe.y + 0.5 : baseSpot.y;
        const u = world.addUnit(trail, unitKey, ux, uy);
        if (u) {
          u.dropPod = 18;
          u.overclock = 6 * TICK_RATE;
          fxX = u.x; fxY = u.y;
          world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.2, ttl: 22, max: 22 });
        }
      }
      world.events.push({ type: 'podLand', x: fxX, y: fxY });
    }
  } else if (spec.id === 'emp_shockwave') {
    let hotX = cx, hotY = cy, bestN = -1;
    const fighters = [];
    for (const e of world.entities.values()) {
      if (!e.dead && e.kind === 'unit' && e.weapon && !UNITS[e.type]?.inf) fighters.push(e);
    }
    for (const f of fighters) {
      let n = 0;
      for (const o of fighters) if (Math.hypot(o.x - f.x, o.y - f.y) <= 6) n++;
      if (n > bestN) { bestN = n; hotX = f.x; hotY = f.y; }
    }
    fxX = hotX; fxY = hotY;
    for (const f of fighters) {
      if (Math.hypot(f.x - fxX, f.y - fxY) <= 6.5) {
        f.stun = Math.max(f.stun || 0, Math.round(2.5 * TICK_RATE));
        f.shred = Math.min(3, (f.shred || 0) + 1);
        f.shredT = Math.max(f.shredT || 0, 5 * TICK_RATE);
      }
    }
    world.fx.push({ type: 'emp', x: fxX, y: fxY, r: 6.5, ttl: 28, max: 28 });
    world.events.push({ type: 'emp', x: fxX, y: fxY });
  }

  world.events.push({
    type: 'dramaBanner',
    level: 'gold',
    title: `${spec.icon} 弹幕投票生效 · ${spec.zh}`,
    titleEn: `${spec.icon} AUDIENCE VOTE · ${spec.en.toUpperCase()}`,
    sub: spec.descZh,
    subEn: spec.descEn,
  });
  world.recordCombatEvent({
    kind: 'audienceMutator',
    mutatorId: spec.id,
    x: Math.round(fxX * 10) / 10,
    y: Math.round(fxY * 10) / 10,
  });
  return true;
}

export function cmdAudienceSupport(world, side, cmd = {}) {
  if (!world || world.winner || !world.sides?.[side] || world.eliminated?.has(side)) return false;
  const state = (world._audienceState ||= { lastDropTick: {}, lastSupportTick: {} });
  const lastAt = state.lastSupportTick[side] ?? -9999;
  if (!cmd.force && (world.tickCount - lastAt) < SUPPORT_COOLDOWN_TICKS) return false;
  state.lastSupportTick[side] = world.tickCount;

  const kind = cmd.kind === 'shield' ? 'shield' : 'credits';
  if (kind === 'shield') {
    const units = world.unitsOf(side)
      .filter(u => u.weapon && !UNITS[u.type]?.inf)
      .sort((a, b) => (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0))
      .slice(0, 3);
    for (const u of units) {
      u.ironCurtain = Math.max(u.ironCurtain || 0, 5 * TICK_RATE);
      world.fx.push({ type: 'pulse', side, x: u.x, y: u.y, r: 1.8, ttl: 18, max: 18 });
    }
    const anchor = units[0] || world.buildingsOf(side)[0];
    world.recordCombatEvent({
      kind: 'audienceSupport',
      side,
      supportKind: 'shield',
      x: anchor ? Math.round(anchor.x * 10) / 10 : world.w * 0.5,
      y: anchor ? Math.round(anchor.y * 10) / 10 : world.h * 0.5,
    });
  } else {
    world.credits[side] = (world.credits[side] || 0) + 650;
    const yard = world.buildingsOf(side)[0];
    world.recordCombatEvent({
      kind: 'audienceSupport',
      side,
      supportKind: 'credits',
      x: yard ? Math.round(yard.x * 10) / 10 : world.w * 0.5,
      y: yard ? Math.round(yard.y * 10) / 10 : world.h * 0.5,
    });
  }
  return true;
}

export function cmdSuddenDeath(world) {
  if (!world || world.winner || world.suddenDeath) return false;
  world.suddenDeath = true;
  world.noFog = true;
  world.fogVersion++;
  world.superCdMul = Math.min(world.superCdMul || 1, 0.5);
  world.prodSpeedMul = Math.max(world.prodSpeedMul || 1, 1.55);
  for (const s of world.sideIds) {
    if (world.eliminated?.has(s)) continue;
    if (world.upgrades?.[s]) {
      world.upgrades[s].mine = +((world.upgrades[s].mine || 1) * 1.25).toFixed(3);
    }
    world.credits[s] = (world.credits[s] || 0) + 1200;
    if ((world.superCd?.[s] || 0) > 15 * TICK_RATE) {
      world.superCd[s] = Math.round(world.superCd[s] * 0.5);
    }
  }
  world.events.push({
    type: 'dramaBanner',
    level: 'danger',
    title: '⚡ 8 分钟绝杀加时 · 全图解锁 · 超武冷却减半！',
    titleEn: '⚡ 8:00 SUDDEN DEATH · FULL MAP REVEAL · 2× SUPERWEAPON CHARGE!',
    sub: '迷雾全开、经济暴涨 +$1,200，立刻迎来最终决战！',
    subEn: 'Fog lifted, +$1,200 surge & halved superweapon CD — finish it now!',
  });
  world.recordCombatEvent({
    kind: 'suddenDeath',
    x: world.w * 0.5,
    y: world.h * 0.5,
  });
  return true;
}
