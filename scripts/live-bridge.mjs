// Unified Livestream Platform Danmaku Bridge (Bilibili OpenBLive / Blivechat / Douyin Forwarder / Twitch / Generic Webhook)
// Parses real platform JSON events + natural Chinese/English viewer commands into Arena Audience actions,
// and auto-binds to the currently active live broadcast match across endless map rotations (`?live=1`).

const UNIT_KEYWORDS = [
  { rx: /光棱|prism/i, unit: 'prism' },
  { rx: /基洛夫|飞艇|kirov/i, unit: 'kirov' },
  { rx: /天启|apoc/i, unit: 'apoc' },
  { rx: /泰坦|机甲|titan/i, unit: 'titan' },
  { rx: /暴君|重坦|tyrant/i, unit: 'tyrant' },
  { rx: /极光|轰炸|aurora/i, unit: 'aurora' },
  { rx: /幻影|mirage/i, unit: 'mirage' },
  { rx: /猎豹|cheetah/i, unit: 'cheetah' },
  { rx: /防空|猎手|hunter/i, unit: 'hunter' },
  { rx: /猛犸|mammoth/i, unit: 'mammoth' },
  { rx: /炮艇|武装直升机|gunship|收割/i, unit: 'gunship' },
  { rx: /狙击|sniper/i, unit: 'sniper' },
];

export function detectUnitFromText(text) {
  const s = String(text || '');
  for (const k of UNIT_KEYWORDS) {
    if (k.rx.test(s)) return k.unit;
  }
  return null;
}

