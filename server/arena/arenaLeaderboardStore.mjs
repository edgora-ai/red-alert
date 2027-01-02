// Persistent Season ELO, Head-to-Head Rivalries & All-Time MVP Hall of Fame (`data/arena-leaderboard.json`)
// Server-side telemetry & cross-match narrative store (NEVER touches deterministic src/sim/ state).

import fs from 'node:fs';
import path from 'node:path';
import { UNITS } from '../../src/config.js';

const BASE_ELO = 1500;
const MAX_COMMANDERS = 256;
const MAX_RIVALRIES = 256;
const MAX_HALL_OF_FAME = 8;
const MAX_RECENT_MATCHES = 16;

const GENERIC_NAMES = new Set([
  '', 'external agent', 'waiting for agent', 'waiting for agent...', 'waiting for agent…',
  'blue agent', 'red agent', 'green agent', 'gold agent',
  'blue agent (open)', 'red agent (open)', 'built-in ai', 'human commander',
]);

export function sanitizeCommanderName(raw, fallback = 'Commander') {
  const clean = String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>"'&]/g, '')
    .trim()
    .slice(0, 28);
  return clean || fallback;
}

export function commanderKey(name) {
  return sanitizeCommanderName(name, 'commander').toLowerCase().replace(/\s+/g, ' ');
}

function isTrackableCommanderName(name) {
  const k = commanderKey(name);
  return !!k && !GENERIC_NAMES.has(k) && !k.endsWith('(open)');
}

function pairKey(keyA, keyB) {
  return keyA <= keyB ? `${keyA}::${keyB}` : `${keyB}::${keyA}`;
}

function expectedScore(eloA, eloB) {
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

function createEmptyCommander(key, name, now = 0) {
  return {
    key,
    name: sanitizeCommanderName(name, 'Commander'),
    elo: BASE_ELO,
    peakElo: BASE_ELO,
    wins: 0,
    losses: 0,
    draws: 0,
    streak: 0,
    bestStreak: 0,
    totalKills: 0,
    totalGames: 0,
    byMap: Object.create(null),
    byDoctrine: Object.create(null),
    lastPlayedAt: now,
  };
}

function clonePlainDict(obj) {
  const out = Object.create(null);
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (v && typeof v === 'object') {
        out[k] = { wins: Number(v.wins) || 0, losses: Number(v.losses) || 0, draws: Number(v.draws) || 0 };
      }
    }
  }
  return out;
}

