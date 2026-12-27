// V54 商业级 CC0 实录分层音效与真鼓组母带构建脚本（Node + curl + Homebrew ffmpeg）
// 运行：node scripts/build-sfx-pack.mjs
// 来源：Robj1925/free-sfx-library（全部文件经核验为 CC0 1.0 Public Domain / Unlicense）
// 工艺：零延迟去首静音（<3ms 起音）→ 多层瞬态/低频/材质叠混（Transient + Body + Tail）→ 模拟软削波增厚 → 动态响度母带 → 紧凑 MP3

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { SFX_CLIPS } from '../src/audio/sfxCatalog.js';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'assets', 'sfx');
const REPO_DIR = join(tmpdir(), 'fw-cc0-sfx-repo-v54');
const FFMPEG = '/opt/homebrew/bin/ffmpeg';
const REPO_URL = 'https://github.com/Robj1925/free-sfx-library.git';

// 每个音效对应的 CC0 源素材 + 专业分层混音与母带 DSP 参数
const RECIPES = {
  // 武器实录分层库
  wpn_mg: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/machinegun_fire.ogg'],
    dur: 0.34,
    af: 'highpass=f=90,equalizer=f=2600:t=q:w=1.2:g=3.0,equalizer=f=180:t=q:w=1.0:g=2.5,asoftclip=type=tanh:param=0.85,alimiter=limit=0.92',
  },
  wpn_cannon: {
    // 坦克 125mm 主炮：榴弹炮膛压主体 + 重击冲击瞬态 + 低频胸腔增厚
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/grenlaunch_strong.ogg',
      'sounds/sfx-kit/impacts/impact-heavy-hard.wav',
    ],
    dur: 0.72,
    mixWeights: '1.0 0.78',
    af: 'equalizer=f=82:t=q:w=1.0:g=5.5,equalizer=f=2400:t=q:w=1.1:g=2.8,asoftclip=type=tanh:param=0.92,acompressor=threshold=-16dB:ratio=4:attack=2:release=60:makeup=3,alimiter=limit=0.95',
  },
  wpn_heavy_cannon: {
    // 重坦 / 天启双联重炮：霰弹重轰 + 低沉爆裂底盘（降调 0.86x 强化万吨厚重感）
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/riotgun_fire_strong.ogg',
      'sounds/sfx-kit/booms-and-bass/boom-hit-soft.wav',
    ],
    dur: 0.92,
    mixWeights: '1.0 0.82',
    af: 'asetrate=32000*0.86,aresample=32000,equalizer=f=68:t=q:w=0.9:g=6.0,equalizer=f=1800:t=q:w=1.2:g=2.2,asoftclip=type=tanh:param=0.95,alimiter=limit=0.95',
  },
  wpn_sniper: {
    // 反器材狙击枪：超音速高瞬态裂空 + 金属栓动脆响
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/riotgun_fire_strong.ogg',
      'sounds/sfx-kit/impacts/impact-light-hard.wav',
    ],
    dur: 0.62,
    mixWeights: '0.92 0.75',
    af: 'asetrate=32000*1.16,aresample=32000,highpass=f=120,equalizer=f=4200:t=q:w=1.0:g=4.5,asoftclip=type=tanh:param=0.88,alimiter=limit=0.94',
  },
  wpn_rocket: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/rocket_fire_strong.ogg'],
    dur: 0.85,
    af: 'equalizer=f=110:t=q:w=1.1:g=3.5,equalizer=f=2200:t=q:w=1.1:g=2.5,asoftclip=type=tanh:param=0.86,alimiter=limit=0.94',
  },
  wpn_railgun: {
    // 泰坦电磁贯穿炮：超能轨道枪 + 金属能量冲击
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/instagun_strong.ogg',
      'sounds/sfx-kit/impacts/impact-deep-firm.wav',
    ],
    dur: 0.92,
    mixWeights: '1.0 0.65',
    af: 'equalizer=f=95:t=q:w=1.0:g=4.2,equalizer=f=3200:t=q:w=1.2:g=3.5,asoftclip=type=tanh:param=0.9,alimiter=limit=0.95',
  },
  wpn_tesla: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/electrobolt_strong.ogg'],
    dur: 0.78,
    af: 'highpass=f=120,equalizer=f=3600:t=q:w=1.1:g=3.8,asoftclip=type=tanh:param=0.88,alimiter=limit=0.93',
  },
  wpn_plasma: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/plasmagun_strong1.ogg'],
    dur: 0.36,
    af: 'equalizer=f=1400:t=q:w=1.1:g=2.8,equalizer=f=220:t=q:w=1.1:g=2.6,asoftclip=type=tanh:param=0.85,alimiter=limit=0.93',
  },
  wpn_laser: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/laser_strong_fire.ogg'],
    dur: 0.56,
    af: 'highpass=f=180,equalizer=f=2800:t=q:w=1.2:g=3.2,alimiter=limit=0.92',
  },
  wpn_flame: {
    srcs: ['sounds/plinkfx/shoot/flamethrower-1.ogg'],
    dur: 0.68,
    af: 'highpass=f=75,equalizer=f=480:t=q:w=0.9:g=3.2,equalizer=f=2200:t=q:w=1.2:g=2.0,asoftclip=type=tanh:param=0.82,alimiter=limit=0.92',
  },

  // 多级爆炸与分材质受击
  boom_small: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/gren_strong_explosion1.ogg'],
    dur: 0.92,
    af: 'equalizer=f=75:t=q:w=1.0:g=4.0,asoftclip=type=tanh:param=0.9,alimiter=limit=0.94',
  },
  boom_med: {
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/gren_strong_explosion2.ogg',
      'sounds/sfx-kit/booms-and-bass/boom-hit-medium.wav',
    ],
    dur: 1.25,
    mixWeights: '1.0 0.72',
    af: 'equalizer=f=65:t=q:w=0.9:g=5.0,equalizer=f=1600:t=q:w=1.2:g=2.0,asoftclip=type=tanh:param=0.92,alimiter=limit=0.95',
  },
  boom_big: {
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/rocket_strong_explosion.ogg',
      'sounds/sfx-kit/booms-and-bass/boom-drop-medium.wav',
    ],
    dur: 1.65,
    mixWeights: '1.0 0.78',
    af: 'equalizer=f=58:t=q:w=0.9:g=5.8,asoftclip=type=tanh:param=0.94,alimiter=limit=0.96',
  },
  boom_nuke: {
    srcs: [
      'sounds/sfx-kit/booms-and-bass/boom-drop-strong.wav',
      'sounds/sfx-kit/cinematic-hits/cinematic-thunder-massive.wav',
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/rocket_strong_explosion.ogg',
    ],
    dur: 2.85,
    stereo: true,
    bitrate: '64k',
    mixWeights: '1.0 0.75 0.85',
    af: 'equalizer=f=50:t=q:w=0.9:g=6.0,asoftclip=type=tanh:param=0.96,alimiter=limit=0.97',
  },
  hit_ricochet1: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/ric1.ogg'],
    dur: 0.44,
    af: 'highpass=f=320,equalizer=f=3200:t=q:w=1.2:g=3.0,alimiter=limit=0.92',
  },
  hit_ricochet2: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/ric2.ogg'],
    dur: 0.38,
    af: 'highpass=f=320,equalizer=f=3400:t=q:w=1.2:g=3.0,alimiter=limit=0.92',
  },
  hit_metal: {
    srcs: ['sounds/lavender-cc0-sounds/kenney_impactsounds/Audio/impactMetal_heavy_001.ogg'],
    dur: 0.38,
    af: 'highpass=f=120,equalizer=f=1800:t=q:w=1.2:g=3.5,asoftclip=type=tanh:param=0.84,alimiter=limit=0.92',
  },
  hit_debris: {
    srcs: ['sounds/sfx-kit/impacts/impact-heavy-hard.wav'],
    dur: 0.42,
    af: 'equalizer=f=140:t=q:w=1.0:g=3.5,equalizer=f=2400:t=q:w=1.2:g=2.5,alimiter=limit=0.93',
  },
  hit_shield: {
    srcs: ['sounds/lavender-cc0-sounds/sci-fi-sounds/Audio/forceField_000.ogg'],
    dur: 0.44,
    af: 'highpass=f=240,equalizer=f=2600:t=q:w=1.2:g=3.2,alimiter=limit=0.9',
  },
  kill_confirm: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/misc/hit_2.wav'],
    dur: 0.30,
    af: 'highpass=f=450,equalizer=f=2400:t=q:w=1.2:g=2.5,alimiter=limit=0.9',
  },

  // 活体世界自然与机械实录拟音
  foley_leaf: {
    srcs: ['sounds/plinkfx/nature/leaf-rustle-1.ogg'],
    dur: 0.46,
    af: 'highpass=f=350,equalizer=f=3800:t=q:w=1.1:g=2.8,alimiter=limit=0.9',
  },
  foley_bird: {
    srcs: [
      'sounds/plinkfx/nature/bird-chirp-1.ogg',
      'sounds/plinkfx/nature/leaf-rustle-2.ogg',
    ],
    dur: 0.72,
    mixWeights: '1.0 0.55',
    af: 'highpass=f=420,equalizer=f=3200:t=q:w=1.2:g=2.5,alimiter=limit=0.9',
  },
  foley_water: {
    srcs: [
      'sounds/lavender-cc0-sounds/40-cc0-water-splash-slime-sfx/splash_03.ogg',
      'sounds/plinkfx/nature/dive-splash-1.ogg',
    ],
    dur: 1.05,
    mixWeights: '0.95 0.72',
    af: 'highpass=f=95,equalizer=f=1600:t=q:w=1.0:g=2.5,alimiter=limit=0.92',
  },
  foley_crystal: {
    srcs: [
      'sounds/soundkit/sfx/glass-ding.wav',
      'sounds/sfx-kit/notifications/notification-success-sparkle.wav',
    ],
    dur: 0.62,
    mixWeights: '1.0 0.55',
    af: 'highpass=f=500,equalizer=f=4200:t=q:w=1.3:g=2.5,alimiter=limit=0.9',
  },
  foley_metal: {
    srcs: ['sounds/lavender-cc0-sounds/100-CC0-wood-metal-SFX/metal_slam_01.ogg'],
    dur: 0.56,
    af: 'highpass=f=90,equalizer=f=1200:t=q:w=1.2:g=3.0,alimiter=limit=0.92',
  },
  foley_electric: {
    srcs: ['sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/electrobolt_hit.ogg'],
    dur: 0.34,
    af: 'highpass=f=240,equalizer=f=3800:t=q:w=1.2:g=3.5,alimiter=limit=0.92',
  },
  foley_steam: {
    srcs: ['sounds/lavender-cc0-sounds/sci-fi-sounds/Audio/doorOpen_000.ogg'],
    dur: 0.62,
    af: 'highpass=f=420,equalizer=f=2800:t=q:w=1.0:g=3.0,alimiter=limit=0.9',
  },
  foley_mech: {
    srcs: [
      'sounds/lavender-cc0-sounds/warfork-cc0/sounds/weapons/weapon_switch.ogg',
      'sounds/lavender-cc0-sounds/kenney_impactsounds/Audio/impactMetal_medium_001.ogg',
    ],
    dur: 0.28,
    mixWeights: '1.0 0.75',
    af: 'highpass=f=140,equalizer=f=2200:t=q:w=1.2:g=3.0,alimiter=limit=0.92',
  },
  foley_radio: {
    srcs: ['sounds/soundkit/sfx/grimy-radio-static-texture.wav'],
    dur: 0.22,
    af: 'highpass=f=480,lowpass=f=3600,equalizer=f=1900:t=q:w=1.0:g=3.5,alimiter=limit=0.88',
  },
  foley_thunder: {
    srcs: ['sounds/sfx-kit/cinematic-hits/cinematic-thunder-big.wav'],
    dur: 2.8,
    stereo: true,
    bitrate: '64k',
    af: 'equalizer=f=65:t=q:w=0.9:g=4.5,alimiter=limit=0.95',
  },
  foley_cheer: {
    srcs: ['sounds/sfx-kit/celebration/celebration-applause-small.wav'],
    dur: 1.35,
    af: 'highpass=f=220,equalizer=f=2200:t=q:w=1.2:g=2.5,alimiter=limit=0.9',
  },

  // 军工交互 UI 与史诗号角
  ui_click: {
    srcs: ['sounds/sfx-kit/interface/click-latch-firm.wav'],
    dur: 0.16,
    af: 'highpass=f=180,equalizer=f=2800:t=q:w=1.2:g=3.0,alimiter=limit=0.92',
  },
  ui_coin: {
    srcs: ['sounds/sfx-kit/money/money-coin-drop.wav'],
    dur: 0.42,
    af: 'highpass=f=480,equalizer=f=4600:t=q:w=1.2:g=2.6,alimiter=limit=0.9',
  },
  ui_alarm: {
    srcs: ['sounds/plinkfx/alert/alarm-1.ogg'],
    dur: 0.64,
    af: 'highpass=f=260,lowpass=f=4800,alimiter=limit=0.9',
  },
  ui_horn: {
    srcs: ['sounds/soundkit/sfx/brass-fanfare-stinger.wav'],
    dur: 2.2,
    stereo: true,
    bitrate: '64k',
    af: 'equalizer=f=140:t=q:w=1.0:g=3.5,equalizer=f=1800:t=q:w=1.1:g=2.5,alimiter=limit=0.94',
  },

  // 动态配乐真鼓组实录采样（工业重击 + 真实军鼓响弦 + 干脆踩镲 + 史诗战鼓）
  drum_kick: {
    srcs: ['sounds/stargate-sample-pack/fugue-state-audio/drums/kicks/distkit-kick.wav'],
    dur: 0.34,
    af: 'equalizer=f=62:t=q:w=1.0:g=4.2,equalizer=f=2800:t=q:w=1.2:g=2.2,asoftclip=type=tanh:param=0.88,alimiter=limit=0.94',
  },
  drum_snare: {
    srcs: ['sounds/stargate-sample-pack/freesound/drums/snare/501249__veiler__brian-snare-loud.wav'],
    dur: 0.38,
    af: 'highpass=f=110,equalizer=f=220:t=q:w=1.1:g=2.6,equalizer=f=4200:t=q:w=1.1:g=3.0,asoftclip=type=tanh:param=0.86,alimiter=limit=0.94',
  },
  drum_hat: {
    srcs: ['sounds/stargate-sample-pack/fugue-state-audio/drums/hihats/distkit-hatclsd.wav'],
    dur: 0.14,
    af: 'highpass=f=1800,equalizer=f=8500:t=q:w=1.2:g=2.5,alimiter=limit=0.9',
  },
  drum_crash: {
    srcs: ['sounds/stargate-sample-pack/fugue-state-audio/drums/cymbals/distkit-crash.wav'],
    dur: 1.45,
    af: 'highpass=f=650,equalizer=f=6500:t=q:w=1.1:g=2.0,alimiter=limit=0.9',
  },
  drum_tom: {
    srcs: ['sounds/sfx-kit/cinematic-hits/cinematic-drum-big.wav'],
    dur: 1.15,
    af: 'equalizer=f=78:t=q:w=1.0:g=4.5,asoftclip=type=tanh:param=0.9,alimiter=limit=0.95',
  },
};

