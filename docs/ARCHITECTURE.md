# RTS Engine & Game Layered Architecture

This repository follows a strict **4-Layer Commercial RTS Architecture** separating stable, game-agnostic engine primitives from Red Alert game data and content.

## Layer Map & Dependency Rule

```text
L4  Game-Specific Presentation & Content   src/render/*, src/sim/* (rules/modes/campaign)
       │ depends on
       ▼
L3  Game Data & Declarative Registries     src/data/*, src/config.js, src/i18nCatalog.js, assets/*
       │ plugs into
       ▼
L2  Reusable RTS Framework Systems         src/engine/capabilities.js, indicatorSystem.js,
                                           tetherSystem.js, alertRegistry.js, manualRenderer.js,
                                           proceduralTextures.js
       │ depends on
       ▼
L1  Deterministic & Runtime Engine Core    src/sim/spatial.js, pathfind.js, lockstep.js,
                                           visibility.js, replay.js, src/render/assetLoader.js
```

### Non-Negotiable Architecture Laws (Enforced by `test/arch-guardrails.mjs`)

1. **Zero Game-Specific Leakage in `src/engine/`**:
   - Files under `src/engine/` MUST NOT import from `src/data/`, `src/config.js`, `src/i18nCatalog.js`, or `src/render/ui.js`.
   - Files under `src/engine/` MUST NOT reference Red Alert unit/building type strings (`cheetah`, `tyrant`, `prism`, `mirage`, `kirov`, `apoc`, `vanguard`, `volkov`, `bunker_civ`, `fuel_depot`, `harvester`, `engineer`, `prism_tower`, `tesla_trooper`, `terror_drone`, `longsword`, `mlrs`, `gunship`, `carrier`, `flamer`, `hovercraft`, etc.).
2. **Capability-Driven Over Hardcoded `.type === '...'`**:
   - Simulation, AI, input macros, and UI query declarative roles/traits (`hasRole(e, 'harvester')`, `hasTrait(e, 'explosiveTrap')`, `isStructureRole(e, 'refinery')`) registered in `src/data/entityTraits.js` rather than scattering raw `.type === '...'` branches.
3. **Unified 3D Visual Budgeting**:
   - Ground indicators, halos, auras, and tether beams route through `src/engine/indicatorSystem.js` and `src/engine/tetherSystem.js` with shared geometry pools (`SharedIndicatorGeoPool`) and per-frame density caps (`applyVisualBudget`) to prevent late-game "Christmas-tree" visual noise and WebGL leaks.
4. **Monolith Ratchet Ceilings**:
   - `test/arch-guardrails.mjs` enforces strict line-count and `.type ===` ceilings on legacy orchestrators (`src/render/renderer.js`, `src/render/ui.js`, `src/sim/world.js`, `src/sim/ai.js`, `src/render/input.js`) so monoliths can only shrink over time.
5. **Deterministic Simulation Core**:
   - All files in `src/sim/` remain 100% deterministic (zero `Math.random()`, `Date.now()`, `performance.now()`).

## Reusing the Engine for a New RTS Title

To build a completely different RTS game on this foundation:
1. Reuse `src/engine/*` and L1 deterministic primitives (`src/engine/simCore.js`) untouched.
2. Author a new `src/data/` pack:
   - Entity schema & capability traits via `createCapabilityRegistry(...)`
   - 3D indicator rules via `createIndicatorRegistry(...)`
   - 3D beam/tether providers via `createTetherRegistry(...)`
   - Tactical HUD alert rules via `createAlertRegistry(...)`
   - Structured tabbed manual sections via `renderStructuredManualHtml(...)`
3. Supply new models/audio/maps under `assets/`.
