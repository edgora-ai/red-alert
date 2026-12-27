// L2 Reusable RTS Engine Core — Structured Tabbed Field Manual Renderer
// Replaces monolithic wall-of-text help pages with clean, scannable interactive tabs.
// Zero game-specific entity names; uses standard `hidden` & `aria-selected` plus `.active` classes.

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render structured manual sections into clean tabbed HTML.
 * @param {object} manual - { title, subtitle, tabs: [{ id, label, groups: [{ heading, items: [{ key?, text }] }] }] }
 */
export function renderStructuredManualHtml(manual) {
  if (!manual || !Array.isArray(manual.tabs) || !manual.tabs.length) return '';
  const nav = manual.tabs.map((tab, i) =>
    `<button type="button" class="help-tab-btn${i === 0 ? ' active' : ''}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" data-help-tab="${escHtml(tab.id)}">${escHtml(tab.label)}</button>`
  ).join('');

  const panes = manual.tabs.map((tab, i) => {
    const groupsHtml = (tab.groups || []).map(g => {
      const rows = (g.items || []).map(item => {
        const keyBadge = item.key ? `<kbd>${escHtml(item.key)}</kbd> ` : '';
        return `<li>${keyBadge}${escHtml(item.text)}</li>`;
      }).join('');
      return `<div class="help-sec"><h4>${escHtml(g.heading)}</h4><ul>${rows}</ul></div>`;
    }).join('');
    return `<div class="help-tab-pane${i === 0 ? ' active' : ''}" role="tabpanel" data-help-pane="${escHtml(tab.id)}"${i === 0 ? '' : ' hidden'}>${groupsHtml}</div>`;
  }).join('');

  const header = manual.title
    ? `<div class="help-manual-head"><div class="help-manual-title">${escHtml(manual.title)}</div>${manual.subtitle ? `<div class="help-manual-sub">${escHtml(manual.subtitle)}</div>` : ''}</div>`
    : '';

  return `<div class="help-structured">${header}<div class="help-tab-bar" role="tablist">${nav}</div><div class="help-tab-panes">${panes}</div></div>`;
}

/**
 * Attach delegated click handling for `.help-tab-btn` inside a container element.
 * Returns an `unbind()` cleanup function.
 */
export function bindManualTabs(container) {
  if (!container) return () => {};
  if (container._manualTabsUnbind) return container._manualTabsUnbind;
  const onClick = ev => {
    const btn = ev.target?.closest?.('.help-tab-btn');
    if (!btn || !container.contains(btn)) return;
    const id = btn.dataset.helpTab;
    if (!id) return;
    for (const b of container.querySelectorAll('.help-tab-btn')) {
      const active = b.dataset.helpTab === id;
      b.classList.toggle('active', active);
      b.setAttribute?.('aria-selected', active ? 'true' : 'false');
    }
    for (const p of container.querySelectorAll('.help-tab-pane')) {
      const active = p.dataset.helpPane === id;
      p.classList.toggle('active', active);
      p.hidden = !active;
    }
  };
  container.addEventListener('click', onClick);
  const unbind = () => {
    container.removeEventListener('click', onClick);
    delete container._manualTabsUnbind;
    delete container._manualTabsBound;
  };
  container._manualTabsBound = true;
  container._manualTabsUnbind = unbind;
  return unbind;
}
