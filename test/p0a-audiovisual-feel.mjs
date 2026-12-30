import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { Sound } from '../src/audio/audio.js';
import { applyVisualBudget } from '../src/engine/indicatorSystem.js';
import { Renderer } from '../src/render/renderer.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { handleHeroUltimateFx } from '../src/render/fxHeroUltimates.js';
import { syncEntitySelectionAndStack } from '../src/render/entityAnimation.js';
import { flashEntity } from '../src/render/entityLifecycle.js';

function createMockAudioCtx() {
  const mkParam = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  const log = { oscs: 0, noises: 0, buffers: [] };
  const mkNode = (kind) => ({
    kind,
    loop: false,
    buffer: null,
    playbackRate: mkParam(),
    frequency: mkParam(),
    detune: mkParam(),
    Q: mkParam(),
    gain: mkParam(),
    delayTime: mkParam(),
    threshold: mkParam(),
    knee: mkParam(),
    ratio: mkParam(),
    attack: mkParam(),
    pan: mkParam(),
    connect(n) { return n; },
    start() {
      if (kind === 'osc') log.oscs++;
      if (kind === 'buf') log.noises++;
    },
    stop() {},
    disconnect() {},
  });
  return {
    log,
    sampleRate: 22050,
    currentTime: 1,
    destination: { connect() {} },
    createBuffer: (ch, len) => {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { duration: len / 22050, length: len, sampleRate: 22050, getChannelData: i => chans[i] };
    },
    createBufferSource: () => {
      const n = mkNode('buf');
      log.buffers.push(n);
      return n;
    },
    createOscillator: () => mkNode('osc'),
    createBiquadFilter: () => mkNode('flt'),
    createGain: () => mkNode('gain'),
    createDynamicsCompressor: () => mkNode('comp'),
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect(n) { return n; }, disconnect() {} }),
    createConvolver: () => ({ buffer: null, connect(n) { return n; }, disconnect() {} }),
    createDelay: () => mkNode('delay'),
    createStereoPanner: () => mkNode('pan'),
    close() {},
  };
}

test('P0-A.1: 30v30 weapon shot bucketing prevents rifle MG fire from starving cannons/heavy/energy/missiles', () => {
  const ctx = createMockAudioCtx();
  const snd = new Sound();
  snd.unlock(ctx);
  const played = [];
  const origPlay = snd.play.bind(snd);
  snd.play = (ev, cam) => {
    played.push(ev.w || ev.type);
    return origPlay(ev, cam);
  };
  const cam = { x: 48, y: 48, dist: 22, yaw: 0 };
  snd.drain([
    { type: 'shot', w: 'mg', x: 48, y: 48 },
    { type: 'shot', w: 'mg', x: 48, y: 48 },       // same bucket -> throttled
    { type: 'shot', w: 'cannon', x: 48, y: 48 },   // cannon bucket -> plays!
    { type: 'shot', w: 'titanW', x: 48, y: 48 },   // heavy bucket -> plays!
    { type: 'shot', w: 'prismW', x: 48, y: 48 },   // energy bucket -> plays!
    { type: 'shot', w: 'rpg', x: 48, y: 48 },      // missile bucket -> plays!
  ], cam);
  assert.deepEqual(played, ['mg', 'cannon', 'titanW', 'prismW', 'rpg']);

  // Organic playbackRate micro-variation for unit voice responses
  const buf = ctx.createBuffer(1, 22050);
  const rates = [];
  for (let i = 0; i < 4; i++) {
    snd.activeVoice = null;
    snd.playVoiceBuffer(buf, { category: 'unit', radio: true, priority: 1 });
    rates.push(ctx.log.buffers[ctx.log.buffers.length - 1].playbackRate.value);
  }
  assert.ok(new Set(rates).size >= 3, `expected subtle unit voice pitch variety, got ${rates}`);
});

test('P0-A.2: applyVisualBudget prevents 25-unit mass selection Christmas-tree overflow while preserving small-squad & critical bypass', () => {
  const candidates = [];
  for (let i = 1; i <= 25; i++) {
    candidates.push({ entityId: i, ruleId: 'overclock', priority: 54, ambient: true, selected: true, distSq: i * i });
  }
  candidates.push({ entityId: 99, ruleId: 'fuelHazard', priority: 95, ambient: false, selected: false, distSq: 900 });

  const approved = applyVisualBudget(candidates, {
    maxGroundIndicators: 12,
    maxAmbientIndicators: 6,
    criticalPriorityFloor: 84,
    maxSelectedBypass: 8,
  });
  assert.equal(approved.has('99:fuelHazard'), true, 'critical hazard always approved');
  assert.equal(approved.has('1:overclock'), true, 'closest selected unit approved');
  assert.ok(approved.size <= 12, `mass selection must respect budget cap (got ${approved.size})`);
  assert.equal(approved.has('25:overclock'), false, 'farthest unit in 25-unit blob culled');
});

