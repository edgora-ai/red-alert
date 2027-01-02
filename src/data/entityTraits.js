// L3 Red Alert Game Data — Declarative Entity Capability & Role Schema
// Plugs Red Alert's UNITS/BUILDINGS/WEAPONS/HERO_SKILLS into L2 `src/engine/capabilities.js`.
// Simulation, AI, Input, Renderer, and UI consume semantic roles/traits instead of raw `.type === '...'`.

import { UNITS, BUILDINGS, WEAPONS, HERO_SKILLS } from '../config.js';
import { createCapabilityRegistry } from '../engine/capabilities.js';

export const UNIT_VISUAL_TRAITS = {
  ghost:      { flyY: 1.05 },
  reaper:     { flyY: 1.45 },
  kirov:      { flyY: 2.20, heavyAir: true, crashHazard: true, epicUnit: true, hvUnit: true },
  gunship:    { flyY: 1.60, heavyAir: true, capitalAir: true, hvUnit: true },
  carrier:    { flyY: 2.80, heavyAir: true, capitalAir: true, epicUnit: true, hvUnit: true },
  cheetah:    { tracked: true, heavyGround: true },
  tyrant:     { tracked: true, heavyGround: true },
  hunter:     { tracked: true },
  mlrs:       { tracked: true, siegeArtillery: true, heavyGround: true },
  longsword:  { tracked: true, siegeArtillery: true, heavyGround: true },
  harvester:  { tracked: true },
  mcv:        { tracked: true, hvUnit: true },
  apoc:       { tracked: true, heavyApex: true, heavyGround: true, epicUnit: true, hvUnit: true },
  titan:      { heavyApex: true, heavyGround: true, epicUnit: true, hvUnit: true },
  prism:      { tracked: true, heavyGround: true, epicUnit: true },
  mirage:     { tracked: true },
  aurora:     { heavyGround: true },
  vanguard:   { overchargeTargets: ['laser', 'prism_tower'], hvUnit: true },
  volkov:     { overchargeTargets: ['tesla'], hvUnit: true },
  tesla_trooper: { overchargeTargets: ['tesla'] },
  falcon:     { riftHero: true, hvUnit: true },
};

export const BUILDING_VISUAL_TRAITS = {
  yard:        { topY: 1.50, commandHub: true, keyStructure: true },
  power:       { topY: 1.20, powerPlant: true },
  npower:      { topY: 1.35, powerPlant: true, volatilePower: true, keyStructure: true },
  refinery:    { topY: 1.10 },
  barracks:    { topY: 1.00, unitProducer: true, infantryProducer: true },
  factory:     { topY: 1.20, unitProducer: true, vehicleProducer: true, keyStructure: true },
  radar:       { topY: 1.40, techCenter: true, keyStructure: true },
  laser:       { topY: 1.00, searchlight: true },
  sam:         { topY: 1.00, searchlight: true },
  railgun:     { topY: 1.00, searchlight: true },
  repair:      { topY: 1.00 },
  prism_tower: { topY: 1.45, searchlight: true, relayTurret: true },
  tesla:       { topY: 1.10, searchlight: true, coilTurret: true },
  outpost:     { topY: 1.40, incomeLandmark: true, capturableLandmark: true },
  derrick:     { topY: 1.85, incomeLandmark: true, capturableLandmark: true },
  uplink:      { topY: 1.55, capturableLandmark: true },
  bridge_hut:  { topY: 0.95 },
  bunker_civ:  { topY: 1.65, searchlight: true },
  fuel_depot:  { topY: 0.92 },
  hospital:    { topY: 1.55, capturableLandmark: true },
};

