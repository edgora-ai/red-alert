// PR #29 AI 指挥官战术大脑全面升级：三大指挥官性格流派 + 城市驻防与喷火清楼 + 两栖气垫跨河偷袭 + 残骸打捞修桥 + 烟幕微操 + 来袭规避 + 敌军督战电台
// 纯模拟层：零 DOM 依赖、零 Math.random、100% 确定性（兼容 FW1 回放与局域网锁步）。

import { BUILDINGS, UNITS, UPGRADES, WEAPONS, DIFFS, ECON, TICK_RATE, firstWaveTicks } from '../config.js';
import { contestRift } from './rift.js';
import { aiUsePowers, aiContestCrate, aiUseHeroSkills } from './powers.js';
import { aiMaybeCastDoctrineProtocol } from './doctrines.js';
import { canHijackTarget } from './tricks.js';
import { isMineDetectedBySide } from './mines.js';
import { canTargetLayer } from './combat.js';
import { isEntitySeenBySide, refreshAiIntel } from './visibility.js';
import {
  isHarvester,
  isCommandHub,
  isRefinery,
  isInfantryProducer,
  isVehicleProducer,
  isTechCenter,
  isVolatilePowerPlant,
  isGarrisonBunker,
  isBridgeHut,
  isCapturableLandmark,
  isTransportUnit,
  isCoilTurret,
  isRiftHero,
  isKeyStructure,
} from '../data/entityTraits.js';
import {
  DECISION_INTERVAL,
  AI_PERSONALITIES,
  pickAiPersonality,
  pickShatterFocusTarget,
  pickCombatScrapWreck,
  pickPriorityAirThreat,
  pickPriorityAssaultTarget,
} from './aiTacticalScorers.js';
import {
  escortRanged as runEscortRanged,
  tryDetonateFuelTrap as runTryDetonateFuelTrap,
  harassEconomy as runHarassEconomy,
  counterStealth as runCounterStealth,
  escortTeslaCoils as runEscortTeslaCoils,
  findExpansionSite as runFindExpansionSite,
  manageExpansion as runManageExpansion,
  respondToAllyPing as runRespondToAllyPing,
  dodgeSuper as runDodgeSuper,
  manageTacticalSmoke as runManageTacticalSmoke,
  retreatDamagedElites as runRetreatDamagedElites,
  manageHarvesterAndBaseSurvival as runManageHarvesterAndBaseSurvival,
  interceptSaboteursAndSaveTransports as runInterceptSaboteursAndSaveTransports,
  manageUrbanGarrison as runManageUrbanGarrison,
  manageAmphibiousRaid as runManageAmphibiousRaid,
  scavengeCombatWrecks as runScavengeCombatWrecks,
  focusShreddedTargets as runFocusShreddedTargets,
} from './aiTactics.js';

export {
  AI_PERSONALITIES,
  pickAiPersonality,
  pickShatterFocusTarget,
  pickCombatScrapWreck,
  pickPriorityAirThreat,
  pickPriorityAssaultTarget,
};

const BUILD_ORDER = [
  'power', 'refinery', 'barracks', 'factory', 'repair', 'power',
  'radar', 'laser', 'sam', 'npower', 'railgun', 'prism_tower', 'tesla', 'power', 'laser',
];

export class Commander {
  constructor(world, side = 'enemy', diff = 'normal', opts = {}) {
    this.world = world;
    this.side = side;
    this.diffKey = DIFFS[diff] ? diff : 'normal';
    this.diff = DIFFS[this.diffKey];
    this.blue = world.sides[side].faction === 'player';
    this.personality = pickAiPersonality(world, side, opts.personality);
    if (world.sides[side]) world.sides[side].personality = this.personality.id;
    this.riftRush = !!world.rift && this.diff === DIFFS.hard;
    this.infantryCounter = 0;
    const mode = world.mode ?? {};
    this.waveMul = mode.aiWaveMul ?? 1;
    this.trickleMul = mode.trickleMul ?? 1;
    this.graceMul = opts.graceMul ?? world.graceMul ?? 1;
    this.timer = world.standardDuel ? 0 : -Math.floor((world.sides[side].slot - 1) * DECISION_INTERVAL / world.seats.length);
    this.bi = 0;
    this.armyCounter = 0;
    this.waveNo = 0;
    this.lastWaveTick = -Infinity;
    this.waveCd = firstWaveTicks(this.diff, mode, this.graceMul);
    this.trickle = 0;
    this.defendCd = 0;
    this.lastTauntTick = -9999;
    this.introTauntSent = false;
    this.amphibState = null; // { hoverId, phase: 'loading'|'crossing', landX, landY, since }
  }

