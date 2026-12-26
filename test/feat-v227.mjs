import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { buildSurvivalWaveRoster, summarizeSurvivalWave } from '../src/sim/survival.js';
import { formatSurvivalWaveIntel } from '../src/render/ui.js';

test('V227: Endless Survival exposes deterministic next-wave tactical intel & counter advice with zero EN CJK leaks', () => {
  // Wave 5 has stealth (mirage/sniper) + air (reaper) + artillery (mlrs) + 3 flanks
  const w5 = summarizeSurvivalWave(5);
  assert.equal(w5.waveNo, 5);
  assert.equal(w5.hasAir, true);
  assert.equal(w5.hasStealth, true);
  assert.equal(w5.hasArtillery, true);
  assert.equal(w5.flankCount, 3);
  assert.equal(w5.total, buildSurvivalWaveRoster(5).roster.length);

  // Wave 6 is Boss + Air (kirov + apoc)
  const w6 = summarizeSurvivalWave(6);
  assert.equal(w6.isBoss, true);
  assert.equal(w6.hasAir, true);
  assert.ok(w6.bossTypes.includes('kirov') && w6.bossTypes.includes('apoc'));

  // EN formatting has zero CJK and actionable counter tips
  const enFmt = formatSurvivalWaveIntel(w6, true);
  assert.ok(enFmt.chips.some(c => c.cls === 'boss' && c.text.includes('BOSS')));
  assert.ok(enFmt.chips.some(c => c.cls === 'air' && c.text.includes('AIR')));
  assert.match(enFmt.tooltip, /Counter:.*SAM \/ Anti-Air/);
  assert.equal(/[\u4e00-\u9fff]/.test(enFmt.tooltip + ' ' + enFmt.chips.map(c => c.text).join(' ')), false);

  // Live survival match populates world.survivalState.nextWaveIntel automatically
  const { world } = createMatch({ seed: 22701, map: 'plains', mode: GAME_MODES.survival, seats: presetSeats(2, false, 'normal', false) });
  assert.ok(world.survivalState?.nextWaveIntel?.waveNo === 1, 'prep phase initializes Wave 1 intel preview');
});
