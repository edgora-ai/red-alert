import { World } from '../src/sim/world.js';

function simulationSample() {
  const world = new World(2333);
  for (const side of ['player', 'enemy']) {
    const left = side === 'player' ? 5 : 60;
    world.addBuilding(side, 'yard', left, 2);
    for (let index = 0; index < 256; index++) {
      world.addUnit(side, 'rifle', left + index % 16 * 2 + .5, 10.5 + Math.floor(index / 16) * 2);
    }
  }
  for (let tick = 0; tick < 180; tick++) world.tick();
  const start = performance.now();
  for (let tick = 0; tick < 600; tick++) world.tick();
  const elapsed = performance.now() - start;
  if (world.tickCount !== 780 || world.entities.size !== 514) throw Error('仿真场景发生变化');
  return elapsed;
}

if (typeof window === 'undefined') {
  const samples = Array.from({ length: 5 }, simulationSample).sort((left, right) => left - right);
  console.log(`512 个静止单位，600 tick 耗时中位数 ${samples[2].toFixed(1)} ms；样本（ms）：${samples.map(Math.round).join(', ')}`);
}

export async function measureRendering() {
  const params = new URLSearchParams(location.search);
  if (!params.has('ff') || params.get('seed') !== '2333' || !window.__dbg?.renderer || window.__dbg.world.rift) {
    throw Error('请在独立标签页打开 /?ff&seed=2333，确认 WebGL 可用后再运行');
  }
  window.__restartGame();
  const { game, world, renderer, camera } = window.__dbg;
  const { info } = renderer.renderer;
  const types = ['cheetah', 'rifle', 'rocket', 'tyrant'];
  function addGroup(side, count, left, top) {
    for (let index = 0; index < count; index++) {
      world.addUnit(side, types[index % types.length], left + index % 12 * 1.1, top + Math.floor(index / 12) * 1.1);
    }
  }
  Object.assign(camera, { x: 48.5, y: 48.5, dist: 24 });
  addGroup('player', 96, 42.5, 43.5);
  addGroup('player', 120, 8.5, 10.5);
  addGroup('enemy', 120, 72.5, 72.5);
  world.updateFog();
  const autoReset = info.autoReset;
  const warmup = 25, frames = 90;
  let calls = 0, triangles = 0;
  try {
    info.autoReset = false;
    for (let frame = 0; frame < warmup + frames; frame++) {
      info.reset();
      await new Promise(requestAnimationFrame);
      if (window.__dbg.world !== world || !info.render.calls || document.getElementById('fatalTip').textContent) {
        throw Error('对局已切换或渲染未完成，样本无效');
      }
      if (frame < warmup) continue;
      calls += info.render.calls;
      triangles += info.render.triangles;
    }
    return { frames, callsPerFrame: calls / frames, trianglesPerFrame: triangles / frames,
      width: renderer.cv.width, height: renderer.cv.height, lowfx: renderer.lowfx,
      models: renderer.meshMap.size, ...info.memory };
  } finally {
    info.autoReset = autoReset;
    if (window.__dbg.world === world) game.paused = true;
  }
}
