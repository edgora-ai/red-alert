// Phase 6 Behavioral Tests — Real L4 Controller Instantiation (LobbyShell, ReplayController, ArenaController),
// Mid-Match Catch-Up Freeze Guard, Synth Polyphony Cap (BGM-Exempt), 3D Foliage Shadow Trim & Async Viewer Persistence

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { computeWorldHash } from '../src/sim/lockstep.js';
import { attachReplayRecorder } from '../src/sim/replay.js';
import { createLobbyShell } from '../src/app/lobbyShell.js';
import { createReplayController } from '../src/app/replayController.js';
import { createArenaController } from '../src/app/arenaController.js';
import { Sound } from '../src/audio/audio.js';
import { buildDeco } from '../src/render/worldScenery.js';
import { createPersistentViewerStore } from '../server/arena/arenaViewersStore.mjs';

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
    style: {},
    options: [],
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
    closest(sel) {
      if (sel === '#moreModes' && el._inMoreModes) return el._inMoreModes;
      return null;
    },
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

function makeMockAudioContext() {
  const createdOscs = [];
  const createdBufSrcs = [];
  const makeParam = (init = 0) => ({
    value: init,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  });
  const makeNode = (extra = {}) => ({
    connect(dst) { return dst; },
    disconnect() {},
    ...extra,
  });
  return {
    state: 'running',
    currentTime: 10,
    sampleRate: 44100,
    destination: makeNode(),
    createdOscs,
    createdBufSrcs,
    createGain: () => makeNode({ gain: makeParam(1) }),
    createBiquadFilter: () => makeNode({ type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) }),
    createStereoPanner: () => makeNode({ pan: makeParam(0) }),
    createDynamicsCompressor: () => makeNode({
      threshold: makeParam(-13), knee: makeParam(18), ratio: makeParam(4.5), attack: makeParam(0.003),
    }),
    createWaveShaper: () => makeNode({ curve: null, oversample: 'none' }),
    createConvolver: () => makeNode({ buffer: null }),
    createDelay: () => makeNode({ delayTime: makeParam(0.2) }),
    createBuffer: (ch, len, sr) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }),
    createOscillator: () => {
      const osc = makeNode({
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        onended: null,
        disconnected: false,
        stopCount: 0,
        start() {},
        stop() { this.stopCount++; },
        disconnect() { this.disconnected = true; },
      });
      createdOscs.push(osc);
      return osc;
    },
    createBufferSource: () => {
      const src = makeNode({
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        onended: null,
        disconnected: false,
        stopCount: 0,
        start() {},
        stop() { this.stopCount++; },
        disconnect() { this.disconnected = true; },
      });
      createdBufSrcs.push(src);
      return src;
    },
    close() {},
  };
}

