// 全部平衡数据：瓦片/地形/武器/单位/建筑/经济（纯数据，无逻辑）

export const TILE = 32;        // 每瓦片逻辑像素
export const TICK_RATE = 30;   // 逻辑帧率
export const MAP_W = 96;
export const MAP_H = 96;

// 地形类型（HIGH = 战略高地台地：可通行与筑防，提供 +15% 射程、+12% 俯射伤害与 +2 视野）
export const T = { GRASS: 0, TREE: 1, ROCK: 2, WATER: 3, ORE: 4, HIGH: 5 };
export const PASSABLE = { [T.GRASS]: true, [T.TREE]: false, [T.ROCK]: false, [T.WATER]: false, [T.ORE]: true, [T.HIGH]: true };

// PR #23 战略地形与中立设施规则参数
export const TERRAIN_RULES = {
  highGround: { rangeMul: 1.15, dmgMul: 1.12, sightBonus: 2 },
  bridge: { hp: 1200, yStart: 44, yEnd: 51 },
  derrick: { captureBonus: 500, income: 75 },
  uplink: { cdMul: 0.80, speedMul: 1.10 },
  hospital: { globalHeal: 6, nearRadius: 6, nearHeal: 18 },
  garrison: { cap: 6, dmgMul: 0.65, rangeBonus: 2.2, cdMul: 0.85 },
};

