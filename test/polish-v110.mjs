import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import {
  SAVE_SLOTS, saveSnapshotToSlot, loadSnapshotFromSlot, deleteSnapshotSlot, listSnapshotSlots, deserializeMatch,
} from '../src/sim/snapshot.js';
import {
  PROFILE_BACKUP_PREFIX, exportCommanderProfile, importCommanderProfile, loadCareer, loadCampaignProfile, saveCampaignProfile,
} from '../src/app/progression.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

const HAS_CJK = /[\u4e00-\u9fff]/;

function makeMemStorage() {
  const map = new Map();
  return {
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

test('V110-1: Multi-slot save manager persists quick + 3 independent slots and restores cleanly', () => {
  assert.deepEqual(SAVE_SLOTS, ['quick', 'slot1', 'slot2', 'slot3']);
  const store = makeMemStorage();
  const m1 = createMatch({ seed: 11001, map: 'plains', mode: GAME_MODES.classic });
  m1.world.credits.player = 7777;
  const m2 = createMatch({ seed: 11002, map: 'arctic', mode: GAME_MODES.blitz });
  m2.world.credits.player = 9999;

  saveSnapshotToSlot('slot1', m1, { x: 20, y: 30, dist: 22 }, store);
  saveSnapshotToSlot('slot2', m2, { x: 40, y: 50, dist: 24 }, store);

  const list = listSnapshotSlots(store);
  assert.equal(list.find(s => s.slotId === 'quick').exists, false);
  assert.equal(list.find(s => s.slotId === 'slot1').exists, true);
  assert.equal(list.find(s => s.slotId === 'slot2').exists, true);
  assert.equal(list.find(s => s.slotId === 'slot3').exists, false);

  const rest1 = deserializeMatch(loadSnapshotFromSlot('slot1', store));
  const rest2 = deserializeMatch(loadSnapshotFromSlot('slot2', store));
  assert.equal(rest1.match.world.credits.player, 7777);
  assert.equal(rest2.match.world.credits.player, 9999);
  assert.equal(rest2.match.world.mapType, 'arctic');

  deleteSnapshotSlot('slot1', store);
  assert.equal(loadSnapshotFromSlot('slot1', store), null);
  assert.ok(loadSnapshotFromSlot('slot2', store), 'deleting slot1 must not disturb slot2');
});

test('V110-2: Commander profile backup (FWP_PROF1:) exports/imports career + campaign safely and rejects corrupt input', () => {
  const srcStore = makeMemStorage();
  srcStore.setItem('fw-career-v1', JSON.stringify({
    wins: 12, matches: 15, bestCombo: 6, bestSurvivalWave: 8,
    medals: ['first_win', 'ace_rank', 's_legend', 'fake_invalid_medal'],
    merit: 420, talents: { eco_start: 2 }, missionRanks: { bridge_hold: 'S' },
  }));
  saveCampaignProfile({
    actCleared: ['first_contact', 'bridge_hold'],
    guardianScore: 2,
    ironScore: 0,
    veterans: [{ unitType: 'prism', level: 2, kills: 9, name: 'Nova-2' }],
  }, srcStore);

  const code = exportCommanderProfile(srcStore);
  assert.ok(code.startsWith(PROFILE_BACKUP_PREFIX), 'export uses FWP_PROF1: prefix');

  // Corrupt inputs rejected without modifying destination store
  const dstStore = makeMemStorage();
  assert.equal(importCommanderProfile('BAD:123', dstStore).ok, false);
  assert.equal(importCommanderProfile(PROFILE_BACKUP_PREFIX + '!!!notjson', dstStore).ok, false);
  assert.equal(loadCareer(dstStore).wins, 0, 'failed import leaves destination untouched');

  // Valid backup restores career + campaign and strips invalid medals
  const res = importCommanderProfile(code, dstStore);
  assert.equal(res.ok, true);
  const restoredCareer = loadCareer(dstStore);
  assert.equal(restoredCareer.wins, 12);
  assert.equal(restoredCareer.merit, 420);
  assert.deepEqual(restoredCareer.medals, ['first_win', 'ace_rank', 's_legend']);
  const restoredCamp = loadCampaignProfile(dstStore);
  assert.equal(restoredCamp.guardianScore, 2);
  assert.equal(restoredCamp.veterans.length, 1);
});

test('V110-3: Field Manual EN/ZH documents V107–V110 systems cleanly with zero CJK leaks in EN', () => {
  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.ok(!HAS_CJK.test(enHtml), 'EN manual must contain zero CJK');
  assert.ok(enHtml.includes('TAKE COMMAND') && enHtml.includes('Sky Marshal') && enHtml.includes('FWP_PROF1'));
  assert.ok(zhHtml.includes('接管实战') && zhHtml.includes('空天霸权') && zhHtml.includes('FWP_PROF1'));
});
