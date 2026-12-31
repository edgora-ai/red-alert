// Red Alert L4 Mobile & Android Touch RTS Controller
// Modular sibling extracted from `input.js` (strictly acyclic).
// Commercial phone-first gestures:
//   - Immediate 1-finger drag: smooth camera pan WITH exponential momentum/inertia glide on release
//   - Hold 220ms + drag: instant freehand marquee box-select with live unit-count bubble (#selboxCount)
//   - Hold 480ms without drag: Attack-Move / Force Context Command
//   - Quick tap: 1.85x wide-hitbox select / double-tap all same-type / instant attack / instant move
//   - Finger-offset building placement (+48px above finger so thumb never obscures green/red footprint)
//   - Additive multi-tap mode (`touchAddMode`): accumulate units across taps & boxes
//   - 2-finger pinch + drag + deadzoned twist: smooth zoom (10..78), pan & optional camera orbit

import { UNITS, BUILDINGS } from '../config.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { isHarvester, isRefinery, canOverchargeTarget, classifyUnitVoice } from '../data/entityTraits.js';
import { computeCameraPanWorldDelta } from '../engine/rtsSelectionInput.js';
import { triggerHaptic } from '../platform/runtime.js';
import { isEn } from '../i18n/i18n.js';

const BUILD_FINGER_OFFSET_PX = 48;

function showHoldRing(px, py, active) {
  if (typeof document === 'undefined') return;
  const ring = document.getElementById('touchHoldRing');
  if (!ring) return;
  if (!active) {
    ring.hidden = true;
    ring.classList.remove('armed');
    return;
  }
  ring.style.left = `${Math.round(px)}px`;
  ring.style.top = `${Math.round(py)}px`;
  ring.hidden = false;
  ring.classList.add('armed');
}

function updateSelboxCountPill(inp) {
  if (typeof document === 'undefined') return;
  const pill = document.getElementById('selboxCount');
  if (!pill) return;
  const box = inp?.game?.selectBox;
  if (!box || !inp?.world) {
    pill.hidden = true;
    return;
  }
  const bx0 = Math.min(box.x0, box.x1), bx1 = Math.max(box.x0, box.x1);
  const by0 = Math.min(box.y0, box.y1), by1 = Math.max(box.y0, box.y1);
  const pad = 8;
  const me = inp.world.localSide;
  const probe = inp.projectEntityToScreen({ x: inp.cam?.x ?? 0, y: inp.cam?.y ?? 0, kind: 'unit', type: 'rifle' });
  let inBox;
  if (probe) {
    inBox = e => {
      const p = inp.projectEntityToScreen(e);
      return !!(p && p.visible && p.x >= bx0 - pad && p.x <= bx1 + pad && p.y >= by0 - pad && p.y <= by1 + pad);
    };
  } else {
    const c00 = inp.s2t(bx0, by0), c10 = inp.s2t(bx1, by0), c01 = inp.s2t(bx0, by1), c11 = inp.s2t(bx1, by1);
    const x0 = Math.min(c00.x, c10.x, c01.x, c11.x), x1 = Math.max(c00.x, c10.x, c01.x, c11.x);
    const y0 = Math.min(c00.y, c10.y, c01.y, c11.y), y1 = Math.max(c00.y, c10.y, c01.y, c11.y);
    inBox = e => e.x >= x0 && e.x <= x1 && e.y >= y0 && e.y <= y1;
  }
  let units = inp.world.unitsOf(me).filter(inBox);
  const combat = units.filter(u => u.weapon);
  if (combat.length && combat.length < units.length) units = combat;
  let n = units.length;
  if (!n) n = inp.world.buildingsOf(me).filter(b => b.weapon && inBox(b)).length;
  pill.textContent = isEn() ? (n ? `${n} units` : 'Drag over units') : (n ? `已框选 ${n} 支` : '拖动框选部队');
  pill.classList.toggle('has-units', n > 0);
  pill.style.left = `${Math.round((bx0 + bx1) * 0.5)}px`;
  pill.style.top = `${Math.max(6, Math.round(by0 - 26))}px`;
  pill.hidden = false;
}

