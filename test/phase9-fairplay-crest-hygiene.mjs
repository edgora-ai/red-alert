// Phase 9 Behavioral Tests — Fair Play Competitive Toggle, 500-Merit Gilded Prestige Crest (Lobby & Debrief),
// AI Fog-of-War Fairness on Easy/Normal (SAM / AA / Heavy Counter / Hijack) & Zero Private IP / Personal Path Leaks

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { Commander } from '../src/sim/ai.js';
import {
  loadCareer, saveCareer, setFairMode, purchaseMeritUnlock,
  exportCommanderProfile, importCommanderProfile,
} from '../src/meta/progression.js';
import { createCareerController } from '../src/app/careerAndKeybinds.js';
import { renderDebriefOverlay } from '../src/ui/hudModes.js';

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

function makeFakeEl(tag = 'div', attrs = {}) {
  const cls = new Set(attrs.classes || []);
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    dataset: {},
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    style: {},
    open: false,
    classList: {
      add: (...c) => c.forEach(x => cls.add(x)),
      remove: (...c) => c.forEach(x => cls.delete(x)),
      toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (on ? cls.add(c) : cls.delete(c))),
      contains: c => cls.has(c),
    },
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
  return el;
}

test('Phase 9.1: Fair Play Competitive Mode persists, survives profile backup/restore & updates Career UI badge', () => {
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  try {
    const store = makeMemoryStorage();
    globalThis.localStorage = store;
    assert.equal(loadCareer(store).fairMode, false, 'Fair Play defaults to off');

    const resOn = setFairMode(true, store);
    assert.equal(resOn.ok, true);
    assert.equal(resOn.fairMode, true);
    assert.equal(loadCareer(store).fairMode, true);

    // Profile export/import round-trip preserves fairMode
    const code = exportCommanderProfile(store);
    const dst = makeMemoryStorage();
    const imp = importCommanderProfile(code, dst);
    assert.equal(imp.ok, true);
    assert.equal(loadCareer(dst).fairMode, true, 'Profile backup/restore preserves fairMode');

    // CareerController renders Fair Play toggle & updates #careerBadge
    const els = {
      careerBadge: makeFakeEl('button'),
      careerDialog: makeFakeEl('dialog'),
      careerTalents: makeFakeEl('div'),
      careerSummary: makeFakeEl('div'),
      careerMerit: makeFakeEl('span'),
      resetTalentsBtn: makeFakeEl('button'),
      careerCampaigns: makeFakeEl('div'),
      careerSurvival: makeFakeEl('div'),
      careerMedalsGrid: makeFakeEl('div'),
    };
    globalThis.document = {
      body: makeFakeEl('body'),
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: tag => makeFakeEl(tag),
    };
    const ctrl = createCareerController({ game: {}, sound: { play() {}, unlock() {} } });
    ctrl.renderCareerDialog();
    ctrl.syncCareerBadge();
    assert.ok(els.careerTalents.innerHTML.includes('data-fair-toggle'), 'Career dialog renders Fair Play toggle');
    assert.equal(els.careerBadge.classList.contains('is-fair-mode'), true);
    assert.ok(els.careerBadge.textContent.includes('⚖'), 'Career badge displays Fair Play scale icon');

    setFairMode(false, store);
    ctrl.syncCareerBadge();
    assert.equal(els.careerBadge.classList.contains('is-fair-mode'), false);
  } finally {
    globalThis.document = origDoc;
    globalThis.localStorage = origLS;
  }
});

