// L4 UI — Agent Arena Lobby Modal (Create/Browse Matches, Human Play / 3D Spectate, MCP & REST API Snippets)
// Zero Three.js imports (strictly conforms to ARCH-6).

import { ArenaClient, defaultArenaHttpUrl } from '../net/arenaClient.js';
import { copyToClipboard } from '../platform/runtime.js';
import { createStorageAdapter } from '../platform/storage.js';
import { PAINTS } from '../sim/roster.js';
import { SKIRMISH_MUTATORS, formatMutatorIcons } from '../sim/mutators.js';
import { isEn } from '../i18n/i18n.js';
import { escapeHtml as esc } from './html.js';

const MAP_LABELS = {
  standard: ['工业矿区', 'Industrial Ore'],
  river: ['晨雾河谷', 'Misty River'],
  maze: ['玄武峡谷', 'Basalt Canyon'],
  plains: ['战火草原', 'War Plains'],
  urban: ['废墟都市', 'Urban Ruins'],
  arctic: ['雪原要塞', 'Arctic Citadel'],
};

const MODE_LABELS = {
  classic: ['经典歼灭', 'Classic'],
  apex: ['机甲决战', 'Apex Mechs'],
  blitz: ['闪电突袭', 'Blitz'],
  rift: ['星核争夺', 'Star Rift'],
};

