// Red Alert L3 Buildings, Tech Upgrades & Commander Support Powers Catalog
// Pure declarative data (zero imports from sim/render/audio).

import { TICK_RATE } from './gameConstants.js';
import { UNITS } from './unitCatalog.js';

// 建筑：power 正=供电 负=耗电；produces 指可生产的单位/建筑列表
export const BUILDINGS = {
  yard:     { name: '建造厂',       nameEn: 'Construction Yard', cost: 2000, buildTime: 40, w: 3, h: 3, hp: 1200, power: -20, sight: 6, produces: ['power', 'refinery', 'barracks', 'factory', 'radar', 'npower', 'laser', 'sam', 'prism_tower', 'tesla', 'railgun', 'repair'] },
  power:    { name: '燃气电厂',     nameEn: 'Power Plant',       cost: 600,  buildTime: 12, w: 2, h: 2, hp: 600,  power: 100,  sight: 4 },
  npower:   { name: '核电站',       nameEn: 'Nuclear Reactor',   cost: 1200, buildTime: 24, w: 3, h: 3, hp: 750,  power: 250,  sight: 4, prereq: ['radar'] },
  refinery: { name: '矿石精炼厂',   nameEn: 'Ore Refinery',      cost: 1800, buildTime: 30, w: 3, h: 2, hp: 1000, power: -40,  sight: 5, grants: 'harvester', refinery: true },
  barracks: { name: '兵营',         nameEn: 'Barracks',          cost: 500,  buildTime: 10, w: 2, h: 2, hp: 750,  power: -20,  sight: 5 },
  factory:  { name: '战车工厂',     nameEn: 'War Factory',       cost: 1800, buildTime: 32, w: 3, h: 3, hp: 1100, power: -30,  sight: 5, prereq: ['barracks'] },
  radar:    { name: '雷达站',       nameEn: 'Radar Spire',       cost: 1200, buildTime: 20, w: 2, h: 2, hp: 850,  power: -50,  sight: 10, prereq: ['factory'] },
  laser:    { name: '激光防御塔',   nameEn: 'Laser Turret',      cost: 800,  buildTime: 14, w: 1, h: 1, hp: 550,  power: -30,  sight: 7, weapon: 'laserT', defense: true },
  sam:      { name: '防空导弹阵地', nameEn: 'SAM Battery',       cost: 700,  buildTime: 12, w: 1, h: 1, hp: 500,  power: -20,  sight: 9, weapon: 'samW', defense: true },
  railgun:  { name: '电磁轨道炮塔', nameEn: 'Railgun Tower',     cost: 1400, buildTime: 24, w: 1, h: 1, hp: 650,  power: -60,  sight: 8, weapon: 'railW', defense: true, prereq: ['radar'] },
  repair:   { name: '无人修理厂',   nameEn: 'Repair Bay',        cost: 900,  buildTime: 16, w: 2, h: 2, hp: 800,  power: -25,  sight: 5, prereq: ['factory'], repair: true },
  prism_tower: { name: '光棱防御塔', nameEn: 'Prism Tower',      cost: 1100, buildTime: 20, w: 1, h: 1, hp: 700, power: -55, sight: 8.5, weapon: 'prismTowerW', defense: true, prereq: ['radar'], side: 'player' },
  tesla:    { name: '磁暴线圈',     nameEn: 'Tesla Coil',        cost: 1100, buildTime: 20, w: 1, h: 1, hp: 700,  power: -60,  sight: 7.5, weapon: 'teslaW', defense: true, prereq: ['radar'], side: 'enemy' },
  outpost:    { name: '中立补给站',   nameEn: 'Supply Outpost',       cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 1100, power: 0,    sight: 6,  neutral: true },
  derrick:    { name: '战略油井',     nameEn: 'Tech Oil Derrick',     cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 900,  power: 0,    sight: 6,  neutral: true, oilIncome: 75, captureBonus: 500 },
  uplink:     { name: '科技卫星站',   nameEn: 'Tech Satellite Uplink',cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 850,  power: 0,    sight: 13, neutral: true, techUplink: true },
  bridge_hut: { name: '桥梁维修小屋', nameEn: 'Bridge Repair Hut',    cost: 0,    buildTime: 0,  w: 1, h: 1, hp: 9999, power: 0,    sight: 5,  neutral: true, bridgeHut: true, indestructible: true },
  bunker_civ: { name: '城市战术堡垒', nameEn: 'Urban Garrison Bunker',cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 1400, power: 0,    sight: 7,  neutral: true, garrisonCap: 6, garrisonDmgMul: 0.65, garrisonRangeBonus: 2.2 },
  fuel_depot: { name: '战地油料弹药堆', nameEn: 'Explosive Fuel Depot', cost: 0,  buildTime: 0,  w: 1, h: 1, hp: 90,   power: 0,    sight: 2,  neutral: true, explosiveTrap: true, blastDmg: 270, blastRadius: 4.2 },
  hospital:   { name: '战地野战医院',   nameEn: 'Tech Field Hospital',  cost: 0,  buildTime: 0,  w: 2, h: 2, hp: 950,  power: 0,    sight: 6,  neutral: true, fieldHospital: true },
};

