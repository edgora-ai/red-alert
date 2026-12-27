// Automated Architecture Guardrail Suite (Enforces 4-Layer Commercial RTS Engine Boundaries)
// Prevents regression back into god-file accretion, layer DAG violations, or Red Alert leakage into L1/L2 `src/engine/`.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COMBO_TIERS } from '../src/sim/rewards.js';
import { translateZhToEn } from '../src/i18nCatalog.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { assertContract, ENGINE_CONTRACTS } from '../src/engine/contracts.js';
import { createRenderPipeline, RENDER_PHASES } from '../src/render/renderPipeline.js';
import { createUiHudPanels } from '../src/render/hudPanels.js';
import { createRedAlertAudioRegistry } from '../src/data/audioEventRules.js';
import { Renderer } from '../src/render/renderer.js';
import { UI } from '../src/render/ui.js';
import { Input } from '../src/render/input.js';
import { Sound } from '../src/audio.js';
import { createFixedStepAccumulator, createReplayRecorder, createReplayPlayerCore } from '../src/engine/simCore.js';
import { createDuneMatch } from '../examples/dune-rts/duneSim.js';

const ENGINE_DIR = 'src/engine';
const SIM_DIR = 'src/sim';
const DATA_DIR = 'src/data';
const RENDER_DIR = 'src/render';
const NET_DIR = 'src/net';

// Red Alert game-specific entity/faction identifiers strictly forbidden inside game-agnostic `src/engine/`
const FORBIDDEN_GAME_LITERALS = [
  'cheetah', 'tyrant', 'prism', 'mirage', 'kirov', 'apoc', 'vanguard', 'volkov',
  'bunker_civ', 'fuel_depot', 'harvester', 'engineer', 'prism_tower', 'tesla_trooper',
  'terror_drone', 'longsword', 'mlrs', 'gunship', 'carrier', 'flamer', 'hovercraft',
  'refinery', 'barracks', 'npower', 'bridge_hut', 'derrick', 'uplink',
];

