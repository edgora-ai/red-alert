// L3 Red Alert Game Data — 3D Support & Tactical Tether Providers
// Plugs Red Alert's 6 beam families into L2 `src/engine/tetherSystem.js` using capability queries.

import { UNITS, ECON, TERRAIN_RULES } from '../config.js';
import { forEachInRadius } from '../engine/spatial.js';
import { createTetherRegistry } from '../engine/tetherSystem.js';
import {
  isRelayTurret,
  isRepairBay,
  isFieldHospital,
  isHarvester,
  isDeployer,
  isRefinery,
  isEngineer,
} from './entityTraits.js';

function isEntityVisible(world, e) {
  if (!e || e.dead) return false;
  if (typeof world?.isEntityVisible === 'function') return world.isEntityVisible(e);
  if (world?.noFog || world?.spectating || world?.replaying || world?.allied?.(world.localSide, e.side)) return true;
  if (!world?.fog || !world?.idx) return true;
  return world.fog[world.idx(Math.floor(e.x), Math.floor(e.y))] >= (e.kind === 'building' ? 1 : 2);
}

export const RED_ALERT_TETHER_REGISTRY = createTetherRegistry({ maxTethers: 24 })
  // 1) Prism Tower relay conduits
  .registerProvider({
    id: 'prismRelay',
    priority: 95,
    collect(world, _ctx, remaining) {
      const out = [];
      const relays = [];
      for (const b of world.entities?.values?.() || []) {
        if (b.dead || b.kind !== 'building' || !isRelayTurret(b) || !isEntityVisible(world, b)) continue;
        const online = !b.poweredOff && !(b.stun > 0) && (!world.power?.[b.side]?.low || (b.overcharged || 0) > 0);
        if (online) relays.push(b);
      }
      for (let i = 0; i < relays.length && out.length < remaining; i++) {
        const a = relays[i];
        const maxR = 7.8 + (world.subFaction?.[a.side]?.prismLinkBonusRange || 0);
        for (let j = i + 1; j < relays.length && out.length < remaining; j++) {
          const b = relays[j];
          if (!world.allied(a.side, b.side)) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) <= maxR) {
            const boosted = (a.overcharged || 0) > 0 || (b.overcharged || 0) > 0;
            out.push({
              kind: 'prismRelay',
              x0: a.x, y0: a.y, lift0: 1.50,
              x1: b.x, y1: b.y, lift1: 1.50,
              color: boosted ? 0xffe27a : 0x5ef6ff,
              targetRing: false,
            });
          }
        }
      }
      return out;
    },
  })
  // 2) Repair Bay weld beams
  .registerProvider({
    id: 'repairTether',
    priority: 85,
    collect(world, _ctx, remaining) {
      const out = [];
      const repR = ECON.repair?.radius || 3.2;
      for (const bay of world.entities?.values?.() || []) {
        if (out.length >= remaining) break;
        if (bay.dead || bay.kind !== 'building' || !isRepairBay(bay) || !isEntityVisible(world, bay)) continue;
        const online = !bay.poweredOff && !(bay.stun > 0) && (!world.power?.[bay.side]?.low || (bay.overcharged || 0) > 0);
        if (!online) continue;
        const cands = [];
        forEachInRadius(world, bay.x, bay.y, repR + 1.0, u => {
          if (u.dead || u.kind !== 'unit' || !world.allied(bay.side, u.side)) return;
          if (!isEntityVisible(world, u)) return;
          const def = UNITS[u.type];
          if (!def || def.inf || def.fly || u.hp >= u.maxHp - 0.5) return;
          const d = Math.hypot(u.x - bay.x, u.y - bay.y);
          if (d <= repR) cands.push({ u, d });
        });
        cands.sort((x, y) => x.d - y.d);
        for (const { u } of cands.slice(0, 2)) {
          if (out.length >= remaining) break;
          out.push({
            kind: 'repairTether',
            x0: bay.x, y0: bay.y, lift0: 1.05,
            x1: u.x, y1: u.y, lift1: 0.45,
            color: 0x4effc8,
            targetRing: true,
          });
        }
      }
      return out;
    },
  })
  // 3) Field Hospital bio-heal beams
  .registerProvider({
    id: 'healTether',
    priority: 80,
    collect(world, _ctx, remaining) {
      const out = [];
      const hospR = TERRAIN_RULES.hospital?.nearRadius || 6;
      for (const h of world.entities?.values?.() || []) {
        if (out.length >= remaining) break;
        if (h.dead || h.kind !== 'building' || !isFieldHospital(h) || h.side === 'neutral' || !isEntityVisible(world, h)) continue;
        const cands = [];
        forEachInRadius(world, h.x, h.y, hospR + 1.0, u => {
          if (u.dead || u.kind !== 'unit' || !world.allied(h.side, u.side)) return;
          if (!isEntityVisible(world, u)) return;
          if (!UNITS[u.type]?.inf || u.hp >= u.maxHp - 0.5) return;
          const d = Math.hypot(u.x - h.x, u.y - h.y);
          if (d <= hospR) cands.push({ u, d });
        });
        cands.sort((x, y) => x.d - y.d);
        for (const { u } of cands.slice(0, 3)) {
          if (out.length >= remaining) break;
          out.push({
            kind: 'healTether',
            x0: h.x, y0: h.y, lift0: 1.38,
            x1: u.x, y1: u.y, lift1: 0.40,
            color: 0x68ff9e,
            targetRing: true,
          });
        }
      }
      return out;
    },
  })
  // 4) Friendly VIP escort tethers
  .registerProvider({
    id: 'escortTether',
    priority: 70,
    collect(world, ctx, remaining) {
      const out = [];
      const selection = ctx.selection || null;
      for (const u of world.entities?.values?.() || []) {
        if (out.length >= remaining) break;
        if (u.dead || u.kind !== 'unit' || u.order?.type !== 'escort' || u.order.targetId == null) continue;
        if (!world.spectating && !world.replaying && !world.allied?.(world.localSide, u.side)) continue;
        if (!isEntityVisible(world, u)) continue;
        const vip = world.entities.get(u.order.targetId);
        if (!vip || vip.dead || !isEntityVisible(world, vip)) continue;
        const d = Math.hypot(vip.x - u.x, vip.y - u.y);
        if (d > 16) continue;
        const isSel = !!(selection?.has?.(u.id) || selection?.has?.(vip.id));
        const isEcoVipUnit = isHarvester(vip) || isDeployer(vip);
        if (!isSel && !(isEcoVipUnit && d <= 12)) continue;
        out.push({
          kind: 'escortTether',
          x0: u.x, y0: u.y, lift0: 0.44,
          x1: vip.x, y1: vip.y, lift1: 0.52,
          color: 0x38e8ff,
          targetRing: true,
          subtle: !isSel,
        });
      }
      return out;
    },
  })
  // 5) Engineer operation laser beams (capture / hijack / fieldRepair)
  .registerProvider({
    id: 'engineerBeam',
    priority: 75,
    collect(world, _ctx, remaining) {
      const out = [];
      for (const u of world.entities?.values?.() || []) {
        if (out.length >= remaining) break;
        if (u.dead || u.kind !== 'unit' || !isEngineer(u) || !u.order) continue;
        const ot = u.order.type;
        if (ot !== 'capture' && ot !== 'hijack' && ot !== 'fieldRepair') continue;
        if (!isEntityVisible(world, u)) continue;
        const tid = u.order.targetId ?? u.order.id;
        const tgt = tid != null ? world.entities.get(tid) : null;
        if (!tgt || tgt.dead || !isEntityVisible(world, tgt)) continue;
        const reach = (tgt.kind === 'building' ? Math.max(tgt.w || 2, tgt.h || 2) * 0.55 : 0.8) + 4.2;
        if (Math.hypot(tgt.x - u.x, tgt.y - u.y) > reach) continue;
        const color = ot === 'fieldRepair' ? 0x4effc8 : ot === 'hijack' ? 0xff6838 : 0xffd85e;
        out.push({
          kind: 'engineerBeam',
          subKind: ot,
          x0: u.x, y0: u.y, lift0: 0.42,
          x1: tgt.x, y1: tgt.y, lift1: tgt.kind === 'building' ? 0.88 : 0.48,
          color,
          targetRing: true,
        });
      }
      return out;
    },
  })
  // 6) Harvester golden ore-transfer conveyor beams
  .registerProvider({
    id: 'oreTransfer',
    priority: 65,
    collect(world, _ctx, remaining) {
      const out = [];
      for (const u of world.entities?.values?.() || []) {
        if (out.length >= remaining) break;
        if (u.dead || u.kind !== 'unit' || !isHarvester(u) || !(u.load > 0)) continue;
        const hs = u.harvest?.state;
        const isUnloading = hs === 'unload' || hs === 'toRefinery' || u.order?.type === 'returnOre';
        if (!isUnloading) continue;
        if (!isEntityVisible(world, u)) continue;
        let bestRef = null, bestD = 3.85;
        forEachInRadius(world, u.x, u.y, 4.5, b => {
          if (b.dead || b.kind !== 'building' || !isRefinery(b) || b.side !== u.side) return;
          if (!isEntityVisible(world, b)) return;
          const d = Math.hypot(b.x - u.x, b.y - u.y);
          if (d < bestD) { bestD = d; bestRef = b; }
        });
        if (!bestRef) continue;
        out.push({
          kind: 'oreTransfer',
          x0: u.x, y0: u.y, lift0: 0.56,
          x1: bestRef.x, y1: bestRef.y, lift1: 1.05,
          color: 0xffd046,
          targetRing: true,
        });
      }
      return out;
    },
  });
