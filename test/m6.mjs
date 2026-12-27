// M6 Web 发布与跨平台画质适配测试：三档画质解析/持久化、平台抽象、静态 dist/ 构建与完整性审计

import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  QUALITY_PRESETS, detectPlatform, getQualityPreset, loadUserSettings, resolveQualityTier, saveUserSettings,
} from '../src/app/platformSettings.js';
import { buildDist } from '../scripts/build.mjs';
import { createDistServer } from '../scripts/preview.mjs';

function memStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('M6 画质预设与参数解析：URL 显式参数 > 存档档位 > 硬件自适应', () => {
  assert.deepEqual(Object.keys(QUALITY_PRESETS), ['high', 'medium', 'low']);
  assert.equal(resolveQualityTier({ search: '?lowfx', saved: 'high' }), 'low');
  assert.equal(resolveQualityTier({ search: '?quality=medium', saved: 'high' }), 'medium');
  assert.equal(resolveQualityTier({ search: '', saved: 'low' }), 'low');
  assert.equal(resolveQualityTier({ search: '', saved: 'auto', platform: { isMobile: true }, hardwareConcurrency: 8 }), 'medium');
  assert.equal(resolveQualityTier({ search: '', saved: 'auto', platform: { isMobile: false }, hardwareConcurrency: 4 }), 'medium');
  assert.equal(resolveQualityTier({ search: '', saved: 'auto', platform: { isMobile: false }, hardwareConcurrency: 8 }), 'high');

  const high = getQualityPreset('high');
  const low = getQualityPreset('low');
  assert.equal(high.postfx, true);
  assert.equal(high.shadows, true);
  assert.equal(low.postfx, false);
  assert.equal(low.shadows, false);
  assert.ok(high.particleBudget > low.particleBudget);
});

test('M6 平台适配层：用户设置持久化与桌面端（Tauri/Electron）自动识别', () => {
  const store = memStorage();
  assert.deepEqual(loadUserSettings(store), { quality: 'auto', showFps: false, colorblind: false, edgeScroll: true, camSpeed: 1, voice: true, lang: 'zh' });
  saveUserSettings({ quality: 'medium', showFps: true, lang: 'en' }, store);
  assert.deepEqual(loadUserSettings(store), { quality: 'medium', showFps: true, colorblind: false, edgeScroll: true, camSpeed: 1, voice: true, lang: 'en' });

  assert.equal(detectPlatform(null).runtime, 'headless');
  assert.equal(detectPlatform({ innerWidth: 1440 }).runtime, 'web');
  assert.equal(detectPlatform({ __TAURI__: {} }).runtime, 'tauri');
  assert.equal(detectPlatform({ __TAURI__: {} }).isDesktop, true);
  assert.equal(detectPlatform({ desktopAPI: {} }).runtime, 'electron');
});

test('M6 纯静态 dist/ 生产构建：体积 ≤ 8 MB、零外链、SW 哈希版本化且可由预览服务完整托管', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'fw-dist-test-'));
  try {
    const info = buildDist({ dist: tmp, quiet: true });
    assert.ok(info.fileCount >= 40, `fileCount=${info.fileCount}`);
    assert.ok(info.totalBytes <= 8 * 1024 * 1024, `totalBytes=${info.totalBytes}`);
    assert.ok(existsSync(join(tmp, 'index.html')));
    assert.ok(existsSync(join(tmp, 'manifest.webmanifest')));
    assert.ok(existsSync(join(tmp, 'build-info.json')));
    assert.ok(existsSync(join(tmp, 'assets/icon.svg')));
    assert.ok(!existsSync(join(tmp, 'test')), 'dist/ 不应包含测试目录');
    assert.ok(!existsSync(join(tmp, 'docs')), 'dist/ 不应包含文档目录');
    assert.ok(!existsSync(join(tmp, 'server.py')), 'dist/ 不应包含开发脚本');

    const sw = readFileSync(join(tmp, 'sw.js'), 'utf8');
    assert.ok(sw.includes(`future-war-${info.buildHash}`), 'sw.js 应自动注入本次构建内容哈希');
    assert.ok(!sw.includes('future-war-dev'), 'sw.js 不应残留 dev 缓存名');

    // 启动生产静态预览服务验证关键路由与响应头
    const server = createDistServer(tmp);
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const rHtml = await fetch(`${base}/`);
      assert.equal(rHtml.status, 200);
      assert.match(rHtml.headers.get('cache-control') || '', /no-cache/);

      const rManifest = await fetch(`${base}/manifest.webmanifest`);
      assert.equal(rManifest.status, 200);
      const webm = await rManifest.json();
      assert.equal(webm.display, 'standalone');

      const rTex = await fetch(`${base}/assets/textures/terrain/grass_diff.jpg`);
      assert.equal(rTex.status, 200);
      assert.match(rTex.headers.get('cache-control') || '', /immutable/);

      const r404 = await fetch(`${base}/test/smoke.mjs`);
      assert.equal(r404.status, 404);
    } finally {
      server.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
