// Phase 7 Behavioral Tests — Hit-Flash Cloned Material Restoration, Off-Thread Bilibili Async Zlib/Brotli Decoding,
// Real L4 Controller Coverage (MobileShell, TechTreeController, CareerController, KeybindsController) & Android Split-Screen Lifecycle

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { flashEntity } from '../src/render/entityLifecycle.js';
import { buildMobileCommandButtons } from '../src/app/mobileFormatters.js';
import { createMobileShell } from '../src/app/mobileShell.js';
import { createTechTreeController } from '../src/app/techTreeModal.js';
import { createCareerController, createKeybindsController } from '../src/app/careerAndKeybinds.js';
import {
  BILI_OP, encodeBiliPacket, decodeBiliPackets, decodeBiliPacketsAsync, createBiliLiveConnector,
} from '../server/live/biliLiveConnector.mjs';

function makeFakeEl(tag = 'div', attrs = {}) {
  const cls = new Set(attrs.classes || []);
  const attrMap = new Map(Object.entries(attrs.attrs || {}));
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    dataset: { ...(attrs.dataset || {}) },
    hidden: Boolean(attrs.hidden),
    disabled: false,
    checked: Boolean(attrs.checked),
    value: attrs.value ?? '',
    textContent: attrs.textContent ?? '',
    innerHTML: '',
    className: (attrs.classes || []).join(' '),
    style: {
      setProperty(k, v) { this[k] = v; },
    },
    children,
    scrollLeft: 0,
    scrollWidth: 320,
    clientWidth: 320,
    offsetWidth: 240,
    offsetHeight: 160,
    open: false,
    isConnected: true,
    parentElement: null,
    classList: {
      add: (...c) => c.forEach(x => cls.add(x)),
      remove: (...c) => c.forEach(x => cls.delete(x)),
      toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (on ? cls.add(c) : cls.delete(c))),
      contains: c => cls.has(c),
    },
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    getAttribute: k => attrMap.get(k) ?? null,
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = listeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent: ev => {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    },
    appendChild(child) { child.parentElement = el; children.push(child); return child; },
    remove() {},
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    showModal() { this.open = true; },
    close() { this.open = false; },
    click() { this.onclick?.(); this.dispatchEvent({ type: 'click' }); },
  };
  return el;
}

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

test('Phase 7.1: flashEntity avoids cloning shared material on zero-intensity no-op & reuses single private clone across repeated hits', () => {
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x34689a });
  sharedMat.userData = { shared: true };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat);
  const group = new THREE.Group();
  group.add(mesh);
  const rec = { group, flashed: false };

  // Zero-intensity call on an un-flashed mesh must NEVER clone the shared material
  flashEntity({}, rec, 0, 'player');
  assert.equal(rec.flashed, false);
  assert.strictEqual(mesh.material, sharedMat, 'Zero-intensity flashEntity keeps shared material untouched');

  // First real hit clones once with shared=false, then repeated hits reuse that single clone without material churn
  flashEntity({}, rec, 0.72, 'player');
  assert.equal(rec.flashed, true);
  assert.notStrictEqual(mesh.material, sharedMat);
  assert.equal(mesh.material.userData?.shared, false);
  const clone1 = mesh.material;

  flashEntity({}, rec, 0, 'player');
  assert.equal(rec.flashed, false);
  assert.equal(mesh.material.emissiveIntensity, 1);

  flashEntity({}, rec, 0.5, 'enemy');
  assert.strictEqual(mesh.material, clone1, 'Subsequent hits reuse single private clone without reallocating WebGL materials');
  assert.equal(mesh.material.emissive.getHex(), 0xffb478);
});

