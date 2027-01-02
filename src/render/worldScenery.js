// Red Alert L4 3D World Scenery, Bridges, Persistent Craters, Ore Depletion & Wildfires
// Modular subsystem operating on the RenderHost contract.

import * as THREE from '../../vendor/three.module.min.js';
import { T, UNITS, ECON } from '../config.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { FoliageActor, OreCrystalActor, PropActor } from './livingActors.js';
import { buildUrbanRoadOverlay } from './destructionSystem.js';
import { makeTree, makeTree2, makeGrassTuft, makeReeds, makeBush, makePebbles, makeShoreBoulder, makeDriftwood, makeBarrier, makeLightPost, makeRock, makeOre, makeCrate, makeBarrel, makeSandbags, makeMineDerrick, makeCanyonPylon, makeHedgehog, makeRuinedWall, makeUrbanRuinB, makeBurnedCar, makeSnowPine, makeWillow, makeWildflowers, makeLilyPad } from './models.js';
import { RiftScene } from './riftScene.js';
import { hash2 } from './biomePalettes.js';
import { applyWorldFog } from '../engine/render3d/worldFogShader.js';
import { optimizeStaticMeshes } from '../engine/render3d/meshOptimizer.js';
export {
  buildBridges,
  _getBridgePlankGeo,
  _clearBridgeDebris,
  _clearBridgePlanks,
  _spawnBridgeFloatingPlanks,
  syncBridges,
} from './bridgeScenery.js';

