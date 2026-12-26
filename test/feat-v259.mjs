import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { collectMinimapNeutralLandmarks, resolveMinimapHoverLabel } from '../src/render/minimap.js';

test('V259: Minimap highlights explored neutral strategic landmarks & reports damaged bridge HP % + smoke hover intel', () => {
  const { world: w } = createMatch({ seed: 25901, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // Spawn an explored neutral derrick near player base & a fog-hidden neutral uplink far away
  const nearDerrick = w.addBuilding('neutral', 'derrick', yard.tx + 6, yard.ty + 5);
  const farUplink = w.addBuilding('neutral', 'uplink', w.w - 6, 6);
  w.fog.fill(0);
  w.updateFog();

  const lms = collectMinimapNeutralLandmarks(w);
  assert.ok(lms.some(l => l.id === nearDerrick.id && l.color === '#ffd85e'), 'explored neutral derrick gets gold pulse ring');
  assert.equal(lms.some(l => l.id === farUplink.id), false, 'unexplored neutral uplink stays fog-hidden');

  // Once captured, neutral landmark disappears from uncaptured opportunity list
  nearDerrick.side = 'player';
  assert.equal(collectMinimapNeutralLandmarks(w).some(l => l.id === nearDerrick.id), false);

  // Damaged river bridge hover shows exact HP % in EN (zero CJK) & ZH
  const br = w.bridges[0];
  assert.ok(br, 'river map has bridge');
  const by = ((br.yStart ?? 44) + (br.yEnd ?? 51)) / 2;
  w.fog[w.idx(Math.floor(br.x), Math.floor(by))] = 2;
  br.destructible = true;
  br.maxHp = 1000;
  br.hp = 420;
  const enBr = resolveMinimapHoverLabel(w, br.x, by, true);
  const zhBr = resolveMinimapHoverLabel(w, br.x, by, false);
  assert.match(enBr, /Damaged 42% HP/);
  assert.equal(/[\u4e00-\u9fff]/.test(enBr), false);
  assert.match(zhBr, /危桥 42% HP/);

  // Smoke cover hover intel
  w.smokeClouds.push({ side: 'player', x: yard.x + 14, y: yard.y + 14, r: 3.5, ttl: 120 });
  const enSm = resolveMinimapHoverLabel(w, yard.x + 14, yard.y + 14, true);
  assert.match(enSm, /Tactical Smoke Cover/);
  assert.equal(/[\u4e00-\u9fff]/.test(enSm), false);
});
