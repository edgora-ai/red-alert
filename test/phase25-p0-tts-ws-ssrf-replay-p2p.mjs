import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

import { attachWebSocket } from '../server/shared/wsFrame.mjs';
import { validateOutboundLlmUrl, validateOutboundLlmUrlWithDns } from '../server/shared/httpSecurity.mjs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { P2pClient, createP2pTurnCombiner } from '../src/net/p2pClient.js';

function encodeClientFrame(payloadBuf, opcode, fin = true) {
  const mask = crypto.randomBytes(4);
  const b0 = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
  let header;
  if (payloadBuf.length < 126) {
    header = Buffer.alloc(6);
    header[0] = b0;
    header[1] = 0x80 | payloadBuf.length;
    mask.copy(header, 2);
  } else {
    header = Buffer.alloc(8);
    header[0] = b0;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payloadBuf.length, 2);
    mask.copy(header, 4);
  }
  const masked = Buffer.alloc(payloadBuf.length);
  for (let i = 0; i < payloadBuf.length; i++) masked[i] = payloadBuf[i] ^ mask[i % 4];
  return Buffer.concat([header, masked]);
}

test('Phase 25 P0-1: arenaTts prevents macOS /usr/bin/say and edge-tts CLI argument injection', () => {
  const src = fs.readFileSync(path.resolve('server/arena/arenaTts.mjs'), 'utf8');
  assert.match(src, /execFileAsync\('\/usr\/bin\/say',\s*\[[^\]]*'--', cleanText\]/,
    'synthViaMacSay must pass "--" before cleanText to block --input-file/-o option injection');
  assert.match(src, /`--text=\$\{cleanText\}`/,
    'synthViaEdgeTts must join --text=${cleanText} so leading-dash text does not trigger argparse failure/failover');
  assert.doesNotMatch(src, /'--text',\s*cleanText/,
    'synthViaEdgeTts must not pass split ["--text", cleanText]');
});

test('Phase 25 P0-2: wsFrame blocks zero-length continuation fragment OOM DoS & oversized control frames', () => {
  class MockSocket extends EventEmitter {
    constructor() {
      super();
      this.destroyed = false;
      this.writableLength = 0;
    }
    setKeepAlive() {}
    write() {}
    end() {}
    destroy() { this.destroyed = true; }
  }

  // 1. Stream > maxFragChunks zero-length continuation frames -> must force-destroy socket
  const s1 = new MockSocket();
  let closes1 = 0;
  attachWebSocket(s1, () => {}, () => { closes1++; }, { maxFragChunks: 16 });
  s1.emit('data', encodeClientFrame(Buffer.alloc(0), 0x1, false)); // initial unfinalized text frame
  for (let i = 0; i < 20; i++) {
    if (s1.destroyed) break;
    s1.emit('data', encodeClientFrame(Buffer.alloc(0), 0x0, false));
  }
  assert.equal(s1.destroyed, true, 'Socket spamming zero-length continuation frames must be destroyed');
  assert.equal(closes1, 1, 'onClose must fire exactly once');

  // 2. Oversized Ping control frame (> 125 bytes per RFC 6455) must be destroyed immediately
  const s2 = new MockSocket();
  let closes2 = 0;
  attachWebSocket(s2, () => {}, () => { closes2++; });
  s2.emit('data', encodeClientFrame(Buffer.alloc(126, 0x41), 0x9, true));
  assert.equal(s2.destroyed, true, 'Control frame > 125 bytes must be rejected');
  assert.equal(closes2, 1);
});

