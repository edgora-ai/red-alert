// Red Alert L3 Difficulty Curves, Map Archetypes, Rift Modules & Game Modes Catalog
// Pure declarative data (zero imports from sim/render/audio).

import { TICK_RATE } from './gameConstants.js';

// AI 难度：trickle = 每 2 秒被动资金（模拟更优运营）；waveCd0 = 首波缓冲，waveGap = 波次间隔（均为 world tick，30/s）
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

// 地图原型（遭遇战生成器变体）
export const MAP_TYPES = {
  standard: { name: '标准遭遇战', desc: '对称矿区 · 中立站争夺' },
  river:    { name: '河流对峙', desc: '中央大河 · 桥梁要冲' },
  maze:     { name: '绿洲迷宫', desc: '岩林走廊 · 伏击天堂' },
  plains:   { name: '开放平原', desc: '一马平川 · 正面会战' },
  urban:    { name: '废墟都市', desc: '水泥街区 · 四堡巷战' },
  arctic:   { name: '雪原要塞', desc: '冰湖雪峰 · 高地决战' },
};

// M5+P1 星核模式白隼局内战术模组三选一（领先方达 20/45 分或时间轴 65s/140s 双方同步解锁，消除滚雪球）
export const RIFT_MODULES = {
  thresholds: [20 * TICK_RATE, 45 * TICK_RATE],
  timeThresholds: [65 * TICK_RATE, 140 * TICK_RATE],
  pool: {
    doubleBlink: { id: 'doubleBlink', name: '双相折跃', tag: '机动', desc: '折跃获得 2 层充能，可连续切入或拉扯' },
    fieldStun:   { id: 'fieldStun',   name: '震荡力场', tag: '控制', desc: '力场释放或回斩命中敌人时附加 1.2s 电磁瘫痪' },
    fieldHeal:   { id: 'fieldHeal',   name: '纳米力场', tag: '续航', desc: '力场释放时将 45% 吸收量转化为周围友军治疗' },
    novaBurn:    { id: 'novaBurn',    name: '余烬裂变', tag: '爆发', desc: '星穹裂变落地后残留 5s 等离子灼烧区（28 DPS）' },
    fireAura:    { id: 'fireAura',    name: '指挥光环', tag: '团队', desc: '白隼周围 5 格友军攻速 +20%' },
    overcharge:  { id: 'overcharge',  name: '疾速充能', tag: '节奏', desc: '白隼基础技能冷却 -20%，裂变充能效率 +25%' },
  },
};

// 玩法模式（开局参数包）
export const GAME_MODES = {
  rift:     { name: '星核争夺', desc: '同队地面作战单位独占光圈得分，先到 75 分获胜。多队同在圈内时停止计分。', rift: true },
  apex:     { name: '机甲决战', desc: '开局轨道空投旗舰机甲编队并解锁阵营超武（蓝军离子炮 / 红军核弹），45 秒开启终极超武决战！', apex: true, aiWaveMul: 0.65, trickleMul: 1.8, neutralMul: 2 },
  campaign: { name: '剧情战役', desc: '六幕剧本战役（序章 + I–V 幕）：EVA 实时战术播报、轨道援军空降与战场天象骤变！', campaign: true, aiWaveMul: 0.9, trickleMul: 1.1, neutralMul: 1 },
  survival: { name: '无尽生存', desc: '单守基地迎战无限递增波次与 Boss 潮，每波清场触发肉鸽三选一永久强化！', survival: true, aiWaveMul: 1, trickleMul: 0, neutralMul: 1.5 },
  classic:  { name: '经典歼灭', desc: '标准节奏', aiWaveMul: 1, trickleMul: 1, neutralMul: 1 },
  blitz:    { name: '闪电战', desc: '造兵与建造 ×1.5 · 采矿 ×1.35 · 快攻快守', aiWaveMul: 0.5, trickleMul: 2, neutralMul: 1, prodSpeedMul: 1.5, miningMul: 1.35, eventTempoMul: 0.7 },
  standoff: { name: '重装对决', desc: '开局 +$2,500 军费 · 基地炮塔设防 · 泰坦 vs 天启', aiWaveMul: 1.2, trickleMul: 1, neutralMul: 1, eliteStart: true, startFundsBonus: 2500, fortifiedStart: true },
  neutral:  { name: '中立争夺', desc: '补给站收入 ×3 · 占领奖金', aiWaveMul: 1, trickleMul: 1, neutralMul: 3, captureBonus: 800 },
};

export const MODE_KEY_ALIASES = { fast: 'blitz' };

export function resolveModeKey(key, fallback = 'classic') {
  if (typeof key !== 'string') return fallback;
  const canonical = MODE_KEY_ALIASES[key] || key;
  return Object.hasOwn(GAME_MODES, canonical) ? canonical : fallback;
}
