#!/usr/bin/env node
// One-command Multi-Game Android High-Performance APK Builder (Gradle Product Flavors)
// Usage:
//   node scripts/build-android.mjs                          (red-alert debug APK -> release/FutureWar-Android.apk)
//   node scripts/build-android.mjs --release                (red-alert release APK)
//   node scripts/build-android.mjs --game=star-rift --release  (star-rift release APK -> release/StarRift-Android.apk)
//   node scripts/build-android.mjs --game=dune-rts --release   (dune-rts standalone <1.5MB APK -> release/DuneRts-Android.apk)
//   node scripts/build-android.mjs --install                (build + adb install -r + launch on USB Android device)
//   node scripts/build-android.mjs --sync-only              (sync dist/ -> android/app/src/<flavor>/assets/www/ only)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, lstatSync, mkdirSync, readFileSync,
  realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FLAVORS_CFG = JSON.parse(readFileSync(join(ROOT, 'apps', 'android-apk', 'flavors.json'), 'utf8'));
const rawArgv = process.argv.slice(2);
const args = new Set(rawArgv);
let gameId = FLAVORS_CFG.defaultGame || 'red-alert';
for (let i = 0; i < rawArgv.length; i++) {
  if (rawArgv[i].startsWith('--game=')) gameId = rawArgv[i].slice('--game='.length);
  else if (rawArgv[i] === '--game' && rawArgv[i + 1]) gameId = rawArgv[++i];
}
const FLAVOR = FLAVORS_CFG.flavors[gameId];
if (!FLAVOR) {
  throw new Error(`未知 Android 游戏卡带 "${gameId}"，可选: ${Object.keys(FLAVORS_CFG.flavors).join(', ')}`);
}

const DIST = join(ROOT, FLAVOR.distDir);
const ANDROID_DIR = join(ROOT, 'android');
const MAIN_WWW_DIR = join(ANDROID_DIR, 'app', 'src', 'main', 'assets', 'www');
const WWW_DIR = join(ANDROID_DIR, 'app', 'src', FLAVOR.gradleFlavor, 'assets', 'www');
const RELEASE_DIR = join(ROOT, 'release');
const OUT_APK = join(RELEASE_DIR, FLAVOR.apkFileName);
const CACHE_ROOT = join(homedir(), '.cache', 'futurewar-android');

const isAab = args.has('--aab');
const isRelease = args.has('--release') || isAab;
const allowDebugSign = args.has('--allow-debug-sign');
const shouldInstall = args.has('--install');
const syncOnly = args.has('--sync-only');

function isValidDir(p) {
  if (!p) return false;
  try {
    return statSync(realpathSync(p)).isDirectory();
  } catch {
    return false;
  }
}

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    ...opts,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${cmdArgs.join(' ')}`);
  }
  return res;
}

function resolveJava17() {
  const candidates = [
    process.env.JAVA_17_HOME,
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/opt/homebrew/opt/openjdk@17',
    '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/local/opt/openjdk@17',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(join(c, 'bin', 'java'))) return c;
  }
  try {
    const out = spawnSync('/usr/libexec/java_home', ['-v', '17'], { encoding: 'utf8' });
    if (out.status === 0 && out.stdout.trim() && existsSync(join(out.stdout.trim(), 'bin', 'java'))) {
      return out.stdout.trim();
    }
  } catch { /* ignore */ }
  if (process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME, 'bin', 'java'))) {
    return process.env.JAVA_HOME;
  }
  return null;
}

function resolveGradleUserHome() {
  if (process.env.GRADLE_USER_HOME && isValidDir(process.env.GRADLE_USER_HOME)) {
    return process.env.GRADLE_USER_HOME;
  }
  const defaultGradle = join(homedir(), '.gradle');
  const defaultCaches = join(defaultGradle, 'caches');
  let brokenSymlink = false;
  try {
    const lst = lstatSync(defaultCaches);
    if (lst.isSymbolicLink() && !isValidDir(defaultCaches)) brokenSymlink = true;
  } catch { /* caches dir may not exist yet */ }
  if (!brokenSymlink && isValidDir(defaultGradle)) return defaultGradle;
  const fallback = join(CACHE_ROOT, 'gradle');
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

function resolveAndroidUserHome() {
  if (process.env.ANDROID_USER_HOME && isValidDir(process.env.ANDROID_USER_HOME)) {
    return process.env.ANDROID_USER_HOME;
  }
  const defaultAndroid = join(homedir(), '.android');
  const defaultCache = join(defaultAndroid, 'cache');
  let broken = false;
  try {
    const lst = lstatSync(defaultAndroid);
    if (lst.isSymbolicLink() && !isValidDir(defaultAndroid)) broken = true;
  } catch { /* ignore */ }
  try {
    const lst = lstatSync(defaultCache);
    if (lst.isSymbolicLink() && !isValidDir(defaultCache)) broken = true;
  } catch { /* ignore */ }
  if (!broken && isValidDir(defaultAndroid)) return defaultAndroid;
  const fallback = join(CACHE_ROOT, 'android-home');
  mkdirSync(join(fallback, 'cache'), { recursive: true });
  return fallback;
}

function resolveSdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (isValidDir(c) && existsSync(join(c, 'platforms', 'android-35'))) return c;
  }
  const fallback = join(CACHE_ROOT, 'sdk');
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

function findExecutable(names, extraPaths = []) {
  for (const p of extraPaths) {
    if (existsSync(p)) return p;
  }
  for (const name of names) {
    const res = spawnSync('which', [name], { encoding: 'utf8' });
    if (res.status === 0 && res.stdout.trim()) return res.stdout.trim();
  }
  return null;
}

function parseProxy() {
  // dl.google.com & repo1.maven.org are fastest direct on local networks; opt in via ANDROID_USE_PROXY=1
  if (process.env.ANDROID_USE_PROXY !== '1') return null;
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
  if (!raw) return null;
  try {
    const u = new URL(raw.includes('://') ? raw : `http://${raw}`);
    if (!u.hostname || !u.port) return null;
    return {
      proto: u.protocol.startsWith('socks') ? 'socks' : 'http',
      host: u.hostname,
      port: u.port,
    };
  } catch {
    return null;
  }
}

