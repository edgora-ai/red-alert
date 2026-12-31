// PR #23 战略地形交互引擎：可破坏跨河桥梁 + 工程兵修复 + 战略高地判定 + 中立科技设施光环（纯模拟层，零 DOM，100% 确定性）

import { BUILDINGS, T, TERRAIN_RULES, UNITS, WEAPONS } from '../config.js';
import { dist } from './util.js';
import { recordChronicle } from './chronicle.js';

export function isHighGround(world, x, y) {
  if (!world) return false;
  return world.tileAt(Math.floor(x), Math.floor(y)) === T.HIGH;
}

export function entityOnHighGround(world, entity) {
  if (!world || !entity || entity.dead) return false;
  if (entity.kind === 'unit' && UNITS[entity.type]?.fly) return false;
  return isHighGround(world, entity.x, entity.y);
}

// V81 英雄连风格弹坑战术掩体（重炮/核爆/空袭/油料堆爆炸留下持久真实弹坑，步兵伏入获 -25% 减伤与 -35% 压制抗性，纯确定性无 DOM）
export const CRATER_RULES = {
  maxCraters: 48,
  minSplash: 1.4,
  minR: 1.25,
  maxR: 2.6,
  mergeDist: 1.4,
  dmgMul: 0.75,
  suppressMul: 0.65,
};

export function stampCrater(world, x, y, splashRadius) {
  if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if ((splashRadius || 0) < CRATER_RULES.minSplash) return null;
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!world.inBounds(tx, ty)) return null;
  const tile = world.tileAt(tx, ty);
  if (tile === T.WATER || tile === T.ROCK || tile === T.CLIFF) return null;
  if (!world.craters) world.craters = [];
  const r = +Math.min(CRATER_RULES.maxR, Math.max(CRATER_RULES.minR, splashRadius * 0.78)).toFixed(2);
  for (const c of world.craters) {
    if (dist(c.x, c.y, x, y) <= CRATER_RULES.mergeDist) {
      if (r > c.r) c.r = r;
      return c;
    }
  }
  const crater = { x: +x.toFixed(2), y: +y.toFixed(2), r, createdAt: world.tickCount || 0 };
  world.craters.push(crater);
  if (world.craters.length > CRATER_RULES.maxCraters) world.craters.shift();
  if (r >= 1.5 && Array.isArray(world.events)) {
    world.events.push({ type: 'craterFormed', x: crater.x, y: crater.y, r });
  }
  return crater;
}

export function unitInCraterCover(world, entity) {
  if (!world?.craters?.length || !entity || entity.dead || entity.kind !== 'unit') return false;
  const def = UNITS[entity.type];
  if (!def?.inf || def.fly) return false;
  for (const c of world.craters) {
    const dx = entity.x - c.x, dy = entity.y - c.y;
    if (dx * dx + dy * dy <= c.r * c.r) return true;
  }
  return false;
}

export function hasTechUplink(world, side) {
  if (!world || !side || side === 'neutral') return false;
  const sp = world._spatial;
  if (sp && sp.tick === world.tickCount && sp.uplinkSides && !sp.uplinkDirty) {
    return sp.uplinkSides.has(side);
  }
  for (const e of world.entities.values()) {
    if (!e.dead && e.kind === 'building' && e.type === 'uplink' && e.side === side && !e.poweredOff && !(e.stun > 0)) return true;
  }
  return false;
}

// V269 纯确定性 MCV 展开脚印就近贴合器（偏移 0..maxOffset 格按曼哈顿距离就近寻找合法 3×3 建造厂地基，避免贴树/贴岸一格失败）
export function findNearestDeployFootprint(world, baseTx, baseTy, w, h, maxOffset = 2) {
  if (!world) return null;
  let best = null;
  let bestDist = Infinity;
  for (let dy = -maxOffset; dy <= maxOffset; dy++) {
    for (let dx = -maxOffset; dx <= maxOffset; dx++) {
      const tx = baseTx + dx, ty = baseTy + dy;
      let ok = true;
      for (let oy = 0; oy < h && ok; oy++) {
        for (let ox = 0; ox < w && ok; ox++) {
          const cx = tx + ox, cy = ty + oy;
          if (world.isBlocked(cx, cy)) { ok = false; break; }
          const ci = world.idx(cx, cy);
          const tile = world.tiles[ci];
          if ((tile !== T.GRASS && tile !== T.HIGH) || (world.ore && world.ore[ci] > 0)) ok = false;
        }
      }
      if (!ok) continue;
      const d = dx * dx + dy * dy;
      if (d < bestDist || (d === bestDist && best && (ty < best.ty || (ty === best.ty && tx < best.tx)))) {
        bestDist = d;
        best = { tx, ty };
      }
    }
  }
  return best;
}

