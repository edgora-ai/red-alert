// Arena Room Audience Interactivity, Live Polls, Predictions, Viewer Memory Sync & Overtime Coordinator
// Keeps `scripts/arena-core.mjs` clean while driving deterministic audience events & broadcast showmanship.

import { TICK_RATE, UNITS, WEAPONS } from '../src/config.js';
import { pickPollOptions } from '../src/sim/audienceEvents.js';
import { normalizeViewerId, formatViewerBadge } from '../src/sim/viewerMemory.js';
import { computeLiveWinProb, buildBroadcastShowRecap, pickCommanderTaunt, describeSector } from '../src/sim/broadcastCaster.js';
import { ANCHOR_PERSONAS, sanitizeSpeechText, stripCosyVoiceTags } from './arena-tts.mjs';
import { serializeDirectorState, pushDanmakuBullet, triggerDirectorHighlight, emitDanmakuBurst, formatHighlightChapters } from './arena-director.mjs';
import { createDanmakuAttentionQueue, inspectViewerChat } from './anchor-guardrails.mjs';

const POLL_FIRST_TICK = 65 * TICK_RATE;
const POLL_INTERVAL_TICKS = 90 * TICK_RATE;
const POLL_DURATION_TICKS = 15 * TICK_RATE;
const POLL_MIN_COOLDOWN_TICKS = 20 * TICK_RATE;
const PREDICTION_LOCK_TICK = 3 * 60 * TICK_RATE;
const SUDDEN_DEATH_TICK = 8 * 60 * TICK_RATE;
const MAX_ROOM_VIEWERS = 500;
const LLM_ANCHOR_LEASE_MS = 65000;
const VIEWER_CHEER_CD_MS = 12000;
const VIEWER_CHAT_LOYALTY_CD_MS = 12000;
const VIEWER_DROP_CD_MS = 30000;

export function createRoomAudienceState(room) {
  const fanEnergy = {};
  for (const s of room.seatMeta || []) fanEnergy[s.side] = 0;
  return {
    enabled: room.audienceEnabled !== false,
    suddenDeathEnabled: room.suddenDeathEnabled !== false,
    activeViewers: new Set(),
    welcomedViewers: new Set(),
    predictions: new Map(), // viewerId -> { viewerId, name, side }
    activePoll: null,
    nextPollTick: POLL_FIRST_TICK,
    lastPollClosedTick: -99999,
    pollCount: 0,
    fanEnergy,
    winProb: computeLiveWinProb(room.match.world, room.seatMeta),
    lastWinProbTick: -999,
    lastTauntTick: -999,
    activeTaunt: null, // { id, side, agentName, color, zh, en, expiresAtTick }
    vipToast: null,    // { id, viewerId, name, badgeZh, badgeEn, zh, en, expiresAtTick }
    recentFeed: [],    // last 14 audience entries
    liveViewerChat: [], // last 8 real viewer chat messages for on-air Anchor shoutouts
    anchorFeed: [],    // last 12 spoken anchor commentary entries
    activeAnchorLine: null, // currently airing anchor line on Broadcast Desk
    lastExternalAnchorAt: 0,// wall ms of last external MCP/REST LLM Anchor call (yields built-in Anchor Agent)
    lastLlmAnchorAt: 0,     // wall ms of last LLM or built-in Anchor Agent call (yields legacy auto templates)
    lastAutoAnchorAt: 0,    // wall ms of last built-in legacy auto-voice line
    anchorBusyUntilMs: 0,   // estimated wall ms when queued spoken anchor clips finish airing
    _voiceChain: Promise.resolve(),
    autoSpeakerToggle: 0,
    seenCombatEvents: new WeakSet(),
    viewerCheerAt: new Map(),
    viewerChatLoyaltyAt: new Map(),
    viewerDropAt: new Map(),
    attentionQueue: createDanmakuAttentionQueue(),
    bestMvpRecord: null,    // preserves fallen ace MVP record even if killed in final siege
    settled: false,
    showRecap: null,
    seq: 0,
  };
}

const VALID_SPEAKERS = new Set(['lead', 'cohost', 'blue', 'red']);
const VALID_MOODS = new Set(['calm', 'vip', 'poll', 'roast', 'hype', 'karma', 'epic']);

