// Dune: Spice Frontier — Pure Deterministic Simulation built strictly on L1/L2 `src/engine/simCore.js`
// ZERO imports from `src/sim/`, `src/data/`, `src/config.js`, `src/render/`, or `src/audio/`.

import {
  mulberry32,
  dist,
  clamp,
  rebuildSpatialIndex,
  indexEntity,
  forEachInRadius,
  findPath,
  nearestOpen,
  computeVisionGrid,
  computeWorldHash,
  createCommandRegistry,
  createSystemPipeline,
  createEventBus,
  assertContract,
} from '../../src/engine/simCore.js';
import { DUNE_TILES, DUNE_UNITS, DUNE_BUILDINGS, DUNE_CAPABILITIES } from './duneData.js';

export const DUNE_TICK_RATE = 30;
export const DUNE_MAP_W = 48;
export const DUNE_MAP_H = 30;

const DUNE_SPATIAL_HOOKS = {
  init(sp) {
    sp.crawlers = [];
    sp.seismicUnits = [];
  },
  reset(sp) {
    sp.crawlers.length = 0;
    sp.seismicUnits.length = 0;
  },
  classify(e, sp) {
    if (e.kind !== 'unit') return;
    if (DUNE_CAPABILITIES.hasRole(e, 'gatherer')) sp.crawlers.push(e);
    if ((DUNE_UNITS[e.type]?.seismic || 0) > 0) sp.seismicUnits.push(e);
  },
};

function createDuneCommands() {
  return createCommandRegistry({
    move(w, side, cmd) {
      if (!Array.isArray(cmd?.ids) || !cmd.ids.length || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return false;
      const tx = clamp(cmd.x, 1, w.w - 2);
      const ty = clamp(cmd.y, 1, w.h - 2);
      let moved = false;
      const ids = cmd.ids;
      for (let i = 0; i < ids.length; i++) {
        const u = w.entities.get(ids[i]);
        if (!u || u.dead || u.kind !== 'unit' || u.side !== side) continue;
        const spreadX = ((i % 3) - 1) * 0.7;
        const spreadY = (Math.floor(i / 3) - 0.5) * 0.7;
        const gx = clamp(tx + spreadX, 1, w.w - 2);
        const gy = clamp(ty + spreadY, 1, w.h - 2);
        u.order = { type: cmd.attackMove ? 'attackmove' : 'move', x: gx, y: gy };
        u.targetId = null;
        u.path = findPath(w, u.x, u.y, gx, gy, !!DUNE_UNITS[u.type]?.fly);
        u.pathi = 0;
        moved = true;
      }
      if (moved && side === w.localSide) w.audioEvents.push({ type: 'order' });
      return moved;
    },

    attack(w, side, cmd) {
      if (!Array.isArray(cmd?.ids) || !cmd.ids.length) return false;
      const target = w.entities.get(cmd.targetId);
      if (!target || target.dead || !w.hostile(side, target.side)) return false;
      let ok = false;
      for (const id of cmd.ids || []) {
        const u = w.entities.get(id);
        if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !DUNE_UNITS[u.type]?.dmg) continue;
        u.order = { type: 'attack', targetId: target.id };
        u.targetId = target.id;
        u.path = findPath(w, u.x, u.y, target.x, target.y, !!DUNE_UNITS[u.type]?.fly);
        u.pathi = 0;
        ok = true;
      }
      if (ok && side === w.localSide) w.audioEvents.push({ type: 'order' });
      return ok;
    },

    train(w, side, cmd) {
      if (!Object.hasOwn(DUNE_UNITS, cmd?.unitType)) return false;
      const def = DUNE_UNITS[cmd.unitType];
      if ((w.credits[side] || 0) < def.cost) return false;
      const producer = [...w.entities.values()].find(e => !e.dead && e.kind === 'building'
        && e.side === side && DUNE_CAPABILITIES.hasRole(e, 'producer'));
      if (!producer) return false;
      w.credits[side] -= def.cost;
      const spot = nearestOpen(w, Math.floor(producer.x + (side === 'atreides' ? 2.5 : -2.5)), Math.floor(producer.y), 5)
        || { x: Math.floor(producer.x), y: Math.floor(producer.y) };
      const u = w.addUnit(side, cmd.unitType, spot.x + 0.5, spot.y + 0.5);
      if (DUNE_CAPABILITIES.hasRole(u, 'gatherer')) u.order = { type: 'harvest' };
      if (side === w.localSide) w.audioEvents.push({ type: 'train', x: u.x, y: u.y });
      w.bus.emit('unit:trained', { side, unitType: cmd.unitType, id: u.id, x: u.x, y: u.y });
      return true;
    },

    recall_crawlers(w, side) {
      const rockHub = [...w.entities.values()].find(e => !e.dead && e.kind === 'building'
        && e.side === side && DUNE_CAPABILITIES.hasRole(e, 'command_hub'));
      if (!rockHub) return false;
      let count = 0;
      for (const u of w.entities.values()) {
        if (u.dead || u.kind !== 'unit' || u.side !== side || !DUNE_CAPABILITIES.hasRole(u, 'gatherer')) continue;
        u.order = { type: 'move', x: rockHub.x, y: rockHub.y };
        u.path = findPath(w, u.x, u.y, rockHub.x, rockHub.y, false);
        u.pathi = 0;
        count++;
      }
      if (count > 0 && side === w.localSide) w.audioEvents.push({ type: 'order' });
      return count > 0;
    },

    deploy_thumper(w, side, cmd) {
      if (!Number.isFinite(cmd?.x) || !Number.isFinite(cmd?.y)) return false;
      const cost = 80;
      if ((w.credits[side] || 0) < cost) return false;
      const tx = Math.floor(clamp(cmd.x, 2, w.w - 3));
      const ty = Math.floor(clamp(cmd.y, 2, w.h - 3));
      if (w.tileAt(tx, ty) === DUNE_TILES.ROCK) return false;
      w.credits[side] -= cost;
      w.thumper = { side, x: tx + 0.5, y: ty + 0.5, ttl: 240 };
      w.seismic = Math.min(99, w.seismic + 35);
      w.wormTarget = { x: tx + 0.5, y: ty + 0.5 };
      w.audioEvents.push({ type: 'thumper', x: tx + 0.5, y: ty + 0.5 });
      w.fx.push({ type: 'sonicRing', x: tx + 0.5, y: ty + 0.5, r: 2.2, color: '#fbbf24', ttl: 24, max: 24 });
      return true;
    },
  });
}

