// Live Esports Broadcast Director, Hype Engine, Spotlight Tracker & Reactive Danmaku Wave
// Server-only presentation/telemetry layer (NEVER touches deterministic src/sim/ state!).
// Gives the LLM Casting Desk event-driven sub-second wakeups + ONE clear storyline focus + live stadium hype!

import { TICK_RATE, UNITS, WEAPONS } from '../../src/config.js';
import { describeSector } from './broadcastCaster.mjs';
import { DIRECTOR_PHASE, ROOM_STATUS } from '../shared/states.mjs';

export { DIRECTOR_PHASE };

const HERO_TYPES = new Set(['vanguard', 'volkov', 'titan', 'apoc', 'kirov']);

function isAirUnit(u) {
  return !!UNITS[u?.type]?.fly;
}

function isAntiAirUnit(u) {
  const wKey = UNITS[u?.type]?.weapon;
  return !!(wKey && WEAPONS[wKey]?.canAir);
}

const DANMAKU_BANKS = {
  big_clash: {
    zh: ['正面撞上了！！', '这波团战打得太猛了', '666666', '炮火拉满！！', '谁顶得住这波火力', '焦点拉近！快看前排！'],
    en: ['HUGE CLASH!!', 'FIREPOWER OVERLOAD!', '666666', 'WHAT A FIGHT!', 'FRONT LINE MELTING!', 'HOLD THE LINE!'],
  },
  ace_spree: {
    zh: ['这台王牌杀疯了！！', '封神了封神了！！', '666 这走位无解', '快集火它啊！！', '全场 MVP 预定！', '根本打不死！'],
    en: ['ACE GOING INSANE!!', 'UNSTOPPABLE!!', 'FOCUS FIRE THAT UNIT!', 'MVP LOCKED IN!', '666666', 'MONSTER SPREE!'],
  },
  harvester_raid: {
    zh: ['矿车危！！', '经济命脉被抄了！', '快回防啊矿车要炸了', '这波偷矿太狠了', '没矿车怎么玩啊'],
    en: ['HARVESTERS UNDER FIRE!', 'ECONOMY RAIDED!!', 'DEFEND THE MINERS!', 'BRUTAL HARASS!', 'ECO IN SHAMBLES!'],
  },
  hero_down: {
    zh: ['英雄倒了！！', '王牌旗舰直接秒了！', '痛失核心大将！', '这波亏大了啊', '全场沸腾！！'],
    en: ['HERO DOWN!!', 'FLAGSHIP OBLITERATED!', 'HUGE LOSS!!', 'THE CROWD GOES WILD!', 'MASSIVE PICK!'],
  },
  base_siege: {
    zh: ['冲进家里了！！', '基地告急！！拆家了！', 'GG 倒计时了吗？！', '快回救基地车！', '强拆了强拆了！！'],
    en: ['IN THE MAIN BASE!!', 'BASE UNDER SIEGE!', 'IS THIS GG?!', 'SAVE THE CONYARD!', 'BASE RACE!!'],
  },
  comeback: {
    zh: ['惊天大翻盘！！', '胜率条直接反转了！', '老孙毒奶生效了！！', '这也能翻？！', '神仙剧本！！'],
    en: ['INSANE COMEBACK!!', 'WIN PROB FLIPPED!', 'CASTER CURSE IS REAL!', 'UNBELIEVABLE SWING!', 'CINEMA!!'],
  },
  super_ready: {
    zh: ['超级武器亮了！！', '要砸哪里？！', '快散兵！！核弹警告！', '灭世倒计时！'],
    en: ['SUPERWEAPON ONLINE!!', 'WHERE WILL IT DROP?!', 'SCATTER UNITS!!', 'DOOMSDAY CLOCK!'],
  },
  super_fired: {
    zh: ['超武发射了！！快跑！！', '天塌下来了！！', '核爆升空！！太震撼了！', '直接毁天灭地！！', '全场起立！！'],
    en: ['SUPERWEAPON LAUNCHED!!', 'TAKE COVER!!', 'MASSIVE IMPACT INCOMING!', 'ABSOLUTE DEVASTATION!', 'UNREAL!!'],
  },
  objective_spawn: {
    zh: ['中场空投刷了！！快去抢！', '战略热点激活，要打大团了！', '谁先占到谁起飞！', '焦点转中路！'],
    en: ['MIDFIELD DROP LIVE!!', 'FIGHT FOR THE OBJECTIVE!', 'HUGE REWARD IN MID!', 'RACE TO THE ZONE!'],
  },
  objective_claimed: {
    zh: ['抢到了！！这波直接起飞！', '截胡成功！！血赚！！', '空投老兵落地了！！', '胜负手出现了！！', '666666 太关键了！'],
    en: ['OBJECTIVE SECURED!!', 'MASSIVE STEAL!!', 'VETERANS DROPPING IN!', 'GAME-CHANGING PLAY!', '666666 CLUTCH!'],
  },
  air_gap: {
    zh: ['防空呢防空呢？？', '对面空军已经起飞了！', '家里零防空要出事', '快补防空车啊！'],
    en: ['WHERE IS THE AA?!', 'AIR FORCE INBOUND!', 'ZERO ANTI-AIR AT HOME!', 'BUILD FLAK NOW!'],
  },
  match_end: {
    zh: ['GG！！精彩对局！', '666666 太爽了！', '再来一局！互换阵营！', '这波 MVP 实至名归！', '节目效果拉满！'],
    en: ['GG!! WHAT A MATCH!', '666666 CINEMA!', 'RUN IT BACK! SWAP SIDES!', 'WELL DESERVED MVP!', 'PURE HYPE!'],
  },
  jinx: {
    zh: ['老孙又开始毒奶了', '哈哈哈哈别立 Flag 了', '经典毒奶现场', '刚夸完就出事'],
    en: ['CASTER CURSE INCOMING', 'DONT JINX THEM!', 'CLASSIC COMMENTATOR CURSE', 'AGED LIKE MILK'],
  },
};

