// 采矿经济（矿车状态机）与电力结算

import { T, ECON, UNITS } from '../config.js';
import { nearestOpen } from './pathfind.js';

function deliverCargo(world, truck) {
  const harvest = truck.harvest;
  const refinery = findRefinery(world, truck);
  if (!refinery) {
    harvest.state = 'idle';
    harvest.scanCd = 15;
    truck.path = null;
    if (truck.side === world.humanSide && world.tickCount - (world.noRefAlertTick ?? -9999) > 900) {
      world.noRefAlertTick = world.tickCount;
      world.messages.push({ side: truck.side, text: '⚠ 精炼厂全部被摧毁！矿车无法卸货，重建精炼厂恢复经济', ttl: 200 });
      world.events.push({ type: 'lowPower' });
    }
    return;
  }
  harvest.state = 'toRefinery';
  harvest.refId = refinery.id;
  harvest.stallN = 0; harvest.stallX = truck.x; harvest.stallY = truck.y;
  world.setPath(truck, refinery.x, refinery.y);
}

// 矿车状态：idle → toOre → loading → toRefinery → idle …
export function updateHarvester(world, u) {
  const h = (u.harvest ??= { state: 'idle', timer: 0 });

  switch (h.state) {
    case 'idle': {
      // 全图无矿待命时限频重扫（96×96 全图扫描不是每 tick 都该做的）
      if ((h.scanCd ?? 0) > 0) { h.scanCd--; return; }
      if (u.load >= ECON.loadAmount * 0.5) return deliverCargo(world, u);
      let ore = null;
      if (Number.isFinite(h.prefX) && Number.isFinite(h.prefY)) {
        const prefOre = findNearestOre(world, h.prefX, h.prefY, u.id, u.side);
        if (prefOre && Math.hypot(prefOre.x + 0.5 - h.prefX, prefOre.y + 0.5 - h.prefY) <= 9) {
          ore = prefOre;
        } else {
          h.prefX = h.prefY = undefined;
        }
      }
      if (!ore) ore = findNearestOre(world, u.x, u.y, u.id, u.side, h.badOreKey || null);
      if (!ore && h.badOreKey) { h.badOreKey = null; ore = findNearestOre(world, u.x, u.y, u.id, u.side); }
      if (!ore && u.load > 0) return deliverCargo(world, u);
      if (!ore) { h.scanCd = 15; return; } // 半秒后再找
      h.oreTx = ore.x; h.oreTy = ore.y;
      h.oreStallN = 0; h.oreStallX = u.x; h.oreStallY = u.y;
      h.repathCd = 0;
      if (!world.setPath(u, ore.x + 0.5, ore.y + 0.5)) h.repathCd = 30;
      h.state = 'toOre';
      break;
    }
    case 'toOre': {
      const i = world.idx(h.oreTx, h.oreTy);
      if (world.ore[i] <= 0) { h.state = 'idle'; u.path = null; h.oreStallN = 0; break; } // 矿被抢完，重找
      if (h.repathCd > 0) h.repathCd--;
      if (!u.path && !u._deferredPath) { // 到达或路径受阻（带 30t 冷却防 30Hz 全图 A* 死循环！）
        if (Math.hypot(u.x - (h.oreTx + 0.5), u.y - (h.oreTy + 0.5)) <= 0.85) {
          h.state = 'loading';
          h.timer = ECON.harvestTicks;
          h.oreStallN = 0;
          break;
        }
        if ((h.repathCd || 0) <= 0) {
          const ok = world.setPath(u, h.oreTx + 0.5, h.oreTy + 0.5);
          h.repathCd = ok ? 15 : 35;
        }
      }
      // V66+P0-D toOre 拥堵/死胡同自愈：受阻 6s 标记不可达矿格并换矿，15s 自动脱困并回 idle
      const movedOre = Math.hypot(u.x - (h.oreStallX ?? u.x), u.y - (h.oreStallY ?? u.y));
      if (h.oreStallX === undefined) { h.oreStallX = u.x; h.oreStallY = u.y; h.oreStallN = 0; }
      else if (movedOre < 0.05) {
        h.oreStallN = (h.oreStallN ?? 0) + 1;
        if (h.oreStallN === 180) {
          h.badOreKey = `${h.oreTx},${h.oreTy}`;
          const altOre = findNearestOre(world, u.x, u.y, u.id, u.side, h.badOreKey);
          if (altOre) {
            h.oreTx = altOre.x; h.oreTy = altOre.y;
            if (!world.setPath(u, altOre.x + 0.5, altOre.y + 0.5)) h.repathCd = 35;
          } else {
            h.repathCd = 35;
          }
        } else if (h.oreStallN >= 450) {
          const alt = nearestOpen(world, Math.floor(u.x), Math.floor(u.y), 4);
          if (alt) { u.x = alt.x + 0.5; u.y = alt.y + 0.5; }
          u.path = null;
          h.state = 'idle';
          h.oreStallN = 0;
          h.repathCd = 30;
        }
      } else { h.oreStallN = 0; h.oreStallX = u.x; h.oreStallY = u.y; }
      break;
    }
    case 'loading': {
      // P0-D: 0.85 格容差，避免友军擦肩轻挤即打断采矿（同时严禁隔空采矿）
      if (Math.hypot(u.x - (h.oreTx + 0.5), u.y - (h.oreTy + 0.5)) > 0.85) { h.state = 'idle'; u.path = null; break; }
      const i = world.idx(h.oreTx, h.oreTy);
      const capacity = Math.round(ECON.loadAmount * world.upgrades[u.side].mine);
      const perTick = Math.floor(capacity * h.timer / ECON.harvestTicks)
        - Math.floor(capacity * (h.timer - 1) / ECON.harvestTicks);
      const take = Math.min(perTick, world.ore[i], Math.max(0, capacity - u.load));
      world.ore[i] -= take;
      u.load += take;
      if (world.ore[i] === 0 && world.tiles[i] === T.ORE) {
        world.tiles[i] = T.GRASS;
        world.terrainVersion++;
      }
      if (--h.timer <= 0 || world.ore[i] === 0 || u.load >= capacity) {
        if (u.load >= ECON.loadAmount * 0.5) return deliverCargo(world, u);
        h.state = 'idle';
      }
      break;
    }
    case 'toRefinery': {
      const ref = world.entities.get(h.refId);
      if (!ref || ref.side !== u.side || ref.poweredOff) return deliverCargo(world, u);
      if (h.repathCd > 0) h.repathCd--;
      // 靠近精炼厂边缘即卸货
      if (world.distToBuilding(u, ref) <= world.unitDef(u).buildingReach) {
        const gain = Math.round(u.load || 0);
        world.credits[u.side] += gain;
        if (world.stats[u.side]) world.stats[u.side].mined += gain; // 采矿总量战报
        world.lastMineTick ??= {}; world.lastMineTick[u.side] = world.tickCount; // 经济告警心跳
        world.fx.push({ type: 'text', side: u.side, text: `+$${gain}`, color: '#ffd866', x: ref.x, y: ref.y - 0.8, ttl: 80, max: 80 }); // 飘字入账
        if (gain > 0) world.fx.push({ type: 'oreDeposit', side: u.side, x: ref.x, y: ref.y, hx: u.x, hy: u.y, gain, ttl: 16, max: 16 });
        u.load = 0;
        u.path = null;
        h.state = 'idle';
        h.stallN = 0;
        h.badOreKey = null;
        if (u.side === world.humanSide) world.events.push({ type: 'deposit', side: u.side, x: ref.x, y: ref.y });
      } else if (!u.path && !u._deferredPath && (h.repathCd || 0) <= 0) {
        const ok = world.setPath(u, ref.x, ref.y); // 被挡停按冷却重寻路，绝不 30Hz 刷爆 A*
        h.repathCd = ok ? 18 : 35;
      }
      // 物流超时自愈：toRefinery 位移 < ε 达 ~600 tick → 重寻路；
      // 再 600 tick 仍卡死 → 传送最近开放格并告警（绝不永久死锁）
      {
        const moved = Math.hypot(u.x - (h.stallX ?? u.x), u.y - (h.stallY ?? u.y));
        if (h.stallX === undefined) { h.stallX = u.x; h.stallY = u.y; h.stallN = 0; }
        else if (moved < 0.05) {
          h.stallN = (h.stallN ?? 0) + 1;
          if (h.stallN === 600) {
            world.setPath(u, ref.x, ref.y);
            if (u.side === world.humanSide) world.messages.push({ side: u.side, text: '矿车受阻，正在重新规划卸货路线', ttl: 120 });
          } else if (h.stallN >= 1200) {
            const alt = nearestOpen(world, Math.floor(ref.x), Math.floor(ref.y), 6);
            if (alt) { u.x = alt.x + 0.5; u.y = alt.y + 0.5; u.path = null; }
            h.stallN = 0;
            if (u.side === world.humanSide) {
              world.messages.push({ side: u.side, text: '⚠ 矿车严重受阻，已就近调度并标记检查路线', ttl: 180 });
              world.events.push({ type: 'error' });
            }
          }
        } else { h.stallN = 0; h.stallX = u.x; h.stallY = u.y; }
      }
      break;
    }
  }
}

