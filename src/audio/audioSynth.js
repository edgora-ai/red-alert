// Red Alert L4 Procedural Audio Synthesis Banks, UI Foley & Adaptive Music Sequencer
// Modular subsystem operating on the Sound WebAudio mixer host.
import { MUSIC_THEMES } from "../data/audioCatalog.js";

// ---------- 全 27 种武器实录分层混音库（CC0 真实枪炮采样 + 瞬态/次声低频增厚 + 老兵/科技进化谐波） ----------
export function bankShot(snd, kind, out, vet = 0, techBoost = null) {
  const sampled = (id, opts) => snd.playSample(id, { out, ...opts });
  switch (kind) {
    case 'ray': // 白隼双联弧光脉冲
      if (sampled('wpn_laser', { gain: 0.85, rate: 1.18 })) {
        snd.tone({ freq: 1650, slideTo: 320, dur: 0.11, type: 'triangle', gain: 0.14, out });
      } else {
        snd.tone({ freq: 1350, slideTo: 210, dur: .15, type: 'triangle', gain: .29, out });
        snd.tone({ freq: 2300, slideTo: 420, dur: .09, gain: .085, delay: .03, out });
      }
      break;
    case 'mg': // 突击步枪：温润实录机枪连射（移除尖刺 3.8kHz 高频“咔”声）
      if (!sampled('wpn_mg', { gain: 0.66, lp: 3400 })) {
        snd.noise({ dur: 0.042, type: 'bandpass', freq: 1350 + Math.random() * 380, gain: 0.34, out });
        snd.noise({ dur: 0.030, type: 'bandpass', freq: 1120, gain: 0.22, out, delay: 0.052 });
      }
      break;
    case 'sniperW': // 反器材狙击：实录超音速裂空 + 胸腔膛压
      if (sampled('wpn_sniper', { gain: 0.96, transientBoost: 0.28 })) {
        snd.thump(92, 0.16, 0.36, out, 0.005);
      } else {
        snd.noise({ dur: 0.022, type: 'highpass', freq: 4800, gain: 0.62, out });
        snd.noise({ dur: 0.095, type: 'bandpass', freq: 880, gain: 0.62, out });
        snd.thump(98, 0.19, 0.56, out, 0.008);
        snd.noise({ dur: 0.34, type: 'lowpass', freq: 480, gain: 0.22, out, delay: 0.05, pink: true });
      }
      break;
    case 'rpg': // 单兵火箭筒：实录火箭筒点火呼啸 + 筒尾闷冲
      if (sampled('wpn_rocket', { gain: 0.84, rate: 1.08 })) {
        snd.thump(114, 0.14, 0.30, out);
      } else {
        snd.thump(118, 0.14, 0.42, out);
        snd.noise({ dur: 0.055, type: 'lowpass', freq: 1050, gain: 0.44, out });
        snd.whoosh(0.32, 620, 2600, 0.48, out, 0.02);
      }
      break;
    case 'aamissile': // 便携防空导弹：实录火箭升空 + 导引头锁定高频
      if (sampled('wpn_rocket', { gain: 0.78, rate: 1.24 })) {
        snd.tone({ freq: 1860, dur: 0.04, type: 'sine', gain: 0.08, out });
      } else {
        snd.tone({ freq: 1820, dur: 0.04, type: 'sine', gain: 0.09, out });
        snd.noise({ dur: 0.045, type: 'highpass', freq: 2200, gain: 0.35, out });
        snd.whoosh(0.38, 920, 3600, 0.52, out, 0.02);
      }
      break;
    case 'samW': // 垂直发射防空导弹阵地
      if (sampled('wpn_rocket', { gain: 0.92, rate: 0.96, transientBoost: 0.2 })) {
        snd.thump(84, 0.22, 0.44, out);
      } else {
        snd.thump(86, 0.22, 0.62, out);
        snd.noise({ dur: 0.06, type: 'bandpass', freq: 1400, gain: 0.48, out, delay: 0.02 });
        snd.whoosh(0.46, 560, 3400, 0.56, out, 0.04);
      }
      break;
    case 'pods': // 浮空炮艇微导弹荚舱
      if (sampled('wpn_rocket', { gain: 0.68, rate: 1.32 })) {
        snd.playSample('wpn_rocket', { out, gain: 0.56, rate: 1.38, delay: 0.07 });
      } else {
        for (let i = 0; i < 3; i++) snd.whoosh(0.16, 1150, 3300, 0.34, out, i * 0.055);
      }
      break;
    case 'reaperW': // 死神无人机空地导弹
      if (sampled('wpn_rocket', { gain: 0.88, rate: 1.02 })) {
        snd.thump(84, 0.22, 0.36, out, 0.02);
      } else {
        snd.noise({ dur: 0.06, type: 'lowpass', freq: 820, gain: 0.5, out });
        snd.whoosh(0.46, 440, 2300, 0.56, out);
        snd.thump(84, 0.25, 0.52, out, 0.02);
      }
      break;
    case 'mlrsW': // 多管火箭炮齐射
      if (sampled('wpn_rocket', { gain: 0.88, rate: 0.94, transientBoost: 0.16 })) {
        snd.playSample('wpn_rocket', { out, gain: 0.66, rate: 1.05, delay: 0.085 });
      } else {
        snd.noise({ dur: 0.07, type: 'lowpass', freq: 920, gain: 0.52, out });
        snd.whoosh(0.52, 480, 2500, 0.52, out);
        snd.whoosh(0.42, 720, 2900, 0.36, out, 0.085);
      }
      break;
    case 'cruise': // 远程巡航导弹
      if (sampled('wpn_rocket', { gain: 0.96, rate: 0.78 })) {
        snd.thump(64, 0.38, 0.52, out);
      } else {
        snd.whoosh(0.72, 250, 1550, 0.56, out);
        snd.thump(68, 0.38, 0.68, out);
      }
      break;
    case 'cannon': // 125mm 滑膛炮：多层实录主炮 + 胸腔次低音
      if (sampled('wpn_cannon', { gain: 0.98, transientBoost: 0.25 })) {
        snd.thump(96, 0.26, 0.45, out);
      } else {
        snd.noise({ dur: 0.022, type: 'highpass', freq: 3600, gain: 0.52, out });
        snd.noise({ dur: 0.19, type: 'lowpass', freq: 920, freqEnd: 280, gain: 0.86, out, pink: true });
        snd.thump(102, 0.32, 0.96, out);
        snd.noise({ dur: 0.42, type: 'lowpass', freq: 210, gain: 0.24, out, delay: 0.1, pink: true });
      }
      break;
    case 'hcannon': // 152mm 重炮：厚重实录重炮 + 深沉次低冲击
      if (sampled('wpn_heavy_cannon', { gain: 1.05, transientBoost: 0.28 })) {
        snd.thump(64, 0.42, 0.62, out);
      } else {
        snd.noise({ dur: 0.026, type: 'highpass', freq: 2900, gain: 0.58, out });
        snd.noise({ dur: 0.28, type: 'lowpass', freq: 640, freqEnd: 185, gain: 1.02, out, pink: true });
        snd.thump(68, 0.48, 1.08, out);
        snd.noise({ dur: 0.65, type: 'lowpass', freq: 175, gain: 0.32, out, delay: 0.12, pink: true });
      }
      break;
    case 'beam': // 极光粒子束
      if (sampled('wpn_laser', { gain: 0.88, rate: 0.92 })) {
        snd.tone({ freq: 2400, dur: 0.22, type: 'sine', gain: 0.10, slideTo: 680, out });
      } else {
        snd.zap(1550, 180, 0.22, 0.38, out);
        snd.tone({ freq: 2650, dur: 0.25, type: 'sine', gain: 0.16, slideTo: 680, out });
      }
      break;
    case 'laserT': // 基地激光塔
      if (sampled('wpn_laser', { gain: 0.82, rate: 1.22 })) {
        snd.tone({ freq: 3200, slideTo: 1200, dur: 0.08, type: 'sine', gain: 0.08, out });
      } else {
        snd.zap(2350, 400, 0.12, 0.32, out);
        snd.tone({ freq: 3400, slideTo: 1200, dur: 0.08, type: 'sine', gain: 0.1, out });
      }
      break;
    case 'railW': // 电磁轨道防御塔：充能攀升 + 实录电磁轨炮音爆
      if (sampled('wpn_railgun', { gain: 0.96, delay: 0.14, transientBoost: 0.25 })) {
        snd.tone({ freq: 190, dur: 0.16, type: 'sawtooth', gain: 0.14, slideTo: 920, out, lp: 2800 });
        snd.thump(76, 0.30, 0.48, out, 0.14);
      } else {
        snd.tone({ freq: 165, dur: 0.30, type: 'sawtooth', gain: 0.17, slideTo: 860, out, lp: 2800 });
        snd.noise({ dur: 0.10, type: 'highpass', freq: 2900, gain: 0.58, out, delay: 0.28 });
        snd.noise({ dur: 0.06, type: 'bandpass', freq: 5200, gain: 0.36, out, delay: 0.30 });
        snd.thump(82, 0.34, 0.88, out, 0.28);
      }
      break;
    case 'titanW': // 泰坦机甲双联重型电磁轨炮：震撼实录轨炮 + 超深次低音
      if (sampled('wpn_railgun', { gain: 1.06, rate: 0.88, transientBoost: 0.3 })) {
        snd.thump(54, 0.42, 0.68, out, 0.01);
        snd.tone({ freq: 210, slideTo: 980, dur: 0.09, type: 'sawtooth', gain: 0.12, out, lp: 3000 });
      } else {
        snd.tone({ freq: 195, slideTo: 1180, dur: 0.13, type: 'sawtooth', gain: 0.20, out, lp: 3400 });
        snd.noise({ dur: 0.045, type: 'highpass', freq: 3400, gain: 0.72, out, delay: 0.06 });
        snd.thump(56, 0.44, 1.05, out, 0.06);
        snd.tone({ freq: 1480, slideTo: 320, dur: 0.28, type: 'triangle', gain: 0.22, delay: 0.07, out });
        snd.noise({ dur: 0.38, type: 'lowpass', freq: 380, freqEnd: 110, gain: 0.36, out, delay: 0.08, pink: true });
      }
      break;
    case 'teslaW': // 磁暴线圈：实录高压电弧爆裂 + 线圈聚能
      if (sampled('wpn_tesla', { gain: 0.96, delay: 0.08, transientBoost: 0.22 })) {
        snd.tone({ freq: 78, dur: 0.14, type: 'sawtooth', gain: 0.18, slideTo: 640, out, lp: 2400 });
        snd.thump(74, 0.22, 0.42, out, 0.08);
      } else {
        snd.tone({ freq: 72, dur: 0.26, type: 'sawtooth', gain: 0.28, slideTo: 720, out, lp: 2600 });
        snd.noise({ dur: 0.065, type: 'highpass', freq: 3300, gain: 0.58, out, delay: 0.24 });
        snd.noise({ dur: 0.22, type: 'bandpass', freq: 1850 + Math.random() * 750, gain: 0.42, out, delay: 0.26 });
        snd.thump(78, 0.26, 0.78, out, 0.25);
      }
      break;
    case 'prismW': // 光棱折射激光：实录光束 + 水晶双谐振折射
    case 'prismTowerW': // 光棱防御塔串联死光：高频棱镜谐振 + 聚焦能量轰鸣
      if (sampled('wpn_laser', { gain: 0.88, rate: 1.08 })) {
        snd.playSample('foley_crystal', { out, gain: 0.42, rate: 1.25 });
        snd.tone({ freq: 2960, slideTo: 1280, dur: 0.18, type: 'sine', gain: 0.09, out });
      } else {
        snd.zap(2050, 380, 0.17, 0.34, out);
        snd.tone({ freq: 2960, slideTo: 1180, dur: 0.22, type: 'sine', gain: 0.15, out });
        snd.tone({ freq: 3920, slideTo: 1960, dur: 0.14, type: 'triangle', gain: 0.09, delay: 0.02, out });
      }
      break;
    case 'vanguardW': // 光棱指挥官聚焦光棱手炮
      if (sampled('wpn_laser', { gain: 0.90, rate: 1.24 })) {
        snd.playSample('foley_crystal', { out, gain: 0.48, rate: 1.4 });
        snd.thump(145, 0.12, 0.24, out);
      } else {
        snd.zap(2420, 520, 0.14, 0.36, out);
        snd.tone({ freq: 3320, slideTo: 1460, dur: 0.18, type: 'sine', gain: 0.16, out });
        snd.tone({ freq: 4400, slideTo: 2200, dur: 0.12, type: 'triangle', gain: 0.10, delay: 0.025, out });
        snd.thump(145, 0.12, 0.32, out);
      }
      break;
    case 'volkovW': // 磁暴突击英雄重型磁暴炮
      if (sampled('wpn_tesla', { gain: 1.02, rate: 0.92, transientBoost: 0.24 })) {
        snd.thump(66, 0.24, 0.48, out);
      } else {
        snd.tone({ freq: 88, dur: 0.20, type: 'sawtooth', gain: 0.30, slideTo: 860, out, lp: 2900 });
        snd.noise({ dur: 0.055, type: 'highpass', freq: 3600, gain: 0.62, out, delay: 0.14 });
        snd.thump(68, 0.28, 0.84, out, 0.15);
      }
      break;
    case 'teslaInfW': // V89 红军磁暴步兵便携电弧
      if (sampled('wpn_tesla', { gain: 0.84, rate: 1.18, transientBoost: 0.22 })) {
        snd.thump(84, 0.20, 0.38, out);
      } else {
        snd.tone({ freq: 112, dur: 0.18, type: 'sawtooth', gain: 0.28, slideTo: 880, out, lp: 2900 });
        snd.noise({ dur: 0.05, type: 'highpass', freq: 3600, gain: 0.56, out, delay: 0.12 });
        snd.thump(88, 0.22, 0.72, out, 0.12);
      }
      break;
    case 'droneClaw': // V89 恐怖自爆蜘蛛金属破甲钻爪撕咬
      snd.noise({ dur: 0.09, type: 'bandpass', freq: 2400, freqEnd: 900, gain: 0.52, out });
      snd.tone({ freq: 520, slideTo: 180, dur: 0.11, type: 'sawtooth', gain: 0.24, out, lp: 2600 });
      snd.thump(130, 0.09, 0.36, out);
      break;
    case 'flameW': // 高压喷火器：实录喷火器轰鸣
      if (sampled('wpn_flame', { gain: 0.92 })) {
        snd.thump(90, 0.16, 0.28, out);
      } else {
        snd.noise({ dur: 0.34, type: 'bandpass', freq: 620, freqEnd: 1350, gain: 0.62, out, pink: true });
        snd.noise({ dur: 0.24, type: 'highpass', freq: 1900, gain: 0.30, out, delay: 0.03 });
        snd.thump(92, 0.18, 0.45, out);
      }
      break;
    case 'hoverMg': // 气垫登陆艇双联机炮
      if (sampled('wpn_mg', { gain: 0.78, rate: 1.12 })) {
        snd.playSample('wpn_mg', { out, gain: 0.68, rate: 1.18, delay: 0.075 });
      } else {
        snd.noise({ dur: 0.05, type: 'bandpass', freq: 2100, gain: 0.44, out });
        snd.thump(145, 0.06, 0.32, out);
        snd.noise({ dur: 0.05, type: 'bandpass', freq: 2250, gain: 0.40, out, delay: 0.075 });
        snd.thump(150, 0.06, 0.28, out, 0.075);
      }
      break;
    case 'mirageW': // 幻影热能光束
      if (sampled('wpn_plasma', { gain: 0.88, rate: 0.84 })) {
        snd.noise({ dur: 0.14, type: 'bandpass', freq: 2200, freqEnd: 900, gain: 0.24, out });
      } else {
        snd.noise({ dur: 0.16, type: 'bandpass', freq: 2400, freqEnd: 950, gain: 0.48, out });
        snd.tone({ freq: 1220, slideTo: 290, dur: 0.18, type: 'sawtooth', gain: 0.20, out, lp: 2400 });
        snd.tone({ freq: 620, slideTo: 180, dur: 0.22, type: 'triangle', gain: 0.15, delay: 0.02, out });
      }
      break;
    case 'kirovW': // 基洛夫重型航弹投放
      if (sampled('foley_steam', { gain: 0.78, rate: 0.72 })) {
        snd.whoosh(0.52, 360, 1450, 0.36, out, 0.06);
      } else {
        snd.noise({ dur: 0.09, type: 'lowpass', freq: 580, gain: 0.52, out });
        snd.whoosh(0.56, 360, 1550, 0.42, out, 0.05);
      }
      break;
    case 'apocW': // 天启双联导弹
      if (sampled('wpn_rocket', { gain: 0.92, rate: 0.88 })) {
        snd.thump(84, 0.24, 0.46, out, 0.02);
      } else {
        snd.noise({ dur: 0.05, type: 'lowpass', freq: 980, gain: 0.52, out });
        snd.whoosh(0.40, 480, 2450, 0.52, out);
        snd.thump(88, 0.24, 0.64, out, 0.02);
      }
      break;
    case 'droneW': // 航母自爆蜂群
      if (sampled('wpn_plasma', { gain: 0.72, rate: 1.38 })) {
        snd.whoosh(0.28, 980, 2850, 0.30, out, 0.05);
      } else {
        for (let i = 0; i < 3; i++) snd.whoosh(0.3, 920, 2850, 0.38, out, i * 0.085);
      }
      break;
    case 'plasmaW': // 浮空炮艇等离子重炮
      if (sampled('wpn_plasma', { gain: 0.94, rate: 0.86, transientBoost: 0.2 })) {
        snd.thump(84, 0.24, 0.42, out);
      } else {
        snd.tone({ freq: 94, dur: 0.32, type: 'sawtooth', gain: 0.38, slideTo: 36, out, lp: 1400 });
        snd.noise({ dur: 0.20, type: 'bandpass', freq: 2300, freqEnd: 1100, gain: 0.36, out, delay: 0.02 });
      }
      break;
    default:
      snd.noise({ dur: 0.12, type: 'lowpass', freq: 700, gain: 0.45, out });
  }

  // Lv3 精英王牌 & 科技进化听觉叠加：三星王牌火力更厚重带金鸣，科技武器带专属谐波
  if (vet >= 2) {
    snd.thump(66, 0.20, 0.34, out, 0.01);
    snd.tone({ freq: 1760, slideTo: 880, dur: 0.11, type: 'triangle', gain: 0.09, delay: 0.015, out });
  }
  if (techBoost === 'lens') {
    snd.tone({ freq: 3520, slideTo: 2200, dur: 0.14, type: 'sine', gain: 0.08, delay: 0.02, out });
  } else if (techBoost === 'overload') {
    snd.noise({ dur: 0.08, type: 'highpass', freq: 4200, gain: 0.32, delay: 0.28, out });
  } else if (techBoost === 'ap') {
    snd.noise({ dur: 0.024, type: 'highpass', freq: 5200, gain: 0.22, out });
  }
}

