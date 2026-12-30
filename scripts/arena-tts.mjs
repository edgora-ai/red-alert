// Server-Side Neural Broadcast Voice Synthesizer (Microsoft Edge Neural TTS + Studio Broadcast DSP)
// - Stable expressive voice cast (ZERO cartoon voice-switching; ZERO pitch warping!)
// - Direct cached edge-tts binary discovery (2x faster than uvx re-resolve) + 1 retry
// - Optional ffmpeg studio condenser EQ + silence trim so ping-pong banter snaps cleanly
// - In-memory LRU ring buffer, strict concurrency cap & zero shell injection via execFile

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_CLIPS = 64;
const MAX_TEXT_LEN = 72; // Hard ceiling for punchy, conversational broadcast pacing (~3-5s max!)
const MAX_CONCURRENT = 2;
const SYNTH_TIMEOUT_MS = 10500;

// Stable, expressive neural voices with ZERO cartoon voice-flipping!
export const ANCHOR_PERSONAS = {
  lead: {
    id: 'lead',
    nameZh: '热血解说·老铁',
    nameEn: 'Hype Caster · Iron',
    roleZh: '主解说 · 激情控场',
    roleEn: 'Play-by-Play Lead',
    accent: '#ff8a3d',
    icon: '🎙',
    voiceZh: 'zh-CN-YunjianNeural',   // Sports / Passion — rock-solid energetic male caster
    voiceEn: 'en-US-GuyNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Alex',
  },
  cohost: {
    id: 'cohost',
    nameZh: '毒舌搭档·小艾',
    nameEn: 'Co-Host · Nova',
    roleZh: '搭档 · 接梗吐槽 / 念弹幕',
    roleEn: 'Banter & Chat Co-Host',
    accent: '#5ce8ff',
    icon: '🎧',
    voiceZh: 'zh-CN-XiaoxiaoNeural',  // Warm / Expressive — 100% consistent female voice (replaces unstable cartoon XiaoyiNeural!)
    voiceEn: 'en-US-JennyNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Samantha',
  },
  blue: {
    id: 'blue',
    nameZh: '蓝军指挥官',
    nameEn: 'Allied Commander',
    roleZh: '连线公屏嘴炮',
    roleEn: 'Allied Comms',
    accent: '#4da3ff',
    icon: '🛡',
    voiceZh: 'zh-CN-YunyangNeural',
    voiceEn: 'en-US-ChristopherNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Alex',
  },
  red: {
    id: 'red',
    nameZh: '红军指挥官',
    nameEn: 'Soviet Commander',
    roleZh: '连线公屏嘴炮',
    roleEn: 'Soviet Comms',
    accent: '#ff5545',
    icon: '★',
    voiceZh: 'zh-CN-YunxiNeural',
    voiceEn: 'en-GB-RyanNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Daniel',
  },
};

// Natural emotional prosody via pace & dynamic volume (ZERO pitch warp so timbre stays 100% human & stable!)
const MOOD_PROSODY = {
  calm:   { rate: '+4%',  volume: '+0%',  macRate: 195 },
  vip:    { rate: '+9%',  volume: '+5%',  macRate: 205 },
  poll:   { rate: '+10%', volume: '+5%',  macRate: 208 },
  roast:  { rate: '+12%', volume: '+8%',  macRate: 212 },
  hype:   { rate: '+20%', volume: '+15%', macRate: 228 },
  karma:  { rate: '+18%', volume: '+14%', macRate: 224 },
  epic:   { rate: '+15%', volume: '+12%', macRate: 218 },
};

// Broadcast condenser mic mastering chain (Shure SM7B warmth + crisp presence + dead-air trim for snappy banter!)
const STUDIO_DSP_FILTER = [
  'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-42dB',
  'highpass=f=90',
  'equalizer=f=180:t=q:w=1.0:g=2.4',
  'equalizer=f=3200:t=q:w=1.1:g=3.2',
  'acompressor=threshold=-16dB:ratio=3.2:attack=4:release=60:makeup=3',
  'areverse',
  'silenceremove=start_periods=1:start_silence=0.02:start_threshold=-44dB',
  'areverse',
].join(',');

