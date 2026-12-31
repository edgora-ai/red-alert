// Red Alert L3 Weapons, Units, Unit Skills & Hero Ultimates Catalog
// Pure declarative data (zero imports from sim/render/audio).

import { TICK_RATE } from './gameConstants.js';

// 武器：cooldown 单位为 tick（30/s）；projSpeed 为瓦片/tick，0 = 即时命中
export const WEAPONS = {
  mg:        { name: '突击步枪',     dmg: 12,  dtype: 'bullet',  range: 4.5, cooldown: 18,  projSpeed: 0,    canAir: false, splash: 0 },
  rpg:       { name: '火箭筒',       dmg: 42,  dtype: 'missile', range: 5.5, cooldown: 36,  projSpeed: 0.35, canAir: true,  splash: 0.6 },
  cannon:    { name: '125mm滑膛炮',  dmg: 45,  dtype: 'shell',   range: 5.5, cooldown: 30,  projSpeed: 0.6,  canAir: false, splash: 0.5 },
  hcannon:   { name: '152mm重炮',    dmg: 68,  dtype: 'shell',   range: 5.5, cooldown: 40,  projSpeed: 0.6,  canAir: false, splash: 0.8 },
  aamissile: { name: '弹炮合一系统', dmg: 30,  dtype: 'missile', range: 6.5, cooldown: 24,  projSpeed: 0.45, canAir: true,  splash: 0 },
  cruise:    { name: '长剑巡航导弹', dmg: 145, dtype: 'missile', range: 11.5, minRange: 4, cooldown: 96, projSpeed: 0.32, canAir: false, splash: 1.9, buildingMul: 1.45 },
  beam:      { name: '粒子光束',     dmg: 75,  dtype: 'energy',  range: 7.5, cooldown: 48,  projSpeed: 0,    canAir: false, splash: 0, shieldMul: 2.0, cripple: 45, bonusShred: 1 },
  pods:      { name: '机载火箭巢',   dmg: 30,  dtype: 'missile', range: 5,   cooldown: 27,  projSpeed: 0.45, canAir: false, splash: 0.5 },
  laserT:    { name: '激光炮',       dmg: 38,  dtype: 'energy',  range: 6.5, cooldown: 27,  projSpeed: 0,    canAir: false, splash: 0 },
  samW:      { name: '防空导弹',     dmg: 60,  dtype: 'missile', range: 8.5, cooldown: 30,  projSpeed: 0.5,  canAir: true,  airOnly: true, splash: 0 },
  railW:     { name: '电磁轨道炮',   dmg: 130, dtype: 'shell',   range: 8,   cooldown: 60,  projSpeed: 1.2,  canAir: false, splash: 0, homing: true },
  mlrsW:     { name: '远程火箭弹',   dmg: 55,  dtype: 'missile', range: 10.5, minRange: 4, cooldown: 150, projSpeed: 0.32, canAir: false, splash: 1.2, burst: 6, burstCd: 5 },
  reaperW:   { name: '双联地狱火导弹', dmg: 62, burst: 2, burstCd: 5, dtype: 'missile', range: 8.5, cooldown: 66, projSpeed: 0.56, canAir: false, splash: 0.7, buildingMul: 1.35, bonusShred: 1 },
  sniperW:   { name: '反器材狙击枪', dmg: 70,  dtype: 'bullet',  range: 8.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, clearGarrison: 1 },
  titanW:    { name: '双联电磁轨道炮', dmg: 115, dtype: 'shell',   range: 8.5, cooldown: 85,  projSpeed: 1.1,  canAir: false, splash: 0.5, burst: 2, burstCd: 9, homing: true },
  teslaW:    { name: '磁暴电弧',     dmg: 85,  dtype: 'energy',  range: 6.5, cooldown: 75,  projSpeed: 0,    canAir: false, splash: 0, chain: 2, chainFall: 0.6, stun: 45, color: '#8fd4ff', jag: true },
  prismW:    { name: '光棱折射束',   dmg: 62,  dtype: 'energy',  range: 7.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, chain: 2, chainFall: 0.75, color: '#bfff9f' },
  mirageW:   { name: '光束狙击炮',   dmg: 85,  dtype: 'energy',  range: 6.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, color: '#c9f2ff' },
  kirovW:    { name: '重型航空炸弹', dmg: 80,  dtype: 'shell',   range: 4.5, cooldown: 45,  projSpeed: 0.45, canAir: false, splash: 1.1 },
  apocW:     { name: '双联反坦克导弹', dmg: 55, dtype: 'missile', range: 6,   cooldown: 55,  projSpeed: 0.55, canAir: true,  splash: 0.35, burst: 2, burstCd: 8 },
  ray:       { name: '弧光', dmg: 38, dtype: 'energy', range: 5, cooldown: 22, projSpeed: 0, canAir: true, splash: 0 },
  plasmaW:   { name: '等离子重炮',   dmg: 115, dtype: 'energy',  range: 8.0, cooldown: 42,  projSpeed: 0.5,  canAir: true,  splash: 1.0 },
  droneW:    { name: '舰载自爆机群', dmg: 65,  dtype: 'missile', range: 9.5, cooldown: 72,  projSpeed: 0.36, canAir: true,  splash: 1.0, burst: 4, burstCd: 8 },
  vanguardW: { name: '聚焦光棱手炮', dmg: 95,  dtype: 'energy',  range: 7.5, cooldown: 34,  projSpeed: 0,    canAir: true,  splash: 0, chain: 1, chainFall: 0.7, color: '#7ef9ff' },
  volkovW:   { name: '便携重型磁暴炮', dmg: 105, dtype: 'energy', range: 6.5, cooldown: 40, projSpeed: 0,    canAir: true,  splash: 0, chain: 2, chainFall: 0.65, stun: 28, color: '#ff8e4d', jag: true },
  flameW:    { name: '高压喷火器',   dmg: 38,  dtype: 'flame',   range: 3.8, cooldown: 22,  projSpeed: 0,    canAir: false, splash: 0.85, clearGarrison: 2, color: '#ff6e1f' },
  hoverMg:   { name: '双联气垫机炮', dmg: 18,  dtype: 'bullet',  range: 5.2, cooldown: 18,  projSpeed: 0,    canAir: true,  splash: 0 },
  teslaInfW: { name: '便携磁暴枪',   dmg: 46,  dtype: 'energy',  range: 4.8, cooldown: 44,  projSpeed: 0,    canAir: false, splash: 0, chain: 1, chainFall: 0.65, stun: 12, color: '#78d8ff', jag: true },
  droneClaw: { name: '破甲钻爪',     dmg: 64,  dtype: 'shell',   range: 1.7, cooldown: 24,  projSpeed: 0,    canAir: false, splash: 0, cripple: 60, bonusShred: 1, color: '#ff9642' },
  prismTowerW: { name: '串联光棱死光', dmg: 76, dtype: 'energy', range: 8.2, cooldown: 52,  projSpeed: 0,    canAir: false, splash: 0, refract: 2, refractRange: 3.4, refractFall: 0.55, color: '#88f8ff' },
};

