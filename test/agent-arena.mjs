// Automated Test Suite for Red Alert Agent Arena (Protocol, Fog-of-War, REST API, WebSocket Sync, Streamable HTTP MCP & Stdio MCP)

import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import {
  getAgentCatalog,
  observeWorldForSide,
  executeAgentActions,
} from '../src/sim/agentProtocol.js';
import { createAgentArenaServer } from '../server/agentServer.mjs';
import { buildArenaPresetSeats } from '../server/arena/arenaManager.mjs';

function makeDuelSeats() {
  return buildArenaPresetSeats('agent_vs_agent').map(s => ({
    role: s.role, difficulty: s.difficulty, faction: s.faction, team: s.team, color: s.color, spawn: 0,
  }));
}

// Minimal RFC 6455 Node test WebSocket client (zero npm deps)
function connectTestWs(port, path = '/ws/arena') {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port });
    const key = crypto.randomBytes(16).toString('base64');
    let handshakeDone = false;
    let buf = Buffer.alloc(0);
    const msgs = [];
    const waiters = [];

    const flushWaiters = () => {
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        const idx = msgs.findIndex(w.pred);
        if (idx >= 0) {
          waiters.splice(i, 1);
          const [hit] = msgs.splice(idx, 1);
          clearTimeout(w.timer);
          w.resolve(hit);
        }
      }
    };

    const sendText = obj => {
      const payload = Buffer.from(JSON.stringify(obj), 'utf8');
      const mask = crypto.randomBytes(4);
      const len = payload.length;
      let header;
      if (len < 126) {
        header = Buffer.from([0x81, 0x80 | len]);
      } else {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(len, 2);
      }
      const masked = Buffer.from(payload);
      for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
      sock.write(Buffer.concat([header, mask, masked]));
    };

    sock.on('connect', () => {
      sock.write(
        `GET ${path} HTTP/1.1\r\n`
        + `Host: 127.0.0.1:${port}\r\n`
        + `Upgrade: websocket\r\n`
        + `Connection: Upgrade\r\n`
        + `Sec-WebSocket-Key: ${key}\r\n`
        + `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });

    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (!handshakeDone) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = buf.subarray(0, end).toString('utf8');
        if (!head.includes('101')) return reject(new Error('WS upgrade failed: ' + head));
        buf = buf.subarray(end + 4);
        handshakeDone = true;
        resolve({
          send: sendText,
          waitFor(pred, timeoutMs = 4000) {
            const idx = msgs.findIndex(pred);
            if (idx >= 0) return Promise.resolve(msgs.splice(idx, 1)[0]);
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS waitFor timeout')), timeoutMs);
              waiters.push({ pred, resolve: res, timer });
            });
          },
          close() { sock.destroy(); },
        });
      }
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        let payloadLen = buf[1] & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (buf.length < 4) return;
          payloadLen = buf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buf.length < 10) return;
          payloadLen = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        if (buf.length < offset + payloadLen) return;
        const payload = buf.subarray(offset, offset + payloadLen);
        buf = buf.subarray(offset + payloadLen);
        if (opcode === 0x1) {
          try {
            msgs.push(JSON.parse(payload.toString('utf8')));
            flushWaiters();
          } catch { /* ignore */ }
        }
      }
    });
    sock.on('error', reject);
  });
}

test('ARENA-1: Spectator flag & Fog-of-War purity (zero hidden enemy or stealth leaks)', () => {
  const seats = makeDuelSeats();
  const mSpec = createMatch({ seed: 424242, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const mPlay = createMatch({ seed: 424242, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'player' });

  assert.equal(mSpec.world.spectating, true);
  assert.equal(mSpec.world.humanSide, null);
  assert.equal(mSpec.commanders.length, 0);
  assert.equal(mPlay.world.spectating, false);
  assert.equal(mPlay.world.humanSide, 'player');
  assert.equal(computeWorldHash(mSpec.world), computeWorldHash(mPlay.world));

  const w = mSpec.world;
  const obsFog = observeWorldForSide(w, 'player');
  assert.equal(obsFog.side, 'player');
  assert.equal(obsFog.faction, 'allied');
  assert.equal(obsFog.visibleEnemies.totalVisible, 0, 'Hidden enemies across map must NOT leak through Fog of War');
  assert.ok(obsFog.myBuildings.length >= 1);
  assert.ok(obsFog.oreClusters.length >= 1);
  assert.ok(obsFog.capabilities.buildableBuildings.some(b => b.id === 'power'));

  // Find a tile inside player's live sight radius that is > 3.5 tiles from every player entity (outside cloak.near=2.6)
  const yard = w.buildingsOf('player')[0];
  const grid = w.getObserverVisionGrid('player');
  const ownEntities = [...w.entities.values()].filter(e => !e.dead && e.side === 'player');
  let stealthPos = null;
  for (let dy = -8; dy <= 8 && !stealthPos; dy++) {
    for (let dx = -8; dx <= 8 && !stealthPos; dx++) {
      const tx = Math.floor(yard.x) + dx;
      const ty = Math.floor(yard.y) + dy;
      if (!w.inBounds(tx, ty) || grid[w.idx(tx, ty)] < 2) continue;
      const cx = tx + 0.5, cy = ty + 0.5;
      if (ownEntities.every(e => Math.hypot(e.x - cx, e.y - cy) > 3.5)) {
        stealthPos = { x: cx, y: cy };
      }
    }
  }
  assert.ok(stealthPos, 'Should find a visible tile outside cloak proximity radius');

  const hiddenStealth = w.addUnit('enemy', 'mirage', stealthPos.x, stealthPos.y);
  const obsAfterStealth = observeWorldForSide(w, 'player');
  assert.equal(
    obsAfterStealth.visibleEnemies.units.some(u => u.id === hiddenStealth.id),
    false,
    'Undetected stealth mirage must NOT leak in observation',
  );

  // Spawn a non-stealth enemy tank at that exact same visible tile -> MUST appear!
  const spottedTank = w.addUnit('enemy', 'tyrant', stealthPos.x, stealthPos.y);
  const obsSpotted = observeWorldForSide(w, 'player');
  assert.equal(
    obsSpotted.visibleEnemies.units.some(u => u.id === spottedTank.id),
    true,
    'Visible enemy tank inside sight radius must appear in observation',
  );

  // Full vision (spectator mode) reveals entire map
  const obsFull = observeWorldForSide(w, 'player', { fullVision: true });
  assert.ok(obsFull.visibleEnemies.buildings.length >= 1);
  assert.ok(obsFull.visibleEnemies.units.some(u => u.id === hiddenStealth.id));

  const catalog = getAgentCatalog();
  assert.ok(catalog.units.cheetah && catalog.buildings.power && catalog.actions.length >= 15);
});

test('ARENA-2: executeAgentActions normalization, error reporting & 100% deterministic hash parity', () => {
  const seats = makeDuelSeats();
  const m1 = createMatch({ seed: 777111, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const m2 = createMatch({ seed: 777111, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });

  const exec = executeAgentActions(m1.world, 'player', [
    { type: 'produce', item: 'power' },
    { type: 'attack_move', ids: 'combat', x: 50, y: 50 },
    { type: 'bogus_cmd' },
  ]);
  assert.equal(exec.appliedCount, 2);
  assert.equal(exec.results[0].ok, true);
  assert.equal(exec.results[1].ok, true);
  assert.equal(exec.results[2].ok, false);
  assert.match(exec.results[2].reason, /Unknown command/);

  // Apply the exact canonical primitive commands onto m2 -> bit-identical hash!
  for (const cmd of exec.appliedCommands) {
    assert.notEqual(m2.world.issueCommand('player', cmd), false);
  }
  for (let i = 0; i < 60; i++) { m1.tick(); m2.tick(); }
  assert.equal(computeWorldHash(m1.world), computeWorldHash(m2.world));
});

test('ARENA-3: Full REST API + Demo Bot Battle + WebSocket Live Sync & Bit-Exact Hash Verification', async () => {
  const srv = createAgentArenaServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const base = `http://127.0.0.1:${port}`;
  let ws = null;
  try {
    const health = await (await fetch(`${base}/api/arena/health`)).json();
    assert.equal(health.ok, true);

    const created = await (await fetch(`${base}/api/arena/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'agent_vs_agent',
        map: 'standard',
        modeKey: 'classic',
        seed: 551122,
        stepMode: true,
        demoBots: true,
        autoStart: true,
      }),
    })).json();
    assert.ok(created.id);
    assert.equal(created.seats.length, 2);
    assert.equal(created.seats[0].demoBot, true);
    assert.equal(created.seats[1].demoBot, true);

    // Step 420 ticks (14 seconds of match time) so both Demo API Bots construct buildings, train & act
    const stepped = await (await fetch(`${base}/api/arena/matches/${created.id}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step', ticks: 420 }),
    })).json();
    assert.equal(stepped.tick, 420);
    assert.ok(stepped.recentThoughts.length >= 4, 'Demo bots must emit tactical thoughts into Mind Feed');

    // Connect a late-joining spectator over real WebSocket and verify deterministic replay matches server hash!
    ws = await connectTestWs(port);
    await ws.waitFor(m => m.type === 'arena_welcome');
    ws.send({ type: 'subscribe', matchId: created.id, side: null });
    const sync = await ws.waitFor(m => m.type === 'arena_sync');
    assert.equal(sync.tick, 420);
    assert.ok(sync.commandLog.length >= 2, 'Demo bots must have issued canonical commands');

    // Replay commandLog on an independent client World
    const clientMatch = createMatch({
      seed: sync.config.seed,
      map: sync.config.map,
      mode: GAME_MODES[sync.config.modeKey],
      seats: sync.config.seats,
      fund: sync.config.fund,
      limit: sync.config.limit,
      allowMultiHuman: true,
      spectate: true,
    });
    const byTick = new Map();
    for (const entry of sync.commandLog) {
      if (!byTick.has(entry.tick)) byTick.set(entry.tick, []);
      byTick.get(entry.tick).push(entry);
    }
    while (clientMatch.world.tickCount < sync.tick) {
      for (const c of byTick.get(clientMatch.world.tickCount) || []) {
        clientMatch.world.issueCommand(c.side, c.cmd);
      }
      clientMatch.tick();
    }
    for (const c of byTick.get(sync.tick) || []) {
      clientMatch.world.issueCommand(c.side, c.cmd);
    }
    assert.equal(
      computeWorldHash(clientMatch.world),
      sync.hash,
      'Spectator deterministic replay hash must be 100% bit-exact with server',
    );

    // Send a human command via WebSocket on a human_vs_agent match and verify live bundle sync
    const hvMatch = await (await fetch(`${base}/api/arena/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'human_vs_agent', seed: 998877, stepMode: true, autoStart: true }),
    })).json();
    ws.send({ type: 'subscribe', matchId: hvMatch.id, side: 'player', claimHuman: true, name: 'TestHuman' });
    await ws.waitFor(m => m.type === 'arena_sync' && m.matchId === hvMatch.id);
    ws.send({ type: 'arena_cmd', side: 'player', cmd: { type: 'produce', item: 'power' } });
    const bundle = await ws.waitFor(m => m.type === 'arena_bundle' && m.matchId === hvMatch.id && m.cmds.length > 0);
    assert.equal(bundle.cmds[0].side, 'player');
    assert.equal(bundle.cmds[0].cmd.type, 'produce');
    assert.equal(bundle.cmds[0].cmd.item, 'power');
  } finally {
    ws?.close();
    await srv.close();
  }
});

test('ARENA-4: Streamable HTTP MCP (/mcp) end-to-end JSON-RPC 2.0 game loop', async () => {
  const srv = createAgentArenaServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const mcpUrl = `http://127.0.0.1:${port}/mcp`;

  const rpc = async (id, method, params = {}) => {
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    assert.equal(res.status, 200);
    return res.json();
  };

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', clientInfo: { name: 'test-agent' } });
    assert.equal(init.result.serverInfo.name, 'future-war-red-alert-arena');

    const tools = await rpc(2, 'tools/list');
    assert.ok(tools.result.tools.length >= 8);
    assert.ok(tools.result.tools.some(t => t.name === 'arena_observe'));
    assert.ok(tools.result.tools.some(t => t.name === 'arena_act'));

    const created = await rpc(3, 'tools/call', {
      name: 'arena_create_match',
      arguments: { preset: 'agent_vs_ai', seed: 123321, stepMode: true, autoStart: true },
    });
    assert.equal(created.result.isError, false);
    const matchId = created.result.structuredContent.id;

    const joined = await rpc(4, 'tools/call', {
      name: 'arena_join_seat',
      arguments: { matchId, side: 'player', agentName: 'Claude-Commander' },
    });
    const { side, token } = joined.result.structuredContent;
    assert.equal(side, 'player');
    assert.ok(token);

    // Queue Power Plant via MCP tool
    const act1 = await rpc(5, 'tools/call', {
      name: 'arena_act',
      arguments: {
        matchId,
        side,
        token,
        thought: 'Opening with Power Plant to unlock tech grid',
        actions: [{ type: 'produce', item: 'power' }],
      },
    });
    assert.equal(act1.result.structuredContent.appliedCount, 1);

    // Advance 360 ticks (12s) until Power Plant finishes building and enters pendingPlacement
    const obs2 = await rpc(6, 'tools/call', {
      name: 'arena_wait_or_step',
      arguments: { matchId, side, ticks: 360 },
    });
    assert.equal(obs2.result.structuredContent.pendingPlacement, 'power');

    // Place the completed Power Plant near base via MCP tool
    const act2 = await rpc(7, 'tools/call', {
      name: 'arena_act',
      arguments: {
        matchId,
        side,
        token,
        thought: 'Deploying Power Plant next to Construction Yard',
        actions: [{ type: 'placeNearBase' }],
      },
    });
    assert.equal(act2.result.structuredContent.appliedCount, 1);

    const obs3 = await rpc(8, 'tools/call', {
      name: 'arena_observe',
      arguments: { matchId, side },
    });
    assert.ok(obs3.result.structuredContent.myBuildings.some(b => b.type === 'power'), 'Power Plant should now be placed on map');
  } finally {
    await srv.close();
  }
});

test('ARENA-5: Stdio MCP server (scripts/mcp-server.mjs) child-process JSON-RPC round-trip', async () => {
  const child = spawn(process.execPath, ['scripts/mcp-server.mjs'], {
    env: { ...process.env, ARENA_STANDALONE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const lines = [];
  let pending = null;
  let partial = '';
  child.stdout.on('data', chunk => {
    partial += chunk.toString('utf8');
    let nl;
    while ((nl = partial.indexOf('\n')) >= 0) {
      const line = partial.slice(0, nl).trim();
      partial = partial.slice(nl + 1);
      if (!line) continue;
      const parsed = JSON.parse(line);
      if (pending) {
        const p = pending;
        pending = null;
        p.resolve(parsed);
      } else {
        lines.push(parsed);
      }
    }
  });

  const sendRpc = obj => new Promise((resolve, reject) => {
    if (lines.length) return resolve(lines.shift());
    const timer = setTimeout(() => reject(new Error('Stdio MCP timeout')), 5000);
    pending = {
      resolve: val => { clearTimeout(timer); resolve(val); },
    };
    child.stdin.write(JSON.stringify(obj) + '\n');
  });

  try {
    const init = await sendRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(init.result.serverInfo.name, 'future-war-red-alert-arena');

    const list = await sendRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    assert.ok(list.result.tools.length >= 8);

    const created = await sendRpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'arena_create_match', arguments: { preset: 'agent_vs_agent', stepMode: true, seed: 314159 } },
    });
    const matchId = created.result.structuredContent.id;
    assert.ok(matchId);

    const obs = await sendRpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'arena_observe', arguments: { matchId, side: 'player' } },
    });
    assert.equal(obs.result.structuredContent.side, 'player');
    assert.equal(obs.result.structuredContent.visibleEnemies.totalVisible, 0);
  } finally {
    child.stdin.end();
    child.kill();
  }
});

