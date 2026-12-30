// PR #22 局外指挥官天赋树（纯模拟层，零 DOM，100% 确定性）
// 仅对单人战役 / 单人遭遇战 / 无尽生存模式生效；局域网联机与每日战区挑战严格禁用以保障公平竞技！

import { UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';

export const TALENT_BRANCHES = [
  { id: 'offense', name: '强袭火力', enName: 'Assault Firepower', tone: 'amber' },
  { id: 'defense', name: '铁壁后勤', enName: 'Iron Logistics', tone: 'cyan' },
  { id: 'tactics', name: '轨道战术', enName: 'Orbital Tactics', tone: 'gold' },
];

export const COMMANDER_TALENTS = [
  // 分支 1：强袭火力
  {
    id: 'off_fire',
    branch: 'offense',
    icon: '🔥',
    name: '穿甲装药',
    enName: 'AP Propellant',
    maxLevel: 3,
    costs: [80, 140, 220],
    desc: '全军武器永久火力每级 +5%（满级 +15%）',
    enDesc: '+5% permanent army weapon damage per level (max +15%)',
    stat: lv => (lv > 0 ? `+${lv * 5}% 火力` : '未激活'),
    enStat: lv => (lv > 0 ? `+${lv * 5}% DMG` : 'Inactive'),
  },
  {
    id: 'off_flank',
    branch: 'offense',
    icon: '⚡',
    name: '侧翼精算',
    enName: 'Flank Telemetry',
    maxLevel: 2,
    costs: [100, 180],
    desc: '绕后侧背暴击倍率每级 +0.15×（满级 1.75×）',
    enDesc: '+0.15× rear-armor flank crit multiplier per level (max 1.75×)',
    stat: lv => (lv > 0 ? `暴击 ${(1.45 + lv * 0.15).toFixed(2)}×` : '基础 1.45×'),
    enStat: lv => (lv > 0 ? `Crit ${(1.45 + lv * 0.15).toFixed(2)}×` : 'Base 1.45×'),
  },
  {
    id: 'off_vet',
    branch: 'offense',
    icon: '★',
    name: '精锐编组',
    enName: 'Elite Cadre',
    maxLevel: 1,
    costs: [200],
    desc: '开局所有初始作战单位直接晋升 Lv1 老兵',
    enDesc: 'All starting combat units deploy as Lv1 Veterans',
    stat: lv => (lv > 0 ? '开局全员老兵' : '未激活'),
    enStat: lv => (lv > 0 ? 'Veteran Start' : 'Inactive'),
  },

  // 分支 2：铁壁后勤
  {
    id: 'def_fund',
    branch: 'defense',
    icon: '💰',
    name: '战备拨款',
    enName: 'War Chest',
    maxLevel: 3,
    costs: [80, 140, 220],
    desc: '开局初始军费每级额外 +$300（满级 +$900）',
    enDesc: '+$300 bonus starting credits per level (max +$900)',
    stat: lv => (lv > 0 ? `+$${lv * 300} 军费` : '未激活'),
    enStat: lv => (lv > 0 ? `+$${lv * 300} Credits` : 'Inactive'),
  },
  {
    id: 'def_armor',
    branch: 'defense',
    icon: '🛡',
    name: '复合反应甲',
    enName: 'Reactive Armor',
    maxLevel: 3,
    costs: [80, 140, 220],
    desc: '全军与建筑永久承伤减免每级 4%（满级 -12%）',
    enDesc: '-4% incoming damage for all units & buildings per level (max -12%)',
    stat: lv => (lv > 0 ? `减伤 ${lv * 4}%` : '未激活'),
    enStat: lv => (lv > 0 ? `-${lv * 4}% DMG Taken` : 'Inactive'),
  },
  {
    id: 'def_mine',
    branch: 'defense',
    icon: '⛏',
    name: '超导采矿',
    enName: 'Superconductor Ore',
    maxLevel: 2,
    costs: [100, 180],
    desc: '矿车采集与精炼效率每级 +10%（满级 +20%）',
    enDesc: '+10% ore harvesting & refinery yield per level (max +20%)',
    stat: lv => (lv > 0 ? `采矿 +${lv * 10}%` : '未激活'),
    enStat: lv => (lv > 0 ? `+${lv * 10}% Yield` : 'Inactive'),
  },

  // 分支 3：轨道战术
  {
    id: 'tac_cd',
    branch: 'tactics',
    icon: '🛰',
    name: '卫星中继',
    enName: 'Orbital Uplink',
    maxLevel: 3,
    costs: [90, 150, 230],
    desc: '指挥官支援与超级武器冷却每级 -8%（满级 -24%）',
    enDesc: '-8% Commander Power & Superweapon cooldown per level (max -24%)',
    stat: lv => (lv > 0 ? `冷却 -${lv * 8}%` : '未激活'),
    enStat: lv => (lv > 0 ? `-${lv * 8}% Cooldown` : 'Inactive'),
  },
  {
    id: 'tac_surge',
    branch: 'tactics',
    icon: '⚡',
    name: '狂热增压',
    enName: 'Surge Overdrive',
    maxLevel: 2,
    costs: [110, 190],
    desc: '战术狂热充能速度每级 +20%（满级 +40%）',
    enDesc: '+20% Tactical Surge charge rate per level (max +40%)',
    stat: lv => (lv > 0 ? `充能 +${lv * 20}%` : '未激活'),
    enStat: lv => (lv > 0 ? `+${lv * 20}% Charge` : 'Inactive'),
  },
  {
    id: 'tac_perk',
    branch: 'tactics',
    icon: '✦',
    name: '先手空投',
    enName: 'Vanguard Drop',
    maxLevel: 1,
    costs: [240],
    desc: '生存模式开局立即开启第 0 波肉鸽三选一；遭遇战/战役空投 1 台老兵主战坦克',
    enDesc: 'Instant Wave-0 Roguelike perk draft in Survival; drops 1 Veteran MBT in Skirmish/Campaign',
    stat: lv => (lv > 0 ? '先手特权激活' : '未激活'),
    enStat: lv => (lv > 0 ? 'Vanguard Active' : 'Inactive'),
  },
];

export const TALENT_MAP = Object.fromEntries(COMMANDER_TALENTS.map(t => [t.id, t]));

// P1 局外三大互斥统帅基石（有真实收益与代价取舍，同时间仅可激活 1 项，打破无脑全点满）
export const COMMANDER_KEYSTONES = [
  {
    id: 'ks_blitzkrieg',
    icon: '⚡',
    cost: 260,
    tone: 'amber',
    name: '闪电突击纲领',
    enName: 'Blitzkrieg Keystone',
    upside: '全军移速 +12% · 火力 +10%',
    enUpside: 'Army speed +12% · Firepower +10%',
    tradeoff: '代价：己方建筑承伤 +18%',
    enTradeoff: 'Trade-off: Structures take +18% damage',
  },
  {
    id: 'ks_fortress',
    icon: '🛡',
    cost: 260,
    tone: 'cyan',
    name: '钢铁堡垒纲领',
    enName: 'Bastion Keystone',
    upside: '己方建筑减伤 20% · 防御塔火力 +18%',
    enUpside: 'Structures -20% dmg taken · Turrets +18% DMG',
    tradeoff: '代价：作战单位机动 -8%',
    enTradeoff: 'Trade-off: Unit movement speed -8%',
  },
  {
    id: 'ks_skymaster',
    icon: '🛰',
    cost: 260,
    tone: 'gold',
    name: '轨道霸权纲领',
    enName: 'Orbital Hegemony',
    upside: '支援与超武冷却 -20% · 生存模式词条刷新 +1',
    enUpside: 'Powers & Superweapon CD -20% · +1 Survival Reroll',
    tradeoff: '代价：开局军费 -$400',
    enTradeoff: 'Trade-off: Starting credits -$400',
  },
];

export const KEYSTONE_MAP = Object.fromEntries(COMMANDER_KEYSTONES.map(k => [k.id, k]));

// P1 长期军功消耗口（解决 3,090 军功后完全无处可花的毕业断崖）
export const MERIT_UNLOCKS = [
  {
    id: 'sink_reroll_1',
    icon: '🎲',
    cost: 300,
    name: '战术重随芯片 I',
    enName: 'Tactical Reroll Chip I',
    desc: '无尽生存开局额外获得 +1 次肉鸽词条免费刷新',
    enDesc: '+1 bonus Perk Reroll at start of every Survival run',
  },
  {
    id: 'sink_veteran_supply',
    icon: '📦',
    cost: 450,
    name: '战地补给专列',
    enName: 'Frontline Supply Convoy',
    desc: '无尽生存开局额外补发 +$500 应急军费',
    enDesc: '+$500 reserve funding at the start of Survival runs',
  },
  {
    id: 'sink_ace_skin',
    icon: '✨',
    cost: 500,
    name: '传奇鎏金统帅徽章',
    enName: 'Gilded Commander Crest',
    desc: '解锁大厅与战报专属鎏金统帅铭牌，彰显百战荣耀',
    enDesc: 'Unlock the gilded Prestige Commander Crest in Lobby & Debrief',
  },
  {
    id: 'sink_reroll_2',
    icon: '🃏',
    cost: 600,
    name: '战术重随芯片 II',
    enName: 'Tactical Reroll Chip II',
    desc: '无尽生存开局再追加 +1 次肉鸽词条免费刷新（可与 I 叠加）',
    enDesc: 'Additional +1 Survival Perk Reroll (stacks with Chip I)',
  },
];

export const MERIT_UNLOCK_MAP = Object.fromEntries(MERIT_UNLOCKS.map(u => [u.id, u]));

export function sanitizeTalents(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const t of COMMANDER_TALENTS) {
    const lv = Math.max(0, Math.min(t.maxLevel, Math.floor(Number(raw[t.id]) || 0)));
    if (lv > 0) out[t.id] = lv;
  }
  return out;
}