// ---------- PR #13 分材质 + 分克制立体受击拟音（与 PR #12 视觉打击一一对应） ----------
export function bankHitMat(snd, e, out) {
  const isRicochet = (e.mult ?? 1) <= 0.5 && e.armor === 'heavy';
  const isBuilding = e.armor === 'building';
  const isCrit = (e.mult ?? 1) >= 1.2 || (e.vet || 0) >= 2;

  if (isRicochet) {
    // 重甲跳弹：柔和低通滤波，避免团战连续高频“卡卡”金属敲击刺耳感
    if (!snd.playSample(Math.random() < 0.5 ? 'hit_ricochet1' : 'hit_ricochet2', { out, gain: 0.44, lp: 2600 })) {
      snd.tone({ freq: 1850, slideTo: 920, dur: 0.14, type: 'sine', gain: 0.09, out, lp: 2600 });
      snd.tone({ freq: 1320, slideTo: 640, dur: 0.16, type: 'triangle', gain: 0.07, delay: 0.02, out, lp: 2400 });
      snd.noise({ dur: 0.032, type: 'bandpass', freq: 2200, gain: 0.09, out });
    }
  }
  if (e.comp) {
    // 复合装甲偏导：温和低通偏导微鸣
    snd.playSample('hit_metal', { out, gain: 0.36, rate: 0.96, lp: 2400 });
    snd.tone({ freq: 1120, slideTo: 1880, dur: 0.09, type: 'sine', gain: 0.065, out, lp: 2400 });
  }
  if (isBuilding) {
    // 建筑混凝土受击：低沉碎石闷响
    if (!snd.playSample('hit_debris', { out, gain: 0.54, lp: 2600 })) {
      snd.noise({ dur: 0.10, type: 'bandpass', freq: 580, freqEnd: 240, gain: 0.28, out, pink: true });
      snd.thump(105, 0.12, 0.24, out);
      for (let i = 0; i < 2; i++) {
        snd.noise({ dur: 0.05, type: 'bandpass', freq: 880 + i * 260, gain: 0.11, out, delay: 0.05 + i * 0.05 });
      }
    }
  }
  if (isCrit) {
    // 克制破甲 / 王牌暴击：厚重次低冲击 + 柔和破甲声（告别连串刺耳金属脆响）
    if (snd.playSample('hit_metal', { out, gain: 0.48, rate: 0.82, lp: 2400 })) {
      snd.thump(118, 0.14, 0.28, out);
    } else {
      snd.thump(124, 0.15, 0.34, out);
      snd.noise({ dur: 0.06, type: 'bandpass', freq: 1450, gain: 0.20, out });
      snd.tone({ freq: 1180, slideTo: 820, dur: 0.08, type: 'triangle', gain: 0.07, delay: 0.015, out, lp: 2400 });
    }
  }
}