test('ARENA-6: Competitive PvP/Agent 1v1 start fairness (zero free mid-map Soviet Tyrants, balanced starting armor)', () => {
  const seats = makeDuelSeats();
  for (const map of ['standard', 'river', 'arctic', 'plains']) {
    const m = createMatch({ seed: 202609, map, mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
    const blueTanks = m.world.unitsOf('player').filter(u => u.type === 'cheetah');
    const redTanks = m.world.unitsOf('enemy').filter(u => u.type === 'tyrant');
    assert.equal(redTanks.length, 2, `${map}: Red must NOT receive free mid-map Tyrants in multiHuman/Agent Arena`);
    assert.equal(blueTanks.length, 3, `${map}: Blue gets 3 Cheetahs (1260 HP) matching Red 2 Tyrants (1240 HP)`);
    const blueHp = blueTanks.reduce((s, u) => s + u.hp, 0);
    const redHp = redTanks.reduce((s, u) => s + u.hp, 0);
    assert.ok(Math.abs(blueHp - redHp) <= 40, `${map}: Starting armor HP must be balanced (${blueHp} vs ${redHp})`);
  }
});

test('ARENA-7: V2 Balance & Protocol (tech-gated powers, paradrop perimeter/SAM, repairAll forceOn, events, dead-target fallback)', () => {
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202699, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;

  // 1) Competitive durability & gentler linear veterancy
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.equal(yard.maxHp, Math.round(1200 * 1.45), 'PvP Yard gets 1.45x durability');
  const redTank = w.unitsOf('enemy').find(u => u.type === 'tyrant');
  w.addXp(redTank, 999);
  assert.equal(redTank.level, 2);
  assert.ok(redTank.maxHp <= 780, `PvP max-level Tyrant HP should stay reasonable (<=780), got ${redTank.maxHp}`);

  // 2) Tech-gated Commander Powers in multiHuman
  w.powerCd.player.scan = 0;
  w.powerCd.enemy.paradrop = 0;
  w.powerCd.enemy.barrage = 0;
  let obsB = observeWorldForSide(w, 'player');
  let obsR = observeWorldForSide(w, 'enemy');
  assert.equal(obsB.capabilities.readyPowers.find(p => p.id === 'scan').missing, 'barracks');
  assert.equal(obsR.capabilities.readyPowers.find(p => p.id === 'paradrop').missing, 'factory');
  assert.equal(obsR.capabilities.readyPowers.find(p => p.id === 'barrage').missing, 'radar');

  // 3) Paradrop blocked within 12 tiles of hostile Construction Yard + SAM intercepts 50% outside perimeter
  const redYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'factory', Math.max(2, redYard.tx - 4), redYard.ty);
  assert.equal(w.issueCommand('enemy', { type: 'power', power: 'paradrop', x: yard.x + 2, y: yard.y }), false, 'Paradrop inside 12-tile enemy Yard perimeter must be rejected');

  // Place Blue SAM near mid-map and drop Soviet paradrop within 10 tiles of SAM (outside 12-tile Yard perimeter)
  const dropX = 48, dropY = 48;
  w.addBuilding('player', 'sam', 45, 48);
  const redBefore = w.unitsOf('enemy').length;
  assert.equal(w.issueCommand('enemy', { type: 'power', power: 'paradrop', x: dropX, y: dropY }), true);
  assert.equal(w.unitsOf('enemy').length - redBefore, 3, 'Online SAM within 10 tiles intercepts 50% of paradrop');

  // 4) repairAll forceOn: true never toggles repair OFF & obs.myBuildings reflects repairing=true
  yard.hp = yard.maxHp - 200;
  executeAgentActions(w, 'player', [{ type: 'repairAll' }]);
  assert.equal(yard.repairSelf, true);
  executeAgentActions(w, 'player', [{ type: 'repairAll' }]);
  assert.equal(yard.repairSelf, true, 'Calling repairAll twice via Agent API must keep repair ON');
  obsB = observeWorldForSide(w, 'player');
  assert.equal(obsB.myBuildings.find(b => b.id === yard.id).repairing, true);

  // 5) Dead-target attack gracefully falls back to attackmove instead of failing
  const doomed = w.addUnit('enemy', 'rifle', 50, 50);
  w.killEntity(doomed, w.unitsOf('player')[0]);
  const atkRes = executeAgentActions(w, 'player', [{ type: 'attack', ids: ['cheetah'], targetId: doomed.id }]);
  assert.equal(atkRes.appliedCount, 1);
  assert.equal(atkRes.appliedCommands[0].type, 'attackmove');

  // 6) myUnitClusters, recentEvents, landmarks bonus & rewards exposed cleanly
  obsB = observeWorldForSide(w, 'player');
  assert.ok(obsB.myUnitClusters.some(c => c.type === 'cheetah' && c.count === 3));
  assert.ok(obsB.recentEvents.some(ev => ev.kind === 'kill' && ev.victimType === 'rifle'));
  assert.ok(obsB.landmarks.some(l => l.bonus));
  assert.equal(typeof obsB.rewards.surgePct, 'number');
});

test('ARENA-8: V2.1 Playtest Polish (superweapon unlock detection, neutral landmark non-survival, rally/sell/cancel/retreat ergonomics)', () => {
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202700, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;

  // 1) Superweapon unlock accurately reads world.upgrades[side].owned.has('super')
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  let obs = observeWorldForSide(w, 'player');
  assert.equal(obs.capabilities.superweapon.hasBuilding, true);
  assert.equal(obs.capabilities.superweapon.ready, true);

  // 2) Ergonomics: cancelProduce by buildingId, rally without explicit id, retreatRepair on healthy unit
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  executeAgentActions(w, 'player', [{ type: 'produce', item: 'power' }]);
  assert.equal(yard.queue[0], 'power');
  const cancelRes = executeAgentActions(w, 'player', [{ type: 'cancelProduce', buildingId: yard.id }]);
  assert.equal(cancelRes.appliedCount, 1);
  assert.equal(yard.queue.length, 0);

  const healthyCheetah = w.unitsOf('player').find(u => u.type === 'cheetah');
  const retRes = executeAgentActions(w, 'player', [{ type: 'retreatRepair', ids: [healthyCheetah.id] }]);
  assert.equal(retRes.appliedCount, 1, 'Healthy unit retreatRepair gracefully falls back to reverse toward base');

  // 3) Captured neutral landmark does NOT keep an eliminated side alive
  const hosp = [...w.entities.values()].find(e => e.side === 'neutral' && e.type === 'hospital');
  assert.ok(hosp);
  hosp.side = 'player';
  for (const e of [...w.entities.values()]) {
    if (!e.dead && e.side === 'player' && e.id !== hosp.id) w.killEntity(e);
  }
  for (let i = 0; i < 30; i++) m.tick();
  assert.equal(w.winner, 'enemy', 'Eliminated player with only captured neutral hospital must lose immediately');
  assert.equal(hosp.side, 'neutral', 'Captured neutral landmark reverts to neutral on elimination');
});

test('ARENA-9: Smooth motion pacing (effectiveSpeed streaming, idle accuracy, dest telemetry & anti-stutter redundant move filter)', async () => {
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202701, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;

  // 1) Long-range attackmove populates dest, flips idle -> false, and redundant near-identical re-order is skipped cleanly
  const first = executeAgentActions(w, 'player', [{ type: 'attackmove', ids: 'combat', x: 76, y: 24 }]);
  assert.equal(first.appliedCount, 1);
  m.tick();
  const obs1 = observeWorldForSide(w, 'player');
  const movingCheetah = obs1.myUnits.find(u => u.type === 'cheetah');
  assert.ok(movingCheetah);
  assert.equal(movingCheetah.idle, false, 'Marching unit must report idle=false');
  assert.ok(Array.isArray(movingCheetah.dest) && movingCheetah.dest.length === 2, 'Marching unit exposes dest=[x,y]');

  const pathBefore = w.entities.get(movingCheetah.id).path;
  const redundant = executeAgentActions(w, 'player', [{ type: 'attackmove', ids: 'combat', x: 77, y: 25 }]);
  assert.equal(redundant.appliedCount, 0, 'Redundant nearby attackmove must not re-issue cmdMove or stutter path');
  assert.equal(redundant.results[0].ok, true);
  assert.equal(redundant.results[0].unchanged, true);
  assert.equal(w.entities.get(movingCheetah.id).path, pathBefore, 'Existing A* path reference stays intact');

  // Adding a fresh idle tank: only the newly spawned idle tank gets ordered when ids:"combat" is called again!
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const freshTank = w.addUnit('player', 'cheetah', yard.x + 2, yard.y + 2);
  const partial = executeAgentActions(w, 'player', [{ type: 'attackmove', ids: 'combat', x: 76, y: 24 }]);
  assert.equal(partial.appliedCount, 1);
  assert.deepEqual(partial.appliedCommands[0].ids, [freshTank.id], 'Only the idle newcomer receives the move order');

  // Holding unit must NOT be reported idle or hijacked by ids:"idle"
  executeAgentActions(w, 'player', [{ type: 'hold', ids: [freshTank.id] }]);
  const obsHold = observeWorldForSide(w, 'player');
  assert.equal(obsHold.myUnits.find(u => u.id === freshTank.id).idle, false, 'Unit in hold stance must not be reported idle');

  // Force redirect overrides anti-stutter filter when explicitly requested
  const forced = executeAgentActions(w, 'player', [{ type: 'attackmove', ids: [movingCheetah.id], x: 77, y: 25, force: true }]);
  assert.equal(forced.appliedCount, 1);

  // 2) Server sync & bundle payloads expose effectiveSpeed for smooth browser playback pacing
  const srv = createAgentArenaServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const base = `http://127.0.0.1:${port}`;
  let ws = null;
  try {
    const created = await (await fetch(`${base}/api/arena/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'agent_vs_agent', seed: 91234, speed: 2, stepMode: true, autoStart: true }),
    })).json();
    assert.equal(created.effectiveSpeed, 2);

    ws = await connectTestWs(port);
    await ws.waitFor(msg => msg.type === 'arena_welcome');
    ws.send({ type: 'subscribe', matchId: created.id, side: null });
    const sync = await ws.waitFor(msg => msg.type === 'arena_sync');
    assert.equal(sync.effectiveSpeed, 2, 'arena_sync must include effectiveSpeed');

    await fetch(`${base}/api/arena/matches/${created.id}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step', ticks: 2 }),
    });
    const bundle = await ws.waitFor(msg => msg.type === 'arena_bundle' && msg.toTick === 2);
    assert.equal(bundle.effectiveSpeed, 2, 'arena_bundle must include effectiveSpeed');
  } finally {
    ws?.close();
    await srv.close();
  }
});

test('ARENA-10: V2.2 Dual-Faction Balance (Tesla micro-stun immunity, EMP vs Tesla Trooper, Scan +15% mark, center Airstrike, drop_elite vet & 30s super arming)', () => {
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202702, map: 'standard', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;

  // 1) Allied PvP Prism durability boost (while base catalog stays 420)
  const prism = w.addUnit('player', 'prism', 20, 20);
  assert.equal(prism.maxHp, Math.round(420 * 1.15), 'PvP Prism Tank receives 1.15x durability');

  // 2) Tesla Trooper micro-stun has 2.5s anti-permastun immunity window
  const trooper = w.addUnit('enemy', 'tesla_trooper', 48, 48);
  const titan = w.addUnit('player', 'titan', 51, 48);
  trooper.targetId = titan.id;
  trooper.order = { type: 'attack' };
  for (let i = 0; i < 6; i++) m.tick();
  assert.ok(titan.stun > 0 && titan.stun <= 12, 'First Tesla Trooper hit applies brief micro-stun');
  assert.ok(titan._microStunImmUntil > w.tickCount, 'Victim receives anti-permastun immunity window');
  // Let initial 12t stun expire while immunity (~75t) is still active; second trooper shot must NOT re-stun!
  const trooper2 = w.addUnit('enemy', 'tesla_trooper', 48, 49);
  trooper2.targetId = titan.id;
  trooper2.order = { type: 'attack' };
  for (let i = 0; i < 20; i++) m.tick();
  assert.equal(titan.stun || 0, 0, 'Second Tesla Trooper cannot permastun-lock during immunity window');

  // 3) Allied EMP stuns powered-armor Tesla Troopers while sparing light infantry
  const yard = w.buildingsOf('player')[0];
  w.addBuilding('player', 'factory', Math.min(w.w - 4, yard.tx + 4), yard.ty);
  const lightInf = w.addUnit('enemy', 'rifle', 49, 48);
  w.powerCd.player.emp = 0;
  assert.equal(w.issueCommand('player', { type: 'power', power: 'emp', x: 48.5, y: 48.5 }), true);
  assert.ok(trooper.stun > 50, 'Allied EMP must stun heavy powered-armor Tesla Trooper');
  assert.equal(lightInf.stun || 0, 0, 'Allied EMP spares unarmored light infantry');

  // 4) Allied Scan grants +15% target-lock damage amp on enemies inside scan zone
  const mScan = createMatch({ seed: 202703, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const ws2 = mScan.world;
  const bYard = ws2.buildingsOf('player')[0];
  ws2.addBuilding('player', 'barracks', Math.min(ws2.w - 4, bYard.tx + 4), bYard.ty);
  const tPlain = ws2.addUnit('enemy', 'tyrant', 40, 40);
  const tMarked = ws2.addUnit('enemy', 'tyrant', 60, 60);
  const c1 = ws2.addUnit('player', 'cheetah', 38, 40);
  const c2 = ws2.addUnit('player', 'cheetah', 58, 60);
  ws2.powerCd.player.scan = 0;
  assert.equal(ws2.issueCommand('player', { type: 'power', power: 'scan', x: 60, y: 60 }), true);
  c1.targetId = tPlain.id; c2.targetId = tMarked.id;
  for (let i = 0; i < 18; i++) mScan.tick();
  const dmgPlain = tPlain.maxHp - tPlain.hp;
  const dmgMarked = tMarked.maxHp - tMarked.hp;
  assert.ok(dmgMarked > dmgPlain * 1.1, `Scanned target takes +15% damage (plain=${dmgPlain}, marked=${dmgMarked})`);

  // 5) Allied Airstrike dead-center cluster kills bunched Tesla Troopers at (tx, ty)
  ws2.addBuilding('player', 'radar', Math.min(ws2.w - 4, bYard.tx + 7), bYard.ty);
  const bunched = ws2.addUnit('enemy', 'tesla_trooper', 50, 50);
  ws2.powerCd.player.airstrike = 0;
  assert.equal(ws2.issueCommand('player', { type: 'power', power: 'airstrike', x: 50, y: 50 }), true);
  for (let i = 0; i < 45; i++) mScan.tick();
  assert.equal(bunched.dead, true, 'Dead-center Allied Airstrike must eliminate bunched Tesla Trooper');

  // 6) Soviet drop_elite in multiHuman promotes BOTH Tyrants to Lv1 veteran
  ws2.rewardsBySide.enemy.pendingChoice = { title: 't', options: [{ id: 'drop_elite', name: 'd', desc: 'd' }] };
  const beforeIds = new Set(ws2.unitsOf('enemy').map(u => u.id));
  assert.equal(ws2.issueCommand('enemy', { type: 'pickChoice', id: 'drop_elite' }), true);
  const dropped = ws2.unitsOf('enemy').filter(u => !beforeIds.has(u.id));
  assert.equal(dropped.length, 2);
  assert.ok(dropped.every(u => u.level >= 1), 'Both Soviet drop_elite Tyrants must arrive as Lv1 veterans');

  // 7) Superweapon upgrade completion triggers 30s arming countdown & global recentEvent broadcast
  const bRadar = ws2.buildingsOf('player').find(b => b.type === 'radar');
  ws2.superCd.player = 0;
  bRadar.queue = ['super'];
  bRadar.progress = 99999;
  mScan.tick();
  assert.ok(ws2.superCd.player >= 29 * 30, 'PvP superweapon enters 30s arming countdown on unlock');
  const enemyObs = observeWorldForSide(ws2, 'enemy');
  assert.ok(enemyObs.recentEvents.some(ev => ev.kind === 'superArming' && ev.side === 'player'), 'Enemy receives global superweapon arming alert');

  // 8) Ergonomics from 32AX: rally defaults to attackMove:true & cancelProduce honors explicit index
  const bBks = ws2.buildingsOf('player').find(b => b.type === 'barracks');
  const rlyRes = executeAgentActions(ws2, 'player', [{ type: 'rally', buildingId: bBks.id, x: 48, y: 48 }]);
  assert.equal(rlyRes.appliedCount, 1);
  assert.equal(bBks.rally.attackMove, true, 'Agent rally defaults to attackMove so reinforcements fight raiders on the way');
  bYard.queue = ['power', 'barracks'];
  const c0 = executeAgentActions(ws2, 'player', [{ type: 'cancelProduce', buildingId: bYard.id, index: 0 }]);
  assert.equal(c0.appliedCount, 1);
  assert.deepEqual(bYard.queue, ['barracks'], 'cancelProduce index:0 cancels head item instead of tail');
});

test('ARENA-11: Transparent chevron sprite guard, RA2 veteran perks, new supply crates & fun mutators (crate_rain / hero_brawl / sudden_tech)', async () => {
  const fs = await import('node:fs');
  const { applyCrateReward } = await import('../src/sim/powers.js');
  const { effectiveCooldown } = await import('../src/sim/combat.js');
  const { WEAPONS } = await import('../src/config.js');

  // 1) Regression guard: ZERO opaque SpriteMaterial black-box bugs on CanvasTexture HUD sprites
  for (const rel of ['src/render/entityHud.js', 'src/render/entityAnimation.js', 'src/render/bridgeScenery.js', 'src/render/riftScene.js']) {
    const src = fs.readFileSync(rel, 'utf8');
    const matches = [...src.matchAll(/new THREE\.SpriteMaterial\(\{([^}]+)\}\)/g)];
    assert.ok(matches.length >= 1, `${rel} has SpriteMaterial calls`);
    for (const m of matches) {
      assert.match(m[1], /transparent:\s*true/, `${rel} SpriteMaterial must set transparent:true to prevent black boxes`);
    }
  }

  // 2) RA2 Veteran perks: instant promotion heal + faster fire rate + Lv2 Ace out-of-combat regen
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202801, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  const tank = w.unitsOf('player').find(u => u.type === 'cheetah');
  const baseCd = effectiveCooldown(w, tank, WEAPONS[tank.weapon]);
  tank.hp = Math.round(tank.maxHp * 0.5);
  const hpBefore = tank.hp;
  w.addXp(tank, 260);
  assert.equal(tank.level, 1);
  assert.ok(tank.hp > hpBefore + 120, 'Lv1 promotion triggers instant field heal bonus');
  assert.ok(effectiveCooldown(w, tank, WEAPONS[tank.weapon]) < baseCd, 'Lv1 veteran fires faster');

  w.addXp(tank, 500);
  assert.equal(tank.level, 2);
  tank.hp = Math.round(tank.maxHp * 0.6);
  tank.lastHitTick = -999;
  const hpAce0 = tank.hp;
  for (let i = 0; i < 60; i++) m.tick();
  assert.ok(tank.hp > hpAce0 + 15, 'Lv2 Ace regenerates HP passively while out of combat');

  // 3) New crate rolls 6 (Iron Shield) & 7 (Squad Promote) + Agent crate visibility
  const mate = w.addUnit('player', 'cheetah', tank.x + 1.5, tank.y);
  applyCrateReward(w, tank, { x: tank.x, y: tank.y }, 6);
  assert.ok(mate.ironCurtain >= 4 * 30, 'Roll 6 Iron Shield crate grants Iron Curtain to nearby allies');
  const lvBefore = mate.level;
  applyCrateReward(w, tank, { x: tank.x, y: tank.y }, 7);
  assert.ok(mate.level > lvBefore, 'Roll 7 Ace Drill crate promotes nearby squadmates');

  w.crates.push({ id: 99, x: 48, y: 48, drop: 0, maxDrop: 36, ttl: 900, spawnTick: w.tickCount });
  const obsCrate = observeWorldForSide(w, 'player');
  assert.ok(obsCrate.crates?.some(c => c.id === 99), 'Landed crates are exposed in Agent observation');

  // 4) Fun mutators (crate_rain + hero_brawl + sudden_tech) work end-to-end in Arena matches
  const mMut = createMatch({
    seed: 202802,
    map: 'standard',
    mode: GAME_MODES.classic,
    seats,
    allowMultiHuman: true,
    spectate: true,
    mutators: ['crate_rain', 'hero_brawl', 'sudden_tech'],
  });
  const wm = mMut.world;
  assert.equal(wm.crateMaxActive, 5, 'crate_rain raises active crate cap to 5');
  assert.ok(wm.unitsOf('player').some(u => u.type === 'vanguard'), 'hero_brawl spawns Allied Vanguard');
  assert.ok(wm.unitsOf('enemy').some(u => u.type === 'volkov'), 'hero_brawl spawns Soviet Volkov');
  assert.ok(wm.buildingsOf('player').some(b => b.type === 'radar'), 'sudden_tech pre-builds Radar');
  assert.ok(wm.credits.player >= 8000, 'sudden_tech grants +$3,000 bonus credits');
});

test('ARENA-12: Dynamic Drop-Zone Objectives, Combined-Arms Synergy, Hero skillReady & super_frenzy mutator', async () => {
  const fs = await import('node:fs');
  const { spawnDropZoneObjective } = await import('../src/sim/battleObjectives.js');
  const { hasCombinedArmsSupport } = await import('../src/sim/combatTactics.js');
  const { applyDamage } = await import('../src/sim/combat.js');

  // 1) Guard battlefieldZoneHelpers SpriteMaterial has transparent:true
  const bzSrc = fs.readFileSync('src/render/battlefieldZoneHelpers.js', 'utf8');
  for (const m of bzSrc.matchAll(/new THREE\.SpriteMaterial\(\{([^}]+)\}\)/g)) {
    assert.match(m[1], /transparent:\s*true/, 'battlefieldZoneHelpers SpriteMaterial must set transparent:true');
  }

  // 2) Dynamic Drop-Zone spawn, contested pause, capture & Vault reward + Agent observation
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202901, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  const obj = spawnDropZoneObjective(w, 'vault');
  assert.ok(obj && w.activeObjective);
  const obsSpawn = observeWorldForSide(w, 'player');
  assert.equal(obsSpawn.activeObjective.reward, 'vault');

  // Both sides inside -> contested pauses progress
  const bTank = w.addUnit('player', 'cheetah', obj.x - 1, obj.y);
  const rTank = w.addUnit('enemy', 'tyrant', obj.x + 1, obj.y);
  bTank.holdFire = true; rTank.holdFire = true;
  for (let i = 0; i < 15; i++) m.tick();
  assert.equal(w.activeObjective.contested, true, 'Both teams inside ring must contest Drop Zone');
  assert.equal(w.activeObjective.progress, 0, 'Contested Drop Zone pauses capture progress');

  // Remove enemy -> Blue captures in 8s and claims +$1,200 Vault
  w.killEntity(rTank);
  const credBefore = w.credits.player;
  for (let i = 0; i < 250; i++) m.tick();
  assert.equal(w.activeObjective, null, 'Drop Zone clears once captured');
  assert.ok(w.credits.player >= credBefore + 1200, 'Vault Drop Zone awards +$1,200 credits');

  // Orbital & Overdrive reward paths
  const objOrb = spawnDropZoneObjective(w, 'orbital');
  const unitsBefore = w.unitsOf('player').length;
  bTank.x = objOrb.x; bTank.y = objOrb.y;
  for (let i = 0; i < 250; i++) m.tick();
  assert.ok(w.unitsOf('player').length >= unitsBefore + 2, 'Orbital Drop Zone spawns 2 veteran reinforcements');

  // 3) Combined-Arms Synergy (infantry + vehicle within 4 tiles -> inf +12% dmg, veh -10% dmg taken)
  const mCa = createMatch({ seed: 202902, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const wca = mCa.world;
  const soloTank = wca.addUnit('player', 'cheetah', 30, 30);
  const pairTank = wca.addUnit('player', 'cheetah', 50, 50);
  const pairInf = wca.addUnit('player', 'rifle', 51.5, 50);
  const shooter = wca.addUnit('enemy', 'tyrant', 50, 54);
  mCa.tick(); // rebuild spatial index
  assert.equal(hasCombinedArmsSupport(wca, soloTank), false);
  assert.equal(hasCombinedArmsSupport(wca, pairTank), true);
  assert.equal(hasCombinedArmsSupport(wca, pairInf), true);
  const soloHp0 = soloTank.hp, pairHp0 = pairTank.hp;
  applyDamage(wca, soloTank, 100, 'shell', shooter);
  applyDamage(wca, pairTank, 100, 'shell', shooter);
  const soloTaken = soloHp0 - soloTank.hp;
  const pairTaken = pairHp0 - pairTank.hp;
  assert.ok(pairTaken < soloTaken * 0.95, `Combined-arms vehicle takes -10% dmg (solo=${soloTaken}, paired=${pairTaken})`);

  // 4) super_frenzy + hero_brawl mutators expose skillReady & 60s superweapon cadence
  const mFrenzy = createMatch({
    seed: 202903,
    map: 'standard',
    mode: GAME_MODES.classic,
    seats,
    allowMultiHuman: true,
    spectate: true,
    mutators: ['super_frenzy', 'hero_brawl'],
  });
  const wf = mFrenzy.world;
  assert.equal(wf.upgrades.player.owned.has('super'), true, 'super_frenzy unlocks superweapon at tick 0');
  assert.ok(wf.superCd.player <= 45 * 30, 'super_frenzy arms first strike within 45s');
  const obsHero = observeWorldForSide(wf, 'player');
  const van = obsHero.myUnits.find(u => u.type === 'vanguard');
  assert.equal(van?.skillReady, true, 'Hero unit exposes skillReady=true in Agent observation');

  // 5) Guard minimap.js renders activeObjective using imported SIDE_COLORS (no undefined PAINTS ReferenceError)
  const mmSrc = fs.readFileSync('src/ui/minimap.js', 'utf8');
  assert.ok(mmSrc.includes('SIDE_COLORS[w.paint(ob.capturingSide)]'), 'minimap Drop Zone uses SIDE_COLORS');
  assert.equal(/\bPAINTS\[/.test(mmSrc), false, 'minimap must not reference unimported PAINTS');
});

test('ARENA-13: Gunship [W] Plasma Broadside ultimate, 25-kill Climax Milestones, Hover/Selection Perks & EN purity', async () => {
  const { HERO_SKILLS } = await import('../src/config.js');
  const { isHeroUltUnit } = await import('../src/data/entityTraits.js');
  const { castHeroSkill } = await import('../src/sim/powers.js');
  const { CLIMAX_TACTICAL_CHOICES, offerTacticalChoice, pickTacticalChoice } = await import('../src/sim/rewards.js');
  const { buildHoverCardData, collectSelectionStatusBadges } = await import('../src/ui/hudSelectors.js');
  const { EN_HERO_SKILLS, EN_SURVIVAL_PERKS, translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');

  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202913, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;

  // 1) Gunship [W] Plasma Broadside ultimate + Demo Bot + capability integration
  assert.ok(HERO_SKILLS.gunship && HERO_SKILLS.gunship.id === 'plasmaburst');
  const gs = w.addUnit('player', 'gunship', 32, 32);
  assert.equal(isHeroUltUnit(gs), true, 'gunship must automatically register as hero_ult unit');
  gs.shield = 20;
  const t1 = w.addUnit('enemy', 'tyrant', 38, 32);
  const t2 = w.addUnit('enemy', 'tyrant', 39, 33);
  const hpBefore = t1.hp + t2.hp;
  const obsPre = observeWorldForSide(w, 'player');
  const gsObs = obsPre.myUnits.find(u => u.id === gs.id);
  assert.equal(gsObs?.skillReady, true, 'gunship exposes skillReady=true in Agent observation');

  // Verify Demo Bot automatically queues unitSkill for ready gunship with enemy in range
  const botPlan = decideDemoBotActions(obsPre, {});
  assert.ok(
    botPlan.actions.some(a => a.type === 'unitSkill' && a.ids?.includes(gs.id)),
    'Demo Bot casts gunship [W] Plasma Broadside when hostiles are in range',
  );

  // Execute castHeroSkill -> deals AoE plasma damage, restores shield to 100%, sets cooldown
  const ok = castHeroSkill(w, 'player', [gs.id], t1.x, t1.y);
  assert.equal(ok, true, 'castHeroSkill succeeds for gunship');
  assert.ok(gs.skillCd > 0, 'gunship skill enters cooldown');
  assert.equal(gs.shield, gs.maxShield, 'gunship Plasma Broadside restores deflector shield to 100%');
  assert.ok((t1.hp + t2.hp) < hpBefore - 200, 'gunship 5-salvo Plasma Broadside deals substantial AoE damage');

  // 2) 25-kill Climax Tactical Choices: fortress_drop & spec_ops_drop
  const m2 = createMatch({ seed: 202914, map: 'plains', mode: GAME_MODES.classic });
  const w2 = m2.world;
  const yard = w2.buildingsOf('player').find(b => b.type === 'yard');
  yard.hp = yard.maxHp * 0.4;
  const bldBefore = w2.buildingsOf('player').length;
  offerTacticalChoice(w2, 'climax', 'sub', CLIMAX_TACTICAL_CHOICES, 'player');
  assert.equal(pickTacticalChoice(w2, 'player', 'fortress_drop'), true);
  assert.ok(w2.buildingsOf('player').length >= bldBefore + 2, 'fortress_drop deploys 2 defense turrets near base');
  assert.ok(yard.hp >= yard.maxHp * 0.78, 'fortress_drop repairs structures by +40%');

  const uBefore = w2.unitsOf('player').length;
  const scansBefore = w2.scans.length;
  offerTacticalChoice(w2, 'climax2', 'sub', CLIMAX_TACTICAL_CHOICES, 'player');
  assert.equal(pickTacticalChoice(w2, 'player', 'spec_ops_drop'), true);
  assert.equal(w2.unitsOf('player').length, uBefore + 4, 'spec_ops_drop deploys 4 veteran spec-ops units');
  assert.ok(w2.scans.length > scansBefore, 'spec_ops_drop launches 15s full-map radar reveal');

  // 3) Hover Card & Selection Badges surface Combined-Arms & Ace Auto-Repair (EN zero CJK)
  const tank = w2.addUnit('player', 'cheetah', 44, 44);
  const inf = w2.addUnit('player', 'rifle', 45.5, 44);
  w2.addXp(tank, 700); // promote to Lv2 Ace (VET.thresholds[1] === 640)
  m2.tick(); // rebuild spatial index
  const hcEn = buildHoverCardData(w2, tank, true);
  const badgesEn = collectSelectionStatusBadges(w2, tank, true);
  const badgesInfEn = collectSelectionStatusBadges(w2, inf, true);
  assert.ok(hcEn.tags.some(t => t.text.includes('Combined Arms')), 'hover card displays Combined Arms tag');
  assert.ok(hcEn.tags.some(t => t.text.includes('Ace Auto-Repair')), 'hover card displays Ace Auto-Repair tag');
  assert.ok(badgesEn.some(b => b.text.includes('Combined Arms (-10% DMG)')), 'vehicle badge shows -10% DMG');
  assert.ok(badgesInfEn.some(b => b.text.includes('Combined Arms (+12% DMG)')), 'infantry badge shows +12% DMG');

  // 4) EN zero-CJK parity check across all new strings
  const CJK = /[\u4e00-\u9fff]/;
  const enChecks = [
    ...hcEn.tags.map(t => t.text),
    ...badgesEn.map(b => b.text),
    ...badgesInfEn.map(b => b.text),
    EN_HERO_SKILLS.gunship.name,
    EN_HERO_SKILLS.gunship.desc,
    EN_SURVIVAL_PERKS.fortress_drop.name,
    EN_SURVIVAL_PERKS.fortress_drop.desc,
    EN_SURVIVAL_PERKS.spec_ops_drop.name,
    EN_SURVIVAL_PERKS.spec_ops_drop.desc,
    translateZhToEn('⚡ 等离子裂空齐射 ×5！'),
    translateZhToEn('浮空炮艇 10 格内无敌方目标'),
    translateZhToEn('🛡 铁壁防线落成 · 全基地抢修 +40%!'),
    translateZhToEn('⚡ 特种奇袭抵达 · 15s 全图透视!'),
  ];
  for (const s of enChecks) {
    assert.equal(CJK.test(s), false, `EN string must contain zero CJK characters: "${s}"`);
  }
});

test('ARENA-14: Sub-Faction Doctrines & Protocols in Arena, Prototype Drop Zone, proto_war Mutator, Wrecks & Drop-Zone HUD Pill', async () => {
  const { createArenaManager, decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');
  const { spawnDropZoneObjective } = await import('../src/sim/battleObjectives.js');
  const { spawnSalvageWreck } = await import('../src/sim/environment.js');
  const { collectTheaterEventPill } = await import('../src/ui/hudSelectors.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { SUB_FACTIONS } = await import('../src/sim/doctrines.js');

  // 1) Arena room with random sub-faction doctrines + proto_war mutator + 100% deterministic client sync parity
  const mgr = createArenaManager();
  try {
    const room = mgr.createMatchRoom({
      preset: 'agent_vs_agent',
      map: 'plains',
      modeKey: 'classic',
      seed: 202914,
      stepMode: true,
      doctrines: 'random',
      mutators: ['proto_war'],
    });
    const sync = mgr.buildSyncPayload(room.id);
    assert.ok(sync.seats[0].doctrine && SUB_FACTIONS[sync.seats[0].doctrine], 'Blue seat receives valid Allied sub-faction doctrine');
    assert.ok(sync.seats[1].doctrine && SUB_FACTIONS[sync.seats[1].doctrine], 'Red seat receives valid Soviet sub-faction doctrine');

    // Verify client reconstructing from sync.config gets bit-exact same world hash!
    const clientMatch = createMatch({
      seed: sync.config.seed,
      map: sync.config.map,
      mode: GAME_MODES[sync.config.modeKey],
      seats: sync.config.seats,
      fund: sync.config.fund,
      limit: sync.config.limit,
      allowMultiHuman: true,
      spectate: true,
      mutators: sync.config.mutators,
    });
    assert.equal(computeWorldHash(clientMatch.world), sync.hash, 'Doctrine + proto_war Arena client sync hash must be bit-exact');

    // Verify proto_war spawns cross-faction prototype for each commander
    const blueProto = clientMatch.world.unitsOf('player').find(u => u.type === 'apoc' || u.type === 'kirov');
    const redProto = clientMatch.world.unitsOf('enemy').find(u => u.type === 'titan' || u.type === 'gunship');
    assert.ok(blueProto, 'proto_war grants Allies a stolen Soviet flagship prototype');
    assert.ok(redProto, 'proto_war grants Soviets a stolen Allied flagship prototype');

    // Verify obs exposes subfaction, doctrineProtocol capability, and executes doctrineProtocol via executeAgentActions
    const obs0 = mgr.observe(room.id, 'player');
    assert.equal(obs0.subfaction, sync.seats[0].doctrine);
    assert.ok(obs0.capabilities.doctrineProtocol && obs0.capabilities.doctrineProtocol.subfaction === sync.seats[0].doctrine, 'doctrineProtocol exposed in capabilities');

    // Ready protocol, spawn enemy near Blue units, and verify Demo Bot queues doctrineProtocol
    const w = clientMatch.world;
    w.doctrineCd.player = 0;
    const bRef = w.unitsOf('player')[0];
    w.addUnit('enemy', 'tyrant', bRef.x + 5, bRef.y);
    const obsCombat = observeWorldForSide(w, 'player');
    assert.equal(obsCombat.capabilities.doctrineProtocol.ready, true, 'doctrineProtocol reports ready=true once cooldown expires');
    const botAct = decideDemoBotActions(obsCombat, {});
    assert.ok(
      botAct.actions.some(a => a.type === 'doctrineProtocol'),
      'Demo Bot activates ready Sub-Faction Doctrine Field Protocol when engaged',
    );
    const execRes = executeAgentActions(w, 'player', [{ type: 'protocol', x: bRef.x, y: bRef.y }]);
    assert.equal(execRes.appliedCount, 1, 'protocol alias executes doctrineProtocol cleanly');
    assert.ok((w.doctrineCd.player || 0) > 0, 'doctrineProtocol enters cooldown after activation');

    // 2) Salvageable Wrecks surfaced in Agent observation (Fog-of-War filtered)
    const wkTank = w.addUnit('enemy', 'tyrant', bRef.x + 2, bRef.y + 1);
    spawnSalvageWreck(w, wkTank);
    const obsWreck = observeWorldForSide(w, 'player');
    assert.ok(obsWreck.wrecks?.length >= 1 && obsWreck.wrecks[0].value >= 160, 'Visible battlefield wrecks exposed in obs.wrecks');

    // 3) 4th Drop-Zone Reward: Classified Cross-Faction Prototype + Live Drop-Zone HUD Pill (zero EN CJK)
    const ob = spawnDropZoneObjective(w, 'prototype');
    assert.equal(ob.reward, 'prototype');
    const pillEn = collectTheaterEventPill(w, true);
    const pillZh = collectTheaterEventPill(w, false);
    assert.equal(pillEn?.kind, 'objective', 'collectTheaterEventPill returns live objective pill');
    assert.ok(Number.isFinite(pillEn?.x) && Number.isFinite(pillEn?.y), 'objective pill carries click-to-jump coords');
    const CJK = /[\u4e00-\u9fff]/;
    assert.equal(CJK.test(`${pillEn.title} ${pillEn.effect}`), false, 'EN Drop-Zone HUD pill has zero CJK');
    assert.ok(pillZh?.title.includes('热点'));

    // Capture prototype drop zone -> Blue gets Veteran Soviet Apocalypse!
    w.entities.forEach(e => { if (e.kind === 'unit' && e.side === 'enemy') w.killEntity(e); });
    const capper = w.addUnit('player', 'cheetah', ob.x, ob.y);
    capper.holdFire = true;
    const apocsBefore = w.unitsOf('player').filter(u => u.type === 'apoc').length;
    for (let i = 0; i < 250; i++) clientMatch.tick();
    assert.equal(w.activeObjective, null, 'Prototype Drop Zone completes after 8s');
    const apocsAfter = w.unitsOf('player').filter(u => u.type === 'apoc').length;
    assert.equal(apocsAfter, apocsBefore + 1, 'Capturing Prototype Drop Zone grants Allies a Veteran Apocalypse');
    assert.equal(CJK.test(translateZhToEn('✦ 夺取「截获敌方试验旗舰」!')), false, 'Prototype FX EN zero CJK');
  } finally {
    mgr.destroyAll();
  }
});

test('ARENA-15: Last-Stand Overdrive, Storm Front Mutator, Weather/LastStand Telemetry, Smart Demo Bot Choices & 1-Click Rematch/Swap', async () => {
  const { createArenaManager, decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');
  const { applyDamage } = await import('../src/sim/combat.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { CLIMAX_TACTICAL_CHOICES } = await import('../src/sim/rewards.js');

  // 1) Last-Stand Overdrive triggers once when Yard drops <= 35% HP from hostile fire
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202915, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true, mutators: ['storm_front'] });
  const w = m.world;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const turret = w.addBuilding('player', 'laser', Math.max(2, yard.tx + 4), yard.ty);
  const allyTank = w.unitsOf('player').find(u => u.weapon);
  allyTank.hp = allyTank.maxHp * 0.5;
  const foe = w.addUnit('enemy', 'apoc', yard.x + 3, yard.y);
  const credBefore = w.credits.player;

  const obsPre = observeWorldForSide(w, 'player');
  assert.equal(obsPre.lastStandAvailable, true, 'obs.lastStandAvailable starts true');
  assert.equal(obsPre.weather.current, 'clear');

  // Drop Yard to 30% HP via hostile damage -> triggers Last-Stand Overdrive!
  yard.hp = yard.maxHp * 0.36;
  applyDamage(w, yard, yard.maxHp * 0.08, 'shell', foe, { noFlank: true });
  assert.equal(w.lastStandUsed?.has('player'), true, 'Last-Stand triggers when Yard drops <= 35% HP');
  assert.ok(w.credits.player >= credBefore + 500, 'Last-Stand awards emergency war chest');
  assert.ok((allyTank.overclock || 0) >= 290, 'Last-Stand overclocks combat units for 10s');
  assert.ok(allyTank.hp > allyTank.maxHp * 0.65, 'Last-Stand field-heals combat units +25%');
  if (turret) assert.ok((turret.overcharged || 0) >= 290, 'Last-Stand overcharges defense turrets for 10s');

  // Must NOT trigger a second time
  const credAfter1 = w.credits.player;
  applyDamage(w, yard, 20, 'shell', foe, { noFlank: true });
  assert.equal(w.credits.player, credAfter1, 'Last-Stand triggers strictly once per commander');
  const obsPost = observeWorldForSide(w, 'player');
  assert.equal(obsPost.lastStandAvailable, false);
  assert.ok(obsPost.recentEvents.some(ev => ev.kind === 'lastStand' && ev.side === 'player'), 'lastStand recorded in recentEvents');

  // 2) Storm Front mutator fires alternating Ion Storm (50s) & Blizzard (100s) on non-arctic/non-maze map (plains)
  w.tickCount = 50 * 30 - 1;
  m.tick();
  assert.ok(w.ionStormTicks > 0 && w.weather === 'rain', 'storm_front launches Ion Storm at 50s on plains');
  const obsIon = observeWorldForSide(w, 'player');
  assert.ok(obsIon.weather.ionStormSec > 0, 'obs.weather reports live ionStormSec');

  w.tickCount = 100 * 30 - 1;
  m.tick();
  assert.ok(w.blizzardTicks > 0 && w.weather === 'snow', 'storm_front alternates to Polar Blizzard at 100s on plains');
  const obsBliz = observeWorldForSide(w, 'player');
  assert.ok(obsBliz.weather.blizzardSec > 0, 'obs.weather reports live blizzardSec');

  // 3) Smart Demo Bot choice selection picks fortress_drop when Yard is damaged, else spec_ops_drop
  const fakeObsLow = {
    ...obsPost,
    myBuildings: [{ id: yard.id, type: 'yard', hp: 400, maxHp: 1500, x: yard.x, y: yard.y }],
    rewards: { surgePct: 0, surgeReady: false, pendingChoice: { title: 'climax', options: CLIMAX_TACTICAL_CHOICES } },
  };
  const planLow = decideDemoBotActions(fakeObsLow, {});
  assert.equal(planLow.actions.find(a => a.type === 'pickChoice')?.id, 'fortress_drop', 'Demo Bot chooses fortress_drop when Yard < 75% HP');

  const fakeObsHealthy = {
    ...obsPost,
    myBuildings: [{ id: yard.id, type: 'yard', hp: 1500, maxHp: 1500, x: yard.x, y: yard.y }],
    rewards: { surgePct: 0, surgeReady: false, pendingChoice: { title: 'climax', options: CLIMAX_TACTICAL_CHOICES } },
  };
  const planHealthy = decideDemoBotActions(fakeObsHealthy, {});
  assert.equal(planHealthy.actions.find(a => a.type === 'pickChoice')?.id, 'spec_ops_drop', 'Demo Bot chooses spec_ops_drop when Yard is healthy');

  // 4) 1-Click Arena Rematch & Swap Sides preserves mutators/doctrines/demoBots and swaps factions cleanly
  const mgr = createArenaManager();
  try {
    const r1 = mgr.createMatchRoom({
      preset: 'agent_vs_agent',
      map: 'river',
      modeKey: 'apex',
      speed: 2,
      stepMode: true,
      demoBots: true,
      doctrines: 'random',
      mutators: ['storm_front', 'proto_war'],
    });
    const same = mgr.controlMatch(r1.id, { action: 'rematch', swapFactions: false });
    assert.notEqual(same.id, r1.id, 'Rematch creates a fresh match room');
    assert.equal(same.map, 'river');
    assert.equal(same.modeKey, 'apex');
    assert.deepEqual(same.mutators, ['proto_war', 'storm_front']);
    assert.equal(same.seats[0].faction, 'player');
    assert.equal(same.seats[0].demoBot, true, 'Rematch re-attaches Demo Bots');
    assert.ok(same.seats[0].doctrine, 'Rematch keeps Sub-Faction Generals active');

    const swapped = mgr.controlMatch(r1.id, { action: 'rematch', swapFactions: true });
    assert.equal(swapped.seats[0].faction, 'enemy', 'Swap-Sides rematch flips Seat 1 from Allied to Soviet');
    assert.equal(swapped.seats[1].faction, 'player', 'Swap-Sides rematch flips Seat 2 from Soviet to Allied');
  } finally {
    mgr.destroyAll();
  }

  // 5) EN zero-CJK check on all new Last-Stand & Storm Front strings
  const CJK = /[\u4e00-\u9fff]/;
  for (const zh of [
    '🔥 绝境背水一战！全军死守反击',
    '🔥 背水一战! +$500',
    '基地濒危激发终极斗志：全军与防御塔 10 秒超频过载 · 急救 +25% · 紧急军费 +$500',
    '⚠ 敌方主基地濒危触发「绝境背水一战」：敌军部队与防御塔 10 秒全面超频死守！',
    '⚡ 极端天象 · 离子风暴降临！能量武器 +15%，空中航速 -20%（12s）！',
    '❄ 极端天象 · 极地暴风雪来袭！全军视野 -2 格（12s）！',
  ]) {
    assert.equal(CJK.test(translateZhToEn(zh)), false, `EN translation must contain zero CJK for "${zh}"`);
  }
});

test('ARENA-16: Ace Mania Mutator, Flagship Slayer Bounty & Telemetry, Engineer Landmark Capture & Rematch Series Scoreboard', async () => {
  const { createArenaManager, decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');
  const { computeAceBounty, awardAceBounty } = await import('../src/sim/tricks.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');

  // 1) ace_mania mutator starts all combat units at Lv1 Veteran, promotes new builds, and doubles XP gain
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202916, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true, mutators: ['ace_mania'] });
  const w = m.world;
  const startTanks = w.unitsOf('player').filter(u => u.weapon);
  assert.ok(startTanks.length >= 2 && startTanks.every(u => u.level >= 1), 'ace_mania starts all combat units at >= Lv1 Veteran');
  assert.equal(w.xpBonusMul.player, 2, 'ace_mania doubles XP gain');
  const newPrism = w.addUnit('player', 'prism', 22, 22);
  assert.equal(newPrism.level, 1, 'newly built combat units spawn at Lv1 Veteran under ace_mania');
  w.addXp(newPrism, 220); // doubled -> +440 XP => total >= 680 => Lv2 Elite Ace!
  assert.equal(newPrism.level, 2, 'ace_mania 2× XP promotes unit to Lv2 Elite Ace rapidly');

  // 2) Flagship / Hero Slayer Bounty ($400 + +160 XP + flagshipKill combatLog + obs.visibleEnemies bounty)
  const foeGunship = w.addUnit('enemy', 'gunship', 25, 22);
  assert.equal(computeAceBounty(foeGunship), 400, 'Apex Flagship carries $400 Flagship Slayer Bounty');
  const obsEnemy = observeWorldForSide(w, 'player');
  const gsVis = obsEnemy.visibleEnemies.units.find(u => u.id === foeGunship.id);
  assert.equal(gsVis?.bounty, 400, 'Visible enemy Flagship exposes bounty=400 in Agent observation');

  const slayer = w.addUnit('player', 'cheetah', 24, 22);
  const slayerXp0 = slayer.xp;
  const cred0 = w.credits.player;
  const paid = awardAceBounty(w, foeGunship, slayer);
  assert.equal(paid, 400);
  assert.equal(w.credits.player, cred0 + 400, 'Slaying enemy Flagship pays $400 bounty');
  assert.ok(slayer.xp > slayerXp0, 'Slaying enemy Flagship awards bonus killer XP');
  const obsKill = observeWorldForSide(w, 'player');
  assert.ok(obsKill.recentEvents.some(ev => ev.kind === 'flagshipKill' && ev.victimType === 'gunship'), 'flagshipKill logged in recentEvents');

  // 3) Strategic Demo Bot: trains Engineer for neutral landmarks & captures with idle Engineer
  const fakeObsEng = {
    ...obsKill,
    myBuildings: [
      { id: 1, type: 'yard', hp: 1500, maxHp: 1500, x: 12, y: 12, queue: [] },
      { id: 2, type: 'barracks', hp: 800, maxHp: 800, x: 15, y: 12, queue: [] },
    ],
    myUnits: [{ id: 99, type: 'engineer', hp: 120, maxHp: 120, x: 16, y: 12, idle: true }],
    landmarks: [{ id: 500, type: 'derrick', x: 30, y: 30, owner: 'neutral', capturable: true }],
  };
  const planCap = decideDemoBotActions(fakeObsEng, {});
  assert.ok(
    planCap.actions.some(a => a.type === 'capture' && a.targetId === 500 && a.ids?.includes(99)),
    'Demo Bot dispatches idle Engineer to capture neutral Oil Derrick',
  );

  // 4) Arena Rematch Series Scoreboard increments Game No & preserves Team wins across Rematches
  const mgr = createArenaManager();
  try {
    const r1 = mgr.createMatchRoom({
      preset: 'agent_vs_agent', map: 'standard', modeKey: 'classic', stepMode: true, demoBots: true,
    });
    assert.deepEqual(mgr.serializeMatchSummary(r1).series, { gameNo: 1, winsByTeam: { 1: 0, 2: 0 } });
    // Force Red resign -> Team 1 (Blue) wins Game 1
    mgr.controlMatch(r1.id, { action: 'resign', side: 'enemy' });
    const s1 = mgr.serializeMatchSummary(r1);
    assert.equal(s1.winner, 'player');
    const r2 = mgr.controlMatch(r1.id, { action: 'rematch', swapFactions: true });
    assert.equal(r2.series.gameNo, 2, 'Rematch advances series to Game 2');
    assert.equal(r2.series.winsByTeam[1], 1, 'Rematch preserves Team 1 win from Game 1');
    assert.equal(r2.series.winsByTeam[2], 0);
  } finally {
    mgr.destroyAll();
  }

  // 5) EN zero-CJK parity check for Flagship Slayer Bounty strings
  const CJK = /[\u4e00-\u9fff]/;
  for (const zh of ['🏆 屠龙赏金 +$400!', '🏆 屠龙赏金 +$400!（额外充能战术狂热）']) {
    assert.equal(CJK.test(translateZhToEn(zh)), false, `EN translation zero CJK for "${zh}"`);
  }
});

test('ARENA-17: Full 13-Mutator Title Screen Parity, Chaos Skirmish Button & Crate Roll 8 (Orbital Overcharge)', async () => {
  const fs = await import('node:fs');
  const { SKIRMISH_MUTATORS } = await import('../src/sim/mutators.js');
  const { applyCrateReward } = await import('../src/sim/powers.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { applySubFactionDoctrine } = await import('../src/sim/doctrines.js');

  // 1) All 13 mutators exist in index.html #mutatorRow & both ZH/EN i18n.js mutatorOpts
  const html = fs.readFileSync('index.html', 'utf8');
  const i18nSrc = fs.readFileSync('src/i18n/i18n.js', 'utf8');
  assert.ok(SKIRMISH_MUTATORS.length >= 13, `Expected >= 13 mutators, got ${SKIRMISH_MUTATORS.length}`);
  for (const m of SKIRMISH_MUTATORS) {
    assert.ok(html.includes(`data-mut="${m.id}"`), `index.html #mutatorRow missing mutator "${m.id}"`);
    const matches = i18nSrc.match(new RegExp(`\\b${m.id}:\\s*\\[`, 'g')) || [];
    assert.ok(matches.length >= 2, `src/i18n/i18n.js mutatorOpts must define both ZH & EN for "${m.id}"`);
  }
  assert.ok(html.includes('id="chaosSkirmishBtn"'), 'index.html exposes 1-click #chaosSkirmishBtn');
  assert.ok(i18nSrc.includes('chaosSkirmishTitle') && i18nSrc.includes('CHAOS SKIRMISH'), 'EN/ZH localization present for Chaos Skirmish button');

  // 2) Supply Crate Roll 8 (Orbital Overcharge) resets Hero [W] CD, halves Power/Superweapon/Protocol CDs & boosts Surge
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202917, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  applySubFactionDoctrine(w, 'player', 'prism_div');
  const gs = w.addUnit('player', 'gunship', 30, 30);
  const picker = w.addUnit('player', 'cheetah', 32, 30);
  gs.skillCd = 600;
  w.powerCd.player.scan = 400;
  w.superCd.player = 1000;
  w.doctrineCd.player = 600;
  const surge0 = w.rewardsBySide.player.surge;

  const rolled = applyCrateReward(w, picker, { x: 32, y: 30 }, 8);
  assert.equal(rolled, 8);
  assert.equal(gs.skillCd, 0, 'Crate Roll 8 resets Hero/Flagship [W] Ultimate cooldown to 0');
  assert.equal(w.powerCd.player.scan, 200, 'Crate Roll 8 halves Commander Power cooldown');
  assert.equal(w.superCd.player, 500, 'Crate Roll 8 halves Superweapon cooldown');
  assert.equal(w.doctrineCd.player, 300, 'Crate Roll 8 halves Sub-Faction Protocol cooldown');
  assert.ok(w.rewardsBySide.player.surge >= surge0 + 50, 'Crate Roll 8 surges Tactical Overdrive meter (+35 + 18 crate)');

  // 3) sudden_tech mutator guarantees positive power surplus at tick 0 (zero instant blackout!)
  const mSudden = createMatch({ seed: 202918, map: 'maze', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true, mutators: ['sudden_tech'] });
  assert.equal(mSudden.world.power.player.low, false, 'sudden_tech must start with positive power surplus (no tick-0 blackout)');

  // 4) EN zero-CJK check on Crate Roll 8 strings
  const CJK = /[\u4e00-\u9fff]/;
  for (const zh of [
    '⚡ 轨道充能 · 冷却 -50%!',
    '📦 抢获轨道充能核心：全部英雄大招立刻刷新，支援/超武/子阵营协议冷却减半！',
  ]) {
    assert.equal(CJK.test(translateZhToEn(zh)), false, `EN zero CJK for "${zh}"`);
  }
});

test('ARENA-18: Drop-Zone 10s Pre-Spawn Countdown, Bot VIP Retreat & Midfield Staging, Gunship 3D Showcase & Spectator Hotkeys', async () => {
  const fs = await import('node:fs');
  const { decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');
  const { collectTheaterEventPill } = await import('../src/ui/hudSelectors.js');
  const { SUB_FACTIONS } = await import('../src/sim/doctrines.js');

  // 1) obs.nextObjectiveInSec + 10s pre-spawn HUD countdown pill (zero EN CJK)
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202918, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  const obsStart = observeWorldForSide(w, 'player');
  assert.equal(obsStart.nextObjectiveInSec, 60, 'obs.nextObjectiveInSec exposes 60s initial Drop-Zone timer');
  assert.equal(collectTheaterEventPill(w, true), null, 'Pre-spawn pill stays hidden when > 10s away');

  w.tickCount = w.nextObjectiveAt - 7 * 30; // 7s before Drop Zone!
  const pillEn = collectTheaterEventPill(w, true);
  const pillZh = collectTheaterEventPill(w, false);
  assert.equal(pillEn?.kind, 'objective', 'Pre-spawn countdown pill surfaces inside 10s window');
  assert.equal(pillEn?.title, 'DROP ZONE INBOUND');
  assert.equal(/[\u4e00-\u9fff]/.test(`${pillEn.title} ${pillEn.effect}`), false, 'Pre-spawn EN pill zero CJK');
  assert.ok(pillZh?.title.includes('战略空投'));

  // 2) Demo Bot pre-stages midfield when nextObjectiveInSec <= 12 AND retreats critically damaged Flagship (<35% HP)
  const obsPre = observeWorldForSide(w, 'player');
  assert.equal(obsPre.nextObjectiveInSec, 7);
  const stagePlan = decideDemoBotActions({
    ...obsPre,
    myArmySummary: { ...obsPre.myArmySummary, totalCombat: 4, idleCombat: 4 },
  }, {});
  assert.ok(
    stagePlan.actions.some(a => a.type === 'attackmove' && Math.abs(a.x - w.w * 0.5) <= 2),
    'Demo Bot stages combat forces toward midfield when Drop Zone is <= 12s away',
  );

  const lowGs = w.addUnit('player', 'gunship', 32, 32);
  lowGs.hp = Math.round(lowGs.maxHp * 0.25);
  const obsLow = observeWorldForSide(w, 'player');
  const retreatPlan = decideDemoBotActions(obsLow, {});
  assert.ok(
    retreatPlan.actions.some(a => a.type === 'retreatRepair' && a.ids?.includes(lowGs.id)),
    'Demo Bot pulls back critically damaged Flagship/Hero (< 35% HP) via retreatRepair',
  );

  // 3) Gunship 3D Title Screen showcase & skyborne doctrine parity
  const html = fs.readFileSync('index.html', 'utf8');
  const i18nSrc = fs.readFileSync('src/i18n/i18n.js', 'utf8');
  const depSrc = fs.readFileSync('src/render/deployment.js', 'utf8');
  assert.ok(html.includes('data-showcase="gunship"'), 'index.html #showcaseBar includes gunship');
  assert.ok(depSrc.includes("kind === 'gunship'"), 'deployment.js builds 3D turntable gunship model');
  assert.ok(i18nSrc.includes("gunship: 'GUNSHIP'") && i18nSrc.includes('DAWN PLASMA GUNSHIP'), 'EN showcase dossier present for gunship');
  assert.equal(SUB_FACTIONS.skyborne.showcase, 'gunship', 'Skyborne Wing showcases Dawn Gunship on turntable');

  // 4) Arena Controller spectator hotkeys cleanly register & unregister on stop()
  const acSrc = fs.readFileSync('src/app/arenaController.js', 'utf8');
  assert.ok(acSrc.includes("addEventListener('keydown', onSpectatorKey)"), 'Spectator hotkeys bound');
  assert.ok(acSrc.includes("removeEventListener('keydown', onSpectatorKey)"), 'Spectator hotkeys cleaned up on stop()');
});

test('ARENA-19: Classic RA2 Sell Survivors, 5th Orbital Recharge Drop Zone & 4-Way Agent Battle Royale (ffa_4p / human_ffa_4p)', async () => {
  const { createArenaManager } = await import('../server/arena/arenaManager.mjs');
  const { spawnDropZoneObjective } = await import('../src/sim/battleObjectives.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { applySubFactionDoctrine } = await import('../src/sim/doctrines.js');

  // 1) Classic RA2 Building-Sell Survival Squads
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202919, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  const pwr = w.addBuilding('player', 'power', 20, 20);
  const fac = w.addBuilding('player', 'factory', 26, 20);
  const ref = w.buildingsOf('player').find(b => b.type === 'refinery');
  const r0 = w.unitsOf('player').filter(u => u.type === 'rifle').length;
  const rk0 = w.unitsOf('player').filter(u => u.type === 'rocket').length;
  const eng0 = w.unitsOf('player').filter(u => u.type === 'engineer').length;

  assert.equal(w.cmdSell('player', pwr.id), true);
  assert.equal(w.unitsOf('player').filter(u => u.type === 'rifle').length, r0 + 1, 'Selling Power Plant spawns 1 survivor Rifleman');

  assert.equal(w.cmdSell('player', fac.id), true);
  assert.equal(w.unitsOf('player').filter(u => u.type === 'rifle').length, r0 + 2, 'Selling War Factory spawns 1 Rifleman');
  assert.equal(w.unitsOf('player').filter(u => u.type === 'rocket').length, rk0 + 1, 'Selling War Factory spawns 1 Rocket Trooper');

  assert.equal(w.cmdSell('player', ref.id), true);
  assert.equal(w.unitsOf('player').filter(u => u.type === 'engineer').length, eng0 + 1, 'Selling Refinery spawns 1 Engineer survivor');
  assert.equal(w.unitsOf('player').filter(u => u.type === 'rifle').length, r0 + 3, 'Selling Refinery also spawns 1 Rifleman survivor');

  // 2) 5th Drop-Zone Reward: supercharge (Orbital Recharge: Hero Ult reset + Power/Protocol -50% + Super -35s + 12s Map Reveal)
  applySubFactionDoctrine(w, 'player', 'prism_div');
  const gs = w.addUnit('player', 'gunship', 40, 40);
  gs.skillCd = 600;
  w.powerCd.player.scan = 400;
  w.doctrineCd.player = 600;
  w.upgrades.player.owned.add('super');
  w.superCd.player = 50 * 30;
  const scans0 = w.scans.length;
  const ob = spawnDropZoneObjective(w, 'supercharge');
  assert.equal(ob.reward, 'supercharge');
  const capper = w.addUnit('player', 'cheetah', ob.x, ob.y);
  capper.holdFire = true;
  for (const e of [...w.entities.values()]) { if (e.kind === 'unit' && e.side === 'enemy') w.killEntity(e); }
  for (let i = 0; i < 250; i++) m.tick();
  assert.equal(w.activeObjective, null);
  assert.equal(gs.skillCd, 0, 'supercharge Drop Zone resets Hero/Flagship [W] Ultimates');
  assert.ok(w.superCd.player <= 15 * 30, 'supercharge Drop Zone slashes Superweapon CD by 35s');
  assert.ok(w.scans.length > scans0, 'supercharge Drop Zone deploys 12s full-map reveal');
  const CJK = /[\u4e00-\u9fff]/;
  assert.equal(CJK.test(translateZhToEn('✦ 夺取「轨道超武充能信标」!')), false, 'EN supercharge FX zero CJK');

  // 3) 4-Way Agent Battle Royale (ffa_4p) & Human 4P FFA (human_ffa_4p) with 4 distinct teams, Demo Bots & deterministic sync
  const mgr = createArenaManager();
  try {
    const ffa = mgr.createMatchRoom({
      preset: 'ffa_4p', map: 'plains', modeKey: 'classic', seed: 444444, stepMode: true, demoBots: true, doctrines: 'random',
    });
    const sum = mgr.serializeMatchSummary(ffa);
    assert.equal(sum.seats.length, 4, 'ffa_4p creates 4 independent seats');
    assert.deepEqual(sum.seats.map(s => s.team), [1, 2, 3, 4], 'ffa_4p places all 4 seats on distinct opposing teams');
    assert.equal(sum.seats.every(s => s.demoBot && s.doctrine), true, 'ffa_4p equips all 4 seats with Demo Bots & Sub-Faction Generals');

    const sync = mgr.buildSyncPayload(ffa.id);
    const clientMatch = createMatch({
      seed: sync.config.seed, map: sync.config.map, mode: GAME_MODES[sync.config.modeKey],
      seats: sync.config.seats, fund: sync.config.fund, limit: sync.config.limit,
      allowMultiHuman: true, spectate: true, mutators: sync.config.mutators,
    });
    assert.equal(computeWorldHash(clientMatch.world), sync.hash, '4P FFA client sync hash is bit-exact');

    // Step 45 ticks so all 4 Demo Bots act cleanly in 4-way FFA
    mgr.advanceTicks(ffa, 45);
    assert.ok(mgr.serializeMatchSummary(ffa).tick === 45);

    const hffa = mgr.createMatchRoom({ preset: 'human_ffa_4p', map: 'plains', stepMode: true, demoBots: true });
    const hSum = mgr.serializeMatchSummary(hffa);
    assert.equal(hSum.seats[0].controller, 'human', 'human_ffa_4p assigns Seat 1 to Human Commander');
    assert.equal(hSum.seats.slice(1).every(s => s.controller === 'agent' && s.demoBot), true, 'human_ffa_4p populates 3 rival Demo Bot Agents');
  } finally {
    mgr.destroyAll();
  }
});

test('ARENA-20: Esports Play-by-Play Event Cards, 4P FFA Caster Bar Top-2 Leaders, Multi-Corner Bot AI, Kill-Streak Ace Bounty & Curated Showdowns', async () => {
  const fs = await import('node:fs');
  const { createArenaManager, decideDemoBotActions } = await import('../server/arena/arenaManager.mjs');
  const { collectCasterSummary } = await import('../src/ui/hudSelectors.js');
  const { computeAceBounty, awardAceBounty } = await import('../src/sim/tricks.js');
  const { spawnDropZoneObjective } = await import('../src/sim/battleObjectives.js');
  const { maybeTriggerLastStand } = await import('../src/sim/rewards.js');

  const CJK = /[\u4e00-\u9fff]/;

  // 1) Escalating Kill-Streak Ace Bounty (preserves Lv2=500, Flagship=400, Boss=750, rookie=0, scales >=5 kills up to +400)
  assert.equal(computeAceBounty({ kind: 'unit', type: 'cheetah', level: 0, kills: 0 }), 0);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'cheetah', level: 2, kills: 0 }), 500);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'cheetah', level: 2, kills: 5 }), 600);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'cheetah', level: 2, kills: 8 }), 700);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'cheetah', level: 2, kills: 15 }), 900);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'gunship', level: 0, kills: 0 }), 400);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'gunship', level: 0, kills: 8 }), 600);
  assert.equal(computeAceBounty({ kind: 'unit', type: 'apoc', isBoss: true, level: 2, kills: 20 }), 750);

  // 2) Play-by-Play Esports Event Cards flushed into room.thoughts (flagshipKill, lastStand, objective claimed, elimination)
  const mgr = createArenaManager();
  try {
    const ffa = mgr.createMatchRoom({
      preset: 'ffa_4p', map: 'plains', modeKey: 'classic', seed: 444420, stepMode: true, demoBots: true, doctrines: 'random',
    });
    const w = ffa.match.world;
    const s1 = ffa.seatMeta[0].side;
    const s2 = ffa.seatMeta[1].side;
    const s3 = ffa.seatMeta[2].side;
    const s4 = ffa.seatMeta[3].side;

    // Trigger Flagship Kill event
    const killer = w.addUnit(s1, 'cheetah', 30, 30);
    const victim = w.addUnit(s2, 'gunship', 31, 30);
    awardAceBounty(w, victim, killer);

    // Trigger Last-Stand Overdrive event
    const s2Yard = w.buildingsOf(s2).find(b => b.type === 'yard');
    s2Yard.hp = Math.round(s2Yard.maxHp * 0.25);
    maybeTriggerLastStand(w, s2Yard, killer);

    // Trigger Drop-Zone Claimed event
    const ob = spawnDropZoneObjective(w, 'supercharge');
    for (const e of [...w.entities.values()]) {
      if (e.kind === 'unit' && e.side !== s3 && Math.hypot(e.x - ob.x, e.y - ob.y) <= ob.radius + 4) w.killEntity(e);
    }
    const cap = w.addUnit(s3, 'cheetah', ob.x, ob.y);
    cap.holdFire = true;
    ob.capturingSide = s3;
    ob.progress = ob.goal - 1;

    // Trigger Elimination of Seat 4
    w.eliminated.add(s4);

    mgr.advanceTicks(ffa, 2);

    const events = ffa.thoughts.filter(t => t.kind === 'event');
    assert.ok(events.some(e => e.thought.includes('destroyed') && Number.isFinite(e.x)), 'Flagship kill card emitted with coords');
    assert.ok(events.some(e => e.thought.includes('LAST STAND') && Number.isFinite(e.x)), 'Last Stand card emitted with coords');
    assert.ok(events.some(e => e.thought.includes('captured Drop Zone') && Number.isFinite(e.x)), 'Drop Zone capture card emitted with coords');
    assert.ok(events.some(e => e.thought.includes('ELIMINATED')), 'Elimination card emitted');
    for (const ev of events) {
      assert.equal(CJK.test(ev.thought), false, `EN Play-by-Play event must contain zero CJK: "${ev.thought}"`);
      assert.ok(ev.thoughtZh && ev.thoughtZh.length > 4, 'ZH Play-by-Play event populated');
    }

    // 3) 4P FFA Caster Bar ranks Top-2 surviving leaders (even when Team 3 & Team 1 outrank Team 2, and excludes eliminated Team 4!)
    w.credits[s3] = 25000;
    w.addUnit(s3, 'titan', 40, 40);
    w.addUnit(s3, 'titan', 41, 40);
    w.credits[s4] = 99999; // eliminated seat MUST be excluded when >= 2 teams are alive!
    const casterEn = collectCasterSummary(w, true);
    const casterZh = collectCasterSummary(w, false);
    assert.ok(casterEn && casterZh, 'collectCasterSummary succeeds on 4P FFA');
    assert.equal(casterEn.left.leadSide, s3, 'Top surviving Team 3 leads 4P FFA Caster Bar');
    assert.notEqual(casterEn.left.leadSide, s4, 'Eliminated Team 4 excluded from Top-2 living leaders');
    assert.notEqual(casterEn.right.leadSide, s4, 'Eliminated Team 4 excluded from runner-up slot');
    assert.equal(casterEn.modeTag, '3/4P FFA TOP 2', 'EN modeTag shows living count & TOP 2');
    assert.equal(CJK.test(`${casterEn.modeTag} ${casterEn.left.name} ${casterEn.right.name}`), false, 'EN 4P FFA Caster Bar zero CJK');
    assert.ok(casterZh.modeTag.includes('3/4方混战前二'), 'ZH modeTag shows living count & 前二');

    // 4) Multi-Corner Demo Bot AI rotates across rival corners when pushing blind in 4P FFA
    const obsMulti = observeWorldForSide(w, s1);
    const mem = { cornerIdx: 0 };
    const p1 = decideDemoBotActions({
      ...obsMulti,
      enemies: [s2, s3, s4],
      visibleEnemies: { buildings: [], units: [] },
      myArmySummary: { ...obsMulti.myArmySummary, totalCombat: 6, idleCombat: 6 },
      activeObjective: undefined,
      crates: [],
      wrecks: [],
    }, mem);
    const atk1 = p1.actions.find(a => a.type === 'attackmove' && a.ids === 'combat');
    assert.ok(atk1, '4P FFA bot issues combat assault');
    assert.equal(mem.cornerIdx, 1, '4P FFA bot advances cornerIdx for next opposing corner');
  } finally {
    mgr.destroyAll();
  }

  // 5) 3 Curated Arcade Showdowns present in index.html & both ZH/EN i18n.js
  const html = fs.readFileSync('index.html', 'utf8');
  const i18nSrc = fs.readFileSync('src/i18n/i18n.js', 'utf8');
  for (const id of ['royale_heroes', 'doomsday_storm', 'ace_prototypes']) {
    assert.ok(html.includes(`data-showdown="${id}"`), `index.html missing showdown button "${id}"`);
    const matches = i18nSrc.match(new RegExp(`\\b${id}:`, 'g')) || [];
    assert.ok(matches.length >= 2, `src/i18n/i18n.js must localize showdown "${id}" in both ZH & EN`);
  }
});

