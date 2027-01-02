// Dedicated Broadcast Anchor Memory Store — Short-Term Working Memory + Long-Term Persistent Episodic Memory
// Persisted atomically to `data/arena-anchor-memory.json`.
// Gives our built-in esports commentators (老孙 × 阿岚) a genuine memory of:
//   - Jinx flags planted live & historical backfire rate ("老孙毒奶账本")
//   - Legendary past moments & match callbacks ("演播室经典梗库")
//   - Learned impressions of recurring AI/Human commanders ("指挥官档案笔记")
//   - Personal shoutout notes & anti-spam cooldowns for VIP viewers ("老粉小本本")
//   - Anti-repetition phrase ring so commentary stays fresh across matches!

import fs from 'node:fs';
import path from 'node:path';

const MAX_LEGENDARY_MOMENTS = 20;
const MAX_RECENT_BACKFIRES = 12;
const MAX_COMMANDER_NOTES = 48;
const MAX_FAN_NOTES = 80;
const MAX_RECENT_PHRASES = 24;
const MAX_WORKING_ROOMS = 12;

function cleanStr(raw, maxLen = 96) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>"'&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normKey(raw) {
  return cleanStr(raw, 40).toLowerCase();
}

function safeDict(obj) {
  const out = Object.create(null);
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = v;
    }
  }
  return out;
}

const CONFLICTING_STYLE_GROUPS = [
  ['重金运营型', '正面猛攻派'],
  ['空军奇袭手', '地面重甲流'],
  ['慢热后期型', '快攻突击手'],
];

function findConflictingTags(tag) {
  for (const grp of CONFLICTING_STYLE_GROUPS) {
    if (grp.includes(tag)) return grp.filter(t => t !== tag);
  }
  return [];
}

