import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectAceSquad } from '../src/render/ui.js';

test('V293: collectAceSquad exposes localized skillName & skillReady for 1-click Ace Bar Hero Ult quick-cast with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 29301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const titan = w.addUnit('player', 'titan', yard.x + 5, yard.y + 5);
  titan.level = 1;
  titan.skillCd = 0;
  const hero = w.addUnit('player', 'vanguard', yard.x + 7, yard.y + 5);
  hero.skillCd = 0;

  const enRows = collectAceSquad(w, 'player', true);
  const rowEn = enRows.find(r => r.id === titan.id);
  const heroEn = enRows.find(r => r.id === hero.id);
  assert.ok(rowEn && heroEn, 'Both unique Hero and veteran Titan appear in Ace Squad Bar');
  assert.equal(rowEn.skillReady, true);
  assert.equal(heroEn.skillReady, true);
  assert.ok(rowEn.skillName.length > 0 && heroEn.skillName.length > 0, 'EN skillName populated');
  assert.equal(/[\u4e00-\u9fff]/.test(rowEn.skillName + heroEn.skillName + rowEn.name + rowEn.unitLabel + rowEn.tag), false, 'EN Ace Squad row zero CJK');

  const zhRows = collectAceSquad(w, 'player', false);
  const rowZh = zhRows.find(r => r.id === titan.id);
  assert.ok(/[\u4e00-\u9fff]/.test(rowZh.skillName), 'ZH skillName localized');

  // Casting unitSkill puts hero ultimate on cooldown and clears skillReady
  assert.equal(w.issueCommand('player', { type: 'unitSkill', ids: [titan.id] }), true);
  assert.ok((titan.skillCd || 0) > 0);
  const afterRow = collectAceSquad(w, 'player', true).find(r => r.id === titan.id);
  assert.equal(afterRow.skillReady, false, 'skillReady clears after firing hero ultimate');
});
