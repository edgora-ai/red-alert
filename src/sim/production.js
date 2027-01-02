// Red Alert L4 Economy, Production Queue, Building Placement & Power Grid Management
// Pure modular subsystem operating on the SimWorld contract.

import { T, TICK_RATE, UNITS, BUILDINGS, UPGRADES, ECON, buildTicks } from "../config.js";
import { dist } from "./util.js";
import { nearestOpen } from "./pathfind.js";
import { updatePower, findNearestOre } from "./economy.js";
import { consumeStolenVetBlueprint } from "./tricks.js";
import {
  isHarvester,
  isCommandHub,
  isRefinery,
  isUnitProducer,
  isTechCenter,
  isRepairBay,
} from "../data/entityTraits.js";

export function missingPrereq(world, side, def, buildings = world.buildingsOf(side)) {
  return def.prereq?.find(key => UPGRADES[key]
    ? !world.upgrades[side].owned.has(key)
    : !buildings.some(building => building.type === key && ((key !== 'radar' && key !== 'npower') || !building.poweredOff)));
}

export function hasPrereq(world, side, def) {
  return !world.missingPrereq(side, def);
}

// V140 多兵营/多战车工厂智能负载均衡：按各在线产线剩余排队耗时（总工时 - 当前进度）择优分配，杜绝二厂闲置
export function pickBestProducer(world, side, item, buildings = world.buildingsOf(side)) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return null;
  const producerType = def.producer ?? 'yard';
  const matches = buildings.filter(b => b.type === producerType && BUILDINGS[producerType].produces?.includes(item));
  if (!matches.length) return null;
  const active = matches.filter(b => !b.poweredOff && !b.prodPaused);
  const online = active.length ? active : matches.filter(b => !b.poweredOff);
  const pool = online.length ? online : matches;
  if (pool.length === 1 || !UNITS[item]) return pool[0];
  const remTicks = b => {
    let tot = 0;
    for (const q of b.queue || []) {
      const qd = UNITS[q] || BUILDINGS[q] || UPGRADES[q];
      tot += qd ? buildTicks(qd) : 300;
    }
    return Math.max(0, tot - (b.progress || 0));
  };
  return [...pool].sort((a, b) => remTicks(a) - remTicks(b) || a.queue.length - b.queue.length || a.id - b.id)[0];
}

// V191: 全域检索指定阵营是否已拥有某兵种（覆盖在场单位、城市堡垒驻军与气垫登陆艇载员，彻底封堵唯一英雄克隆漏洞）
export function hasUnitTypeAnywhere(world, side, type) {
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    if (e.kind === 'unit' && e.side === side && e.type === type) return true;
    if (e.kind === 'building' && e.garrison?.length && e.garrison.some(g => (g.side || e.side) === side && g.type === type)) return true;
    if (e.kind === 'unit' && e.cargo?.length && e.cargo.some(c => (c.side || e.side) === side && c.type === type)) return true;
  }
  return false;
}

export function canProduce(world, side, item, buildings = world.buildingsOf(side)) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return { ok: false, reason: '未知项目' };
  if (item === 'super' && world.noSuperweapons) return { ok: false, reason: '本局已启用「禁用超武」变异规则' };
  if (UPGRADES[item] && world.upgrades[side].owned.has(item)) return { ok: false, reason: '已研发' };
  if (def.side && def.side !== world.sides[side].faction) return { ok: false, reason: '阵营限定' };
  const producerType = def.producer ?? 'yard';
  const producer = world.pickBestProducer(side, item, buildings);
  if (!producer) return { ok: false, reason: '缺少生产建筑', missing: producerType };
  if (UPGRADES[item] && buildings.some(building => building.queue.includes(item))) return { ok: false, reason: '研发中' };
  if (UNITS[item]?.uniqueHero) {
    const alive = world.hasUnitTypeAnywhere(side, item);
    const queued = buildings.some(b => b.queue.includes(item));
    if (alive || queued) return { ok: false, reason: alive ? '已在场（限编 1 名）' : '训练中（限编 1 名）' };
  }
  const missing = world.missingPrereq(side, def, buildings);
  if (missing) return { ok: false, reason: '前置科技未解锁', missing };
  if (world.credits[side] < def.cost) return { ok: false, reason: '资金不足', insufficientFunds: true };
  return { ok: true, producer };
}

export function cmdProduce(world, side, item, n = 1) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return false;
  // Shift×5：按 Shift 连点一次排 5 个（科技与唯一英雄强制为 1）
  n = (UPGRADES[item] || UNITS[item]?.uniqueHero) ? 1 : Math.max(1, Math.min(5, n | 0));
  const buildings = world.buildingsOf(side);
  const check = world.canProduce(side, item, buildings);
  if (!check.ok) {
    if (side === world.humanSide) { world.messages.push({ side, text: check.reason, ttl: 90 }); world.events.push({ type: 'error' }); }
    return false;
  }
  const count = def.cost ? Math.min(n, Math.floor(world.credits[side] / def.cost)) : n;
  world.credits[side] -= count * def.cost;
  world.stats[side].spent += count * def.cost;
  for (let index = 0; index < count; index++) {
    const targetProd = UNITS[item] ? (world.pickBestProducer(side, item, buildings) || check.producer) : check.producer;
    targetProd.queue.push(item);
  }
  if (side === world.humanSide && BUILDINGS[item]) {
    const hint = world.rift ? '就绪后按 L 部署，或回基地选址' : '生产完成后点击地图放置';
    world.messages.push({ side, text: `${def.name}已加入建造队列，${hint}`, ttl: 150 });
  }
  if (side === world.humanSide) {
    world.events.push({ type: 'buildStart', kind: UPGRADES[item] ? 'tech' : BUILDINGS[item] ? 'building' : 'unit' });
  }
  return true;
}

