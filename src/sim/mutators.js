// V98 自定义遭遇战变异规则与一键战局种子分享（纯模拟层，零 DOM / 零随机 / 100% 确定性）
import { TICK_RATE } from '../config.js';

export const SKIRMISH_MUTATORS = [
  {
    id: 'rich_ore',
    icon: '⛏',
    nameZh: '富矿×1.5',
    nameEn: 'Rich Ore ×1.5',
    descZh: '全图矿车采矿收益 ×1.50，节奏全面提速',
    descEn: 'All ore harvest yield ×1.50 for faster economy',
  },
  {
    id: 'fast_build',
    icon: '⚡',
    nameZh: '极速军工',
    nameEn: 'Turbo Build ×1.6',
    descZh: '建筑建造、兵营与工厂产速 ×1.60',
    descEn: 'Structure & unit production speed ×1.60',
  },
  {
    id: 'lethal',
    icon: '💥',
    nameZh: '高杀伤',
    nameEn: 'Lethal ×1.35',
    descZh: '全部武器伤害 ×1.35，操作与站位决胜瞬间',
    descEn: 'All weapon damage ×1.35 — sharp micro decides fights',
  },
  {
    id: 'no_super',
    icon: '🚫',
    nameZh: '禁超武',
    nameEn: 'No Superweapons',
    descZh: '禁用天基离子炮与战术核弹，纯粹装甲博弈',
    descEn: 'Disable Ion Cannon & Nuke — pure tactical combat',
  },
  {
    id: 'double_funds',
    icon: '💰',
    nameZh: '双倍资金',
    nameEn: '2× Funds',
    descZh: '开局全员启动资金翻倍，直奔中后期重装对抗',
    descEn: 'Double starting credits for every commander',
  },
  {
    id: 'no_fog',
    icon: '👁',
    nameZh: '全图透视',
    nameEn: 'Reveal Map',
    descZh: '移除战争迷雾，全场透明博弈与战术推演',
    descEn: 'Remove Fog of War for open-map tactics & sandbox testing',
  },
  {
    id: 'crate_rain',
    icon: '📦',
    nameZh: '补给狂潮',
    nameEn: 'Crate Rain',
    descZh: '中场空投补给箱 2.5 倍高频投放（同屏最多 5 箱），抢箱肉搏爽度翻倍',
    descEn: '2.5× faster tactical crate drops (up to 5 active) — frantic midfield brawls',
  },
  {
    id: 'hero_brawl',
    icon: '👑',
    nameZh: '英雄开局',
    nameEn: 'Hero Vanguard',
    descZh: '开局各方直接部署阵营传奇特种英雄（光棱指挥官 / 沃尔科夫），首分钟即享英雄大招对抗',
    descEn: 'Every commander starts with their faction Legendary Hero (Vanguard / Volkov) on the field',
  },
  {
    id: 'sudden_tech',
    icon: '🚀',
    nameZh: '全科技快攻',
    nameEn: 'Tech Rush',
    descZh: '开局赠 +$3,000 且预建兵营与雷达站，跳过慢热直奔高科重装大决战',
    descEn: '+$3,000 bonus & pre-built Barracks + Radar — jump straight into high-tech warfare',
  },
  {
    id: 'super_frenzy',
    icon: '☢',
    nameZh: '超武狂欢',
    nameEn: 'Superweapon Chaos',
    descZh: '全员开局解锁离子炮/核弹且冷却缩减至 60s，45 秒后迎来终极轨道对轰！',
    descEn: 'Ion Cannon & Nuke unlocked at start with 60s cooldown (first strike ready at 45s)',
  },
  {
    id: 'proto_war',
    icon: '🛸',
    nameZh: '原型机乱战',
    nameEn: 'Prototype War',
    descZh: '开局各方缴获 1 台敌阵营试验旗舰（天启/基洛夫 或 泰坦/晨曦炮艇），跨阵营混编激战！',
    descEn: 'Every commander starts with a stolen cross-faction flagship prototype for wild mixed-tech battles!',
  },
  {
    id: 'storm_front',
    icon: '🌪',
    nameZh: '极端天象',
    nameEn: 'Storm Front',
    descZh: '任意地图每 50 秒交替爆发离子风暴（能量火力 +15% + 雷暴充能）与极地暴风雪（视野 -2 格）！',
    descEn: 'Alternating Ion Storms (+15% energy DMG) & Polar Blizzards (-2 vision) strike any map every 50s!',
  },
  {
    id: 'ace_mania',
    icon: '★',
    nameZh: '王牌狂潮',
    nameEn: 'Ace Mania ×2 XP',
    descZh: '所有战斗单位出厂直晋 ★Lv1 老兵且经验获取 ×2，极速蜕变为脱战自修的金色 ★Lv3 精英王牌！',
    descEn: 'All combat units spawn at ★Lv1 Veteran with 2× XP gain — rapid Lv3 Ace promotions & auto-repair!',
  },
];

