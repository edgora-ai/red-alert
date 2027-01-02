import * as THREE from '../../vendor/three.module.min.js';
import { T, GAME_MODES } from '../config.js';
import { createSkirmish } from '../sim/world.js';
import { getBiome } from './terrain.js';
import { falcon, animateFalcon } from './falcon.js';
import { buildUnitModel } from './models.js';
import { buildHeroTitan, buildHeroApoc, buildHeroKirov, buildHeroCarrier, isHeroSharedTexture } from './heroModels.js';
import { resolveQualityTier, resolveEffectiveQuality } from '../platform/runtime.js';

const MAP_PREVIEW_CACHE = new Map();

function getMapPreviewData(mapKey) {
  const key = mapKey || 'standard';
  if (MAP_PREVIEW_CACHE.has(key)) return MAP_PREVIEW_CACHE.get(key);
  const w = createSkirmish(20260801, key, GAME_MODES.classic);
  const neutrals = [];
  for (const e of w.entities.values()) {
    if (e.side === 'neutral' && !e.dead) neutrals.push({ x: e.x, y: e.y, type: e.type });
  }
  const spawns = (w.seats || []).map(s => ({
    x: s.spawn?.x ?? (s.side === 'player' ? 14 : w.w - 14),
    y: s.spawn?.y ?? (s.side === 'player' ? w.h - 14 : 14),
    faction: s.faction || (s.side === 'player' ? 'player' : 'enemy'),
  }));
  const bridges = (w.bridges || []).map(b => ({
    tx: b.tx, ty: b.ty, w: b.w || 3, h: b.h || 3,
  }));
  const data = { w: w.w, h: w.h, tiles: w.tiles, mapType: key, neutrals, spawns, bridges };
  MAP_PREVIEW_CACHE.set(key, data);
  return data;
}

// V91: 真实程序化俯视战略地形缩略图（直接读取 createSkirmish 真实地形/水域/高地/矿脉/桥梁/堡垒/出生点）
export function renderTacticalMapPreview(canvas, mapKey = 'standard') {
  if (!canvas) return null;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const data = getMapPreviewData(mapKey);
  const cw = canvas.width = 280;
  const ch = canvas.height = 192;
  const biome = getBiome(data.mapType);
  const palette = {
    [T.GRASS]: biome.mini?.[T.GRASS] || '#3d5846',
    [T.TREE]: biome.mini?.[T.TREE] || '#243c2c',
    [T.ROCK]: biome.mini?.[T.ROCK] || '#485058',
    [T.WATER]: biome.mini?.[T.WATER] || '#175480',
    [T.ORE]: '#f5c249',
    [T.HIGH]: biome.mini?.[T.HIGH] || '#6b7e68',
  };

  c.fillStyle = '#07121e';
  c.fillRect(0, 0, cw, ch);

  const sx = cw / data.w;
  const sy = ch / data.h;
  for (let row = 0; row < data.h; row++) {
    const start = row * data.w;
    let col = 0;
    while (col < data.w) {
      const t = data.tiles[start + col];
      let end = col + 1;
      while (end < data.w && data.tiles[start + end] === t) end++;
      c.fillStyle = palette[t] || palette[T.GRASS];
      c.fillRect(col * sx, row * sy, (end - col) * sx + 0.6, sy + 0.6);
      col = end;
    }
  }

  // 高地明暗等高线微提亮与浅水亮边，让地形层次一眼清晰
  c.fillStyle = 'rgba(255, 255, 255, 0.14)';
  for (let row = 1; row < data.h; row += 2) {
    const start = row * data.w;
    for (let col = 1; col < data.w; col += 2) {
      const t = data.tiles[start + col];
      if (t === T.HIGH && data.tiles[start - data.w + col] !== T.HIGH) {
        c.fillRect(col * sx, row * sy, sx * 2.1, sy * 1.4);
      }
    }
  }

  // 战略桥梁（醒目暖金通道）
  for (const b of data.bridges) {
    c.fillStyle = '#e8a852';
    c.fillRect(b.tx * sx, b.ty * sy, Math.max(4, b.w * sx), Math.max(4, b.h * sy));
    c.strokeStyle = 'rgba(255, 240, 190, 0.78)';
    c.lineWidth = 1;
    c.strokeRect(b.tx * sx, b.ty * sy, Math.max(4, b.w * sx), Math.max(4, b.h * sy));
  }

  // 细微战略雷达格栅
  c.strokeStyle = 'rgba(130, 215, 255, 0.10)';
  c.lineWidth = 1;
  for (let gx = 40; gx < cw; gx += 40) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, ch); c.stroke(); }
  for (let gy = 32; gy < ch; gy += 32) { c.beginPath(); c.moveTo(0, gy); c.lineTo(cw, gy); c.stroke(); }

  // 中立油井/城市堡垒战略点
  for (const n of data.neutrals) {
    const nx = n.x * sx, ny = n.y * sy;
    c.fillStyle = n.type === 'bunker_civ' ? '#66f2ff' : '#ffd85c';
    c.beginPath();
    if (n.type === 'bunker_civ') c.rect(nx - 3, ny - 3, 6, 6);
    else c.arc(nx, ny, 3.2, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(6, 16, 28, 0.85)';
    c.lineWidth = 1;
    c.stroke();
  }

  // 双方基地出生点菱形战略信标
  for (const sp of data.spawns) {
    const px = sp.x * sx, py = sp.y * sy;
    const col = sp.faction === 'enemy' ? '#ff584a' : '#4ce6ff';
    c.save();
    c.beginPath();
    c.arc(px, py, 9, 0, Math.PI * 2);
    c.fillStyle = sp.faction === 'enemy' ? 'rgba(255, 88, 74, 0.24)' : 'rgba(76, 230, 255, 0.24)';
    c.fill();
    c.translate(px, py);
    c.rotate(Math.PI / 4);
    c.fillStyle = col;
    c.fillRect(-4.2, -4.2, 8.4, 8.4);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.2;
    c.strokeRect(-4.2, -4.2, 8.4, 8.4);
    c.restore();
  }

  // 轻度四边战术暗角，保证底端地图标题清晰可读
  const vig = c.createLinearGradient(0, ch * 0.45, 0, ch);
  vig.addColorStop(0, 'rgba(6, 15, 26, 0)');
  vig.addColorStop(1, 'rgba(4, 11, 20, 0.72)');
  c.fillStyle = vig;
  c.fillRect(0, ch * 0.45, cw, ch * 0.55);
  return data;
}