test('Phase 25 P0-3: SSRF validator blocks IPv6 embedded IPv4, trailing-dot metadata FQDNs, fail-open DNS & anchorAgent caps fetch body', async () => {
  const blockedUrls = [
    'http://[::169.254.169.254]/v1',
    'http://[::ffff:0:169.254.169.254]/v1',
    'http://[64:ff9b::169.254.169.254]/v1',
    'http://[64:ff9b:1::169.254.169.254]/v1',
    'http://metadata.google.internal./computeMetadata',
    'http://metadata.goog./v1',
    'http://metadata.azure.internal./v1',
    'http://instance-data./v1',
  ];
  for (const u of blockedUrls) {
    assert.equal(validateOutboundLlmUrl(u).ok, false, `Expected SSRF block for ${u}`);
  }

  // Legitimate public & LAN/loopback LLM endpoints must remain allowed
  assert.equal(validateOutboundLlmUrl('https://api.deepseek.com/v1').ok, true);
  assert.equal(validateOutboundLlmUrl('http://127.0.0.1:11434/v1').ok, true);
  assert.equal(validateOutboundLlmUrl('http://[::1]:11434/v1').ok, true);
  assert.equal(validateOutboundLlmUrl('http://192.168.4.12:11434/v1').ok, true);

  // Fail-closed on DNS lookup error
  const dnsFail = await validateOutboundLlmUrlWithDns('https://nonexistent.invalid/v1', {
    lookupFn: async () => { throw new Error('ENOTFOUND'); },
  });
  assert.equal(dnsFail.ok, false, 'validateOutboundLlmUrlWithDns must fail closed on DNS failure');

  // Verify anchorAgent postJsonSmart uses bounded streaming reader instead of unbounded res.text()
  const anchorSrc = fs.readFileSync(path.resolve('server/anchor/anchorAgent.mjs'), 'utf8');
  assert.match(anchorSrc, /async function readBoundedResponseText\(res, maxBytes = 512 \* 1024\)/);
  assert.match(anchorSrc, /const text = await readBoundedResponseText\(res, 512 \* 1024\);/);
});

test('Phase 25 P0-4: Solo Survival replay stays 100% bit-exact deterministic from tick 0 with doctrine applied', () => {
  for (const [difficulty, doctrine] of [['easy', 'skyborne'], ['normal', 'prism_div']]) {
    const seats = presetSeats(2, false, difficulty, false);
    const live = createMatch({
      seed: 4242,
      map: 'standard',
      mode: GAME_MODES.survival,
      seats,
      fund: 6000,
      doctrine,
    });
    const rec = attachReplayRecorder(live, {
      seed: 4242,
      map: 'standard',
      modeKey: 'survival',
      fund: 6000,
    });
    const liveTick0Hash = computeWorldHash(live.world);
    const liveTick0Credits = live.world.credits.player;

    for (let t = 0; t < 20; t++) live.tick();
    const liveTick20Hash = computeWorldHash(live.world);
    rec.stop();
    const replayData = rec.finalize();

    const rp = createReplayPlayer(replayData);
    assert.equal(rp.world.credits.player, liveTick0Credits,
      `Survival (${difficulty}/${doctrine}) replay tick-0 credits must match live`);
    assert.equal(computeWorldHash(rp.world), liveTick0Hash,
      `Survival (${difficulty}/${doctrine}) replay tick-0 hash must match live`);

    for (let t = 0; t < 20; t++) rp.step();
    assert.equal(computeWorldHash(rp.world), liveTick20Hash,
      `Survival (${difficulty}/${doctrine}) replay tick-20 hash must match live`);
  }
});

test('Phase 25 P0-5: Replay takeCommand continuation preserves tick-0 config.seats and replays bit-exact', () => {
  const seats = presetSeats(2, false, 'normal', false);
  const m1 = createMatch({ seed: 2505, map: 'standard', mode: GAME_MODES.classic, seats, fund: 5000 });
  const rec1 = attachReplayRecorder(m1, { seed: 2505, map: 'standard', modeKey: 'classic', fund: 5000 });
  for (let t = 0; t < 90; t++) m1.tick();
  rec1.stop();
  const data1 = rec1.finalize();

  // Play back 60 ticks then takeCommand('enemy')
  const rp1 = createReplayPlayer(data1);
  for (let t = 0; t < 60; t++) rp1.step();
  const taken = rp1.takeCommand('enemy');

  // Record continuation passing res.replayConfig + priorCommands + priorTakeovers (exact replayController.js flow)
  const rec2 = attachReplayRecorder(taken.match, taken.replayConfig, {
    seedCommands: taken.priorCommands,
    seedTakeovers: taken.priorTakeovers,
  });
  for (let t = 0; t < 40; t++) {
    if (t === 5) {
      const eUnits = taken.world.unitsOf('enemy').map(u => u.id);
      if (eUnits.length) taken.world.issueCommand('enemy', { type: 'move', ids: eUnits, x: 48, y: 48 });
    }
    taken.match.tick();
  }
  const expectedHash = computeWorldHash(taken.world);
  rec2.stop();
  const data2 = rec2.finalize();

  // Tick-0 seats in data2 must retain original roles [human, ai], NOT mutated [ai, human]
  assert.equal(data2.config.seats[0].role, 'human', 'tick-0 seat 0 must remain human');
  assert.equal(data2.config.seats[1].role, 'ai', 'tick-0 seat 1 must remain ai');

  const rp2 = createReplayPlayer(data2);
  while (rp2.step()) { /* replay to endTick */ }
  assert.equal(computeWorldHash(rp2.world), expectedHash,
    'Playing back a takeCommand continuation replay must match live WorldHash bit-exact');
});