// 全局科技升级：雷达站研发，一次购买全军永久生效
export const UPGRADES = {
  ap:        { name: '精准弹药',   cost: 1500, buildTime: 30, producer: 'radar', effect: 'fire',  value: 1.2,  desc: '全军火力 +20%' },
  composite: { name: '复合装甲',   cost: 1800, buildTime: 35, producer: 'radar', prereq: ['ap'], effect: 'armor', value: 1 / 1.2, desc: '全军承受伤害 -17%' },
  engine:    { name: '引擎强化',   cost: 1200, buildTime: 25, producer: 'radar', effect: 'speed', value: 1.25, desc: '全军机动 +25%' },
  mining:    { name: '采矿优化',   cost: 1500, buildTime: 30, producer: 'radar', prereq: ['refinery'], effect: 'mine', value: 1.3, desc: '采矿效率 +30%' },
  bunker:    { name: '装甲工事',   cost: 1600, buildTime: 35, producer: 'radar', prereq: ['factory'], effect: 'barmor', value: 1 / 1.3, desc: '建筑承受伤害 -23%' },
  super:     { name: '轨道打击授权', cost: 2500, buildTime: 45, producer: 'radar', prereq: ['npower'], effect: 'super', desc: '解锁阵营超级武器（蓝军天基离子炮 / 红军战术核导弹，V 键 / 侧栏按钮，180s 冷却）' },
  lens:      { name: '聚焦透镜',   cost: 900,  buildTime: 30, producer: 'radar', prereq: ['npower'], side: 'player', effect: 'wfire', value: 1.25, affects: ['prismW', 'prismTowerW', 'beam', 'mirageW', 'vanguardW'], desc: '光棱坦克/光棱塔/粒子束/幻影/光棱指挥官武器伤害 +25%' },
  overload:  { name: '磁暴过载',   cost: 900,  buildTime: 30, producer: 'radar', prereq: ['npower'], side: 'enemy', effect: 'wfire', value: 1.25, affects: ['teslaW', 'volkovW', 'teslaInfW'], desc: '磁暴线圈、磁暴步兵与磁暴突击英雄武器伤害 +25%' },
};

for (const [item, { producer }] of Object.entries({ ...UNITS, ...UPGRADES })) {
  if (producer) (BUILDINGS[producer].produces ??= []).push(item);
}

// 单位/建筑建造时间换算（秒 → tick）
export function buildTicks(def) {
  return Math.max(1, Math.round(def.buildTime * TICK_RATE));
}

// M5 指挥官支援技能（蓝军：卫星扫描/电磁脉冲/精导空袭；红军：前沿空降/战术铁幕/饱和炮击）
export const POWERS = {
  scan: {
    id: 'scan', side: 'player', name: '卫星扫描', hotkey: 'F2',
    cooldown: 45 * TICK_RATE, startCd: 15 * TICK_RATE,
    radius: 10, duration: 12 * TICK_RATE, color: '#59e9ff',
    desc: '全图任意点反隐形、揭开 10 格视野并标记敌军受伤害 +15%（12s）',
  },
  emp: {
    id: 'emp', side: 'player', name: '电磁脉冲', hotkey: 'F3',
    cooldown: 90 * TICK_RATE, startCd: 45 * TICK_RATE,
    radius: 4.5, stun: 105, color: '#7ef7ff',
    desc: '瘫痪 4.5 格内敌方载具与防御塔 3.5s 并清除能量护盾',
  },
  airstrike: {
    id: 'airstrike', side: 'player', name: '精导空袭', hotkey: 'F4',
    cooldown: 70 * TICK_RATE, startCd: 45 * TICK_RATE,
    radius: 3.4, bombs: 4, dmg: 240, splash: 2.8, color: '#4ef6ff',
    desc: '呼唤双机超音速战机低空掠袭，沿航向投掷 4 枚精导集束航弹并引燃林火',
  },
  paradrop: {
    id: 'paradrop', side: 'enemy', name: '前沿空降', hotkey: 'F2',
    cooldown: 90 * TICK_RATE, startCd: 40 * TICK_RATE,
    radius: 2.6, units: ['rifle', 'rifle', 'rifle', 'rifle', 'rocket', 'rocket'], color: '#ff9a4d',
    desc: '向目标区域空降 4 名突击兵与 2 名火箭兵',
  },
  ironcurtain: {
    id: 'ironcurtain', side: 'enemy', name: '战术铁幕', hotkey: 'F3',
    cooldown: 85 * TICK_RATE, startCd: 45 * TICK_RATE,
    radius: 4.2, duration: 4 * TICK_RATE, dmgMul: 0.3, color: '#ff5268',
    desc: '4.2 格内友方载具 4s 内减伤 70%',
  },
  barrage: {
    id: 'barrage', side: 'enemy', name: '饱和炮击', hotkey: 'F4',
    cooldown: 80 * TICK_RATE, startCd: 50 * TICK_RATE,
    radius: 4.6, rockets: 8, dmg: 100, splash: 2.0, color: '#ff7b38',
    desc: '向 4.6 格目标区倾泻 8 发重型喀秋莎高爆燃烧火箭，覆盖压制并引燃林火',
  },
};
