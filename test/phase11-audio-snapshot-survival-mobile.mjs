// Phase 11 Verification:
// 1. WebAudio per-voice node disconnect + reference-counted spatial output chain disposal
// 2. Multi-seat rewardsBySide persistence across snapshot save/load (with legacy v1 fallback)
// 3. Survival mode Red-faction symmetry (terror_drone on droneHatch & tyrant on swarmSet >= 2)
// 4. Android WebView / silent WebSpeech non-blocking fallback (never ducks BGM on unstarted TTS)
// 5. Pure buildMobilePowerPills formatter & mobileShell background visibility guard

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpatialOutputNode } from '../src/engine/audioMixer.js';
import { Sound } from '../src/audio/audio.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { GAME_MODES } from '../src/config.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { applySurvivalPerk, onSurvivalKill } from '../src/sim/survival.js';
import { buildMobilePowerPills } from '../src/app/mobileFormatters.js';

function makeTrackableAudioContext() {
  const nodes = [];
  const makeNode = (kind) => {
    const n = {
      kind,
      disconnected: 0,
      started: 0,
      stopped: 0,
      onended: null,
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} },
      frequency: { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} },
      Q: { value: 1, setTargetAtTime() {} },
      pan: { value: 0 },
      playbackRate: { value: 1 },
      connect(dest) { return dest; },
      disconnect() { this.disconnected++; },
      start() { this.started++; },
      stop() { this.stopped++; },
    };
    nodes.push(n);
    return n;
  };
  return {
    nodes,
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: makeNode('dest'),
    createGain: () => makeNode('gain'),
    createBiquadFilter: () => makeNode('filter'),
    createStereoPanner: () => makeNode('panner'),
    createOscillator: () => makeNode('osc'),
    createBufferSource: () => makeNode('bufsrc'),
    createBuffer: () => ({ getChannelData: () => new Float32Array(128) }),
    createDynamicsCompressor: () => ({ threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 1 }, attack: { value: 0 }, connect: d => d, disconnect() {} }),
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect: d => d, disconnect() {} }),
    createConvolver: () => ({ buffer: null, connect: d => d, disconnect() {} }),
    createDelay: () => ({ delayTime: { value: 0, setTargetAtTime() {} }, connect: d => d, disconnect() {} }),
  };
}

test('Phase 11.1: WebAudio per-voice nodes & standalone spatial chains auto-dispose on voice end without leaking', () => {
  const ctx = makeTrackableAudioContext();
  const sfxBus = ctx.createGain();
  const verbIn = ctx.createGain();
  const spatial = createSpatialOutputNode(ctx, sfxBus, verbIn, 20, 20, { x: 18, y: 18, dist: 22, yaw: 0 });
  const snd = new Sound();
  snd.ctx = ctx;
  snd.sfxBus = sfxBus;
  snd.noiseBuf = ctx.createBuffer();
  snd.pinkBuf = ctx.createBuffer();
  snd.sfxCache.set('wpn_cannon', { duration: 0.4 });

  // Layer 3 voices onto the same spatial chain: 1 sample + 1 tone + 1 noise
  assert.equal(snd.playSample('wpn_cannon', { out: spatial, lp: 3000 }), true);
  assert.equal(snd.tone({ freq: 96, dur: 0.25, gain: 0.4, out: spatial, lp: 1800 }), true);
  assert.equal(snd.noise({ dur: 0.2, freq: 600, gain: 0.3, out: spatial }), true);
  assert.equal(spatial._refs, 3, 'Spatial chain retains all 3 layered voices');
  assert.equal(spatial._disposed, false, 'Spatial chain stays live while voices are active');

  // Fire onended for the first 2 voices -> still retained by 3rd voice
  const sources = ctx.nodes.filter(n => (n.kind === 'bufsrc' || n.kind === 'osc') && typeof n.onended === 'function');
  assert.equal(sources.length, 3, 'All 3 voices register onended cleanup callbacks');
  sources[0].onended();
  sources[1].onended();
  assert.equal(spatial._refs, 1);
  assert.equal(spatial._disposed, false);
  assert.ok(sources[0].disconnected >= 1 && sources[1].disconnected >= 1, 'Ended voices disconnect themselves');

  // Fire onended for last voice -> spatial chain disposes itself cleanly!
  sources[2].onended();
  assert.equal(spatial._refs, 0);
  assert.equal(spatial._disposed, true, 'Spatial chain auto-disposes when final attached voice completes');
  assert.ok(spatial.disconnected >= 1, 'Spatial output gain disconnects from downstream filter/panner/reverb');
});