// 伤害类型 → 护甲类型 克制倍率
export const DAMAGE_MULT = {
  bullet:  { light: 1.0, heavy: 0.4, building: 0.5, air: 0.8 },
  shell:   { light: 0.6, heavy: 1.0, building: 1.0, air: 0.0 },
  missile: { light: 0.9, heavy: 0.9, building: 0.9, air: 1.3 },
  energy:  { light: 1.2, heavy: 1.0, building: 0.8, air: 1.0 },
  flame:   { light: 1.5, heavy: 0.55, building: 1.15, air: 0.0 },
};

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
  reaperW:   { name: '双联地狱火导弹', dmg: 85, burst: 2, burstCd: 5, dtype: 'missile', range: 8.5, cooldown: 58, projSpeed: 0.56, canAir: false, splash: 0.7, buildingMul: 1.35, bonusShred: 1 },
  sniperW:   { name: '反器材狙击枪', dmg: 70,  dtype: 'bullet',  range: 8.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, clearGarrison: 1 },
  titanW:    { name: '双联电磁轨道炮', dmg: 115, dtype: 'shell',   range: 8.5, cooldown: 85,  projSpeed: 1.1,  canAir: false, splash: 0.5, burst: 2, burstCd: 9, homing: true }, // 轮49：末端制导（打移动靶不再全脱靶）
  // —— 超级进化：阵营专属武器（chain=链式跳跃目标数，chainFall=衰减系数，stun=瘫痪 tick）——
  teslaW:    { name: '磁暴电弧',     dmg: 85,  dtype: 'energy',  range: 6.5, cooldown: 75,  projSpeed: 0,    canAir: false, splash: 0, chain: 2, chainFall: 0.6, stun: 45, color: '#8fd4ff', jag: true },
  prismW:    { name: '光棱折射束',   dmg: 62,  dtype: 'energy',  range: 7.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, chain: 2, chainFall: 0.75, color: '#bfff9f' },
  mirageW:   { name: '光束狙击炮',   dmg: 85,  dtype: 'energy',  range: 6.5, cooldown: 55,  projSpeed: 0,    canAir: false, splash: 0, color: '#c9f2ff' },
  kirovW:    { name: '重型航空炸弹', dmg: 80,  dtype: 'shell',   range: 4.5, cooldown: 45,  projSpeed: 0.45, canAir: false, splash: 1.1 },
  apocW:     { name: '双联反坦克导弹', dmg: 52, dtype: 'missile', range: 6,   cooldown: 55,  projSpeed: 0.55, canAir: true,  splash: 0.35, burst: 2, burstCd: 8 },
  // —— 未来战争：科幻终极单位 ——
  ray:       { name: '弧光', dmg: 38, dtype: 'energy', range: 5, cooldown: 22, projSpeed: 0, canAir: true, splash: 0 },
  plasmaW:   { name: '等离子重炮',   dmg: 115, dtype: 'energy',  range: 8.0, cooldown: 42,  projSpeed: 0.5,  canAir: true,  splash: 1.0 },
  droneW:    { name: '舰载自爆机群', dmg: 65,  dtype: 'missile', range: 9.5, cooldown: 72,  projSpeed: 0.36, canAir: true,  splash: 1.0, burst: 4, burstCd: 8 },
  // —— PR #24 阵营史诗特种英雄武器 ——
  vanguardW: { name: '聚焦光棱手炮', dmg: 95,  dtype: 'energy',  range: 7.5, cooldown: 34,  projSpeed: 0,    canAir: true,  splash: 0, chain: 1, chainFall: 0.7, color: '#7ef9ff' },
  volkovW:   { name: '便携重型磁暴炮', dmg: 105, dtype: 'energy', range: 6.5, cooldown: 40, projSpeed: 0,    canAir: true,  splash: 0, chain: 2, chainFall: 0.65, stun: 28, color: '#ff8e4d', jag: true },
  // —— PR #25 城市巷战清楼喷火器 & 两栖气垫登陆艇武器 ——
  flameW:    { name: '高压喷火器',   dmg: 38,  dtype: 'flame',   range: 3.8, cooldown: 22,  projSpeed: 0,    canAir: false, splash: 0.85, clearGarrison: 2, color: '#ff6e1f' },
  hoverMg:   { name: '双联气垫机炮', dmg: 18,  dtype: 'bullet',  range: 5.2, cooldown: 18,  projSpeed: 0,    canAir: true,  splash: 0 },
  // —— V89 红军中期非对称精锐武器（磁暴步兵便携电弧 / 恐怖蜘蛛破甲钻爪） ——
  teslaInfW: { name: '便携磁暴枪',   dmg: 52,  dtype: 'energy',  range: 4.8, cooldown: 38,  projSpeed: 0,    canAir: false, splash: 0, chain: 1, chainFall: 0.65, stun: 18, color: '#78d8ff', jag: true },
  droneClaw: { name: '破甲钻爪',     dmg: 64,  dtype: 'shell',   range: 1.7, cooldown: 24,  projSpeed: 0,    canAir: false, splash: 0, cripple: 60, bonusShred: 1, color: '#ff9642' },
  // —— V93 蓝军专属串联光棱防御塔武器 ——
  prismTowerW: { name: '串联光棱死光', dmg: 76, dtype: 'energy', range: 8.2, cooldown: 52,  projSpeed: 0,    canAir: false, splash: 0, refract: 2, refractRange: 3.4, refractFall: 0.55, color: '#88f8ff' },
};

