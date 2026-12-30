// Pro Esports Broadcast Caster & Camera-Sync Director Analyzer (Pure Deterministic L4 Sim Helper)
// Synthesizes live skirmishes, clutch reversals, base raids, flagship kills, and commander strategic intent
// with exact world coordinates (x, y) & camera hold durations so Broadcast Auto-Cam and TV Lower-Third
// commentary stay 100% locked onto the same on-screen action. Zero Math.random / Date.now / DOM / Three.js.

import { UNITS, BUILDINGS, TICK_RATE } from '../config.js';
import { OBJECTIVE_REWARDS } from './battleObjectives.js';

const FLAGSHIP_SET = new Set(['titan', 'apoc', 'kirov', 'carrier', 'gunship', 'vanguard', 'volkov']);
const TECH_BUILDINGS = new Set(['radar', 'npower', 'super', 'factory', 'refinery']);

const UNIT_EN = {
  rifle: 'Riflemen', rocket: 'Rocket Troopers', engineer: 'Engineer', flamer: 'Flamers',
  tesla_trooper: 'Tesla Troopers', terror_drone: 'Terror Drones',
  cheetah: 'Cheetah MBTs', tyrant: 'Tyrant Heavy Tanks', hunter: 'Hunter AA',
  harvester: 'Harvester', mcv: 'MCV', mirage: 'Mirage Tanks', prism: 'Prism Tanks',
  aurora: 'Aurora', ghost: 'Stealth Recon', reaper: 'Reaper Drones',
  mlrs: 'MLRS', longsword: 'Longsword', hovercraft: 'Hovercraft',
  titan: 'Titan Mech', apoc: 'Apocalypse Tank', kirov: 'Kirov Airship',
  carrier: 'Sky Carrier', gunship: 'Dawn Gunship', vanguard: 'Vanguard Hero', volkov: 'Volkov Hero',
};

const BLD_EN = {
  yard: 'Construction Yard', power: 'Power Plant', npower: 'Nuclear Reactor',
  barracks: 'Barracks', factory: 'War Factory', refinery: 'Ore Refinery',
  radar: 'Radar Dome', super: 'Superweapon Silo',
};

function unitNameZh(type) {
  return UNITS[type]?.name || type;
}

function unitNameEn(type) {
  return UNIT_EN[type] || String(type || 'Unit').toUpperCase();
}

export function describeSector(world, x, y) {
  const w = world?.w || 96;
  const h = world?.h || 96;
  const nx = (Number.isFinite(x) ? x : w * 0.5) / w;
  const ny = (Number.isFinite(y) ? y : h * 0.5) / h;
  const inCenter = nx >= 0.36 && nx <= 0.64 && ny >= 0.36 && ny <= 0.64;
  if (inCenter) {
    if (world?.mapType === 'urban') return { zh: '中路市政废墟', en: 'Central Civic Ruins' };
    if (world?.mapType === 'river') return { zh: '河谷中路桥头', en: 'Central River Bridge' };
    if (world?.mapType === 'arctic') return { zh: '中路冰原要塞', en: 'Central Glacier Ridge' };
    if (world?.mapType === 'maze') return { zh: '玄武峡谷中腹', en: 'Basalt Canyon Center' };
    return { zh: '中场核心战区', en: 'Midfield Center' };
  }
  const nsZh = ny < 0.36 ? '北' : ny > 0.64 ? '南' : '';
  const ewZh = nx < 0.36 ? '西' : nx > 0.64 ? '东' : '';
  const nsEn = ny < 0.36 ? 'North' : ny > 0.64 ? 'South' : '';
  const ewEn = nx < 0.36 ? 'West' : nx > 0.64 ? 'East' : '';
  const dirZh = (ewZh && nsZh) ? `${ewZh}${nsZh}翼` : (nsZh || ewZh) ? `${nsZh || ewZh}线` : '中路';
  const dirEn = (nsEn && ewEn) ? `${nsEn}-${ewEn} Flank` : (nsEn || ewEn) ? `${nsEn || ewEn} Front` : 'Midfield';
  return { zh: dirZh, en: dirEn };
}

