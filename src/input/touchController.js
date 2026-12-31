// Red Alert L4 Mobile & Android Touch RTS Controller
// Modular sibling extracted from `input.js` (strictly acyclic).
// Implements phone-native 1-finger camera pan, instant tap-select/attack/move,
// 360ms long-press Attack-Move, one-shot/locked marquee box select, and 2-finger pinch+pan.

import { UNITS, BUILDINGS } from '../config.js';
import { canUnitGarrison, canUnitEmbark } from '../sim/garrison.js';
import { isHarvester, isRefinery, canOverchargeTarget, classifyUnitVoice } from '../data/entityTraits.js';
import { computeCameraPanWorldDelta } from '../engine/rtsSelectionInput.js';
import { triggerHaptic } from '../platform/runtime.js';

export function cancelTouch(inp) {
  clearTimeout(inp.longTimer);
  inp.longTimer = null;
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
  const picked = inp.pickAt(t.x, t.y, 1.45);
  const selUnits = inp.selectedUnits();
  const selBlds = inp.selectedBuildings();
  const hasSel = selUnits.length > 0 || selBlds.length > 0;

  // 1. 轻点敌军 / 中立可占建筑 / 油桶：已选兵或防御塔时零延迟直接进攻/占领！
  if (picked && !w.allied(me, picked.side)) {
    if (hasSel) {
      inp.rightCommand(picked.x, picked.y, false);
      triggerHaptic('command');
    }
    return;
  }
  // 2. 轻点己方单位/建筑：先判特殊战术协同（回厂卸矿/修车/登艇/驻楼/焊修），否则切换选中（双击全选同屏同类）
  if (picked && picked.side === me) {
    if (hasFriendlyInteract(selUnits, picked)) {
      inp.rightCommand(picked.x, picked.y, false);
      triggerHaptic('command');
      return;
    }
    inp.game.selection.clear();
    inp.clearTabPool();
    inp.game.selection.add(picked.id);
    inp.game.userPlay = true;
    triggerHaptic('select');
    inp.sound.play({
      type: 'select',
      heavy: picked.kind === 'unit' && !w.unitDef(picked)?.inf,
      unitClass: picked.kind === 'unit' ? classifyUnitVoice(picked.type, w.unitDef(picked)) : null,
    });
    inp.renderer?.livingActors?.onEntitySelected?.(picked, inp.renderer.livingContext?.(inp.sound));
    const now = performance.now();
    if (inp.lastClick && now - inp.lastClick.t < 380 && inp.lastClick.type === picked.type && inp.lastClick.kind === picked.kind) {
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
  // 3. 轻点空地/矿区：有选中部队或产线建筑时零延迟移动/采矿/设集结点；无选中时可戳地图活体彩蛋
  if (hasSel) {
    inp.rightCommand(t.x, t.y, false);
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
  // 观战/回放模式下仍允许单指顺滑拖屏！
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
  const mode = targeting || build ? 'target' : inp.touchMode;
  inp.touchTap = { x, y, mode, targeting: targeting || build, build, blink: inp.game.blinkTarget, nova: inp.game.novaTarget, moved: false, longFired: false };
  if (mode === 'target') {
    inp.onMove(finger);
    return;
  }
  if (mode === 'box') {
    const { px, py } = inp.canvasPos(finger);
    inp.dragStart = { x: px, y: py, shift: false };
  } else {
    inp.touchPan = { x, y, cx: inp.cam.x, cy: inp.cam.y, moved: false };
  }
  // 360ms 长按：有选兵时原地发攻击移动（或右键强指令），并触发重震动反馈
  inp.longTimer = setTimeout(() => {
    inp.longTimer = null;
    if (!inp.touchTap || inp.touchTap.moved || inp.world.winner || !inp.renderer) return;
    inp.touchTap.longFired = true;
    const { px, py } = inp.canvasPos(finger);
    const t = inp.s2t(px, py);
    const units = inp.selectedUnits();
    inp.dragStart = inp.touchPan = null;
    inp.game.selectBox = null;
    if (inp.selboxEl) inp.selboxEl.style.display = 'none';
    if (units.length) {
      const picked = inp.pickAt(t.x, t.y, 1.45);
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
      triggerHaptic('heavy');
    } else {
      inp.rightCommand(t.x, t.y, false);
      triggerHaptic('tap');
    }
  }, 360);
}

export function onTouchMove(inp, e) {
  e.preventDefault();
  if (inp.pinch && e.touches.length >= 2) {
    const { x, y, d } = pinchPoints(inp, e.touches);
    const { d0, dist0, cx, cy, anchor, camera } = inp.pinch;
    const point = inp.renderer.screenToTile(x, y, camera);
    inp.cam.dist = Math.min(70, Math.max(10, dist0 * d0 / Math.max(1, d)));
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
    clearTimeout(inp.longTimer);
    inp.onMove(finger);
    return;
  }
  if (dist > 10) {
    tap.moved = true;
    clearTimeout(inp.longTimer);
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
  if (e.type === 'touchcancel' || !tap || !finger || inp.world.winner) {
    cancelTouch(inp);
    return;
  }
  clearTimeout(inp.longTimer);
  inp.longTimer = null;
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
        triggerHaptic('command');
      }
    } else if ((!tap.blink || inp.game.blinkTarget) && (!tap.nova || inp.game.novaTarget)) {
      inp.onDown(point);
      triggerHaptic('command');
    }
    return;
  }
  if (tap.mode === 'box' && inp.game.selectBox) {
    inp.onUp(point);
    if (inp.game.selection.size > 0) triggerHaptic('select');
    if (!inp.touchBoxLocked) inp.setTouchMode('pan');
    return;
  }
  inp.dragStart = null;
  inp.game.selectBox = null;
  if (inp.selboxEl) inp.selboxEl.style.display = 'none';
  if (tap.moved) return;
  const { px, py } = inp.canvasPos(point);
  handleSmartTouchTap(inp, px, py);
}
