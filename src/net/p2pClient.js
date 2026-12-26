// 零服务器浏览器直连 WebRTC P2P 锁步联机引擎（零外部依赖，支持 ?p2p= 一键邀请链接与 1v1 / 2v2 人机混编）
// 协议与 LanClient / createLockstepController 100% 对齐：开局同源 seed + seats，局内确定性锁步回合交换与 32 位校验和核验。

const STUN_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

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

export function encodeP2pSignal(prefix, payload) {
  if (prefix !== 'FWP1' && prefix !== 'FWA1') throw new Error('无效信令前缀');
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return `${prefix}:${bytesToBase64Url(bytes)}`;
}

export function extractP2pTokenFromUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (raw.startsWith('FWP1:') || raw.startsWith('FWA1:')) return raw.replace(/\s+/g, '');
  try {
    const u = new URL(raw, 'http://local.invalid');
    const p = u.searchParams.get('p2p');
    if (p) return p.trim();
  } catch { /* ignore */ }
  const m = raw.match(/(FW[PA]1:[A-Za-z0-9_-]+)/);
  return m ? m[1] : raw;
}

export function decodeP2pSignal(rawInput) {
  const token = extractP2pTokenFromUrl(rawInput);
  const idx = token.indexOf(':');
  if (idx <= 0) throw new Error('无效的 P2P 邀请码 / 应答码格式');
  const prefix = token.slice(0, idx);
  if (prefix !== 'FWP1' && prefix !== 'FWA1') throw new Error(`不支持的 P2P 信令版本：${prefix}`);
  const body = token.slice(idx + 1).trim();
  const json = new TextDecoder().decode(base64UrlToBytes(body));
  const payload = JSON.parse(json);
  if (!payload || typeof payload !== 'object' || typeof payload.sdp !== 'string') {
    throw new Error('P2P 信令内容损坏');
  }
  return { prefix, payload };
}

export function buildP2pInviteUrl(offerToken, baseHref = (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://future-war.local/')) {
  const cleanBase = String(baseHref).split('?')[0].split('#')[0];
  return `${cleanBase}?p2p=${encodeURIComponent(offerToken)}`;
}

export function buildP2pSeats(preset = 'coop2v2', hostName = '房主', guestName = '盟友') {
  const h = String(hostName || '房主').slice(0, 18);
  const g = String(guestName || '盟友').slice(0, 18);
  if (preset === 'duel') {
    return [
      { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0, name: h },
      { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0, name: g },
    ];
  }
  if (preset === 'skirmish4') {
    return [
      { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0, name: h },
      { role: 'human', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0, name: g },
      { role: 'ai', difficulty: 'normal', faction: 'player', team: 3, color: 'green', spawn: 0 },
      { role: 'ai', difficulty: 'normal', faction: 'enemy', team: 4, color: 'gold', spawn: 0 },
    ];
  }
  // 默认 coop2v2：2 真人联手 vs 2 名 AI 指挥官
  return [
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'player', spawn: 0, name: h },
    { role: 'human', difficulty: 'normal', faction: 'player', team: 1, color: 'green', spawn: 0, name: g },
    { role: 'ai', difficulty: 'normal', faction: 'enemy', team: 2, color: 'enemy', spawn: 0 },
    { role: 'ai', difficulty: 'hard', faction: 'enemy', team: 2, color: 'orange', spawn: 0 },
  ];
}

