// AI 指挥官：难度分级、建造序列、爆兵、分波次进攻、基地防守反应、争夺中立建筑、超级武器

import { BUILDINGS, UNITS, UPGRADES, DIFFS, ECON, firstWaveTicks } from '../config.js';
import { contestRift } from './rift.js';
import { aiUsePowers, aiContestCrate, aiUseHeroSkills } from './powers.js';

const BUILD_ORDER = [
  'power', 'refinery', 'barracks', 'factory', 'repair', 'power',
  'radar', 'laser', 'sam', 'npower', 'railgun', 'tesla', 'power', 'laser',
];
const DECISION_INTERVAL = 15;

export class Commander {
  constructor(world, side = 'enemy', diff = 'normal', opts = {}) {
    this.world = world;
    this.side = side;
    this.diff = DIFFS[diff] || DIFFS.normal;
    this.blue = world.sides[side].faction === 'player';
    this.riftRush = !!world.rift && this.diff === DIFFS.hard;
    this.infantryCounter = 0;
    const mode = world.mode ?? {};
    this.waveMul = mode.aiWaveMul ?? 1;   // 玩法模式：波次节奏倍率
    this.trickleMul = mode.trickleMul ?? 1; // 玩法模式：运营补贴倍率
    this.graceMul = opts.graceMul ?? world.graceMul ?? 1; // 开局保护：AI 首波延迟倍率（选单 0=职业节奏/1=默认/1.6=从容）
    this.timer = world.standardDuel ? 0 : -Math.floor((world.sides[side].slot - 1) * DECISION_INTERVAL / world.seats.length);
    this.bi = 0;          // 建造序列进度
    this.armyCounter = 0; // 兵种轮换计数
    this.waveNo = 0;
    this.lastWaveTick = -Infinity;
    this.waveCd = firstWaveTicks(this.diff, mode, this.graceMul);
    this.trickle = 0;
    this.defendCd = 0;
  }

  tick() {
    if (++this.timer < DECISION_INTERVAL) return;
    this.timer = 0;
    this.decisionN = (this.decisionN ?? 0) + 1;
    const w = this.world;
    if (w.winner || w.eliminated.has(this.side)) return;
    // 难度+模式运营补贴：每 2s 结算一次（= 每 4 次决策）
    if (++this.trickle >= 4) {
      this.trickle = 0;
      w.credits[this.side] += Math.round(this.diff.trickle * this.diff.incomeMul * this.trickleMul);
    }
    this.macro();
    this.produceArmy();
    if (w.rift) contestRift(w, this.side, this.diff.incomeMul, this.graceMul);
    else aiContestCrate(w, this.side, this.diff);
    this.launchWaves();
    this.escortRanged();
    this.defendBase();
    this.respondToAllyPing();
    this.dodgeSuper();
    this.harassEconomy();
    this.tryCapture();
    this.research();
    this.fireSuper();
    aiUsePowers(w, this.side, this.diff, this.waveNo);
    aiUseHeroSkills(w, this.side, this.diff);
  }

  // 远程梯队保持：火箭炮/导弹车 A 过去会冲到敌人脸上拉锯——
  // 让它们跟随近战梯队质心的己方一侧 5 格架设，经典"炮兵跟坦克"队形
  escortRanged() {
    if ((this.escortN ?? 0) > 0) { this.escortN--; return; }
    this.escortN = 4; // 每 2s 调整一次架设位
    const w = this.world, s = this.side;
    const isRanged = t => t.type === 'mlrs' || t.type === 'longsword';
    const ranged = w.unitsOf(s).filter(u => u.order?.type === 'attackmove' && isRanged(u));
    if (!ranged.length) return;
    const melee = w.unitsOf(s).filter(u => u.order?.type === 'attackmove' && !isRanged(u) && !UNITS[u.type]?.fly);
    if (!melee.length) return;
    const cx = melee.reduce((sum, u) => sum + u.x, 0) / melee.length;
    const cy = melee.reduce((sum, u) => sum + u.y, 0) / melee.length;
    const base = w.buildingsOf(s)[0];
    if (!base) return;
    const dx = base.x - cx, dy = base.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const px = cx + (dx / len) * 5, py = cy + (dy / len) * 5;
    for (const u of ranged) {
      if (Math.hypot(u.x - px, u.y - py) < 3) {
        if (!u.sieged) w.issueCommand(s, { type: 'deploy', ids: [u.id] });
        continue; // 已在架设位并展开支架
      }
      if (u.sieged) w.issueCommand(s, { type: 'deploy', ids: [u.id] });
      w.issueCommand(s, { type: 'attackmove', ids: [u.id], x: px, y: py });
    }
  }

