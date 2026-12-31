// L4 App Shell — Broadcast Auto-Director Camera & Slow-Mo Choreography (extracted from arenaController.js)
// Keeps live camera framing, hotspot scoring, caption lock-on & manual-drag yield cleanly isolated (Zero Three.js).

import { HERO_SKILLS } from '../config.js';

export function pickBroadcastHotspot(w) {
  if (!w) return null;
  if (w.airStrikes?.length) {
    const s = w.airStrikes[0];
    return { x: s.x, y: s.y, hold: 3.2 };
  }
  const dramaEv = (w.combatLog || []).slice(-8).reverse().find(
    ev => (w.tickCount - ev.tick) <= 90 && Number.isFinite(ev.x)
      && (ev.kind === 'lastStand' || ev.kind === 'flagshipKill' || ev.kind === 'killSpree'),
  );
  if (dramaEv) {
    return { x: dramaEv.x, y: dramaEv.y, hold: 3.6 };
  }
  if (w.activeObjective && (w.activeObjective.contested || w.activeObjective.progress > 0)) {
    return { x: w.activeObjective.x, y: w.activeObjective.y, hold: 3.4 };
  }
  const recentEv = (w.combatLog || []).slice(-6).reverse().find(ev => (w.tickCount - ev.tick) <= 75 && Number.isFinite(ev.x));
  if (recentEv && recentEv.kind === 'power') {
    return { x: recentEv.x, y: recentEv.y, hold: 3.0 };
  }
  let best = null, bestScore = 0;
  const fighters = [];
  for (const e of w.entities.values()) {
    if (!e.dead && e.kind === 'unit' && e.weapon && e.targetId != null) fighters.push(e);
  }
  for (const f of fighters) {
    let score = (f.level || 0) * 1.5 + (HERO_SKILLS[f.type] ? 3.5 : 0) + 2;
    let sx = f.x, sy = f.y, cnt = 1;
    for (const o of fighters) {
      if (o === f) continue;
      if (Math.hypot(o.x - f.x, o.y - f.y) <= 9) {
        score += o.side !== f.side ? 2.5 : 1;
        sx += o.x; sy += o.y; cnt++;
      }
    }
    if (score > bestScore) { bestScore = score; best = { x: sx / cnt, y: sy / cnt, hold: 2.8 }; }
  }
  if (best) return best;
  if (recentEv) return { x: recentEv.x, y: recentEv.y, hold: 2.4 };
  if (w.crates?.length) {
    const c = w.crates[0];
    return { x: c.x, y: c.y, hold: 2.2 };
  }
  for (const e of w.entities.values()) {
    if (!e.dead && e.kind === 'unit' && e.weapon && e.path?.length) {
      return { x: e.x, y: e.y, hold: 2.2 };
    }
  }
  return null;
}

