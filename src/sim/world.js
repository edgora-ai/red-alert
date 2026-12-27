// 世界：地图、实体、tick 主逻辑（移动/生产/建造/采集/战斗/迷雾/胜负）

import {
  T, PASSABLE, MAP_W, MAP_H, UNITS, BUILDINGS, UPGRADES, WEAPONS, ECON, VET, buildTicks, TICK_RATE, RIFT, GAME_MODES, CRATES, UNIT_SKILLS, HERO_SKILLS, TERRAIN_RULES,
} from '../config.js';
import { mulberry32, dist, clamp } from './util.js';
import { findPath, nearestOpen } from './pathfind.js';
import { updateHarvester, updatePower, findNearestOre, findRefinery } from './economy.js';
import { updateVisibility, isStealthDetectedBySide } from './visibility.js';
import { resolveSeats, SPAWNS } from './roster.js';
import { canTargetLayer, effectiveRange, updateCombat, updateProjectiles, splashDamage, fire, applyDamage } from './combat.js';
import { TACTIC_RULES, ACE_AURA_RULES, isInspiredByAce, updateTacticalStates, retreatDamagedUnits, cleanseRepairDebuffs } from './combatTactics.js';
import { rebuildSpatialIndex, forEachInRadius } from './spatial.js';
import {
  isHijackableChassis, cmdHijack, updateHijackOrder, applyCaptureSabotageBonus,
  consumeStolenVetBlueprint, updateTurretOvercharge, awardAceBounty,
} from './tricks.js';
import { initRift, updateRift, castRiftSkill, rallyRift, onRiftKill, pickRiftModule } from './rift.js';
import { initPowers, castPower, castHeroSkill, updatePowersAndCrates } from './powers.js';
import { initMines, deployMinefield, updateMines, isMineDetectedBySide, MINE_RULES } from './mines.js';
import { initRewards, onRewardKill, addSurge, triggerSurge, pickTacticalChoice, tickRewards } from './rewards.js';
import { castDoctrineProtocol, tickDoctrineProtocols } from './doctrines.js';
import { onSurvivalKill } from './survival.js';
import {
  bridgeById, clearHighPlateau, hasTechUplink, placeNeutralStructure, repairBridge, updateBridgeAttack,
} from './terrainOps.js';
import { computeFormationSlots } from './formation.js';
import {
  canUnitGarrison, canUnitEmbark, evacuateGarrison, evacuateGarrisonOne,
  unloadTransport, unloadTransportOne,
  isNearLandShore, findNearestShoreTile,
  updateGarrisonAndTransportOrder, updateGarrisonFire,
} from './garrison.js';
import {
  initTeamplay, tickTeamplay, issuePing, transferCredits, deploySmoke,
  scatterUnits, reverseMoveUnits, REVERSE_SPEED_MUL,
} from './teamplay.js';
import { initEnvironment, tickEnvironment, spawnSalvageWreck, igniteForestAround } from './environment.js';
import { initChronicle, recordChronicle, onUnitPromoted, onComradeFallen, checkMiracleSurvivor, onCombatKillBond } from './chronicle.js';
import { pickGroupVoiceClass } from '../voiceCatalog.js';

// 重型履带/机甲载具：行进中可直接碾压敌方步兵
const CRUSH_UNITS = new Set(['cheetah', 'tyrant', 'apoc', 'titan', 'harvester']);