  // 经济骚扰：抽 2 个空闲猎手猎杀玩家矿车（经典 RTS AI 的经济打击，60s 限频）
  // 轮45：简单难度关闭（新手矿车被偷即连锁崩盘，与“经济迟缓”新手保护定位冲突）
  harassEconomy() {
    if ((this.diff.incomeMul ?? 1) < 0.8) return;
    if (this.harassCd > 0) { this.harassCd--; return; }
    const w = this.world, s = this.side;
    const harvs = w.opponents(s, 'unit').filter(u => u.type === 'harvester');
    if (!harvs.length) return;
    const hunters = w.unitsOf(s).filter(u => u.type === 'hunter' && (!u.order || u.order.type === 'idle'));
    if (hunters.length < 2) return;
    const target = harvs[Math.floor(w.rng() * harvs.length)];
    w.issueCommand(s, { type: 'attack', ids: hunters.slice(0, 2).map(u => u.id), targetId: target.id });
    this.harassCd = 120; // 两次决策计数 = 60s
  }

  // PR #26 AI 队友实时响应人类盟友战术信号（进攻/集合同步合流，防守/危险调兵回防）
  respondToAllyPing() {
    const w = this.world, s = this.side;
    const ping = w.lastTeamPing?.[w.teamOf(s)];
    if (!ping || ping.side === s || ping.id === this._ackedPingId) return;
    if (w.tickCount - ping.tick > 240) return;
    const squad = w.unitsOf(s).filter(u => u.weapon && u.type !== 'harvester');
    if (!squad.length) return;
    this._ackedPingId = ping.id;
    const ids = squad.map(u => u.id);
    const mode = (ping.kind === 'defend' || ping.kind === 'danger') ? 'attackmove' : 'attackmove';
    w.issueCommand(s, { type: mode, ids, x: ping.x, y: ping.y });
    if (w.allied(w.localSide, s)) {
      const label = (ping.kind === 'defend' || ping.kind === 'danger') ? '正调兵驰援协防！' : '装甲纵队正赶往信号点合流进攻！';
      w.messages.push({ side: w.localSide, text: `🤝 [${w.sides[s]?.name || 'AI 盟友'}] 收到，${ids.length} 支部队${label}`, ttl: 140 });
    }
  }