export function emitAnchorLine(room, payload = {}, { ttsService = null, onAnchorVoice = null, recordThought = null } = {}) {
  const aud = room?.audience;
  const w = room?.match?.world;
  if (!aud || !w) return null;

  const source = payload.source === 'auto'
    ? 'auto'
    : payload.source === 'builtin_anchor'
      ? 'builtin_anchor'
      : 'llm';
  const priority = Math.max(1, Math.min(4, Math.round(Number(payload.priority) || (source === 'auto' ? 2 : 3))));
  const nowMs = Date.now();

  if (source === 'auto') {
    // Yield completely whenever an external LLM Casting Desk OR built-in Anchor Agent is live on air!
    if ((nowMs - (aud.lastLlmAnchorAt || 0)) < LLM_ANCHOR_LEASE_MS) return null;
    if (priority < 4 && nowMs < (aud.anchorBusyUntilMs || 0) - 400) return null;
    const minGap = priority >= 3 ? 4200 : 7200;
    if ((nowMs - (aud.lastAutoAnchorAt || 0)) < minGap) return null;
    aud.lastAutoAnchorAt = nowMs;
  } else if (source === 'builtin_anchor') {
    // Built-in Anchor Agent yields immediately to any external LLM Casting Desk!
    if ((nowMs - (aud.lastExternalAnchorAt || 0)) < LLM_ANCHOR_LEASE_MS) return null;
    aud.lastLlmAnchorAt = nowMs;
  } else {
    aud.lastExternalAnchorAt = nowMs;
    aud.lastLlmAnchorAt = nowMs;
  }

  // Support BOTH atomic 2-beat ping-pong banter (`lines: [...]`) AND streamed paired beats sharing `payload.exchangeId`!
  const rawBeats = Array.isArray(payload.lines) && payload.lines.length
    ? payload.lines.slice(0, 2)
    : [payload];
  const isExchange = rawBeats.length > 1;
  const exchangeId = payload.exchangeId
    ? String(payload.exchangeId).slice(0, 48)
    : (isExchange ? `ex-${room.id}-${aud.seq + 1}` : null);
  const baseOrderIndex = Number.isInteger(payload.orderIndex) ? payload.orderIndex : 0;
  const maxChars = isExchange ? 36 : 46;

  const fx = Number.isFinite(Number(payload.focus?.x ?? payload.x)) ? Math.round(Number(payload.focus?.x ?? payload.x) * 10) / 10 : undefined;
  const fy = Number.isFinite(Number(payload.focus?.y ?? payload.y)) ? Math.round(Number(payload.focus?.y ?? payload.y) * 10) / 10 : undefined;

  const entries = [];
  for (let i = 0; i < rawBeats.length; i++) {
    const beat = rawBeats[i] || {};
    let speaker = String(beat.speaker || (i === 0 ? payload.speaker : '') || '').trim().toLowerCase();
    if (!VALID_SPEAKERS.has(speaker)) {
      speaker = i === 0 ? 'lead' : 'cohost';
    }
    const persona = ANCHOR_PERSONAS[speaker] || ANCHOR_PERSONAS.lead;
    const mood = VALID_MOODS.has(String(beat.mood || payload.mood || '').toLowerCase())
      ? String(beat.mood || payload.mood).toLowerCase()
      : (priority >= 3 ? 'hype' : 'calm');

    const rawZh = String(beat.textZh || beat.zh || beat.text || '').replace(/[\r\n]+/g, ' ').trim();
    const rawEn = String(beat.textEn || beat.en || (!rawZh ? beat.text || '' : '')).replace(/[\r\n]+/g, ' ').trim();
    const speechZh = sanitizeSpeechText(rawZh, maxChars, { preserveCosyTags: true });
    const speechEn = sanitizeSpeechText(rawEn, 96, { preserveCosyTags: true });
    const textZh = stripCosyVoiceTags(speechZh);
    const textEn = stripCosyVoiceTags(speechEn);
    if (!textZh && !textEn) continue;
    const instruct = beat.instruct || payload.instruct || null;

    const estSpeakSec = Math.max(2.1, Math.min(6.0, ((textZh || textEn).length * 0.17) + 0.7));
    const holdSec = Math.max(4.8, estSpeakSec + 2.4);

    const entry = {
      id: `anc-${room.id}-${++aud.seq}`,
      seq: aud.seq,
      tick: w.tickCount,
      timeSec: Math.round((w.tickCount / TICK_RATE) * 10) / 10,
      speaker: persona.id,
      personaZh: persona.nameZh,
      personaEn: persona.nameEn,
      roleZh: persona.roleZh,
      roleEn: persona.roleEn,
      accent: persona.accent,
      icon: persona.icon,
      mood,
      tagZh: String(beat.tagZh || payload.tagZh || (isExchange ? '🎙 双人接梗' : source === 'llm' ? '🎙 AI主播实况' : '🎙 现场解说')).trim().slice(0, 20),
      tagEn: String(beat.tagEn || payload.tagEn || (isExchange ? '🎙 DUO BANTER' : source === 'llm' ? '🎙 LIVE ANCHOR' : '🎙 LIVE CAST')).trim().slice(0, 24),
      textZh: textZh || textEn,
      textEn: textEn || textZh,
      _speechZh: speechZh || speechEn,
      _speechEn: speechEn || speechZh,
      _instruct: instruct,
      priority,
      slowMo: i === 0 && !!payload.slowMo,
      source,
      exchangeId,
      orderIndex: baseOrderIndex + i,
      estSpeakSec,
      ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
      clipId: null,
      clipUrl: null,
      clipReady: false,
      engine: null,
      createdAt: nowMs,
      expiresAtTick: w.tickCount + Math.round((holdSec + i * 3.5) * TICK_RATE),
    };
    entries.push(entry);
    aud.anchorFeed.push(entry);
    if (aud.anchorFeed.length > 14) aud.anchorFeed.splice(0, aud.anchorFeed.length - 14);
  }

  if (!entries.length) return null;

  // Capture prior playback tail BEFORE making our own synchronous reservation (prevents +4.7s double-counting!)
  const prevTailMs = priority >= 4 ? nowMs : Math.max(nowMs, aud.anchorBusyUntilMs || 0);
  const totalSpeakSec = entries.reduce((sum, e) => sum + (e.estSpeakSec || 2.5), 0) + (entries.length > 1 ? 0.25 : 0);
  const synthLeadSec = (ttsService && payload.tts !== false) ? 2.4 : 0;
  aud.anchorBusyUntilMs = prevTailMs + Math.round((totalSpeakSec + synthLeadSec + 0.5) * 1000);

  // Crowd reacts with playful danmaku when 老孙/阿岚 drop a jinx/roast or laugh!
  if ((source === 'llm' || source === 'builtin_anchor') && room.director) {
    const joinedSpeech = entries.map(e => e._speechZh || e.textZh || '').join(' ');
    if (entries.some(e => e.mood === 'karma' || e.mood === 'roast') && (/毒奶|立旗|立flag|\[laughter\]/i.test(joinedSpeech))) {
      emitDanmakuBurst(room, 'jinx', { count: 2, style: 'jinx' });
    }
  }

  const emitThoughtIfLlm = () => {
    if ((source !== 'llm' && source !== 'builtin_anchor') || !recordThought) return;
    const first = entries[0];
    recordThought(room, first.speaker === 'red' ? 'enemy' : 'player', entries.map(e => e.textEn).join(' / '), {
      kind: 'event',
      caster: true,
      anchor: true,
      tag: first.tagEn,
      tagZh: first.tagZh,
      thoughtZh: entries.map(e => `${e.personaZh}：${e.textZh}`).join(' → '),
      priority,
      holdSec: Math.max(5.0, totalSpeakSec + 1.2),
      slowMo: first.slowMo,
      ...(fx !== undefined && fy !== undefined ? { x: fx, y: fy } : {}),
    });
  };

  // Start synthesizing ALL beats in parallel, serialize release per room via `_voiceChain` so Beat 0/1 never interleave across exchanges!
  if (ttsService && payload.tts !== false) {
    const tasks = entries.map(entry => {
      const speechText = payload.lang === 'en' ? (entry._speechEn || entry.textEn || entry.textZh) : (entry._speechZh || entry.textZh || entry.textEn);
      const speechLang = payload.lang === 'en' || (!/[\u4e00-\u9fff]/.test(speechText)) ? 'en' : 'zh';
      return ttsService.synthesize({ text: speechText, speaker: entry.speaker, mood: entry.mood, lang: speechLang, instruct: entry._instruct || null })
        .then(res => {
          if (res?.dropped) return { ...entry, _dropped: true };
          if (res?.clipId) {
            entry.clipId = res.clipId;
            entry.clipUrl = `/api/arena/tts/${res.clipId}`;
            entry.engine = res.engine || 'tts';
            if (Number.isFinite(res.durationSec)) entry.estSpeakSec = res.durationSec;
          } else {
            entry.engine = 'browser';
          }
          entry.clipReady = true;
          return entry;
        })
        .catch(() => {
          entry.clipReady = true;
          entry.engine = 'browser';
          return entry;
        });
    });

    aud._voiceChain = (aud._voiceChain || Promise.resolve()).then(async () => {
      let playbackTailMs = priority >= 4 ? Date.now() : prevTailMs;
      for (let i = 0; i < tasks.length; i++) {
        const ready = await tasks[i];
        if (!ready || ready._dropped || room.status === 'deleted') continue;
        const tReady = Date.now();
        if (priority < 4 && (tReady - ready.createdAt) > 9500) continue;
        const durSec = Math.max(1.2, ready.estSpeakSec || 2.6);
        const clipMs = Math.round((durSec + (i === 0 && tasks.length > 1 ? 0.14 : 0.7)) * 1000);
        playbackTailMs = Math.max(tReady, playbackTailMs) + clipMs;
        aud.anchorBusyUntilMs = playbackTailMs;
        ready.expiresAtTick = w.tickCount + Math.round((durSec + 3.2) * TICK_RATE);
        aud.activeAnchorLine = ready;
        if (i === 0) emitThoughtIfLlm();
        onAnchorVoice?.(room, ready);
      }
    }).catch(() => { /* never crash server on async voice error */ });
  } else {
    emitThoughtIfLlm();
    for (const e of entries) {
      e.clipReady = true;
      aud.activeAnchorLine = e;
      onAnchorVoice?.(room, e);
    }
  }

  return isExchange ? { primary: entries[0], entries, exchangeId } : entries[0];
}

