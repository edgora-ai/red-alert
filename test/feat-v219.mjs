import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';

test('V219: shot-down aircraft emit deterministic spiraling airCrash FX (with heavy flag for gunship/carrier) and renderer banks flying craft', () => {
  const { world: w } = createMatch({ seed: 21901, map: 'river', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const reaper = w.addUnit('player', 'reaper', 30, 30);
  reaper.dir = 0.65;
  w.fx.length = 0;
  w.killEntity(reaper, null);
  const rc = w.fx.find(f => f.type === 'airCrash');
  assert.ok(rc, 'destroyed reaper emits airCrash FX');
  assert.equal(rc.heavy, false);
  assert.equal(rc.unitType, 'reaper');

  const carrier = w.addUnit('enemy', 'carrier', 50, 48);
  w.fx.length = 0;
  w.killEntity(carrier, null);
  const cc = w.fx.find(f => f.type === 'airCrash');
  assert.ok(cc && cc.heavy === true, 'destroyed carrier emits heavy airCrash FX');

  // Kirov still uses kirovCrash (and NOT double-spawning airCrash)
  const kirov = w.addUnit('enemy', 'kirov', 48, 48);
  w.fx.length = 0;
  w.killEntity(kirov, null);
  assert.equal(w.fx.some(f => f.type === 'kirovCrash'), true);
  assert.equal(w.fx.some(f => f.type === 'airCrash'), false);

  const esSrc = fs.readFileSync('src/render/entitySync.js', 'utf8');
  const fxSrc = fs.readFileSync('src/render/fxPowersAndSupers.js', 'utf8');
  assert.match(esSrc, /rec\._airBank/);
  assert.match(fxSrc, /else if \(f\.type === 'airCrash'\)/);
  assert.match(fxSrc, /_airCrashGeo/);
  assert.match(fxSrc, /onWater/);
});