test('Phase 9.2: 500-Merit Gilded Prestige Commander Crest (sink_ace_skin) renders in BOTH Lobby & Debrief', () => {
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  try {
    const store = makeMemoryStorage();
    globalThis.localStorage = store;
    const base = loadCareer(store);
    base.merit = 600;
    saveCareer(base, store);

    // Before purchasing: Debrief crest is NOT gilded
    const m = createMatch({ seed: 92001, map: 'standard', mode: GAME_MODES.classic });
    m.world.winner = m.world.teamOf('player');
    const mkUi = () => ({
      el: {
        overlay: makeFakeEl('div'),
        overlayCrest: makeFakeEl('div'),
        overlaySub: makeFakeEl('div'),
        overlayText: makeFakeEl('div'),
        overlayRank: null,
        overlayMerit: null,
        overlayMedals: makeFakeEl('div'),
        debriefCards: makeFakeEl('div'),
        statsGrid: makeFakeEl('div'),
      },
      scoreboard: { renderDebrief() {} },
    });
    const uiBefore = mkUi();
    renderDebriefOverlay(uiBefore, m.world);
    assert.ok(!uiBefore.el.overlayCrest.className.includes('crest-gilded'), 'Unowned crest is not gilded');

    // Purchase 500-Merit Gilded Commander Crest
    const buy = purchaseMeritUnlock('sink_ace_skin', store);
    assert.equal(buy.ok, true);
    assert.equal(buy.cost, 500);

    // After purchasing: Debrief crest gets crest-gilded + gilded star pip!
    const uiAfter = mkUi();
    renderDebriefOverlay(uiAfter, m.world);
    assert.ok(uiAfter.el.overlayCrest.className.includes('crest-gilded'), 'Owned sink_ace_skin renders crest-gilded in Debrief');
    assert.ok(uiAfter.el.overlayCrest.innerHTML.includes('crest-gilded-pip'), 'Owned sink_ace_skin adds gilded crown pip in Debrief');

    // Lobby badge also renders gilded
    const badge = makeFakeEl('button');
    globalThis.document = {
      body: makeFakeEl('body'),
      getElementById: id => (id === 'careerBadge' ? badge : null),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const ctrl = createCareerController({ game: {}, sound: {} });
    ctrl.syncCareerBadge();
    assert.equal(badge.classList.contains('is-gilded'), true, 'Owned sink_ace_skin renders gilded Lobby badge');
    assert.ok(badge.textContent.startsWith('✨ '), 'Lobby badge displays gilded sparkle prefix');
  } finally {
    globalThis.document = origDoc;
    globalThis.localStorage = origLS;
  }
});

test('Phase 9.3: Normal AI respects Fog of War for SAM counter-air & engineer hijacking (no unscouted maphack)', () => {
  const m = createMatch({ seed: 93001, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'normal');
  const eYard = w.buildingsOf('enemy')[0];
  // Give enemy AI radar, power margin & core buildings and advance past opening BUILD_ORDER so nextBuilding() reaches SAM logic
  w.addBuilding('enemy', 'refinery', Math.max(2, eYard.tx - 5), eYard.ty);
  w.addBuilding('enemy', 'barracks', Math.max(2, eYard.tx - 5), Math.min(w.h - 4, eYard.ty + 4));
  w.addBuilding('enemy', 'factory', Math.max(2, eYard.tx - 9), eYard.ty);
  w.addBuilding('enemy', 'radar', Math.max(2, eYard.tx - 9), Math.min(w.h - 4, eYard.ty + 4));
  w.power.enemy = { supply: 240, demand: 60, low: false };
  ai.bi = 999;
  w.credits.enemy = 8000;

  // Spawn a hidden Allied Ghost drone deep inside player base (far from enemy sight)
  const pYard = w.buildingsOf('player')[0];
  const hiddenAir = w.addUnit('player', 'ghost', pYard.x, pYard.y);
  w.tickCount++;
  const pickHidden = ai.nextBuilding();
  assert.notEqual(pickHidden, 'sam', 'Normal AI does NOT maphack unscouted air units in fog to build SAM');

  // Once the Allied air unit enters enemy vision range, Normal AI reacts legitimately with SAM!
  hiddenAir.x = eYard.x - 2;
  hiddenAir.y = eYard.y + 2;
  w.tickCount++;
  const pickSeen = ai.nextBuilding();
  assert.equal(pickSeen, 'sam', 'Normal AI legitimately builds SAM once enemy air enters sight');

  // Engineer hijack also respects fog on Normal AI: unscouted disabled tank in empty NW corner (dist 10 > engineer sight 4) isn't hijacked blindly
  const eng = w.addUnit('enemy', 'engineer', 12, 12);
  const crippledTank = w.addUnit('player', 'prism', 22, 12); // cost $1200 >= 1100, dist 10 (<= 14 hijack scan, > 4 engineer sight!)
  crippledTank.hp = Math.round(crippledTank.maxHp * 0.25);
  crippledTank.stun = 60;
  // Clear neutral outposts so tryCapture reaches hijack logic
  for (const b of [...w.entities.values()]) {
    if (b.kind === 'building' && b.side === 'neutral') w.entities.delete(b.id);
  }
  w.tickCount++;
  ai.tryCapture();
  assert.notEqual(eng.order?.type, 'hijack', 'Normal AI engineer does NOT walk into fog to hijack an unseen tank');

  // Move crippled tank inside engineer sight radius (dist 3 <= sight 4) -> engineer hijacks legitimately!
  crippledTank.x = 15;
  crippledTank.y = 12;
  w.tickCount++;
  ai.tryCapture();
  assert.equal(eng.order?.type, 'hijack', 'Normal AI engineer hijacks crippled tank once legitimately spotted');
});

test('Phase 9.4: Production codebase has ZERO leaked personal paths (/Users/ahoo) or private LAN GPU IPs (192.168.4.12)', () => {
  const walk = dir => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(?:js|mjs|html|css|json)$/i.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const rootDir of ['src', 'server', 'scripts', 'packages', 'games', 'apps']) {
    for (const file of walk(rootDir)) {
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(!text.includes('/Users/ahoo'), `Personal macOS path leaked in ${file}`);
      assert.ok(!text.includes('192.168.4.12'), `Private LAN IP leaked in ${file}`);
    }
  }
});
