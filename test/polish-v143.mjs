import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { locText } from '../src/i18n/i18n.js';
import { resolveSmartIntent } from '../src/ui/tacticalUx.js';
import { deployMinefield } from '../src/sim/mines.js';
import { T } from '../src/config.js';

// 1. All 17 Hero Ultimate / Support Power / Surge / Tactical Choice 3D floating callouts translate with ZERO EN CJK
{
  const samples = [
    'EMP 瘫痪 ×3', 'EMP 冲击', '前沿空降 ×5', '战术铁幕 ×4', '战术铁幕',
    '电磁贯穿 ×4', '电磁贯穿炮！', '聚变冲锋！', '蜂群突袭 ×6！', '地狱毯式轰炸 ×5！',
    '🔥 连环殉爆 ×2!', '🔥 战术狂热 ×6  +$400', '轨道精锐抵达！', '全军超频急救 +$1,000',
    '冷却 -60% · 三军授勋！', '🛡 仁帅护盾 · 光棱与焊修组就位!', '⚔ 铁腕强攻 · 泰坦狂热空降!',
  ];
  for (const s of samples) {
    const en = locText(s, true);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `EN callout must have zero CJK: ${s} -> ${en}`);
    assert.notEqual(en, s, `EN callout should be translated: ${s}`);
  }
}

// 2. Smart intents: localized EN Escort target name, Hold-Fire Mirage Ambush Strike, and Engineer Disarm Mine preview
{
  const { world } = createMatch({ seed: 14301, map: 'plains' });
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) world.tiles[world.idx(48 + dx, 48 + dy)] = T.GRASS;
  const tank = world.addUnit('player', 'cheetah', 45, 48);
  const harv = world.unitsOf('player').find(u => u.type === 'harvester');
  const escortIntent = resolveSmartIntent(world, [tank], harv, harv.x, harv.y, { en: true });
  assert.equal(escortIntent?.kind, 'escort');
  assert.match(escortIntent.label, /Escort & Guard Ore Harvester/i, 'EN escort smart intent shows localized VIP name');

  const mirage = world.addUnit('player', 'mirage', 46, 48);
  mirage.holdFire = true;
  const foe = world.addUnit('enemy', 'rifle', 50, 48);
  const ambushIntent = resolveSmartIntent(world, [mirage], foe, foe.x, foe.y, { en: true });
  assert.equal(ambushIntent?.kind, 'holdFireStrike');
  assert.match(ambushIntent.label, /Ambush Strike · 150% Crit/i);

  const eEng = world.addUnit('enemy', 'engineer', 50.5, 48.5);
  eEng.dir = Math.PI;
  world.credits.enemy = 5000;
  deployMinefield(world, 'enemy', eEng);
  const mine = world.mines[0];
  world.fog[world.idx(Math.floor(mine.x), Math.floor(mine.y))] = 2;
  const pEng = world.addUnit('player', 'engineer', mine.x - 3.0, mine.y);
  const disarmIntent = resolveSmartIntent(world, [pEng], null, mine.x, mine.y, { en: true });
  assert.equal(disarmIntent?.kind, 'disarmMine');
  assert.match(disarmIntent.label, /Disarm Enemy Mine \(\+\$50\)/i);
}

console.log('V143 Hero EN callouts (17 fixed) & Smart Intent upgrades PASS');