export class World {
  constructor(seed = 12345, seats, opts = {}) {
    const { allowMultiHuman = false, localSide = null } = opts;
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
    this.humanSide = localSide && this.sides[localSide]
      ? (this.sides[localSide].role === 'human' ? localSide : null)
      : defaultHuman;
    this.spectating = !this.humanSide;
    this.eliminated = new Set();
    this.standardDuel = this.seats.length === 2 && this.seats[0].role === 'human'
      && this.seats.every(seat => !seat.spawn && seat.faction === seat.side);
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
    initPowers(this);
    initMines(this);
    initRewards(this);
    initTeamplay(this);
    initEnvironment(this);
    initChronicle(this);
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

  opponents(side, kind) {
    const result = [];
    for (const entity of this.entities.values()) {
      if (!entity.dead && entity.kind === kind && this.hostile(side, entity.side)) result.push(entity);
    }
    return result;
  }

  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[this.idx(tx, ty)] : T.ROCK; }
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
    const baseHp = Math.round(def.hp * heavyHpMul);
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
    return u;
  }

  addBuilding(side, type, tx, ty) {
    const def = BUILDINGS[type];
    const b = {
      id: this.nextId++, side, kind: 'building', type, tx, ty, w: def.w, h: def.h,
      x: tx + def.w / 2, y: ty + def.h / 2,
      hp: def.hp, maxHp: def.hp, sight: def.sight, weapon: def.weapon,
      queue: [], progress: 0, rally: null, cooldown: 0, scanCd: 0, flash: 0,
    };
    this.entities.set(b.id, b);
    for (let dy = 0; dy < def.h; dy++)
      for (let dx = 0; dx < def.w; dx++)
        this.bgrid[this.idx(tx + dx, ty + dy)] = b.id;
    if (this.stats[side]) this.stats[side].built++;
    if (this.tickCount > 0 && this.sides?.[side]) {
      if (type === 'yard') {
        if (this.buildingsOf(side).filter(x => x.type === 'yard').length >= 2) this.recordBuildMilestone(side, 'expansion', 'building');
      } else if (type === 'refinery') {
        const refs = this.buildingsOf(side).filter(x => x.type === 'refinery').length;
        if (refs >= 2) this.recordBuildMilestone(side, 'refinery2', 'building');
      } else if (['barracks', 'factory', 'radar', 'npower', 'prism_tower', 'tesla'].includes(type)) {
        this.recordBuildMilestone(side, type, 'building');
      }
    }
    return b;
  }

  // 击杀奖励：来源单位积攒经验并晋升（火力 +15%/级，耐久 +20%/级）
  addXp(u, gain) {
    if (!u || u.dead || u.kind !== 'unit' || !u.weapon) return;
    if (u.type === 'harvester' || u.type === 'mcv') return;
    u.xp += Math.round(gain * (this.xpBonusMul?.[u.side] || 1));
    const prevLevel = u.level;
    while (u.level < VET.thresholds.length && u.xp >= VET.thresholds[u.level]) {
      u.level++;
      u.dmgMul = 1 + u.level * VET.dmgPerLevel;
      const bonus = u.maxHp * VET.hpPerLevel;
      u.maxHp += bonus;
      u.hp += bonus;
      u.flash = 10; // 晋升瞬间模型闪白（渲染层复用受击闪白，更长的窗口）
    }
    if (u.level > prevLevel) {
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
    if (target.kind === 'unit' && target.type === 'harvester' && src && !target.dead) {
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
        best = best || fallback;
        if (best) {
          // 逃向精炼厂先卸货再干活：直接进卸货流程（修复前带着满载去采矿，
          // 下一车卸货 load 叠加到 1400——一车双倍入账的经济漏洞）
          if ((target.load || 0) > 0) {
            target.harvest = { state: 'toRefinery', refId: best.id, oreTx: 0, oreTy: 0, timer: 0 };
            target.order = { type: 'harvest' };
            this.setPath(target, best.x, best.y);
          } else {
            target.oq = [];
            target.harvest = { state: 'idle', timer: 0 };
            target.order = { type: 'move', x: best.x, y: best.y };
            this.setPath(target, best.x, best.y);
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
    this.events.push({ type: 'underAttack', x: target.x, y: target.y });
  }

  killEntity(e, killer = null) {
    if (e.dead) return;
    e.dead = true;
    if (this.rift?.pilots[e.side]?.unit === e) {
      this.rift.pilots[e.side] = { respawnAt: this.tickCount + RIFT.respawn };
    }
    if (e.kind === 'building') {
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
    const isNuke = e.kind === 'building' && e.type === 'npower'; // 核电站殉爆：核爆级特效
    const heavy = e.kind === 'unit' && !fly && !UNITS[e.type]?.inf
      && ['cheetah', 'tyrant', 'titan', 'apoc', 'prism', 'aurora', 'mlrs', 'longsword'].includes(e.type);
    const r = e.kind === 'building' ? Math.max(e.w, e.h) * (isNuke ? 1.5 : 0.8) : fly ? 1.1 : 0.6;
    this.fx.push({
      type: 'boom', x: e.x, y: e.y, r, ttl: 16, max: 16,
      alt: fly ? (e.alt ?? 2.2) : 0, nuke: isNuke, shake: isNuke ? 1.2 : undefined,
      bw: e.kind === 'building' ? e.w : 0, bh: e.kind === 'building' ? e.h : 0,
    });
    const isEpic = (e.kind === 'unit' && ['titan', 'apoc', 'kirov', 'carrier', 'prism'].includes(e.type))
      || (e.kind === 'building' && (e.type === 'yard' || e.type === 'npower'));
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
    if (e.type === 'kirov') {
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
          other._chainKiller = killer;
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
    if (killer && !killer.dead && this.hostile(killer.side, e.side)) {
      this.stats[killer.side].kills++;
      this.stats[killer.side].killsValue += this.defOf(e).cost || 0; // 击毁价值：战果质量维度
      if (killer.side === this.humanSide) this.events.push({ type: 'killConfirm' });
      const realActor = killer.id != null && killer.id >= 0;
      if (realActor) {
        killer.kills = (killer.kills || 0) + 1;
        const def = this.defOf(e);
        this.addXp(killer, Math.round((def.cost || 300) * 0.3 + (e.maxHp || 100) * 0.35));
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

  // ---------- 命令 ----------
  issueCommand(side, cmd) {
    if (this.winner || !Object.hasOwn(this.sides, side) || this.eliminated.has(side)) return false;
    switch (cmd.type) {
      case 'produce': return this.cmdProduce(side, cmd.item, cmd.n);
      case 'cancelProduce': return this.cmdCancel(side, cmd.item, cmd.n || 1, cmd.buildingId ?? null);
      case 'build': return this.cmdPlace(side, cmd.tx, cmd.ty);
      case 'placeNearBase': return this.cmdPlaceNearBase(side);
      case 'cancelPlace': return this.cmdCancelPlace(side);
      case 'move': return this.cmdMove(side, cmd.ids, cmd.x, cmd.y, 'move', cmd.queued, undefined, !!cmd.matchSpeed);
      case 'attackmove': return this.cmdMove(side, cmd.ids, cmd.x, cmd.y, 'attackmove', cmd.queued, undefined, !!cmd.matchSpeed);
      case 'formation': return this.cmdFormation(side, cmd.ids, cmd.x0, cmd.y0, cmd.x1, cmd.y1, cmd.mode, cmd.arc, cmd.queued, !!cmd.matchSpeed);
      case 'reverse': return reverseMoveUnits(this, side, cmd.ids, cmd.x, cmd.y, cmd.queued);
      case 'retreatRepair': return retreatDamagedUnits(this, side, cmd.ids);
      case 'setAutoMacro': {
        this.autoMacro[side] = !!cmd.enabled;
        if (side === this.humanSide) {
          this.messages.push({
            side,
            text: this.autoMacro[side]
              ? '⚙ 智能后勤副官已上线：低电自动补电厂、矿车全灭自动补线！'
              : '⚙ 智能后勤副官已关闭，切回全手动基地运营',
            ttl: 140,
          });
          this.events.push({ type: 'autoMacro', on: this.autoMacro[side] });
        }
        return true;
      }
      case 'smoke': return deploySmoke(this, side, cmd.ids);
      case 'scatter': return scatterUnits(this, side, cmd.ids);
      case 'ping': return issuePing(this, side, cmd.kind, cmd.x, cmd.y);
      case 'transfer': return transferCredits(this, side, cmd.toSide, cmd.amount);
      case 'attack': return this.cmdAttack(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'forceFire': return this.cmdForceFire(side, cmd.ids, cmd.x, cmd.y, cmd.queued);
      case 'turretFocus': return this.cmdTurretFocus(side, cmd.ids, cmd.targetId);
      case 'attackBridge': return this.cmdAttackBridge(side, cmd.ids, cmd.bridgeId, cmd.queued);
      case 'harvest': return this.cmdHarvest(side, cmd.ids, cmd.x, cmd.y, cmd.queued);
      case 'returnOre': return this.cmdReturnOre(side, cmd.ids, cmd.refineryId ?? null);
      case 'callEscort': return this.cmdCallEscort(side, cmd.targetId, cmd.maxEscorts || 2);
      case 'capture': return this.cmdCapture(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'hijack': return cmdHijack(this, side, cmd.ids, cmd.targetId, cmd.queued);
      case 'fieldRepair': return this.cmdFieldRepair(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'garrison': return this.cmdGarrison(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'embark': return this.cmdEmbark(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'evacuate': return this.cmdEvacuate(side, cmd.ids);
      case 'patrol': return this.cmdPatrol(side, cmd.ids, cmd.x, cmd.y, cmd.queued);
      case 'hold': return this.cmdHold(side, cmd.ids, cmd.queued);
      case 'toggleHoldFire': return this.cmdToggleHoldFire(side, cmd.ids);
      case 'escort': return this.cmdEscort(side, cmd.ids, cmd.targetId, cmd.queued);
      case 'deploy': return this.cmdDeploy(side, cmd.ids);
      case 'unloadAt': return this.cmdUnloadAt(side, cmd.ids, cmd.x, cmd.y, !!cmd.queued);
      case 'unloadOne': return this.cmdUnloadOne(side, cmd.id, cmd.index);
      case 'stop': return this.cmdStop(side, cmd.ids);
      case 'rally': return cmd.clear ? this.cmdClearRally(side, cmd.id) : this.cmdRally(side, cmd.id, cmd.x, cmd.y, !!cmd.attackMove, cmd.followId ?? null, !!cmd.oreRally);
      case 'clearRally': return this.cmdClearRally(side, cmd.id);
      case 'toggleLoop': return this.cmdToggleLoop(side, cmd.ids || (cmd.id != null ? [cmd.id] : []));
      case 'togglePower': return this.cmdTogglePower(side, cmd.ids || (cmd.id != null ? [cmd.id] : []));
      case 'toggleHoldProd': return this.cmdToggleHoldProd(side, cmd.ids || (cmd.id != null ? [cmd.id] : []));
      case 'prioritizeQueue': return this.cmdPrioritizeQueue(side, cmd.buildingId, cmd.index);
      case 'shedPower': return this.cmdShedPower(side);
      case 'sell': return cmd.ids ? this.cmdSellMany(side, cmd.ids) : this.cmdSell(side, cmd.id);
      case 'repairBuilding': return this.cmdRepairBuilding(side, cmd.id);
      case 'repairAll': return this.cmdRepairAll(side);
      case 'superstrike': return this.cmdSuper(side, cmd.x, cmd.y);
      case 'power': return castPower(this, side, cmd.power, cmd.x, cmd.y);
      case 'unitSkill': return castHeroSkill(this, side, cmd.ids, cmd.x, cmd.y);
      case 'contest': return rallyRift(this, side);
      case 'pickModule': return pickRiftModule(this, side, cmd.id);
      case 'surge': return triggerSurge(this, side);
      case 'doctrineProtocol': return castDoctrineProtocol(this, side, cmd.x ?? null, cmd.y ?? null);
      case 'pickChoice': return pickTacticalChoice(this, side, cmd.id);
      case 'nextWave': return side === this.humanSide && this._survival ? this._survival.callNextWaveEarly() : false;
      case 'onboardBonus': {
        if (this._onboardBonusClaimed || (side !== this.humanSide && !this.isHumanSeat(side))) return false;
        this._onboardBonusClaimed = true;
        // V203: 固定 $300 新手补给奖金，绝不信任客户端传入的任意金额
        this.credits[side] = (this.credits[side] || 0) + 300;
        return true;
      }
      case 'blink': case 'field': case 'nova': return castRiftSkill(this, side, cmd);
    }
  }

  missingPrereq(side, def, buildings = this.buildingsOf(side)) {
    return def.prereq?.find(key => UPGRADES[key]
      ? !this.upgrades[side].owned.has(key)
      : !buildings.some(building => building.type === key && ((key !== 'radar' && key !== 'npower') || !building.poweredOff)));
  }

  hasPrereq(side, def) {
    return !this.missingPrereq(side, def);
  }

  // V140 多兵营/多战车工厂智能负载均衡：按各在线产线剩余排队耗时（总工时 - 当前进度）择优分配，杜绝二厂闲置
  pickBestProducer(side, item, buildings = this.buildingsOf(side)) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    if (!def) return null;
    const producerType = def.producer ?? 'yard';
    const matches = buildings.filter(b => b.type === producerType && BUILDINGS[producerType].produces?.includes(item));
    if (!matches.length) return null;
    const active = matches.filter(b => !b.poweredOff && !b.prodPaused);
    const online = active.length ? active : matches.filter(b => !b.poweredOff);
    const pool = online.length ? online : matches;
    if (pool.length === 1 || !UNITS[item]) return pool[0];
    const remTicks = b => {
      let tot = 0;
      for (const q of b.queue || []) {
        const qd = UNITS[q] || BUILDINGS[q] || UPGRADES[q];
        tot += qd ? buildTicks(qd) : 300;
      }
      return Math.max(0, tot - (b.progress || 0));
    };
    return [...pool].sort((a, b) => remTicks(a) - remTicks(b) || a.queue.length - b.queue.length || a.id - b.id)[0];
  }

  // V191: 全域检索指定阵营是否已拥有某兵种（覆盖在场单位、城市堡垒驻军与气垫登陆艇载员，彻底封堵唯一英雄克隆漏洞）
  hasUnitTypeAnywhere(side, type) {
    for (const e of this.entities.values()) {
      if (e.dead) continue;
      if (e.kind === 'unit' && e.side === side && e.type === type) return true;
      if (e.kind === 'building' && e.garrison?.length && e.garrison.some(g => (g.side || e.side) === side && g.type === type)) return true;
      if (e.kind === 'unit' && e.cargo?.length && e.cargo.some(c => (c.side || e.side) === side && c.type === type)) return true;
    }
    return false;
  }

  canProduce(side, item, buildings = this.buildingsOf(side)) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    if (!def) return { ok: false, reason: '未知项目' };
    if (item === 'super' && this.noSuperweapons) return { ok: false, reason: '本局已启用「禁用超武」变异规则' };
    if (UPGRADES[item] && this.upgrades[side].owned.has(item)) return { ok: false, reason: '已研发' };
    if (def.side && def.side !== this.sides[side].faction) return { ok: false, reason: '阵营限定' };
    const producerType = def.producer ?? 'yard';
    const producer = this.pickBestProducer(side, item, buildings);
    if (!producer) return { ok: false, reason: '缺少生产建筑', missing: producerType };
    if (UPGRADES[item] && buildings.some(building => building.queue.includes(item))) return { ok: false, reason: '研发中' };
    if (UNITS[item]?.uniqueHero) {
      const alive = this.hasUnitTypeAnywhere(side, item);
      const queued = buildings.some(b => b.queue.includes(item));
      if (alive || queued) return { ok: false, reason: alive ? '已在场（限编 1 名）' : '训练中（限编 1 名）' };
    }
    const missing = this.missingPrereq(side, def, buildings);
    if (missing) return { ok: false, reason: '前置科技未解锁', missing };
    if (this.credits[side] < def.cost) return { ok: false, reason: '资金不足', insufficientFunds: true };
    return { ok: true, producer };
  }

  cmdProduce(side, item, n = 1) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    if (!def) return false;
    // Shift×5：按 Shift 连点一次排 5 个（科技与唯一英雄强制为 1）
    n = (UPGRADES[item] || UNITS[item]?.uniqueHero) ? 1 : Math.max(1, Math.min(5, n | 0));
    const buildings = this.buildingsOf(side);
    const check = this.canProduce(side, item, buildings);
    if (!check.ok) {
      if (side === this.humanSide) { this.messages.push({ side, text: check.reason, ttl: 90 }); this.events.push({ type: 'error' }); }
      return false;
    }
    const count = def.cost ? Math.min(n, Math.floor(this.credits[side] / def.cost)) : n;
    this.credits[side] -= count * def.cost;
    this.stats[side].spent += count * def.cost;
    for (let index = 0; index < count; index++) {
      const targetProd = UNITS[item] ? (this.pickBestProducer(side, item, buildings) || check.producer) : check.producer;
      targetProd.queue.push(item);
    }
    if (side === this.humanSide && BUILDINGS[item]) {
      const hint = this.rift ? '就绪后按 L 部署，或回基地选址' : '生产完成后点击地图放置';
      this.messages.push({ side, text: `${def.name}已加入建造队列，${hint}`, ttl: 150 });
    }
    if (side === this.humanSide) {
      this.events.push({ type: 'buildStart', kind: UPGRADES[item] ? 'tech' : BUILDINGS[item] ? 'building' : 'unit' });
    }
    return true;
  }

  refundProduction(side, item) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    this.credits[side] += def.cost;
    this.stats[side].spent -= def.cost;
    if (side === this.humanSide) this.events.push({ type: 'select' });
  }

  discardProduction(building) {
    if (building.type === 'yard' && this.sides[building.side].placing === building.queue[0]) {
      this.sides[building.side].placing = null;
    }
    building.queue.length = 0;
    building.progress = 0;
  }

  // V124+V138: 支持 Shift+右键批量取消（×5）及指定产线精确取消，优先撤除队尾待产项并保留进度最高的在产首项，零浪费退款！
  cmdCancel(side, item, count = 1, buildingId = null) {
    const target = Math.max(1, Math.min(20, Math.floor(count || 1)));
    let removed = 0;
    while (removed < target) {
      const allProducers = this.buildingsOf(side).filter(b => b.queue.includes(item));
      if (!allProducers.length) break;
      const focused = buildingId != null ? allProducers.filter(b => b.id === buildingId) : [];
      const producers = focused.length ? focused : allProducers;
      // 优先从任一产线移除非首项（idx > 0），避免误清已推进 80% 的当前建造进度
      const waiting = producers
        .map(b => ({ b, idx: b.queue.lastIndexOf(item) }))
        .filter(x => x.idx > 0)
        .sort((a, c) => c.b.queue.length - a.b.queue.length || c.b.id - a.b.id);
      let pick = waiting[0];
      if (!pick) {
        // 无待产尾项时再取消进度最少的在产首项（双工厂时保留快造好的那辆）
        const active = producers
          .filter(b => b.queue[0] === item)
          .sort((a, c) => (a.progress || 0) - (c.progress || 0) || c.id - a.id);
        if (!active.length) break;
        pick = { b: active[0], idx: 0 };
      }
      const { b, idx } = pick;
      b.queue.splice(idx, 1);
      if (idx === 0) b.progress = 0;
      // 若该建筑已就绪等待放置，取消订单必须同时撤掉放置状态——否则退款后还能免费放置
      if (idx === 0 && this.sides[side].placing === item) this.sides[side].placing = null;
      this.refundProduction(side, item);
      removed++;
    }
    return removed > 0;
  }

  // V159: 职业 RTS 产线紧急插队（右键待产芯片直接提拔至下一位，不打断当前在产进度、不退单！）
  cmdPrioritizeQueue(side, buildingId, index) {
    const b = this.entities.get(buildingId);
    if (!b || b.dead || b.kind !== 'building' || b.side !== side || !Array.isArray(b.queue)) return false;
    const idx = Math.floor(index);
    if (!Number.isInteger(idx) || idx < 1 || idx >= b.queue.length) return false;
    const dest = (b.progress || 0) > 1 ? 1 : 0;
    if (idx === dest) return false;
    const [item] = b.queue.splice(idx, 1);
    b.queue.splice(dest, 0, item);
    if (side === this.humanSide) {
      const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
      this.events.push({ type: 'select', heavy: false });
      this.messages.push({
        side,
        text: `⬆ 已优先插队：${def?.name || item}`,
        ttl: 85,
      });
    }
    return true;
  }

  canPlace(side, btype, tx, ty) {
    const def = BUILDINGS[btype];
    if (!def) return false;
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const x = tx + dx, y = ty + dy;
        if (!this.inBounds(x, y)) return false;
        const tile = this.tiles[this.idx(x, y)];
        if (tile !== T.GRASS && tile !== T.HIGH) return false; // 可建于平地或战略高地（不压矿）
        if (this.bgrid[this.idx(x, y)] !== -1) return false;
      }
    }
    return this.inBuildRange(side, btype, tx, ty);
  }

  inBuildRange(side, btype, tx, ty) {
    const def = BUILDINGS[btype];
    for (const b of this.buildingsOf(side)) {
      const gapX = Math.max(0, Math.max(tx - (b.tx + b.w), b.tx - (tx + def.w)));
      const gapY = Math.max(0, Math.max(ty - (b.ty + b.h), b.ty - (ty + def.h)));
      if (Math.max(gapX, gapY) <= ECON.placeMargin) return true;
    }
    return false;
  }

  unitsInFootprint(tx, ty, w, h) {
    const out = [];
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || u.dead) continue;
      if (u.x >= tx && u.x < tx + w && u.y >= ty && u.y < ty + h) out.push(u);
    }
    return out;
  }

  cmdPlaceNearBase(side) {
    const item = this.sides[side].placing;
    if (!item || this.winner) return false;
    const buildings = this.buildingsOf(side);
    const yards = buildings.filter(b => b.type === 'yard');
    const def = BUILDINGS[item];
    const isRefinery = !!def?.refinery;
    const isDefense = !!def?.defense;
    // V94: 多基地（自然分矿）时，新精炼厂自动落户矿厂最少且富矿最多的分矿建造厂旁！
    let yard = yards[0] || buildings[0];
    if (isRefinery && yards.length > 1) {
      const refs = buildings.filter(b => this.buildingDef(b)?.refinery);
      let bestScore = -Infinity;
      for (const y of yards) {
        const localRefs = refs.filter(r => dist(r.x, r.y, y.x, y.y) <= 16).length;
        let oreCnt = 0;
        const x0 = Math.max(0, Math.floor(y.x) - 14), x1 = Math.min(this.w - 1, Math.floor(y.x) + 14);
        const y0 = Math.max(0, Math.floor(y.y) - 14), y1 = Math.min(this.h - 1, Math.floor(y.y) + 14);
        for (let ty = y0; ty <= y1; ty += 2) {
          for (let tx = x0; tx <= x1; tx += 2) {
            if (this.tileAt(tx, ty) === T.ORE) oreCnt++;
          }
        }
        const sc = oreCnt - localRefs * 24;
        if (sc > bestScore) { bestScore = sc; yard = y; }
      }
    }
    if (!yard) return false;
    const oreHint = isRefinery ? findNearestOre(this, yard.x, yard.y) : null;
    const foe = isDefense ? (this.opponents(side, 'building')[0] || { x: this.w * 0.5, y: this.h * 0.5 }) : null;
    let fdx = 0, fdy = 0;
    if (foe) {
      const len = Math.hypot(foe.x - yard.x, foe.y - yard.y) || 1;
      fdx = (foe.x - yard.x) / len;
      fdy = (foe.y - yard.y) / len;
    }
    const rallies = buildings.filter(b => b.rally).map(b => b.rally);
    let best = null, bestScore = Infinity;
    for (let r = 2; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = yard.tx + dx, ty = yard.ty + dy;
          if (!this.canPlace(side, item, tx, ty)) continue;
          const cx = tx + def.w * 0.5, cy = ty + def.h * 0.5;
          let score = r * 2.2;
          if (oreHint) {
            score += Math.hypot(cx - (oreHint.x + 0.5), cy - (oreHint.y + 0.5)) * 3.0;
          } else if (isDefense && foe) {
            // 防御塔优先面向敌军方向（前出 4~9 格），绝不躲在建造厂身后
            const rx = cx - yard.x, ry = cy - yard.y;
            const rLen = Math.hypot(rx, ry) || 1;
            const forward = (rx * fdx + ry * fdy) / rLen; // -1..+1
            score += (1 - forward) * 14 + Math.abs(r - 6) * 1.4;
          } else if (item === 'power' || item === 'npower' || item === 'radar') {
            // 能源/科技建筑略偏向后翼，给前线与兵营/重工留通道
            if (foe) {
              const rx = cx - yard.x, ry = cy - yard.y;
              const rLen = Math.hypot(rx, ry) || 1;
              score += ((rx * fdx + ry * fdy) / rLen) * 2.0;
            }
          }
          // 避开兵营/战车工厂集结点与出兵口，防止 [L] 一键落基把坦克卡死在门前
          for (const ral of rallies) {
            if (Math.hypot(cx - ral.x, cy - ral.y) < 2.4) score += 16;
          }
          if (score < bestScore) { bestScore = score; best = { tx, ty }; }
        }
      }
      if (best && r >= (isDefense ? 8 : isRefinery ? 10 : 5)) break;
    }
    return best ? this.cmdPlace(side, best.tx, best.ty) : false;
  }

  defaultRally(building) {
    if (this.rift && (building.type === 'barracks' || building.type === 'factory')) {
      return { ...this.rift.sites[this.rift.index], followRift: true };
    }
    if (!BUILDINGS[building.type].produces) return null;
    const foe = this.opponents(building.side, 'building')[0];
    const dx = foe ? Math.sign(foe.x - building.x) : 1, dy = foe ? Math.sign(foe.y - building.y) : 0;
    return { x: building.x + dx * 3, y: building.y + dy * 3 };
  }

  cmdPlace(side, tx, ty) {
    const item = this.sides[side].placing;
    // P0-3： placing 未就绪时点地图静默 return——现在给明确反馈（原 bug：按钮排队生产 12s，
    // placing=null 期间点地图零提示，玩家以为游戏卡死）
    if (!item) {
      if (side === this.humanSide && this.tickCount - (this.placeIdleTick ?? -9999) > 30) {
        this.placeIdleTick = this.tickCount;
        const queued = this.buildingsOf(side).some(b => b.queue.length);
        this.messages.push({ side, text: queued ? '建筑生产中…就绪后点击地图放置（可按右键取消）' : '没有待放置的建筑：先在建造栏下单', ttl: 120 });
        this.events.push({ type: 'error' });
      }
      return false;
    }
    tx = Math.floor(tx); ty = Math.floor(ty);
    if (!this.canPlace(side, item, tx, ty)) {
      if (side === this.humanSide) { this.messages.push({ side, text: '无法在此建造', ttl: 60 }); this.events.push({ type: 'error' }); }
      return false;
    }
    // 落点里的单位推开到旁边（经典红警行为）。
    // 先用哨兵占位锁住脚印再推人：否则 nearestOpen 可能把单位推进同一脚印的相邻格，
    // 建筑落成照样罩住它（-2 占位对 isBlocked 生效，addBuilding 会覆写成正式 id）
    const def = BUILDINGS[item];
    for (let dy = 0; dy < def.h; dy++)
      for (let dx = 0; dx < def.w; dx++)
        this.bgrid[this.idx(tx + dx, ty + dy)] = -2;
    for (const u of this.unitsInFootprint(tx, ty, def.w, def.h)) {
      const alt = nearestOpen(this, Math.floor(u.x), Math.floor(u.y), 6);
      if (alt) { u.x = alt.x + 0.5; u.y = alt.y + 0.5; u.path = null; }
    }
    const b = this.addBuilding(side, item, tx, ty);
    b.buildAnim = b.maxBuildAnim = 24; // 0.8s 机械液压展开动画（纯视觉，不阻塞功能）
    this.fx.push({ type: 'buildUnfold', x: b.x, y: b.y, w: b.w, h: b.h, side, ttl: 24, max: 24 });
    b.rally = this.defaultRally(b);
    this.sides[side].placing = null;
    // 从建造厂队列移除该项目
    const yard = this.buildingsOf(side).find(y => y.queue[0] === item);
    if (yard) { yard.queue.shift(); yard.progress = 0; }
    if (side === this.humanSide) this.events.push({ type: 'place' });
    // 精炼厂附赠采矿车
    if (def.grants) this.spawnUnitNear(side, def.grants, b);
    return true;
  }

  // 取消待放置建筑：退款并清掉建造厂队首
  cmdCancelPlace(side) {
    const item = this.sides[side].placing;
    if (!item) return false;
    this.sides[side].placing = null;
    const yard = this.buildingsOf(side).find(y => y.queue[0] === item);
    if (yard) { yard.queue.shift(); yard.progress = 0; }
    this.refundProduction(side, item);
    return true;
  }

  cmdMove(side, ids, x, y, mode, queued = false, offs = groupOffsets(ids.length), matchSpeed = false) {
    // P2-11 塔防威胁提示：attackmove 落点 9 格内有"迷雾中"的敌方防御塔 → 预警（防无准备推进被瞬吃）
    if (side === this.humanSide && mode === 'attackmove' && this.tickCount - (this.turretTipTick ?? -9999) > 1200) {
      let hidden = 0;
      for (const b of this.entities.values()) {
        if (b.kind !== 'building' || !this.hostile(side, b.side) || b.dead || !b.weapon) continue;
        if (Math.hypot(b.x - x, b.y - y) > 9) continue;
        if (this.fog[this.idx(Math.floor(b.x), Math.floor(b.y))] === 2) continue; // 可见的不用提醒
        hidden++;
      }
      if (hidden >= 2) {
        this.turretTipTick = this.tickCount;
        this.messages.push({ side: 'player', text: `⚠ 目标区域疑似有 ${hidden} 座敌方防御塔（迷雾中），建议先侦察再推进！`, ttl: 200 });
        this.events.push({ type: 'error' });
      }
    }
    let convoySpeed = 0;
    if (matchSpeed && ids.length >= 2) {
      let slowest = Infinity;
      for (const id of ids) {
        const u = this.entities.get(id);
        if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
        if (u.type === 'harvester' && mode === 'attackmove') continue;
        if (u.speed > 0 && u.speed < slowest) slowest = u.speed;
      }
      if (Number.isFinite(slowest)) convoySpeed = slowest;
    }
    ids.forEach((id, i) => {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) return;
      if (u.type === 'harvester' && mode === 'attackmove') return; // 采矿车不理会攻击移动，继续干活
      const order = convoySpeed > 0
        ? { type: mode, x: x + offs[i].x, y: y + offs[i].y, convoySpeed }
        : { type: mode, x: x + offs[i].x, y: y + offs[i].y };
      if (queued && u.order && u.order.type !== 'idle') { this.queueOrder(u, order); return; }
      if (u.type === 'harvester' && mode === 'move') u.harvest = { state: 'idle', timer: 0 }; // 手动打断采矿
      if (u.sieged) u.sieged = false; // 移动/攻击移动自动收起架设支架，手感丝滑不卡壳
      u.oq = []; // 新指令清空旧队列（Shift 追加走 queued 分支）
      u.order = order;
      u.targetId = null;
      this.setPath(u, x + offs[i].x, y + offs[i].y, mode === 'move');
    });
    if (side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
  }

  // PR #24+V75 右键拖拽战术阵型展开（前坦/中锋/后炮/空军自动分排，支持水平横排、凹形包抄弧形阵与 Ctrl 匀速协同推进）
  cmdFormation(side, ids, x0, y0, x1, y1, mode = 'move', arc = false, queued = false, matchSpeed = false) {
    const orderType = mode === 'attackmove' ? 'attackmove' : 'move';
    const units = [];
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
      if (orderType === 'attackmove' && u.type === 'harvester') continue;
      units.push(u);
    }
    if (!units.length) return false;
    let convoySpeed = 0;
    if (matchSpeed && units.length >= 2) {
      let slowest = Infinity;
      for (const u of units) if (u.speed > 0 && u.speed < slowest) slowest = u.speed;
      if (Number.isFinite(slowest)) convoySpeed = slowest;
    }
    const plan = computeFormationSlots(units, x0, y0, x1, y1, this, { arc });
    for (const slot of plan.slots) {
      const u = this.entities.get(slot.id);
      if (!u) continue;
      if (u.sieged) u.sieged = false;
      const ord = convoySpeed > 0
        ? { type: orderType, x: slot.x, y: slot.y, facing: plan.facing, convoySpeed }
        : { type: orderType, x: slot.x, y: slot.y, facing: plan.facing };
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, ord);
        continue;
      }
      u.oq = [];
      u.targetId = null;
      u.order = ord;
      this.setPath(u, slot.x, slot.y);
    }
    if (side === this.humanSide) {
      this.events.push({ type: 'move', heavy: this.idsHeavy(units.map(u => u.id)), unitClass: this.idsVoiceClass(units.map(u => u.id)) });
    }
    return true;
  }

  // 排队指令：Shift+右键追加，不打断当前任务
  queueOrder(u, order) {
    u.oq ??= [];
    if (u.oq.length >= 12) u.oq.shift();
    u.oq.push(order);
  }

  // 从队列取下一条指令并执行；返回 false 表示队列已空
  popQueued(u) {
    const oq = u.oq;
    if (!oq || !oq.length) return false;
    const nx = oq.shift();
    if (nx.type === 'move' || nx.type === 'attackmove') {
      if (u.type === 'harvester' && nx.type === 'attackmove') return this.popQueued(u);
      u.order = nx; u.targetId = nx.targetId ?? null;
      this.setPath(u, nx.x, nx.y, nx.type === 'move');
      return true;
    }
    if (nx.type === 'attack' || nx.type === 'capture') {
      const t = this.entities.get(nx.targetId);
      if (!t || t.dead || this.allied(u.side, t.side)) return this.popQueued(u);
      u.order = nx; u.targetId = nx.targetId;
      return true;
    }
    if (nx.type === 'garrison' || nx.type === 'embark') {
      const t = this.entities.get(nx.targetId);
      if (!t || t.dead) return this.popQueued(u);
      u.order = nx; u.targetId = null; u.path = null; u.repathCd = 0;
      return true;
    }
    if (nx.type === 'unloadAt') {
      if (!u.cargo?.length || !Number.isFinite(nx.x) || !Number.isFinite(nx.y)) return this.popQueued(u);
      u.order = { type: 'unloadAt', x: nx.x, y: nx.y };
      u.targetId = null;
      this.setPath(u, nx.x, nx.y);
      return true;
    }
    if (nx.type === 'fieldRepair') {
      const t = this.entities.get(nx.targetId);
      if (!t || t.dead || !this.allied(u.side, t.side) || t.hp >= t.maxHp - 0.5) return this.popQueued(u);
      u.order = { type: 'fieldRepair', targetId: t.id };
      u.targetId = null; u.path = null; u.repathCd = 0;
      return true;
    }
    if (nx.type === 'hijack') {
      const t = this.entities.get(nx.targetId);
      if (!t || t.dead || !isHijackableChassis(this, u.side, t)) return this.popQueued(u);
      u.order = { type: 'hijack', targetId: t.id };
      u.targetId = null; u.path = null; u.repathCd = 0;
      return true;
    }
    if (nx.type === 'attackBridge') {
      const br = bridgeById(this, nx.bridgeId);
      if (!br || !br.destructible || br.broken) return this.popQueued(u);
      u.order = { type: 'attackBridge', bridgeId: br.id };
      u.targetId = null; u.path = null; u.repathCd = 0;
      return true;
    }
    if (nx.type === 'patrol') { u.order = nx; u.targetId = null; this.setPath(u, nx.x2, nx.y2); return true; }
    if (nx.type === 'forceFire') {
      u.order = { type: 'forceFire', x: nx.x, y: nx.y };
      u.targetId = null; u.path = null; u.repathCd = 0;
      return true;
    }
    if (nx.type === 'guard' || nx.type === 'hold') { u.order = nx; u.path = null; u.targetId = null; return true; }
    if (nx.type === 'escort') {
      const vip = this.entities.get(nx.targetId);
      if (!vip || vip.dead || !this.allied(u.side, vip.side)) return this.popQueued(u);
      u.order = { type: 'escort', targetId: vip.id, x: vip.x, y: vip.y };
      u.targetId = null;
      u.repathCd = 0;
      return true;
    }
    if (nx.type === 'harvest') {
      if (Number.isFinite(nx.x) && Number.isFinite(nx.y)) {
        const ore = findNearestOre(this, nx.x, nx.y, u.id, u.side);
        if (ore) {
          u.harvest = { state: 'toOre', oreTx: ore.x, oreTy: ore.y, timer: 0, prefX: ore.x + 0.5, prefY: ore.y + 0.5 };
          u.order = { type: 'harvest' };
          this.setPath(u, ore.x + 0.5, ore.y + 0.5);
          return true;
        }
      }
      u.harvest = { state: 'idle', timer: 0 }; u.order = { type: 'harvest' }; return true;
    }
    return false;
  }

  cmdPatrol(side, ids, x, y, queued = false) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
      if (u.type === 'harvester') continue;
      const order = { type: 'patrol', x1: u.x, y1: u.y, x2: x, y2: y, leg: 1 };
      if (queued && u.order && u.order.type !== 'idle') { this.queueOrder(u, order); continue; }
      if (u.sieged) u.sieged = false;
      u.oq = [];
      u.order = order; u.targetId = null;
      this.setPath(u, x, y);
    }
    if (side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
  }

  // V141 静默停火开关（[Alt+H]）：关闭自动索敌防止潜行单位提前破隐，但仍严格执行手动右键点名攻击与强制炮击
  cmdToggleHoldFire(side, ids) {
    const eligible = [];
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !u.weapon) continue;
      eligible.push(u);
    }
    if (!eligible.length) return false;
    const enable = eligible.some(u => !u.holdFire);
    for (const u of eligible) {
      u.holdFire = enable;
      if (enable && u.order?.type !== 'attack' && u.order?.type !== 'forceFire') {
        u.targetId = null;
      }
    }
    if (side === this.humanSide) {
      this.events.push({ type: 'holdFire', on: enable, x: eligible[0].x, y: eligible[0].y });
      this.messages.push({
        side,
        text: enable
          ? '🔇 已开启静默停火（仅响应手动右键点名，伏击潜行绝不提前破隐）'
          : '🔥 已恢复自由开火（自动索敌交战）',
        ttl: 110,
      });
    }
    return true;
  }

  cmdHold(side, ids, queued = false) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
      const order = { type: u.order?.type === 'hold' ? 'guard' : 'hold', x: u.x, y: u.y };
      // hold = 原地坚守（只打射程内）；再按一次 = guard = 小范围追击后返回
      if (queued && u.order && u.order.type !== 'idle') { this.queueOrder(u, order); continue; }
      u.oq = [];
      u.order = order; u.path = null; u.targetId = null;
    }
    if (side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
  }

  // V119: 动态护航指令（右键友军矿车/MCV/英雄/旗舰 → 贴身伴随护航并在 8.5 格拴绳内自动拦截来敌）
  cmdEscort(side, ids, targetId, queued = false) {
    const vip = this.entities.get(targetId);
    if (!vip || vip.dead || vip.kind !== 'unit' || !this.allied(side, vip.side)) return false;
    const sentIds = [];
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon || u.id === vip.id) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'escort', targetId: vip.id });
        sentIds.push(u.id);
        continue;
      }
      if (u.sieged) u.sieged = false;
      u.oq = [];
      u.order = { type: 'escort', targetId: vip.id, x: vip.x, y: vip.y };
      u.targetId = null;
      u.repathCd = 0;
      const ang = ((u.id * 2.39996) % (Math.PI * 2));
      this.setPath(u, clamp(vip.x + Math.cos(ang) * 2.2, 1, this.w - 2), clamp(vip.y + Math.sin(ang) * 2.2, 1, this.h - 2));
      sentIds.push(u.id);
    }
    if (sentIds.length && side === this.humanSide) {
      this.events.push({ type: 'move', heavy: this.idsHeavy(sentIds), unitClass: this.idsVoiceClass(sentIds) });
      const vName = UNITS[vip.type]?.name || vip.type;
      this.messages.push({ side, text: `🛡 ${sentIds.length} 支护航部队已绑定护卫「${vName}」`, ttl: 95 });
    }
    return sentIds.length > 0;
  }

  // V133 经典红警矿车立即返厂卸矿（右键己方精炼厂或按 D，不受 50% 载矿阈值限制，急救变现/避险！）
  cmdReturnOre(side, ids, refineryId = null) {
    const fixedRef = refineryId != null ? this.entities.get(refineryId) : null;
    const validFixed = fixedRef && !fixedRef.dead && fixedRef.kind === 'building'
      && fixedRef.side === side && !fixedRef.poweredOff && BUILDINGS[fixedRef.type]?.refinery
      ? fixedRef : null;
    const sent = [];
    let totalOre = 0;
    let missingRef = false;
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.dead || u.kind !== 'unit' || u.side !== side || u.type !== 'harvester') continue;
      if (!((u.load || 0) > 0)) continue;
      const ref = validFixed || findRefinery(this, u);
      if (!ref) { missingRef = true; continue; }
      u.oq = [];
      u.order = { type: 'harvest' };
      u.harvest = {
        ...(u.harvest || {}),
        state: 'toRefinery',
        refId: ref.id,
        timer: 0,
        stallN: 0,
        stallX: u.x,
        stallY: u.y,
      };
      this.setPath(u, ref.x, ref.y);
      sent.push(u.id);
      totalOre += u.load || 0;
    }
    if (!sent.length && missingRef && side === this.humanSide) {
      this.messages.push({ side, text: '⚠ 无在线精炼厂可供卸矿！请恢复精炼厂供电或补建精炼厂', ttl: 105 });
      this.events.push({ type: 'error' });
    } else if (sent.length && side === this.humanSide) {
      this.events.push({ type: 'move', heavy: true, unitClass: this.idsVoiceClass(sent) });
      this.messages.push({ side, text: `🚛 ${sent.length} 辆矿车立即返厂卸矿（+$${Math.round(totalOre)}）`, ttl: 90 });
    }
    return sent.length > 0;
  }

  // V133 一键呼叫最近空闲友军护航（矿车 / MCV 选中栏直接召来 1–2 支就近空闲战力伴随护卫）
  cmdCallEscort(side, targetId, maxEscorts = 2) {
    const vip = this.entities.get(targetId);
    if (!vip || vip.dead || vip.kind !== 'unit' || !this.allied(side, vip.side)) return false;
    const idleCombat = this.unitsOf(side)
      .filter(u => u.weapon && u.id !== vip.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length))
      .sort((a, b) => dist(a.x, a.y, vip.x, vip.y) - dist(b.x, b.y, vip.x, vip.y) || a.id - b.id)
      .slice(0, Math.max(1, Math.min(4, maxEscorts | 0)));
    if (!idleCombat.length) {
      if (side === this.humanSide) {
        this.messages.push({ side, text: 'ℹ 附近无空闲作战单位可派往护航', ttl: 85 });
      }
      return false;
    }
    return this.cmdEscort(side, idleCombat.map(u => u.id), vip.id, false);
  }

  cmdAttack(side, ids, targetId, queued = false) {
    const t = this.entities.get(targetId);
    if (!t || this.allied(side, t.side)) return false;
    // V192: 未被反隐侦测到的敌方隐形单位不可通过手动右键指令远距点名锁定
    if (t.kind === 'unit' && UNITS[t.type]?.stealth && !isStealthDetectedBySide(this, t, side)) return false;
    const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead) continue;
      const def = UNITS[u.type];
      if (def.capture && t.kind === 'building' && !isTrap) { this.cmdCapture(side, [id], targetId, queued); continue; }
      if (def.capture && isHijackableChassis(this, side, t)) { cmdHijack(this, side, [id], targetId, queued); continue; }
      if (t.side === 'neutral' && !isTrap) continue;
      if (isTrap && (!u.weapon || WEAPONS[u.weapon]?.airOnly)) continue;
      if (queued && u.order && u.order.type !== 'idle') { this.queueOrder(u, { type: 'attack', targetId }); continue; }
      u.oq = [];
      u.order = { type: 'attack' };
      u.targetId = targetId;
      // 已架设单位若目标在架设射程内则保持阵地开火；否则收起支架追击
      if (u.sieged) {
        const w = WEAPONS[u.weapon];
        if (w && dist(u.x, u.y, t.x, t.y) <= effectiveRange(u, w, this)) { u.path = null; continue; }
        u.sieged = false;
      }
      // 立刻向目标寻路：远距离点名也要马上动身（ combat 层 chase 分支负责后续重寻路）
      this.setPath(u, t.x, t.y);
    }
    if (side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
  }

  // V112 经典红警防御塔手动点名集火（选定光棱/激光/磁暴/轨炮/防空塔右键敌军强制锁定优先目标）
  cmdTurretFocus(side, ids, targetId) {
    const t = this.entities.get(targetId);
    if (!t || t.dead) return false;
    const isTrap = t.kind === 'building' && !!BUILDINGS[t.type]?.explosiveTrap;
    if (!this.hostile(side, t.side) && !isTrap) return false;
    const isAir = !!this.unitDef(t)?.fly;
    let locked = 0;
    for (const id of ids || []) {
      const b = this.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== side || b.dead || !b.weapon) continue;
      const w = WEAPONS[b.weapon];
      if (!w || !canTargetLayer(w, isAir)) continue;
      b.focusTargetId = t.id;
      b.targetId = t.id;
      locked++;
    }
    if (locked > 0 && side === this.humanSide) {
      this.events.push({ type: 'turretLock' });
      this.messages.push({ side, text: '🎯 防御塔已锁定集火目标', ttl: 75 });
    }
    return locked > 0;
  }

  // V128 经典红警强制炮击地面（Alt+G）：无视视野盲炸烟雾/树林伏兵、引爆敌方雷场与油料堆、炸出战术弹坑掩体
  cmdForceFire(side, ids, x, y, queued = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const tx = clamp(x, 1, this.w - 1);
    const ty = clamp(y, 1, this.h - 1);
    const sentIds = [];
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon) continue;
      const w = WEAPONS[u.weapon];
      if (!w || w.airOnly) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'forceFire', x: tx, y: ty });
        sentIds.push(u.id);
        continue;
      }
      u.oq = [];
      u.order = { type: 'forceFire', x: tx, y: ty };
      u.targetId = null;
      u.repathCd = 0;
      const effRange = effectiveRange(u, w, this);
      if (u.sieged) {
        if (dist(u.x, u.y, tx, ty) <= effRange) { u.path = null; sentIds.push(u.id); continue; }
        u.sieged = false;
      }
      if (dist(u.x, u.y, tx, ty) > effRange) this.setPath(u, tx, ty);
      else u.path = null;
      sentIds.push(u.id);
    }
    if (sentIds.length && side === this.humanSide) {
      this.events.push({ type: 'move', heavy: this.idsHeavy(sentIds), unitClass: this.idsVoiceClass(sentIds) });
      this.messages.push({ side, text: `💣 ${sentIds.length} 支火力单位开始强制炮击目标坐标（按 S 停止）`, ttl: 95 });
    }
    return sentIds.length > 0;
  }

  cmdAttackBridge(side, ids, bridgeId, queued = false) {
    const br = bridgeById(this, bridgeId);
    if (!br || !br.destructible || br.broken) return false;
    let issued = false;
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.kind !== 'unit' || u.side !== side || u.dead || !u.weapon) continue;
      if (WEAPONS[u.weapon]?.airOnly) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'attackBridge', bridgeId: br.id });
        issued = true;
        continue;
      }
      u.oq = [];
      u.targetId = null;
      u.path = null;
      u.repathCd = 0;
      u.order = { type: 'attackBridge', bridgeId: br.id };
      issued = true;
    }
    if (issued && side === this.humanSide) {
      this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
      this.messages.push({ side, text: '🎯 部队正在轰炸河谷大桥！', ttl: 95 });
    }
    return issued;
  }

  cmdHarvest(side, ids, x, y, queued = false) {
    const hasPoint = Number.isFinite(x) && Number.isFinite(y);
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.type !== 'harvester' || u.side !== side || u.dead) continue;
      if (queued && u.order && u.order.type !== 'idle' && u.order.type !== 'harvest') {
        this.queueOrder(u, hasPoint ? { type: 'harvest', x, y } : { type: 'harvest' });
        continue;
      }
      u.oq = [];
      // V66 响应玩家右键指定矿区：精确派往点击点最近的矿脉并记忆首选矿场，直到该矿区采空才回退默认矿区
      const ore = hasPoint ? findNearestOre(this, x, y, u.id, side) : null;
      if (ore) {
        u.harvest = { state: 'toOre', oreTx: ore.x, oreTy: ore.y, timer: 0, prefX: ore.x + 0.5, prefY: ore.y + 0.5, oreStallN: 0, oreStallX: u.x, oreStallY: u.y };
        u.order = { type: 'harvest' };
        this.setPath(u, ore.x + 0.5, ore.y + 0.5);
      } else {
        u.harvest = { state: 'idle', timer: 0 };
        u.order = { type: 'harvest' };
      }
    }
    if (side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
  }

  cmdCapture(side, ids, targetId, queued = false) {
    const target = this.entities.get(targetId);
    if (target?.kind !== 'building' || this.allied(side, target.side) || BUILDINGS[target.type]?.explosiveTrap) return false;
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || u.dead || !UNITS[u.type]?.capture) continue;
      if (queued && u.order && u.order.type !== 'idle') { this.queueOrder(u, { type: 'capture', targetId }); continue; }
      u.oq = [];
      u.path = null;
      u.targetId = null;
      u.repathCd = 0;
      u.order = { type: 'capture', targetId };
    }
    if (side === this.humanSide && ids.length) this.events.push({ type: 'move', heavy: false, unitClass: 'eng' });
  }

  // PR #31 工程师战地焊修（右键受损友军地面载具/机甲免费前线焊修；右键受损友军建筑立即抢修 +35% HP）
  cmdFieldRepair(side, ids, targetId, queued = false) {
    const t = this.entities.get(targetId);
    if (!t || t.dead || !this.allied(side, t.side) || t.hp >= t.maxHp - 0.5) return false;
    const validVeh = t.kind === 'unit' && !UNITS[t.type]?.inf && !UNITS[t.type]?.fly;
    const validBld = t.kind === 'building' && !BUILDINGS[t.type]?.indestructible;
    if (!validVeh && !validBld) return false;
    let sent = 0;
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || u.dead || !UNITS[u.type]?.capture || u.id === t.id) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'fieldRepair', targetId });
        sent++;
        continue;
      }
      u.oq = [];
      u.path = null;
      u.targetId = null;
      u.repathCd = 0;
      u.order = { type: 'fieldRepair', targetId };
      sent++;
    }
    if (sent && side === this.humanSide) this.events.push({ type: 'move', heavy: false, unitClass: 'eng' });
    return sent > 0;
  }

  // PR #25 步兵进驻城市战术堡垒（中立或己方）
  cmdGarrison(side, ids, targetId, queued = false) {
    const b = this.entities.get(targetId);
    if (!b || b.dead || b.kind !== 'building') return false;
    let sent = 0;
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || !canUnitGarrison(u, b)) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'garrison', targetId });
        sent++;
        continue;
      }
      u.oq = [];
      u.path = null;
      u.targetId = null;
      u.repathCd = 0;
      u.order = { type: 'garrison', targetId };
      sent++;
    }
    if (sent && side === this.humanSide) this.events.push({ type: 'move', heavy: false, unitClass: 'inf' });
    return sent > 0;
  }

  // PR #25 地面单位登乘两栖气垫登陆艇
  cmdEmbark(side, ids, targetId, queued = false) {
    const t = this.entities.get(targetId);
    if (!t || t.dead || t.kind !== 'unit' || t.side !== side) return false;
    let sent = 0;
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || !canUnitEmbark(u, t)) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'embark', targetId });
        sent++;
        continue;
      }
      u.oq = [];
      u.path = null;
      u.targetId = null;
      u.repathCd = 0;
      u.order = { type: 'embark', targetId };
      sent++;
    }
    if (sent && side === this.humanSide) this.events.push({ type: 'move', heavy: this.idsHeavy(ids), unitClass: this.idsVoiceClass(ids) });
    return sent > 0;
  }

  // PR #25 一键撤离堡垒或卸载登陆艇
  cmdUnloadOne(side, id, index) {
    const e = this.entities.get(id);
    if (!e || e.dead || e.side !== side) return null;
    if (e.kind === 'building') return evacuateGarrisonOne(this, side, e, index);
    if (e.kind === 'unit') return unloadTransportOne(this, side, e, index);
    return null;
  }

  cmdEvacuate(side, ids) {
    let any = false;
    for (const id of ids || []) {
      const e = this.entities.get(id);
      if (!e || e.dead || e.side !== side) continue;
      if (e.kind === 'building' && e.garrison?.length) {
        if (evacuateGarrison(this, side, e, false)) any = true;
      } else if (e.kind === 'unit' && e.cargo?.length) {
        if (unloadTransport(this, side, e, false)) any = true;
      }
    }
    return any;
  }

  cmdDeploy(side, ids) {
    let anySiege = false;
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || u.dead) continue;
      // PR #25 统一 D 键：驻防堡垒撤离 / 两栖气垫登陆艇靠岸卸载
      if (u.kind === 'building' && u.garrison?.length) {
        evacuateGarrison(this, side, u, false);
        continue;
      }
      if (u.kind === 'building' && (u.type === 'barracks' || u.type === 'factory')) {
        this.cmdToggleLoop(side, [u.id]);
        continue;
      }
      // V111 经典红警：建造厂按 [D] 重新打包为机动基地车（MCV），保留血量比例并退还排产/待放费用！
      if (u.kind === 'building' && u.type === 'yard') {
        const yards = this.buildingsOf(side).filter(b => b.type === 'yard');
        if (this.rift && yards.length <= 1) {
          if (side === this.humanSide) {
            this.messages.push({ side, text: '星核模式需保留至少一座建造厂用于白隼复活', ttl: 90 });
            this.events.push({ type: 'error' });
          }
          continue;
        }
        // V191: 严格按实际队列项退还一次（已完工待放项仍在 u.queue[0]，绝不二次退款，亦绝不残留免费 placing）
        const pItem = this.sides[side]?.placing || null;
        const ownsPlacing = !!(pItem && u.queue?.[0] === pItem && (u.progress || 0) >= buildTicks(BUILDINGS[pItem] || { buildTime: 1 }));
        const refundedPlacing = !!(pItem && (u.queue || []).includes(pItem));
        for (const qItem of u.queue || []) {
          this.refundProduction(side, qItem);
        }
        u.queue = [];
        u.progress = 0;
        if (ownsPlacing) {
          this.sides[side].placing = null;
        } else if (yards.length <= 1 && pItem) {
          // 仅当 placing 不在本厂已退队列中（如孤立待放态）时补退 1×，绝不双倍退款
          if (!refundedPlacing) this.refundProduction(side, pItem);
          this.sides[side].placing = null;
        }
        for (let dy = 0; dy < u.h; dy++) {
          for (let dx = 0; dx < u.w; dx++) {
            const ci = this.idx(u.tx + dx, u.ty + dy);
            if (this.bgrid[ci] === u.id) this.bgrid[ci] = -1;
          }
        }
        const hpRatio = u.hp / Math.max(1, u.maxHp);
        const cx = u.x, cy = u.y;
        const oldId = u.id;
        this.entities.delete(u.id);
        const mcv = this.addUnit(side, 'mcv', cx, cy);
        mcv.hp = Math.max(1, Math.min(mcv.maxHp, Math.round(mcv.maxHp * hpRatio)));
        mcv._repackedFrom = oldId;
        this.terrainVersion++;
        updatePower(this);
        this.fx.push({ type: 'pulse', side, x: cx, y: cy, r: 1.85, ttl: 16, max: 16 });
        if (side === this.humanSide) {
          this.events.push({ type: 'siege', x: cx, y: cy });
          this.messages.push({ side, text: '🚛 建造厂已打包为机动基地车！可转移至新矿区后按 D 重新展开', ttl: 130 });
        }
        continue;
      }
      if (u.kind === 'unit' && u.cargo?.length) {
        if (isNearLandShore(this, u.x, u.y, 2)) {
          unloadTransport(this, side, u, false);
        } else {
          const shore = findNearestShoreTile(this, u.x, u.y, 24);
          if (shore) {
            u.oq = [];
            u.order = { type: 'unloadAt', x: shore.x, y: shore.y };
            this.setPath(u, shore.x, shore.y);
            if (side === this.humanSide) {
              this.messages.push({ side, text: '🚤 两栖登陆艇正自动驶向最近海岸抢滩卸载！', ttl: 105 });
              this.events.push({ type: 'move', heavy: true });
            }
          } else {
            unloadTransport(this, side, u, false);
          }
        }
        continue;
      }
      // V133 采矿车载矿时按 [D] 立即中断采矿奔赴最近在线精炼厂卸矿变现
      if (u.kind === 'unit' && u.type === 'harvester' && (u.load || 0) > 0) {
        this.cmdReturnOre(side, [u.id]);
        continue;
      }
      // PR #32 工程师按 [D] 在前方布设 3 枚反装甲潜伏地雷阵（$200，12s CD）
      if (u.kind === 'unit' && UNITS[u.type]?.capture) {
        deployMinefield(this, side, u);
        continue;
      }
      // M5 远程火箭炮/长剑导弹车：D 键切换架设模式（固定阵地，射程 +2.5，装填 -20%）
      if (UNIT_SKILLS.siege.units.includes(u.type)) {
        u.sieged = !u.sieged;
        u.path = null;
        u.oq = [];
        if (u.sieged) {
          u.order = { type: 'hold', x: u.x, y: u.y };
          this.fx.push({ type: 'pulse', side, x: u.x, y: u.y, r: 1.15, ttl: 12, max: 12 });
          if (side === this.humanSide) {
            this.events.push({ type: 'siege', x: u.x, y: u.y });
            if (!anySiege) this.messages.push({ side, text: `⚙ ${UNITS[u.type].name}已架设：射程 +${UNIT_SKILLS.siege.rangeBonus}、装填 -20%（再按 D 收起）`, ttl: 110 });
          }
        } else {
          u.order = { type: 'idle' };
          if (side === this.humanSide) {
            this.events.push({ type: 'select', heavy: true });
            if (!anySiege) this.messages.push({ side, text: `${UNITS[u.type].name}已收起支架，恢复机动`, ttl: 80 });
          }
        }
        anySiege = true;
        continue;
      }
      const deploys = UNITS[u.type]?.deploys;
      if (!deploys) continue;
      const def = BUILDINGS[deploys];
      const spot = findNearestDeployFootprint(this, Math.floor(u.x) - 1, Math.floor(u.y) - 1, def.w, def.h, 2);
      if (!spot) {
        if (side === this.humanSide) { this.messages.push({ side, text: '此处无法展开', ttl: 60 }); this.events.push({ type: 'error' }); }
        continue;
      }
      const { tx, ty } = spot;
      // 脚印内的单位先推出去（与 cmdPlace 一致）：哨兵先占位，防止被推进同脚印相邻格
      for (let dy = 0; dy < def.h; dy++)
        for (let dx = 0; dx < def.w; dx++)
          this.bgrid[this.idx(tx + dx, ty + dy)] = -2;
      for (const v of this.unitsInFootprint(tx, ty, def.w, def.h)) {
        const alt = nearestOpen(this, Math.floor(v.x), Math.floor(v.y), 6);
        if (alt) { v.x = alt.x + 0.5; v.y = alt.y + 0.5; v.path = null; }
      }
      const hpRatio = u.hp / Math.max(1, u.maxHp);
      const oldId = u.id;
      this.entities.delete(u.id);
      const nb = this.addBuilding(side, deploys, tx, ty);
      nb.hp = Math.max(1, Math.min(nb.maxHp, Math.round(nb.maxHp * hpRatio)));
      nb._unpackedFrom = oldId;
      nb.buildAnim = nb.maxBuildAnim = 24;
      this.fx.push({ type: 'buildUnfold', x: nb.x, y: nb.y, w: nb.w, h: nb.h, side, ttl: 24, max: 24 });
      if (side === this.humanSide) this.events.push({ type: 'place' });
    }
  }

  cmdStop(side, ids) {
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.side !== side || u.dead) continue;
      if (u.kind === 'building') {
        if (u.weapon) {
          u.focusTargetId = null;
          u.targetId = null;
        }
        continue;
      }
      if (u.kind !== 'unit') continue;
      u.oq = []; // 停止=清空队列
      u.order = { type: 'idle' };
      u.path = null; u.targetId = null;
      if (u.type === 'harvester') u.order = { type: 'harvest' };
    }
  }

  // V163 指定海滩坐标自动抢滩卸载（到达近岸即刻自动放下全部载员）
  cmdUnloadAt(side, ids, x, y, queued = false) {
    const gx = clamp(x, 1, this.w - 1), gy = clamp(y, 1, this.h - 1);
    const shore = isNearLandShore(this, gx, gy, 1) ? { x: gx, y: gy } : findNearestShoreTile(this, gx, gy, 16);
    if (!shore) return false;
    let any = false;
    for (const id of ids || []) {
      const u = this.entities.get(id);
      if (!u || u.dead || u.kind !== 'unit' || u.side !== side || !u.cargo?.length) continue;
      if (queued && u.order && u.order.type !== 'idle') {
        this.queueOrder(u, { type: 'unloadAt', x: shore.x, y: shore.y });
      } else {
        u.oq = [];
        u.order = { type: 'unloadAt', x: shore.x, y: shore.y };
        this.setPath(u, shore.x, shore.y);
      }
      any = true;
    }
    if (any && side === this.humanSide) {
      this.events.push({ type: 'unloadAt', x: shore.x, y: shore.y });
    }
    return any;
  }

  cmdClearRally(side, id) {
    const b = this.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead || !b.rally) return false;
    b.rally = null;
    if (side === this.humanSide) {
      this.messages.push({ side, text: `🚩 ${BUILDINGS[b.type].name}集结点已清除`, ttl: 95 });
    }
    return true;
  }

  cmdRally(side, id, x, y, attackMove = false, followId = null, oreRally = false) {
    const b = this.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side) return false;
    const anchor = followId != null ? this.entities.get(followId) : null;
    if (anchor && anchor.kind === 'unit' && !anchor.dead && this.allied(side, anchor.side)) {
      b.rally = { x: anchor.x, y: anchor.y, followId: anchor.id, attackMove: !!attackMove };
      if (side === this.humanSide) {
        const uName = UNITS[anchor.type]?.name || anchor.type;
        this.messages.push({ side, text: `🚩 ${BUILDINGS[b.type].name}集结点已跟随「${uName}」（出兵自动增援并归队）`, ttl: 105 });
      }
      return true;
    }
    if (oreRally && this.tileAt(Math.floor(x), Math.floor(y)) === T.ORE) {
      b.rally = { x, y, oreRally: true };
      if (side === this.humanSide) {
        this.messages.push({ side, text: `⛏ ${BUILDINGS[b.type].name}集结点已定向至指定矿区（新矿车自动前往）`, ttl: 100 });
      }
      return true;
    }
    b.rally = attackMove ? { x, y, attackMove: true } : { x, y };
    if (attackMove && side === this.humanSide) {
      this.messages.push({ side, text: `⚔ ${BUILDINGS[b.type].name}已设为「攻击移动」前线集结点！`, ttl: 95 });
    }
    return true;
  }

  // PR #35 兵营/战车工厂无限循环造兵开关（队列完工且资金充足时自动续排同款单位，限非唯一英雄）
  cmdToggleLoop(side, ids) {
    let any = false;
    let turnedOn = false;
    let firstName = '';
    for (const id of ids || []) {
      const b = this.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
      if (b.type !== 'barracks' && b.type !== 'factory') continue;
      b.repeatLoop = !b.repeatLoop;
      if (!any) { turnedOn = b.repeatLoop; firstName = BUILDINGS[b.type].name; }
      any = true;
    }
    if (any && side === this.humanSide) {
      this.events.push({ type: 'select', heavy: true });
      this.messages.push({
        side,
        text: turnedOn
          ? `🔁 ${firstName}已开启循环造兵（资金充足时自动续排，按 D 关闭）`
          : `${firstName}已关闭循环造兵`,
        ttl: 110,
      });
    }
    return any;
  }

  // V120: 经典红警建筑选择性断电节能（低电危急时刻关停非核心耗电建筑如雷达/工厂，瞬间恢复前线光棱/磁暴塔供电！）
  cmdTogglePower(side, ids) {
    const eligible = [];
    for (const id of ids || []) {
      const b = this.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
      if (b.type === 'yard' || (BUILDINGS[b.type]?.power || 0) >= 0) continue; // 建造厂与发电设施不可断电待机
      eligible.push(b);
    }
    if (!eligible.length) return false;
    const turnOff = eligible.some(b => !b.poweredOff);
    let saved = 0;
    for (const b of eligible) {
      b.poweredOff = turnOff;
      saved += -(BUILDINGS[b.type]?.power || 0);
    }
    updatePower(this);
    const anchor = eligible[0];
    if (side === this.humanSide) {
      this.events.push({ type: 'powerToggle', on: !turnOff, x: anchor.x, y: anchor.y });
      this.messages.push({
        side,
        text: turnOff
          ? `⏻ 已断电待机 ${eligible.length} 座建筑（节电 +${saved}⚡，按 U 恢复）`
          : `⚡ 已恢复供电 ${eligible.length} 座建筑`,
        ttl: 105,
      });
    }
    return true;
  }

  // V152: 经典红警生产队列暂挂 / 恢复（ON HOLD）：冻结单座产线（含建造厂/兵营/工厂/雷达）建造进度且完整保留进度与队列，不断电、不撤单
  cmdToggleHoldProd(side, ids) {
    const eligible = [];
    for (const id of ids || []) {
      const b = this.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== side || b.dead) continue;
      if (!BUILDINGS[b.type]?.produces?.length) continue;
      eligible.push(b);
    }
    if (!eligible.length) return false;
    const turnHold = eligible.some(b => !b.prodPaused);
    for (const b of eligible) b.prodPaused = turnHold;
    if (side === this.humanSide) {
      const firstName = BUILDINGS[eligible[0].type].name;
      this.events.push({ type: 'prodHold', paused: turnHold, x: eligible[0].x, y: eligible[0].y });
      this.messages.push({
        side,
        text: turnHold
          ? (eligible.length > 1 ? `⏸ 已暂挂 ${eligible.length} 座产线生产（保留进度）` : `⏸ ${firstName}生产已暂挂（保留进度，点击恢复）`)
          : (eligible.length > 1 ? `▶ 已恢复 ${eligible.length} 座产线生产` : `▶ ${firstName}生产已恢复继续`),
        ttl: 95,
      });
    }
    return true;
  }

  // V123: 紧急电网减载 / 一键恢复待机建筑（Alt+U）：低电时按低优先级依次关停非防御建筑直至恢复正电，富余时按高优先级自动重启待机建筑
  cmdShedPower(side) {
    const pwr = this.power?.[side];
    if (!pwr) return false;
    const myBlds = this.buildingsOf(side).filter(b => !b.dead);
    if (pwr.low) {
      const deficit = Math.max(0, pwr.demand - pwr.supply);
      if (deficit <= 0) {
        if (side === this.humanSide) {
          this.messages.push({ side, text: '⚠ 电网正遭渗透短路瘫痪，需等待电力恢复', ttl: 95 });
          this.events.push({ type: 'error' });
        }
        return false;
      }
      const shedRank = b => {
        if (b.type === 'repair') return 0;
        if ((b.type === 'barracks' || b.type === 'factory') && !(b.queue?.length)) return 1;
        if (b.type === 'radar') return 2;
        if (b.type === 'barracks' || b.type === 'factory') return 3;
        if (b.type === 'refinery') return 9;
        return 4;
      };
      const candidates = myBlds
        .filter(b => !b.poweredOff && b.type !== 'yard' && !b.weapon && (BUILDINGS[b.type]?.power || 0) < 0)
        .sort((a, b) => shedRank(a) - shedRank(b) || a.id - b.id);
      if (!candidates.length) {
        if (side === this.humanSide) {
          this.messages.push({ side, text: '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！', ttl: 105 });
          this.events.push({ type: 'error' });
        }
        return false;
      }
      let activeRefs = myBlds.filter(b => b.type === 'refinery' && !b.poweredOff).length;
      let saved = 0;
      let count = 0;
      let anchor = null;
      for (const b of candidates) {
        const gain = -(BUILDINGS[b.type]?.power || 0);
        // V198: 唯一精炼厂绝不白白断电拖垮经济——仅当关停它确实能填平缺电恢复防御塔时才允许减载
        if (b.type === 'refinery' && activeRefs <= 1 && (saved + gain < deficit)) continue;
        b.poweredOff = true;
        if (b.type === 'refinery') activeRefs--;
        saved += gain;
        count++;
        if (!anchor) anchor = b;
        if (saved >= deficit) break;
      }
      if (!count) {
        if (side === this.humanSide) {
          this.messages.push({ side, text: '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！', ttl: 105 });
          this.events.push({ type: 'error' });
        }
        return false;
      }
      updatePower(this);
      if (side === this.humanSide) {
        this.events.push({ type: 'powerToggle', on: false, x: anchor.x, y: anchor.y });
        if (!this.power[side].low) {
          this.messages.push({ side, text: `⚡ 紧急减载成功：关停 ${count} 座非防御建筑（+${saved}⚡），防线电力已恢复！`, ttl: 120 });
        } else {
          const remain = Math.max(0, this.power[side].demand - this.power[side].supply);
          this.messages.push({ side, text: `⚡ 已紧急减载 ${count} 座建筑（+${saved}⚡），仍缺 ${remain}⚡——请补建电厂！`, ttl: 120 });
        }
      }
      return true;
    }

    const offline = myBlds.filter(b => b.poweredOff);
    if (!offline.length) return false;
    const restoreRank = b => {
      if (b.weapon) return 0;
      if (b.type === 'refinery') return 1;
      if (b.type === 'factory' || b.type === 'barracks') return 2;
      if (b.type === 'radar') return 3;
      if (b.type === 'repair') return 4;
      return 5;
    };
    offline.sort((a, b) => restoreRank(a) - restoreRank(b) || a.id - b.id);
    let surplus = Math.max(0, pwr.supply - pwr.demand);
    let restored = 0;
    let used = 0;
    let anchor = null;
    for (const b of offline) {
      const drain = -(BUILDINGS[b.type]?.power || 0);
      if (drain <= surplus) {
        b.poweredOff = false;
        surplus -= drain;
        used += drain;
        restored++;
        if (!anchor) anchor = b;
      }
    }
    if (restored > 0) {
      updatePower(this);
      if (side === this.humanSide) {
        this.events.push({ type: 'powerToggle', on: true, x: anchor.x, y: anchor.y });
        this.messages.push({ side, text: `⚡ 已自动恢复 ${restored} 座待机建筑供电（消耗 ${used}⚡）`, ttl: 110 });
      }
      return true;
    }
    if (side === this.humanSide) {
      this.messages.push({ side, text: `⚠ 当前富余电力（+${surplus}⚡）不足以重启待机建筑，请先补建电厂`, ttl: 105 });
      this.events.push({ type: 'error' });
    }
    return false;
  }
  cmdRepairBuilding(side, id) {
    const b = this.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || b.dead) return false;
    if (b.hp >= b.maxHp && !b.repairSelf) return false;
    b.repairSelf = !b.repairSelf;
    if (side === this.humanSide) this.events.push({ type: 'repair', on: b.repairSelf, x: b.x, y: b.y });
    return true;
  }

  // V117: 全基地受损建筑一键同步抢修（未全开则全部开启，已全开则统一切关）
  cmdRepairAll(side) {
    const damaged = this.buildingsOf(side).filter(b => !b.dead && b.hp < b.maxHp - 0.5);
    if (!damaged.length) return false;
    const needStart = damaged.filter(b => !b.repairSelf);
    const turnOn = needStart.length > 0;
    for (const b of damaged) b.repairSelf = turnOn;
    const anchor = damaged[0];
    if (side === this.humanSide) {
      this.events.push({ type: 'repair', on: turnOn, x: anchor.x, y: anchor.y });
      this.messages.push({
        side,
        text: turnOn
          ? `🔧 已启动 ${needStart.length} 座受损建筑全基地同步抢修`
          : '🔧 已暂停全基地建筑同步维修',
        ttl: 100,
      });
    }
    return true;
  }

  // V203: 主动变卖建筑时全额退还已预付的生产/研发队列（战毁仍不退款）
  refundQueuedProduction(side, building) {
    if (!building?.queue?.length) return 0;
    let refunded = 0;
    if (building.type === 'yard' && this.sides[side]?.placing === building.queue[0]) {
      this.sides[side].placing = null;
    }
    for (const item of building.queue) {
      const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
      if (!def?.cost) continue;
      this.credits[side] += def.cost;
      if (this.stats[side]) this.stats[side].spent = Math.max(0, (this.stats[side].spent || 0) - def.cost);
      refunded += def.cost;
    }
    building.queue.length = 0;
    building.progress = 0;
    return refunded;
  }

  cmdSell(side, id) {
    const b = this.entities.get(id);
    if (!b || b.kind !== 'building' || b.side !== side || BUILDINGS[b.type]?.neutral) return false;
    const baseRefund = Math.floor(BUILDINGS[b.type].cost / 2);
    const queueRefund = this.refundQueuedProduction(side, b);
    const totalRefund = baseRefund + queueRefund;
    this.credits[side] += baseRefund;
    if (side === this.humanSide) {
      this.fx.push({ type: 'text', text: `+$${totalRefund}`, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
      this.events.push({ type: 'sell', x: b.x, y: b.y }); // 建筑液压折叠回收 + 回款声
    }
    this.killEntity(b);
    return true;
  }

  // V129+V203 批量变卖选中建筑（混合选区自动保护建造厂防误卖，合计建筑 50% + 排队全额返现）
  cmdSellMany(side, ids) {
    const raw = [];
    const seen = new Set();
    for (const id of ids || []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const b = this.entities.get(id);
      if (!b || b.kind !== 'building' || b.side !== side || b.dead || BUILDINGS[b.type]?.neutral) continue;
      raw.push(b);
    }
    if (!raw.length) return false;
    const targets = raw.length > 1 ? raw.filter(b => b.type !== 'yard') : raw;
    if (!targets.length) return false;
    if (targets.length === 1) return this.cmdSell(side, targets[0].id);
    let total = 0;
    const anchor = targets[0];
    for (const b of targets) {
      const baseRefund = Math.floor(BUILDINGS[b.type].cost / 2);
      const queueRefund = this.refundQueuedProduction(side, b);
      const refund = baseRefund + queueRefund;
      this.credits[side] += baseRefund;
      total += refund;
      if (side === this.humanSide) {
        this.fx.push({ type: 'text', text: `+$${refund}`, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
      }
      this.killEntity(b);
    }
    if (side === this.humanSide) {
      this.events.push({ type: 'sell', x: anchor.x, y: anchor.y });
      this.messages.push({ side, text: `💰 已批量回收 ${targets.length} 座建筑（+$${total}）`, ttl: 100 });
    }
    return true;
  }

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
      * (this.subFaction?.[side]?.superCdMul ?? 1)
      * (hasTechUplink(this, side) ? TERRAIN_RULES.uplink.cdMul : 1);
    this.superCd[side] = Math.max(150, Math.round(ECON.super.cooldown * cdScale));
    if (this.stats[side]) this.stats[side].superFired++; // 超武发射次数战报
    this.fx.push({ type: isNuke ? 'nukeAim' : 'ionAim', x, y, ttl: ECON.super.delay, max: ECON.super.delay, side });
    this.strikes.push({ x, y, t: ECON.super.delay, max: ECON.super.delay, side, kind });
    this.events.push({ type: 'superLaunch', kind, x, y });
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
      if (def.fly || def.inf || !u.weapon || u.type === 'falcon') continue;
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
    // 到达修理厂即解除自动标记（修理厂 updateRepairPads 接管回血）
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || !u.autoRepair) continue;
      if (u.order?.type !== 'move' || u.path) continue;
      u.autoRepair = false;
      u.order = { type: 'idle' };
    }
  }

  // 修理厂：范围内友军地面载具持续维修（按耐久扣费，断电待机暂停）
  updateRepairPads() {
    for (const b of this.entities.values()) {
      if (b.kind !== 'building' || b.dead || b.poweredOff || !BUILDINGS[b.type].repair) continue;
      for (const u of this.entities.values()) {
        if (u.kind !== 'unit' || u.dead || u.side !== b.side || u.hp >= u.maxHp) continue;
        const def = UNITS[u.type];
        if (def.fly || def.inf) continue;
        if (dist(u.x, u.y, b.x, b.y) > ECON.repair.radius) continue;
        const repMul = this.subFaction?.[b.side]?.repairMul || 1;
        const heal = Math.min((ECON.repair.rate * repMul) / TICK_RATE, u.maxHp - u.hp, this.credits[b.side] / ECON.repair.costPerHp);
        if (heal <= 0) continue;
        u.hp += heal;
        cleanseRepairDebuffs(u);
        this.credits[b.side] -= heal * ECON.repair.costPerHp;
        if (this.tickCount % 8 === 0) this.fx.push({ type: 'repair', side: u.side, x: u.x, y: u.y, x1: b.x, y1: b.y, ttl: 9, max: 9 });
        // V269 采矿车在修理厂修满（>=98% HP）自动恢复采矿作业，告别撤修后滞留厂区空转
        if (u.type === 'harvester' && u.hp >= u.maxHp * 0.98
          && (!u.order || u.order.type === 'idle' || u.order.reverse || u.order.type === 'move')) {
          u.order = { type: 'harvest' };
          u.harvest = { ...(u.harvest || {}), state: 'idle', scanCd: 0 };
          u.path = null;
        }
      }
    }
  }

  // 中立补给站 & 战略油井持续产出资金
  updateHospitals() {
    const hosps = [];
    for (const b of this.entities.values()) {
      if (b.kind === 'building' && !b.dead && b.type === 'hospital' && this.sides[b.side]) hosps.push(b);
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
      if (b.type !== 'outpost' && b.type !== 'derrick') continue;
      const base = b.type === 'derrick' ? TERRAIN_RULES.derrick.income : ECON.neutral.income;
      const income = Math.round(base * mul);
      this.credits[b.side] += income;
      if (b.side === this.humanSide) {
        const tag = b.type === 'derrick' ? `🛢 +$${income}` : `+$${income}`;
        this.fx.push({ type: 'text', text: tag, color: '#ffd866', x: b.x, y: b.y - 0.9, ttl: 80, max: 80 });
        this.events.push({ type: 'deposit', x: b.x, y: b.y });
      }
      this.fx.push({ type: 'landmarkPulse', kind: b.type, side: b.side, x: b.x, y: b.y, r: 2.3, ttl: 20, max: 20 });
    }
  }

  // 编队分离：同高度层单位半径互斥，避免大兵团叠罗汉（空间哈希 O(n)）
  // 检查 3×3 邻域格：只查本格会漏掉骑在格线两侧的重叠对（格宽 0.5 < 分离直径 0.84）
  separateUnits() {
    const grid = new Map();
    for (const u of this.entities.values()) {
      if (u.kind !== 'unit' || u.dead) continue;
      const k = (Math.floor(u.x * 2) * 1000 + Math.floor(u.y * 2));
      let cell = grid.get(k);
      if (!cell) grid.set(k, (cell = []));
      cell.push(u);
    }
    const R = 0.42, R2 = R * R;
    for (const [k, cell] of grid) {
      const cx = Math.floor(k / 1000), cy = k % 1000;
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i];
        const aFly = !!UNITS[a.type]?.fly;
        // 本格 + 右/下方向邻格（方向去重保证每对只算一次，避免双向重复推挤加倍）
        for (let gy = 0; gy <= 1; gy++) {
          for (let gx = -1; gx <= 1; gx++) {
            if (gy === 0 && gx < 0) continue; // 左/上邻格由对方格子处理
            const nk = (cx + gx) * 1000 + (cy + gy);
            const other = nk === k ? cell : grid.get(nk);
            if (!other) continue;
            for (let j = nk === k ? i + 1 : 0; j < other.length; j++) {
              const b = other[j];
              if (b.id === a.id || !!UNITS[b.type]?.fly !== aFly) continue; // 空地分层
              const dx = b.x - a.x, dy = b.y - a.y;
              const d2 = dx * dx + dy * dy;
              if (d2 >= R2) continue;
              const d = Math.sqrt(d2), push = (R - d) * 0.06;
              // 生产集结点可能完全重合；固定初始方向，不消耗对局随机数。
              const px = d ? dx / d * push : push, py = d ? dy / d * push : 0;
              // 前向阻挡检查：分离不许把单位推进建筑/岩石（否则会卡在 footprint 里）
              const aAmp = !!UNITS[a.type]?.amphibious;
              const bAmp = !!UNITS[b.type]?.amphibious;
              const nax = a.x - px, nay = a.y - py;
              if (aFly || !this.isBlocked(Math.floor(nax), Math.floor(nay), aAmp)) { a.x = nax; a.y = nay; }
              const nbx = b.x + px, nby = b.y + py;
              if (aFly || !this.isBlocked(Math.floor(nbx), Math.floor(nby), bAmp)) { b.x = nbx; b.y = nby; }
            }
          }
        }
      }
    }
  }

  // ---------- 寻路/移动 ----------
  setPath(u, x, y, snap = true) {
    const def = UNITS[u.type];
    const amp = !!def.amphibious;
    let tx = clamp(Math.floor(x), 0, this.w - 1), ty = clamp(Math.floor(y), 0, this.h - 1);
    if (!def.fly && snap && this.isBlocked(tx, ty, amp) && !this.buildingAt(tx, ty)) {
      const alt = nearestOpen(this, tx, ty, 4, amp);
      if (alt) { tx = alt.x; ty = alt.y; }
    }
    let reach = def.buildingReach;
    if (!this.standardDuel && u.weapon && (u.order?.type === 'attackmove' || u.order?.type === 'attack')) {
      const target = this.buildingAt(tx, ty);
      if (target && this.hostile(u.side, target.side)) {
        const halfDiagonal = Math.hypot(target.w, target.h) / 2;
        reach = Math.max(Math.SQRT1_2, WEAPONS[u.weapon].range - halfDiagonal);
      }
    }
    // V51 确定性每帧寻路预算摊销：前 12 次全图精搜，大波次并发超额时改用 900 步局域精搜防 150ms 卡顿尖峰
    const maxExpand = (++this._pathOps > 12) ? 900 : Infinity;
    const path = findPath(this, u.x, u.y, tx, ty, def.fly, maxExpand, reach, amp);
    u.path = path ?? [];
    u.pathi = 0;
    return path !== null;
  }

  // 巡逻：两点往返，接敌停火（combat 开火不追击），战后继续走当前腿——
  // 只有真正抵达腿终点才翻腿，被战斗打断只重寻同一腿，避免来回抽风
  updatePatrol(u) {
    if (u.targetId) { u.path = null; return; }
    if (u.path) return;
    const tx = u.order.leg ? u.order.x2 : u.order.x1;
    const ty = u.order.leg ? u.order.y2 : u.order.y1;
    if (dist(u.x, u.y, tx, ty) > 1.2) { this.setPath(u, tx, ty); return; }
    u.order.leg = u.order.leg === 1 ? 0 : 1;
    const nx = u.order.leg ? u.order.x2 : u.order.x1;
    const ny = u.order.leg ? u.order.y2 : u.order.y1;
    this.setPath(u, nx, ny);
  }

  // 固守(hold)：原地开火绝不移动；警戒(guard)：锚点 8 格内追击，超出即回位
  updateStance(u) {
    const o = u.order;
    if (o.type === 'hold') { u.path = null; return; }
    const ax = o.x, ay = o.y;
    const t = u.targetId != null ? this.entities.get(u.targetId) : null;
    if (t && !t.dead) {
      if (dist(t.x, t.y, ax, ay) > 8) u.targetId = null; // 牵引绳：放掉跑远的
      else if (!u.path && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
        u.repathCd = 15;
        this.setPath(u, t.x, t.y);
      }
      return;
    }
    if (dist(u.x, u.y, ax, ay) > 0.8 && !u.path) this.setPath(u, ax, ay);
  }

  // V119: 动态护航更新 — 紧跟友军目标并在 8.5 格拴绳内拦截敌军，VIP 阵亡后自动转为原地警戒
  updateEscort(u) {
    const o = u.order;
    const vip = this.entities.get(o.targetId);
    if (!vip || vip.dead || !this.allied(u.side, vip.side)) {
      u.order = { type: 'guard', x: o.x ?? u.x, y: o.y ?? u.y };
      return;
    }
    o.x = vip.x;
    o.y = vip.y;
    const t = u.targetId != null ? this.entities.get(u.targetId) : null;
    if (t && !t.dead) {
      if (dist(t.x, t.y, vip.x, vip.y) > 8.5) u.targetId = null;
      else if (!u.path && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
        u.repathCd = 15;
        this.setPath(u, t.x, t.y);
      }
      return;
    }
    if (dist(u.x, u.y, vip.x, vip.y) > 3.1 && (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
      u.repathCd = 12;
      const ang = ((u.id * 2.39996) % (Math.PI * 2));
      this.setPath(u, clamp(vip.x + Math.cos(ang) * 2.2, 1, this.w - 2), clamp(vip.y + Math.sin(ang) * 2.2, 1, this.h - 2));
    }
  }

  // 抵达后推进队列；返回 true 表示还有后续/循环指令
  arriveAdvance(u) {
    if (typeof u.order?.facing === 'number') u.dir = u.order.facing;
    if (this.popQueued(u)) return true;
    u.order = u.type === 'harvester' ? { type: 'harvest' } : { type: 'idle' };
    return false;
  }

  updateMovement(u) {
    if (u.sieged) { u.path = null; return; }
    if (!u.path) return;
    const wp = u.path[u.pathi];
    if (!wp) { // 空路径（同格下单）：直接推进队列而非罚站
      u.path = null;
      if (u.order?.type === 'move' || u.order?.type === 'attackmove') this.arriveAdvance(u);
      return;
    }
    const isReverse = !!(u.order?.reverse && !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
    const airSubMul = UNITS[u.type]?.fly ? ((this.subFaction?.[u.side]?.airSpeedMul || 1) * ((this.ionStormTicks || 0) > 0 ? 0.80 : 1)) : 1;
    // V75 匀速协同推进：Ctrl+右键/拖拽阵型时快车自动降速与队内最慢重甲齐头并进
    const baseSpeed = (u.order?.convoySpeed > 0) ? Math.min(u.speed, u.order.convoySpeed) : u.speed;
    const step = (baseSpeed * (this.upgrades[u.side]?.speed || 1)
      * airSubMul
      * (this.overdrivePhase ? 1.12 : 1)
      * (u.overclock > 0 ? CRATES.overclockSpeedMul : 1)
      * (isInspiredByAce(this, u) ? ACE_AURA_RULES.speedMul : 1)
      * (u.juggernaut > 0 ? HERO_SKILLS.apoc.speedMul : 1)
      * (u.cripple > 0 ? MINE_RULES.crippleSpeedMul : 1)
      * (u.suppressed > 0 ? TACTIC_RULES.suppressSpeedMul : 1)
      * (isReverse ? REVERSE_SPEED_MUL : 1)
      * (hasTechUplink(this, u.side) ? TERRAIN_RULES.uplink.speedMul : 1)) / TICK_RATE;
    const distance = dist(u.x, u.y, wp.x, wp.y);
    const reached = distance <= step;
    const nextX = reached ? wp.x : u.x + (wp.x - u.x) * step / distance;
    const nextY = reached ? wp.y : u.y + (wp.y - u.y) * step / distance;
    if (!UNITS[u.type].fly && this.isBlocked(Math.floor(nextX), Math.floor(nextY), !!UNITS[u.type].amphibious)) {
      const refinery = u.harvest?.state === 'toRefinery' && this.entities.get(u.harvest.refId);
      const destination = refinery || u.path[u.path.length - 1];
      this.setPath(u, destination.x, destination.y);
      return;
    }
    // PR #26 倒车护前甲：车尾退向目的地，厚重前甲始终正对来敌（免疫 1.45× 侧背暴击）
    if (!reached) u.dir = Math.atan2(wp.y - u.y, wp.x - u.x) + (isReverse ? Math.PI : 0);
    u.x = clamp(nextX, 0.5, this.w - 0.5);
    u.y = clamp(nextY, 0.5, this.h - 0.5);
    // PR #21 / V51 重型履带战车碾压敌方步兵（复用空间哈希 O(1) 邻域查，消除每帧数组拷贝与 O(N²) 卡顿）
    if (CRUSH_UNITS.has(u.type) && !reached) {
      const victims = [];
      forEachInRadius(this, u.x, u.y, 1.0, v => {
        if (v.dead || v.kind !== 'unit' || !UNITS[v.type]?.inf || !this.hostile(u.side, v.side)) return;
        // V89 动力重甲步兵（磁暴步兵 / 沃尔科夫等 uncrushable 或 heavy 护甲步兵）免疫坦克碾压！
        if (UNITS[v.type]?.uncrushable || UNITS[v.type]?.armor === 'heavy') return;
        if (dist(u.x, u.y, v.x, v.y) < 0.68) victims.push(v);
      });
      for (const v of victims) {
        if (v.dead) continue;
        this.fx.push({ type: 'crush', x: v.x, y: v.y, side: u.side, ttl: 16, max: 16 });
        if (u.side === this.humanSide || v.side === this.humanSide) {
          this.fx.push({ type: 'text', text: '碾压!', color: u.side === this.humanSide ? '#ffbe4d' : '#ff6b62', x: v.x, y: v.y - 0.5, ttl: 48, max: 48 });
          this.events.push({ type: 'crush', x: v.x, y: v.y });
        }
        this.killEntity(v, u);
      }
    }
    if (reached) {
      if (++u.pathi >= u.path.length) {
        u.path = null;
        if (u.order?.type === 'move') this.arriveAdvance(u);
        else if (u.order?.type === 'attackmove') {
          if (dist(u.x, u.y, u.order.x, u.order.y) <= 1.5) this.arriveAdvance(u);
          else this.setPath(u, u.order.x, u.order.y); // 被挡停就地重寻
        }
      }
    }
  }

  // ---------- 生产 ----------
  spawnUnitNear(side, type, building) {
    for (let r = 1; r <= 5; r++) {
      for (let dy = -r; dy < building.h + r; dy++) {
        for (let dx = -r; dx < building.w + r; dx++) {
          if (Math.max(0, -dx, dx - building.w + 1) + Math.max(0, -dy, dy - building.h + 1) > r) continue;
          const tx = building.tx + dx, ty = building.ty + dy;
          if (!this.inBounds(tx, ty) || this.isBlocked(tx, ty)) continue;
          if (this.unitAtTile(tx, ty)) continue; // 不和别的单位叠罗汉
          const u = this.addUnit(side, type, tx + 0.5, ty + 0.5);
          this.stats[side].built++;
          if (u.type === 'harvester' && building.rally?.oreRally) {
            const ox = Math.floor(building.rally.x), oy = Math.floor(building.rally.y);
            u.harvest = { state: 'toOre', oreTx: ox, oreTy: oy, timer: 0, prefX: building.rally.x, prefY: building.rally.y, oreStallN: 0, oreStallX: u.x, oreStallY: u.y };
            u.order = { type: 'harvest' };
            this.setPath(u, building.rally.x, building.rally.y);
          } else if (building.rally && u.type !== 'harvester' && (!building.rally.followRift || u.weapon)) {
            let rx = building.rally.x, ry = building.rally.y;
            if (building.rally.followId != null) {
              const anchor = this.entities.get(building.rally.followId);
              if (anchor && !anchor.dead && this.allied(side, anchor.side)) {
                rx = anchor.x; ry = anchor.y;
                building.rally.x = rx; building.rally.y = ry;
              } else {
                delete building.rally.followId;
              }
            }
            const otype = (building.rally.attackMove && u.weapon) ? 'attackmove' : 'move';
            u.order = { ...building.rally, x: rx, y: ry, type: otype };
            this.setPath(u, rx, ry);
          }
          return u;
        }
      }
    }
    return null;
  }

  unitAtTile(tx, ty) {
    for (const u of this.entities.values()) {
      if (u.kind === 'unit' && !u.dead && Math.floor(u.x) === tx && Math.floor(u.y) === ty) return u;
    }
    return null;
  }

  updateProduction(b, lines) {
    if (b.poweredOff || b.prodPaused || !b.queue.length) return;
    const item = b.queue[0];
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    const total = buildTicks(def);
    // 建筑完成但等待放置槽空闲时，停在 100%
    if (BUILDINGS[item] && this.sides[b.side].placing && b.progress >= total) return;
    // 多兵营/多战车工厂并行加速：+35%/座（上限 170%），经济扩张的建造深度
    let rate = this.power[b.side]?.low ? 0.5 : 1;
    if (b.type === 'barracks' || b.type === 'factory') {
      const same = lines?.[b.type] ?? this.buildingsOf(b.side).filter(building => building.type === b.type).length;
      rate *= Math.min(ECON.prodSpeed.cap, 1 + (same - 1) * ECON.prodSpeed.bonus);
    }
    rate *= (this.prodSpeedMul || 1);
    b.progress += rate;
    if (b.progress < total) return;

    if (UPGRADES[item]) {
      // 科技研发完成：全局加成生效（超武授权走 owned 集合，wfire 按武器键入 wf 表）
      const up = UPGRADES[item];
      if (up.effect === 'wfire') {
        const wf = this.upgrades[b.side].wf;
        for (const wk of up.affects) wf[wk] = (wf[wk] ?? 1) * up.value;
      } else if (up.effect !== 'super') {
        const cur = this.upgrades[b.side][up.effect];
        this.upgrades[b.side][up.effect] = ((Number.isFinite(cur) && cur > 0) ? cur : 1) * up.value;
      }
      this.upgrades[b.side].owned.add(item);
      if (item === 'super') this.recordBuildMilestone(b.side, 'super', 'upgrade');
      b.queue.shift(); b.progress = 0;
      if (b.side === this.humanSide) {
        this.messages.push({ side: b.side, text: `${up.name} 研发完成：${up.desc}`, ttl: 180 });
        this.events.push({ type: 'techDone' });
      }
    } else if (BUILDINGS[item]) {
      this.sides[b.side].placing = item;
      if (b.side === this.humanSide) {
        const hint = this.rift ? '按 L 部署或回基地选址' : '点击地图放置';
        this.messages.push({ side: b.side, text: `${def.name} 已就绪，${hint}`, ttl: 180 });
        this.events.push({ type: 'ready', kind: 'building' });
      }
    } else {
      const u = this.spawnUnitNear(b.side, item, b);
      if (!u) { b.progress = total; return; } // 出口被堵，等待
      b.queue.shift(); b.progress = 0;
      consumeStolenVetBlueprint(this, b.side, u);
      // PR #35 循环造兵：若产线已开启循环且资金充足，自动续排同款非唯一兵种
      if (b.repeatLoop && !UNITS[item]?.uniqueHero && b.queue.length < 6) {
        const check = this.canProduce(b.side, item);
        if (check.ok) {
          this.credits[b.side] -= def.cost;
          this.stats[b.side].spent += def.cost;
          b.queue.push(item);
        }
      }
      this.fx.push({ type: 'spawn', x: u.x, y: u.y, ttl: 6, max: 6 }); // 出兵扬尘（渲染层）
      const followId = b.rally?.followId ?? null;
      if (item === 'kirov') {
        // M5 基洛夫升空全图警报广播
        if (b.side === this.humanSide) {
          this.messages.push({ side: b.side, text: '✦ 基洛夫重型飞艇已升空（对建筑伤害 +35%）', ttl: 180 });
          this.events.push({ type: 'kirovAlert', x: u.x, y: u.y, unitId: u.id, followId });
        } else if (!this.observing && this.hostile(this.localSide, b.side)) {
          this.messages.push({ side: this.localSide, text: '⚠ 警告：侦测到敌方基洛夫重型飞艇升空！速建防空火力！', ttl: 220 });
          this.events.push({ type: 'kirovAlert', x: u.x, y: u.y });
          this.alerts.push({ x: u.x, y: u.y, ttl: 150, max: 150, side: this.localSide });
        }
      } else if (UNITS[item]?.uniqueHero) {
        this.fx.push({ type: 'promote', x: u.x, y: u.y, level: 2, ttl: 38, max: 38 });
        if (b.side === this.humanSide) {
          this.messages.push({ side: b.side, text: `✦ 传奇特种英雄「${def.name}」抵达前线！按 W 释放主动终极技！`, ttl: 200 });
          this.events.push({ type: 'ready', kind: 'inf', unitId: u.id, followId });
          this.events.push({
            type: 'dramaBanner', level: 'gold',
            title: `✦ 传奇英雄就位 · ${def.name}`,
            sub: item === 'vanguard' ? '被动光环：周围友军攻速 +15% · [W] 光棱超载新星' : '被动光环：周围友军减伤 15% · [W] 高压磁暴风暴',
          });
        }
      } else if (b.side === this.humanSide) {
        this.messages.push({ side: b.side, text: `${def.name} 训练完成`, ttl: 90 });
        this.events.push({ type: 'ready', kind: UNITS[item].inf ? 'inf' : 'veh', unitId: u.id, followId });
      }
    }
  }

  // ---------- 工程师战地焊修 & 待命自动伴随抢修 ----------
  updateFieldRepair(u) {
    if (u.patchCd > 0) u.patchCd--;
    if (u.order?.type === 'fieldRepair') {
      const t = this.entities.get(u.order.targetId);
      if (!t || t.dead || !this.allied(u.side, t.side) || t.hp >= t.maxHp - 0.25) {
        u.path = null;
        this.arriveAdvance(u);
        return;
      }
      const inRange = t.kind === 'building'
        ? this.distToBuilding(u, t) <= 1.25
        : dist(u.x, u.y, t.x, t.y) <= 2.35;
      if (!inRange) {
        if (!u.path || (u.repathCd = (u.repathCd || 0) - 1) <= 0) {
          u.repathCd = 12;
          this.setPath(u, t.x, t.y);
        }
        return;
      }
      u.path = null;
      u.dir = Math.atan2(t.y - u.y, t.x - u.x);
      if (t.kind === 'building' && (u.patchCd || 0) <= 0) {
        const gain = Math.max(1, Math.min(Math.round(t.maxHp * 0.35), Math.ceil(t.maxHp - t.hp)));
        t.hp = Math.min(t.maxHp, t.hp + gain);
        u.patchCd = 10 * TICK_RATE;
        this.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: t.x, y2: t.y, side: u.side, burst: true, ttl: 16, max: 16 });
        this.events.push({ type: 'weld', x: t.x, y: t.y, heal: gain, patch: true, side: u.side });
        if (u.side === this.humanSide) {
          this.messages.push({ side: u.side, text: `🔧 工程师紧急抢修 ${BUILDINGS[t.type].name}（+${gain} HP）`, ttl: 120 });
        }
        if (t.hp >= t.maxHp - 0.25) this.arriveAdvance(u);
        return;
      }
      const rate = t.kind === 'building' ? 18 : 24;
      const heal = Math.min(rate / TICK_RATE, t.maxHp - t.hp);
      t.hp += heal;
      if (this.tickCount % 6 === 0) {
        this.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: t.x, y2: t.y, side: u.side, ttl: 6, max: 6 });
      }
      if (this.tickCount % 24 === 0) {
        this.events.push({ type: 'weld', x: t.x, y: t.y, heal: Math.round(rate * 0.8), side: u.side });
      }
      return;
    }
    // 待命工程师被动伴随焊修：优先抢修 3.6 格内血量比例最低的受损友军地面载具；
    // V283 扩展：无伤车时自动免费焊修 3.2 格内受损友军建筑/炮塔，并主动前往 5.5 格内已侦测敌雷安全排雷（严守迷雾绝不透视未侦测地雷）
    if ((!u.order || u.order.type === 'idle') && !u.path && this.tickCount % 6 === 0) {
      let best = null, bestRatio = 0.999;
      for (const t of this.entities.values()) {
        if (t.dead || t.kind !== 'unit' || t.id === u.id || !this.allied(u.side, t.side)) continue;
        const d = UNITS[t.type];
        if (!d || d.inf || d.fly) continue;
        if (t.hp >= t.maxHp - 1) continue;
        if (dist(u.x, u.y, t.x, t.y) > 3.6) continue;
        const ratio = t.hp / t.maxHp;
        if (ratio < bestRatio) { bestRatio = ratio; best = t; }
      }
      if (best) {
        u.dir = Math.atan2(best.y - u.y, best.x - u.x);
        const heal = Math.min((24 / TICK_RATE) * 6, best.maxHp - best.hp);
        best.hp += heal;
        this.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: best.x, y2: best.y, side: u.side, ttl: 6, max: 6 });
        if (this.tickCount % 24 === 0) {
          this.events.push({ type: 'weld', x: best.x, y: best.y, heal: 19, side: u.side });
        }
        return;
      }
      // V283 Priority 2: 伴随焊修 3.2 格内受损友军建筑/防线炮塔（免费前线维护，星际 SCV/红警经典质感）
      let bestBld = null, bestBldRatio = 0.999;
      for (const b of this.entities.values()) {
        if (b.dead || b.kind !== 'building' || !this.allied(u.side, b.side)) continue;
        if (b.hp >= b.maxHp - 1) continue;
        if (this.distToBuilding(u, b) > 3.2) continue;
        const ratio = b.hp / b.maxHp;
        if (ratio < bestBldRatio || (ratio === bestBldRatio && bestBld && b.id < bestBld.id)) {
          bestBldRatio = ratio; bestBld = b;
        }
      }
      if (bestBld) {
        u.dir = Math.atan2(bestBld.y - u.y, bestBld.x - u.x);
        const heal = Math.min((18 / TICK_RATE) * 6, bestBld.maxHp - bestBld.hp);
        bestBld.hp += heal;
        this.fx.push({ type: 'weldArc', x1: u.x, y1: u.y, x2: bestBld.x, y2: bestBld.y, side: u.side, ttl: 6, max: 6 });
        if (this.tickCount % 24 === 0) {
          this.events.push({ type: 'weld', x: bestBld.x, y: bestBld.y, heal: 14, side: u.side });
        }
        return;
      }
      // V283 Priority 3: 自动扫除 5.5 格内已侦测的敌方潜伏地雷（绝不穿雾偷看未侦测地雷）
      if (this.mines?.length) {
        let bestMine = null, bestMineD = 5.55;
        for (const m of this.mines) {
          if (m.arm > 0 || !this.hostile(u.side, m.side)) continue;
          const d = dist(u.x, u.y, m.x, m.y);
          if (d <= MINE_RULES.disarmRadius || d >= bestMineD) continue;
          if (!isMineDetectedBySide(this, m, u.side)) continue;
          bestMineD = d;
          bestMine = m;
        }
        if (bestMine) {
          this.setPath(u, bestMine.x, bestMine.y);
          return;
        }
      }
      // V295 Priority 4: 河谷/断桥自动抢修（7.5 格内有断桥或受损 <85% 桥梁维修屋且无敌军近身把守时，待命工程师自动前往重建）
      if (this.bridges?.length) {
        let bestHut = null, bestHutD = 7.55;
        for (const b of this.entities.values()) {
          if (b.dead || b.kind !== 'building' || !BUILDINGS[b.type]?.bridgeHut) continue;
          const br = bridgeById(this, b.bridgeId);
          if (!br || !br.destructible || (!br.broken && br.hp >= br.maxHp * 0.85)) continue;
          const d = dist(u.x, u.y, b.x, b.y);
          if (d >= bestHutD) continue;
          let guarded = false;
          for (const foe of this.entities.values()) {
            if (foe.dead || foe.kind !== 'unit' || !foe.weapon || !this.hostile(u.side, foe.side)) continue;
            if (dist(foe.x, foe.y, b.x, b.y) <= 4.5) { guarded = true; break; }
          }
          if (guarded) continue;
          bestHutD = d;
          bestHut = b;
        }
        if (bestHut) {
          u.repathCd = 0;
          u.order = { type: 'capture', targetId: bestHut.id };
          this.setPath(u, bestHut.x, bestHut.y);
        }
      }
    }
  }

  // ---------- 工程师占领 ----------
  updateCapture(u) {
    const t = this.entities.get(u.order.targetId);
    if (!t || t.dead || this.allied(u.side, t.side)) {
      u.path = null;
      u.targetId = null;
      this.arriveAdvance(u);
      return;
    }
    if (this.distToBuilding(u, t) > UNITS[u.type].buildingReach) {
      if (!u.path && --u.repathCd <= 0) {
        u.repathCd = 15;
        this.setPath(u, t.x, t.y);
      }
      return;
    }
    u.path = null;
    // PR #23 桥梁维修小屋：工程师抵达即刻重建/加固对应跨河大桥（不转移小屋归属，保障永不锁死）
    if (BUILDINGS[t.type]?.bridgeHut) {
      const br = bridgeById(this, t.bridgeId);
      if (br && br.destructible && (br.broken || br.hp < br.maxHp)) {
        repairBridge(this, br, u.side, u);
      } else {
        if (u.side === this.humanSide) this.messages.push({ side: u.side, text: '大桥结构完好无损，无需维修', ttl: 100 });
        u.order = { type: 'idle' };
      }
      return;
    }
    // 中立建筑可直接占领；敌方建筑需先打残（<50%）
    if (t.side === 'neutral' || t.hp < t.maxHp * 0.5) {
      const wasNeutral = t.side === 'neutral';
      const prevSide = t.side;
      // V196: 占领敌方驻军堡垒前先强制驱离原敌军驻员，并重置建筑断电/暂挂私密态
      if (!wasNeutral && t.garrison?.length) {
        evacuateGarrison(this, prevSide, t, true);
      }
      this.discardProduction(t);
      t.side = u.side;
      t.poweredOff = false;
      t.prodPaused = false;
      if (!wasNeutral) applyCaptureSabotageBonus(this, u.side, prevSide, t);
      t.rally = this.defaultRally(t);
      t.repairSelf = false;
      t.targetId = null;
      t.burst = null;
      for (const other of this.entities.values()) {
        if (other === u || !this.allied(other.side, t.side)) continue;
        if (other.burst?.targetId === t.id) other.burst = null;
        const capturing = other.order?.type === 'capture' && other.order.targetId === t.id;
        if (other.targetId !== t.id && !capturing) continue;
        other.targetId = null;
        if (capturing || other.order?.type === 'attack') {
          other.path = null;
          this.arriveAdvance(other);
        }
      }
      const bDef = BUILDINGS[t.type];
      const label = bDef.name;
      // 玩法模式占领奖金 + 战略油井首次占领启动奖金 (+$500)
      const bonus = (wasNeutral ? (this.mode?.captureBonus || 0) : 0) + (wasNeutral ? (bDef.captureBonus || 0) : 0);
      if (bonus) this.credits[u.side] += bonus;
      // 确定性锁步：对全部真人席无条件充能战术狂热（显式传 u.side，不依赖客户端本地 humanSide）
      addSurge(this, 22, t.x, t.y, u.side);
      if (u.side === this.humanSide) {
        const fxTxt = t.type === 'derrick' && bonus ? `🛢 油井启用 +$${bonus}`
          : t.type === 'uplink' ? '🛰 卫星站上线!'
          : t.type === 'hospital' ? '✚ 野战医院上线!'
          : wasNeutral ? (bonus ? `占领！+$${bonus}` : '占领！') : '夺占！';
        this.fx.push({ type: 'text', text: fxTxt, color: t.type === 'uplink' ? '#6df2ff' : '#7ee787', x: t.x, y: t.y - 1, ttl: 95, max: 95 });
        const msgTxt = t.type === 'derrick'
          ? `🛢 已占领${label}！${bonus ? `获启采奖金 +$${bonus}，` : ''}持续产出 +$${TERRAIN_RULES.derrick.income}/5s`
          : t.type === 'uplink'
            ? `🛰 已占领${label}！解锁 13 格雷达视野、指挥官冷却 -20%、全军移速 +10%！`
            : t.type === 'hospital'
              ? `✚ 已占领${label}！全军步兵持续自愈 +${TERRAIN_RULES.hospital.globalHeal} HP/s（院区 ${TERRAIN_RULES.hospital.nearRadius} 格内三倍速 +${TERRAIN_RULES.hospital.nearHeal} HP/s）！`
              : `${wasNeutral ? '已占领中立' : '已占领敌方'}${label}！`;
        this.messages.push({ side: u.side, text: msgTxt, ttl: 165 });
        this.events.push({ type: 'capture' });
        if (t.type === 'derrick' || t.type === 'uplink' || t.type === 'hospital') {
          const enLabel = t.type === 'derrick' ? 'Oil Derrick' : t.type === 'uplink' ? 'Tech Uplink' : 'Field Hospital';
          recordChronicle(this, 'capture', {
            zh: `成功占领${label}${bonus ? `（启采奖金 +$${bonus}）` : ''}！`,
            en: `Captured strategic ${enLabel}${bonus ? ` (+$${bonus} bonus)` : ''}!`,
            x: t.x, y: t.y,
          });
        }
      }
      this.entities.delete(u.id);
    } else {
      if (u.side === this.humanSide) this.messages.push({ side: u.side, text: '目标血量过高，无法占领（需低于50%）', ttl: 120 });
      u.order = { type: 'idle' };
    }
  }

  // ---------- 战争迷雾 ----------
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
      if (entity.dead || !this.sides[entity.side]) continue;
      alive.add(entity.side);
      teams.add(this.teamOf(entity.side));
    }
    for (const side of this.sideIds) {
      if (!alive.has(side)) this.eliminated.add(side);
    }
    const scored = this.teams.find(team => this.rift?.score[team] >= RIFT.goal);
    if (scored || teams.size <= 1) {
      this.winner = scored ?? teams.values().next().value ?? 'draw';
      this.winReason = scored ? '星核达标' : '歼灭';
    } else if (this.timeLimit && this.tickCount >= this.timeLimit) {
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
      const yard = blds.find(b => b.type === 'yard');
      if (this.power[side]?.low && yard && !this.sides[side].placing) {
        const head = yard.queue[0];
        if (head !== 'power' && head !== 'npower') {
          // V66 保护玩家即将完工的建筑进度（>=70% 不强行清零，排在下一顺位）
          const headNeed = head ? (BUILDINGS[head]?.buildTime || 10) * TICK_RATE : Infinity;
          const keepHead = !!head && yard.progress >= headNeed * 0.7;
          const pIdx = yard.queue.findIndex(q => q === 'power' || q === 'npower');
          if (pIdx > 0) {
            if (!keepHead) {
              const [pItem] = yard.queue.splice(pIdx, 1);
              yard.queue.unshift(pItem);
              yard.progress = 0;
            } else if (pIdx > 1) {
              const [pItem] = yard.queue.splice(pIdx, 1);
              yard.queue.splice(1, 0, pItem);
            }
            continue;
          }
          if ((this.credits[side] || 0) >= BUILDINGS.power.cost && yard.queue.length < 6) {
            this.credits[side] -= BUILDINGS.power.cost;
            if (this.stats[side]) this.stats[side].spent += BUILDINGS.power.cost;
            if (keepHead) {
              yard.queue.splice(1, 0, 'power');
            } else {
              yard.queue.unshift('power');
              yard.progress = 0;
            }
            continue;
          }
        }
      }
      const factory = blds.find(b => b.type === 'factory' && !b.poweredOff);
      const harvs = this.unitsOf(side).filter(u => u.type === 'harvester').length;
      if (harvs === 0 && factory && factory.queue[0] !== 'harvester') {
        const headU = factory.queue[0];
        const headUNeed = headU ? (UNITS[headU]?.buildTime || 10) * TICK_RATE : Infinity;
        const keepHeadU = !!headU && factory.progress >= headUNeed * 0.7;
        const hIdx = factory.queue.indexOf('harvester');
        if (hIdx > 0) {
          if (!keepHeadU) {
            factory.queue.splice(hIdx, 1);
            factory.queue.unshift('harvester');
            factory.progress = 0;
          } else if (hIdx > 1) {
            factory.queue.splice(hIdx, 1);
            factory.queue.splice(1, 0, 'harvester');
          }
        } else if (hIdx < 0 && (this.credits[side] || 0) >= UNITS.harvester.cost && factory.queue.length < 6) {
          this.credits[side] -= UNITS.harvester.cost;
          if (this.stats[side]) this.stats[side].spent += UNITS.harvester.cost;
          if (keepHeadU) {
            factory.queue.splice(1, 0, 'harvester');
          } else {
            factory.queue.unshift('harvester');
            factory.progress = 0;
          }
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
        kind: 'credits', amount: 1200, ttl: 2400, max: 2400,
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

  // ---------- 主 tick ----------
  tick() {
    if (this.winner) return;
    this.tickCount++;
    this._pathOps = 0;
    rebuildSpatialIndex(this);

    updatePower(this);
    updateTurretOvercharge(this);
    if (this.mapReveal) {
      let revealExpired = false;
      for (const s of Object.keys(this.mapReveal)) {
        if (this.mapReveal[s] > 0) {
          this.mapReveal[s]--;
          if (this.mapReveal[s] === 0 && this.allied(this.localSide, s)) revealExpired = true;
        }
      }
      if (revealExpired) this.updateFog();
    }
    if (this.tickCount > 0 && this.tickCount % 60 === 0) this.tickAutoMacro();
    if (!this.overdrivePhase && this.tickCount === 7 * 60 * TICK_RATE) this.triggerOverdrivePhase();

    for (const e of [...this.entities.values()]) {
      if (e.dead) continue; // 同 tick 内被击杀的实体立即停摆：死者不再移动/开火/生产
      if (e.flash > 0) e.flash--;
      if (e.recoil > 0) e.recoil--; // 炮管后坐恢复（渲染用）
      if (e.kind === 'unit') {
        if (e.cripple > 0) e.cripple--;
        if (e.mineCd > 0) e.mineCd--;
        // V47 战斗核状态机推进（火力压制/破甲衰减、Boss 二阶段觉醒与蓄力预警推进/打断）
        updateTacticalStates(this, e, splashDamage, applyDamage);
        if (e.dead) continue;
        // 磁暴瘫痪：原地僵直，不能移动不能开火（渲染层冒电火花）
        if (e.stun > 0) { e.stun--; continue; }
        // 停摆看门狗：attackmove/move 有目标无路径无交火、位移 < ε 达 ~45 tick → 强制重寻路+散点
        // （防残留 targetId 修好后其他卡死路径复发：寻路死角/分离推挤/战斗打断丢路径）
        if ((e.order?.type === 'attackmove' || e.order?.type === 'move') && !e.path && !e.targetId) {
          const far = dist(e.x, e.y, e.order.x, e.order.y) > 1.5;
          if (far) {
            const moved = Math.hypot(e.x - (e.stallX ?? e.x), e.y - (e.stallY ?? e.y));
            if (e.stallX === undefined) { e.stallX = e.x; e.stallY = e.y; e.stallN = 0; }
            else if (moved < 0.05) {
              if (++e.stallN >= 45) {
                const jx = e.order.x + (this.rng() - 0.5) * 4, jy = e.order.y + (this.rng() - 0.5) * 4;
                this.setPath(e, jx, jy);
                e.stallN = 0; e.stallX = e.x; e.stallY = e.y;
              }
            } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }
          } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }
        } else { e.stallN = 0; e.stallX = e.x; e.stallY = e.y; }
        this.updateMovement(e);
        if (e.order?.type === 'harvest') updateHarvester(this, e);
        else if (e.order?.type === 'capture') this.updateCapture(e);
        else if (e.order?.type === 'hijack') updateHijackOrder(this, e);
        else if (e.order?.type === 'garrison' || e.order?.type === 'embark' || e.order?.type === 'unloadAt') updateGarrisonAndTransportOrder(this, e);
        if (UNITS[e.type]?.capture && e.order?.type !== 'capture') this.updateFieldRepair(e);
        else if (e.order?.type === 'attackmove' && !e.targetId && !e.path) {
          // P0-1 孪生：已抵达目标（1.5 格内）无事可做 → 转 idle 警戒（索敌照常），不再永远挂着 attackmove；
          // 未抵达 → 重寻路
          if (dist(e.x, e.y, e.order.x, e.order.y) > 1.5) this.setPath(e, e.order.x, e.order.y);
          else this.arriveAdvance(e);
        }
        else if (e.order?.type === 'patrol') this.updatePatrol(e);
        // hold/guard 每 tick 都要跑姿态判定：guard 的 8 格拴绳必须在追击路径存在时也生效，
        // 否则目标跑远后 path 挂着，警戒变成无限追击
        else if ((e.order?.type === 'hold' || e.order?.type === 'guard') && e.weapon) this.updateStance(e);
        else if (e.order?.type === 'escort' && e.weapon) this.updateEscort(e);
        if (e.order?.type === 'attackBridge' && e.weapon) {
          if (e.cooldown > 0) e.cooldown--;
          updateBridgeAttack(this, e, effectiveRange);
        } else if (e.weapon) updateCombat(this, e);
        else if (!e.path && (e.order?.type === 'move' || e.order?.type === 'attackmove')) this.arriveAdvance(e);
      } else {
        if (e._chainFuse > 0) {
          if (--e._chainFuse <= 0) {
            this.killEntity(e, e._chainKiller || null);
            continue;
          }
        }
        if (e.buildAnim > 0) e.buildAnim--;
        if (e.garrison?.length) updateGarrisonFire(this, e, fire);
        this.updateProduction(e, this.productionLines[e.side]);
        if (e.weapon) updateCombat(this, e);
        // 挂机维修：按修理厂同价自修（每 tick 10HP/s ÷ 30，修满自动关闭 repairSelf，杜绝后续暗扣资金）
        if (e.repairSelf) {
          if (e.hp >= e.maxHp - 0.001) {
            e.hp = e.maxHp;
            e.repairSelf = false;
          } else {
            const heal = Math.min(ECON.repair.rate / TICK_RATE, e.maxHp - e.hp, this.credits[e.side] / ECON.repair.costPerHp);
            if (heal > 0) {
              e.hp += heal;
              this.credits[e.side] -= heal * ECON.repair.costPerHp;
              if (e.hp >= e.maxHp - 0.001) {
                e.hp = e.maxHp;
                e.repairSelf = false;
              }
              if (this.tickCount % 8 === 0) this.fx.push({ type: 'repair', side: e.side, x: e.x + (this.rng() - 0.5) * e.w, y: e.y + (this.rng() - 0.5) * e.h, ttl: 6, max: 6 });
            }
          }
        }
      }
    }

    // 经济断档告警：60s 无采矿入账且有存活矿车非采矿态 → 提示+一键补矿车入口
    if (!this.observing && this.tickCount % 90 === 0) {
      const s = this.localSide;
      const last = this.lastMineTick?.[s] ?? 0;
      const gap = this.tickCount - last;
      if (gap > 1800 && this.tickCount > 2000) {
        const harvs = this.unitsOf(s).filter(u => u.type === 'harvester' && !u.dead);
        const mining = harvs.filter(u => u.harvest && (u.harvest.state === 'loading' || u.harvest.state === 'toOre' || u.harvest.state === 'toRefinery'));
        if (harvs.length === 0 || mining.length === 0) {
          if (this.tickCount - (this.mineAlertTick ?? -9999) > 1800) {
            this.mineAlertTick = this.tickCount;
            // 轮44：一键补矿车指引具体到建筑+费用（新手不知道去哪补是真实流失点）
            this.messages.push({ side: s, text: harvs.length === 0 ? '⚠ 采矿线中断：矿车全部损失！战车工厂 → 驮马采矿车（$900）补线' : '⚠ 采矿线中断：60s 无矿石入账，检查矿车是否受阻（I 键定位矿车）', ttl: 220 });
            this.events.push({ type: 'error' });
          }
        }
      }
    }
    // 轮44 战时配给：对所有未淘汰真人席对称执行（矿车全灭且无采矿收入时每 5s 发 $60 保底，保障多人锁步一致）
    if (this.tickCount % 150 === 0 && this.tickCount > 2000 && !this.winner) {
      for (const s of this.sideIds) {
        if (!this.isHumanSeat(s) || this.eliminated.has(s)) continue;
        const harvs44 = this.unitsOf(s).filter(u => u.type === 'harvester' && !u.dead);
        const last44 = this.lastMineTick?.[s] ?? 0;
        if (harvs44.length === 0 && this.tickCount - last44 > 1800) {
          this.credits[s] += 60;
        }
      }
    }
    // 雷达预警：AI 波次出发且本方有雷达站 → 侦测播报+波次出发位置警报点（小地图进攻方向）
    if (!this.observing && this.tickCount % 15 === 0) {
      const me = this.localSide;
      const sinceWave = this.tickCount - (this.lastEnemyWaveTick ?? -99999);
      if (sinceWave < 30 && this.buildingsOf(me).some(b => b.type === 'radar' && !b.poweredOff && !(b.stun > 0))) {
        if (this.tickCount - (this.radarAlertTick ?? -9999) > 600) {
          this.radarAlertTick = this.tickCount;
          this.messages.push({ side: me, text: '📡 雷达预警：侦测到敌方部队集结来袭，做好防御！', ttl: 200 });
          this.events.push({ type: 'siren' });
          this.alerts.push({ x: this.lastWaveX ?? 48, y: this.lastWaveY ?? 48, ttl: 150, max: 150, side: me });
        }
      }
    }

    this.separateUnits();
    updateProjectiles(this);
    this.updateStrikes();
    updateMines(this, splashDamage);
    updatePowersAndCrates(this);
    tickRewards(this);
    tickDoctrineProtocols(this);
    tickTeamplay(this);
    tickEnvironment(this, applyDamage);
    if (this.tickCount % 15 === 0) {
      for (const e of this.entities.values()) {
        if (e.kind === 'unit' && !e.dead) checkMiracleSurvivor(this, e);
      }
    }
    if (this.strikeAlarm && --this.strikeAlarm.ttl <= 0) this.strikeAlarm = null;
    this.updateRepairPads();
    this.updateAutoRepair();
    if (this.tickCount % 15 === 0) this.updateHospitals();
    this.updateLastStand();
    if (this.tickCount % ECON.neutral.period === 0) this.updateNeutralIncome();
    for (const s of this.sideIds) {
      this.updateMopup(s);
      if (this.superCd[s] > 0) {
        const dec = (this.overdrivePhase && (this.tickCount % 2 === 0)) ? 2 : 1;
        this.superCd[s] = Math.max(0, this.superCd[s] - dec);
        if (this.superCd[s] === 0 && s === this.humanSide && this.upgrades[s].owned.has('super')) {
          // 充能完毕：以往只能盯着按钮倒数，现在有明确的声音+文字提示
          this.messages.push({ side: s, text: '轨道动能炮充能完毕（V 键发射）', ttl: 150 });
          this.events.push({ type: 'ready' });
        }
      }
    }

    // 后台标签/无头快进时渲染层不消费 fx，限制容量防堆积
    if (this.fx.length > 500) this.fx.splice(0, this.fx.length - 500);
    if (this.alerts.length && this.tickCount % 5 === 0) {
      this.alerts = this.alerts.filter(a => (a.ttl -= 5) > 0);
    }
    if (this.rift) updateRift(this);
    if (this.tickCount % 6 === 0) this.updateFog();
    if (this.tickCount === 1 || this.tickCount % 300 === 0) this.recordTimelineSample();
    if (this.tickCount % 30 === 0) this.checkWinner();
  }
}

