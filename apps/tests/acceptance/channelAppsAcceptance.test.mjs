// Executable Kernel Acceptance Tests for `channel_apps` (`apps/kernel.yaml` E1–E2)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderCartridgeHub, getCartridgeEntryUrl } from '../../web-game/launcher.js';
import { createArenaStudio } from '../../arena-studio/index.mjs';

test('E1: renderCartridgeHub renders all 3 registered cartridges with safe deep links (I1)', () => {
  const host = { innerHTML: '' };
  const games = renderCartridgeHub(host);
  assert.equal(games.length, 3);
  assert.ok(host.innerHTML.includes('data-cartridge="red-alert"'));
  assert.ok(host.innerHTML.includes('data-cartridge="star-rift"'));
  assert.ok(host.innerHTML.includes('data-cartridge="dune-rts"'));
  assert.equal(getCartridgeEntryUrl('red-alert'), '../../index.html?game=red-alert');
  assert.equal(getCartridgeEntryUrl('star-rift'), '../../index.html?mode=rift&game=star-rift');
  assert.equal(getCartridgeEntryUrl('dune-rts'), '../../examples/dune-rts/index.html');
});

test('E2: createArenaStudio boots multi-game host with 3 cartridges and valid Android flavors manifest', () => {
  const studio = createArenaStudio({ port: 0 });
  assert.equal(studio.games.length, 3);
  assert.equal(typeof studio.server.start, 'function');
  assert.equal(typeof studio.server.close, 'function');
  const flavors = JSON.parse(fs.readFileSync(new URL('../../android-apk/flavors.json', import.meta.url), 'utf8'));
  assert.equal(flavors.defaultGame, 'red-alert');
  assert.equal(Object.keys(flavors.flavors).length, 3);
});
