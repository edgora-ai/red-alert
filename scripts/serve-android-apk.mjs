#!/usr/bin/env node
// LAN Wi-Fi Download Server for FutureWar-Android.apk (+ instant /play/ mobile web preview)
// Usage: npm run android:serve [-- --port 8090]

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APK_PATH = join(ROOT, 'release', 'FutureWar-Android.apk');
const DIST_DIR = join(ROOT, 'dist');

const portIdx = process.argv.indexOf('--port');
const PORT = parseInt((portIdx >= 0 ? process.argv[portIdx + 1] : process.env.PORT) || '8090', 10);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.apk': 'application/vnd.android.package-archive',
};

function getLanIps() {
  const ips = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
    }
  }
  return ips.length ? ips : ['127.0.0.1'];
}

let cachedApkMeta = null;
function getApkMeta() {
  if (!existsSync(APK_PATH)) return null;
  const st = statSync(APK_PATH);
  if (cachedApkMeta && cachedApkMeta.mtimeMs === st.mtimeMs && cachedApkMeta.size === st.size) {
    return cachedApkMeta;
  }
  const buf = readFileSync(APK_PATH);
  cachedApkMeta = {
    mtimeMs: st.mtimeMs,
    size: st.size,
    sizeMb: `${(st.size / (1024 * 1024)).toFixed(2)} MB`,
    shaShort: createHash('sha256').update(buf).digest('hex').slice(0, 16),
  };
  return cachedApkMeta;
}

function renderLandingPage() {
  const apk = getApkMeta();
  const hasApk = !!apk;
  const sizeMb = apk ? apk.sizeMb : '—';
  const shaShort = apk ? apk.shaShort : '尚未构建（请先运行 npm run android:apk）';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>未来战争 Future War · 安卓高性能版下载</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: flex; align-items: center; justify-content: center;
    padding: 20px; background: radial-gradient(circle at top, #122a40, #07111c 70%);
    color: #e8f5ff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .card {
    width: min(460px, 100%); padding: 24px 22px; border-radius: 16px;
    background: rgba(11, 24, 38, 0.92); border: 1px solid rgba(102, 212, 255, 0.34);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  }
  .tag { display: inline-block; padding: 3px 9px; border-radius: 99px; font-size: 11px; font-weight: 700; background: rgba(72, 230, 255, 0.14); color: #66f2ff; letter-spacing: 1px; }
  h1 { margin: 10px 0 6px; font-size: 24px; letter-spacing: 0.5px; }
  p { margin: 0 0 16px; color: #9fc0d8; font-size: 14px; line-height: 1.55; }
  .btn {
    display: block; width: 100%; padding: 15px 18px; border-radius: 12px; text-align: center;
    text-decoration: none; font-size: 16px; font-weight: 800; margin-bottom: 10px;
  }
  .btn-primary {
    background: linear-gradient(135deg, #ff7a2f, #ff4b3a); color: #fff;
    box-shadow: 0 8px 24px rgba(255, 92, 48, 0.38);
  }
  .btn-secondary {
    background: rgba(34, 68, 96, 0.72); color: #d5f0ff;
    border: 1px solid rgba(118, 210, 255, 0.34);
  }
  .meta { font-size: 12px; color: #7fa4be; margin: 12px 0 14px; line-height: 1.7; }
  ul { margin: 0; padding-left: 18px; color: #b7d5ea; font-size: 13px; line-height: 1.65; }
</style>
</head>
<body>
  <div class="card">
    <span class="tag">ANDROID HIGH-PERF · OFFLINE 3D RTS</span>
    <h1>未来战争 Future War</h1>
    <p>安卓高性能专属版：移动端 Tile-GPU 帧率自适应调速、原生单指滑屏/一键框选/零延迟点攻、沉浸横屏震动反馈，完整离线包无需联网！</p>
    ${hasApk
      ? '<a class="btn btn-primary" href="/FutureWar-Android.apk">⬇ 下载安装 FutureWar-Android.apk</a>'
      : '<div class="btn btn-secondary">⚠ APK 尚未编译，请先在电脑运行 npm run android:apk</div>'}
    <a class="btn btn-secondary" href="/play/?mobile=1">🌐 先在手机浏览器试玩 H5 高性能版</a>
    <div class="meta">
      安装包体积：<b>${sizeMb}</b> · SHA-256：<code>${shaShort}</code><br>
      系统要求：Android 8.0+ (API 26+) · 横屏沉浸体验
    </div>
    <ul>
      <li>下载后点击通知栏 <b>FutureWar-Android.apk</b>，按提示允许“安装未知应用”即可。</li>
      <li>操作提示：<b>单指拖动</b>惯性滑屏，<b>轻点友军</b>选中，<b>轻点敌军/地面</b>秒下进攻/移动，左侧拇指栏一键切 <b>屏内 / 全军 / 框选 / 加选</b> 与 <b>1·2·3 编队</b>，底部栏快捷释放 <b>攻移 / 撤修 / 散兵</b>，<b>双指捏合</b>缩放！</li>
    </ul>
  </div>
</body>
</html>`;
}

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderLandingPage());
    return;
  }
  if (url.pathname === '/FutureWar-Android.apk') {
    if (!existsSync(APK_PATH)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('APK not found. Run npm run android:apk first.');
      return;
    }
    const st = statSync(APK_PATH);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': 'attachment; filename="FutureWar-Android.apk"',
      'Content-Length': String(st.size),
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(APK_PATH).pipe(res);
    return;
  }
  if (url.pathname === '/play') {
    res.writeHead(302, { Location: `/play/${url.search}` });
    res.end();
    return;
  }
  if (url.pathname.startsWith('/play/')) {
    const rel = url.pathname.slice('/play/'.length) || 'index.html';
    const target = resolve(DIST_DIR, rel);
    if ((target !== DIST_DIR && !target.startsWith(DIST_DIR + sep)) || !existsSync(target) || statSync(target).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    createReadStream(target).pipe(res);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIps();
  console.log('\n[android-serve] Future War Android APK download server is live!');
  console.log('Open any URL below on your Android phone (same Wi-Fi):');
  for (const ip of ips) {
    console.log(`  -> http://${ip}:${PORT}/`);
  }
  console.log(`  Direct APK: http://${ips[0]}:${PORT}/FutureWar-Android.apk`);
  console.log(`  Mobile H5:  http://${ips[0]}:${PORT}/play/?mobile=1\n`);
});
