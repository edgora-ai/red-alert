// Phase 12 Verification:
// 1. Complete Easy/Normal AI Fog-of-War fairness in scrambleAirDefense, defendBase, managePowerGrid & focusShreddedTargets
// 2. Semantic entity trait consolidation (isHeavyGroundVehicle, isEpicUnit, isHighValueUnit, isKeyStructure, isCapitalAir)
// 3. Multi-flavor Android deep-link placeholder (${deepLinkScheme}) & flavor-aware nativeDeepLinkBase()

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { Commander, pickPriorityAirThreat, pickShatterFocusTarget } from '../src/sim/ai.js';
import { nativeDeepLinkBase } from '../src/platform/runtime.js';
import {
  isHeavyGroundVehicle,
  isEpicUnit,
  isHighValueUnit,
  isKeyStructure,
  isCapitalAir,
} from '../src/data/entityTraits.js';

test('Phase 12.1: Normal AI respects Fog of War & stealth in scrambleAirDefense, defendBase, and focusShreddedTargets', () => {
  const { world: w } = createMatch({
    seed: 12101,
    map: 'plains',
    mode: GAME_MODES.classic,
    seats: presetSeats(2, false, 'normal', false),
  });
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  // Place a Kirov 16 tiles away (<= 22 scramble range, > yard sight ~10) in unexplored fog
  const farKirov = w.addUnit('player', 'kirov', eYard.x - 16, eYard.y + 4);
  const eHunter = w.addUnit('enemy', 'hunter', eYard.x + 2, eYard.y + 2);
  w.tickCount++;

  const normAi = new Commander(w, 'enemy', 'normal');
  assert.equal(pickPriorityAirThreat(w, 'enemy', [eYard], 22, { fairFog: true }), null, 'Fogged Kirov is hidden under fairFog');
  normAi.aaScrambleCd = 0;
  normAi.scrambleAirDefense();
  assert.notEqual(eHunter.targetId, farKirov.id, 'Normal AI does NOT scramble AA onto fogged Kirov');

  // Once Kirov flies inside vision (dist 5) -> Normal AI scrambles immediately!
  farKirov.x = eYard.x - 4;
  farKirov.y = eYard.y + 2;
  w.tickCount++;
  normAi.aaScrambleCd = 0;
  normAi.scrambleAirDefense();
  assert.equal(eHunter.targetId, farKirov.id, 'Normal AI legitimately scrambles AA once Kirov enters sight');

  // Stealth Ghost Sniper cloaked 10 tiles from enemy base (<= 15 defendBase scan) must NOT trigger maphack interception!
  farKirov.dead = true;
  eHunter.order = { type: 'idle' };
  eHunter.targetId = null;
  const cloakedSniper = w.addUnit('player', 'sniper', eYard.x - 10, eYard.y);
  cloakedSniper.revealed = 0;
  w.tickCount++;
  normAi.defendCd = 0;
  normAi.defendBase();
  assert.equal(eHunter.order?.type, 'idle', 'Normal AI defendBase does NOT maphack cloaked Ghost Sniper');

  // Shredded Apoc in fog (11 tiles from prism, > sight 8) must NOT trigger fairFog shatter focus
  const fogApoc = w.addUnit('player', 'apoc', 12, 12);
  fogApoc.shred = 3;
  const aiPrism = w.addUnit('enemy', 'prism', 23, 12); // dist 11 (> sight 8, <= 13 shatter range)
  w.tickCount++;
  assert.equal(pickShatterFocusTarget(w, 'enemy', 13, { fairFog: true }), null, 'Fogged shredded Apoc ignored under fairFog');
  fogApoc.x = 18; // dist 5 <= sight 8 -> spotted!
  w.tickCount++;
  const seenPlan = pickShatterFocusTarget(w, 'enemy', 13, { fairFog: true });
  assert.equal(seenPlan?.target?.id, fogApoc.id, 'Spotted shredded Apoc targeted legitimately');
  assert.ok(aiPrism);
});

test('Phase 12.2: Declarative semantic entity traits classify heavy ground, epic, HV units, key structures & capital air', () => {
  assert.equal(isHeavyGroundVehicle('cheetah'), true);
  assert.equal(isHeavyGroundVehicle('mlrs'), true);
  assert.equal(isHeavyGroundVehicle('rifle'), false);
  assert.equal(isHeavyGroundVehicle('kirov'), false);

  assert.equal(isEpicUnit('titan'), true);
  assert.equal(isEpicUnit('carrier'), true);
  assert.equal(isEpicUnit('cheetah'), false);

  assert.equal(isHighValueUnit('vanguard'), true);
  assert.equal(isHighValueUnit('mcv'), true);
  assert.equal(isHighValueUnit('rifle'), false);

  assert.equal(isKeyStructure('yard'), true);
  assert.equal(isKeyStructure('npower'), true);
  assert.equal(isKeyStructure('laser'), false);

  assert.equal(isCapitalAir('carrier'), true);
  assert.equal(isCapitalAir('gunship'), true);
  assert.equal(isCapitalAir('ghost'), false);
});

test('Phase 12.3: Android manifest uses flavor ${deepLinkScheme} placeholder & JS nativeDeepLinkBase resolves all 3 cartridges', () => {
  const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.match(manifest, /android:scheme="\$\{deepLinkScheme\}"/, 'AndroidManifest uses flavor placeholder instead of hardcoded futurewar');
  const mainKt = fs.readFileSync('android/app/src/main/java/com/futurewar/redalert/MainActivity.kt', 'utf8');
  assert.match(mainKt, /"game"/, 'MainActivity deep link allowlist accepts game cartridge parameter');

  assert.equal(nativeDeepLinkBase('red-alert'), 'futurewar://play');
  assert.equal(nativeDeepLinkBase('star-rift'), 'starrift://play');
  assert.equal(nativeDeepLinkBase('dune-rts'), 'dunerts://play');
  assert.equal(nativeDeepLinkBase(null), 'futurewar://play');
});
