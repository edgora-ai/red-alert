import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { Commander } from '../src/sim/ai.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';

test('V64: Commander.tick() in 1v1 and 4v4 reliably triggers AI hero skills and commander powers (modulo bug fixed)', () => {
  // 1v1 slot=2 (previously tickCount % 45 === 18 could NEVER fire on 15-tick Commander cadence)
  const m1 = createMatch({ seed: 6401, map: 'plains', mode: GAME_MODES.classic, diff: 'normal' });
  const w1 = m1.world;
  const c1 = m1.commanders[0];
  const volkov = w1.addUnit('enemy', 'volkov', 48, 48);
  w1.addUnit('player', 'tyrant', 50, 48);
  w1.addUnit('player', 'tyrant', 48, 50);
  w1.addUnit('player', 'tyrant', 46, 48);
  let cast = false;
  for (let i = 0; i < 60; i++) {
    w1.tickCount++;
    c1.tick();
    if (volkov.skillCd > 0) { cast = true; break; }
  }
  assert.ok(cast, '1v1 Normal AI Volkov must cast Tesla Storm via Commander.tick() within 60 ticks');

  // 4v4 multi-seat (previously staggered timers misaligned with tickCount % 90)
  const m4 = createMatch({ seed: 6402, map: 'plains', mode: GAME_MODES.classic, diff: 'normal', seats: presetSeats(8, true, 'normal', true) });
  const w4 = m4.world;
  const cmd2 = m4.commanders.find(c => w4.sides[c.side].slot === 2);
  assert.ok(cmd2, 'slot 2 commander exists in 4v4');
  const s2 = cmd2.side;
  w4.addBuilding(s2, 'radar', 20, 20);
  w4.credits[s2] = 5000;
  if (w4.sides[s2].faction === 'enemy') {
    const t1 = w4.addUnit(s2, 'tyrant', 40, 40);
    const t2 = w4.addUnit(s2, 'tyrant', 41.5, 40);
    t1.hp = t1.maxHp * 0.7;
    t2.hp = t2.maxHp * 0.7;
  } else {
    cmd2.waveNo = 2;
    const foeSide = w4.seats.find(st => w4.hostile(s2, st.side)).side;
    w4.addUnit(foeSide, 'apoc', 40, 40);
    w4.addUnit(foeSide, 'apoc', 41.5, 40);
    w4.addUnit(foeSide, 'tyrant', 40, 41.5);
  }
  let powerUsed = false;
  for (let i = 0; i < 120; i++) {
    w4.tickCount++;
    cmd2.tick();
    const cds = w4.powerCd?.[s2] || {};
    if (Object.values(cds).some(v => v > 0)) { powerUsed = true; break; }
  }
  assert.ok(powerUsed, '4v4 slot 2 AI commander must reliably trigger commander support powers');
});

