# RTS Engine & Game Layered Architecture

This repository follows a strict **5-Layer Commercial RTS Architecture (Definition 1)** separating a game-agnostic platform/transport layer and reusable RTS engine core from declarative game schemas and Red Alert game modules.

## Layer Map & Dependency DAG

```text
L4  Game-Specific App & Subsystems         src/main.js, src/app/*, src/render/*, src/sim/*, src/audio*.js
       │ depends on (downward only)
       ▼
L3  Game Data & Declarative Registries     src/data/*, src/config.js, src/i18nCatalog.js, assets/*
       │ plugs into
       ▼
L2  Reusable Framework & 3D Toolkit        src/engine/{capabilities,commandBus,systemPipeline,eventBus,
                                           hudController,fxRegistry,audioRegistry,contracts,indicatorSystem,
                                           tetherSystem,alertRegistry,manualRenderer,proceduralTextures}.js,
                                           src/engine/render3d/{decalBatch,meshOptimizer,postfx,particles}.js
       │ depends on
       ▼
L1  Pure Deterministic Engine Core         src/engine/{prng,gameLoop,replayCore,spatial,pathfind,
                                           visibility,lockstepCore,simCore}.js (0 Red Alert imports)
       │ runs on
       ▼
L0  Platform & Network Transport Layer     src/platform/{storage,runtime,index}.js,
                                           src/net/{lanClient,p2pClient}.js (0 Red Alert imports)
```

## System Interfaces (`src/engine/`)

| Engine Module | Exported Interface | Responsibility |
|---|---|---|
| `src/platform/storage.js` | `createStorageAdapter` | L0 single-gateway KV persistence adapter (Web / Tauri / Electron / Headless; zero raw `localStorage` elsewhere) |
| `src/platform/runtime.js` | `QUALITY_PRESETS`, `detectPlatform`, `resolveQualityTier`, `createSettingsStore`, `toggleFullscreen`, `copyToClipboard` | L0 runtime hardware tiering, settings store, fullscreen & clipboard helpers |
| `src/net/{lanClient,p2pClient}.js` | `LanClient`, `P2pClient` | Pure L0/L1 WebSocket & WebRTC lockstep multiplayer transport (0 Red Alert / i18n imports) |
| `src/engine/render3d/{decalBatch,meshOptimizer,postfx,particles}.js` | `GroundDecalBatch`, `optimizeStaticMeshes`, `PostFX`, `Particles` | Pure L2 Three.js 3D rendering toolkit (GPU instanced decals, geometry merge, bloom/shockwave post-FX, 3-layer particle pools + full `dispose()`) |
| `src/engine/prng.js` | `mulberry32`, `dist`, `dist2`, `clamp`, `lerp`, `angleDiff` | Pure seeded deterministic PRNG & vector math |
| `src/engine/gameLoop.js` | `createFixedStepAccumulator` | Pure fixed-timestep simulation accumulator decoupled from render frame rate |
| `src/engine/replayCore.js` | `createReplayRecorder`, `createReplayPlayerCore`, `encodeBase64Url` | Pure deterministic command replay recorder, player & random-access seek |
| `src/engine/spatial.js` | `rebuildSpatialIndex`, `indexEntity`, `forEachInRadius` | Pure 8×8 deterministic spatial hash grid with pluggable per-tick tag hooks |
| `src/engine/pathfind.js` | `findPath`, `nearestOpen` | Pure 8-way A* pathfinding & open-tile snapping |
| `src/engine/visibility.js` | `sightRowsFor`, `computeVisionGrid` | Pure cached circular line-of-sight Fog-of-War grid solver |
| `src/engine/lockstepCore.js` | `computeWorldHash`, `createLockstepCore` | Pure FNV-1a world state checksum & deterministic lockstep turn buffer |
| `src/engine/capabilities.js` | `CapabilityRegistry` | Declarative unit/building role & trait schema replacing hardcoded `.type ===` |
| `src/engine/commandBus.js` | `CommandRegistry` | Deterministic command routing + composable middleware (`use(..., { prepend })`) |
| `src/engine/systemPipeline.js` | `SystemPipeline` | Ordered, phase-grouped, toggleable & profilable system execution (Sim + Render) |
| `src/engine/eventBus.js` | `EventBus` | Synchronous deterministic pub/sub + wildcard + bounded ring-buffer telemetry |
| `src/engine/hudController.js` | `HudPanelRegistry` | Cadence-controlled HUD panel lifecycle (`mount`, `update`, `refreshLanguage`, `dispose`) |
| `src/engine/fxRegistry.js` | `FxRegistry`, `createFxRegistry` | Declarative 3D VFX lifecycle registry (`init`, `update`, `dispose`) + middleware |
| `src/engine/audioRegistry.js` | `AudioEventRegistry`, `createAudioEventRegistry` | Declarative audio event routing + composable middleware on `AudioHost` |
| `src/engine/contracts.js` | `ENGINE_CONTRACTS`, `assertContract` | Formal structural contracts (`SimWorld`, `RenderHost`, `HudHost`, `InputHost`, `AudioHost`) |
| `src/engine/indicatorSystem.js` | `TacticalIndicatorRegistry`, `SharedIndicatorGeoPool`, `applyVisualBudget` | 3D indicator rules, zero-leak geometry pooling & per-frame visual density budgeting |
| `src/engine/tetherSystem.js` | `TetherBeamRegistry` | Priority-sorted 3D support/relay beam provider registry |
| `src/engine/alertRegistry.js` | `TacticalAlertRegistry` | Priority-sorted, deduplicated HUD tactical alert rules |
| `src/engine/proceduralTextures.js` | Texture factories | Headless-safe procedural 2D canvas decals & shared tactical badge textures |
| `src/engine/manualRenderer.js` | `renderStructuredManualHtml`, `bindManualTabs` | Data-driven multi-tab Field Manual renderer |
| `src/engine/simCore.js` | Unified L1/L2 barrel | Zero-Red-Alert entrypoint for building any independent RTS title on top of the engine |