export function bridgeById(world, id) {
  if (!world?.bridges || id == null) return null;
  return world.bridges.find(b => b.id === id) || world.bridges[id] || null;
}

export function bridgeAt(world, x, y, pad = 0.2) {
  if (!world?.bridges?.length) return null;
  for (const br of world.bridges) {
    const half = br.width * 0.5 + pad;
    const y0 = (br.yStart ?? TERRAIN_RULES.bridge.yStart) - pad;
    const y1 = (br.yEnd ?? TERRAIN_RULES.bridge.yEnd) + 1 + pad;
    if (Math.abs(x - br.x) <= half && y >= y0 && y <= y1) return br;
  }
  return null;
}

function setBridgeSpanTiles(world, br, tileType) {
  const x0 = Math.floor(br.x - br.width / 2);
  const x1 = x0 + Math.round(br.width) - 1;
  const y0 = br.yStart ?? TERRAIN_RULES.bridge.yStart;
  const y1 = br.yEnd ?? TERRAIN_RULES.bridge.yEnd;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (world.inBounds(tx, ty)) {
        world.tiles[world.idx(tx, ty)] = tileType;
      }
    }
  }
  world.terrainVersion++;
}

export function collapseBridge(world, br, killer = null) {
  if (!world || !br || br.broken || !br.destructible) return false;
  if (world.mode?.survival) { br.hp = br.maxHp; return false; } // 生存模式护桥防敌波陆军卡河死锁
  br.hp = 0;
  br.broken = true;
  setBridgeSpanTiles(world, br, T.WATER);
  recordChronicle(world, 'bridge', {
    zh: '跨河战略大桥在炮火中轰然坍塌，陆路补给线被迫中断！',
    en: 'A strategic river bridge collapsed under fire, severing the armored crossing!',
    x: br.x, y: Math.round(((br.yStart ?? 46) + (br.yEnd ?? 50)) / 2),
  });

  const half = br.width * 0.5 + 0.35;
  const y0 = (br.yStart ?? TERRAIN_RULES.bridge.yStart) - 0.35;
  const y1 = (br.yEnd ?? TERRAIN_RULES.bridge.yEnd) + 1.35;

  // 桥面上所有存活非两栖地面单位瞬间坠河团灭（气垫登陆艇可浮水豁免落水）
  let drowned = 0;
  for (const u of [...world.entities.values()]) {
    if (u.dead || u.kind !== 'unit') continue;
    if (UNITS[u.type]?.fly || UNITS[u.type]?.amphibious) continue;
    if (Math.abs(u.x - br.x) <= half && u.y >= y0 && u.y <= y1) {
      drowned++;
      world.fx.push({ type: 'waterSplash', x: u.x, y: u.y, r: 1.45, ttl: 24, max: 24 });
      world.fx.push({ type: 'text', text: '🌊 落水!', color: '#7eeeff', x: u.x, y: u.y - 0.6, ttl: 55, max: 55 });
      world.killEntity(u, killer);
    }
  }

  // 桥梁连环爆破 + 钢梁残片飞溅
  for (const zy of [45, 48, 51]) {
    world.fx.push({ type: 'boom', x: br.x, y: zy, r: 2.3, ttl: 20, max: 20, shake: zy === 48 ? 0.9 : 0 });
    world.fx.push({ type: 'shatter', x: br.x, y: zy, r: 1.6, side: 'neutral', ttl: 38, max: 38 });
    world.fx.push({ type: 'waterSplash', x: br.x + (zy === 48 ? 0.8 : -0.8), y: zy, r: 1.9, ttl: 26, max: 26 });
  }
  world.events.push({ type: 'boom', big: true, epic: true, x: br.x, y: 48 });
  world.events.push({ type: 'siren', x: br.x, y: 48 });
  world.events.push({ type: 'bridgeCollapse', x: br.x, y: 48, drowned, bridgeId: br.id });
  world.events.push({
    type: 'dramaBanner',
    level: 'danger',
    title: drowned > 0 ? `💥 大桥炸毁！${drowned} 支过桥部队坠河` : '💥 河谷大桥炸毁！渡河通道已切断',
    sub: '派工程兵点击桥头「桥梁维修小屋」可立即重建通车',
  });
  if (world.humanSide) {
    world.messages.push({
      side: world.humanSide,
      text: drowned > 0
        ? `💥 河谷大桥崩塌！${drowned} 个过桥单位坠河全灭！（派工程兵点桥头维修小屋可重建）`
        : '💥 河谷大桥已炸毁！渡河通道切断，派工程兵前往桥头维修小屋即可修复',
      ttl: 200,
    });
  }

  // 清空所有路径（含拉直线段跨越桥面者）经过断桥格的地面单位缓存路径，强制立即绕行另一座桥
  const segCrossesBridge = (ax, ay, bx, by) => {
    const minX = br.x - half, maxX = br.x + half;
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const sx = ax + (bx - ax) * f, sy = ay + (by - ay) * f;
      if (sx >= minX && sx <= maxX && sy >= y0 && sy <= y1) return true;
    }
    return false;
  };
  for (const u of world.entities.values()) {
    if (u.dead || u.kind !== 'unit' || UNITS[u.type]?.fly || UNITS[u.type]?.amphibious || !u.path?.length) continue;
    let crosses = false;
    let px = u.x, py = u.y;
    for (let i = u.pathi || 0; i < u.path.length; i++) {
      const wp = u.path[i];
      if (segCrossesBridge(px, py, wp.x, wp.y)) { crosses = true; break; }
      px = wp.x; py = wp.y;
    }
    if (crosses) {
      u.path = null;
      u.repathCd = 0;
    }
  }
  return true;
}

