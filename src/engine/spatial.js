// L1 Reusable RTS Engine Core — Deterministic Spatial Hash Grid
// Zero game-specific entity names; O(1) radius neighbor queries & extensible per-tick tag indexing.

const CELL_SHIFT = 3; // 8x8 tile buckets

/**
 * Rebuild per-tick spatial hash index on `world._spatial`.
 * Optional `hooks`: `{ init(sp), reset(sp), classify(e, sp) }` to maintain game-specific tag lists in the same O(N) pass.
 */
export function rebuildSpatialIndex(world, hooks = null) {
  const cols = (world.w >> CELL_SHIFT) + 1;
  const rows = (world.h >> CELL_SHIFT) + 1;
  const total = cols * rows;
  let sp = world._spatial;
  if (!sp || sp.cols !== cols || sp.rows !== rows) {
    sp = {
      cols,
      rows,
      buckets: Array.from({ length: total }, () => []),
    };
    hooks?.init?.(sp);
    world._spatial = sp;
  } else {
    for (let i = 0; i < total; i++) sp.buckets[i].length = 0;
    hooks?.reset?.(sp);
  }
  const classify = hooks?.classify || null;
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    const cx = Math.max(0, Math.min(cols - 1, Math.floor(e.x) >> CELL_SHIFT));
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(e.y) >> CELL_SHIFT));
    sp.buckets[cy * cols + cx].push(e);
    if (classify) classify(e, sp);
  }
  sp.tick = world.tickCount;
  return sp;
}

/**
 * Insert a newly spawned entity into an already-built current-tick spatial index.
 */
export function indexEntity(world, e, hooks = null) {
  const sp = world._spatial;
  if (!sp || sp.tick !== world.tickCount || !e || e.dead) return;
  const cx = Math.max(0, Math.min(sp.cols - 1, Math.floor(e.x) >> CELL_SHIFT));
  const cy = Math.max(0, Math.min(sp.rows - 1, Math.floor(e.y) >> CELL_SHIFT));
  sp.buckets[cy * sp.cols + cx].push(e);
  hooks?.classify?.(e, sp);
}

/**
 * Deterministic radius bucket query. Falls back safely to full scan if index wasn't built for current tick.
 */
export function forEachInRadius(world, x, y, r, fn) {
  const sp = world._spatial;
  if (!sp || sp.tick !== world.tickCount) {
    for (const e of world.entities.values()) {
      if (!e.dead) fn(e);
    }
    return;
  }
  const { cols, rows, buckets } = sp;
  const x0 = Math.max(0, Math.floor(x - r) >> CELL_SHIFT);
  const x1 = Math.min(cols - 1, Math.floor(x + r) >> CELL_SHIFT);
  const y0 = Math.max(0, Math.floor(y - r) >> CELL_SHIFT);
  const y1 = Math.min(rows - 1, Math.floor(y + r) >> CELL_SHIFT);
  for (let cy = y0; cy <= y1; cy++) {
    const rowOff = cy * cols;
    for (let cx = x0; cx <= x1; cx++) {
      const b = buckets[rowOff + cx];
      for (let i = 0; i < b.length; i++) {
        const e = b[i];
        if (!e.dead) fn(e);
      }
    }
  }
}
