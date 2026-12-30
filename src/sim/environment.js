// PR #28 活态战场物理环境互动：可点燃蔓延的森林山火（烧穿树林开辟装甲通道）、天象雷暴充能磁暴塔、战地残骸打捞回收
// 纯模拟层模块：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { T, UNITS, TICK_RATE, CRATES, ECON } from '../config.js';
import { dist } from './util.js';
import { nearestOpen } from './pathfind.js';
import { recordChronicle, recordUnitMemory, emitCharacterComms } from './chronicle.js';
import { canCombatUnitScrap, applyScrapSalvage } from './tricks.js';

export const ENV_RULES = {
  fireDuration: 7 * TICK_RATE,       // 单格林火燃烧 7 秒后烧毁为可通行平地
  fireSpreadInterval: 54,            // 每 1.8s 尝试向相邻林木蔓延
  maxActiveFires: 18,                // 同屏活跃林火上限（防止全图瞬间烧光）
  fireDps: 14,                       // 经过烈火林地单位承受热浪伤害
  rainExtinguishMul: 3,              // 雷雨天气灭火速度 ×3（熄灭而不烧穿或迅速衰减）
  wreckTtl: 36 * TICK_RATE,          // 可回收战地残骸存续 36 秒
  wreckSalvageDist: 2.3,             // 工程兵/矿车 2.3 格内自动回收打捞
  lightningChargeTicks: 5 * TICK_RATE, // 雷暴劈中磁暴建筑/磁暴英雄超频 5 秒
  blizzardCycle: 75 * TICK_RATE,       // V92 雪原要塞每 75s 触发一次极地暴风雪突袭
  blizzardDuration: 15 * TICK_RATE,    // 暴风雪持续 15s（全军视野 -2 格，潜行包抄窗口）
  blizzardSightPenalty: 2,
  ionStormCycle: 70 * TICK_RATE,       // V96 玄武峡谷每 70s 触发一次离子风暴
  ionStormDuration: 12 * TICK_RATE,    // 离子风暴持续 12s（能量武器 +15% 伤，空军移速 -20%）
  oreSurgeCycle: 80 * TICK_RATE,       // V96 工业矿区每 80s 触发一次中场富矿井喷（再生矿格）
  plainsDropCycle: 85 * TICK_RATE,     // V96 战火草原每 85s 触发一次战略空投走廊（×2 补给箱）
};

export function initEnvironment(world) {
  world.wildfires = [];       // [{ key, tx, ty, ttl, max, spreadCd, side }]
  world.burnedTrees = new Set(); // 已烧毁的树林格 "tx,ty"（供渲染层实时隐藏对应树木网格）
  world.wrecks = [];          // [{ id, x, y, value, unitType, side, ttl, max }]
  world.weather = 'clear';    // 'clear' | 'rain' | 'snow' | 'mist'
  world.blizzardTicks = 0;    // V92 极地暴风雪剩余 tick（仅 arctic 地图周期触发）
  world.ionStormTicks = 0;    // V96 峡谷离子风暴剩余 tick（仅 maze 地图周期触发）
  world._nextWreckId = 1;
}

