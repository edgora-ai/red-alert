import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, WEAPONS, ECON } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { fire, updateProjectiles } from '../src/sim/combat.js';
import { ENV_RULES, tickEnvironment } from '../src/sim/environment.js';
import { applyCommanderTalents } from '../src/sim/talents.js';

describe('Audit Wave 1: Combat Pipeline, Weapons, Upgrades & Rich Ore Surge', () => {
  it('P0-1: Railgun Tower deals full shell damage on impact', () => {
    const m = createMatch({ seed: 10101, map: 'plains', mode: GAME_MODES.classic });
    const w = m.world;
    const yard = w.buildingsOf('player')[0];
    w.addBuilding('player', 'npower', yard.tx + 2, yard.ty + 3);
    const rg = w.addBuilding('player', 'railgun', 40, 40);
    const foe = w.addUnit('enemy', 'apoc', 45, 40);
    const hp0 = foe.hp;
    fire(w, rg, WEAPONS.railW, foe);
    for (let i = 0; i < 20; i++) updateProjectiles(w);
    assert.ok(foe.hp < hp0 - 100, `Railgun should deal ~130 dmg, dealt ${hp0 - foe.hp}`);
  });

  it('P0-2: Reaper UCAV burst fires both missiles and keeps firing without NaN lockup', () => {
    const m = createMatch({ seed: 10102, map: 'plains', mode: GAME_MODES.classic });
    const w = m.world;
    const reaper = w.addUnit('player', 'reaper', 35, 35);
    const foe = w.addBuilding('enemy', 'yard', 41, 35);
    const hp0 = foe.hp;
    reaper.targetId = foe.id;
    for (let i = 0; i < 160; i++) w.tick();
    assert.ok(!Number.isNaN(reaper.burst?.cd), 'Reaper burst cd must never be NaN');
    assert.ok(hp0 - foe.hp >= 300, `Reaper should deal multi-salvo damage, dealt ${hp0 - foe.hp}`);
  });

  it('P0-3: Non-homing shells apply buffs/flank crits; homing splash weapons do not double-hit primary target', () => {
    const base = createMatch({ seed: 10103, map: 'plains', mode: GAME_MODES.classic });
    const mut = createMatch({ seed: 10103, map: 'plains', mode: GAME_MODES.classic, mutators: ['lethal'] });

    // Non-homing Cheetah rear flank + lethal
    const bTank = base.world.addUnit('player', 'cheetah', 30, 30);
    const bFoe = base.world.addUnit('enemy', 'apoc', 34, 30);
    bFoe.dir = Math.PI; // facing shooter (frontal)
    const mTank = mut.world.addUnit('player', 'cheetah', 30, 30);
    const mFoe = mut.world.addUnit('enemy', 'apoc', 34, 30);
    mFoe.dir = 0; // facing away (rear flank!)
    const hp0 = bFoe.hp;
    fire(base.world, bTank, WEAPONS.cannon, bFoe);
    fire(mut.world, mTank, WEAPONS.cannon, mFoe);
    for (let i = 0; i < 20; i++) { updateProjectiles(base.world); updateProjectiles(mut.world); }
    const baseDmg = hp0 - bFoe.hp;
    const mutFlankDmg = hp0 - mFoe.hp;
    assert.ok(mutFlankDmg > baseDmg * 1.7, `Lethal + rear flank (${mutFlankDmg}) must exceed frontal base (${baseDmg})`);
    assert.ok(mut.world.stats.player.flankCrits >= 1, 'Cheetah cannon triggers rear flank crit stat');

    // Homing splash Rocket RPG must NOT double-hit single Apoc (42 * 0.9 = ~38, NOT ~76)
    const rShooter = base.world.addUnit('player', 'rocket', 44, 44);
    const rTarget = base.world.addUnit('enemy', 'apoc', 48, 44);
    const rHp0 = rTarget.hp;
    fire(base.world, rShooter, WEAPONS.rpg, rTarget);
    for (let i = 0; i < 25; i++) updateProjectiles(base.world);
    const rpgDmg = rHp0 - rTarget.hp;
    assert.ok(rpgDmg > 25 && rpgDmg < 52, `RPG single hit should be ~38 (no double-hit), got ${rpgDmg}`);
  });

  it('P0-4: barmor initializes cleanly (no NaN) and Radar upgrades multiply instead of overwriting mutators/doctrines', () => {
    const m = createMatch({
      seed: 10104, map: 'standard', mode: GAME_MODES.classic,
      doctrine: 'aegis_armor', mutators: ['rich_ore'],
    });
    const w = m.world;
    applyCommanderTalents(w, 'player', { def_armor: 3 });
    assert.ok(Number.isFinite(w.upgrades.player.barmor) && w.upgrades.player.barmor < 0.9, `barmor valid & reduced: ${w.upgrades.player.barmor}`);
    const mineBefore = w.upgrades.player.mine;
    assert.ok(mineBefore >= 1.49);

    const yard = w.buildingsOf('player')[0];
    const rad = w.addBuilding('player', 'radar', yard.tx + 5, yard.ty);
    w.credits.player = 10000;
    assert.equal(w.cmdProduce('player', 'mining'), true);
    rad.progress = 99999;
    w.updateProduction(rad);
    assert.ok(w.upgrades.player.mine > mineBefore * 1.2, `mining upgrade must multiply (${mineBefore} -> ${w.upgrades.player.mine})`);
  });

  it('P1-1 & P1-3: Rich Ore Surge sets actual ore reserves & Prism Tower secondary refraction hits nearby enemy', () => {
    const m = createMatch({ seed: 10105, map: 'standard', mode: GAME_MODES.classic });
    const w = m.world;
    w.ore.fill(0);
    w.tickCount = ENV_RULES.oreSurgeCycle;
    tickEnvironment(w, null);
    let richTiles = 0;
    for (let i = 0; i < w.ore.length; i++) if (w.ore[i] === ECON.orePerTile) richTiles++;
    assert.ok(richTiles >= 4, `Rich Ore Surge must populate ore reserves, got ${richTiles} tiles`);

    const pt = w.addBuilding('player', 'prism_tower', 30, 30);
    const f1 = w.addUnit('enemy', 'apoc', 35, 30);
    const f2 = w.addUnit('enemy', 'apoc', 36.5, 30);
    const hp2Before = f2.hp;
    fire(w, pt, WEAPONS.prismTowerW, f1);
    assert.ok(f2.hp < hp2Before, `Prism Tower secondary refraction must damage nearby foe (${hp2Before} -> ${f2.hp})`);
  });
});
