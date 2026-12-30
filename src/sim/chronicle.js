// PR #28 人物故事线、真实战友羁绊配对、个人战局记忆、绝境生还勋章、电台通讯与战后英雄纪念碑
// 纯模拟与数据层：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { UNITS, BUILDINGS, TICK_RATE } from '../config.js';
import { dist } from './util.js';
import { HERO_PERSONAS, buildUniqueSoldierPersona } from '../data/characters.js';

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
  if (e._assignedPersona) return e._assignedPersona;
  const faction = world?.sides?.[e.side]?.faction ?? (e.side === 'enemy' ? 'enemy' : 'player');
  const base = buildUniqueSoldierPersona(faction, e.id || 0, world);
  const assigned = { ...base, portrait: personaPortrait(e) };
  e._assignedPersona = assigned;
  return assigned;
}

export function formatChronicleClock(ticks) {
  const s = Math.max(0, Math.floor((ticks || 0) / TICK_RATE));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function initChronicle(world) {
  world.chronicle = [];       // [{ tick, clock, kind, zh, en }]
  world.fallenHeroes = [];    // 阵亡的高战绩/老兵单位档案（供赛后战地纪念碑致敬）
  world._lastCommsTick = -999;
  world._usedPersonaNames = new Set();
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
      if (kp && bp && kp.zh !== bp.zh) {
        killer.bondPartner = { id: buddy.id, nameZh: bp.zh, nameEn: bp.en, kia: false };
        recordUnitMemory(world, killer, `与${bp.zh}并肩突击`, `Fought side by side with ${bp.en}`);
        if (!buddy.bondPartner) {
          buddy.bondPartner = { id: killer.id, nameZh: kp.zh, nameEn: kp.en, kia: false };
          recordUnitMemory(world, buddy, `与${kp.zh}并肩突击`, `Fought side by side with ${kp.en}`);
        }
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
      titleEn: `✦ VETERAN FALLEN · ${p.en}`,
      sub: `曾随队征战 ${victim.missionsServed || 2} 幕、累计击毁 ${victim.kills || 0} 敌——姓名将永铭战区纪念碑`,
      subEn: `Served ${victim.missionsServed || 2} tours · ${victim.kills || 0} kills — inscribed on the Theater Memorial`,
    });
  }
  if (world.fallenHeroes.length > 16) {
    const evictIdx = world.fallenHeroes.findIndex(h => !h.carriedVeteran);
    if (evictIdx >= 0) world.fallenHeroes.splice(evictIdx, 1);
    else world.fallenHeroes.shift();
  }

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
