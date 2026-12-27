// Dune: Spice Frontier — Playable Browser Client powered 100% by pure L1/L2 `src/engine/simCore.js`
// Demonstrates FixedStepLoop, FxRegistry, AudioEventRegistry, IndicatorRegistry, TetherRegistry, AlertRegistry, ReplayCore & ManualRenderer.

import {
  createFixedStepAccumulator,
  createReplayRecorder,
  createReplayPlayerCore,
  renderStructuredManualHtml,
  bindManualTabs,
} from '../../src/engine/simCore.js';
import {
  DUNE_TILES, DUNE_FACTIONS, DUNE_UNITS, DUNE_BUILDINGS, DUNE_CAPABILITIES,
  createDuneIndicatorRegistry, createDuneTetherRegistry, createDuneAlertRegistry,
  createDuneFxRegistry, createDuneAudioRegistry, DUNE_MANUAL_SCHEMA,
} from './duneData.js';
import { createDuneMatch, DUNE_TICK_RATE } from './duneSim.js';

const canvas = document.getElementById('duneCanvas');
const ctx = canvas.getContext('2d');
const TILE_PX = 24;

const indicators = createDuneIndicatorRegistry();
const tethers = createDuneTetherRegistry();
const alerts = createDuneAlertRegistry();
const fxReg = createDuneFxRegistry();
const audioReg = createDuneAudioRegistry();

// Minimal WebAudio synth host satisfying L2 AudioEventRegistry
let actx = null;
const audioHost = {
  beep(freq, dur, type = 'triangle', gain = 0.08) {
    try {
      if (!actx) return;
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, actx.currentTime);
      g.gain.setValueAtTime(gain, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
      o.connect(g).connect(actx.destination);
      o.start();
      o.stop(actx.currentTime + dur);
    } catch { /* headless/muted */ }
  },
};
function unlockAudio() {
  if (!actx && typeof AudioContext !== 'undefined') {
    try { actx = new AudioContext(); } catch { /* ignore */ }
  }
  if (actx?.state === 'suspended') actx.resume().catch(() => {});
}

let world = createDuneMatch({ seed: 10191 });
let recorder = createReplayRecorder(world, { seed: 10191 }, { shouldRecord: (_w, side) => side === 'atreides' });
let replayPlayer = null;
let paused = false;
let revealFog = false;
let thumperMode = false;
const selection = new Set();
let dragStart = null;
let dragCur = null;

canvas.width = world.w * TILE_PX;
canvas.height = world.h * TILE_PX;

const manualEl = document.getElementById('duneManual');
if (manualEl) {
  manualEl.innerHTML = renderStructuredManualHtml(DUNE_MANUAL_SCHEMA);
  bindManualTabs(manualEl);
}

function toTile(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * world.w,
    y: ((ev.clientY - rect.top) / rect.height) * world.h,
  };
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', ev => {
  unlockAudio();
  const pt = toTile(ev);
  if (ev.button === 0) {
    if (thumperMode) {
      thumperMode = false;
      document.getElementById('btnThumper')?.classList.remove('active');
      world.issueCommand('atreides', { type: 'deploy_thumper', x: pt.x, y: pt.y });
      return;
    }
    dragStart = pt;
    dragCur = pt;
  } else if (ev.button === 2 && selection.size > 0) {
    let target = null;
    for (const e of world.entities.values()) {
      if (!e.dead && world.hostile('atreides', e.side) && Math.hypot(e.x - pt.x, e.y - pt.y) <= 1.2) {
        target = e;
        break;
      }
    }
    if (target) {
      world.issueCommand('atreides', { type: 'attack', ids: [...selection], targetId: target.id });
    } else {
      world.issueCommand('atreides', { type: 'move', ids: [...selection], x: pt.x, y: pt.y, attackMove: ev.shiftKey });
    }
  }
});

canvas.addEventListener('mousemove', ev => {
  if (dragStart) dragCur = toTile(ev);
});

canvas.addEventListener('mouseup', ev => {
  if (ev.button !== 0 || !dragStart) return;
  const end = toTile(ev);
  const dx = Math.abs(end.x - dragStart.x);
  const dy = Math.abs(end.y - dragStart.y);
  if (!ev.shiftKey) selection.clear();
  if (dx < 0.45 && dy < 0.45) {
    let pick = null, bestD = 1.0;
    for (const e of world.entities.values()) {
      if (e.dead || e.kind !== 'unit' || e.side !== 'atreides') continue;
      const d = Math.hypot(e.x - end.x, e.y - end.y);
      if (d < bestD) { bestD = d; pick = e; }
    }
    if (pick) selection.add(pick.id);
  } else {
    const x0 = Math.min(dragStart.x, end.x), x1 = Math.max(dragStart.x, end.x);
    const y0 = Math.min(dragStart.y, end.y), y1 = Math.max(dragStart.y, end.y);
    for (const e of world.entities.values()) {
      if (!e.dead && e.kind === 'unit' && e.side === 'atreides' && e.x >= x0 && e.x <= x1 && e.y >= y0 && e.y <= y1) {
        selection.add(e.id);
      }
    }
  }
  dragStart = null;
  dragCur = null;
});