export function buildBroadcastBrief(room, viewerStore, leaderboardStore = null) {
  const aud = room?.audience;
  const w = room?.match?.world;
  if (!aud || !w) return null;

  const FLAGSHIPS = new Set(['titan', 'apoc', 'kirov', 'carrier', 'gunship', 'vanguard', 'volkov', 'prism']);
  const seats = (room.seatMeta || []).map(s => {
    const units = w.unitsOf(s.side);
    const blds = w.buildingsOf(s.side);
    const combat = units.filter(u => u.weapon && !u.harvester);
    const unitMix = {};
    let harvesters = 0, aaCount = 0, airCount = 0;
    for (const u of units) {
      if (u.harvester) { harvesters++; continue; }
      unitMix[u.type] = (unitMix[u.type] || 0) + 1;
      const uDef = UNITS[u.type];
      if (uDef?.fly) airCount++;
      if (uDef?.weapon && WEAPONS[uDef.weapon]?.canAir) aaCount++;
    }
    const bldCounts = {};
    let oilDerricks = 0, samTowers = 0;
    for (const b of blds) {
      bldCounts[b.type] = (bldCounts[b.type] || 0) + 1;
      if (b.type === 'derrick') oilDerricks++;
      if (b.type === 'sam') samTowers++;
    }
    const keyUnits = combat
      .filter(u => FLAGSHIPS.has(u.type) || (u.level || 0) >= 2 || !!u.viewerOwner)
      .slice(0, 6)
      .map(u => ({
        id: u.id,
        type: u.type,
        nameZh: UNITS[u.type]?.name || u.type,
        hpPct: Math.round((u.hp / Math.max(1, u.maxHp)) * 100),
        level: u.level || 0,
        kills: u.kills || 0,
        x: Math.round(u.x),
        y: Math.round(u.y),
        ...(u.viewerOwner ? { viewerOwner: u.viewerOwner.name } : {}),
      }));
    const pwr = w.power?.[s.side] || { supply: 0, demand: 0, low: false };
    const superOwned = !!w.upgrades?.[s.side]?.owned?.has('super');
    const creds = Math.round(w.credits?.[s.side] || 0);
    return {
      side: s.side,
      agentName: s.agentName,
      faction: s.faction,
      team: s.team,
      doctrine: s.doctrine || null,
      credits: creds,
      floatingCash: creds >= 5500,
      harvesters,
      units: units.length,
      combatUnits: combat.length,
      aaCount: aaCount + samTowers,
      airCount,
      unitMix,
      buildings: blds.length,
      tech: {
        factory: bldCounts.factory || 0,
        radar: bldCounts.radar || 0,
        npower: bldCounts.npower || 0,
        super: superOwned ? 1 : 0,
        oilDerricks,
      },
      power: { supply: pwr.supply || 0, demand: pwr.demand || 0, low: !!pwr.low },
      kills: w.stats?.[s.side]?.kills || 0,
      lost: w.stats?.[s.side]?.lost || 0,
      killsValue: Math.round(w.stats?.[s.side]?.killsValue || 0),
      superReady: superOwned && (w.superCd?.[s.side] || 0) <= 0,
      superCdSec: superOwned ? Math.max(0, Math.ceil((w.superCd?.[s.side] || 0) / TICK_RATE)) : null,
      keyUnits,
    };
  });

  // Real RTS tactical insights over alive hostile seats/teams (accurate for 1v1, 2v2 & 4P FFA!)
  const tacticalInsights = [];
  const aliveSeats = seats.filter(s => !w.eliminated?.has(s.side));
  if (aliveSeats.length >= 2) {
    let airInsightAdded = false;
    for (let i = 0; i < aliveSeats.length && !airInsightAdded; i++) {
      for (let j = 0; j < aliveSeats.length && !airInsightAdded; j++) {
        if (i === j || !w.hostile(aliveSeats[i].side, aliveSeats[j].side)) continue;
        if (aliveSeats[i].airCount >= 1 && aliveSeats[j].aaCount <= 1) {
          tacticalInsights.push(`${aliveSeats[i].agentName}已出空军(${aliveSeats[i].airCount})，但${aliveSeats[j].agentName}几乎零防空(${aliveSeats[j].aaCount})`);
          airInsightAdded = true;
        }
      }
    }
    for (const s of aliveSeats) {
      if (s.power.low) tacticalInsights.push(`${s.agentName}断电(${s.power.supply}/${s.power.demand})，防空与产能降速`);
      if (s.credits >= 6000 && s.combatUnits < 14) tacticalInsights.push(`${s.agentName}手里压了$${s.credits}巨款还没花成兵力`);
      if (s.harvesters === 0 && !w.winner) tacticalInsights.push(`${s.agentName}矿车全灭，经济命脉断了`);
      if (s.tech.oilDerricks >= 2) tacticalInsights.push(`${s.agentName}控下${s.tech.oilDerricks}座中立油井吃被动收入`);
      if (s.superReady) tacticalInsights.push(`${s.agentName}超级武器已经充能就绪，随时砸盘`);
      else if (s.superCdSec != null && s.superCdSec <= 25) tacticalInsights.push(`${s.agentName}超武还剩${s.superCdSec}秒就绪`);
    }
  }

  // Compute live combat hotspots so the LLM Anchor can literally direct the 3D camera with `focus: { x, y }`!
  const hotspots = [];
  for (const ev of (w.combatLog || []).slice(-10).reverse()) {
    if (!Number.isFinite(ev?.x) || !Number.isFinite(ev?.y)) continue;
    if (hotspots.some(h => Math.hypot(h.x - ev.x, h.y - ev.y) < 10)) continue;
    const sec = describeSector(w, ev.x, ev.y);
    hotspots.push({
      x: Math.round(ev.x),
      y: Math.round(ev.y),
      sectorZh: sec.zh,
      sectorEn: sec.en,
      kind: ev.kind,
      detail: `${ev.killerSide || ''} ${ev.victimType || ''} ${ev.killerViewerId ? '(fan drop)' : ''}`.trim(),
    });
    if (hotspots.length >= 3) break;
  }

  const activeFans = [...aud.activeViewers]
    .map(id => viewerStore.get(id))
    .filter(Boolean)
    .sort((a, b) => (b.loyaltyPoints || 0) - (a.loyaltyPoints || 0))
    .slice(0, 6)
    .map(p => ({
      name: p.name,
      followed: !!p.followed,
      loyaltyLevel: p.loyaltyLevel,
      badgeZh: formatViewerBadge(p, false),
      favoriteFaction: p.favoriteFaction,
      favoriteUnit: p.favoriteUnit ? (UNITS[p.favoriteUnit]?.name || p.favoriteUnit) : null,
      chaosStyle: p.chaosStyle,
      prediction: aud.predictions.get(p.viewerId)?.side || null,
      predictionStreak: p.predictionStreak || 0,
      drops: p.totalUnitsSpawned || 0,
      killsByMyUnits: p.totalKillsByMyUnits || 0,
      topRival: (() => {
        const entries = Object.values(p.rivals || {});
        if (!entries.length) return null;
        entries.sort((x, y) => ((y.kills || 0) + (y.deaths || 0)) - ((x.kills || 0) + (x.deaths || 0)));
        const r = entries[0];
        return r ? { name: r.name, kills: r.kills || 0, deaths: r.deaths || 0 } : null;
      })(),
    }));

  const recentAnchorLines = aud.anchorFeed.slice(-6).map(a => ({
    speaker: a.speaker,
    personaZh: a.personaZh,
    timeSec: a.timeSec,
    textZh: a.textZh,
    source: a.source,
  }));
  const lastSpeaker = recentAnchorLines[recentAnchorLines.length - 1]?.speaker;
  const suggestedNextSpeaker = lastSpeaker === 'lead' ? 'cohost' : 'lead';

  const director = serializeDirectorState(room);
  const phase = director?.directorPhase || 'CALM';
  const directorGuidance = phase === 'CLIMAX'
    ? 'CLIMAX_ALL_OUT: Use mood="hype" or "epic", ultra-punchy 10-16 Chinese chars per beat, set focus:{x,y} to spotlight, react LIVE to the clash/siege!'
    : phase === 'CLASH'
      ? 'CLASH_RAPID_FIRE: Use mood="hype", fast 12-18 chars play-by-play focused on ONE star unit or clash, set focus:{x,y} to spotlight!'
      : phase === 'TENSION'
        ? 'TENSION_FORESHADOW: Build suspense BEFORE the clash hits — highlight the single storyline risk (air gap / superweapon / raid), avoid listing stats!'
        : 'CALM_STORYLINE: Relaxed conversational banter (mood="calm" or "roast"), pick ONE storyline or bold prediction ("毒奶"), never read a building checklist!';

  return {
    match: {
      id: room.id,
      title: room.title,
      map: w.mapType,
      mode: room.config?.modeKey || 'classic',
      status: room.status,
      timeSec: Math.round((w.tickCount / TICK_RATE) * 10) / 10,
      winner: w.winner || null,
      winReason: w.winReason || null,
      suddenDeath: !!w.suddenDeath,
      weather: w.weather || 'clear',
      series: room.series || { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } },
    },
    director,
    directorGuidance,
    season: leaderboardStore?.buildMatchPreview?.(room.seatMeta) || null,
    winProb: aud.winProb,
    tacticalInsights,
    seats,
    hotspots,
    recentThoughts: (room.thoughts || []).slice(-6).map(t => ({
      timeSec: t.timeSec,
      side: t.side,
      agentName: t.agentName,
      tagZh: t.tagZh || null,
      text: t.thoughtZh || t.thought || '',
      x: t.x,
      y: t.y,
    })),
    audience: {
      predictions: computePredictionTally(aud, room),
      fanEnergy: { ...aud.fanEnergy },
      activePoll: serializePoll(aud.activePoll, w.tickCount),
      activeTaunt: aud.activeTaunt ? { side: aud.activeTaunt.side, agentName: aud.activeTaunt.agentName, zh: aud.activeTaunt.zh } : null,
      roomPulse: viewerStore.getRoomTastePulse([...aud.activeViewers]),
      activeFans,
      liveViewerChat: (aud.liveViewerChat || []).slice(-6),
      recentAudienceEvents: aud.recentFeed.slice(-6).map(f => f.zh),
      showRecap: aud.showRecap || null,
    },
    recentAnchorLines,
    suggestedNextSpeaker,
    readyForNextInSec: Math.max(0, Math.round(((aud.anchorBusyUntilMs || 0) - Date.now()) / 100) / 10),
    personas: {
      lead: `${ANCHOR_PERSONAS.lead.nameZh}（${ANCHOR_PERSONAS.lead.roleZh}）`,
      cohost: `${ANCHOR_PERSONAS.cohost.nameZh}（${ANCHOR_PERSONAS.cohost.roleZh}）`,
    },
  };
}

