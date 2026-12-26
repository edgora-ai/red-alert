import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { buildHoverCardData, formatDockMultiStatus } from '../src/render/ui.js';

test('V262: Hover Card exposes Shatter-Ready Shred x3, Track Cripple & Repairing; Dock Multi-Status shows live AA / No-AA telemetry', () => {
  const { world: w } = createMatch({ seed: 26201, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // 1) Hover card Shatter-Ready + Cripple tags
  const foe = w.addUnit('enemy', 'apoc', yard.x + 8, yard.y + 4);
  foe.shred = 3;
  foe.cripple = 60;
  w.updateFog();
  const enCard = buildHoverCardData(w, foe, true);
  const zhCard = buildHoverCardData(w, foe, false);
  assert.ok(enCard.tags.some(t => /Shatter Ready/.test(t.text)), 'EN hover card announces Shatter Ready at Shred x3');
  assert.ok(enCard.tags.some(t => /Crippled/.test(t.text)), 'EN hover card shows Track Cripple seconds');
  for (const t of enCard.tags) assert.equal(/[\u4e00-\u9fff]/.test(t.text), false, `EN tag clean: ${t.text}`);
  assert.ok(zhCard.tags.some(t => /可引爆破甲/.test(t.text)));
  assert.ok(zhCard.tags.some(t => /断履减速/.test(t.text)));

  // Overcharged friendly turret in low power must NOT show false Low Power tag, and repairSelf shows Repairing
  const laser = w.addBuilding('player', 'laser', yard.tx + 5, yard.ty);
  w.power.player.low = true;
  laser.overcharged = 60;
  laser.repairSelf = true;
  const tCard = buildHoverCardData(w, laser, true);
  assert.equal(tCard.tags.some(t => t.text === 'Low Power'), false, 'overcharged turret omits false Low Power tag');
  assert.ok(tCard.tags.some(t => /Repairing/.test(t.text)), 'self-repairing turret displays Repairing tag');

  // 2) Multi-select Dock live AA / No-AA telemetry
  const t1 = w.addUnit('player', 'tyrant', yard.x + 4, yard.y + 6);
  const t2 = w.addUnit('player', 'tyrant', yard.x + 5, yard.y + 6);
  const t3 = w.addUnit('player', 'tyrant', yard.x + 6, yard.y + 6);
  const noAaEn = formatDockMultiStatus(w, [t1, t2, t3], true);
  const noAaZh = formatDockMultiStatus(w, [t1, t2, t3], false);
  assert.ok(noAaEn.meta.includes('No AA') && noAaEn.aaCount === 0, '3+ ground-only tanks warn No AA');
  assert.equal(/[\u4e00-\u9fff]/.test(`${noAaEn.title} ${noAaEn.meta}`), false);
  assert.ok(noAaZh.meta.includes('无防空'));

  const aa = w.addUnit('player', 'hunter', yard.x + 7, yard.y + 6);
  const hasAaEn = formatDockMultiStatus(w, [t1, t2, aa], true);
  assert.ok(hasAaEn.meta.includes('AA 1') && hasAaEn.aaCount === 1, 'mixed army reports AA 1');
});
