// L0/L1 Pure Multiplayer Transport — Serverless WebRTC P2P Lockstep Client
// Zero game-specific or i18n imports; configurable protocol prefixes, channel label, side IDs,
// seat builder & optional `handlers.isEn` for localized UI errors.

const STUN_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/**
 * Parse a comma-separated STUN/TURN server list into RTCPeerConnection `iceServers`.
 * Supports `stun:host:port`, `turn:host:port`, and `turn:user:pass@host:port` / `turns:user:pass@host:port`.
 */
export function parseIceServersConfig(raw) {
  if (Array.isArray(raw)) {
    return raw.filter(s => s && (typeof s.urls === 'string' || Array.isArray(s.urls)));
  }
  const str = String(raw || '').trim();
  if (!str) return [];
  const out = [];
  for (const token of str.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = token.match(/^(stuns?|turns?):(?:([^:@]+):([^@]+)@)?(.+)$/i);
    if (!m) continue;
    const [, scheme, username, credential, rest] = m;
    const entry = { urls: `${scheme.toLowerCase()}:${rest}` };
    if (username !== undefined && credential !== undefined) {
      entry.username = decodeURIComponent(username);
      entry.credential = decodeURIComponent(credential);
    }
    out.push(entry);
  }
  return out;
}

const VALID_PREFIX_RE = /^[A-Z0-9]{2,8}$/;
const DEFAULT_OFFER_PREFIX = 'FWP1';
const DEFAULT_ANSWER_PREFIX = 'FWA1';

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function encodeP2pSignal(prefix, payload, { allowedPrefixes = null } = {}) {
  const ok = Array.isArray(allowedPrefixes)
    ? allowedPrefixes.includes(prefix)
    : VALID_PREFIX_RE.test(String(prefix || ''));
  if (!ok) throw new Error(`Invalid P2P signaling prefix: ${prefix}`);
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return `${prefix}:${bytesToBase64Url(bytes)}`;
}

export function extractP2pTokenFromUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^[A-Z0-9]{2,8}:[A-Za-z0-9_-]+$/.test(raw.replace(/\s+/g, ''))) {
    return raw.replace(/\s+/g, '');
  }
  try {
    const u = new URL(raw, 'http://local.invalid');
    const p = u.searchParams.get('p2p');
    if (p) return p.trim();
  } catch { /* ignore */ }
  const m = raw.match(/([A-Z0-9]{2,8}:[A-Za-z0-9_-]+)/);
  return m ? m[1] : raw;
}

export function decodeP2pSignal(rawInput, { allowedPrefixes = [DEFAULT_OFFER_PREFIX, DEFAULT_ANSWER_PREFIX] } = {}) {
  const token = extractP2pTokenFromUrl(rawInput);
  const idx = token.indexOf(':');
  if (idx <= 0) throw new Error('Invalid P2P invite / answer token format');
  const prefix = token.slice(0, idx);
  const valid = Array.isArray(allowedPrefixes)
    ? allowedPrefixes.includes(prefix)
    : VALID_PREFIX_RE.test(prefix);
  if (!valid) throw new Error(`Unsupported P2P signaling version: ${prefix}`);
  const body = token.slice(idx + 1).trim();
  const json = new TextDecoder().decode(base64UrlToBytes(body));
  const payload = JSON.parse(json);
  if (!payload || typeof payload !== 'object' || typeof payload.sdp !== 'string') {
    throw new Error('Corrupted P2P signaling payload');
  }
  return { prefix, payload };
}