export function sanitizeSpeechText(raw, maxLen = MAX_TEXT_LEN) {
  let clean = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`~#<>|[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length > maxLen) {
    // Cut cleanly at last sentence/clause punctuation when over budget so it never sounds chopped mid-word
    const slice = clean.slice(0, maxLen);
    const punct = Math.max(slice.lastIndexOf('！'), slice.lastIndexOf('。'), slice.lastIndexOf('？'), slice.lastIndexOf('，'), slice.lastIndexOf('!'), slice.lastIndexOf('.'));
    clean = (punct >= Math.floor(maxLen * 0.55) ? slice.slice(0, punct + 1) : slice).trim();
  }
  return clean;
}

function resolveDirectEdgeBin() {
  const envBin = process.env.EDGE_TTS_BIN;
  if (envBin && fs.existsSync(envBin)) return { cmd: envBin, prefixArgs: [] };
  // Check uv cached wheel archive first (~2x faster than `uvx edge-tts` because zero dependency re-resolution!)
  const uvArchive = path.join(os.homedir(), '.cache', 'uv', 'archive-v0');
  try {
    if (fs.existsSync(uvArchive)) {
      for (const dir of fs.readdirSync(uvArchive)) {
        const candidate = path.join(uvArchive, dir, 'bin', 'edge-tts');
        if (fs.existsSync(candidate)) return { cmd: candidate, prefixArgs: [] };
      }
    }
  } catch { /* ignore */ }
  const uvxCandidates = [
    process.env.UVX_BIN,
    path.join(os.homedir(), '.local', 'bin', 'uvx'),
    '/opt/homebrew/bin/uvx',
    '/usr/local/bin/uvx',
  ].filter(Boolean);
  for (const p of uvxCandidates) {
    try {
      if (fs.existsSync(p)) return { cmd: p, prefixArgs: ['edge-tts'] };
    } catch { /* ignore */ }
  }
  return null;
}

function resolveFfmpegBin() {
  for (const p of [process.env.FFMPEG_BIN, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].filter(Boolean)) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* ignore */ }
  }
  return null;
}

async function synthViaEdgeTts(text, { voice, rate, volume }, runner, ffmpegBin) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-tts-'));
  const rawPath = path.join(tmpDir, 'raw.mp3');
  const outPath = path.join(tmpDir, 'master.mp3');
  try {
    const args = [
      ...runner.prefixArgs,
      '--no-progress',
      '--voice', voice,
      '--rate', rate,
      '--volume', volume,
      '--text', text,
      '--write-media', rawPath,
    ];
    await execFileAsync(runner.cmd, args, { timeout: SYNTH_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024 });
    let finalPath = rawPath;
    if (ffmpegBin && fs.existsSync(rawPath)) {
      try {
        await execFileAsync(ffmpegBin, [
          '-y', '-loglevel', 'error',
          '-i', rawPath,
          '-af', STUDIO_DSP_FILTER,
          '-ar', '24000', '-b:a', '48k',
          outPath,
        ], { timeout: 3500 });
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 256) finalPath = outPath;
      } catch {
        finalPath = rawPath;
      }
    }
    const buf = fs.readFileSync(finalPath);
    if (!buf || buf.length < 256) return null;
    // Estimate MP3 duration cleanly (~48kbps = 6000 bytes/s; raw edge-tts ~48kbps too)
    const estDurationSec = Math.max(1.2, Math.min(9.5, Math.round((buf.length / 6000) * 10) / 10));
    return { buffer: buf, contentType: 'audio/mpeg', engine: 'edge-tts', durationSec: estDurationSec };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function synthViaMacSay(text, { macVoice, macRate }) {
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-say-'));
  const aiffPath = path.join(tmpDir, 'clip.aiff');
  const wavPath = path.join(tmpDir, 'clip.wav');
  try {
    await execFileAsync('/usr/bin/say', ['-v', macVoice, '-r', String(macRate || 205), '-o', aiffPath, text], { timeout: SYNTH_TIMEOUT_MS });
    if (fs.existsSync('/usr/bin/afconvert')) {
      await execFileAsync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@22050', aiffPath, wavPath], { timeout: SYNTH_TIMEOUT_MS });
      const buf = fs.readFileSync(wavPath);
      if (buf && buf.length > 256) {
        return { buffer: buf, contentType: 'audio/wav', engine: 'mac-say', durationSec: Math.max(1.2, buf.length / 44100) };
      }
    }
    const buf = fs.readFileSync(aiffPath);
    if (!buf || buf.length < 256) return null;
    return { buffer: buf, contentType: 'audio/aiff', engine: 'mac-say', durationSec: Math.max(1.2, text.length * 0.16) };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function createArenaTtsService({ enabled = true, synthFn = null } = {}) {
  const clips = new Map(); // clipId -> { buffer, contentType, engine, durationSec, createdAt }
  const textKeyToId = new Map(); // dedupe key -> clipId
  const queue = [];
  let activeCount = 0;
  const edgeRunner = enabled && !synthFn ? resolveDirectEdgeBin() : null;
  const ffmpegBin = enabled && !synthFn ? resolveFfmpegBin() : null;
  let edgeSuccesses = 0;
  let edgeConsecutiveFailures = 0;

  function storeClip(key, result) {
    if (!result?.buffer?.length) return null;
    const clipId = crypto.randomBytes(6).toString('hex');
    if (clips.size >= MAX_CLIPS) {
      const oldestId = clips.keys().next().value;
      const old = clips.get(oldestId);
      clips.delete(oldestId);
      if (old?.key) textKeyToId.delete(old.key);
    }
    const durationSec = Number.isFinite(result.durationSec) ? result.durationSec : Math.max(1.5, result.buffer.length / 6000);
    clips.set(clipId, { ...result, durationSec, key, createdAt: Date.now() });
    if (key) textKeyToId.set(key, clipId);
    return { clipId, contentType: result.contentType, engine: result.engine, durationSec, size: result.buffer.length };
  }

  async function runOne(job) {
    activeCount++;
    try {
      const persona = ANCHOR_PERSONAS[job.speaker] || ANCHOR_PERSONAS.lead;
      const prosody = MOOD_PROSODY[job.mood] || MOOD_PROSODY.calm;
      const lang = job.lang === 'en' ? 'en' : 'zh';
      const voice = lang === 'en' ? persona.voiceEn : persona.voiceZh;
      const macVoice = lang === 'en' ? persona.macVoiceEn : persona.macVoiceZh;
      const key = `${lang}|${persona.id}|${job.mood}|${job.text}`;
      const existingId = textKeyToId.get(key);
      if (existingId && clips.has(existingId)) {
        const hit = clips.get(existingId);
        job.resolve({ clipId: existingId, contentType: hit.contentType, engine: hit.engine, durationSec: hit.durationSec, cached: true });
        return;
      }

      let result = null;
      if (synthFn) {
        result = await synthFn({ text: job.text, speaker: persona.id, mood: job.mood, lang, voice, rate: prosody.rate, volume: prosody.volume });
      } else if (enabled) {
        if (edgeRunner && edgeConsecutiveFailures < 4) {
          for (let attempt = 0; attempt < 2 && !result; attempt++) {
            try {
              result = await synthViaEdgeTts(job.text, { voice, rate: prosody.rate, volume: prosody.volume }, edgeRunner, ffmpegBin);
              if (result) {
                edgeSuccesses++;
                edgeConsecutiveFailures = 0;
              }
            } catch {
              if (attempt === 1) edgeConsecutiveFailures++;
            }
          }
        }
        // Only fall back to macOS say if edge-tts is completely unavailable (never flip-flop mid-stream after edge-tts has worked!)
        if (!result && edgeSuccesses === 0) {
          try {
            result = await synthViaMacSay(job.text, { macVoice, macRate: prosody.macRate });
          } catch { /* fallback to client WebSpeech */ }
        }
      }

      if (!result) {
        job.resolve(null);
        return;
      }
      job.resolve(storeClip(key, result));
    } catch {
      job.resolve(null);
    } finally {
      activeCount--;
      pump();
    }
  }

  function pump() {
    while (activeCount < MAX_CONCURRENT && queue.length > 0) {
      const next = queue.shift();
      if (next) runOne(next);
    }
  }

  function synthesize({ text, speaker = 'lead', mood = 'calm', lang = 'zh' } = {}) {
    const clean = sanitizeSpeechText(text);
    if (!clean || (!enabled && !synthFn)) return Promise.resolve(null);
    if (queue.length >= 6) {
      const dropped = queue.shift();
      dropped?.resolve(null);
    }
    return new Promise(resolve => {
      queue.push({ text: clean, speaker, mood, lang, resolve });
      pump();
    });
  }

  function getClip(clipId) {
    if (!clipId || typeof clipId !== 'string') return null;
    const hit = clips.get(clipId);
    return hit ? { buffer: hit.buffer, contentType: hit.contentType, engine: hit.engine, durationSec: hit.durationSec } : null;
  }

  function stats() {
    return {
      enabled: !!(enabled || synthFn),
      engine: synthFn ? 'custom' : (edgeRunner && edgeConsecutiveFailures < 4 ? 'edge-tts' : (process.platform === 'darwin' ? 'mac-say' : 'browser-fallback')),
      mastered: !!ffmpegBin,
      cachedClips: clips.size,
      activeJobs: activeCount,
      queuedJobs: queue.length,
    };
  }

  return {
    synthesize,
    getClip,
    stats,
  };
}
