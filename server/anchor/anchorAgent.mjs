// Built-in Autonomous Broadcast Anchor Agent (Skill-Routed + Persistent Memory + Pluggable Real LLM Backends)
// Runs inside `scripts/agent-server.mjs` as a first-class commentator:
//   - Players/Commanders can be ANY external MCP/REST LLM Agent, Human, or DemoBot
//   - Commentators (老孙 × 阿岚) are BUILT-IN with dedicated Esports Casting Skills + Short/Long-Term Anchor Memory!
//   - Supports OpenAI-Compatible APIs (DeepSeek / Qwen / OpenAI / Ollama / vLLM), Anthropic Messages, and Gemini Native
//   - Automatically yields the mic if an external LLM Casting Desk speaks via POST /anchor!

import http from 'node:http';
import https from 'node:https';
import {
  ANCHOR_SKILLS,
  ANCHOR_SKILL_MAP,
  routeAnchorSkills,
  buildAnchorLlmPrompt,
  buildAnchorStreamingPrompt,
  parseStreamAnchorLine,
  composeSkillFallbackExchange,
} from './anchorSkills.mjs';
import { moderateAnchorOutput } from '../shared/anchorGuardrails.mjs';
import { validateOutboundLlmUrl, validateOutboundLlmUrlWithDns } from '../shared/httpSecurity.mjs';
import { triggerDirectorHighlight } from '../arena/arenaDirector.mjs';
import { ROOM_STATUS } from '../shared/states.mjs';

const LLM_TIMEOUT_MS = 7500;
const EXTERNAL_YIELD_MS = 65000;

function isLanHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1'
    || h.startsWith('192.168.') || h.startsWith('10.')
    || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}

// Direct HTTP/HTTPS JSON POST immune to HTTP_PROXY for LAN LLM servers (Ollama / vLLM / llama.cpp on .12)
function postJsonDirect(urlStr, { headers = {}, body = {}, timeoutMs = LLM_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      reject(new Error(`Unsupported LLM URL protocol: ${parsed.protocol}`));
      return;
    }
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const mod = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    let deadline = null;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (deadline) clearTimeout(deadline);
      if (err) reject(err);
      else resolve(val);
    };
    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(payload.length),
          ...headers,
        },
        timeout: timeoutMs,
      },
      res => {
        const chunks = [];
        let total = 0;
        res.on('data', c => {
          total += c.length;
          if (total > 512 * 1024) { req.destroy(new Error('LLM response too large')); return; }
          chunks.push(c);
        });
        res.on('error', err => done(err));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
            done(new Error(`LLM HTTP ${res.statusCode}: ${raw.slice(0, 160)}`));
            return;
          }
          try {
            done(null, JSON.parse(raw));
          } catch (err) {
            done(new Error(`Invalid LLM JSON response: ${err.message}`));
          }
        });
      },
    );
    deadline = setTimeout(() => req.destroy(new Error(`LLM timeout (${timeoutMs}ms)`)), timeoutMs + 250);
    deadline.unref?.();
    req.on('timeout', () => req.destroy(new Error(`LLM socket timeout (${timeoutMs}ms)`)));
    req.on('error', err => done(err));
    req.write(payload);
    req.end();
  });
}

async function readBoundedResponseText(res, maxBytes = 512 * 1024) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : Buffer.from(value);
        total += chunk.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`LLM response exceeded ${maxBytes} bytes`);
        }
        chunks.push(chunk);
      }
    } finally {
      try { reader.releaseLock?.(); } catch { /* ignore */ }
    }
    return Buffer.concat(chunks, total).toString('utf8');
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`LLM response exceeded ${maxBytes} bytes`);
  }
  return text;
}