test('Phase 6.1: L4 createLobbyShell hides doctrinePicker in Star Rift (even with URL doctrine) & cleans broadcast overlays on returnToLobby', () => {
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

    const startEl = reg('start');
    reg('helpPanel');
    reg('soundBtn', 'button');
    reg('rosterDialog', 'dialog');
    reg('seatCount', 'select');
    reg('matchLimit', 'select');
    reg('watchMatch', 'input');
    reg('seatRows');
    reg('rosterStatus');
    reg('applyRoster', 'button');
    reg('rosterBtn', 'button');
    reg('cancelRoster', 'button');
    reg('rosterSummary');
    reg('startLabel');
    reg('modeDesc');
    reg('rulesValue');
    reg('doctrinePicker');
    reg('doctrineRow');
    reg('doctrinePerk');
    reg('riftHelp');
    reg('campaignPicker');
    reg('moreModes');
    reg('moreModesBadge');
    // Broadcast & transient overlays that returnToLobby must hide cleanly
    const transientIds = [
      'arenaHud', 'arenaLiveCaption', 'anchorStudioCard', 'audienceConsoleDrawer',
      'audiencePollCard', 'audienceShowRecap', 'audienceTauntBubble', 'audienceVipToast',
      'broadcastChannelTicker', 'broadcastDanmakuLayer', 'broadcastHypeVignette',
      'broadcastSpotlight', 'broadcastVsIntro', 'broadcastWinBar', 'arenaAudioPrompt',
      'arenaPowerBar', 'comboToast', 'dramaBanner',
    ];
    for (const id of transientIds) reg(id, 'div', { hidden: false });

    const modeClassic = makeFakeEl('button', { classes: ['mode-btn', 'active'], dataset: { mode: 'classic' } });
    const modeRift = makeFakeEl('button', { classes: ['mode-btn'], dataset: { mode: 'rift' } });
    modeRift._inMoreModes = els.moreModes;
    const modeCampaign = makeFakeEl('button', { classes: ['mode-btn'], dataset: { mode: 'campaign' } });
    const modeBtns = [modeClassic, modeRift, modeCampaign];

    const facPlayer = makeFakeEl('button', { classes: ['faction-btn', 'active'], dataset: { faction: 'player' } });
    const facEnemy = makeFakeEl('button', { classes: ['faction-btn'], dataset: { faction: 'enemy' } });
    const diffNormal = makeFakeEl('button', { classes: ['diff-btn', 'active'], dataset: { diff: 'normal' } });
    const fundBtn = makeFakeEl('button', { classes: ['fund-btn', 'active'], dataset: { fund: '5000' }, textContent: '$5,000' });
    const graceBtn = makeFakeEl('button', { classes: ['grace-btn', 'active'], dataset: { grace: '1' }, textContent: '标准' });
    const mapBtn = makeFakeEl('button', { classes: ['map-btn', 'active'], dataset: { map: 'standard' } });

    const selectorMap = {
      '.mode-btn': modeBtns,
      '.mode-btn[data-mode]': modeBtns,
      '.faction-btn[data-faction]': [facPlayer, facEnemy],
      '.diff-btn[data-diff]': [diffNormal],
      '.fund-btn': [fundBtn],
      '.grace-btn': [graceBtn],
      '.map-btn': [mapBtn],
      '.mission-btn': [],
      '.mut-btn[data-mut]': [],
      '.rival-btn[data-rival]': [],
      '.sc-btn[data-showcase]': [],
    };

    const bodyEl = makeFakeEl('body', { classes: ['arena-broadcast', 'mobile-drawer-open', 'tactical-slow'] });
    globalThis.document = {
      body: bodyEl,
      visibilityState: 'visible',
      getElementById: id => els[id] || null,
      querySelector: sel => {
        if (sel === '.mode-btn.active') return modeBtns.find(b => b.classList.contains('active')) || null;
        if (sel === '.fund-btn.active') return fundBtn;
        if (sel === '.grace-btn.active') return graceBtn;
        if (sel === '.mode-btn[data-mode="rift"]') return modeRift;
        if (sel === '.mode-btn[data-mode="classic"]') return modeClassic;
        return null;
      },
      querySelectorAll: sel => selectorMap[sel] || [],
    };
    const winListeners = [];
    globalThis.window = {
      addEventListener: (ev, fn) => winListeners.push([ev, fn]),
      removeEventListener: () => {},
    };

    let arenaStopped = false;
    let mobileReset = false;
    const app = {
      game: { started: true, paused: false, tacticalSlow: true, isLan: false, selection: new Set([1]), markers: [{}] },
      params: new URLSearchParams('mode=rift&doctrine=iron_curtain'),
      isDemo: false,
      isHeadless: true,
      seedParam: 0,
      sound: { settings: { muted: false }, setTacticalSlow() {}, applyVolumes() {}, _stopActiveVoice() {} },
      arena: { stop() { arenaStopped = true; } },
      mobileShell: { resetMatchState() { mobileReset = true; } },
    };

    const shell = createLobbyShell(app);
    // In classic mode, doctrinePicker is visible
    shell.updateRules();
    assert.equal(els.doctrinePicker.hidden, false, 'Classic skirmish shows doctrine picker');

    // Hydrate from ?mode=rift&doctrine=iron_curtain — must keep doctrinePicker hidden!
    shell.hydrateFromPrefsAndUrl();
    assert.equal(modeRift.classList.contains('active'), true, 'URL switches mode to Star Rift');
    assert.equal(els.doctrinePicker.hidden, true, 'Star Rift URL with &doctrine= must still hide doctrinePicker');

    // Return to lobby must clean up match state, body classes & all broadcast/audience overlays
    startEl.classList.add('hidden');
    app.returnToLobby();
    assert.equal(arenaStopped, true, 'returnToLobby stops active arena controller');
    assert.equal(mobileReset, true, 'returnToLobby resets mobile shell state');
    assert.equal(app.game.started, false, 'returnToLobby clears game.started');
    assert.equal(app.game.selection.size, 0, 'returnToLobby clears unit selection');
    assert.equal(bodyEl.classList.contains('arena-broadcast'), false, 'returnToLobby strips arena-broadcast class');
    assert.equal(startEl.classList.contains('hidden'), false, 'returnToLobby reveals #start lobby');
    for (const id of transientIds) {
      assert.equal(els[id].hidden, true, `returnToLobby hides #${id}`);
    }
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.localStorage = origLS;
  }
});