export function shieldHit(snd, out) {
  // 能量护盾受击：实录力场震颤 + 相位波纹
  if (!snd.playSample('hit_shield', { out, gain: 0.88 })) {
    snd.tone({ freq: 920, slideTo: 520, dur: 0.16, type: 'sine', gain: 0.20, out });
    snd.tone({ freq: 1840, slideTo: 1080, dur: 0.14, type: 'triangle', gain: 0.11, delay: 0.015, out });
    snd.noise({ dur: 0.07, type: 'highpass', freq: 3400, gain: 0.14, out });
  }
}

// ---------- 闪电瞬裂 + 延迟立体声滚雷（实录电影级雷暴！） ----------
export function thunder(snd, out, x, y, cam) {
  const d = cam && typeof x === 'number' ? Math.hypot(x - cam.x, y - cam.y) : 14;
  const rollDelay = Math.min(0.42, 0.08 + d * 0.008);
  if (snd.playSample('foley_thunder', { out, gain: 1.0, delay: rollDelay * 0.5 })) {
    snd.playSample('foley_electric', { out, gain: 0.65 });
    return;
  }
  snd.noise({ dur: 0.09, type: 'highpass', freq: 2600, gain: 0.56, out });
  snd.tone({ freq: 220, slideTo: 48, dur: 0.22, type: 'sawtooth', gain: 0.26, out, lp: 900 });
  snd.tone({ freq: 44, slideTo: 18, dur: 1.85, type: 'sine', gain: 0.72, delay: rollDelay, out });
  snd.noise({ dur: 2.4, type: 'lowpass', freq: 260, freqEnd: 68, gain: 0.68, delay: rollDelay, out, pink: true });
  snd.noise({ dur: 1.6, type: 'bandpass', freq: 160, freqEnd: 82, gain: 0.38, delay: rollDelay + 0.45, out, pink: true });
}

// ---------- 五级分层实录爆炸（核电熔毁 / 建筑坍塌 / 重坦殉爆 / 空军坠毁 / 武器弹头爆裂） ----------
export function bankBoom(snd, e, out) {
  const big = typeof e === 'boolean' ? e : !!e.big;
  const kind = typeof e === 'object' ? e.kind : null;
  const weapon = typeof e === 'object' ? e.weapon : null;

  if (kind === 'nuke') {
    snd.duckBuses(0.24, 0.38, 1.0, 0.9);
    if (snd.playSample('boom_nuke', { out, gain: 1.12, transientBoost: 0.25 })) {
      snd.tone({ freq: 38, dur: 1.8, type: 'sine', gain: 0.78, slideTo: 16, out });
      return;
    }
    snd.noise({ dur: 0.09, type: 'highpass', freq: 1900, gain: 0.92, out });
    snd.noise({ dur: 1.25, type: 'lowpass', freq: 520, freqEnd: 85, gain: 1.15, out, pink: true });
    snd.tone({ freq: 40, dur: 2.0, type: 'sine', gain: 1.12, slideTo: 15, out });
    snd.noise({ dur: 2.9, type: 'lowpass', freq: 130, gain: 0.48, out, delay: 0.2, pink: true });
    return;
  }

  if (big) {
    snd.duckBuses(0.38, 0.55, 0.45, 0.6);
    if (snd.playSample('boom_big', { out, gain: 1.02, transientBoost: 0.24 })) {
      snd.tone({ freq: 54, dur: 0.72, type: 'sine', gain: 0.56, slideTo: 22, out });
      if (kind === 'heavyTank') {
        snd.playSample('foley_metal', { out, gain: 0.65, delay: 0.22, rate: 0.85 });
      } else if (kind === 'building') {
        snd.playSample('hit_debris', { out, gain: 0.82, delay: 0.18, rate: 0.78 });
        snd.playSample('hit_debris', { out, gain: 0.55, delay: 0.38, rate: 0.94 });
      }
      return;
    }
    snd.noise({ dur: 0.05, type: 'highpass', freq: 2600, gain: 0.64, out });
    snd.noise({ dur: 0.56, type: 'lowpass', freq: 620, freqEnd: 130, gain: 0.98, out, pink: true });
    snd.tone({ freq: 56, dur: 0.92, type: 'sine', gain: 0.94, slideTo: 22, out });
    snd.noise({ dur: 1.85, type: 'lowpass', freq: 145, gain: 0.32, out, delay: 0.14, pink: true });

    if (kind === 'heavyTank') {
      snd.noise({ dur: 0.22, type: 'bandpass', freq: 1850, freqEnd: 750, gain: 0.42, out, delay: 0.14 });
      snd.tone({ freq: 1420, slideTo: 780, dur: 0.14, type: 'triangle', gain: 0.16, out, delay: 0.32 });
      snd.tone({ freq: 980, slideTo: 540, dur: 0.18, type: 'sine', gain: 0.12, out, delay: 0.48 });
    } else if (kind === 'building') {
      snd.tone({ freq: 48, slideTo: 20, dur: 1.35, type: 'triangle', gain: 0.46, out, delay: 0.16, lp: 280 });
      for (let i = 0; i < 5; i++) {
        snd.noise({ dur: 0.12, type: 'bandpass', freq: 650 + i * 240, gain: 0.24, out, delay: 0.18 + i * 0.12, pink: true });
      }
    } else if (kind === 'air') {
      snd.tone({ freq: 1280, slideTo: 240, dur: 0.42, type: 'sawtooth', gain: 0.18, out, lp: 2400 });
      snd.noise({ dur: 0.42, type: 'bandpass', freq: 1200, freqEnd: 320, gain: 0.45, out, delay: 0.18 });
    } else {
      for (let i = 0; i < 4; i++) {
        snd.noise({ dur: 0.05 + Math.random() * 0.05, type: 'bandpass', freq: 900 + Math.random() * 1400, gain: 0.22, out, delay: 0.16 + Math.random() * 0.45 });
      }
    }
    return;
  }

  // 中小型命中爆炸优先实录分层采样
  if (weapon === 'plasmaW') {
    if (snd.playSample('boom_small', { out, gain: 0.72, rate: 1.24 })) return;
    snd.tone({ freq: 640, slideTo: 120, dur: 0.24, type: 'sawtooth', gain: 0.26, out, lp: 1800 });
    snd.noise({ dur: 0.16, type: 'bandpass', freq: 2400, gain: 0.34, out });
  } else if (weapon === 'railW' || weapon === 'titanW') {
    if (snd.playSample('boom_med', { out, gain: 0.86, rate: 1.08, transientBoost: 0.2 })) return;
    snd.noise({ dur: 0.04, type: 'highpass', freq: 3800, gain: 0.50, out });
    snd.thump(94, 0.28, 0.72, out);
  } else {
    if (snd.playSample('boom_small', { out, gain: 0.82, transientBoost: 0.18 })) return;
    snd.noise({ dur: 0.038, type: 'highpass', freq: 3200, gain: 0.35, out });
    snd.noise({ dur: 0.30, type: 'lowpass', freq: 800, freqEnd: 250, gain: 0.70, out, pink: true });
    snd.tone({ freq: 105, dur: 0.26, type: 'sine', gain: 0.58, slideTo: 38, out });
  }
}

