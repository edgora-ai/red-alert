// PR #28 人物故事线、真实战友羁绊配对、个人战局记忆、绝境生还勋章、电台通讯与战后英雄纪念碑
// 纯模拟与数据层：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { UNITS, BUILDINGS, TICK_RATE } from '../config.js';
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
    zh: '林澈上校 · 光棱统帅', en: 'Col. Lin · Prism Commander', portrait: 'hero_ally',
    bioZh: '盟军最高光棱外骨骼原型机驾驶者，以身作盾引领突击连穿透火线。',
    bioEn: 'Pilot of the Allied prototype Prism Exosuit, leading every breakthrough from the front.',
  },
  volkov: {
    zh: '伊万·沃尔科夫 · 磁暴先锋', en: 'Cmdr. Volkov · Tesla Commando', portrait: 'hero_soviet',
    bioZh: '红军传奇重装改造突击队长，身背双联磁暴塔踏雷而行。',
    bioEn: 'Legendary Soviet heavy Tesla shock commander striding straight through storms.',
  },
  falcon: {
    zh: '陈凛中校 · 白隼王牌', en: 'Lt.Col. Chen · Falcon Ace', portrait: 'pilot',
    bioZh: '星核战区王牌指挥机驾驶员，以相位折跃闻名全军。',
    bioEn: 'Star Rift ace pilot renowned across the fleet for Phase Blink strikes.',
  },
};

export function personaPortrait(e) {
  if (!e) return 'armor';
  if (HERO_PERSONAS[e.type]?.portrait) return HERO_PERSONAS[e.type].portrait;
  const def = UNITS[e.type];
  if (!def) return 'armor';
  if (def.fly) return 'pilot';
  if (def.capture || e.type === 'harvester' || e.type === 'mcv') return 'tech';
  if (def.inf) return 'infantry';
  return 'armor';
}

export function unitPersona(e, world = null) {
  if (!e || e.kind !== 'unit') return null;
  if (e.customPersona) return e.customPersona;
  if (HERO_PERSONAS[e.type]) return HERO_PERSONAS[e.type];
  const faction = world?.sides?.[e.side]?.faction ?? (e.side === 'enemy' ? 'enemy' : 'player');
  const pool = faction === 'enemy' ? SOVIET_NAMES : ALLIED_NAMES;
  const base = pool[(e.id || 0) % pool.length];
  return { ...base, portrait: personaPortrait(e) };
}

