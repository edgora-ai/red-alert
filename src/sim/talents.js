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

export function applyCommanderTalents(world, side, rawTalents) {
  const talents = sanitizeTalents(rawTalents);
  if (!world || !side || !world.upgrades?.[side]) return talents;
  const count = totalTalentPoints(talents);
  if (count <= 0) return talents;

  const up = world.upgrades[side];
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
