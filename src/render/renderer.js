// Three.js 3D 渲染器：透视相机 + HDR 后处理（Bloom/ACES/晕影/颗粒）+ 粒子特效 + 程序化环境
// 地表/迷雾为 Canvas 贴图（与 sim 瓦片同步），水面/天空为程序着色器，实体为真实 3D 网格

import * as THREE from '../../vendor/three.module.min.js';
import { T, UNITS, BUILDINGS, WEAPONS, ECON } from '../config.js';
import { visibleToPlayer } from '../sim/visibility.js';
import { UnitBatches } from './unitBatches.js';
import { buildUnitModel, buildBuildingModel, makeTree, makeTree2, makeRock, makeOre, makeCrate, makeBarrel, makeSandbags, makeWreck, SIDE_COLORS } from './models.js';
import { PostFX } from './postfx.js';
import { Particles } from './particles.js';
import { animateFalcon } from './falcon.js';
import { RiftScene, syncRiftBar } from './riftScene.js';
import { PAINT_HEX } from '../sim/roster.js';

export { SIDE_COLORS };

const TERRAIN = {
  grass: ['#41603f', '#3d5c3b', '#456644', '#3a5638'],
  ore: '#5f4d2e',
  rock: '#55565f',
  water: '#10283e',
};
const TOP_Y = { yard: 1.5, power: 1.2, npower: 1.35, refinery: 1.1, barracks: 1.0, factory: 1.2, radar: 1.4, laser: 1.0, sam: 1.0, railgun: 1.0, repair: 1.0, outpost: 1.4, tesla: 1.1 };
const FLY_Y = { ghost: 1.05, reaper: 1.45, kirov: 2.2, gunship: 1.6, carrier: 2.8 }; // 与 models.js 保持一致
// 履带/轮式载具行驶时悬挂晃动
const TRACKED = new Set(['cheetah', 'tyrant', 'hunter', 'mlrs', 'longsword', 'harvester', 'mcv', 'apoc', 'prism', 'mirage']);

// 确定性哈希（地形纹理需要可复现的噪声）
function hash2(x, y, k = 0) {
  let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 双线性插值 value noise（平滑宏观色调，消除方块感）
function vnoise(x, y, k = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const s = t => t * t * (3 - 2 * t);
  const fx = s(x - x0), fy = s(y - y0);
  const a = hash2(x0, y0, k), b = hash2(x0 + 1, y0, k);
  const c = hash2(x0, y0 + 1, k), d = hash2(x0 + 1, y0 + 1, k);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function contactTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#030810df'); g.addColorStop(.47, '#03112195'); g.addColorStop(1, '#00000000');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

function soil(c, size, px, w) {
  const image = c.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const coarse = vnoise(x / 61, y / 61, 7), fine = vnoise(x / 11, y / 11, 3);
      const earth = Math.min(1, Math.max(0, (coarse * .63 + fine * .26 + vnoise(x / 4, y / 4, 71) * .11 - .4) * 3.8));
      const grain = (hash2(x, y) - .5) * 23 + (fine - .5) * 23 + (vnoise(x / 142, y / 142, 6) - .5) * 40;
      image.data[i] = 65 + earth * 51 + grain;
      image.data[i + 1] = 92 + earth * 12 + grain;
      image.data[i + 2] = 79 + earth * 4 + grain;
      image.data[i + 3] = 255;
    }
  }
  c.putImageData(image, 0, 0);
  if (!w.rift) return;
  // 科幻能量导轨：连接三座星核平台，形成整体竞技场视觉脉络
  const [s0, s1, s2] = w.rift.sites;
  c.save();
  for (const [a, b] of [[s0, s1], [s0, s2]]) {
    c.strokeStyle = 'rgba(20, 38, 52, 0.72)';
    c.lineWidth = px * 0.78;
    c.beginPath(); c.moveTo(a.x * px, a.y * px); c.lineTo(b.x * px, b.y * px); c.stroke();
    c.strokeStyle = 'rgba(72, 218, 255, 0.28)';
    c.lineWidth = Math.max(2, px * 0.14);
    c.beginPath(); c.moveTo(a.x * px, a.y * px); c.lineTo(b.x * px, b.y * px); c.stroke();
  }
  c.restore();
  for (const p of w.rift.sites) {
    c.save(); c.translate(p.x * px, p.y * px);
    const shade = c.createRadialGradient(0, 0, 4 * px, 0, 0, 5.8 * px);
    shade.addColorStop(0, '#081a24ea'); shade.addColorStop(.36, '#14212a96'); shade.addColorStop(1, '#222d3000');
    c.fillStyle = shade; c.fillRect(-6 * px, -6 * px, 12 * px, 12 * px);
    c.rotate(Math.PI / 4);
    for (let i = 0; i < 4; i++) {
      const road = c.createLinearGradient(0, 4 * px, 0, 14 * px);
      road.addColorStop(0, '#61717b'); road.addColorStop(1, '#555f6200');
      c.fillStyle = road; c.fillRect(-1.65 * px, 4 * px, 3.3 * px, 10 * px);
      for (let j = 0; j < 9; j++) {
        c.globalAlpha = 1 - j / 9;
        const y = (4 + j) * px;
        c.fillStyle = '#18243173'; c.fillRect(-px * 1.65, y, px * 3.3, 1);
        c.fillStyle = '#c0ccce80'; c.fillRect(-1, y + 3, 2, px * .4);
        for (const s of [-1, 1]) {
          c.fillStyle = '#222b3270'; c.fillRect(px * 1.62 * s, y, s * 2, px);
          c.fillStyle = '#eeac54'; c.fillRect(px * 1.48 * s, y + 1, s, px * .75);
          c.fillStyle = '#16232e54'; c.fillRect(px * .83 * s, y, s * 3, px);
        }
      }
      c.globalAlpha = 1; c.rotate(Math.PI / 2);
    }
    c.restore();
  }
}

