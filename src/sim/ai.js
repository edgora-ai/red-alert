// PR #29 AI 指挥官战术大脑全面升级：三大指挥官性格流派 + 城市驻防与喷火清楼 + 两栖气垫跨河偷袭 + 残骸打捞修桥 + 烟幕微操 + 来袭规避 + 敌军督战电台
// 纯模拟层：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { T, BUILDINGS, UNITS, UPGRADES, WEAPONS, DAMAGE_MULT, DIFFS, ECON, TERRAIN_RULES, TICK_RATE, firstWaveTicks } from '../config.js';
import { contestRift } from './rift.js';
import { aiUsePowers, aiContestCrate, aiUseHeroSkills, canCastPower, castPower } from './powers.js';
import { aiMaybeCastDoctrineProtocol } from './doctrines.js';
import { canUseSmoke } from './teamplay.js';
import { canHijackTarget, canCombatUnitScrap } from './tricks.js';
import { isMineDetectedBySide } from './mines.js';
import { nearestOpen } from './pathfind.js';
import { isNearLandShore, canUnitEmbark } from './garrison.js';
import { canTargetLayer } from './combat.js';

const recentlyHit = (w, u, windowTicks = 45) => (u.flash || 0) > 0
  || (Number.isFinite(u.lastHitTick) && (w.tickCount - u.lastHitTick) <= windowTicks);