function spawnTouchRipple(px, py, tone = 'move') {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('touchRipple');
  if (!el) return;
  el.style.left = `${Math.round(px)}px`;
  el.style.top = `${Math.round(py)}px`;
  el.className = `touch-ripple tone-${tone}`;
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add('play');
  clearTimeout(el._hideT);
  el._hideT = setTimeout(() => { el.hidden = true; el.classList.remove('play'); }, 380);
}

function offsetPlacementFinger(inp, finger) {
  return {
    clientX: finger.clientX,
    clientY: finger.clientY - BUILD_FINGER_OFFSET_PX,
    target: inp.cv,
  };
}

export function cancelTouch(inp) {
  clearTimeout(inp.holdBoxTimer);
  clearTimeout(inp.longTimer);
  inp.holdBoxTimer = null;
  inp.longTimer = null;
  inp._touchInertia = null;
  showHoldRing(0, 0, false);
  inp.touchTap = inp.dragStart = inp.pinch = inp.touchPan = null;
  inp.game.selectBox = inp.game.mouseTile = null;
  inp.mouse.inside = false;
  if (inp.selboxEl) inp.selboxEl.style.display = 'none';
  updateSelboxCountPill(inp);
  if (inp.game.blinkTarget) inp.setBlink(false);
  if (inp.game.novaTarget) inp.setNova(false);
  if (inp.game.powerTarget) inp.setPowerTarget(null);
}

export function pinchPoints(inp, [a, b]) {
  const rect = inp.cv.getBoundingClientRect();
  return {
    x: (a.clientX + b.clientX) / 2 - rect.left,
    y: (a.clientY + b.clientY) / 2 - rect.top,
    d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    angle: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX),
  };
}

function hasFriendlyInteract(units, target) {
  if (!units.length || !target) return false;
  if (target.kind === 'building') {
    if ((BUILDINGS[target.type]?.garrisonCap || 0) > 0 && units.some(u => canUnitGarrison(u, target))) return true;
    if (isRefinery(target) && !target.poweredOff && units.some(u => isHarvester(u) && (u.load || 0) > 0)) return true;
    if (BUILDINGS[target.type]?.repair && !target.poweredOff && units.some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly && u.hp < u.maxHp - 0.5)) return true;
    if (BUILDINGS[target.type]?.fieldHospital && units.some(u => UNITS[u.type]?.inf && u.hp < u.maxHp - 0.5)) return true;
    if (target.hp < target.maxHp - 0.5 && units.some(u => UNITS[u.type]?.capture)) return true;
    if (units.some(u => canOverchargeTarget(u, target))) return true;
    return false;
  }
  if (target.kind === 'unit') {
    if ((UNITS[target.type]?.transportCap || 0) > 0 && units.some(u => canUnitEmbark(u, target))) return true;
    if (!UNITS[target.type]?.inf && !UNITS[target.type]?.fly && target.hp < target.maxHp - 0.5 && units.some(u => UNITS[u.type]?.capture && u.id !== target.id)) return true;
  }
  return false;
}

function handleSmartTouchTap(inp, px, py) {
  const w = inp.world, me = w.localSide;
  const t = inp.s2t(px, py);
  const picked = inp.pickAt(t.x, t.y, 1.85);
  const selUnits = inp.selectedUnits();
  const selBlds = inp.selectedBuildings();
  const hasSel = selUnits.length > 0 || selBlds.length > 0;

  if (picked && !w.allied(me, picked.side)) {
    if (hasSel) {
      inp.rightCommand(picked.x, picked.y, false);
      spawnTouchRipple(px, py, 'attack');
      triggerHaptic('command');
    }
    return;
  }
  if (picked && picked.side === me) {
    if (!inp.touchAddMode && hasFriendlyInteract(selUnits, picked)) {
      inp.rightCommand(picked.x, picked.y, false);
      spawnTouchRipple(px, py, 'special');
      triggerHaptic('command');
      return;
    }
    if (inp.touchAddMode) {
      if (inp.game.selection.has(picked.id)) inp.game.selection.delete(picked.id);
      else inp.game.selection.add(picked.id);
    } else {
      inp.game.selection.clear();
      inp.game.selection.add(picked.id);
    }
    inp.clearTabPool();
    inp.game.userPlay = true;
    spawnTouchRipple(px, py, 'select');
    triggerHaptic('select');
    inp.sound.play({
      type: 'select',
      heavy: picked.kind === 'unit' && !w.unitDef(picked)?.inf,
      unitClass: picked.kind === 'unit' ? classifyUnitVoice(picked.type, w.unitDef(picked)) : null,
    });
    inp.renderer?.livingActors?.onEntitySelected?.(picked, inp.renderer.livingContext?.(inp.sound));
    const now = performance.now();
    if (inp.lastClick && now - inp.lastClick.t < 420 && inp.lastClick.type === picked.type && inp.lastClick.kind === picked.kind) {
      const list = picked.kind === 'unit' ? w.unitsOf(me) : w.buildingsOf(me);
      for (const x of list) {
        if (x.type === picked.type && inp.onScreen(x)) inp.game.selection.add(x.id);
      }
      inp.lastClick = null;
    } else {
      inp.lastClick = { t: now, type: picked.type, kind: picked.kind };
    }
    return;
  }
  if (hasSel) {
    inp.rightCommand(t.x, t.y, false);
    spawnTouchRipple(px, py, inp.attackMove ? 'attack' : 'move');
    triggerHaptic('tap');
  } else {
    inp.renderer?.pokeWorldAt?.(t.x, t.y, inp.sound);
  }
}

