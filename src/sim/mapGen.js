// Red Alert L4 Skirmish Map Generator & Match Mode Starters
// Deterministic procedural terrain, resource symmetry, neutral landmarks, and mode loadouts.

import { T, MAP_W, MAP_H, UNITS, BUILDINGS, ECON, TICK_RATE, RIFT, GAME_MODES, CRATES, TERRAIN_RULES } from "../config.js";
import { nearestOpen } from "./pathfind.js";
import { SPAWNS } from "./roster.js";
import { RIFT_MODE_PLUGIN } from "./riftPlugin.js";
import { clearHighPlateau, placeNeutralStructure, findNearestDeployFootprint } from "./terrainOps.js";
import { isCommandHub } from "../data/entityTraits.js";
import { World } from "./worldCore.js";

export { findNearestDeployFootprint };

// ---------- 遭遇战地图生成 ----------
// mapType：standard 标准 / river 河流对峙 / maze 绿洲迷宫 / plains 开放平原（见 config.MAP_TYPES）
export function createSkirmish(seed = 20260801, mapType = 'standard', mode = GAME_MODES.classic, seats, opts = {}) {
  const w = new World(seed, seats, opts);
  w.mode = mode;
  w.mapType = mapType; // 渲染层按类型加建地形装饰（桥梁等）
  // V197: 初始默认天气由模拟层按地图原型确定性设定，与渲染层 BIOMES.defaultWeather 严格一致
  w.weather = mapType === 'river' ? 'mist' : mapType === 'arctic' ? 'snow' : 'clear';
  const rng = w.rng;
  const isRiver = mapType === 'river';
  const isMaze = mapType === 'maze';
  const isPlains = mapType === 'plains';
  const isUrban = mapType === 'urban';
  const isArctic = mapType === 'arctic';

  // 装饰：密度按地图原型调整（平原稀疏 / 迷宫密布 / 废墟都市无湖少林 / 雪原要塞冰湖雪松）
  const nWater = (isPlains || isRiver) ? 1 : (isUrban || isArctic) ? 0 : 3;
  const nRock = isMaze ? 10 : isPlains ? 2 : isUrban ? 3 : isArctic ? 6 : 5;
  const nTree = isMaze ? 18 : isPlains ? 3 : isUrban ? 3 : isArctic ? 13 : 8;
  for (let i = 0; i < nWater; i++) blob(w, rng, 24 + rng() * 48, 24 + rng() * 48, 3 + rng() * 3, T.WATER);
  for (let i = 0; i < nRock; i++) blob(w, rng, rng() * MAP_W, rng() * MAP_H, 2 + rng() * (isMaze ? 3.5 : 2), T.ROCK);
  for (let i = 0; i < nTree; i++) blob(w, rng, rng() * MAP_W, rng() * MAP_H, 2 + rng() * (isMaze ? 3 : 2.5), T.TREE);

  if (isUrban) {
    // 废墟都市：对称水泥废墟街区岩块 + 纵横宽阔大道，形成典型巷战掩体网格
    for (const [bx, by, bw, bh] of [
      [39, 39, 4, 3], [53, 39, 4, 3], [39, 54, 4, 3], [53, 54, 4, 3],
      [25, 42, 3, 4], [68, 50, 3, 4], [42, 25, 4, 3], [50, 68, 4, 3],
    ]) {
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) {
        w.tiles[w.idx(bx + dx, by + dy)] = T.ROCK;
      }
    }
    // 贯通主干大道清场，保证装甲纵队与矿车畅行无阻
    clearRect(w, 44, 16, 8, 64);
    clearRect(w, 16, 44, 64, 8);
    clearRect(w, 29, 29, 38, 5);
    clearRect(w, 29, 62, 38, 5);
  } else if (isArctic) {
    // 雪原要塞：中央深邃冰湖（支持气垫船偷袭奇兵）+ 四周宽阔雪原通道与双高地雪峰
    blob(w, rng, 48, 48, 6.2, T.WATER);
    blob(w, rng, 44, 46, 3.8, T.WATER);
    blob(w, rng, 52, 50, 3.8, T.WATER);
    // 确保绕湖南北大道与东西侧翼通路通畅
    clearRect(w, 22, 30, 52, 7);
    clearRect(w, 22, 59, 52, 7);
  }

  // 基地位置：左下候选点 seed 抽取，敌方取中心对称点（180° 旋转对称保证公平）
  const CANDIDATES = [[7, 79], [10, 74], [6, 71]];
  const [px, py] = CANDIDATES[Math.floor(rng() * CANDIDATES.length)];
  const ex = 93 - px, ey = 93 - py;

  // 出生区域清场（覆盖基地+精炼厂+矿区外沿）——先清场后铺矿，矿不被清掉
  if (w.standardDuel) {
    clearRect(w, px - 3, py - 14, 21, 21);
    clearRect(w, ex - 16, ey - 6, 21, 21);
  } else {
    for (const seat of w.seats) {
      const { tx, ty } = SPAWNS[seat.position - 1];
      const direction = ty > 48 ? -1 : 1;
      clearRect(w, tx - 8, ty - 14, 19, 31);
      orePatch(w, tx + 1 - 4 * direction, ty + 1 + 11 * direction, 3);
    }
  }

  // 星核局近矿按地块中心旋转 180°，不能用 3×3 建造厂的左上角作镜像轴。
  if (w.standardDuel && (!isRiver || mode.rift)) {
    const pair = (dx, dy, radius) => {
      const x = px + dx, y = py + dy;
      orePatch(w, x, y, radius);
      if (mode.rift) orePatch(w, w.w - 1 - x, w.h - 1 - y, radius);
      else orePatch(w, ex - dx, ey - dy, radius);
    };
    // 竞技多人/Agent 对战主矿离家更近（11 格保底防前期被瞬间切死），保留中场高价值富矿争夺
    if (w.multiHuman) pair(11, -6, 4);
    else pair(17, -9, 4);
    if (isPlains) pair(24, -3, 3);
  }
  if (isRiver) {
    // 河流对峙：中央横贯大河 + 双桥（非星核模式支持真实炸毁断桥与工程兵修复重建）
    const columns = mode.rift ? RIFT.bridgeColumns : [20, 74];
    w.bridges = columns.map((column, id) => ({
      id,
      x: column + 0.5,
      width: 5,
      yStart: TERRAIN_RULES.bridge.yStart,
      yEnd: TERRAIN_RULES.bridge.yEnd,
      hp: TERRAIN_RULES.bridge.hp,
      maxHp: TERRAIN_RULES.bridge.hp,
      broken: false,
      destructible: !mode.rift,
      hutIds: [],
    }));
    w.tiles.fill(T.WATER, w.idx(0, 44), w.idx(0, 52));
    for (const bridge of w.bridges) clearRect(w, bridge.x - bridge.width / 2, 42, bridge.width, 12);
    // 桥头矿区（渡河跳板）+ 桥头中立站 + 守桥护卫
    if (mode.rift) {
      for (const column of columns) {
        orePatch(w, column, 38, 3);
        orePatch(w, column, MAP_H - 1 - 38, 3);
      }
      for (const [left, top] of [[columns[0] - 4, 42], [columns[1] + 3, 52]]) {
        clearRect(w, left, top, BUILDINGS.outpost.w, BUILDINGS.outpost.h);
        w.addBuilding('neutral', 'outpost', left, top);
      }
    } else {
      orePatch(w, 20, 38, 3); orePatch(w, 75, 38, 3); orePatch(w, 20, 58, 3); orePatch(w, 75, 58, 3);
      clearRect(w, 16, 41, 3, 3); clearRect(w, 70, 41, 3, 3);
      w.addBuilding('neutral', 'outpost', 17, 42);
      w.addBuilding('neutral', 'outpost', 71, 42);
      // PR #23 桥头维修小屋（两岸各 1 座无敌维修亭，工程兵抵达即可重建已炸毁的大桥）
      for (const br of w.bridges) {
        const hx = Math.floor(br.x + br.width / 2) + 1;
        for (const hy of [43, 52]) {
          clearRect(w, hx, hy, 1, 1);
          const hut = placeNeutralStructure(w, 'bridge_hut', hx, hy, 3);
          if (hut) {
            hut.bridgeId = br.id;
            br.hutIds.push(hut.id);
          }
        }
      }
      // 河谷两岸对称战略高地俯瞰阵地 + 沿河双战略油井 + 中段两栖抢滩登陆海滩
      clearHighPlateau(w, 34, 34, 2, 2);
      clearHighPlateau(w, 61, 61, 2, 2);
      clearRect(w, 44, 41, 8, 3); clearRect(w, 44, 52, 8, 3);
      clearRect(w, 46, 35, 3, 3); clearRect(w, 46, 57, 3, 3);
      placeNeutralStructure(w, 'derrick', 47, 36, 4);
      placeNeutralStructure(w, 'derrick', 47, 58, 4);
      // PR #25 河谷双桥要冲城市战术堡垒（可供步兵驻防形成 6 槽火力碉堡）
      clearRect(w, 25, 37, 3, 3); clearRect(w, 67, 55, 3, 3);
      placeNeutralStructure(w, 'bunker_civ', 26, 38, 4);
      placeNeutralStructure(w, 'bunker_civ', 68, 56, 4);
      // PR #31 桥头伏击战地油料弹药堆（双堆联动可引发 0.2s 连锁殉爆）
      for (const [fx, fy] of [[24, 41], [24, 43], [70, 52], [70, 54]]) {
        clearRect(w, fx, fy, 1, 1);
        placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
      }
      // PR #32 河谷两岸对称战地野战医院（占领后全军步兵持续回血）
      clearRect(w, 36, 55, 3, 3); clearRect(w, 56, 37, 3, 3);
      placeNeutralStructure(w, 'hospital', 37, 56, 4);
      placeNeutralStructure(w, 'hospital', 57, 38, 4);
      if (w.standardDuel && !w.multiHuman) {
        w.addUnit('enemy', 'tyrant', w.bridges[0].x, 42.5);
        w.addUnit('enemy', 'tyrant', w.bridges[1].x, 53.5);
      }
    }
  } else {
    // 中场两片沿中线微抖动（保持中心对称；雪原要塞矿区布置于冰湖东西两岸）
    const mj = Math.floor(rng() * 5) - 2; // -2..2
    if (isArctic) {
      clearRect(w, 28, 45, 7, 7); clearRect(w, 61, 45, 7, 7);
      orePatch(w, 31, 48, 3); orePatch(w, 64, 48, 3);
    } else {
      orePatch(w, 36 + mj, 48, 3); orePatch(w, 60 - mj, 48, 3);
    }
    // 中场护卫（仅单人打电脑模式刷新，多人联机 / Agent 对战严禁白送红军免费重坦）
    if (w.standardDuel && !w.multiHuman && !mode.rift) {
      if (isArctic) {
        w.addUnit('enemy', 'tyrant', 64.5, 43.5);
        w.addUnit('enemy', 'tyrant', 31.5, 52.5);
      } else {
        w.addUnit('enemy', 'tyrant', 60 - mj + 0.5, 44.5);
        w.addUnit('enemy', 'tyrant', 36 + mj + 0.5, 51.5);
      }
    }
    // 中立补给站：双方工程师争夺的经济要点（紧邻中场矿区，随矿位布置）
    const opL = isArctic ? 30 : 36 + mj;
    const opR = isArctic ? 62 : 58 - mj;
    clearRect(w, opL, 42, 3, 3);
    clearRect(w, opR, 41, 3, 3);
    w.addBuilding('neutral', 'outpost', opL + 1, 43);
    w.addBuilding('neutral', 'outpost', opR + 1, 42);
    // PR #23 非星核模式：对称战术高地台地（+15% 射程/+12% 俯射/+2 视野）+ 战略油井 + 中央科技卫星站
    if (!mode.rift) {
      if (isArctic) {
        // 雪原要塞专属双宽阔雪峰战略高地，俯瞰南北主道与冰湖
        clearHighPlateau(w, 32, 31, 3, 2);
        clearHighPlateau(w, 60, 62, 3, 2);
      } else {
        clearHighPlateau(w, 30, 35, 2, 2);
        clearHighPlateau(w, 65, 60, 2, 2);
      }
      clearRect(w, 23, 47, 3, 3); clearRect(w, 69, 45, 3, 3);
      placeNeutralStructure(w, 'derrick', 24, 48, 4);
      placeNeutralStructure(w, 'derrick', 70, 46, 4);
      if (mapType === 'standard' || mapType === 'plains' || isUrban) {
        clearRect(w, 46, 43, 4, 4);
        placeNeutralStructure(w, 'uplink', 47, 44, 4);
      }
      // PR #25/29 城市战术堡垒（废墟都市 4 座十字路口要冲碉堡；其余地图 2 座对称堡垒）
      if (isUrban) {
        for (const [bx, by] of [[34, 34], [58, 34], [34, 58], [58, 58]]) {
          clearRect(w, bx - 1, by - 1, 4, 4);
          placeNeutralStructure(w, 'bunker_civ', bx, by, 4);
        }
        // PR #31 废墟都市街口油料弹药堆（四组连锁伏击陷阱，巷战打爆即可震毁驻防据点）
        for (const [fx, fy] of [[37, 35], [37, 37], [56, 35], [56, 37], [37, 57], [37, 59], [56, 57], [56, 59]]) {
          clearRect(w, fx, fy, 1, 1);
          placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
        }
        // PR #32 废墟都市南北医疗中心（占领后支撑步兵巷战续航）
        clearRect(w, 46, 23, 4, 4); clearRect(w, 46, 68, 4, 4);
        placeNeutralStructure(w, 'hospital', 47, 24, 4);
        placeNeutralStructure(w, 'hospital', 47, 69, 4);
      } else {
        clearRect(w, 30, 55, 3, 3); clearRect(w, 62, 37, 3, 3);
        placeNeutralStructure(w, 'bunker_civ', 31, 56, 4);
        placeNeutralStructure(w, 'bunker_civ', 63, 38, 4);
        // PR #31 对称中场要冲战地油料弹药堆（双桶串联，可远程点爆伏击敌方装甲纵队）
        for (const [fx, fy] of [[28, 52], [26, 52], [66, 43], [68, 43]]) {
          clearRect(w, fx, fy, 1, 1);
          placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
        }
        // PR #32 南北侧翼战地野战医院（全图步兵持续自愈，拓展步坦协同纵深）
        clearRect(w, 46, 25, 3, 3); clearRect(w, 46, 66, 3, 3);
        placeNeutralStructure(w, 'hospital', 47, 26, 4);
        placeNeutralStructure(w, 'hospital', 47, 67, 4);
      }
    }
  }

  // 初始基地
  if (w.standardDuel) {
    base(w, 'player', px, py);
    base(w, 'enemy', ex, ey);
  } else {
    for (const seat of w.seats) {
      const { tx, ty } = SPAWNS[seat.position - 1];
      base(w, seat.side, tx, ty);
    }
  }
  if (mode.rift) {
    w.setModePlugin(RIFT_MODE_PLUGIN);
  }
  w.nextCrateAt = w.hasFeature('crates') ? CRATES.firstAt : Infinity;

  w.updateFog();
  return w;
}