test('Phase 6.2: L4 createReplayController plays, seeks & hands over live human command via takeOverReplay', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origLS = globalThis.localStorage;
  try {
    globalThis.localStorage = makeMemoryStorage();
    const els = {
      replayDialog: makeFakeEl('dialog'),
      replayList: makeFakeEl('div'),
      replayCodeInput: makeFakeEl('input'),
      replayImportMsg: makeFakeEl('div'),
      rpPlayBtn: makeFakeEl('button'),
      rpSpeedBtn: makeFakeEl('button'),
      rpPrevMark: makeFakeEl('button'),
      rpNextMark: makeFakeEl('button'),
      rpScrub: makeFakeEl('input'),
      rpClock: makeFakeEl('span'),
      rpMarkers: makeFakeEl('div'),
      rpTakeoverBtn: makeFakeEl('button'),
      replayBar: makeFakeEl('div'),
      overlay: makeFakeEl('div'),
    };
    globalThis.document = {
      body: makeFakeEl('body', { classes: ['observing'] }),
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.window = { __dbg: null };

    // Record a real deterministic skirmish replay
    const srcMatch = createMatch({ seed: 62001, map: 'standard', mode: GAME_MODES.classic });
    const rec = attachReplayRecorder(srcMatch, { seed: 62001, map: 'standard', modeKey: 'classic', fund: 5000, seats: srcMatch.world.seats });
    for (let i = 0; i < 60; i++) srcMatch.tick();
    rec.stop();
    const replay = rec.finalize();

    const app = {
      game: { paused: false, selection: new Set(), userCam: false, userPlay: false },
      camera: { x: 0, y: 0 },
      sound: { play() {}, unlock() {} },
      renderer: { setWorld() {}, setTimeOfDay() {}, setWeather() {}, cancelCameraFocus() {}, lastFogTick: 0 },
      minimap: { setWorld() {} },
      ui: { setWorld() {}, setDiffBadgeContext() {}, refreshLanguage() {} },
      saves: { renderSaveSlots() {} },
      syncDebugHandle(h) { globalThis.window.__dbg = h; },
      bindWorldSubsystems(match) {
        app.match = match;
        app.world = match.world;
        app.game.world = match.world;
      },
    };

    const ctrl = createReplayController(app);
    assert.equal(ctrl.startReplay(replay), true, 'startReplay initializes replayPlayer & binds world');
    assert.ok(app.replayPlayer, 'app.replayPlayer active');
    assert.equal(ctrl.getSpeed(), 1);
    ctrl.cycleSpeed();
    assert.equal(ctrl.getSpeed(), 2);

    assert.equal(ctrl.seekReplayTo(30, { x: 24, y: 68 }), true, 'seekReplayTo jumps deterministically to tick 30');
    assert.equal(app.world.tickCount, 30);
    assert.equal(app.camera.x, 24);
    assert.equal(app.camera.y, 68);

    assert.equal(ctrl.takeOverReplay('player'), true, 'takeOverReplay converts replay spectator into live player');
    assert.equal(app.replayPlayer, null, 'replayPlayer cleared after takeover');
    assert.ok(app.replayRecorder, 'new replayRecorder attached seamlessly after takeover');
    assert.equal(app.world.replaying, false);
    assert.equal(app.world.localSide, 'player');
    assert.equal(els.replayBar.hidden, true, 'replayBar hidden after takeover');
    assert.equal(app.game.paused, false);
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.localStorage = origLS;
  }
});

