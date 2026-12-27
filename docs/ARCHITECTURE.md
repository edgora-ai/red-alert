# RTS Engine & Game Layered Architecture

This repository follows a strict **4-Layer Commercial RTS Architecture (Definition 1)** separating a stable, game-agnostic RTS engine core from declarative game schemas and Red Alert game modules.

## Layer Map & Dependency DAG

```text
L4  Game-Specific App & Subsystems         src/render/*, src/sim/*, src/audio*.js, src/main.js
       │ depends on (downward only)
       ▼
L3  Game Data & Declarative Registries     src/data/*, src/config.js, src/i18nCatalog.js, assets/*
       │ plugs into
       ▼
L2  Reusable RTS Framework & Interfaces    src/engine/capabilities.js, commandBus.js, systemPipeline.js,
                                           eventBus.js, hudController.js, contracts.js,
                                           indicatorSystem.js, tetherSystem.js, alertRegistry.js,
                                           manualRenderer.js, proceduralTextures.js
       │ depends on
       ▼
L1  Deterministic & Runtime Engine Core    src/sim/spatial.js, pathfind.js, lockstep.js,
                                           visibility.js, replay.js, src/render/assetLoader.js
```

## System Interfaces (`src/engine/`)

| Engine Module | Exported Interface | Responsibility |
|---|---|---|
| `src/engine/capabilities.js` | `CapabilityRegistry` | Declarative unit/building role & trait schema replacing hardcoded `.type ===` |
| `src/engine/commandBus.js` | `CommandRegistry` | Deterministic command routing + composable middleware (replay, audit, lockstep) |
| `src/engine/systemPipeline.js` | `SystemPipeline` | Ordered, phase-grouped, toggleable & profilable system execution (Sim + Render) |
| `src/engine/eventBus.js` | `EventBus` | Synchronous deterministic pub/sub + wildcard + bounded ring-buffer telemetry |
| `src/engine/hudController.js` | `HudPanelRegistry` | Cadence-controlled HUD panel lifecycle (`mount`, `update`, `refreshLanguage`, `dispose`) |
| `src/engine/contracts.js` | `ENGINE_CONTRACTS`, `assertContract` | Formal structural contracts (`SimWorld`, `RenderHost`, `HudHost`, `InputHost`) |
| `src/engine/indicatorSystem.js` | `TacticalIndicatorRegistry`, `SharedIndicatorGeoPool`, `applyVisualBudget` | 3D indicator rules, zero-leak geometry pooling & per-frame visual density budgeting |
| `src/engine/tetherSystem.js` | `TetherBeamRegistry` | Priority-sorted 3D support/relay beam provider registry |
| `src/engine/alertRegistry.js` | `TacticalAlertRegistry` | Priority-sorted, deduplicated HUD tactical alert rules |
| `src/engine/proceduralTextures.js` | Texture factories | Procedural 2D canvas decals & shared tactical badge textures |
| `src/engine/manualRenderer.js` | `renderStructuredManualHtml`, `bindManualTabs` | Data-driven multi-tab Field Manual renderer |
| `src/engine/simCore.js` | Unified L1/L2 barrel | Single entrypoint for building a new RTS title on top of the engine |

## Modular L4 Subsystem Map (All Modules < 2,000 LOC)

### Simulation (`src/sim/`)
- **`world.js` (947 LOC)**: `SimWorld` state container, entity lifecycle (`addUnit`/`addBuilding`/`killEntity`), diplomacy, and thin subsystem host exposing `commands`, `pipeline`, and `bus`.
- **`commandHandlers.js`**: Registers all 52 simulation commands on L2 `CommandRegistry`.
- **`worldPipeline.js`**: 6-phase deterministic L2 `SystemPipeline` (`pre` → `entities` → `monitors` → `combat_world` → `support` → `post`).
- **`production.js`**: Tech prereqs, load-balanced queues, building placement, power-shedding, repair-all & selling.
- **`unitOrders.js`**: Tactical movement, formations, patrol/stance/escort, field repair, capture & deploy orders.
- **`mapGen.js`**: Procedural skirmish map generation (`createSkirmish`) & Elite/Apex start presets.
- **`combat.js`, `combatTactics.js`, `economy.js`, `ai.js`, `garrison.js`, `powers.js`, `doctrines.js`, `rewards.js`, `mines.js`, `terrainOps.js`, `teamplay.js`, `environment.js`, `chronicle.js`, `tricks.js`, `rift.js`, `survival.js`, `campaign.js`**: Domain-isolated gameplay systems.

