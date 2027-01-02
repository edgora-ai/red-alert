import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { normalizeAgentAction, isPlayerAllowedCommand } from '../src/sim/agentProtocol.js';
import { P2pClient, buildP2pInviteUrl } from '../src/net/p2pClient.js';
import { defaultLanWsUrl } from '../src/net/lanClient.js';
import { createAudioBusGraph } from '../src/engine/audioMixer.js';
import { Sound } from '../src/audio/audio.js';
import { applyMobileRenderProfile } from '../src/render/mobilePerf.js';
import { isRequestWriteAuthorized } from '../server/shared/httpSecurity.mjs';
import { createArenaManager } from '../server/arena/arenaManager.mjs';

function totalOre(world) {
  let sum = 0;
  for (let i = 0; i < world.ore.length; i++) sum += world.ore[i];
  return sum;
}

test('Phase0-1: Red faction 1v1 preserves standardDuel parity (ore & spawns)', () => {
  const blueMatch = createMatch({
    seed: 4242, map: 'plains', mode: GAME_MODES.classic,
    seats: [
      { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0 },
      { role: 'ai', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0 },
    ],
  });
  const redMatch = createMatch({
    seed: 4242, map: 'plains', mode: GAME_MODES.classic,
    seats: [
      { role: 'human', difficulty: 'normal', faction: 'enemy', team: 1, color: 'enemy', spawn: 0 },
      { role: 'ai', difficulty: 'normal', faction: 'player', team: 2, color: 'player', spawn: 0 },
    ],
  });
  assert.equal(blueMatch.world.standardDuel, true);
  assert.equal(redMatch.world.standardDuel, true, 'Picking Red in 1v1 must keep standardDuel=true');
  assert.equal(totalOre(redMatch.world), totalOre(blueMatch.world), 'Plains total ore must match regardless of Blue/Red pick');
});

