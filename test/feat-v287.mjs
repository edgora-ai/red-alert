import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('V287: collectTacticalAlerts surfaces surgeReady at 100% Tactical Surge and clears once triggered, with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 28701, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const tank = w.addUnit('player', 'prism', yard.x + 4, yard.y + 4);

  // Below 100% -> no surgeReady alert
  w.rewardsBySide.player.surge = 80;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'surgeReady'), false);

  // At 100% -> surgeReady alert appears (EN zero CJK, ZH localized)
  w.rewardsBySide.player.surge = 100;
  const enAl = collectTacticalAlerts(w, true).find(a => a.kind === 'surgeReady');
  assert.ok(enAl, 'Expected surgeReady alert at 100%');
  assert.ok(enAl.label.includes('TACTICAL SURGE 100%'));
  assert.equal(/[\u4e00-\u9fff]/.test(enAl.label + enAl.sub), false, 'EN surgeReady alert zero CJK');
  const zhAl = collectTacticalAlerts(w, false).find(a => a.kind === 'surgeReady');
  assert.ok(zhAl.label.includes('战术狂热 100%'));

  // Triggering surge applies overclock to army & clears surgeReady alert
  w.issueCommand('player', { type: 'surge' });
  assert.ok(tank.overclock > 0, 'Triggered Tactical Surge overclocks combat army');
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'surgeReady'), false, 'surgeReady alert clears once active');
});
