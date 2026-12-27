import assert from 'node:assert/strict';
import fs from 'node:fs';
import { helpManualHtml } from '../src/i18nCatalog.js';

// 1. ProdStrip right-click passes buildingId for exact-building cancel
{
  const bindSrc = fs.readFileSync(new URL('../src/render/hudBindings.js', import.meta.url), 'utf8');
  const panelSrc = fs.readFileSync(new URL('../src/render/hudPanels.js', import.meta.url), 'utf8');
  assert.match(bindSrc, /btn\.dataset\.id\s*\?\s*Number\(btn\.dataset\.id\)\s*:\s*null/, 'prodStrip right-click extracts exact buildingId');
  assert.match(panelSrc, /data-holdfire-ids="\$\{combatUnits\.map/, 'multi-selection squad header includes Hold-Fire toggle button');
}

// 2. EN/ZH Field Manual synced with V139-V142 & zero CJK leaks in EN
{
  const en = helpManualHtml('en');
  const zh = helpManualHtml('zh');
  assert.match(en, /Alt\+H.*Hold-Fire/i);
  assert.match(en, /Multi-Factory \/ Multi-Barracks Load-Balancing/i);
  assert.match(en, /Engineers \(\+\$50 salvage\)/i);
  assert.match(en, /🔇HOLD/);
  assert.equal(/[\u4e00-\u9fff]/.test(en), false, 'EN manual has zero CJK leaks');
  assert.match(zh, /Alt\+H.*静默停火/);
  assert.match(zh, /全自动负载均衡并行造兵/);
  assert.match(zh, /安全排雷 \(\+\$50/);
  assert.match(zh, /🔇停火/);
}

console.log('V142 prodStrip targeted cancel, squad Hold-Fire pill & V139-V142 manual sync PASS');
