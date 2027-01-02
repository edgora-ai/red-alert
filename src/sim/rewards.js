// PR #15 玩法正反馈、连杀悬赏、战术狂热爆发（Surge）与战中战术三选一系统
// 纯模拟层：零 DOM、严格确定性（无 Math.random），支持全模式与战役剧本接入

import { BUILDINGS, HERO_SKILLS, T, TICK_RATE, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { repairBridge } from './terrainOps.js';
import { recordDoctrineChoice } from './campaignCarry.js';
import { isCommandHub } from '../data/entityTraits.js';
import { recordChronicle } from './chronicle.js';

const customChoiceHandlers = [];
export function registerChoiceHandler(predicate, handler) {
  customChoiceHandlers.push({ predicate, handler });
}

export const COMBO_WINDOW = 9 * TICK_RATE; // 9 秒连杀窗口
export const SURGE_MAX = 100;
export const SURGE_DURATION = 10 * TICK_RATE;

export const COMBO_TIERS = [
  { min: 7, label: '战神降临', bounty: 900, tier: 5 },
  { min: 5, label: '钢铁洪流', bounty: 600, tier: 4 },
  { min: 4, label: '势不可挡', bounty: 400, tier: 3 },
  { min: 3, label: '三连突破', bounty: 240, tier: 2 },
  { min: 2, label: '双杀连破', bounty: 120, tier: 1 },
];

export const DEFAULT_TACTICAL_CHOICES = [
  {
    id: 'drop_elite',
    tag: '轨道增援',
    name: '空降精锐装甲组',
    desc: '前线附近立即空投 2 台老兵主力战车，直插敌阵',
    tone: 'cyan',
  },
  {
    id: 'surge_ammo',
    tag: '战地超频',
    name: '全军超频 + $1,000',
    desc: '立即获 $1,000 军费，全军 14 秒超频并急救 35% 耐久',
    tone: 'gold',
  },
  {
    id: 'tech_rush',
    tag: '王牌跃迁',
    name: '冷却 -60% + 授勋',
    desc: '全支援/超武冷却锐减 60%，3 台主力立即晋升老兵',
    tone: 'amber',
  },
];

export const CLIMAX_TACTICAL_CHOICES = [
  {
    id: 'fortress_drop',
    tag: '铁壁堡垒',
    name: '防线空投 + 40% 抢修',
    desc: '基地前沿落成 2 座阵营防御塔（附应急供电防断电），并抢修全基地建筑 40% 耐久',
    tone: 'cyan',
  },
  {
    id: 'spec_ops_drop',
    tag: '特种奇袭',
    name: '奇袭精锐 + 全图透视',
    desc: '前线空降 4 名老兵特种奇袭编队（幻影+狙击 / 磁暴+机械蛛），并展开 15 秒全图雷达透视',
    tone: 'gold',
  },
  DEFAULT_TACTICAL_CHOICES[2],
];

function canDropFootprint(world, def, tx, ty) {
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!world.inBounds(x, y)) return false;
      const idx = world.idx(x, y);
      if (world.tiles[idx] !== T.GRASS || world.ore[idx] > 0 || world.bgrid[idx] !== -1) return false;
    }
  }
  return world.unitsInFootprint(tx, ty, def.w, def.h).length === 0;
}

function dropBuildingNear(world, side, type, cx, cy, maxR = 14) {
  const def = BUILDINGS[type];
  if (!def) return null;
  const bx = Math.round(cx - def.w / 2), by = Math.round(cy - def.h / 2);
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = bx + dx, ty = by + dy;
        if (canDropFootprint(world, def, tx, ty)) return world.addBuilding(side, type, tx, ty);
      }
    }
  }
  return null;
}

function frontlineAnchor(world, side) {
  const foes = world.opponents(side);
  const foeRef = foes[0];
  const armed = world.unitsOf(side).filter(u => u.weapon && !UNITS[u.type]?.fly);
  if (armed.length && foeRef) {
    armed.sort((a, b) => Math.hypot(a.x - foeRef.x, a.y - foeRef.y) - Math.hypot(b.x - foeRef.x, b.y - foeRef.y));
    return { x: armed[0].x, y: armed[0].y };
  }
  const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
  return yard ? { x: yard.x + 3, y: yard.y - 3 } : { x: world.w / 2, y: world.h / 2 };
}

