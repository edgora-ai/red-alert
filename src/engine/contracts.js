// L2 Reusable RTS Engine Core — Formal System Interface Contracts
// Defines explicit structural contracts between L1/L2 Engine and L4 Game implementations.
// Zero game-specific literals; 100% deterministic.

export const ENGINE_CONTRACTS = Object.freeze({
  SimWorld: Object.freeze({
    methods: [
      'tick',
      'issueCommand',
      'addUnit',
      'addBuilding',
      'killEntity',
      'teamOf',
      'allied',
      'hostile',
      'defOf',
    ],
    properties: ['entities', 'sideIds', 'sides', 'w', 'h'],
  }),
  RenderHost: Object.freeze({
    methods: [
      'render',
      'setWorld',
      'syncEntities',
      'syncFx',
      'disposeEntity',
      'destroy',
    ],
    properties: ['world'],
  }),
  HudHost: Object.freeze({
    methods: [
      'update',
      'setWorld',
      'refreshLanguage',
      'destroy',
    ],
    properties: ['world'],
  }),
  InputHost: Object.freeze({
    methods: [
      'onKey',
      'onDown',
      'onMove',
      'onUp',
      'rightCommand',
      'destroy',
    ],
    properties: ['world'],
  }),
  AudioHost: Object.freeze({
    methods: [
      'play',
      'playVoice',
      'playFoley',
      'setTacticalSlow',
      'destroy',
    ],
    properties: [],
  }),
});

/**
 * Validate an object against a named engine contract.
 * Returns `{ ok: boolean, contract: string, missingMethods: string[], missingProperties: string[] }`.
 */
export function validateContract(target, contractName) {
  const spec = ENGINE_CONTRACTS[contractName];
  if (!spec) {
    return {
      ok: false,
      contract: contractName,
      missingMethods: [`<unknown contract: ${contractName}>`],
      missingProperties: [],
    };
  }
  if (!target || typeof target !== 'object') {
    return {
      ok: false,
      contract: contractName,
      missingMethods: [...spec.methods],
      missingProperties: [...spec.properties],
    };
  }
  const missingMethods = spec.methods.filter(m => typeof target[m] !== 'function');
  const missingProperties = spec.properties.filter(p => !(p in target));
  return {
    ok: missingMethods.length === 0 && missingProperties.length === 0,
    contract: contractName,
    missingMethods,
    missingProperties,
  };
}

export function assertContract(target, contractName) {
  const res = validateContract(target, contractName);
  if (!res.ok) {
    const parts = [];
    if (res.missingMethods.length) parts.push(`methods=[${res.missingMethods.join(', ')}]`);
    if (res.missingProperties.length) parts.push(`props=[${res.missingProperties.join(', ')}]`);
    throw new Error(`Contract ${contractName} violation: missing ${parts.join(' ')}`);
  }
  return true;
}
