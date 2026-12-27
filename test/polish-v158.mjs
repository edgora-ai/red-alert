import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

test('V158: [Alt+P] toggles ON HOLD on selected producer or active frontline build queue without losing unit selection', () => {
  const { world } = createMatch({ mode: 'classic', map: 'standard', seed: 15801 });
  world.credits.player = 8000;
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const tank = world.addUnit('player', 'cheetah', yard.x + 5, yard.y + 5);
  assert.equal(world.issueCommand('player', { type: 'produce', item: 'power' }), true);

  const input = Object.create(Input.prototype);
  input.world = world;
  input.game = { selection: new Set([tank.id]), userPlay: false, paused: false };
  input.keys = new Set();
  input.sound = { play() {}, unlock() {} };
  input.selectedBuildings = Input.prototype.selectedBuildings.bind(input);

  // Unit selected on frontline (no building selected) -> [Alt+P] pauses active queued Construction Yard!
  input.onKey({ key: 'p', code: 'KeyP', altKey: true, preventDefault() {} }, true);
  assert.equal(yard.prodPaused, true, 'Alt+P pauses active Construction Yard from frontline');
  assert.equal(input.game.selection.has(tank.id), true, 'frontline unit selection stays intact');

  // Press [Alt+P] again -> resumes Construction Yard cleanly!
  input.onKey({ key: 'p', code: 'KeyP', altKey: true, preventDefault() {} }, true);
  assert.equal(yard.prodPaused, false, 'second Alt+P resumes paused Construction Yard');
});

test('V158: PRO_CHORD_SHORTCUTS documents Alt+P & EN/ZH manuals stay synced with zero EN CJK', () => {
  assert.ok(PRO_CHORD_SHORTCUTS.some(c => /Alt\+P/.test(c.keys)), 'PRO_CHORD_SHORTCUTS lists Alt+P');
  const enHtml = helpManualHtml('en');
  assert.equal(CJK_RE.test(enHtml), false, 'EN Field Manual has zero CJK leaks');
  assert.match(enHtml, /Alt\+P/, 'EN manual documents Alt+P');
  assert.match(enHtml, /Subgroup Breadcrumb/i, 'EN manual documents Tab subgroup breadcrumb');
  assert.match(enHtml, /Field Hospital/i, 'EN manual documents Field Hospital routing');

  const zhHtml = helpManualHtml('zh');
  assert.match(zhHtml, /Alt\+P/, 'ZH manual documents Alt+P');
  assert.match(zhHtml, /面包屑/, 'ZH manual documents Tab breadcrumb');
});
