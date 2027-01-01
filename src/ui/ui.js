// Red Alert L4 HUD Orchestrator — Top Bar, Build Grid Shell, Tooltip Host & L2 HudPanelRegistry
// Delegates DOM wiring to hudBindings, special modes to hudModes, tactical panels to hudPanels.

import { UNITS, BUILDINGS, UPGRADES, TICK_RATE } from '../config.js';
import { formatMutatorIcons, formatMutatorLabels } from '../sim/mutators.js';
import { Scoreboard, computeMatchRank } from './scoreboard.js';
import { CAMPAIGN_MISSIONS } from '../sim/campaign.js';
import { recordMatchResult } from '../meta/progression.js';
import { resolveQualityTier } from '../data/platformSettings.js';
import { dict, isEn, locItemName, locModeName, locText } from '../i18n/i18n.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import { collectTacticalAlerts } from "../data/alertRules.js";
import { buildMicroTiles, detectOffscreenBaseAlert, resolvePrereqJumpTarget, computeEntityCombatStats, formatSurvivalWaveIntel, buildHoverCardData, collectSuperTimers, resolveSuperTimerTarget, resolveHudHoverSpotlightIds, computeTabSubgroupState, collectActiveBoss, collectAceSquad, collectBattleTicker, unitVetProgress, collectCasterSummary, collectProductionQueues, buildAimBannerData, describeMode, collectTheaterEventPill, buildBuildingQueueChips, computeControlGroupSummary, collectWoundedUnitIds, collectMultiBuildingActions, collectSelectionStatusBadges, computeBuildGridCardMeta, buildPassengerChips, formatDockMultiStatus, formatDockSingleStatus } from "./hudSelectors.js";
import { defOfItem, TABS, playerProducts, TECH_ICONS, buildPowerTooltipHtml, buildEconomyTooltipHtml, computeEffectiveBuildTimeSec, computeTooltipPosition, buildItemTooltipHtml, buildControlGroupTooltipHtml, buildDoctrineTooltipHtml, buildSurgeTooltipHtml, buildSuperweaponTooltipHtml, buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml } from "./hudTooltips.js";
import * as bindings from "./hudBindings.js";
import { initUiDomBindings, layoutTopLeftHud, layoutTopCenterHud } from "./hudBindings.js";
import * as modes from "./hudModes.js";
import * as panels from "./hudPanels.js";
import { createUiHudPanels } from "./hudPanels.js";

export {
  collectTacticalAlerts,
  buildMicroTiles, detectOffscreenBaseAlert, resolvePrereqJumpTarget, computeEntityCombatStats,
  formatSurvivalWaveIntel, buildHoverCardData, collectSuperTimers, resolveSuperTimerTarget,
  resolveHudHoverSpotlightIds, computeTabSubgroupState, collectActiveBoss, collectAceSquad,
  collectBattleTicker, unitVetProgress, collectCasterSummary, collectProductionQueues,
  buildAimBannerData, describeMode, collectTheaterEventPill, buildBuildingQueueChips,
  computeControlGroupSummary, collectWoundedUnitIds, collectMultiBuildingActions,
  collectSelectionStatusBadges, computeBuildGridCardMeta, buildPassengerChips,
  formatDockMultiStatus, formatDockSingleStatus,
  buildPowerTooltipHtml, buildEconomyTooltipHtml, computeEffectiveBuildTimeSec,
  computeTooltipPosition, buildItemTooltipHtml, buildControlGroupTooltipHtml,
  buildDoctrineTooltipHtml, buildSurgeTooltipHtml, buildSuperweaponTooltipHtml,
  buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml,
};

export { layoutTopLeftHud, layoutTopCenterHud };

