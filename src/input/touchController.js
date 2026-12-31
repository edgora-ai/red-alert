// Red Alert L4 Mobile & Android Touch RTS Controller
// Modular sibling extracted from `input.js` (strictly acyclic).
// Implements phone-native gestures:
//   - Immediate 1-finger drag: smooth camera pan
//   - Hold 220ms + drag: instant freehand marquee box-select (no mode button needed!)
//   - Hold 480ms without drag: Attack-Move / Force Context Command
//   - Quick tap: wide-hitbox select / double-tap all same-type / instant attack enemy / instant move ground
//   - Additive multi-tap mode (`touchAddMode`): tap A, B, C or box-drag repeatedly to accumulate squads
//   - 2-finger pinch + drag: smooth zoom (10..78) & pan

import { UNITS, BUILDINGS } from '../config.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { isHarvester, isRefinery, canOverchargeTarget, classifyUnitVoice } from '../data/entityTraits.js';
import { computeCameraPanWorldDelta } from '../engine/rtsSelectionInput.js';
import { triggerHaptic } from '../platform/runtime.js';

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

function spawnTouchRipple(px, py, tone = 'move') {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('touchRipple');
  if (!el) return;
  el.style.left = `${Math.round(px)}px`;
  el.style.top = `${Math.round(py)}px`;
  el.className = `touch-ripple tone-${tone}`;
  el.hidden = false;
  // Restart CSS animation cleanly without allocating DOM nodes
  void el.offsetWidth;
  el.classList.add('play');
  clearTimeout(el._hideT);
  el._hideT = setTimeout(() => { el.hidden = true; el.classList.remove('play'); }, 380);
}