test('Phase 6.3: L4 createArenaController bounds synchronous catch-up on deep mid-match joins & converges deterministically across stepFrame', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origWS = globalThis.WebSocket;
  try {
    const els = {
      arenaHud: makeFakeEl('div'),
      arenaHudTitle: makeFakeEl('div'),
      arenaHudStatus: makeFakeEl('div'),
      arenaHudSeats: makeFakeEl('div'),
      arenaPowerBar: makeFakeEl('div'),
      arenaRematchBar: makeFakeEl('div'),
      arenaMindFeed: makeFakeEl('div'),
      arenaLiveCaption: makeFakeEl('div'),
      overlay: makeFakeEl('div', { classes: ['hidden'] }),
    };
    globalThis.document = {
      body: makeFakeEl('body'),
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.window = {
      location: { origin: 'http://127.0.0.1:4173', pathname: '/', search: '', href: 'http://127.0.0.1:4173/' },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    };

    let lastWs = null;
    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.sent = [];
        lastWs = this;
      }
      send(data) { this.sent.push(data); }
      close() { this.readyState = 3; }
    }
    globalThis.WebSocket = FakeWebSocket;

    // Precompute authoritative match state at tick 1500
    const authCfg = { seed: 63001, map: 'standard', modeKey: 'classic', fund: 5000, limit: 20 };
    const authMatch = createMatch({
      seed: authCfg.seed, map: authCfg.map, mode: GAME_MODES.classic,
      fund: authCfg.fund, graceMul: 1, limit: authCfg.limit, allowMultiHuman: true, localSide: null, spectate: true,
    });
    for (let i = 0; i < 1500; i++) authMatch.tick();
    const expectedHash1500 = computeWorldHash(authMatch.world);

    const app = {
      game: { isArena: false, selection: new Set() },
      camera: { x: 48, y: 48, dist: 28 },
      sound: { ctx: null, settings: { muted: true } },
      bindWorldSubsystems(match) {
        app.match = match;
        app.world = match.world;
        app.game.world = match.world;
      },
    };

    const arena = createArenaController(app);
    arena.joinMatch({ matchId: 'DEEP1', seat: 'spectator', baseUrl: 'http://127.0.0.1:8787' });
    assert.ok(lastWs, 'ArenaClient opened WebSocket');

    // Feed deep mid-match sync (tick 1500 > 900 sync cap)
    lastWs.onmessage({
      data: JSON.stringify({
        type: 'arena_sync',
        matchId: 'DEEP1',
        tick: 1500,
        hash: expectedHash1500,
        paused: false,
        speed: 1,
        status: 'running',
        config: authCfg,
        seats: [
          { side: 'player', role: 'ai', name: 'BlueBot' },
          { side: 'enemy', role: 'ai', name: 'RedBot' },
        ],
        commandLog: [],
        thoughts: [],
      }),
    });

    assert.equal(app.world.tickCount, 900, 'handleSync caps synchronous fast-forward at 900 ticks (no UI freeze)');
    assert.equal(arena.targetTick, 1500, 'targetTick records full authoritative tick');

    // Smoothly drain remaining 600 ticks across animation frames without blocking
    let frames = 0;
    while (app.world.tickCount < 1500 && frames < 120) {
      arena.stepFrame(0.016);
      frames++;
    }
    assert.ok(frames >= 4 && frames < 120, `Expected multi-frame smooth catch-up (took ${frames} frames)`);
    assert.equal(app.world.tickCount, 1500, `stepFrame smoothly caught up to tick 1500 in ${frames} frames`);
    assert.equal(arena.syncOk, true, 'Authoritative world hash verified deterministically once caught up');

    // Short sync (tick 45 <= 900) completes immediately in handleSync
    const shortMatch = createMatch({
      seed: 63002, map: 'standard', mode: GAME_MODES.classic,
      fund: 5000, graceMul: 1, limit: 20, allowMultiHuman: true, localSide: null, spectate: true,
    });
    for (let i = 0; i < 45; i++) shortMatch.tick();
    arena.joinMatch({ matchId: 'SHORT1', seat: 'spectator', baseUrl: 'http://127.0.0.1:8787' });
    lastWs.onmessage({
      data: JSON.stringify({
        type: 'arena_sync',
        matchId: 'SHORT1',
        tick: 45,
        hash: computeWorldHash(shortMatch.world),
        paused: false,
        speed: 1,
        status: 'running',
        config: { seed: 63002, map: 'standard', modeKey: 'classic', fund: 5000, limit: 20 },
        seats: [],
        commandLog: [],
        thoughts: [],
      }),
    });
    assert.equal(app.world.tickCount, 45, 'Short sync finishes synchronously');
    assert.equal(arena.syncOk, true, 'Short sync verifies hash immediately');

    arena.stop();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.WebSocket = origWS;
  }
});