export class UI {
  // 无 GL 占位图标：SVG data URL，按类型首字渲染（建造栏在渲染器缺失时用）
  static placeholderIcon(item) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    const ch = (def?.name || item || '?').slice(0, 1);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='48'><rect width='64' height='48' fill='#182230'/><text x='32' y='32' font-size='22' text-anchor='middle' fill='#8fa2b5'>${ch}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  constructor(game, world, sound, renderer, input) {
    this.game = game;
    this.world = world;
    this.sound = sound;
    this.renderer = renderer;
    this.input = input;
    this.camera = input?.cam ?? renderer?.cam ?? null;
    this.scoreboard = new Scoreboard(world, input, game);
    this.tab = 'buildings';
    this.buttons = new Map();
    this.timer = 0;
    this.msgTtl = 0;
    this.alertTtl = 0;
    this.overlayShown = false;
    this.debriefMetric = 'army';
    this._iconPumpId = null;
    this._iconQueue = [];
    this._iconWarmQueue = [];

    this.el = {
      credits: document.getElementById('credits'),
      incomeRate: document.getElementById('incomeRate'),
      matchClock: document.getElementById('matchClock'),
      kills: document.getElementById('killsBadge'),
      powerWrap: document.getElementById('powerWrap'),
      powerFill: document.getElementById('powerFill'),
      power: document.getElementById('power'),
      msg: document.getElementById('msg'),
      advisorPill: document.getElementById('advisorPill'),
      autoMacroBtn: document.getElementById('autoMacroBtn'),
      slowMoBtn: document.getElementById('slowMoBtn'),
      slowMoBanner: document.getElementById('slowMoBanner'),
      eventPill: document.getElementById('eventPill'),
      evaChoices: document.getElementById('evaChoices'),
      prodStrip: document.getElementById('prodStrip'),
      grid: document.getElementById('buildgrid'),
      selinfo: document.getElementById('selinfo'),
      cmdDock: document.getElementById('cmdDock'),
      groupBar: document.getElementById('groupBar'),
      survivalHUD: document.getElementById('survivalHUD'),
      survWave: document.getElementById('survWave'),
      survStatus: document.getElementById('survStatus'),
      survScore: document.getElementById('survScore'),
      nextWaveBtn: document.getElementById('nextWaveBtn'),
      survIntel: document.getElementById('survIntel'),
      survPerks: document.getElementById('survPerks'),
      watchReplayBtn: document.getElementById('watchReplayBtn'),
      rewindTurnBtn: document.getElementById('rewindTurnBtn'),
      copyReplayBtn: document.getElementById('copyReplayBtn'),
      exportPosterBtn: document.getElementById('exportPosterBtn'),
      dockUnit: document.getElementById('dockUnit'),
      dockMeta: document.getElementById('dockMeta'),
      dockHpBar: document.getElementById('dockHpBar'),
      dockHoldLabel: document.getElementById('dockHoldLabel'),
      dockRevLabel: document.getElementById('dockRevLabel'),
      dockSmokeLabel: document.getElementById('dockSmokeLabel'),
      dockScatterLabel: document.getElementById('dockScatterLabel'),
      dockForceFireLabel: document.getElementById('dockForceFireLabel'),
      dockRetreatLabel: document.getElementById('dockRetreatLabel'),
      dockProToggle: document.getElementById('dockProToggle'),
      dockProLabel: document.getElementById('dockProLabel'),
      dockCtxLabel: document.getElementById('dockCtxLabel'),
      unitSkillBtn: document.getElementById('unitSkillBtn'),
      unitSkillName: document.getElementById('unitSkillName'),
      unitSkillState: document.getElementById('unitSkillState'),
      powerBtns: [document.getElementById('powerBtn0'), document.getElementById('powerBtn1'), document.getElementById('powerBtn2')],
      powerNames: [document.getElementById('powerName0'), document.getElementById('powerName1'), document.getElementById('powerName2')],
      powerStates: [document.getElementById('powerState0'), document.getElementById('powerState1'), document.getElementById('powerState2')],
      surgeBtn: document.getElementById('surgeBtn'),
      surgeState: document.getElementById('surgeState'),
      doctrineWrap: document.getElementById('doctrineWrap'),
      doctrineBtn: document.getElementById('doctrineBtn'),
      doctrineIcon: document.getElementById('doctrineIcon'),
      doctrineLabel: document.getElementById('doctrineLabel'),
      doctrineCd: document.getElementById('doctrineCd'),
      tacticalPicker: document.getElementById('tacticalPicker'),
      modulePicker: document.getElementById('modulePicker'),
      moduleBadges: document.getElementById('moduleBadges'),
      overlay: document.getElementById('overlay'),
      overlayCrest: document.getElementById('overlayCrest'),
      overlaySub: document.getElementById('overlaySub'),
      overlayText: document.getElementById('overlayText'),
      overlayRank: document.getElementById('overlayRank'),
      overlayMerit: document.getElementById('overlayMerit'),
      overlayMedals: document.getElementById('overlayMedals'),
      nextMissionBtn: document.getElementById('nextMissionBtn'),
      statsGrid: document.getElementById('statsGrid'),
      tooltip: document.getElementById('tooltip'),
      alertBanner: document.getElementById('alertBanner'),
      edgeDangerPulse: document.getElementById('edgeDangerPulse'),
      aimBanner: document.getElementById('aimBanner'),
      alertStrip: document.getElementById('alertStrip'),
      hoverCard: document.getElementById('hoverCard'),
      aceSquadBar: document.getElementById('aceSquadBar'),
      bossBar: document.getElementById('bossBar'),
      swTimers: document.getElementById('swTimers'),
      battleTicker: document.getElementById('battleTicker'),
      casterBar: document.getElementById('casterBar'),
      gameState: document.getElementById('gameState'),
      diffBadge: document.getElementById('diffBadge'),
      fpsBadge: document.getElementById('fpsBadge'),
      qualityDesc: document.getElementById('qualityDesc'),
      fpsChk: document.getElementById('fpsChk'),
      settings: document.getElementById('settings'),
      superWrap: document.getElementById('superWrap'),
      superBtn: document.getElementById('superBtn'),
      superLabel: document.getElementById('superLabel'),
      superCd: document.getElementById('superCd'),
    };

    this.panels = createUiHudPanels();
    initUiDomBindings(this);
    this.timer = 5;
    this.lastGroupKey = "";
    this.syncKeybindLabels();
    this.update();
  }