function advanceQueueHead(b) {
  b.queue.shift();
  const next = b.queue[0];
  b.progress = (next && b._savedProg?.[next]) || 0;
  if (next && b._savedProg) delete b._savedProg[next];
}

export function refundProduction(world, side, item) {
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  world.credits[side] += def.cost;
  world.stats[side].spent -= def.cost;
  if (side === world.humanSide) world.events.push({ type: 'select' });
}

export function discardProduction(world, building) {
  if (isCommandHub(building) && world.sides[building.side].placing === building.queue[0]) {
    world.sides[building.side].placing = null;
  }
  building.queue.length = 0;
  building.progress = 0;
}

// V124+V138: 支持 Shift+右键批量取消（×5）及指定产线精确取消，优先撤除队尾待产项并保留进度最高的在产首项，零浪费退款！
export function cmdCancel(world, side, item, count = 1, buildingId = null) {
  const target = Math.max(1, Math.min(20, Math.floor(count || 1)));
  let removed = 0;
  while (removed < target) {
    const allProducers = world.buildingsOf(side).filter(b => b.queue.includes(item));
    if (!allProducers.length) break;
    const focused = buildingId != null ? allProducers.filter(b => b.id === buildingId) : [];
    const producers = focused.length ? focused : allProducers;
    // 优先从任一产线移除非首项（idx > 0），避免误清已推进 80% 的当前建造进度
    const waiting = producers
      .map(b => ({ b, idx: b.queue.lastIndexOf(item) }))
      .filter(x => x.idx > 0)
      .sort((a, c) => c.b.queue.length - a.b.queue.length || c.b.id - a.b.id);
    let pick = waiting[0];
    if (!pick) {
      // 无待产尾项时再取消进度最少的在产首项（双工厂时保留快造好的那辆）
      const active = producers
        .filter(b => b.queue[0] === item)
        .sort((a, c) => (a.progress || 0) - (c.progress || 0) || c.id - a.id);
      if (!active.length) break;
      pick = { b: active[0], idx: 0 };
    }
    const { b, idx } = pick;
    b.queue.splice(idx, 1);
    if (idx === 0) b.progress = 0;
    // 若该建筑已就绪等待放置，取消订单必须同时撤掉放置状态——否则退款后还能免费放置
    if (idx === 0 && world.sides[side].placing === item) world.sides[side].placing = null;
    world.refundProduction(side, item);
    removed++;
  }
  return removed > 0;
}

// V159: 职业 RTS 产线紧急插队（右键待产芯片直接提拔至下一位，不打断当前在产进度、不退单！）
export function cmdPrioritizeQueue(world, side, buildingId, index) {
  const b = world.entities.get(buildingId);
  if (!b || b.dead || b.kind !== 'building' || b.side !== side || !Array.isArray(b.queue)) return false;
  const idx = Math.floor(index);
  if (!Number.isInteger(idx) || idx < 1 || idx >= b.queue.length) return false;
  const dest = (b.progress || 0) > 1 ? 1 : 0;
  if (idx === dest) return false;
  const [item] = b.queue.splice(idx, 1);
  b.queue.splice(dest, 0, item);
  if (side === world.humanSide) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    world.events.push({ type: 'select', heavy: false });
    world.messages.push({
      side,
      text: `⬆ 已优先插队：${def?.name || item}`,
      ttl: 85,
    });
  }
  return true;
}

export function canPlace(world, side, btype, tx, ty, buildings = null) {
  const def = BUILDINGS[btype];
  if (!def) return false;
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!world.inBounds(x, y)) return false;
      const tile = world.tiles[world.idx(x, y)];
      if (tile !== T.GRASS && tile !== T.HIGH) return false; // 可建于平地或战略高地（不压矿）
      if (world.bgrid[world.idx(x, y)] !== -1) return false;
    }
  }
  return world.inBuildRange(side, btype, tx, ty, buildings);
}

export function inBuildRange(world, side, btype, tx, ty, buildings = null) {
  const def = BUILDINGS[btype];
  const list = buildings || world.buildingsOf(side);
  for (const b of list) {
    const gapX = Math.max(0, Math.max(tx - (b.tx + b.w), b.tx - (tx + def.w)));
    const gapY = Math.max(0, Math.max(ty - (b.ty + b.h), b.ty - (ty + def.h)));
    if (Math.max(gapX, gapY) <= ECON.placeMargin) return true;
  }
  return false;
}

export function unitsInFootprint(world, tx, ty, w, h) {
  const out = [];
  for (const u of world.entities.values()) {
    if (u.kind !== 'unit' || u.dead) continue;
    if (u.x >= tx && u.x < tx + w && u.y >= ty && u.y < ty + h) out.push(u);
  }
  return out;
}