function ensureSdkPackages(sdkRoot, env, proxy) {
  const hasPlatform = existsSync(join(sdkRoot, 'platforms', 'android-35', 'android.jar'));
  const hasBuildTools = existsSync(join(sdkRoot, 'build-tools', '35.0.0', 'aapt2'));
  if (hasPlatform && hasBuildTools) return;

  const sdkmanager = findExecutable(['sdkmanager'], [
    join(sdkRoot, 'cmdline-tools', 'latest', 'bin', 'sdkmanager'),
    '/opt/homebrew/bin/sdkmanager',
    '/opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin/sdkmanager',
    '/usr/local/bin/sdkmanager',
  ]);
  if (!sdkmanager) {
    throw new Error('Android SDK 35 未安装且未找到 sdkmanager。请先执行: brew install --cask android-commandlinetools');
  }
  const proxyArgs = proxy ? [`--proxy=${proxy.proto}`, `--proxy_host=${proxy.host}`, `--proxy_port=${proxy.port}`] : [];
  rmSync(join(sdkRoot, '.temp'), { recursive: true, force: true });
  console.log(`[android] Provisioning minimal Android 35 SDK into ${sdkRoot}${proxy ? ` (via ${proxy.host}:${proxy.port})` : ' (direct)'} ...`);
  const lic = spawnSync(sdkmanager, [`--sdk_root=${sdkRoot}`, ...proxyArgs, '--licenses'], {
    input: 'y\n'.repeat(32),
    stdio: ['pipe', 'inherit', 'inherit'],
    env,
  });
  if (lic.error) throw lic.error;
  run(sdkmanager, [
    `--sdk_root=${sdkRoot}`,
    ...proxyArgs,
    'platform-tools',
    'platforms;android-35',
    'build-tools;35.0.0',
  ], { env });
}

function resolveGradleBin() {
  const sysGradle = findExecutable(['gradle'], ['/opt/homebrew/bin/gradle', '/usr/local/bin/gradle']);
  if (sysGradle) return sysGradle;
  const gradlew = join(ANDROID_DIR, 'gradlew');
  if (existsSync(gradlew)) return gradlew;
  throw new Error('未找到 gradle 命令，请先安装: brew install gradle');
}

console.log(`[android] Step 1/4: Building offline web bundle for "${gameId}" (${FLAVOR.distDir}/)...`);
run(process.execPath, [join(ROOT, 'scripts', 'build.mjs'), `--game=${gameId}`], { cwd: ROOT });

console.log(`[android] Step 2/4: Syncing ${FLAVOR.distDir}/ -> android/app/src/${FLAVOR.gradleFlavor}/assets/www/ ...`);
// Ensure no stale shared main/assets/www leaks into non-Red-Alert game APKs
rmSync(MAIN_WWW_DIR, { recursive: true, force: true });
rmSync(WWW_DIR, { recursive: true, force: true });
mkdirSync(WWW_DIR, { recursive: true });
const APK_SKIP_FILES = new Set(['sw.js', 'manifest.webmanifest', 'build-info.json']);
cpSync(DIST, WWW_DIR, {
  recursive: true,
  filter: src => !APK_SKIP_FILES.has(src.slice(DIST.length + 1)),
});

if (syncOnly) {
  console.log(`[android] Sync complete: ${WWW_DIR}`);
  process.exit(0);
}

