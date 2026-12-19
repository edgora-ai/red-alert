// 节奏基线：标准单挑地图上由两个同难度 AI 对战，统计首次交火时间与对局时长。
// 用途：改动前后在同一组种子上对比，不代表真人体验。
// 用法：node test/pacing.mjs [--modes rift,classic] [--diffs easy,normal,hard] [--limit 15]
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map(part => part.trim().split(/\s+/)).map(([key, value]) => [key, value]));
const modes = (args.modes ?? 'rift,classic').split(',');
const diffs = (args.diffs ?? 'easy,normal,hard').split(',');
const limit = Number(args.limit ?? 15) * 60 * TICK_RATE;
const maps = ['standard', 'river', 'maze', 'plains'];
const seeds = [11, 22];

const clock = ticks => `${Math.floor(ticks / TICK_RATE / 60)}:${String(Math.floor(ticks / TICK_RATE) % 60).padStart(2, '0')}`;
const median = list => list[list.length >> 1];

function play(mode, diff, map, seed) {
  const world = createSkirmish(seed, map, GAME_MODES[mode]);
  const commanders = ['player', 'enemy'].map(side => new Commander(world, side, diff));
  let firstHit = null, firstArmedHit = null;
  const onDamaged = world.onDamaged.bind(world);
  world.onDamaged = (target, source) => {
    if (source && target.side !== 'neutral' && source.side !== 'neutral' && world.hostile(source.side, target.side)) {
      if (firstHit === null) firstHit = world.tickCount;
      // 排除无武装工程师撞中场护卫，统计真实武装单位/建筑交火
      if (firstArmedHit === null && target.type !== 'engineer' && source.type !== 'engineer') firstArmedHit = world.tickCount;
    }
    onDamaged(target, source);
  };
  while (!world.winner && world.tickCount < limit) {
    world.tick();
    for (const commander of commanders) commander.tick();
    world.events.length = world.messages.length = 0;
  }
  return { firstHit, firstArmedHit, end: world.winner ? world.tickCount : null };
}

console.log(`| 模式 | 难度 | 首次武装交火（含工程师） | ${limit / TICK_RATE / 60} 分钟内结束 | 对局时长（中位数 / 范围） |`);
console.log('|---|---|---|---|---|');
for (const mode of modes) {
  for (const diff of diffs) {
    const games = maps.flatMap(map => seeds.map(seed => play(mode, diff, map, seed)));
    const hits = games.map(game => game.firstHit).filter(tick => tick !== null).sort((a, b) => a - b);
    const armed = games.map(game => game.firstArmedHit).filter(tick => tick !== null).sort((a, b) => a - b);
    const ends = games.map(game => game.end).filter(Boolean).sort((a, b) => a - b);
    const hitCell = `${armed.length ? clock(median(armed)) : '—'}（${hits.length ? clock(median(hits)) : '—'}）`;
    const length = ends.length ? `${clock(median(ends))}（${clock(ends[0])}–${clock(ends.at(-1))}）` : '—';
    console.log(`| ${GAME_MODES[mode].name} | ${diff} | ${hitCell} | ${ends.length}/${games.length} | ${length} |`);
  }
}
