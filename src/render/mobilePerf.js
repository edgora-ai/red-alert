// Red Alert L4 Mobile & Android GPU Performance Governor
// Encapsulates tile-GPU shadow cadence, fast PCF shadow mode, ambient/minimap stride, bi-directional thermal FPS scaling,
// and idle offscreen icon-renderer reclamation so mobile GPUs keep 1 active WebGL context during gameplay.

import * as THREE from '../../vendor/three.module.min.js';

export function syncToneMapping(ren) {
  if (!ren?.renderer) return;
  const q = ren.quality || {};
  const postfxOn = !!(q.postfx && (ren.postfx ? ren.postfx.enabled : true) && (!ren._mobileOptimized || (ren.dynLevel || 0) === 0));
  ren.renderer.toneMapping = postfxOn ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  ren.renderer.toneMappingExposure = postfxOn ? 1.0 : 1.08;
}

export function syncTerrainFastMode(ren) {
  const uFast = ren?.terrain?.material?.userData?.uFastTerrain
    || ren?.terrainMat?.userData?.uFastTerrain
    || ren?.terrainLayers?.[0]?.material?.userData?.uFastTerrain;
  if (!uFast) return;
  const fast = !!(ren.lowfx || (ren._mobileOptimized && (ren.qualityTier !== 'high' || (ren.dynLevel || 0) >= 1)));
  uFast.value = fast ? 1.0 : 0.0;
}

export function applyMobileRenderProfile(ren) {
  if (!ren?.renderer) return;
  const q = ren.quality || {};
  const wantFast = !!q.shadowFast;
  const wantType = wantFast ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  if (ren.renderer.shadowMap.type !== wantType) {
    ren.renderer.shadowMap.type = wantType;
  }
  const skip = Math.max(1, Math.floor(q.shadowSkipFrames || 1));
  ren._baseShadowSkip = skip;
  ren._shadowSkipFrames = skip;
  ren._ambientStride = Math.max(1, Math.floor(q.ambientStride || 1));
  ren._minimapHz = Math.max(0, Math.floor(q.minimapHz || 0));
  ren._mobileOptimized = !!q.mobileOptimized;
  ren._highFpsStreak = 0;
  ren._lastDynChangeMs = 0;
  ren._skipGovernorFrames = 6;
  ren.fpsAcc = 0;
  ren.fpsN = 0;
  syncToneMapping(ren);
  if (ren.fill && ren.scene) {
    const wantFill = !ren._mobileOptimized && !ren.lowfx;
    if (wantFill && !ren.fill.parent) ren.scene.add(ren.fill);
    else if (!wantFill && ren.fill.parent) ren.scene.remove(ren.fill);
  }
  syncTerrainFastMode(ren);
  if (ren.skyBirds?.length) {
    for (const b of ren.skyBirds) if (b?.g) b.g.visible = !ren.lowfx;
  }
  ren.renderer.shadowMap.autoUpdate = skip <= 1;
  if (ren.renderer.shadowMap.enabled) ren.renderer.shadowMap.needsUpdate = true;
}

export function maybeTickShadowMap(ren) {
  const sm = ren?.renderer?.shadowMap;
  if (!sm || !sm.enabled || sm.autoUpdate) return;
  const skip = Math.max(1, ren._shadowSkipFrames || 1);
  ren._shadowFrameSeq = ((ren._shadowFrameSeq || 0) + 1) % 60000;
  if (ren._shadowFrameSeq % skip === 0) {
    sm.needsUpdate = true;
  }
}

export function scheduleIconRDispose(ren, delayMs = 2600) {
  if (!ren) return;
  if (ren._iconDisposeTimer) clearTimeout(ren._iconDisposeTimer);
  ren._iconDisposeTimer = setTimeout(() => {
    ren._iconDisposeTimer = null;
    if (!ren.iconR) return;
    try { ren.iconR.forceContextLoss?.(); ren.iconR.dispose?.(); } catch (_) { /* noop */ }
    ren.iconR = null;
    ren.iconScene = null;
    ren.iconCam = null;
  }, delayMs);
}