export function cmdPlaceNearBase(world, side, zone = 'auto') {
  const item = world.sides[side].placing;
  if (!item || world.winner) return false;
  const buildings = world.buildingsOf(side);
  const yards = buildings.filter(b => isCommandHub(b));
  const def = BUILDINGS[item];
  const isRefinery = !!def?.refinery;
  const isDefense = !!def?.defense;
  const effZone = ['front', 'back', 'ore', 'spread'].includes(zone)
    ? zone
    : (isRefinery ? 'ore' : isDefense ? 'front' : 'back');
  // V94: 多基地（自然分矿）时，新精炼厂自动落户矿厂最少且富矿最多的分矿建造厂旁！
  let yard = yards[0] || buildings[0];
  if (isRefinery && yards.length > 1) {
    const refs = buildings.filter(b => world.buildingDef(b)?.refinery);
    let bestScore = -Infinity;
    for (const y of yards) {
      const localRefs = refs.filter(r => dist(r.x, r.y, y.x, y.y) <= 16).length;
      let oreCnt = 0;
      const x0 = Math.max(0, Math.floor(y.x) - 14), x1 = Math.min(world.w - 1, Math.floor(y.x) + 14);
      const y0 = Math.max(0, Math.floor(y.y) - 14), y1 = Math.min(world.h - 1, Math.floor(y.y) + 14);
      for (let ty = y0; ty <= y1; ty += 2) {
        for (let tx = x0; tx <= x1; tx += 2) {
          if (world.tileAt(tx, ty) === T.ORE) oreCnt++;
        }
      }
      const sc = oreCnt - localRefs * 24;
      if (sc > bestScore) { bestScore = sc; yard = y; }
    }
  }
  if (!yard) return false;
  const oreHint = (effZone === 'ore' || isRefinery) ? findNearestOre(world, yard.x, yard.y) : null;
  const foe = world.opponents(side, 'building')[0] || { x: world.w - yard.x, y: world.h - yard.y };
  let fdx = 0, fdy = 0;
  if (foe) {
    const len = Math.hypot(foe.x - yard.x, foe.y - yard.y) || 1;
    fdx = (foe.x - yard.x) / len;
    fdy = (foe.y - yard.y) / len;
  }
  const rallies = buildings.filter(b => b.rally).map(b => b.rally);
  const mapCx = world.w * 0.5, mapCy = world.h * 0.5;
  // 预计算每个战车工厂/兵营的出兵前廊 + 精炼厂到矿床的矿车通道，严禁摆建筑把战车堵死在基地内侧
  const exitLanes = [];
  for (const b of buildings) {
    const bDef = BUILDINGS[b.type];
    if (!bDef) continue;
    if (bDef.produces) {
      const target = b.rally || { x: mapCx, y: mapCy };
      const dx = target.x - b.x, dy = target.y - b.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const baseOff = Math.max(b.w, b.h) * 0.5 + 1.2;
      exitLanes.push({ x: b.x + ux * baseOff, y: b.y + uy * baseOff, r: 2.8, weight: 46 });
      exitLanes.push({ x: b.x + ux * (baseOff + 2.2), y: b.y + uy * (baseOff + 2.2), r: 2.4, weight: 28 });
    }
    if (bDef.refinery) {
      const nearOre = findNearestOre(world, b.x, b.y);
      if (nearOre) {
        const mx = (b.x + nearOre.x + 0.5) * 0.5, my = (b.y + nearOre.y + 0.5) * 0.5;
        exitLanes.push({ x: mx, y: my, r: 2.6, weight: 38 });
      }
    }
  }
  const isLaneCritical = !!(def?.produces || def?.refinery || isCommandHub({ type: item }));
  let best = null, bestScore = Infinity;
  for (let r = 2; r <= 15; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = yard.tx + dx, ty = yard.ty + dy;
        if (!world.canPlace(side, item, tx, ty, buildings)) continue;
        const cx = tx + def.w * 0.5, cy = ty + def.h * 0.5;
        let score = r * 2.1;
        if (effZone === 'ore' && oreHint) {
          score += Math.hypot(cx - (oreHint.x + 0.5), cy - (oreHint.y + 0.5)) * 3.0;
        } else if (effZone === 'front' && foe) {
          // 防御塔与前哨面向敌军方向前出，绝不缩在工厂或主基地身后
          const rx = cx - yard.x, ry = cy - yard.y;
          const rLen = Math.hypot(rx, ry) || 1;
          const forward = (rx * fdx + ry * fdy) / rLen; // -1..+1
          score += (1 - forward) * 16 + Math.abs(r - 6) * 1.4;
        } else if (effZone === 'back' && foe) {
          // 电厂/重工/雷达/兵营退居后翼受保护区，绝不顶在防御塔前面送死
          const rx = cx - yard.x, ry = cy - yard.y;
          const rLen = Math.hypot(rx, ry) || 1;
          const forward = (rx * fdx + ry * fdy) / rLen;
          score += (1 + forward) * 8.5;
        }
        // 1) 强制基地车行道（>=1 格净空）：禁止与任何已有建筑紧贴成死墙，尤其确保重工/精炼厂/建造厂四周畅通
        let adjacentBlocked = 0;
        for (const other of buildings) {
          const otherDef = BUILDINGS[other.type];
          const gapX = Math.max(0, Math.max(other.tx - (tx + def.w), tx - (other.tx + other.w)));
          const gapY = Math.max(0, Math.max(other.ty - (ty + def.h), ty - (other.ty + other.h)));
          const edgeGap = Math.max(gapX, gapY);
          const otherCritical = !!(otherDef?.produces || otherDef?.refinery || isCommandHub(other));
          if (edgeGap < 1) {
            adjacentBlocked++;
            score += (isLaneCritical || otherCritical) ? 34 : 18;
          } else if (edgeGap < 2 && (isLaneCritical && otherCritical)) {
            score += 7;
          }
          // 反扎堆 AOE 护盾：防御塔之间、或防御塔与电厂之间尽量拉开 >= 4.2 格，避免一发炮击一锅端
          const d = Math.hypot(cx - other.x, cy - other.y);
          const needSpread = effZone === 'spread' || (isDefense && (otherDef?.defense || (otherDef?.power || 0) > 0))
            || ((def.power || 0) > 0 && otherDef?.defense);
          if (needSpread && d < 4.2) score += (4.2 - d) * 11;
          else if (d < 3.0) score += (3.0 - d) * 4.0;
        }
        // 防止陷入三面建筑围堵的死胡同
        if (adjacentBlocked >= 2) score += 28;
        // 2) 避开兵营/战车工厂出兵前廊、矿车干道与集结点，彻底杜绝坦克卡在基地内侧
        for (const lane of exitLanes) {
          const dl = Math.hypot(cx - lane.x, cy - lane.y);
          if (dl < lane.r) score += lane.weight * (1 - dl / lane.r) + 12;
        }
        for (const ral of rallies) {
          if (Math.hypot(cx - ral.x, cy - ral.y) < 2.6) score += 20;
        }
        if (score < bestScore) { bestScore = score; best = { tx, ty }; }
      }
    }
    if (best && bestScore < 42 && r >= (effZone === 'front' || effZone === 'spread' ? 9 : effZone === 'ore' ? 10 : 7)) break;
  }
  return best ? world.cmdPlace(side, best.tx, best.ty) : false;
}

