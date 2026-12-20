// PR #28 人物故事线、战友羁绊复仇、绝境生还勋章与战役编年史/MVP 英雄纪念碑
// 纯模拟与数据层：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { UNITS, TICK_RATE } from '../config.js';
import { dist } from './util.js';

// 真实姓名 + 出身微故事池（按单位 id 与阵营确定性绑定，赋予每名士兵与车组鲜活人格）
const ALLIED_NAMES = [
  { zh: '陆沉舟中尉', en: 'Lt. Chen', bioZh: '曾守卫河谷双桥三天三夜，从不抛弃侧翼战友。', bioEn: 'Held the valley twin bridges for 72 hours; never leaves a flank behind.' },
  { zh: '苏明月技师', en: 'Tech. Su', bioZh: '前天体光学研究员，相信聚焦之光能穿透最厚铁幕。', bioEn: 'Former astrophysicist who trusts focused light over heavy steel.' },
  { zh: '林致远班长', en: 'Sgt. Lin', bioZh: '老牌装甲连排头兵，总把最硬的正面迎向敌炮。', bioEn: 'Veteran armor lead who always keeps his glacis pointed at the storm.' },
  { zh: '顾清寒上士', en: 'SSgt. Gu', bioZh: '沉默寡言的狙击老手，风声里能听出履带的节奏。', bioEn: 'Quiet marksman who reads distant engine cadence on the wind.' },
  { zh: '周铁山军士', en: 'Sgt. Zhou', bioZh: '从黑曜石峡谷杀出的突击手，火光就是他的路标。', bioEn: 'Obsidian Canyon breacher who navigates battle by firelight.' },
  { zh: '夏晚晴中士', en: 'Cpl. Xia', bioZh: '自愿请缨两栖突击连，坚信奇袭能少流一半血。', bioEn: 'Volunteered for amphibious raids to end wars faster and save lives.' },
  { zh: '韩烈风少尉', en: 'Ens. Han', bioZh: '修理厂老焊工的儿子，比谁都懂装甲的呼吸。', bioEn: 'Repair-bay welder\'s son who knows every bolt and heartbeat of his hull.' },
  { zh: '程望舒上尉', en: 'Capt. Cheng', bioZh: '口袋里装着一张褪色星图，发誓打完这仗就回故乡。', bioEn: 'Carries a faded star chart, promising to return home once peace holds.' },
];

const SOVIET_NAMES = [
  { zh: '阿列克谢大尉', en: 'Capt. Alexei', bioZh: '北境雪原铁甲教官，认为唯有钢铁与炮火不会背叛。', bioEn: 'Northern tundra armor instructor who trusts steel above all.' },
  { zh: '伊琳娜中尉', en: 'Lt. Irina', bioZh: '高压磁暴实验室尖兵，雷雨天是她最爱的主场。', bioEn: 'High-voltage Tesla vanguard who fights sharpest under thunderclouds.' },
  { zh: '德米特里军士', en: 'Sgt. Dmitri', bioZh: '经历过三次桥头强渡，履带上的每道划痕都有名字。', bioEn: 'Three-time bridgehead survivor; every scar on his hull has a name.' },
  { zh: '奥尔洛夫少校', en: 'Maj. Orlov', bioZh: '赤熊重装旅先锋，座右铭是“碾过去，别回头”。', bioEn: 'Red Bear heavy spearhead whose creed is simple: push forward, never yield.' },
  { zh: '娜塔莎上士', en: 'SSgt. Natasha', bioZh: '以精准火箭齐射闻名，总能为队友撕开最后一道缺口。', bioEn: 'Renowned rocket salvo ace who cracks the final breach for her squad.' },
  { zh: '维克托中士', en: 'Cpl. Viktor', bioZh: '曾在废墟堡垒独守六小时，拒绝在弹尽前撤离半步。', bioEn: 'Held a ruined urban bunker alone for six hours without flinching.' },
];

