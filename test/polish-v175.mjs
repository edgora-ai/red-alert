// V175: 城市堡垒驻军 & 两栖气垫艇载员单兵清单芯片 + 一键选择性单独撤离/卸载 (unloadOne)
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { enterGarrison, embarkUnit } from '../src/sim/garrison.js';
import { buildPassengerChips } from '../src/render/ui.js';

const CJK = /[\u4e00-\u9fff]/;

test('V175: 气垫登陆艇支持通过 unloadOne 仅卸载工程兵，保留重坦在舱且保留血量与老兵星级', () => {
  const w = createSkirmish(17501, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const hc = w.addUnit('player', 'hovercraft', yard.x + 4, yard.y + 2);
  const tank = w.addUnit('player', 'cheetah', hc.x, hc.y);
  tank.level = 2;
  tank.kills = 4;
  const eng = w.addUnit('player', 'engineer', hc.x, hc.y);
  eng.hp = Math.round(eng.maxHp * 0.5);

  assert.equal(embarkUnit(w, tank, hc), true);
  assert.equal(embarkUnit(w, eng, hc), true);
  assert.equal(hc.cargo.length, 2);

  const paxEn = buildPassengerChips(w, hc, true);
  assert.equal(paxEn.length, 2);
  assert.equal(paxEn[0].type, 'cheetah');
  assert.equal(paxEn[0].level, 2);
  assert.equal(paxEn[1].type, 'engineer');
  assert.ok(paxEn[1].hpPct <= 55);
  assert.equal(CJK.test(paxEn.map(p => p.label).join(' ')), false);

  // 单独卸载索引 1（工程兵），坦克仍留在气垫艇内
  const dropped = w.issueCommand('player', { type: 'unloadOne', id: hc.id, index: 1 });
  assert.ok(dropped && dropped.type === 'engineer' && !dropped.dead);
  assert.equal(hc.cargo.length, 1);
  assert.equal(hc.cargo[0].type, 'cheetah');
});

test('V175: 城市堡垒支持通过 unloadOne 单独撤出伤兵且保留其余驻军，撤空后自动归还中立且敌方清单防穿雾', () => {
  const w = createSkirmish(17502, 'urban', GAME_MODES.classic);
  const yard = w.buildingsOf('player')[0];
  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.x + 5, yard.y);
  const r1 = w.addUnit('player', 'rifle', bunker.x, bunker.y);
  const r2 = w.addUnit('player', 'rocket', bunker.x, bunker.y);
  r2.hp = 40;
  assert.equal(enterGarrison(w, r1, bunker), true);
  assert.equal(enterGarrison(w, r2, bunker), true);
  assert.equal(bunker.side, 'player');

  // 撤出火箭兵（索引 1），步枪兵仍驻守并维持堡垒控制权
  const out1 = w.issueCommand('player', { type: 'unloadOne', id: bunker.id, index: 1 });
  assert.ok(out1 && out1.type === 'rocket' && Math.round(out1.hp) === 40);
  assert.equal(bunker.garrison.length, 1);
  assert.equal(bunker.side, 'player');

  // 撤出最后一名步枪兵（索引 0），堡垒自动恢复中立
  const out0 = w.issueCommand('player', { type: 'unloadOne', id: bunker.id, index: 0 });
  assert.ok(out0 && out0.type === 'rifle');
  assert.equal(bunker.garrison.length, 0);
  assert.equal(bunker.side, 'neutral');

  // 敌方堡垒驻军清单严格防穿雾
  const foeR = w.addUnit('enemy', 'rifle', bunker.x, bunker.y);
  enterGarrison(w, foeR, bunker);
  assert.deepEqual(buildPassengerChips(w, bunker, true), [], 'Hostile bunker passenger manifest must remain fog-safe');
});
