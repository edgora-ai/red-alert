// L2 Reusable RTS Engine Core — Declarative 3D VFX Lifecycle Registry
// Zero game-specific literals or Three.js dependencies; lets game packs register custom FX types
// with clean init/update/dispose hooks and composable middleware (e.g. fog-of-war gating, telemetry).

export class FxRegistry {
  constructor(handlers = {}) {
    this._handlers = new Map();
    this._middlewares = [];
    this._inited = new WeakSet();
    this.registerMany(handlers);
  }

  /**
   * Register an FX handler for `type`.
   * Accepts either a function `(ren, fx, ctx) => void` or `{ init?, update?, dispose? }`.
   */
  register(type, spec) {
    if (!type || (!spec || (typeof spec !== 'function' && typeof spec !== 'object'))) {
      throw new TypeError(`FxRegistry.register: invalid handler for "${type}"`);
    }
    const normalized = typeof spec === 'function'
      ? { init: null, update: spec, dispose: null }
      : { init: spec.init || null, update: spec.update || null, dispose: spec.dispose || null };
    this._handlers.set(type, normalized);
    return this;
  }

  registerMany(map = {}) {
    for (const [type, spec] of Object.entries(map)) {
      this.register(type, spec);
    }
    return this;
  }

  unregister(type) {
    return this._handlers.delete(type);
  }

  has(type) {
    return this._handlers.has(type);
  }

  listTypes() {
    return [...this._handlers.keys()];
  }

  use(middleware, { prepend = false } = {}) {
    if (typeof middleware !== 'function') {
      throw new TypeError('FxRegistry.use: middleware must be a function');
    }
    if (prepend) this._middlewares.unshift(middleware);
    else this._middlewares.push(middleware);
    return () => {
      const idx = this._middlewares.indexOf(middleware);
      if (idx >= 0) this._middlewares.splice(idx, 1);
    };
  }

  /**
   * Dispatch a single FX record for the current frame.
   * Returns `true` if a registered handler claimed `fx.type`, `false` otherwise.
   */
  dispatch(ren, fx, ctx = {}) {
    if (!fx || typeof fx.type !== 'string') return false;
    const spec = this._handlers.get(fx.type);
    if (!spec) return false;
    const invoke = () => {
      if (!this._inited.has(fx)) {
        this._inited.add(fx);
        spec.init?.(ren, fx, ctx);
      }
      spec.update?.(ren, fx, ctx);
      return true;
    };
    if (!this._middlewares.length) return invoke();
    let idx = 0;
    const next = () => {
      if (idx < this._middlewares.length) {
        const mw = this._middlewares[idx++];
        return mw(ren, fx, ctx, next);
      }
      return invoke();
    };
    return next() !== false;
  }

  /**
   * Dispose a completed FX record via its custom `dispose` hook if registered, else fallback.
   */
  dispose(ren, fx, fallback = null) {
    if (!fx) return false;
    this._inited.delete(fx);
    const spec = this._handlers.get(fx.type);
    if (spec?.dispose) {
      spec.dispose(ren, fx);
      return true;
    }
    if (fallback) fallback(ren, fx);
    return false;
  }
}

export function createFxRegistry(handlers = {}) {
  return new FxRegistry(handlers);
}
