// Red Alert L3 Unit Tactical Callsigns, Service Records & Contextual Battlefield Barks
// Pure declarative data & formatting helpers (zero Three.js, DOM, or simulation coupling).

import { TICK_RATE } from './gameConstants.js';

export const CALLSIGN_POOL = {
  rifle:      { zh: ['猎犬', '孤狼', '尖兵', '铁靴'], en: ['HOUND', 'WOLF', 'SCOUT', 'BOOT'] },
  rocket:     { zh: ['破甲', '毒刺', '雷矢', '穿云'], en: ['STING', 'JAVELIN', 'PIKE', 'BOLT'] },
  sniper:     { zh: ['幽影', '夜枭', '冷月', '无声'], en: ['WRAITH', 'OWL', 'FROST', 'GHOST'] },
  flamer:     { zh: ['赤焰', '熔炉', '焦土', '火龙'], en: ['PYRO', 'EMBER', 'SCORCH', 'DRAKE'] },
  engineer:   { zh: ['扳手', '巧匠', '工兵', '铁桥'], en: ['WRENCH', 'SPARK', 'SAPPER', 'RIVET'] },
  cheetah:    { zh: ['战狼', '疾豹', '尖刀', '奔雷'], en: ['CHEETAH', 'SABER', 'VIPER', 'LANCE'] },
  tyrant:     { zh: ['赤熊', '重锤', '铁砧', '蛮牛'], en: ['BEAR', 'HAMMER', 'ANVIL', 'BISON'] },
  hunter:     { zh: ['猎鹰', '防空', '蜂鸟', '天网'], en: ['FALCON', 'FLAK', 'HORNET', 'AEGIS'] },
  prism:      { zh: ['星棱', '折射', '曦光', '极光'], en: ['PRISM', 'RAY', 'SOLAR', 'LUX'] },
  mirage:     { zh: ['幻影', '海市', '林影', '迷踪'], en: ['MIRAGE', 'SHADE', 'VEIL', 'PHANTOM'] },
  aurora:     { zh: ['极昼', '离子', '破晓', '辉光'], en: ['AURORA', 'ION', 'DAWN', 'NOVA'] },
  mlrs:       { zh: ['雷霆', '火雨', '天火', '轰鸣'], en: ['THUNDER', 'SALVO', 'HAIL', 'FURY'] },
  longsword:  { zh: ['长剑', '断空', '御风', '流星'], en: ['BLADE', 'METEOR', 'ZEPHYR', 'ARROW'] },
  hovercraft: { zh: ['破浪', '踏海', '狂鲨', '渡江'], en: ['SURF', 'SHARK', 'TIDE', 'RIDER'] },
  harvester:  { zh: ['金驮', '掘金', '矿王', '满载'], en: ['MULE', 'DIGGER', 'NUGGET', 'HAUL'] },
  mcv:        { zh: ['先锋', '基石', '总署', '方舟'], en: ['PIONEER', 'ARK', 'BASTION', 'CORE'] },
  titan:      { zh: ['神盾', '泰坦', '巨灵', '擎天'], en: ['TITAN', 'ATLAS', 'COLOSSUS', 'PRIME'] },
  apoc:       { zh: ['天启', '末日', '赤皇', '巨兽'], en: ['APOC', 'REAPER', 'KRONOS', 'BEHEMOTH'] },
  kirov:      { zh: ['基洛夫', '铁穹', '苍穹', '赤云'], en: ['KIROV', 'ZEPPELIN', 'SKYIRON', 'STORM'] },
  carrier:    { zh: ['陨星', '天穹', '母舰', '星舰'], en: ['METEOR', 'ZENITH', 'CARRIER', 'SOVEREIGN'] },
  gunship:    { zh: ['晨曦', '游隼', '苍鹰', '天刃'], en: ['DAWN', 'PEREGRINE', 'TALON', 'BLADE'] },
  falcon:     { zh: ['白隼', '苍穹', '银翼', '星锋'], en: ['FALCON', 'SKYWARD', 'SILVER', 'VANGUARD'] },
  vanguard:   { zh: ['光棱统帅', '星穹骑士'], en: ['PRISM-PRIME', 'VANGUARD-1'] },
  volkov:     { zh: ['磁暴元帅', '铁幕先锋'], en: ['VOLKOV-1', 'TESLA-PRIME'] },
};

export function unitCallsign(e, en = false) {
  if (!e || e.kind !== 'unit') return '';
  const entry = CALLSIGN_POOL[e.type] || { zh: ['铁卫', '先锋'], en: ['UNIT', 'ALPHA'] };
  const list = en ? entry.en : entry.zh;
  const tag = list[(e.id || 0) % list.length];
  const num = String(((e.id || 1) % 99) + 1).padStart(2, '0');
  return `${tag}-${num}`;
}

export function unitServiceRecord(e, tickCount = 0, en = false) {
  if (!e || e.kind !== 'unit') return '';
  const callsign = unitCallsign(e, en);
  const secs = Math.max(0, Math.floor((tickCount - (e.bornTick ?? 0)) / TICK_RATE));
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  const kills = e.kills || 0;
  const hpRatio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
  const mood = hpRatio < 0.35
    ? (en ? 'Battle-Scarred' : '伤痕累累')
    : (e.level || 0) >= 2
      ? (en ? 'Living Legend' : '王牌老兵')
      : kills >= 3
        ? (en ? 'Seasoned' : '百战精锐')
        : (en ? 'Combat Ready' : '士气高昂');
  return en
    ? `Callsign ${callsign} · Service ${mm}:${ss}${kills ? ` · ${kills} Kills` : ''} · ${mood}`
    : `呼号「${callsign}」· 服役 ${mm}:${ss}${kills ? ` · 击毁 ${kills} 敌` : ''} · ${mood}`;
}

export const BARKS = {
  lowHp: {
    zh: ['装甲见底，请求支援！', '引擎冒烟了，撑住！', '快去修理厂！'],
    en: ['Hull critical — need repairs!', 'Engine smoking — hold on!', 'Get me to a Repair Bay!'],
    color: '#ffae66',
  },
  repaired: {
    zh: ['焕然一新，重返前线！', '装甲焊牢了，继续干！', '满血复活！'],
    en: ['All patched up — rolling out!', 'Fresh weld, back in action!', 'Good as new!'],
    color: '#7ef7b2',
  },
  veteran: {
    zh: ['老兵不死，火力全开！', '又添一道战功勋章！'],
    en: ['Veteran stripe earned!', 'Battle-hardened and lethal!'],
    color: '#ffe066',
  },
  waterSkim: {
    zh: ['气垫全开，踏浪奇袭！', '越过河面，包抄敌后！'],
    en: ['Skirts inflated — skimming water!', 'Crossing the river flank!'],
    color: '#7ef9ff',
  },
};

export function pickUnitBark(trigger, entityId = 0, en = false) {
  const pool = BARKS[trigger];
  if (!pool) return null;
  const list = en ? pool.en : pool.zh;
  return { text: list[Math.abs(entityId) % list.length], color: pool.color };
}
