import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { MINE_RULES } from '../src/sim/mines.js';

test('V283: Idle Engineer passively welds nearby damaged structures & auto-sweeps detected enemy mines without peeking undetected mines', () => {
  const { world: w } = createMatch({ seed: 28301, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');

  // 1) Passive structure welding within 3.2 tiles
  const turret = w.addBuilding('player', 'laser', yard.tx + 6, yard.ty + 4);
  turret.hp = Math.round(turret.maxHp * 0.5);
  const startHp = turret.hp;
  const eng = w.addUnit('player', 'engineer', turret.x - 2.0, turret.y);

  for (let i = 0; i < 24; i++) w.tick();
  assert.ok(turret.hp > startHp, `Idle Engineer must passively weld nearby damaged turret (${turret.hp} > ${startHp})`);
  assert.ok(w.fx.some(f => f.type === 'weldArc') || turret.hp >= startHp + 8, 'Passive building weld should progress smoothly');

  // Restore turret to full HP so Engineer moves to Priority 3 (mine sweep)
  turret.hp = turret.maxHp;

  // 2) Undetected enemy mine at 5.2 tiles (> specialist 4.8 detect radius) must NOT trigger auto-sweep (fog-safe!)
  const eng2 = w.addUnit('player', 'engineer', yard.x + 12, yard.y + 10);
  const hiddenMine = { id: 901, side: 'enemy', x: eng2.x + 5.2, y: eng2.y, arm: 0, life: 5000 };
  w.mines.push(hiddenMine);
  for (let i = 0; i < 12; i++) w.tick();
  assert.equal(w.mines.some(m => m.id === 901), true, 'Undetected mine beyond 4.8 detect radius must NOT be cheated');
  assert.equal(eng2.path, null, 'Engineer must stay idle for undetected mine');

  // 3) Detected enemy mine at 4.0 tiles (inside Engineer 4.8 detectSpecialist radius) -> auto-walks & disarms (+$50 bounty)!
  const credBefore = w.credits.player;
  const seenMine = { id: 902, side: 'enemy', x: eng2.x - 4.0, y: eng2.y, arm: 0, life: 5000 };
  w.mines.push(seenMine);
  for (let i = 0; i < 90; i++) w.tick();
  assert.equal(w.mines.some(m => m.id === 902), false, 'Detected enemy mine within 5.5 tiles must be auto-swept');
  assert.ok(w.credits.player >= credBefore + MINE_RULES.disarmBounty, 'Auto-sweeping mine awards disarm bounty');
});