export function damageBridge(world, br, rawDmg, src = null) {
  if (!world || !br || !br.destructible || br.broken || rawDmg <= 0) return false;
  const prevRatio = br.hp / br.maxHp;
  br.hp = Math.max(0, br.hp - rawDmg);
  world.fx.push({ type: 'boom', x: br.x + (world.rng() - 0.5) * 1.8, y: 48 + (world.rng() - 0.5) * 4, r: 0.9, ttl: 10, max: 10 });
  if (prevRatio >= 0.5 && br.hp > 0 && br.hp < br.maxHp * 0.5 && world.humanSide) {
    world.messages.push({ side: world.humanSide, text: '⚠ 河谷大桥结构受损过半！继续轰炸将切断通路！', ttl: 140 });
  }
  if (br.hp <= 0) {
    collapseBridge(world, br, src);
    return true;
  }
  return false;
}

export function damageBridgesInRadius(world, x, y, radius, dmg, src = null) {
  if (!world?.bridges?.length || dmg <= 0) return;
  for (const br of world.bridges) {
    if (!br.destructible || br.broken) continue;
    const half = br.width * 0.5;
    const cx = Math.max(br.x - half, Math.min(br.x + half, x));
    const cy = Math.max(br.yStart ?? 44, Math.min((br.yEnd ?? 51) + 1, y));
    const d = Math.hypot(x - cx, y - cy);
    if (d <= radius + 0.4) {
      const falloff = d <= radius * 0.5 ? 1 : 0.6;
      damageBridge(world, br, dmg * falloff, src);
    }
  }
}

export function repairBridge(world, br, side, engineer = null) {
  if (!world || !br || !br.destructible) return false;
  if (!br.broken && br.hp >= br.maxHp) return false;
  const wasBroken = br.broken;
  br.broken = false;
  br.hp = br.maxHp;
  if (wasBroken) setBridgeSpanTiles(world, br, T.GRASS);

  // 全息重建扫描框 + 修复音效 + 战报通知
  world.fx.push({ type: 'buildUnfold', x: br.x, y: 48, w: br.width, h: 10, side: side || 'player', ttl: 28, max: 28 });
  world.fx.push({ type: 'pulse', side: side || 'player', x: br.x, y: 48, r: 4.0, ttl: 22, max: 22 });
  world.events.push({ type: 'bridgeRepair', x: br.x, y: 48, rebuilt: wasBroken, side: side || 'player', bridgeId: br.id });
  if (side === world.humanSide || world.humanSide) {
    world.fx.push({ type: 'text', text: wasBroken ? '🔧 大桥修复通车!' : '🔧 大桥已加固', color: '#7ef7b2', x: br.x, y: 47.2, ttl: 90, max: 90 });
    world.events.push({ type: 'ready', kind: 'building' });
    if (wasBroken) {
      world.events.push({
        type: 'dramaBanner',
        level: 'info',
        title: '🔧 河谷大桥修复通车！',
        sub: '工程兵已完成钢桁架重接，装甲纵队现可重新渡河',
      });
    }
    world.messages.push({
      side: world.humanSide,
      text: wasBroken ? '🔧 工程兵已修复河谷大桥，战略通路重新开放！' : '🔧 工程兵已将河谷大桥耐久修复至 100%',
      ttl: 150,
    });
  }
  if (engineer && !engineer.dead) {
    engineer.dead = true;
    world.entities.delete(engineer.id);
  }
  return true;
}