export function defaultRally(world, building) {
  if (world.rift && isUnitProducer(building)) {
    return { ...world.rift.sites[world.rift.index], followRift: true };
  }
  if (!BUILDINGS[building.type].produces) return null;
  const foe = world.opponents(building.side, 'building')[0];
  const dx = foe ? Math.sign(foe.x - building.x) : 1, dy = foe ? Math.sign(foe.y - building.y) : 0;
  return { x: building.x + dx * 3, y: building.y + dy * 3 };
}

export function cmdPlace(world, side, tx, ty) {
  const item = world.sides[side].placing;
  // P0-3： placing 未就绪时点地图静默 return——现在给明确反馈（原 bug：按钮排队生产 12s，
  // placing=null 期间点地图零提示，玩家以为游戏卡死）
  if (!item) {
    if (side === world.humanSide && world.tickCount - (world.placeIdleTick ?? -9999) > 30) {
      world.placeIdleTick = world.tickCount;
      const queued = world.buildingsOf(side).some(b => b.queue.length);
      world.messages.push({ side, text: queued ? '建筑生产中…就绪后点击地图放置（可按右键取消）' : '没有待放置的建筑：先在建造栏下单', ttl: 120 });
      world.events.push({ type: 'error' });
    }
    return false;
  }
  tx = Math.floor(tx); ty = Math.floor(ty);
  if (!world.canPlace(side, item, tx, ty)) {
    if (side === world.humanSide) { world.messages.push({ side, text: '无法在此建造', ttl: 60 }); world.events.push({ type: 'error' }); }
    return false;
  }
  // 落点里的单位推开到旁边（经典红警行为）。
  // 先用哨兵占位锁住脚印再推人：否则 nearestOpen 可能把单位推进同一脚印的相邻格，
  // 建筑落成照样罩住它（-2 占位对 isBlocked 生效，addBuilding 会覆写成正式 id）
  const def = BUILDINGS[item];
  for (let dy = 0; dy < def.h; dy++)
    for (let dx = 0; dx < def.w; dx++)
      world.bgrid[world.idx(tx + dx, ty + dy)] = -2;
  for (const u of world.unitsInFootprint(tx, ty, def.w, def.h)) {
    const alt = nearestOpen(world, Math.floor(u.x), Math.floor(u.y), 6);
    if (alt) { u.x = alt.x + 0.5; u.y = alt.y + 0.5; u.path = null; }
  }
  const b = world.addBuilding(side, item, tx, ty);
  b._placedAtTick = world.tickCount;
  b.buildAnim = b.maxBuildAnim = 24; // 0.8s 机械液压展开动画（纯视觉，不阻塞功能）
  world.fx.push({ type: 'buildUnfold', x: b.x, y: b.y, w: b.w, h: b.h, side, ttl: 24, max: 24 });
  b.rally = world.defaultRally(b);
  world.sides[side].placing = null;
  // 从建造厂队列移除该项目
  const yard = world.buildingsOf(side).find(y => y.queue[0] === item);
  if (yard) advanceQueueHead(yard);
  if (side === world.humanSide) world.events.push({ type: 'place' });
  // 精炼厂附赠采矿车
  if (def.grants) world.spawnUnitNear(side, def.grants, b);
  return true;
}

// 取消待放置建筑：退款并清掉建造厂队首
export function cmdCancelPlace(world, side) {
  const item = world.sides[side].placing;
  if (!item) return false;
  world.sides[side].placing = null;
  const yard = world.buildingsOf(side).find(y => y.queue[0] === item);
  if (yard) advanceQueueHead(yard);
  world.refundProduction(side, item);
  return true;
}

