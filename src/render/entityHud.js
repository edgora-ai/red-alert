// V51 模块化 3D 实体头顶战术 HUD（从 renderer.js 抽离）
// 涵盖：商业级延迟掉血芯片血条、泰坦能量护盾条、老兵星级徽章与精英金环、
// V48 3D 头顶状态微章（☠P2 / 🔥×N / ▼压制 / ★T2）、重甲破甲熔甲火星与 Boss 二阶段猩红过载环。

import * as THREE from '../../vendor/three.module.min.js';
import { UNITS, BUILDINGS, UPGRADES, ECON, TICK_RATE, buildTicks } from '../config.js';
import { getLang } from '../i18n/i18n.js';
import { SIDE_COLORS } from './models.js';
import { getEliteHaloTexture } from './weaponVfx.js';
import { syncRiftBar } from './riftScene.js';
import { unitInCraterCover } from '../sim/terrainOps.js';
import { cargoUsed } from '../sim/garrison.js';
import { hasFullVision } from '../sim/visibility.js';

const _sharedChevTex = new Map();
function getSharedChevTexture(lvl) {
  const key = Math.min(3, Math.max(1, lvl | 0));
  if (_sharedChevTex.has(key)) return _sharedChevTex.get(key);
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 96; cv.height = 48;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, 96, 48);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // High-contrast floating golden chevrons on pure transparent canvas (zero dark box behind insignia)
  const spacing = key === 1 ? 0 : key === 2 ? 26 : 22;
  const startX = 48 - ((key - 1) * spacing) * 0.5;
  const halfW = key === 1 ? 13 : 10.5;
  const tipY = key >= 2 ? 11 : 13;
  const baseY = key >= 2 ? 33 : 35;
  for (let i = 0; i < key; i++) {
    const cx = startX + i * spacing;
    // Crisp dark halo stroke for readability on snow/sand/grass without any black rectangle
    c.beginPath();
    c.moveTo(cx - halfW, baseY);
    c.lineTo(cx, tipY);
    c.lineTo(cx + halfW, baseY);
    c.strokeStyle = 'rgba(8,14,22,0.92)';
    c.lineWidth = 10;
    c.stroke();
    // Radiant gold chevron body
    c.strokeStyle = key >= 2 ? '#ffe052' : '#ffcb3d';
    c.lineWidth = 5.5;
    c.stroke();
    // Inner specular highlight
    c.strokeStyle = '#fff9cc';
    c.lineWidth = 2;
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.userData.shared = true;
  _sharedChevTex.set(key, tex);
  return tex;
}

// V85+V139 3D 生产建筑头顶实时产线进度计算（己方/友军/全图观战与回放可见，支持 [V] 分阵营视野过滤，零 DOM 依赖）
export function computeBuildingProdHud(world, e) {
  if (!world || !e || e.dead || e.kind !== 'building' || !e.queue?.length) return null;
  const isObs = !!(world.spectating || world.replaying);
  const povSide = isObs && world.observerVision && world.sides?.[world.observerVision]
    ? world.observerVision
    : world.localSide;
  if (!hasFullVision(world) && !world.allied(povSide, e.side)) return null;
  const item = e.queue[0];
  const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
  if (!def) return null;
  const total = Math.max(1, buildTicks(def));
  const ready = e.type === 'yard' && world.sides?.[e.side]?.placing === item && (e.progress || 0) >= total;
  const pct = ready ? 100 : Math.max(0, Math.min(99, Math.round(((e.progress || 0) * 100) / total)));
  return {
    item,
    pct,
    ready,
    lowPower: !!world.power?.[e.side]?.low,
    paused: !!(e.poweredOff || e.prodPaused),
    onHold: !!e.prodPaused,
    count: e.queue.length,
    loop: !!e.repeatLoop,
  };
}

// V135 3D 矿车货舱载矿比例（仅对己方/友军/观战回放可见，绝不泄露敌军采矿进度，纯函数零 DOM 依赖）
export function computeHarvesterCargoFrac(world, e) {
  if (!e || e.dead || e.kind !== 'unit' || e.type !== 'harvester') return null;
  if (world && !hasFullVision(world) && !world.allied(world.localSide, e.side)) return null;
  const cap = Math.max(1, ECON.loadAmount || 700);
  return Math.max(0, Math.min(1, (e.load || 0) / cap));
}

