// PR #20 局域网联机房间弹窗控制器（建房/扫房/混编真人与 AI 机器人/战前聊天/邀请链接与顶栏状态）

import { LanClient, defaultLanWsUrl } from '../net/lanClient.js';
import { P2pClient } from '../net/p2pClient.js';
import { isPlayerAllowedCommand } from '../sim/commandHandlers.js';
import { createStorageAdapter } from '../platform/storage.js';
import { copyToClipboard, shareNative, nativeDeepLinkBase } from '../platform/runtime.js';
import { PAINTS } from '../sim/roster.js';
import { isEn } from '../i18n/i18n.js';
import { escapeHtml as esc } from './html.js';

const PAINT_KEYS = Object.keys(PAINTS);
const MAP_NAMES = {
  standard: ['工业矿区', 'Industrial Ore'],
  river: ['晨雾河谷', 'Misty River'],
  maze: ['玄武峡谷', 'Basalt Canyon'],
  plains: ['战火草原', 'War Plains'],
  urban: ['废墟都市', 'Urban Ruins'],
  arctic: ['雪原要塞', 'Arctic Citadel'],
};
const MODE_NAMES = {
  classic: ['经典歼灭', 'Classic'],
  apex: ['机甲决战', 'Apex Mechs'],
  blitz: ['闪电战', 'Blitz'],
  fast: ['闪电战', 'Blitz'],
  rift: ['星核争夺', 'Star Rift'],
};

export function updateLanHudBadge(el, { active, rttMs, waiting, syncOk, roomCode }) {
  if (!el) return;
  el.hidden = !active;
  if (!active) return;
  const en = isEn();
  const ping = rttMs != null ? `${rttMs}ms` : '--ms';
  el.classList.toggle('wait', !!waiting && syncOk);
  el.classList.toggle('err', !syncOk);
  if (!syncOk) {
    el.textContent = en ? `⚠ LAN DESYNC · ${roomCode || ''}` : `⚠ 帧同步异常 · ${roomCode || ''}`;
  } else if (waiting) {
    el.textContent = en ? `⏳ LAN SYNCING · ${ping}` : `⏳ 等待联机同步 · ${ping}`;
  } else {
    el.textContent = en ? `🌐 LAN · ${ping} · SYNC` : `🌐 局域网 · ${ping} · 同步`;
  }
}