export function cancelTouch(inp) {
  clearTimeout(inp.holdBoxTimer);
  clearTimeout(inp.longTimer);
  inp.holdBoxTimer = null;
  inp.longTimer = null;
  showHoldRing(0, 0, false);
  inp.touchTap = inp.dragStart = inp.pinch = inp.touchPan = null;
  inp.game.selectBox = inp.game.mouseTile = null;
  inp.mouse.inside = false;
  if (inp.selboxEl) inp.selboxEl.style.display = 'none';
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

  // 1. 轻点敌军 / 中立可占建筑 / 油桶：已选兵或防御塔时零延迟直接进攻/占领！
  if (picked && !w.allied(me, picked.side)) {
    if (hasSel) {
      inp.rightCommand(picked.x, picked.y, false);
      spawnTouchRipple(px, py, 'attack');
      triggerHaptic('command');
    }
    return;
  }
  // 2. 轻点己方单位/建筑：先判特殊战术协同，否则选中（+加选模式下点击累加/反选；双击全选同屏同类）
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
  // 3. 轻点空地/矿区：有选中部队或产线建筑时零延迟移动/采矿/设集结点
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
  if (e.touches.length >= 2) {
    cancelTouch(inp);
    if (!inp.renderer) return;
    const { x, y, d } = pinchPoints(inp, e.touches);
    inp.pinch = {
      d0: d, dist0: inp.cam.dist, cx: inp.cam.x, cy: inp.cam.y,
      anchor: inp.s2t(x, y), camera: inp.renderer.cam3.clone(),
    };
    return;
  }
  const finger = e.touches[0];
  const { clientX: x, clientY: y } = finger;
  if (inp.world.observing || inp.world.replaying) {
    inp.touchPan = { x, y, cx: inp.cam.x, cy: inp.cam.y, moved: false };
    return;
  }
  inp.game.userPlay = true;
  const targeting = inp.game.blinkTarget || inp.game.novaTarget || inp.game.powerTarget || inp.superTarget
    || inp.attackMove || inp.patrolMode || inp.reverseMode || inp.forceFireMode;
  let build = null;
  const me = inp.world.localSide;
  if (!targeting && inp.world.sides[me]?.placing) {
    const { px, py } = inp.canvasPos(finger);
    if (inp.placingAt(inp.s2t(px, py))) build = inp.world.sides[me].placing;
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
    inp.onMove(finger);
    return;
  }
  if (mode === 'box') {
    inp.dragStart = { x: px, y: py, shift: !!inp.touchAddMode };
    return;
  }

  // 默认 'pan' 模式：立刻拖动 = 单指滑屏；停住 220ms 亮环后拖动 = 直接拉框群选（无需先点按钮！）；停住 480ms 不动 = 攻移！
  inp.touchPan = { x, y, cx: inp.cam.x, cy: inp.cam.y, moved: false };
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

export function onTouchMove(inp, e) {
  e.preventDefault();
  if (inp.pinch && e.touches.length >= 2) {
    const { x, y, d } = pinchPoints(inp, e.touches);
    const { d0, dist0, cx, cy, anchor, camera } = inp.pinch;
    const point = inp.renderer.screenToTile(x, y, camera);
    inp.cam.dist = Math.min(78, Math.max(10, dist0 * d0 / Math.max(1, d)));
    const k = inp.cam.dist / dist0;
    inp.clampCam(anchor.x - (point.x - cx) * k, anchor.y - (point.y - cy) * k);
    inp.renderer?.cancelCameraFocus?.();
    inp.renderer?.snapCamera?.();
    inp.game.userCam = true;
    return;
  }
  const finger = e.touches[0];
  if (!finger || e.touches.length !== 1) return;
  if (!inp.touchTap && inp.touchPan && inp.renderer) {
    const delta = computeCameraPanWorldDelta(
      finger.clientX - inp.touchPan.x,
      finger.clientY - inp.touchPan.y,
      inp.cam.yaw, inp.cam.dist, inp.renderer.vw, 1.15,
    );
    inp.clampCam(inp.touchPan.cx + delta.dx, inp.touchPan.cy + delta.dy);
    inp.renderer?.cancelCameraFocus?.();
    inp.renderer?.snapCamera?.();
    inp.game.userCam = true;
    return;
  }
  const tap = inp.touchTap;
  if (!tap || tap.longFired) return;
  const dist = Math.abs(finger.clientX - tap.x) + Math.abs(finger.clientY - tap.y);
  if (tap.mode === 'target') {
    clearTimeout(inp.holdBoxTimer);
    clearTimeout(inp.longTimer);
    inp.onMove(finger);
    return;
  }
  if (dist > 10) {
    tap.moved = true;
    clearTimeout(inp.holdBoxTimer);
    clearTimeout(inp.longTimer);
    showHoldRing(0, 0, false);
    if (tap.mode === 'box') {
      inp.onMove(finger);
    } else if (inp.touchPan && inp.renderer) {
      const delta = computeCameraPanWorldDelta(
        finger.clientX - inp.touchPan.x,
        finger.clientY - inp.touchPan.y,
        inp.cam.yaw, inp.cam.dist, inp.renderer.vw, 1.15,
      );
      inp.clampCam(inp.touchPan.cx + delta.dx, inp.touchPan.cy + delta.dy);
      inp.renderer?.cancelCameraFocus?.();
      inp.renderer?.snapCamera?.();
      inp.game.userCam = true;
    }
  }
}

export function onTouchEnd(inp, e) {
  e.preventDefault();
  const tap = inp.touchTap, finger = e.changedTouches[0];
  inp.touchPan = null;
  clearTimeout(inp.holdBoxTimer);
  clearTimeout(inp.longTimer);
  inp.holdBoxTimer = null;
  inp.longTimer = null;
  showHoldRing(0, 0, false);
  if (e.type === 'touchcancel' || !tap || !finger || inp.world.winner) {
    cancelTouch(inp);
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
      const { px, py } = inp.canvasPos(point);
      if (tap.build === inp.world.sides[inp.world.localSide]?.placing && inp.placingAt(inp.s2t(px, py))) {
        inp.onDown(point);
        spawnTouchRipple(px, py, 'special');
        triggerHaptic('command');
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
    if (inp.game.selection.size > 0) triggerHaptic('select');
    if (!tap.holdArmed && !inp.touchBoxLocked) inp.setTouchMode('pan');
    return;
  }
  inp.dragStart = null;
  inp.game.selectBox = null;
  if (inp.selboxEl) inp.selboxEl.style.display = 'none';
  if (tap.moved) return;
  const { px, py } = inp.canvasPos(point);
  handleSmartTouchTap(inp, px, py);
}