test('Phase 25 P0-6: P2P WebRTC blocks post-takeover ghost commands, closes dc/pc on link drop & rejects remote hijack', () => {
  // 1. Combiner rejects late peer turns after markPeerDropped()
  const delivered = [];
  const comb = createP2pTurnCombiner({
    localSide: 'player',
    peerSide: 'enemy',
    sideOrder: ['player', 'enemy'],
    onTurn: pkt => delivered.push(pkt),
  });
  comb.submitLocal({ turn: 2, commands: [] });
  comb.markPeerDropped();
  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0].takeovers, ['enemy']);

  // Late ghost turn from dropped peer tries to resign AI-controlled enemy seat
  comb.receivePeer({ turn: 3, commands: [{ type: 'resign' }] });
  comb.submitLocal({ turn: 3, commands: [] });
  assert.equal(delivered.length, 2);
  assert.deepEqual(delivered[1].commands, [], 'Dropped peer commands must never execute after AI takeover');

  // 2. P2pClient._handleLinkClosed detaches & closes dc/pc and blocks ghost pauseSync/matchStart
  let dcClosed = 0, pcClosed = 0, pausedByGhost = 0, hijackedMatch = 0;
  const p2p = new P2pClient({
    onPauseSync: () => { pausedByGhost++; },
    onMatchStart: () => { hijackedMatch++; },
  });
  p2p.role = 'guest';
  p2p.state = 'connected';
  p2p.inMatch = true;
  p2p.rttMs = 24;
  p2p.combiner = comb;
  const fakeDc = { readyState: 'open', close() { dcClosed++; }, send() {} };
  const fakePc = { close() { pcClosed++; } };
  p2p.pc = fakePc;
  p2p.bindDataChannel(fakeDc);
  const oldOnMessage = fakeDc.onmessage;

  p2p._handleLinkClosed();
  assert.equal(dcClosed, 1, 'DataChannel must be closed on _handleLinkClosed');
  assert.equal(pcClosed, 1, 'RTCPeerConnection must be closed on _handleLinkClosed');
  assert.equal(p2p.dc, null);
  assert.equal(p2p.pc, null);
  assert.equal(p2p.rttMs, null);
  assert.equal(fakeDc.onmessage, null, 'DataChannel handlers must be detached');

  // Even direct invocations of stale handler or handleMessage while disconnected must not pause or hijack match
  oldOnMessage?.({ data: JSON.stringify({ type: 'pauseSync', paused: true }) });
  p2p.handleMessage({ type: 'pauseSync', paused: true });
  p2p.handleMessage({ type: 'matchStart', config: { seed: 1 } });
  assert.equal(pausedByGhost, 0, 'Disconnected peer must not trigger pauseSync');
  assert.equal(hijackedMatch, 0, 'Disconnected peer must not trigger matchStart hijack');

  // Host role must also reject incoming matchStart even while connected
  p2p.role = 'host';
  p2p.state = 'connected';
  p2p.inMatch = false;
  p2p.handleMessage({ type: 'matchStart', config: { seed: 2 } });
  assert.equal(hijackedMatch, 0, 'Host must not accept remote matchStart from guest');
});
