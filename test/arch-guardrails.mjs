// Automated Architecture Guardrail Suite (Enforces 4-Layer Commercial RTS Engine Boundaries)
// Prevents regression back into god-file accretion or Red Alert leakage into L1/L2 `src/engine/`.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COMBO_TIERS } from '../src/sim/rewards.js';
import { translateZhToEn } from '../src/i18nCatalog.js';

const ENGINE_DIR = 'src/engine';
const SIM_DIR = 'src/sim';

// Red Alert game-specific entity/faction identifiers strictly forbidden inside game-agnostic `src/engine/`
const FORBIDDEN_GAME_LITERALS = [
  'cheetah', 'tyrant', 'prism', 'mirage', 'kirov', 'apoc', 'vanguard', 'volkov',
  'bunker_civ', 'fuel_depot', 'harvester', 'engineer', 'prism_tower', 'tesla_trooper',
  'terror_drone', 'longsword', 'mlrs', 'gunship', 'carrier', 'flamer', 'hovercraft',
  'refinery', 'barracks', 'npower', 'bridge_hut', 'derrick', 'uplink',
];

const ENTITY_HARDCODE_RE = /\.type\s*[!=]==?\s*['"](harvester|yard|refinery|barracks|factory|radar|engineer|mcv|bunker_civ|derrick|uplink|hospital|bridge_hut|fuel_depot|laser|prism_tower|tesla|vanguard|volkov|tesla_trooper|terror_drone|flamer|hovercraft|kirov|carrier|gunship|titan|apoc|sniper|mirage|mlrs|longsword|repair|npower|power|sam|railgun|falcon|outpost)['"]/gi;

test('ARCH-1: L1/L2 src/engine/ has ZERO Red Alert entity literals & ZERO upward imports into data/config/i18n', () => {
  const engineFiles = fs.readdirSync(ENGINE_DIR).filter(f => f.endsWith('.js'));
  assert.ok(engineFiles.length >= 6, `expected >=6 core engine modules, found ${engineFiles.length}`);

  for (const file of engineFiles) {
    const full = path.join(ENGINE_DIR, file);
    const src = fs.readFileSync(full, 'utf8');

    // Dependency DAG: L1/L2 engine MUST NEVER import L3/L4 game data, config, i18n, or UI
    const badImports = [
      /from\s+['"][^'"]*\/data\//,
      /from\s+['"][^'"]*config\.js['"]/,
      /from\s+['"][^'"]*i18n(Catalog)?\.js['"]/,
      /from\s+['"][^'"]*render\/ui\.js['"]/,
      /from\s+['"][^'"]*render\/renderer\.js['"]/,
    ];
    for (const re of badImports) {
      assert.equal(re.test(src), false, `${full} violates downward DAG rule (${re})`);
    }

    // Zero Red Alert entity string literals inside game-agnostic engine files
    for (const id of FORBIDDEN_GAME_LITERALS) {
      const litRe = new RegExp(`['"\`]${id}['"\`]`, 'i');
      assert.equal(litRe.test(src), false, `${full} contains forbidden Red Alert literal "${id}"`);
    }
  }
});

test('ARCH-2: Monolith line-count ratchet ceilings prevent god-file re-inflation', () => {
  const ceilings = {
    'src/render/renderer.js': 8600,   // shrunk from 10,683 -> 8,494
    'src/render/ui.js': 3800,         // shrunk from 5,591 -> 3,683
    'src/render/tacticalUx.js': 860,  // shrunk from 958 -> 824
    'src/sim/world.js': 3600,
    'src/sim/ai.js': 1520,
    'src/render/input.js': 2520,
  };
  for (const [file, maxLines] of Object.entries(ceilings)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    assert.ok(lines <= maxLines, `${file} exceeded monolith ceiling: ${lines} > ${maxLines}`);
  }
});

test('ARCH-3: Hardcoded entity .type === ratchet ceilings enforce capability-driven design', () => {
  const hardcodeCeilings = {
    'src/sim/world.js': 10,          // reduced from 48+ to 8
    'src/sim/ai.js': 18,             // reduced from 50+ to 15
    'src/render/input.js': 3,        // reduced from 24+ to 1
    'src/render/tacticalUx.js': 14,  // reduced from 25+ to 11
    'src/render/ui.js': 45,          // reduced from 65+ to 42
    'src/render/renderer.js': 75,    // reduced from 90+ to 71
  };
  for (const [file, maxCount] of Object.entries(hardcodeCeilings)) {
    const src = fs.readFileSync(file, 'utf8');
    const count = (src.match(ENTITY_HARDCODE_RE) || []).length;
    assert.ok(count <= maxCount, `${file} exceeded entity .type === ceiling: ${count} > ${maxCount}`);
  }
});

test('ARCH-4: src/sim/ & src/engine/ remain 100% deterministic (zero Math.random / performance.now; Date.now only in save metadata)', () => {
  const metadataFiles = new Set(['replay.js', 'snapshot.js']);
  for (const dir of [SIM_DIR, ENGINE_DIR]) {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
    for (const file of files) {
      const full = path.join(dir, file);
      const src = fs.readFileSync(full, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      assert.equal(/\bMath\.random\s*\(/.test(src), false, `${full} calls non-deterministic Math.random()`);
      assert.equal(/\bperformance\.now\s*\(/.test(src), false, `${full} calls non-deterministic performance.now()`);
      if (dir === SIM_DIR && !metadataFiles.has(file)) {
        assert.equal(/\bDate\.now\s*\(/.test(src), false, `${full} calls non-deterministic Date.now()`);
      }
    }
  }
});

test('ARCH-5: All live combat kill-streak COMBO_TIERS labels & 3D floating texts translate cleanly to EN with zero CJK', () => {
  for (const tier of COMBO_TIERS) {
    const en = translateZhToEn(tier.label);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `COMBO_TIERS label "${tier.label}" leaked CJK in EN: "${en}"`);
    const floatEn = translateZhToEn(`${tier.label} ×${tier.min}  +$${tier.bounty}`);
    assert.equal(/[\u4e00-\u9fff]/.test(floatEn), false, `COMBO_TIERS 3D float leaked CJK in EN: "${floatEn}"`);
  }
});
