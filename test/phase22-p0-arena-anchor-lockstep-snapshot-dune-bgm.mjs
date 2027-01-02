import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { createArenaManager } from '../server/arena/arenaManager.mjs';
import { createAgentArenaServer } from '../server/agentServer.mjs';
import { createBuiltinAnchorAgent } from '../server/anchor/anchorAgent.mjs';
import { createPersistentAnchorMemoryStore } from '../server/anchor/anchorMemoryStore.mjs';
import { STAR_RIFT_ARENA_ADAPTER } from '../games/star-rift/cartridge.js';
import { DUNE_ARENA_ADAPTER } from '../games/dune-rts/cartridge.js';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { Commander } from '../src/sim/ai.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { presetSeats } from '../src/sim/roster.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { step16 } from '../src/audio/audioSynth.js';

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
        + `Upgrade: websocket\r\n`
        + `Connection: Upgrade\r\n`
        + `Sec-WebSocket-Key: ${key}\r\n`
        + `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let upgraded = false;
    let buf = Buffer.alloc(0);
    const messages = [];
    const waiters = [];
    const deliver = msg => {
      if (waiters.length) waiters.shift()(msg);
      else messages.push(msg);
    };
    const parseFrames = () => {
      while (buf.length >= 2) {
        const len0 = buf[1] & 0x7f;
        let offset = 2;
        let plen = len0;
        if (len0 === 126) {
          if (buf.length < 4) return;
          plen = buf.readUInt16BE(2);
          offset = 4;
        } else if (len0 === 127) {
          if (buf.length < 10) return;
          plen = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        if (buf.length < offset + plen) return;
        const payload = buf.subarray(offset, offset + plen);
        const opcode = buf[0] & 0x0f;
        buf = buf.subarray(offset + plen);
        if (opcode === 0x1) {
          try { deliver(JSON.parse(payload.toString('utf8'))); } catch { /* ignore */ }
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
          sock,
          send(obj) { sock.write(encodeClientWsFrame(JSON.stringify(obj))); },
          nextMsg(timeoutMs = 2000) {
            if (messages.length) return Promise.resolve(messages.shift());
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
              waiters.push(m => { clearTimeout(t); res(m); });
            });
          },
          close() { try { sock.destroy(); } catch { /* ignore */ } },
        });
      }
      parseFrames();
    });
    sock.on('error', reject);
  });
}

test('Phase 22 P0-1: Star Rift Arena observe() handles pendingModule object, DemoBot drafts modules, non-hero commands & resign stay in commandLog', () => {
  const mgr = createArenaManager();
  const room = mgr.createMatchRoom({
    gameId: 'star-rift',
    preset: 'agent_vs_agent',
    seed: 4041,
    stepMode: true,
    autoStart: false,
  });

  try {
    // 1. Advance until checkModuleOffers populates pendingModule.player = { tier, choices, catchup }
    // Note: controlMatch('step') caps single step size, so step in chunks up to 2000 ticks
    for (let s = 0; s < 4; s++) {
      mgr.controlMatch(room.id, { action: 'step', ticks: 500 });
    }
    const pendingObj = room.match.world.rift.pendingModule?.player;
    assert.ok(pendingObj && Array.isArray(pendingObj.choices) && pendingObj.choices.length > 0,
      'pendingModule.player should be populated as { tier, choices, catchup }');

    // observe() must not throw TypeError: r.pendingModule[side] is not iterable
    const obs = mgr.observe(room.id, { side: 'player' });
    assert.deepEqual(obs.starRift.pendingModules, pendingObj.choices,
      'observeStarRiftWorld should return pendingModule.choices array');

    // DemoBot plan must draft a module from pendingModule.choices
    const plan = STAR_RIFT_ARENA_ADAPTER.createDemoBotPlan(room.match.world, 'player');
    assert.ok(plan.actions.some(a => a.type === 'pickModule' && a.id === pendingObj.choices[0]),
      'Star Rift DemoBot should draft from pendingModule.choices');

    // 2. Non-hero command propagation to commandLog + mirror hash parity
    const mirror = STAR_RIFT_ARENA_ADAPTER.createArenaMatch({ seed: 4041, preset: 'agent_vs_agent' });
    for (let i = 0; i < room.match.world.tickCount; i++) {
      mirror.world.tick();
    }
    const actRes = mgr.submitActions(room.id, {
      side: 'player',
      actions: [{ type: 'attackmove', ids: 'combat', x: 48, y: 48 }],
    });
    assert.equal(actRes.appliedCount, 1, 'non-hero attackmove should apply');
    assert.ok(room.commandLog.length >= 1, 'non-hero Star Rift command must be recorded in commandLog');

    for (const entry of room.commandLog) {
      mirror.world.issueCommand(entry.side, entry.cmd);
    }
    mgr.controlMatch(room.id, { action: 'step', ticks: 20 });
    for (let i = 0; i < 20; i++) mirror.world.tick();
    assert.equal(computeWorldHash(room.match.world), computeWorldHash(mirror.world),
      'Replaying commandLog on Star Rift mirror must stay bit-exact hash locked');

    // 3. controlMatch resign on custom cartridge must log resign command and end match
    const beforeLogLen = room.commandLog.length;
    const summary = mgr.controlMatch(room.id, { action: 'resign', side: 'enemy' });
    assert.equal(summary.winner, 'player');
    assert.equal(summary.status, 'ended');
    assert.equal(room.commandLog.length, beforeLogLen + 1, 'custom cartridge resign must append to commandLog');
    assert.equal(room.commandLog[room.commandLog.length - 1].cmd.type, 'resign');
  } finally {
    mgr.controlMatch(room.id, { action: 'delete' });
  }
});

test('Phase 22 P0-2: Built-in Anchor Agent does not microtask-spin when a real-time dune-rts match is active', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p22-anchor-'));
  const memPath = path.join(tmpDir, 'anchor-memory.json');
  const mgr = createArenaManager();
  const memStore = createPersistentAnchorMemoryStore(memPath);
  let waitCalls = 0;
  const origWait = mgr.waitForAnchorBeat;
  const wrappedMgr = {
    ...mgr,
    waitForAnchorBeat: async (...args) => {
      waitCalls++;
      return origWait(...args);
    },
  };
  const anchor = createBuiltinAnchorAgent({
    manager: wrappedMgr,
    memoryStore: memStore.store,
    enabled: true,
    onLog: () => {},
  });

  const duneRoom = mgr.createMatchRoom({
    gameId: 'dune-rts',
    preset: 'agent_vs_agent',
    seed: 10191,
    stepMode: false,
    autoStart: true,
  });

  try {
    assert.equal(mgr.getActiveLiveRoom({ broadcastOnly: true }), null,
      'getActiveLiveRoom({ broadcastOnly: true }) must skip custom cartridge rooms without director/audience');
    assert.equal(mgr.getActiveLiveRoom()?.id, duneRoom.id,
      'default getActiveLiveRoom() still sees newest running room');

    anchor.start();
    // If microtask spin occurred, this macrotask timer would never fire!
    const timerFired = await new Promise(resolve => {
      const t = setTimeout(() => resolve(true), 80);
      t.unref?.();
    });
    assert.equal(timerFired, true, 'Event loop macrotask timers must remain responsive');
    assert.equal(waitCalls, 0, 'Anchor must not spin waitForAnchorBeat on non-broadcast rooms');
  } finally {
    anchor.stop();
    try { mgr.controlMatch(duneRoom.id, { action: 'delete' }); } catch { /* ignore */ }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 22 P0-3: POST /wait enforces authz & FoW seat-token isolation and /ws/arena honors ARENA_REQUIRE_TOKEN=1', async () => {
  const prevReqToken = process.env.ARENA_REQUIRE_TOKEN;
  process.env.ARENA_REQUIRE_TOKEN = '1';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p22-auth-'));
  const srv = createAgentArenaServer({
    port: 0,
    host: '127.0.0.1',
    silent: true,
    bridgeToken: 'TOP_SECRET_22',
    autoChannel: false,
    builtinAnchorEnabled: false,
    ttsEnabled: false,
    viewerStorePath: path.join(tmpDir, 'viewers.json'),
    leaderboardStorePath: path.join(tmpDir, 'leaderboard.json'),
    anchorMemoryPath: path.join(tmpDir, 'anchor.json'),
  });

  try {
    await srv.start();
    const { port } = srv.server.address();
    const base = `http://127.0.0.1:${port}`;
    const adminHdr = { 'Content-Type': 'application/json', Authorization: 'Bearer TOP_SECRET_22' };

    const createRes = await fetch(`${base}/api/arena/matches`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ preset: 'agent_vs_agent', seed: 2201, stepMode: false, autoStart: true }),
    });
    assert.equal(createRes.status, 201);
    const match = await createRes.json();

    const pJoin = await (await fetch(`${base}/api/arena/matches/${match.id}/join`, {
      method: 'POST', headers: adminHdr, body: JSON.stringify({ side: 'player', agentName: 'Alpha' }),
    })).json();
    const eJoin = await (await fetch(`${base}/api/arena/matches/${match.id}/join`, {
      method: 'POST', headers: adminHdr, body: JSON.stringify({ side: 'enemy', agentName: 'Omega' }),
    })).json();

    // 1. Unauthenticated POST /wait on running match must return 401
    const unauthWait = await fetch(`${base}/api/arena/matches/${match.id}/wait`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ side: 'player', seconds: 0.15 }),
    });
    assert.equal(unauthWait.status, 401, 'Unauthenticated POST /wait must be rejected with 401');

    // 2. Enemy seat token attempting POST /wait on player's side must be rejected (401/403)
    const crossWait = await fetch(`${base}/api/arena/matches/${match.id}/wait`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ side: 'player', token: eJoin.token, seconds: 0.15 }),
    });
    assert.ok(crossWait.status === 401 || crossWait.status === 403,
      `Enemy token observing player via POST /wait must fail, got ${crossWait.status}`);

    // 3. Player's own seat token succeeds with player's FoW view
    const ownWait = await fetch(`${base}/api/arena/matches/${match.id}/wait`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ side: 'player', token: pJoin.token, seconds: 0.15 }),
    });
    assert.equal(ownWait.status, 200);
    const ownObs = await ownWait.json();
    assert.equal(ownObs.side, 'player');

    // 4. Bridge admin token also succeeds on POST /wait
    const adminWait = await fetch(`${base}/api/arena/matches/${match.id}/wait`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ side: 'player', seconds: 0.15 }),
    });
    assert.equal(adminWait.status, 200);

    // 5. Unauthenticated loopback WS upgrade with ARENA_REQUIRE_TOKEN=1 must NOT be allowed to write/delete
    const ws = await connectRawWs(port, '/ws/arena');
    try {
      const welcome = await ws.nextMsg();
      assert.equal(welcome.type, 'arena_welcome');
      ws.send({ type: 'subscribe', matchId: match.id });
      let syncMsg = await ws.nextMsg();
      while (syncMsg.type === 'arena_bundle') syncMsg = await ws.nextMsg();
      assert.equal(syncMsg.type, 'arena_sync');

      ws.send({ type: 'arena_control', action: 'delete', isAdmin: true });
      let errMsg = await ws.nextMsg();
      while (errMsg.type === 'arena_bundle') errMsg = await ws.nextMsg();
      assert.equal(errMsg.type, 'arena_error');
      assert.equal(errMsg.code, 'UNAUTHORIZED', 'WS write must be rejected when ARENA_REQUIRE_TOKEN=1 without token');

      // Match must still exist!
      const stillThere = await fetch(`${base}/api/arena/matches/${match.id}`);
      assert.equal(stillThere.status, 200, 'Match must survive unauthorized WS delete attempt');
    } finally {
      ws.close();
    }
  } finally {
    if (prevReqToken === undefined) delete process.env.ARENA_REQUIRE_TOKEN;
    else process.env.ARENA_REQUIRE_TOKEN = prevReqToken;
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 22 P0-4: Lockstep determinism — localSide-scoped UI alerts do not diverge Commander.defendBase()', () => {
  const seats = presetSeats(2, false, 'normal', false);
  const mA = createMatch({ seed: 2204, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'player' });
  const mB = createMatch({ seed: 2204, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'enemy' });

  // Both peers have an AI commander on 'player' (as happens after lockstep disconnect takeover)
  const cmdA = new Commander(mA.world, 'player', 'normal');
  const cmdB = new Commander(mB.world, 'player', 'normal');
  // Spawn an idle defender unit near player's hub on both peers
  const hubA = mA.world.buildingsOf('player')[0];
  const hubB = mB.world.buildingsOf('player')[0];
  mA.world.addUnit('player', 'cheetah', hubA.x + 3, hubA.y);
  mB.world.addUnit('player', 'cheetah', hubB.x + 3, hubB.y);

  // Inject a client-perspective UI alert on Peer A ONLY (simulating powers.js/teamplay.js localSide alert)
  mA.world.alerts.push({ x: hubA.x + 6, y: hubA.y, ttl: 95, max: 95, side: 'player' });

  for (let t = 0; t < 30; t++) {
    cmdA.tick();
    cmdB.tick();
    mA.world.tick();
    mB.world.tick();
  }
  assert.equal(computeWorldHash(mA.world), computeWorldHash(mB.world),
    'Client-local UI alerts must not trigger Commander.defendBase() or diverge lockstep hashes');

  // Verify canonical kind:'damage' alert DOES still trigger Commander.defendBase()
  const defender = mA.world.unitsOf('player').find(u => u.type === 'cheetah');
  defender.order = null;
  cmdA.defendCd = 0;
  mA.world.alerts.push({ x: hubA.x + 6, y: hubA.y, ttl: 75, max: 75, side: 'player', kind: 'damage' });
  cmdA.defendBase();
  assert.equal(defender.order?.type, 'attackmove',
    'Canonical damage alerts (kind: "damage") must still scramble base defenders');
});