// 玩法模式「重装对决」：双方开局获得终极重甲（泰坦/天启）+ 额外军费与前沿炮塔设防（兑现图文承诺）
export function applyEliteStart(world) {
  const spawn = (side, type, yard) => {
    if (!yard) return null;
    let u = world.spawnUnitNear(side, type, yard);
    if (!u) {
      // 基地周边拥挤（重开/快进场景）兜底：更大半径找空位
      const alt = nearestOpen(world, Math.floor(yard.x), Math.floor(yard.y), 10);
      if (alt) u = world.addUnit(side, type, alt.x + 0.5, alt.y + 0.5);
    }
    return u;
  };
  const placeNear = (side, type, yard) => {
    const def = BUILDINGS[type];
    if (!yard || !def) return null;
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = yard.tx + dx, ty = yard.ty + dy;
          if (world.canPlace(side, type, tx, ty) && world.unitsInFootprint(tx, ty, def.w, def.h).length === 0) {
            return world.addBuilding(side, type, tx, ty);
          }
        }
      }
    }
    return null;
  };
  const bonusFunds = world.mode?.startFundsBonus || 0;
  const fortified = !!world.mode?.fortifiedStart;
  for (const { side, faction } of world.seats) {
    if (bonusFunds > 0) world.credits[side] = (world.credits[side] || 0) + bonusFunds;
    const yard = world.buildingsOf(side).find(building => isCommandHub(building));
    if (fortified && yard) {
      placeNear(side, 'power', yard);
      placeNear(side, faction === 'player' ? 'prism_tower' : 'tesla', yard);
      placeNear(side, 'sam', yard);
    }
    spawn(side, faction === 'player' ? 'titan' : 'apoc', yard);
  }
}

