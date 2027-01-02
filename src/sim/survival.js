// PR #19 + PR #22 无尽波次肉鸽生存模式引擎（纯模拟层，零 DOM，100% 确定性 —— 全程仅用 world.rng()）
// 18 张肉鸽强化卡（8 项战术强化 + 10 项 4 大流派质变 Build 核心词条）：连锁光棱 / 焦土爆破 / 机械蜂群 / 轨道终局

import { BUILDINGS, T, TICK_RATE, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { addSurge, offerTacticalChoice, registerChoiceHandler } from './rewards.js';
import { hasDailyMutator } from './daily.js';
import { applyDamage } from './combat.js';

export const SURVIVAL_PERKS = [
  // 8 项经典战术强化（可叠层 / 爆发救急）
  { id: 'perk_fire', tag: '火力超载', name: '穿甲超载 +18%', desc: '全军永久火力 +18%（可无限叠加）', tone: 'amber', build: 'pyro' },
  { id: 'perk_armor', tag: '纳米装甲', name: '复合减伤 +15%', desc: '全军与建筑永久减伤 15%，并急救全员 35% 耐久', tone: 'cyan', build: 'chain' },
  { id: 'perk_turret', tag: '堡垒空投', name: '双联防御塔空投', desc: '基地前沿自动落成 2 座防御塔（激光 + 电磁/磁暴）并补 $400', tone: 'cyan', build: 'chain' },
  { id: 'perk_ace', tag: '王牌增援', name: '空降老兵旗舰', desc: '轨道空投 1 台老兵泰坦机甲（蓝）/ 天启重坦（红）驰援基地', tone: 'gold', build: 'orbital' },
  { id: 'perk_econ', tag: '军工补给', name: '星际军费 +$1,400', desc: '立即获得 $1,400 军费，且采矿效率永久 +25%', tone: 'gold', build: 'orbital' },
  { id: 'perk_speed', tag: '涡轮增压', name: '机动 +18% · 减冷', desc: '全军永久机动 +18%，所有指挥官技能与超武冷却锐减 50%', tone: 'cyan', build: 'swarm' },
  { id: 'perk_repair', tag: '全军大修', name: '基地全体满血', desc: '全体建筑与部队恢复 100% 耐久与护盾，额外补发 $500', tone: 'gold', build: 'swarm' },
  { id: 'perk_super', tag: '超武直通', name: '轨道打击解禁', desc: '立即解锁超级武器并将当前冷却压至 10 秒内就绪', tone: 'amber', build: 'orbital', unique: true },

  // 10 项 PR #22 质变流派 Build 核心词条（产生肉眼可见的清屏化学反应！）
  { id: 'perk_prism_chain', core: true, unique: true, build: 'chain', tag: '★ 质变 · 连锁流', name: '全军光棱折射链', desc: '所有激光/粒子/光棱武器获得 +2 链式折射跳跃，清场成片连锁！', tone: 'gold' },
  { id: 'perk_tesla_emp', core: true, unique: true, build: 'chain', tag: '★ 质变 · 连锁流', name: '高压电磁过载塔', desc: '所有己方防御塔伤害 +35%，且每次命中附带 0.8s 电磁瘫痪！', tone: 'gold' },
  { id: 'perk_napalm', core: true, unique: true, build: 'pyro', tag: '★ 质变 · 焦土流', name: '焦土铝热燃烧弹', desc: '重型坦克与火炮炮弹落地留 4.5s 烈焰火海，持续焚烧途经敌军！', tone: 'amber' },
  { id: 'perk_shrapnel', core: true, unique: true, build: 'pyro', tag: '★ 质变 · 焦土流', name: '殉爆弹片连锁', desc: '任意敌军阵亡时剧烈殉爆，对周围 2.4 格敌军造成 45 点连锁伤害！', tone: 'amber' },
  { id: 'perk_vampiric', core: true, unique: true, build: 'pyro', tag: '★ 质变 · 血战流', name: '战地纳米吸能', desc: '己方作战单位将造成伤害的 18% 转化为自身耐久（泰坦同步回盾）！', tone: 'amber' },
  { id: 'perk_drone_hatch', core: true, unique: true, build: 'swarm', tag: '★ 质变 · 蜂群流', name: '残骸蜂群孵化', desc: '每击杀 3 名敌人或损失己方载具，自动空投 1 架幽灵/死神无人机参战！', tone: 'cyan' },
  { id: 'perk_auto_reinforce', core: true, unique: true, build: 'swarm', tag: '★ 质变 · 蜂群流', name: '轨道常备装甲连', desc: '此后每一波来袭时，自动空投 2 台老兵主力战车驰援防线！', tone: 'cyan' },
  { id: 'perk_overclock_wave', core: true, unique: true, build: 'swarm', tag: '★ 质变 · 狂热流', name: '狂热永动反应堆', desc: '每次击杀额外 +8 战术狂热充能，并使全军超频状态延长 0.4s！', tone: 'cyan' },
  { id: 'perk_bounty_hunter', core: true, unique: true, build: 'orbital', tag: '★ 质变 · 赏金流', name: '战区赏金猎人', desc: '每击杀 1 个敌人掉落 +$45 军费（Boss 击杀暴涨 +$400）！', tone: 'gold' },
  { id: 'perk_orbital_barrage', core: true, unique: true, build: 'orbital', tag: '★ 质变 · 轨道流', name: '轨道轰炸协奏', desc: '超武冷却永久 -45%，且每波刷出时自动呼叫离子/核爆先手轰炸敌先锋！', tone: 'gold' },
];

export const SURVIVAL_PERK_MAP = Object.fromEntries(SURVIVAL_PERKS.map(p => [p.id, p]));

// P1 无尽生存 4 大流派 2件套 / 4件套真实进化协同（盘活原先死代码的 build 标签）
export const SURVIVAL_SETS = {
  pyro: {
    id: 'pyro', icon: '🔥', tone: 'amber',
    nameZh: '焦土爆破', nameEn: 'Scorched Pyro',
    t2Zh: '重炮/导弹/火焰 +15% · 燃烧与弹片范围 +25%',
    t2En: 'Heavy/Missile/Flame +15% · Napalm & Shrapnel radius +25%',
    t4Zh: '炼狱超新星：每 3 杀引爆烈焰火海 + 全军 +8% 吸血',
    t4En: 'Inferno Nova: Incendiary pool every 3 kills + 8% army leech',
  },
  chain: {
    id: 'chain', icon: '⚡', tone: 'cyan',
    nameZh: '连锁光棱', nameEn: 'Prism Chain',
    t2Zh: '能量链式折射 +1 · 防御建筑耐久 +15% 并急救',
    t2En: '+1 Energy chain bounce · Defenses +15% max HP & repaired',
    t4Zh: '电容奇点：防御塔火力 +20% · 能量攻击叠加熔甲破防',
    t4En: 'Capacitor Singularity: Turrets +20% fire · Energy applies Armor Shred',
  },
  swarm: {
    id: 'swarm', icon: '🐝', tone: 'cyan',
    nameZh: '机械蜂群', nameEn: 'Mech Swarm',
    t2Zh: '全军机动 +12% · 无人机孵化阈值 3 杀→2 杀',
    t2En: 'Army speed +12% · Drone hatch threshold 3 -> 2 kills',
    t4Zh: '蜂巢主宰：每波额外空降老兵战车 + 无人机耐久 +35%',
    t4En: 'Hive Overmind: +1 Veteran drop per wave · Drones +35% HP',
  },
  orbital: {
    id: 'orbital', icon: '🛰', tone: 'gold',
    nameZh: '轨道终局', nameEn: 'Orbital Endgame',
    t2Zh: '技能与超武冷却 -20% · 全军击杀额外 +$15 赏金',
    t2En: 'Powers & Superweapon CD -20% · +$15 bonus kill bounty',
    t4Zh: '天基制霸：每清一波追加 +$600 轨道分红与 +20% 狂热充能',
    t4En: 'Skyfire Supremacy: +$600 orbital dividend & +20% Surge every wave',
  },
};

export const SURVIVAL_MILESTONES = [5, 10, 15];

export function computeSurvivalSets(perks = []) {
  const counts = { pyro: 0, chain: 0, swarm: 0, orbital: 0 };
  for (const id of perks) {
    const b = SURVIVAL_PERK_MAP[id]?.build;
    if (b && counts[b] !== undefined) counts[b]++;
  }
  return Object.keys(SURVIVAL_SETS).map(id => ({
    id,
    count: counts[id],
    tier: counts[id] >= 4 ? 2 : counts[id] >= 2 ? 1 : 0,
  }));
}

function syncSurvivalSetBonuses(world, side) {
  const mods = ensureSurvivalMods(world);
  const sets = computeSurvivalSets(world.survivalState?.perks || []);
  const yard = world.buildingsOf(side)[0];
  const ax = yard ? yard.x + 2 : 22, ay = yard ? yard.y - 2 : 74;
  const up = world.upgrades[side];

  for (const s of sets) {
    const key = `${s.id}Set`;
    const prev = mods[key] || 0;
    if (s.tier <= prev) continue;
    mods[key] = s.tier;
    const def = SURVIVAL_SETS[s.id];
    if (s.id === 'chain') {
      if (prev < 1 && s.tier >= 1) {
        mods.prismChain += 1;
        for (const b of world.buildingsOf(side)) {
          if (b.weapon) {
            b.maxHp = Math.round(b.maxHp * 1.15);
            b.hp = Math.min(b.maxHp, b.hp + Math.round(b.maxHp * 0.35));
          }
        }
      }
      if (prev < 2 && s.tier >= 2) {
        world.turretDmgMul = world.turretDmgMul || {};
        world.turretDmgMul[side] = +((world.turretDmgMul[side] || 1) * 1.2).toFixed(3);
      }
    } else if (s.id === 'swarm') {
      if (prev < 1 && s.tier >= 1 && up) {
        up.speed = +(up.speed * 1.12).toFixed(3);
      }
      if (prev < 2 && s.tier >= 2) {
        for (const u of world.unitsOf(side)) {
          if (u.type === 'ghost' || u.type === 'reaper' || u.type === 'terror_drone') {
            u.maxHp = Math.round(u.maxHp * 1.35);
            u.hp = Math.min(u.maxHp, Math.round(u.hp * 1.35));
          }
        }
      }
    } else if (s.id === 'orbital') {
      if (prev < 1 && s.tier >= 1) {
        world.cdMul = world.cdMul || {};
        world.cdMul[side] = +((world.cdMul[side] ?? 1) * 0.8).toFixed(3);
        if (world.superCd?.[side] > 0) world.superCd[side] = Math.floor(world.superCd[side] * 0.8);
      }
      if (prev < 2 && s.tier >= 2) {
        world.credits[side] += 600;
        addSurge(world, 25, ax, ay, side);
      }
    }
    const pieceLabel = s.tier >= 2 ? '4/4 终极共鸣' : '2/4 套装激活';
    const pieceLabelEn = s.tier >= 2 ? '4/4 SYNERGY MAX' : '2/4 SET ACTIVE';
    world.fx.push({ type: 'text', text: `${def.icon} ${def.nameZh} ${pieceLabel}!`, color: '#ffe066', x: ax, y: ay - 1.5, ttl: 95, max: 95 });
    world.events.push({
      type: 'dramaBanner',
      level: 'gold',
      title: `${def.icon} 流派套装进化 · ${def.nameZh} (${pieceLabel})`,
      titleEn: `${def.icon} ARCHETYPE EVOLUTION · ${def.nameEn} (${pieceLabelEn})`,
      sub: s.tier >= 2 ? def.t4Zh : def.t2Zh,
      subEn: s.tier >= 2 ? def.t4En : def.t2En,
    });
  }
  if (world.survivalState) world.survivalState.sets = sets;
  return sets;
}

const PREP_FIRST_TICKS = 15 * TICK_RATE;
const PREP_BETWEEN_TICKS = 14 * TICK_RATE;
const EARLY_CALL_BONUS = 250;

export const SURVIVAL_DIFF_CONFIG = Object.freeze({
  easy:   Object.freeze({ hpMul: 0.80, dmgMul: 0.82, prepDeltaTicks: 4 * TICK_RATE,  startCredits: 7000, scoreMul: 0.85 }),
  normal: Object.freeze({ hpMul: 1.00, dmgMul: 1.00, prepDeltaTicks: 0,              startCredits: 6000, scoreMul: 1.00 }),
  hard:   Object.freeze({ hpMul: 1.22, dmgMul: 1.18, prepDeltaTicks: -3 * TICK_RATE, startCredits: 6000, scoreMul: 1.25 }),
});

// V227: 无尽生存波次阵容确定性纯构造器与下波威胁情报汇总器（供 SurvivalDirector 与准备期 HUD 共享单一真相源）
export function buildSurvivalWaveRoster(waveNo) {
  const n = Math.max(1, waveNo | 0);
  const isBoss = n % 3 === 0;
  const scale = 1 + Math.max(0, n - 1) * 0.25;
  const roster = [];
  const pushN = (type, count) => { for (let i = 0; i < count; i++) roster.push(type); };

  if (n === 1) {
    pushN('rifle', 4); pushN('rocket', 2); pushN('cheetah', 2);
  } else if (n === 2) {
    pushN('rifle', 4); pushN('rocket', 3); pushN('tyrant', 2); pushN('hunter', 2);
  } else if (n === 3) {
    pushN('tyrant', 3); pushN('mlrs', 1); pushN('rocket', 3); pushN('apoc', 1);
  } else if (n === 4) {
    pushN('prism', 2); pushN('hunter', 3); pushN('ghost', 2); pushN('tyrant', 2);
  } else if (n === 5) {
    pushN('mirage', 2); pushN('sniper', 2); pushN('tyrant', 3); pushN('mlrs', 2); pushN('reaper', 2);
  } else if (n === 6) {
    pushN('kirov', 1); pushN('apoc', 2); pushN('tyrant', 3); pushN('hunter', 3);
  } else {
    // P1-B: Wave 7+ 周期性主题特种波次（铁甲重炮 / 空天舰队 / 暗影奇袭 / 合成总攻），告别重复模板
    const theme = n % 4;
    if (theme === 1) { // 铁甲重炮波
      pushN('tyrant', Math.min(7, Math.round(2 + scale * 0.9)));
      pushN('mlrs', Math.min(5, 2 + Math.floor(n / 3)));
      pushN('flamer', Math.min(4, Math.floor(n / 3)));
      pushN('hunter', Math.min(4, 2 + Math.floor(n / 4)));
    } else if (theme === 2) { // 空天蜂群波
      pushN('reaper', Math.min(6, 2 + Math.floor(n / 2)));
      pushN('ghost', Math.min(5, 2 + Math.floor(n / 3)));
      pushN('kirov', Math.min(2, Math.floor(n / 4)));
      pushN('hunter', Math.min(4, 2 + Math.floor(n / 3)));
      pushN('tyrant', Math.min(5, Math.round(1.5 + scale * 0.6)));
    } else if (theme === 3) { // 暗影光学奇袭波
      pushN('mirage', Math.min(5, 2 + Math.floor(n / 3)));
      pushN('sniper', Math.min(4, 2 + Math.floor(n / 4)));
      pushN('prism', Math.min(5, 1 + Math.floor(n / 2)));
      pushN('terror_drone', Math.min(5, 2 + Math.floor(n / 3)));
    } else { // 合成总攻波
      pushN('tyrant', Math.min(8, Math.round(2 + scale * 1.1)));
      pushN('prism', Math.min(5, Math.floor(n / 2)));
      pushN('mlrs', Math.min(4, Math.floor(n / 3)));
      pushN('hunter', Math.min(5, 2 + Math.floor(n / 3)));
      pushN('reaper', Math.min(4, Math.floor(n / 2)));
    }
    if (isBoss) {
      pushN('apoc', Math.min(3, Math.floor(n / 3)));
      pushN('kirov', Math.min(2, Math.floor(n / 4)));
      if (n >= 9) pushN('carrier', 1);
    }
  }
  return { roster, isBoss };
}

export function summarizeSurvivalWave(waveNo) {
  const n = Math.max(1, waveNo | 0);
  const { roster, isBoss } = buildSurvivalWaveRoster(n);
  const counts = {};
  const bossTypes = [];
  let hasAir = false, hasStealth = false, hasArtillery = false;
  for (const type of roster) {
    counts[type] = (counts[type] || 0) + 1;
    const def = UNITS[type];
    if (def?.fly) hasAir = true;
    if (def?.stealth) hasStealth = true;
    if (type === 'mlrs' || type === 'longsword' || type === 'prism') hasArtillery = true;
    if (isBoss && ['apoc', 'kirov', 'carrier', 'titan'].includes(type) && !bossTypes.includes(type)) {
      bossTypes.push(type);
    }
  }
  const flankCount = n >= 5 ? 3 : n >= 2 ? 2 : 1;
  return { waveNo: n, total: roster.length, isBoss, hasAir, hasStealth, hasArtillery, flankCount, bossTypes, counts };
}

export function ensureSurvivalMods(world) {
  if (!world.survivalMods) {
    world.survivalMods = {
      prismChain: 0,
      towerEmp: false,
      napalm: false,
      shrapnel: false,
      vampiric: false,
      droneHatch: false,
      droneKillCounter: 0,
      autoReinforce: false,
      overclockWave: false,
      bountyHunter: false,
      orbitalBarrage: false,
      pyroSet: 0,
      chainSet: 0,
      swarmSet: 0,
      orbitalSet: 0,
      pyroKillCounter: 0,
    };
  }
  return world.survivalMods;
}

function canFootprint(world, def, tx, ty) {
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

function addBuildingNear(world, side, type, cx, cy, maxR = 14) {
  const def = BUILDINGS[type];
  if (!def) return null;
  const bx = Math.round(cx - def.w / 2), by = Math.round(cy - def.h / 2);
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = bx + dx, ty = by + dy;
        if (canFootprint(world, def, tx, ty)) return world.addBuilding(side, type, tx, ty);
      }
    }
  }
  return null;
}

