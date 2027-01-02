// Android High-Performance Edition Regression & Contract Test
// Verifies:
// 1) Platform & AndroidNative bridge detection + deviceProfile parsing
// 2) Mobile tile-GPU quality profile resolution (keeping QUALITY_PRESETS keys intact)
// 3) Bi-directional thermal FPS governor (downscale under pressure + recovery + half-rate shadows)
// 4) Native haptic & wake-lock bridge delegation
// 5) 3D perspective screen-space drag-box selection & onScreen() at rotated yaw
// 6) Mobile touch RTS controls (1-finger pan, instant tap-attack/move, one-shot box auto-return, lock mode)
// 7) Native Kotlin Android project structural & Manifest/Gradle integrity

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../vendor/three.module.min.js';
import {
  QUALITY_PRESETS,
  detectPlatform,
  resolveQualityTier,
  resolveEffectiveQuality,
  triggerHaptic,
  setKeepScreenOn,
  copyToClipboard,
  shareImageNative,
} from '../src/platform/runtime.js';
import {
  applyMobileRenderProfile,
  maybeTickShadowMap,
  stepThermalFpsGovernor,
} from '../src/render/mobilePerf.js';
import { RtsCameraController } from '../src/engine/render3d/rtsCamera.js';
import { buildP2pInviteUrl } from '../src/net/p2pClient.js';
import { locText } from '../src/i18n/i18n.js';
import { Sound } from '../src/audio/audio.js';
import { createMatch } from '../src/sim/match.js';
import { Input } from '../src/input/input.js';
import { sanitizeMobilePrompt, buildMobileInspectCard } from '../src/app/mobileShell.js';
import { buildMobileHelpHtml } from '../src/app/mobileFormatters.js';
import { Scoreboard } from '../src/ui/scoreboard.js';
import { createMinimapCore } from '../src/engine/minimapCore.js';
import { P2pClient } from '../src/net/p2pClient.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 1. Platform & Native Android Bridge Detection
test('Android: detectPlatform identifies AndroidNative WebView & parses deviceProfile', () => {
  const mockWin = {
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 FutureWarAndroid/1.0',
      maxTouchPoints: 5,
      hardwareConcurrency: 8,
      deviceMemory: 8,
    },
    innerWidth: 915,
    innerHeight: 412,
    AndroidNative: {
      getDeviceProfile: () => JSON.stringify({
        sdkInt: 34, cpuCores: 8, totalMemMb: 8192, isLowRamDevice: false,
        refreshRate: 120, model: 'Pixel 8', safeLeft: 32, safeRight: 0,
      }),
    },
  };
  const p = detectPlatform(mockWin);
  assert.equal(p.isAndroid, true);
  assert.equal(p.isNativeAndroid, true);
  assert.equal(p.isMobile, true);
  assert.equal(p.runtime, 'android');
  assert.equal(p.deviceProfile.sdkInt, 34);
  assert.equal(p.deviceProfile.totalMemMb, 8192);
  assert.equal(p.deviceProfile.safeLeft, 32);
  assert.equal(resolveQualityTier({ platform: p }), 'medium');
});

// 2. QUALITY_PRESETS keys unchanged & resolveEffectiveQuality tile-GPU profiles
test('Android: resolveEffectiveQuality applies mobile tile-GPU budgets without changing desktop presets', () => {
  assert.deepEqual(Object.keys(QUALITY_PRESETS), ['high', 'medium', 'low']);

  const desktopMed = resolveEffectiveQuality('medium', { isMobile: false, isAndroid: false });
  assert.equal(desktopMed.postfx, true);
  assert.equal(desktopMed.msaa, 2);
  assert.equal(desktopMed.shadowSize, 1024);
  assert.equal(desktopMed.mobileOptimized, false);

  const mobileMed = resolveEffectiveQuality('medium', {
    isMobile: true, isAndroid: true, deviceProfile: { totalMemMb: 8192, isLowRamDevice: false },
  });
  assert.equal(mobileMed.mobileOptimized, true);
  assert.equal(mobileMed.postfx, false);
  assert.equal(mobileMed.msaa, 0);
  assert.equal(mobileMed.dprCap, 1.25);
  assert.equal(mobileMed.shadowSize, 512);
  assert.equal(mobileMed.shadowSkipFrames, 2);
  assert.equal(mobileMed.shadowFast, true);
  assert.equal(mobileMed.clouds, false);
  assert.equal(mobileMed.ambientStride, 2);
  assert.equal(mobileMed.minimapHz, 15);

  const mobileLowRam = resolveEffectiveQuality('medium', {
    isMobile: true, isAndroid: true, deviceProfile: { totalMemMb: 3800, isLowRamDevice: false },
  });
  assert.equal(mobileLowRam.shadows, false);
  assert.equal(mobileLowRam.dprCap, 1.0);
  assert.equal(mobileLowRam.envMap, false);
  assert.equal(mobileLowRam.minimapHz, 10);

  const mobileHigh = resolveEffectiveQuality('high', { isMobile: true, isAndroid: true });
  assert.equal(mobileHigh.msaa, 0);
  assert.equal(mobileHigh.dprCap, 1.5);
  assert.equal(mobileHigh.shadowSize, 1024);
  assert.equal(mobileHigh.shadowSkipFrames, 2);
});

