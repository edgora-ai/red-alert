// Executable Kernel Acceptance Tests for `game_cartridges` (`games/kernel.yaml` E1–E5)

import test from 'node:test';
import assert from 'node:assert/strict';
import { listGameCartridges, getGameCartridge } from '../../registry.js';
import { RED_ALERT_ARENA_ADAPTER } from '../../red-alert/cartridge.js';
import { STAR_RIFT_ARENA_ADAPTER } from '../../star-rift/cartridge.js';
import { DUNE_ARENA_ADAPTER } from '../../dune-rts/cartridge.js';

test('E1: listGameCartridges exposes all 3 isolated cartridges', () => {
  const ids = listGameCartridges().map(g => g.id);
  assert.deepEqual(ids, ['red-alert', 'star-rift', 'dune-rts']);
});

test('E2: getGameCartridge resolves known cartridges and returns null for unknown ids (I1)', () => {
  assert.equal(getGameCartridge('red-alert')?.id, 'red-alert');
  assert.equal(getGameCartridge('star-rift')?.id, 'star-rift');
  assert.equal(getGameCartridge('dune-rts')?.id, 'dune-rts');
  assert.equal(getGameCartridge('unknown-game'), null);
});

test('E3: runRedAlertCartridge creates deterministic match and observes economy', () => {
  const m = RED_ALERT_ARENA_ADAPTER.createArenaMatch({ seed: 12001 });
  const obs = RED_ALERT_ARENA_ADAPTER.observe(m.world, 'player');
  assert.ok(obs.economy && typeof obs.economy.credits === 'number');
  assert.ok(RED_ALERT_ARENA_ADAPTER.computeHash(m.world).length >= 6);
});

test('E4: runStarRiftCartridge executes blink and rejects audienceDrop (I2)', () => {
  const m = STAR_RIFT_ARENA_ADAPTER.createArenaMatch({ seed: 12002 });
  const obs = STAR_RIFT_ARENA_ADAPTER.observe(m.world, 'player');
  assert.ok(obs.starRift?.activeSite);
  const res = STAR_RIFT_ARENA_ADAPTER.executeActions(m.world, 'player', [
    { type: 'blink', x: obs.starRift.activeSite.x, y: obs.starRift.activeSite.y },
    { type: 'audienceDrop', unit: 'titan' },
  ]);
  assert.equal(res.appliedCount, 1);
  assert.equal(res.results[1].ok, false);
});

test('E5: runDuneCartridge executes Dune train and rejects Red Alert produce (I3)', () => {
  const m = DUNE_ARENA_ADAPTER.createArenaMatch({ seed: 12003, fund: 1000 });
  const res = DUNE_ARENA_ADAPTER.executeActions(m.world, 'atreides', [
    { type: 'train', unitType: 'sonic_tank' },
    { type: 'produce', item: 'cheetah' },
  ]);
  assert.equal(res.appliedCount, 1);
  assert.equal(res.results[1].ok, false);
  assert.ok(DUNE_ARENA_ADAPTER.computeHash(m.world).length >= 6);
});
