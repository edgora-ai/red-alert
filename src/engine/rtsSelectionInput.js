// L2 Reusable RTS Selection, Control-Group & Camera Pan Input Primitives
// Pure game-agnostic, deterministic & headless-safe (ZERO Red Alert imports, ZERO wall-clock calls).

/**
 * Manages RTS numeric control groups (`1..9`), including assign, Shift-append,
 * Alt-steal (remove from previous groups), reinforcement auto-join, dead-ID pruning,
 * and double-tap focus detection (using caller-supplied monotonic `nowMs`).
 */
export function createControlGroupManager({ groups = {}, doubleTapMs = 350 } = {}) {
  let lastSlot = null;
  let lastTapMs = -Infinity;

  function filterAlive(list, isAlive) {
    if (!Array.isArray(list)) return [];
    if (typeof isAlive !== 'function') return list.slice();
    return list.filter(id => isAlive(id));
  }

  function bind(slot, ids, { append = false, steal = false, isAlive = null } = {}) {
    const key = String(slot);
    const nextIds = Array.isArray(ids) ? ids : [...(ids || [])];
    if (!nextIds.length) {
      if (!append) delete groups[key];
      return { ids: [], changed: !append };
    }
    if (steal) {
      const stolen = new Set(nextIds);
      for (const k of Object.keys(groups)) {
        if (k === key || !groups[k]?.length) continue;
        const left = groups[k].filter(id => !stolen.has(id));
        if (left.length) groups[k] = left;
        else delete groups[k];
      }
    }
    if (append) {
      const prev = filterAlive(groups[key], isAlive);
      const merged = [...new Set([...prev, ...nextIds])];
      groups[key] = merged;
      return { ids: merged, changed: true };
    }
    const assigned = [...new Set(nextIds)];
    groups[key] = assigned;
    return { ids: assigned, changed: true };
  }

  function assignFollower(unitId, followId) {
    if (unitId == null || followId == null) return false;
    let joined = false;
    for (const k of Object.keys(groups)) {
      const arr = groups[k];
      if (!arr?.length || !arr.includes(followId) || arr.includes(unitId)) continue;
      arr.push(unitId);
      joined = true;
    }
    return joined;
  }

  function recall(slot, { isAlive = null, nowMs = 0, forceFocus = false } = {}) {
    const key = String(slot);
    if (!groups[key]?.length) return { ids: [], doubleTap: false };
    const alive = filterAlive(groups[key], isAlive);
    if (!alive.length) {
      delete groups[key];
      return { ids: [], doubleTap: false };
    }
    groups[key] = alive;
    const isDouble = Boolean(forceFocus || (lastSlot === key && (nowMs - lastTapMs) < doubleTapMs));
    lastSlot = key;
    lastTapMs = nowMs;
    return { ids: alive.slice(), doubleTap: isDouble };
  }

  function prune(isAlive) {
    if (typeof isAlive !== 'function') return;
    for (const k of Object.keys(groups)) {
      const left = filterAlive(groups[k], isAlive);
      if (left.length) groups[k] = left;
      else delete groups[k];
    }
  }

  function clear() {
    for (const k of Object.keys(groups)) delete groups[k];
    lastSlot = null;
    lastTapMs = -Infinity;
  }

  return {
    groups,
    bind,
    assignFollower,
    recall,
    prune,
    clear,
    get lastSlot() { return lastSlot; },
    get lastTapMs() { return lastTapMs; },
  };
}

/** Picks the closest matching entity within `radius` (deterministic tie-break by smallest `id`). */
export function pickEntityAtPoint(entities, wx, wy, { radius = 1.6, filter = null } = {}) {
  if (!entities || !Number.isFinite(wx) || !Number.isFinite(wy)) return null;
  let best = null;
  let bestD = radius;
  for (const e of entities) {
    if (!e || e.dead) continue;
    if (filter && !filter(e)) continue;
    const d = Math.hypot((e.x || 0) - wx, (e.y || 0) - wy);
    if (d < bestD || (d === bestD && best && e.id < best.id)) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** Selects entity IDs whose screen projection falls inside a screen-space marquee rectangle. */
export function selectEntitiesInMarquee(entities, box, projectFn, { filter = null } = {}) {
  if (!entities || !box || typeof projectFn !== 'function') return [];
  const x0 = Math.min(box.x0, box.x1);
  const x1 = Math.max(box.x0, box.x1);
  const y0 = Math.min(box.y0, box.y1);
  const y1 = Math.max(box.y0, box.y1);
  const picked = [];
  for (const e of entities) {
    if (!e || e.dead) continue;
    if (filter && !filter(e)) continue;
    const scr = projectFn(e);
    if (scr && scr.visible !== false && scr.x >= x0 && scr.x <= x1 && scr.y >= y0 && scr.y <= y1) {
      picked.push(e.id);
    }
  }
  return picked;
}

/** Computes world-space centroid `{ x, y }` of a non-empty entity collection. */
export function computeCentroid(entities) {
  if (!entities) return null;
  let sx = 0, sy = 0, n = 0;
  for (const e of entities) {
    if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
    sx += e.x;
    sy += e.y;
    n++;
  }
  return n > 0 ? { x: sx / n, y: sy / n } : null;
}

/** Converts a screen-space drag delta into yaw-aligned ground-plane world camera pan offsets. */
export function computeCameraPanWorldDelta(dxPx, dyPx, yaw, dist, viewportW, speedScale = 1.1) {
  const vw = Math.max(1, viewportW || 1);
  const scale = ((dist || 1) * speedScale) / vw;
  const dx = (dxPx || 0) * scale;
  const dy = (dyPx || 0) * scale;
  const fx = -Math.sin(yaw || 0);
  const fy = -Math.cos(yaw || 0);
  const rx = -fy;
  const ry = fx;
  return {
    dx: -(rx * dx + fx * dy),
    dy: -(ry * dx + fy * dy),
  };
}
