import { ECON, TERRAIN_RULES, UNITS } from '../config.js';
import { computeVisionGrid } from '../engine/visibility.js';
import { entityOnHighGround } from './terrainOps.js';

// V80 观战/录像按阵营纯只读视野判定（绝不改写 world.fog，100% 保持 FW1 回放确定性）
export function computeSideVisionGrid(world, viewSide, out = null) {
  const hasFullReveal = !!world.noFog || Object.entries(world.mapReveal || {}).some(([s, t]) => t > 0 && world.allied(viewSide, s));
  const blizzardPenalty = (world.blizzardTicks || 0) > 0 ? 2 : 0;
  return computeVisionGrid(world, viewSide, {
    out,
    fullReveal: hasFullReveal,
    sightRadiusFn: (w, entity) => Math.max(3, (entity.sight || 5) + (entityOnHighGround(w, entity) ? TERRAIN_RULES.highGround.sightBonus : 0) - blizzardPenalty),
  });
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

const STEALTH_DETECTOR_RADIUS = 6.5;
const STEALTH_DETECTOR_BUILDINGS = new Set(['radar', 'tesla', 'prism_tower']);

// V192+P1-B: 纯仿真确定性光学反隐判定（己方近身 + 卫星扫描 + 雷达站/防空车/磁暴塔/光棱塔 6.5 格反隐传感）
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
    const isDetector = (u.kind === 'unit' && u.type === 'hunter')
      || (u.kind === 'building' && STEALTH_DETECTOR_BUILDINGS.has(u.type) && !u.poweredOff && !(u.stun > 0));
    const detectR = isDetector ? STEALTH_DETECTOR_RADIUS : near;
    if (Math.hypot(u.x - entity.x, u.y - entity.y) <= detectR) return true;
  }
  return false;
}

// P1-B: 刷新指定阵营的建筑侦察记忆（一旦进入实时视野 fog>=2 即持久化记录，撤离后仍记住已知建筑坐标）
export function refreshAiIntel(world, side) {
  if (!world || !side) return;
  const grid = getObserverVisionGrid(world, side);
  const intel = ((world._aiIntel ??= {})[side] ??= new Set());
  for (const e of world.entities.values()) {
    if (e.dead || e.kind !== 'building' || !world.hostile(side, e.side)) continue;
    const tx = Math.floor(e.x), ty = Math.floor(e.y);
    if (world.inBounds(tx, ty) && grid[world.idx(tx, ty)] >= 2) intel.add(e.id);
  }
}

// P1-B: AI 公平视野判定（建筑探索即记住位置 intel/fog>=1，移动单位必须实时视野 fog>=2 且已反隐，杜绝透视作弊）
export function isEntitySeenBySide(world, side, entity) {
  if (!world || !entity || entity.dead) return false;
  if (world.noFog || world.allied(side, entity.side)) return true;
  if (entity.kind === 'unit' && !isStealthDetectedBySide(world, entity, side)) return false;
  const grid = getObserverVisionGrid(world, side);
  const tx = Math.floor(entity.x), ty = Math.floor(entity.y);
  if (!world.inBounds(tx, ty)) return false;
  const v = grid[world.idx(tx, ty)];
  if (v >= 2) {
    if (entity.kind === 'building') {
      ((world._aiIntel ??= {})[side] ??= new Set()).add(entity.id);
    }
    return true;
  }
  if (entity.kind === 'building') {
    const intel = world._aiIntel?.[side];
    if (v >= 1 || intel?.has(entity.id)) return true;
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

// Single per-tick cached side vision grid shared by world.fogAt(), visibleToPlayer(), terrain.js & minimap.js
export function getObserverVisionGrid(world, side) {
  if (world._obsGridTick === world.tickCount && world._obsGridSide === side && world._obsGrid) {
    return world._obsGrid;
  }
  world._obsGrid = computeSideVisionGrid(world, side, world._obsGrid || null);
  world._obsGridTick = world.tickCount;
  world._obsGridSide = side;
  return world._obsGrid;
}

// V192: 敌方未识破幻影坦克 3D 伪装树特例（仅在玩家实时视野内绘制无血条、不可点选、无任何 HUD 的普通伪装松树）
export function isMirageDisguisedTree(world, entity) {
  if (!world || !entity || entity.dead || entity.kind !== 'unit' || entity.type !== 'mirage') return false;
  if (visibleToPlayer(world, entity)) return false;
  if (hasFullVision(world)) return false;
  const tx = Math.floor(entity.x), ty = Math.floor(entity.y);
  if (!world.inBounds(tx, ty)) return false;
  if ((world.spectating || world.replaying) && world.observerVision && world.sides?.[world.observerVision]) {
    return getObserverVisionGrid(world, world.observerVision)[world.idx(tx, ty)] >= 2;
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
    const grid = getObserverVisionGrid(world, vs);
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
  const { fog, visionMask } = world;
  const me = world.localSide;
  if (world.spectating || world.noFog) {
    if (!world.fullVision) {
      fog.fill(2);
      world.fogVersion++;
      world.fullVision = true;
    }
    return;
  }
  computeSideVisionGrid(world, me, visionMask);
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