export const RED_ALERT_CAPABILITIES = createCapabilityRegistry({
  units: UNITS,
  buildings: BUILDINGS,
  deriveUnit: (type, def) => {
    const v = UNIT_VISUAL_TRAITS[type] || {};
    const wep = def.weapon ? WEAPONS[def.weapon] : null;
    const roles = [];
    if (def.harvester) roles.push('harvester', 'eco_vip');
    if (def.deploys) roles.push('deployer', 'eco_vip');
    if (def.capture) roles.push('engineer', 'eco_vip');
    if (def.inf) roles.push('infantry');
    if (def.fly) roles.push('air');
    if (v.heavyAir) roles.push('heavy_air');
    if (v.tracked) roles.push('tracked');
    if (def.stealth) roles.push('stealth');
    if (def.amphibious) roles.push('amphibious');
    if ((def.transportCap || 0) > 0) roles.push('transport');
    if (def.uniqueHero) roles.push('unique_hero');
    if (HERO_SKILLS[type]) roles.push('hero_ult');
    if (v.siegeArtillery || (wep && wep.minRange)) roles.push('siege');
    if (wep?.canAir) roles.push('anti_air');
    if ((wep?.clearGarrison || 0) > 0) roles.push('garrison_clearer');
    if (v.overchargeTargets?.length) roles.push('overcharge_booster');
    if (v.riftHero) roles.push('rift_hero');
    if (v.heavyApex) roles.push('heavy_apex');
    if (v.crashHazard) roles.push('crash_hazard');
    if (v.heavyGround) roles.push('heavy_ground');
    if (v.epicUnit) roles.push('epic_unit');
    if (v.hvUnit) roles.push('hv_unit');
    if (v.capitalAir) roles.push('capital_air');
    return { roles, traits: v };
  },
  deriveBuilding: (type, def) => {
    const v = BUILDING_VISUAL_TRAITS[type] || {};
    const roles = [];
    if (v.commandHub) roles.push('command_hub');
    if (v.keyStructure) roles.push('key_structure');
    if (v.powerPlant) roles.push('power_plant');
    if (v.volatilePower) roles.push('volatile_power');
    if (def.refinery) roles.push('refinery');
    if (v.unitProducer) roles.push('unit_producer');
    if (v.infantryProducer) roles.push('infantry_producer');
    if (v.vehicleProducer) roles.push('vehicle_producer');
    if (v.techCenter) roles.push('tech_center');
    if (def.repair) roles.push('repair_bay');
    if (def.defense) roles.push('defense_turret');
    if (v.searchlight) roles.push('searchlight_turret');
    if (v.relayTurret) roles.push('relay_turret');
    if (v.coilTurret) roles.push('coil_turret');
    if ((def.garrisonCap || 0) > 0) roles.push('garrison_bunker');
    if (def.explosiveTrap) roles.push('explosive_trap');
    if (def.fieldHospital) roles.push('field_hospital');
    if (def.techUplink) roles.push('tech_uplink');
    if ((def.oilIncome || 0) > 0) roles.push('oil_derrick');
    if (def.bridgeHut) roles.push('bridge_hut');
    if (v.incomeLandmark) roles.push('income_landmark');
    if (v.capturableLandmark) roles.push('capturable_landmark');
    return { roles, traits: v };
  },
});

// Ergonomic capability predicates consumed by sim/world, sim/ai, render/input, render/ui, render/renderer
export const hasRole = (e, role, kindHint) => RED_ALERT_CAPABILITIES.hasRole(e, role, kindHint);
export const hasAnyRole = (e, roles, kindHint) => RED_ALERT_CAPABILITIES.hasAnyRole(e, roles, kindHint);
export const getTrait = (e, key, fallback, kindHint) => RED_ALERT_CAPABILITIES.getTrait(e, key, fallback, kindHint);

export const BUILDING_TOP_Y = Object.fromEntries(
  Object.entries(BUILDING_VISUAL_TRAITS).map(([k, v]) => [k, v.topY]),
);
export const UNIT_FLY_Y = Object.fromEntries(
  Object.entries(UNIT_VISUAL_TRAITS).filter(([, v]) => v.flyY).map(([k, v]) => [k, v.flyY]),
);
export const TRACKED_UNIT_TYPES = new Set(RED_ALERT_CAPABILITIES.typesWithRole('tracked', 'unit'));

export const isHarvester = (e) => hasRole(e, 'harvester', 'unit');
export const isCommandHub = (e) => hasRole(e, 'command_hub', 'building');
export const isDeployer = (e) => hasRole(e, 'deployer', 'unit');
export const isEngineer = (e) => hasRole(e, 'engineer', 'unit');
export const isEcoVip = (e) => hasRole(e, 'eco_vip', 'unit');
export const isRefinery = (e) => hasRole(e, 'refinery', 'building');
export const isUnitProducer = (e) => hasRole(e, 'unit_producer', 'building');
export const isInfantryProducer = (e) => hasRole(e, 'infantry_producer', 'building');
export const isVehicleProducer = (e) => hasRole(e, 'vehicle_producer', 'building');
export const isTechCenter = (e) => hasRole(e, 'tech_center', 'building');
export const isRepairBay = (e) => hasRole(e, 'repair_bay', 'building');
export const isPowerPlant = (e) => hasRole(e, 'power_plant', 'building');
export const isVolatilePowerPlant = (e) => hasRole(e, 'volatile_power', 'building');
export const isGarrisonBunker = (e) => hasRole(e, 'garrison_bunker', 'building');
export const isExplosiveTrap = (e) => hasRole(e, 'explosive_trap', 'building');
export const isFieldHospital = (e) => hasRole(e, 'field_hospital', 'building');
export const isTechUplink = (e) => hasRole(e, 'tech_uplink', 'building');
export const isOilDerrick = (e) => hasRole(e, 'oil_derrick', 'building');
export const isBridgeHut = (e) => hasRole(e, 'bridge_hut', 'building');
export const isIncomeLandmark = (e) => hasRole(e, 'income_landmark', 'building');
export const isCapturableLandmark = (e) => hasRole(e, 'capturable_landmark', 'building');
export const isTransportUnit = (e) => hasRole(e, 'transport', 'unit');
export const isGarrisonClearer = (e) => hasRole(e, 'garrison_clearer', 'unit');
export const isHeavyAir = (e) => hasRole(e, 'heavy_air', 'unit');
export const isTrackedVehicle = (e) => hasRole(e, 'tracked', 'unit');
export const isSearchlightTurret = (e) => hasRole(e, 'searchlight_turret', 'building');
export const isRelayTurret = (e) => hasRole(e, 'relay_turret', 'building');
export const isCoilTurret = (e) => hasRole(e, 'coil_turret', 'building');

