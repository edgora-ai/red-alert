import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { Sound } from '../src/audio/audio.js';
import { BuildingActor, CombatUnitActor } from '../src/render/livingActors.js';

describe('Audit Wave 4: Audio Drain Unit Fix, Bus Ducking & Fog-of-War Closure', () => {
  it('P0-13 & P1-16: Sound.drain triggers weld, bossTelegraph, shatterCrit & suppressed (no ms-vs-sec silence) and preserves duckBuses', () => {
    const s = new Sound();
    const played = [];
    const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
    const node = () => ({
      gain: param(), frequency: param(), Q: param(), pan: param(),
      connect(n) { return n; }, start() {}, stop() {},
    });
    s.ctx = {
      state: 'running',
      currentTime: 12.5,
      sampleRate: 44100,
      destination: {},
      createGain: node,
      createBiquadFilter: node,
      createOscillator: () => ({ ...node(), type: 'sine' }),
      createBufferSource: () => ({ ...node(), buffer: null }),
      createStereoPanner: node,
      suspend() { this.state = 'suspended'; return Promise.resolve(); },
      resume() { this.state = 'running'; return Promise.resolve(); },
    };
    s.sfxBus = node();
    s.musicBus = node();
    s.ambienceBus = node();
    s.verbIn = node();
    s.noiseBuf = {};
    s.playSample = name => played.push(`sample:${name}`);
    s.playVoice = id => played.push(`voice:${id}`);
    s.noise = () => played.push('noise');
    s.tone = () => played.push('tone');
    s.thump = () => played.push('thump');

    s.drain([
      { type: 'weld', x: 48, y: 48 },
      { type: 'bossTelegraph', x: 48, y: 48 },
      { type: 'shatterCrit', x: 48, y: 48 },
      { type: 'suppressed', x: 48, y: 48 },
    ], { x: 48, y: 48, yaw: 0, dist: 22 });

    assert.ok(played.includes('sample:ui_alarm'), 'bossTelegraph fires ui_alarm through drain()');
    assert.ok(played.includes('voice:shatter_crit'), 'shatterCrit fires voice through drain()');
    assert.ok(played.filter(p => p === 'noise').length >= 3, 'weld, shatterCrit, suppressed all fire audio');

    // duckBuses sets _duckUntil so updateScene does not overwrite ambienceBus during hold
    let ambWrites = 0;
    s.ambienceBus.gain.setTargetAtTime = () => { ambWrites++; };
    s.duckBuses(0.5, 0.4, 0.8, 0.5);
    const writesAfterDuck = ambWrites;
    s.updateScene({ mapType: 'standard', tod: 'day', weather: 'clear', cam: { x: 48, y: 48, dist: 22 } });
    assert.equal(ambWrites, writesAfterDuck, 'updateScene must not overwrite active duckBuses window');

    // Pause suspends AudioContext cleanly
    s.setSuspended(true);
    assert.equal(s.ctx.state, 'suspended');
    s.setSuspended(false);
    assert.equal(s.ctx.state, 'running');
  });

  it('P0-12: BuildingActor & CombatUnitActor suppress ambient particle leaks when enemy is in Fog of War', () => {
    const m = createMatch({ seed: 10401, map: 'plains', mode: GAME_MODES.classic });
    const w = m.world;
    w.fog.fill(0); // everything fogged
    const ey = w.buildingsOf('enemy')[0];
    ey.queue.push('power');
    const eu = w.addUnit('enemy', 'tyrant', ey.x - 1, ey.y);
    eu.order = { type: 'move', x: 50, y: 50 };

    let spawned = 0;
    const ctx = {
      world: w,
      isNearCam: () => true,
      groundAt: () => 0,
      particles: { spawn() { spawned++; } },
    };
    const fakeRec = { group: { scale: { set() {}, x: 1 }, position: { y: 0 }, rotation: { x: 0, z: 0 } } };
    const bAct = new BuildingActor({ entityId: ey.id, buildingType: ey.type, x: ey.x, z: ey.y, rec: fakeRec });
    bAct.ambientT = 0;
    bAct.onUpdate(0.1, 1.0, ctx);

    const uAct = new CombatUnitActor({ entityId: eu.id, unitType: eu.type, x: eu.x, z: eu.y, rec: fakeRec });
    uAct.onUpdate(0.1, 1.0, ctx);

    assert.equal(spawned, 0, 'Hidden enemy buildings and units must emit 0 particles through fog');
  });
});
