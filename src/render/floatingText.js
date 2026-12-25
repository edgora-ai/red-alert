// PR #31 零 GC 池化 3D 战术飘字系统（侧背暴击 / 油料连锁殉爆 / 战地焊修 / 王牌晋升 / 悬赏入账）
// 18 槽位复用 CanvasTexture Sprite，带圆角描边战术胶囊底板、弹跳缩放、防重叠偏移与同域限频。

import * as THREE from '../../vendor/three.module.min.js';
import { getLang } from '../i18n.js';

const POOL_SIZE = 18;
const CW = 320;
const CH = 64;

const CALLOUT_STYLES = {
  flankCrit: {
    zh: () => '⚡ 侧背暴击 ×1.45',
    en: () => '⚡ FLANK ×1.45',
    fill: '#ffd36b',
    border: '#ff6e24',
    bg: 'rgba(26, 12, 8, 0.86)',
    scale: 1.06,
    dur: 1.25,
  },
  fuelBlast: {
    zh: d => (d?.chain ? '🔥 连锁殉爆!' : '💥 油料引爆!'),
    en: d => (d?.chain ? '🔥 CHAIN BLAST!' : '💥 FUEL BLAST!'),
    fill: '#ffe478',
    border: '#ff4f18',
    bg: 'rgba(32, 10, 6, 0.88)',
    scale: 1.18,
    dur: 1.45,
  },
  mineBlast: {
    zh: () => '💥 地雷引爆 · 断履!',
    en: () => '💥 MINE · TRACKED!',
    fill: '#ffcf6b',
    border: '#ff5228',
    bg: 'rgba(30, 11, 7, 0.88)',
    scale: 1.08,
    dur: 1.35,
  },
  weld: {
    zh: d => (d?.patch ? `✚ 紧急抢修 ${d.heal || '+35%'}` : `✚ 战地焊修 ${d?.heal || '+24'}`),
    en: d => (d?.patch ? `✚ PATCH ${d.heal || '+35%'}` : `✚ WELD ${d?.heal || '+24'}`),
    fill: '#78ffd6',
    border: '#2ee5a8',
    bg: 'rgba(7, 24, 22, 0.88)',
    scale: 0.94,
    dur: 1.05,
  },
  promote: {
    zh: d => ((d?.level || 1) >= 2 ? '★ 王牌晋升 Lv3!' : '★ 老兵晋升 Lv2'),
    en: d => ((d?.level || 1) >= 2 ? '★ ACE Lv3!' : '★ VETERAN Lv2'),
    fill: '#ffe875',
    border: '#5ceeff',
    bg: 'rgba(8, 20, 32, 0.88)',
    scale: 1.12,
    dur: 1.5,
  },
  bounty: {
    zh: d => `+$${d?.amount || 0}`,
    en: d => `+$${d?.amount || 0}`,
    fill: '#ffe066',
    border: '#e5a930',
    bg: 'rgba(22, 18, 8, 0.84)',
    scale: 0.95,
    dur: 1.15,
  },
  // V48 战斗核深度战术飘字（双语零泄漏）
  shatterCrit: {
    zh: () => '💥 破甲爆裂 ×1.18',
    en: () => '💥 ARMOR SHATTER!',
    fill: '#ffe48a',
    border: '#ff5228',
    bg: 'rgba(34, 10, 8, 0.90)',
    scale: 1.14,
    dur: 1.35,
  },
  bossInterrupt: {
    zh: () => '⚡ 打断蓄力 · 破甲+2',
    en: () => '⚡ INTERRUPTED · SHRED +2',
    fill: '#9efbff',
    border: '#35e4ff',
    bg: 'rgba(6, 22, 34, 0.92)',
    scale: 1.22,
    dur: 1.55,
  },
  bossPhase: {
    zh: () => '☠ 旗舰二阶段过载!',
    en: () => '☠ BOSS PHASE 2!',
    fill: '#ffd98a',
    border: '#ff3b30',
    bg: 'rgba(38, 8, 10, 0.92)',
    scale: 1.24,
    dur: 1.65,
  },
  suppressed: {
    zh: () => '⚠ 火力压制!',
    en: () => '⚠ SUPPRESSED!',
    fill: '#ffe078',
    border: '#f5a623',
    bg: 'rgba(28, 20, 6, 0.88)',
    scale: 0.96,
    dur: 1.15,
  },
  retreat: {
    zh: d => `🔧 ${d?.count || 1} 队倒车撤修`,
    en: d => `🔧 RETREAT REPAIR ×${d?.count || 1}`,
    fill: '#8bf8ff',
    border: '#3ad4ff',
    bg: 'rgba(7, 22, 32, 0.88)',
    scale: 1.02,
    dur: 1.25,
  },
  dodge: {
    zh: () => '⚡ 散兵规避预警!',
    en: () => '⚡ TELEGRAPH DODGED!',
    fill: '#8dffcb',
    border: '#32e59f',
    bg: 'rgba(6, 24, 18, 0.88)',
    scale: 1.04,
    dur: 1.2,
  },
  ricochet: {
    zh: () => '🛡 跳弹 · 重甲减伤',
    en: () => '🛡 RICOCHET · HEAVY ARMOR',
    fill: '#d8f4ff',
    border: '#66c2ff',
    bg: 'rgba(10, 22, 34, 0.88)',
    scale: 0.9,
    dur: 1.0,
  },
};