export function stepThermalFpsGovernor(ren, nowMsOverride = null) {
  if (!ren || ren.contextLost || ren.game?.paused) return;
  if ((ren._skipGovernorFrames || 0) > 0) {
    ren._skipGovernorFrames--;
    return;
  }
  // Ignore post-unpause / context-restore 100ms dt clamp spikes so they never trigger false downscales
  if (ren.frameDt >= 0.095) return;
  ren.fpsAcc = (ren.fpsAcc ?? 0) + ren.frameDt;
  if (++ren.fpsN < 45) return;
  const fps = ren.fpsN / Math.max(0.001, ren.fpsAcc);
  ren.fps = Math.round(fps);
  ren.fpsAcc = 0;
  ren.fpsN = 0;

  const isMobile = !!ren._mobileOptimized;
  const dropThreshold = isMobile ? 46 : 38;
  const recoverThreshold = isMobile ? 56 : 54;
  const maxDyn = isMobile ? 3 : 2;
  const curDyn = ren.dynLevel ?? 0;
  const nowMs = nowMsOverride ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const sinceChange = nowMs - (ren._lastDynChangeMs || 0);

  if (fps < dropThreshold && curDyn < maxDyn && (isMobile || !ren.lowfx)) {
    if (ren._lastDynChangeMs && sinceChange < 5000) return;
    ren._highFpsStreak = 0;
    ren._lastDynChangeMs = nowMs;
    applyDynLevel(ren, curDyn + 1, isMobile);
    return;
  }

  if (curDyn > 0 && fps >= recoverThreshold) {
    if (ren._lastDynChangeMs && sinceChange < 12000) return;
    ren._highFpsStreak = (ren._highFpsStreak || 0) + 1;
    if (ren._highFpsStreak >= 3) {
      ren._highFpsStreak = 0;
      ren._lastDynChangeMs = nowMs;
      applyDynLevel(ren, curDyn - 1, isMobile);
    }
  } else {
    ren._highFpsStreak = 0;
  }
}

function applyDynLevel(ren, nextLevel, isMobile) {
  ren.dynLevel = nextLevel;
  const q = ren.quality || {};
  const baseDpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, q.dprCap || 1.25);

  if (isMobile) {
    // Pure dynamic multiplier (particles.budget already holds q.particleBudget; avoid squaring!)
    const dynMul = nextLevel === 0 ? 1.0 : nextLevel === 1 ? 0.78 : nextLevel === 2 ? 0.58 : 0.40;
    ren.particles?.setBudgetFactor?.(dynMul);

    // Shed heavy multi-pass HalfFloat PostFX first on mobile High before shrinking DPR;
    // NEVER toggle shadowMap.enabled dynamically (avoids 200-600ms PBR shader recompile freeze!)
    if (q.postfx && ren.postfx?.setQuality) {
      ren.postfx.setQuality(nextLevel === 0, 0);
    }
    syncToneMapping(ren);
    syncTerrainFastMode(ren);
    const baseSkip = ren._baseShadowSkip || 2;
    ren._shadowSkipFrames = nextLevel === 0 ? baseSkip : nextLevel === 1 ? Math.max(baseSkip, 3) : nextLevel === 2 ? 4 : 6;
    if (ren.renderer?.shadowMap) {
      ren.renderer.shadowMap.autoUpdate = ren._shadowSkipFrames <= 1;
    }
    ren._ambientStride = Math.max(q.ambientStride || 1, nextLevel >= 2 ? 3 : nextLevel === 1 ? 2 : 1);

    const dprScale = nextLevel === 0 ? 1.0 : nextLevel === 1 ? 0.88 : nextLevel === 2 ? 0.78 : 0.68;
    const targetDpr = Math.max(0.75, Math.min(baseDpr, +(baseDpr * dprScale).toFixed(2)));
    if (ren.renderer && Math.abs(ren.renderer.getPixelRatio() - targetDpr) > 0.04) {
      ren.renderer.setPixelRatio(targetDpr);
      ren.resize?.();
      ren._skipGovernorFrames = 6;
    }
    return;
  }

  // Desktop adaptive fallback (preserves original behavior + avoids double particle thinning)
  const factor = nextLevel === 0 ? 1 : nextLevel === 1 ? 0.68 : 0.42;
  ren.particles?.setBudgetFactor?.(factor);
  const targetDpr = nextLevel === 0 ? baseDpr : nextLevel === 1 ? Math.min(baseDpr, 1.25) : 1;
  if (ren.renderer && Math.abs(ren.renderer.getPixelRatio() - targetDpr) > 0.05) {
    ren.renderer.setPixelRatio(targetDpr);
    const msaa = nextLevel === 0 ? (q.msaa || 0) : nextLevel === 1 ? Math.min(q.msaa || 0, 2) : 0;
    ren.postfx?.setQuality?.(!!q.postfx, msaa);
    ren.resize?.();
    ren._skipGovernorFrames = 6;
  }
}