test('ARENA-21: LLM build-item Forgiveness, Vanguard Shield & Aegis Buff, Ace Kill-Spree Cards & #swTimers/#casterBar Zero-Overlap', async () => {
  const { createArenaManager } = await import('../server/arena/arenaManager.mjs');
  const { normalizeAgentAction } = await import('../src/sim/agentProtocol.js');
  const { applySubFactionDoctrine, castDoctrineProtocol } = await import('../src/sim/doctrines.js');
  const { translateZhToEn } = await import('../src/i18n/i18nCatalog.js');
  const { layoutTopLeftHud } = await import('../src/ui/hudDockActions.js');

  const CJK = /[\u4e00-\u9fff]/;

  // 1) LLM zero-friction build/construct normalization (fixes {type:'build', item:'power'} trap!)
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202921, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  assert.deepEqual(normalizeAgentAction(w, 'player', { type: 'build', item: 'power' }).cmd, { type: 'produce', item: 'power' });
  assert.deepEqual(normalizeAgentAction(w, 'player', { type: 'build', building: 'barracks' }).cmd, { type: 'produce', item: 'barracks', building: 'barracks' });
  assert.deepEqual(normalizeAgentAction(w, 'player', { type: 'construct', unit: 'cheetah', n: 2 }).cmd, { type: 'produce', item: 'cheetah', unit: 'cheetah', n: 2 });
  assert.deepEqual(normalizeAgentAction(w, 'player', { type: 'build' }).cmd, { type: 'placeNearBase' });

  // 2) Allied Hero Vanguard 120 Prism Shield + Aegis Armored Nanite Dome combat counter-buff
  applySubFactionDoctrine(w, 'player', 'aegis_armor');
  const van = w.addUnit('player', 'vanguard', 25, 25);
  assert.equal(van.maxShield, 120, 'Vanguard starts with 120 Prism Deflector Shield');
  assert.equal(van.shield, 120);
  van.hp = 200;
  van.shield = 10;
  w.doctrineCd.player = 0;
  assert.equal(castDoctrineProtocol(w, 'player', van.x, van.y), true);
  assert.equal(van.shield, 120, 'Nanite Repair Dome refills Vanguard shield');
  assert.ok(van.hp >= 400, 'Nanite Repair Dome heals +220 HP');
  assert.ok((van.overclock || 0) >= 100, 'Nanite Repair Dome grants 3.5s Aegis Overclock');
  assert.ok((van.ironCurtain || 0) >= 70, 'Nanite Repair Dome grants 2.5s Fortified Shield');

  // 3) 5-Kill & 10-Kill Ace Rampage Spree (combatLog + obs.recentEvents + Arena Mind Feed golden event card + EN purity)
  const mgr = createArenaManager();
  try {
    const room = mgr.createMatchRoom({ preset: 'agent_vs_agent', map: 'plains', modeKey: 'classic', seed: 55521, stepMode: true, demoBots: true });
    const rw = room.match.world;
    const ace = rw.addUnit('player', 'vanguard', 36, 36);
    ace.kills = 4;
    const f5 = rw.addUnit('enemy', 'rifle', 37, 36);
    rw.killEntity(f5, ace);
    ace.kills = 9;
    const f10 = rw.addUnit('enemy', 'rifle', 37, 36);
    rw.killEntity(f10, ace);
    mgr.advanceTicks(room, 1);

    const obs = observeWorldForSide(rw, 'player');
    assert.ok(obs.recentEvents.some(ev => ev.kind === 'killSpree' && ev.kills === 5), 'obs.recentEvents includes 5-kill spree');
    assert.ok(obs.recentEvents.some(ev => ev.kind === 'killSpree' && ev.kills === 10), 'obs.recentEvents includes 10-kill spree');
    const spreeCards = room.thoughts.filter(t => t.kind === 'event' && t.thought.includes('KILL'));
    assert.equal(spreeCards.length, 2, 'Both 5-kill and 10-kill rampages emit Play-by-Play Event Cards');
    for (const c of spreeCards) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y), 'Kill-spree card carries click-to-jump coordinates');
      assert.equal(CJK.test(c.thought), false, `EN kill-spree card zero CJK: "${c.thought}"`);
      assert.ok(c.thoughtZh.includes('连斩'), 'ZH kill-spree card localized');
    }
    assert.equal(CJK.test(translateZhToEn('🔥 5连斩狂暴!')), false);
    assert.equal(CJK.test(translateZhToEn('👑 10连斩战神!')), false);
  } finally {
    mgr.destroyAll();
  }

  // 4) layoutTopLeftHud clears #swTimers cleanly below #casterBar when top-center overlaps top-left
  const makeBox = (wPx, hPx, hidden = false) => ({ hidden, offsetWidth: wPx, offsetHeight: hPx, style: {} });
  const nodes = {
    canvasWrap: { clientWidth: 1020, clientHeight: 720 },
    casterBar: makeBox(740, 86, false), // leftEdge = (1020-740)/2 = 140 < 224!
    swTimers: makeBox(190, 96, false),
    evaComms: makeBox(280, 108, false),
  };
  const tops = layoutTopLeftHud({ getElementById: id => nodes[id] || null });
  assert.ok(tops.swTimers >= 104, `swTimers (${tops.swTimers}) must clear below casterBar (10+86+8=104)`);
  assert.ok(tops.evaComms >= tops.swTimers + 96 + 8, `evaComms (${tops.evaComms}) must stack below swTimers`);
});