export class Renderer {
  constructor(canvas, world, camera, game) {
    this.cv = canvas;
    this.world = world;
    this.cam = camera;      // {x, y(目标点瓦片), dist, yaw}
    this.game = game;
    this.meshMap = new Map(); // id → {group, bar, ring, topY, kind, ...}
    this.boomLights = [];
    this.markerPool = [];
    this.meshedFx = new Set();
    this.fpsN = 0;
    this.contactTex = contactTexture();
    this.iconCache = new Map();
    this.lastFogTick = -1;
    this.lastT = performance.now();
    this.trauma = 0;        // 相机震动能量
    this.trailMap = new Map(); // 弹道对象 → 上一帧位置（烟迹用）

    // ?lowfx：低负载模式（弱机/无头验证），关阴影/后处理降分辨率
    const lowfx = new URLSearchParams(location.search).has('lowfx');
    this.lowfx = lowfx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowfx });
    this.renderer.setPixelRatio(lowfx ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !lowfx;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; // 色调映射在后处理里做 ACES

    this.scene = new THREE.Scene();
    this.unitBatches = new UnitBatches(this.scene, this.contactTex);
    this.scene.background = new THREE.Color(0x0d1117);
    this.scene.fog = new THREE.FogExp2(0x93a8bc, 0.0042);

    this.cam3 = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    this.ray = new THREE.Raycaster();

    // 灯光：天空半球 + 平行光（投影）+ 相机侧补光
    this.scene.add(new THREE.HemisphereLight(0xbcd3ea, 0x3a4531, 0.9));
    this.scene.add(new THREE.AmbientLight(0x46525e, 0.32));
    this.fill = new THREE.DirectionalLight(0xbfd4e8, 0.45);
    this.scene.add(this.fill);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    this.sun.castShadow = !lowfx;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.far = 140;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sun, this.sunTarget);
    this.sun.target = this.sunTarget;

    this.terrainLayers = []; // 世界地形层（setWorld 换绑时整体重建）
    this.buildSky();
    this.buildEnvironment();
    this.buildGround();
    this.buildWater();
    this.buildClouds();
    this.buildFogPlane();
    this.buildDeco();
    this.buildGhost();

    this.particles = new Particles(this.scene, this.lowfx ? 0.45 : 1); // 低配：粒子预算 45% + 环境粒子抽稀
    this.particles.setCamera(this.cam3);
    this.postfx = new PostFX(this.renderer, lowfx);

    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 14, 1.8);
      l.visible = false;
      this.scene.add(l);
      this.boomLights.push(l);
    }

    this.resize();
  }

  // ---------- 天空穹顶 ----------
  buildSky() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uSun: { value: new THREE.Vector3(0.45, 0.72, 0.2).normalize() } },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uSun;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 horizon = vec3(0.64, 0.74, 0.83);
          vec3 zenith = vec3(0.18, 0.32, 0.53);
          vec3 col = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
          // 地平线以下压暗成深灰蓝，避免地图边缘出现刺眼亮洞
          col = mix(vec3(0.09, 0.13, 0.18), col, smoothstep(-0.25, 0.02, d.y));
          float sd = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.0, 0.85, 0.55) * (pow(sd, 400.0) * 1.6 + pow(sd, 10.0) * 0.22) * smoothstep(-0.1, 0.05, d.y);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 14), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  // ---------- 环境反射（渐变天光 PMREM，赋予金属/漆面真实光泽） ----------
  buildEnvironment() {
    if (this.lowfx) return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const geo = new THREE.SphereGeometry(50, 20, 14);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const zenith = new THREE.Color(0.2, 0.34, 0.56);
      const horizon = new THREE.Color(0.68, 0.77, 0.85);
      const ground = new THREE.Color(0.16, 0.18, 0.16);
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / 50;
        if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(y, 0.7));
        else c.copy(horizon).lerp(ground, Math.min(1, -y * 2.5));
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
    } catch { /* 环境反射失败不影响渲染 */ }
  }

  // ---------- 地表（程序化军事地形贴图 v2） ----------
  buildGround() {
    const w = this.world;
    const px = 16, size = w.w * px;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    soil(c, size, px, w);
    const at = (tx, ty) => w.inBounds(tx, ty) ? w.tiles[w.idx(tx, ty)] : T.ROCK;

    for (let ty = 0; ty < w.h; ty++) {
      for (let tx = 0; tx < w.w; tx++) {
        const t = w.tiles[w.idx(tx, ty)];
        const x = tx * px, y = ty * px;
        const h0 = hash2(tx, ty), h1 = hash2(tx, ty, 7), h2 = hash2(tx, ty, 13);
        // 宏观色调起伏：双尺度平滑 value noise（无方块边缘）
        const macro = (vnoise(tx / 6.5, ty / 6.5, 3) - 0.5) * 0.13
          + (vnoise(tx / 2.6, ty / 2.6, 5) - 0.5) * 0.07;

        if (t === T.WATER) {
          c.fillStyle = TERRAIN.water;
          c.fillRect(x, y, px, px);
          continue;
        }
        if (t === T.ROCK) {
          c.fillStyle = TERRAIN.grass[0];
          c.fillRect(x, y, px, px);
          const g = 0.30 + h0 * 0.14 + macro;
          c.fillStyle = `rgb(${Math.floor(84 * g * 3.2)},${Math.floor(85 * g * 3.2)},${Math.floor(94 * g * 3.2)})`;
          c.fillRect(x, y, px, px);
          // 岩石裂纹与高光边
          c.strokeStyle = 'rgba(30,30,36,0.55)';
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(x + h1 * px, y);
          c.lineTo(x + ((h1 * 7) % 1) * px, y + px);
          c.stroke();
          c.fillStyle = 'rgba(200,205,215,0.16)';
          c.fillRect(x, y, px, 2);
        } else if (t === T.ORE) {
          const cx = x + px * (.25 + h1 * .5), cy = y + px * (.25 + h2 * .5);
          const vein = c.createRadialGradient(cx, cy, 0, cx, cy, px * 1.1);
          vein.addColorStop(0, '#312320f2'); vein.addColorStop(.6, '#80553385'); vein.addColorStop(1, '#81491100');
          c.fillStyle = vein; c.fillRect(cx - px * 1.1, cy - px * 1.1, px * 2.2, px * 2.2);
          for (let k = 0; k < 14; k++) {
            const a = hash2(tx, ty, 21 + k) * 6.28, d = hash2(tx, ty, 41 + k) * px * .64;
            c.fillStyle = ['#443429', '#a67941', '#eab453', '#f6d787'][k % 4];
            c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, .4 + h0, 0, Math.PI * 2); c.fill();
          }
        } else if (t === T.TREE) {
          c.fillStyle = TERRAIN.grass[(tx + ty) & 1];
          c.fillRect(x, y, px, px);
          c.fillStyle = 'rgba(20,34,16,0.5)';
          c.beginPath();
          c.arc(x + px / 2, y + px / 2, px * 0.44, 0, 7);
          c.fill();
        } else {
          for (let k = 0; k < 5; k++) {
            const gx = x + hash2(tx, ty, 41 + k) * (px - 1);
            const gy = y + hash2(tx, ty, 51 + k) * (px - 1);
            c.fillStyle = k % 2 ? 'rgba(176,177,100,0.17)' : 'rgba(31,58,52,0.24)';
            c.fillRect(gx, gy, 1, 2);
          }
          if (h2 > 0.88) { // 干土斑
            c.fillStyle = 'rgba(122,102,66,0.3)';
            c.beginPath();
            c.arc(x + h1 * px, y + h0 * px, 2.5 + h2 * 2.4, 0, 7);
            c.fill();
          }
        }

        // 水岸沙边 / 岩脚土边（贴图融合，消除瓦片硬切感）
        if (t !== T.WATER) {
          const nearW = at(tx - 1, ty) === T.WATER || at(tx + 1, ty) === T.WATER || at(tx, ty - 1) === T.WATER || at(tx, ty + 1) === T.WATER;
          if (nearW) {
            c.fillStyle = 'rgba(148,128,86,0.4)';
            if (at(tx - 1, ty) === T.WATER) c.fillRect(x, y, 3, px);
            if (at(tx + 1, ty) === T.WATER) c.fillRect(x + px - 3, y, 3, px);
            if (at(tx, ty - 1) === T.WATER) c.fillRect(x, y, px, 3);
            if (at(tx, ty + 1) === T.WATER) c.fillRect(x, y + px - 3, px, 3);
          }
        }
      }
    }
    // 地图边缘压暗，聚焦战场
    const vg = c.createRadialGradient(size / 2, size / 2, size * 0.42, size / 2, size / 2, size * 0.74);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(6,10,14,0.5)');
    c.fillStyle = vg;
    c.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(w.w, w.h);
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(w.w / 2, 0, w.h / 2);
    ground.receiveShadow = true;
    this.scene.add(ground);
    // 地图外圈暗色海洋/虚空，避免边缘露出生硬底色
    // 真机验证修正：必须用不受光的 Basic 材质——Standard 会被 2.6 强度太阳照成灰蓝（#404b56），背离设计意图
    const surround = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900),
      new THREE.MeshBasicMaterial({ color: 0x0a1118 }),
    );
    surround.rotation.x = -Math.PI / 2;
    surround.position.set(w.w / 2, -0.08, w.h / 2);
    this.scene.add(surround);
    this.terrainLayers.push(ground, surround);
  }

  // ---------- 动态水面（程序波光着色器） ----------
  buildWater() {
    const w = this.world;
    const pos = [], idx = [];
    let n = 0;
    for (let ty = 0; ty < w.h; ty++) {
      for (let tx = 0; tx < w.w; tx++) {
        if (w.tiles[w.idx(tx, ty)] !== T.WATER) continue;
        const x0 = tx, z0 = ty, x1 = tx + 1, z1 = ty + 1;
        pos.push(x0, 0.03, z0, x1, 0.03, z0, x1, 0.03, z1, x0, 0.03, z1);
        idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
        n += 4;
      }
    }
    if (!n) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: /* glsl */`
        varying vec2 vP;
        #include <fog_pars_vertex>
        void main() {
          vP = position.xz;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec2 vP;
        #include <fog_pars_fragment>
        void main() {
          float n = sin(vP.x * 1.9 + uTime * 1.2) * sin(vP.y * 1.6 - uTime * 0.9);
          n += 0.55 * sin(vP.x * 4.1 - uTime * 1.7) * sin(vP.y * 3.3 + uTime * 1.4);
          n += 0.30 * sin((vP.x + vP.y) * 6.0 + uTime * 2.2);
          vec3 col = mix(vec3(0.045, 0.115, 0.20), vec3(0.115, 0.26, 0.38), smoothstep(-0.9, 1.4, n));
          col += smoothstep(0.95, 1.3, n) * vec3(0.28, 0.40, 0.48) * 0.55; // 波尖高光
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
    const water = new THREE.Mesh(geo, mat);
    water.renderOrder = 1;
    this.waterMat = mat;
    this.scene.add(water);
    this.terrainLayers.push(water);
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
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.14, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(this.world.w / 2, 9, this.world.h / 2);
    m.renderOrder = 3;
    this.cloudMat = mat;
    this.scene.add(m);
  }

  buildFogPlane() {
    const w = this.world;
    this.fogCv = document.createElement('canvas');
    this.fogCv.width = w.w;
    this.fogCv.height = w.h;
    this.fogPixels = this.fogCv.getContext('2d').createImageData(w.w, w.h);
    for (let index = 0; index < this.fogPixels.data.length; index += 4) {
      this.fogPixels.data[index] = 9;
      this.fogPixels.data[index + 1] = 22;
      this.fogPixels.data[index + 2] = 36;
    }
    this.fogTex = new THREE.CanvasTexture(this.fogCv);
    this.fogTex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w.w, w.h), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(w.w / 2, 0.05, w.h / 2);
    plane.renderOrder = 4;
    this.scene.add(plane);
    this.terrainLayers.push(plane);
  }

  updateFogTexture() {
    const w = this.world;
    const c = this.fogCv.getContext('2d');
    const img = this.fogPixels;
    for (let i = 0; i < w.fog.length; i++) {
      const f = w.fog[i];
      img.data[i * 4 + 3] = f === 2 ? 0 : f === 1 ? 118 : 228;
    }
    c.putImageData(img, 0, 0);
    this.fogTex.needsUpdate = true;
  }

  // ---------- 地表装饰（实例化，两类树增加自然感） ----------
  buildDeco() {
    const w = this.world;
    const trees = [], trees2 = [], rocks = [], ores = [];
    for (let ty = 0; ty < w.h; ty++)
      for (let tx = 0; tx < w.w; tx++) {
        const t = w.tiles[w.idx(tx, ty)];
        const seed = (tx * 131 + ty * 197) % 100 / 100;
        if (t === T.TREE) {
          (seed > 0.45 ? trees2 : trees).push({ x: tx + 0.3 + seed * 0.4, z: ty + 0.3 + ((seed * 53) % 1) * 0.4, s: 0.8 + seed * 0.5, r: seed * 6.28 });
        }
        else if (t === T.ROCK) rocks.push({ x: tx + 0.5, z: ty + 0.5, s: 0.7 + seed * 0.7, r: seed * 6.28 });
        else if (t === T.ORE && seed > 0.4) ores.push({ x: tx + 0.3 + seed * 0.4, z: ty + 0.3 + ((seed * 53) % 1) * 0.4, s: 0.7 + seed * 0.6, r: seed * 6.28 });
      }
    const dummy = new THREE.Object3D();
    const inst = (model, list) => {
      if (!list.length) return;
      const meshes = [];
      model.traverse(m => { if (m.isMesh) meshes.push(m); });
      for (const src of meshes) {
        const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
        im.castShadow = true;
        list.forEach((p, i) => {
          dummy.position.set(p.x, 0, p.z);
          dummy.scale.setScalar(p.s);
          dummy.rotation.set(0, p.r, 0);
          dummy.updateMatrix();
          // 保留部件在模型内的相对位置
          const local = new THREE.Matrix4().compose(src.position, src.quaternion, src.scale);
          im.setMatrixAt(i, dummy.matrix.clone().multiply(local));
        });
        this.scene.add(im);
        this.terrainLayers.push(im);
      }
    };
    inst(makeTree(), trees);
    inst(makeTree2(), trees2);
    inst(makeRock(), rocks);
    inst(makeOre(), ores);
    // 战场道具：弹药箱/油桶/沙袋点缀开阔地（纯装饰）
    const props = [[], [], []];
    for (let ty = 2; ty < w.h - 2; ty++)
      for (let tx = 2; tx < w.w - 2; tx++) {
        if (w.tiles[w.idx(tx, ty)] !== T.GRASS) continue;
        if (w.rift?.sites.some(p => Math.hypot(p.x - tx, p.y - ty) < 5)) continue;
        if (tx < 26 && ty > 70) continue;   // 玩家出生区
        if (tx > 70 && ty < 26) continue;   // 敌方出生区
        const seed = hash2(tx, ty, 99);
        if (seed > 0.99 && seed <= 0.994) props[0].push({ x: tx + 0.3 + seed * 0.4, z: ty + 0.3 + ((seed * 53) % 1) * 0.4, s: 1, r: seed * 6.28 });
        else if (seed > 0.994 && seed <= 0.997) props[1].push({ x: tx + 0.35 + (seed * 7 % 1) * 0.3, z: ty + 0.35 + ((seed * 71) % 1) * 0.3, s: 1, r: seed * 6.28 });
        else if (seed > 0.985 && seed <= 0.99) props[2].push({ x: tx + 0.5, z: ty + 0.5, s: 1, r: (seed * 100) % 6.28 });
      }
    inst(makeCrate(), props[0]);
    inst(makeBarrel(), props[1]);
    inst(makeSandbags(), props[2]);
    if (w.mapType === 'river') this.buildBridges(w);
    this.arena = w.rift ? new RiftScene(w) : null;
    if (this.arena) {
      this.scene.add(this.arena.group);
      this.terrainLayers.push(this.arena.group);
    }
  }

  // ---------- 桥梁装饰（河流对峙图：桥面/栏杆/桥墩——让渡河口一目了然） ----------
  buildBridges(w) {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x8d887a, roughness: 0.9, metalness: 0.05 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x5a6570, roughness: 0.6, metalness: 0.3 });
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x6f6a60, roughness: 0.95 });
    for (const { x: cx, width: wdt } of w.bridges) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.08, 14), deckMat);
      deck.position.set(cx, w.rift ? -.034 : .02, 48);
      deck.receiveShadow = true;
      this.scene.add(deck);
      this.terrainLayers.push(deck);
      for (const s of [-1, 1]) {
        const segments = w.rift ? [[41, 44.5], [52.5, 55]] : [[41, 55]];
        for (const [start, end] of segments) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(.1, .14, end - start), railMat);
          rail.position.set(cx + s * (wdt / 2 - .05), .12, (end + start) / 2);
          this.scene.add(rail);
          this.terrainLayers.push(rail);
        }
        for (const z of [43, 53.5]) {
          const pier = new THREE.Mesh(new THREE.CylinderGeometry(.17, .22, .22, 8), pierMat);
          pier.position.set(cx + s * (wdt / 2 - .05), .07, z);
          this.scene.add(pier);
          this.terrainLayers.push(pier);
        }
      }
    }
  }

  // ---------- 放置幽灵 ----------
  buildGhost() {
    this.ghostBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.5, 1),
      new THREE.MeshBasicMaterial({ color: 0x50ff78, transparent: true, opacity: 0.26, depthWrite: false }),
    );
    this.ghostEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.5, 1)),
      new THREE.LineBasicMaterial({ color: 0x50ff78 }),
    );
    this.ghostBox.visible = this.ghostEdge.visible = false;
    this.scene.add(this.ghostBox, this.ghostEdge);
  }

  // ---------- 实体同步 ----------
  syncEntities() {
    const w = this.world;
    const now = performance.now();
    this.unitBatches.setCamera(this.cam3);
    for (const e of w.entities.values()) {
      let rec = this.meshMap.get(e.id);
      if (rec && rec.side !== e.side) {
        this.disposeEntity(rec);
        this.meshMap.delete(e.id);
        rec = null;
      }
      if (!visibleToPlayer(w, e) || (e.kind === 'unit' && !this.unitBatches.inView(e))) {
        if (rec) {
          rec.group.visible = false;
          if (rec.ring) rec.ring.visible = false;
          rec.health = rec.hitTime = rec.shownChip = undefined;
        }
        continue;
      }
      if (!rec) {
        const paint = w.paint(e.side);
        const model = e.kind === 'unit' ? this.unitBatches.create(e.type, paint) : { group: buildBuildingModel(e.type, paint) };
        const { group } = model;
        const unitTop = { falcon: 1.23, ghost: 1.6, reaper: 1.95, titan: 1.4, kirov: 2.8, apoc: 0.95, prism: 0.8, gunship: 1.2, carrier: 1.0 }[e.type] ?? 0.65;
        rec = {
          ...model, kind: e.kind, side: e.side, paint,
          topY: e.kind === 'building' ? (TOP_Y[e.type] ?? 1) : unitTop,
          bar: null, chev: null, ring: null, lastHp: -1, lastLevel: -1,
          r: e.kind === 'building' ? Math.max(e.w, e.h) * 0.62 : e.type === 'falcon' ? 1.54 : 0.58,
          baseY: FLY_Y[e.type] || 0,
          born: now, dustT: 0, smokeT: 0,
        };
        group.position.set(e.x, rec.baseY, e.y);
        this.scene.add(group);
        this.meshMap.set(e.id, rec);
        if (e.kind === 'building' && e.side === w.humanSide) {
          group.scale.y = 0.05; // 出生起立动画
          this.particles.buildDust(e.x, e.y, Math.max(e.w, e.h) * 0.55);
        }
      }
      rec.group.visible = true;
      const ud = rec.group.userData;
      const dt = this.animDt;

      // 建筑落成动画（0.5s 从地面立起）
      if (rec.kind === 'building' && rec.group.scale.y < 1) {
        rec.group.scale.y = Math.min(1, rec.group.scale.y + dt * 2.1);
      }
      const gy = FLY_Y[e.type] ? rec.baseY + Math.sin(this.animTime * 2.1 + e.id) * 0.09 : rec.baseY;
      rec.group.position.set(e.x, gy, e.y);
      if (e.kind === 'unit') rec.group.rotation.y = -e.dir;
      if (ud.airframe) {
        animateFalcon(rec.group, this.animTime, !!e.path, !!e.field);
        if (dt && e.path && (rec.jetTimer = (rec.jetTimer || 0) - dt) <= 0) {
          rec.jetTimer = .044;
          for (const z of [-.47, .47]) {
            const p = ud.airframe.body.localToWorld(new THREE.Vector3(-1.3, .15, z));
            this.particles.spawn({ x: p.x, y: p.y, z: p.z, life: .28, size: .23, sizeEnd: .04,
              col0: 0xffffff, col1: PAINT_HEX[rec.paint], alpha: .9 });
          }
        }
      }
      // 建筑战损形变：33% 血以下结构歪斜+下沉（每栋倾斜方向固定，维修后平滑复原）
      if (rec.kind === 'building') {
        if (e.hp < e.maxHp * 0.33) {
          const k = 1 - e.hp / (e.maxHp * 0.33);
          rec.ruinTilt ??= (((e.id * 2654435761) >>> 16) % 100 / 100 - 0.5) * 0.12;
          rec.group.rotation.z = rec.ruinTilt * k;
          rec.group.position.y -= k * 0.08;
        } else if (rec.group.rotation.z !== 0) {
          rec.group.rotation.z *= 0.9;
        }
      }

      // 行走动画：机甲/步兵腿部摆动（hip/knee 关节）
      if (ud.legs && e.kind === 'unit') {
        const moving = !!e.path;
        rec.walk = (rec.walk ?? Math.random() * 6) + (moving ? this.frameDt * (e.type === 'titan' ? 5.2 : 11) : 0);
        const ease = Math.min(1, dt * 10);
        ud.legs.forEach((leg, i) => {
          const ph = rec.walk + i * Math.PI;
          const hipT = moving ? Math.sin(ph) * (e.type === 'titan' ? 0.45 : 0.6) : 0;
          const kneeT = moving ? Math.max(0, Math.sin(ph - 0.7)) * 0.7 : 0;
          leg.hip.rotation.x += (hipT - leg.hip.rotation.x) * ease;
          if (leg.knee) leg.knee.rotation.x += (kneeT - leg.knee.rotation.x) * ease;
        });
      }
      // 履带/轮式悬挂晃动（行驶时车身小幅起伏）
      if (TRACKED.has(e.type)) {
        if (e.path) {
          const t = this.animTime;
          rec.group.rotation.z = Math.sin(t * 9 + e.id) * 0.022;
          rec.group.rotation.x = Math.cos(t * 7.3 + e.id * 2) * 0.015;
        } else {
          rec.group.rotation.z *= 0.86;
          rec.group.rotation.x *= 0.86;
        }
      }
      // 光学迷彩：狙击手半透明；幻影坦克整体变身（静止伪装成一棵树，开火现形）
      if (e.kind === 'unit' && (e.type === 'sniper' || e.type === 'mirage')) {
        const cloaked = !(e.cloak > 0);
        if (cloaked !== rec.cloaked) {
          rec.cloaked = cloaked;
          if (e.type === 'mirage' && ud.tankGroup && ud.treeGroup) {
            ud.treeGroup.visible = cloaked;
            ud.tankGroup.visible = !cloaked;
          } else {
            rec.group.traverse(m => {
              if (!m.isMesh) return;
              if (cloaked) {
                if (m.userData._o === undefined) { m.userData._o = m.material.opacity; m.userData._t = m.material.transparent; }
                m.material.transparent = true;
                m.material.opacity = 0.38;
              } else if (m.userData._o !== undefined) {
                m.material.opacity = m.userData._o;
                m.material.transparent = m.userData._t;
                m.userData._o = undefined;
              }
            });
          }
        }
      }
      // 磁暴瘫痪：单位僵直冒电火花 + 随机小电弧缠绕
      if (e.kind === 'unit' && e.stun > 0) {
        if ((rec.stunT = (rec.stunT ?? 0) - dt) <= 0) {
          rec.stunT = 0.09;
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * 0.45, y: 0.35 + Math.random() * 0.6, z: e.y + (Math.random() - 0.5) * 0.45,
            vx: (Math.random() - 0.5) * 1.2, vy: -0.3 - Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.2,
            life: 0.2, size: 0.1, sizeEnd: 0.02, col0: 0x8fd4ff, col1: 0x2a6f9f, alpha: 0.95,
          });
        }
        if ((rec.arcT = (rec.arcT ?? 0) - dt) <= 0) {
          rec.arcT = 0.3 + Math.random() * 0.2;
          this.spawnStunArc(e.x, e.y);
        }
      }

      // 动画部件
      if (ud.rotors) for (const r of ud.rotors) r.rotation.y += dt * 34;
      if (ud.spin) ud.spin.obj.rotation.y += dt * ud.spin.speed;
      if (ud.bob) { ud.bob.obj.position.y = ud.bob.y + Math.sin(w.tickCount * 0.08) * 0.04; ud.bob.obj.rotation.y += dt; }
      if (ud.prism) ud.prism.rotation.y += dt * 2;
      // 武器充能辉光：冷却将尽时棱镜/核心/磁暴球渐亮脉冲，开火瞬间爆闪后回落（能量释放感）
      if (e.cooldown !== undefined) {
        const glowMesh = ud.prism || ud.orb;
        if (glowMesh) {
          const base = (glowMesh.userData.baseI ??= glowMesh.material.emissiveIntensity);
          const wdef = e.weapon ? WEAPONS[e.weapon] : null;
          const justFired = !!wdef && e.cooldown > wdef.cooldown - 6; // 开火后 0.2s
          const charge = 1 - Math.min(1, e.cooldown / 18); // 最后 0.6s 渐亮
          glowMesh.material.emissiveIntensity = base * (justFired ? 2.6 : 1.1 + charge * 1.4);
          if (ud.orb) glowMesh.scale.setScalar(1 + (justFired ? 0.3 : charge * 0.16)); // 磁暴球充能微胀/开火弹出
        }
      }
      if (ud.oreFill) {
        // 矿石晶体平滑显隐：卸货缩回不闪没
        const target = (e.load || 0) > 10 ? 1 : 0.001;
        const os = ud.oreFill.scale.x + (target - ud.oreFill.scale.x) * Math.min(1, dt * 8);
        ud.oreFill.scale.setScalar(os);
        ud.oreFill.visible = os > 0.02;
      }
      // 炮管后坐动画
      const barrels = ud.turret?.userData?.barrels;
      if (barrels) {
        const k = (e.recoil || 0) / 5;
        for (const b of barrels) b.position.x = (b.userData.baseX ?? 0) - k * 0.07;
      }
      // 建筑炮塔瞄准（轨道炮塔）
      if (ud.turret && e.kind === 'building' && e.weapon && e.dir !== undefined) {
        ud.turret.rotation.y = -e.dir;
      }

      // 移动扬尘
      if (e.kind === 'unit' && !UNITS[e.type]?.fly && e.path && (rec.dustT -= dt) <= 0) {
        rec.dustT = 0.12 + Math.random() * 0.1;
        this.particles.dust(e.x - Math.cos(e.dir) * 0.4, e.y - Math.sin(e.dir) * 0.4);
      }
      // 飞行单位引擎尾迹（基洛夫浓烟 / 无人机淡痕）
      if (e.kind === 'unit' && UNITS[e.type]?.fly && e.path && (rec.exhaustT = (rec.exhaustT ?? 0) - dt) <= 0) {
        rec.exhaustT = e.type === 'kirov' ? 0.15 : 0.3;
        this.particles.spawn({
          layer: 'smoke', x: e.x - Math.cos(e.dir) * 0.5, y: rec.baseY - 0.12, z: e.y - Math.sin(e.dir) * 0.5,
          vx: (Math.random() - 0.5) * 0.3, vy: -0.08, vz: (Math.random() - 0.5) * 0.3,
          life: 0.9, size: 0.13, sizeEnd: e.type === 'kirov' ? 0.7 : 0.38,
          col0: 0x6a6a6a, col1: 0x2e2e2e, alpha: e.type === 'kirov' ? 0.3 : 0.16, grav: 0.05,
        });
      }
      // 建筑烟囱
      if (ud.smokeStacks && (rec.smokeT -= dt) <= 0) {
        rec.smokeT = 0.28 + Math.random() * 0.2;
        for (const s of ud.smokeStacks) {
          const p = rec.group.localToWorld(new THREE.Vector3(s.x, s.y, s.z));
          this.particles.chimney(p.x, p.y, p.z);
        }
      }
      // 建筑战损分级（视觉读血量，不用盯血条）：66% 细烟 / 45% 浓烟 / 25% 火舌
      if (e.kind === 'building' && e.hp < e.maxHp * 0.66 && (rec.dmgSmokeT ??= 0) <= 0) {
        rec.dmgSmokeT = 0.2 + Math.random() * 0.2;
        const hpR = e.hp / e.maxHp;
        const heavy = hpR < 0.45;
        this.particles.spawn({
          layer: 'smoke', x: e.x + (Math.random() - 0.5) * e.w * 0.6, y: rec.topY * 0.8, z: e.y + (Math.random() - 0.5) * e.h * 0.6,
          vy: heavy ? 0.85 : 0.55, life: 1.0 + Math.random() * 0.3, size: 0.2, sizeEnd: heavy ? 0.85 : 0.55,
          col0: heavy ? 0x3c3a38 : 0x6f6b66, col1: 0x151312, alpha: heavy ? 0.42 : 0.25, grav: -0.4,
        });
        if (hpR < 0.25) {
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * e.w * 0.5, y: 0.35, z: e.y + (Math.random() - 0.5) * e.h * 0.5,
            vx: (Math.random() - 0.5) * 0.3, vy: 1.0 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.3,
            life: 0.26 + Math.random() * 0.14, size: 0.13, sizeEnd: 0.3, col0: 0xffa040, col1: 0xff3300, alpha: 0.8, grav: 0.5,
          });
        }
      }
      if (rec.dmgSmokeT !== undefined) rec.dmgSmokeT -= dt;

      // 重伤载具拖黑烟（战况可读性：残血坦克一路冒烟，不打血条也能读出血量）
      if (e.kind === 'unit' && !UNITS[e.type]?.inf && !UNITS[e.type]?.fly && e.hp < e.maxHp * 0.35 && (rec.unitSmokeT ??= 0) <= 0) {
        rec.unitSmokeT = 0.16 + Math.random() * 0.14;
        this.particles.spawn({
          layer: 'smoke', x: e.x, y: 0.45, z: e.y, vx: (Math.random() - 0.5) * 0.2, vy: 0.7 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.2,
          life: 0.8 + Math.random() * 0.4, size: 0.15, sizeEnd: 0.55, col0: 0x3a3733, col1: 0x191715, alpha: 0.35, grav: -0.3,
        });
      }
      if (rec.unitSmokeT !== undefined) rec.unitSmokeT -= dt;

      if (e.flash > 0) {
        const hit = Math.min(1, e.flash / 4);
        this.flashEntity(rec, hit * (ud.airframe ? .24 : .38), rec.paint);
      } else if (rec.flashed) {
        this.flashEntity(rec, 0);
      }

      // 血条
      const sel = this.game.selection.has(e.id);
      if (w.rift && e.kind === 'unit' && e.weapon) {
        const zoom = Math.min(1.8, Math.max(1, this.cam.dist * 26 / this.vh));
        syncRiftBar(rec, e, sel, this.animTime, zoom, !w.spectating && w.hostile('player', e.side));
      } else if (e.hp < e.maxHp - 0.5 || sel) {
        if (!rec.bar) {
          const cv = document.createElement('canvas');
          cv.width = 64; cv.height = 10;
          const tex = new THREE.CanvasTexture(cv);
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
          if (ud.airframe) sp.scale.set(2.25, .2, 1);
          else sp.scale.set(.95, .12, 1);
          sp.renderOrder = 20;
          rec.bar = sp; rec.barCv = cv; rec.barTex = tex;
          rec.group.add(sp);
        }
        if (rec.lastHp !== Math.ceil(e.hp)) {
          rec.lastHp = Math.ceil(e.hp);
          const c = rec.barCv.getContext('2d');
          c.clearRect(0, 0, 64, 10);
          c.fillStyle = 'rgba(0,0,0,0.72)'; c.fillRect(0, 0, 64, 10);
          const ratio = Math.max(0, e.hp / e.maxHp);
          c.fillStyle = ratio > 0.5 ? '#7ee787' : ratio > 0.25 ? '#ffd866' : '#ff7b72';
          c.fillRect(1, 1, 62 * ratio, 8);
          c.fillStyle = SIDE_COLORS[rec.paint]; c.fillRect(0, 0, 3, 10);
          rec.barTex.needsUpdate = true;
        }
        rec.bar.position.y = rec.topY + (ud.airframe ? .85 : .3);
        rec.bar.visible = true;
      } else if (rec.bar) rec.bar.visible = false;

      // 老兵军衔标志（金袖标）
      const lvl = e.level || 0;
      if (lvl > 0 && e.kind === 'unit') {
        if (rec.lastLevel !== lvl) {
          rec.lastLevel = lvl;
          if (!rec.chev) {
            const cv = document.createElement('canvas');
            cv.width = 30; cv.height = 16;
            rec.chevCv = cv;
            rec.chevTex = new THREE.CanvasTexture(cv);
            rec.chev = new THREE.Sprite(new THREE.SpriteMaterial({ map: rec.chevTex, depthTest: false }));
            rec.chev.scale.set(0.42, 0.22, 1);
            rec.chev.renderOrder = 20;
            rec.group.add(rec.chev);
          }
          const c = rec.chevCv.getContext('2d');
          c.clearRect(0, 0, 30, 16);
          c.fillStyle = 'rgba(8,10,12,0.66)';
          c.fillRect(1, 1, 28, 14);
          c.strokeStyle = '#ffc94d';
          c.lineWidth = 2;
          for (let i = 0; i < Math.min(3, lvl); i++) {
            const cx = 8 + i * 7;
            c.beginPath();
            c.moveTo(cx - 3, 10);
            c.lineTo(cx, 5);
            c.lineTo(cx + 3, 10);
            c.stroke();
          }
          rec.chevTex.needsUpdate = true;
        }
        rec.chev.position.y = rec.topY + (ud.airframe ? 1.9 : w.rift ? .73 : .52);
        rec.chev.visible = true;
      } else if (rec.chev) rec.chev.visible = false;

      // 选中环（脉冲呼吸）
      if (sel && e.side === 'player') {
        if (!rec.ring) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(ud.airframe ? .965 : .89, 1, 64),
            new THREE.MeshBasicMaterial({ color: 0x59e9ff, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.renderOrder = 6;
          rec.ring = ring;
          this.scene.add(ring);
        }
        const pulse = 1 + Math.sin(now / 180 + e.id) * 0.05;
        rec.ring.scale.setScalar(rec.r * pulse);
        rec.ring.position.set(e.x, 0.06, e.y);
        rec.ring.material.opacity = 0.75 + Math.sin(now / 180 + e.id) * 0.2;
        rec.ring.visible = true;
      } else if (rec.ring) rec.ring.visible = false;
      rec.batch?.submit(rec);
    }
    this.unitBatches.flush();

    // 移除死亡实体（连带释放血条纹理/选中环资源，防长局泄漏）
    for (const [id, rec] of this.meshMap) {
      if (w.entities.has(id)) continue;
      this.disposeEntity(rec);
      this.meshMap.delete(id);
    }
  }

  disposeModel(model, sharedMaterials = null) {
    model.traverse(m => {
      if (!m.isMesh && !m.isSprite) return;
      if (m.isMesh && sharedMaterials) {
        if (!sharedMaterials.has(m.material)) m.material.dispose();
        return;
      }
      if (!m.isSprite) m.geometry.dispose();
      if (m.material.map !== this.contactTex) m.material.map?.dispose();
      m.material.dispose();
    });
  }

  disposeEntity(rec) {
    this.scene.remove(rec.group);
    this.disposeModel(rec.group, rec.batch?.materials);
    if (rec.ring) {
      this.scene.remove(rec.ring);
      this.disposeModel(rec.ring);
    }
  }

  flashEntity(rec, intensity, side) {
    rec.flashed = intensity > 0;
    rec.group.traverse(m => {
      if (!m.isMesh || !m.material || !m.material.emissive) return;
      if (m.userData._emi === undefined) {
        if (rec.batch) m.material = m.material.clone();
        m.userData._emi = m.material.emissive.getHex();
        m.userData._emiI = m.material.emissiveIntensity ?? 1;
      }
      if (intensity > 0) {
        m.material.emissive.setHex(side === 'enemy' ? 0xff9877 : 0x8cdbff);
        m.material.emissiveIntensity = intensity;
      } else {
        m.material.emissive.setHex(m.userData._emi);
        m.material.emissiveIntensity = m.userData._emiI;
      }
    });
  }

  // ---------- 弹道 ----------
  syncProjectiles() {
    const list = this.world.projectiles;
    // 弹体 mesh 池 + 按对象稳定映射：炮弹亮球；导弹有烟迹跟随。
    // 若按下标映射，齐射中某发销毁（splice）会让余弹在池间瞬移
    if (!this.projPool) {
      this.projPool = [];
      const geo = new THREE.SphereGeometry(0.09, 8, 6);
      for (let i = 0; i < 160; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd8a0 }));
        m.visible = false;
        this.scene.add(m);
        this.projPool.push(m);
      }
    }
    this.projMeshMap ??= new Map();
    const live = new Set(list);
    for (const [p, m] of this.projMeshMap) {
      if (!live.has(p)) { m.visible = false; this.projMeshMap.delete(p); }
    }
    const used = new Set(this.projMeshMap.values());
    let pi = 0;
    for (const p of list) {
      if (!this.projMeshMap.has(p)) {
        while (pi < this.projPool.length && used.has(this.projPool[pi])) pi++;
        if (pi >= this.projPool.length) break; // 池耗尽：多余弹体不渲染（不崩）
        used.add(this.projPool[pi]);
        this.projMeshMap.set(p, this.projPool[pi]);
      }
      const m = this.projMeshMap.get(p);
      m.visible = true;
      // 空投弹道：从飞行高度随进度降落到地面爆炸高度
      const alt0 = p.alt0 ?? 0.35;
      const k = Math.min(1, Math.max(0, 1 - Math.hypot(p.x - p.tx, p.y - p.ty) / (p.totalDist || 1)));
      m.position.set(p.x, alt0 + (0.35 - alt0) * k, p.y);
    }

    // 导弹烟迹：按位移补插粒子
    const trailLive = new Set();
    for (const p of list) {
      trailLive.add(p);
      const last = this.trailMap.get(p);
      if (last && this.frameDt > 0) {
        const d = Math.hypot(p.x - last.x, p.y - last.z);
        if (d > 0.28) {
          this.particles.trail((p.x + last.x) / 2, (p.y + last.z) / 2);
          this.particles.trail(p.x, p.y);
          this.trailMap.set(p, { x: p.x, z: p.y });
        }
      } else {
        this.trailMap.set(p, { x: p.x, z: p.y });
      }
    }
    for (const k of this.trailMap.keys()) if (!trailLive.has(k)) this.trailMap.delete(k);
  }

  // ---------- 特效（sim fx → 粒子/光束网格/灯光/震屏） ----------
  syncFx() {
    const w = this.world;
    const frozen = this.game.paused; // 暂停 = 冻结帧：特效/粒子计时全部停住
    for (const f of w.fx) {
      // ttl 以 60 Hz 计；慢帧下多轮命中特效不能累积在同一位置。
      if (!frozen) f.ttl -= f.ttl === f.max ? Math.min(1, this.animDt * 60) : this.animDt * 60;
      const a = Math.max(0, Math.min(1, f.ttl / f.max));
      // 战争迷雾过滤：敌方折跃/残影两端都须可见；普通弹道/虹吸任一端可见即显示；修理/裂变按落点判断
      if (f.side && !w.spectating && w.hostile('player', f.side)) {
        const seen = (x, y) => w.fog[w.idx(Math.floor(x), Math.floor(y))] === 2;
        if ((f.blink || f.type === 'ghost') && (!seen(f.x1, f.y1) || !seen(f.x2, f.y2))) { f.ttl = 0; continue; }
        if ((f.type === 'beam' || f.type === 'tracer' || f.type === 'absorb') && !f.blink && !seen(f.x1, f.y1) && !seen(f.x2, f.y2)) { f.ttl = 0; continue; }
        if ((f.type === 'repair' || f.type === 'novaHit') && !seen(f.x, f.y)) { f.ttl = 0; continue; }
      }
      if (f.type === 'absorb' && !f._done) {
        f._done = true;
        const col = PAINT_HEX[w.paint(f.side)];
        for (let i = 0; i < 4; i++) {
          const k = i / 4;
          const sx = f.x1 + (f.x2 - f.x1) * k * 0.35, sz = f.y1 + (f.y2 - f.y1) * k * 0.35;
          const dx = f.x2 - sx, dz = f.y2 - sz;
          this.particles.spawn({
            x: sx, y: 0.45 + Math.random() * 0.25, z: sz,
            vx: dx * 3.6, vy: 0.35, vz: dz * 3.6,
            life: 0.26, size: 0.16, sizeEnd: 0.04, col0: 0xffffff, col1: col, alpha: 0.9,
          });
        }
      } else if (f.type === 'novaHit') {
        if (!f._done) {
          f._done = true;
          const col = PAINT_HEX[w.paint(f.side)];
          const accent = w.allied('player', f.side) ? 0xffd56b : 0xff9a52;
          this.particles.ring(f.x, f.y, .2, f.r, col, .55);
          this.particles.ring(f.x, f.y, .55, f.r * 1.18, accent, .78);
          this.particles.ring(f.x, f.y, .12, f.r * .72, 0xffffff, .35);
          for (let i = 0; i < 44; i++) {
            const ang = (i / 44) * Math.PI * 2 + Math.random() * 0.12;
            const spd = f.r * (1.3 + Math.random() * 1.4);
            this.particles.spawn({
              x: f.x + Math.cos(ang) * 0.35, y: 0.35 + Math.random() * 0.4, z: f.y + Math.sin(ang) * 0.35,
              vx: Math.cos(ang) * spd, vy: 1.8 + Math.random() * 3.6, vz: Math.sin(ang) * spd,
              life: 0.55 + Math.random() * 0.3, size: 0.24, sizeEnd: 0.02,
              col0: 0xffffff, col1: i % 3 === 0 ? accent : col, alpha: 0.95, grav: -5.2,
            });
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, 2.2, f.y);
            light.intensity = 28;
            light.distance = 22;
            light.visible = true;
            light.userData.ttl = 0.48;
          }
          this.addShake(0.68);
        }
        if (!f._mesh) {
          const col = PAINT_HEX[w.paint(f.side)];
          const g = new THREE.Group();
          const pillar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.45, f.r * 0.52, 26, 20, 1, true),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          pillar.position.y = 13;
          pillar.renderOrder = 8;
          const core = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, f.r * 0.22, 26, 12, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
          );
          core.position.y = 13;
          core.renderOrder = 8;
          g.add(pillar, core);
          g.position.set(f.x, 0.08, f.y);
          f._mesh = g;
          this.scene.add(g);
        }
        const fade = a * a;
        f._mesh.scale.set(0.4 + (1 - a) * 0.85, 1, 0.4 + (1 - a) * 0.85);
        for (const child of f._mesh.children) child.material.opacity = fade * 0.9;
      } else if (f.type === 'ghost') {
        if (!f._mesh) {
          const g = new THREE.Group();
          const col = f.echo ? 0xffce64 : PAINT_HEX[w.paint(f.side)];
          // 沿折跃路径布置 3 枚渐变三角翼全息残影
          const shape = new THREE.BufferGeometry();
          shape.setAttribute('position', new THREE.Float32BufferAttribute([
            1.1, 0, 0,  -0.75, 0, -1.05,  -0.35, 0, 0,
            1.1, 0, 0,  -0.35, 0, 0,      -0.75, 0, 1.05,
            0.7, 0.14, 0, -0.55, 0.12, -0.55, -0.55, 0.12, 0.55,
          ], 3));
          for (let k = 0; k < 3; k++) {
            const t = 0.12 + k * 0.32;
            const m = new THREE.Mesh(
              shape.clone(),
              new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
            );
            m.position.set(f.x1 + (f.x2 - f.x1) * t, 0.62, f.y1 + (f.y2 - f.y1) * t);
            m.rotation.y = -(f.dir ?? 0);
            m.scale.setScalar(0.75 + k * 0.12);
            m.renderOrder = 8;
            m.userData.phase = (k + 1) / 3;
            g.add(m);
          }
          shape.dispose();
          f._mesh = g;
          this.scene.add(g);
        }
        for (const m of f._mesh.children) {
          m.material.opacity = Math.max(0, a * 0.72 * m.userData.phase);
        }
      } else if (f.type === 'pulse' && !f._done) {
        f._done = true;
        if (w.allied('player', f.side) || w.fog[w.idx(Math.floor(f.x), Math.floor(f.y))] === 2) {
          const color = PAINT_HEX[w.paint(f.side)];
          this.particles.ring(f.x, f.y, .1, f.r, color, .38);
          this.particles.ring(f.x, f.y, .3, f.r, color, .65);
          this.addShake(.23);
          for (let i = 0; i < 32; i++) {
            const a = i * Math.PI / 16;
            this.particles.spawn({ x: f.x, y: .24, z: f.y, vx: Math.cos(a) * f.r * 2, vy: Math.random() * 3, vz: Math.sin(a) * f.r * 2,
              life: .48, size: .21, sizeEnd: .01, col0: 0xffffff, col1: color, alpha: .86, grav: -4 });
          }
        }
      } else if (f.type === 'boom') {
        if (!f._done) {
          f._done = true;
          const alt = f.alt || 0;
          const inWater = this.world.tileAt(Math.floor(f.x), Math.floor(f.y)) === T.WATER;
          this.particles.explosion(f.x, f.y, f.r, inWater);
          if (f.nuke) {
            // 核电站殉爆：辐射绿闪 + 第二道大冲击波环 + 放射性烟柱
            this.particles.ring(f.x, f.y, 0.3, f.r * 3.2, 0xbfffb0, 0.7);
            for (let i = 0; i < 10; i++) {
              this.particles.spawn({
                x: f.x, y: 0.5, z: f.y, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3,
                life: 0.8, size: 0.3, sizeEnd: 0.9, col0: 0xc8ffb0, col1: 0x2a5f2a, alpha: 0.85, grav: -1.5,
              });
            }
          }
          if (alt) {
            // 空中爆炸（基洛夫坠落）：高空爆燃火球 + 坠落燃烧残骸雨
            this.particles.spawn({
              x: f.x, y: alt, z: f.y, life: 0.5, size: f.r * 1.5, sizeEnd: f.r * 2.6,
              col0: 0xfff6cc, col1: 0xff8a2a, alpha: 1,
            });
            for (let i = 0; i < 16; i++) {
              const a = Math.random() * Math.PI * 2;
              this.particles.spawn({
                x: f.x + Math.cos(a) * 0.6, y: alt, z: f.y + Math.sin(a) * 0.6,
                vx: Math.cos(a) * (1 + Math.random() * 2), vy: 0.3 + Math.random(), vz: Math.sin(a) * (1 + Math.random() * 2),
                life: 0.9 + Math.random() * 0.7, size: 0.13, sizeEnd: 0.32,
                col0: 0xffd070, col1: 0xb81e06, alpha: 0.95, grav: -6.5,
              });
            }
          }
          const light = this.boomLights.find(l => !l.visible);
          if (light) {
            light.position.set(f.x, Math.max(1.4, alt), f.y);
            light.intensity = 14 * f.r;
            light.distance = 10 + f.r * 5;
            light.visible = true;
            light.userData.ttl = 0.3;
          }
          this.addShake(f.shake ?? Math.min(0.55, f.r * (f.nuke ? 0.5 : 0.3)));
        }
      } else if (f.type === 'wreck') {
        // 燃烧残骸：一次性生成炭化车体 + 持续烟柱火舌 + 末期淡出
        if (!f._mesh) {
          f._mesh = makeWreck(f.heavy);
          f._mesh.position.set(f.x, 0, f.y);
          f._mesh.rotation.y = Math.random() * Math.PI * 2;
          f._mats = [];
          f._mesh.traverse(m => { if (m.isMesh) { m.material.transparent = true; f._mats.push(m.material); } });
          this.scene.add(f._mesh);
        }
        if ((f.smokeT = (f.smokeT ?? 0) - this.animDt) <= 0) {
          f.smokeT = 0.16 + Math.random() * 0.15;
          this.particles.spawn({
            layer: 'smoke', x: f.x + (Math.random() - 0.5) * 0.3, y: 0.35, z: f.y + (Math.random() - 0.5) * 0.3,
            vx: (Math.random() - 0.5) * 0.25, vy: 0.9 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.25,
            life: 1.2 + Math.random() * 0.5, size: 0.2, sizeEnd: 0.85, col0: 0x3a3733, col1: 0x191715, alpha: 0.4, grav: -0.3,
          });
          this.particles.spawn({
            x: f.x, y: 0.32, z: f.y, vx: 0, vy: 0.7, vz: 0,
            life: 0.28, size: 0.15, sizeEnd: 0.3, col0: 0xffa040, col1: 0xff3300, alpha: 0.75, grav: 0.6,
          });
        }
        if (f.ttl < 120) {
          const o = Math.max(0, f.ttl / 120);
          for (const m of f._mats) m.opacity = o;
        }
      } else if (f.type === 'superAim') {
        // 轨道动能炮：天顶充能光柱 + 地面警示环（renderOrder 高于迷雾层——天基武器俯瞰全场）
        if (!f._mesh) {
          const g = new THREE.Group();
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 1.7, 70, 16, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xbef2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
          );
          beam.position.y = 35;
          beam.renderOrder = 5;
          g.add(beam);
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(2.7, 3.1, 40),
            new THREE.MeshBasicMaterial({ color: 0xff6a5c, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.1;
          ring.renderOrder = 5;
          g.add(ring);
          g.position.set(f.x, 0, f.y);
          g.renderOrder = 5;
          f._mesh = g; f._beam = beam; f._ring = ring;
          this.scene.add(g);
        }
        const k = 1 - f.ttl / f.max;
        f._beam.material.opacity = Math.min(0.55, Math.max(0, k - 0.12) * 0.85);
        f._beam.scale.setScalar(0.4 + k * 0.9);
        f._ring.scale.setScalar(1 + Math.sin(k * Math.PI * 4) * 0.06);
        f._ring.material.opacity = 0.55 + 0.35 * Math.sin(k * 22);
      } else if (f.type === 'repair') {
        if (!f._done) {
          f._done = true;
          for (let i = 0; i < 3; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.spawn({
              x: f.x + Math.cos(a) * 0.25, y: 0.4 + Math.random() * 0.3, z: f.y + Math.sin(a) * 0.25,
              vx: 0, vy: 0.8, vz: 0, life: 0.3, size: 0.07, sizeEnd: 0.02,
              col0: 0x7df9ff, col1: 0x2a8f9f, alpha: 0.9, grav: 0.4,
            });
          }
        }
      } else if (f.type === 'spawn') {
        if (!f._done) {
          f._done = true;
          for (let i = 0; i < 6; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.spawn({
              layer: 'smoke', x: f.x + Math.cos(a) * 0.3, y: 0.15, z: f.y + Math.sin(a) * 0.3,
              vx: Math.cos(a) * 1.1, vy: 0.35 + Math.random() * 0.3, vz: Math.sin(a) * 1.1,
              life: 0.6 + Math.random() * 0.3, size: 0.2, sizeEnd: 0.6,
              col0: 0x8a8072, col1: 0x554e44, alpha: 0.3, grav: -0.1, drag: 2,
            });
          }
        }
      } else if (f.type === 'text') {
        // 飘字（入账/占领/连击提示）：高对比深蓝描边 + 发光填充，在亮金回斩上也清晰锐利
        if (!f._mesh) {
          const cv = document.createElement('canvas');
          cv.width = 288; cv.height = 64;
          const c = cv.getContext('2d');
          c.font = '800 32px "PingFang SC", system-ui, sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.lineJoin = 'round';
          c.strokeStyle = 'rgba(6, 13, 22, 0.94)';
          c.lineWidth = 7;
          c.strokeText(f.text, 144, 32);
          c.shadowColor = 'rgba(0,0,0,0.85)';
          c.shadowBlur = 6;
          c.fillStyle = f.color;
          c.fillText(f.text, 144, 32);
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
          sp.scale.set(3.4, 0.76, 1);
          sp.renderOrder = 22;
          f._mesh = sp;
          f._rise = 0;
          this.scene.add(sp);
        }
        f._rise += this.animDt * 0.55;
        f._mesh.position.set(f.x, 1.05 + f._rise, f.y);
        f._mesh.material.opacity = Math.max(0, Math.min(1, f.ttl / (f.max * 0.45)));
      } else if (f.type === 'muzzle') {
        if (!f._done) {
          f._done = true;
          this.particles.muzzle(f.x, f.y, f.dir, f.big, f.alt > 0 ? f.alt : 0.4);
          // 灯池只给近处枪口焰用：远处火光抢爆灯池会让真正的爆炸丢灯光
          const near = this.cam && Math.hypot(f.x - this.cam.x, f.y - this.cam.y) < 20;
          if (f.big && near) {
            const light = this.boomLights.find(l => !l.visible);
            if (light) {
              light.position.set(f.x, f.alt > 0 ? f.alt : 0.6, f.y);
              light.intensity = 5;
              light.distance = 6;
              light.visible = true;
              light.userData.ttl = 0.09;
            }
          }
        }
      } else if (f.type === 'beam' || f.type === 'tracer') {
        if (!f._mesh) {
          const beam = f.type === 'beam';
          const col = new THREE.Color(f.color);
          const g = new THREE.Group();
          // 命中/电弧辉光纹理（惰性共享）
          this.hitGlowTex ??= (() => {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const x = c.getContext('2d');
            const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
            gr.addColorStop(0, 'rgba(255,255,255,1)');
            gr.addColorStop(0.4, 'rgba(255,255,255,0.55)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            x.fillStyle = gr;
            x.fillRect(0, 0, 64, 64);
            return new THREE.CanvasTexture(c);
          })();
          if (f.jag) {
            // 锯齿闪电弧：折线分段 + 随机垂直抖动（磁暴电弧专属质感）
            const N = 7;
            const pts = [];
            const y1 = f.alt1 ?? 0.42, y2 = f.alt2 ?? (beam ? 0.5 : 0.35);
            for (let i = 0; i <= N; i++) {
              const k = i / N;
              const sway = Math.sin(k * Math.PI);
              pts.push(new THREE.Vector3(
                f.x1 + (f.x2 - f.x1) * k + (Math.random() - 0.5) * 0.55 * sway,
                y1 + (y2 - y1) * k + (Math.random() - 0.5) * 0.3 * sway,
                f.y1 + (f.y2 - f.y1) * k + (Math.random() - 0.5) * 0.55 * sway,
              ));
            }
            const line = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(pts),
              new THREE.LineBasicMaterial({ color: f.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            line.userData.baseO = 1;
            g.add(line);
            const glowLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(pts.map(p => p.clone())),
              new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            glowLine.userData.baseO = 0.7;
            g.add(glowLine);
            f._noStretch = true;
            // 电弧中段辉光节点：增强 1px 线的可见厚度
            for (const k of [0.3, 0.55, 0.8]) {
              const mp = pts[Math.round(k * N)];
              const spark = new THREE.Sprite(new THREE.SpriteMaterial({
                map: this.hitGlowTex, color: new THREE.Color(f.color),
                transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
              }));
              spark.position.copy(mp);
              spark.scale.setScalar(0.4);
              spark.userData.baseO = 0.55;
              g.add(spark);
            }
          } else {
            const core = new THREE.Mesh(
              new THREE.CylinderGeometry(beam ? (f.twin ? 0.055 : 0.045) : 0.02, beam ? (f.twin ? 0.055 : 0.045) : 0.02, 1, 6, 1, true),
              new THREE.MeshBasicMaterial({ color: f.twin ? 0xffffff : f.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
            );
            core.userData.baseO = 1;
            g.add(core);
            if (beam) {
              const glow = new THREE.Mesh(
                new THREE.CylinderGeometry(f.twin ? 0.17 : 0.13, f.twin ? 0.17 : 0.13, 1, 6, 1, true),
                new THREE.MeshBasicMaterial({ color: f.color, transparent: true, opacity: f.twin ? 0.48 : 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
              );
              glow.userData.baseO = f.twin ? 0.48 : 0.3;
              g.add(glow);
            }
          }
          // 命中点辉光（随光束淡出收缩）
          const p1 = new THREE.Vector3(f.x1, f.alt1 ?? 0.42, f.y1), p2 = new THREE.Vector3(f.x2, f.alt2 ?? (beam ? 0.5 : 0.35), f.y2);
          if (!f._noStretch) for (const child of g.children) this.stretchBetween(child, p1, p2);
          const hitGlow = new THREE.Sprite(new THREE.SpriteMaterial({
            map: this.hitGlowTex, color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
          }));
          hitGlow.position.copy(p2);
          hitGlow.scale.setScalar(beam ? 0.62 : 0.4);
          hitGlow.userData.baseO = 0.68;
          g.add(hitGlow);
          // 光束/电弧 renderOrder 高于战争迷雾：雾边缘交火的弹道不被遮蔽
          g.traverse(o => { o.renderOrder = 7; });
          f._mesh = g;
          this.scene.add(g);
          this.particles.impact(f.x2, f.y2, col.getHex());
        }
        for (const child of f._mesh.children) child.material.opacity = child.userData.baseO * a;
      }
    }
    // 清理已结束的特效
    for (let i = w.fx.length - 1; i >= 0; i--) {
      const f = w.fx[i];
      if (f.ttl <= 0) {
        if (f._mesh) {
          this.disposeFxMesh(f);
          f._mesh = null;
        }
        this.meshedFx.delete(f);
        w.fx.splice(i, 1);
      } else if (f._mesh) this.meshedFx.add(f);
    }
    // 被截断挤出的特效：不再在 fx 列表里但 mesh 还挂在场景上，就地回收
    if (this.meshedFx.size) {
      const alive = new Set(w.fx);
      for (const f of this.meshedFx) {
        if (alive.has(f)) continue;
        this.disposeFxMesh(f);
        f._mesh = null;
        this.meshedFx.delete(f);
      }
    }
    // 爆炸灯衰减（秒级；暂停时冻结）
    for (const l of this.boomLights) {
      if (!l.visible) continue;
      if (frozen) continue;
      if ((l.userData.ttl -= this.frameDt) <= 0) { l.visible = false; l.intensity = 0; }
      else l.intensity *= Math.pow(0.02, this.frameDt);
    }
    // 瘫痪电弧池衰减（暂停时冻结）
    for (const a of this.stunArcs ?? []) {
      if (a.ttl > 0 && !frozen && (a.ttl -= this.frameDt) <= 0) a.line.visible = false;
    }
  }

  // 换绑新世界（开局重开所选地图）：重建地形层、清空实体网格与弹道/拖尾状态
  setWorld(world) {
    for (const f of this.meshedFx) this.disposeFxMesh(f);
    this.meshedFx.clear();
    this.particles.reset();
    this.trauma = 0;
    for (const l of this.boomLights) { l.visible = false; l.intensity = 0; }
    for (const a of this.stunArcs ?? []) { a.line.visible = false; a.ttl = 0; }
    for (const layer of this.terrainLayers) {
      this.scene.remove(layer);
      layer.traverse(m => {
        if (m.isInstancedMesh) m.dispose();
        m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose();
      });
    }
    this.terrainLayers.length = 0;
    for (const rec of this.meshMap.values()) this.disposeEntity(rec);
    this.meshMap.clear();
    this.unitBatches.reset();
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
    this.world = world;
    this.buildGround();
    this.buildWater();
    this.buildDeco();
    this.buildFogPlane();
  }

  // 特效 mesh 统一回收：飘字纹理独享需释放；Sprite 共享内置几何体不能 dispose（会毁掉全局血条）
  disposeFxMesh(f) {
    const m = f._mesh;
    if (!m) return;
    this.scene.remove(m);
    if (m.isSprite) {
      m.material.map?.dispose();
      m.material.dispose();
    } else {
      for (const child of m.children) {
        child.material.dispose();
        if (!child.isSprite) child.geometry.dispose();
      }
    }
  }

  // 瘫痪单位身上随机小电弧（复用 6 段折线，对象池上限 6 条）
  spawnStunArc(x, y) {
    this.stunArcs ??= [];
    let arc = this.stunArcs.find(a => a.ttl <= 0);
    if (!arc) {
      if (this.stunArcs.length >= 6) arc = this.stunArcs[0];
      else {
        arc = { line: new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })), ttl: 0 };
        this.scene.add(arc.line);
        this.stunArcs.push(arc);
      }
    }
    const pts = [];
    for (let i = 0; i <= 4; i++) {
      pts.push(new THREE.Vector3(x + (Math.random() - 0.5) * 0.7, 0.25 + Math.random() * 0.5, y + (Math.random() - 0.5) * 0.7));
    }
    arc.line.geometry.setFromPoints(pts);
    arc.line.visible = true;
    arc.line.material.opacity = 0.85;
    arc.ttl = 0.12;
  }

  stretchBetween(mesh, p1, p2) {
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    mesh.position.copy(mid);
    mesh.scale.y = p1.distanceTo(p2);
    mesh.lookAt(p2);
    mesh.rotateX(Math.PI / 2);
  }

  addShake(a) {
    if (!this.lowfx) this.trauma = Math.min(1, this.trauma + a);
  }

  // ---------- 建造范围可视化（placing 时高亮 margin-2 邻接的可建格） ----------
  syncBuildZone(item) {
    const w = this.world;
    if (!this.buildZoneCv) {
      this.buildZoneCv = document.createElement('canvas');
      this.buildZoneCv.width = w.w; this.buildZoneCv.height = w.h;
      this.buildZoneTex = new THREE.CanvasTexture(this.buildZoneCv);
      this.buildZonePlane = new THREE.Mesh(
        new THREE.PlaneGeometry(w.w, w.h),
        new THREE.MeshBasicMaterial({ map: this.buildZoneTex, transparent: true, opacity: 0.12, depthWrite: false }),
      );
      this.buildZonePlane.rotation.x = -Math.PI / 2;
      this.buildZonePlane.position.set(w.w / 2, 0.045, w.h / 2);
      this.buildZonePlane.renderOrder = 3;
      this.buildZonePlane.visible = false;
      this.scene.add(this.buildZonePlane);
    }
    if (!item) { this.buildZonePlane.visible = false; this._bzItem = null; return; }
    // 进入放置或每 90 tick（有新建筑落成会改变范围）重建蒙版
    if (this._bzItem !== item || w.tickCount - (this._bzTick ?? -999) >= 90) {
      this._bzItem = item; this._bzTick = w.tickCount;
      const c = this.buildZoneCv.getContext('2d');
      c.clearRect(0, 0, w.w, w.h);
      c.fillStyle = '#7ee787';
      const bs = w.buildingsOf('player');
      for (let ty = 0; ty < w.h; ty++) {
        for (let tx = 0; tx < w.w; tx++) {
          const i = w.idx(tx, ty);
          if (w.tiles[i] !== T.GRASS || w.bgrid[i] !== -1) continue;
          let near = false;
          for (const b of bs) {
            const gapX = Math.max(0, Math.max(tx - (b.tx + b.w), b.tx - (tx + 1)));
            const gapY = Math.max(0, Math.max(ty - (b.ty + b.h), b.ty - (ty + 1)));
            if (Math.max(gapX, gapY) <= ECON.placeMargin) { near = true; break; }
          }
          if (near) c.fillRect(tx, ty, 1, 1);
        }
      }
      this.buildZoneTex.needsUpdate = true;
    }
    this.buildZonePlane.visible = true;
  }

  syncMarkers() {
    const { markers, paused } = this.game;
    let count = 0;
    for (const marker of markers) {
      if (!paused) marker.ttl--;
      if (marker.ttl <= 0) continue;
      let ring = this.markerPool[count];
      if (!ring) {
        ring = new THREE.Mesh(
          new THREE.RingGeometry(0.2, 0.28, 24),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        this.markerPool.push(ring);
        this.scene.add(ring);
      }
      const alpha = marker.ttl / marker.max;
      ring.visible = true;
      ring.position.set(marker.x, 0.07, marker.y);
      ring.scale.setScalar(0.5 + (1 - alpha) * 1.6);
      ring.material.color.setHex(marker.type === 'attack' ? 0xff7b72 : 0x7ee787);
      ring.material.opacity = alpha;
      markers[count++] = marker;
    }
    markers.length = count;
    for (let index = count; index < this.markerPool.length; index++) this.markerPool[index].visible = false;
  }

  // ---------- 标记/幽灵/集结 ----------
  syncHelpers() {
    const { game, world: w } = this;
    const item = !w.observing && !game.blinkTarget && !game.novaTarget && !game.superTargeting && w.sides.player.placing;
    this.syncBuildZone(item);
    this.syncMarkers();

    // 集结点航线（选中生产建筑时显示虚线航向 + 落点旗帜）
    const selProd = [...game.selection].map(id => w.entities.get(id))
      .find(e => e?.kind === 'building' && e.side === 'player' && e.rally);
    if (selProd) {
      if (!this.rallyLine) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        this.rallyLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x7ee787, transparent: true, opacity: 0.5 }));
        this.rallyLine.frustumCulled = false;
        this.rallyFlag = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.34, 4),
          new THREE.MeshBasicMaterial({ color: 0x7ee787, transparent: true, opacity: 0.9 }),
        );
        this.scene.add(this.rallyLine, this.rallyFlag);
      }
      const p = this.rallyLine.geometry.attributes.position;
      p.setXYZ(0, selProd.x, 0.12, selProd.y);
      p.setXYZ(1, selProd.rally.x, 0.12, selProd.rally.y);
      p.needsUpdate = true;
      this.rallyLine.visible = this.rallyFlag.visible = true;
      this.rallyFlag.position.set(selProd.rally.x, 0.28 + Math.sin(performance.now() / 260) * 0.05, selProd.rally.y);
      this.rallyFlag.rotation.y = performance.now() / 600;
    } else if (this.rallyLine) {
      this.rallyLine.visible = this.rallyFlag.visible = false;
    }

    // 超武瞄准：落点预览圈跟随鼠标（青色杀伤半径圈 + 中心点，与实际打击半径一致）
    if (game.superTargeting && game.mouseTile) {
      if (!this.superAimRing) {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(ECON.super.radius - 0.16, ECON.super.radius, 48),
          new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 6;
        const dot = new THREE.Mesh(
          new THREE.CircleGeometry(0.26, 20),
          new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.9, depthWrite: false, fog: false }),
        );
        dot.rotation.x = -Math.PI / 2;
        dot.renderOrder = 6;
        g.add(ring, dot);
        this.superAimRing = g;
        this.scene.add(g);
      }
      this.superAimRing.visible = true;
      this.superAimRing.position.set(game.mouseTile.tx + 0.5, 0.08, game.mouseTile.ty + 0.5);
      this.superAimRing.scale.setScalar(1 + Math.sin(performance.now() / 200) * 0.04);
    } else if (this.superAimRing) {
      this.superAimRing.visible = false;
    }

    // Shift 队列航线：选中单位当前指令 + 排队点连线（职业玩家刚需）
    this.syncQueueLines(game, w);
    // 选中防御塔/修理厂：显示射程/工作半径圈（战术决策刚需）
    this.syncRangeRings(game, w);

    // 放置幽灵（呼吸闪烁）
    if (item && game.mouseTile && (!w.rift || w.inBuildRange('player', item, game.mouseTile.tx, game.mouseTile.ty))) {
      const def = BUILDINGS[item];
      const ok = w.canPlace('player', item, game.mouseTile.tx, game.mouseTile.ty);
      const color = ok ? 0x50ff78 : 0xff5050;
      const blink = 0.22 + Math.sin(performance.now() / 160) * 0.08;
      this.ghostBox.material.color.setHex(color);
      this.ghostEdge.material.color.setHex(color);
      this.ghostBox.material.opacity = blink;
      this.ghostBox.scale.set(def.w, 1, def.h);
      this.ghostEdge.scale.set(def.w, 1, def.h);
      const cx = game.mouseTile.tx + def.w / 2, cy = game.mouseTile.ty + def.h / 2;
      this.ghostBox.position.set(cx, 0.25, cy);
      this.ghostEdge.position.set(cx, 0.25, cy);
      this.ghostBox.visible = this.ghostEdge.visible = true;
    } else {
      this.ghostBox.visible = this.ghostEdge.visible = false;
    }
  }

  // ---------- Shift 队列航线 + 姿态标识（选中单位才画，10 帧重建一次） ----------
  syncQueueLines(game, w) {
    if (!this.qGroup) {
      this.qGroup = new THREE.Group();
      this.qGroup.frustumCulled = false;
      this.scene.add(this.qGroup);
      this._qWpGeo = new THREE.RingGeometry(0.13, 0.21, 16);
      this._qWpMat = new THREE.MeshBasicMaterial({ color: 0x7ee787, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false });
      this._qLineMat = new THREE.LineBasicMaterial({ color: 0x7ee787, transparent: true, opacity: 0.55 });
      this._qPatrolMat = new THREE.LineBasicMaterial({ color: 0x57d7e8, transparent: true, opacity: 0.7 });
      this._qTick = 0;
    }
    if (++this._qTick % 10 !== 0) return;
    const g = this.qGroup;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const c = g.children[i];
      g.remove(c);
      if (c.geometry && c.geometry !== this._qWpGeo) c.geometry.dispose();
      if (c.material && c.material !== this._qWpMat && c.material !== this._qLineMat && c.material !== this._qPatrolMat) c.material.dispose();
    }
    const orderPt = (o) => {
      if (!o) return null;
      if (o.type === 'move' || o.type === 'attackmove') return { x: o.x, y: o.y };
      if (o.type === 'patrol') return { x: o.leg ? o.x2 : o.x1, y: o.leg ? o.y2 : o.y1 };
      if (o.type === 'attack' || o.type === 'capture') {
        const t = o.targetId != null ? w.entities.get(o.targetId) : null;
        return t && !t.dead ? { x: t.x, y: t.y } : null;
      }
      return null;
    };
    for (const id of game.selection) {
      const e = w.entities.get(id);
      if (!e || e.kind !== 'unit' || e.side !== 'player' || e.dead) continue;
      const pts = [];
      const cur = orderPt(e.order);
      if (cur) pts.push(cur);
      for (const q of (e.oq || [])) {
        const p = orderPt(q);
        if (p) pts.push(p);
      }
      // 巡逻画双端点连线（青色）
      if (e.order?.type === 'patrol') {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(e.order.x1, 0.1, e.order.y1),
          new THREE.Vector3(e.order.x2, 0.1, e.order.y2),
        ]);
        const line = new THREE.Line(geo, this._qPatrolMat);
        line.renderOrder = 6;
        g.add(line);
      }
      // 固守/警戒画锚点圈（蓝=固守 / 琥珀=警戒）
      if (e.order?.type === 'hold' || e.order?.type === 'guard') {
        const ring = new THREE.Mesh(
          this._qWpGeo,
          new THREE.MeshBasicMaterial({
            color: e.order.type === 'hold' ? 0x4da3ff : 0xffc94d,
            side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(e.order.x, 0.08, e.order.y);
        ring.scale.setScalar(3);
        ring.renderOrder = 6;
        g.add(ring);
        continue;
      }
      const v3 = [new THREE.Vector3(e.x, 0.1, e.y), ...pts.map(p => new THREE.Vector3(p.x, 0.1, p.y))];
      if (v3.length < 2) continue; // 无目标无队列：不画
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(v3), this._qLineMat);
      line.renderOrder = 6;
      g.add(line);
      for (const p of pts) {
        const m = new THREE.Mesh(this._qWpGeo, this._qWpMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(p.x, 0.08, p.y);
        m.renderOrder = 6;
        g.add(m);
      }
    }
  }

  // ---------- 选中防御建筑的范围圈（10 帧重建一次） ----------
  syncRangeRings(game, w) {
    if (!this.rrGroup) {
      this.rrGroup = new THREE.Group();
      this.rrGroup.frustumCulled = false;
      this.scene.add(this.rrGroup);
      this._rrTick = 0;
    }
    if (++this._rrTick % 10 !== 0) return;
    const g = this.rrGroup;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const c = g.children[i];
      g.remove(c);
      c.geometry.dispose();
      c.material.dispose();
    }
    for (const id of game.selection) {
      const b = w.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== 'player' || b.dead) continue;
      let radius = 0, color = 0x7ee787;
      if (b.weapon && WEAPONS[b.weapon]) { radius = WEAPONS[b.weapon].range; }
      else if (BUILDINGS[b.type]?.repair) { radius = ECON.repair.radius; color = 0x57d7e8; }
      else continue;
      const pts = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(b.x + Math.cos(a) * radius, 0.07, b.y + Math.sin(a) * radius));
      }
      const ring = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.38, depthWrite: false }),
      );
      ring.renderOrder = 6;
      g.add(ring);
    }
  }

  // ---------- 相机 ----------
  updateCamera() {
    const { x, y, dist, yaw } = this.cam;
    const px = x + Math.sin(yaw) * dist * 0.62;
    const pz = y + Math.cos(yaw) * dist * 0.62;
    this.cam3.position.set(px, dist * 0.8, pz);
    this.cam3.lookAt(x, 0, y);
    // 震动：衰减的噪声偏移 + 滚转
    this.trauma = Math.max(0, this.trauma - this.frameDt * 1.7);
    if (this.trauma > 0) {
      const sh = this.trauma * this.trauma;
      const t = performance.now() / 1000;
      this.cam3.position.x += (Math.sin(t * 61) * 0.6 + Math.sin(t * 47.3) * 0.4) * sh * 0.55;
      this.cam3.position.z += (Math.sin(t * 53.7 + 2) * 0.6 + Math.sin(t * 39.1) * 0.4) * sh * 0.55;
      this.cam3.position.y += Math.sin(t * 71.3) * sh * 0.3;
      this.cam3.rotateZ(Math.sin(t * 44.6) * sh * 0.018);
    }
    // 阳光跟随目标，保证阴影范围覆盖视野
    this.sun.position.set(x + 18, 30, y + 8);
    this.sunTarget.position.set(x, 0, y);
    // 补光从相机侧打过来，避免背光面死黑
    this.fill.position.set(px, 20, pz);
    // 天空穹顶跟随相机
    this.sky.position.copy(this.cam3.position);
    if (this.waterMat && !this.game.paused) this.waterMat.uniforms.uTime.value += this.frameDt;
    // 云影缓慢漂移（暂停时冻结）
    if (this.cloudMat && !this.game.paused) {
      this.cloudMat.map.offset.x += this.frameDt * 0.0035;
      this.cloudMat.map.offset.y += this.frameDt * 0.0012;
    }
  }

  screenToTile(px, py, camera = this.cam3) {
    const ndc = new THREE.Vector2((px / this.vw) * 2 - 1, -(py / this.vh) * 2 + 1);
    this.ray.setFromCamera(ndc, camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (Math.abs(d.y) < 1e-6) return { x: 0, y: 0 };
    const t = -o.y / d.y;
    return { x: o.x + d.x * t, y: o.z + d.z * t };
  }

  // ---------- 3D 图标快照（建造栏用） ----------
  getItemIcon(item) {
    const paint = this.world.paint('player');
    const key = `${paint}:${item}`;
    if (this.iconCache.has(key)) return this.iconCache.get(key);
    if (!this.iconR) {
      this.iconR = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.iconR.setSize(128, 96);
      this.iconScene = new THREE.Scene();
      this.iconScene.add(new THREE.HemisphereLight(0x8fb8d8, 0x2a3328, 1.1));
      const key = new THREE.DirectionalLight(0xfff2dd, 2.2);
      key.position.set(2, 3, 1.5);
      this.iconScene.add(key);
      const rim = new THREE.DirectionalLight(0x7fb8ff, 1.1);
      rim.position.set(-2, 1, -2);
      this.iconScene.add(rim);
      this.iconCam = new THREE.PerspectiveCamera(40, 128 / 96, 0.1, 50);
    }
    // 科技研发没有专属模型：借用代表建筑出图
    const UPGRADE_ICON = { ap: 'radar', composite: 'radar', engine: 'radar', mining: 'refinery', super: 'npower' };
    const isUnit = !!UNITS[item];
    const modelItem = isUnit ? item : (BUILDINGS[item] ? item : (UPGRADE_ICON[item] || 'radar'));
    const def = UNITS[modelItem] || BUILDINGS[modelItem];
    const model = isUnit ? buildUnitModel(modelItem, paint) : buildBuildingModel(modelItem, paint);
    const span = isUnit ? 1.1 : Math.max(def.w, def.h) * 0.85 + 0.4;
    const d = span * 2.1;
    this.iconCam.position.set(d * 0.75, d * 0.62, d * 0.75);
    this.iconCam.lookAt(0, span * 0.2, 0);
    this.iconScene.add(model);
    this.iconR.render(this.iconScene, this.iconCam);
    const url = this.iconR.domElement.toDataURL();
    this.iconScene.remove(model);
    this.disposeModel(model);
    this.iconCache.set(key, url);
    return url;
  }

  // ---------- 主渲染 ----------
  render() {
    const now = performance.now();
    this.frameDt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    // 暂停 = 真冻结帧：粒子/序列帧/冲击波环/焦土/建筑动画/水面云影全部停住（dt=0）
    this.animDt = this.game.paused ? 0 : this.frameDt;
    this.animTime = (this.animTime ?? 0) + this.animDt; // 动画时钟：悬挂晃动/飞行浮沉用它，暂停即冻结

    this.updateCamera();
    this.syncEntities();
    this.syncProjectiles();
    this.syncFx();
    this.syncHelpers();
    this.particles.update(this.animDt);
    // 自适应性能：帧率持续 <40fps 自动降档粒子（0.6 → 0.35），手动 lowfx 不参与
    this.fpsAcc = (this.fpsAcc ?? 0) + this.frameDt;
    if (++this.fpsN >= 45) {
      const fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0; this.fpsN = 0;
      if (fps < 40 && !this.lowfx && (this.dynLevel ?? 0) < 2) {
        this.dynLevel = (this.dynLevel ?? 0) + 1;
        this.particles.setBudgetFactor(this.dynLevel === 1 ? 0.6 : 0.35);
      }
    }
    if (this.world.fogVersion !== this.lastFogTick) {
      this.lastFogTick = this.world.fogVersion;
      this.updateFogTexture();
    }
    if (this.arena) {
      const mouse = this.game.blinkPointer;
      const point = (this.game.blinkTarget || this.game.novaTarget) && mouse?.inside ? this.screenToTile(mouse.x, mouse.y) : null;
      this.arena.update(this.world, this.game, this.meshMap, point);
    }
    // 场景渲入离屏 HDR 目标，后处理链合成到屏幕（lowfx 时直接上屏）
    const rt = this.postfx.begin();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, this.cam3);
    this.renderer.setRenderTarget(null);
    this.postfx.end(now / 1000);
  }

  resize() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight;
    this.vw = w; this.vh = h;
    this.renderer.setSize(w, h, false);
    this.cam3.aspect = w / h;
    this.cam3.updateProjectionMatrix();
    this.postfx?.resize(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
    this.particles?.setViewScale(h * this.renderer.getPixelRatio(), 45);
  }
}
