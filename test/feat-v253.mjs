import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Input } from '../src/input/input.js';
import { PRO_CHORD_SHORTCUTS } from '../src/input/keybinds.js';
import { Commander, pickCombatScrapWreck } from '../src/sim/ai.js';

function makeInput(world) {
  const cam = { x: 20, y: 20, dist: 24 };
  const pings = [];
  const toasts = [];
  const game = {
    selection: new Set(),
    userPlay: false,
    userCam: false,
    minimap: { pingFocus: (x, y, c) => pings.push({ x, y, c }) },
    ui: { toast: (m) => toasts.push(m) },
  };
  const input = Object.create(Input.prototype);
  input.world = world;
  input.cam = cam;
  input.game = game;
  input.sound = { play() {} };
  input.clearTabPool = () => {};
  return { input, game, cam, pings, toasts };
}

test('V253: Shift+Alt+I locks onto endangered/wounded/idle Harvesters first & pans camera while Alt+I selects all', () => {
  const { world: w } = createMatch({ seed: 25301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  // Clear starting harvesters to build a controlled scenario
  for (const h of w.unitsOf('player').filter(u => u.type === 'harvester')) h.dead = true;
  const healthy = w.addUnit('player', 'harvester', yard.x + 4, yard.y + 4);
  healthy.harvest = { state: 'loading' };
  const wounded = w.addUnit('player', 'harvester', yard.x + 12, yard.y + 5);
  wounded.hp = Math.round(wounded.maxHp * 0.55);
  wounded.harvest = { state: 'loading' };
  const underFire = w.addUnit('player', 'harvester', yard.x + 18, yard.y + 8);
  underFire.lastHitTick = w.tickCount;
  underFire.harvest = { state: 'toOre' };

  const { input, game, cam, pings } = makeInput(w);

  // Alt+I selects all 3 harvesters
  const all = input.selectHarvesters(false, false);
  assert.equal(all.length, 3);
  assert.equal(game.selection.size, 3);

  // Shift+Alt+I filters ONLY the 2 urgent harvesters (excluding healthy loading harvester) and prioritizes underFire first!
  const urgent = input.selectHarvesters(true, true);
  assert.equal(urgent.length, 2);
  assert.equal(urgent[0].id, underFire.id, 'under-fire harvester takes top urgency');
  assert.equal(game.selection.has(healthy.id), false, 'healthy mining harvester excluded');
  assert.equal(game.selection.has(wounded.id), true);
  assert.equal(cam.x, underFire.x);
  assert.equal(cam.y, underFire.y);
  assert.equal(pings[pings.length - 1].c, '#ff5a48', 'red distress ping fired on under-fire harvester');

  // PRO_CHORD_SHORTCUTS synced & EN pure
  const entry = PRO_CHORD_SHORTCUTS.find(s => s.keys === 'Alt+I');
  assert.ok(entry && /Shift/.test(entry.en) && /Shift/.test(entry.zh));
  assert.equal(/[\u4e00-\u9fff]/.test(entry.en), false);
});

test('V253: Normal/Hard AI deterministically dispatches un-maxed combat vehicles to scavenge nearby battlefield wrecks', () => {
  const { world: w } = createMatch({ seed: 25302, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  // Clear starting enemy combat units to keep test focused
  for (const u of w.unitsOf('enemy')) u.dead = true;

  const maxedTank = w.addUnit('enemy', 'tyrant', eYard.x - 4, eYard.y - 4);
  maxedTank.scrapLevel = 2;
  const freshTank = w.addUnit('enemy', 'tyrant', eYard.x - 6, eYard.y - 4);
  freshTank.scrapLevel = 0;

  w.wrecks.push({ id: 777, x: eYard.x - 5, y: eYard.y - 5, value: 280, unitType: 'prism', side: 'player', ttl: 400, max: 600 });

  const pick = pickCombatScrapWreck(w, 'enemy', 8.0);
  assert.ok(pick, 'nearby wreck matched');
  assert.equal(pick.unit.id, freshTank.id, 'AI prefers un-maxed scrapLevel < 2 combat vehicle over maxed Lv2 tank');
  assert.equal(pick.wreck.id, 777);

  // Normal Commander dispatches move order to scavenge; Easy Commander stays forgiving
  const normAi = new Commander(w, 'enemy', 'normal');
  normAi.scrapScavengeCd = 0;
  normAi.scavengeCombatWrecks();
  assert.equal(freshTank.order?.type, 'move', 'Normal AI orders fresh tank to pick up nearby wreck');
  assert.equal(Math.round(freshTank.order.x), Math.round(eYard.x - 5));

  const freshEasy = w.addUnit('enemy', 'cheetah', eYard.x - 5.2, eYard.y - 5.2);
  const easyAi = new Commander(w, 'enemy', 'easy');
  easyAi.scrapScavengeCd = 0;
  easyAi.scavengeCombatWrecks();
  assert.equal(freshEasy.order?.type, 'idle', 'Easy AI skips aggressive scrap scavenging');
});