// ---------- 战地人物无线电（分阵营/情绪频段静噪 + 语音协同） ----------
export function characterRadio(snd, e = {}) {
  if (!snd.ctx || snd.settings.muted || snd.settings.sfx <= 0.04) return false;
  const now = performance.now();
  const tone = e.tone || 'ally';
  const speaker = e.speaker || 'armor';
  const minGap = tone === 'danger' ? 750 : 1500;
  if (now - (snd.last.charRadio ?? -Infinity) < minGap) return false;
  snd.last.charRadio = now;
  // 开启军用对讲机 PTT 静噪并温和压低音乐/环境底噪
  snd.radioSquelch(true, 0);
  snd.duckBuses(0.76, 0.82, 0.55, 0.45);
  if (speaker === 'enemy' || speaker === 'hero_soviet') {
    // 敌军将领加密干扰电台：低沉锯齿调制 + 频段杂音
    snd.tone({ freq: 265, slideTo: 192, dur: 0.14, type: 'sawtooth', gain: 0.11, delay: 0.03, lp: 1350, vary: false });
    snd.tone({ freq: 215, slideTo: 165, dur: 0.16, type: 'sawtooth', gain: 0.10, delay: 0.16, lp: 1200, vary: false });
    snd.noise({ dur: 0.09, type: 'bandpass', freq: 1450, gain: 0.08, delay: 0.24 });
  } else if (tone === 'danger') {
    // 战友阵亡 / 怒火激昂：紧张小二度急促电台脉冲 + 低频心跳重音
    snd.tone({ freq: 98, slideTo: 72, dur: 0.24, type: 'sine', gain: 0.16, delay: 0.02, vary: false });
    snd.tone({ freq: 523, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.03, lp: 2400, vary: false });
    snd.tone({ freq: 494, dur: 0.15, type: 'triangle', gain: 0.11, delay: 0.13, lp: 2100, vary: false });
  } else if (tone === 'gold') {
    // 王牌授勋 / 生死羁绊 / 奇迹生还：温暖荣誉电台三和弦
    snd.tone({ freq: 587, dur: 0.08, type: 'triangle', gain: 0.10, delay: 0.03, lp: 3000, vary: false });
    snd.tone({ freq: 740, dur: 0.09, type: 'triangle', gain: 0.10, delay: 0.11, lp: 3200, vary: false });
    snd.tone({ freq: 880, dur: 0.16, type: 'sine', gain: 0.11, delay: 0.19, lp: 3400, vary: false });
  } else {
    // 英雄/装甲/步兵战地汇报：清脆双滴战术握手
    snd.tone({ freq: 880, dur: 0.065, type: 'triangle', gain: 0.09, delay: 0.03, lp: 3100, vary: false });
    snd.tone({ freq: 1175, dur: 0.10, type: 'sine', gain: 0.085, delay: 0.10, lp: 3400, vary: false });
  }
  snd.radioSquelch(false, 0.34);
  if (e.voiceId) snd.playVoice(e.voiceId, { urgent: tone === 'danger' });
  return true;
}

// ---------- 剧情演出 / EVA 全息通讯 / Boss 红警 / 战术触感 ----------
export function evaComms(snd, tone = 'ally') {
  // 无线电静噪打开 → 加密战术握手和弦 → 轻微尾噪关闭
  snd.noise({ dur: 0.026, type: 'bandpass', freq: 2400, gain: 0.12 });
  if (tone === 'danger') {
    snd.tone({ freq: 440, dur: 0.11, type: 'sawtooth', gain: 0.12, delay: 0.03, lp: 1800, vary: false });
    snd.tone({ freq: 311, dur: 0.18, type: 'sawtooth', gain: 0.13, delay: 0.15, lp: 1600, vary: false });
    snd.noise({ dur: 0.08, type: 'bandpass', freq: 1700, gain: 0.09, delay: 0.24 });
  } else if (tone === 'gold') {
    snd.fanfare([523, 659, 784, 1046], 0.11, 'triangle');
  } else {
    snd.tone({ freq: 587, dur: 0.09, type: 'triangle', gain: 0.11, delay: 0.03, lp: 3200, vary: false });
    snd.tone({ freq: 880, dur: 0.11, type: 'triangle', gain: 0.11, delay: 0.11, lp: 3400, vary: false });
    snd.tone({ freq: 1175, dur: 0.15, type: 'sine', gain: 0.08, delay: 0.19, vary: false });
  }
  snd.noise({ dur: 0.022, type: 'bandpass', freq: 2600, gain: 0.07, delay: 0.34 });
}

export function bossAlert(snd, out) {
  // 电影级真实管弦铜管号角 (ui_horn) + 战鼓重击 + 红警雷达脉动
  snd.duckBuses(0.42, 0.52, 0.9, 0.75);
  snd.playSample('ui_horn', { out: snd.sfxBus, gain: 0.92, rate: 0.86 });
  snd.playSample('drum_tom', { out: snd.sfxBus, gain: 0.82 });
  snd.tone({ freq: 55, slideTo: 51, dur: 1.05, type: 'sawtooth', gain: 0.20, lp: 520, vary: false });
  snd.strikeSiren(out);
}

export function dramaBanner(snd, level = 'info') {
  // 若刚播放过 EVA 或 BossAlert 则不再重复轰响，保持听感清爽
  const now = performance.now();
  if (now - (snd.last.eva || 0) < 350 || now - (snd.last.bossAlert || 0) < 600) return;
  if (level === 'danger') {
    snd.tone({ freq: 110, slideTo: 78, dur: 0.45, type: 'sawtooth', gain: 0.16, lp: 920, vary: false });
    snd.tone({ freq: 622, dur: 0.14, type: 'square', gain: 0.09, delay: 0.04, lp: 2000, vary: false });
  } else if (level === 'gold') {
    snd.fanfare([587, 740, 880, 1175], 0.10, 'triangle');
  } else {
    snd.tone({ freq: 440, dur: 0.09, type: 'triangle', gain: 0.10, vary: false });
    snd.tone({ freq: 659, dur: 0.14, type: 'sine', gain: 0.09, delay: 0.09, vary: false });
  }
}

export function objectivePing(snd) {
  const now = performance.now();
  if (now - (snd.last.eva || 0) < 350) return;
  snd.tone({ freq: 740, dur: 0.07, type: 'sine', gain: 0.09, vary: false });
  snd.tone({ freq: 1108, dur: 0.12, type: 'sine', gain: 0.08, delay: 0.08, vary: false });
}

export function comboChime(snd, tier = 1) {
  // 连杀悬赏递进音阶（从双杀到 7 连杀逐级扬升，清脆带赏金金属感）
  const base = [587, 659, 784, 880, 1046][Math.min(4, Math.max(0, tier - 1))];
  snd.tone({ freq: base, dur: 0.09, type: 'triangle', gain: 0.13, vary: false });
  snd.tone({ freq: base * 1.25, dur: 0.11, type: 'triangle', gain: 0.12, delay: 0.055, vary: false });
  if (tier >= 3) {
    snd.tone({ freq: base * 1.5, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.11, vary: false });
  }
}

