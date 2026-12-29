// 商业级军工程序化 PBR 贴图库（漫反射 Albedo + 法线 Normal + 粗糙度 Roughness）
// 专为 RTS 俯视角近中景调校：清晰焊接装甲接缝、铆钉列、金属掉漆擦伤边缘、面板色阶微差、
// 机油/雨水流挂污渍、发动机百叶散热格栅、坦克履带纹与重型浇筑军工混凝土。
// 纯离线 Canvas 生成、按色板键缓存，并在无 DOM 的 Node 测试环境下安全回退。

import * as THREE from '../../vendor/three.module.min.js';

const CACHE = new Map();

function hash(x, y, s = 1) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(size) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  return [cv, cv.getContext('2d')];
}

function wrapTex(cv, { srgb = true, rx = 1, ry = 1 } = {}) {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  t.userData.shared = true;
  return t;
}

function rgbOf(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function shiftRgb([r, g, b], delta) {
  const cl = v => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${cl(r + delta)},${cl(g + delta)},${cl(b + delta)})`;
}

// 由高度画布自动烘焙高清晰切线空间法线贴图（让接缝真正凹陷、铆钉真正凸起）
function normalFromHeight(hCanvas, strength = 2.6, rx = 1, ry = 1) {
  const S = hCanvas.width;
  const src = hCanvas.getContext('2d').getImageData(0, 0, S, S).data;
  const [nCv, nCtx] = makeCanvas(S);
  const out = nCtx.createImageData(S, S);
  const at = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * S + x) * 4;
      out.data[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(out, 0, 0);
  return wrapTex(nCv, { srgb: false, rx, ry });
}

// ================= 1. 军工焊接复合装甲板 PBR（载具车体/炮塔/建筑装甲墙） =================
// 用白色或接近白色底座叠乘？不！直接把阵营军工烤漆、面板色差、银灰掉漆擦边、暗色油渍缝、
// 铆钉与微战术标线画进 Albedo，同时输出配套 Normal 与 Roughness（漆面哑光 0.72 / 露铁擦痕 0.34）！
export function hullPlatePbr(baseHex, trimHex = 0xaec2d4, { rx = 1.35, ry = 1.35 } = {}) {
  const key = `hull:${baseHex}:${trimHex}:${rx}:${ry}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const S = 512;
  const albedoPair = makeCanvas(S);
  if (!albedoPair) return null;
  const [aCv, a] = albedoPair;
  const [hCv, h] = makeCanvas(S);
  const [rCv, r] = makeCanvas(S);

  const base = rgbOf(baseHex);
  const trim = rgbOf(trimHex);

  // 基础军工涂层底色 + 中性高度 + 哑光 CARC 装甲烤漆粗糙度（~0.82，根除塑料光滑感）
  a.fillStyle = shiftRgb(base, 0);
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(132,132,132)';
  h.fillRect(0, 0, S, S);
  r.fillStyle = 'rgb(208,208,208)'; // ~0.82 哑光 CARC 军用装甲漆
  r.fillRect(0, 0, S, S);

  // 非对称焊接装甲板块（打破规整网格，呈现真实军工厂焊装质感与自然氧化色阶差）
  const panels = [
    [0, 0, 260, 172, -16],
    [260, 0, 252, 172, 12],
    [0, 172, 168, 176, 10],
    [168, 172, 344, 176, -12],
    [0, 348, 316, 164, 14],
    [316, 348, 196, 164, -18],
  ];

  for (let pi = 0; pi < panels.length; pi++) {
    const [px, py, pw, ph, dv] = panels[pi];
    // 面板内部渐变（模拟厚重装甲受光微曲 + 边缘自然 AO 压暗）
    const grad = a.createLinearGradient(px, py, px, py + ph);
    grad.addColorStop(0, shiftRgb(base, dv + 12));
    grad.addColorStop(0.55, shiftRgb(base, dv));
    grad.addColorStop(1, shiftRgb(base, dv - 16));
    a.fillStyle = grad;
    a.fillRect(px + 2, py + 2, pw - 4, ph - 4);

    // 面板粗糙度微差（相邻钢板氧化哑光程度 0.78~0.88）
    const rv = 198 + (pi % 3) * 14;
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(px + 3, py + 3, pw - 6, ph - 6);

    // 深色凹陷焊缝 + 接缝内油污暗带（在 RTS 视角清晰区分每块焊接钢板）
    a.strokeStyle = 'rgba(6,9,14,0.84)';
    a.lineWidth = 5;
    a.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    a.strokeStyle = 'rgba(10,12,16,0.34)';
    a.lineWidth = 11;
    a.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
    h.strokeStyle = 'rgb(22,22,22)';
    h.lineWidth = 6;
    h.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    r.strokeStyle = 'rgb(242,242,242)';
    r.lineWidth = 7;
    r.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

    // 面板边缘金属掉漆/擦伤露铁亮边（Edge Wear — 哑光漆面唯有磨损边沿泛金属冷光！）
    a.strokeStyle = `rgba(${Math.min(248, trim[0] + 40)},${Math.min(248, trim[1] + 40)},${Math.min(248, trim[2] + 40)},0.46)`;
    a.lineWidth = 2.4;
    a.strokeRect(px + 6, py + 6, pw - 12, ph - 12);
    // 掉漆边缘低粗糙度（~0.28 露铁微闪）
    r.strokeStyle = 'rgb(72,72,72)';
    r.lineWidth = 3;
    r.strokeRect(px + 6, py + 6, pw - 12, ph - 12);

    // 沿板边密集军用六角螺栓/铆钉列
    const step = 34;
    for (let x = px + 18; x < px + pw - 14; x += step) {
      for (const y of [py + 14, py + ph - 14]) {
        a.fillStyle = 'rgba(8,10,14,0.78)';
        a.beginPath(); a.arc(x + 1.2, y + 1.2, 3.8, 0, Math.PI * 2); a.fill();
        a.fillStyle = `rgba(${Math.min(245, base[0] + 56)},${Math.min(245, base[1] + 56)},${Math.min(245, base[2] + 56)},0.82)`;
        a.beginPath(); a.arc(x, y, 2.5, 0, Math.PI * 2); a.fill();
        h.fillStyle = 'rgb(236,236,236)';
        h.beginPath(); h.arc(x, y, 3.1, 0, Math.PI * 2); h.fill();
        r.fillStyle = 'rgb(84,84,84)';
        r.beginPath(); r.arc(x, y, 2.6, 0, Math.PI * 2); r.fill();
      }
    }
  }

  // 一块面板嵌入深色维修检修口盖 + 细微战术警示细条
  a.fillStyle = 'rgba(12,16,22,0.42)';
  a.fillRect(202, 206, 92, 68);
  a.strokeStyle = 'rgba(220,230,240,0.28)';
  a.lineWidth = 2;
  a.strokeRect(202, 206, 92, 68);
  h.fillStyle = 'rgb(82,82,82)';
  h.fillRect(202, 206, 92, 68);
  // 检修口内百叶细缝
  for (let ly = 216; ly < 268; ly += 10) {
    a.fillStyle = 'rgba(6,9,14,0.75)';
    a.fillRect(212, ly, 72, 4);
    h.fillStyle = 'rgb(28,28,28)';
    h.fillRect(212, ly, 72, 4);
  }
  // 精致隐蔽式军工涂装识别细杠（低对比度战术印刷，不刺眼）
  a.fillStyle = `rgba(${trim[0]},${trim[1]},${trim[2]},0.36)`;
  a.fillRect(34, 42, 64, 7);
  a.fillRect(34, 54, 38, 4);
  a.fillRect(352, 392, 54, 6);

  // 拉丝微划痕 + 弹片擦伤 + 机油雨痕流挂
  for (let i = 0; i < 95; i++) {
    const x = hash(i, 1, 7) * S, y = hash(i, 2, 7) * S;
    const len = 8 + hash(i, 3, 7) * 34;
    const ang = (hash(i, 4, 7) - 0.5) * 0.6;
    const bright = hash(i, 5, 7) > 0.35;
    a.save();
    a.translate(x, y); a.rotate(ang);
    a.fillStyle = bright ? 'rgba(218,228,238,0.19)' : 'rgba(10,12,16,0.24)';
    a.fillRect(0, 0, len, 1.6);
    a.restore();
    if (bright) {
      r.save();
      r.translate(x, y); r.rotate(ang);
      r.fillStyle = 'rgb(82,82,82)';
      r.fillRect(0, 0, len, 2);
      r.restore();
    }
  }
  // 纵向油污、硝烟与战地泥尘流挂
  for (let i = 0; i < 26; i++) {
    const x = hash(i, 9, 13) * S, y = hash(i, 10, 13) * S * 0.72;
    const len = 38 + hash(i, 11, 13) * 96;
    const w = 4 + hash(i, 12, 13) * 14;
    const g = a.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(36,28,20,0.34)' : 'rgba(14,13,12,0.38)');
    g.addColorStop(1, 'rgba(16,14,12,0)');
    a.fillStyle = g;
    a.fillRect(x, y, w, len);
  }
  // 细微轧制钢板颗粒噪点（彻底消除塑料光滑感）
  const img = a.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const px = (i >> 2) % S, py = (i >> 2) >> 9;
    const n = (hash(px, py, 29) - 0.5) * 18;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  a.putImageData(img, 0, 0);

  const out = {
    map: wrapTex(aCv, { srgb: true, rx, ry }),
    normalMap: normalFromHeight(hCv, 3.4, rx, ry),
    roughnessMap: wrapTex(rCv, { srgb: false, rx, ry }),
  };
  CACHE.set(key, out);
  return out;
}

