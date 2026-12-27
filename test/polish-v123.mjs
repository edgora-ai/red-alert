import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createSkirmish } from '../src/sim/world.js';
import { retreatDamagedUnits } from '../src/sim/combatTactics.js';
import { updateHarvester } from '../src/sim/economy.js';
import { collectTacticalAlerts, collectProductionQueues, buildHoverCardData } from '../src/ui/ui.js';
import { computeBuildingProdHud } from '../src/render/entityHud.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

test('V123: emergency load-shed [Alt+U] rescues defenses deterministically and auto-restores on power surplus', () => {
  const w = createSkirmish(12301, 'plains', GAME_MODES.classic);
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'unit') w.entities.delete(e.id);
  }
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const repair = w.addBuilding('player', 'repair', yard.tx + 4, yard.ty - 2);
  const radar = w.addBuilding('player', 'radar', yard.tx + 5, yard.ty + 1);
  const prism = w.addBuilding('player', 'prism_tower', yard.tx + 5, yard.ty + 4);
  w.tick();
  assert.equal(w.power.player.low, true, 'base starts in low power');

  // Low-power alert reports canShed: true
  const alertsBefore = collectTacticalAlerts(w, true);
  const lpAlert = alertsBefore.find(a => a.kind === 'lowPower');
  assert.ok(lpAlert && lpAlert.canShed === true, 'LOW POWER alert should expose canShed action');

  // Execute Emergency Load-Shed -> sheds repair + radar (non-defense), NEVER prism_tower!
  const shedOk = w.issueCommand('player', { type: 'shedPower' });
  assert.equal(shedOk, true);
  assert.equal(prism.poweredOff, undefined, 'defense turret must NEVER be shed');
  assert.equal(repair.poweredOff, true, 'repair bay shed first');
  assert.equal(radar.poweredOff, true, 'radar shed to restore green power');
  assert.equal(w.power.player.low, false, 'base grid back online immediately');

  // Hover card shows Powered Off badge & zero CJK in EN
  const hc = buildHoverCardData(w, radar, true);
  assert.ok(hc.tags.some(t => t.text.includes('Powered Off') && !HAS_CJK.test(t.text)), `hover tags: ${JSON.stringify(hc.tags)}`);

  // Powered-off Repair Bay is ignored by both repair pad tick & Alt+R retreat
  const tank = w.addUnit('player', 'cheetah', repair.x + 1, repair.y);
  tank.hp = tank.maxHp * 0.3;
  const hpBefore = tank.hp;
  w.updateRepairPads();
  assert.equal(tank.hp, hpBefore, 'powered-off repair bay must not heal');
  retreatDamagedUnits(w, 'player', [tank.id]);
  assert.ok(Math.hypot((tank.order?.x ?? 0) - repair.x, (tank.order?.y ?? 0) - repair.y) > 2.2, 'Alt+R skips powered-off repair bay');

  // Powered-off Refinery forces an already en-route harvester to reroute cleanly
  const ref = w.buildingsOf('player').find(b => b.type === 'refinery');
  const harv = w.addUnit('player', 'harvester', ref.x + 4, ref.y);
  harv.load = 350;
  harv.harvest = { state: 'toRefinery', refId: ref.id, timer: 0 };
  ref.poweredOff = true;
  updateHarvester(w, harv);
  assert.equal(harv.harvest.state, 'idle', 'harvester stops delivering to powered-off refinery');

  // Powered-off producing building shows paused in prodStrip & 3D entityHud, and is skipped by idleProd alert
  const fac = w.addBuilding('player', 'factory', yard.tx - 4, yard.ty);
  fac.poweredOff = true;
  w.tickCount = 1200;
  w.credits.player = 5000;
  assert.equal(collectTacticalAlerts(w, true).some(a => a.kind === 'idleProd'), false, 'powered-off factory must not trigger idleProd');
  fac.queue = ['cheetah'];
  fac.progress = 15;
  const qRows = collectProductionQueues(w, true);
  const facRow = qRows.find(r => r.id === fac.id);
  assert.equal(facRow?.paused, true, 'prodStrip marks powered-off producer paused');
  const hud = computeBuildingProdHud(w, fac);
  assert.equal(hud?.paused, true, '3D prodBar marks powered-off producer paused');

  // Build Power Plants to create surplus, then Alt+U auto-restores offline structures!
  w.addBuilding('player', 'npower', yard.tx - 4, yard.ty - 4);
  w.tick();
  assert.equal(w.power.player.low, false);
  const restoreOk = w.issueCommand('player', { type: 'shedPower' });
  assert.equal(restoreOk, true);
  assert.equal(ref.poweredOff, false, 'refinery auto-restored');
  assert.equal(fac.poweredOff, false, 'factory auto-restored');
  assert.equal(radar.poweredOff, false, 'radar auto-restored');
  assert.equal(repair.poweredOff, false, 'repair bay auto-restored');

  // EN zero-CJK translations for all shedPower messages
  setLang('en');
  try {
    const samples = [
      '⚡ 紧急减载成功：关停 2 座非防御建筑（+80⚡），防线电力已恢复！',
      '⚡ 已紧急减载 2 座建筑（+80⚡），仍缺 20⚡——请补建电厂！',
      '⚡ 已自动恢复 3 座待机建筑供电（消耗 110⚡）',
      '⚠ 当前富余电力（+10⚡）不足以重启待机建筑，请先补建电厂',
      '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！',
      '⚠ 电网正遭渗透短路瘫痪，需等待电力恢复',
    ];
    for (const s of samples) {
      const tr = locText(s);
      assert.ok(!HAS_CJK.test(tr), `EN leak for "${s}" -> "${tr}"`);
    }
  } finally {
    setLang('zh');
  }
});
