import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';
import { buildPosterPayload } from '../src/ui/scoreboard.js';

test('V299: Permanent 100% src/sim static EN translation invariant & V300 Battle Poster strategic insights payload', () => {
  // 1) Permanent invariant: EVERY static Chinese message/banner text/title/sub in src/sim/ must translate cleanly to EN with 0 CJK
  const simDir = path.resolve('src/sim');
  const leaks = [];
  for (const file of fs.readdirSync(simDir).filter(f => f.endsWith('.js') && f !== 'campaignCarry.js')) {
    const src = fs.readFileSync(path.join(simDir, file), 'utf8');
    const re = /(?:text|title|sub)\s*:\s*(['"])([^'"\n]+)\1/g;
    let m;
    while ((m = re.exec(src))) {
      const s = m[2];
      if (!/[\u4e00-\u9fff]/.test(s)) continue;
      const en = translateZhToEn(s);
      if (/[\u4e00-\u9fff]/.test(en)) leaks.push(`${file}: ${s} -> ${en}`);
    }
  }
  assert.deepEqual(leaks, [], `Untranslated src/sim static strings leak CJK in EN mode:\n${leaks.join('\n')}`);

  // 2) Battle Poster payload carries V275 strategic insights & V300 GOLD footer with zero EN CJK
  const { world: w } = createMatch({ seed: 29901, map: 'plains', mode: GAME_MODES.classic, seats: presetSeats(2, false, 'normal', false) });
  w.winner = w.teamOf('player');
  w.stats.player.killsValue = 9000;
  w.stats.player.spent = 5000;
  w.stats.player.mined = 8000;
  w.stats.enemy.mined = 4000;

  const pEn = buildPosterPayload(w, { en: true });
  assert.ok(pEn.footer.includes('V300 GOLD'));
  assert.ok(Array.isArray(pEn.insights) && pEn.insights.length >= 2, 'Poster payload carries strategic insights');
  assert.equal(/[\u4e00-\u9fff]/.test(pEn.footer + pEn.insights.map(i => i.title + i.detail).join(' ')), false, 'EN poster payload zero CJK');

  const pZh = buildPosterPayload(w, { en: false });
  assert.ok(pZh.footer.includes('V300 黄金版'));
});