  setWorld(nextWorld) {
    this._cancelIconPump?.();
    this.world = nextWorld;
    this.scoreboard?.setWorld?.(nextWorld);
    this.overlayShown = false;
    this.el.overlay?.classList?.add('hidden');
    this.shownCredits = Math.floor(nextWorld?.credits?.[nextWorld?.localSide] ?? 0);
    this.minedHist = [];
    this.timer = 5;
    this._selSingleHtml = '';
    this._selMultiSig = '';
    this._selIdleSig = '';
    this._alertSig = '';
    this._advSig = '';
    this._prodStripSig = '';
    this._swSig = '';
    this._bossSig = '';
    this._bossData = null;
    this._aceSig = '';
    this._hoverSig = '';
    this._btSig = '';
    this._eventPillSig = '';
    this._casterSig = '';
    this._aimSig = '';
    this._lastSurvIntelKey = '';
    this.lastSurvPerksKey = '';
    this.lastModuleOfferKey = '';
    this.lastModuleBadgesKey = '';
    this.lastChoiceKey = '';
    this.lastGroupKey = '';
  }

  refreshLanguage() {
    this.rebuildGrid();
    this.syncKeybindLabels();
    this.lastGroupKey = '';
    this.lastModuleOfferKey = '';
    this.lastModuleBadgesKey = '';
    this._aceSig = '';
    this._swSig = '';
    this._bossSig = '';
    this._aimSig = '';
    this._alertSig = '';
    this._advSig = '';
    this._prodStripSig = '';
    this._hoverSig = '';
    this._btSig = '';
    this._eventPillSig = '';
    this._casterSig = '';
    this._syncQualityUi?.(this.renderer?.qualityTier ?? resolveQualityTier());
    if (this._lastMsgRaw && this.el.msg && this.msgTtl > 0) {
      this.el.msg.textContent = locText(this._lastMsgRaw);
    }
    this.scoreboard.setOpen(!this.scoreboard.board.hidden);
    this.updateDiffBadge();
    this.timer = 5;
    this.update();
    if (this.overlayShown && this.world?.winner && this.el.overlay && !this.el.overlay.classList.contains('hidden')) {
      this.renderDebriefOverlay(this.world, this._debriefOutcomeMeta);
    }
  }

  setDiffBadgeContext(ctx = {}) {
    this._diffBadgeCtx = ctx;
    this.updateDiffBadge();
  }

  updateDiffBadge() {
    const w = this.world;
    if (!this.el.diffBadge || !w) return;
    const ctx = this._diffBadgeCtx || {};
    const m = ctx.mission || (w.campaignState ? CAMPAIGN_MISSIONS[w.campaignState.missionId] : null);
    const modeKey = ctx.modeKey || w.mode?.id || w.mode?.key || '';
    const modeName = w.mode?.name || '';
    const mutIcons = (!w.dailyChallenge && w.mutators?.length) ? ` · ${formatMutatorIcons(w.mutators)}` : '';
    const en = isEn();
    if (w.replaying || ctx.isReplay) {
      this.el.diffBadge.textContent = en
        ? `REPLAY · ${locModeName(modeKey, locText(modeName))}${mutIcons}`
        : `录像回放 · ${modeName}${mutIcons}`;
    } else if (ctx.isLan) {
      this.el.diffBadge.textContent = en
        ? `LAN [${ctx.roomCode || ''}] · ${locModeName(modeKey, locText(modeName))}`
        : `局域网 [${ctx.roomCode || ''}] · ${modeName}`;
    } else if (w.dailyChallenge) {
      this.el.diffBadge.textContent = en
        ? `📅 DAILY ${w.dailyChallenge.dateKey} · ×${w.dailyChallenge.scoreMul}`
        : `📅 每日挑战 ${w.dailyChallenge.dateKey} · ×${w.dailyChallenge.scoreMul}`;
    } else if (m) {
      this.el.diffBadge.textContent = `${locText(m.act)} · ${locText(m.name)}`;
    } else {
      const prefix = ctx.seatsLabel ? `${ctx.seatsLabel} · ` : '';
      this.el.diffBadge.textContent = `${prefix}${locModeName(modeKey, locText(modeName))}${mutIcons}`;
    }
    this.el.diffBadge.title = (!w.dailyChallenge && w.mutators?.length) ? formatMutatorLabels(w.mutators, en) : '';
  }


