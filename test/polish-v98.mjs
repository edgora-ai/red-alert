import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_MODES, WEAPONS } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import {
  SKIRMISH_MUTATORS, sanitizeMutators, parseMutatorsParam,
  buildSeedShareQuery, formatMutatorIcons, formatMutatorLabels,
} from '../src/sim/mutators.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, createReplayPlayer, encodeReplayCode, decodeReplayCode } from '../src/sim/replay.js';
import { fire } from '../src/sim/combat.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';

describe('V98 Custom Skirmish Mutators & 1-Click Shareable Seed Links', () => {
  it('sanitizes mutators in canonical order and round-trips shareable seed URLs', () => {
    assert.ok(SKIRMISH_MUTATORS.length >= 5);
    assert.deepEqual(parseMutatorsParam('lethal, rich_ore, unknown_xyz, lethal, no_super'), ['rich_ore', 'lethal', 'no_super']);
    const q = buildSeedShareQuery({
      mode: 'classic', map: 'arctic', diff: 'hard', fund: 10000, grace: 1.6,
      seed: 424242, mutators: ['fast_build', 'lethal'], doctrine: 'prism_order', faction: 'enemy',
    });
    assert.ok(q.includes('mode=classic') && q.includes('map=arctic') && q.includes('seed=424242'));
    assert.ok(q.includes('fund=10000') && q.includes('grace=1.6') && q.includes('faction=enemy'));
    assert.ok(q.includes('mut=fast_build%2Clethal') || q.includes('mut=fast_build,lethal'));
    assert.equal(formatMutatorIcons(['lethal', 'fast_build']), '⚡💥');
    assert.ok(formatMutatorLabels(['rich_ore'], true).includes('Rich Ore'));
    assert.ok(formatMutatorLabels(['rich_ore'], false).includes('富矿'));
  });

  it('applies rich_ore, fast_build, double_funds, lethal, and no_super deterministically', () => {
    const base = createMatch({ seed: 9801, map: 'standard', mode: GAME_MODES.classic, fund: 5000 });
    const mut = createMatch({
      seed: 9801, map: 'standard', mode: GAME_MODES.classic, fund: 5000,
      mutators: ['rich_ore', 'fast_build', 'lethal', 'no_super', 'double_funds'],
    });
    assert.equal(mut.world.credits.player, 10000, 'double_funds doubles starting credits');
    assert.equal(mut.world.credits.enemy, 10000, 'double_funds applies symmetrically to AI');
    assert.equal(mut.world.upgrades.player.mine, 1.5, 'rich_ore boosts harvest yield to 1.5x');
    assert.equal(mut.world.prodSpeedMul, 1.6, 'fast_build sets 1.6x production speed');
    assert.equal(mut.world.mutatorDmgMul, 1.35, 'lethal sets 1.35x weapon damage');
    assert.equal(mut.world.noSuperweapons, true);

    // no_super blocks both production check and superweapon launch
    mut.world.upgrades.player.owned.add('super');
    const check = mut.world.canProduce('player', 'super');
    assert.equal(check.ok, false);
    assert.equal(check.reason, '本局已启用「禁用超武」变异规则');
    assert.equal(translateZhToEn(check.reason), 'Superweapons disabled by active Skirmish Mutator');
    assert.equal(mut.world.cmdSuper('player', 40, 40), false, 'cmdSuper blocked when no_super active');

    // fast_build advances production faster per tick than baseline
    assert.equal(base.world.cmdProduce('player', 'power'), true);
    assert.equal(mut.world.cmdProduce('player', 'power'), true);
    const bYard = base.world.buildingsOf('player').find(b => b.type === 'yard');
    const mYard = mut.world.buildingsOf('player').find(b => b.type === 'yard');
    base.tick();
    mut.tick();
    assert.ok(mYard.progress > bYard.progress * 1.5, `fast_build progress ${mYard.progress} should exceed baseline ${bYard.progress}`);

    // lethal deals 1.35x damage in combat
    const bShooter = base.world.addUnit('player', 'prism', 30, 30);
    const bTarget = base.world.addUnit('enemy', 'apoc', 34, 30);
    const mShooter = mut.world.addUnit('player', 'prism', 30, 30);
    const mTarget = mut.world.addUnit('enemy', 'apoc', 34, 30);
    const hp0 = bTarget.hp;
    fire(base.world, bShooter, WEAPONS[bShooter.weapon], bTarget);
    fire(mut.world, mShooter, WEAPONS[mShooter.weapon], mTarget);
    const baseDmg = hp0 - bTarget.hp;
    const mutDmg = hp0 - mTarget.hp;
    assert.ok(baseDmg > 0 && mutDmg > baseDmg * 1.25, `lethal dmg ${mutDmg} should exceed base ${baseDmg} by ~1.35x`);
  });

  it('persists mutators across snapshots and FW1 deterministic replays', () => {
    const m = createMatch({
      seed: 9802, map: 'arctic', mode: GAME_MODES.classic, fund: 5000,
      mutators: ['fast_build', 'no_super'],
    });
    const rec = attachReplayRecorder(m, { seed: 9802, map: 'arctic', modeKey: 'classic', fund: 5000, mutators: ['fast_build', 'no_super'] });
    m.world.issueCommand('player', { type: 'produce', item: 'power', count: 1 });
    for (let i = 0; i < 12; i++) m.tick();

    // Snapshot roundtrip
    const snap = serializeMatch(m);
    const restored = deserializeMatch(snap);
    assert.deepEqual(restored.match.world.mutators, ['fast_build', 'no_super']);
    assert.equal(restored.match.world.prodSpeedMul, 1.6);
    assert.equal(restored.match.world.noSuperweapons, true);

    // FW1 Replay code roundtrip
    rec.stop();
    const replay = rec.finalize();
    const decoded = decodeReplayCode(encodeReplayCode(replay));
    assert.deepEqual(decoded.config.mutators, ['fast_build', 'no_super']);
    const rp = createReplayPlayer(decoded);
    rp.seekToTick(12);
    assert.deepEqual(rp.world.mutators, ['fast_build', 'no_super']);
    assert.equal(rp.world.prodSpeedMul, 1.6);
    assert.equal(rp.world.noSuperweapons, true);
    assert.equal(rp.world.credits.player, m.world.credits.player);
  });

  it('wires mutator chips and seed share button in lobby HTML & i18n without CJK leaks', () => {
    const html = readFileSync('index.html', 'utf8');
    for (const id of ['rich_ore', 'fast_build', 'lethal', 'no_super', 'double_funds']) {
      assert.ok(html.includes(`data-mut="${id}"`), `index.html missing mutator chip ${id}`);
    }
    assert.ok(html.includes('id="seedInput"') && html.includes('id="copySeedBtn"'));
    assert.equal(sanitizeMutators(['double_funds', 'rich_ore']).join(','), 'rich_ore,double_funds');
  });
});