// 群体移动的分散落点
const OFFSETS = (() => {
  const out = [{ x: 0, y: 0 }];
  for (let r = 1; r <= 4; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) out.push({ x: dx * 0.9, y: dy * 0.9 });
  return out;
})();
function groupOffsets(n) {
  return Array.from({ length: n }, (_, i) => OFFSETS[i % OFFSETS.length]);
}

// ---------- 遭遇战地图生成 ----------
// mapType：standard 标准 / river 河流对峙 / maze 绿洲迷宫 / plains 开放平原（见 config.MAP_TYPES）
// V269 纯确定性 MCV 展开脚印就近贴合器（偏移 0..maxOffset 格按曼哈顿距离就近寻找合法 3×3 建造厂地基，避免贴树/贴岸一格失败）
export function findNearestDeployFootprint(world, baseTx, baseTy, w, h, maxOffset = 2) {
  if (!world) return null;
  let best = null;
  let bestDist = Infinity;
  for (let dy = -maxOffset; dy <= maxOffset; dy++) {
    for (let dx = -maxOffset; dx <= maxOffset; dx++) {
      const tx = baseTx + dx, ty = baseTy + dy;
      let ok = true;
      for (let oy = 0; oy < h && ok; oy++) {
        for (let ox = 0; ox < w && ok; ox++) {
          if (world.isBlocked(tx + ox, ty + oy)) ok = false;
        }
      }
      if (!ok) continue;
      const d = dx * dx + dy * dy;
      if (d < bestDist || (d === bestDist && best && (ty < best.ty || (ty === best.ty && tx < best.tx)))) {
        bestDist = d;
        best = { tx, ty };
      }
    }
  }
  return best;
}