  // 玩家轨道打击预警期：落点附近的我方部队立即疏散（预警 1.7s，站着吃一发 950 伤害太亏）
  dodgeSuper() {
    if (this.dodgeCd > 0) { this.dodgeCd--; return; }
    const w = this.world, s = this.side;
    for (const st of w.strikes) {
      if (w.allied(st.side, s)) continue;
      const doomed = w.unitsOf(s).filter(u => u.weapon && u.order?.type !== 'attack'
        && Math.hypot(u.x - st.x, u.y - st.y) < ECON.super.radius + 2);
      if (!doomed.length) continue;
      for (const u of doomed) {
        // 恰好站在落点正中心时方向向量退化为零——随机选个方向逃
        let dx = u.x - st.x, dy = u.y - st.y;
        let len = Math.hypot(dx, dy);
        if (len < 0.1) { const a = w.rng() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); len = 1; }
        w.issueCommand(s, { type: 'move', ids: [u.id], x: u.x + (dx / len) * 6, y: u.y + (dy / len) * 6 });
      }
      this.dodgeCd = 2; // 两次决策（1s）内不再重复疏散
      return;
    }
  }

  // 建筑序列 + 放置
  // 轮48：produce 下单失败（没钱/缺前置）→ 序列回退，下次重试（否则没钱时 bi 照样++，
  // 核电站这类关键项在穷时被消费掉，永久丢失）
  macro() {
    const w = this.world, s = this.side;
    const placing = w.sides[s].placing;
    if (placing) {
      if (!w.issueCommand(s, { type: 'placeNearBase' }) && this.bi > 0) this.bi--;
      return;
    }
    const yard = w.buildingsOf(s).find(b => b.type === 'yard');
    if (!yard || yard.queue.length) return;
    const biBefore = this.bi;
    const next = this.nextBuilding();
    if (next && !w.issueCommand(s, { type: 'produce', item: next }) && this.bi > biBefore) this.bi = biBefore;
  }

  nextBuilding() {
    const w = this.world, s = this.side;
    const owned = w.buildingsOf(s).map(b => b.type);
    // 序列外的动态需求：缺电优先补电厂
    if (w.power[s] && w.power[s].supply - w.power[s].demand < 30) return 'power';
    if (this.riftRush) {
      const missing = ['refinery', 'barracks', 'factory', 'radar'].find(t => !owned.includes(t));
      if (missing) return missing;
      if (w.credits[s] < 2800) return null;
      if (!owned.includes('npower')) return 'npower';
    }
    while (!this.riftRush && this.bi < BUILD_ORDER.length) {
      const t = BUILD_ORDER[this.bi++];
      if (BUILDINGS[t].side && BUILDINGS[t].side !== w.sides[s].faction) continue;
      // 防御塔最多各两座，多了跳过
      if ((t === 'laser' || t === 'sam' || t === 'railgun' || t === 'tesla') && owned.filter(x => x === t).length >= 2) continue;
      if (t === 'refinery' && owned.includes('refinery')) continue;
      if (t === 'barracks' && owned.includes('barracks')) continue;
      if (t === 'factory' && owned.includes('factory')) continue;
      if (t === 'radar' && owned.includes('radar')) continue;
      return t;
    }
    // 序列走完后：钱多先扩生产线（多兵营/战车工厂并行加速 +35%/座），再补防御
    // 轮45：简单难度产能封顶（不再扩第二工厂/兵营/精炼厂）——单线对等，新手用正确编成能赢
    if ((this.diff.incomeMul ?? 1) < 0.8) return owned.filter(x => x === 'laser').length < 2 ? 'laser' : null;
    if (w.credits[s] > 4500 && owned.filter(x => x === 'factory').length < 2) return 'factory';
    if (w.credits[s] > 3500 && owned.filter(x => x === 'barracks').length < 2) return 'barracks';
    if (w.credits[s] > 3000 && owned.filter(x => x === 'refinery').length < 2) return 'refinery';
    // 轮53：补充激光塔同样限 2 座（与序列内口径一致；此前无限，11 分钟刷出 10+ 塔海，
    // 玩家 10 辆一波撞塔海白送，长局变拆塔模拟器）
    if (this.world.credits[s] > 3000 && owned.filter(x => x === 'laser').length < 2) return 'laser';
    return null;
  }

  // 短局不能等雷达和核电站全部落地才出兵。两条生产线独立轮换，只为成功的订单计数。
  reinforceRift(factory, barracks) {
    const w = this.world, s = this.side;
    const order = item => w.issueCommand(s, { type: 'produce', item });
    if (factory && !factory.queue.length) {
      if (w.unitsOf(s).filter(u => u.type === 'harvester').length < 2) order('harvester');
      else if (order(this.armyCounter % 3 === 1 ? 'hunter' : this.blue ? 'cheetah' : 'tyrant')) this.armyCounter++;
    }
    if (!barracks || barracks.queue.length) return;
    const item = this.infantryCounter % 3 === 1 ? 'rifle' : 'rocket';
    if (!factory && w.credits[s] < BUILDINGS.factory.cost + UNITS[item].cost) return;
    if (order(item)) this.infantryCounter++;
  }

  // 部队生产：保持矿车数量；玩家出空军时补对空；其余按轮换爆兵
  // 轮48：科技预算预留——建造序列未走完且没雷达时，钱<2500 不下新载具（给雷达让路；
  // 否则爆兵把钱花光、雷达$1200永远攒不够，终极单位永不出场）
  produceArmy() {
    const w = this.world, s = this.side;
    const buildings = w.buildingsOf(s);
    const factory = buildings.find(b => b.type === 'factory');
    const barracks = buildings.find(b => b.type === 'barracks');
    if (!w.standardDuel) {
      const units = w.unitsOf(s);
      if (units.filter(unit => unit.weapon).length >= 42) {
        if (factory && !factory.queue.length && !units.some(unit => unit.type === 'harvester')) {
          w.issueCommand(s, { type: 'produce', item: 'harvester' });
        }
        return;
      }
    }
    if (this.riftRush) return this.reinforceRift(factory, barracks);
    // 轮48修正：不限 bi——序列走完时 radar 可能还没建成（placing 失败/没钱），之后 yard 空转；
    // 只要没雷达且钱<2500 就让路，直到雷达落地；雷达落地后没核电同样让路（npower $1200 攒不够则终极单位永不出场）
    const hasRadar = buildings.some(b => b.type === 'radar');
    const hasNPower = buildings.some(b => b.type === 'npower');
    const savingTech = (!hasRadar || !hasNPower) && w.credits[s] < 2500;

    if (factory && factory.queue.length < 2 && !savingTech) {
      const refs = buildings.filter(b => b.type === 'refinery').length;
      const harvs = w.unitsOf(s).filter(u => u.type === 'harvester').length;
      let item;
      if (harvs < refs) item = 'harvester';
      else {
        const playerAir = w.opponents(s, 'unit').some(u => UNITS[u.type]?.fly);
        // 困难：重坦海 + 雷达后补火箭炮；核电站后掺阵营专属（天启/基洛夫）与泰坦机甲；玩家出空军：掺弹炮车
        let cycle = this.diff.incomeMul > 1.2
          ? ['tyrant', 'tyrant', 'tyrant', 'hunter', 'tyrant']
          : ['tyrant', 'tyrant', 'hunter', 'tyrant'];
        if (hasRadar) cycle = [...cycle, 'mlrs', 'mlrs'];
        if (hasRadar && hasNPower) {
          if (this.diff.incomeMul > 1.2) cycle = [...cycle, 'apoc', 'kirov', 'apoc'];
          else cycle = [...cycle, 'apoc'];
        }
        if (hasRadar && hasNPower && this.diff.incomeMul > 1.2) cycle = [...cycle, 'titan', 'carrier'];
        if (playerAir) {
          // 对空应急编队：天启需核电站前置，没解锁时别把产能浪费在必然失败的下单上
          cycle = hasRadar && hasNPower ? ['tyrant', 'hunter', 'hunter', 'tyrant', 'apoc'] : ['tyrant', 'hunter', 'hunter', 'tyrant'];
        }
        item = cycle[this.armyCounter % cycle.length];
        if (this.blue) item = ({ tyrant: 'cheetah', apoc: 'prism', kirov: 'reaper', carrier: 'gunship' })[item] ?? item;
        // 轮48 终极单位攒钱：apoc/kirov/titan/carrier（$2400+）轮到但钱不够 → 不消费轮换、
        // 工厂兵营全停存钱（否则便宜货把钱花光，$2800 永远攒不够）
        if (UNITS[item].cost >= 2400 && w.credits[s] < UNITS[item].cost) {
          this.savingUlt = item;
          return;
        }
        this.armyCounter++;
        this.savingUlt = null;
      }
      w.issueCommand(s, { type: 'produce', item });
    }
    // 攒钱中：兵营也不下（全线存钱出终极）
    if (this.savingUlt) {
      if (w.credits[s] >= UNITS[this.savingUlt].cost) this.savingUlt = null;
      else return;
    }
    // 轮45：简单难度步兵限频（每4次决策=2s补一个，与“经济迟缓”定位一致；此前每秒一个步兵海，
    // 新手坦克hold死守会被动淹死）。普通/困难不变
    const infEvery = (this.diff.incomeMul ?? 1) < 0.8 ? 4 : 2;
    // 轮48：兵营同样给雷达让路（否则步兵把钱花光，雷达永无出头之日）
    if (barracks && barracks.queue.length < 1 && !savingTech && this.decisionN % infEvery === 0) {
      const foeGarrisoned = [...w.entities.values()].some(b => b.type === 'bunker_civ' && !b.dead && w.hostile(s, b.side) && b.garrison?.length);
      const myFlamers = w.unitsOf(s).filter(u => u.type === 'flamer').length;
      const infItem = (foeGarrisoned && myFlamers < 2) ? 'flamer' : (this.armyCounter % 5 === 0 ? 'rocket' : 'rifle');
      w.issueCommand(s, { type: 'produce', item: infItem });
    }
    // 场上有无主补给站且己方未占：补工程师
    // 场上有无主补给站且己方未全占：补工程师（与 tryCapture 的分兵占领口径一致）
    const wantOutpost = this.neutralOutposts().length > 0;
    if (wantOutpost && barracks && !barracks.queue.length
      && !w.unitsOf(s).some(u => UNITS[u.type]?.capture)) {
      w.issueCommand(s, { type: 'produce', item: 'engineer' });
    }
  }

  neutralOutposts() {
    return [...this.world.entities.values()].filter(entity => {
      if (entity.dead || entity.kind !== 'building') return false;
      if (entity.type === 'bridge_hut') {
        const br = this.world.bridges?.[entity.bridgeId];
        return !!(br && br.destructible && br.broken);
      }
      if (entity.type !== 'outpost' && entity.type !== 'derrick' && entity.type !== 'uplink') return false;
      return !this.world.allied(entity.side, this.side) && (entity.side === 'neutral' || entity.hp < entity.maxHp / 2);
    });
  }

  // 派遣空闲工程师占领最近的无主补给站（已占领的不算——多座中立站分兵全占）
  tryCapture() {
    const w = this.world, s = this.side;
    const targets = this.neutralOutposts();
    if (!targets.length) return;
    const engs = w.unitsOf(s).filter(u => UNITS[u.type]?.capture && u.order?.type !== 'capture');
    for (const u of engs) {
      const tgt = targets
        .map(b => ({ b, d: Math.hypot(b.x - u.x, b.y - u.y) }))
        .sort((a, c) => a.d - c.d)[0]?.b;
      if (tgt) w.issueCommand(s, { type: 'capture', ids: [u.id], targetId: tgt.id });
    }
  }

  targetBase() {
    const world = this.world;
    const targets = world.opponents(this.side, 'building');
    if (world.standardDuel) return targets.find(building => building.type === 'yard') ?? targets[0];
    const origin = world.buildingsOf(this.side)[0] ?? world.unitsOf(this.side)[0];
    if (!origin) return null;
    let best = null, bestScore = Infinity;
    for (const target of targets) {
      const score = Math.hypot(origin.x - target.x, origin.y - target.y)
        + (target.type === 'yard' ? 0 : (target.type === 'outpost' || target.type === 'bunker_civ') ? 200 : 30);
      if (score < bestScore) { best = target; bestScore = score; }
    }
    return best;
  }

  fireSuper() {
    const w = this.world, s = this.side;
    if (!w.upgrades[s].owned.has('super') || (w.superCd[s] ?? 0) > 0) return;
    const t = this.targetBase();
    if (!t) return;
    w.issueCommand(s, { type: 'superstrike', x: t.x + (w.rng() - 0.5) * 1.2, y: t.y + (w.rng() - 0.5) * 1.2 });
  }

  // 科技研发：钱有余裕就升级（困难全序研发，普通优先经济）
  research() {
    const w = this.world, s = this.side;
    const radar = w.buildingsOf(s).find(b => b.type === 'radar');
    if (!radar || radar.queue.length) return;
    const owned = w.upgrades[s].owned;
    const order = this.diff.incomeMul > 1.2
      ? ['ap', 'mining', 'super', 'composite', 'engine', 'bunker', this.blue ? 'lens' : 'overload']
      : ['mining', 'ap'];
    for (const id of order) {
      if (owned.has(id)) continue;
      const up = UPGRADES[id];
      if (!w.hasPrereq(s, up)) continue;
      if (w.credits[s] > up.cost + 700) {
        w.issueCommand(s, { type: 'produce', item: id });
      }
      return;
    }
  }

  // 进攻波次：攒够一拨、间隔冷却过后就 A 过去（规模随难度与波次增长）
  // 固守/警戒是守备姿态：绝不被波次调走（否则防守塔后的驻军被一波带空）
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
    const army = w.unitsOf(s).filter(u => u.weapon && u.type !== 'falcon' && !u.path
      && u.order?.type !== 'attackmove' && u.order?.type !== 'attack'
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
    // 雷达预警钩子：记录波次出发 tick+位置（world.tick 消费 → 雷达站播报+小地图方向）
    if (!w.observing && w.hostile(w.localSide, s) && w.allied(w.localSide, yard.side)) {
      w.lastEnemyWaveTick = w.tickCount;
      w.lastWaveX = wave.reduce((sum, unit) => sum + unit.x, 0) / size;
      w.lastWaveY = wave.reduce((sum, unit) => sum + unit.y, 0) / size;
    }
  }

  // 基地防守：警报点在自家附近时，空闲部队回防（限频，防抽风）
  defendBase() {
    if (this.defendCd > 0) { this.defendCd -= DECISION_INTERVAL; return; }
    const w = this.world, s = this.side;
    const threat = w.alerts.find(a => a.side === s && a.ttl > 30);
    if (!threat) return;
    const base = w.buildingsOf(s)[0];
    if (!base) return;
    if (Math.hypot(threat.x - base.x, threat.y - base.y) > 18) return;
    const defenders = w.unitsOf(s).filter(u =>
      u.weapon && !u.path && u.order?.type !== 'attackmove' && u.order?.type !== 'attack').slice(0, 8);
    if (!defenders.length) return;
    w.issueCommand(s, { type: 'attackmove', ids: defenders.map(u => u.id), x: threat.x, y: threat.y });
    this.defendCd = 90; // 90 world tick = 3 秒内不再重复调动
  }
}