const javaHome = resolveJava17();
if (!javaHome) {
  throw new Error('未检测到 JDK 17。请安装: brew install openjdk@17');
}
const gradleUserHome = resolveGradleUserHome();
const androidUserHome = resolveAndroidUserHome();
const sdkRoot = resolveSdkRoot();

const proxy = parseProxy();
const gradleProxyArgs = proxy && proxy.proto === 'http'
  ? [
    `-Dhttp.proxyHost=${proxy.host}`,
    `-Dhttp.proxyPort=${proxy.port}`,
    `-Dhttps.proxyHost=${proxy.host}`,
    `-Dhttps.proxyPort=${proxy.port}`,
  ]
  : [];

const buildEnv = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: sdkRoot,
  ANDROID_SDK_ROOT: sdkRoot,
  ANDROID_USER_HOME: androidUserHome,
  GRADLE_USER_HOME: gradleUserHome,
  GRADLE_OPTS: [process.env.GRADLE_OPTS || '', ...gradleProxyArgs].filter(Boolean).join(' '),
  PATH: `${join(javaHome, 'bin')}:${join(sdkRoot, 'platform-tools')}:${process.env.PATH || ''}`,
};
delete buildEnv.ANDROID_SDK_HOME;
delete buildEnv.ANDROID_PREFS_ROOT;

console.log(`[android] Toolchain: JAVA_HOME=${javaHome}`);
console.log(`[android] Toolchain: ANDROID_HOME=${sdkRoot}`);
console.log(`[android] Toolchain: ANDROID_USER_HOME=${androidUserHome}`);
console.log(`[android] Toolchain: GRADLE_USER_HOME=${gradleUserHome}`);
if (proxy) console.log(`[android] Proxy:     ${proxy.proto}://${proxy.host}:${proxy.port}`);

ensureSdkPackages(sdkRoot, buildEnv, proxy);
writeFileSync(join(ANDROID_DIR, 'local.properties'), `sdk.dir=${sdkRoot.replace(/\\/g, '\\\\')}\n`);

if (isRelease && !process.env.RELEASE_STORE_FILE && !allowDebugSign) {
  throw new Error('Release/AAB build requires RELEASE_STORE_FILE (or pass --allow-debug-sign for local unsigned test).');
}
if (allowDebugSign) buildEnv.ALLOW_DEBUG_RELEASE_SIGN = '1';
const gradleCmd = resolveGradleBin();
const prefix = FLAVOR.gradleTaskPrefix;
const task = isAab ? `:app:bundle${prefix}Release` : (isRelease ? `:app:assemble${prefix}Release` : `:app:assemble${prefix}Debug`);
console.log(`[android] Step 3/4: Compiling signed Android ${isAab ? 'AAB' : 'APK'} (${task} via ${gradleCmd})...`);
run(gradleCmd, [task, '--no-daemon', ...gradleProxyArgs], { cwd: ANDROID_DIR, env: buildEnv });

const flv = FLAVOR.gradleFlavor;
const builtArtifact = isAab
  ? join(ANDROID_DIR, 'app', 'build', 'outputs', 'bundle', `${flv}Release`, `app-${flv}-release.aab`)
  : (isRelease
    ? join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', flv, 'release', `app-${flv}-release.apk`)
    : join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', flv, 'debug', `app-${flv}-debug.apk`));

if (!existsSync(builtArtifact)) {
  throw new Error(`Android 输出未找到: ${builtArtifact}`);
}

mkdirSync(RELEASE_DIR, { recursive: true });
const outArtifact = isAab ? join(RELEASE_DIR, FLAVOR.aabFileName) : OUT_APK;
cpSync(builtArtifact, outArtifact);

const bytes = readFileSync(outArtifact);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const sizeMb = (bytes.length / (1024 * 1024)).toFixed(2);

console.log(`[android] Step 4/4: ${isAab ? 'AAB' : 'APK'} ready!`);
console.log(`  Output: ${outArtifact}`);
console.log(`  Size:   ${sizeMb} MB (${bytes.length} bytes)`);
console.log(`  SHA256: ${sha256}`);
console.log('');
console.log('Install on Android phone:');
console.log('  1) Wi-Fi (no cable): npm run android:serve  -> open URL on phone to download & install');
console.log(`  2) USB adb:          adb install -r "${OUT_APK}"`);

if (shouldInstall) {
  const adb = findExecutable(['adb'], [join(sdkRoot, 'platform-tools', 'adb'), '/opt/homebrew/bin/adb']);
  if (!adb) throw new Error('未找到 adb 命令');
  console.log('[android] Installing APK onto connected USB Android device...');
  run(adb, ['install', '-r', OUT_APK], { env: buildEnv });
  run(adb, ['shell', 'monkey', '-p', FLAVOR.applicationId, '-c', 'android.intent.category.LAUNCHER', '1'], { env: buildEnv });
}