// 单位：speed 瓦片/s，sight 瓦片，buildTime 秒
// producer：生产建筑；prereq：前置建筑；side：阵营限定（缺省双方可用）
export const UNITS = {
  rifle:    { name: '突击兵',         nameEn: 'Assault Rifleman',      cost: 150,  buildTime: 5,  hp: 120, armor: 'light', speed: 1.6, sight: 5, weapon: 'mg',  producer: 'barracks', inf: true },
  rocket:   { name: '火箭兵',         nameEn: 'Rocket Trooper',        cost: 300,  buildTime: 8,  hp: 100, armor: 'light', speed: 1.4, sight: 6, weapon: 'rpg', producer: 'barracks', inf: true },
  sniper:   { name: '幽灵狙击手',     nameEn: 'Ghost Sniper',          cost: 450,  buildTime: 10, hp: 90,  armor: 'light', speed: 1.4, sight: 9, weapon: 'sniperW', producer: 'barracks', inf: true, side: 'player', stealth: true },
  engineer: { name: '工程师',         nameEn: 'Combat Engineer',       cost: 500,  buildTime: 12, hp: 80,  armor: 'light', speed: 1.5, sight: 4, capture: true, buildingReach: 0.6, producer: 'barracks', inf: true },
  harvester:{ name: '驮马采矿车',     nameEn: 'Ore Harvester',         cost: 900,  buildTime: 18, hp: 550, armor: 'heavy', speed: 1.8, sight: 4, harvester: true, buildingReach: 1.2, producer: 'factory' },
  cheetah:  { name: '猎豹II主战坦克', nameEn: 'Cheetah II MBT',        cost: 800,  buildTime: 16, hp: 420, armor: 'heavy', speed: 2.2, sight: 6, weapon: 'cannon', producer: 'factory', side: 'player' },
  tyrant:   { name: '暴君重型坦克',   nameEn: 'Tyrant Heavy Tank',     cost: 1100, buildTime: 22, hp: 620, armor: 'heavy', speed: 1.8, sight: 6, weapon: 'hcannon', producer: 'factory', side: 'enemy' },
  hunter:   { name: '猎手弹炮合一',   nameEn: 'Hunter AA Guntruck',    cost: 700,  buildTime: 14, hp: 320, armor: 'light', speed: 2.6, sight: 7, weapon: 'aamissile', producer: 'factory' },
  mlrs:     { name: '雷霆远程火箭炮', nameEn: 'Thunder MLRS',          cost: 1600, buildTime: 26, hp: 300, armor: 'light', speed: 1.5, sight: 9, weapon: 'mlrsW', producer: 'factory', prereq: ['radar'] },
  longsword:{ name: '长剑巡航导弹车', nameEn: 'Longsword Cruise',      cost: 1300, buildTime: 26, hp: 340, armor: 'light', speed: 1.65, sight: 8.5, weapon: 'cruise', producer: 'factory', prereq: ['radar'], side: 'player' },
  aurora:   { name: '极光粒子束坦克', nameEn: 'Aurora Particle Tank',  cost: 1250, buildTime: 24, hp: 520, armor: 'heavy', speed: 2.0, sight: 7.5, weapon: 'beam', producer: 'factory', prereq: ['radar'], side: 'player' },
  reaper:   { name: '死神察打无人机', nameEn: 'Reaper UCAV',           cost: 2100, buildTime: 34, hp: 420, armor: 'air',   speed: 3.0, sight: 10, weapon: 'reaperW', producer: 'factory', prereq: ['radar'], fly: true, side: 'player' },
  ghost:    { name: '幽灵武装无人机', nameEn: 'Phantom Drone',         cost: 900,  buildTime: 18, hp: 230, armor: 'air',   speed: 3.2, sight: 8, weapon: 'pods', producer: 'factory', fly: true, prereq: ['radar'], side: 'player' },
  mcv:      { name: '基地车',         nameEn: 'Mobile Constr. Vehicle',cost: 2000, buildTime: 40, hp: 650, armor: 'heavy', speed: 1.5, sight: 5, deploys: 'yard', producer: 'factory' },
  titan:    { name: '泰坦重型机甲',   nameEn: 'Aegis Titan Mech',      cost: 3200, buildTime: 45, hp: 950, armor: 'heavy', speed: 1.5, sight: 8, weapon: 'titanW', producer: 'factory', prereq: ['radar', 'npower'], side: 'player' },
  prism:    { name: '光棱坦克',       nameEn: 'Prism Tank',            cost: 1200, buildTime: 20, hp: 420, armor: 'heavy', speed: 1.7, sight: 8, weapon: 'prismW', producer: 'factory', prereq: ['radar'], side: 'player' },
  mirage:   { name: '幻影坦克',       nameEn: 'Mirage Tank',           cost: 1450, buildTime: 24, hp: 450, armor: 'heavy', speed: 1.9, sight: 7, weapon: 'mirageW', producer: 'factory', prereq: ['radar'], side: 'player', stealth: true },
  kirov:    { name: '基洛夫重型飞艇', nameEn: 'Kirov Airship',         cost: 2400, buildTime: 30, hp: 1400, armor: 'air',  speed: 0.9, sight: 7, weapon: 'kirovW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'enemy' },
  apoc:     { name: '天启突击坦克',   nameEn: 'Apocalypse Tank',       cost: 2800, buildTime: 40, hp: 1150, armor: 'heavy', speed: 1.1, sight: 6.5, weapon: 'apocW', producer: 'factory', prereq: ['radar', 'npower'], side: 'enemy' },
  falcon:   { name: '白隼指挥机',     nameEn: 'Falcon Commander',      cost: 0, hp: 880, armor: 'heavy', speed: 3.6, sight: 10, weapon: 'ray' },
  gunship:  { name: '浮空炮艇「晨曦」', nameEn: 'Dawn Plasma Gunship', cost: 3800, buildTime: 40, hp: 1150, armor: 'air',  speed: 2.25, sight: 8.5, weapon: 'plasmaW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'player' },
  carrier:  { name: '空天航母「陨星」', nameEn: 'Meteor Sky Carrier',  cost: 5400, buildTime: 52, hp: 3200, armor: 'air', speed: 0.72, sight: 10.5, weapon: 'droneW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'enemy' },
  vanguard: { name: '光棱指挥官',     nameEn: 'Prism Commander',       cost: 1600, buildTime: 22, hp: 460, armor: 'light', speed: 2.3, sight: 9, weapon: 'vanguardW', producer: 'barracks', prereq: ['radar'], inf: true, side: 'player', uniqueHero: true, auraRadius: 5.5, auraFireRate: 1.15 },
  volkov:   { name: '磁暴突击英雄',   nameEn: 'Tesla Commando',        cost: 1600, buildTime: 22, hp: 580, armor: 'heavy', speed: 2.0, sight: 8, weapon: 'volkovW',   producer: 'barracks', prereq: ['radar'], inf: true, side: 'enemy',  uniqueHero: true, auraRadius: 5.5, auraArmorMul: 0.85 },
  flamer:        { name: '烈焰喷火兵',     nameEn: 'Flame Trooper',          cost: 400, buildTime: 9,  hp: 165, armor: 'light', speed: 1.55, sight: 6, weapon: 'flameW',  producer: 'barracks', inf: true },
  hovercraft:    { name: '气垫突击登陆艇', nameEn: 'Amphibious Hovercraft',  cost: 900, buildTime: 14, hp: 460, armor: 'heavy', speed: 2.8,  sight: 7, weapon: 'hoverMg', producer: 'factory', amphibious: true, transportCap: 6 },
  tesla_trooper: { name: '磁暴步兵',       nameEn: 'Tesla Trooper',          cost: 600, buildTime: 11, hp: 210, armor: 'heavy', speed: 1.5,  sight: 6.5, weapon: 'teslaInfW', producer: 'barracks', prereq: ['factory'], side: 'enemy', inf: true, uncrushable: true },
  terror_drone:  { name: '恐怖自爆蜘蛛',   nameEn: 'Terror Drone',           cost: 750, buildTime: 12, hp: 195, armor: 'light', speed: 3.4,  sight: 7,   weapon: 'droneClaw', producer: 'factory',  prereq: ['radar'],   side: 'enemy' },
};

// M5 高阶兵种机制参数（架设模式 / 伏击暴击 / 偏导护盾 / 建筑克星）
export const UNIT_SKILLS = {
  siege: { units: ['mlrs', 'longsword'], rangeBonus: 2.5, cdMul: 0.8 },
  mirage: { ambushMul: 1.5 },
  titan: { maxShield: 250, regenDelay: 5 * TICK_RATE, regenRate: 25 },
  vanguard: { maxShield: 120 },
  gunship: { maxShield: 220 },
  carrier: { maxShield: 450, aaDmgMul: 0.72 },
  kirov: { buildingMul: 1.35, crashDmg: 360, crashRadius: 3.5 },
};

// 终极英雄单位主动大招（非星核模式按 W 或底部指挥坞大招键施放）
export const HERO_SKILLS = {
  titan: {
    id: 'railbeam', name: '电磁贯穿炮', hotkey: 'W',
    cooldown: 28 * TICK_RATE, range: 11.5, width: 1.8, dmg: 320, stun: 45,
    desc: '蓄能发射横贯 11.5 格的巨型青色电磁光柱，穿透沿途全部敌军并附加 1.5s 瘫痪',
  },
  apoc: {
    id: 'juggernaut', name: '聚变冲锋', hotkey: 'W',
    cooldown: 25 * TICK_RATE, duration: 5 * TICK_RATE, speedMul: 1.75, dmgMul: 0.45, ramRadius: 2.2, ramDmg: 140,
    desc: '5s 内引燃核融推进器：移速 +75%、减伤 55%，并对周边敌军持续引爆烈焰冲撞',
  },
  carrier: {
    id: 'swarm', name: '蜂群突袭', hotkey: 'W',
    cooldown: 26 * TICK_RATE, range: 10.5, strikes: 6, dmg: 95,
    desc: '释放 6 架舰载拦截机齐射俯冲，对 10.5 格内敌军发动高能激光风暴',
  },
  gunship: {
    id: 'plasmaburst', name: '等离子裂空齐射', shortName: '等离子齐射', hotkey: 'W',
    cooldown: 26 * TICK_RATE, range: 10.0, salvos: 5, dmg: 115, radius: 2.2, shieldRestore: true,
    desc: '向目标扇区倾泻 5 发高能等离子光束齐射（10 格射程 · 2.2 格溅射），并瞬间回满 220 偏导护盾',
  },
  kirov: {
    id: 'carpet', name: '地狱毯式轰炸', hotkey: 'W',
    cooldown: 26 * TICK_RATE, bombs: 5, step: 1.55, dmg: 145, radius: 2.6,
    desc: '沿航向连续投掷 5 枚高爆燃烧航弹，掀起 8 格连环烈焰轰炸带',
  },
  vanguard: {
    id: 'prismnova', name: '光棱超载新星', shortName: '光棱新星', hotkey: 'W',
    cooldown: 22 * TICK_RATE, radius: 4.8, dmg: 190, stun: 36, heal: 110, overclockTicks: 4 * TICK_RATE,
    desc: '释放 360° 聚焦光棱脉冲（4.8 格 190 伤害 + 1.2s 瘫痪），并急救周围友军 110 耐久与 4s 超频',
  },
  volkov: {
    id: 'teslastorm', name: '高压磁暴风暴', shortName: '磁暴风暴', hotkey: 'W',
    cooldown: 22 * TICK_RATE, radius: 5.2, targets: 6, dmg: 210, stun: 54, shieldTicks: 3 * TICK_RATE,
    desc: '引爆 5.2 格连环高压磁暴电弧（最多打击 6 名敌人 210 伤 + 1.8s 瘫痪），自身获 3s 铁幕护甲',
  },
};
