import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { createMatch } from '../src/sim/match.js';
import { classifyStrategicRole, StrategicIconOverlay } from '../src/render/strategicIcons.js';

test('V165: Strategic Zoom NATO icons classify Amphibious Hovercraft as dedicated transport role', () => {
  const { world } = createMatch({ mode: 'classic', map: 'river', seed: 16501 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const hc = world.addUnit('player', 'hovercraft', yard.x + 4, yard.y + 4);
  const tank = world.addUnit('player', 'cheetah', yard.x + 5, yard.y + 4);

  assert.equal(classifyStrategicRole(hc), 'transport', 'hovercraft gets dedicated transport NATO symbol');
  assert.equal(classifyStrategicRole(tank), 'heavy', 'regular tank stays heavy diamond');

  // Verify overlay sync handles onHold + loaded transport states without throwing in headless Node
  yard.prodPaused = true;
  hc.cargo = [{ id: 99, type: 'rifle', hp: 100, maxHp: 120, weight: 1 }];
  const overlay = new StrategicIconOverlay(new THREE.Scene());
  const used = overlay.sync(world, { selection: new Set([hc.id]) }, 52, () => 0);
  assert.ok(used >= 2, 'renders NATO sprites at strategic zoom >= 40');
});
