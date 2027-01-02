// M6+Phase2 多游戏卡带纯静态 Web 生产构建脚本（零外部打包依赖）
// 支持按游戏卡带独立构建与体积预算控制：
//   node scripts/build.mjs                      -> red-alert (dist/, <= 8 MB)
//   node scripts/build.mjs --game=star-rift     -> star-rift (dist-star-rift/, <= 8 MB)
//   node scripts/build.mjs --game=dune-rts      -> dune-rts  (dist-dune-rts/, <= 1.5 MB, 零红警代码与资源)

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep as pathSep } from 'node:path';
import { minifyJs, minifyCss } from './minify.mjs';

const ROOT = resolve(import.meta.dirname, '..');

export const GAME_BUILD_PROFILES = Object.freeze({
  'red-alert': {
    id: 'red-alert',
    defaultDist: 'dist',
    budgetBytes: 8 * 1024 * 1024,
    kind: 'red-alert-shell',
  },
  'star-rift': {
    id: 'star-rift',
    defaultDist: 'dist-star-rift',
    budgetBytes: 8 * 1024 * 1024,
    kind: 'star-rift-shell',
  },
  'dune-rts': {
    id: 'dune-rts',
    defaultDist: 'dist-dune-rts',
    budgetBytes: 1.5 * 1024 * 1024,
    kind: 'dune-standalone',
  },
});

const RUNTIME_FILES = ['index.html', 'manifest.webmanifest', 'sw.js'];
const RUNTIME_DIRS = ['css', 'src', 'vendor', 'assets', 'packages'];

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out.sort();
}

function commonCopyFilter(p) {
  return !p.endsWith('.DS_Store')
    && !p.endsWith('kernel.yaml')
    && !p.endsWith('KERNEL.md')
    && !p.endsWith(`${pathSep}agentProtocol.js`)
    && !p.endsWith(`${pathSep}CREDITS.md`)
    && !p.includes(`${pathSep}tests${pathSep}`)
    && !p.endsWith(`${pathSep}tests`);
}

function copyRedAlertOrRiftBundle(root, dist, profile) {
  for (const file of RUNTIME_FILES) {
    const src = join(root, file);
    if (!existsSync(src)) throw new Error(`缺少必需入口文件: ${file}`);
    cpSync(src, join(dist, file));
  }
  for (const dir of RUNTIME_DIRS) {
    const src = join(root, dir);
    if (!existsSync(src)) throw new Error(`缺少必需资源目录: ${dir}`);
    cpSync(src, join(dist, dir), { recursive: true, filter: commonCopyFilter });
  }
  if (profile.id === 'star-rift') {
    const idxPath = join(dist, 'index.html');
    const html = readFileSync(idxPath, 'utf8')
      .replace('<title>未来战争 Future War</title>', '<title>星渊裂隙 Star Rift</title>')
      .replace('</head>', '<script>window.__CARTRIDGE_ID__="star-rift";window.__DEFAULT_GAME_MODE__="rift";</script>\n</head>');
    writeFileSync(idxPath, html);
  }
}

function copyDuneStandaloneBundle(root, dist) {
  // Pure L0-L2 platform + vendor Three.js + Dune cartridge only: ZERO Red Alert sim/ui/render/audio/assets!
  const copies = [
    ['examples/dune-rts', 'examples/dune-rts'],
    ['src/platform', 'src/platform'],
    ['src/net', 'src/net'],
    ['src/engine', 'src/engine'],
    ['packages/platform-core', 'packages/platform-core'],
    ['packages/platform-ui', 'packages/platform-ui'],
    ['vendor/three.module.min.js', 'vendor/three.module.min.js'],
    ['vendor/three-addons', 'vendor/three-addons'],
  ];
  for (const [srcRel, dstRel] of copies) {
    const src = join(root, srcRel);
    if (!existsSync(src)) throw new Error(`Dune 构建缺少依赖路径: ${srcRel}`);
    cpSync(src, join(dist, dstRel), { recursive: true, filter: commonCopyFilter });
  }
  // Root index.html boots ./examples/dune-rts/duneClient.js directly so all ../../src/* imports resolve identically
  // on static HTTP hosts and Android WebViewAssetLoader (appassets.androidplatform.net/assets/www/index.html).
  const duneHtml = readFileSync(join(root, 'examples/dune-rts/index.html'), 'utf8')
    .replace('src="./duneClient.js"', 'src="./examples/dune-rts/duneClient.js"')
    .replace('</head>', '<script>window.__CARTRIDGE_ID__="dune-rts";</script>\n</head>');
  writeFileSync(join(dist, 'index.html'), duneHtml);
}

