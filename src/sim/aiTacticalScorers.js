// Red Alert L4 AI Tactical Scorers & Commander Personality Registry
// Pure deterministic simulation helpers: zero DOM, zero Math.random, 100% replay/lockstep safe.

import { UNITS, WEAPONS } from '../config.js';
import { canCombatUnitScrap } from './tricks.js';
import { isEntitySeenBySide } from './visibility.js';
import {
  isCommandHub,
  isGarrisonBunker,
  isBridgeHut,
  isRelayTurret,
} from '../data/entityTraits.js';

export const DECISION_INTERVAL = 15;

export const recentlyHit = (w, u, windowTicks = 45) => (u.flash || 0) > 0
  || (Number.isFinite(u.lastHitTick) && (w.tickCount - u.lastHitTick) <= windowTicks);

// V260 纯函数：普通/困难 AI 熔甲引爆集火筛选器（为射程内精准破甲单位锁定 shred>=2/3 的高价值敌军目标，100% 确定性）
export const SHATTER_FINISHERS = new Set(['prism', 'sniper', 'aurora', 'titan', 'apoc', 'vanguard', 'volkov', 'mirage', 'tyrant']);
export const HEAVY_SMOKE_UNITS = new Set(['cheetah', 'tyrant', 'prism', 'apoc', 'titan', 'mirage', 'aurora']);

export function pickShatterFocusTarget(world, side, maxRange = 13, { fairFog = false } = {}) {
  if (!world) return null;
  const shreddedFoes = world.opponents(side, 'unit')
    .filter(e => !e.dead && (e.shred || 0) >= 2 && !UNITS[e.type]?.fly && (!fairFog || isEntitySeenBySide(world, side, e)))
    .sort((a, b) => (b.shred - a.shred) || ((UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0)) || (a.hp - b.hp) || (a.id - b.id));
  if (!shreddedFoes.length) return null;
  const finishers = world.unitsOf(side).filter(u =>
    !u.dead && u.weapon && SHATTER_FINISHERS.has(u.type)
    && !u.order?.reverse && u.order?.type !== 'embark' && u.order?.type !== 'garrison');
  if (!finishers.length) return null;
  for (const foe of shreddedFoes) {
    const inRange = finishers
      .filter(u => Math.hypot(u.x - foe.x, u.y - foe.y) <= Math.min(maxRange, (WEAPONS[u.weapon]?.range || 7) + 3.2)
        && u.targetId !== foe.id)
      .sort((a, b) => Math.hypot(a.x - foe.x, a.y - foe.y) - Math.hypot(b.x - foe.x, b.y - foe.y) || (a.id - b.id))
      .slice(0, 4);
    if (inRange.length) return { target: foe, attackers: inRange };
  }
  return null;
}

// V253 纯函数：为 AI 战地战斗载具筛选近距可吞噬战地残骸（优先尚未满级 Scrap Lv<2 的空闲地面装甲载具，100% 确定性）
export function pickCombatScrapWreck(world, side, maxDist = 8.0) {
  if (!world?.wrecks?.length) return null;
  const candidates = world.unitsOf(side).filter(u =>
    canCombatUnitScrap(u)
    && !u.order?.reverse && u.order?.type !== 'embark' && u.order?.type !== 'garrison'
    && !recentlyHit(world, u, 30)
    && (!u.order || u.order.type === 'idle' || (!u.path && u.order.type !== 'attack' && u.order.type !== 'attackmove')));
  if (!candidates.length) return null;
  let best = null;
  let bestScore = Infinity;
  for (const u of candidates) {
    const maxed = (u.scrapLevel || 0) >= 2 ? 1 : 0;
    for (const wk of world.wrecks) {
      if ((wk.ttl || 0) <= 0) continue;
      const d = Math.hypot(wk.x - u.x, wk.y - u.y);
      if (d > maxDist) continue;
      // 优先未满级载具完成废料改装（+10%火控+回血），次优先近距高值残骸，同分以 id 确定性决胜
      const score = maxed * 100 + d - (wk.value || 180) * 0.006;
      if (score < bestScore - 1e-6
        || (Math.abs(score - bestScore) <= 1e-6 && best && (u.id < best.unit.id || (u.id === best.unit.id && wk.id < best.wreck.id)))) {
        bestScore = score;
        best = { unit: u, wreck: wk, dist: d };
      }
    }
  }
  return best;
}

