import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import {
  collectMinimapHarvesterDistress,
  collectMinimapSmokeClouds,
  collectMinimapWrecks,
  resolveMinimapHoverLabel,
} from '../src/render/minimap.js';

test('V252: Minimap collects fog-safe endangered harvester distress pings, active smoke clouds & visible salvage wrecks', () => {
  const { world: w } = createMatch({ seed: 25201, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const enemyYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  // 1. Harvester distress: healthy friendly harvester excluded; under-attack/critical friendly included; enemy NEVER leaked
  const myHarv = w.unitsOf('player').find(u => u.type === 'harvester') || w.addUnit('player', 'harvester', yard.x + 4, yard.y + 4);
  const foeHarv = w.unitsOf('enemy').find(u => u.type === 'harvester') || w.addUnit('enemy', 'harvester', enemyYard.x - 3, enemyYard.y - 3);
  myHarv.hp = myHarv.maxHp; myHarv.lastHitTick = -999; myHarv.flash = 0;
  foeHarv.hp = Math.round(foeHarv.maxHp * 0.3); foeHarv.lastHitTick = w.tickCount;
  assert.equal(collectMinimapHarvesterDistress(w).length, 0, 'healthy friendly harvester emits no SOS and enemy harvester is never leaked');

  myHarv.lastHitTick = w.tickCount;
  const sos = collectMinimapHarvesterDistress(w);
  assert.equal(sos.length, 1);
  assert.equal(sos[0].id, myHarv.id);
  assert.equal(sos[0].underAttack, true);

  // 2. Smoke clouds: friendly smoke always visible; enemy smoke in unexplored fog hidden until scouted
  w.smokeClouds.push({ side: 'player', x: yard.x + 5, y: yard.y + 5, r: 3.4, ttl: 90 });
  w.smokeClouds.push({ side: 'enemy', x: enemyYard.x, y: enemyYard.y, r: 3.4, ttl: 90 });
  const smokes = collectMinimapSmokeClouds(w);
  assert.equal(smokes.length, 1, 'enemy smoke inside fog is hidden while friendly smoke renders');
  assert.equal(smokes[0].side, 'player');

  // 3. Salvage wrecks: visible wreck near scout shows & gets bilingual hover tooltip; fog-shrouded enemy wreck stays hidden
  const scout = w.addUnit('player', 'cheetah', yard.x + 12, yard.y + 12);
  w.wrecks.push({ id: 901, x: scout.x + 1.5, y: scout.y, value: 280, unitType: 'prism', side: 'enemy', ttl: 400, max: 600 });
  w.wrecks.push({ id: 902, x: enemyYard.x, y: enemyYard.y, value: 420, unitType: 'apoc', side: 'enemy', ttl: 400, max: 600 });
  w.updateFog();
  const wrecks = collectMinimapWrecks(w);
  assert.equal(wrecks.length, 1, 'only active-vision salvage wreck appears on minimap');
  assert.equal(wrecks[0].id, 901);

  const enTip = resolveMinimapHoverLabel(w, scout.x + 1.5, scout.y, true);
  const zhTip = resolveMinimapHoverLabel(w, scout.x + 1.5, scout.y, false);
  assert.match(enTip, /Salvage Wreck.*\$280/);
  assert.equal(/[\u4e00-\u9fff]/.test(enTip), false, 'EN salvage hover tooltip has zero CJK');
  assert.match(zhTip, /战地残骸.*\$280/);
});