// Shared visibility check for L3 declarative rule packs (alertRules, indicatorSpecs, tetherProviders)
export function isEntityVisible(world, e) {
  if (!e || e.dead) return false;
  if (typeof world?.isEntityVisible === 'function') return world.isEntityVisible(e);
  if (world?.noFog || world?.spectating || world?.replaying || world?.allied?.(world.localSide, e.side)) return true;
  if (!world?.fog || !world?.idx) return true;
  const tx = Math.floor(e.x), ty = Math.floor(e.y);
  if (world.inBounds && !world.inBounds(tx, ty)) return false;
  return world.fog[world.idx(tx, ty)] >= (e.kind === 'building' ? 1 : 2);
}

// Declarative unit radio voice classification (lives in L3 data so L4 sim never imports audio/voiceCatalog.js)
const VOICE_CLASS_RANK = { titan: 7, heavy: 6, air: 5, prism: 4, tank: 3, eng: 2, inf: 1 };

export function classifyUnitVoice(unitType, unitDef = null) {
  if (!unitType) return 'tank';
  if (unitType === 'titan') return 'titan';
  if (unitType === 'apoc' || unitType === 'kirov' || unitType === 'tyrant' || unitType === 'mcv' || unitType === 'volkov' || unitType === 'hovercraft' || unitType === 'tesla_trooper' || unitType === 'terror_drone') return 'heavy';
  if (unitType === 'falcon' || unitType === 'gunship' || unitType === 'reaper' || unitType === 'carrier' || unitDef?.fly) return 'air';
  if (unitType === 'prism' || unitType === 'mirage' || unitType === 'tesla' || unitType === 'vanguard' || unitType === 'aurora') return 'prism';
  if (unitType === 'engineer' || unitDef?.capture) return 'eng';
  if (unitDef?.inf || unitType === 'rifle' || unitType === 'rocket' || unitType === 'aa' || unitType === 'sniper' || unitType === 'flamer') return 'inf';
  return 'tank';
}

export function pickGroupVoiceClass(units, getDef = null) {
  if (!units?.length) return null;
  let best = null;
  let bestScore = -1;
  for (const u of units) {
    if (!u || u.kind === 'building') continue;
    const cls = classifyUnitVoice(u.type, getDef ? getDef(u) : null);
    const score = (VOICE_CLASS_RANK[cls] || 0) + (u.level || 0) * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = cls;
    }
  }
  return best;
}
export const isRiftHero = (e) => hasRole(e, 'rift_hero', 'unit');
export const isHeroUltUnit = (e) => hasRole(e, 'hero_ult', 'unit');
export const isCrashHazardUnit = (e) => hasRole(e, 'crash_hazard', 'unit');
export const isHeavyApexUnit = (e) => hasRole(e, 'heavy_apex', 'unit');
export const isHeavyGroundVehicle = (e) => hasRole(e, 'heavy_ground', 'unit');
export const isEpicUnit = (e) => hasRole(e, 'epic_unit', 'unit');
export const isHighValueUnit = (e) => hasRole(e, 'hv_unit', 'unit');
export const isKeyStructure = (e) => hasRole(e, 'key_structure', 'building');
export const isCapitalAir = (e) => hasRole(e, 'capital_air', 'unit');

export function canOverchargeTarget(unit, building) {
  if (!unit || !building || building.kind !== 'building') return false;
  const targets = getTrait(unit, 'overchargeTargets', null, 'unit');
  return Array.isArray(targets) && targets.includes(building.type);
}

export function getEntityTopY(typeOrEntity) {
  return getTrait(typeOrEntity, 'topY', 1.2, 'building');
}

export function getEntityFlyY(typeOrEntity) {
  return getTrait(typeOrEntity, 'flyY', 1.25, 'unit');
}
