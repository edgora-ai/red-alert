// Dune: Spice Frontier — Full 5-Layer 3D Playable RTS Client (ZERO Red Alert Imports)
// Exercises ALL 5 layers end-to-end:
//   L0 Platform (`src/platform/`): StorageAdapter + Platform/Quality detection
//   L0/L1 Net (`src/net/p2pClient.js` + `createLockstepCore`): 2-peer deterministic lockstep proof
//   L1/L2 Engine Core (`src/engine/simCore.js`): FixedStepLoop, EventBus subscribers, HudPanelRegistry,
//       AudioEventRegistry + AudioBusGraph (spatial WebAudio), IndicatorRegistry, TetherRegistry, AlertRegistry, ReplayCore, ManualRenderer
//   L2 3D Toolkit (`src/engine/render3d/`): RtsCameraController, worldFogShader, GroundDecalBatch, Particles, optimizeStaticMeshes

import {
  createStorageAdapter,
  detectPlatform,
  resolveQualityTier,
} from '../../src/platform/index.js';
import { createP2pTurnCombiner } from '../../src/net/p2pClient.js';
import {
  createFixedStepAccumulator,
  createReplayRecorder,
  createReplayPlayerCore,
  createLockstepCore,
  createHudPanelRegistry,
  createAudioBusGraph,
  renderStructuredManualHtml,
  bindManualTabs,
  createMinimapCore,
  createControlGroupManager,
  pickEntityAtPoint,
  selectEntitiesInMarquee,
  computeCentroid,
} from '../../src/engine/simCore.js';
import {
  DUNE_TILES,
  DUNE_UNITS,
  createDuneIndicatorRegistry,
  createDuneTetherRegistry,
  createDuneAlertRegistry,
  createDuneAudioRegistry,
  DUNE_MANUAL_SCHEMA,
} from './duneData.js';
import { createMobilePowerBar } from '../../packages/platform-ui/mobilePowerBar.js';
import { createMobileModalStack } from '../../packages/platform-ui/mobileModalStack.js';
import { createDuneMatch, DUNE_TICK_RATE } from './duneSim.js';
import { DuneRenderer3D } from './duneRenderer3d.js';

// L0 Platform Adapter: cross-runtime storage + device quality tier
const storage = createStorageAdapter({ namespace: 'dune-rts' });
const platformInfo = detectPlatform();
const qualityTier = resolveQualityTier({ platform: platformInfo });
const career = storage.getJson('career', { bestSpice: 0, totalBreaches: 0 });

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const canvas = document.getElementById('duneCanvas');
const overlay = document.getElementById('duneOverlay');
const minimapCanvas = document.getElementById('duneMinimap');
const minimapCtx = minimapCanvas?.getContext?.('2d') || null;
const DUNE_MINIMAP_COLORS = {
  [DUNE_TILES.SAND]: '#a87d44',
  [DUNE_TILES.ROCK]: '#4b5563',
  [DUNE_TILES.SPICE]: '#d97706',
};

const indicators = createDuneIndicatorRegistry();
const tethers = createDuneTetherRegistry();
const alerts = createDuneAlertRegistry();
const audioReg = createDuneAudioRegistry();

// L2 Commercial 4-Bus Spatial WebAudio Graph (`src/engine/audioMixer.js`)
let actx = null;
let audioGraph = null;
let renderer3d = null;
const audioHost = {
  beep(freq, dur, type = 'triangle', gain = 0.08, ev = null) {
    try {
      if (!actx || !audioGraph || (actx.state && actx.state !== 'running')) return;
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, actx.currentTime);
      g.gain.setValueAtTime(gain, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
      const dest = (ev && typeof ev.x === 'number' && renderer3d)
        ? audioGraph.createSpatialOutput(ev.x, ev.y, renderer3d.camCtrl.view, { biomeSend: 0.56 })
        : audioGraph.sfxBus;
      o.connect(g).connect(dest);
      o.onended = () => {
        try { o.disconnect(); } catch { /* ignore */ }
        try { g.disconnect(); } catch { /* ignore */ }
        dest.disposeChain?.();
      };
      o.start();
      o.stop(actx.currentTime + dur);
    } catch { /* headless/muted */ }
  },
};
function unlockAudio() {
  if (!actx && typeof AudioContext !== 'undefined') {
    try {
      actx = new AudioContext();
      audioGraph = createAudioBusGraph(actx, { bpm: 92, irSeconds: 1.8 });
    } catch { /* ignore */ }
  }
  if (actx?.state === 'suspended') actx.resume().catch(() => {});
}

