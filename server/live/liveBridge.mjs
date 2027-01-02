// Unified Livestream Platform Danmaku Bridge (Bilibili OpenBLive / Blivechat / Douyin Forwarder / Twitch / Generic Webhook)
// Parses real platform JSON events + natural Chinese/English viewer commands into Arena Audience actions,
// and auto-binds to the currently active live broadcast match across endless map rotations (`?live=1`).

import { resolveUnitAlias } from '../../src/sim/viewerMemory.js';
import { ROOM_STATUS } from '../shared/states.mjs';

const NEGATION_ZH_RE = /(?:别|不要|别再|千万别|不想|不是|不)(?:押|买|投|挺|支持|喜欢|爱|看)?$/;
const NEGATION_EN_RE = /\b(?:don'?t|do\s+not|never|not|no)\s+(?:bet|pick|predict|like|love|want)?\s*$/i;
const KNOWN_PLATFORMS = new Set(['bili', 'douyin', 'twitch', 'youtube', 'local', 'web', 'webhook']);

function cleanText(raw, maxLen = 240) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanUser(raw, fallback = 'Viewer') {
  const s = String(raw || '').replace(/[\u0000-\u001f\u007f<>"'&]/g, '').trim().slice(0, 24);
  return s || fallback;
}

function safeFiniteNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function detectUnitFromText(text) {
  const s = String(text || '').slice(0, 120);
  // Skip negated preferences like "我不喜欢光棱" / "don't like prism"
  if (/(?:不喜欢|不爱|讨厌|别出|别空投|don'?t\s+like|hate)/i.test(s)) return null;
  return resolveUnitAlias(s);
}

export function detectSideFromText(text) {
  const s = cleanText(text, 160);
  if (!s) return null;
  // Avoid false positives when viewer says "炸蓝军" / "打红军" or negated "别押蓝" / "don't bet blue"
  const blueMatch = s.match(/(?:押|买|投|挺|支持|给|帮|#)?(?:蓝军|蓝方|蓝队|盟军)|(?:#蓝|押蓝|买蓝|蓝赢|蓝胜|挺蓝)|(?<![a-z0-9])(?:blue|allied)(?![a-z0-9])/i);
  const redMatch = s.match(/(?:押|买|投|挺|支持|给|帮|#)?(?:红军|红方|红队|苏军)|(?:#红|押红|买红|红赢|红胜|挺红)|(?<![a-z0-9])(?:red|soviet)(?![a-z0-9])/i);

  const checkValid = (m) => {
    if (!m) return false;
    const prefix = s.slice(Math.max(0, m.index - 16), m.index);
    if (NEGATION_ZH_RE.test(prefix) || NEGATION_EN_RE.test(prefix)) return false;
    if (/(?:炸|打|推|灭|秒|干死|拆)\s*$/.test(prefix)) return false;
    return true;
  };

  const bOk = checkValid(blueMatch);
  const rOk = checkValid(redMatch);
  if (bOk && !rOk) return 'player';
  if (rOk && !bOk) return 'enemy';
  if (bOk && rOk) return blueMatch.index <= redMatch.index ? 'player' : 'enemy';
  return null;
}

// Normalize raw payloads from Bilibili (OpenBLive / Blivechat), Douyin forwarders, Twitch, or generic JSON webhooks
export function normalizePlatformEvent(raw = {}) {
  if (!raw || typeof raw !== 'object') return null;

  // 1) Bilibili OpenBLive / DanmakuForwarder shape: explicit cmd allowlist
  if (typeof raw.cmd === 'string') {
    const cmd = raw.cmd.toUpperCase().split(':')[0];
    const d = (raw.data && typeof raw.data === 'object') ? raw.data : raw;
    const rawUid = d.open_id ?? d.uid ?? (Array.isArray(raw.info?.[2]) ? raw.info[2][0] : '');
    const uidStr = String(rawUid ?? '').trim();
    const viewerId = (uidStr && uidStr !== '0') ? uidStr : undefined;
    const rawName = d.uname || d.user_info?.uname || d.user || d.username || (Array.isArray(raw.info?.[2]) ? raw.info[2][1] : '');
    const user = cleanUser(rawName, 'B站观众');

    if (cmd === 'DANMU_MSG' || cmd === 'LIVE_OPEN_PLATFORM_DM') {
      const text = cleanText(d.msg || d.content || (typeof raw.info?.[1] === 'string' ? raw.info[1] : ''), 240);
      return text ? { platform: 'bili', kind: 'chat', user, viewerId, text } : null;
    }

    if (cmd === 'SEND_GIFT' || cmd === 'COMBO_SEND' || cmd === 'LIVE_OPEN_PLATFORM_SEND_GIFT' || cmd === 'GUARD_BUY') {
      // Ignore free silver-seed gifts so they cannot spam combat unit drops
      if (String(d.coin_type || '').toLowerCase() === 'silver') return null;
      const giftName = cleanText(d.gift_name || d.giftName || (cmd === 'GUARD_BUY' ? '大航海舰长' : '礼物'), 24) || '礼物';
      const num = Math.max(1, Math.round(safeFiniteNum(d.num ?? d.gift_num ?? d.combo_num, 1)));
      const totalCoin = safeFiniteNum(d.total_coin ?? d.combo_total_coin, 0);
      const unitPrice = safeFiniteNum(d.price ?? d.rprice, 0);
      // Bilibili gold seeds: 1000 = 1 CNY (100 = 1 giftValue point); OpenBLive price is also in gold seeds
      const coins = totalCoin > 0 ? totalCoin : (unitPrice > 0 ? unitPrice * num : (cmd === 'GUARD_BUY' ? 198000 : 1000));
      const giftValue = Math.min(500, Math.max(1, Math.round(coins / 100)));
      return {
        platform: 'bili',
        kind: 'gift',
        user,
        viewerId,
        text: cleanText(d.message || d.msg || `送出 ${giftName}`, 120),
        giftName,
        giftValue,
      };
    }

    if (cmd === 'SUPER_CHAT_MESSAGE' || cmd === 'LIVE_OPEN_PLATFORM_SUPER_CHAT') {
      const rmb = Math.max(1, safeFiniteNum(d.rmb ?? d.price, 30));
      const giftValue = Math.min(500, Math.max(10, Math.round(rmb * 10)));
      return {
        platform: 'bili',
        kind: 'gift',
        user,
        viewerId,
        text: cleanText(d.message || d.msg || '醒目留言', 160),
        giftName: '醒目留言',
        giftValue,
      };
    }

    if (cmd === 'INTERACT_WORD' || cmd === 'LIVE_OPEN_PLATFORM_FOLLOW') {
      // msg_type: 1=enter room, 2=follow, 3=share — ONLY msg_type===2 (or explicit FOLLOW cmd) counts as follow!
      const msgType = cmd === 'LIVE_OPEN_PLATFORM_FOLLOW' ? 2 : Math.round(safeFiniteNum(d.msg_type ?? d.interact_type, 1));
      if (msgType === 2) return { platform: 'bili', kind: 'follow', user, viewerId, text: '' };
      if (msgType === 1) return { platform: 'bili', kind: 'enter', user, viewerId, text: '' };
      return null;
    }

    if (cmd === 'LIKE_INFO_V3_CLICK' || cmd === 'LIVE_OPEN_PLATFORM_LIKE') {
      return { platform: 'bili', kind: 'cheer', user, viewerId, text: '' };
    }

    // Ignore noisy room system commands (LIKE_INFO_V3_UPDATE, ONLINE_RANK_COUNT, WATCHED_CHANGE, etc.)
    return null;
  }

  // 2) Douyin / Twitch / Generic webhook shape
  const rawPlat = String(raw.platform || raw.source || 'webhook').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
  const platform = KNOWN_PLATFORMS.has(rawPlat) ? rawPlat : 'other';
  const evKind = String(raw.event || raw.type || raw.kind || 'chat').trim().toLowerCase();
  const user = cleanUser(raw.user || raw.uname || raw.nickname || raw.author || raw.name, 'Viewer');
  const rawVid = raw.viewerId ?? raw.uid ?? raw.userId ?? raw.openId;
  const vidStr = String(rawVid ?? '').trim();
  const viewerId = (vidStr && vidStr !== '0') ? vidStr : undefined;
  const text = cleanText(raw.text || raw.content || raw.msg || raw.message || '', 240);

  if (evKind === 'gift' || evKind === 'superchat' || evKind === 'bits' || evKind === 'drop') {
    const giftObj = (raw.gift && typeof raw.gift === 'object') ? raw.gift : null;
    const giftName = cleanText(raw.giftName || giftObj?.name || (typeof raw.gift === 'string' ? raw.gift : '') || 'Gift', 24) || 'Gift';
    const count = Math.max(1, Math.round(safeFiniteNum(raw.repeatCount ?? raw.comboCount ?? raw.count ?? raw.num, 1)));
    const baseAmt = safeFiniteNum(raw.giftValue ?? raw.diamondCount ?? giftObj?.diamondCount ?? raw.amount, 10);
    const giftValue = Math.min(500, Math.max(1, Math.round(Math.max(1, baseAmt) * count)));
    return {
      platform,
      kind: 'gift',
      user,
      viewerId,
      text,
      giftName,
      giftValue,
      side: raw.side || null,
      unit: raw.unit || raw.unitType || null,
    };
  }
  if (evKind === 'follow' || evKind === 'subscribe' || evKind === 'sub') {
    return { platform, kind: 'follow', user, viewerId, text };
  }
  if (evKind === 'enter' || evKind === 'join') {
    return { platform, kind: 'enter', user, viewerId, text };
  }
  if (evKind === 'like' || evKind === 'cheer') {
    return { platform, kind: 'cheer', user, viewerId, text, side: raw.side || null };
  }
  if (evKind === 'vote') {
    return { platform, kind: 'vote', user, viewerId, choice: cleanText(raw.choice || text || '1', 4), text };
  }
  if (evKind === 'predict') {
    return { platform, kind: 'predict', user, viewerId, side: raw.side || detectSideFromText(text), text };
  }
  return text ? { platform, kind: 'chat', user, viewerId, text, side: raw.side || null, unit: raw.unit || null } : null;
}

// Convert normalized platform event into concrete Red Alert Arena audience event payload(s)
export function translateToAudienceActions(ev) {
  if (!ev) return [];
  const base = { user: ev.user, platform: ev.platform, ...(ev.viewerId ? { viewerId: String(ev.viewerId) } : {}) };
  const text = cleanText(ev.text || '', 240);

  if (ev.kind === 'follow') return [{ ...base, type: 'follow' }];
  if (ev.kind === 'enter') return [{ ...base, type: 'enter' }];
  if (ev.kind === 'gift') {
    const unit = ev.unit || detectUnitFromText(text) || detectUnitFromText(ev.giftName);
    const side = ev.side || detectSideFromText(text);
    return [{ ...base, type: 'drop', ...(side ? { side } : {}), ...(unit ? { unit } : {}), giftValue: ev.giftValue || 10 }];
  }
  if (ev.kind === 'cheer') {
    const side = ev.side || detectSideFromText(text);
    return [{ ...base, type: 'cheer', ...(side ? { side } : {}), ...(text ? { text } : {}) }];
  }
  if (ev.kind === 'vote') {
    return [{ ...base, type: 'vote', choice: ev.choice || '1' }];
  }
  if (ev.kind === 'predict') {
    return ev.side ? [{ ...base, type: 'predict', side: ev.side }] : [];
  }

  // Natural Chinese/English chat command parsing!
  if (/^[123]$/.test(text)) {
    return [{ ...base, type: 'vote', choice: text }];
  }
  if (/^(?:押|买|投)?\s*(?:蓝军|蓝方|蓝队|盟军|蓝)(?:赢|胜|必胜)?[!！。.\s]*$/i.test(text) && /^(?:押|买|蓝赢|蓝胜|蓝军赢|蓝军必胜)/.test(text)) {
    return [{ ...base, type: 'predict', side: 'player' }];
  }
  if (/^(?:bet|predict)\s+(?:blue|allied)[!.\s]*$/i.test(text)) {
    return [{ ...base, type: 'predict', side: 'player' }];
  }
  if (/^(?:押|买|投)?\s*(?:红军|红方|红队|苏军|红)(?:赢|胜|必胜)?[!！。.\s]*$/i.test(text) && /^(?:押|买|红赢|红胜|红军赢|红军必胜)/.test(text)) {
    return [{ ...base, type: 'predict', side: 'enemy' }];
  }
  if (/^(?:bet|predict)\s+(?:red|soviet)[!.\s]*$/i.test(text)) {
    return [{ ...base, type: 'predict', side: 'enemy' }];
  }
  if (/^(?:空投|召唤|派兵|drop|spawn)/i.test(text)) {
    const unit = ev.unit || detectUnitFromText(text);
    const side = ev.side || detectSideFromText(text);
    // Free chat drops stay at giftValue: 5 (deterministic T3 flagship gate downgrades flagships early)
    return [{ ...base, type: 'drop', ...(side ? { side } : {}), ...(unit ? { unit } : {}), giftValue: 5 }];
  }
  if (/^(?:加油|冲呀|冲啊|冲冲冲|应援|点赞|cheer|hype)/i.test(text) || /(?:蓝军加油|红军加油|蓝方冲|红方冲|蓝队加油|红队加油)/.test(text)) {
    const side = ev.side || detectSideFromText(text);
    // Single combined cheer action carrying chat text (no double loyalty / double WS bundle!)
    return [{ ...base, type: 'cheer', ...(side ? { side } : {}), text }];
  }

  // Regular chat (auto-learns #蓝/#红/#最爱/#整活/#护航 preferences & flies as golden VIP bullet!)
  if (!text) return [];
  const unitHint = ev.unit || (/最爱|本命|喜欢|fav/i.test(text) ? detectUnitFromText(text) : null);
  return [{ ...base, type: 'chat', text, ...(unitHint ? { unit: unitHint } : {}) }];
}

export function resolveActiveLiveMatch(manager) {
  if (typeof manager?.getActiveLiveRoom === 'function') {
    const room = manager.getActiveLiveRoom({ broadcastOnly: true }) || manager.getActiveLiveRoom();
    return room ? manager.serializeMatchSummary(room) : null;
  }
  const list = manager?.listMatches?.() || [];
  if (!list.length) return null;
  const byTimeDesc = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return byTimeDesc.find(m => m.status === ROOM_STATUS.RUNNING)
    || byTimeDesc.find(m => m.status === ROOM_STATUS.WAITING)
    || byTimeDesc[0]
    || null;
}

export function createLivePlatformBridge() {
  let totalIngested = 0;
  const byPlatform = Object.create(null);
  const recentEvents = [];

  function ingest(manager, payload = {}) {
    const rawList = Array.isArray(payload?.events) ? payload.events : [payload];
    if (rawList.length > 25) {
      return { ok: false, error: 'Batch size exceeds max 25 events', ingested: 0 };
    }
    const requestedId = payload?.matchId || null;
    const targetMatch = requestedId
      ? manager.getMatchRoom(requestedId)
      : (typeof manager?.getActiveLiveRoom === 'function'
          ? manager.getActiveLiveRoom({ broadcastOnly: true })
          : (() => {
              const active = resolveActiveLiveMatch(manager);
              return active ? manager.getMatchRoom(active.id) : null;
            })());

    if (!targetMatch || targetMatch.status === ROOM_STATUS.DELETED) {
      return { ok: false, error: 'No active live match available for danmaku bridge', ingested: 0 };
    }

    const results = [];
    for (const raw of rawList) {
      const norm = normalizePlatformEvent(raw);
      if (!norm) continue;
      const actions = translateToAudienceActions(norm);
      if (!actions.length) continue;

      totalIngested++;
      byPlatform[norm.platform] = (byPlatform[norm.platform] || 0) + 1;
      const actionResults = [];
      for (const act of actions) {
        try {
          const r = manager.sendAudienceEvent(targetMatch.id, act);
          actionResults.push({ type: act.type, ok: r?.ok !== false, error: r?.error || null });
        } catch (err) {
          actionResults.push({ type: act.type, ok: false, error: err?.message || String(err) });
        }
      }
      const summary = {
        platform: norm.platform,
        user: norm.user,
        kind: norm.kind,
        text: norm.text || norm.giftName || norm.kind,
        actions: actionResults,
        matchId: targetMatch.id,
        ts: Date.now(),
      };
      recentEvents.push(summary);
      if (recentEvents.length > 20) recentEvents.shift();
      results.push(summary);
    }

    return {
      ok: true,
      matchId: targetMatch.id,
      ingested: results.length,
      results,
    };
  }

  function stats(manager = null) {
    const current = manager ? resolveActiveLiveMatch(manager) : null;
    return {
      totalIngested,
      byPlatform: { ...byPlatform },
      boundMatchId: current?.id || null,
      recentEvents: recentEvents.slice(-8),
    };
  }

  return { ingest, stats };
}