// 3. Bi-directional thermal FPS governor & half-rate shadow scheduling
test('Android: stepThermalFpsGovernor downscales under thermal throttling and recovers when FPS rebounds', () => {
  let pr = 1.25;
  let shadowUpdates = 0;
  let particleBudget = 0.55;
  const mockRen = {
    quality: resolveEffectiveQuality('medium', { isMobile: true, isAndroid: true }),
    lowfx: false,
    renderer: {
      shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false, type: THREE.PCFSoftShadowMap },
      setPixelRatio(v) { pr = v; },
      getPixelRatio() { return pr; },
    },
    sun: { castShadow: true },
    particles: { setBudgetFactor(b) { particleBudget = b; } },
    postfx: { setQuality() {} },
    resize() {},
    dynLevel: 0,
    fpsAcc: 0,
    fpsN: 0,
    frameDt: 1 / 60,
  };
  applyMobileRenderProfile(mockRen);
  assert.equal(mockRen.renderer.shadowMap.autoUpdate, false);
  assert.equal(mockRen.renderer.shadowMap.type, THREE.PCFShadowMap);
  assert.equal(mockRen._shadowSkipFrames, 2);

  // Verify half-rate shadow update scheduling (every 2 frames)
  for (let i = 0; i < 6; i++) {
    mockRen.renderer.shadowMap.needsUpdate = false;
    maybeTickShadowMap(mockRen);
    if (mockRen.renderer.shadowMap.needsUpdate) shadowUpdates++;
  }
  assert.equal(shadowUpdates, 3, 'shadowMap should refresh every 2 frames');

  // Feed 3 low-FPS windows spaced past the 5s anti-thrash cooldown -> should step dynLevel up to 3
  mockRen.frameDt = 1 / 32;
  let simMs = 10000;
  for (let w = 0; w < 3; w++) {
    for (let i = 0; i < 52; i++) {
      simMs += 31;
      stepThermalFpsGovernor(mockRen, simMs);
    }
    simMs += 5500;
  }
  assert.equal(mockRen.dynLevel, 3);
  assert.ok(pr <= 0.86, `expected downscaled pixelRatio <= 0.86, got ${pr}`);
  assert.equal(mockRen.renderer.shadowMap.enabled, true, 'must keep shadowMap.enabled true to avoid mid-battle shader recompile freeze');
  assert.equal(mockRen._shadowSkipFrames, 6, 'level 3 widens shadow cadence to 6-frame stride on hot mobile GPU');
  assert.ok(particleBudget <= 0.42, `expected reduced dynamic particle factor <= 0.42, got ${particleBudget}`);

  // Feed 4 sustained high-FPS windows past the 12s upgrade cooldown (1 to flush partial slow window + 3 clean 60fps windows)
  mockRen.frameDt = 1 / 60;
  simMs += 13000;
  for (let i = 0; i < 45 * 4 + 10; i++) {
    simMs += 16;
    stepThermalFpsGovernor(mockRen, simMs);
  }
  assert.equal(mockRen.dynLevel, 2, 'should recover one quality tier after 3 high-FPS windows + cooldown');
  assert.equal(mockRen._shadowSkipFrames, 4, 'shadow cadence tightens back to 4 frames when recovering to level 2');
});

// 4. Native Android Bridge haptics & wake-lock
test('Android: triggerHaptic & setKeepScreenOn delegate cleanly to AndroidNative', () => {
  const calls = [];
  const win = {
    AndroidNative: {
      vibrate: kind => calls.push(['vibrate', kind]),
      setKeepScreenOn: on => calls.push(['wake', !!on]),
    },
  };
  assert.equal(triggerHaptic('command', win), true);
  assert.equal(triggerHaptic('victory', win), true);
  assert.equal(setKeepScreenOn(true, win), true);
  assert.equal(setKeepScreenOn(false, win), true);
  assert.deepEqual(calls, [
    ['vibrate', 'command'],
    ['vibrate', 'victory'],
    ['wake', true],
    ['wake', false],
  ]);
});

// Helper: minimal DOM/Canvas harness for Input testing with real Three.js RtsCameraController
function createInputHarness(yaw = 0.45) {
  const listeners = new Map();
  const makeTarget = () => ({
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 420 }),
    classList: { toggle() {} },
    clientWidth: 900,
    clientHeight: 420,
  });
  const canvas = makeTarget();
  globalThis.document ??= {
    getElementById: () => null,
    elementFromPoint: () => canvas,
  };
  globalThis.window ??= {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  };

  const built = createMatch({ seed: 101, map: 'plains' });
  const world = built.world;
  const camera = { x: 48, y: 48, dist: 24, yaw };
  const cam3 = new THREE.PerspectiveCamera(45, 900 / 420, 0.1, 400);
  const camCtrl = new RtsCameraController(cam3, camera);
  camCtrl.snap(camera, { syncCamera: true });
  cam3.updateMatrixWorld(true);

  const renderer = {
    vw: 900,
    vh: 420,
    cam3,
    camCtrl,
    screenToTile: (px, py, c = cam3) => camCtrl.screenToWorld(px, py, 900, 420, { groundY: 0, camera: c }),
    worldToScreen: (wx, wy, wz) => camCtrl.worldToScreen(wx, wy, wz, 900, 420, cam3),
    cancelCameraFocus() {},
    snapCamera() { camCtrl.snap(camera, { syncCamera: true }); cam3.updateMatrixWorld(true); },
  };
  const game = { world, selection: new Set(), markers: [], selectBox: null, mouseTile: null, started: true, paused: false };
  const sound = { unlock() {}, play() {} };
  const input = new Input(game, canvas, world, camera, sound, renderer);
  return { world, camera, renderer, game, input, canvas };
}

// 5. 3D Screen-Space Drag-Box Accuracy at Rotated Camera Yaw
test('Android: 3D screen-space drag-box selects 100% of units inside box at yaw=0.45 and excludes outside', () => {
  const { world, renderer, game, input } = createInputHarness(0.45);
  // Spawn 4 player tanks around camera center (48, 48)
  const uIn1 = world.addUnit('player', 'cheetah', 48, 48);
  const uIn2 = world.addUnit('player', 'cheetah', 51, 47);
  const uOut1 = world.addUnit('player', 'cheetah', 39, 48);
  const uOut2 = world.addUnit('player', 'cheetah', 56, 56);

  const p1 = renderer.worldToScreen(uIn1.x, 0.35, uIn1.y);
  const p2 = renderer.worldToScreen(uIn2.x, 0.35, uIn2.y);
  const x0 = Math.min(p1.x, p2.x) - 18;
  const y0 = Math.min(p1.y, p2.y) - 18;
  const x1 = Math.max(p1.x, p2.x) + 18;
  const y1 = Math.max(p1.y, p2.y) + 18;

  input.dragStart = { x: x0, y: y0, shift: false };
  game.selectBox = { x0, y0, x1, y1 };
  input.onUp({ button: 0, clientX: x1, clientY: y1 });

  assert.equal(game.selection.has(uIn1.id), true, 'uIn1 inside rotated screen box must be selected');
  assert.equal(game.selection.has(uIn2.id), true, 'uIn2 inside rotated screen box must be selected');
  assert.equal(game.selection.has(uOut1.id), false, 'uOut1 outside box must NOT be selected');
  assert.equal(game.selection.has(uOut2.id), false, 'uOut2 outside box must NOT be selected');
  input.destroy();
});

