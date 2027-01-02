// M6 纯静态 Web 生产构建脚本（零外部打包依赖，产物 dist/ 可直接部署静态托管或供 Tauri/Electron 封装 Steam）
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep as pathSep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const CORE_BUDGET_BYTES = 8 * 1024 * 1024; // 路线 B 硬预算：Web 核心包 ≤ 8 MB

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

export function buildDist({ root = ROOT, dist = DIST, quiet = false } = {}) {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });

  for (const file of RUNTIME_FILES) {
    const src = join(root, file);
    if (!existsSync(src)) throw new Error(`缺少必需入口文件: ${file}`);
    cpSync(src, join(dist, file));
  }
  for (const dir of RUNTIME_DIRS) {
    const src = join(root, dir);
    if (!existsSync(src)) throw new Error(`缺少必需资源目录: ${dir}`);
    cpSync(src, join(dist, dir), {
      recursive: true,
      filter: p => !p.endsWith('.DS_Store')
        && !p.endsWith('kernel.yaml')
        && !p.endsWith('KERNEL.md')
        && !p.endsWith(`${pathSep}agentProtocol.js`)
        && !p.endsWith(`${pathSep}CREDITS.md`)
        && !p.includes(`${pathSep}tests${pathSep}`)
        && !p.endsWith(`${pathSep}tests`),
    });
  }

  // 计算确定性内容哈希并写入 Service Worker 缓存版本号
  const files = walkFiles(dist);
  const hash = createHash('sha256');
  const byDir = {};
  let totalBytes = 0;
  for (const full of files) {
    const rel = relative(dist, full);
    const data = readFileSync(full);
    hash.update(rel);
    hash.update(data);
    totalBytes += data.length;
    const top = rel.includes('/') ? rel.split('/')[0] : '(root)';
    byDir[top] = (byDir[top] ?? 0) + data.length;
  }
  const buildHash = hash.digest('hex').slice(0, 10);

  const swPath = join(dist, 'sw.js');
  const swSrc = readFileSync(swPath, 'utf8').replace("'future-war-dev'", `'future-war-${buildHash}'`);
  writeFileSync(swPath, swSrc);

  // 自动审计 1：体积预算
  if (totalBytes > CORE_BUDGET_BYTES) {
    throw new Error(`dist/ 体积超出 8 MB 预算：${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
  }

  // 自动审计 2：HTML 引用与零外部 CDN 校验
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (ref.startsWith('data:') || ref.startsWith('#')) continue;
    if (/^https?:\/\//i.test(ref)) throw new Error(`index.html 包含外部 CDN 链接: ${ref}`);
    const target = join(dist, ref);
    if (!existsSync(target)) throw new Error(`index.html 引用缺失: ${ref}`);
  }
  for (const cssFile of walkFiles(join(dist, 'css'))) {
    const css = readFileSync(cssFile, 'utf8');
    const ext = css.match(/url\(\s*['"]?https?:\/\/[^)'"]+['"]?\s*\)/i);
    if (ext) throw new Error(`${relative(dist, cssFile)} 包含外部资源 URL: ${ext[0]}`);
  }

  // 自动审计 3：assets/manifest.json 与 assets/vo/manifest.json 完整性校验
  const manifest = JSON.parse(readFileSync(join(dist, 'assets/manifest.json'), 'utf8'));
  for (const val of Object.values(manifest.terrain || {})) {
    for (const url of Object.values(val || {})) {
      if (typeof url === 'string' && !existsSync(join(dist, url))) {
        throw new Error(`manifest.json 地形资源缺失: ${url}`);
      }
    }
  }
  const voManifestPath = join(dist, 'assets/vo/manifest.json');
  if (existsSync(voManifestPath)) {
    const voManifest = JSON.parse(readFileSync(voManifestPath, 'utf8'));
    for (const [id, entry] of Object.entries(voManifest.clips || {})) {
      for (const [lang, url] of Object.entries(entry.files || {})) {
        if (!existsSync(join(dist, url))) {
          throw new Error(`vo/manifest.json 语音资源缺失 (${id}/${lang}): ${url}`);
        }
      }
    }
  }
  const sfxManifestPath = join(dist, 'assets/sfx/manifest.json');
  if (existsSync(sfxManifestPath)) {
    const sfxManifest = JSON.parse(readFileSync(sfxManifestPath, 'utf8'));
    for (const [id, entry] of Object.entries(sfxManifest.clips || {})) {
      if (!existsSync(join(dist, entry.file))) {
        throw new Error(`sfx/manifest.json 音效资源缺失 (${id}): ${entry.file}`);
      }
    }
  }

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const info = {
    name: pkg.name,
    version: pkg.version,
    buildHash,
    fileCount: files.length,
    totalBytes,
    coreBudgetBytes: CORE_BUDGET_BYTES,
    breakdown: byDir,
  };
  writeFileSync(join(dist, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');

  if (!quiet) {
    const mb = bytes => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    const kb = bytes => `${(bytes / 1024).toFixed(1)} KB`;
    console.log(`✔ Built dist/ (${info.fileCount} files, ${mb(totalBytes)} / ${mb(CORE_BUDGET_BYTES)}, hash=${buildHash})`);
    for (const [k, v] of Object.entries(byDir).sort((a, b) => b[1] - a[1])) {
      console.log(`  - ${k.padEnd(10)} ${v >= 1024 * 1024 ? mb(v) : kb(v)}`);
    }
  }
  return info;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildDist();
}
