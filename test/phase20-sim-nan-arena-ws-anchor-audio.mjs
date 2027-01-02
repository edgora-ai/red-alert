import test from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { presetSeats } from '../src/sim/roster.js';
import { transferCredits, reverseMoveUnits, scatterUnits } from '../src/sim/teamplay.js';
import { castPower } from '../src/sim/powers.js';
import { ArenaClient } from '../src/net/arenaClient.js';
import { createAnchorStudio } from '../src/ui/anchorStudio.js';

test('Phase 20: transferCredits rejects NaN/Infinity/eliminated sender & formats recipient toast accurately', () => {
  const seats = [
    { slot: 1, role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0, name: 'Alpha' },
    { slot: 2, role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'green', spawn: 0, name: 'Bravo' },
    { slot: 3, role: 'ai', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0 },
  ];
  const m = createMatch({ seed: 2020, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'seat2' });
  const w = m.world;
  const sideA = w.seats[0].side;
  const sideB = w.seats[1].side;
  w.humanSide = sideB;
  w.credits[sideA] = 3000;
  w.credits[sideB] = 1000;

  for (const badAmt of [NaN, 'oops', Infinity, -Infinity, {}]) {
    assert.equal(transferCredits(w, sideA, sideB, badAmt), false, `transferCredits must reject ${String(badAmt)}`);
  }
  assert.equal(w.credits[sideA], 3000, 'Sender credits must remain finite and untouched');
  assert.equal(w.credits[sideB], 1000, 'Recipient credits must remain finite and untouched');

  // Eliminated sender cannot transfer credits
  w.eliminated.add(sideA);
  assert.equal(transferCredits(w, sideA, sideB, 500), false);
  w.eliminated.delete(sideA);

  // Valid transfer to local human recipient shows incoming message (not outgoing to self)
  w.messages.length = 0;
  assert.equal(transferCredits(w, sideA, sideB, 500), true);
  assert.equal(w.credits[sideA], 2500);
  assert.equal(w.credits[sideB], 1500);
  assert.ok(w.messages.some(msg => msg.text.includes('收到来自') && msg.text.includes('Alpha')), 'Recipient should see incoming transfer toast');
});