function bindAction(id, fn) {
  document.getElementById(id)?.addEventListener('click', () => { unlockAudio(); fn(); });
}
bindAction('btnCrawler', () => world.issueCommand('atreides', { type: 'train', unitType: 'spice_crawler' }));
bindAction('btnTrooper', () => world.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' }));
bindAction('btnSonic', () => world.issueCommand('atreides', { type: 'train', unitType: 'sonic_tank' }));
bindAction('btnThopter', () => world.issueCommand('atreides', { type: 'train', unitType: 'ornithopter' }));
bindAction('btnRecall', () => world.issueCommand('atreides', { type: 'recall_crawlers' }));
bindAction('btnThumper', () => {
  thumperMode = !thumperMode;
  document.getElementById('btnThumper')?.classList.toggle('active', thumperMode);
});
bindAction('btnFog', () => { revealFog = !revealFog; });
bindAction('btnPause', () => { paused = !paused; });
bindAction('btnReplay', () => {
  recorder.stop();
  const rp = recorder.finalize({ title: 'Dune Replay' });
  replayPlayer = createReplayPlayerCore(rp, { createWorld: cfg => createDuneMatch(cfg) });
  world = replayPlayer.world;
  selection.clear();
  paused = false;
});

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === '1') world.issueCommand('atreides', { type: 'train', unitType: 'spice_crawler' });
  else if (k === '2') world.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' });
  else if (k === '3') world.issueCommand('atreides', { type: 'train', unitType: 'sonic_tank' });
  else if (k === '4') world.issueCommand('atreides', { type: 'train', unitType: 'ornithopter' });
  else if (k === 'r') world.issueCommand('atreides', { type: 'recall_crawlers' });
  else if (k === 't') { thumperMode = !thumperMode; document.getElementById('btnThumper')?.classList.toggle('active', thumperMode); }
  else if (k === 'p') paused = !paused;
  else if (k === 'f') revealFog = !revealFog;
});