// 6. Phone-Native Touch RTS Controls (1-finger pan, instant tap-attack/move, one-shot box auto-return)
test('Android: Touch pan mode pans camera on 1-finger drag and executes instant tap-select / tap-attack / box auto-return', () => {
  const { world, camera, renderer, game, input } = createInputHarness(0.45);
  assert.equal(input.touchMode, 'pan');

  // A) 1-finger drag in pan mode moves camera smoothly
  const camX0 = camera.x, camY0 = camera.y;
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: 450, clientY: 210 }] });
  input.onTouchMove({ preventDefault() {}, touches: [{ clientX: 540, clientY: 250 }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: 540, clientY: 250 }] });
  assert.ok(Math.hypot(camera.x - camX0, camera.y - camY0) > 1.0, '1-finger drag in pan mode should pan camera');

  // Reset camera & spawn friendly + visible enemy
  camera.x = 48; camera.y = 48;
  renderer.snapCamera();
  const ally = world.addUnit('player', 'cheetah', 48, 48);
  const foe = world.addUnit('enemy', 'tyrant', 51, 48);
  world.updateFog?.();

  // B) Quick tap friendly selects it
  const allyPt = renderer.worldToScreen(ally.x, 0.35, ally.y);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: allyPt.x, clientY: allyPt.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: allyPt.x, clientY: allyPt.y }] });
  assert.equal(game.selection.has(ally.id), true, 'tap on friendly should select it');

  // C) Quick tap visible enemy issues INSTANT attack command (no 500ms wait)
  const foePt = renderer.worldToScreen(foe.x, 0.35, foe.y);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: foePt.x, clientY: foePt.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: foePt.x, clientY: foePt.y }] });
  assert.equal(ally.targetId, foe.id, 'tap on enemy with selected unit must issue instant attack');

  // D) One-shot box mode selects squad then auto-returns to pan mode
  input.setTouchMode('box', { lock: false });
  assert.equal(input.touchMode, 'box');
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: allyPt.x - 40, clientY: allyPt.y - 40 }] });
  input.onTouchMove({ preventDefault() {}, touches: [{ clientX: allyPt.x + 40, clientY: allyPt.y + 40 }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: allyPt.x + 40, clientY: allyPt.y + 40 }] });
  assert.equal(game.selection.has(ally.id), true, 'box drag must select ally');
  assert.equal(input.touchMode, 'pan', 'one-shot box mode must auto-return to pan after selecting');

  // E) Locked box mode stays in box mode after selection
  input.setTouchMode('box', { lock: true });
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: allyPt.x - 40, clientY: allyPt.y - 40 }] });
  input.onTouchMove({ preventDefault() {}, touches: [{ clientX: allyPt.x + 40, clientY: allyPt.y + 40 }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: allyPt.x + 40, clientY: allyPt.y + 40 }] });
  assert.equal(input.touchMode, 'box', 'locked box mode should remain active');

  // F) Additive multi-tap mode accumulates multiple units without clearing prior selection
  input.setTouchMode('pan');
  input.setTouchAddMode(true);
  const ally2 = world.addUnit('player', 'prism', 46, 48);
  game.selection.clear();
  const ally2Pt = renderer.worldToScreen(ally2.x, 0.35, ally2.y);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: allyPt.x, clientY: allyPt.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: allyPt.x, clientY: allyPt.y }] });
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: ally2Pt.x, clientY: ally2Pt.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: ally2Pt.x, clientY: ally2Pt.y }] });
  assert.equal(game.selection.has(ally.id), true, 'additive mode keeps first tapped unit');
  assert.equal(game.selection.has(ally2.id), true, 'additive mode adds second tapped unit');

  // G) 1-tap selectScreenCombatUnits selects all visible combat units on screen
  input.setTouchAddMode(false);
  game.selection.clear();
  const selectedScreen = input.selectScreenCombatUnits();
  assert.ok(selectedScreen >= 2, `expected >=2 on-screen combat units selected, got ${selectedScreen}`);
  assert.equal(game.selection.has(ally.id), true);
  assert.equal(game.selection.has(ally2.id), true);
  input.destroy();
});

// 6a. Hold-220ms-Then-Drag Instant Freehand Box-Select (no mode button needed)
test('Android: Hold 220ms then drag arms freehand marquee box-select without switching mode', async () => {
  const { world, renderer, game, input } = createInputHarness(0.45);
  const u1 = world.addUnit('player', 'cheetah', 48, 48);
  const u2 = world.addUnit('player', 'prism', 50, 48);
  const p1 = renderer.worldToScreen(u1.x, 0.35, u1.y);
  const p2 = renderer.worldToScreen(u2.x, 0.35, u2.y);
  const x0 = Math.min(p1.x, p2.x) - 30;
  const y0 = Math.min(p1.y, p2.y) - 30;
  const x1 = Math.max(p1.x, p2.x) + 30;
  const y1 = Math.max(p1.y, p2.y) + 30;

  assert.equal(input.touchMode, 'pan');
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: x0, clientY: y0 }] });
  await new Promise(r => setTimeout(r, 260));
  input.onTouchMove({ preventDefault() {}, touches: [{ clientX: x1, clientY: y1 }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: x1, clientY: y1 }] });
  assert.equal(game.selection.has(u1.id), true, 'hold-then-drag must select u1');
  assert.equal(game.selection.has(u2.id), true, 'hold-then-drag must select u2');
  assert.equal(input.touchMode, 'pan', 'touchMode stays pan after freehand hold-box');
  input.destroy();
});