export const MUTATOR_MAP = Object.fromEntries(SKIRMISH_MUTATORS.map(m => [m.id, m]));

export function sanitizeMutators(input) {
  const raw = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,\s+]+/)
      : [];
  const picked = new Set();
  for (const token of raw) {
    const id = String(token || '').trim().toLowerCase();
    if (MUTATOR_MAP[id]) picked.add(id);
  }
  return SKIRMISH_MUTATORS.map(m => m.id).filter(id => picked.has(id));
}

export function parseMutatorsParam(str) {
  return sanitizeMutators(str);
}

export function applySkirmishMutators(world, ids) {
  const active = sanitizeMutators(ids);
  world.mutators = active;
  world.prodSpeedMul = world.prodSpeedMul || 1;
  world.mutatorDmgMul = world.mutatorDmgMul || 1;
  world.noSuperweapons = !!world.noSuperweapons;
  world.noFog = !!world.noFog;
  if (!active.length) return active;

  for (const id of active) {
    if (id === 'rich_ore') {
      for (const side of world.sideIds) {
        if (world.upgrades[side]) world.upgrades[side].mine = +(world.upgrades[side].mine * 1.5).toFixed(3);
      }
    } else if (id === 'fast_build') {
      world.prodSpeedMul = +(world.prodSpeedMul * 1.6).toFixed(3);
    } else if (id === 'lethal') {
      world.mutatorDmgMul = +(world.mutatorDmgMul * 1.35).toFixed(3);
    } else if (id === 'no_super') {
      world.noSuperweapons = true;
      for (const side of world.sideIds) {
        world.upgrades[side]?.owned?.delete?.('super');
      }
    } else if (id === 'double_funds') {
      for (const side of world.sideIds) {
        world.credits[side] = Math.round((world.credits[side] || 0) * 2);
      }
    } else if (id === 'no_fog') {
      world.noFog = true;
      if (world.fog) {
        world.fog.fill(2);
        world.fogVersion = (world.fogVersion || 0) + 1;
      }
    } else if (id === 'crate_rain') {
      world.crateIntervalMul = 0.4;
      world.crateMaxActive = 5;
      if (Number.isFinite(world.nextCrateAt)) {
        world.nextCrateAt = Math.min(world.nextCrateAt, 15 * TICK_RATE);
      }
      if (Number.isFinite(world.nextObjectiveAt)) {
        world.nextObjectiveAt = Math.min(world.nextObjectiveAt, 35 * TICK_RATE);
      }
    } else if (id === 'hero_brawl') {
      for (const side of world.sideIds) {
        const fac = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
        const heroType = fac === 'enemy' ? 'volkov' : 'vanguard';
        if (world.unitsOf(side).some(u => u.type === heroType)) continue;
        const hub = world.buildingsOf(side)[0];
        if (!hub) continue;
        const hx = Math.max(2, Math.min(world.w - 2, hub.x + (hub.x < world.w / 2 ? 3.2 : -3.2)));
        const hy = Math.max(2, Math.min(world.h - 2, hub.y + (hub.y < world.h / 2 ? 3.2 : -3.2)));
        world.addUnit(side, heroType, hx, hy);
      }
    } else if (id === 'sudden_tech') {
      for (const side of world.sideIds) {
        world.credits[side] = (world.credits[side] || 0) + 3000;
        const blds = world.buildingsOf(side);
        const hub = blds[0];
        if (!hub) continue;
        const placeNear = (type, allowDuplicate = false) => {
          if (!allowDuplicate && world.buildingsOf(side).some(b => b.type === type)) return;
          for (let r = 3; r <= 7; r++) {
            for (let dy = -r; dy <= r; dy++) {
              for (let dx = -r; dx <= r; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                const tx = hub.tx + dx, ty = hub.ty + dy;
                if (world.canPlace?.(side, type, tx, ty)) {
                  world.addBuilding(side, type, tx, ty);
                  return;
                }
              }
            }
          }
        };
        placeNear('power', true);
        placeNear('power', true);
        placeNear('barracks');
        placeNear('radar');
        world.updatePower?.(side);
      }
    } else if (id === 'super_frenzy' && !world.noSuperweapons) {
      world.superCdMul = 0.35;
      for (const side of world.sideIds) {
        world.upgrades[side]?.owned?.add?.('super');
        world.superCd[side] = Math.min(world.superCd[side] || 45 * TICK_RATE, 45 * TICK_RATE);
      }
    } else if (id === 'proto_war') {
      for (const side of world.sideIds) {
        const fac = world.sides[side]?.faction === 'enemy' ? 'enemy' : 'player';
        const protoType = fac === 'enemy'
          ? (world.rng() < 0.5 ? 'titan' : 'gunship')
          : (world.rng() < 0.5 ? 'apoc' : 'kirov');
        const hub = world.buildingsOf(side)[0];
        if (!hub) continue;
        const px = Math.max(3, Math.min(world.w - 3, hub.x + (hub.x < world.w / 2 ? 4.2 : -4.2)));
        const py = Math.max(3, Math.min(world.h - 3, hub.y + (hub.y < world.h / 2 ? 2.4 : -2.4)));
        const u = world.addUnit(side, protoType, px, py);
        if (u) world.addXp(u, 140);
      }
      if (Number.isFinite(world.nextObjectiveAt)) {
        world.nextObjectiveAt = Math.min(world.nextObjectiveAt, 40 * TICK_RATE);
      }
    } else if (id === 'storm_front') {
      world.stormFront = true;
    } else if (id === 'ace_mania') {
      world.aceMania = true;
      world.xpBonusMul ??= {};
      for (const side of world.sideIds) {
        world.xpBonusMul[side] = +((world.xpBonusMul[side] || 1) * 2).toFixed(3);
      }
      for (const u of world.entities.values()) {
        if (!u.dead && u.kind === 'unit' && u.weapon && (u.level || 0) === 0) {
          const mul = world.xpBonusMul[u.side] || 1;
          world.addXp(u, Math.ceil(240 / mul));
        }
      }
    }
  }
  return active;
}

