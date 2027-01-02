// Red Alert L4 Simulation World — State Container, Entity Lifecycle & L2 Engine Host
// Orchestrates L2 CommandRegistry, SystemPipeline, and EventBus across modular sim subsystems.

import {
  T, PASSABLE, MAP_W, MAP_H, UNITS, BUILDINGS, WEAPONS, ECON, VET, TICK_RATE, RIFT, UNIT_SKILLS, TERRAIN_RULES,
} from "../config.js";
import { mulberry32, dist, clamp } from "./util.js";
import { nearestOpen } from "./pathfind.js";
import { updateVisibility, hasFullVision, getObserverVisionGrid, visibleToPlayer } from "./visibility.js";
import { resolveSeats } from "./roster.js";
import { canTargetLayer, splashDamage } from "./combat.js";
import { cleanseRepairDebuffs } from "./combatTactics.js";
import { forEachInRadius, indexEntity } from "./spatial.js";
import { awardAceBounty } from "./tricks.js";
import { onRiftKill } from "./rift.js";
import { initPowers } from "./powers.js";
import { initMines } from "./mines.js";
import { initRewards, onRewardKill, maybeTriggerLastStand } from "./rewards.js";
import { onSurvivalKill } from "./survival.js";
import { hasTechUplink } from "./terrainOps.js";
import { evacuateGarrison, unloadTransport } from "./garrison.js";
import { initTeamplay } from "./teamplay.js";
import { initEnvironment, spawnSalvageWreck, igniteForestAround } from "./environment.js";
import { initChronicle, onUnitPromoted, onComradeFallen, onCombatKillBond } from "./chronicle.js";
import { initObjectives } from "./battleObjectives.js";
import {
  isHarvester,
  isCommandHub,
  isDeployer,
  isRefinery,
  isVehicleProducer,
  isVolatilePowerPlant,
  isFieldHospital,
  isTechUplink,
  isOilDerrick,
  isIncomeLandmark,
  isCapturableLandmark,
  isRiftHero,
  isCrashHazardUnit,
  pickGroupVoiceClass,
} from "../data/entityTraits.js";
import { createEventBus } from "../engine/eventBus.js";
import { createRedAlertCommands } from "./commandHandlers.js";
import { createWorldTickPipeline } from "./worldPipeline.js";
import * as prod from "./production.js";
import * as orders from "./unitOrders.js";
import { createSimQueries } from "./simQueries.js";

export class World {
  constructor(seed = 12345, seats, opts = {}) {
    const { allowMultiHuman = false, localSide = null, spectate = false } = opts;
    this.nextId = 1; // 索敌初始相位依赖 ID，同种子重开不能受上一局影响。
    this.w = MAP_W; this.h = MAP_H;
    this.tiles = new Uint8Array(MAP_W * MAP_H);
    this.terrainVersion = 0;
    this.ore = new Uint16Array(MAP_W * MAP_H);
    this.bgrid = new Int32Array(MAP_W * MAP_H).fill(-1); // 建筑占位
    this.entities = new Map();
    this.projectiles = [];
    this.fx = [];       // 渲染特效（渲染层消费后自行衰减）
    this.events = [];   // 音效事件（main 每帧清空）
    this.messages = []; // 文字提示（UI 消费）
    this.seats = resolveSeats(seats, { allowMultiHuman });
    this.sideIds = this.seats.map(seat => seat.side);
    this.sides = Object.fromEntries(this.seats.map(seat => [seat.side, seat]));
    this.teams = [...new Set(this.seats.map(seat => seat.teamSide))];
    this.multiHuman = allowMultiHuman || this.seats.filter(seat => seat.role === 'human').length > 1;
    const defaultHuman = this.sides.player.role === 'human' ? 'player' : null;
    this.humanSide = spectate
      ? null
      : (localSide && this.sides[localSide]
        ? (this.sides[localSide].role === 'human' ? localSide : null)
        : defaultHuman);
    this.spectating = spectate || !this.humanSide;
    this.eliminated = new Set();
    this.standardDuel = this.seats.length === 2 && this.seats[0].role === 'human'
      && this.seats.every(seat => !seat.spawn);
    this.credits = this.perSide(() => ECON.startCredits);
    this.power = this.perSide(() => ({ supply: 0, demand: 0, low: false }));
    this.productionLines = this.perSide(() => ({ barracks: 0, factory: 0 }));
    this.fog = new Uint8Array(MAP_W * MAP_H); // 0 未见 1 探索 2 可见（玩家视角）
    this.visionMask = new Uint8Array(this.fog.length);
    this.fogVersion = 0;
    this.alerts = [];   // 受击警报点（小地图红点ping + AI 防守），UI 消费
    this.stats = this.perSide(() => ({
      kills: 0, lost: 0, built: 0, spent: 0, mined: 0, superFired: 0, killsValue: 0,
      flankCrits: 0, shatters: 0, interrupts: 0, retreats: 0, suppressions: 0,
    }));
    this.upgrades = this.perSide(() => ({ fire: 1, armor: 1, barmor: 1, speed: 1, mine: 1, owned: new Set(), wf: {} }));
    this.tickCount = 0;
    this.winner = null;
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.superCd = this.perSide(() => 0);
    this.subFaction = {};                   // V51 战前六大战术师子阵营特化
    this.doctrineCd = this.perSide(() => 0);     // V208 子阵营专属战地主动协议冷却
    this.doctrineActive = this.perSide(() => 0); // V208 子阵营协议持续读秒
    this.autoMacro = this.perSide(() => false); // V51 可选智能后勤副官（自动补电/补矿车）
    this.mutators = [];                     // V98 自定义遭遇战变异规则
    this.prodSpeedMul = 1;                  // V98 极速军工倍率
    this.mutatorDmgMul = 1;                 // V98 高杀伤倍率
    this.noSuperweapons = false;            // V98 禁用超武标记
    this.overdrivePhase = false;            // V51 经典模式 7:00 决战破局时刻
    this._pathOps = 0;                      // V51 每帧寻路预算计数（防止大波次卡帧尖峰）
    this.strikes = [];                      // 进行中的超武打击 {x, y, t, side, kind}
    this.fallouts = [];                     // 红军战术核弹残留辐射区
    this.craters = [];                      // V81 弹坑战术掩体列表（重炮/空袭/超武爆炸留存，供步兵伏入减伤抗压）
    this.timeline = [];                     // PR #34 战后复盘时间轴采样（每 10s 记录各队现役军力/采矿/击毁价值）
    this.buildLog = [];                     // V121 科技攀升与建造时序里程碑日志（战后双方 Build Order 复盘对比）
    this.combatLog = [];                    // Agent Arena V2 确定性战报事件环形队列（按迷雾严格过滤）
    this._deadPos = new Map();              // 阵亡目标最后坐标缓存（供 attack 目标刚爆时自动降级 attackmove）
    initPowers(this);
    initMines(this);
    initRewards(this);
    initTeamplay(this);
    initEnvironment(this);
    initChronicle(this);
    initObjectives(this);
    this.commands = createRedAlertCommands();
    this.pipeline = createWorldTickPipeline();
    this.bus = createEventBus({ maxHistory: 64 });
    this.queries = createSimQueries(this);
  }

  recordCombatEvent(ev) {
    if (!ev) return;
    this.combatLog.push({ tick: this.tickCount, ...ev });
    if (this.combatLog.length > 48) this.combatLog.splice(0, this.combatLog.length - 48);
  }

  // V121: 记录战局科技攀升与核心设施建造里程碑（每阵营每类仅记首次，最多 48 条，100% 确定性）
  recordBuildMilestone(side, item, kind = 'building') {
    if (!this.sides?.[side] || this.tickCount <= 0 || this.buildLog.length >= 48) return false;
    if (this.buildLog.some(m => m.side === side && m.item === item)) return false;
    this.buildLog.push({ tick: this.tickCount, side, item, kind });
    return true;
  }

