// L1 Reusable RTS Engine Core — Deterministic 8-Way Tile A* Pathfinder & Nearest Open Tile Search
// Zero game-specific constants: delegates passability exclusively to `world.inBounds` / `world.isBlocked`.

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

function defaultDistToBuilding(pt, b) {
  const x0 = b.tx ?? Math.floor(b.x);
  const y0 = b.ty ?? Math.floor(b.y);
  const x1 = x0 + (b.w || 1);
  const y1 = y0 + (b.h || 1);
  const dx = pt.x < x0 ? x0 - pt.x : (pt.x > x1 ? pt.x - x1 : 0);
  const dy = pt.y < y0 ? y0 - pt.y : (pt.y > y1 ? pt.y - y1 : 0);
  return Math.hypot(dx, dy);
}

export function findPath(world, startX, startY, tx, ty, fly, maxExpand = Infinity, buildingReach = Math.SQRT1_2, amphibious = false) {
  let sx = Math.floor(startX), sy = Math.floor(startY);
  tx = Math.floor(tx); ty = Math.floor(ty);
  if (fly) return [{ x: tx + 0.5, y: ty + 0.5 }];
  if (!world.inBounds(sx, sy) || !world.inBounds(tx, ty)) return null;

  if (world.isBlocked(sx, sy, amphibious)) {
    const salt = nearestOpen(world, sx, sy, 3, amphibious);
    if (!salt) return null;
    sx = salt.x; sy = salt.y;
    startX = sx + 0.5; startY = sy + 0.5;
  }

  const building = world.buildingAt?.(tx, ty);
  if (!building && world.isBlocked(tx, ty, amphibious)) {
    const alt = nearestOpen(world, tx, ty, 3, amphibious);
    if (!alt) return null;
    tx = alt.x; ty = alt.y;
  }
  if (sx === tx && sy === ty) return [];

  if (!building && Math.abs(tx - sx) <= 8 && Math.abs(ty - sy) <= 8 && lineClear(world, startX, startY, tx + 0.5, ty + 0.5, amphibious)) {
    return [{ x: tx + 0.5, y: ty + 0.5 }];
  }

  const W = world.w, H = world.h;
  const start = sy * W + sx;
  const bDistFn = world.distToBuilding
    ? (pt, b) => world.distToBuilding(pt, b)
    : defaultDistToBuilding;
  const remaining = building
    ? (column, row) => Math.max(0, bDistFn({ x: column + 0.5, y: row + 0.5 }, building) - buildingReach)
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
  let guard = Math.min(W * H * 4, maxExpand);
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
    if (nearest === start) return [];
    goal = nearest;
  }

  const rev = [];
  let cur = goal;
  while (cur !== start && cur !== undefined) {
    rev.push({ x: (cur % W) + 0.5, y: ((cur / W) | 0) + 0.5 });
    cur = came[cur];
  }
  rev.reverse();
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
  const LOOKAHEAD = 24;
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
        if (!world.isBlocked(nx, ny, amphibious)) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  return null;
}