function createDunePipeline() {
  const pipe = createSystemPipeline({ phases: ['pre', 'economy', 'movement', 'combat', 'sandworm', 'post'] });
  pipe.registerMany([
    {
      id: 'spatial_index',
      phase: 'pre',
      order: 10,
      run: w => rebuildSpatialIndex(w, DUNE_SPATIAL_HOOKS),
    },
    {
      id: 'ai_commander',
      phase: 'pre',
      order: 20,
      run: w => {
        if (w.tickCount % 30 !== 0 || w.winner) return;
        for (const side of w.sideIds) {
          if (!w.aiSides.has(side)) continue;
          const myUnits = [...w.entities.values()].filter(e => !e.dead && e.kind === 'unit' && e.side === side);
          const crawlers = myUnits.filter(u => DUNE_CAPABILITIES.hasRole(u, 'gatherer')).length;
          const combat = myUnits.filter(u => DUNE_UNITS[u.type]?.dmg > 0);
          if (crawlers < 2 && w.credits[side] >= DUNE_UNITS.spice_crawler.cost) {
            w.issueCommand(side, { type: 'train', unitType: 'spice_crawler' });
          } else if (w.credits[side] >= DUNE_UNITS.sonic_tank.cost && (w.tickCount / 30) % 2 === 0) {
            w.issueCommand(side, { type: 'train', unitType: 'sonic_tank' });
          } else if (w.credits[side] >= DUNE_UNITS.raider_buggy.cost) {
            w.issueCommand(side, { type: 'train', unitType: 'raider_buggy' });
          } else if (w.credits[side] >= DUNE_UNITS.sand_trooper.cost && combat.length < 5) {
            w.issueCommand(side, { type: 'train', unitType: 'sand_trooper' });
          }
          if (w.tickCount >= 180 && combat.length >= 3 && w.tickCount % 90 === 0) {
            const foeHub = [...w.entities.values()].find(e => !e.dead && e.kind === 'building' && w.hostile(side, e.side));
            if (foeHub) {
              const idleCombat = combat.filter(u => u.order?.type === 'idle' || u.order?.type === 'move');
              if (idleCombat.length >= 2) {
                w.issueCommand(side, {
                  type: 'move',
                  ids: idleCombat.map(u => u.id),
                  x: foeHub.x,
                  y: foeHub.y,
                  attackMove: true,
                });
              }
            }
          }
        }
      },
    },
    {
      id: 'spice_harvest',
      phase: 'economy',
      order: 10,
      run: w => {
        for (const u of w._spatial?.crawlers || []) {
          if (u.dead || u.order?.type !== 'harvest') continue;
          const def = DUNE_UNITS[u.type];
          const drop = [...w.entities.values()].find(e => !e.dead && e.kind === 'building'
            && e.side === u.side && DUNE_CAPABILITIES.hasRole(e, 'resource_dropoff'));
          u.dropoffId = drop?.id || null;
          if ((u.load || 0) >= def.carryCap && drop) {
            if (dist(u.x, u.y, drop.x, drop.y) <= 2.9) {
              w.credits[u.side] += u.load;
              w.stats[u.side].harvested += u.load;
              w.bus.emit('spice:deposited', { side: u.side, amount: u.load, x: drop.x, y: drop.y });
              if (u.side === w.localSide) w.audioEvents.push({ type: 'spice', x: drop.x, y: drop.y });
              u.load = 0;
              u.path = null;
            } else if (!u.path?.length) {
              u.path = findPath(w, u.x, u.y, drop.x, drop.y, false);
              u.pathi = 0;
            }
            continue;
          }
          const tx = Math.floor(u.x), ty = Math.floor(u.y);
          if (w.tileAt(tx, ty) === DUNE_TILES.SPICE && w.spice[w.idx(tx, ty)] > 0) {
            const take = Math.min(3, w.spice[w.idx(tx, ty)], def.carryCap - (u.load || 0));
            w.spice[w.idx(tx, ty)] -= take;
            u.load = (u.load || 0) + take;
            if (w.spice[w.idx(tx, ty)] <= 0) w.tiles[w.idx(tx, ty)] = DUNE_TILES.SAND;
            w.spiceVersion++;
          } else if (!u.path?.length) {
            const nearest = w.findNearestSpice(u.x, u.y);
            if (nearest) {
              u.path = findPath(w, u.x, u.y, nearest.x + 0.5, nearest.y + 0.5, false);
              u.pathi = 0;
            } else {
              u.order = { type: 'idle' };
            }
          }
        }
      },
    },
    {
      id: 'unit_movement',
      phase: 'movement',
      order: 10,
      run: w => {
        const dt = 1 / DUNE_TICK_RATE;
        for (const u of w.entities.values()) {
          if (u.dead || u.kind !== 'unit') continue;
          const def = DUNE_UNITS[u.type];
          if (u.path && u.pathi < u.path.length) {
            const wp = u.path[u.pathi];
            const dx = wp.x - u.x, dy = wp.y - u.y;
            const d = Math.hypot(dx, dy);
            const step = def.speed * dt;
            if (d <= step + 0.05) {
              u.x = wp.x;
              u.y = wp.y;
              u.pathi++;
              if (u.pathi >= u.path.length) {
                u.path = null;
                if (u.order?.type === 'move' || u.order?.type === 'attackmove') u.order = { type: 'idle' };
              }
            } else {
              u.dir = Math.atan2(dy, dx);
              u.x = clamp(u.x + (dx / d) * step, 0.5, w.w - 0.5);
              u.y = clamp(u.y + (dy / d) * step, 0.5, w.h - 0.5);
            }
          }
        }
      },
    },
    {
      id: 'unit_combat',
      phase: 'combat',
      order: 10,
      run: w => {
        for (const u of w.entities.values()) {
          if (u.dead || u.kind !== 'unit') continue;
          const def = DUNE_UNITS[u.type];
          if (!def?.dmg) continue;
          if (u.cooldown > 0) u.cooldown--;

          let tgt = u.targetId != null ? w.entities.get(u.targetId) : null;
          if (tgt && tgt.dead) { tgt = null; u.targetId = null; }
          if (!tgt && u.order?.type !== 'move') {
            let best = null, bestD = def.range + 3.0;
            forEachInRadius(w, u.x, u.y, bestD, e => {
              if (!w.hostile(u.side, e.side)) return;
              const d = dist(u.x, u.y, e.x, e.y);
              if (d < bestD) { bestD = d; best = e; }
            });
            tgt = best;
            if (tgt) u.targetId = tgt.id;
          }
          if (!tgt) continue;
          const d = dist(u.x, u.y, tgt.x, tgt.y);
          if (d <= def.range) {
            u.dir = Math.atan2(tgt.y - u.y, tgt.x - u.x);
            if (u.order?.type === 'attackmove' || u.order?.type === 'attack') u.path = null;
            if (u.cooldown <= 0) {
              u.cooldown = def.cd;
              const col = u.side === 'atreides' ? '#38bdf8' : '#f87171';
              w.fx.push({ type: 'shot', x1: u.x, y1: u.y, x2: tgt.x, y2: tgt.y, color: col, width: def.siege ? 3.5 : 1.8, ttl: 8, max: 8 });
              w.audioEvents.push({ type: 'shot', siege: !!def.siege, x: u.x, y: u.y });
              if (def.splash) {
                w.fx.push({ type: 'sonicRing', x: tgt.x, y: tgt.y, r: def.splash, color: col, ttl: 14, max: 14 });
                forEachInRadius(w, tgt.x, tgt.y, def.splash + 0.5, e => {
                  if (w.hostile(u.side, e.side) && dist(tgt.x, tgt.y, e.x, e.y) <= def.splash) {
                    w.damageEntity(e, def.dmg, u);
                  }
                });
              } else {
                w.damageEntity(tgt, def.dmg, u);
              }
            }
          } else if (u.order?.type === 'attack' && !u.path?.length) {
            u.path = findPath(w, u.x, u.y, tgt.x, tgt.y, !!def.fly);
            u.pathi = 0;
          }
        }
      },
    },
    {
      id: 'shai_hulud_sandworm',
      phase: 'sandworm',
      order: 10,
      run: w => {
        if (w.thumper) {
          w.thumper.ttl--;
          w.seismic += 0.32;
          w.wormTarget = { x: w.thumper.x, y: w.thumper.y };
          if (w.thumper.ttl % 30 === 0) {
            w.fx.push({ type: 'sonicRing', x: w.thumper.x, y: w.thumper.y, r: 2.0, color: '#fbbf24', ttl: 18, max: 18 });
          }
          if (w.thumper.ttl <= 0) w.thumper = null;
        }
        let maxWeight = 0;
        let hottest = null;
        let vibAdd = 0;
        for (const u of w._spatial?.seismicUnits || []) {
          if (u.dead) continue;
          const tile = w.tileAt(Math.floor(u.x), Math.floor(u.y));
          if (tile === DUNE_TILES.ROCK) continue; // Rock shelf shields from Shai-Hulud!
          const moving = u.path?.length || u.order?.type === 'harvest';
          const weight = (DUNE_UNITS[u.type]?.seismic || 0) * (moving ? 1.0 : 0.25);
          vibAdd += weight * 0.055;
          if (weight > maxWeight) { maxWeight = weight; hottest = { x: u.x, y: u.y }; }
        }
        const prev = w.seismic;
        if (vibAdd > 0) {
          w.seismic = Math.min(100, w.seismic + vibAdd);
          if (!w.thumper && hottest) w.wormTarget = hottest;
        } else if (!w.thumper) {
          w.seismic = Math.max(0, w.seismic - 0.14);
        }
        if (prev < 70 && w.seismic >= 70) {
          w.audioEvents.push({ type: 'wormSign', x: w.wormTarget?.x, y: w.wormTarget?.y });
          w.bus.emit('worm:sign', { target: w.wormTarget, seismic: w.seismic });
        }
        if (w.seismic >= 100 && w.wormTarget) {
          const { x, y } = w.wormTarget;
          const radius = 2.8;
          w.seismic = 0;
          w.thumper = null;
          w.wormBreaches++;
          w.fx.push({ type: 'wormBreach', x, y, r: radius, ttl: 42, max: 42 });
          w.audioEvents.push({ type: 'wormBreach', x, y });
          w.bus.emit('worm:breach', { x, y, radius });
          forEachInRadius(w, x, y, radius + 0.5, e => {
            if (e.kind !== 'unit' || DUNE_UNITS[e.type]?.fly) return;
            if (w.tileAt(Math.floor(e.x), Math.floor(e.y)) === DUNE_TILES.ROCK) return;
            if (dist(x, y, e.x, e.y) <= radius) w.killEntity(e);
          });
        }
      },
    },
    {
      id: 'fog_and_victory',
      phase: 'post',
      order: 10,
      run: w => {
        for (let i = w.fx.length - 1; i >= 0; i--) {
          if (--w.fx[i].ttl <= 0) w.fx.splice(i, 1);
        }
        if (w.tickCount % 3 === 0) {
          computeVisionGrid(w, w.localSide, {
            out: w.fog,
            preserveExplored: true,
            sightRadiusFn: (_world, e) => e.sight || 6,
          });
          w.fogVersion++;
        }
        for (const side of w.sideIds) {
          const hasHub = [...w.entities.values()].some(e => !e.dead && e.kind === 'building'
            && e.side === side && DUNE_CAPABILITIES.hasRole(e, 'command_hub'));
          if (!hasHub && !w.winner) {
            w.eliminated.add(side);
            w.winner = w.sideIds.find(s => s !== side) || null;
            w.bus.emit('match:won', { winner: w.winner, tick: w.tickCount });
          }
        }
      },
    },
  ]);
  return pipe;
}