test('Phase 22 P0-5: Snapshot save/restore preserves non-slot-0 humanSide, factions, AI commanders & multi-human seats', () => {
  const seats = presetSeats(2, false, 'normal', false);
  const match = createMatch({ seed: 2205, map: 'standard', mode: GAME_MODES.classic, seats });
  const rec = attachReplayRecorder(match, {
    seed: 2205, map: 'standard', modeKey: 'classic', seats, fund: 5000, graceMul: 1, limit: 0,
  });
  for (let t = 0; t < 20; t++) match.world.tick();
  const data = rec.finalize();

  const rp = createReplayPlayer(data);
  for (let t = 0; t < 10; t++) rp.step();
  const taken = rp.takeCommand('enemy');
  assert.equal(taken.world.humanSide, 'enemy');
  assert.equal(taken.world.sides.player.faction, 'player');
  assert.equal(taken.world.sides.enemy.faction, 'enemy');
  // Place factories for both sides so we can directly verify faction-exclusive unit production
  const pYard = taken.world.buildingsOf('player')[0];
  const eYard = taken.world.buildingsOf('enemy')[0];
  taken.world.addBuilding('player', 'factory', Math.min(88, pYard.tx + 4), pYard.ty);
  taken.world.addBuilding('enemy', 'factory', Math.max(2, eYard.tx - 4), eYard.ty);

  const snap = serializeMatch(taken.match, null, { label: 'takeover-enemy' });
  const restored = deserializeMatch(snap);
  assert.ok(restored, 'deserializeMatch should succeed after replay takeCommand("enemy")');

  const w2 = restored.match.world;
  assert.equal(w2.humanSide, 'enemy', 'humanSide must remain "enemy" after reload');
  assert.equal(w2.sides.player.faction, 'player', 'Blue side faction must not invert');
  assert.equal(w2.sides.enemy.faction, 'enemy', 'Red side faction must not invert');
  assert.equal(w2.sides.player.role, 'ai');
  assert.equal(w2.sides.enemy.role, 'human');
  assert.deepEqual(restored.match.commanders.map(c => c.side), ['player'],
    'AI Commander must remain assigned to "player", not inverted to "enemy"');
  assert.equal(w2.canProduce('player', 'cheetah').ok, true, 'Allied side can still train Allied units');
  assert.equal(w2.canProduce('enemy', 'tyrant').ok, true, 'Soviet side can still train Soviet units');
  assert.equal(w2.canProduce('player', 'tyrant').ok, false, 'Allied side cannot train Soviet units');

  // Multi-human snapshot must also deserialize without throwing "本地对局最多支持一名真人"
  const dualSeats = presetSeats(2, false, 'normal', false);
  dualSeats[1].role = 'human';
  const mhMatch = createMatch({ seed: 2206, map: 'standard', mode: GAME_MODES.classic, seats: dualSeats, allowMultiHuman: true, localSide: 'enemy' });
  const mhSnap = serializeMatch(mhMatch, null, { label: 'dual-human' });
  const mhRestored = deserializeMatch(mhSnap);
  assert.ok(mhRestored);
  assert.equal(mhRestored.match.world.humanSide, 'enemy');
  assert.equal(mhRestored.match.world.multiHuman, true);
});

