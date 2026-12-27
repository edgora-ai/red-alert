// L1 Reusable RTS Engine Core — Deterministic Fog-of-War Vision Grid Rasterizer
// Zero game-specific entity names or terrain rules; supports optional explored-shroud persistence.

const sightRowsCache = new Map();
const MAX_SIGHT_CACHE = 128;

export function sightRowsFor(radius) {
  const r = Math.max(0.5, Math.round(Number(radius || 1) * 2) / 2);
  if (sightRowsCache.has(r)) return sightRowsCache.get(r);
  const rows = [];
  for (let offset = -Math.floor(r); offset <= r; offset++) {
    rows.push({ offset, span: Math.floor(Math.sqrt(r * r - offset * offset)) });
  }
  if (sightRowsCache.size >= MAX_SIGHT_CACHE) sightRowsCache.clear();
  sightRowsCache.set(r, rows);
  return rows;
}

/**
 * Rasterize circle-based fog-of-war visibility (0=unseen, 1=explored shroud, 2=visible) for `viewSide`.
 * @param {object} world Must provide `{ w, h, entities, allied(a,b), sides?, scans? }`
 * @param {string} viewSide
 * @param {object} [opts] `{ out?: Uint8Array, preserveExplored?: boolean, fullReveal?: boolean, sightRadiusFn?: (w,e) => number, scans?: Array<{x,y,r,side}> }`
 */
export function computeVisionGrid(world, viewSide, opts = {}) {
  const { w: width, h: height } = world;
  const out = opts.out;
  const grid = out && out.length === width * height ? out : new Uint8Array(width * height);
  if (opts.preserveExplored) {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === 2) grid[i] = 1;
    }
  } else {
    grid.fill(0);
  }

  if (!viewSide || (world.sides && !world.sides[viewSide])) {
    grid.fill(2);
    return grid;
  }
  if (opts.fullReveal || world.noFog) {
    grid.fill(2);
    return grid;
  }

  const sightRadiusFn = opts.sightRadiusFn || ((_w, e) => e.sight || 5);
  for (const entity of world.entities.values()) {
    if (entity.dead || !world.allied(viewSide, entity.side)) continue;
    const column = Math.floor(entity.x);
    const row = Math.floor(entity.y);
    const radius = Math.max(1, sightRadiusFn(world, entity));
    for (const { offset, span } of sightRowsFor(radius)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      grid.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }

  const scans = opts.scans ?? world.scans ?? [];
  for (const scan of scans) {
    if (!world.allied(viewSide, scan.side)) continue;
    const column = Math.floor(scan.x);
    const row = Math.floor(scan.y);
    for (const { offset, span } of sightRowsFor(scan.r)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      grid.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }
  return grid;
}
