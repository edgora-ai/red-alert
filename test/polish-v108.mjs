import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { AI_PERSONALITIES } from '../src/sim/ai.js';
import { presetSeats, resolveSeats } from '../src/sim/roster.js';
import { createMatch } from '../src/sim/match.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V108-1: AI_PERSONALITIES includes 4th Sky Marshal (air) general with clean EN metadata & seat selection', () => {
  assert.deepEqual(Object.keys(AI_PERSONALITIES), ['iron', 'guerrilla', 'tech', 'air']);
  for (const [id, p] of Object.entries(AI_PERSONALITIES)) {
    assert.ok(p.en && !HAS_CJK.test(p.en), `${id}.en must be clean English`);
    assert.ok(p.callsignEn && !HAS_CJK.test(p.callsignEn), `${id}.callsignEn must be clean English`);
    assert.ok(p.introEn && !HAS_CJK.test(p.introEn), `${id}.introEn must be clean English`);
  }

  const seats = presetSeats(2, false, 'hard', false);
  seats[1].personality = 'air';
  const resolved = resolveSeats(seats);
  assert.equal(resolved[1].personality, 'air');

  const match = createMatch({ seed: 10801, map: 'plains', mode: GAME_MODES.classic, seats });
  assert.equal(match.commanders[0].personality.id, 'air', 'Commander honors explicitly selected air personality');
  assert.equal(match.world.sides.enemy.personality, 'air');
});

test('V108-2: Sky Marshal AI queues Kirov/Carrier (Soviet) or Reaper/Gunship (Allied) once tech ready & emits opening rival comms', () => {
  // Soviet Sky Marshal with radar + npower + factory
  const sovSeats = presetSeats(2, false, 'hard', false);
  sovSeats[1].personality = 'air';
  const mSov = createMatch({ seed: 10802, map: 'plains', mode: GAME_MODES.classic, seats: sovSeats });
  const wS = mSov.world;
  wS.addBuilding('enemy', 'radar', 74, 18);
  wS.addBuilding('enemy', 'npower', 70, 18);
  const facS = wS.addBuilding('enemy', 'factory', 72, 22);
  wS.credits.enemy = 8000;
  mSov.commanders[0].produceArmy();
  assert.ok(facS.queue.includes('kirov'), `Soviet Sky Marshal should prioritize Kirov airships, got ${JSON.stringify(facS.queue)}`);

  // Allied Sky Marshal with radar + factory
  const allySeats = presetSeats(2, false, 'hard', false);
  allySeats[0].faction = 'enemy';
  allySeats[1].faction = 'player';
  allySeats[1].personality = 'air';
  const mAlly = createMatch({ seed: 10803, map: 'plains', mode: GAME_MODES.classic, seats: allySeats });
  const wA = mAlly.world;
  wA.addBuilding('enemy', 'radar', 74, 18);
  const facA = wA.addBuilding('enemy', 'factory', 72, 22);
  wA.credits.enemy = 4500;
  mAlly.commanders[0].produceArmy();
  assert.ok(facA.queue.some(id => id === 'ghost' || id === 'reaper'), `Allied Sky Marshal should prioritize Drone/Reaper air wings, got ${JSON.stringify(facA.queue)}`);

  // Opening rival comms fires once around tick 90
  wS.tickCount = 95;
  wS.events.length = 0;
  mSov.commanders[0].timer = 14;
  mSov.commanders[0].tick();
  const intro = wS.events.find(e => e.type === 'characterComms' && e.speaker === 'enemy');
  assert.ok(intro, 'Sky Marshal emits opening rival intro comms at tick >= 90');
  assert.ok(intro.titleEn.includes('SKY MARSHAL'));
  assert.ok(!HAS_CJK.test(intro.lineEn));
});