export function createSkirmish(seed = 20260801, mapType = 'standard', mode = GAME_MODES.classic, seats, opts = {}) {
  const w = new World(seed, seats, opts);
  w.mode = mode;
  w.mapType = mapType; // 渲染层按类型加建地形装饰（桥梁等）
  // V197: 初始默认天气由模拟层按地图原型确定性设定，与渲染层 BIOMES.defaultWeather 严格一致
  w.weather = mapType === 'river' ? 'mist' : mapType === 'arctic' ? 'snow' : 'clear';
  const rng = w.rng;
  const isRiver = mapType === 'river';
  const isMaze = mapType === 'maze';
  const isPlains = mapType === 'plains';
  const isUrban = mapType === 'urban';
  const isArctic = mapType === 'arctic';

  // 装饰：密度按地图原型调整（平原稀疏 / 迷宫密布 / 废墟都市无湖少林 / 雪原要塞冰湖雪松）
  const nWater = (isPlains || isRiver) ? 1 : (isUrban || isArctic) ? 0 : 3;
  const nRock = isMaze ? 10 : isPlains ? 2 : isUrban ? 3 : isArctic ? 6 : 5;
  const nTree = isMaze ? 18 : isPlains ? 3 : isUrban ? 3 : isArctic ? 13 : 8;
  for (let i = 0; i < nWater; i++) blob(w, rng, 24 + rng() * 48, 24 + rng() * 48, 3 + rng() * 3, T.WATER);
  for (let i = 0; i < nRock; i++) blob(w, rng, rng() * MAP_W, rng() * MAP_H, 2 + rng() * (isMaze ? 3.5 : 2), T.ROCK);
  for (let i = 0; i < nTree; i++) blob(w, rng, rng() * MAP_W, rng() * MAP_H, 2 + rng() * (isMaze ? 3 : 2.5), T.TREE);

  if (isUrban) {
    // 废墟都市：对称水泥废墟街区岩块 + 纵横宽阔大道，形成典型巷战掩体网格
    for (const [bx, by, bw, bh] of [
      [39, 39, 4, 3], [53, 39, 4, 3], [39, 54, 4, 3], [53, 54, 4, 3],
      [25, 42, 3, 4], [68, 50, 3, 4], [42, 25, 4, 3], [50, 68, 4, 3],
    ]) {
      for (let dy = 0; dy < bh; dy++) for (let dx = 0; dx < bw; dx++) {
        w.tiles[w.idx(bx + dx, by + dy)] = T.ROCK;
      }
    }
    // 贯通主干大道清场，保证装甲纵队与矿车畅行无阻
    clearRect(w, 44, 16, 8, 64);
    clearRect(w, 16, 44, 64, 8);
    clearRect(w, 29, 29, 38, 5);
    clearRect(w, 29, 62, 38, 5);
  } else if (isArctic) {
    // 雪原要塞：中央深邃冰湖（支持气垫船偷袭奇兵）+ 四周宽阔雪原通道与双高地雪峰
    blob(w, rng, 48, 48, 6.2, T.WATER);
    blob(w, rng, 44, 46, 3.8, T.WATER);
    blob(w, rng, 52, 50, 3.8, T.WATER);
    // 确保绕湖南北大道与东西侧翼通路通畅
    clearRect(w, 22, 30, 52, 7);
    clearRect(w, 22, 59, 52, 7);
  }

  // 基地位置：左下候选点 seed 抽取，敌方取中心对称点（180° 旋转对称保证公平）
  const CANDIDATES = [[7, 79], [10, 74], [6, 71]];
  const [px, py] = CANDIDATES[Math.floor(rng() * CANDIDATES.length)];
  const ex = 93 - px, ey = 93 - py;

  // 出生区域清场（覆盖基地+精炼厂+矿区外沿）——先清场后铺矿，矿不被清掉
  if (w.standardDuel) {
    clearRect(w, px - 3, py - 14, 21, 21);
    clearRect(w, ex - 16, ey - 6, 21, 21);
  } else {
    for (const seat of w.seats) {
      const { tx, ty } = SPAWNS[seat.position - 1];
      const direction = ty > 48 ? -1 : 1;
      clearRect(w, tx - 8, ty - 14, 19, 31);
      orePatch(w, tx + 1 - 4 * direction, ty + 1 + 11 * direction, 3);
    }
  }

  // 星核局近矿按地块中心旋转 180°，不能用 3×3 建造厂的左上角作镜像轴。
  if (w.standardDuel && (!isRiver || mode.rift)) {
    const pair = (dx, dy, radius) => {
      const x = px + dx, y = py + dy;
      orePatch(w, x, y, radius);
      if (mode.rift) orePatch(w, w.w - 1 - x, w.h - 1 - y, radius);
      else orePatch(w, ex - dx, ey - dy, radius);
    };
    pair(17, -9, 4);
    if (isPlains) pair(24, -3, 3);
  }
  if (isRiver) {
    // 河流对峙：中央横贯大河 + 双桥（非星核模式支持真实炸毁断桥与工程兵修复重建）
    const columns = mode.rift ? RIFT.bridgeColumns : [20, 74];
    w.bridges = columns.map((column, id) => ({
      id,
      x: column + 0.5,
      width: 5,
      yStart: TERRAIN_RULES.bridge.yStart,
      yEnd: TERRAIN_RULES.bridge.yEnd,
      hp: TERRAIN_RULES.bridge.hp,
      maxHp: TERRAIN_RULES.bridge.hp,
      broken: false,
      destructible: !mode.rift,
      hutIds: [],
    }));
    w.tiles.fill(T.WATER, w.idx(0, 44), w.idx(0, 52));
    for (const bridge of w.bridges) clearRect(w, bridge.x - bridge.width / 2, 42, bridge.width, 12);
    // 桥头矿区（渡河跳板）+ 桥头中立站 + 守桥护卫
    if (mode.rift) {
      for (const column of columns) {
        orePatch(w, column, 38, 3);
        orePatch(w, column, MAP_H - 1 - 38, 3);
      }
      for (const [left, top] of [[columns[0] - 4, 42], [columns[1] + 3, 52]]) {
        clearRect(w, left, top, BUILDINGS.outpost.w, BUILDINGS.outpost.h);
        w.addBuilding('neutral', 'outpost', left, top);
      }
    } else {
      orePatch(w, 20, 38, 3); orePatch(w, 75, 38, 3); orePatch(w, 20, 58, 3); orePatch(w, 75, 58, 3);
      clearRect(w, 16, 41, 3, 3); clearRect(w, 70, 41, 3, 3);
      w.addBuilding('neutral', 'outpost', 17, 42);
      w.addBuilding('neutral', 'outpost', 71, 42);
      // PR #23 桥头维修小屋（两岸各 1 座无敌维修亭，工程兵抵达即可重建已炸毁的大桥）
      for (const br of w.bridges) {
        const hx = Math.floor(br.x + br.width / 2) + 1;
        for (const hy of [43, 52]) {
          clearRect(w, hx, hy, 1, 1);
          const hut = placeNeutralStructure(w, 'bridge_hut', hx, hy, 3);
          if (hut) {
            hut.bridgeId = br.id;
            br.hutIds.push(hut.id);
          }
        }
      }
      // 河谷两岸对称战略高地俯瞰阵地 + 沿河双战略油井 + 中段两栖抢滩登陆海滩
      clearHighPlateau(w, 34, 34, 2, 2);
      clearHighPlateau(w, 61, 61, 2, 2);
      clearRect(w, 44, 41, 8, 3); clearRect(w, 44, 52, 8, 3);
      clearRect(w, 46, 35, 3, 3); clearRect(w, 46, 57, 3, 3);
      placeNeutralStructure(w, 'derrick', 47, 36, 4);
      placeNeutralStructure(w, 'derrick', 47, 58, 4);
      // PR #25 河谷双桥要冲城市战术堡垒（可供步兵驻防形成 6 槽火力碉堡）
      clearRect(w, 25, 37, 3, 3); clearRect(w, 67, 55, 3, 3);
      placeNeutralStructure(w, 'bunker_civ', 26, 38, 4);
      placeNeutralStructure(w, 'bunker_civ', 68, 56, 4);
      // PR #31 桥头伏击战地油料弹药堆（双堆联动可引发 0.2s 连锁殉爆）
      for (const [fx, fy] of [[24, 41], [24, 43], [70, 52], [70, 54]]) {
        clearRect(w, fx, fy, 1, 1);
        placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
      }
      // PR #32 河谷两岸对称战地野战医院（占领后全军步兵持续回血）
      clearRect(w, 36, 55, 3, 3); clearRect(w, 56, 37, 3, 3);
      placeNeutralStructure(w, 'hospital', 37, 56, 4);
      placeNeutralStructure(w, 'hospital', 57, 38, 4);
      if (w.standardDuel) {
        w.addUnit('enemy', 'tyrant', w.bridges[0].x, 42.5);
        w.addUnit('enemy', 'tyrant', w.bridges[1].x, 53.5);
      }
    }
  } else {
    // 中场两片沿中线微抖动（保持中心对称；雪原要塞矿区布置于冰湖东西两岸）
    const mj = Math.floor(rng() * 5) - 2; // -2..2
    if (isArctic) {
      clearRect(w, 28, 45, 7, 7); clearRect(w, 61, 45, 7, 7);
      orePatch(w, 31, 48, 3); orePatch(w, 64, 48, 3);
    } else {
      orePatch(w, 36 + mj, 48, 3); orePatch(w, 60 - mj, 48, 3);
    }
    // 中场护卫（让玩家前期有仗可打）
    if (w.standardDuel && !mode.rift) {
      if (isArctic) {
        w.addUnit('enemy', 'tyrant', 64.5, 43.5);
        w.addUnit('enemy', 'tyrant', 31.5, 52.5);
      } else {
        w.addUnit('enemy', 'tyrant', 60 - mj + 0.5, 44.5);
        w.addUnit('enemy', 'tyrant', 36 + mj + 0.5, 51.5);
      }
    }
    // 中立补给站：双方工程师争夺的经济要点（紧邻中场矿区，随矿位布置）
    const opL = isArctic ? 30 : 36 + mj;
    const opR = isArctic ? 62 : 58 - mj;
    clearRect(w, opL, 42, 3, 3);
    clearRect(w, opR, 41, 3, 3);
    w.addBuilding('neutral', 'outpost', opL + 1, 43);
    w.addBuilding('neutral', 'outpost', opR + 1, 42);
    // PR #23 非星核模式：对称战术高地台地（+15% 射程/+12% 俯射/+2 视野）+ 战略油井 + 中央科技卫星站
    if (!mode.rift) {
      if (isArctic) {
        // 雪原要塞专属双宽阔雪峰战略高地，俯瞰南北主道与冰湖
        clearHighPlateau(w, 32, 31, 3, 2);
        clearHighPlateau(w, 60, 62, 3, 2);
      } else {
        clearHighPlateau(w, 30, 35, 2, 2);
        clearHighPlateau(w, 65, 60, 2, 2);
      }
      clearRect(w, 23, 47, 3, 3); clearRect(w, 69, 45, 3, 3);
      placeNeutralStructure(w, 'derrick', 24, 48, 4);
      placeNeutralStructure(w, 'derrick', 70, 46, 4);
      if (mapType === 'standard' || mapType === 'plains' || isUrban) {
        clearRect(w, 46, 43, 4, 4);
        placeNeutralStructure(w, 'uplink', 47, 44, 4);
      }
      // PR #25/29 城市战术堡垒（废墟都市 4 座十字路口要冲碉堡；其余地图 2 座对称堡垒）
      if (isUrban) {
        for (const [bx, by] of [[34, 34], [58, 34], [34, 58], [58, 58]]) {
          clearRect(w, bx - 1, by - 1, 4, 4);
          placeNeutralStructure(w, 'bunker_civ', bx, by, 4);
        }
        // PR #31 废墟都市街口油料弹药堆（四组连锁伏击陷阱，巷战打爆即可震毁驻防据点）
        for (const [fx, fy] of [[37, 35], [37, 37], [56, 35], [56, 37], [37, 57], [37, 59], [56, 57], [56, 59]]) {
          clearRect(w, fx, fy, 1, 1);
          placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
        }
        // PR #32 废墟都市南北医疗中心（占领后支撑步兵巷战续航）
        clearRect(w, 46, 23, 4, 4); clearRect(w, 46, 68, 4, 4);
        placeNeutralStructure(w, 'hospital', 47, 24, 4);
        placeNeutralStructure(w, 'hospital', 47, 69, 4);
      } else {
        clearRect(w, 30, 55, 3, 3); clearRect(w, 62, 37, 3, 3);
        placeNeutralStructure(w, 'bunker_civ', 31, 56, 4);
        placeNeutralStructure(w, 'bunker_civ', 63, 38, 4);
        // PR #31 对称中场要冲战地油料弹药堆（双桶串联，可远程点爆伏击敌方装甲纵队）
        for (const [fx, fy] of [[28, 52], [26, 52], [66, 43], [68, 43]]) {
          clearRect(w, fx, fy, 1, 1);
          placeNeutralStructure(w, 'fuel_depot', fx, fy, 2);
        }
        // PR #32 南北侧翼战地野战医院（全图步兵持续自愈，拓展步坦协同纵深）
        clearRect(w, 46, 25, 3, 3); clearRect(w, 46, 66, 3, 3);
        placeNeutralStructure(w, 'hospital', 47, 26, 4);
        placeNeutralStructure(w, 'hospital', 47, 67, 4);
      }
    }
  }

  // 初始基地
  if (w.standardDuel) {
    base(w, 'player', px, py);
    base(w, 'enemy', ex, ey);
  } else {
    for (const seat of w.seats) {
      const { tx, ty } = SPAWNS[seat.position - 1];
      base(w, seat.side, tx, ty);
    }
  }
  if (mode.rift) {
    w.nextCrateAt = Infinity;
    initRift(w);
  } else {
    w.nextCrateAt = CRATES.firstAt;
  }

  w.updateFog();
  return w;
}