export function onTouchStart(inp, e) {
  e.preventDefault();
  inp.sound.unlock();
  inp._touchInertia = null; // 轻触立即刹停镜头惯性
  if (e.touches.length >= 2) {
    cancelTouch(inp);
    if (!inp.renderer) return;
    const { x, y, d, angle } = pinchPoints(inp, e.touches);
    inp.pinch = {
      d0: d, dist0: inp.cam.dist, cx: inp.cam.x, cy: inp.cam.y,
      angle0: angle, yaw0: inp.cam.yaw, rotActive: false,
      anchor: inp.s2t(x, y), camera: inp.renderer.cam3.clone(),
    };
    return;
  }
  const finger = e.touches[0];
  const { clientX: x, clientY: y } = finger;
  const now = performance.now();
  if (inp.world.observing || inp.world.replaying) {
    inp.touchPan = { x, y, cx: inp.cam.x, cy: inp.cam.y, lastX: inp.cam.x, lastY: inp.cam.y, lastT: now, vx: 0, vy: 0, moved: false };
    return;
  }
  inp.game.userPlay = true;
  const targeting = inp.game.blinkTarget || inp.game.novaTarget || inp.game.powerTarget || inp.superTarget
    || inp.attackMove || inp.patrolMode || inp.reverseMode || inp.forceFireMode;
  let build = null;
  const me = inp.world.localSide;
  if (!targeting && inp.world.sides[me]?.placing) {
    // 放置建筑时整个画布皆可拖动预览（配合 +48px 手指上方偏移防遮挡！）
    build = inp.world.sides[me].placing;
  }
  const { px, py } = inp.canvasPos(finger);
  const mode = targeting || build ? 'target' : inp.touchMode;
  inp.touchTap = {
    x, y, px, py, mode,
    targeting: targeting || build,
    build,
    blink: inp.game.blinkTarget,
    nova: inp.game.novaTarget,
    moved: false,
    holdArmed: false,
    longFired: false,
  };
  if (mode === 'target') {
    inp.onMove(build ? offsetPlacementFinger(inp, finger) : finger);
    return;
  }
  if (mode === 'box') {
    inp.dragStart = { x: px, y: py, shift: !!inp.touchAddMode };
    return;
  }

  // 默认 'pan' 模式：立刻拖动 = 带惯性单指滑屏；停住 220ms 亮青环后拖动 = 自由拉框群选；停住 480ms 不动 = 攻移
  inp.touchPan = { x, y, cx: inp.cam.x, cy: inp.cam.y, lastX: inp.cam.x, lastY: inp.cam.y, lastT: now, vx: 0, vy: 0, moved: false };
  inp.holdBoxTimer = setTimeout(() => {
    inp.holdBoxTimer = null;
    if (!inp.touchTap || inp.touchTap.moved || inp.touchTap.longFired || inp.world.winner || !inp.renderer) return;
    inp.touchTap.holdArmed = true;
    inp.touchTap.mode = 'box';
    inp.touchPan = null;
    inp.dragStart = { x: inp.touchTap.px, y: inp.touchTap.py, shift: !!inp.touchAddMode };
    showHoldRing(inp.touchTap.px, inp.touchTap.py, true);
    triggerHaptic('select');
  }, 220);

  inp.longTimer = setTimeout(() => {
    inp.longTimer = null;
    if (!inp.touchTap || inp.touchTap.moved || inp.world.winner || !inp.renderer) return;
    inp.touchTap.longFired = true;
    showHoldRing(0, 0, false);
    const t = inp.s2t(px, py);
    const units = inp.selectedUnits();
    inp.dragStart = inp.touchPan = null;
    inp.game.selectBox = null;
    if (inp.selboxEl) inp.selboxEl.style.display = 'none';
    updateSelboxCountPill(inp);
    if (units.length) {
      const picked = inp.pickAt(t.x, t.y, 1.85);
      if (picked) {
        inp.rightCommand(picked.x, picked.y, false);
      } else {
        const combatIds = units.filter(u => !isHarvester(u)).map(u => u.id);
        if (combatIds.length) {
          inp.world.issueCommand(me, { type: 'attackmove', ids: combatIds, x: t.x, y: t.y, queued: false });
          inp.game.markers.push({ x: t.x, y: t.y, type: 'attack', ttl: 30, max: 30 });
          inp.sound?.play?.({ type: 'order' });
        } else {
          inp.rightCommand(t.x, t.y, false);
        }
      }
      spawnTouchRipple(px, py, 'attack');
      triggerHaptic('heavy');
    } else {
      inp.rightCommand(t.x, t.y, false);
      spawnTouchRipple(px, py, 'move');
      triggerHaptic('tap');
    }
  }, 480);
}

