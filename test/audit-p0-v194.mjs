// V194: P0 retreat_repair 语音可达性 + 720p 顶栏/底坞无裁切样式检查 + 战地手册 V194 同步
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { retreatDamagedUnits } from '../src/sim/combatTactics.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V194-1: retreatDamagedUnits 不再产生抢占语音冷却的同帧 move 事件，确保 retreat_repair 语音可达', () => {
  const w = createSkirmish(19401, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const tank = w.addUnit('player', 'cheetah', yard.x + 8, yard.y - 4);
  tank.hp = Math.round(tank.maxHp * 0.3);
  w.events.length = 0;

  const ok = retreatDamagedUnits(w, 'player', [tank.id]);
  assert.equal(ok, true);
  assert.equal(w.events.some(ev => ev.type === 'move'), false, 'No competing same-tick move event suppresses retreat_repair voice');
  assert.equal(w.events.some(ev => ev.type === 'retreatRepair'), true, 'retreatRepair event emitted cleanly');

  const audioRulesSrc = fs.readFileSync(new URL('../src/data/audioEventRules.js', import.meta.url), 'utf8');
  assert.ok(audioRulesSrc.includes("playVoice('retreat_repair', { urgent: true })"), 'retreat_repair voice plays urgently on Alt+R');
});

test('V194-2: battle.css 修复 #dockTitle -> #dockUnit 并约束 1280×720 顶栏 #advisorPill 与展开底坞', () => {
  const css = fs.readFileSync(new URL('../css/battle.css', import.meta.url), 'utf8');
  assert.equal(css.includes('#dockTitle'), false, 'Dead #dockTitle selector replaced by #dockUnit');
  assert.ok(css.includes('#cmdDock.pro-open #dockUnit'), 'Compact #dockUnit styling active in pro-open');
  assert.ok(css.includes('#advisorPill {') && css.includes('max-width: 192px'), '720p #advisorPill constrained so #gearBtn stays inside viewport');

  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.match(enHtml, /V(19[4-9]|[2-9]\d\d)/);
  assert.equal(CJK.test(enHtml), false);
  assert.match(zhHtml, /V(19[4-9]|[2-9]\d\d)/);
  assert.ok(zhHtml.includes('V100 黄金版') && zhHtml.includes('V150 黄金里程碑'));
});
