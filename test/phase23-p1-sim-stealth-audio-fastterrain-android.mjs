import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { castHeroSkill } from '../src/sim/powers.js';
import { cmdHijack, updateHijackOrder } from '../src/sim/tricks.js';
import {
  popQueued, cmdToggleHoldFire, cmdEscort, cmdReturnOre, cmdTurretFocus,
  cmdForceFire, cmdFieldRepair, cmdGarrison, cmdEmbark, cmdEvacuate,
} from '../src/sim/unitOrders.js';
import { cmdToggleLoop, cmdTogglePower, cmdToggleHoldProd, cmdSellMany } from '../src/sim/production.js';
import { deploySmoke } from '../src/sim/teamplay.js';
import { retreatDamagedUnits } from '../src/sim/combatTactics.js';
import { executeAgentActions } from '../src/sim/agentProtocol.js';
import { Sound } from '../src/audio/audio.js';
import { tone, noise } from '../src/audio/audioSynth.js';
import { applyMobileRenderProfile, syncTerrainFastMode } from '../src/render/mobilePerf.js';

function makeClassicWorld(seed = 2301) {
  const seats = presetSeats(2, false, 'normal', false);
  return createMatch({ seed, map: 'standard', mode: GAME_MODES.classic, seats }).world;
}

test('Phase 23 P1-1: castHeroSkill rejects non-array ids, guards NaN/Infinity dir, and blocks stealth/fog maphacks', () => {
  const w = makeClassicWorld(2301);
  // Clear distant units so sight/detection is controlled explicitly
  for (const u of [...w.unitsOf('player'), ...w.unitsOf('enemy')]) w.killEntity(u);

  // 1. Non-array ids must return false without throwing
  assert.equal(castHeroSkill(w, 'player', 123), false);
  assert.equal(castHeroSkill(w, 'player', null), false);

  // 2. NaN / Infinity coords must never poison u.dir on titan or gunship
  const titan = w.addUnit('player', 'titan', 40, 48);
  titan.dir = 0.5;
  castHeroSkill(w, 'player', [titan.id], Infinity, NaN);
  assert.ok(Number.isFinite(titan.dir), 'titan.dir must stay finite when given Infinity/NaN');

  const gunship = w.addUnit('player', 'gunship', 32, 48);
  gunship.dir = 0.25;
  assert.equal(castHeroSkill(w, 'player', [gunship.id], NaN, NaN), false,
    'gunship with NaN coords and no visible targets must not fire');
  assert.ok(Number.isFinite(gunship.dir), 'gunship.dir must stay finite');

  // 3. Cloaked enemy Mirage tank must NOT be auto-targeted by carrier, gunship, or volkov
  const carrier = w.addUnit('player', 'carrier', 20, 24);
  const mirage = w.addUnit('enemy', 'mirage', 26, 24);
  mirage.cloak = 0; // fully cloaked
  w.updateFog();
  const hpBefore = mirage.hp;

  assert.equal(castHeroSkill(w, 'player', [carrier.id]), false,
    'carrier must not lock onto or reveal undetected cloaked mirage');
  assert.equal(mirage.hp, hpBefore, 'undetected cloaked mirage must take 0 damage from carrier');

  // Volkov within radius must not strike cloaked mirage
  const volkov = w.addUnit('enemy', 'volkov', 42, 24);
  const pMirage = w.addUnit('player', 'mirage', 45, 24);
  pMirage.cloak = 0;
  w.updateFog();
  const pMirageHpBefore = pMirage.hp;
  castHeroSkill(w, 'enemy', [volkov.id]);
  assert.equal(pMirage.hp, pMirageHpBefore, 'volkov must not strike undetected cloaked mirage');

  // Once mirage breaks cloak (revealed), carrier CAN lock and hit it
  mirage.cloak = 30;
  carrier.skillCd = 0;
  w.updateFog();
  assert.equal(castHeroSkill(w, 'player', [carrier.id]), true,
    'carrier should strike revealed enemy mirage');
  assert.ok(mirage.hp < hpBefore, 'revealed mirage should take damage');
});

