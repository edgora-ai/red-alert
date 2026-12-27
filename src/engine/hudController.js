// L2 Reusable RTS Engine Core — Modular HUD Panel Controller Registry
// Turns monolithic UI god-classes into composable, cadence-controlled panel controllers.
// Zero game-specific literals; 100% deterministic.

export class HudPanelRegistry {
  constructor() {
    this._panels = [];
    this._byId = new Map();
    this._mounted = false;
  }

  /**
   * Register a HUD panel controller.
   * @param {object} panel
   * @param {string} panel.id
   * @param {number} [panel.order=50]
   * @param {number} [panel.cadence=1] Update every N frames (1 = every frame)
   * @param {(ctx: any) => void} [panel.mount]
   * @param {(ctx: any) => void} panel.update
   * @param {(ctx: any) => void} [panel.refreshLanguage]
   * @param {(ctx: any) => void} [panel.dispose]
   * @param {boolean} [panel.enabled=true]
   */
  register(panel) {
    if (!panel || !panel.id || typeof panel.update !== 'function') {
      throw new Error('HudPanelRegistry.register requires { id, update }');
    }
    if (this._byId.has(panel.id)) this.unregister(panel.id);
    const entry = {
      id: panel.id,
      order: panel.order ?? 50,
      cadence: Math.max(1, Math.floor(panel.cadence ?? 1)),
      enabled: panel.enabled !== false,
      mount: typeof panel.mount === 'function' ? panel.mount : null,
      update: panel.update,
      refreshLanguage: typeof panel.refreshLanguage === 'function' ? panel.refreshLanguage : null,
      dispose: typeof panel.dispose === 'function' ? panel.dispose : null,
    };
    this._byId.set(entry.id, entry);
    this._panels.push(entry);
    this._panels.sort((a, b) => a.order - b.order);
    return this;
  }

  registerMany(panels = []) {
    for (const p of panels) this.register(p);
    return this;
  }

  unregister(id) {
    const existing = this._byId.get(id);
    if (!existing) return this;
    this._byId.delete(id);
    const idx = this._panels.indexOf(existing);
    if (idx >= 0) this._panels.splice(idx, 1);
    return this;
  }

  setEnabled(id, enabled) {
    const entry = this._byId.get(id);
    if (entry) entry.enabled = !!enabled;
    return this;
  }

  listPanels() {
    return this._panels.map(p => p.id);
  }

  mountAll(ctx) {
    this._mounted = true;
    for (const p of this._panels) {
      if (p.mount) p.mount(ctx);
    }
  }

  updateAll(ctx, frameTick = 0) {
    let ran = 0;
    for (let i = 0; i < this._panels.length; i++) {
      const p = this._panels[i];
      if (!p.enabled) continue;
      if (p.cadence > 1 && (frameTick % p.cadence) !== 0) continue;
      p.update(ctx);
      ran++;
    }
    return ran;
  }

  refreshAllLanguages(ctx) {
    let ran = 0;
    for (const p of this._panels) {
      if (p.refreshLanguage) {
        p.refreshLanguage(ctx);
        ran++;
      }
    }
    return ran;
  }

  disposeAll(ctx) {
    for (const p of this._panels) {
      if (p.dispose) p.dispose(ctx);
    }
    this._mounted = false;
  }
}

export function createHudPanelRegistry(panels = null) {
  const reg = new HudPanelRegistry();
  if (panels) reg.registerMany(panels);
  return reg;
}
