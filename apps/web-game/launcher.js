// Platform Multi-Game Web Launcher (`apps/web-game/`)
// Dynamically renders isolated Game Cartridges registered in `games/registry.js`.

import { listGameCartridges } from '../../games/registry.js';

const ENTRY_URLS = Object.freeze({
  'red-alert': '../../index.html?game=red-alert',
  'star-rift': '../../index.html?mode=rift&game=star-rift',
  'dune-rts': '../../examples/dune-rts/index.html',
});

export function getCartridgeEntryUrl(gameId) {
  return ENTRY_URLS[gameId] || '../../index.html';
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

export function renderCartridgeHub(container) {
  if (!container) return [];
  const games = listGameCartridges();
  container.innerHTML = games.map(g => {
    const caps = [];
    if (g.capabilities?.hasBaseBuilding) caps.push('基地建造');
    if (g.capabilities?.hasFog) caps.push('战争迷雾');
    if (g.capabilities?.hasMultiplayer) caps.push('联机锁步');
    if (g.capabilities?.hasArena) caps.push('MCP/AI Arena');
    if (g.capabilities?.hasMobile) caps.push('Android APK');
    caps.push(`${(g.maps || []).length} 张地图`);
    return `
      <article class="game-card" data-cartridge="${esc(g.id)}">
        <div class="badge-row">
          <span class="game-id">${esc(g.id)}</span>
          <span class="game-ver">v${esc(g.version)}</span>
        </div>
        <h2 class="game-title">${esc(g.title)}</h2>
        <p class="game-sub">${esc(g.titleEn)}</p>
        <p class="game-tagline">${esc(g.tagline)}</p>
        <div class="cap-list">${caps.map(c => `<span class="cap-pill">${esc(c)}</span>`).join('')}</div>
        <a class="launch-btn" href="${esc(getCartridgeEntryUrl(g.id))}">进入卡带 →</a>
      </article>
    `;
  }).join('');
  return games;
}

if (typeof document !== 'undefined') {
  renderCartridgeHub(document.getElementById('cartridgeGrid'));
}