export function buildDeco(ren) {
  const w = ren.world;
  const heightAt = (x, z) => ren.terrainField ? ren.terrainField.heightAt(x, z) : 0;
  const trees = [], trees2 = [], rocks = [], urbanTowers = [], ores = [];
  ren.treeLookup = new Map();
  ren._hiddenTrees = new Set();
  ren.oreLookup = [];
  ren._oreSyncTick = -999;
  for (let ty = 0; ty < w.h; ty++)
    for (let tx = 0; tx < w.w; tx++) {
      const t = w.tiles[w.idx(tx, ty)];
      const seed = hash2(tx, ty, 31);
      const s2 = hash2(tx, ty, 57);
      if (t === T.TREE) {
        const x = tx + 0.25 + seed * 0.5, z = ty + 0.25 + s2 * 0.5;
        const bucket = seed > 0.46 ? trees2 : trees;
        bucket.push({ x, y: heightAt(x, z), z, sx: 0.85 + seed * 0.55, sy: 0.85 + s2 * 0.55, sz: 0.85 + seed * 0.55, ry: seed * 6.28, key: `${tx},${ty}` });
      } else if (t === T.ROCK && seed > (w.mapType === 'maze' ? 0.42 : w.mapType === 'urban' ? 0.20 : 0.50)) {
        // 立体山体已由高度场塑造，玄武峡谷点缀六棱柱玄武岩，废墟都市点缀残破混凝土断楼，雪原要塞点缀覆雪冰岩
        const x = tx + 0.22 + seed * 0.56, z = ty + 0.22 + s2 * 0.56;
        const isBasalt = w.mapType === 'maze';
        const isUrbanRuin = w.mapType === 'urban';
        const targetBucket = (isUrbanRuin && s2 > 0.48) ? urbanTowers : rocks;
        targetBucket.push({
          x, y: heightAt(x, z) - (isUrbanRuin ? 0.04 : isBasalt ? 0.10 : 0.14), z,
          sx: isUrbanRuin ? (1.02 + seed * 0.42) : (0.78 + seed * 0.72),
          sy: isUrbanRuin ? (1.05 + s2 * 1.15) : isBasalt ? (0.85 + s2 * 0.95) : (0.52 + s2 * 0.65),
          sz: isUrbanRuin ? (1.02 + hash2(tx, ty, 83) * 0.38) : (0.75 + hash2(tx, ty, 83) * 0.7),
          rx: (isBasalt || isUrbanRuin) ? 0 : (s2 - 0.5) * 0.35,
          ry: isUrbanRuin ? (Math.floor(seed * 4) * Math.PI * 0.5) : (seed * 6.28),
          rz: (isBasalt || isUrbanRuin) ? 0 : (hash2(tx, ty, 97) - 0.5) * 0.35,
        });
      } else if (t === T.ORE && seed > 0.36) {
        const x = tx + 0.25 + seed * 0.5, z = ty + 0.25 + s2 * 0.5;
        const sc = 0.72 + seed * 0.58;
        const idx = w.idx(tx, ty);
        ores.push({ x, y: heightAt(x, z), z, sx: sc, sy: sc, sz: sc, ry: seed * 6.28, idx, maxOre: Math.max(1, w.ore[idx] || ECON.orePerTile) });
      }
    }
  const dummy = new THREE.Object3D();
  const inst = (modelOrFn, list, fogOpts = null, trackKeys = false, castShadow = true) => {
    if (!list.length) return;
    const model = typeof modelOrFn === 'function' ? modelOrFn() : modelOrFn;
    // 保留树干与木质分枝独立（skipFirst=true 时不随风摆动），对其余树冠与静态装饰网格做 L2 顶点色合批
    if (fogOpts?.skipFirst) {
      let tagged = false;
      model.traverse(m => {
        if (!tagged && m.isMesh) {
          m.name = m.name ? `${m.name}_anim_trunk` : 'anim_trunk';
          tagged = true;
        }
      });
    }
    optimizeStaticMeshes(model);
    const meshes = [];
    model.traverse(m => { if (m.isMesh) meshes.push(m); });
    if (fogOpts?.skipFirst && meshes.length > 1) {
      const trunkIdx = meshes.findIndex(m => m.name?.includes('anim_trunk'));
      if (trunkIdx > 0) {
        const [trunk] = meshes.splice(trunkIdx, 1);
        meshes.unshift(trunk);
      }
    }
    const created = [];
    const locals = [];
    for (let mi = 0; mi < meshes.length; mi++) {
      const src = meshes[mi];
      const isStaticWood = fogOpts?.skipFirst && (mi === 0 || src.name?.includes('anim_trunk') || src.name?.includes('anim_branch'));
      let opts = fogOpts && !isStaticWood ? fogOpts.opts : undefined;
      if (opts?.wind && src.geometry) {
        // 合并网格将部件位置烘焙进顶点的 position.y：按实际几何底界自动校准 windBase，确保芦苇/灌木/树冠稳固扎根零漂移
        if (!src.geometry.boundingBox) src.geometry.computeBoundingBox();
        const minY = src.geometry.boundingBox?.min?.y;
        if (Number.isFinite(minY)) {
          opts = { ...opts, windBase: Math.max(opts.windBase ?? 0, minY) };
        }
      }
      if (ren.worldFog) applyWorldFog(src.material, ren.worldFog.uniforms, opts);
      const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
      im.castShadow = !!castShadow;
      im.receiveShadow = true;
      const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
      locals.push(local);
      list.forEach((p, i) => {
        dummy.position.set(p.x, p.y ?? 0, p.z);
        dummy.scale.set(p.sx ?? p.s ?? 1, p.sy ?? p.s ?? 1, p.sz ?? p.s ?? 1);
        dummy.rotation.set(p.rx ?? 0, p.ry ?? p.r ?? 0, p.rz ?? 0);
        dummy.updateMatrix();
        // 保留部件在模型内的相对位置
        im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
      });
      ren.scene.add(im);
      ren.terrainLayers.push(im);
      created.push(im);
    }
    if (trackKeys === true) {
      list.forEach((p, i) => {
        if (p.key) ren.treeLookup.set(p.key, { meshes: created, index: i });
        ren.livingActors?.register(new FoliageActor({
          x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
          meshes: created, locals, index: i, variant: 'tree', tileKey: p.key || null,
        }));
      });
    } else if (trackKeys === 'ore') {
      list.forEach((p, i) => {
        ren.oreLookup.push({
          idx: p.idx, maxOre: p.maxOre, meshes: created, locals, index: i,
          x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx, sy: p.sy, sz: p.sz, ry: p.ry ?? 0, lastTier: 4,
        });
        ren.livingActors?.register(new OreCrystalActor({
          x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? 1, sy: p.sy ?? 1, sz: p.sz ?? 1, ry: p.ry ?? 0,
          meshes: created, locals, index: i, tileIdx: p.idx,
        }));
      });
    } else if (trackKeys === 'willow' || trackKeys === 'snowPine' || trackKeys === 'bush' || trackKeys === 'reeds') {
      list.forEach((p, i) => {
        ren.livingActors?.register(new FoliageActor({
          x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
          meshes: created, locals, index: i, variant: trackKeys,
        }));
      });
    } else if (trackKeys === 'lamp' || trackKeys === 'barrel' || trackKeys === 'crate' || trackKeys === 'pylon') {
      list.forEach((p, i) => {
        ren.livingActors?.register(new PropActor({
          x: p.x, y: p.y ?? 0, z: p.z, sx: p.sx ?? p.s ?? 1, sy: p.sy ?? p.s ?? 1, sz: p.sz ?? p.s ?? 1, ry: p.ry ?? p.r ?? 0,
          meshes: created, locals, index: i, propKind: trackKeys,
        }));
      });
    }
  };
  const mapType = w.mapType || 'standard';
  const treeWind = ren.lowfx ? null : { skipFirst: true, opts: { wind: 0.024, windBase: -0.16 } };
  inst(() => makeTree(mapType), trees, treeWind, true);
  inst(() => makeTree2(mapType), trees2, treeWind, true);
  inst(() => makeRock(mapType), rocks);
  inst(() => makeUrbanRuinB(), urbanTowers);
  inst(() => makeOre(), ores, null, 'ore');
  // 战场道具：弹药箱/油桶/沙袋 + 水岸芦苇香蒲/垂柳/荷叶睡莲/野花草甸/林缘灌木/碎砾石/雪山寒松 + 桥头与前哨战术防线（纯装饰，不占格）
  const props = [[], [], []];
  const reeds = [], bushes = [], pebbles = [], shoreBoulders = [], driftwood = [], barriers = [], lamps = [];
  const willows = [], wildflowers = [], lilyPads = [], snowPines = [];
  const onBridge = (x, z) => w.bridges?.some(br => Math.abs(x - br.x) < br.width * 0.65 && z >= 39 && z <= 57);
  for (let ty = 2; ty < w.h - 2; ty++)
    for (let tx = 2; tx < w.w - 2; tx++) {
      const idx = w.idx(tx, ty);
      const curTile = w.tiles[idx];
      const seed = hash2(tx, ty, 99);
      const s2 = hash2(tx, ty, 193);
      const cx = tx + 0.24 + seed * 0.52, cz = ty + 0.24 + s2 * 0.52;
      const onBr = onBridge(cx, cz);

      // 平静浅水湾点缀翠绿浮萍与淡粉睡莲（严格避开桥区）
      if (curTile === T.WATER && !onBr && mapType !== 'maze' && mapType !== 'arctic' && seed > 0.90) {
        let nearBank = false;
        for (let dy = -1; dy <= 1 && !nearBank; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (w.tileAt(tx + dx, ty + dy) !== T.WATER) { nearBank = true; break; }
        }
        if (nearBank) lilyPads.push({ x: cx, y: -0.205, z: cz, sx: 0.95 + s2 * 0.45, sy: 1, sz: 0.95 + s2 * 0.45, ry: seed * 6.28 });
        continue;
      }
      // 高海拔岩石山脊点缀积雪寒松（仅河谷与矿区高坡）
      if (curTile === T.ROCK && (mapType === 'river' || mapType === 'standard' || mapType === 'arctic') && seed > (mapType === 'arctic' ? 0.55 : 0.72)) {
        const rh = heightAt(cx, cz);
        if (rh > 0.85) snowPines.push({ x: cx, y: rh - 0.08, z: cz, sx: 0.95 + s2 * 0.5, sy: 1.0 + seed * 0.55, sz: 0.95 + s2 * 0.5, ry: seed * 6.28 });
        continue;
      }
      if (curTile !== T.GRASS || w.bgrid[idx] !== -1) continue;
      if (w.rift?.sites.some(p => Math.hypot(p.x - tx, p.y - ty) < 5.5)) continue;
      let nearWater = false, nearRock = false, nearTree = false, nearOre = false;
      let wdx = 0, wdz = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nt = w.tileAt(tx + dx, ty + dy);
          if (nt === T.WATER) { nearWater = true; wdx += dx; wdz += dy; }
          else if (nt === T.ROCK) nearRock = true;
          else if (nt === T.TREE) nearTree = true;
          else if (nt === T.ORE) nearOre = true;
        }
      }
      const wLen = Math.hypot(wdx, wdz) || 1;
      wdx /= wLen; wdz /= wLen;

      // 水岸芦苇香蒲（推近至真实湿沙滩水边，成簇错落分布）、湿润河滩卵石巨石、风化浮木与翠绿垂柳
      if (nearWater && !onBr) {
        const shoreX = tx + 0.5 + wdx * (0.34 + (seed - 0.5) * 0.28) + (s2 - 0.5) * 0.34;
        const shoreZ = ty + 0.5 + wdz * (0.34 + (seed - 0.5) * 0.28) + (seed - 0.5) * 0.34;
        if (mapType !== 'arctic' && seed > 0.36) {
          const sc = 0.78 + s2 * 0.58;
          reeds.push({ x: shoreX, y: heightAt(shoreX, shoreZ) - 0.02, z: shoreZ, sx: sc, sy: sc * (0.88 + seed * 0.38), sz: sc, ry: seed * 6.28 });
        }
        // 半浸浅水的自然河滩卵石群（打碎笔直水际线）
        if (s2 > 0.54) {
          const bx = tx + 0.5 + wdx * (0.48 + seed * 0.26) + (s2 - 0.5) * 0.38;
          const bz = ty + 0.5 + wdz * (0.48 + seed * 0.26) + (seed - 0.5) * 0.38;
          const bsc = 0.75 + seed * 0.78;
          shoreBoulders.push({ x: bx, y: heightAt(bx, bz) - 0.04, z: bz, sx: bsc, sy: bsc * (0.72 + s2 * 0.36), sz: bsc, ry: (seed * 11 + s2 * 7) % 6.28 });
        }
        // 偶发搁浅沙岸的风化浮木
        if (mapType !== 'maze' && mapType !== 'arctic' && seed > 0.87 && s2 < 0.45) {
          const dx2 = tx + 0.5 + wdx * 0.36, dz2 = ty + 0.5 + wdz * 0.36;
          driftwood.push({ x: dx2, y: heightAt(dx2, dz2) - 0.01, z: dz2, sx: 0.85 + s2 * 0.6, sy: 0.9, sz: 0.85 + s2 * 0.6, ry: Math.atan2(wdz, wdx) + (seed - 0.5) * 1.1 });
        }
        // 湿沙滩近水碎砾石（顺着河滩铺展而非退回草坪深处）
        if (s2 > 0.36) {
          const px = tx + 0.5 + wdx * (0.18 + seed * 0.32) + (s2 - 0.5) * 0.42;
          const pz = ty + 0.5 + wdz * (0.18 + seed * 0.32) + (seed - 0.5) * 0.42;
          const psc = 0.82 + seed * 0.75;
          pebbles.push({ x: px, y: heightAt(px, pz) - 0.01, z: pz, sx: psc, sy: psc * 0.8, sz: psc, ry: seed * 6.28 });
        }
      }
      if (nearWater && !onBr && mapType !== 'maze' && mapType !== 'arctic' && seed > 0.88 && s2 > 0.45) {
        const sc = 1.02 + seed * 0.48;
        willows.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: s2 * 6.28 });
      }
      if (nearWater && !onBr && mapType === 'arctic' && seed > 0.86 && s2 > 0.42) {
        const sc = 0.96 + seed * 0.44;
        snowPines.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc * 1.08, sz: sc, ry: s2 * 6.28 });
      }
      // 阳光草甸与河岸野花丛（非火山/雪原/废墟都市图，点缀缤纷微光花朵，赏心悦目）
      if (!onBr && mapType !== 'maze' && mapType !== 'arctic' && mapType !== 'urban' && !nearOre && ((nearWater && s2 > 0.72) || (nearTree && s2 > 0.82) || s2 > 0.972)) {
        const sc = 0.85 + seed * 0.55;
        wildflowers.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: seed * 6.28 });
      }
      // 林缘/岩麓低矮灌木丛
      if (!onBr && ((nearTree && seed > 0.68) || (nearRock && seed > 0.78) || (!nearWater && seed > 0.986))) {
        const sc = 0.72 + s2 * 0.58;
        bushes.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: s2 * 6.28 });
      }
      // 岩麓/矿床边缘碎砾石
      if (!onBr && !nearWater && ((nearRock && s2 > 0.62) || (nearOre && s2 > 0.68))) {
        const sc = 0.75 + seed * 0.65;
        pebbles.push({ x: cx, y: heightAt(cx, cz), z: cz, sx: sc, sy: sc, sz: sc, ry: seed * 6.28 });
      }

      if (tx < 26 && ty > 70) continue;   // 玩家出生区留白
      if (tx > 70 && ty < 26) continue;   // 敌方出生区留白
      if (onBr) continue;
      if (seed > 0.99 && seed <= 0.994) {
        const x = tx + 0.3 + seed * 0.4, z = ty + 0.3 + ((seed * 53) % 1) * 0.4;
        props[0].push({ x, y: heightAt(x, z), z, s: 1, ry: seed * 6.28 });
      } else if (seed > 0.994 && seed <= 0.997) {
        const x = tx + 0.35 + (seed * 7 % 1) * 0.3, z = ty + 0.35 + ((seed * 71) % 1) * 0.3;
        props[1].push({ x, y: heightAt(x, z), z, s: 1, ry: seed * 6.28 });
      } else if (seed > 0.985 && seed <= 0.99) {
        const x = tx + 0.5, z = ty + 0.5;
        props[2].push({ x, y: heightAt(x, z), z, s: 1, ry: (seed * 100) % 6.28 });
      }
    }

  // 河谷桥头军事哨卡情景化微景（防撞护墩 + 探照灯柱 + 沙袋/木箱/油桶，紧贴桥肩外侧不阻挡通行）
  if (w.bridges) {
    for (const br of w.bridges) {
      for (const bz of [40.1, 55.9]) {
        const dirSign = bz < 48 ? -1 : 1;
        for (const sideSign of [-1, 1]) {
          const px = br.x + sideSign * (br.width * 0.5 + 0.75);
          const pz = bz + dirSign * 0.35;
          if (!w.inBounds(Math.floor(px), Math.floor(pz))) continue;
          const py = heightAt(px, pz);
          barriers.push({ x: px, y: py, z: pz, s: 1.0, ry: sideSign * 0.38 });
          lamps.push({ x: px + sideSign * 0.45, y: py, z: pz - dirSign * 0.4, s: 0.95, ry: sideSign > 0 ? Math.PI : 0 });
          if (sideSign < 0) props[2].push({ x: px - 0.55, y: py, z: pz + dirSign * 0.55, s: 1.05, ry: 0.22 });
          else {
            props[0].push({ x: px + 0.52, y: py, z: pz + dirSign * 0.48, s: 0.95, ry: 0.4 });
            props[1].push({ x: px + 0.85, y: py, z: pz + dirSign * 0.25, s: 1.0, ry: 1.1 });
          }
        }
      }
    }
  }

  // 初始建造厂与中立补给站外围工业道具（探照灯柱 + 防撞墩 + 补给箱，营造真实军营秩序感）
  for (const b of w.entities.values()) {
    if (b.kind !== 'building' || (b.type !== 'yard' && b.type !== 'outpost')) continue;
    const rX = b.w * 0.5 + 0.85, rZ = b.h * 0.5 + 0.85;
    const spots = [
      [b.x - rX, b.y - rZ, 0.75],
      [b.x + rX, b.y + rZ, -2.35],
    ];
    for (const [lx, lz, rot] of spots) {
      const tx = Math.floor(lx), ty = Math.floor(lz);
      if (!w.inBounds(tx, ty) || w.tiles[w.idx(tx, ty)] !== T.GRASS || w.bgrid[w.idx(tx, ty)] !== -1) continue;
      const py = heightAt(lx, lz);
      lamps.push({ x: lx, y: py, z: lz, s: 0.92, ry: rot });
      barriers.push({ x: lx + (lx < b.x ? 0.55 : -0.55), y: py, z: lz, s: 0.88, ry: 0 });
    }
  }

  // 四图专属标志性 3D 地标布置（严选空地且避开通行主路与建筑占位）
  const derricks = [], pylons = [], hedgehogs = [], ruins = [], burnedCars = [];
  const freeSpot = (x, z) => {
    const tx = Math.floor(x), ty = Math.floor(z);
    return w.inBounds(tx, ty) && w.tiles[w.idx(tx, ty)] === T.GRASS && w.bgrid[w.idx(tx, ty)] === -1
      && !onBridge(x, z) && !w.rift?.sites.some(p => Math.hypot(p.x - x, p.y - z) < 6.5);
  };
  const outposts = [...w.entities.values()].filter(b => b.kind === 'building' && b.type === 'outpost');
  if (mapType === 'standard') {
    // 工业矿区：中立补给站旁布置采矿井架与储油罐工业地标
    for (const o of outposts) {
      const dx = o.x < 48 ? -2.2 : 2.2, dz = o.y < 48 ? -1.8 : 1.8;
      if (freeSpot(o.x + dx, o.y + dz)) {
        derricks.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.32, ry: o.x < 48 ? 0.3 : Math.PI + 0.3 });
      }
    }
    for (const [mx, mz, ry] of [[24.5, 62.5, 0.5], [71.5, 33.5, 3.6]]) {
      if (freeSpot(mx, mz)) derricks.push({ x: mx, y: heightAt(mx, mz), z: mz, s: 1.22, ry });
    }
  } else if (mapType === 'maze') {
    // 玄武峡谷：补给站与峡谷隘口布设黑曜石赤核警示灯塔
    for (const o of outposts) {
      for (const [dx, dz] of [[-2.0, -2.0], [2.0, 2.0]]) {
        if (freeSpot(o.x + dx, o.y + dz)) {
          pylons.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.15, ry: dx > 0 ? 0.6 : 2.4 });
        }
      }
    }
    for (const [px, pz] of [[44.5, 48.5], [51.5, 48.5], [30.5, 55.5], [65.5, 40.5]]) {
      if (freeSpot(px, pz)) pylons.push({ x: px, y: heightAt(px, pz), z: pz, s: 1.12, ry: 0.4 });
    }
  } else if (mapType === 'plains' && !w.rift) {
    // 战火草原：中央十字路口四周布置反坦克拒马、战壕沙袋与炮毁断壁残垣
    const ringSpots = [
      [43.2, 43.2, 0.78], [52.8, 43.2, -0.78], [43.2, 52.8, -0.78], [52.8, 52.8, 0.78],
    ];
    for (const [rx, rz, rot] of ringSpots) {
      if (freeSpot(rx, rz)) ruins.push({ x: rx, y: heightAt(rx, rz), z: rz, s: 1.25, ry: rot });
      if (freeSpot(rx + (rx < 48 ? -1.1 : 1.1), rz)) {
        hedgehogs.push({ x: rx + (rx < 48 ? -1.1 : 1.1), y: heightAt(rx, rz), z: rz, s: 1.15, ry: rot + 0.3 });
      }
      if (freeSpot(rx, rz + (rz < 48 ? -1.1 : 1.1))) {
        props[2].push({ x: rx, y: heightAt(rx, rz), z: rz + (rz < 48 ? -1.1 : 1.1), s: 1.1, ry: rot });
      }
    }
    for (const o of outposts) {
      for (const [dx, dz] of [[-2.1, 1.5], [2.1, -1.5]]) {
        if (freeSpot(o.x + dx, o.y + dz)) {
          hedgehogs.push({ x: o.x + dx, y: heightAt(o.x + dx, o.y + dz), z: o.y + dz, s: 1.1, ry: dx * 0.5 });
        }
      }
    }
    // 战火草原中场点缀数枚冷却后的历史弹坑遗痕（呼应「战火草原」叙事）
    for (const [cx, cz, cr] of [[45.4, 46.2, 2.2], [50.8, 49.6, 2.4], [47.2, 51.4, 1.8], [51.6, 44.8, 1.9]]) {
      if (freeSpot(cx, cz)) ren.spawnScorch(cx, cz, cr, false);
    }
  } else if (mapType === 'urban') {
    const roadOverlay = buildUrbanRoadOverlay(w, heightAt, ren.worldFog?.uniforms);
    if (roadOverlay) {
      ren.scene.add(roadOverlay);
      ren.terrainLayers.push(roadOverlay);
    }
    // 废墟都市：沿主干大道密布街灯、断壁残垣、混凝土路障与反坦克拒马
    for (const pos of [26, 36, 43, 53, 60, 70]) {
      for (const [lx, lz] of [[pos, 45.2], [pos, 50.8], [45.2, pos], [50.8, pos]]) {
        if (freeSpot(lx, lz)) lamps.push({ x: lx, y: heightAt(lx, lz), z: lz, s: 1.05, ry: 0 });
      }
    }
    for (const [rx, rz, rot] of [
      [43.4, 43.4, 0.0], [52.6, 43.4, 1.57], [43.4, 52.6, -1.57], [52.6, 52.6, 3.14],
      [33.5, 44.5, 0.0], [62.5, 51.5, 3.14], [44.5, 33.5, 1.57], [51.5, 62.5, -1.57],
    ]) {
      if (freeSpot(rx, rz)) ruins.push({ x: rx, y: heightAt(rx, rz), z: rz, s: 1.32, ry: rot });
      if (freeSpot(rx + 1.1, rz)) barriers.push({ x: rx + 1.1, y: heightAt(rx + 1.1, rz), z: rz, s: 0.96, ry: rot });
      if (freeSpot(rx - 1.1, rz + 0.8)) hedgehogs.push({ x: rx - 1.1, y: heightAt(rx - 1.1, rz + 0.8), z: rz + 0.8, s: 1.08, ry: rot + 0.4 });
    }
    for (const [cx, cz, cr] of [[46.0, 48.2, 2.0], [50.2, 46.8, 1.9], [36.5, 48.0, 1.7], [59.5, 48.0, 1.7]]) {
      if (freeSpot(cx, cz)) ren.spawnScorch(cx, cz, cr, false);
    }
    // 沿废墟都市主干道路肩停放的烧毁民用残车（纯装饰，不阻挡通行）
    for (const [vx, vz, vrot] of [
      [37.6, 45.6, 0.22], [58.4, 50.4, 3.35], [45.6, 37.8, 1.72], [50.4, 58.2, -1.42],
      [31.8, 38.6, 1.52], [64.2, 57.4, -1.65], [39.0, 64.4, 0.14], [57.0, 31.6, 3.05],
    ]) {
      if (freeSpot(vx, vz)) burnedCars.push({ x: vx, y: heightAt(vx, vz), z: vz, s: 1.25, ry: vrot });
    }
  } else if (mapType === 'arctic') {
    // 雪原要塞：高地哨所警示灯塔、冰湖岸防拒马与防风路障
    for (const [px, pz] of [[31.5, 30.5], [35.5, 30.5], [59.5, 64.5], [63.5, 64.5]]) {
      if (freeSpot(px, pz)) pylons.push({ x: px, y: heightAt(px, pz), z: pz, s: 1.12, ry: 0.5 });
    }
    for (const [hx, hz, rot] of [[39.2, 48.0, 0.2], [56.8, 48.0, 3.3], [48.0, 39.2, 1.7], [48.0, 56.8, -1.4]]) {
      if (freeSpot(hx, hz)) hedgehogs.push({ x: hx, y: heightAt(hx, hz), z: hz, s: 1.15, ry: rot });
      if (freeSpot(hx + 1.0, hz + 0.6)) barriers.push({ x: hx + 1.0, y: heightAt(hx + 1.0, hz + 0.6), z: hz + 0.6, s: 0.92, ry: rot });
    }
  }

  inst(() => makeCrate(), props[0], null, 'crate', !ren.lowfx);
  inst(() => makeBarrel(), props[1], null, 'barrel', !ren.lowfx);
  inst(() => makeSandbags(), props[2], null, false, !ren.lowfx);
  inst(() => makeBarrier(), barriers, null, false, !ren.lowfx);
  inst(() => makeLightPost(), lamps, null, 'lamp');
  inst(() => makeMineDerrick(), derricks);
  inst(() => makeCanyonPylon(), pylons, null, 'pylon');
  inst(() => makeHedgehog(), hedgehogs);
  inst(() => makeRuinedWall(), ruins);
  inst(() => makeBurnedCar(), burnedCars);
  inst(() => makeReeds(), reeds, ren.lowfx ? null : { skipFirst: false, opts: { wind: 0.055, windBase: -0.20 } }, 'reeds', false);
  inst(() => makeBush(mapType), bushes, ren.lowfx ? null : { skipFirst: false, opts: { wind: 0.022, windBase: -0.08 } }, 'bush', false);
  inst(() => makeSnowPine(), snowPines, treeWind, 'snowPine');
  inst(() => makeWillow(), willows, treeWind, 'willow');
  inst(() => makeWildflowers(), wildflowers, ren.lowfx ? null : { skipFirst: false, opts: { wind: 0.036, windBase: -0.08 } }, false, false);
  inst(() => makeLilyPad(), lilyPads, null, false, false);
  inst(() => makeShoreBoulder(), shoreBoulders, null, false, false);
  inst(() => makeDriftwood(), driftwood, null, false, false);
  if (pebbles.length) {
    const pebModel = makePebbles();
    const pMeshes = [];
    pebModel.traverse(m => { if (m.isMesh) pMeshes.push(m); });
    for (const src of pMeshes) {
      if (ren.worldFog) applyWorldFog(src.material, ren.worldFog.uniforms);
      const im = new THREE.InstancedMesh(src.geometry, src.material, pebbles.length);
      im.castShadow = false;
      im.receiveShadow = true;
      pebbles.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.rotation.set(0, p.ry, 0);
        dummy.updateMatrix();
        const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
        im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
      });
      ren.scene.add(im);
      ren.terrainLayers.push(im);
    }
  }
  // 3D 植被草簇点缀树缘、岩麓与水岸边缘（单次 InstancedMesh，零 draw-call 负担）
  const tufts = [];
  for (let ty = 1; ty < w.h - 1; ty++) {
    for (let tx = 1; tx < w.w - 1; tx++) {
      if (w.tiles[w.idx(tx, ty)] !== T.GRASS) continue;
      if (w.rift?.sites.some(p => Math.hypot(p.x - tx, p.y - ty) < 7)) continue;
      let nearNature = false;
      for (let dy = -1; dy <= 1 && !nearNature; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nt = w.tileAt(tx + dx, ty + dy);
          if (nt === T.TREE || nt === T.ROCK || nt === T.WATER) { nearNature = true; break; }
        }
      }
      const seed = hash2(tx, ty, 137);
      if ((nearNature && seed > 0.66) || (!nearNature && seed > 0.968)) {
        const x = tx + 0.18 + hash2(tx, ty, 149) * 0.64;
        const z = ty + 0.18 + hash2(tx, ty, 163) * 0.64;
        const sc = 0.72 + seed * 0.65;
        tufts.push({ x, y: heightAt(x, z), z, sx: sc, sy: sc * (0.85 + hash2(tx, ty, 179) * 0.45), sz: sc, ry: seed * 6.28 });
      }
    }
  }
  if (tufts.length) {
    const tuftModel = makeGrassTuft(mapType);
    const tMeshes = [];
    tuftModel.traverse(m => { if (m.isMesh) tMeshes.push(m); });
    for (const src of tMeshes) {
      if (ren.worldFog) applyWorldFog(src.material, ren.worldFog.uniforms, ren.lowfx ? undefined : { wind: 0.048, windBase: -0.11 });
      const im = new THREE.InstancedMesh(src.geometry, src.material, tufts.length);
      im.castShadow = false;
      im.receiveShadow = false;
      tufts.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.rotation.set(0, p.ry, 0);
        dummy.updateMatrix();
        const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
        im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
      });
      ren.scene.add(im);
      ren.terrainLayers.push(im);
    }
  }
  if (w.mapType === 'river') ren.buildBridges(w);
  ren.arena = w.rift
    ? new RiftScene(w, ren.worldFog?.uniforms, (x, z) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, z)) : 0))
    : null;
  if (ren.arena) {
    ren.scene.add(ren.arena.group);
    ren.terrainLayers.push(ren.arena.group);
  }
}

