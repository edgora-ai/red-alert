// L0/L1 Platform Core — Formal Game Cartridge Contract & Registry
// Enforces one-way platform reuse and strict isolation between independent games.

import { validateArenaAdapter } from './arenaAdapterContract.js';

const GAME_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const FORBIDDEN_PLAYER_COMMANDS = new Set([
  'audienceDrop',
  'audienceMutator',
  'audienceSupport',
  'suddenDeath',
  'onboardBonus',
]);

export function validateGameCartridge(cartridge) {
  if (!cartridge || typeof cartridge !== 'object') {
    throw new Error('GameCartridge must be an object');
  }
  if (!GAME_ID_RE.test(String(cartridge.id || ''))) {
    throw new Error(`Invalid GameCartridge id "${cartridge.id}" (expected /^[a-z0-9][a-z0-9_-]{1,31}$/)`);
  }
  if (!cartridge.title || typeof cartridge.title !== 'string') {
    throw new Error(`GameCartridge(${cartridge.id}): missing title`);
  }
  if (typeof cartridge.createMatch !== 'function') {
    throw new Error(`GameCartridge(${cartridge.id}): missing createMatch()`);
  }
  if (!(cartridge.allowedPlayerCommands instanceof Set) || cartridge.allowedPlayerCommands.size === 0) {
    throw new Error(`GameCartridge(${cartridge.id}): allowedPlayerCommands must be a non-empty Set`);
  }
  for (const forbidden of FORBIDDEN_PLAYER_COMMANDS) {
    if (cartridge.allowedPlayerCommands.has(forbidden)) {
      throw new Error(`GameCartridge(${cartridge.id}): allowedPlayerCommands must not expose server/cheat command "${forbidden}"`);
    }
  }
  if (!Array.isArray(cartridge.modes) || !cartridge.modes.length) {
    throw new Error(`GameCartridge(${cartridge.id}): modes must be a non-empty array`);
  }
  if (!Array.isArray(cartridge.maps) || !cartridge.maps.length) {
    throw new Error(`GameCartridge(${cartridge.id}): maps must be a non-empty array`);
  }
  if (cartridge.arenaAdapter) {
    validateArenaAdapter(cartridge.arenaAdapter, cartridge.id);
  }
  return cartridge;
}

export function defineGameCartridge(spec) {
  const allowed = spec?.allowedPlayerCommands instanceof Set
    ? new Set(spec.allowedPlayerCommands)
    : new Set(Array.isArray(spec?.allowedPlayerCommands) ? spec.allowedPlayerCommands : []);
  const cartridge = Object.freeze({
    version: '1.0.0',
    titleEn: spec?.titleEn || spec?.title || spec?.id || '',
    tagline: '',
    taglineEn: '',
    capabilities: Object.freeze({
      hasBaseBuilding: true,
      hasFog: true,
      hasMultiplayer: false,
      hasArena: Boolean(spec?.arenaAdapter),
      hasMobile: false,
      ...(spec?.capabilities || {}),
    }),
    arenaAdapter: null,
    mobileProfile: null,
    ...spec,
    allowedPlayerCommands: allowed,
    modes: Object.freeze([...(spec?.modes || [])]),
    maps: Object.freeze([...(spec?.maps || [])]),
  });
  return validateGameCartridge(cartridge);
}

export function createCartridgeRegistry(initial = []) {
  const byId = new Map();
  let defaultGameId = null;

  function register(cartridge) {
    validateGameCartridge(cartridge);
    if (byId.has(cartridge.id)) {
      throw new Error(`Duplicate GameCartridge registration: "${cartridge.id}"`);
    }
    byId.set(cartridge.id, cartridge);
    if (!defaultGameId) defaultGameId = cartridge.id;
    return cartridge;
  }

  for (const c of initial) register(c);

  return {
    register,
    has: id => byId.has(id),
    get: (id = defaultGameId) => byId.get(id || defaultGameId) || null,
    defaultId: () => defaultGameId,
    list: () => [...byId.values()].map(c => ({
      id: c.id,
      title: c.title,
      titleEn: c.titleEn,
      version: c.version,
      tagline: c.tagline,
      taglineEn: c.taglineEn,
      modes: [...c.modes],
      maps: [...c.maps],
      capabilities: { ...c.capabilities },
      hasArena: Boolean(c.arenaAdapter),
      arenaPresets: c.arenaAdapter ? [...c.arenaAdapter.presets] : [],
      arenaMaps: c.arenaAdapter ? [...c.arenaAdapter.maps] : [],
    })),
    listArenaGames: () => [...byId.values()].filter(c => Boolean(c.arenaAdapter)),
  };
}