mkdirSync(OUT_DIR, { recursive: true });

// 收集全部 40 个音效所需的唯一 CC0 源文件路径，单次稀疏检出（极速且零 HTTP 429 限流）
const allSrcs = [...new Set(Object.values(RECIPES).flatMap(r => r.srcs))];
if (!existsSync(join(REPO_DIR, '.git'))) {
  execFileSync('git', ['clone', '--depth=1', '--filter=blob:none', '--no-checkout', '--sparse', REPO_URL, REPO_DIR], { stdio: 'inherit' });
}
execFileSync('git', ['-C', REPO_DIR, 'sparse-checkout', 'set', '--no-cone', ...allSrcs], { stdio: 'pipe' });
execFileSync('git', ['-C', REPO_DIR, 'checkout', 'HEAD'], { stdio: 'pipe' });

function fetchCached(relPath) {
  const dst = join(REPO_DIR, relPath);
  if (!existsSync(dst) || statSync(dst).size <= 256) {
    throw new Error(`Missing sparse-checked-out CC0 audio file: ${relPath}`);
  }
  return dst;
}

const manifest = { version: 1, license: 'CC0-1.0', source: 'Robj1925/free-sfx-library', clips: {} };
let totalBytes = 0;
let count = 0;

for (const [id, spec] of Object.entries(SFX_CLIPS)) {
  const r = RECIPES[id];
  if (!r) throw new Error(`Missing SFX recipe for ${id}`);
  const localSrcs = r.srcs.map(fetchCached);
  const outMp3 = join(OUT_DIR, `${id}.mp3`);
  const sr = 32000;
  const ch = r.stereo ? 2 : 1;
  const br = r.bitrate || '48k';
  const fadeOut = Math.min(0.18, Math.max(0.03, r.dur * 0.16));
  const fadeStart = Math.max(0.04, r.dur - fadeOut);

  const trimChain = `aresample=${sr},silenceremove=start_periods=1:start_silence=0.004:start_threshold=-42dB`;
  const postChain = `${r.af},atrim=0:${r.dur.toFixed(3)},afade=t=in:d=0.003,afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`;

  const args = ['-y', '-loglevel', 'error'];
  for (const src of localSrcs) args.push('-i', src);

  if (localSrcs.length === 1) {
    args.push('-af', `${trimChain},${postChain}`);
  } else {
    const pre = localSrcs.map((_, i) => `[${i}:a]${trimChain}[s${i}]`).join(';');
    const ins = localSrcs.map((_, i) => `[s${i}]`).join('');
    const weights = r.mixWeights || localSrcs.map(() => '1').join(' ');
    args.push('-filter_complex', `${pre};${ins}amix=inputs=${localSrcs.length}:duration=longest:normalize=0:weights='${weights}',${postChain}[out]`, '-map', '[out]');
  }

  const tmpWav = join(tmpdir(), `fw-sfx-pass1-${id}.wav`);
  args.push('-ac', String(ch), '-ar', String(sr), '-c:a', 'pcm_s16le', tmpWav);
  execFileSync(FFMPEG, args, { stdio: 'pipe' });

  // Pass 2：自动峰值检测并精准归一化到 -1.5 dB True Peak（消除素材原始电平参差，保持统一母带响度基准）
  let peakDb = -1.5;
  try {
    const det = execFileSync('sh', ['-c', `"${FFMPEG}" -i "${tmpWav}" -af volumedetect -f null - 2>&1`], { encoding: 'utf8' });
    const m = det.match(/max_volume:\s*([-\d.]+)\s*dB/);
    if (m) peakDb = parseFloat(m[1]);
  } catch { /* ignore */ }
  const boostDb = Math.max(-6, Math.min(20, -1.5 - peakDb));
  execFileSync(FFMPEG, [
    '-y', '-loglevel', 'error',
    '-i', tmpWav,
    '-af', `volume=${boostDb.toFixed(2)}dB,alimiter=limit=0.89:attack=2:release=40`,
    '-ac', String(ch), '-ar', String(sr),
    '-c:a', 'libmp3lame', '-b:a', br, '-write_xing', '0',
    outMp3,
  ], { stdio: 'pipe' });
  try { execFileSync('rm', ['-f', tmpWav]); } catch { /* ignore */ }

  const size = statSync(outMp3).size;
  totalBytes += size;
  count++;
  manifest.clips[id] = {
    cat: spec.cat,
    file: `assets/sfx/${id}.mp3`,
    bytes: size,
    dur: r.dur,
    sources: r.srcs,
  };
  console.log(`  ✔ ${id.padEnd(18)} ${(size / 1024).toFixed(1).padStart(5)} KB  (${r.dur.toFixed(2)}s)`);
}

writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`\n✔ Built ${count} CC0 mastered studio SFX clips (${(totalBytes / 1024).toFixed(1)} KB total)`);
