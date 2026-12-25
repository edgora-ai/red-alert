// PR #16 新手 90 秒零门槛互动引导教练（非阻塞式，检测真实玩家操作推进，可随时跳过/重开，支持中英双语）

import { dict } from '../i18n.js';

const ONBOARD_KEY = 'fw-onboard-v1';

export const ONBOARD_STEPS = [
  {
    id: 'select_move',
    title: '① 框选并调动部队',
    desc: '在地图上左键框选或点选己方战斗单位，右键地面下达移动或攻击指令。',
    hint: '快捷键：A 攻击移动 · Alt+R 残血回修 · ` 键 0.25× 慢动作',
    target: null,
  },
  {
    id: 'produce_build',
    title: '② 建造设施与扩军',
    desc: '点击右侧建造栏建造电厂/兵营或生产坦克，建筑就绪后点空地或按 L 部署。',
    hint: '快捷键：B/N/C/K 切建造页 · Shift 连排 ×5 · 顶栏「⚙ 副官」自动补电补矿',
    target: '#buildgrid',
  },
  {
    id: 'cast_skill',
    title: '③ 释放指挥官技能',
    desc: '点击底部技能槽或按 F2 / Z / W 释放一次卫星扫描、空降或指挥机技能。',
    hint: '技能冷却免费循环，团战前先手收益极高',
    target: '#cmdPowers',
  },
  {
    id: 'surge_finish',
    title: '④ 击杀连破与战术狂热',
    desc: '击毁敌军触发连杀悬赏并充能「战术狂热」，满格后按 T 激活全军 10 秒超频爆发！',
    hint: '特训完成奖励：+$300 战区启动经费',
    target: '#surgeBtn',
  },
];

export function isOnboardingDone(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { return storage?.getItem(ONBOARD_KEY) === 'done'; } catch { return false; }
}

export function setOnboardingDone(done = true, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    if (done) storage?.setItem(ONBOARD_KEY, 'done');
    else storage?.removeItem(ONBOARD_KEY);
  } catch { /* 隐私模式忽略 */ }
}

export class OnboardingCoach {
  constructor(game, world, { force = false, enabled = true, storage = null } = {}) {
    this.game = game;
    this.world = world;
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    this.card = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
    this.stepEl = typeof document !== 'undefined' ? document.getElementById('onboardStep') : null;
    this.titleEl = typeof document !== 'undefined' ? document.getElementById('onboardTitle') : null;
    this.descEl = typeof document !== 'undefined' ? document.getElementById('onboardDesc') : null;
    this.hintEl = typeof document !== 'undefined' ? document.getElementById('onboardHint') : null;
    this.barEl = typeof document !== 'undefined' ? document.getElementById('onboardFill') : null;
    this.skipBtn = typeof document !== 'undefined' ? document.getElementById('onboardSkip') : null;
    this.doneBtn = typeof document !== 'undefined' ? document.getElementById('onboardDone') : null;

    this.active = false;
    this.index = 0;
    this.highlightedEl = null;
    this.initBuilt = world?.stats?.player?.built || 0;
    this.initPowers = world?.stats?.player?.powersUsed || 0;
    this.initKills = world?.stats?.player?.kills || 0;

    if (this.skipBtn) this.skipBtn.onclick = () => this.dismiss();
    if (this.doneBtn) this.doneBtn.onclick = () => this.complete();

    if (enabled && !world?.observing && (force || !isOnboardingDone(this.storage))) {
      this.start();
    } else {
      this.hide();
    }
  }

  start() {
    this.active = true;
    this.index = 0;
    this.initBuilt = this.world?.stats?.player?.built || 0;
    this.initPowers = this.world?.stats?.player?.powersUsed || 0;
    this.initKills = this.world?.stats?.player?.kills || 0;
    this.renderStep();
  }

  clearHighlight() {
    if (this.highlightedEl) {
      this.highlightedEl.classList.remove('onboard-pulse');
      this.highlightedEl = null;
    }
  }