// 点燃目标点周围的林木（喷火兵 / 核弹 / 基洛夫燃烧弹 / 铝热火海均可引燃森林！）
export function igniteForestAround(world, x, y, radius = 2.6, side = null) {
  if (!world.wildfires || world.wildfires.length >= ENV_RULES.maxActiveFires) return 0;
  const cx = Math.floor(x), cy = Math.floor(y);
  const r = Math.ceil(radius);
  let lit = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (world.wildfires.length >= ENV_RULES.maxActiveFires) break;
      const tx = cx + dx, ty = cy + dy;
      if (!world.inBounds(tx, ty)) continue;
      if (Math.hypot(dx, dy) > radius) continue;
      if (world.tileAt(tx, ty) !== T.TREE) continue;
      const key = `${tx},${ty}`;
      if (world.wildfires.some(f => f.key === key)) continue;
      world.wildfires.push({
        key, tx, ty, side,
        ttl: ENV_RULES.fireDuration,
        max: ENV_RULES.fireDuration,
        spreadCd: ENV_RULES.fireSpreadInterval,
      });
      lit++;
    }
  }
  if (lit > 0 && !world._wildfireLogged) {
    world._wildfireLogged = true;
    recordChronicle(world, 'wildfire', {
      zh: '林区燃起熊熊山火，树林焚毁后开辟出新的装甲穿插走廊！',
      en: 'A roaring wildfire erupted in the woods, burning open a new tank corridor!',
    });
    if (side === world.humanSide) {
      const scout = world.unitsOf(side).find(u => !u.dead && dist(u.x, u.y, x, y) <= 9);
      if (scout) recordUnitMemory(world, scout, '引燃林火烧穿树林，开辟装甲通道', 'Torched the woods to carve an armor flanking corridor');
      emitCharacterComms(world, scout, {
        tone: 'gold',
        titleZh: '林区起火 · 装甲走廊开辟中',
        titleEn: 'FOREST WILDFIRE · CORRIDOR BREACH',
        lineZh: '“树林烧起来了！等前面焦木倒塌，咱们的装甲连就能直接穿林包抄敌后！”',
        lineEn: '"The treeline is burning! Once those trunks drop, our armor can punch straight through their flank!"',
      });
    }
  }
  return lit;
}

// 重型载具被击毁后掉落可打捞的战地残骸（工程兵或矿车经过可现场拆解回收军费）
const SALVAGE_VALUES = {
  cheetah: 160, tyrant: 200, prism: 280, mirage: 280, aurora: 260,
  mlrs: 240, longsword: 240, hovercraft: 180, harvester: 180,
  titan: 420, apoc: 420, kirov: 380, carrier: 520, gunship: 360,
};

export function spawnSalvageWreck(world, entity) {
  if (!world.wrecks || entity.kind !== 'unit') return null;
  const value = SALVAGE_VALUES[entity.type];
  if (!value) return null;
  if (world.tileAt(Math.floor(entity.x), Math.floor(entity.y)) === T.WATER) return null;
  const rec = {
    id: world._nextWreckId++,
    x: entity.x, y: entity.y,
    unitType: entity.type,
    side: entity.side,
    value,
    ttl: ENV_RULES.wreckTtl,
    max: ENV_RULES.wreckTtl,
  };
  world.wrecks.push(rec);
  if (world.wrecks.length > 20) world.wrecks.shift();
  return rec;
}

// 雷暴闪电击中战场时的真实物理反馈（磁暴线圈/磁暴突击英雄超频充能 + 树林偶发天火）
export function onWorldLightning(world, x, y) {
  if (!world) return 0;
  let charged = 0;
  for (const e of world.entities.values()) {
    if (e.dead) continue;
    if ((e.type === 'tesla' || e.type === 'volkov') && dist(e.x, e.y, x, y) <= 7.5) {
      e.overclock = Math.max(e.overclock || 0, ENV_RULES.lightningChargeTicks);
      charged++;
      if (e.side === world.humanSide || world.spectating) {
        world.fx.push({ type: 'text', text: '⚡ 雷暴过载充能!', color: '#7ef9ff', x: e.x, y: e.y - 1.4, ttl: 62, max: 62 });
      }
    }
  }
  return charged;
}