function stepPanWithVelocity(inp, pan, finger) {
  const speedMul = inp.game?.camSpeed ?? 1.0;
  const delta = computeCameraPanWorldDelta(
    finger.clientX - pan.x,
    finger.clientY - pan.y,
    inp.cam.yaw, inp.cam.dist, inp.renderer.vw, 1.15 * speedMul,
  );
  const prevX = inp.cam.x, prevY = inp.cam.y;
  inp.clampCam(pan.cx + delta.dx, pan.cy + delta.dy);
  const now = performance.now();
  const dt = Math.max(0.008, (now - (pan.lastT || now)) / 1000);
  const ivx = (inp.cam.x - prevX) / dt;
  const ivy = (inp.cam.y - prevY) / dt;
  pan.vx = (pan.vx || 0) * 0.52 + ivx * 0.48;
  pan.vy = (pan.vy || 0) * 0.52 + ivy * 0.48;
  pan.lastX = inp.cam.x;
  pan.lastY = inp.cam.y;
  pan.lastT = now;
  pan.moved = true;
  inp.renderer?.cancelCameraFocus?.();
  inp.renderer?.snapCamera?.();
  inp.game.userCam = true;
}

export function onTouchMove(inp, e) {
  e.preventDefault();
  if (inp.pinch && e.touches.length >= 2) {
    const { x, y, d, angle } = pinchPoints(inp, e.touches);
    const { d0, dist0, cx, cy, anchor, camera } = inp.pinch;
    const point = inp.renderer.screenToTile(x, y, camera);
    inp.cam.dist = Math.min(78, Math.max(10, dist0 * d0 / Math.max(1, d)));
    const k = inp.cam.dist / dist0;
    inp.clampCam(anchor.x - (point.x - cx) * k, anchor.y - (point.y - cy) * k);
    // 12° 死区双指扭转旋转视角：普通双指缩放绝不误转，刻意扭转时流畅环绕
    let dAng = angle - inp.pinch.angle0;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    if (!inp.pinch.rotActive && Math.abs(dAng) > 0.21) {
      inp.pinch.rotActive = true;
      inp.pinch.angle0 = angle;
      inp.pinch.yaw0 = inp.cam.yaw;
    } else if (inp.pinch.rotActive) {
      inp.cam.yaw = inp.pinch.yaw0 - dAng;
    }
    inp.renderer?.cancelCameraFocus?.();
    inp.renderer?.snapCamera?.();
    inp.game.userCam = true;
    return;
  }
  const finger = e.touches[0];
  if (!finger || e.touches.length !== 1) return;
  if (!inp.touchTap && inp.touchPan && inp.renderer) {
    stepPanWithVelocity(inp, inp.touchPan, finger);
    return;
  }
  const tap = inp.touchTap;
  if (!tap || tap.longFired) return;
  const dist = Math.abs(finger.clientX - tap.x) + Math.abs(finger.clientY - tap.y);
  if (tap.mode === 'target') {
    clearTimeout(inp.holdBoxTimer);
    clearTimeout(inp.longTimer);
    inp.onMove(tap.build ? offsetPlacementFinger(inp, finger) : finger);
    return;
  }
  if (dist > 10) {
    tap.moved = true;
    clearTimeout(inp.holdBoxTimer);
    clearTimeout(inp.longTimer);
    showHoldRing(0, 0, false);
    if (tap.mode === 'box') {
      inp.onMove(finger);
      updateSelboxCountPill(inp);
    } else if (inp.touchPan && inp.renderer) {
      stepPanWithVelocity(inp, inp.touchPan, finger);
    }
  }
}