let world = createDuneMatch({ seed: 10191 });
let recorder = createReplayRecorder(world, { seed: 10191 }, { shouldRecord: (_w, side) => side === 'atreides' });
let replayPlayer = null;
let paused = false;
let revealFog = storage.getJson('prefs', { revealFog: false }).revealFog === true;
let thumperMode = false;
let lockstepStatus = '2P LOCKSTEP: READY';
let busUnsubs = [];
const selection = new Set();
const controlGroups = createControlGroupManager({ doubleTapMs: 360 });
const keysDown = new Set();
let dragScreen = null;
let middlePan = null;
let frameTick = 0;

renderer3d = new DuneRenderer3D(canvas, overlay, world, {
  qualityTier,
  indicators,
  tethers,
});
renderer3d.revealFog = revealFog;

// L2 Interactive 2D Tactical Minimap (`createMinimapCore` — shared verbatim with Red Alert!)
const minimapCore = createMinimapCore({
  canvas: minimapCanvas,
  worldW: world.w,
  worldH: world.h,
  onPan: (wx, wy) => {
    renderer3d.camCtrl.setTarget(wx, wy, { minX: 4, maxX: world.w - 4, minY: 4, maxY: world.h - 4 });
  },
  onCommand: (wx, wy, mods) => {
    if (!selection.size || replayPlayer) return false;
    world.issueCommand('atreides', { type: 'move', ids: [...selection], x: wx, y: wy, attackMove: mods.shift });
    return true;
  },
});

function renderDuneMinimap() {
  if (!minimapCtx || !minimapCanvas) return;
  minimapCore.syncTerrain(world.tiles, DUNE_MINIMAP_COLORS, world.spiceVersion || 0);
  minimapCore.syncFog(world.fog, revealFog ? 'full' : String(world.fogVersion), { fullReveal: revealFog });
  minimapCore.drawTerrain(minimapCtx);
  minimapCore.drawFog(minimapCtx, { fullReveal: revealFog });
  const blips = [];
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    const vis = revealFog || e.side === 'atreides' || world.fog[world.idx(Math.floor(e.x), Math.floor(e.y))] === 2;
    if (!vis) continue;
    blips.push({
      x: e.x,
      y: e.y,
      r: e.kind === 'building' ? 3.2 : 2.1,
      color: e.side === 'atreides' ? '#38bdf8' : '#f87171',
      shape: e.kind === 'building' ? 'rect' : 'circle',
      stroke: selection.has(e.id) ? '#ffffff' : null,
    });
  }
  if (world.thumper) {
    blips.push({ x: world.thumper.x, y: world.thumper.y, r: 3.0, color: '#fbbf24', shape: 'diamond' });
  }
  minimapCore.drawBlips(minimapCtx, blips);
  const w3 = renderer3d.width || canvas.clientWidth || 1;
  const h3 = renderer3d.height || canvas.clientHeight || 1;
  const corners = [[0, 0], [w3, 0], [w3, h3], [0, h3]].map(([px, py]) =>
    renderer3d.camCtrl.screenToWorld(px, py, w3, h3, { groundY: 0.15 }),
  );
  minimapCore.drawViewport(minimapCtx, corners, { strokeStyle: 'rgba(254, 243, 199, 0.88)', lineWidth: 1.2 });
}

// Wire REAL live L2 EventBus subscribers (cleanly unsubscribed on replay/world switch)
function attachWorldBus(w) {
  for (const off of busUnsubs) off();
  busUnsubs = [
    w.bus.on('worm:breach', ({ x, y, radius }) => {
      renderer3d.onWormBreach(x, y, radius);
      if (!replayPlayer) {
        career.totalBreaches = (career.totalBreaches || 0) + 1;
        storage.setJson('career', career);
      }
    }),
    w.bus.on('spice:deposited', ({ side, x, y }) => {
      if (typeof x === 'number' && typeof y === 'number') renderer3d.onSpiceDeposited(x, y);
      if (!replayPlayer && side === w.localSide && w.stats[side].harvested > (career.bestSpice || 0)) {
        career.bestSpice = w.stats[side].harvested;
        storage.setJson('career', career);
      }
    }),
    w.bus.on('unit:killed', ({ x, y, kind }) => {
      if (typeof x === 'number' && typeof y === 'number') {
        renderer3d.onEntityKilled(x, y, kind === 'building');
      }
    }),
  ];
}
attachWorldBus(world);

