// PR #27 活态世界与战场微故事系统（纯渲染/展示层，零模拟影响、零 Math.random 渗入模拟）
// 包含：单兵呼号与服役履历 / 地形自适应车辙配色 / 载具发动机尾气签名 / 战地微语气泡 / 惊飞林鸟群 / 水面涟漪 / 抛壳黄铜弹壳池

import * as THREE from '../../vendor/three.module.min.js';
import { T, TICK_RATE } from '../config.js';

// ================== 1. 单位战术呼号与个人战场履历 ==================

const CALLSIGN_POOL = {
  rifle:      { zh: ['猎犬', '孤狼', '尖兵', '铁靴'], en: ['HOUND', 'WOLF', 'SCOUT', 'BOOT'] },
  rocket:     { zh: ['破甲', '毒刺', '雷矢', '穿云'], en: ['STING', 'JAVELIN', 'PIKE', 'BOLT'] },
  sniper:     { zh: ['幽影', '夜枭', '冷月', '无声'], en: ['WRAITH', 'OWL', 'FROST', 'GHOST'] },
  flamer:     { zh: ['赤焰', '熔炉', '焦土', '火龙'], en: ['PYRO', 'EMBER', 'SCORCH', 'DRAKE'] },
  engineer:   { zh: ['扳手', '巧匠', '工兵', '铁桥'], en: ['WRENCH', 'SPARK', 'SAPPER', 'RIVET'] },
  cheetah:    { zh: ['战狼', '疾豹', '尖刀', '奔雷'], en: ['CHEETAH', 'SABER', 'VIPER', 'LANCE'] },
  tyrant:     { zh: ['赤熊', '重锤', '铁砧', '蛮牛'], en: ['BEAR', 'HAMMER', 'ANVIL', 'BISON'] },
  hunter:     { zh: ['猎鹰', '防空', '蜂鸟', '天网'], en: ['FALCON', 'FLAK', 'HORNET', 'AEGIS'] },
  prism:      { zh: ['星棱', '折射', '曦光', '极光'], en: ['PRISM', 'RAY', 'SOLAR', 'LUX'] },
  mirage:     { zh: ['幻影', '海市', '林影', '迷踪'], en: ['MIRAGE', 'SHADE', 'VEIL', 'PHANTOM'] },
  aurora:     { zh: ['极昼', '离子', '破晓', '辉光'], en: ['AURORA', 'ION', 'DAWN', 'NOVA'] },
  mlrs:       { zh: ['雷霆', '火雨', '天火', '轰鸣'], en: ['THUNDER', 'SALVO', 'HAIL', 'FURY'] },
  longsword:  { zh: ['长剑', '断空', '御风', '流星'], en: ['BLADE', 'METEOR', 'ZEPHYR', 'ARROW'] },
  hovercraft: { zh: ['破浪', '踏海', '狂鲨', '渡江'], en: ['SURF', 'SHARK', 'TIDE', 'RIDER'] },
  harvester:  { zh: ['金驮', '掘金', '矿王', '满载'], en: ['MULE', 'DIGGER', 'NUGGET', 'HAUL'] },
  mcv:        { zh: ['先锋', '基石', '总署', '方舟'], en: ['PIONEER', 'ARK', 'BASTION', 'CORE'] },
  titan:      { zh: ['神盾', '泰坦', '巨灵', '擎天'], en: ['TITAN', 'ATLAS', 'COLOSSUS', 'PRIME'] },
  apoc:       { zh: ['天启', '末日', '赤皇', '巨兽'], en: ['APOC', 'REAPER', 'KRONOS', 'BEHEMOTH'] },
  kirov:      { zh: ['基洛夫', '铁穹', '苍穹', '赤云'], en: ['KIROV', 'ZEPPELIN', 'SKYIRON', 'STORM'] },
  carrier:    { zh: ['陨星', '天穹', '母舰', '星舰'], en: ['METEOR', 'ZENITH', 'CARRIER', 'SOVEREIGN'] },
  gunship:    { zh: ['晨曦', '游隼', '苍鹰', '天刃'], en: ['DAWN', 'PEREGRINE', 'TALON', 'BLADE'] },
  vanguard:   { zh: ['光棱统帅', '星穹骑士'], en: ['PRISM-PRIME', 'VANGUARD-1'] },
  volkov:     { zh: ['磁暴元帅', '铁幕先锋'], en: ['VOLKOV-1', 'TESLA-PRIME'] },
};