export function surgeActivate(snd, out) {
  // 战术狂热激活：震撼号角和弦 + 低频能量爆发 + 高频超频扫频
  snd.duckBuses(0.55, 0.55, 0.5, 0.55);
  snd.thump(74, 0.55, 0.85, out);
  snd.whoosh(0.58, 320, 3400, 0.52, out);
  for (const [f, d] of [[262, 0], [330, 0.04], [392, 0.08], [523, 0.12]]) {
    snd.tone({ freq: f, dur: 0.52, type: 'sawtooth', gain: 0.12, delay: d, lp: 2800, vary: false });
  }
}

export function choicePrompt(snd) {
  snd.tone({ freq: 660, dur: 0.08, type: 'triangle', gain: 0.10, vary: false });
  snd.tone({ freq: 880, dur: 0.09, type: 'triangle', gain: 0.10, delay: 0.07, vary: false });
  snd.tone({ freq: 1320, dur: 0.15, type: 'sine', gain: 0.09, delay: 0.14, vary: false });
}

// ---------- UI / 7 大兵种机械质感拟音 ----------
export function ack(snd, freq, dur, gain, heavy = false, isMove = false, unitClass = null) {
  // 无线电按键微触 + 战术确认音
  snd.noise({ dur: 0.016, type: 'bandpass', freq: heavy ? 2200 : 3500, gain: gain * 0.72 });
  snd.tone({ freq, dur, type: 'triangle', gain: gain * 1.05, lp: heavy ? 2400 : 3800, vary: false });
  snd.tone({ freq: freq * (isMove ? 1.33 : 1.5), dur: dur + 0.035, type: 'sine', gain: gain * 0.68, delay: dur * 0.48, vary: false });

  // 按兵种注入独特机械触感（让步兵、装甲、重坦、泰坦、光棱、空军与工程兵手感完全分层）
  if (unitClass === 'titan') {
    // 泰坦重型机甲：液压伺服拉升 + 低频核反应堆共振 + 金属关节锁扣
    snd.tone({ freq: isMove ? 240 : 310, slideTo: isMove ? 520 : 210, dur: 0.15, type: 'triangle', gain: gain * 1.05, lp: 1800, vary: false });
    snd.tone({ freq: 56, slideTo: 42, dur: 0.18, type: 'sine', gain: gain * 1.1, vary: false });
    snd.noise({ dur: 0.04, type: 'bandpass', freq: 1450, gain: gain * 0.85, delay: 0.06 });
  } else if (unitClass === 'heavy') {
    // 天启/暴君/基地车/基洛夫：双涡轮柴油轰鸣 + 重型气动离合器咬合
    snd.tone({ freq: isMove ? 52 : 68, slideTo: isMove ? 96 : 54, dur: 0.17, type: 'sawtooth', gain: gain * 0.92, lp: 340, vary: false });
    snd.noise({ dur: 0.055, type: 'lowpass', freq: 480, gain: gain * 0.9, delay: 0.03, pink: true });
  } else if (unitClass === 'tank') {
    // 主战坦克：柴油增压响应 + 炮塔闭锁清脆微响
    snd.tone({ freq: isMove ? 78 : 96, slideTo: isMove ? 128 : 74, dur: 0.11, type: 'sawtooth', gain: gain * 0.68, lp: 420, vary: false });
    if (isMove) snd.noise({ dur: 0.04, type: 'bandpass', freq: 920, gain: gain * 0.62, delay: 0.02 });
  } else if (unitClass === 'prism') {
    // 光棱/幻影/磁暴：高能棱镜晶格电容谐振
    snd.tone({ freq: isMove ? 1180 : 1480, slideTo: isMove ? 1760 : 1120, dur: 0.11, type: 'sine', gain: gain * 0.72, vary: false });
    snd.tone({ freq: 590, slideTo: 880, dur: 0.09, type: 'triangle', gain: gain * 0.45, delay: 0.02, vary: false });
  } else if (unitClass === 'air') {
    // 白隼/炮艇/陨星航母：涡扇加力喷流扫频 + 驾驶舱雷达锁定音
    snd.whoosh(0.14, isMove ? 520 : 1400, isMove ? 2600 : 720, gain * 1.15, null, 0.01);
    snd.tone({ freq: 1620, dur: 0.04, type: 'sine', gain: gain * 0.52, delay: 0.025, vary: false });
  } else if (unitClass === 'inf' || unitClass === 'eng') {
    // 步兵/工程兵：战术对讲机微静噪 + 军靴/工具包轻触拟音
    snd.noise({ dur: 0.028, type: 'highpass', freq: 2900, gain: gain * 0.58, delay: 0.012 });
    if (isMove) snd.noise({ dur: 0.035, type: 'bandpass', freq: 1350, gain: gain * 0.52, delay: 0.045, pink: true });
  } else if (heavy && isMove) {
    snd.tone({ freq: 92, slideTo: 64, dur: 0.09, type: 'sawtooth', gain: gain * 0.55, lp: 320, vary: false });
  }
}

export function buildStart(snd, kind = 'building') {
  if (kind === 'tech') {
    // 科技研发启动：全息数据链路加密握手
    snd.tone({ freq: 660, dur: 0.06, type: 'triangle', gain: 0.09, vary: false });
    snd.tone({ freq: 990, dur: 0.08, type: 'sine', gain: 0.08, delay: 0.055, vary: false });
    snd.tone({ freq: 1320, dur: 0.10, type: 'sine', gain: 0.07, delay: 0.11, vary: false });
  } else if (kind === 'building') {
    // 建筑开工：蓝图锁定 + 焊接电弧微鸣
    snd.tone({ freq: 440, slideTo: 660, dur: 0.07, type: 'triangle', gain: 0.10, vary: false });
    snd.noise({ dur: 0.075, type: 'bandpass', freq: 3100, gain: 0.07, delay: 0.045 });
    snd.tone({ freq: 210, slideTo: 165, dur: 0.09, type: 'sawtooth', gain: 0.06, delay: 0.05, lp: 720, vary: false });
  } else {
    // 兵营/工厂排产：气动流水线落锁
    snd.noise({ dur: 0.025, type: 'bandpass', freq: 2100, gain: 0.08 });
    snd.tone({ freq: 330, slideTo: 495, dur: 0.065, type: 'triangle', gain: 0.09, vary: false });
  }
}

export function sell(snd, out) {
  // 建筑回收：液压折叠卸压 + 钢梁双连棘轮扳手 + 资金入账叮当
  snd.tone({ freq: 460, slideTo: 145, dur: 0.24, type: 'sawtooth', gain: 0.18, out, lp: 1400, vary: false });
  snd.noise({ dur: 0.18, type: 'bandpass', freq: 1150, freqEnd: 420, gain: 0.34, out, pink: true });
  snd.tone({ freq: 1280, slideTo: 720, dur: 0.055, type: 'triangle', gain: 0.14, delay: 0.09, out, vary: false });
  snd.tone({ freq: 1560, slideTo: 920, dur: 0.06, type: 'triangle', gain: 0.13, delay: 0.17, out, vary: false });
  snd.tone({ freq: 1480, dur: 0.07, type: 'square', gain: 0.06, delay: 0.23, out, vary: false });
  snd.tone({ freq: 2217, dur: 0.11, type: 'sine', gain: 0.07, delay: 0.29, out, vary: false });
}

export function repair(snd, on = true, out) {
  // 建筑挂机维修：棘轮夹紧 + 焊枪电弧起火 / 关闭泄压
  if (on) {
    snd.tone({ freq: 520, slideTo: 880, dur: 0.07, type: 'triangle', gain: 0.11, out, vary: false });
    snd.noise({ dur: 0.09, type: 'highpass', freq: 3400, gain: 0.14, delay: 0.05, out });
    snd.tone({ freq: 1120, dur: 0.05, type: 'sawtooth', gain: 0.06, delay: 0.06, out, lp: 2800 });
  } else {
    snd.tone({ freq: 620, slideTo: 310, dur: 0.09, type: 'triangle', gain: 0.08, out, vary: false });
    snd.noise({ dur: 0.05, type: 'bandpass', freq: 1800, gain: 0.08, delay: 0.03, out });
  }
}

export function ready(snd, kind = 'building') {
  if (kind === 'veh') {
    snd.tone({ freq: 196, dur: 0.12, type: 'triangle', gain: 0.13, vary: false });
    snd.tone({ freq: 262, dur: 0.18, type: 'triangle', gain: 0.13, delay: 0.1, vary: false });
    snd.noise({ dur: 0.06, type: 'bandpass', freq: 1200, gain: 0.08, delay: 0.14 });
  } else if (kind === 'inf') {
    snd.tone({ freq: 660, dur: 0.15, type: 'sine', gain: 0.12, slideTo: 990, vary: false });
    snd.tone({ freq: 1320, dur: 0.14, type: 'sine', gain: 0.06, delay: 0.12, vary: false });
  } else {
    snd.tone({ freq: 660, dur: 0.1, type: 'triangle', gain: 0.14, vary: false });
    snd.tone({ freq: 990, dur: 0.16, type: 'triangle', gain: 0.14, delay: 0.09, vary: false });
    snd.tone({ freq: 1320, dur: 0.2, type: 'sine', gain: 0.08, delay: 0.16, vary: false });
  }
}

