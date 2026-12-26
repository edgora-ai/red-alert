import { TERRAIN_RULES, UNITS } from '../config.js';
import { entityOnHighGround } from './terrainOps.js';

const sightRows = new Map();

function rowsFor(radius) {
  if (sightRows.has(radius)) return sightRows.get(radius);
  const rows = [];
  for (let offset = -Math.floor(radius); offset <= radius; offset++) {
    rows.push({ offset, span: Math.floor(Math.sqrt(radius * radius - offset * offset)) });
  }
  sightRows.set(radius, rows);
  return rows;
}

// V80 观战/录像按阵营纯只读视野判定（绝不改写 world.fog，100% 保持 FW1 回放确定性）
export function computeSideVisionGrid(world, viewSide, out = null) {
  const { w: width, h: height } = world;
  const grid = out && out.length === width * height ? out : new Uint8Array(width * height);
  grid.fill(0);
  if (!viewSide || !world.sides?.[viewSide]) {
    grid.fill(2);
    return grid;
  }
  const hasFullReveal = !!world.noFog || Object.entries(world.mapReveal || {}).some(([s, t]) => t > 0 && world.allied(viewSide, s));
  if (hasFullReveal) {
    grid.fill(2);
    return grid;
  }
  const blizzardPenalty = (world.blizzardTicks || 0) > 0 ? 2 : 0;
  for (const entity of world.entities.values()) {
    if (entity.dead || !world.allied(viewSide, entity.side)) continue;
    const column = Math.floor(entity.x), row = Math.floor(entity.y);
    const radius = Math.max(3, (entity.sight || 5) + (entityOnHighGround(world, entity) ? TERRAIN_RULES.highGround.sightBonus : 0) - blizzardPenalty);
    for (const { offset, span } of rowsFor(radius)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      grid.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }
  for (const scan of world.scans ?? []) {
    if (!world.allied(viewSide, scan.side)) continue;
    const column = Math.floor(scan.x), row = Math.floor(scan.y);
    for (const { offset, span } of rowsFor(scan.r)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      grid.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }
  return grid;
}

export function visibleToPlayer(world, entity) {
  if (!entity || entity.dead) return false;
  // V80 观战/回放按指定阵营视角过滤可见单位（纯表现层，默认 observerVision=null 保持全图上帝视角）
  if ((world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]) {
    const vs = world.observerVision;
    if (world.allied(vs, entity.side)) return true;
    const grid = (world._obsGridTick === world.tickCount && world._obsGridSide === vs && world._obsGrid)
      ? world._obsGrid
      : (world._obsGrid = computeSideVisionGrid(world, vs, world._obsGrid), world._obsGridTick = world.tickCount, world._obsGridSide = vs, world._obsGrid);
    const tile = world.idx(Math.floor(entity.x), Math.floor(entity.y));
    return grid[tile] >= 2;
  }
  const me = world.localSide;
  if (world.noFog || world.spectating || world.replaying || world.allied(me, entity.side)) return true;
  const tile = world.idx(Math.floor(entity.x), Math.floor(entity.y));
  return world.fog[tile] >= (entity.kind === 'building' ? 1 : 2);
}

export function updateVisibility(world) {
  const { fog, visionMask, w: width, h: height } = world;
  const me = world.localSide;
  if (world.spectating || world.noFog) {
    if (!world.fullVision) {
      fog.fill(2);
      world.fogVersion++;
      world.fullVision = true;
    }
    return;
  }
  visionMask.fill(0);
  // V52 传说补给箱「全图卫星透视」临时揭开整张战区战争迷雾
  const hasFullReveal = Object.entries(world.mapReveal || {}).some(([s, t]) => t > 0 && world.allied(me, s));
  if (hasFullReveal) {
    visionMask.fill(2);
  }
  const blizzardPenalty = (world.blizzardTicks || 0) > 0 ? 2 : 0;
  for (const entity of world.entities.values()) {
    if (entity.dead || !world.allied(me, entity.side)) continue;
    const column = Math.floor(entity.x), row = Math.floor(entity.y);
    const radius = Math.max(3, (entity.sight || 5) + (entityOnHighGround(world, entity) ? TERRAIN_RULES.highGround.sightBonus : 0) - blizzardPenalty);
    for (const { offset, span } of rowsFor(radius)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      visionMask.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }
  // M5 卫星扫描临时视野：与友军视野共同写入 visionMask（自然驱动迷雾纹理与小地图）
  for (const scan of world.scans ?? []) {
    if (!world.allied(me, scan.side)) continue;
    const column = Math.floor(scan.x), row = Math.floor(scan.y);
    for (const { offset, span } of rowsFor(scan.r)) {
      const line = row + offset;
      if (line < 0 || line >= height) continue;
      const start = line * width;
      visionMask.fill(2, start + Math.max(0, column - span), start + Math.min(width, column + span + 1));
    }
  }
  let changed = false;
  for (let tile = 0; tile < fog.length; tile++) {
    const next = visionMask[tile] || (fog[tile] ? 1 : 0);
    if (fog[tile] === next) continue;
    fog[tile] = next;
    changed = true;
  }
  if (changed) world.fogVersion++;

  for (const unit of world.entities.values()) {
    if (unit.kind !== 'unit' || !UNITS[unit.type]?.fly || !world.hostile(me, unit.side)) continue;
    if (world.announcedFly?.has(unit.id) || !visibleToPlayer(world, unit)) continue;
    (world.announcedFly ??= new Set()).add(unit.id);
    world.messages.push({ side: me, text: `⚠ 侦测到敌方${UNITS[unit.type].name}！部署防空火力！`, ttl: 180 });
    world.events.push({ type: 'siren', x: unit.x, y: unit.y });
    world.alerts.push({ x: unit.x, y: unit.y, ttl: 75, max: 75, side: me });
  }
}
