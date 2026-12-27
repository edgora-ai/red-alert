// L1 Reusable RTS Engine Core — Deterministic Fog-of-War Vision Grid Rasterizer
// Zero game-specific entity names or terrain rules; callers inject optional sight radius / reveal hooks.

const sightRowsCache = new Map();

export function sightRowsFor(radius) {
  if (sightRowsCache.has(radius)) return sightRowsCache.get(radius);
  const rows = [];
  for (let offset = -Math.floor(radius); offset <= radius; offset++) {
    rows.push({ offset, span: Math.floor(Math.sqrt(radius * radius - offset * offset)) });
  }
  sightRowsCache.set(radius, rows);
  return rows;
}

/**
 * Rasterize circle-based fog-of-war visibility (0=unseen, 2=visible) for `viewSide`.
 * @param {object} world Must provide `{ w, h, entities, allied(a,b), sides?, scans? }`
 * @param {string} viewSide
 * @param {object} [opts] `{ out?: Uint8Array, fullReveal?: boolean, sightRadiusFn?: (w,e) => number, scans?: Array<{x,y,r,side}> }`
 */
export function computeVisionGrid(world, viewSide, opts = {}) {
  const { w: width, h: height } = world;
  const out = opts.out;
  const grid = out && out.length === width * height ? out : new Uint8Array(width * height);
  grid.fill(0);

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
