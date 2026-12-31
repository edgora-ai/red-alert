# RTS Engine & Game Layered Architecture

This repository follows a strict **5-Layer Commercial RTS Architecture (Definition 1)** separating a game-agnostic platform/transport layer and reusable RTS engine core from declarative game schemas and Red Alert game modules.

## Layer Map & Dependency DAG

```text
L4  Game-Specific App & Domain Subsystems  src/main.js, src/app/*, src/sim/*, src/render/* (3D WebGL scene),
                                           src/ui/* (pure DOM/2D HUD & Minimap — 0 direct/transitive Three.js),
                                           src/input/*, src/audio/*, src/i18n/*
       │ depends on (downward only)
       ▼
L3  Game Data & Declarative Registries     src/data/{gameConstants,unitCatalog,buildingCatalog,modeCatalog,
                                           entityTraits,sidePalette,unitIdentity,biomePalettes,
                                           indicatorSpecs,tetherProviders,alertRules,doctrineProtocols,
                                           manualData,audioCatalog,audioEventRules}.js,
                                           src/config.js (thin barrel), assets/*
       │ plugs into
       ▼
L2  Reusable Framework & 3D Toolkit        src/engine/{capabilities,commandBus,systemPipeline,eventBus,
                                           hudController,fxRegistry,audioRegistry,audioMixer,contracts,
                                           indicatorSystem,tetherSystem,alertRegistry,manualRenderer,
                                           minimapCore,rtsSelectionInput,proceduralTextures}.js,
                                           src/engine/render3d/{decalBatch,meshOptimizer,postfx,particles,
                                           rtsCamera,gltfAssetCache,worldFogShader,terrainHeightfield,
                                           sceneDisposal,instancedBatcher,healthBarBatch,index}.js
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
| `src/engine/render3d/{decalBatch,meshOptimizer,postfx,particles,rtsCamera,gltfAssetCache,worldFogShader,terrainHeightfield,sceneDisposal,instancedBatcher,healthBarBatch}.js` | `GroundDecalBatch`, `optimizeStaticMeshes`, `PostFX`, `Particles`, `RtsCameraController`, `GltfAssetCache`, `createWorldFog`/`applyWorldFog`, `fbm`/`tileNoise`/`blurScalarField`/`sampleHeightGrid`/`buildNormalTextureFromHeight`, `disposeObject3D`, `InstancedModelBatch`/`InstancedModelBatcher`, `InstancedHealthBarBatch` | Pure L2 Three.js 3D rendering toolkit (GPU instanced decals/scorch/rings, vertex-color PBR mesh coalescing, bloom/shockwave post-FX, 3-layer particles, damped RTS orbital camera & ground raycast, GLB grounding/caching, GPU world-space Fog-of-War shader, deterministic terrain heightfield & tileable normal-map synthesis, shared-safe recursive scene disposal, hierarchical multi-part `InstancedMesh` batching, and 1-draw-call GPU billboard health bars) |
| `src/engine/audioMixer.js` | `createAudioBusGraph`, `computeSpatialMix`, `makeAcousticIR`, `makeSoftClipCurve`, `makeWhiteNoiseBuffer`, `makePinkNoiseBuffer` | Pure L2 deterministic 4-bus commercial WebAudio mixer (SFX/Ambience/Music/Voice + convolution reverb + 3D spatial pan/air-absorption) |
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
| `src/engine/minimapCore.js` | `paintTileRunLayer`, `projectClientToWorld`, `drawViewportQuad`, `drawFocusPings`, `drawMinimapBlips`, `createMinimapCore` | Pure L2 2D tactical minimap engine (run-length offscreen terrain/fog caching, pointer/drag/command routing, frustum viewport & focus pings — shared by Red Alert & Dune RTS) |
| `src/engine/rtsSelectionInput.js` | `createControlGroupManager`, `pickEntityAtPoint`, `selectEntitiesInMarquee`, `computeCentroid`, `computeCameraPanWorldDelta` | Pure L2 deterministic RTS control-group (`1..9` assign/append/steal/reinforce/double-tap), picking, marquee selection & yaw-aligned camera pan primitives |
| `src/engine/manualRenderer.js` | `renderStructuredManualHtml`, `bindManualTabs` | Data-driven multi-tab Field Manual renderer |
| `src/engine/simCore.js` | Unified L1/L2 barrel | Zero-Red-Alert entrypoint for building any independent RTS title on top of the engine |

## Modular L4 Subsystem Map (All Modules < 2,000 LOC)

### Simulation (`src/sim/`)
- **`worldCore.js` (~963 LOC)** + **`simQueries.js` (~60 LOC)** + **`world.js` (11 LOC facade)**: `SimWorld` state container, formal read-only `world.queries` gateway, entity lifecycle (`addUnit`/`addBuilding`/`killEntity`), diplomacy, `fogAt()`, unified `getObserverVisionGrid()`, and per-world `commands`/`pipeline`/`bus` (zero `voiceCatalog`/`sfxCatalog` imports; unit voice grouping lives in L3 `src/data/entityTraits.js`). Separating `worldCore.js` from `mapGen.js` guarantees a strict acyclic ESM graph.
- **`commandHandlers.js`**: Factory `createRedAlertCommands()` registering all 52 simulation commands per-world on L2 `CommandRegistry` (zero shared singleton middleware leaks).
- **`worldPipeline.js`**: 6-phase deterministic L2 `SystemPipeline` (`pre` → `entities` → `monitors` → `combat_world` → `support` → `post`).
- **`production.js`**: Tech prereqs, load-balanced queues, building placement, power-shedding, repair-all & selling.
- **`unitOrders.js` (~842 LOC)** + **`unitMotion.js` (~468 LOC)**: Acyclic split of tactical unit commands, formations & rally points (`unitOrders.js`) from deterministic pathing, pooled separation, patrol/stance/escort, movement/crush, field repair & capture (`unitMotion.js`).
- **`mapGen.js`**: Procedural skirmish map generation (`createSkirmish`) & Elite/Apex start presets.
- **`spatial.js`, `pathfind.js`, `visibility.js`, `lockstep.js`**: Thin Red Alert adapters delegating directly to pure L1 `src/engine/*`.
- **`ai.js` (~785 LOC)** + **`aiTacticalScorers.js` (~186 LOC)** + **`aiTactics.js` (~585 LOC)**: Modular deterministic Commander AI splitting pure tactical scorers/personalities and micro routines cleanly from macro/production/wave orchestration.
- **`combat.js`, `combatTactics.js`, `economy.js`, `garrison.js`, `powers.js`, `doctrines.js`, `rewards.js`, `mines.js`, `terrainOps.js`, `teamplay.js`, `environment.js`, `chronicle.js`, `tricks.js`, `rift.js`, `riftState.js`, `survival.js`, `campaign.js`**: Domain-isolated gameplay systems (0 circular imports).

### 3D Rendering (`src/render/` — WebGL/Three.js Scene & Hangar Preview, Zero Input/Audio/HUD)
- **`renderer.js` (~1,406 LOC)** & **`deployment.js`**: `RenderHost` WebGL scene, lighting/biome, L2 `RtsCameraController` & `createDisposableBag` delegation, WebGL context-loss recovery banner, 3D orbital deployment preview canvas host & L2 `renderPipeline`.
- **`assetLoader.js`** & **`terrain.js` (~861 LOC)** + **`biomePalettes.js`** + **`terrainField.js`**: Thin Red Alert adapters delegating GLB grounding/caching to L2 `GltfAssetCache`, world-space Fog-of-War shaders to L2 `worldFogShader.js`, biome palettes to L3 `src/data/biomePalettes.js`, and deterministic noise/field-blur/heightfield-sampling/normal-map synthesis to L2 `terrainHeightfield.js`.
- **`renderPipeline.js`**: 5-phase L2 `SystemPipeline` (`camera` → `world_sync` → `overlays` → `post_sync` → `present`).
- **`worldScenery.js` (~898 LOC)** + **`bridgeScenery.js` (~447 LOC)**: Biome props (`buildDeco`), persistent craters, ore depletion & wildfires separated cleanly from destructible/rebuildable river bridges.
- **`entitySync.js` (~886 LOC)** + **`entityLifecycle.js` (~517 LOC)** + **`unitBatches.js` (~46 LOC)** + **`entityAnimation.js` (~595 LOC)**: Acyclic 3D entity frame sync separated from entity creation/status-overlays/GLB-upgrade/flash/disposal (`entityLifecycle.js`, backed by L2 `disposeObject3D` & `cloneInstanceMaterial`) and thin `UnitBatches` adapter (extending L2 `InstancedModelBatcher`).
- **`entityIndicators.js`** & **`battlefieldOverlays.js`**: L2 `SharedIndicatorGeoPool` + `applyVisualBudget` ground indicators, tethers, superweapon aftermaths & burning patches.
- **`fxSync.js` (~385 LOC)**, **`fxRedAlertPack.js`** (31 core FX types on L2 `FxRegistry`), **`weaponVfx.js` (~838 LOC)** + **`combatImpactVfx.js` (~536 LOC)**, **`fxPowersAndSupers.js` (~540 LOC)** + **`fxHeroAndSupport.js` (~700 LOC)**: Direct consumers of L2 `src/engine/render3d/{decalBatch,meshOptimizer,particles,postfx}.js` (zero legacy 2-line shims).
- **`tacticalHelpers.js` (~835 LOC)** + **`orderPreviewHelpers.js` (~341 LOC)** + **`battlefieldZoneHelpers.js` (~400 LOC)**: Helpers orchestrator, `disposeRendererAuxiliaryResources`, queue lines & range rings cleanly split from build-zone/markers/formation previews and crater/ping/smoke/telegraph/mine zone overlays.

### UI & Minimap (`src/ui/` — Pure DOM & 2D Canvas, 0 Direct OR Transitive Three.js Imports)
- **`ui.js` (~637 LOC)** + **`hudBindings.js` (~929 LOC)** + **`hudSettingsBindings.js`** + **`hudDockActions.js`** + **`hudPanels.js` (~675 LOC)** (`HudPanelRegistry`) + **`hudDockPanels.js`** + **`hudTelemetryPanels.js`** + **`hudModes.js`** + **`hudMeta.js`** + **`hudSelectors.js`** + **`hudTooltips.js`** + **`drama.js`**, **`scoreboard.js`**, **`tacticalUx.js`**, **`lobby.js`**, **`lanLobby.js`**, **`onboarding.js`**, **`techTree.js`**, **`html.js`**: Clean acyclic separation of DOM HUD, menus, modals & L2 panel controllers with full `UI.destroy()` teardown.
- **`minimap.js` (~940 LOC)** + **`minimapCollectors.js` (~425 LOC)**: 2D tactical minimap adapter delegating offscreen caching, pointer/drag routing, viewport quad & focus pings to L2 `src/engine/minimapCore.js`, cleanly separated from headless radar/intel/hover collectors.

### App Shell (`src/app/`), Input (`src/input/`), Audio (`src/audio/`), Net (`src/net/`) & Authoritative Backend (`server/`)
- **`src/main.js` (~994 LOC)** + **`src/app/{lobbyShell,saveController,replayController,arenaController,arenaBroadcastCam,arenaHudRenderer,careerAndKeybinds,techTreeModal,demo,lobbyPrefs,progression,platformSettings}.js`**: Composition root & 12 acyclic app-shell controllers (root `src/` contains ONLY `main.js` & `config.js`; `arenaController.js` is cleanly split from broadcast auto-camera choreography and HUD DOM renderers).
- **Authoritative Backend & 24/7 AI Livestream Studio (`server/` — Strict 4-Domain Acyclic DAG, 100% <= 1,100 LOC, Zero Browser/Three.js Imports)**:
  - `server/shared/{states,wsFrame,anchorGuardrails}.mjs`: Single source of truth for canonical state enums (`ROOM_STATUS`, `DIRECTOR_PHASE`, `CONNECT_STATE`), shared zero-dependency RFC 6455 WebSocket & HTTP JSON framing, and 3-layer livestream safety guardrails + weighted danmaku attention queue.
  - `server/arena/{arenaManager,arenaDemoBot,arenaMcp,arenaAudience,broadcastBrief,broadcastCaster,arenaDirector,arenaShowrunner,arenaTts,arenaLeaderboardStore,arenaViewersStore}.mjs`: Authoritative deterministic Arena room orchestration, Fog-of-War DemoBot, MCP JSON-RPC 2.0 tool registry, audience interactivity, broadcast director hype engine, 24/7 TV showrunner, CosyVoice3 neural TTS failover, and persistent Season ELO / Viewer Memory stores.
  - `server/anchor/{anchorAgent,anchorSkills,anchorMemoryStore}.mjs`: Built-in autonomous dual-host AI Anchor Agent (`老孙 × 阿岚`), 7 specialized casting skills, SSE low-latency streaming, embodied broadcast tools, and bi-temporal v2 cognitive memory with post-match reflection.
  - `server/live/{liveBridge,biliLiveConnector}.mjs`: Bilibili native binary WebSocket collector (zlib/brotli) and multi-platform Bilibili/Douyin/Webhook danmaku bridge.
  - `server/{agentServer,lanServer,mcpServer}.mjs`: HTTP/REST/WS/MCP & LAN lockstep server entrypoints (invoked via thin CLI launchers in `scripts/{agent-server,lan-server,mcp-server,agent-bot-demo}.mjs`).
- **Dual-System Formal Kernel (`kernel.yaml`, `src/kernel.yaml`, `server/kernel.yaml` -> generated `KERNEL.md`)**: Declarative `kernel-map` v2 system map separating `rts_core` (`src/`) and `live_arena` (`server/`) with explicit cross-system exports, state machines, invariants, and external dependencies.
- **`src/input/{input,selectionShortcuts,hotkeyRouter,keybinds}.js`**: Pointer/touch/camera controller, tactical selection macros, keyboard routing & customizable keybinds backed by L2 `src/engine/rtsSelectionInput.js`.
- **`src/audio/{audio,audioSynth,sfxCatalog,voiceCatalog}.js`** + **`src/data/{audioCatalog,audioEventRules}.js`**: Acyclic WebAudio mixer powered by L2 `createAudioBusGraph` + `computeSpatialMix` + `AudioEventRegistry` + L3 declarative event pack (zero imports from `render/`, `ui/`, `input/`, `i18n/`, `app/`).
- **`src/i18n/{i18n,i18nCatalog}.js`**: Bilingual ZH/EN runtime translator & dictionary (zero imports from `sim/`, `render/`, `ui/`, `input/`, `audio/`, `app/`).

## Non-Negotiable Architecture Laws (Enforced by `test/arch-guardrails.mjs`)

1. **`ARCH-1` Pure L1/L2 Engine Purity**: `src/engine/` (`>= 35` modules across headless core + `render3d/`) has ZERO Red Alert entity literals and ZERO upward imports into `src/sim/`, `src/data/`, `src/app/`, `src/net/`, `src/render/`, `src/ui/`, `src/input/`, `src/audio/`, `src/i18n/`, `main.js`, `platformSettings.js`, `config.js`, `i18n*`, or `audio*`.
2. **`ARCH-2` Universal 2,000-LOC Modularity Law**: Strict line ceilings on every orchestrator (`main.js <= 1000`, `config.js <= 60`, `renderer.js <= 1450`, `entitySync.js <= 940`, `entityLifecycle.js <= 580`, `unitBatches.js <= 80`, `fxSync.js <= 450`, `fxPowersAndSupers.js <= 600`, `fxHeroAndSupport.js <= 760`, `ui.js <= 700`, `hudBindings.js <= 980`, `hudPanels.js <= 750`, `tacticalUx.js <= 860`, `tacticalHelpers.js <= 860`, `weaponVfx.js <= 900`, `worldScenery.js <= 960`, `minimap.js <= 980`, `terrain.js <= 920`, `worldCore.js <= 1100`, `world.js <= 40`, `unitOrders.js <= 900`, `unitMotion.js <= 520`, `lockstep.js <= 90`, `ai.js <= 860`, `input.js <= 1350`, `audio.js <= 1100`) AND a permanent **2,000-LOC universal ceiling across 100% of `src/**/*.js`** with zero exceptions.
3. **`ARCH-3` Capability-Driven Ratchets**: Strict `.type ===` ceilings on BOTH orchestrators (`worldCore.js`, `renderer.js`, `input.js`, `audio.js`, `production.js` ratcheted at `0`; `ui.js` ratcheted at `1`) AND extracted sibling modules (`unitOrders.js <= 10`, `unitMotion.js == 0`, `hudPanels.js <= 24`, `hudDockPanels.js <= 12`, `hudTelemetryPanels.js == 0`, `entitySync.js <= 48`, `entityLifecycle.js <= 24`, `ai.js <= 6`, `aiTactics.js <= 9`, `aiTacticalScorers.js <= 6`, `tacticalUx.js <= 14`).
4. **`ARCH-4` Simulation & Engine Determinism**: Zero `Math.random()`, `performance.now()`, or `Date.now()` across `src/sim/` & `src/engine/` (`Date.now()` permitted only for save metadata in `src/sim/replay.js` / `snapshot.js`).
5. **`ARCH-5` Live Combat EN i18n Purity**: All `COMBO_TIERS` banners and 3D floating combat streaks translate cleanly to English with zero CJK leaks.
6. **`ARCH-6` 5-Layer & L4 Domain Directory DAG + Transitive Three.js Isolation**: Enforces downward domain rules across `sim/`, `net/`, `data/`, `ui/`, `input/`, `app/`, `render/`, `audio/`, and `i18n/`; verifies via full import-graph traversal that **ZERO files in `platform/`, `net/`, `sim/`, `data/`, `ui/`, `input/`, `app/`, `audio/`, or `i18n/` reach `vendor/three` directly or transitively**; and enforces that root `src/` contains ONLY `main.js` and `config.js`.
7. **`ARCH-7` System Interface Contracts & Real Red Alert Migration**: Runtime verification that `World`, `Renderer`, `UI`, `Input`, and `Sound` satisfy `ENGINE_CONTRACTS` (including `destroy()`), maintain per-world isolated `CommandRegistry` instances, genuinely register Red Alert's 31 FX types on L2 `FxRegistry` + 55+ events on L2 `AudioEventRegistry`, and delegate `replay.js` → `replayCore.js`, `lockstep.js` → `lockstepCore.js`, `renderer.js` → `rtsCamera.js`, `assetLoader.js` → `gltfAssetCache.js`, `terrain.js` → `worldFogShader.js`, `terrainField.js`/`biomePalettes.js` → `terrainHeightfield.js`, `unitBatches.js` & Dune RTS → `instancedBatcher.js`, `entityLifecycle.js` & Dune RTS → `sceneDisposal.js`, `minimap.js` & Dune RTS → `minimapCore.js`, `input.js`/`selectionShortcuts.js` & Dune RTS → `rtsSelectionInput.js`, and `audio.js` → `audioMixer.js`.
8. **`ARCH-8` Strictly Acyclic & Verified ESM Import Graph (File-Level & Directory-Level)**: Recursive static verifier asserting **0 broken relative imports**, **0 circular ESM dependencies**, AND **0 directory-level domain cycles** across all 12 domains under `src/**/*.js` (`platformSettings` in L3 `src/data/`, `progression` in L4 `src/meta/`, `tacticalUx` in L4 `src/sim/`).
9. **`ARCH-9` Full 5-Layer Cross-Game 3D Isolation, Replay & 2-Peer Lockstep Proof**: Verifies the playable second 3D RTS (`examples/dune-rts/`) has **ZERO Red Alert imports**, exercises L0 `src/platform/`, L0/L1 `src/net/p2pClient.js`, L1 `createLockstepCore`, L2 `src/engine/render3d/`, live `EventBus` subscribers & `HudPanelRegistry`, and runs deterministic Spice harvesting, Shai-Hulud Sandworm breaches, bit-exact L1 replay, and 2-peer `atreides`/`harkonnen` lockstep sync parity.
10. **`ARCH-10` Pure L0 Platform, L0/L1 Net, L2 3D Toolkit & Single-Gateway Platform Laws**: Verifies `src/platform/`, `src/net/`, and `src/engine/render3d/` (`>= 12` modules) have zero Red Alert literals/imports, AND enforces **ZERO raw `localStorage`** outside `src/platform/storage.js` plus **ZERO raw `navigator.clipboard`** outside `src/platform/runtime.js`.
11. **`ARCH-11` Behavioral Lifecycle, Teardown, Determinism & L2 Primitive Suite**: Executes real runtime tests (zero shallow mocks) verifying `lockstep.destroy()`, `Renderer` PMREM Map disposal, `Particles.dispose()`, `PostFX.dispose()`, `Sound.destroy()`, `RtsCameraController`, `GltfAssetCache`, `worldFogShader`, `audioMixer`, `terrainHeightfield` edge cases, `disposeObject3D`, `InstancedModelBatcher` multi-material/idempotence, and `flashEntity`/`disposeEntity` shared-material hygiene.
12. **`ARCH-12` Commercial GPU Draw-Call Budget, Vertex-Color Coalescing & Instanced Rendering Guard**: Enforces `optimizeStaticMeshes` vertex-color coalescing ceilings (`cheetah <= 14`, `factory <= 9`), `UnitBatches` 17-type coverage, `WreckManager` charred wreck collapse (`<= 5` meshes), and `O(1)` GPU-instanced Draw Calls for `DebrisSystem` (`3`), `ShellCasingSystem` (`1`), `WaterRippleSystem` (`1`), `Particles` decals/rings (`2`), `InstancedHealthBarBatch` (`1` for 100 bars), and `headlightBatch` (`1`).
13. **`ARCH-13` Authoritative Backend `server/` Domain DAG, Acyclicity, 1,100-LOC Ceiling, Single WS Gateway & Sim Broadcast Purity**: Enforces strict downward backend domain rules (`shared/` ← `live/` / `arena/` ← `anchor/` ← root servers), 0 circular ESM imports, universal `<= 1,100 LOC` ceiling across 100% of `server/**/*.mjs`, ZERO browser-only/Three.js imports in `server/`, single RFC 6455 WebSocket implementation (`server/shared/wsFrame.mjs`), zero `broadcastCaster` leakage in `src/sim/`, and thin CLI launchers (`<= 40 LOC`) in `scripts/`. Also tightens `ARCH-6` (`src/data/` forbids ALL `src/i18n/` imports) and expands `ARCH-2` ceilings across `arenaController.js`, `agentProtocol.js`, `equipmentModels.js`, `scenicWorld.js`, `hudSelectors.js`, `scoreboard.js`, `audienceOverlay.js`, and `anchorStudio.js`.

## Reusing the Engine for a New RTS Title

Proven both headlessly (`test/engine-foundation.mjs` & `ARCH-9`) AND as a **playable 3D browser RTS (`examples/dune-rts/index.html` — *Dune: Spice Frontier*)** running on all 5 engine layers (`src/platform/`, `src/net/`, `src/engine/simCore.js`, `src/engine/render3d/`) with zero Red Alert imports:
1. Import `src/platform/index.js`, `src/engine/simCore.js`, `src/engine/render3d/index.js`, and `src/net/p2pClient.js` untouched.
2. Author a game-specific `src/data/` pack registering capabilities, commands, tick/render pipelines, 3D indicators, tether beams, HUD alerts, HUD panels, and tabbed manual content.
3. Supply new 3D models/terrain, audio clips, and map generators under `assets/` and `src/sim/mapGen.js`.
