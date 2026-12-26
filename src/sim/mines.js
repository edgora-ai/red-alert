// PR #32 工程师潜伏反装甲雷场系统（纯模拟层，零 DOM、严格确定性）
// 工程师按 [D] 花费 $200 向前方布设 3 枚三角交错反装甲地雷；对敌隐身（狙击手/工程师/卫星扫描可排雷显形），
// 踩雷触发 195 高爆溅射 + 1.8s 断履减速（移速 45%）。

import { TICK_RATE, UNITS } from '../config.js';

export const MINE_RULES = {
  cost: 200,
  count: 3,
  cooldown: 12 * TICK_RATE,
  maxPerSide: 18,
  armTicks: 24,
  lifeTicks: 360 * TICK_RATE,
  triggerRadius: 0.95,
  splash: 2.3,
  dmg: 195,
  crippleTicks: 54,
  crippleSpeedMul: 0.45,
  detectNear: 2.4,
  detectSpecialist: 4.8,
  disarmRadius: 2.6,
  disarmBounty: 50,
};

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function initMines(world) {
  world.mines = [];
  world.nextMineId = 1;
}

// V191: 纯仿真层、与观战/回放/localSide 无关的确定性地雷侦测判定（供 AI 排雷使用，杜绝回放与联机锁步失步）
export function isMineDetectedBySide(world, mine, side) {
  if (!mine || !world) return false;
  if (world.allied(side, mine.side)) return true;
  const tx = Math.floor(mine.x), ty = Math.floor(mine.y);
  if (!world.inBounds(tx, ty)) return false;
  for (const sc of world.scans || []) {
    if (world.allied(side, sc.side) && dist(mine.x, mine.y, sc.x, sc.y) <= sc.r) return true;
  }
  for (const u of world.entities.values()) {
    if (u.dead || u.kind !== 'unit' || !world.allied(side, u.side)) continue;
    const d = dist(u.x, u.y, mine.x, mine.y);
    if (d <= MINE_RULES.detectNear) return true;
    if ((u.type === 'sniper' || u.type === 'engineer') && d <= MINE_RULES.detectSpecialist) return true;
  }
  return false;
}

export function isMineVisibleTo(world, mine, viewerSide) {
  if (!mine) return false;
  const isObs = !!(world.spectating || world.replaying);
  const effectiveViewer = isObs && world.observerVision && world.sides?.[world.observerVision]
    ? world.observerVision
    : viewerSide;
  if (isObs && !world.observerVision) return true;
  if (world.allied(effectiveViewer, mine.side)) return true;
  const tx = Math.floor(mine.x), ty = Math.floor(mine.y);
  if (!world.inBounds(tx, ty)) return false;
  if (!isObs && world.fog[world.idx(tx, ty)] !== 2) return false;
  for (const sc of world.scans || []) {
    if (world.allied(effectiveViewer, sc.side) && dist(mine.x, mine.y, sc.x, sc.y) <= sc.r) return true;
  }
  for (const u of world.entities.values()) {
    if (u.dead || u.kind !== 'unit' || !world.allied(effectiveViewer, u.side)) continue;
    const d = dist(u.x, u.y, mine.x, mine.y);
    if (d <= MINE_RULES.detectNear) return true;
    if ((u.type === 'sniper' || u.type === 'engineer') && d <= MINE_RULES.detectSpecialist) return true;
  }
  return false;
}