// PR #35 兵营/战车工厂无限循环造兵开关（队列完工且资金充足时自动续排同款单位，限非唯一英雄）
export function cmdToggleLoop(world, side, ids) {
  let any = false;
  let turnedOn = false;
  let firstName = '';
  for (const id of ids || []) {
    const b = world.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
    if (!isUnitProducer(b)) continue;
    b.repeatLoop = !b.repeatLoop;
    if (!any) { turnedOn = b.repeatLoop; firstName = BUILDINGS[b.type].name; }
    any = true;
  }
  if (any && side === world.humanSide) {
    world.events.push({ type: 'select', heavy: true });
    world.messages.push({
      side,
      text: turnedOn
        ? `🔁 ${firstName}已开启循环造兵（资金充足时自动续排，按 D 关闭）`
        : `${firstName}已关闭循环造兵`,
      ttl: 110,
    });
  }
  return any;
}

// V120: 经典红警建筑选择性断电节能（低电危急时刻关停非核心耗电建筑如雷达/工厂，瞬间恢复前线光棱/磁暴塔供电！）
export function cmdTogglePower(world, side, ids) {
  const eligible = [];
  for (const id of ids || []) {
    const b = world.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
    if (isCommandHub(b) || (BUILDINGS[b.type]?.power || 0) >= 0) continue; // 建造厂与发电设施不可断电待机
    eligible.push(b);
  }
  if (!eligible.length) return false;
  const turnOff = eligible.some(b => !b.poweredOff);
  let saved = 0;
  for (const b of eligible) {
    b.poweredOff = turnOff;
    saved += -(BUILDINGS[b.type]?.power || 0);
  }
  updatePower(world);
  const anchor = eligible[0];
  if (side === world.humanSide) {
    world.events.push({ type: 'powerToggle', on: !turnOff, x: anchor.x, y: anchor.y });
    world.messages.push({
      side,
      text: turnOff
        ? `⏻ 已断电待机 ${eligible.length} 座建筑（节电 +${saved}⚡，按 U 恢复）`
        : `⚡ 已恢复供电 ${eligible.length} 座建筑`,
      ttl: 105,
    });
  }
  return true;
}

// V152: 经典红警生产队列暂挂 / 恢复（ON HOLD）：冻结单座产线（含建造厂/兵营/工厂/雷达）建造进度且完整保留进度与队列，不断电、不撤单
export function cmdToggleHoldProd(world, side, ids) {
  const eligible = [];
  for (const id of ids || []) {
    const b = world.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
    if (!BUILDINGS[b.type]?.produces?.length) continue;
    eligible.push(b);
  }
  if (!eligible.length) return false;
  const turnHold = eligible.some(b => !b.prodPaused);
  for (const b of eligible) b.prodPaused = turnHold;
  if (side === world.humanSide) {
    const firstName = BUILDINGS[eligible[0].type].name;
    world.events.push({ type: 'prodHold', paused: turnHold, x: eligible[0].x, y: eligible[0].y });
    world.messages.push({
      side,
      text: turnHold
        ? (eligible.length > 1 ? `⏸ 已暂挂 ${eligible.length} 座产线生产（保留进度）` : `⏸ ${firstName}生产已暂挂（保留进度，点击恢复）`)
        : (eligible.length > 1 ? `▶ 已恢复 ${eligible.length} 座产线生产` : `▶ ${firstName}生产已恢复继续`),
      ttl: 95,
    });
  }
  return true;
}