test('Phase 23 P1-2: updateHijackOrder/cmdTurretFocus/popQueued block cloaked stealth tracking, _deadPos respects fog & non-array ids never crash', () => {
  const w = makeClassicWorld(2302);
  for (const u of [...w.unitsOf('player'), ...w.unitsOf('enemy')]) w.killEntity(u);

  // 1. Hijack chase aborts if enemy mirage re-cloaks
  const eng = w.addUnit('player', 'engineer', 40, 48);
  const mirage = w.addUnit('enemy', 'mirage', 48, 48);
  mirage.hp = mirage.maxHp * 0.2;
  mirage.cloak = 20; // temporarily revealed
  w.updateFog();
  assert.equal(cmdHijack(w, 'player', [eng.id], mirage.id), true);
  assert.equal(eng.order?.type, 'hijack');

  // Mirage re-cloaks and relocates — updateHijackOrder must abort instead of tracking
  mirage.cloak = 0;
  mirage.x = 56;
  mirage.y = 56;
  w.updateFog();
  updateHijackOrder(w, eng);
  assert.notEqual(eng.order?.type, 'hijack', 'updateHijackOrder must abort when target re-cloaks');

  // 2. cmdTurretFocus rejects undetected cloaked mirage
  const pYard = w.buildingsOf('player')[0];
  const turret = w.addBuilding('player', 'prism_tower', Math.min(86, pYard.tx + 4), pYard.ty);
  assert.equal(cmdTurretFocus(w, 'player', [turret.id], mirage.id), false,
    'cmdTurretFocus must reject cloaked mirage');
  assert.notEqual(turret.focusTargetId, mirage.id);

  // 3. popQueued skips queued attack & hijack on undetected cloaked mirage
  const tank = w.addUnit('player', 'cheetah', 40, 44);
  tank.oq = [{ type: 'attack', targetId: mirage.id }, { type: 'hijack', targetId: mirage.id }];
  assert.equal(popQueued(w, tank), false, 'popQueued must skip queued attack/hijack on cloaked mirage');

  // 4. agentProtocol _deadPos fallback must NOT leak coordinates in Fog of War
  const hiddenEnemy = w.addUnit('enemy', 'tyrant', 84, 14);
  const hiddenId = hiddenEnemy.id;
  w.updateFog();
  w.killEntity(hiddenEnemy); // populates world._deadPos in unexplored fog
  const res = executeAgentActions(w, 'player', [{ type: 'attack', ids: [tank.id], targetId: hiddenId }]);
  assert.equal(res.appliedCommands.some(c => c.type === 'attackmove' && Math.round(c.x) === 84), false,
    'agentProtocol must not leak unseen fog _deadPos coordinates via attackmove fallback');

  // 5. Non-array cmd.ids must never throw TypeError across agentProtocol or sim order handlers
  const sellRes = executeAgentActions(w, 'player', [{ type: 'sell', ids: 123 }]);
  assert.equal(sellRes.appliedCount, 0);
  assert.equal(sellRes.results[0].ok, false);

  for (const fn of [
    () => cmdToggleLoop(w, 'player', 123),
    () => cmdTogglePower(w, 'player', 123),
    () => cmdToggleHoldProd(w, 'player', 123),
    () => cmdSellMany(w, 'player', 123),
    () => cmdToggleHoldFire(w, 'player', 123),
    () => cmdEscort(w, 'player', 123, tank.id),
    () => cmdReturnOre(w, 'player', 123),
    () => cmdTurretFocus(w, 'player', 123, mirage.id),
    () => cmdForceFire(w, 'player', 123, 50, 50),
    () => cmdFieldRepair(w, 'player', 123, tank.id),
    () => cmdGarrison(w, 'player', 123, pYard.id),
    () => cmdEmbark(w, 'player', 123, tank.id),
    () => cmdEvacuate(w, 'player', 123),
    () => deploySmoke(w, 'player', 123),
    () => retreatDamagedUnits(w, 'player', 123),
  ]) {
    assert.equal(fn(), false, 'Non-array ids must cleanly return false without throwing');
  }
});

