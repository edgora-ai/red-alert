// L0/L1 Pure Transport — Browser Agent Arena REST + WebSocket Client
// Zero game-specific, simulation, or i18n imports (strictly conforms to ARCH-6).

export function defaultArenaHttpUrl() {
  if (typeof location === 'undefined' || !location.host) return 'http://127.0.0.1:8090';
  if (location.port === '8090') return location.origin;
  if (location.protocol.startsWith('http') && /[?&](?:arena|live)=/.test(location.search || '')) return location.origin;
  return `${location.protocol === 'https:' ? 'https:' : 'http:'}//${location.hostname || '127.0.0.1'}:8090`;
}

export function httpToWsArenaUrl(httpUrl) {
  const clean = String(httpUrl || defaultArenaHttpUrl()).trim().replace(/\/+$/, '');
  if (clean.startsWith('https://')) return `wss://${clean.slice(8)}/ws/arena`;
  if (clean.startsWith('http://')) return `ws://${clean.slice(7)}/ws/arena`;
  if (clean.startsWith('ws://') || clean.startsWith('wss://')) {
    return clean.endsWith('/ws/arena') ? clean : `${clean}/ws/arena`;
  }
  return `ws://${clean}/ws/arena`;
}

export class ArenaClient {
  constructor(baseUrl = defaultArenaHttpUrl(), handlers = {}, opts = {}) {
    this.baseUrl = String(baseUrl || defaultArenaHttpUrl()).trim().replace(/\/+$/, '');
    this.handlers = handlers;
    this.ws = null;
    this.wsState = 'disconnected';
    this.pingTimer = null;
    this.rttMs = null;
    this.lastPongAt = 0;
    this.staleTimeoutMs = Math.max(4000, Number(opts.staleTimeoutMs) || 18000);
    this.pingIntervalMs = Math.max(500, Number(opts.pingIntervalMs) || 2500);
  }

  setBaseUrl(url) {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (clean) this.baseUrl = clean;
  }

  async request(path, opts = {}) {
    const timeoutMs = opts.timeoutMs === 0 ? 0 : (Number(opts.timeoutMs) || 8000);
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: timeoutMs > 0 && typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async health() {
    return this.request('/api/arena/health', { timeoutMs: 2500 });
  }

  async listGames() {
    const data = await this.request('/api/arena/games', { timeoutMs: 3000 });
    return data.games || [];
  }

  async listMatches() {
    const data = await this.request('/api/arena/matches', { timeoutMs: 3000 });
    return data.matches || [];
  }

  async createMatch(opts = {}) {
    return this.request('/api/arena/matches', { method: 'POST', body: opts, timeoutMs: 5000 });
  }

  async getMatch(matchId) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}`, { timeoutMs: 3000 });
  }

  async joinSeat(matchId, opts = {}) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}/join`, {
      method: 'POST',
      body: opts,
      timeoutMs: 4000,
    });
  }

  async startMatch(matchId) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}/start`, {
      method: 'POST',
      timeoutMs: 4000,
    });
  }

  async controlMatch(matchId, payload) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}/control`, {
      method: 'POST',
      body: payload,
      timeoutMs: 4000,
    });
  }

  subscribeMatch(matchId, { side = null, claimHuman = false, name = 'Human Commander', onSync, onBundle, onAnchorVoice, onError, onClose, onRtt } = {}) {
    this.disconnectWs();
    if (typeof WebSocket === 'undefined') {
      const en = this.handlers.isEn ? this.handlers.isEn() : true;
      onError?.(en ? 'WebSocket unavailable' : '当前浏览器不支持 WebSocket');
      return;
    }
    const wsUrl = httpToWsArenaUrl(this.baseUrl);
    this.wsState = 'connecting';
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      this.wsState = 'disconnected';
      onError?.(err.message || 'WebSocket connection failed');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastPongAt = Date.now();
      this.wsState = 'connected';
      this.sendWs({ type: 'subscribe', matchId, side, claimHuman: !!claimHuman, name });
      this.pingTimer = setInterval(() => {
        if (this.ws?.readyState !== 1) return;
        if (this.lastPongAt > 0 && (Date.now() - this.lastPongAt) > this.staleTimeoutMs) {
          try { this.ws.close(); } catch { /* ignore */ }
          return;
        }
        this.sendWs({ type: 'ping', t: Date.now() });
      }, this.pingIntervalMs);
      this.pingTimer?.unref?.();
    };

    ws.onmessage = ev => {
      if (this.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      this.lastPongAt = Date.now();
      if (msg.type === 'pong') {
        this.rttMs = Math.max(1, Date.now() - Number(msg.t || Date.now()));
        onRtt?.(this.rttMs);
        return;
      }
      if (msg.type === 'arena_sync') {
        onSync?.(msg);
        return;
      }
      if (msg.type === 'arena_bundle') {
        onBundle?.(msg);
        return;
      }
      if (msg.type === 'anchor_voice') {
        onAnchorVoice?.(msg);
        return;
      }
      if (msg.type === 'arena_error') {
        onError?.(msg.message || 'Arena error');
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      const en = this.handlers.isEn ? this.handlers.isEn() : true;
      onError?.(en ? 'Arena WebSocket connection error' : 'Agent 对战服务器连接异常');
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.ws = null;
      this.wsState = 'disconnected';
      onClose?.();
    };
  }

  sendCommand(side, cmd) {
    this.sendWs({ type: 'arena_cmd', side, cmd });
  }

  sendControl(payload) {
    this.sendWs({ type: 'arena_control', ...payload });
  }

  sendAudienceEvent(matchId, payload) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}/audience`, {
      method: 'POST',
      body: payload,
    });
  }

  speakAnchor(matchId, payload) {
    return this.request(`/api/arena/matches/${encodeURIComponent(matchId)}/anchor`, {
      method: 'POST',
      body: payload,
    });
  }

  listViewers(sortBy = 'loyalty', limit = 24) {
    return this.request(`/api/arena/viewers?sort=${encodeURIComponent(sortBy)}&limit=${limit}`);
  }

  sendWs(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  disconnectWs() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch { /* ignore */ }
    }
    this.wsState = 'disconnected';
  }
}
