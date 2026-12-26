import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { T, GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { presetSeats } from '../src/sim/roster.js';
import { applySubFactionDoctrine } from '../src/sim/doctrines.js';
import { inferPlayerWinStyle, createEmptyCampaignProfile } from '../src/sim/campaignCarry.js';

describe('Audit Wave 2: AI Deadlocks, Doctrine AA Counters, Arctic Hovercraft & Campaign Memory', () => {
  it('P1-2: no_super mutator does NOT deadlock AI radar research', () => {
    const seats = presetSeats(2, false, 'hard', false);
    const m = createMatch({ seed: 10201, map: 'standard', mode: GAME_MODES.classic, seats, mutators: ['no_super'] });
    const w = m.world;
    const ai = m.commanders[0];
    ai.personality = { ...ai.personality, researchOrder: ['mining', 'ap', 'super', 'composite', 'bunker', 'engine'] };
    const ey = w.buildingsOf('enemy')[0];
    const rad = w.addBuilding('enemy', 'radar', ey.tx - 4, ey.ty);
    w.addBuilding('enemy', 'npower', ey.tx - 4, ey.ty - 4);
    w.upgrades.enemy.owned.add('mining');
    w.upgrades.enemy.owned.add('ap');
    w.credits.enemy = 20000;

    ai.research();
    assert.equal(rad.queue[0], 'composite', 'AI skips blocked super and immediately queues composite');
  });

  it('P1-4: prism_div AI still produces anti-air Hunters when facing enemy air armada', () => {
    const seats = presetSeats(2, false, 'hard', false);
    seats[0].faction = 'enemy';
    seats[1].faction = 'player';
    const m = createMatch({ seed: 10202, map: 'plains', mode: GAME_MODES.classic, seats });
    const w = m.world;
    const ai = m.commanders[0];
    applySubFactionDoctrine(w, 'enemy', 'prism_div');
    const ey = w.buildingsOf('enemy')[0];
    const fac = w.addBuilding('enemy', 'factory', ey.tx - 4, ey.ty);
    w.addBuilding('enemy', 'radar', ey.tx - 4, ey.ty - 4);
    w.addBuilding('enemy', 'npower', ey.tx - 8, ey.ty);
    w.credits.enemy = 30000;
    for (let i = 0; i < 4; i++) w.addUnit('player', 'kirov', 25 + i * 2, 70);

    const produced = [];
    for (let i = 0; i < 6; i++) {
      fac.queue.length = 0;
      ai.produceArmy();
      if (fac.queue[0]) produced.push(fac.queue[0]);
    }
    assert.ok(produced.includes('hunter'), `prism_div AI facing 4 Kirovs must build hunters, got: ${produced.join(',')}`);
  });

  it('P1-5: Arctic AI amphibious raid resolves landing target onto passable land (never water)', () => {
    const seats = presetSeats(2, false, 'hard', false);
    const m = createMatch({ seed: 10203, map: 'arctic', mode: GAME_MODES.classic, seats });
    const w = m.world;
    const ai = m.commanders[0];
    const ey = w.buildingsOf('enemy')[0];
    const hover = w.addUnit('enemy', 'hovercraft', ey.x - 3, ey.y + 3);
    hover.cargo = [{ type: 'tyrant', hp: 500, maxHp: 500, weight: 2 }];
    ai.manageAmphibiousRaid();
    assert.ok(ai.amphibState, 'amphibState initialized');
    const tile = w.tileAt(Math.floor(ai.amphibState.landX), Math.floor(ai.amphibState.landY));
    assert.notEqual(tile, T.WATER, `Arctic landing target (${ai.amphibState.landX},${ai.amphibState.landY}) must be land, not WATER`);
  });

  it('P2-2: inferPlayerWinStyle detects superFired & Act V initArcticBosses includes Volkov counter-spawn', () => {
    const m1 = createMatch({ seed: 10204, map: 'plains', mode: GAME_MODES.classic });
    m1.world.stats.player.superFired = 1;
    assert.equal(inferPlayerWinStyle(m1.world, 'player'), 'superweapon');

    const profile = createEmptyCampaignProfile();
    profile.doctrine = 'iron';
    profile.ironPts = 3;
    profile.lastWinStyle = 'prism';
    const m5 = createMatch({ seed: 10205, map: 'arctic', mode: GAME_MODES.campaign, mission: 'arctic_citadel', campaignProfile: profile });
    const bossesNow = m5.world.unitsOf('enemy').filter(u => u.type === 'volkov' || u.type === 'apoc');
    assert.equal(m5.campaign.initArcticBosses, bossesNow.length, 'initArcticBosses matches actual spawned bosses including counter-Apoc');
    // Killing 1 boss must immediately satisfy Act V bonus
    m5.world.killEntity(bossesNow[0]);
    m5.campaign.tick();
    assert.equal(m5.campaign.bonusDone, true, 'Single boss kill completes Act V bonus under Iron/Prism carry-over');
  });
});