export function formatFloatingCallout(kind, data = null, lang = getLang()) {
  const spec = CALLOUT_STYLES[kind];
  if (!spec) {
    return {
      text: String(data?.text || kind || ''),
      fill: data?.fill || '#ffffff',
      border: data?.border || '#5ceeff',
      bg: 'rgba(8, 16, 26, 0.84)',
      scale: data?.scale || 1,
      dur: data?.dur || 1.15,
    };
  }
  const text = lang === 'en' ? spec.en(data) : spec.zh(data);
  return { text, fill: spec.fill, border: spec.border, bg: spec.bg, scale: spec.scale, dur: spec.dur };
}

function drawPill(ctx, text, fill, border, bg) {
  ctx.clearRect(0, 0, CW, CH);
  const fontPx = text.length > 13 ? 22 : 26;
  ctx.font = `800 ${fontPx}px "PingFang SC", "SF Pro Display", system-ui, sans-serif`;
  const tw = Math.min(CW - 32, Math.ceil(ctx.measureText(text).width));
  const pw = Math.min(CW - 10, tw + 34);
  const ph = 42;
  const px = (CW - pw) * 0.5;
  const py = (CH - ph) * 0.5;
  const r = 10;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(px + r, py);
  ctx.lineTo(px + pw - r, py);
  ctx.quadraticCurveTo(px + pw, py, px + pw, py + r);
  ctx.lineTo(px + pw, py + ph - r);
  ctx.quadraticCurveTo(px + pw, py + ph, px + pw - r, py + ph);
  ctx.lineTo(px + r, py + ph);
  ctx.quadraticCurveTo(px, py + ph, px, py + ph - r);
  ctx.lineTo(px, py + r);
  ctx.quadraticCurveTo(px, py, px + r, py);
  ctx.closePath();

  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = border;
  ctx.stroke();
  // 左侧战术高亮竖条（商业 RTS HUD 精致感点睛）
  ctx.fillStyle = border;
  ctx.fillRect(px + 5, py + 7, 4, ph - 14);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4, 10, 18, 0.92)';
  ctx.lineWidth = 5;
  ctx.strokeText(text, CW * 0.5, CH * 0.5 + 1);
  ctx.fillStyle = fill;
  ctx.fillText(text, CW * 0.5, CH * 0.5 + 1);
  ctx.restore();
}

export class FloatingTextSystem {
  constructor(scene, poolSize = POOL_SIZE) {
    this.scene = scene;
    this.poolSize = poolSize;
    this.slots = [];
    this.cursor = 0;
    this.clock = 0;
    this.recent = new Map();
    const hasDom = typeof document !== 'undefined';

    for (let i = 0; i < poolSize; i++) {
      let cv = null;
      let ctx = null;
      let tex = null;
      let sprite = null;
      if (hasDom) {
        cv = document.createElement('canvas');
        cv.width = CW;
        cv.height = CH;
        ctx = cv.getContext('2d');
        tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        sprite.renderOrder = 26;
        if (scene) scene.add(sprite);
      }
      this.slots.push({
        active: false,
        age: 0,
        dur: 1.2,
        x: 0,
        y: 0,
        z: 0,
        driftX: 0,
        baseScale: 1,
        text: '',
        kind: '',
        cv,
        ctx,
        tex,
        sprite,
      });
    }
  }