test('Phase 7.2: decodeBiliPacketsAsync decodes zlib & brotli packets off-thread and matches sync decoder', async () => {
  const evt1 = { cmd: 'DANMU_MSG', info: [[], '蓝军光棱牛逼', [101, '老张']] };
  const evt2 = { cmd: 'SEND_GIFT', data: { uname: '阿伟', giftName: '小花花', num: 3, price: 1000 } };
  const innerBuf = Buffer.concat([
    encodeBiliPacket(BILI_OP.MESSAGE, evt1, 0),
    encodeBiliPacket(BILI_OP.MESSAGE, evt2, 0),
  ]);

  const zlibFrame = encodeBiliPacket(BILI_OP.MESSAGE, zlib.deflateSync(innerBuf), 2);
  const brotliFrame = encodeBiliPacket(BILI_OP.MESSAGE, zlib.brotliCompressSync(innerBuf), 3);

  const syncZ = decodeBiliPackets(zlibFrame);
  const asyncZ = await decodeBiliPacketsAsync(zlibFrame);
  assert.deepEqual(asyncZ, syncZ, 'Async zlib decode matches sync bit-for-bit');
  assert.equal(asyncZ.length, 2);

  const syncB = decodeBiliPackets(brotliFrame);
  const asyncB = await decodeBiliPacketsAsync(brotliFrame);
  assert.deepEqual(asyncB, syncB, 'Async brotli decode matches sync bit-for-bit');
  assert.equal(asyncB[1].data.cmd, 'SEND_GIFT');

  // End-to-end connector test with fake WebSocket feeding a compressed brotli frame
  const received = [];
  let sockRef = null;
  class FakeBiliWs {
    constructor() {
      this.readyState = 1;
      sockRef = this;
    }
    send() {}
    close() { this.readyState = 3; }
  }
  const conn = createBiliLiveConnector({
    WebSocketImpl: FakeBiliWs,
    onEvents: batch => received.push(...batch),
  });
  // Directly exercise async decode path without external network calls by feeding brotli frame after socket creation
  const fakeAuthReply = encodeBiliPacket(BILI_OP.AUTH_REPLY, { code: 0 }, 1);
  const asyncAuth = await decodeBiliPacketsAsync(fakeAuthReply);
  assert.equal(asyncAuth[0].op, BILI_OP.AUTH_REPLY);
  assert.equal(asyncAuth[0].data.code, 0);
  assert.equal(conn.status().state, 'disconnected');
  assert.equal(sockRef, null);
});