// V123: 紧急电网减载 / 一键恢复待机建筑（Alt+U）：低电时按低优先级依次关停非防御建筑直至恢复正电，富余时按高优先级自动重启待机建筑
export function cmdShedPower(world, side) {
  const pwr = world.power?.[side];
  if (!pwr) return false;
  const myBlds = world.buildingsOf(side).filter(b => !b.dead);
  if (pwr.low) {
    const deficit = Math.max(0, pwr.demand - pwr.supply);
    if (deficit <= 0) {
      if (side === world.humanSide) {
        world.messages.push({ side, text: '⚠ 电网正遭渗透短路瘫痪，需等待电力恢复', ttl: 95 });
        world.events.push({ type: 'error' });
      }
      return false;
    }
    const shedRank = b => {
      if (isRepairBay(b)) return 0;
      if (isUnitProducer(b) && !(b.queue?.length)) return 1;
      if (isTechCenter(b)) return 2;
      if (isUnitProducer(b)) return 3;
      if (isRefinery(b)) return 9;
      return 4;
    };
    const candidates = myBlds
      .filter(b => !b.poweredOff && !isCommandHub(b) && !b.weapon && (BUILDINGS[b.type]?.power || 0) < 0)
      .sort((a, b) => shedRank(a) - shedRank(b) || a.id - b.id);
    if (!candidates.length) {
      if (side === world.humanSide) {
        world.messages.push({ side, text: '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！', ttl: 105 });
        world.events.push({ type: 'error' });
      }
      return false;
    }
    let activeRefs = myBlds.filter(b => isRefinery(b) && !b.poweredOff).length;
    let saved = 0;
    let count = 0;
    let anchor = null;
    for (const b of candidates) {
      const gain = -(BUILDINGS[b.type]?.power || 0);
      // V198: 唯一精炼厂绝不白白断电拖垮经济——仅当关停它确实能填平缺电恢复防御塔时才允许减载
      if (isRefinery(b) && activeRefs <= 1 && (saved + gain < deficit)) continue;
      b.poweredOff = true;
      if (isRefinery(b)) activeRefs--;
      saved += gain;
      count++;
      if (!anchor) anchor = b;
      if (saved >= deficit) break;
    }
    if (!count) {
      if (side === world.humanSide) {
        world.messages.push({ side, text: '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！', ttl: 105 });
        world.events.push({ type: 'error' });
      }
      return false;
    }
    updatePower(world);
    if (side === world.humanSide) {
      world.events.push({ type: 'powerToggle', on: false, x: anchor.x, y: anchor.y });
      if (!world.power[side].low) {
        world.messages.push({ side, text: `⚡ 紧急减载成功：关停 ${count} 座非防御建筑（+${saved}⚡），防线电力已恢复！`, ttl: 120 });
      } else {
        const remain = Math.max(0, world.power[side].demand - world.power[side].supply);
        world.messages.push({ side, text: `⚡ 已紧急减载 ${count} 座建筑（+${saved}⚡），仍缺 ${remain}⚡——请补建电厂！`, ttl: 120 });
      }
    }
    return true;
  }

  const offline = myBlds.filter(b => b.poweredOff);
  if (!offline.length) return false;
  const restoreRank = b => {
    if (b.weapon) return 0;
    if (isRefinery(b)) return 1;
    if (isUnitProducer(b)) return 2;
    if (isTechCenter(b)) return 3;
    if (isRepairBay(b)) return 4;
    return 5;
  };
  offline.sort((a, b) => restoreRank(a) - restoreRank(b) || a.id - b.id);
  let surplus = Math.max(0, pwr.supply - pwr.demand);
  let restored = 0;
  let used = 0;
  let anchor = null;
  for (const b of offline) {
    const drain = -(BUILDINGS[b.type]?.power || 0);
    if (drain <= surplus) {
      b.poweredOff = false;
      surplus -= drain;
      used += drain;
      restored++;
      if (!anchor) anchor = b;
    }
  }
  if (restored > 0) {
    updatePower(world);
    if (side === world.humanSide) {
      world.events.push({ type: 'powerToggle', on: true, x: anchor.x, y: anchor.y });
      world.messages.push({ side, text: `⚡ 已自动恢复 ${restored} 座待机建筑供电（消耗 ${used}⚡）`, ttl: 110 });
    }
    return true;
  }
  if (side === world.humanSide) {
    world.messages.push({ side, text: `⚠ 当前富余电力（+${surplus}⚡）不足以重启待机建筑，请先补建电厂`, ttl: 105 });
    world.events.push({ type: 'error' });
  }
  return false;
}
export function cmdRepairBuilding(world, side, id) {
  const b = world.entities.get(id);
  if (!b || b.kind !== 'building' || b.side !== side || b.dead) return false;
  if (b.hp >= b.maxHp && !b.repairSelf) return false;
  b.repairSelf = !b.repairSelf;
  if (side === world.humanSide) world.events.push({ type: 'repair', on: b.repairSelf, x: b.x, y: b.y });
  return true;
}

// V117: 全基地受损建筑一键同步抢修（未全开则全部开启，已全开则统一切关）
export function cmdRepairAll(world, side, forceOn = false) {
  const damaged = world.buildingsOf(side).filter(b => !b.dead && b.hp < b.maxHp - 0.5);
  if (!damaged.length) return false;
  const needStart = damaged.filter(b => !b.repairSelf);
  if (forceOn && !needStart.length) return true; // 已全部在抢修中，绝不误关！
  const turnOn = forceOn ? true : needStart.length > 0;
  for (const b of damaged) b.repairSelf = turnOn;
  const anchor = damaged[0];
  if (side === world.humanSide) {
    world.events.push({ type: 'repair', on: turnOn, x: anchor.x, y: anchor.y });
    world.messages.push({
      side,
      text: turnOn
        ? `🔧 已启动 ${needStart.length} 座受损建筑全基地同步抢修`
        : '🔧 已暂停全基地建筑同步维修',
      ttl: 100,
    });
  }
  return true;
}

// V203: 主动变卖建筑时全额退还已预付的生产/研发队列（战毁仍不退款）
export function refundQueuedProduction(world, side, building) {
  if (!building?.queue?.length) return 0;
  let refunded = 0;
  if (isCommandHub(building) && world.sides[side]?.placing === building.queue[0]) {
    world.sides[side].placing = null;
  }
  for (const item of building.queue) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    if (!def?.cost) continue;
    world.credits[side] += def.cost;
    if (world.stats[side]) world.stats[side].spent = Math.max(0, (world.stats[side].spent || 0) - def.cost);
    refunded += def.cost;
  }
  building.queue.length = 0;
  building.progress = 0;
  return refunded;
}

function computeSellRefund(def) {
  const grantCost = def.grants ? (UNITS[def.grants]?.cost || 0) : 0;
  return Math.floor(Math.max(200, def.cost - grantCost) / 2);
}

function spawnSellSurvivors(world, side, b, def) {
  if (!world || world.rift || world.winner || !world.sides?.[side] || world.eliminated?.has(side)) return 0;
  const rapidResell = Number.isFinite(b._placedAtTick) && b._placedAtTick > 0 && (world.tickCount - b._placedAtTick) < 20 * TICK_RATE;
  const types = isCommandHub(b)
    ? ['engineer', 'rifle']
    : isRefinery(b)
      ? (rapidResell ? ['rifle'] : ['engineer', 'rifle'])
      : (def.cost >= 1500 ? ['rifle', 'rocket'] : (def.cost >= 600 ? ['rifle'] : []));
  if (!types.length) return 0;
  let spawned = 0;
  for (let i = 0; i < types.length; i++) {
    const ox = i === 0 ? -0.45 : 0.45;
    const spot = nearestOpen(world, Math.floor(b.x + ox), Math.floor(b.y), 3) || { x: Math.floor(b.x), y: Math.floor(b.y) };
    const u = world.addUnit(side, types[i], spot.x + 0.5, spot.y + 0.5);
    if (u) spawned++;
  }
  return spawned;
}

