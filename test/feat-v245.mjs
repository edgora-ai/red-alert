import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { pickPriorityAirThreat, Commander } from '../src/sim/ai.js';
import { updatePower } from '../src/sim/economy.js';

test('V245: Normal/Hard AI scrambles SAM focus-fire & mobile AA against incoming Kirov/Carrier while Easy AI stays gentle, and low-power hog ignores powered-off buildings', () => {
  const { world: w } = createMatch({ seed: 24501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  w.addBuilding('enemy', 'npower', eYard.tx - 4, eYard.ty);
  const eSam = w.addBuilding('enemy', 'sam', eYard.tx + 4, eYard.ty);
  const eHunter = w.addUnit('enemy', 'hunter', eYard.x + 3, eYard.y + 3);
  const pReaper = w.addUnit('player', 'reaper', eYard.x + 7, eYard.y + 1);
  const pKirov = w.addUnit('player', 'kirov', eYard.x + 8, eYard.y + 2);
  w.tick();

  // Priority air threat ranks Kirov above closer Reaper UAV
  const picked = pickPriorityAirThreat(w, 'enemy', [eYard], 22);
  assert.equal(picked?.id, pKirov.id, 'Kirov outranks closer light Reaper UAV');

  // Easy AI stays gentle (no surgical AA scramble)
  const easyAi = new Commander(w, 'enemy', 'easy');
  easyAi.scrambleAirDefense();
  assert.equal(eSam.focusTargetId, undefined, 'Easy AI does not surgical-scramble SAM');

  // Normal AI locks SAM + scrambles Hunter directly onto Kirov!
  const normAi = new Commander(w, 'enemy', 'normal');
  normAi.scrambleAirDefense();
  assert.equal(eSam.focusTargetId, pKirov.id, 'Normal AI locks SAM focus-fire onto Kirov');
  assert.equal(eHunter.targetId, pKirov.id, 'Normal AI scrambles mobile AA directly onto Kirov');

  // Low-power hog diagnostic ignores manually powered-off buildings!
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  const pPrism = w.addBuilding('player', 'prism_tower', pYard.tx + 4, pYard.ty);
  pPrism.poweredOff = true; // -50⚡ turned OFF -> must NOT be blamed!
  const pFactory = w.addBuilding('player', 'factory', pYard.tx + 7, pYard.ty);
  const pRef = w.addBuilding('player', 'refinery', pYard.tx + 4, pYard.ty + 4);
  w.addBuilding('player', 'radar', pYard.tx + 7, pYard.ty + 4); // push over 100 supply
  w.messages.length = 0;
  w.power.player.low = false;
  updatePower(w);
  assert.equal(w.power.player.low, true);
  const lowMsg = w.messages.find(m => m.text.includes('耗电大头'));
  assert.ok(lowMsg, 'low power diagnostic emitted');
  assert.ok(!lowMsg.text.includes('光棱'), `powered-off Prism Tower must not be blamed as power hog: ${lowMsg.text}`);
  assert.ok(pFactory && pRef && pReaper);
});
