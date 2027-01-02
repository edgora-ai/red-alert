// Phase 5 Behavioral Tests — Real L4 Controller Instantiation (OnboardingCoach, SaveController, ArenaLobby),
// Apex Anti-Air Balance, Backend Zombie Room Reaper, S-Tier TTS Preemption & Async Atomic Persistence

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { OnboardingCoach } from '../src/ui/onboarding.js';
import { createSaveController } from '../src/app/saveController.js';
import { setupArenaLobby } from '../src/ui/arenaLobby.js';
import { setLang, getLang } from '../src/i18n/i18n.js';
import { createArenaManager } from '../server/arena/arenaManager.mjs';
import { emitAnchorLine } from '../server/arena/arenaAudience.mjs';
import { createPersistentLeaderboardStore } from '../server/arena/arenaLeaderboardStore.mjs';
import { createPersistentAnchorMemoryStore } from '../server/anchor/anchorMemoryStore.mjs';

function makeFakeEl(tag = 'div', attrs = {}) {
  const cls = new Set();
  const attrMap = new Map(Object.entries(attrs));
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    dataset: { ...(attrs.dataset || {}) },
    hidden: false,
    disabled: false,
    checked: Boolean(attrs.checked),
    value: attrs.value ?? '',
    textContent: '',
    innerHTML: '',
    style: {},
    options: [],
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
    dispatchEvent: ev => {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    },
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

test('Phase 5.1: L4 OnboardingCoach executes full 4-step lifecycle & EN Star Rift hint matches 65s/140s', () => {
  const origDoc = globalThis.document;
  const origLang = getLang();
  try {
    const els = {
      onboardCard: makeFakeEl('div'),
      onboardStep: makeFakeEl('span'),
      onboardTitle: makeFakeEl('div'),
      onboardDesc: makeFakeEl('div'),
      onboardHint: makeFakeEl('div'),
      onboardFill: makeFakeEl('div'),
      onboardSkip: makeFakeEl('button'),
      onboardDone: makeFakeEl('button'),
    };
    globalThis.document = {
      body: makeFakeEl('body'),
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const store = makeMemoryStorage();
    const match = createMatch({ seed: 55001, map: 'standard', mode: GAME_MODES.classic });
    const w = match.world;
    const startCr = w.credits.player;
    const game = { selection: new Set(), isLan: false };
    const coach = new OnboardingCoach(game, w, { force: true, storage: store });
    assert.equal(coach.active, true);
    assert.equal(coach.index, 0);

    // Step 0 -> 1: select + move
    const rifle = w.unitsOf('player').find(u => u.weapon);
    game.selection.add(rifle.id);
    rifle.order = { type: 'move', x: 30, y: 70 };
    coach.update();
    assert.equal(coach.index, 1);

    // Step 1 -> 2: queue production
    const yard = w.buildingsOf('player')[0];
    yard.queue.push('power');
    coach.update();
    assert.equal(coach.index, 2);

    // Step 2 -> 3: use power
    w.stats.player.powersUsed = (w.stats.player.powersUsed || 0) + 1;
    coach.update();
    assert.equal(coach.index, 3);

    // Step 3 -> complete: activate surge
    w.rewards.surgeActiveUntil = w.tickCount + 300;
    coach.update();
    assert.equal(coach.active, false);
    assert.equal(w.credits.player, startCr + 300);
    coach.destroy();

    // Verify EN Star Rift cast_skill hint references real 65s/140s module timing (not fictional Lv2/Lv4)
    setLang('en');
    const riftMatch = createMatch({ seed: 55002, map: 'standard', mode: GAME_MODES.rift });
    const riftCoach = new OnboardingCoach({ selection: new Set() }, riftMatch.world, { force: true, storage: makeMemoryStorage() });
    riftCoach.index = 2;
    riftCoach.renderStep();
    assert.match(els.onboardHint.textContent, /65s \/ 140s/);
    assert.equal(/Lv2\/Lv4/.test(els.onboardHint.textContent), false);
    riftCoach.destroy();
  } finally {
    setLang(origLang);
    globalThis.document = origDoc;
  }
});

test('Phase 5.2: L4 createSaveController & setupArenaLobby real execution (slot save/load + multi-game Arena selector)', async () => {
  const origDoc = globalThis.document;
  const origFetch = globalThis.fetch;
  const origStorage = globalThis.localStorage;
  try {
    const memStorage = makeMemoryStorage();
    globalThis.localStorage = memStorage;

    const moreModes = makeFakeEl('details', { id: 'moreModes' });
    const blitzBtn = makeFakeEl('button', { dataset: { mode: 'blitz' } });
    blitzBtn.closest = sel => (sel === '#moreModes' ? moreModes : null);
    const classicBtn = makeFakeEl('button', { dataset: { mode: 'classic' } });
    const riverBtn = makeFakeEl('button', { dataset: { map: 'river' } });
    const els = {
      resumeBtn: makeFakeEl('button'),
      resumeMeta: makeFakeEl('span'),
      saveGameBtn: makeFakeEl('button'),
      loadGameBtn: makeFakeEl('button'),
      saveSlotList: makeFakeEl('div'),
      moreModes,
      arenaDialog: makeFakeEl('dialog'),
      arenaBtn: makeFakeEl('button'),
      closeArena: makeFakeEl('button'),
      arenaConnDot: makeFakeEl('span'),
      arenaConnStatus: makeFakeEl('span'),
      arenaServerUrl: makeFakeEl('input', { value: 'http://127.0.0.1:8090' }),
      arenaConnectBtn: makeFakeEl('button'),
      arenaOfflineHint: makeFakeEl('div'),
      arenaGameSel: makeFakeEl('select', { value: 'red-alert' }),
      arenaMapSel: makeFakeEl('select', { value: 'standard' }),
      arenaModeSel: makeFakeEl('select', { value: 'classic' }),
      arenaSpeedSel: makeFakeEl('select', { value: '1' }),
      arenaDemoBotsChk: makeFakeEl('input', { checked: false }),
      arenaDoctrinesChk: makeFakeEl('input', { checked: false }),
      arenaMutators: makeFakeEl('div'),
      arenaMatchesList: makeFakeEl('div'),
      arenaMsg: makeFakeEl('div'),
    };
    const presetBtn = makeFakeEl('button', { dataset: { arenaPreset: 'agent_vs_agent' } });
    els.arenaDialog.querySelectorAll = sel => (sel.includes('arena-preset') ? [presetBtn] : []);
    globalThis.document = {
      body: makeFakeEl('body'),
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: sel => {
        if (sel === '.mode-btn') return [classicBtn, blitzBtn];
        if (sel === '.map-btn') return [riverBtn];
        return [];
      },
    };

    // 1) SaveController: save a real blitz/river match and reload -> opens #moreModes and activates blitz + river
    const match = createMatch({ seed: 55003, map: 'river', mode: GAME_MODES.blitz });
    let loadedSnapshot = null;
    const app = {
      game: {},
      camera: { x: 40, y: 40, zoom: 1 },
      match,
      world: match.world,
      lockstep: null,
      input: { groups: new Map(), camBookmarks: new Map() },
      sound: { play() {} },
      startGame(restored) { loadedSnapshot = restored; },
    };
    const saves = createSaveController(app);
    assert.equal(saves.quickSaveMatch(true, 'slot1'), true);
    assert.equal(saves.quickLoadMatch('slot1'), true);
    assert.ok(loadedSnapshot && loadedSnapshot.match?.world);
    assert.equal(blitzBtn.classList.contains('active'), true);
    assert.equal(riverBtn.classList.contains('active'), true);
    assert.equal(moreModes.getAttribute('open'), '');

    // 2) ArenaLobby: hydrates 3 games from /api/arena/games & submits gameId='star-rift' on preset click
    const postedBodies = [];
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith('/api/arena/health')) return { ok: true, json: async () => ({ ok: true }) };
      if (u.endsWith('/api/arena/games')) {
        return {
          ok: true,
          json: async () => ({
            games: [
              { id: 'red-alert', title: '经典红警', titleEn: 'Red Alert' },
              { id: 'star-rift', title: '星渊裂隙', titleEn: 'Star Rift' },
              { id: 'dune-rts', title: '沙丘边境', titleEn: 'Dune Frontier' },
            ],
          }),
        };
      }
      if (u.endsWith('/api/arena/matches') && init.method === 'POST') {
        const body = JSON.parse(init.body);
        postedBodies.push(body);
        return { ok: true, json: async () => ({ id: 'SR01', gameId: body.gameId, seats: [] }) };
      }
      if (u.endsWith('/api/arena/matches')) return { ok: true, json: async () => ({ matches: [] }) };
      return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
    };
    const arenaLobby = setupArenaLobby({});
    await arenaLobby.refreshMatches();
    assert.match(els.arenaGameSel.innerHTML, /value="dune-rts"/);
    assert.match(els.arenaGameSel.innerHTML, /value="star-rift"/);
    els.arenaGameSel.value = 'star-rift';
    await presetBtn.onclick();
    arenaLobby.close();
    assert.equal(postedBodies.length, 1);
    assert.equal(postedBodies[0].gameId, 'star-rift');
    assert.equal(postedBodies[0].modeKey, 'rift');
  } finally {
    globalThis.document = origDoc;
    globalThis.fetch = origFetch;
    globalThis.localStorage = origStorage;
  }
});