function addUnitNear(world, side, type, x, y) {
  const fly = !!UNITS[type]?.fly;
  const bx = Math.max(2, Math.min(world.w - 3, Math.floor(x)));
  const by = Math.max(2, Math.min(world.h - 3, Math.floor(y)));
  if (fly) return world.addUnit(side, type, bx + 0.5, by + 0.5);
  const spot = nearestOpen(world, bx, by, 10);
  return spot ? world.addUnit(side, type, spot.x + 0.5, spot.y + 0.5) : null;
}

// 供 world.killEntity 调用：执行殉爆弹片、残骸蜂群孵化、赏金猎人与狂热永动 4 项击杀型质变 Build
export function onSurvivalKill(world, victim, killer) {
  const mods = world.survivalMods;
  if (!mods || !world.mode?.survival) return;
  const pSide = 'player';
  const faction = world.sides[pSide]?.faction === 'enemy' ? 'enemy' : 'player';

  // 己方载具阵亡 → 残骸蜂群孵化（蓝军幽灵无人机 / 红军恐怖自爆蜘蛛，严守阵营归属与战力对称）
  if (mods.droneHatch && victim.side === pSide && victim.kind === 'unit' && !UNITS[victim.type]?.inf && !UNITS[victim.type]?.fly) {
    const droneType = faction === 'enemy' ? 'terror_drone' : 'ghost';
    const d = addUnitNear(world, pSide, droneType, victim.x, victim.y);
    if (d) {
      world.fx.push({ type: 'podLand', x: d.x, y: d.y, r: 1.5, ttl: 16, max: 16 });
    }
    return;
  }

  if (victim.side === pSide || victim.kind !== 'unit') return;

  // 1) 殉爆弹片连锁（P1：改走 applyDamage 尊重护甲/护盾/铁幕，并受焦土 2 件套范围与威力加成）
  if (mods.shrapnel && !killer?._isShrapnel) {
    const shrapnelR = mods.pyroSet >= 1 ? 3.0 : 2.4;
    const shrapnelDmg = mods.pyroSet >= 1 ? 55 : 45;
    world.fx.push({ type: 'boom', x: victim.x, y: victim.y, r: shrapnelR * 0.62, ttl: 14, max: 14 });
    const shrapnelSrc = { side: pSide, kind: 'unit', dead: false, id: -2, _isShrapnel: true };
    for (const t of [...world.entities.values()]) {
      if (t.dead || t.id === victim.id || !world.hostile(pSide, t.side)) continue;
      if (Math.hypot(t.x - victim.x, t.y - victim.y) <= shrapnelR) {
        applyDamage(world, t, shrapnelDmg, 'shell', shrapnelSrc, { noFlank: true, noCombo: true });
      }
    }
  }

  // P1 焦土 4 件套「炼狱超新星」：每 3 击杀自动引爆烈焰火海
  if (mods.pyroSet >= 2) {
    mods.pyroKillCounter = (mods.pyroKillCounter || 0) + 1;
    if (mods.pyroKillCounter >= 3) {
      mods.pyroKillCounter = 0;
      if ((world.fallouts?.length ?? 0) < 12) {
        world.fallouts.push({ side: pSide, x: victim.x, y: victim.y, r: 2.3, ttl: 110, max: 110, fire: true, dps: 26 });
      }
    }
  }

  // 2) 赏金猎人 + 轨道 2 件套击杀赏金
  if (mods.bountyHunter || mods.orbitalSet >= 1) {
    const isBossUnit = ['apoc', 'kirov', 'carrier', 'titan'].includes(victim.type);
    const cash = (mods.bountyHunter ? (isBossUnit ? 400 : 45) : 0) + (mods.orbitalSet >= 1 ? 15 : 0);
    world.credits[pSide] += cash;
    if (world.rewardsBySide?.[pSide]) world.rewardsBySide[pSide].bountyEarned += cash;
    if (isBossUnit || world.fx.length < 150) {
      world.fx.push({ type: 'text', text: `+$${cash}`, color: '#ffe066', x: victim.x, y: victim.y - 0.55, ttl: 42, max: 42 });
    }
  }

  // 3) 狂热永动反应堆
  if (mods.overclockWave) {
    addSurge(world, 8, victim.x, victim.y, pSide);
    const r = world.rewardsBySide?.[pSide];
    if (r && r.surgeActiveUntil > world.tickCount) {
      r.surgeActiveUntil += 12; // +0.4s
    }
    for (const u of world.unitsOf(pSide)) {
      if (u.overclock > 0) u.overclock += 12;
    }
  }

  // 4) 残骸蜂群孵化（每 3 击杀 / 蜂群 2 件套每 2 击杀空投 1 架作战无人机）
  if (mods.droneHatch) {
    const hatchNeed = mods.swarmSet >= 1 ? 2 : 3;
    mods.droneKillCounter = (mods.droneKillCounter || 0) + 1;
    if (mods.droneKillCounter >= hatchNeed) {
      mods.droneKillCounter = 0;
      const droneType = faction === 'enemy' ? 'terror_drone' : 'ghost';
      const yard = world.buildingsOf(pSide)[0];
      const sx = yard ? yard.x + 3 : victim.x, sy = yard ? yard.y - 3 : victim.y;
      const d = addUnitNear(world, pSide, droneType, sx, sy);
      if (d) {
        world.fx.push({ type: 'podLand', x: d.x, y: d.y, r: 1.4, ttl: 16, max: 16 });
      }
    }
  }
}