async function postJsonSmart(urlStr, opts) {
  const check = await validateOutboundLlmUrlWithDns(urlStr);
  if (!check.ok) throw Object.assign(new Error(check.error), { statusCode: 400 });
  let host = '';
  try { host = new URL(urlStr).hostname; } catch { /* ignore */ }
  if (isLanHostname(host) || typeof fetch !== 'function') {
    return postJsonDirect(urlStr, opts);
  }
  const res = await fetch(urlStr, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: JSON.stringify(opts.body || {}),
    redirect: 'error',
    signal: AbortSignal.timeout(opts.timeoutMs || LLM_TIMEOUT_MS),
  });
  const text = await readBoundedResponseText(res, 512 * 1024);
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 160)}`);
  return JSON.parse(text);
}

export function extractAnchorJson(rawText) {
  const str = String(rawText || '').trim();
  if (!str) return null;
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : str;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.lines) || !parsed.lines.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function callConfiguredLlm({ provider, baseUrl, apiKey, model, systemPrompt, userPrompt, llmCallFn = null }) {
  if (typeof llmCallFn === 'function') {
    return llmCallFn({ provider, baseUrl, model, systemPrompt, userPrompt });
  }
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !model) return null;

  if (provider === 'anthropic') {
    const url = cleanBase.endsWith('/messages') ? cleanBase : `${cleanBase}/v1/messages`;
    const data = await postJsonSmart(url, {
      headers: {
        'x-api-key': apiKey || '',
        'anthropic-version': '2023-06-01',
      },
      body: {
        model,
        max_tokens: 340,
        temperature: 0.78,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      },
    });
    const text = (data?.content || []).map(c => c?.text || '').join('\n');
    return extractAnchorJson(text);
  }

  if (provider === 'gemini') {
    const base = cleanBase.includes('models/')
      ? cleanBase
      : `${cleanBase}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const sep = base.includes('?') ? '&' : '?';
    const url = apiKey ? `${base}${sep}key=${encodeURIComponent(apiKey)}` : base;
    const data = await postJsonSmart(url, {
      body: {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.78,
          maxOutputTokens: 340,
          responseMimeType: 'application/json',
        },
      },
    });
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p?.text || '').join('\n') || '';
    return extractAnchorJson(text);
  }

  // Default: OpenAI-Compatible (OpenAI, DeepSeek, Qwen/DashScope, OpenRouter, Ollama /v1, vLLM)
  const url = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : (cleanBase.endsWith('/v1') ? `${cleanBase}/chat/completions` : `${cleanBase}/v1/chat/completions`);
  const data = await postJsonSmart(url, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    body: {
      model,
      temperature: 0.78,
      max_tokens: 340,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    },
  });
  const text = data?.choices?.[0]?.message?.content || '';
  return extractAnchorJson(text);
}

