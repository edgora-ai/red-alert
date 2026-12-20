// PR #24 职业 RTS 右键拖拽战术阵型引擎（纯模拟层，零 DOM，100% 确定性）
// 自动按兵种定位分层展开：前排重甲/泰坦/磁暴英雄 → 中排光棱/猎手/步兵/光棱指挥官 → 后排火箭炮/巡航导弹/狙击手 → 空中护航编队
// 支持水平一字横排 & 宽幅/Alt 凹形包抄弧形阵，与局域网锁步同步和 FW1 确定性录像天然兼容！

import { UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';
import { clamp } from './util.js';

const FRONT_TIER = new Set(['apoc', 'titan', 'tyrant', 'cheetah', 'aurora', 'volkov', 'mcv']);
const REAR_TIER = new Set(['mlrs', 'longsword', 'sniper']);

export function unitFormationTier(type) {
  const def = UNITS[type];
  if (def?.fly) return 3;
  if (FRONT_TIER.has(type)) return 0;
  if (REAR_TIER.has(type)) return 2;
  return 1;
}

export function computeFormationSlots(units, x0, y0, x1, y1, world = null, opts = {}) {
  if (!units?.length) {
    return { facing: 0, forward: { x: 1, y: 0 }, tangent: { x: 0, y: 1 }, arc: false, slots: [] };
  }
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  let dx = x1 - x0;
  let dy = y1 - y0;
  let span = Math.hypot(dx, dy);
  if (span < 0.05) { dx = 1; dy = 0; span = 1; }
  const tx = dx / span;
  const ty = dy / span;

  // 计算部队质心，确保阵型正面朝向远离质心（推进方向朝敌方）
  let cx = 0, cy = 0;
  for (const u of units) { cx += u.x; cy += u.y; }
  cx /= units.length; cy /= units.length;
  const vx = mx - cx, vy = my - cy;
  let fx = -ty, fy = tx;
  if (vx * fx + vy * fy < 0) { fx = -fx; fy = -fy; }
  const facing = Math.atan2(fy, fx);
  const arc = !!(opts.arc || span >= 10);

  // 按战术定位分 4 层（前甲/中锋/后炮/空军），同层按原横坐标投影排序减少行军交叉打结
  const buckets = [[], [], [], []];
  for (const u of units) buckets[unitFormationTier(u.type)].push(u);
  for (const b of buckets) {
    b.sort((a, c) => ((a.x - mx) * tx + (a.y - my) * ty) - ((c.x - mx) * tx + (c.y - my) * ty) || a.id - c.id);
  }

  const maxX = (world?.w ?? 96) - 1.5;
  const maxY = (world?.h ?? 96) - 1.5;
  const slots = [];
  let groundRowIdx = 0;

  for (let tier = 0; tier < 4; tier++) {
    const group = buckets[tier];
    if (!group.length) continue;
    const isAir = tier === 3;
    const rowDepth = isAir ? 0.9 : groundRowIdx * 1.75;
    if (!isAir) groundRowIdx++;

    const count = group.length;
    const minStep = group.every(u => UNITS[u.type]?.inf) ? 0.9 : 1.35;
    const rowWidth = Math.max(span, (count - 1) * minStep);

    for (let i = 0; i < count; i++) {
      const u = group[i];
      const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1; // -1 .. +1
      const along = frac * (rowWidth * 0.5);
      // 凹形包抄弧（两翼向前包卷，火力汇聚阵前中心）或空军 V 形护航翼
      const curveForward = isAir
        ? -Math.abs(frac) * 1.4
        : arc ? (frac * frac) * Math.min(2.6, rowWidth * 0.22) : 0;

      let sx = clamp(mx + tx * along + fx * (curveForward - rowDepth), 1.5, maxX);
      let sy = clamp(my + ty * along + fy * (curveForward - rowDepth), 1.5, maxY);

      const amp = !!UNITS[u.type]?.amphibious;
      if (world && !isAir && world.isBlocked(Math.floor(sx), Math.floor(sy), amp)) {
        const open = nearestOpen(world, Math.floor(sx), Math.floor(sy), 4, amp);
        if (open) { sx = open.x + 0.5; sy = open.y + 0.5; }
      }
      slots.push({ id: u.id, x: +sx.toFixed(2), y: +sy.toFixed(2), tier });
    }
  }

  return { facing, forward: { x: fx, y: fy }, tangent: { x: tx, y: ty }, arc, slots };
}
