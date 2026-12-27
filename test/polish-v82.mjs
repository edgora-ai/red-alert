// V82 回归测试：无障碍 Okabe-Ito 高对比色盲友好模式（设置持久化 + SIDE_COLORS 原地刷新 + 图标缓存清理 + 手册中英全量同步零 CJK）

import assert from 'node:assert/strict';
import { loadUserSettings, saveUserSettings } from '../src/app/platformSettings.js';
import { SIDE_COLORS, COLORBLIND_SIDE_COLORS, applyColorblindPalette, isColorblindMode } from '../src/render/models.js';
import { StrategicIconOverlay } from '../src/render/strategicIcons.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { dict } from '../src/i18n/i18n.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('V82 Accessibility Colorblind Mode & Tactical Manual Sync Tests:');

test('user settings persist colorblind preference cleanly', () => {
  const mem = new Map();
  const store = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  assert.equal(loadUserSettings(store).colorblind, false, 'default colorblind is false');
  saveUserSettings({ colorblind: true }, store);
  assert.equal(loadUserSettings(store).colorblind, true, 'saved colorblind=true persists');
  saveUserSettings({ colorblind: false }, store);
  assert.equal(loadUserSettings(store).colorblind, false, 'saved colorblind=false persists');
});

test('applyColorblindPalette switches SIDE_COLORS in-place to Okabe-Ito blue/orange and restores cleanly', () => {
  const classes = new Set();
  const fakeDoc = {
    body: {
      classList: {
        toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      },
    },
  };
  const origPlayer = SIDE_COLORS.player;
  const origEnemy = SIDE_COLORS.enemy;

  const onRes = applyColorblindPalette(true, fakeDoc);
  assert.equal(onRes.enabled, true);
  assert.equal(isColorblindMode(), true);
  assert.equal(SIDE_COLORS.player, COLORBLIND_SIDE_COLORS.player);
  assert.equal(SIDE_COLORS.enemy, COLORBLIND_SIDE_COLORS.enemy);
  assert.notEqual(SIDE_COLORS.enemy, origEnemy, 'enemy red shifts to colorblind-safe vermilion-orange');
  assert.ok(classes.has('colorblind-mode'), 'body.colorblind-mode enabled');

  const offRes = applyColorblindPalette(false, fakeDoc);
  assert.equal(offRes.enabled, false);
  assert.equal(isColorblindMode(), false);
  assert.equal(SIDE_COLORS.player, origPlayer);
  assert.equal(SIDE_COLORS.enemy, origEnemy);
  assert.ok(!classes.has('colorblind-mode'), 'body.colorblind-mode cleared');
});

test('StrategicIconOverlay.clearTextureCache disposes cached textures cleanly', () => {
  const overlay = new StrategicIconOverlay(null);
  let disposed = 0;
  overlay.texCache.set('heavy|#ff5545|0', { dispose: () => { disposed++; } });
  overlay.texCache.set('inf|#4da3ff|1', { dispose: () => { disposed++; } });
  overlay.clearTextureCache();
  assert.equal(disposed, 2, 'all cached icon textures disposed');
  assert.equal(overlay.texCache.size, 0, 'texCache emptied');
});

test('helpManualHtml documents V73–V82 Pro RTS controls & accessibility in both ZH and zero-CJK EN', () => {
  const enHtml = helpManualHtml('en');
  const zhHtml = helpManualHtml('zh');
  assert.ok(!/[\u4e00-\u9fff]/.test(enHtml), 'EN tactical manual must contain zero CJK characters');
  for (const kw of ['Ctrl+Shift+1–9', 'Follow-Unit Rally', 'Convoy Speed-Match', 'Strategic Zoom', 'Crater Cover', 'Ricochet', 'Colorblind']) {
    assert.ok(enHtml.includes(kw), `EN manual should mention ${kw}`);
  }
  for (const kw of ['Ctrl+Shift+1–9', '动态跟车增援', '编队齐速推进', '战略高空缩放', '弹坑掩体', '跳弹', '色弱友好']) {
    assert.ok(zhHtml.includes(kw), `ZH manual should mention ${kw}`);
  }
  assert.ok(!/[\u4e00-\u9fff]/.test(dict('en').setColorblind), 'EN settings label has zero CJK');
  assert.ok(dict('zh').setColorblind.includes('色弱'), 'ZH settings label present');
});

console.log(`V82 passed (${passed} checks).`);