export function createAnchorMemoryStore(initial = null) {
  const jinxLedger = {
    totalPlanted: 0,
    fulfilled: 0,
    backfired: 0,
    recentBackfires: [],
  };
  const legendaryMoments = [];
  let commanderNotes = Object.create(null);
  let fanNotes = Object.create(null);
  const recentPhrases = [];
  let episodesCast = 0;
  let reflectionsCount = 0;

  // Ephemeral per-match working memory (never persisted directly; distilled on match end)
  const workingByMatch = new Map();

  function hydrate(data) {
    if (!data || typeof data !== 'object') return;
    episodesCast = Math.max(0, Math.round(Number(data.episodesCast) || 0));
    reflectionsCount = Math.max(0, Math.round(Number(data.reflectionsCount) || 0));
    if (data.jinxLedger && typeof data.jinxLedger === 'object') {
      jinxLedger.totalPlanted = Math.max(0, Math.round(Number(data.jinxLedger.totalPlanted) || 0));
      jinxLedger.fulfilled = Math.max(0, Math.round(Number(data.jinxLedger.fulfilled) || 0));
      jinxLedger.backfired = Math.max(0, Math.round(Number(data.jinxLedger.backfired) || 0));
      jinxLedger.recentBackfires = Array.isArray(data.jinxLedger.recentBackfires)
        ? data.jinxLedger.recentBackfires.slice(-MAX_RECENT_BACKFIRES)
        : [];
    }
    legendaryMoments.length = 0;
    if (Array.isArray(data.legendaryMoments)) {
      for (const m of data.legendaryMoments.slice(-MAX_LEGENDARY_MOMENTS)) {
        if (m && m.summaryZh) legendaryMoments.push(m);
      }
    }
    commanderNotes = safeDict(data.commanderNotes);
    fanNotes = safeDict(data.fanNotes);
    recentPhrases.length = 0;
    if (Array.isArray(data.recentPhrases)) {
      for (const p of data.recentPhrases.slice(-MAX_RECENT_PHRASES)) {
        if (typeof p === 'string' && p.trim()) recentPhrases.push(p.trim());
      }
    }
  }

  if (initial) hydrate(initial);

  function getMatchMemory(matchId) {
    const id = String(matchId || '');
    let mem = workingByMatch.get(id);
    if (!mem) {
      if (workingByMatch.size >= MAX_WORKING_ROOMS) {
        workingByMatch.delete(workingByMatch.keys().next().value);
      }
      mem = {
        matchId: id,
        activeJinxes: [],          // [{ id, side, claimZh, plantedTick, plantedAtSec, winProbAtPlant, resolved }]
        coveredTopics: new Map(),  // topicKey -> lastTimeSec
        storyArcs: [],             // up to 4 active narrative threads
        spokenHistory: [],         // last 10 lines spoken this match
        shoutedFans: new Map(),    // fanName -> lastTimeSec
        lastSkillIds: [],
        introDone: false,
        outroDone: false,
        distilled: false,
        exchangeCount: 0,
      };
      workingByMatch.set(id, mem);
    }
    return mem;
  }

  function backfireRatePct() {
    const decided = jinxLedger.fulfilled + jinxLedger.backfired;
    if (!decided) return 0;
    return Math.round((jinxLedger.backfired / decided) * 100);
  }

  function plantJinx(matchId, { side, claimZh, timeSec = 0, winProbAtPlant = 50 } = {}) {
    const cleanClaim = cleanStr(claimZh, 48);
    if (!side || !cleanClaim) return null;
    const mem = getMatchMemory(matchId);
    // Cap at 3 active unresolved jinxes per match
    const unresolved = mem.activeJinxes.filter(j => !j.resolved);
    if (unresolved.length >= 3) return null;
    const jinx = {
      id: `jx-${matchId}-${++jinxLedger.totalPlanted}`,
      side: String(side),
      claimZh: cleanClaim,
      plantedAtSec: Number(timeSec) || 0,
      winProbAtPlant: Number.isFinite(Number(winProbAtPlant)) ? Number(winProbAtPlant) : 50,
      resolved: false,
      outcome: null,
    };
    mem.activeJinxes.push(jinx);
    return jinx;
  }

  // Audits active jinxes against live match state: detects dramatic backfire (winProb drop >= 14% or match defeat) or fulfillment!
  function evaluateJinxOutcomes(matchId, brief, now = Date.now()) {
    const mem = getMatchMemory(matchId);
    const timeSec = Number(brief?.match?.timeSec) || 0;
    const winner = brief?.match?.winner || null;
    const wpSides = brief?.winProb?.sides || {};
    const urgentKind = brief?.director?.lastUrgentEvent?.kind || '';
    const urgentSide = brief?.director?.spotlight?.side || null;

    let backfire = null;
    for (const j of mem.activeJinxes) {
      if (j.resolved) continue;
      const ageSec = timeSec - j.plantedAtSec;
      const curWp = Number(wpSides[j.side]);
      const lostMatch = !!(winner && winner !== 'draw' && winner !== j.side);
      const wonMatch = !!(winner && winner !== 'draw' && winner === j.side);
      const sharpDrop = ageSec >= 12 && ageSec <= 110 && Number.isFinite(curWp) && (j.winProbAtPlant - curWp) >= 14;
      const catastrophicHit = ageSec >= 8 && ageSec <= 90 && (urgentKind === 'hero_down' || urgentKind === 'base_siege') && urgentSide && urgentSide !== j.side;

      if (lostMatch || sharpDrop || catastrophicHit) {
        j.resolved = true;
        j.outcome = 'backfired';
        jinxLedger.backfired++;
        const record = {
          matchId: String(matchId || ''),
          map: brief?.match?.map || 'standard',
          side: j.side,
          claimZh: j.claimZh,
          reason: lostMatch ? 'match_loss' : sharpDrop ? `winprob_drop_${Math.round(j.winProbAtPlant - curWp)}pct` : urgentKind,
          at: now,
        };
        jinxLedger.recentBackfires.push(record);
        if (jinxLedger.recentBackfires.length > MAX_RECENT_BACKFIRES) {
          jinxLedger.recentBackfires.shift();
        }
        backfire = {
          ...record,
          backfiredTotal: jinxLedger.backfired,
          backfireRatePct: backfireRatePct(),
        };
      } else if (wonMatch || (ageSec >= 90 && Number.isFinite(curWp) && curWp >= j.winProbAtPlant + 14)) {
        j.resolved = true;
        j.outcome = 'fulfilled';
        jinxLedger.fulfilled++;
      } else if (ageSec > 130) {
        j.resolved = true;
        j.outcome = 'expired';
      }
    }
    return backfire;
  }

  function addCommanderNote(name, note, { tag = null, matchId = '', map = '', importance = 6, now = Date.now() } = {}) {
    const cleanName = cleanStr(name, 28);
    const cleanNote = cleanStr(note, 72);
    const k = normKey(cleanName);
    if (!k || (!cleanNote && !tag)) return null;
    const keys = Object.keys(commanderNotes);
    if (!commanderNotes[k] && keys.length >= MAX_COMMANDER_NOTES) {
      keys.sort((a, b) => (commanderNotes[a]?.lastSeenAt || 0) - (commanderNotes[b]?.lastSeenAt || 0));
      delete commanderNotes[keys[0]];
    }
    const rec = (commanderNotes[k] ||= {
      name: cleanName,
      playstyleTags: [],
      impressionsZh: [],
      traits: [], // Bi-temporal traits: { tag, note, importance, validFrom, supersededAt, provenance }
      matchesObserved: 0,
      lastSeenAt: now,
    });
    rec.traits ??= [];
    rec.name = cleanName;
    rec.lastSeenAt = now;
    const cleanTag = tag ? cleanStr(tag, 18) : '';
    if (cleanTag) {
      // Bi-temporal supersession: gracefully retire conflicting past playstyle traits instead of mixing contradictions!
      const conflicts = findConflictingTags(cleanTag);
      for (const tr of rec.traits) {
        if (!tr.supersededAt && conflicts.includes(tr.tag)) {
          tr.supersededAt = now;
        }
      }
      if (conflicts.length) {
        rec.playstyleTags = rec.playstyleTags.filter(t => !conflicts.includes(t));
      }
      if (!rec.playstyleTags.includes(cleanTag)) {
        rec.playstyleTags.push(cleanTag);
        if (rec.playstyleTags.length > 5) rec.playstyleTags.shift();
      }
    }
    if (cleanTag || cleanNote) {
      const existingActive = rec.traits.find(t => !t.supersededAt && t.tag === cleanTag && t.note === cleanNote);
      if (existingActive) {
        existingActive.importance = Math.min(10, (existingActive.importance || 6) + 1);
      } else {
        rec.traits.push({
          tag: cleanTag || null,
          note: cleanNote || '',
          importance: Math.max(1, Math.min(10, Math.round(Number(importance) || 6))),
          validFrom: now,
          supersededAt: null,
          provenance: matchId ? `${matchId}${map ? `·${map}` : ''}` : (map || 'live'),
        });
        if (rec.traits.length > 8) rec.traits.shift();
      }
    }
    if (cleanNote && !rec.impressionsZh.includes(cleanNote)) {
      rec.impressionsZh.push(cleanNote);
      if (rec.impressionsZh.length > 4) rec.impressionsZh.shift();
    }
    return rec;
  }

  function addFanNote(name, note, { now = Date.now() } = {}) {
    const cleanName = cleanStr(name, 24);
    const cleanNote = cleanStr(note, 64);
    const k = normKey(cleanName);
    if (!k) return null;
    const keys = Object.keys(fanNotes);
    if (!fanNotes[k] && keys.length >= MAX_FAN_NOTES) {
      keys.sort((a, b) => (fanNotes[a]?.lastShoutoutAt || 0) - (fanNotes[b]?.lastShoutoutAt || 0));
      delete fanNotes[keys[0]];
    }
    const rec = (fanNotes[k] ||= {
      name: cleanName,
      insideJokes: [],
      shoutoutCount: 0,
      lastShoutoutAt: now,
    });
    rec.name = cleanName;
    rec.shoutoutCount = (rec.shoutoutCount || 0) + 1;
    rec.lastShoutoutAt = now;
    if (cleanNote && !rec.insideJokes.includes(cleanNote)) {
      rec.insideJokes.push(cleanNote);
      if (rec.insideJokes.length > 3) rec.insideJokes.shift();
    }
    return rec;
  }

  function addLegendaryMoment({ matchId, map, kind, summaryZh, summaryEn, actors = [], hypeScore = 80, importance = null, timeSec = 0, now = Date.now() } = {}) {
    const zh = cleanStr(summaryZh, 92);
    if (!zh) return null;
    const en = cleanStr(summaryEn || zh, 110);
    if (legendaryMoments.some(m => m.matchId === matchId && m.kind === kind && m.summaryZh === zh)) return null;
    const imp = importance != null
      ? Math.max(1, Math.min(10, Math.round(Number(importance) || 6)))
      : Math.max(4, Math.min(10, Math.round((Number(hypeScore) || 80) / 10)));
    const entry = {
      id: `mem-${matchId || 'x'}-${legendaryMoments.length + 1}-${now % 10000}`,
      matchId: String(matchId || '').slice(0, 16),
      map: String(map || 'standard').slice(0, 24),
      kind: String(kind || 'highlight').slice(0, 24),
      summaryZh: zh,
      summaryEn: en,
      actors: (Array.isArray(actors) ? actors : []).map(a => cleanStr(a, 24)).filter(Boolean).slice(0, 4),
      hypeScore: Math.max(0, Math.min(100, Math.round(Number(hypeScore) || 80))),
      importance: imp,
      provenance: {
        matchId: String(matchId || 'live').slice(0, 16),
        map: String(map || 'standard').slice(0, 24),
        timeSec: Math.round(Number(timeSec) || 0),
      },
      recallCount: 0,
      lastRecalledAt: 0,
      at: now,
    };
    legendaryMoments.push(entry);
    if (legendaryMoments.length > MAX_LEGENDARY_MOMENTS) {
      // Importance-preserving eviction: never drop a 9-10/10 classic for routine 5/10 chatter!
      let victimIdx = 0;
      let worstScore = Infinity;
      for (let i = 0; i < legendaryMoments.length - 1; i++) {
        const m = legendaryMoments[i];
        const s = (m.importance || 6) * 10 + (m.recallCount || 0) * 3 + ((m.at || 0) / 1e12);
        if (s < worstScore) { worstScore = s; victimIdx = i; }
      }
      legendaryMoments.splice(victimIdx, 1);
    }
    return entry;
  }

  function recordExchange(matchId, {
    lines = [],
    skillIds = [],
    topics = [],
    storyArc = null,
    jinxFlag = null,
    memoryNote = null,
    commanderNote = null,
    fanShoutouts = [],
    timeSec = 0,
    winProbSides = {},
    map = 'standard',
    now = Date.now(),
  } = {}) {
    const mem = getMatchMemory(matchId);
    mem.exchangeCount++;
    mem.lastSkillIds = [...skillIds];
    for (const t of topics) {
      if (t) mem.coveredTopics.set(String(t), Number(timeSec) || 0);
    }
    if (storyArc) {
      const cleanArc = cleanStr(storyArc, 44);
      if (cleanArc && !mem.storyArcs.includes(cleanArc)) {
        mem.storyArcs.push(cleanArc);
        if (mem.storyArcs.length > 4) mem.storyArcs.shift();
      }
    }
    for (const ln of lines) {
      const txt = cleanStr(ln?.textZh || ln?.text || '', 64);
      if (!txt) continue;
      mem.spokenHistory.push({ speaker: ln.speaker || 'lead', textZh: txt, timeSec: Number(timeSec) || 0 });
      if (mem.spokenHistory.length > 10) mem.spokenHistory.shift();
      // Store short opening stem into cross-match anti-repetition ring
      const stem = txt.slice(0, 14);
      if (stem.length >= 4) {
        const idx = recentPhrases.indexOf(stem);
        if (idx >= 0) recentPhrases.splice(idx, 1);
        recentPhrases.push(stem);
        if (recentPhrases.length > MAX_RECENT_PHRASES) recentPhrases.shift();
      }
    }
    if (jinxFlag?.side && jinxFlag?.claimZh) {
      plantJinx(matchId, {
        side: jinxFlag.side,
        claimZh: jinxFlag.claimZh,
        timeSec,
        winProbAtPlant: Number(winProbSides?.[jinxFlag.side] ?? 50),
      });
    }
    if (memoryNote) {
      addLegendaryMoment({ matchId, map, kind: 'anchor_note', summaryZh: memoryNote, hypeScore: 84, importance: 7, timeSec, now });
    }
    if (commanderNote?.name && (commanderNote.note || commanderNote.tag)) {
      addCommanderNote(commanderNote.name, commanderNote.note || '', { tag: commanderNote.tag || null, matchId, map, importance: 7, now });
    }
    for (const fan of fanShoutouts || []) {
      if (!fan) continue;
      const fName = typeof fan === 'string' ? fan : fan.name;
      const fNote = typeof fan === 'string' ? '' : (fan.note || '');
      if (!fName) continue;
      mem.shoutedFans.set(normKey(fName), Number(timeSec) || 0);
      addFanNote(fName, fNote, { now });
    }
  }

  function distillMatchEnd(matchId, brief, now = Date.now()) {
    const mem = getMatchMemory(matchId);
    if (mem.distilled) return false;
    mem.distilled = true;
    episodesCast++;

    // Final jinx resolution against match winner
    evaluateJinxOutcomes(matchId, brief, now);

    const map = brief?.match?.map || 'standard';
    const recap = brief?.audience?.showRecap;
    const seats = brief?.seats || [];

    // Update commander impressions from observed match habits
    for (const s of seats) {
      if (!s?.agentName) continue;
      const k = normKey(s.agentName);
      if (commanderNotes[k]) commanderNotes[k].matchesObserved = (commanderNotes[k].matchesObserved || 0) + 1;
      let tag = null;
      let note = '';
      if (s.airCount >= 2) { tag = '空军奇袭手'; note = `${map}局走空军流派压制`; }
      else if (s.floatingCash) { tag = '重金运营型'; note = `中后期容易浮钱，爆发力看暴兵速度`; }
      else if (s.kills >= 18) { tag = '正面猛攻派'; note = `单局击杀 ${s.kills}，团战极具侵略性`; }
      else if (s.tech?.oilDerricks >= 2) { tag = '油井运营大师'; note = `擅长抢占中立油井控图`; }
      if (tag || note) addCommanderNote(s.agentName, note, { tag, matchId, map, importance: 7, now });
      else if (!commanderNotes[k]) addCommanderNote(s.agentName, `曾征战 ${map} 战区`, { matchId, map, importance: 5, now });
    }

    // Preserve genuinely memorable match moments for future callbacks!
    if (recap?.mvp && (recap.mvp.kills || 0) >= 6) {
      const fanTag = recap.mvp.viewerName ? `（@${recap.mvp.viewerName} 冠名）` : '';
      addLegendaryMoment({
        matchId,
        map,
        kind: 'mvp_legend',
        summaryZh: `${map}战区：${recap.mvp.nameZh}${fanTag}单场狂砍 ${recap.mvp.kills} 杀封神`,
        summaryEn: `${map}: ${recap.mvp.nameEn} dominated with ${recap.mvp.kills} kills`,
        actors: [recap.winnerName, recap.mvp.viewerName].filter(Boolean),
        hypeScore: 92,
        importance: recap.mvp.kills >= 10 ? 10 : 8,
        timeSec: brief?.match?.timeSec || 0,
        now,
      });
    }
    const peak = brief?.director?.peakHypeScore || 0;
    const hl = (brief?.director?.highlightReel || []).find(h => h.kind === 'comeback' || h.kind === 'base_race' || h.kind === 'super_fired');
    if (hl && peak >= 80) {
      addLegendaryMoment({
        matchId,
        map,
        kind: hl.kind,
        summaryZh: `${map}名场面：${hl.titleZh}`,
        summaryEn: `${map} classic: ${hl.titleEn}`,
        actors: seats.map(s => s.agentName).slice(0, 2),
        hypeScore: peak,
        importance: 9,
        timeSec: hl.timeSec || brief?.match?.timeSec || 0,
        now,
      });
    }
    return true;
  }

  // Post-Match Episodic Reflection (Generative Agents / Letta pattern): synthesizes higher-order insight from match arc
  async function reflectOnMatch(matchId, brief, { llmReflectFn = null, now = Date.now() } = {}) {
    const mem = getMatchMemory(matchId);
    if (mem.reflected) return null;
    mem.reflected = true;
    const map = brief?.match?.map || 'standard';
    const recap = brief?.audience?.showRecap;
    const seats = brief?.seats || [];
    let insight = null;

    if (typeof llmReflectFn === 'function') {
      try {
        insight = await llmReflectFn({
          matchId,
          map,
          winnerName: recap?.winnerName,
          loserName: recap?.loserName,
          mvp: recap?.mvp,
          storyArcs: mem.storyArcs,
          jinxes: mem.activeJinxes,
        });
      } catch { /* fallback to deterministic reflection */ }
    }

    if (!insight) {
      const winnerSeat = seats.find(s => s.agentName === recap?.winnerName) || seats[0];
      const backfiredHere = mem.activeJinxes.find(j => j.outcome === 'backfired');
      if (backfiredHere) {
        insight = {
          summaryZh: `反思总结(${map})：老孙立下“${backfiredHere.claimZh.slice(0, 14)}”惨遭反向打脸，下次赛前别太早下结论`,
          importance: 8,
          actors: [recap?.winnerName, recap?.loserName].filter(Boolean),
        };
      } else if (winnerSeat && recap?.winnerName) {
        const keyTrait = winnerSeat.airCount >= 2 ? '空军奇袭' : winnerSeat.tech?.oilDerricks >= 2 ? '油井控图' : '正面强推';
        insight = {
          summaryZh: `反思总结(${map})：${recap.winnerName}凭${keyTrait}锁定胜局，对阵${recap.loserName || '对手'}极具统治力`,
          importance: 7,
          actors: [recap.winnerName, recap.loserName].filter(Boolean),
          commanderNote: { name: recap.winnerName, tag: `${keyTrait}高手`, note: `${map}局靠${keyTrait}致胜` },
        };
      }
    }

    if (insight?.summaryZh) {
      reflectionsCount++;
      addLegendaryMoment({
        matchId,
        map,
        kind: 'reflection',
        summaryZh: insight.summaryZh,
        actors: insight.actors || [],
        importance: insight.importance || 8,
        timeSec: brief?.match?.timeSec || 0,
        now,
      });
      if (insight.commanderNote?.name) {
        addCommanderNote(insight.commanderNote.name, insight.commanderNote.note || '', {
          tag: insight.commanderNote.tag || null,
          matchId,
          map,
          importance: 8,
          now,
        });
      }
    }
    return insight;
  }

  function buildMemoryContext(matchId, brief = null, now = Date.now()) {
    const mem = getMatchMemory(matchId);
    const map = brief?.match?.map || 'standard';
    const seatNames = (brief?.seats || []).map(s => s.agentName).filter(Boolean);
    const fanNames = [
      ...(brief?.audience?.liveViewerChat || []).map(c => c.user),
      ...(brief?.audience?.activeFans || []).map(f => f.name),
    ].filter(Boolean);

    const relevantCommanders = seatNames
      .map(n => commanderNotes[normKey(n)])
      .filter(Boolean)
      .slice(0, 4)
      .map(c => {
        const activeTraits = (c.traits || []).filter(t => !t.supersededAt).slice(-3);
        const retiredTraits = (c.traits || []).filter(t => !!t.supersededAt).slice(-1);
        return {
          name: c.name,
          playstyleTags: c.playstyleTags,
          impressionsZh: c.impressionsZh,
          ...(activeTraits.length ? { activeTraits: activeTraits.map(t => ({ tag: t.tag, note: t.note, source: t.provenance })) } : {}),
          ...(retiredTraits.length ? { evolvedFrom: retiredTraits.map(t => t.tag).filter(Boolean) } : {}),
        };
      });

    const relevantFans = [...new Set(fanNames)]
      .map(n => fanNotes[normKey(n)])
      .filter(Boolean)
      .slice(0, 4);

    // Weighted Cognitive Recall: relevance * 0.5 + importance * 0.3 + recencyDecay * 0.2
    const scoredMoments = legendaryMoments.map(m => {
      let rel = 0.2;
      if (m.map === map) rel += 0.45;
      if (m.actors?.some(a => seatNames.includes(a))) rel += 0.45;
      if (m.actors?.some(a => fanNames.includes(a))) rel += 0.35;
      rel = Math.min(1, rel);
      const imp = Math.max(0.1, Math.min(1, (m.importance || 6) / 10));
      const ageHours = Math.max(0, (now - (m.at || now)) / 3600000);
      const recency = Math.exp(-ageHours / 48); // gentle 48h half-decay
      const score = rel * 0.5 + imp * 0.3 + recency * 0.2;
      return { m, score };
    });
    scoredMoments.sort((a, b) => b.score - a.score);
    const callbacks = scoredMoments.slice(0, 3).map(({ m }) => {
      m.recallCount = (m.recallCount || 0) + 1;
      m.lastRecalledAt = now;
      return {
        summaryZh: m.summaryZh,
        importance: m.importance || 6,
        citation: `局#${m.provenance?.matchId || m.matchId || 'live'} · ${m.provenance?.map || m.map || 'standard'}`,
      };
    });

    return {
      episodesCast,
      reflectionsCount,
      citationLock: 'STRICT_PROVENANCE: Only reference past events listed in legendaryCallbacks/commanderNotes with real citations; never invent fake previous matches.',
      jinxStats: {
        totalPlanted: jinxLedger.totalPlanted,
        fulfilled: jinxLedger.fulfilled,
        backfired: jinxLedger.backfired,
        backfireRatePct: backfireRatePct(),
        lastBackfire: jinxLedger.recentBackfires[jinxLedger.recentBackfires.length - 1] || null,
      },
      activeJinxes: mem.activeJinxes.filter(j => !j.resolved),
      storyArcs: [...mem.storyArcs],
      spokenThisMatch: mem.spokenHistory.slice(-5),
      avoidOpeningStems: recentPhrases.slice(-10),
      commanderNotes: relevantCommanders,
      fanNotes: relevantFans,
      legendaryCallbacks: callbacks,
    };
  }

  function getSnapshot() {
    return {
      episodesCast,
      reflectionsCount,
      jinxLedger: {
        ...jinxLedger,
        backfireRatePct: backfireRatePct(),
      },
      legendaryMoments: [...legendaryMoments].sort((a, b) => ((b.importance || 6) - (a.importance || 6)) || (b.at - a.at)).slice(0, 12),
      commanderNotes: Object.values(commanderNotes).sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0)).slice(0, 12),
      fanNotes: Object.values(fanNotes).sort((a, b) => (b.shoutoutCount || 0) - (a.shoutoutCount || 0)).slice(0, 12),
      recentPhrasesCount: recentPhrases.length,
    };
  }

  function serialize() {
    return {
      version: 2,
      savedAt: Date.now(),
      episodesCast,
      reflectionsCount,
      jinxLedger: {
        totalPlanted: jinxLedger.totalPlanted,
        fulfilled: jinxLedger.fulfilled,
        backfired: jinxLedger.backfired,
        recentBackfires: [...jinxLedger.recentBackfires],
      },
      legendaryMoments: [...legendaryMoments],
      commanderNotes: { ...commanderNotes },
      fanNotes: { ...fanNotes },
      recentPhrases: [...recentPhrases],
    };
  }

  return {
    getMatchMemory,
    plantJinx,
    evaluateJinxOutcomes,
    addCommanderNote,
    addFanNote,
    addLegendaryMoment,
    recordExchange,
    distillMatchEnd,
    reflectOnMatch,
    buildMemoryContext,
    getSnapshot,
    serialize,
  };
}