function trackActiveViewer(aud, viewerId) {
  if (!aud.activeViewers.has(viewerId) && aud.activeViewers.size < MAX_ROOM_VIEWERS) {
    aud.activeViewers.add(viewerId);
  }
}

function pushAudienceFeed(aud, entry) {
  aud.recentFeed.push({ seq: ++aud.seq, ...entry });
  if (aud.recentFeed.length > 14) aud.recentFeed.splice(0, aud.recentFeed.length - 14);
}

function factionBySideMap(room) {
  const out = {};
  for (const s of room.seatMeta || []) out[s.side] = s.faction;
  return out;
}

function validSide(room, rawSide) {
  if (!rawSide || typeof rawSide !== 'string') return null;
  const clean = rawSide.trim();
  return room.seatBySide.has(clean) ? clean : null;
}

function maybeWelcomeReturningVip(room, profile, nowTick) {
  const aud = room.audience;
  if (!aud || !profile) return null;
  trackActiveViewer(aud, profile.viewerId);
  if (aud.welcomedViewers.has(profile.viewerId)) return null;
  if (aud.welcomedViewers.size < MAX_ROOM_VIEWERS) aud.welcomedViewers.add(profile.viewerId);
  if (!profile.followed || (profile.matchesWatched || 0) < 1) return null;

  const badgeZh = formatViewerBadge(profile, false);
  const badgeEn = formatViewerBadge(profile, true);
  const zh = `欢迎老粉「@${profile.name}」（${badgeZh}）回到直播间！`;
  const en = `Welcome back VIP @${profile.name} (${badgeEn})!`;
  aud.vipToast = {
    id: ++aud.seq,
    viewerId: profile.viewerId,
    name: profile.name,
    loyaltyLevel: profile.loyaltyLevel || 1,
    badgeZh,
    badgeEn,
    zh,
    en,
    expiresAtTick: nowTick + 7 * TICK_RATE,
  };
  pushAudienceFeed(aud, { kind: 'vip', viewerId: profile.viewerId, name: profile.name, zh, en, tick: nowTick });
  return aud.vipToast;
}

export function openAudiencePoll(room, viewerStore, { durationSec = 15, bypassCooldown = false } = {}) {
  const aud = room.audience;
  const w = room.match.world;
  if (!aud || w.winner || aud.activePoll) return aud?.activePoll || null;
  if (!bypassCooldown && (w.tickCount - aud.lastPollClosedTick) < POLL_MIN_COOLDOWN_TICKS) return null;
  const pulse = viewerStore.getRoomTastePulse([...aud.activeViewers]);
  const options = pickPollOptions(w, pulse, aud.pollCount);
  aud.pollCount += 1;
  const durTicks = Math.max(5, Math.min(30, Number(durationSec) || 15)) * TICK_RATE;
  aud.activePoll = {
    id: `poll-${room.id}-${aud.pollCount}`,
    index: aud.pollCount,
    startedTick: w.tickCount,
    endsTick: w.tickCount + durTicks,
    options: options.map(o => ({ ...o, votes: 0 })),
    voters: new Map(),
    rewardedVoters: new Set(),
  };
  aud.nextPollTick = w.tickCount + POLL_INTERVAL_TICKS;
  pushAudienceFeed(aud, {
    kind: 'poll_open',
    zh: `🗳 弹幕投票开启！扣 1/2/3 决定战区突变（${Math.round(durTicks / TICK_RATE)}s）`,
    en: `🗳 Audience Poll LIVE! Type 1/2/3 to trigger a theater twist (${Math.round(durTicks / TICK_RATE)}s)`,
    tick: w.tickCount,
  });
  return aud.activePoll;
}

export function resolveAudiencePoll(room, { submitRawCommand, recordThought }, { forceIfEmpty = false } = {}) {
  const aud = room.audience;
  const poll = aud?.activePoll;
  const w = room.match.world;
  if (!poll || w.winner) return null;

  const totalVotes = poll.options.reduce((s, o) => s + (o.votes || 0), 0);
  aud.activePoll = null;
  aud.lastPollClosedTick = w.tickCount;
  if (totalVotes === 0 && !forceIfEmpty) {
    return { resolved: false, reason: 'no_votes' };
  }
  const ranked = [...poll.options].sort((a, b) => (b.votes || 0) - (a.votes || 0));
  const winner = ranked[0];
  const primarySide = room.seatMeta[0]?.side || 'player';
  const ok = submitRawCommand(room.id, primarySide, { type: 'audienceMutator', mutatorId: winner.id });
  const zh = `🗳 弹幕投票结果：${winner.icon} ${winner.zh}（${winner.votes} 票）已空降战场！`;
  const en = `🗳 Poll Winner: ${winner.icon} ${winner.en} (${winner.votes} votes) deployed!`;
  pushAudienceFeed(aud, { kind: 'poll_win', mutatorId: winner.id, votes: winner.votes, zh, en, tick: w.tickCount });
  triggerDirectorHighlight(room, {
    kind: 'poll_win',
    urgency: 4,
    hypeBoost: 24,
    titleZh: `🗳 弹幕天灾 · ${winner.icon} ${winner.zh} 空降！`,
    titleEn: `🗳 POLL TWIST · ${winner.icon} ${winner.en}!`,
    subtitleZh: `观众投票（${winner.votes} 票）直接改写战场规则！`,
    subtitleEn: `Crowd vote (${winner.votes} votes) reshapes the battlefield!`,
    x: w.w * 0.5,
    y: w.h * 0.5,
    stingerKind: 'ace',
  });
  recordThought?.(room, primarySide, en, {
    kind: 'event',
    tag: 'AUDIENCE VOTE',
    tagZh: '弹幕天灾',
    thoughtZh: zh,
    priority: 3,
    holdSec: 5.0,
    x: w.w * 0.5,
    y: w.h * 0.5,
  });
  return { resolved: !!ok, winner, totalVotes };
}