test('Phase 22 P0-6: Dune RTS rejects prototype unitType/side exploits & duneClient mobile touch uses screenToTile/radius/touchcancel', () => {
  const { world } = DUNE_ARENA_ADAPTER.createArenaMatch({ seed: 2207, preset: 'agent_vs_agent' });
  const startCredits = world.credits.atreides;
  const startCount = world.entities.size;

  const exec = DUNE_ARENA_ADAPTER.executeActions(world, 'atreides', [
    { type: 'train', unitType: 'toString' },
    { type: 'train', unitType: 'constructor' },
    { type: 'deploy_thumper', x: 'bad', y: 10 },
  ]);
  assert.equal(exec.appliedCount, 0, 'Prototype unitType & NaN thumper actions must be rejected');
  assert.equal(world.credits.atreides, startCredits, 'Credits must remain finite and untouched');
  assert.equal(world.entities.size, startCount, 'Zero ghost units may be spawned');
  assert.equal(world.issueCommand('toString', { type: 'recall_crawlers' }), false,
    'Prototype side key must be rejected by issueCommand');

  // Static contract check on duneClient.js mobile touch handler
  const clientSrc = fs.readFileSync(path.resolve('examples/dune-rts/duneClient.js'), 'utf8');
  assert.doesNotMatch(clientSrc, /renderer3d\.screenToWorld/, 'duneClient.js must not call nonexistent renderer3d.screenToWorld');
  assert.match(clientSrc, /renderer3d\.screenToTile\(t\.clientX,\s*t\.clientY\)/, 'onTouchEnd must call screenToTile');
  assert.match(clientSrc, /pickEntityAtPoint\([\s\S]{0,80}\{\s*radius:\s*1\.8\s*\}/, 'onTouchEnd must pass { radius: 1.8 }');
  assert.match(clientSrc, /addEventListener\('touchcancel'/, 'duneClient.js must register touchcancel');
  assert.match(clientSrc, /removeEventListener\('touchcancel'/, 'duneClient.js must remove touchcancel on unload');
});

test('Phase 22 P0-7: Adaptive BGM step16 disconnects all pad synth oscillator/filter/gain nodes on end', () => {
  const created = { osc: [], biquad: [], gain: [] };
  const makeNode = list => {
    const node = {
      disconnected: 0,
      type: '',
      frequency: { value: 0 },
      detune: { value: 0 },
      gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect(dest) { return dest; },
      disconnect() { this.disconnected++; },
      start() {},
      stop() {},
      onended: null,
    };
    list.push(node);
    return node;
  };
  const snd = {
    ctx: {
      currentTime: 1.0,
      createOscillator: () => makeNode(created.osc),
      createBiquadFilter: () => makeNode(created.biquad),
      createGain: () => makeNode(created.gain),
    },
    musicBus: {},
    arpOut: {},
    musicTheme: 'allied',
    heat: 0.5,
    bpm: 100,
    sceneState: { tod: 'day', mapType: 'standard' },
    tone() {},
    noise() {},
    playSample() { return false; },
  };

  step16(snd, 0, 1.05);
  assert.equal(created.osc.length, 4, 'Bar downbeat with heat=0.5 should create 4 pad oscillators');
  assert.equal(created.biquad.length, 4, 'Each pad voice creates a lowpass filter');
  assert.equal(created.gain.length, 4, 'Each pad voice creates a gain envelope');

  for (const osc of created.osc) {
    assert.equal(typeof osc.onended, 'function', 'Every pad oscillator must attach onended cleanup');
    osc.onended();
  }
  assert.ok(created.osc.every(n => n.disconnected === 1), 'All pad oscillators must disconnect on end');
  assert.ok(created.biquad.every(n => n.disconnected === 1), 'All pad filters must disconnect on end');
  assert.ok(created.gain.every(n => n.disconnected === 1), 'All pad gains must disconnect on end');
});
