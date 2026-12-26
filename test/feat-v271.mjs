import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { formatSeatStatusLine, computeTheaterControlSummary } from '../src/render/scoreboard.js';

test('V271: STATUS roster reports harvester counts for allies only & computes fog-safe theater control KPIs with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 27101, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');

  w.addBuilding('player', 'derrick', yard.tx + 6, yard.ty + 4);
  w.addBuilding('enemy', 'uplink', eYard.tx - 6, eYard.ty - 4);
  const ace = w.addUnit('player', 'prism', yard.x + 5, yard.y + 5);
  ace.level = 2;
  const foeAce = w.addUnit('enemy', 'apoc', eYard.x - 5, eYard.y - 5);
  foeAce.level = 2;
  w.stats.player.killsValue = 3000;
  w.stats.player.lostValue = 1000;

  const mySeat = formatSeatStatusLine(w, 'player', true);
  const foeSeat = formatSeatStatusLine(w, 'enemy', true);
  assert.match(mySeat, /⛏\d+/, 'friendly seat status includes harvester count');
  assert.equal(/⛏\d+/.test(foeSeat), false, 'enemy seat status never leaks harvester count');
  assert.equal(/[\u4e00-\u9fff]/.test(mySeat + foeSeat), false);

  const enSum = computeTheaterControlSummary(w, true);
  const zhSum = computeTheaterControlSummary(w, false);
  assert.equal(enSum.landmarks, 1, 'counts only allied captured landmarks (excludes enemy uplink)');
  assert.equal(enSum.aces, 1, 'counts only allied Lv2+ Aces (excludes enemy Ace)');
  assert.equal(enSum.tradePct, 75, 'computes accurate 75% trade efficiency');
  assert.match(enSum.line, /Harvs.*Landmarks 1.*Aces 1.*Trade 75%/);
  assert.equal(/[\u4e00-\u9fff]/.test(enSum.line), false, 'EN theater summary zero CJK');
  assert.match(zhSum.line, /矿车.*地标 1.*王牌 1.*战损比 75%/);
});