### 3D Rendering (`src/render/`)
- **`renderer.js` (1,249 LOC)**: `RenderHost` WebGL scene, lighting/biome, camera controller, context recovery & L2 `renderPipeline`.
- **`renderPipeline.js`**: 5-phase L2 `SystemPipeline` (`camera` → `world_sync` → `overlays` → `post_sync` → `present`).
- **`worldScenery.js`**: Biome props (`buildDeco`), bridges (`buildBridges`/`syncBridges`), craters, ore depletion & wildfires.
- **`entitySync.js`**: 3D entity mesh lifecycle, GLB hot-upgrade, animations, build VFX & damage flash.
- **`entityIndicators.js`** & **`battlefieldOverlays.js`**: L2 `SharedIndicatorGeoPool` + `applyVisualBudget` ground indicators, tethers, superweapon aftermaths & burning patches.
- **`fxSync.js`** & **`fxPowersAndSupers.js`**: Projectiles, combat hit/beam/explosion VFX, superweapon shaders, air crashes, scorch decals & vehicle tracks.
- **`tacticalHelpers.js`**: Order/queue lines, formation previews, range rings, crater cover, team pings, smoke clouds, danger telegraphs & mines.

### HUD, Input & Audio
- **`ui.js` (577 LOC)** + **`hudBindings.js`** + **`hudPanels.js`** (`HudPanelRegistry`) + **`hudModes.js`** + **`hudSelectors.js`** + **`hudTooltips.js`**: Clean separation of DOM bindings, mode overlays, pure selectors, HTML tooltips & L2 panel controllers.
- **`input.js` (1,241 LOC)** + **`selectionShortcuts.js`** + **`hotkeyRouter.js`**: Pointer/touch/minimap/camera controller separated from tactical selection macros & keyboard routing.
- **`audio.js` (1,564 LOC)** + **`audioSynth.js`**: WebAudio mixer, spatial panner, sample/voice bus & ambient scene separated from procedural weapon/UI synthesis banks & adaptive music sequencer.

## Non-Negotiable Architecture Laws (Enforced by `test/arch-guardrails.mjs`)

1. **`ARCH-1` Engine Purity**: `src/engine/` has ZERO Red Alert entity literals and ZERO upward imports into `src/data/`, `config.js`, `i18n*`, `src/render/`, or `src/audio*`.
2. **`ARCH-2` Global & Orchestrator Size Ceilings**: Strict line ceilings on orchestrators (`renderer.js <= 1400`, `ui.js <= 700`, `world.js <= 1100`, `input.js <= 1350`, `audio.js <= 1700`) AND a permanent **2,000-LOC global ceiling** across every module in `src/engine/`, `src/data/`, `src/sim/`, `src/render/`, and `src/net/`.
3. **`ARCH-3` Capability-Driven Ratchets**: Near-zero raw `.type ===` hardcodes in orchestrators (`world.js`, `renderer.js`, `input.js` at `0`; `ui.js` at `1`).
4. **`ARCH-4` Simulation & Engine Determinism**: Zero `Math.random()` / `performance.now()` across `src/sim/` & `src/engine/` (`Date.now()` permitted only for save metadata in `replay.js` / `snapshot.js`).
5. **`ARCH-5` Live Combat EN i18n Purity**: All `COMBO_TIERS` banners and 3D floating combat streaks translate cleanly to English with zero CJK leaks.
6. **`ARCH-6` 4-Layer Dependency DAG**: `src/sim/` & `src/net/` never import `src/render/` or `audio*`; `src/sim/` never imports `i18n*`; `src/data/` never imports `renderer.js`, `ui.js`, or `audio*`.
7. **`ARCH-7` System Interface Contracts**: Runtime verification that `World`, `Renderer`, `UI`, and `Input` satisfy `ENGINE_CONTRACTS` and wire L2 `CommandRegistry`, `SystemPipeline`, `EventBus`, and `HudPanelRegistry`.

## Reusing the Engine for a New RTS Title

Verified directly by `test/engine-foundation.mjs` (an independent Sci-Fi/Dune RTS running on `src/engine/simCore.js` with zero Red Alert imports):
1. Import `src/engine/simCore.js` untouched.
2. Author a game-specific `src/data/` pack registering capabilities, commands, tick/render pipelines, 3D indicators, tether beams, HUD alerts, HUD panels, and tabbed manual content.
3. Supply new 3D models, audio clips, and map generators under `assets/` and `src/sim/mapGen.js`.
