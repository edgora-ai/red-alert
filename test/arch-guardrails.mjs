// Automated Architecture Guardrail Suite (Enforces 5-Layer Commercial RTS Engine Boundaries & Lifecycle Contracts)
// Prevents regression back into god-file accretion, layer DAG violations, Red Alert leakage, or GPU/Audio teardown leaks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.min.js';
import { COMBO_TIERS } from '../src/sim/rewards.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { createSkirmish } from '../src/sim/world.js';
import { createMatch } from '../src/sim/match.js';
import { createLockstepController } from '../src/sim/lockstep.js';
import { GAME_MODES } from '../src/config.js';
import { assertContract, ENGINE_CONTRACTS } from '../src/engine/contracts.js';
import { createRenderPipeline, RENDER_PHASES } from '../src/render/renderPipeline.js';
import { createRedAlertFxRegistry } from '../src/render/fxRedAlertPack.js';
import { createUiHudPanels } from '../src/ui/hudPanels.js';
import { createRedAlertAudioRegistry } from '../src/data/audioEventRules.js';
import { Renderer } from '../src/render/renderer.js';
import { upgradeLoadedGlbEntities, flashEntity, disposeEntity } from '../src/render/entitySync.js';
import { UI } from '../src/ui/ui.js';
import { Input } from '../src/input/input.js';
import { Sound } from '../src/audio/audio.js';
import { startAmbience, step16 } from '../src/audio/audioSynth.js';
import { applyTeamPaint } from '../src/render/assetLoader.js';
import { resolveRedAlertFogGrid } from '../src/render/terrain.js';
import { isEntityVisible, pickGroupVoiceClass } from '../src/data/entityTraits.js';
import { PostFX } from '../src/engine/render3d/postfx.js';
import { Particles } from '../src/engine/render3d/particles.js';
import { RtsCameraController } from '../src/engine/render3d/rtsCamera.js';
import { GltfAssetCache } from '../src/engine/render3d/gltfAssetCache.js';
import { createWorldFog, updateWorldFog, applyWorldFog, disposeWorldFog } from '../src/engine/render3d/worldFogShader.js';
import {
  hash2,
  fbm,
  tileNoise,
  blurScalarField,
  sampleBilinearField,
  sampleHeightGrid,
  buildNormalTextureFromHeight,
} from '../src/engine/render3d/terrainHeightfield.js';
import { disposeObject3D, createDisposableBag } from '../src/engine/render3d/sceneDisposal.js';
import { InstancedModelBatch, InstancedModelBatcher } from '../src/engine/render3d/instancedBatcher.js';
import { InstancedHealthBarBatch } from '../src/engine/render3d/healthBarBatch.js';
import { optimizeStaticMeshes } from '../src/engine/render3d/meshOptimizer.js';
import { buildUnitModel, buildBuildingModel } from '../src/render/models.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { DebrisSystem } from '../src/render/combatImpactVfx.js';
import { ShellCasingSystem, WaterRippleSystem } from '../src/render/livingWorld.js';
import { WreckManager } from '../src/render/destructionSystem.js';
import { flushHeadlightBatch, disposeHeadlightBatch } from '../src/render/entityLifecycle.js';
import { syncEntityHud } from '../src/render/entityHud.js';
import { makeTree2 } from '../src/render/models.js';
import {
  paintTileRunLayer,
  projectClientToWorld,
  drawViewportQuad,
  drawFocusPings,
  drawMinimapBlips,
  createMinimapCore,
} from '../src/engine/minimapCore.js';
import {
  createControlGroupManager,
  pickEntityAtPoint,
  selectEntitiesInMarquee,
  computeCentroid,
  computeCameraPanWorldDelta,
} from '../src/engine/rtsSelectionInput.js';
import { disposeRendererAuxiliaryResources } from '../src/render/tacticalHelpers.js';
import { UNITS as CATALOG_UNITS } from '../src/data/unitCatalog.js';
import { BUILDINGS as CATALOG_BUILDINGS } from '../src/data/buildingCatalog.js';
import { GAME_MODES as CATALOG_MODES } from '../src/data/modeCatalog.js';
import { createP2pTurnCombiner } from '../src/net/p2pClient.js';
import {
  computeWorldHash,
  findPath,
  createEventBus,
  createFixedStepAccumulator,
  createLockstepCore,
  createReplayRecorder,
  createReplayPlayerCore,
  renderStructuredManualHtml,
  makeAcousticIR,
  computeSpatialMix,
  createAudioBusGraph,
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
  assert.ok(engineFiles.length >= 35, `expected >=35 pure core engine + render3d modules, found ${engineFiles.length}`);

  const badImports = [
    /\/sim\//,
    /\/data\//,
    /\/app\//,
    /\/net\//,
    /\/render\//,
    /\/ui\//,
    /\/input\//,
    /\/audio\//,
    /\/i18n\//,
    /(?:^|\/)main\.js$/,
    /(?:^|\/)platformSettings\.js$/,
    /(?:^|\/)config\.js$/,
    /(?:^|\/)i18n(Catalog)?\.js$/,
    /(?:^|\/)audio(Synth)?\.js$/,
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
    'src/render/entitySync.js': 940,
    'src/render/entityLifecycle.js': 580,
    'src/render/unitBatches.js': 80,
    'src/render/fxSync.js': 450,
    'src/render/fxPowersAndSupers.js': 600,
    'src/render/fxHeroAndSupport.js': 760,
    'src/ui/ui.js': 700,
    'src/sim/worldCore.js': 1100,
    'src/sim/world.js': 40,
    'src/sim/unitOrders.js': 900,
    'src/sim/unitMotion.js': 520,
    'src/sim/lockstep.js': 90,
    'src/audio/audio.js': 1100,
    'src/input/input.js': 1350,
    'src/sim/tacticalUx.js': 860,
    'src/meta/progression.js': 660,
    'src/data/platformSettings.js': 80,
    'src/sim/ai.js': 860,
    'src/ui/hudBindings.js': 980,
    'src/ui/hudPanels.js': 750,
    'src/config.js': 60,
    'src/render/tacticalHelpers.js': 860,
    'src/render/weaponVfx.js': 900,
    'src/render/worldScenery.js': 960,
    'src/ui/minimap.js': 980,
    'src/render/terrain.js': 920,
    'src/app/arenaController.js': 980,
    'src/app/arenaBroadcastCam.js': 260,
    'src/app/arenaHudRenderer.js': 520,
    'src/app/mobileShell.js': 1730,
    'src/sim/agentProtocol.js': 1400,
    'src/render/equipmentModels.js': 1850,
    'src/render/scenicWorld.js': 1350,
    'src/ui/hudSelectors.js': 1200,
    'src/ui/scoreboard.js': 1100,
    'src/ui/audienceOverlay.js': 850,
    'src/ui/anchorStudio.js': 750,
  };
  for (const [file, maxLines] of Object.entries(orchestratorCeilings)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    assert.ok(lines <= maxLines, `${file} exceeded orchestrator ceiling: ${lines} > ${maxLines}`);
  }

  const GLOBAL_MODULE_MAX = 2000;
  for (const full of walkJs('src', { recursive: true, excludeDirs: ['src/tests'] })) {
    const lines = fs.readFileSync(full, 'utf8').split('\n').length;
    assert.ok(lines <= GLOBAL_MODULE_MAX, `${full} exceeded universal 2,000-LOC modularity ceiling (${lines})`);
  }
});