// V267 纯确定性矿车避险威胁收集器（排除未破隐潜行单位，绝不穿雾透视隐身伏击）
function collectVisibleThreats(world, side) {
  if (!world || !side) return [];
  const out = [];
  for (const e of world.entities.values()) {
    if (e.dead || !e.weapon || !world.hostile?.(side, e.side)) continue;
    if (e.kind === 'unit' && UNITS[e.type]?.stealth && !(e.cloak > 0)) continue;
    out.push(e);
  }
  return out;
}

export function findNearestOre(world, x, y, harvesterId = null, side = null, excludeKey = null) {
  // V66 采矿车分散防扎堆 + V267 威胁感知避险选矿（自动规避有敌军装甲/炮塔蹲守的高危矿格，优先开采安全矿脉）
  let claimed = null;
  if (harvesterId != null && side != null) {
    for (const e of world.entities.values()) {
      if (e.kind !== 'unit' || e.dead || e.type !== 'harvester' || e.id === harvesterId || e.side !== side) continue;
      const eh = e.harvest;
      if (eh && (eh.state === 'toOre' || eh.state === 'loading') && Number.isInteger(eh.oreTx) && Number.isInteger(eh.oreTy)) {
        if (!claimed) claimed = new Set();
        claimed.add(eh.oreTy * world.w + eh.oreTx);
      }
    }
  }
  const threats = side != null ? collectVisibleThreats(world, side) : [];
  let best = null, bestScore = Infinity;
  for (let ty = 0; ty < world.h; ty++) {
    for (let tx = 0; tx < world.w; tx++) {
      const i = ty * world.w + tx;
      if (world.tiles[i] !== T.ORE || world.ore[i] <= 0) continue;
      if (world.bgrid && world.bgrid[i] !== -1) continue;
      if (excludeKey && `${tx},${ty}` === excludeKey) continue;
      const ox = tx + 0.5, oy = ty + 0.5;
      let score = (ox - x) ** 2 + (oy - y) ** 2;
      if (claimed?.has(i)) score += 18;
      if (threats.length) {
        let danger = 0;
        for (const f of threats) {
          const dx = f.x - ox, dy = f.y - oy;
          if (dx * dx + dy * dy <= 56.25) { // 7.5 格内敌军武装威胁
            danger += 360;
            if (danger >= 1080) break;
          }
        }
        score += danger;
      }
      if (score < bestScore) { bestScore = score; best = { x: tx, y: ty }; }
    }
  }
  return best;
}