export function formatChronicleClock(ticks) {
  const s = Math.max(0, Math.floor((ticks || 0) / TICK_RATE));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function initChronicle(world) {
  world.chronicle = [];       // [{ tick, clock, kind, zh, en }]
  world.fallenHeroes = [];    // 阵亡的高战绩/老兵单位档案（供赛后战地纪念碑致敬）
  world._lastCommsTick = -999;
}

export function recordChronicle(world, kind, entry) {
  if (!world?.chronicle) return;
  world.chronicle.push({
    tick: world.tickCount,
    clock: formatChronicleClock(world.tickCount),
    kind,
    zh: entry.zh,
    en: entry.en,
    ...(Number.isFinite(entry.x) && Number.isFinite(entry.y) ? { x: +entry.x.toFixed(1), y: +entry.y.toFixed(1) } : {}),
  });
  if (world.chronicle.length > 24) world.chronicle.shift();
}

// 为单个作战单位记录本局真实亲历的个人战地记忆（点击选中时直接呈现，非静态敷衍模板）
export function recordUnitMemory(world, u, zh, en) {
  if (!u || u.kind !== 'unit') return;
  u.memories ??= [];
  const clock = formatChronicleClock(world?.tickCount || 0);
  if (u.memories.some(m => m.zh === zh)) return;
  u.memories.push({ clock, zh, en });
  if (u.memories.length > 4) u.memories.shift();
}

// 发送人物实况无线电语音通讯（带专属军事头像、真名呼号与临场台词，24s 冷却防刷屏）
export function emitCharacterComms(world, speakerUnit, { tone = 'ally', titleZh, titleEn, lineZh, lineEn, force = false }) {
  if (!world?.events) return false;
  if (!force && world.tickCount - (world._lastCommsTick ?? -999) < 24 * TICK_RATE) return false;
  world._lastCommsTick = world.tickCount;
  const p = speakerUnit ? unitPersona(speakerUnit, world) : null;
  const portrait = speakerUnit ? personaPortrait(speakerUnit) : 'ally_cmd';
  const unitName = speakerUnit ? (UNITS[speakerUnit.type]?.name || speakerUnit.type) : '';
  const callsignZh = p ? `${p.zh} · ${unitName}` : '前线战地通讯';
  const callsignEn = p ? `${p.en}` : 'FRONT-LINE COMMS';
  world.events.push({
    type: 'characterComms',
    speaker: portrait,
    tone,
    callsignZh, callsignEn,
    titleZh, titleEn,
    lineZh, lineEn,
  });
  return true;
}

const EN_VICTIM_NAMES = {
  terror_drone: 'Terror Drone', tesla_trooper: 'Tesla Trooper', bunker_civ: 'Urban Bunker',
  npower: 'Nuclear Reactor', apoc: 'Apocalypse Tank', titan: 'Aegis Titan',
  mlrs: 'MLRS Artillery', longsword: 'Longsword MLRS', gunship: 'Valkyrie Gunship',
  carrier: 'Meteor Carrier', kirov: 'Kirov Airship', aurora: 'Aurora Heavy',
  prism: 'Prism Tank', mirage: 'Mirage Tank', cheetah: 'Cheetah Tank', tyrant: 'Tyrant Heavy',
  hunter: 'AA Hunter', hovercraft: 'Hovercraft', harvester: 'Harvester', mcv: 'MCV',
  yard: 'Construction Yard', refinery: 'Ore Refinery', factory: 'War Factory',
  barracks: 'Barracks', radar: 'Radar Spire', tesla: 'Tesla Coil', laser: 'Laser Turret',
  sam: 'SAM Site', super: 'Superweapon',
};
function formatEnVictim(type) {
  return EN_VICTIM_NAMES[type] || String(type || 'unit').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// 实战击杀后形成「战友羁绊配对」与真实战地记忆（附近并肩作战的友军建立生死战友关系）
export function onCombatKillBond(world, killer, victim) {
  if (!world || !killer || killer.kind !== 'unit' || killer.dead || !victim) return;
  const vDef = victim.kind === 'building' ? BUILDINGS[victim.type] : UNITS[victim.type];
  const notableVictim = victim.kind === 'building' || (vDef?.cost ?? 0) >= 650 || vDef?.uniqueHero;
  if (notableVictim && vDef) {
    recordUnitMemory(world, killer,
      `击毁敌军${vDef.name}`,
      `Destroyed hostile ${formatEnVictim(victim.type)}`,
    );
  }
  // 尚未结成战友羁绊的单位：与 5.5 格内并肩作战的友军结为生死战友！
  if (!killer.bondPartner) {
    let buddy = null, bestD = 5.6;
    for (const ally of world.entities.values()) {
      if (ally.dead || ally.kind !== 'unit' || ally.id === killer.id) continue;
      if (!world.allied(ally.side, killer.side)) continue;
      const d = dist(ally.x, ally.y, killer.x, killer.y);
      if (d < bestD) { bestD = d; buddy = ally; }
    }
    if (buddy) {
      const kp = unitPersona(killer, world);
      const bp = unitPersona(buddy, world);
      killer.bondPartner = { id: buddy.id, nameZh: bp.zh, nameEn: bp.en, kia: false };
      recordUnitMemory(world, killer, `与${bp.zh}并肩突击`, `Fought side by side with ${bp.en}`);
      if (!buddy.bondPartner) {
        buddy.bondPartner = { id: killer.id, nameZh: kp.zh, nameEn: kp.en, kia: false };
        recordUnitMemory(world, buddy, `与${kp.zh}并肩突击`, `Fought side by side with ${kp.en}`);
      }
    }
  }
}

// 单位晋升老兵 / 王牌时记入个人记忆、战役编年史并触发电台通讯
export function onUnitPromoted(world, u) {
  if (!u || u.kind !== 'unit' || !world?.chronicle) return;
  const p = unitPersona(u, world);
  const uName = UNITS[u.type]?.name || u.type;
  if (u.level === 2) {
    recordUnitMemory(world, u, '浴血封王，晋升 Lv3 战区王牌', 'Promoted to Lv3 Theater Ace');
  } else if (u.level === 1) {
    recordUnitMemory(world, u, '历经火线考验，晋升战地老兵', 'Earned Veteran combat stripes');
  }
  if (u.side !== world.localSide && !world.spectating) return;
  if (u.level === 2) {
    recordChronicle(world, 'ace', {
      zh: `${p.zh}（${uName}）浴血封王，晋升 Lv3 战区王牌！`,
      en: `${p.en} forged through fire — promoted to Lv3 Theater Ace!`,
      x: u.x, y: u.y,
    });
    if (u.side === world.humanSide) {
      emitCharacterComms(world, u, {
        tone: 'gold',
        titleZh: '战区王牌 · 火力全面解放',
        titleEn: 'THEATER ACE · FULL FIREPOWER',
        lineZh: `“炮管烧红也挡不住我们——指挥官，把最硬的敌方防线交给我来砸开！”`,
        lineEn: `"Barrels glowing hot and steady—Commander, point us at their heaviest armor!"`,
      });
    }
  } else if (u.level === 1 && world.chronicle.filter(c => c.kind === 'vet').length < 3) {
    recordChronicle(world, 'vet', {
      zh: `${p.zh}（${uName}）崭露头角，晋升战地老兵。`,
      en: `${p.en} rose through combat to earn Veteran stripes.`,
      x: u.x, y: u.y,
    });
  }
}

// 绝境生还检测：单位曾在实战中跌破 22% 生命，后被成功抢修恢复至 85%+ → 授予「死里逃生」荣誉勋章 + 真实电台通话
export function checkMiracleSurvivor(world, u) {
  if (!u || u.kind !== 'unit' || u.dead || u.miracleMedal) return false;
  const r = u.maxHp > 0 ? u.hp / u.maxHp : 1;
  if (r < 0.22) { u._nearDeath = true; return false; }
  if (u._nearDeath && r >= 0.85) {
    u.miracleMedal = true;
    const p = unitPersona(u, world);
    recordUnitMemory(world, u, '重伤濒危之际抢修归队〔死里逃生〕', 'Survived critical hull failure and rejoined the line');
    recordChronicle(world, 'miracle', {
      zh: `${p.zh} 绝境生还并满血重返前线，获颁「死里逃生」勋章！`,
      en: `${p.en} survived critical hull failure and returned to the line (Miracle Survivor)!`,
      x: u.x, y: u.y,
    });
    if (u.side === world.humanSide) {
      emitCharacterComms(world, u, {
        tone: 'gold',
        titleZh: '绝境生还 · 装甲重返战线',
        titleEn: 'MIRACLE SURVIVOR · BACK IN ACTION',
        lineZh: `“刚才底盘差点炸穿，多亏后勤把焊缝拉住了——我还站着，继续推进！”`,
        lineEn: `"Hull nearly buckled back there, but the welds held—we're back on the line, moving up!"`,
      });
    }
    return true;
  }
  return false;
}

// 战友羁绊复仇：仅真正的老兵/王牌/英雄阵亡触发编年史与复仇超频（普通新兵阵亡仅更新战友档案，杜绝开局 4 秒随机刷屏）
export function onComradeFallen(world, victim) {
  if (!victim || victim.kind !== 'unit' || !world?.chronicle) return 0;
  for (const ally of world.entities.values()) {
    if (!ally.dead && ally.kind === 'unit' && ally.bondPartner?.id === victim.id) ally.bondPartner.kia = true;
  }
  const isHeroOrAce = (victim.level || 0) >= 2 || !!UNITS[victim.type]?.uniqueHero || !!victim.carriedVeteran;
  const isNotable = (victim.level || 0) >= 1 || (victim.kills || 0) >= 2 || isHeroOrAce;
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
    carriedVeteran: !!victim.carriedVeteran,
    missionsServed: victim.missionsServed || 1,
    nameZh: p.zh,
    nameEn: p.en,
    memories: (victim.memories || []).slice(),
    bondPartner: victim.bondPartner ? { ...victim.bondPartner } : null,
    persona: p,
    portrait: personaPortrait(victim),
    kia: true,
  });
  if (victim.carriedVeteran && victim.side === world.humanSide) {
    world.events.push({ type: 'cameraFocus', x: victim.x, y: victim.y, dur: 2.0 });
    world.events.push({
      type: 'dramaBanner', level: 'danger',
      title: `✦ 跨幕王牌陨落 · ${p.zh}`,
      sub: `曾随队征战 ${victim.missionsServed || 2} 幕、累计击毁 ${victim.kills || 0} 敌——姓名将永铭战区纪念碑`,
    });
  }
  if (world.fallenHeroes.length > 16) world.fallenHeroes.shift();

  let avengers = 0;
  let leadAvenger = null;
  for (const ally of world.entities.values()) {
    if (ally.dead || ally.kind !== 'unit' || ally.id === victim.id) continue;
    if (!world.allied(ally.side, victim.side)) continue;
    if (ally.bondPartner?.id === victim.id) ally.bondPartner.kia = true;
    if (dist(ally.x, ally.y, victim.x, victim.y) <= 6.0) {
      ally.overclock = Math.max(ally.overclock || 0, 5 * TICK_RATE);
      avengers++;
      recordUnitMemory(world, ally, `目睹${p.zh}殉职，誓死复仇`, `Witnessed ${p.en} fall; swore vengeance`);
      if (!leadAvenger || ally.bondPartner?.id === victim.id || (ally.level || 0) > (leadAvenger.level || 0)) {
        leadAvenger = ally;
      }
    }
  }

  if (avengers > 0) {
    world.fx.push({ type: 'pulse', side: victim.side, x: victim.x, y: victim.y, r: 4.2, ttl: 20, max: 20 });
    if (victim.side === world.humanSide || world.allied(world.localSide, victim.side)) {
      recordChronicle(world, 'revenge', {
        zh: `${p.zh} 壮烈殉职（生前击毁 ${victim.kills || 0} 敌），激发周围 ${avengers} 名战友誓死复仇！`,
        en: `${p.en} fell in battle (${victim.kills || 0} kills), inspiring ${avengers} nearby comrades into a vengeance surge!`,
        x: victim.x, y: victim.y,
      });
      if (leadAvenger && isHeroOrAce) {
        emitCharacterComms(world, leadAvenger, {
          tone: 'danger',
          titleZh: '王牌殉职 · 全连誓死复仇',
          titleEn: 'ACE FALLEN · VENGEANCE SURGE',
          lineZh: `“${p.zh}没能回来……全连引擎超频，压上火线，替他把这道防线碾碎！”`,
          lineEn: `"${p.en} didn't make it out... Full engine overdrive—push the line and make them pay!"`,
        });
      }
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
      memories: (u.memories || []).slice(),
      bondPartner: u.bondPartner ? { ...u.bondPartner } : null,
      persona: unitPersona(u, world),
      portrait: personaPortrait(u),
      kia: false,
    });
  }
  for (const fallen of world.fallenHeroes || []) {
    if (focusSide && !world.allied(focusSide, fallen.side)) continue;
    candidates.push(fallen);
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const armedA = UNITS[a.type]?.weapon ? 1 : 0;
    const armedB = UNITS[b.type]?.weapon ? 1 : 0;
    const scoreA = a.kills * 100 + a.level * 120 + (a.miracleMedal ? 80 : 0) + (UNITS[a.type]?.uniqueHero ? 60 : 0) + armedA * 220;
    const scoreB = b.kills * 100 + b.level * 120 + (b.miracleMedal ? 80 : 0) + (UNITS[b.type]?.uniqueHero ? 60 : 0) + armedB * 220;
    return scoreB - scoreA || armedB - armedA || a.id - b.id;
  });
  return candidates[0];
}
