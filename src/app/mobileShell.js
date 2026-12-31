// Red Alert L4 Mobile & Native Android Shell Controller
// Manages mobile body flags, safe-area inset fallbacks, left-thumb tactical bar,
// Android hardware Back navigation, screen wake-lock, and tactile combat haptics.

import { detectPlatform, triggerHaptic, setKeepScreenOn } from '../platform/runtime.js';
import { isEn } from '../i18n/i18n.js';

export function createMobileShell(app) {
  const platform = detectPlatform();
  const isTouchUi = !!(platform.isMobile || platform.isAndroid || platform.isNativeAndroid || app.params?.has('mobile'));

  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('is-mobile', isTouchUi);
    document.body.classList.toggle('is-android', !!platform.isAndroid);
    document.body.classList.toggle('is-native-android', !!platform.isNativeAndroid);
    const prof = platform.deviceProfile;
    if (prof && document.documentElement?.style) {
      const root = document.documentElement.style;
      if (Number.isFinite(prof.safeTop)) root.setProperty('--sat', `${Math.max(0, Math.round(prof.safeTop))}px`);
      if (Number.isFinite(prof.safeBottom)) root.setProperty('--sab', `${Math.max(0, Math.round(prof.safeBottom))}px`);
      if (Number.isFinite(prof.safeLeft)) root.setProperty('--sal', `${Math.max(0, Math.round(prof.safeLeft))}px`);
      if (Number.isFinite(prof.safeRight)) root.setProperty('--sar', `${Math.max(0, Math.round(prof.safeRight))}px`);
    }
  }

  const barEl = typeof document !== 'undefined' ? document.getElementById('mobileTacBar') : null;
  const boxBtn = typeof document !== 'undefined' ? document.getElementById('mtBoxBtn') : null;
  const armyBtn = typeof document !== 'undefined' ? document.getElementById('mtArmyBtn') : null;
  const atkBtn = typeof document !== 'undefined' ? document.getElementById('mtAttackBtn') : null;
  const retBtn = typeof document !== 'undefined' ? document.getElementById('mtRetreatBtn') : null;
  const baseBtn = typeof document !== 'undefined' ? document.getElementById('mtBaseBtn') : null;
  const stopBtn = typeof document !== 'undefined' ? document.getElementById('mtStopBtn') : null;
  const armyCountEl = typeof document !== 'undefined' ? document.getElementById('mtArmyCount') : null;

  let lastBoxTap = 0;
  let lastArmyTap = 0;
  let wakeActive = false;
  let lastAlertHaptic = 0;
  let lastWinner = null;

  const setBtnLabel = (btn, zh, en) => {
    const span = btn?.querySelector?.('.mt-lbl');
    if (span) span.textContent = isEn() ? en : zh;
  };

  function syncUi() {
    const world = app.world;
    const game = app.game;
    const input = app.input;
    const activeMatch = !!(game?.started && world && !world.winner && !world.observing && !world.replaying);

    const wantWake = !!(game?.started && world && !world.winner && !game?.paused);
    if (wantWake !== wakeActive) {
      wakeActive = wantWake;
      setKeepScreenOn(wantWake);
    }

    if (world?.winner && world.winner !== lastWinner) {
      lastWinner = world.winner;
      const myTeam = world.sides?.[world.localSide]?.team;
      const won = world.winner === myTeam;
      triggerHaptic(won ? 'victory' : 'heavy');
    } else if (!world?.winner) {
      lastWinner = null;
    }

    if (game?.alertTtl > 1.8) {
      const now = performance.now();
      if (now - lastAlertHaptic > 2600) {
        lastAlertHaptic = now;
        triggerHaptic('warning');
      }
    }

    if (barEl) {
      barEl.hidden = !isTouchUi || !activeMatch;
    }
    const qNote = typeof document !== 'undefined' ? document.getElementById('qualityDesc') : null;
    if (qNote && isTouchUi && app.renderer?.quality?.mobileOptimized) {
      const q = app.renderer.quality;
      const shLabel = q.shadows ? `${q.shadowSize} 隔帧阴影` : '关闭阴影';
      const shLabelEn = q.shadows ? `${q.shadowSize} half-rate shadow` : 'no shadows';
      qNote.textContent = isEn()
        ? `Android Tile-GPU · ${q.dprCap}× DPR · ${shLabelEn} · Thermal 60 FPS`
        : `安卓高性能 · ${q.dprCap}× 分辨率 · ${shLabel} · 温控稳帧`;
    }
    if (!barEl || barEl.hidden) return;

    const mode = input?.touchMode || 'pan';
    const locked = !!input?.touchBoxLocked;
    if (boxBtn) {
      boxBtn.classList.toggle('active', mode === 'box');
      boxBtn.classList.toggle('locked', locked);
      setBtnLabel(boxBtn, locked ? '锁框' : (mode === 'box' ? '框选中' : '框选'), locked ? 'LOCK' : (mode === 'box' ? 'BOX' : 'BOX'));
    }
    if (atkBtn) {
      atkBtn.classList.toggle('active', !!input?.attackMove);
      setBtnLabel(atkBtn, '攻移', 'A-MV');
    }
    if (armyBtn) {
      const me = world.localSide;
      const combat = world.unitsOf(me).filter(u => u.weapon && !u.dead);
      if (armyCountEl) armyCountEl.textContent = combat.length ? String(combat.length) : '';
      setBtnLabel(armyBtn, '全军', 'ARMY');
    }
    if (retBtn) {
      const me = world.localSide;
      const hasWounded = world.unitsOf(me).some(u => u.weapon && !u.dead && u.hp < u.maxHp * 0.58);
      retBtn.classList.toggle('pulse', hasWounded);
      setBtnLabel(retBtn, '撤修', 'HEAL');
    }
    setBtnLabel(baseBtn, '基地', 'BASE');
    const hasSelOrAim = !!(game.selection?.size || input?.attackMove || input?.patrolMode || input?.reverseMode || input?.forceFireMode || world.sides?.[world.localSide]?.placing);
    if (stopBtn) {
      stopBtn.classList.toggle('active', hasSelOrAim);
      setBtnLabel(stopBtn, hasSelOrAim ? '取消' : '停', hasSelOrAim ? 'CLR' : 'STOP');
    }
  }

  boxBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    const now = performance.now();
    if (now - lastBoxTap < 360) {
      input.setTouchMode('box', { lock: !input.touchBoxLocked });
      lastBoxTap = 0;
    } else {
      lastBoxTap = now;
      input.setTouchMode(input.touchMode === 'box' ? 'pan' : 'box', { lock: false });
    }
    triggerHaptic('tap');
    syncUi();
  });

  armyBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    const now = performance.now();
    const pan = (now - lastArmyTap) < 420;
    lastArmyTap = now;
    input.selectArmyUnits({ panCamera: pan });
    triggerHaptic('select');
    syncUi();
  });

  atkBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    if (input.attackMove) {
      input.clearAimModes();
    } else {
      if (!input.selectedUnits().length) input.selectArmyUnits({ panCamera: false });
      input.clearAimModes();
      input.attackMove = true;
    }
    input.updateCursorState?.();
    triggerHaptic('tap');
    syncUi();
  });

  retBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    const peeled = input.peelWoundedRetreat?.(0.58);
    if (!peeled) input.selectWoundedCombatUnits?.(true, false);
    triggerHaptic('command');
    syncUi();
  });

  baseBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    if (!input) return;
    app.sound?.unlock?.();
    input.cycleBaseYards?.(true, false);
    triggerHaptic('tap');
    syncUi();
  });

  stopBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const input = app.input;
    const world = app.world;
    if (!input || !world) return;
    app.sound?.unlock?.();
    const me = world.localSide;
    if (world.sides?.[me]?.placing) {
      world.issueCommand(me, { type: 'cancelPlace' });
    } else if (input.attackMove || input.patrolMode || input.reverseMode || input.forceFireMode || input.superTarget || app.game?.powerTarget) {
      input.clearAimModes();
      input.updateCursorState?.();
    } else if (input.touchMode === 'box') {
      input.setTouchMode('pan');
    } else if (app.game?.selection?.size) {
      const ids = input.selectedUnits().map(u => u.id);
      if (ids.length) world.issueCommand(me, { type: 'stop', ids });
      app.game.selection.clear();
      input.clearTabPool?.();
    }
    triggerHaptic('tap');
    syncUi();
  });

  // 硬件返回键导航（Android MainActivity OnBackPressedCallback 调用）
  function handleAndroidBack() {
    if (typeof document === 'undefined') return false;
    const openDialogs = [...document.querySelectorAll('dialog[open]')];
    if (openDialogs.length) {
      openDialogs[openDialogs.length - 1].close();
      return true;
    }
    for (const id of ['helpPanel', 'techTreePanel', 'audienceConsoleDrawer']) {
      const el = document.getElementById(id);
      if (el && !el.hidden && !el.classList.contains('hidden')) {
        el.hidden = true;
        el.classList.add('hidden');
        return true;
      }
    }
    const settings = document.getElementById('settings');
    if (settings && !settings.classList.contains('hidden')) {
      settings.classList.add('hidden');
      return true;
    }
    const input = app.input;
    const world = app.world;
    if (app.game?.started && world && !world.winner) {
      const me = world.localSide;
      if (world.sides?.[me]?.placing) {
        world.issueCommand(me, { type: 'cancelPlace' });
        return true;
      }
      if (input && (input.attackMove || input.patrolMode || input.reverseMode || input.forceFireMode || input.superTarget || app.game.powerTarget || app.game.blinkTarget || app.game.novaTarget)) {
        input.clearAimModes();
        input.updateCursorState?.();
        return true;
      }
      if (input && input.touchMode === 'box') {
        input.setTouchMode('pan');
        return true;
      }
      if (settings) {
        settings.classList.remove('hidden');
        if (!app.lockstep && !app.arena?.active) app.game.paused = true;
        return true;
      }
    }
    return false;
  }

  if (typeof window !== 'undefined') {
    window.__onAndroidBack = handleAndroidBack;
    window.addEventListener('fw:touchmode', syncUi);
  }

  const timer = typeof setInterval === 'function' ? setInterval(syncUi, 260) : null;
  syncUi();

  return {
    platform,
    isTouchUi,
    syncUi,
    handleAndroidBack,
    destroy() {
      if (timer) clearInterval(timer);
      if (typeof window !== 'undefined') window.removeEventListener('fw:touchmode', syncUi);
      setKeepScreenOn(false);
    },
  };
}