  // ---------- 基础查询 ----------
  perSide(create) { return Object.fromEntries(this.sideIds.map(side => [side, create(side)])); }
  teamOf(side) { return this.sides[side]?.teamSide ?? side; }
  allied(side, other) { return side === other || this.teamOf(side) === this.teamOf(other); }
  hostile(side, other) { return other !== 'neutral' && !this.allied(side, other); }
  paint(side) { return this.sides[side]?.color ?? side; }
  get localSide() { return this.humanSide || this.seats[0]?.side || 'player'; }
  isHumanSeat(side) { return this.sides[side]?.role === 'human'; }
  get observing() { return this.spectating || (this.humanSide ? this.eliminated.has(this.humanSide) : true); }

  opponents(side, kind = null) {
    const result = [];
    for (const entity of this.entities.values()) {
      if (!entity.dead && (!kind || entity.kind === kind) && this.hostile(side, entity.side)) result.push(entity);
    }
    return result;
  }

  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[this.idx(tx, ty)] : T.ROCK; }
  getObserverVisionGrid(side) {
    return getObserverVisionGrid(this, side);
  }
  fogAt(side, tx, ty) {
    if (!this.inBounds(tx, ty)) return 0;
    if (hasFullVision(this)) return 2;
    const pov = side || this.localSide;
    if ((this.spectating || this.replaying) && this.observerVision && this.sides?.[this.observerVision]) {
      return getObserverVisionGrid(this, this.observerVision)[this.idx(tx, ty)];
    }
    if (!pov || pov === this.localSide) return this.fog[this.idx(tx, ty)];
    return getObserverVisionGrid(this, pov)[this.idx(tx, ty)];
  }
  isEntityVisible(entity) {
    return visibleToPlayer(this, entity);
  }
  isBlocked(tx, ty, amphibious = false) {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    if (this.bgrid[i] !== -1) return true;
    const tile = this.tiles[i];
    if (amphibious && tile === T.WATER) return false;
    return !PASSABLE[tile];
  }
  buildingAt(tx, ty) {
    if (!this.inBounds(tx, ty)) return null;
    const id = this.bgrid[this.idx(tx, ty)];
    return id >= 0 ? this.entities.get(id) : null;
  }
  unitDef(e) { return UNITS[e.type]; }
  buildingDef(e) { return BUILDINGS[e.type]; }
  defOf(e) { return e.kind === 'unit' ? UNITS[e.type] : BUILDINGS[e.type]; }

  // 单位到建筑 footprint 边缘的距离
  distToBuilding(u, b) {
    const dx = Math.max(b.tx - u.x, u.x - (b.tx + b.w), 0);
    const dy = Math.max(b.ty - u.y, u.y - (b.ty + b.h), 0);
    return Math.hypot(dx, dy);
  }

  buildingsOf(side) {
    const out = [];
    for (const e of this.entities.values()) if (e.kind === 'building' && e.side === side && !e.dead) out.push(e);
    return out;
  }
  unitsOf(side) {
    const out = [];
    for (const e of this.entities.values()) if (e.kind === 'unit' && e.side === side && !e.dead) out.push(e);
    return out;
  }

  // ---------- 实体管理 ----------
  addUnit(side, type, x, y) {
    const def = UNITS[type];
    const amp = !!def.amphibious;
    // 落点被挡时吸附到最近可通行格（两栖登陆艇允许水面落点）
    if (!def.fly && this.isBlocked(Math.floor(x), Math.floor(y), amp)) {
      const alt = nearestOpen(this, Math.floor(x), Math.floor(y), 4, amp);
      if (alt) { x = alt.x + 0.5; y = alt.y + 0.5; }
    }
    const heavyHpMul = (!def.fly && def.armor === 'heavy') ? (this.subFaction?.[side]?.heavyHpMul || 1) : 1;
    const pvpUnitMul = this.multiHuman
      ? (def.harvester ? 1.35 : (def.side === 'player' && def.armor === 'heavy' && !def.fly && def.prereq?.includes('radar') && def.hp <= 420 ? 1.15 : 1))
      : 1;
    const swarmDroneMul = (side === 'player' && this.survivalMods?.swarmSet >= 2 && (type === 'ghost' || type === 'reaper')) ? 1.35 : 1;
    const dailyHpMul = (side === 'player' && this.playerUnitHpMul && this.playerUnitHpMul !== 1) ? this.playerUnitHpMul : 1;
    const baseHp = Math.max(30, Math.round(def.hp * heavyHpMul * pvpUnitMul * swarmDroneMul * dailyHpMul));
    const u = {
      id: this.nextId++, side, kind: 'unit', type, x, y,
      hp: baseHp, maxHp: baseHp, dir: -Math.PI / 2,
      speed: def.speed, sight: def.sight, weapon: def.weapon,
      path: null, pathi: 0, order: { type: 'idle' },
      cooldown: 0, scanCd: (this.nextId * 7) % 10, repathCd: 0,
      targetId: null, load: 0, flash: 0,
      level: 0, xp: 0, dmgMul: 1, // 老兵等级（0=新兵 Lv1）
      bornTick: this.tickCount, kills: 0, // 个人服役履历（零随机数消耗，供战地呼号与故事展现）
    };
    if (def.harvester) u.order = { type: 'harvest' };
    const initShield = UNIT_SKILLS[type]?.maxShield || 0;
    if (initShield > 0) {
      u.shield = initShield;
      u.maxShield = initShield;
      u.lastHitTick = -999;
    }
    this.entities.set(u.id, u);
    indexEntity(this, u);
    // 敌方终极单位/Boss 首度登场触发战场红警事件（每局每种单位仅播报一次）
    if (this.tickCount > 0 && (type === 'kirov' || type === 'apoc' || type === 'carrier' || type === 'titan' || type === 'vanguard' || type === 'volkov')) {
      this.recordBuildMilestone(side, type, 'unit');
    }
    if (this.tickCount > 10 && this.hostile(this.humanSide, side)
      && (type === 'kirov' || type === 'apoc' || type === 'carrier' || type === 'titan' || type === 'gunship')) {
      this._bossAlerted ??= new Set();
      if (!this._bossAlerted.has(type)) {
        this._bossAlerted.add(type);
        this.events.push({ type: 'bossAlert', unitType: type, side, x, y });
      }
    }
    if (this.aceMania && u.weapon && !def.harvester && !def.deploys && (u.level || 0) === 0) {
      const mul = this.xpBonusMul?.[side] || 1;
      this.addXp(u, Math.ceil(VET.thresholds[0] / mul));
    }
    return u;
  }

  addBuilding(side, type, tx, ty) {
    const def = BUILDINGS[type];
    const pvpHpMul = (this.multiHuman && !def.neutral) ? (def.defense ? 1.55 : 1.45) : 1;
    const chainDefMul = (side === 'player' && def.weapon && this.survivalMods?.chainSet >= 1) ? 1.15 : 1;
    const maxHp = Math.round(def.hp * pvpHpMul * chainDefMul);
    const b = {
      id: this.nextId++, side, kind: 'building', type, tx, ty, w: def.w, h: def.h,
      x: tx + def.w / 2, y: ty + def.h / 2,
      hp: maxHp, maxHp, sight: def.sight, weapon: def.weapon,
      queue: [], progress: 0, rally: null, cooldown: 0, scanCd: 0, flash: 0,
    };
    this.entities.set(b.id, b);
    indexEntity(this, b);
    if (isTechUplink(b) && this._spatial) this._spatial.uplinkDirty = true;
    for (let dy = 0; dy < def.h; dy++)
      for (let dx = 0; dx < def.w; dx++)
        this.bgrid[this.idx(tx + dx, ty + dy)] = b.id;
    if (this.stats[side]) this.stats[side].built++;
    if (this.tickCount > 0 && this.sides?.[side]) {
      if (type === 'yard') {
        if (this.buildingsOf(side).filter(x => isCommandHub(x)).length >= 2) this.recordBuildMilestone(side, 'expansion', 'building');
      } else if (type === 'refinery') {
        const refs = this.buildingsOf(side).filter(x => isRefinery(x)).length;
        if (refs >= 2) this.recordBuildMilestone(side, 'refinery2', 'building');
      } else if (['barracks', 'factory', 'radar', 'npower', 'prism_tower', 'tesla'].includes(type)) {
        this.recordBuildMilestone(side, type, 'building');
      }
    }
    return b;
  }

  // 击杀奖励：来源单位积攒经验并晋升（火力 +15%/级，耐久 +20%/级；silent=true 用于跨幕老兵归位避免第0帧刷屏）
  addXp(u, gain, opts = null) {
    if (!u || u.dead || u.kind !== 'unit' || !u.weapon) return;
    if (isHarvester(u) || isDeployer(u)) return;
    const silent = !!opts?.silent;
    u.xp += silent ? Math.round(gain) : Math.round(gain * (this.xpBonusMul?.[u.side] || 1));
    const prevLevel = u.level;
    while (u.level < VET.thresholds.length && u.xp >= VET.thresholds[u.level]) {
      u.level++;
      u.dmgMul = 1 + u.level * (this.multiHuman ? 0.12 : VET.dmgPerLevel);
      const bonus = this.multiHuman
        ? Math.round((UNITS[u.type]?.hp || u.maxHp) * 0.12)
        : (u.maxHp * VET.hpPerLevel);
      u.maxHp += bonus;
      // 经典红警晋升瞬间回血红利（Lv1 +25% / Lv2 王牌 +45% + 满护盾），鼓励保住老兵精锐
      const promoteHeal = Math.round(u.maxHp * (u.level >= 2 ? 0.45 : 0.25));
      u.hp = Math.min(u.maxHp, u.hp + bonus + promoteHeal);
      if (u.level >= 2 && u.maxShield > 0) u.shield = u.maxShield;
      if (!silent) u.flash = 10; // 晋升瞬间模型闪白（渲染层复用受击闪白，更长的窗口）
    }
    if (u.level > prevLevel && !silent) {
      this.fx.push({ type: 'promote', x: u.x, y: u.y, level: u.level, side: u.side, ttl: 30, max: 30 });
      this.events.push({ type: 'promote', x: u.x, y: u.y, level: u.level, unitType: u.type, side: u.side });
      if (u.side === this.humanSide) {
        const rank = u.level >= 2 ? 'Lv3 精英王牌' : `老兵（Lv${u.level + 1}）`;
        this.messages.push({ side: 'player', text: `★ ${UNITS[u.type].name} 晋升为 ${rank}！`, ttl: 150 });
      }
      onUnitPromoted(this, u);
    }
  }

  // 受击警报：玩家侧弹警报消息/小地图红点；双方都记录供 AI 防守判读
  // 矿车被打：丢下矿石逃向最近精炼厂（经典 RTS 保矿车行为）
  onDamaged(target, src) {
    if (src && this.allied(src.side, target.side)) return;
    target.lastHitTick = this.tickCount;
    if (target.hp > 0) maybeTriggerLastStand(this, target, src);
    if (target.kind === 'unit' && isHarvester(target) && src && !target.dead) {
      if ((target.fleeCd ?? 0) <= this.tickCount) {
        target.fleeCd = this.tickCount + 60;
        let best = null, bestD = Infinity, fallback = null, fallbackD = Infinity;
        for (const b of this.entities.values()) {
          if (b.kind !== 'building' || b.side !== target.side || b.dead) continue;
          if (!this.buildingDef(b).refinery) continue;
          const d = dist(target.x, target.y, b.x, b.y);
          if (!b.poweredOff) {
            if (d < bestD) { bestD = d; best = b; }
          } else if (d < fallbackD) {
            fallbackD = d; fallback = b;
          }
        }
        const refuge = best || fallback;
        if (refuge) {
          const prevH = target.harvest || {};
          // 仅向在线精炼厂执行 toRefinery（断电精炼厂仅做安全撤退坐标，绝不卡死在火力下循环重选！）
          if ((target.load || 0) > 0 && best) {
            target.harvest = { ...prevH, state: 'toRefinery', refId: best.id, timer: 0 };
            target.order = { type: 'harvest' };
            this.setPath(target, best.x, best.y);
          } else {
            target.oq = [];
            target.harvest = { ...prevH, state: 'idle', timer: 0 };
            target.order = { type: 'move', x: refuge.x, y: refuge.y };
            this.setPath(target, refuge.x, refuge.y);
          }
          target.targetId = null;
        }
      }
    }
    this.alerts.push({ x: target.x, y: target.y, ttl: 75, max: 75, side: target.side });
    // V94: 隐身单位（狙击手/幻影坦克）偷袭留痕，供 AI 触发卫星扫描反隐与快反侦察清剿（纯确定性，无作弊视野）
    if (src && src.kind === 'unit' && UNITS[src.type]?.stealth) {
      this.lastStealthAlert ??= {};
      this.lastStealthAlert[target.side] = { x: src.x, y: src.y, tick: this.tickCount };
    }
    if (target.side !== this.humanSide) return;
    if (this.tickCount - (this.lastAlarmTick ?? -999) < 110) return;
    this.lastAlarmTick = this.tickCount;
    const isBase = target.kind === 'building';
    this.messages.push({ side: 'player', text: isBase ? '警告：基地遭到攻击！' : '警告：我方部队遭到攻击！', ttl: 120 });
    this.events.push({ type: 'underAttack', isBase, x: target.x, y: target.y });
  }

  killEntity(e, killer = null) {
    if (e.dead) return;
    e.dead = true;
    if (this.rift?.pilots[e.side]?.unit === e) {
      this.rift.pilots[e.side] = { respawnAt: this.tickCount + RIFT.respawn };
    }
    if (e.kind === 'building') {
      if (isTechUplink(e) && this._spatial) this._spatial.uplinkDirty = true;
      if (e.garrison?.length) evacuateGarrison(this, e.side, e, true);
      this.discardProduction(e);
      for (let dy = 0; dy < e.h; dy++)
        for (let dx = 0; dx < e.w; dx++)
          this.bgrid[this.idx(e.tx + dx, e.ty + dy)] = -1;
    } else if (e.cargo?.length) {
      unloadTransport(this, e.side, e, true);
    }
    this.entities.delete(e.id);
    const fly = e.kind === 'unit' && UNITS[e.type]?.fly;
    const isNuke = e.kind === 'building' && isVolatilePowerPlant(e); // 核电站殉爆：核爆级特效
    const heavy = e.kind === 'unit' && !fly && !UNITS[e.type]?.inf
      && ['cheetah', 'tyrant', 'titan', 'apoc', 'prism', 'aurora', 'mlrs', 'longsword'].includes(e.type);
    const r = e.kind === 'building' ? Math.max(e.w, e.h) * (isNuke ? 1.5 : 0.8) : fly ? 1.1 : 0.6;
    this.fx.push({
      type: 'boom', x: e.x, y: e.y, r, ttl: 16, max: 16,
      alt: fly ? (e.alt ?? 2.2) : 0, nuke: isNuke, shake: isNuke ? 1.2 : undefined,
      bw: e.kind === 'building' ? e.w : 0, bh: e.kind === 'building' ? e.h : 0,
    });
    const isEpic = (e.kind === 'unit' && ['titan', 'apoc', 'kirov', 'carrier', 'prism'].includes(e.type))
      || (e.kind === 'building' && (isCommandHub(e) || isVolatilePowerPlant(e)));
    const isHvKill = (e.kind === 'unit' && ((e.level || 0) >= 2 || ['vanguard', 'volkov', 'falcon', 'titan', 'apoc', 'kirov', 'gunship', 'carrier', 'mcv'].includes(e.type)))
      || (e.kind === 'building' && ['yard', 'factory', 'radar', 'npower'].includes(e.type));
    if (isHvKill) {
      this.events.push({
        type: 'hvKill',
        kind: e.kind,
        victimType: e.type,
        victimSide: e.side,
        victimLevel: e.level || 0,
        killerSide: killer?.side || null,
        x: e.x,
        y: e.y,
      });
    }
    const boomKind = isNuke ? 'nuke' : e.kind === 'building' ? 'building' : fly ? 'air' : heavy ? 'heavyTank' : 'unit';
    this.events.push({ type: 'boom', big: e.kind === 'building' || fly || heavy, epic: isEpic, kind: boomKind, x: e.x, y: e.y });
    if (isEpic) {
      this.fx.push({ type: 'shatter', x: e.x, y: e.y, r: e.kind === 'building' ? Math.max(e.w, e.h) * 0.85 : 1.35, side: e.side, ttl: 42, max: 42 });
    }
    // 地面载具留下可打捞实体残骸（避免与旧 wreck 叠放）+ 炮塔殉爆飞天演出；基洛夫坠毁引发二次巨爆
    const salvagedWreck = spawnSalvageWreck(this, e);
    if (e.kind === 'unit' && !fly && !UNITS[e.type]?.inf) {
      if (!salvagedWreck) this.fx.push({ type: 'wreck', x: e.x, y: e.y, ttl: 600, max: 600, heavy });
      if (heavy) this.fx.push({ type: 'turretPop', x: e.x, y: e.y, side: e.side, unitType: e.type, ttl: 58, max: 58 });
    }
    onComradeFallen(this, e);
    if (isCrashHazardUnit(e)) {
      this.fx.push({ type: 'kirovCrash', x: e.x, y: e.y, r: UNIT_SKILLS.kirov.crashRadius, ttl: 34, max: 34 });
      splashDamage(this, e.x, e.y, { dmg: UNIT_SKILLS.kirov.crashDmg, dtype: 'shell', splash: UNIT_SKILLS.kirov.crashRadius }, { side: e.side, dead: false, id: -1 }, e.side);
    } else if (fly && e.type !== 'drone') {
      // V219: 战机/炮艇/航母/白隼击落后进入翻滚冒烟坠毁轨道
      this.fx.push({
        type: 'airCrash',
        x: e.x,
        y: e.y,
        alt: e.alt ?? 2.2,
        dir: e.dir || 0,
        unitType: e.type,
        side: e.side,
        heavy: ['carrier', 'gunship'].includes(e.type),
        ttl: 34,
        max: 34,
      });
    }
    // PR #31 战地油料弹药堆殉爆：先给邻近油料堆装填 0.2s 骨牌连锁引信，再释放无差别热压冲击波 + 引燃林火
    if (e.kind === 'building' && BUILDINGS[e.type]?.explosiveTrap) {
      const fdef = BUILDINGS[e.type];
      const chain = (e._chainDepth || 0) > 0;
      const blastR = fdef.blastRadius || 4.2;
      for (const other of this.entities.values()) {
        if (other.dead || other.kind !== 'building' || !BUILDINGS[other.type]?.explosiveTrap) continue;
        if (other._chainFuse > 0) continue;
        if (dist(e.x, e.y, other.x, other.y) <= 5.6) {
          other._chainFuse = 6;
          other._chainKillerId = killer?.id ?? null;
          other._chainKillerSide = killer?.side ?? null;
          other._chainDepth = (e._chainDepth || 0) + 1;
        }
      }
      const blastMul = 1 + Math.min(3, e._chainDepth || 0) * 0.25;
      splashDamage(this, e.x, e.y, { dmg: Math.round((fdef.blastDmg || 270) * blastMul), dtype: 'shell', splash: blastR }, killer, null);
      igniteForestAround(this, e.x, e.y, blastR + 0.6, killer?.side || null);
      if (chain && (!killer || killer.side === this.humanSide || this.spectating)) {
        this.fx.push({ type: 'text', text: `🔥 连环殉爆 ×${(e._chainDepth || 1) + 1}!`, color: '#ff8a3d', x: e.x, y: e.y - 1.2, ttl: 72, max: 72 });
      }
      this.fx.push({ type: 'fuelBlast', x: e.x, y: e.y, r: blastR, chain, side: killer?.side || null, ttl: 28, max: 28 });
      this.events.push({ type: 'fuelBlast', x: e.x, y: e.y, chain, side: killer?.side || null });
    }
    // 战报与经验（V203: 支持指挥官支援技能代理对象 { side, dead: false, id: -1 }，Boss 被 EMP 打断击杀亦正常计入击杀/赏金/成就）
    if (e.kind === 'unit') this.stats[e.side].lost++;
    this._deadPos.set(e.id, { x: e.x, y: e.y, tick: this.tickCount });
    if (this._deadPos.size > 160) {
      const oldest = this._deadPos.keys().next().value;
      if (oldest !== undefined) this._deadPos.delete(oldest);
    }
    this.recordCombatEvent({
      kind: 'kill',
      killerSide: killer?.side || null,
      killerType: killer?.type || null,
      killerKills: (killer?.kills || 0) + 1,
      killerViewerId: killer?.viewerOwner?.viewerId || null,
      killerViewerName: killer?.viewerOwner?.name || null,
      victimSide: e.side,
      victimKind: e.kind,
      victimType: e.type,
      victimId: e.id,
      victimViewerId: e.viewerOwner?.viewerId || null,
      victimViewerName: e.viewerOwner?.name || null,
      x: Math.round(e.x * 10) / 10,
      y: Math.round(e.y * 10) / 10,
      cost: this.defOf(e)?.cost || 0,
    });
    if (killer && !killer.dead && this.hostile(killer.side, e.side)) {
      this.stats[killer.side].kills++;
      this.stats[killer.side].killsValue += this.defOf(e).cost || 0; // 击毁价值：战果质量维度
      if (killer.side === this.humanSide) this.events.push({ type: 'killConfirm' });
      const realActor = killer.id != null && killer.id >= 0;
      if (realActor) {
        killer.kills = (killer.kills || 0) + 1;
        const def = this.defOf(e);
        this.addXp(killer, Math.round((def.cost || 300) * 0.3 + (e.maxHp || 100) * 0.35));
        if (killer.kind === 'unit' && (killer.kills === 5 || killer.kills === 10)) {
          this.recordCombatEvent({
            kind: 'killSpree',
            side: killer.side,
            unitType: killer.type,
            kills: killer.kills,
            x: Math.round(killer.x * 10) / 10,
            y: Math.round(killer.y * 10) / 10,
          });
          if (killer.side === this.humanSide || this.observing) {
            const label = killer.kills >= 10 ? '👑 10连斩战神!' : '🔥 5连斩狂暴!';
            this.fx.push({ type: 'text', text: label, color: killer.kills >= 10 ? '#ffe066' : '#ff944d', x: killer.x, y: killer.y - 1.35, ttl: 95, max: 95 });
          }
        }
      }
      awardAceBounty(this, e, killer);
      if (realActor) onCombatKillBond(this, killer, e);
      if (this.rift) onRiftKill(this, e, killer);
      onRewardKill(this, e, killer);
    }
    onSurvivalKill(this, e, killer);
  }

  // 事件音色提示：队伍里含载具 → 低音确认（听声辨部队）
  idsHeavy(ids) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (u?.kind === 'unit' && !UNITS[u.type]?.inf) return true;
    }
    return false;
  }

  idsVoiceClass(ids) {
    const units = [];
    for (const id of ids) {
      const u = this.entities.get(id);
      if (u?.kind === 'unit' && !u.dead) units.push(u);
    }
    return pickGroupVoiceClass(units, u => UNITS[u.type]);
  }


  // ---------- 命令路由（L2 CommandRegistry） ----------
  issueCommand(side, cmd) {
    if (this.winner || !Object.hasOwn(this.sides, side) || this.eliminated.has(side)) return false;
    const res = this.commands.dispatch(this, side, cmd);
    if (res.handled) {
      this.bus?.emit("command:executed", { side, type: cmd.type, result: res.result });
      return res.result;
    }
    return undefined;
  }

  // ---------- 生产 / 建造 / 电网子系统委托（src/sim/production.js） ----------
  missingPrereq(side, def, buildings = this.buildingsOf(side)) { return prod.missingPrereq(this, side, def, buildings); }
  hasPrereq(side, def) { return prod.hasPrereq(this, side, def); }
  pickBestProducer(side, item, buildings = this.buildingsOf(side)) { return prod.pickBestProducer(this, side, item, buildings); }
  hasUnitTypeAnywhere(side, type) { return prod.hasUnitTypeAnywhere(this, side, type); }
  canProduce(side, item, buildings = this.buildingsOf(side)) { return prod.canProduce(this, side, item, buildings); }
  cmdProduce(side, item, n = 1) { return prod.cmdProduce(this, side, item, n); }
  refundProduction(side, item) { return prod.refundProduction(this, side, item); }
  discardProduction(building) { return prod.discardProduction(this, building); }
  cmdCancel(side, item, count = 1, buildingId = null) { return prod.cmdCancel(this, side, item, count, buildingId); }
  cmdPrioritizeQueue(side, buildingId, index) { return prod.cmdPrioritizeQueue(this, side, buildingId, index); }
  canPlace(side, btype, tx, ty, buildings = null) { return prod.canPlace(this, side, btype, tx, ty, buildings); }
  inBuildRange(side, btype, tx, ty, buildings = null) { return prod.inBuildRange(this, side, btype, tx, ty, buildings); }
  unitsInFootprint(tx, ty, w, h) { return prod.unitsInFootprint(this, tx, ty, w, h); }
  cmdPlaceNearBase(side, zone = 'auto') { return prod.cmdPlaceNearBase(this, side, zone); }
  defaultRally(building) { return prod.defaultRally(this, building); }
  cmdPlace(side, tx, ty) { return prod.cmdPlace(this, side, tx, ty); }
  cmdCancelPlace(side) { return prod.cmdCancelPlace(this, side); }
  cmdToggleLoop(side, ids) { return prod.cmdToggleLoop(this, side, ids); }
  cmdTogglePower(side, ids) { return prod.cmdTogglePower(this, side, ids); }
  cmdToggleHoldProd(side, ids) { return prod.cmdToggleHoldProd(this, side, ids); }
  cmdShedPower(side) { return prod.cmdShedPower(this, side); }
  cmdRepairBuilding(side, id) { return prod.cmdRepairBuilding(this, side, id); }
  cmdRepairAll(side, forceOn = false) { return prod.cmdRepairAll(this, side, forceOn); }
  refundQueuedProduction(side, building) { return prod.refundQueuedProduction(this, side, building); }
  cmdSell(side, id) { return prod.cmdSell(this, side, id); }
  cmdSellMany(side, ids) { return prod.cmdSellMany(this, side, ids); }
  spawnUnitNear(side, type, building) { return prod.spawnUnitNear(this, side, type, building); }
  unitAtTile(tx, ty) { return prod.unitAtTile(this, tx, ty); }
  updateProduction(b, lines) { return prod.updateProduction(this, b, lines); }

  // ---------- 战术指令 / 移动 / 占领子系统委托（src/sim/unitOrders.js） ----------
  cmdMove(side, ids, x, y, mode, queued = false, offs = orders.groupOffsets(ids.length), matchSpeed = false) {
    return orders.cmdMove(this, side, ids, x, y, mode, queued, offs, matchSpeed);
  }
  cmdFormation(side, ids, x0, y0, x1, y1, mode = "move", arc = false, queued = false, matchSpeed = false) {
    return orders.cmdFormation(this, side, ids, x0, y0, x1, y1, mode, arc, queued, matchSpeed);
  }
  queueOrder(u, order) { return orders.queueOrder(this, u, order); }
  popQueued(u) { return orders.popQueued(this, u); }
  cmdPatrol(side, ids, x, y, queued = false) { return orders.cmdPatrol(this, side, ids, x, y, queued); }
  cmdToggleHoldFire(side, ids) { return orders.cmdToggleHoldFire(this, side, ids); }
  cmdHold(side, ids, queued = false) { return orders.cmdHold(this, side, ids, queued); }
  cmdEscort(side, ids, targetId, queued = false) { return orders.cmdEscort(this, side, ids, targetId, queued); }
  cmdReturnOre(side, ids, refineryId = null) { return orders.cmdReturnOre(this, side, ids, refineryId); }
  cmdCallEscort(side, targetId, maxEscorts = 2) { return orders.cmdCallEscort(this, side, targetId, maxEscorts); }
  cmdAttack(side, ids, targetId, queued = false) { return orders.cmdAttack(this, side, ids, targetId, queued); }
  cmdTurretFocus(side, ids, targetId) { return orders.cmdTurretFocus(this, side, ids, targetId); }
  cmdForceFire(side, ids, x, y, queued = false) { return orders.cmdForceFire(this, side, ids, x, y, queued); }
  cmdAttackBridge(side, ids, bridgeId, queued = false) { return orders.cmdAttackBridge(this, side, ids, bridgeId, queued); }
  cmdHarvest(side, ids, x, y, queued = false) { return orders.cmdHarvest(this, side, ids, x, y, queued); }
  cmdCapture(side, ids, targetId, queued = false) { return orders.cmdCapture(this, side, ids, targetId, queued); }
  cmdFieldRepair(side, ids, targetId, queued = false) { return orders.cmdFieldRepair(this, side, ids, targetId, queued); }
  cmdGarrison(side, ids, targetId, queued = false) { return orders.cmdGarrison(this, side, ids, targetId, queued); }
  cmdEmbark(side, ids, targetId, queued = false) { return orders.cmdEmbark(this, side, ids, targetId, queued); }
  cmdUnloadOne(side, id, index) { return orders.cmdUnloadOne(this, side, id, index); }
  cmdEvacuate(side, ids) { return orders.cmdEvacuate(this, side, ids); }
  cmdDeploy(side, ids) { return orders.cmdDeploy(this, side, ids); }
  cmdStop(side, ids) { return orders.cmdStop(this, side, ids); }
  cmdUnloadAt(side, ids, x, y, queued = false) { return orders.cmdUnloadAt(this, side, ids, x, y, queued); }
  cmdClearRally(side, id) { return orders.cmdClearRally(this, side, id); }
  cmdRally(side, id, x, y, attackMove = false, followId = null, oreRally = false) {
    return orders.cmdRally(this, side, id, x, y, attackMove, followId, oreRally);
  }
  separateUnits() { return orders.separateUnits(this); }
  setPath(u, x, y, snap = true) { return orders.setPath(this, u, x, y, snap); }
  updatePatrol(u) { return orders.updatePatrol(this, u); }
  updateStance(u) { return orders.updateStance(this, u); }
  updateEscort(u) { return orders.updateEscort(this, u); }
  arriveAdvance(u) { return orders.arriveAdvance(this, u); }
  updateMovement(u) { return orders.updateMovement(this, u); }
  updateFieldRepair(u) { return orders.updateFieldRepair(this, u); }
  updateCapture(u) { return orders.updateCapture(this, u); }

  // 超级武器双阵营分化：蓝军「天基离子炮」（螺旋汇聚光柱+EMP瘫痪） / 红军「战术核导弹」（3D蘑菇云+12s辐射区）
  cmdSuper(side, x, y) {
    if (this.noSuperweapons) {
      if (side === this.humanSide) { this.messages.push({ side, text: '本局已启用「禁用超武」变异规则', ttl: 90 }); this.events.push({ type: 'error' }); }
      return false;
    }
    if (!this.upgrades[side]?.owned.has('super')) return false;
    const isNuke = this.sides[side]?.faction === 'enemy';
    const label = isNuke ? '战术核导弹' : '天基离子炮';
    if ((this.superCd[side] ?? 0) > 0) {
      if (side === this.humanSide) { this.messages.push({ side, text: `${label}充能中`, ttl: 60 }); this.events.push({ type: 'error' }); }
      return false;
    }
    x = clamp(x, 1, this.w - 1); y = clamp(y, 1, this.h - 1);
    const kind = isNuke ? 'nuke' : 'ion';
    const cdScale = (this.cdMul?.[side] ?? 1)
      * (this.superCdMul ?? 1)
      * (this.subFaction?.[side]?.superCdMul ?? 1)
      * (hasTechUplink(this, side) ? TERRAIN_RULES.uplink.cdMul : 1);
    this.superCd[side] = Math.max(150, Math.round(ECON.super.cooldown * cdScale));
    if (this.stats[side]) this.stats[side].superFired++; // 超武发射次数战报
    this.fx.push({ type: isNuke ? 'nukeAim' : 'ionAim', x, y, ttl: ECON.super.delay, max: ECON.super.delay, side });
    this.strikes.push({ x, y, t: ECON.super.delay, max: ECON.super.delay, side, kind });
    this.events.push({ type: 'superLaunch', kind, side, x, y });
    if (side === this.humanSide) this.messages.push({ side, text: `${label}已锁定目标！`, ttl: 100 });
    else if (!this.observing && this.hostile(this.localSide, side)) {
      this.messages.push({ side: this.localSide, text: `⚠ 侦测到敌方${label}发射！立即疏散部队！`, ttl: 150 });
      this.events.push({ type: 'underAttack', x, y });
      this.strikeAlarm = { x, y, ttl: ECON.super.delay, kind };
    }
    return true;
  }

  updateStrikes() {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      if (!this.observing && this.hostile(this.localSide, s.side) && s.t > 0 && s.t % 12 === 0) this.events.push({ type: 'siren', x: s.x, y: s.y });
      if (--s.t > 0) continue;
      this.strikes.splice(i, 1);
      splashDamage(this, s.x, s.y, { dmg: ECON.super.dmg, dtype: 'shell', splash: ECON.super.radius }, { side: s.side, dead: false, id: -1 });
      if (s.kind === 'nuke') {
        this.fallouts.push({ side: s.side, x: s.x, y: s.y, r: ECON.nukeFallout.radius, ttl: ECON.nukeFallout.duration, max: ECON.nukeFallout.duration });
        this.fx.push({ type: 'nukeHit', x: s.x, y: s.y, r: 4.8, ttl: 105, max: 105, side: s.side });
        igniteForestAround(this, s.x, s.y, 4.6, s.side);
      } else {
        for (const t of this.entities.values()) {
          if (t.dead || t.kind !== 'unit' || !this.hostile(s.side, t.side)) continue;
          if (dist(t.x, t.y, s.x, s.y) <= 4.2) t.stun = Math.max(t.stun || 0, 60);
        }
        this.fx.push({ type: 'ionHit', x: s.x, y: s.y, r: 4.2, ttl: 42, max: 42, side: s.side });
      }
      this.fx.push({ type: 'boom', x: s.x, y: s.y, r: ECON.super.radius, ttl: 20, max: 20, shake: 1 });
      this.events.push({ type: 'superHit', kind: s.kind, x: s.x, y: s.y });
    }
  }

  // P2-9 残血自动回修：非战斗状态且 <35% 的地面载具 → 自动返回最近修理设施挂机维修
  updateAutoRepair() {
    if (this.tickCount % 30 !== 0) return;
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || u.dead || u.hp >= u.maxHp * 0.35) continue;
      const def = UNITS[u.type];
      if (def.fly || def.inf || !u.weapon || isRiftHero(u)) continue;
      if (u.order && (u.order.type === 'attack' || u.order.type === 'attackmove' || u.order.type === 'patrol')) continue;
      if (u.targetId != null) continue;
      if (u.oq?.length) continue; // 有排队指令的不劫持
      if (u.autoRepair) continue;
      let best = null, bestD = Infinity;
      for (const b of this.entities.values()) {
        if (b.kind !== 'building' || b.side !== u.side || b.dead || b.poweredOff) continue;
        if (!BUILDINGS[b.type]?.repair) continue;
        const d = dist(u.x, u.y, b.x, b.y);
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) continue;
      u.autoRepair = true;
      u.order = { type: 'move', x: best.x, y: best.y };
      this.setPath(u, best.x, best.y);
      if (u.side === this.humanSide && this.tickCount - (this.repairTipTick ?? -9999) > 1800) {
        this.repairTipTick = this.tickCount;
        this.messages.push({ side: 'player', text: `🔧 ${def.name}残血，已自动返回修理厂（战斗指令可随时打断）`, ttl: 150 });
      }
    }
    // 到达修理厂、被战斗/其它指令打断或已回血则立刻解除自动标记（杜绝 autoRepair 永久卡死锁死自修）
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || !u.autoRepair) continue;
      if (u.order?.type !== 'move' || (!u.path && !u._deferredPath) || u.hp >= u.maxHp * 0.85) {
        u.autoRepair = false;
        if (u.order?.type === 'move' && !u.path && !u._deferredPath) u.order = { type: 'idle' };
      }
    }
  }

  // 修理厂：范围内友军地面载具持续维修（经空间哈希 O(1) 邻域检索，按耐久扣费，断电待机暂停）
  updateRepairPads() {
    const r = ECON.repair.radius;
    for (const b of this.entities.values()) {
      if (b.kind !== 'building' || b.dead || b.poweredOff || !BUILDINGS[b.type].repair) continue;
      forEachInRadius(this, b.x, b.y, r + 1.0, u => {
        if (u.kind !== 'unit' || u.dead || u.side !== b.side || u.hp >= u.maxHp) return;
        const def = UNITS[u.type];
        if (def.fly || def.inf) return;
        if (dist(u.x, u.y, b.x, b.y) > r) return;
        const repMul = this.subFaction?.[b.side]?.repairMul || 1;
        const heal = Math.min((ECON.repair.rate * repMul) / TICK_RATE, u.maxHp - u.hp, this.credits[b.side] / ECON.repair.costPerHp);
        if (heal <= 0) return;
        u.hp += heal;
        cleanseRepairDebuffs(u);
        this.credits[b.side] -= heal * ECON.repair.costPerHp;
        if (this.tickCount % 8 === 0) this.fx.push({ type: 'repair', side: u.side, x: u.x, y: u.y, x1: b.x, y1: b.y, ttl: 9, max: 9 });
        // V269 采矿车在修理厂修满（>=98% HP）自动恢复采矿作业，告别撤修后滞留厂区空转
        if (isHarvester(u) && u.hp >= u.maxHp * 0.98
          && (!u.order || u.order.type === 'idle' || u.order.reverse || u.order.type === 'move')) {
          u.order = { type: 'harvest' };
          u.harvest = { ...(u.harvest || {}), state: 'idle', scanCd: 0 };
          u.path = null;
        }
      });
    }
  }

  // 中立补给站 & 战略油井持续产出资金
  updateHospitals() {
    const hosps = [];
    for (const b of this.entities.values()) {
      if (b.kind === 'building' && !b.dead && isFieldHospital(b) && this.sides[b.side]) hosps.push(b);
    }
    if (!hosps.length) return;
    const rule = TERRAIN_RULES.hospital;
    const activeHosps = new Set();
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || u.dead || !UNITS[u.type]?.inf || u.hp >= u.maxHp - 0.1) continue;
      let hasAllied = false;
      let nearHosp = null;
      for (const h of hosps) {
        if (!this.allied(h.side, u.side)) continue;
        hasAllied = true;
        if (dist(u.x, u.y, h.x, h.y) <= rule.nearRadius) { nearHosp = h; break; }
      }
      if (!hasAllied) continue;
      const near = !!nearHosp;
      const gain = (near ? rule.nearHeal : rule.globalHeal) * 0.5; // 每 15 tick (0.5s) 结算一次
      u.hp = Math.min(u.maxHp, u.hp + gain);
      if (near && this.tickCount % 30 === 0) {
        this.fx.push({ type: 'healPulse', x: u.x, y: u.y, ttl: 14, max: 14 });
        activeHosps.add(nearHosp);
      }
    }
    for (const h of activeHosps) {
      this.fx.push({ type: 'landmarkPulse', kind: 'hospital', side: h.side, x: h.x, y: h.y, r: rule.nearRadius, ttl: 24, max: 24 });
    }
  }

  updateNeutralIncome() {
    const mul = this.mode?.neutralMul ?? 1;
    for (const b of this.entities.values()) {
      if (b.kind !== 'building' || b.dead || !this.sides[b.side]) continue;
      if (!isIncomeLandmark(b)) continue;
      const base = isOilDerrick(b) ? TERRAIN_RULES.derrick.income : ECON.neutral.income;
      const income = Math.round(base * mul);
      this.credits[b.side] += income;
      if (b.side === this.humanSide) {
        const tag = isOilDerrick(b) ? `🛢 +$${income}` : `+$${income}`;
        this.fx.push({ type: 'text', text: tag, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
        this.events.push({ type: 'deposit', x: b.x, y: b.y });
      }
      this.fx.push({ type: 'landmarkPulse', kind: b.type, side: b.side, x: b.x, y: b.y, r: 2.3, ttl: 20, max: 20 });
    }
  }

  // 编队分离：同高度层单位半径互斥，避免大兵团叠罗汉（空间哈希 O(n)）
  // 检查 3×3 邻域格：只查本格会漏掉骑在格线两侧的重叠对（格宽 0.5 < 分离直径 0.84）

  updateFog() {
    updateVisibility(this);
  }

  // 残部指示：一方建筑全毁且只剩 ≤2 散兵 → 给对手指向最后敌人的警报点（限频，避免“推平基地找不到人”僵局）
  updateLastStand() {
    if (this.observing || this.tickCount % 150 !== 0) return;
    const me = this.localSide;
    for (const loser of this.sideIds) {
      if (!this.hostile(me, loser)) continue;
      if (this.buildingsOf(loser).length > 0) continue;
      const rem = this.unitsOf(loser);
      if (rem.length === 0 || rem.length > 2) continue;
      if (this.tickCount - (this.lastStandTick ?? -9999) < 900) continue;
      this.lastStandTick = this.tickCount;
      for (const unit of rem) this.alerts.push({ x: unit.x, y: unit.y, ttl: 150, max: 150, side: me });
      const hint = rem.every(unit => UNITS[unit.type].fly) ? '只剩空中单位，请派猎手或火箭兵' : '可派部队清剿';
      this.messages.push({ side: me, text: `📍 敌军残部位置已标定（小地图红圈），${hint}！`, ttl: 220 });
      this.events.push({ type: 'siren' });
    }
  }

  // 歼灭后自动索敌：attackmove/idle 部队无目标时，朝已知残敌方向接力（防“基地推平人挂机”）
  updateMopup(side) {
    if (this.tickCount % 60 !== 0) return;
    if (this.eliminated.has(side) || this.opponents(side, 'building').length) return;
    const foes = this.opponents(side, 'unit');
    if (!foes.length) return;
    for (const unit of this.unitsOf(side)) {
      if (!unit.weapon || unit.targetId != null || unit.path) continue;
      if (unit.order?.type !== 'attackmove' && unit.order?.type !== 'idle') continue;
      const weapon = WEAPONS[unit.weapon];
      let closest = null, bestDistance = Infinity;
      for (const foe of foes) {
        if (!canTargetLayer(weapon, UNITS[foe.type].fly)) continue;
        const distance = dist(unit.x, unit.y, foe.x, foe.y);
        if (distance < bestDistance) { closest = foe; bestDistance = distance; }
      }
      if (!closest || bestDistance < 3) continue;
      unit.order = { type: 'attackmove', x: closest.x, y: closest.y };
      this.setPath(unit, closest.x, closest.y);
    }
  }

  // PR #34 确定性战况时间轴采样（每 10s 与终局各采样一次，用于战后商业级军力/战果演变曲线图）
  recordTimelineSample() {
    if (!Array.isArray(this.timeline)) this.timeline = [];
    const sec = Math.round(this.tickCount / TICK_RATE);
    if (this.timeline.length && this.timeline[this.timeline.length - 1].t === sec && !this.winner) return;
    const teams = {};
    for (const seat of this.seats) {
      if (!teams[seat.team]) teams[seat.team] = { army: 0, mined: 0, kills: 0 };
      const st = this.stats[seat.side];
      if (st) {
        teams[seat.team].mined += Math.round(st.mined || 0);
        teams[seat.team].kills += Math.round(st.killsValue || 0);
      }
    }
    for (const e of this.entities.values()) {
      if (e.dead || !this.sides[e.side]) continue;
      const team = this.sides[e.side].team;
      if (!teams[team]) continue;
      if (e.kind === 'unit') teams[team].army += UNITS[e.type]?.cost || 150;
      else if (e.kind === 'building') teams[team].army += Math.round((BUILDINGS[e.type]?.cost || 0) * 0.45);
    }
    this.timeline.push({ t: sec, teams });
    if (this.timeline.length > 120) this.timeline.shift();
  }

  // ---------- 胜负 ----------
  teamValue(team) {
    let value = 0;
    for (const seat of this.seats) if (seat.teamSide === team) value += this.stats[seat.side].killsValue;
    return value;
  }

  checkWinner() {
    if (this.winner) return;
    // 无尽生存模式：敌方波次间隙为 0 不算胜利，仅当玩家基地建筑全毁时定局并结算最高波次
    if (this.mode?.survival) {
      const playerAlive = [...this.entities.values()].some(e => !e.dead && e.side === 'player' && e.kind === 'building');
      if (!playerAlive) {
        const cleared = this.survivalState?.wavesCleared || 0;
        const curWave = this.survivalState?.wave || 1;
        this.winner = 'enemy';
        this.winReason = cleared > 0 ? `防线失守 · 成功守过 ${cleared} 波` : `防线失守 · 止步第 ${curWave} 波`;
        this.events.push({ type: 'lose' });
      }
      return;
    }
    const alive = new Set(), teams = new Set();
    for (const entity of this.entities.values()) {
      if (entity.dead) continue;
      if (entity.kind === 'building' && entity.garrison?.length) {
        for (const g of entity.garrison) {
          const gs = g?.side || entity.side;
          if (gs && this.sides[gs] && !this.eliminated.has(gs)) { alive.add(gs); teams.add(this.teamOf(gs)); }
        }
      }
      if (!this.sides[entity.side] || (entity.kind === 'building' && BUILDINGS[entity.type]?.neutral)) continue;
      alive.add(entity.side);
      teams.add(this.teamOf(entity.side));
    }
    for (const side of this.sideIds) {
      if (alive.has(side)) continue;
      this.eliminated.add(side);
      for (const b of this.entities.values()) {
        if (b.dead || b.kind !== 'building') continue;
        if (b.garrison?.length) b.garrison = b.garrison.filter(g => (g?.side || b.side) !== side);
        if (b.side === side && BUILDINGS[b.type]?.neutral) { b.side = 'neutral'; if (this._spatial) this._spatial.uplinkDirty = true; }
      }
    }
    // P1-B: 中立据点争夺模式（neutralMul >= 2）新增「地标霸权」90s 占领胜利倒计时，按实际 tickCount 差值计秒避免 1Hz checkWinner 慢 30 倍！
    if ((this.mode?.neutralMul || 1) >= 2 && teams.size > 1) {
      const capLandmarks = [];
      for (const b of this.entities.values()) {
        if (b.dead || b.kind !== 'building') continue;
        if (isCapturableLandmark(b)) capLandmarks.push(b);
      }
      if (capLandmarks.length >= 3) {
        let domTeam = null;
        let allOwned = true;
        for (const lm of capLandmarks) {
          if (lm.side === 'neutral' || !this.sides[lm.side]) { allOwned = false; break; }
          const t = this.teamOf(lm.side);
          if (domTeam === null) domTeam = t;
          else if (domTeam !== t) { allOwned = false; break; }
        }
        if (allOwned && domTeam) {
          const domGoal = 90 * TICK_RATE;
          if (!this.landmarkDom || this.landmarkDom.team !== domTeam) {
            this.landmarkDom = { team: domTeam, startTick: this.tickCount, ticks: 0, goal: domGoal, warned30: false };
            this.events.push({
              type: 'dramaBanner', level: 'gold',
              title: '🚩 战略地标全控 · 90 秒霸权倒计时启动！',
              titleEn: '🚩 ALL LANDMARKS CONTROLLED · 90s DOMINATION COUNTDOWN!',
              sub: '夺回任意中立战略设施即可打断霸权胜利！',
              subEn: 'Recapture any neutral landmark to stop the domination timer!',
            });
          }
          const elapsed = Math.max(0, this.tickCount - (this.landmarkDom.startTick ?? this.tickCount));
          this.landmarkDom.ticks = elapsed;
          if (!this.landmarkDom.warned30 && elapsed >= 60 * TICK_RATE) {
            this.landmarkDom.warned30 = true;
            this.events.push({
              type: 'dramaBanner', level: 'danger',
              title: '⚠ 地标霸权胜利仅剩 30 秒！',
              titleEn: '⚠ LANDMARK DOMINATION IN 30 SECONDS!',
              sub: '立即派遣工程师夺回任意中立据点！',
              subEn: 'Send an Engineer to contest any landmark immediately!',
            });
          }
          if (elapsed >= domGoal) {
            this.winner = domTeam;
            this.winReason = '地标霸权';
          }
        } else {
          this.landmarkDom = null;
        }
      } else {
        this.landmarkDom = null;
      }
    }
    const scored = this.teams.find(team => this.rift?.score[team] >= RIFT.goal);
    if (!this.winner && (scored || teams.size <= 1)) {
      this.winner = scored ?? teams.values().next().value ?? 'draw';
      this.winReason = scored ? '星核达标' : '歼灭';
    } else if (!this.winner && this.timeLimit && this.tickCount >= this.timeLimit) {
      const compare = (left, right) => (this.rift ? this.rift.score[right] - this.rift.score[left] : 0)
        || this.teamValue(right) - this.teamValue(left);
      const [best, second] = [...teams].sort(compare);
      this.winner = compare(best, second) ? best : 'draw';
      this.winReason = '限时结算';
    } else if (!this.spectating && this.humanSide && !teams.has(this.teamOf(this.humanSide))) {
      this.spectating = true;
      this.updateFog();
    }
    if (this.winner && this.winner !== 'draw') {
      const won = !this.humanSide || this.winner === this.teamOf(this.humanSide);
      this.events.push({ type: won ? 'win' : 'lose' });
    }
    if (this.winner) this.recordTimelineSample();
  }

  // V51+V55 可选智能后勤副官：低电保命插队补电厂 + 自动落基电厂/核电 + 断矿优先抢补矿车
  tickAutoMacro() {
    for (const side of this.sideIds) {
      if (!this.autoMacro?.[side] || this.eliminated.has(side)) continue;
      if (this.sides[side].placing === 'power' || this.sides[side].placing === 'npower') {
        this.cmdPlaceNearBase(side);
        continue;
      }
      const blds = this.buildingsOf(side);
      const yard = blds.find(b => isCommandHub(b));
      if (this.power[side]?.low && yard && !this.sides[side].placing) {
        const head = yard.queue[0];
        if (head !== 'power' && head !== 'npower') {
          // 紧急低电插队但不毁损已有建造进度：>=70% 排下一顺位，<70% 暂存进度至 _savedProg 待完工后无缝续建
          const headNeed = head ? (BUILDINGS[head]?.buildTime || 10) * TICK_RATE : Infinity;
          const keepHead = !!head && yard.progress >= headNeed * 0.7;
          const saveAndPromote = (item) => {
            if (head && yard.progress > 0) (yard._savedProg ||= {})[head] = Math.max(yard._savedProg?.[head] || 0, yard.progress);
            yard.queue.unshift(item);
            yard.progress = yard._savedProg?.[item] || 0;
            if (yard._savedProg) delete yard._savedProg[item];
          };
          const pIdx = yard.queue.findIndex(q => q === 'power' || q === 'npower');
          if (pIdx > 0) {
            const [pItem] = yard.queue.splice(pIdx, 1);
            if (!keepHead) saveAndPromote(pItem); else yard.queue.splice(1, 0, pItem);
            continue;
          }
          if ((this.credits[side] || 0) >= BUILDINGS.power.cost && yard.queue.length < 6) {
            this.credits[side] -= BUILDINGS.power.cost;
            if (this.stats[side]) this.stats[side].spent += BUILDINGS.power.cost;
            if (!keepHead) saveAndPromote('power'); else yard.queue.splice(1, 0, 'power');
            continue;
          }
        }
      }
      const factory = blds.find(b => isVehicleProducer(b) && !b.poweredOff);
      const harvs = this.unitsOf(side).filter(u => isHarvester(u)).length;
      if (harvs === 0 && factory && factory.queue[0] !== 'harvester') {
        const headU = factory.queue[0];
        const headUNeed = headU ? (UNITS[headU]?.buildTime || 10) * TICK_RATE : Infinity;
        const keepHeadU = !!headU && factory.progress >= headUNeed * 0.7;
        const promoteHarv = () => {
          if (headU && factory.progress > 0) (factory._savedProg ||= {})[headU] = Math.max(factory._savedProg?.[headU] || 0, factory.progress);
          factory.queue.unshift('harvester');
          factory.progress = factory._savedProg?.harvester || 0;
          if (factory._savedProg) delete factory._savedProg.harvester;
        };
        const hIdx = factory.queue.indexOf('harvester');
        if (hIdx > 0) {
          factory.queue.splice(hIdx, 1);
          if (!keepHeadU) promoteHarv(); else factory.queue.splice(1, 0, 'harvester');
        } else if (hIdx < 0 && (this.credits[side] || 0) >= UNITS.harvester.cost && factory.queue.length < 6) {
          this.credits[side] -= UNITS.harvester.cost;
          if (this.stats[side]) this.stats[side].spent += UNITS.harvester.cost;
          if (!keepHeadU) promoteHarv(); else factory.queue.splice(1, 0, 'harvester');
        }
      }
    }
  }

  // V51 经典遭遇战 7:00 决战破局时刻（资源倍增 + 移速提振 + 超武充能提速 + 中场高额补给空投，杜绝 20 分钟乌龟平局）
  triggerOverdrivePhase() {
    if (this.overdrivePhase || this.rift || this.mode?.survival || this.mode?.campaign) return;
    this.overdrivePhase = true;
    for (const s of this.sideIds) {
      if (this.upgrades[s]) this.upgrades[s].mine = +((this.upgrades[s].mine || 1) * 1.6).toFixed(3);
    }
    const cx = Math.floor(this.w / 2), cy = Math.floor(this.h / 2);
    const open = this.isBlocked(cx, cy) ? nearestOpen(this, cx, cy, 8) : { x: cx, y: cy };
    if (open && Array.isArray(this.crates)) {
      this.crates.push({
        id: this.nextCrateId++,
        x: open.x + 0.5, y: open.y + 0.5,
        kind: 'credits', amount: 1200, drop: 0, maxDrop: 0, ttl: 2400, max: 2400,
      });
      this.alerts.push({ x: open.x + 0.5, y: open.y + 0.5, ttl: 180, max: 180, side: this.localSide, kind: 'crate' });
    }
    this.events.push({ type: 'suddenDeath' });
    this.events.push({
      type: 'dramaBanner', level: 'gold',
      title: '⚡ 决战破局时刻 · 全军总攻过载！',
      sub: '采矿收益 +60% · 移速 +12% · 超武充能提速 1.5× · 中场空投 $1,200 决战补给箱！',
    });
    if (this.humanSide) {
      this.messages.push({ side: this.humanSide, text: '⚡ 决战破局时刻启动！双倍节奏 + 中场 $1,200 补给箱已空投，一举终结战局！', ttl: 220 });
    }
  }


  // ---------- 主 tick（L2 SystemPipeline 有序驱动） ----------
  tick() {
    if (this.winner) return;
    this.pipeline.runAll(this);
  }
}