test('ARENA-22: HDR PostFX NaN/Inf Black-Box Guard, Explosion Atlas Clipping, #overlay > #arenaHud Z-Index, REST /wait, CamelCase Aliases & Aegis Balance', async () => {
  const fs = await import('node:fs');
  const { POSTFX_SHADERS } = await import('../src/engine/render3d/postfx.js');
  const { normalizeAgentAction } = await import('../src/sim/agentProtocol.js');
  const { SUB_FACTIONS, applySubFactionDoctrine } = await import('../src/sim/doctrines.js');

  // 1) HDR PostFX finite sanitizer present across all 3 passes (blocks NaN/Inf Bloom black square)
  for (const [name, src] of Object.entries(POSTFX_SHADERS)) {
    assert.ok(src.includes('sanitizeHdr('), `PostFX ${name} shader must sanitize NaN/Inf HDR values`);
  }
  const partSrc = fs.readFileSync('src/engine/render3d/particles.js', 'utf8');
  assert.ok(partSrc.includes("c.globalCompositeOperation = 'destination-in'"), 'explosionAtlas soft-feathers frame edges to eliminate square borders');

  // 2) #overlay z-index strictly > #arenaHud z-index & arenaController hides #arenaHud when #overlay opens
  const styleCss = fs.readFileSync('css/style.css', 'utf8');
  const battleCss = fs.readFileSync('css/battle.css', 'utf8');
  const overlayZ = Number(styleCss.match(/#overlay\s*\{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  const arenaZ = Number(battleCss.match(/#arenaHud\s*\{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  assert.ok(overlayZ > arenaZ && overlayZ >= 45, `#overlay z-index (${overlayZ}) must strictly exceed #arenaHud (${arenaZ})`);
  const acSrc = fs.readFileSync('src/app/arenaController.js', 'utf8') + fs.readFileSync('src/app/arenaHudRenderer.js', 'utf8');
  assert.ok(acSrc.includes('isDebriefOverlayOpen') && acSrc.includes('arenaDebriefRematch'), 'arenaController hides #arenaHud on debrief & injects Rematch controls');

  // 3) Case-insensitive & camelCase command normalization (attackMove, superStrike, unitSkill, doctrineProtocol, etc.)
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202922, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, spectate: true });
  const w = m.world;
  assert.equal(normalizeAgentAction(w, 'player', { type: 'attackMove', ids: 'combat', x: 50, y: 50 }).cmd?.type, 'attackmove');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'ATTACK_MOVE', ids: 'combat', x: 50, y: 50 }).cmd?.type, 'attackmove');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'superStrike', x: 50, y: 50 }).cmd?.type, 'superstrike');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'placenearbase' }).cmd?.type, 'placeNearBase');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'retreatrepair', ids: 'combat' }).cmd?.type, 'retreatRepair');
  assert.equal(normalizeAgentAction(w, 'player', { type: 'doctrineprotocol', x: 20, y: 20 }).cmd?.type, 'doctrineProtocol');

  // 4) Aegis Armored early balance parity (-15% armorMul, 2 bonus Cheetahs, EN zero CJK)
  assert.equal(SUB_FACTIONS.aegis_armor.armorMul, 0.85);
  assert.equal(SUB_FACTIONS.aegis_armor.bonusUnits.length, 2);
  assert.equal(/[\u4e00-\u9fff]/.test(SUB_FACTIONS.aegis_armor.perkEn), false);
  applySubFactionDoctrine(w, 'player', 'aegis_armor');
  assert.ok(w.unitsOf('player').filter(u => u.type === 'cheetah').length >= 4, 'aegis_armor fields 2 bonus Cheetahs on top of base start');

  // 5) REST POST /api/arena/matches/:id/wait works in stepMode & returns fresh observation
  const srv = createAgentArenaServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await srv.start();
  const base = `http://127.0.0.1:${port}`;
  try {
    const created = await (await fetch(`${base}/api/arena/matches`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'agent_vs_agent', map: 'plains', stepMode: true, demoBots: true, autoStart: true }),
    })).json();
    const waited = await (await fetch(`${base}/api/arena/matches/${created.id}/wait`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ side: 'player', ticks: 45 }),
    })).json();
    assert.equal(waited.tick, 45, 'REST POST /wait advances stepMode match and returns fresh observation');
    assert.equal(waited.side, 'player');
  } finally {
    await srv.close();
  }
});

