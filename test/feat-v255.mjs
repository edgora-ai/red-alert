import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectTacticalAlerts } from '../src/render/ui.js';

test('V255: Tactical Alert Strip surfaces priority Harvester-Under-Fire danger & Supply Crate alerts with zero EN CJK leaks', () => {
  const { world: w } = createMatch({ seed: 25501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  for (const h of w.unitsOf('player').filter(u => u.type === 'harvester')) {
    h.hp = h.maxHp; h.lastHitTick = -999; h.flash = 0; h.harvest = { state: 'loading' };
  }
  // Baseline: no harvDanger, no supplyCrate
  w.crates.length = 0;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'harvDanger' || a.kind === 'supplyCrate'), false);

  // Friendly harvester raided + supply crate spawned
  const harv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.x + 5, yard.y + 5);
  harv.lastHitTick = w.tickCount;
  harv.hp = Math.round(harv.maxHp * 0.45);
  w.crates.push({ id: 501, x: yard.x + 14, y: yard.y + 10, kind: 'cash', drop: 0 });

  const enAlerts = collectTacticalAlerts(w, true);
  const zhAlerts = collectTacticalAlerts(w, false);

  const hdEn = enAlerts.find(a => a.kind === 'harvDanger');
  const crEn = enAlerts.find(a => a.kind === 'supplyCrate');
  assert.ok(hdEn && hdEn.tone === 'danger' && hdEn.id === harv.id, 'EN harvester danger alert raised with target id');
  assert.ok(crEn && crEn.tone === 'ok', 'EN supply crate opportunity alert raised');
  for (const a of enAlerts) {
    assert.equal(/[\u4e00-\u9fff]/.test(`${a.label} ${a.sub}`), false, `EN alert clean: ${a.label}`);
  }
  assert.ok(zhAlerts.some(a => a.kind === 'harvDanger' && /矿车/.test(a.label)));
  assert.ok(zhAlerts.some(a => a.kind === 'supplyCrate' && /补给箱/.test(a.label)));
});
