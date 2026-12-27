import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('V281: collectTacticalAlerts surfaces superReady banner for charged Ion Cannon / Tactical Nuke with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 28101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });

  // Not owned yet -> no superReady alert
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'superReady'), false);

  // Owned but cooling down -> no superReady alert
  w.upgrades.player.owned.add('super');
  w.superCd.player = 300;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'superReady'), false);

  // Charged & ready (Allies -> Ion Cannon)
  w.superCd.player = 0;
  const ionEn = collectTacticalAlerts(w, true).find(a => a.kind === 'superReady');
  assert.ok(ionEn, 'Expected superReady alert for charged Ion Cannon');
  assert.equal(ionEn.isNuke, false);
  assert.ok(ionEn.label.includes('ION CANNON READY'));
  assert.equal(/[\u4e00-\u9fff]/.test(ionEn.label + ionEn.sub), false, 'EN superReady alert zero CJK');

  // Soviet faction -> Tactical Nuke
  w.sides.player.faction = 'enemy';
  const nukeEn = collectTacticalAlerts(w, true).find(a => a.kind === 'superReady');
  assert.equal(nukeEn.isNuke, true);
  assert.ok(nukeEn.label.includes('NUKE READY'));
  const nukeZh = collectTacticalAlerts(w, false).find(a => a.kind === 'superReady');
  assert.ok(nukeZh.label.includes('战术核弹就绪'));

  // Suppressed when noSuperweapons mutator active
  w.noSuperweapons = true;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'superReady'), false);
});
