// Pure Fog-of-War Demo API Bot Policy (extracted from arenaManager.mjs for single-responsibility modularity)
// Decides tactical RTS actions using ONLY canonical `observeWorldForSide()` telemetry.

import { UNITS } from '../../src/config.js';

// Pure Fog-of-War Demo API Agent Policy: decides using ONLY `observeWorldForSide()` output.
export function decideDemoBotActions(obs, mem = {}) {
  const actions = [];
  const reasons = [];
  const w = obs.mapSize?.w || 96;
  const h = obs.mapSize?.h || 96;
  const base = obs.myBaseCenter || { x: 16, y: 80 };
  const isAllied = obs.rawFaction !== 'enemy';
  const econ = obs.economy || {};
  const bCounts = {};
  let yardBusy = false;
  let barracksBusy = false;
  let factoryBusy = false;
  let damagedBuildings = 0;

  for (const b of obs.myBuildings || []) {
    bCounts[b.type] = (bCounts[b.type] || 0) + 1;
    if (b.hp < b.maxHp * 0.85 && !b.repairing) damagedBuildings++;
    if (b.type === 'yard' && b.queue?.length) yardBusy = true;
    if (b.type === 'barracks' && b.queue?.length >= 2) barracksBusy = true;
    if (b.type === 'factory' && b.queue?.length >= 2) factoryBusy = true;
  }

  // Trigger Tactical Surge & 10/25-kill Tactical Choices when available!
  if (obs.rewards?.surgeReady) {
    actions.push({ type: 'surge' });
    reasons.push('Activating Tactical Surge Overdrive!');
  }
  if (obs.rewards?.pendingChoice?.options?.length) {
    const opts = obs.rewards.pendingChoice.options;
    const yard = (obs.myBuildings || []).find(b => b.type === 'yard');
    const yardLow = yard && yard.hp < yard.maxHp * 0.75;
    const prefOrder = yardLow
      ? ['fortress_drop', 'surge_ammo', 'drop_elite', 'spec_ops_drop', 'tech_rush']
      : ['spec_ops_drop', 'drop_elite', 'surge_ammo', 'fortress_drop', 'tech_rush'];
    const opt = prefOrder.map(id => opts.find(o => o.id === id)).find(Boolean) || opts[0];
    actions.push({ type: 'pickChoice', id: opt.id });
    reasons.push(`Claiming reinforcement: ${opt.name}`);
  }

  // 1. Place any completed building right away
  if (obs.pendingPlacement) {
    actions.push({ type: 'placeNearBase', zone: 'auto' });
    reasons.push(`Deploying ready ${obs.pendingPlacement}`);
  }

  // 2. Repair damaged structures
  if (damagedBuildings > 0 && econ.credits >= 250) {
    actions.push({ type: 'repairAll' });
    reasons.push(`Repairing ${damagedBuildings} damaged structure(s)`);
  }

  const canBuild = id => (obs.capabilities?.buildableBuildings || []).some(b => b.id === id);
  const canTrain = id => (obs.capabilities?.buildableUnits || []).some(u => u.id === id);
  const canUpgrade = id => (obs.capabilities?.buildableUpgrades || []).some(u => u.id === id);
  const radarBusy = (obs.myBuildings || []).some(b => b.type === 'radar' && b.queue?.length);
  const visEnemyAir = (obs.visibleEnemies?.units || []).filter(u => UNITS[u.type]?.fly);
  const myHunters = (obs.myUnits || []).filter(u => u.type === 'hunter').length;

  // 3. Macro build order (respects credits, prereqs, and power grid)
  if (!obs.pendingPlacement && !yardBusy) {
    const needPower = econ.lowPower || (econ.powerSupply - econ.powerDemand <= 10);
    if (needPower && canBuild('npower') && (bCounts.radar || 0) > 0) {
      actions.push({ type: 'produce', item: 'npower' });
      reasons.push('Low power reserve — building Nuclear Reactor');
    } else if (needPower && canBuild('power')) {
      actions.push({ type: 'produce', item: 'power' });
      reasons.push(`Power tight (${econ.powerDemand}/${econ.powerSupply}) — queueing Power Plant`);
    } else if ((bCounts.refinery || 0) < 1 && canBuild('refinery')) {
      actions.push({ type: 'produce', item: 'refinery' });
      reasons.push('Opening Refinery for ore income');
    } else if ((bCounts.barracks || 0) < 1 && canBuild('barracks')) {
      actions.push({ type: 'produce', item: 'barracks' });
      reasons.push('Constructing Barracks for infantry screening');
    } else if ((bCounts.factory || 0) < 1 && canBuild('factory')) {
      actions.push({ type: 'produce', item: 'factory' });
      reasons.push('Constructing War Factory for armor backbone');
    } else if ((bCounts.refinery || 0) < 2 && obs.timeSec >= 45 && econ.credits >= 1500 && canBuild('refinery')) {
      actions.push({ type: 'produce', item: 'refinery' });
      reasons.push('Expanding economy with 2nd Refinery');
    } else if ((bCounts.radar || 0) < 1 && obs.timeSec >= 60 && canBuild('radar')) {
      actions.push({ type: 'produce', item: 'radar' });
      reasons.push('Unlocking Tech Center / Radar for T2 armor');
    } else {
      const defType = isAllied ? 'laser' : 'tesla';
      const defCount = bCounts[defType] || 0;
      if (visEnemyAir.length > 0 && (bCounts.sam || 0) < 2 && econ.credits >= 800 && canBuild('sam')) {
        actions.push({ type: 'produce', item: 'sam' });
        reasons.push('Enemy air threat spotted — deploying SAM site');
      } else if (defCount < 2 && obs.timeSec >= 70 && econ.credits >= 1100 && canBuild(defType)) {
        actions.push({ type: 'produce', item: defType });
        reasons.push(`Fortifying base perimeter with ${defType}`);
      } else if ((bCounts.npower || 0) < 1 && (bCounts.radar || 0) >= 1 && obs.timeSec >= 95 && econ.credits >= 1400 && canBuild('npower')) {
        actions.push({ type: 'produce', item: 'npower' });
        reasons.push('Constructing Nuclear Reactor to unlock T3 flagships & superweapon');
      } else if ((bCounts.repair || 0) < 1 && (bCounts.factory || 0) >= 1 && obs.timeSec >= 100 && econ.credits >= 1200 && canBuild('repair')) {
        actions.push({ type: 'produce', item: 'repair' });
        reasons.push('Building Repair Bay to sustain heavy armor');
      } else if ((bCounts.factory || 0) < 2 && obs.timeSec >= 110 && econ.credits >= 2200 && canBuild('factory')) {
        actions.push({ type: 'produce', item: 'factory' });
        reasons.push('Adding 2nd War Factory for dual-line armor surge');
      }
    }
  }

  // 3.5 Tech Research & Superweapon Unlock (reads buildableUpgrades — fixes P0-B Demo Bot tech blindness!)
  if (!radarBusy && (bCounts.radar || 0) >= 1) {
    const techOrder = obs.timeSec >= 140 && econ.credits >= 3200
      ? ['super', 'ap', 'composite', isAllied ? 'lens' : 'overload', 'mining']
      : ['ap', 'mining', 'composite', isAllied ? 'lens' : 'overload', 'super'];
    const techPick = techOrder.find(id => canUpgrade(id));
    if (techPick && econ.credits >= (techPick === 'super' ? 3200 : 1200)) {
      actions.push({ type: 'produce', item: techPick });
      reasons.push(techPick === 'super' ? 'Unlocking faction Superweapon!' : `Researching ${techPick} tech upgrade`);
    }
  }

  // 4. Economy harvester safeguard, AA response & continuous mixed-arms production
  const harvCount = econ.harvesters || 0;
  const targetHarv = Math.min(3, Math.max(1, (bCounts.refinery || 0) + 1));
  if (!factoryBusy && harvCount < targetHarv && canTrain('harvester')) {
    actions.push({ type: 'produce', item: 'harvester', n: 1 });
    reasons.push(`Training Harvester (${harvCount}/${targetHarv})`);
  } else if (!factoryBusy && visEnemyAir.length > 0 && myHunters < Math.min(4, visEnemyAir.length + 1) && canTrain('hunter')) {
    actions.push({ type: 'produce', item: 'hunter', n: 1 });
    reasons.push('Enemy air detected — training Hunter AA');
  } else if (!factoryBusy) {
    const heavyPool = (isAllied
      ? ['titan', 'prism', 'gunship', 'reaper', 'cheetah']
      : ['apoc', 'kirov', 'carrier', 'tyrant']).filter(id => canTrain(id));
    if (heavyPool.length) {
      const idx = (mem.heavyIdx || 0) % heavyPool.length;
      mem.heavyIdx = idx + 1;
      const pick = heavyPool[idx];
      const n = (pick === 'cheetah' || pick === 'tyrant') && econ.credits >= 1800 ? 2 : 1;
      actions.push({ type: 'produce', item: pick, n });
      reasons.push(`Producing ${n}× ${pick}`);
    }
  }

  // Strategic Neutral Landmarks: train 1 Engineer early to capture Oil Derricks / Tech Uplinks / Hospitals!
  const neutralCapturable = (obs.landmarks || [])
    .filter(l => l.owner === 'neutral' && l.capturable && ['derrick', 'uplink', 'hospital', 'outpost'].includes(l.type))
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const myEngineers = (obs.myUnits || []).filter(u => u.type === 'engineer');
  if (neutralCapturable.length && myEngineers.length) {
    const idleEng = myEngineers.find(e => e.idle);
    if (idleEng) {
      const lm = neutralCapturable[0];
      actions.push({ type: 'capture', ids: [idleEng.id], targetId: lm.id });
      reasons.push(`Sending Engineer to capture ${lm.type} @(${Math.round(lm.x)},${Math.round(lm.y)})`);
    }
  } else if (neutralCapturable.length && !myEngineers.length && !barracksBusy && (bCounts.barracks || 0) >= 1 && econ.credits >= 500 && canTrain('engineer') && (obs.tick - (mem.lastEngTick || -999)) >= 300) {
    mem.lastEngTick = obs.tick;
    actions.push({ type: 'produce', item: 'engineer', n: 1 });
    reasons.push(`Training Engineer for ${neutralCapturable[0].type} capture`);
  }

  if (!barracksBusy && (obs.myArmySummary?.totalCombat || 0) < 22) {
    const heroId = isAllied ? 'vanguard' : 'volkov';
    const hasHero = (obs.myUnits || []).some(u => u.type === heroId);
    if (!hasHero && econ.credits >= 1800 && canTrain(heroId)) {
      actions.push({ type: 'produce', item: heroId, n: 1 });
      reasons.push(`Deploying faction Hero ${heroId.toUpperCase()}`);
    } else {
      const infPick = (obs.tick % 90 < 45 && canTrain('rocket'))
        ? 'rocket'
        : (canTrain('rifle') ? 'rifle' : null);
      if (infPick && econ.credits >= 400) {
        actions.push({ type: 'produce', item: infPick, n: 2 });
        reasons.push(`Training 2× ${infPick}`);
      }
    }
  }

  // 5. Tactical combat, defense, scouting & commander powers
  const visBuildings = (obs.visibleEnemies?.buildings || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const visUnits = (obs.visibleEnemies?.units || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const combatCount = obs.myArmySummary?.totalCombat || 0;
  const idleCount = obs.myArmySummary?.idleCombat || 0;

  // Remember spotted enemy base position across ticks (fair memory of previously seen intel)
  if (visBuildings.length) {
    mem.lastEnemyBase = { x: visBuildings[0].x, y: visBuildings[0].y };
  } else if (mem.lastEnemyBase) {
    const arrivedEmpty = (obs.myUnits || []).some(
      u => !u.harvester && Math.hypot(u.x - mem.lastEnemyBase.x, u.y - mem.lastEnemyBase.y) <= 10,
    );
    if (arrivedEmpty) {
      mem.lastEnemyBase = null;
      mem.cornerIdx = ((mem.cornerIdx || 0) + 1) % 3;
    }
  }
  const mirrorEnemy = {
    x: Math.max(8, Math.min(w - 8, w - base.x)),
    y: Math.max(8, Math.min(h - 8, h - base.y)),
  };
  const rivalCorners = [
    mirrorEnemy,
    { x: mirrorEnemy.x, y: Math.max(8, Math.min(h - 8, base.y)) },
    { x: Math.max(8, Math.min(w - 8, base.x)), y: mirrorEnemy.y },
  ];
  const isMultiEnemy = (obs.enemies?.length || 0) >= 2;
  const defaultCorner = isMultiEnemy
    ? rivalCorners[(mem.cornerIdx || 0) % rivalCorners.length]
    : mirrorEnemy;
  const attackTarget = mem.lastEnemyBase || defaultCorner;

  // Unleash ready Hero / Flagship [W] Ultimates when hostiles are in range!
  const allFoes = [...visUnits, ...visBuildings];
  if (allFoes.length) {
    for (const u of obs.myUnits || []) {
      if (!u.skillReady) continue;
      const nearFoe = allFoes
        .slice()
        .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
      const maxR = (u.type === 'titan' || u.type === 'carrier' || u.type === 'gunship') ? 10.0 : (u.type === 'kirov' ? 6.5 : 5.2);
      if (nearFoe && Math.hypot(nearFoe.x - u.x, nearFoe.y - u.y) <= maxR) {
        actions.push({ type: 'unitSkill', ids: [u.id], x: nearFoe.x, y: nearFoe.y });
        reasons.push(`Unleashing ${u.type.toUpperCase()} ultimate!`);
        break;
      }
    }
  }

  // Dodge incoming enemy superweapons via immediate scatter!
  const excludedIds = new Set();
  const dangerStrikes = (obs.incomingStrikes || []).filter(st => st.hostile);
  if (dangerStrikes.length) {
    const threatenedIds = (obs.myUnits || [])
      .filter(u => dangerStrikes.some(st => Math.hypot(u.x - st.x, u.y - st.y) <= (st.radius || 4.5) + 2))
      .map(u => u.id);
    if (threatenedIds.length) {
      for (const id of threatenedIds) excludedIds.add(id);
      actions.push({ type: 'scatter', ids: threatenedIds });
      reasons.push(`Scattering ${threatenedIds.length} units away from incoming superweapon!`);
    }
  }

  // Preserve critically damaged VIP Heroes & Flagships (< 35% HP) via tactical retreatRepair, keeping them excluded across ticks!
  const vipTypes = new Set(['titan', 'apoc', 'gunship', 'vanguard', 'volkov', 'prism', 'kirov', 'carrier']);
  const lowVips = (obs.myUnits || []).filter(u => vipTypes.has(u.type) && u.hp > 0 && u.hp < u.maxHp * 0.35);
  for (const u of lowVips) excludedIds.add(u.id);
  if (lowVips.length && (obs.tick - (mem.lastRetreatTick || -999)) >= 75) {
    mem.lastRetreatTick = obs.tick;
    actions.push({ type: 'retreatRepair', ids: lowVips.map(u => u.id) });
    reasons.push(`Pulling back damaged ${lowVips[0].type} (${Math.round(lowVips[0].hp / lowVips[0].maxHp * 100)}% HP) for repair`);
  }
  const activeCombatIds = excludedIds.size
    ? (obs.myUnits || []).filter(u => !u.harvester && u.type !== 'engineer' && !excludedIds.has(u.id)).map(u => u.id)
    : 'combat';
  const hasActiveCombat = activeCombatIds === 'combat' || activeCombatIds.length > 0;

  // Contest active Midfield Drop-Zone Objective if we have a strike group
  if (hasActiveCombat && obs.activeObjective && combatCount >= 3 && (obs.tick - (mem.lastObjTick || 0)) >= 90) {
    mem.lastObjTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: obs.activeObjective.x, y: obs.activeObjective.y });
    reasons.push(`Contesting Drop Zone (${obs.activeObjective.reward}) @(${Math.round(obs.activeObjective.x)},${Math.round(obs.activeObjective.y)})`);
  } else if (hasActiveCombat && !obs.activeObjective && Number.isFinite(obs.nextObjectiveInSec) && obs.nextObjectiveInSec <= 12 && combatCount >= 3 && (obs.tick - (mem.lastPreObjTick || -999)) >= 180) {
    mem.lastPreObjTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: w * 0.5, y: h * 0.5 });
    reasons.push(`Staging forces midfield for Drop Zone (${Math.ceil(obs.nextObjectiveInSec)}s)`);
  }

  // Grab nearby landed tactical supply crates with idle skirmishers
  const nearCrate = (obs.crates || [])
    .slice()
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y))[0];
  if (nearCrate && idleCount >= 1 && (obs.tick - (mem.lastCrateTick || 0)) >= 90) {
    mem.lastCrateTick = obs.tick;
    actions.push({ type: 'attackmove', ids: 'idle', limit: 2, x: nearCrate.x, y: nearCrate.y });
    reasons.push(`Racing for supply crate @(${Math.round(nearCrate.x)},${Math.round(nearCrate.y)})`);
  }

  // Scoop nearby salvageable battlefield wrecks for scrap upgrades & war funds
  const nearWreck = (obs.wrecks || [])
    .filter(wk => Math.hypot(wk.x - base.x, wk.y - base.y) <= 22)
    .sort((a, b) => b.value - a.value)[0];
  if (nearWreck && idleCount >= 1 && (obs.tick - (mem.lastWreckTick || 0)) >= 120) {
    mem.lastWreckTick = obs.tick;
    actions.push({ type: 'attackmove', ids: 'idle', limit: 1, x: nearWreck.x, y: nearWreck.y });
    reasons.push(`Salvaging ${nearWreck.unitType} wreck (+$${nearWreck.value})`);
  }

  // Defend base first if hostile spotted nearby
  const baseThreat = visUnits.find(e => Math.hypot(e.x - base.x, e.y - base.y) < 24);
  if (hasActiveCombat && baseThreat && combatCount > 0) {
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: baseThreat.x, y: baseThreat.y });
    reasons.push(`Intercepting enemy ${baseThreat.type} near base @(${Math.round(baseThreat.x)},${Math.round(baseThreat.y)})`);
  } else if (hasActiveCombat && obs.rift?.activeSite && combatCount >= 2 && (idleCount >= 2 || (obs.tick - (mem.lastPushTick || 0)) >= 120)) {
    mem.lastPushTick = obs.tick;
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: obs.rift.activeSite.x, y: obs.rift.activeSite.y });
    reasons.push(`Contesting Star Rift @(${Math.round(obs.rift.activeSite.x)},${Math.round(obs.rift.activeSite.y)}) with ${combatCount} units`);
  } else if (hasActiveCombat && combatCount >= 5 && (idleCount >= 3 || (obs.tick - (mem.lastPushTick || 0)) >= 180)) {
    mem.lastPushTick = obs.tick;
    const highBountyFoe = visUnits.find(u => (u.bounty || 0) >= 400);
    const focus = highBountyFoe || visBuildings[0] || visUnits[0] || attackTarget;
    if (isMultiEnemy && !mem.lastEnemyBase && !visBuildings.length && !visUnits.length) {
      mem.cornerIdx = ((mem.cornerIdx || 0) + 1) % rivalCorners.length;
    }
    actions.push({ type: 'attackmove', ids: activeCombatIds, x: focus.x, y: focus.y });
    reasons.push(highBountyFoe
      ? `Hunting $${highBountyFoe.bounty} bounty ${highBountyFoe.type} with ${combatCount} units`
      : `Launching ${combatCount}-unit assault on (${Math.round(focus.x)},${Math.round(focus.y)})`);
  } else if (idleCount >= 1 && !mem.lastEnemyBase && (obs.tick - (mem.lastScoutTick || 0)) >= 150) {
    mem.lastScoutTick = obs.tick;
    const waypoints = [
      { x: w * 0.5, y: h * 0.5 },
      mirrorEnemy,
      { x: mirrorEnemy.x, y: base.y },
      { x: base.x, y: mirrorEnemy.y },
    ];
    const wp = waypoints[(mem.scoutIdx = ((mem.scoutIdx || 0) + 1) % waypoints.length)];
    actions.push({ type: 'attackmove', ids: 'idle', limit: 2, x: wp.x, y: wp.y });
    reasons.push(`Scouting sector (${Math.round(wp.x)},${Math.round(wp.y)})`);
  }

  // Commander powers
  for (const p of obs.capabilities?.readyPowers || []) {
    if (!p.ready) continue;
    if (p.id === 'scan') {
      actions.push({ type: 'power', power: 'scan', x: attackTarget.x, y: attackTarget.y });
      reasons.push(`Satellite Scan over (${Math.round(attackTarget.x)},${Math.round(attackTarget.y)})`);
      break;
    }
    if (p.id === 'paradrop') {
      const dropX = (base.x + attackTarget.x) * 0.5;
      const dropY = (base.y + attackTarget.y) * 0.5;
      actions.push({ type: 'power', power: 'paradrop', x: dropX, y: dropY });
      reasons.push(`Paradrop reinforcements @(${Math.round(dropX)},${Math.round(dropY)})`);
      break;
    }
    if (p.id === 'ironcurtain' && allFoes.length) {
      const leadArmor = (obs.myUnits || []).find(u => !u.harvester && !u.fly && !UNITS[u.type]?.inf && u.hp < u.maxHp * 0.85)
        || (obs.myUnits || []).find(u => !u.harvester && !u.fly && !UNITS[u.type]?.inf);
      if (leadArmor) {
        actions.push({ type: 'power', power: 'ironcurtain', x: leadArmor.x, y: leadArmor.y });
        reasons.push(`Casting Iron Curtain on frontline ${leadArmor.type}!`);
        break;
      }
    }
    if ((p.id === 'airstrike' || p.id === 'barrage' || p.id === 'emp') && (visBuildings.length || visUnits.length)) {
      const t = visBuildings[0] || visUnits[0];
      actions.push({ type: 'power', power: p.id, x: t.x, y: t.y });
      reasons.push(`Casting ${p.id} on enemy ${t.type}`);
      break;
    }
  }

  // Sub-Faction Doctrine Field Protocol when engaged in combat
  if (obs.capabilities?.doctrineProtocol?.ready && allFoes.length && combatCount >= 3) {
    const dp = obs.capabilities.doctrineProtocol;
    const tgt = dp.id === 'thermobaric'
      ? (visUnits[0] || visBuildings[0])
      : ((obs.myUnits || []).find(u => !u.harvester && !u.fly) || base);
    actions.push({ type: 'doctrineProtocol', x: tgt.x, y: tgt.y });
    reasons.push(`Activating ${dp.name} protocol!`);
  }

  // Superweapon strike
  if (obs.capabilities?.superweapon?.ready) {
    actions.push({ type: 'superstrike', x: attackTarget.x, y: attackTarget.y });
    reasons.push(`Firing SUPERWEAPON at (${Math.round(attackTarget.x)},${Math.round(attackTarget.y)})`);
  }

  const thought = reasons.length
    ? reasons.slice(0, 3).join(' · ')
    : `Holding formation (${combatCount} combat, $${econ.credits}, ${econ.powerDemand}/${econ.powerSupply}⚡)`;
  const thoughtZh = reasons.length
    ? ''
    : `保持阵型待命（作战编队 ${combatCount} · 军费 $${econ.credits} · 电力 ${econ.powerDemand}/${econ.powerSupply}⚡）`;
  return { thought, thoughtZh, actions };
}
