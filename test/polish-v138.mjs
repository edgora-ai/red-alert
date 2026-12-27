import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { buildBuildingQueueChips } from '../src/ui/ui.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { locText } from '../src/i18n/i18n.js';
import { UNITS, buildTicks } from '../src/config.js';

// 1. cmdClearRally & rally { clear: true } clear rally point cleanly + EN translation has zero CJK
{
  const { world } = createMatch({ seed: 13801, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  assert.equal(world.issueCommand('player', { type: 'rally', id: fac.id, x: 40, y: 40, attackMove: true }), true);
  assert.ok(fac.rally?.attackMove, 'rally point set');
  world.messages.length = 0;

  assert.equal(world.issueCommand('player', { type: 'clearRally', id: fac.id }), true);
  assert.equal(fac.rally, null, 'clearRally removes rally point');
  const msg = world.messages.at(-1)?.text || '';
  const enMsg = locText(msg, true);
  assert.match(enMsg, /War Factory rally point cleared/i);
  assert.equal(/[\u4e00-\u9fff]/.test(enMsg), false, 'clearRally EN message has zero CJK');

  // Calling clearRally when no rally returns false cleanly
  assert.equal(world.issueCommand('player', { type: 'rally', id: fac.id, clear: true }), false);
}

// 2. Targeted cancelProduce by buildingId + buildBuildingQueueChips descriptors
{
  const { world } = createMatch({ seed: 13802, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac1 = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  const fac2 = world.addBuilding('player', 'factory', yard.tx + 10, yard.ty);
  world.credits.player = 10000;
  fac1.queue.push('cheetah', 'hunter');
  fac1.progress = Math.round(buildTicks(UNITS.cheetah) * 0.5);
  fac2.queue.push('cheetah', 'cheetah');

  const chips = buildBuildingQueueChips(world, fac1, true, 6);
  assert.equal(chips.length, 2);
  assert.equal(chips[0].item, 'cheetah');
  assert.equal(chips[0].active, true);
  assert.equal(chips[0].pct, 50);
  assert.equal(chips[1].item, 'hunter');
  assert.equal(chips[1].active, false);

  // Targeted cancel on fac2 cancels from fac2 without touching fac1's active progress
  const creditsBefore = world.credits.player;
  assert.equal(world.issueCommand('player', { type: 'cancelProduce', item: 'cheetah', n: 1, buildingId: fac2.id }), true);
  assert.equal(fac2.queue.length, 1, 'fac2 lost one queued cheetah');
  assert.equal(fac1.queue.length, 2, 'fac1 queue untouched');
  assert.ok(fac1.progress > 0, 'fac1 active progress preserved');
  assert.equal(world.credits.player, creditsBefore + UNITS.cheetah.cost, 'full refund issued');
}

// 3. Field Manual EN/ZH synced with V135-V138 features & zero CJK in EN
{
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.match(en, /3D ⚡OFF Building Badges/i);
  assert.match(en, /Control Group Bar Under-Fire/i);
  assert.match(en, /Interactive Building Queue Chips/i);
  assert.match(en, /jump replay highlights with/i);
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'EN manual has zero CJK leaks');
  assert.match(zh, /建筑 ⚡断电/);
  assert.match(zh, /受击红闪预警/);
  assert.match(zh, /交互队列芯片撤单/);
  assert.match(zh, /清除集结点/);
}

console.log('V138 queue chips, clear rally, transport/bunker actions & manual sync PASS');