export function tickRoomAudience(room, ctx) {
  const { viewerStore, persistSchedule, submitRawCommand, recordThought } = ctx;
  const aud = room.audience;
  const w = room.match.world;
  if (!aud || !w) return;

  // 1) Expire temporary UI toasts/taunts/anchor lines
  if (aud.vipToast && w.tickCount >= aud.vipToast.expiresAtTick) aud.vipToast = null;
  if (aud.activeTaunt && w.tickCount >= aud.activeTaunt.expiresAtTick) aud.activeTaunt = null;
  if (aud.activeAnchorLine && w.tickCount >= aud.activeAnchorLine.expiresAtTick) aud.activeAnchorLine = null;

  // 2) Update live Win Probability every 30 ticks (1 Hz)
  if (w.tickCount - aud.lastWinProbTick >= 30 || w.winner) {
    aud.lastWinProbTick = w.tickCount;
    aud.winProb = computeLiveWinProb(w, room.seatMeta);
  }

  // 3) Process new combatLog kills using WeakSet (never freezes after 48-entry ring buffer cap!)
  for (const ev of w.combatLog || []) {
    if (!ev || aud.seenCombatEvents.has(ev)) continue;
    aud.seenCombatEvents.add(ev);
    if (ev.kind !== 'kill') continue;

    // Track highest-kill unit (including fallen aces so dead fan MVPs still win Match MVP!)
    if ((ev.killerKills || 0) > (aud.bestMvpRecord?.kills || 0) && ev.killerType) {
      aud.bestMvpRecord = {
        type: ev.killerType,
        side: ev.killerSide,
        kills: ev.killerKills,
        viewerOwner: ev.killerViewerId ? { viewerId: ev.killerViewerId, name: viewerStore.get(ev.killerViewerId)?.name || 'VIP' } : null,
      };
    }

    const isHostileKill = !!(ev.killerSide && ev.victimSide && w.hostile(ev.killerSide, ev.victimSide));
    if (isHostileKill && (ev.killerViewerId || ev.victimViewerId)) {
      const grudge = viewerStore.recordUnitKill({
        killerViewerId: ev.killerViewerId,
        victimViewerId: ev.victimViewerId,
        killerUnitKills: ev.killerKills || 1,
      });
      persistSchedule?.();
      if (grudge) {
        const kUnit = UNITS[ev.killerType]?.name || '冠名部队';
        const vUnit = UNITS[ev.victimType]?.name || '冠名部队';
        const zh = `🔥 粉丝恩怨！@${grudge.killerName} 的${kUnit}击毁了 @${grudge.victimName} 的${vUnit}（交手 ${grudge.headToHead}）！`;
        const en = `🔥 FAN RIVALRY! @${grudge.killerName}'s unit destroyed @${grudge.victimName}'s unit (H2H ${grudge.headToHead})!`;
        pushAudienceFeed(aud, { kind: 'grudge', zh, en, tick: w.tickCount });
        triggerDirectorHighlight(room, {
          kind: 'fan_grudge',
          urgency: 4,
          hypeBoost: 24,
          titleZh: `🔥 粉丝恩怨 · @${grudge.killerName} 击毁 @${grudge.victimName}！`,
          titleEn: `🔥 FAN RIVALRY · @${grudge.killerName} VS @${grudge.victimName}!`,
          subtitleZh: `${kUnit}击毁${vUnit}（历史交手 ${grudge.headToHead}）`,
          subtitleEn: `Head-to-head rivalry (${grudge.headToHead})`,
          side: ev.killerSide,
          x: ev.x,
          y: ev.y,
          stingerKind: 'ace',
        });
        recordThought?.(room, ev.killerSide || 'player', en, {
          kind: 'event',
          tag: 'FAN RIVALRY',
          tagZh: '粉丝恩怨',
          thoughtZh: zh,
          priority: 2,
          holdSec: 4.5,
          x: ev.x,
          y: ev.y,
        });
      }
    }
    // Emit juicy Commander Trash-Talk on flagship/hero kill or high-value structure destruction
    if (!w.winner && isHostileKill && (w.tickCount - aud.lastTauntTick) >= 26 * TICK_RATE && (ev.cost >= 1600 || ev.victimType === 'yard')) {
      const speakerSide = ev.killerSide || ev.victimSide;
      const seat = room.seatBySide.get(speakerSide);
      if (seat) {
        const taunt = pickCommanderTaunt(w, speakerSide, seat, ev.killerSide === speakerSide ? 'dominate' : 'defiant');
        if (taunt) {
          aud.lastTauntTick = w.tickCount;
          aud.activeTaunt = {
            id: ++aud.seq,
            side: speakerSide,
            agentName: seat.agentName || speakerSide,
            color: seat.color,
            zh: taunt.zh,
            en: taunt.en,
            expiresAtTick: w.tickCount + 6.5 * TICK_RATE,
          };
          if (room._casterState?.plantedFlags) {
            room._casterState.plantedFlags.set(speakerSide, {
              tick: w.tickCount,
              agentName: seat.agentName || speakerSide,
              lineZh: taunt.zh,
              lineEn: taunt.en,
            });
          }
        }
      }
    }
  }

  if (w.winner) return;

  // 4) Auto-schedule 15s Danmaku Polls every 90s
  if (aud.enabled) {
    if (aud.activePoll && w.tickCount >= aud.activePoll.endsTick) {
      resolveAudiencePoll(room, { submitRawCommand, recordThought }, { forceIfEmpty: false });
    } else if (!aud.activePoll && w.tickCount >= aud.nextPollTick) {
      openAudiencePoll(room, viewerStore, { bypassCooldown: true });
    }
  }

  // 5) 8:00 Sudden Death Overtime (prevents broadcast stalemates)
  if (aud.suddenDeathEnabled && !w.suddenDeath && w.tickCount >= SUDDEN_DEATH_TICK) {
    submitRawCommand(room.id, room.seatMeta[0]?.side || 'player', { type: 'suddenDeath' });
  }
}