function dropVeteranUnit(world, side, type, ax, ay, xp = 260) {
  const spot = nearestOpen(world, Math.floor(ax), Math.floor(ay), 6) || { x: Math.floor(ax), y: Math.floor(ay) };
  const u = world.addUnit(side, type, spot.x + 0.5, spot.y + 0.5);
  if (!u) return null;
  u.dropPod = u.maxDropPod = 26;
  if (xp > 0) world.addXp(u, xp);
  world.stats[side].built++;
  world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.2, ttl: 22, max: 22 });
  return u;
}

function makeRewardSlot() {
  return {
    streak: { count: 0, until: 0, best: 0 },
    surge: 0,
    surgeReadyNotified: false,
    surgeActiveUntil: 0,
    bountyEarned: 0,
    pendingChoice: null,
    milestonesDone: new Set(),
    choicesMade: 0,
  };
}

function rewardOf(world, side) {
  return world.rewardsBySide?.[side] ?? world.rewards;
}

export function initRewards(world) {
  world.rewardsBySide = Object.fromEntries((world.sideIds || ['player']).map(s => [s, makeRewardSlot()]));
  Object.defineProperty(world, 'rewards', {
    get() { return this.rewardsBySide[this.localSide] ?? this.rewardsBySide.player; },
    set(val) { this.rewardsBySide[this.localSide] = val; },
    configurable: true,
    enumerable: true,
  });
}

export function addSurge(world, amount, x = null, y = null, side = world.localSide) {
  const r = rewardOf(world, side);
  if (!r || world.winner || !world.isHumanSeat(side) || amount <= 0) return;
  const mul = world.surgeRateMul?.[side] ?? 1;
  const prev = r.surge;
  r.surge = Math.min(SURGE_MAX, r.surge + amount * mul);
  if (prev < SURGE_MAX && r.surge >= SURGE_MAX && !r.surgeReadyNotified) {
    r.surgeReadyNotified = true;
    if (side === world.humanSide) {
      world.events.push({ type: 'surgeReady', x: x ?? world.w / 2, y: y ?? world.h / 2 });
      world.messages.push({ side, text: '🔥 战术狂热已充能 100%！按 T 键激活全军 10 秒超频爆发与急救！', ttl: 180 });
    }
  }
}

export function offerTacticalChoice(world, title, subtitle, options = null, side = world.localSide) {
  const r = rewardOf(world, side);
  if (!r || world.winner || !world.isHumanSeat(side)) return false;
  r.pendingChoice = {
    title: title || '战区战术增援抉择',
    subtitle: subtitle || '点选一项立即生效的战场扭转指令（不暂停战斗）',
    options: options || DEFAULT_TACTICAL_CHOICES,
  };
  if (side === world.humanSide) {
    world.events.push({ type: 'choiceReady', title: r.pendingChoice.title });
  }
  return true;
}