const ENTITY_HARDCODE_RE = /\.type\s*[!=]==?\s*['"](harvester|yard|refinery|barracks|factory|radar|engineer|mcv|bunker_civ|derrick|uplink|hospital|bridge_hut|fuel_depot|laser|prism_tower|tesla|vanguard|volkov|tesla_trooper|terror_drone|flamer|hovercraft|kirov|carrier|gunship|titan|apoc|sniper|mirage|mlrs|longsword|repair|npower|power|sam|railgun|falcon|outpost)['"]/gi;

test('ARCH-1: L1/L2 src/engine/ has ZERO Red Alert entity literals & ZERO upward/sim imports into sim/data/config/i18n/render/audio', () => {
  const engineFiles = fs.readdirSync(ENGINE_DIR).filter(f => f.endsWith('.js'));
  assert.ok(engineFiles.length >= 21, `expected >=21 pure core engine modules, found ${engineFiles.length}`);

  for (const file of engineFiles) {
    const full = path.join(ENGINE_DIR, file);
    const src = fs.readFileSync(full, 'utf8');

    const badImports = [
      /from\s+['"][^'"]*\/sim\//,
      /from\s+['"][^'"]*\/data\//,
      /from\s+['"][^'"]*config\.js['"]/,
      /from\s+['"][^'"]*i18n(Catalog)?\.js['"]/,
      /from\s+['"][^'"]*\/render\//,
      /from\s+['"][^'"]*audio(Synth)?\.js['"]/,
    ];
    for (const re of badImports) {
      assert.equal(re.test(src), false, `${full} violates downward DAG rule (${re})`);
    }

    for (const id of FORBIDDEN_GAME_LITERALS) {
      const litRe = new RegExp(`['"\`]${id}['"\`]`, 'i');
      assert.equal(litRe.test(src), false, `${full} contains forbidden Red Alert literal "${id}"`);
    }
  }
});

test('ARCH-2: Strict orchestrator & universal 2,000-LOC modularity ceiling across 100% of src/**/*.js', () => {
  const orchestratorCeilings = {
    'src/main.js': 1000,               // shrunk from 2,115 -> 910 (-57.0%)
    'src/render/renderer.js': 1450,    // shrunk from 10,683 -> ~1,278 (-88.0%)
    'src/render/entitySync.js': 1450,  // shrunk from 1,940 -> 1,349 (-30.5%)
    'src/render/ui.js': 700,           // shrunk from 5,591 -> ~637 (-88.6%)
    'src/sim/worldCore.js': 1100,      // shrunk from 3,504 -> ~966 (-72.4%)
    'src/sim/world.js': 40,            // pure facade barrel re-exporting World + mapGen
    'src/audio.js': 1100,              // shrunk from 2,545 -> 971 (-61.8%)
    'src/render/input.js': 1350,       // shrunk from 2,479 -> ~1,242 (-49.9%)
    'src/render/tacticalUx.js': 860,   // shrunk from 958 -> ~830 (-13.4%)
    'src/sim/ai.js': 1520,
  };
  for (const [file, maxLines] of Object.entries(orchestratorCeilings)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    assert.ok(lines <= maxLines, `${file} exceeded orchestrator ceiling: ${lines} > ${maxLines}`);
  }

  // Universal modularity law: NO module ANYWHERE under src/**/*.js may exceed 2,000 lines
  const GLOBAL_MODULE_MAX = 2000;
  function walkSrc(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkSrc(full);
      else if (entry.name.endsWith('.js')) {
        const lines = fs.readFileSync(full, 'utf8').split('\n').length;
        assert.ok(lines <= GLOBAL_MODULE_MAX, `${full} exceeded universal 2,000-LOC modularity ceiling (${lines})`);
      }
    }
  }
  walkSrc('src');
});

test('ARCH-3: Hardcoded entity .type === ratchet ceilings enforce capability-driven design across orchestrators & sibling modules', () => {
  const hardcodeCeilings = {
    'src/sim/world.js': 0,           // thin facade barrel
    'src/sim/worldCore.js': 2,       // reduced from 48+ -> 0
    'src/sim/production.js': 2,      // extracted sibling ratchet (currently 0)
    'src/sim/unitOrders.js': 10,     // extracted sibling ratchet (currently 7)
    'src/sim/ai.js': 18,             // reduced from 50+ -> 15
    'src/render/input.js': 2,        // reduced from 24+ -> 0
    'src/render/tacticalUx.js': 14,  // reduced from 25+ -> 11
    'src/render/ui.js': 3,           // reduced from 65+ -> 1
    'src/render/hudPanels.js': 36,   // extracted sibling ratchet (currently 32)
    'src/render/renderer.js': 2,     // reduced from 90+ -> 0
    'src/render/entitySync.js': 68,  // extracted sibling ratchet (currently 63)
    'src/audio.js': 2,               // currently 0
  };
  for (const [file, maxCount] of Object.entries(hardcodeCeilings)) {
    const src = fs.readFileSync(file, 'utf8');
    const count = (src.match(ENTITY_HARDCODE_RE) || []).length;
    assert.ok(count <= maxCount, `${file} exceeded entity .type === ceiling: ${count} > ${maxCount}`);
  }
});

test('ARCH-4: src/sim/ & src/engine/ remain 100% deterministic (zero Math.random / performance.now; Date.now only in save metadata)', () => {
  const metadataFiles = new Set(['replay.js', 'snapshot.js']);
  for (const dir of [SIM_DIR, ENGINE_DIR]) {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
    for (const file of files) {
      const full = path.join(dir, file);
      const src = fs.readFileSync(full, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      assert.equal(/\bMath\.random\s*\(/.test(src), false, `${full} calls non-deterministic Math.random()`);
      assert.equal(/\bperformance\.now\s*\(/.test(src), false, `${full} calls non-deterministic performance.now()`);
      if (!(dir === SIM_DIR && metadataFiles.has(file))) {
        assert.equal(/\bDate\.now\s*\(/.test(src), false, `${full} calls non-deterministic Date.now()`);
      }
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

test('ARCH-6: 4-Layer Dependency DAG — sim/net never import render/audio/i18n; data never imports renderer/ui/audio', () => {
  const layerRules = [
    { dir: SIM_DIR, forbid: [/\/render\//, /audio(Synth)?\.js/, /i18n(Catalog)?\.js/] },
    { dir: NET_DIR, forbid: [/\/render\//, /audio(Synth)?\.js/] },
    { dir: DATA_DIR, forbid: [/renderer\.js/, /ui\.js/, /audio(Synth)?\.js/] },
  ];
  for (const { dir, forbid } of layerRules) {
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
      const full = path.join(dir, file);
      const src = fs.readFileSync(full, 'utf8');
      const imps = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
      for (const imp of imps) {
        for (const re of forbid) {
          assert.equal(re.test(imp), false, `DAG violation: ${full} imports "${imp}" (forbidden by ${re})`);
        }
      }
    }
  }
});

test('ARCH-7: Formal System Interface Contracts — World, Renderer, UI, Input & Sound satisfy L2 engine contracts & per-world isolation', () => {
  // 1) SimWorld instance contract + per-world CommandRegistry isolation + fogAt + SystemPipeline + EventBus
  const world = createSkirmish(20260801, 'standard', GAME_MODES.classic);
  const world2 = createSkirmish(20260802, 'standard', GAME_MODES.classic);
  assert.equal(assertContract(world, 'SimWorld'), true);
  assert.ok(world.commands && world.commands.listTypes().length >= 50, 'World exposes L2 CommandRegistry with >=50 commands');
  assert.notStrictEqual(world.commands, world2.commands, 'Each World owns an isolated CommandRegistry (no shared middleware leaks)');
  assert.equal(typeof world.fogAt, 'function', 'World exposes fogAt(side, tx, ty) for fog-safe overlay queries');
  assert.equal(typeof world.fogAt('player', 10, 10), 'number');
  assert.ok(world.pipeline && world.pipeline.phases().length === 6, 'World exposes 6-phase L2 SystemPipeline');
  assert.ok(world.bus && typeof world.bus.on === 'function', 'World exposes L2 EventBus');

  // 2) Render pipeline + RenderHost prototype methods (including destroy)
  const renderPipe = createRenderPipeline();
  assert.deepEqual(renderPipe.phases(), [...RENDER_PHASES]);
  assert.ok(renderPipe.listSystems().length >= 10, 'Render pipeline registers >=10 ordered subsystems');
  for (const m of ENGINE_CONTRACTS.RenderHost.methods) {
    assert.equal(typeof Renderer.prototype[m], 'function', `Renderer.prototype missing RenderHost method "${m}"`);
  }

  // 3) HUD Panel Registry + HudHost prototype methods (including destroy)
  const hudPanels = createUiHudPanels();
  assert.ok(hudPanels.listPanels().length >= 5, 'UI registers >=5 ordered L2 HUD panel controllers');
  for (const m of ENGINE_CONTRACTS.HudHost.methods) {
    assert.equal(typeof UI.prototype[m], 'function', `UI.prototype missing HudHost method "${m}"`);
  }

  // 4) InputHost prototype methods (including destroy)
  for (const m of ENGINE_CONTRACTS.InputHost.methods) {
    assert.equal(typeof Input.prototype[m], 'function', `Input.prototype missing InputHost method "${m}"`);
  }

  // 5) AudioHost prototype methods (including destroy) + L2 AudioEventRegistry pack
  for (const m of ENGINE_CONTRACTS.AudioHost.methods) {
    assert.equal(typeof Sound.prototype[m], 'function', `Sound.prototype missing AudioHost method "${m}"`);
  }
  const audioReg = createRedAlertAudioRegistry();
  assert.ok(audioReg.listTypes().length >= 55, `AudioEventRegistry should expose >=55 Red Alert events, got ${audioReg.listTypes().length}`);
});

test('ARCH-8: Strict Acyclic ESM Import Graph — ZERO circular dependencies across entire src/**/*.js', () => {
  const allFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) allFiles.push(path.normalize(full));
    }
  }
  walk('src');

  const graph = new Map();
  const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const file of allFiles) {
    const src = fs.readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const deps = [];
    for (const m of src.matchAll(impRe)) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const target = path.normalize(path.join(path.dirname(file), spec));
      if (fs.existsSync(target)) deps.push(target);
    }
    graph.set(file, deps);
  }

  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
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

test('ARCH-9: Playable 2nd RTS (examples/dune-rts/) has ZERO Red Alert imports & proves bit-exact L1/L2 replay + Sandworm gameplay', () => {
  const duneDir = 'examples/dune-rts';
  const duneFiles = fs.readdirSync(duneDir).filter(f => f.endsWith('.js'));
  assert.ok(duneFiles.length >= 3, 'examples/dune-rts contains data, sim & client modules');

  // 1) Static zero-Red-Alert import proof
  const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const file of duneFiles) {
    const full = path.join(duneDir, file);
    const src = fs.readFileSync(full, 'utf8');
    for (const m of src.matchAll(impRe)) {
      const spec = m[1];
      const allowed = spec.startsWith('./') || spec.endsWith('src/engine/simCore.js');
      assert.equal(allowed, true, `${full} illegally imports "${spec}" (only ./ siblings or src/engine/simCore.js allowed)`);
    }
  }

  // 2) Live deterministic match + Thumper -> Sandworm breach + L1 Replay bit-exact hash parity
  const cfg = { seed: 424242, aiSides: ['harkonnen'], localSide: 'atreides' };
  const live = createDuneMatch(cfg);
  const rec = createReplayRecorder(live, cfg, { shouldRecord: (_w, side) => side === 'atreides' });
  const stepper = createFixedStepAccumulator({ tickRate: 30, maxSubSteps: 12 });

  // Issue deterministic Atreides orders at fixed ticks (train, advance, deploy thumper to trigger Sandworm)
  const scripted = new Map([
    [15, { type: 'train', unitType: 'sand_trooper' }],
    [60, { type: 'deploy_thumper', x: 24, y: 15 }],
    [90, { type: 'recall_crawlers' }],
    [150, { type: 'train', unitType: 'ornithopter' }],
  ]);

  let ticks = 0;
  // Simulate variable frame delta times (14ms..45ms jitter) through L1 FixedStepAccumulator
  const dts = [0.016, 0.033, 0.014, 0.045, 0.022];
  let fi = 0;
  while (ticks < 420) {
    stepper.advance(dts[fi++ % dts.length], {
      onTick: () => {
        const cmd = scripted.get(live.tickCount);
        if (cmd) live.issueCommand('atreides', cmd);
        live.tick();
        ticks++;
        return ticks < 420;
      },
    });
  }
  rec.stop();
  const replay = rec.finalize({ label: 'Dune Proof' });
  const liveHash = live.stateHash();

  assert.ok(live.stats.atreides.harvested > 0 || live.credits.atreides !== 450, 'Dune spice economy is active');
  assert.ok(live.wormBreaches >= 1, `Expected >=1 Shai-Hulud Sandworm breach triggered by Thumper, got ${live.wormBreaches}`);

  // Replay from scratch with L1 createReplayPlayerCore and verify bit-exact stateHash!
  const player = createReplayPlayerCore(replay, { createWorld: c => createDuneMatch(c) });
  player.seekToTick(live.tickCount);
  assert.equal(player.world.tickCount, live.tickCount, 'Replay reached exact tick');
  assert.equal(player.world.stateHash(), liveHash, 'Dune L1 replay reproduces 100% bit-exact world hash');
  assert.equal(player.world.wormBreaches, live.wormBreaches, 'Dune L1 replay reproduces exact Sandworm breach count');
});
