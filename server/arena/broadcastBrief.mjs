// Arena Broadcast Brief & Audience State Serialization (extracted from arenaAudience.mjs)
// Produces structured tactical telemetry for external MCP/REST Casting Desks, Built-in Anchor Agent & 3D HUD.

import { TICK_RATE, UNITS, WEAPONS } from '../../src/config.js';
import { formatViewerBadge } from '../../src/sim/viewerMemory.js';
import { describeSector } from './broadcastCaster.mjs';
import { ANCHOR_PERSONAS } from './arenaTts.mjs';
import { serializeDirectorState } from './arenaDirector.mjs';
import { DIRECTOR_PHASE } from '../shared/states.mjs';

const LLM_ANCHOR_LEASE_MS = 65000;

export function computePredictionTally(aud, room) {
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

export function serializePoll(poll, curTick) {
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
  const phase = director?.directorPhase || DIRECTOR_PHASE.CALM;
  const directorGuidance = phase === DIRECTOR_PHASE.CLIMAX
    ? 'CLIMAX_ALL_OUT: Use mood="hype" or "epic", ultra-punchy 10-16 Chinese chars per beat, set focus:{x,y} to spotlight, react LIVE to the clash/siege!'
    : phase === DIRECTOR_PHASE.CLASH
      ? 'CLASH_RAPID_FIRE: Use mood="hype", fast 12-18 chars play-by-play focused on ONE star unit or clash, set focus:{x,y} to spotlight!'
      : phase === DIRECTOR_PHASE.TENSION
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