// 山脊和建筑用固定种子，切换尺寸不会改变天际线的轮廓。
function landscape(canvas, map) {
  const small = !!map;
  const scale = Math.min(1.5, devicePixelRatio, 2200 / innerWidth);
  const w = canvas.width = small ? 280 : innerWidth * scale;
  const h = canvas.height = small ? 192 : innerHeight * scale;
  const c = canvas.getContext('2d');
  let seed = 3419;
  const rand = () => (seed = Math.imul(16807, seed) >>> 0) / 4294967296;
  const noise = Float32Array.from({ length: 4096 }, () => rand() - .5);
  const n = x => {
    const i = Math.floor(x), f = x - i;
    return noise[i & 4095] * (1 - f) + noise[(i + 1) & 4095] * f;
  };
  const gradient = (g, ...colors) => {
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  };
  const sky = ({ standard: ['#162d49','#fd9850','#ffe59e'], plains: ['#264763','#b2e4ec','#ffe6ac'],
    maze: ['#252345','#948bb7','#ffccab'], river: ['#122c57','#52addd','#daf6ff'] })[map]
    || ['#061020','#113251','#316084','#85b3c8','#ebd6bb'];
  const base = small ? .53 : .69;
  c.fillStyle = gradient(c.createLinearGradient(0, 0, 0, h * base), ...sky);
  c.fillRect(0, 0, w, h);
  const glow = (x, y, r, color) => {
    c.fillStyle = gradient(c.createRadialGradient(x, y, 0, x, y, r), color, color.slice(0, 7) + '00');
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  if (!small) {
    for (let i = 0; i < w * .65; i++) {
      c.fillStyle = `rgba(234,244,255,${rand() * .58})`;
      c.fillRect(rand() * w, rand() * h * .55, rand() * 1.7, rand() * 1.9);
    }
    const x = w * .692, y = h * .45, r = Math.min(w * .232, h * .354);
    glow(x - r * .56, y - r * .49, r * 1.46, '#8bdcffcc');
    c.save(); c.translate(x, y);
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2);
    c.fillStyle = gradient(c.createLinearGradient(-r * .68, -r, r * .4, r * .44), '#b8f4ff', '#5284aa', '#20456788', '#163d5c00');
    c.fill(); c.strokeStyle = '#d1f7ff9c'; c.lineWidth = 2; c.stroke();
    c.save(); c.clip(); c.rotate(-.34);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = rand() < .5 ? '#0b203608' : '#c8eeff09';
      c.fillRect((rand() - .5) * 2.2 * r, (rand() - .5) * 2 * r, r * rand() * .45, rand() ** 5 * 14);
    }
    c.restore();
    for (const radius of [1.035, 1.081, 1.32]) {
      c.beginPath(); c.arc(0, 0, r * radius, -2.62, .34);
      c.lineWidth = 1; c.strokeStyle = '#c6f2ff38'; c.stroke();
    }
    for (let i = 0; i < 210; i++) {
      c.rotate(.018);
      if (i % 30 > 23) continue;
      c.fillStyle = i % 15 ? '#dcf9ff66' : '#ffffffc9'; c.fillRect(0, r * 1.08, 1.5, i % 15 ? 4 : 13);
    }
    c.restore();
    glow(x - .59 * r, y - .8 * r, .19 * r, '#c2efffff');
    c.save(); c.translate(w * .74, h * .24); c.rotate(-.35);
    for (let i = 0; i < 65; i++) {
      const sx = (rand() - .5) * w, sy = (rand() - .5) * h;
      c.fillStyle = gradient(c.createLinearGradient(sx, sy, sx + w * .2, sy), i % 6 ? '#d8f5ff6b' : '#ffb473', '#a7eaff00');
      c.fillRect(sx, sy, w * rand() * .24, i % 6 ? 1 : 2);
    }
    c.restore();
  }
  glow(w * .57, h * (base - .03), h * .36, '#ffb774db');
  // 远处积云和逐层雾化的山谷。
  for (let i = 0; i < 530; i++) {
    const x = rand() * w, y = (base - .01 - (.23 + n(x / w * 7) * .18) * rand()) * h;
    c.save(); c.translate(x, y); c.scale(4.3, 1);
    glow(0, 0, rand() * h * .062, i % 3 ? '#fcf5eb16' : '#24587a13'); c.restore();
  }
  const tower = (x, y, size, depth) => {
    c.save(); c.translate(x, y); c.scale(size, size);
    const light = depth === 0 ? '#ffe4a0' : '#ff783f';
    for (let i = 0; i < 9; i++) {
      const sx = (rand() - .5) * .65, sy = -rand() * .74 - .11, width = .04 + rand() * .13;
      c.fillStyle = ['#4a6273','#223c54','#0a2034'][depth]; c.fillRect(sx, sy, width, 1 - sy);
      c.fillRect(sx + .01, sy - .18, .009, .2);
      c.fillStyle = '#add9f833'; c.fillRect(sx, sy, width * .21, -sy);
      c.fillStyle = light; c.fillRect(sx, sy - .18, .02, .013);
      for (let j = 0; j < 12; j++) {
        c.fillStyle = rand() > .7 ? '#fff2c4' : '#88e3ff70';
        c.fillRect(sx + rand() * width, sy * rand(), .018 + rand() * .04, .006);
      }
    }
    c.restore();
  };
  const colors = map === 'plains' ? ['#96b4a5','#a2ad62','#566946','#182f30']
    : map === 'arctic' ? ['#cfe6f7','#9ec3df','#5a82a6','#1e3b56']
    : map === 'urban' ? ['#6b6172','#494e62','#283040','#111722']
    : ['#52748b','#304d65','#162f45','#091b2e'];
  for (let level = 0; level < 4; level++) {
    const floor = base + level * .086, peak = map === 'plains' ? .052 : map === 'arctic' ? .27 : map === 'urban' ? .12 : .21;
    const offset = level * 623;
    const g = gradient(c.createLinearGradient(0, h * (floor - peak), 0, h * (floor + .08)), colors[level], level === 3 ? '#04121f' : map === 'arctic' ? '#eef8ff' : '#a4bac1');
    for (let x = 0; x < w; x++) {
      const tx = x / w * 15 + offset;
      const y = h * (floor + peak * (n(tx) * .99 + n(tx * 4) * .54 + n(tx * 12) * .19 + n(tx * 31) * .081 + n(tx * 93) * .05 - .33));
      c.fillStyle = g; c.fillRect(x, Math.floor(y), 1, h);
      if (level < 3 && map !== 'plains' && map !== 'arctic' && rand() < (small ? (map === 'urban' ? .22 : .08) : .026)) tower(x, y, h * (.016 + .07 * rand()), level);
    }
    if (level === 1 && !small) {
      for (const [x, height] of [[.46, .15],[.505,.225],[.894,.196],[.983,.32]]) tower(w * x, h * .81, h * height, 1);
      glow(w * .59, h * .675, h * .215, '#ffe3b4dd');
    }
    if (level === 2 && !small) {
      for (let i = 0; i < 120; i++) tower(rand() * w, h * (.85 + rand() * .08), h * (.024 + .115 * rand()), 2);
      for (let i = 0; i < 80; i++) glow(rand() * w, h * .785, h * .093, '#87d3ff1d');
    }
  }
  if (map === 'river') {
    c.fillStyle = '#5ccfff'; c.beginPath(); c.moveTo(141, 82); c.bezierCurveTo(40,130,260,94,60,192); c.lineTo(200,192); c.bezierCurveTo(249,84,70,130,141,82); c.fill();
  }
  if (map === 'maze') for (let i = 0; i < 7; i++) tower(i * 50, 155, 75 + rand() * 70, 1);
  if (map === 'urban') {
    for (let i = 0; i < 9; i++) tower(14 + i * 34, 150, 56 + rand() * 82, 2);
    glow(w * .52, h * .58, h * .28, '#ff9c4844');
  }
  if (map === 'arctic') {
    glow(w * .5, h * .34, h * .38, '#90eeff55');
  }
  if (map === 'standard') tower(164, 128, 103, 2);
  if (!small) {
    for (let i = 0; i < 180; i++) {
      const x = rand() * w, y = h * (1 - rand() ** 2 * .49);
      glow(x, y, 10, '#ff702d40'); c.fillStyle = '#ffbc78';
      c.save(); c.translate(x, y); c.rotate(-.67); c.fillRect(0, 0, 1 + 7 * rand() ** 5, 1.6); c.restore();
    }
  }
}