const CROWD_NAMES_ZH = ['铁幕老炮', '红警十年粉', '光棱控', '中桥守望者', '基洛夫驾驶员', '双矿流玩家', '星际转行哥', '前排吃瓜', '防空警报员', '夜猫指挥官'];
const CROWD_NAMES_EN = ['IronVet', 'PrismMain', 'KirovFan', 'BridgeGuard', 'MacroKing', 'AegisAce', 'FlakSpotter', 'TankRush', 'NightCmdr', 'RtsFan'];

export function createBroadcastDirectorState(room) {
  return {
    hypeScore: 16,
    peakHypeScore: 16,
    directorPhase: DIRECTOR_PHASE.CALM, // 'CALM' | 'TENSION' | 'CLASH' | 'CLIMAX'
    spotlight: null,
    storyline: null,
    recentKills: [],       // rolling 8s kill records
    seenCombatEvents: new WeakSet(),
    seenAceIds: new Map(), // unitId -> highest milestone announced (5, 8, 12...)
    seenSuperFired: new Map(), // side -> count
    seatTape: [],          // live compact Tale-of-the-Tape stats for Win-Prob Bar
    lastEvalTick: -999,
    lastClashAlertTick: -999,
    lastRaidAlertTick: -999,
    lastSiegeAlertTick: -999,
    lastSuperAlertTick: -999,
    lastAirGapAlertTick: -999,
    lastWinProbSnap: null,
    lastComebackTick: -999,
    urgentSeq: 0,
    lastUrgentEvent: null,
    stingerSeq: 0,
    lastStinger: null,     // { seq, kind, intensity, x, y, tick }
    danmakuSeq: 0,
    danmakuFeed: [],       // last 28 bullets
    highlightReel: [],     // timestamped S-tier highlights for Show Recap & YouTube/Bilibili chapters
    waiters: new Set(),    // pending long-poll resolvers for LLM casting desk
    matchEndSignaled: false,
  };
}

function fmtHighlightClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function formatHighlightChapters(highlightReel = [], lang = 'zh') {
  const en = lang === 'en';
  const lines = [en ? '00:00 🎬 Match Kickoff' : '00:00 🎬 开局交锋'];
  for (const h of highlightReel || []) {
    if (!h) continue;
    const clock = h.clock || fmtHighlightClock(h.timeSec || 0);
    const title = en ? (h.titleEn || h.titleZh) : (h.titleZh || h.titleEn);
    if (title) lines.push(`${clock} ${title}`);
  }
  return lines.join('\n');
}

function phaseForHype(score) {
  if (score >= 82) return DIRECTOR_PHASE.CLIMAX;
  if (score >= 60) return DIRECTOR_PHASE.CLASH;
  if (score >= 34) return DIRECTOR_PHASE.TENSION;
  return DIRECTOR_PHASE.CALM;
}

function seatLabel(room, side) {
  const seat = room?.seatBySide?.get(side);
  if (seat?.agentName && seat.agentName !== 'External Agent') return seat.agentName;
  return side === 'enemy' ? '红军' : '蓝军';
}

function seatLabelEn(room, side) {
  const seat = room?.seatBySide?.get(side);
  if (seat?.agentName && !/[\u4e00-\u9fff]/.test(seat.agentName) && seat.agentName !== 'External Agent') return seat.agentName;
  return side === 'enemy' ? 'Red' : 'Blue';
}

export function pushDanmakuBullet(room, { textZh, textEn, style = 'normal', user = null, userEn = null } = {}) {
  const dir = room?.director;
  if (!dir) return null;
  const zh = String(textZh || textEn || '').trim().slice(0, 42);
  const en = String(textEn || textZh || '').trim().slice(0, 56);
  if (!zh && !en) return null;
  const uZh = user ? String(user).slice(0, 20) : null;
  const uEn = userEn ? String(userEn).slice(0, 20) : uZh;
  const bullet = {
    id: `dm-${room.id}-${++dir.danmakuSeq}`,
    seq: dir.danmakuSeq,
    textZh: zh,
    textEn: en,
    style,
    user: uZh,
    userEn: uEn,
    createdAt: Date.now(),
  };
  dir.danmakuFeed.push(bullet);
  if (dir.danmakuFeed.length > 28) dir.danmakuFeed.splice(0, dir.danmakuFeed.length - 28);
  return bullet;
}

export function emitDanmakuBurst(room, bankKey, { count = 3, style = 'hype', customZh = null, customEn = null } = {}) {
  const dir = room?.director;
  if (!dir) return;
  const bank = DANMAKU_BANKS[bankKey];
  if (!bank) return;
  const n = Math.max(1, Math.min(6, count));
  const seed = (dir.danmakuSeq * 7 + (room.match?.world?.tickCount || 0)) >>> 0;
  if (customZh || customEn) {
    const idx = seed % CROWD_NAMES_ZH.length;
    pushDanmakuBullet(room, {
      textZh: customZh || customEn,
      textEn: customEn || customZh,
      style,
      user: CROWD_NAMES_ZH[idx],
      userEn: CROWD_NAMES_EN[idx],
    });
  }
  const used = new Set();
  for (let i = 0; i < n; i++) {
    const pick = (seed + i * 3) % bank.zh.length;
    if (used.has(pick)) continue;
    used.add(pick);
    const nameIdx = (seed + i * 5) % CROWD_NAMES_ZH.length;
    pushDanmakuBullet(room, {
      textZh: bank.zh[pick],
      textEn: bank.en[pick % bank.en.length],
      style,
      user: CROWD_NAMES_ZH[nameIdx],
      userEn: CROWD_NAMES_EN[nameIdx],
    });
  }
}