export function unitCallsign(e, en = false) {
  if (!e || e.kind !== 'unit') return '';
  const entry = CALLSIGN_POOL[e.type] || { zh: ['铁卫', '先锋'], en: ['UNIT', 'ALPHA'] };
  const list = en ? entry.en : entry.zh;
  const tag = list[(e.id || 0) % list.length];
  const num = String(((e.id || 1) % 99) + 1).padStart(2, '0');
  return `${tag}-${num}`;
}

export function unitServiceRecord(e, tickCount = 0, en = false) {
  if (!e || e.kind !== 'unit') return '';
  const callsign = unitCallsign(e, en);
  const secs = Math.max(0, Math.floor((tickCount - (e.bornTick ?? 0)) / TICK_RATE));
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  const kills = e.kills || 0;
  const hpRatio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
  const mood = hpRatio < 0.35
    ? (en ? 'Battle-Scarred' : '伤痕累累')
    : (e.level || 0) >= 2
      ? (en ? 'Living Legend' : '王牌老兵')
      : kills >= 3
        ? (en ? 'Seasoned' : '百战精锐')
        : (en ? 'Combat Ready' : '士气高昂');
  return en
    ? `Callsign ${callsign} · Service ${mm}:${ss}${kills ? ` · ${kills} Kills` : ''} · ${mood}`
    : `呼号「${callsign}」· 服役 ${mm}:${ss}${kills ? ` · 击毁 ${kills} 敌` : ''} · ${mood}`;
}

// ================== 2. 载具发动机尾气签名与地形车辙风格 ==================

export const EXHAUST_PROFILE = {
  cheetah:    { kind: 'diesel', offset: -0.68, height: 0.42, rate: 0.16, heavy: false },
  tyrant:     { kind: 'diesel', offset: -0.78, height: 0.48, rate: 0.13, heavy: true },
  apoc:       { kind: 'diesel', offset: -0.96, height: 0.62, rate: 0.10, heavy: true },
  harvester:  { kind: 'diesel', offset: -0.82, height: 0.56, rate: 0.14, heavy: true },
  mcv:        { kind: 'diesel', offset: -0.92, height: 0.60, rate: 0.14, heavy: true },
  mlrs:       { kind: 'diesel', offset: -0.74, height: 0.44, rate: 0.17, heavy: false },
  longsword:  { kind: 'diesel', offset: -0.78, height: 0.46, rate: 0.16, heavy: false },
  hunter:     { kind: 'diesel', offset: -0.62, height: 0.40, rate: 0.18, heavy: false },
  hovercraft: { kind: 'diesel', offset: -0.76, height: 0.58, rate: 0.15, heavy: false },
  prism:      { kind: 'ion',    offset: -0.66, height: 0.50, rate: 0.22, heavy: false },
  mirage:     { kind: 'ion',    offset: -0.64, height: 0.44, rate: 0.26, heavy: false },
  aurora:     { kind: 'ion',    offset: -0.68, height: 0.48, rate: 0.20, heavy: false },
  titan:      { kind: 'ion',    offset: -0.52, height: 1.45, rate: 0.20, heavy: true },
  vanguard:   { kind: 'ion',    offset: -0.28, height: 0.85, rate: 0.28, heavy: false },
  volkov:     { kind: 'tesla',  offset: -0.32, height: 1.15, rate: 0.24, heavy: true },
};

export function trackStyleForTile(tile, mapType = 'standard', weather = 'clear') {
  if (weather === 'snow') return { tint: 0x526d88, opacity: 0.62, mudCol: 0xdcebf7 };
  if (tile === T.ORE) return { tint: 0x5e481a, opacity: 0.64, mudCol: 0xd8b24c };
  if (tile === T.HIGH) return { tint: 0x3b4248, opacity: 0.56, mudCol: 0x8f8a7c };
  if (mapType === 'maze') return { tint: 0x1a1616, opacity: 0.68, mudCol: 0x483c36 };
  if (mapType === 'river' || weather === 'rain') return { tint: 0x241c13, opacity: 0.72, mudCol: 0x423222 };
  return { tint: 0x2e2519, opacity: 0.62, mudCol: 0x5c4a34 };
}