export function buildP2pInviteUrl(
  offerToken,
  baseHref = (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://rts.local/'),
  { nativeHost = null, nativeScheme = null } = {},
) {
  const rawBase = (nativeHost && nativeScheme && String(baseHref).includes(nativeHost)) ? String(nativeScheme) : String(baseHref);
  const cleanBase = rawBase.split('?')[0].split('#')[0];
  return `${cleanBase}?p2p=${encodeURIComponent(offerToken)}`;
}

/**
 * Default 2-player / 4-player P2P seat preset builder.
 * Games with custom faction IDs pass their own `seatBuilder` into `new P2pClient(handlers, { seatBuilder })`.
 */
export function buildP2pSeats(preset = 'coop2v2', hostName = 'Host', guestName = 'Guest', {
  primaryFaction = 'player',
  secondaryFaction = 'enemy',
} = {}) {
  const h = String(hostName || 'Host').slice(0, 18);
  const g = String(guestName || 'Guest').slice(0, 18);
  if (preset === 'duel') {
    return [
      { role: 'human', difficulty: 'normal', faction: primaryFaction, team: 1, color: primaryFaction, spawn: 0, name: h },
      { role: 'human', difficulty: 'normal', faction: secondaryFaction, team: 2, color: secondaryFaction, spawn: 0, name: g },
    ];
  }
  if (preset === 'skirmish4') {
    return [
      { role: 'human', difficulty: 'normal', faction: primaryFaction, team: 1, color: primaryFaction, spawn: 0, name: h },
      { role: 'human', difficulty: 'normal', faction: secondaryFaction, team: 2, color: secondaryFaction, spawn: 0, name: g },
      { role: 'ai', difficulty: 'normal', faction: primaryFaction, team: 3, color: 'green', spawn: 0 },
      { role: 'ai', difficulty: 'normal', faction: secondaryFaction, team: 4, color: 'gold', spawn: 0 },
    ];
  }
  return [
    { role: 'human', difficulty: 'normal', faction: primaryFaction, team: 1, color: primaryFaction, spawn: 0, name: h },
    { role: 'human', difficulty: 'normal', faction: primaryFaction, team: 1, color: 'green', spawn: 0, name: g },
    { role: 'ai', difficulty: 'normal', faction: secondaryFaction, team: 2, color: secondaryFaction, spawn: 0 },
    { role: 'ai', difficulty: 'hard', faction: secondaryFaction, team: 2, color: 'orange', spawn: 0 },
  ];
}

// Deterministic two-peer lockstep turn combiner: always emits commands in canonical side order
// so Host and Guest produce 100% identical turn packets independent of which side is local.
export function createP2pTurnCombiner({ localSide, peerSide, sideOrder = null, onTurn, onSyncStatus } = {}) {
  const localTurns = new Map();
  const peerTurns = new Map();
  const localHashes = new Map();
  const peerHashes = new Map();
  let peerDropped = false;
  let takeoverEmitted = false;
  let maxDelivered = -1;

  const orderIndex = side => {
    if (Array.isArray(sideOrder) && sideOrder.length) {
      const idx = sideOrder.indexOf(side);
      if (idx >= 0) return idx;
    }
    return null;
  };

  function compareSide(a, b) {
    const ia = orderIndex(a);
    const ib = orderIndex(b);
    if (ia !== null && ib !== null) return ia - ib;
    return String(a).localeCompare(String(b));
  }

  function checkHash(tick) {
    if (!localHashes.has(tick) || !peerHashes.has(tick)) return;
    const ok = localHashes.get(tick) === peerHashes.get(tick);
    localHashes.delete(tick);
    peerHashes.delete(tick);
    onSyncStatus?.({ ok, tick });
  }

  function tryEmit(turn) {
    if (turn <= maxDelivered) return;
    if (!localTurns.has(turn)) return;
    if (!peerDropped && !peerTurns.has(turn)) return;
    const lc = localTurns.get(turn) || [];
    const pc = peerDropped ? [] : (peerTurns.get(turn) || []);
    localTurns.delete(turn);
    peerTurns.delete(turn);
    const localFirst = compareSide(localSide, peerSide) <= 0;
    const commands = localFirst
      ? [...lc.map(cmd => [localSide, cmd]), ...pc.map(cmd => [peerSide, cmd])]
      : [...pc.map(cmd => [peerSide, cmd]), ...lc.map(cmd => [localSide, cmd])];
    const takeovers = (peerDropped && !takeoverEmitted) ? [peerSide] : [];
    if (takeovers.length) takeoverEmitted = true;
    maxDelivered = turn;
    onTurn?.({ turn, commands, takeovers });
  }

  function pruneHashes(map) {
    if (map.size <= 64) return;
    const keys = [...map.keys()].sort((a, b) => a - b);
    for (let i = 0; i < keys.length - 32; i++) map.delete(keys[i]);
  }

  return {
    submitLocal({ turn, commands = [], checksum = null }) {
      localTurns.set(turn, Array.isArray(commands) ? commands : []);
      if (!peerDropped && checksum && typeof checksum.tick === 'number' && checksum.hash) {
        localHashes.set(checksum.tick, checksum.hash);
        checkHash(checksum.tick);
        pruneHashes(localHashes);
      }
      tryEmit(turn);
    },
    receivePeer({ turn, commands = [], checksum = null }) {
      if (peerDropped) return;
      peerTurns.set(turn, Array.isArray(commands) ? commands : []);
      if (checksum && typeof checksum.tick === 'number' && checksum.hash) {
        peerHashes.set(checksum.tick, checksum.hash);
        checkHash(checksum.tick);
        pruneHashes(peerHashes);
      }
      tryEmit(turn);
    },
    markPeerDropped() {
      peerDropped = true;
      localHashes.clear();
      peerHashes.clear();
      const pending = [...localTurns.keys()].sort((a, b) => a - b);
      for (const t of pending) tryEmit(t);
    },
  };
}

function waitIceGathering(pc, timeoutMs = 2600) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      pc.removeEventListener?.('icegatheringstatechange', onChange);
      clearTimeout(timer);
      resolve();
    };
    const onChange = () => { if (pc.iceGatheringState === 'complete') finish(); };
    pc.addEventListener?.('icegatheringstatechange', onChange);
    const timer = setTimeout(finish, timeoutMs);
  });
}