// 6b. Touch-Native Prompt Sanitizer (zero mouse/keyboard jargon on mobile)
test('Android: sanitizeMobilePrompt strips desktop mouse & keyboard hints in ZH and EN', () => {
  const zh1 = sanitizeMobilePrompt('指挥官：建造发电厂，再建兵营与矿车！（B/N/C/K 切换建造页）', false);
  assert.ok(!zh1.includes('B/N/C/K'), `expected hotkey hint stripped, got: ${zh1}`);
  const zh2 = sanitizeMobilePrompt('选择「卫星扫描」目标区域（右键/Esc 取消）', false);
  assert.ok(!zh2.includes('右键') && !zh2.includes('Esc'), `expected mouse/Esc stripped, got: ${zh2}`);
  const en1 = sanitizeMobilePrompt('Commander: Build Power & Barracks! (B/N/C/K switch tabs)', true);
  assert.ok(!en1.includes('B/N/C/K'), `expected EN hotkey stripped, got: ${en1}`);
  const en2 = sanitizeMobilePrompt('Click terrain to place (right-click cancel)', true);
  assert.ok(!/right-click/i.test(en2), `expected EN right-click replaced, got: ${en2}`);
  const en3 = sanitizeMobilePrompt('⚔ Selected all 10 combat units (double-press to focus)', true);
  assert.equal(en3, '⚔ Selected all 10 combat units (double-tap to focus)', `must NOT mangle "press to" into "Surgeo": ${en3}`);
});

// 6c. Commercial Touch Physics: Pan Inertia Glide & Minimap Touch-to-Cast
test('Android: 1-finger pan swipe glides with exponential inertia and minimap touch triggers leftAction when aiming', () => {
  const { camera, input } = createInputHarness(0.45);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: 400, clientY: 200 }] });
  input.onTouchMove({ preventDefault() {}, touches: [{ clientX: 560, clientY: 250 }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: 560, clientY: 250 }] });
  assert.ok(input._touchInertia && Math.hypot(input._touchInertia.vx, input._touchInertia.vy) > 1.4, 'fast swipe should seed camera inertia');

  const xBeforeGlide = camera.x;
  const yBeforeGlide = camera.y;
  input.updateCamera(0.032);
  const glideDist = Math.hypot(camera.x - xBeforeGlide, camera.y - yBeforeGlide);
  assert.ok(glideDist > 0.05, `inertia should glide camera smoothly, moved ${glideDist}`);
  // Stepping several frames decays inertia to null
  for (let i = 0; i < 40; i++) input.updateCamera(0.032);
  assert.equal(input._touchInertia, null, 'inertia should damp cleanly to rest');
  input.destroy();

  // Minimap touch routes to onLeftAction (Superweapon / Power / A-Move) before panning
  let panCount = 0;
  let castCoord = null;
  const handlers = {};
  const fakeCv = {
    width: 100, height: 100,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    addEventListener(ev, fn) { handlers[ev] = fn; },
    removeEventListener() {},
  };
  const mm = createMinimapCore({
    canvas: fakeCv, worldW: 96, worldH: 96,
    onPan: () => { panCount++; },
    onLeftAction: (x, y) => { castCoord = { x, y }; return true; },
  });
  handlers.touchstart({ preventDefault() {}, touches: [{ clientX: 50, clientY: 25 }] });
  assert.ok(castCoord && Math.abs(castCoord.x - 48) < 1 && Math.abs(castCoord.y - 24) < 1, 'minimap touch must trigger aiming cast');
  assert.equal(panCount, 0, 'minimap touch cast should not pan camera');
  mm.destroy();
});

// 6d. Round 2 Hardening: Screen-Space Air/Hostile Touch Pick, Pinch Keep-Aim, 2->1 Handoff & Hold-No-Drag Safety
test('Android: Screen-space touch pick hits high-altitude carrier & prefers hostile over melee ally; pinch keeps powerTarget & hands off cleanly', async () => {
  const { world, renderer, game, input } = createInputHarness(0.45);
  const ally = world.addUnit('player', 'cheetah', 48, 48);
  const foe = world.addUnit('enemy', 'tyrant', 48.7, 48.2);
  const carrier = world.addUnit('enemy', 'carrier', 52, 48);
  world.updateFog?.();

  // High-altitude carrier (flyY=2.8) dead-center tap MUST pick carrier via 3D screen-space projection
  const carrierPt = renderer.worldToScreen(carrier.x, 2.8, carrier.y);
  const pickedAir = input.pickAtScreen(carrierPt.x, carrierPt.y, { minPx: 28, preferHostile: true });
  assert.equal(pickedAir?.id, carrier.id, 'dead-center tap on high-altitude carrier must pick it');

  // With ally selected, tapping near melee enemy prioritizes enemy over adjacent friendly unit
  game.selection.add(ally.id);
  const foePt = renderer.worldToScreen(foe.x, 0.35, foe.y);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: foePt.x, clientY: foePt.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: foePt.x, clientY: foePt.y }] });
  assert.equal(game.selection.has(ally.id), true, 'focus-fire tap must NOT wipe selected squad');
  assert.equal(ally.targetId, foe.id, 'focus-fire tap must lock enemy target');

  // Pinch-zoom while powerTarget is active MUST NOT clear powerTarget, and lifting 1 finger hands off to 1-finger pan
  game.powerTarget = { id: 'emp', radius: 6 };
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: 380, clientY: 200 }, { clientX: 520, clientY: 200 }] });
  assert.ok(game.powerTarget, '2-finger pinch must preserve active powerTarget');
  assert.ok(input.pinch, '2-finger touch must initialize pinch');
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', touches: [{ clientX: 380, clientY: 200 }], changedTouches: [{ clientX: 520, clientY: 200 }] });
  assert.equal(input.pinch, null, 'lifting 1 of 2 fingers clears pinch');
  assert.ok(input.touchPan, 'lifting 1 of 2 fingers hands off smoothly to 1-finger touchPan');
  game.powerTarget = null;

  // Holding 220..480ms without dragging exits cleanly without issuing a stray Move order
  const orderBefore = ally.order?.type;
  const gPt = renderer.worldToScreen(44, 0.35, 44);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: gPt.x, clientY: gPt.y }] });
  await new Promise(r => setTimeout(r, 260));
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: gPt.x, clientY: gPt.y }] });
  assert.equal(ally.order?.type, orderBefore, 'hold-armed release without drag must not issue unintended ground Move');

  // Round 3: peelWoundedRetreat with selectionOnly=true must NEVER hijack offscreen wounded units
  const offscreenWounded = world.addUnit('player', 'cheetah', 20, 20);
  offscreenWounded.hp = Math.floor(offscreenWounded.maxHp * 0.3);
  ally.hp = ally.maxHp;
  game.selection.clear();
  game.selection.add(ally.id);
  const peeledCount = input.peelWoundedRetreat(0.6, { selectionOnly: true });
  assert.equal(peeledCount, 0, 'selectionOnly=true must ignore offscreen wounded units');
  assert.equal(offscreenWounded.order?.type, 'idle', 'offscreen unit must not be ordered when selectionOnly=true');
  assert.equal(game.selection.has(ally.id), true, 'active selection must remain intact');

  // Round 3: deploySelected hands off selection from MCV -> newly unpacked Yard even when cmdDeploy returns undefined
  const mcv = world.addUnit('player', 'mcv', 44, 44);
  game.selection.clear();
  game.selection.add(mcv.id);
  input.deploySelected([mcv.id]);
  const unpackedYard = [...game.selection].map(id => world.entities.get(id)).find(e => e && e.kind === 'building' && e.type === 'yard');
  assert.ok(unpackedYard, 'deploySelected must automatically migrate selection from MCV to unpacked Construction Yard');

  input.destroy();
});