export function deployMinefield(world, side, eng) {
  if (!world || !eng || eng.dead || eng.side !== side || !UNITS[eng.type]?.capture) return false;
  if ((eng.mineCd || 0) > 0) {
    if (side === world.humanSide) {
      const sec = Math.ceil(eng.mineCd / TICK_RATE);
      world.messages.push({ side, text: `💣 布雷冷却中（剩余 ${sec}s）`, ttl: 70 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  if (world.credits[side] < MINE_RULES.cost) {
    if (side === world.humanSide) {
      world.messages.push({ side, text: `资金不足：布设反装甲雷场需要 $${MINE_RULES.cost}`, ttl: 80 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  const baseDir = Number.isFinite(eng.dir) ? eng.dir : 0;
  const offsets = [
    [1.15, 0],
    [1.05, 0.72],
    [1.05, -0.72],
  ];
  const spots = [];
  for (const [r, da] of offsets) {
    const ang = baseDir + da;
    const mx = Math.max(1, Math.min(world.w - 1, eng.x + Math.cos(ang) * r));
    const my = Math.max(1, Math.min(world.h - 1, eng.y + Math.sin(ang) * r));
    const tx = Math.floor(mx), ty = Math.floor(my);
    if (world.isBlocked(tx, ty)) continue;
    if (world.mines.some(m => dist(m.x, m.y, mx, my) < 0.75)) continue;
    spots.push({ x: mx, y: my });
  }
  if (!spots.length) {
    if (side === world.humanSide) {
      world.messages.push({ side, text: '前方地形受阻，无法布设地雷', ttl: 75 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  world.credits[side] -= MINE_RULES.cost;
  if (world.stats?.[side]) world.stats[side].spent += MINE_RULES.cost;
  eng.mineCd = MINE_RULES.cooldown;
  eng.path = null;
  for (const s of spots) {
    world.mines.push({
      id: world.nextMineId++,
      side,
      x: s.x,
      y: s.y,
      arm: MINE_RULES.armTicks,
      life: MINE_RULES.lifeTicks,
    });
  }
  // 限制单方最大地雷数量，超额自动回收最早地雷
  const own = world.mines.filter(m => m.side === side);
  if (own.length > MINE_RULES.maxPerSide) {
    const dropIds = new Set(own.slice(0, own.length - MINE_RULES.maxPerSide).map(m => m.id));
    world.mines = world.mines.filter(m => !dropIds.has(m.id));
  }
  world.fx.push({ type: 'minePlant', x: eng.x, y: eng.y, side, ttl: 14, max: 14 });
  world.events.push({ type: 'minePlant', x: eng.x, y: eng.y, side });
  if (side === world.humanSide) {
    world.messages.push({ side, text: `💣 已布设 ${spots.length} 枚潜伏反装甲地雷（触雷造成 195 高爆 + 1.8s 断履减速）`, ttl: 120 });
  }
  return true;
}

export function updateMines(world, splashDamageFn) {
  const list = world.mines;
  if (!list?.length) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.arm > 0) m.arm--;
    if (--m.life <= 0) {
      list.splice(i, 1);
      continue;
    }
    if (m.arm > 0) continue;
    // V141 工程师排雷光环：在 2.6 格安全半径内自动拆除敌方潜伏地雷并返还 $50 拆弹回收金（绝不误踩引爆）
    let disarmedBy = null;
    for (const u of world.entities.values()) {
      if (u.dead || u.kind !== 'unit' || !UNITS[u.type]?.capture || !world.hostile(m.side, u.side)) continue;
      if (dist(u.x, u.y, m.x, m.y) <= MINE_RULES.disarmRadius) {
        disarmedBy = u;
        break;
      }
    }
    if (disarmedBy) {
      list.splice(i, 1);
      if (world.credits?.[disarmedBy.side] != null) world.credits[disarmedBy.side] += MINE_RULES.disarmBounty;
      world.fx.push({ type: 'text', text: `🔧 排雷 +$${MINE_RULES.disarmBounty}`, color: '#5effb8', x: m.x, y: m.y - 0.35, ttl: 55, max: 55, side: disarmedBy.side });
      world.events.push({ type: 'select', x: m.x, y: m.y });
      if (disarmedBy.side === world.humanSide && world.tickCount - (world._lastDisarmMsgTick ?? -999) >= 45) {
        world._lastDisarmMsgTick = world.tickCount;
        world.messages.push({ side: disarmedBy.side, text: `🔧 工程师安全拆除敌方潜伏地雷（+$${MINE_RULES.disarmBounty} 拆弹回收）`, ttl: 105 });
      }
      continue;
    }
    let triggered = false;
    for (const u of world.entities.values()) {
      if (u.dead || u.kind !== 'unit' || UNITS[u.type]?.fly || UNITS[u.type]?.capture || !world.hostile(m.side, u.side)) continue;
      if (dist(u.x, u.y, m.x, m.y) <= MINE_RULES.triggerRadius) {
        triggered = true;
        break;
      }
    }
    if (!triggered) continue;
    list.splice(i, 1);
    splashDamageFn(world, m.x, m.y, { dmg: MINE_RULES.dmg, dtype: 'shell', splash: MINE_RULES.splash }, { side: m.side, dead: false, id: -1 }, m.side);
    for (const t of world.entities.values()) {
      if (t.dead || t.kind !== 'unit' || UNITS[t.type]?.fly || !world.hostile(m.side, t.side)) continue;
      if (dist(t.x, t.y, m.x, m.y) <= MINE_RULES.splash + 0.15) {
        t.cripple = Math.max(t.cripple || 0, MINE_RULES.crippleTicks);
      }
    }
    world.fx.push({ type: 'mineBlast', x: m.x, y: m.y, r: MINE_RULES.splash, side: m.side, ttl: 22, max: 22 });
    world.events.push({ type: 'mineBlast', x: m.x, y: m.y, side: m.side });
  }
}