export function detectSideFromText(text) {
  const s = String(text || '');
  if (/(?:押|买|投|挺|支持|给|帮|#)?\s*(?:蓝军|蓝方|蓝队|盟军|蓝|blue|allied)\b/i.test(s) || /#蓝|押蓝|蓝赢|蓝胜/.test(s)) {
    return 'player';
  }
  if (/(?:押|买|投|挺|支持|给|帮|#)?\s*(?:红军|红方|红队|苏军|红|red|soviet)\b/i.test(s) || /#红|押红|红赢|红胜/.test(s)) {
    return 'enemy';
  }
  return null;
}

// Normalize raw payloads from Bilibili (OpenBLive / Blivechat), Douyin forwarders, Twitch, or generic JSON webhooks
export function normalizePlatformEvent(raw = {}) {
  if (!raw || typeof raw !== 'object') return null;

  // 1) Bilibili OpenBLive / DanmakuForwarder shape: { cmd: 'LIVE_OPEN_PLATFORM_DM' | 'DANMU_MSG' | 'SEND_GIFT' | ..., data: {...} }
  if (typeof raw.cmd === 'string') {
    const cmd = raw.cmd.toUpperCase();
    const d = (raw.data && typeof raw.data === 'object') ? raw.data : raw;
    const user = String(d.uname || d.user || d.username || (Array.isArray(raw.info?.[2]) ? raw.info[2][1] : '') || 'B站观众').trim().slice(0, 24);
    const viewerId = String(d.open_id || d.uid || (Array.isArray(raw.info?.[2]) ? raw.info[2][0] : '') || '').trim() || undefined;
    if (cmd.includes('SEND_GIFT') || cmd.includes('SUPER_CHAT') || cmd.includes('GUARD')) {
      const giftName = String(d.gift_name || d.giftName || '礼物').trim();
      const price = Math.max(1, Number(d.price || d.total_coin || d.rprice || 10));
      return {
        platform: 'bili',
        kind: 'gift',
        user,
        viewerId,
        text: String(d.message || d.msg || `送出 ${giftName}`).trim(),
        giftName,
        giftValue: Math.min(500, Math.max(1, Math.round(price / 100) || 1)),
      };
    }
    if (cmd.includes('INTERACT') || cmd.includes('FOLLOW')) {
      return { platform: 'bili', kind: 'follow', user, viewerId, text: '' };
    }
    if (cmd.includes('LIKE')) {
      return { platform: 'bili', kind: 'cheer', user, viewerId, text: '点赞应援' };
    }
    const text = String(d.msg || d.content || (typeof raw.info?.[1] === 'string' ? raw.info[1] : '') || '').trim();
    return { platform: 'bili', kind: 'chat', user, viewerId, text };
  }

  // 2) Douyin / Twitch / Generic webhook shape
  const platform = String(raw.platform || raw.source || 'webhook').trim().toLowerCase().slice(0, 16) || 'webhook';
  const evKind = String(raw.event || raw.type || raw.kind || 'chat').trim().toLowerCase();
  const user = String(raw.user || raw.uname || raw.nickname || raw.author || raw.name || 'Viewer').trim().slice(0, 24) || 'Viewer';
  const viewerId = raw.viewerId || raw.uid || raw.userId || raw.openId || undefined;
  const text = String(raw.text || raw.content || raw.msg || raw.message || '').trim().slice(0, 240);

  if (evKind === 'gift' || evKind === 'superchat' || evKind === 'bits' || evKind === 'drop') {
    return {
      platform,
      kind: 'gift',
      user,
      viewerId,
      text,
      giftName: String(raw.giftName || raw.gift || 'Gift').slice(0, 24),
      giftValue: Math.min(500, Math.max(1, Number(raw.giftValue || raw.diamondCount || raw.amount || 10))),
      side: raw.side || null,
      unit: raw.unit || raw.unitType || null,
    };
  }
  if (evKind === 'follow' || evKind === 'subscribe' || evKind === 'sub') {
    return { platform, kind: 'follow', user, viewerId, text };
  }
  if (evKind === 'like' || evKind === 'cheer') {
    return { platform, kind: 'cheer', user, viewerId, text, side: raw.side || null };
  }
  if (evKind === 'vote') {
    return { platform, kind: 'vote', user, viewerId, choice: String(raw.choice || text || '1').trim(), text };
  }
  if (evKind === 'predict') {
    return { platform, kind: 'predict', user, viewerId, side: raw.side || detectSideFromText(text), text };
  }
  return { platform, kind: 'chat', user, viewerId, text, side: raw.side || null, unit: raw.unit || null };
}

// Convert normalized platform event into concrete Red Alert Arena audience event payload(s)
export function translateToAudienceActions(ev) {
  if (!ev) return [];
  const base = { user: ev.user, platform: ev.platform, ...(ev.viewerId ? { viewerId: String(ev.viewerId) } : {}) };
  const text = String(ev.text || '').trim();

  if (ev.kind === 'follow') {
    return [{ ...base, type: 'follow' }];
  }
  if (ev.kind === 'gift') {
    const unit = ev.unit || detectUnitFromText(text) || detectUnitFromText(ev.giftName);
    const side = ev.side || detectSideFromText(text);
    return [{ ...base, type: 'drop', ...(side ? { side } : {}), ...(unit ? { unit } : {}), giftValue: ev.giftValue || 10 }];
  }
  if (ev.kind === 'cheer') {
    const side = ev.side || detectSideFromText(text);
    return [{ ...base, type: 'cheer', ...(side ? { side } : {}) }];
  }
  if (ev.kind === 'vote') {
    return [{ ...base, type: 'vote', choice: ev.choice || '1' }];
  }
  if (ev.kind === 'predict') {
    return [{ ...base, type: 'predict', ...(ev.side ? { side: ev.side } : {}) }];
  }

  // Natural Chinese/English chat command parsing!
  if (/^[123]$/.test(text)) {
    return [{ ...base, type: 'vote', choice: text }];
  }
  if (/^(?:押蓝|买蓝|蓝赢|蓝胜|蓝军赢|蓝军必胜|bet\s+blue|predict\s+blue)$/i.test(text) || /^押\s*蓝/.test(text)) {
    return [{ ...base, type: 'predict', side: 'player' }];
  }
  if (/^(?:押红|买红|红赢|红胜|红军赢|红军必胜|bet\s+red|predict\s+red)$/i.test(text) || /^押\s*红/.test(text)) {
    return [{ ...base, type: 'predict', side: 'enemy' }];
  }
  if (/^(?:空投|召唤|派兵|drop|spawn)/i.test(text)) {
    const unit = ev.unit || detectUnitFromText(text);
    const side = ev.side || detectSideFromText(text);
    return [{ ...base, type: 'drop', ...(side ? { side } : {}), ...(unit ? { unit } : {}), giftValue: 5 }];
  }
  if (/^(?:加油|冲呀|冲啊|冲冲冲|应援|点赞|cheer|hype)/i.test(text) || /(?:蓝军加油|红军加油|蓝方冲|红方冲)/.test(text)) {
    const side = ev.side || detectSideFromText(text);
    return [
      { ...base, type: 'cheer', ...(side ? { side } : {}) },
      { ...base, type: 'chat', text },
    ];
  }
  if (/^(?:关注|已关注|点关注|follow)$/i.test(text)) {
    return [{ ...base, type: 'follow' }];
  }

  // Regular chat (auto-learns #蓝/#红/#最爱/#整活/#护航 preferences & flies as golden VIP bullet!)
  if (!text) return [];
  const unitHint = ev.unit || (/最爱|本命|喜欢|fav/i.test(text) ? detectUnitFromText(text) : null);
  return [{ ...base, type: 'chat', text, ...(unitHint ? { unit: unitHint } : {}) }];
}

export function resolveActiveLiveMatch(manager) {
  const list = manager?.listMatches?.() || [];
  if (!list.length) return null;
  // Prefer newest running match -> newest waiting match -> newest ended match
  const byTimeDesc = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return byTimeDesc.find(m => m.status === 'running')
    || byTimeDesc.find(m => m.status === 'waiting')
    || byTimeDesc[0]
    || null;
}

export function createLivePlatformBridge() {
  let totalIngested = 0;
  const byPlatform = {};
  const recentEvents = [];

  function ingest(manager, payload = {}) {
    const items = Array.isArray(payload?.events) ? payload.events : [payload];
    const requestedId = payload?.matchId || null;
    const targetMatch = requestedId
      ? manager.getMatchRoom(requestedId)
      : (() => {
          const active = resolveActiveLiveMatch(manager);
          return active ? manager.getMatchRoom(active.id) : null;
        })();

    if (!targetMatch) {
      return { ok: false, error: 'No active live match available for danmaku bridge', ingested: 0 };
    }

    const results = [];
    for (const raw of items.slice(0, 20)) {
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