export function formatMutatorIcons(ids) {
  return sanitizeMutators(ids).map(id => MUTATOR_MAP[id].icon).join('');
}

export function formatMutatorLabels(ids, en = false) {
  return sanitizeMutators(ids)
    .map(id => `${MUTATOR_MAP[id].icon} ${en ? MUTATOR_MAP[id].nameEn : MUTATOR_MAP[id].nameZh}`)
    .join(' · ');
}

export function buildSeedShareQuery({ mode = 'classic', map = 'standard', diff = 'normal', fund = 5000, grace = 1, seed = 2333, mutators = [], doctrine = null, faction = 'player' } = {}) {
  const q = new URLSearchParams();
  if (mode) q.set('mode', String(mode));
  if (map) q.set('map', String(map));
  if (diff) q.set('diff', String(diff));
  if (Number(seed) > 0) q.set('seed', String(Math.floor(Number(seed))));
  if (Number(fund) && Number(fund) !== 5000) q.set('fund', String(Number(fund)));
  if (Number.isFinite(Number(grace)) && Number(grace) !== 1) q.set('grace', String(Number(grace)));
  if (faction === 'enemy') q.set('faction', 'enemy');
  if (doctrine) q.set('doctrine', String(doctrine));
  const cleanMuts = sanitizeMutators(mutators);
  if (cleanMuts.length) q.set('mut', cleanMuts.join(','));
  const s = q.toString();
  return s ? `?${s}` : '';
}
