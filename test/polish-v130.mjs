import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { buildEfficiencyCompareHtml, resultTable } from '../src/ui/scoreboard.js';
import { setLang } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V130: AI smart load-shed & auto-restore, debrief efficiency comparison & Field Manual sync', () => {
  const w = createSkirmish(13001, 'plains', GAME_MODES.classic);
  const aiYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  const aiRadar = w.addBuilding('enemy', 'radar', aiYard.tx - 5, aiYard.ty);
  const aiCoil = w.addBuilding('enemy', 'tesla', aiYard.tx - 5, aiYard.ty + 3);
  w.tick();
  assert.equal(w.power.enemy.low, true, 'AI base in low power');

  // Threaten AI base with a player tank -> Normal AI smartly sheds Radar to keep Tesla Coil online!
  w.addUnit('player', 'cheetah', aiYard.x - 10, aiYard.y);
  const ai = new Commander(w, 'enemy', 'normal');
  ai.managePowerGrid();
  assert.equal(aiRadar.poweredOff, true, 'AI shed non-defense Radar during assault');
  assert.ok(!aiCoil.poweredOff, 'AI kept Tesla Coil online');
  assert.equal(w.power.enemy.low, false, 'AI base grid restored immediately');

  // AI nextBuilding accounts for offlineDrain so it STILL prioritizes a Power Plant!
  assert.ok(['power', 'npower'].includes(ai.nextBuilding()), `AI must build power to restore shed structures, got: ${ai.nextBuilding()}`);

  // Once AI gets surplus power, managePowerGrid auto-restores Radar!
  w.addBuilding('enemy', 'npower', aiYard.tx - 4, aiYard.ty - 4);
  w.tick();
  ai.managePowerGrid();
  assert.equal(aiRadar.poweredOff, false, 'AI auto-restored Radar after power plant built');

  // Post-match Combat & Macro Efficiency strip renders cleanly in EN (zero CJK) & ZH
  w.tickCount = 3600; // 2 min
  w.stats.player.kills = 14;
  w.stats.player.lost = 5;
  w.stats.player.killsValue = 9800;
  w.stats.player.spent = 6500;
  w.stats.player.mined = 8400;
  w.stats.player.flanks = 3;
  w.stats.player.shatters = 2;

  setLang('en');
  try {
    const html = buildEfficiencyCompareHtml(w, 'player', 'enemy', true);
    assert.ok(!HAS_CJK.test(html), `EN efficiency HTML must have zero CJK: ${html}`);
    assert.ok(html.includes('COMBAT & MACRO EFFICIENCY'));
    assert.ok(html.includes('151%'), 'trade ROI 9800/6500 = 151%');
    assert.ok(html.includes('$4,200'), 'income/min 8400/2 = $4,200');
    assert.ok(html.includes('×5'), 'tactical plays count');
    const rt = resultTable(w);
    assert.ok(rt.includes('debrief-eff') && !HAS_CJK.test(rt), 'full debrief resultTable embeds efficiency strip with zero EN CJK');

    const enManual = helpManualHtml('en');
    assert.ok(!HAS_CJK.test(enManual));
    assert.ok(enManual.includes('Force-Fire Ground Bombardment') && enManual.includes('3D Threat, Repair &amp; Blast Range Rings'));
  } finally {
    setLang('zh');
  }
  const zhManual = helpManualHtml('zh');
  assert.ok(zhManual.includes('强制炮击地面') && zhManual.includes('3D 射程威慑圈') && zhManual.includes('战损转化'));
});
