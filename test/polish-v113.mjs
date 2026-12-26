import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK_RATE, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { computeTurningPointRewindTick } from '../src/render/scoreboard.js';

test('V113: computeTurningPointRewindTick rewinds 10s before timeline turning point and clamps safely', () => {
  const mockWorld = {
    localSide: 'player',
    tickCount: 120 * TICK_RATE,
    teams: [1, 2],
    teamOf: s => (s === 'player' ? 1 : 2),
    timeline: [
      { t: 0, teams: { 1: { army: 1500, mined: 0, kills: 0 }, 2: { army: 1500, mined: 0, kills: 0 } } },
      { t: 30, teams: { 1: { army: 2200, mined: 1200, kills: 400 }, 2: { army: 2100, mined: 1100, kills: 300 } } },
      { t: 60, teams: { 1: { army: 2600, mined: 2600, kills: 900 }, 2: { army: 2500, mined: 2400, kills: 800 } } },
      // Major turning point at t=80s (enemy swings ahead sharply)
      { t: 80, teams: { 1: { army: 600, mined: 3100, kills: 1100 }, 2: { army: 3900, mined: 3600, kills: 2900 } } },
      { t: 120, teams: { 1: { army: 0, mined: 3200, kills: 1100 }, 2: { army: 4200, mined: 4800, kills: 3600 } } },
    ],
  };

  const info = computeTurningPointRewindTick(mockWorld, { endTick: 120 * TICK_RATE }, 10);
  assert.ok(info, 'should compute rewind target');
  assert.equal(info.source, 'turningPoint');
  assert.equal(info.turnSec, 80);
  assert.equal(info.tick, 70 * TICK_RATE, 'rewinds 10s before 80s turning point to 70s');
  assert.equal(info.clock, '01:10');

  // Midpoint fallback when timeline has < 3 points
  const shortWorld = { ...mockWorld, timeline: [{ t: 0, teams: {} }], tickCount: 60 * TICK_RATE };
  const fb = computeTurningPointRewindTick(shortWorld, { endTick: 60 * TICK_RATE }, 10);
  assert.equal(fb.source, 'midpoint');
  assert.equal(fb.tick, Math.round(60 * TICK_RATE * 0.55) - 10 * TICK_RATE);
  assert.equal(fb.clock, '00:23');

  // Too short (< 1s) returns null
  assert.equal(computeTurningPointRewindTick({ ...mockWorld, tickCount: 10 }, { endTick: 10 }, 10), null);
});

test('V113: end-to-end replay rewind to turning point and takeCommand resumes live playable world', () => {
  const cfg = { seed: 11301, map: 'plains', modeKey: 'classic', mode: GAME_MODES.classic };
  const match = createMatch(cfg);
  const recorder = attachReplayRecorder(match, cfg);
  // Advance 180 ticks (6 seconds) with a player command
  for (let i = 0; i < 180; i++) {
    if (i === 20) match.world.issueCommand('player', { type: 'produce', item: 'power', n: 1 });
    match.tick();
  }
  const replay = recorder.finalize();
  const info = computeTurningPointRewindTick(match.world, replay, 2);
  assert.ok(info && info.tick >= 0 && info.tick < replay.endTick, `valid rewind tick: ${JSON.stringify(info)}`);

  const player = createReplayPlayer(replay);
  player.seekToTick(info.tick);
  assert.equal(player.world.tickCount, info.tick, 'replay seeks exactly to rewind tick');
  assert.equal(player.world.winner, null, 'rewound state is alive (no winner)');

  const res = player.takeCommand('player');
  assert.ok(res && res.world, 'takeCommand succeeds after turning-point rewind');
  assert.equal(res.world.replaying, false);
  assert.equal(res.world.observing, false);
  assert.equal(res.world.localSide, 'player');
  assert.equal(res.world.tickCount, info.tick);
  // Stepping live world continues forward cleanly
  res.match.tick();
  assert.equal(res.world.tickCount, info.tick + 1);
});
