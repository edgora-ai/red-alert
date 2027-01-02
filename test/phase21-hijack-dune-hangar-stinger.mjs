import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';

import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { cmdHijack } from '../src/sim/tricks.js';
import { createDuneMatch } from '../examples/dune-rts/duneSim.js';
import { disposeHangarModel } from '../src/render/deployment.js';
import { createBroadcastAtmosphere } from '../src/ui/broadcastAtmosphere.js';

test('Phase 21: cmdHijack blocks non-array ids & invisible cloaked Mirage tank tracking', () => {
  const m = createMatch({ seed: 2101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const w = m.world;
  for (const e of [...w.entities.values()]) {
    if (e.side === 'player' || e.side === 'enemy') w.entities.delete(e.id);
  }
  const eng = w.addUnit('player', 'engineer', 40, 48);
  const mirage = w.addUnit('enemy', 'mirage', 46, 48); // dist 6 > near-reveal 2.6, cloaked!
  mirage.cloak = 0;

  assert.equal(cmdHijack(w, 'player', null, mirage.id), false, 'Malformed null ids must not throw');
  assert.equal(cmdHijack(w, 'player', [eng.id], mirage.id), false, 'Must not allow targeting an undetected cloaked Mirage tank with hijack');

  // Reveal Mirage -> hijack command succeeds!
  mirage.cloak = 60;
  assert.equal(cmdHijack(w, 'player', [eng.id], mirage.id), true, 'Detected Mirage tank can be targeted by hijack');
  assert.equal(eng.order?.type, 'hijack');
});

test('Phase 21: Dune RTS command boundary rejects NaN coordinates & non-array ids without deducting spice or poisoning thumper', () => {
  const w = createDuneMatch({ seed: 10191 });
  const unit = [...w.entities.values()].find(e => e.side === 'atreides' && e.kind === 'unit');
  assert.ok(unit);
  const prevCredits = w.credits.atreides;

  assert.equal(w.issueCommand('atreides', { type: 'move', ids: [unit.id], x: NaN, y: 12 }), false);
  assert.equal(w.issueCommand('atreides', { type: 'move', ids: null, x: 12, y: 12 }), false);
  assert.equal(w.issueCommand('atreides', { type: 'attack', ids: null, targetId: 999 }), false);
  assert.equal(w.issueCommand('atreides', { type: 'deploy_thumper', x: NaN, y: 10 }), false);
  assert.equal(w.issueCommand('atreides', { type: 'deploy_thumper', x: Infinity, y: 10 }), false);

  assert.equal(w.credits.atreides, prevCredits, 'Invalid thumper coordinates must not deduct Spice credits');
  assert.equal(w.thumper, null, 'Invalid thumper coordinates must not spawn NaN thumper');
  assert.equal(w.wormTarget, null);
  w.tick();
  assert.match(w.stateHash(), /^[0-9A-F]{8}$/);
});

test('Phase 21: disposeHangarModel disposes all 8 non-shared PBR texture slots while preserving shared textures', () => {
  const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap'];
  const disposed = {};
  const matProps = {};
  for (const s of slots) {
    disposed[s] = 0;
    const tex = new THREE.Texture();
    tex.dispose = () => { disposed[s]++; };
    matProps[s] = tex;
  }
  const sharedTex = new THREE.Texture();
  sharedTex.userData = { shared: true };
  let sharedDisposed = 0;
  sharedTex.dispose = () => { sharedDisposed++; };

  const mat1 = new THREE.MeshStandardMaterial(matProps);
  const mat2 = new THREE.MeshStandardMaterial({ map: sharedTex });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat1));
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat2));

  disposeHangarModel(group);
  for (const s of slots) {
    assert.equal(disposed[s], 1, `Hangar disposal must release ${s}`);
  }
  assert.equal(sharedDisposed, 0, 'Shared textures must NOT be disposed');
});

test('Phase 21: broadcastAtmosphere disconnects all WebAudio nodes for playStinger (ace/comeback/climax) & playVipChime on end', () => {
  const prevDoc = globalThis.document;
  const dmChildren = [];
  const fakeDm = {
    hidden: false,
    get childElementCount() { return dmChildren.length; },
    appendChild(el) { dmChildren.push(el); },
    set innerHTML(_v) { dmChildren.length = 0; },
  };
  globalThis.document = {
    getElementById: id => (id === 'broadcastDanmakuLayer' ? fakeDm : null),
    createElement: () => ({
      className: '',
      style: {},
      textContent: '',
      innerHTML: '',
      parentNode: fakeDm,
      addEventListener() {},
      remove() {},
    }),
  };

  const nodes = [];
  const track = (kind, extra = {}) => {
    const n = {
      kind,
      disconnected: 0,
      onended: null,
      connect(dest) { return dest; },
      disconnect() { this.disconnected++; },
      ...extra,
    };
    nodes.push(n);
    return n;
  };
  const makeParam = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const ctx = {
    state: 'running',
    currentTime: 5,
    sampleRate: 24000,
    destination: { kind: 'dest' },
    createOscillator: () => track('osc', { type: 'sine', frequency: makeParam(), start() {}, stop() {} }),
    createGain: () => track('gain', { gain: makeParam() }),
    createBiquadFilter: () => track('filter', { type: 'lowpass', frequency: makeParam(), Q: { value: 1 } }),
    createBuffer: (_c, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => track('bufsrc', { buffer: null, start() {}, stop() {} }),
  };

  try {
    const sound = { ctx, master: ctx.destination, settings: { muted: false, sfx: 0.9 }, setBroadcastHype() {}, resetBroadcastHype() {} };
    const atm = createBroadcastAtmosphere({ getSound: () => sound });
    atm.setActive(true);

    // 1) Trigger comeback chord stinger + VIP danmaku chime
    atm.update({
      director: {
        hypeScore: 88,
        directorPhase: 'CLIMAX',
        stinger: { seq: 1, kind: 'comeback', intensity: 0.9 },
        danmaku: [{ id: 'dm-vip-1', seq: 1, style: 'vip', user: 'FanA', textZh: '冲啊！' }],
      },
    });
    // 2) Trigger climax horn stinger
    atm.update({
      director: {
        hypeScore: 95,
        directorPhase: 'CLIMAX',
        stinger: { seq: 2, kind: 'climax', intensity: 1.0 },
      },
    });

    // Fire onended on every source/oscillator created by stingers, crowd swells & VIP chimes
    const sources = nodes.filter(n => n.kind === 'osc' || n.kind === 'bufsrc');
    assert.ok(sources.length >= 10, `Expected >=10 audio sources across comeback+climax+VIP chime (got ${sources.length})`);
    for (const s of sources) s.onended?.();

    // Every single per-shot node (excluding the persistent crowdBus gain) must be disconnected!
    atm.destroy();
    const leaked = nodes.filter(n => n.disconnected === 0);
    assert.equal(leaked.length, 0, `Zero WebAudio nodes should remain connected after playback ends & destroy (leaked: ${leaked.map(x => x.kind).join(',')})`);
  } finally {
    globalThis.document = prevDoc;
  }
});