// 玩法模式「重装对决」：双方开局获得一台终极单位（玩家泰坦 / 红军天启）
export function applyEliteStart(world) {
  const spawn = (side, type, yard) => {
    if (!yard) return null;
    let u = world.spawnUnitNear(side, type, yard);
    if (!u) {
      // 基地周边拥挤（重开/快进场景）兜底：更大半径找空位
      const alt = nearestOpen(world, Math.floor(yard.x), Math.floor(yard.y), 10);
      if (alt) u = world.addUnit(side, type, alt.x + 0.5, alt.y + 0.5);
    }
    return u;
  };
  for (const { side, faction } of world.seats) {
    spawn(side, faction === 'player' ? 'titan' : 'apoc', world.buildingsOf(side).find(building => building.type === 'yard'));
  }
}

// 玩法模式「机甲决战 · APEX」：全科技前置就位 + 轨道空投旗舰机甲编队 + 开局授权阵营超级武器
export function applyApexStart(world) {
  const placeNear = (side, type, yard) => {
    const def = BUILDINGS[type];
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = yard.tx + dx, ty = yard.ty + dy;
          if (world.canPlace(side, type, tx, ty) && world.unitsInFootprint(tx, ty, def.w, def.h).length === 0) {
            return world.addBuilding(side, type, tx, ty);
          }
        }
      }
    }
    return null;
  };
  const spawnOpen = (side, type, yard) => {
    const u = world.spawnUnitNear(side, type, yard);
    if (u) return u;
    const cx = Math.floor(yard.x), cy = Math.floor(yard.y);
    for (let r = 2; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = cx + dx, ty = cy + dy;
          if (!world.inBounds(tx, ty) || world.isBlocked(tx, ty) || world.unitAtTile(tx, ty)) continue;
          return world.addUnit(side, type, tx + 0.5, ty + 0.5);
        }
      }
    }
    return null;
  };
  for (const { side, faction } of world.seats) {
    world.credits[side] = Math.max(world.credits[side], 10000);
    const yard = world.buildingsOf(side).find(b => b.type === 'yard');
    if (!yard) continue;
    for (const btype of ['barracks', 'factory', 'radar', 'npower']) placeNear(side, btype, yard);
    world.upgrades[side].owned.add('super');
    world.superCd[side] = 45 * TICK_RATE; // 45s 后即可爆发离子炮 / 战术核弹对轰
    const roster = faction === 'player'
      ? ['titan', 'prism', 'gunship', 'mlrs', 'vanguard']
      : ['apoc', 'kirov', 'carrier', 'mlrs', 'volkov'];
    roster.forEach((type, idx) => {
      const u = spawnOpen(side, type, yard);
      if (u && !UNITS[type].fly) {
        u.dropPod = 22 + idx * 5;
        u.maxDropPod = u.dropPod;
      }
    });
  }
}