// ================= 2. 工业铸钢与防滑格栅 PBR（车架/屋顶/机械龙门/炮管机匣） =================
export function industrialSteelPbr(baseHex = 0x3b4856, { rx = 1.5, ry = 1.5 } = {}) {
  const key = `steel:${baseHex}:${rx}:${ry}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const S = 256;
  const pair = makeCanvas(S);
  if (!pair) return null;
  const [aCv, a] = pair;
  const [hCv, h] = makeCanvas(S);
  const [rCv, r] = makeCanvas(S);

  const base = rgbOf(baseHex);
  a.fillStyle = shiftRgb(base, 0);
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(124,124,124)';
  h.fillRect(0, 0, S, S);
  r.fillStyle = 'rgb(168,168,168)'; // ~0.66 工业锻钢/喷砂钢面
  r.fillRect(0, 0, S, S);

  // 横向铸钢加强肋与螺栓带
  for (let y = 0; y < S; y += 64) {
    a.fillStyle = shiftRgb(base, -18);
    a.fillRect(0, y, S, 6);
    a.fillStyle = shiftRgb(base, 18);
    a.fillRect(0, y + 6, S, 2);
    h.fillStyle = 'rgb(42,42,42)';
    h.fillRect(0, y, S, 5);
    h.fillStyle = 'rgb(176,176,176)';
    h.fillRect(0, y + 6, S, 3);
    // 斜向工业防滑压花菱格纹理
    for (let x = 8; x < S; x += 24) {
      a.fillStyle = shiftRgb(base, 12);
      a.fillRect(x, y + 18, 9, 3);
      a.fillRect(x + 10, y + 36, 9, 3);
      h.fillStyle = 'rgb(186,186,186)';
      h.fillRect(x, y + 18, 9, 3);
      h.fillRect(x + 10, y + 36, 9, 3);
      r.fillStyle = 'rgb(96,96,96)';
      r.fillRect(x, y + 18, 9, 3);
    }
  }
  // 竖向焊缝 + 磨损划痕 + 锈油斑
  for (let x = 0; x < S; x += 128) {
    a.fillStyle = 'rgba(6,8,12,0.68)';
    a.fillRect(x, 0, 3, S);
    h.fillStyle = 'rgb(30,30,30)';
    h.fillRect(x, 0, 4, S);
  }
  for (let i = 0; i < 40; i++) {
    const x = hash(i, 1, 41) * S, y = hash(i, 2, 41) * S;
    a.fillStyle = hash(i, 3, 41) > 0.5 ? 'rgba(210,224,236,0.16)' : 'rgba(95,62,36,0.22)';
    a.fillRect(x, y, 6 + hash(i, 4, 41) * 26, 2);
  }

  const out = {
    map: wrapTex(aCv, { srgb: true, rx, ry }),
    normalMap: normalFromHeight(hCv, 3.0, rx, ry),
    roughnessMap: wrapTex(rCv, { srgb: false, rx, ry }),
  };
  CACHE.set(key, out);
  return out;
}

// ================= 3. 重型浇筑军工混凝土 PBR（核电冷却塔/地基/堡垒墙体） =================
export function concreteBunkerPbr(baseHex = 0x868c8e, { rx = 1.6, ry = 1.6 } = {}) {
  const key = `conc:${baseHex}:${rx}:${ry}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const S = 256;
  const pair = makeCanvas(S);
  if (!pair) return null;
  const [aCv, a] = pair;
  const [hCv, h] = makeCanvas(S);
  const [rCv, r] = makeCanvas(S);

  const base = rgbOf(baseHex);
  a.fillStyle = shiftRgb(base, 0);
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(128,128,128)';
  h.fillRect(0, 0, S, S);
  r.fillStyle = 'rgb(216,216,216)';
  r.fillRect(0, 0, S, S);

  // 混凝土模板接缝 + 拉杆孔 + 表面砂石粗颗粒
  for (let y = 0; y < S; y += 64) {
    a.fillStyle = 'rgba(20,24,26,0.45)';
    a.fillRect(0, y, S, 2.5);
    h.fillStyle = 'rgb(52,52,52)';
    h.fillRect(0, y, S, 3);
    for (let x = 24; x < S; x += 64) {
      a.fillStyle = 'rgba(18,20,22,0.58)';
      a.beginPath(); a.arc(x, y + 32, 3, 0, Math.PI * 2); a.fill();
      h.fillStyle = 'rgb(30,30,30)';
      h.beginPath(); h.arc(x, y + 32, 3.2, 0, Math.PI * 2); h.fill();
    }
  }
  for (let x = 0; x < S; x += 128) {
    a.fillStyle = 'rgba(20,24,26,0.35)';
    a.fillRect(x, 0, 2, S);
    h.fillStyle = 'rgb(62,62,62)';
    h.fillRect(x, 0, 2, S);
  }
  // 雨水苔藓/烟尘流挂
  for (let i = 0; i < 16; i++) {
    const x = hash(i, 4, 61) * S, y = hash(i, 5, 61) * S * 0.6;
    const len = 32 + hash(i, 6, 61) * 76;
    const g = a.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, 'rgba(32,36,30,0.34)');
    g.addColorStop(1, 'rgba(32,36,30,0)');
    a.fillStyle = g;
    a.fillRect(x, y, 6 + hash(i, 7, 61) * 14, len);
  }
  // 混凝土矿物粗噪点
  const img = a.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const px = (i >> 2) % S, py = (i >> 2) >> 8;
    const n = (hash(px, py, 73) - 0.5) * 24;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  a.putImageData(img, 0, 0);

  const out = {
    map: wrapTex(aCv, { srgb: true, rx, ry }),
    normalMap: normalFromHeight(hCv, 2.2, rx, ry),
    roughnessMap: wrapTex(rCv, { srgb: false, rx, ry }),
  };
  CACHE.set(key, out);
  return out;
}

