import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { createLanServer } from '../server/lanServer.mjs';
import { createAgentArenaServer } from '../server/agentServer.mjs';
import { createArenaManager } from '../server/arena/arenaManager.mjs';
import { resolveActiveLiveMatch } from '../server/live/liveBridge.mjs';
import { attachWebSocket } from '../server/shared/wsFrame.mjs';
import { createArenaController } from '../src/app/arenaController.js';

function encodeClientWsFrame(text, opcode = 0x1) {
  const payload = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | payload.length;
    mask.copy(header, 2);
  } else {
    header = Buffer.alloc(8);
    header[0] = 0x80 | opcode;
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
          async waitFor(pred, timeoutMs = 2500) {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              while (messages.length) {
                const m = messages.shift();
                if (pred(m)) return m;
              }
              const rem = Math.max(20, deadline - Date.now());
              const next = await new Promise((res, rej) => {
                const t = setTimeout(() => rej(new Error('WS waitFor timeout')), rem);
                waiters.push(m => { clearTimeout(t); res(m); });
              });
              if (pred(next)) return next;
            }
            throw new Error('WS waitFor deadline exceeded');
          },
          close() { try { sock.destroy(); } catch { /* ignore */ } },
        });
      }
      parseFrames();
    });
    sock.on('error', reject);
  });
}

test('Phase 24 P1-1: LAN early-leave triggers AI takeover without stalling & host drop resets empty PLAYING room back to LOBBY', async () => {
  // Static check: lobbyShell returnToLobby passes !app.world?.winner to sendMatchEnd
  const lobbySrc = fs.readFileSync(path.resolve('src/app/lobbyShell.js'), 'utf8');
  assert.match(lobbySrc, /sendMatchEnd\?\.\(!app\.world\?\.winner\)/,
    'lobbyShell.returnToLobby must pass !app.world?.winner to sendMatchEnd');

  const lan = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  await lan.start();
  const { port } = lan.server.address();
  let hostWs, guestWs;
  try {
    hostWs = await connectRawWs(port, '/ws');
    guestWs = await connectRawWs(port, '/ws');

    hostWs.send({ type: 'hello', name: 'Host' });
    await hostWs.waitFor(m => m.type === 'welcome');
    guestWs.send({ type: 'hello', name: 'Guest' });
    await guestWs.waitFor(m => m.type === 'welcome');

    hostWs.send({ type: 'createRoom', preset: 'duel' });
    const created = await hostWs.waitFor(m => m.type === 'roomState');
    const code = created.room.code;

    guestWs.send({ type: 'joinRoom', code });
    await guestWs.waitFor(m => m.type === 'roomState' && m.room.seats.filter(s => s.kind === 'human').length === 2);

    guestWs.send({ type: 'toggleReady' });
    await hostWs.waitFor(m => m.type === 'roomState' && m.room.seats.every(s => s.kind !== 'human' || s.ready));

    hostWs.send({ type: 'startMatch' });
    await hostWs.waitFor(m => m.type === 'matchStart');
    await guestWs.waitFor(m => m.type === 'matchStart');

    // Host submits turn 2 (LOCKSTEP_LEAD = 2), Guest returns to lobby mid-match (earlyLeave: true, matchOver: false)
    hostWs.send({ type: 'turn', turn: 2, commands: [] });
    guestWs.send({ type: 'matchEnd', earlyLeave: true, matchOver: false });

    const bundle = await hostWs.waitFor(m => m.type === 'turn' && m.turn === 2);
    assert.ok(Array.isArray(bundle.takeovers) && bundle.takeovers.includes('enemy'),
      'Mid-match earlyLeave must queue AI takeover and immediately unblock Host turn 2');

    // Now Host disconnects abruptly while Guest is still connected to the room (activeSides becomes empty!)
    hostWs.close();
    const lobbyReset = await guestWs.waitFor(m => m.type === 'roomState' && m.room.status === 'lobby');
    assert.equal(lobbyReset.room.status, 'lobby',
      'Room must reset back to LOBBY once activeSides hits 0 while members remain');
    assert.equal(lan.rooms.get(code)?.status, 'lobby');
  } finally {
    hostWs?.close();
    guestWs?.close();
    await lan.close();
  }
});

