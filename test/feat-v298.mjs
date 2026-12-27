import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('V298: collectTacticalAlerts surfaces protocolReady for charged Sub-Faction Field Protocol and clears once cast, with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 29801, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false), doctrine: 'prism_div' });

  // Cooling down -> not shown
  w.doctrineCd.player = 300;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'protocolReady'), false);

  // Charged -> protocolReady appears cleanly in EN & ZH
  w.doctrineCd.player = 0;
  const enAl = collectTacticalAlerts(w, true).find(a => a.kind === 'protocolReady');
  assert.ok(enAl, 'Expected protocolReady alert when doctrine protocol charged');
  assert.ok(enAl.label.includes('READY') && enAl.sub.includes('[Alt+Q]'));
  assert.equal(/[\u4e00-\u9fff]/.test(enAl.label + enAl.sub), false, 'EN protocolReady zero CJK');

  const zhAl = collectTacticalAlerts(w, false).find(a => a.kind === 'protocolReady');
  assert.ok(zhAl.label.includes('就绪'));

  // Casting doctrineProtocol consumes cooldown & clears alert
  w.issueCommand('player', { type: 'doctrineProtocol' });
  assert.ok((w.doctrineCd.player || 0) > 0, 'Casting doctrine protocol puts it on cooldown');
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'protocolReady'), false, 'protocolReady clears after casting');
});
