// Server-Side Multi-Backend Neural Broadcast Voice Synthesizer
// Priority Cascade:
//   1) Fun-CosyVoice3-0.5B GPU HTTP Server (e.g. COSYVOICE_URL=http://127.0.0.1:50000) — real human breathing, [laughter], emotion instruct!
//   2) Microsoft Edge Neural TTS (direct cached edge-tts binary)
//   3) macOS `say` + `afconvert` -> browser WebSpeech fallback
// In-memory LRU ring buffer, strict concurrency cap & zero shell injection via execFile.

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_CLIPS = 72;
const MAX_TEXT_LEN = 64;
const MAX_CONCURRENT = 2;
const SYNTH_TIMEOUT_MS = 6500;
const COSYVOICE_TIMEOUT_MS = 3800;
export const TOTAL_SYNTH_BUDGET_MS = 9500;
const DEFAULT_COSYVOICE_URL = '';
const SAFE_TTS_AUDIO_MIME_RE = /^audio\/(wav|x-wav|wave|mpeg|mp3|ogg|webm|flac|aiff)$/i;

// Direct TCP HTTP/HTTPS helper immune to HTTP_PROXY/ALL_PROXY env vars for local/LAN GPU servers (e.g. 127.0.0.1:50000)
function directHttpRequest(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 5000, maxBytes = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      reject(new Error(`Unsupported protocol: ${parsed.protocol}`));
      return;
    }
    const mod = parsed.protocol === 'https:' ? https : http;
    const payload = body == null ? null : (Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8'));
    const reqHeaders = { ...headers };
    if (payload && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
      reqHeaders['Content-Length'] = String(payload.length);
    }
    let settled = false;
    let deadlineTimer = null;
    const settle = (err, val) => {
      if (settled) return;
      settled = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      if (err) reject(err);
      else resolve(val);
    };
    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      res => {
        const chunks = [];
        let totalBytes = 0;
        res.on('data', chunk => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            req.destroy(new Error(`HTTP response exceeded ${maxBytes} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', err => settle(err));
        res.on('end', () => {
          settle(null, {
            status: res.statusCode || 0,
            ok: (res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300,
            headers: res.headers || {},
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    deadlineTimer = setTimeout(() => {
      req.destroy(new Error(`HTTP deadline exceeded (${timeoutMs}ms)`));
    }, Math.max(500, timeoutMs + 250));
    deadlineTimer.unref?.();
    req.on('timeout', () => {
      req.destroy(new Error(`HTTP timeout after ${timeoutMs}ms`));
    });
    req.on('error', err => settle(err));
    if (payload) req.write(payload);
    req.end();
  });
}

export const ANCHOR_PERSONAS = {
  lead: {
    id: 'lead',
    nameZh: '老孙',
    nameEn: 'Sun (Tactics)',
    roleZh: '战术毒奶 · 老牌解说',
    roleEn: 'Veteran Tactician',
    accent: '#ff8a3d',
    icon: '🎙',
    voiceZh: 'zh-CN-YunjianNeural',
    voiceEn: 'en-US-GuyNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Alex',
  },
  cohost: {
    id: 'cohost',
    nameZh: '阿岚',
    nameEn: 'Lan (Analyst)',
    roleZh: '数据拆台 · 犀利搭档',
    roleEn: 'Sharp Analyst',
    accent: '#5ce8ff',
    icon: '🎧',
    voiceZh: 'zh-CN-XiaoxiaoNeural',
    voiceEn: 'en-US-JennyNeural',
    macVoiceZh: 'Tingting',
    macVoiceEn: 'Samantha',
  },
  blue: {
    id: 'blue',
    nameZh: '蓝军指挥官',
    nameEn: 'Allied Commander',
    roleZh: '战场连线',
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
    roleZh: '战场连线',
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
  calm:   { rate: '+12%', volume: '+0%',  macRate: 215 },
  vip:    { rate: '+14%', volume: '+4%',  macRate: 220 },
  poll:   { rate: '+15%', volume: '+4%',  macRate: 220 },
  roast:  { rate: '+16%', volume: '+6%',  macRate: 225 },
  hype:   { rate: '+24%', volume: '+14%', macRate: 242 },
  karma:  { rate: '+21%', volume: '+12%', macRate: 236 },
  epic:   { rate: '+19%', volume: '+12%', macRate: 232 },
};

const COSY_TAGS_RE = /\[(laughter|breath)\]/gi;

export function stripCosyVoiceTags(raw) {
  return String(raw || '').replace(COSY_TAGS_RE, '').replace(/\s+/g, ' ').trim();
}

export function sanitizeSpeechText(raw, maxLen = MAX_TEXT_LEN, { preserveCosyTags = false } = {}) {
  let str = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');

  if (preserveCosyTags) {
    // Temporarily protect CosyVoice3 native [laughter]/[breath] vocal tags while cleaning stray brackets
    str = str
      .replace(/\[laughter\]/gi, '\uE001')
      .replace(/\[breath\]/gi, '\uE002')
      .replace(/[*_`~#<>|[\]]+/g, ' ')
      .replace(/\uE001/g, '[laughter]')
      .replace(/\uE002/g, '[breath]');
  } else {
    str = str
      .replace(COSY_TAGS_RE, ' ')
      .replace(/[*_`~#<>|[\]]+/g, ' ');
  }

  let clean = str.replace(/\s+/g, ' ').trim();
  const visibleLen = stripCosyVoiceTags(clean).length;
  if (visibleLen > maxLen) {
    if (preserveCosyTags) {
      // Truncate cleanly on visible characters while preserving earlier [laughter]/[breath] vocal tags intact
      const tokens = clean.split(/(\[(?:laughter|breath)\])/gi);
      let out = '';
      let visCount = 0;
      for (const tok of tokens) {
        if (!tok) continue;
        if (/^\[(?:laughter|breath)\]$/i.test(tok)) {
          if (visCount < maxLen) out += tok;
          continue;
        }
        const rem = maxLen - visCount;
        if (rem <= 0) break;
        if (tok.length <= rem) {
          out += tok;
          visCount += tok.length;
        } else {
          const piece = tok.slice(0, rem);
          const punct = Math.max(piece.lastIndexOf('！'), piece.lastIndexOf('。'), piece.lastIndexOf('？'), piece.lastIndexOf('，'), piece.lastIndexOf('!'), piece.lastIndexOf('.'));
          out += (punct >= Math.floor(rem * 0.45) ? piece.slice(0, punct + 1) : piece);
          visCount = maxLen;
          break;
        }
      }
      clean = out.replace(/(?:\[(?:laughter|breath)\]\s*)+$/gi, '').trim();
    } else {
      const slice = clean.slice(0, maxLen);
      const punct = Math.max(slice.lastIndexOf('！'), slice.lastIndexOf('。'), slice.lastIndexOf('？'), slice.lastIndexOf('，'), slice.lastIndexOf('!'), slice.lastIndexOf('.'));
      clean = (punct >= Math.floor(maxLen * 0.55) ? slice.slice(0, punct + 1) : slice).trim();
    }
  }
  return clean;
}

function resolveDirectEdgeBin() {
  const envBin = process.env.EDGE_TTS_BIN;
  if (envBin && fs.existsSync(envBin)) return { cmd: envBin, prefixArgs: [] };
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

async function synthViaCosyVoice(text, { speaker, mood, lang, instruct }, baseUrl, timeoutMs = COSYVOICE_TIMEOUT_MS) {
  const res = await directHttpRequest(`${baseUrl.replace(/\/$/, '')}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, speaker, mood, lang, ...(instruct ? { instruct } : {}) }),
    timeoutMs: Math.max(400, Math.min(COSYVOICE_TIMEOUT_MS, timeoutMs)),
    maxBytes: 2 * 1024 * 1024,
  });
  if (!res.ok) return null;
  const buf = res.body;
  if (!buf || buf.length < 512) return null;
  const rawMime = String(res.headers['content-type'] || 'audio/wav').split(';')[0].trim().toLowerCase();
  if (!SAFE_TTS_AUDIO_MIME_RE.test(rawMime)) return null;
  const contentType = rawMime;
  const hdrDur = Number(res.headers['x-duration-sec']);
  const durationSec = Number.isFinite(hdrDur) && hdrDur > 0.2 ? hdrDur : Math.max(1.2, buf.length / 48000);
  return { buffer: buf, contentType, engine: 'cosyvoice3', durationSec };
}

async function synthViaEdgeTts(text, { voice, rate, volume }, runner, timeoutMs = SYNTH_TIMEOUT_MS) {
  const cleanText = stripCosyVoiceTags(text);
  if (!cleanText) return null;
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ra-tts-'));
  const rawPath = path.join(tmpDir, 'clip.mp3');
  try {
    const args = [
      ...runner.prefixArgs,
      '--no-progress',
      '--voice', voice,
      '--rate', rate,
      '--volume', volume,
      `--text=${cleanText}`,
      '--write-media', rawPath,
    ];
    await execFileAsync(runner.cmd, args, { timeout: Math.max(500, Math.min(SYNTH_TIMEOUT_MS, timeoutMs)), maxBuffer: 2 * 1024 * 1024 });
    const buf = await fs.promises.readFile(rawPath);
    if (!buf || buf.length < 256) return null;
    const estDurationSec = Math.max(1.1, Math.min(8.5, Math.round((buf.length / 6000) * 10) / 10));
    return { buffer: buf, contentType: 'audio/mpeg', engine: 'edge-tts', durationSec: estDurationSec };
  } finally {
    try { await fs.promises.rm(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function synthViaMacSay(text, { macVoice, macRate }, timeoutMs = SYNTH_TIMEOUT_MS) {
  const cleanText = stripCosyVoiceTags(text);
  if (!cleanText || process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) return null;
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ra-say-'));
  const aiffPath = path.join(tmpDir, 'clip.aiff');
  const wavPath = path.join(tmpDir, 'clip.wav');
  const stepMs = Math.max(500, Math.min(SYNTH_TIMEOUT_MS, Math.floor(timeoutMs * 0.5)));
  try {
    await execFileAsync('/usr/bin/say', ['-v', macVoice, '-r', String(macRate || 220), '-o', aiffPath, '--', cleanText], { timeout: stepMs });
    if (fs.existsSync('/usr/bin/afconvert')) {
      await execFileAsync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@22050', aiffPath, wavPath], { timeout: stepMs });
      const buf = await fs.promises.readFile(wavPath);
      if (buf && buf.length > 256) {
        return { buffer: buf, contentType: 'audio/wav', engine: 'mac-say', durationSec: Math.max(1.1, buf.length / 44100) };
      }
    }
    const buf = await fs.promises.readFile(aiffPath);
    if (!buf || buf.length < 256) return null;
    return { buffer: buf, contentType: 'audio/aiff', engine: 'mac-say', durationSec: Math.max(1.1, cleanText.length * 0.14) };
  } finally {
    try { await fs.promises.rm(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function createArenaTtsService({
  enabled = true,
  synthFn = null,
  cosyVoiceUrl = process.env.COSYVOICE_URL !== undefined ? process.env.COSYVOICE_URL : DEFAULT_COSYVOICE_URL,
  budgetMs = TOTAL_SYNTH_BUDGET_MS,
} = {}) {
  const totalBudgetMs = Math.max(1200, Number(budgetMs) || TOTAL_SYNTH_BUDGET_MS);
  const clips = new Map();
  const textKeyToId = new Map();
  const queue = [];
  let activeCount = 0;
  const edgeRunner = enabled && !synthFn ? resolveDirectEdgeBin() : null;
  const cosyUrl = enabled && !synthFn && cosyVoiceUrl && cosyVoiceUrl !== 'off' && cosyVoiceUrl !== 'false'
    ? String(cosyVoiceUrl).trim().replace(/\/$/, '')
    : null;
  let cosyReady = false;
  let cosyProbedAt = 0;
  let cosyFailures = 0;
  let inFlightProbe = null;
  let edgeConsecutiveFailures = 0;
  let edgeFailedAt = 0;

  async function ensureCosyReady() {
    if (!cosyUrl) return false;
    const now = Date.now();
    if (cosyReady && cosyFailures < 2) return true;
    if (inFlightProbe) return inFlightProbe;
    // Re-probe at most every 25s if offline so LAN requests never stall when .12 is off!
    if (now - cosyProbedAt < 25000) return false;
    cosyProbedAt = now;
    inFlightProbe = (async () => {
      try {
        const r = await directHttpRequest(`${cosyUrl}/health`, { timeoutMs: 1400, maxBytes: 64 * 1024 });
        if (r.ok) {
          const j = JSON.parse(r.body.toString('utf8'));
          if (j?.ok) {
            cosyReady = true;
            cosyFailures = 0;
            return true;
          }
        }
      } catch { /* unreachable — silently fall through to edge-tts */ }
      cosyReady = false;
      return false;
    })().finally(() => {
      inFlightProbe = null;
    });
    return inFlightProbe;
  }

  // Non-blocking startup probe so `/api/arena/health` reports `cosyvoice3` immediately when .12 is online!
  if (cosyUrl) ensureCosyReady().catch(() => {});

  function storeClip(key, result) {
    if (!result?.buffer?.length) return null;
    const clipId = crypto.randomBytes(6).toString('hex');
    if (clips.size >= MAX_CLIPS) {
      const oldestId = clips.keys().next().value;
      const old = clips.get(oldestId);
      clips.delete(oldestId);
      if (old?.key && textKeyToId.get(old.key) === oldestId) textKeyToId.delete(old.key);
    }
    const durationSec = Number.isFinite(result.durationSec) ? result.durationSec : Math.max(1.4, result.buffer.length / 6000);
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
      const key = `${lang}|${persona.id}|${job.mood}|${job.instruct || ''}|${job.text}`;
      const existingId = textKeyToId.get(key);
      if (existingId && clips.has(existingId)) {
        const hit = clips.get(existingId);
        // True LRU refresh on cache hit
        clips.delete(existingId);
        clips.set(existingId, hit);
        job.resolve({ clipId: existingId, contentType: hit.contentType, engine: hit.engine, durationSec: hit.durationSec, cached: true });
        return;
      }

      let result = null;
      const deadline = Date.now() + totalBudgetMs;
      const remainingMs = () => deadline - Date.now();
      if (synthFn) {
        result = await Promise.race([
          Promise.resolve(synthFn({ text: job.text, speaker: persona.id, mood: job.mood, lang, instruct: job.instruct || null, voice, rate: prosody.rate, volume: prosody.volume, remainingMs })),
          new Promise(resolve => {
            const t = setTimeout(() => resolve(null), totalBudgetMs);
            t.unref?.();
          }),
        ]);
      } else if (enabled) {
        // 1) Primary: Fun-CosyVoice3-0.5B GPU Server when COSYVOICE_URL is configured
        if (cosyUrl && remainingMs() >= 800 && await ensureCosyReady()) {
          try {
            result = await synthViaCosyVoice(job.text, { speaker: persona.id, mood: job.mood, lang, instruct: job.instruct || null }, cosyUrl, remainingMs());
            if (result) {
              cosyFailures = 0;
            } else {
              cosyFailures++;
              if (cosyFailures >= 2) {
                cosyReady = false;
                cosyProbedAt = Date.now();
              }
            }
          } catch {
            cosyFailures++;
            cosyReady = false;
            cosyProbedAt = Date.now();
          }
        }
        // 2) Secondary: Edge Neural TTS — automatic failover bounded by totalBudgetMs (<12s expiry window)
        const edgeCooldownDone = edgeConsecutiveFailures >= 4 && (Date.now() - edgeFailedAt >= 45000);
        if (edgeCooldownDone) edgeConsecutiveFailures = 0;
        if (!result && edgeRunner && edgeConsecutiveFailures < 4 && remainingMs() >= 800) {
          for (let attempt = 0; attempt < 2 && !result; attempt++) {
            const rem = remainingMs();
            if (attempt > 0 && rem < 2500) break;
            try {
              result = await synthViaEdgeTts(job.text, { voice, rate: prosody.rate, volume: prosody.volume }, edgeRunner, rem);
              if (result) {
                edgeConsecutiveFailures = 0;
              }
            } catch {
              if (attempt === 1 || remainingMs() < 2500) {
                edgeConsecutiveFailures++;
                edgeFailedAt = Date.now();
              }
            }
          }
        }
        // 3) Tertiary: macOS `say` (last-resort local audio if budget remains)
        if (!result && process.platform === 'darwin' && remainingMs() >= 800) {
          try {
            result = await synthViaMacSay(job.text, { macVoice, macRate: prosody.macRate }, remainingMs());
          } catch { /* client WebSpeech fallback */ }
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

  function synthesize({ text, speaker = 'lead', mood = 'calm', lang = 'zh', instruct = null } = {}) {
    const maxLen = lang === 'en' ? 96 : MAX_TEXT_LEN;
    const clean = sanitizeSpeechText(text, maxLen, { preserveCosyTags: true });
    if (!clean || (!enabled && !synthFn)) return Promise.resolve(null);
    if (queue.length >= 6) {
      const dropped = queue.shift();
      dropped?.resolve({ dropped: true });
    }
    return new Promise(resolve => {
      queue.push({ text: clean, speaker, mood, lang, instruct: instruct ? String(instruct).trim().slice(0, 120) : null, resolve });
      pump();
    });
  }

  function getClip(clipId) {
    if (!clipId || typeof clipId !== 'string') return null;
    const hit = clips.get(clipId);
    if (!hit) return null;
    clips.delete(clipId);
    clips.set(clipId, hit);
    return { buffer: hit.buffer, contentType: hit.contentType, engine: hit.engine, durationSec: hit.durationSec };
  }

  function clear() {
    while (queue.length) {
      const dropped = queue.shift();
      dropped?.resolve({ dropped: true });
    }
    clips.clear();
    textKeyToId.clear();
  }

  function stats() {
    const edgeAvailable = !!(edgeRunner && (edgeConsecutiveFailures < 4 || (Date.now() - edgeFailedAt >= 45000)));
    const engine = synthFn
      ? 'custom'
      : cosyReady
        ? 'cosyvoice3'
        : (edgeAvailable ? 'edge-tts' : (process.platform === 'darwin' ? 'mac-say' : 'browser-fallback'));
    return {
      enabled: !!(enabled || synthFn),
      engine,
      cosyVoiceUrl: cosyReady ? cosyUrl : null,
      webAudioMastered: true,
      cachedClips: clips.size,
      activeJobs: activeCount,
      queuedJobs: queue.length,
    };
  }

  return {
    synthesize,
    getClip,
    clear,
    stats,
  };
}