// V151 3D 两栖气垫登陆艇载员比例（严守战争迷雾：仅己方/友军/观战回放可见，纯函数零 DOM 依赖）
export function computeTransportCargoFrac(world, e) {
  if (!e || e.dead || e.kind !== 'unit') return null;
  const cap = UNITS[e.type]?.transportCap || 0;
  if (cap <= 0) return null;
  if (world && !hasFullVision(world) && !world.allied(world.localSide, e.side)) return null;
  return Math.max(0, Math.min(1, cargoUsed(e) / cap));
}

// V135+V151+V167 3D 实体头顶状态微章计算（覆盖 ⚡EMP 瘫痪 / 🛡铁幕 / Boss P2 / 超频 / 断电⚡OFF / 暂挂⏸HOLD / 堡垒驻军🏰 / 气垫艇载员🚤 / 停火 / 废料 / 破甲 / 压制 / 掩体 / 跨幕老兵 / 悬赏，纯函数零 DOM 依赖）
export function computeEntityStatusChips(world, e, en = false) {
  if (!e || e.dead) return [];
  const chips = [];
  const stunSec = (e.stun || 0) > 0 ? Math.ceil(e.stun / TICK_RATE) : 0;
  if (e.kind === 'building') {
    if (stunSec > 0) {
      chips.push({ text: en ? `⚡EMP ${stunSec}s` : `⚡瘫痪 ${stunSec}s`, bg: 'rgba(12,38,84,0.94)', bd: '#68c8ff', fg: '#dcf6ff' });
    }
    if ((e.overcharged || 0) > 0) {
      chips.push({ text: en ? '⚡BOOST' : '⚡超频', bg: 'rgba(12,56,82,0.92)', bd: '#57ecff', fg: '#d6fcff' });
    }
    if (e.poweredOff && (!world || hasFullVision(world) || world.allied(world.localSide, e.side))) {
      chips.push({ text: en ? '⚡OFF' : '⚡断电', bg: 'rgba(72,42,8,0.92)', bd: '#ffbe4d', fg: '#ffe696' });
    } else if (e.prodPaused && (!world || hasFullVision(world) || world.allied(world.localSide, e.side))) {
      chips.push({ text: en ? '⏸HOLD' : '⏸暂挂', bg: 'rgba(66,44,10,0.92)', bd: '#ffd166', fg: '#fff1b0' });
    }
    if (e.type === 'bunker_civ' && (e.garrison?.length || 0) > 0) {
      const cap = BUILDINGS.bunker_civ?.garrisonCap || 4;
      const hostile = !!(world && !hasFullVision(world) && world.hostile(world.localSide, e.side));
      chips.push(hostile
        ? { text: `🏰 ${e.garrison.length}/${cap}`, bg: 'rgba(116,22,22,0.92)', bd: '#ff6e5a', fg: '#ffe0d4' }
        : { text: `🏰 ${e.garrison.length}/${cap}`, bg: 'rgba(12,56,48,0.92)', bd: '#57f2c4', fg: '#d6fff2' });
    }
    return chips;
  }
  if (e.kind !== 'unit') return chips;
  const ironSec = (e.ironCurtain || 0) > 0 ? Math.ceil(e.ironCurtain / TICK_RATE) : 0;
  const inCover = world ? unitInCraterCover(world, e) : false;
  const isPhase2 = (e.bossPhase || 0) >= 2;
  const shredN = e.shred || 0;
  const isSup = (e.suppressed || 0) > 0;
  const carryTour = e.carriedVeteran ? (e.missionsServed || 2) : 0;
  const scrapLv = e.scrapLevel || 0;
  const wanted = !!(world && world.hostile(world.localSide, e.side) && ((e.level || 0) >= 2 || e.isBoss));
  const holdFire = !!(e.holdFire && (!world || hasFullVision(world) || world.allied(world.localSide, e.side)));
  const allyVis = !world || hasFullVision(world) || world.allied(world.localSide, e.side);
  const ambushReady = allyVis && (e.ambushBoost || 0) > 0;
  const docOverclock = allyVis && !ambushReady && (e.overclock || 0) > 0 && ((world?.doctrineActive?.[e.side] || 0) > 0);
  const transCap = UNITS[e.type]?.transportCap || 0;
  const transUsed = (transCap > 0 && (e.cargo?.length || 0) > 0 && allyVis)
    ? cargoUsed(e)
    : 0;
  if (stunSec > 0) chips.push({ text: en ? `⚡EMP ${stunSec}s` : `⚡瘫痪 ${stunSec}s`, bg: 'rgba(12,38,84,0.94)', bd: '#68c8ff', fg: '#dcf6ff' });
  if (ironSec > 0) chips.push({ text: en ? `🛡IRON ${ironSec}s` : `🛡铁幕 ${ironSec}s`, bg: 'rgba(78,16,38,0.94)', bd: '#ff6e9c', fg: '#ffe0ec' });
  if (ambushReady) chips.push({ text: en ? '⚡AMBUSH' : '⚡突袭', bg: 'rgba(54,20,86,0.92)', bd: '#c496ff', fg: '#f0e0ff' });
  if (docOverclock) chips.push({ text: en ? '⚡OVER' : '⚡超频', bg: 'rgba(12,56,82,0.92)', bd: '#6df6ff', fg: '#dcfcff' });
  if (isPhase2) chips.push({ text: '☠ P2', bg: 'rgba(130,18,22,0.92)', bd: '#ff5244', fg: '#ffe38c' });
  if (transUsed > 0) chips.push({ text: `🚤 ${transUsed}/${transCap}`, bg: 'rgba(10,48,74,0.92)', bd: '#58e2ff', fg: '#d8f9ff' });
  if (holdFire) chips.push({ text: en ? '🔇HOLD' : '🔇停火', bg: 'rgba(38,24,62,0.92)', bd: '#b89cff', fg: '#ebe0ff' });
  if (scrapLv > 0) chips.push({ text: `⚙×${scrapLv}`, bg: 'rgba(68,46,12,0.92)', bd: '#ffcb52', fg: '#fff1b8' });
  if (shredN > 0) chips.push({ text: `🔥×${shredN}`, bg: shredN >= 3 ? 'rgba(124,26,10,0.92)' : 'rgba(84,38,10,0.90)', bd: shredN >= 3 ? '#ff5228' : '#ffaa38', fg: '#ffe694' });
  if (isSup) chips.push({ text: en ? '▼PIN' : '▼压制', bg: 'rgba(66,46,10,0.92)', bd: '#ffd166', fg: '#fff0a8' });
  if (inCover) chips.push({ text: en ? '🛡CVR' : '🛡掩体', bg: 'rgba(10,54,32,0.92)', bd: '#5effb8', fg: '#d4ffea' });
  if (carryTour > 0) chips.push({ text: `★T${carryTour}`, bg: 'rgba(18,40,56,0.92)', bd: '#ffd866', fg: '#ffe892' });
  if (wanted && !isPhase2) chips.push({ text: en ? '💰ACE' : '💰悬赏', bg: 'rgba(92,48,10,0.92)', bd: '#ffd866', fg: '#fff0a8' });
  return chips;
}