// ================== 3. 战地情境微语气泡（让每个活下来的兵都有故事） ==================

const BARKS = {
  lowHp: {
    zh: ['装甲见底，请求支援！', '引擎冒烟了，撑住！', '快去修理厂！'],
    en: ['Hull critical — need repairs!', 'Engine smoking — hold on!', 'Get me to a Repair Bay!'],
    color: '#ffae66',
  },
  repaired: {
    zh: ['焕然一新，重返前线！', '装甲焊牢了，继续干！', '满血复活！'],
    en: ['All patched up — rolling out!', 'Fresh weld, back in action!', 'Good as new!'],
    color: '#7ef7b2',
  },
  veteran: {
    zh: ['老兵不死，火力全开！', '又添一道战功勋章！'],
    en: ['Veteran stripe earned!', 'Battle-hardened and lethal!'],
    color: '#ffe066',
  },
  waterSkim: {
    zh: ['气垫全开，踏浪奇袭！', '越过河面，包抄敌后！'],
    en: ['Skirts inflated — skimming water!', 'Crossing the river flank!'],
    color: '#7ef9ff',
  },
};

export function pickUnitBark(trigger, entityId = 0, en = false) {
  const pool = BARKS[trigger];
  if (!pool) return null;
  const list = en ? pool.en : pool.zh;
  return { text: list[Math.abs(entityId) % list.length], color: pool.color };
}

// ================== 4. 3D 惊飞林鸟群（掠翼剪影 + 展翅拍打/滑翔交替 + 转弯侧倾压坡，真实生态飞鸟） ==================

