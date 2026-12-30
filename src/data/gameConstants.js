// Red Alert L3 Core Game Constants, Terrain Rules, Economy, Veterancy, Crates & Rift Parameters
// Pure declarative data (zero logic, zero imports from sim/render/audio).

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

// 伤害类型 → 护甲类型 克制倍率（P0-B: 恢复导弹对轻甲步兵 0.55× 克制税，防止火箭兵通吃全场）
export const DAMAGE_MULT = {
  bullet:  { light: 1.0, heavy: 0.4, building: 0.5, air: 0.8 },
  shell:   { light: 0.6, heavy: 1.0, building: 1.0, air: 0.0 },
  missile: { light: 0.55, heavy: 0.95, building: 0.9, air: 1.3 },
  energy:  { light: 1.2, heavy: 1.0, building: 0.8, air: 1.0 },
  flame:   { light: 1.5, heavy: 0.55, building: 0.85, air: 0.0 },
};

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
