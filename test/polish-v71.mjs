import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { Renderer } from '../src/render/renderer.js';
import { buildWaterSurface, createTerrainField, getBiome } from '../src/render/terrain.js';
import { ScenicWorld } from '../src/render/scenicWorld.js';
import { createMatch } from '../src/sim/match.js';

test('V71: disposeModel cleans Line/LineSegments/multi-material meshes & setWorld fully disposes Boss dangerPool labelSp sprites and qGroup lines', () => {
  // 1) disposeModel disposes Line, LineSegments, and multi-material meshes while sparing shared assets
  let disposedGeos = 0, disposedMats = 0, disposedTex = 0;
  const trackGeo = (g, shared = false) => {
    const orig = g.dispose.bind(g);
    if (shared) g.userData = { shared: true };
    g.dispose = () => { disposedGeos++; return orig(); };
    return g;
  };
  const trackMat = (m, shared = false) => {
    const orig = m.dispose.bind(m);
    if (shared) m.userData = { shared: true };
    m.dispose = () => { disposedMats++; return orig(); };
    return m;
  };

  const grp = new THREE.Group();
  const line = new THREE.Line(trackGeo(new THREE.BufferGeometry()), trackMat(new THREE.LineBasicMaterial()));
  const segs = new THREE.LineSegments(trackGeo(new THREE.BufferGeometry()), trackMat(new THREE.LineBasicMaterial()));
  const ownTex = { userData: {}, dispose() { disposedTex++; } };
  const sharedTex = { userData: { shared: true }, dispose() { disposedTex++; } };
  const m1 = trackMat(new THREE.MeshBasicMaterial());
  m1.map = ownTex;
  const m2 = trackMat(new THREE.MeshBasicMaterial(), true);
  m2.map = sharedTex;
  const multiMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1, 1, 1)), [m1, m2]);
  const sharedGeoMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1, 1, 1), true), trackMat(new THREE.MeshBasicMaterial(), true));
  grp.add(line, segs, multiMesh, sharedGeoMesh);

  const fakeRenderer = {
    headlightGeo: null, searchlightGeo: null,
    contactTex: null, reticleTex: null, scorchTex: null, moltenTex: null,
    trackTex: null, headlightTex: null, radarSweepTex: null, hitGlowTex: null,
  };
  Renderer.prototype.disposeModel.call(fakeRenderer, grp);

  assert.equal(disposedGeos, 3, 'disposes Line + LineSegments + non-shared Mesh geometry (sparing shared geometry)');
  assert.equal(disposedMats, 3, 'disposes Line + LineSegments + non-shared material (sparing shared materials)');
  assert.equal(disposedTex, 1, 'disposes non-shared texture while sparing shared textures');

  // 2) setWorld cleanly removes & disposes dangerPool.labelSp sprites and qGroup children
  const scene = new THREE.Scene();
  let labelTexDisposed = 0, labelMatDisposed = 0, qGeoDisposed = 0;
  const dangerG = new THREE.Group();
  const labelSp = new THREE.Sprite(new THREE.SpriteMaterial());
  labelSp.material.map = { dispose() { labelTexDisposed++; } };
  const origLMatDisp = labelSp.material.dispose.bind(labelSp.material);
  labelSp.material.dispose = () => { labelMatDisposed++; origLMatDisp(); };
  scene.add(dangerG, labelSp);

  const qGroup = new THREE.Group();
  const qLineGeo = new THREE.BufferGeometry();
  const origQDisp = qLineGeo.dispose.bind(qLineGeo);
  qLineGeo.dispose = () => { qGeoDisposed++; origQDisp(); };
  const qLine = new THREE.Line(qLineGeo, new THREE.LineBasicMaterial());
  qGroup.add(qLine);
  scene.add(qGroup);

  const mockR = {
    scene,
    meshedFx: new Set(),
    particles: { reset() {} },
    boomLights: [],
    terrainLayers: [],
    bridgeVisuals: [],
    meshMap: new Map(),
    unitBatches: { reset() {} },
    markerPool: [],
    trailMap: new Map(),
    dangerPool: [{ g: dangerG, labelSp }],
    qGroup,
    _qKeepMats: new Set(),
    _qLastSig: 'stale-sig',
    disposeModel: Renderer.prototype.disposeModel,
    disposeEntity() {},
    buildFogPlane() {},
    buildGround() {},
    buildWater() {},
    buildDeco() {},
  };
  Renderer.prototype.setWorld.call(mockR, {});
  assert.equal(labelTexDisposed, 1, 'dangerPool Boss telegraph CanvasTexture disposed on restart');
  assert.equal(labelMatDisposed, 1, 'dangerPool Boss telegraph SpriteMaterial disposed on restart');
  assert.equal(scene.children.includes(labelSp), false, 'dangerPool labelSp sprite removed from scene on restart');
  assert.equal(qGroup.children.length, 0, 'qGroup order lines cleared on restart');
  assert.equal(qGeoDisposed, 1, 'qGroup order line geometry disposed on restart');
  assert.equal(mockR._qLastSig, '', '_qLastSig reset on restart');
});