const HERO_PERSONAS = {
  vanguard: {
    zh: '林澈上校 · 光棱统帅', en: 'Col. Lin · Prism Commander',
    bioZh: '盟军最高光棱外骨骼原型机驾驶者，以身作盾引领突击连穿透火线。',
    bioEn: 'Pilot of the Allied prototype Prism Exosuit, leading every breakthrough from the front.',
  },
  volkov: {
    zh: '伊万·沃尔科夫 · 磁暴先锋', en: 'Cmdr. Volkov · Tesla Commando',
    bioZh: '红军传奇重装改造突击队长，身背双联磁暴塔踏雷而行。',
    bioEn: 'Legendary Soviet heavy Tesla shock commander striding straight through storms.',
  },
  falcon: {
    zh: '陈凛中校 · 白隼王牌', en: 'Lt.Col. Chen · Falcon Ace',
    bioZh: '星核战区王牌指挥机驾驶员，以相位折跃闻名全军。',
    bioEn: 'Star Rift ace pilot renowned across the fleet for Phase Blink strikes.',
  },
};

export function unitPersona(e, world = null) {
  if (!e || e.kind !== 'unit') return null;
  if (HERO_PERSONAS[e.type]) return HERO_PERSONAS[e.type];
  const faction = world?.sides?.[e.side]?.faction ?? (e.side === 'enemy' ? 'enemy' : 'player');
  const pool = faction === 'enemy' ? SOVIET_NAMES : ALLIED_NAMES;
  return pool[(e.id || 0) % pool.length];
}

