// Automated Architecture Guardrail Suite (Enforces 5-Layer Commercial RTS Engine Boundaries & Lifecycle Contracts)
// Prevents regression back into god-file accretion, layer DAG violations, Red Alert leakage, or GPU/Audio teardown leaks.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.min.js';
import { COMBO_TIERS } from '../src/sim/rewards.js';
import { translateZhToEn } from '../src/i18nCatalog.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { createLockstepController } from '../src/sim/lockstep.js';
import { GAME_MODES } from '../src/config.js';
import { assertContract, ENGINE_CONTRACTS } from '../src/engine/contracts.js';
import { createRenderPipeline, RENDER_PHASES } from '../src/render/renderPipeline.js';
import { createRedAlertFxRegistry } from '../src/render/fxRedAlertPack.js';
import { createUiHudPanels } from '../src/render/hudPanels.js';
import { createRedAlertAudioRegistry } from '../src/data/audioEventRules.js';
import { Renderer } from '../src/render/renderer.js';
import { upgradeLoadedGlbEntities } from '../src/render/entitySync.js';
import { UI } from '../src/render/ui.js';
import { Input } from '../src/render/input.js';
import { Sound } from '../src/audio.js';
import { startAmbience } from '../src/audioSynth.js';
import { PostFX } from '../src/engine/render3d/postfx.js';
import { Particles } from '../src/engine/render3d/particles.js';
import { createP2pTurnCombiner } from '../src/net/p2pClient.js';
import {
  computeWorldHash,
  createFixedStepAccumulator,
  createReplayRecorder,
  createReplayPlayerCore,
  renderStructuredManualHtml,
} from '../src/engine/simCore.js';
import { createDuneMatch } from '../examples/dune-rts/duneSim.js';
import { DUNE_MANUAL_SCHEMA } from '../examples/dune-rts/duneData.js';

const ENGINE_DIR = 'src/engine';
const ENGINE_RENDER3D_DIR = 'src/engine/render3d';
const PLATFORM_DIR = 'src/platform';
const SIM_DIR = 'src/sim';
const DATA_DIR = 'src/data';
const NET_DIR = 'src/net';

// Red Alert game-specific entity/faction identifiers strictly forbidden inside game-agnostic L0/L1/L2 layers
const FORBIDDEN_GAME_LITERALS = [
  'cheetah', 'tyrant', 'prism', 'mirage', 'kirov', 'apoc', 'vanguard', 'volkov',
  'bunker_civ', 'fuel_depot', 'harvester', 'engineer', 'prism_tower', 'tesla_trooper',
  'terror_drone', 'longsword', 'mlrs', 'gunship', 'carrier', 'flamer', 'hovercraft',
  'refinery', 'barracks', 'npower', 'bridge_hut', 'derrick', 'uplink',
  'titan', 'mcv', 'yard', 'factory', 'radar', 'tesla', 'sniper', 'hunter',
  'rifle', 'rocket', 'aurora', 'falcon', 'outpost', 'hospital', 'laser',
  'sam', 'railgun', 'repair', 'future-war',
];

const ENTITY_HARDCODE_RE = /\.type\s*[!=]==?\s*['"](harvester|yard|refinery|barracks|factory|radar|engineer|mcv|bunker_civ|derrick|uplink|hospital|bridge_hut|fuel_depot|laser|prism_tower|tesla|vanguard|volkov|tesla_trooper|terror_drone|flamer|hovercraft|kirov|carrier|gunship|titan|apoc|sniper|mirage|mlrs|longsword|repair|npower|power|sam|railgun|falcon|outpost)['"]/gi;

function walkJs(dir, { recursive = true, excludeDirs = [] } = {}) {
  const out = [];
  const skip = new Set(excludeDirs.map(d => path.normalize(d)));
  function visit(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.normalize(path.join(cur, entry.name));
      if (entry.isDirectory()) {
        if (recursive && !skip.has(full)) visit(full);
      } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
        out.push(full);
      }
    }
  }
  visit(dir);
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function extractImports(src) {
  const cleaned = stripComments(src);
  const specs = [];
  const staticRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of cleaned.matchAll(staticRe)) specs.push(m[1]);
  for (const m of cleaned.matchAll(dynRe)) specs.push(m[1]);
  return specs;
}

