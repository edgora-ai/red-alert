// L2 Reusable RTS Engine Core — Deterministic Command Bus & Middleware Registry
// Decouples simulation command routing from monolithic switch statements.
// Zero game-specific entity names; 100% deterministic.

export class CommandRegistry {
  constructor() {
    this._handlers = new Map();
    this._meta = new Map();
    this._middlewares = [];
  }

  /**
   * Register a single command handler.
   * @param {string} type
   * @param {(world: any, side: string, cmd: object) => any} handler
   * @param {object} [meta] Optional metadata (category, requiresLiveWorld, description)
   */
  register(type, handler, meta = {}) {
    if (!type || typeof handler !== 'function') {
      throw new Error('CommandRegistry.register requires (type, handlerFn)');
    }
    this._handlers.set(type, handler);
    this._meta.set(type, { type, ...meta });
    return this;
  }

  /**
   * Register a dictionary of `{ [type]: handlerFn | { handler, meta } }`.
   */
  registerMany(handlers = {}) {
    for (const [type, entry] of Object.entries(handlers)) {
      if (typeof entry === 'function') {
        this.register(type, entry);
      } else if (entry && typeof entry.handler === 'function') {
        this.register(type, entry.handler, entry.meta || {});
      }
    }
    return this;
  }

  unregister(type) {
    this._handlers.delete(type);
    this._meta.delete(type);
    return this;
  }

  has(type) {
    return this._handlers.has(type);
  }

  listTypes() {
    return [...this._handlers.keys()];
  }

  getMeta(type) {
    return this._meta.get(type) || null;
  }

  /**
   * Attach a deterministic middleware `(world, side, cmd, next) => any`.
   * Pass `{ prepend: true }` to place an outermost interceptor (e.g. lockstep transport).
   * Returns an unsubscribe function.
   */
  use(middleware, opts = null) {
    if (typeof middleware !== 'function') {
      throw new Error('CommandRegistry.use requires a middleware function');
    }
    if (opts && opts.prepend) this._middlewares.unshift(middleware);
    else this._middlewares.push(middleware);
    return () => {
      const idx = this._middlewares.indexOf(middleware);
      if (idx >= 0) this._middlewares.splice(idx, 1);
    };
  }

  /**
   * Dispatch a command through registered middleware and its target handler.
   * Returns `{ handled: boolean, result: any }`.
   */
  dispatch(world, side, cmd) {
    if (!cmd || !cmd.type) return { handled: false, result: undefined };
    const handler = this._handlers.get(cmd.type) || null;

    let idx = 0;
    const mws = this._middlewares;
    const next = () => {
      if (idx < mws.length) {
        const mw = mws[idx++];
        return mw(world, side, cmd, next);
      }
      return handler ? handler(world, side, cmd) : undefined;
    };
    const result = next();
    return { handled: !!handler, result };
  }
}

export function createCommandRegistry(handlers = null) {
  const reg = new CommandRegistry();
  if (handlers) reg.registerMany(handlers);
  return reg;
}
