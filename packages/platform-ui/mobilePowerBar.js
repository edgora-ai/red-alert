// Reusable Platform Mobile UI — Generic Compact Power / Cooldown / Charge Dock Renderer
// Zero game-specific rules: games pass pure pill descriptors { id, icon, lbl, cls, cooling }.

export function createMobilePowerBar(el, { onActivate, onCoolingTap } = {}) {
  let lastSig = '';

  const onClick = e => {
    const btn = e.target?.closest?.('button[data-mpow]');
    if (!btn) return;
    e.stopPropagation?.();
    const id = btn.dataset.mpow;
    if (btn.classList.contains('cooling') || btn.getAttribute('aria-disabled') === 'true') {
      onCoolingTap?.(id, btn);
      return;
    }
    onActivate?.(id, btn);
  };

  el?.addEventListener?.('click', onClick);

  return {
    render(pills) {
      if (!el) return;
      if (!Array.isArray(pills) || !pills.length) {
        el.hidden = true;
        lastSig = '';
        return;
      }
      const sig = pills.map(p => `${p.id}:${p.cls || ''}:${p.lbl || ''}`).join('|');
      el.hidden = false;
      if (sig === lastSig) return;
      lastSig = sig;
      el.innerHTML = pills
        .map(p => {
          const isCooling = Boolean(p.cooling || String(p.cls || '').includes('cooling'));
          return `<button type="button" class="mpow-btn ${p.cls || ''}" data-mpow="${p.id}"${isCooling ? ' aria-disabled="true"' : ''}><span>${p.icon || ''}</span><b>${p.lbl || ''}</b></button>`;
        })
        .join('');
    },
    clear() {
      if (el) el.hidden = true;
      lastSig = '';
    },
    destroy() {
      el?.removeEventListener?.('click', onClick);
      lastSig = '';
    },
  };
}