  tick() {
    if (++this.timer < DECISION_INTERVAL) return;
    this.timer = 0;
    this.decisionN = (this.decisionN ?? 0) + 1;
    const w = this.world;
    if (w.winner || w.eliminated.has(this.side)) return;
    // V52 宿敌将军开局统一电台（第 3 秒，仅播报一次，同步置 _rivalAnnounced 杜绝同帧双将军撞车）
    if (!this.introTauntSent && w.tickCount >= 3 * TICK_RATE && !w.mode?.campaign) {
      this.introTauntSent = true;
      const doc = w.subFaction?.[this.side];
      if (doc && w.humanSide && w.hostile(w.humanSide, this.side) && !w._rivalIntroSent) {
        w._rivalIntroSent = true;
        w._rivalAnnounced = true;
        w.events.push({
          type: 'characterComms',
          speaker: 'enemy',
          tone: 'danger',
          callsignZh: `${doc.icon} ${doc.nameZh} · ${this.personality.zh}`,
          callsignEn: `${doc.icon} ${doc.nameEn.toUpperCase()} · ${this.personality.en.toUpperCase()}`,
          titleZh: `敌方指挥官确认：${doc.nameZh}（${doc.tagZh}）`,
          titleEn: `HOSTILE COMMANDER: ${doc.nameEn.toUpperCase()}`,
          lineZh: doc.tauntZh,
          lineEn: doc.tauntEn,
        });
      }
    }
    // 难度+模式运营补贴：每 2s 结算一次（= 每 4 次决策）
    if (++this.trickle >= 4) {
      this.trickle = 0;
      w.credits[this.side] += Math.round(this.diff.trickle * this.diff.incomeMul * this.trickleMul);
    }
    this.macro();
    this.managePowerGrid();
    this.produceArmy();
    if (w.rift) contestRift(w, this.side, this.diff.incomeMul, this.graceMul);
    else aiContestCrate(w, this.side, this.diff);
    this.launchWaves();
    this.escortRanged();
    this.defendBase();
    this.scrambleAirDefense();
    this.focusShreddedTargets();
    this.respondToAllyPing();
    if (w.tickCount >= 90 && !w._rivalAnnounced && !w.campaignState && !w.mode?.survival && !w.replaying && !w.observing && w.humanSide && w.hostile(w.humanSide, this.side)) {
      w._rivalAnnounced = true;
      w.events.push({
        type: 'characterComms',
        speaker: 'enemy',
        tone: 'danger',
        callsignZh: this.personality.callsignZh,
        callsignEn: this.personality.callsignEn,
        titleZh: `宿敌将军登场 · ${this.personality.zh}`,
        titleEn: `RIVAL GENERAL · ${this.personality.en.toUpperCase()}`,
        lineZh: this.personality.introZh,
        lineEn: this.personality.introEn,
      });
    }
    refreshAiIntel(w, this.side);
    this.dodgeSuper();
    this.manageTacticalSmoke();
    this.retreatDamagedElites();
    this.manageHarvesterAndBaseSurvival();
    this.interceptSaboteursAndSaveTransports();
    this.manageUrbanGarrison();
    this.manageAmphibiousRaid();
    this.tryDetonateFuelTrap();
    this.harassEconomy();
    this.counterStealth();
    this.escortTeslaCoils();
    this.manageExpansion();
    this.tryCapture();
    this.scavengeCombatWrecks();
    this.research();
    this.fireSuper();
    aiUsePowers(w, this.side, this.diff, this.waveNo, this.decisionN);
    aiUseHeroSkills(w, this.side, this.diff, this.decisionN);
    aiMaybeCastDoctrineProtocol(w, this.side, this.diffKey, this.waveNo);
  }

  // 敌军指挥官性格电台（严格限频 35s，仅在关键战术动作发生时切入敌方频段）
  emitRivalComms(titleZh, titleEn, lineZh, lineEn) {
    const w = this.world;
    if (!w.humanSide || !w.hostile(w.humanSide, this.side)) return false;
    if (w.tickCount - this.lastTauntTick < 35 * TICK_RATE) return false;
    this.lastTauntTick = w.tickCount;
    w.events.push({
      type: 'characterComms',
      speaker: 'enemy',
      tone: 'danger',
      callsignZh: this.personality.callsignZh,
      callsignEn: this.personality.callsignEn,
      titleZh, titleEn,
      lineZh, lineEn,
    });
    return true;
  }

  // Tactical micro routines delegated to acyclic ./aiTactics.js sibling module
  escortRanged() { return runEscortRanged(this); }
  tryDetonateFuelTrap() { return runTryDetonateFuelTrap(this); }
  harassEconomy() { return runHarassEconomy(this); }
  counterStealth() { return runCounterStealth(this); }
  escortTeslaCoils() { return runEscortTeslaCoils(this); }
  findExpansionSite(mainYard) { return runFindExpansionSite(this, mainYard); }
  manageExpansion() { return runManageExpansion(this); }
  respondToAllyPing() { return runRespondToAllyPing(this); }
  dodgeSuper() { return runDodgeSuper(this); }
  manageTacticalSmoke() { return runManageTacticalSmoke(this); }
  retreatDamagedElites() { return runRetreatDamagedElites(this); }
  manageHarvesterAndBaseSurvival() { return runManageHarvesterAndBaseSurvival(this); }
  interceptSaboteursAndSaveTransports() { return runInterceptSaboteursAndSaveTransports(this); }
  manageUrbanGarrison() { return runManageUrbanGarrison(this); }
  manageAmphibiousRaid() { return runManageAmphibiousRaid(this); }

  // 建筑序列 + 放置
  macro() {
    const w = this.world, s = this.side;
    const placing = w.sides[s].placing;
    if (placing) {
      if (w.issueCommand(s, { type: 'placeNearBase' })) {
        this._placeFailN = 0;
      } else {
        this._placeFailN = (this._placeFailN || 0) + 1;
        if (this.bi > 0) this.bi--;
        if (this._placeFailN >= 5) {
          this._placeFailN = 0;
          w.issueCommand(s, { type: 'cancelPlace' });
        }
      }
      return;
    }
    const yard = w.buildingsOf(s).find(b => isCommandHub(b));
    if (!yard || yard.queue.length) return;
    const biBefore = this.bi;
    const next = this.nextBuilding();
    if (next && !w.issueCommand(s, { type: 'produce', item: next }) && this.bi > biBefore) this.bi = biBefore;
  }

  // V130 智能电网调度（普通/困难 AI）：基地遇袭且低电时主动紧急减载保防御塔，补电富余后自动复电
  managePowerGrid() {
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    const w = this.world, s = this.side;
    const pwr = w.power?.[s];
    if (!pwr) return;
    const myBlds = w.buildingsOf(s);
    if (pwr.low) {
      const hasTurret = myBlds.some(b => b.weapon && !b.poweredOff);
      if (!hasTurret) return;
      const base = myBlds.find(b => isCommandHub(b)) || myBlds[0];
      if (!base) return;
      const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
      const threatened = w.opponents(s, 'unit').some(u => Math.hypot(u.x - base.x, u.y - base.y) <= 18 && (!fairFog || isEntitySeenBySide(w, s, u)));
      if (threatened) w.issueCommand(s, { type: 'shedPower' });
      return;
    }
    if (pwr.supply - pwr.demand >= 20 && myBlds.some(b => b.poweredOff)) {
      w.issueCommand(s, { type: 'shedPower' });
    }
  }

