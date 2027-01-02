import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';

import { createArenaManager } from '../server/arena/arenaManager.mjs';
import { createAgentArenaServer } from '../server/agentServer.mjs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { presetSeats } from '../src/sim/roster.js';
import { getDailyChallenge } from '../src/sim/daily.js';
import { SURVIVAL_DIFF_CONFIG } from '../src/sim/survival.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder } from '../src/sim/replay.js';
import { createReplayController } from '../src/app/replayController.js';
import { createArenaController } from '../src/app/arenaController.js';

function encodeClientWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | payload.length;
    mask.copy(header, 2);
  } else {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
    mask.copy(header, 4);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, masked]);
}

function connectRawWs(port, pathStr) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => {
      sock.write(
        `GET ${pathStr} HTTP/1.1\r\n`
        + `Host: 127.0.0.1:${port}\r\n`
        + 'Upgrade: websocket\r\n'
        + 'Connection: Upgrade\r\n'
        + `Sec-WebSocket-Key: ${key}\r\n`
        + 'Sec-WebSocket-Version: 13\r\n\r\n',
      );
    });
    let upgraded = false;
    let buf = Buffer.alloc(0);
    const messages = [];
    const waiters = [];
    const pumpFrames = () => {
      while (buf.length >= 2) {
        const len7 = buf[1] & 0x7f;
        let offset = 2;
        let len = len7;
        if (len7 === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len7 === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        if (buf.length < offset + len) return;
        const opcode = buf[0] & 0x0f;
        const body = buf.subarray(offset, offset + len);
        buf = buf.subarray(offset + len);
        if (opcode === 1) {
          const parsed = JSON.parse(body.toString('utf8'));
          const w = waiters.shift();
          if (w) w(parsed);
          else messages.push(parsed);
        }
      }
    };
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        upgraded = true;
        buf = buf.subarray(idx + 4);
        resolve({
          sendJson: obj => sock.write(encodeClientWsFrame(JSON.stringify(obj))),
          nextMsg: (timeoutMs = 3000) => {
            if (messages.length) return Promise.resolve(messages.shift());
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS timeout waiting for message')), timeoutMs);
              waiters.push(m => { clearTimeout(t); res(m); });
            });
          },
          close: () => sock.destroy(),
        });
      }
      pumpFrames();
    });
    sock.on('error', reject);
  });
}

test('Phase 18: custom cartridge Arena buildSyncPayload, joinSeat faction, resign & rematch preserve gameId/hash/series', () => {
  const mgr = createArenaManager();
  try {
    // 1) Dune RTS sync payload uses Dune adapter hash, gameId='dune-rts', audience=null
    const duneRoom = mgr.createMatchRoom({ gameId: 'dune-rts', preset: 'human_vs_agent', seed: 10191, stepMode: true });
    const duneSync = mgr.buildSyncPayload(duneRoom.id);
    assert.equal(duneSync.gameId, 'dune-rts');
    assert.equal(duneSync.audience, null);
    assert.equal(duneSync.hash, duneRoom.adapter.computeHash(duneRoom.match.world));

    // joinSeat preserves Dune faction names instead of mapping to 'allied'
    const joinedHark = mgr.joinSeat(duneRoom.id, { side: 'harkonnen', agentName: 'Baron-LLM' });
    assert.equal(joinedHark.faction, 'harkonnen');
    assert.equal(joinedHark.rawFaction, 'harkonnen');

    // Resigning a Dune room increments series score cleanly without crashing on null director/audience
    mgr.controlMatch(duneRoom.id, { action: 'resign', side: 'atreides' });
    assert.equal(duneRoom.status, 'ended');
    assert.equal(duneRoom.match.world.winner, 'harkonnen');
    assert.equal(duneRoom.series.winsByTeam[2], 1);

    // Rematch preserves gameId='dune-rts', series progression, and swaps human/agent seats when swapFactions=true
    const duneRematch = mgr.controlMatch(duneRoom.id, { action: 'rematch', swapFactions: true });
    assert.equal(duneRematch.gameId, 'dune-rts');
    assert.equal(duneRematch.series.gameNo, 2);
    assert.equal(duneRematch.series.winsByTeam[2], 1);
    const atrSeat = duneRematch.seats.find(s => s.side === 'atreides');
    const harSeat = duneRematch.seats.find(s => s.side === 'harkonnen');
    assert.equal(atrSeat.faction, 'atreides');
    assert.equal(harSeat.faction, 'harkonnen');
    assert.equal(atrSeat.controller, 'agent', 'swapFactions should swap controllers across Dune houses');
    assert.equal(harSeat.controller, 'human', 'Human commander should move to Harkonnen on swapped rematch');

    // 2) Star Rift sync payload is 100% hash-locked with local createMatch & rematch keeps gameId='star-rift'
    const riftRoom = mgr.createMatchRoom({ gameId: 'star-rift', preset: 'agent_vs_agent', map: 'standard', seed: 4041, stepMode: true });
    const riftSync = mgr.buildSyncPayload(riftRoom.id);
    assert.equal(riftSync.gameId, 'star-rift');
    const clientRift = createMatch({
      seed: riftSync.config.seed,
      map: riftSync.config.map,
      mode: GAME_MODES[riftSync.config.modeKey],
      seats: riftSync.config.seats,
      fund: riftSync.config.fund,
      graceMul: 1,
      limit: riftSync.config.limit,
      allowMultiHuman: true,
      spectate: true,
    });
    assert.equal(computeWorldHash(clientRift.world), riftSync.hash, 'Star Rift client sync hash must match authoritative server');
    const riftRematch = mgr.controlMatch(riftRoom.id, { action: 'rematch', rotateMap: true });
    assert.equal(riftRematch.gameId, 'star-rift');
    assert.equal(riftRematch.modeKey, 'rift');
    assert.notEqual(riftRematch.map, 'standard', 'rotateMap should rotate Star Rift map');
    assert.equal(riftRematch.series.gameNo, 2);

    // 3) Red Alert Arena room with doctrines stays 100% hash-locked on client sync
    const docRoom = mgr.createMatchRoom({
      preset: 'agent_vs_agent',
      seed: 7777,
      doctrines: { player: 'prism_div', enemy: 'iron_tide' },
      stepMode: true,
    });
    const docSync = mgr.buildSyncPayload(docRoom.id);
    assert.equal(docSync.gameId, 'red-alert');
    const clientDoc = createMatch({
      seed: docSync.config.seed,
      map: docSync.config.map,
      mode: GAME_MODES[docSync.config.modeKey],
      seats: docSync.config.seats,
      fund: docSync.config.fund,
      graceMul: 1,
      limit: docSync.config.limit,
      allowMultiHuman: true,
      spectate: true,
      mutators: docSync.config.mutators || [],
    });
    assert.equal(computeWorldHash(clientDoc.world), docSync.hash, 'Doctrine Arena sync hash must match server');
    assert.equal(clientDoc.world.subFaction.player?.id, 'prism_div');
    assert.equal(clientDoc.world.subFaction.enemy?.id, 'iron_tide');
  } finally {
    mgr.destroyAll();
  }
});