test('Phase0-2: Mutual stun & chain-killer save/load has zero circular JSON crash and preserves objective/lastStand', () => {
  const m = createMatch({ seed: 9001, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const u1 = w.addUnit('player', 'tesla_trooper', 20, 20);
  const u2 = w.addUnit('enemy', 'volkov', 21, 20);
  // Simulate mutual stun IDs (previously circular entity refs crashed JSON.stringify!)
  u1.stun = 30; u1._stunAttackerId = u2.id; u1._stunAttackerSide = u2.side;
  u2.stun = 30; u2._stunAttackerId = u1.id; u2._stunAttackerSide = u1.side;
  w.lastStandUsed = new Set(['player']);
  w.activeObjective = { id: 7, kind: 'vault', x: 48, y: 48, ttl: 900 };

  const snap = serializeMatch(m);
  assert.ok(snap, 'serializeMatch should succeed without circular JSON TypeError');
  const restored = deserializeMatch(snap);
  assert.ok(restored?.match?.world);
  assert.equal(restored.match.world.lastStandUsed?.has('player'), true);
  assert.equal(restored.match.world.lastStandUsed?.has('enemy'), false);
  assert.equal(restored.match.world.activeObjective?.id, 7);
});

test('Phase0-3: Blind attack-move never leaks unexplored fog=0 enemy turrets', () => {
  const m = createMatch({ seed: 777, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.fog.fill(0);
  const t1 = w.addBuilding('enemy', 'tesla', 60, 60);
  const t2 = w.addBuilding('enemy', 'tesla', 63, 60);
  assert.ok(t1 && t2);
  const myUnits = w.unitsOf('player').map(u => u.id);
  w.messages.length = 0;
  w.cmdMove('player', myUnits, 61, 60, 'attackmove');
  assert.equal(w.messages.some(msg => msg.text.includes('防御塔')), false, 'Unexplored fog=0 turrets must never be leaked');

  // Previously explored fog=1 turrets DO warn in single-player
  w.fog[w.idx(Math.floor(t1.x), Math.floor(t1.y))] = 1;
  w.fog[w.idx(Math.floor(t2.x), Math.floor(t2.y))] = 1;
  w.turretTipTick = -9999;
  w.cmdMove('player', myUnits, 61, 60, 'attackmove');
  assert.equal(w.messages.some(msg => msg.text.includes('侦察记忆')), true);
});

test('Phase0-4: autoMacro preserves displaced build progress via _savedProg instead of destroying it', () => {
  const m = createMatch({ seed: 1337, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.autoMacro.player = true;
  w.power.player = { supply: 20, demand: 80, low: true };
  w.credits.player = 5000;
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  yard.queue = ['barracks'];
  yard.progress = 120; // 40% done
  w.tickAutoMacro();
  assert.equal(yard.queue[0], 'power', 'Emergency power prioritizes ahead of <70% item');
  assert.equal(yard.queue[1], 'barracks', 'Displaced item remains next in queue');
  assert.equal(yard._savedProg?.barracks, 120, 'Displaced item progress must be preserved instead of destroyed');
  // Placing emergency power resumes barracks right at 120 ticks!
  w.sides.player.placing = 'power';
  w.cmdPlaceNearBase('player');
  assert.equal(yard.queue[0], 'barracks');
  assert.equal(yard.progress, 120, 'Barracks must resume seamlessly at saved 120-tick progress');
});

test('Phase0-5: Command allowlist blocks agent & P2P cheat injections and strips force flag', () => {
  const m = createMatch({ seed: 1234, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  for (const bad of ['audienceMutator', 'audienceDrop', 'audienceSupport', 'suddenDeath', 'onboardBonus', 'nextWave']) {
    assert.equal(isPlayerAllowedCommand(bad), false, `${bad} must not be player-allowed`);
    const norm = normalizeAgentAction(w, 'player', { type: bad, unitType: 'apoc', force: true });
    assert.ok(norm.error, `normalizeAgentAction must reject ${bad}`);
  }
  const received = [];
  const p2p = new P2pClient({}, { commandFilter: isPlayerAllowedCommand });
  p2p.combiner = { receivePeer(pkt) { received.push(pkt); } };
  p2p.handleMessage({
    type: 'turn',
    turn: 1,
    commands: [
      { type: 'audienceDrop', unitType: 'apoc', force: true },
      { type: 'move', ids: [1], x: 10, y: 10, force: true },
    ],
  });
  assert.equal(received.length, 1);
  assert.equal(received[0].commands.length, 1);
  assert.equal(received[0].commands[0].type, 'move');
  assert.equal('force' in received[0].commands[0], false, 'force flag must be stripped from remote peer commands');
});

test('Phase0-6: Reverse-proxy loopback auth bypass is closed & Arena seat tokens protect observe/resign', () => {
  const proxiedLoopback = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': '203.0.113.9' },
  };
  assert.equal(
    isRequestWriteAuthorized(proxiedLoopback, { bridgeToken: 'secret-tok', admin: false }),
    false,
    'Proxied 127.0.0.1 request without token must be rejected',
  );
  assert.equal(
    isRequestWriteAuthorized({ ...proxiedLoopback, headers: { ...proxiedLoopback.headers, 'x-bridge-token': 'secret-tok' } }, { bridgeToken: 'secret-tok', admin: false }),
    true,
  );
  assert.equal(
    isRequestWriteAuthorized({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }, { bridgeToken: 'secret-tok', admin: false, requireToken: true }),
    false,
    'requireToken=true must reject direct loopback without token',
  );

  const mgr = createArenaManager({ persistLeaderboard: false, persistViewers: false });
  const room = mgr.createMatchRoom({ preset: 'agent_vs_agent', stepMode: true, seed: 5555, autoStart: true });
  const blueSeat = mgr.joinSeat(room.id, { side: 'player', agentName: 'BlueBot' });
  const redSeat = mgr.joinSeat(room.id, { side: 'enemy', agentName: 'RedBot' });
  assert.throws(
    () => mgr.observe(room.id, { side: 'enemy', token: blueSeat.token, isAdmin: false }),
    err => err.statusCode === 403,
    'Blue seat token must not observe Red side',
  );
  assert.throws(
    () => mgr.controlMatch(room.id, { action: 'resign', side: 'enemy', token: blueSeat.token, isAdmin: false }),
    err => err.statusCode === 401,
    'Blue seat token must not force-resign Red side',
  );
  const okObs = mgr.observe(room.id, { side: 'player', token: blueSeat.token, isAdmin: false, fullVision: true });
  assert.equal(okObs.visibleEnemies.totalVisible, 0, 'Non-admin active observe must ignore fullVision=true');
  assert.ok(redSeat.token);
  mgr.controlMatch(room.id, { action: 'delete' });
});

test('Phase0-7: Spatial WebAudio pool reuses fixed nodes, BGM drums bypass SFX cap & mobile ToneMapping syncs', () => {
  let createdGains = 0;
  const fakeNode = () => ({
    gain: { value: 1 }, frequency: { value: 1000 }, Q: { value: 1 }, pan: { value: 0 },
    threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 1 }, attack: { value: 0 },
    delayTime: { value: 0 }, curve: null, oversample: 'none', buffer: null,
    connect(next) { return next; }, disconnect() {},
  });
  const fakeCtx = {
    sampleRate: 44100, currentTime: 0, destination: fakeNode(),
    createGain() { createdGains++; return fakeNode(); },
    createDynamicsCompressor: fakeNode,
    createWaveShaper: fakeNode,
    createBiquadFilter: fakeNode,
    createStereoPanner: fakeNode,
    createConvolver: fakeNode,
    createDelay: fakeNode,
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ buffer: null, playbackRate: { value: 1 }, connect(n) { return n; }, start() {}, onended: null }),
  };
  const mixer = createAudioBusGraph(fakeCtx);
  assert.equal(mixer.spatialPoolSize, 15);
  const gainsAfterInit = createdGains;
  const n1 = mixer.createSpatialOutput(10, 10, { x: 10, y: 10, dist: 20 });
  const n2 = mixer.createSpatialOutput(10, 10, { x: 10, y: 10, dist: 20 });
  assert.equal(n1, n2, 'Spatial pool must reuse permanent bin nodes');
  assert.equal(createdGains, gainsAfterInit, 'createSpatialOutput must allocate 0 new AudioNodes');
  mixer.dispose();

  const snd = new Sound();
  snd.ctx = fakeCtx;
  snd.sfxBus = fakeNode();
  snd.musicBus = fakeNode();
  snd.voiceBus = fakeNode();
  snd.sfxCache.set('rifle', {});
  snd.sfxCache.set('drum_kick', {});
  snd._activeSfx = 36;
  assert.equal(snd.playSample('rifle'), false, 'Throttled combat SFX must return false so synth layers skip too');
  assert.equal(snd.playSample('drum_kick', { out: snd.musicBus }), true, 'Music drums must never be dropped by SFX cap');
  assert.equal(snd._activeSfx, 36, 'Music drums must not consume SFX polyphony budget');

  // ToneMapping sync: postfx=false -> ACESFilmicToneMapping; postfx=true -> NoToneMapping
  const mockRen = {
    quality: { postfx: false, shadowFast: true, shadowSkipFrames: 2, mobileOptimized: true },
    qualityTier: 'medium',
    lowfx: false,
    dynLevel: 0,
    terrainMat: { userData: { uFastTerrain: { value: 0 } } },
    renderer: { shadowMap: { type: null, enabled: true, autoUpdate: true, needsUpdate: false }, toneMapping: THREE.NoToneMapping, toneMappingExposure: 1 },
  };
  applyMobileRenderProfile(mockRen);
  assert.equal(mockRen.renderer.toneMapping, THREE.ACESFilmicToneMapping);
  assert.equal(mockRen.terrainMat.userData.uFastTerrain.value, 1.0);

  // L0 net purity
  assert.equal(defaultLanWsUrl().includes('192.168.'), false);
  assert.equal(buildP2pInviteUrl('P1:ABC', 'https://appassets.androidplatform.net/index.html').includes('futurewar'), false);
});