export class P2pClient {
  constructor(handlers = {}, {
    createPeerConnection = null,
    offerPrefix = DEFAULT_OFFER_PREFIX,
    answerPrefix = DEFAULT_ANSWER_PREFIX,
    channelLabel = 'rts-lockstep',
    hostSide = 'player',
    guestSide = 'enemy',
    defaultConfig = null,
    seatBuilder = buildP2pSeats,
    defaultHostName = 'Host',
    defaultGuestName = 'Guest',
    iceServers = null,
    nativeHost = null,
    nativeScheme = null,
    commandFilter = null,
    pongTimeoutMs = 10000,
  } = {}) {
    this.handlers = handlers;
    this.createPeerConnection = createPeerConnection
      || (cfg => (typeof RTCPeerConnection !== 'undefined' ? new RTCPeerConnection(cfg) : null));
    const parsedIce = iceServers ? parseIceServersConfig(iceServers) : [];
    this.iceConfig = parsedIce.length ? { iceServers: parsedIce } : STUN_CONFIG;
    this.nativeHost = nativeHost;
    this.nativeScheme = nativeScheme;
    this.commandFilter = typeof commandFilter === 'function' ? commandFilter : null;
    this.pongTimeoutMs = Math.max(4000, Number(pongTimeoutMs) || 10000);
    this.lastPongAt = 0;
    this.offerPrefix = offerPrefix;
    this.answerPrefix = answerPrefix;
    this.channelLabel = channelLabel;
    this.hostSide = hostSide;
    this.guestSide = guestSide;
    this.seatBuilder = seatBuilder;
    this.defaultHostName = defaultHostName;
    this.defaultGuestName = defaultGuestName;
    this.pc = null;
    this.dc = null;
    this.state = 'disconnected'; // disconnected | hosting | joining | connected
    this.role = null; // host | guest
    this.name = defaultHostName;
    this.peerName = defaultGuestName;
    this.config = defaultConfig
      ? { ...defaultConfig }
      : { preset: 'coop2v2', map: 'standard', modeKey: 'classic', fund: 5000, limit: 'auto' };
    this.rttMs = null;
    this.syncOk = true;
    this.pingTimer = null;
    this.combiner = null;
    this.inMatch = false;
  }

  _msg(enText, zhText) {
    const en = this.handlers.isEn ? this.handlers.isEn() : true;
    return en ? enText : zhText;
  }

  setState(next) {
    this.state = next;
    this.handlers.onState?.(next, this);
  }

  async createHostOffer(opts = {}) {
    this.disconnect();
    const pc = this.createPeerConnection(this.iceConfig);
    if (!pc) throw new Error(this._msg('WebRTC P2P is not supported in this browser', '当前浏览器不支持 WebRTC P2P 直连'));
    this.pc = pc;
    this.role = 'host';
    const { name, ...cfgRest } = opts;
    this.name = String(name || this.defaultHostName).slice(0, 18);
    this.config = { ...this.config, ...cfgRest };
    this.setState('hosting');

    const dc = pc.createDataChannel(this.channelLabel, { ordered: true });
    this._bindPeerConnection(pc);
    this.bindDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitIceGathering(pc);
    if (this.pc !== pc) throw new Error('P2P session cancelled');

    const token = encodeP2pSignal(this.offerPrefix, {
      sdp: pc.localDescription.sdp,
      hostName: this.name,
      config: this.config,
    }, { allowedPrefixes: [this.offerPrefix] });
    return { token, url: buildP2pInviteUrl(token, undefined, { nativeHost: this.nativeHost, nativeScheme: this.nativeScheme }) };
  }

