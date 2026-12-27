import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import {
  attachReplayRecorder, createReplayPlayer, extractReplayHighlights,
} from '../src/sim/replay.js';
import { locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V107-1: extractReplayHighlights extracts & deduplicates key tactical command markers', () => {
  const fakeReplay = {
    v: 1,
    endTick: 1000,
    commands: [
      [100, 'player', { type: 'move', ids: [1], x: 20, y: 20 }],
      [200, 'player', { type: 'power', power: 'scan', x: 40, y: 40 }],
      [210, 'player', { type: 'super', x: 60, y: 60 }], // within 3% of 200 -> super (pri 5) wins over power (pri 3)
      [500, 'player', { type: 'surge' }],
      [820, 'player', { type: 'unitSkill', ids: [2] }],
    ],
  };
  const markers = extractReplayHighlights(fakeReplay);
  assert.equal(markers.length, 3, 'move ignored, nearby power+super merged into super');
  assert.equal(markers[0].kind, 'super');
  assert.equal(markers[1].kind, 'surge');
  assert.equal(markers[2].kind, 'skill');
  for (const m of markers) {
    assert.ok(m.pct >= 1 && m.pct <= 99);
    assert.ok(!HAS_CJK.test(m.labelEn), `EN marker label must have zero CJK: ${m.labelEn}`);
  }
});

test('V107-2: ReplayPlayer.takeCommand seamlessly transfers live human control, restores FoW & continues recording', () => {
  const match = createMatch({ seed: 10701, map: 'plains', mode: GAME_MODES.classic });
  const rec = attachReplayRecorder(match, { seed: 10701, map: 'plains', modeKey: 'classic' });
  match.world.issueCommand('player', { type: 'queue', item: 'power' });
  for (let i = 0; i < 60; i++) match.tick();
  const replay = rec.finalize();

  const player = createReplayPlayer(replay);
  player.seekToTick(30);
  assert.equal(player.world.replaying, true);

  const taken = player.takeCommand();
  assert.ok(taken, 'takeCommand returns live match bundle');
  assert.equal(taken.side, 'player');
  assert.equal(taken.world.replaying, false, 'world exits replay mode');
  assert.equal(taken.world.observing, false);
  assert.equal(taken.world.localSide, 'player');
  assert.equal(taken.world.humanSide, 'player');
  assert.ok(taken.priorCommands.length >= 1, 'prior commands preserved for alternate-history replay');

  // Verify player can issue live commands & record alternate-history replay
  const rec2 = attachReplayRecorder(taken.match, taken.replayConfig, {
    seedCommands: taken.priorCommands,
    seedTakeovers: taken.priorTakeovers,
  });
  const ok = taken.world.issueCommand('player', { type: 'queue', item: 'barracks' });
  assert.notEqual(ok, false);
  for (let i = 0; i < 10; i++) taken.match.tick();
  const altReplay = rec2.finalize();
  assert.ok(altReplay.commands.length > taken.priorCommands.length, 'new live commands appended to alternate-history replay');
  assert.ok(!HAS_CJK.test(locText('⚡ 已在 01:30 接管战局实时指挥权！', true)));
});

test('V107-3: takeCommand can take over an AI seat (spectator replay or [V] opponent side takeover)', () => {
  const aiSeats = presetSeats(2, false, 'normal', true); // pure AI spectator match
  const match = createMatch({ seed: 10702, map: 'plains', mode: GAME_MODES.classic, seats: aiSeats });
  const rec = attachReplayRecorder(match, { seed: 10702, map: 'plains', modeKey: 'classic' });
  for (let i = 0; i < 40; i++) match.tick();
  const replay = rec.finalize();

  const player = createReplayPlayer(replay);
  player.seekToTick(20);
  assert.equal(player.match.commanders.length, 2, 'both sides start as AI');

  const taken = player.takeCommand('enemy');
  assert.ok(taken);
  assert.equal(taken.side, 'enemy');
  assert.equal(taken.world.sides.enemy.role, 'human', 'AI seat promoted to human');
  assert.equal(taken.match.commanders.some(c => c.side === 'enemy'), false, 'enemy AI commander removed on takeover');
  assert.equal(taken.match.commanders.some(c => c.side === 'player'), true, 'opposing AI commander still active');
});
