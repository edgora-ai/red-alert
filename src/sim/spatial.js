// V51 确定性空间哈希网格索引（O(1) 邻域索敌 / 光环查询，消除百人团战 O(N²) 卡顿尖峰）
// 纯模拟层：零 DOM 依赖、零 Math.random、严格保持实体插入顺序确定性（100% 兼容回放与锁步）。

const CELL_SHIFT = 3; // 8 格为一桶（96×96 地图共 12×12 = 144 桶，极低遍历与清零开销）

export function rebuildSpatialIndex(world) {
  const cols = (world.w >> CELL_SHIFT) + 1;
  const rows = (world.h >> CELL_SHIFT) + 1;
  const total = cols * rows;
  let sp = world._spatial;
  if (!sp || sp.cols !== cols || sp.rows !== rows) {
    sp = {
      cols,
      rows,
      buckets: Array.from({ length: total }, () => []),
      officers: [],
      volkovs: [],
    };
    world._spatial = sp;
  } else {
    for (let i = 0; i < total; i++) sp.buckets[i].length = 0;
    sp.officers.length = 0;
    sp.volkovs.length = 0;
  }
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    const cx = Math.max(0, Math.min(cols - 1, Math.floor(e.x) >> CELL_SHIFT));
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(e.y) >> CELL_SHIFT));
    sp.buckets[cy * cols + cx].push(e);
    if (e.kind === 'unit') {
      if (e.type === 'volkov') sp.volkovs.push(e);
      if (e.type === 'vanguard' || e.type === 'volkov' || (e.level || 0) >= 2) {
        sp.officers.push(e);
      }
    }
  }
  sp.tick = world.tickCount;
  return sp;
}

// 确定性半径桶查询：若尚未构建本帧索引（例如单测直接调用），透明回退全量实体集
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