// V260 纯函数：普通/困难 AI 熔甲引爆集火筛选器（为射程内精准破甲单位锁定 shred>=2/3 的高价值敌军目标，100% 确定性）
const SHATTER_FINISHERS = new Set(['prism', 'sniper', 'aurora', 'titan', 'apoc', 'vanguard', 'volkov', 'mirage', 'tyrant']);
export function pickShatterFocusTarget(world, side, maxRange = 13) {
  if (!world) return null;
  const shreddedFoes = world.opponents(side, 'unit')
    .filter(e => !e.dead && (e.shred || 0) >= 2 && !UNITS[e.type]?.fly)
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

const BUILD_ORDER = [
  'power', 'refinery', 'barracks', 'factory', 'repair', 'power',
  'radar', 'laser', 'sam', 'npower', 'railgun', 'prism_tower', 'tesla', 'power', 'laser',
];
const DECISION_INTERVAL = 15;
const HEAVY_SMOKE_UNITS = new Set(['cheetah', 'tyrant', 'prism', 'apoc', 'titan', 'mirage', 'aurora']);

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
export function pickPriorityAirThreat(world, side, hubs, maxDist = 22) {
  if (!world || !hubs?.length) return null;
  let best = null, bestScore = -Infinity;
  for (const u of world.opponents(side, 'unit')) {
    if (!u || u.dead || !UNITS[u.type]?.fly) continue;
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
    return (world.standardDuel ? targets.find(b => b.type === 'yard') : null)
      ?? targets.reduce((best, t) => (!best || Math.hypot(origin.x - t.x, origin.y - t.y) < Math.hypot(origin.x - best.x, origin.y - best.y)) ? t : best, null);
  }
  const prismSet = targets.filter(b => b.type === 'prism_tower' && !b.poweredOff);
  const BONUS = { npower: 20, repair: 15, hospital: 14, yard: 13, prism_tower: 12, radar: 9, factory: 8, refinery: 7 };
  let best = null, bestScore = -Infinity;
  for (const t of targets) {
    if (t.type === 'bridge_hut') continue;
    const d = Math.hypot(origin.x - t.x, origin.y - t.y);
    let bonus = BONUS[t.type] ?? 0;
    if (t.type === 'outpost' || t.type === 'bunker_civ') bonus -= 180;
    if (t.type === 'prism_tower' && !t.poweredOff) {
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

export class Commander {
  constructor(world, side = 'enemy', diff = 'normal', opts = {}) {
    this.world = world;
    this.side = side;
    this.diff = DIFFS[diff] || DIFFS.normal;
    this.blue = world.sides[side].faction === 'player';
    this.personality = pickAiPersonality(world, side, opts.personality);
    if (world.sides[side]) world.sides[side].personality = this.personality.id;
    this.riftRush = !!world.rift && this.diff === DIFFS.hard;
    this.infantryCounter = 0;
    const mode = world.mode ?? {};
    this.waveMul = mode.aiWaveMul ?? 1;
    this.trickleMul = mode.trickleMul ?? 1;
    this.graceMul = opts.graceMul ?? world.graceMul ?? 1;
    this.timer = world.standardDuel ? 0 : -Math.floor((world.sides[side].slot - 1) * DECISION_INTERVAL / world.seats.length);
    this.bi = 0;
    this.armyCounter = 0;
    this.waveNo = 0;
    this.lastWaveTick = -Infinity;
    this.waveCd = firstWaveTicks(this.diff, mode, this.graceMul);
    this.trickle = 0;
    this.defendCd = 0;
    this.lastTauntTick = -9999;
    this.introTauntSent = false;
    this.amphibState = null; // { hoverId, phase: 'loading'|'crossing', landX, landY, since }
  }

  tick() {
    if (++this.timer < DECISION_INTERVAL) return;
    this.timer = 0;
    this.decisionN = (this.decisionN ?? 0) + 1;
    const w = this.world;
    if (w.winner || w.eliminated.has(this.side)) return;
    // V52 宿敌将军开局自报家门呛声电台（第 3 秒，仅非战役且 AI 拥有子阵营将军身份时触发一次）
    if (!this.introTauntSent && w.tickCount >= 3 * TICK_RATE && !w.mode?.campaign) {
      this.introTauntSent = true;
      const doc = w.subFaction?.[this.side];
      if (doc && w.humanSide && w.hostile(w.humanSide, this.side) && !w._rivalIntroSent) {
        w._rivalIntroSent = true;
        w.events.push({
          type: 'characterComms',
          speaker: 'enemy',
          tone: 'danger',
          callsignZh: `${doc.icon} 敌方宿敌 · ${doc.nameZh}`,
          callsignEn: `${doc.icon} RIVAL GENERAL · ${doc.nameEn}`,
          titleZh: `敌方指挥官确认：${doc.nameZh}（${doc.tagZh}）`,
          titleEn: `HOSTILE DOCTRINE: ${doc.nameEn.toUpperCase()}`,
          lineZh: doc.tauntZh,
          lineEn: doc.tauntEn,
        });
      }
    }
    // 难度+模式运营补贴：每 2s 结算一次（= 每 4 次决策）
    if (++this.trickle >= 4) {
      this.trickle = 0;
      w.credits[this.side] += Math.round(this.diff.trickle * this.diff.incomeMul * this.trickleMul);
    }
    this.macro();
    this.managePowerGrid();
    this.produceArmy();
    if (w.rift) contestRift(w, this.side, this.diff.incomeMul, this.graceMul);
    else aiContestCrate(w, this.side, this.diff);
    this.launchWaves();
    this.escortRanged();
    this.defendBase();
    this.scrambleAirDefense();
    this.focusShreddedTargets();
    this.respondToAllyPing();
    if (w.tickCount >= 90 && !w._rivalAnnounced && !w.campaignState && !w.mode?.survival && !w.replaying && !w.observing && w.humanSide && w.hostile(w.humanSide, this.side)) {
      w._rivalAnnounced = true;
      w.events.push({
        type: 'characterComms',
        speaker: 'enemy',
        tone: 'danger',
        callsignZh: this.personality.callsignZh,
        callsignEn: this.personality.callsignEn,
        titleZh: `宿敌将军登场 · ${this.personality.zh}`,
        titleEn: `RIVAL GENERAL · ${this.personality.en.toUpperCase()}`,
        lineZh: this.personality.introZh,
        lineEn: this.personality.introEn,
      });
    }
    this.dodgeSuper();
    this.manageTacticalSmoke();
    this.retreatDamagedElites();
    this.manageHarvesterAndBaseSurvival();
    this.interceptSaboteursAndSaveTransports();
    this.manageUrbanGarrison();
    this.manageAmphibiousRaid();
    this.tryDetonateFuelTrap();
    this.harassEconomy();
    this.counterStealth();
    this.escortTeslaCoils();
    this.manageExpansion();
    this.tryCapture();
    this.scavengeCombatWrecks();
    this.research();
    this.fireSuper();
    aiUsePowers(w, this.side, this.diff, this.waveNo, this.decisionN);
    aiUseHeroSkills(w, this.side, this.diff, this.decisionN);
    aiMaybeCastDoctrineProtocol(w, this.side, this.diff, this.waveNo);
  }

  // 敌军指挥官性格电台（严格限频 35s，仅在关键战术动作发生时切入敌方频段）
  emitRivalComms(titleZh, titleEn, lineZh, lineEn) {
    const w = this.world;
    if (!w.humanSide || !w.hostile(w.humanSide, this.side)) return false;
    if (w.tickCount - this.lastTauntTick < 35 * TICK_RATE) return false;
    this.lastTauntTick = w.tickCount;
    w.events.push({
      type: 'characterComms',
      speaker: 'enemy',
      tone: 'danger',
      callsignZh: this.personality.callsignZh,
      callsignEn: this.personality.callsignEn,
      titleZh, titleEn,
      lineZh, lineEn,
    });
    return true;
  }

  // 远程梯队保持：火箭炮/导弹车跟随近战梯队质心己方一侧 5 格架设
  escortRanged() {
    if ((this.escortN ?? 0) > 0) { this.escortN--; return; }
    this.escortN = 4;
    const w = this.world, s = this.side;
    const isRanged = t => t.type === 'mlrs' || t.type === 'longsword';
    const ranged = w.unitsOf(s).filter(u => u.order?.type === 'attackmove' && isRanged(u));
    if (!ranged.length) return;
    const melee = w.unitsOf(s).filter(u => u.order?.type === 'attackmove' && !isRanged(u) && !UNITS[u.type]?.fly);
    if (!melee.length) return;
    const cx = melee.reduce((sum, u) => sum + u.x, 0) / melee.length;
    const cy = melee.reduce((sum, u) => sum + u.y, 0) / melee.length;
    const base = w.buildingsOf(s)[0];
    if (!base) return;
    const dx = base.x - cx, dy = base.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const px = cx + (dx / len) * 5, py = cy + (dy / len) * 5;
    for (const u of ranged) {
      if (Math.hypot(u.x - px, u.y - py) < 3) {
        if (!u.sieged) w.issueCommand(s, { type: 'deploy', ids: [u.id] });
        continue;
      }
      if (u.sieged) w.issueCommand(s, { type: 'deploy', ids: [u.id] });
      w.issueCommand(s, { type: 'attackmove', ids: [u.id], x: px, y: py });
    }
  }

  // PR #31 智能引爆战地油料堆（普通/困难 AI 发现 ≥2 敌军扎堆油料堆旁且无友军误伤风险时主动集火点爆）
  tryDetonateFuelTrap() {
    if ((this.diff.incomeMul ?? 1) < 0.9 || this.decisionN % 4 !== 0) return;
    const w = this.world, s = this.side;
    const traps = [...w.entities.values()].filter(b =>
      b.kind === 'building' && !b.dead && BUILDINGS[b.type]?.explosiveTrap && !(b._chainFuse > 0));
    if (!traps.length) return;
    const foes = w.opponents(s, 'unit').filter(u => !UNITS[u.type]?.fly);
    const friends = w.unitsOf(s);
    if (foes.length < 2 || !friends.length) return;
    for (const trap of traps) {
      let foeCount = 0;
      for (const f of foes) if (Math.hypot(f.x - trap.x, f.y - trap.y) <= 3.8) foeCount++;
      if (foeCount < 2) continue;
      if (friends.some(u => Math.hypot(u.x - trap.x, u.y - trap.y) <= 3.6)) continue;
      const shooter = friends
        .filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly && u.type !== 'harvester'
          && (!u.order || u.order.type === 'idle' || u.order.type === 'attackmove')
          && Math.hypot(u.x - trap.x, u.y - trap.y) <= 10.5)
        .sort((a, b) => Math.hypot(a.x - trap.x, a.y - trap.y) - Math.hypot(b.x - trap.x, b.y - trap.y))[0];
      if (!shooter) continue;
      w.issueCommand(s, { type: 'attack', ids: [shooter.id], targetId: trap.id });
      return;
    }
  }

  // 经济骚扰：抽 2 个空闲恐怖蜘蛛或猎手猎杀敌方矿车（诡诈游击派冷却更短，简单难度关闭新手保护）
  harassEconomy() {
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    if (this.harassCd > 0) { this.harassCd--; return; }
    const w = this.world, s = this.side;
    const harvs = w.opponents(s, 'unit').filter(u => u.type === 'harvester');
    if (!harvs.length) return;
    const raiders = w.unitsOf(s)
      .filter(u => (u.type === 'terror_drone' || u.type === 'hunter') && (!u.order || u.order.type === 'idle'))
      .sort((a, b) => (a.type === 'terror_drone' ? 0 : 1) - (b.type === 'terror_drone' ? 0 : 1));
    if (raiders.length < 2) return;
    const target = harvs[Math.floor(w.rng() * harvs.length)];
    w.issueCommand(s, { type: 'attack', ids: raiders.slice(0, 2).map(u => u.id), targetId: target.id });
    this.harassCd = this.personality.id === 'guerrilla' ? 80 : 120;
  }

  // V94 反隐战术：遭隐身狙击手/幻影坦克偷袭后，主动呼叫卫星扫描显形并派快反部队清剿伏兵（纯确定性，无透视作弊）
  counterStealth() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    const w = this.world, s = this.side;
    const alert = w.lastStealthAlert?.[s];
    if (!alert || alert.tick === this._handledStealthTick) return;
    if (w.tickCount - alert.tick > 6 * TICK_RATE) return;
    this._handledStealthTick = alert.tick;
    if (this.blue && canCastPower(w, s, 'scan').ok) {
      castPower(w, s, 'scan', alert.x, alert.y);
    }
    const flushers = w.unitsOf(s)
      .filter(u => u.weapon && !UNITS[u.type]?.fly && u.type !== 'harvester'
        && (!u.order || u.order.type === 'idle')
        && ['terror_drone', 'hunter', 'flamer', 'cheetah', 'tyrant', 'tesla_trooper'].includes(u.type))
      .sort((a, b) => Math.hypot(a.x - alert.x, a.y - alert.y) - Math.hypot(b.x - alert.x, b.y - alert.y))
      .slice(0, 2);
    if (flushers.length) {
      w.issueCommand(s, { type: 'attackmove', ids: flushers.map(u => u.id), x: alert.x, y: alert.y });
    }
  }

  // V94 红军 T2 协同：派 1 名空闲磁暴步兵常驻友军磁暴线圈旁触发高压超频充能（+35% 火力、+2 射程、断电不熄火）
  escortTeslaCoils() {
    if (this.blue || (this.diff.incomeMul ?? 1) < 0.9 || this.decisionN % 6 !== 0) return;
    const w = this.world, s = this.side;
    const coils = w.buildingsOf(s).filter(b => b.type === 'tesla');
    if (!coils.length) return;
    const troopers = w.unitsOf(s).filter(u => u.type === 'tesla_trooper');
    if (!troopers.length) return;
    const uncharged = coils.find(c => !troopers.some(t => Math.hypot(t.x - c.x, t.y - c.y) <= 2.8));
    if (!uncharged) return;
    const idle = troopers.find(t => !t.order || t.order.type === 'idle');
    if (idle) {
      w.issueCommand(s, { type: 'move', ids: [idle.id], x: uncharged.x + 1.2, y: uncharged.y + 1.2 });
    }
  }

  // V94 大师级 AI 自然分矿扩张：主矿趋枯或中后期资金充裕时，生产 MCV 开赴次级富矿区展开分基地与分矿厂
  findExpansionSite(mainYard) {
    const w = this.world, s = this.side;
    const foeBlds = w.opponents(s, 'building').filter(b => b.side !== 'neutral');
    let best = null, bestScore = -Infinity;
    for (let ty = 6; ty < w.h - 8; ty += 5) {
      for (let tx = 6; tx < w.w - 8; tx += 5) {
        const dHome = Math.hypot(tx - mainYard.x, ty - mainYard.y);
        if (dHome < 16 || dHome > 64) continue;
        if (foeBlds.some(b => Math.hypot(b.x - tx, b.y - ty) < 16)) continue;
        let ore = 0;
        for (let oy = -5; oy <= 5; oy++) {
          for (let ox = -5; ox <= 5; ox++) {
            if (w.inBounds(tx + ox, ty + oy) && w.tileAt(tx + ox, ty + oy) === T.ORE) ore++;
          }
        }
        if (ore < 5) continue;
        // 查找该矿区旁可展开 3×3 建造厂的平地落点（避开矿格本身以免压矿）
        let spot = null;
        for (let r = 3; r <= 9 && !spot; r++) {
          for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
            const sx = tx + dx, sy = ty + dy;
            if (sx < 3 || sy < 3 || sx > w.w - 6 || sy > w.h - 6) continue;
            let clear = true;
            for (let by = 0; by < 3 && clear; by++) {
              for (let bx = 0; bx < 3 && clear; bx++) {
                const t = w.tileAt(sx + bx, sy + by);
                if (w.isBlocked(sx + bx, sy + by) || t === T.ORE || w.bgrid[w.idx(sx + bx, sy + by)] >= 0) clear = false;
              }
            }
            if (clear) spot = { x: sx + 1.5, y: sy + 1.5 };
          }
        }
        if (!spot) continue;
        const score = ore * 8 - dHome * 0.65;
        if (score > bestScore) { bestScore = score; best = spot; }
      }
    }
    return best;
  }

  manageExpansion() {
    if ((this.diff.incomeMul ?? 1) < 0.9 || this.riftRush || this.world.mode?.survival) return;
    if (this.decisionN % 8 !== 0) return;
    const w = this.world, s = this.side;
    const yards = w.buildingsOf(s).filter(b => b.type === 'yard');
    if (yards.length >= 2 || !yards.length) return;
    const mainYard = yards[0];

    // 若已有在途 MCV：引导前往目标分矿点并原地展开！
    const mcv = w.unitsOf(s).find(u => u.type === 'mcv');
    if (mcv) {
      if (!this.expandTarget) this.expandTarget = this.findExpansionSite(mainYard);
      if (!this.expandTarget) return;
      const d = Math.hypot(mcv.x - this.expandTarget.x, mcv.y - this.expandTarget.y);
      if (d <= 2.4) {
        if (w.issueCommand(s, { type: 'deploy', ids: [mcv.id] })) {
          this.expandTarget = null;
          this.emitRivalComms(
            '自然分矿 · 敌军已展开前线采矿基地', 'NATURAL EXPANSION · FORWARD BASE',
            '“主矿枯竭就想拖死我？我的机动基地车已经占领外围富矿区——有本事过来拆！”',
            '"Thought you could starve me out? My MCV just deployed on the rich outer ore fields—come and take it!"',
          );
        } else {
          // 落点临时被占，重新寻址
          this.expandTarget = this.findExpansionSite(mainYard);
        }
      } else if (!mcv.path) {
        w.issueCommand(s, { type: 'move', ids: [mcv.id], x: this.expandTarget.x, y: this.expandTarget.y });
      }
      return;
    }

    // 触发扩张条件：主矿周边矿格 < 8 或对局满 3.5 分钟且经济/重工完备
    const factory = w.buildingsOf(s).find(b => b.type === 'factory');
    if (!factory || factory.queue.length || (w.credits[s] || 0) < 2300) return;
    let homeOre = 0;
    const x0 = Math.max(0, Math.floor(mainYard.x) - 16), x1 = Math.min(w.w - 1, Math.floor(mainYard.x) + 16);
    const y0 = Math.max(0, Math.floor(mainYard.y) - 16), y1 = Math.min(w.h - 1, Math.floor(mainYard.y) + 16);
    for (let ty = y0; ty <= y1; ty += 2) {
      for (let tx = x0; tx <= x1; tx += 2) {
        if (w.tileAt(tx, ty) === T.ORE) homeOre++;
      }
    }
    const wantExpand = homeOre < 8 || w.tickCount >= 210 * TICK_RATE;
    if (!wantExpand) return;
    const site = this.findExpansionSite(mainYard);
    if (!site) return;
    this.expandTarget = site;
    w.issueCommand(s, { type: 'produce', item: 'mcv' });
  }

  // PR #26 AI 队友实时响应人类盟友战术信号
  respondToAllyPing() {
    const w = this.world, s = this.side;
    const ping = w.lastTeamPing?.[w.teamOf(s)];
    if (!ping || ping.side === s || ping.id === this._ackedPingId) return;
    if (w.tickCount - ping.tick > 240) return;
    const squad = w.unitsOf(s).filter(u => u.weapon && u.type !== 'harvester');
    if (!squad.length) return;
    this._ackedPingId = ping.id;
    const ids = squad.map(u => u.id);
    w.issueCommand(s, { type: 'attackmove', ids, x: ping.x, y: ping.y });
    if (w.allied(w.localSide, s)) {
      const label = (ping.kind === 'defend' || ping.kind === 'danger') ? '正调兵驰援协防！' : '装甲纵队正赶往信号点合流进攻！';
      w.messages.push({ side: w.localSide, text: `🤝 [${w.sides[s]?.name || 'AI 盟友'}] 收到，${ids.length} 支部队${label}`, ttl: 140 });
    }
  }

  // PR #29 升级来袭规避：同时规避敌方超级武器落点与来袭高爆巡航导弹/基洛夫航弹（进攻中的部队也会主动散开！）
  dodgeSuper() {
    if (this.dodgeCd > 0) { this.dodgeCd--; return; }
    const w = this.world, s = this.side;
    const threats = [];
    for (const st of w.strikes || []) {
      if (!w.allied(st.side, s)) threats.push({ x: st.x, y: st.y, r: ECON.super.radius + 2.2 });
    }
    if ((this.diff.incomeMul ?? 1) >= 0.9) {
      for (const p of w.projectiles || []) {
        if (!w.allied(p.side, s) && (p.weapon === 'cruise' || p.weapon === 'kirovW')) {
          threats.push({ x: p.tx, y: p.ty, r: 3.4 });
        }
      }
      // V49 普通/困难 AI 主动躲避敌方 Boss 地面红圈蓄力与精导空袭/喀秋莎预警圈
      for (const e of w.entities.values()) {
        if (!e.dead && e.kind === 'unit' && e.telegraph && !w.allied(e.side, s)) {
          threats.push({ x: e.telegraph.x, y: e.telegraph.y, r: Math.max(3.2, (e.telegraph.r || 3.0) + 0.8) });
        }
      }
      for (const st of w.airStrikes || []) {
        if (!w.allied(st.side, s)) {
          threats.push({ x: st.x, y: st.y, r: Math.max(2.8, (st.splash || 2.4) + 0.8) });
        }
      }
    }
    const saveEco = (this.diff.incomeMul ?? 1) >= 0.9;
    for (const th of threats) {
      const doomed = w.unitsOf(s).filter(u => !UNITS[u.type]?.fly
        && (u.weapon || (saveEco && (u.type === 'harvester' || u.type === 'mcv' || u.type === 'engineer')))
        && Math.hypot(u.x - th.x, u.y - th.y) < th.r);
      if (!doomed.length) continue;
      for (const u of doomed) {
        let dx = u.x - th.x, dy = u.y - th.y;
        let len = Math.hypot(dx, dy);
        if (len < 0.1) { const a = w.rng() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); len = 1; }
        const tx = Math.max(1.5, Math.min(w.w - 1.5, u.x + (dx / len) * 6));
        const ty = Math.max(1.5, Math.min(w.h - 1.5, u.y + (dy / len) * 6));
        w.issueCommand(s, { type: 'move', ids: [u.id], x: tx, y: ty });
      }
      this.dodgeCd = 2;
      return;
    }
  }

  // PR #29 重甲战术烟幕微操：普通/困难 AI 受损重坦在挨打时主动释放烟幕掩护编队（简单难度禁用）
  manageTacticalSmoke() {
    if ((this.diff.incomeMul ?? 1) < 0.85) return;
    if ((this.smokeCheckCd ?? 0) > 0) { this.smokeCheckCd--; return; }
    this.smokeCheckCd = 3;
    const w = this.world, s = this.side;
    for (const u of w.unitsOf(s)) {
      if (u.dead || !HEAVY_SMOKE_UNITS.has(u.type)) continue;
      if (u.hp >= u.maxHp * 0.58) continue;
      const underFire = (u.flash || 0) > 0 || w.opponents(s, 'unit').some(e => Math.hypot(e.x - u.x, e.y - u.y) <= 7.5);
      if (!underFire) continue;
      if (canUseSmoke(u) && (u.smokeCd || 0) <= 0) {
        if (w.issueCommand(s, { type: 'smoke', ids: [u.id] })) {
          this.smokeCheckCd = 10;
          return;
        }
      }
    }
  }

  // V49+V260 AI 高价值老兵伤车倒车撤修（普通/困难 AI 建有修理厂时，Lv2+ 王牌/英雄 <=45% HP 提前保命，普通精锐 <=32% HP 撤修，绝不撤回 Boss）
  retreatDamagedElites() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    if ((this.retreatCd ?? 0) > 0) { this.retreatCd--; return; }
    const w = this.world, s = this.side;
    const hasRepair = w.buildingsOf(s).some(b => b.type === 'repair' && !b.dead);
    if (!hasRepair) return;
    const isAce = (u) => (u.level || 0) >= 2 || !!UNITS[u.type]?.uniqueHero;
    const critical = w.unitsOf(s)
      .filter(u => !u.dead && !u.isBoss && u.weapon && !UNITS[u.type]?.inf && !UNITS[u.type]?.fly
        && !u.order?.reverse
        && ((u.level || 0) >= 1 || (UNITS[u.type]?.cost || 0) >= 1100 || !!UNITS[u.type]?.uniqueHero)
        && u.hp <= u.maxHp * (isAce(u) ? 0.45 : 0.32)
        && (recentlyHit(w, u, 45) || (u.shred || 0) >= 2))
      .sort((a, b) => (isAce(a) ? 0 : 1) - (isAce(b) ? 0 : 1) || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)) || (a.id - b.id));
    if (!critical.length) return;
    const pick = critical[0];
    if (w.issueCommand(s, { type: 'retreatRepair', ids: [pick.id] })) {
      this.retreatCd = 16;
    }
  }

  // V182 普通/困难 AI 经济与基地生存微操：受袭残血矿车紧急回厂卸矿/撤修 + 核心建筑与前线炮塔受损自动挂机抢修（100% 确定性）
  manageHarvesterAndBaseSurvival() {
    if ((this.diff.incomeMul ?? 1) < 0.85) return;
    const w = this.world, s = this.side;
    if ((this.harvEvadeCd ?? 0) > 0) this.harvEvadeCd--;
    else {
      const endangered = w.unitsOf(s).find(h =>
        !h.dead && h.type === 'harvester'
        && h.hp <= h.maxHp * 0.58
        && recentlyHit(w, h, 45)
        && !h.order?.reverse
        && h.harvest?.state !== 'toRefinery');
      if (endangered) {
        const ok = (endangered.load || 0) >= 80
          ? w.issueCommand(s, { type: 'returnOre', ids: [endangered.id] })
          : w.issueCommand(s, { type: 'retreatRepair', ids: [endangered.id] });
        if (ok) this.harvEvadeCd = 14;
      }
    }
    if ((this.baseRepairCd ?? 0) > 0) this.baseRepairCd--;
    else if ((w.credits[s] || 0) >= 850) {
      const PRIO = { yard: 4, factory: 3, radar: 2, npower: 2 };
      const damaged = w.buildingsOf(s)
        .filter(b => !b.dead && !b.repairSelf && b.hp < b.maxHp * 0.65 && (PRIO[b.type] || b.weapon))
        .sort((a, b) => (PRIO[b.type] || 1) - (PRIO[a.type] || 1) || (a.hp / a.maxHp) - (b.hp / b.maxHp));
      if (damaged.length && w.issueCommand(s, { type: 'repairBuilding', id: damaged[0].id })) {
        this.baseRepairCd = 8;
      }
    }
  }

  // V190 普通/困难 AI 反渗透与登陆艇保兵微操：高优集火逼近己方关键建筑的敌方工程师 + 陆地濒毁载兵气垫艇紧急抢滩卸载（100% 确定性）
  interceptSaboteursAndSaveTransports() {
    if ((this.diff.incomeMul ?? 1) < 0.85) return;
    const w = this.world, s = this.side;

    // 1) 高优拦截敌方渗透工程师（防止空降/侧翼工程师偷走 25% 军费、引发 8s 基地断电或偷窃建造厂）
    if ((this.saboteurCd ?? 0) > 0) this.saboteurCd--;
    else {
      const HIGH_VALUE = new Set(['yard', 'refinery', 'npower', 'power', 'radar', 'factory', 'barracks', 'derrick', 'uplink', 'hospital']);
      const myBlds = w.buildingsOf(s).filter(b => !b.dead && HIGH_VALUE.has(b.type));
      if (myBlds.length) {
        const saboteurs = w.opponents(s, 'unit').filter(u =>
          !u.dead && u.type === 'engineer'
          && myBlds.some(b => Math.hypot(u.x - b.x, u.y - b.y) <= 11));
        if (saboteurs.length) {
          const eng = saboteurs[0];
          const defenders = w.unitsOf(s)
            .filter(u => !u.dead && u.weapon && !WEAPONS[u.weapon]?.airOnly && u.type !== 'harvester'
              && !u.order?.reverse
              && Math.hypot(u.x - eng.x, u.y - eng.y) <= 18
              && (u.order?.type !== 'attack' || u.targetId !== eng.id))
            .sort((a, b) => {
              const aAntiInf = (DAMAGE_MULT[WEAPONS[a.weapon]?.dtype]?.light || 1) >= 1.2 ? 0 : 1;
              const bAntiInf = (DAMAGE_MULT[WEAPONS[b.weapon]?.dtype]?.light || 1) >= 1.2 ? 0 : 1;
              return aAntiInf - bAntiInf || Math.hypot(a.x - eng.x, a.y - eng.y) - Math.hypot(b.x - eng.x, b.y - eng.y);
            });
          if (defenders.length && w.issueCommand(s, { type: 'attack', ids: defenders.slice(0, 3).map(u => u.id), targetId: eng.id })) {
            this.saboteurCd = 6;
          }
        }
      }
    }

    // 2) 登陆艇陆地/浅岸濒毁紧急抢滩卸载（避免载员随艇全灭；V198: 使用 45-tick 受击窗口与 2 格浅岸判定）
    if ((this.transportSaveCd ?? 0) > 0) this.transportSaveCd--;
    else {
      const doomed = w.unitsOf(s).find(h => {
        if (h.dead || h.type !== 'hovercraft' || !(h.cargo?.length > 0)) return false;
        if (h.hp > h.maxHp * 0.45 || !recentlyHit(w, h, 45)) return false;
        return isNearLandShore(w, h.x, h.y, 2);
      });
      if (doomed && w.issueCommand(s, { type: 'deploy', ids: [doomed.id] })) {
        this.transportSaveCd = 8;
      }
    }
  }

  // PR #29 城市巷战驻防与反制清楼：主动抢占路口堡垒卡点，并用喷火兵/狙击手定向清除敌方驻军堡垒！
  manageUrbanGarrison() {
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    if ((this.garrisonCd ?? 0) > 0) { this.garrisonCd--; return; }
    this.garrisonCd = 5;
    const w = this.world, s = this.side;
    const base = w.buildingsOf(s)[0];
    if (!base) return;
    const myUnits = w.unitsOf(s);

    // 0) V157 危急弃堡战术（普通/困难 AI）：若己方驻军堡垒遭遇敌军烈焰喷火兵抵近（≤5.5 格）或堡垒濒临坍塌（<28% 血），立即全员紧急撤离并集火喷火兵，绝不坐等活烧！
    const hostileFlamers = [...w.entities.values()].filter(u =>
      u.kind === 'unit' && !u.dead && u.type === 'flamer' && w.hostile(s, u.side));
    if ((this.diff.incomeMul ?? 1) >= 0.85) {
      const ownOccupied = [...w.entities.values()].filter(b =>
        b.type === 'bunker_civ' && !b.dead && b.side === s && (b.garrison?.length || 0) > 0);
      for (const b of ownOccupied) {
        const nearFlamer = hostileFlamers.find(f => Math.hypot(f.x - b.x, f.y - b.y) <= 5.5);
        const criticalHp = b.hp < b.maxHp * 0.28;
        if (nearFlamer || criticalHp) {
          w.issueCommand(s, { type: 'deploy', ids: [b.id] });
          if (nearFlamer) {
            const rescued = w.unitsOf(s)
              .filter(u => UNITS[u.type]?.inf && Math.hypot(u.x - b.x, u.y - b.y) <= 4.5)
              .map(u => u.id);
            if (rescued.length) w.issueCommand(s, { type: 'attack', ids: rescued, targetId: nearFlamer.id });
          }
        }
      }
    }

    // 1) 反制清楼：发现敌方驻军堡垒 → 优先派喷火兵或狙击手集火清楼
    const foeBunkers = [...w.entities.values()].filter(b =>
      b.type === 'bunker_civ' && !b.dead && w.hostile(s, b.side) && b.garrison?.length > 0);
    if (foeBunkers.length) {
      const clearers = myUnits.filter(u =>
        (u.type === 'flamer' || u.type === 'sniper') && u.order?.type !== 'attack');
      if (clearers.length) {
        const tgt = foeBunkers.sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
        w.issueCommand(s, { type: 'attack', ids: clearers.slice(0, 3).map(u => u.id), targetId: tgt.id });
      }
    }

    // 2) 抢占路口堡垒：派附近空闲步枪兵/火箭兵进驻中立或己方未满员堡垒（避开濒毁或有喷火兵封门的陷阱堡垒）
    const cap = TERRAIN_RULES.garrison.cap;
    const radius = this.personality.garrisonRadius;
    const openBunker = [...w.entities.values()]
      .filter(b => b.type === 'bunker_civ' && !b.dead
        && (b.side === 'neutral' || w.allied(b.side, s))
        && (b.garrison?.length || 0) < Math.min(cap, 4)
        && b.hp >= b.maxHp * 0.35
        && !hostileFlamers.some(f => Math.hypot(f.x - b.x, f.y - b.y) <= 6.5)
        && Math.hypot(b.x - base.x, b.y - base.y) <= radius)
      .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
    if (!openBunker) return;
    const slots = Math.min(cap, 4) - (openBunker.garrison?.length || 0);
    const inf = myUnits.filter(u =>
      (u.type === 'rifle' || u.type === 'rocket') && (!u.order || u.order.type === 'idle')
      && Math.hypot(u.x - openBunker.x, u.y - openBunker.y) <= 20);
    if (inf.length > 0 && slots > 0) {
      w.issueCommand(s, { type: 'garrison', ids: inf.slice(0, slots).map(u => u.id), targetId: openBunker.id });
      if (openBunker.side === 'neutral') {
        this.emitRivalComms(
          '要道易主 · 敌军构筑巷战堡垒', 'CHOKEPOINT SEIZED · HOSTILE BUNKER',
          '“这座路口堡垒归我了！没有喷火兵或狙击手，你们的坦克别想轻松通过！”',
          '"That crossroads bunker is ours now—bring flamers or snipers if you want it back!"',
        );
      }
    }
  }

  // PR #29 两栖气垫登陆艇跨河侧翼偷袭（河谷图或断桥时自动装兵、避开桥头直渡河面、抢滩直扑敌后！）
  manageAmphibiousRaid() {
    if ((this.diff.incomeMul ?? 1) < 0.85) return;
    const w = this.world, s = this.side;
    const hasWater = w.mapType === 'river' || w.mapType === 'arctic' || (w.bridges || []).some(b => b.broken);
    if (!hasWater) return;
    const hovers = w.unitsOf(s).filter(u => u.type === 'hovercraft' && !u.dead);
    if (!hovers.length) { this.amphibState = null; return; }
    const hover = hovers[0];
    const target = this.targetBase();
    if (!target) return;

    // 已经满载或载有至少 2 个单位（或 1 台主战坦克）→ 启航横渡直奔敌方后岸抢滩点！
    const loadedEnough = (hover.cargo?.length || 0) >= 2
      || (hover.cargo || []).some(c => (c.weight || 1) >= 2);
    if (!this.amphibState || this.amphibState.hoverId !== hover.id) {
      // 选择避开桥梁的中央抢滩点，并吸附到真实可通行陆地瓦片（杜绝雪原中央冰湖水面坐标导致气垫艇永久搁浅）
      const rawX = Math.max(12, Math.min(w.w - 12, Math.abs(target.x - 48) < 22 ? target.x : 48));
      const rawY = target.y >= 48 ? 53.5 : 42.2;
      const rx = Math.floor(rawX), ry = Math.floor(rawY);
      const alreadyLand = w.inBounds(rx, ry) && w.tileAt(rx, ry) !== T.WATER && !w.isBlocked(rx, ry, false);
      const landTile = alreadyLand ? null : nearestOpen(w, rx, ry, 16, false);
      const raidX = landTile ? landTile.x + 0.5 : rawX;
      const landY = landTile ? landTile.y + 0.5 : rawY;
      this.amphibState = { hoverId: hover.id, phase: 'loading', landX: raidX, landY, since: w.tickCount };
    }

    if (this.amphibState.phase === 'loading') {
      if (loadedEnough) {
        this.amphibState.phase = 'crossing';
        this.amphibState.since = w.tickCount;
        w.issueCommand(s, { type: 'move', ids: [hover.id], x: this.amphibState.landX, y: this.amphibState.landY });
        return;
      }
      // V198: 严格校验 canUnitEmbark，避免向重型超载/不可登船单位重复发无效登船指令
      const boarders = w.unitsOf(s)
        .filter(u => u.id !== hover.id && u.weapon && canUnitEmbark(u, hover)
          && (!u.order || u.order.type === 'idle')
          && Math.hypot(u.x - hover.x, u.y - hover.y) <= 18)
        .slice(0, 3);
      if (boarders.length) {
        w.issueCommand(s, { type: 'embark', ids: boarders.map(u => u.id), targetId: hover.id });
      } else if (!(hover.cargo?.length) && !hover.path) {
        const home = w.buildingsOf(s).find(b => b.type === 'yard') || w.buildingsOf(s)[0];
        if (home && Math.hypot(hover.x - home.x, hover.y - home.y) > 18) {
          w.issueCommand(s, { type: 'move', ids: [hover.id], x: home.x, y: home.y });
        }
      }
      return;
    }

    // V198: 若渡河途中舱内兵员已清空（如遭遇紧急抢滩保兵），立即解除 crossing 死锁并返航接兵
    if (!hover.cargo?.length) {
      this.amphibState = null;
      const home = w.buildingsOf(s).find(b => b.type === 'yard') || w.buildingsOf(s)[0];
      if (home && !hover.path && Math.hypot(hover.x - home.x, hover.y - home.y) > 16) {
        w.issueCommand(s, { type: 'move', ids: [hover.id], x: home.x, y: home.y });
      }
      return;
    }

    // 渡河抢滩阶段：抵达对岸陆地/浅岸（兼容雪原冰湖岸线）→ 立即按 D 卸载并直插敌方基地/精炼厂！
    const distLand = Math.hypot(hover.x - this.amphibState.landX, hover.y - this.amphibState.landY);
    const nearLand = isNearLandShore(w, hover.x, hover.y, 2);
    if (hover.cargo?.length && ((distLand <= 4.5 && nearLand) || (w.tickCount - this.amphibState.since > 900 && nearLand))) {
      const beforeIds = new Set(w.unitsOf(s).map(u => u.id));
      w.issueCommand(s, { type: 'deploy', ids: [hover.id] });
      const unloaded = w.unitsOf(s).filter(u => !beforeIds.has(u.id) && u.weapon);
      if (unloaded.length) {
        w.issueCommand(s, { type: 'attackmove', ids: unloaded.map(u => u.id), x: target.x, y: target.y });
        this.emitRivalComms(
          '两栖奇袭 · 敌方气垫登陆艇绕后抢滩', 'AMPHIBIOUS FLANK · ENEMY BEACHHEAD',
          '“把重兵全堆在桥头？我的两栖气垫突击艇已经越过河湾、直插你们后方矿区了！”',
          '"Stacking everything on the bridges? My hovercraft just landed raiders right behind your lines!"',
        );
      }
      this.amphibState = null;
    } else if (!hover.path && hover.cargo?.length) {
      w.issueCommand(s, { type: 'move', ids: [hover.id], x: this.amphibState.landX, y: this.amphibState.landY });
    }
  }

  // 建筑序列 + 放置
  macro() {
    const w = this.world, s = this.side;
    const placing = w.sides[s].placing;
    if (placing) {
      if (!w.issueCommand(s, { type: 'placeNearBase' }) && this.bi > 0) this.bi--;
      return;
    }
    const yard = w.buildingsOf(s).find(b => b.type === 'yard');
    if (!yard || yard.queue.length) return;
    const biBefore = this.bi;
    const next = this.nextBuilding();
    if (next && !w.issueCommand(s, { type: 'produce', item: next }) && this.bi > biBefore) this.bi = biBefore;
  }

  // V130 智能电网调度（普通/困难 AI）：基地遇袭且低电时主动紧急减载保防御塔，补电富余后自动复电
  managePowerGrid() {
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    const w = this.world, s = this.side;
    const pwr = w.power?.[s];
    if (!pwr) return;
    const myBlds = w.buildingsOf(s);
    if (pwr.low) {
      const hasTurret = myBlds.some(b => b.weapon && !b.poweredOff);
      if (!hasTurret) return;
      const base = myBlds.find(b => b.type === 'yard') || myBlds[0];
      if (!base) return;
      const threatened = w.opponents(s, 'unit').some(u => Math.hypot(u.x - base.x, u.y - base.y) <= 18);
      if (threatened) w.issueCommand(s, { type: 'shedPower' });
      return;
    }
    if (pwr.supply - pwr.demand >= 20 && myBlds.some(b => b.poweredOff)) {
      w.issueCommand(s, { type: 'shedPower' });
    }
  }

  nextBuilding() {
    const w = this.world, s = this.side;
    const owned = w.buildingsOf(s).map(b => b.type);
    const isEasy = (this.diff.incomeMul ?? 1) < 0.8;
    const offlineDrain = w.buildingsOf(s).reduce((sum, b) => sum + (b.poweredOff ? -(BUILDINGS[b.type]?.power || 0) : 0), 0);
    const powerMargin = w.power[s] ? (w.power[s].supply - w.power[s].demand - offlineDrain) : 99;
    if (powerMargin < 30) {
      // V198: 低电缺口期间若资金不足 $1,200 核电，绝不强行卡等核电，优先建 $600 常规电厂破冰恢复电力
      const canAffordNPower = w.credits[s] >= BUILDINGS.npower.cost;
      const canNPower = !isEasy && owned.includes('radar') && w.hasPrereq(s, BUILDINGS.npower)
        && (canAffordNPower || (powerMargin >= 0 && owned.filter(x => x === 'power').length >= 4));
      return canNPower ? 'npower' : 'power';
    }
    if (this.riftRush) {
      const missing = ['refinery', 'barracks', 'factory', 'radar'].find(t => !owned.includes(t));
      if (missing) return missing;
      if (w.credits[s] < 2800) return null;
      if (!owned.includes('npower')) return 'npower';
    }
    while (!this.riftRush && this.bi < BUILD_ORDER.length) {
      const t = BUILD_ORDER[this.bi++];
      if (BUILDINGS[t].side && BUILDINGS[t].side !== w.sides[s].faction) continue;
      if ((t === 'laser' || t === 'sam' || t === 'railgun' || t === 'tesla' || t === 'prism_tower') && owned.filter(x => x === t).length >= 2) continue;
      if (t === 'refinery' && owned.includes('refinery')) continue;
      if (t === 'barracks' && owned.includes('barracks')) continue;
      if (t === 'factory' && owned.includes('factory')) continue;
      if (t === 'radar' && owned.includes('radar')) continue;
      return t;
    }
    // V64 核心命脉建筑受损后自动抢建恢复（避免矿厂/重工/雷达被偷掉后 AI 陷入经济或科技死锁）
    if (!owned.includes('refinery')) return 'refinery';
    if (!owned.includes('barracks')) return 'barracks';
    if (!owned.includes('factory')) return 'factory';
    if (!isEasy && !owned.includes('radar')) return 'radar';
    // V64 防空应急响应：侦测到敌方空中单位且雷达在线时，优先补齐最多 2 座防空导弹阵地
    if (!isEasy && owned.includes('radar') && owned.filter(x => x === 'sam').length < 2
      && w.opponents(s, 'unit').some(u => UNITS[u.type]?.fly)) {
      return 'sam';
    }
    if (isEasy) return owned.filter(x => x === 'laser').length < 2 ? 'laser' : null;
    if (w.credits[s] > 4500 && owned.filter(x => x === 'factory').length < 2) return 'factory';
    if (w.credits[s] > 3500 && owned.filter(x => x === 'barracks').length < 2) return 'barracks';
    const maxRef = owned.filter(x => x === 'yard').length >= 2 ? 3 : 2;
    if (w.credits[s] > 2600 && owned.filter(x => x === 'refinery').length < maxRef) return 'refinery';
    const defType = !this.blue && owned.includes('radar') ? 'tesla' : (this.blue && owned.includes('radar') ? 'prism_tower' : 'laser');
    if (this.world.credits[s] > 3000 && owned.filter(x => x === defType).length < 2) return defType;
    return null;
  }

  reinforceRift(factory, barracks) {
    const w = this.world, s = this.side;
    const order = item => w.issueCommand(s, { type: 'produce', item });
    if (factory && !factory.queue.length) {
      if (w.unitsOf(s).filter(u => u.type === 'harvester').length < 2) order('harvester');
      else if (order(this.armyCounter % 3 === 1 ? 'hunter' : this.blue ? 'cheetah' : 'tyrant')) this.armyCounter++;
    }
    if (!barracks || barracks.queue.length) return;
    const item = this.infantryCounter % 3 === 1 ? 'rifle' : 'rocket';
    if (!factory && w.credits[s] < BUILDINGS.factory.cost + UNITS[item].cost) return;
    if (order(item)) this.infantryCounter++;
  }

  // 部队生产：按指挥官性格配兵 + 阵营英雄登场 + 河谷图气垫突击艇 + 反驻防喷火/狙击手 + 残骸/据点工程兵
  produceArmy() {
    const w = this.world, s = this.side;
    const buildings = w.buildingsOf(s);
    const factory = buildings.find(b => b.type === 'factory');
    const barracks = buildings.find(b => b.type === 'barracks');
    const myUnits = w.unitsOf(s);
    if (!w.standardDuel) {
      if (myUnits.filter(unit => unit.weapon).length >= 42) {
        if (factory && !factory.queue.length && !myUnits.some(unit => unit.type === 'harvester')) {
          w.issueCommand(s, { type: 'produce', item: 'harvester' });
        }
        return;
      }
    }
    if (this.riftRush) return this.reinforceRift(factory, barracks);
    // V198: 若前置重工/核电被毁导致 savingUlt 失效，立即清除避免永久卡死步兵与常规生产
    if (this.savingUlt && (!factory || !UNITS[this.savingUlt] || !w.hasPrereq(s, UNITS[this.savingUlt]))) {
      this.savingUlt = null;
    }
    const hasRadar = buildings.some(b => b.type === 'radar');
    const hasNPower = buildings.some(b => b.type === 'npower');
    const savingTech = (!hasRadar || !hasNPower) && w.credits[s] < 2500;
    const isEasy = (this.diff.incomeMul ?? 1) < 0.8;

    // V198: 补足缺失矿车优先级高于 savingTech / savingUlt，防止矿车被偷后因攒科技或终极单位陷入经济死锁
    const refs = buildings.filter(b => b.type === 'refinery').length;
    const queuedHarvs = buildings.filter(b => b.type === 'factory')
      .reduce((n, b) => n + (b.queue || []).filter(q => q === 'harvester').length, 0);
    const harvs = myUnits.filter(u => u.type === 'harvester').length + queuedHarvs;
    if (factory && refs > 0 && harvs < refs && factory.queue.length < 2) {
      if (w.credits[s] >= UNITS.harvester.cost) {
        w.issueCommand(s, { type: 'produce', item: 'harvester' });
        return;
      }
      if (harvs === 0) return;
    }

    if (factory && factory.queue.length < 2 && !savingTech) {
      const hasWater = w.mapType === 'river' || w.mapType === 'arctic' || (w.bridges || []).some(b => b.broken);
      const wantHover = !isEasy && hasWater && (this.personality.preferAmphibious || (w.bridges || []).some(b => b.broken) || this.waveNo >= 1)
        && !myUnits.some(u => u.type === 'hovercraft') && !factory.queue.includes('hovercraft') && w.credits[s] >= 1200;
      let item;
      if (wantHover) item = 'hovercraft';
      else {
        const playerAir = w.opponents(s, 'unit').some(u => UNITS[u.type]?.fly);
        let cycle = this.personality.id === 'iron'
          ? ['tyrant', 'tyrant', 'tyrant', 'hunter', 'tyrant']
          : this.personality.id === 'guerrilla'
            ? ['tyrant', 'hunter', 'tyrant', 'hunter']
            : ['tyrant', 'tyrant', 'hunter', 'tyrant'];
        if (hasRadar) {
          cycle = this.personality.id === 'air'
            ? (this.blue ? ['ghost', 'reaper', 'hunter', 'reaper', 'cheetah'] : ['tyrant', 'hunter', 'mlrs', 'terror_drone', 'hunter'])
            : this.personality.id === 'tech'
              ? [...cycle, 'mlrs', 'mlrs', 'apoc']
              : this.personality.id === 'guerrilla' && !this.blue
                ? [...cycle, 'terror_drone', 'terror_drone', 'mlrs']
                : (!this.blue ? [...cycle, 'terror_drone', 'mlrs', 'mlrs'] : [...cycle, 'mlrs', 'mlrs']);
        }
        if (hasRadar && hasNPower) {
          if (this.personality.id === 'air') {
            cycle = this.blue
              ? ['reaper', 'gunship', 'ghost', 'reaper', 'hunter']
              : ['kirov', 'carrier', 'kirov', 'hunter', 'apoc'];
          } else if (this.diff.incomeMul > 1.2 || (!isEasy && this.personality.id === 'iron')) {
            cycle = [...cycle, 'apoc', 'kirov', 'apoc'];
          } else {
            cycle = [...cycle, 'apoc'];
          }
        }
        if (hasRadar && hasNPower && this.diff.incomeMul > 1.2) cycle = [...cycle, 'titan', 'carrier'];
        const docId = w.subFaction?.[s]?.id;
        if (docId === 'skyborne' && hasRadar) {
          cycle = hasNPower ? ['reaper', 'gunship', 'aurora', 'ghost', 'hunter'] : ['ghost', 'reaper', 'hunter', 'cheetah'];
        } else if (docId === 'prism_div' && hasRadar) {
          cycle = hasNPower ? ['prism', 'prism', 'mirage', 'cheetah', 'titan'] : ['prism', 'cheetah', 'mirage', 'hunter'];
        } else if (docId === 'aegis_armor' && hasRadar) {
          cycle = hasNPower ? ['titan', 'cheetah', 'titan', 'longsword', 'hunter'] : ['cheetah', 'cheetah', 'longsword', 'hunter'];
        } else if (docId === 'iron_tide' && hasRadar) {
          cycle = hasNPower ? ['apoc', 'tyrant', 'apoc', 'apoc', 'hunter'] : ['tyrant', 'tyrant', 'tyrant', 'hunter'];
        } else if (docId === 'scorched_nuke' && hasRadar) {
          cycle = hasNPower ? ['mlrs', 'kirov', 'apoc', 'mlrs', 'tyrant'] : ['mlrs', 'mlrs', 'tyrant', 'hunter'];
        } else if (docId === 'shadow_raider' && hasRadar) {
          cycle = hasNPower ? ['terror_drone', 'tyrant', 'mlrs', 'kirov', 'hunter'] : ['terror_drone', 'tyrant', 'hunter', 'mlrs'];
        }
        // 反空 / 反重甲动态适配在学说底池之后覆盖或注入，确保任何学说（含 prism_div/scorched_nuke）面对空军/重甲都能即时反制！
        if (playerAir) {
          if (docId && hasRadar) {
            const lead = cycle[0] || (this.blue ? 'cheetah' : 'tyrant');
            const heavy = cycle.find(u => ['titan', 'apoc', 'prism', 'gunship', 'kirov'].includes(u)) || lead;
            cycle = [lead, 'hunter', 'hunter', heavy, 'hunter'];
          } else {
            cycle = hasRadar && hasNPower ? ['tyrant', 'hunter', 'hunter', 'tyrant', 'apoc'] : ['tyrant', 'hunter', 'hunter', 'tyrant'];
          }
        } else if (!isEasy && hasRadar) {
          const foeHeavy = w.opponents(s, 'unit').filter(u => ['apoc', 'titan', 'tyrant', 'prism'].includes(u.type)).length;
          if (foeHeavy >= 3 && !docId) {
            cycle = hasNPower ? ['apoc', 'tyrant', 'apoc', 'mlrs'] : ['tyrant', 'mlrs', 'tyrant', 'hunter'];
          } else if (foeHeavy >= 3 && docId) {
            cycle = [...cycle, this.blue ? (hasNPower ? 'titan' : 'prism') : (hasNPower ? 'apoc' : 'mlrs')];
          }
        }
        item = cycle[this.armyCounter % cycle.length];
        if (this.blue && (!docId || !hasRadar)) item = ({ tyrant: 'cheetah', apoc: 'prism', kirov: 'reaper', carrier: 'gunship' })[item] ?? item;
        // 避免未建核电时被科技流 apoc/prism 阻塞
        if (!w.hasPrereq(s, UNITS[item])) item = this.blue ? 'cheetah' : 'tyrant';
        if (UNITS[item].cost >= 2400 && w.credits[s] < UNITS[item].cost) {
          this.savingUlt = item;
          return;
        }
        this.armyCounter++;
        this.savingUlt = null;
      }
      w.issueCommand(s, { type: 'produce', item });
    }
    if (this.savingUlt) {
      if (w.credits[s] >= UNITS[this.savingUlt].cost) this.savingUlt = null;
      else return;
    }

    // 阵营史诗英雄招募（雷达上线后普通/困难 AI 主动派出本阵营专属英雄，触发史诗对决！）
    if (!isEasy && hasRadar && barracks && !barracks.queue.length) {
      const heroType = this.blue ? 'vanguard' : 'volkov';
      const hasHero = w.hasUnitTypeAnywhere(s, heroType);
      if (!hasHero && w.credits[s] >= this.personality.heroMinCredits) {
        if (w.issueCommand(s, { type: 'produce', item: heroType })) {
          this.emitRivalComms(
            this.blue ? '敌方史诗英雄 · 光棱指挥官入场' : '敌方史诗英雄 · 沃尔科夫入场',
            this.blue ? 'HOSTILE HERO · PRISM COMMANDER' : 'HOSTILE HERO · CMDR. VOLKOV',
            this.blue
              ? '“把林澈调往一线！用聚焦光棱阵列把他们的阵型撕碎！”'
              : '“沃尔科夫已经披挂高压磁暴装甲踏上战场——准备迎接雷霆洗礼吧！”',
            this.blue
              ? '"Deploy our Prism Commander to the front—shatter their armor formation!"'
              : '"Volkov is stepping onto the field in heavy Tesla armor—brace for the storm!"',
          );
          return;
        }
      }
    }

    const infEvery = isEasy ? 4 : 2;
    if (barracks && barracks.queue.length < 1 && !savingTech && this.decisionN % infEvery === 0) {
      const foeGarrisoned = [...w.entities.values()].some(b => b.type === 'bunker_civ' && !b.dead && w.hostile(s, b.side) && b.garrison?.length);
      const myFlamers = myUnits.filter(u => u.type === 'flamer').length;
      const mySnipers = myUnits.filter(u => u.type === 'sniper').length;
      const docId = w.subFaction?.[s]?.id;
      let infItem = this.armyCounter % 5 === 0 ? 'rocket' : 'rifle';
      if (foeGarrisoned && myFlamers < 2) infItem = 'flamer';
      else if (docId === 'scorched_nuke' && myFlamers < 3 && this.decisionN % 4 === 0) infItem = 'flamer';
      else if (docId === 'shadow_raider' && hasRadar && mySnipers < 3 && this.decisionN % 5 === 0) infItem = this.blue ? 'sniper' : 'tesla_trooper';
      else if (!this.blue && !isEasy && factory && this.decisionN % 4 === 0 && myUnits.filter(u => u.type === 'tesla_trooper').length < 4) infItem = 'tesla_trooper';
      else if (!isEasy && hasRadar && (foeGarrisoned || this.personality.id === 'tech') && mySnipers < 2 && this.decisionN % 8 === 0) infItem = this.blue ? 'sniper' : 'tesla_trooper';
      else if (!isEasy && this.personality.id === 'guerrilla' && myFlamers < 2 && this.decisionN % 6 === 0) infItem = 'flamer';
      w.issueCommand(s, { type: 'produce', item: infItem });
    }
    const wantOutpost = this.neutralOutposts().length > 0 || (!isEasy && this.nearbyWreck() != null);
    if (wantOutpost && barracks && !barracks.queue.length
      && !myUnits.some(u => UNITS[u.type]?.capture)) {
      w.issueCommand(s, { type: 'produce', item: 'engineer' });
    }
  }

  nearbyWreck() {
    const base = this.world.buildingsOf(this.side)[0];
    if (!base || !this.world.wrecks?.length) return null;
    return this.world.wrecks
      .filter(wk => wk.value >= 180 && Math.hypot(wk.x - base.x, wk.y - base.y) <= 24)
      .sort((a, b) => b.value - a.value)[0] || null;
  }

  neutralOutposts() {
    return [...this.world.entities.values()].filter(entity => {
      if (entity.dead || entity.kind !== 'building') return false;
      if (entity.type === 'bridge_hut') {
        const br = this.world.bridges?.[entity.bridgeId];
        return !!(br && br.destructible && br.broken);
      }
      if (entity.type !== 'outpost' && entity.type !== 'derrick' && entity.type !== 'uplink' && entity.type !== 'hospital') return false;
      return !this.world.allied(entity.side, this.side) && (entity.side === 'neutral' || entity.hp < entity.maxHp / 2);
    });
  }

  // 派遣空闲工程师占领中立设施/修断桥；普通/困难难度还会伺机劫持瘫痪重甲、基地前沿布雷、打捞残骸与抢修核心受损建筑/重甲！
  tryCapture() {
    const w = this.world, s = this.side;
    const targets = this.neutralOutposts();
    const engs = w.unitsOf(s).filter(u => UNITS[u.type]?.capture
      && u.order?.type !== 'capture' && u.order?.type !== 'hijack' && u.order?.type !== 'fieldRepair');
    if (!engs.length) return;
    if (targets.length) {
      for (const u of engs) {
        const tgt = targets
          .map(b => ({ b, d: Math.hypot(b.x - u.x, b.y - u.y) }))
          .sort((a, c) => a.d - c.d)[0]?.b;
        if (tgt) w.issueCommand(s, { type: 'capture', ids: [u.id], targetId: tgt.id });
      }
      return;
    }
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    // V64 伺机劫车：普通/困难 AI 工程师发现 14 格内有瘫痪或残血的高价值敌方重型载具时主动冲锋劫车！
    const hijackTargets = w.opponents(s, 'unit').filter(f =>
      (UNITS[f.type]?.cost || 0) >= 1100 && canHijackTarget(w, s, f));
    if (hijackTargets.length) {
      for (const u of engs) {
        if (u.path) continue;
        const pick = hijackTargets
          .filter(f => Math.hypot(f.x - u.x, f.y - u.y) <= 14)
          .sort((a, b) => (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0)
            || Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (pick) {
          w.issueCommand(s, { type: 'hijack', ids: [u.id], targetId: pick.id });
          return;
        }
      }
    }
    // V145+V191 工程师排雷反制：使用纯仿真确定性侦测 isMineDetectedBySide（不读本地 world.fog / replaying，杜绝回放与联机失步）
    const seenEnemyMines = (w.mines || []).filter(m => w.hostile(s, m.side) && isMineDetectedBySide(w, m, s));
    if (seenEnemyMines.length) {
      for (const u of engs) {
        if (u.path) continue;
        const nearMine = seenEnemyMines
          .filter(m => Math.hypot(m.x - u.x, m.y - u.y) <= 18)
          .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (nearMine) {
          w.issueCommand(s, { type: 'move', ids: [u.id], x: nearMine.x, y: nearMine.y });
          return;
        }
      }
    }
    // PR #32 普通/困难 AI 空闲工程师在己方基地前沿顺手布设反装甲潜伏地雷（单方限 ≤6 枚）
    const ownMines = (w.mines || []).filter(m => m.side === s).length;
    if (ownMines < 6 && w.credits[s] >= 1400) {
      const baseBld = w.buildingsOf(s)[0];
      const mineEng = baseBld && engs.find(u => !u.path && !(u.mineCd > 0) && Math.hypot(u.x - baseBld.x, u.y - baseBld.y) <= 18);
      if (mineEng) w.issueCommand(s, { type: 'deploy', ids: [mineEng.id] });
    }
    if (w.wrecks?.length) {
      for (const u of engs) {
        if (u.path) continue;
        const wk = w.wrecks
          .filter(rec => rec.value >= 180 && Math.hypot(rec.x - u.x, rec.y - u.y) <= 22)
          .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (wk) {
          w.issueCommand(s, { type: 'move', ids: [u.id], x: wk.x, y: wk.y });
          return;
        }
      }
    }
    // V64 战地抢修：无据点/劫车/残骸任务时，空闲工程师主动抢修 16 格内受损核心建筑或重型/老兵载具
    const hurtCore = w.buildingsOf(s).filter(b =>
      ['yard', 'factory', 'npower', 'radar', 'refinery'].includes(b.type) && b.hp < b.maxHp * 0.72);
    const hurtVeh = w.unitsOf(s).filter(v =>
      !v.dead && !UNITS[v.type]?.inf && !UNITS[v.type]?.fly
      && ((UNITS[v.type]?.cost || 0) >= 1100 || (v.level || 0) >= 1) && v.hp < v.maxHp * 0.62);
    const repairPool = [...hurtCore, ...hurtVeh];
    if (repairPool.length) {
      for (const u of engs) {
        if (u.path) continue;
        const tgt = repairPool
          .filter(t => Math.hypot(t.x - u.x, t.y - u.y) <= 16)
          .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp) || a.id - b.id)[0];
        if (tgt) {
          w.issueCommand(s, { type: 'fieldRepair', ids: [u.id], targetId: tgt.id });
          return;
        }
      }
    }
  }

  targetBase() {
    const world = this.world;
    const origin = world.buildingsOf(this.side)[0] ?? world.unitsOf(this.side)[0];
    if (!origin) return null;
    return pickPriorityAssaultTarget(world, this.side, origin, this.diff.incomeMul ?? 1);
  }

  // V64 超武集群价值寻优：按杀伤半径评估敌方建筑群 + 重甲集群总价值并规避误伤友军（简单难度保持直瞄主基地）
  pickSuperTarget() {
    const w = this.world, s = this.side;
    if ((this.diff.incomeMul ?? 1) < 0.8) return this.targetBase();
    const foesB = w.opponents(s, 'building').filter(b => b.type !== 'bunker_civ' && b.type !== 'bridge_hut');
    const foesU = w.opponents(s, 'unit').filter(u => !UNITS[u.type]?.fly);
    const friends = w.unitsOf(s).concat(w.buildingsOf(s));
    const r = ECON.super.radius + 0.6;
    const bVal = { yard: 1800, npower: 1500, factory: 1350, radar: 1200, refinery: 1100, barracks: 850, railgun: 950, prism_tower: 980, tesla: 950, laser: 700, sam: 650 };
    const candidates = [...foesB];
    for (let i = 0; i < foesU.length; i += 2) {
      if ((UNITS[foesU[i].type]?.cost || 0) >= 600) candidates.push(foesU[i]);
    }
    let best = null, bestScore = -Infinity;
    for (const c of candidates) {
      let score = 0;
      for (const b of foesB) {
        if (Math.hypot(b.x - c.x, b.y - c.y) <= r) score += bVal[b.type] ?? 500;
      }
      for (const u of foesU) {
        if (Math.hypot(u.x - c.x, u.y - c.y) <= r) {
          const baseCost = UNITS[u.type]?.cost || 300;
          score += baseCost * ((u.level || 0) >= 1 ? 1.3 : 1.0);
        }
      }
      for (const f of friends) {
        if (Math.hypot(f.x - c.x, f.y - c.y) <= r) {
          const fCost = f.kind === 'building' ? (BUILDINGS[f.type]?.cost || 600) : (UNITS[f.type]?.cost || 400);
          score -= fCost * 1.5;
        }
      }
      if (score > bestScore || (score === bestScore && best && c.id < best.id)) {
        bestScore = score;
        best = c;
      }
    }
    return best ?? this.targetBase();
  }

  fireSuper() {
    const w = this.world, s = this.side;
    if (!w.upgrades[s].owned.has('super') || (w.superCd[s] ?? 0) > 0) return;
    const t = this.pickSuperTarget();
    if (!t) return;
    w.issueCommand(s, { type: 'superstrike', x: t.x + (w.rng() - 0.5) * 1.2, y: t.y + (w.rng() - 0.5) * 1.2 });
  }

  // 科技研发：按指挥官性格与难度执行专属科研顺序
  research() {
    const w = this.world, s = this.side;
    const radar = w.buildingsOf(s).find(b => b.type === 'radar');
    if (!radar || radar.queue.length) return;
    const owned = w.upgrades[s].owned;
    const order = this.diff.incomeMul > 1.2
      ? [...this.personality.researchOrder, this.blue ? 'lens' : 'overload']
      : (this.diff.incomeMul < 0.8 ? ['mining', 'ap'] : this.personality.researchOrder.slice(0, 3));
    for (const id of order) {
      if (owned.has(id)) continue;
      if (id === 'super' && w.noSuperweapons) continue;
      const up = UPGRADES[id];
      if (!up || !w.hasPrereq(s, up)) continue;
      const chk = w.canProduce(s, id);
      if (!chk.ok && !chk.insufficientFunds) continue;
      if (w.credits[s] > up.cost + 700) {
        w.issueCommand(s, { type: 'produce', item: id });
      }
      return;
    }
  }

  // 进攻波次：攒够一拨、间隔冷却过后就 A 过去（排除两栖偷袭载具、固守与警戒守军）
  launchWaves() {
    const w = this.world, s = this.side;
    const { waveBase, waveStep, maxWave, extraWave } = this.diff;
    const mobilize = !w.standardDuel && !w.rift && this.waveNo > 0;
    const extra = this.waveCd > 0;
    if (extra) {
      this.waveCd -= DECISION_INTERVAL;
      if (mobilize) {
        if (w.tickCount - this.lastWaveTick < 900) return;
      } else if (!extraWave || !this.waveNo || this.waveCd <= extraWave.gap || w.tickCount - this.lastWaveTick < extraWave.gap) return;
    }
    const army = w.unitsOf(s).filter(u => u.weapon && u.type !== 'falcon' && u.type !== 'hovercraft' && !u.path
      && u.order?.type !== 'attackmove' && u.order?.type !== 'attack'
      && u.order?.type !== 'garrison' && u.order?.type !== 'embark'
      && u.order?.type !== 'hold' && u.order?.type !== 'guard');
    if (!army.length || (extra && army.length < (mobilize ? 14 : extraWave.minIdle))) return;
    const required = extra ? maxWave : Math.min(waveBase + this.waveNo * waveStep, maxWave);
    const buildings = w.buildingsOf(s);
    const canReinforce = w.standardDuel ? buildings.length > 0 : buildings.some(base => ['yard', 'factory', 'barracks'].includes(base.type));
    if (army.length < required && canReinforce && !(extra && mobilize)) return;
    const size = mobilize ? Math.min(32, army.length) : Math.min(army.length, required);
    const yard = this.targetBase();
    if (!yard) return;
    const wave = army.slice(0, size);
    w.issueCommand(s, { type: 'attackmove', ids: wave.map(unit => unit.id), x: yard.x, y: yard.y });
    this.lastWaveTick = w.tickCount;
    if (extra && !mobilize) this.waveCd = Math.max(extraWave.gap, this.waveCd - extraWave.advance);
    else {
      this.waveNo++;
      this.waveCd = this.diff.waveGap * this.waveMul;
    }
    if (!w.observing && w.hostile(w.localSide, s) && w.allied(w.localSide, yard.side)) {
      w.lastEnemyWaveTick = w.tickCount;
      w.lastWaveX = wave.reduce((sum, unit) => sum + unit.x, 0) / size;
      w.lastWaveY = wave.reduce((sum, unit) => sum + unit.y, 0) / size;
    }
  }

  // 基地防守：扫描所有己方主基地/分矿核心警戒圈，精准筛选可对空/非撤修/非充能/非登陆艇守军回防拦截
  defendBase() {
    if (this.defendCd > 0) { this.defendCd -= DECISION_INTERVAL; return; }
    const w = this.world, s = this.side;
    const myBlds = w.buildingsOf(s);
    if (!myBlds.length) return;
    const keyHubs = myBlds.filter(b => b.type === 'yard' || b.type === 'refinery');
    const hubs = keyHubs.length ? keyHubs : [myBlds[0]];

    let threat = null;
    let threatAnchor = hubs[0];
    let threatIsAir = false;
    for (const hub of hubs) {
      const a = w.alerts.find(al => al.side === s && al.ttl > 30 && Math.hypot(al.x - hub.x, al.y - hub.y) <= 18);
      if (a) {
        threat = a;
        threatAnchor = hub;
        const nearFoes = w.opponents(s, 'unit').filter(u => Math.hypot(u.x - a.x, u.y - a.y) <= 6);
        if (nearFoes.length > 0 && nearFoes.every(u => UNITS[u.type]?.fly)) threatIsAir = true;
        break;
      }
    }
    if (!threat && (this.diff.incomeMul ?? 1) >= 0.85) {
      let bestIntruder = null, bestD = Infinity, bestHub = hubs[0];
      for (const hub of hubs) {
        for (const u of w.opponents(s, 'unit')) {
          const d = Math.hypot(u.x - hub.x, u.y - hub.y);
          if (d <= 15 && d < bestD) {
            bestD = d;
            bestIntruder = u;
            bestHub = hub;
          }
        }
      }
      if (bestIntruder) {
        threat = { x: bestIntruder.x, y: bestIntruder.y };
        threatAnchor = bestHub;
        threatIsAir = !!UNITS[bestIntruder.type]?.fly;
      }
    }
    if (!threat) return;

    const coils = myBlds.filter(b => b.type === 'tesla');
    const defenders = w.unitsOf(s).filter(u => {
      if (!u.weapon || u.type === 'harvester' || u.type === 'hovercraft') return false;
      if (u.order?.reverse || u.order?.type === 'garrison' || u.order?.type === 'embark') return false;
      // 保护正在为磁暴线圈超频供电的磁暴步兵不被拉走
      if (u.type === 'tesla_trooper' && coils.some(c => Math.hypot(u.x - c.x, u.y - c.y) <= 3.0)) return false;
      if (threatIsAir && !canTargetLayer(WEAPONS[u.weapon], true)) return false;
      return (!u.path && u.order?.type !== 'attackmove' && u.order?.type !== 'attack')
        || Math.hypot(u.x - threatAnchor.x, u.y - threatAnchor.y) <= 14;
    }).slice(0, 10);
    if (!defenders.length) return;
    w.issueCommand(s, { type: 'attackmove', ids: defenders.map(u => u.id), x: threat.x, y: threat.y });
    this.defendCd = 90;
  }

  // V245 普通/困难 AI 紧急防空拦截：敌方基洛夫/空天航母/炮艇逼近基地时，立即令在线防空塔锁定并派防空机动部队直追拦截（简单 AI 保持宽容）
  scrambleAirDefense() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    if ((this.aaScrambleCd ?? 0) > 0) { this.aaScrambleCd -= DECISION_INTERVAL; return; }
    const w = this.world, s = this.side;
    const myBlds = w.buildingsOf(s);
    if (!myBlds.length) return;
    const keyHubs = myBlds.filter(b => b.type === 'yard' || b.type === 'refinery' || b.type === 'npower');
    const hubs = keyHubs.length ? keyHubs : [myBlds[0]];
    const airFoe = pickPriorityAirThreat(w, s, hubs, 22);
    if (!airFoe) return;

    const lowPwr = !!w.power?.[s]?.low;
    const aaTurrets = myBlds.filter(b =>
      !b.dead && b.weapon && canTargetLayer(WEAPONS[b.weapon], true)
      && !b.poweredOff && !(b.stun > 0) && (!lowPwr || b.overcharged > 0)
      && Math.hypot(b.x - airFoe.x, b.y - airFoe.y) <= (WEAPONS[b.weapon].range || 9) + 3.5);
    if (aaTurrets.length) {
      w.issueCommand(s, { type: 'turretFocus', ids: aaTurrets.map(b => b.id), targetId: airFoe.id });
    }
    const mobileAA = w.unitsOf(s)
      .filter(u => !u.dead && u.weapon && canTargetLayer(WEAPONS[u.weapon], true)
        && u.type !== 'harvester' && u.type !== 'hovercraft' && !u.order?.reverse
        && (u.targetId !== airFoe.id)
        && ((!u.order || u.order.type === 'idle' || u.order.type === 'attackmove') || Math.hypot(u.x - airFoe.x, u.y - airFoe.y) <= 18))
      .sort((a, b) => Math.hypot(a.x - airFoe.x, a.y - airFoe.y) - Math.hypot(b.x - airFoe.x, b.y - airFoe.y) || (a.id - b.id))
      .slice(0, 5);
    if (mobileAA.length) {
      w.issueCommand(s, { type: 'attack', ids: mobileAA.map(u => u.id), targetId: airFoe.id });
    }
    if (aaTurrets.length || mobileAA.length) this.aaScrambleCd = 45;
  }

  // V253 普通/困难 AI 战地装甲废料吞噬：激战结束后派遣近距空闲战车顺路拾取 8 格内残骸完成 Scrap Lv1/Lv2 改装与回血（100% 确定性）
  scavengeCombatWrecks() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    if ((this.scrapScavengeCd ?? 0) > 0) { this.scrapScavengeCd -= DECISION_INTERVAL; return; }
    const pick = pickCombatScrapWreck(this.world, this.side, 8.0);
    if (!pick) return;
    if (this.world.issueCommand(this.side, { type: 'move', ids: [pick.unit.id], x: pick.wreck.x, y: pick.wreck.y })) {
      this.scrapScavengeCd = 36;
    }
  }

  // V260 普通/困难 AI 熔甲破防引爆集火：遇到满层/多层熔甲敌方重甲时，优先调度射程内精准火力集中点杀触发 Armor Shatter（简单 AI 禁用）
  focusShreddedTargets() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    if ((this.shatterFocusCd ?? 0) > 0) { this.shatterFocusCd -= DECISION_INTERVAL; return; }
    const plan = pickShatterFocusTarget(this.world, this.side, 13);
    if (!plan) return;
    if (this.world.issueCommand(this.side, { type: 'attack', ids: plan.attackers.map(u => u.id), targetId: plan.target.id })) {
      this.shatterFocusCd = 30;
    }
  }
}