export function buildDist({ root = ROOT, dist = null, game = 'red-alert', quiet = false } = {}) {
  const gameId = String(game || 'red-alert').trim().toLowerCase();
  const profile = GAME_BUILD_PROFILES[gameId];
  if (!profile) {
    throw new Error(`未知构建游戏卡带 "${gameId}"，可选: ${Object.keys(GAME_BUILD_PROFILES).join(', ')}`);
  }
  const outDist = dist ? resolve(dist) : join(root, profile.defaultDist);
  const budgetBytes = profile.budgetBytes;

  rmSync(outDist, { recursive: true, force: true });
  mkdirSync(outDist, { recursive: true });

  if (profile.kind === 'dune-standalone') {
    copyDuneStandaloneBundle(root, outDist);
  } else {
    copyRedAlertOrRiftBundle(root, outDist, profile);
  }

  // 零依赖安全压缩：去除 dist 内源码与样式注释/缩进/空行（跳过 vendor/*.min.js 与 sw.js），显著释放 8 MB 体积余量
  let minifiedSavedBytes = 0;
  for (const full of walkFiles(outDist)) {
    const rel = relative(outDist, full).replace(/\\/g, '/');
    if (rel === 'sw.js' || rel.startsWith('vendor/') || rel.endsWith('.min.js')) continue;
    if (rel.endsWith('.js') || rel.endsWith('.mjs')) {
      const orig = readFileSync(full, 'utf8');
      const min = minifyJs(orig);
      const origB = Buffer.byteLength(orig, 'utf8');
      const minB = Buffer.byteLength(min, 'utf8');
      if (minB < origB) {
        writeFileSync(full, min, 'utf8');
        minifiedSavedBytes += (origB - minB);
      }
    } else if (rel.endsWith('.css')) {
      const orig = readFileSync(full, 'utf8');
      const min = minifyCss(orig);
      const origB = Buffer.byteLength(orig, 'utf8');
      const minB = Buffer.byteLength(min, 'utf8');
      if (minB < origB) {
        writeFileSync(full, min, 'utf8');
        minifiedSavedBytes += (origB - minB);
      }
    }
  }

  // 计算确定性内容哈希并向 Service Worker 注入完整离线预缓存清单（覆盖全部 JS/CSS/语音/音效/贴图）
  const files = walkFiles(outDist);
  const hash = createHash('sha256');
  const byDir = {};
  let totalBytes = 0;
  for (const full of files) {
    const rel = relative(outDist, full);
    const data = readFileSync(full);
    hash.update(rel);
    hash.update(data);
    totalBytes += data.length;
    const top = rel.includes('/') ? rel.split('/')[0] : '(root)';
    byDir[top] = (byDir[top] ?? 0) + data.length;
  }
  const buildHash = hash.digest('hex').slice(0, 10);

  const swPath = join(outDist, 'sw.js');
  if (existsSync(swPath)) {
    const swPrefix = gameId === 'red-alert' ? 'future-war' : gameId;
    const precacheUrls = [
      './',
      ...files
        .map(full => relative(outDist, full).replace(/\\/g, '/'))
        .filter(rel => rel !== 'sw.js' && rel !== 'build-info.json')
        .map(rel => `./${rel}`),
    ];
    const prevBytes = readFileSync(swPath).length;
    const swSrc = readFileSync(swPath, 'utf8')
      .replace("'future-war-dev'", `'${swPrefix}-${buildHash}'`)
      .replace(/const PRECACHE_ASSETS = \[[\s\S]*?\];/, `const PRECACHE_ASSETS = ${JSON.stringify(precacheUrls)};`);
    writeFileSync(swPath, swSrc);
    const nextBytes = Buffer.byteLength(swSrc, 'utf8');
    totalBytes += (nextBytes - prevBytes);
    byDir['(root)'] = (byDir['(root)'] ?? 0) + (nextBytes - prevBytes);
  }

  // 自动审计 1：体积预算
  if (totalBytes > budgetBytes) {
    throw new Error(`${profile.defaultDist}/ 体积超出 ${(budgetBytes / 1024 / 1024).toFixed(2)} MB 预算：${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
  }

  // 自动审计 2：HTML 引用与零外部 CDN 校验
  const html = readFileSync(join(outDist, 'index.html'), 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (ref.startsWith('data:') || ref.startsWith('#')) continue;
    if (/^https?:\/\//i.test(ref)) throw new Error(`index.html 包含外部 CDN 链接: ${ref}`);
    const target = join(outDist, ref);
    if (!existsSync(target)) throw new Error(`index.html 引用缺失: ${ref}`);
  }
  const cssDir = join(outDist, 'css');
  if (existsSync(cssDir)) {
    for (const cssFile of walkFiles(cssDir)) {
      const css = readFileSync(cssFile, 'utf8');
      const ext = css.match(/url\(\s*['"]?https?:\/\/[^)'"]+['"]?\s*\)/i);
      if (ext) throw new Error(`${relative(outDist, cssFile)} 包含外部资源 URL: ${ext[0]}`);
    }
  }

  // 自动审计 3：资产清单完整性校验（红警 / 星渊裂隙壳）
  const manifestPath = join(outDist, 'assets/manifest.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const val of Object.values(manifest.terrain || {})) {
      for (const url of Object.values(val || {})) {
        if (typeof url === 'string' && !existsSync(join(outDist, url))) {
          throw new Error(`manifest.json 地形资源缺失: ${url}`);
        }
      }
    }
  }
  const voManifestPath = join(outDist, 'assets/vo/manifest.json');
  if (existsSync(voManifestPath)) {
    const voManifest = JSON.parse(readFileSync(voManifestPath, 'utf8'));
    for (const [id, entry] of Object.entries(voManifest.clips || {})) {
      for (const [lang, url] of Object.entries(entry.files || {})) {
        if (!existsSync(join(outDist, url))) {
          throw new Error(`vo/manifest.json 语音资源缺失 (${id}/${lang}): ${url}`);
        }
      }
    }
  }
  const sfxManifestPath = join(outDist, 'assets/sfx/manifest.json');
  if (existsSync(sfxManifestPath)) {
    const sfxManifest = JSON.parse(readFileSync(sfxManifestPath, 'utf8'));
    for (const [id, entry] of Object.entries(sfxManifest.clips || {})) {
      if (!existsSync(join(outDist, entry.file))) {
        throw new Error(`sfx/manifest.json 音效资源缺失 (${id}): ${entry.file}`);
      }
    }
  }

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const info = {
    name: pkg.name,
    gameId,
    version: pkg.version,
    buildHash,
    fileCount: files.length,
    totalBytes,
    minifiedSavedBytes,
    coreBudgetBytes: budgetBytes,
    outDir: relative(root, outDist) || profile.defaultDist,
    breakdown: byDir,
  };
  writeFileSync(join(outDist, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');

  if (!quiet) {
    const mb = bytes => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    const kb = bytes => `${(bytes / 1024).toFixed(1)} KB`;
    console.log(`✔ Built ${info.outDir}/ [${gameId}] (${info.fileCount} files, ${mb(totalBytes)} / ${mb(budgetBytes)}, saved ${kb(minifiedSavedBytes)}, hash=${buildHash})`);
    for (const [k, v] of Object.entries(byDir).sort((a, b) => b[1] - a[1])) {
      console.log(`  - ${k.padEnd(10)} ${v >= 1024 * 1024 ? mb(v) : kb(v)}`);
    }
  }
  return info;
}

function parseCliArgs(argv) {
  let game = 'red-alert';
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--game=')) game = a.slice('--game='.length);
    else if (a === '--game' && argv[i + 1]) game = argv[++i];
    else if (a.startsWith('--out=')) out = a.slice('--out='.length);
    else if (a === '--out' && argv[i + 1]) out = argv[++i];
  }
  return { game, dist: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildDist(parseCliArgs(process.argv.slice(2)));
}
