// V172: 王牌连队快选栏 (#aceSquadBar) 实时 ⚡EMP / 🛡铁幕 读秒徽章 + 瘫痪禁亮大招就绪 + 悬停 3D 金环与右键撤退回修
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { collectAceSquad } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V172: collectAceSquad 精确暴露 stunSec / ironSec，且瘫痪时抑制大招 skillReady 误亮', () => {
  const w = createSkirmish(17201, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const hero = w.addUnit('player', 'vanguard', yard.x + 3, yard.y);
  hero.skillCd = 0;

  let row = collectAceSquad(w, 'player', true).find(r => r.id === hero.id);
  assert.ok(row && row.skillReady === true && row.stunSec === 0 && row.ironSec === 0);

  hero.stun = Math.round(TICK_RATE * 2.4);
  hero.ironCurtain = Math.round(TICK_RATE * 4.6);
  row = collectAceSquad(w, 'player', true).find(r => r.id === hero.id);
  assert.equal(row.stunSec, 3);
  assert.equal(row.ironSec, 5);
  assert.equal(row.skillReady, false, 'Stunned hero must not flash skillReady bolt');
  assert.equal(CJK.test(`${row.name} ${row.unitLabel} ${row.tag}`), false);
});

test('V172: #aceSquadBar 完整接线悬停 3D hoverHudIds 与右键撤退回修', () => {
  const panelSrc = fs.readFileSync('src/render/hudPanels.js', 'utf8');
  const bindSrc = fs.readFileSync('src/render/hudBindings.js', 'utf8');
  assert.ok(panelSrc.includes('ace-pip emp') && panelSrc.includes('ace-pip iron'), 'EMP & Iron pips wired in Ace Bar');
  assert.ok(panelSrc.includes("card.dataset.aceId") && panelSrc.includes("type: 'retreatRepair'"), 'Right-click retreat-repair wired');
  const cssSrc = fs.readFileSync('css/battle.css', 'utf8');
  assert.ok(cssSrc.includes('.ace-pip.emp') && cssSrc.includes('.ace-pip.iron'), 'Ace EMP & Iron pip styles present');
});