export function setupArenaLobby({ onEnterMatch } = {}) {
  const dialog = document.getElementById('arenaDialog');
  const openBtn = document.getElementById('arenaBtn');
  const closeBtn = document.getElementById('closeArena');
  const dotEl = document.getElementById('arenaConnDot');
  const statusEl = document.getElementById('arenaConnStatus');
  const urlInp = document.getElementById('arenaServerUrl');
  const connectBtn = document.getElementById('arenaConnectBtn');
  const offlineHintEl = document.getElementById('arenaOfflineHint');
  const copyCmdBtn = document.getElementById('arenaCopyCmdBtn');
  const tabRooms = document.getElementById('arenaTabRooms');
  const tabApi = document.getElementById('arenaTabApi');
  const roomsPane = document.getElementById('arenaRoomsPane');
  const apiPane = document.getElementById('arenaApiPane');
  const gameSel = document.getElementById('arenaGameSel');
  const mapSel = document.getElementById('arenaMapSel');
  const modeSel = document.getElementById('arenaModeSel');
  const speedSel = document.getElementById('arenaSpeedSel');
  const demoBotsChk = document.getElementById('arenaDemoBotsChk');
  const doctrinesChk = document.getElementById('arenaDoctrinesChk');
  const mutatorsEl = document.getElementById('arenaMutators');
  const chaosWatchBtn = document.getElementById('arenaChaosWatchBtn');
  const chaosPlayBtn = document.getElementById('arenaChaosPlayBtn');
  const refreshBtn = document.getElementById('arenaRefreshBtn');
  const listEl = document.getElementById('arenaMatchesList');
  const msgEl = document.getElementById('arenaMsg');
  const mcpHttpPre = document.getElementById('arenaMcpHttpCode');
  const mcpStdioPre = document.getElementById('arenaMcpStdioCode');
  const restApiPre = document.getElementById('arenaRestApiCode');
  const copyMcpHttpBtn = document.getElementById('arenaCopyMcpHttp');
  const copyMcpStdioBtn = document.getElementById('arenaCopyMcpStdio');
  const copyRestBtn = document.getElementById('arenaCopyRest');

  const store = createStorageAdapter();
  const savedUrl = store.get('fw-arena-url', '') || '';
  const client = new ArenaClient(savedUrl || defaultArenaHttpUrl(), { isEn });
  if (urlInp) urlInp.value = client.baseUrl;

  let online = false;
  let matches = [];
  let selectedMatchId = null;
  let pollTimer = null;
  const selectedMutators = new Set();

  function renderMutatorPills() {
    if (!mutatorsEl) return;
    const en = isEn();
    const picks = ['crate_rain', 'hero_brawl', 'sudden_tech', 'super_frenzy', 'proto_war', 'storm_front', 'ace_mania', 'fast_build', 'lethal', 'no_fog'];
    mutatorsEl.innerHTML = picks.map(id => {
      const m = SKIRMISH_MUTATORS.find(x => x.id === id);
      if (!m) return '';
      const on = selectedMutators.has(id);
      return `<button type="button" class="arena-mut-pill${on ? ' on' : ''}" data-mut="${id}" title="${esc(en ? m.descEn : m.descZh)}">${m.icon} ${esc(en ? m.nameEn : m.nameZh)}</button>`;
    }).join('');
    for (const btn of mutatorsEl.querySelectorAll('button[data-mut]')) {
      btn.onclick = () => {
        const id = btn.dataset.mut;
        if (selectedMutators.has(id)) selectedMutators.delete(id);
        else selectedMutators.add(id);
        renderMutatorPills();
      };
    }
  }
  renderMutatorPills();

  function setMsg(text, isErr = false) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.style.color = isErr ? '#ff8e7a' : '';
  }

  function switchTab(tab) {
    const isApi = tab === 'api';
    if (roomsPane) roomsPane.hidden = isApi;
    if (apiPane) apiPane.hidden = !isApi;
    if (tabRooms) { tabRooms.classList.toggle('active', !isApi); tabRooms.setAttribute('aria-selected', String(!isApi)); }
    if (tabApi) { tabApi.classList.toggle('active', isApi); tabApi.setAttribute('aria-selected', String(isApi)); }
    renderApiSnippets();
  }
  tabRooms?.addEventListener('click', () => switchTab('rooms'));
  tabApi?.addEventListener('click', () => switchTab('api'));

  function renderStatus() {
    const en = isEn();
    if (dotEl) {
      dotEl.classList.toggle('on', online);
      dotEl.classList.remove('busy');
    }
    if (statusEl) {
      statusEl.textContent = online
        ? (en ? 'Arena Server Online' : 'Agent 对战服已就绪')
        : (en ? 'Server Offline' : '未检测到对战服');
    }
    if (offlineHintEl) offlineHintEl.hidden = online;
  }

  function renderApiSnippets() {
    const base = client.baseUrl;
    const mid = selectedMatchId || matches[0]?.id || '<MATCH_ID>';
    if (mcpHttpPre) {
      mcpHttpPre.textContent = JSON.stringify({
        mcpServers: {
          'red-alert-arena': {
            type: 'http',
            url: `${base}/mcp`,
          },
        },
      }, null, 2);
    }
    if (mcpStdioPre) {
      mcpStdioPre.textContent = JSON.stringify({
        mcpServers: {
          'red-alert-arena': {
            command: 'node',
            args: ['scripts/mcp-server.mjs'],
            env: { ARENA_URL: base },
          },
        },
      }, null, 2);
    }
    if (restApiPre) {
      restApiPre.textContent = [
        `# 1) Join an open agent seat`,
        `curl -s -X POST ${base}/api/arena/matches/${mid}/join \\`,
        `  -H 'Content-Type: application/json' -d '{"agentName":"My-LLM-Agent"}'`,
        ``,
        `# 2) Observe Fog-of-War battlefield state`,
        `curl -s "${base}/api/arena/matches/${mid}/observe?side=enemy"`,
        ``,
        `# 3) Submit tactical thought + actions`,
        `curl -s -X POST ${base}/api/arena/matches/${mid}/act \\`,
        `  -H 'Content-Type: application/json' \\`,
        `  -d '{"side":"enemy","thought":"Opening power plant","actions":[{"type":"produce","item":"power"}]}'`,
        ``,
        `# Or run external Demo API Bot CLI:`,
        `node scripts/agent-bot-demo.mjs ${mid} --url ${base}`,
      ].join('\n');
    }
  }

  function renderMatches() {
    if (!listEl) return;
    const en = isEn();
    if (!online) {
      listEl.innerHTML = `<div class="rp-empty">${en
        ? 'Start the Agent Arena server with <code>npm run arena</code>, then click Connect.'
        : '请先在终端运行 <code>npm run arena</code> 启动 Agent 对战服务，再点击连接。'}</div>`;
      return;
    }
    if (!matches.length) {
      listEl.innerHTML = `<div class="rp-empty">${en
        ? 'No Arena matches yet. Pick a mode above to launch Human vs Agent or Agent vs Agent!'
        : '暂无进行中的 Agent 对局。点击上方任一模式即可一键开战或开启 3D 模型观战！'}</div>`;
      return;
    }
    listEl.innerHTML = matches.map(m => {
      const mName = esc(MAP_LABELS[m.map]?.[en ? 1 : 0] || m.map);
      const modeName = esc(MODE_LABELS[m.modeKey]?.[en ? 1 : 0] || m.modeKey);
      const gameBadge = m.gameId && m.gameId !== 'red-alert' ? `[${esc(m.gameId)}] ` : '';
      const statusLbl = m.status === 'ended'
        ? (en ? `Ended (${m.winner || 'draw'})` : `已结束（${m.winner || '平局'}）`)
        : m.status === 'running'
          ? (m.paused ? (en ? 'Paused' : '暂停中') : `${m.speed}× · ${m.timeSec ?? 0}s`)
          : (en ? 'Waiting' : '等待开战');
      const seatChips = (m.seats || []).map(s => {
        const hex = PAINTS[s.color]?.color || '#4da3ff';
        const icon = s.controller === 'human' ? '👤' : s.controller === 'ai' ? '⚙' : '🤖';
        const st = s.controller === 'agent' && !s.joined ? (en ? 'open' : '空位') : `${s.units ?? 0}u`;
        return `<span class="arena-mini-seat" style="--seat-col:${hex}">${icon} ${esc(s.agentName || s.side)} (${st})</span>`;
      }).join('');
      const humanSeat = (m.seats || []).find(s => s.controller === 'human');
      const hasOpenAgent = (m.seats || []).some(s => s.controller === 'agent' && !s.joined);
      const mutIcons = m.mutators?.length ? ` ${formatMutatorIcons(m.mutators)}` : '';
      const isExternalCartridge = m.gameId && m.gameId !== 'red-alert' && m.gameId !== 'star-rift';
      const externalUrl = m.urls?.spectateUrl || `examples/dune-rts/index.html?arena=${encodeURIComponent(m.id)}&seat=spectator&game=${encodeURIComponent(m.gameId || 'dune-rts')}`;
      return `<div class="arena-match-card">`
        + `<div class="am-info">`
        + `<div><b>${gameBadge}[${esc(m.id)}] ${modeName} · ${mName}${esc(mutIcons)}</b> <span class="am-status">${esc(statusLbl)}</span></div>`
        + `<div class="am-seats">${seatChips}</div>`
        + `</div>`
        + `<div class="am-actions">`
        + (humanSeat && !isExternalCartridge ? `<button type="button" class="am-play" data-play="${esc(m.id)}" data-seat="${esc(humanSeat.side)}">${en ? '⚔ Play' : '⚔ 参战'}</button>` : '')
        + (!isExternalCartridge ? `<button type="button" class="am-watch" data-watch="${esc(m.id)}">${en ? '👁 Spectate 3D' : '👁 3D 观战'}</button>` : `<a class="am-watch" href="${esc(externalUrl)}" target="_blank" rel="noopener">${en ? '🏜 Open Dune' : '🏜 打开沙丘'}</a>`)
        + (hasOpenAgent ? `<button type="button" class="am-bot" data-bot="${esc(m.id)}">${en ? '+ Demo Bot' : '+ 示例Bot'}</button>` : '')
        + (m.status === 'waiting' ? `<button type="button" class="am-start" data-start="${esc(m.id)}">${en ? '▶ Start' : '▶ 开始'}</button>` : '')
        + `</div></div>`;
    }).join('');

    for (const btn of listEl.querySelectorAll('button[data-play]')) {
      btn.onclick = async () => {
        const id = btn.dataset.play;
        const seat = btn.dataset.seat || 'player';
        try {
          await client.startMatch(id).catch(() => {});
          dialog?.close?.();
          onEnterMatch?.({ matchId: id, seat, baseUrl: client.baseUrl });
        } catch (err) { setMsg(err.message, true); }
      };
    }
    for (const btn of listEl.querySelectorAll('button[data-watch]')) {
      btn.onclick = async () => {
        const id = btn.dataset.watch;
        try {
          await client.startMatch(id).catch(() => {});
          dialog?.close?.();
          onEnterMatch?.({ matchId: id, seat: 'spectator', baseUrl: client.baseUrl });
        } catch (err) { setMsg(err.message, true); }
      };
    }
    for (const btn of listEl.querySelectorAll('button[data-bot]')) {
      btn.onclick = async () => {
        try {
          await client.controlMatch(btn.dataset.bot, { action: 'spawnDemoBot' });
          await refreshMatches();
          setMsg(isEn() ? 'Demo API Bot joined open seat!' : '示例 API Agent 已接入空位！');
        } catch (err) { setMsg(err.message, true); }
      };
    }
    for (const btn of listEl.querySelectorAll('button[data-start]')) {
      btn.onclick = async () => {
        try {
          await client.startMatch(btn.dataset.start);
          await refreshMatches();
        } catch (err) { setMsg(err.message, true); }
      };
    }
  }

  async function refreshMatches() {
    if (dotEl && !online) dotEl.classList.add('busy');
    if (statusEl && !online) statusEl.textContent = isEn() ? 'Connecting…' : '正在连接对战服…';
    try {
      await client.health();
      online = true;
      const [fetchedMatches, fetchedGames] = await Promise.all([
        client.listMatches(),
        client.listGames().catch(() => []),
      ]);
      matches = fetchedMatches;
      if (gameSel && Array.isArray(fetchedGames) && fetchedGames.length) {
        const cur = gameSel.value || 'red-alert';
        const en = isEn();
        gameSel.innerHTML = fetchedGames.map(g => `<option value="${esc(g.id)}">${esc(en ? (g.titleEn || g.id) : (g.title || g.id))}</option>`).join('');
        if (fetchedGames.some(g => g.id === cur)) gameSel.value = cur;
      }
      if (!selectedMatchId && matches[0]) selectedMatchId = matches[0].id;
    } catch {
      online = false;
      matches = [];
    }
    renderStatus();
    renderMatches();
    renderApiSnippets();
  }

  async function handleCreatePreset(preset) {
    const en = isEn();
    if (!online) {
      await refreshMatches();
      if (!online) {
        setMsg(en ? 'Arena server offline — run `npm run arena` first!' : '未连接到 Agent 对战服，请先运行 `npm run arena`！', true);
        return;
      }
    }
    const useDemoBots = demoBotsChk ? !!demoBotsChk.checked : true;
    try {
      setMsg(en ? 'Creating Arena match…' : '正在创建 Agent 对战房间…');
      const reqGameId = gameSel?.value || 'red-alert';
      const created = await client.createMatch({
        gameId: reqGameId,
        preset,
        map: mapSel?.value || 'standard',
        modeKey: reqGameId === 'star-rift' ? 'rift' : (modeSel?.value || 'classic'),
        speed: Number(speedSel?.value || '1'),
        demoBots: useDemoBots,
        autoStart: useDemoBots || preset === 'agent_vs_ai',
        mutators: [...selectedMutators],
        doctrines: doctrinesChk?.checked ? 'random' : null,
      });
      selectedMatchId = created.id;
      await refreshMatches();
      const humanSeat = created.seats?.find(s => s.controller === 'human');
      if (useDemoBots && (reqGameId === 'red-alert' || reqGameId === 'star-rift')) {
        // Immediate 1-click launch into 3D play or 3D spectator view!
        dialog?.close?.();
        onEnterMatch?.({
          matchId: created.id,
          seat: humanSeat ? humanSeat.side : 'spectator',
          baseUrl: client.baseUrl,
        });
      } else {
        setMsg(en
          ? `Match [${created.id}] ready! Connect your MCP/API Agent to ${client.baseUrl}/mcp (or click Play / Spectate 3D below).`
          : `房间 [${created.id}] 已创建！让外部 MCP / API Agent 接入 ${client.baseUrl}/mcp，或点击下方「参战 / 3D 观战」！`);
      }
    } catch (err) {
      setMsg(err.message, true);
    }
  }

  for (const btn of dialog?.querySelectorAll('.arena-preset[data-arena-preset]') || []) {
    btn.onclick = () => handleCreatePreset(btn.dataset.arenaPreset);
  }

  async function handleSurpriseChaos(preset) {
    const maps = ['standard', 'river', 'maze', 'plains', 'urban', 'arctic'];
    const modes = ['classic', 'apex', 'blitz'];
    const mutPool = ['crate_rain', 'hero_brawl', 'sudden_tech', 'super_frenzy', 'proto_war', 'storm_front', 'ace_mania', 'fast_build', 'lethal'];
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const rolledMap = pick(maps);
    const rolledMode = pick(modes);
    const shuffled = mutPool.slice().sort(() => Math.random() - 0.5);
    const rolledMuts = shuffled.slice(0, 2 + (Math.random() < 0.45 ? 1 : 0));
    if (gameSel) gameSel.value = 'red-alert';
    if (mapSel) mapSel.value = rolledMap;
    if (modeSel) modeSel.value = rolledMode;
    selectedMutators.clear();
    for (const m of rolledMuts) selectedMutators.add(m);
    renderMutatorPills();
    if (demoBotsChk) demoBotsChk.checked = true;
    if (doctrinesChk) doctrinesChk.checked = true;
    await handleCreatePreset(preset);
  }
  chaosWatchBtn?.addEventListener('click', () => handleSurpriseChaos('agent_vs_agent'));
  chaosPlayBtn?.addEventListener('click', () => handleSurpriseChaos('human_vs_agent'));

  const CURATED_SHOWDOWNS = {
    royale_heroes: {
      preset: 'ffa_4p',
      map: 'plains',
      modeKey: 'classic',
      mutators: ['hero_brawl', 'ace_mania', 'crate_rain'],
      doctrines: true,
    },
    doomsday_storm: {
      preset: 'agent_vs_agent',
      map: 'urban',
      modeKey: 'apex',
      mutators: ['super_frenzy', 'storm_front', 'sudden_tech'],
      doctrines: true,
    },
    ace_prototypes: {
      preset: 'agent_vs_agent',
      map: 'arctic',
      modeKey: 'classic',
      mutators: ['proto_war', 'ace_mania', 'crate_rain'],
      doctrines: true,
    },
  };
  for (const btn of dialog?.querySelectorAll('.arena-showdown-btn[data-showdown]') || []) {
    btn.onclick = async () => {
      const cfg = CURATED_SHOWDOWNS[btn.dataset.showdown];
      if (!cfg) return;
      if (gameSel) gameSel.value = 'red-alert';
      if (mapSel) mapSel.value = cfg.map;
      if (modeSel) modeSel.value = cfg.modeKey;
      selectedMutators.clear();
      for (const m of cfg.mutators) selectedMutators.add(m);
      renderMutatorPills();
      if (demoBotsChk) demoBotsChk.checked = true;
      if (doctrinesChk) doctrinesChk.checked = !!cfg.doctrines;
      await handleCreatePreset(cfg.preset);
    };
  }

  connectBtn?.addEventListener('click', () => {
    const val = urlInp?.value.trim();
    if (val) {
      client.setBaseUrl(val);
      store.set('fw-arena-url', client.baseUrl);
    }
    setMsg('');
    refreshMatches();
  });

  refreshBtn?.addEventListener('click', () => refreshMatches());

  copyCmdBtn?.addEventListener('click', async () => {
    await copyToClipboard('npm run arena');
    setMsg(isEn() ? 'Copied: npm run arena' : '已复制启动命令：npm run arena');
  });
  copyMcpHttpBtn?.addEventListener('click', async () => {
    if (mcpHttpPre) await copyToClipboard(mcpHttpPre.textContent);
    setMsg(isEn() ? 'Copied Streamable HTTP MCP config!' : '已复制 HTTP MCP 配置！');
  });
  copyMcpStdioBtn?.addEventListener('click', async () => {
    if (mcpStdioPre) await copyToClipboard(mcpStdioPre.textContent);
    setMsg(isEn() ? 'Copied Stdio MCP config!' : '已复制 Stdio MCP 配置！');
  });
  copyRestBtn?.addEventListener('click', async () => {
    if (restApiPre) await copyToClipboard(restApiPre.textContent);
    setMsg(isEn() ? 'Copied REST API examples!' : '已复制 REST API 示例！');
  });

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function openDialog() {
    if (!dialog) return;
    setMsg('');
    if (!dialog.open) dialog.showModal();
    refreshMatches();
    stopPolling();
    pollTimer = setInterval(() => {
      if (!dialog.open) { stopPolling(); return; }
      refreshMatches();
    }, 3500);
  }

  openBtn?.addEventListener('click', openDialog);
  closeBtn?.addEventListener('click', () => { stopPolling(); dialog?.close?.(); });
  dialog?.addEventListener('close', stopPolling);

  return {
    client,
    open: openDialog,
    close() {
      stopPolling();
      dialog?.close?.();
    },
    refreshMatches,
    refresh() {
      renderMutatorPills();
      renderStatus();
      renderMatches();
      renderApiSnippets();
    },
  };
}
