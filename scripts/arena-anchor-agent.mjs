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
  composeSkillFallbackExchange,
} from './anchor-skills.mjs';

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

async function postJsonSmart(urlStr, opts) {
  let host = '';
  try { host = new URL(urlStr).hostname; } catch { /* ignore */ }
  if (isLanHostname(host) || typeof fetch !== 'function') {
    return postJsonDirect(urlStr, opts);
  }
  const res = await fetch(urlStr, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: JSON.stringify(opts.body || {}),
    signal: AbortSignal.timeout(opts.timeoutMs || LLM_TIMEOUT_MS),
  });
  const text = await res.text();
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
  llmCallFn = null,
  onLog = () => {},
} = {}) {
  let isEnabled = !!enabled;
  let cfg = {
    provider: ['openai', 'anthropic', 'gemini'].includes(provider) ? provider : 'openai',
    baseUrl: String(baseUrl || '').trim(),
    apiKey: String(apiKey || '').trim(),
    model: String(model || '').trim(),
    lang: lang === 'en' ? 'en' : 'zh',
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

  function hasRealLlmConfig() {
    if (typeof llmCallFn === 'function') return true;
    return !!(cfg.baseUrl && cfg.model && (cfg.apiKey || isLanHostname((() => { try { return new URL(cfg.baseUrl).hostname; } catch { return ''; } })())));
  }

  function isExternalDeskActive(room) {
    const lastExt = room?.audience?.lastExternalAnchorAt || 0;
    return (Date.now() - lastExt) < EXTERNAL_YIELD_MS;
  }

  async function castBeatForRoom(room, { wakeReason = 'STORYLINE_BEAT', force = false } = {}) {
    if (!room || room.status === 'deleted') return null;
    if (!force && isExternalDeskActive(room)) return { yielded: true, reason: 'external_anchor_active' };

    const brief = manager.getBroadcastBrief(room.id);
    if (!brief) return null;
    const matchMem = memoryStore.getMatchMemory(room.id);

    // Avoid repeating match-end outro twice for the same finished match
    if (brief.match?.winner) {
      if (matchMem.outroDone && !force) return { skipped: true, reason: 'outro_done' };
      matchMem.outroDone = true;
    }

    // Audit active jinx flags against live battlefield state BEFORE routing skills!
    const jinxBackfire = memoryStore.evaluateJinxOutcomes(room.id, brief);
    const routed = routeAnchorSkills(brief, matchMem, memoryStore, { wakeReason, enabledSkills, jinxBackfire });
    if (routed.skills.some(s => s.id === 'rivalry_narrative')) matchMem.introDone = true;

    const memoryCtx = memoryStore.buildMemoryContext(room.id, brief);
    let output = null;
    let usedLlm = false;

    if (hasRealLlmConfig()) {
      llmCalls++;
      try {
        const prompt = buildAnchorLlmPrompt({ brief, memoryCtx, routed, lang: cfg.lang });
        const parsed = await callConfiguredLlm({ ...cfg, ...prompt, llmCallFn });
        if (parsed?.lines?.length) {
          output = parsed;
          usedLlm = true;
          llmSuccesses++;
          lastError = null;
        }
      } catch (err) {
        lastError = err?.message || String(err);
      }
    }

    if (!output) {
      fallbackCalls++;
      output = composeSkillFallbackExchange({ brief, memoryCtx, routed, matchMem });
    }

    if (!output?.lines?.length) return null;

    // Re-check external anchor yield after async LLM call
    if (!force && (room.status === 'deleted' || isExternalDeskActive(room))) {
      return { yielded: true, reason: 'external_anchor_active' };
    }

    const focus = output.focus && Number.isFinite(Number(output.focus.x)) && Number.isFinite(Number(output.focus.y))
      ? { x: Number(output.focus.x), y: Number(output.focus.y) }
      : routed.focus;

    const speakRes = manager.speakAnchor(room.id, {
      source: 'builtin_anchor',
      priority: Math.max(routed.priority || 2, Number(output.priority) || 2),
      slowMo: !!(output.slowMo ?? routed.slowMo),
      tagZh: output.tagZh || `🎙 ${routed.skills[0]?.nameZh || '内置演播室'}`,
      tagEn: output.tagEn || `🎙 ${routed.skills[0]?.nameEn || 'ANCHOR STUDIO'}`,
      ...(focus ? { focus } : {}),
      lines: output.lines.slice(0, 2),
    });

    if (speakRes?.ok) {
      linesSpoken += output.lines.slice(0, 2).length;
      lastSkillUsed = routed.skills.map(s => s.id);
      lastEngineUsed = usedLlm ? `llm:${cfg.model || 'custom'}` : 'skill-brain';

      // Commit short-term & long-term memory updates!
      memoryStore.recordExchange(room.id, {
        lines: output.lines.slice(0, 2),
        skillIds: lastSkillUsed,
        topics: routed.topics,
        storyArc: output.storyArc || null,
        jinxFlag: output.jinxFlag || null,
        memoryNote: output.memoryNote || null,
        commanderNote: output.commanderNote || null,
        fanShoutouts: output.fanShoutouts || (routed.freshChat ? [{ name: routed.freshChat.user, note: routed.freshChat.text }] : []),
        timeSec: brief.match?.timeSec || 0,
        winProbSides: brief.winProb?.sides || {},
        map: brief.match?.map || 'standard',
      });
      if (brief.match?.winner) {
        memoryStore.distillMatchEnd(room.id, brief);
        onFlushMemory?.();
      } else {
        onPersistMemory?.();
      }
    }

    return {
      ok: !!speakRes?.ok,
      usedLlm,
      skills: routed.skills.map(s => s.id),
      jinxBackfire: !!jinxBackfire,
      lines: output.lines.slice(0, 2),
    };
  }

  async function runLoop() {
    if (runningLoop) return;
    runningLoop = true;
    while (runningLoop && isEnabled) {
      try {
        const room = manager?.getActiveLiveRoom?.();
        if (!room || room.status === 'deleted' || room.stepMode) {
          await new Promise(r => { const t = setTimeout(r, 1500); t.unref?.(); });
          continue;
        }
        if (room.id !== activeMatchId) {
          activeMatchId = room.id;
          lastUrgentSeq = room.director?.urgentSeq || 0;
        }

        // Distill ended match memory once even if outro already played
        if (room.match?.world?.winner || room.status === 'ended') {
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

        if (room.status !== 'running' || room.paused || isExternalDeskActive(room)) {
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
        await castBeatForRoom(room, { wakeReason: wake?.wakeReason || 'STORYLINE_BEAT' });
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
    if (typeof next.baseUrl === 'string') cfg.baseUrl = next.baseUrl.trim().slice(0, 240);
    if (typeof next.apiKey === 'string') cfg.apiKey = next.apiKey.trim().slice(0, 240);
    if (typeof next.model === 'string') cfg.model = next.model.trim().slice(0, 100);
    if (next.lang === 'en' || next.lang === 'zh') cfg.lang = next.lang;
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
      stats: { llmCalls, llmSuccesses, fallbackCalls, linesSpoken },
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