test('P0-A.3: armorArc renders on hovered enemy heavy tank & small squads (<=6), hides on large blobs (>6)', () => {
  const w = createSkirmish(1337, 'standard', GAME_MODES.classic);
  const enemyTank = w.addUnit('enemy', 'apoc', 40, 40);
  const myTank = w.addUnit('player', 'cheetah', 30, 30);
  const scene = new THREE.Scene();
  const makeRec = (e) => {
    const g = new THREE.Group();
    g.position.set(e.x, 0, e.y);
    return { group: g, r: 0.9, topY: 1.0, paint: e.side, visDir: 0 };
  };
  const enemyRec = makeRec(enemyTank);
  const myRec = makeRec(myTank);
  const ren = {
    scene,
    animTime: 1,
    game: { selection: new Set([myTank.id]), hoverId: enemyTank.id },
  };
  syncEntitySelectionAndStack(ren, w, enemyTank, enemyRec, {}, 0.016, 0, 1000, false);
  assert.equal(enemyRec.armorArc?.visible, true, 'hovered enemy heavy tank displays flank-crit armor arc');
  syncEntitySelectionAndStack(ren, w, myTank, myRec, {}, 0.016, 0, 1000, false);
  assert.equal(myRec.armorArc?.visible, true, 'small selected squad (<=6) displays armor arc');

  // Mass select 10 units -> friendly armorArc hides to eliminate ground ring soup
  ren.game.selection = new Set([myTank.id, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
  ren.game.hoverId = null;
  syncEntitySelectionAndStack(ren, w, myTank, myRec, {}, 0.016, 0, 1000, false);
  assert.equal(myRec.armorArc?.visible, false, 'large selected blob (>6) hides armorArc clutter');
});

test('P0-A.4: distance-attenuated addShake, render-only micro-hitstop, bright flashEntity & 3D Hero Ultimate meshes', () => {
  // Distance-attenuated addShake
  const ren = { lowfx: false, trauma: 0, cam: { x: 40, y: 40, dist: 22 } };
  Renderer.prototype.addShake.call(ren, 0.8, 40, 40);
  const centerTrauma = ren.trauma;
  ren.trauma = 0;
  Renderer.prototype.addShake.call(ren, 0.8, 62, 40);
  const edgeTrauma = ren.trauma;
  ren.trauma = 0;
  Renderer.prototype.addShake.call(ren, 0.8, 140, 140);
  const farTrauma = ren.trauma;
  assert.ok(centerTrauma > edgeTrauma * 1.6, `center (${centerTrauma}) must strongly exceed edge (${edgeTrauma})`);
  assert.equal(farTrauma, 0, `far off-screen blast must clip to 0 shake (got ${farTrauma})`);

  // Render-only hitstop on screen-center heavy shockwave + cooldown guard
  const cam3 = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
  cam3.position.set(40, 20, 56);
  cam3.lookAt(40, 0, 40);
  cam3.updateMatrixWorld();
  let shockCalls = 0, punchCalls = 0;
  const hsRen = {
    lowfx: false,
    cam3,
    hitStopT: 0,
    postfx: { triggerShockwave() { shockCalls++; } },
    camCtrl: { triggerImpactPunch() { punchCalls++; } },
  };
  Renderer.prototype.triggerShockwaveAt.call(hsRen, 40, 1, 40, 1.2, 0.05);
  assert.equal(shockCalls, 1);
  assert.equal(punchCalls, 1);
  assert.ok(hsRen.hitStopT >= 0.045 && hsRen.hitStopT <= 0.058, `expected render-only hitStopT, got ${hsRen.hitStopT}`);
  hsRen.hitStopT = 0;
  // Immediate second hitstop is suppressed by 450ms cooldown (zero stutter!)
  Renderer.prototype.triggerShockwaveAt.call(hsRen, 40, 1, 40, 1.2, 0.05);
  assert.equal(hsRen.hitStopT, 0, 'hitstop cooldown prevents back-to-back micro-stutter');

  // Bright kinetic flashEntity tint
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x244e78 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  g.add(mesh);
  const fRec = { group: g, flashed: false };
  flashEntity({}, fRec, 0.56, 'player');
  assert.equal(fRec.flashed, true);
  assert.equal(mesh.material.emissive.getHex(), 0xa8d8ff);
  assert.equal(mesh.material.emissiveIntensity, 0.56);
  flashEntity({}, fRec, 0, 'player');
  assert.equal(fRec.flashed, false);

  // Bespoke 3D Hero Ultimate & Doctrine Protocol meshes
  const fxScene = new THREE.Scene();
  const fxRen = {
    scene: fxScene,
    lowfx: false,
    animTime: 0.5,
    particles: { ring() {}, spawn() {} },
    spawnScorch() {},
    addShake() {},
    triggerShockwaveAt() {},
    stretchBetween: Renderer.prototype.stretchBetween,
  };
  for (const fx of [
    { type: 'prismNova', x: 20, y: 20, r: 4.8 },
    { type: 'teslaStorm', x: 25, y: 25, r: 5.2 },
    { type: 'juggernautStart', x: 30, y: 30, r: 2.8 },
    { type: 'doctrinePulse', x: 35, y: 35, r: 5.2, color: '#6df6ff', style: 'prism_overdrive' },
  ]) {
    const handled = handleHeroUltimateFx(fxRen, {}, fx, 0.75);
    assert.equal(handled, true, `${fx.type} should be handled`);
    assert.ok(fx._mesh && fx._mesh.children.length >= 4, `${fx.type} should build rich multi-part 3D mesh (got ${fx._mesh?.children?.length})`);
  }
});
