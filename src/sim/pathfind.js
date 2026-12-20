// A* 寻路：瓦片网格、8 方向；飞行单位返回直线

import { T, PASSABLE } from '../config.js';

// 小二叉堆
class Heap {
  constructor() {
    this.items = [];
    this.priorities = [];
    this.size = 0;
  }
  push(item, priority) {
    const { items, priorities } = this;
    let index = this.size++;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (priorities[parent] <= priority) break;
      items[index] = items[parent];
      priorities[index] = priorities[parent];
      index = parent;
    }
    items[index] = item;
    priorities[index] = priority;
  }
  pop() {
    const { items, priorities } = this;
    const top = items[0], size = --this.size;
    const last = items[size], priority = priorities[size];
    let index = 0;
    while (index * 2 + 1 < size) {
      let child = index * 2 + 1;
      if (child + 1 < size && priorities[child + 1] < priorities[child]) child++;
      if (priorities[child] >= priority) break;
      items[index] = items[child];
      priorities[index] = priorities[child];
      index = child;
    }
    items[index] = last;
    priorities[index] = priority;
    return top;
  }
}

const workspaces = new WeakMap();

function beginSearch(world) {
  const size = world.w * world.h;
  let workspace = workspaces.get(world);
  if (!workspace || workspace.closed.length !== size) {
    workspace = {
      open: new Heap(), closed: new Uint8Array(size), came: new Int32Array(size),
      gScore: new Float64Array(size), heuristic: new Float64Array(size),
    };
    workspaces.set(world, workspace);
  }
  workspace.open.size = 0;
  workspace.closed.fill(0);
  workspace.gScore.fill(Infinity);
  return workspace;
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
];

// world 需暴露：w, h, idx(tx,ty), tiles, isBlocked(tx,ty,amphibious)
// maxExpand：单次搜索展开上限（大兵团跨帧摊销用，默认全图；繁忙时调小防卡顿）
export function findPath(world, startX, startY, tx, ty, fly, maxExpand = Infinity, buildingReach = Math.SQRT1_2, amphibious = false) {
  let sx = Math.floor(startX), sy = Math.floor(startY);
  tx = Math.floor(tx); ty = Math.floor(ty);
  if (fly) return [{ x: tx + 0.5, y: ty + 0.5 }];
  if (!world.inBounds(sx, sy) || !world.inBounds(tx, ty)) return null;

  // 起点被挡（单位恰在建筑 footprint 内等）：吸附最近可达格再搜——否则 A* 全邻居被挡返回 null
  if (world.isBlocked(sx, sy, amphibious)) {
    const salt = nearestOpen(world, sx, sy, 3, amphibious);
    if (!salt) return null;
    sx = salt.x; sy = salt.y;
    startX = sx + 0.5; startY = sy + 0.5;
  }

  // 目标被挡时吸附最近可达格
  const building = world.buildingAt?.(tx, ty);
  if (!building && world.isBlocked(tx, ty, amphibious)) {
    const alt = nearestOpen(world, tx, ty, 3, amphibious);
    if (!alt) return null;
    tx = alt.x; ty = alt.y;
  }
  if (sx === tx && sy === ty) return [];

  // 短距直连近道：8 格内直线无遮挡直接走（省掉 A* 开销，大兵团常用）
  if (!building && Math.abs(tx - sx) <= 8 && Math.abs(ty - sy) <= 8 && lineClear(world, startX, startY, tx + .5, ty + .5, amphibious)) {
    return [{ x: tx + 0.5, y: ty + 0.5 }];
  }

  const W = world.w, H = world.h;
  const start = sy * W + sx;
  const remaining = building
    ? (column, row) => Math.max(0, world.distToBuilding({ x: column + 0.5, y: row + 0.5 }, building) - buildingReach)
    : (column, row) => Math.hypot(tx - column, ty - row);
  const initialDistance = remaining(sx, sy);
  if (building && initialDistance === 0) {
    return startX === sx + 0.5 && startY === sy + 0.5 ? [] : [{ x: sx + 0.5, y: sy + 0.5 }];
  }
  let goal = null, nearest = start;
  const { gScore, heuristic, came, open, closed } = beginSearch(world);
  gScore[start] = 0;
  heuristic[start] = initialDistance;
  open.push(start, 0);
  let guard = Math.min(W * H * 4, maxExpand); // 防爆保护 + 跨帧预算熔断
  let expanded = 0;

  while (open.size && guard-- > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    const cx = cur % W, cy = (cur / W) | 0;
    if (heuristic[cur] === 0) { goal = cur; break; }
    closed[cur] = 1;
    if (++expanded >= maxExpand) break;
    const cg = gScore[cur];

    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (closed[ni]) continue;
      if (world.isBlocked(nx, ny, amphibious)) continue;
      // 禁止穿墙角
      if (dx && dy && (world.isBlocked(cx + dx, cy, amphibious) || world.isBlocked(cx, cy + dy, amphibious))) continue;
      const ng = cg + cost;
      if (ng < gScore[ni]) {
        if (gScore[ni] === Infinity) {
          heuristic[ni] = remaining(nx, ny);
          if (heuristic[ni] < heuristic[nearest]) nearest = ni;
        }
        gScore[ni] = ng;
        came[ni] = cur;
        open.push(ni, ng + heuristic[ni]);
      }
    }
  }
  if (goal === null) {
    // 预算熔断/不可达：能往目标方向蹭就蹭（取 open 中 h 最小的已见点），绝不罚站
    if (nearest === start) return [];
    goal = nearest;
  }

  // 回溯路径（瓦片中心点），去掉起点
  const rev = [];
  let cur = goal;
  while (cur !== start && cur !== undefined) {
    rev.push({ x: (cur % W) + 0.5, y: ((cur / W) | 0) + 0.5 });
    cur = came[cur];
  }
  rev.reverse();
  // 路径拉直：视线可达的中间点直接跳过（减少折线抖动 + 移动更快）
  return smoothPath(world, startX, startY, rev, amphibious);
}