function renderWorld() {
  // 1) Desert terrain & spice dunes
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      const i = world.idx(x, y);
      const vis = revealFog ? 2 : world.fog[i];
      const t = world.tiles[i];
      if (vis === 0) {
        ctx.fillStyle = '#090b12';
      } else {
        const shelf = world._isRockShelf(x, y);
        if (t === DUNE_TILES.ROCK) ctx.fillStyle = shelf ? '#47505c' : '#262b33';
        else if (t === DUNE_TILES.SPICE) ctx.fillStyle = '#b45309';
        else ctx.fillStyle = ((x + y) & 1) ? '#926c3b' : '#8a6436';
      }
      ctx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
      if (vis === 1) {
        ctx.fillStyle = 'rgba(7, 10, 18, 0.56)';
        ctx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
      } else if (vis === 2 && t === DUNE_TILES.SPICE) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.fillRect(x * TILE_PX + 5, y * TILE_PX + 5, TILE_PX - 10, TILE_PX - 10);
      }
    }
  }

  // 2) L2 Tether beams (spice transfer links)
  for (const link of tethers.collect(world)) {
    ctx.strokeStyle = link.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(link.x1 * TILE_PX, link.y1 * TILE_PX);
    ctx.lineTo(link.x2 * TILE_PX, link.y2 * TILE_PX);
    ctx.stroke();
  }

  // 3) Thumper decoy beacon
  if (world.thumper) {
    const tx = world.thumper.x * TILE_PX, ty = world.thumper.y * TILE_PX;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, 12 + Math.sin(world.tickCount * 0.25) * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(tx - 4, ty - 4, 8, 8);
  }

  // 4) L2 Budgeted Ground Indicators
  const visibleEntities = [];
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    const vis = revealFog || e.side === world.localSide || world.fog[world.idx(Math.floor(e.x), Math.floor(e.y))] === 2;
    if (vis) visibleEntities.push(e);
  }
  const indFrame = indicators.evaluateFrame(world, visibleEntities, { selection, focusX: world.w * 0.5, focusY: world.h * 0.5 });

  // 5) Buildings & Units
  for (const e of visibleEntities) {
    const col = DUNE_FACTIONS[e.side]?.color || '#cbd5e1';
    const specMap = indFrame.specsByEntity.get(e.id);
    if (specMap) {
      for (const spec of Object.values(specMap)) {
        ctx.strokeStyle = spec.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x * TILE_PX, e.y * TILE_PX, spec.radius * TILE_PX, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (e.kind === 'building') {
      const bx = e.tx * TILE_PX + 2, by = e.ty * TILE_PX + 2;
      const bw = e.w * TILE_PX - 4, bh = e.h * TILE_PX - 4;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = col;
      ctx.font = 'bold 10px monospace';
      ctx.fillText(DUNE_CAPABILITIES.hasRole(e, 'command_hub') ? 'CITADEL' : 'FOUNDRY', bx + 5, by + bh * 0.5 + 3);
    } else {
      const ux = e.x * TILE_PX, uy = e.y * TILE_PX;
      const r = (DUNE_UNITS[e.type]?.radius || 0.45) * TILE_PX;
      if (selection.has(e.id)) {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ux, uy, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      if (DUNE_UNITS[e.type]?.fly) {
        ctx.moveTo(ux + Math.cos(e.dir) * (r + 3), uy + Math.sin(e.dir) * (r + 3));
        ctx.lineTo(ux + Math.cos(e.dir + 2.4) * r, uy + Math.sin(e.dir + 2.4) * r);
        ctx.lineTo(ux + Math.cos(e.dir - 2.4) * r, uy + Math.sin(e.dir - 2.4) * r);
        ctx.closePath();
      } else if (DUNE_CAPABILITIES.hasRole(e, 'gatherer')) {
        ctx.rect(ux - r, uy - r * 0.75, r * 2, r * 1.5);
      } else {
        ctx.arc(ux, uy, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    // HP bar
    const hpPct = Math.max(0, e.hp / e.maxHp);
    const barW = e.kind === 'building' ? e.w * TILE_PX - 8 : 22;
    const bx = e.x * TILE_PX - barW * 0.5;
    const by = e.y * TILE_PX - (e.kind === 'building' ? e.h * TILE_PX * 0.5 + 6 : 16);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(bx, by, barW, 4);
    ctx.fillStyle = hpPct > 0.5 ? '#22c55e' : hpPct > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(bx, by, barW * hpPct, 4);
  }

  // 6) L2 FxRegistry rendering (pure ctx handoff, never mutates sim FX objects)
  for (const fx of world.fx) {
    fxReg.dispatch(ctx, fx, { tilePx: TILE_PX });
  }

  // 7) Drag selection rectangle
  if (dragStart && dragCur) {
    ctx.strokeStyle = '#67e8f9';
    ctx.fillStyle = 'rgba(103, 232, 249, 0.14)';
    ctx.lineWidth = 1.5;
    const rx = Math.min(dragStart.x, dragCur.x) * TILE_PX;
    const ry = Math.min(dragStart.y, dragCur.y) * TILE_PX;
    const rw = Math.abs(dragCur.x - dragStart.x) * TILE_PX;
    const rh = Math.abs(dragCur.y - dragStart.y) * TILE_PX;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
  }

  // 8) HUD telemetry & L2 TacticalAlertRegistry pills
  const spiceEl = document.getElementById('hudSpice');
  const seisEl = document.getElementById('hudSeismic');
  const hashEl = document.getElementById('hudHash');
  const alertEl = document.getElementById('hudAlerts');
  if (spiceEl) spiceEl.textContent = `$${world.credits.atreides} SPICE`;
  if (seisEl) seisEl.textContent = `SEISMIC ${Math.round(world.seismic)}% · BREACHES ${world.wormBreaches}`;
  if (hashEl) hashEl.textContent = `${replayPlayer ? 'REPLAY ' : ''}T:${world.tickCount} · HASH:${world.stateHash()}`;
  if (alertEl) {
    const active = alerts.evaluate(world);
    alertEl.innerHTML = active.map(a => `<span class="alert-pill tone-${a.tone}">${a.icon} ${a.text}</span>`).join('');
  }
}

const stepper = createFixedStepAccumulator({ tickRate: DUNE_TICK_RATE, maxSubSteps: 6 });
let lastTs = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = (now - lastTs) / 1000;
  lastTs = now;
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
  renderWorld();
}
requestAnimationFrame(loop);

window.__dune = {
  get world() { return world; },
  setRevealFog: v => { revealFog = !!v; },
  setPaused: v => { paused = !!v; },
  selection,
  renderWorld,
  triggerReplay: () => document.getElementById('btnReplay')?.click(),
};