  activeCount() {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  spawnKind(kind, x, y, z, data = null, opts = null) {
    const cooldown = opts?.cooldown ?? (kind === 'weld' ? 0.9 : 0.42);
    const cellKey = `${kind}:${Math.round(x * 0.5)},${Math.round(z * 0.5)}`;
    const prev = this.recent.get(cellKey);
    if (!opts?.force && prev !== undefined && (this.clock - prev) < cooldown) return false;
    this.recent.set(cellKey, this.clock);
    if (this.recent.size > 48) {
      for (const [k, t] of this.recent) if (this.clock - t > 2.5) this.recent.delete(k);
    }

    const fmt = formatFloatingCallout(kind, data, opts?.lang);
    // V55 局部+全局反堆叠上限：5.5 格战区内同时最多 2 条、全屏最多 4 条战术胶囊，超出自动淘汰最旧条目并垂直错峰排布
    const nearActive = [];
    const allActive = [];
    for (const s of this.slots) {
      if (!s.active) continue;
      allActive.push(s);
      if (Math.hypot(s.x - x, s.z - z) < 5.5) nearActive.push(s);
    }
    if (nearActive.length >= 2) {
      nearActive.sort((a, b) => b.age - a.age);
      const oldest = nearActive.shift();
      if (oldest) {
        oldest.active = false;
        if (oldest.sprite) oldest.sprite.visible = false;
      }
    } else if (allActive.length >= 4) {
      allActive.sort((a, b) => b.age - a.age);
      const oldest = allActive.shift();
      if (oldest) {
        oldest.active = false;
        if (oldest.sprite) oldest.sprite.visible = false;
      }
    }
    const slot = this.slots.find(s => !s.active) || this.slots[this.cursor++ % this.poolSize];
    const jitterIdx = (this.cursor++) % 5 - 2;

    slot.active = true;
    slot.age = 0;
    slot.dur = fmt.dur;
    slot.x = x + jitterIdx * 0.16;
    slot.y = y + nearActive.length * 0.72;
    slot.z = z;
    slot.driftX = jitterIdx * 0.14;
    slot.baseScale = fmt.scale;
    slot.text = fmt.text;
    slot.kind = kind;

    if (slot.ctx && slot.tex && slot.sprite) {
      drawPill(slot.ctx, fmt.text, fmt.fill, fmt.border, fmt.bg);
      slot.tex.needsUpdate = true;
      slot.sprite.position.set(slot.x, slot.y, slot.z);
      slot.sprite.material.opacity = 1;
      slot.sprite.visible = true;
    }
    return true;
  }

  update(dt, camDist = 24) {
    const step = Math.max(0, Math.min(0.1, dt || 0));
    this.clock += step;
    const zoom = Math.min(1.45, Math.max(0.78, camDist / 24));

    for (const slot of this.slots) {
      if (!slot.active) continue;
      slot.age += step;
      if (slot.age >= slot.dur) {
        slot.active = false;
        if (slot.sprite) slot.sprite.visible = false;
        continue;
      }
      const u = slot.age / slot.dur;
      const pop = u < 0.14
        ? 0.72 + (u / 0.14) * 0.42
        : u < 0.28
          ? 1.14 - ((u - 0.14) / 0.14) * 0.14
          : 1.0;
      const alpha = u > 0.65 ? Math.max(0, (1 - u) / 0.35) : 1;
      const rise = 1.25 * (1 - Math.pow(1 - u, 1.8));
      if (slot.sprite) {
        slot.sprite.position.set(slot.x + slot.driftX * u, slot.y + rise, slot.z);
        slot.sprite.scale.set(2.85 * slot.baseScale * pop * zoom, 0.57 * slot.baseScale * pop * zoom, 1);
        slot.sprite.material.opacity = alpha;
      }
    }
  }

  reset() {
    this.clock = 0;
    this.recent.clear();
    for (const slot of this.slots) {
      slot.active = false;
      if (slot.sprite) slot.sprite.visible = false;
    }
  }

  dispose() {
    this.reset();
    for (const slot of this.slots) {
      if (slot.sprite) {
        if (this.scene) this.scene.remove(slot.sprite);
        slot.sprite.material.dispose();
      }
      if (slot.tex) slot.tex.dispose();
    }
    this.slots.length = 0;
  }
}