export class DuneWorld {
  constructor(seed = 10191, { aiSides = ['harkonnen'], localSide = 'atreides' } = {}) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.w = DUNE_MAP_W;
    this.h = DUNE_MAP_H;
    this.tickCount = 0;
    this.nextId = 1;
    this.tiles = new Uint8Array(this.w * this.h);
    this.spice = new Uint16Array(this.w * this.h);
    this.bgrid = new Int32Array(this.w * this.h).fill(-1);
    this.fog = new Uint8Array(this.w * this.h);
    this.fogVersion = 0;
    this.spiceVersion = 0;
    this.entities = new Map();
    this.fx = [];
    this.audioEvents = [];
    this.sideIds = ['atreides', 'harkonnen'];
    this.sides = {
      atreides: { side: 'atreides', teamSide: 'atreides', role: aiSides.includes('atreides') ? 'ai' : 'human' },
      harkonnen: { side: 'harkonnen', teamSide: 'harkonnen', role: aiSides.includes('harkonnen') ? 'ai' : 'human' },
    };
    this.aiSides = new Set(aiSides);
    this.localSide = localSide;
    this.credits = { atreides: 450, harkonnen: 450 };
    this.eliminated = new Set();
    this.stats = {
      atreides: { kills: 0, lost: 0, harvested: 0 },
      harkonnen: { kills: 0, lost: 0, harvested: 0 },
    };
    this.seismic = 0;
    this.wormTarget = null;
    this.thumper = null;
    this.wormBreaches = 0;
    this.winner = null;