  destroy() {
    this._cancelIconPump?.();
    clearTimeout(this.streakTimer);
    this.streakTimer = null;
    if (this.buttons) {
      for (const btn of this.buttons.values()) {
        if (btn?._prereqTimer) clearTimeout(btn._prereqTimer);
        if (btn) {
          btn.onclick = btn.oncontextmenu = btn.onmouseenter = btn.onmousemove = btn.onmouseleave = null;
        }
      }
      this.buttons.clear();
    }
    this.panels?.disposeAll?.(this);
    this.scoreboard?.destroy?.();
    if (this.el) {
      const detachNode = n => {
        if (!n) return;
        n.onclick = n.oncontextmenu = n.onmouseenter = n.onmousemove = n.onmouseleave = n.onmouseover = n.onmouseout = n.onchange = n.oninput = null;
      };
      for (const val of Object.values(this.el)) {
        if (Array.isArray(val)) val.forEach(detachNode);
        else detachNode(val);
      }
      detachNode(this.el.credits?.parentElement);
    }
    if (this.actions) {
      for (const btn of Object.values(this.actions)) if (btn) btn.onclick = null;
    }
    if (this.dockBtns) {
      for (const btn of Object.values(this.dockBtns)) if (btn) btn.onclick = null;
    }
    if (typeof document !== 'undefined') {
      for (const id of ['tacticalPicker', 'modulePicker', 'groupBar', 'overlayMerit']) {
        const el = document.getElementById(id); if (el) el.innerHTML = '';
      }
    }
    this._disposeDomBindings?.();
    this._disposeDomBindings = null;
    this.world = this.input = this.renderer = null;
  }

  showStreak(label, sub = '', tier = 2) {
    const el = this.el.killFeed;
    if (!el) return;
    this.el.killTitle.textContent = locText(label);
    this.el.killSub.textContent = locText(sub);
    el.className = `tier-${Math.min(5, Math.max(2, tier))}`;
    clearTimeout(this.streakTimer);
    this.streakTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  setTab(tab) {
    if (this.world.observing) return;
    const changed = this.tab !== tab;
    this.scoreboard.setOpen(false);
    this.tab = tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    this.rebuildGrid();
    this.updateProdStrip();
    if (changed) this.sound?.play?.({ type: 'select' });
  }

  // main 注入：点击超武按钮 → 进入瞄准模式
  bindSuper(cb) { this.superCb = cb; }

  _cancelIconPump() {
    if (this._iconPumpId != null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._iconPumpId);
      else clearTimeout(this._iconPumpId);
      this._iconPumpId = null;
    }
    this._iconQueue = [];
    this._iconWarmQueue = [];
  }