// 确定性双端锁步回合配对器（纯逻辑，可在 Node 离线验证双端完全一致）
export function createP2pTurnCombiner({ localSide, peerSide, onTurn, onSyncStatus } = {}) {
  const localTurns = new Map();
  const peerTurns = new Map();
  const localHashes = new Map();
  const peerHashes = new Map();
  let peerDropped = false;
  let takeoverEmitted = false;
  let maxDelivered = -1;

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
    const pc = peerTurns.get(turn) || [];
    localTurns.delete(turn);
    peerTurns.delete(turn);
    const commands = [
      ...lc.map(cmd => [localSide, cmd]),
      ...pc.map(cmd => [peerSide, cmd]),
    ];
    const takeovers = (peerDropped && !takeoverEmitted) ? [peerSide] : [];
    if (takeovers.length) takeoverEmitted = true;
    maxDelivered = turn;
    onTurn?.({ turn, commands, takeovers });
  }

  return {
    submitLocal({ turn, commands = [], checksum = null }) {
      localTurns.set(turn, Array.isArray(commands) ? commands : []);
      if (checksum && typeof checksum.tick === 'number' && checksum.hash) {
        localHashes.set(checksum.tick, checksum.hash);
        checkHash(checksum.tick);
      }
      tryEmit(turn);
    },
    receivePeer({ turn, commands = [], checksum = null }) {
      peerTurns.set(turn, Array.isArray(commands) ? commands : []);
      if (checksum && typeof checksum.tick === 'number' && checksum.hash) {
        peerHashes.set(checksum.tick, checksum.hash);
        checkHash(checksum.tick);
      }
      tryEmit(turn);
    },
    markPeerDropped() {
      peerDropped = true;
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
  constructor(handlers = {}, { createPeerConnection = null } = {}) {
    this.handlers = handlers;
    this.createPeerConnection = createPeerConnection
      || (cfg => (typeof RTCPeerConnection !== 'undefined' ? new RTCPeerConnection(cfg) : null));
    this.pc = null;
    this.dc = null;
    this.state = 'disconnected'; // disconnected | hosting | joining | connected
    this.role = null; // host | guest
    this.name = '指挥官';
    this.peerName = '盟友';
    this.config = { preset: 'coop2v2', map: 'urban', modeKey: 'classic', fund: 5000, limit: 'auto' };
    this.rttMs = null;
    this.syncOk = true;
    this.pingTimer = null;
    this.combiner = null;
    this.inMatch = false;
  }

  setState(next) {
    this.state = next;
    this.handlers.onState?.(next, this);
  }

  async createHostOffer({ name = '指挥官', preset = 'coop2v2', map = 'urban', modeKey = 'classic', fund = 5000, limit = 'auto' } = {}) {
    this.disconnect();
    const pc = this.createPeerConnection(STUN_CONFIG);
    if (!pc) throw new Error('当前浏览器不支持 WebRTC P2P 直连');
    this.pc = pc;
    this.role = 'host';
    this.name = String(name || '指挥官').slice(0, 18);
    this.config = { preset, map, modeKey, fund, limit };
    this.setState('hosting');

    const dc = pc.createDataChannel('future-war-lockstep', { ordered: true });
    this.bindDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitIceGathering(pc);

    const token = encodeP2pSignal('FWP1', {
      sdp: pc.localDescription.sdp,
      hostName: this.name,
      config: this.config,
    });
    return { token, url: buildP2pInviteUrl(token) };
  }

  async acceptOfferCreateAnswer(offerInput, guestName = '盟友') {
    this.disconnect();
    const { prefix, payload } = decodeP2pSignal(offerInput);
    if (prefix !== 'FWP1') throw new Error('请粘贴房主生成的 P2P 邀请码（以 FWP1: 开头）');
    const pc = this.createPeerConnection(STUN_CONFIG);
    if (!pc) throw new Error('当前浏览器不支持 WebRTC P2P 直连');
    this.pc = pc;
    this.role = 'guest';
    this.name = String(guestName || '盟友').slice(0, 18);
    this.peerName = String(payload.hostName || '房主').slice(0, 18);
    if (payload.config) this.config = { ...this.config, ...payload.config };
    this.setState('joining');

    pc.ondatachannel = ev => this.bindDataChannel(ev.channel);

    await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIceGathering(pc);

    const answerToken = encodeP2pSignal('FWA1', {
      sdp: pc.localDescription.sdp,
      guestName: this.name,
    });
    return { answerToken, hostName: this.peerName, config: this.config };
  }

  async applyGuestAnswer(answerInput) {
    if (!this.pc || this.role !== 'host') throw new Error('请先生成房主邀请码');
    const { prefix, payload } = decodeP2pSignal(answerInput);
    if (prefix !== 'FWA1') throw new Error('请粘贴好友返回的应答码（以 FWA1: 开头）');
    this.peerName = String(payload.guestName || '盟友').slice(0, 18);
    await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
    return { guestName: this.peerName };
  }

  bindDataChannel(dc) {
    this.dc = dc;
    dc.onopen = () => {
      this.setState('connected');
      this.sendRaw({ type: 'hello', name: this.name });
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.dc?.readyState === 'open') this.sendRaw({ type: 'ping', t: Date.now() });
      }, 2200);
      this.handlers.onConnected?.(this);
    };
    dc.onmessage = ev => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      this.handleMessage(msg);
    };
    dc.onclose = () => {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      const wasInMatch = this.inMatch;
      if (this.inMatch && this.combiner) {
        this.combiner.markPeerDropped();
      }
      this.setState('disconnected');
      if (wasInMatch) this.handlers.onDisconnect?.();
    };
  }

  handleMessage(msg) {
    if (msg.type === 'ping') {
      this.sendRaw({ type: 'pong', t: msg.t });
      return;
    }
    if (msg.type === 'pong') {
      this.rttMs = Math.max(1, Date.now() - Number(msg.t || Date.now()));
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
      this.beginLocalMatch(msg);
      return;
    }
    if (msg.type === 'turn') {
      this.combiner?.receivePeer(msg);
      return;
    }
    if (msg.type === 'pauseSync') {
      this.handlers.onPauseSync?.({ paused: !!msg.paused, by: msg.by || this.peerName });
      return;
    }
    if (msg.type === 'matchEnd') {
      this.inMatch = false;
      this.combiner = null;
    }
  }

  beginLocalMatch(packet) {
    const localSide = this.role === 'host' ? 'player' : 'enemy';
    const peerSide = this.role === 'host' ? 'enemy' : 'player';
    this.syncOk = true;
    this.inMatch = true;
    this.combiner = createP2pTurnCombiner({
      localSide,
      peerSide,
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
    const seats = buildP2pSeats(this.config.preset, this.name, this.peerName);
    const packet = {
      type: 'matchStart',
      roomCode: 'P2P',
      seed,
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
    this.combiner?.submitLocal(payload);
    return this.sendRaw({ type: 'turn', ...payload });
  }

  sendPause(paused) {
    const info = { paused: !!paused, by: this.name };
    this.sendRaw({ type: 'pauseSync', ...info });
    this.handlers.onPauseSync?.(info);
    return true;
  }

  sendChat(text) {
    const msg = { from: this.name, text: String(text || '').slice(0, 140) };
    this.sendRaw({ type: 'chat', ...msg });
    this.handlers.onChat?.(msg);
    return true;
  }

  sendMatchEnd() {
    this.inMatch = false;
    this.combiner = null;
    return this.sendRaw({ type: 'matchEnd' });
  }

  disconnect() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.inMatch = false;
    this.combiner = null;
    try { this.dc?.close?.(); } catch { /* ignore */ }
    try { this.pc?.close?.(); } catch { /* ignore */ }
    this.dc = null;
    this.pc = null;
    this.rttMs = null;
    this.setState('disconnected');
  }
}
