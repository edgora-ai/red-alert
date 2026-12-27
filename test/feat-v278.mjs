import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { enterGarrison, GARRISON_AUTO_EVAC_HP } from '../src/sim/garrison.js';
import { setLang, locText } from '../src/i18n/i18n.js';

test('V278: Garrisoned Urban Bunker auto-evacuates veteran infantry at 100% HP when <= 16% structural integrity, with zero EN CJK', () => {
  const { world: w } = createMatch({ seed: 27801, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const yard = w.buildingsOf('player').find(b => b.type === 'yard');
  const bunker = w.addBuilding('neutral', 'bunker_civ', yard.tx + 7, yard.ty + 5);

  const vet = w.addUnit('player', 'rifle', bunker.x - 1.2, bunker.y);
  vet.level = 2;
  vet.kills = 7;
  const origHp = vet.hp;
  assert.equal(enterGarrison(w, vet, bunker), true);
  assert.equal(bunker.side, 'player');
  assert.equal(bunker.garrison.length, 1);

  // At 50% HP, garrison stays inside
  bunker.hp = Math.round(bunker.maxHp * 0.5);
  w.tick();
  assert.equal(bunker.garrison.length, 1, 'Bunker at 50% HP must NOT auto-evacuate');

  // At 15% HP (<= GARRISON_AUTO_EVAC_HP), garrison auto-evacuates at 100% HP & preserves veteran rank
  bunker.hp = Math.max(1, Math.floor(bunker.maxHp * (GARRISON_AUTO_EVAC_HP - 0.02)));
  w.tick();
  assert.equal(bunker.garrison.length, 0, 'Critical bunker must auto-evacuate');
  assert.equal(bunker.side, 'neutral', 'Evacuated bunker reverts to neutral');
  const saved = w.unitsOf('player').find(u => u.type === 'rifle' && u.kills === 7);
  assert.ok(saved, 'Veteran trooper must survive auto-evacuation');
  assert.equal(saved.hp, origHp, 'Auto-evacuated trooper preserves 100% HP instead of 55% collapse damage');
  assert.equal(saved.level, 2, 'Veteran rank preserved');

  // Verify EN localization produces zero CJK
  setLang('en');
  try {
    const fxEn = locText('🚨 堡垒危急·紧急撤离!');
    const msgEn = locText('🚨 堡垒危损，2 名驻守步兵已自动紧急撤离保命！');
    assert.ok(fxEn.includes('AUTO-EVAC'));
    assert.ok(msgEn.includes('auto-evacuated safely'));
    assert.equal(/[\u4e00-\u9fff]/.test(fxEn + msgEn), false, 'EN auto-evac strings must have zero CJK');
  } finally {
    setLang('zh');
  }
});