    this.bus = createEventBus({ maxHistory: 64 });
    this.commands = createDuneCommands();
    this.pipeline = createDunePipeline();
    this._generateDesertMap();
    assertContract(this, 'SimWorld');
  }

  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[this.idx(tx, ty)] : DUNE_TILES.ROCK; }
  isBlocked(tx, ty) {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    if (this.bgrid[i] >= 0) return true;
    return this.tiles[i] === DUNE_TILES.ROCK && !this._isRockShelf(tx, ty);
  }
  _isRockShelf(tx, ty) {
    // Base corner plateaus are traversable safe rock shelves; central ridge pillars are impassable cliffs
    return (tx <= 11 && ty <= 11) || (tx >= this.w - 12 && ty >= this.h - 12);
  }
  buildingAt(tx, ty) {
    if (!this.inBounds(tx, ty)) return null;
    const id = this.bgrid[this.idx(tx, ty)];
    return id >= 0 ? this.entities.get(id) : null;
  }
  teamOf(s) { return this.sides[s]?.teamSide || s; }
  allied(a, b) { return this.teamOf(a) === this.teamOf(b); }
  hostile(a, b) { return a !== b && !this.allied(a, b); }
  defOf(e) { return e.kind === 'unit' ? DUNE_UNITS[e.type] : DUNE_BUILDINGS[e.type]; }

  _generateDesertMap() {
    // 1) Safe rock plateaus in NW (Atreides) and SE (Harkonnen)
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this._isRockShelf(x, y)) this.tiles[this.idx(x, y)] = DUNE_TILES.ROCK;
      }
    }
    // 2) Central impassable rock ridges forcing A* pathfinding around desert passes
    const ridgeBlocks = [
      [21, 5, 4, 7],
      [23, 18, 4, 7],
      [15, 16, 3, 4],
      [30, 10, 3, 4],
    ];
    for (const [rx, ry, rw, rh] of ridgeBlocks) {
      for (let dy = 0; dy < rh; dy++) {
        for (let dx = 0; dx < rw; dx++) {
          if (this.inBounds(rx + dx, ry + dy)) this.tiles[this.idx(rx + dx, ry + dy)] = DUNE_TILES.ROCK;
        }
      }
    }
    // 3) Rich equatorial spice fields on open worm territory
    const fields = [[14, 7], [33, 22], [24, 14], [12, 22], [35, 7]];
    for (const [fx, fy] of fields) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const tx = fx + dx, ty = fy + dy;
          if (!this.inBounds(tx, ty) || this.tiles[this.idx(tx, ty)] === DUNE_TILES.ROCK) continue;
          if (dx * dx + dy * dy <= 5 && this.rng() > 0.16) {
            const i = this.idx(tx, ty);
            this.tiles[i] = DUNE_TILES.SPICE;
            this.spice[i] = 260 + Math.floor(this.rng() * 140);
          }
        }
      }
    }
    // 4) Spawn symmetric bases & starter squads
    this.addBuilding('atreides', 'sietch_citadel', 3, 3);
    this.addBuilding('atreides', 'war_foundry', 7, 3);
    this.addUnit('atreides', 'spice_crawler', 9.5, 6.5);
    this.addUnit('atreides', 'sonic_tank', 8.5, 8.5);
    this.addUnit('atreides', 'sand_trooper', 7.0, 8.5);
    this.addUnit('atreides', 'ornithopter', 6.0, 9.5);

    this.addBuilding('harkonnen', 'sietch_citadel', this.w - 6, this.h - 6);
    this.addBuilding('harkonnen', 'war_foundry', this.w - 10, this.h - 6);
    this.addUnit('harkonnen', 'spice_crawler', this.w - 10.5, this.h - 8.5);
    this.addUnit('harkonnen', 'sonic_tank', this.w - 9.5, this.h - 9.5);
    this.addUnit('harkonnen', 'raider_buggy', this.w - 8.0, this.h - 9.5);
    this.addUnit('harkonnen', 'ornithopter', this.w - 7.0, this.h - 10.5);

    for (const u of this.entities.values()) {
      if (u.kind === 'unit' && DUNE_CAPABILITIES.hasRole(u, 'gatherer')) u.order = { type: 'harvest' };
    }
    computeVisionGrid(this, this.localSide, {
      out: this.fog,
      preserveExplored: true,
      sightRadiusFn: (_world, e) => e.sight || 6,
    });
    this.fogVersion++;
  }

  findNearestSpice(x, y) {
    let best = null, bestD = Infinity;
    for (let ty = 0; ty < this.h; ty++) {
      for (let tx = 0; tx < this.w; tx++) {
        const i = this.idx(tx, ty);
        if (this.tiles[i] === DUNE_TILES.SPICE && this.spice[i] > 0) {
          const d = dist(x, y, tx + 0.5, ty + 0.5);
          if (d < bestD) { bestD = d; best = { x: tx, y: ty }; }
        }
      }
    }
    return best;
  }

  addUnit(side, type, x, y) {
    const def = DUNE_UNITS[type];
    const u = {
      id: this.nextId++, side, kind: 'unit', type, x, y,
      hp: def.hp, maxHp: def.hp, sight: def.sight, dir: side === 'atreides' ? 0 : Math.PI,
      path: null, pathi: 0, order: { type: 'idle' }, targetId: null, cooldown: 0, load: 0, dead: false,
    };
    this.entities.set(u.id, u);
    indexEntity(this, u, DUNE_SPATIAL_HOOKS);
    return u;
  }

  addBuilding(side, type, tx, ty) {
    const def = DUNE_BUILDINGS[type];
    const b = {
      id: this.nextId++, side, kind: 'building', type, tx, ty, w: def.w, h: def.h,
      x: tx + def.w * 0.5, y: ty + def.h * 0.5,
      hp: def.hp, maxHp: def.hp, sight: def.sight, dead: false,
    };
    this.entities.set(b.id, b);
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        if (this.inBounds(tx + dx, ty + dy)) this.bgrid[this.idx(tx + dx, ty + dy)] = b.id;
      }
    }
    indexEntity(this, b, DUNE_SPATIAL_HOOKS);
    return b;
  }

  damageEntity(target, dmg, attacker = null) {
    if (!target || target.dead) return;
    target.hp -= dmg;
    if (target.hp <= 0) this.killEntity(target, attacker);
  }

  killEntity(e, killer = null) {
    if (!e || e.dead) return;
    e.dead = true;
    if (e.kind === 'building') {
      for (let dy = 0; dy < e.h; dy++) {
        for (let dx = 0; dx < e.w; dx++) {
          if (this.inBounds(e.tx + dx, e.ty + dy)) this.bgrid[this.idx(e.tx + dx, e.ty + dy)] = -1;
        }
      }
    }
    this.entities.delete(e.id);
    if (this.stats[e.side]) this.stats[e.side].lost++;
    if (killer && this.stats[killer.side]) this.stats[killer.side].kills++;
    this.fx.push({ type: 'sonicRing', x: e.x, y: e.y, r: e.kind === 'building' ? 2.4 : 1.1, color: '#f59e0b', ttl: 16, max: 16 });
    this.bus.emit('unit:killed', { id: e.id, side: e.side, type: e.type, kind: e.kind, x: e.x, y: e.y, killerSide: killer?.side || null });
  }

  issueCommand(side, cmd) {
    if (this.winner || !Object.hasOwn(this.sides, side) || this.eliminated.has(side)) return false;
    return this.commands.dispatch(this, side, cmd).result;
  }

  tick() {
    if (this.winner) return;
    this.tickCount++;
    this.pipeline.runAll(this);
  }

  stateHash() {
    return computeWorldHash(this, {
      hashWorldExtra: (w, { mixInt, mixStr }) => {
        mixInt(Math.round((w.seismic || 0) * 1000));
        mixInt(w.wormBreaches | 0);
        if (w.thumper) {
          mixStr(w.thumper.side || '');
          mixInt(Math.round(w.thumper.x * 100));
          mixInt(Math.round(w.thumper.y * 100));
          mixInt(w.thumper.ttl | 0);
        } else {
          mixInt(-1);
        }
        if (w.wormTarget) {
          mixInt(Math.round(w.wormTarget.x * 100));
          mixInt(Math.round(w.wormTarget.y * 100));
        } else {
          mixInt(-1);
        }
        for (let i = 0; i < w.spice.length; i++) {
          if (w.spice[i]) { mixInt(i); mixInt(w.spice[i]); }
        }
      },
      hashEntityExtra: (e, { mixInt, mixStr }) => {
        mixInt(e.load | 0);
        mixInt(e.cooldown | 0);
        mixStr(e.order?.type || '');
        mixInt(e.targetId ?? -1);
      },
    });
  }
}

export function createDuneMatch(config = {}) {
  return new DuneWorld(config.seed ?? 10191, config);
}