// ================= 4. 坦克金属履带节与战地泥尘 PBR =================
export function treadPbr() {
  const key = 'tread';
  if (CACHE.has(key)) return CACHE.get(key);
  const S = 128;
  const pair = makeCanvas(S);
  if (!pair) return null;
  const [aCv, a] = pair;
  const [hCv, h] = makeCanvas(S);
  a.fillStyle = '#1b1f24';
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(60,60,60)';
  h.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 16) {
    // 履带防滑齿块 + 磨亮铁边 + 缝隙泥尘
    a.fillStyle = '#2d3238';
    a.fillRect(x + 2, 4, 10, S - 8);
    a.fillStyle = '#4a525c';
    a.fillRect(x + 3, 6, 3, S - 12);
    a.fillStyle = 'rgba(116,96,68,0.42)';
    a.fillRect(x + 12, 0, 4, S);
    h.fillStyle = 'rgb(210,210,210)';
    h.fillRect(x + 2, 4, 10, S - 8);
  }
  const out = {
    map: wrapTex(aCv, { srgb: true, rx: 3, ry: 1 }),
    normalMap: normalFromHeight(hCv, 3.0, 3, 1),
  };
  CACHE.set(key, out);
  return out;
}

// ================= 5. 发动机散热百叶与黑黄工业警示条纹贴图 =================
export function slatVentPbr() {
  const key = 'slatVent';
  if (CACHE.has(key)) return CACHE.get(key);
  const S = 128;
  const pair = makeCanvas(S);
  if (!pair) return null;
  const [aCv, a] = pair;
  const [hCv, h] = makeCanvas(S);
  a.fillStyle = '#181e26';
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(40,40,40)';
  h.fillRect(0, 0, S, S);
  for (let y = 6; y < S; y += 14) {
    a.fillStyle = '#38434f';
    a.fillRect(6, y, S - 12, 6);
    a.fillStyle = '#090c10';
    a.fillRect(6, y + 6, S - 12, 5);
    h.fillStyle = 'rgb(212,212,212)';
    h.fillRect(6, y, S - 12, 6);
  }
  a.strokeStyle = '#4b5968';
  a.lineWidth = 4;
  a.strokeRect(2, 2, S - 4, S - 4);
  const out = {
    map: wrapTex(aCv, { srgb: true, rx: 1, ry: 1 }),
    normalMap: normalFromHeight(hCv, 3.2, 1, 1),
  };
  CACHE.set(key, out);
  return out;
}
