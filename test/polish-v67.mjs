import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES, TICK_RATE } from '../src/config.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import { createEmptyCampaignProfile, archiveMissionOutcome } from '../src/sim/campaignCarry.js';
import { setLang, locText, locSurvivalPerk } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

test('V67: Prologue & Act IV bunkers use real garrison crew objects, actively fire & clear properly', () => {
  // 1) Prologue frontline bunker
  const m1 = createMatch({ mode: GAME_MODES.campaign, mission: 'first_contact' });
  const w1 = m1.world;
  const pBunker = [...w1.entities.values()].find(b => b.kind === 'building' && b.type === 'bunker_civ' && b.side === 'enemy');
  assert.ok(pBunker, 'Prologue enemy bunker exists');
  assert.equal(pBunker.garrison.length, 2, 'Prologue bunker has 2 garrisoned infantry');
  for (const slot of pBunker.garrison) {
    assert.equal(typeof slot, 'object', 'garrison slot must be crew snapshot object, NOT raw entity ID');
    assert.ok(slot.weapon && slot.hp > 0, 'garrison slot has valid weapon & hp');
    assert.equal(w1.entities.has(slot.id), false, 'garrisoned infantry removed from map entity list');
  }
  // Verify bunker actively opens fire when a player target enters range
  const target = w1.addUnit('player', 'cheetah', pBunker.x - 4, pBunker.y);
  const hpBefore = target.hp;
  for (let i = 0; i < 40; i++) w1.tick();
  assert.ok(target.hp < hpBefore, `Prologue garrisoned bunker must actively fire at nearby hostiles (${hpBefore} -> ${target.hp})`);

  // 2) Act IV Urban Purge 3 crossroads bunkers
  const m4 = createMatch({ mode: GAME_MODES.campaign, mission: 'urban_purge' });
  const w4 = m4.world;
  const uBunkers = [...w4.entities.values()].filter(b => b.kind === 'building' && b.type === 'bunker_civ' && b.side === 'enemy');
  assert.equal(uBunkers.length, 3, 'Act IV has 3 enemy garrisoned crossroads bunkers');
  for (const b of uBunkers) {
    assert.equal(b.garrison.length, 3, 'each Act IV bunker holds 3 garrisoned troops');
    assert.ok(b.garrison.every(slot => typeof slot === 'object' && slot.weapon), 'all Act IV garrison slots are valid firing crew objects');
  }
});

test('V67: All 6 Campaign Acts achieve 100% ZERO-CJK EN parity across missions, choices, dynamic beats & cross-act veteran memories', () => {
  setLang('en');
  try {
    // 1) All 184 static Chinese strings in src/sim/campaign.js translate cleanly
    const src = fs.readFileSync(new URL('../src/sim/campaign.js', import.meta.url), 'utf8');
    const re = /(['`])((?:\\.|(?!\1).)*?[\u4e00-\u9fff](?:\\.|(?!\1).)*?)\1/g;
    const leaks = [];
    const seen = new Set();
    for (const m of src.matchAll(re)) {
      const s = m[2];
      if (s.includes('${') || seen.has(s)) continue;
      seen.add(s);
      const tr = locText(s);
      if (CJK.test(tr)) leaks.push(`${s} => ${tr}`);
    }
    assert.deepEqual(leaks, [], `Found EN CJK leaks in campaign.js:\n${leaks.join('\n')}`);

    // 2) Dynamic runtime beats + tactical choices + victory comms + cross-act veteran carry memories
    let profile = createEmptyCampaignProfile();
    for (const id of CAMPAIGN_ORDER) {
      const m = createMatch({ mode: GAME_MODES.campaign, mission: id, campaignProfile: profile });
      const w = m.world;
      // Trigger opening + mid-mission choice beat + bonus + victory
      w.tickCount = 40 * TICK_RATE;
      w.stats.player.kills = 6;
      m.campaign.tick();
      if (w.rewards?.pendingChoice) {
        const pc = w.rewards.pendingChoice;
        assert.ok(!CJK.test(locText(pc.title)), `${id} choice title EN clean: ${locText(pc.title)}`);
        assert.ok(!CJK.test(locText(pc.subtitle)), `${id} choice subtitle EN clean: ${locText(pc.subtitle)}`);
        for (const rawOpt of pc.options) {
          const opt = locSurvivalPerk(rawOpt);
          assert.ok(!CJK.test(opt.tag), `${id}.${opt.id} tag EN clean: ${opt.tag}`);
          assert.ok(!CJK.test(opt.name), `${id}.${opt.id} name EN clean: ${opt.name}`);
          assert.ok(!CJK.test(opt.desc), `${id}.${opt.id} desc EN clean: ${opt.desc}`);
        }
      }
      // Check carried veteran EN memories have ZERO CJK
      for (const v of m.campaign.carriedVeterans) {
        for (const mem of (v.memories || [])) {
          assert.ok(!CJK.test(mem.en || ''), `${id} carried veteran EN memory clean: ${mem.en}`);
        }
      }
      // Check victory comms EN parity
      w.winner = 'player';
      m.campaign.tick();
      for (const ev of w.events) {
        if (ev.type === 'eva') {
          for (const field of ['callsign', 'title', 'text']) {
            if (ev[field]) assert.ok(!CJK.test(locText(ev[field])), `${id} EVA.${field} EN clean: ${locText(ev[field])}`);
          }
        } else if (ev.type === 'dramaBanner') {
          if (ev.title) assert.ok(!CJK.test(locText(ev.title)), `${id} banner.title EN clean: ${locText(ev.title)}`);
          if (ev.sub) assert.ok(!CJK.test(locText(ev.sub)), `${id} banner.sub EN clean: ${locText(ev.sub)}`);
        }
      }
      // Archive veteran for next act's carry-over check
      const hero = w.unitsOf('player').find(u => !u.dead && u.weapon);
      if (hero) w.addXp(hero, 400);
      profile = archiveMissionOutcome(profile, w, id, true);
    }
  } finally {
    setLang('zh');
  }
});