export function formatChronicleClock(ticks) {
  const s = Math.max(0, Math.floor((ticks || 0) / TICK_RATE));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function initChronicle(world) {
  world.chronicle = [];       // [{ tick, clock, kind, zh, en }]
  world.fallenHeroes = [];    // 阵亡的高战绩/老兵单位档案（供赛后战地纪念碑致敬）
}

export function recordChronicle(world, kind, entry) {
  if (!world?.chronicle) return;
  world.chronicle.push({
    tick: world.tickCount,
    clock: formatChronicleClock(world.tickCount),
    kind,
    zh: entry.zh,
    en: entry.en,
  });
  if (world.chronicle.length > 24) world.chronicle.shift();
}

// 单位晋升老兵 / 王牌时记入战役编年史
export function onUnitPromoted(world, u) {
  if (!u || u.kind !== 'unit' || !world?.chronicle) return;
  if (u.side !== world.localSide && !world.spectating) return;
  const p = unitPersona(u, world);
  const uName = UNITS[u.type]?.name || u.type;
  if (u.level === 2) {
    recordChronicle(world, 'ace', {
      zh: `${p.zh}（${uName}）浴血封王，晋升 Lv3 战区王牌！`,
      en: `${p.en} forged through fire — promoted to Lv3 Theater Ace!`,
    });
  } else if (u.level === 1 && world.chronicle.filter(c => c.kind === 'vet').length < 3) {
    recordChronicle(world, 'vet', {
      zh: `${p.zh}（${uName}）崭露头角，晋升战地老兵。`,
      en: `${p.en} rose through combat to earn Veteran stripes.`,
    });
  }
}

// 绝境生还检测：单位曾在实战中跌破 20% 生命，后被成功抢修恢复至 85%+ → 授予「死里逃生」荣誉勋章
export function checkMiracleSurvivor(world, u) {
  if (!u || u.kind !== 'unit' || u.dead || u.miracleMedal) return false;
  const r = u.maxHp > 0 ? u.hp / u.maxHp : 1;
  if (r < 0.22) { u._nearDeath = true; return false; }
  if (u._nearDeath && r >= 0.85) {
    u.miracleMedal = true;
    const p = unitPersona(u, world);
    recordChronicle(world, 'miracle', {
      zh: `${p.zh} 绝境生还并满血重返前线，获颁「死里逃生」勋章！`,
      en: `${p.en} survived critical hull failure and returned to the line (Miracle Survivor)!`,
    });
    if (u.side === world.humanSide) {
      world.fx.push({ type: 'text', text: '🎖 绝境生还!', color: '#7ef7b2', x: u.x, y: u.y - 1.5, ttl: 66, max: 66 });
    }
    return true;
  }
  return false;
}

// 战友羁绊复仇：老兵或高战果（>=2 杀）单位壮烈阵亡 → 周围 6 格友军士气激昂（5s 超频复仇！）+ 记入阵亡英雄碑
export function onComradeFallen(world, victim) {
  if (!victim || victim.kind !== 'unit' || !world?.chronicle) return 0;
  const isNotable = (victim.level || 0) >= 1 || (victim.kills || 0) >= 2 || UNITS[victim.type]?.uniqueHero;
  if (!isNotable) return 0;

  const p = unitPersona(victim, world);
  world.fallenHeroes.push({
    id: victim.id,
    type: victim.type,
    side: victim.side,
    kills: victim.kills || 0,
    level: victim.level || 0,
    bornTick: victim.bornTick ?? 0,
    diedTick: world.tickCount,
    miracleMedal: !!victim.miracleMedal,
    persona: p,
    kia: true,
  });
  if (world.fallenHeroes.length > 16) world.fallenHeroes.shift();

  let avengers = 0;
  for (const ally of world.entities.values()) {
    if (ally.dead || ally.kind !== 'unit' || ally.id === victim.id) continue;
    if (!world.allied(ally.side, victim.side)) continue;
    if (dist(ally.x, ally.y, victim.x, victim.y) <= 6.0) {
      ally.overclock = Math.max(ally.overclock || 0, 5 * TICK_RATE);
      avengers++;
    }
  }

  if (avengers > 0) {
    world.fx.push({ type: 'pulse', side: victim.side, x: victim.x, y: victim.y, r: 4.5, ttl: 20, max: 20 });
    if (victim.side === world.humanSide || world.allied(world.localSide, victim.side)) {
      world.fx.push({ type: 'text', text: `🔥 替战友复仇 ×${avengers}!`, color: '#ffae4a', x: victim.x, y: victim.y - 1.4, ttl: 68, max: 68 });
      recordChronicle(world, 'revenge', {
        zh: `${p.zh} 壮烈殉职（生前击毁 ${victim.kills || 0} 敌），激发周围 ${avengers} 名战友誓死复仇！`,
        en: `${p.en} fell in battle (${victim.kills || 0} kills), inspiring ${avengers} nearby comrades into a vengeance surge!`,
      });
    }
  }
  return avengers;
}

// 赛后评选本场最具故事性的 MVP 英雄单位（存活英雄或壮烈阵亡的传奇王牌）
export function pickMatchMvp(world) {
  if (!world) return null;
  const focusSide = world.humanSide || world.localSide;
  const candidates = [];
  for (const u of world.entities.values()) {
    if (u.kind !== 'unit' || u.dead) continue;
    if (focusSide && !world.allied(focusSide, u.side)) continue;
    if ((u.kills || 0) === 0 && (u.level || 0) === 0 && !UNITS[u.type]?.uniqueHero) continue;
    candidates.push({
      id: u.id, type: u.type, side: u.side,
      kills: u.kills || 0, level: u.level || 0,
      bornTick: u.bornTick ?? 0, diedTick: null,
      miracleMedal: !!u.miracleMedal,
      persona: unitPersona(u, world),
      kia: false,
    });
  }
  for (const fallen of world.fallenHeroes || []) {
    if (focusSide && !world.allied(focusSide, fallen.side)) continue;
    candidates.push(fallen);
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const scoreA = a.kills * 100 + a.level * 120 + (a.miracleMedal ? 80 : 0) + (UNITS[a.type]?.uniqueHero ? 60 : 0);
    const scoreB = b.kills * 100 + b.level * 120 + (b.miracleMedal ? 80 : 0) + (UNITS[b.type]?.uniqueHero ? 60 : 0);
    return scoreB - scoreA || a.id - b.id;
  });
  return candidates[0];
}
