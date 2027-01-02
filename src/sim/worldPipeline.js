// Red Alert L4 Simulation Tick Pipeline — Ordered via L2 SystemPipeline
// Preserves 100% bit-exact deterministic tick order while exposing named, inspectable, toggleable phases.

import { createSystemPipeline } from '../engine/systemPipeline.js';
import { UNITS, ECON, TICK_RATE } from '../config.js';
import { dist } from './util.js';
import { rebuildSpatialIndex } from './spatial.js';
import { updateHarvester, updatePower } from './economy.js';
import { effectiveRange, updateCombat, updateProjectiles, splashDamage, fire, applyDamage } from './combat.js';
import { updateTacticalStates } from './combatTactics.js';
import { updateHijackOrder, updateTurretOvercharge } from './tricks.js';
import { updateRift } from './rift.js';
import { updatePowersAndCrates } from './powers.js';
import { updateMines } from './mines.js';
import { tickRewards } from './rewards.js';
import { tickDoctrineProtocols } from './doctrines.js';
import { updateBridgeAttack } from './terrainOps.js';
import { updateGarrisonAndTransportOrder, updateGarrisonFire } from './garrison.js';
import { tickTeamplay } from './teamplay.js';
import { tickEnvironment } from './environment.js';
import { tickObjectives } from './battleObjectives.js';
import { checkMiracleSurvivor } from './chronicle.js';
import { isHarvester } from '../data/entityTraits.js';

export const SIM_PHASES = Object.freeze([
  'pre',
  'entities',
  'monitors',
  'combat_world',
  'support',
  'post',
]);