function lineClear(world, startX, startY, endX, endY, amphibious = false) {
  let column = Math.floor(startX), row = Math.floor(startY);
  const lastColumn = Math.floor(endX), lastRow = Math.floor(endY);
  const dx = Math.abs(endX - startX), dy = Math.abs(endY - startY);
  const stepX = Math.sign(endX - startX), stepY = Math.sign(endY - startY);
  let edgeX = (stepX > 0 ? column + 1 - startX : startX - column) * dy;
  let edgeY = (stepY > 0 ? row + 1 - startY : startY - row) * dx;
  while (column !== lastColumn || row !== lastRow) {
    const crossX = edgeX <= edgeY, crossY = edgeY <= edgeX;
    if (crossX && crossY && (world.isBlocked(column + stepX, row, amphibious) || world.isBlocked(column, row + stepY, amphibious))) return false;
    if (crossX) { column += stepX; edgeX += dy; }
    if (crossY) { row += stepY; edgeY += dx; }
    if (world.isBlocked(column, row, amphibious)) return false;
  }
  return true;
}

function smoothPath(world, sx, sy, path, amphibious = false) {
  if (path.length < 3) return path;
  const out = [];
  let ax = sx, ay = sy;
  let i = 0;
  const LOOKAHEAD = 24; // 前看窗口：全程前看是 O(n²) 视线检测，长路径峰值可到几十万次阻挡查询
  while (i < path.length) {
    let j = Math.min(path.length - 1, i + LOOKAHEAD);
    for (; j > i; j--) {
      if (lineClear(world, ax, ay, path[j].x, path[j].y, amphibious)) break;
    }
    out.push(path[j]);
    ax = path[j].x; ay = path[j].y;
    i = j + 1;
  }
  return out;
}

export function nearestOpen(world, tx, ty, radius, amphibious = false) {
  for (let r = 1; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = tx + dx, ny = ty + dy;
        if (!world.inBounds(nx, ny)) continue;
        const tile = world.tiles[world.idx(nx, ny)];
        const tileOk = PASSABLE[tile] || (amphibious && tile === T.WATER);
        if (tileOk && !world.isBlocked(nx, ny, amphibious)) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  return null;
}
