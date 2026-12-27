import test from 'node:test';
import assert from 'node:assert/strict';
import { UNITS, BUILDINGS, WEAPONS, UPGRADES, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { SUB_FACTIONS } from '../src/sim/doctrines.js';
import { findPrismTowerSupporters } from '../src/sim/teamplay.js';
import { updateTurretOvercharge } from '../src/sim/tricks.js';
import { buildBuildingModel } from '../src/render/models.js';
import { WEAPON_VFX } from '../src/render/weaponVfx.js';
import { WEAPON_SOUND_KEYS } from '../src/audio/audio.js';
import { EN_ITEMS, translateZhToEn } from '../src/i18n/i18nCatalog.js';

const CJK = /[\u4e00-\u9fff]/;

test('V93: Doctrines match faction themes (skyborne -> Ghost UAV, shadow_raider -> Terror Drone) & Reaper reworked', () => {
  assert.equal(SUB_FACTIONS.skyborne.bonusUnits[0].type, 'ghost', 'Skyborne Wing grants actual Ghost UAV');
  assert.equal(UNITS[SUB_FACTIONS.skyborne.bonusUnits[0].type].fly, true, 'Skyborne bonus unit actually flies');
  assert.equal(SUB_FACTIONS.shadow_raider.bonusUnits[0].type, 'terror_drone', 'Shadow Raiders grants Soviet Terror Drone');
  assert.equal(UNITS[SUB_FACTIONS.shadow_raider.bonusUnits[0].type].side, 'enemy', 'Shadow Raiders bonus unit belongs to Soviet faction');

  // Reworked Reaper Strike UAV
  assert.ok(UNITS.reaper.hp >= 420, `Reaper HP buffed for $1800 cost (${UNITS.reaper.hp})`);
  assert.equal(WEAPONS.reaperW.burst, 2, 'Reaper fires twin Hellfire salvo');
  assert.ok(WEAPONS.reaperW.range >= 8.5, 'Reaper outranges standard base turrets');
  assert.ok(WEAPONS.reaperW.buildingMul >= 1.35, 'Reaper excels against enemy defenses & structures');
});

test('V93: Allied-exclusive Prism Tower relay link boosts damage by +40% per tower, refracts & overcharges via Vanguard', () => {
  assert.equal(BUILDINGS.prism_tower.side, 'player', 'Prism Tower is Allied-exclusive');
  assert.ok(BUILDINGS.yard.produces.includes('prism_tower'), 'Construction Yard produces Prism Tower');
  assert.ok(UPGRADES.lens.affects.includes('prismTowerW'), 'Focusing Lens upgrade boosts Prism Tower');

  // Build 1 solo tower vs 3 linked towers (supA/supB out of target range 8.2 so only mainT fires & relays amplify it!)
  const m1 = createMatch({ seed: 9301, map: 'standard', mode: GAME_MODES.classic });
  const w1 = m1.world;
  w1.addBuilding('player', 'npower', 10, 68);
  const t1 = w1.addBuilding('player', 'prism_tower', 30, 50);
  const tgt1 = w1.addUnit('enemy', 'apoc', 37.5, 50);
  const hpBefore1 = tgt1.hp;
  t1.targetId = tgt1.id;
  t1.cooldown = 0;
  m1.tick();
  const soloDmg = hpBefore1 - tgt1.hp;
  assert.ok(soloDmg > 0, `solo Prism Tower damages target (${soloDmg})`);

  const m2 = createMatch({ seed: 9301, map: 'standard', mode: GAME_MODES.classic });
  const w2 = m2.world;
  w2.addBuilding('player', 'npower', 10, 68);
  const mainT = w2.addBuilding('player', 'prism_tower', 30, 50);
  const supA = w2.addBuilding('player', 'prism_tower', 25, 48);
  const supB = w2.addBuilding('player', 'prism_tower', 25, 52);
  const tgt2 = w2.addUnit('enemy', 'apoc', 37.5, 50);
  assert.equal(findPrismTowerSupporters(w2, mainT).length, 2, 'detects 2 linked allied Prism Towers');

  const hpBefore2 = tgt2.hp;
  mainT.targetId = tgt2.id;
  mainT.cooldown = 0;
  supA.cooldown = 0;
  supB.cooldown = 0;
  m2.tick();
  const linkedDmg = hpBefore2 - tgt2.hp;
  assert.ok(linkedDmg > soloDmg * 1.65, `2-relay Prism Tower deals ~1.8x solo damage (${linkedDmg} vs ${soloDmg})`);
  assert.ok(w2.fx.some(f => f.type === 'prismLink'), 'emits converging prismLink relay beam VFX');
  assert.ok(supA.cooldown >= 10 && supB.cooldown >= 10, 'relay towers enter brief relay cooldown');

  // Vanguard overcharges Prism Tower
  const van = w2.addUnit('player', 'vanguard', mainT.x + 1.2, mainT.y);
  w2.tickCount = 6;
  updateTurretOvercharge(w2);
  assert.ok((mainT.overcharged || 0) > 0, `Vanguard (${van.id}) overcharges allied Prism Tower`);

  // Soviet cannot produce Prism Tower
  const enemyYard = w2.buildingsOf('enemy').find(b => b.type === 'yard');
  if (enemyYard) {
    w2.credits.enemy = 9999;
    w2.addBuilding('enemy', 'radar', enemyYard.tx + 3, enemyYard.ty);
    const qBefore = enemyYard.queue.length;
    w2.issueCommand('enemy', { type: 'produce', item: 'prism_tower' });
    assert.equal(enemyYard.queue.length, qBefore, 'Soviet faction cannot queue Allied Prism Tower');
  }

  // CAD 3D model, VFX, Audio, EN i18n
  const mesh = buildBuildingModel('prism_tower', 'player');
  assert.ok(mesh && mesh.children.length >= 6 && mesh.userData.prism, 'buildCadPrismTower produces multi-part CAD model with animated prism');
  assert.ok(WEAPON_VFX.prismTowerW, 'WEAPON_VFX registers prismTowerW');
  assert.ok(WEAPON_SOUND_KEYS.includes('prismTowerW'), 'audio WEAPON_SOUND_KEYS registers prismTowerW');
  assert.equal(EN_ITEMS.prism_tower, 'Prism Tower');
  const enTxt = translateZhToEn('✦ 光棱塔串联 ×3!');
  assert.ok(enTxt.includes('PRISM RELAY') && !CJK.test(enTxt), `Prism Tower relay text translates cleanly: ${enTxt}`);
});