  nextBuilding() {
    const w = this.world, s = this.side;
    const owned = w.buildingsOf(s).map(b => b.type);
    const isEasy = (this.diff.incomeMul ?? 1) < 0.8;
    const offlineDrain = w.buildingsOf(s).reduce((sum, b) => sum + (b.poweredOff ? -(BUILDINGS[b.type]?.power || 0) : 0), 0);
    const powerMargin = w.power[s] ? (w.power[s].supply - w.power[s].demand - offlineDrain) : 99;
    if (powerMargin < 30) {
      // V198: 低电缺口期间若资金不足 $1,200 核电，绝不强行卡等核电，优先建 $600 常规电厂破冰恢复电力
      const canAffordNPower = w.credits[s] >= BUILDINGS.npower.cost;
      const canNPower = !isEasy && owned.includes('radar') && w.hasPrereq(s, BUILDINGS.npower)
        && (canAffordNPower || (powerMargin >= 0 && owned.filter(x => x === 'power').length >= 4));
      return canNPower ? 'npower' : 'power';
    }
    if (this.riftRush) {
      const missing = ['refinery', 'barracks', 'factory', 'radar'].find(t => !owned.includes(t));
      if (missing) return missing;
      if (w.credits[s] < 2800) return null;
      if (!owned.includes('npower')) return 'npower';
    }
    while (!this.riftRush && this.bi < BUILD_ORDER.length) {
      const t = BUILD_ORDER[this.bi++];
      if (BUILDINGS[t].side && BUILDINGS[t].side !== w.sides[s].faction) continue;
      if ((t === 'laser' || t === 'sam' || t === 'railgun' || t === 'tesla' || t === 'prism_tower') && owned.filter(x => x === t).length >= 2) continue;
      if (t === 'refinery' && owned.filter(x => x === 'refinery').length >= 2) continue;
      if (t === 'barracks' && owned.includes('barracks')) continue;
      if (t === 'factory' && owned.includes('factory')) continue;
      if (t === 'radar' && owned.includes('radar')) continue;
      return t;
    }
    // V64+P0-D 核心命脉建筑受损后自动抢建恢复（含核电站，杜绝炸核电永久冻死 AI 全军产线！）
    if (!owned.includes('refinery')) return 'refinery';
    if (!owned.includes('barracks')) return 'barracks';
    if (!owned.includes('factory')) return 'factory';
    if (!isEasy && !owned.includes('radar')) return 'radar';
    // V64 防空应急响应：侦测到敌方空中单位且雷达在线时，优先补齐最多 2 座防空导弹阵地（标准/简单尊重战争迷雾）
    const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
    if (!isEasy && owned.includes('radar') && owned.filter(x => x === 'sam').length < 2
      && w.opponents(s, 'unit').some(u => UNITS[u.type]?.fly && (!fairFog || isEntitySeenBySide(w, s, u)))) {
      return 'sam';
    }
    if (!isEasy && owned.includes('radar') && !owned.includes('npower')) return 'npower';
    if (isEasy) return owned.filter(x => x === 'laser').length < 2 ? 'laser' : null;
    if (w.credits[s] > 4500 && owned.filter(x => x === 'factory').length < 2) return 'factory';
    if (w.credits[s] > 3500 && owned.filter(x => x === 'barracks').length < 2) return 'barracks';
    const maxRef = owned.filter(x => x === 'yard').length >= 2 ? 3 : 2;
    if (w.credits[s] > 2600 && owned.filter(x => x === 'refinery').length < maxRef) return 'refinery';
    const defType = !this.blue && owned.includes('radar') ? 'tesla' : (this.blue && owned.includes('radar') ? 'prism_tower' : 'laser');
    if (this.world.credits[s] > 3000 && owned.filter(x => x === defType).length < 2) return defType;
    return null;
  }

  reinforceRift(factory, barracks) {
    const w = this.world, s = this.side;
    const order = item => w.issueCommand(s, { type: 'produce', item });
    const hasRadar = w.buildingsOf(s).some(b => isTechCenter(b));
    if (factory && !factory.queue.length) {
      if (w.unitsOf(s).filter(u => isHarvester(u)).length < 2) order('harvester');
      else {
        const t2Pool = this.blue ? ['prism', 'cheetah', 'hunter'] : ['tyrant', 'mlrs', 'hunter'];
        const pick = hasRadar ? t2Pool[this.armyCounter % t2Pool.length] : (this.armyCounter % 3 === 1 ? 'hunter' : this.blue ? 'cheetah' : 'tyrant');
        if (order(pick)) this.armyCounter++;
      }
    }
    if (!barracks || barracks.queue.length) return;
    const item = this.infantryCounter % 3 === 1 ? 'rifle' : 'rocket';
    if (!factory && w.credits[s] < BUILDINGS.factory.cost + UNITS[item].cost) return;
    if (order(item)) this.infantryCounter++;
  }

