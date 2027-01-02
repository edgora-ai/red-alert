// L0/L1 Platform Core — Formal Arena Game Adapter Contract
// Enables the Authoritative Arena Server (MCP / REST / WS / ELO) to host ANY deterministic game cartridge
// without hardcoding game-specific unit types, maps, or rules.

const REQUIRED_ADAPTER_FNS = [
  'buildPresetSeats',
  'createArenaMatch',
  'observe',
  'executeActions',
  'computeHash',
  'isAllowedCommand',
  'getCatalog',
];

export function validateArenaAdapter(adapter, gameId = '<unknown>') {
  if (!adapter || typeof adapter !== 'object') {
    throw new Error(`ArenaAdapter(${gameId}): adapter must be an object`);
  }
  for (const fn of REQUIRED_ADAPTER_FNS) {
    if (typeof adapter[fn] !== 'function') {
      throw new Error(`ArenaAdapter(${gameId}): missing required method "${fn}()"`);
    }
  }
  if (!adapter.defaultPreset || typeof adapter.defaultPreset !== 'string') {
    throw new Error(`ArenaAdapter(${gameId}): missing defaultPreset string`);
  }
  if (!adapter.defaultMap || typeof adapter.defaultMap !== 'string') {
    throw new Error(`ArenaAdapter(${gameId}): missing defaultMap string`);
  }
  if (!Array.isArray(adapter.presets) || !adapter.presets.length) {
    throw new Error(`ArenaAdapter(${gameId}): presets must be a non-empty array`);
  }
  if (!Array.isArray(adapter.maps) || !adapter.maps.length) {
    throw new Error(`ArenaAdapter(${gameId}): maps must be a non-empty array`);
  }
  return adapter;
}

export function defineArenaAdapter(spec) {
  const adapter = Object.freeze({
    defaultMode: 'classic',
    modes: ['classic'],
    supportsBroadcast: false,
    supportsAudience: false,
    systemCommands: new Set(),
    formatActionBrief: (cmd) => String(cmd?.type || 'action'),
    createDemoBotPlan: null,
    ...spec,
  });
  return validateArenaAdapter(adapter, spec?.gameId || '<adapter>');
}
