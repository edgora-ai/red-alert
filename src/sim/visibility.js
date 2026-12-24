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

export function visibleToPlayer(world, entity) {
  if (!entity || entity.dead) return false;
  const me = world.localSide;
  if (world.spectating || world.replaying || world.allied(me, entity.side)) return true;
  const tile = world.idx(Math.floor(entity.x), Math.floor(entity.y));
  return world.fog[tile] >= (entity.kind === 'building' ? 1 : 2);
}

export function updateVisibility(world) {
  const { fog, visionMask, w: width, h: height } = world;
  const me = world.localSide;
  if (world.spectating) {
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
  for (const entity of world.entities.values()) {
    if (entity.dead || !world.allied(me, entity.side)) continue;
    const column = Math.floor(entity.x), row = Math.floor(entity.y);
    const radius = (entity.sight || 5) + (entityOnHighGround(world, entity) ? TERRAIN_RULES.highGround.sightBonus : 0);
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