test('ARENA-23: Livestream Broadcast Mode, Auto-Next Map Rotation, Endgame Satellite Sweep, Thinking Indicator & Realistic Military PBR Guard', async () => {
  const fs = await import('node:fs');
  const { createArenaManager } = await import('../server/arena/arenaManager.mjs');
  const { buildCadTank, buildCadVanguard } = await import('../src/render/equipmentModels.js');
  const { buildHeroApoc, buildHeroGunship, buildHeroTitan } = await import('../src/render/heroModels.js');

  // 1) Broadcast UI & URL parameter wiring
  const html = fs.readFileSync('index.html', 'utf8');
  for (const id of ['arenaBroadcastBtn', 'arenaAutoNextBtn', 'arenaObsCopyBtn', 'arenaLiveCaption']) {
    assert.ok(html.includes(`id="${id}"`), `index.html exposes livestream element #${id}`);
  }
  const mainSrc = fs.readFileSync('src/main.js', 'utf8');
  assert.ok(mainSrc.includes("get('broadcast')") && mainSrc.includes("get('autonext')"), 'src/main.js parses broadcast & autonext OBS URL params');
  const battleCss = fs.readFileSync('css/battle.css', 'utf8');
  assert.ok(battleCss.includes('body.arena-broadcast') && battleCss.includes('#arenaLiveCaption'), 'battle.css defines clean Broadcast Mode & lower-third caption styles');

  // 2) Auto-Next Map Rotation, Seat Thinking Pulse & Anti-Stalemate Endgame Satellite Sweep
  let capturedBundle = null;
  const mgr = createArenaManager({ onBundle: (_room, b) => { capturedBundle = b; } });
  try {
    const r1 = mgr.createMatchRoom({
      preset: 'ffa_4p',
      map: 'plains',
      modeKey: 'classic',
      seed: 202923,
      stepMode: true,
      demoBots: false,
    });
    // Seat thinking flag present in emitted bundles (submitActions triggers emitBundle)
    mgr.advanceTicks(r1, 5);
    mgr.submitActions(r1.id, { side: 'player', thought: 'Opening scout', actions: [] });
    assert.ok(Array.isArray(capturedBundle?.seats) && capturedBundle.seats.length === 4, 'bundle includes 4 FFA seats');
    assert.equal(typeof capturedBundle.seats[0].thinking, 'boolean', 'bundle seat reports boolean thinking pulse');

    // Rotate map on rematch
    const r2 = mgr.controlMatch(r1.id, { action: 'rematch', rotateMap: true });
    assert.notEqual(r2.map, 'plains', `rotateMap advances map from plains -> ${r2.map}`);
    assert.equal(r2.map, 'urban', 'rotateMap follows deterministic stream map cycle (plains -> urban)');
    const r3 = mgr.controlMatch(r2.id, { action: 'rematch', rotateMap: true });
    assert.equal(r3.map, 'river', 'rotateMap advances urban -> river');

    // Anti-stalemate Endgame Satellite Sweep after 90s when a side loses Yard & MCV (<=2 buildings)
    const rw = r1.match.world;
    for (const e of [...rw.entities.values()]) {
      if (e.side === 'enemy' && (e.type === 'yard' || e.type === 'mcv' || e.kind === 'building')) {
        rw.killEntity(e);
      }
    }
    // Keep 1 lone surviving enemy unit hiding in a corner
    const hider = rw.addUnit('enemy', 'rifle', 68, 68);
    assert.ok(!hider.dead);
    rw.tickCount = 90 * 30 - 1;
    mgr.advanceTicks(r1, 2);
    assert.ok(rw._endgameSwept?.has('enemy'), 'tickEndgameSweep triggers satellite sweep for homeless side after 90s');
    assert.ok(rw.scans.some(sw => sw.side === 'player' && sw.ttl >= 290), 'Satellite sweep reveals homeless survivor to remaining hostiles');
    const sweepCard = r1.thoughts.find(t => t.kind === 'event' && t.thought.includes('Endgame Satellite Sweep'));
    assert.ok(sweepCard, 'Endgame sweep emits Play-by-Play Event Card');
    assert.equal(/[\u4e00-\u9fff]/.test(sweepCard.thought), false, `EN endgameSweep card zero CJK: "${sweepCard.thought}"`);
    assert.ok(sweepCard.thoughtZh.includes('终局决战雷达'), 'ZH endgameSweep card localized');
  } finally {
    mgr.destroyAll();
  }

  // 3) Realistic Military PBR Material Guard (zero glossy plastic double-roughness or glowing painted armor)
  const heroSrc = fs.readFileSync('src/render/heroModels.js', 'utf8');
  assert.ok(heroSrc.includes("import { hullPlatePbr } from './militaryTextures.js'"), 'heroModels.js uses 512px hullPlatePbr military welded armor');
  assert.equal(/rim:\s*P\.paint/.test(heroSrc), false, 'heroModels.js must NOT apply fake emissive rim glow to painted steel armor');
  const texSrc = fs.readFileSync('src/render/textures.js', 'utf8');
  assert.ok(texSrc.includes('let rough = 0.78'), 'armorPbr base roughness calibrated to matte CARC 0.78');

  for (const [label, grp] of [
    ['cheetah', buildCadTank('player', false)],
    ['tyrant', buildCadTank('enemy', true)],
    ['vanguard', buildCadVanguard('player')],
    ['apoc', buildHeroApoc('enemy')],
    ['gunship', buildHeroGunship('player')],
    ['titan', buildHeroTitan('player')],
  ]) {
    let checked = 0;
    grp.traverse(obj => {
      const m = obj.material;
      if (!obj.isMesh || !m || !m.isMeshStandardMaterial) return;
      const isEmissiveOptic = m.emissive && m.emissive.getHex() !== 0;
      const isCockpitGlass = m.roughness <= 0.18 && m.metalness >= 0.80 && m.color.r < 0.28 && m.color.g < 0.28 && m.color.b < 0.35;
      if (isEmissiveOptic || isCockpitGlass) return; // optical lenses / reactor cores / dark cockpit glass can be shiny
      if (m.metalness <= 0.45) {
        // Painted armor / matte dark parts must NOT be glossy plastic (roughness >= 0.75)
        assert.ok(m.roughness >= 0.75, `${label} painted/matte material roughness (${m.roughness}) must be >= 0.75 (anti-plastic guard)`);
        assert.ok((m.envMapIntensity ?? 1) <= 0.85, `${label} painted armor envMapIntensity (${m.envMapIntensity}) must stay <= 0.85`);
        checked++;
      } else {
        // Bare steel / gunmetal / chrome parts should remain satin/brushed (>= 0.30), never blinding 1.6+ plastic mirror
        assert.ok(m.roughness >= 0.30, `${label} metal material roughness (${m.roughness}) must be >= 0.30`);
        assert.ok((m.envMapIntensity ?? 1) <= 1.25, `${label} metal envMapIntensity (${m.envMapIntensity}) must stay <= 1.25`);
        checked++;
      }
    });
    assert.ok(checked >= 3, `${label} inspected >= 3 physical PBR armor/metal materials`);
  }
});