test('V71: buildWaterSurface & ShaderMaterials do NOT clone uFogMap Texture (prevents Three.js WebGLTextures usedTimes>1 restart leak)', () => {
  // Stub minimal 2D canvas for getTerrainPbrTextures() in Node
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 256, height: 256,
        getContext() {
          return {
            createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
            putImageData() {},
            fillRect() {}, clearRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
            moveTo() {}, lineTo() {}, closePath() {}, save() {}, restore() {},
            createRadialGradient() { return { addColorStop() {} }; },
            roundRect() {}, fillText() {},
          };
        },
      };
    },
  };
  try {
    const { world: w } = createMatch({ seed: 7102, map: 'river' });
    const field = createTerrainField(w);
    const fogTex = new THREE.Texture();
    const fogUniforms = {
      uFogMap: { value: fogTex },
      uFogWorldSize: { value: new THREE.Vector2(w.w, w.h) },
      uFogTime: { value: 0 },
    };
    const water = buildWaterSurface(w, field, getBiome('river'), fogUniforms);
    assert.ok(water, 'river map produces water surface');
    assert.equal(water.material.uniforms.uFogMap.value, fogTex, 'water ShaderMaterial must share exact fogTex instance without Texture.clone()');

    // Verify ScenicWorld shaders (sunbeams/waterfalls) also share exact fogTex without Texture.clone()
    const scenicScene = new THREE.Scene();
    const scenic = new ScenicWorld({
      scene: scenicScene, lowfx: false, world: w,
      hemi: { intensity: 1, color: new THREE.Color(), groundColor: new THREE.Color() },
      sun: { intensity: 1, color: new THREE.Color(), position: new THREE.Vector3() },
      fill: { intensity: 1, color: new THREE.Color() },
      rim: { intensity: 1, color: new THREE.Color() },
      skyMat: { uniforms: { uZenith: { value: new THREE.Vector3() }, uHorizon: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3() } } },
      updateEnvironmentForTod() {},
    });
    scenic.rebuild(w, field, fogUniforms, null);
    let checkedShaders = 0;
    scenic.group.traverse(o => {
      if (o.material?.isShaderMaterial && o.material.uniforms?.uFogMap) {
        checkedShaders++;
        assert.equal(o.material.uniforms.uFogMap.value, fogTex, 'ScenicWorld ShaderMaterial must share exact fogTex instance without Texture.clone()');
      }
    });
    assert.ok(checkedShaders >= 1, 'ScenicWorld built at least 1 ShaderMaterial checked for shared uFogMap');
    scenic.disposeGroup();

    // Also verify getLivingIconTexture marks cached textures shared so disposeFxMesh never destroys them
    const r = { _livingIconTexCache: null, scene: new THREE.Scene(), hitGlowTex: null };
    const iconTex = Renderer.prototype.getLivingIconTexture.call(r, 'speak', '#62f2ff', '');
    assert.equal(iconTex.userData.shared, true, 'cached living icon texture is marked shared');
    let iconDisposed = 0;
    const origDisp = iconTex.dispose.bind(iconTex);
    iconTex.dispose = () => { iconDisposed++; return origDisp(); };
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex }));
    r.scene.add(sp);
    Renderer.prototype.disposeFxMesh.call(r, { _mesh: sp });
    assert.equal(iconDisposed, 0, 'disposeFxMesh spares shared cached living icon texture');
  } finally {
    globalThis.document = origDoc;
  }
});