function makeSwallowWingGeometry() {
  // 舒展微后掠的尖梢飞鸟翼形（双段弯折羽翼，告别呆板矩形纸条）
  const g = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // 内翼段（根部到翼肘）
    0.00, 0.00,  0.048,
    0.16, 0.015, 0.036,
    0.00, 0.00, -0.052,
    0.16, 0.015, 0.036,
    0.16, 0.015,-0.042,
    0.00, 0.00, -0.052,
    // 外翼段（翼肘向后掠尖梢收束）
    0.16, 0.015, 0.036,
    0.34,-0.012,-0.048,
    0.16, 0.015,-0.042,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

export class StartledFlockSystem {
  constructor(scene, maxBirds = 28) {
    this.scene = scene;
    this.birds = [];
    const wingGeo = makeSwallowWingGeometry();
    const bodyGeo = new THREE.ConeGeometry(0.036, 0.24, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const tailGeo = new THREE.BufferGeometry();
    tailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, -0.09, -0.048, 0.005, -0.20, 0.048, 0.005, -0.20,
    ]), 3));
    tailGeo.computeVertexNormals();

    for (let i = 0; i < maxBirds; i++) {
      const g = new THREE.Group();
      const bodyCol = i % 3 === 0 ? 0xeef1f0 : i % 3 === 1 ? 0xd9cbb6 : 0xc6cfd6;
      const wingCol = i % 3 === 0 ? 0xcfd6dc : i % 3 === 1 ? 0xb5a38d : 0x9aa8b4;
      const bodyMat = new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.78, metalness: 0.05 });
      const wingMat = new THREE.MeshStandardMaterial({ color: wingCol, roughness: 0.82, metalness: 0.04, side: THREE.DoubleSide });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const tail = new THREE.Mesh(tailGeo, wingMat);
      const wingL = new THREE.Mesh(wingGeo, wingMat);
      const wingR = new THREE.Mesh(wingGeo, wingMat);
      wingR.scale.x = -1;
      g.add(body, tail, wingL, wingR);
      g.visible = false;
      scene.add(g);
      this.birds.push({ g, wingL, wingR, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, turn: 0, phase: i * 1.17 });
    }
    this.cursor = 0;
  }

  flush(x, y, z, count = 6) {
    for (let i = 0; i < count; i++) {
      const b = this.birds[this.cursor];
      this.cursor = (this.cursor + 1) % this.birds.length;
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const spd = 2.7 + Math.random() * 1.7;
      b.g.position.set(x + (Math.random() - 0.5) * 1.4, y + 0.85 + Math.random() * 0.85, z + (Math.random() - 0.5) * 1.4);
      b.vx = Math.cos(ang) * spd;
      b.vz = Math.sin(ang) * spd;
      b.vy = 2.0 + Math.random() * 1.1;
      b.turn = (Math.random() < 0.5 ? -1 : 1) * (0.42 + Math.random() * 0.42);
      b.maxLife = 4.2 + Math.random() * 1.8;
      b.life = b.maxLife;
      b.g.visible = true;
    }
  }

  update(dt, animTime) {
    if (!(dt > 0)) return;
    for (const b of this.birds) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) { b.g.visible = false; continue; }
      // 柔和曲线盘旋 + 随高度微摆，真实林鸟盘升感
      const cos = Math.cos(b.turn * dt), sin = Math.sin(b.turn * dt);
      const nvx = b.vx * cos - b.vz * sin;
      const nvz = b.vx * sin + b.vz * cos;
      b.vx = nvx; b.vz = nvz;
      b.vy = Math.max(0.20, b.vy * Math.pow(0.54, dt));
      b.g.position.x += b.vx * dt;
      b.g.position.y += b.vy * dt;
      b.g.position.z += b.vz * dt;
      b.g.rotation.order = 'YXZ';
      b.g.rotation.y = Math.atan2(b.vx, b.vz);
      b.g.rotation.x = -Math.atan2(b.vy, Math.hypot(b.vx, b.vz)) * 0.55;
      b.g.rotation.z = -b.turn * 0.55; // 转弯自然压坡侧倾
      // 拍翼—短滑翔自然节律（不再机械高频抽搐）
      const glideEnv = 0.5 + 0.5 * Math.sin(animTime * 2.1 + b.phase);
      const flap = glideEnv > 0.32 ? Math.sin(animTime * 19 + b.phase) * 0.62 : 0.14;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
      const fade = Math.min(1, b.life / 0.9);
      b.g.scale.setScalar(0.75 + 0.30 * fade);
    }
  }

  reset() {
    for (const b of this.birds) { b.life = 0; b.g.visible = false; }
  }
}

// ================== 5. 3D 抛射黄铜弹壳池（重坦/猎手开炮炮塔侧甩出闪亮弹壳并落地回弹） ==================

export class ShellCasingSystem {
  constructor(scene, maxCasings = 48) {
    this.scene = scene;
    this.pool = [];
    const geo = new THREE.CylinderGeometry(0.022, 0.026, 0.13, 6);
    geo.rotateZ(Math.PI / 2);
    for (let i = 0; i < maxCasings; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf2c952, metalness: 0.88, roughness: 0.24, emissive: 0x6b3a08, emissiveIntensity: 0.45,
        transparent: true, opacity: 1,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      this.pool.push({ m, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, groundY: 0, bounced: false, spinX: 0, spinZ: 0 });
    }
    this.cursor = 0;
  }

  eject(x, y, z, dir, scale = 1) {
    const c = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    // 向炮塔右侧上方甩出
    const sideAng = dir + Math.PI * 0.5 + (Math.random() - 0.5) * 0.45;
    const spd = 1.45 + Math.random() * 0.95;
    c.m.position.set(x, y + 0.58, z);
    c.m.scale.setScalar(scale);
    c.groundY = y + 0.03;
    c.vx = Math.cos(sideAng) * spd;
    c.vz = Math.sin(sideAng) * spd;
    c.vy = 1.95 + Math.random() * 0.9;
    c.spinX = 12 + Math.random() * 10;
    c.spinZ = 9 + Math.random() * 10;
    c.bounced = false;
    c.maxLife = 2.6 + Math.random() * 0.8;
    c.life = c.maxLife;
    c.m.material.opacity = 1;
    c.m.visible = true;
  }