// Low-latency SSE line-streaming caller for OpenAI-Compatible & Anthropic endpoints!
// Fires `onBeat(beat, idx)` the millisecond Line 1 arrives so `.12` CosyVoice3 starts synthesizing Beat 0 while Beat 1 streams!
async function streamConfiguredLlm({ provider, baseUrl, apiKey, model, systemPrompt, userPrompt, onBeat, llmStreamFn = null }) {
  if (typeof llmStreamFn === 'function') {
    return llmStreamFn({ provider, baseUrl, model, systemPrompt, userPrompt, onBeat });
  }
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !model || (provider !== 'openai' && provider !== 'anthropic')) return null;
  const check = await validateOutboundLlmUrlWithDns(cleanBase);
  if (!check.ok) throw Object.assign(new Error(check.error), { statusCode: 400 });

  const isAnthropic = provider === 'anthropic';
  const url = isAnthropic
    ? (cleanBase.endsWith('/messages') ? cleanBase : `${cleanBase}/v1/messages`)
    : (cleanBase.endsWith('/chat/completions') ? cleanBase : (cleanBase.endsWith('/v1') ? `${cleanBase}/chat/completions` : `${cleanBase}/v1/chat/completions`));

  const headers = isAnthropic
    ? { 'Content-Type': 'application/json', 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' }
    : { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };

  const body = isAnthropic
    ? { model, max_tokens: 340, temperature: 0.78, stream: true, system: systemPrompt, messages: [{ role: 'user', content: userPrompt }] }
    : { model, max_tokens: 340, temperature: 0.78, stream: true, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }] };

  const MAX_SSE_BYTES = 256 * 1024;
  const beats = [];
  let meta = {};
  let rawFull = '';
  let lineBuf = '';
  let sseBuf = '';
  let totalSseBytes = 0;

  const flushCompleteLines = () => {
    let nl;
    while ((nl = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, nl).trim();
      lineBuf = lineBuf.slice(nl + 1);
      const parsed = parseStreamAnchorLine(line);
      if (parsed?.kind === 'meta') {
        meta = { ...meta, ...parsed.meta };
      } else if (parsed?.kind === 'beat' && beats.length < 2) {
        const idx = beats.length;
        beats.push(parsed.beat);
        try { onBeat?.(parsed.beat, idx, meta); } catch { /* ignore */ }
      }
    }
  };

  const handleDeltaText = (delta) => {
    if (!delta) return;
    if (rawFull.length + delta.length > MAX_SSE_BYTES) {
      throw new Error('LLM stream text exceeded max size');
    }
    rawFull += delta;
    lineBuf += delta;
    flushCompleteLines();
  };

  const parseSseText = (chunkStr) => {
    totalSseBytes += Buffer.byteLength(chunkStr, 'utf8');
    if (totalSseBytes > MAX_SSE_BYTES) {
      throw new Error('LLM SSE stream exceeded max size');
    }
    sseBuf += chunkStr;
    if (sseBuf.length > 64 * 1024) {
      throw new Error('LLM SSE line exceeded max buffer');
    }
    let sep;
    while ((sep = sseBuf.indexOf('\n')) >= 0) {
      const row = sseBuf.slice(0, sep).trim();
      sseBuf = sseBuf.slice(sep + 1);
      if (!row.startsWith('data:')) continue;
      const dataStr = row.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const j = JSON.parse(dataStr);
        if (isAnthropic) {
          if (j.type === 'content_block_delta' && j.delta?.text) handleDeltaText(j.delta.text);
        } else {
          const delta = j.choices?.[0]?.delta?.content;
          if (delta) handleDeltaText(delta);
        }
      } catch (err) {
        if (/exceeded max/i.test(err?.message || '')) throw err;
        /* ignore partial SSE keepalives */
      }
    }
  };

  let host = '';
  try { host = new URL(url).hostname; } catch { /* ignore */ }

  if (isLanHostname(host) || typeof fetch !== 'function') {
    await new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      const mod = parsedUrl.protocol === 'https:' ? https : http;
      let settled = false;
      let deadline = null;
      const done = (err) => {
        if (settled) return;
        settled = true;
        if (deadline) clearTimeout(deadline);
        if (err) reject(err);
        else resolve();
      };
      const req = mod.request(
        {
          protocol: parsedUrl.protocol,
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
          path: `${parsedUrl.pathname}${parsedUrl.search}`,
          method: 'POST',
          headers: { ...headers, 'Content-Length': String(payload.length) },
          timeout: LLM_TIMEOUT_MS,
        },
        res => {
          if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
            res.resume();
            done(new Error(`LLM stream HTTP ${res.statusCode}`));
            return;
          }
          res.setEncoding('utf8');
          res.on('data', chunk => {
            try { parseSseText(chunk); } catch (err) { req.destroy(err); }
          });
          res.on('error', done);
          res.on('end', () => done(null));
        },
      );
      deadline = setTimeout(() => req.destroy(new Error(`LLM stream timeout (${LLM_TIMEOUT_MS}ms)`)), LLM_TIMEOUT_MS + 500);
      deadline.unref?.();
      req.on('timeout', () => req.destroy(new Error('LLM stream socket timeout')));
      req.on('error', done);
      req.write(payload);
      req.end();
    });
  } else {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS + 500),
    });
    if (!res.ok || !res.body) throw new Error(`LLM stream HTTP ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        parseSseText(dec.decode(value, { stream: true }));
      }
    } finally {
      try { reader.cancel(); } catch { /* ignore */ }
    }
  }

  // Flush final trailing line
  if (lineBuf.trim()) {
    lineBuf += '\n';
    flushCompleteLines();
  }
  if (beats.length) return { ...meta, lines: beats, streamed: true };
  // Graceful fallback if the LLM replied with raw JSON instead of BEAT| lines
  return extractAnchorJson(rawFull);
}

export function createBuiltinAnchorAgent({
  manager,
  memoryStore,
  onPersistMemory = null,
  onFlushMemory = null,
  enabled = true,
  provider = process.env.ANCHOR_LLM_PROVIDER || 'openai',
  baseUrl = process.env.ANCHOR_LLM_URL || '',
  apiKey = process.env.ANCHOR_LLM_KEY || '',
  model = process.env.ANCHOR_LLM_MODEL || '',
  lang = 'zh',
  streaming = true,
  llmCallFn = null,
  llmStreamFn = null,
  onLog = () => {},
} = {}) {
  let isEnabled = !!enabled;
  let cfg = {
    provider: ['openai', 'anthropic', 'gemini'].includes(provider) ? provider : 'openai',
    baseUrl: String(baseUrl || '').trim(),
    apiKey: String(apiKey || '').trim(),
    model: String(model || '').trim(),
    lang: lang === 'en' ? 'en' : 'zh',
    streaming: streaming !== false,
  };
  const enabledSkills = new Set(ANCHOR_SKILLS.map(s => s.id));

  let runningLoop = false;
  let loopAbort = null;
  let activeMatchId = null;
  let lastUrgentSeq = 0;
  let lastSkillUsed = null;
  let lastEngineUsed = 'skill-brain';
  let lastError = null;
  let llmCalls = 0;
  let llmSuccesses = 0;
  let fallbackCalls = 0;
  let linesSpoken = 0;
  let streamedBeats = 0;
  let filteredOutputs = 0;
  let toolsExecuted = 0;
  let lastPollToolAt = 0;

  function hasRealLlmConfig() {
    if (typeof llmCallFn === 'function' || typeof llmStreamFn === 'function') return true;
    return !!(cfg.baseUrl && cfg.model && (cfg.apiKey || isLanHostname((() => { try { return new URL(cfg.baseUrl).hostname; } catch { return ''; } })())));
  }

  function isExternalDeskActive(room) {
    const lastExt = room?.audience?.lastExternalAnchorAt || 0;
    return (Date.now() - lastExt) < EXTERNAL_YIELD_MS;
  }

  function executeBroadcastTool(room, tool, brief) {
    if (!tool || typeof tool !== 'object' || !tool.name) return null;
    const tName = String(tool.name).trim();
    const now = Date.now();
    if (tName === 'open_poll') {
      if ((now - lastPollToolAt) < 60000 || brief?.audience?.activePoll || brief?.match?.winner) return null;
      lastPollToolAt = now;
      const dur = Math.max(10, Math.min(25, Math.round(Number(tool.durationSec) || 15)));
      const res = manager.sendAudienceEvent(room.id, { type: 'openPoll', durationSec: dur });
      if (res?.ok) { toolsExecuted++; return { tool: 'open_poll', ok: true }; }
      return null;
    }
    if (tName === 'core_memory_update') {
      const target = String(tool.target || 'moment');
      const map = brief?.match?.map || 'standard';
      if (target === 'commander' && tool.nameVal) {
        memoryStore.addCommanderNote(tool.nameVal, tool.note || '', { tag: tool.tag || null, matchId: room.id, map, importance: 8 });
      } else if (target === 'commander' && tool.entity) {
        memoryStore.addCommanderNote(tool.entity, tool.note || '', { tag: tool.tag || null, matchId: room.id, map, importance: 8 });
      } else if (target === 'fan' && (tool.entity || tool.user)) {
        memoryStore.addFanNote(tool.entity || tool.user, tool.note || '');
      } else if (tool.note) {
        memoryStore.addLegendaryMoment({ matchId: room.id, map, kind: 'core_memory', summaryZh: tool.note, importance: 8, timeSec: brief?.match?.timeSec || 0 });
      } else {
        return null;
      }
      toolsExecuted++;
      onPersistMemory?.();
      return { tool: 'core_memory_update', ok: true };
    }
    if (tName === 'pin_callout' && Number.isFinite(Number(tool.x)) && Number.isFinite(Number(tool.y))) {
      triggerDirectorHighlight(room, {
        kind: 'anchor_pin',
        urgency: 4,
        hypeBoost: 12,
        titleZh: String(tool.titleZh || '🎯 主播战术标注').slice(0, 32),
        titleEn: String(tool.titleEn || '🎯 ANCHOR CALLOUT').slice(0, 40),
        x: Number(tool.x),
        y: Number(tool.y),
        stinger: false,
      });
      toolsExecuted++;
      return { tool: 'pin_callout', ok: true };
    }
    return null;
  }

  async function castBeatForRoom(room, { wakeReason = 'STORYLINE_BEAT', force = false } = {}) {
    if (!room || room.status === ROOM_STATUS.DELETED) return null;
    if (!force && isExternalDeskActive(room)) return { yielded: true, reason: 'external_anchor_active' };

    const brief = manager.getBroadcastBrief(room.id);
    if (!brief) return null;
    const matchMem = memoryStore.getMatchMemory(room.id);

    // Avoid repeating match-end outro twice for the same finished match
    if (brief.match?.winner) {
      if (matchMem.outroDone && !force) return { skipped: true, reason: 'outro_done' };
      matchMem.outroDone = true;
    }

    // Pull highest-attention viewer chat & viral crowd chants from the weighted Attention Queue!
    const attentionPick = room.audience?.attentionQueue?.pickTop?.({
      shoutedFans: matchMem.shoutedFans,
      nowSec: brief.match?.timeSec || 0,
    }) || null;

    // Audit active jinx flags against live battlefield state BEFORE routing skills!
    const jinxBackfire = memoryStore.evaluateJinxOutcomes(room.id, brief);
    const routed = routeAnchorSkills(brief, matchMem, memoryStore, { wakeReason, enabledSkills, jinxBackfire, attentionPick });
    if (routed.skills.some(s => s.id === 'rivalry_narrative')) matchMem.introDone = true;

    const memoryCtx = memoryStore.buildMemoryContext(room.id, brief);
    let output = null;
    let usedLlm = false;
    let streamedAlready = false;
    let wasFiltered = false;
    const streamExchangeId = `sex-${room.id}-${Date.now()}-${matchMem.exchangeCount + 1}`;
    const earlyDispatchedLines = [];

    if (hasRealLlmConfig()) {
      llmCalls++;
      const canStream = cfg.streaming && (typeof llmStreamFn === 'function' || (!llmCallFn && (cfg.provider === 'openai' || cfg.provider === 'anthropic')));
      try {
        if (canStream) {
          const prompt = buildAnchorStreamingPrompt({ brief, memoryCtx, routed, lang: cfg.lang });
          const parsed = await streamConfiguredLlm({
            ...cfg,
            ...prompt,
            llmStreamFn,
            onBeat: (beat, idx, streamMeta = null) => {
              if (room.status === ROOM_STATUS.DELETED || (!force && isExternalDeskActive(room))) return;
              if (wasFiltered) return;
              const mod = moderateAnchorOutput([beat], { seed: matchMem.exchangeCount + idx });
              if (mod.filtered) {
                filteredOutputs++;
                wasFiltered = true;
                const safeLines = mod.lines.filter(Boolean);
                if (!safeLines.length) return;
                streamedBeats += safeLines.length;
                streamedAlready = true;
                earlyDispatchedLines.push(...safeLines);
                manager.speakAnchor(room.id, {
                  source: 'builtin_anchor',
                  exchangeId: streamExchangeId,
                  orderIndex: idx,
                  priority: routed.priority || 2,
                  tagZh: mod.tagZh,
                  tagEn: mod.tagEn,
                  lines: safeLines,
                });
                return;
              }
              const safeBeat = mod.lines[0];
              if (!safeBeat) return;
              streamedBeats++;
              streamedAlready = true;
              earlyDispatchedLines.push(safeBeat);
              const effFocus = (streamMeta?.focus && Number.isFinite(streamMeta.focus.x) && Number.isFinite(streamMeta.focus.y))
                ? streamMeta.focus
                : routed.focus;
              const effPriority = Number.isFinite(Number(streamMeta?.priority)) ? Math.max(1, Math.min(5, Number(streamMeta.priority))) : (routed.priority || 2);
              const effSlowMo = idx === 0 && !!(streamMeta?.slowMo ?? routed.slowMo);
              manager.speakAnchor(room.id, {
                source: 'builtin_anchor',
                exchangeId: streamExchangeId,
                orderIndex: idx,
                priority: effPriority,
                slowMo: effSlowMo,
                tagZh: streamMeta?.tagZh || `🎙 ${routed.skills[0]?.nameZh || '内置演播室'}`,
                tagEn: streamMeta?.tagEn || `🎙 ${routed.skills[0]?.nameEn || 'ANCHOR STUDIO'}`,
                ...(effFocus ? { focus: effFocus } : {}),
                ...safeBeat,
              });
            },
          });
          if (parsed?.lines?.length) {
            output = parsed;
            usedLlm = true;
            llmSuccesses++;
            lastError = null;
          }
        } else {
          const prompt = buildAnchorLlmPrompt({ brief, memoryCtx, routed, lang: cfg.lang });
          const parsed = await callConfiguredLlm({ ...cfg, ...prompt, llmCallFn });
          if (parsed?.lines?.length) {
            output = parsed;
            usedLlm = true;
            llmSuccesses++;
            lastError = null;
          }
        }
      } catch (err) {
        lastError = err?.message || String(err);
      }
    }

    if (!output && !streamedAlready) {
      fallbackCalls++;
      output = composeSkillFallbackExchange({ brief, memoryCtx, routed, matchMem });
    }

    if (!output?.lines?.length && !earlyDispatchedLines.length) return null;

    // Re-check external anchor yield after async LLM call
    if (!force && (room.status === ROOM_STATUS.DELETED || isExternalDeskActive(room))) {
      return { yielded: true, reason: 'external_anchor_active' };
    }

    let finalLines = earlyDispatchedLines;
    let speakOk = streamedAlready && earlyDispatchedLines.length > 0;

    if (!streamedAlready && output?.lines?.length) {
      // Layer-3 Post-Moderation Output Gate (catches TOS/prompt-leak before CosyVoice3 TTS!)
      const mod = moderateAnchorOutput(output.lines.slice(0, 2), { seed: matchMem.exchangeCount });
      if (mod.filtered) {
        filteredOutputs++;
        wasFiltered = true;
      }
      finalLines = mod.lines;
      const focus = output.focus && Number.isFinite(Number(output.focus.x)) && Number.isFinite(Number(output.focus.y))
        ? { x: Number(output.focus.x), y: Number(output.focus.y) }
        : routed.focus;

      const speakRes = manager.speakAnchor(room.id, {
        source: 'builtin_anchor',
        priority: Math.max(routed.priority || 2, Number(output.priority) || 2),
        slowMo: !!(output.slowMo ?? routed.slowMo),
        tagZh: mod.filtered ? mod.tagZh : (output.tagZh || `🎙 ${routed.skills[0]?.nameZh || '内置演播室'}`),
        tagEn: mod.filtered ? mod.tagEn : (output.tagEn || `🎙 ${routed.skills[0]?.nameEn || 'ANCHOR STUDIO'}`),
        ...(focus ? { focus } : {}),
        lines: finalLines,
      });
      speakOk = !!speakRes?.ok;
    }

    // Execute optional whitelisted Broadcast Action Tool (open_poll / core_memory_update / pin_callout)
    const toolResult = !wasFiltered && output?.tool ? executeBroadcastTool(room, output.tool, brief) : null;

    if (speakOk) {
      linesSpoken += finalLines.length;
      lastSkillUsed = routed.skills.map(s => s.id);
      lastEngineUsed = usedLlm ? `llm:${cfg.model || 'custom'}` : 'skill-brain';

      // Commit short-term & long-term memory updates!
      memoryStore.recordExchange(room.id, {
        lines: finalLines,
        skillIds: lastSkillUsed,
        topics: routed.topics,
        storyArc: output?.storyArc || null,
        jinxFlag: wasFiltered ? null : (output?.jinxFlag || null),
        memoryNote: wasFiltered ? null : (output?.memoryNote || null),
        commanderNote: wasFiltered ? null : (output?.commanderNote || null),
        fanShoutouts: output?.fanShoutouts || (routed.freshChat ? [{ name: routed.freshChat.user, note: routed.freshChat.text }] : []),
        timeSec: brief.match?.timeSec || 0,
        winProbSides: brief.winProb?.sides || {},
        map: brief.match?.map || 'standard',
      });
      if (brief.match?.winner) {
        memoryStore.distillMatchEnd(room.id, brief);
        await memoryStore.reflectOnMatch(room.id, brief);
        onFlushMemory?.();
      } else {
        onPersistMemory?.();
      }
    }

    return {
      ok: speakOk,
      usedLlm,
      streamed: streamedAlready,
      filtered: wasFiltered,
      toolResult,
      skills: routed.skills.map(s => s.id),
      jinxBackfire: !!jinxBackfire,
      hotCluster: routed.hotCluster || null,
      lines: finalLines,
    };
  }

  async function runLoop() {
    if (runningLoop) return;
    runningLoop = true;
    while (runningLoop && isEnabled) {
      try {
        const room = manager?.getActiveLiveRoom?.({ broadcastOnly: true });
        if (!room || room.status === ROOM_STATUS.DELETED || room.stepMode || !room.director || !room.audience) {
          await new Promise(r => { const t = setTimeout(r, 1500); t.unref?.(); });
          continue;
        }
        if (room.id !== activeMatchId) {
          activeMatchId = room.id;
          lastUrgentSeq = room.director?.urgentSeq || 0;
        }

        // Distill ended match memory once even if outro already played
        if (room.match?.world?.winner || room.status === ROOM_STATUS.ENDED) {
          const matchMem = memoryStore.getMatchMemory(room.id);
          if (!matchMem.outroDone) {
            await castBeatForRoom(room, { wakeReason: 'MATCH_END' });
          } else if (!matchMem.distilled) {
            const b = manager.getBroadcastBrief(room.id);
            if (b) { memoryStore.distillMatchEnd(room.id, b); onFlushMemory?.(); }
          }
          await new Promise(r => { const t = setTimeout(r, 2000); t.unref?.(); });
          continue;
        }

        if (room.status !== ROOM_STATUS.RUNNING || room.paused || isExternalDeskActive(room)) {
          await new Promise(r => { const t = setTimeout(r, 1500); t.unref?.(); });
          continue;
        }

        loopAbort = new AbortController();
        const wake = await manager.waitForAnchorBeat(room.id, {
          maxSec: 6.5,
          sinceSeq: lastUrgentSeq,
          leadSec: 4.0,
          signal: loopAbort.signal,
        });
        loopAbort = null;
        if (!runningLoop || !isEnabled) break;
        if (wake?.deleted || wake?.wakeReason === 'ABORTED' || wake?.wakeReason === 'ROOM_CLOSED') continue;

        lastUrgentSeq = wake?.director?.urgentSeq ?? lastUrgentSeq;
        const castRes = await castBeatForRoom(room, { wakeReason: wake?.wakeReason || 'STORYLINE_BEAT' });
        if (!castRes || (wake?.wakeReason === 'IMMEDIATE' && (wake?.waitedMs || 0) === 0)) {
          await new Promise(r => { const t = setTimeout(r, 1500); t.unref?.(); });
        }
      } catch (err) {
        lastError = err?.message || String(err);
        await new Promise(r => { const t = setTimeout(r, 1500); t.unref?.(); });
      }
    }
    runningLoop = false;
  }

  function start() {
    if (!isEnabled) return;
    if (!runningLoop) {
      runLoop().catch(() => {});
      onLog(`🎙 Built-in Anchor Agent online (${hasRealLlmConfig() ? `LLM ${cfg.model}` : 'Skill+Memory Brain'})`);
    }
  }

  function stop() {
    runningLoop = false;
    if (loopAbort) { try { loopAbort.abort(); } catch { /* ignore */ } loopAbort = null; }
  }

  function configure(next = {}) {
    if (typeof next.enabled === 'boolean') isEnabled = next.enabled;
    if (next.provider && ['openai', 'anthropic', 'gemini'].includes(next.provider)) cfg.provider = next.provider;
    if (typeof next.baseUrl === 'string') {
      const candidate = next.baseUrl.trim().slice(0, 240);
      const check = validateOutboundLlmUrl(candidate);
      if (!check.ok) throw Object.assign(new Error(check.error), { statusCode: 400 });
      cfg.baseUrl = check.url;
    }
    if (typeof next.apiKey === 'string') cfg.apiKey = next.apiKey.trim().slice(0, 240);
    if (typeof next.model === 'string') cfg.model = next.model.trim().slice(0, 100);
    if (next.lang === 'en' || next.lang === 'zh') cfg.lang = next.lang;
    if (typeof next.streaming === 'boolean') cfg.streaming = next.streaming;
    if (Array.isArray(next.enabledSkills)) {
      enabledSkills.clear();
      for (const id of next.enabledSkills) {
        if (ANCHOR_SKILL_MAP[id]) enabledSkills.add(id);
      }
    }
    if (next.toggleSkill && ANCHOR_SKILL_MAP[next.toggleSkill]) {
      if (enabledSkills.has(next.toggleSkill)) enabledSkills.delete(next.toggleSkill);
      else enabledSkills.add(next.toggleSkill);
    }
    if (isEnabled) start();
    else stop();
    return status();
  }

  function status() {
    const llmMode = hasRealLlmConfig();
    return {
      enabled: isEnabled,
      mode: llmMode ? 'llm' : 'skill-brain',
      provider: cfg.provider,
      baseUrl: cfg.baseUrl || null,
      model: cfg.model || null,
      hasApiKey: !!cfg.apiKey,
      lang: cfg.lang,
      enabledSkills: [...enabledSkills],
      totalSkills: ANCHOR_SKILLS.length,
      activeMatchId,
      lastSkillUsed,
      lastEngineUsed,
      streaming: cfg.streaming,
      stats: { llmCalls, llmSuccesses, fallbackCalls, linesSpoken, streamedBeats, filteredOutputs, toolsExecuted },
      lastError,
    };
  }

  return {
    start,
    stop,
    configure,
    castBeatForRoom,
    status,
    getSkills: () => ANCHOR_SKILLS.map(s => ({ ...s, enabled: enabledSkills.has(s.id) })),
    getMemory: () => memoryStore.getSnapshot(),
  };
}