test('Phase 6.4: Audio synth voice-stealing pool caps concurrent SFX voices at 32 while exempting musicBus, voiceBus & ambienceBus', () => {
  const ctx = makeMockAudioContext();
  const snd = new Sound();
  snd.unlock(ctx);
  const baseOscs = ctx.createdOscs.length;

  // Saturate all 32 SFX synth voice slots (16 tones + 16 noises)
  for (let i = 0; i < 16; i++) {
    assert.equal(snd.tone({ freq: 440, dur: 0.4 }), true);
    assert.equal(snd.noise({ dur: 0.4, freq: 900 }), true);
  }
  assert.equal(snd._synthVoices.length, 32);

  // 33rd & 34th SFX voices cleanly steal & disconnect the oldest SFX voices so concurrent pool never exceeds 32
  const oldestOsc = ctx.createdOscs[baseOscs];
  assert.equal(oldestOsc.disconnected, false);
  assert.equal(snd.tone({ freq: 520, dur: 0.4 }), true);
  assert.equal(snd.noise({ dur: 0.4, freq: 1200 }), true);
  assert.equal(snd._synthVoices.length, 32, 'Active SFX synth voice count stays strictly capped at 32');
  assert.equal(oldestOsc.disconnected, true, 'Oldest SFX synth voice was cleanly stolen & disconnected');

  // Music, voice & ambience buses NEVER enter the SFX pool and can NEVER steal or be stolen
  const oldestBeforeExempt = snd._synthVoices[0];
  assert.equal(snd.tone({ freq: 220, dur: 0.4, out: snd.musicBus }), true, 'musicBus tone exempt');
  assert.equal(snd.noise({ dur: 0.4, out: snd.musicBus }), true, 'musicBus noise exempt');
  assert.equal(snd.tone({ freq: 1200, dur: 0.1, out: snd.voiceBus }), true, 'voiceBus tone exempt');
  assert.equal(snd.noise({ dur: 0.4, out: snd.ambienceBus }), true, 'ambienceBus noise exempt');
  assert.equal(snd._synthVoices[0], oldestBeforeExempt, 'Exempt buses do not displace SFX voices');
  assert.equal(snd._synthVoices.length, 32);

  // Advancing AudioContext time prunes expired voices automatically
  ctx.currentTime += 1.0;
  assert.equal(snd.tone({ freq: 600, dur: 0.2 }), true);
  assert.equal(snd._synthVoices.length, 1, 'Expired voices pruned automatically when currentTime advances');

  // onended callback frees slot immediately
  snd._synthVoices[0].node.onended();
  assert.equal(snd._synthVoices.length, 0);

  snd.destroy();
  assert.equal(snd._synthVoices.length, 0);
});