// L2 Modular HudPanelRegistry: 4 ordered cadence-controlled HUD panels
const hudPanels = createHudPanelRegistry([
  {
    id: 'telemetry',
    order: 10,
    cadence: 1,
    mount(ctx) {
      ctx.spiceEl = document.getElementById('hudSpice');
      ctx.seisEl = document.getElementById('hudSeismic');
      ctx.hashEl = document.getElementById('hudHash');
      ctx.lsEl = document.getElementById('hudLockstep');
    },
    update(ctx) {
      const w = ctx.world;
      if (ctx.spiceEl) ctx.spiceEl.textContent = `$${w.credits.atreides} SPICE`;
      if (ctx.seisEl) ctx.seisEl.textContent = `SEISMIC ${Math.round(w.seismic)}% · BREACHES ${w.wormBreaches}`;
      if (ctx.hashEl) ctx.hashEl.textContent = `${ctx.isReplay ? 'REPLAY ' : ''}T:${w.tickCount} · HASH:${w.stateHash()}`;
      if (ctx.lsEl) ctx.lsEl.textContent = ctx.lockstepStatus;
    },
  },
  {
    id: 'career',
    order: 20,
    cadence: 5,
    mount(ctx) { ctx.careerEl = document.getElementById('hudCareer'); },
    update(ctx) {
      if (ctx.careerEl) ctx.careerEl.textContent = `BEST $${ctx.career.bestSpice} · TIER ${ctx.qualityTier.toUpperCase()}`;
    },
  },
  {
    id: 'alerts',
    order: 30,
    cadence: 2,
    mount(ctx) { ctx.alertEl = document.getElementById('hudAlerts'); },
    update(ctx) {
      if (!ctx.alertEl) return;
      const active = alerts.evaluate(ctx.world);
      const html = active.map(a => `<span class="alert-pill tone-${escHtml(a.tone)}">${escHtml(a.icon)} ${escHtml(a.text)}</span>`).join('');
      if (ctx.alertEl._lastHtml !== html) {
        ctx.alertEl._lastHtml = html;
        ctx.alertEl.innerHTML = html;
      }
    },
  },
  {
    id: 'camera',
    order: 40,
    cadence: 3,
    mount(ctx) { ctx.camEl = document.getElementById('hudCamera'); },
    update(ctx) {
      const v = renderer3d.camCtrl.view;
      if (ctx.camEl) ctx.camEl.textContent = `3D CAM (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) D:${v.dist.toFixed(0)} · Q:${ctx.qualityTier}`;
    },
  },
]);
const hudCtx = {
  get world() { return world; },
  get isReplay() { return !!replayPlayer; },
  get lockstepStatus() { return lockstepStatus; },
  career,
  qualityTier,
};
hudPanels.mountAll(hudCtx);

const manualEl = document.getElementById('duneManual');
if (manualEl) {
  manualEl.innerHTML = renderStructuredManualHtml(DUNE_MANUAL_SCHEMA);
  bindManualTabs(manualEl);
}