## Modular L4 Subsystem Map (All Modules < 2,000 LOC)

### Simulation (`src/sim/`)
- **`worldCore.js` (~966 LOC)** + **`world.js` (11 LOC facade)**: `SimWorld` state container, entity lifecycle (`addUnit`/`addBuilding`/`killEntity`), diplomacy, `fogAt()`, and per-world `commands`/`pipeline`/`bus`. Separating `worldCore.js` from `mapGen.js` guarantees a strict acyclic ESM graph.
- **`commandHandlers.js`**: Factory `createRedAlertCommands()` registering all 52 simulation commands per-world on L2 `CommandRegistry` (zero shared singleton middleware leaks).
- **`worldPipeline.js`**: 6-phase deterministic L2 `SystemPipeline` (`pre` → `entities` → `monitors` → `combat_world` → `support` → `post`).
- **`production.js`**: Tech prereqs, load-balanced queues, building placement, power-shedding, repair-all & selling.
- **`unitOrders.js`**: Tactical movement, pooled separation grid, formations, patrol/stance/escort, field repair, capture & deploy orders.
- **`mapGen.js`**: Procedural skirmish map generation (`createSkirmish`) & Elite/Apex start presets.
- **`spatial.js`, `pathfind.js`, `visibility.js`, `lockstep.js`**: Thin Red Alert adapters delegating directly to pure L1 `src/engine/*`.
- **`combat.js`, `combatTactics.js`, `economy.js`, `ai.js`, `garrison.js`, `powers.js`, `doctrines.js`, `rewards.js`, `mines.js`, `terrainOps.js`, `teamplay.js`, `environment.js`, `chronicle.js`, `tricks.js`, `rift.js`, `riftState.js`, `survival.js`, `campaign.js`**: Domain-isolated gameplay systems (0 circular imports).

### 3D Rendering (`src/render/`)
- **`renderer.js` (1,249 LOC)**: `RenderHost` WebGL scene, lighting/biome, camera controller, context recovery & L2 `renderPipeline`.
- **`renderPipeline.js`**: 5-phase L2 `SystemPipeline` (`camera` → `world_sync` → `overlays` → `post_sync` → `present`).
- **`worldScenery.js`**: Biome props (`buildDeco`), bridges (`buildBridges`/`syncBridges`), craters, ore depletion & wildfires.
- **`entitySync.js` (~1,349 LOC)** & **`entityAnimation.js` (~595 LOC)**: 3D entity mesh lifecycle, GLB hot-upgrade, build VFX, equipment animations, battle smoke, selection rings & overhead stack layout.
- **`entityIndicators.js`** & **`battlefieldOverlays.js`**: L2 `SharedIndicatorGeoPool` + `applyVisualBudget` ground indicators, tethers, superweapon aftermaths & burning patches.
- **`fxSync.js` (~385 LOC)**, **`fxRedAlertPack.js`** (31 core FX types on L2 `FxRegistry`), **`fxPowersAndSupers.js`** & **`decalBatch.js`** (thin facade over L2 `src/engine/render3d/decalBatch.js`): Projectiles, declarative L2 `FxRegistry` plug-in dispatch, superweapon shaders, air crashes, and 3-draw-call GPU `InstancedMesh` ground decals (`scorchBatch`, `moltenBatch`, `trackBatch` — -99% decal draw calls).
- **`tacticalHelpers.js`**: Order/queue lines, formation previews, range rings, crater cover, team pings, smoke clouds, danger telegraphs & mines.