export function tickEnvironment(world, applyDamageFn) {
  const isRain = world.weather === 'rain';
  const isMist = world.weather === 'mist';

  // 0) V92 雪原要塞动态极地暴风雪周期（每 75s 突袭 15s，全军视野缩减 -2 格，纯确定性）
  if (world.mapType === 'arctic' && world.tickCount > 0 && world.tickCount % ENV_RULES.blizzardCycle === 0) {
    world.blizzardTicks = ENV_RULES.blizzardDuration;
    world.weather = 'snow';
    world.events.push({ type: 'weatherShift', weather: 'snow' });
    if (world.humanSide) {
      world.messages.push({
        side: world.humanSide,
        text: '❄ 极地暴风雪袭来！全军视野缩减 -2 格（15s），正是潜行突袭良机！',
        ttl: 180,
      });
    }
    if (!world._blizzardLogged) {
      world._blizzardLogged = true;
      recordChronicle(world, 'blizzard', {
        zh: '极地暴风雪席卷雪原要塞，能见度骤降，战场进入盲区伏击时刻！',
        en: 'An Arctic Blizzard swept across the citadel, slashing visibility and opening a stealth ambush window!',
      });
    }
  } else if ((world.blizzardTicks || 0) > 0) {
    world.blizzardTicks--;
    if (world.blizzardTicks === 0 && world.weather === 'snow' && world.mapType !== 'arctic') {
      world.weather = 'clear';
    }
  }

  // 0.2) V96 玄武峡谷离子风暴（每 70s 持续 12s：能量武器 +15% 伤害，空军移速 -20%）
  if (world.mapType === 'maze' && world.tickCount > 0 && world.tickCount % ENV_RULES.ionStormCycle === 0) {
    world.ionStormTicks = ENV_RULES.ionStormDuration;
    world.weather = 'rain';
    world.events.push({ type: 'weatherShift', weather: 'rain', lightning: true });
    if (world.humanSide) {
      world.messages.push({
        side: world.humanSide,
        text: '⚡ 峡谷离子风暴爆发！能量武器火力 +15%，空中航速 -20%（12s）！',
        ttl: 180,
      });
    }
    if (!world._ionStormLogged) {
      world._ionStormLogged = true;
      recordChronicle(world, 'ionStorm', {
        zh: '玄武峡谷爆发高能离子风暴，光棱与磁暴武器全面增幅！',
        en: 'A Basalt Canyon Ion Storm surged, supercharging all energy weapons while disrupting aircraft!',
      });
    }
  } else if ((world.ionStormTicks || 0) > 0) {
    world.ionStormTicks--;
    if (world.ionStormTicks === 0 && world.weather === 'rain') {
      world.weather = 'clear';
    }
  }

  // 0.22) 极端天象变异（storm_front）：任意地图每 50s 交替爆发高能离子风暴与极地暴风雪
  const stormCycle = 50 * TICK_RATE;
  if (world.stormFront && world.tickCount > 0 && world.tickCount % stormCycle === 0) {
    const phase = Math.floor(world.tickCount / stormCycle);
    if (phase % 2 === 1) {
      world.ionStormTicks = Math.max(world.ionStormTicks || 0, ENV_RULES.ionStormDuration);
      world.weather = 'rain';
      world.events.push({ type: 'weatherShift', weather: 'rain', lightning: true });
      if (world.humanSide) {
        world.messages.push({ side: world.humanSide, text: '⚡ 极端天象 · 离子风暴降临！能量武器 +15%，空中航速 -20%（12s）！', ttl: 180 });
      }
    } else {
      world.blizzardTicks = Math.max(world.blizzardTicks || 0, ENV_RULES.ionStormDuration);
      world.weather = 'snow';
      world.events.push({ type: 'weatherShift', weather: 'snow' });
      if (world.humanSide) {
        world.messages.push({ side: world.humanSide, text: '❄ 极端天象 · 极地暴风雪来袭！全军视野 -2 格（12s）！', ttl: 180 });
      }
    }
  }

  // 0.25) V197 确定性雷暴闪电充能（仅雨天/离子风暴期间按确定性哈希在模拟层触发，不消耗 world.rng 且与直播/回放/联机 100% 一致）
  if (world.weather === 'rain' && world.tickCount > 0 && world.tickCount % 150 === 0) {
    const hash = Math.imul((world.seed || 2333) ^ world.tickCount, 2654435761) >>> 0;
    if (hash % 100 < 35) {
      const conduits = [];
      for (const e of world.entities.values()) {
        if (!e.dead && (e.type === 'tesla' || e.type === 'volkov')) conduits.push(e);
      }
      if (conduits.length > 0) {
        const pick = conduits[(hash >>> 8) % conduits.length];
        onWorldLightning(world, pick.x, pick.y);
      }
    }
  }

  // 0.3) V96 工业矿区富矿井喷（每 80s 在中场再生最多 8 格富矿脉，维持中后期争夺热度）
  if (world.mapType === 'standard' && world.tickCount > 0 && world.tickCount % ENV_RULES.oreSurgeCycle === 0) {
    const cx = Math.floor(world.w * 0.5), cy = Math.floor(world.h * 0.5);
    const phase = Math.floor(world.tickCount / ENV_RULES.oreSurgeCycle);
    const ax = cx + ((phase % 2 === 0 ? 1 : -1) * 9);
    const ay = cy + ((phase % 3 === 0 ? -7 : 7));
    let regrown = 0;
    for (let dy = -3; dy <= 3 && regrown < 8; dy++) {
      for (let dx = -3; dx <= 3 && regrown < 8; dx++) {
        const tx = ax + dx, ty = ay + dy;
        if (!world.inBounds(tx, ty)) continue;
        const idx = world.idx(tx, ty);
        if (world.tileAt(tx, ty) === T.GRASS && world.bgrid[idx] < 0) {
          world.tiles[idx] = T.ORE;
          world.ore[idx] = ECON.orePerTile;
          regrown++;
        }
      }
    }
    if (regrown > 0) {
      world.terrainVersion++;
      world.fx.push({ type: 'pulse', side: 'neutral', x: ax + 0.5, y: ay + 0.5, r: 4.2, ttl: 36, max: 36 });
      if (!world.observing) {
        world.alerts.push({ x: ax + 0.5, y: ay + 0.5, ttl: 120, max: 120, side: world.localSide, kind: 'crate' });
      }
      if (world.humanSide) {
        world.messages.push({
          side: world.humanSide,
          text: '⛏ 工业矿区地层富矿井喷！中场再生高产矿脉，速派矿车抢采！',
          ttl: 180,
        });
      }
    }
  }

  // 0.4) V96 战火草原战略空投走廊（每 85s 在中线两侧精准投放 2 个战术补给箱，引爆装甲遭遇战）
  if (world.mapType === 'plains' && !world.rift && world.tickCount > 0 && world.tickCount % ENV_RULES.plainsDropCycle === 0) {
    world.crates ??= [];
    if (world.crates.length <= 3) {
      const cx = Math.floor(world.w * 0.5), cy = Math.floor(world.h * 0.5);
      const pts = [
        nearestOpen(world, cx - 10, cy - 6, 6, false),
        nearestOpen(world, cx + 10, cy + 6, 6, false),
      ].filter(Boolean);
      let dropped = 0;
      for (const p of pts) {
        const crate = {
          id: world.nextCrateId++,
          x: p.x + 0.5, y: p.y + 0.5,
          drop: CRATES.dropTicks, maxDrop: CRATES.dropTicks,
          ttl: CRATES.lifeTicks, spawnTick: world.tickCount,
        };
        world.crates.push(crate);
        world.fx.push({ type: 'crateDrop', x: crate.x, y: crate.y, ttl: CRATES.dropTicks, max: CRATES.dropTicks });
        if (!world.observing) world.alerts.push({ x: crate.x, y: crate.y, ttl: 120, max: 120, side: world.localSide, kind: 'crate' });
        dropped++;
      }
      if (dropped > 0) {
        world.events.push({ type: 'crateDrop', x: pts[0].x + 0.5, y: pts[0].y + 0.5 });
        if (world.humanSide) {
          world.messages.push({
            side: world.humanSide,
            text: '📦 战火草原战略空投走廊开启！2 个中场空投箱落地，装甲集群速抢！',
            ttl: 180,
          });
        }
      }
    }
  }

  // 1) 晨雾天象：隐形单位现形计时消退更快（更快重入迷彩）
  if (isMist) {
    for (const u of world.entities.values()) {
      if (u.kind === 'unit' && !u.dead && UNITS[u.type]?.stealth && u.cloak > 1) {
        u.cloak--;
      }
    }
  }

  // 2) 森林山火蔓延、灼烧与最终焚毁开路（T.TREE → T.GRASS）
  for (let i = world.wildfires.length - 1; i >= 0; i--) {
    const f = world.wildfires[i];
    f.ttl -= isRain ? ENV_RULES.rainExtinguishMul : 1;

    // 火焰热浪灼烧贴近火场的地面单位（每 15 tick 结算一次）
    if (world.tickCount % 15 === 0 && applyDamageFn) {
      const fx = f.tx + 0.5, fy = f.ty + 0.5;
      for (const u of [...world.entities.values()]) {
        if (u.dead || u.kind !== 'unit' || UNITS[u.type]?.fly) continue;
        if (dist(u.x, u.y, fx, fy) <= 1.35) {
          applyDamageFn(world, u, ENV_RULES.fireDps * 0.5, 'flame', null, { noFlank: true, noCombo: true });
        }
      }
    }

    // 晴天/干风下向相邻林格确定性蔓延
    if (!isRain && --f.spreadCd <= 0 && world.wildfires.length < ENV_RULES.maxActiveFires) {
      f.spreadCd = ENV_RULES.fireSpreadInterval;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const pick = dirs[(f.tx * 7 + f.ty * 13 + world.tickCount) % 4];
      const ntx = f.tx + pick[0], nty = f.ty + pick[1];
      if (world.inBounds(ntx, nty) && world.tileAt(ntx, nty) === T.TREE) {
        const key = `${ntx},${nty}`;
        if (!world.wildfires.some(o => o.key === key)) {
          world.wildfires.push({
            key, tx: ntx, ty: nty, side: f.side,
            ttl: ENV_RULES.fireDuration, max: ENV_RULES.fireDuration,
            spreadCd: ENV_RULES.fireSpreadInterval + 18,
          });
        }
      }
    }

    if (f.ttl <= 0) {
      world.wildfires.splice(i, 1);
      // 非暴雨熄灭 → 树木彻底焚毁为焦土平地，开辟真实装甲通路！
      if (!isRain && world.tileAt(f.tx, f.ty) === T.TREE) {
        world.tiles[world.idx(f.tx, f.ty)] = T.GRASS;
        world.burnedTrees.add(f.key);
        world.terrainVersion++;
        world.fx.push({ type: 'treeBurned', x: f.tx + 0.5, y: f.ty + 0.5, ttl: 24, max: 24 });
      }
    }
  }

  // 3) V52 GLA 式战地废料回收与武器改装（工程兵/矿车全额拆解；地面战斗载具/机甲路过自动吞噬返现 + 回血 + 最高 Lv2 改装强化）
  for (let i = world.wrecks.length - 1; i >= 0; i--) {
    const wk = world.wrecks[i];
    if (--wk.ttl <= 0) { world.wrecks.splice(i, 1); continue; }
    let salvager = null;
    for (const u of world.entities.values()) {
      if (u.dead || u.kind !== 'unit') continue;
      const isUtility = u.type === 'engineer' || u.type === 'harvester';
      if (!isUtility && !canCombatUnitScrap(u)) continue;
      const r = isUtility ? ENV_RULES.wreckSalvageDist : 2.1;
      if (dist(u.x, u.y, wk.x, wk.y) <= r) {
        salvager = u;
        break;
      }
    }
    if (salvager) {
      world.wrecks.splice(i, 1);
      applyScrapSalvage(world, salvager, wk);
    }
  }
}