export function onRewardKill(world, victim, killer) {
  if (world.winner || world.hasFeature?.('rewards') === false) return;
  if (!killer || !world.isHumanSeat(killer.side) || !world.hostile(killer.side, victim.side)) return;
  const side = killer.side;
  const r = rewardOf(world, side);
  if (!r) return;
  const def = world.defOf(victim);
  const cost = def?.cost || 300;

  // 1) 连杀窗口与递进悬赏金（全真人席对称结算，保障多人锁步 100% 一致）
  if (world.tickCount <= r.streak.until) r.streak.count++;
  else r.streak.count = 1;
  r.streak.until = world.tickCount + COMBO_WINDOW;
  if (r.streak.count > r.streak.best) r.streak.best = r.streak.count;

  const comboTier = COMBO_TIERS.find(t => r.streak.count >= t.min);
  if (comboTier) {
    // 竞技联机 / Agent 对战大幅收敛连杀赏金（×0.25），防止单波团战经济雪崩杀死中后期
    const payout = world.multiHuman ? Math.round(comboTier.bounty * 0.25) : comboTier.bounty;
    world.credits[side] += payout;
    r.bountyEarned += payout;
    if (side === world.humanSide) {
      world.fx.push({
        type: 'text',
        text: `${comboTier.label} ×${r.streak.count}  +$${payout}`,
        color: comboTier.tier >= 4 ? '#ffbe4d' : '#ffe478',
        x: victim.x, y: victim.y - 0.7, ttl: 68, max: 68,
      });
      world.events.push({
        type: 'combo',
        count: r.streak.count,
        label: comboTier.label,
        bounty: payout,
        tier: comboTier.tier,
        x: victim.x, y: victim.y,
      });
    }
  }

  // 2) 战术狂热充能（击毁重型/Boss/建筑充能更多）
  const surgeGain = victim.kind === 'building' ? 14 : (cost >= 2000 ? 24 : cost >= 900 ? 12 : 8);
  addSurge(world, surgeGain, victim.x, victim.y, side);

  // 3) 非星核模式战中里程碑三选一（10 杀 / 25 杀；战役由剧本掌控，无尽生存由每波清场掌控）
  if (world.hasFeature?.('rewards') !== false && !world.mode?.campaign && !world.mode?.survival && !r.pendingChoice) {
    const kills = world.stats[side]?.kills || 0;
    for (const ms of [10, 25]) {
      if (kills >= ms && !r.milestonesDone.has(ms)) {
        r.milestonesDone.add(ms);
        offerTacticalChoice(
          world,
          ms === 10 ? '✦ 战功卓著 · 空投战术抉择' : '✦ 统帅嘉奖 · 终局突破抉择',
          `已达成 ${ms} 次击毁！从以下三项即时增援中任选其一扭转战局`,
          ms === 25 ? CLIMAX_TACTICAL_CHOICES : null,
          side,
        );
        break;
      }
    }
  }
}

export function triggerSurge(world, side) {
  const r = rewardOf(world, side);
  if (!r || world.winner || !world.isHumanSeat(side) || r.surge < SURGE_MAX) {
    if (side === world.humanSide) world.events.push({ type: 'error' });
    return false;
  }
  r.surge = 0;
  r.surgeReadyNotified = false;
  r.surgeActiveUntil = world.tickCount + SURGE_DURATION;
  world.credits[side] += 400;
  r.bountyEarned += 400;

  let buffed = 0;
  const anchor = frontlineAnchor(world, side);
  for (const u of world.unitsOf(side)) {
    if (!u.weapon) continue;
    u.overclock = Math.max(u.overclock || 0, SURGE_DURATION);
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.22);
    if (u.maxShield > 0) u.shield = u.maxShield;
    if (buffed < 8) {
      world.fx.push({ type: 'pulse', side, x: u.x, y: u.y, r: 1.9, ttl: 16, max: 16 });
    }
    buffed++;
  }
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: `🔥 战术狂热 ×${buffed}  +$400`, color: '#ffd858', x: anchor.x, y: anchor.y - 0.8, ttl: 85, max: 85 });
    world.events.push({ type: 'surge', x: anchor.x, y: anchor.y, count: buffed });
    world.events.push({ type: 'dramaBanner', level: 'gold', title: '🔥 战术狂热激活！全军超频冲锋', sub: `${buffed} 个作战单位攻速机动飙升 10 秒 · 耐久急救 +22% · 军费 +$400` });
  }
  return true;
}