export function techDone(snd) {
  snd.fanfare([440, 554, 659, 880], 0.15, 'sawtooth');
}

export function error(snd) {
  snd.tone({ freq: 150, dur: 0.09, type: 'square', gain: 0.1, vary: false });
  snd.tone({ freq: 120, dur: 0.14, type: 'square', gain: 0.1, delay: 0.1, vary: false });
}

export function coin(snd, out) {
  if (snd.playSample('ui_coin', { out, gain: 0.85 })) return;
  const v = 0.98 + Math.random() * 0.04;
  snd.tone({ freq: 1245 * v, dur: 0.07, type: 'square', gain: 0.07, out, vary: false });
  snd.tone({ freq: 1865 * v, dur: 0.1, type: 'square', gain: 0.06, out, delay: 0.06, vary: false });
  for (let i = 0; i < 3; i++) {
    snd.noise({ dur: 0.05, type: 'bandpass', freq: 900 + Math.random() * 900, gain: 0.1, out, delay: 0.05 + i * 0.07 });
  }
}

export function place(snd, out) {
  // 建筑重落定锚：混凝土基座闷撞 + 气动支腿嘶鸣 + 焊接完工双音
  snd.noise({ dur: 0.26, type: 'lowpass', freq: 420, freqEnd: 110, gain: 0.68, out, pink: true });
  snd.tone({ freq: 148, dur: 0.25, type: 'sine', gain: 0.46, slideTo: 48, out });
  snd.noise({ dur: 0.09, type: 'bandpass', freq: 2900, freqEnd: 1100, gain: 0.18, out, delay: 0.09 });
  snd.noise({ dur: 0.04, type: 'highpass', freq: 3600, gain: 0.20, out, delay: 0.16 });
  snd.tone({ freq: 480, dur: 0.10, type: 'triangle', gain: 0.11, out, delay: 0.17, vary: false });
  snd.tone({ freq: 720, dur: 0.15, type: 'sine', gain: 0.09, out, delay: 0.23, vary: false });
}

export function promote(snd, level = 1) {
  if (level >= 2) {
    // Lv3 精英王牌晋升：宏大五音凯旋号角 + 能量微光 + 低频厚重托底
    snd.fanfare([523, 659, 784, 1046, 1318], 0.16, 'sawtooth');
    snd.tone({ freq: 131, dur: 0.72, type: 'triangle', gain: 0.20, delay: 0.04, vary: false });
    snd.noise({ dur: 0.36, type: 'highpass', freq: 4800, gain: 0.11, delay: 0.15 });
  } else {
    // Lv2 老兵晋升：利落三音上行号角
    snd.fanfare([587, 740, 880], 0.14, 'sawtooth');
    snd.noise({ dur: 0.24, type: 'highpass', freq: 5000, gain: 0.08, delay: 0.1 });
  }
}

export function klaxon(snd, out) {
  for (let i = 0; i < 3; i++) {
    snd.tone({ freq: i % 2 ? 466 : 622, dur: 0.16, type: 'square', gain: 0.13, delay: i * 0.17, vary: false, lp: 2200, out });
  }
}

export function superCharge(snd, out, kind = 'ion') {
  if (kind === 'nuke') {
    snd.tone({ freq: 72, dur: 1.5, type: 'sawtooth', gain: 0.22, slideTo: 42, out, lp: 720 });
    snd.whoosh(1.5, 220, 1900, 0.48, out);
    snd.tone({ freq: 520, dur: 0.25, type: 'square', gain: 0.11, slideTo: 380, out, lp: 1800 });
    snd.tone({ freq: 520, dur: 0.25, type: 'square', gain: 0.11, slideTo: 380, delay: 0.35, out, lp: 1800 });
    return;
  }
  snd.tone({ freq: 80, dur: 1.6, type: 'sawtooth', gain: 0.14, slideTo: 980, out, lp: 2600 });
  snd.tone({ freq: 130, dur: 1.6, type: 'sine', gain: 0.11, slideTo: 1480, out });
  snd.noise({ dur: 1.7, type: 'bandpass', freq: 3200, gain: 0.09, out });
}

export function superBoom(snd, out, kind = 'ion') {
  snd.duckBuses(0.24, 0.32, 1.15, 0.9);
  if (kind === 'nuke') {
    // V61 核爆超武：优先叠加工作室实录核爆母带 + 深潜超低冲击波
    snd.playSample('boom_nuke', { out, gain: 1.15, transientBoost: 0.26 });
    snd.playSample('hit_debris', { out, gain: 0.72, delay: 0.24, rate: 0.78 });
    snd.tone({ freq: 38, dur: 2.1, type: 'sine', gain: 0.92, slideTo: 14, out });
    snd.noise({ dur: 2.8, type: 'lowpass', freq: 135, gain: 0.42, out, delay: 0.22, pink: true });
    return;
  }
  // V61 蓝军天基离子炮：实录高压电弧爆裂 + 重型爆炸低频 + 轨道光束冲击
  snd.playSample('wpn_tesla', { out, gain: 0.96, rate: 0.74, transientBoost: 0.24 });
  snd.playSample('boom_big', { out, gain: 1.02, rate: 0.86, delay: 0.04 });
  snd.tone({ freq: 1850, dur: 0.45, type: 'sawtooth', gain: 0.22, slideTo: 160, out, lp: 3800 });
  snd.tone({ freq: 48, dur: 1.5, type: 'sine', gain: 0.88, slideTo: 18, out });
  snd.noise({ dur: 2.2, type: 'lowpass', freq: 150, gain: 0.34, out, delay: 0.18, pink: true });
}

export function strikeSiren(snd, out) {
  snd.tone({ freq: 620, dur: 0.24, type: 'square', gain: 0.075, slideTo: 980, out, lp: 2200, vary: false });
  snd.tone({ freq: 980, dur: 0.24, type: 'square', gain: 0.075, slideTo: 620, out, lp: 2200, delay: 0.24, vary: false });
}

export function killConfirm(snd) {
  if (snd.playSample('kill_confirm', { out: snd.sfxBus, gain: 0.72 })) return;
  snd.tone({ freq: 1320, dur: 0.05, type: 'triangle', gain: 0.09, vary: false, lp: 4000 });
  snd.tone({ freq: 880, dur: 0.07, type: 'triangle', gain: 0.07, delay: 0.05, vary: false, lp: 4000 });
  snd.noise({ dur: 0.02, type: 'highpass', freq: 4500, gain: 0.05, delay: 0.11 });
}

export function lowPowerAlarm(snd) {
  for (let i = 0; i < 2; i++) {
    snd.tone({ freq: i % 2 ? 220 : 165, dur: 0.28, type: 'square', gain: 0.075, lp: 900, delay: i * 0.3, vary: false });
  }
}

export function fanfare(snd, notes, dur, type) {
  notes.forEach((f, i) => snd.tone({ freq: f, dur, type, gain: 0.12, delay: i * 0.095, vary: false, lp: 3200 }));
}

export function jingle(snd, win) {
  if (win) {
    snd.playSample('ui_horn', { out: snd.sfxBus, gain: 0.88, rate: 1.0 });
    snd.fanfare([523, 659, 784, 1046, 1318], 0.3, 'triangle');
    [523, 659, 784].forEach(f => snd.tone({ freq: f, dur: 1.6, type: 'sine', gain: 0.05, delay: 0.5, vary: false }));
  } else {
    snd.playSample('drum_tom', { out: snd.sfxBus, gain: 0.78, rate: 0.82 });
    snd.fanfare([392, 330, 262, 196], 0.4, 'triangle');
    snd.tone({ freq: 98, dur: 2.0, type: 'sine', gain: 0.09, delay: 0.3, vary: false });
  }
}

// ---------- 合成器原语（商业级最旧声部抢占复音池 MAX=32，豁免音乐/语音/生态总线，防百单位团战爆音与漏声） ----------
const MAX_SYNTH_SFX = 32;

function isSynthExemptBus(snd, out) {
  return !!out && (out === snd.musicBus || out === snd.arpOut || out === snd.voiceBus || out === snd.ambienceBus);
}

function claimSynthVoiceSlot(snd, ctx, node, gainNode, startAt, endAt, onRelease = null) {
  const pool = (snd._synthVoices ||= []);
  const now = ctx.currentTime || 0;
  for (let i = pool.length - 1; i >= 0; i--) {
    if (pool[i].endAt <= now) {
      const expired = pool.splice(i, 1)[0];
      expired.onRelease?.();
    }
  }
  while (pool.length >= MAX_SYNTH_SFX) {
    const oldest = pool.shift();
    try {
      oldest.gain?.gain?.setValueAtTime?.(0.0001, now);
      oldest.node?.stop?.(Math.max(now, oldest.startAt));
    } catch { /* already stopped */ }
    oldest.onRelease?.();
  }
  const entry = { node, gain: gainNode, startAt, endAt, onRelease };
  pool.push(entry);
  node.onended = () => {
    const idx = pool.indexOf(entry);
    if (idx >= 0) pool.splice(idx, 1);
    onRelease?.();
  };
}