export function updateBridgeAttack(world, u, effectiveRangeFn) {
  const br = bridgeById(world, u.order?.bridgeId);
  const w = WEAPONS[u.weapon];
  if (!br || !br.destructible || br.broken || !w || w.airOnly) {
    u.order = { type: 'idle' };
    u.path = null;
    return;
  }
  // 锁定最近桥身点作为火力打击点（避免地面单位非要走到河心才开火）
  const tx = br.x;
  const ty = u.y < 44 ? 44.5 : u.y > 52 ? 51.5 : 48;
  const range = effectiveRangeFn(u, w, world);
  const d = dist(u.x, u.y, tx, ty);
  if (d > range - 0.3) {
    if (!u.path && --u.repathCd <= 0) {
      u.repathCd = 15;
      const bankY = u.y < 48 ? 42.5 : 53.5;
      world.setPath(u, br.x, bankY);
    }
    return;
  }
  u.path = null;
  u.dir = Math.atan2(ty - u.y, tx - u.x);
  if (u.cooldown > 0) return;
  const ups = world.upgrades?.[u.side];
  u.cooldown = Math.max(6, Math.round(w.cooldown * (u.sieged ? 0.8 : 1)));
  const dmg = w.dmg * (u.dmgMul || 1) * (ups?.fire || 1) * (w.burst || 1) * (w.dtype === 'bullet' ? 0.45 : 1.15);
  world.events.push({ type: 'shot', w: u.weapon, side: u.side, x: u.x, y: u.y, vet: u.level || 0 });
  if (w.projSpeed > 0) {
    u.recoil = 5;
    world.fx.push({ type: 'muzzle', weapon: u.weapon, x: u.x + Math.cos(u.dir) * 0.55, y: u.y + Math.sin(u.dir) * 0.55, dir: u.dir, big: w.dmg >= 60, ttl: 4, max: 4 });
  } else {
    world.fx.push({ type: w.dtype === 'energy' ? 'beam' : 'tracer', weapon: u.weapon, side: u.side, x1: u.x, y1: u.y, x2: tx, y2: ty, color: w.color ?? '#ffe9a8', ttl: 8, max: 8 });
  }
  damageBridge(world, br, dmg, u);
}

export function clearHighPlateau(world, cx, cy, halfW = 2, halfH = 2) {
  // 先清一圈 1 格通行坡道缓冲（防止随机湖泊/岩峰贴死高地边缘，绝不碰河谷中央大河 y=44..51）
  for (let dy = -halfH - 1; dy <= halfH + 1; dy++) {
    for (let dx = -halfW - 1; dx <= halfW + 1; dx++) {
      const tx = cx + dx, ty = cy + dy;
      if (!world.inBounds(tx, ty)) continue;
      if (world.mapType === 'river' && ty >= 43 && ty <= 52) continue;
      const idx = world.idx(tx, ty);
      if (world.ore[idx] > 0 || world.bgrid[idx] !== -1) continue;
      if (Math.abs(dx) > halfW || Math.abs(dy) > halfH) {
        if (world.tiles[idx] !== T.HIGH) world.tiles[idx] = T.GRASS;
      } else if (Math.abs(dx) === halfW && Math.abs(dy) === halfH) {
        world.tiles[idx] = T.GRASS; // 削圆四角呈自然战术高地台地
      } else {
        world.tiles[idx] = T.HIGH;
      }
    }
  }
}

export function placeNeutralStructure(world, type, cx, cy, maxR = 6) {
  const def = BUILDINGS[type];
  if (!def) return null;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx, ty = cy + dy;
        let ok = true;
        for (let yy = 0; yy < def.h && ok; yy++) {
          for (let xx = 0; xx < def.w && ok; xx++) {
            const x = tx + xx, y = ty + yy;
            if (!world.inBounds(x, y)) ok = false;
            else {
              const i = world.idx(x, y);
              const tile = world.tiles[i];
              if ((tile !== T.GRASS && tile !== T.HIGH) || world.ore[i] > 0 || world.bgrid[i] !== -1) ok = false;
            }
          }
        }
        if (ok && world.unitsInFootprint(tx, ty, def.w, def.h).length === 0) {
          return world.addBuilding('neutral', type, tx, ty);
        }
      }
    }
  }
  return null;
}
