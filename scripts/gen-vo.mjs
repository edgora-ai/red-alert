// V54 商业级神经拟人双语军事语音离线生成与母带处理脚本（Microsoft Edge Neural TTS via uvx + Homebrew ffmpeg）
// 运行：node scripts/gen-vo.mjs
// 输出：assets/vo/{zh,en}/<id>.mp3（22050Hz 单声道 32kbps，高拟真真人声线 + 军用全息/步话机/重甲座舱三套 DSP 母带链）

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { VOICE_CLIPS, VOICE_LANGS } from '../src/audio/voiceCatalog.js';

const execFileAsync = promisify(execFile);

const ROOT = resolve(import.meta.dirname, '..');
const OUT_ROOT = join(ROOT, 'assets', 'vo');
const FFMPEG = process.env.FFMPEG_BIN || (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const LOCAL_UVX = join(homedir(), '.local', 'bin', 'uvx');
const UVX = process.env.UVX_BIN || (existsSync(LOCAL_UVX) ? LOCAL_UVX : 'uvx');

// 真正人类戏剧表现力的神经声优阵容（彻底告别机械电子机器人腔！）
const VOICE_CAST = {
  zh: {
    eva:     { voice: 'zh-CN-XiaoyiNeural',  rate: '+6%', pitch: '+1Hz' },  // 冷静清晰的全息 EVA 战术中枢
    radio_a: { voice: 'zh-CN-YunxiNeural',   rate: '+8%', pitch: '+0Hz' },  // 热血利落的前线步兵/飞行员/地勤
    radio_b: { voice: 'zh-CN-YunyangNeural', rate: '+5%', pitch: '-2Hz' },  // 沉稳干练的装甲/光棱/工程军官
    heavy:   { voice: 'zh-CN-YunjianNeural', rate: '+2%', pitch: '-8Hz' },  // 低沉浑厚的重甲泰坦/天启/基洛夫旗舰声线
  },
  en: {
    eva:     { voice: 'en-US-JennyNeural',       rate: '+5%', pitch: '+0Hz' },
    radio_a: { voice: 'en-US-GuyNeural',         rate: '+6%', pitch: '+0Hz' },
    radio_b: { voice: 'en-GB-RyanNeural',        rate: '+4%', pitch: '-2Hz' },
    heavy:   { voice: 'en-US-ChristopherNeural', rate: '-2%', pitch: '-10Hz' },
  },
};

// 三套电影级军工 DSP 母带链（保持真人声音温度与咬字清晰，绝不过度失真！）
const DSP_CHAINS = {
  eva: [
    'silenceremove=start_periods=1:start_silence=0.015:start_threshold=-44dB',
    'highpass=f=150',
    'lowpass=f=7800',
    'equalizer=f=3100:t=q:w=1.2:g=2.8',
    'equalizer=f=280:t=q:w=1.1:g=-1.2',
    'aecho=0.88:0.86:12|24:0.10|0.05',
    'acompressor=threshold=-18dB:ratio=3.5:attack=3:release=60:makeup=3.5',
    'dynaudnorm=f=150:g=9:p=0.88:m=9',
    'afade=t=in:d=0.006',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.025:start_threshold=-46dB',
    'afade=t=in:d=0.015',
    'areverse',
  ].join(','),
  radio_a: [
    'silenceremove=start_periods=1:start_silence=0.015:start_threshold=-44dB',
    'highpass=f=280',
    'lowpass=f=4200',
    'equalizer=f=1850:t=q:w=1.05:g=3.6',
    'equalizer=f=540:t=q:w=1.1:g=2.0',
    'asoftclip=type=tanh:param=0.68',
    'aecho=0.88:0.82:10:0.09',
    'acompressor=threshold=-18dB:ratio=4.2:attack=2:release=48:makeup=4.2',
    'dynaudnorm=f=130:g=9:p=0.88:m=10',
    'afade=t=in:d=0.005',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.025:start_threshold=-46dB',
    'afade=t=in:d=0.014',
    'areverse',
  ].join(','),
  radio_b: [
    'silenceremove=start_periods=1:start_silence=0.015:start_threshold=-44dB',
    'highpass=f=240',
    'lowpass=f=4000',
    'equalizer=f=1600:t=q:w=1.1:g=3.4',
    'equalizer=f=440:t=q:w=1.1:g=2.4',
    'asoftclip=type=tanh:param=0.72',
    'aecho=0.87:0.80:12:0.10',
    'acompressor=threshold=-18dB:ratio=4.2:attack=2:release=50:makeup=4.2',
    'dynaudnorm=f=130:g=9:p=0.88:m=10',
    'afade=t=in:d=0.005',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.025:start_threshold=-46dB',
    'afade=t=in:d=0.014',
    'areverse',
  ].join(','),
  heavy: [
    'silenceremove=start_periods=1:start_silence=0.015:start_threshold=-44dB',
    'highpass=f=95',
    'lowpass=f=3800',
    'equalizer=f=175:t=q:w=1.0:g=4.6',
    'equalizer=f=1520:t=q:w=1.1:g=3.2',
    'asoftclip=type=tanh:param=0.78',
    'aecho=0.84:0.82:16|32:0.13|0.06',
    'acompressor=threshold=-18dB:ratio=4.5:attack=2.5:release=55:makeup=4.5',
    'dynaudnorm=f=130:g=9:p=0.90:m=10',
    'afade=t=in:d=0.006',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.025:start_threshold=-46dB',
    'afade=t=in:d=0.016',
    'areverse',
  ].join(','),
};

const tmp = mkdtempSync(join(tmpdir(), 'fw-vo-neural-'));
const manifest = { version: 2, engine: 'edge-neural-tts', codec: 'mp3', sampleRate: 22050, bitrateKbps: 32, langs: VOICE_LANGS, clips: {} };
const jobs = [];

for (const lang of VOICE_LANGS) {
  const dir = join(OUT_ROOT, lang);
  mkdirSync(dir, { recursive: true });
  for (const [id, spec] of Object.entries(VOICE_CLIPS)) {
    jobs.push({ lang, id, spec, outMp3: join(dir, `${id}.mp3`) });
  }
}

async function runJob({ lang, id, spec, outMp3 }) {
  const cast = VOICE_CAST[lang][spec.profile];
  const rawMp3 = join(tmp, `${lang}_${id}_raw.mp3`);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await execFileAsync(UVX, [
        'edge-tts',
        '--voice', cast.voice,
        `--rate=${cast.rate}`,
        `--pitch=${cast.pitch}`,
        '--text', spec[lang],
        '--write-media', rawMp3,
      ], { timeout: 30000 });
      break;
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  await execFileAsync(FFMPEG, [
    '-y', '-loglevel', 'error',
    '-i', rawMp3,
    '-af', DSP_CHAINS[spec.profile],
    '-ac', '1',
    '-ar', '22050',
    '-c:a', 'libmp3lame',
    '-b:a', '32k',
    '-write_xing', '0',
    outMp3,
  ]);
  const size = statSync(outMp3).size;
  return { lang, id, spec, size };
}

try {
  const CONCURRENCY = 6;
  let idx = 0;
  let totalBytes = 0;
  let totalFiles = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (idx < jobs.length) {
      const job = jobs[idx++];
      const res = await runJob(job);
      totalBytes += res.size;
      totalFiles++;
      manifest.clips[res.id] ??= { profile: res.spec.profile, radio: res.spec.radio, files: {} };
      manifest.clips[res.id].files[res.lang] = `assets/vo/${res.lang}/${res.id}.mp3`;
      if (totalFiles % 10 === 0 || totalFiles === jobs.length) {
        console.log(`  [${totalFiles}/${jobs.length}] ${(totalBytes / 1024).toFixed(1)} KB`);
      }
    }
  });
  await Promise.all(workers);
  // 按 VOICE_CLIPS 原始键序写入稳定 manifest
  const ordered = {};
  for (const id of Object.keys(VOICE_CLIPS)) ordered[id] = manifest.clips[id];
  manifest.clips = ordered;
  writeFileSync(join(OUT_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`✔ Generated ${totalFiles} Neural studio voiceover clips (${(totalBytes / 1024).toFixed(1)} KB total)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