// Built-in 2-Peer Deterministic Lockstep Proof (`createLockstepCore` + `createP2pTurnCombiner`)
export function runDuneLockstepProof(ticks = 120) {
  const hostWorld = createDuneMatch({ seed: 55101, aiSides: [], localSide: 'atreides' });
  const guestWorld = createDuneMatch({ seed: 55101, aiSides: [], localSide: 'harkonnen' });
  let desyncs = 0;

  let hostLs = null;
  let guestLs = null;
  const hostComb = createP2pTurnCombiner({
    localSide: 'atreides',
    peerSide: 'harkonnen',
    sideOrder: ['atreides', 'harkonnen'],
    onTurn: pkt => hostLs.deliverTurn(pkt),
    onSyncStatus: st => { if (!st?.ok) desyncs++; },
  });
  const guestComb = createP2pTurnCombiner({
    localSide: 'harkonnen',
    peerSide: 'atreides',
    sideOrder: ['atreides', 'harkonnen'],
    onTurn: pkt => guestLs.deliverTurn(pkt),
    onSyncStatus: st => { if (!st?.ok) desyncs++; },
  });

  hostLs = createLockstepCore(hostWorld, {
    localSide: 'atreides',
    deferInitialFlush: true,
    sendTurn: p => { hostComb.submitLocal(p); guestComb.receivePeer(p); },
  });
  guestLs = createLockstepCore(guestWorld, {
    localSide: 'harkonnen',
    deferInitialFlush: true,
    sendTurn: p => { guestComb.submitLocal(p); hostComb.receivePeer(p); },
  });
  hostLs.flushInitial();
  guestLs.flushInitial();

  for (let t = 0; t < ticks; t++) {
    if (t === 6) hostWorld.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' });
    if (t === 12) guestWorld.issueCommand('harkonnen', { type: 'train', unitType: 'raider_buggy' });
    if (t === 30) hostWorld.issueCommand('atreides', { type: 'deploy_thumper', x: 24, y: 15 });
    if (t === 45) guestWorld.issueCommand('harkonnen', { type: 'recall_crawlers' });
    hostLs.stepTick();
    guestLs.stepTick();
  }
  const hostHash = hostWorld.stateHash();
  const guestHash = guestWorld.stateHash();
  hostLs.destroy();
  guestLs.destroy();
  const ok = hostHash === guestHash && desyncs === 0 && hostWorld.tickCount === ticks;
  lockstepStatus = ok ? `2P SYNC OK · ${hostHash}` : `2P DESYNC (${hostHash}/${guestHash})`;
  return { ok, ticks: hostWorld.tickCount, hostHash, guestHash, desyncs };
}

// Mouse & 3D Camera / Selection Interactions
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', ev => {
  ev.preventDefault();
  renderer3d.camCtrl.zoomBy(ev.deltaY * 0.02);
}, { passive: false });

canvas.addEventListener('mousedown', ev => {
  unlockAudio();
  const rect = canvas.getBoundingClientRect();
  const sx = ev.clientX - rect.left;
  const sy = ev.clientY - rect.top;
  if (ev.button === 1) {
    middlePan = { x: ev.clientX, y: ev.clientY };
    return;
  }
  const pt = renderer3d.screenToTile(ev.clientX, ev.clientY);
  if (ev.button === 0) {
    if (thumperMode) {
      thumperMode = false;
      document.getElementById('btnThumper')?.classList.remove('active');
      if (!replayPlayer) world.issueCommand('atreides', { type: 'deploy_thumper', x: pt.x, y: pt.y });
      return;
    }
    dragScreen = { x0: sx, y0: sy, x1: sx, y1: sy, tileStart: pt };
  } else if (ev.button === 2 && selection.size > 0 && !replayPlayer) {
    const target = pickEntityAtPoint(world.entities.values(), pt.x, pt.y, {
      radius: 1.6,
      filter: e => world.hostile('atreides', e.side),
    });
    if (target) {
      world.issueCommand('atreides', { type: 'attack', ids: [...selection], targetId: target.id });
    } else {
      world.issueCommand('atreides', { type: 'move', ids: [...selection], x: pt.x, y: pt.y, attackMove: ev.shiftKey });
    }
  }
});

const onMouseMove = ev => {
  if (middlePan) {
    renderer3d.camCtrl.panByScreenDelta(ev.clientX - middlePan.x, ev.clientY - middlePan.y, 0.045, { minX: 4, maxX: world.w - 4, minY: 4, maxY: world.h - 4 });
    middlePan = { x: ev.clientX, y: ev.clientY };
    return;
  }
  if (dragScreen) {
    const rect = canvas.getBoundingClientRect();
    dragScreen.x1 = ev.clientX - rect.left;
    dragScreen.y1 = ev.clientY - rect.top;
  }
};
window.addEventListener('mousemove', onMouseMove);