  hide() {
    this.active = false;
    this.clearHighlight();
    if (this.card) this.card.hidden = true;
  }

  dismiss() {
    setOnboardingDone(true, this.storage);
    this.hide();
  }

  complete() {
    setOnboardingDone(true, this.storage);
    const w = this.world;
    if (w && !w.winner && !w.observing && w.humanSide) {
      w.credits[w.humanSide] += 300;
      w.events.push({ type: 'dramaBanner', level: 'gold', title: '✦ 新手战术特训完成 · +$300', sub: '你已掌握核心指挥流程，祝旗开得胜！' });
      w.events.push({ type: 'ready', kind: 'building' });
    }
    this.hide();
  }

  renderStep() {
    const step = ONBOARD_STEPS[this.index];
    if (!step) return this.complete();
    const d = dict();
    const loc = d.onboardSteps?.[step.id];
    this.clearHighlight();
    if (this.card) this.card.hidden = false;
    if (this.stepEl) this.stepEl.textContent = d.onboardHeader(this.index + 1, ONBOARD_STEPS.length);
    if (this.titleEl) this.titleEl.textContent = loc ? loc[0] : step.title;
    if (this.descEl) this.descEl.textContent = loc ? loc[1] : step.desc;
    if (this.hintEl) this.hintEl.textContent = loc ? loc[2] : step.hint;
    if (this.barEl) this.barEl.style.width = `${((this.index + 1) / ONBOARD_STEPS.length) * 100}%`;
    if (this.doneBtn) this.doneBtn.hidden = this.index < ONBOARD_STEPS.length - 1;
    if (step.target && typeof document !== 'undefined') {
      const sel = (step.target === '#cmdPowers' && this.world?.rift) ? '#deck' : step.target;
      const el = document.querySelector(sel);
      if (el && !el.hidden) {
        el.classList.add('onboard-pulse');
        this.highlightedEl = el;
      }
    }
  }

  advance() {
    this.index++;
    if (this.index >= ONBOARD_STEPS.length) this.complete();
    else this.renderStep();
  }

  update() {
    if (!this.active || !this.world || this.world.winner || this.world.observing) {
      if (this.active && (this.world?.winner || this.world?.observing)) this.hide();
      return;
    }
    const w = this.world;
    const step = ONBOARD_STEPS[this.index];
    if (!step) return;
    // V56：战中三选一浮层弹出时自动暂避隐藏新手卡，杜绝底部重叠遮字
    if (this.card) {
      const choiceOpen = !!(w.rewards?.pendingChoice && !w.winner && !w.observing && !w.replaying);
      this.card.hidden = choiceOpen;
    }

    if (step.id === 'select_move') {
      const hasSel = (this.game?.selection?.size || 0) > 0;
      const hasMoved = w.unitsOf('player').some(u => u.weapon && u.order && u.order.type !== 'idle');
      if (hasSel && hasMoved) this.advance();
    } else if (step.id === 'produce_build') {
      const builtGrew = (w.stats.player.built || 0) > this.initBuilt;
      const queued = w.buildingsOf('player').some(b => b.queue?.length > 0) || !!w.sides.player.placing;
      if (builtGrew || queued) this.advance();
    } else if (step.id === 'cast_skill') {
      const usedPower = (w.stats.player.powersUsed || 0) > this.initPowers;
      const usedRift = !!(w.rift?.pilots?.player?.unit && (w.rift.pilots.player.unit.blinkReady > 0 || w.rift.pilots.player.unit.fieldReady > 0));
      const usedSuper = (w.stats.player.superFired || 0) > 0;
      if (usedPower || usedRift || usedSuper) this.advance();
    } else if (step.id === 'surge_finish') {
      const gotKill = (w.stats.player.kills || 0) > this.initKills;
      const surged = (w.rewards?.surgeActiveUntil || 0) > w.tickCount;
      if (gotKill || surged) this.complete();
    }
  }
}