test('Phase 6.5: worldScenery buildDeco trims directional shadow casting on ground clutter & scales down on lowfx mobile', () => {
  const origDoc = globalThis.document;
  try {
    const noopGrad = { addColorStop() {} };
    const ctx2d = new Proxy({}, {
      get: (_t, prop) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => noopGrad;
        if (prop === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
        if (prop === 'getImageData') return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
        if (prop === 'measureText') return () => ({ width: 10 });
        return () => {};
      },
    });
    globalThis.document = {
      createElement: () => ({ width: 256, height: 256, getContext: () => ctx2d }),
    };

    const m = createMatch({ seed: 65001, map: 'river', mode: GAME_MODES.classic });

    const runBuild = lowfx => {
      const ren = {
        world: m.world,
        lowfx,
        scene: new THREE.Scene(),
        terrainLayers: [],
        spawnScorch() {},
        buildBridges() {},
      };
      buildDeco(ren);
      const instMeshes = ren.terrainLayers.filter(o => o?.isInstancedMesh);
      return {
        total: instMeshes.length,
        casting: instMeshes.filter(o => o.castShadow).length,
        nonCasting: instMeshes.filter(o => !o.castShadow).length,
      };
    };

    const hi = runBuild(false);
    const lo = runBuild(true);
    assert.ok(hi.total > 8, `Expected scenery InstancedMesh batches, got ${hi.total}`);
    assert.ok(hi.casting >= 3, 'Tall landmarks & trees keep directional shadows enabled');
    assert.ok(hi.nonCasting >= 4, `Ground clutter (reeds/bushes/wildflowers/lilies/shore stones/pebbles/tufts) skips shadows (got ${hi.nonCasting})`);
    assert.ok(lo.casting < hi.casting, `Mobile lowfx shadow-casting batches (${lo.casting}) strictly < desktop (${hi.casting})`);
  } finally {
    globalThis.document = origDoc;
  }
});

test('Phase 6.6: arenaViewersStore persists asynchronously via atomic temp+rename with coalesced flushAsync', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-p6-viewers-'));
  const filePath = path.join(tmpDir, 'viewers.json');
  try {
    const storeWrap = createPersistentViewerStore(filePath);
    storeWrap.store.recordFollow({ name: '老王', platform: 'bili', now: 1000 });
    storeWrap.store.recordPreference({ name: '老王', platform: 'bili', text: '#蓝 #最爱 光棱', now: 2000 });
    storeWrap.scheduleSave();

    // Concurrent flushAsync calls coalesce cleanly without racing temp files
    const [ok1, ok2] = await Promise.all([storeWrap.flushAsync(), storeWrap.flushAsync()]);
    assert.equal(ok1, true);
    assert.equal(ok2, true);

    const files = fs.readdirSync(tmpDir);
    assert.deepEqual(files, ['viewers.json'], 'No leftover .tmp files after atomic async write');

    const reloaded = createPersistentViewerStore(filePath).store;
    const pref = reloaded.resolvePreferredDrop('bili:老王', {});
    assert.equal(pref.side, 'player');
    assert.equal(pref.unitType, 'prism');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
