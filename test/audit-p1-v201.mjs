import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../vendor/three.module.min.js';
import { UnitBatches } from '../src/render/unitBatches.js';
import { buildMaterialHitMesh } from '../src/render/weaponVfx.js';
import { ScenicWorld } from '../src/render/scenicWorld.js';
import { createSkirmish } from '../src/sim/world.js';
import { GAME_MODES } from '../src/config.js';
import { createTerrainField } from '../src/render/terrain.js';

test('V201-1: ScenicWorld 瀑布峭壁与崖顶雪松/垂柳全部绑定 worldFog Uniforms，杜绝黑雾穿帮', () => {
  const w = createSkirmish(20101, 'river', GAME_MODES.classic);
  const field = createTerrainField(w);
  const fogUniforms = {
    uFogMap: { value: null },
    uFogWorldSize: { value: new THREE.Vector2(w.w, w.h) },
  };
  const fakeR = { scene: new THREE.Scene(), lowfx: false };
  const scenic = new ScenicWorld(fakeR);
  scenic.world = w;
  scenic.field = field;
  scenic.fogUniforms = fogUniforms;
  scenic.buildWaterfalls();
  assert.ok(scenic.waterfalls.length > 0, '河谷图应生成瀑布景群');
  // 校验崖壁与崖顶树木均挂载了世界迷雾着色器钩子 (onBeforeCompile / fog uniforms)
  let checkedMeshes = 0;
  let foggedMeshes = 0;
  scenic.group.traverse(o => {
    if (!o.isMesh || !o.material) return;
    checkedMeshes++;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some(m => m.uniforms?.uFogMap || m.userData?.worldFog || (typeof m.onBeforeCompile === 'function' && m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile))) {
      foggedMeshes++;
    }
  });
  assert.ok(checkedMeshes > 0 && foggedMeshes === checkedMeshes, `瀑布群全部网格均须受战争迷雾遮蔽 (${foggedMeshes}/${checkedMeshes})`);
});

test('V201-2: UnitBatches.reset() 尊重 userData.shared 不误毁缓存 GLB，且 buildMaterialHitMesh 零游离材质泄漏', () => {
  const scene = new THREE.Scene();
  const ub = new UnitBatches(scene, null);
  let sharedGeoDisposed = false;
  let sharedMatDisposed = false;
  let ownedGeoDisposed = false;
  let ownedMatDisposed = false;
  const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
  sharedGeo.userData.shared = true;
  sharedGeo.dispose = () => { sharedGeoDisposed = true; };
  const ownedGeo = new THREE.BoxGeometry(1, 1, 1);
  ownedGeo.dispose = () => { ownedGeoDisposed = true; };
  const sharedMat = new THREE.MeshBasicMaterial();
  sharedMat.userData.shared = true;
  sharedMat.dispose = () => { sharedMatDisposed = true; };
  const ownedMat = new THREE.MeshBasicMaterial();
  ownedMat.dispose = () => { ownedMatDisposed = true; };

  ub.batches.set('player:rifle', {
    clearInstances() {},
    parts: [{ geometry: sharedGeo }, { geometry: ownedGeo }],
    materials: [sharedMat, ownedMat],
  });
  ub.reset();
  assert.equal(sharedGeoDisposed, false, 'shared GLB geometry 严禁被 UnitBatches.reset() 销毁');
  assert.equal(sharedMatDisposed, false, 'shared GLB material 严禁被 UnitBatches.reset() 销毁');
  assert.equal(ownedGeoDisposed, true, '非共享几何体必须正常回收');
  assert.equal(ownedMatDisposed, true, '非共享材质必须正常回收');

  // buildMaterialHitMesh 不再保留未挂载的 clone 源材质
  const fakeRenderer = {
    stretchBetween(m, p0, p1) { m.position.copy(p0).lerp(p1, 0.5); },
  };
  const g1 = buildMaterialHitMesh(fakeRenderer, { x: 20, y: 20, mult: 0.4, armor: 'heavy', vet: 2, dir: 0 });
  const g2 = buildMaterialHitMesh(fakeRenderer, { x: 20, y: 20, armor: 'building', dir: 0 });
  assert.ok(g1 && g1.children.length > 0 && g2 && g2.children.length > 0);
  const wvSrc = fs.readFileSync(new URL('../src/render/weaponVfx.js', import.meta.url), 'utf8');
  assert.ok(!wvSrc.includes('mat.clone()') && !wvSrc.includes('rockMat.clone()') && !wvSrc.includes('starMat.clone()'),
    'buildMaterialHitMesh 不得遗留未挂载的原型材质');
});

test('V201-3: renderer 子系统惰性实例化 buildDeco、统一 bldOffline 门控、高地 groundY 与 3D 头顶 Sprite 垂直光标防重叠', () => {
  const rSrc = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const scSrc = fs.readFileSync(new URL('../src/render/worldScenery.js', import.meta.url), 'utf8');
  const esSrc = fs.readFileSync(new URL('../src/render/entitySync.js', import.meta.url), 'utf8');
  const animSrc = fs.readFileSync(new URL('../src/render/entityAnimation.js', import.meta.url), 'utf8');
  const bfSrc = fs.readFileSync(new URL('../src/render/battlefieldOverlays.js', import.meta.url), 'utf8');
  const hudSrc = fs.readFileSync(new URL('../src/render/entityHud.js', import.meta.url), 'utf8');
  assert.ok(scSrc.includes("inst(() => makeCrate()"), 'buildDeco 须采用惰性工厂函数避免未使用道具分配泄漏');
  assert.ok(scSrc.includes("inst(() => makeMineDerrick()"), 'biome 专属地标须惰性构造');
  assert.ok(esSrc.includes('const bldOffline = e.kind === \'building\' && (!!e.poweredOff'), '统一 bldOffline 包含 poweredOff');
  assert.ok(esSrc.includes('!bldOffline && !e.prodPaused'), '产线光晕与车间火花门控 poweredOff 与 prodPaused');
  assert.ok(esSrc.includes('ren.spawnStunArc(e.x, e.y, groundY + 0.25)'), 'EMP 电弧贴合高地 groundY');
  assert.ok(bfSrc.includes('m.position.set(z.x, zGy + 0.06, z.y)'), '扫描/火海/核辐射区圆环贴合高地 groundY');
  assert.ok(rSrc.includes('if (this.hoverRangeRing) this.hoverRangeRing.visible = false;'), 'setWorld 换局必须隐藏残留 hoverRangeRing');
  assert.ok(animSrc.includes('const invCosPitch = 1.68;'), '3D 头顶 Sprite 垂直堆叠须包含俯视角投影补偿防斜视角重叠');
  assert.ok(hudSrc.includes('const STATUS_CV_W = 512;'), '多状态 3D 微章固定 512px 宽画布防右侧裁切与 WebGL2 texStorage2D 残影');
});
