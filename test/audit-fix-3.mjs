import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { P2pClient } from '../src/net/p2pClient.js';
import { serializeMatch, deserializeMatch } from '../src/sim/snapshot.js';
import { attachReplayRecorder, createReplayPlayer } from '../src/sim/replay.js';
import { recordMatchResult, computeMatchMerit, loadCareer } from '../src/app/progression.js';
import { createEmptyCampaignProfile } from '../src/sim/campaignCarry.js';
import { addSurge } from '../src/sim/rewards.js';
import { pickRiftModule } from '../src/sim/rift.js';

function memStore() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

describe('Audit Wave 3: P2P Launch, Lockstep Desyncs, Campaign Snapshot, Replay & Progression', () => {
  it('P0-5: P2pClient embeds seed & seats inside config so Guest joins as human (not spectator/AI)', () => {
    let payload = null;
    const p2p = new P2pClient({ onMatchStart: p => { payload = p; } });
    p2p.role = 'guest';
    const seats = presetSeats(2, false, 'normal', false);
    seats[1].role = 'human';
    p2p.beginLocalMatch({ roomCode: 'P2P', seed: 778899, config: { map: 'urban', modeKey: 'classic' }, seats });
    assert.equal(payload.config.seed, 778899);
    assert.equal(payload.config.seats.length, 2);
    assert.equal(payload.localSide, 'enemy');
    const m = createMatch({ seed: payload.config.seed, map: payload.config.map, mode: GAME_MODES.classic, seats: payload.config.seats, allowMultiHuman: true, localSide: payload.localSide });
    assert.equal(m.world.humanSide, 'enemy');
    assert.equal(m.world.spectating, false);
  });

  it('P0-6: Twin lockstep clients stay 100% synchronized on Star Rift module offers & Surge captures', () => {
    const seats = presetSeats(2, false, 'normal', false);
    seats[1].role = 'human';
    const host = createMatch({ seed: 10301, map: 'plains', mode: GAME_MODES.rift, seats, allowMultiHuman: true, localSide: 'player' });
    const guest = createMatch({ seed: 10301, map: 'plains', mode: GAME_MODES.rift, seats, allowMultiHuman: true, localSide: 'enemy' });

    // Trigger Tier-1 module offer for 'player' on both Host & Guest simultaneously
    host.world.rift.score.player = 9999;
    guest.world.rift.score.player = 9999;
    host.tick();
    guest.tick();

    assert.deepEqual(host.world.rift.pendingModule.player, guest.world.rift.pendingModule.player, 'Host & Guest offer identical pendingModule');
    assert.equal(host.world.rift.modules.player.length, 0, 'Host waits for human pick');
    assert.equal(guest.world.rift.modules.player.length, 0, 'Guest does NOT auto-pick for Host');
    assert.equal(host.world.rng.getState(), guest.world.rng.getState(), 'RNG state stays bit-identical across peers');

    // Picking a module not in pending choices is rejected
    assert.equal(pickRiftModule(guest.world, 'enemy', 'doubleBlink'), false, 'Cannot pick module when pending is null');

    // Capturing neutral derrick charges Surge identically on both Host & Guest
    addSurge(host.world, 22, 48, 48, 'player');
    addSurge(guest.world, 22, 48, 48, 'player');
    assert.equal(host.world.rewardsBySide.player.surge, guest.world.rewardsBySide.player.surge);
    assert.equal(host.world.rewardsBySide.player.surge, 22);
  });

  it('P0-7 & P1-1(b): Campaign snapshot preserves campaignProfile & clears ghost depleted ore tiles on load', () => {
    const profile = createEmptyCampaignProfile();
    profile.completed = ['first_contact', 'bridge_hold'];
    profile.guardianPts = 2;
    profile.doctrine = 'guardian';
    const m = createMatch({ seed: 10302, map: 'standard', mode: GAME_MODES.campaign, mission: 'obsidian_core', campaignProfile: profile });
    const w = m.world;
    // Mine out an ore tile completely
    let minedIdx = -1;
    for (let i = 0; i < w.tiles.length; i++) {
      if (w.tiles[i] === T.ORE && w.ore[i] > 0) { w.ore[i] = 0; w.tiles[i] = T.GRASS; minedIdx = i; break; }
    }
    const snap = serializeMatch(m);
    const restored = deserializeMatch(snap);
    assert.deepEqual(restored.match.world.campaignProfile.completed, ['first_contact', 'bridge_hold'], 'campaignProfile preserved across quick-save/load');
    assert.equal(restored.match.world.campaignProfile.doctrine, 'guardian');
    if (minedIdx >= 0) assert.equal(restored.match.world.tiles[minedIdx], T.GRASS, 'Depleted ore stays GRASS after load');
  });

  it('P0-8: progression.js records annihilation defeats and evaluates LAN Guest wins on their own side', () => {
    const store = memStore();
    // 1) Annihilation defeat (eliminated adds player -> world.observing === true, yet humanSide === 'player')
    const lossMatch = createMatch({ seed: 10303, map: 'plains', mode: GAME_MODES.classic });
    lossMatch.world.stats.player.kills = 6;
    lossMatch.world.eliminated.add('player');
    lossMatch.world.winner = 'enemy';
    assert.equal(lossMatch.world.observing, true);
    const resLoss = recordMatchResult(lossMatch.world, { grade: 'C' }, store);
    assert.equal(resLoss.career.matches, 1, 'Annihilation defeat increments career.matches');
    assert.equal(resLoss.career.wins, 0);
    assert.ok(resLoss.meritEarned >= 52, `Defeat still earns base+kill merit, got ${resLoss.meritEarned}`);

    // 2) LAN Guest ('enemy') wins match
    const seats = presetSeats(2, false, 'normal', false);
    seats[1].role = 'human';
    const guestWin = createMatch({ seed: 10304, map: 'arctic', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'enemy' });
    guestWin.world.stats.enemy.kills = 10;
    guestWin.world.winner = 'enemy';
    const resGuest = recordMatchResult(guestWin.world, { grade: 'S' }, store);
    assert.equal(resGuest.career.wins, 1, 'LAN Guest win counts as a win');
    assert.ok(resGuest.newlyUnlocked.some(x => x.id === 'first_win'));
    assert.ok(computeMatchMerit(guestWin.world, { grade: 'S' }) >= 180);
    assert.equal(loadCareer(store).matches, 2);
  });

  it('P1-11: FW1 replay preserves campaignProfile, onboardBonus command, and LAN takeovers', () => {
    const seats = presetSeats(2, false, 'normal', false);
    seats[1].role = 'human';
    const m = createMatch({ seed: 10305, map: 'plains', mode: GAME_MODES.classic, seats, allowMultiHuman: true, localSide: 'player' });
    const rec = attachReplayRecorder(m, { seed: 10305, map: 'plains', modeKey: 'classic', allowMultiHuman: true });
    for (let i = 0; i < 5; i++) m.tick();
    rec.recordTakeover('enemy');
    m.world.sides.enemy.role = 'ai';
    for (let i = 0; i < 5; i++) m.tick();
    rec.stop();
    const rep = rec.finalize();
    assert.equal(rep.takeovers.length, 1);

    const player = createReplayPlayer(rep);
    player.seekToTick(10);
    assert.equal(player.world.sides.enemy.role, 'ai', 'Replay executes recorded LAN AI takeover');
  });
});