// 四大鲜明 AI 指挥官性格（支持手动指派或按种子+席位确定性分配，决定兵种偏重、科研顺序、战术偏好与电台风格）
export const AI_PERSONALITIES = {
  iron: {
    id: 'iron',
    zh: '铁血装甲师', en: 'Iron Vanguard',
    callsignZh: '铁血装甲师 · 重装督战官', callsignEn: 'IRON VANGUARD · ARMOR COMMAND',
    introZh: '我的重装钢铁洪流已经列阵，准备好迎接正面碾压吧！',
    introEn: 'My heavy armor divisions are rolling out — brace for a frontal crush!',
    researchOrder: ['ap', 'composite', 'mining', 'super', 'engine', 'bunker'],
    heroMinCredits: 1650,
    garrisonRadius: 20,
    preferAmphibious: false,
  },
  guerrilla: {
    id: 'guerrilla',
    zh: '诡诈游击派', en: 'Shadow Raider',
    callsignZh: '诡诈游击派 · 暗影奇袭官', callsignEn: 'SHADOW RAIDER · FLANK COMMAND',
    introZh: '盯紧你的矿车与侧翼——我的奇袭分队从不走正面！',
    introEn: 'Watch your harvesters and flanks — my raiders never knock at the front door!',
    researchOrder: ['engine', 'mining', 'ap', 'bunker', 'composite', 'super'],
    heroMinCredits: 2100,
    garrisonRadius: 34,
    preferAmphibious: true,
  },
  tech: {
    id: 'tech',
    zh: '科技控场流', en: 'Prism Tactician',
    callsignZh: '科技控场流 · 极光战术官', callsignEn: 'PRISM TACTICIAN · TECH COMMAND',
    introZh: '高能射线与轨道科技将接管这片战区，感受代差压制！',
    introEn: 'Precision beams and orbital supremacy will own this theater — yield to superior tech!',
    researchOrder: ['mining', 'ap', 'super', 'composite', 'bunker', 'engine'],
    heroMinCredits: 1850,
    garrisonRadius: 24,
    preferAmphibious: false,
  },
  air: {
    id: 'air',
    zh: '空天霸权派', en: 'Sky Marshal',
    callsignZh: '空天霸权派 · 制空统帅', callsignEn: 'SKY MARSHAL · AIR COMMAND',
    introZh: '制空权即胜利！空天机群与巨型飞艇正在升空，防空网守不住了！',
    introEn: 'Air superiority decides everything! Scramble the strike wings — your skies belong to us!',
    researchOrder: ['mining', 'engine', 'ap', 'super', 'composite', 'bunker'],
    heroMinCredits: 1700,
    garrisonRadius: 22,
    preferAmphibious: false,
    preferAir: true,
  },
};

const PERSONALITY_LIST = [AI_PERSONALITIES.iron, AI_PERSONALITIES.guerrilla, AI_PERSONALITIES.tech, AI_PERSONALITIES.air];

// V245: 普通/困难 AI 防空紧急拦截目标优先级评分器（基洛夫 > 空天航母 > 炮艇 > 无人机，零随机完全确定性）
export function pickPriorityAirThreat(world, side, hubs, maxDist = 22, { fairFog = false } = {}) {
  if (!world || !hubs?.length) return null;
  let best = null, bestScore = -Infinity;
  for (const u of world.opponents(side, 'unit')) {
    if (!u || u.dead || !UNITS[u.type]?.fly) continue;
    if (fairFog && !isEntitySeenBySide(world, side, u)) continue;
    let minD = Infinity;
    for (const h of hubs) {
      const d = Math.hypot(u.x - h.x, u.y - h.y);
      if (d < minD) minD = d;
    }
    if (minD > maxDist) continue;
    const base = u.type === 'kirov' ? 220 : u.type === 'carrier' ? 190 : u.type === 'gunship' ? 130 : 70;
    const score = base - minD * 3;
    if (score > bestScore || (score === bestScore && (!best || u.id < best.id))) {
      bestScore = score;
      best = u;
    }
  }
  return best;
}

// V225: 普通/困难 AI 基地突击高价值节点择优器（优先外科手术打击核电站殉爆点、串联光棱塔集群、修理厂/医院与建造厂；简单难度保持直推主基地）
export function pickPriorityAssaultTarget(world, side, origin, diffMul = 1) {
  if (!world || !origin) return null;
  const targets = world.opponents(side, 'building');
  if (!targets.length) return null;
  if (diffMul < 0.9) {
    return (world.standardDuel ? targets.find(b => isCommandHub(b)) : null)
      ?? targets.reduce((best, t) => (!best || Math.hypot(origin.x - t.x, origin.y - t.y) < Math.hypot(origin.x - best.x, origin.y - best.y)) ? t : best, null);
  }
  const prismSet = targets.filter(b => isRelayTurret(b) && !b.poweredOff);
  const BONUS = { npower: 20, repair: 15, hospital: 14, yard: 13, prism_tower: 12, radar: 9, factory: 8, refinery: 7 };
  let best = null, bestScore = -Infinity;
  for (const t of targets) {
    if (isBridgeHut(t)) continue;
    const d = Math.hypot(origin.x - t.x, origin.y - t.y);
    let bonus = BONUS[t.type] ?? 0;
    if (t.type === 'outpost' || isGarrisonBunker(t)) bonus -= 180;
    if (isRelayTurret(t) && !t.poweredOff) {
      let links = 0;
      for (const p of prismSet) {
        if (p !== t && p.side === t.side && Math.hypot(p.x - t.x, p.y - t.y) <= 7.8) links++;
      }
      bonus += links * 6;
    }
    const score = bonus - d * 0.85;
    if (score > bestScore || (score === bestScore && best && t.id < best.id)) {
      bestScore = score;
      best = t;
    }
  }
  return best ?? targets[0];
}

export function pickAiPersonality(world, side, requested = null) {
  if (requested && AI_PERSONALITIES[requested]) return AI_PERSONALITIES[requested];
  const existing = world?.sides?.[side]?.personality;
  if (existing && AI_PERSONALITIES[existing]) return AI_PERSONALITIES[existing];
  const slot = world?.sides?.[side]?.slot ?? 2;
  const seed = Math.abs((world?.seed ?? 12345) + slot * 31);
  return PERSONALITY_LIST[seed % PERSONALITY_LIST.length];
}