// 6e. Thermal FPS Governor Stability: Never Toggles ShadowMap Shaders Mid-Battle & Respects Pause/Cooldown
test('Android: stepThermalFpsGovernor skips while paused and never toggles shadowMap.enabled dynamically on mobile', () => {
  let dynFactor = 1;
  let postfxEnabled = true;
  const ren = {
    _mobileOptimized: true,
    _baseShadowSkip: 2,
    _shadowSkipFrames: 2,
    dynLevel: 0,
    fpsAcc: 0,
    fpsN: 0,
    frameDt: 1 / 30,
    game: { paused: true },
    quality: { dprCap: 1.35, shadows: true, postfx: true, particleBudget: 0.78, ambientStride: 1 },
    particles: { setBudgetFactor(f) { dynFactor = f; } },
    postfx: { setQuality(on) { postfxEnabled = on; } },
    renderer: {
      shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false },
      _dpr: 1.35,
      getPixelRatio() { return this._dpr; },
      setPixelRatio(v) { this._dpr = v; },
    },
    resize() {},
  };
  for (let i = 0; i < 60; i++) stepThermalFpsGovernor(ren);
  assert.equal(ren.dynLevel, 0, 'paused frames must never trigger thermal scaling');

  ren.game.paused = false;
  for (let i = 0; i < 50; i++) stepThermalFpsGovernor(ren);
  assert.equal(ren.dynLevel, 1, 'slow 30fps mobile frames should step to dynLevel 1');
  assert.equal(postfxEnabled, false, 'mobile High must shed heavy PostFX at dynLevel 1');
  assert.equal(ren.renderer.shadowMap.enabled, true, 'must NEVER toggle shadowMap.enabled mid-battle');
  assert.ok(dynFactor > 0.7 && dynFactor < 0.85, `expected pure dyn multiplier ~0.78, got ${dynFactor}`);
});

