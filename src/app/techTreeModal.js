// L4 App Shell — Interactive Faction Tech Tree Modal & Tooltip Controller

import { buildItemTooltipHtml, computeTooltipPosition } from '../ui/ui.js';
import { buildTechTreeHtml } from '../ui/techTree.js';
import { isEn } from '../i18n/i18n.js';

export function createTechTreeController(app) {
  const { game } = app;
  const manual = document.getElementById('helpPanel');
  const techTreePanel = document.getElementById('techTreePanel');
  const tooltipEl = document.getElementById('tooltip');
  let techTreeViewFaction = null;

  function showTechNodeTip(item, ev, faction) {
    if (app.ui) {
      app.ui.showTip(item, ev, faction);
      return;
    }
    if (!tooltipEl) return;
    const html = buildItemTooltipHtml(null, item, isEn(), faction);
    if (!html) return;
    tooltipEl.innerHTML = html;
    tooltipEl.classList.remove('hidden');
    const { x, y } = computeTooltipPosition(
      ev.clientX, ev.clientY,
      tooltipEl.offsetWidth || 244, tooltipEl.offsetHeight || 160,
      window.innerWidth, window.innerHeight,
    );
    tooltipEl.style.left = x + 'px';
    tooltipEl.style.top = y + 'px';
  }

  function moveTechNodeTip(ev) {
    if (app.ui) { app.ui.moveTip(ev); return; }
    if (!tooltipEl || tooltipEl.classList.contains('hidden')) return;
    const { x, y } = computeTooltipPosition(
      ev.clientX, ev.clientY,
      tooltipEl.offsetWidth || 244, tooltipEl.offsetHeight || 160,
      window.innerWidth, window.innerHeight,
    );
    tooltipEl.style.left = x + 'px';
    tooltipEl.style.top = y + 'px';
  }

  function hideTechNodeTip() {
    if (app.ui) app.ui.hideTip();
    else tooltipEl?.classList.add('hidden');
  }

  function close() {
    techTreePanel?.classList.add('hidden');
    hideTechNodeTip();
  }

  function render(factionOverride = null) {
    if (!techTreePanel) return;
    hideTechNodeTip();
    const { world, ui, sound } = app;
    const activeSide = world?.localSide || 'player';
    const myFaction = world?.sides?.[activeSide]?.faction || (document.querySelector('.faction-btn.active')?.dataset.faction || 'player');
    techTreeViewFaction = factionOverride || techTreeViewFaction || myFaction;
    techTreePanel.innerHTML = buildTechTreeHtml({
      faction: techTreeViewFaction,
      world,
      side: activeSide,
      en: isEn(),
    });
    document.getElementById('closeTechTree')?.addEventListener('click', close);
    document.getElementById('ttOpenManualBtn')?.addEventListener('click', () => {
      close();
      if (app.mobileShell?.isTouchUi && app.mobileShell.openMobileHelp) {
        app.mobileShell.openMobileHelp();
      } else if (manual) {
        manual.hidden = false;
        manual.classList.remove('hidden');
      }
    });
    techTreePanel.querySelectorAll('.tt-ftab[data-tt-faction]').forEach(btn => {
      btn.onclick = () => {
        sound?.play?.({ type: 'click' });
        render(btn.dataset.ttFaction);
      };
    });
    techTreePanel.querySelectorAll('.tt-node[data-item]').forEach(btn => {
      btn.onmouseenter = ev => showTechNodeTip(btn.dataset.item, ev, techTreeViewFaction);
      btn.onmousemove = ev => moveTechNodeTip(ev);
      btn.onmouseleave = () => hideTechNodeTip();
      btn.onclick = ev => {
        const w = app.world;
        const item = btn.dataset.item;
        const tab = btn.dataset.tab;
        const st = btn.dataset.state;
        if (!w || w.observing || w.replaying || w.winner) return;
        const sideNow = w.localSide || 'player';
        if (w.sides?.[sideNow]?.faction !== techTreeViewFaction) {
          if (app.mobileShell?.isTouchUi && item && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
            window.dispatchEvent(new CustomEvent('fw:mobile-item-info', { detail: { item, readOnly: true } }));
          }
          return;
        }
        if (st === 'locked') {
          close();
          const focused = app.ui?.focusPrereqFor?.(item);
          if (focused && app.mobileShell?.isTouchUi) app.mobileShell.setDrawerOpen?.(true);
          return;
        }
        if (st === 'ready' || st === 'built') {
          const kind = btn.dataset.kind;
          if (tab) app.ui?.setTab?.(tab);
          const batchN = ev?.shiftKey && kind === 'unit' ? 5 : 1;
          if (item !== 'yard' && (st === 'ready' || (st === 'built' && kind === 'building'))) {
            game.userPlay = true;
            w.issueCommand(sideNow, { type: 'produce', item, n: batchN });
          }
          app.sound?.play?.({ type: 'click' });
          if (ev?.shiftKey && kind === 'unit') {
            render(techTreeViewFaction);
          } else {
            close();
          }
        }
      };
    });
  }

  function toggle(forceOpen = null) {
    if (!techTreePanel) return;
    const open = forceOpen !== null ? forceOpen : techTreePanel.classList.contains('hidden');
    if (open) {
      techTreeViewFaction = null;
      manual?.classList.add('hidden');
      render();
      techTreePanel.hidden = false;
      techTreePanel.classList.remove('hidden');
    } else {
      close();
    }
  }

  function refreshIfOpen() {
    if (techTreePanel && !techTreePanel.classList.contains('hidden')) {
      render(techTreeViewFaction);
    }
  }

  function isOpen() {
    return !!(techTreePanel && !techTreePanel.classList.contains('hidden'));
  }

  game.toggleTechTree = toggle;
  document.getElementById('techTreeBtn')?.addEventListener('click', () => {
    app.sound?.play?.({ type: 'click' });
    toggle();
  });
  techTreePanel?.addEventListener('click', e => {
    if (e.target === techTreePanel) close();
  });

  return { render, toggle, close, refreshIfOpen, isOpen };
}