export function findRefinery(world, u) {
  // V66 多精炼厂负载均衡 + V267 受袭精炼厂避险分流（前线分矿厂遭敌军围攻或濒毁时自动改道安全主矿厂卸货）
  const queueLoad = new Map();
  for (const e of world.entities.values()) {
    if (e.kind !== 'unit' || e.dead || e.type !== 'harvester' || e.id === u.id || e.side !== u.side) continue;
    if (e.harvest?.state === 'toRefinery' && e.harvest.refId != null) {
      queueLoad.set(e.harvest.refId, (queueLoad.get(e.harvest.refId) || 0) + 1);
    }
  }
  const threats = collectVisibleThreats(world, u.side);
  let best = null, bestScore = Infinity;
  for (const b of world.entities.values()) {
    if (b.kind !== 'building' || b.side !== u.side || b.dead || b.poweredOff) continue;
    if (!world.buildingDef(b).refinery) continue;
    let score = (b.x - u.x) ** 2 + (b.y - u.y) ** 2 + (queueLoad.get(b.id) || 0) * 12;
    if (b.hp < b.maxHp * 0.35) score += 140;
    if (threats.length) {
      let siege = 0;
      for (const f of threats) {
        const dx = f.x - b.x, dy = f.y - b.y;
        if (dx * dx + dy * dy <= 56.25) {
          siege += 420;
          if (siege >= 1260) break;
        }
      }
      score += siege;
    }
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return best;
}

// 电力结算：供 < 需 时低电（生产减速、防御塔停摆）
export function updatePower(world) {
  for (const side of world.sideIds) {
    world.power[side].supply = world.power[side].demand = 0;
    world.productionLines[side].barracks = world.productionLines[side].factory = 0;
  }
  for (const building of world.entities.values()) {
    if (building.kind !== 'building' || building.dead || building.poweredOff || !world.power[building.side]) continue;
    if (building.type === 'barracks' || building.type === 'factory') world.productionLines[building.side][building.type]++;
    const amount = world.buildingDef(building).power || 0;
    if (amount > 0) world.power[building.side].supply += amount;
    else world.power[building.side].demand -= amount;
  }
  for (const side of world.sideIds) {
    const { supply, demand, low: was } = world.power[side];
    const sabotaged = (world.powerSabotage?.[side] || 0) > 0;
    if (sabotaged) world.powerSabotage[side]--;
    world.power[side].low = sabotaged || demand > supply;
    if (side === world.humanSide) {
      if (world.power[side].low && !was) {
        // P1-7 低电明细：缺口数值 + 耗电大头（原提示不说明原因）
        let hog = null, hogP = 0;
        for (const b of world.entities.values()) {
          if (b.kind !== 'building' || b.side !== side || b.dead || b.poweredOff) continue;
          const p = world.buildingDef(b).power || 0;
          if (p < hogP) { hogP = p; hog = b; }
        }
        const gap = demand - supply;
        world.messages.push({
          side,
          text: hog
            ? `电力不足！缺口 ${gap}（需求${demand}/供应${supply}），耗电大头：${world.buildingDef(hog).name}（-${-hogP}）——补电厂恢复`
            : `电力不足！缺口 ${gap}（需求${demand}/供应${supply}）——补电厂恢复`,
          ttl: 200,
        });
        world.events.push({ type: 'lowPower' }); // 闷警报（比通用错误音更有辨识度）
      } else if (!world.power[side].low && was) {
        world.messages.push({ side, text: '电力供应已恢复', ttl: 120 }); // 恢复提示：防御塔重新上线
        world.events.push({ type: 'ready' });
      }
    }
  }
}