test('Phase 23 P1-3: playVoiceBuffer disconnects src/gain/closeGain on natural end & suspended AudioContext blocks node allocation', () => {
  const created = { bufSrc: [], osc: [], gain: [], biquad: [] };
  const makeParam = () => ({
    value: 1,
    setValueAtTime() {},
    setTargetAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  });
  const makeNode = list => {
    const n = {
      disconnected: 0,
      type: '',
      buffer: null,
      loop: false,
      playbackRate: { value: 1 },
      frequency: makeParam(),
      Q: { value: 1 },
      gain: makeParam(),
      connect(dest) { return dest; },
      disconnect() { this.disconnected++; },
      start() {},
      stop() {},
      onended: null,
    };
    list.push(n);
    return n;
  };

  const mockCtx = {
    state: 'running',
    currentTime: 2.0,
    sampleRate: 44100,
    createBufferSource: () => makeNode(created.bufSrc),
    createOscillator: () => makeNode(created.osc),
    createGain: () => makeNode(created.gain),
    createBiquadFilter: () => makeNode(created.biquad),
  };

  const snd = new Sound();
  snd.ctx = mockCtx;
  snd.voiceBus = makeNode([]);
  snd.sfxBus = makeNode([]);
  snd.musicBus = makeNode([]);
  snd.ambienceBus = makeNode([]);
  snd.noiseBuf = { duration: 1, sampleRate: 44100, length: 44100 };

  // 1. Play a radio voice line and let it complete naturally
  const buf = { duration: 0.8, sampleRate: 44100, length: 35280 };
  const played = snd.playVoiceBuffer(buf, { radio: true, priority: 2, category: 'unit', profile: 'std' });
  assert.equal(played, true);
  assert.ok(snd.activeVoice?.src && snd.activeVoice?.gain && snd.activeVoice?.closeGain);

  const voiceSrc = snd.activeVoice.src;
  const voiceGain = snd.activeVoice.gain;
  const closeGain = snd.activeVoice.closeGain;

  // Trigger all onended callbacks (voice clip + opening/closing radio squelch nodes)
  for (const s of [...created.bufSrc, ...created.osc]) s.onended?.();

  assert.equal(voiceSrc.disconnected, 1, 'voice BufferSourceNode must disconnect on natural end');
  assert.equal(voiceGain.disconnected, 1, 'voice GainNode must disconnect on natural end');
  assert.equal(closeGain.disconnected, 1, 'radio closeGain must disconnect once closing squelch finishes');
  assert.equal(snd.activeVoice, null, 'activeVoice must clear after natural end');

  // 2. When AudioContext is suspended, all SFX/voice/synth/drain entrypoints must refuse node creation
  mockCtx.state = 'suspended';
  const beforeCount = created.bufSrc.length + created.osc.length + created.gain.length;
  snd.sfxCache.set('ui_click', buf);
  assert.equal(snd.playSample('ui_click'), false);
  assert.equal(snd.playVoiceBuffer(buf, { radio: true, priority: 2 }), false);
  assert.equal(tone(snd, { freq: 440, dur: 0.1 }), false);
  assert.equal(noise(snd, { dur: 0.1 }), false);
  snd.drain([{ type: 'boom', x: 10, y: 10 }]);
  const afterCount = created.bufSrc.length + created.osc.length + created.gain.length;
  assert.equal(afterCount, beforeCount, 'Suspended AudioContext must allocate 0 new AudioNodes');
  assert.equal(snd._activeSfx || 0, 0, 'Suspended AudioContext must not leak _activeSfx counter');
});

test('Phase 23 P1-4: syncTerrainFastMode binds terrainLayers[0] uFastTerrain across mobile profiles & thermal throttling', () => {
  const uFastTerrain = { value: 0.0 };
  const ren = {
    renderer: {
      shadowMap: { type: 0, enabled: true, autoUpdate: true, needsUpdate: false },
      toneMapping: 0,
      toneMappingExposure: 1,
    },
    quality: { mobileOptimized: true, shadowFast: true, shadowSkipFrames: 2, postfx: false },
    qualityTier: 'medium',
    lowfx: false,
    dynLevel: 0,
    terrainLayers: [{ material: { userData: { uFastTerrain } } }],
  };

  // Mobile medium must activate uFastTerrain = 1.0 via terrainLayers[0]
  applyMobileRenderProfile(ren);
  assert.equal(uFastTerrain.value, 1.0, 'Mobile medium must set uFastTerrain = 1.0');

  // Mobile high at dynLevel 0 uses full terrain shading
  ren.qualityTier = 'high';
  syncTerrainFastMode(ren);
  assert.equal(uFastTerrain.value, 0.0, 'Mobile high at dynLevel 0 should set uFastTerrain = 0.0');

  // Thermal throttling (dynLevel >= 1) on mobile high activates fast terrain
  ren.dynLevel = 1;
  syncTerrainFastMode(ren);
  assert.equal(uFastTerrain.value, 1.0, 'Mobile high under thermal dynLevel >= 1 must set uFastTerrain = 1.0');

  // Desktop high keeps full terrain shading
  ren._mobileOptimized = false;
  ren.dynLevel = 0;
  syncTerrainFastMode(ren);
  assert.equal(uFastTerrain.value, 0.0, 'Desktop high keeps uFastTerrain = 0.0');
});

test('Phase 23 P1-5: Android MainActivity coordinates onPause/onStop JS lifecycle handshake before freezing timers', () => {
  const ktSrc = fs.readFileSync(
    path.resolve('android/app/src/main/java/com/futurewar/redalert/MainActivity.kt'),
    'utf8',
  );
  assert.match(ktSrc, /private fun pauseWebViewAfterJs\(/);
  assert.match(ktSrc, /private fun cancelPendingPause\(\)/);
  assert.match(ktSrc, /if \(isInMultiWindowMode\)[\s\S]{0,200}pauseWebViewAfterJs\([\s\S]{0,80}alsoPauseTimers = true/,
    'Multi-window onStop must await JS pause handshake before pausing WebView & timers');
  assert.match(ktSrc, /else if \(pendingPauseRunnable != null\)\s*\{\s*pendingStopTimers = true\s*\}/,
    'Single-window onStop must defer pauseTimers() when onPause JS handshake is still in flight');
});