test('V64: AI superweapon targets highest-value cluster, recovers lost core buildings, builds NPower/SAM, hijacks & field-repairs', () => {
  const m = createMatch({ seed: 6403, map: 'plains', mode: GAME_MODES.classic, diff: 'hard' });
  const w = m.world;
  const ai = new Commander(w, 'enemy', 'hard', { personality: 'tech' });

  // 1) Smart superweapon cluster targeter prefers dense Factory+NPower+Apoc cluster over isolated Yard
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  assert.ok(pYard);
  const clusterX = 48, clusterY = 48;
  w.addBuilding('player', 'factory', clusterX, clusterY);
  w.addBuilding('player', 'npower', clusterX + 2, clusterY);
  w.addUnit('player', 'titan', clusterX, clusterY + 2);
  w.addUnit('player', 'titan', clusterX + 1.5, clusterY + 2);
  const superTgt = ai.pickSuperTarget();
  assert.ok(superTgt, 'pickSuperTarget returns a target');
  assert.ok(Math.hypot(superTgt.x - clusterX, superTgt.y - clusterY) <= 4,
    `Hard AI should target dense Titan+Factory+NPower cluster (${superTgt.x.toFixed(1)},${superTgt.y.toFixed(1)}) instead of isolated yard`);

  // 2) Post-opening core building recovery + NPower + reactive SAM
  ai.bi = 99;
  for (const b of w.buildingsOf('enemy')) {
    if (b.type !== 'yard') w.entities.delete(b.id);
  }
  w.credits.enemy = 1500;
  w.power.enemy = { supply: 150, demand: 50, low: false };
  assert.equal(ai.nextBuilding(), 'refinery', 'rebuilds sole lost refinery without waiting for $3000 surplus');
  w.addBuilding('enemy', 'refinery', 74, 14);
  assert.equal(ai.nextBuilding(), 'barracks', 'rebuilds sole lost barracks');
  w.addBuilding('enemy', 'barracks', 74, 18);
  assert.equal(ai.nextBuilding(), 'factory', 'rebuilds sole lost factory');
  w.addBuilding('enemy', 'factory', 70, 14);
  assert.equal(ai.nextBuilding(), 'radar', 'rebuilds sole lost radar');
  w.addBuilding('enemy', 'radar', 70, 18);
  w.power.enemy = { supply: 60, demand: 130, low: true };
  assert.equal(ai.nextBuilding(), 'npower', 'chooses NPower when Radar exists and power deficit is large');
  w.power.enemy = { supply: 300, demand: 100, low: false };
  w.addUnit('player', 'gunship', 30, 30);
  assert.equal(ai.nextBuilding(), 'sam', 'reactively builds SAM when player fields air units');

  // 3) Opportunistic Engineer hijack on stunned enemy heavy armor + field-repair on wounded Yard
  for (const e of [...w.entities.values()]) {
    if (e.kind === 'building' && ['outpost', 'derrick', 'uplink', 'hospital', 'bridge_hut'].includes(e.type)) {
      w.entities.delete(e.id);
    }
  }
  const eng = w.addUnit('enemy', 'engineer', 50, 50);
  const stunnedApoc = w.addUnit('player', 'apoc', 56, 50);
  stunnedApoc.stun = 60;
  ai.tryCapture();
  assert.equal(eng.order?.type, 'hijack', 'idle Hard AI engineer rushes to hijack nearby EMP-stunned heavy vehicle');
  assert.equal(eng.order?.targetId, stunnedApoc.id);

  // Field-repair wounded core Yard when no hijack/wreck targets exist
  w.entities.delete(stunnedApoc.id);
  w.wrecks = [];
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  eYard.hp = eYard.maxHp * 0.45;
  eng.order = { type: 'idle' };
  eng.path = null;
  eng.x = eYard.x - 4;
  eng.y = eYard.y;
  w.credits.enemy = 500; // below mine-laying threshold so repair runs cleanly
  ai.tryCapture();
  assert.equal(eng.order?.type, 'fieldRepair', 'idle Hard AI engineer field-repairs critically damaged Construction Yard');
  assert.equal(eng.order?.targetId, eYard.id);

  // 4) Perimeter base defense against silent intruder + EN ally ping translation
  const guardTank = w.addUnit('enemy', 'tyrant', eYard.x - 3, eYard.y + 3);
  const intruder = w.addUnit('player', 'cheetah', eYard.x - 8, eYard.y + 2);
  w.alerts = [];
  ai.defendCd = 0;
  ai.defendBase();
  assert.equal(guardTank.order?.type, 'attackmove', 'defendBase intercepts silent perimeter intruder near base');
  assert.ok(Math.hypot(guardTank.order.x - intruder.x, guardTank.order.y - intruder.y) <= 4.0,
    `defender rallied near intruder (${guardTank.order.x.toFixed(1)},${guardTank.order.y.toFixed(1)} vs ${intruder.x.toFixed(1)},${intruder.y.toFixed(1)})`);

  const enAck = translateZhToEn('🤝 [3 · 普通 AI] 收到，8 支部队正调兵驰援协防！');
  assert.ok(!/[\u4e00-\u9fff]/.test(enAck), `EN ally ping ack must have zero CJK: ${enAck}`);
  assert.ok(enAck.includes('8 allied units'));
});
