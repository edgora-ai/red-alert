// PR #16 新手 90 秒零门槛互动引导教练（非阻塞式，检测真实玩家操作推进，可随时跳过/重开，支持中英双语）

import { dict, isEn } from '../i18n/i18n.js';
import { createStorageAdapter } from '../platform/storage.js';
import { detectPlatform } from '../platform/runtime.js';

const ONBOARD_KEY = 'fw-onboard-v1';

function isTouchDeviceUi() {
  if (typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile')) return true;
  try { return !!detectPlatform().isMobile; } catch { return false; }
}

const MOBILE_ONBOARD_ZH = {
  select_move: [
    '① 滑屏与群选调兵',
    '单指滑屏、双指缩放；点左侧「屏内 / 全军」或长按 0.2s 拖动即可自由框选，轻点敌军/空地立刻进攻或移动。',
    '双击单位全选同屏同类 · 点「+加选」可连续点选多支部队',
  ],
  produce_build: [
    '② 一指建造扩军',
    '点右下角「建造」展开悬浮抽屉，造电厂、兵营或坦克；建筑完工后抽屉自动收起，轻点绿地放置。',
    '随时可在顶部 ⚙ 菜单开启「副官」自动补电补矿',
  ],
  cast_skill: [
    '③ 支援技能与英雄大招',
    '右侧常驻悬浮「支援技能 / 战术狂热」按钮，微操部队的同时一指释放扫描、EMP 或英雄大招掌控团战！',
    '支援技能免费冷却循环，团战前先手收益极高',
  ],
  surge_finish: [
    '④ 连杀充能 · 战术狂热',
    '击毁敌军充能「战术狂热」，满格亮起后轻点激活 10 秒全军超频爆发！',
    '特训完成奖励：+$300 战区启动经费',
  ],
};

const MOBILE_ONBOARD_EN = {
  select_move: [
    '1. Pan & Multi-Select',
    'Swipe 1 finger to pan, pinch to zoom; tap VIEW/ARMY or hold 0.2s & drag to box-select, then tap enemy or ground to attack/move.',
    'Double-tap a unit for all same-type on screen · Toggle +ADD for multi-tap',
  ],
  produce_build: [
    '2. Build & Expand',
    'Tap the bottom-right Build button to open the slide-over drawer; when a building finishes, tap green terrain or ⚡ Auto-Place.',
    'Tap 🤖 in the top bar anytime to automate power & harvesters',
  ],
  cast_skill: [
    '3. Tactical Powers & Ultimates',
    'Tap glowing Commander Power pills on the right edge or Hero ULT at the bottom to turn the battle!',
    'Powers recharge for free — open fights with Recon Scan or EMP',
  ],
  surge_finish: [
    '4. Killstreaks & Tactical Surge',
    'Destroy enemies to charge Tactical Surge, then tap it when lit for a 10s army-wide overdrive!',
    'Training Reward: +$300 starting credits',
  ],
};

export const ONBOARD_STEPS = [
  {
    id: 'select_move',
    title: '① 移屏、框选与调兵',
    desc: '用方向键 / 鼠标中键拖动 / 屏幕边缘移动视角；左键框选部队，右键地面移动或攻击敌军。',
    hint: '进阶提示：按 A 攻击移动 · 滚轮缩放视角 · 空格跳转最新交战点',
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

export function isOnboardingDone(storage = undefined) {
  return createStorageAdapter({ backend: storage }).get(ONBOARD_KEY, null) === 'done';
}

export function setOnboardingDone(done = true, storage = undefined) {
  const store = createStorageAdapter({ backend: storage });
  if (done) store.set(ONBOARD_KEY, 'done');
  else store.remove(ONBOARD_KEY);
}

export class OnboardingCoach {
  constructor(game, world, { force = false, enabled = true, storage = null } = {}) {
    this.game = game;
    this.world = world;
    this.storage = storage ?? undefined;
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
    const me = this.meSide();
    this.initBuilt = world?.stats?.[me]?.built || 0;
    this.initPowers = world?.stats?.[me]?.powersUsed || 0;
    this.initKills = world?.stats?.[me]?.kills || 0;

    if (this.skipBtn) this.skipBtn.onclick = () => this.dismiss();
    if (this.doneBtn) this.doneBtn.onclick = () => this.complete();

    // P0-C: 3 分钟新兵序章《破晓突围》是默认推荐入口，首次进入必须开启互动引导（I–V 幕保持纯净剧情）
    const allowAuto = !world?.campaignState || world.campaignState.missionId === 'first_contact';
    if (enabled && !world?.observing && !world?.replaying && (force || (allowAuto && !isOnboardingDone(this.storage)))) {
      this.start();
    } else {
      this.hide();
    }
  }

  meSide() {
    return this.world?.humanSide || this.world?.localSide || 'player';
  }

  start() {
    this.active = true;
    this.index = 0;
    const me = this.meSide();
    this.initBuilt = this.world?.stats?.[me]?.built || 0;
    this.initPowers = this.world?.stats?.[me]?.powersUsed || 0;
    this.initKills = this.world?.stats?.[me]?.kills || 0;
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
    // V72: 联机/回放绝不擅自本地改写资金（严守锁步与回放确定性）
    if (w && !w.winner && !w.observing && !w.replaying && !this.game?.isLan && w.humanSide) {
      w.issueCommand(w.humanSide, { type: 'onboardBonus', amount: 300 });
      w.events.push({
        type: 'dramaBanner',
        level: 'gold',
        title: '✦ 新手战术特训完成 · +$300',
        sub: '你已掌握核心指挥流程，祝旗开得胜！',
        titleEn: '✦ BASIC TRAINING COMPLETE · +$300',
        subEn: 'Core command loop mastered — good luck, Commander!',
      });
      w.events.push({ type: 'ready', kind: 'building' });
    }
    this.hide();
  }

  renderStep() {
    const step = ONBOARD_STEPS[this.index];
    if (!step) return this.complete();
    const d = dict();
    const loc = d.onboardSteps?.[step.id];
    const isRift = !!this.world?.rift;
    const isPrologue = this.world?.campaignState?.missionId === 'first_contact';
    const isEnLang = isEn();
    const isTouch = isTouchDeviceUi();
    this.clearHighlight();
    if (this.card) this.card.hidden = false;
    if (this.stepEl) this.stepEl.textContent = d.onboardHeader(this.index + 1, ONBOARD_STEPS.length);
    const mobileCopy = isTouch ? (isEnLang ? MOBILE_ONBOARD_EN : MOBILE_ONBOARD_ZH)[step.id] : null;
    if (this.titleEl) this.titleEl.textContent = mobileCopy ? mobileCopy[0] : (loc ? loc[0] : step.title);
    let descTxt = mobileCopy ? mobileCopy[1] : (loc ? loc[1] : step.desc);
    let hintTxt = mobileCopy ? mobileCopy[2] : (loc ? loc[2] : step.hint);
    if (!isTouch && isPrologue && step.id === 'produce_build') {
      hintTxt = isEnLang
        ? 'Tip: Flamers clear enemy bunkers · Engineers repair/hijack EMP or <35% HP vehicles · [L] auto-places ready buildings'
        : '实战技巧：喷火兵专清地堡 · 工程师右键瘫痪/残血敌坦可直接劫持 · 就绪建筑按 L 一键部署';
    } else if (!isTouch && isPrologue && step.id === 'cast_skill') {
      descTxt = isEnLang
        ? 'Select your Vanguard hero and press [W] for Prism Nova, or press [F2] / click bottom powers to swing the fight!'
        : '选中光棱指挥官按 [W] 释放「光棱新星」，或按 [F2] / 点击底部技能栏释放卫星扫描与支援技能！';
    }
    if (isRift && step.id === 'select_move') {
      descTxt = isTouch
        ? (isEnLang ? 'Tap Falcon or Rally on the bottom deck to send ground units into the glowing Star Rift (+1 pt/s)!' : '轻点底部「白隼」或「集结」调动地面部队抢占当前星核圈（独占每秒 +1 分）！')
        : (isEnLang ? 'Press [J] to select your Falcon hero or [U] to rally ground troops straight into the glowing Star Rift zone (+1 pt/s).' : '按 [J] 选中「白隼」原型指挥机，或按 [U] 一键调动地面部队抢占当前星核圈（独占每秒 +1 分）！');
      hintTxt = isTouch
        ? (isEnLang ? 'Swipe to pan · Pinch to zoom · Hold 0.2s & drag to box-select' : '单指滑屏 · 双指缩放 · 长按 0.2s 拖动自由框选')
        : (isEnLang ? 'Keys: [Z] Phase Blink · [W] Aegis Field · [Space]+Drag / Middle-Drag Pan' : '核心热键：[Z] 相位折跃 · [W] 神盾力场 · 滚轮缩放 · 空格+左键拖拽移屏');
    } else if (isRift && step.id === 'produce_build') {
      descTxt = isTouch
        ? (isEnLang ? 'Tap Rally to contest the Star Rift while opening the bottom-right Build drawer to train tanks.' : '轻点底部「集结」抢占星核，同时点右下角「建造」抽屉补电厂与兵营扩军。')
        : (isEnLang ? 'Press [U] to rally your ground army into the active Star Rift (+1 pt/s), while queuing tanks & buildings in the right dock.' : '按 [U] 一键调动地面主力抢占当前星核圈（+1 分/秒），同时在右侧建造栏补电厂/兵营扩军。');
      hintTxt = isTouch
        ? (isEnLang ? 'Tap a ready building to auto-close the drawer and place it on green terrain' : '建筑就绪后抽屉自动收起，直接轻点绿地放置')
        : (isEnLang ? 'Keys: [J] Select Falcon · [U] Rally to Rift · [L] Auto-deploy ready building' : '快捷键：[J] 选中白隼指挥机 · [U] 集结抢核 · [L] 一键部署就绪建筑');
    } else if (isRift && step.id === 'cast_skill') {
      descTxt = isTouch
        ? (isEnLang ? 'Tap Blink or Aegis Field on the bottom deck to dive, absorb damage, and trigger Echo Slash!' : '轻点底部「折跃」拖动瞄准切入，或点「力场」吸伤反爆（力场内回溯触发金色回斩）！')
        : (isEnLang ? 'Pilot your Falcon hero: press [Z] for Phase Blink (tap again for Echo Slash!) or [W] to activate Aegis Field and absorb damage.' : '操控「白隼」指挥机：按 [Z] 相位折跃切入（4s 内再按触发回斩！），或按 [W] 开启神盾力场吸伤反爆！');
      hintTxt = isTouch
        ? (isEnLang ? 'Pick up glowing Star Orbs & tap upgrade cards as they pop up' : '拾取战场星核球并在弹窗出现时直接点选模块升级')
        : (isEnLang ? 'Collect glowing Star Orbs & reach Lv2/Lv4 to draft Falcon modules with [F2/F3/F4]' : '拾取战场星核球并在 65s/140s 触发白隼模块三选一（[F2/F3/F4]）');
    } else if (isRift && step.id === 'surge_finish') {
      descTxt = isTouch
        ? (isEnLang ? 'Score eliminations to charge Star Nova to 100%, then tap Nova and drag to stun enemies & heal allies!' : '击毁敌军或占核将「星穹裂变」充能至 100%，轻点「裂变」选点引爆大范围瘫痪与友军急救！')
        : (isEnLang ? 'Score eliminations to charge Star Nova to 100%, then press [Tab] to unleash a devastating AoE stun & allied heal!' : '击毁敌军或占领星核将「星穹裂变」充能至 100%，按 Tab 选点释放大范围瘫痪与友军急救！');
      hintTxt = isEnLang
        ? 'Training reward: +$300 war chest bonus'
        : '特训完成奖励：+$300 战区启动经费';
    }
    if (this.descEl) this.descEl.textContent = descTxt;
    if (this.hintEl) this.hintEl.textContent = hintTxt;
    if (this.barEl) this.barEl.style.width = `${((this.index + 1) / ONBOARD_STEPS.length) * 100}%`;
    if (this.doneBtn) this.doneBtn.hidden = this.index < ONBOARD_STEPS.length - 1;
    if (step.target && typeof document !== 'undefined') {
      let sel = (isRift && (step.target === '#cmdPowers' || step.target === '#surgeBtn')) ? '#deck' : step.target;
      if (isTouch) {
        if (step.target === '#buildgrid') sel = '#mobileFabBuild';
        else if (step.target === '#cmdPowers' || step.target === '#surgeBtn') sel = '#mobilePowerDock';
      }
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
    if (!this.active || !this.world || this.world.winner || this.world.observing || this.world.replaying) {
      if (this.active && (this.world?.winner || this.world?.observing || this.world?.replaying)) this.hide();
      return;
    }
    const w = this.world;
    const step = ONBOARD_STEPS[this.index];
    if (!step) return;
    // V56+V200：战中三选一浮层或星核模组三选一弹出时自动暂避隐藏新手卡，杜绝底部重叠遮字与闪烁
    const me = this.meSide();
    if (this.card) {
      const choiceOpen = !!((w.rewards?.pendingChoice || w.rift?.pendingModule?.[me]) && !w.winner && !w.observing && !w.replaying);
      this.card.hidden = choiceOpen;
    }

    const myStats = w.stats?.[me];
    if (step.id === 'select_move') {
      const hasSel = (this.game?.selection?.size || 0) > 0;
      const hasMoved = w.unitsOf(me).some(u => u.weapon && u.order && u.order.type !== 'idle');
      if (hasSel && hasMoved) this.advance();
    } else if (step.id === 'produce_build') {
      const builtGrew = (myStats?.built || 0) > this.initBuilt;
      const queued = w.buildingsOf(me).some(b => b.queue?.length > 0) || !!w.sides?.[me]?.placing;
      if (builtGrew || queued) this.advance();
    } else if (step.id === 'cast_skill') {
      const usedPower = (myStats?.powersUsed || 0) > this.initPowers;
      const pilotUnit = w.rift?.pilots?.[me]?.unit;
      const usedRift = !!(pilotUnit && (pilotUnit.blinkReady > 0 || pilotUnit.fieldReady > 0));
      const usedUnitSkill = w.unitsOf(me).some(u => (u.skillCd || 0) > 0 || (u.smokeCd || 0) > 0);
      const usedSuper = (myStats?.superFired || 0) > 0;
      if (usedPower || usedRift || usedUnitSkill || usedSuper) this.advance();
    } else if (step.id === 'surge_finish') {
      const gotKill = (myStats?.kills || 0) > this.initKills;
      const surged = (w.rewards?.surgeActiveUntil || 0) > w.tickCount;
      if (gotKill || surged) this.complete();
    }
  }

  destroy() {
    this.hide();
    if (this.skipBtn) this.skipBtn.onclick = null;
    if (this.doneBtn) this.doneBtn.onclick = null;
    this.game = null;
    this.world = null;
  }
}