export function pickTacticalChoice(world, side, choiceId) {
  const r = rewardOf(world, side);
  if (!r || world.winner || !world.isHumanSeat(side) || !r.pendingChoice) return false;
  const opt = r.pendingChoice.options.find(o => o.id === choiceId);
  if (!opt) return false;

  const faction = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
  const anchor = frontlineAnchor(world, side);
  const isLocal = side === world.humanSide;

  const custom = customChoiceHandlers.find(h => h.predicate(choiceId));
  if (custom) {
    custom.handler(world, side, choiceId);
  } else if (choiceId === 'guardian_shield') {
    dropVeteranUnit(world, side, 'prism', anchor.x - 1.6, anchor.y + 1.2, 260);
    dropVeteranUnit(world, side, 'engineer', anchor.x + 1.6, anchor.y + 1.2, 120);
    for (const u of world.unitsOf(side)) {
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.35);
      if (u.maxShield > 0) u.shield = u.maxShield;
      u.shred = 0; u.shredT = 0; u.suppressed = 0;
    }
    const mId = world.campaignState?.missionId;
    if (mId === 'bridge_hold' && Array.isArray(world.bridges)) {
      for (const br of world.bridges) {
        if (br.broken) {
          repairBridge(world, br, side);
        } else {
          br.hp = br.maxHp;
          world.fx.push({ type: 'pulse', side, x: br.x, y: br.y, r: 3.4, ttl: 24, max: 24 });
        }
      }
    } else if (mId === 'urban_purge') {
      world.credits[side] += 300;
      r.bountyEarned += 300;
      for (const b of world.buildingsOf(side)) {
        if (b.garrisonCap > 0) b.hp = b.maxHp;
      }
    } else if (mId === 'obsidian_core') {
      world.credits[side] += 300;
      r.bountyEarned += 300;
    }
    world.credits[side] += 600;
    r.bountyEarned += 600;
    world.fx.push({ type: 'pulse', side, x: anchor.x, y: anchor.y, r: 3.8, ttl: 20, max: 20 });
    if (isLocal) {
      world.events.push({ type: 'podLand', x: anchor.x, y: anchor.y });
      world.fx.push({ type: 'text', text: '🛡 仁帅护盾 · 光棱与焊修组就位!', color: '#6df2ff', x: anchor.x, y: anchor.y - 0.85, ttl: 80, max: 80 });
    }
  } else if (choiceId === 'iron_barrage') {
    dropVeteranUnit(world, side, 'titan', anchor.x, anchor.y + 1.2, 260);
    if (world.superCd?.[side] > 0) world.superCd[side] = Math.max(0, world.superCd[side] - 25 * TICK_RATE);
    for (const u of world.unitsOf(side)) {
      if (u.weapon) u.overclock = Math.max(u.overclock || 0, 14 * TICK_RATE);
    }
    const mId = world.campaignState?.missionId;
    if (mId === 'obsidian_core') {
      for (const b of world.opponents(side, 'building')) {
        if (b.weapon) {
          b.stun = Math.max(b.stun || 0, 5 * TICK_RATE);
          world.fx.push({ type: 'emp', side, x: b.x, y: b.y, r: 2.6, ttl: 20, max: 20 });
        }
      }
    }
    world.fx.push({ type: 'pulse', side, x: anchor.x, y: anchor.y, r: 4.0, ttl: 20, max: 20 });
    if (isLocal) {
      world.events.push({ type: 'podLand', x: anchor.x, y: anchor.y });
      world.events.push({ type: 'surge', x: anchor.x, y: anchor.y });
      world.fx.push({ type: 'text', text: '⚔ 铁腕强攻 · 泰坦狂热空降!', color: '#ff9642', x: anchor.x, y: anchor.y - 0.85, ttl: 80, max: 80 });
    }
  } else if (choiceId === 'drop_elite' || choiceId === 'drop_prism' || choiceId === 'drop_titan') {
    const pair = choiceId === 'drop_titan'
      ? [['titan', 260], ['titan', 260]]
      : choiceId === 'drop_prism'
        ? [['prism', 260], ['prism', 260]]
        : faction === 'enemy'
          ? (world.multiHuman ? [['tyrant', 260], ['tyrant', 260]] : [['tyrant', 260], ['apoc', 180]])
          : [['cheetah', 260], ['prism', 260]];
    dropVeteranUnit(world, side, pair[0][0], anchor.x - 1.8, anchor.y + 1.2, pair[0][1]);
    dropVeteranUnit(world, side, pair[1][0], anchor.x + 1.8, anchor.y + 1.2, pair[1][1]);
    if (isLocal) {
      world.events.push({ type: 'podLand', x: anchor.x, y: anchor.y });
      world.fx.push({ type: 'text', text: `轨道精锐抵达！`, color: '#6df2ff', x: anchor.x, y: anchor.y - 0.8, ttl: 80, max: 80 });
    }
  } else if (choiceId === 'surge_ammo') {
    world.credits[side] += 1000;
    r.bountyEarned += 1000;
    for (const u of world.unitsOf(side)) {
      if (!u.weapon) continue;
      u.overclock = Math.max(u.overclock || 0, 14 * TICK_RATE);
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.35);
      if (u.maxShield > 0) u.shield = u.maxShield;
    }
    world.fx.push({ type: 'pulse', side, x: anchor.x, y: anchor.y, r: 3.4, ttl: 20, max: 20 });
    if (isLocal) {
      world.fx.push({ type: 'text', text: '全军超频急救 +$1,000', color: '#ffd858', x: anchor.x, y: anchor.y - 0.8, ttl: 80, max: 80 });
      world.events.push({ type: 'surge', x: anchor.x, y: anchor.y });
    }
  } else if (choiceId === 'tech_rush') {
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.4);
    if (world.superCd?.[side] > 0) world.superCd[side] = Math.floor(world.superCd[side] * 0.4);
    const armed = world.unitsOf(side).filter(u => u.weapon).sort((a, b) => (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0));
    for (const u of armed.slice(0, 3)) {
      if (HERO_SKILLS[u.type] && u.skillCd > 0) u.skillCd = Math.floor(u.skillCd * 0.3);
      world.addXp(u, 260);
    }
    if (isLocal) {
      world.fx.push({ type: 'text', text: '冷却 -60% · 三军授勋！', color: '#ffbe4d', x: anchor.x, y: anchor.y - 0.8, ttl: 80, max: 80 });
      world.events.push({ type: 'techDone' });
    }
  } else if (choiceId === 'fortress_drop') {
    const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
    const bx = yard ? yard.x : anchor.x;
    const by = yard ? yard.y : anchor.y;
    const t2 = faction === 'enemy' ? 'tesla' : 'railgun';
    const b1 = dropBuildingNear(world, side, 'laser', bx + 3, by - 3, 14);
    const b2 = dropBuildingNear(world, side, t2, bx + 5, by + 1, 14);
    const pwr = world.power?.[side];
    if (pwr && (pwr.supply - pwr.demand) < 90) {
      const bp = dropBuildingNear(world, side, 'power', bx - 4, by + 3, 14);
      if (bp) bp.buildAnim = bp.maxBuildAnim = 24;
    }
    for (const b of [b1, b2]) {
      if (b) {
        b.buildAnim = b.maxBuildAnim = 24;
        world.fx.push({ type: 'buildUnfold', x: b.x, y: b.y, w: b.w, h: b.h, side, ttl: 24, max: 24 });
      }
    }
    for (const b of world.buildingsOf(side)) {
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.40);
    }
    if (isLocal) {
      world.events.push({ type: 'place', x: bx, y: by });
      world.fx.push({ type: 'text', text: '🛡 铁壁防线落成 · 全基地抢修 +40%!', color: '#6df2ff', x: bx, y: by - 0.9, ttl: 85, max: 85 });
    }
  } else if (choiceId === 'spec_ops_drop') {
    const squad = faction === 'enemy'
      ? [['tesla_trooper', 260], ['tesla_trooper', 260], ['terror_drone', 260], ['terror_drone', 260]]
      : [['mirage', 260], ['mirage', 260], ['sniper', 260], ['sniper', 260]];
    const offsets = [[-1.8, -1.2], [1.8, -1.2], [-1.8, 1.4], [1.8, 1.4]];
    for (let i = 0; i < squad.length; i++) {
      dropVeteranUnit(world, side, squad[i][0], anchor.x + offsets[i][0], anchor.y + offsets[i][1], squad[i][1]);
    }
    const revealDur = 15 * TICK_RATE;
    if (Array.isArray(world.scans)) {
      world.scans.push({ side, x: world.w / 2, y: world.h / 2, r: Math.hypot(world.w, world.h), ttl: revealDur, max: revealDur });
    }
    if (isLocal) {
      world.events.push({ type: 'podLand', x: anchor.x, y: anchor.y });
      world.events.push({ type: 'scan', x: anchor.x, y: anchor.y });
      world.fx.push({ type: 'text', text: '⚡ 特种奇袭抵达 · 15s 全图透视!', color: '#ffd858', x: anchor.x, y: anchor.y - 0.9, ttl: 85, max: 85 });
    }
  }

  if (opt.doctrine && world.campaignProfile) {
    // Queue doctrine choice for victory commit (prevents farming guardianPts/ironPts by repeatedly losing a mission)
    world._pendingDoctrineChoices ??= [];
    world._pendingDoctrineChoices.push({ missionId: world.campaignState?.missionId || null, choice: { ...opt } });
    const gPreview = (world.campaignProfile.guardianPts || 0) + world._pendingDoctrineChoices.filter(c => c.choice.doctrine === 'guardian').length;
    const iPreview = (world.campaignProfile.ironPts || 0) + world._pendingDoctrineChoices.filter(c => c.choice.doctrine === 'iron').length;
    const previewDoc = gPreview > iPreview ? 'guardian' : iPreview > gPreview ? 'iron' : 'balanced';
    if (world.campaignState) world.campaignState.doctrine = previewDoc;
    if (isLocal) {
      world.events.push({
        type: 'doctrineShift',
        doctrine: opt.doctrine,
        overall: previewDoc,
        choiceId: opt.id,
        labelZh: opt.name,
        labelEn: opt.nameEn || opt.id,
      });
    }
  }

  r.choicesMade++;
  r.pendingChoice = null;
  if (isLocal) world.messages.push({ side, text: `✦ 战术抉择已执行：${opt.name}！`, ttl: 150 });
  return true;
}

