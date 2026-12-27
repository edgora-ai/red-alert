import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { getFactionTechTree, buildTechTreeHtml } from '../src/ui/techTree.js';
import { dict } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

test('V95: Interactive Faction Tech Tree separates Allied & Soviet blueprints, tracks live built/ready/locked states & passes EN zero-CJK gate', () => {
  const m = createMatch({ seed: 9501, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;

  // 1) Allied live tree: yard/power/refinery built, barracks ready, prism_tower locked (missing radar), no Soviet units!
  const alliedCols = getFactionTechTree('player', w, 'player');
  assert.equal(alliedCols.length, 4, 'Allied tech tree has 4 strategic tiers (T0..T3)');
  const alliedAll = alliedCols.flatMap(c => c.nodes);
  const byId = id => alliedAll.find(n => n.id === id);

  assert.equal(byId('yard')?.state, 'built', 'yard is marked built');
  assert.equal(byId('barracks')?.state, 'ready', 'barracks is ready to build');
  assert.equal(byId('prism_tower')?.state, 'locked', 'prism_tower is locked before radar');
  assert.equal(byId('prism_tower')?.exclusive, true, 'prism_tower marked faction-exclusive');
  assert.equal(byId('tesla'), undefined, 'Allied tree never leaks Soviet Tesla Coil');
  assert.equal(byId('tesla_trooper'), undefined, 'Allied tree never leaks Soviet Tesla Trooper');

  // Build radar -> prism_tower unlocks immediately!
  w.addBuilding('player', 'radar', 20, 70);
  const alliedAfter = getFactionTechTree('player', w, 'player').flatMap(c => c.nodes);
  assert.equal(alliedAfter.find(n => n.id === 'prism_tower')?.state, 'ready', 'prism_tower unlocks cleanly once radar is built');

  // 2) Soviet tree includes tesla, tesla_trooper, terror_drone, apoc, kirov, carrier and excludes Allied exclusives
  const sovietAll = getFactionTechTree('enemy', w, 'enemy').flatMap(c => c.nodes);
  const sById = id => sovietAll.find(n => n.id === id);
  for (const id of ['tesla', 'tesla_trooper', 'terror_drone', 'apoc', 'kirov', 'carrier', 'volkov']) {
    assert.ok(sById(id), `Soviet tree contains ${id}`);
  }
  assert.equal(sById('prism_tower'), undefined, 'Soviet tree never leaks Allied Prism Tower');
  assert.equal(sById('aurora'), undefined, 'Soviet tree never leaks Allied Aurora');

  // 3) Rendered HTML for both factions in EN has ZERO CJK leaks
  for (const faction of ['player', 'enemy']) {
    const enHtml = buildTechTreeHtml({ faction, world: w, side: 'player', en: true });
    assert.ok(enHtml.includes('class="tt-grid"'), `EN ${faction} tech tree renders 4-col grid`);
    assert.ok(!CJK.test(enHtml), `EN ${faction} tech tree has zero CJK leaks, got: ${(enHtml.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);
    const zhHtml = buildTechTreeHtml({ faction, world: w, side: 'player', en: false });
    assert.ok(zhHtml.includes('战区科技蓝图'), `ZH ${faction} tech tree renders localized header`);
  }

  // 4) DOM & i18n integrity
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(ids.length, new Set(ids).size, 'index.html has zero duplicate DOM IDs');
  assert.ok(ids.includes('techTreeBtn') && ids.includes('techTreePanel'), 'index.html contains #techTreeBtn and #techTreePanel');
  assert.equal(dict('en').topTechTree, 'TREE');
  assert.ok(!CJK.test(dict('en').topTechTree), 'EN topTechTree has zero CJK');
});