export function handleAudienceEvent(room, payload = {}, ctx) {
  const { viewerStore, persistSchedule, submitRawCommand, recordThought } = ctx;
  const aud = room.audience;
  const w = room.match.world;
  if (!aud || !w) throw new Error('Audience subsystem unavailable');

  const type = String(payload.type || 'chat').trim();
  const platform = String(payload.platform || 'local').trim().replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'local';
  const name = String(payload.user || payload.name || 'Viewer').replace(/[\u0000-\u001f\u007f<>"'&]/g, '').trim().slice(0, 24) || 'Viewer';
  const viewerId = normalizeViewerId(payload.viewerId, name, platform);
  const now = Date.now();

  if (type === 'enter') {
    const existingEnter = viewerStore.get(viewerId);
    if (existingEnter) maybeWelcomeReturningVip(room, existingEnter, w.tickCount);
    return { ok: true, type, returningVip: !!(existingEnter?.followed) };
  }

  if (type === 'openPoll') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    const poll = openAudiencePoll(room, viewerStore, { durationSec: payload.durationSec || 15 });
    if (!poll) return { ok: false, type, error: 'Audience poll is on cooldown' };
    return { ok: true, type, poll: serializePoll(poll, w.tickCount) };
  }
  if (type === 'closePoll') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    const res = resolveAudiencePoll(room, { submitRawCommand, recordThought }, { forceIfEmpty: false });
    if (!res) return { ok: false, type, error: 'No active audience poll' };
    return { ok: true, type, result: res };
  }

  const existing = viewerStore.get(viewerId);
  if (existing) maybeWelcomeReturningVip(room, existing, w.tickCount);

  if (type === 'follow') {
    const res = viewerStore.recordFollow({ viewerId, name, platform, now });
    trackActiveViewer(aud, viewerId);
    if (aud.welcomedViewers.size < MAX_ROOM_VIEWERS) aud.welcomedViewers.add(viewerId);
    aud.vipToast = {
      id: ++aud.seq,
      viewerId,
      name: res.profile.name,
      loyaltyLevel: res.profile.loyaltyLevel,
      badgeZh: formatViewerBadge(res.profile, false),
      badgeEn: formatViewerBadge(res.profile, true),
      zh: res.greetingZh,
      en: res.greetingEn,
      expiresAtTick: w.tickCount + 7 * TICK_RATE,
    };
    pushAudienceFeed(aud, { kind: 'follow', viewerId, name: res.profile.name, zh: res.greetingZh, en: res.greetingEn, tick: w.tickCount });
    if (res.isReturningFollower) {
      emitAnchorLine(room, {
        speaker: 'cohost',
        mood: 'vip',
        tagZh: '💖 老粉回房',
        tagEn: '💖 VIP RETURN',
        textZh: res.greetingZh,
        textEn: res.greetingEn,
        priority: 2,
        source: 'auto',
      }, ctx);
    }
    persistSchedule?.();
    return { ok: true, type, profile: res.profile, greetingZh: res.greetingZh, greetingEn: res.greetingEn };
  }

  if (type === 'pref' || type === 'chat') {
    const safeText = String(payload.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240);
    const reqSide = payload.side === 'neutral' ? 'neutral' : validSide(room, payload.side);
    const lastChatLoy = aud.viewerChatLoyaltyAt?.get(viewerId) || 0;
    const allowLoyalty = (now - lastChatLoy) >= VIEWER_CHAT_LOYALTY_CD_MS;
    if (allowLoyalty) aud.viewerChatLoyaltyAt?.set(viewerId, now);
    const res = viewerStore.recordPreference({
      viewerId, name, platform,
      text: safeText,
      side: reqSide ? (reqSide === 'neutral' ? 'neutral' : (room.seatBySide.get(reqSide)?.faction || reqSide)) : null,
      unit: payload.unit || null,
      style: payload.style || null,
      customTag: payload.customTag ?? null,
      followed: !!payload.followed,
      awardPoints: allowLoyalty,
      now,
    });
    trackActiveViewer(aud, viewerId);
    if (res.changed.length) {
      const badgeZh = formatViewerBadge(res.profile, false);
      const zh = `💖 已记住 @${res.profile.name} 的喜好：${badgeZh}`;
      const en = `💖 Saved @${res.profile.name}'s taste: ${formatViewerBadge(res.profile, true)}`;
      pushAudienceFeed(aud, { kind: 'pref', viewerId, name: res.profile.name, zh, en, tick: w.tickCount });
    }
    if (safeText) {
      const guard = inspectViewerChat(safeText);
      aud.attentionQueue?.push?.({
        user: res.profile.name,
        text: safeText,
        platform,
        giftValue: Number(payload.giftValue) || 0,
        loyaltyLevel: res.profile.loyaltyLevel || 1,
        predictionStreak: res.profile.predictionStreak || 0,
        followed: !!res.profile.followed,
        favoriteUnit: res.profile.favoriteUnit ? (UNITS[res.profile.favoriteUnit]?.name || res.profile.favoriteUnit) : null,
        now,
      });
      if (guard.safe) {
        if (!res.changed.length) {
          pushAudienceFeed(aud, { kind: 'chat', viewerId, name: res.profile.name, zh: `@${res.profile.name}: ${guard.sanitizedText.slice(0, 48)}`, en: `@${res.profile.name}: ${guard.sanitizedText.slice(0, 48)}`, tick: w.tickCount });
        }
        pushDanmakuBullet(room, { textZh: guard.sanitizedText.slice(0, 42), textEn: guard.sanitizedText.slice(0, 48), style: 'vip', user: res.profile.name });
        aud.liveViewerChat ??= [];
        aud.liveViewerChat.push({
          seq: aud.seq,
          user: res.profile.name,
          platform,
          text: guard.sanitizedText.slice(0, 48),
          badgeZh: formatViewerBadge(res.profile, false),
          favoriteUnit: res.profile.favoriteUnit ? (UNITS[res.profile.favoriteUnit]?.name || res.profile.favoriteUnit) : null,
          tick: w.tickCount,
        });
        if (aud.liveViewerChat.length > 8) aud.liveViewerChat.shift();
      }
    }
    // Natural danmaku shortcuts: "1"/"2"/"3" votes on active poll!
    const trimmed = safeText.trim();
    if (!w.winner && aud.activePoll && ['1', '2', '3'].includes(trimmed)) {
      const voteRes = castPollVote(room, aud.activePoll, { viewerId, name, platform, choice: trimmed, now }, viewerStore);
      persistSchedule?.();
      return { ok: true, type: 'vote', ...voteRes, profile: viewerStore.get(viewerId) };
    }
    persistSchedule?.();
    return { ok: true, type, changed: res.changed, profile: res.profile };
  }

  if (type === 'predict') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    if (w.tickCount > PREDICTION_LOCK_TICK && !aud.predictions.has(viewerId)) {
      return { ok: false, type, error: 'Prediction window closed after 03:00' };
    }
    if (aud.predictions.has(viewerId)) {
      return { ok: false, type, error: 'Prediction already locked for this match' };
    }
    if (aud.predictions.size >= MAX_ROOM_VIEWERS) {
      return { ok: false, type, error: 'Prediction pool full' };
    }
    if (payload.side != null && payload.side !== '' && !validSide(room, payload.side)) {
      return { ok: false, type, error: 'Invalid side' };
    }
    const side = validSide(room, payload.side) || room.seatMeta[0]?.side || 'player';
    const seat = room.seatBySide.get(side);
    const res = viewerStore.recordPrediction({ viewerId, name, platform, side, faction: seat?.faction || null, awardPoints: true, now });
    trackActiveViewer(aud, viewerId);
    aud.predictions.set(viewerId, { viewerId, name: res.profile.name, side });
    const sideLabelZh = seat?.agentName || (side === 'enemy' ? '红军' : '蓝军');
    const zh = `🎯 @${res.profile.name} 押宝「${sideLabelZh}」获胜！`;
    const en = `🎯 @${res.profile.name} predicts ${seat?.agentName || side} victory!`;
    pushAudienceFeed(aud, { kind: 'predict', viewerId, name: res.profile.name, side, zh, en, tick: w.tickCount });
    if ((res.profile.predictionStreak || 0) >= 2) {
      pushDanmakuBullet(room, {
        textZh: `🎯 ${res.profile.predictionStreak}连红预言家押「${sideLabelZh}」！`,
        textEn: `🎯 ${res.profile.predictionStreak}W streak prophet bets ${side === 'enemy' ? 'Red' : 'Blue'}!`,
        style: 'vip',
        user: res.profile.name,
      });
    }
    persistSchedule?.();
    return { ok: true, type, side, profile: res.profile, predictionTally: computePredictionTally(aud, room) };
  }

  if (type === 'vote') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    if (!aud.activePoll) {
      if (payload.autoOpen !== false) openAudiencePoll(room, viewerStore);
      if (!aud.activePoll) return { ok: false, type, error: 'No active audience poll' };
    }
    const voteRes = castPollVote(room, aud.activePoll, { viewerId, name, platform, choice: payload.choice ?? payload.choiceId, now }, viewerStore);
    persistSchedule?.();
    return { ok: voteRes.ok, type, ...voteRes, profile: viewerStore.get(viewerId) };
  }

  if (type === 'drop') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    if (payload.side != null && payload.side !== '' && !validSide(room, payload.side)) {
      return { ok: false, type, error: 'Invalid side' };
    }
    const lastDropAt = aud.viewerDropAt?.get(viewerId) || 0;
    if (!payload.bypassViewerCooldown && (now - lastDropAt) < VIEWER_DROP_CD_MS) {
      return { ok: false, type, error: 'Per-viewer drop cooldown active' };
    }
    const p0 = viewerStore.ensure({ viewerId, name, platform, now });
    const reqSide = validSide(room, payload.side);
    const resolved = viewerStore.resolvePreferredDrop(viewerId, {
      requestedSide: reqSide,
      requestedUnit: payload.unit || payload.unitType || null,
      factionBySide: factionBySideMap(room),
      fallbackSide: room.seatMeta[0]?.side || 'player',
    });
    const giftValue = Math.min(500, Math.max(0, Number(payload.giftValue) || 1));
    // Security: NEVER forward untrusted payload.force into sim command!
    const ok = submitRawCommand(room.id, resolved.side, {
      type: 'audienceDrop',
      viewerId,
      viewerName: p0.name,
      unitType: resolved.unitType,
      giftValue,
      callsignZh: resolved.callsignZh,
      callsignEn: resolved.callsignEn,
      badgeZh: resolved.badgeZh,
      badgeEn: resolved.badgeEn,
      loyaltyLevel: resolved.loyaltyLevel,
      vetBonus: resolved.vetBonus,
    });
    if (!ok) {
      return { ok: false, type, error: 'Audience drop on cooldown or unit cap reached for this side' };
    }
    aud.viewerDropAt?.set(viewerId, now);
    const rec = viewerStore.recordUnitDrop({
      viewerId, name: p0.name, platform,
      side: resolved.side,
      unitType: resolved.unitType,
      giftValue,
      now,
    });
    trackActiveViewer(aud, viewerId);
    const prefHint = resolved.usedSavedPreference ? '（按历史最爱自动匹配！）' : '';
    const zh = `🪂 @${p0.name} 空投冠名「${UNITS[resolved.unitType]?.name || resolved.unitType}」支援${resolved.side === 'enemy' ? '红军' : '蓝军'}${prefHint}`;
    const en = `🪂 @${p0.name} dropped signature ${resolved.unitType.toUpperCase()} for ${resolved.side === 'enemy' ? 'Red' : 'Blue'}!`;
    pushAudienceFeed(aud, { kind: 'drop', viewerId, name: p0.name, side: resolved.side, unitType: resolved.unitType, zh, en, tick: w.tickCount });
    pushDanmakuBullet(room, { textZh: `🪂 @${p0.name} 空投 ${UNITS[resolved.unitType]?.name || resolved.unitType}！`, textEn: `🪂 @${p0.name} dropped ${resolved.unitType.toUpperCase()}!`, style: 'vip', user: p0.name });
    triggerDirectorHighlight(room, {
      kind: 'fan_drop',
      urgency: 4,
      hypeBoost: 22,
      titleZh: `🪂 粉丝空投 · @${p0.name} 的${UNITS[resolved.unitType]?.name || resolved.unitType}入场！`,
      titleEn: `🪂 FAN DROP · @${p0.name}'S ${resolved.unitType.toUpperCase()}!`,
      subtitleZh: `直接驰援${resolved.side === 'enemy' ? '红军' : '蓝军'}前线！`,
      subtitleEn: `Reinforcing ${resolved.side === 'enemy' ? 'Red' : 'Blue'} immediately!`,
      side: resolved.side,
      stingerKind: 'ace',
    });
    emitAnchorLine(room, {
      speaker: 'cohost',
      mood: 'hype',
      tagZh: '🪂 粉丝冠名空投',
      tagEn: '🪂 FAN DROP',
      textZh: `感谢老铁 ${p0.name} 空投冠名${UNITS[resolved.unitType]?.name || resolved.unitType}支援${resolved.side === 'enemy' ? '红军' : '蓝军'}${resolved.usedSavedPreference ? '，老粉最爱安排到位！' : '！'}`,
      textEn: en,
      priority: 3,
      source: 'auto',
    }, ctx);
    persistSchedule?.();
    return { ok: true, type, resolved, profile: rec.profile };
  }

  if (type === 'cheer') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    if (payload.side != null && payload.side !== '' && !validSide(room, payload.side)) {
      return { ok: false, type, error: 'Invalid side' };
    }
    const lastCheerAt = aud.viewerCheerAt?.get(viewerId) || 0;
    if ((now - lastCheerAt) < VIEWER_CHEER_CD_MS) {
      return { ok: false, type, rateLimited: true, error: 'Cheer cooldown active (12s per viewer)' };
    }
    aud.viewerCheerAt?.set(viewerId, now);
    const p0 = viewerStore.ensure({ viewerId, name, platform, now });
    const reqSide = validSide(room, payload.side);
    const prefSide = (p0.favoriteFaction === 'player' || p0.favoriteFaction === 'enemy') ? validSide(room, p0.favoriteFaction) : null;
    const side = reqSide || prefSide || room.seatMeta[0]?.side || 'player';
    const gain = (p0.loyaltyLevel || 1) >= 3 ? 20 : 14;
    aud.fanEnergy[side] = Math.min(100, (aud.fanEnergy[side] || 0) + gain);
    viewerStore.recordPreference({ viewerId, name, platform, side: room.seatBySide.get(side)?.faction || side, now });
    trackActiveViewer(aud, viewerId);
    const cheerText = String(payload.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 48);
    if (cheerText) {
      const guard = inspectViewerChat(cheerText);
      aud.attentionQueue?.push?.({
        user: p0.name,
        text: cheerText,
        platform,
        giftValue: Number(payload.giftValue) || 0,
        loyaltyLevel: p0.loyaltyLevel || 1,
        predictionStreak: p0.predictionStreak || 0,
        followed: !!p0.followed,
        favoriteUnit: p0.favoriteUnit ? (UNITS[p0.favoriteUnit]?.name || p0.favoriteUnit) : null,
        now,
      });
      if (guard.safe) {
        pushDanmakuBullet(room, { textZh: guard.sanitizedText, textEn: guard.sanitizedText, style: 'vip', user: p0.name });
        aud.liveViewerChat ??= [];
        aud.liveViewerChat.push({
          seq: aud.seq,
          user: p0.name,
          platform,
          text: guard.sanitizedText,
          badgeZh: formatViewerBadge(p0, false),
          favoriteUnit: p0.favoriteUnit ? (UNITS[p0.favoriteUnit]?.name || p0.favoriteUnit) : null,
          tick: w.tickCount,
        });
        if (aud.liveViewerChat.length > 8) aud.liveViewerChat.shift();
      }
    }
    let triggered = false;
    if (aud.fanEnergy[side] >= 100) {
      // Anti-grief: free cheers only grant Iron Shield automatically if the cheered side is trailing (winProb <= 38%)
      const sideWp = aud.winProb?.sides?.[side] ?? 50;
      const supportKind = (payload.supportKind === 'shield' && sideWp <= 38) ? 'shield' : 'credits';
      triggered = submitRawCommand(room.id, side, { type: 'audienceSupport', kind: supportKind });
      if (triggered) {
        aud.fanEnergy[side] = 0;
        const zh = `⚡ ${side === 'enemy' ? '红军' : '蓝军'}粉丝应援满格！${supportKind === 'shield' ? '主力套上 5s 铁幕护盾' : '+$650 粉丝军费已空降'}！`;
        const en = `⚡ ${side === 'enemy' ? 'Red' : 'Blue'} Fan Energy MAX! ${supportKind === 'shield' ? '5s Iron Shield deployed' : '+$650 fan war chest'}!`;
        pushAudienceFeed(aud, { kind: 'support', side, zh, en, tick: w.tickCount });
      }
    }
    persistSchedule?.();
    return { ok: true, type, side, fanEnergy: { ...aud.fanEnergy }, triggered, profile: viewerStore.get(viewerId) };
  }

  if (type === 'taunt') {
    if (w.winner) return { ok: false, type, error: 'Match already ended' };
    if (payload.side != null && payload.side !== '' && !validSide(room, payload.side)) {
      return { ok: false, type, error: 'Invalid side' };
    }
    const side = validSide(room, payload.side) || room.seatMeta[0]?.side || 'player';
    const seat = room.seatBySide.get(side);
    const zh = String(payload.zh || payload.text || '').trim().slice(0, 64);
    const en = String(payload.en || payload.text || zh).trim().slice(0, 80);
    if (!zh) return { ok: false, error: 'Missing taunt text' };
    aud.lastTauntTick = w.tickCount;
    aud.activeTaunt = {
      id: ++aud.seq,
      side,
      agentName: seat?.agentName || side,
      color: seat?.color || side,
      zh,
      en,
      expiresAtTick: w.tickCount + 6.5 * TICK_RATE,
    };
    if (room._casterState?.plantedFlags) {
      room._casterState.plantedFlags.set(side, { tick: w.tickCount, agentName: seat?.agentName || side, lineZh: zh, lineEn: en });
    }
    return { ok: true, type, taunt: aud.activeTaunt };
  }

  return { ok: false, error: `Unknown audience event type "${type}"` };
}

