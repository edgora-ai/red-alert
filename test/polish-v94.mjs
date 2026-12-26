import test from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES, DIFFS, TICK_RATE } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { Commander } from '../src/sim/ai.js';

test('V94: Master AI expands naturally to secondary ore field via MCV & places expansion refinery near richest yard', () => {
  const m = createMatch({ seed: 9401, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const ai = m.commanders[0];
  assert.ok(ai, 'match has AI commander');
  const s = ai.side;
  const yard = w.buildingsOf(s).find(b => b.type === 'yard');
  assert.ok(yard, 'AI has main Construction Yard');
  const fac = w.addBuilding(s, 'factory', yard.tx - 4, yard.ty);
  w.credits[s] = 5000;
  w.tickCount = 220 * TICK_RATE;
  ai.decisionN = 8;

  // 1) AI queues MCV to expand to rich outer ore site
  const site = ai.findExpansionSite(yard);
  assert.ok(site, 'AI locates a valid secondary rich ore expansion site');
  ai.manageExpansion();
  assert.ok(fac.queue.includes('mcv'), 'AI queues MCV at War Factory when expansion conditions met');

  // 2) Once MCV arrives at expansion site, AI deploys 2nd Construction Yard
  const mcv = w.addUnit(s, 'mcv', site.x, site.y);
  ai.expandTarget = site;
  ai.decisionN = 16;
  ai.manageExpansion();
  const yards = w.buildingsOf(s).filter(b => b.type === 'yard');
  assert.equal(yards.length, 2, `AI deploys 2nd Construction Yard (MCV ${mcv.id})`);

  // 3) Next refinery via cmdPlaceNearBase automatically snaps near the new expansion yard with abundant ore
  const expYard = yards.find(y => y.id !== yard.id);
  w.sides[s].placing = 'refinery';
  const placed = w.cmdPlaceNearBase(s);
  assert.equal(placed, true, 'expansion refinery placed cleanly');
  const refs = w.buildingsOf(s).filter(b => b.type === 'refinery');
  const expRef = refs.find(r => Math.hypot(r.x - expYard.x, r.y - expYard.y) <= 15);
  assert.ok(expRef, 'new refinery automatically snapped beside expansion yard');
});

test('V94: Master AI actively counters stealth ambushes (Satellite Scan + fast flusher squad) & stations Tesla Trooper at Tesla Coil', () => {
  // 1) Counter-stealth on Allied Normal AI
  const m = createMatch({ seed: 9402, map: 'standard', mode: GAME_MODES.classic });
  const w = m.world;
  const blueAi = new Commander(w, 'player', 'normal');
  const sniper = w.addUnit('enemy', 'sniper', 42, 42);
  const victim = w.addUnit('player', 'cheetah', 38, 42);
  const flusher = w.addUnit('player', 'hunter', 34, 42);
  w.powerCd.player.scan = 0;

  w.onDamaged(victim, sniper);
  assert.ok(w.lastStealthAlert?.player, 'world records stealth shot origin breadcrumb');
  const scansBefore = (w.scans || []).length;
  blueAi.counterStealth();
  assert.ok((w.scans || []).length > scansBefore, 'Allied AI triggers Satellite Scan over stealth ambush point');
  assert.equal(flusher.order?.type, 'attackmove', 'AI dispatches idle fast flusher toward stealth ambush');

  // 2) Soviet AI stations idle Tesla Trooper beside Tesla Coil for Overcharge synergy
  const sovAi = m.commanders[0];
  const s = sovAi.side;
  const yard = w.buildingsOf(s).find(b => b.type === 'yard');
  const coil = w.addBuilding(s, 'tesla', yard.tx - 3, yard.ty + 2);
  const trooper = w.addUnit(s, 'tesla_trooper', coil.x - 6, coil.y);
  sovAi.decisionN = 6;
  sovAi.escortTeslaCoils();
  assert.equal(trooper.order?.type, 'move', 'Soviet AI stations idle Tesla Trooper beside Tesla Coil');
});