test('ARCH-3: Hardcoded entity .type === ratchet ceilings enforce capability-driven design across orchestrators & sibling modules', () => {
  const hardcodeCeilings = {
    'src/sim/world.js': 0,
    'src/sim/worldCore.js': 0,
    'src/sim/production.js': 0,
    'src/sim/unitOrders.js': 10,
    'src/sim/unitMotion.js': 0,
    'src/sim/ai.js': 6,
    'src/sim/aiTactics.js': 9,
    'src/sim/aiTacticalScorers.js': 6,
    'src/input/input.js': 0,
    'src/sim/tacticalUx.js': 14,
    'src/ui/ui.js': 1,
    'src/ui/hudPanels.js': 24,
    'src/ui/hudDockPanels.js': 12,
    'src/ui/hudTelemetryPanels.js': 0,
    'src/render/renderer.js': 0,
    'src/render/entitySync.js': 48,
    'src/render/entityLifecycle.js': 24,
    'src/audio/audio.js': 0,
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

test('ARCH-6: Strict 5-Layer & L4 Domain Directory DAG — zero root sprawl, transitively Three.js-free UI/Input/App/Sim/Net/Data/Audio/i18n', () => {
  const layerRules = [
    { dir: SIM_DIR, forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/audio\//, /\/i18n\//, /\/app\//, /(?:^|\/)main\.js$/, /(?:^|\/)audio(Synth)?\.js$/, /(?:^|\/)(voice|sfx)Catalog\.js$/, /(?:^|\/)i18n(Catalog)?\.js$/] },
    { dir: NET_DIR, forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/audio\//, /\/i18n\//, /\/app\//, /(?:^|\/)main\.js$/, /(?:^|\/)audio(Synth)?\.js$/, /(?:^|\/)i18n(Catalog)?\.js$/, /(?:^|\/)config\.js$/, /\/sim\//, /\/data\//] },
    { dir: DATA_DIR, forbid: [/\/sim\//, /\/meta\//, /\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/audio\//, /\/app\//, /\/i18n\//, /(?:^|\/)main\.js$/, /(?:^|\/)renderer\.js$/, /(?:^|\/)ui\.js$/, /(?:^|\/)audio(Synth)?\.js$/] },
    { dir: 'src/meta', forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/audio\//, /\/app\//, /\/i18n\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/ui', forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/audio\//, /\/app\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/input', forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/audio\//, /\/ui\//, /\/app\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/app', forbid: [/\/render\//, /\/render3d\//, /vendor\/three/, /\/audio\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/render', forbid: [/\/input\//, /\/audio\//, /\/ui\//, /\/app\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/audio', forbid: [/\/sim\//, /\/meta\//, /\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/i18n\//, /\/app\//, /(?:^|\/)main\.js$/] },
    { dir: 'src/i18n', forbid: [/\/sim\//, /\/meta\//, /\/render\//, /\/render3d\//, /vendor\/three/, /\/ui\//, /\/input\//, /\/audio\//, /\/app\//, /(?:^|\/)main\.js$/] },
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
  // Enforce TRANSITIVE Three.js isolation across all non-3D domains (zero indirect vendor/three pull-in)
  const non3dDirs = [PLATFORM_DIR, NET_DIR, SIM_DIR, DATA_DIR, 'src/meta', 'src/ui', 'src/input', 'src/app', 'src/audio', 'src/i18n'];
  const importCache = new Map();
  const depsOf = (file) => {
    if (!importCache.has(file)) {
      const specs = extractImports(fs.readFileSync(file, 'utf8'));
      importCache.set(file, specs.filter(s => s.startsWith('.')).map(s => path.normalize(path.join(path.dirname(file), s))));
    }
    return importCache.get(file);
  };
  for (const dir of non3dDirs) {
    for (const root of walkJs(dir, { recursive: true })) {
      const seen = new Set();
      const stack = [[root, [root]]];
      while (stack.length) {
        const [cur, chain] = stack.pop();
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const dep of depsOf(cur)) {
          if (dep.includes('vendor/three')) {
            assert.fail(`Transitive Three.js leak from ${dir}: ${[...chain, dep].join(' -> ')}`);
          }
          if (fs.existsSync(dep) && !seen.has(dep)) stack.push([dep, [...chain, dep]]);
        }
      }
    }
  }
  // Enforce zero unbucketed root files under src/: only main.js and config.js
  const rootFiles = fs.readdirSync('src', { withFileTypes: true })
    .filter(e => e.isFile() && (e.name.endsWith('.js') || e.name.endsWith('.mjs')))
    .map(e => e.name)
    .sort();
  assert.deepEqual(rootFiles, ['config.js', 'main.js'], `Root src/ must contain only main.js & config.js (found: ${rootFiles.join(', ')})`);
});

test('ARCH-7: Formal System Interface Contracts & Authentic Red Alert L1/L2 Migration Wiring', () => {
  const world = createSkirmish(20260801, 'standard', GAME_MODES.classic);
  const world2 = createSkirmish(20260802, 'standard', GAME_MODES.classic);
  assert.equal(assertContract(world, 'SimWorld'), true);
  assert.ok(world.commands && world.commands.listTypes().length >= 50, 'World exposes L2 CommandRegistry with >=50 commands');
  assert.notStrictEqual(world.commands, world2.commands, 'Each World owns an isolated CommandRegistry (no shared middleware leaks)');
  assert.equal(typeof world.fogAt, 'function', 'World exposes fogAt(side, tx, ty)');
  assert.equal(typeof world.isEntityVisible, 'function', 'World exposes isEntityVisible(entity)');
  assert.equal(typeof world.getObserverVisionGrid, 'function', 'World exposes unified getObserverVisionGrid(side)');
  assert.ok(world.getObserverVisionGrid('player') instanceof Uint8Array, 'getObserverVisionGrid returns Uint8Array');
  assert.equal(typeof world.fogAt('player', 10, 10), 'number');
  assert.ok(world.pipeline && world.pipeline.phases().length === 6, 'World exposes 6-phase L2 SystemPipeline');
  assert.ok(world.bus && typeof world.bus.on === 'function', 'World exposes L2 EventBus');
  assert.ok(world.queries && typeof world.queries.isEntityVisible === 'function' && typeof world.queries.isTileVisible === 'function', 'World exposes read-only world.queries facade');

  const renderPipe = createRenderPipeline();
  assert.deepEqual(renderPipe.phases(), [...RENDER_PHASES]);
  assert.ok(renderPipe.listSystems().length >= 10, 'Render pipeline registers >=10 ordered subsystems');
  const fxReg = createRedAlertFxRegistry();
  assert.ok(fxReg.listTypes().length >= 31, `Red Alert FxRegistry pack should register >=31 core FX types, got ${fxReg.listTypes().length}`);

  // Verify authentic L1/L2 delegation across sim, render & audio (no forked bypasses)
  const replayImports = extractImports(fs.readFileSync('src/sim/replay.js', 'utf8'));
  assert.ok(replayImports.some(i => i.endsWith('engine/replayCore.js')), 'src/sim/replay.js must import L1 engine/replayCore.js');
  const lockstepImports = extractImports(fs.readFileSync('src/sim/lockstep.js', 'utf8'));
  assert.ok(lockstepImports.some(i => i.endsWith('engine/lockstepCore.js')), 'src/sim/lockstep.js must import L1 engine/lockstepCore.js');
  const rendererImports = extractImports(fs.readFileSync('src/render/renderer.js', 'utf8'));
  assert.ok(rendererImports.some(i => i.endsWith('engine/render3d/rtsCamera.js')), 'src/render/renderer.js must delegate camera to L2 rtsCamera.js');
  const loaderImports = extractImports(fs.readFileSync('src/render/assetLoader.js', 'utf8'));
  assert.ok(loaderImports.some(i => i.endsWith('engine/render3d/gltfAssetCache.js')), 'src/render/assetLoader.js must delegate GLB caching to L2 gltfAssetCache.js');
  const terrainImports = extractImports(fs.readFileSync('src/render/terrain.js', 'utf8'));
  assert.ok(terrainImports.some(i => i.endsWith('engine/render3d/worldFogShader.js')), 'src/render/terrain.js must delegate FoW shader to L2 worldFogShader.js');
  const terrainFieldImports = extractImports(fs.readFileSync('src/render/terrainField.js', 'utf8'));
  assert.ok(terrainFieldImports.some(i => i.endsWith('engine/render3d/terrainHeightfield.js')), 'src/render/terrainField.js must delegate terrain math/normal synthesis to L2 terrainHeightfield.js');
  const biomeImports = extractImports(fs.readFileSync('src/render/biomePalettes.js', 'utf8'));
  assert.ok(biomeImports.some(i => i.endsWith('engine/render3d/terrainHeightfield.js')), 'src/render/biomePalettes.js must delegate noise math to L2 terrainHeightfield.js');
  const batchImports = extractImports(fs.readFileSync('src/render/unitBatches.js', 'utf8'));
  assert.ok(batchImports.some(i => i.endsWith('engine/render3d/instancedBatcher.js')), 'src/render/unitBatches.js must delegate instanced batching to L2 instancedBatcher.js');
  const lifecycleImports = extractImports(fs.readFileSync('src/render/entityLifecycle.js', 'utf8'));
  assert.ok(lifecycleImports.some(i => i.endsWith('engine/render3d/sceneDisposal.js')), 'src/render/entityLifecycle.js must delegate 3D disposal to L2 sceneDisposal.js');
  assert.ok(lifecycleImports.some(i => i.endsWith('engine/render3d/gltfAssetCache.js')), 'src/render/entityLifecycle.js must use L2 cloneInstanceMaterial for safe hit-flash cloning');
  const duneRenderSrc = fs.readFileSync('examples/dune-rts/duneRenderer3d.js', 'utf8');
  const duneRenderImports = extractImports(duneRenderSrc);
  assert.ok(
    duneRenderImports.some(i => i.endsWith('engine/render3d/index.js') || i.endsWith('engine/render3d/sceneDisposal.js'))
    && /\bdisposeObject3D\s*\(/.test(duneRenderSrc),
    'examples/dune-rts/duneRenderer3d.js must delegate 3D disposal to L2 disposeObject3D',
  );
  assert.ok(
    /\bInstancedModelBatcher\b/.test(duneRenderSrc),
    'examples/dune-rts/duneRenderer3d.js must render units via L2 InstancedModelBatcher (dual-game proof)',
  );
  const minimapImports = extractImports(fs.readFileSync('src/ui/minimap.js', 'utf8'));
  assert.ok(minimapImports.some(i => i.endsWith('engine/minimapCore.js')), 'src/ui/minimap.js must delegate to L2 minimapCore.js');
  const inputImports = extractImports(fs.readFileSync('src/input/input.js', 'utf8'));
  assert.ok(inputImports.some(i => i.endsWith('engine/rtsSelectionInput.js')), 'src/input/input.js must delegate to L2 rtsSelectionInput.js');
  const selImports = extractImports(fs.readFileSync('src/input/selectionShortcuts.js', 'utf8'));
  assert.ok(selImports.some(i => i.endsWith('engine/rtsSelectionInput.js')), 'src/input/selectionShortcuts.js must delegate control groups to L2 rtsSelectionInput.js');
  const duneClientSrc = fs.readFileSync('examples/dune-rts/duneClient.js', 'utf8');
  assert.ok(
    /\bcreateMinimapCore\b/.test(duneClientSrc)
    && /\bcreateControlGroupManager\b/.test(duneClientSrc)
    && /\bpickEntityAtPoint\b/.test(duneClientSrc)
    && /\bselectEntitiesInMarquee\b/.test(duneClientSrc),
    'examples/dune-rts/duneClient.js must reuse L2 minimapCore & rtsSelectionInput',
  );
  const audioImports = extractImports(fs.readFileSync('src/audio/audio.js', 'utf8'));
  assert.ok(audioImports.some(i => i.endsWith('engine/audioMixer.js')), 'src/audio/audio.js must delegate bus graph & spatial DSP to L2 audioMixer.js');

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

test('ARCH-8: Strict Acyclic ESM Import Graph (File-Level & Directory-Level) — ZERO circular dependencies across entire src/**/*.{js,mjs}', () => {
  const allFiles = walkJs('src', { recursive: true, excludeDirs: ['src/tests'] });
  const graph = new Map();
  const dirGraph = new Map();
  const domainOf = (f) => {
    const segs = path.normalize(f).split(path.sep);
    if (segs.length === 2 && segs[1] === 'config.js') return 'src/data';
    if (segs.length === 2 && segs[1] === 'main.js') return 'src/app';
    return segs.slice(0, 2).join('/');
  };
  for (const file of allFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const deps = [];
    const fromDom = domainOf(file);
    if (!dirGraph.has(fromDom)) dirGraph.set(fromDom, new Set());
    for (const spec of extractImports(src)) {
      if (!spec.startsWith('.')) continue;
      const target = path.normalize(path.join(path.dirname(file), spec));
      assert.equal(fs.existsSync(target), true, `Broken relative ESM import in ${file}: "${spec}" -> ${target} does not exist`);
      deps.push(target);
      if (target.startsWith('src' + path.sep)) {
        const toDom = domainOf(target);
        if (toDom !== fromDom) dirGraph.get(fromDom).add(toDom);
      }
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

  // Enforce strict directory-level acyclicity across all src/ domains!
  const dState = new Map();
  const dStack = [];
  const dirCycles = [];
  function dfsDir(dom) {
    dState.set(dom, 1);
    dStack.push(dom);
    for (const next of dirGraph.get(dom) || []) {
      const st = dState.get(next) || 0;
      if (st === 1) {
        const idx = dStack.indexOf(next);
        dirCycles.push([...dStack.slice(idx), next].join(' -> '));
      } else if (st === 0) {
        dfsDir(next);
      }
    }
    dStack.pop();
    dState.set(dom, 2);
  }
  for (const dom of dirGraph.keys()) {
    if (!dState.get(dom)) dfsDir(dom);
  }
  assert.deepEqual(dirCycles, [], `Detected directory-level cycles in src/:\n${dirCycles.join('\n')}`);
});

test('ARCH-9: Playable 2nd 3D RTS (examples/dune-rts/) exercises full 5-layer stack with ZERO Red Alert imports, bit-exact L1 replay & 2-peer Lockstep', () => {
  const duneDir = 'examples/dune-rts';
  const duneFiles = walkJs(duneDir, { recursive: true });
  assert.ok(duneFiles.length >= 4, 'examples/dune-rts contains data, sim, 3D renderer & client modules');

  for (const full of duneFiles) {
    const src = fs.readFileSync(full, 'utf8');
    for (const spec of extractImports(src)) {
      const allowed = spec.startsWith('./')
        || spec.includes('src/engine/')
        || spec.includes('src/platform/')
        || spec.includes('src/net/')
        || spec.includes('packages/platform-core/')
        || spec.includes('packages/platform-ui/')
        || spec.includes('vendor/three');
      assert.equal(allowed, true, `${full} illegally imports "${spec}" (only ./ siblings, vendor Three.js, or pure platform/engine/net layers allowed)`);
    }
  }
  const duneClientImports = extractImports(fs.readFileSync('examples/dune-rts/duneClient.js', 'utf8'));
  assert.ok(duneClientImports.some(i => i.includes('src/platform/')), 'duneClient.js must exercise L0 src/platform/');
  assert.ok(duneClientImports.some(i => i.includes('packages/platform-ui/')), 'duneClient.js must exercise reusable packages/platform-ui/');
  assert.ok(duneClientImports.some(i => i.includes('src/net/p2pClient.js')), 'duneClient.js must exercise L0/L1 src/net/p2pClient.js');
  const dune3dImports = extractImports(fs.readFileSync('examples/dune-rts/duneRenderer3d.js', 'utf8'));
  assert.ok(dune3dImports.some(i => i.includes('src/engine/render3d/')), 'duneRenderer3d.js must exercise L2 src/engine/render3d/');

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

  // 2-Peer Lockstep + P2P Turn Combiner proof on custom Dune factions (atreides vs harkonnen)
  const hostWorld = createDuneMatch({ seed: 55101, aiSides: [], localSide: 'atreides' });
  const guestWorld = createDuneMatch({ seed: 55101, aiSides: [], localSide: 'harkonnen' });
  let desyncs = 0;
  let syncChecks = 0;
  let hostLs = null, guestLs = null;
  const hostComb = createP2pTurnCombiner({
    localSide: 'atreides',
    peerSide: 'harkonnen',
    sideOrder: ['atreides', 'harkonnen'],
    onTurn: pkt => hostLs.deliverTurn(pkt),
    onSyncStatus: st => { syncChecks++; if (!st?.ok) desyncs++; },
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
  for (let t = 0; t < 150; t++) {
    if (t === 6) hostWorld.issueCommand('atreides', { type: 'train', unitType: 'sand_trooper' });
    if (t === 12) guestWorld.issueCommand('harkonnen', { type: 'train', unitType: 'raider_buggy' });
    if (t === 30) hostWorld.issueCommand('atreides', { type: 'deploy_thumper', x: 24, y: 15 });
    if (t === 45) guestWorld.issueCommand('harkonnen', { type: 'recall_crawlers' });
    hostLs.stepTick();
    guestLs.stepTick();
  }
  assert.equal(hostWorld.tickCount, 150);
  assert.equal(guestWorld.tickCount, 150);
  assert.ok(syncChecks >= 4, `Expected >=4 live lockstep checksum comparisons over 150 ticks, got ${syncChecks}`);
  assert.equal(desyncs, 0, '2-peer Dune Lockstep must produce zero checksum desyncs');
  assert.equal(hostWorld.stateHash(), guestWorld.stateHash(), '2-peer Dune Lockstep Host & Guest must remain 100% bit-exact');

  // Verify DuneWorld.stateHash() covers seismic, thumper & spice state (zero blind hash gaps)
  const hBase = hostWorld.stateHash();
  hostWorld.seismic += 12;
  assert.notEqual(hostWorld.stateHash(), hBase, 'DuneWorld.stateHash() must detect seismic changes');
  hostWorld.seismic -= 12;
  const spiceIdx = hostWorld.spice.findIndex(v => v > 0);
  hostWorld.spice[spiceIdx] -= 10;
  assert.notEqual(hostWorld.stateHash(), hBase, 'DuneWorld.stateHash() must detect spice tile depletion');

  // Verify L1 pathfind.js converges to Dune building perimeter without full-map A* flood (was 10,086 checks!)
  let blockedChecks = 0;
  const origIsBlocked = guestWorld.isBlocked.bind(guestWorld);
  guestWorld.isBlocked = (x, y, a) => { blockedChecks++; return origIsBlocked(x, y, a); };
  const crawler = [...guestWorld.entities.values()].find(e => e.side === 'atreides' && e.type === 'spice_crawler');
  const citadel = [...guestWorld.entities.values()].find(e => e.side === 'atreides' && e.type === 'sietch_citadel');
  const p = findPath(guestWorld, crawler.x, crawler.y, citadel.x, citadel.y, false);
  assert.ok(Array.isArray(p) && p.length > 0, 'Crawler must find a path to Citadel perimeter');
  assert.ok(blockedChecks < 250, `findPath to building without distToBuilding must NOT flood full map (used ${blockedChecks} checks)`);
  hostLs.destroy();
  guestLs.destroy();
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
  assert.ok(r3dFiles.length >= 12, `expected >=12 pure L2 render3d modules, found ${r3dFiles.length}`);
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

  // 4) Single-Gateway Platform Laws: ZERO raw localStorage outside src/platform/storage.js
  //    AND ZERO raw navigator.clipboard outside src/platform/runtime.js
  const rawStorageLeaks = [];
  const rawClipboardLeaks = [];
  for (const full of walkJs('src', { recursive: true })) {
    const stripped = stripComments(fs.readFileSync(full, 'utf8'));
    if (full !== path.normalize('src/platform/storage.js') && /\blocalStorage\b/.test(stripped)) {
      rawStorageLeaks.push(full);
    }
    if (full !== path.normalize('src/platform/runtime.js') && /\bnavigator\.clipboard\b/.test(stripped)) {
      rawClipboardLeaks.push(full);
    }
  }
  assert.deepEqual(rawStorageLeaks, [], `Bypassed L0 storage adapter (raw localStorage found in): ${rawStorageLeaks.join(', ')}`);
  assert.deepEqual(rawClipboardLeaks, [], `Bypassed L0 copyToClipboard (raw navigator.clipboard found in): ${rawClipboardLeaks.join(', ')}`);
});

test('ARCH-11: Behavioral Lifecycle, Teardown, Determinism & Regression Suite (real runtime execution, zero shallow mocks)', async () => {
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

  // 4) Renderer._envCache remains a Map, destroy() disposes worldFog/sky/cloud/scenic/terrainLayers, & resize() rejects 0 dimensions
  let envDisposed = 0, fogTexDisposed = 0, skyDisposed = 0, cloudDisposed = 0, scenicDisposed = 0, layerGeoDisposed = 0;
  const mockRen = {
    contextLost: true,
    lowfx: true,
    cv: { clientWidth: 0, clientHeight: 0, removeEventListener() {} },
    cam3: { aspect: 1.5, updateProjectionMatrix() {} },
    renderer: { setSize() { throw new Error('resize(0,0) must early return'); }, dispose() {} },
    _envCache: new Map([['day', { dispose() { envDisposed++; } }]]),
    worldFog: { tex: { dispose() { fogTexDisposed++; } }, uniforms: { uFogMap: { value: {} } } },
    sky: { geometry: { dispose() { skyDisposed++; } } },
    skyMat: { dispose() { skyDisposed++; } },
    cloudMesh: { geometry: { dispose() { cloudDisposed++; } } },
    cloudMat: { map: { dispose() { cloudDisposed++; } }, dispose() { cloudDisposed++; } },
    scenic: { dispose() { scenicDisposed++; } },
    terrainLayers: [{ traverse(fn) { fn({ geometry: { userData: {}, dispose() { layerGeoDisposed++; } }, material: null }); } }],
    scene: { environment: {}, remove() {} },
    game: { _pausedBeforeGlLoss: false, paused: true },
    cancelCameraFocus() {},
  };
  Renderer.prototype.resize.call(mockRen); // must early-return without touching aspect or renderer.setSize
  assert.equal(mockRen.cam3.aspect, 1.5, 'resize() with 0 canvas size must not poison cam3.aspect with NaN');
  Renderer.prototype.handleContextRestored.call(mockRen);
  assert.equal(envDisposed, 1, 'handleContextRestored must dispose Map PMREM entries');
  assert.equal(mockRen._envCache instanceof Map, true, '_envCache must remain a Map (never overwritten with {})');
  mockRen._envCache.set('dusk', { dispose() { envDisposed++; } });
  Renderer.prototype.destroy.call(mockRen);
  assert.equal(envDisposed, 2, 'Renderer.destroy() must dispose all Map PMREM entries');
  assert.equal(mockRen._envCache.size, 0);
  assert.equal(fogTexDisposed, 1, 'Renderer.destroy() must dispose worldFog texture');
  assert.equal(skyDisposed, 2, 'Renderer.destroy() must dispose sky geometry & material');
  assert.equal(cloudDisposed, 3, 'Renderer.destroy() must dispose cloud geometry, texture & material');
  assert.equal(scenicDisposed, 1, 'Renderer.destroy() must dispose scenic world');
  assert.equal(layerGeoDisposed, 1, 'Renderer.destroy() must dispose terrainLayers');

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

  // 7) Sound.destroy() stops all 6 ambience nodes, disposes mixer, clears arpOut & survives clean re-unlock() -> step16()
  let stoppedSources = 0, closedCtx = 0, mixerDisposed = 0;
  const mkParam = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const mkNode = () => ({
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
    connect(next) { return next; },
    start() {},
    stop() { stoppedSources++; },
    disconnect() {},
  });
  const makeFakeAudioCtx = () => ({
    sampleRate: 16000,
    currentTime: 1,
    destination: { connect() {} },
    createBuffer: (ch, len) => {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { getChannelData: i => chans[i] };
    },
    createBufferSource: mkNode,
    createOscillator: mkNode,
    createBiquadFilter: mkNode,
    createGain: mkNode,
    createDynamicsCompressor: mkNode,
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect(n) { return n; }, disconnect() {} }),
    createConvolver: () => ({ buffer: null, connect(n) { return n; }, disconnect() {} }),
    createDelay: mkNode,
    createStereoPanner: mkNode,
    close() { closedCtx++; },
  });
  const snd = new Sound();
  snd.heat = 0.8;
  snd.unlock(makeFakeAudioCtx());
  const origMixerDispose = snd.mixer.dispose;
  snd.mixer.dispose = () => { mixerDisposed++; origMixerDispose(); };
  step16(snd, 0, 1.0);
  assert.ok(snd.arpOut, 'step16 should initialize arpOut');
  assert.equal(snd.ambience.sources.length, 6);
  stoppedSources = 0;
  snd.destroy();
  assert.equal(stoppedSources, 6, 'Sound.destroy() must stop all 6 looping ambience sources/LFO');
  assert.equal(mixerDisposed, 1, 'Sound.destroy() must dispose L2 audioMixer graph');
  assert.equal(snd.ambience, null);
  assert.equal(snd.mixer, null);
  assert.equal(snd.arpOut, null, 'Sound.destroy() must clear arpOut so re-unlock does not reuse closed context');
  assert.equal(closedCtx, 1, 'Sound.destroy() must close AudioContext');
  assert.equal(snd.ctx, null);
  assert.equal(snd.spatial(10, 10, { x: 10, y: 10, dist: 20, yaw: 0 }), null, 'spatial() after destroy() must return null safely');
  // Re-unlock on a fresh AudioContext and step music cleanly
  snd.unlock(makeFakeAudioCtx());
  step16(snd, 1, 1.2);
  assert.ok(snd.arpOut && snd.mixer, 'Re-unlock after destroy() must cleanly rebuild mixer and arpOut');
  snd.destroy();

  // 8) Phase B L2 RtsCameraController: damped pan/zoom/shortest-angle yaw, omitted-yaw safety, behind-camera guard & focus cancel
  const cam3 = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 200);
  const camCtrl = new RtsCameraController(cam3, { x: 20, y: 20, dist: 24 }, { baseFov: 45 }); // intentionally omit yaw
  camCtrl.snap();
  const initPose = camCtrl.update(0);
  assert.ok(Number.isFinite(initPose.px) && Number.isFinite(initPose.pz), 'omitted target.yaw must not produce NaN camera position');
  const centerHit = camCtrl.screenToWorld(640, 360, 1280, 720, { groundY: 0 });
  assert.ok(centerHit.hit && Math.abs(centerHit.x - 20) < 0.1 && Math.abs(centerHit.y - 20) < 0.1,
    `screenToWorld center should hit camera target (20,20), got (${centerHit.x.toFixed(2)}, ${centerHit.y.toFixed(2)})`);
  const skyRay = camCtrl.screenToWorld(640, -5000, 1280, 720, { groundY: 0 });
  assert.equal(skyRay.hit, false, 'screenToWorld above horizon must flag hit:false instead of returning behind-camera point');
  camCtrl.focusTarget(50, 50, 2.0);
  camCtrl.panByScreenDelta(20, 10);
  assert.equal(camCtrl._focus, null, 'panByScreenDelta() must cancel active focusTarget()');
  camCtrl.zoomBy(6);
  camCtrl.orbitBy(Math.PI * 2 + 0.25);
  camCtrl.triggerImpactPunch(1.0);
  camCtrl.addShake(0.6);
  camCtrl.update(0.03, { timeSec: 1.5 });
  assert.ok(camCtrl.view.dist > 24 && camCtrl.view.dist <= 30, 'zoomBy must smoothly interpolate view.dist');
  assert.ok(camCtrl.view.yaw > 0 && camCtrl.view.yaw < 0.3, 'orbitBy across 2pi must take shortest angular path');
  assert.ok(cam3.fov < 45, 'triggerImpactPunch must temporarily tighten camera FOV');

  // 9) Phase B L2 GltfAssetCache: shared texture protection, real scale grounding, preload dedup & GPU dispose()
  let loadCalls = 0;
  let texDisposed = 0;
  const fakeLoader = {
    async loadAsync() {
      loadCalls++;
      const g = new THREE.Group();
      const sharedTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      sharedTex.dispose = () => { texDisposed++; };
      const mat = new THREE.MeshStandardMaterial({ name: 'team_hull', map: sharedTex });
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), mat);
      m.position.y = 3.5;
      m.name = 'turret_head';
      g.add(m);
      return { scene: g };
    },
  };
  const cache = new GltfAssetCache({ loader: fakeLoader, styleModel: applyTeamPaint });
  cache._manifest = { version: 1, models: { units: { demo: { url: 'demo.glb', scale: 2 } }, buildings: {}, props: {} } };
  await Promise.all([cache.preload(), cache.preload()]);
  await cache.preload();
  assert.equal(loadCalls, 1, 'GltfAssetCache.preload() must deduplicate concurrent & repeated loads');
  const inst = cache.get('units', 'demo', 'player', {
    extractRig: (root, group) => { group.userData.turret = root.getObjectByName('turret_head'); },
  });
  const groundedBox = new THREE.Box3().setFromObject(inst);
  assert.ok(Math.abs(groundedBox.min.y) < 1e-3, `GltfAssetCache must ground model min.y to 0, got ${groundedBox.min.y}`);
  assert.ok(Math.abs((groundedBox.max.y - groundedBox.min.y) - 4) < 1e-3, 'GltfAssetCache must apply spec.scale=2');
  assert.ok(inst.userData?.turret, 'GltfAssetCache must invoke custom extractRig');
  const clonedMesh = inst.getObjectByName('turret_head');
  assert.equal(clonedMesh.material.userData?.shared, false, 'Cloned team-painted material must be instance-owned (shared=false)');
  assert.equal(clonedMesh.material.map?.userData?.shared, true, 'Shared template texture must stay marked shared=true so instance disposal never corrupts GPU texture');
  cache.dispose();
  assert.equal(texDisposed, 1, 'GltfAssetCache.dispose() must free template GPU textures');

  // 10) Phase B L2 worldFogShader + Red Alert resolveRedAlertFogGrid: noFog honored, distinct shader keys & disposal
  const fogWorld = { w: 8, h: 8, fog: new Uint8Array(64).fill(2), fogVersion: 1, noFog: false };
  fogWorld.fog[0] = 0;
  const worldFog = createWorldFog(fogWorld, { scale: 2 });
  assert.ok(worldFog.tex && worldFog.img.data.length === 16 * 16 * 4);
  assert.ok(worldFog.img.data[0] < 255 && worldFog.img.data[worldFog.img.data.length - 4] === 255);
  fogWorld.noFog = true;
  assert.equal(resolveRedAlertFogGrid(fogWorld).fullReveal, true, 'Red Alert resolveRedAlertFogGrid must honor world.noFog');
  fogWorld.fogVersion = 2;
  updateWorldFog(worldFog, fogWorld);
  assert.equal(worldFog.img.data[0], 255, 'noFog must reveal R channel');
  assert.equal(worldFog.img.data[1], 255, 'noFog must also reveal G (explored) channel');
  const matA = applyWorldFog(new THREE.MeshStandardMaterial(), worldFog.uniforms, { terrain: true, darkShade: [0.01, 0.02, 0.03] });
  const matB = applyWorldFog(new THREE.MeshStandardMaterial(), worldFog.uniforms, { terrain: true, darkShade: [0.20, 0.10, 0.05] });
  assert.notEqual(matA.customProgramCacheKey(), matB.customProgramCacheKey(), 'applyWorldFog cache keys must distinguish darkShade/frontierColor');
  disposeWorldFog(worldFog);
  assert.equal(worldFog.tex, null, 'disposeWorldFog must null and release GPU texture');
  assert.equal(worldFog.uniforms.uFogMap.value, null, 'disposeWorldFog must clear uFogMap uniform');

  // 11) Phase B L2 audioMixer + EventBus error isolation + live ReferenceError regression guard
  const fakeAudioCtx = makeFakeAudioCtx();
  const irA = makeAcousticIR(fakeAudioCtx, 0.25, 12345);
  const irB = makeAcousticIR(fakeAudioCtx, 0.25, 12345);
  assert.deepEqual(irA.getChannelData(0), irB.getChannelData(0), 'makeAcousticIR must be 100% deterministic for equal seeds');
  const mixRight = computeSpatialMix(32, 20, { x: 20, y: 20, dist: 24, yaw: 0 });
  const mixLeft = computeSpatialMix(8, 20, { x: 20, y: 20, dist: 24, yaw: 0 });
  const mixNaN = computeSpatialMix(NaN, 20, { x: 20, y: 20, dist: 24, yaw: 0 }, { maxFreq: 7200 });
  assert.ok(mixRight.pan > 0 && mixLeft.pan < 0, 'computeSpatialMix pan sign must match camera right axis');
  assert.ok(Number.isFinite(mixNaN.vol) && Number.isFinite(mixNaN.pan) && mixNaN.cutoff <= 7200, 'computeSpatialMix must guard NaN and Nyquist');
  const graph = createAudioBusGraph(fakeAudioCtx, { irSeconds: 0.2 });
  assert.ok(graph.sfxBus && graph.musicBus && graph.voiceBus && graph.ambienceBus && graph.verb);
  const spatialNode = graph.createSpatialOutput(28, 20, { x: 20, y: 20, dist: 24, yaw: 0 });
  assert.ok(spatialNode && typeof spatialNode.disposeChain === 'function');
  spatialNode.disposeChain();
  graph.dispose();
  assert.equal(graph.verb.buffer, null, 'audioGraph.dispose() must release convolver IR buffer');

  // EventBus observer error isolation + once() off() removal
  const errs = [];
  let secondRan = 0;
  const bus = createEventBus({ onError: e => errs.push(e.message) });
  bus.on('boom', () => { throw new Error('bad-view'); });
  bus.on('boom', () => { secondRan++; });
  bus.emit('boom');
  assert.equal(errs.length, 1);
  assert.equal(secondRan, 1, 'Throwing observer must not abort subsequent listeners or simulation tick');
  let onceRan = 0;
  const onceFn = () => { onceRan++; };
  bus.once('ping', onceFn);
  bus.off('ping', onceFn);
  bus.emit('ping');
  assert.equal(onceRan, 0, 'EventBus.off(topic, fn) must remove listeners registered via once()');

  // Regression guard against live ReferenceErrors in L4 app/lobby code
  const ckSrc = stripComments(fs.readFileSync('src/app/careerAndKeybinds.js', 'utf8'));
  assert.equal(/\besc\s*\(/.test(ckSrc), false, 'careerAndKeybinds.js must use escapeHtml(), never undefined esc()');
  const lanSrc = stripComments(fs.readFileSync('src/ui/lanLobby.js', 'utf8'));
  assert.equal(/\bsetStatus\s*\(/.test(lanSrc), false, 'lanLobby.js must use setMsg(), never undefined setStatus()');

  // 12) Phase D L3/L4 boundary unification: shared observer vision grid cache + L3 entityTraits visibility/voice
  const obsW = createSkirmish(20260901, 'standard', GAME_MODES.classic);
  const gridA = obsW.getObserverVisionGrid('player');
  const gridB = obsW.getObserverVisionGrid('player');
  assert.strictEqual(gridA, gridB, 'getObserverVisionGrid must return cached Uint8Array within the same tick');
  obsW.tick();
  const gridAfter = obsW.getObserverVisionGrid('player');
  assert.ok(gridAfter instanceof Uint8Array && gridAfter.length === obsW.w * obsW.h);
  const playerUnit = obsW.unitsOf('player')[0];
  assert.equal(isEntityVisible(obsW, playerUnit), true, 'L3 isEntityVisible must see own player unit');
  assert.equal(isEntityVisible(obsW, null), false, 'L3 isEntityVisible must guard null safely');
  assert.equal(pickGroupVoiceClass([{ type: 'cheetah' }, { type: 'titan' }]), 'titan', 'L3 pickGroupVoiceClass prioritizes highest-rank unit voice');
  assert.equal(pickGroupVoiceClass([{ type: 'rifle' }, { type: 'vanguard' }]), 'prism', 'L3 pickGroupVoiceClass classifies vanguard as prism');

  // 13) Phase E L2 terrainHeightfield determinism, field smoothing, bilinear height grid & headless normal texture
  assert.equal(hash2(17, 29, 7), hash2(17, 29, 7), 'hash2 must be 100% deterministic');
  assert.equal(fbm(3.4, 7.2, 11), fbm(3.4, 7.2, 11), 'fbm must be 100% deterministic');
  assert.ok(Math.abs(tileNoise(0.0, 0.25, 8, 5) - tileNoise(1.0, 0.25, 8, 5)) < 1e-6, 'tileNoise must wrap seamlessly across U=0/1');
  const rawField = new Float32Array(16);
  rawField[5] = 1;
  const blurred = blurScalarField(rawField, 4, 4, 1);
  assert.ok(blurred[5] > 0.2 && blurred[5] < 1.0 && blurred[6] > 0, 'blurScalarField must diffuse impulse smoothly');
  assert.ok(Number.isFinite(sampleBilinearField(blurred, 4, 4, 1.5, 1.5)), 'sampleBilinearField returns finite float');
  const hGrid = new Float32Array(25);
  hGrid[12] = 2.0;
  assert.ok(sampleHeightGrid(hGrid, 5, 5, 0.5, 2, 2, 1.0, 1.0) > 1.9, 'sampleHeightGrid interpolates peak cleanly');
  const normBuf = new Float32Array(16 * 16).fill(0.5);
  normBuf[8 * 16 + 8] = 1.0;
  const normTex = buildNormalTextureFromHeight(THREE, normBuf, 16, 2.5);
  assert.ok(normTex && normTex.image && normTex.image.width === 16, 'buildNormalTextureFromHeight works headlessly');
  normTex.dispose();
  // Edge cases: NaN coords, 1-wide grids, and overspecified w must clamp cleanly without NaN or extrapolation
  assert.equal(Number.isFinite(sampleBilinearField(blurred, 4, 4, NaN, NaN)), true, 'sampleBilinearField guards NaN');
  assert.equal(Number.isFinite(sampleHeightGrid(hGrid, 5, 5, 0.5, 2, 2, NaN, Infinity)), true, 'sampleHeightGrid guards NaN/Infinity');
  assert.equal(sampleHeightGrid(new Float32Array([7.5]), 1, 1, 1, 1, 1, 0.5, 0.5), 7.5, 'sampleHeightGrid supports 1x1 grids without NaN');
  assert.equal(sampleHeightGrid(new Float32Array([0, 10, 0, 10]), 2, 2, 1, 10, 10, 8, 0), 10, 'sampleHeightGrid clamps to grid extent without extrapolating');

  // 14) Phase F L2 sceneDisposal + InstancedModelBatcher + flashEntity behavioral regression guards
  // 14a) disposeObject3D preserves shared-material maps, disposes non-shared child meshes & calls InstancedMesh.dispose()
  let sharedMatMapDisposed = 0, ownedChildGeoDisposed = 0, instBufDisposed = 0, pointsGeoDisposed = 0;
  const shMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  shMap.dispose = () => { sharedMatMapDisposed++; };
  const shMat = new THREE.MeshBasicMaterial({ map: shMap });
  shMat.userData.shared = true;
  const ownGeo = new THREE.BoxGeometry(1, 1, 1);
  ownGeo.dispose = () => { ownedChildGeoDisposed++; };
  const ownMat = new THREE.MeshBasicMaterial();
  const rootObj = new THREE.Group();
  rootObj.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shMat));
  rootObj.add(new THREE.Mesh(ownGeo, ownMat));
  const instM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), shMat, 2);
  const origInstDisp = instM.dispose.bind(instM);
  instM.dispose = () => { instBufDisposed++; origInstDisp(); };
  rootObj.add(instM);
  const ptsGeo = new THREE.BufferGeometry();
  ptsGeo.dispose = () => { pointsGeoDisposed++; };
  rootObj.add(new THREE.Points(ptsGeo, new THREE.PointsMaterial()));
  disposeObject3D(rootObj, { sharedMaterials: new Set([shMat]) });
  assert.equal(sharedMatMapDisposed, 0, 'disposeObject3D must NEVER dispose diffuse map of a shared material');
  assert.equal(ownedChildGeoDisposed, 1, 'disposeObject3D must still dispose non-shared child mesh geometry when sharedMaterials is passed');
  assert.equal(instBufDisposed, 1, 'disposeObject3D must call InstancedMesh.dispose()');
  assert.equal(pointsGeoDisposed, 1, 'disposeObject3D must dispose THREE.Points geometry');

  // 14b) InstancedModelBatcher: multi-material arrays, empty templates, idempotent dispose & bindParts prototype preservation
  const bScene = new THREE.Scene();
  const batcher = new InstancedModelBatcher(bScene);
  let mm1Disp = 0, mm2Disp = 0, mmMapDisp = 0;
  const mmTex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  mmTex.dispose = () => { mmMapDisp++; };
  const mm1 = new THREE.MeshStandardMaterial({ map: mmTex });
  mm1.dispose = () => { mm1Disp++; };
  const mm2 = new THREE.MeshStandardMaterial();
  mm2.dispose = () => { mm2Disp++; };
  const extNode = new THREE.Object3D();
  const mmRec = batcher.createInstance('multi', () => {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [mm1, mm2]);
    g.add(box);
    g.userData = { part: box, ext: extNode, offset: new THREE.Vector3(1, 2, 3) };
    return g;
  });
  assert.ok(mmRec.batch.materials.has(mm1) && mmRec.batch.materials.has(mm2), 'InstancedModelBatch must flatten Material[]');
  assert.strictEqual(mmRec.group.userData.ext, extNode, 'bindParts must preserve external Object3D references');
  assert.ok(mmRec.group.userData.offset instanceof THREE.Vector3, 'bindParts must preserve Three.js class instances');
  disposeObject3D(mmRec.group, { sharedMaterials: mmRec.batch.materials, sharedGeometries: mmRec.batch.geometries, sharedTextures: mmRec.batch.textures });
  assert.equal(mm1Disp + mm2Disp + mmMapDisp, 0, 'Disposing one batched instance must not destroy live multi-material batch resources');
  // Empty-mesh template safety
  const emptyRec = batcher.createInstance('empty', () => new THREE.Group());
  emptyRec.batch.submit(emptyRec);
  batcher.flush();
  // Idempotent teardown (no Array.prototype.map.dispose crash, no double-dispose)
  mmRec.batch.dispose();
  mmRec.batch.dispose();
  batcher.reset();
  assert.equal(mm1Disp, 1, 'Multi-material batch dispose must dispose m1 exactly once');
  assert.equal(mm2Disp, 1, 'Multi-material batch dispose must dispose m2 exactly once');
  assert.equal(mmMapDisp, 1, 'Multi-material batch dispose must dispose map exactly once');

  // 14c) flashEntity + disposeEntity: GLB shared-material clone gets shared=false, non-batch chute is not orphaned
  const fScene = new THREE.Scene();
  const fBatcher = new InstancedModelBatcher(fScene);
  let glbMatDisp = 0, chuteMatDisp = 0;
  const glbMat = new THREE.MeshStandardMaterial({ color: 0x336699 });
  glbMat.userData.shared = true;
  glbMat.dispose = () => { glbMatDisp++; };
  const fRec = fBatcher.createInstance('glbUnit', () => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glbMat));
    return g;
  });
  const chuteMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  chuteMat.dispose = () => { chuteMatDisp++; };
  const chuteMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 4), chuteMat);
  fRec.group.add(chuteMesh);
  fRec.chute = chuteMesh;
  fScene.add(fRec.group);
  const flashRen = {
    scene: fScene,
    disposeBuildFx() {},
    disposeModel(model, shared) {
      const isB = shared && !(shared instanceof Set);
      disposeObject3D(model, {
        sharedMaterials: isB ? shared.materials : shared,
        sharedGeometries: isB ? shared.geometries : null,
        sharedTextures: isB ? shared.textures : null,
      });
    },
  };
  flashEntity(flashRen, fRec, 0.9, 'player');
  const hullMesh = fRec.meshes[0];
  assert.notStrictEqual(hullMesh.material, glbMat, 'flashEntity must clone batch/shared material');
  assert.equal(hullMesh.material.userData?.shared, false, 'flashEntity clone must have userData.shared=false so it is freed on death');
  assert.strictEqual(chuteMesh.material, chuteMat, 'flashEntity must NOT orphan non-batch per-entity chute material');
  let hullCloneDisp = 0;
  const origHullCloneDisp = hullMesh.material.dispose.bind(hullMesh.material);
  hullMesh.material.dispose = () => { hullCloneDisp++; origHullCloneDisp(); };
  disposeEntity(flashRen, fRec);
  assert.equal(hullCloneDisp, 1, 'disposeEntity must dispose flashed clone material on death');
  assert.equal(chuteMatDisp, 1, 'disposeEntity must dispose per-entity chute material');
  assert.equal(glbMatDisp, 0, 'disposeEntity must NEVER dispose shared GLB template material');
  fBatcher.reset();

  // 15) Phase G L2 createDisposableBag + disposeRendererAuxiliaryResources + minimapCore + rtsSelectionInput + L3 catalog split + world.queries
  // 15a) createDisposableBag LIFO, dedupe, exception isolation & idempotence
  const bagOrder = [];
  const bag = createDisposableBag();
  const rA = { dispose() { bagOrder.push('A'); } };
  const rB = { dispose() { bagOrder.push('B'); throw new Error('expected-err'); } };
  const rC = () => bagOrder.push('C');
  bag.track(rA);
  bag.track(rA); // deduped
  bag.track(rB);
  bag.track(rC);
  assert.equal(bag.size, 3);
  bag.disposeAll();
  bag.disposeAll(); // idempotent
  assert.deepEqual(bagOrder, ['C', 'B', 'A'], 'createDisposableBag must dispose LIFO, deduplicated, and isolate errors');
  assert.equal(bag.size, 0);

  // 15b) disposeRendererAuxiliaryResources cleans machRings, stunArcs, _ghostLinkMats & shared geos exactly once (zero double-dispose)
  let auxAirDisp = 0, auxKeepDisp = 0, auxMarkerDisp = 0, auxMachGeoDisp = 0, auxMachMatDisp = 0, auxStunGeoDisp = 0, auxRrGeoDisp = 0, auxGhostMatDisp = 0;
  const auxScene = new THREE.Scene();
  const auxGeo = new THREE.BoxGeometry(1, 1, 1);
  auxGeo.dispose = () => { auxAirDisp++; };
  const auxKeepMat = new THREE.MeshBasicMaterial();
  auxKeepMat.userData.shared = true;
  auxKeepMat.dispose = () => { auxKeepDisp++; };
  const auxRrGeo = new THREE.RingGeometry(0.99, 1.0, 8);
  auxRrGeo.userData.shared = true;
  auxRrGeo.dispose = () => { auxRrGeoDisp++; };
  const auxRrMeshA = new THREE.Mesh(auxRrGeo, new THREE.MeshBasicMaterial());
  const auxRrMeshB = new THREE.Mesh(auxRrGeo, new THREE.MeshBasicMaterial());
  const auxMarker = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  auxMarker.geometry.dispose = () => { auxMarkerDisp++; };
  const auxMachGeo = new THREE.TorusGeometry(1, 0.05, 4, 8);
  auxMachGeo.dispose = () => { auxMachGeoDisp++; };
  const auxMachMat = new THREE.MeshBasicMaterial();
  auxMachMat.dispose = () => { auxMachMatDisp++; };
  const auxMachMesh = new THREE.Mesh(auxMachGeo, auxMachMat);
  const auxStunGeo = new THREE.BufferGeometry();
  auxStunGeo.dispose = () => { auxStunGeoDisp++; };
  const auxStunLine = new THREE.Line(auxStunGeo, new THREE.LineBasicMaterial());
  const auxGhostMat = new THREE.LineBasicMaterial();
  auxGhostMat.userData.shared = true;
  auxGhostMat.dispose = () => { auxGhostMatDisp++; };
  auxScene.add(auxMarker, auxMachMesh, auxStunLine, auxRrMeshA, auxRrMeshB);
  const auxRen = {
    scene: auxScene,
    disposeModel(obj) { disposeObject3D(obj); },
    _airCrashGeo: auxGeo,
    _rrGeo: auxRrGeo,
    rrPool: [{ g: auxRrMeshA }, { g: auxRrMeshB }],
    _qKeepMats: new Set([auxKeepMat]),
    _ghostLinkMats: { prism: { line: auxGhostMat, ring: null } },
    markerPool: [auxMarker],
    machRings: { pool: [{ mesh: auxMachMesh, mat: auxMachMat }], geo: auxMachGeo, cursor: 0 },
    stunArcs: [{ line: auxStunLine, ttl: 0.2 }],
  };
  disposeRendererAuxiliaryResources(auxRen);
  assert.equal(auxAirDisp, 1);
  assert.equal(auxKeepDisp, 1);
  assert.equal(auxMarkerDisp, 1);
  assert.equal(auxMachGeoDisp, 1, 'machRings shared TorusGeometry must be disposed exactly once');
  assert.equal(auxMachMatDisp, 1, 'machRings pooled material must be disposed');
  assert.equal(auxStunGeoDisp, 1, 'stunArcs THREE.Line geometry must be disposed');
  assert.equal(auxRrGeoDisp, 1, 'shared _rrGeo must be disposed exactly once (zero multi-dispose)');
  assert.equal(auxGhostMatDisp, 1, '_ghostLinkMats materials must be disposed');
  assert.equal(auxScene.children.length, 0, 'all auxiliary meshes/lines must be removed from scene');
  assert.equal(auxRen._airCrashGeo, null);
  assert.equal(auxRen.machRings, null);
  assert.equal(auxRen.markerPool.length, 0);

  // 15c) minimapCore deterministic run-length painting, projection, NaN guard, rect strokeRect, viewport quad, pings & blips
  let mmFills = 0, mmStrokeRects = 0, mmStrokes = 0;
  const mockMmCtx = {
    clearRect() {},
    fillRect() { mmFills++; },
    strokeRect() { mmStrokeRects++; },
    drawImage() {},
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    closePath() {},
    fill() {},
    stroke() { mmStrokes++; },
  };
  const mockMmCanvas = { width: 100, height: 100, getContext: () => mockMmCtx };
  assert.equal(paintTileRunLayer(mockMmCanvas, 4, 4, new Uint8Array([1, 1, 0, 0, 2, 2, 2, 2, 0, 0, 0, 0, 1, 0, 1, 0]), { 1: '#111', 2: '#222' }), true);
  assert.equal(mmFills, 4, 'paintTileRunLayer must batch contiguous horizontal tile runs');
  const wp = projectClientToWorld({ left: 10, top: 20, width: 100, height: 100 }, 60, 70, 64, 64);
  assert.deepEqual(wp, { x: 32, y: 32 });
  const wpNan = projectClientToWorld({ left: 0, top: 0, width: 100, height: 100 }, NaN, Infinity, 64, 64);
  assert.equal(Number.isFinite(wpNan.x) && Number.isFinite(wpNan.y), true, 'projectClientToWorld must guard NaN/Infinity');
  drawViewportQuad(mockMmCtx, [{ x: 1, y: 1 }, { x: 10, y: 1 }, { x: 10, y: 10 }, { x: 1, y: 10 }], 2, 2);
  const strokesBeforeRect = mmStrokes;
  drawMinimapBlips(mockMmCtx, [
    { x: 4, y: 5, r: 2, color: '#38bdf8', shape: 'diamond' },
    { x: 8, y: 8, r: 3, color: '#38bdf8', shape: 'rect', stroke: '#ffffff' },
  ], 2, 2);
  assert.equal(mmStrokeRects, 1, 'drawMinimapBlips rect with stroke must call strokeRect (not re-stroke prior path)');
  assert.equal(mmStrokes, strokesBeforeRect, 'rect stroke must not invoke ctx.stroke() on stale path');
  const remPings = drawFocusPings(mockMmCtx, [{ x: 2, y: 2, t0: 100 }, { x: 4, y: 4, t0: 900 }], 2, 2, 1000, { durationMs: 780 });
  assert.equal(remPings.length, 1, 'drawFocusPings must prune expired pings deterministically');
  const mmCore = createMinimapCore({ canvas: null, worldW: NaN, worldH: NaN });
  assert.equal(mmCore.worldW, 1, 'createMinimapCore must guard NaN worldW');
  mmCore.setWorldSize(64, 64);
  assert.equal(mmCore.worldW, 64);
  mmCore.destroy();
  // RtsCameraController.setTarget P0 regression guard
  const camCtrlG = new RtsCameraController(new THREE.PerspectiveCamera(45, 1.6, 0.1, 200), { x: 10, y: 10, dist: 24, yaw: 0 });
  camCtrlG.setTarget(99, -5, { minX: 4, maxX: 44, minY: 4, maxY: 26 });
  assert.deepEqual({ x: camCtrlG.target.x, y: camCtrlG.target.y }, { x: 44, y: 4 }, 'RtsCameraController.setTarget must set and clamp target cleanly');

  // 15d) rtsSelectionInput control groups (bind/append/steal/reinforce/double-tap), picking, marquee & camera pan
  const cg = createControlGroupManager({ doubleTapMs: 350 });
  cg.bind('1', [10, 11]);
  cg.bind('2', [11, 12], { steal: true });
  assert.deepEqual(cg.groups['1'], [10], 'steal must remove stolen unit IDs from previous groups');
  assert.deepEqual(cg.groups['2'], [11, 12]);
  cg.bind('1', [13], { append: true, isAlive: id => id !== 999 });
  assert.deepEqual(cg.groups['1'], [10, 13]);
  assert.equal(cg.assignFollower(14, 13), true, 'assignFollower must enroll reinforcement into leader control group');
  assert.deepEqual(cg.groups['1'], [10, 13, 14]);
  const r1 = cg.recall('1', { isAlive: id => id !== 13, nowMs: 1000 });
  assert.deepEqual(r1, { ids: [10, 14], doubleTap: false });
  const r2 = cg.recall('1', { isAlive: () => true, nowMs: 1200 });
  assert.deepEqual(r2, { ids: [10, 14], doubleTap: true }, 'second recall within doubleTapMs must trigger doubleTap');
  const sampleEnts = [
    { id: 1, x: 10, y: 10, dead: false },
    { id: 2, x: 10.4, y: 10.1, dead: false },
    { id: 3, x: 50, y: 50, dead: false },
  ];
  assert.equal(pickEntityAtPoint(sampleEnts, 10.35, 10.1, { radius: 1.5 })?.id, 2);
  assert.deepEqual(
    selectEntitiesInMarquee(sampleEnts, { x0: 0, y0: 0, x1: 20, y1: 20 }, e => ({ x: e.x, y: e.y, visible: true })),
    [1, 2],
  );
  assert.deepEqual(computeCentroid([{ x: 2, y: 4 }, { x: 6, y: 8 }]), { x: 4, y: 6 });
  const panD = computeCameraPanWorldDelta(100, 0, 0, 20, 1000, 1.0);
  assert.ok(Number.isFinite(panD.dx) && Number.isFinite(panD.dy) && Math.abs(panD.dx) > 1);

  // 15e) L3 domain catalogs parity & world.queries read-only gateway
  assert.ok(CATALOG_UNITS.cheetah && CATALOG_BUILDINGS.yard && CATALOG_MODES.classic);
  assert.ok(CATALOG_BUILDINGS.factory.produces.includes('cheetah'), 'L3 buildingCatalog must wire unit producers identically to config.js');
  const qWorld = createSkirmish(20261001, 'standard', GAME_MODES.classic);
  const qUnit = qWorld.unitsOf('player')[0];
  assert.equal(qWorld.queries.isEntityVisible(qUnit), true);
  qWorld.noFog = true;
  assert.equal(qWorld.queries.isTileVisible(-5, -5), false, 'world.queries.isTileVisible must reject out-of-bounds even under noFog');
  assert.equal(qWorld.queries.getUnitDef(qUnit)?.name, CATALOG_UNITS[qUnit.type].name);
  assert.equal(typeof qWorld.queries.getPaintHex('player'), 'number');
});

test('ARCH-12: Commercial GPU Draw-Call Budget, Vertex-Color Coalescing & Instanced Rendering Regression Guard', () => {
  // 1) L2 optimizeStaticMeshes vertex-color coalescing slashes unit & building sub-mesh counts
  const countMeshes = root => { let n = 0; root.traverse(o => { if (o.isMesh) n++; }); return n; };
  const cheetah = optimizeStaticMeshes(buildUnitModel('cheetah', 'player'));
  const factory = optimizeStaticMeshes(buildBuildingModel('factory', 'player'));
  assert.ok(countMeshes(cheetah) <= 14, `cheetah post-coalesce meshes must be <= 14, got ${countMeshes(cheetah)}`);
  assert.ok(countMeshes(factory) <= 9, `factory post-coalesce meshes must be <= 9, got ${countMeshes(factory)}`);

  // 2) UnitBatches batches ALL 17 unit archetypes including prism, aurora, engineer, terror_drone, mcv & protects kirov shared texture
  const batchScene = new THREE.Scene();
  const prevDoc = globalThis.document;
  const stubCtx = new Proxy({
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => t[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 256, height: 256, getContext: () => stubCtx }) };
  let kirovTexDisposed = 0;
  try {
    const ub = new UnitBatches(batchScene, null);
    for (const t of [
      'rifle', 'rocket', 'engineer', 'flamer', 'tesla_trooper', 'terror_drone',
      'cheetah', 'tyrant', 'hunter', 'prism', 'aurora', 'mlrs', 'longsword',
      'hovercraft', 'mcv', 'kirov', 'gunship',
    ]) {
      const rec = ub.create(t, 'player');
      assert.ok(rec.batch, `UnitBatches must batch high-volume unit type "${t}"`);
      if (t === 'kirov') {
        for (const tex of rec.batch.textures) {
          tex.addEventListener('dispose', () => { kirovTexDisposed++; });
        }
      }
    }
    // P1-6 regression guard: InstancedModelBatch preserves rootUserData.glbAsset even after clearing template.userData
    const glbTpl = new THREE.Group();
    glbTpl.userData.glbAsset = true;
    glbTpl.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    const glbBatch = new InstancedModelBatch(batchScene, glbTpl);
    assert.equal(glbBatch.rootUserData.glbAsset, true, 'InstancedModelBatch must preserve rootUserData.glbAsset');
    glbBatch.dispose();
    ub.reset();
    assert.equal(kirovTexDisposed, 0, 'P1-1: UnitBatches.reset() must NEVER dispose heroModels shared kirovHullTexture');

    // P0-1 regression guard: bidirectional InstancedBar <-> Sprite transitions (Boss Phase 2 shield gain & observer POV toggle)
    const hudScene = new THREE.Scene();
    const hudBatch = new InstancedHealthBarBatch(hudScene);
    const hudRen = { healthBarBatch: hudBatch, animTime: 1.0, cam: { dist: 24 }, vh: 720 };
    const fakeW = { rift: false, localSide: 'player', spectating: false, replaying: false, allied: (a, b) => a === b, hostile: (a, b) => a !== b, entities: new Map() };
    const bossRec = { group: new THREE.Group(), topY: 1.2, r: 1.0, paint: 'enemy', bar: null, lastHp: -1, lastLevel: -1 };
    const bossEnt = { id: 901, kind: 'unit', type: 'apoc', side: 'enemy', hp: 500, maxHp: 1000, maxShield: 0, shield: 0 };
    syncEntityHud(hudRen, bossRec, bossEnt, fakeW, false, 0.016, 0, {});
    assert.equal(bossRec.bar?.isInstancedBar, true, 'Unshielded boss starts on InstancedHealthBarBatch');
    bossEnt.maxShield = 300;
    bossEnt.shield = 300;
    syncEntityHud(hudRen, bossRec, bossEnt, fakeW, false, 0.016, 0, {});
    assert.equal(bossRec.bar?.isSprite, true, 'P0-1: Boss Phase 2 shield gain must transition cleanly to Sprite without crashing');
    assert.ok(bossRec.barCv && bossRec.barTex);
    bossEnt.maxShield = 0;
    bossEnt.shield = 0;
    const prevSprite = bossRec.bar;
    syncEntityHud(hudRen, bossRec, bossEnt, fakeW, false, 0.016, 0, {});
    assert.equal(bossRec.bar?.isInstancedBar, true, 'P0-1: Transition back to InstancedBar succeeds');
    assert.equal(bossRec.group.children.includes(prevSprite), false, 'P0-1: Old Sprite must be removed from rec.group (zero ghost sprite leak)');
    hudBatch.dispose();
  } finally {
    globalThis.document = prevDoc;
  }

  // 3) GPU-instanced combat & world VFX systems stay O(1) Draw Calls + idempotent dispose()
  const fxScene = new THREE.Scene();
  const debris = new DebrisSystem(fxScene, 64);
  debris.burst(10, 1, 10, 64, 1.0, true);
  debris.update(0.05, null);
  assert.equal(debris.batches.length, 3, 'DebrisSystem must render 64 slots through <=3 InstancedMeshes');
  assert.equal(fxScene.children.filter(c => c.isInstancedMesh).length, 3, 'DebrisSystem adds only 3 InstancedMeshes to scene');
  debris.dispose();
  debris.dispose(); // idempotent
  debris.burst(10, 1, 10, 4, 1.0, false); // safe no-op after dispose

  const casingScene = new THREE.Scene();
  const casings = new ShellCasingSystem(casingScene, 48);
  for (let i = 0; i < 20; i++) casings.eject(10 + i * 0.2, 0, 10, 0, 1.25);
  assert.equal(casingScene.children.length, 1, 'ShellCasingSystem must use 1 InstancedMesh');
  assert.equal(casings.inst.count, 20);
  casings.dispose();
  casings.dispose();

  const rippleScene = new THREE.Scene();
  const ripples = new WaterRippleSystem(rippleScene, 40);
  for (let i = 0; i < 15; i++) ripples.spawn(20 + i, 20, 0.3, 1.2, 1.0, 0.25);
  assert.equal(rippleScene.children.length, 1, 'WaterRippleSystem must use 1 InstancedMesh');
  assert.equal(ripples.inst.count, 15);
  assert.ok(ripples.geo.attributes.aAlpha, 'P1-2: WaterRippleSystem must use per-instance aAlpha (no black fade under NormalBlending)');
  ripples.dispose();
  ripples.dispose();

  const partScene = new THREE.Scene();
  const parts = new Particles(partScene, 0.5);
  for (let i = 0; i < 12; i++) {
    parts.scorch(10 + i, 10, 0.8);
    parts.ring(10 + i, 10, 0.2, 1.4, 0xffaa44, 0.4);
  }
  assert.equal(parts.decalInst.count, 12, 'Particles decals must batch in 1 InstancedMesh');
  assert.ok(parts.decalGeo.attributes.aAlpha, 'P2-4: Particles decals must support smooth per-instance aAlpha fade');
  assert.equal(parts.ringInst.count, 12, 'Particles shockwave rings must batch in 1 InstancedMesh');
  parts.dispose();

  // 4) L2 InstancedHealthBarBatch renders 100 damaged unit bars in 1 single Mesh with linear RGB + colorspace_fragment
  const hbScene = new THREE.Scene();
  const hb = new InstancedHealthBarBatch(hbScene, { initialCapacity: 32 });
  assert.ok(hb.mat.fragmentShader.includes('#include <colorspace_fragment>'), 'P1-3: InstancedHealthBarBatch must include <colorspace_fragment> for PostFX HDR parity');
  for (let i = 0; i < 100; i++) {
    hb.submit({ x: i, y: 1.5, z: i, w: 1.0, h: 0.14, hp: 0.6, chip: 0.8, color: '#4da3ff', segs: 4 });
  }
  hb.flush();
  assert.equal(hbScene.children.length, 1, 'InstancedHealthBarBatch must use 1 single Draw Call for 100 bars');
  assert.equal(hb.count, 100);
  assert.equal(hb.geo.instanceCount, 100);
  hb.reset();
  assert.equal(hb.count, 0);
  assert.equal(hb.mesh.visible, false);
  hb.dispose();
  hb.dispose();

  // 5) Tracked vehicle headlights batch into 1 single InstancedMesh & makeTree2 protects wooden branch
  const t2 = makeTree2('standard');
  const branchNode = t2.children.find(c => c.name === 'anim_branch');
  assert.ok(branchNode, 'P1-5: makeTree2 must tag wooden branch as anim_branch so wind does not detach it');
  const hlScene = new THREE.Scene();
  const hlGeo = new THREE.PlaneGeometry(1.9, 1.1);
  const hlTex = new THREE.Texture();
  const fakeHlRen = { scene: hlScene, headlightGeo: hlGeo, headlightTex: hlTex, _headlightAlpha: 0.3 };
  const hlRecs = Array.from({ length: 24 }, (_, i) => {
    const g = new THREE.Group();
    g.position.set(i * 2, 0, 10);
    return { group: g, headlight: { lead: 1.24, colorHex: 0xd8f4ff, visible: true } };
  });
  flushHeadlightBatch(fakeHlRen, hlRecs);
  assert.equal(hlScene.children.length, 1, 'All tracked vehicle headlights must render in 1 single InstancedMesh');
  assert.equal(fakeHlRen.headlightBatch.count, 24);
  disposeHeadlightBatch(fakeHlRen);
  hlGeo.dispose();
  hlTex.dispose();

  // 6) WreckManager collapses charred tank wrecks via optimizeStaticMeshes (<=5 meshes) & disposes _bracketTex cleanly
  const wScene = new THREE.Scene();
  const wm = new WreckManager(wScene);
  const fakeW = {
    wrecks: [{ id: 1, x: 12, y: 12, unitType: 'cheetah', side: 'enemy' }],
    entities: new Map(),
    fog: new Uint8Array(96 * 96).fill(2),
    idx: (x, y) => y * 96 + x,
    spectating: true,
  };
  wm.sync({ world: fakeW, selection: new Set(), groundAt: () => 0, animTime: 1, animDt: 0, particles: null, spawnScorch: null });
  const wreckGroup = wm.meshes.get(1);
  assert.ok(wreckGroup, 'WreckManager creates wreck group');
  assert.ok(countMeshes(wreckGroup) <= 5, `Charred tank wreck must coalesce to <=5 meshes (1 hull + embers + bracket), got ${countMeshes(wreckGroup)}`);
  wm.dispose();
  assert.equal(wm._bracketTex, null, 'P2-1: WreckManager.dispose() must dispose and null _bracketTex');

  // 7) Real-Time Shader Recompile, Immutable Texture & Combat Clarity Regression Guards
  for (const rel of [
    'src/render/renderer.js', 'src/render/fxSync.js', 'src/render/fxRedAlertPack.js',
    'src/render/fxHeroAndSupport.js', 'src/render/fxPowersAndSupers.js', 'src/render/worldScenery.js',
  ]) {
    const src = stripComments(fs.readFileSync(rel, 'utf8'));
    assert.equal(/boomLights\.find\(\s*l\s*=>\s*!l\.visible\s*\)/.test(src), false, `${rel} must never toggle PointLight.visible (causes NUM_POINT_LIGHTS shader recompile storm)`);
    assert.equal(/wildfireLight\.visible\s*=/.test(src), false, `${rel} must never toggle wildfireLight.visible (use intensity=0 instead)`);
  }
  const renSrc = stripComments(fs.readFileSync('src/render/renderer.js', 'utf8'));
  assert.ok(renSrc.includes('checkShaderErrors = false'), 'renderer.js must disable synchronous checkShaderErrors to avoid ANGLE/Metal main-thread stalls');
  const depSrc = stripComments(fs.readFileSync('src/render/deployment.js', 'utf8'));
  assert.ok(depSrc.includes('checkShaderErrors = false') && /if\s*\(\s*closed\s*\)\s*return/.test(depSrc), 'deployment.js must disable checkShaderErrors and stop hangar rAF permanently on close()');
  const modelsSrc = stripComments(fs.readFileSync('src/render/models.js', 'utf8'));
  assert.equal(/t\.clone\(\);\s*c\.needsUpdate\s*=\s*true/.test(modelsSrc), false, 'models.js must never set needsUpdate=true on cloned textures (triggers WebGL2 glTexStorage2D immutable error)');
  const windMatA = applyWorldFog(new THREE.MeshStandardMaterial(), { uFogMap: { value: null }, uFogWorldSize: { value: new THREE.Vector2(96, 96) }, uFogTime: { value: 0 } }, { wind: 0.08, windBase: -0.15 });
  const windMatB = applyWorldFog(new THREE.MeshStandardMaterial(), { uFogMap: { value: null }, uFogWorldSize: { value: new THREE.Vector2(96, 96) }, uFogTime: { value: 0 } }, { wind: 0.14, windBase: 0.42 });
  assert.equal(windMatA.customProgramCacheKey(), windMatB.customProgramCacheKey(), 'worldFogShader must pass wind/windBase via uniforms so all wind foliage shares 1 shader program');
  const idxHtml = fs.readFileSync('index.html', 'utf8');
  assert.ok(/class="diff-btn mode-btn mode-featured active"\s+data-mode="classic"/.test(idxHtml), 'index.html must default to classic Red Alert skirmish mode');
  const aiMatch = createMatch({ seed: 20261228, map: 'standard', mode: GAME_MODES.classic, doctrine: 'prism_div' });
  let rivalIntroCount = 0;
  for (let i = 0; i < 120; i++) {
    aiMatch.tick();
    rivalIntroCount += aiMatch.world.events.filter(e => e.type === 'characterComms' && e.speaker === 'enemy').length;
    aiMatch.world.events.length = 0;
  }
  assert.equal(rivalIntroCount, 1, `Tick-90 rival intro must fire exactly once (no duplicate enemy generals), got ${rivalIntroCount}`);
  const gruntW = createSkirmish(20261229, 'standard', GAME_MODES.classic);
  const g1 = gruntW.addUnit('player', 'rifle', 30, 30);
  const g2 = gruntW.addUnit('player', 'rifle', 31, 30);
  g1.bondPartner = { id: g2.id, nameZh: 'test', nameEn: 'test', kia: false };
  g2.bondPartner = { id: g1.id, nameZh: 'test', nameEn: 'test', kia: false };
  gruntW.events.length = 0;
  gruntW.killEntity(g1);
  assert.equal(g2.bondPartner.kia, true, 'Bonded partner KIA flag must still update');
  assert.equal(gruntW.events.some(e => e.type === 'characterComms'), false, 'Lv0 grunt death must NOT spam melodramatic comrade-fallen EVA radio popups');
});

test('ARCH-13: Authoritative Backend server/ Domain DAG, Acyclicity, 1,100-LOC Ceiling, Single WS Gateway & Sim Broadcast Purity', () => {
  const SERVER_DIR = 'server';
  const serverFiles = walkJs(SERVER_DIR, { recursive: true, excludeDirs: ['server/tests'] });
  assert.ok(serverFiles.length >= 20, `expected >=20 modular backend files under server/, found ${serverFiles.length}`);

  // 1) Universal 1,100-LOC modularity ceiling across 100% of server/**/*.mjs
  const SERVER_LOC_CEILING = 1100;
  for (const full of serverFiles) {
    const lines = fs.readFileSync(full, 'utf8').split('\n').length;
    assert.ok(lines <= SERVER_LOC_CEILING, `${full} exceeded server/ 1,100-LOC modularity ceiling (${lines})`);
  }

  // 2) Strict backend domain DAG + ZERO browser-only src/* imports
  const forbidBrowser = [/\/render\//, /\/render3d\//, /\/ui\//, /\/input\//, /\/audio\//, /\/app\//, /\/i18n\//, /vendor\/three/];
  const domainForbids = [
    { prefix: path.normalize('server/shared'), forbid: [/\/arena\//, /\/anchor\//, /\/live\//, /\/src\//, /agentServer\.mjs$/, /lanServer\.mjs$/] },
    { prefix: path.normalize('server/live'), forbid: [/\/anchor\//, /\/arena\//, /agentServer\.mjs$/, /lanServer\.mjs$/] },
    { prefix: path.normalize('server/anchor'), forbid: [/\/live\//, /agentServer\.mjs$/, /lanServer\.mjs$/] },
    { prefix: path.normalize('server/arena'), forbid: [/\/live\//, /\/anchor\//, /agentServer\.mjs$/, /lanServer\.mjs$/] },
  ];

  const graph = new Map();
  for (const full of serverFiles) {
    const src = fs.readFileSync(full, 'utf8');
    const imps = extractImports(src);
    const resolvedLocal = [];
    for (const imp of imps) {
      for (const re of forbidBrowser) {
        assert.equal(re.test(imp), false, `${full} violates server isolation: imports browser module "${imp}"`);
      }
      for (const { prefix, forbid } of domainForbids) {
        if (full.startsWith(prefix + path.sep)) {
          for (const re of forbid) {
            assert.equal(re.test(imp), false, `${full} violates server/ domain DAG: imports "${imp}"`);
          }
        }
      }
      if (imp.startsWith('.')) {
        const target = path.normalize(path.join(path.dirname(full), imp));
        assert.ok(fs.existsSync(target), `${full} has broken relative import "${imp}" -> ${target}`);
        if (target.startsWith(path.normalize(SERVER_DIR) + path.sep)) resolvedLocal.push(target);
      }
    }
    graph.set(full, resolvedLocal);

    // Single RFC 6455 WebSocket implementation law & canonical state enum law
    if (full !== path.normalize('server/shared/wsFrame.mjs')) {
      const clean = stripComments(src);
      assert.equal(/function\s+attachWebSocket\s*\(/.test(clean), false, `${full} duplicates attachWebSocket (must import server/shared/wsFrame.mjs)`);
      assert.equal(clean.includes('258EAFA5-E914-47DA-95CA-C5AB0DC85B11'), false, `${full} duplicates WS_MAGIC (must import server/shared/wsFrame.mjs)`);
    }
    if (full !== path.normalize('server/shared/states.mjs') && full !== path.normalize('server/lanServer.mjs')) {
      const clean = stripComments(src);
      assert.equal(/\bstatus\s*[!=]==?\s*['"](waiting|running|ended|deleted)['"]/.test(clean), false, `${full} uses bare RoomStatus string (must import ROOM_STATUS from server/shared/states.mjs)`);
      assert.equal(/\b(?:phase|directorPhase)\s*(?:\|\||[!=]==?)\s*['"](CALM|TENSION|CLASH|CLIMAX)['"]/.test(clean), false, `${full} uses bare DirectorPhase string (must import DIRECTOR_PHASE from server/shared/states.mjs)`);
    }
  }

  // 3) Strictly acyclic ESM graph across server/**/*.mjs
  const visiting = new Set();
  const visited = new Set();
  function dfs(node, trail) {
    visiting.add(node);
    for (const next of graph.get(node) || []) {
      if (visiting.has(next)) {
        assert.fail(`Circular ESM dependency in server/: ${[...trail, next].join(' -> ')}`);
      }
      if (!visited.has(next)) dfs(next, [...trail, next]);
    }
    visiting.delete(node);
    visited.add(node);
  }
  for (const node of graph.keys()) {
    if (!visited.has(node)) dfs(node, [node]);
  }

  // 4) Pure sim boundary & thin CLI launchers in scripts/
  assert.equal(fs.existsSync('src/sim/broadcastCaster.js'), false, 'broadcastCaster must live in server/arena/, not src/sim/');
  for (const launcher of ['scripts/agent-server.mjs', 'scripts/lan-server.mjs', 'scripts/mcp-server.mjs']) {
    const lines = fs.readFileSync(launcher, 'utf8').split('\n').length;
    assert.ok(lines <= 40, `CLI launcher ${launcher} must stay thin (<=40 LOC), got ${lines}`);
  }
});

test('ARCH-14: Multi-Game Platform Reuse & Strict Game-Cartridge Isolation Law (packages/ vs games/)', async () => {
  const pkgFiles = walkJs('packages', { recursive: true })
    .filter(p => !p.includes(`${path.sep}tests${path.sep}`));
  assert.ok(pkgFiles.length >= 6, `expected >=6 platform modules in packages/, found ${pkgFiles.length}`);

  // 1) Platform layer (packages/) MUST NEVER import games/, apps/, server/, examples/, or game-specific src/* layers
  const forbidInPlatform = [
    /(?:^|\/)games\//,
    /(?:^|\/)apps\//,
    /(?:^|\/)server\//,
    /(?:^|\/)examples\//,
    /\/src\/(?:sim|data|render|ui|input|audio|i18n|app|meta)\//,
    /\/src\/(?:config|main)\.js$/,
  ];
  for (const full of pkgFiles) {
    const src = fs.readFileSync(full, 'utf8');
    const isRender3d = full.endsWith(`${path.sep}render3d.js`);
    for (const imp of extractImports(src)) {
      for (const re of forbidInPlatform) {
        assert.equal(re.test(imp), false, `${full} violates one-way platform law: imports "${imp}"`);
      }
      if (!isRender3d) {
        assert.equal(/vendor\/three|\/render3d\//.test(imp), false, `${full} must stay Three.js-free (use packages/platform-core/render3d.js)`);
      }
    }
    for (const id of FORBIDDEN_GAME_LITERALS) {
      const litRe = new RegExp(`['"\`]${id}['"\`]`, 'i');
      assert.equal(litRe.test(src), false, `${full} leaks forbidden Red Alert literal "${id}" into platform layer`);
    }
  }

  // 2) Strict cross-game isolation: games/<A>/** MUST NEVER import games/<B>/**
  const gameDirs = fs.readdirSync('games', { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'tests')
    .map(d => d.name);
  assert.ok(gameDirs.includes('red-alert') && gameDirs.includes('star-rift') && gameDirs.includes('dune-rts'), 'Expected red-alert, star-rift and dune-rts cartridges under games/');
  const SHARED_FUTURE_WAR_SIM = new Set(['red-alert', 'star-rift']);
  for (const gameId of gameDirs) {
    const files = walkJs(path.join('games', gameId), { recursive: true });
    assert.ok(files.length >= 1, `games/${gameId} must contain at least cartridge.js`);
    for (const full of files) {
      const src = fs.readFileSync(full, 'utf8');
      for (const imp of extractImports(src)) {
        assert.equal(/(?:^|\/)apps\//.test(imp), false, `${full} violates one-way law: games/ must never import apps/ ("${imp}")`);
        for (const other of gameDirs) {
          if (other === gameId) continue;
          assert.equal(
            new RegExp(`(?:^|/)games/${other}(?:/|$)`).test(imp),
            false,
            `${full} violates cross-game isolation: games/${gameId} must never import games/${other} ("${imp}")`,
          );
        }
        // Independent games (dune-rts and future non-Future-War titles) must NEVER import Red Alert L3/L4 modules!
        if (!SHARED_FUTURE_WAR_SIM.has(gameId)) {
          assert.equal(
            /\/src\/(?:sim|data|render|ui|input|audio|i18n|app|meta)\/|\/src\/(?:config|main)\.js$/.test(imp),
            false,
            `${full} violates game isolation: independent cartridge "${gameId}" imports Red Alert module "${imp}"`,
          );
        }
      }
    }
  }

  // 3) Central registry validates all cartridges & anti-cheat command allowlists
  const { GAME_REGISTRY } = await import('../games/registry.js');
  const { validateGameCartridge } = await import('../packages/platform-core/cartridgeContract.js');
  const listed = GAME_REGISTRY.list();
  assert.ok(listed.length >= 3, 'Expected >=3 registered games in GAME_REGISTRY');
  for (const item of listed) {
    const cart = GAME_REGISTRY.get(item.id);
    assert.ok(validateGameCartridge(cart), `Cartridge "${item.id}" failed contract validation`);
  }
});

test('ARCH-15: Channel Apps Isolation (apps/), ModePlugin Star-Rift Decoupling & Multi-Flavor Android Parity', async () => {
  // 1) Channel apps one-way isolation
  assert.ok(fs.existsSync('apps/web-game/index.html') && fs.existsSync('apps/web-game/launcher.js'), 'apps/web-game channel app missing');
  assert.ok(fs.existsSync('apps/arena-studio/index.mjs'), 'apps/arena-studio channel app missing');
  assert.ok(fs.existsSync('apps/android-apk/flavors.json'), 'apps/android-apk flavors manifest missing');

  for (const full of walkJs('apps/web-game', { recursive: true })) {
    const src = fs.readFileSync(full, 'utf8');
    for (const imp of extractImports(src)) {
      assert.equal(/(?:^|\/)server\//.test(imp), false, `${full} violates channel boundary: web-game must not import server/`);
    }
  }
  for (const full of walkJs('apps/arena-studio', { recursive: true })) {
    const src = fs.readFileSync(full, 'utf8');
    for (const imp of extractImports(src)) {
      assert.equal(/\/src\/(?:render|ui|input|app)\//.test(imp), false, `${full} violates channel boundary: arena-studio must not import browser UI/3D`);
    }
  }

  // 2) Core simulation decoupled from hardcoded Star Rift branches via L2 ModePlugin
  const decoupledSimFiles = [
    'src/sim/worldCore.js',
    'src/sim/worldPipeline.js',
    'src/sim/combat.js',
    'src/sim/battleObjectives.js',
    'src/sim/powers.js',
    'src/sim/rewards.js',
    'src/sim/doctrines.js',
  ];
  for (const rel of decoupledSimFiles) {
    const raw = fs.readFileSync(rel, 'utf8');
    const clean = stripComments(raw);
    assert.equal(/\.rift\b/.test(clean), false, `${rel} regressed hardcoded .rift check (must use world.modePlugin / world.hasFeature)`);
    for (const imp of extractImports(raw)) {
      assert.equal(/\.\/rift(?:State)?\.js$/.test(imp), false, `${rel} must not directly import ${imp} (use ModePlugin)`);
    }
  }

  // 3) Android flavors.json <-> Gradle build.gradle.kts <-> build.mjs parity
  const flavorsCfg = JSON.parse(fs.readFileSync('apps/android-apk/flavors.json', 'utf8'));
  const gradle = fs.readFileSync('android/app/build.gradle.kts', 'utf8');
  const { GAME_BUILD_PROFILES } = await import('../scripts/build.mjs');
  const seenAppIds = new Set();
  for (const gameId of ['red-alert', 'star-rift', 'dune-rts']) {
    const f = flavorsCfg.flavors[gameId];
    assert.ok(f, `apps/android-apk/flavors.json missing flavor for "${gameId}"`);
    assert.ok(GAME_BUILD_PROFILES[gameId], `scripts/build.mjs missing build profile for "${gameId}"`);
    assert.ok(gradle.includes(`create("${f.gradleFlavor}")`), `build.gradle.kts missing productFlavor "${f.gradleFlavor}"`);
    assert.ok(gradle.includes(`applicationId = "${f.applicationId}"`), `build.gradle.kts missing applicationId "${f.applicationId}"`);
    assert.equal(seenAppIds.has(f.applicationId), false, `Duplicate Android applicationId "${f.applicationId}"`);
    seenAppIds.add(f.applicationId);
  }
});

test('ARCH-16: 5-System Multi-System Kernel Map, Vendored Validator & CI Strict Alignment Gate', () => {
  // 1) Root system map + all 5 sub-system kernels, rendered views & executable acceptance suites exist
  const required = [
    'kernel.yaml',
    'KERNEL.md',
    '.kernel-map/bin/kernel_model.py',
    '.kernel-map/bin/check_alignment.py',
    '.kernel-map/kernel.schema.json',
    'src/kernel.yaml',
    'src/KERNEL.md',
    'src/tests/acceptance/rtsCoreAcceptance.test.mjs',
    'packages/kernel.yaml',
    'packages/KERNEL.md',
    'packages/tests/acceptance/platformLayerAcceptance.test.mjs',
    'games/kernel.yaml',
    'games/KERNEL.md',
    'games/tests/acceptance/gameCartridgesAcceptance.test.mjs',
    'server/kernel.yaml',
    'server/KERNEL.md',
    'server/tests/acceptance/liveArenaAcceptance.test.mjs',
    'apps/kernel.yaml',
    'apps/KERNEL.md',
    'apps/tests/acceptance/channelAppsAcceptance.test.mjs',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(rel), `Missing required Phase 3 kernel artifact: ${rel}`);
  }

  // 2) Root map registers all 5 formal systems and CI workflow locks `npm run kernel:check`
  const rootMap = fs.readFileSync('kernel.yaml', 'utf8');
  for (const sysId of ['rts_core:', 'platform_layer:', 'game_cartridges:', 'live_arena:', 'channel_apps:']) {
    assert.ok(rootMap.includes(sysId), `Root kernel.yaml missing formal system "${sysId}"`);
  }
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.ok(ci.includes('npm run kernel:check'), 'CI workflow must enforce 5-system kernel-map --strict gate');

  // 3) Live deterministic validation & strict alignment across all 5 systems (zero errors, zero gaps, zero violations)
  const val = spawnSync('python3', ['-B', '.kernel-map/bin/kernel_model.py', 'validate', '--root', '.'], { encoding: 'utf8' });
  assert.equal(val.status, 0, `kernel_model.py validate failed:\n${val.stdout}\n${val.stderr}`);
  const chk = spawnSync('python3', ['-B', '.kernel-map/bin/check_alignment.py', '--root', '.', '--strict', '--no-commands'], { encoding: 'utf8' });
  assert.equal(chk.status, 0, `check_alignment.py --strict failed:\n${chk.stdout}\n${chk.stderr}`);
  assert.match(chk.stdout, /内核对齐检查：对齐/, `Expected strict alignment verdict, got:\n${chk.stdout}`);
});
