import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { formatHvFeedEntry } from '../src/render/drama.js';
import { buildAimBannerData, layoutTopLeftHud } from '../src/render/ui.js';

test('V213: high-value kill-feed (hvKill/bridge/hijack/protocol) respects Fog-of-War & EN i18n, and formation drag exposes live Flank-Arc banner', () => {
  const { world: w } = createMatch({ seed: 21301, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });

  // 1) Killing an enemy flagship emits hvKill; killing a basic rifleman does NOT spam hvKill
  const rifle = w.addUnit('enemy', 'rifle', 70, 70);
  w.events.length = 0;
  w.killEntity(rifle, null);
  assert.equal(w.events.some(e => e.type === 'hvKill'), false, 'basic rifleman kill does not emit hvKill');

  const apoc = w.addUnit('enemy', 'apoc', 72, 72);
  w.events.length = 0;
  w.killEntity(apoc, null);
  const hvEvt = w.events.find(e => e.type === 'hvKill');
  assert.ok(hvEvt, 'flagship Apoc kill emits hvKill');
  assert.equal(hvEvt.victimType, 'apoc');

  // 2) Fog-of-War check: unseen enemy hvKill in black fog returns null; revealed tile or allied killer formats cleanly with zero CJK in EN
  w.fog.fill(0);
  const hiddenEntry = formatHvFeedEntry(hvEvt, w, true);
  assert.equal(hiddenEntry, null, 'enemy hvKill in unexplored fog must not leak');

  const revealedEvt = { ...hvEvt, killerSide: 'player' };
  const enEntry = formatHvFeedEntry(revealedEvt, w, true);
  assert.ok(enEntry && enEntry.text.includes('Destroyed'), 'allied killer hvKill formats cleanly in EN');
  assert.equal(/[\u4e00-\u9fff]/.test(enEntry.text), false, 'EN hvFeed kill text has zero CJK');
  assert.ok(enEntry.focus && Number.isFinite(enEntry.focus.x), 'focus coordinates provided for visible/allied kill');

  // Bridge collapse & protocol formatting in EN
  const brEntry = formatHvFeedEntry({ type: 'bridgeCollapse', x: 30, y: 48, drowned: 2, bridgeId: 0 }, w, true);
  assert.ok(brEntry && /Bridge Down.*2 Drowned/.test(brEntry.text) && !/[\u4e00-\u9fff]/.test(brEntry.text));
  const protoEntry = formatHvFeedEntry({ type: 'doctrineProtocol', protocol: 'prism_overdrive', side: 'player', x: 20, y: 20 }, w, true);
  assert.ok(protoEntry && protoEntry.focus && !/[\u4e00-\u9fff]/.test(protoEntry.text));

  // Unseen enemy doctrineProtocol in black fog must not leak
  const enemyProtoHidden = formatHvFeedEntry({ type: 'doctrineProtocol', protocol: 'tesla_surge', side: 'enemy', x: 75, y: 75 }, w, true);
  assert.equal(enemyProtoHidden, null, 'enemy doctrineProtocol in black fog must not leak');

  // 3) Live #aimBanner formation readout for Line / Flank-Arc / Attack-Move
  const fakeGame = {
    formationDrag: { x0: 20, y0: 20, x1: 28, y1: 20, mode: 'move', arc: true, facing: 0, slots: [{ x: 20, y: 20, tier: 0 }, { x: 24, y: 20, tier: 0 }, { x: 28, y: 20, tier: 0 }] },
  };
  const arcEn = buildAimBannerData(w, fakeGame, null, true);
  assert.equal(arcEn?.mode, 'formation');
  assert.equal(arcEn?.tone, 'warn');
  assert.match(arcEn?.title, /FLANK-ARC FORMATION/);
  assert.equal(arcEn?.badge, '3 UNITS');
  assert.equal(/[\u4e00-\u9fff]/.test(`${arcEn.title} ${arcEn.badge} ${arcEn.hint}`), false);

  fakeGame.formationDrag.mode = 'attackmove';
  const atkArcZh = buildAimBannerData(w, fakeGame, null, false);
  assert.equal(atkArcZh?.tone, 'danger');
  assert.match(atkArcZh?.title, /包抄弧阵.*攻击移动/);

  // 4) layoutTopLeftHud stacks #hvFeed cleanly below #alertStrip & #comboToast
  const mkEl = (h) => ({ hidden: false, offsetHeight: h, offsetWidth: 220, style: {}, classList: { contains: () => false } });
  const els = {
    canvasWrap: { clientWidth: 1030, clientHeight: 674 },
    alertStrip: mkEl(46),
    comboToast: mkEl(48),
    hvFeed: mkEl(64),
  };
  const tops = layoutTopLeftHud({ getElementById: id => els[id] || null });
  assert.ok(tops.hvFeed >= tops.comboToast + 48 + 8, `hvFeed (${tops.hvFeed}) sits strictly below comboToast (${tops.comboToast})`);

  // 5) Audio & Renderer wiring checks
  assert.match(fs.readFileSync('src/data/audioEventRules.js', 'utf8'), /\bhvKill\(/);
  assert.match(fs.readFileSync('src/render/renderer.js', 'utf8'), /formationArcLine/);
});