test('Phase 18: live agentServer WebSocket accepts custom cartridge human commands (dune-rts train) and rejects disallowed commands', async () => {
  const srv = createAgentArenaServer({ port: 0, host: '127.0.0.1', silent: true, builtinAnchorEnabled: false });
  const { port } = await srv.start();
  let ws = null;
  try {
    const room = srv.manager.createMatchRoom({ gameId: 'dune-rts', preset: 'human_vs_agent', seed: 10191, stepMode: true });
    ws = await connectRawWs(port, '/ws/arena');
    const welcome = await ws.nextMsg();
    assert.equal(welcome.type, 'arena_welcome');

    ws.sendJson({ type: 'subscribe', matchId: room.id, side: 'atreides', claimHuman: true, name: 'Paul' });
    const sync = await ws.nextMsg();
    assert.equal(sync.type, 'arena_sync');
    assert.equal(sync.gameId, 'dune-rts');
    assert.equal(sync.hash, room.adapter.computeHash(room.match.world));

    const beforeUnits = [...room.match.world.entities.values()].filter(e => e.side === 'atreides' && e.type === 'raider_buggy').length;
    ws.sendJson({ type: 'arena_cmd', cmd: { type: 'train', unitType: 'raider_buggy' } });
    const bundle = await ws.nextMsg();
    assert.equal(bundle.type, 'arena_bundle');
    const afterUnits = [...room.match.world.entities.values()].filter(e => e.side === 'atreides' && e.type === 'raider_buggy').length;
    assert.equal(afterUnits, beforeUnits + 1, 'Dune human WS train command must succeed via cartridge adapter allowlist');

    ws.sendJson({ type: 'arena_cmd', cmd: { type: 'superstrike', x: 10, y: 10 } });
    const errMsg = await ws.nextMsg();
    assert.equal(errMsg.type, 'arena_error');
    assert.match(errMsg.message, /not allowed/i);
  } finally {
    ws?.close();
    await srv.close();
  }
});

test('Phase 18: arenaController rejects incompatible custom cartridge sync (dune-rts) cleanly instead of crashing Red Alert createMatch', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevWs = globalThis.WebSocket;
  let lastWsInstance = null;
  globalThis.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { classList: { toggle() {}, remove() {}, add() {}, contains: () => false } },
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    location: { origin: 'http://127.0.0.1:8090', pathname: '/', search: '', href: 'http://127.0.0.1:8090/' },
  };
  globalThis.WebSocket = class FakeWs {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      lastWsInstance = this;
    }
    send() {}
    close() { this.readyState = 3; }
  };

  try {
    const fatals = [];
    const bindCalls = [];
    const app = {
      game: { isArena: false },
      camera: { x: 48, y: 48, dist: 24, yaw: 0.45 },
      world: null,
      showFatal: msg => fatals.push(msg),
      bindWorldSubsystems: () => bindCalls.push(true),
    };
    const ctrl = createArenaController(app);
    ctrl.joinMatch({ matchId: 'DUNE', seat: 'spectator', baseUrl: 'http://127.0.0.1:8090' });
    assert.equal(ctrl.active, true);
    assert.ok(lastWsInstance);

    lastWsInstance.onmessage?.({
      data: JSON.stringify({
        type: 'arena_sync',
        matchId: 'DUNE',
        gameId: 'dune-rts',
        config: { gameId: 'dune-rts', map: 'arrakis_basin', modeKey: 'spice_skirmish', seed: 10191, seats: [] },
        seats: [],
        tick: 0,
      }),
    });

    assert.equal(ctrl.active, false, 'Incompatible cartridge sync must stop Red Alert Arena controller cleanly');
    assert.equal(bindCalls.length, 0, 'Must never bind Red Alert subsystems for dune-rts sync');
    assert.equal(fatals.length, 1);
    assert.match(fatals[0], /dune-rts/);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.WebSocket = prevWs;
  }
});