export function createWorldTickPipeline() {
  const pipe = createSystemPipeline({ phases: SIM_PHASES });

  pipe.registerMany([
    // --- Phase 1: pre ---
    {
      id: 'spatial_and_power',
      phase: 'pre',
      order: 10,
      run: w => {
        w.tickCount++;
        w._pathOps = 0;
        rebuildSpatialIndex(w);
        updatePower(w);
        updateTurretOvercharge(w);
      },
    },
    {
      id: 'map_reveal_and_macro',
      phase: 'pre',
      order: 20,
      run: w => {
        if (w.mapReveal) {
          let revealExpired = false;
          for (const s of Object.keys(w.mapReveal)) {
            if (w.mapReveal[s] > 0) {
              w.mapReveal[s]--;
              if (w.mapReveal[s] === 0 && w.allied(w.localSide, s)) revealExpired = true;
            }
          }
          if (revealExpired) w.updateFog();
        }
        if (w.tickCount > 0 && w.tickCount % 60 === 0) w.tickAutoMacro();
        if (!w.overdrivePhase && w.tickCount === 7 * 60 * TICK_RATE) w.triggerOverdrivePhase();
      },
    },

    // --- Phase 2: entities ---
    {
      id: 'entity_tick',
      phase: 'entities',
      order: 10,
      run: w => {
        for (const e of [...w.entities.values()]) {
          if (e.dead) continue;
          if (e.flash > 0) e.flash--;
          if (e.recoil > 0) e.recoil--;
          if (e.kind === 'unit') {
            if (e.cripple > 0) e.cripple--;
            if (e.mineCd > 0) e.mineCd--;
            updateTacticalStates(w, e, splashDamage, applyDamage);
            if (e.dead) continue;
            if (e.stun > 0) { e.stun--; continue; }
            if ((e.order?.type === 'attackmove' || e.order?.type === 'move') && !e.path && !e.targetId) {
              const far = dist(e.x, e.y, e.order.x, e.order.y) > 1.5;
              if (far) {
                const moved = Math.hypot(e.x - (e.stallX ?? e.x), e.y - (e.stallY ?? e.y));
                if (e.stallX === undefined) { e.stallX = e.x; e.stallY = e.y; e.stallN = 0; }
                else if (moved < 0.05) {
                  if (++e.stallN >= 45) {
                    const jx = e.order.x + (w.rng() - 0.5) * 4, jy = e.order.y + (w.rng() - 0.5) * 4;
                    w.setPath(e, jx, jy);
                    e.stallN = 0; e.stallX = e.x; e.stallY = e.y;
                  }
                } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }
              } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }
            } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }

            w.updateMovement(e);
            if (e.order?.type === 'harvest') updateHarvester(w, e);
            else if (e.order?.type === 'capture') w.updateCapture(e);
            else if (e.order?.type === 'hijack') updateHijackOrder(w, e);
            else if (e.order?.type === 'garrison' || e.order?.type === 'embark' || e.order?.type === 'unloadAt') {
              updateGarrisonAndTransportOrder(w, e);
            }
            if (UNITS[e.type]?.capture && e.order?.type !== 'capture') w.updateFieldRepair(e);
            else if (e.order?.type === 'attackmove' && !e.targetId && !e.path) {
              if (dist(e.x, e.y, e.order.x, e.order.y) > 1.5) w.setPath(e, e.order.x, e.order.y);
              else w.arriveAdvance(e);
            } else if (e.order?.type === 'patrol') w.updatePatrol(e);
            else if ((e.order?.type === 'hold' || e.order?.type === 'guard') && e.weapon) w.updateStance(e);
            else if (e.order?.type === 'escort' && e.weapon) w.updateEscort(e);

            if (e.order?.type === 'attackBridge' && e.weapon) {
              if (e.cooldown > 0) e.cooldown--;
              updateBridgeAttack(w, e, effectiveRange);
            } else if (e.weapon) updateCombat(w, e);
            else if (!e.path && (e.order?.type === 'move' || e.order?.type === 'attackmove')) w.arriveAdvance(e);
          } else {
            if (e._chainFuse > 0) {
              if (--e._chainFuse <= 0) {
                const chainKiller = (e._chainKillerId != null && e._chainKillerId >= 0 ? w.entities.get(e._chainKillerId) : null)
                  || (e._chainKillerSide ? { side: e._chainKillerSide, dead: false, id: -1 } : null);
                w.killEntity(e, chainKiller);
                continue;
              }
            }
            if (e.buildAnim > 0) e.buildAnim--;
            if (e.garrison?.length) updateGarrisonFire(w, e, fire);
            w.updateProduction(e, w.productionLines[e.side]);
            if (e.weapon) updateCombat(w, e);
            if (e.repairSelf) {
              if (e.hp >= e.maxHp - 0.001) {
                e.hp = e.maxHp;
                e.repairSelf = false;
              } else {
                const heal = Math.min(ECON.repair.rate / TICK_RATE, e.maxHp - e.hp, w.credits[e.side] / ECON.repair.costPerHp);
                if (heal > 0) {
                  e.hp += heal;
                  w.credits[e.side] -= heal * ECON.repair.costPerHp;
                  if (e.hp >= e.maxHp - 0.001) {
                    e.hp = e.maxHp;
                    e.repairSelf = false;
                  }
                  if (w.tickCount % 8 === 0) {
                    w.fx.push({ type: 'repair', side: e.side, x: e.x + (w.rng() - 0.5) * e.w, y: e.y + (w.rng() - 0.5) * e.h, ttl: 6, max: 6 });
                  }
                }
              }
            }
          }
        }
      },
    },

    // --- Phase 3: monitors ---
    {
      id: 'economy_and_radar_monitors',
      phase: 'monitors',
      order: 10,
      run: w => {
        if (!w.observing && w.tickCount % 90 === 0) {
          const s = w.localSide;
          const last = w.lastMineTick?.[s] ?? 0;
          const gap = w.tickCount - last;
          if (gap > 1800 && w.tickCount > 2000) {
            const harvs = w.unitsOf(s).filter(u => isHarvester(u) && !u.dead);
            const mining = harvs.filter(u => u.harvest && (u.harvest.state === 'loading' || u.harvest.state === 'toOre' || u.harvest.state === 'toRefinery'));
            if (harvs.length === 0 || mining.length === 0) {
              if (w.tickCount - (w.mineAlertTick ?? -9999) > 1800) {
                w.mineAlertTick = w.tickCount;
                w.messages.push({ side: s, text: harvs.length === 0 ? '⚠ 采矿线中断：矿车全部损失！战车工厂 → 驮马采矿车（$900）补线' : '⚠ 采矿线中断：60s 无矿石入账，检查矿车是否受阻（I 键定位矿车）', ttl: 220 });
                w.events.push({ type: 'error' });
              }
            }
          }
        }
        if (w.tickCount % 150 === 0 && w.tickCount > 2000 && !w.winner) {
          for (const s of w.sideIds) {
            if (!w.isHumanSeat(s) || w.eliminated.has(s)) continue;
            const harvs44 = w.unitsOf(s).filter(u => isHarvester(u) && !u.dead);
            const last44 = w.lastMineTick?.[s] ?? 0;
            if (harvs44.length === 0 && w.tickCount - last44 > 1800) {
              w.credits[s] += 60;
            }
          }
        }
        if (!w.observing && w.tickCount % 15 === 0) {
          const me = w.localSide;
          const sinceWave = w.tickCount - (w.lastEnemyWaveTick ?? -99999);
          if (sinceWave < 30 && w.buildingsOf(me).some(b => b.type === 'radar' && !b.poweredOff && !(b.stun > 0))) {
            if (w.tickCount - (w.radarAlertTick ?? -9999) > 600) {
              w.radarAlertTick = w.tickCount;
              w.messages.push({ side: me, text: '📡 雷达预警：侦测到敌方部队集结来袭，做好防御！', ttl: 200 });
              w.events.push({ type: 'siren' });
              w.alerts.push({ x: w.lastWaveX ?? 48, y: w.lastWaveY ?? 48, ttl: 150, max: 150, side: me });
            }
          }
        }
      },
    },

    // --- Phase 4: combat_world ---
    {
      id: 'physics_combat_and_world',
      phase: 'combat_world',
      order: 10,
      run: w => {
        w.separateUnits();
        updateProjectiles(w);
        w.updateStrikes();
        updateMines(w, splashDamage);
        updatePowersAndCrates(w);
        tickRewards(w);
        tickDoctrineProtocols(w);
        tickTeamplay(w);
        tickEnvironment(w, applyDamage);
        tickObjectives(w);
        if (w.tickCount % 15 === 0) {
          for (const e of w.entities.values()) {
            if (e.kind === 'unit' && !e.dead) checkMiracleSurvivor(w, e);
          }
        }
        if (w.strikeAlarm && --w.strikeAlarm.ttl <= 0) w.strikeAlarm = null;
      },
    },

    // --- Phase 5: support ---
    {
      id: 'support_and_super_cd',
      phase: 'support',
      order: 10,
      run: w => {
        w.updateRepairPads();
        w.updateAutoRepair();
        if (w.tickCount % 15 === 0) w.updateHospitals();
        w.updateLastStand();
        if (w.tickCount % ECON.neutral.period === 0) w.updateNeutralIncome();
        for (const s of w.sideIds) {
          w.updateMopup(s);
          if (w.superCd[s] > 0) {
            const dec = (w.overdrivePhase && (w.tickCount % 2 === 0)) ? 2 : 1;
            w.superCd[s] = Math.max(0, w.superCd[s] - dec);
            if (w.superCd[s] === 0 && s === w.humanSide && w.upgrades[s].owned.has('super')) {
              w.messages.push({ side: s, text: '轨道动能炮充能完毕（V 键发射）', ttl: 150 });
              w.events.push({ type: 'ready' });
            }
          }
        }
      },
    },

    // --- Phase 6: post ---
    {
      id: 'post_tick_bookkeeping',
      phase: 'post',
      order: 10,
      run: w => {
        if (w.fx.length > 500) w.fx.splice(0, w.fx.length - 500);
        if (w.alerts.length && w.tickCount % 5 === 0) {
          w.alerts = w.alerts.filter(a => (a.ttl -= 5) > 0);
        }
        if (w.rift) updateRift(w);
        if (w.tickCount % 6 === 0) w.updateFog();
        if (w.tickCount === 1 || w.tickCount % 300 === 0) w.recordTimelineSample();
        if (w.tickCount % 30 === 0) w.checkWinner();
      },
    },
  ]);

  return pipe;
}
