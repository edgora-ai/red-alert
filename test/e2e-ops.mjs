import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { DIFFS, MAP_TYPES } from '../src/config.js';
import { createOperations } from './operations.mjs';

const SEEDS = [42, 7, 99, 1234, 777];
const PLANS = {
  baseline: ['power', 'barracks', 'factory', 'laser', 'refinery', 'radar', 'laser', 'npower', 'ap'],
  fortified: ['power', 'barracks', 'refinery', 'factory', 'laser', 'power', 'laser', 'radar', 'npower', 'ap'],
};
const strategy = process.argv[2] ?? 'baseline', difficulty = process.argv[3];
if (!Object.hasOwn(PLANS, strategy) || (difficulty !== undefined && !Object.hasOwn(DIFFS, difficulty))) {
  throw Error('用法：node test/e2e-ops.mjs [baseline|fortified] [easy|normal|hard]');
}

function opening(world, produce) {
  const fortified = strategy === 'fortified';
  const yard = world.buildingsOf('player').find(building => building.type === 'yard');
  const line = [6, 5].map(offset => ({ tx: yard.tx + offset, ty: yard.ty - 5 }));
  const muster = { x: yard.x + 5, y: yard.y - 5 };
  for (const item of PLANS[strategy]) {
    const position = fortified && item === 'laser' && line.find(tile => world.canPlace('player', item, tile.tx, tile.ty));
    if (!produce(item, position)) return item;
    if (item === 'barracks') {
      const infantry = fortified ? { item: 'rocket', n: 3 } : { item: 'rifle', n: 2 };
      if (!world.issueCommand('player', { type: 'produce', ...infantry })) return infantry.item;
    }
    if (fortified && item === 'factory') {
      const ids = world.unitsOf('player').filter(unit => unit.weapon).map(unit => unit.id);
      const factory = world.buildingsOf('player').find(building => building.type === 'factory');
      world.issueCommand('player', { type: 'move', ids, ...muster });
      world.issueCommand('player', { type: 'rally', id: factory.id, ...muster });
    }
  }
  return null;
}

let round = 44;
let done = 0, playerWin = 0, enemyWin = 0, stalls = 0, interrupted = 0;
const issues = [];

for (const map of Object.keys(MAP_TYPES)) {
  for (const diff of difficulty ? [difficulty] : Object.keys(DIFFS)) {
    for (const seed of SEEDS) {
      const R = round++;
      try {
        const w = createSkirmish(seed, map);
        const ai = new Commander(w, 'enemy', diff);
        const { defend, produce } = createOperations(w, ai);
        const fail = opening(w, produce);
        const endedDuringPlan = fail && !!w.winner;
        if (endedDuringPlan) interrupted++;
        else if (fail) {
          const { reason, missing } = w.canProduce('player', fail);
          const status = [reason, missing].filter(Boolean).join(':') || '检查队列或落点';
          issues.push(`R${R} ${map}/${diff}/s${seed} 运营计划未完成: ${fail} tick=${w.tickCount} 当时状态=${status}`);
        }
        let waves = 0;
        const posMap = new Map();
        let maxStall = 0;
        for (let t = 0; t < 60000 && !w.winner; t++) {
          w.tick(); ai.tick(); w.events.length = 0;
          if (t % 300 === 0) {
            defend();
            const fac2 = w.buildingsOf('player').find(b => b.type === 'factory');
            if (fac2 && fac2.queue.length < 2) {
              const harvs = w.unitsOf('player').filter(u => u.type === 'harvester').length;
              w.issueCommand('player', { type: 'produce', item: harvs < 2 ? 'harvester' : 'cheetah' });
            }
            const units = w.unitsOf('player');
            const harvester = units.find(unit => unit.type === 'harvester');
            const tanks = units.filter(unit => unit.type === 'cheetah');
            const guardCount = tanks.filter(unit => unit.order?.type === 'guard').length;
            const available = tanks.filter(unit => !unit.order || unit.order.type === 'idle' || unit.order.type === 'hold');
            if (harvester && guardCount < 2 && available.length >= 4) {
              for (const guard of available.slice(0, 2 - guardCount)) {
                if (guard.order?.type !== 'hold') w.issueCommand('player', { type: 'hold', ids: [guard.id] });
                w.issueCommand('player', { type: 'hold', ids: [guard.id] });
              }
            }
            const army = units.filter(unit => unit.weapon && unit.order?.type !== 'attackmove' && unit.order?.type !== 'guard');
            if (army.length >= 10) {
              const ey = w.buildingsOf('enemy').find(b => b.type === 'yard') || w.buildingsOf('enemy')[0];
              if (ey) { w.issueCommand('player', { type: 'attackmove', ids: army.map(u => u.id), x: ey.x, y: ey.y }); waves++; }
            }
          }
          if (t % 500 === 0) {
            for (const u of w.unitsOf('player')) {
              if (u.type === 'harvester') continue;
              const prev = posMap.get(u.id);
              if (!prev) { posMap.set(u.id, { x: u.x, y: u.y, n: 0 }); continue; }
              const moved = Math.hypot(u.x - prev.x, u.y - prev.y);
              if (moved < 0.3 && !u.path && !u.targetId && (u.order?.type === 'attackmove' || u.order?.type === 'move')) {
                prev.n += 500;
                if (prev.n > maxStall) maxStall = prev.n;
              } else { prev.n = 0; prev.x = u.x; prev.y = u.y; }
            }
          }
        }
        done++;
        if (w.winner === 'player') playerWin++;
        if (w.winner === 'enemy') enemyWin++;
        if (maxStall >= 2000) { stalls++; issues.push(`R${R} ${map}/${diff}/s${seed} 停摆${maxStall}`); }
        if (!w.winner) issues.push(`R${R} ${map}/${diff}/s${seed} 未终局${fail ? '(' + fail + ')' : ''} k=${w.stats.player.kills}/${w.stats.player.lost}`);
        const plan = endedDuringPlan ? ` END_DURING_PLAN:${fail}` : fail ? ` FAIL:${fail}` : '';
        console.log(`R${R} ${map}/${diff}/s${seed} winner=${w.winner ?? '-'}${plan} k=${w.stats.player.kills}/${w.stats.player.lost} mined=${w.stats.player.mined} waves=${waves} stall=${maxStall}`);
      } catch (e) {
        done++;
        issues.push(`R${R} ${map}/${diff}/s${seed} 异常: ${e.message}`);
        console.log(`R${R} ${map}/${diff}/s${seed} ERROR ${e.message}`);
      }
    }
  }
}
console.log(`\n=== 运营矩阵 ${strategy} ${done} 局：终局 ${playerWin + enemyWin}/${done}（player ${playerWin} / enemy ${enemyWin}）计划中提前终局 ${interrupted}，停摆局 ${stalls} ===`);
console.log(`问题数: ${issues.length}`);
for (const i of issues) console.log('ISSUE: ' + i);
if (issues.length) process.exitCode = 1;