export function maybeTriggerLastStand(world, target, attacker) {
  if (!world || world.winner || world.hasFeature?.('lastStand') === false || world.mode?.campaign || world.mode?.survival) return false;
  if (!target || target.dead || target.kind !== 'building' || !isCommandHub(target)) return false;
  if (target.hp <= 0 || target.hp > target.maxHp * 0.35) return false;
  if (!attacker || !world.hostile(target.side, attacker.side)) return false;
  const side = target.side;
  if (!(world.lastStandUsed instanceof Set)) world.lastStandUsed = new Set();
  if (world.lastStandUsed.has(side)) return false;
  world.lastStandUsed.add(side);

  const cash = world.multiHuman ? 500 : 800;
  world.credits[side] = (world.credits[side] || 0) + cash;
  const dur = 10 * TICK_RATE;
  let buffed = 0;
  for (const u of world.unitsOf(side)) {
    if (u.dead || !u.weapon) continue;
    u.overclock = Math.max(u.overclock || 0, dur);
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25);
    if (u.maxShield > 0) u.shield = u.maxShield;
    buffed++;
  }
  for (const b of world.buildingsOf(side)) {
    if (b.dead || !b.weapon) continue;
    b.overcharged = Math.max(b.overcharged || 0, dur);
  }
  world.fx.push({ type: 'pulse', side, x: target.x, y: target.y, r: 5.5, ttl: 30, max: 30 });
  world.events.push({ type: 'surge', x: target.x, y: target.y, count: buffed });
  world.recordCombatEvent?.({ kind: 'lastStand', side, x: Math.round(target.x * 10) / 10, y: Math.round(target.y * 10) / 10 });
  const isRedFaction = world.sides?.[side]?.faction === 'enemy';
  recordChronicle(world, 'lastStand', {
    zh: `${isRedFaction ? '红军' : '蓝军'}主基地濒危，触发「绝境背水一战」全军超频死守！`,
    en: `${isRedFaction ? 'Soviet' : 'Allied'} Construction Yard critical — LAST STAND OVERDRIVE activated!`,
    x: target.x,
    y: target.y,
  });
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: `🔥 背水一战! +$${cash}`, color: '#ff8a42', x: target.x, y: target.y - 1.1, ttl: 90, max: 90 });
    world.events.push({
      type: 'dramaBanner',
      level: 'gold',
      title: '🔥 绝境背水一战！全军死守反击',
      sub: `基地濒危激发终极斗志：全军与防御塔 10 秒超频过载 · 急救 +25% · 紧急军费 +$${cash}`,
    });
  } else if (!world.observing && world.hostile(world.localSide, side)) {
    world.messages.push({
      side: world.localSide,
      text: '⚠ 敌方主基地濒危触发「绝境背水一战」：敌军部队与防御塔 10 秒全面超频死守！',
      ttl: 180,
    });
  }
  return true;
}

export function tickRewards(world) {
  const map = world.rewardsBySide;
  if (!map) return;
  for (const r of Object.values(map)) {
    if (r.streak.count > 0 && world.tickCount > r.streak.until) {
      r.streak.count = 0;
    }
  }
}