export function triggerDirectorHighlight(room, ev = {}) {
  const dir = room?.director;
  const w = room?.match?.world;
  if (!dir || !w) return null;

  const urgency = Math.max(1, Math.min(5, Number(ev.urgency) || 4));
  const hypeBoost = Number(ev.hypeBoost) || (urgency >= 5 ? 36 : 24);
  dir.hypeScore = Math.min(100, Math.max(dir.hypeScore, urgency >= 5 ? 86 : 66) + Math.round(hypeBoost * 0.45));
  dir.peakHypeScore = Math.max(dir.peakHypeScore, dir.hypeScore);
  dir.directorPhase = phaseForHype(dir.hypeScore);

  const fx = Number.isFinite(Number(ev.x)) ? Math.round(Number(ev.x)) : undefined;
  const fy = Number.isFinite(Number(ev.y)) ? Math.round(Number(ev.y)) : undefined;
  const holdSec = Number(ev.holdSec) || (urgency >= 5 ? 11 : 8.5);

  const spotlight = {
    id: `sp-${room.id}-${++dir.urgentSeq}`,
    seq: dir.urgentSeq,
    kind: ev.kind || 'highlight',
    phase: dir.directorPhase,
    urgency,
    titleZh: String(ev.titleZh || '战场焦点').slice(0, 32),
    titleEn: String(ev.titleEn || 'BATTLE SPOTLIGHT').slice(0, 40),
    subtitleZh: String(ev.subtitleZh || '').slice(0, 52),
    subtitleEn: String(ev.subtitleEn || '').slice(0, 64),
    side: ev.side || null,
    unitId: ev.unitId || null,
    ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
    createdAtTick: w.tickCount,
    expiresAtTick: w.tickCount + Math.round(holdSec * TICK_RATE),
  };

  if (!dir.spotlight || urgency >= (dir.spotlight.urgency || 0) || w.tickCount >= (dir.spotlight.expiresAtTick || 0)) {
    dir.spotlight = spotlight;
  }

  dir.lastUrgentEvent = {
    seq: dir.urgentSeq,
    tick: w.tickCount,
    timeSec: Math.round((w.tickCount / TICK_RATE) * 10) / 10,
    kind: spotlight.kind,
    urgency,
    hypeScore: dir.hypeScore,
    directorPhase: dir.directorPhase,
    titleZh: spotlight.titleZh,
    subtitleZh: spotlight.subtitleZh,
    titleEn: spotlight.titleEn,
    subtitleEn: spotlight.subtitleEn,
    ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
  };

  if (urgency >= 4) {
    dir.highlightReel ??= [];
    const tSec = Math.round((w.tickCount / TICK_RATE) * 10) / 10;
    const lastSame = dir.highlightReel.findLast?.(h => h.kind === spotlight.kind)
      || [...dir.highlightReel].reverse().find(h => h.kind === spotlight.kind);
    if (!lastSame || (tSec - lastSame.timeSec) >= 3) {
      dir.highlightReel.push({
        seq: dir.urgentSeq,
        timeSec: tSec,
        clock: fmtHighlightClock(tSec),
        kind: spotlight.kind,
        urgency,
        hypeScore: dir.hypeScore,
        titleZh: spotlight.titleZh,
        titleEn: spotlight.titleEn,
        subtitleZh: spotlight.subtitleZh,
        subtitleEn: spotlight.subtitleEn,
        side: spotlight.side,
        ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
      });
      if (dir.highlightReel.length > 24) dir.highlightReel.shift();
    }
  }

  if (ev.stinger !== false && urgency >= 4) {
    dir.lastStinger = {
      seq: ++dir.stingerSeq,
      kind: ev.stingerKind || spotlight.kind,
      intensity: Math.min(1, Math.max(0.45, dir.hypeScore / 100)),
      ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
      tick: w.tickCount,
    };
  }

  if (ev.danmakuBank) {
    emitDanmakuBurst(room, ev.danmakuBank, {
      count: urgency >= 5 ? 5 : 3,
      style: urgency >= 5 ? 'hype' : (ev.side === 'enemy' ? 'red' : ev.side === 'player' ? 'blue' : 'hype'),
      customZh: ev.customBulletZh || null,
      customEn: ev.customBulletEn || null,
    });
  }

  // Wake any waiting event-driven LLM Casting Desk immediately!
  flushDirectorWaiters(room, spotlight.kind === 'match_end' ? 'MATCH_END' : 'S_TIER_HIGHLIGHT');
  return spotlight;
}

export function flushDirectorWaiters(room, reason = 'S_TIER_HIGHLIGHT') {
  const dir = room?.director;
  if (!dir || !dir.waiters.size) return;
  for (const w of [...dir.waiters]) {
    try { w(reason); } catch { /* ignore */ }
  }
}

