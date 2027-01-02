// L0/L1 Pure Multiplayer Transport — Browser LAN WebSocket Client
// Zero game-specific or i18n imports; supports injected `handlers.isEn` for localized errors.

export function defaultLanWsUrl({ nativeHost = null, fallbackNativeUrl = 'ws://localhost:8080/ws' } = {}) {
  if (typeof location === 'undefined' || !location.host) return 'ws://localhost:8080/ws';
  if (nativeHost && location.host === nativeHost) return fallbackNativeUrl;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

export class LanClient {
  constructor(handlers = {}, opts = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.state = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
    this.clientId = null;
    this.name = 'Commander';
    this.url = defaultLanWsUrl();
    this.lanUrls = [];
    this.rooms = [];
    this.room = null;
    this.rttMs = null;
    this.syncOk = true;
    this.pingTimer = null;
    this.lastPongAt = 0;
    this.staleTimeoutMs = Math.max(4000, Number(opts.staleTimeoutMs) || 18000);
    this.pingIntervalMs = Math.max(500, Number(opts.pingIntervalMs) || 2500);
  }

  setState(next) {
    this.state = next;
    this.handlers.onState?.(next, this);
  }

  connect(url = this.url, name = this.name) {
    this.disconnect();
    this.url = (url || defaultLanWsUrl()).trim();
    if (name?.trim()) this.name = name.trim().slice(0, 18);
    if (typeof WebSocket === 'undefined') {
      const en = this.handlers.isEn ? this.handlers.isEn() : true;
      this.handlers.onError?.(en ? 'WebSocket is not supported in this environment' : '当前环境不支持 WebSocket');
      return;
    }
    this.setState('connecting');
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      this.setState('disconnected');
      const en = this.handlers.isEn ? this.handlers.isEn() : true;
      this.handlers.onError?.(err.message || (en ? 'Cannot connect to LAN host' : '无法连接局域网主机'));
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastPongAt = Date.now();
      this.setState('connected');
      this.send({ type: 'hello', name: this.name });
      this.pingTimer = setInterval(() => {
        if (this.ws?.readyState !== 1) return;
        if (this.lastPongAt > 0 && (Date.now() - this.lastPongAt) > this.staleTimeoutMs) {
          try { this.ws.close(); } catch { /* ignore */ }
          return;
        }
        this.send({ type: 'ping', t: Date.now() });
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
        this.handlers.onRtt?.(this.rttMs);
        return;
      }
      if (msg.type === 'welcome') {
        this.clientId = msg.clientId;
        this.name = msg.name || this.name;
        this.lanUrls = msg.lanUrls || [];
        this.rooms = msg.rooms || [];
        this.handlers.onWelcome?.(msg);
        this.handlers.onRooms?.(this.rooms);
        return;
      }
      if (msg.type === 'rooms') {
        this.rooms = msg.rooms || [];
        this.handlers.onRooms?.(this.rooms);
        return;
      }
      if (msg.type === 'roomState') {
        this.room = msg.room;
        this.handlers.onRoom?.(this.room);
        return;
      }
      if (msg.type === 'leftRoom') {
        this.room = null;
        this.rooms = msg.rooms || this.rooms;
        this.handlers.onRoom?.(null);
        this.handlers.onRooms?.(this.rooms);
        if (msg.reason) this.handlers.onError?.(msg.reason);
        return;
      }
      if (msg.type === 'chat') {
        if (this.room) {
          this.room.chat = [...(this.room.chat || []), msg].slice(-30);
        }
        this.handlers.onChat?.(msg);
        return;
      }
      if (msg.type === 'matchStart') {
        this.syncOk = true;
        this.handlers.onMatchStart?.(msg);
        return;
      }
      if (msg.type === 'turn') {
        this.handlers.onTurn?.(msg);
        return;
      }
      if (msg.type === 'syncStatus') {
        this.syncOk = !!msg.ok;
        this.handlers.onSyncStatus?.(msg);
        return;
      }
      if (msg.type === 'pauseSync') {
        this.handlers.onPauseSync?.(msg);
        return;
      }
      if (msg.type === 'error') {
        const en = this.handlers.isEn ? this.handlers.isEn() : true;
        this.handlers.onError?.(msg.message || (en ? 'LAN operation failed' : '局域网操作失败'));
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      const en = this.handlers.isEn ? this.handlers.isEn() : true;
      this.handlers.onError?.(en ? 'Cannot connect to LAN host' : '无法连接局域网主机（请先运行 npm run lan）');
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.ws = null;
      this.room = null;
      this.setState('disconnected');
      this.handlers.onDisconnect?.();
    };
  }

  disconnect() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch { /* ignore */ }
    }
    this.room = null;
    this.clientId = null;
    this.setState('disconnected');
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  listRooms() { return this.send({ type: 'listRooms' }); }
  createRoom(preset = 'duel', name = this.name) { return this.send({ type: 'createRoom', preset, name }); }
  joinRoom(code, name = this.name) { return this.send({ type: 'joinRoom', code, name }); }
  leaveRoom() { return this.send({ type: 'leaveRoom' }); }
  updateSeat(index, patch) { return this.send({ type: 'updateSeat', index, patch }); }
  addSeat(kind = 'ai', difficulty = 'normal') { return this.send({ type: 'addSeat', kind, difficulty }); }
  removeSeat(index) { return this.send({ type: 'removeSeat', index }); }
  updateConfig(patch) { return this.send({ type: 'updateConfig', patch }); }
  toggleReady() { return this.send({ type: 'toggleReady' }); }
  sendChat(text) { return this.send({ type: 'chat', text }); }
  startMatch(seed = null) { return this.send({ type: 'startMatch', ...(seed ? { seed } : {}) }); }
  sendTurn(payload) { return this.send({ type: 'turn', ...payload }); }
  sendPause(paused) { return this.send({ type: 'pauseToggle', paused: !!paused }); }
  sendMatchEnd(earlyLeave = false) {
    return this.send({ type: 'matchEnd', earlyLeave: !!earlyLeave, matchOver: !earlyLeave });
  }
}
