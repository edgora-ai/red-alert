import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, GAME_MODES, UNITS } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V111-1: Construction Yard [D] repacks into MCV preserving HP ratio, refunding queue/placing & freeing 3x3 footprint', () => {
  const w = createSkirmish(11101, 'plains', GAME_MODES.classic);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(yard, 'player starts with Construction Yard');
  const startCredits = w.credits.player;

  // Damage yard to 50%, queue a Power Plant, and hold a ready Barracks in placing
  yard.hp = Math.round(yard.maxHp * 0.5);
  yard.queue = ['power'];
  w.sides.player.placing = 'barracks';
  const yTx = yard.tx, yTy = yard.ty;

  w.issueCommand('player', { type: 'deploy', ids: [yard.id] });

  assert.equal(w.entities.has(yard.id), false, 'old Construction Yard removed');
  assert.equal(w.bgrid[w.idx(yTx + 1, yTy + 1)], -1, '3x3 footprint cleared in bgrid');
  assert.equal(w.sides.player.placing, null, 'pending placing cleared');
  assert.equal(w.credits.player, startCredits + BUILDINGS.power.cost + BUILDINGS.barracks.cost, 'queued and placing costs refunded');

  const mcv = w.unitsOf('player').find(u => u.type === 'mcv');
  assert.ok(mcv, 'packed MCV unit spawned');
  assert.equal(mcv.hp, Math.round(UNITS.mcv.hp * 0.5), 'MCV inherits exact 50% HP ratio (no free heal exploit)');

  // Unpack MCV right back into Construction Yard — still preserves 50% HP ratio!
  w.issueCommand('player', { type: 'deploy', ids: [mcv.id] });
  const newYard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(newYard, 'MCV cleanly redeploys into Construction Yard');
  assert.equal(newYard.hp, Math.round(newYard.maxHp * (mcv.hp / mcv.maxHp)), 'redeployed Yard preserves HP ratio');
});

test('V111-2: Star Rift mode protects last Construction Yard from repacking & EN messages have zero CJK', () => {
  const w = createSkirmish(11102, 'plains', GAME_MODES.rift);
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  w.issueCommand('player', { type: 'deploy', ids: [yard.id] });
  assert.equal(w.entities.has(yard.id), true, 'last Yard stays deployed in Star Rift mode');

  for (const zh of [
    '🚛 建造厂已打包为机动基地车！可转移至新矿区后按 D 重新展开',
    '星核模式需保留至少一座建造厂用于白隼复活',
  ]) {
    assert.ok(!HAS_CJK.test(locText(zh, true)), `EN leak for: ${zh}`);
  }
});