  update(dt) {
    if (!(dt > 0)) return;
    for (const c of this.pool) {
      if (c.life <= 0) continue;
      c.life -= dt;
      if (c.life <= 0) { c.m.visible = false; continue; }
      if (c.m.position.y > c.groundY || c.vy > 0) {
        c.vy -= 9.8 * dt;
        c.m.position.x += c.vx * dt;
        c.m.position.y += c.vy * dt;
        c.m.position.z += c.vz * dt;
        c.m.rotation.x += c.spinX * dt;
        c.m.rotation.z += c.spinZ * dt;
        if (c.m.position.y <= c.groundY) {
          c.m.position.y = c.groundY;
          if (!c.bounced) {
            c.bounced = true;
            c.vy = Math.abs(c.vy) * 0.34;
            c.vx *= 0.42; c.vz *= 0.42;
            c.spinX *= 0.35; c.spinZ *= 0.35;
          } else {
            c.vy = 0; c.vx = 0; c.vz = 0;
          }
        }
      }
      if (c.life < 0.7) c.m.material.opacity = Math.max(0, c.life / 0.7);
    }
  }

  reset() {
    for (const c of this.pool) { c.life = 0; c.m.visible = false; }
  }
}

// ================== 6. 柔和水面涟漪扩散波纹池（羽化多圈水波高光贴图，彻底告别僵硬圆规白环） ==================

function makeSoftRippleTexture() {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const cx = S / 2;
  // 双层羽化同心水波峰（主外圈 + 纤细次内圈），内外边缘平滑归零无硬边
  const drawWaveRing = (r, halfW, peakAlpha) => {
    const g = c.createRadialGradient(cx, cx, Math.max(1, r - halfW), cx, cx, r + halfW);
    g.addColorStop(0, 'rgba(180,234,252,0)');
    g.addColorStop(0.45, `rgba(218,246,255,${peakAlpha})`);
    g.addColorStop(0.55, `rgba(240,252,255,${(peakAlpha * 1.08).toFixed(3)})`);
    g.addColorStop(1, 'rgba(165,222,245,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cx, r + halfW, 0, Math.PI * 2); c.fill();
  };
  drawWaveRing(48, 8.5, 0.36);
  drawWaveRing(31, 6.5, 0.20);
  // 迎光面一弯极柔的月牙波光（模拟真实水面斜射折射）
  c.save();
  c.strokeStyle = 'rgba(255,255,255,0.28)';
  c.lineWidth = 2.2;
  c.filter = 'blur(1.4px)';
  c.beginPath(); c.arc(cx, cx, 48, -Math.PI * 0.72, -Math.PI * 0.16); c.stroke();
  c.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { shared: true };
  return tex;
}

export class WaterRippleSystem {
  constructor(scene, maxRipples = 40) {
    this.scene = scene;
    this.pool = [];
    this.tex = makeSoftRippleTexture();
    const geo = new THREE.PlaneGeometry(2.1, 2.1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < maxRipples; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.tex, color: 0xdff6ff, transparent: true, opacity: 0.36,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 3;
      m.visible = false;
      scene.add(m);
      this.pool.push({ m, life: 0, maxLife: 1, r0: 0.28, r1: 1.55, baseO: 0.42 });
    }
    this.cursor = 0;
  }

  spawn(x, z, r0 = 0.28, r1 = 1.55, life = 1.55, opacity = 0.42) {
    const r = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    r.m.position.set(x, -0.178, z);
    r.m.rotation.y = Math.random() * Math.PI * 2;
    r.r0 = r0; r.r1 = r1; r.maxLife = life; r.life = life; r.baseO = opacity;
    r.m.scale.setScalar(r0);
    r.m.material.opacity = opacity;
    r.m.visible = true;
  }

  update(dt) {
    if (!(dt > 0)) return;
    for (const r of this.pool) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) { r.m.visible = false; continue; }
      const p = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - p, 1.55); // 水波先快后缓自然扩散
      r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * ease);
      r.m.material.opacity = r.baseO * Math.sin(Math.min(1, p * 3.5) * Math.PI * 0.5) * (1 - p) * (1 - p);
    }
  }

  reset() {
    for (const r of this.pool) { r.life = 0; r.m.visible = false; }
  }
}