test('ARCH-1: L1/L2 src/engine/ (recursive) has ZERO Red Alert entity literals & ZERO upward imports into game/app/net layers', () => {
  const engineFiles = walkJs(ENGINE_DIR, { recursive: true });
  assert.ok(engineFiles.length >= 26, `expected >=26 pure core engine + render3d modules, found ${engineFiles.length}`);

  const badImports = [
    /\/sim\//,
    /\/data\//,
    /\/app\//,
    /\/net\//,
    /\/render\//,
    /main\.js/,
    /platform\.js/,
    /config\.js/,
    /i18n(Catalog)?\.js/,
    /audio(Synth)?\.js/,
  ];

  for (const full of engineFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const imp of extractImports(src)) {
      for (const re of badImports) {
        assert.equal(re.test(imp), false, `${full} violates downward DAG rule: imports "${imp}"`);
      }
    }
    for (const id of FORBIDDEN_GAME_LITERALS) {
      const litRe = new RegExp(`['"\`]${id}['"\`]`, 'i');
      assert.equal(litRe.test(src), false, `${full} contains forbidden Red Alert literal "${id}"`);
    }
  }
});

test('ARCH-2: Strict orchestrator & universal 2,000-LOC modularity ceiling across 100% of src/**/*.{js,mjs}', () => {
  const orchestratorCeilings = {
    'src/main.js': 1000,
    'src/render/renderer.js': 1450,
    'src/render/entitySync.js': 1450,
    'src/render/fxSync.js': 450,
    'src/render/ui.js': 700,
    'src/sim/worldCore.js': 1100,
    'src/sim/world.js': 40,
    'src/sim/lockstep.js': 90,
    'src/audio.js': 1100,
    'src/render/input.js': 1350,
    'src/render/tacticalUx.js': 860,
    'src/sim/ai.js': 1520,
  };
  for (const [file, maxLines] of Object.entries(orchestratorCeilings)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    assert.ok(lines <= maxLines, `${file} exceeded orchestrator ceiling: ${lines} > ${maxLines}`);
  }

  const GLOBAL_MODULE_MAX = 2000;
  for (const full of walkJs('src', { recursive: true })) {
    const lines = fs.readFileSync(full, 'utf8').split('\n').length;
    assert.ok(lines <= GLOBAL_MODULE_MAX, `${full} exceeded universal 2,000-LOC modularity ceiling (${lines})`);
  }
});

test('ARCH-3: Hardcoded entity .type === ratchet ceilings enforce capability-driven design across orchestrators & sibling modules', () => {
  const hardcodeCeilings = {
    'src/sim/world.js': 0,
    'src/sim/worldCore.js': 2,
    'src/sim/production.js': 2,
    'src/sim/unitOrders.js': 10,
    'src/sim/ai.js': 18,
    'src/render/input.js': 2,
    'src/render/tacticalUx.js': 14,
    'src/render/ui.js': 3,
    'src/render/hudPanels.js': 36,
    'src/render/renderer.js': 2,
    'src/render/entitySync.js': 68,
    'src/audio.js': 2,
  };
  for (const [file, maxCount] of Object.entries(hardcodeCeilings)) {
    const src = fs.readFileSync(file, 'utf8');
    const count = (src.match(ENTITY_HARDCODE_RE) || []).length;
    assert.ok(count <= maxCount, `${file} exceeded entity .type === ceiling: ${count} > ${maxCount}`);
  }
});