const onMouseUp = ev => {
  if (ev.button === 1) { middlePan = null; return; }
  if (ev.button !== 0 || !dragScreen) return;
  const dx = Math.abs(dragScreen.x1 - dragScreen.x0);
  const dy = Math.abs(dragScreen.y1 - dragScreen.y0);
  if (!ev.shiftKey) selection.clear();
  if (dx < 8 && dy < 8) {
    const pt = renderer3d.screenToTile(ev.clientX, ev.clientY);
    const pick = pickEntityAtPoint(world.entities.values(), pt.x, pt.y, {
      radius: 1.6,
      filter: e => e.kind === 'unit' && e.side === 'atreides',
    });
    if (pick) selection.add(pick.id);
  } else {
    const rect = canvas.getBoundingClientRect();
    const picked = selectEntitiesInMarquee(
      world.entities.values(),
      dragScreen,
      e => renderer3d.camCtrl.worldToScreen(e.x, renderer3d.groundAt(e.x, e.y) + 0.4, e.y, rect.width, rect.height),
      { filter: e => e.kind === 'unit' && e.side === 'atreides' },
    );
    for (const id of picked) selection.add(id);
  }
  dragScreen = null;
};
window.addEventListener('mouseup', onMouseUp);

function bindAction(id, fn) {
  document.getElementById(id)?.addEventListener('click', () => { unlockAudio(); fn(); });
}
bindAction('btnCrawler', () => { if (!replayPlayer) world.issueCommand('atreides', { type: 'train', unitType: 'spice_crawler' }); });
bindAction('btnTrooper', () => { if (!replayPlayer) world.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' }); });
bindAction('btnSonic', () => { if (!replayPlayer) world.issueCommand('atreides', { type: 'train', unitType: 'sonic_tank' }); });
bindAction('btnThopter', () => { if (!replayPlayer) world.issueCommand('atreides', { type: 'train', unitType: 'ornithopter' }); });
bindAction('btnRecall', () => { if (!replayPlayer) world.issueCommand('atreides', { type: 'recall_crawlers' }); });
bindAction('btnThumper', () => {
  if (replayPlayer) return;
  thumperMode = !thumperMode;
  document.getElementById('btnThumper')?.classList.toggle('active', thumperMode);
});
bindAction('btnFog', () => {
  revealFog = !revealFog;
  renderer3d.revealFog = revealFog;
  storage.setJson('prefs', { revealFog });
});
bindAction('btnPause', () => { paused = !paused; });
bindAction('btnReplay', () => {
  recorder.stop();
  const rp = recorder.finalize({ title: 'Dune 3D Replay' });
  replayPlayer = createReplayPlayerCore(rp, { createWorld: cfg => createDuneMatch(cfg) });
  world = replayPlayer.world;
  renderer3d.setWorld(world);
  minimapCore.setWorldSize(world.w, world.h);
  attachWorldBus(world);
  stepper.reset();
  selection.clear();
  paused = false;
});
bindAction('btnLockstep', () => {
  runDuneLockstepProof(120);
  hudPanels.updateAll(hudCtx, 0);
});

const onKeyDown = e => {
  const k = e.key.toLowerCase();
  keysDown.add(k);
  if (!replayPlayer) {
    // L2 Control Groups: Ctrl+5..9 assign, Shift+5..9 append, 5..9 recall (double-tap centers camera!)
    const digit = /^[5-9]$/.test(k) ? k : (/^Digit([5-9])$/.test(e.code || '') ? e.code.slice(5) : '');
    if (digit) {
      const isAlive = id => {
        const ent = world.entities.get(id);
        return !!(ent && !ent.dead && ent.side === 'atreides');
      };
      if (e.ctrlKey || e.metaKey) {
        controlGroups.bind(digit, selection, { steal: !!e.altKey, isAlive });
        e.preventDefault();
        return;
      }
      if (e.shiftKey) {
        controlGroups.bind(digit, selection, { append: true, isAlive });
        e.preventDefault();
        return;
      }
      const { ids, doubleTap } = controlGroups.recall(digit, { isAlive, nowMs: performance.now() });
      if (ids.length) {
        selection.clear();
        for (const id of ids) selection.add(id);
        if (doubleTap) {
          const c = computeCentroid(ids.map(id => world.entities.get(id)).filter(Boolean));
          if (c) renderer3d.camCtrl.setTarget(c.x, c.y, { minX: 4, maxX: world.w - 4, minY: 4, maxY: world.h - 4 });
        }
      }
      return;
    }
    if (k === '1') world.issueCommand('atreides', { type: 'train', unitType: 'spice_crawler' });
    else if (k === '2') world.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' });
    else if (k === '3') world.issueCommand('atreides', { type: 'train', unitType: 'sonic_tank' });
    else if (k === '4') world.issueCommand('atreides', { type: 'train', unitType: 'ornithopter' });
    else if (k === 'r') world.issueCommand('atreides', { type: 'recall_crawlers' });
    else if (k === 't') { thumperMode = !thumperMode; document.getElementById('btnThumper')?.classList.toggle('active', thumperMode); }
  }
  if (k === 'p') paused = !paused;
  else if (k === 'f') {
    revealFog = !revealFog;
    renderer3d.revealFog = revealFog;
    storage.setJson('prefs', { revealFog });
  }
};
const onKeyUp = e => keysDown.delete(e.key.toLowerCase());
const onBlur = () => { keysDown.clear(); middlePan = null; dragScreen = null; };
const onResize = () => renderer3d?.resize?.();
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onBlur);
window.addEventListener('resize', onResize);

function updateCameraKeys(dt) {
  const panPx = 420 * dt;
  const bounds = { minX: 4, maxX: world.w - 4, minY: 4, maxY: world.h - 4 };
  if (keysDown.has('w') || keysDown.has('arrowup')) renderer3d.camCtrl.panByScreenDelta(0, panPx, 0.045, bounds);
  if (keysDown.has('s') || keysDown.has('arrowdown')) renderer3d.camCtrl.panByScreenDelta(0, -panPx, 0.045, bounds);
  if (keysDown.has('a') || keysDown.has('arrowleft')) renderer3d.camCtrl.panByScreenDelta(panPx, 0, 0.045, bounds);
  if (keysDown.has('d') || keysDown.has('arrowright')) renderer3d.camCtrl.panByScreenDelta(-panPx, 0, 0.045, bounds);
  if (keysDown.has('q')) renderer3d.camCtrl.orbitBy(-1.4 * dt);
  if (keysDown.has('e')) renderer3d.camCtrl.orbitBy(1.4 * dt);
}

function renderWorld(dt = 0.016, forceHud = false) {
  renderer3d.render(dt, { selection, dragBox: dragScreen, paused });
  renderDuneMinimap();
  hudPanels.updateAll(hudCtx, forceHud ? 0 : frameTick++);
  syncDuneMobilePowerBar();
}

// Reusable Platform-UI integration (`packages/platform-ui/`):
// Proves genuine cross-game reuse of mobilePowerBar + mobileModalStack across Red Alert AND Dune RTS.
const dunePowerBar = createMobilePowerBar(document.getElementById('duneMobilePowerBar'), {
  onActivate(id) {
    unlockAudio();
    if (replayPlayer) return;
    if (id === 'thumper') {
      thumperMode = !thumperMode;
      document.getElementById('btnThumper')?.classList.toggle('active', thumperMode);
      syncDuneMobilePowerBar();
      return;
    }
    if (id === 'recall') {
      world.issueCommand('atreides', { type: 'recall_crawlers' });
      return;
    }
    world.issueCommand('atreides', { type: 'train', unitType: id });
  },
});

function syncDuneMobilePowerBar() {
  const cr = Math.floor(world.credits?.atreides || 0);
  dunePowerBar.render([
    { id: 'spice_crawler', icon: '⛏', lbl: `$${DUNE_UNITS.spice_crawler.cost}`, cls: cr < DUNE_UNITS.spice_crawler.cost ? 'cooling' : 'ready', cooling: cr < DUNE_UNITS.spice_crawler.cost },
    { id: 'sand_trooper', icon: '🪖', lbl: `$${DUNE_UNITS.sand_trooper.cost}`, cls: cr < DUNE_UNITS.sand_trooper.cost ? 'cooling' : 'ready', cooling: cr < DUNE_UNITS.sand_trooper.cost },
    { id: 'sonic_tank', icon: '🛡', lbl: `$${DUNE_UNITS.sonic_tank.cost}`, cls: cr < DUNE_UNITS.sonic_tank.cost ? 'cooling' : 'ready', cooling: cr < DUNE_UNITS.sonic_tank.cost },
    { id: 'ornithopter', icon: '✈', lbl: `$${DUNE_UNITS.ornithopter.cost}`, cls: cr < DUNE_UNITS.ornithopter.cost ? 'cooling' : 'ready', cooling: cr < DUNE_UNITS.ornithopter.cost },
    { id: 'thumper', icon: '📡', lbl: thumperMode ? 'AIM' : '$80', cls: thumperMode ? 'active' : (cr < 80 ? 'cooling' : 'ready'), cooling: !thumperMode && cr < 80 },
    { id: 'recall', icon: '↩', lbl: 'Recall', cls: 'ready', cooling: false },
  ]);
}

const duneModalStack = createMobileModalStack({
  settingsId: 'duneSettings',
  blockingOverlayIds: [],
  dismissibleOverlayIds: [],
  isMatchActive: () => true,
  isMatchEnded: () => Boolean(world.winner),
  canPauseMatch: () => true,
  isPaused: () => paused,
  setPaused: v => { paused = Boolean(v); },
  onCancelActiveMode: () => {
    if (thumperMode) {
      thumperMode = false;
      document.getElementById('btnThumper')?.classList.remove('active');
      syncDuneMobilePowerBar();
      return true;
    }
    if (selection.size) {
      selection.clear();
      return true;
    }
    return false;
  },
});
document.getElementById('duneResumeBtn')?.addEventListener('click', () => duneModalStack.closeSettings());
document.getElementById('duneFogBtnMob')?.addEventListener('click', () => {
  revealFog = !revealFog;
  renderer3d.revealFog = revealFog;
  storage.setJson('prefs', { revealFog });
});
document.getElementById('duneRecallBtnMob')?.addEventListener('click', () => {
  world.issueCommand('atreides', { type: 'recall_crawlers' });
  duneModalStack.closeSettings();
});
let androidAudioLost = false;
window.__onAndroidBack = () => duneModalStack.handleBack();
window.__onAndroidLifecycle = state => {
  if (state === 'pause') {
    paused = true;
    if (actx?.state === 'running') actx.suspend?.().catch?.(() => {});
  } else if (state === 'resume' && !androidAudioLost && actx?.state === 'suspended') {
    actx.resume?.().catch?.(() => {});
  }
};
window.__onAndroidAudioFocus = state => {
  if (state === 'loss' || state === 'loss_transient') {
    androidAudioLost = true;
    if (actx?.state === 'running') actx.suspend?.().catch?.(() => {});
  } else if (state === 'duck') {
    if (audioGraph?.master?.gain && actx) {
      audioGraph.master.gain.setTargetAtTime?.(0.22, actx.currentTime, 0.08);
    }
  } else if (state === 'gain') {
    androidAudioLost = false;
    if (audioGraph?.master?.gain && actx) {
      audioGraph.master.gain.setTargetAtTime?.(1.0, actx.currentTime, 0.12);
    }
    if (actx?.state === 'suspended') actx.resume?.().catch?.(() => {});
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    paused = true;
    if (actx?.state === 'running') actx.suspend?.().catch?.(() => {});
  } else if (!androidAudioLost && actx?.state === 'suspended') {
    actx.resume?.().catch?.(() => {});
  }
});
canvas?.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  paused = true;
}, false);
canvas?.addEventListener('webglcontextrestored', () => {
  renderer3d?.resize?.();
}, false);