// 单位：speed 瓦片/s，sight 瓦片，buildTime 秒
// producer：生产建筑；prereq：前置建筑；side：阵营限定（缺省双方可用）
export const UNITS = {
  rifle:    { name: '突击兵',         cost: 150,  buildTime: 5,  hp: 120, armor: 'light', speed: 1.6, sight: 5, weapon: 'mg',  producer: 'barracks', inf: true },
  rocket:   { name: '火箭兵',         cost: 300,  buildTime: 8,  hp: 100, armor: 'light', speed: 1.4, sight: 6, weapon: 'rpg', producer: 'barracks', inf: true },
  sniper:   { name: '幽灵狙击手',     cost: 450,  buildTime: 10, hp: 90,  armor: 'light', speed: 1.4, sight: 9, weapon: 'sniperW', producer: 'barracks', inf: true, side: 'player', stealth: true },
  engineer: { name: '工程师',         cost: 500,  buildTime: 12, hp: 80,  armor: 'light', speed: 1.5, sight: 4, capture: true, buildingReach: 0.6, producer: 'barracks', inf: true },
  harvester:{ name: '驮马采矿车',     cost: 900,  buildTime: 18, hp: 550, armor: 'heavy', speed: 1.8, sight: 4, harvester: true, buildingReach: 1.2, producer: 'factory' },
  cheetah:  { name: '猎豹II主战坦克', cost: 800,  buildTime: 16, hp: 420, armor: 'heavy', speed: 2.2, sight: 6, weapon: 'cannon', producer: 'factory', side: 'player' },
  tyrant:   { name: '暴君重型坦克',   cost: 1100, buildTime: 22, hp: 620, armor: 'heavy', speed: 1.8, sight: 6, weapon: 'hcannon', producer: 'factory', side: 'enemy' },
  hunter:   { name: '猎手弹炮合一',   cost: 700,  buildTime: 14, hp: 320, armor: 'light', speed: 2.6, sight: 7, weapon: 'aamissile', producer: 'factory' },
  mlrs:     { name: '雷霆远程火箭炮', cost: 1600, buildTime: 26, hp: 300, armor: 'light', speed: 1.5, sight: 9, weapon: 'mlrsW', producer: 'factory', prereq: ['radar'] },
  longsword:{ name: '长剑巡航导弹车', cost: 1400, buildTime: 26, hp: 280, armor: 'light', speed: 1.65, sight: 8.5, weapon: 'cruise', producer: 'factory', prereq: ['radar'], side: 'player' },
  aurora:   { name: '极光粒子束坦克', cost: 1350, buildTime: 24, hp: 440, armor: 'heavy', speed: 2.0, sight: 7.5, weapon: 'beam', producer: 'factory', prereq: ['radar'], side: 'player' },
  reaper:   { name: '死神察打无人机', cost: 1800, buildTime: 30, hp: 440, armor: 'air',   speed: 3.0, sight: 10, weapon: 'reaperW', producer: 'factory', prereq: ['radar'], fly: true, side: 'player' },
  ghost:    { name: '幽灵武装无人机', cost: 900,  buildTime: 18, hp: 230, armor: 'air',   speed: 3.2, sight: 8, weapon: 'pods', producer: 'factory', fly: true, prereq: ['radar'], side: 'player' },
  mcv:      { name: '基地车',         cost: 2000, buildTime: 40, hp: 650, armor: 'heavy', speed: 1.5, sight: 5, deploys: 'yard', producer: 'factory' },
  titan:    { name: '泰坦重型机甲',   cost: 3200, buildTime: 45, hp: 950, armor: 'heavy', speed: 1.5, sight: 8, weapon: 'titanW', producer: 'factory', prereq: ['radar', 'npower'] },
  // —— 超级进化：阵营专属兵种 ——
  prism:    { name: '光棱坦克',       cost: 1200, buildTime: 20, hp: 420, armor: 'heavy', speed: 1.7, sight: 8, weapon: 'prismW', producer: 'factory', prereq: ['radar'], side: 'player' }, // 轮44：费效比修正（$1800买1.13DPS+360HP无人问津→对标猎豹费效比，链式为特色溢价）
  mirage:   { name: '幻影坦克',       cost: 1600, buildTime: 24, hp: 380, armor: 'heavy', speed: 1.9, sight: 7, weapon: 'mirageW', producer: 'factory', prereq: ['radar'], side: 'player', stealth: true },
  kirov:    { name: '基洛夫重型飞艇', cost: 2400, buildTime: 30, hp: 1400, armor: 'air',  speed: 0.9, sight: 7, weapon: 'kirovW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'enemy' },
  apoc:     { name: '天启突击坦克',   cost: 2800, buildTime: 40, hp: 1150, armor: 'heavy', speed: 1.1, sight: 6.5, weapon: 'apocW', producer: 'factory', prereq: ['radar', 'npower'], side: 'enemy' },
  // —— 未来战争：科幻终极单位 ——
  falcon:   { name: '白隼指挥机', cost: 0, hp: 880, armor: 'heavy', speed: 3.6, sight: 10, weapon: 'ray' },
  gunship:  { name: '浮空炮艇「晨曦」', cost: 3800, buildTime: 40, hp: 1150, armor: 'air',  speed: 2.25, sight: 8.5, weapon: 'plasmaW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'player' },
  carrier:  { name: '空天航母「陨星」', cost: 6500, buildTime: 56, hp: 3200, armor: 'air', speed: 0.72, sight: 10.5, weapon: 'droneW', producer: 'factory', prereq: ['radar', 'npower'], fly: true, side: 'enemy' },
  // —— PR #24 两大阵营史诗特种英雄（每方限编 1 名，自带战地光环与主动大招 [W]） ——
  vanguard: { name: '光棱指挥官',   cost: 1600, buildTime: 22, hp: 460, armor: 'light', speed: 2.3, sight: 9, weapon: 'vanguardW', producer: 'barracks', prereq: ['radar'], inf: true, side: 'player', uniqueHero: true, auraRadius: 5.5, auraFireRate: 1.15 },
  volkov:   { name: '磁暴突击英雄', cost: 1600, buildTime: 22, hp: 580, armor: 'heavy', speed: 2.0, sight: 8, weapon: 'volkovW',   producer: 'barracks', prereq: ['radar'], inf: true, side: 'enemy',  uniqueHero: true, auraRadius: 5.5, auraArmorMul: 0.85 },
  // —— PR #25 城市巷战清楼专家 & 两栖跨河突击登陆艇 ——
  flamer:        { name: '烈焰喷火兵',     cost: 400, buildTime: 9,  hp: 165, armor: 'light', speed: 1.55, sight: 6, weapon: 'flameW',  producer: 'barracks', inf: true },
  hovercraft:    { name: '气垫突击登陆艇', cost: 900, buildTime: 14, hp: 460, armor: 'heavy', speed: 2.8,  sight: 7, weapon: 'hoverMg', producer: 'factory', amphibious: true, transportCap: 6 },
  // —— V89 红军中期非对称精锐（重甲防碾压磁暴步兵 + 极速反装甲恐怖自爆蜘蛛） ——
  tesla_trooper: { name: '磁暴步兵',       cost: 500, buildTime: 10, hp: 240, armor: 'heavy', speed: 1.5,  sight: 6.5, weapon: 'teslaInfW', producer: 'barracks', prereq: ['factory'], side: 'enemy', inf: true, uncrushable: true },
  terror_drone:  { name: '恐怖自爆蜘蛛',   cost: 650, buildTime: 11, hp: 195, armor: 'light', speed: 3.4,  sight: 7,   weapon: 'droneClaw', producer: 'factory',  prereq: ['radar'],   side: 'enemy' },
};

// 建筑：power 正=供电 负=耗电；produces 指可生产的单位/建筑列表
export const BUILDINGS = {
  yard:     { name: '建造厂',       cost: 2000, buildTime: 40, w: 3, h: 3, hp: 1200, power: -20, sight: 6, produces: ['power', 'refinery', 'barracks', 'factory', 'radar', 'npower', 'laser', 'sam', 'prism_tower', 'tesla', 'railgun', 'repair'] },
  power:    { name: '燃气电厂',     cost: 600,  buildTime: 12, w: 2, h: 2, hp: 600,  power: 100,  sight: 4 },
  npower:   { name: '核电站',       cost: 1200, buildTime: 24, w: 3, h: 3, hp: 750,  power: 250,  sight: 4, prereq: ['radar'] },
  refinery: { name: '矿石精炼厂',   cost: 1800, buildTime: 30, w: 3, h: 2, hp: 1000, power: -40,  sight: 5, grants: 'harvester', refinery: true },
  barracks: { name: '兵营',         cost: 500,  buildTime: 10, w: 2, h: 2, hp: 750,  power: -20,  sight: 5 },
  factory:  { name: '战车工厂',     cost: 1800, buildTime: 32, w: 3, h: 3, hp: 1100, power: -30,  sight: 5, prereq: ['barracks'] },
  radar:    { name: '雷达站',       cost: 1200, buildTime: 20, w: 2, h: 2, hp: 850,  power: -50,  sight: 10, prereq: ['factory'] },
  laser:    { name: '激光防御塔',   cost: 800,  buildTime: 14, w: 1, h: 1, hp: 550,  power: -30,  sight: 7, weapon: 'laserT', defense: true },
  sam:      { name: '防空导弹阵地', cost: 700,  buildTime: 12, w: 1, h: 1, hp: 500,  power: -20,  sight: 9, weapon: 'samW', defense: true },
  railgun:  { name: '电磁轨道炮塔', cost: 1400, buildTime: 24, w: 1, h: 1, hp: 650,  power: -60,  sight: 8, weapon: 'railW', defense: true, prereq: ['radar'] },
  repair:   { name: '无人修理厂',   cost: 900,  buildTime: 16, w: 2, h: 2, hp: 800,  power: -25,  sight: 5, prereq: ['factory'], repair: true },
  prism_tower: { name: '光棱防御塔', cost: 1100, buildTime: 20, w: 1, h: 1, hp: 700, power: -55, sight: 8.5, weapon: 'prismTowerW', defense: true, prereq: ['radar'], side: 'player' },
  tesla:    { name: '磁暴线圈',     cost: 1100, buildTime: 20, w: 1, h: 1, hp: 700,  power: -60,  sight: 7.5, weapon: 'teslaW', defense: true, prereq: ['radar'], side: 'enemy' },
  outpost:    { name: '中立补给站',   cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 1100, power: 0,    sight: 6,  neutral: true },
  derrick:    { name: '战略油井',     cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 900,  power: 0,    sight: 6,  neutral: true, oilIncome: 75, captureBonus: 500 },
  uplink:     { name: '科技卫星站',   cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 850,  power: 0,    sight: 13, neutral: true, techUplink: true },
  bridge_hut: { name: '桥梁维修小屋', cost: 0,    buildTime: 0,  w: 1, h: 1, hp: 9999, power: 0,    sight: 5,  neutral: true, bridgeHut: true, indestructible: true },
  bunker_civ: { name: '城市战术堡垒', cost: 0,    buildTime: 0,  w: 2, h: 2, hp: 1400, power: 0,    sight: 7,  neutral: true, garrisonCap: 6, garrisonDmgMul: 0.65, garrisonRangeBonus: 2.2 },
  fuel_depot: { name: '战地油料弹药堆', cost: 0,  buildTime: 0,  w: 1, h: 1, hp: 90,   power: 0,    sight: 2,  neutral: true, explosiveTrap: true, blastDmg: 270, blastRadius: 4.2 },
  hospital:   { name: '战地野战医院',   cost: 0,  buildTime: 0,  w: 2, h: 2, hp: 950,  power: 0,    sight: 6,  neutral: true, fieldHospital: true },
};

// 全局科技升级：雷达站研发，一次购买全军永久生效（fire=火力倍率 armor=承伤倍率 speed=机动倍率 mine=采矿倍率）
// wfire=武器专属火力（affects 列出生效武器）；side=阵营限定科技
export const UPGRADES = {
  ap:        { name: '精准弹药',   cost: 1500, buildTime: 30, producer: 'radar', effect: 'fire',  value: 1.2,  desc: '全军火力 +20%' },
  composite: { name: '复合装甲',   cost: 1800, buildTime: 35, producer: 'radar', prereq: ['ap'], effect: 'armor', value: 1 / 1.2, desc: '全军承受伤害 -17%' },
  engine:    { name: '引擎强化',   cost: 1200, buildTime: 25, producer: 'radar', effect: 'speed', value: 1.25, desc: '全军机动 +25%' },
  mining:    { name: '采矿优化',   cost: 1500, buildTime: 30, producer: 'radar', prereq: ['refinery'], effect: 'mine', value: 1.3, desc: '采矿效率 +30%' },
  bunker:    { name: '装甲工事',   cost: 1600, buildTime: 35, producer: 'radar', prereq: ['factory'], effect: 'barmor', value: 1 / 1.3, desc: '建筑承受伤害 -23%' },
  super:     { name: '轨道打击授权', cost: 2500, buildTime: 45, producer: 'radar', prereq: ['npower'], effect: 'super', desc: '解锁阵营超级武器（蓝军天基离子炮 / 红军战术核导弹，V 键 / 侧栏按钮，180s 冷却）' },
  // —— 阵营专属科技（对称克制的打法深度）——
  lens:      { name: '聚焦透镜',   cost: 900,  buildTime: 30, producer: 'radar', prereq: ['npower'], side: 'player', effect: 'wfire', value: 1.25, affects: ['prismW', 'prismTowerW', 'beam', 'mirageW', 'vanguardW'], desc: '光棱坦克/光棱塔/粒子束/幻影/光棱指挥官武器伤害 +25%' },
  overload:  { name: '磁暴过载',   cost: 900,  buildTime: 30, producer: 'radar', prereq: ['npower'], side: 'enemy', effect: 'wfire', value: 1.25, affects: ['teslaW', 'volkovW', 'teslaInfW'], desc: '磁暴线圈、磁暴步兵与磁暴突击英雄武器伤害 +25%' },
};

for (const [item, { producer }] of Object.entries({ ...UNITS, ...UPGRADES })) {
  if (producer) (BUILDINGS[producer].produces ??= []).push(item);
}

export const ECON = {
  startCredits: 5000,
  orePerTile: 4000,     // 单格矿量
  loadAmount: 700,      // 每车矿入账
  harvestTicks: 90,     // 装满一车所需 tick
  placeMargin: 2,       // 建筑须邻近己方建筑的格距
  super: { dmg: 950, radius: 3.4, delay: 50, cooldown: 5400 }, // 超武：蓝军天基离子炮 / 红军战术核导弹
  nukeFallout: { duration: 12 * TICK_RATE, radius: 4.4, dps: 32 }, // 红军核弹残留辐射区
  repair: { radius: 3.2, rate: 10, costPerHp: 0.5 },           // 修理厂：10 HP/s，$0.5/HP
  neutral: { period: 150, income: 100 },                       // 中立补给站：每 5s +$100
  cloak: { reveal: 90, near: 2.6 },                            // 狙击手迷彩：开火后现形 3s，近身 2.6 格内现形
  prodSpeed: { bonus: 0.35, cap: 1.7 },                        // 多兵营/多战车工厂并行加速：+35%/座，上限 170%
};

// 老兵等级：击杀积攒经验，晋升提升火力与耐久（chevrons 渲染见 renderer）
export const VET = { thresholds: [240, 640], dmgPerLevel: 0.15, hpPerLevel: 0.2 };

// AI 难度：trickle = 每 2 秒被动资金（模拟更优运营）；waveCd0 = 首波缓冲，waveGap = 波次间隔（均为 world tick，30/s）
// 节奏曲线（职业 RTS 标准）：简单 6min 首波/5min 间隔·小波次；普通 3.5min/2.3min；困难 2min/70s 坦克海
export const DIFFS = {
  easy:   { name: '简单', trickle: 2,  waveBase: 3, waveStep: 1, maxWave: 6,  incomeMul: 0.72, waveCd0: 7800, waveGap: 5400,
    extraWave: { minIdle: 10, gap: 30 * TICK_RATE, advance: 90 * TICK_RATE } },
  normal: { name: '普通', trickle: 6,  waveBase: 5, waveStep: 2, maxWave: 12, incomeMul: 1.0, waveCd0: 6300,  waveGap: 4500,
    extraWave: { minIdle: 20, gap: 60 * TICK_RATE, advance: 40 * TICK_RATE } },
  hard:   { name: '困难', trickle: 20, waveBase: 8, waveStep: 3, maxWave: 16, incomeMul: 1.3, waveCd0: 3600,  waveGap: 2100,
    extraWave: { minIdle: 16, gap: 25 * TICK_RATE, advance: 30 * TICK_RATE } },
};

export function firstWaveTicks(difficulty, mode, graceMul = 1) {
  return difficulty.waveCd0 * (mode.aiWaveMul ?? 1) * graceMul;
}

// 单位建造时间换算（秒 → tick）
export function buildTicks(def) {
  return Math.max(1, Math.round(def.buildTime * TICK_RATE));
}

// 地图原型（遭遇战生成器变体）
export const MAP_TYPES = {
  standard: { name: '标准遭遇战', desc: '对称矿区 · 中立站争夺' },
  river:    { name: '河流对峙', desc: '中央大河 · 桥梁要冲' },
  maze:     { name: '绿洲迷宫', desc: '岩林走廊 · 伏击天堂' },
  plains:   { name: '开放平原', desc: '一马平川 · 正面会战' },
  urban:    { name: '废墟都市', desc: '水泥街区 · 四堡巷战' },
  arctic:   { name: '雪原要塞', desc: '冰湖雪峰 · 高地决战' },
};

export const RIFT = {
  radius: 3.8, goal: 75 * TICK_RATE, rotation: 40 * TICK_RATE, respawn: 15 * TICK_RATE,
  bridgeColumns: [26, 69],
  pilotSpacing: 2.2,
  blink: { range: 6.5, radius: 2.6, damage: 85, recall: 4 * TICK_RATE, recovery: 0.5, cooldown: 10 * TICK_RATE },
  field: { radius: 3.6, echoRadius: 1.5, duration: 3 * TICK_RATE, absorb: 0.55, damage: 40, cap: 160, cooldown: 14 * TICK_RATE },
  nova: {
    range: 8.0, radius: 3.4, delay: 24, damage: 180, stun: 36, heal: 90,
    maxCharge: 100, dmgRate: 0.045, absorbRate: 0.14, holdRate: 0.05, killBonus: 18,
  },
  orb: {
    firstAt: 22 * TICK_RATE, interval: 25 * TICK_RATE, offset: 4.1, pickupRadius: 1.45,
    credits: 300, charge: 30, heal: 150, healRadius: 3.5,
  },
  killCdRefund: 2 * TICK_RATE,
  pilotBounty: 400,
  streakWindow: 8 * TICK_RATE,
};

// M5 战术补给箱（非星核模式对称中场空投，打破经典模式 0-3min 空白期）
export const CRATES = {
  firstAt: 40 * TICK_RATE,
  interval: 50 * TICK_RATE,
  maxActive: 2,
  dropTicks: 36,
  lifeTicks: 75 * TICK_RATE,
  pickupRadius: 1.5,
  credits: 500,
  healRadius: 4.0,
  overclockTicks: 15 * TICK_RATE,
  overclockRadius: 4.5,
  overclockCdMul: 0.72,
  overclockSpeedMul: 1.25,
};

// M5 高阶兵种机制参数（架设模式 / 伏击暴击 / 偏导护盾 / 建筑克星）
export const UNIT_SKILLS = {
  siege: { units: ['mlrs', 'longsword'], rangeBonus: 2.5, cdMul: 0.8 },
  mirage: { ambushMul: 1.5 },
  titan: { maxShield: 250, regenDelay: 5 * TICK_RATE, regenRate: 25 },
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

// M5 指挥官支援技能（蓝军：卫星扫描/电磁脉冲；红军：前沿空降/战术铁幕）
export const POWERS = {
  scan: {
    id: 'scan', side: 'player', name: '卫星扫描', hotkey: 'F2',
    cooldown: 65 * TICK_RATE, startCd: 15 * TICK_RATE,
    radius: 10, duration: 12 * TICK_RATE, color: '#59e9ff',
    desc: '全图任意点反隐形并揭开 10 格视野（12s）',
  },
  emp: {
    id: 'emp', side: 'player', name: '电磁脉冲', hotkey: 'F3',
    cooldown: 90 * TICK_RATE, startCd: 45 * TICK_RATE,
    radius: 4.5, stun: 105, color: '#7ef7ff',
    desc: '瘫痪 4.5 格内敌方载具与防御塔 3.5s 并清除能量护盾',
  },
  airstrike: {
    id: 'airstrike', side: 'player', name: '精导空袭', hotkey: 'F4',
    cooldown: 80 * TICK_RATE, startCd: 50 * TICK_RATE,
    radius: 3.4, bombs: 4, dmg: 145, splash: 2.3, color: '#4ef6ff',
    desc: '呼唤双机超音速战机低空掠袭，沿航向投掷 4 枚精导集束航弹并引燃林火',
  },
  paradrop: {
    id: 'paradrop', side: 'enemy', name: '前沿空降', hotkey: 'F2',
    cooldown: 75 * TICK_RATE, startCd: 20 * TICK_RATE,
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
    radius: 4.6, rockets: 8, dmg: 115, splash: 2.0, color: '#ff7b38',
    desc: '向 4.6 格目标区倾泻 8 发重型喀秋莎高爆燃烧火箭，覆盖压制并引燃林火',
  },
};

// M5 星核模式白隼局内战术模组三选一（20 分 / 45 分节点触发）
export const RIFT_MODULES = {
  thresholds: [20 * TICK_RATE, 45 * TICK_RATE],
  pool: {
    doubleBlink: { id: 'doubleBlink', name: '双相折跃', tag: '机动', desc: '折跃获得 2 层充能，可连续切入或拉扯' },
    fieldStun:   { id: 'fieldStun',   name: '震荡力场', tag: '控制', desc: '力场释放或回斩命中敌人时附加 1.2s 电磁瘫痪' },
    fieldHeal:   { id: 'fieldHeal',   name: '纳米力场', tag: '续航', desc: '力场释放时将 45% 吸收量转化为周围友军治疗' },
    novaBurn:    { id: 'novaBurn',    name: '余烬裂变', tag: '爆发', desc: '星穹裂变落地后残留 5s 等离子灼烧区（28 DPS）' },
    fireAura:    { id: 'fireAura',    name: '指挥光环', tag: '团队', desc: '白隼周围 5 格友军攻速 +20%' },
    overcharge:  { id: 'overcharge',  name: '疾速充能', tag: '节奏', desc: '白隼基础技能冷却 -20%，裂变充能效率 +25%' },
  },
};

// 玩法模式（开局参数包：aiWaveMul=AI 波次节奏倍率 trickleMul=AI 补贴倍率；
// 初始资金由「初始资源」选单统一控制）
export const GAME_MODES = {
  rift:     { name: '星核争夺', desc: '同队地面作战单位独占光圈得分，先到 75 分获胜。多队同在圈内时停止计分。', rift: true },
  apex:     { name: '机甲决战', desc: '开局轨道空投旗舰机甲编队并解锁阵营超武（蓝军离子炮 / 红军核弹），45 秒开启终极超武决战！', apex: true, aiWaveMul: 0.65, trickleMul: 1.8, neutralMul: 2 },
  campaign: { name: '剧情战役', desc: '六幕剧本战役（序章 + I–V 幕）：EVA 实时战术播报、轨道援军空降与战场天象骤变！', campaign: true, aiWaveMul: 0.9, trickleMul: 1.1, neutralMul: 1 },
  survival: { name: '无尽生存', desc: '单守基地迎战无限递增波次与 Boss 潮，每波清场触发肉鸽三选一永久强化！', survival: true, aiWaveMul: 1, trickleMul: 0, neutralMul: 1.5 },
  classic:  { name: '经典歼灭', desc: '标准节奏', aiWaveMul: 1, trickleMul: 1, neutralMul: 1 },
  blitz:    { name: '闪电战', desc: '双倍节奏 · 快攻快守', aiWaveMul: 0.5, trickleMul: 2, neutralMul: 1 },
  standoff: { name: '重装对决', desc: '开局泰坦 vs 天启', aiWaveMul: 1.2, trickleMul: 1, neutralMul: 1, eliteStart: true },
  neutral:  { name: '中立争夺', desc: '补给站收入 ×3 · 占领奖金', aiWaveMul: 1, trickleMul: 1, neutralMul: 3, captureBonus: 800 },
};