export function createLeaderboardStore(initial = null) {
  const commanders = new Map();
  const headToHead = new Map();
  const hallOfFame = [];
  const recentMatches = [];
  let totalMatches = 0;

  function hydrate(data) {
    commanders.clear();
    headToHead.clear();
    hallOfFame.length = 0;
    recentMatches.length = 0;
    totalMatches = Number(data?.totalMatches) || 0;

    if (Array.isArray(data?.commanders)) {
      for (const raw of data.commanders) {
        if (!raw || !raw.name) continue;
        const k = commanderKey(raw.name);
        if (!k) continue;
        const base = createEmptyCommander(k, raw.name, Number(raw.lastPlayedAt) || 0);
        commanders.set(k, {
          ...base,
          elo: Math.max(800, Math.min(3200, Math.round(Number(raw.elo) || BASE_ELO))),
          peakElo: Math.max(800, Math.min(3200, Math.round(Number(raw.peakElo) || Number(raw.elo) || BASE_ELO))),
          wins: Math.max(0, Math.round(Number(raw.wins) || 0)),
          losses: Math.max(0, Math.round(Number(raw.losses) || 0)),
          draws: Math.max(0, Math.round(Number(raw.draws) || 0)),
          streak: Math.round(Number(raw.streak) || 0),
          bestStreak: Math.max(0, Math.round(Number(raw.bestStreak) || 0)),
          totalKills: Math.max(0, Math.round(Number(raw.totalKills) || 0)),
          totalGames: Math.max(0, Math.round(Number(raw.totalGames) || 0)),
          byMap: clonePlainDict(raw.byMap),
          byDoctrine: clonePlainDict(raw.byDoctrine),
          lastPlayedAt: Number(raw.lastPlayedAt) || 0,
        });
      }
    }
    if (Array.isArray(data?.headToHead)) {
      for (const r of data.headToHead) {
        if (!r?.a || !r?.b) continue;
        const ka = commanderKey(r.a), kb = commanderKey(r.b);
        if (!ka || !kb || ka === kb) continue;
        const pk = pairKey(ka, kb);
        headToHead.set(pk, {
          key: pk,
          keyA: ka <= kb ? ka : kb,
          keyB: ka <= kb ? kb : ka,
          a: sanitizeCommanderName(ka <= kb ? r.a : r.b),
          b: sanitizeCommanderName(ka <= kb ? r.b : r.a),
          winsA: Math.max(0, Math.round(Number(ka <= kb ? r.winsA : r.winsB) || 0)),
          winsB: Math.max(0, Math.round(Number(ka <= kb ? r.winsB : r.winsA) || 0)),
          draws: Math.max(0, Math.round(Number(r.draws) || 0)),
          lastWinner: r.lastWinner ? sanitizeCommanderName(r.lastWinner) : null,
          lastMap: String(r.lastMap || 'standard').slice(0, 24),
          lastAt: Number(r.lastAt) || 0,
        });
      }
    }
    if (Array.isArray(data?.hallOfFame)) {
      for (const h of data.hallOfFame.slice(0, MAX_HALL_OF_FAME)) {
        if (!h || !h.unitType) continue;
        hallOfFame.push({
          unitType: String(h.unitType).slice(0, 24),
          nameZh: sanitizeCommanderName(h.nameZh || h.unitType, 32),
          nameEn: sanitizeCommanderName(h.nameEn || h.unitType, 36),
          kills: Math.max(0, Math.round(Number(h.kills) || 0)),
          commander: sanitizeCommanderName(h.commander || 'Commander'),
          viewerName: h.viewerName ? sanitizeCommanderName(h.viewerName, 24) : null,
          map: String(h.map || 'standard').slice(0, 24),
          durationSec: Math.max(0, Math.round(Number(h.durationSec) || 0)),
          recordedAt: Number(h.recordedAt) || 0,
        });
      }
    }
    if (Array.isArray(data?.recentMatches)) {
      for (const m of data.recentMatches.slice(-MAX_RECENT_MATCHES)) {
        if (m && m.matchId) recentMatches.push(m);
      }
    }
  }

  if (initial) hydrate(initial);

  function ensureCommander(name, now = Date.now()) {
    const clean = sanitizeCommanderName(name, 'Commander');
    const k = commanderKey(clean);
    let rec = commanders.get(k);
    if (!rec) {
      if (commanders.size >= MAX_COMMANDERS) {
        let victimKey = null, oldest = Infinity;
        for (const [ck, c] of commanders) {
          if ((c.lastPlayedAt || 0) < oldest) { oldest = c.lastPlayedAt || 0; victimKey = ck; }
        }
        if (victimKey) commanders.delete(victimKey);
      }
      rec = createEmptyCommander(k, clean, now);
      commanders.set(k, rec);
    } else {
      rec.name = clean;
    }
    return rec;
  }

  function getStandings(limit = 16) {
    return [...commanders.values()]
      .sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins) || (b.totalKills - a.totalKills) || a.key.localeCompare(b.key))
      .slice(0, limit)
      .map((c, idx) => ({
        rank: idx + 1,
        name: c.name,
        elo: c.elo,
        peakElo: c.peakElo,
        wins: c.wins,
        losses: c.losses,
        draws: c.draws,
        totalGames: c.totalGames,
        winRate: c.totalGames ? Math.round((c.wins / c.totalGames) * 100) : 0,
        streak: c.streak,
        bestStreak: c.bestStreak,
        totalKills: c.totalKills,
        lastPlayedAt: c.lastPlayedAt,
      }));
  }

  function rankOf(name) {
    const k = commanderKey(name);
    const ranked = [...commanders.values()]
      .sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins) || a.key.localeCompare(b.key));
    const idx = ranked.findIndex(c => c.key === k);
    return idx >= 0 ? idx + 1 : null;
  }

  function getHeadToHead(nameA, nameB) {
    const ka = commanderKey(nameA);
    const kb = commanderKey(nameB);
    if (!ka || !kb || ka === kb) return null;
    const rec = headToHead.get(pairKey(ka, kb));
    if (!rec) return null;
    const aFirst = rec.keyA === ka;
    return {
      leftName: sanitizeCommanderName(nameA),
      rightName: sanitizeCommanderName(nameB),
      leftWins: aFirst ? rec.winsA : rec.winsB,
      rightWins: aFirst ? rec.winsB : rec.winsA,
      draws: rec.draws,
      total: rec.winsA + rec.winsB + rec.draws,
      lastWinner: rec.lastWinner,
      lastMap: rec.lastMap,
    };
  }

  function buildMatchPreview(seatMeta = []) {
    const seats = (seatMeta || []).map(s => {
      const displayName = sanitizeCommanderName(s.agentName || s.side, s.side);
      const rec = commanders.get(commanderKey(displayName));
      return {
        side: s.side,
        name: displayName,
        team: s.team ?? (s.faction === 'enemy' ? 2 : 1),
        elo: rec?.elo ?? BASE_ELO,
        wins: rec?.wins ?? 0,
        losses: rec?.losses ?? 0,
        draws: rec?.draws ?? 0,
        streak: rec?.streak ?? 0,
        rank: rec ? rankOf(displayName) : null,
      };
    });
    const left = seats[0] || null;
    const right = seats.find(s => left && s.team !== left.team) || seats[1] || null;
    const rivalry = left && right
      ? {
          leftSide: left.side,
          rightSide: right.side,
          leftName: left.name,
          rightName: right.name,
          leftElo: left.elo,
          rightElo: right.elo,
          leftRecord: `${left.wins}W-${left.losses}L`,
          rightRecord: `${right.wins}W-${right.losses}L`,
          leftStreak: left.streak,
          rightStreak: right.streak,
          h2h: getHeadToHead(left.name, right.name) || {
            leftName: left.name,
            rightName: right.name,
            leftWins: 0,
            rightWins: 0,
            draws: 0,
            total: 0,
          },
        }
      : null;

    return {
      seats,
      rivalry,
      topStandings: getStandings(3),
    };
  }

  function recordMatchResult({
    matchId = '',
    map = 'standard',
    modeKey = 'classic',
    durationSec = 0,
    winner = null,
    seats = [], // [{ side, name, team, doctrine, won, draw, kills }]
    mvp = null, // { unitType, nameZh, nameEn, kills, side, commander, viewerName }
    topHighlight = null,
    now = Date.now(),
  } = {}) {
    if (!winner || !Array.isArray(seats) || seats.length < 2) return null;
    totalMatches++;

    const participants = seats.map(s => {
      const displayName = sanitizeCommanderName(
        isTrackableCommanderName(s.name) ? s.name : (s.side === 'enemy' ? 'Red Commander' : s.side === 'player' ? 'Blue Commander' : `Commander ${s.side}`),
        s.side,
      );
      const rec = ensureCommander(displayName, now);
      return { ...s, displayName, rec, beforeElo: rec.elo };
    });

    const isDraw = winner === 'draw';
    const kFactor = participants.length <= 2 ? 32 : 24;
    const deltas = [];

    for (const p of participants) {
      const opponents = participants.filter(o => o.side !== p.side && o.team !== p.team);
      let delta = 0;
      if (opponents.length) {
        let sumDelta = 0;
        for (const opp of opponents) {
          const exp = expectedScore(p.beforeElo, opp.beforeElo);
          const actual = isDraw ? 0.5 : (p.won ? 1 : 0);
          sumDelta += kFactor * (actual - exp);
        }
        delta = Math.round(sumDelta / opponents.length);
        if (!isDraw && p.won && delta < 4) delta = 4;
        if (!isDraw && !p.won && delta > -4) delta = -4;
      }
      const afterElo = Math.max(800, Math.min(3200, p.beforeElo + delta));
      p.rec.elo = afterElo;
      p.rec.peakElo = Math.max(p.rec.peakElo, afterElo);
      p.rec.totalGames += 1;
      p.rec.totalKills += Math.max(0, Math.round(Number(p.kills) || 0));
      p.rec.lastPlayedAt = now;

      if (isDraw) {
        p.rec.draws += 1;
        p.rec.streak = 0;
      } else if (p.won) {
        p.rec.wins += 1;
        p.rec.streak = p.rec.streak > 0 ? p.rec.streak + 1 : 1;
        p.rec.bestStreak = Math.max(p.rec.bestStreak, p.rec.streak);
      } else {
        p.rec.losses += 1;
        p.rec.streak = p.rec.streak < 0 ? p.rec.streak - 1 : -1;
      }

      const mapKey = String(map || 'standard').slice(0, 24);
      if (mapKey && mapKey !== '__proto__' && mapKey !== 'constructor') {
        const ms = (p.rec.byMap[mapKey] ||= { wins: 0, losses: 0, draws: 0 });
        if (isDraw) ms.draws++;
        else if (p.won) ms.wins++;
        else ms.losses++;
      }
      const docKey = p.doctrine ? String(p.doctrine).slice(0, 24) : '';
      if (docKey && docKey !== '__proto__' && docKey !== 'constructor') {
        const ds = (p.rec.byDoctrine[docKey] ||= { wins: 0, losses: 0, draws: 0 });
        if (isDraw) ds.draws++;
        else if (p.won) ds.wins++;
        else ds.losses++;
      }

      deltas.push({
        side: p.side,
        name: p.rec.name,
        before: p.beforeElo,
        after: afterElo,
        delta: afterElo - p.beforeElo,
        won: !!p.won,
        draw: isDraw,
        streak: p.rec.streak,
      });
    }

    // Update head-to-head rivalry between the primary opposing pair
    const left = participants[0];
    const right = participants.find(p => p.team !== left.team) || participants[1];
    let rivalryAfter = null;
    if (left && right && left.rec.key !== right.rec.key) {
      const pk = pairKey(left.rec.key, right.rec.key);
      let h2h = headToHead.get(pk);
      if (!h2h) {
        if (headToHead.size >= MAX_RIVALRIES) {
          headToHead.delete(headToHead.keys().next().value);
        }
        const leftIsA = left.rec.key <= right.rec.key;
        h2h = {
          key: pk,
          keyA: leftIsA ? left.rec.key : right.rec.key,
          keyB: leftIsA ? right.rec.key : left.rec.key,
          a: leftIsA ? left.rec.name : right.rec.name,
          b: leftIsA ? right.rec.name : left.rec.name,
          winsA: 0,
          winsB: 0,
          draws: 0,
          lastWinner: null,
          lastMap: map,
          lastAt: now,
        };
        headToHead.set(pk, h2h);
      }
      if (isDraw) {
        h2h.draws++;
        h2h.lastWinner = null;
      } else if (left.won) {
        if (h2h.keyA === left.rec.key) h2h.winsA++;
        else h2h.winsB++;
        h2h.lastWinner = left.rec.name;
      } else if (right.won) {
        if (h2h.keyA === right.rec.key) h2h.winsA++;
        else h2h.winsB++;
        h2h.lastWinner = right.rec.name;
      }
      h2h.lastMap = map;
      h2h.lastAt = now;
      rivalryAfter = getHeadToHead(left.rec.name, right.rec.name);
    }

    // Update All-Time MVP Hall of Fame
    let newHallOfFameRecord = false;
    if (mvp && (mvp.kills || 0) >= 3) {
      const mvpEntry = {
        unitType: String(mvp.unitType || 'unit').slice(0, 24),
        nameZh: sanitizeCommanderName(mvp.nameZh || UNITS[mvp.unitType]?.name || mvp.unitType, 32),
        nameEn: sanitizeCommanderName(mvp.nameEn || String(mvp.unitType || 'unit').toUpperCase(), 36),
        kills: Math.round(Number(mvp.kills) || 0),
        commander: sanitizeCommanderName(mvp.commander || 'Commander'),
        viewerName: mvp.viewerName ? sanitizeCommanderName(mvp.viewerName, 24) : null,
        map: String(map || 'standard').slice(0, 24),
        durationSec: Math.round(Number(durationSec) || 0),
        recordedAt: now,
      };
      const prevTop = hallOfFame[0]?.kills || 0;
      hallOfFame.push(mvpEntry);
      hallOfFame.sort((a, b) => (b.kills - a.kills) || (b.recordedAt - a.recordedAt));
      if (hallOfFame.length > MAX_HALL_OF_FAME) hallOfFame.length = MAX_HALL_OF_FAME;
      newHallOfFameRecord = mvpEntry.kills > prevTop;
    }

    // Append rank onto deltas after updates
    for (const d of deltas) d.rank = rankOf(d.name);

    const winnerNames = participants.filter(p => p.won).map(p => p.rec.name);
    recentMatches.push({
      matchId: String(matchId || '').slice(0, 16),
      map,
      modeKey,
      durationSec: Math.round(Number(durationSec) || 0),
      winner: isDraw ? 'draw' : (winnerNames.join(' + ') || String(winner)),
      deltas: deltas.map(d => ({ name: d.name, before: d.before, after: d.after, delta: d.delta, won: d.won })),
      topHighlight: topHighlight ? { titleZh: topHighlight.titleZh, titleEn: topHighlight.titleEn, clock: topHighlight.clock } : null,
      endedAt: now,
    });
    if (recentMatches.length > MAX_RECENT_MATCHES) {
      recentMatches.splice(0, recentMatches.length - MAX_RECENT_MATCHES);
    }

    return {
      deltas,
      rivalryAfter,
      newHallOfFameRecord,
      topStandings: getStandings(3),
    };
  }

  function getLeaderboard({ limit = 16 } = {}) {
    const rivalries = [...headToHead.values()]
      .sort((a, b) => ((b.winsA + b.winsB + b.draws) - (a.winsA + a.winsB + a.draws)) || (b.lastAt - a.lastAt))
      .slice(0, 10)
      .map(r => ({
        a: r.a,
        b: r.b,
        winsA: r.winsA,
        winsB: r.winsB,
        draws: r.draws,
        total: r.winsA + r.winsB + r.draws,
        lastWinner: r.lastWinner,
        lastMap: r.lastMap,
      }));
    return {
      totalMatches,
      standings: getStandings(limit),
      rivalries,
      hallOfFame: [...hallOfFame],
      recentMatches: [...recentMatches].reverse(),
    };
  }

  function serialize() {
    return {
      version: 1,
      savedAt: Date.now(),
      totalMatches,
      commanders: [...commanders.values()].map(c => ({
        ...c,
        byMap: { ...c.byMap },
        byDoctrine: { ...c.byDoctrine },
      })),
      headToHead: [...headToHead.values()],
      hallOfFame: [...hallOfFame],
      recentMatches: [...recentMatches],
    };
  }

  return {
    ensureCommander,
    getStandings,
    getHeadToHead,
    buildMatchPreview,
    recordMatchResult,
    getLeaderboard,
    serialize,
  };
}

export function createPersistentLeaderboardStore(filePath = null) {
  let initial = null;
  if (filePath && fs.existsSync(filePath)) {
    try {
      initial = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      initial = null;
    }
  }
  const store = createLeaderboardStore(initial);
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
    }, 600);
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