// 供 rewards.js pickTacticalChoice 经注册钩子调用：执行肉鸽词条强化（打破 rewards <-> survival 循环依赖）
export function applySurvivalPerk(world, side, perkId) {
  const perk = SURVIVAL_PERK_MAP[perkId];
  if (!perk) return false;
  const mods = ensureSurvivalMods(world);
  const up = world.upgrades[side];
  const faction = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
  const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
  const ax = yard ? yard.x + 4 : 24, ay = yard ? yard.y - 4 : 72;

  if (perkId === 'perk_fire') {
    up.fire = +(up.fire * 1.18).toFixed(3);
    world.fx.push({ type: 'text', text: '火力超载 +18%!', color: '#ffbe4d', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_armor') {
    up.armor = +(up.armor * 0.85).toFixed(3);
    up.barmor = +(up.barmor * 0.85).toFixed(3);
    for (const e of world.entities.values()) {
      if (e.side === side && !e.dead) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.35);
    }
    world.fx.push({ type: 'text', text: '纳米复合甲 +15% 减伤!', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_turret') {
    const t2 = faction === 'enemy' ? 'tesla' : 'railgun';
    const b1 = addBuildingNear(world, side, 'laser', ax + 3, ay - 3, 14);
    const b2 = addBuildingNear(world, side, t2, ax + 5, ay - 1, 14);
    // V68 防止“空投双防御塔”把玩家基地直接拉进低电停摆：供电余量不足 90 时随赠 1 座应急电厂
    const pwr = world.power?.[side];
    if (pwr && (pwr.supply - pwr.demand) < 90) {
      const bp = addBuildingNear(world, side, 'power', ax - 4, ay + 3, 14);
      if (bp) { bp.buildAnim = bp.maxBuildAnim = 24; }
    }
    if (b1) { b1.buildAnim = b1.maxBuildAnim = 24; world.fx.push({ type: 'buildUnfold', x: b1.x, y: b1.y, w: b1.w, h: b1.h, side, ttl: 24, max: 24 }); }
    if (b2) { b2.buildAnim = b2.maxBuildAnim = 24; world.fx.push({ type: 'buildUnfold', x: b2.x, y: b2.y, w: b2.w, h: b2.h, side, ttl: 24, max: 24 }); }
    world.credits[side] += 400;
    world.events.push({ type: 'place', x: ax, y: ay });
  } else if (perkId === 'perk_ace') {
    const unitType = faction === 'enemy' ? 'apoc' : 'titan';
    const u = addUnitNear(world, side, unitType, ax + 2, ay - 2);
    if (u) {
      u.dropPod = u.maxDropPod = 26;
      world.addXp(u, 280);
      world.stats[side].built++;
      world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.4, ttl: 22, max: 22 });
    }
    world.events.push({ type: 'podLand', x: ax, y: ay });
  } else if (perkId === 'perk_econ') {
    world.credits[side] += 1400;
    up.mine = +(up.mine * 1.25).toFixed(3);
    world.fx.push({ type: 'text', text: '+$1,400 · 采矿 +25%', color: '#ffd866', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'deposit', x: ax, y: ay });
  } else if (perkId === 'perk_speed') {
    up.speed = +(up.speed * 1.18).toFixed(3);
    const cds = world.powerCd?.[side];
    if (cds) for (const k of Object.keys(cds)) cds[k] = Math.floor(cds[k] * 0.5);
    if (world.superCd?.[side] > 0) world.superCd[side] = Math.floor(world.superCd[side] * 0.5);
    world.fx.push({ type: 'text', text: '涡轮增压 +18% · 冷却减半', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 80, max: 80 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_repair') {
    for (const e of world.entities.values()) {
      if (e.side === side && !e.dead) {
        e.hp = e.maxHp;
        if (e.maxShield > 0) e.shield = e.maxShield;
      }
    }
    world.credits[side] += 500;
    world.fx.push({ type: 'pulse', side, x: ax, y: ay, r: 4.5, ttl: 22, max: 22 });
    world.events.push({ type: 'ready', kind: 'building' });
  } else if (perkId === 'perk_super') {
    up.owned.add('super');
    world.superCd[side] = Math.min(world.superCd[side] || 10 * TICK_RATE, 10 * TICK_RATE);
    world.fx.push({ type: 'text', text: '超武已解禁 · 10s 就绪!', color: '#ffbe4d', x: ax, y: ay - 0.8, ttl: 85, max: 85 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_prism_chain') {
    mods.prismChain += 2;
    world.fx.push({ type: 'text', text: '★ 全军光棱折射链激活!', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_tesla_emp') {
    mods.towerEmp = true;
    world.fx.push({ type: 'text', text: '★ 防御塔高压 EMP 过载!', color: '#70e8ff', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_napalm') {
    mods.napalm = true;
    world.fx.push({ type: 'text', text: '★ 焦土铝热燃烧弹就绪!', color: '#ff8a38', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_shrapnel') {
    mods.shrapnel = true;
    world.fx.push({ type: 'text', text: '★ 敌军殉爆弹片连锁!', color: '#ff9c42', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_vampiric') {
    mods.vampiric = true;
    world.fx.push({ type: 'text', text: '★ 战地纳米吸能 18%!', color: '#7ef7b2', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_drone_hatch') {
    mods.droneHatch = true;
    const droneType = faction === 'enemy' ? 'terror_drone' : 'ghost';
    addUnitNear(world, side, droneType, ax + 1, ay - 2);
    addUnitNear(world, side, droneType, ax + 3, ay - 1);
    world.fx.push({ type: 'text', text: '★ 残骸蜂群孵化启动!', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'podLand', x: ax, y: ay });
  } else if (perkId === 'perk_auto_reinforce') {
    mods.autoReinforce = true;
    world.fx.push({ type: 'text', text: '★ 轨道常备装甲连就绪!', color: '#6df2ff', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  } else if (perkId === 'perk_overclock_wave') {
    mods.overclockWave = true;
    addSurge(world, 35, ax, ay, side);
    world.fx.push({ type: 'text', text: '★ 狂热永动反应堆激活!', color: '#ffd858', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'surge', x: ax, y: ay });
  } else if (perkId === 'perk_bounty_hunter') {
    mods.bountyHunter = true;
    world.credits[side] += 400;
    world.fx.push({ type: 'text', text: '★ 赏金猎人 +$45/杀!', color: '#ffd866', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'deposit', x: ax, y: ay });
  } else if (perkId === 'perk_orbital_barrage') {
    mods.orbitalBarrage = true;
    up.owned.add('super');
    world.cdMul = world.cdMul || {};
    world.cdMul[side] = (world.cdMul[side] ?? 1) * 0.55;
    world.superCd[side] = Math.floor((world.superCd[side] || 0) * 0.55);
    world.fx.push({ type: 'text', text: '★ 轨道轰炸协奏激活!', color: '#ffbe4d', x: ax, y: ay - 0.8, ttl: 90, max: 90 });
    world.events.push({ type: 'techDone' });
  }

  if (world.survivalState) {
    world.survivalState.perks = [...(world.survivalState.perks || []), perkId];
    syncSurvivalSetBonuses(world, side);
  }
  return true;
}

export class SurvivalDirector {
  constructor(world) {
    this.world = world;
    const rawDiff = world.dailyChallenge
      ? 'normal'
      : (world.seats?.find(s => s.side === 'enemy')?.difficulty || 'normal');
    this.difficulty = Object.hasOwn(SURVIVAL_DIFF_CONFIG, rawDiff) ? rawDiff : 'normal';
    this.diffCfg = SURVIVAL_DIFF_CONFIG[this.difficulty];
    this.wave = 0;
    this.wavesCleared = 0;
    this.phase = 'prep'; // 'prep' | 'active'
    this.nextWaveTick = PREP_FIRST_TICKS;
    this.waveSpawnedCount = 0;
    this.perks = [];
    this.queuedPerkWaves = [];
    this.rerollsLeft = 2 + (world.metaBonuses?.extraRerolls || 0);
    this.milestoneReached = 0;
    ensureSurvivalMods(world);
    this.setup();
  }

  setup() {
    const w = this.world;
    // 移除敌方默认基地与初始部队，保留纯净无尽守城战区
    for (const e of [...w.entities.values()]) {
      if (e.side !== 'player' && e.side !== 'neutral') {
        if (e.kind === 'building') {
          for (let dy = 0; dy < e.h; dy++)
            for (let dx = 0; dx < e.w; dx++)
              if (w.inBounds(e.tx + dx, e.ty + dy)) w.bgrid[w.idx(e.tx + dx, e.ty + dy)] = -1;
        }
        w.entities.delete(e.id);
      }
    }

    const yard = w.buildingsOf('player')[0];
    const px = yard?.x ?? 18, py = yard?.y ?? 78;
    const isRed = w.sides.player.faction === 'enemy';
    addBuildingNear(w, 'player', 'power', px - 4, py + 2);
    addBuildingNear(w, 'player', 'barracks', px + 4, py - 2);
    addBuildingNear(w, 'player', 'factory', px + 5, py + 3);
    addBuildingNear(w, 'player', 'laser', px + 8, py - 6);
    const mbt = isRed ? 'tyrant' : 'cheetah';
    for (const [t, dx, dy] of [[mbt, 6, -5], [mbt, 8, -3], ['rifle', 7, -6], ['rifle', 5, -7], ['rocket', 9, -5]]) {
      addUnitNear(w, 'player', t, px + dx, py + dy);
    }
    w.credits.player = Math.max(w.credits.player, this.diffCfg.startCredits);
    this.syncState();
    if (!w.dailyChallenge) {
      w.events.push({
        type: 'eva', speaker: 'eva', callsign: 'EVA · 无尽守城中枢', tone: 'ally',
        title: '无尽波次防御战启动',
        text: '指挥官！敌军无尽装甲潮将在 15 秒后从北/东多路逼近。每清退一波即可触发肉鸽三选一永久强化！',
      });
      w.events.push({ type: 'dramaBanner', level: 'info', title: '无尽生存模式 · 守卫基地', sub: '第 1 波将在 15 秒后袭来 · 可随时点击「立即召波」抢先赚取 $250' });
    }
  }

  syncState() {
    const w = this.world;
    const hostiles = w.unitsOf('enemy').length;
    const scoreMul = (w.dailyChallenge?.scoreMul || 1) * this.diffCfg.scoreMul;
    const rawScore = this.wavesCleared * 1000 + (w.stats.player?.kills || 0) * 35 + Math.floor((w.stats.player?.killsValue || 0) / 10);
    const perks = this.world.survivalState?.perks || this.perks;
    w.survivalState = {
      difficulty: this.difficulty,
      wave: this.wave,
      wavesCleared: this.wavesCleared,
      phase: this.phase,
      nextWaveTick: this.nextWaveTick,
      remaining: hostiles,
      total: this.waveSpawnedCount,
      isBoss: this.wave > 0 && this.wave % 3 === 0,
      nextWaveIntel: summarizeSurvivalWave(this.wave + 1),
      score: Math.round(rawScore * scoreMul),
      perks,
      sets: computeSurvivalSets(perks),
      rerollsLeft: this.rerollsLeft,
      milestoneReached: this.milestoneReached,
      canExtract: this.wavesCleared >= 5 && this.phase === 'prep' && !w.winner,
    };
    this.perks = w.survivalState.perks;
  }

  rerollPendingPerks() {
    const w = this.world;
    const pending = w.rewards?.pendingChoice;
    if (!pending || w.winner || this.rerollsLeft <= 0) return false;
    const isSurvivalChoice = pending.options?.every(o => String(o.id || '').startsWith('perk_'));
    if (!isSurvivalChoice) return false;
    this.rerollsLeft--;
    const excludeIds = new Set(pending.options.map(o => o.id));
    const waveNo = pending.waveNo ?? this.wavesCleared;
    w.rewards.pendingChoice = null;
    this.offerWavePerks(waveNo, excludeIds);
    this.syncState();
    return true;
  }

  extractVictory() {
    const w = this.world;
    if (w.winner || this.wavesCleared < 5 || this.phase !== 'prep') return false;
    const myTeam = typeof w.teamOf === 'function' ? w.teamOf('player') : 'player';
    w.winner = myTeam;
    w.winReason = `第 ${this.wavesCleared} 波凯旋撤离`;
    w.recordTimelineSample?.();
    w.events.push({ type: 'win' });
    w.events.push({
      type: 'dramaBanner', level: 'gold',
      title: `🏆 守过第 ${this.wavesCleared} 波 · 凯旋撤离胜利！`,
      titleEn: `🏆 WAVE ${this.wavesCleared} CLEARED · EXTRACTION VICTORY!`,
      sub: '基地全员建制完整撤离，本次防线战功已全额计入档案！',
      subEn: 'Command garrison extracted cleanly with full survival merit!',
    });
    this.syncState();
    return true;
  }

  callNextWaveEarly() {
    const w = this.world;
    if (w.winner || this.phase !== 'prep') return false;
    if (this.nextWaveTick > w.tickCount + 15) {
      w.credits.player += EARLY_CALL_BONUS;
      const yard = w.buildingsOf('player')[0];
      if (yard) {
        w.fx.push({ type: 'text', text: `抢先召波 +$${EARLY_CALL_BONUS}`, color: '#6df2ff', x: yard.x, y: yard.y - 1.2, ttl: 70, max: 70 });
      }
      w.events.push({ type: 'deposit', x: yard?.x ?? 20, y: yard?.y ?? 76 });
    }
    this.spawnWave(this.wave + 1);
    return true;
  }

  waveRoster(waveNo) {
    return buildSurvivalWaveRoster(waveNo);
  }

  spawnWave(waveNo) {
    const w = this.world;
    const mods = ensureSurvivalMods(w);
    this.wave = waveNo;
    this.phase = 'active';
    const { roster, isBoss } = this.waveRoster(waveNo);

    const anchors = [
      { x: w.w - 10, y: 10 },
      { x: 24, y: 8 },
      { x: w.w - 8, y: w.h - 24 },
    ];
    const flankCount = waveNo >= 5 ? 3 : waveNo >= 2 ? 2 : 1;
    let hpMul = (1 + Math.max(0, waveNo - 3) * 0.14) * this.diffCfg.hpMul;
    let dmgMul = (1 + Math.max(0, waveNo - 5) * 0.08) * this.diffCfg.dmgMul;
    if (hasDailyMutator(w, 'rich_ore')) hpMul *= 1.2;
    if (hasDailyMutator(w, 'glass_cannon')) { hpMul *= 0.8; dmgMul *= 1.35; }
    const eliteDaily = hasDailyMutator(w, 'elite_foes');
    const pYard = w.buildingsOf('player')[0] || { x: 18, y: 78 };

    const ids = [];
    roster.forEach((type, idx) => {
      const flank = anchors[idx % flankCount];
      const ox = (w.rng() - 0.5) * 8;
      const oy = (w.rng() - 0.5) * 8;
      const u = addUnitNear(w, 'enemy', type, flank.x + ox, flank.y + oy);
      if (!u) return;
      if (hpMul !== 1) {
        u.maxHp = Math.max(30, Math.round(u.maxHp * hpMul));
        u.hp = u.maxHp;
      }
      if (dmgMul !== 1) u.dmgMul = (u.dmgMul || 1) * dmgMul;
      if (isBoss && ['apoc', 'kirov', 'carrier', 'titan'].includes(type)) {
        u.isBoss = true;
        u.bossSkillCd = 75;
        w.addXp(u, waveNo >= 6 ? 650 : 260);
      } else if (eliteDaily && idx < 3) {
        w.addXp(u, 260);
      }
      ids.push(u.id);
    });

    this.waveSpawnedCount = ids.length;
    if (ids.length) {
      w.issueCommand('enemy', { type: 'attackmove', ids, x: pYard.x, y: pYard.y });
    }

    // PR #22+P1 流派触发 1：轨道常备装甲连 + 蜂群 4 件套额外老兵空降
    if (mods.autoReinforce || mods.swarmSet >= 2) {
      const isRed = w.sides.player.faction === 'enemy';
      const pair = mods.autoReinforce
        ? (isRed ? ['tyrant', 'mlrs'] : ['cheetah', 'prism'])
        : [];
      if (mods.swarmSet >= 2) pair.push(isRed ? 'tyrant' : 'cheetah');
      pair.forEach((t, k) => {
        const u = addUnitNear(w, 'player', t, pYard.x + 5 + k * 2, pYard.y - 5);
        if (u) {
          u.dropPod = u.maxDropPod = 24;
          worldAddXpSafe(w, u, 260);
          w.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 2.0, ttl: 20, max: 20 });
        }
      });
      w.events.push({ type: 'podLand', x: pYard.x + 5, y: pYard.y - 5 });
    }

    // PR #22+P1 流派触发 2：轨道轰炸协奏（瞄准敌军前沿推进路径 + 4.0s 预警倒计时，告别刷兵点秒杀堵门）
    if (mods.orbitalBarrage && ids.length) {
      const target = w.entities.get(ids[0]);
      if (target) {
        const isNuke = w.sides.player.faction === 'enemy';
        const kind = isNuke ? 'nuke' : 'ion';
        const dx = pYard.x - target.x, dy = pYard.y - target.y;
        const d = Math.hypot(dx, dy) || 1;
        const lead = Math.min(5.5, d * 0.25);
        const sx = Math.max(4, Math.min(w.w - 4, target.x + (dx / d) * lead));
        const sy = Math.max(4, Math.min(w.h - 4, target.y + (dy / d) * lead));
        w.fx.push({ type: isNuke ? 'nukeAim' : 'ionAim', x: sx, y: sy, ttl: 120, max: 120, side: 'player' });
        w.strikes.push({ x: sx, y: sy, t: 120, max: 120, side: 'player', kind });
        w.events.push({ type: 'superLaunch', kind, side: 'player', x: sx, y: sy });
      }
    }

    // 动态天象周期（每日挑战保留当日指定天象，普通生存按波次切换）
    if (!w.dailyChallenge) {
      const cycle = [
        { tod: 'dawn', weather: 'mist', lightning: false },
        { tod: 'day', weather: 'clear', lightning: false },
        { tod: 'dusk', weather: 'rain', lightning: true },
        { tod: 'night', weather: 'rain', lightning: true },
        { tod: 'dawn', weather: 'snow', lightning: false },
        { tod: 'night', weather: 'clear', lightning: false },
      ];
      const env = isBoss ? { tod: 'night', weather: 'rain', lightning: true } : cycle[(waveNo - 1) % cycle.length];
      if (env?.weather) w.weather = env.weather;
      w.events.push({ type: 'weatherShift', ...env });
    }

    if (isBoss) {
      w.events.push({ type: 'bossAlert', unitType: waveNo >= 6 ? 'kirov' : 'apoc', x: anchors[0].x, y: anchors[0].y });
      w.events.push({
        type: 'dramaBanner', level: 'danger',
        title: `⚠ 第 ${waveNo} 波 · BOSS 终极重装压境！`,
        sub: `${ids.length} 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！`,
      });
    } else {
      w.events.push({
        type: 'dramaBanner', level: 'info',
        title: `第 ${waveNo} 波敌军进攻！`,
        sub: `${ids.length} 个作战单位从 ${flankCount} 路逼近防线`,
      });
      w.events.push({ type: 'siren', x: anchors[0].x, y: anchors[0].y });
    }
    this.syncState();
  }

  offerWavePerks(waveNo, excludeIds = null) {
    const w = this.world;
    // V68 防止提前召波叠加清波覆盖尚未挑选的肉鸽强化卡：若有未选卡则自动排队，选完瞬间弹出下一张
    if (w.rewards?.pendingChoice) {
      this.queuedPerkWaves.push(waveNo);
      return;
    }
    const owned = new Set(w.survivalState?.perks || this.perks || []);
    const basePool = SURVIVAL_PERKS.filter(p => {
      if (p.id === 'perk_super' && w.upgrades.player.owned.has('super')) return false;
      if (p.unique && owned.has(p.id)) return false;
      return true;
    });
    const freshPool = excludeIds ? basePool.filter(p => !excludeIds.has(p.id)) : basePool;
    const pool = freshPool.length >= 3 ? freshPool : basePool;
    const cores = pool.filter(p => p.core);
    const basics = pool.filter(p => !p.core);
    const picked = [];
    const pickFrom = list => {
      if (!list.length) return null;
      const idx = Math.floor(w.rng() * list.length);
      return list.splice(idx, 1)[0];
    };
    // 每次三选一保底至少出现 1 张质变流派核心词条（若池中尚有未选的核心）
    const firstCore = pickFrom(cores);
    if (firstCore) picked.push(firstCore);
    const rest = [...cores, ...basics];
    while (picked.length < 3 && rest.length) {
      picked.push(pickFrom(rest));
    }
    offerTacticalChoice(
      w,
      waveNo === 0 ? '✦ 先手空投 · 开局肉鸽流派抉择' : `✦ 第 ${waveNo} 波清场 · 肉鸽强化三选一`,
      '挑选质变流派核心或战术强化，构筑 2/4 件套流派进化！',
      picked,
    );
    if (w.rewards?.pendingChoice) {
      w.rewards.pendingChoice.waveNo = waveNo;
      w.rewards.pendingChoice.rerollsLeft = this.rerollsLeft;
    }
  }

  tick() {
    const w = this.world;
    if (w.winner) return;
    if (!w.rewards?.pendingChoice && this.queuedPerkWaves?.length) {
      this.offerWavePerks(this.queuedPerkWaves.shift());
    }

    if (this.phase === 'prep') {
      if (w.tickCount >= this.nextWaveTick) {
        this.spawnWave(this.wave + 1);
      } else if (w.tickCount % 15 === 0) {
        this.syncState();
      }
      return;
    }

    const enemies = w.unitsOf('enemy');
    if (enemies.length === 0) {
      this.wavesCleared = this.wave;
      this.phase = 'prep';
      const baseBreather = Math.max(6 * TICK_RATE, PREP_BETWEEN_TICKS + this.diffCfg.prepDeltaTicks);
      const breather = hasDailyMutator(w, 'blitz_horde') ? Math.round(baseBreather * 0.75) : baseBreather;
      this.nextWaveTick = w.tickCount + breather;
      const bountyMul = hasDailyMutator(w, 'blitz_horde') ? 1.3 : 1;
      const orbitalDividend = (w.survivalMods?.orbitalSet >= 2) ? 600 : 0;
      const bounty = Math.round((350 + this.wave * 120) * bountyMul) + orbitalDividend;
      w.credits.player += bounty;
      if (w.rewards) w.rewards.bountyEarned += bounty;
      addSurge(w, w.survivalMods?.orbitalSet >= 2 ? 50 : 30);
      // Boss 波清场奖 1 次免费词条刷新机会
      if (this.wave % 3 === 0) this.rerollsLeft++;
      if (SURVIVAL_MILESTONES.includes(this.wave)) {
        this.milestoneReached = this.wave;
        w.events.push({
          type: 'dramaBanner', level: 'gold',
          title: `🏆 里程碑达成 · 守过第 ${this.wave} 波！赏金 +$${bounty}`,
          titleEn: `🏆 MILESTONE · WAVE ${this.wave} CLEARED! +$${bounty}`,
          sub: '现可随时点击顶部「🏆 凯旋撤离」以胜利结算，或继续冲击无尽超频！',
          subEn: 'Click "🏆 Extract Victory" anytime to bank a Win, or push Endless Overdrive!',
        });
      } else {
        w.events.push({
          type: 'dramaBanner', level: 'gold',
          title: `✦ 第 ${this.wave} 波击退 · 赏金 +$${bounty}`,
          sub: this.wave % 3 === 0
            ? 'Boss 击破！额外获 +1 次词条刷新，挑选流派词条凑齐 2/4 件套！'
            : '肉鸽强化三选一已就绪！挑选质变词条迎接下一波',
        });
      }
      this.offerWavePerks(this.wave);
      this.syncState();
      return;
    }

    if (w.tickCount % 90 === 0) {
      const pTarget = w.buildingsOf('player')[0] || w.unitsOf('player')[0];
      if (pTarget) {
        const stalled = enemies.filter(u => !u.path && u.targetId == null).map(u => u.id);
        if (stalled.length) w.issueCommand('enemy', { type: 'attackmove', ids: stalled, x: pTarget.x, y: pTarget.y });
      }
    }
    if (w.tickCount % 15 === 0) this.syncState();
  }
}

function worldAddXpSafe(w, u, xp) {
  if (w.addXp) w.addXp(u, xp);
}

registerChoiceHandler(id => id.startsWith('perk_'), applySurvivalPerk);