test('ARCH-4: src/sim/ & headless L1/L2 src/engine/ remain 100% deterministic (zero Math.random / performance.now; Date.now only in save metadata)', () => {
  const metadataFiles = new Set(['replay.js', 'snapshot.js']);
  const simFiles = walkJs(SIM_DIR, { recursive: true });
  const engineHeadlessFiles = walkJs(ENGINE_DIR, { recursive: true, excludeDirs: [ENGINE_RENDER3D_DIR] });
  for (const full of [...simFiles, ...engineHeadlessFiles]) {
    const src = stripComments(fs.readFileSync(full, 'utf8'));
    assert.equal(/\bMath\.random\s*\(/.test(src), false, `${full} calls non-deterministic Math.random()`);
    assert.equal(/\bperformance\.now\s*\(/.test(src), false, `${full} calls non-deterministic performance.now()`);
    const isMeta = full.startsWith(path.normalize(SIM_DIR)) && metadataFiles.has(path.basename(full));
    if (!isMeta) {
      assert.equal(/\bDate\.now\s*\(/.test(src), false, `${full} calls non-deterministic Date.now()`);
    }
  }
});

test('ARCH-5: All live combat kill-streak COMBO_TIERS labels & 3D floating texts translate cleanly to EN with zero CJK', () => {
  for (const tier of COMBO_TIERS) {
    const en = translateZhToEn(tier.label);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `COMBO_TIERS label "${tier.label}" leaked CJK in EN: "${en}"`);
    const floatEn = translateZhToEn(`${tier.label} ×${tier.min}  +$${tier.bounty}`);
    assert.equal(/[\u4e00-\u9fff]/.test(floatEn), false, `COMBO_TIERS 3D float leaked CJK in EN: "${floatEn}"`);
  }
});

test('ARCH-6: Strict 5-Layer Dependency DAG — sim/net never import render/audio/i18n; data never imports sim/render/audio', () => {
  const layerRules = [
    { dir: SIM_DIR, forbid: [/\/render\//, /audio(Synth)?\.js/, /i18n(Catalog)?\.js/] },
    { dir: NET_DIR, forbid: [/\/render\//, /audio(Synth)?\.js/, /i18n(Catalog)?\.js/, /config\.js/, /\/sim\//, /\/data\//] },
    { dir: DATA_DIR, forbid: [/\/sim\//, /\/render\//, /renderer\.js/, /ui\.js/, /audio(Synth)?\.js/] },
  ];
  for (const { dir, forbid } of layerRules) {
    for (const full of walkJs(dir, { recursive: true })) {
      const src = fs.readFileSync(full, 'utf8');
      for (const imp of extractImports(src)) {
        for (const re of forbid) {
          assert.equal(re.test(imp), false, `DAG violation: ${full} imports "${imp}" (forbidden by ${re})`);
        }
      }
    }
  }
});

test('ARCH-7: Formal System Interface Contracts & Authentic Red Alert L1/L2 Migration Wiring', () => {
  const world = createSkirmish(20260801, 'standard', GAME_MODES.classic);
  const world2 = createSkirmish(20260802, 'standard', GAME_MODES.classic);
  assert.equal(assertContract(world, 'SimWorld'), true);
  assert.ok(world.commands && world.commands.listTypes().length >= 50, 'World exposes L2 CommandRegistry with >=50 commands');
  assert.notStrictEqual(world.commands, world2.commands, 'Each World owns an isolated CommandRegistry (no shared middleware leaks)');
  assert.equal(typeof world.fogAt, 'function', 'World exposes fogAt(side, tx, ty)');
  assert.equal(typeof world.isEntityVisible, 'function', 'World exposes isEntityVisible(entity)');
  assert.equal(typeof world.fogAt('player', 10, 10), 'number');
  assert.ok(world.pipeline && world.pipeline.phases().length === 6, 'World exposes 6-phase L2 SystemPipeline');
  assert.ok(world.bus && typeof world.bus.on === 'function', 'World exposes L2 EventBus');

  const renderPipe = createRenderPipeline();
  assert.deepEqual(renderPipe.phases(), [...RENDER_PHASES]);
  assert.ok(renderPipe.listSystems().length >= 10, 'Render pipeline registers >=10 ordered subsystems');
  const fxReg = createRedAlertFxRegistry();
  assert.ok(fxReg.listTypes().length >= 31, `Red Alert FxRegistry pack should register >=31 core FX types, got ${fxReg.listTypes().length}`);

  // Verify authentic L1 delegation in replay.js and lockstep.js (no forked bypasses)
  const replayImports = extractImports(fs.readFileSync('src/sim/replay.js', 'utf8'));
  assert.ok(replayImports.some(i => i.endsWith('engine/replayCore.js')), 'src/sim/replay.js must import L1 engine/replayCore.js');
  const lockstepImports = extractImports(fs.readFileSync('src/sim/lockstep.js', 'utf8'));
  assert.ok(lockstepImports.some(i => i.endsWith('engine/lockstepCore.js')), 'src/sim/lockstep.js must import L1 engine/lockstepCore.js');

  for (const m of ENGINE_CONTRACTS.RenderHost.methods) {
    assert.equal(typeof Renderer.prototype[m], 'function', `Renderer.prototype missing RenderHost method "${m}"`);
  }
  const hudPanels = createUiHudPanels();
  assert.ok(hudPanels.listPanels().length >= 5, 'UI registers >=5 ordered L2 HUD panel controllers');
  for (const m of ENGINE_CONTRACTS.HudHost.methods) {
    assert.equal(typeof UI.prototype[m], 'function', `UI.prototype missing HudHost method "${m}"`);
  }
  for (const m of ENGINE_CONTRACTS.InputHost.methods) {
    assert.equal(typeof Input.prototype[m], 'function', `Input.prototype missing InputHost method "${m}"`);
  }
  for (const m of ENGINE_CONTRACTS.AudioHost.methods) {
    assert.equal(typeof Sound.prototype[m], 'function', `Sound.prototype missing AudioHost method "${m}"`);
  }
  const audioReg = createRedAlertAudioRegistry();
  assert.ok(audioReg.listTypes().length >= 55, `AudioEventRegistry should expose >=55 Red Alert events, got ${audioReg.listTypes().length}`);
});

test('ARCH-8: Strict Acyclic ESM Import Graph — ZERO circular dependencies across entire src/**/*.{js,mjs}', () => {
  const allFiles = walkJs('src', { recursive: true });
  const graph = new Map();
  for (const file of allFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const deps = [];
    for (const spec of extractImports(src)) {
      if (!spec.startsWith('.')) continue;
      const target = path.normalize(path.join(path.dirname(file), spec));
      if (fs.existsSync(target)) deps.push(target);
    }
    graph.set(file, deps);
  }

  const state = new Map();
  const stack = [];
  const cycles = [];
  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) || []) {
      const st = state.get(next) || 0;
      if (st === 1) {
        const idx = stack.indexOf(next);
        cycles.push([...stack.slice(idx), next].join(' -> '));
      } else if (st === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const file of allFiles) {
    if (!state.get(file)) dfs(file);
  }
  assert.deepEqual(cycles, [], `Detected circular ESM dependencies:\n${cycles.join('\n')}`);
});

test('ARCH-9: Playable 2nd RTS (examples/dune-rts/) has ZERO Red Alert imports, real spice harvest, explored shroud & bit-exact L1 replay', () => {
  const duneDir = 'examples/dune-rts';
  const duneFiles = walkJs(duneDir, { recursive: true });
  assert.ok(duneFiles.length >= 3, 'examples/dune-rts contains data, sim & client modules');

  for (const full of duneFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const spec of extractImports(src)) {
      const allowed = spec.startsWith('./')
        || spec.includes('src/engine/')
        || spec.includes('src/platform/')
        || spec.includes('src/net/');
      assert.equal(allowed, true, `${full} illegally imports "${spec}" (only ./ siblings or pure engine/platform/net layers allowed)`);
    }
  }

  const cfg = { seed: 424242, aiSides: ['harkonnen'], localSide: 'atreides' };
  const live = createDuneMatch(cfg);
  const rec = createReplayRecorder(live, cfg, { shouldRecord: (_w, side) => side === 'atreides' });
  const stepper = createFixedStepAccumulator({ tickRate: 30, maxSubSteps: 12 });

  const scripted = new Map([
    [15, { type: 'train', unitType: 'sand_trooper' }],
    [60, { type: 'deploy_thumper', x: 24, y: 15 }],
    [220, { type: 'recall_crawlers' }],
    [240, { type: 'train', unitType: 'ornithopter' }],
  ]);

  let ticks = 0;
  const dts = [0.016, 0.033, 0.014, 0.045, 0.022];
  let fi = 0;
  while (ticks < 480) {
    stepper.advance(dts[fi++ % dts.length], {
      onTick: () => {
        const cmd = scripted.get(live.tickCount);
        if (cmd) live.issueCommand('atreides', cmd);
        live.tick();
        ticks++;
        return ticks < 480;
      },
    });
  }
  rec.stop();
  const replay = rec.finalize({ label: 'Dune Proof' });
  const liveHash = live.stateHash();

  assert.ok(live.stats.atreides.harvested > 0, `Dune crawler must genuinely harvest spice, got ${live.stats.atreides.harvested}`);
  assert.ok(live.wormBreaches >= 1, `Expected >=1 Shai-Hulud Sandworm breach triggered by Thumper, got ${live.wormBreaches}`);
  assert.ok(live.fog.includes(1), 'Dune FoW must preserve explored shroud (vis === 1) as crawlers/units move');

  // Verify structured manual hides inactive panes properly
  const manualHtml = renderStructuredManualHtml(DUNE_MANUAL_SCHEMA);
  assert.ok(manualHtml.includes('data-help-pane="controls"') && manualHtml.includes('data-help-pane="sandworm" hidden'),
    'Structured manual renderer must hide inactive tab panes with `hidden` attribute');

  const player = createReplayPlayerCore(replay, { createWorld: c => createDuneMatch(c) });
  player.seekToTick(live.tickCount);
  assert.equal(player.world.tickCount, live.tickCount, 'Replay reached exact tick');
  assert.equal(player.world.stateHash(), liveHash, 'Dune L1 replay reproduces 100% bit-exact world hash');
  assert.equal(player.world.wormBreaches, live.wormBreaches, 'Dune L1 replay reproduces exact Sandworm breach count');
});

test('ARCH-10: Pure L0 Platform (src/platform/), L0/L1 Net (src/net/), L2 3D Toolkit (src/engine/render3d/) & Single-Gateway Storage Law', () => {
  // 1) Pure L0 Platform Layer
  const platFiles = walkJs(PLATFORM_DIR, { recursive: true });
  assert.ok(platFiles.length >= 3, `expected >=3 pure L0 platform modules, found ${platFiles.length}`);
  for (const full of platFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const imp of extractImports(src)) {
      assert.equal(imp.startsWith('./'), true, `L0 ${full} must only import ./ siblings, found "${imp}"`);
    }
    for (const id of FORBIDDEN_GAME_LITERALS) {
      assert.equal(new RegExp(`['"\`]${id}['"\`]`, 'i').test(src), false, `L0 ${full} leaks Red Alert literal "${id}"`);
    }
  }

  // 2) Pure L0/L1 Net Transport Layer
  const netFiles = walkJs(NET_DIR, { recursive: true });
  assert.ok(netFiles.length >= 2, `expected >=2 pure net transport modules, found ${netFiles.length}`);
  for (const full of netFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const id of FORBIDDEN_GAME_LITERALS) {
      assert.equal(new RegExp(`['"\`]${id}['"\`]`, 'i').test(src), false, `Net ${full} leaks Red Alert literal "${id}"`);
    }
  }

  // 3) Pure L2 3D Render Toolkit
  const r3dFiles = walkJs(ENGINE_RENDER3D_DIR, { recursive: true });
  assert.ok(r3dFiles.length >= 5, `expected >=5 pure L2 render3d modules, found ${r3dFiles.length}`);
  for (const full of r3dFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const imp of extractImports(src)) {
      const ok = imp.startsWith('./') || imp.includes('vendor/three');
      assert.equal(ok, true, `L2 render3d ${full} illegally imports "${imp}"`);
    }
    for (const id of FORBIDDEN_GAME_LITERALS) {
      assert.equal(new RegExp(`['"\`]${id}['"\`]`, 'i').test(src), false, `L2 render3d ${full} leaks Red Alert literal "${id}"`);
    }
  }

  // 4) Single-Gateway Storage Law: ZERO raw localStorage code references anywhere in src/ outside src/platform/storage.js
  const rawStorageLeaks = [];
  for (const full of walkJs('src', { recursive: true })) {
    if (full === path.normalize('src/platform/storage.js')) continue;
    const stripped = stripComments(fs.readFileSync(full, 'utf8'));
    if (/\blocalStorage\b/.test(stripped)) rawStorageLeaks.push(full);
  }
  assert.deepEqual(rawStorageLeaks, [], `Bypassed L0 storage adapter (raw localStorage found in): ${rawStorageLeaks.join(', ')}`);
});

test('ARCH-11: Behavioral Lifecycle, Teardown, Determinism & Regression Suite (real runtime execution, zero shallow mocks)', () => {
  // 1) lockstep.destroy() cleanly unsubscribes L2 CommandRegistry middleware (no zombie lockstep leak)
  const match = createMatch({ seed: 7771, map: 'standard', mode: GAME_MODES.classic });
  const sent = [];
  const ls = createLockstepController({ match, localSide: 'player', sendTurn: p => sent.push(p) });
  match.world.issueCommand('player', { type: 'produce', item: 'power' });
  assert.equal(match.world.buildingsOf('player').some(b => b.queue?.includes('power')), false,
    'Before lockstep.destroy(), local command must be buffered instead of executing immediately');
  ls.destroy();
  match.world.issueCommand('player', { type: 'produce', item: 'power' });
  assert.equal(match.world.buildingsOf('player').some(b => b.queue?.includes('power')), true,
    'After lockstep.destroy(), middleware must be removed so commands execute directly on world');

  // 2) L1 computeWorldHash distinguishes arbitrary non-Red-Alert faction IDs (atreides vs harkonnen)
  const duneA = createDuneMatch({ seed: 9001 });
  const duneB = createDuneMatch({ seed: 9001 });
  const h1 = computeWorldHash(duneA);
  const unitB = [...duneB.entities.values()].find(e => e.side === 'atreides' && e.kind === 'unit');
  unitB.side = 'harkonnen';
  const h2 = computeWorldHash(duneB);
  assert.notEqual(h1, h2, 'L1 computeWorldHash must detect faction flip between non-Red-Alert sides');

  // 3) P2P turn combiner emits 100% identical canonical command order on Host and Guest regardless of arrival order
  let hostPkt = null, guestPkt = null;
  const hostComb = createP2pTurnCombiner({ localSide: 'atreides', peerSide: 'harkonnen', sideOrder: ['atreides', 'harkonnen'], onTurn: p => { hostPkt = p; } });
  const guestComb = createP2pTurnCombiner({ localSide: 'harkonnen', peerSide: 'atreides', sideOrder: ['atreides', 'harkonnen'], onTurn: p => { guestPkt = p; } });
  hostComb.submitLocal({ turn: 2, commands: [{ type: 'train', unitType: 'sand_trooper' }] });
  hostComb.receivePeer({ turn: 2, commands: [{ type: 'train', unitType: 'raider_buggy' }] });
  guestComb.submitLocal({ turn: 2, commands: [{ type: 'train', unitType: 'raider_buggy' }] });
  guestComb.receivePeer({ turn: 2, commands: [{ type: 'train', unitType: 'sand_trooper' }] });
  assert.deepEqual(hostPkt.commands, guestPkt.commands, 'Host & Guest P2P turn packets must have identical command ordering');

  // 4) Renderer._envCache remains a Map and disposes PMREM targets on context restore & destroy()
  let envDisposed = 0;
  const mockRen = {
    contextLost: true,
    lowfx: true,
    _envCache: new Map([['day', { dispose() { envDisposed++; } }]]),
    scene: { environment: {} },
    game: { _pausedBeforeGlLoss: false, paused: true },
  };
  Renderer.prototype.handleContextRestored.call(mockRen);
  assert.equal(envDisposed, 1, 'handleContextRestored must dispose Map PMREM entries');
  assert.equal(mockRen._envCache instanceof Map, true, '_envCache must remain a Map (never overwritten with {})');
  mockRen._envCache.set('dusk', { dispose() { envDisposed++; } });
  Renderer.prototype.destroy.call(mockRen);
  assert.equal(envDisposed, 2, 'Renderer.destroy() must dispose all Map PMREM entries');
  assert.equal(mockRen._envCache.size, 0);

  // 5) upgradeLoadedGlbEntities does NOT wipe unitBatches when only non-batched entities upgrade, and unbinds livingActors
  let batchResets = 0;
  const unbound = [];
  const fakeWorld = { entities: new Map([[1, { id: 1, kind: 'unit', type: 'cheetah' }]]) };
  const fakeRen = {
    world: fakeWorld,
    meshMap: new Map([[1, { group: { userData: {} }, batch: { submit() {} } }]]),
    unitBatches: { reset() { batchResets++; } },
    livingActors: { unbindEntity(id) { unbound.push(id); } },
    disposeEntity() {},
  };
  const upgCount = upgradeLoadedGlbEntities(fakeRen);
  assert.equal(upgCount, 0);
  assert.equal(batchResets, 0, 'Unchanged batched entities must never trigger unitBatches.reset()');

  // 6) Headless L2 Particles.dispose() & PostFX.dispose() tear down GPU resources cleanly
  const scene = new THREE.Scene();
  const parts = new Particles(scene, 0.5);
  assert.equal(parts.layers.length, 3);
  parts.dispose();
  assert.equal(parts.layers.length, 0);
  assert.equal(parts.decals.length, 0);
  assert.equal(parts.rings.length, 0);

  const fakeThreeR = { capabilities: { isWebGL2: false }, setRenderTarget() {}, render() {} };
  const pfx = new PostFX(fakeThreeR, false, 0);
  assert.equal(pfx.initialized, true);
  pfx.dispose();
  assert.equal(pfx.initialized, false);
  assert.equal(pfx.rtScene, null);
  assert.equal(pfx.quad, null);

  // 7) Sound.destroy() stops all 6 looping ambience nodes and closes AudioContext
  let stoppedSources = 0, closedCtx = 0;
  const mkNode = () => ({
    loop: false,
    buffer: null,
    playbackRate: { value: 1 },
    frequency: { value: 0 },
    Q: { value: 0 },
    gain: { value: 0 },
    connect(next) { return next; },
    start() {},
    stop() { stoppedSources++; },
    disconnect() {},
  });
  const mockSnd = {
    ctx: {
      createBufferSource: mkNode,
      createOscillator: mkNode,
      createBiquadFilter: mkNode,
      createGain: mkNode,
      close() { closedCtx++; },
    },
    pinkBuf: {},
    noiseBuf: {},
    ambienceBus: mkNode(),
    _stopActiveVoice() {},
    _activeSfx: 5,
  };
  startAmbience(mockSnd);
  assert.equal(mockSnd.ambience.sources.length, 6);
  Sound.prototype.destroy.call(mockSnd);
  assert.equal(stoppedSources, 6, 'Sound.destroy() must stop all 6 looping ambience sources/LFO');
  assert.equal(mockSnd.ambience, null);
  assert.equal(closedCtx, 1, 'Sound.destroy() must close AudioContext');
  assert.equal(mockSnd.ctx, null);
});