test('ARENA-24: Vehicle-Lane Base Placement, Anti-Clack Audio Culling, Distinct 6-Map Biomes & Camera-Synced Pro Broadcast Caster', async () => {
  const fs = await import('node:fs');
  const { BIOMES } = await import('../src/data/biomePalettes.js');
  const { makePinkNoiseBuffer, makeWhiteNoiseBuffer } = await import('../src/engine/audioMixer.js');
  const { Sound } = await import('../src/audio/audio.js');
  const { createBroadcastCasterState, evaluateBroadcastBeats } = await import('../server/arena/broadcastCaster.mjs');

  // 1) Smart Vehicle-Lane Placement on tight urban map keeps driving aisles between War Factory and neighbors
  const seats = makeDuelSeats();
  const m = createMatch({ seed: 202924, map: 'urban', mode: GAME_MODES.classic, seats, fund: 15000, allowMultiHuman: true, spectate: true });
  const w = m.world;
  for (const bType of ['power', 'barracks', 'refinery', 'factory', 'radar', 'power']) {
    w.sides.player.placing = bType;
    assert.equal(w.cmdPlaceNearBase('player'), true, `cmdPlaceNearBase places ${bType} cleanly on urban`);
  }
  const pBlds = w.buildingsOf('player');
  const fac = pBlds.find(b => b.type === 'factory');
  assert.ok(fac, 'War Factory placed');
  const touchingFac = pBlds.filter(other => {
    if (other.id === fac.id) return false;
    const gx = Math.max(0, Math.max(other.tx - (fac.tx + fac.w), fac.tx - (other.tx + other.w)));
    const gy = Math.max(0, Math.max(other.ty - (fac.ty + fac.h), fac.ty - (other.ty + other.h)));
    return Math.max(gx, gy) === 0;
  });
  assert.equal(touchingFac.length, 0, `War Factory must preserve >=1-tile vehicle egress lane on urban (found ${touchingFac.length} touching buildings)`);

  // 2) Anti-Clack Audio: seamless loop buffer wrap + off-screen micro-event culling + zero 9200Hz harsh tick
  const mockCtx = {
    sampleRate: 44100,
    currentTime: 10,
    createBuffer: (_ch, len) => {
      const data = new Float32Array(len);
      return { length: len, getChannelData: () => data };
    },
  };
  for (const buf of [makeWhiteNoiseBuffer(mockCtx, 0.5), makePinkNoiseBuffer(mockCtx, 0.5)]) {
    const arr = buf.getChannelData(0);
    assert.ok(Math.abs(arr[arr.length - 1] - arr[0]) < 0.08, 'Looping noise buffer ends seamlessly near start sample (zero click seam)');
  }
  const snd = new Sound();
  snd.ctx = mockCtx;
  const played = [];
  snd.play = (e) => { played.push(e); };
  snd.drain([
    { type: 'hitMat', x: 88, y: 88, armor: 'heavy', mult: 0.4 }, // far off-screen from cam (20,20) -> MUST CULL
    { type: 'shot', w: 'mg', x: 86, y: 86 },                     // far off-screen -> MUST CULL
    { type: 'hitMat', x: 24, y: 22, armor: 'heavy', mult: 1.0 }, // near cam -> PLAY
    { type: 'hitMat', x: 25, y: 22, armor: 'heavy', mult: 1.0 }, // same ms & bucket -> throttled by 240ms gap
    { type: 'superLaunch', x: 88, y: 88, kind: 'nuke' },         // global epic event -> MUST PLAY even far away
  ], { x: 20, y: 20, dist: 20 });
  assert.equal(played.length, 2, 'Off-screen micro clatter culled & rapid hitMat throttled, while near hitMat & global superLaunch play');
  assert.equal(played[0].type, 'hitMat');
  assert.equal(played[1].type, 'superLaunch');
  const synthSrc = fs.readFileSync('src/audio/audioSynth.js', 'utf8');
  assert.equal(synthSrc.includes('freq: 9200'), false, 'Harsh 9200Hz 16th-note click noise removed from music sequencer');

  // 3) Distinct 6-Map Visual Biome Identity (well-separated color palettes + shader map styles)
  const mapKeys = ['standard', 'river', 'maze', 'plains', 'urban', 'arctic'];
  for (let i = 0; i < mapKeys.length; i++) {
    for (let j = i + 1; j < mapKeys.length; j++) {
      const a = BIOMES[mapKeys[i]].grassTint;
      const b = BIOMES[mapKeys[j]].grassTint;
      const distRgb = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      assert.ok(distRgb >= 0.14, `Biomes ${mapKeys[i]} vs ${mapKeys[j]} must have distinct grassTint separation (got ${distRgb.toFixed(3)})`);
    }
  }
  const terrSrc = fs.readFileSync('src/render/terrain.js', 'utf8');
  assert.ok(terrSrc.includes('uMapStyle') && terrSrc.includes('inPlaza') && terrSrc.includes('drift'), 'terrain.js renders distinct asphalt/glacier/volcanic/steppe map visuals');

  // 4) Camera-Synced Pro Esports Broadcast Caster (Skirmish, Base Raid, Clutch Reversal, Macro Intent)
  const CJK = /[\u4e00-\u9fff]/;
  const casterState = createBroadcastCasterState();
  const names = { player: 'Blue-Aegis', enemy: 'Red-Iron' };
  const nameOf = s => names[s] || s;

  // 4a) Midfield Skirmish detection
  const c1 = w.addUnit('player', 'cheetah', 46, 48);
  const c2 = w.addUnit('player', 'cheetah', 47, 48);
  const t1 = w.addUnit('enemy', 'tyrant', 50, 48);
  const t2 = w.addUnit('enemy', 'tyrant', 51, 48);
  c1.targetId = t1.id; c2.targetId = t2.id; t1.targetId = c1.id; t2.targetId = c2.id;
  w.tickCount = 30 * 30;
  const skBeats = evaluateBroadcastBeats(w, casterState, { nameOf });
  assert.ok(skBeats.some(b => b.tag === 'SKIRMISH' && Number.isFinite(b.x) && b.holdSec >= 4.5), 'Caster detects midfield Skirmish with exact camera coords');
  for (const b of skBeats) {
    assert.equal(CJK.test(b.thought), false, `EN caster beat zero CJK: "${b.thought}"`);
    assert.ok(b.thoughtZh && b.tagZh, 'ZH caster beat & tag populated');
  }

  // 4b) Base Raid detection
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  c1.targetId = c2.targetId = t1.targetId = t2.targetId = null;
  w.addUnit('player', 'cheetah', eYard.x - 4, eYard.y);
  w.addUnit('player', 'cheetah', eYard.x - 3, eYard.y + 1);
  w.tickCount = 60 * 30;
  const raidBeats = evaluateBroadcastBeats(w, casterState, { nameOf });
  assert.ok(raidBeats.some(b => b.tag === 'BASE RAID' && Math.hypot(b.x - eYard.x, b.y - eYard.y) < 12), 'Caster detects Base Raid and locks onto defender HQ sector');

  // 4c) Clutch Reversal detection (low-HP Titan wipes 2 attackers)
  const titan = w.addUnit('player', 'titan', 48, 48);
  titan.hp = Math.round(titan.maxHp * 0.30);
  titan.targetId = t1.id;
  w.stats.player.kills += 2;
  w.tickCount = 90 * 30;
  const revBeats = evaluateBroadcastBeats(w, casterState, { nameOf });
  assert.ok(revBeats.some(b => b.tag === 'CLUTCH REVERSAL' && Math.hypot(b.x - 48, b.y - 48) < 4), 'Caster detects low-HP Clutch Reversal with exact hero coordinates');

  // 4d) Director Camera Sync wiring across arenaController + arenaBroadcastCam + arenaHudRenderer
  const acSrc = fs.readFileSync('src/app/arenaController.js', 'utf8')
    + fs.readFileSync('src/app/arenaBroadcastCam.js', 'utf8')
    + fs.readFileSync('src/app/arenaHudRenderer.js', 'utf8');
  assert.ok(acSrc.includes('syncToBeat') && acSrc.includes('alc-cam-sync'), 'arenaController locks Auto-Cam directly onto narrated caster beats');
});