// 7. Native Kotlin Android Project Integrity
test('Android: Native Android project files, WebViewAssetLoader, AndroidNative bridge & manifest exist', () => {
  const required = [
    'android/settings.gradle.kts',
    'android/build.gradle.kts',
    'android/gradle.properties',
    'android/app/build.gradle.kts',
    'android/app/src/main/AndroidManifest.xml',
    'android/app/src/main/java/com/futurewar/redalert/MainActivity.kt',
    'android/app/src/main/res/values/strings.xml',
    'android/app/src/main/res/values/styles.xml',
    'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    'css/mobile.css',
    'src/app/mobileShell.js',
    'src/render/mobilePerf.js',
    'scripts/build-android.mjs',
    'scripts/serve-android-apk.mjs',
  ];
  for (const rel of required) {
    assert.ok(existsSync(join(ROOT, rel)), `missing required Android artifact: ${rel}`);
  }
  const manifest = readFileSync(join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /sensorLandscape/);
  assert.match(manifest, /android:hardwareAccelerated="true"/);
  assert.match(manifest, /android\.permission\.VIBRATE/);

  const kt = readFileSync(join(ROOT, 'android/app/src/main/java/com/futurewar/redalert/MainActivity.kt'), 'utf8');
  assert.match(kt, /WebViewAssetLoader/);
  assert.match(kt, /RENDERER_PRIORITY_IMPORTANT/);
  assert.match(kt, /addJavascriptInterface\(AndroidNativeBridge\(\), "AndroidNative"\)/);
  assert.match(kt, /__onAndroidBack/);
  assert.match(kt, /__onAndroidLifecycle/);
  assert.match(kt, /textZoom = 100/);
  assert.match(kt, /onRenderProcessGone/);
  assert.match(kt, /DisplayListener/);
  assert.match(kt, /getDeviceProfile/);
  assert.match(kt, /setKeepScreenOn/);
  assert.match(kt, /STREAM_MUSIC/);
  assert.match(kt, /AudioFocusRequest/);
  assert.match(kt, /fun copyText\(/);
  assert.match(kt, /fun shareImageDataUrl\(/);
  assert.match(kt, /FileProvider/);
  assert.match(manifest, /androidx\.core\.content\.FileProvider/);
  for (const rel of [
    'android/app/src/main/res/xml/file_paths.xml',
    'android/app/src/main/res/values-v28/styles.xml',
    'android/app/src/main/res/values-v30/styles.xml',
    'android/app/src/main/res/values-v31/styles.xml',
    'android/app/src/main/res/values-en/strings.xml',
  ]) {
    assert.ok(existsSync(join(ROOT, rel)), `missing Round 4 Android resource: ${rel}`);
  }
  const v31 = readFileSync(join(ROOT, 'android/app/src/main/res/values-v31/styles.xml'), 'utf8');
  assert.match(v31, /windowSplashScreenBackground/);
});

// 8. Round 4 Regressions: Native Share/Clipboard Bridge, Pause/Deadlock Minimap Aiming, F9 Strip & Medium lowfx Decoupling
test('Android Round 4: Native clipboard/poster bridge, minimapLeftCommand guards, F9 sanitizer & medium lowfx decoupling', async () => {
  // Native Android copyText & shareImageDataUrl delegation
  let copied = '';
  let sharedPoster = null;
  const fakeWin = {
    AndroidNative: {
      copyText(t) { copied = t; return true; },
      shareImageDataUrl(name, url, title) { sharedPoster = { name, url, title }; return true; },
    },
  };
  assert.equal(await copyToClipboard('FW1:TESTCODE', null, fakeWin), true);
  assert.equal(copied, 'FW1:TESTCODE');
  assert.equal(shareImageNative('poster.png', 'data:image/png;base64,AA==', 'Victory', fakeWin), true);
  assert.deepEqual(sharedPoster, { name: 'poster.png', url: 'data:image/png;base64,AA==', title: 'Victory' });

  // F9 quick-save hint stripped on mobile
  const cleanZh = sanitizeMobilePrompt('💾 战局已保存（遭遇战 · 01:20，按 F9 随时快存）', false);
  assert.ok(!cleanZh.includes('F9'), `expected F9 stripped in ZH, got: ${cleanZh}`);
  const cleanEn = sanitizeMobilePrompt('💾 Match saved (01:20 · press F9 anytime to quick-save)', true);
  assert.ok(!cleanEn.includes('F9'), `expected F9 stripped in EN, got: ${cleanEn}`);

  // minimapLeftCommand pause guard + dead-selection attackMove recovery + pingFocus
  const { game, input } = createInputHarness(0.45);
  const pings = [];
  game.minimap = { pingFocus: (x, y, col) => pings.push({ x, y, col }) };
  game.paused = true;
  input.attackMove = true;
  assert.equal(input.minimapLeftCommand(30, 30), false, 'paused game must reject minimap tactical orders');

  game.paused = false;
  game.selection.clear(); // No live units selected -> attackMove must clear and return false (no pan deadlock!)
  assert.equal(input.minimapLeftCommand(30, 30), false, 'dead/empty selection must clear attackMove and fall through to pan');
  assert.equal(input.attackMove, false, 'stale attackMove must be cleared');

  // Active superTargeting fires marker + minimap pingFocus when command succeeds
  game.superTargeting = true;
  const origIssue = input.world.issueCommand.bind(input.world);
  input.world.issueCommand = () => true;
  assert.equal(input.minimapLeftCommand(42, 44), true);
  assert.equal(pings.length, 1, 'minimap cast must emit minimap focus ping');
  assert.equal(game.superTargeting, false, 'successful superstrike clears targeting');
  input.world.issueCommand = origIssue;
  input.destroy();

  // Medium quality preset must NOT set lowfx=true in renderer.js (restores PBR envMap, shake & wind on mobile)
  const renSrc = readFileSync(join(ROOT, 'src/render/renderer.js'), 'utf8');
  assert.match(renSrc, /this\.lowfx\s*=\s*this\.quality\.id\s*===\s*'low'/);
  assert.doesNotMatch(renSrc, /this\.lowfx\s*=\s*!this\.quality\.postfx/);
  assert.doesNotMatch(renSrc, /c\.addScaledVector\(/, 'THREE.Color has no addScaledVector; PMREM buildEnvironment must not silently throw');
});

// 9. Round 5 Regressions: Survival TacticalPicker & Doctrine on Mobile, AudioFocus/Interrupted Guard, Deep-Link URLs & Touch Micro
test('Android Round 5: Mobile tacticalPicker/doctrine, AudioFocus/interrupted anti-spam, deep-links, touch double-tap & EN CJK purity', () => {
  // 1) hudPanels.js invokes updateDoctrineProtocol & updateTacticalPicker in mobile branch
  const panelsSrc = readFileSync(join(ROOT, 'src/ui/hudPanels.js'), 'utf8');
  assert.match(panelsSrc, /updateDoctrineProtocol\(ui\)/);
  assert.match(panelsSrc, /updateTacticalPicker\(ui\)/);

  // 2) Android native APK injects futurewar://play deep link from L4 (L0 net stays game-agnostic!)
  const p2pUrl = buildP2pInviteUrl('FWP1:TEST', 'https://appassets.androidplatform.net/index.html', {
    nativeHost: 'appassets.androidplatform.net',
    nativeScheme: 'futurewar://play',
  });
  assert.equal(p2pUrl, 'futurewar://play?p2p=FWP1%3ATEST');
  const webUrl = buildP2pInviteUrl('FWP1:TEST', 'https://example.com/game/');
  assert.equal(webUrl, 'https://example.com/game/?p2p=FWP1%3ATEST');

  // 3) MainActivity.kt & Manifest security & Round 5+ contracts
  const kt = readFileSync(join(ROOT, 'android/app/src/main/java/com/futurewar/redalert/MainActivity.kt'), 'utf8');
  const manifest = readFileSync(join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(kt, /OnAudioFocusChangeListener/);
  assert.match(kt, /__onAndroidAudioFocus/);
  assert.match(kt, /override fun onNewIntent/);
  assert.match(kt, /webViewDestroyed/);
  assert.match(kt, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(kt, /ACTION_AUDIO_BECOMING_NOISY/);
  assert.match(kt, /mandatorySystemGestures/);
  const gradle = readFileSync(join(ROOT, 'android/app/build.gradle.kts'), 'utf8');
  assert.match(manifest, /android:scheme="\$\{deepLinkScheme\}"/);
  assert.match(gradle, /manifestPlaceholders\["deepLinkScheme"\]\s*=\s*"futurewar"/);
  assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);

  // 4) Audio setSuspended anti-spam + interrupted state + external ducking
  let resumeCalls = 0;
  const fakeCtx = {
    state: 'interrupted',
    currentTime: 0,
    resume() { resumeCalls++; return Promise.resolve(); },
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
  };
  const snd = new Sound();
  snd.ctx = fakeCtx;
  snd.master = { gain: { value: 1 } };
  snd.setExternalDuck(true);
  assert.equal(snd.master.gain.value, 0.25, 'external duck should attenuate master gain to 0.25');
  snd.setExternalDuck(false);
  assert.equal(snd.master.gain.value, 1, 'releasing external duck restores master gain');
  // Rapidly calling setSuspended(false) inside 60fps loop must NOT spam ctx.resume()
  snd.setSuspended(false);
  snd.setSuspended(false);
  snd.setSuspended(false);
  assert.equal(resumeCalls, 1, 'setSuspended(false) must coalesce rapid calls via cooldown/in-flight guard');

  // 5) Touch micro: double-tap friendly unit near melee enemy selects same-type instead of attacking enemy
  const { world, renderer, game, input } = createInputHarness(0.45);
  const a1 = world.addUnit('player', 'cheetah', 48, 48);
  const a2 = world.addUnit('player', 'cheetah', 45, 48);
  const foeNear = world.addUnit('enemy', 'tyrant', 48.6, 48.1);
  world.updateFog?.();
  const p1 = renderer.worldToScreen(a1.x, 0.35, a1.y);
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: p1.x, clientY: p1.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: p1.x, clientY: p1.y }] });
  assert.equal(game.selection.has(a1.id), true);
  // Tap 2 within 420ms on same pixel must NOT be hijacked by nearby enemy
  input.onTouchStart({ preventDefault() {}, touches: [{ clientX: p1.x, clientY: p1.y }] });
  input.onTouchEnd({ preventDefault() {}, type: 'touchend', changedTouches: [{ clientX: p1.x, clientY: p1.y }] });
  assert.equal(game.selection.has(a1.id), true);
  assert.equal(game.selection.has(a2.id), true, 'double-tap friendly near enemy must select all same-type on screen');
  assert.notEqual(a1.targetId, foeNear.id, 'double-tap must not issue unintended attack on adjacent enemy');
  input.destroy();

  // 6) EN CJK purity for tactical choice header/subtitle & hero spawn titles
  for (const zh of [
    '战区战术增援抉择',
    '点选一项立即生效的战场扭转指令（不暂停战斗）',
    '✦ 传奇英雄就位 · 光棱指挥官',
    '✦ 传奇英雄就位 · 磁暴突击英雄',
  ]) {
    const enStr = locText(zh, true);
    assert.ok(!/[\u4e00-\u9fff]/.test(enStr), `EN leak for "${zh}": got "${enStr}"`);
  }
});

