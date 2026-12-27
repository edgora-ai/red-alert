// L1/L2 Reusable RTS Engine Core — Procedural Canvas Texture & Tactical Badge Texture Cache
// Pure procedural 2D canvas generators (zero external PNG dependencies, zero game-specific unit names).

import * as THREE from '../../vendor/three.module.min.js';

export function contactTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#030810df'); g.addColorStop(0.47, '#03112195'); g.addColorStop(1, '#00000000');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export function scorchTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const rim = c.createRadialGradient(64, 64, 24, 64, 64, 58);
  rim.addColorStop(0, 'rgba(32, 25, 18, 0)');
  rim.addColorStop(0.58, 'rgba(54, 42, 30, 0.34)');
  rim.addColorStop(0.84, 'rgba(26, 20, 15, 0.16)');
  rim.addColorStop(1, 'rgba(26, 20, 15, 0)');
  c.fillStyle = rim;
  c.fillRect(0, 0, 128, 128);
  const g = c.createRadialGradient(64, 64, 3, 64, 64, 54);
  g.addColorStop(0, 'rgba(4, 3, 3, 0.94)');
  g.addColorStop(0.32, 'rgba(13, 10, 8, 0.78)');
  g.addColorStop(0.62, 'rgba(28, 22, 17, 0.42)');
  g.addColorStop(1, 'rgba(28, 22, 17, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  c.strokeStyle = 'rgba(8, 6, 5, 0.56)';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + (i % 3) * 0.14;
    c.lineWidth = 1.4 + (i % 3) * 0.7;
    c.beginPath();
    c.moveTo(64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8);
    c.lineTo(64 + Math.cos(a) * (36 + (i % 4) * 6), 64 + Math.sin(a) * (36 + (i % 4) * 6));
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function moltenTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 2, 64, 64, 50);
  g.addColorStop(0, 'rgba(255, 242, 185, 0.98)');
  g.addColorStop(0.24, 'rgba(255, 146, 38, 0.82)');
  g.addColorStop(0.55, 'rgba(210, 48, 8, 0.36)');
  g.addColorStop(1, 'rgba(120, 14, 0, 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  c.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.2;
    const len = 22 + (i % 4) * 8;
    const lg = c.createLinearGradient(64, 64, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
    lg.addColorStop(0, 'rgba(255, 246, 200, 0.95)');
    lg.addColorStop(0.55, 'rgba(255, 118, 22, 0.72)');
    lg.addColorStop(1, 'rgba(200, 32, 6, 0)');
    c.strokeStyle = lg;
    c.lineWidth = 2.6 - (i % 3) * 0.5;
    c.beginPath();
    c.moveTo(64 + Math.cos(a) * 4, 64 + Math.sin(a) * 4);
    const midA = a + ((i % 2) ? 0.16 : -0.16);
    c.quadraticCurveTo(
      64 + Math.cos(midA) * len * 0.55, 64 + Math.sin(midA) * len * 0.55,
      64 + Math.cos(a) * len, 64 + Math.sin(a) * len,
    );
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function bridgeDeckTexture() {
 if (typeof document === 'undefined') return null;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = '#6f716d';
  c.fillRect(0, 0, 256, 512);
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3600; i++) {
    const v = 90 + Math.floor(rnd() * 44);
    c.fillStyle = `rgba(${v},${v + 1},${v - 2},0.22)`;
    c.fillRect(rnd() * 256, rnd() * 512, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  for (const sx of [0, 232]) {
    c.fillStyle = '#4c535a';
    c.fillRect(sx, 0, 24, 512);
    c.fillStyle = '#b8943e';
    for (let y = 0; y < 512; y += 32) c.fillRect(sx === 0 ? 19 : 233, y + 6, 4, 18);
  }
  for (const lx of [76, 180]) {
    const g = c.createLinearGradient(lx - 26, 0, lx + 26, 0);
    g.addColorStop(0, 'rgba(32,34,32,0)');
    g.addColorStop(0.5, 'rgba(30,32,30,0.28)');
    g.addColorStop(1, 'rgba(32,34,32,0)');
    c.fillStyle = g;
    c.fillRect(lx - 26, 0, 52, 512);
  }
  for (let y = 64; y < 512; y += 64) {
    c.fillStyle = 'rgba(26,30,34,0.65)';
    c.fillRect(22, y, 212, 3);
    c.fillStyle = 'rgba(170,178,184,0.28)';
    c.fillRect(22, y + 3, 212, 2);
  }
  c.fillStyle = 'rgba(214, 178, 78, 0.72)';
  for (let y = 20; y < 512; y += 64) {
    c.fillRect(123, y, 4, 34);
    c.fillRect(129, y, 4, 34);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function trackTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  for (const ty of [10, 40]) {
    c.fillStyle = 'rgba(18, 14, 10, 0.34)';
    c.fillRect(6, ty, 52, 14);
    c.fillStyle = 'rgba(10, 8, 6, 0.62)';
    for (let x = 8; x < 54; x += 7) {
      c.fillRect(x, ty + 1, 4, 12);
    }
  }
  c.globalCompositeOperation = 'destination-in';
  const fade = c.createLinearGradient(0, 0, 64, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.2, 'rgba(0,0,0,1)');
  fade.addColorStop(0.8, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function headlightTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const c = cv.getContext('2d');
  for (const cy of [20, 44]) {
    const g = c.createLinearGradient(4, cy, 122, cy);
    g.addColorStop(0, 'rgba(255,252,238,0.82)');
    g.addColorStop(0.24, 'rgba(255,246,220,0.42)');
    g.addColorStop(0.62, 'rgba(255,238,196,0.12)');
    g.addColorStop(1, 'rgba(255,230,180,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(4, cy - 2.5);
    c.lineTo(122, cy - 20);
    c.lineTo(122, cy + 20);
    c.lineTo(4, cy + 2.5);
    c.closePath();
    c.fill();
  }
  c.globalCompositeOperation = 'destination-in';
  const mask = c.createRadialGradient(28, 32, 6, 46, 32, 74);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.55, 'rgba(0,0,0,0.85)');
  mask.addColorStop(0.86, 'rgba(0,0,0,0.22)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = mask;
  c.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function radarSweepTexture() {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.52)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  c.strokeStyle = 'rgba(255,255,255,0.28)';
  c.lineWidth = 1.5;
  for (const r of [24, 42]) {
    c.beginPath(); c.arc(64, 64, r, 0, Math.PI * 2); c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function reticleTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.translate(64, 64);
  const glow = c.createRadialGradient(0, 0, 38, 0, 0, 62);
  glow.addColorStop(0, 'rgba(255,255,255,0)');
  glow.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = glow;
  c.beginPath(); c.arc(0, 0, 62, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.45)';
  c.lineWidth = 2;
  c.beginPath(); c.arc(0, 0, 50, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.96)';
  c.lineWidth = 5;
  c.lineCap = 'butt';
  for (let i = 0; i < 4; i++) {
    const a0 = i * (Math.PI / 2) + 0.24;
    const a1 = a0 + Math.PI / 2 - 0.48;
    c.beginPath(); c.arc(0, 0, 55, a0, a1); c.stroke();
    const mid = i * (Math.PI / 2);
    c.beginPath();
    c.moveTo(Math.cos(mid) * 48, Math.sin(mid) * 48);
    c.lineTo(Math.cos(mid) * 61, Math.sin(mid) * 61);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createOfflineBoltTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  c.beginPath();
  c.arc(32, 32, 26, 0, Math.PI * 2);
  c.fillStyle = 'rgba(42, 10, 12, 0.90)';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#ff684a';
  c.stroke();
  c.beginPath();
  c.moveTo(36, 12);
  c.lineTo(19, 35);
  c.lineTo(31, 35);
  c.lineTo(26, 52);
  c.lineTo(45, 28);
  c.lineTo(33, 28);
  c.closePath();
  c.fillStyle = '#ffe159';
  c.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  return tex;
}

export function createRepairWrenchTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  c.beginPath();
  c.arc(32, 32, 26, 0, Math.PI * 2);
  c.fillStyle = 'rgba(8, 30, 26, 0.92)';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#58f7b2';
  c.stroke();
  c.save();
  c.translate(32, 32);
  c.rotate(-Math.PI / 4);
  c.fillStyle = '#ffe364';
  c.strokeStyle = '#fff9d8';
  c.lineWidth = 1.4;
  c.beginPath();
  if (c.roundRect) c.roundRect(-18, -4, 24, 8, 4);
  else c.rect(-18, -4, 24, 8);
  c.fill();
  c.stroke();
  c.beginPath();
  c.arc(10, 0, 9.2, 0.62, Math.PI * 2 - 0.62);
  c.lineTo(10, -3.5);
  c.lineTo(10, 3.5);
  c.closePath();
  c.fill();
  c.stroke();
  c.beginPath();
  c.arc(-13.5, 0, 2.2, 0, Math.PI * 2);
  c.fillStyle = '#081e1a';
  c.fill();
  c.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  return tex;
}

export function createStanceBadgeTexture(kind) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  if (kind === 'holdFire') {
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = 'rgba(34, 18, 6, 0.92)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#ffb84d';
    c.stroke();
    c.strokeStyle = '#fff5dc';
    c.lineWidth = 2.6;
    c.beginPath();
    c.arc(32, 32, 11, 0, Math.PI * 2);
    c.moveTo(32, 16); c.lineTo(32, 23);
    c.moveTo(32, 41); c.lineTo(32, 48);
    c.moveTo(16, 32); c.lineTo(23, 32);
    c.moveTo(41, 32); c.lineTo(48, 32);
    c.stroke();
    c.strokeStyle = '#ff6a3d';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(16, 48); c.lineTo(48, 16);
    c.stroke();
  } else {
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8, 22, 38, 0.92)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#5ce8ff';
    c.stroke();
    c.beginPath();
    c.moveTo(32, 14);
    c.lineTo(46, 20);
    c.lineTo(44, 35);
    c.quadraticCurveTo(42, 45, 32, 51);
    c.quadraticCurveTo(22, 45, 20, 35);
    c.lineTo(18, 20);
    c.closePath();
    c.fillStyle = '#d8f8ff';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#1d78a8';
    c.stroke();
    c.beginPath();
    c.moveTo(25, 31); c.lineTo(32, 39); c.lineTo(39, 31);
    c.lineWidth = 3.2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = '#0c3554';
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  return tex;
}

export function createExposedEyeTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  c.beginPath();
  c.arc(32, 32, 26, 0, Math.PI * 2);
  c.fillStyle = 'rgba(44, 8, 12, 0.94)';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#ff4438';
  c.stroke();
  c.beginPath();
  c.moveTo(11, 32);
  c.quadraticCurveTo(32, 14, 53, 32);
  c.quadraticCurveTo(32, 50, 11, 32);
  c.closePath();
  c.fillStyle = '#fff5f2';
  c.fill();
  c.lineWidth = 2.2;
  c.strokeStyle = '#ff6a52';
  c.stroke();
  c.beginPath();
  c.arc(32, 32, 8.5, 0, Math.PI * 2);
  c.fillStyle = '#ff2c24';
  c.fill();
  c.beginPath();
  c.arc(32, 32, 3.6, 0, Math.PI * 2);
  c.fillStyle = '#240507';
  c.fill();
  c.beginPath();
  c.arc(35, 29, 2.1, 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  return tex;
}