test('Phase 24 P1-2: Server-side WS keepalive & idle reaper sends RFC 6455 Ping, destroys dead sockets & frees Arena SEAT_TAKEN', async () => {
  // 1. Unit check on attachWebSocket idle reaper + active client survival
  class MockSocket extends EventEmitter {
    constructor() {
      super();
      this.destroyed = false;
      this.writableLength = 0;
      this.writes = [];
      this.keepAliveArgs = null;
    }
    setKeepAlive(enable, delay) { this.keepAliveArgs = [enable, delay]; }
    write(buf) { this.writes.push(Buffer.from(buf)); }
    end() {}
    destroy() { this.destroyed = true; }
  }

  const deadSock = new MockSocket();
  let deadCloses = 0;
  attachWebSocket(deadSock, () => {}, () => { deadCloses++; }, { idleTimeoutMs: 160 });
  assert.deepEqual(deadSock.keepAliveArgs, [true, 15000], 'TCP keepalive should be enabled on attach');

  await new Promise(r => setTimeout(r, 260));
  assert.equal(deadSock.destroyed, true, 'Silent half-open socket must be force-destroyed past idleTimeoutMs');
  assert.equal(deadCloses, 1, 'onClose must fire exactly once when reaped');
  assert.ok(deadSock.writes.some(b => b.length >= 2 && b[0] === 0x89),
    'Server must emit at least one RFC 6455 Ping frame (0x89) before reaping');

  const liveSock = new MockSocket();
  let liveCloses = 0;
  const liveWs = attachWebSocket(liveSock, () => {}, () => { liveCloses++; }, { idleTimeoutMs: 180 });
  const keepTick = setInterval(() => {
    liveSock.emit('data', encodeClientWsFrame(Buffer.alloc(0), 0xA)); // RFC 6455 Pong
  }, 55);
  await new Promise(r => setTimeout(r, 260));
  clearInterval(keepTick);
  assert.equal(liveSock.destroyed, false, 'Active client sending pongs must NOT be reaped');
  assert.equal(liveCloses, 0);
  liveWs.close({ forceDestroy: true });

  // 2. End-to-end Arena server test: silent human seat holder is reaped so reconnect avoids SEAT_TAKEN
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p24-reaper-'));
  const srv = createAgentArenaServer({
    port: 0,
    host: '127.0.0.1',
    silent: true,
    autoChannel: false,
    builtinAnchorEnabled: false,
    ttsEnabled: false,
    wsIdleTimeoutMs: 220,
    viewerStorePath: path.join(tmpDir, 'v.json'),
    leaderboardStorePath: path.join(tmpDir, 'l.json'),
    anchorMemoryPath: path.join(tmpDir, 'a.json'),
  });
  let ws1, ws2;
  try {
    await srv.start();
    const { port } = srv.server.address();
    const room = srv.manager.createMatchRoom({ preset: 'human_vs_ai', seed: 2402, stepMode: true, autoStart: false });

    ws1 = await connectRawWs(port, '/ws/arena');
    await ws1.waitFor(m => m.type === 'arena_welcome');
    ws1.send({ type: 'subscribe', matchId: room.id, side: 'player', claimHuman: true, name: 'GhostPlayer' });
    await ws1.waitFor(m => m.type === 'arena_sync');

    // Wait for server reaper to evict the silent ws1 (> 220ms)
    await new Promise(r => setTimeout(r, 340));

    // Reconnecting player must claim 'player' without SEAT_TAKEN!
    ws2 = await connectRawWs(port, '/ws/arena');
    await ws2.waitFor(m => m.type === 'arena_welcome');
    ws2.send({ type: 'subscribe', matchId: room.id, side: 'player', claimHuman: true, name: 'Reconnected' });
    const sync2 = await ws2.waitFor(m => m.type === 'arena_sync' || m.type === 'arena_error');
    assert.equal(sync2.type, 'arena_sync', 'Reconnecting human player must succeed once stale socket is reaped');
  } finally {
    ws1?.close();
    ws2?.close();
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 24 P1-3: 24/7 Live Channel prefers broadcast room, skips dune-rts without killing liveMode & adds 8s fetch timeouts', async () => {
  // 1. resolveActiveLiveMatch prefers broadcast-capable Red Alert match over newer dune-rts match
  const mgr = createArenaManager();
  const raRoom = mgr.createMatchRoom({ gameId: 'red-alert', preset: 'agent_vs_agent', seed: 2403, stepMode: true, autoStart: false });
  mgr.startMatchRoom(raRoom.id);
  const duneRoom = mgr.createMatchRoom({ gameId: 'dune-rts', preset: 'agent_vs_agent', seed: 2404, stepMode: true, autoStart: false });
  mgr.startMatchRoom(duneRoom.id);

  try {
    const resolved = resolveActiveLiveMatch(mgr);
    assert.equal(resolved?.id, raRoom.id, 'resolveActiveLiveMatch must prefer broadcast-capable Red Alert room over dune-rts');
  } finally {
    mgr.controlMatch(raRoom.id, { action: 'delete' });
    mgr.controlMatch(duneRoom.id, { action: 'delete' });
  }

  // 2. arenaController joinLiveChannel skips dune-rts without calling showFatal or killing liveMode
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  const makeEl = () => ({
    hidden: false,
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {},
    remove() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  });
  globalThis.document = {
    getElementById: () => null,
    createElement: () => makeEl(),
    body: makeEl(),
  };
  let fatalCalled = 0;
  let fetchCalls = 0;
  const app = {
    game: {},
    world: null,
    sound: null,
    showFatal() { fatalCalled++; },
  };
  globalThis.fetch = async () => {
    fetchCalls++;
    return {
      ok: true,
      json: async () => ({
        matchId: 'dune-live-1',
        channelEnabled: true,
        match: { id: 'dune-live-1', gameId: 'dune-rts', status: 'running' },
      }),
    };
  };
  const ctrl = createArenaController(app);
  try {
    ctrl.joinLiveChannel({ baseUrl: 'http://127.0.0.1:8090', broadcast: true, autoNext: true });
    await new Promise(r => setTimeout(r, 40));
    assert.ok(fetchCalls >= 1, 'joinLiveChannel should poll /api/arena/live/current');
    assert.equal(ctrl.active, false, 'joinLiveChannel must skip switching into unsupported dune-rts match');
    assert.equal(fatalCalled, 0, 'Skipping dune-rts during 24/7 live polling must never call showFatal');
  } finally {
    ctrl.stop();
    globalThis.fetch = origFetch;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
  }

  // 3. Static contract check: postApi uses AbortSignal.timeout(8000), probe uses 8000ms pollTimeout, handleSync keeps liveMode
  const acSrc = fs.readFileSync(path.resolve('src/app/arenaController.js'), 'utf8');
  assert.match(acSrc, /AbortSignal\.timeout\(8000\)/, 'postApi must enforce 8s timeout');
  assert.match(acSrc, /setTimeout\(\(\) => ctrl\.abort\(\), 8000\)/, 'joinLiveChannel probe must enforce 8s poll timeout');
  assert.match(acSrc, /stop\(\{\s*keepLive:\s*wasLive\s*\}\)/, 'handleSync must preserve liveMode when rejecting non-RA/SR match');
});
