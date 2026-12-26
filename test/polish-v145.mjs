import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { Input } from '../src/render/input.js';
import { deployMinefield, MINE_RULES } from '../src/sim/mines.js';
import { T } from '../src/config.js';

// 1. Alt+E / selectArmyUnits({ airOnly: true }) selects ONLY air wing units (never ground tanks) & double-press pans camera!
{
  const { world } = createMatch({ seed: 14501, map: 'plains' });
  const tank = world.addUnit('player', 'cheetah', 20, 20);
  const ghost = world.addUnit('player', 'ghost', 54, 42);
  const carrier = world.addUnit('player', 'carrier', 58, 46);

  const input = Object.create(Input.prototype);
  input.world = world;
  input.game = { selection: new Set([tank.id]), userPlay: false, userCam: false, minimap: { pingFocus() {} } };
  input.cam = { x: 10, y: 10 };
  input.sound = { play() {} };
  input.updateCursorState = () => {};

  assert.equal(input.selectArmyUnits({ airOnly: true }), true);
  assert.equal(input.game.selection.size, 2, 'only the 2 flying combat units selected');
  assert.equal(input.game.selection.has(ghost.id), true);
  assert.equal(input.game.selection.has(carrier.id), true);
  assert.equal(input.game.selection.has(tank.id), false, 'ground tank excluded from Air Wing selection');

  // Double-press within 420ms pans camera to Air Wing centroid
  assert.equal(input.selectArmyUnits({ airOnly: true }), true);
  assert.ok(Math.abs(input.cam.x - 56) < 0.1 && Math.abs(input.cam.y - 44) < 0.1, 'double-press centers camera on Air Wing');
}

// 2. Normal/Hard AI Engineer sweeps detected enemy mines safely via tryCapture (respecting detection, zero cheating!)
{
  const match = createMatch({ seed: 14502, map: 'plains' });
  const { world } = match;
  const ai = match.commanders.find(c => c.side === 'enemy');
  assert.ok(ai, 'enemy AI commander exists');
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) world.tiles[world.idx(55 + dx, 55 + dy)] = T.GRASS;
  // Clear neutral outposts so AI Engineer evaluates mine-sweeping directly
  for (const b of world.entities.values()) {
    if (b.kind === 'building' && b.side === 'neutral') b.dead = true;
  }

  const pEng = world.addUnit('player', 'engineer', 55.5, 55.5);
  pEng.dir = 0;
  world.credits.player = 5000;
  assert.equal(deployMinefield(world, 'player', pEng), true);
  pEng.dead = true;
  const mine0 = world.mines[0];
  for (const m of world.mines) m.arm = 0;
  world.fog[world.idx(Math.floor(mine0.x), Math.floor(mine0.y))] = 2;

  // Place AI Engineer within detection specialist range (4.2 tiles) so mine is legitimately detected
  const aiEng = world.addUnit('enemy', 'engineer', mine0.x - 4.0, mine0.y);
  ai.tryCapture();
  assert.equal(aiEng.order?.type, 'move', 'AI dispatches idle engineer to sweep detected enemy mine');
  assert.ok(Math.hypot(aiEng.order.x - mine0.x, aiEng.order.y - mine0.y) < 1.5, 'AI engineer targets detected mine position');
}

console.log('V145 Air Wing [Alt+E] macro & AI Sapper mine-sweeping PASS');