  // 部队生产：按指挥官性格配兵 + 阵营英雄登场 + 河谷图气垫突击艇 + 反驻防喷火/狙击手 + 残骸/据点工程兵
  produceArmy() {
    const w = this.world, s = this.side;
    const buildings = w.buildingsOf(s);
    const factory = buildings.find(b => isVehicleProducer(b));
    const barracks = buildings.find(b => isInfantryProducer(b));
    const myUnits = w.unitsOf(s);
    if (!w.standardDuel) {
      if (myUnits.filter(unit => unit.weapon).length >= 42) {
        if (factory && !factory.queue.length && !myUnits.some(unit => isHarvester(unit))) {
          w.issueCommand(s, { type: 'produce', item: 'harvester' });
        }
        return;
      }
    }
    if (this.riftRush) return this.reinforceRift(factory, barracks);
    // V198: 若前置重工/核电被毁导致 savingUlt 失效，立即清除避免永久卡死步兵与常规生产
    if (this.savingUlt && (!factory || !UNITS[this.savingUlt] || !w.hasPrereq(s, UNITS[this.savingUlt]))) {
      this.savingUlt = null;
    }
    const hasRadar = buildings.some(b => isTechCenter(b));
    const hasNPower = buildings.some(b => isVolatilePowerPlant(b));
    const baseHub = buildings.find(b => isCommandHub(b)) || buildings[0];
    const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
    const baseUnderThreat = !!(baseHub && w.opponents(s, 'unit').some(u => Math.hypot(u.x - baseHub.x, u.y - baseHub.y) <= 22 && (!fairFog || isEntitySeenBySide(w, s, u))));
    // P0-D: 仅在基地安全且急需补雷达时短暂攒钱，绝不因缺核电或遇袭永久冻死全军产线
    const savingTech = !hasRadar && !baseUnderThreat && myUnits.filter(u => u.weapon).length >= 3 && w.credits[s] < 1600;
    const isEasy = (this.diff.incomeMul ?? 1) < 0.8;

    // V198: 补足缺失矿车优先级高于 savingTech / savingUlt，防止矿车被偷后因攒科技或终极单位陷入经济死锁
    const refs = buildings.filter(b => isRefinery(b)).length;
    const queuedHarvs = buildings.filter(b => isVehicleProducer(b))
      .reduce((n, b) => n + (b.queue || []).filter(q => q === 'harvester').length, 0);
    const harvs = myUnits.filter(u => isHarvester(u)).length + queuedHarvs;
    if (factory && refs > 0 && harvs < refs && factory.queue.length < 2) {
      if (w.credits[s] >= UNITS.harvester.cost) {
        w.issueCommand(s, { type: 'produce', item: 'harvester' });
        return;
      }
      if (harvs === 0) return;
    }

    if (factory && factory.queue.length < 2 && !savingTech) {
      const hasWater = w.mapType === 'river' || w.mapType === 'arctic' || (w.bridges || []).some(b => b.broken);
      const wantHover = !isEasy && hasWater && (this.personality.preferAmphibious || (w.bridges || []).some(b => b.broken) || this.waveNo >= 1)
        && !myUnits.some(u => isTransportUnit(u)) && !factory.queue.includes('hovercraft') && w.credits[s] >= 1200;
      let item;
      if (wantHover) item = 'hovercraft';
      else {
        const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
        const playerAir = w.opponents(s, 'unit').some(u => UNITS[u.type]?.fly && (!fairFog || isEntitySeenBySide(w, s, u)));
        let cycle = this.personality.id === 'iron'
          ? ['tyrant', 'tyrant', 'tyrant', 'hunter', 'tyrant']
          : this.personality.id === 'guerrilla'
            ? ['tyrant', 'hunter', 'tyrant', 'hunter']
            : ['tyrant', 'tyrant', 'hunter', 'tyrant'];
        if (hasRadar) {
          cycle = this.personality.id === 'air'
            ? (this.blue ? ['ghost', 'reaper', 'hunter', 'reaper', 'cheetah'] : ['tyrant', 'hunter', 'mlrs', 'terror_drone', 'hunter'])
            : this.personality.id === 'tech'
              ? [...cycle, 'mlrs', 'mlrs', 'apoc']
              : this.personality.id === 'guerrilla' && !this.blue
                ? [...cycle, 'terror_drone', 'terror_drone', 'mlrs']
                : (!this.blue ? [...cycle, 'terror_drone', 'mlrs', 'mlrs'] : [...cycle, 'mlrs', 'mlrs']);
        }
        if (hasRadar && hasNPower) {
          if (this.personality.id === 'air') {
            cycle = this.blue
              ? ['reaper', 'gunship', 'ghost', 'reaper', 'hunter']
              : ['kirov', 'carrier', 'kirov', 'hunter', 'apoc'];
          } else if (this.diff.incomeMul > 1.2 || (!isEasy && this.personality.id === 'iron')) {
            cycle = [...cycle, 'apoc', 'kirov', 'apoc'];
          } else {
            cycle = [...cycle, 'apoc'];
          }
        }
        if (hasRadar && hasNPower && this.diff.incomeMul > 1.2) cycle = [...cycle, this.blue ? 'titan' : 'apoc', this.blue ? 'gunship' : 'carrier'];
        const docId = w.subFaction?.[s]?.id;
        if (docId === 'skyborne' && hasRadar) {
          cycle = hasNPower ? ['reaper', 'gunship', 'aurora', 'ghost', 'hunter'] : ['ghost', 'reaper', 'hunter', 'cheetah'];
        } else if (docId === 'prism_div' && hasRadar) {
          cycle = hasNPower ? ['prism', 'prism', 'mirage', 'cheetah', 'titan'] : ['prism', 'cheetah', 'mirage', 'hunter'];
        } else if (docId === 'aegis_armor' && hasRadar) {
          cycle = hasNPower ? ['titan', 'cheetah', 'titan', 'longsword', 'hunter'] : ['cheetah', 'cheetah', 'longsword', 'hunter'];
        } else if (docId === 'iron_tide' && hasRadar) {
          cycle = hasNPower ? ['apoc', 'tyrant', 'apoc', 'apoc', 'hunter'] : ['tyrant', 'tyrant', 'tyrant', 'hunter'];
        } else if (docId === 'scorched_nuke' && hasRadar) {
          cycle = hasNPower ? ['mlrs', 'kirov', 'apoc', 'mlrs', 'tyrant'] : ['mlrs', 'mlrs', 'tyrant', 'hunter'];
        } else if (docId === 'shadow_raider' && hasRadar) {
          cycle = hasNPower ? ['terror_drone', 'tyrant', 'mlrs', 'kirov', 'hunter'] : ['terror_drone', 'tyrant', 'hunter', 'mlrs'];
        }
        // 反空 / 反重甲动态适配在学说底池之后覆盖或注入，确保任何学说（含 prism_div/scorched_nuke）面对空军/重甲都能即时反制！
        if (playerAir) {
          if (docId && hasRadar) {
            const lead = cycle[0] || (this.blue ? 'cheetah' : 'tyrant');
            const heavy = cycle.find(u => ['titan', 'apoc', 'prism', 'gunship', 'kirov'].includes(u)) || lead;
            cycle = [lead, 'hunter', 'hunter', heavy, 'hunter'];
          } else {
            cycle = hasRadar && hasNPower ? ['tyrant', 'hunter', 'hunter', 'tyrant', 'apoc'] : ['tyrant', 'hunter', 'hunter', 'tyrant'];
          }
        } else if (!isEasy && hasRadar) {
          const foeHeavy = w.opponents(s, 'unit').filter(u =>
            ['apoc', 'titan', 'tyrant', 'prism'].includes(u.type) && (!fairFog || isEntitySeenBySide(w, s, u))).length;
          if (foeHeavy >= 3 && !docId) {
            cycle = hasNPower ? ['apoc', 'tyrant', 'apoc', 'mlrs'] : ['tyrant', 'mlrs', 'tyrant', 'hunter'];
          } else if (foeHeavy >= 3 && docId) {
            cycle = [...cycle, this.blue ? (hasNPower ? 'titan' : 'prism') : (hasNPower ? 'apoc' : 'mlrs')];
          }
        }
        item = cycle[this.armyCounter % cycle.length];
        if (this.blue && (!docId || !hasRadar)) item = ({ tyrant: 'cheetah', apoc: 'prism', kirov: 'reaper', carrier: 'gunship' })[item] ?? item;
        // 避免未建核电时被科技流 apoc/prism 阻塞
        if (!w.hasPrereq(s, UNITS[item])) item = this.blue ? 'cheetah' : 'tyrant';
        if (UNITS[item].cost >= 2400 && w.credits[s] < UNITS[item].cost) {
          // 基地遇袭、兵力薄弱或单矿厂硬憋超贵航母时改产主力战车防卫，绝不停产等死！
          const combatN = myUnits.filter(u => u.weapon).length;
          if (baseUnderThreat || combatN < 4 || (UNITS[item].cost > 3800 && refs < 2)) {
            item = this.blue ? 'cheetah' : 'tyrant';
          } else {
            this.savingUlt = item;
            return;
          }
        }
        this.armyCounter++;
        this.savingUlt = null;
      }
      w.issueCommand(s, { type: 'produce', item });
    }
    if (this.savingUlt) {
      if (w.credits[s] >= UNITS[this.savingUlt].cost) this.savingUlt = null;
      else return;
    }

    // 阵营史诗英雄招募（雷达上线后普通/困难 AI 主动派出本阵营专属英雄，触发史诗对决！）
    if (!isEasy && hasRadar && barracks && !barracks.queue.length) {
      const heroType = this.blue ? 'vanguard' : 'volkov';
      const hasHero = w.hasUnitTypeAnywhere(s, heroType);
      if (!hasHero && w.credits[s] >= this.personality.heroMinCredits) {
        if (w.issueCommand(s, { type: 'produce', item: heroType })) {
          this.emitRivalComms(
            this.blue ? '敌方史诗英雄 · 光棱指挥官入场' : '敌方史诗英雄 · 沃尔科夫入场',
            this.blue ? 'HOSTILE HERO · PRISM COMMANDER' : 'HOSTILE HERO · CMDR. VOLKOV',
            this.blue
              ? '“把林澈调往一线！用聚焦光棱阵列把他们的阵型撕碎！”'
              : '“沃尔科夫已经披挂高压磁暴装甲踏上战场——准备迎接雷霆洗礼吧！”',
            this.blue
              ? '"Deploy our Prism Commander to the front—shatter their armor formation!"'
              : '"Volkov is stepping onto the field in heavy Tesla armor—brace for the storm!"',
          );
          return;
        }
      }
    }

    const infEvery = isEasy ? 4 : 2;
    if (barracks && barracks.queue.length < 1 && !savingTech && this.decisionN % infEvery === 0) {
      const foeGarrisoned = [...w.entities.values()].some(b => isGarrisonBunker(b) && !b.dead && w.hostile(s, b.side) && b.garrison?.length);
      const myFlamers = myUnits.filter(u => u.type === 'flamer').length;
      const mySnipers = myUnits.filter(u => u.type === 'sniper').length;
      const docId = w.subFaction?.[s]?.id;
      let infItem = this.armyCounter % 5 === 0 ? 'rocket' : 'rifle';
      if (foeGarrisoned && myFlamers < 2) infItem = 'flamer';
      else if (docId === 'scorched_nuke' && myFlamers < 3 && this.decisionN % 4 === 0) infItem = 'flamer';
      else if (docId === 'shadow_raider' && hasRadar && mySnipers < 3 && this.decisionN % 5 === 0) infItem = this.blue ? 'sniper' : 'tesla_trooper';
      else if (!this.blue && !isEasy && factory && this.decisionN % 4 === 0 && myUnits.filter(u => u.type === 'tesla_trooper').length < 4) infItem = 'tesla_trooper';
      else if (!isEasy && hasRadar && (foeGarrisoned || this.personality.id === 'tech') && mySnipers < 2 && this.decisionN % 8 === 0) infItem = this.blue ? 'sniper' : 'tesla_trooper';
      else if (!isEasy && this.personality.id === 'guerrilla' && myFlamers < 2 && this.decisionN % 6 === 0) infItem = 'flamer';
      w.issueCommand(s, { type: 'produce', item: infItem });
    }
    const wantOutpost = this.neutralOutposts().length > 0 || (!isEasy && this.nearbyWreck() != null);
    if (wantOutpost && barracks && !barracks.queue.length
      && !myUnits.some(u => UNITS[u.type]?.capture)) {
      w.issueCommand(s, { type: 'produce', item: 'engineer' });
    }
  }