// Mobile touch gestures on Dune 3D canvas (1-finger drag pan, 2-finger pinch zoom, tap select/command)
let touchState = null;
const onTouchStart = e => {
  if (!canvas || !renderer3d) return;
  unlockAudio();
  e.preventDefault();
  if (e.touches.length === 1) {
    const t = e.touches[0];
    touchState = { mode: 'one', x0: t.clientX, y0: t.clientY, lx: t.clientX, ly: t.clientY, moved: false };
  } else if (e.touches.length >= 2) {
    const [a, b] = [e.touches[0], e.touches[1]];
    touchState = { mode: 'pinch', dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) };
  }
};
const onTouchMove = e => {
  if (!touchState || !renderer3d) return;
  e.preventDefault();
  const bounds = { minX: 4, maxX: world.w - 4, minY: 4, maxY: world.h - 4 };
  if (touchState.mode === 'one' && e.touches.length === 1) {
    const t = e.touches[0];
    const dx = t.clientX - touchState.lx;
    const dy = t.clientY - touchState.ly;
    if (Math.hypot(t.clientX - touchState.x0, t.clientY - touchState.y0) > 10) touchState.moved = true;
    if (touchState.moved) renderer3d.camCtrl.panByScreenDelta(dx, dy, 0.05, bounds);
    touchState.lx = t.clientX;
    touchState.ly = t.clientY;
  } else if (e.touches.length >= 2) {
    const [a, b] = [e.touches[0], e.touches[1]];
    const d = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    if (touchState.mode === 'pinch' && touchState.dist > 1) {
      renderer3d.camCtrl.zoomBy((touchState.dist - d) * 0.06);
    }
    touchState = { mode: 'pinch', dist: d };
  }
};
const onTouchEnd = e => {
  if (!touchState || !renderer3d) return;
  if (touchState.mode === 'one' && !touchState.moved && e.changedTouches.length) {
    const t = e.changedTouches[0];
    const pt = renderer3d.screenToTile(t.clientX, t.clientY);
    if (pt) {
      if (thumperMode) {
        world.issueCommand('atreides', { type: 'deploy_thumper', x: pt.x, y: pt.y });
        thumperMode = false;
        document.getElementById('btnThumper')?.classList.remove('active');
      } else {
        const picked = pickEntityAtPoint(world.entities.values(), pt.x, pt.y, { radius: 1.8 });
        if (picked && picked.side === 'atreides' && picked.kind === 'unit') {
          selection.clear();
          selection.add(picked.id);
        } else if (selection.size) {
          if (picked && picked.side !== 'atreides') {
            world.issueCommand('atreides', { type: 'attack', ids: [...selection], targetId: picked.id });
          } else {
            world.issueCommand('atreides', { type: 'move', ids: [...selection], x: pt.x, y: pt.y, attackMove: true });
          }
        }
      }
    }
  }
  touchState = null;
};
const onTouchCancel = () => { touchState = null; };
canvas?.addEventListener('touchstart', onTouchStart, { passive: false });
canvas?.addEventListener('touchmove', onTouchMove, { passive: false });
canvas?.addEventListener('touchend', onTouchEnd, { passive: false });
canvas?.addEventListener('touchcancel', onTouchCancel, { passive: false });