function castPollVote(room, poll, { viewerId, name, platform, choice, now }, viewerStore) {
  if (!poll || !Array.isArray(poll.options)) return { ok: false, error: 'No active audience poll' };
  const key = String(choice || '').trim();
  const opt = poll.options.find(o => o.key === key || o.id === key);
  if (!opt) return { ok: false, error: `Invalid poll choice "${choice}"` };
  if (!poll.voters.has(viewerId) && poll.voters.size >= MAX_ROOM_VIEWERS) {
    return { ok: false, error: 'Poll voter cap reached' };
  }
  const prevChoice = poll.voters.get(viewerId);
  if (prevChoice === opt.id) {
    return { ok: true, duplicate: true, choiceId: opt.id, poll: serializePoll(poll, room.match.world.tickCount) };
  }
  if (prevChoice) {
    const oldOpt = poll.options.find(o => o.id === prevChoice);
    if (oldOpt && oldOpt.votes > 0) oldOpt.votes--;
  }
  poll.voters.set(viewerId, opt.id);
  opt.votes = (opt.votes || 0) + 1;
  const firstVote = !poll.rewardedVoters.has(viewerId);
  if (firstVote) poll.rewardedVoters.add(viewerId);
  viewerStore.recordVote({ viewerId, name, platform, choiceId: opt.id, isChaos: !!opt.chaos, awardPoints: firstVote, now });
  trackActiveViewer(room.audience, viewerId);
  return { ok: true, choiceId: opt.id, poll: serializePoll(poll, room.match.world.tickCount) };
}