export function createArenaDirectorCam({ getWorld, getCamera, getGame, isSpectating }) {
  let autoCam = false;
  let autoCamGoal = null;
  let autoCamHoldSec = 0;
  let autoCamCooldownSec = 0;
  let autoCamLockPriority = 0;
  let autoCamLockedToCaption = false;
  let lastAutoCamPos = null;
  let seatFocusToggle = {};
  let highlightSlowMoSec = 0;
  let highlightRestoreDist = null;

  function focusAt(x, y, cooldownSec = 5.5) {
    const w = getWorld?.();
    const cam = getCamera?.();
    if (cam && w && Number.isFinite(x) && Number.isFinite(y)) {
      const cx = Math.max(4, Math.min(w.w - 4, x));
      const cy = Math.max(4, Math.min(w.h - 4, y));
      cam.x = cx;
      cam.y = cy;
      autoCamGoal = null;
      autoCamLockedToCaption = false;
      autoCamCooldownSec = autoCam ? cooldownSec : 0;
      lastAutoCamPos = { x: cx, y: cy };
    }
  }

  function focusSide(side) {
    const w = getWorld?.();
    const cam = getCamera?.();
    if (!w || !cam || !side) return;
    const preferBase = !!seatFocusToggle[side];
    seatFocusToggle[side] = !preferBase;
    const combat = w.unitsOf(side).filter(u => u.weapon && !u.dead);
    const blds = w.buildingsOf(side);
    let tx = null, ty = null;
    if (!preferBase && combat.length) {
      const engaged = combat.filter(u => u.targetId != null);
      const pool = engaged.length ? engaged : combat;
      tx = pool.reduce((s, u) => s + u.x, 0) / pool.length;
      ty = pool.reduce((s, u) => s + u.y, 0) / pool.length;
    } else if (blds.length) {
      const hub = blds.find(b => b.type === 'yard') || blds[0];
      tx = hub.x; ty = hub.y;
    } else if (combat.length) {
      tx = combat[0].x; ty = combat[0].y;
    }
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      autoCamGoal = { x: Math.max(4, Math.min(w.w - 4, tx)), y: Math.max(4, Math.min(w.h - 4, ty)) };
      autoCamCooldownSec = autoCam ? 4.5 : 0;
      if (!autoCam) {
        cam.x = autoCamGoal.x;
        cam.y = autoCamGoal.y;
        autoCamGoal = null;
      }
      lastAutoCamPos = { x: cam.x, y: cam.y };
    }
  }

  function syncToBeat(entry) {
    const w = getWorld?.();
    const cam = getCamera?.();
    if (!autoCam || !isSpectating?.() || !w || !cam || !entry) return false;
    if (!Number.isFinite(entry.x) || !Number.isFinite(entry.y)) return false;
    if (autoCamCooldownSec > 0) return false;
    const prio = Number(entry.priority) || (entry.caster ? 2 : entry.kind === 'event' ? 2 : 0);
    if (autoCamHoldSec > 0.8 && autoCamLockedToCaption && prio < autoCamLockPriority) return false;
    autoCamGoal = {
      x: Math.max(6, Math.min(w.w - 6, entry.x)),
      y: Math.max(6, Math.min(w.h - 6, entry.y)),
    };
    autoCamHoldSec = Number(entry.holdSec) || 5.4;
    autoCamLockPriority = prio;
    autoCamLockedToCaption = true;
    return true;
  }

  function triggerSlowMo(sec = 1.25) {
    if (!isSpectating?.()) return;
    const cam = getCamera?.();
    if (highlightSlowMoSec <= 0 && cam) highlightRestoreDist = cam.dist;
    highlightSlowMoSec = Math.max(highlightSlowMoSec, sec);
  }

  function setAutoCam(on) {
    autoCam = !!on;
    autoCamCooldownSec = 0;
    autoCamHoldSec = 0;
    const cam = getCamera?.();
    lastAutoCamPos = cam ? { x: cam.x, y: cam.y } : null;
  }

  function reset({ autoCamOn = false } = {}) {
    const cam = getCamera?.();
    if (cam && Number.isFinite(highlightRestoreDist)) cam.dist = highlightRestoreDist;
    highlightSlowMoSec = 0;
    highlightRestoreDist = null;
    autoCam = !!autoCamOn;
    autoCamGoal = null;
    autoCamHoldSec = 0;
    autoCamCooldownSec = 0;
    autoCamLockPriority = 0;
    autoCamLockedToCaption = false;
    seatFocusToggle = {};
    lastAutoCamPos = cam ? { x: cam.x, y: cam.y } : null;
  }

  function update(dt, { world, abortSlowMo = false } = {}) {
    const cam = getCamera?.();
    const spec = !!isSpectating?.();
    if (autoCam && spec && cam && world) {
      const game = getGame?.();
      const recentWheelZoom = (typeof performance !== 'undefined' ? performance.now() : 0) - (game?._lastWheelZoomT || 0) < 420;
      if (!recentWheelZoom && lastAutoCamPos && Math.hypot(cam.x - lastAutoCamPos.x, cam.y - lastAutoCamPos.y) > 1.35) {
        autoCamCooldownSec = 8.0;
        autoCamGoal = null;
        autoCamLockedToCaption = false;
        autoCamLockPriority = 0;
        lastAutoCamPos = { x: cam.x, y: cam.y };
      } else if (autoCamCooldownSec > 0) {
        autoCamCooldownSec = Math.max(0, autoCamCooldownSec - dt);
        lastAutoCamPos = { x: cam.x, y: cam.y };
      } else {
        autoCamHoldSec -= dt;
        if (!autoCamGoal || autoCamHoldSec <= 0) {
          autoCamLockedToCaption = false;
          autoCamLockPriority = 0;
          const spot = pickBroadcastHotspot(world);
          if (spot) {
            autoCamGoal = { x: Math.max(6, Math.min(world.w - 6, spot.x)), y: Math.max(6, Math.min(world.h - 6, spot.y)) };
            autoCamHoldSec = spot.hold;
          }
        }
        if (autoCamGoal) {
          const panRate = autoCamLockedToCaption ? 4.4 : 2.6;
          const k = 1 - Math.exp(-dt * panRate);
          cam.x += (autoCamGoal.x - cam.x) * k;
          cam.y += (autoCamGoal.y - cam.y) * k;
        }
        lastAutoCamPos = { x: cam.x, y: cam.y };
      }
    }

    if (abortSlowMo && highlightSlowMoSec > 0) highlightSlowMoSec = 0;
    if (highlightSlowMoSec > 0) {
      highlightSlowMoSec = Math.max(0, highlightSlowMoSec - dt);
      if (cam && spec) {
        cam.dist += (15.5 - cam.dist) * Math.min(1, dt * 4.5);
      }
    } else if (cam && spec && Number.isFinite(highlightRestoreDist)) {
      cam.dist += (highlightRestoreDist - cam.dist) * Math.min(1, dt * 5.0);
      if (Math.abs(cam.dist - highlightRestoreDist) < 0.08) {
        cam.dist = highlightRestoreDist;
        highlightRestoreDist = null;
      }
    }
  }

  return {
    get autoCam() { return autoCam; },
    get slowMoSec() { return highlightSlowMoSec; },
    focusAt,
    focusSide,
    syncToBeat,
    triggerSlowMo,
    setAutoCam,
    reset,
    update,
  };
}