function enginePlume(faction = 'player') {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const c = cv.getContext('2d');
  const stops = faction === 'enemy'
    ? [[46, '#ff3a1f'], [18, '#ff8e36'], [5, '#fff3dc']]
    : [[46, '#007aff'], [18, '#00eaff'], [5, '#efffff']];
  for (const [height, tint] of stops) {
    const g = c.createLinearGradient(0, 0, cv.width, 0);
    g.addColorStop(0, tint + '00'); g.addColorStop(.78, tint + '88'); g.addColorStop(1, tint);
    c.shadowColor = tint; c.shadowBlur = height * .75; c.fillStyle = g;
    c.beginPath(); c.moveTo(0,48); c.lineTo(512,48 - height); c.lineTo(512,48 + height); c.fill();
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const plume = new THREE.Mesh(new THREE.PlaneGeometry(2.1, .32), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  plume.rotation.x = Math.PI * .25;
  return plume;
}

const HANGAR_TEX_SLOTS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap',
];

export function disposeHangarModel(group) {
  if (!group) return;
  const mats = new Set(), geos = new Set(), maps = new Set();
  group.traverse(m => {
    if (!m.isMesh) return;
    if (m.geometry && !m.geometry.userData?.shared) geos.add(m.geometry);
    const list = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
    for (const mat of list) {
      if (!mat) continue;
      for (const slot of HANGAR_TEX_SLOTS) {
        const tex = mat[slot];
        if (tex && !isHeroSharedTexture(tex) && !tex.userData?.shared) maps.add(tex);
      }
      if (!mat.userData?.shared) mats.add(mat);
    }
  });
  maps.forEach(t => t.dispose());
  mats.forEach(m => m.dispose());
  geos.forEach(g => g.dispose());
}

function createStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c1926);
  const panel = (w, h, col, x, y, z, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
    envScene.add(m);
  };
  panel(14, 14, 0xd8f0ff, 0, 8, 0, Math.PI / 2, 0);    // 顶置柔光箱
  panel(12, 8, 0xffe4b8, 7, 3, -5, 0, -Math.PI / 4);  // 暖金主反射板
  panel(12, 8, 0x45c8ff, -7, 2, 6, 0, Math.PI * 0.75); // 冰蓝轮廓反光板
  panel(18, 18, 0x162638, 0, -6, 0, -Math.PI / 2, 0);
  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  pmrem.dispose();
  return rt;
}

