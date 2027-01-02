// Red Alert L4 3D Renderer Orchestrator — Scene, Lighting, Camera, Context Recovery & L2 Render Pipeline
// Delegates domain rendering to worldScenery, entitySync, fxSync, tacticalHelpers, entityIndicators, battlefieldOverlays.

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS, BUILDINGS } from '../config.js';
import { makeArchedBirdWingGeometry, StartledFlockSystem, ShellCasingSystem, WaterRippleSystem } from './livingWorld.js';
import { LivingWorldRegistry } from './livingActors.js';
import { WreckManager, ConstructionRigSystem } from './destructionSystem.js';
import { FloatingTextSystem } from './floatingText.js';
import { UnitBatches } from './unitBatches.js';
import { buildUnitModel, buildBuildingModel, SIDE_COLORS, applyColorblindPalette } from './models.js';
import { ScenicWorld } from './scenicWorld.js';
import { DebrisSystem, createMachRingPool } from './weaponVfx.js';
import { isHeroSharedTexture } from './heroModels.js';
import { PostFX } from '../engine/render3d/postfx.js';
import { Particles } from '../engine/render3d/particles.js';
import { StrategicIconOverlay } from './strategicIcons.js';
import { getBiome, createTerrainField, createWorldFog, updateWorldFog, disposeWorldFog, buildTerrainSystem, buildWaterSurface, waitTerrainAssets } from './terrain.js';
import { preloadModels } from './assetLoader.js';
import { getQualityPreset, resolveEffectiveQuality, resolveQualityTier } from '../data/platformSettings.js';
import { applyMobileRenderProfile, scheduleIconRDispose, syncTerrainFastMode } from './mobilePerf.js';
import { contactTexture, scorchTexture, moltenTexture, trackTexture, headlightTexture, radarSweepTexture, reticleTexture, createOfflineBoltTexture, createRepairWrenchTexture, createStanceBadgeTexture, createExposedEyeTexture } from '../engine/proceduralTextures.js';
import { computeBattleDamageTrailSpec, buildSuperStrikeTelegraphSpec, computeBuildingPowerAlertSpec, computeBuildingRepairHaloSpec, computeOverclockAuraSpec, computeFuelDepotHazardSpec, computeHeroUltReadySpec, computeGarrisonFortressSpec, computeDebuffVisualSpec, computeUpgradeAuraSpec, computeParachuteDropPose, isFriendlyStealthExposed, computeIronCurtainVisualSpec, createBurningPatchState, computeHarvesterOreFillState, resolveUnitStanceBadge, SUPER_AFTERMATH_CONFIG, createSuperAftermathState, DOWNWASH_AIRCRAFT, computeAircraftDownwashSpec, SEARCHLIGHT_TURRET_TYPES, resolveSearchlightColor } from '../data/indicatorSpecs.js';
import { createRendererGeoPool, getOverlayGeos } from './entityIndicators.js';
import { spawnSuperAftermath as spawnSuperAftermathImpl, syncSuperAftermaths as syncSuperAftermathsImpl, spawnBurningPatch as spawnBurningPatchImpl, syncBurningPatches as syncBurningPatchesImpl, syncSuperChargeSpires as syncSuperChargeSpiresImpl, syncSupportTethers as syncSupportTethersImpl, syncCratesAndZones as syncCratesAndZonesImpl, setBroadcastSpotlight as setBroadcastSpotlightImpl } from './battlefieldOverlays.js';
import { createRenderPipeline } from "./renderPipeline.js";
import { createRedAlertFxRegistry } from "./fxRedAlertPack.js";
import { RtsCameraController } from "../engine/render3d/rtsCamera.js";
import { createDisposableBag } from "../engine/render3d/sceneDisposal.js";
import { InstancedHealthBarBatch } from "../engine/render3d/healthBarBatch.js";
import * as scenery from "./worldScenery.js";
import * as entitySync from "./entitySync.js";
import * as fxSync from "./fxSync.js";
import * as helpers from "./tacticalHelpers.js";

export {
  SIDE_COLORS,
  computeBattleDamageTrailSpec, buildSuperStrikeTelegraphSpec,
  computeBuildingPowerAlertSpec, computeBuildingRepairHaloSpec,
  computeOverclockAuraSpec, computeFuelDepotHazardSpec,
  computeHeroUltReadySpec, computeGarrisonFortressSpec,
  computeDebuffVisualSpec, computeUpgradeAuraSpec,
  computeParachuteDropPose, isFriendlyStealthExposed,
  computeIronCurtainVisualSpec, createBurningPatchState,
  computeHarvesterOreFillState, resolveUnitStanceBadge,
  SUPER_AFTERMATH_CONFIG, createSuperAftermathState,
  DOWNWASH_AIRCRAFT, computeAircraftDownwashSpec,
  SEARCHLIGHT_TURRET_TYPES, resolveSearchlightColor,
};

export { resolveOrderVisualPoint, resolveOrderLineStyle, computeSelectedRangeSpec } from "./tacticalHelpers.js";