export function waitForDirectorBeat(room, { maxSec = 7.5, sinceSeq = null, leadSec = 4.2, signal = null } = {}) {
  const dir = room?.director;
  const w = room?.match?.world;
  if (!dir || !w || room.status === ROOM_STATUS.DELETED) {
    return Promise.resolve({ wakeReason: room?.status === ROOM_STATUS.DELETED ? 'ROOM_CLOSED' : 'IMMEDIATE', waitedMs: 0 });
  }
  if (signal?.aborted) return Promise.resolve({ wakeReason: 'ABORTED', waitedMs: 0 });
  const cappedMs = Math.max(800, Math.min(16000, Math.round((Number(maxSec) || 7.5) * 1000)));
  const leadMs = Math.max(1500, Math.min(7000, Math.round((Number(leadSec) || 4.2) * 1000)));
  const startMs = Date.now();
  const baseSeq = Number.isFinite(Number(sinceSeq)) && sinceSeq !== null && sinceSeq !== ''
    ? Number(sinceSeq)
    : dir.urgentSeq;

  const isPlaybackClearForLead = (nowMs) => {
    const busyUntil = room.audience?.anchorBusyUntilMs || 0;
    return (busyUntil - nowMs) <= leadMs;
  };

  // Match end always wakes immediately
  if (w.winner || room.status === ROOM_STATUS.ENDED) {
    return Promise.resolve({ wakeReason: 'MATCH_END', waitedMs: 0 });
  }
  // Unseen S-tier highlight wakes immediately ONLY once current speech is within pipeline lead time (prevents 4-6 sentence pileups!)
  if (dir.urgentSeq > baseSeq && isPlaybackClearForLead(startMs)) {
    return Promise.resolve({ wakeReason: 'S_TIER_HIGHLIGHT', waitedMs: 0 });
  }

  return new Promise(resolve => {
    let settled = false;
    let pollTimer = null;
    let timeoutTimer = null;

    const onAbort = () => finish('ABORTED');

    const finish = (reason) => {
      if (settled) return;
      settled = true;
      dir.waiters.delete(onWake);
      if (pollTimer) clearInterval(pollTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      signal?.removeEventListener?.('abort', onAbort);
      resolve({ wakeReason: reason, waitedMs: Date.now() - startMs });
    };

    const onWake = (reason) => {
      const now = Date.now();
      if (reason === 'MATCH_END' || reason === 'ROOM_CLOSED') {
        finish(reason);
        return;
      }
      // Wait until current exchange is within lead time so new clips NEVER pile up behind unplayed sentences
      if (isPlaybackClearForLead(now) && (now - startMs) >= 600) {
        finish(reason);
      }
    };

    // Compute smooth calm target wake so dead air stays ~2.5-4.5s (NEVER 20s of silence!)
    const busyUntil0 = room.audience?.anchorBusyUntilMs || 0;
    const calmTargetMs = busyUntil0 > startMs
      ? Math.max(1800, Math.min(cappedMs, (busyUntil0 - startMs) - Math.round(leadMs * 0.45)))
      : Math.min(cappedMs, 4200);

    dir.waiters.add(onWake);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    pollTimer = setInterval(() => {
      const now = Date.now();
      if (room.status === ROOM_STATUS.DELETED) {
        finish('ROOM_CLOSED');
        return;
      }
      if (w.winner || room.status === ROOM_STATUS.ENDED) {
        finish('MATCH_END');
        return;
      }
      // S-tier highlight wakes as soon as current speech approaches its end
      if (dir.urgentSeq > baseSeq && isPlaybackClearForLead(now) && (now - startMs) >= 600) {
        finish('S_TIER_HIGHLIGHT');
        return;
      }
      // Smooth calm/tension beat once playback is within target pre-roll window
      const elapsed = now - startMs;
      if (elapsed >= calmTargetMs && isPlaybackClearForLead(now)) {
        finish(dir.directorPhase === DIRECTOR_PHASE.CLASH || dir.directorPhase === DIRECTOR_PHASE.CLIMAX ? 'CLASH_PULSE' : 'STORYLINE_BEAT');
      }
    }, 200);
    pollTimer.unref?.();

    timeoutTimer = setTimeout(() => {
      finish(dir.directorPhase === DIRECTOR_PHASE.CLASH || dir.directorPhase === DIRECTOR_PHASE.CLIMAX ? 'CLASH_PULSE' : 'STORYLINE_BEAT');
    }, cappedMs);
    timeoutTimer.unref?.();
  });
}

export function tickBroadcastDirector(room) {
  const dir = room?.director;
  const w = room?.match?.world;
  if (!dir || !w) return;

  const tick = w.tickCount;

  // 1) Process match-end S-tier wakeup once
  if (w.winner && !dir.matchEndSignaled) {
    dir.matchEndSignaled = true;
    const winSide = w.winner === 'draw' ? null : (room.seatMeta?.find(s => w.teamOf(s.side) === w.winner || s.side === w.winner)?.side || w.winner);
    const winZh = winSide ? seatLabel(room, winSide) : '平局';
    const winEn = winSide ? seatLabelEn(room, winSide) : 'DRAW';
    triggerDirectorHighlight(room, {
      kind: 'match_end',
      urgency: 5,
      hypeBoost: 45,
      titleZh: `🏆 终局决胜 · ${winZh} 获胜！`,
      titleEn: `🏆 VICTORY · ${winEn.toUpperCase()} WINS!`,
      subtitleZh: '全军压境锁定胜局，进入赛后复盘时刻',
      subtitleEn: 'Decisive finish — heading to post-match recap',
      side: winSide,
      stingerKind: 'comeback',
      danmakuBank: 'match_end',
      holdSec: 14,
    });
    return;
  }

  // 2) Ingest new combat events with WeakSet (never misses kills/objectives in 48-entry ring buffer)
  const OBJ_LABEL = {
    vault: { zh: '战略金库空投', en: 'War Vault' },
    orbital: { zh: '轨道精锐空投', en: 'Orbital Veteran Drop' },
    overdrive: { zh: '战区超频信标', en: 'Sector Overdrive' },
    prototype: { zh: '敌方试验旗舰', en: 'Classified Prototype' },
    supercharge: { zh: '轨道超武充能', en: 'Orbital Recharge' },
  };
  for (const ev of w.combatLog || []) {
    if (!ev || dir.seenCombatEvents.has(ev)) continue;
    dir.seenCombatEvents.add(ev);

    // Objective drop-zone spawn & heist captures (often the decisive turning point of the match!)
    if (ev.kind === 'objective') {
      const lbl = OBJ_LABEL[ev.reward] || { zh: '战略空投', en: 'Drop Zone' };
      if (ev.state === 'spawn') {
        triggerDirectorHighlight(room, {
          kind: 'objective_spawn',
          urgency: 4,
          hypeBoost: 24,
          titleZh: `✦ 热点激活 · ${lbl.zh}降临中场！`,
          titleEn: `✦ DROP ZONE · ${lbl.en.toUpperCase()} LIVE!`,
          subtitleZh: '双方主力全速向中场靠拢，大团一触即发！',
          subtitleEn: 'Both armies racing to contest midfield!',
          x: ev.x,
          y: ev.y,
          stingerKind: 'clash',
          danmakuBank: 'objective_spawn',
          holdSec: 9,
        });
      } else if (ev.state === 'claimed') {
        triggerDirectorHighlight(room, {
          kind: 'objective_claimed',
          urgency: 5,
          hypeBoost: 36,
          titleZh: `🏆 抢夺成功 · ${seatLabel(room, ev.side)}夺下${lbl.zh}！`,
          titleEn: `🏆 OBJECTIVE HEIST · ${seatLabelEn(room, ev.side)} CLAIMS ${lbl.en.toUpperCase()}!`,
          subtitleZh: '关键胜负手落地，战局节奏瞬间改写！',
          subtitleEn: 'Game-changing reward deployed on the field!',
          side: ev.side,
          x: ev.x,
          y: ev.y,
          stingerKind: 'ace',
          danmakuBank: 'objective_claimed',
          holdSec: 10,
        });
      }
      continue;
    }

    if (ev.kind === 'lastStand') {
      triggerDirectorHighlight(room, {
        kind: 'comeback',
        urgency: 5,
        hypeBoost: 36,
        titleZh: `🔥 背水一战 · ${seatLabel(room, ev.side)}触发绝境动员！`,
        titleEn: `🔥 LAST STAND · ${seatLabelEn(room, ev.side)} MOBILIZES!`,
        subtitleZh: '最后防线拉响反攻号角，全员死战到底！',
        subtitleEn: 'Emergency reinforcements rallying at the last line!',
        side: ev.side,
        x: ev.x,
        y: ev.y,
        stingerKind: 'comeback',
        danmakuBank: 'comeback',
        holdSec: 9.5,
      });
      continue;
    }

    if (ev.kind === 'suddenDeath') {
      triggerDirectorHighlight(room, {
        kind: 'big_clash',
        urgency: 5,
        hypeBoost: 40,
        titleZh: '⚡ 8:00 绝杀时刻 · 全线产能狂飙！',
        titleEn: '⚡ 8:00 SUDDEN DEATH · PRODUCTION OVERDRIVE!',
        subtitleZh: '全图战争机器超频运转，决胜大团一触即发！',
        subtitleEn: 'War factories overcharged — final decisive clash!',
        stingerKind: 'climax',
        danmakuBank: 'big_clash',
        holdSec: 10,
      });
      continue;
    }

    if (ev.kind !== 'kill') continue;

    const cost = Number(ev.cost) || 300;
    dir.recentKills.push({
      tick,
      cost,
      killerSide: ev.killerSide,
      victimSide: ev.victimSide,
      victimType: ev.victimType,
      killerType: ev.killerType,
      killerKills: ev.killerKills || 0,
      x: ev.x,
      y: ev.y,
    });

    // Direct S-tier triggers from individual kills:
    const sec = Number.isFinite(ev.x) && Number.isFinite(ev.y) ? describeSector(w, ev.x, ev.y) : { zh: '前线', en: 'Frontline' };
    const vNameZh = UNITS[ev.victimType]?.name || (ev.victimType === 'yard' ? '基地车' : ev.victimType === 'factory' ? '重工' : ev.victimType || '目标');

    // (a) Hero / Flagship / ConYard killed!
    if (ev.victimType === 'yard' || HERO_TYPES.has(ev.victimType) || cost >= 2000) {
      triggerDirectorHighlight(room, {
        kind: ev.victimType === 'yard' ? 'base_siege' : 'hero_down',
        urgency: 5,
        hypeBoost: 38,
        titleZh: ev.victimType === 'yard' ? `💥 基地爆破 · ${seatLabel(room, ev.victimSide)}主基地倒塌！` : `💥 王牌陨落 · ${vNameZh}阵亡！`,
        titleEn: ev.victimType === 'yard' ? `💥 CONYARD DOWN · ${seatLabelEn(room, ev.victimSide)}!` : `💥 FLAGSHIP DOWN · ${String(ev.victimType || '').toUpperCase()}!`,
        subtitleZh: `${sec.zh}爆发高价值击杀（$${cost}）`,
        subtitleEn: `High-value takedown at ${sec.en} ($${cost})`,
        side: ev.killerSide,
        x: ev.x,
        y: ev.y,
        stingerKind: 'climax',
        danmakuBank: ev.victimType === 'yard' ? 'base_siege' : 'hero_down',
      });
    } else if (ev.victimType === 'harvester' && (tick - dir.lastRaidAlertTick) >= 16 * TICK_RATE) {
      // (b) Harvester assassinated!
      dir.lastRaidAlertTick = tick;
      triggerDirectorHighlight(room, {
        kind: 'harvester_raid',
        urgency: 4,
        hypeBoost: 26,
        titleZh: `⚠ 截杀矿车 · ${seatLabel(room, ev.victimSide)}经济受创！`,
        titleEn: `⚠ HARVESTER DOWN · ${seatLabelEn(room, ev.victimSide)} ECO HIT!`,
        subtitleZh: `${sec.zh}矿线失守，产能节奏拉响警报`,
        subtitleEn: `Mining line raided at ${sec.en}`,
        side: ev.killerSide,
        x: ev.x,
        y: ev.y,
        stingerKind: 'clash',
        danmakuBank: 'harvester_raid',
      });
    }
  }

  // Prune kills older than 7s
  const cutoff = tick - 7 * TICK_RATE;
  while (dir.recentKills.length && dir.recentKills[0].tick < cutoff) dir.recentKills.shift();

  // Check burst teamfight (4+ kills or >= $2400 destroyed within 6s!)
  const recent6s = dir.recentKills.filter(k => k.tick >= tick - 6 * TICK_RATE);
  const recentVal = recent6s.reduce((s, k) => s + k.cost, 0);
  if ((recent6s.length >= 4 || recentVal >= 2600) && (tick - dir.lastClashAlertTick) >= 14 * TICK_RATE) {
    dir.lastClashAlertTick = tick;
    const latest = recent6s[recent6s.length - 1];
    const sec = Number.isFinite(latest?.x) && Number.isFinite(latest?.y) ? describeSector(w, latest.x, latest.y) : { zh: '中路', en: 'Midfield' };
    triggerDirectorHighlight(room, {
      kind: 'big_clash',
      urgency: 4,
      hypeBoost: 32,
      titleZh: `⚔ 正面大团 · ${sec.zh}激战正酣！`,
      titleEn: `⚔ MAJOR CLASH · ${sec.en.toUpperCase()}!`,
      subtitleZh: `6 秒内交火击毁 ${recent6s.length} 个目标（$${recentVal}）`,
      subtitleEn: `${recent6s.length} losses ($${recentVal}) in 6 seconds`,
      side: latest?.killerSide || null,
      x: latest?.x,
      y: latest?.y,
      stingerKind: 'clash',
      danmakuBank: 'big_clash',
    });
  }

  // 3) Periodic 1 Hz macro / spotlight / storyline / hype decay evaluation
  if (tick - dir.lastEvalTick < TICK_RATE) return;
  dir.lastEvalTick = tick;

  // Expire stale spotlight
  if (dir.spotlight && tick >= dir.spotlight.expiresAtTick) {
    dir.spotlight = null;
  }

  // Compute baseline tension score from current battlefield state
  let targetHype = 12 + Math.min(48, recent6s.length * 10 + Math.floor(recentVal / 160));
  if (w.suddenDeath) targetHype = Math.max(targetHype, 58);

  // Check win-prob sudden swing (guard leftSide/rightSide identity so 4P FFA seat swaps never trigger false comebacks)
  const wp = room.audience?.winProb;
  if (wp && Number.isFinite(wp.leftPct)) {
    if (!dir.lastWinProbSnap || dir.lastWinProbSnap.leftSide !== wp.leftSide || dir.lastWinProbSnap.rightSide !== wp.rightSide) {
      dir.lastWinProbSnap = { tick, leftPct: wp.leftPct, leftSide: wp.leftSide, rightSide: wp.rightSide };
    } else if (tick - dir.lastWinProbSnap.tick >= 20 * TICK_RATE) {
      const delta = wp.leftPct - dir.lastWinProbSnap.leftPct;
      if (Math.abs(delta) >= 16 && (tick - dir.lastComebackTick) >= 35 * TICK_RATE) {
        dir.lastComebackTick = tick;
        const swingSide = delta > 0 ? wp.leftSide : wp.rightSide;
        triggerDirectorHighlight(room, {
          kind: 'comeback',
          urgency: 5,
          hypeBoost: 36,
          titleZh: `🔥 局势大逆转 · ${seatLabel(room, swingSide)}胜率暴涨 +${Math.abs(delta)}%！`,
          titleEn: `🔥 MASSIVE SWING · ${seatLabelEn(room, swingSide)} +${Math.abs(delta)}%!`,
          subtitleZh: '战场天平剧烈倾斜，关键转折点已现！',
          subtitleEn: 'Momentum flipped sharply on the battlefield!',
          side: swingSide,
          stingerKind: 'comeback',
          danmakuBank: 'comeback',
        });
      }
      dir.lastWinProbSnap = { tick, leftPct: wp.leftPct, leftSide: wp.leftSide, rightSide: wp.rightSide };
    }
  }

  // Scan alive units & buildings for Ace Spree, Base Siege, Air-vs-No-AA, Superweapon Launch/Clock & Live Tape
  const seats = room.seatMeta || [];
  let topAce = null;
  const sieges = [];
  let superInfo = null;
  const sideStats = new Map();
  const nextTape = [];

  for (const s of seats) {
    const eliminated = !!w.eliminated?.has(s.side);
    const units = eliminated ? [] : w.unitsOf(s.side);
    const blds = eliminated ? [] : w.buildingsOf(s.side);
    let air = 0, aa = 0, harvesters = 0, combatUnits = 0, oilDerricks = 0;
    for (const u of units) {
      if (u.harvester) { harvesters++; continue; }
      if (u.weapon) combatUnits++;
      if (isAirUnit(u)) air++;
      if (isAntiAirUnit(u)) aa++;
      if ((u.kills || 0) >= 5 && (!topAce || u.kills > topAce.kills)) {
        topAce = u;
      }
    }
    let yard = null;
    for (const b of blds) {
      if (b.type === 'sam') aa++;
      if (b.type === 'derrick') oilDerricks++;
      if (b.type === 'yard') yard = b;
    }
    const superFiredNow = w.stats?.[s.side]?.superFired || 0;
    const prevSuperFired = dir.seenSuperFired.get(s.side) || 0;
    if (superFiredNow > prevSuperFired) {
      dir.seenSuperFired.set(s.side, superFiredNow);
      triggerDirectorHighlight(room, {
        kind: 'super_fired',
        urgency: 5,
        hypeBoost: 45,
        titleZh: `☢ 灭世打击 · ${seatLabel(room, s.side)}发射超级武器！`,
        titleEn: `☢ SUPERWEAPON LAUNCHED · ${seatLabelEn(room, s.side)}!`,
        subtitleZh: '毁灭光柱/核爆降临战场，核心防线面临考验！',
        subtitleEn: 'Cataclysmic superweapon detonation hitting the field!',
        side: s.side,
        stingerKind: 'climax',
        danmakuBank: 'super_fired',
        holdSec: 11,
      });
    }
    const superOwned = !eliminated && !!w.upgrades?.[s.side]?.owned?.has('super');
    const superCdSec = superOwned ? Math.max(0, Math.ceil((w.superCd?.[s.side] || 0) / TICK_RATE)) : null;
    if (superOwned && superCdSec <= 15 && (!superInfo || superCdSec < superInfo.cdSec)) {
      superInfo = { side: s.side, ready: superCdSec <= 0, cdSec: superCdSec };
      targetHype = Math.max(targetHype, superCdSec <= 0 ? 74 : 56);
    }
    const creds = Math.round(w.credits?.[s.side] || 0);
    nextTape.push({
      side: s.side,
      credits: creds,
      combatUnits,
      harvesters,
      kills: w.stats?.[s.side]?.kills || 0,
      oilDerricks,
      eliminated,
    });
    if (!eliminated) {
      sideStats.set(s.side, { seat: s, units, blds, air, aa, harvesters, yard, credits: creds, powerLow: !!w.power?.[s.side]?.low });
    }
  }
  dir.seatTape = nextTape;

  // Base siege detection: hostile combat units inside 14.5 tiles of ConYard (or surviving main building fallback)
  for (const [side, st] of sideStats.entries()) {
    const anchor = st.yard || st.blds[0];
    if (!anchor) continue;
    let attackers = 0, ax = 0, ay = 0, attackerSide = null;
    for (const [otherSide, ost] of sideStats.entries()) {
      if (otherSide === side || !w.hostile(side, otherSide)) continue;
      for (const u of ost.units) {
        if (!u.weapon || u.harvester) continue;
        if (Math.hypot(u.x - anchor.x, u.y - anchor.y) <= 14.5) {
          attackers++;
          ax += u.x;
          ay += u.y;
          attackerSide = otherSide;
        }
      }
    }
    if (attackers >= 3) {
      targetHype = Math.max(targetHype, 84);
      sieges.push({ victimSide: side, attackerSide, attackers, x: ax / attackers, y: ay / attackers });
    }
  }
  const siegeInfo = sieges[0] || null;
  const isBaseRace = sieges.length >= 2;

  // Fire S-tier Ace Spree milestone (5, 9, 14 kills)
  if (topAce) {
    targetHype = Math.max(targetHype, 52);
    const prevTier = dir.seenAceIds.get(topAce.id) || 0;
    const nextTier = topAce.kills >= 14 ? 14 : topAce.kills >= 9 ? 9 : topAce.kills >= 5 ? 5 : 0;
    if (nextTier > prevTier) {
      dir.seenAceIds.set(topAce.id, nextTier);
      const uNameZh = UNITS[topAce.type]?.name || topAce.type;
      const hpPct = Math.round((topAce.hp / Math.max(1, topAce.maxHp)) * 100);
      triggerDirectorHighlight(room, {
        kind: 'ace_spree',
        urgency: nextTier >= 9 ? 5 : 4,
        hypeBoost: nextTier >= 9 ? 34 : 24,
        titleZh: `⭐ 王牌封神 · ${seatLabel(room, topAce.side)}${uNameZh} ${topAce.kills} 杀！`,
        titleEn: `⭐ ACE SPREE · ${seatLabelEn(room, topAce.side)} ${String(topAce.type).toUpperCase()} (${topAce.kills} KILLS)!`,
        subtitleZh: `当前血量 ${hpPct}%，正统治正面战场！`,
        subtitleEn: `Alive at ${hpPct}% HP — dominating the front!`,
        side: topAce.side,
        unitId: topAce.id,
        x: topAce.x,
        y: topAce.y,
        stingerKind: 'ace',
        danmakuBank: 'ace_spree',
      });
    }
  }

  // Fire Base Siege / Simultaneous Base Race S-tier alert
  if (siegeInfo && (tick - dir.lastSiegeAlertTick) >= 24 * TICK_RATE) {
    dir.lastSiegeAlertTick = tick;
    triggerDirectorHighlight(room, {
      kind: isBaseRace ? 'base_race' : 'base_siege',
      urgency: 5,
      hypeBoost: isBaseRace ? 44 : 38,
      titleZh: isBaseRace
        ? '🚨 双线换家 · 双方主力互拆老家！'
        : `🚨 基地告急 · ${seatLabel(room, siegeInfo.attackerSide)}强拆${seatLabel(room, siegeInfo.victimSide)}老家！`,
      titleEn: isBaseRace
        ? '🚨 BASE RACE · BOTH BASES UNDER SIEGE!'
        : `🚨 BASE SIEGE · ${seatLabelEn(room, siegeInfo.attackerSide)} BREACHING MAIN BASE!`,
      subtitleZh: isBaseRace
        ? '分秒必争拆家竞速，谁先推平对方基地谁赢！'
        : `${siegeInfo.attackers} 支敌方主力已压至主基地门前！`,
      subtitleEn: isBaseRace
        ? 'Neck-and-neck base race — every second counts!'
        : `${siegeInfo.attackers} enemy combat units hammering the base!`,
      side: siegeInfo.attackerSide,
      x: siegeInfo.x,
      y: siegeInfo.y,
      stingerKind: 'climax',
      danmakuBank: 'base_siege',
    });
  }

  // Fire Superweapon Ready alert
  if (superInfo?.ready && (tick - dir.lastSuperAlertTick) >= 40 * TICK_RATE) {
    dir.lastSuperAlertTick = tick;
    triggerDirectorHighlight(room, {
      kind: 'super_ready',
      urgency: 5,
      hypeBoost: 32,
      titleZh: `☢ 超级武器就绪 · ${seatLabel(room, superInfo.side)}随时砸盘！`,
      titleEn: `☢ SUPERWEAPON READY · ${seatLabelEn(room, superInfo.side)}!`,
      subtitleZh: '毁灭打击进入倒计时，对手必须立刻分散主力！',
      subtitleEn: 'Cataclysmic strike armed — opponent must scatter!',
      side: superInfo.side,
      stingerKind: 'climax',
      danmakuBank: 'super_ready',
    });
  }

  // Compute coherent background storyline hook over ALL alive hostile seats/teams (works in 1v1, coop_2v2 & ffa_4p!)
  let nextStory = null;
  const aliveList = [...sideStats.values()];
  if (aliveList.length >= 2) {
    // Pairwise check across alive hostile sides (never falsely compares 2v2 teammates or eliminated FFA seats)
    let airShockPair = null;
    for (const a of aliveList) {
      if (a.air < 1) continue;
      for (const b of aliveList) {
        if (a.seat.side === b.seat.side || !w.hostile(a.seat.side, b.seat.side)) continue;
        if (b.aa <= 1) { airShockPair = { attacker: a, victim: b }; break; }
      }
      if (airShockPair) break;
    }
    const broke = aliveList.find(st => st.harvesters === 0) || null;
    const blackout = aliveList.find(st => st.powerLow && st.blds.length >= 3) || null;
    let richest = null;
    for (const st of aliveList) {
      if (st.credits >= 6000 && (!richest || st.credits > richest.credits)) richest = st;
    }

    if (isBaseRace) {
      targetHype = Math.max(targetHype, 88);
      nextStory = {
        arc: 'BASE_RACE',
        titleZh: '🚨 双线换家 · 互拆基地分秒必争',
        titleEn: '🚨 BASE RACE · MUTUAL BASE SIEGE',
        subtitleZh: '双方主力全在对方家里拆建筑，谁先打爆基地谁获胜',
        subtitleEn: 'Both armies demolishing main bases — race to the finish',
      };
    } else if (airShockPair) {
      const { attacker, victim } = airShockPair;
      targetHype = Math.max(targetHype, 46);
      nextStory = {
        arc: 'AIR_SHOCK',
        titleZh: `✈ 制空悬念 · ${seatLabel(room, attacker.seat.side)}已出空军`,
        titleEn: `✈ AIR SHOCK · ${seatLabelEn(room, attacker.seat.side)} TAKES THE SKIES`,
        subtitleZh: `${seatLabel(room, victim.seat.side)}防空薄弱，矿线与前排随时告急`,
        subtitleEn: `${seatLabelEn(room, victim.seat.side)} AA thin — air raid looming`,
      };
      if ((tick - dir.lastAirGapAlertTick) >= 45 * TICK_RATE) {
        dir.lastAirGapAlertTick = tick;
        emitDanmakuBurst(room, 'air_gap', { count: 2, style: 'normal' });
      }
    } else if (superInfo) {
      nextStory = {
        arc: 'SUPER_CLOCK',
        titleZh: `☢ 灭世读秒 · ${seatLabel(room, superInfo.side)}超武剩余 ${superInfo.cdSec}s`,
        titleEn: `☢ DOOMSDAY CLOCK · ${superInfo.cdSec}s LEFT`,
        subtitleZh: '倒计时结束前必须抢先推平，否则正面难挡',
        subtitleEn: 'Break the line before the superweapon fires',
      };
    } else if (topAce) {
      const uNameZh = UNITS[topAce.type]?.name || topAce.type;
      nextStory = {
        arc: 'ACE_CARRY',
        titleZh: `⭐ 焦点王牌 · ${seatLabel(room, topAce.side)}${uNameZh}（${topAce.kills} 杀）`,
        titleEn: `⭐ STAR ACE · ${String(topAce.type).toUpperCase()} (${topAce.kills} KILLS)`,
        subtitleZh: '全图最热单兵正在滚雪球，对手能否强行集火终结？',
        subtitleEn: 'Hottest unit on the map — can they shut it down?',
        x: Math.round(topAce.x),
        y: Math.round(topAce.y),
      };
    } else if (broke) {
      targetHype = Math.max(targetHype, 44);
      nextStory = {
        arc: 'HARVESTER_BLEED',
        titleZh: `⚠ 断粮危机 · ${seatLabel(room, broke.seat.side)}矿车清零`,
        titleEn: `⚠ ECO COLLAPSE · ${seatLabelEn(room, broke.seat.side)} OUT OF MINERS`,
        subtitleZh: '经济命脉已断，只能靠手里最后一波兵拼命',
        subtitleEn: 'Zero harvesters left — all-in survival mode',
      };
    } else if (blackout) {
      targetHype = Math.max(targetHype, 40);
      nextStory = {
        arc: 'POWER_BLACKOUT',
        titleZh: `⚡ 电力危机 · ${seatLabel(room, blackout.seat.side)}防线断电`,
        titleEn: `⚡ POWER BLACKOUT · ${seatLabelEn(room, blackout.seat.side)} LOW POWER`,
        subtitleZh: '高能防御塔停摆且产能降速，对手正迎来强攻窗口！',
        subtitleEn: 'Defenses offline & production slowed — prime attack window!',
      };
    } else if (richest) {
      nextStory = {
        arc: 'MACRO_GAMBIT',
        titleZh: `💰 巨款悬念 · ${seatLabel(room, richest.seat.side)}手握 $${richest.credits}`,
        titleEn: `💰 WAR CHEST · ${seatLabelEn(room, richest.seat.side)} BANKING $${richest.credits}`,
        subtitleZh: '重金蓄力憋大招，还是运营过头要被一波捅穿？',
        subtitleEn: 'Saving for a mega push or greedily over-banking?',
      };
    } else {
      nextStory = {
        arc: 'BRIDGE_WAR',
        titleZh: '🎯 主线博弈 · 争抢中场油井与渡口主动权',
        titleEn: '🎯 KEY STORYLINE · BATTLE FOR OIL & CENTER CONTROL',
        subtitleZh: '双方正在积蓄第一波主力，随时爆发正面大团',
        subtitleEn: 'Both armies massing for the decisive clash',
      };
    }
  }
  dir.storyline = nextStory;

  // Smooth hype decay/rise (rises fast, cools down gracefully for true calm-vs-clash contrast!)
  if (targetHype >= dir.hypeScore) {
    dir.hypeScore = Math.min(100, Math.round(dir.hypeScore + (targetHype - dir.hypeScore) * 0.55));
  } else {
    dir.hypeScore = Math.max(10, Math.round(dir.hypeScore - Math.min(6, (dir.hypeScore - targetHype) * 0.28)));
  }
  dir.peakHypeScore = Math.max(dir.peakHypeScore, dir.hypeScore);
  dir.directorPhase = phaseForHype(dir.hypeScore);
}

export function serializeDirectorState(room) {
  const dir = room?.director;
  if (!dir) return null;
  return {
    hypeScore: dir.hypeScore,
    peakHypeScore: dir.peakHypeScore,
    directorPhase: dir.directorPhase,
    spotlight: dir.spotlight,
    storyline: dir.storyline,
    urgentSeq: dir.urgentSeq,
    lastUrgentEvent: dir.lastUrgentEvent,
    stinger: dir.lastStinger,
    danmaku: dir.danmakuFeed.slice(-14),
    highlightReel: (dir.highlightReel || []).slice(-16),
    seatTape: dir.seatTape || [],
  };
}
