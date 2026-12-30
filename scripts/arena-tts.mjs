// Server-Side Neural Broadcast Voice Synthesizer (Microsoft Edge Neural TTS via uvx -> macOS `say` fallback)
// Generates crisp studio-grade human caster MP3 clips in an in-memory LRU ring buffer (zero disk clutter,
// zero shell injection via execFile, strict concurrency & timeout caps, deterministic test-mode bypass).

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_CLIPS = 48;
const MAX_TEXT_LEN = 160;
const MAX_CONCURRENT = 2;
const SYNTH_TIMEOUT_MS = 7500;

export const ANCHOR_PERSONAS = {
  lead: {
    id: 'lead',
    nameZh: '热血解说·老铁',
    nameEn: 'Hype Caster · Iron',
    roleZh: '主解说 · 控场团战',
    roleEn: 'Play-by-Play Lead',
    accent: '#ff8a3d',
    icon: '🎙',
    voiceZh: 'zh-CN-YunjianNeural',
    voiceEn: 'en-US-GuyNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Alex',
  },
  cohost: {
    id: 'cohost',
    nameZh: '毒舌搭档·小艾',
    nameEn: 'Co-Host · Nova',
    roleZh: '副解说 · 弹幕互动 / 犀利吐槽',
    roleEn: 'Analyst & Chat Host',
    accent: '#5ce8ff',
    icon: '🎧',
    voiceZh: 'zh-CN-XiaoyiNeural',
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

const MOOD_PROSODY = {
  calm:   { rate: '+6%',  pitch: '+0Hz', macRate: 195 },
  vip:    { rate: '+9%',  pitch: '+2Hz', macRate: 205 },
  poll:   { rate: '+9%',  pitch: '+1Hz', macRate: 205 },
  roast:  { rate: '+11%', pitch: '+2Hz', macRate: 210 },
  hype:   { rate: '+15%', pitch: '+3Hz', macRate: 225 },
  karma:  { rate: '+14%', pitch: '+4Hz', macRate: 220 },
  epic:   { rate: '+12%', pitch: '+2Hz', macRate: 215 },
};

export function sanitizeSpeechText(raw) {
  return String(raw || '')
    // Remove emojis, box symbols, control characters & markdown decorators that trip up TTS prosody
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`~#<>|[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_LEN);
}

function resolveUvxBin() {
  const candidates = [
    process.env.UVX_BIN,
    path.join(os.homedir(), '.local', 'bin', 'uvx'),
    '/opt/homebrew/bin/uvx',
    '/usr/local/bin/uvx',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* ignore */ }
  }
  return null;
}

async function synthViaEdgeTts(text, { voice, rate, pitch }, uvxBin) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-tts-'));
  const outPath = path.join(tmpDir, 'clip.mp3');
  try {
    await execFileAsync(uvxBin, [
      'edge-tts',
      '--voice', voice,
      '--rate', rate,
      '--pitch', pitch,
      '--text', text,
      '--write-media', outPath,
    ], { timeout: SYNTH_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024 });
    const buf = fs.readFileSync(outPath);
    if (!buf || buf.length < 256) return null;
    return { buffer: buf, contentType: 'audio/mpeg', engine: 'edge-tts' };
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
    await execFileAsync('/usr/bin/say', ['-v', macVoice, '-r', String(macRate || 200), '-o', aiffPath, text], { timeout: SYNTH_TIMEOUT_MS });
    if (fs.existsSync('/usr/bin/afconvert')) {
      await execFileAsync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@22050', aiffPath, wavPath], { timeout: SYNTH_TIMEOUT_MS });
      const buf = fs.readFileSync(wavPath);
      if (buf && buf.length > 256) return { buffer: buf, contentType: 'audio/wav', engine: 'mac-say' };
    }
    const buf = fs.readFileSync(aiffPath);
    if (!buf || buf.length < 256) return null;
    return { buffer: buf, contentType: 'audio/aiff', engine: 'mac-say' };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function createArenaTtsService({ enabled = true, synthFn = null } = {}) {
  const clips = new Map(); // clipId -> { buffer, contentType, engine, createdAt }
  const textKeyToId = new Map(); // dedupe key -> clipId
  const queue = [];
  let activeCount = 0;
  const uvxBin = enabled && !synthFn ? resolveUvxBin() : null;
  let edgeFailures = 0;

  function storeClip(key, result) {
    if (!result?.buffer?.length) return null;
    const clipId = crypto.randomBytes(6).toString('hex');
    if (clips.size >= MAX_CLIPS) {
      const oldestId = clips.keys().next().value;
      const old = clips.get(oldestId);
      clips.delete(oldestId);
      if (old?.key) textKeyToId.delete(old.key);
    }
    clips.set(clipId, { ...result, key, createdAt: Date.now() });
    if (key) textKeyToId.set(key, clipId);
    return { clipId, contentType: result.contentType, engine: result.engine, size: result.buffer.length };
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
        job.resolve({ clipId: existingId, contentType: hit.contentType, engine: hit.engine, cached: true });
        return;
      }

      let result = null;
      if (synthFn) {
        result = await synthFn({ text: job.text, speaker: persona.id, mood: job.mood, lang, voice, rate: prosody.rate, pitch: prosody.pitch });
      } else if (enabled) {
        if (uvxBin && edgeFailures < 3) {
          try {
            result = await synthViaEdgeTts(job.text, { voice, rate: prosody.rate, pitch: prosody.pitch }, uvxBin);
            if (result) edgeFailures = 0;
          } catch {
            edgeFailures++;
          }
        }
        if (!result) {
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
    // Drop oldest queued item if burst backlog builds up so live commentary stays fresh!
    if (queue.length >= 4) {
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
    return hit ? { buffer: hit.buffer, contentType: hit.contentType, engine: hit.engine } : null;
  }

  function stats() {
    return {
      enabled: !!(enabled || synthFn),
      engine: synthFn ? 'custom' : (uvxBin && edgeFailures < 3 ? 'edge-tts' : (process.platform === 'darwin' ? 'mac-say' : 'browser-fallback')),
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
