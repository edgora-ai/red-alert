// Red Alert L4 Mobile & Android GPU Performance Governor
// Encapsulates tile-GPU shadow cadence, fast PCF shadow mode, ambient/minimap stride, and bi-directional thermal FPS scaling.

import * as THREE from '../../vendor/three.module.min.js';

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

export function stepThermalFpsGovernor(ren) {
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

  if (fps < dropThreshold && curDyn < maxDyn && (isMobile || !ren.lowfx)) {
    ren._highFpsStreak = 0;
    applyDynLevel(ren, curDyn + 1, isMobile);
    return;
  }

  if (curDyn > 0 && fps >= recoverThreshold) {
    ren._highFpsStreak = (ren._highFpsStreak || 0) + 1;
    if (ren._highFpsStreak >= 3) {
      ren._highFpsStreak = 0;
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
    const dprScale = nextLevel === 0 ? 1.0 : nextLevel === 1 ? 0.85 : nextLevel === 2 ? 0.75 : 0.68;
    const targetDpr = Math.max(0.75, Math.min(baseDpr, +(baseDpr * dprScale).toFixed(2)));
    const pFactor = (q.particleBudget || 0.55) * (nextLevel === 0 ? 1.0 : nextLevel === 1 ? 0.75 : nextLevel === 2 ? 0.55 : 0.38);
    ren.particles?.setBudgetFactor?.(pFactor);

    // Progressively widen shadow update stride and disable shadows under severe thermal throttling (level 3)
    const baseSkip = ren._baseShadowSkip || 2;
    const wantShadows = !!q.shadows && nextLevel < 3;
    ren._shadowSkipFrames = nextLevel === 0 ? baseSkip : nextLevel === 1 ? Math.max(baseSkip, 3) : 4;
    if (ren.renderer?.shadowMap) {
      ren.renderer.shadowMap.enabled = wantShadows;
      ren.renderer.shadowMap.autoUpdate = ren._shadowSkipFrames <= 1;
      if (ren.sun) ren.sun.castShadow = wantShadows;
      if (wantShadows) ren.renderer.shadowMap.needsUpdate = true;
    }
    ren._ambientStride = Math.max(q.ambientStride || 1, nextLevel >= 2 ? 3 : nextLevel === 1 ? 2 : 1);

    if (ren.renderer && Math.abs(ren.renderer.getPixelRatio() - targetDpr) > 0.04) {
      ren.renderer.setPixelRatio(targetDpr);
      ren.resize?.();
    }
    return;
  }

  // Desktop adaptive fallback (preserves original behavior + adds recovery)
  const factor = (q.particleBudget || 1) * (nextLevel === 0 ? 1 : nextLevel === 1 ? 0.65 : 0.4);
  ren.particles?.setBudgetFactor?.(factor);
  const targetDpr = nextLevel === 0 ? baseDpr : nextLevel === 1 ? Math.min(baseDpr, 1.25) : 1;
  if (ren.renderer && Math.abs(ren.renderer.getPixelRatio() - targetDpr) > 0.05) {
    ren.renderer.setPixelRatio(targetDpr);
    const msaa = nextLevel === 0 ? (q.msaa || 0) : nextLevel === 1 ? Math.min(q.msaa || 0, 2) : 0;
    ren.postfx?.setQuality?.(!!q.postfx, msaa);
    ren.resize?.();
  }
}
