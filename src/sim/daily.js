// PR #22 每日同种子战区挑战引擎（纯模拟层，零 DOM，100% 确定性）
// 每天基于 YYYY-MM-DD 生成全球一致的种子、地图、阵营、天象与 2 条战区变异词缀；
// 与 FW1: 确定性录像分享码原生互通，挑战模式不启用局外指挥官天赋以确保公平冲榜！

import { BUILDINGS, T, TICK_RATE, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { applySkirmishMutators } from './mutators.js';

export const DAILY_PAR_MEDALS = [
  { id: 'bronze', icon: '🥉', nameZh: '青铜战区章', nameEn: 'Bronze Par', baseScore: 3000, merit: 30 },
  { id: 'silver', icon: '🥈', nameZh: '白银战区章', nameEn: 'Silver Par', baseScore: 6500, merit: 60 },
  { id: 'gold',   icon: '🥇', nameZh: '黄金战区章', nameEn: 'Gold Par',   baseScore: 11000, merit: 100 },
  { id: 'ace',    icon: '👑', nameZh: '王牌传奇章', nameEn: 'Ace Par',    baseScore: 16500, merit: 160 },
];

export function evaluateDailyParMedal(score, scoreMul = 1) {
  const s = Math.max(0, Math.floor(Number(score) || 0));
  const mul = Math.max(1, Number(scoreMul) || 1);
  const tiers = DAILY_PAR_MEDALS.map(m => ({ ...m, target: Math.round(m.baseScore * mul / 50) * 50 }));
  let achieved = null;
  let next = null;
  for (const t of tiers) {
    if (s >= t.target) achieved = t;
    else if (!next) next = t;
  }
  return {
    achieved,
    next,
    remaining: next ? Math.max(0, next.target - s) : 0,
    tiers,
  };
}

export const DAILY_MUTATORS = [
  {
    id: 'hyper_cd',
    badge: '⚡',
    name: '超频指挥',
    enName: 'Hyper Command',
    desc: '指挥官支援与超级武器冷却 -40%',
    enDesc: 'Commander Powers & Superweapon cooldown -40%',
    scoreMul: 1.10,
  },
  {
    id: 'glass_cannon',
    badge: '💥',
    name: '玻璃大炮',
    enName: 'Glass Cannon',
    desc: '双方全军伤害 +35%，单位耐久 -20%',
    enDesc: 'All units deal +35% damage with -20% HP',
    scoreMul: 1.25,
  },
  {
    id: 'blitz_horde',
    badge: '🌊',
    name: '铁潮加速',
    enName: 'Blitz Horde',
    desc: '敌军波次间隔缩短 25%，清波赏金与积分 +30%',
    enDesc: '25% faster enemy waves, +30% clear bounty & score',
    scoreMul: 1.30,
  },
  {
    id: 'rich_ore',
    badge: '💰',
    name: '富矿战区',
    enName: 'Rich Ore Zone',
    desc: '开局资金 $8,500 且采矿 +35%，但敌军血量 +20%',
    enDesc: 'Start with $8,500 & +35% mining, hostiles +20% HP',
    scoreMul: 1.15,
  },
  {
    id: 'fortress_free',
    badge: '🛡',
    name: '要塞空降',
    enName: 'Fortress Drop',
    desc: '开局附赠 2 座前沿防御塔 + 1 台精锐旗舰',
    enDesc: 'Start with 2 bonus defense turrets + 1 elite flagship',
    scoreMul: 1.05,
  },
  {
    id: 'elite_foes',
    badge: '💀',
    name: '王牌敌潮',
    enName: 'Ace Vanguard',
    desc: '每波敌军领队以 Lv2 老兵出击，积分 ×1.35',
    enDesc: 'Enemy wave leaders spawn as Lv2 Veterans · Score ×1.35',
    scoreMul: 1.35,
  },
  // P1: 纳入 6 条高人气战区变异词缀扩大每日轮换池（6 -> 12 条，告别单调循环）
  {
    id: 'fast_build',
    badge: '⚙',
    name: '极速军工',
    enName: 'Turbo Build',
    desc: '基地建造与部队产速 ×1.60，快节奏防守反击',
    enDesc: 'Structure & unit production speed ×1.60',
    scoreMul: 1.08,
    skirmishMutator: 'fast_build',
  },
  {
    id: 'crate_rain',
    badge: '📦',
    name: '补给狂潮',
    enName: 'Crate Rain',
    desc: '中场战术补给箱 2.5 倍高频空投，抢箱爆兵翻盘',
    enDesc: '2.5× faster tactical crate drops across the battlefield',
    scoreMul: 1.12,
    skirmishMutator: 'crate_rain',
  },
  {
    id: 'hero_brawl',
    badge: '👑',
    name: '传奇领军',
    enName: 'Hero Vanguard',
    desc: '开局直接部署阵营传奇英雄（光棱指挥官 / 沃尔科夫）迎战敌潮',
    enDesc: 'Deploy your faction Legendary Hero right at Wave 0',
    scoreMul: 1.06,
    skirmishMutator: 'hero_brawl',
  },
  {
    id: 'proto_war',
    badge: '🛸',
    name: '原型混编',
    enName: 'Prototype War',
    desc: '开局缴获 1 台敌阵营试验旗舰，跨阵营混编死守！',
    enDesc: 'Start with a captured cross-faction flagship prototype!',
    scoreMul: 1.08,
    skirmishMutator: 'proto_war',
  },
  {
    id: 'storm_front',
    badge: '🌪',
    name: '天灾前线',
    enName: 'Storm Front',
    desc: '每 50 秒交替爆发离子风暴与极地暴风雪，积分 ×1.22',
    enDesc: 'Alternating Ion Storms & Polar Blizzards every 50s · Score ×1.22',
    scoreMul: 1.22,
    skirmishMutator: 'storm_front',
  },
  {
    id: 'ace_mania',
    badge: '★',
    name: '王牌狂潮',
    enName: 'Ace Mania',
    desc: '出厂直晋 Lv1 老兵且经验 ×2，极速蜕变金色王牌连队！',
    enDesc: 'Units deploy as Lv1 Veterans with 2× XP gain!',
    scoreMul: 1.10,
    skirmishMutator: 'ace_mania',
  },
];

export const DAILY_MUTATOR_MAP = Object.fromEntries(DAILY_MUTATORS.map(m => [m.id, m]));

const MAPS = ['standard', 'river', 'maze', 'plains', 'urban', 'arctic'];
const ENVS = [
  { tod: 'dusk', weather: 'rain', name: '暮色雷暴', enName: 'Dusk Storm' },
  { tod: 'night', weather: 'snow', name: '极夜暴雪', enName: 'Night Blizzard' },
  { tod: 'dawn', weather: 'mist', name: '破晓晨雾', enName: 'Dawn Mist' },
  { tod: 'day', weather: 'clear', name: '晴昼强攻', enName: 'Clear Skies' },
];

export function todayDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashDateKey(dateKey) {
  let h = 2166136261;
  const s = `FW-DAILY-${dateKey}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getDailyChallenge(dateKey = todayDateKey()) {
  const h = hashDateKey(dateKey);
  const seed = 100000 + (h % 899999);
  const map = MAPS[(h >>> 3) % MAPS.length];
  const faction = ((h >>> 6) & 1) ? 'enemy' : 'player';
  const env = ENVS[(h >>> 8) % ENVS.length];
  const idx1 = (h >>> 11) % DAILY_MUTATORS.length;
  let idx2 = (h >>> 15) % (DAILY_MUTATORS.length - 1);
  if (idx2 >= idx1) idx2++;
  const mutators = [DAILY_MUTATORS[idx1], DAILY_MUTATORS[idx2]];
  const scoreMul = +(mutators[0].scoreMul * mutators[1].scoreMul).toFixed(2);
  const parMedals = DAILY_PAR_MEDALS.map(m => ({
    id: m.id,
    icon: m.icon,
    nameZh: m.nameZh,
    nameEn: m.nameEn,
    target: Math.round(m.baseScore * scoreMul / 50) * 50,
    merit: m.merit,
  }));
  return {
    dateKey,
    seed,
    map,
    faction,
    tod: env.tod,
    weather: env.weather,
    envName: env.name,
    envEnName: env.enName,
    mutators,
    mutatorIds: mutators.map(m => m.id),
    scoreMul,
    parMedals,
  };
}

export function hasDailyMutator(world, id) {
  return !!world?.dailyChallenge?.mutatorIds?.includes(id);
}

function placeBuildingNear(world, side, type, cx, cy) {
  const def = BUILDINGS[type];
  if (!def) return null;
  const bx = Math.round(cx - def.w / 2), by = Math.round(cy - def.h / 2);
  for (let r = 0; r <= 14; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = bx + dx, ty = by + dy;
        let ok = true;
        for (let yy = 0; yy < def.h && ok; yy++) {
          for (let xx = 0; xx < def.w && ok; xx++) {
            if (!world.inBounds(tx + xx, ty + yy)) ok = false;
            else {
              const i = world.idx(tx + xx, ty + yy);
              if (world.tiles[i] !== T.GRASS || world.ore[i] > 0 || world.bgrid[i] !== -1) ok = false;
            }
          }
        }
        if (ok && world.unitsInFootprint(tx, ty, def.w, def.h).length === 0) {
          return world.addBuilding(side, type, tx, ty);
        }
      }
    }
  }
  return null;
}

export function applyDailyChallengeToWorld(world, challenge) {
  if (!world || !challenge) return;
  world.dailyChallenge = challenge;
  const side = 'player';
  const up = world.upgrades[side];
  const faction = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
  const yard = world.buildingsOf(side).find(b => b.type === 'yard') || world.buildingsOf(side)[0];
  const px = yard?.x ?? 18, py = yard?.y ?? 78;

  if (hasDailyMutator(world, 'hyper_cd')) {
    world.cdMul = world.cdMul || {};
    world.cdMul[side] = (world.cdMul[side] ?? 1) * 0.6;
  }
  if (hasDailyMutator(world, 'glass_cannon')) {
    up.fire = +(up.fire * 1.35).toFixed(3);
    world.playerUnitHpMul = +((world.playerUnitHpMul || 1) * 0.8).toFixed(3);
    for (const u of world.unitsOf(side)) {
      u.maxHp = Math.max(40, Math.round(u.maxHp * 0.8));
      u.hp = Math.min(u.hp, u.maxHp);
    }
  }
  if (hasDailyMutator(world, 'rich_ore')) {
    world.credits[side] = Math.max(world.credits[side], 8500);
    up.mine = +(up.mine * 1.35).toFixed(3);
  }
  if (hasDailyMutator(world, 'fortress_free')) {
    const t2 = faction === 'enemy' ? 'tesla' : 'railgun';
    placeBuildingNear(world, side, 'laser', px + 7, py - 4);
    placeBuildingNear(world, side, t2, px + 5, py - 7);
    // V68 附赠 1 座电厂承接 2 座高耗电防御塔，避免要塞空降开局即陷入低电惩罚
    placeBuildingNear(world, side, 'power', px - 4, py + 4);
    const heroType = faction === 'enemy' ? 'apoc' : 'titan';
    const spot = nearestOpen(world, Math.floor(px + 6), Math.floor(py - 5), 10);
    if (spot) {
      const u = world.addUnit(side, heroType, spot.x + 0.5, spot.y + 0.5);
      if (u) {
        u.dropPod = u.maxDropPod = 24;
        world.addXp(u, 260);
      }
    }
  }

  const sharedSkirmish = (challenge.mutators || [])
    .map(m => DAILY_MUTATOR_MAP[m.id]?.skirmishMutator)
    .filter(Boolean);
  if (sharedSkirmish.length) {
    applySkirmishMutators(world, sharedSkirmish);
  }

  if (challenge.weather) world.weather = challenge.weather;
  world.events.push({
    type: 'weatherShift',
    tod: challenge.tod,
    weather: challenge.weather,
    lightning: challenge.weather === 'rain',
  });
  world.events.push({
    type: 'dramaBanner',
    level: 'gold',
    title: `📅 每日战区挑战 · ${challenge.dateKey}`,
    titleEn: `📅 DAILY CHALLENGE · ${challenge.dateKey}`,
    sub: `${challenge.mutators.map(m => `${m.badge} ${m.name}`).join('  +  ')} · 积分倍率 ×${challenge.scoreMul}`,
    subEn: `${challenge.mutators.map(m => `${m.badge} ${m.enName}`).join('  +  ')} · Score ×${challenge.scoreMul}`,
  });
}