test('Phase 18: replayController.startReplay stops active Arena & notifies LAN peer before starting replay', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { classList: { toggle() {}, remove() {}, add() {}, contains: () => false } },
  };
  try {
    const match = createMatch({ seed: 2333, map: 'standard', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
    const rec = attachReplayRecorder(match, { seed: 2333, map: 'standard', modeKey: 'classic' });
    match.tick();
    rec.stop();
    const replay = rec.finalize();

    const calls = [];
    const app = {
      game: { isLan: true, isArena: true, paused: false, selection: new Set() },
      camera: { x: 48, y: 48, dist: 24, yaw: 0.45 },
      world: { winner: null, localSide: 'enemy', messages: [] },
      arena: { stop: () => calls.push('arena.stop') },
      lockstep: { destroy: () => calls.push('lockstep.destroy') },
      lanLobby: {
        client: { sendMatchEnd: early => calls.push(`lan.sendMatchEnd:${early}`) },
        resetMatchFlag: () => calls.push('lanLobby.resetMatchFlag'),
      },
      clearLanPending: () => calls.push('clearLanPending'),
      bindWorldSubsystems: () => calls.push('bindWorldSubsystems'),
    };
    const rc = createReplayController(app);
    const ok = rc.startReplay(replay);
    assert.equal(ok, true);
    assert.deepEqual(calls, [
      'arena.stop',
      'lan.sendMatchEnd:true',
      'lockstep.destroy',
      'clearLanPending',
      'lanLobby.resetMatchFlag',
      'bindWorldSubsystems',
    ]);
    assert.ok(app.replayPlayer, 'Replay player should be active after tearing down Arena & LAN');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Phase 18: snapshot round-trip preserves Survival difficulty/diffCfg, Daily Challenge normal scaling & legacy fast modeKey', () => {
  // 1) Hard Survival reload preserves difficulty='hard' & diffCfg
  const hardSeats = presetSeats(2, false, 'hard', false);
  const hardMatch = createMatch({ seed: 5511, map: 'standard', mode: GAME_MODES.survival, seats: hardSeats, fund: 6000 });
  assert.equal(hardMatch.survival.difficulty, 'hard');
  const hardSnap = serializeMatch(hardMatch);
  assert.equal(hardSnap.survival.difficulty, 'hard');
  // Simulate legacy/mutated enemy seat where only snap.survival.difficulty carries the difficulty
  hardSnap.seats[1].difficulty = 'easy';
  const hardRestored = deserializeMatch(hardSnap);
  assert.equal(hardRestored.match.survival.difficulty, 'hard');
  assert.deepEqual(hardRestored.match.survival.diffCfg, SURVIVAL_DIFF_CONFIG.hard);

  // 2) Daily Challenge reload forces SurvivalDirector difficulty='normal' & preserves world.dailyChallenge
  const daily = getDailyChallenge('2027-01-02');
  const dailySeats = presetSeats(2, false, 'hard', false);
  const dailyMatch = createMatch({
    seed: daily.seed,
    map: daily.map,
    mode: GAME_MODES.survival,
    seats: dailySeats,
    fund: 6000,
    dailyChallenge: daily,
  });
  assert.equal(dailyMatch.survival.difficulty, 'normal');
  const dailySnap = serializeMatch(dailyMatch);
  const dailyRestored = deserializeMatch(dailySnap);
  assert.equal(dailyRestored.match.world.dailyChallenge.dateKey, daily.dateKey);
  assert.equal(dailyRestored.match.survival.difficulty, 'normal');
  assert.deepEqual(dailyRestored.match.survival.diffCfg, SURVIVAL_DIFF_CONFIG.normal);

  // 3) Legacy 'fast' modeKey snapshot resolves cleanly to 'blitz'
  const blitzMatch = createMatch({ seed: 3030, map: 'standard', mode: GAME_MODES.blitz, seats: presetSeats(2, false, 'normal', false) });
  const legacySnap = serializeMatch(blitzMatch);
  legacySnap.modeKey = 'fast';
  const legacyRestored = deserializeMatch(legacySnap);
  assert.equal(legacyRestored.match.world.modeKey, 'blitz');
  assert.equal(legacyRestored.match.world.mode, GAME_MODES.blitz);
});