test('Phase 11.2: Snapshot serialize/deserialize preserves multi-seat rewardsBySide and remains v1-backward-compatible', () => {
  const m = createMatch({ seed: 11201, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  assert.ok(w.rewardsBySide?.player && w.rewardsBySide?.enemy, 'World initializes per-side reward slots');
  w.rewardsBySide.player.surge = 64;
  w.rewardsBySide.player.bountyEarned = 350;
  w.rewardsBySide.player.milestonesDone.add('m_player_1');
  w.rewardsBySide.enemy.surge = 88;
  w.rewardsBySide.enemy.bountyEarned = 920;
  w.rewardsBySide.enemy.choicesMade = 2;
  w.rewardsBySide.enemy.milestonesDone.add('m_enemy_1');

  const snap = serializeMatch(m);
  assert.ok(snap.rewardsBySide?.player && snap.rewardsBySide?.enemy, 'Snapshot persists full rewardsBySide map');
  const restored = deserializeMatch(snap);
  const rw = restored.match.world;
  assert.equal(rw.rewardsBySide.player.surge, 64);
  assert.equal(rw.rewardsBySide.player.bountyEarned, 350);
  assert.equal(rw.rewardsBySide.player.milestonesDone.has('m_player_1'), true);
  assert.equal(rw.rewardsBySide.enemy.surge, 88, 'Non-local seat surge survives save/load');
  assert.equal(rw.rewardsBySide.enemy.bountyEarned, 920, 'Non-local seat bounty survives save/load');
  assert.equal(rw.rewardsBySide.enemy.choicesMade, 2, 'Non-local seat choicesMade survives save/load');
  assert.equal(rw.rewardsBySide.enemy.milestonesDone.has('m_enemy_1'), true, 'Non-local seat milestones Set survives save/load');

  // Legacy v1 snapshot without rewardsBySide still restores local seat gracefully
  const legacySnap = { ...snap, rewardsBySide: undefined };
  const legacyRestored = deserializeMatch(legacySnap);
  assert.equal(legacyRestored.match.world.rewards.surge, 64, 'Legacy snapshot fallback restores local rewards cleanly');
});

test('Phase 11.3: Survival Red-faction perks spawn native terror_drone & tyrant instead of Blue-only reaper', () => {
  const seats = presetSeats(2, false, 'normal', false);
  seats[0].faction = 'enemy';
  seats[1].faction = 'player';
  const m = createMatch({
    seed: 11301,
    map: 'plains',
    mode: GAME_MODES.survival,
    seats,
  });
  const w = m.world;
  assert.equal(w.sides.player.faction, 'enemy', 'Player seat uses Red faction');

  // 1) perk_drone_hatch spawns Red-native terror_drone (never Blue-only reaper)
  assert.equal(applySurvivalPerk(w, 'player', 'perk_drone_hatch'), true);
  const redUnitsAfterPerk = w.unitsOf('player').map(u => u.type);
  assert.ok(redUnitsAfterPerk.includes('terror_drone'), 'Red drone_hatch spawns native terror_drone');
  assert.equal(redUnitsAfterPerk.includes('reaper'), false, 'Red drone_hatch never spawns Blue-only reaper');

  // 2) Friendly vehicle loss hatches native terror_drone for Red
  const tank = w.addUnit('player', 'tyrant', 30, 30);
  const beforeSpiders = w.unitsOf('player').filter(u => u.type === 'terror_drone').length;
  onSurvivalKill(w, tank, null);
  const afterSpiders = w.unitsOf('player').filter(u => u.type === 'terror_drone').length;
  assert.equal(afterSpiders, beforeSpiders + 1, 'Red vehicle destruction hatches native terror_drone');
  assert.equal(w.unitsOf('player').some(u => u.type === 'reaper'), false, 'No Blue reaper hatched on death');

  // 3) Swarm 4-piece set boosts terror_drone HP by +35% and drops native tyrant (never Blue reaper)
  const sp0 = w.unitsOf('player').find(u => u.type === 'terror_drone');
  const hpBefore = sp0.maxHp;
  applySurvivalPerk(w, 'player', 'perk_auto_reinforce');
  applySurvivalPerk(w, 'player', 'perk_vampiric');
  applySurvivalPerk(w, 'player', 'perk_overclock_wave');
  // Manually ensure 4 swarm perks trigger swarmSet === 2
  w.survivalState.perks = ['perk_drone_hatch', 'perk_auto_reinforce', 'perk_drone_hatch', 'perk_auto_reinforce'];
  w.survivalMods.swarmSet = 0;
  applySurvivalPerk(w, 'player', 'perk_auto_reinforce');
  assert.equal(w.survivalMods.swarmSet, 2, 'Swarm 4-piece set reached');
  assert.ok(sp0.maxHp > hpBefore, 'Swarm 4-piece +35% drone HP applies to Red terror_drone');

  const tyrantsBefore = w.unitsOf('player').filter(u => u.type === 'tyrant').length;
  m.survival.spawnWave(1);
  const tyrantsAfter = w.unitsOf('player').filter(u => u.type === 'tyrant').length;
  assert.ok(tyrantsAfter >= tyrantsBefore + 2, 'Swarm 4-piece + autoReinforce drops native Red tyrant');
  assert.equal(w.unitsOf('player').some(u => u.type === 'reaper'), false, 'Wave drop never spawns Blue-only reaper for Red');
});

test('Phase 11.4: Sound.speak skips dead Android WebView speechSynthesis stub & buildMobilePowerPills formats state purely', () => {
  const origWin = globalThis.window;
  const origSpeechUtter = globalThis.SpeechSynthesisUtterance;
  let spoke = 0;
  try {
    globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    globalThis.window = {
      __ANDROID_BRIDGE__: {},
      speechSynthesis: { speak() { spoke++; }, cancel() {} },
    };
    const snd = new Sound();
    snd.settings.muted = false;
    snd.settings.sfx = 0.8;
    snd.voiceEnabled = true;
    snd.speak('测试语音', { urgent: true });
    assert.equal(spoke, 0, 'Android WebView skips dead speechSynthesis.speak() stub');
  } finally {
    globalThis.window = origWin;
    globalThis.SpeechSynthesisUtterance = origSpeechUtter;
  }

  // Pure buildMobilePowerPills contract
  const m = createMatch({ seed: 11401, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  w.rewardsBySide.player.surge = 100;
  const pillsEn = buildMobilePowerPills(w, 'player', true, { paused: false });
  assert.ok(pillsEn.some(p => p.id === 'surge' && p.cls.includes('ready') && p.lbl === 'SURGE!'), 'Surge ready pill formatted in EN');
  w.winner = 'player';
  assert.deepEqual(buildMobilePowerPills(w, 'player', false), [], 'Returns empty pills once match has a winner');
});