export class Renderer {
  constructor(canvas, world, camera, game) {
    this.cv = canvas;
    this.world = world;
    this.cam = camera;      // {x, y(目标点瓦片), dist, yaw}
    this.viewCam = { x: camera.x, y: camera.y, dist: camera.dist, yaw: camera.yaw };
    this.disposables = createDisposableBag();
    this._snapCam = true;
    this.game = game;
    this.meshMap = new Map(); // id → {group, bar, ring, topY, kind, ...}
    this.geoPool = createRendererGeoPool();
    this.fxRegistry = createRedAlertFxRegistry();
    this.renderPipeline = createRenderPipeline();
    this.boomLights = [];
    this.markerPool = [];
    this.meshedFx = new Set();
    this.fpsN = 0;
    this.contactTex = contactTexture();
    this.scorchTex = scorchTexture();
    this.moltenTex = moltenTexture();
    this.trackTex = trackTexture();
    this.headlightTex = headlightTexture();
    this.radarSweepTex = radarSweepTexture();
    this.headlightGeo = new THREE.PlaneGeometry(1.95, 1.15);
    this.searchlightGeo = new THREE.PlaneGeometry(3.4, 1.55);
    this.reticleTex = reticleTexture();
    this.scorchBatch = null;
    this.moltenBatch = null;
    this.trackBatch = null;
    this.ambientT = 0;
    this.iconCache = new Map();
    this.assetsReady = Promise.all([
      waitTerrainAssets(),
      preloadModels().then(count => {
        if (!this._destroyed && count > 0) this.upgradeLoadedGlbEntities();
        return count;
      }),
    ]);
    this.lastFogTick = -1;
    this.lastT = performance.now();
    this.trauma = 0;
    this.impactPunch = 0;
    this.cancelCameraFocus?.();
    this._camFocus = null;
    if (this.camCtrl) {
      this.camCtrl.trauma = 0;
      this.camCtrl.impactPunch = 0;
    }        // 相机震动能量
    this.trailMap = new Map(); // 弹道对象 → 上一帧位置（烟迹用）

    // M6 高/中/低三档画质与安卓移动 GPU 自适应
    this.qualityTier = resolveQualityTier();
    this.quality = resolveEffectiveQuality(this.qualityTier);
    this.lowfx = this.quality.id === 'low';
    this.fps = 60;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.quality.postfx && this.quality.msaa > 0, powerPreference: 'high-performance' });
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.dprCap));
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.toneMapping = THREE.NoToneMapping;
    applyMobileRenderProfile(this);
    // V114: WebGL 上下文丢失/恢复守护（自动暂停战局并展示恢复横幅，恢复后无缝续播）
    this.contextLost = false;
    this._onContextLost = e => this.handleContextLost(e);
    this._onContextRestored = () => this.handleContextRestored();
    this.cv?.addEventListener?.('webglcontextlost', this._onContextLost, false);
    this.cv?.addEventListener?.('webglcontextrestored', this._onContextRestored, false);

    this.scene = new THREE.Scene();
    this.unitBatches = new UnitBatches(this.scene, this.contactTex);
    this.healthBarBatch = new InstancedHealthBarBatch(this.scene);
    this.scene.background = new THREE.Color(0x0d1117);
    this.scene.fog = new THREE.FogExp2(0x93a8bc, 0.0042);

    this.cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);

    // 灯光：天空半球 + 斜阳主光（投影）+ 相机侧柔补光 + 克制冷钢逆光轮廓灯（拉出战车/建筑倒角金属棱线，同时保留背光面重钢阴影对比）
    this.hemi = new THREE.HemisphereLight(0xb8cee3, 0x35322a, 0.80);
    this.scene.add(this.hemi);
    this.scene.add(new THREE.AmbientLight(0x3a434e, 0.15));
    this.fill = new THREE.DirectionalLight(0xbcd0e2, 0.34);
    if (!this.quality.mobileOptimized && !this.lowfx) this.scene.add(this.fill);
    this.rim = new THREE.DirectionalLight(0xa4c0d8, 0.46);
    this.scene.add(this.rim);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.55);
    this.sun.castShadow = this.quality.shadows;
    this.sun.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.far = 140;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sun, this.sunTarget);
    this.sun.target = this.sunTarget;
    this.rim.target = this.sunTarget;

    this.terrainLayers = []; // 世界地形层（setWorld 换绑时整体重建）
    this.buildSky();
    this.buildEnvironment();
    this.buildFogPlane();
    this.buildGround();
    this.buildWater();
    if (this.quality.clouds) this.buildClouds();
    this.buildSkyBirds();
    this.livingActors = new LivingWorldRegistry();
    this._livingWinCelebrated = false;
    this.buildDeco();
    this.buildGhost();

    this.particles = new Particles(this.scene, this.quality.particleBudget);
    this.particles.setCamera(this.cam3);
    this.debris = new DebrisSystem(this.scene, 64);
    const groundAtFn = (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0);
    this.particles.setTerrainHeightFn(groundAtFn);
    this.debris.setTerrainHeightFn(groundAtFn);
    this.machRings = createMachRingPool(this.scene, 28);
    this.flock = new StartledFlockSystem(this.scene, 28);
    this.casings = new ShellCasingSystem(this.scene, 48);
    this.waterRipples = new WaterRippleSystem(this.scene, 40);
    this.wrecksMgr = new WreckManager(this.scene);
    this.constructRigs = new ConstructionRigSystem(this.scene);
    this.floatText = new FloatingTextSystem(this.scene);
    this.strategicIcons = new StrategicIconOverlay(this.scene);
    this.secondaryBooms = [];
    this.scenic = new ScenicWorld(this);
    this.scenic.rebuild(this.world, this.terrainField, this.worldFog?.uniforms, this.terrainEnvUniforms);
    this.postfx = new PostFX(this.renderer, !this.quality.postfx, this.quality.msaa);

    // Fixed permanently-visible PointLight pool (intensity=0 when idle) so Three.js NUM_POINT_LIGHTS
    // NEVER changes mid-combat — eliminates hundreds of blocking Metal/WebGL shader recompilations.
    for (let i = 0; i < ((this.quality.mobileOptimized || this.lowfx) ? 2 : 4); i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 14, 1.8);
      l.position.set(0, -100, 0);
      l.userData = { active: false, ttl: 0 };
      this.scene.add(l);
      this.boomLights.push(l);
    }
    this.wildfireLight = new THREE.PointLight(0xff6b22, 0, 14, 1.7);
    this.wildfireLight.position.set(0, -100, 0);
    this.scene.add(this.wildfireLight);

    this.resize();
  }

  // ---------- 天空穹顶（随地图生态主题切换天顶/地平线/大气色） ----------
  buildSky() {
    const b = getBiome(this.world.mapType);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSun: { value: new THREE.Vector3(0.45, 0.72, 0.2).normalize() },
        uZenith: { value: new THREE.Vector3(...b.skyZenith) },
        uHorizon: { value: new THREE.Vector3(...b.skyHorizon) },
        uGround: { value: new THREE.Vector3(...b.skyGround) },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uSun, uZenith, uHorizon, uGround;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
          col = mix(uGround, col, smoothstep(-0.22, 0.03, d.y));
          float sd = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.0, 0.86, 0.58) * (pow(sd, 360.0) * 1.45 + pow(sd, 9.0) * 0.20) * smoothstep(-0.08, 0.06, d.y);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.skyMat = mat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 14), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  applyBiome(biome) {
    if (this.scene) {
      this.scene.background?.setHex(biome.bg);
      if (this.scene.fog) {
        this.scene.fog.color.setHex(biome.fogColor);
        this.scene.fog.density = biome.fogDensity;
      }
    }
    if (this.skyMat) {
      this.skyMat.uniforms.uZenith.value.set(...biome.skyZenith);
      this.skyMat.uniforms.uHorizon.value.set(...biome.skyHorizon);
      this.skyMat.uniforms.uGround.value.set(...biome.skyGround);
    }
    if (this.sun) {
      this.sun.color.setHex(biome.sunColor);
      this.sun.intensity = biome.sunIntensity;
    }
    if (this.hemi) {
      this.hemi.color.setHex(biome.hemiSky);
      this.hemi.groundColor.setHex(biome.hemiGround);
      this.hemi.intensity = biome.hemiIntensity;
    }
    if (this.fill) {
      this.fill.color.setHex(biome.fillColor);
      this.fill.intensity = biome.fillIntensity;
    }
    if (this.rim) {
      const map = this.world?.mapType || 'standard';
      this.rim.color.setHex(map === 'maze' ? 0xa5aedb : map === 'river' ? 0x9acae0 : map === 'arctic' ? 0xc6e2f5 : map === 'urban' ? 0xefc094 : 0xa4c0d8);
      this.rim.intensity = (map === 'maze' || map === 'arctic') ? 0.56 : 0.46;
    }
  }

  // ---------- 四时段动态 HDR PMREM 环境反射（晨曦玫瑰金/晴昼天青/黄昏熔金/夜战冷月，赋予金属装甲真实天际反射） ----------
  buildEnvironment(tod = 'day') {
    if (this.quality?.envMap === false) return null;
    this._envCache ??= new Map();
    const key = tod in { dawn: 1, day: 1, dusk: 1, night: 1 } ? tod : 'day';
    if (this._envCache.has(key)) {
      const cached = this._envCache.get(key);
      const tex = cached?.texture || cached;
      this.scene.environment = tex;
      this._envTod = key;
      return tex;
    }
    const PRESETS = {
      day: {
        zenith: [0.18, 0.36, 0.66], horizon: [0.76, 0.85, 0.95], ground: [0.14, 0.16, 0.15],
        sunCol: [2.6, 2.25, 1.65], rimCol: [0.45, 0.88, 1.38],
        sunDir: [25, 23, 14], rimDir: [-24, 15, -18],
      },
      dawn: {
        zenith: [0.24, 0.24, 0.48], horizon: [1.06, 0.64, 0.50], ground: [0.16, 0.14, 0.14],
        sunCol: [3.1, 1.88, 1.08], rimCol: [0.48, 0.76, 1.32],
        sunDir: [26, 13, 18], rimDir: [-22, 16, -16],
      },
      dusk: {
        zenith: [0.14, 0.16, 0.38], horizon: [1.22, 0.56, 0.28], ground: [0.12, 0.10, 0.12],
        sunCol: [3.45, 1.52, 0.62], rimCol: [0.36, 0.72, 1.52],
        sunDir: [-24, 11, 20], rimDir: [22, 16, -18],
      },
      night: {
        zenith: [0.04, 0.08, 0.19], horizon: [0.16, 0.28, 0.50], ground: [0.04, 0.06, 0.09],
        sunCol: [1.45, 1.88, 2.55], rimCol: [0.22, 0.78, 1.28],
        sunDir: [-18, 26, -16], rimDir: [20, 14, 18],
      },
    };
    try {
      const p = PRESETS[key];
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const geo = new THREE.SphereGeometry(50, 28, 18);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const zenith = new THREE.Color(...p.zenith);
      const horizon = new THREE.Color(...p.horizon);
      const ground = new THREE.Color(...p.ground);
      const sunCol = new THREE.Color(...p.sunCol);
      const rimCol = new THREE.Color(...p.rimCol);
      const sunDir = new THREE.Vector3(...p.sunDir).normalize();
      const rimDir = new THREE.Vector3(...p.rimDir).normalize();
      const dir = new THREE.Vector3();
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        dir.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
        if (dir.y >= 0) c.copy(horizon).lerp(zenith, Math.pow(dir.y, 0.60));
        else c.copy(horizon).lerp(ground, Math.min(1, -dir.y * 2.8));
        const sd = Math.max(0, dir.dot(sunDir));
        const rd = Math.max(0, dir.dot(rimDir));
        const sW = Math.pow(sd, 22) * 1.15 + Math.pow(sd, 4.5) * 0.22, rW = Math.pow(rd, 9) * 0.42;
        c.r += sunCol.r * sW + rimCol.r * rW; c.g += sunCol.g * sW + rimCol.g * rW; c.b += sunCol.b * sW + rimCol.b * rW;
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(geo, mat));
      const rt = pmrem.fromScene(envScene, 0.035);
      const tex = rt.texture;
      geo.dispose();
      mat.dispose();
      pmrem.dispose();
      this._envCache.set(key, rt);
      this.scene.environment = tex;
      this._envTod = key;
      return tex;
    } catch { return null; /* 环境反射失败不影响渲染 */ }
  }

  updateEnvironmentForTod(tod = 'day') {
    if (this.quality?.envMap === false) return;
    if (this._envTod === tod && this.scene.environment) return;
    this.buildEnvironment(tod);
  }

  // PR #46 + P0-A: 3D 爆炸点投影到屏幕 UV 触发 GPU 冲击波畸变 + 纯渲染层微顿帧/FOV 轻冲击（绝不阻塞模拟层）
  triggerShockwaveAt(wx, wy, wz, strength = 0.85, hitStopSec = 0) {
    if (!this.cam3) return;
    const p = (this._projVec ??= new THREE.Vector3()).set(wx, wy, wz).project(this.cam3);
    const uvX = p.x * 0.5 + 0.5, uvY = p.y * 0.5 + 0.5;
    const onScreen = p.z < 1 && uvX > -0.25 && uvX < 1.25 && uvY > -0.25 && uvY < 1.25;
    if (onScreen && this.postfx?.triggerShockwave) this.postfx.triggerShockwave(uvX, uvY, strength);
    if (!this.lowfx && onScreen && uvX > 0.05 && uvX < 0.95 && uvY > 0.05 && uvY < 0.95) {
      if (strength >= 0.75) this.camCtrl?.triggerImpactPunch?.(Math.min(1, strength * 0.62));
      const now = performance.now();
      if (hitStopSec >= 0.022 && now - (this._lastHitStopMs ?? -9999) >= 450) { this._lastHitStopMs = now; this.hitStopT = Math.max(this.hitStopT || 0, Math.min(0.058, hitStopSec)); }
    }
  }

  // ---------- 3D 立体地形 + PBR 多层混合地表 + 38 格外裙（无黑边虚空） ----------
  buildGround() {
    const w = this.world;
    if (!this.worldFog) this.worldFog = createWorldFog(w);
    const { mesh, field, splat, biome, envUniforms } = buildTerrainSystem(w, this.worldFog.uniforms, this.lowfx);
    this.terrainField = field;
    this.terrainSplat = splat;
    this.terrainEnvUniforms = envUniforms;
    this.applyBiome(biome);
    this.scene.add(mesh);
    this.terrainLayers.push(mesh); syncTerrainFastMode(this);
  }

  // ---------- 动态岸线泡沫水面（按 3D 河床真实水深着色 + 岸边白浪 + 世界迷雾） ----------
  buildWater() {
    const w = this.world;
    this.waterMat = null;
    if (!this.worldFog) this.worldFog = createWorldFog(w);
    const field = this.terrainField ?? createTerrainField(w);
    const water = buildWaterSurface(w, field, getBiome(w.mapType), this.worldFog.uniforms);
    if (!water) return;
    this.waterMat = water.material;
    this.scene.add(water.mesh);
    this.terrainLayers.push(water.mesh);
  }

  // ---------- 云影层（半透明云团缓慢漂移，赋予战场时间流逝感） ----------
  buildClouds() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    const c = cv.getContext('2d');
    let seed = 91;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 34; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 36 + rnd() * 100;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.32 + rnd() * 0.2})`);
      g.addColorStop(0.6, `rgba(255,255,255,${0.12 * (1 - rnd() * 0.5)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.055, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(this.world.w / 2, 14.5, this.world.h / 2);
    m.renderOrder = 3;
    m.visible = this.quality.clouds;
    this.cloudMat = mat;
    this.cloudMesh = m;
    this.scene.add(m);
  }

  // ---------- 高空盘旋飞鸟群（真实比例多段弧翼 + 远空轻薄雾色剪影 + 绝不贴镜头穿帮） ----------
  buildSkyBirds() {
    if (this.lowfx) return;
    this.skyBirds = [];
    const wingGeo = makeArchedBirdWingGeometry();
    const bodyGeo = new THREE.SphereGeometry(0.020, 6, 4);
    bodyGeo.scale(0.85, 0.75, 2.4);
    const birdMat = new THREE.MeshStandardMaterial({
      color: 0x56626e, roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide, transparent: true, opacity: 0.68,
    });
    const w = this.world;
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      const left = new THREE.Mesh(wingGeo, birdMat);
      const right = new THREE.Mesh(wingGeo, birdMat);
      right.scale.x = -1;
      g.add(body, left, right);
      g.scale.setScalar(0.82 + (i % 3) * 0.10);
      g.renderOrder = 4;
      this.scene.add(g);
      this.skyBirds.push({
        g, left, right,
        cx: w.w * (0.24 + (i % 3) * 0.25),
        cz: w.h * (0.24 + Math.floor(i / 3) * 0.48),
        rad: 7.5 + (i % 3) * 3.8,
        alt: 4.2 + (i % 4) * 0.55,
        spd: 0.15 + (i % 3) * 0.032,
        phase: i * 1.15,
        flapSpd: 9.5 + (i % 3) * 1.2,
      });
    }
  }

  syncSkyBirds() {
    if (!this.skyBirds?.length) return;
    const t = this.animTime ?? 0;
    for (const b of this.skyBirds) {
      const a = t * b.spd + b.phase;
      const x = b.cx + Math.cos(a) * b.rad;
      const z = b.cz + Math.sin(a) * b.rad * 0.82;
      const vx = -Math.sin(a) * b.rad;
      const vz = Math.cos(a) * b.rad * 0.82;
      b.g.position.set(x, b.alt + Math.sin(t * 0.7 + b.phase) * 0.28, z);
      b.g.rotation.order = 'YXZ';
      b.g.rotation.y = Math.atan2(vx, vz);
      b.g.rotation.z = -0.26; // 盘旋滑翔时柔和向内压坡
      const glide = 0.5 + 0.5 * Math.sin(t * 0.85 + b.phase * 1.7);
      const flap = glide > 0.55 ? Math.sin(t * b.flapSpd + b.phase * 2.1) * 0.42 : 0.10;
      b.left.rotation.z = flap;
      b.right.rotation.z = -flap;
    }
  }

  // 世界坐标战争迷雾纹理（所有地表/水面/装饰着色器统一采样，根治 3D 物体穿迷雾发光）
  buildFogPlane() {
    this.worldFog?.tex?.dispose();
    this.worldFog = createWorldFog(this.world);
    this.lastFogTick = this.world.fogVersion;
  }

  updateFogTexture() {
    if (!this.worldFog) return;
    updateWorldFog(this.worldFog, this.world);
  }

  // ---------- 地表装饰（贴合 3D 地形高度 + 统一采样世界坐标迷雾） ----------

  buildGhost() {
    this.ghostRoot = new THREE.Group();
    this.ghostRoot.visible = false;
    this.ghostModelSlot = new THREE.Group();
    this.ghostHoloMat = new THREE.MeshBasicMaterial({
      color: 0x4df7a8, transparent: true, opacity: 0.34, depthWrite: false, wireframe: false,
    });
    this.ghostPad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x4df7a8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.ghostPad.rotation.x = -Math.PI / 2;
    this.ghostPad.position.y = 0.05;
    this.ghostEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.16, 1)),
      new THREE.LineBasicMaterial({ color: 0x4df7a8, transparent: true, opacity: 0.9 }),
    );
    this.ghostEdge.position.y = 0.09;
    // 防御塔/修理厂实时作用半径圈（单位圆，按实际射程缩放）
    const rPts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      rPts.push(new THREE.Vector3(Math.cos(a), 0.08, Math.sin(a)));
    }
    this.ghostRange = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(rPts),
      new THREE.LineBasicMaterial({ color: 0x57e8ff, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.ghostRange.visible = false;
    this.ghostRange.renderOrder = 7;
    this.ghostRoot.add(this.ghostModelSlot, this.ghostPad, this.ghostEdge, this.ghostRange);
    this.ghostItem = null;
    this.scene.add(this.ghostRoot);

    // V115: 池化零分配 3D 放置协同连线（光棱塔串联预览 / 精炼厂矿脉测距线 / 英雄超频感应线）
    this.ghostLinkGroup = new THREE.Group();
    this.ghostLinkGroup.visible = false;
    this.ghostLinkGroup.frustumCulled = false;
    this._ghostLinkRingGeo = new THREE.RingGeometry(0.32, 0.48, 22);
    this._ghostLinkRingGeo.userData.shared = true;
    this._ghostLinkMats = {
      prism: {
        line: new THREE.LineBasicMaterial({ color: 0x62f7ff, transparent: true, opacity: 0.92 }),
        ring: new THREE.MeshBasicMaterial({ color: 0x62f7ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      ore: {
        line: new THREE.LineBasicMaterial({ color: 0xffd152, transparent: true, opacity: 0.9 }),
        ring: new THREE.MeshBasicMaterial({ color: 0xffd152, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      boost: {
        line: new THREE.LineBasicMaterial({ color: 0x8cffb8, transparent: true, opacity: 0.9 }),
        ring: new THREE.MeshBasicMaterial({ color: 0x8cffb8, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      },
      threat: {
        line: new THREE.LineBasicMaterial({ color: 0xff5a52, transparent: true, opacity: 0.94 }),
        ring: new THREE.MeshBasicMaterial({ color: 0xff5a52, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
      },
    };
    for (const pair of Object.values(this._ghostLinkMats)) {
      pair.line.userData.shared = true;
      pair.ring.userData.shared = true;
    }
    this._ghostLinks = [];
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(geo, this._ghostLinkMats.prism.line);
      line.renderOrder = 9;
      line.frustumCulled = false;
      line.visible = false;
      const ring = new THREE.Mesh(this._ghostLinkRingGeo, this._ghostLinkMats.prism.ring);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 9;
      ring.visible = false;
      this.ghostLinkGroup.add(line, ring);
      this._ghostLinks.push({ line, ring });
    }
    this.scene.add(this.ghostLinkGroup);
  }

  ensureGhostModel(item) {
    if (this.ghostItem === item) return;
    while (this.ghostModelSlot.children.length) {
      const ch = this.ghostModelSlot.children[0];
      this.ghostModelSlot.remove(ch);
      ch.traverse(m => { if (m.isMesh && m.geometry && !m.geometry.userData?.shared) m.geometry.dispose(); });
    }
    this.ghostItem = item;
    if (!item || !BUILDINGS[item]) return;
    const model = buildBuildingModel(item, this.world.paint(this.world.localSide));
    model.traverse(m => {
      if (!m.isMesh) return;
      const oldMats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
      for (const mt of oldMats) {
        if (!mt) continue;
        if (mt.map && mt.map !== this.contactTex && !mt.map.userData?.shared && !isHeroSharedTexture(mt.map)) mt.map.dispose();
        if (!mt.userData?.shared) mt.dispose();
      }
      m.material = this.ghostHoloMat;
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 8;
    });
    this.ghostModelSlot.add(model);
  }

  // ---------- 实体同步 ----------

  _getOfflineBoltTex() {
    if (!this._offlineBoltTex) this._offlineBoltTex = createOfflineBoltTexture();
    return this._offlineBoltTex;
  }

  _getRepairWrenchTex() {
    if (!this._repairWrenchTex) this._repairWrenchTex = createRepairWrenchTexture();
    return this._repairWrenchTex;
  }

  _getStanceBadgeTex(kind) {
    this._stanceBadgeTexCache ??= new Map();
    if (!this._stanceBadgeTexCache.has(kind)) {
      this._stanceBadgeTexCache.set(kind, createStanceBadgeTexture(kind));
    }
    return this._stanceBadgeTexCache.get(kind);
  }

  _getExposedEyeTex() {
    if (!this._exposedEyeTex) this._exposedEyeTex = createExposedEyeTexture();
    return this._exposedEyeTex;
  }


  setWorld(world) {
    for (const f of this.meshedFx) this.disposeFxMesh(f);
    this.meshedFx.clear();
    this.particles.reset();
    this.debris?.reset();
    this.flock?.reset();
    this.casings?.reset();
    this.waterRipples?.reset();
    if (this.machRings) for (const s of this.machRings.pool) s.mesh.visible = false;
    if (this.secondaryBooms) this.secondaryBooms.length = 0;
    this.trauma = 0;
    this.impactPunch = 0;
    this.cancelCameraFocus?.();
    this._camFocus = null;
    if (this.camCtrl) {
      this.camCtrl.trauma = 0;
      this.camCtrl.impactPunch = 0;
    }
    for (const l of this.boomLights) {
      l.intensity = 0;
      l.position.set(0, -100, 0);
      l.userData ??= {};
      l.userData.active = false;
      l.userData.ttl = 0;
    }
    if (this.wildfireLight) {
      this.wildfireLight.intensity = 0;
      this.wildfireLight.position.set(0, -100, 0);
    }
    for (const a of this.stunArcs ?? []) { a.line.visible = false; a.ttl = 0; }
    for (const layer of this.terrainLayers) {
      this.scene.remove(layer);
      layer.traverse(m => {
        if (m.isInstancedMesh) m.dispose();
        if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
        for (const mat of mats) {
          if (!mat) continue;
          if (mat.map && !mat.map.userData?.shared) mat.map.dispose();
          if (!mat.userData?.shared) mat.dispose();
        }
      });
    }
    this.arena = null;
    for (const entry of this.bridgeVisuals ?? []) {
      this._clearBridgeDebris(entry);
      this._clearBridgePlanks(entry);
      for (const m of entry.ruinedExtra ?? []) {
        this.scene.remove(m);
        m.geometry?.dispose();
        if (m.material && m.material !== this.waterMat) m.material.dispose();
      }
      if (entry.bar) {
        this.scene.remove(entry.bar);
        entry.bar.material?.map?.dispose();
        entry.bar.material?.dispose();
      }
    }
    this.bridgeVisuals = [];
    this.terrainLayers.length = 0;
    for (const rec of this.meshMap.values()) this.disposeEntity(rec);
    this.meshMap.clear();
    this.unitBatches.reset();
    this.healthBarBatch?.reset();
    entitySync.disposeHeadlightBatch(this, { keepMaterial: true });
    for (const ring of this.markerPool) {
      this.scene.remove(ring);
      this.disposeModel(ring);
    }
    this.markerPool.length = 0;
    this._bzItem = null; this._bzTick = -999; // 建造蒙版重建（tickCount 回绕防陈旧蒙版）
    this.trailMap.clear();
    this.projMeshMap?.clear();
    this.projPool?.forEach(m => { m.visible = false; });
    this.lastFogTick = -1;
    for (const m of this.crateMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.crateMeshes?.clear();
    for (const m of this.zoneRings ?? []) { this.scene.remove(m); this.disposeModel(m); }
    if (this.zoneRings) this.zoneRings.length = 0;
    if (this.powerAimRing) this.powerAimRing.visible = false;
    if (this.superAimRing) this.superAimRing.visible = false;
    if (this.ghostLinkGroup) this.ghostLinkGroup.visible = false;
    if (this.hoverRing) this.hoverRing.visible = false;
    if (this.hoverRangeRing) this.hoverRangeRing.visible = false;
    for (const r of this.rrPool || []) { if (r?.g) r.g.visible = false; }
    if (this.buildZonePlane) {
      this.buildZonePlane.visible = false;
      if (this._bzW !== world.w || this._bzH !== world.h) {
        this.scene.remove(this.buildZonePlane);
        this.buildZonePlane.geometry?.dispose();
        this.buildZonePlane.material?.dispose();
        this.buildZoneTex?.dispose();
        this.buildZonePlane = null;
        this.buildZoneTex = null;
        this.buildZoneCv = null;
      }
    }
    for (const r of this.rallyPool || []) { r.line.visible = r.beacon.visible = false; }
    if (this.formationGroup) {
      this.scene.remove(this.formationGroup);
      this.disposeModel(this.formationGroup);
      this.formationGroup = null;
      this.formationLine = null;
      this.formationArcLine = null;
      this.formationArrow = null;
      this.formationSlots = null;
    }
    for (const m of this.pingMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.pingMeshes?.clear();
    for (const m of this.smokeMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.smokeMeshes?.clear();
    for (const m of this.dangerPool ?? []) {
      this.scene.remove(m.g);
      this.disposeModel(m.g);
      if (m.labelSp) {
        this.scene.remove(m.labelSp);
        m.labelSp.material?.map?.dispose();
        m.labelSp.material?.dispose();
      }
    }
    if (this.dangerPool) this.dangerPool.length = 0;
    if (this.qGroup) {
      for (const l of this._qLinePool || []) {
        this.qGroup.remove(l);
        l.geometry?.dispose();
      }
      for (const m of this._qRingPool || []) this.qGroup.remove(m);
      for (const m of this._qDotPool || []) this.qGroup.remove(m);
      if (this._qLinePool) this._qLinePool.length = 0;
      if (this._qRingPool) this._qRingPool.length = 0;
      if (this._qDotPool) this._qDotPool.length = 0;
      for (let i = this.qGroup.children.length - 1; i >= 0; i--) {
        const c = this.qGroup.children[i];
        this.qGroup.remove(c);
        if (c.geometry && c.geometry !== this._qWpGeo && c.geometry !== this._qDotGeo) c.geometry.dispose();
        if (c.material && !this._qKeepMats?.has(c.material)) c.material.dispose();
      }
      this._qLastSig = '';
    }
    for (const m of this.wildfireMeshes?.values() ?? []) { this._disposeWildfire(m); }
    this.wildfireMeshes?.clear();
    for (const m of this.stumpMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.stumpMeshes?.clear();
    for (const m of this.mineMeshes?.values() ?? []) { this.scene.remove(m); this.disposeModel(m); }
    this.mineMeshes?.clear();
    if (this.wildfireLight) {
      this.wildfireLight.intensity = 0;
      this.wildfireLight.position.set(0, -100, 0);
    }
    this.wrecksMgr?.reset();
    this.constructRigs?.reset();
    this.floatText?.reset();
    this.strategicIcons?.reset();
    if (this.craterRingPool) for (const item of this.craterRingPool) item.g.visible = false;
    if (this.craterMeshPool) for (const item of this.craterMeshPool) item.g.visible = false;
    if (this.superSpirePool) for (const item of this.superSpirePool) item.g.visible = false;
    if (this.superAftermaths) this.superAftermaths.length = 0;
    if (this.superAftermathPool) for (const item of this.superAftermathPool) item.g.visible = false;
    if (this.burningPatches) this.burningPatches.length = 0;
    if (this.burningPatchPool) for (const item of this.burningPatchPool) item.g.visible = false;
    setBroadcastSpotlightImpl(this, null);
    if (this.supportTetherPool) for (const item of this.supportTetherPool) item.g.visible = false;
    this.livingActors?.reset();
    if (this._livingIconTexCache) {
      for (const tex of this._livingIconTexCache.values()) tex?.dispose?.();
      this._livingIconTexCache.clear();
    }
    this._livingWinCelebrated = false;
    // 回收 GPU InstancedMesh 弹坑/熔岩/履带合批，避免换局后着色器仍采样旧局已释放的 uFogMap
    this.scorchBatch?.dispose();
    this.scorchBatch = null;
    this.moltenBatch?.dispose();
    this.moltenBatch = null;
    this.trackBatch?.dispose();
    this.trackBatch = null;
    this.ambientT = 0;
    if (this.ghostRoot) {
      this.ghostRoot.visible = false;
      this.ensureGhostModel(null);
    }
    disposeWorldFog(this.worldFog);
    this.worldFog = null;
    this.terrainSplat?.tex?.dispose();
    this.terrainSplat = null;
    this.terrainField = null;
    this._snapCam = true;
    this.world = world;
    this.buildFogPlane();
    this.buildGround();
    this.buildWater();
    this.buildDeco();
    if (this.world?.craters?.length) {
      for (const c of this.world.craters) this.spawnScorch(c.x, c.y, Math.min(3.4, c.r * 1.45), false);
    }
    this.scenic?.rebuild(this.world, this.terrainField, this.worldFog?.uniforms, this.terrainEnvUniforms);
    if (this.renderer?.shadowMap?.enabled) this.renderer.shadowMap.needsUpdate = true;
  }

  setTimeOfDay(tod, pinned = true) { this.scenic?.setTimeOfDay(tod, pinned); }
  setWeather(weather, pinned = true) { this.scenic?.setWeather(weather, pinned); }

  setColorblindMode(enabled) {
    const res = applyColorblindPalette(enabled);
    this.strategicIcons?.clearTextureCache?.();
    for (const rec of this.meshMap?.values?.() || []) {
      rec.lastHp = -1;
    }
    return res;
  }

  // 持久弹坑焦痕 + 炽热冷却熔岩核（环形池均自动采样世界坐标迷雾，绝不穿雾）

  stretchBetween(mesh, p1, p2) {
    const mid = this._stretchMid ??= new THREE.Vector3();
    mid.addVectors(p1, p2).multiplyScalar(0.5);
    mesh.position.copy(mid);
    mesh.scale.y = p1.distanceTo(p2);
    mesh.lookAt(p2);
    mesh.rotateX(Math.PI / 2);
  }

  addShake(a, wx = null, wy = null) {
    if (this.lowfx || !(a > 0)) return;
    let eff = a;
    if (Number.isFinite(wx) && Number.isFinite(wy) && this.cam) {
      const r = Math.hypot(wx - this.cam.x, wy - this.cam.y) / Math.max(14, (this.cam.dist || 22) * 0.95);
      eff /= 1 + r * r;
    }
    if (eff >= 0.035) this.trauma = Math.min(1, this.trauma + eff * (1 - this.trauma * 0.35));
  }

  // ---------- PR #41 建造范围全息战术网格（placing 时清晰勾勒 margin-2 可建格网与发光外廓线） ----------

  _getParachuteGeos() { return getOverlayGeos(this, 'parachute'); }
  spawnSuperAftermath(kind, x, y, r = 4.2) { return spawnSuperAftermathImpl(this, kind, x, y, r); }
  syncSuperAftermaths(w, dt = 0) { return syncSuperAftermathsImpl(this, w, dt); }
  spawnBurningPatch(x, y, r = 1.6, duration = 6.5) { return spawnBurningPatchImpl(this, x, y, r, duration); }
  syncBurningPatches(w, dt = 0) { return syncBurningPatchesImpl(this, w, dt); }
  syncSuperChargeSpires(w) { return syncSuperChargeSpiresImpl(this, w); }
  syncSupportTethers(w) { return syncSupportTethersImpl(this, w); }


  getLivingIconTexture(icon, color = '#62f2ff', label = '') {
    if (!this._livingIconTexCache) this._livingIconTexCache = new Map();
    const key = `${icon}|${color}|${label}`;
    const hit = this._livingIconTexCache.get(key);
    if (hit) {
      // LRU 保活
      this._livingIconTexCache.delete(key);
      this._livingIconTexCache.set(key, hit);
      return hit;
    }
    const isPill = icon === 'ore' && label;
    const cv = document.createElement('canvas');
    cv.width = isPill ? 180 : 128;
    cv.height = isPill ? 80 : 128;
    const c = cv.getContext('2d');
    const cx = cv.width / 2, cy = cv.height / 2;

    if (isPill) {
      // 经典 C&C 极简金矿纯数字微牌（例如 $500）
      c.fillStyle = 'rgba(10, 18, 28, 0.88)';
      c.strokeStyle = color;
      c.lineWidth = 4;
      c.beginPath();
      c.roundRect(12, 14, cv.width - 24, cv.height - 28, 24);
      c.fill();
      c.stroke();
      c.font = '800 34px "JetBrains Mono", system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = color;
      c.fillText(label, cx, cy + 1);
    } else {
      // 外圈柔光 + 军工磨砂深色圆章 + 锐利亮边
      const grad = c.createRadialGradient(cx, cy, 24, cx, cy, 58);
      grad.addColorStop(0, 'rgba(8, 18, 30, 0.92)');
      grad.addColorStop(0.76, 'rgba(8, 18, 30, 0.86)');
      grad.addColorStop(1, 'rgba(8, 18, 30, 0)');
      c.fillStyle = grad;
      c.beginPath();
      c.arc(cx, cy, 58, 0, Math.PI * 2);
      c.fill();

      c.save();
      c.shadowColor = color;
      c.shadowBlur = 12;
      c.strokeStyle = color;
      c.lineWidth = 4.5;
      c.beginPath();
      if (icon === 'alert') {
        // 战术菱形警报徽章
        c.moveTo(cx, 16); c.lineTo(112, cy); c.lineTo(cx, 112); c.lineTo(16, cy); c.closePath();
      } else {
        c.arc(cx, cy, 44, 0, Math.PI * 2);
      }
      c.fillStyle = icon === 'alert' ? 'rgba(38, 10, 12, 0.92)' : 'rgba(9, 20, 34, 0.9)';
      c.fill();
      c.stroke();
      c.restore();

      c.fillStyle = color;
      c.strokeStyle = color;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      if (icon === 'speak') {
        // 战术电台喇叭 + 3 条声波弧，清晰传达「谁在说话」
        c.beginPath();
        c.moveTo(35, 55); c.lineTo(48, 55); c.lineTo(64, 41); c.lineTo(64, 87); c.lineTo(48, 73); c.lineTo(35, 73);
        c.closePath();
        c.fill();
        c.lineWidth = 4.6;
        for (const r of [12, 22, 31]) {
          c.beginPath();
          c.arc(66, 64, r, -0.68, 0.68);
          c.stroke();
        }
      } else if (icon === 'alert') {
        // 经典锐利战术感叹号 !
        c.beginPath();
        c.roundRect(cx - 6, 34, 12, 39, 5);
        c.fill();
        c.beginPath();
        c.arc(cx, 88, 7, 0, Math.PI * 2);
        c.fill();
      } else if (icon === 'cheer') {
        // 荣耀五角星 ★
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 27 : 11.5;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath();
        c.fill();
      } else {
        // 清新自然音符 ♪
        c.lineWidth = 5.5;
        c.beginPath();
        c.moveTo(54, 82); c.lineTo(54, 42); c.lineTo(82, 36); c.lineTo(82, 74);
        c.stroke();
        c.beginPath(); c.ellipse(46, 82, 10, 7.5, -0.35, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(74, 74, 10, 7.5, -0.35, 0, Math.PI * 2); c.fill();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    const MAX_LIVING_ICON_TEX = 48;
    while (this._livingIconTexCache.size >= MAX_LIVING_ICON_TEX) {
      const oldestKey = this._livingIconTexCache.keys().next().value;
      const oldestTex = this._livingIconTexCache.get(oldestKey);
      this._livingIconTexCache.delete(oldestKey);
      oldestTex?.dispose?.();
    }
    this._livingIconTexCache.set(key, tex);
    return tex;
  }

  livingContext(soundOverride = null) {
    let ctx = this._livingCtx;
    if (!ctx) {
      ctx = {
        world: this.world, particles: this.particles, flock: this.flock, waterRipples: this.waterRipples,
        sound: null, drama: null, cam: null, animTime: 0,
        groundAt: (x, z) => (this.terrainField ? Math.max(0, this.terrainField.heightAt(x, z)) : 0),
        isNearCam: (x, z, r = 28) => Math.hypot(x - (this.viewCam?.x ?? this.cam?.x ?? 48), z - (this.viewCam?.y ?? this.cam?.y ?? 48)) <= r,
      };
      this._livingCtx = ctx;
    }
    ctx.world = this.world; ctx.particles = this.particles; ctx.flock = this.flock; ctx.waterRipples = this.waterRipples;
    ctx.sound = soundOverride || this.sound || null; ctx.drama = this.drama || null;
    ctx.cam = this.viewCam || this.cam || null; ctx.animTime = this.animTime;
    return ctx;
  }

  pokeWorldAt(wx, wy, sound = null) {
    if (!this.livingActors) return null;
    return this.livingActors.pokeAt(wx, wy, this.livingContext(sound));
  }

  // PR #32 潜伏反装甲地雷 3D 模型同步（深钢蛛式雷盘 + 脉动阵营警示 LED + 友军柔和感应圈，严格遵循潜伏可见性）

  _ensureCamCtrl() {
    if (!this.camCtrl) {
      this.camCtrl = new RtsCameraController(this.cam3, this.cam, { baseFov: 45, horizRatio: 0.62, elevRatio: 0.8 });
    } else {
      this.camCtrl.cam3 = this.cam3;
      this.camCtrl.target = this.cam;
    }
    return this.camCtrl;
  }

  snapCamera() {
    const ctrl = this._ensureCamCtrl();
    this.viewCam = ctrl.snap(this.cam, { syncCamera: true });
    this._snapCam = false;
  }

  triggerImpactPunch(amount = 0.8) {
    const ctrl = this._ensureCamCtrl();
    ctrl.triggerImpactPunch(amount);
    this.impactPunch = ctrl.impactPunch;
  }

  // V47 关键剧情/Boss 二阶段平滑运镜聚焦（玩家手动拖屏立即让位，绝不抢镜头）
  focusTarget(wx, wy, dur = 2.2) {
    const ctrl = this._ensureCamCtrl();
    ctrl.focusTarget(wx, wy, dur);
    this._camFocus = ctrl._focus;
  }

  cancelCameraFocus() {
    this.camCtrl?.cancelFocus();
    this._camFocus = null;
  }

  // ---------- 相机（委托 L2 RtsCameraController：指数阻尼 + 震屏 + FOV 冲击拳 + 光照与环境时间同步） ----------
  updateCamera() {
    const ctrl = this._ensureCamCtrl();
    ctrl.target = this.cam;
    if (this.viewCam) ctrl.view = this.viewCam;
    ctrl.trauma = this.trauma ?? 0;
    ctrl.impactPunch = this.impactPunch ?? 0;
    ctrl._focus = this._camFocus ?? null;

    const pose = ctrl.update(this.frameDt, { snap: !!this._snapCam });
    this._snapCam = false;
    this.viewCam = ctrl.view;
    this.trauma = ctrl.trauma;
    this.impactPunch = ctrl.impactPunch;
    this._camFocus = ctrl._focus;

    const { x, y, px, pz } = pose;
    // 电影级斜阳角度（随晨光/晴昼/暮色/夜战实时切换太阳方位，拉出立体阴影）
    const [sx, sy, sz] = this._sunOffset || [25, 23, 14];
    const shSpan = Math.min(48, Math.max(28, Math.round((this.viewCam?.dist ?? 30) * 1.15)));
    if (this.sun?.shadow?.camera && Math.abs((this._shadowSpan || 34) - shSpan) >= 2) {
      this._shadowSpan = shSpan; const sc = this.sun.shadow.camera;
      sc.left = sc.bottom = -shSpan; sc.right = sc.top = shSpan; sc.updateProjectionMatrix();
    }
    const tx = ((this._shadowSpan || 34) * 2) / (this.quality?.shadowSize || 2048);
    const snapX = Math.round(x / tx) * tx, snapZ = Math.round(y / tx) * tx;
    this.sun?.position.set(snapX + sx, sy, snapZ + sz); this.sunTarget?.position.set(snapX, 0, snapZ);
    this.rim?.position.set(x - sx * 0.9, Math.max(12, sy * 0.68), y - sz * 1.1); this.fill?.position.set(px, 20, pz); this.sky?.position.copy(this.cam3.position);
    if (this.worldFog) this.worldFog.uniforms.uFogTime.value = this.animTime ?? 0;
    if (this.waterMat && !this.game.paused) this.waterMat.uniforms.uTime.value += this.frameDt;
    // 云影缓慢漂移（暂停时冻结）
    if (this.cloudMat && !this.game.paused) {
      this.cloudMat.map.offset.x += this.frameDt * 0.0035;
      this.cloudMat.map.offset.y += this.frameDt * 0.0012;
    }
  }

  screenToTile(px, py, camera = this.cam3) {
    return this._ensureCamCtrl().screenToWorld(px, py, this.vw, this.vh, { groundY: 0, camera });
  }

  getCachedItemIcon(item) {
    const paint = this.world?.paint?.(this.world.localSide);
    if (!paint) return null;
    return this.iconCache.get(`${paint}:${item}`) || null;
  }

  // ---------- 3D 影棚级肖像图标快照（高对比三点布光 + 微倾英雄视角） ----------
  getItemIcon(item) {
    const paint = this.world.paint(this.world.localSide);
    const key = `${paint}:${item}`;
    if (this.iconCache.has(key)) return this.iconCache.get(key);
    if (!this.iconR) {
      this.iconR = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.iconR.debug.checkShaderErrors = false;
      this.iconR.setSize(192, 144);
      this.iconR.toneMapping = THREE.ACESFilmicToneMapping;
      this.iconR.toneMappingExposure = 1.16;
      this.iconScene = new THREE.Scene();
      this.iconScene.add(new THREE.HemisphereLight(0xc2d8ec, 0x2a2d28, 1.15));
      const keyLight = new THREE.DirectionalLight(0xfff2dc, 2.85);
      keyLight.position.set(2.4, 3.8, 2.0);
      this.iconScene.add(keyLight);
      const rim = new THREE.DirectionalLight(0x9ac6e4, 1.05);
      rim.position.set(-2.6, 1.8, -2.4);
      this.iconScene.add(rim);
      const fill = new THREE.DirectionalLight(0xdfba92, 0.58);
      fill.position.set(-1.6, 0.8, 2.6);
      this.iconScene.add(fill);
      this.iconCam = new THREE.PerspectiveCamera(34, 192 / 144, 0.1, 50);
    }
    const UPGRADE_ICON = { ap: 'radar', composite: 'radar', engine: 'radar', mining: 'refinery', super: 'npower' };
    const isUnit = !!UNITS[item];
    const modelItem = isUnit ? item : (BUILDINGS[item] ? item : (UPGRADE_ICON[item] || 'radar'));
    const def = UNITS[modelItem] || BUILDINGS[modelItem];
    const model = isUnit ? buildUnitModel(modelItem, paint) : buildBuildingModel(modelItem, paint);
    if (model.userData?.shieldDome) model.userData.shieldDome.visible = false;
    if (isUnit) model.rotation.y = 0.28;
    const heroSpan = { titan: 1.56, apoc: 1.40, kirov: 2.15, carrier: 2.30, gunship: 1.32 }[modelItem] ?? 0.96;
    const span = isUnit ? heroSpan : Math.max(def.w, def.h) * 0.78 + 0.32;
    const d = span * 1.84;
    this.iconCam.position.set(d * 0.78, d * 0.54, d * 0.76);
    this.iconCam.lookAt(0, span * 0.24, 0);
    this.iconScene.add(model);
    this.iconR.render(this.iconScene, this.iconCam);
    const lost = !!this.iconR.getContext?.()?.isContextLost?.();
    const url = lost ? '' : this.iconR.domElement.toDataURL();
    this.iconScene.remove(model);
    this.disposeModel(model);
    if (url) this.iconCache.set(key, url);
    scheduleIconRDispose(this);
    return url;
  }

  // ---------- V114 WebGL 上下文丢失/恢复守护 ----------
  handleContextLost(e) {
    e?.preventDefault?.();
    if (this.contextLost) return;
    this.contextLost = true;
    if (this.game) {
      this.game._pausedBeforeGlLoss = !!(this.game.paused && !this.game._bgAutoPaused);
      this.game.paused = true;
    }
    const banner = typeof document !== 'undefined' ? document.getElementById('glContextBanner') : null;
    if (banner) banner.hidden = false;
  }

  handleContextRestored() {
    this.contextLost = false;
    const banner = typeof document !== 'undefined' ? document.getElementById('glContextBanner') : null;
    if (banner) banner.hidden = true;
    if (this.game && this.game._pausedBeforeGlLoss !== undefined) {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') this.game._bgAutoPaused = false;
      this.game.paused = !!this.game._pausedBeforeGlLoss || !!this.game._bgAutoPaused;
      delete this.game._pausedBeforeGlLoss;
    }
    // Rebuild GPU-only PMREM environment & shadow FBOs invalidated by WebGL context loss
    if (this._envCache instanceof Map) { for (const rt of this._envCache.values()) rt?.dispose?.(); this._envCache.clear(); }
    else this._envCache = new Map();
    if (this.sun?.shadow?.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    if (this.scene) this.scene.environment = null;
    this._envTod = null;
    if (this.quality?.envMap !== false) { try { this.buildEnvironment(this.scenic?.tod || 'day'); } catch (_) {} }
    if (this.worldFog?.tex) this.worldFog.tex.needsUpdate = true;
    if (this.terrainSplat?.tex) this.terrainSplat.tex.needsUpdate = true;
    if (this.buildZoneTex) this.buildZoneTex.needsUpdate = true;
    if (this.renderer?.shadowMap) this.renderer.shadowMap.needsUpdate = true;
    this.lastFogTick = -1;
    try { this.resize?.(); } catch (_) {}
    if (!(this.cv?.clientWidth > 0) && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => this.resize?.());
  }

  destroy() {
    this._destroyed = true;
    const dom = this.cv || this.renderer?.domElement;
    if (dom) {
      if (this._onContextLost) dom.removeEventListener('webglcontextlost', this._onContextLost);
      if (this._onContextRestored) dom.removeEventListener('webglcontextrestored', this._onContextRestored);
    }
    this.cancelCameraFocus?.();
    this._camFocus = null;
    if (this._envCache instanceof Map) {
      for (const rt of this._envCache.values()) rt?.dispose?.();
      this._envCache.clear();
    } else {
      this._envCache = new Map();
    }
    if (this.meshMap?.size) {
      for (const [id, rec] of [...this.meshMap.entries()]) {
        this.livingActors?.unbindEntity?.(id);
        this.disposeEntity?.(rec);
      }
      this.meshMap.clear();
    }
    if (this.meshedFx?.size) {
      for (const f of [...this.meshedFx]) {
        this.disposeFxMesh?.(f);
        f._mesh = null;
      }
      this.meshedFx.clear();
    }
    if (this.terrainLayers?.length) {
      for (const layer of this.terrainLayers) {
        this.scene?.remove?.(layer);
        layer.traverse?.(m => {
          if (m.isInstancedMesh) m.dispose?.();
          if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose?.();
          const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
          for (const mat of mats) {
            if (!mat) continue;
            if (mat.map && !mat.map.userData?.shared) mat.map.dispose?.();
            if (!mat.userData?.shared) mat.dispose?.();
          }
        });
      }
      this.terrainLayers.length = 0;
    }
    for (const entry of this.bridgeVisuals ?? []) {
      this._clearBridgeDebris?.(entry);
      this._clearBridgePlanks?.(entry);
      for (const m of entry.ruinedExtra ?? []) {
        this.scene?.remove?.(m);
        m.geometry?.dispose?.();
        if (m.material && m.material !== this.waterMat) m.material.dispose?.();
      }
      if (entry.bar) {
        this.scene?.remove?.(entry.bar);
        entry.bar.material?.map?.dispose?.();
        entry.bar.material?.dispose?.();
      }
    }
    if (this.bridgeVisuals) this.bridgeVisuals.length = 0;
    if (this.sky) {
      this.scene?.remove?.(this.sky);
      this.sky.geometry?.dispose?.();
      this.skyMat?.dispose?.();
      this.sky = this.skyMat = null;
    }
    if (this.cloudMesh) {
      this.scene?.remove?.(this.cloudMesh);
      this.cloudMesh.geometry?.dispose?.();
      this.cloudMat?.map?.dispose?.();
      this.cloudMat?.dispose?.();
      this.cloudMesh = this.cloudMat = null;
    }
    if (this.ghostRoot) {
      this.ensureGhostModel?.(null); this.disposeModel?.(this.ghostRoot); this.scene?.remove?.(this.ghostRoot);
      this.ghostHoloMat?.dispose?.(); this.ghostRoot = this.ghostHoloMat = null;
    }
    if (this.buildZonePlane) {
      this.scene?.remove?.(this.buildZonePlane); this.buildZonePlane.geometry?.dispose?.(); this.buildZonePlane.material?.dispose?.();
      this.buildZoneTex?.dispose?.(); this.buildZonePlane = this.buildZoneTex = this.buildZoneCv = null;
    }
    if (this.worldFog) {
      disposeWorldFog(this.worldFog);
      this.worldFog = null;
    }
    if (this.terrainSplat) {
      this.terrainSplat.tex?.dispose?.();
      this.terrainSplat = null;
    }
    this.scenic?.dispose?.();
    this.scenic = null;
    this.unitBatches?.reset?.();
    this.healthBarBatch?.dispose?.();
    this.healthBarBatch = null;
    entitySync.disposeHeadlightBatch(this);
    this.debris?.dispose?.();
    this.flock?.dispose?.();
    this.casings?.dispose?.();
    this.waterRipples?.dispose?.();
    this.wrecksMgr?.dispose?.();
    this.constructRigs?.reset?.();
    this.floatText?.dispose?.();
    if (this.skyBirds?.length) { this.skyBirds.forEach(b => { this.scene?.remove?.(b.g); this.disposeModel?.(b.g); }); this.skyBirds = []; }
    this.sun?.shadow?.map?.dispose?.();
    this.strategicIcons?.dispose?.();
    this.particles?.dispose?.();
    this.particles = null;
    this.postfx?.dispose?.();
    this.postfx = null;
    this.scorchBatch?.dispose();
    this.scorchBatch = null;
    this.moltenBatch?.dispose();
    this.moltenBatch = null;
    this.trackBatch?.dispose();
    this.trackBatch = null;
    helpers.disposeRendererAuxiliaryResources(this);
    this.geoPool?.dispose?.();
    this.disposables?.disposeAll?.();
    this.headlightGeo?.dispose?.();
    this.searchlightGeo?.dispose?.();
    for (const texKey of [
      'contactTex', 'scorchTex', 'moltenTex', 'trackTex', 'headlightTex',
      'radarSweepTex', 'reticleTex', 'hitGlowTex',
      '_offlineBoltTex', '_repairWrenchTex', '_exposedEyeTex', '_crateBeamTex',
    ]) {
      this[texKey]?.dispose?.();
      this[texKey] = null;
    }
    if (this._stanceBadgeTexCache instanceof Map) {
      for (const tex of this._stanceBadgeTexCache.values()) tex?.dispose?.();
      this._stanceBadgeTexCache.clear();
    }
    if (this._livingIconTexCache instanceof Map) {
      for (const tex of this._livingIconTexCache.values()) tex?.dispose?.();
      this._livingIconTexCache.clear();
    }
    if (this._iconDisposeTimer) { clearTimeout(this._iconDisposeTimer); this._iconDisposeTimer = null; }
    if (this.iconR) {
      try { this.iconR.forceContextLoss?.(); this.iconR.dispose?.(); } catch (_) { /* noop */ }
      this.iconR = null;
      this.iconScene = null;
      this.iconCam = null;
    }
    try { this.renderer?.forceContextLoss?.(); this.renderer?.dispose?.(); } catch (_) { /* noop */ }
    if (dom?.parentNode) dom.parentNode.replaceChild(dom.cloneNode(false), dom);
  }

  // ---------- 主渲染 ----------

  // ---------- 子系统委托（worldScenery / entitySync / fxSync / tacticalHelpers） ----------
  buildDeco() { return scenery.buildDeco(this); }
  buildBridges(w) { return scenery.buildBridges(this, w); }
  _getBridgePlankGeo() { return scenery._getBridgePlankGeo(this); }
  _clearBridgeDebris(entry) { return scenery._clearBridgeDebris(this, entry); }
  _clearBridgePlanks(entry) { return scenery._clearBridgePlanks(this, entry); }
  _spawnBridgeFloatingPlanks(entry) { return scenery._spawnBridgeFloatingPlanks(this, entry); }
  syncBridges() { return scenery.syncBridges(this); }
  _getCraterTex() { return scenery._getCraterTex(this); }
  syncPersistentCraters(w) { return scenery.syncPersistentCraters(this, w); }
  _disposeWildfire(g) { return scenery._disposeWildfire(this, g); }
  syncOreDepletion(force = false) { return scenery.syncOreDepletion(this, force); }
  syncWildfiresAndWrecks() { return scenery.syncWildfiresAndWrecks(this); }

  syncEntities() { return entitySync.syncEntities(this); }
  upgradeLoadedGlbEntities() { return entitySync.upgradeLoadedGlbEntities(this); }
  disposeModel(model, sharedMaterials = null) { return entitySync.disposeModel(this, model, sharedMaterials); }
  createBuildFx(e, rec) { return entitySync.createBuildFx(this, e, rec); }
  disposeBuildFx(rec) { return entitySync.disposeBuildFx(this, rec); }
  disposeEntity(rec) { return entitySync.disposeEntity(this, rec); }
  flashEntity(rec, intensity, side) { return entitySync.flashEntity(this, rec, intensity, side); }

  ensureHitGlowTex() { return fxSync.ensureHitGlowTex(this); }
  spawnMachRing(x, y, z, yaw, colorHex = 0x52f2ff) { return fxSync.spawnMachRing(this, x, y, z, yaw, colorHex); }
  scheduleSecondaryBooms(x, y, bw, bh) { return fxSync.scheduleSecondaryBooms(this, x, y, bw, bh); }
  syncProjectiles() { return fxSync.syncProjectiles(this); }
  syncFx() { return fxSync.syncFx(this); }
  spawnScorch(x, y, radius = 1.2, hot = true) { return fxSync.spawnScorch(this, x, y, radius, hot); }
  stampTrack(x, y, dir, scale = 0.85, opts = null) { return fxSync.stampTrack(this, x, y, dir, scale, opts); }
  syncAmbient() { return fxSync.syncAmbient(this); }
  disposeFxMesh(f) { return fxSync.disposeFxMesh(this, f); }
  spawnStunArc(x, y, baseY = 0.25) { return fxSync.spawnStunArc(this, x, y, baseY); }

  syncBuildZone(item) { return helpers.syncBuildZone(this, item); }
  syncMarkers() { return helpers.syncMarkers(this); }
  syncFormationPreview() { return helpers.syncFormationPreview(this); }
  syncHelpers() { return helpers.syncHelpers(this); }
  syncQueueLines(game, w) { return helpers.syncQueueLines(this, game, w); }
  syncRangeRings(game, w) { return helpers.syncRangeRings(this, game, w); }
  syncCraterCoverOverlay(game, w) { return helpers.syncCraterCoverOverlay(this, game, w); }
  syncTeamPings() { return helpers.syncTeamPings(this); }
  syncSmokeClouds() { return helpers.syncSmokeClouds(this); }
  syncDangerTelegraphs() { return helpers.syncDangerTelegraphs(this); }
  syncMines(w, groundAt) { return helpers.syncMines(this, w, groundAt); }

  // ---------- 主渲染管线（L2 SystemPipeline 有序驱动） ----------
  render() {
    if (this.contextLost) return;
    const now = performance.now();
    this.frameDt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    const rawDt = this.game.paused ? 0 : this.frameDt;
    if (rawDt > 0 && (this.hitStopT || 0) > 0) {
      this.hitStopT = Math.max(0, this.hitStopT - rawDt);
      this.animDt = rawDt * 0.14;
    } else {
      this.animDt = rawDt;
    }
    this.postfx?.update?.(rawDt);
    this.animTime = (this.animTime ?? 0) + this.animDt;
    if (!this.renderPipeline) this.renderPipeline = createRenderPipeline();
    this.renderPipeline.runAll({ renderer: this, now });
  }

  _getCrateBeamTex() {
    if (this._crateBeamTex) return this._crateBeamTex;
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = 8; cv.height = 128;
    const c = cv.getContext('2d');
    const gr = c.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255, 255, 255, 0)');
    gr.addColorStop(0.28, 'rgba(255, 255, 255, 0.32)');
    gr.addColorStop(0.75, 'rgba(255, 255, 255, 0.92)');
    gr.addColorStop(1, 'rgba(255, 255, 255, 1)');
    c.fillStyle = gr;
    c.fillRect(0, 0, 8, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.shared = true;
    this._crateBeamTex = tex;
    return tex;
  }

  // M5 3D 中场补给箱 / 扫描圈 / 燃烧区 / 直播焦点信标（委托至 battlefieldOverlays.js）
  syncCratesAndZones() { return syncCratesAndZonesImpl(this); }
  setBroadcastSpotlight(spec) { return setBroadcastSpotlightImpl(this, spec); }
  // M6 运行时无刷新切换高/中/低画质档位（立即更新 DPR、阴影、后处理 MSAA、云影与粒子预算）
  setQuality(tier) {
    const q = resolveEffectiveQuality(tier);
    this.qualityTier = q.id;
    this.quality = q;
    this.lowfx = q.id === 'low' || (!q.shadows && !q.envMap);
    this.dynLevel = 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dprCap));
    this.renderer.shadowMap.enabled = q.shadows;
    this.postfx?.setQuality(q.postfx, q.msaa);
    applyMobileRenderProfile(this);
    if (this.sun) {
      this.sun.castShadow = q.shadows;
      if (this.sun.shadow.mapSize.x !== q.shadowSize) {
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
        this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (q.envMap && !this.scene.environment) this.updateEnvironmentForTod(this.scenic?.tod || 'day');
    if (!q.envMap && this.scene.environment) this.scene.environment = null;
    if (q.clouds && !this.cloudMesh) this.buildClouds();
    if (this.cloudMesh) this.cloudMesh.visible = q.clouds;
    if (this.particles) { this.particles.budget = q.particleBudget; this.particles.setBudgetFactor(1); }
    this.resize();
  }

  resize() {
    const w = this.cv?.clientWidth || 0;
    const h = this.cv?.clientHeight || 0;
    if (!(w > 0 && h > 0)) return;
    this.vw = w; this.vh = h;
    this.renderer.setSize(w, h, false);
    this.cam3.aspect = w / h;
    this.cam3.updateProjectionMatrix();
    this.postfx?.resize(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.particles?.setViewScale(h * this.renderer.getPixelRatio(), 45);
  }
}

