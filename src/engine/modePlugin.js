// L2 Reusable Engine Primitive — Game Mode Plugin & Feature-Flag Contract
// Decouples specialized game modes from core RTS simulation loops with zero game-specific literals.

export const DEFAULT_MODE_FEATURES = Object.freeze({
  crates: true,
  objectives: true,
  doctrines: true,
  rewards: true,
  overdrive: true,
  combinedArms: true,
  endgameSweep: true,
  lastStand: true,
});

export function resolveModeFeatures(plugin = null, overrides = null) {
  return Object.freeze({
    ...DEFAULT_MODE_FEATURES,
    ...(plugin?.features || null),
    ...(overrides || null),
  });
}

export function defineModePlugin(spec) {
  if (!spec || typeof spec !== 'object' || typeof spec.id !== 'string' || !spec.id.trim()) {
    throw new Error('ModePlugin requires a non-empty string id');
  }
  const features = resolveModeFeatures({ features: spec.features });
  const hookNames = [
    'init',
    'onTick',
    'onEntityRemoved',
    'onHostileKill',
    'modifyFireCooldown',
    'modifyIncomingDamage',
    'checkVictory',
    'compareTimeout',
  ];
  const plugin = { id: spec.id.trim(), features };
  for (const name of hookNames) {
    if (spec[name] != null) {
      if (typeof spec[name] !== 'function') {
        throw new Error(`ModePlugin "${plugin.id}" hook "${name}" must be a function`);
      }
      plugin[name] = spec[name];
    }
  }
  return Object.freeze(plugin);
}