// ---------- 真 3D 全息建筑放置幽灵 + 防御塔/修理厂实时射程环 ----------

export function _getCraterTex(ren) {
  if (ren._craterTex) return ren._craterTex;
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(14, 11, 9, 0.96)');
  g.addColorStop(0.42, 'rgba(26, 20, 16, 0.88)');
  g.addColorStop(0.68, 'rgba(64, 52, 40, 0.72)');
  g.addColorStop(0.84, 'rgba(92, 76, 58, 0.42)');
  g.addColorStop(1.0, 'rgba(40, 32, 24, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  // 放射状冲击沟纹与泥土碎斑
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.11;
    c.strokeStyle = i % 2 === 0 ? 'rgba(10, 8, 6, 0.42)' : 'rgba(128, 108, 84, 0.28)';
    c.lineWidth = 1.6 + (i % 3) * 0.8;
    c.beginPath();
    c.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
    c.lineTo(64 + Math.cos(a) * (46 + (i % 4) * 4), 64 + Math.sin(a) * (46 + (i % 4) * 4));
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  ren._craterTex = tex;
  return tex;
}

export function syncPersistentCraters(ren, w) {
  const list = w?.craters;
  if (!list?.length) {
    if (ren.craterMeshPool) for (const item of ren.craterMeshPool) item.g.visible = false;
    return;
  }
  ren.craterMeshPool ??= [];
  if (!ren._craterPitGeo) {
    ren._craterPitGeo = new THREE.CircleGeometry(1.08, 22);
    ren._craterPitGeo.userData.shared = true;
  }
  if (!ren._craterBermGeo) {
    // 有机不规则碎土弹坑埂：确定性多频谐波扰动半径与高度，告别机械光滑圆环
    const geo = new THREE.TorusGeometry(0.76, 0.14, 6, 28);
    const pos = geo.attributes.position;
    for (let vi = 0; vi < pos.count; vi++) {
      const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
      const a = Math.atan2(vy, vx);
      const jag = 1 + 0.14 * Math.sin(a * 3 + 0.6) + 0.09 * Math.cos(a * 5 - 0.4) + 0.06 * Math.sin(a * 7 + 1.1);
      const hJag = 0.72 + 0.34 * Math.sin(a * 4 + 0.9) + 0.22 * Math.cos(a * 6);
      pos.setXYZ(vi, vx * jag, vy * jag, vz * Math.max(0.25, hJag));
    }
    geo.computeVertexNormals();
    geo.userData.shared = true;
    ren._craterBermGeo = geo;
  }
  if (!ren._craterEmberGeo) {
    ren._craterEmberGeo = new THREE.CircleGeometry(0.46, 18);
    ren._craterEmberGeo.userData.shared = true;
  }
  const tex = ren._getCraterTex();
  const fullVis = hasFullVision(w);
  const tick = w.tickCount || 0;
  const pulse = 0.65 + 0.35 * Math.sin(ren.animTime * 4.8);
  let used = 0;
  for (let i = 0; i < list.length; i++) {
    const cr = list[i];
    if (!fullVis) {
      const tx = Math.floor(cr.x), ty = Math.floor(cr.y);
      if (!w.inBounds(tx, ty) || w.fog[w.idx(tx, ty)] === 0) continue;
    }
    let item = ren.craterMeshPool[used];
    if (!item) {
      const g = new THREE.Group();
      const pitMat = new THREE.MeshBasicMaterial({
        ...(tex ? { map: tex } : { color: 0x1c1510 }),
        transparent: true, opacity: 0.90, depthWrite: false,
      });
      const pit = new THREE.Mesh(ren._craterPitGeo, pitMat);
      pit.rotation.x = -Math.PI / 2;
      pit.position.y = 0.024;
      pit.renderOrder = 3;
      const bermMat = new THREE.MeshStandardMaterial({
        color: 0x3f3328, roughness: 0.98, metalness: 0.02,
      });
      const berm = new THREE.Mesh(ren._craterBermGeo, bermMat);
      berm.rotation.x = Math.PI / 2;
      berm.scale.set(1, 1, 0.36);
      berm.position.y = 0.012;
      berm.receiveShadow = true;
      berm.renderOrder = 3;
      const emberMat = new THREE.MeshBasicMaterial({
        color: 0xff6218, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const ember = new THREE.Mesh(ren._craterEmberGeo, emberMat);
      ember.rotation.x = -Math.PI / 2;
      ember.position.y = 0.036;
      ember.renderOrder = 4;
      g.add(pit, berm, ember);
      ren.scene.add(g);
      item = { g, pit, berm, ember };
      ren.craterMeshPool.push(item);
    }
    const gy = ren.terrainField ? Math.max(0, ren.terrainField.heightAt(cr.x, cr.y)) : 0;
    const age = Math.max(0, tick - (cr.createdAt ?? -9999));
    const hot = age < 450 ? (1 - age / 450) : 0;
    item.g.visible = true;
    item.g.position.set(cr.x, gy, cr.y);
    item.g.rotation.y = ((cr.x * 13.7 + cr.y * 7.3) % 6.283);
    item.g.scale.set(cr.r, Math.min(1.35, 0.72 + cr.r * 0.25), cr.r);
    item.ember.visible = hot > 0.03;
    if (item.ember.visible) item.ember.material.opacity = hot * 0.56 * pulse;
    used++;
  }
  for (let i = used; i < ren.craterMeshPool.length; i++) ren.craterMeshPool[i].g.visible = false;
}

// V83 英雄连风格 3D 弹坑掩体战术环（仅选中地面步兵且非高空总览时点亮，严守战争迷雾，零泄漏复用池）

export function _disposeWildfire(ren, g) {
  if (!g) return;
  ren.scene.remove(g);
  g.traverse(m => {
    if (!m.isMesh) return;
    m.geometry?.dispose();
    if (m.material && !m.material.userData?.shared) m.material.dispose();
  });
}

// PR #41 3D 矿晶开采实时缩减与枯竭移除（按剩余矿量 5 阶动态缩放，采空彻底清场不再残留满晶）
export function syncOreDepletion(ren, force = false) {
  const w = ren.world;
  if (!ren.oreLookup?.length || !w?.ore) return;
  if (!force && w.tickCount - (ren._oreSyncTick ?? -999) < 12 && ren._oreTerrainVer === w.terrainVersion) return;
  ren._oreSyncTick = w.tickCount;
  ren._oreTerrainVer = w.terrainVersion;
  const SCALE_BY_TIER = [0, 0.42, 0.66, 0.85, 1.0];
  const dummy = ren._oreDummy ??= new THREE.Object3D();
  const zero = ren._oreZero ??= new THREE.Matrix4().makeScale(0, 0, 0);
  const dirtyMeshes = new Set();
  for (const rec of ren.oreLookup) {
    const rem = w.tiles[rec.idx] === T.ORE ? (w.ore[rec.idx] || 0) : 0;
    const frac = Math.max(0, Math.min(1, rem / rec.maxOre));
    const tier = rem <= 0 ? 0 : frac <= 0.30 ? 1 : frac <= 0.60 ? 2 : frac <= 0.85 ? 3 : 4;
    if (tier === rec.lastTier) continue;
    rec.lastTier = tier;
    if (tier === 0) {
      for (let mi = 0; mi < rec.meshes.length; mi++) {
        rec.meshes[mi].setMatrixAt(rec.index, zero);
        dirtyMeshes.add(rec.meshes[mi]);
      }
    } else {
      const k = SCALE_BY_TIER[tier];
      dummy.position.set(rec.x, rec.y, rec.z);
      dummy.scale.set(rec.sx * (0.7 + 0.3 * k), rec.sy * k, rec.sz * (0.7 + 0.3 * k));
      dummy.rotation.set(0, rec.ry, 0);
      dummy.updateMatrix();
      for (let mi = 0; mi < rec.meshes.length; mi++) {
        rec.meshes[mi].setMatrixAt(rec.index, dummy.matrix.clone().multiply(rec.locals[mi]));
        dirtyMeshes.add(rec.meshes[mi]);
      }
    }
  }
  for (const im of dirtyMeshes) im.instanceMatrix.needsUpdate = true;
}

// PR #28 深度战场物理环境表现：真实焦黑树桩/倒伏焦木 + 有机尖焰林火与动态火光 + 实车克隆烧焦坦克残骸
export function syncWildfiresAndWrecks(ren) {
  const w = ren.world;
  // V197: 渲染层严禁反向改写模拟层 w.weather，所有天象均由模拟层确定性驱动，确保直播/回放/联机锁步零分叉
  const groundAt = (x, y) => (ren.terrainField ? Math.max(0, ren.terrainField.heightAt(x, y)) : 0);

  // 1) 已烧毁的林格：抹除原树 InstancedMesh + 生成 3D 焦黑劈裂树桩、倒伏焦木、碳化灰烬与微红余火！
  ren.stumpMeshes ??= new Map();
  if (w.burnedTrees?.size && ren.treeLookup) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const key of w.burnedTrees) {
      if (ren._hiddenTrees?.has(key)) continue;
      ren._hiddenTrees?.add(key);
      const rec = ren.treeLookup.get(key);
      if (rec) {
        for (const im of rec.meshes) {
          im.setMatrixAt(rec.index, zero);
          im.instanceMatrix.needsUpdate = true;
        }
      }
      const [tx, ty] = key.split(',').map(Number);
      const cx = tx + 0.5, cz = ty + 0.5;
      const gy = groundAt(cx, cz);
      ren.spawnScorch(cx, cz, 1.4, true);
      if (!ren.stumpMeshes.has(key)) {
        const sg = new THREE.Group();
        const charWood = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.96, metalness: 0.08 });
        const ashMat = new THREE.MeshStandardMaterial({ color: 0x2c2724, roughness: 0.98, metalness: 0.04 });
        const coalMat = new THREE.MeshBasicMaterial({ color: 0xff5a18, transparent: true, opacity: 0.78 });
        const hSeed = ((tx * 37 + ty * 91) & 255) / 255;
        // 焦黑断桩（锥台 + 倾斜锯齿断茬）
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 0.34 + hSeed * 0.14, 7), charWood);
        stump.position.set((hSeed - 0.5) * 0.25, 0.16, (0.5 - hSeed) * 0.22);
        stump.rotation.set(0.08, hSeed * 6.28, -0.10);
        stump.castShadow = true;
        // 倒伏焦黑树干（横卧焦土边缘，履带可直接碾压通过）
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.105, 0.92, 6), charWood);
        log.rotation.z = Math.PI / 2 - 0.04;
        log.rotation.y = hSeed * Math.PI * 2;
        log.position.set(Math.cos(hSeed * 6) * 0.28, 0.08, Math.sin(hSeed * 6) * 0.28);
        log.castShadow = true;
        // 焦炭灰堆与微光余烬碳块
        const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.05, 8), ashMat);
        ash.position.y = 0.02;
        sg.add(stump, log, ash);
        for (let k = 0; k < 3; k++) {
          const coal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.06), coalMat);
          const ang = k * 2.1 + hSeed * 4;
          coal.position.set(Math.cos(ang) * 0.22, 0.045, Math.sin(ang) * 0.22);
          coal.rotation.y = ang;
          sg.add(coal);
        }
        sg.position.set(cx, gy, cz);
        ren.scene.add(sg);
        ren.stumpMeshes.set(key, sg);
      }
    }
  }

  // 2) 活跃森林山火：实时 GPU GLSL 湍流跃动火舌着色器（零静态贴片硬边）+ 统一风场偏斜 + 动态暖光照明与浓烟火星
  ren.wildfireMeshes ??= new Map();
  const wind = ren.scenic?.getWind?.(ren.animTime) || { x: 0.55, z: 0.16, strength: 0.8 };
  if (!ren._wildfireMat) {
    ren._wildfireMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: 0.35 },
      },
      vertexShader: /* glsl */`
        uniform float uTime;
        uniform float uWind;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vPhase = fract(sin(dot(wp.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
          vec3 pos = position;
          // 随风与热气流柔顺摆动火舌梢端
          float bend = pow(uv.y, 1.65);
          pos.x += (uWind * 0.42 + sin(uTime * 5.8 + uv.y * 4.2 + vPhase) * 0.14) * bend;
          pos.z += cos(uTime * 4.7 + uv.y * 3.6 + vPhase) * 0.08 * bend;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec2 vUv;
        varying float vPhase;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
          return vnoise(p) * 0.56 + vnoise(p * 2.13 + vec2(1.7, 3.1)) * 0.30 + vnoise(p * 4.41 + vec2(5.2, 1.3)) * 0.14;
        }
        void main() {
          vec2 uv = vUv;
          // 向上持续升腾滚涌的双频湍流火焰场
          float n1 = fbm(vec2(uv.x * 3.8 + vPhase, uv.y * 2.6 - uTime * 2.65));
          float n2 = fbm(vec2(uv.x * 7.2 - vPhase * 0.7, uv.y * 5.1 - uTime * 4.1));
          float turb = n1 * 0.65 + n2 * 0.35;
          float cx = abs(uv.x - 0.5) * 2.0;
          // 底部宽润、顶部随湍流撕裂成多股尖锐火舌
          float widthEnv = mix(0.92, 0.12, pow(uv.y, 0.85));
          float shape = 1.0 - smoothstep(widthEnv * 0.25, widthEnv, cx + (turb - 0.52) * (0.58 + uv.y * 0.65));
          float baseFade = smoothstep(0.0, 0.15, uv.y);
          float topFade = 1.0 - smoothstep(0.45, 0.98, uv.y + (0.5 - turb) * 0.55);
          float heat = clamp(shape * baseFade * topFade * (0.85 + turb * 0.75), 0.0, 1.0);
          if (heat < 0.04) discard;
          // 丝滑黑体火色梯度（避免 HDR Bloom 过曝发白）：深赤红烟梢 → 炽烈熔橙 → 温润琥珀金 → 柔亮暖白芯
          vec3 colCrimson = vec3(0.68, 0.08, 0.015);
          vec3 colOrange  = vec3(0.96, 0.30, 0.035);
          vec3 colGold    = vec3(1.00, 0.68, 0.18);
          vec3 colCore    = vec3(1.00, 0.91, 0.58);
          float coreMix = clamp((1.0 - uv.y * 1.25) * heat, 0.0, 1.0);
          vec3 col = mix(colCrimson, colOrange, smoothstep(0.08, 0.44, heat));
          col = mix(col, colGold, smoothstep(0.42, 0.78, heat + coreMix * 0.25));
          col = mix(col, colCore, smoothstep(0.76, 0.98, coreMix * 1.12));
          float alpha = smoothstep(0.04, 0.56, heat) * 0.85;
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    ren._wildfireMat.userData = { shared: true };
  }
  ren._wildfireMat.uniforms.uTime.value = ren.animTime;
  ren._wildfireMat.uniforms.uWind.value = Math.min(1.2, wind.strength * 0.55);
  if (!ren._emberTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(64, 64, 4, 64, 64, 60);
    g.addColorStop(0, 'rgba(255,110,24,0.58)');
    g.addColorStop(0.45, 'rgba(195,42,8,0.30)');
    g.addColorStop(0.80, 'rgba(40,12,4,0.16)');
    g.addColorStop(1, 'rgba(20,6,2,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData = { shared: true };
    ren._emberTex = tex;
  }
  let fireSumX = 0, fireSumY = 0, fireSumZ = 0, fireCount = 0;
  const hasWildfires = (w.wildfires?.length || 0) > 0;
  if (hasWildfires || ren.wildfireMeshes.size > 0) {
    const liveFires = hasWildfires ? new Set() : null;
    for (const f of w.wildfires || []) {
      const seen = hasFullVision(w) || (w.inBounds(f.tx, f.ty) && w.fog[w.idx(f.tx, f.ty)] === 2);
      if (!seen) continue;
      liveFires.add(f.key);
      let g = ren.wildfireMeshes.get(f.key);
      const fx = f.tx + 0.5, fz = f.ty + 0.5;
      const gy = groundAt(fx, fz);
      fireSumX += fx; fireSumY += gy; fireSumZ += fz; fireCount++;
      if (!g) {
        g = new THREE.Group();
        const planes = [];
        // 三组错落交叉的 GPU 湍流火舌曲面（自带细分纵向段，随风柔和弯曲，毫无纸片生硬感）
        const offsets = [[0, 0, 1.30, 1.72, 0], [0.24, -0.18, 0.96, 1.28, 1.05], [-0.22, 0.18, 1.02, 1.38, 2.15]];
        for (let i = 0; i < offsets.length; i++) {
          const [ox, oz, pw, ph, ry] = offsets[i];
          const pl = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph, 2, 5), ren._wildfireMat);
          pl.position.set(ox, ph * 0.45, oz);
          pl.rotation.y = ry + ((f.tx * 1.7 + f.ty) % 1);
          pl.renderOrder = 10 + i;
          g.add(pl);
          planes.push(pl);
        }
        const ember = new THREE.Mesh(
          new THREE.PlaneGeometry(1.65, 1.65),
          new THREE.MeshBasicMaterial({ map: ren._emberTex, transparent: true, opacity: 0.72, depthWrite: false }),
        );
        ember.rotation.x = -Math.PI / 2;
        ember.position.y = 0.05;
        ember.renderOrder = 4;
        g.add(ember);
        g.userData = { planes, ember, fxT: 0 };
        ren.scene.add(g);
        ren.wildfireMeshes.set(f.key, g);
      }
      g.position.set(fx, gy, fz);
      const phase = ren.animTime * 9.5 + f.tx * 2.9 + f.ty * 1.7;
      g.userData.ember.scale.setScalar(0.95 + Math.sin(phase * 0.8) * 0.08);
      if (ren.animDt > 0 && (g.userData.fxT -= ren.animDt) <= 0) {
        g.userData.fxT = 0.09 + Math.random() * 0.08;
        // 升腾火星微粒（顺统一风向飘移）
        ren.particles?.spawn?.({
          layer: 'spark', x: fx + (Math.random() - 0.5) * 0.7, y: gy + 0.55 + Math.random() * 0.5, z: fz + (Math.random() - 0.5) * 0.7,
          vx: wind.x * 1.05 + (Math.random() - 0.5) * 0.45, vy: 1.85 + Math.random() * 1.5, vz: wind.z * 1.05 + (Math.random() - 0.5) * 0.45,
          life: 0.90 + Math.random() * 0.5, size: 0.11, sizeEnd: 0.02, col0: 0xffe48a, col1: 0xff4c12, alpha: 0.96, grav: -0.35,
        });
        // 滚滚深灰暗红森林浓烟（顺统一风场拉出斜向烟带）
        ren.particles?.spawn?.({
          layer: 'smoke', x: fx + (Math.random() - 0.5) * 0.5, y: gy + 1.05, z: fz + (Math.random() - 0.5) * 0.5,
          vx: wind.x * 1.15 + (Math.random() - 0.5) * 0.25, vy: 1.45 + Math.random() * 0.65, vz: wind.z * 1.15 + (Math.random() - 0.5) * 0.25,
          life: 1.95, size: 0.52, sizeEnd: 1.95, col0: 0x2b2420, col1: 0x141210, alpha: 0.56,
        });
      }
    }
    for (const [k, m] of ren.wildfireMeshes) {
      if (!liveFires || !liveFires.has(k)) { ren.scene.remove(m); ren._disposeWildfire(m); ren.wildfireMeshes.delete(k); }
    }
  }
  // 动态林火暖光照明（复用常驻 PointLight，严禁切换 visible 避免触发 Three.js 着色器重编译）
  if (ren.wildfireLight) {
    if (fireCount > 0) {
      ren.wildfireLight.position.set(fireSumX / fireCount, fireSumY / fireCount + 1.7, fireSumZ / fireCount);
      ren.wildfireLight.intensity = 10.5 + Math.sin(ren.animTime * 14) * 2.2 + Math.cos(ren.animTime * 23) * 1.3;
    } else if (ren.wildfireLight.intensity > 0) {
      ren.wildfireLight.intensity = 0;
      ren.wildfireLight.position.set(0, -100, 0);
    }
  }

  // 3) 真实烧焦 3D 坦克残骸与建筑脚手架清理（已独立抽离至 destructionSystem.js）
  ren.wrecksMgr?.sync({
    world: w,
    selection: ren.game?.selection,
    groundAt,
    animTime: ren.animTime,
    animDt: ren.animDt,
    particles: ren.particles,
    spawnScorch: (sx, sz, sr, hot) => ren.spawnScorch(sx, sz, sr, hot),
  });
  ren.constructRigs?.prune(w.entities);
  ren.syncMines(w, groundAt);
  ren.floatText?.update(ren.animDt, ren.viewCam?.dist ?? ren.cam?.dist ?? 24);
  // V53 面向对象活体世界总线更新（移动端复用 _ambientStride 降频步进，保持 1× 动画速率且零模拟污染）
  if (ren.livingActors && !ren.game?.paused) {
    const stride = ren._mobileOptimized ? Math.max(1, ren._ambientStride || 1) : 1;
    ren._livingAccDt = (ren._livingAccDt || 0) + (ren.animDt || 0);
    const seq = (ren._livingSeq = ((ren._livingSeq || 0) + 1) % 60000);
    if (stride <= 1 || (seq % stride === 0)) {
      const stepDt = ren._livingAccDt;
      ren._livingAccDt = 0;
      const lctx = ren.livingContext();
      if (w.winner && !ren._livingWinCelebrated) {
        ren._livingWinCelebrated = true;
        if (w.winner === w.teamOf(w.localSide)) ren.livingActors.dispatchEvent({ type: 'victory', global: true }, lctx);
      }
      // 重甲/矿车行进时每隔 ~0.4s 向邻近树木/矿晶发送地面震颤脉冲
      if ((ren._unitPassT = (ren._unitPassT || 0) - stepDt) <= 0) {
        ren._unitPassT = 0.42;
        for (const u of w.entities.values()) {
          if (u.dead || u.kind !== 'unit' || !u.path) continue;
          if (!hasFullVision(w) && !visibleToPlayer(w, u)) continue;
          const ud = UNITS[u.type];
          if (!ud || ud.fly || ud.inf) continue;
          if (!lctx.isNearCam(u.x, u.y, 26)) continue;
          ren.livingActors.dispatchEvent({
            type: 'unitPass', x: u.x, z: u.y, radius: 2.3,
            heavy: ud.armor === 'heavy' || u.type === 'harvester', unitType: u.type,
          }, lctx);
        }
      }
      ren.livingActors.update(stepDt, ren.animTime, lctx);
    }
  }
}

// V53 高锐度矢量微标纹理缓存（喇叭声波 / 战术感叹号 / 欢呼星标 / 音符 / 金矿数值牌）
