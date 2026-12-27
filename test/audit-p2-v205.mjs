import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createLanServer } from '../scripts/lan-server.mjs';
import { UPGRADES, GAME_MODES } from '../src/config.js';
import { I18N } from '../src/i18n/i18n.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';

function rawGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('V205-1: LAN HTTP 服务抵御畸形 URI 崩溃、目录穿越、隐藏 dotfile (.git) 泄露，并正常响应静态资源与 /api/lan-info', async () => {
  const lan = createLanServer({ port: 0, host: '127.0.0.1', silent: true });
  const { port } = await lan.start();
  try {
    // 1) 畸形百分号编码返回 400 而非抛出未捕获 URIError 崩服
    const badUri = await rawGet(port, '/%E0%A4%A');
    assert.equal(badUri.status, 400, '畸形 URI 必须安全返回 400 Bad Request');

    // 2) 目录穿越返回 403
    const trav = await rawGet(port, '/%2e%2e/package.json');
    assert.equal(trav.status, 403, '编码目录穿越必须返回 403 Forbidden');

    // 3) 隐藏文件/目录 (.git/HEAD) 必须拒绝 403
    const dot = await rawGet(port, '/.git/HEAD');
    assert.equal(dot.status, 403, '禁止暴露 .git 等隐藏文件');

    // 4) 空字节注入拒绝 400
    const nul = await rawGet(port, '/index.html%00.png');
    assert.equal(nul.status, 400, '含空字节路径必须返回 400');

    // 5) 畸形请求之后服务仍保持健康，正常提供 index.html 与 /api/lan-info
    const okHtml = await rawGet(port, '/');
    assert.equal(okHtml.status, 200);
    assert.ok(okHtml.body.includes('<!DOCTYPE html>') || okHtml.body.includes('<html'));
    const okApi = await rawGet(port, '/api/lan-info');
    assert.equal(okApi.status, 200);
    assert.equal(JSON.parse(okApi.body).ok, true);
  } finally {
    await lan.close();
  }
});

test('V205-2: window.__dbg 在联机锁步/公网生产环境自动隐藏，且中英玩法/超武/六幕战役文案与 V206 手册精确一致', () => {
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes('function canExposeDebugHandle()'), 'main.js 须包含调试句柄门控');
  assert.ok(mainSrc.includes('if (lockstep || game.isLan) return false;'), '联机锁步对局必须强制关闭 window.__dbg');
  assert.ok(mainSrc.includes('delete window.__dbg'), '联机对局开局时须主动删除残留 window.__dbg');

  // 文案一致性校验：双阵营超武、Apex 45s、六幕战役
  assert.ok(UPGRADES.super.desc.includes('天基离子炮') && UPGRADES.super.desc.includes('战术核导弹'), '超武科技描述应同时涵盖蓝红双阵营超武');
  assert.ok(GAME_MODES.apex.desc.includes('45 秒') && !GAME_MODES.apex.desc.includes('10 秒'), '机甲决战文案与实际 45s 超武冷却一致');
  assert.ok(GAME_MODES.campaign.desc.includes('六幕') && !GAME_MODES.campaign.desc.includes('三幕'), '中文战役文案同步为六幕');
  assert.ok(I18N.en.modeDescs.campaign.includes('Six-mission') && !I18N.en.modeDescs.campaign.includes('Three-act'),
    '英文战役文案同步为 Six-mission (Prologue + Acts I–V)');
  assert.ok(/V2(0[6-9]|1\d)/.test(helpManualHtml('en')) && /V2(0[6-9]|1\d)/.test(helpManualHtml('zh')), '中英战地手册同步至 V206+');
});