export function tone(snd, { freq, dur, type = 'sine', gain = 0.1, slideTo = null, delay = 0, out = null, lp = null, vary = true }) {
  const ctx = snd.ctx;
  if (!ctx || (ctx.state && ctx.state !== 'running')) return false;
  const targetOut = out || snd.sfxBus;
  const exempt = isSynthExemptBus(snd, targetOut);
  const t0 = ctx.currentTime + Math.max(0, delay);
  const endAt = t0 + dur + 0.08;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  if (vary) freq *= 0.94 + Math.random() * 0.12;
  osc.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain * (vary ? 0.85 + Math.random() * 0.3 : 1), t0 + Math.min(0.012, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  let node = osc;
  let lpFilter = null;
  if (lp) {
    lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass'; lpFilter.frequency.value = lp;
    osc.connect(lpFilter); node = lpFilter;
  }
  targetOut?.retain?.();
  let released = false;
  const releaseVoice = () => {
    if (released) return;
    released = true;
    try { osc.disconnect?.(); } catch { /* ignore */ }
    try { lpFilter?.disconnect?.(); } catch { /* ignore */ }
    try { g.disconnect?.(); } catch { /* ignore */ }
    targetOut?.release?.();
  };
  if (!exempt) claimSynthVoiceSlot(snd, ctx, osc, g, t0, endAt, releaseVoice);
  else osc.onended = releaseVoice;
  node.connect(g).connect(targetOut);
  osc.start(t0); osc.stop(endAt);
  return true;
}

export function noise(snd, { dur, type = 'lowpass', freq = 800, freqEnd = null, gain = 0.15, delay = 0, out = null, pink = false }) {
  const ctx = snd.ctx;
  if (!ctx || (ctx.state && ctx.state !== 'running')) return false;
  const targetOut = out || snd.sfxBus;
  const exempt = isSynthExemptBus(snd, targetOut);
  const t0 = ctx.currentTime + Math.max(0, delay);
  const endAt = t0 + dur + 0.05;
  const src = ctx.createBufferSource();
  src.buffer = (pink && snd.pinkBuf) ? snd.pinkBuf : snd.noiseBuf;
  src.loop = true;
  src.playbackRate.value = 0.85 + Math.random() * 0.3;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(Math.max(20, freq * (0.9 + Math.random() * 0.2)), t0);
  if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  filter.Q.value = type === 'bandpass' ? 1.1 : 0.8;
  const g = ctx.createGain();
  targetOut?.retain?.();
  let released = false;
  const releaseVoice = () => {
    if (released) return;
    released = true;
    try { src.disconnect?.(); } catch { /* ignore */ }
    try { filter.disconnect?.(); } catch { /* ignore */ }
    try { g.disconnect?.(); } catch { /* ignore */ }
    targetOut?.release?.();
  };
  if (!exempt) claimSynthVoiceSlot(snd, ctx, src, g, t0, endAt, releaseVoice);
  else src.onended = releaseVoice;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain * (0.85 + Math.random() * 0.3), t0 + dur * 0.12);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  src.connect(filter).connect(g).connect(targetOut);
  src.start(t0); src.stop(endAt);
  return true;
}

export function thump(snd, f0, dur, vol, out, delay = 0) {
  snd.tone({ freq: f0, dur, type: 'sine', gain: vol, slideTo: Math.max(20, f0 * 0.35), delay, out });
}
export function whoosh(snd, dur, f0, f1, vol, out, delay = 0) {
  snd.noise({ dur, type: 'bandpass', freq: f0, freqEnd: f1, gain: vol, delay, out });
}
export function zap(snd, f0, f1, dur, vol, out) {
  snd.tone({ freq: f0, dur, type: 'sawtooth', gain: vol, slideTo: f1, out, lp: 3200 });
}

// ---------- 三通道实时环境声景底噪（风场 + 动态雨幕 + 瀑布/河道水声） ----------
export function startAmbience(snd) {
  const ctx = snd.ctx;
  const loopBed = (buf, filterType, freq, q, initGain, rate = 1) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = initGain;
    src.connect(filter).connect(g).connect(snd.ambienceBus);
    src.start();
    return { src, filter, gain: g };
  };

  const wind = loopBed(snd.pinkBuf, 'lowpass', 320, 0.55, 0.036, 0.92);
  // 轻柔风力呼吸 LFO
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.085;
  const lfoG = ctx.createGain();
  lfoG.gain.value = 0.012;
  lfo.connect(lfoG).connect(wind.gain.gain);
  lfo.start();

  const rainBody = loopBed(snd.pinkBuf, 'bandpass', 1120, 0.7, 0.0001, 1.08);
  const rainDrop = loopBed(snd.noiseBuf, 'highpass', 2750, 0.5, 0.0001, 1.0);
  const waterBody = loopBed(snd.pinkBuf, 'bandpass', 540, 0.65, 0.0001, 0.96);
  const waterFoam = loopBed(snd.noiseBuf, 'highpass', 2250, 0.55, 0.0001, 1.04);

  snd.ambience = {
    windFilter: wind.filter,
    windGain: wind.gain,
    rainBodyGain: rainBody.gain,
    rainDropGain: rainDrop.gain,
    waterBodyGain: waterBody.gain,
    waterFoamGain: waterFoam.gain,
    sources: [wind.src, lfo, rainBody.src, rainDrop.src, waterBody.src, waterFoam.src],
    nodes: [
      wind.filter, wind.gain, lfoG,
      rainBody.filter, rainBody.gain,
      rainDrop.filter, rainDrop.gain,
      waterBody.filter, waterBody.gain,
      waterFoam.filter, waterFoam.gain,
    ],
  };
}

// ---------- 自适应场景染色配乐 v3：8 小节乐段编曲 ----------
export function scheduleMusic(snd) {
  const ctx = snd.ctx;
  if (!ctx) return;
  if (ctx.state && ctx.state !== 'running') {
    snd.nextStepT = ctx.currentTime;
    return;
  }
  if (snd.settings.muted || snd.settings.music <= 0) {
    snd.nextStepT = ctx.currentTime;
    return;
  }
  const spb = 60 / snd.bpm / 4;
  const ahead = ctx.currentTime + 0.3;
  if (snd.nextStepT < ctx.currentTime - 0.5) snd.nextStepT = ctx.currentTime;
  while (snd.nextStepT < ahead) {
    snd.step16(snd.step, snd.nextStepT);
    snd.nextStepT += spb;
    snd.step++;
  }
}

export const MELODY = [
  0, -1, -1, 2, 3, -1, 2, -1, 0, -1, -1, -1, -1, -1, 4, -1,
  3, -1, -1, 2, 3, -1, 5, -1, 4, -1, 3, -1, 2, -1, -1, -1,
  0, -1, -1, 2, 3, -1, 2, -1, 5, -1, -1, 4, 3, -1, 2, -1,
  1, -1, 2, -1, 3, -1, -1, -1, 2, -1, 1, -1, 0, -1, -1, -1,
];