// 10. Round 6 Regressions: Inspect Card Schema, Replay Takeover Roster Close, Replay Enemy Seat Focus, Detached Canvas Guard & Notch-Safe CSS
test('Android Round 6: buildMobileInspectCard zero undefined, Replay takeover/seats, sync onPause JS eval & #replayBar child selector', () => {
  // 1) buildMobileInspectCard maps buildHoverCardData fields accurately (never renders undefined!)
  const built = createMatch({ seed: 202, map: 'plains' });
  const w = built.world;
  const derrick = w.buildingsOf('neutral')[0] || w.addBuilding('neutral', 'derrick', 48, 48);
  const foeTank = w.addUnit('enemy', 'tyrant', Math.min(w.w - 3, derrick.x + 2), derrick.y);
  w.addUnit('player', 'cheetah', Math.max(2, derrick.x - 1), derrick.y);
  w.updateFog?.();
  const neuZh = buildMobileInspectCard(w, derrick, false);
  assert.ok(neuZh && neuZh.title && !/undefined/i.test(neuZh.title), `neutral inspect title invalid: ${neuZh?.title}`);
  assert.equal(neuZh.tone, 'neutral');
  assert.ok(!/undefined/i.test(neuZh.meta), `neutral inspect meta invalid: ${neuZh.meta}`);
  const foeEn = buildMobileInspectCard(w, foeTank, true);
  assert.ok(foeEn && foeEn.title && !/undefined/i.test(foeEn.title), `hostile inspect title invalid: ${foeEn?.title}`);
  assert.equal(foeEn.tone, 'enemy');
  assert.ok(!/undefined/i.test(foeEn.meta), `hostile inspect meta invalid: ${foeEn.meta}`);

  // 2) Scoreboard.setWorld closes #battleRoster on Replay -> Live Takeover & enables enemy seats in Replay
  const sbSrc = readFileSync(join(ROOT, 'src/ui/scoreboard.js'), 'utf8');
  assert.match(sbSrc, /if\s*\(nextWorld\s*&&\s*!nextWorld\.observing\s*&&\s*!nextWorld\.replaying\)\s*this\.setOpen\(false\)/);
  assert.match(sbSrc, /const\s+disabled\s*=\s*out\s*\|\|\s*\(!world\.spectating\s*&&\s*!world\.replaying\s*&&\s*!ally\)/);
  assert.equal(typeof Scoreboard, 'function');

  // 3) main.js frameRift resolves live #game canvas (survives renderer.destroy clone) & resets mobileShell match state
  const mainSrc = readFileSync(join(ROOT, 'src/main.js'), 'utf8');
  assert.match(mainSrc, /function frameRift\(\)[\s\S]{0,180}getElementById\('game'\)/);
  assert.match(mainSrc, /app\.canvas\s*=\s*liveCanvas/);
  assert.match(mainSrc, /app\.mobileShell\?\.resetMatchState\?\.\(/);

  // 4) mobileShell.js modularized well below 2,000 LOC via mobileFormatters.js
  const mobLines = readFileSync(join(ROOT, 'src/app/mobileShell.js'), 'utf8').split('\n').length;
  assert.ok(mobLines < 1850, `mobileShell.js should stay lean after formatter extraction, got ${mobLines} lines`);

  // 5) MainActivity.kt evaluates pause lifecycle hook and defers webView.onPause() to its completion callback
  const kt = readFileSync(join(ROOT, 'android/app/src/main/java/com/futurewar/redalert/MainActivity.kt'), 'utf8');
  const pauseBlock = kt.slice(kt.indexOf('override fun onPause()'), kt.indexOf('override fun onStop()'));
  assert.match(pauseBlock, /webView\.evaluateJavascript\(/);
  assert.match(pauseBlock, /webView\.onPause\(\)/);
  assert.match(pauseBlock, /__onAndroidLifecycle\('pause'\)/);

  // 6) css/mobile.css uses child selector `#replayBar > button` so `.rp-marker` diamonds are never bloated to 30px
  const mobCss = readFileSync(join(ROOT, 'css/mobile.css'), 'utf8');
  assert.match(mobCss, /body\.is-mobile #replayBar > button/);
  assert.doesNotMatch(mobCss, /body\.is-mobile #replayBar button\b/);
  assert.match(mobCss, /:has\(#mobileSelCard:not\(\[hidden\]\)\) #mobilePowerDock/);
  assert.match(mobCss, /\.ps-cancel-btn/);
});

// 11. Round 7 Regressions: Help #riftHelp Preservation, WebView Input Paste, P2P Peer-Exit AI Takeover,
//     AudioFocus Resume Recovery, TechTree Back Re-Open, 4 GPU Leak Disposers & Placement Offset Clamping
test('Android Round 7: #riftHelp preservation, input user-select, P2P peer-exit takeover, AudioFocus resume, GPU disposers & SW offline safety', () => {
  // 1) Mobile Help preserves #riftHelp in both ZH and EN (never crashes updateRules / UI boot)
  assert.match(buildMobileHelpHtml(false, false), /id="riftHelp"/);
  assert.match(buildMobileHelpHtml(true, true), /id="riftHelp"/);
  const lobbyShellSrc = readFileSync(join(ROOT, 'src/app/lobbyShell.js'), 'utf8');
  const setBindSrc = readFileSync(join(ROOT, 'src/ui/hudSettingsBindings.js'), 'utf8');
  assert.doesNotMatch(lobbyShellSrc, /document\.getElementById\('riftHelp'\)\.hidden/);
  assert.doesNotMatch(setBindSrc, /document\.getElementById\('riftHelp'\)\.hidden/);

  // 2) css/mobile.css restores user-select: text on <input>/<textarea> & pins #restartBtn/#backBtn on Debrief
  const mobCss = readFileSync(join(ROOT, 'css/mobile.css'), 'utf8');
  assert.match(mobCss, /body\.is-mobile input[\s\S]{0,120}user-select:\s*text/);
  assert.match(mobCss, /\.debrief-actions #restartBtn[\s\S]{0,80}order:\s*-2/);
  assert.match(mobCss, /2 \* max\(var\(--sal\), var\(--sar\)\)/);

  // 3) P2pClient matchEnd transitions live combiner to AI takeover (markPeerDropped) instead of freezing peer
  let droppedCalled = 0;
  let disconnectInfo = null;
  const p2p = new P2pClient({ onDisconnect: info => { disconnectInfo = info; } });
  p2p.inMatch = true;
  p2p.combiner = { markPeerDropped() { droppedCalled++; } };
  p2p.handleMessage({ type: 'matchEnd' });
  assert.equal(droppedCalled, 1, 'peer matchEnd must markPeerDropped so remaining peer continues with AI takeover');
  assert.ok(p2p.combiner !== null, 'combiner must stay alive for local AI-takeover turns');
  assert.equal(disconnectInfo?.aiTakeover, true);

  // 4) MainActivity.kt resets audio focus on onResume() & allows mission/rival deep links + woff2 MIME
  const kt = readFileSync(join(ROOT, 'android/app/src/main/java/com/futurewar/redalert/MainActivity.kt'), 'utf8');
  assert.match(kt, /private fun requestGameAudioFocus\(\): Boolean/);
  assert.match(kt, /__onAndroidAudioFocus\('\$focusState'\)/);
  assert.match(kt, /"mission",\s*"rival"/);
  assert.match(kt, /target\.endsWith\("\.woff2"\)\s*->\s*resp\.mimeType\s*=\s*"font\/woff2"/);

  // 5) GPU leaks plugged: renderer.js uses b.g, flock.dispose, strategicIcons.dispose & scenicWorld uses this.r?.scene
  const renSrc = readFileSync(join(ROOT, 'src/render/renderer.js'), 'utf8');
  const scenicSrc = readFileSync(join(ROOT, 'src/render/scenicWorld.js'), 'utf8');
  const livingSrc = readFileSync(join(ROOT, 'src/render/livingWorld.js'), 'utf8');
  const stratSrc = readFileSync(join(ROOT, 'src/render/strategicIcons.js'), 'utf8');
  assert.doesNotMatch(renSrc, /b\.group/);
  assert.match(renSrc, /this\.flock\?\.dispose\?\.\(\)/);
  assert.match(renSrc, /this\.strategicIcons\?\.dispose\?\.\(\)/);
  assert.match(scenicSrc, /this\.r\?\.scene\?\.remove\?\.\(this\.group\)/);
  assert.match(livingSrc, /dispose\(\)\s*\{/);
  assert.match(stratSrc, /dispose\(\)\s*\{/);

  // 6) TechTree modal clears .hidden = false on toggle so Android Back never bricks it
  const ttSrc = readFileSync(join(ROOT, 'src/app/techTreeModal.js'), 'utf8');
  assert.match(ttSrc, /techTreePanel\.hidden\s*=\s*false/);

  // 7) Roster EN paints & error translation have zero CJK leaks & match PAINTS keys
  const lobbySrc = readFileSync(join(ROOT, 'src/ui/lobby.js'), 'utf8');
  assert.match(lobbySrc, /green:\s*'Emerald'/);
  assert.match(lobbySrc, /EN_ROSTER_ERRORS/);

  // 8) Service worker precaches *_rough.jpg & guards offline fallback with Response(503) instead of undefined
  const swSrc = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.match(swSrc, /grass_rough\.jpg/);
  assert.match(swSrc, /status:\s*503/);
});
