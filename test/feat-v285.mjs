import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('V285: collectTacticalAlerts surfaces Priority-0 incomingStrike alert for hostile Nuke/Ion with at-risk count and zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 28501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // Friendly strike must NOT trigger hostile incomingStrike danger alert (uses real world.strikes `t` countdown field)
  w.strikes.push({ side: 'player', kind: 'ion', x: yard.x + 20, y: yard.y + 20, r: 4.5, t: 3 * TICK_RATE });
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'incomingStrike'), false);

  // Hostile nuke targeting player's base with 2 friendly units inside blast zone
  const u1 = w.addUnit('player', 'prism', yard.x + 3.0, yard.y + 3.0);
  const u2 = w.addUnit('player', 'tyrant', yard.x + 4.2, yard.y + 3.5);
  w.strikes.push({ side: 'enemy', kind: 'nuke', x: yard.x + 3.5, y: yard.y + 3.2, r: 5.2, t: Math.round(3.4 * TICK_RATE) });

  const alertsEn = collectTacticalAlerts(w, true);
  assert.equal(alertsEn[0]?.kind, 'incomingStrike', 'incomingStrike must be Priority-0 first alert');
  assert.equal(alertsEn[0].isIon, false);
  assert.ok(alertsEn[0].atRisk >= 2 && alertsEn[0].ids.includes(u1.id) && alertsEn[0].ids.includes(u2.id));
  assert.ok(alertsEn[0].label.includes('NUKE INBOUND 3.4s'));
  assert.equal(/[\u4e00-\u9fff]/.test(alertsEn[0].label + alertsEn[0].sub), false, 'EN incomingStrike zero CJK');

  const alertsZh = collectTacticalAlerts(w, false);
  assert.ok(alertsZh[0].label.includes('核弹来袭'));
});
