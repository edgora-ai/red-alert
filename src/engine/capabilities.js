// L2 Reusable RTS Engine Core — Game-Agnostic Entity Capability & Role Schema Registry
// Zero game-specific entity names: works for any RTS unit/building/weapon dictionary.

export class CapabilityRegistry {
  constructor() {
    this._unitTraits = new Map();
    this._buildingTraits = new Map();
    this._roleToUnitTypes = new Map();
    this._roleToBuildingTypes = new Map();
  }

  /**
   * Register entity definitions and compile declarative role/trait indexes.
   * @param {object} schema
   * @param {Record<string, object>} [schema.units]
   * @param {Record<string, object>} [schema.buildings]
   * @param {(type: string, def: object) => { roles?: string[], traits?: Record<string, any> }} [schema.deriveUnit]
   * @param {(type: string, def: object) => { roles?: string[], traits?: Record<string, any> }} [schema.deriveBuilding]
   */
  registerSchema({ units = {}, buildings = {}, deriveUnit = null, deriveBuilding = null } = {}) {
    for (const [type, def] of Object.entries(units)) {
      const derived = deriveUnit ? (deriveUnit(type, def) || {}) : {};
      const roles = new Set([...(def.roles || []), ...(derived.roles || [])]);
      const traits = { ...def, ...(derived.traits || {}) };
      this._unitTraits.set(type, { type, kind: 'unit', roles, traits });
      for (const r of roles) {
        if (!this._roleToUnitTypes.has(r)) this._roleToUnitTypes.set(r, new Set());
        this._roleToUnitTypes.get(r).add(type);
      }
    }
    for (const [type, def] of Object.entries(buildings)) {
      const derived = deriveBuilding ? (deriveBuilding(type, def) || {}) : {};
      const roles = new Set([...(def.roles || []), ...(derived.roles || [])]);
      const traits = { ...def, ...(derived.traits || {}) };
      this._buildingTraits.set(type, { type, kind: 'building', roles, traits });
      for (const r of roles) {
        if (!this._roleToBuildingTypes.has(r)) this._roleToBuildingTypes.set(r, new Set());
        this._roleToBuildingTypes.get(r).add(type);
      }
    }
    return this;
  }

  getEntry(entityOrType, kindHint = null) {
    if (!entityOrType) return null;
    if (typeof entityOrType === 'string') {
      if (kindHint === 'unit') return this._unitTraits.get(entityOrType) || null;
      if (kindHint === 'building') return this._buildingTraits.get(entityOrType) || null;
      return this._unitTraits.get(entityOrType) || this._buildingTraits.get(entityOrType) || null;
    }
    const t = entityOrType.type;
    if (!t) return null;
    if (entityOrType.kind === 'building') return this._buildingTraits.get(t) || null;
    if (entityOrType.kind === 'unit') return this._unitTraits.get(t) || null;
    return this._unitTraits.get(t) || this._buildingTraits.get(t) || null;
  }

  hasRole(entityOrType, role, kindHint = null) {
    const entry = this.getEntry(entityOrType, kindHint);
    return !!(entry && entry.roles.has(role));
  }

  hasAnyRole(entityOrType, roles, kindHint = null) {
    const entry = this.getEntry(entityOrType, kindHint);
    if (!entry) return false;
    for (const r of roles) {
      if (entry.roles.has(r)) return true;
    }
    return false;
  }

  getRoles(entityOrType, kindHint = null) {
    const entry = this.getEntry(entityOrType, kindHint);
    return entry ? [...entry.roles] : [];
  }

  getTrait(entityOrType, key, fallback = undefined, kindHint = null) {
    const entry = this.getEntry(entityOrType, kindHint);
    if (!entry || entry.traits[key] === undefined) return fallback;
    return entry.traits[key];
  }

  hasTrait(entityOrType, key, kindHint = null) {
    return !!this.getTrait(entityOrType, key, false, kindHint);
  }

  typesWithRole(role, kind = 'any') {
    const out = new Set();
    if (kind === 'any' || kind === 'unit') {
      for (const t of this._roleToUnitTypes.get(role) || []) out.add(t);
    }
    if (kind === 'any' || kind === 'building') {
      for (const t of this._roleToBuildingTypes.get(role) || []) out.add(t);
    }
    return [...out];
  }

  filterByRole(entities, role) {
    const out = [];
    for (const e of entities || []) {
      if (e && !e.dead && this.hasRole(e, role)) out.push(e);
    }
    return out;
  }

  countByRole(entities, role) {
    let n = 0;
    for (const e of entities || []) {
      if (e && !e.dead && this.hasRole(e, role)) n++;
    }
    return n;
  }

  findFirstByRole(entities, role, predicate = null) {
    for (const e of entities || []) {
      if (!e || e.dead || !this.hasRole(e, role)) continue;
      if (!predicate || predicate(e)) return e;
    }
    return null;
  }
}

export function createCapabilityRegistry(schema = null) {
  const reg = new CapabilityRegistry();
  if (schema) reg.registerSchema(schema);
  return reg;
}