  async acceptOfferCreateAnswer(offerInput, guestName = this.defaultGuestName) {
    this.disconnect();
    const { prefix, payload } = decodeP2pSignal(offerInput, {
      allowedPrefixes: [this.offerPrefix, this.answerPrefix],
    });
    if (prefix !== this.offerPrefix) {
      throw new Error(this._msg(
        `Paste the host P2P invite token (starting with ${this.offerPrefix}:)`,
        `请粘贴房主生成的 P2P 邀请码（以 ${this.offerPrefix}: 开头）`,
      ));
    }
    const pc = this.createPeerConnection(this.iceConfig);
    if (!pc) throw new Error(this._msg('WebRTC P2P is not supported in this browser', '当前浏览器不支持 WebRTC P2P 直连'));
    this.pc = pc;
    this.role = 'guest';
    this.name = String(guestName || this.defaultGuestName).slice(0, 18);
    this.peerName = String(payload.hostName || this.defaultHostName).slice(0, 18);
    if (payload.config) this.config = { ...this.config, ...payload.config };
    this.setState('joining');

    this._bindPeerConnection(pc);
    pc.ondatachannel = ev => {
      if (this.pc !== pc) return;
      this.bindDataChannel(ev.channel);
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIceGathering(pc);
    if (this.pc !== pc) throw new Error('P2P session cancelled');

    const answerToken = encodeP2pSignal(this.answerPrefix, {
      sdp: pc.localDescription.sdp,
      guestName: this.name,
    }, { allowedPrefixes: [this.answerPrefix] });
    return { answerToken, hostName: this.peerName, config: this.config };
  }

  async applyGuestAnswer(answerInput) {
    if (!this.pc || this.role !== 'host') {
      throw new Error(this._msg('Create a host invite first', '请先生成房主邀请码'));
    }
    const { prefix, payload } = decodeP2pSignal(answerInput, {
      allowedPrefixes: [this.offerPrefix, this.answerPrefix],
    });
    if (prefix !== this.answerPrefix) {
      throw new Error(this._msg(
        `Paste the peer answer token (starting with ${this.answerPrefix}:)`,
        `请粘贴好友返回的应答码（以 ${this.answerPrefix}: 开头）`,
      ));
    }
    this.peerName = String(payload.guestName || this.defaultGuestName).slice(0, 18);
    await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
    return { guestName: this.peerName };
  }

  _bindPeerConnection(pc) {
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') {
        this._handleLinkClosed();
      }
    };
  }

  _handleLinkClosed() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    const dc = this.dc;
    const pc = this.pc;
    this.dc = null;
    this.pc = null;
    this.rttMs = null;
    if (dc) {
      dc.onopen = dc.onmessage = dc.onerror = dc.onclose = null;
      try { dc.close?.(); } catch { /* ignore */ }
    }
    if (pc) {
      pc.onicecandidate = pc.ondatachannel = pc.onconnectionstatechange = null;
      try { pc.close?.(); } catch { /* ignore */ }
    }
    const wasInMatch = this.inMatch;
    let aiTakeover = false;
    if (this.inMatch && this.combiner) {
      this.combiner.markPeerDropped();
      aiTakeover = true;
    }
    this.inMatch = false;
    this.setState('disconnected');
    if (wasInMatch) this.handlers.onDisconnect?.({ aiTakeover });
  }

  bindDataChannel(dc) {
    this.dc = dc;
    dc.onopen = () => {
      if (this.dc !== dc) return;
      this.setState('connected');
      this.sendRaw({ type: 'hello', name: this.name });
      this.lastPongAt = Date.now();
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.inMatch && this.lastPongAt && (Date.now() - this.lastPongAt) > this.pongTimeoutMs) {
          this._handleLinkClosed();
          return;
        }
        if (this.dc?.readyState === 'open') this.sendRaw({ type: 'ping', t: Date.now() });
      }, 2200);
      this.pingTimer?.unref?.();
      this.handlers.onConnected?.(this);
    };
    dc.onmessage = ev => {
      if (this.dc !== dc) return;
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      this.handleMessage(msg);
    };
    dc.onerror = () => {
      if (this.dc !== dc) return;
      if (dc.readyState === 'closed') this._handleLinkClosed();
    };
    dc.onclose = () => {
      if (this.dc !== dc) return;
      this._handleLinkClosed();
    };
  }

  handleMessage(msg) {
    this.lastPongAt = Date.now();
    if (msg.type === 'ping') {
      this.sendRaw({ type: 'pong', t: msg.t });
      return;
    }
    if (msg.type === 'pong') {
      this.lastPongAt = Date.now();
      this.rttMs = Math.max(1, this.lastPongAt - Number(msg.t || this.lastPongAt));
      this.handlers.onRtt?.(this.rttMs);
      return;
    }
    if (msg.type === 'hello') {
      if (msg.name) this.peerName = String(msg.name).slice(0, 18);
      this.handlers.onPeerInfo?.({ peerName: this.peerName, config: this.config });
      return;
    }
    if (msg.type === 'chat') {
      this.handlers.onChat?.({ from: msg.from || this.peerName, text: String(msg.text || '') });
      return;
    }
    if (msg.type === 'matchStart') {
      if (this.state !== 'connected' || this.inMatch || this.role !== 'guest') return;
      this.beginLocalMatch(msg);
      return;
    }
    if (msg.type === 'turn') {
      const rawCmds = Array.isArray(msg.commands) ? msg.commands : [];
      const safeCmds = rawCmds
        .filter(c => c && (!this.commandFilter || this.commandFilter(c.type)))
        .map(c => { const { force: _f, ...safe } = c; return safe; });
      this.combiner?.receivePeer({ ...msg, commands: safeCmds });
      return;
    }
    if (msg.type === 'pauseSync') {
      if (!this.inMatch) return;
      this.handlers.onPauseSync?.({ paused: !!msg.paused, by: msg.by || this.peerName });
      return;
    }
    if (msg.type === 'matchEnd') {
      if (this.inMatch && this.combiner) {
        this.combiner.markPeerDropped();
        this.inMatch = false;
        this.handlers.onDisconnect?.({ aiTakeover: true, peerLeft: true });
      } else {
        this.inMatch = false;
        this.combiner = null;
      }
    }
  }

  beginLocalMatch(packet) {
    const hSide = packet.hostSide || this.hostSide;
    const gSide = packet.guestSide || this.guestSide;
    const localSide = this.role === 'host' ? hSide : gSide;
    const peerSide = this.role === 'host' ? gSide : hSide;
    this.syncOk = true;
    this.inMatch = true;
    this.lastPongAt = Date.now();
    this.combiner = createP2pTurnCombiner({
      localSide,
      peerSide,
      sideOrder: [hSide, gSide],
      onTurn: pkt => this.handlers.onTurn?.(pkt),
      onSyncStatus: info => {
        this.syncOk = !!info.ok;
        this.handlers.onSyncStatus?.(info);
      },
    });
    this.handlers.onMatchStart?.({
      roomCode: packet.roomCode || 'P2P',
      seed: packet.seed,
      config: { ...packet.config, seed: packet.seed, seats: packet.seats, allowMultiHuman: true },
      seats: packet.seats,
      localSide,
    });
  }

  startMatch(seed = ((Date.now() ^ 0x5f3759df) >>> 0) % 900000 + 100000) {
    if (this.role !== 'host' || this.dc?.readyState !== 'open') return false;
    const seats = this.seatBuilder(this.config.preset, this.name, this.peerName);
    const packet = {
      type: 'matchStart',
      roomCode: 'P2P',
      seed,
      hostSide: this.hostSide,
      guestSide: this.guestSide,
      config: { ...this.config },
      seats,
    };
    this.sendRaw(packet);
    this.beginLocalMatch(packet);
    return true;
  }

  sendRaw(obj) {
    if (this.dc?.readyState === 'open') {
      this.dc.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  sendTurn(payload) {
    if (!this.combiner) return;
    this.sendRaw({ type: 'turn', ...payload });
    this.combiner.submitLocal(payload);
  }

  sendChat(text) {
    const clean = String(text || '').trim().slice(0, 120);
    if (!clean) return;
    this.sendRaw({ type: 'chat', from: this.name, text: clean });
    this.handlers.onChat?.({ from: this.name, text: clean });
  }

  sendPause(paused) {
    const next = !!paused;
    this.sendRaw({ type: 'pauseSync', paused: next, by: this.name });
    this.handlers.onPauseSync?.({ paused: next, by: this.name });
  }

  sendMatchEnd() {
    this.inMatch = false;
    this.combiner = null;
    this.sendRaw({ type: 'matchEnd' });
  }

  disconnect() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    const oldDc = this.dc;
    const oldPc = this.pc;
    this.dc = null;
    this.pc = null;
    this.combiner = null;
    this.inMatch = false;
    this.role = null;
    this.rttMs = null;
    if (oldDc) {
      oldDc.onopen = oldDc.onmessage = oldDc.onerror = oldDc.onclose = null;
      try { oldDc.close?.(); } catch { /* ignore */ }
    }
    if (oldPc) {
      oldPc.ondatachannel = oldPc.onconnectionstatechange = null;
      try { oldPc.close?.(); } catch { /* ignore */ }
    }
    this.setState('disconnected');
  }
}