// 玩法模式「机甲决战 · APEX」：全科技前置就位 + 轨道空投旗舰机甲编队 + 开局授权阵营超级武器
export function applyApexStart(world) {
  const placeNear = (side, type, yard) => {
    const def = BUILDINGS[type];
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = yard.tx + dx, ty = yard.ty + dy;
          if (world.canPlace(side, type, tx, ty) && world.unitsInFootprint(tx, ty, def.w, def.h).length === 0) {
            return world.addBuilding(side, type, tx, ty);
          }
        }
      }
    }
    return null;
  };
  const spawnOpen = (side, type, yard) => {
    const u = world.spawnUnitNear(side, type, yard);
    if (u) return u;
    const cx = Math.floor(yard.x), cy = Math.floor(yard.y);
    for (let r = 2; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = cx + dx, ty = cy + dy;
          if (!world.inBounds(tx, ty) || world.isBlocked(tx, ty) || world.unitAtTile(tx, ty)) continue;
          return world.addUnit(side, type, tx + 0.5, ty + 0.5);
        }
      }
    }
    return null;
  };
  for (const { side, faction } of world.seats) {
    world.credits[side] = Math.max(world.credits[side], 10000);
    const yard = world.buildingsOf(side).find(b => isCommandHub(b));
    if (!yard) continue;
    for (const btype of ['barracks', 'factory', 'radar', 'npower', 'sam']) placeNear(side, btype, yard);
    world.upgrades[side].owned.add('super');
    world.superCd[side] = 45 * TICK_RATE; // 45s 后即可爆发离子炮 / 战术核弹对轰
    const roster = faction === 'player'
      ? ['titan', 'prism', 'aurora', 'reaper', 'ghost', 'gunship', 'mlrs', 'vanguard']
      : ['apoc', 'kirov', 'carrier', 'tyrant', 'mlrs', 'volkov'];
    roster.forEach((type, idx) => {
      const u = spawnOpen(side, type, yard);
      if (u && !UNITS[type].fly) {
        u.dropPod = 22 + idx * 5;
        u.maxDropPod = u.dropPod;
      }
    });
  }
}

