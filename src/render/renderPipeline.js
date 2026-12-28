// Red Alert L4 3D Render Pipeline — Ordered via L2 SystemPipeline
// Formalizes the per-frame WebGL sync & presentation phases into named, toggleable, profilable systems.

import { createSystemPipeline } from '../engine/systemPipeline.js';

export const RENDER_PHASES = Object.freeze([
  'camera',
  'world_sync',
  'overlays',
  'post_sync',
  'present',
]);

export function createRenderPipeline() {
  const pipe = createSystemPipeline({ phases: RENDER_PHASES });

  pipe.registerMany([
    {
      id: 'camera_update',
      phase: 'camera',
      order: 10,
      run: ({ renderer: r }) => {
        r.updateCamera();
      },
    },
    {
      id: 'sync_bridges',
      phase: 'world_sync',
      order: 10,
      run: ({ renderer: r }) => {
        r.syncBridges();
      },
    },
    {
      id: 'sync_entities',
      phase: 'world_sync',
      order: 20,
      run: ({ renderer: r }) => {
        r.syncEntities();
      },
    },
    {
      id: 'sync_crates_and_zones',
      phase: 'world_sync',
      order: 30,
      run: ({ renderer: r }) => {
        r.syncCratesAndZones();
      },
    },
    {
      id: 'sync_projectiles',
      phase: 'world_sync',
      order: 40,
      run: ({ renderer: r }) => {
        r.syncProjectiles();
      },
    },
    {
      id: 'sync_fx',
      phase: 'world_sync',
      order: 50,
      run: ({ renderer: r }) => {
        r.syncFx();
      },
    },
    {
      id: 'sync_tactical_helpers',
      phase: 'overlays',
      order: 10,
      run: ({ renderer: r }) => {
        r.syncHelpers();
      },
    },
    {
      id: 'sync_ambient_and_biosphere',
      phase: 'overlays',
      order: 20,
      run: ({ renderer: r }) => {
        r.syncAmbient();
        r.syncSkyBirds();
        r.scenic?.update(r.animDt, r.animTime);
        r.flock?.update(
          r.animDt,
          r.animTime,
          (x, z) => Math.max(-0.20, r.terrainField ? r.terrainField.heightAt(x, z) : 0),
        );
        r.casings?.update(r.animDt);
        r.waterRipples?.update(r.animDt);
        r.trackBatch?.updateAging(r.animDt);
        r.particles.update(r.animDt);
      },
    },
    {
      id: 'adaptive_fps_and_fog',
      phase: 'post_sync',
      order: 10,
      run: ({ renderer: r }) => {
        r.fpsAcc = (r.fpsAcc ?? 0) + r.frameDt;
        if (++r.fpsN >= 45) {
          const fps = r.fpsN / Math.max(0.001, r.fpsAcc);
          r.fps = Math.round(fps);
          r.fpsAcc = 0;
          r.fpsN = 0;
          if (fps < 38 && !r.lowfx && (r.dynLevel ?? 0) < 2) {
            r.dynLevel = (r.dynLevel ?? 0) + 1;
            const factor = r.quality.particleBudget * (r.dynLevel === 1 ? 0.65 : 0.4);
            r.particles.setBudgetFactor(factor);
            const targetDpr = Math.min(window.devicePixelRatio || 1, r.dynLevel === 1 ? Math.min(r.quality.dprCap, 1.25) : 1);
            if (r.renderer.getPixelRatio() > targetDpr + 0.05) {
              r.renderer.setPixelRatio(targetDpr);
              r.postfx?.setQuality?.(r.quality.postfx, r.dynLevel === 1 ? Math.min(r.quality.msaa, 2) : 0);
              r.resize();
            }
          }
        }
        const obsSide = (r.world.spectating || r.world.replaying) ? (r.world.observerVision || null) : null;
        const obsChanged = obsSide !== (r._lastObsVision ?? null);
        const noFogChanged = !!r.world.noFog !== !!r._lastNoFog;
        const obsRefresh = !!obsSide && (r.world.tickCount !== (r._lastObsFogTick ?? -1)) && (r.world.tickCount % 6 === 0);
        if (r.world.fogVersion !== r.lastFogTick || obsChanged || noFogChanged || obsRefresh) {
          r.lastFogTick = r.world.fogVersion;
          r._lastObsVision = obsSide;
          r._lastNoFog = !!r.world.noFog;
          r._lastObsFogTick = r.world.tickCount;
          r.updateFogTexture();
        }
      },
    },
    {
      id: 'rift_and_strategic_icons',
      phase: 'post_sync',
      order: 20,
      run: ({ renderer: r }) => {
        if (r.arena) {
          const mouse = r.game.blinkPointer;
          const point = (r.game.blinkTarget || r.game.novaTarget) && mouse?.inside
            ? r.screenToTile(mouse.x, mouse.y)
            : null;
          r.arena.update(r.world, r.game, r.meshMap, point);
        }
        r.strategicIcons?.sync(
          r.world,
          r.game,
          r.viewCam?.dist ?? r.cam.dist,
          (x, z) => (r.terrainField ? Math.max(0, r.terrainField.heightAt(x, z)) : 0),
          r.animTime,
        );
      },
    },
    {
      id: 'hdr_postfx_present',
      phase: 'present',
      order: 10,
      run: ({ renderer: r, now }) => {
        const rt = r.postfx.begin();
        r.renderer.setRenderTarget(rt);
        r.renderer.render(r.scene, r.cam3);
        r.renderer.setRenderTarget(null);
        r.postfx.end(now / 1000);
      },
    },
  ]);

  return pipe;
}