function blob(w, rng, cx, cy, r, tile) {
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r * (0.6 + rng() * 0.6)) continue;
      const x = Math.floor(cx + dx), y = Math.floor(cy + dy);
      if (w.inBounds(x, y)) w.tiles[w.idx(x, y)] = tile;
    }
}

function orePatch(w, cx, cy, r) {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = cx + dx, y = cy + dy;
      if (!w.inBounds(x, y)) continue;
      const i = w.idx(x, y);
      w.tiles[i] = T.ORE;
      w.ore[i] = ECON.orePerTile;
    }
  }
}

function clearRect(w, tx, ty, ww, hh) {
  for (let y = ty; y < ty + hh; y++)
    for (let x = tx; x < tx + ww; x++)
      if (w.inBounds(x, y)) { w.tiles[w.idx(x, y)] = T.GRASS; w.ore[w.idx(x, y)] = 0; }
}

function base(w, side, tx, ty) {
  // yard 3x3；power 2x2；refinery 3x2；附带初始部队
  const mirrored = w.standardDuel ? w.mode.rift && side === 'enemy' : ty < 48;
  const yard = w.addBuilding(side, 'yard', tx, ty);
  yard.buildAnim = yard.maxBuildAnim = 20; // 开局基地车 0.67s 展开仪式感
  w.addBuilding(side, 'power', tx + (mirrored ? -3 : 4), ty + (mirrored ? 1 : 0));
  w.addBuilding(side, 'refinery', tx, ty + (mirrored ? 4 : -3));
  w.addUnit(side, 'harvester', tx + (mirrored ? -1.5 : 4.5), ty + (mirrored ? 4.5 : -1.5));
  const tankType = w.sides[side].faction === 'player' ? 'cheetah' : 'tyrant';
  const direction = !w.standardDuel && mirrored ? -1 : 1;
  w.addUnit(side, tankType, tx + 1.5 + 5 * direction, ty + 1.5);
  w.addUnit(side, tankType, tx + 1.5 + 6 * direction, ty + 1.5 + 2 * direction);
  w.addUnit(side, 'rifle', tx + 1.5 + 4 * direction, ty + 1.5 + 4 * direction);
  w.addUnit(side, 'rifle', tx + 1.5 + 6 * direction, ty + 1.5 + 4 * direction);
  return yard;
}
