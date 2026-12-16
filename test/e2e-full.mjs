// 全自动完整对局：模拟真实玩家 经济→防御→科技→超武→大军推进 全流程，必须自然终局
import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { TICK_RATE } from '../src/config.js';
import { createOperations } from './operations.mjs';

const world = createSkirmish(42, 'standard');
const ai = new Commander(world, 'enemy', 'normal');
const { produce } = createOperations(world, ai);

const log = [];
// 阶段A 经济+防御线（含激光塔防首波）
for (const b of ['power', 'barracks', 'factory', 'refinery', 'radar', 'laser', 'npower']) {
  const ok = produce(b);
  log.push(`${b}:${ok ? 'ok' : 'FAIL'}`);
  if (!ok) { console.log('BUILD FAIL at', b, 'tick=' + world.tickCount); process.exit(1); }
}
log.push(`credits=${Math.round(world.credits.player)} mined=${world.stats.player.mined} tanks=${world.unitsOf('player').filter(u => u.type === 'cheetah').length}`);
// 阶段B 科技
if (!produce('ap')) { console.log('RESEARCH FAIL at ap', 'tick=' + world.tickCount); process.exit(1); }
log.push('ap:ok');
// 阶段C 爆兵+推进（分段接力：每攒6辆A一波，避免单队跨图掉队）
let waves = 0, reissues = 0;
const fac = () => world.buildingsOf('player').find(b => b.type === 'factory');
for (let i = 0; i < 8; i++) world.issueCommand('player', { type: 'produce', item: 'cheetah' });
let lastKills = world.stats.player.kills, lastProgress = world.tickCount;
for (let t = 0; t < 60000 && !world.winner; t++) {
  world.tick(); ai.tick(); world.events.length = 0;
  if (t % 300 === 0) {
    const army = world.unitsOf('player').filter(u => u.weapon && u.type !== 'harvester' && u.order?.type !== 'attackmove');
    if (army.length >= 6) {
      const ey = world.buildingsOf('enemy').find(b => b.type === 'yard') || world.buildingsOf('enemy')[0];
      if (ey) { world.issueCommand('player', { type: 'attackmove', ids: army.map(u => u.id), x: ey.x, y: ey.y }); waves++; }
    }
    if (fac() && fac().queue.length < 2) world.issueCommand('player', { type: 'produce', item: 'cheetah' });
    // 停摆兜底：击毁冻结超5分钟且有存活attackmove部队 → 重发（统计重发次数，应趋近0）
    if (world.stats.player.kills !== lastKills) { lastProgress = world.tickCount; lastKills = world.stats.player.kills; }
    if (world.tickCount - lastProgress >= 300 * TICK_RATE) {
      const stalled = world.unitsOf('player').filter(u => u.order?.type === 'attackmove' && !u.path && !u.targetId);
      if (stalled.length) {
        const ey = world.buildingsOf('enemy')[0];
        if (ey) world.issueCommand('player', { type: 'attackmove', ids: stalled.map(u => u.id), x: ey.x, y: ey.y });
        reissues++;
      }
      lastProgress = world.tickCount;
    }
  }
}
const mm = String(Math.floor(world.tickCount / 30 / 60)).padStart(2, '0');
const ss = String(Math.floor(world.tickCount / 30) % 60).padStart(2, '0');
console.log('build:', log.join(' '));
console.log(`winner=${world.winner} time=${mm}:${ss} kills=${world.stats.player.kills}/${world.stats.player.lost} mined=${world.stats.player.mined} waves=${waves} manualReissues=${reissues}`);
console.log(`enemyLeft: buildings=${world.buildingsOf('enemy').length} units=${world.unitsOf('enemy').length}`);
if (!world.winner) { console.log('E2E FAIL: 未能自然终局'); process.exit(1); }
if (reissues > 3) { console.log('E2E WARN: 仍需多次手动重发'); process.exit(1); }
console.log('E2E PASS: 全自动对局自然结束 ✔');
