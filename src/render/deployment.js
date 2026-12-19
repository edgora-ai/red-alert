import * as THREE from '../../vendor/three.module.min.js';
import { falcon, animateFalcon } from './falcon.js';
import { buildHeroTitan, buildHeroApoc, buildHeroKirov, buildHeroCarrier, isHeroSharedTexture } from './heroModels.js';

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
  const colors = map === 'plains' ? ['#96b4a5','#a2ad62','#566946','#182f30'] : ['#52748b','#304d65','#162f45','#091b2e'];
  for (let level = 0; level < 4; level++) {
    const floor = base + level * .086, peak = map === 'plains' ? .052 : .21;
    const offset = level * 623;
    const g = gradient(c.createLinearGradient(0, h * (floor - peak), 0, h * (floor + .08)), colors[level], level === 3 ? '#04121f' : '#a4bac1');
    for (let x = 0; x < w; x++) {
      const tx = x / w * 15 + offset;
      const y = h * (floor + peak * (n(tx) * .99 + n(tx * 4) * .54 + n(tx * 12) * .19 + n(tx * 31) * .081 + n(tx * 93) * .05 - .33));
      c.fillStyle = g; c.fillRect(x, Math.floor(y), 1, h);
      if (level < 3 && map !== 'plains' && rand() < (small ? .08 : .026)) tower(x, y, h * (.016 + .07 * rand()), level);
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

function disposeHangarModel(group) {
  if (!group) return;
  const mats = new Set(), geos = new Set(), maps = new Set();
  group.traverse(m => {
    if (!m.isMesh) return;
    if (m.geometry) geos.add(m.geometry);
    if (m.material) {
      if (m.material.map && !isHeroSharedTexture(m.material.map)) maps.add(m.material.map);
      mats.add(m.material);
    }
  });
  maps.forEach(t => t.dispose());
  mats.forEach(m => m.dispose());
  geos.forEach(g => g.dispose());
}

export function showDeployment() {
  document.querySelectorAll('.map-btn').forEach(btn => landscape(btn.querySelector('canvas'), btn.dataset.map));
  const bg = document.getElementById('skyline'), canvas = document.getElementById('hangar');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) { landscape(bg); return; }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(31, 1, .1, 40);
  scene.add(new THREE.HemisphereLight(0xe2f6ff, 0x486dab, 1.67));
  const key = new THREE.DirectionalLight(0xfff0d7, 3.75), rim = new THREE.DirectionalLight(0x5fcfff, 5.8);
  key.position.set(1, 4, -1); rim.position.set(-1, 1, 3); scene.add(key, rim);
  let model = null, currentKey = null;
  const buildShowcase = (kind = 'falcon', faction = 'player') => {
    const keyId = `${kind}:${faction}`;
    if (currentKey === keyId && model) return;
    const prevRotY = model?.rotation.y ?? 0;
    if (model) { scene.remove(model); disposeHangarModel(model); }
    currentKey = keyId;
    const paint = faction === 'enemy' ? 'enemy' : 'player';
    if (kind === 'titan') {
      model = buildHeroTitan(paint);
      model.scale.setScalar(1.06);
      model.position.set(0.05, -0.18, 0.12);
    } else if (kind === 'apoc') {
      model = buildHeroApoc(paint);
      model.scale.setScalar(1.36);
      model.position.set(0.05, 0.08, 0.08);
    } else if (kind === 'kirov') {
      model = buildHeroKirov(paint);
      model.scale.setScalar(0.92);
      model.position.set(0, 0.55, 0);
    } else if (kind === 'carrier') {
      model = buildHeroCarrier(paint);
      model.scale.setScalar(0.84);
      model.position.set(0, 0.52, 0);
    } else {
      model = falcon(paint);
      const plume = enginePlume(paint);
      for (const s of [-1, 1]) {
        const stream = plume.clone(); stream.position.set(-2.3, .15, s * .47);
        model.userData.airframe.body.add(stream);
      }
    }
    model.userData.showcaseKind = kind;
    model.rotation.y = prevRotY;
    rim.color.setHex(paint === 'enemy' ? 0xff7048 : 0x5fcfff);
    scene.add(model);
  };
  let activeKind = 'falcon', activeFaction = 'player';
  buildShowcase(activeKind, activeFaction);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame, cursor = 0, last = 0;
  const draw = now => {
    if (!still) frame = requestAnimationFrame(draw);
    if (now - last < 32 && now) return;
    last = now;
    const t = now / 1000;
    const ud = model.userData;
    if (ud.airframe) {
      animateFalcon(model, t, false, false);
      model.rotation.x = -.17 + Math.cos(t * .51) * .055;
      model.rotation.z = -.15 + Math.sin(t * .71) * .025;
      model.rotation.y += ((cursor * .23 + Math.sin(t * .36) * .085) - model.rotation.y) * .06;
    } else {
      model.rotation.x = 0.05;
      model.rotation.z = 0;
      model.rotation.y = (ud.showcaseKind === 'titan' ? 1.05 : ud.showcaseKind === 'apoc' ? 0.85 : 0.35) + t * 0.35 + cursor * 0.9;
      if (ud.prism) ud.prism.rotation.y = t * 2.2;
      if (ud.shieldDome) ud.shieldDome.rotation.y = t * 0.65;
      if (ud.rotors) for (const r of ud.rotors) {
        const axis = r.userData?.spinAxis || 'y';
        r.rotation[axis] += axis === 'z' ? 0.12 : 0.34;
      }
      if (ud.orbitDrones) {
        for (const d of ud.orbitDrones) {
          const a = t * 1.9 + d.userData.phase;
          const r = d.userData.radius;
          d.position.set(Math.cos(a) * r, d.userData.alt + Math.sin(a * 2) * 0.16, Math.sin(a) * r);
          d.rotation.y = -a + Math.PI / 2;
        }
      }
      if (ud.overdriveFx) ud.overdriveFx.visible = true;
    }
    renderer.render(scene, camera);
  };
  const aim = e => { cursor = e.clientX / innerWidth - .5; };
  const resize = () => {
    landscape(bg);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const d = Math.max(5.5, 7.65 / camera.aspect);
    const center = new THREE.Vector3(-.37, .67, -.07);
    camera.position.set(.61, .42, -.86).setLength(d).add(center);
    camera.lookAt(center); camera.updateProjectionMatrix();
    cancelAnimationFrame(frame); draw(0);
  };
  window.addEventListener('pointermove', aim);
  window.addEventListener('resize', resize);
  resize();
  const close = () => {
    window.removeEventListener('pointermove', aim);
    window.removeEventListener('resize', resize);
    cancelAnimationFrame(frame);
    disposeHangarModel(model);
    renderer.dispose();
  };
  close.setFaction = faction => {
    activeFaction = faction;
    buildShowcase(activeKind, activeFaction);
    draw(0);
  };
  close.setShowcase = (kind, faction = activeFaction) => {
    activeKind = kind || 'falcon';
    activeFaction = faction;
    buildShowcase(activeKind, activeFaction);
    draw(0);
  };
  return close;
}