function createTurntable() {
  const g = new THREE.Group();
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(1.48, 1.66, 0.1, 40),
    new THREE.MeshStandardMaterial({ color: 0x101c28, roughness: 0.3, metalness: 0.85 }),
  );
  pad.position.y = -0.05;
  pad.receiveShadow = true;
  const innerPad = new THREE.Mesh(
    new THREE.CylinderGeometry(1.22, 1.28, 0.03, 36),
    new THREE.MeshStandardMaterial({ color: 0x192a3c, roughness: 0.4, metalness: 0.78 }),
  );
  innerPad.position.y = 0.01;
  innerPad.receiveShadow = true;
  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(1.54, 0.022, 10, 56),
    new THREE.MeshBasicMaterial({ color: 0x38ecff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring1.rotation.x = Math.PI / 2; ring1.position.y = 0.015;
  const ring2 = new THREE.Mesh(
    new THREE.RingGeometry(1.16, 1.24, 48),
    new THREE.MeshBasicMaterial({ color: 0x7ef8ff, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.028;
  const accents = [ring1, ring2];
  const pylons = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const p = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.22, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x243444, roughness: 0.35, metalness: 0.8 }),
    );
    p.position.set(Math.cos(a) * 1.62, 0.06, Math.sin(a) * 1.62);
    p.rotation.y = -a;
    const tip = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.04, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x38ecff }),
    );
    tip.position.set(Math.cos(a) * 1.62, 0.18, Math.sin(a) * 1.62);
    tip.rotation.y = -a;
    accents.push(tip);
    pylons.add(p, tip);
  }
  const outerArcs = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(
      new THREE.RingGeometry(1.74, 1.82, 12, 1, (i / 6) * Math.PI * 2, 0.65),
      new THREE.MeshBasicMaterial({ color: 0x38ecff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    seg.rotation.x = -Math.PI / 2; seg.position.y = 0.015;
    accents.push(seg);
    outerArcs.add(seg);
  }
  g.add(pad, innerPad, ring1, ring2, pylons, outerArcs);
  g.userData = { accents, outerArcs };
  return g;
}

// 电影级机库体积聚光灯锥 + 64 颗 3D 浮升能量火花尘埃
function createHangarAtmosphere() {
  const g = new THREE.Group();
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0x45dcff) } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; void main() { float fade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y); gl_FragColor = vec4(uColor, fade * 0.095); }`,
  });
  const cone1 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.6, 8.5, 24, 1, true), beamMat);
  cone1.position.set(0.6, 2.8, -0.4); cone1.rotation.z = 0.24;
  const cone2 = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.8, 7.5, 20, 1, true), beamMat);
  cone2.position.set(-1.1, 2.5, 0.9); cone2.rotation.z = -0.32;
  g.add(cone1, cone2);

  const count = 64;
  const pos = new Float32Array(count * 3);
  const meta = [];
  for (let i = 0; i < count; i++) {
    const ang = (i * 2.39996) % (Math.PI * 2);
    const r = 0.7 + ((i * 73) % 100) / 100 * 2.6;
    const y = -0.8 + ((i * 37) % 100) / 100 * 4.2;
    pos[i * 3] = Math.cos(ang) * r;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = Math.sin(ang) * r;
    meta.push({ ang, r, y0: y, spd: 0.18 + (i % 7) * 0.05 });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pMat = new THREE.PointsMaterial({ color: 0x6ef6ff, size: 0.065, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks = new THREE.Points(pGeo, pMat);
  g.add(sparks);

  // PR #21 电影级远景战区动态弹道曳光 + 轨道空降流光 + 周期全息扫描环（零静态死板感）
  const scanRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.42, 0.015, 8, 56),
    new THREE.MeshBasicMaterial({ color: 0x58f2ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  scanRing.rotation.x = Math.PI / 2;
  g.add(scanRing);

  const tracers = [];
  for (let i = 0; i < 6; i++) {
    const isWarm = i % 2 === 0;
    const tr = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.022, 2.2 + (i % 3) * 0.8, 6, 1, true),
      new THREE.MeshBasicMaterial({
        color: isWarm ? 0xffa64d : 0x58ecff, transparent: true, opacity: 0.48,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    tr.rotation.z = isWarm ? -0.52 : 0.46;
    tr.userData = {
      phase: i * 1.17,
      speed: 0.36 + (i % 3) * 0.14,
      x0: -3.2 + (i % 3) * 3.1,
      z0: 3.4 + (i % 2) * 1.8,
      dir: isWarm ? 1 : -1,
    };
    g.add(tr);
    tracers.push(tr);
  }

  g.userData = { beamMat, sparks, pGeo, pMat, meta, scanRing, tracers, cone1, cone2 };
  return g;
}

export function showDeployment() {
  document.querySelectorAll('.map-btn').forEach(btn => renderTacticalMapPreview(btn.querySelector('canvas'), btn.dataset.map));
  const bg = document.getElementById('skyline'), canvas = document.getElementById('hangar');
  const q = resolveEffectiveQuality(resolveQualityTier());
  const isMob = !!q.mobileOptimized;
  const gl = canvas.getContext('webgl2', { antialias: !isMob, alpha: true, powerPreference: isMob ? 'low-power' : 'high-performance' });
  if (!gl) { landscape(bg); return; }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: !isMob });
  renderer.debug.checkShaderErrors = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMob ? Math.min(q.dprCap || 1.25, 1.35) : 1.5));
  renderer.shadowMap.enabled = !!q.shadows;
  renderer.shadowMap.type = q.shadowFast ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(31, 1, .1, 40);
  let envRT = createStudioEnv(renderer);
  scene.environment = envRT.texture;
  scene.add(new THREE.HemisphereLight(0xd4e8fa, 0x263952, 1.05));
  const key = new THREE.DirectionalLight(0xfff0d4, 3.05), rim = new THREE.DirectionalLight(0x60d2ff, 4.4);
  const fill = new THREE.DirectionalLight(0x8bb6dc, 0.85);
  key.position.set(2.4, 4.4, -2.2); rim.position.set(-2.4, 1.6, 3.0); fill.position.set(1.6, 1.2, 2.8);
  key.castShadow = !!q.shadows;
  const shSz = isMob ? Math.min(q.shadowSize || 512, 512) : 1024;
  key.shadow.mapSize.set(shSz, shSz);
  key.shadow.camera.left = key.shadow.camera.bottom = -3.0;
  key.shadow.camera.right = key.shadow.camera.top = 3.0;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 14;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.02;
  scene.add(key, rim, fill);
  const turntable = createTurntable();
  turntable.visible = false;
  const atmos = createHangarAtmosphere();
  scene.add(turntable, atmos);
  let model = null, currentKey = null, modelStartMs = 0, dragYaw = 0, dragging = false, dragX = 0;
  const buildShowcase = (kind = 'falcon', faction = 'player') => {
    const keyId = `${kind}:${faction}`;
    if (currentKey === keyId && model) return;
    if (model) { scene.remove(model); disposeHangarModel(model); }
    currentKey = keyId;
    modelStartMs = performance.now();
    dragYaw = 0;
    const paint = faction === 'enemy' ? 'enemy' : 'player';
    const isGround = kind === 'titan' || kind === 'apoc' || kind === 'prism';
    turntable.visible = isGround;
    const accent = paint === 'enemy' ? 0xff5a36 : 0x38ecff;
    for (const m of turntable.userData.accents) m.material.color.setHex(accent);
    atmos.userData.beamMat.uniforms.uColor.value.setHex(accent);
    atmos.userData.pMat.color.setHex(paint === 'enemy' ? 0xffaa62 : 0x6ef6ff);
    atmos.userData.scanRing.material.color.setHex(accent);
    if (kind === 'titan') {
      model = buildHeroTitan(paint);
      model.scale.setScalar(0.86);
      model.position.set(0.06, -0.04, 0.08);
      turntable.position.set(0.06, -0.04, 0.08);
      // 机库静态检视隐藏外层穹顶球壳，充分裸露四翼光刃、全息前臂盾与精细铜缆轨道炮！
      if (model.userData.shieldDome) model.userData.shieldDome.visible = false;
    } else if (kind === 'apoc') {
      model = buildHeroApoc(paint);
      model.scale.setScalar(1.24);
      model.position.set(0.06, 0.18, 0.08);
      turntable.position.set(0.06, 0.18, 0.08);
    } else if (kind === 'prism') {
      model = buildUnitModel('prism', paint);
      model.scale.setScalar(1.62);
      model.position.set(0.06, 0.22, 0.08);
      turntable.position.set(0.06, 0.22, 0.08);
    } else if (kind === 'gunship') {
      model = buildUnitModel('gunship', paint);
      model.scale.setScalar(1.22);
      model.position.set(0, 0.92, 0);
    } else if (kind === 'kirov') {
      model = buildHeroKirov(paint);
      model.scale.setScalar(0.92);
      model.position.set(0, 0.68, 0);
    } else if (kind === 'carrier') {
      model = buildHeroCarrier(paint);
      model.scale.setScalar(0.82);
      model.position.set(0, 0.66, 0);
    } else {
      model = falcon(paint);
      model.position.set(0, 0.24, 0);
      const plume = enginePlume(paint);
      for (const s of [-1, 1]) {
        const stream = plume.clone(); stream.position.set(-2.3, .15, s * .47);
        model.userData.airframe.body.add(stream);
      }
    }
    model.userData.showcaseKind = kind;
    rim.color.setHex(paint === 'enemy' ? 0xff7048 : 0x5fcfff);
    scene.add(model);
  };
  let activeKind = 'falcon', activeFaction = 'player';
  buildShowcase(activeKind, activeFaction);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0, cursor = 0, last = 0, closed = false, contextLost = false;
  const draw = now => {
    if (closed) return;
    if (!still) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    }
    if (contextLost || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (now - last < 32 && now) return;
    last = now;
    const t = now / 1000;
    const localT = Math.max(0, (performance.now() - modelStartMs) / 1000);
    const ud = model.userData;
    if (turntable.visible) {
      turntable.rotation.y = -t * 0.22;
      turntable.userData.outerArcs.rotation.y = t * 0.55;
    }
    const pa = atmos.userData.pGeo.attributes.position;
    for (let i = 0; i < atmos.userData.meta.length; i++) {
      const m = atmos.userData.meta[i];
      const y = -0.8 + ((m.y0 + 0.8 + t * m.spd) % 4.2);
      const a = m.ang + t * 0.12;
      pa.setXYZ(i, Math.cos(a) * m.r, y, Math.sin(a) * m.r);
    }
    pa.needsUpdate = true;
    // 电影级扫描环 + 探照灯微摆 + 远景战区流光曳光
    const scanPhase = (t * 0.32) % 1;
    atmos.userData.scanRing.position.y = -0.15 + scanPhase * 2.55;
    atmos.userData.scanRing.material.opacity = Math.sin(scanPhase * Math.PI) * 0.55;
    atmos.userData.scanRing.scale.setScalar(0.92 + Math.sin(scanPhase * Math.PI) * 0.14);
    atmos.userData.cone1.rotation.z = 0.24 + Math.sin(t * 0.45) * 0.08;
    atmos.userData.cone2.rotation.z = -0.32 + Math.cos(t * 0.38) * 0.09;
    for (const tr of atmos.userData.tracers) {
      const m = tr.userData;
      const p = (t * m.speed + m.phase) % 1;
      tr.position.set(m.x0 + p * 4.4 * m.dir, -0.6 + p * 4.8, m.z0);
      tr.material.opacity = Math.sin(p * Math.PI) * 0.42;
    }
    if (ud.airframe) {
      animateFalcon(model, t, false, false);
      model.rotation.x = -.17 + Math.cos(t * .51) * .055;
      model.rotation.z = -.15 + Math.sin(t * .71) * .025;
      model.rotation.y += ((cursor * .23 + dragYaw + Math.sin(t * .36) * .085) - model.rotation.y) * .06;
    } else {
      // 切换机型时以最具威慑力的前 3/4 英雄视角平缓展示（正对头雕/主炮/胸口反应堆，支持左键 360° 拖拽检视）
      const baseYaw = { titan: 1.32, gunship: 0.62, apoc: 0.72, prism: 0.86, kirov: 0.58, carrier: 0.48 }[ud.showcaseKind] ?? 0.65;
      model.rotation.x = 0.04;
      model.rotation.z = 0;
      model.rotation.y = baseYaw + localT * 0.16 + cursor * 0.6 + dragYaw;
      if (ud.prism) ud.prism.rotation.y = t * 2.2;
      if (ud.spinRings) ud.spinRings.forEach((r, i) => { r.rotation.z = t * (i % 2 ? -1.4 : 1.8); });
      if (ud.shieldDome) {
        ud.shieldDome.rotation.y = t * 0.45;
        if (ud.shieldDome.userData?.shaderMat) ud.shieldDome.userData.shaderMat.uniforms.uTime.value = t;
      }
      if (ud.rotors) for (const r of ud.rotors) {
        const axis = r.userData?.spinAxis || 'y';
        r.rotation[axis] += axis === 'z' ? 0.12 : 0.34;
      }
      if (ud.orbitDrones) {
        for (const d of ud.orbitDrones) {
          const a = t * 1.9 + d.userData.phase;
          const r = d.userData.radius;
          d.position.set(Math.cos(a) * r, d.userData.alt + Math.sin(a * 2) * 0.16, Math.sin(a) * r);
          d.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a));
        }
      }
      if (ud.overdriveFx) ud.overdriveFx.visible = true;
    }
    renderer.render(scene, camera);
  };
  const onDown = e => {
    if (e.button !== 0 || e.target?.closest?.('.briefing, .lobby-tools, #showcaseBar, dialog')) return;
    dragging = true; dragX = e.clientX;
  };
  const aim = e => {
    if (dragging) { dragYaw += (e.clientX - dragX) * 0.008; dragX = e.clientX; return; }
    cursor = e.clientX / innerWidth - .5;
  };
  const onUp = () => { dragging = false; };
  const onCtxLost = e => { e?.preventDefault?.(); contextLost = true; };
  const onCtxRestored = () => {
    contextLost = false;
    try {
      envRT?.dispose?.();
      envRT = createStudioEnv(renderer);
      scene.environment = envRT.texture;
      if (key.shadow?.map) { key.shadow.map.dispose(); key.shadow.map = null; }
      renderer.shadowMap.needsUpdate = true;
      resize();
    } catch (_) { /* noop */ }
  };
  const resize = () => {
    landscape(bg);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!(w > 0 && h > 0)) return;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const d = Math.max(5.5, 7.65 / camera.aspect);
    const center = new THREE.Vector3(-.37, .67, -.07);
    camera.position.set(.61, .42, -.86).setLength(d).add(center);
    camera.lookAt(center); camera.updateProjectionMatrix();
    cancelAnimationFrame(frame); draw(0);
  };
  window.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', aim);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', onCtxLost, false);
  canvas.addEventListener('webglcontextrestored', onCtxRestored, false);
  resize();
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', aim);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('resize', resize);
    canvas.removeEventListener('webglcontextlost', onCtxLost);
    canvas.removeEventListener('webglcontextrestored', onCtxRestored);
    cancelAnimationFrame(frame);
    frame = 0;
    disposeHangarModel(model);
    disposeHangarModel(turntable);
    atmos.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    key.shadow?.map?.dispose?.();
    envRT?.dispose();
    try { renderer.forceContextLoss?.(); } catch (_) { /* noop */ }
    renderer.dispose();
    if (canvas.parentNode) canvas.parentNode.replaceChild(canvas.cloneNode(false), canvas);
  };
  close.setFaction = faction => {
    if (closed) return;
    activeFaction = faction;
    buildShowcase(activeKind, activeFaction);
    cancelAnimationFrame(frame);
    draw(0);
  };
  close.setShowcase = (kind, faction = activeFaction) => {
    if (closed) return;
    activeKind = kind || 'falcon';
    activeFaction = faction;
    buildShowcase(activeKind, activeFaction);
    cancelAnimationFrame(frame);
    draw(0);
  };
  return close;
}