  nearbyWreck() {
    const base = this.world.buildingsOf(this.side)[0];
    if (!base || !this.world.wrecks?.length) return null;
    return this.world.wrecks
      .filter(wk => wk.value >= 180 && Math.hypot(wk.x - base.x, wk.y - base.y) <= 24)
      .sort((a, b) => b.value - a.value)[0] || null;
  }

  neutralOutposts() {
    return [...this.world.entities.values()].filter(entity => {
      if (entity.dead || entity.kind !== 'building') return false;
      if (isBridgeHut(entity)) {
        const br = this.world.bridges?.[entity.bridgeId];
        return !!(br && br.destructible && br.broken);
      }
      if (!isCapturableLandmark(entity)) return false;
      return !this.world.allied(entity.side, this.side) && (entity.side === 'neutral' || entity.hp < entity.maxHp / 2);
    });
  }

  // 派遣空闲工程师占领中立设施/修断桥；普通/困难难度还会伺机劫持瘫痪重甲、基地前沿布雷、打捞残骸与抢修核心受损建筑/重甲！
  tryCapture() {
    const w = this.world, s = this.side;
    const targets = this.neutralOutposts();
    const engs = w.unitsOf(s).filter(u => UNITS[u.type]?.capture
      && u.order?.type !== 'capture' && u.order?.type !== 'hijack' && u.order?.type !== 'fieldRepair');
    if (!engs.length) return;
    if (targets.length) {
      for (const u of engs) {
        const tgt = targets
          .map(b => ({ b, d: Math.hypot(b.x - u.x, b.y - u.y) }))
          .sort((a, c) => a.d - c.d)[0]?.b;
        if (tgt) w.issueCommand(s, { type: 'capture', ids: [u.id], targetId: tgt.id });
      }
      return;
    }
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    // V64 伺机劫车：普通/困难 AI 工程师发现 14 格内有瘫痪或残血的高价值敌方重型载具时主动冲锋劫车（普通难度尊重战争迷雾）
    const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
    const hijackTargets = w.opponents(s, 'unit').filter(f =>
      (UNITS[f.type]?.cost || 0) >= 1100 && canHijackTarget(w, s, f) && (!fairFog || isEntitySeenBySide(w, s, f)));
    if (hijackTargets.length) {
      for (const u of engs) {
        if (u.path) continue;
        const pick = hijackTargets
          .filter(f => Math.hypot(f.x - u.x, f.y - u.y) <= 14)
          .sort((a, b) => (UNITS[b.type]?.cost || 0) - (UNITS[a.type]?.cost || 0)
            || Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (pick) {
          w.issueCommand(s, { type: 'hijack', ids: [u.id], targetId: pick.id });
          return;
        }
      }
    }
    // V145+V191 工程师排雷反制：使用纯仿真确定性侦测 isMineDetectedBySide（不读本地 world.fog / replaying，杜绝回放与联机失步）
    const seenEnemyMines = (w.mines || []).filter(m => w.hostile(s, m.side) && isMineDetectedBySide(w, m, s));
    if (seenEnemyMines.length) {
      for (const u of engs) {
        if (u.path) continue;
        const nearMine = seenEnemyMines
          .filter(m => Math.hypot(m.x - u.x, m.y - u.y) <= 18)
          .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (nearMine) {
          w.issueCommand(s, { type: 'move', ids: [u.id], x: nearMine.x, y: nearMine.y });
          return;
        }
      }
    }
    // PR #32 普通/困难 AI 空闲工程师在己方基地前沿顺手布设反装甲潜伏地雷（单方限 ≤6 枚）
    const ownMines = (w.mines || []).filter(m => m.side === s).length;
    if (ownMines < 6 && w.credits[s] >= 1400) {
      const baseBld = w.buildingsOf(s)[0];
      const mineEng = baseBld && engs.find(u => !u.path && !(u.mineCd > 0) && Math.hypot(u.x - baseBld.x, u.y - baseBld.y) <= 18);
      if (mineEng) w.issueCommand(s, { type: 'deploy', ids: [mineEng.id] });
    }
    if (w.wrecks?.length) {
      for (const u of engs) {
        if (u.path) continue;
        const wk = w.wrecks
          .filter(rec => rec.value >= 180 && Math.hypot(rec.x - u.x, rec.y - u.y) <= 22)
          .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
        if (wk) {
          w.issueCommand(s, { type: 'move', ids: [u.id], x: wk.x, y: wk.y });
          return;
        }
      }
    }
    // V64 战地抢修：无据点/劫车/残骸任务时，空闲工程师主动抢修 16 格内受损核心建筑或重型/老兵载具
    const hurtCore = w.buildingsOf(s).filter(b => (isKeyStructure(b) || isRefinery(b)) && b.hp < b.maxHp * 0.72);
    const hurtVeh = w.unitsOf(s).filter(v =>
      !v.dead && !UNITS[v.type]?.inf && !UNITS[v.type]?.fly
      && ((UNITS[v.type]?.cost || 0) >= 1100 || (v.level || 0) >= 1) && v.hp < v.maxHp * 0.62);
    const repairPool = [...hurtCore, ...hurtVeh];
    if (repairPool.length) {
      for (const u of engs) {
        if (u.path) continue;
        const tgt = repairPool
          .filter(t => Math.hypot(t.x - u.x, t.y - u.y) <= 16)
          .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp) || a.id - b.id)[0];
        if (tgt) {
          w.issueCommand(s, { type: 'fieldRepair', ids: [u.id], targetId: tgt.id });
          return;
        }
      }
    }
  }

  targetBase() {
    const world = this.world;
    const origin = world.buildingsOf(this.side)[0] ?? world.unitsOf(this.side)[0];
    if (!origin) return null;
    return pickPriorityAssaultTarget(world, this.side, origin, this.diff.incomeMul ?? 1);
  }

  // V64+P1-B 超武集群价值寻优：优先瞄准已侦察/视野内的敌方高价值集群（普通难度严守战争迷雾绝不透视，困难难度保留轨道侦察兜底）
  pickSuperTarget() {
    const w = this.world, s = this.side;
    if ((this.diff.incomeMul ?? 1) < 0.8) return this.targetBase();
    const allFoesB = w.opponents(s, 'building').filter(b => !isGarrisonBunker(b) && !isBridgeHut(b));
    const allFoesU = w.opponents(s, 'unit').filter(u => !UNITS[u.type]?.fly);
    const seenB = allFoesB.filter(b => isEntitySeenBySide(w, s, b));
    const seenU = allFoesU.filter(u => isEntitySeenBySide(w, s, u));
    const isHard = (this.diff.incomeMul ?? 1) > 1.1;
    const foesB = seenB.length ? seenB : (isHard ? allFoesB : []);
    const foesU = seenU.length ? seenU : (isHard && !seenB.length ? allFoesU : []);
    const friends = w.unitsOf(s).concat(w.buildingsOf(s));
    const r = ECON.super.radius + 0.6;
    const bVal = { yard: 1800, npower: 1500, factory: 1350, radar: 1200, refinery: 1100, barracks: 850, railgun: 950, prism_tower: 980, tesla: 950, laser: 700, sam: 650 };
    const candidates = [...foesB];
    for (let i = 0; i < foesU.length; i += 2) {
      if ((UNITS[foesU[i].type]?.cost || 0) >= 600) candidates.push(foesU[i]);
    }
    let best = null, bestScore = -Infinity;
    for (const c of candidates) {
      let score = 0;
      for (const b of foesB) {
        if (Math.hypot(b.x - c.x, b.y - c.y) <= r) score += bVal[b.type] ?? 500;
      }
      for (const u of foesU) {
        if (Math.hypot(u.x - c.x, u.y - c.y) <= r) {
          const baseCost = UNITS[u.type]?.cost || 300;
          score += baseCost * ((u.level || 0) >= 1 ? 1.3 : 1.0);
        }
      }
      for (const f of friends) {
        if (Math.hypot(f.x - c.x, f.y - c.y) <= r) {
          const fCost = f.kind === 'building' ? (BUILDINGS[f.type]?.cost || 600) : (UNITS[f.type]?.cost || 400);
          score -= fCost * 1.5;
        }
      }
      if (score > bestScore || (score === bestScore && best && c.id < best.id)) {
        bestScore = score;
        best = c;
      }
    }
    return best ?? (isHard ? this.targetBase() : null);
  }

  fireSuper() {
    const w = this.world, s = this.side;
    if (!w.upgrades[s].owned.has('super') || (w.superCd[s] ?? 0) > 0) return;
    const t = this.pickSuperTarget();
    if (!t) return;
    w.issueCommand(s, { type: 'superstrike', x: t.x + (w.rng() - 0.5) * 1.2, y: t.y + (w.rng() - 0.5) * 1.2 });
  }

  // 科技研发：按指挥官性格与难度执行专属科研顺序（P1-B：普通难度同样开放 super 终极超武研发）
  research() {
    const w = this.world, s = this.side;
    const radar = w.buildingsOf(s).find(b => isTechCenter(b));
    if (!radar || radar.queue.length) return;
    const owned = w.upgrades[s].owned;
    const normalOrder = this.personality.researchOrder.includes('super')
      ? this.personality.researchOrder
      : [...this.personality.researchOrder.slice(0, 3), 'super'];
    const order = this.diff.incomeMul > 1.2
      ? [...this.personality.researchOrder, this.blue ? 'lens' : 'overload']
      : (this.diff.incomeMul < 0.8 ? ['mining', 'ap'] : normalOrder);
    for (const id of order) {
      if (owned.has(id)) continue;
      if (id === 'super' && w.noSuperweapons) continue;
      const up = UPGRADES[id];
      if (!up || !w.hasPrereq(s, up)) continue;
      const chk = w.canProduce(s, id);
      if (!chk.ok && !chk.insufficientFunds) continue;
      if (w.credits[s] > up.cost + 700) {
        w.issueCommand(s, { type: 'produce', item: id });
      }
      return;
    }
  }

  // 进攻波次：攒够一拨、间隔冷却过后就 A 过去（排除两栖偷袭载具、固守与警戒守军）
  launchWaves() {
    const w = this.world, s = this.side;
    const { waveBase, waveStep, maxWave, extraWave } = this.diff;
    const mobilize = !w.standardDuel && !w.rift && this.waveNo > 0;
    const extra = this.waveCd > 0;
    if (extra) {
      this.waveCd -= DECISION_INTERVAL;
      if (mobilize) {
        if (w.tickCount - this.lastWaveTick < 900) return;
      } else if (!extraWave || !this.waveNo || this.waveCd <= extraWave.gap || w.tickCount - this.lastWaveTick < extraWave.gap) return;
    }
    const army = w.unitsOf(s).filter(u => u.weapon && !isRiftHero(u) && !isTransportUnit(u) && !u.path
      && u.order?.type !== 'attackmove' && u.order?.type !== 'attack'
      && u.order?.type !== 'garrison' && u.order?.type !== 'embark'
      && u.order?.type !== 'hold' && u.order?.type !== 'guard');
    if (!army.length || (extra && army.length < (mobilize ? 14 : extraWave.minIdle))) return;
    const required = extra ? maxWave : Math.min(waveBase + this.waveNo * waveStep, maxWave);
    const buildings = w.buildingsOf(s);
    const canReinforce = w.standardDuel ? buildings.length > 0 : buildings.some(base => ['yard', 'factory', 'barracks'].includes(base.type));
    if (army.length < required && canReinforce && !(extra && mobilize)) return;
    const size = mobilize ? Math.min(32, army.length) : Math.min(army.length, required);
    const yard = this.targetBase();
    if (!yard) return;
    const wave = army.slice(0, size);
    w.issueCommand(s, { type: 'attackmove', ids: wave.map(unit => unit.id), x: yard.x, y: yard.y });
    this.lastWaveTick = w.tickCount;
    if (extra && !mobilize) this.waveCd = Math.max(extraWave.gap, this.waveCd - extraWave.advance);
    else {
      this.waveNo++;
      this.waveCd = this.diff.waveGap * this.waveMul;
    }
    if (!w.observing && w.hostile(w.localSide, s) && w.allied(w.localSide, yard.side)) {
      w.lastEnemyWaveTick = w.tickCount;
      w.lastWaveX = wave.reduce((sum, unit) => sum + unit.x, 0) / size;
      w.lastWaveY = wave.reduce((sum, unit) => sum + unit.y, 0) / size;
    }
  }

  // 基地防守：扫描所有己方主基地/分矿核心警戒圈，精准筛选可对空/非撤修/非充能/非登陆艇守军回防拦截
  defendBase() {
    if (this.defendCd > 0) { this.defendCd -= DECISION_INTERVAL; return; }
    const w = this.world, s = this.side;
    const myBlds = w.buildingsOf(s);
    if (!myBlds.length) return;
    const keyHubs = myBlds.filter(b => isCommandHub(b) || isRefinery(b));
    const hubs = keyHubs.length ? keyHubs : [myBlds[0]];

    let threat = null;
    let threatAnchor = hubs[0];
    let threatIsAir = false;
    for (const hub of hubs) {
      const a = w.alerts.find(al => al.kind === 'damage' && al.side === s && al.ttl > 30 && Math.hypot(al.x - hub.x, al.y - hub.y) <= 18);
      if (a) {
        threat = a;
        threatAnchor = hub;
        const nearFoes = w.opponents(s, 'unit').filter(u => Math.hypot(u.x - a.x, u.y - a.y) <= 6);
        if (nearFoes.length > 0 && nearFoes.every(u => UNITS[u.type]?.fly)) threatIsAir = true;
        break;
      }
    }
    if (!threat && (this.diff.incomeMul ?? 1) >= 0.85) {
      const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
      let bestIntruder = null, bestD = Infinity, bestHub = hubs[0];
      for (const hub of hubs) {
        for (const u of w.opponents(s, 'unit')) {
          if (fairFog && !isEntitySeenBySide(w, s, u)) continue;
          const d = Math.hypot(u.x - hub.x, u.y - hub.y);
          if (d <= 15 && d < bestD) {
            bestD = d;
            bestIntruder = u;
            bestHub = hub;
          }
        }
      }
      if (bestIntruder) {
        threat = { x: bestIntruder.x, y: bestIntruder.y };
        threatAnchor = bestHub;
        threatIsAir = !!UNITS[bestIntruder.type]?.fly;
      }
    }
    if (!threat) return;

    const coils = myBlds.filter(b => isCoilTurret(b));
    const defenders = w.unitsOf(s).filter(u => {
      if (!u.weapon || isHarvester(u) || isTransportUnit(u)) return false;
      if (u.order?.reverse || u.order?.type === 'garrison' || u.order?.type === 'embark') return false;
      // 保护正在为磁暴线圈超频供电的磁暴步兵不被拉走
      if (u.type === 'tesla_trooper' && coils.some(c => Math.hypot(u.x - c.x, u.y - c.y) <= 3.0)) return false;
      if (threatIsAir && !canTargetLayer(WEAPONS[u.weapon], true)) return false;
      return (!u.path && u.order?.type !== 'attackmove' && u.order?.type !== 'attack')
        || Math.hypot(u.x - threatAnchor.x, u.y - threatAnchor.y) <= 14;
    }).slice(0, 10);
    if (!defenders.length) return;
    w.issueCommand(s, { type: 'attackmove', ids: defenders.map(u => u.id), x: threat.x, y: threat.y });
    this.defendCd = 90;
  }

  // V245 普通/困难 AI 紧急防空拦截：敌方基洛夫/空天航母/炮艇逼近基地时，立即令在线防空塔锁定并派防空机动部队直追拦截（简单 AI 保持宽容）
  scrambleAirDefense() {
    if ((this.diff.incomeMul ?? 1) < 0.9) return;
    if ((this.aaScrambleCd ?? 0) > 0) { this.aaScrambleCd -= DECISION_INTERVAL; return; }
    const w = this.world, s = this.side;
    const myBlds = w.buildingsOf(s);
    if (!myBlds.length) return;
    const keyHubs = myBlds.filter(b => isCommandHub(b) || isRefinery(b) || isVolatilePowerPlant(b));
    const hubs = keyHubs.length ? keyHubs : [myBlds[0]];
    const fairFog = (this.diff.incomeMul ?? 1) <= 1.05;
    const airFoe = pickPriorityAirThreat(w, s, hubs, 22, { fairFog });
    if (!airFoe) return;

    const lowPwr = !!w.power?.[s]?.low;
    const aaTurrets = myBlds.filter(b =>
      !b.dead && b.weapon && canTargetLayer(WEAPONS[b.weapon], true)
      && !b.poweredOff && !(b.stun > 0) && (!lowPwr || b.overcharged > 0)
      && Math.hypot(b.x - airFoe.x, b.y - airFoe.y) <= (WEAPONS[b.weapon].range || 9) + 3.5);
    if (aaTurrets.length) {
      w.issueCommand(s, { type: 'turretFocus', ids: aaTurrets.map(b => b.id), targetId: airFoe.id });
    }
    const mobileAA = w.unitsOf(s)
      .filter(u => !u.dead && u.weapon && canTargetLayer(WEAPONS[u.weapon], true)
        && !isHarvester(u) && !isTransportUnit(u) && !u.order?.reverse
        && (u.targetId !== airFoe.id)
        && ((!u.order || u.order.type === 'idle' || u.order.type === 'attackmove') || Math.hypot(u.x - airFoe.x, u.y - airFoe.y) <= 18))
      .sort((a, b) => Math.hypot(a.x - airFoe.x, a.y - airFoe.y) - Math.hypot(b.x - airFoe.x, b.y - airFoe.y) || (a.id - b.id))
      .slice(0, 5);
    if (mobileAA.length) {
      w.issueCommand(s, { type: 'attack', ids: mobileAA.map(u => u.id), targetId: airFoe.id });
    }
    if (aaTurrets.length || mobileAA.length) this.aaScrambleCd = 45;
  }

  scavengeCombatWrecks() { return runScavengeCombatWrecks(this); }
  focusShreddedTargets() { return runFocusShreddedTargets(this); }
}