export function setupLanLobby({ onMatchStart, onTurn, onSyncStatus, onPauseSync, onChatInGame, onDisconnect } = {}) {
  const dialog = document.getElementById('lanDialog');
  const dot = document.getElementById('lanConnDot');
  const statusEl = document.getElementById('lanConnStatus');
  const urlInp = document.getElementById('lanServerUrl');
  const connectBtn = document.getElementById('lanConnectBtn');
  const homeView = document.getElementById('lanHomeView');
  const roomView = document.getElementById('lanRoomView');
  const nickInp = document.getElementById('lanNickInput');
  const joinCodeInp = document.getElementById('lanJoinCode');
  const joinBtn = document.getElementById('lanJoinBtn');
  const refreshBtn = document.getElementById('lanRefreshBtn');
  const roomsList = document.getElementById('lanRoomsList');
  const codeEl = document.getElementById('lanRoomCode');
  const copyUrlBtn = document.getElementById('lanCopyUrlBtn');
  const leaveBtn = document.getElementById('lanLeaveBtn');
  const mapSel = document.getElementById('lanMapSel');
  const modeSel = document.getElementById('lanModeSel');
  const fundSel = document.getElementById('lanFundSel');
  const limitSel = document.getElementById('lanLimitSel');
  const seatRows = document.getElementById('lanSeatRows');
  const hostSeatTools = document.getElementById('lanHostSeatTools');
  const addBotBtn = document.getElementById('lanAddBotBtn');
  const addOpenBtn = document.getElementById('lanAddOpenBtn');
  const chatLog = document.getElementById('lanChatLog');
  const chatInp = document.getElementById('lanChatInput');
  const chatSendBtn = document.getElementById('lanChatSendBtn');
  const readyBtn = document.getElementById('lanReadyBtn');
  const startBtn = document.getElementById('lanStartBtn');
  const msgEl = document.getElementById('lanMsg');
  const tabP2p = document.getElementById('lanTabP2p');
  const tabWs = document.getElementById('lanTabWs');
  const p2pPane = document.getElementById('lanP2pPane');
  const wsPane = document.getElementById('lanWsPane');
  const p2pPresetSel = document.getElementById('p2pPresetSel');
  const p2pMapSel = document.getElementById('p2pMapSel');
  const p2pModeSel = document.getElementById('p2pModeSel');
  const p2pStatus = document.getElementById('p2pStatus');
  const p2pHostBtn = document.getElementById('p2pHostBtn');
  const p2pCopyLinkBtn = document.getElementById('p2pCopyLinkBtn');
  const p2pOfferOut = document.getElementById('p2pOfferOut');
  const p2pAnswerIn = document.getElementById('p2pAnswerIn');
  const p2pConnectAnswerBtn = document.getElementById('p2pConnectAnswerBtn');
  const p2pOfferIn = document.getElementById('p2pOfferIn');
  const p2pJoinBtn = document.getElementById('p2pJoinBtn');
  const p2pAnswerOut = document.getElementById('p2pAnswerOut');
  const p2pCopyAnswerBtn = document.getElementById('p2pCopyAnswerBtn');
  const p2pStartBtn = document.getElementById('p2pStartBtn');
  const p2pResetBtn = document.getElementById('p2pResetBtn');

  let pendingJoinCode = null;
  let inMatch = false;
  let activeTransport = 'ws'; // 'ws' | 'p2p'
  let lastP2pInviteUrl = '';

  function defaultNick() {
    return isEn() ? 'Commander' : '指挥官';
  }
  function switchTab(mode) {
    const isP2p = mode === 'p2p';
    if (p2pPane) p2pPane.hidden = !isP2p;
    if (wsPane) wsPane.hidden = isP2p;
    if (tabP2p) { tabP2p.classList.toggle('active', isP2p); tabP2p.setAttribute('aria-selected', String(isP2p)); }
    if (tabWs) { tabWs.classList.toggle('active', !isP2p); tabWs.setAttribute('aria-selected', String(!isP2p)); }
    if (isP2p) {
      renderP2pState(p2p.state);
      setMsg('');
    }
  }
  tabP2p?.addEventListener('click', () => switchTab('p2p'));
  tabWs?.addEventListener('click', () => switchTab('ws'));

  const lanStore = createStorageAdapter();
  const savedNick = lanStore.get('fw-lan-nick', '') || '';
  if (nickInp && savedNick) nickInp.value = savedNick;
  if (urlInp) urlInp.value = defaultLanWsUrl();

  function setMsg(text) {
    if (msgEl) msgEl.textContent = text || '';
  }

  function renderConn(state) {
    const en = isEn();
    if (dot) {
      dot.classList.toggle('on', state === 'connected');
      dot.classList.toggle('busy', state === 'connecting');
    }
    if (statusEl) {
      statusEl.textContent = state === 'connected'
        ? (en ? 'Connected to LAN Host' : '已连接局域网主机')
        : state === 'connecting'
          ? (en ? 'Connecting…' : '正在连接…')
          : (en ? 'Offline' : '未连接');
    }
  }

  function renderRooms(rooms) {
    if (!roomsList) return;
    const en = isEn();
    if (!rooms?.length) {
      roomsList.innerHTML = `<div class="rp-empty">${en ? 'No open LAN rooms yet. Pick a preset above to host one!' : '当前局域网暂无等待中的房间，点击上方预设一键开房！'}</div>`;
      return;
    }
    roomsList.innerHTML = rooms.map(r => {
      const mName = esc(MAP_NAMES[r.map]?.[en ? 1 : 0] || r.map || '');
      const modeName = esc(MODE_NAMES[r.modeKey]?.[en ? 1 : 0] || r.modeKey || '');
      const hCnt = Math.max(0, Math.floor(Number(r.humans) || 0));
      const oCnt = Math.max(0, Math.floor(Number(r.opens) || 0));
      const bCnt = Math.max(0, Math.floor(Number(r.bots) || 0));
      const sub = en
        ? `${modeName} · ${mName} · Humans ${hCnt}/${hCnt + oCnt} · Bots ${bCnt}`
        : `${modeName} · ${mName} · 真人 ${hCnt}/${hCnt + oCnt} · 机器人 ${bCnt}`;
      return `<div class="lan-room-card"><div><b>[${esc(r.code)}] ${esc(r.hostName)}</b><small>${sub}</small></div>` +
        `<button type="button" data-join="${esc(r.code)}">${en ? 'Join' : '加入'}</button></div>`;
    }).join('');
    for (const btn of roomsList.querySelectorAll('button[data-join]')) {
      btn.onclick = () => {
        const nick = nickInp?.value.trim() || defaultNick();
        client.joinRoom(btn.dataset.join, nick);
      };
    }
  }

  function renderChat(list) {
    if (!chatLog) return;
    chatLog.innerHTML = (list || []).map(item =>
      item.from === 'SYSTEM'
        ? `<div class="sys">✦ ${esc(item.text)}</div>`
        : `<div><b>${esc(item.from)}:</b>${esc(item.text)}</div>`,
    ).join('');
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function renderRoom(room) {
    if (!homeView || !roomView) return;
    homeView.hidden = !!room;
    roomView.hidden = !room;
    if (!room) return;
    const en = isEn();
    const isHost = room.hostId === client.clientId;
    if (codeEl) codeEl.textContent = room.code;

    if (mapSel) { mapSel.value = room.config.map; mapSel.disabled = !isHost; }
    if (modeSel) { modeSel.value = room.config.modeKey; modeSel.disabled = !isHost; }
    if (fundSel) { fundSel.value = String(room.config.fund); fundSel.disabled = !isHost; }
    if (limitSel) { limitSel.value = String(room.config.limit); limitSel.disabled = !isHost; }

    if (hostSeatTools) hostSeatTools.hidden = !isHost;
    if (addBotBtn) addBotBtn.disabled = room.seats.length >= 8;
    if (addOpenBtn) addOpenBtn.disabled = room.seats.length >= 8;

    const mySeat = room.seats.find(s => s.clientId === client.clientId);
    if (startBtn) startBtn.hidden = !isHost;
    if (readyBtn) {
      readyBtn.hidden = isHost || !mySeat;
      const ready = !!mySeat?.ready;
      const mob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      readyBtn.classList.toggle('is-ready', ready);
      readyBtn.textContent = ready
        ? (en ? (mob ? '✓ Ready (Tap to cancel)' : '✓ Ready (Click to cancel)') : (mob ? '✓ 已准备（轻点取消）' : '✓ 已准备（点击取消）'))
        : (en ? 'Ready Up' : '准备就绪');
    }

    if (seatRows) {
      seatRows.innerHTML = room.seats.map(s => {
        const isSelf = s.clientId === client.clientId;
        const canEdit = isHost || isSelf;
        const paint = PAINTS[s.color]?.color || '#4da3ff';
        const roleHtml = s.kind === 'human'
          ? `<div class="lan-seat-name"><span>👤 ${esc(s.name)}</span><small class="${s.ready ? 'ok' : 'wait'}">${s.clientId === room.hostId ? (en ? 'HOST' : '房主') : s.ready ? (en ? 'READY' : '就绪') : (en ? 'WAIT' : '未备')}</small></div>`
          : `<select data-field="kind" ${isHost ? '' : 'disabled'}>` +
            `<option value="open"${s.kind === 'open' ? ' selected' : ''}>${en ? '🟢 Open LAN Slot' : '🟢 等待局域网加入'}</option>` +
            `<option value="ai"${s.kind === 'ai' ? ' selected' : ''}>${en ? '🤖 AI Bot' : '🤖 AI 机器人'}</option></select>`;

        const diffHtml = s.kind === 'ai'
          ? `<select data-field="difficulty" ${isHost ? '' : 'disabled'}>` +
            `<option value="easy"${s.difficulty === 'easy' ? ' selected' : ''}>${en ? 'Easy' : '简单'}</option>` +
            `<option value="normal"${s.difficulty === 'normal' ? ' selected' : ''}>${en ? 'Normal' : '普通'}</option>` +
            `<option value="hard"${s.difficulty === 'hard' ? ' selected' : ''}>${en ? 'Hard' : '困难'}</option></select>`
          : `<span style="font-size:11px;color:#7ca4bf;text-align:center">${s.kind === 'human' ? (en ? 'Player' : '真人') : (en ? 'Auto-AI' : '空位')}</span>`;

        const facHtml = `<select data-field="faction" ${canEdit ? '' : 'disabled'}>` +
          `<option value="player"${s.faction === 'player' ? ' selected' : ''}>${en ? 'Allies' : '蓝军'}</option>` +
          `<option value="enemy"${s.faction === 'enemy' ? ' selected' : ''}>${en ? 'Soviet' : '红军'}</option></select>`;

        const teamHtml = `<select data-field="team" ${canEdit ? '' : 'disabled'}>` +
          [1, 2, 3, 4, 5, 6, 7, 8].map(t => `<option value="${t}"${s.team === t ? ' selected' : ''}>${en ? `T${t}` : `${t} 队`}</option>`).join('') +
          `</select>`;

        const PAINT_EN = { player: 'Azure', enemy: 'Crimson', green: 'Emerald', violet: 'Violet', gold: 'Gold', cyan: 'Cyan', pink: 'Rose', orange: 'Amber' };
        const colorHtml = `<select data-field="color" ${canEdit ? '' : 'disabled'}>` +
          PAINT_KEYS.map(k => `<option value="${k}"${s.color === k ? ' selected' : ''}>${en ? (PAINT_EN[k] || k) : PAINTS[k].name}</option>`).join('') +
          `</select>`;

        const rmHtml = (isHost && room.seats.length > 2 && s.clientId !== room.hostId)
          ? `<button type="button" class="lan-seat-rm" data-rm="${s.index}" title="${en ? 'Remove seat' : '移除席位'}">×</button>`
          : `<span></span>`;

        return `<div class="lan-seat" data-idx="${s.index}" style="--paint:${paint}"><span class="lan-seat-num">${s.index + 1}</span>${roleHtml}${diffHtml}${facHtml}${teamHtml}${colorHtml}${rmHtml}</div>`;
      }).join('');

      for (const row of seatRows.querySelectorAll('.lan-seat[data-idx]')) {
        const idx = Number(row.dataset.idx);
        for (const sel of row.querySelectorAll('select[data-field]')) {
          sel.onchange = () => {
            const field = sel.dataset.field;
            const val = field === 'team' ? Number(sel.value) : sel.value;
            client.updateSeat(idx, { [field]: val });
          };
        }
        const rm = row.querySelector('button[data-rm]');
        if (rm) rm.onclick = () => client.removeSeat(idx);
      }
    }
    renderChat(room.chat);
  }

  const client = new LanClient({
    isEn,
    onState: state => {
      renderConn(state);
      if (state === 'disconnected' && !inMatch) {
        renderRoom(null);
      }
    },
    onWelcome: () => {
      setMsg('');
      if (pendingJoinCode) {
        const code = pendingJoinCode;
        pendingJoinCode = null;
        client.joinRoom(code, nickInp?.value.trim() || client.name);
      }
    },
    onRooms: list => renderRooms(list),
    onRoom: room => { setMsg(''); renderRoom(room); },
    onChat: msg => {
      if (inMatch) onChatInGame?.(msg);
      else if (client.room) renderChat(client.room.chat);
    },
    onMatchStart: payload => {
      activeTransport = 'ws';
      inMatch = true;
      dialog?.close?.();
      onMatchStart?.(payload);
    },
    onTurn: pkt => onTurn?.(pkt),
    onSyncStatus: info => onSyncStatus?.(info),
    onPauseSync: info => onPauseSync?.(info),
    onDisconnect: () => { if (inMatch) onDisconnect?.(); },
    onError: err => setMsg(`⚠ ${err}`),
  });

  function renderP2pState(st) {
    const en = isEn();
    if (p2pStatus) {
      p2pStatus.classList.toggle('ok', st === 'connected');
      p2pStatus.textContent = st === 'connected'
        ? (en ? `✓ Connected (${p2p.peerName})` : `✓ 已直连（${p2p.peerName}）`)
        : st === 'hosting'
          ? (en ? 'Waiting for Answer…' : '等待好友应答码…')
          : st === 'joining'
            ? (en ? 'Send Answer to Host…' : '请将应答码发给房主…')
            : (en ? 'Idle' : '待建立直连');
    }
    if (p2pStartBtn) p2pStartBtn.disabled = !(st === 'connected' && p2p.role === 'host');
  }

  const p2p = new P2pClient({
    isEn,
    onState: st => renderP2pState(st),
    onPeerInfo: () => renderP2pState(p2p.state),
    onConnected: () => {
      renderP2pState('connected');
      const mob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      setMsg(isEn()
        ? (p2p.role === 'host'
          ? (mob ? '✓ P2P link established! Tap Start Match when ready.' : '✓ P2P link established! Click Start Match when ready.')
          : '✓ P2P link established! Waiting for Host to start.')
        : (p2p.role === 'host'
          ? (mob ? '✓ 浏览器 P2P 直连已建立！轻点下方「开始 P2P 联机对战」即可开战。' : '✓ 浏览器 P2P 直连已建立！点击下方「开始 P2P 联机对战」即可开战。')
          : '✓ 浏览器 P2P 直连已建立！等待房主开始对战…'));
    },
    onChat: msg => { if (inMatch) onChatInGame?.(msg); },
    onMatchStart: payload => {
      activeTransport = 'p2p';
      inMatch = true;
      dialog?.close?.();
      onMatchStart?.(payload);
    },
    onTurn: pkt => onTurn?.(pkt),
    onSyncStatus: info => onSyncStatus?.(info),
    onPauseSync: info => onPauseSync?.(info),
    onDisconnect: info => { if (inMatch && !info?.aiTakeover) onDisconnect?.(info); },
  }, {
    channelLabel: 'future-war-lockstep',
    nativeHost: 'appassets.androidplatform.net',
    nativeScheme: nativeDeepLinkBase(),
    commandFilter: isPlayerAllowedCommand,
    defaultConfig: { preset: 'coop2v2', map: 'urban', modeKey: 'classic', fund: 5000, limit: 'auto' },
  });

  p2pHostBtn?.addEventListener('click', async () => {
    try {
      setMsg(isEn() ? 'Gathering ICE candidates…' : '正在收集网络通道并生成直连邀请链接…');
      const nick = nickInp?.value.trim() || defaultNick();
      const { token, url } = await p2p.createHostOffer({
        name: nick,
        preset: p2pPresetSel?.value || 'coop2v2',
        map: p2pMapSel?.value || 'urban',
        modeKey: p2pModeSel?.value || 'classic',
      });
      lastP2pInviteUrl = url;
      if (p2pOfferOut) p2pOfferOut.value = token;
      if (p2pCopyLinkBtn) p2pCopyLinkBtn.disabled = false;
      setMsg(isEn() ? '✓ Invite ready! Copy the ?p2p= link and send it to your friend.' : '✓ P2P 邀请链接已生成！复制发给好友，等待其回传 FWA1 应答码。');
    } catch (err) {
      setMsg(`⚠ ${err.message || err}`);
    }
  });
  p2pCopyLinkBtn?.addEventListener('click', async () => {
    if (!lastP2pInviteUrl) return;
    await copyToClipboard(lastP2pInviteUrl);
    if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
      await shareNative(isEn() ? 'Future War P2P Invite' : '未来战争 P2P 联机邀请', lastP2pInviteUrl);
    }
    setMsg(isEn() ? '✓ Copied shareable ?p2p= invite URL!' : '✓ 已复制免服务器 ?p2p= 邀请链接，直接发给好友即可打开！');
  });
  p2pJoinBtn?.addEventListener('click', async () => {
    const raw = p2pOfferIn?.value.trim();
    if (!raw) return;
    try {
      setMsg(isEn() ? 'Building P2P answer…' : '正在解析房主邀请并生成应答码…');
      const nick = nickInp?.value.trim() || (isEn() ? 'Ally' : '盟友');
      const { answerToken, hostName } = await p2p.acceptOfferCreateAnswer(raw, nick);
      if (p2pAnswerOut) p2pAnswerOut.value = answerToken;
      if (p2pCopyAnswerBtn) p2pCopyAnswerBtn.disabled = false;
      setMsg(isEn()
        ? `✓ Answer ready for ${hostName}! Copy and send back.`
        : `✓ 已生成回复「${hostName}」的应答码！复制发回房主即可接通。`);
    } catch (err) {
      setMsg(`⚠ ${err.message || err}`);
    }
  });
  p2pCopyAnswerBtn?.addEventListener('click', async () => {
    const val = p2pAnswerOut?.value.trim();
    if (!val) return;
    await copyToClipboard(val);
    if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
      await shareNative(isEn() ? 'Future War P2P Answer' : '未来战争 P2P 应答码', val);
    }
    setMsg(isEn() ? '✓ Copied FWA1 answer code!' : '✓ 已复制 FWA1 应答码，请粘贴发给房主完成握手！');
  });
  p2pConnectAnswerBtn?.addEventListener('click', async () => {
    const raw = p2pAnswerIn?.value.trim();
    if (!raw) return;
    try {
      await p2p.applyGuestAnswer(raw);
      setMsg(isEn() ? 'Handshake sent, opening direct P2P channel…' : '已导入应答码，正在建立点对点低延迟数据通道…');
    } catch (err) {
      setMsg(`⚠ ${err.message || err}`);
    }
  });
  p2pStartBtn?.addEventListener('click', () => {
    if (p2p.config) {
      p2p.config = {
        ...p2p.config,
        preset: p2pPresetSel?.value || p2p.config.preset,
        map: p2pMapSel?.value || p2p.config.map,
        modeKey: p2pModeSel?.value || p2p.config.modeKey,
      };
    }
    const nick = nickInp?.value.trim();
    if (nick) { p2p.name = nick; lanStore.set('fw-lan-nick', nick); }
    p2p.startMatch();
  });
  p2pResetBtn?.addEventListener('click', () => {
    p2p.disconnect();
    lastP2pInviteUrl = '';
    if (p2pOfferOut) p2pOfferOut.value = '';
    if (p2pAnswerOut) p2pAnswerOut.value = '';
    if (p2pAnswerIn) p2pAnswerIn.value = '';
    if (p2pCopyLinkBtn) p2pCopyLinkBtn.disabled = true;
    if (p2pCopyAnswerBtn) p2pCopyAnswerBtn.disabled = true;
    setMsg('');
  });

  function ensureConnected() {
    const nick = nickInp?.value.trim() || defaultNick();
    lanStore.set('fw-lan-nick', nick);
    if (client.state === 'disconnected') {
      client.connect(urlInp?.value.trim() || defaultLanWsUrl(), nick);
    }
  }

  document.getElementById('lanBtn')?.addEventListener('click', () => {
    inMatch = false;
    setMsg('');
    // Default mobile/Android players to serverless WebRTC P2P when not in a LAN WS room
    if (document.body?.classList?.contains('is-mobile') && !client.room && client.state !== 'connected') {
      switchTab('p2p');
    }
    renderConn(client.state);
    renderP2pState(p2p.state);
    renderRooms(client.rooms);
    renderRoom(client.room);
    dialog?.showModal?.();
    if (!wsPane?.hidden) ensureConnected();
  });
  document.getElementById('closeLan')?.addEventListener('click', () => dialog?.close?.());
  connectBtn?.addEventListener('click', () => {
    setMsg('');
    const nick = nickInp?.value.trim() || defaultNick();
    lanStore.set('fw-lan-nick', nick);
    client.connect(urlInp?.value.trim() || defaultLanWsUrl(), nick);
  });
  refreshBtn?.addEventListener('click', () => client.listRooms());
  joinBtn?.addEventListener('click', () => {
    const code = joinCodeInp?.value.trim().toUpperCase();
    if (!code) return;
    const nick = nickInp?.value.trim() || defaultNick();
    lanStore.set('fw-lan-nick', nick);
    if (client.state !== 'connected') {
      pendingJoinCode = code;
      client.connect(urlInp?.value.trim() || defaultLanWsUrl(), nick);
    } else {
      client.joinRoom(code, nick);
    }
  });
  for (const btn of document.querySelectorAll('.lan-preset[data-lan-preset]')) {
    btn.onclick = () => {
      const nick = nickInp?.value.trim() || defaultNick();
      lanStore.set('fw-lan-nick', nick);
      if (client.state !== 'connected') {
        const mob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
        setMsg(isEn()
          ? (mob ? '⚠ Connect to a LAN host first (or use serverless P2P tab above)' : '⚠ Connect to LAN server first (run: npm run lan)')
          : (mob ? '⚠ 请先连接局域网主机地址（或切换到上方零服务器 P2P 直连）' : '⚠ 请先连接局域网主机（在终端运行 npm run lan）'));
        return;
      }
      client.createRoom(btn.dataset.lanPreset, nick);
    };
  }
  copyUrlBtn?.addEventListener('click', async () => {
    const code = client.room?.code;
    if (!code) return;
    const nativeBase = nativeDeepLinkBase();
    const fallbackBase = location.host === 'appassets.androidplatform.net' ? nativeBase : `${location.origin}${location.pathname}`;
    const base = client.lanUrls?.[0] || fallbackBase;
    const customWs = urlInp?.value.trim();
    const wsQuery = customWs && customWs !== defaultLanWsUrl() ? `&ws=${encodeURIComponent(customWs)}` : '';
    const needSlash = !base.startsWith(nativeBase.split('://')[0] + '://') && !base.endsWith('.html');
    const invite = `${base.replace(/\/$/, '')}${needSlash ? '/' : ''}?lan=${code}${wsQuery}`;
    await copyToClipboard(invite);
    if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
      await shareNative(isEn() ? `Future War LAN Room ${code}` : `未来战争 局域网房间 ${code}`, invite);
    }
    setMsg(isEn() ? `✓ Copied invite link: ${invite}` : `✓ 已复制联机邀请链接：${invite}`);
  });
  leaveBtn?.addEventListener('click', () => client.leaveRoom());
  mapSel?.addEventListener('change', () => client.updateConfig({ map: mapSel.value }));
  modeSel?.addEventListener('change', () => client.updateConfig({ modeKey: modeSel.value }));
  fundSel?.addEventListener('change', () => client.updateConfig({ fund: Number(fundSel.value) }));
  limitSel?.addEventListener('change', () => client.updateConfig({ limit: limitSel.value }));
  addBotBtn?.addEventListener('click', () => client.addSeat('ai', 'normal'));
  addOpenBtn?.addEventListener('click', () => client.addSeat('open', 'normal'));
  readyBtn?.addEventListener('click', () => client.toggleReady());
  startBtn?.addEventListener('click', () => client.startMatch());

  const pushChat = () => {
    const txt = chatInp?.value.trim();
    if (!txt) return;
    client.sendChat(txt);
    chatInp.value = '';
  };
  chatSendBtn?.addEventListener('click', pushChat);
  chatInp?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pushChat(); } });

  return {
    get client() { return activeTransport === 'p2p' ? p2p : client; },
    wsClient: client,
    p2pClient: p2p,
    openWithPreviewRoom(mockRoom = null) {
      inMatch = false;
      switchTab('ws');
      renderConn(mockRoom ? 'connected' : client.state);
      if (mockRoom) {
        client.clientId = mockRoom.hostId;
        client.room = mockRoom;
        renderRoom(mockRoom);
      } else {
        renderRooms(client.rooms);
        renderRoom(client.room);
      }
      dialog?.showModal?.();
    },
    openP2pTab() {
      inMatch = false;
      switchTab('p2p');
      renderP2pState(p2p.state);
      dialog?.showModal?.();
    },
    autoJoinCode(code, wsUrl = null) {
      if (!code) return;
      switchTab('ws');
      pendingJoinCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
      if (!pendingJoinCode) return;
      let allowAuto = true;
      if (wsUrl) {
        try {
          const parsed = new URL(String(wsUrl));
          if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
            allowAuto = false;
          } else {
            if (urlInp) urlInp.value = parsed.href;
            const curHost = typeof location !== 'undefined' ? location.host : '';
            if (curHost && parsed.host !== curHost) {
              allowAuto = false;
              setMsg(isEn()
                ? `⚠ External LAN server (${parsed.host}) requested — review URL and click Connect to join [${pendingJoinCode}]`
                : `⚠ 链接指向外部服务器（${parsed.host}），请确认地址安全后手动点击「连接」加入房间 [${pendingJoinCode}]`);
            }
          }
        } catch {
          allowAuto = false;
        }
      }
      dialog?.showModal?.();
      if (allowAuto) ensureConnected();
    },
    async autoJoinP2p(token) {
      if (!token) return;
      switchTab('p2p');
      if (p2pOfferIn) p2pOfferIn.value = token;
      dialog?.showModal?.();
      p2pJoinBtn?.click?.();
    },
    refresh() {
      renderConn(client.state);
      renderRooms(client.rooms);
      renderRoom(client.room);
      renderP2pState(p2p.state);
    },
    resetMatchFlag() { inMatch = false; },
  };
}