  _scheduleIconPump() {
    if (this._iconPumpId != null) return;
    if (!this._iconQueue.length && !this._iconWarmQueue.length) return;
    const step = () => {
      this._iconPumpId = null;
      if (!this.renderer || !this.world) { this._iconQueue = []; this._iconWarmQueue = []; return; }
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let rendered = 0;
      while (this._iconQueue.length && (rendered === 0 || ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) < 5)) {
        const job = this._iconQueue.shift();
        try {
          const url = this.renderer.getItemIcon(job.item);
          if (job.img && job.img.isConnected !== false) job.img.src = url;
        } catch { /* fallback placeholder already set */ }
        rendered++;
      }
      if (!this._iconQueue.length && rendered === 0 && this._iconWarmQueue.length) {
        const item = this._iconWarmQueue.shift();
        try {
          if (!this.renderer.getCachedItemIcon?.(item)) this.renderer.getItemIcon(item);
        } catch { /* noop */ }
      }
      if (this._iconQueue.length || this._iconWarmQueue.length) this._scheduleIconPump();
    };
    this._iconPumpId = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(step)
      : setTimeout(step, 16);
  }

  rebuildGrid() {
    this._cancelIconPump();
    this.el.grid.innerHTML = '';
    this.buttons.clear();
    const faction = this.world.sides[this.world.localSide].faction;
    const asyncIcons = typeof requestAnimationFrame === 'function' && !!this.renderer?.getCachedItemIcon;
    for (const item of playerProducts(TABS[this.tab], faction)) {
      const def = defOfItem(item);
      const btn = document.createElement('button');
      const isTech = !!UPGRADES[item];
      btn.className = isTech ? 'bbtn is-tech' : 'bbtn';
      const img = document.createElement('img');
      // 科技项使用专属高对比军工 SVG 徽章；单位/建筑使用影棚级 3D 渲染图标（异步分帧烘焙，杜绝切页卡顿）
      if (TECH_ICONS[item]) img.src = TECH_ICONS[item];
      else if (asyncIcons) {
        const cached = this.renderer.getCachedItemIcon(item);
        img.src = cached || UI.placeholderIcon(item);
        if (!cached) this._iconQueue.push({ item, img });
      } else {
        try { img.src = this.renderer ? this.renderer.getItemIcon(item) : UI.placeholderIcon(item); }
        catch { img.src = UI.placeholderIcon(item); }
      }
      const itemName = locItemName(item, def.name);
      img.width = 66; img.height = 46; img.alt = itemName;
      btn.appendChild(img);
      const powBadge = BUILDINGS[item]?.power
        ? `<span class="bpow${BUILDINGS[item].power < 0 ? ' drain' : ''}">${BUILDINGS[item].power > 0 ? `+${BUILDINGS[item].power}` : BUILDINGS[item].power}⚡</span>`
        : '<span class="bpow"></span>';
      btn.dataset.item = item;
      btn.insertAdjacentHTML('beforeend',
        `${powBadge}<span class="bname">${itemName}</span><span class="bcost">$${def.cost}</span>` +
        `<span class="bcount" style="display:none"></span><span class="bcancel" aria-label="Cancel">−</span><span class="block"></span><span class="bprog"></span>`);
      // 左键下单（Shift 或移动端 ×5 批量；点移动端 − 撤单；V84 前置未解锁自动高亮根前置）
      btn.onclick = (e) => {
        if (btn._lpFiredUntil && performance.now() < btn._lpFiredUntil) { btn._lpFiredUntil = 0; return; }
        if (this.world.observing || this.world.replaying || this.world.winner) return;
        this.game.userPlay = true;
        const me = this.world.localSide;
        const qty = (e.shiftKey || (UNITS[item] && this.mobileBatchQty === 5)) ? 5 : 1;
        if (e.target?.closest?.('.bcancel')) {
          e.stopPropagation();
          this.world.issueCommand(me, { type: 'cancelProduce', item, n: qty });
          this.updateBuildGrid(); this.updateProdStrip(); return;
        }
        const jump = resolvePrereqJumpTarget(this.world, me, item);
        if (jump && jump.buildable && jump.actionItem !== item) {
          this.setTab(jump.tab);
          this.highlightBuildCard(jump.actionItem);
          const wantNm = locItemName(item, def.name);
          const actNm = locItemName(jump.actionItem, defOfItem(jump.actionItem)?.name || jump.actionItem);
          this.world.messages.push({
            side: me, ttl: 115,
            text: isEn() ? `🔗 To unlock ${wantNm}, build ${actNm} first (highlighted)` : `🔗 解锁「${wantNm}」需先建造「${actNm}」（已为您高亮定位）`,
          });
          this.sound?.play?.({ type: 'select' });
          return;
        }
        this.world.issueCommand(me, { type: 'produce', item, n: qty });
      };
      btn.oncontextmenu = e => {
        e.preventDefault();
        if (this.world.observing || this.world.replaying || this.world.winner) return;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'cancelProduce', item, n: e.shiftKey ? 5 : 1 });
      };
      // 工具提示
      btn.onmouseenter = e => this.showTip(item, e);
      btn.onmousemove = e => this.moveTip(e);
      btn.onmouseleave = () => this.el.tooltip.classList.add('hidden');
      this.el.grid.appendChild(btn);
      this.buttons.set(item, btn);
    }
    if (asyncIcons) {
      for (const tabKey of ['buildings', 'infantry', 'vehicles']) {
        if (tabKey === this.tab) continue;
        for (const it of playerProducts(TABS[tabKey], faction)) {
          if (!TECH_ICONS[it] && !this.renderer.getCachedItemIcon(it)) this._iconWarmQueue.push(it);
        }
      }
      this._scheduleIconPump();
    }
  }

  highlightBuildCard(item) {
    const btn = this.buttons.get(item);
    if (!btn) return;
    btn.classList.remove('prereq-pulse');
    void btn.offsetWidth;
    btn.classList.add('prereq-pulse');
    btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    clearTimeout(btn._prereqTimer);
    btn._prereqTimer = setTimeout(() => btn.classList.remove('prereq-pulse'), 1700);
  }

  // V95: 从交互式科技树点击未解锁节点时复用 V84 根前置跳转与脉冲高亮
  focusPrereqFor(item) {
    const me = this.world?.localSide;
    if (!me) return false;
    const def = defOfItem(item);
    const jump = resolvePrereqJumpTarget(this.world, me, item);
    if (!jump || !jump.buildable) return false;
    this.setTab(jump.tab);
    this.highlightBuildCard(jump.actionItem);
    const en = isEn();
    const wantNm = locItemName(item, def?.name || item);
    const actDef = defOfItem(jump.actionItem);
    const actNm = locItemName(jump.actionItem, actDef?.name || jump.actionItem);
    this.world.messages.push({
      side: me,
      text: en
        ? `🔗 To unlock ${wantNm}, build ${actNm} first (highlighted)`
        : `🔗 解锁「${wantNm}」需先建造「${actNm}」（已为您高亮定位）`,
      ttl: 115,
    });
    this.sound?.play?.({ type: 'select' });
    return true;
  }

  showTip(item, e, factionOverride = null) {
    const html = buildItemTooltipHtml(this.world, item, isEn(), factionOverride);
    if (!html || !this.el.tooltip) return;
    this.el.tooltip.innerHTML = html;
    this.el.tooltip.classList.remove('hidden');
    this.moveTip(e);
  }

  hideTip() {
    this.el.tooltip?.classList.add('hidden');
  }

  moveTip(e) {
    const tip = this.el.tooltip;
    if (!tip || !e) return;
    const dockEl = e.currentTarget?.closest?.('#cmdDock, #groupBar') || e.target?.closest?.('#cmdDock, #groupBar');
    const anchorTop = dockEl?.getBoundingClientRect ? dockEl.getBoundingClientRect().top : null;
    const { x, y } = computeTooltipPosition(
      e.clientX,
      e.clientY,
      tip.offsetWidth || 244,
      tip.offsetHeight || 160,
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 720,
      anchorTop,
    );
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }


  // ---------- 子系统委托（hudBindings / hudModes / hudPanels） ----------
  syncKeybindLabels() { return bindings.syncKeybindLabels(this); }
  triggerDockCommand(cmd) { return bindings.triggerDockCommand(this, cmd); }
  updateRift() { return modes.updateRift(this); }
  renderDebriefOverlay(w, outcomeMeta = null) { return modes.renderDebriefOverlay(this, w, outcomeMeta); }
  updateSurvival() { return modes.updateSurvival(this); }
  updateBuildGrid() { return panels.updateBuildGrid(this); }
  updateSelInfo() { return panels.updateSelInfo(this); }
  updateGroupBar() { return panels.updateGroupBar(this); }
  updateDock() { return panels.updateDock(this); }
  updateCounterAdvisor() { return panels.updateCounterAdvisor(this); }
  updateSlowMoHud() { return panels.updateSlowMoHud(this); }
  updateAlertStrip() { return panels.updateAlertStrip(this); }
  updateHoverCard() { return panels.updateHoverCard(this); }
  updateSuperTimers() { return panels.updateSuperTimers(this); }
  updateEventPill() { return panels.updateEventPill(this); }
  updateBattleTicker() { return panels.updateBattleTicker(this); }
  updateCasterBar() { return panels.updateCasterBar(this); }
  updateProdStrip() { return panels.updateProdStrip(this); }
  updateAceSquadBar() { return panels.updateAceSquadBar(this); }
  updateBossBar() { return panels.updateBossBar(this); }
  updateAimBanner() { return panels.updateAimBanner(this); }
  layoutHudStacks() {
    if (typeof document === 'undefined') return;
    // P0-C: 必须先排顶中队列（casterBar / dramaBanner / bossBar / alertBanner），再排左上队列，杜绝 #evaComms 与 #dramaBanner 同帧叠字
    layoutTopCenterHud(document);
    layoutTopLeftHud(document);
  }

  update() {
    if (this.overlayShown) return;
    const w = this.world, me = w.localSide;
    if (w.rift) this.updateRift();
    const pilot = w.rift?.pilots[me]?.unit;
    const selectedHp = pilot && this.game.selection.size === 1 && this.game.selection.has(pilot.id) ? pilot.hp : null;
    if (++this.timer % 6 !== 0 && !w.winner && selectedHp === this.lastPilotHp) return;
    this.lastPilotHp = selectedHp;
    this.scoreboard.update();

    // 顶部栏：平滑滚动资金 + 实时采矿速率 + 对局时钟 + 电力条（修复星核 0/0 误满条）+ 战况
    const targetCred = Math.floor(w.credits[me]);
    const diffCred = targetCred - (this.shownCredits ?? targetCred);
    this.shownCredits = Math.abs(diffCred) < 6 ? targetCred : Math.round((this.shownCredits ?? targetCred) + diffCred * 0.42);
    this.el.credits.textContent = `${this.shownCredits}`;
    if (this.el.incomeRate) {
      const mined = w.stats[me].mined || 0;
      const hist = this.minedHist;
      if (!hist.length || w.tickCount - hist[hist.length - 1].tick >= 30) {
        hist.push({ tick: w.tickCount, mined });
        while (hist.length > 1 && w.tickCount - hist[0].tick > 900) hist.shift();
      }
      const spanSec = (w.tickCount - hist[0].tick) / TICK_RATE;
      const hasHarv = w.unitsOf(me).some(u => u.type === 'harvester');
      if (!w.observing && !w.rift && !hasHarv && w.tickCount > 180) {
        this.el.incomeRate.textContent = isEn() ? '⚠ No Harv' : '⚠ 无矿车';
        this.el.incomeRate.classList.add('warn');
      } else if (spanSec >= 4) {
        const rate = Math.round((mined - hist[0].mined) / spanSec);
        this.el.incomeRate.textContent = rate > 0 ? `+$${rate}/s` : '';
        this.el.incomeRate.classList.remove('warn');
      } else {
        this.el.incomeRate.textContent = '';
        this.el.incomeRate.classList.remove('warn');
      }
    }
    if (this.el.matchClock) {
      const sec = Math.floor(w.tickCount / TICK_RATE);
      this.el.matchClock.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    }
    if (this.el.fpsBadge && this.showFps && this.renderer) {
      const qLbl = dict().qualityBtns[this.renderer.qualityTier] || this.renderer.quality?.label || 'HIGH';
      const entN = w.entities?.size || 0;
      const mem = this.renderer.renderer?.info?.memory;
      const geoPart = mem ? ` · ${mem.geometries}G` : '';
      this.el.fpsBadge.textContent = `${this.renderer.fps ?? 60} FPS · ${qLbl} · ${entN}E${geoPart}`;
      this.el.fpsBadge.title = isEn()
        ? `Live Performance Telemetry: ${this.renderer.fps ?? 60} FPS · ${entN} active entities${mem ? ` · ${mem.geometries} WebGL geometries / ${mem.textures} textures` : ''}`
        : `实时性能遥测：${this.renderer.fps ?? 60} FPS · ${entN} 个战场实体${mem ? ` · ${mem.geometries} 几何体 / ${mem.textures} 纹理` : ''}`;
    }
    this.el.kills.textContent = `${w.stats[me].kills}/${w.stats[me].lost}`;
    const p = w.power[me];
    const standby = p.supply === 0 && p.demand === 0 && !w.buildingsOf(me).some(b => BUILDINGS[b.type]?.power);
    const pct = standby ? 0 : p.supply > 0 ? Math.min(100, (p.demand / p.supply) * 100) : 100;
    this.el.powerFill.style.width = pct + '%';
    this.el.power.textContent = standby ? (isEn() ? 'IDLE' : '待建') : `${p.demand}/${p.supply}`;
    this.el.powerWrap.classList.toggle('low', p.low);
    this.el.powerWrap.classList.toggle('standby', standby);

    // 消息
    const msgs = w.messages.filter(m => m.side === me);
    w.messages.length = 0;
    if (w.observing) {
      const mob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      this.el.msg.textContent = isEn()
        ? (w.spectating ? (mob ? 'Spectating · Tap Roster for base · Action for combat' : 'Spectating · Click a seat to focus base, Space for combat') : 'Eliminated · Spectating allied forces')
        : (w.spectating ? (mob ? '全图观战 · 点底部「战况」看席位，「激战」跳交战区' : '全图观战 · 点席位定位基地，空格跳转交战区') : '你已出局 · 继续观看队友作战');
      this.el.msg.style.opacity = 1;
    } else if (msgs.length) {
      this._lastMsgRaw = msgs[msgs.length - 1].text;
      this.el.msg.textContent = locText(this._lastMsgRaw);
      this.el.msg.style.opacity = 1;
      this.msgTtl = 36; // ~3.6s
    } else if (this.msgTtl > 0 && --this.msgTtl === 0) {
      this.el.msg.style.opacity = 0;
      this._lastMsgRaw = null;
    }

    // 受击警报横幅（game.alertTtl 由 main 驱动衰减；敌方超武预警期间强制显示）
    const strikeIncoming = (w.strikeAlarm?.ttl ?? 0) > 0;
    if (this.game.alertTtl > 0 || strikeIncoming) {
      this.el.alertBanner.style.display = 'block';
      this.el.alertBanner.textContent = strikeIncoming
        ? (w.strikeAlarm?.kind === 'nuke'
          ? (isEn() ? '☢ TACTICAL NUKE INBOUND — EVACUATE!' : '☢ 战术核导弹来袭 — 立即疏散！')
          : (isEn() ? '⚡ ION CANNON LOCKED — EVACUATE!' : '⚡ 天基离子炮锁定 — 立即疏散！'))
        : (isEn() ? '⚠ UNDER ATTACK' : '⚠ 遭到攻击');
    } else {
      this.el.alertBanner.style.display = 'none';
    }
    if (this.el.edgeDangerPulse) {
      const pulse = detectOffscreenBaseAlert(w, this.camera);
      this.el.edgeDangerPulse.classList.toggle('active', pulse.active);
      this.el.edgeDangerPulse.classList.toggle('strike', pulse.kind === 'strike');
    }

    // 暂停/变速徽章
    const binds = this.game.keybinds || DEFAULT_KEYBINDS;
    this.el.pause.textContent = this.game.paused ? '▶' : 'Ⅱ';
    this.el.pause.setAttribute('aria-pressed', String(this.game.paused));
    const gs = this.el.gameState;
    if (this.game.paused) {
      const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      gs.textContent = isMob
        ? (isEn() ? '⏸ PAUSED · TAP' : '⏸ 已暂停 · 轻点继续')
        : (isEn() ? `⏸ PAUSED (${keyLabel(binds, 'pause')})` : `⏸ 已暂停（${keyLabel(binds, 'pause')} 继续）`);
      gs.className = 'badge warn show';
    } else if (this.game.SPEEDS[this.game.speedIdx] !== 1) {
      gs.textContent = `⏩ ${this.game.SPEEDS[this.game.speedIdx]}x`;
      gs.className = 'badge show';
    } else gs.className = 'badge';

    // 超级武器按钮：研发授权后显示，双阵营动态名称（蓝军天基离子炮 / 红军战术核导弹）
    if (this.el.superWrap && this.el.superBtn && this.el.superCd) {
      const supReady = !w.observing && !w.replaying && w.upgrades[me].owned.has('super');
      this.el.superWrap.classList.toggle('hidden', !supReady);
      if (supReady) {
        const isNuke = w.sides[me].faction === 'enemy';
        const cd = w.superCd[me] ?? 0;
        const swKey = keyLabel(binds, 'superweapon');
        if (this.el.superLabel) {
          this.el.superLabel.textContent = isEn() ? (isNuke ? 'Tactical Nuke' : 'Ion Cannon') : (isNuke ? '战术核导弹' : '天基离子炮');
        }
        this.el.superBtn.classList.toggle('is-nuke', isNuke);
        this.el.superBtn.removeAttribute?.('title');
        this.el.superBtn.setAttribute?.('aria-label', isEn() ? (isNuke ? `Tactical Nuke (${swKey})` : `Ion Cannon (${swKey})`) : (isNuke ? `战术核导弹 (${swKey})` : `天基离子炮 (${swKey})`));
        this.el.superCd.textContent = cd > 0 ? `${Math.ceil(cd / 30)}s` : (isEn() ? `READY · ${swKey}` : `就绪 · ${swKey}`);
        this.el.superBtn.classList.toggle('ready', cd <= 0);
      }
    }


    // L2 HudPanelRegistry 有序驱动各战术面板模块
    if (!this.panels) this.panels = createUiHudPanels();
    this.panels.updateAll(this, this.timer);

    // 胜负结算（回放模式不弹遮罩，由回放时间轴 bar 掌控）
    if (w.winner && !w.replaying && !this.overlayShown) {
      this.overlayShown = true;
      const savedReplay = this.game.onMatchEnded?.();
      this.el.overlay.classList.remove('hidden');
      const rank = computeMatchRank(w);
      const outcomeMeta = this.el.overlayRank ? recordMatchResult(w, rank) : { newlyUnlocked: [], meritEarned: 0 };
      this._debriefOutcomeMeta = outcomeMeta;
      if (this.el.overlayRank) this.game.onCareerUpdated?.();
      this.renderDebriefOverlay(w, outcomeMeta);
      if (this.el.watchReplayBtn) this.el.watchReplayBtn.hidden = !savedReplay;
      if (this.el.copyReplayBtn) this.el.copyReplayBtn.hidden = !savedReplay;
    }
  }
}

