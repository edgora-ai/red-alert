import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { embarkUnit } from '../src/sim/garrison.js';
import { computeTransportCargoFrac, computeEntityStatusChips } from '../src/render/entityHud.js';

test('V151: Occupied Urban Bunker shows 3D 🏰 garrison occupancy chip with allied vs hostile color coding', () => {
  const { world } = createMatch({ mode: 'classic', map: 'urban', seed: 15101 });
  const bunker = [...world.entities.values()].find(e => e.kind === 'building' && e.type === 'bunker_civ');
  assert.ok(bunker, 'urban map spawns bunker_civ');

  // Empty bunker shows no garrison chip
  assert.equal(computeEntityStatusChips(world, bunker, true).some(c => c.text.includes('🏰')), false);

  // Friendly garrison (2/cap) -> emerald/cyan chip
  const cap = BUILDINGS.bunker_civ.garrisonCap;
  bunker.side = 'player';
  bunker.garrison = [{ id: 901, type: 'rifle', hp: 100, maxHp: 120 }, { id: 902, type: 'rocket', hp: 100, maxHp: 100 }];
  const friendlyChips = computeEntityStatusChips(world, bunker, true);
  const fChip = friendlyChips.find(c => c.text === `🏰 2/${cap}`);
  assert.ok(fChip, `friendly garrisoned bunker emits 🏰 2/${cap} chip`);
  assert.equal(fChip.bd, '#57f2c4');

  // Hostile garrison (3/cap) -> crimson warning chip
  bunker.side = 'enemy';
  bunker.garrison.push({ id: 903, type: 'sniper', hp: 90, maxHp: 90 });
  const hostileChips = computeEntityStatusChips(world, bunker, true);
  const hChip = hostileChips.find(c => c.text === `🏰 3/${cap}`);
  assert.ok(hChip, `hostile garrisoned bunker emits 🏰 3/${cap} chip`);
  assert.equal(hChip.bd, '#ff6e5a');
});

test('V151: Amphibious Hovercraft shows fog-safe 3D 🚤 cargo chip & capacity sub-bar fraction', () => {
  const { world } = createMatch({ mode: 'classic', map: 'river', seed: 15102 });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const hc = world.addUnit('player', 'hovercraft', yard.x + 4, yard.y + 4);
  const rifle = world.addUnit('player', 'rifle', yard.x + 4.3, yard.y + 4.2);
  const tank = world.addUnit('player', 'cheetah', yard.x + 4.5, yard.y + 4.3);

  assert.equal(computeTransportCargoFrac(world, hc), 0);
  assert.equal(computeEntityStatusChips(world, hc, true).some(c => c.text.includes('🚤')), false);

  assert.equal(embarkUnit(world, rifle, hc), true, 'rifle embarks (weight 1)');
  assert.equal(embarkUnit(world, tank, hc), true, 'cheetah embarks (weight 2)');

  // Total 3/6 = 0.5
  assert.equal(computeTransportCargoFrac(world, hc), 0.5);
  const pChips = computeEntityStatusChips(world, hc, true);
  assert.ok(pChips.some(c => c.text === '🚤 3/6'), 'friendly hovercraft shows 🚤 3/6 chip');

  // Enemy hovercraft cargo MUST NOT leak to live player, but MUST show in replay/observer mode
  const eYard = world.buildingsOf('enemy').find(b => b.type === 'yard');
  const eHc = world.addUnit('enemy', 'hovercraft', eYard.x - 4, eYard.y - 4);
  const eRifle = world.addUnit('enemy', 'rifle', eYard.x - 4.2, eYard.y - 4.2);
  assert.equal(embarkUnit(world, eRifle, eHc), true);

  assert.equal(computeTransportCargoFrac(world, eHc), null, 'enemy hovercraft cargo fraction hidden from live player');
  assert.equal(computeEntityStatusChips(world, eHc, true).some(c => c.text.includes('🚤')), false, 'enemy hovercraft chip hidden from live player');

  world.replaying = true;
  assert.equal(computeTransportCargoFrac(world, eHc), 1 / 6, 'replay mode reveals enemy hovercraft cargo fraction');
  assert.ok(computeEntityStatusChips(world, eHc, true).some(c => c.text === '🚤 1/6'), 'replay mode reveals enemy hovercraft 🚤 1/6 chip');
});
