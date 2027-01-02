// Star Rift Mode Plugin — Clean L2 ModePlugin Implementation for Star Core Capture Arena
// Encapsulates all Rift-specific hooks so core RTS sim (`worldCore`, `worldPipeline`, `combat`, etc.)
// remains free of hardcoded Star Rift branches.

import { RIFT } from '../config.js';
import { defineModePlugin } from '../engine/modePlugin.js';
import { dist } from './util.js';
import { initRift, updateRift, onRiftKill } from './rift.js';
import { hasRiftModule, addNovaCharge } from './riftState.js';

export const RIFT_MODE_PLUGIN = defineModePlugin({
  id: 'star-rift',
  features: {
    crates: false,
    objectives: false,
    doctrines: false,
    rewards: false,
    overdrive: false,
    combinedArms: false,
    endgameSweep: false,
    lastStand: false,
  },

  init(world) {
    initRift(world);
  },

  onTick(world) {
    if (world.rift) updateRift(world);
  },

  onEntityRemoved(world, entity) {
    if (world.rift?.pilots?.[entity.side]?.unit === entity) {
      world.rift.pilots[entity.side] = { respawnAt: world.tickCount + RIFT.respawn };
    }
  },

  onHostileKill(world, victim, killer) {
    if (world.rift) onRiftKill(world, victim, killer);
  },

  modifyFireCooldown(world, entity, mul) {
    if (!world.rift || entity.kind !== 'unit') return mul;
    for (const side of world.sideIds) {
      if (!world.allied(side, entity.side) || !hasRiftModule(world, side, 'fireAura')) continue;
      const hero = world.rift.pilots[side]?.unit;
      if (hero && !hero.dead && dist(entity.x, entity.y, hero.x, hero.y) <= 5) {
        return mul * (1 / 1.2);
      }
    }
    return mul;
  },

  modifyIncomingDamage(world, target, damage, src) {
    if (!world.rift) return damage;
    if (target.kind === 'unit') {
      for (const side of world.sideIds) {
        const hero = world.rift.pilots[side]?.unit;
        if (!hero?.field || !world.allied(side, target.side) || dist(target.x, target.y, hero.x, hero.y) > RIFT.field.radius) {
          continue;
        }
        const absorbed = damage * RIFT.field.absorb;
        damage -= absorbed;
        hero.field.charge = Math.min(RIFT.field.cap, hero.field.charge + absorbed);
        addNovaCharge(world, side, absorbed * RIFT.nova.absorbRate);
        if (absorbed >= 4) {
          world.fx.push({ type: 'absorb', side, x1: target.x, y1: target.y, x2: hero.x, y2: hero.y, ttl: 10, max: 10 });
        }
        break;
      }
    }
    if (src?.type === 'falcon' && damage > 0 && src.side !== target.side) {
      addNovaCharge(world, src.side, damage * RIFT.nova.dmgRate);
    }
    return damage;
  },

  checkVictory(world) {
    if (!world.rift) return null;
    const scored = world.teams.find(team => (world.rift.score[team] || 0) >= RIFT.goal);
    return scored ? { winner: scored, reason: '星核达标' } : null;
  },

  compareTimeout(world, left, right) {
    if (!world.rift) return 0;
    return (world.rift.score[right] || 0) - (world.rift.score[left] || 0);
  },
});