export function cmdSell(world, side, id) {
  const b = world.entities.get(id);
  if (!b || b.kind !== 'building' || b.side !== side || BUILDINGS[b.type]?.neutral) return false;
  const def = BUILDINGS[b.type];
  const baseRefund = computeSellRefund(def);
  const queueRefund = world.refundQueuedProduction(side, b);
  const totalRefund = baseRefund + queueRefund;
  world.credits[side] += baseRefund;
  if (side === world.humanSide) {
    world.fx.push({ type: 'text', text: `+$${totalRefund}`, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
    world.events.push({ type: 'sell', x: b.x, y: b.y }); // 建筑液压折叠回收 + 回款声
  }
  world.killEntity(b);
  spawnSellSurvivors(world, side, b, def);
  return true;
}

// V129+V203 批量变卖选中建筑（混合选区自动保护建造厂防误卖，合计建筑 50% + 排队全额返现）
export function cmdSellMany(world, side, ids) {
  const raw = [];
  const seen = new Set();
  for (const id of ids || []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const b = world.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead || BUILDINGS[b.type]?.neutral) continue;
    raw.push(b);
  }
  if (!raw.length) return false;
  const targets = raw.length > 1 ? raw.filter(b => !isCommandHub(b)) : raw;
  if (!targets.length) return false;
  if (targets.length === 1) return world.cmdSell(side, targets[0].id);
  let total = 0;
  const anchor = targets[0];
  for (const b of targets) {
    const baseRefund = computeSellRefund(BUILDINGS[b.type]);
    const queueRefund = world.refundQueuedProduction(side, b);
    const refund = baseRefund + queueRefund;
    world.credits[side] += baseRefund;
    total += refund;
    if (side === world.humanSide) {
      world.fx.push({ type: 'text', text: `+$${refund}`, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
    }
    world.killEntity(b);
    spawnSellSurvivors(world, side, b, BUILDINGS[b.type]);
  }
  if (side === world.humanSide) {
    world.events.push({ type: 'sell', x: anchor.x, y: anchor.y });
    world.messages.push({ side, text: `💰 已批量回收 ${targets.length} 座建筑（+$${total}）`, ttl: 100 });
  }
  return true;
}

// ---------- 生产 ----------
export function spawnUnitNear(world, side, type, building) {
  const minX = building.tx - 5, maxX = building.tx + building.w + 5;
  const minY = building.ty - 5, maxY = building.ty + building.h + 5;
  const occupied = new Set();
  for (const u of world.entities.values()) {
    if (u.kind !== 'unit' || u.dead) continue;
    const ux = Math.floor(u.x), uy = Math.floor(u.y);
    if (ux >= minX && ux <= maxX && uy >= minY && uy <= maxY) {
      occupied.add((uy << 12) | ux);
    }
  }
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy < building.h + r; dy++) {
      for (let dx = -r; dx < building.w + r; dx++) {
        if (Math.max(0, -dx, dx - building.w + 1) + Math.max(0, -dy, dy - building.h + 1) > r) continue;
        const tx = building.tx + dx, ty = building.ty + dy;
        if (!world.inBounds(tx, ty) || world.isBlocked(tx, ty)) continue;
        if (occupied.has((ty << 12) | tx)) continue; // 不和别的单位叠罗汉
        const u = world.addUnit(side, type, tx + 0.5, ty + 0.5);
        world.stats[side].built++;
        if (isHarvester(u) && building.rally?.oreRally) {
          const ox = Math.floor(building.rally.x), oy = Math.floor(building.rally.y);
          u.harvest = { state: 'toOre', oreTx: ox, oreTy: oy, timer: 0, prefX: building.rally.x, prefY: building.rally.y, oreStallN: 0, oreStallX: u.x, oreStallY: u.y };
          u.order = { type: 'harvest' };
          world.setPath(u, building.rally.x, building.rally.y);
        } else if (building.rally && !isHarvester(u) && (!building.rally.followRift || u.weapon)) {
          let rx = building.rally.x, ry = building.rally.y;
          if (building.rally.followId != null) {
            const anchor = world.entities.get(building.rally.followId);
            if (anchor && !anchor.dead && world.allied(side, anchor.side)) {
              rx = anchor.x; ry = anchor.y;
              building.rally.x = rx; building.rally.y = ry;
            } else {
              delete building.rally.followId;
            }
          }
          const otype = (building.rally.attackMove && u.weapon) ? 'attackmove' : 'move';
          u.order = { ...building.rally, x: rx, y: ry, type: otype };
          world.setPath(u, rx, ry);
        }
        return u;
      }
    }
  }
  return null;
}

export function unitAtTile(world, tx, ty) {
  for (const u of world.entities.values()) {
    if (u.kind === 'unit' && !u.dead && Math.floor(u.x) === tx && Math.floor(u.y) === ty) return u;
  }
  return null;
}

export function updateProduction(world, b, lines) {
  if (b.poweredOff || b.prodPaused || !b.queue.length) return;
  const item = b.queue[0];
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  const total = buildTicks(def);
  // 建筑完成但等待放置槽空闲时，停在 100%
  if (BUILDINGS[item] && world.sides[b.side].placing && b.progress >= total) return;
  // 多兵营/多战车工厂并行加速：+35%/座（上限 170%），经济扩张的建造深度
  let rate = world.power[b.side]?.low ? 0.5 : 1;
  if (isUnitProducer(b)) {
    const same = lines?.[b.type] ?? world.buildingsOf(b.side).filter(building => building.type === b.type).length;
    rate *= Math.min(ECON.prodSpeed.cap, 1 + (same - 1) * ECON.prodSpeed.bonus);
  }
  rate *= (world.prodSpeedMul || 1);
  b.progress += rate;
  if (b.progress < total) return;

  if (UPGRADES[item]) {
    // 科技研发完成：全局加成生效（超武授权走 owned 集合，wfire 按武器键入 wf 表）
    const up = UPGRADES[item];
    if (up.effect === 'wfire') {
      const wf = world.upgrades[b.side].wf;
      for (const wk of up.affects) wf[wk] = (wf[wk] ?? 1) * up.value;
    } else if (up.effect !== 'super') {
      const cur = world.upgrades[b.side][up.effect];
      world.upgrades[b.side][up.effect] = ((Number.isFinite(cur) && cur > 0) ? cur : 1) * up.value;
    }
    world.upgrades[b.side].owned.add(item);
    if (item === 'super') {
      world.recordBuildMilestone(b.side, 'super', 'upgrade');
      if (world.multiHuman) {
        // 竞技模式超武研发完成后进入 30s 预热充能预警窗口，给防守方反制雷达/疏散部队的博弈机会
        world.superCd[b.side] = Math.max(world.superCd[b.side] || 0, 30 * TICK_RATE);
        world.recordCombatEvent?.({ kind: 'superArming', side: b.side, readyInSec: 30 });
      }
    }
    advanceQueueHead(b);
    if (b.side === world.humanSide) {
      world.messages.push({ side: b.side, text: `${up.name} 研发完成：${up.desc}`, ttl: 180 });
      world.events.push({ type: 'techDone' });
    }
  } else if (BUILDINGS[item]) {
    world.sides[b.side].placing = item;
    if (b.side === world.humanSide) {
      const hint = world.rift ? '按 L 部署或回基地选址' : '点击地图放置';
      world.messages.push({ side: b.side, text: `${def.name} 已就绪，${hint}`, ttl: 180 });
      world.events.push({ type: 'ready', kind: 'building' });
    }
  } else {
    const u = world.spawnUnitNear(b.side, item, b);
    if (!u) { b.progress = total; return; } // 出口被堵，等待
    advanceQueueHead(b);
    consumeStolenVetBlueprint(world, b.side, u);
    // PR #35 循环造兵：若产线已开启循环且资金充足，自动续排同款非唯一兵种
    if (b.repeatLoop && !UNITS[item]?.uniqueHero && b.queue.length < 6) {
      const check = world.canProduce(b.side, item);
      if (check.ok) {
        world.credits[b.side] -= def.cost;
        world.stats[b.side].spent += def.cost;
        b.queue.push(item);
      }
    }
    world.fx.push({ type: 'spawn', x: u.x, y: u.y, ttl: 6, max: 6 }); // 出兵扬尘（渲染层）
    const followId = b.rally?.followId ?? null;
    if (item === 'kirov') {
      // M5 基洛夫升空全图警报广播
      if (b.side === world.humanSide) {
        world.messages.push({ side: b.side, text: '✦ 基洛夫重型飞艇已升空（对建筑伤害 +35%）', ttl: 180 });
        world.events.push({ type: 'kirovAlert', x: u.x, y: u.y, unitId: u.id, followId });
      } else if (!world.observing && world.hostile(world.localSide, b.side)) {
        world.messages.push({ side: world.localSide, text: '⚠ 警告：侦测到敌方基洛夫重型飞艇升空！速建防空火力！', ttl: 220 });
        world.events.push({ type: 'kirovAlert', x: u.x, y: u.y });
        world.alerts.push({ x: u.x, y: u.y, ttl: 150, max: 150, side: world.localSide });
      }
    } else if (UNITS[item]?.uniqueHero) {
      world.fx.push({ type: 'promote', x: u.x, y: u.y, level: 2, ttl: 38, max: 38 });
      if (b.side === world.humanSide) {
        world.messages.push({ side: b.side, text: `✦ 传奇特种英雄「${def.name}」抵达前线！按 W 释放主动终极技！`, ttl: 200 });
        world.events.push({ type: 'ready', kind: 'inf', unitId: u.id, followId });
        world.events.push({
          type: 'dramaBanner', level: 'gold',
          title: `✦ 传奇英雄就位 · ${def.name}`,
          sub: item === 'vanguard' ? '被动光环：周围友军攻速 +15% · [W] 光棱超载新星' : '被动光环：周围友军减伤 15% · [W] 高压磁暴风暴',
        });
      }
    } else if (b.side === world.humanSide) {
      world.messages.push({ side: b.side, text: `${def.name} 训练完成`, ttl: 90 });
      world.events.push({ type: 'ready', kind: UNITS[item].inf ? 'inf' : 'veh', unitId: u.id, followId });
    }
  }
}