### App Shell, HUD, Input & Audio
- **`main.js` (~910 LOC)** + **`src/app/{lobbyShell,saveController,replayController,careerAndKeybinds,techTreeModal}.js`**: Thin composition root & fixed-step frame pump orchestrating 5 acyclic L4 app-shell controllers.
- **`ui.js` (~637 LOC)** + **`hudBindings.js`** + **`hudPanels.js`** (`HudPanelRegistry`) + **`hudModes.js`** + **`hudMeta.js`** + **`hudSelectors.js`** + **`hudTooltips.js`**: Clean acyclic separation of DOM bindings, mode overlays, shared meta helpers, pure selectors, HTML tooltips & L2 panel controllers with full `UI.destroy()` teardown.
- **`input.js` (~1,242 LOC)** + **`selectionShortcuts.js`** + **`hotkeyRouter.js`**: Pointer/touch/minimap/camera controller separated from tactical selection macros & keyboard routing.
- **`audio.js` (~971 LOC)** + **`audioSynth.js`** + **`src/data/{audioCatalog,audioEventRules}.js`**: Acyclic WebAudio mixer powered by L2 `AudioEventRegistry` + L3 declarative event pack, 36-voice SFX polyphony cap, spatial panner, sample/voice bus & full `Sound.destroy()`.

## Non-Negotiable Architecture Laws (Enforced by `test/arch-guardrails.mjs`)

1. **`ARCH-1` Pure L1/L2 Engine Purity**: `src/engine/` (`>= 21` modules) has ZERO Red Alert entity literals and ZERO imports into `src/sim/`, `src/data/`, `config.js`, `i18n*`, `src/render/`, or `src/audio*`.
2. **`ARCH-2` Universal 2,000-LOC Modularity Law**: Strict line ceilings on every orchestrator (`main.js <= 1000`, `renderer.js <= 1450`, `entitySync.js <= 1450`, `fxSync.js <= 450`, `ui.js <= 700`, `worldCore.js <= 1100`, `world.js <= 40`, `input.js <= 1350`, `audio.js <= 1100`) AND a permanent **2,000-LOC universal ceiling across 100% of `src/**/*.js`** with zero exceptions.
3. **`ARCH-3` Capability-Driven Ratchets**: Strict `.type ===` ceilings on BOTH orchestrators (`worldCore.js`, `renderer.js`, `input.js`, `audio.js`, `production.js` at `0`; `ui.js` at `1`) AND extracted sibling modules (`unitOrders.js`, `hudPanels.js`, `entitySync.js`, `ai.js`, `tacticalUx.js`).
4. **`ARCH-4` Simulation & Engine Determinism**: Zero `Math.random()`, `performance.now()`, or `Date.now()` across `src/sim/` & `src/engine/` (`Date.now()` permitted only for save metadata in `src/sim/replay.js` / `snapshot.js`).
5. **`ARCH-5` Live Combat EN i18n Purity**: All `COMBO_TIERS` banners and 3D floating combat streaks translate cleanly to English with zero CJK leaks.
6. **`ARCH-6` 5-Layer Dependency DAG**: `src/sim/` never imports `src/render/`, `audio*`, or `i18n*`; `src/net/` never imports `src/render/`, `audio*`, `i18n*`, `config.js`, `src/sim/`, or `src/data/`; `src/data/` never imports `renderer.js`, `ui.js`, or `audio*`.
7. **`ARCH-7` System Interface Contracts & Real Red Alert Migration**: Runtime verification that `World`, `Renderer`, `UI`, `Input`, and `Sound` satisfy `ENGINE_CONTRACTS` (including `destroy()`), maintain per-world isolated `CommandRegistry` instances, genuinely register Red Alert's 31 FX types on L2 `FxRegistry` + 55+ events on L2 `AudioEventRegistry`, and delegate `src/sim/replay.js` onto L1 `createReplayRecorder` + `createReplayPlayerCore`.
8. **`ARCH-8` Strictly Acyclic ESM Import Graph**: Recursive static DFS verifier asserting **0 circular ESM dependencies** across every file under `src/**/*.js`.
9. **`ARCH-9` Cross-Game Isolation & Bit-Exact Replay Proof**: Verifies the playable second RTS (`examples/dune-rts/`) has **ZERO Red Alert imports** and runs live deterministic Spice harvesting, Shai-Hulud Sandworm breaches, and bit-exact L1 replay parity strictly on `src/engine/simCore.js`.
10. **`ARCH-10` Pure L0 Platform, L0/L1 Net, L2 3D Toolkit & Single-Gateway Storage Law**: Verifies `src/platform/`, `src/net/`, and `src/engine/render3d/` have zero Red Alert literals/imports, AND enforces **ZERO raw `localStorage`** calls anywhere in `src/**/*.js` outside `src/platform/storage.js`.

## Reusing the Engine for a New RTS Title

Proven both headlessly (`test/engine-foundation.mjs` & `ARCH-9`) AND as a **playable browser RTS (`examples/dune-rts/index.html` — *Dune: Spice Frontier*)** running strictly on `src/engine/simCore.js` with zero Red Alert imports:
1. Import `src/engine/simCore.js` untouched.
2. Author a game-specific `src/data/` pack registering capabilities, commands, tick/render pipelines, 3D indicators, tether beams, HUD alerts, HUD panels, and tabbed manual content.
3. Supply new 3D models, audio clips, and map generators under `assets/` and `src/sim/mapGen.js`.