test('Phase 5.3: Apex AA balance, zombie RUNNING room reaper, S-tier TTS preemption & async atomic persistence', async () => {
  // 1) Apex opening anti-air balance
  const apexMatch = createMatch({ seed: 55004, map: 'plains', mode: GAME_MODES.apex });
  const blueBlds = apexMatch.world.buildingsOf('player').map(b => b.type);
  const redBlds = apexMatch.world.buildingsOf('enemy').map(b => b.type);
  const blueUnits = apexMatch.world.unitsOf('player').map(u => u.type);
  assert.ok(blueBlds.includes('sam'), 'Apex Blue must start with SAM AA defense');
  assert.ok(redBlds.includes('sam'), 'Apex Red must start with SAM AA defense');
  assert.ok(blueUnits.includes('ghost') && blueUnits.includes('reaper'), 'Apex Blue must have ghost + reaper AA coverage');

  // 2) Zombie idle RUNNING stepMode room is reaped cleanly when hitting activeMatchCap=1
  const mgr = createArenaManager({ maxActiveMatches: 1 });
  try {
    const r1 = mgr.createMatchRoom({ preset: 'agent_vs_agent', stepMode: true, autoStart: true, seed: 55005 });
    r1.createdAt = Date.now() - 40 * 60 * 1000;
    for (const s of r1.seatMeta) s.lastActWallMs = r1.createdAt;
    const r2 = mgr.createMatchRoom({ preset: 'agent_vs_agent', stepMode: true, seed: 55006 });
    assert.notEqual(r2.id, r1.id);
    assert.equal(mgr.getMatchRoom(r1.id), null, 'Abandoned idle RUNNING room must be reaped');
  } finally {
    mgr.destroyAll();
  }

  // 3) S-tier priority=4 climax voice preempts slow queued priority=2 chatter
  const mgr2 = createArenaManager({ maxActiveMatches: 2 });
  try {
    const room = mgr2.createMatchRoom({ preset: 'agent_vs_agent', stepMode: true, seed: 55007 });
    const aired = [];
    let releaseLow = null;
    const mockTts = {
      synthesize({ text }) {
        if (text.includes('慢吞吞')) {
          return new Promise(resolve => { releaseLow = () => resolve({ clipId: 'low1', durationSec: 2.0 }); });
        }
        return Promise.resolve({ clipId: 'high1', durationSec: 2.2 });
      },
    };
    emitAnchorLine(room, { source: 'llm', priority: 2, textZh: '慢吞吞的常规运营播报' }, {
      ttsService: mockTts,
      onAnchorVoice: (_r, e) => aired.push(e.clipId),
    });
    emitAnchorLine(room, { source: 'llm', priority: 4, textZh: '核弹降临绝地反杀高潮！' }, {
      ttsService: mockTts,
      onAnchorVoice: (_r, e) => aired.push(e.clipId),
    });
    releaseLow?.();
    await room.audience._voiceChain;
    assert.deepEqual(aired, ['high1'], 'S-tier priority=4 climax must preempt slow queued priority=2 voice line');
  } finally {
    mgr2.destroyAll();
  }

  // 4) Non-blocking async atomic persistence for leaderboard & anchor memory stores
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-p5-store-'));
  try {
    const lbFile = path.join(tmpDir, 'lb.json');
    const memFile = path.join(tmpDir, 'mem.json');
    const lb = createPersistentLeaderboardStore(lbFile);
    const mem = createPersistentAnchorMemoryStore(memFile);
    await lb.flushAsync();
    await mem.flushAsync();
    assert.equal(fs.existsSync(lbFile), true);
    assert.equal(fs.existsSync(memFile), true);
    assert.equal(JSON.parse(fs.readFileSync(lbFile, 'utf8')).totalMatches, 0);
    assert.equal(JSON.parse(fs.readFileSync(memFile, 'utf8')).episodesCast, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
