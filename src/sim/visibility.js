import { ECON, TERRAIN_RULES, UNITS } from '../config.js';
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

// V192: 客户端全图上帝视野判定（严格区分观战/回放与 2v2/4v4 阵亡队友 observing && !spectating，杜绝阵亡队友穿雾报点）
export function hasFullVision(world) {
  if (!world) return false;
  if (world.noFog) return true;
  if (world.spectating || world.replaying) {
    return !(world.observerVision && world.sides?.[world.observerVision]);
  }
  return false;
}

// V192: 纯仿真确定性光学反隐判定（与本地 fog / spectating / replaying 无关，供 combat/cmdAttack 及表现层共用）
export function isStealthDetectedBySide(world, entity, side) {
  if (!world || !entity || entity.dead) return false;
  if (entity.kind !== 'unit' || !UNITS[entity.type]?.stealth) return true;
  if (world.allied(side, entity.side)) return true;
  if ((entity.cloak || 0) > 0) return true;
  for (const sc of world.scans || []) {
    if (world.allied(side, sc.side) && Math.hypot(entity.x - sc.x, entity.y - sc.y) <= sc.r) return true;
  }
  const near = ECON.cloak?.near ?? 2.6;
  for (const u of world.entities.values()) {
    if (u.dead || !world.allied(side, u.side)) continue;
    if (Math.hypot(u.x - entity.x, u.y - entity.y) <= near) return true;
  }
  return false;
}

// V192: 表现层光学隐形反隐判定（观战/回放全图可见，分阵营视角与对战严格要求反隐侦测）
export function isStealthDetected(world, entity, viewerSide = world?.localSide) {
  if (!world || !entity || entity.dead) return false;
  if (entity.kind !== 'unit' || !UNITS[entity.type]?.stealth) return true;
  if (hasFullVision(world)) return true;
  const vs = ((world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision])
    ? world.observerVision : viewerSide;
  return isStealthDetectedBySide(world, entity, vs);
}

// V192: 敌方未识破幻影坦克 3D 伪装树特例（仅在玩家实时视野内绘制无血条、不可点选、无任何 HUD 的普通伪装松树）
export function isMirageDisguisedTree(world, entity) {
  if (!world || !entity || entity.dead || entity.kind !== 'unit' || entity.type !== 'mirage') return false;
  if (visibleToPlayer(world, entity)) return false;
  if (hasFullVision(world)) return false;
  const tx = Math.floor(entity.x), ty = Math.floor(entity.y);
  if (!world.inBounds(tx, ty)) return false;
  if ((world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]) {
    const vs = world.observerVision;
    const grid = (world._obsGridTick === world.tickCount && world._obsGridSide === vs && world._obsGrid)
      ? world._obsGrid
      : (world._obsGrid = computeSideVisionGrid(world, vs, world._obsGrid), world._obsGridTick = world.tickCount, world._obsGridSide = vs, world._obsGrid);
    return grid[world.idx(tx, ty)] >= 2;
  }
  return world.fog[world.idx(tx, ty)] >= 2;
}

export function visibleToPlayer(world, entity) {
  if (!entity || entity.dead) return false;
  // V80+V192 观战/回放按指定阵营视角过滤可见单位与隐形反隐（纯表现层，默认 observerVision=null 保持全图上帝视角）
  if ((world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]) {
    const vs = world.observerVision;
    if (world.allied(vs, entity.side)) return true;
    if (!isStealthDetectedBySide(world, entity, vs)) return false;
    const grid = (world._obsGridTick === world.tickCount && world._obsGridSide === vs && world._obsGrid)
      ? world._obsGrid
      : (world._obsGrid = computeSideVisionGrid(world, vs, world._obsGrid), world._obsGridTick = world.tickCount, world._obsGridSide = vs, world._obsGrid);
    const tile = world.idx(Math.floor(entity.x), Math.floor(entity.y));
    return grid[tile] >= 2;
  }
  const me = world.localSide;
  if (world.noFog || world.spectating || world.replaying || world.allied(me, entity.side)) return true;
  if (!isStealthDetectedBySide(world, entity, me)) return false;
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
