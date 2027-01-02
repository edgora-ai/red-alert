// Phase 13 Verification:
// 1. Multi-seat message routing in worldCore.js (addXp, onDamaged, auto-repair) & faction-accurate Last Stand chronicle
// 2. Non-blocking fs.promises disk I/O in server/arena/arenaTts.mjs & AbortSignal.timeout in biliLiveConnector.mjs
// 3. LanClient stale-socket heartbeat watchdog closes silent half-open sockets and refreshes on active messages

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { maybeTriggerLastStand } from '../src/sim/rewards.js';
import { LanClient } from '../src/net/lanClient.js';

test('Phase 13.1: WorldCore routes human notifications to actual seat side & Last Stand uses true faction (not seat id)', () => {
  // 1) Multi-human LAN/P2P where local human is on seat 'enemy' (seat 2)
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].role = 'human';
  seats[1].role = 'human';
  const m = createMatch({
    seed: 13101,
    map: 'plains',
    mode: GAME_MODES.classic,
    seats,
    allowMultiHuman: true,
    localSide: 'enemy',
  });
  const w = m.world;
  assert.equal(w.humanSide, 'enemy', 'Local human side is enemy');

  // Unit promotion routes to 'enemy' (not hardcoded 'player')
  const unit = w.addUnit('enemy', 'tyrant', 60, 20);
  w.messages.length = 0;
  w.addXp(unit, 500);
  const promMsg = w.messages.find(msg => msg.text.includes('晋升'));
  assert.ok(promMsg, 'Promotion message emitted');
  assert.equal(promMsg.side, 'enemy', 'Promotion message routes to actual human seat side');

  // Under-attack alarm routes to 'enemy' (not hardcoded 'player')
  w.messages.length = 0;
  w.lastAlarmTick = -9999;
  const foe = w.addUnit('player', 'cheetah', 56, 20);
  w.onDamaged(unit, foe);
  const alarmMsg = w.messages.find(msg => msg.text.includes('警告'));
  assert.ok(alarmMsg, 'Under-attack message emitted');
  assert.equal(alarmMsg.side, 'enemy', 'Under-attack message routes to actual human seat side');

  // 2) Solo player picking RED faction on seat 'player' gets Soviet/红军 Last Stand chronicle (not 蓝军/Allied!)
  const redSeats = presetSeats(2, false, 'normal', false);
  redSeats[0].faction = 'enemy';
  redSeats[1].faction = 'player';
  const mRed = createMatch({ seed: 13102, map: 'plains', mode: GAME_MODES.classic, seats: redSeats });
  const wRed = mRed.world;
  const redYard = wRed.buildingsOf('player').find(b => b.type === 'yard');
  redYard.hp = Math.max(1, Math.floor(redYard.maxHp * 0.25));
  const attacker = wRed.addUnit('enemy', 'cheetah', redYard.x + 3, redYard.y);
  wRed.chronicle.length = 0;
  maybeTriggerLastStand(wRed, redYard, attacker);
  const lsEntry = wRed.chronicle.find(c => c.kind === 'lastStand');
  assert.ok(lsEntry, 'Last Stand chronicle recorded');
  assert.match(lsEntry.zh, /红军主基地濒危/, 'Red-faction human player gets 红军 Last Stand text');
  assert.match(lsEntry.en, /Soviet Construction Yard/, 'Red-faction human player gets Soviet Last Stand EN text');
});

test('Phase 13.2: LanClient stale-socket heartbeat watchdog closes silent half-open connections & refreshes on inbound traffic', async () => {
  const origWs = globalThis.WebSocket;
  let closedCount = 0;
  let disconnectedCount = 0;
  let lastSocket = null;
  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      lastSocket = this;
    }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      closedCount++;
      this.onclose?.();
    }
  }
  try {
    globalThis.WebSocket = MockWebSocket;
    const client = new LanClient(
      { onDisconnect: () => { disconnectedCount++; } },
      { staleTimeoutMs: 4000, pingIntervalMs: 500 },
    );
    client.connect('ws://127.0.0.1:8080/ws', 'Tester');
    assert.ok(lastSocket);
    lastSocket.onopen();
    assert.ok(client.lastPongAt > 0, 'onopen initializes lastPongAt');

    // Simulate inbound turn packet refreshing watchdog timestamp
    client.lastPongAt = 100;
    lastSocket.onmessage({ data: JSON.stringify({ type: 'turn', turn: 1, commands: [] }) });
    assert.ok(client.lastPongAt > 1000, 'Inbound message refreshes lastPongAt');

    // Simulate silent half-open socket (no pong/messages for > staleTimeoutMs)
    client.lastPongAt = Date.now() - 10000;
    await new Promise(r => setTimeout(r, 650));
    assert.equal(closedCount, 1, 'Watchdog closes silent stale WebSocket');
    assert.equal(disconnectedCount, 1, 'Closing stale socket fires onDisconnect for clean AI takeover');
  } finally {
    globalThis.WebSocket = origWs;
  }
});

test('Phase 13.3: arenaTts uses async fs.promises for Edge-TTS/macOS say & biliLiveConnector sets fetch AbortSignal.timeout', () => {
  const ttsSrc = fs.readFileSync('server/arena/arenaTts.mjs', 'utf8');
  assert.doesNotMatch(ttsSrc, /fs\.(mkdtempSync|readFileSync|rmSync)\(/, 'arenaTts avoids blocking sync temp/audio disk I/O');
  assert.match(ttsSrc, /fs\.promises\.mkdtemp/, 'arenaTts uses async fs.promises.mkdtemp');
  assert.match(ttsSrc, /fs\.promises\.readFile/, 'arenaTts uses async fs.promises.readFile');
  assert.match(ttsSrc, /fs\.promises\.rm/, 'arenaTts uses async fs.promises.rm');

  const biliSrc = fs.readFileSync('server/live/biliLiveConnector.mjs', 'utf8');
  assert.match(biliSrc, /signal:\s*AbortSignal\.timeout\(/, 'biliLiveConnector forward fetch enforces timeout guard');
});
