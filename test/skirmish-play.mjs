import assert from 'node:assert/strict';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';

const cases = [
  [2, false, 'rift', 'standard', 'normal'], [4, true, 'rift', 'river', 'normal'],
  [8, false, 'rift', 'maze', 'hard'], [6, true, 'rift', 'plains', 'hard'],
  [8, false, 'blitz', 'plains', 'hard'], [8, true, 'classic', 'maze', 'normal'],
  [4, true, 'classic', 'river', 'normal'], [2, false, 'classic', 'standard', 'normal'],
  [3, false, 'neutral', 'river', 'hard'], [5, false, 'standoff', 'standard', 'hard'],
  [7, true, 'blitz', 'standard', 'hard'], [4, true, 'rift', 'plains', 'mixed', true],
];
for (const [count, teams, mode, map, difficulty, human] of cases) {
  const seats = presetSeats(count, teams, difficulty, !human);
  if (difficulty === 'mixed') seats.forEach((seat, index) => { seat.difficulty = ['normal', 'easy', 'normal', 'hard'][index]; });
  const match = createMatch({ seed: 2333, map, mode: GAME_MODES[mode], seats });
  const { world, commanders } = match;
  let peak = 0, maxStep = 0;
  const start = performance.now();
  while (!world.winner && world.tickCount < 20 * 60 * TICK_RATE) {
    const before = performance.now();
    match.tick();
    maxStep = Math.max(maxStep, performance.now() - before);
    peak = Math.max(peak, world.entities.size);
    if (world.tickCount % 10 === 0) world.messages.length = world.events.length = world.fx.length = 0;
    for (const entity of world.entities.values()) {
      assert.ok(Number.isFinite(entity.x + entity.y + entity.hp));
      if (entity.targetId == null && !entity.burst) continue;
      const targets = [world.entities.get(entity.targetId), world.entities.get(entity.burst?.targetId)];
      for (const target of targets) {
        if (target && world.allied(entity.side, target.side)) {
          assert.fail(`${count}席 ${mode}/${map} tick=${world.tickCount} 友军锁定：${entity.side}#${entity.id} → ${target.side}#${target.id}`);
        }
      }
    }
  }
  const elapsed = performance.now() - start;
  assert.ok(world.teams.includes(world.winner) || world.winner === 'draw');
  assert.ok(commanders.every(commander => commander.decisionN > 0 && world.stats[commander.side].mined > 0));
  assert.ok(world.sideIds.every(side => Number.isFinite(world.credits[side]) && world.credits[side] >= 0));
  console.log(`${count}席 ${teams ? '组队' : '混战'} ${mode}/${map}/${difficulty} ${world.winReason} ${world.winner}`
    + ` ${Math.round(world.tickCount / TICK_RATE)}s peak=${peak} maxTick=${maxStep.toFixed(1)}ms elapsed=${(elapsed / 1000).toFixed(2)}s`);
}
