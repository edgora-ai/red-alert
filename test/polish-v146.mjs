import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { computeHeroAuraAndSkillRings } from '../src/ui/tacticalUx.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { HERO_SKILLS, UNITS } from '../src/config.js';
import { MINE_RULES } from '../src/sim/mines.js';

// 1. Hero Passive Aura, Engineer Sapper Sweep Radius & [W] Ultimate Preview Rings
{
  const { world } = createMatch({ seed: 14601, map: 'plains' });
  const van = world.addUnit('player', 'vanguard', 30, 30);
  const eng = world.addUnit('player', 'engineer', 32, 30);
  const carrier = world.addUnit('player', 'carrier', 34, 30);
  const enemyVan = world.addUnit('enemy', 'vanguard', 60, 60);

  const vanBase = computeHeroAuraAndSkillRings(world, van, false);
  assert.equal(vanBase.length, 1);
  assert.equal(vanBase[0].kind, 'aura');
  assert.equal(vanBase[0].r, UNITS.vanguard.auraRadius, 'Vanguard displays 5.5-tile command aura ring');

  const vanHover = computeHeroAuraAndSkillRings(world, van, true);
  assert.equal(vanHover.length, 2, 'hovering [W] adds Vanguard Prism Nova radius ring');
  assert.equal(vanHover[1].kind, 'heroSkill');
  assert.equal(vanHover[1].r, HERO_SKILLS.vanguard.radius);

  const engRings = computeHeroAuraAndSkillRings(world, eng, false);
  assert.equal(engRings.length, 1);
  assert.equal(engRings[0].kind, 'sapper');
  assert.equal(engRings[0].r, MINE_RULES.disarmRadius, 'Engineer displays 2.6-tile sapper mine-sweep ring');

  const carBase = computeHeroAuraAndSkillRings(world, carrier, false);
  assert.equal(carBase.length, 0);
  const carHover = computeHeroAuraAndSkillRings(world, carrier, true);
  assert.equal(carHover.length, 1);
  assert.equal(carHover[0].r, HERO_SKILLS.carrier.range, 'Carrier [W] hover previews 10.5-tile Swarm Strike radius');

  assert.equal(computeHeroAuraAndSkillRings(world, enemyVan, true).length, 0, 'never draws friendly aura/skill preview rings on hostile heroes');
}

// 2. EN/ZH Field Manual synced with V143-V146 & zero CJK in EN
{
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.match(en, /Alt\+E.*Air Wing/i);
  assert.match(en, /Shift\+Click ×5/i);
  assert.match(en, /3D Hero Aura, \[W\] Ultimate &amp; Engineer Mine-Sweep Radius Rings/i);
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'EN manual has zero CJK leaks');
  assert.match(zh, /Alt\+E.*空军/);
  assert.match(zh, /Shift\+点击 ×5/);
  assert.match(zh, /3D 光环、排雷与终极技射程圈/);
}

console.log('V146 3D Hero Aura/[W]/Sapper preview rings & V143-V146 manual sync PASS');