function summarizeForce(units) {
  const counts = new Map();
  let totalCost = 0;
  for (const u of units) {
    const cost = UNITS[u.type]?.cost || 250;
    totalCost += cost;
    counts.set(u.type, (counts.get(u.type) || 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => {
    const valA = (UNITS[a[0]]?.cost || 200) * a[1];
    const valB = (UNITS[b[0]]?.cost || 200) * b[1];
    return valB - valA;
  });
  const top = ranked.slice(0, 2);
  const zh = top.map(([t, n]) => (n > 1 ? `${n}台${unitNameZh(t)}` : unitNameZh(t))).join('+');
  const en = top.map(([t, n]) => (n > 1 ? `${n}x ${unitNameEn(t)}` : unitNameEn(t))).join(' + ');
  return { zh: zh || '作战编队', en: en || 'strike force', count: units.length, value: totalCost };
}

function shortIntentSnippet(raw, maxLen = 28) {
  const s = String(raw || '').replace(/[\r\n]+/g, ' ').trim();
  if (!s || /^Holding formation/i.test(s) || /^保持阵型待命/.test(s)) return '';
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

export function createBroadcastCasterState() {
  return {
    seenCombatEvents: new Set(),
    announcedElims: new Set(),
    announcedOpening: false,
    announcedFinals: false,
    lastSkirmishAt: new Map(),   // sectorKey -> tick
    lastRaidAt: new Map(),       // victimSide -> tick
    lastReversalAt: new Map(),   // side -> tick
    lastIntentAt: -9999,
    lastAnyBeatAt: -9999,
    prevKills: new Map(),        // side -> kills
    prevLost: new Map(),         // side -> lost
    recentLossTick: new Map(),   // side -> tick of significant loss
    prevTechBlds: new Map(),     // side -> Set<buildingType>
    intentCursor: 0,
  };
}

/**
 * Evaluates current simulation state + combatLog + latest commander intents and emits
 * synchronized Pro Esports Broadcast Caster beats with exact camera coordinates (x, y) & holdSec.
 * Returns an array of beat objects sorted by priority descending (at most 2 per flush to prevent spam).
 */
export function evaluateBroadcastBeats(world, state, { nameOf, latestIntents = null } = {}) {
  if (!world || !state) return [];
  const tick = world.tickCount || 0;
  const label = side => (nameOf ? nameOf(side) : String(side || '').toUpperCase());
  const beats = [];

  const pushBeat = (b) => {
    beats.push({
      kind: 'event',
      caster: true,
      priority: 1,
      holdSec: 5.0,
      ...b,
      ...(Number.isFinite(b.x) && Number.isFinite(b.y)
        ? { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10 }
        : {}),
    });
  };

  // ---------- 1) 高优先级确定性战局事件（旗舰斩杀 / 绝境反击 / 连斩狂暴 / 热点争夺 / 超武 / 终局雷达） ----------
  for (const ev of world.combatLog || []) {
    if (!ev || state.seenCombatEvents.has(ev)) continue;
    state.seenCombatEvents.add(ev);

    if (ev.kind === 'flagshipKill') {
      const killer = label(ev.killerSide);
      const victim = label(ev.victimSide);
      const uZh = unitNameZh(ev.victimType || 'flagship');
      const uEn = unitNameEn(ev.victimType || 'flagship');
      const sec = describeSector(world, ev.x, ev.y);
      const bounty = ev.bounty || 400;
      pushBeat({
        side: ev.killerSide,
        tag: 'FLAGSHIP DOWN',
        tagZh: '旗舰陨落',
        priority: 4,
        holdSec: 6.2,
        x: ev.x,
        y: ev.y,
        thought: `FLAGSHIP DOWN! ${killer} destroyed ${victim}'s ${uEn} in ${sec.en} (+$${bounty} bounty) — massive firepower swing!`,
        thoughtZh: `${killer} 在${sec.zh}集火击毁 ${victim} 核心旗舰「${uZh}」，独揽 $${bounty} 屠龙赏金，正面火力天平瞬间倾斜！`,
      });
    } else if (ev.kind === 'lastStand') {
      const who = label(ev.side);
      const sec = describeSector(world, ev.x, ev.y);
      pushBeat({
        side: ev.side,
        tag: 'LAST STAND',
        tagZh: '绝地反击',
        priority: 4,
        holdSec: 6.0,
        x: ev.x,
        y: ev.y,
        thought: `LAST STAND! ${who}'s HQ in ${sec.en} hits critical HP and triggers full-army overdrive!`,
        thoughtZh: `${who} ${sec.zh}主基地濒临陷落，触发「背水一战」全军超频反扑，生死一线！`,
      });
    } else if (ev.kind === 'killSpree') {
      const who = label(ev.side);
      const uZh = unitNameZh(ev.unitType || 'unit');
      const uEn = unitNameEn(ev.unitType || 'unit');
      const k = ev.kills || 5;
      const sec = describeSector(world, ev.x, ev.y);
      pushBeat({
        side: ev.side,
        tag: k >= 10 ? 'UNSTOPPABLE ACE' : 'KILL SPREE',
        tagZh: k >= 10 ? '战神封神' : '王牌连斩',
        priority: k >= 10 ? 4 : 3,
        holdSec: 5.5,
        x: ev.x,
        y: ev.y,
        thought: `${k}-KILL ${k >= 10 ? 'UNSTOPPABLE' : 'RAMPAGE'}! ${who}'s veteran ${uEn} is tearing through ${sec.en}!`,
        thoughtZh: `${who} 的王牌「${uZh}」在${sec.zh}杀红了眼，狂揽 ${k} 连斩${k >= 10 ? '直接封神' : '打穿敌阵'}！`,
      });
    } else if (ev.kind === 'objective' && ev.state === 'claimed') {
      const who = label(ev.side);
      const rw = OBJECTIVE_REWARDS.find(r => r.id === ev.reward);
      const sec = describeSector(world, ev.x, ev.y);
      pushBeat({
        side: ev.side,
        tag: 'DROP ZONE',
        tagZh: '热点易主',
        priority: 3,
        holdSec: 5.2,
        x: ev.x,
        y: ev.y,
        thought: `${who} captured Drop Zone (${rw?.nameEn || ev.reward}) in ${sec.en}, seizing huge mid-game momentum!`,
        thoughtZh: `${who} 强硬拿下${sec.zh}战略空投点「${rw?.nameZh || ev.reward}」，顺势抢占全图节奏主动权！`,
      });
    } else if (ev.kind === 'superArming') {
      const who = label(ev.side);
      const blds = world.buildingsOf(ev.side);
      const silo = blds.find(b => b.type === 'radar' || b.type === 'npower' || b.type === 'yard') || blds[0];
      const sec = describeSector(world, silo?.x, silo?.y);
      const sSec = ev.readyInSec || 30;
      pushBeat({
        side: ev.side,
        tag: 'SUPERWEAPON',
        tagZh: '超武读秒',
        priority: 3,
        holdSec: 5.0,
        x: silo?.x,
        y: silo?.y,
        thought: `SUPERWEAPON ALERT! ${who}'s strategic silo in ${sec.en} is charging — impact ready in ${sSec}s!`,
        thoughtZh: `${who} 在${sec.zh}拍下超级武器开始倒计时，${sSec} 秒后毁灭打击就绪，对手必须抢先破阵！`,
      });
    } else if (ev.kind === 'endgameSweep') {
      const target = label(ev.targetSide);
      const sec = describeSector(world, ev.x, ev.y);
      pushBeat({
        side: ev.targetSide,
        tag: 'SATELLITE SWEEP',
        tagZh: '终局锁敌',
        priority: 3,
        holdSec: 5.0,
        x: ev.x,
        y: ev.y,
        thought: `Endgame Satellite Sweep locks onto ${target}'s last survivors in ${sec.en} — nowhere left to hide!`,
        thoughtZh: `终局决战雷达全图点亮 ${target} 位于${sec.zh}的残存单位，决胜收官一触即发！`,
      });
    }
  }

  // ---------- 2) 淘汰播报 + 4人吃鸡进入 1v1 决赛圈播报 ----------
  for (const side of world.eliminated || []) {
    if (state.announcedElims.has(side)) continue;
    state.announcedElims.add(side);
    const who = label(side);
    const alive = (world.sideIds || []).filter(s => !world.eliminated?.has(s));
    const remainTxtZh = alive.length >= 2 ? `场上还剩 ${alive.length} 强混战！` : '胜负尘埃落定！';
    const remainTxtEn = alive.length >= 2 ? `${alive.length} commanders remain!` : 'Match decided!';
    pushBeat({
      side,
      tag: 'ELIMINATED',
      tagZh: '选手出局',
      priority: 4,
      holdSec: 5.5,
      thought: `${who} has been ELIMINATED! ${remainTxtEn}`,
      thoughtZh: `${who} 基地沦陷全军覆没、遗憾出局！${remainTxtZh}`,
    });
    if (!state.announcedFinals && (world.sideIds?.length || 0) >= 3 && alive.length === 2) {
      state.announcedFinals = true;
      const [sA, sB] = alive;
      const focusUnit = world.unitsOf(sA).find(u => u.weapon) || world.buildingsOf(sA)[0];
      pushBeat({
        side: sA,
        tag: 'GRAND FINALS',
        tagZh: '决赛圈',
        priority: 4,
        holdSec: 5.5,
        x: focusUnit?.x,
        y: focusUnit?.y,
        thought: `FINAL 1v1! ${label(sA)} vs ${label(sB)} — last commander standing takes the crown!`,
        thoughtZh: `决赛圈打响！${label(sA)} 与 ${label(sB)} 挺进终极 1v1，谁能笑到最后？`,
      });
    }
  }

  // ---------- 3) 实时统计追踪（反杀 / 抄家偷矿 / 大规模遭遇战 / 战略意图解读） ----------
  const activeSides = (world.sideIds || []).filter(s => !world.eliminated?.has(s));
  const killsDelta = new Map();
  const lossDelta = new Map();
  for (const s of activeSides) {
    const kNow = world.stats?.[s]?.kills || 0;
    const lNow = world.stats?.[s]?.lost || 0;
    const dk = kNow - (state.prevKills.get(s) ?? kNow);
    const dl = lNow - (state.prevLost.get(s) ?? lNow);
    state.prevKills.set(s, kNow);
    state.prevLost.set(s, lNow);
    killsDelta.set(s, dk);
    lossDelta.set(s, dl);
    if (dl >= 2) state.recentLossTick.set(s, tick);
  }

  // Collect all live fighting units & base anchors
  const fighters = [];
  const baseBySide = new Map();
  for (const s of activeSides) {
    const blds = world.buildingsOf(s);
    const hub = blds.find(b => b.type === 'yard') || blds.find(b => b.type === 'refinery') || blds[0];
    if (hub) baseBySide.set(s, hub);
  }
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'unit' || !e.weapon) continue;
    if (e.targetId != null || (e.flash || 0) > 0) fighters.push(e);
  }

  // 3A) 极限反杀检测（近期刚吃亏/基地遭压或残血单位反手连续击杀 >= 2 敌军）
  if (!beats.length) {
    for (const s of activeSides) {
      const dk = killsDelta.get(s) || 0;
      const lastRev = state.lastReversalAt.get(s) ?? -9999;
      if (dk < 2 || tick - lastRev < 18 * TICK_RATE) continue;
      const recentLoss = tick - (state.recentLossTick.get(s) ?? -9999) <= 8 * TICK_RATE;
      const myFighters = fighters.filter(u => u.side === s);
      const clutchUnit = myFighters.find(u => u.maxHp > 0 && (u.hp / u.maxHp) <= 0.45 && ((UNITS[u.type]?.cost || 0) >= 500 || FLAGSHIP_SET.has(u.type)));
      const hub = baseBySide.get(s);
      const homeDefense = hub && myFighters.some(u => Math.hypot(u.x - hub.x, u.y - hub.y) <= 13);
      if (clutchUnit || (recentLoss && dk >= 2) || (homeDefense && dk >= 3)) {
        state.lastReversalAt.set(s, tick);
        const anchor = clutchUnit || myFighters[0] || hub;
        const sec = describeSector(world, anchor?.x, anchor?.y);
        const heroZh = clutchUnit ? `残血${unitNameZh(clutchUnit.type)}` : '守军主力';
        const heroEn = clutchUnit ? `low-HP ${unitNameEn(clutchUnit.type)}` : 'defending force';
        pushBeat({
          side: s,
          tag: 'CLUTCH REVERSAL',
          tagZh: '极限反杀',
          priority: 3,
          holdSec: 5.8,
          x: anchor?.x,
          y: anchor?.y,
          thought: `CLUTCH REVERSAL! ${label(s)}'s ${heroEn} holds under fire in ${sec.en} and wipes ${dk} attackers!`,
          thoughtZh: `漂亮！${label(s)} 的${heroZh}在${sec.zh}顶住压力打出一波极限反杀，瞬间带走 ${dk} 支来犯敌军！`,
        });
        break;
      }
    }
  }

  // 3B) 偷家 / 抄矿危机检测（敌军突入己方基地 12 格内且己方主力在外或矿车受袭）
  if (!beats.length && tick >= 25 * TICK_RATE) {
    for (const victim of activeSides) {
      const hub = baseBySide.get(victim);
      if (!hub) continue;
      const lastRaid = state.lastRaidAt.get(victim) ?? -9999;
      if (tick - lastRaid < 24 * TICK_RATE) continue;
      const raidersBySide = new Map();
      for (const e of world.entities.values()) {
        if (e.dead || e.kind !== 'unit' || !e.weapon || !world.hostile(e.side, victim)) continue;
        if (Math.hypot(e.x - hub.x, e.y - hub.y) <= 13) {
          let list = raidersBySide.get(e.side);
          if (!list) { list = []; raidersBySide.set(e.side, list); }
          list.push(e);
        }
      }
      let topRaider = null, topList = null, topVal = 0;
      for (const [rSide, list] of raidersBySide.entries()) {
        const val = list.reduce((sum, u) => sum + (UNITS[u.type]?.cost || 200), 0);
        if (list.length >= 2 && val >= 900 && val > topVal) {
          topVal = val; topRaider = rSide; topList = list;
        }
      }
      if (topRaider && topList) {
        state.lastRaidAt.set(victim, tick);
        const cx = topList.reduce((sum, u) => sum + u.x, 0) / topList.length;
        const cy = topList.reduce((sum, u) => sum + u.y, 0) / topList.length;
        const force = summarizeForce(topList);
        const sec = describeSector(world, hub.x, hub.y);
        const defendersNear = world.unitsOf(victim).filter(u => u.weapon && Math.hypot(u.x - hub.x, u.y - hub.y) <= 13).length;
        const panicZh = defendersNear <= 1 ? '后院空虚、急需立刻回防！' : '双方在基地门前展开贴身肉搏！';
        const panicEn = defendersNear <= 1 ? 'base is wide open — emergency recall needed!' : 'defenders scramble at the gates!';
        pushBeat({
          side: topRaider,
          tag: 'BASE RAID',
          tagZh: '偷家警报',
          priority: 3,
          holdSec: 5.5,
          x: cx,
          y: cy,
          thought: `BASE RAID! ${label(topRaider)} sends ${force.en} straight into ${label(victim)}'s ${sec.en} base — ${panicEn}`,
          thoughtZh: `偷家警报！${label(topRaider)} 派出${force.zh}直插 ${label(victim)} 的${sec.zh}老巢，${panicZh}`,
        });
        break;
      }
    }
  }

  // 3C) 大规模遭遇战检测（两方战斗集群在 10 格内交火，总兵力价值 >= $1400）
  if (!beats.length && fighters.length >= 3) {
    let bestCluster = null;
    for (const seedUnit of fighters) {
      const sideGroups = new Map();
      let sx = 0, sy = 0, total = 0;
      for (const other of fighters) {
        if (Math.hypot(other.x - seedUnit.x, other.y - seedUnit.y) > 10) continue;
        let arr = sideGroups.get(other.side);
        if (!arr) { arr = []; sideGroups.set(other.side, arr); }
        arr.push(other);
        sx += other.x; sy += other.y; total++;
      }
      if (sideGroups.size < 2 || total < 3) continue;
      const ordered = [...sideGroups.entries()]
        .map(([side, list]) => ({ side, force: summarizeForce(list) }))
        .sort((a, b) => b.force.value - a.force.value);
      const valSum = ordered[0].force.value + ordered[1].force.value;
      if (valSum < 1400) continue;
      if (!bestCluster || valSum > bestCluster.valSum) {
        bestCluster = {
          cx: sx / total, cy: sy / total, valSum,
          a: ordered[0], b: ordered[1],
        };
      }
    }
    if (bestCluster) {
      const sec = describeSector(world, bestCluster.cx, bestCluster.cy);
      const sectorKey = `${sec.en}:${bestCluster.a.side}:${bestCluster.b.side}`;
      const lastAt = state.lastSkirmishAt.get(sectorKey) ?? -9999;
      if (tick - lastAt >= 16 * TICK_RATE && tick - state.lastAnyBeatAt >= 5 * TICK_RATE) {
        state.lastSkirmishAt.set(sectorKey, tick);
        const edgeZh = bestCluster.a.force.value > bestCluster.b.force.value * 1.45
          ? `${label(bestCluster.a.side)} 火力占优正试图一口吃掉对手！`
          : '双方势均力敌、正面硬碰硬！';
        const edgeEn = bestCluster.a.force.value > bestCluster.b.force.value * 1.45
          ? `${label(bestCluster.a.side)} holds a clear firepower edge!`
          : 'dead-even armored slugfest!';
        pushBeat({
          side: bestCluster.a.side,
          tag: 'SKIRMISH',
          tagZh: '正面遭遇战',
          priority: 2,
          holdSec: 5.2,
          x: bestCluster.cx,
          y: bestCluster.cy,
          thought: `CLASH IN ${sec.en.toUpperCase()}! ${label(bestCluster.a.side)} (${bestCluster.a.force.en}) collides with ${label(bestCluster.b.side)} (${bestCluster.b.force.en}) — ${edgeEn}`,
          thoughtZh: `${sec.zh}爆发遭遇战！${label(bestCluster.a.side)}（${bestCluster.a.force.zh}）迎面撞上 ${label(bestCluster.b.side)}（${bestCluster.b.force.zh}），${edgeZh}`,
        });
      }
    }
  }

  // 3D-0) 开局和平期（1.5s–12s 无交火时）专业导播开场简报（介绍地图特色与参赛阵容，镜头对准中场核心区）
  if (!beats.length && !state.announcedOpening && tick >= 45 && tick <= 12 * TICK_RATE && activeSides.length >= 2) {
    state.announcedOpening = true;
    const MAP_ZH = { urban: '废墟都市', arctic: '雪原要塞', maze: '玄武峡谷', river: '晨雾河谷', plains: '战火草原', standard: '工业矿区' };
    const MAP_EN = { urban: 'Ruined Metropolis', arctic: 'Glacier Fortress', maze: 'Basalt Canyon', river: 'Misty Valley', plains: 'War Plains', standard: 'Industrial Basin' };
    const mZh = MAP_ZH[world.mapType] || '前线战区';
    const mEn = MAP_EN[world.mapType] || 'Frontline Theater';
    const rosterZh = activeSides.map(s => label(s)).join('、');
    const rosterEn = activeSides.map(s => label(s)).join(' vs ');
    pushBeat({
      side: activeSides[0],
      tag: 'LIVE OPENING',
      tagZh: '开局速报',
      priority: 1,
      holdSec: 5.5,
      x: (world.w || 96) * 0.5,
      y: (world.h || 96) * 0.5,
      thought: `Welcome to ${mEn}! ${rosterEn} deploy across the map — watch the opening expansion & midfield race!`,
      thoughtZh: `欢迎来到《${mZh}》直播现场！${rosterZh} 全面展开部署，首波矿区扩张与中场控图争夺一触即发！`,
    });
  }

  // 3D) 战局空窗期的战略意图剖析（攀科技 / 造旗舰 / 行军调动 + 结合该家大模型最新思维，镜头同步切到正在行动的部队或基地！）
  if (!beats.length && tick >= 6 * TICK_RATE && tick - state.lastAnyBeatAt >= 10 * TICK_RATE && tick - state.lastIntentAt >= 11 * TICK_RATE && activeSides.length) {
    let picked = null;
    for (let offset = 0; offset < activeSides.length; offset++) {
      const s = activeSides[(state.intentCursor + offset) % activeSides.length];
      const blds = world.buildingsOf(s);
      const units = world.unitsOf(s).filter(u => u.weapon && !u.harvester);
      const prevSet = state.prevTechBlds.get(s) || new Set();
      const newTech = blds.find(b => TECH_BUILDINGS.has(b.type) && !prevSet.has(b.type));
      if (newTech) {
        prevSet.add(newTech.type);
        state.prevTechBlds.set(s, prevSet);
        const sec = describeSector(world, newTech.x, newTech.y);
        const bZh = BUILDINGS[newTech.type]?.name || newTech.type;
        const bEn = BLD_EN[newTech.type] || newTech.type;
        const intentRaw = latestIntents?.get?.(s);
        const noteZh = shortIntentSnippet(intentRaw?.thoughtZh || intentRaw?.thought, 26);
        const noteSuffixZh = noteZh ? `（指令意图：${noteZh}）` : '';
        picked = {
          side: s,
          tag: 'MACRO INTENT',
          tagZh: '意图解读',
          priority: 1,
          holdSec: 4.5,
          x: newTech.x,
          y: newTech.y,
          thought: `MACRO CHECK: ${label(s)} brings ${bEn} online in ${sec.en} (${units.length} combat, $${Math.round(world.credits?.[s] || 0)}), accelerating tech curve.`,
          thoughtZh: `${label(s)} 在${sec.zh}落成「${bZh}」提速科技运营（当前 ${units.length} 战力 / $${Math.round(world.credits?.[s] || 0)}）${noteSuffixZh}。`,
        };
        state.intentCursor = (state.intentCursor + offset + 1) % activeSides.length;
        break;
      }

      // Check marching strike column heading toward a target
      const marching = units.filter(u => u.path?.length >= 2);
      if (marching.length >= 3) {
        const cx = marching.reduce((sum, u) => sum + u.x, 0) / marching.length;
        const cy = marching.reduce((sum, u) => sum + u.y, 0) / marching.length;
        const lastStep = marching[0].path[marching[0].path.length - 1];
        const destSec = describeSector(world, lastStep?.x ?? cx, lastStep?.y ?? cy);
        const force = summarizeForce(marching);
        const intentRaw = latestIntents?.get?.(s);
        const noteZh = shortIntentSnippet(intentRaw?.thoughtZh || intentRaw?.thought, 26);
        const noteSuffixZh = noteZh ? `——思路明确：「${noteZh}」` : '，一场硬仗即将打响！';
        picked = {
          side: s,
          tag: 'TACTICAL MOVE',
          tagZh: '战术调动',
          priority: 1,
          holdSec: 4.8,
          x: cx,
          y: cy,
          thought: `ON THE MOVE: ${label(s)} deploys ${force.en} toward ${destSec.en} to seize map control!`,
          thoughtZh: `${label(s)} 调动${force.zh}直扑${destSec.zh}${noteSuffixZh}`,
        };
        state.intentCursor = (state.intentCursor + offset + 1) % activeSides.length;
        break;
      }
    }
    if (picked) {
      state.lastIntentAt = tick;
      pushBeat(picked);
    }
  }

  if (beats.length) {
    state.lastAnyBeatAt = tick;
    beats.sort((a, b) => (b.priority || 1) - (a.priority || 1));
    return beats;
  }
  return [];
}