export function talentUpgradeCost(id, curLevel = 0) {
  const t = TALENT_MAP[id];
  if (!t || curLevel >= t.maxLevel) return null;
  return t.costs[curLevel] ?? null;
}

export function totalSpentMerit(talents = {}) {
  let total = 0;
  for (const t of COMMANDER_TALENTS) {
    const lv = Math.max(0, Math.min(t.maxLevel, Math.floor(Number(talents[t.id]) || 0)));
    for (let i = 0; i < lv; i++) total += t.costs[i] || 0;
  }
  return total;
}

export function totalTalentPoints(talents = {}) {
  let n = 0;
  for (const t of COMMANDER_TALENTS) n += Math.max(0, Math.min(t.maxLevel, Math.floor(Number(talents[t.id]) || 0)));
  return n;
}

export function applyCommanderTalents(world, side, rawTalents, meta = null) {
  const talents = sanitizeTalents(rawTalents);
  const keystone = meta?.keystone && KEYSTONE_MAP[meta.keystone] ? meta.keystone : null;
  const unlocks = Array.isArray(meta?.unlocks) ? meta.unlocks.filter(id => MERIT_UNLOCK_MAP[id]) : [];
  if (!world || !side || !world.upgrades?.[side]) return talents;
  const count = totalTalentPoints(talents);
  if (count <= 0 && !keystone && unlocks.length === 0) return talents;

  const up = world.upgrades[side];
  world.metaBonuses = world.metaBonuses || { extraRerolls: 0, keystone: null, unlocks: [] };
  if (talents.off_fire) {
    up.fire = +(up.fire * (1 + talents.off_fire * 0.05)).toFixed(3);
  }
  if (talents.off_flank) {
    world.flankBonus = world.flankBonus || {};
    world.flankBonus[side] = +((world.flankBonus[side] || 0) + talents.off_flank * 0.15).toFixed(3);
  }
  if (talents.off_vet) {
    for (const u of world.unitsOf(side)) {
      if (u.weapon && (u.level || 0) < 1) {
        world.addXp(u, 260);
      }
    }
  }
  if (talents.def_fund) {
    world.credits[side] += talents.def_fund * 300;
  }
  if (talents.def_armor) {
    const mul = +(1 - talents.def_armor * 0.04).toFixed(3);
    up.armor = +(up.armor * mul).toFixed(3);
    up.barmor = +(up.barmor * mul).toFixed(3);
  }
  if (talents.def_mine) {
    up.mine = +(up.mine * (1 + talents.def_mine * 0.10)).toFixed(3);
  }
  if (talents.tac_cd) {
    world.cdMul = world.cdMul || {};
    world.cdMul[side] = +((world.cdMul[side] ?? 1) * (1 - talents.tac_cd * 0.08)).toFixed(3);
  }
  if (talents.tac_surge) {
    world.surgeRateMul = world.surgeRateMul || {};
    world.surgeRateMul[side] = +((world.surgeRateMul[side] ?? 1) * (1 + talents.tac_surge * 0.20)).toFixed(3);
  }
  // P1 互斥基石效果（带真实代价取舍）
  if (keystone === 'ks_blitzkrieg') {
    up.speed = +(up.speed * 1.12).toFixed(3);
    up.fire = +(up.fire * 1.10).toFixed(3);
    up.barmor = +(up.barmor * 1.18).toFixed(3);
  } else if (keystone === 'ks_fortress') {
    up.barmor = +(up.barmor * 0.80).toFixed(3);
    world.turretDmgMul = world.turretDmgMul || {};
    world.turretDmgMul[side] = +((world.turretDmgMul[side] || 1) * 1.18).toFixed(3);
    up.speed = +(up.speed * 0.92).toFixed(3);
  } else if (keystone === 'ks_skymaster') {
    world.cdMul = world.cdMul || {};
    world.cdMul[side] = +((world.cdMul[side] ?? 1) * 0.80).toFixed(3);
    world.metaBonuses.extraRerolls += 1;
    world.credits[side] = Math.max(500, world.credits[side] - 400);
  }
  if (keystone) world.metaBonuses.keystone = keystone;

  // P1 军功特权消耗品效果
  for (const uid of unlocks) {
    if (uid === 'sink_reroll_1' || uid === 'sink_reroll_2') world.metaBonuses.extraRerolls += 1;
    if (uid === 'sink_veteran_supply' && world.mode?.survival) world.credits[side] += 500;
  }
  world.metaBonuses.unlocks = unlocks;

  // 先手空投：非生存模式开局空投 1 台老兵主战坦克；生存模式由 match.js 触发第 0 波肉鸽三选一
  if (talents.tac_perk && !world.mode?.survival) {
    const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
    if (yard) {
      const mbt = world.sides[side]?.faction === 'enemy' ? 'tyrant' : 'cheetah';
      const spot = nearestOpen(world, Math.floor(yard.x + 4), Math.floor(yard.y - 3), 10);
      if (spot && UNITS[mbt]) {
        const u = world.addUnit(side, mbt, spot.x + 0.5, spot.y + 0.5);
        if (u) {
          u.dropPod = u.maxDropPod = 22;
          world.addXp(u, 260);
          world.fx.push({ type: 'podLand', x: u.x, y: u.y, r: 1.8, ttl: 20, max: 20 });
        }
      }
    }
  }
  world.appliedTalents = { ...talents };
  return talents;
}
