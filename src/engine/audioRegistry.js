// L2 Reusable RTS Engine Core — Declarative Audio Event Registry
// Zero game-specific literals or WebAudio globals; game packs map sim event types onto AudioHost primitives.

export class AudioEventRegistry {
  constructor(handlers = {}) {
    this._handlers = new Map();
    this._middlewares = [];
    this.registerMany(handlers);
  }

  register(type, handler) {
    if (!type || typeof handler !== 'function') {
      throw new TypeError(`AudioEventRegistry.register: invalid handler for "${type}"`);
    }
    this._handlers.set(type, handler);
    return this;
  }

  registerMany(map = {}) {
    for (const [type, handler] of Object.entries(map)) {
      this.register(type, handler);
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
      throw new TypeError('AudioEventRegistry.use: middleware must be a function');
    }
    if (prepend) this._middlewares.unshift(middleware);
    else this._middlewares.push(middleware);
    return () => {
      const idx = this._middlewares.indexOf(middleware);
      if (idx >= 0) this._middlewares.splice(idx, 1);
    };
  }

  /**
   * Dispatch a sound event `(audioHost, event, spatialFn, cam)`.
   * Runs composable middleware even for unknown event types (for telemetry/logging).
   */
  dispatch(audioHost, event, spatialFn, cam = null) {
    if (!event || typeof event.type !== 'string') return { handled: false, result: undefined };
    const handler = this._handlers.get(event.type);
    const invoke = () => (handler
      ? { handled: true, result: handler(audioHost, event, spatialFn, cam) }
      : { handled: false, result: undefined });
    if (!this._middlewares.length) return invoke();
    let idx = 0;
    const next = () => {
      if (idx < this._middlewares.length) {
        const mw = this._middlewares[idx++];
        return mw(audioHost, event, spatialFn, cam, next);
      }
      return invoke();
    };
    const out = next();
    if (out && typeof out === 'object' && 'handled' in out) return out;
    return { handled: !!handler, result: out };
  }
}

export function createAudioEventRegistry(handlers = {}) {
  return new AudioEventRegistry(handlers);
}