export function settleRoomAudienceOnMatchEnd(room, ctx) {
  const { viewerStore, persistFlush, leaderboardStore, onFlushLeaderboard } = ctx;
  const aud = room.audience;
  const w = room.match.world;
  if (!aud || !w?.winner || aud.settled) return aud?.showRecap || null;
  aud.settled = true;
  aud.activePoll = null;
  aud.vipToast = null;
  aud.activeTaunt = null;

  // Settle predictions by winning TEAM so 2v2 & 4P FFA work accurately!
  const isWinningSide = w.winner === 'draw'
    ? null
    : (side => w.teamOf(side) === w.winner || side === w.winner);
  const predResult = viewerStore.settlePredictions(isWinningSide, [...aud.predictions.values()]);

  let mvpUnit = null;
  for (const e of w.entities.values()) {
    if (!e.dead && e.kind === 'unit' && (e.kills || 0) > (mvpUnit?.kills || 0)) mvpUnit = e;
  }
  if (aud.bestMvpRecord && aud.bestMvpRecord.kills > (mvpUnit?.kills || 0)) {
    mvpUnit = aud.bestMvpRecord;
  }
  const mvpViewerId = mvpUnit?.viewerOwner?.viewerId || null;
  viewerStore.recordMatchEnded({
    activeViewerIds: [...aud.activeViewers],
    mvpViewerId,
  });

  const activeProfiles = [...aud.activeViewers].map(id => viewerStore.get(id)).filter(Boolean)
    .sort((a, b) => (b.loyaltyPoints || 0) - (a.loyaltyPoints || 0))
    .slice(0, 4)
    .map(p => ({
      viewerId: p.viewerId,
      name: p.name,
      loyaltyLevel: p.loyaltyLevel,
      badgeZh: formatViewerBadge(p, false),
      badgeEn: formatViewerBadge(p, true),
      predictionStreak: p.predictionStreak || 0,
    }));

  const recap = buildBroadcastShowRecap(w, room.seatMeta, {
    mvpUnit,
    predResult,
    topFollowers: activeProfiles,
    roomPulse: viewerStore.getRoomTastePulse([...aud.activeViewers]),
  });

  const highlightReel = (room.director?.highlightReel || []).slice(-16);
  const topHighlight = highlightReel.find(h => h.kind !== 'match_end' && h.urgency >= 5) || highlightReel[0] || null;
  const durationSec = Math.round((w.tickCount || 0) / TICK_RATE);

  let eloResult = null;
  if (leaderboardStore) {
    const mvpSeat = mvpUnit?.side ? room.seatBySide.get(mvpUnit.side) : null;
    eloResult = leaderboardStore.recordMatchResult({
      matchId: room.id,
      map: w.mapType || room.config?.map || 'standard',
      modeKey: room.config?.modeKey || 'classic',
      durationSec,
      winner: w.winner,
      seats: (room.seatMeta || []).map(s => ({
        side: s.side,
        name: s.agentName || s.side,
        team: s.team ?? (s.faction === 'enemy' ? 2 : 1),
        doctrine: s.doctrine || null,
        won: !!(isWinningSide && isWinningSide(s.side)),
        draw: w.winner === 'draw',
        kills: w.stats?.[s.side]?.kills || 0,
      })),
      mvp: recap.mvp
        ? {
            unitType: recap.mvp.type || mvpUnit?.type || 'unit',
            nameZh: recap.mvp.nameZh,
            nameEn: recap.mvp.nameEn,
            kills: recap.mvp.kills,
            side: mvpUnit?.side || null,
            commander: mvpSeat?.agentName || mvpUnit?.side || 'Commander',
            viewerName: recap.mvp.viewerName || null,
          }
        : null,
      topHighlight,
    });
    onFlushLeaderboard?.();
  }

  aud.showRecap = {
    ...recap,
    elo: eloResult,
    highlightReel: highlightReel.slice(-8),
    chaptersZh: formatHighlightChapters(highlightReel, 'zh'),
    chaptersEn: formatHighlightChapters(highlightReel, 'en'),
  };
  emitAnchorLine(room, {
    speaker: 'lead',
    mood: 'epic',
    tagZh: '🏆 赛后收官',
    tagEn: '🏆 MATCH OVER',
    textZh: `比赛结束！恭喜 ${aud.showRecap.winnerName} 拿下胜利！${aud.showRecap.topPredictor ? `押宝连红王归属老铁 ${aud.showRecap.topPredictor.name}！` : ''}${aud.showRecap.loserName} 赛后还在嘴硬！`,
    textEn: `Match over! ${aud.showRecap.winnerName} takes the victory!`,
    priority: 4,
    source: 'auto',
  }, ctx);
  persistFlush?.();
  return aud.showRecap;
}

function computePredictionTally(aud, room) {
  const leftSide = room?.seatMeta?.[0]?.side || 'player';
  const w = room?.match?.world;
  const leftTeam = w ? w.teamOf(leftSide) : leftSide;
  let player = 0, enemy = 0;
  for (const p of aud.predictions.values()) {
    const isLeft = w ? (w.teamOf(p.side) === leftTeam) : (p.side === leftSide);
    if (isLeft) player++;
    else enemy++;
  }
  const total = player + enemy;
  return {
    player,
    enemy,
    total,
    playerPct: total ? Math.round((player / total) * 100) : 50,
    enemyPct: total ? Math.round((enemy / total) * 100) : 50,
  };
}

function serializePoll(poll, curTick) {
  if (!poll) return null;
  return {
    id: poll.id,
    index: poll.index,
    remainSec: Math.max(0, Math.ceil((poll.endsTick - curTick) / TICK_RATE)),
    totalVotes: poll.options.reduce((s, o) => s + (o.votes || 0), 0),
    options: poll.options.map(o => ({
      key: o.key,
      id: o.id,
      icon: o.icon,
      zh: o.zh,
      en: o.en,
      chaos: !!o.chaos,
      votes: o.votes || 0,
    })),
  };
}

export function serializeAudienceState(room, viewerStore, leaderboardStore = null) {
  const aud = room.audience;
  if (!aud) return null;
  const w = room.match.world;
  const topFans = (viewerStore?.list?.({ sortBy: 'loyalty', limit: 6 }) || [])
    .slice(0, 3)
    .map(p => ({
      name: p.name,
      followed: !!p.followed,
      loyaltyLevel: p.loyaltyLevel || 1,
      predictionStreak: p.predictionStreak || 0,
      killsByMyUnits: p.totalKillsByMyUnits || 0,
      badgeZh: formatViewerBadge(p, false),
      badgeEn: formatViewerBadge(p, true),
    }));
  return {
    enabled: aud.enabled,
    suddenDeath: !!w.suddenDeath,
    winProb: aud.winProb,
    poll: serializePoll(aud.activePoll, w.tickCount),
    predictions: computePredictionTally(aud, room),
    fanEnergy: { ...aud.fanEnergy },
    roomPulse: viewerStore.getRoomTastePulse([...aud.activeViewers]),
    topFans,
    season: leaderboardStore?.buildMatchPreview?.(room.seatMeta) || null,
    liveViewerChat: (aud.liveViewerChat || []).slice(-4),
    attentionStats: aud.attentionQueue?.stats?.() || null,
    activeTaunt: aud.activeTaunt,
    vipToast: aud.vipToast,
    activeAnchorLine: aud.activeAnchorLine,
    anchorFeed: aud.anchorFeed.slice(-6),
    llmAnchorConnected: (Date.now() - (aud.lastLlmAnchorAt || 0)) < LLM_ANCHOR_LEASE_MS,
    recentFeed: aud.recentFeed.slice(-8),
    showRecap: aud.showRecap,
    director: serializeDirectorState(room),
  };
}