const stepper = createFixedStepAccumulator({ tickRate: DUNE_TICK_RATE, maxSubSteps: 6 });
let lastTs = performance.now();
let rafId = 0;
function loop(now) {
  rafId = requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
  lastTs = now;
  updateCameraKeys(dt);
  stepper.advance(dt, {
    paused,
    speed: 1,
    onTick: () => {
      if (replayPlayer) {
        const ok = replayPlayer.step();
        if (!ok) paused = true;
      } else {
        world.tick();
      }
      while (world.audioEvents.length) {
        const ev = world.audioEvents.shift();
        audioReg.dispatch(audioHost, ev, () => null);
      }
    },
  });
  for (const id of selection) {
    if (!world.entities.has(id)) selection.delete(id);
  }
  renderWorld(dt);
}
rafId = requestAnimationFrame(loop);

window.addEventListener('beforeunload', () => {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('resize', onResize);
  canvas?.removeEventListener('touchstart', onTouchStart);
  canvas?.removeEventListener('touchmove', onTouchMove);
  canvas?.removeEventListener('touchend', onTouchEnd);
  canvas?.removeEventListener('touchcancel', onTouchCancel);
  dunePowerBar.destroy();
  for (const off of busUnsubs) off();
  minimapCore.destroy();
  hudPanels.disposeAll(hudCtx);
  renderer3d?.dispose?.();
  audioGraph?.dispose?.();
  audioGraph = null;
  try { actx?.close?.(); } catch { /* ignore */ }
  actx = null;
});

window.__dune = {
  get world() { return world; },
  get renderer3d() { return renderer3d; },
  get hudPanels() { return hudPanels; },
  get storage() { return storage; },
  get qualityTier() { return qualityTier; },
  get mobilePowerBar() { return dunePowerBar; },
  get mobileModalStack() { return duneModalStack; },
  setRevealFog: v => { revealFog = !!v; renderer3d.revealFog = revealFog; },
  setPaused: v => { paused = !!v; },
  selection,
  renderWorld: (dt = 0.016) => renderWorld(dt, true),
  runLockstepProof: ticks => {
    const res = runDuneLockstepProof(ticks);
    hudPanels.updateAll(hudCtx, 0);
    return res;
  },
  triggerReplay: () => document.getElementById('btnReplay')?.click(),
};