export function syncEntityHud(renderer, rec, e, w, sel, dt, groundY, ud) {
  const hasShield = (e.maxShield || 0) > 0;
  const oreFrac = computeHarvesterCargoFrac(w, e);
  const transFrac = oreFrac === null ? computeTransportCargoFrac(w, e) : null;
  const cargoFrac = oreFrac !== null ? oreFrac : transFrac;
  const isTransportBar = transFrac !== null;
  const hasCargoBar = cargoFrac !== null && !hasShield;
  const stunSec = (e.stun || 0) > 0 ? Math.ceil(e.stun / TICK_RATE) : 0;
  const ironSec = e.kind === 'unit' && (e.ironCurtain || 0) > 0 ? Math.ceil(e.ironCurtain / TICK_RATE) : 0;
  const inCover = unitInCraterCover(w, e);
  const holdFireChip = e.kind === 'unit' && !!e.holdFire && (hasFullVision(w) || w.allied(w.localSide, e.side));
  const hasTacticalStatus = e.kind === 'unit' && ((e.shred || 0) > 0 || (e.suppressed || 0) > 0 || (e.bossPhase || 0) >= 2 || inCover || holdFireChip || stunSec > 0 || ironSec > 0);
  const showShield = hasShield && ((e.shield || 0) < e.maxShield - 0.5 || sel || e.hp < e.maxHp - 0.5);
  const showCargo = hasCargoBar && (cargoFrac > 0.01 || sel);

  if (w.rift && e.kind === 'unit' && e.weapon) {
    const zoom = Math.min(1.8, Math.max(1, (renderer.viewCam?.dist ?? renderer.cam.dist) * 26 / renderer.vh));
    syncRiftBar(rec, e, sel, renderer.animTime, zoom, !w.observing && w.hostile(w.localSide, e.side));
  } else if (e.hp < e.maxHp - 0.5 || sel || showShield || showCargo || hasTacticalStatus) {
    const heavyBar = e.kind === 'building' || e.maxHp >= 550;
    const dualBar = hasShield || hasCargoBar;
    const useInstancedBar = !!renderer.healthBarBatch && !dualBar && !ud.airframe;
    if (useInstancedBar) {
      const hp = Math.max(0, e.hp / e.maxHp);
      if (rec.health !== undefined && hp < rec.health) {
        rec.chip = Math.max(rec.health, rec.shownChip ?? hp);
        rec.hitTime = renderer.animTime;
      }
      rec.health = hp;
      const elapsed = renderer.animTime - (rec.hitTime ?? -1);
      rec.shownChip = elapsed < 0.52 ? hp + Math.max(0, (rec.chip ?? hp) - hp) * Math.min(1, (0.52 - elapsed) / 0.38) : hp;
      const mobRead = (renderer._mobileOptimized || (renderer.vh > 0 && renderer.vh < 460))
        ? Math.min(1.85, Math.max(1.22, ((renderer.viewCam?.dist ?? renderer.cam?.dist ?? 28) * 0.044)))
        : 1;
      const barW = (e.kind === 'building' ? Math.min(2.4, Math.max(1.25, (e.w || 2) * 0.62)) : (heavyBar ? 1.24 : 0.96)) * (mobRead > 1 ? Math.min(1.32, 1 + (mobRead - 1) * 0.45) : 1);
      const barH = (e.kind === 'building' ? 0.17 : 0.135) * (mobRead > 1 ? Math.min(1.9, mobRead * 1.12) : 1);
      if (rec.bar && !rec.bar.isInstancedBar) {
        rec.group.remove(rec.bar);
        rec.bar.material?.dispose?.();
        rec.barTex?.dispose?.();
        rec.barCv = null;
        rec.barTex = null;
        rec.bar = null;
      }
      if (!rec.bar) {
        rec.bar = {
          isInstancedBar: true,
          visible: true,
          position: { x: 0, y: rec.topY + 0.32, z: 0 },
          scale: { x: barW, y: barH },
          hp,
          chip: rec.shownChip,
          colorHex: '#4da3ff',
          segs: heavyBar ? (e.kind === 'building' ? 5 : 4) : 1,
        };
      }
      rec.bar.visible = true;
      rec.bar.position.y = rec.topY + 0.32;
      rec.bar.scale.x = barW;
      rec.bar.scale.y = barH;
      rec.bar.hp = hp;
      rec.bar.chip = rec.shownChip;
      rec.bar.colorHex = hp > 0.32 ? SIDE_COLORS[rec.paint] : hp > 0.18 ? '#ffbe4d' : '#ff5a52';
      rec.bar.segs = heavyBar ? (e.kind === 'building' ? 5 : 4) : 1;
    } else if (typeof document !== 'undefined') {
      if (!rec.bar || rec.bar.isInstancedBar) {
        const cv = document.createElement('canvas');
        cv.width = heavyBar ? 96 : 64;
        cv.height = dualBar ? 18 : heavyBar ? 12 : 10;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
        if (ud.airframe) sp.scale.set(2.25, 0.21, 1);
        else if (e.kind === 'building') sp.scale.set(Math.min(2.4, Math.max(1.25, (e.w || 2) * 0.62)), 0.17, 1);
        else sp.scale.set(heavyBar ? 1.24 : 0.96, dualBar ? 0.23 : 0.135, 1);
        sp.renderOrder = 20;
        rec.bar = sp; rec.barCv = cv; rec.barTex = tex;
        rec.lastHp = rec.lastChip = rec.lastSh = rec.lastCargo = -1;
        rec.group.add(sp);
      }
      const hp = Math.max(0, e.hp / e.maxHp);
      const sh = hasShield ? Math.max(0, (e.shield || 0) / e.maxShield) : 0;
      if (rec.health !== undefined && hp < rec.health) {
        rec.chip = Math.max(rec.health, rec.shownChip ?? hp);
        rec.hitTime = renderer.animTime;
      }
      rec.health = hp;
      const elapsed = renderer.animTime - (rec.hitTime ?? -1);
      rec.shownChip = elapsed < 0.52 ? hp + Math.max(0, (rec.chip ?? hp) - hp) * Math.min(1, (0.52 - elapsed) / 0.38) : hp;
      const bw = rec.barCv.width - 4;
      const shH = hasShield ? 5 : 0;
      const cargoH = hasCargoBar ? 5 : 0;
      const hpTop = hasShield ? 8 : 2;
      const bh = rec.barCv.height - hpTop - (hasCargoBar ? cargoH + 3 : 2);
      const live = Math.ceil(bw * hp), chip = Math.ceil(bw * rec.shownChip);
      const shLive = Math.ceil(bw * sh), cargoLive = hasCargoBar ? Math.ceil(bw * cargoFrac) : 0;
      if (rec.lastHp !== live || rec.lastChip !== chip || rec.lastSh !== shLive || rec.lastCargo !== cargoLive) {
        rec.lastHp = live; rec.lastChip = chip; rec.lastSh = shLive; rec.lastCargo = cargoLive;
        const c = rec.barCv.getContext('2d');
        c.fillStyle = '#071019'; c.fillRect(0, 0, rec.barCv.width, rec.barCv.height);
        c.strokeStyle = 'rgba(180,210,235,0.38)'; c.lineWidth = 1;
        c.strokeRect(0.5, 0.5, rec.barCv.width - 1, rec.barCv.height - 1);
        if (hasShield) {
          c.fillStyle = '#092233'; c.fillRect(2, 2, bw, shH);
          c.fillStyle = '#57ecff'; c.fillRect(2, 2, shLive, shH);
          c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(2, 2, shLive, 1.5);
        }
        c.fillStyle = '#ffdf9a'; c.fillRect(2, hpTop, chip, bh);
        c.fillStyle = hp > 0.32 ? SIDE_COLORS[rec.paint] : hp > 0.18 ? '#ffbe4d' : '#ff5a52';
        c.fillRect(2, hpTop, live, bh);
        c.fillStyle = 'rgba(255,255,255,0.32)'; c.fillRect(2, hpTop, live, 1.5);
        if (heavyBar) {
          c.fillStyle = 'rgba(7,16,25,0.72)';
          const segs = e.kind === 'building' ? 5 : 4;
          for (let i = 1; i < segs; i++) c.fillRect(Math.round(2 + (bw * i) / segs), hpTop, 1.5, bh);
        }
        if (hasCargoBar) {
          const cargoTop = hpTop + bh + 1;
          c.fillStyle = isTransportBar ? '#091f2e' : '#241808';
          c.fillRect(2, cargoTop, bw, cargoH);
          if (cargoLive > 0) {
            c.fillStyle = isTransportBar
              ? (cargoFrac >= 0.99 ? '#9ef8ff' : '#4ce4ff')
              : (cargoFrac >= 0.85 ? '#ffe778' : '#ffbd3a');
            c.fillRect(2, cargoTop, cargoLive, cargoH);
            c.fillStyle = 'rgba(255,255,255,0.52)';
            c.fillRect(2, cargoTop, cargoLive, 1.5);
          }
        }
        rec.barTex.needsUpdate = true;
      }
      rec.bar.position.y = rec.topY + (ud.airframe ? 0.85 : dualBar ? 0.4 : 0.32);
      rec.bar.visible = true;
    }
  } else if (rec.bar) {
    rec.bar.visible = false;
    rec.health = 1;
  }

  // 老兵军衔标志（金袖标）+ 精英王牌旋转脚下金环
  const lvl = e.level || 0;
  if (lvl > 0 && e.kind === 'unit') {
    if (typeof document !== 'undefined') {
      if (rec.lastLevel !== lvl) {
        rec.lastLevel = lvl;
        const chevTex = getSharedChevTexture(lvl);
        if (!rec.chev && chevTex) {
          rec.chev = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
          rec.chev.scale.set(0.56, 0.28, 1);
          rec.chev.renderOrder = 21;
          rec.group.add(rec.chev);
        } else if (rec.chev && chevTex && rec.chev.material) {
          rec.chev.material.map = chevTex;
          rec.chev.material.needsUpdate = true;
        }
      }
      rec.chev.position.y = rec.topY + (ud.airframe ? 1.9 : w.rift ? 0.73 : 0.52);
      rec.chev.visible = true;
    }
    const hideFarVetHalo = (renderer.cam?.dist ?? 22) >= 34 && !sel && renderer.game?.hoverId !== e.id && !e.isBoss;
    if ((e.level >= 2 || ['titan', 'apoc', 'kirov', 'carrier'].includes(e.type)) && !hideFarVetHalo) {
      if (!rec.vetRing) {
        const haloTex = getEliteHaloTexture();
        const isAce = e.level >= 2;
        const sz = Math.max(1.35, rec.r * (isAce ? 2.45 : 2.15));
        const vr = new THREE.Mesh(
          haloTex ? new THREE.PlaneGeometry(sz, sz) : new THREE.RingGeometry(rec.r * 0.92, rec.r * 1.05, 32),
          new THREE.MeshBasicMaterial({
            ...(haloTex ? { map: haloTex } : {}),
            color: isAce ? 0xffdf6b : 0xffbe52, side: THREE.DoubleSide, transparent: true, opacity: isAce ? 0.72 : 0.48,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }),
        );
        vr.rotation.x = -Math.PI / 2;
        vr.renderOrder = 6;
        rec.vetRing = vr;
        renderer.scene.add(vr);
      }
      rec.vetRing.visible = true;
      rec.vetRing.position.set(e.x, groundY + 0.055, e.y);
      if (rec.visX !== undefined) { rec.vetRing.position.x = rec.visX; rec.vetRing.position.z = rec.visY; }
      rec.vetRing.rotation.z = -renderer.animTime * (e.level >= 2 ? 1.15 : 0.72);
      if (e.level >= 2 && dt > 0 && (rec.aceT = (rec.aceT ?? 0.2) - dt) <= 0) {
        rec.aceT = 0.26 + Math.random() * 0.24;
        const a = Math.random() * Math.PI * 2, rr = rec.r * 0.65;
        renderer.particles?.spawn?.({
          layer: 'spark', x: e.x + Math.cos(a) * rr, y: 0.25, z: e.y + Math.sin(a) * rr,
          vx: 0, vy: 0.95 + Math.random() * 0.65, vz: 0,
          life: 0.45, size: 0.13, sizeEnd: 0.02, col0: 0xffffff, col1: 0xffd24a, alpha: 0.92,
        });
      }
    } else if (rec.vetRing) {
      rec.vetRing.visible = false;
    }
  } else {
    if (rec.chev) rec.chev.visible = false;
    if (rec.vetRing) rec.vetRing.visible = false;
  }

  // V48+V52+V135+V151+V167 3D 头顶实时战术状态微章（EMP 瘫痪⚡ / 铁幕🛡 / Boss 二阶段 / 堡垒驻军🏰 / 气垫艇载员🚤 / 破甲 / 压制 / 跨幕老兵 / 废料改装 / 王牌悬赏 / 炮塔超频 / 建筑手动断电 ⚡OFF / 暂挂 ⏸HOLD）
  const bldPoweredOff = e.kind === 'building' && !!e.poweredOff && (hasFullVision(w) || w.allied(w.localSide, e.side));
  const bldOnHold = e.kind === 'building' && !!e.prodPaused && !e.poweredOff && (hasFullVision(w) || w.allied(w.localSide, e.side));
  const bunkerGarCount = e.kind === 'building' && e.type === 'bunker_civ' ? (e.garrison?.length || 0) : 0;
  const transUsedCount = isTransportBar && (e.cargo?.length || 0) > 0 ? cargoUsed(e) : 0;
  if (e.kind === 'unit' || (e.kind === 'building' && ((e.overcharged || 0) > 0 || bldPoweredOff || bldOnHold || bunkerGarCount > 0 || stunSec > 0))) {
    const isPhase2 = (e.bossPhase || 0) >= 2;
    const shredN = e.shred || 0;
    const isSup = (e.suppressed || 0) > 0;
    const carryTour = e.carriedVeteran ? (e.missionsServed || 2) : 0;
    const scrapLv = e.scrapLevel || 0;
    const overChg = e.kind === 'building' && (e.overcharged || 0) > 0;
    const wanted = e.kind === 'unit' && w.hostile(w.localSide, e.side) && ((e.level || 0) >= 2 || e.isBoss);
    const allyVis = hasFullVision(w) || w.allied(w.localSide, e.side);
    const ambushReady = e.kind === 'unit' && allyVis && (e.ambushBoost || 0) > 0;
    const docOverclock = e.kind === 'unit' && allyVis && !ambushReady && (e.overclock || 0) > 0 && ((w.doctrineActive?.[e.side] || 0) > 0);
    const maxBadgeChips = (sel || e.isBoss || e.kind === 'building') ? 3 : 2;
    const statusSig = (stunSec > 0 || ironSec > 0 || ambushReady || docOverclock || isPhase2 || shredN > 0 || isSup || inCover || carryTour > 0 || scrapLv > 0 || overChg || bldPoweredOff || bldOnHold || bunkerGarCount > 0 || transUsedCount > 0 || holdFireChip || wanted)
      ? `${maxBadgeChips}|${stunSec}|${ironSec}|${ambushReady ? 1 : 0}|${docOverclock ? 1 : 0}|${isPhase2 ? 1 : 0}|${shredN}|${isSup ? 1 : 0}|${inCover ? 1 : 0}|${carryTour}|${scrapLv}|${overChg ? 1 : 0}|${bldPoweredOff ? 1 : 0}|${bldOnHold ? 1 : 0}|${bunkerGarCount}:${e.side}|${transUsedCount}|${holdFireChip ? 1 : 0}|${wanted ? 1 : 0}|${getLang()}`
      : '';
    if (statusSig && typeof document !== 'undefined') {
      if (!rec.statusBadge) {
        // V201 + P0-A: 保留 512×34 高清固定画布杜绝 WebGL2 texStorage2D 残影，但收紧 3D 尺寸并上限 2–3 枚微章（+N 折叠），彻底告别 30v30 巨幅广告牌糊屏
        const STATUS_CV_W = 512;
        const cv = document.createElement('canvas');
        cv.width = STATUS_CV_W; cv.height = 34;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
        sp.scale.set(2.95, 0.255, 1);
        sp.renderOrder = 22;
        rec.statusBadge = sp;
        rec.statusCv = cv;
        rec.statusTex = tex;
        rec.group.add(sp);
      }
      if (rec.lastStatusSig !== statusSig) {
        rec.lastStatusSig = statusSig;
        const en = getLang() === 'en';
        const allChips = computeEntityStatusChips(w, e, en);
        const chips = allChips.length > maxBadgeChips
          ? [...allChips.slice(0, maxBadgeChips), { text: `+${allChips.length - maxBadgeChips}`, bg: 'rgba(14,24,36,0.90)', bd: '#89b4cf', fg: '#e2f4ff' }]
          : allChips;
        const cvW = rec.statusCv.width;
        const c = rec.statusCv.getContext('2d');
        c.setTransform?.(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, cvW, 34);
        c.font = '800 18px "PingFang SC", "SF Pro Display", system-ui, sans-serif';
        const widths = chips.map(ch => Math.max(44, Math.ceil(c.measureText?.(ch.text)?.width ?? ch.text.length * 10) + 14));
        const totalW = widths.reduce((s, v) => s + v, 0) + Math.max(0, chips.length - 1) * 5;
        const maxDrawW = cvW - 8;
        const needFit = totalW > maxDrawW && totalW > 0;
        if (needFit && c.save) {
          c.save();
          c.translate(cvW * 0.5, 0);
          c.scale(maxDrawW / totalW, 1);
          c.translate(-totalW * 0.5, 0);
        }
        let cx = needFit ? 0 : Math.max(4, (cvW - totalW) * 0.5);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        chips.forEach((ch, idx) => {
          const cw = widths[idx], chH = 26, cy = 4;
          c.fillStyle = ch.bg;
          c.beginPath();
          c.roundRect ? c.roundRect(cx, cy, cw, chH, 6) : c.rect(cx, cy, cw, chH);
          c.fill();
          c.lineWidth = 1.8;
          c.strokeStyle = ch.bd;
          c.stroke();
          c.fillStyle = ch.fg;
          c.fillText(ch.text, cx + cw * 0.5, cy + chH * 0.5 + 0.5);
          cx += cw + 5;
        });
        if (needFit && c.restore) c.restore();
        rec.statusTex.needsUpdate = true;
      }
      rec.statusBadge.position.y = rec.topY + (ud.airframe ? 1.55 : (hasShield || hasCargoBar) ? 0.96 : 0.78);
      rec.statusBadge.visible = true;
    } else if (rec.statusBadge) {
      rec.statusBadge.visible = false;
    }

    // V209: 子阵营王牌协议激活态单位持续升腾共振能量粒子（贴合高地 groundY）
    if ((ambushReady || docOverclock) && dt > 0 && (rec.docAuraT = (rec.docAuraT ?? 0.2) - dt) <= 0) {
      rec.docAuraT = 0.28 + Math.random() * 0.20;
      const a = Math.random() * Math.PI * 2, rr = (rec.r || 0.5) * 0.65;
      const col = ambushReady ? 0xc496ff : 0x6df6ff;
      renderer.particles?.spawn?.({
        layer: 'spark', x: e.x + Math.cos(a) * rr, y: groundY + 0.28, z: e.y + Math.sin(a) * rr,
        vx: 0, vy: 1.15 + Math.random() * 0.65, vz: 0,
        life: 0.42, size: 0.14, sizeEnd: 0.02, col0: 0xffffff, col1: col, alpha: 0.90,
      });
    }

    // 重甲破甲 ≥ 2 层持续冒出熔甲橙红火星
    if (shredN >= 2 && dt > 0 && (rec.shredSparkT = (rec.shredSparkT ?? 0.14) - dt) <= 0) {
      rec.shredSparkT = shredN >= 3 ? 0.12 : 0.22;
      const a = Math.random() * Math.PI * 2, rr = rec.r * 0.45;
      renderer.particles?.spawn?.({
        layer: 'spark', x: e.x + Math.cos(a) * rr, y: groundY + 0.42, z: e.y + Math.sin(a) * rr,
        vx: (Math.random() - 0.5) * 0.9, vy: 1.2 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 0.9,
        life: 0.36, size: 0.13, sizeEnd: 0.02, col0: 0xffe488, col1: 0xff4c1a, alpha: 0.95,
      });
    }

    // Boss 二阶段猩红过载光环
    if (isPhase2) {
      if (!rec.bossRing) {
        const br = new THREE.Mesh(
          new THREE.RingGeometry(rec.r * 1.08, rec.r * 1.28, 36),
          new THREE.MeshBasicMaterial({
            color: 0xff4234, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }),
        );
        br.rotation.x = -Math.PI / 2;
        br.renderOrder = 7;
        rec.bossRing = br;
        renderer.scene.add(br);
      }
      const bp = 0.65 + 0.35 * Math.sin(renderer.animTime * 9.5);
      rec.bossRing.visible = true;
      rec.bossRing.position.set(rec.group.position.x, groundY + 0.068, rec.group.position.z);
      rec.bossRing.scale.setScalar(0.96 + 0.08 * bp);
      rec.bossRing.material.opacity = 0.52 + 0.36 * bp;
    } else if (rec.bossRing) {
      rec.bossRing.visible = false;
    }

    // V215: 敌方通缉王牌 / Boss 贴地绯金十字悬赏瞄准环（共享几何体零泄漏，一眼锁定 $500/$750 高价值悬赏目标）
    if (wanted && !isPhase2) {
      if (!rec.wantedRing) {
        if (!renderer._wantedGeos) {
          const ringGeo = new THREE.RingGeometry(0.96, 1.12, 32);
          ringGeo.userData.shared = true;
          const tickGeo = new THREE.PlaneGeometry(0.14, 0.36);
          tickGeo.userData.shared = true;
          renderer._wantedGeos = { ringGeo, tickGeo };
        }
        const { ringGeo, tickGeo } = renderer._wantedGeos;
        const wg = new THREE.Group();
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffb84d, transparent: true, opacity: 0.76, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 7;
        wg.add(ring);
        const tickMat = new THREE.MeshBasicMaterial({
          color: 0xff4e3a, transparent: true, opacity: 0.88, side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          const tick = new THREE.Mesh(tickGeo, tickMat);
          tick.rotation.x = -Math.PI / 2;
          tick.rotation.z = -a;
          tick.position.set(Math.cos(a) * 1.16, 0.008, Math.sin(a) * 1.16);
          tick.renderOrder = 8;
          wg.add(tick);
        }
        wg.userData = { ringMat, tickMat };
        rec.wantedRing = wg;
        renderer.scene.add(wg);
      }
      const wp = 0.5 + 0.5 * Math.sin(renderer.animTime * 6.8 + e.id);
      const wr = Math.max(0.75, (rec.r || 0.6) * 1.18) * (0.96 + 0.08 * wp);
      rec.wantedRing.visible = true;
      rec.wantedRing.position.set(rec.group.position.x, groundY + 0.072, rec.group.position.z);
      rec.wantedRing.rotation.y = renderer.animTime * 0.95;
      rec.wantedRing.scale.setScalar(wr);
      rec.wantedRing.userData.ringMat.opacity = 0.54 + 0.32 * wp;
      rec.wantedRing.userData.tickMat.opacity = 0.70 + 0.28 * wp;
    } else if (rec.wantedRing) {
      rec.wantedRing.visible = false;
    }
  } else {
    if (rec.statusBadge) rec.statusBadge.visible = false;
    if (rec.bossRing) rec.bossRing.visible = false;
    if (rec.wantedRing) rec.wantedRing.visible = false;
  }
}