function blob(w, rng, cx, cy, r, tile) {
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r * (0.6 + rng() * 0.6)) continue;
      const x = Math.floor(cx + dx), y = Math.floor(cy + dy);
      if (w.inBounds(x, y)) w.tiles[w.idx(x, y)] = tile;
    }
}

function orePatch(w, cx, cy, r) {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = cx + dx, y = cy + dy;
      if (!w.inBounds(x, y)) continue;
      const i = w.idx(x, y);
      w.tiles[i] = T.ORE;
      w.ore[i] = ECON.orePerTile;
    }
  }
}

function clearRect(w, tx, ty, ww, hh) {
  for (let y = ty; y < ty + hh; y++)
    for (let x = tx; x < tx + ww; x++)
      if (w.inBounds(x, y)) { w.tiles[w.idx(x, y)] = T.GRASS; w.ore[w.idx(x, y)] = 0; }
}

function base(w, side, tx, ty) {
  // yard 3x3；power 2x2；refinery 3x2；附带初始部队
  const mirrored = w.standardDuel ? w.mode.rift && side === 'enemy' : ty < 48;
  const yard = w.addBuilding(side, 'yard', tx, ty);
  yard.buildAnim = yard.maxBuildAnim = 20; // 开局基地车 0.67s 展开仪式感
  w.addBuilding(side, 'power', tx + (mirrored ? -3 : 4), ty + (mirrored ? 1 : 0));
  w.addBuilding(side, 'refinery', tx, ty + (mirrored ? 4 : -3));
  w.addUnit(side, 'harvester', tx + (mirrored ? -1.5 : 4.5), ty + (mirrored ? 4.5 : -1.5));
  const tankType = w.sides[side].faction === 'player' ? 'cheetah' : 'tyrant';
  const direction = !w.standardDuel && mirrored ? -1 : 1;
  w.addUnit(side, tankType, tx + 1.5 + 5 * direction, ty + 1.5);
  w.addUnit(side, tankType, tx + 1.5 + 6 * direction, ty + 1.5 + 2 * direction);
  // 多人联机 / Agent 竞技公平补偿：3 辆猎豹 ($2,400 / 1,260 HP) 对等 2 辆暴君 ($2,200 / 1,240 HP)
  if (w.multiHuman && w.sides[side].faction === 'player') {
    w.addUnit(side, tankType, tx + 1.5 + 4 * direction, ty + 1.5 + 2 * direction);
  }
  w.addUnit(side, 'rifle', tx + 1.5 + 4 * direction, ty + 1.5 + 4 * direction);
  w.addUnit(side, 'rifle', tx + 1.5 + 6 * direction, ty + 1.5 + 4 * direction);
  return yard;
}
