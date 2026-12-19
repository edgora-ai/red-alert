// 商业级双语军用语音离线生成与母带处理脚本（macOS say + Homebrew ffmpeg）
// 运行：node scripts/gen-vo.mjs
// 输出：assets/vo/{zh,en}/<id>.mp3（单声道 22050Hz 32kbps，总体积约 420-560 KB）及 assets/vo/manifest.json

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { VOICE_CLIPS, VOICE_LANGS } from '../src/voiceCatalog.js';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_ROOT = join(ROOT, 'assets', 'vo');
const FFMPEG = '/opt/homebrew/bin/ffmpeg';
const SAY = '/usr/bin/say';

const VOICE_CAST = {
  zh: {
    eva: { voice: 'Tingting', rate: 208 },
    radio_a: { voice: 'Eddy (中文（中国大陆）)', rate: 214 },
    radio_b: { voice: 'Reed (中文（中国大陆）)', rate: 204 },
    heavy: { voice: 'Rocko (中文（中国大陆）)', rate: 186 },
  },
  en: {
    eva: { voice: 'Samantha', rate: 196 },
    radio_a: { voice: 'Eddy (英语（美国）)', rate: 204 },
    radio_b: { voice: 'Daniel', rate: 194 },
    heavy: { voice: 'Rocko (英语（美国）)', rate: 178 },
  },
};

// 三套专业军工 DSP 母带链（去首尾静音 → 频段塑形/染色 → 空间反射 → 广播级压限与动态响度规范 → 首尾微淡入淡出防爆音）
// 注：短语音（<3s）不适合 EBU R128 单遍 loudnorm，改用 acompressor + dynaudnorm 保证稳定饱满的 -14 dB RMS / -1 dB 峰值；
//     结尾淡出通过 areverse + afade=in + areverse 实现，避免无 st 参数导致从 0s 静音。
const DSP_CHAINS = {
  eva: [
    'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB',
    'highpass=f=210',
    'lowpass=f=6200',
    'equalizer=f=2850:t=q:w=1.3:g=3.6',
    'equalizer=f=320:t=q:w=1.1:g=-1.8',
    'aecho=0.85:0.86:14|28:0.16|0.08',
    'acompressor=threshold=-18dB:ratio=4:attack=3:release=55:makeup=4',
    'dynaudnorm=f=140:g=9:p=0.86:m=10',
    'afade=t=in:d=0.008',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.03:start_threshold=-46dB',
    'afade=t=in:d=0.018',
    'areverse',
  ].join(','),
  radio_a: [
    'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB',
    'highpass=f=380',
    'lowpass=f=3300',
    'equalizer=f=1680:t=q:w=1.05:g=5.0',
    'equalizer=f=850:t=q:w=1.2:g=2.2',
    'asoftclip=type=tanh:param=0.82',
    'aecho=0.86:0.80:11:0.12',
    'acompressor=threshold=-18dB:ratio=5:attack=2:release=45:makeup=5',
    'dynaudnorm=f=120:g=9:p=0.88:m=12',
    'afade=t=in:d=0.006',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.03:start_threshold=-46dB',
    'afade=t=in:d=0.016',
    'areverse',
  ].join(','),
  radio_b: [
    'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB',
    'highpass=f=330',
    'lowpass=f=3100',
    'equalizer=f=1480:t=q:w=1.1:g=4.6',
    'equalizer=f=540:t=q:w=1.1:g=2.4',
    'asoftclip=type=tanh:param=0.85',
    'aecho=0.85:0.78:13:0.14',
    'acompressor=threshold=-18dB:ratio=5:attack=2:release=48:makeup=5',
    'dynaudnorm=f=120:g=9:p=0.88:m=12',
    'afade=t=in:d=0.006',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.03:start_threshold=-46dB',
    'afade=t=in:d=0.016',
    'areverse',
  ].join(','),
  heavy: [
    'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB',
    'aresample=22050',
    'asetrate=22050*0.90',
    'aresample=22050',
    'atempo=1.08',
    'highpass=f=150',
    'lowpass=f=2950',
    'equalizer=f=220:t=q:w=1.1:g=4.6',
    'equalizer=f=1380:t=q:w=1.1:g=3.6',
    'asoftclip=type=tanh:param=0.90',
    'aecho=0.82:0.82:19|38:0.18|0.09',
    'acompressor=threshold=-18dB:ratio=4.8:attack=2.5:release=55:makeup=5',
    'dynaudnorm=f=120:g=9:p=0.90:m=12',
    'afade=t=in:d=0.008',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.03:start_threshold=-46dB',
    'afade=t=in:d=0.018',
    'areverse',
  ].join(','),
};

const tmp = mkdtempSync(join(tmpdir(), 'fw-vo-'));
const manifest = { version: 1, codec: 'mp3', sampleRate: 22050, bitrateKbps: 32, langs: VOICE_LANGS, clips: {} };
let totalBytes = 0;
let totalFiles = 0;

try {
  for (const lang of VOICE_LANGS) {
    const dir = join(OUT_ROOT, lang);
    mkdirSync(dir, { recursive: true });
    for (const [id, spec] of Object.entries(VOICE_CLIPS)) {
      const cast = VOICE_CAST[lang][spec.profile];
      const text = spec[lang];
      const rawAiff = join(tmp, `${lang}_${id}.aiff`);
      const outMp3 = join(dir, `${id}.mp3`);

      execFileSync(SAY, ['-v', cast.voice, '-r', String(cast.rate), '-o', rawAiff, text], { stdio: 'pipe' });
      execFileSync(FFMPEG, [
        '-y', '-loglevel', 'error',
        '-i', rawAiff,
        '-af', DSP_CHAINS[spec.profile],
        '-ac', '1',
        '-ar', '22050',
        '-c:a', 'libmp3lame',
        '-b:a', '32k',
        '-write_xing', '0',
        outMp3,
      ], { stdio: 'pipe' });

      const size = statSync(outMp3).size;
      totalBytes += size;
      totalFiles++;
      manifest.clips[id] ??= { profile: spec.profile, radio: spec.radio, files: {} };
      manifest.clips[id].files[lang] = `assets/vo/${lang}/${id}.mp3`;
    }
  }
  writeFileSync(join(OUT_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`✔ Generated ${totalFiles} studio voiceover clips (${(totalBytes / 1024).toFixed(1)} KB total)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