export function createPersistentAnchorMemoryStore(filePath = null) {
  let initial = null;
  if (filePath && fs.existsSync(filePath)) {
    try {
      initial = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      initial = null;
    }
  }
  const store = createAnchorMemoryStore(initial);
  let saveTimer = null;
  let asyncSaving = false;
  let pendingDirty = false;
  let saveSeq = 0;

  function flushNow() {
    if (!filePath) return false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pendingDirty = false;
    const tmp = `${filePath}.${process.pid}.${++saveSeq}.tmp`;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(store.serialize(), null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
      return true;
    } catch {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      return false;
    }
  }

  async function flushAsync() {
    if (!filePath) return false;
    if (asyncSaving) {
      pendingDirty = true;
      return false;
    }
    asyncSaving = true;
    try {
      do {
        pendingDirty = false;
        const tmp = `${filePath}.${process.pid}.${++saveSeq}.tmp`;
        const payload = JSON.stringify(store.serialize(), null, 2);
        try {
          await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
          await fs.promises.writeFile(tmp, payload, 'utf8');
          await fs.promises.rename(tmp, filePath);
        } catch {
          await fs.promises.unlink(tmp).catch(() => {});
        }
      } while (pendingDirty);
      return true;
    } finally {
      asyncSaving = false;
    }
  }

  function scheduleSave() {
    if (!filePath || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushAsync();
    }, 650);
    saveTimer.unref?.();
  }

  return {
    store,
    filePath,
    scheduleSave,
    flushAsync,
    flushNow,
  };
}
