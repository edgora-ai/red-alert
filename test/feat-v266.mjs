import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeControlGroupSummary, buildControlGroupTooltipHtml } from '../src/render/ui.js';

test('V266: Control-Group summary & hover tooltips surface AA/No-AA, Hold-Fire ambush & Scrap Refit counts with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 26601, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  const s1 = w.addUnit('player', 'sniper', yard.x + 4, yard.y + 4);
  const s2 = w.addUnit('player', 'mirage', yard.x + 5, yard.y + 4);
  s1.holdFire = true;
  s2.holdFire = true;
  s2.scrapLevel = 2;

  const t1 = w.addUnit('player', 'tyrant', yard.x + 8, yard.y + 4);
  const t2 = w.addUnit('player', 'tyrant', yard.x + 9, yard.y + 4);
  const t3 = w.addUnit('player', 'prism', yard.x + 10, yard.y + 4);
  const aa = w.addUnit('player', 'hunter', yard.x + 12, yard.y + 4);

  const groups = { '1': [s1.id, s2.id], '2': [t1.id, t2.id, t3.id], '3': [t1.id, aa.id] };
  const summary = computeControlGroupSummary(w, groups, new Set([s1.id, s2.id]), 'player');

  const g1 = summary.find(g => g.k === '1');
  const g2 = summary.find(g => g.k === '2');
  const g3 = summary.find(g => g.k === '3');
  assert.equal(g1.allHoldFire, true, 'all-hold-fire ambush group flagged');
  assert.equal(g1.scrapCnt, 1);
  assert.equal(g2.aaCount, 0);
  assert.equal(g3.aaCount, 1);

  const tip1En = buildControlGroupTooltipHtml(w, '1', groups['1'], true);
  const tip1Zh = buildControlGroupTooltipHtml(w, '1', groups['1'], false);
  assert.ok(tip1En.includes('Hold-Fire 2') && tip1En.includes('Scrap 1'));
  assert.equal(/[\u4e00-\u9fff]/.test(tip1En), false, 'Group 1 EN tooltip zero CJK');
  assert.ok(tip1Zh.includes('静默停火 2') && tip1Zh.includes('废料 1'));

  const tip2En = buildControlGroupTooltipHtml(w, '2', groups['2'], true);
  const tip3En = buildControlGroupTooltipHtml(w, '3', groups['3'], true);
  assert.ok(tip2En.includes('No AA'), '3 ground-only tanks warn No AA in group tooltip');
  assert.ok(tip3En.includes('AA 1'), 'mixed group shows AA 1 in group tooltip');
  assert.equal(/[\u4e00-\u9fff]/.test(tip2En + tip3En), false);
});
