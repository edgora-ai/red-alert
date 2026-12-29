// L3 Red Alert Game Data — Sub-Faction Field Protocol Specs & Pure Readiness Query
// Declarative data consumed downward by L4 `src/sim/doctrines.js` and sibling L3 `src/data/alertRules.js`.

import { TICK_RATE } from '../config.js';

export const DOCTRINE_PROTOCOLS = {
  prism_div: {
    id: 'prism_overdrive',
    doctrineId: 'prism_div',
    icon: '💎',
    color: '#6df6ff',
    nameZh: '光棱谐振过载',
    nameEn: 'Prism Overdrive',
    shortZh: '光棱过载',
    shortEn: 'Prism Boost',
    descZh: '8s 内全军光棱/激光单位与光棱/激光塔攻速 +28% 且炮塔停电照常超频开火（射程 +2）',
    descEn: '8s: +28% ROF for all Prism/Laser units & towers, plus blackout-immune +2 range turret overcharge',
    cooldown: 75 * TICK_RATE,
    startCd: 40 * TICK_RATE,
    duration: 8 * TICK_RATE,
    radius: 6.0,
  },
  aegis_armor: {
    id: 'nanite_dome',
    doctrineId: 'aegis_armor',
    icon: '🛡',
    color: '#65f5b8',
    nameZh: '纳米战地抢修罩',
    nameEn: 'Nanite Repair Dome',
    shortZh: '纳米抢修',
    shortEn: 'Nanite Dome',
    descZh: '在前线集群 7 格内瞬间恢复 +220 耐久、充满护盾、净化破甲压制，并赋予 2.5s 铁壁减伤与 3.5s 超频反击',
    descEn: 'Restores +220 HP, refills shields, cleanses Shred/Suppression & grants 2.5s Aegis Shield + 3.5s Overclock within 7 tiles',
    cooldown: 75 * TICK_RATE,
    startCd: 40 * TICK_RATE,
    duration: 3 * TICK_RATE,
    radius: 7.0,
  },
  skyborne: {
    id: 'orbital_wing',
    doctrineId: 'skyborne',
    icon: '✈',
    color: '#57d8ff',
    nameZh: '空天侦察增援',
    nameEn: 'Skyborne Wing Drop',
    shortZh: '空天增援',
    shortEn: 'Wing Drop',
    descZh: '揭开 12 格反隐扫描视野 10s，全军空军 8s 超频提速，并空降 2 架幽灵武装无人机！',
    descEn: 'Reveals 12-tile anti-stealth scan (10s), overclocks all aircraft (8s) & drops 2 Ghost Drones!',
    cooldown: 80 * TICK_RATE,
    startCd: 45 * TICK_RATE,
    duration: 8 * TICK_RATE,
    radius: 12.0,
  },
  iron_tide: {
    id: 'steel_curtain',
    doctrineId: 'iron_tide',
    icon: '⚙',
    color: '#ff6678',
    nameZh: '钢铁洪流冲锋',
    nameEn: 'Red Steel Rush',
    shortZh: '钢铁洪流',
    shortEn: 'Steel Rush',
    descZh: '4.5s 内全军重型装甲与矿车获得铁幕减伤（-70%）+ 25% 移速与攻速超频冲锋！',
    descEn: '4.5s: all heavy armor & harvesters gain Iron Curtain (-70% DMG taken) + 25% overclock rush!',
    cooldown: 75 * TICK_RATE,
    startCd: 42 * TICK_RATE,
    duration: Math.round(4.5 * TICK_RATE),
    radius: 6.2,
  },
  scorched_nuke: {
    id: 'thermobaric',
    doctrineId: 'scorched_nuke',
    icon: '☢',
    color: '#ff8a38',
    nameZh: '温压燃烧齐射',
    nameEn: 'Thermobaric Salvo',
    shortZh: '温压齐射',
    shortEn: 'Thermobaric',
    descZh: '向敌阵核心倾泻 4.6 格温压燃爆（135 伤 + 破甲×2 + 清楼 2 人 + 留弹坑焚林）',
    descEn: '4.6-tile thermobaric blast (135 DMG, Shred ×2, clears 2 bunker troops, craters & ignites forests)',
    cooldown: 80 * TICK_RATE,
    startCd: 48 * TICK_RATE,
    duration: 3 * TICK_RATE,
    radius: 4.6,
  },
  shadow_raider: {
    id: 'phantom_smoke',
    doctrineId: 'shadow_raider',
    icon: '⚡',
    color: '#c294ff',
    nameZh: '幽灵烟幕突袭',
    nameEn: 'Phantom Smoke Raid',
    shortZh: '幽灵突袭',
    shortEn: 'Smoke Raid',
    descZh: '展开双联战术遮蔽烟幕，并赋予全军地面战力 6.5s 超频机动与首击 +35% 伏击暴击！',
    descEn: 'Deploys twin tactical smoke screens & empowers ground forces with 6.5s overclock + +35% ambush strike!',
    cooldown: 70 * TICK_RATE,
    startCd: 38 * TICK_RATE,
    duration: Math.round(6.5 * TICK_RATE),
    radius: 4.4,
  },
};

export function getDoctrineProtocol(world, side) {
  if (!world || !side || world.rift) return null;
  const doc = world.subFaction?.[side];
  if (!doc?.id) return null;
  const spec = DOCTRINE_PROTOCOLS[doc.id];
  if (!spec) return null;
  const cdTicks = Math.max(0, world.doctrineCd?.[side] ?? 0);
  const activeTicks = Math.max(0, world.doctrineActive?.[side] ?? 0);
  return {
    spec,
    doctrine: doc,
    cdTicks,
    activeTicks,
    ready: cdTicks <= 0 && !world.winner,
  };
}
