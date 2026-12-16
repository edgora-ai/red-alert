import assert from 'node:assert/strict';
import test from 'node:test';
import { T } from '../src/config.js';
import { Minimap } from '../src/render/minimap.js';
import { updateHarvester } from '../src/sim/economy.js';
import { World } from '../src/sim/world.js';

function canvas() {
  const context = {
    fills: 0, images: [],
    clearRect() {},
    fillRect() { this.fills++; },
    drawImage(layer) { this.images.push(layer); },
  };
  return { width: 192, height: 192, getContext: () => context, addEventListener() {}, removeEventListener() {} };
}

test('小地图只在视野或地形变化时重画对应图层，同版本重开也要刷新', context => {
  globalThis.document = { createElement: canvas };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  context.after(() => { delete globalThis.document; delete globalThis.window; });

  const world = new World();
  const spot = world.idx(10, 10);
  world.tiles[spot] = T.ORE;
  world.ore[spot] = 1;
  const truck = world.addUnit('player', 'harvester', 10.5, 10.5);
  world.updateFog();
  const screen = canvas();
  const minimap = new Minimap(screen, world, {});
  const draw = frames => {
    for (let frame = 0; frame < frames; frame++) minimap.update(null);
  };
  draw(1);
  const output = screen.getContext('2d');
  assert.equal(output.images.length, 2);
  const [terrain, fog] = output.images.map(layer => layer.getContext('2d'));
  const initial = [terrain.fills, fog.fills];
  assert.ok(initial.every(count => count > 0 && count < world.w * world.h));
  draw(180);
  assert.deepEqual([terrain.fills, fog.fills], initial);
  assert.ok(output.fills > 1 && output.fills < 100, '单位标记更新时不逐格重画迷雾');

  truck.harvest = { state: 'loading', oreTx: 10, oreTy: 10, timer: 1 };
  updateHarvester(world, truck);
  draw(10);
  assert.ok(terrain.fills > initial[0]);
  assert.equal(fog.fills, initial[1]);
  const afterMining = terrain.fills;
  truck.x = 20.5;
  world.updateFog();
  draw(10);
  assert.equal(terrain.fills, afterMining);
  assert.ok(fog.fills > initial[1]);

  const next = new World();
  next.fogVersion = world.fogVersion;
  next.terrainVersion = world.terrainVersion;
  const beforeRestart = fog.fills;
  minimap.setWorld(next);
  draw(1);
  assert.ok(terrain.fills > afterMining && fog.fills > beforeRestart);
  minimap.destroy();
});