test('Phase 20: sim command boundary rejects NaN/Infinity coordinates, non-array ids & dead building sell without corrupting world', () => {
  const m = createMatch({ seed: 2021, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const w = m.world;
  const tank = w.unitsOf('player').find(u => u.weapon) || w.addUnit('player', 'cheetah', 24, 72);
  const yard = w.buildingsOf('player')[0];
  w.upgrades.player.owned.add('super');
  w.superCd.player = 0;
  w.powerCd.player.scan = 0;

  // Non-finite coordinates rejected across movement, rally, superweapon & commander power commands
  assert.equal(w.issueCommand('player', { type: 'move', ids: [tank.id], x: NaN, y: 50 }), false);
  assert.equal(w.issueCommand('player', { type: 'attackmove', ids: [tank.id], x: Infinity, y: 50 }), false);
  assert.equal(w.issueCommand('player', { type: 'formation', ids: [tank.id], x0: 10, y0: NaN, x1: 20, y1: 20 }), false);
  assert.equal(w.issueCommand('player', { type: 'patrol', ids: [tank.id], x: 10, y: undefined }), false);
  assert.equal(w.issueCommand('player', { type: 'unloadAt', ids: [tank.id], x: NaN, y: NaN }), false);
  assert.equal(w.issueCommand('player', { type: 'rally', id: yard.id, x: NaN, y: 12 }), false);
  assert.equal(reverseMoveUnits(w, 'player', [tank.id], NaN, 20), false);
  assert.equal(w.issueCommand('player', { type: 'superstrike', x: NaN, y: 20 }), false);
  assert.equal(castPower(w, 'player', 'scan', Infinity, 20), false);

  // Non-array ids rejected cleanly without throwing TypeError
  for (const type of ['move', 'attack', 'patrol', 'hold', 'stop', 'deploy', 'harvest', 'capture', 'attackBridge', 'scatter']) {
    assert.equal(w.issueCommand('player', { type, ids: null, x: 30, y: 30, targetId: yard.id, bridgeId: 1 }), false, `${type} with null ids must not throw`);
  }
  assert.equal(scatterUnits(w, 'player', null), false);

  // Dead building cannot be double-sold
  const power = w.addBuilding('player', 'power', yard.tx + 4, yard.ty);
  assert.ok(power);
  const creditsBefore = w.credits.player;
  power.dead = true;
  assert.equal(w.cmdSell('player', power.id), false, 'Dead building must not be sellable');
  assert.equal(w.credits.player, creditsBefore);

  assert.equal(w.strikes.length, 0);
  assert.equal(w.scans.length, 0);
  assert.notEqual(tank.order?.x, NaN);
  w.tick();
  assert.match(computeWorldHash(w), /^[0-9A-F]{8}$/);
});

test('Phase 20: ArenaClient enforces stale WS heartbeat watchdog & default AbortSignal timeout on REST calls', async () => {
  const prevWs = globalThis.WebSocket;
  const prevFetch = globalThis.fetch;
  let fakeWs = null;
  let closed = false;
  let seenSignal = null;

  globalThis.WebSocket = class FakeArenaWs {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      fakeWs = this;
    }
    send() {}
    close() {
      closed = true;
      this.readyState = 3;
      this.onclose?.();
    }
  };
  globalThis.fetch = async (_url, opts) => {
    seenSignal = opts?.signal || null;
    return { ok: true, json: async () => ({ ok: true, viewers: [] }) };
  };

  try {
    const client = new ArenaClient('http://127.0.0.1:8090', {}, { staleTimeoutMs: 4000, pingIntervalMs: 500 });
    await client.listViewers();
    assert.ok(seenSignal && typeof seenSignal.aborted === 'boolean', 'REST calls without explicit timeoutMs must still attach a default AbortSignal timeout');

    let onCloseCount = 0;
    client.subscribeMatch('TEST', { onClose: () => { onCloseCount++; } });
    fakeWs.onopen();
    assert.ok(client.lastPongAt > 0);
    // Simulate half-open TCP socket with no incoming messages/pongs past staleTimeoutMs
    client.lastPongAt = Date.now() - 10000;
    await new Promise(r => setTimeout(r, 620));
    assert.equal(closed, true, 'Heartbeat watchdog must close stale silent Arena WebSocket');
    assert.equal(onCloseCount, 1);
    assert.equal(client.wsState, 'disconnected');
  } finally {
    globalThis.WebSocket = prevWs;
    globalThis.fetch = prevFetch;
  }
});

test('Phase 20: anchorStudio disconnects per-voice WebAudio BufferSource & GainNode on end and on stopPlayback', async () => {
  const prevFetch = globalThis.fetch;
  const createdNodes = [];

  const makeMockCtx = () => ({
    state: 'running',
    currentTime: 10,
    destination: { kind: 'dest' },
    decodeAudioData: async () => ({
      sampleRate: 24000,
      duration: 1.0,
      getChannelData: () => new Float32Array(24000).fill(0.25),
    }),
    createBufferSource() {
      const node = {
        kind: 'source',
        buffer: null,
        disconnected: 0,
        stopped: false,
        onended: null,
        connect(dest) { return dest; },
        disconnect() { this.disconnected++; },
        start() {},
        stop() { this.stopped = true; },
      };
      createdNodes.push(node);
      return node;
    },
    createGain() {
      const node = {
        kind: 'gain',
        disconnected: 0,
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect(dest) { return dest; },
        disconnect() { this.disconnected++; },
      };
      createdNodes.push(node);
      return node;
    },
  });

  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
  try {
    const ctx = makeMockCtx();
    const sound = { ctx, master: ctx.destination, settings: { muted: false, sfx: 0.9 }, duckBuses() {} };
    const studio = createAnchorStudio({ getSound: () => sound, getBaseUrl: () => 'http://127.0.0.1:8090' });
    studio.setActive(true);

    // 1) Normal clip finish -> onended disconnects both source & gain
    studio.onAnchorVoice({ id: 'v1', seq: 1, speaker: 'lead', mood: 'calm', textZh: '测试语音一', clipReady: true, clipUrl: '/api/arena/tts/v1' });
    await new Promise(r => setTimeout(r, 20));
    const [src1, gain1] = createdNodes.slice(0, 2);
    assert.ok(src1 && gain1);
    src1.onended();
    assert.ok(src1.disconnected >= 1, 'Finished BufferSource must disconnect');
    assert.ok(gain1.disconnected >= 1, 'Finished GainNode must disconnect');

    // 2) Interrupted clip via setActive(false) -> stopPlayback disconnects both source & gain after fade
    studio.onAnchorVoice({ id: 'v2', seq: 2, speaker: 'cohost', mood: 'hype', textZh: '测试语音二', clipReady: true, clipUrl: '/api/arena/tts/v2' });
    await new Promise(r => setTimeout(r, 20));
    const [src2, gain2] = createdNodes.slice(2, 4);
    assert.ok(src2 && gain2);
    studio.setActive(false);
    await new Promise(r => setTimeout(r, 65));
    assert.ok(src2.disconnected >= 1, 'Stopped BufferSource must disconnect after fade');
    assert.ok(gain2.disconnected >= 1, 'Stopped GainNode must disconnect after fade');
    studio.destroy();
  } finally {
    globalThis.fetch = prevFetch;
  }
});