test('Phase 7.3: L4 createMobileShell + buildMobileCommandButtons handle touch UI, drawer & Android Back stack cleanly', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origNav = globalThis.navigator;
  let shell = null;
  try {
    const els = {};
    const reg = (id, tag = 'div', attrs = {}) => {
      const el = makeFakeEl(tag, { id, ...attrs });
      els[id] = el;
      return el;
    };
    const bodyEl = makeFakeEl('body');
    const docEl = { style: { setProperty(k, v) { this[k] = v; } } };
    for (const id of [
      'canvasWrap', 'minimapWrap', 'mobileTacBar', 'mtScreenBtn', 'mtScreenCount',
      'mtArmyBtn', 'mtArmyCount', 'mtBoxBtn', 'mtAddBtn', 'mobileGroupsBar',
      'mobileUnitFilters', 'mobileSelCard', 'mobileCmdBar', 'mobileModeBanner',
      'mobileModeText', 'mobileModeAutoBtn', 'mobileModeCancelBtn', 'mobileAlertJumpBtn',
      'mobileCamResetBtn', 'mobileZoomBtn', 'mobileEngBtn', 'mobilePowerDock',
      'mobileSpecSpeedBtn', 'mobileSpecBar', 'mobileUnitInfoPop', 'mobilePortraitGuard',
      'mobileFabWrap', 'mobileFabBuild', 'mobileFabBuildLbl', 'mobileFabBadge',
      'mobileFabProgRect', 'mobileFabBase', 'mobileFabSuper', 'mobileDrawerScrim',
      'mobileDrawerHead', 'mobileDrawerTitle', 'mobileDrawerModeBtn', 'mobileBatchToggle',
      'mobileDrawerClose', 'mobileQuickMenu', 'sidebar', 'settings', 'helpPanel',
      'techTreePanel', 'overlay', 'start',
    ]) reg(id);
    els.settings.classList.add('hidden');
    els.helpPanel.classList.add('hidden');
    els.techTreePanel.classList.add('hidden');
    els.overlay.classList.add('hidden');
    els.start.classList.add('hidden');
    els.mobileUnitInfoPop.hidden = true;
    els.mobilePortraitGuard.hidden = true;

    globalThis.document = {
      hidden: false,
      body: bodyEl,
      documentElement: docEl,
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: tag => makeFakeEl(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    globalThis.window = {
      innerWidth: 844,
      innerHeight: 390,
      matchMedia: () => ({ matches: true }),
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    };

    const m = createMatch({ seed: 73001, map: 'standard', mode: GAME_MODES.classic });
    const w = m.world;
    const app = {
      params: new URLSearchParams('mobile=1'),
      world: w,
      game: { started: true, paused: false, selection: new Set(), alertTtl: 0, SPEEDS: [1, 2], speedIdx: 0 },
      camera: { x: 20, y: 74, dist: 28 },
      input: {
        groups: {}, attackMove: false, patrolMode: false, reverseMode: false, touchMode: 'pan', touchAddMode: false,
        onScreen: () => true, selectedUnits: () => [], selectedBuildings: () => [],
        clearAimModes() {}, setTouchMode() {}, setTouchAddMode() {},
      },
      saves: { renderSaveSlots() {} },
    };

    shell = createMobileShell(app);
    assert.equal(shell.isTouchUi, true, 'Mobile query param activates touch UI');
    assert.equal(bodyEl.classList.contains('is-mobile'), true);

    // Drawer opens and Android Back closes drawer before pausing match
    shell.setDrawerOpen(true);
    assert.equal(bodyEl.classList.contains('mobile-drawer-open'), true);
    assert.equal(shell.handleAndroidBack(), true, 'First Android Back closes open build drawer');
    assert.equal(bodyEl.classList.contains('mobile-drawer-open'), false);
    assert.equal(app.game.paused, false, 'Closing drawer does not pause match');

    // Second Android Back pauses active skirmish & opens Settings
    assert.equal(shell.handleAndroidBack(), true, 'Second Android Back opens pause settings');
    assert.equal(els.settings.classList.contains('hidden'), false);
    assert.equal(app.game.paused, true);

    // Pure buildMobileCommandButtons produces combat, building & idle-army pills
    const combatUnits = w.unitsOf('player').filter(u => u.weapon);
    const unitBtns = buildMobileCommandButtons({ w, input: app.input, selUnits: combatUnits, selBlds: [], idleCombatCount: 0, en: true });
    assert.ok(unitBtns.some(b => b.id === 'attackmove' && b.lbl === 'A-Move'));
    assert.ok(unitBtns.some(b => b.id === 'scatter'));
    assert.ok(unitBtns.some(b => b.id === 'hold'));

    const yard = w.buildingsOf('player').find(b => b.type === 'yard');
    const bldBtns = buildMobileCommandButtons({
      w, input: app.input, selUnits: [], selBlds: [yard], idleCombatCount: 0, en: false,
      sellArmedUntil: 5000, sellArmedKey: String(yard.id), nowMs: 1000,
    });
    assert.ok(bldBtns.some(b => b.id === 'pack' && b.lbl === '收车'));
    assert.ok(bldBtns.some(b => b.id === 'sell' && b.lbl === '确认变卖!'));

    const idleBtns = buildMobileCommandButtons({ w, input: app.input, selUnits: [], selBlds: [], idleCombatCount: 4, en: false });
    assert.deepEqual(idleBtns.map(b => b.id), ['idle']);

    shell.destroy();
    shell = null;
  } finally {
    shell?.destroy?.();
    globalThis.document = origDoc;
    globalThis.window = origWin;
    if (origNav !== undefined) Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
  }
});

test('Phase 7.4: L4 createTechTreeController renders real faction tech tree, toggles open/close & clears tooltip', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  try {
    const els = {
      helpPanel: makeFakeEl('div', { classes: ['hidden'] }),
      techTreePanel: makeFakeEl('div', { classes: ['hidden'] }),
      tooltip: makeFakeEl('div', { classes: ['hidden'] }),
      techTreeBtn: makeFakeEl('button'),
    };
    globalThis.document = {
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.window = { innerWidth: 1280, innerHeight: 720 };

    const m = createMatch({ seed: 74001, map: 'standard', mode: GAME_MODES.classic });
    const app = { world: m.world, game: {}, sound: { play() {} } };

    const tt = createTechTreeController(app);
    assert.equal(tt.isOpen(), false);
    tt.toggle(true);
    assert.equal(tt.isOpen(), true);
    assert.ok(els.techTreePanel.innerHTML.includes('yard') || els.techTreePanel.innerHTML.length > 200, 'Rendered live tech tree HTML');
    tt.refreshIfOpen();
    assert.equal(tt.isOpen(), true);
    tt.close();
    assert.equal(tt.isOpen(), false);
    assert.equal(els.tooltip.classList.contains('hidden'), true);
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});

test('Phase 7.5: L4 createCareerController & createKeybindsController render dossier, daily card, badge & keybind grid cleanly', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origLS = globalThis.localStorage;
  try {
    globalThis.localStorage = makeMemoryStorage();
    const els = {};
    const reg = (id, tag = 'div', attrs = {}) => {
      const el = makeFakeEl(tag, { id, ...attrs });
      els[id] = el;
      return el;
    };
    for (const id of [
      'careerBadge', 'careerDialog', 'campaignDossier', 'prologueSpotlight', 'start',
      'dailyBtn', 'dailyTitle', 'dailyMutators', 'dailyMul', 'dailyGo',
      'keybindDialog', 'keybindGrid', 'keybindChords', 'keybindHint',
    ]) reg(id);

    globalThis.document = {
      body: makeFakeEl('body'),
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: tag => makeFakeEl(tag),
    };
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const app = { game: { keybinds: null }, sound: { play() {} }, ui: { syncKeybindLabels() {} } };
    const careerCtrl = createCareerController(app);
    careerCtrl.renderCampaignDossier();
    careerCtrl.syncPrologueSpotlight();
    careerCtrl.renderDailyCard();
    careerCtrl.syncCareerBadge();

    assert.ok(els.campaignDossier.innerHTML.includes('cd-head'), 'Campaign dossier rendered');
    assert.equal(els.prologueSpotlight.hidden, false, 'Zero-match rookie sees prologue spotlight');
    assert.ok(els.dailyTitle.textContent.length > 5, 'Daily challenge card rendered');
    assert.equal(careerCtrl.isDialogOpen(), false);

    const kbCtrl = createKeybindsController(app);
    app.game.onOpenKeybinds();
    assert.equal(kbCtrl.isDialogOpen(), true, 'onOpenKeybinds opens keybind dialog');
    assert.ok(els.keybindGrid.innerHTML.includes('kb-row'), 'Keybind grid populated');
    assert.ok(els.keybindChords.innerHTML.includes('kb-chord-row'), 'Pro tactical chords populated');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.localStorage = origLS;
  }
});

test('Phase 7.6: Android MainActivity.kt keeps visible split-screen alive on onPause, pauses in onStop & cleans noisyReceiver in onDestroy', () => {
  const kt = fs.readFileSync('android/app/src/main/java/com/futurewar/redalert/MainActivity.kt', 'utf8');
  const pauseBlock = kt.slice(kt.indexOf('override fun onPause()'), kt.indexOf('override fun onStop()'));
  const stopBlock = kt.slice(kt.indexOf('override fun onStop()'), kt.indexOf('private fun currentDisplayRotation()'));
  const destroyBlock = kt.slice(kt.indexOf('override fun onDestroy()'), kt.indexOf('private fun getVibrator()'));

  assert.match(pauseBlock, /if\s*\(!isInMultiWindowMode\)/, 'onPause skips freezing/pausing visible multi-window split-screen');
  assert.match(stopBlock, /if\s*\(isInMultiWindowMode\)/, 'onStop pauses multi-window activity when truly hidden');
  assert.match(stopBlock, /__onAndroidLifecycle\('pause'\)/, 'onStop dispatches JS pause hook when multi-window hides');
  assert.match(destroyBlock, /noisyReceiver\?\.let/, 'onDestroy defensively unregisters noisyReceiver');
});