export function onTouchEnd(inp, e) {
  e.preventDefault();
  const tap = inp.touchTap, finger = e.changedTouches[0];
  const pan = inp.touchPan;
  inp.touchPan = null;
  clearTimeout(inp.holdBoxTimer);
  clearTimeout(inp.longTimer);
  inp.holdBoxTimer = null;
  inp.longTimer = null;
  showHoldRing(0, 0, false);
  if (e.type === 'touchcancel' || !tap || !finger || inp.world.winner) {
    let nextInertia = null;
    if (e.type !== 'touchcancel' && pan?.moved && (performance.now() - (pan.lastT || 0)) < 110) {
      const sp = Math.hypot(pan.vx || 0, pan.vy || 0);
      if (sp > 1.4) {
        const cap = Math.min(sp, 42) / sp;
        nextInertia = { vx: pan.vx * cap, vy: pan.vy * cap };
      }
    }
    cancelTouch(inp);
    if (nextInertia) inp._touchInertia = nextInertia;
    return;
  }
  inp.touchTap = null;
  inp.mouse.inside = false;
  inp.game.mouseTile = null;
  if (tap.longFired) return;
  const { clientX, clientY } = finger;
  const point = { button: 0, clientX, clientY };
  if (tap.mode === 'target') {
    if (typeof document.elementFromPoint === 'function' && document.elementFromPoint(clientX, clientY) !== inp.cv) {
      cancelTouch(inp);
    } else if (tap.build) {
      const off = offsetPlacementFinger(inp, finger);
      const { px, py } = inp.canvasPos(off);
      const t = inp.s2t(px, py);
      const me = inp.world.localSide;
      if (tap.build === inp.world.sides[me]?.placing) {
        const ok = inp.world.issueCommand(me, { type: 'build', tx: t.x, ty: t.y });
        if (ok) {
          spawnTouchRipple(px, py, 'special');
          triggerHaptic('command');
        } else {
          spawnTouchRipple(px, py, 'attack');
          triggerHaptic('warning');
        }
      }
    } else if ((!tap.blink || inp.game.blinkTarget) && (!tap.nova || inp.game.novaTarget)) {
      const { px, py } = inp.canvasPos(point);
      inp.onDown(point);
      spawnTouchRipple(px, py, 'attack');
      triggerHaptic('command');
    }
    return;
  }
  if (tap.mode === 'box' && inp.game.selectBox) {
    inp.onUp(point);
    updateSelboxCountPill(inp);
    if (inp.game.selection.size > 0) triggerHaptic('select');
    if (!tap.holdArmed && !inp.touchBoxLocked) inp.setTouchMode('pan');
    return;
  }
  inp.dragStart = null;
  inp.game.selectBox = null;
  if (inp.selboxEl) inp.selboxEl.style.display = 'none';
  updateSelboxCountPill(inp);
  if (tap.moved) {
    // 赋予松手平滑阻尼惯性滑行（原生手游丝滑手感）
    if (pan?.moved && (performance.now() - (pan.lastT || 0)) < 110) {
      const sp = Math.hypot(pan.vx || 0, pan.vy || 0);
      if (sp > 1.4) {
        const cap = Math.min(sp, 42) / sp;
        inp._touchInertia = { vx: pan.vx * cap, vy: pan.vy * cap };
      }
    }
    return;
  }
  const { px, py } = inp.canvasPos(point);
  handleSmartTouchTap(inp, px, py);
}
