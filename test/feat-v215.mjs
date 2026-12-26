import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { computeAceBounty, awardAceBounty } from '../src/sim/tricks.js';
import { buildHoverCardData } from '../src/render/ui.js';

test('V215: computeAceBounty awards $500 for Lv3 Elite Ace & $750 for Boss, synced with hoverCard and 3D wantedRing', () => {
  const { world: w } = createMatch({ seed: 21501, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  const killer = w.addUnit('player', 'prism', 40, 40);
  const foeAce = w.addUnit('enemy', 'tyrant', 43, 40);
  const foeBoss = w.addUnit('enemy', 'apoc', 44, 41);
  foeBoss.isBoss = true;
  w.addXp(foeAce, 700);
  assert.equal(foeAce.level, 2, 'max veteran level is 2 (Lv3 Elite Ace)');

  // 1) Pure bounty calculation fixes dead lvl >= 3 bug: Lv3 Ace = $500, Boss = $750
  assert.equal(computeAceBounty(foeAce), 500, 'Lv3 Elite Ace pays $500');
  assert.equal(computeAceBounty(foeBoss), 750, 'Boss pays $750');
  const rookie = w.addUnit('enemy', 'cheetah', 45, 42);
  assert.equal(computeAceBounty(rookie), 0, 'Lv1 rookie pays $0');

  // 2) hoverCard displays exact synced bounty in EN (zero CJK) and ZH
  w.updateFog();
  const cardAceEn = buildHoverCardData(w, foeAce, true);
  assert.ok(cardAceEn?.tags.some(t => t.text === '💰 Bounty +$500'), 'EN hoverCard shows exact $500 Ace bounty');
  assert.equal(/[\u4e00-\u9fff]/.test(cardAceEn.tags.map(t => t.text).join(' ')), false);

  const cardBossEn = buildHoverCardData(w, foeBoss, true);
  assert.ok(cardBossEn?.tags.some(t => t.text === '👑 Boss Bounty +$750'), 'EN hoverCard shows exact $750 Boss bounty');

  // 3) Killing enemy Lv3 Ace actually credits $500
  const before = w.credits.player;
  const paid = awardAceBounty(w, foeAce, killer);
  assert.equal(paid, 500);
  assert.equal(w.credits.player, before + 500);

  // 4) 3D wantedRing uses shared geometries and is disposed/hidden cleanly in renderer & entityHud
  const hudSrc = fs.readFileSync('src/render/entityHud.js', 'utf8');
  const renSrc = fs.readFileSync('src/render/renderer.js', 'utf8');
  assert.match(hudSrc, /rec\.wantedRing/);
  assert.match(hudSrc, /_wantedGeos/);
  assert.match(renSrc, /if \(rec\.wantedRing\) rec\.wantedRing\.visible = false;/);
  assert.match(renSrc, /this\.disposeModel\(rec\.wantedRing\)/);
});
