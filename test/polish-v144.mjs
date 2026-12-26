import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { getFactionTechTree, buildTechTreeHtml } from '../src/render/techTree.js';

// 1. TechTree computes live ownedCount, queuedCount & building powerDelta accurately
{
  const { world } = createMatch({ seed: 14401, map: 'standard' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const fac = world.addBuilding('player', 'factory', yard.tx + 5, yard.ty);
  world.addBuilding('player', 'factory', yard.tx + 10, yard.ty);
  world.credits.player = 15000;
  world.issueCommand('player', { type: 'produce', item: 'cheetah', n: 5 });

  const cols = getFactionTechTree('player', world, 'player');
  const allNodes = cols.flatMap(c => c.nodes);
  const facNode = allNodes.find(n => n.id === 'factory');
  const pwrNode = allNodes.find(n => n.id === 'power');
  const cheetahNode = allNodes.find(n => n.id === 'cheetah');
  assert.equal(facNode.ownedCount, 2, 'tech tree counts 2 owned War Factories');
  assert.equal(facNode.powerDelta, -30, 'War Factory exposes -30 power delta');
  assert.equal(pwrNode.powerDelta, 100, 'Power Plant exposes +100 power delta');
  assert.equal(cheetahNode.queuedCount, 5, 'Cheetah Tank aggregates queued count across both factories');
  assert.ok(cheetahNode.ownedCount >= 1, 'Cheetah Tank counts starting field units');

  const enHtml = buildTechTreeHtml({ faction: 'player', world, side: 'player', en: true });
  const zhHtml = buildTechTreeHtml({ faction: 'player', world, side: 'player', en: false });
  assert.match(enHtml, /\+100⚡/, 'EN Tech Tree shows +100⚡ badge');
  assert.match(enHtml, /-30⚡/, 'EN Tech Tree shows -30⚡ badge');
  assert.match(enHtml, /✓ ONLINE ×2/, 'EN Tech Tree shows owned building count');
  assert.match(enHtml, /⏳\+5/, 'EN Tech Tree shows queued unit count');
  assert.match(enHtml, /Shift\+Click units for ×5 batch/i);
  assert.equal(/[\u4e00-\u9fff]/.test(enHtml), false, 'EN Tech Tree has zero CJK');
  assert.match(zhHtml, /✓ 已建成 ×2/);
  assert.match(zhHtml, /⏳\+5/);
}

console.log('V144 Tech Tree live owned/queued counts, power badges & Shift×5 batch PASS');
