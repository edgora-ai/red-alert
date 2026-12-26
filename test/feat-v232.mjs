import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPER_AFTERMATH_CONFIG, createSuperAftermathState, Renderer } from '../src/render/renderer.js';

test('V232: Superweapon aftermath zones configure lime nuclear fallout & cyan ionized fields with bounded 6-slot pool', () => {
  assert.ok(SUPER_AFTERMATH_CONFIG.nuke && SUPER_AFTERMATH_CONFIG.ion);
  assert.equal(SUPER_AFTERMATH_CONFIG.nuke.innerHex, 0x7cff52, 'Nuke aftermath uses glowing radioactive lime');
  assert.equal(SUPER_AFTERMATH_CONFIG.ion.innerHex, 0x62f6ff, 'Ion aftermath uses electric cyan plasma');
  assert.ok(SUPER_AFTERMATH_CONFIG.nuke.duration > SUPER_AFTERMATH_CONFIG.ion.duration, 'Nuclear fallout persists longer than ionized field');

  const nuke = createSuperAftermathState('nuke', 24, 30, 4.8);
  const ion = createSuperAftermathState('ion', 40, 22, 4.2);
  assert.equal(nuke.kind, 'nuke');
  assert.equal(ion.kind, 'ion');
  assert.equal(createSuperAftermathState('unknown', 1, 1, 2), null);

  // Verify bounded 6-slot eviction on Renderer.prototype.spawnSuperAftermath
  const mockR = Object.create(Renderer.prototype);
  for (let i = 0; i < 8; i++) {
    mockR.spawnSuperAftermath(i % 2 === 0 ? 'nuke' : 'ion', 10 + i * 3, 20, 4.5);
  }
  assert.equal(mockR.superAftermaths.length, 6, 'Active aftermath zones capped at 6 to prevent unbounded buildup');
  assert.equal(mockR.superAftermaths[0].x, 16, 'Oldest aftermath zones evicted FIFO');
});