export function step16(snd, i, t) {
  const ctx = snd.ctx;
  const theme = MUSIC_THEMES[snd.musicTheme] || MUSIC_THEMES.allied;
  const isSoviet = theme.id === 'soviet';
  const isBoss = theme.id === 'boss';
  // Boss 曲默认带中等基础张力，确保决战时刻永不冷场
  const heat = isBoss ? Math.max(0.42, snd.heat) : snd.heat;
  const bar = Math.floor(i / 16);
  const barInPhrase = bar % 8;
  const s = i % 16;
  const roots = theme.roots;
  const third = theme.minorBars[bar % 4] ? Math.pow(2, 3 / 12) : Math.pow(2, 4 / 12);
  const lift = heat > 0.78 && barInPhrase >= 6 ? 1.189 : 1;
  const root = roots[bar % 4] * lift;
  const delay = t - ctx.currentTime;
  const spb16 = (60 / snd.bpm / 4);
  const t1 = 0.22, t2 = 0.5, t3 = 0.78;

  // 场景滤色：夜战/火山峡谷偏暗深沉，破晓/草原更明亮开阔
  const darkMood = snd.sceneState.tod === 'night' || snd.sceneState.mapType === 'maze';
  const brightMood = snd.sceneState.tod === 'dawn' || snd.sceneState.mapType === 'plains';
  const moodMul = darkMood ? 0.78 : brightMood ? 1.14 : 1.0;

  // 1) 和声弦垫 / 红军低音铜管齐奏 / Boss 宏大管弦重击（平静期保持柔和铺底，告别单鼓节拍器）
  if (s === 0) {
    const open = barInPhrase >= 4;
    const voicing = open
      ? [[2, 0], [2 * third, 6], [3, -6], [4, 5]]
      : [[2, 0], [2 * third, 7], [2.996, -6], [4, 5]];
    const ambientPad = heat <= 0.08;
    for (const [mul, det] of (ambientPad ? voicing.slice(0, 3) : voicing)) {
      const osc = ctx.createOscillator();
      osc.type = ambientPad ? 'triangle' : 'sawtooth';
      osc.frequency.value = root * mul;
      osc.detune.value = det;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = ((ambientPad ? 290 : isSoviet ? 340 : 420) + heat * (isBoss ? 1050 : 900) + (open ? 200 : 0)) * moodMul;
      const g = ctx.createGain();
      const g0 = ambientPad ? 0.011 : ((isBoss ? 0.018 : 0.014) + heat * 0.03);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(g0, t + (isBoss ? 0.16 : 0.45));
      g.gain.setValueAtTime(g0, t + spb16 * 14);
      g.gain.linearRampToValueAtTime(0, t + spb16 * 16);
      osc.connect(f).connect(g).connect(snd.musicBus);
      osc.onended = () => {
        try { osc.disconnect?.(); } catch {}
        try { f.disconnect?.(); } catch {}
        try { g.disconnect?.(); } catch {}
      };
      osc.start(t); osc.stop(t + spb16 * 16 + 0.05);
    }
    if (isBoss && bar % 2 === 0) {
      // Boss 主题：电影级低频铜管脉冲 (BRAAAM)
      snd.tone({ freq: root * 2, slideTo: root * 1.96, dur: spb16 * 4.5, type: 'sawtooth', gain: 0.075, delay, out: snd.musicBus, lp: 580, vary: false });
    }
  }

  // 2) 贝斯驱动线（平静期保留低沉半音拍托底，交火时按阵营风格切换工业铁蹄/电子律动）
  const bassHit = heat <= 0.10 ? (s === 0 || s === 8)
    : isBoss ? (s % 2 === 0 || (heat > 0.65 && s % 4 === 3))
    : isSoviet ? (s === 0 || s === 2 || s === 3 || s === 6 || s === 8 || s === 10 || s === 12 || s === 14)
    : (s % 2 === 0);
  if (bassHit) {
    const duck = (s === 0 || s === 8) ? (isSoviet ? 1.15 : 0.65) : 1;
    const bassMul = isSoviet && (s === 3 || s === 14) ? Math.pow(2, 1 / 12) : 1; // 弗里吉亚小二度重音
    const calmMul = heat <= 0.10 ? 0.55 : 1;
    snd.tone({
      freq: root * 2 * bassMul, dur: spb16 * (heat <= 0.10 ? 1.6 : isSoviet ? 0.72 : 0.85), type: heat <= 0.10 ? 'triangle' : 'sawtooth',
      gain: (0.055 + heat * 0.072) * duck * calmMul,
      delay, out: snd.musicBus, lp: (theme.bassLp + heat * 860) * moodMul, vary: false,
    });
  }

  // 3) V54 真实工作室采样鼓组（工业重底鼓 + 响弦军鼓 + 干脆踩镲 + 高潮吊镲 + 史诗战鼓；冷启动/无头自动降级）
  if (heat <= t1 && (s === 0 || s === 8)) {
    if (!snd.playSample('drum_tom', { out: snd.musicBus, gain: 0.16, rate: isSoviet ? 0.86 : 0.96, delay })) {
      snd.tone({ freq: isSoviet ? 58 : 68, dur: 0.3, type: 'sine', gain: 0.09, slideTo: 36, delay, out: snd.musicBus, vary: false });
    }
  }
  const kickHit = isSoviet ? (s % 4 === 0 || (heat > 0.6 && s === 14))
    : isBoss ? (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || (heat > 0.7 && s === 14))
    : (s === 0 || s === 8 || (heat > 0.45 && s === 11) || (heat > t3 && s === 4));
  if (heat > t1 && kickHit) {
    const kGain = 0.24 + heat * 0.16;
    if (!snd.playSample('drum_kick', { out: snd.musicBus, gain: kGain, rate: isSoviet ? 0.92 : 1.0, delay })) {
      snd.tone({ freq: isSoviet ? 720 : 950, dur: 0.014, type: 'sine', gain: 0.06, delay, out: snd.musicBus, vary: false });
      snd.tone({ freq: isSoviet ? 122 : 135, dur: 0.17, type: 'sine', gain: 0.17 + heat * 0.1, slideTo: 34, delay, out: snd.musicBus, vary: false });
    }
  }
  const snareThresh = isSoviet ? 0.28 : 0.55;
  if (heat > snareThresh && (s === 4 || s === 12)) {
    const sGain = 0.18 + heat * 0.11;
    if (!snd.playSample('drum_snare', { out: snd.musicBus, gain: sGain, rate: isSoviet ? 0.94 : 1.04, delay })) {
      snd.noise({ dur: 0.055, type: 'highpass', freq: isSoviet ? 2600 : 3500, gain: 0.075, delay, out: snd.musicBus });
      snd.noise({ dur: 0.14, type: 'bandpass', freq: isSoviet ? 1250 : 1800, gain: 0.10 + heat * 0.05, delay, out: snd.musicBus });
    }
  }
  if (heat > 0.52 && barInPhrase === 7 && s >= 12) {
    const k = (s - 12) / 4;
    if (!snd.playSample('drum_snare', { out: snd.musicBus, gain: 0.10 + k * 0.14, rate: 1.08 + k * 0.08, delay })) {
      snd.noise({ dur: 0.04, type: 'bandpass', freq: 1800, gain: 0.05 + k * 0.09, delay, out: snd.musicBus });
    }
  }
  if (heat > t2 && s === 0 && barInPhrase === 0) {
    if (!snd.playSample('drum_crash', { out: snd.musicBus, gain: 0.20, delay })) {
      snd.noise({ dur: 0.8, type: 'highpass', freq: 6000, gain: 0.05, delay, out: snd.musicBus });
    }
  }
  // 温和反拍踩镲律动（去掉高频急促十六分音符“咔咔咔”敲击感）
  if (heat > 0.36 && s % 4 === 2) {
    if (!snd.playSample('drum_hat', { out: snd.musicBus, gain: 0.08 + heat * 0.045, lp: 5200, delay })) {
      snd.noise({ dur: 0.038, type: 'bandpass', freq: 5400, gain: 0.018 + heat * 0.02, delay, out: snd.musicBus });
    }
  }

  // 4) 温暖模拟滤波战术琶音与主旋律（去掉尖刺 8-bit 方波蜂鸣感！）
  if (heat > t1) {
    const chord = [root * 4, root * 4 * third, root * 6, root * 8];
    const pat = isBoss ? [0, 1, 2, 3, 2, 1, 3, 2, 0, 1, 3, 2, 1, 2, 3, 1]
      : isSoviet ? [0, 0, 2, 1, 0, 2, 3, 2, 0, 0, 1, 2, 3, 2, 1, 0]
      : [0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 1, 2, 3];
    const f = chord[pat[s]] * (heat > t3 ? 2 : 1);
    snd.tone({
      freq: f, dur: spb16 * 0.58, type: isSoviet ? 'sawtooth' : 'triangle', gain: 0.018 + heat * 0.028,
      delay, out: snd.arpOut ?? (snd.arpOut = snd.makeArpBus()), lp: (isSoviet ? 1450 : 1950) * moodMul, vary: false,
    });
  }
  if (heat > (isBoss ? 0.38 : t2)) {
    const step = theme.melody[(bar % 4) * 16 + s];
    if (step >= 0) {
      const melOct = barInPhrase >= 4 ? (isSoviet ? 8 : 12) : (isSoviet ? 4 : 8);
      const freq = root * melOct * Math.pow(2, step / 12);
      snd.tone({
        freq, dur: spb16 * (isBoss ? 1.25 : 1.5), type: theme.leadType,
        gain: (isBoss ? 0.055 : 0.05) + Math.max(0, heat - 0.4) * 0.075,
        delay, out: snd.arpOut ?? (snd.arpOut = snd.makeArpBus()), lp: (isSoviet ? 2400 : 3400) * moodMul, vary: false,
      });
    }
  }

  // 5) 高烈度战场铜管重击与密集节奏推动（heat > 0.56：激发团战决胜肾上腺素）
  if (heat > 0.56 && barInPhrase % 2 === 1 && (s === 0 || s === 6 || s === 12)) {
    const stabGain = (0.024 + (heat - 0.56) * 0.06) * (isBoss ? 1.25 : 1.0);
    for (const [mul, det] of [[4, -5], [6, 5]]) {
      snd.tone({
        freq: root * mul * Math.pow(2, det / 1200),
        dur: spb16 * 1.4,
        type: 'sawtooth',
        gain: stabGain,
        delay,
        out: snd.musicBus,
        lp: (isSoviet ? 1350 : 1750) * moodMul,
        vary: false,
      });
    }
  }
}

export function makeArpBus(snd) {
  const g = snd.ctx.createGain();
  g.gain.value = 0.8;
  g.connect(snd.musicBus);
  g.connect(snd.delay);
  return g;
}
