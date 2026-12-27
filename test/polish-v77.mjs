import test from 'node:test';
import assert from 'node:assert/strict';
import { Sound, computeSpatialMix } from '../src/audio/audio.js';

function makeMockAudioCtx() {
  const makeParam = (init = 0) => ({
    value: init,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => ({ connect(dst) { return dst; }, ...extra });
  return {
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    resume() {},
    createGain: () => node({ gain: makeParam(1) }),
    createDynamicsCompressor: () => node({ threshold: makeParam(0), knee: makeParam(0), ratio: makeParam(1), attack: makeParam(0) }),
    createWaveShaper: () => node({ curve: null, oversample: 'none' }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: makeParam(22000), Q: makeParam(1) }),
    createConvolver: () => node({ buffer: null }),
    createDelay: () => node({ delayTime: makeParam(0) }),
    createStereoPanner: () => node({ pan: makeParam(0) }),
    createBuffer: (ch, len) => ({ length: len, sampleRate: 44100, duration: len / 44100, getChannelData: () => new Float32Array(len) }),
    createOscillator: () => node({ type: 'sine', frequency: makeParam(440), detune: makeParam(0), start() {}, stop() {} }),
    createBufferSource: () => node({ buffer: null, loop: false, playbackRate: makeParam(1), start() {}, stop() {} }),
  };
}

test('V77: Camera-altitude spatial audio mix rolls off high frequencies & widens theatre reverb at strategic zoom, while combat heat ducks ambience', () => {
  // 1) Pure spatial mix comparison: close tactical zoom vs high strategic overview
  const close = computeSpatialMix(54, 48, { x: 48, y: 48, yaw: 0, dist: 16 }, 'standard');
  const high = computeSpatialMix(54, 48, { x: 48, y: 48, yaw: 0, dist: 62 }, 'standard');
  assert.ok(close.cutoff > high.cutoff + 5000, `strategic zoom rolls off harsh highs (close=${close.cutoff}Hz, high=${high.cutoff}Hz)`);
  assert.ok(close.vol > high.vol, 'strategic zoom attenuates direct close volume slightly');
  assert.ok(Math.abs(close.pan) > Math.abs(high.pan), 'strategic zoom narrows extreme stereo panning for theatre cohesion');
  assert.ok((high.reverbSend / high.vol) > (close.reverbSend / close.vol), 'strategic zoom raises wet/dry reverb ratio');

  // 2) Live updateScene modulates sfxFilter by altitude, swells wind, attenuates ground waterfalls, and ducks ambience under heavy combat heat
  const ctx = makeMockAudioCtx();
  const s = new Sound();
  s.unlock(ctx);
  s.heat = 0.05;
  s.updateScene({ mapType: 'river', tod: 'day', weather: 'clear', cam: { x: 48, y: 48, dist: 20, yaw: 0 } }, 0.016);
  const lowSfxHz = s.sfxFilter.frequency.value;
  const lowWind = s.ambience.windGain.gain.value;
  const lowWater = s.ambience.waterBodyGain.gain.value;
  const calmAmb = s.ambienceBus.gain.value;

  s.updateScene({ mapType: 'river', tod: 'day', weather: 'clear', cam: { x: 48, y: 48, dist: 60, yaw: 0 } }, 0.016);
  assert.ok(s.sfxFilter.frequency.value < lowSfxHz - 8000, 'high camera altitude lowers sfxFilter cutoff');
  assert.ok(s.ambience.windGain.gain.value > lowWind * 1.25, 'high camera altitude swells atmospheric wind');
  assert.ok(s.ambience.waterBodyGain.gain.value < lowWater * 0.5, 'high camera altitude attenuates ground waterfall proximity');

  // Heavy combat heat ducks ambience bus cleanly
  s.heat = 0.95;
  s.updateScene({ mapType: 'river', tod: 'day', weather: 'clear', cam: { x: 48, y: 48, dist: 20, yaw: 0 } }, 0.016);
  assert.ok(s.ambienceBus.gain.value < calmAmb * 0.72, 'intense battle heat sidechain-ducks ambience bus');

  // Tactical slow-mo filter (2400Hz) still takes priority over altitude filter
  s.setTacticalSlow(true, true);
  s.updateScene({ mapType: 'river', tod: 'day', weather: 'clear', cam: { x: 48, y: 48, dist: 20, yaw: 0 } }, 0.016);
  assert.equal(s.sfxFilter.frequency.value, 2400, 'tactical slow-mo filter is not overwritten by updateScene');
});
