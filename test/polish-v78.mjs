import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { UI, computeEntityCombatStats } from '../src/ui/ui.js';
import { setLang } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

test('V78: computeEntityCombatStats reflects live veteran/scrap/overcharge/tech multipliers and mixed-army inspector renders wounded filter with zero EN CJK leaks', () => {
  const { world } = createMatch({ seed: 7801, map: 'standard', mode: GAME_MODES.classic });
  const yard = world.buildingsOf('player')[0];
  const titan = world.addUnit('player', 'titan', yard.x + 4, yard.y - 4);
  const base = computeEntityCombatStats(world, titan);
  assert.ok(base.dmg > 0 && base.dps > 0 && base.range > 0, 'base titan stats populated');
  assert.equal(base.armor, 'heavy');
  assert.equal(base.buffedDmg, false);

  // Apply Veteran + Scrap Lv2 + AP upgrade -> live DMG & DPS scale up cleanly
  titan.dmgMul = 1.30;
  titan.scrapLevel = 2;
  world.upgrades.player.fire = 1.20;
  const buffed = computeEntityCombatStats(world, titan);
  assert.ok(buffed.dmg > base.dmg * 1.6, `buffed titan dmg scales cleanly (${base.dmg} -> ${buffed.dmg})`);
  assert.ok(buffed.dps > base.dps * 1.6);
  assert.equal(buffed.buffedDmg, true);

  // Overcharged Laser Tower shows boosted range (+2) & DMG (+35%)
  const laser = world.addBuilding('player', 'laser', yard.tx + 4, yard.ty);
  const baseLaser = computeEntityCombatStats(world, laser);
  laser.overcharged = 12;
  const boostLaser = computeEntityCombatStats(world, laser);
  assert.ok(boostLaser.range >= baseLaser.range + 1.9, 'overcharged laser reflects +2 range');
  assert.ok(boostLaser.dmg > baseLaser.dmg * 1.3, 'overcharged laser reflects +35% dmg');
  assert.equal(boostLaser.buffedRng, true);

  // Render single & multi-unit selection HTML in EN and verify 0 CJK leaks + wounded filter button
  setLang('en');
  try {
    const selinfo = { innerHTML: '' };
    const prism = world.addUnit('player', 'prism', yard.x + 6, yard.y - 4);
    prism.hp = Math.round(prism.maxHp * 0.3);
    titan.shred = 2;

    const mockUi = {
      world,
      game: { selection: new Set([titan.id]), keybinds: null },
      el: { selinfo },
      _selSingleHtml: '',
      _selMultiSig: '',
      updateSelInfo: UI.prototype.updateSelInfo,
    };
    mockUi.updateSelInfo();
    assert.ok(selinfo.innerHTML.includes('sel-stats'), 'single selection renders live combat stat strip');
    assert.ok(selinfo.innerHTML.includes('Shred ×2'), 'single selection shows active armor shred badge');
    assert.ok(!CJK.test(selinfo.innerHTML), `single EN inspector has 0 CJK leaks: ${(selinfo.innerHTML.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);

    mockUi.game.selection = new Set([titan.id, prism.id]);
    mockUi.updateSelInfo();
    assert.ok(selinfo.innerHTML.includes('sel-army-head'), 'multi selection renders live army DPS header');
    assert.ok(selinfo.innerHTML.includes('Wounded ×1'), 'multi selection renders 1-click wounded filter button');
    assert.ok(!CJK.test(selinfo.innerHTML), `multi EN inspector has 0 CJK leaks: ${(selinfo.innerHTML.match(/[\u4e00-\u9fff]+/g) || []).join(',')}`);
  } finally {
    setLang('zh');
  }
});
