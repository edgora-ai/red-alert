// 侧边建造栏、资源/电力 HUD、消息、选中信息、警报横幅、结算面板、音频设置

import { UNITS, BUILDINGS, UPGRADES, WEAPONS, DAMAGE_MULT, ECON, VET, POWERS, buildTicks, DIFFS, RIFT, RIFT_MODULES, UNIT_SKILLS, HERO_SKILLS, TICK_RATE, firstWaveTicks } from '../config.js';
import { SIDE_COLORS } from './renderer.js';
import { applyColorblindPalette } from './models.js';
import { formatMutatorIcons, formatMutatorLabels } from '../sim/mutators.js';
import { portraitSvg } from './drama.js';
import { anchorBlocked, pilotNeedsRally, hasRiftModule } from '../sim/rift.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { Scoreboard, scoreTeams, resultTable, computeMatchRank, debriefCrestSvg } from './scoreboard.js';
import { computeCounterAdvisor, evaluateSquadMatchup, computePlacementSynergy } from './tacticalUx.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../sim/campaign.js';
import { recordMatchResult } from '../progression.js';
import { getQualityPreset, loadUserSettings, resolveQualityTier, saveUserSettings } from '../platform.js';
import {
  dict, isEn, locArmor, locDiffName, locHeroSkill, locItemName, locModeName,
  locModule, locPower, locStance, locSurvivalPerk, locText, locUpgradeDesc,
} from '../i18n.js';
import { SURVIVAL_PERK_MAP, summarizeSurvivalWave } from '../sim/survival.js';
import { entityOnHighGround, unitInCraterCover, hasTechUplink } from '../sim/terrainOps.js';
import { ACE_AURA_RULES, isInspiredByAce } from '../sim/combatTactics.js';
import { effectiveRange, effectiveCooldown } from '../sim/combat.js';
import { TRICK_RULES, computeAceBounty } from '../sim/tricks.js';
import { cargoUsed } from '../sim/garrison.js';
import { canUseSmoke } from '../sim/teamplay.js';
import { unitCallsign, unitServiceRecord } from './livingWorld.js';
import { unitPersona } from '../sim/chronicle.js';
import { visibleToPlayer, hasFullVision } from '../sim/visibility.js';
import { EN_ITEMS, EN_POWERS } from '../i18nCatalog.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../keybinds.js';

// L2/L3 声明式告警、纯 HUD 选择器与工具提示已拆分至 data/alertRules.js、render/hudSelectors.js 与 render/hudTooltips.js
import { collectTacticalAlerts } from "../data/alertRules.js";
import {
  buildMicroTiles, detectOffscreenBaseAlert, resolvePrereqJumpTarget, computeEntityCombatStats,
  formatSurvivalWaveIntel, buildHoverCardData, collectSuperTimers, resolveSuperTimerTarget,
  resolveHudHoverSpotlightIds, computeTabSubgroupState, collectActiveBoss, collectAceSquad,
  collectBattleTicker, unitVetProgress, collectCasterSummary, collectProductionQueues,
  buildAimBannerData, describeMode, collectTheaterEventPill, buildBuildingQueueChips,
  computeControlGroupSummary, collectWoundedUnitIds, collectMultiBuildingActions,
  collectSelectionStatusBadges, computeBuildGridCardMeta, buildPassengerChips,
  formatDockMultiStatus, formatDockSingleStatus,
} from "./hudSelectors.js";
import {
  defOfItem, TABS, playerProducts, ARMOR_NAMES, TECH_ICONS,
  buildPowerTooltipHtml, buildEconomyTooltipHtml, computeEffectiveBuildTimeSec,
  computeTooltipPosition, buildItemTooltipHtml, buildControlGroupTooltipHtml,
  buildDoctrineTooltipHtml, buildSurgeTooltipHtml, buildSuperweaponTooltipHtml,
  buildCmdPowerTooltipHtml, buildHeroSkillTooltipHtml,
} from "./hudTooltips.js";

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

    if (this.el.powerWrap) {
      // PR #45 顶栏电力条悬停实时军工电网遥测卡片（发电/耗电/产速/炮塔在线状态一目了然）
      this.el.powerWrap.removeAttribute?.('title');
      const showPower = e => {
        if (this.world.observing) return;
        this.el.tooltip.innerHTML = buildPowerTooltipHtml(this.world, isEn());
        this.el.tooltip.classList.remove('hidden');
        this.moveTip(e);
      };
      this.el.powerWrap.onmouseenter = showPower;
      this.el.powerWrap.onmousemove = e => this.moveTip(e);
      this.el.powerWrap.onmouseleave = () => this.el.tooltip.classList.add('hidden');
    }
    const resCluster = this.el.credits?.parentElement;
    if (resCluster) {
      // PR #45 顶栏资金区悬停实时战区经济遥测卡片（矿车/精炼厂/油井被动产出/闲置告警）
      this.el.incomeRate?.removeAttribute?.('title');
      const showEcon = e => {
        if (this.world.observing) return;
        this.el.tooltip.innerHTML = buildEconomyTooltipHtml(this.world, isEn());
        this.el.tooltip.classList.remove('hidden');
        this.moveTip(e);
      };
      resCluster.onmouseenter = showEcon;
      resCluster.onmousemove = e => this.moveTip(e);
      resCluster.onmouseleave = () => this.el.tooltip.classList.add('hidden');
    }

    if (this.el.aimBanner) {
      // PR #44 点击火控瞄准条关闭按钮 → 精准退出当前最高优先级瞄准态（绝不误取消其他待放建筑）
      this.el.aimBanner.onclick = e => {
        if (!e.target?.closest?.('.ab-cancel')) return;
        if (this.game.superTargeting) {
          this.input?._clearSuperTarget?.();
          this.game.superTargeting = false;
        } else if (this.game.powerTarget) {
          this.input?.setPowerTarget?.(null);
        } else if (this.input?.attackMove || this.input?.patrolMode || this.input?.reverseMode || this.input?.forceFireMode) {
          this.input.attackMove = false;
          this.input.patrolMode = false;
          this.input.reverseMode = false;
          this.input.forceFireMode = false;
        } else if (this.world.sides?.[this.world.localSide]?.placing) {
          this.world.issueCommand(this.world.localSide, { type: 'cancelPlace' });
        }
        this.input?.updateCursorState?.();
        this.sound?.play?.({ type: 'click' });
        this._aimSig = '';
        this.updateAimBanner();
      };
    }

    if (this.el.prodStrip) {
      // PR #42 侧栏全局在产产线胶囊交互：左键切页并选中/定位产线（Shift+左键加排 +1；就绪建筑自动拉回基地或快建），右键直接取消一个
      this.el.prodStrip.onclick = e => {
        const holdEl = e.target?.closest?.('.ps-hold-btn[data-hold-id]');
        if (holdEl) {
          if (this.world.observing || this.world.replaying || this.world.winner) return;
          e.stopPropagation();
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'toggleHoldProd', id: Number(holdEl.dataset.holdId) });
          this._prodStripSig = '';
          this._selSingleHtml = '';
          this.updateProdStrip();
          this.updateSelInfo();
          return;
        }
        const btn = e.target?.closest?.('.ps-pill[data-id]');
        if (!btn || this.world.observing || this.world.replaying || this.world.winner) return;
        const id = Number(btn.dataset.id);
        const tab = btn.dataset.tab;
        const item = btn.dataset.item;
        const ready = btn.dataset.ready === '1';
        this.game.userPlay = true;
        if (e.shiftKey && item && !ready) {
          this.world.issueCommand(this.world.localSide, { type: 'produce', item, n: 1 });
          this.sound?.play?.({ type: 'click' });
        } else if (ready) {
          if (tab) this.setTab(tab);
          const bld = this.world.entities.get(id);
          if (bld && !bld.dead) {
            this.camera.x = bld.x;
            this.camera.y = bld.y;
            this.game.userCam = true;
          }
          this.sound?.play?.({ type: 'select', heavy: true });
        } else {
          if (tab) this.setTab(tab);
          const bld = this.world.entities.get(id);
          if (bld && !bld.dead) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const isDbl = this._lastProdClickId === id && (now - (this._lastProdClickT || 0)) < 380;
            this._lastProdClickId = id;
            this._lastProdClickT = now;
            this.game.selection = new Set([bld.id]);
            if (isDbl && this.camera) {
              this.camera.x = bld.x;
              this.camera.y = bld.y;
              this.game.userCam = true;
              this.game.minimap?.pingFocus?.(bld.x, bld.y, '#66f2ff');
            }
            this.updateSelInfo();
            this.updateDock();
          }
          this.sound?.play?.({ type: 'select' });
        }
        this._prodStripSig = '';
        this.updateProdStrip();
      };
      this.el.prodStrip.oncontextmenu = e => {
        const btn = e.target?.closest?.('.ps-pill[data-item]');
        if (!btn || this.world.observing || this.world.replaying || this.world.winner) return;
        e.preventDefault();
        this.game.userPlay = true;
        const buildingId = btn.dataset.id ? Number(btn.dataset.id) : null;
        this.world.issueCommand(this.world.localSide, { type: 'cancelProduce', item: btn.dataset.item, n: e.shiftKey ? 5 : 1, buildingId });
        this.sound?.play?.({ type: 'click' });
        this._prodStripSig = '';
        this.updateProdStrip();
      };
      // V173 悬停侧栏产线监视胶囊：同步点亮对应生产建筑的 3D 金色定位环
      this.el.prodStrip.onmouseover = e => {
        const btn = e.target?.closest?.('.ps-pill[data-id]');
        if (!btn) return;
        const id = Number(btn.dataset.id);
        if (Number.isFinite(id)) this.game.hoverHudIds = new Set([id]);
      };
      this.el.prodStrip.onmouseleave = () => {
        if (this.game.hoverHudIds?.size) this.game.hoverHudIds = new Set();
      };
    }

    if (this.el.casterBar) {
      // PR #40+V80 观战/回放播报条：点击阵营定位基地；点击视野按钮在「全图 / T1 / T2」间切换纯只读战争迷雾视角
      this.el.casterBar.onclick = e => {
        const visBtn = e.target?.closest?.('.cb-vis-btn');
        if (visBtn) {
          const data = collectCasterSummary(this.world, isEn());
          if (!data) return;
          const order = [null, data.left.leadSide, data.right.leadSide];
          const curIdx = order.indexOf(this.world.observerVision || null);
          this.world.observerVision = order[(curIdx + 1) % order.length];
          this._casterSig = '';
          this.sound?.play?.({ type: 'click' });
          this.updateCasterBar();
          return;
        }
        const btn = e.target?.closest?.('.cb-team[data-side]');
        if (!btn) return;
        const side = btn.dataset.side;
        const blds = this.world.buildingsOf(side);
        const target = blds.find(b => b.type === 'yard') || blds[0] || this.world.unitsOf(side)[0];
        if (target) {
          this.camera.x = target.x;
          this.camera.y = target.y;
          this.game.userCam = true;
          this.sound?.play?.({ type: 'select' });
        }
      };
    }

    if (this.el.battleTicker) {
      // PR #39 点击实时战地简报条 → 镜头瞬移至事件坐标
      this.el.battleTicker.onclick = e => {
        const btn = e.target?.closest?.('.bt-row.jump[data-x]');
        if (!btn) return;
        this.camera.x = Number(btn.dataset.x);
        this.camera.y = Number(btn.dataset.y);
        this.game.userCam = true;
        this.sound?.play?.({ type: 'select' });
      };
      // V178 悬停战报条时无需切走视角即可在小地图先看坐标定位靶
      this.el.battleTicker.onmouseover = e => {
        const btn = e.target?.closest?.('.bt-row.jump[data-x]');
        if (!btn) return;
        const x = Number(btn.dataset.x), y = Number(btn.dataset.y);
        if (Number.isFinite(x) && Number.isFinite(y)) this.game.hoverCoordBeacon = { x, y, color: '#ffd85e' };
      };
      this.el.battleTicker.onmouseleave = () => { this.game.hoverCoordBeacon = null; };
    }

    if (this.el.swTimers) {
      // PR #38+V153 点击超级武器倒计时条：己方就绪直接开火选点；充能中/友军/观战/已侦察敌方超武基地可一键定位镜头（严守迷雾）
      this.el.swTimers.onclick = e => {
        const btn = e.target?.closest?.('.sw-row.clickable');
        if (!btn || this.world.winner) return;
        const side = btn.dataset.swSide || this.world.localSide;
        const nav = resolveSuperTimerTarget(this.world, side);
        if (!nav) return;
        if (nav.action === 'aim') {
          if (this.world.observing || this.world.replaying) return;
          this.game.userPlay = true;
          this.superCb?.();
        } else if (nav.action === 'focus') {
          this.camera.x = nav.x;
          this.camera.y = nav.y;
          this.game.userCam = true;
          const hostile = !this.world.observing && this.world.hostile(this.world.localSide, side);
          this.game.minimap?.pingFocus?.(nav.x, nav.y, hostile ? '#ff6454' : '#66f2ff');
          this.sound?.play?.({ type: 'select' });
        }
      };
      // V178 悬停超武倒计时条在小地图高亮其指挥基地（严守迷雾）
      this.el.swTimers.onmouseover = e => {
        const btn = e.target?.closest?.('.sw-row.clickable');
        if (!btn || this.world.winner) return;
        const side = btn.dataset.swSide || this.world.localSide;
        const nav = resolveSuperTimerTarget(this.world, side);
        if (nav?.action === 'focus') {
          const hostile = !this.world.observing && this.world.hostile(this.world.localSide, side);
          this.game.hoverCoordBeacon = { x: nav.x, y: nav.y, color: hostile ? '#ff5a4e' : '#58ecff' };
        }
      };
      this.el.swTimers.onmouseleave = () => { this.game.hoverCoordBeacon = null; };
    }

    if (this.el.alertStrip) {
      // PR #36 右上角可交互战场态势警报胶囊点击响应
      this.el.alertStrip.onclick = e => {
        const actEl = e.target?.closest?.('[data-al-act]');
        if (actEl) {
          e.stopPropagation();
          if (this.world.observing || this.world.winner || this.world.replaying) return;
          const act = actEl.dataset.alAct;
          this.game.userPlay = true;
          if (act === 'shedPower') {
            this.world.issueCommand(this.world.localSide, { type: 'shedPower' });
          } else if (act === 'escortHarv') {
            const hId = Number(actEl.dataset.hid);
            if (Number.isFinite(hId)) {
              this.world.issueCommand(this.world.localSide, { type: 'callEscort', targetId: hId, maxEscorts: 2 });
              this.sound?.play?.({ type: 'select', heavy: true });
            }
          } else if (act === 'resumeHold') {
            const heldIds = this.world.buildingsOf(this.world.localSide)
              .filter(b => !b.dead && b.prodPaused && !b.poweredOff && (b.queue?.length || 0) > 0)
              .map(b => b.id);
            if (heldIds.length) {
              this.world.issueCommand(this.world.localSide, { type: 'toggleHoldProd', ids: heldIds });
              this.sound?.play?.({ type: 'click' });
            }
          } else if (act === 'resumeMine') {
            const idleIds = this.world.unitsOf(this.world.localSide)
              .filter(u => u.type === 'harvester' && !u.dead
                && (!u.order || u.order.type === 'idle')
                && (!u.harvest || u.harvest.state === 'idle'))
              .map(u => u.id);
            if (idleIds.length) {
              this.world.issueCommand(this.world.localSide, { type: 'harvest', ids: idleIds });
              this.sound?.play?.({ type: 'select', heavy: true });
            }
          } else if (act === 'armSuper') {
            if ((this.world.superCd?.[this.world.localSide] ?? 0) <= 0) {
              this.superCb?.();
            }
          } else if (act === 'triggerSurge') {
            this.world.issueCommand(this.world.localSide, { type: 'surge' });
            this.sound?.play?.({ type: 'select', heavy: true });
          } else if (act === 'castProtocol') {
            this.world.issueCommand(this.world.localSide, { type: 'doctrineProtocol' });
            this.sound?.play?.({ type: 'select', heavy: true });
          } else if (act === 'evadeStrike') {
            const sx = Number(actEl.dataset.sx), sy = Number(actEl.dataset.sy), sr = Number(actEl.dataset.sr) || 5.0;
            if (Number.isFinite(sx) && Number.isFinite(sy)) {
              const me = this.world.localSide;
              const atRisk = this.world.unitsOf(me).filter(u => !u.dead && Math.hypot(u.x - sx, u.y - sy) <= sr + 1.2);
              const safeDist = sr + 3.4;
              for (const u of atRisk) {
                const dx = u.x - sx, dy = u.y - sy;
                const d = Math.hypot(dx, dy);
                const ang = d > 0.05 ? Math.atan2(dy, dx) : ((u.id % 8) * Math.PI * 0.25);
                const tx = Math.max(1.5, Math.min(this.world.w - 1.5, sx + Math.cos(ang) * safeDist));
                const ty = Math.max(1.5, Math.min(this.world.h - 1.5, sy + Math.sin(ang) * safeDist));
                this.world.issueCommand(me, { type: 'move', ids: [u.id], x: tx, y: ty });
              }
              if (atRisk.length) {
                this.game.selection = new Set(atRisk.map(u => u.id));
              }
              this.camera.x = sx;
              this.camera.y = sy;
              this.game.userCam = true;
              this.game.minimap?.pingFocus?.(sx, sy, '#ff453a');
              this.sound?.play?.({ type: 'select', heavy: true });
              this.updateDock();
            }
          }
          this._alertSig = '';
          this._prodStripSig = '';
          this._selSingleHtml = '';
          this._selIdleSig = '';
          this.updateAlertStrip();
          this.updateProdStrip();
          this.updateSelInfo();
          return;
        }
        const btn = e.target?.closest?.('.t-alert[data-kind]');
        if (!btn || this.world.observing || this.world.winner || this.world.replaying) return;
        const kind = btn.dataset.kind;
        this.game.userPlay = true;
        if (kind === 'airThreat' || kind === 'supplyCrate' || kind === 'incomingStrike') {
          this.camera.x = Number(btn.dataset.x);
          this.camera.y = Number(btn.dataset.y);
          this.game.userCam = true;
          this.game.minimap?.pingFocus?.(Number(btn.dataset.x), Number(btn.dataset.y), kind === 'supplyCrate' ? '#ffd85e' : '#ff5a48');
          this.sound?.play?.({ type: 'select', heavy: true });
        } else if (kind === 'harvDanger') {
          const id = Number(btn.dataset.id);
          const u = this.world.entities.get(id);
          if (u && !u.dead) {
            this.game.selection = new Set([u.id]);
            this.camera.x = u.x;
            this.camera.y = u.y;
            this.game.userCam = true;
            this.game.minimap?.pingFocus?.(u.x, u.y, '#ff5a48');
            this.sound?.play?.({ type: 'select', heavy: true });
            this.updateSelInfo();
            this.updateDock();
          }
        } else if (kind === 'superReady') {
          if ((this.world.superCd?.[this.world.localSide] ?? 0) <= 0) {
            this.superCb?.();
          }
        } else if (kind === 'surgeReady') {
          this.world.issueCommand(this.world.localSide, { type: 'surge' });
          this.sound?.play?.({ type: 'select', heavy: true });
        } else if (kind === 'protocolReady') {
          this.world.issueCommand(this.world.localSide, { type: 'doctrineProtocol' });
          this.sound?.play?.({ type: 'select', heavy: true });
        } else if (kind === 'lowPower') {
          this.setTab('buildings');
          const pBtn = this.buttons.get('power') || this.buttons.get('npower');
          pBtn?.focus?.();
          this.sound?.play?.({ type: 'click' });
        } else if (kind === 'idleHarv') {
          const id = Number(btn.dataset.id);
          const u = this.world.entities.get(id);
          if (u && !u.dead) {
            this.game.selection = new Set([u.id]);
            this.camera.x = u.x;
            this.camera.y = u.y;
            this.game.userCam = true;
            this.sound?.play?.({ type: 'select', heavy: true });
            this.updateSelInfo();
            this.updateDock();
          }
        } else if (kind === 'readyBuild') {
          if (!this.world.issueCommand(this.world.localSide, { type: 'placeNearBase' })) {
            const yard = this.world.buildingsOf(this.world.localSide)[0];
            if (yard) { this.camera.x = yard.x; this.camera.y = yard.y; this.game.userCam = true; }
          }
          this.sound?.play?.({ type: 'click' });
        } else if (kind === 'prodOnHold') {
          const tab = btn.dataset.tab;
          if (tab) this.setTab(tab);
          const heldBlds = this.world.buildingsOf(this.world.localSide)
            .filter(b => !b.dead && b.prodPaused && !b.poweredOff && (b.queue?.length || 0) > 0);
          const first = this.world.entities.get(Number(btn.dataset.id)) || heldBlds[0];
          if (heldBlds.length) {
            this.game.selection = new Set(heldBlds.map(b => b.id));
            if (first && !first.dead) {
              this.camera.x = first.x;
              this.camera.y = first.y;
              this.game.userCam = true;
              this.game.minimap?.pingFocus?.(first.x, first.y, '#ffd166');
            }
            this.updateSelInfo();
            this.updateDock();
          }
          this.sound?.play?.({ type: 'select' });
        } else if (kind === 'idleProd') {
          const tab = btn.dataset.tab;
          if (tab) this.setTab(tab);
          const b = this.world.entities.get(Number(btn.dataset.id));
          if (b && !b.dead) {
            this.game.selection = new Set([b.id]);
            this.updateSelInfo();
            this.updateDock();
          }
          this.sound?.play?.({ type: 'select' });
        }
        this._alertSig = '';
        this.updateAlertStrip();
      };
      this.el.alertStrip.oncontextmenu = e => {
        const btn = e.target?.closest?.('.t-alert[data-kind="lowPower"]');
        if (!btn || this.world.observing || this.world.winner || this.world.replaying) return;
        e.preventDefault();
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'shedPower' });
        this._alertSig = '';
        this._selIdleSig = '';
        this.updateAlertStrip();
        this.updateSelInfo();
      };
      // V178 悬停右上角带坐标态势警报（敌空袭旗舰 / 闲置矿车 / 暂挂产线）同步在小地图亮靶
      this.el.alertStrip.onmouseover = e => {
        const btn = e.target?.closest?.('.t-alert[data-x]');
        if (!btn) return;
        const x = Number(btn.dataset.x), y = Number(btn.dataset.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const color = btn.classList.contains('danger') ? '#ff5642' : btn.classList.contains('warn') ? '#ffd166' : '#58ecff';
        this.game.hoverCoordBeacon = { x, y, color };
      };
      this.el.alertStrip.onmouseleave = () => { this.game.hoverCoordBeacon = null; };
    }

    if (this.el.selinfo) {
      // PR #33 多选兵种胶囊点击交互 + PR #35 循环造兵 + V116 未选中时宏观快选芯片点击
      this.el.selinfo.onclick = e => {
        const macroBtn = e.target?.closest?.('.sel-macro-chip[data-macro]');
        if (macroBtn) {
          if (this.world.observing || this.world.replaying || this.world.winner) return;
          const kind = macroBtn.dataset.macro;
          const me = this.world.localSide;
          if (kind === 'repairAll') {
            this.game.userPlay = true;
            this.world.issueCommand(me, { type: 'repairAll' });
            this._selIdleSig = '';
            this.updateSelInfo();
            return;
          }
          if (kind === 'onhold' && e.shiftKey) {
            const heldIds = this.world.buildingsOf(me).filter(b => b.prodPaused && !b.poweredOff).map(b => b.id);
            if (heldIds.length) {
              this.game.userPlay = true;
              this.world.issueCommand(me, { type: 'toggleHoldProd', ids: heldIds });
              this._selIdleSig = '';
              this._prodStripSig = '';
              this.updateSelInfo();
              this.updateProdStrip();
            }
            return;
          }
          const SIEGE_SPEC = new Set(['mlrs', 'longsword', 'sniper', 'mirage', 'engineer']);
          let picked = [];
          if (kind === 'harv') picked = this.world.unitsOf(me).filter(u => u.type === 'harvester');
          else if (kind === 'army') picked = this.world.unitsOf(me).filter(u => u.weapon);
          else if (kind === 'air') picked = this.world.unitsOf(me).filter(u => u.weapon && UNITS[u.type]?.fly);
          else if (kind === 'siege') picked = this.world.unitsOf(me).filter(u => SIEGE_SPEC.has(u.type));
          else if (kind === 'prod') picked = this.world.buildingsOf(me).filter(b => BUILDINGS[b.type]?.produces?.some(it => !!UNITS[it]));
          else if (kind === 'turrets') picked = this.world.buildingsOf(me).filter(b => b.weapon);
          else if (kind === 'wounded') picked = this.world.unitsOf(me).filter(u => u.weapon && u.hp <= u.maxHp * 0.6);
          else if (kind === 'offline') picked = this.world.buildingsOf(me).filter(b => b.poweredOff);
          else if (kind === 'onhold') picked = this.world.buildingsOf(me).filter(b => b.prodPaused && !b.poweredOff);
          if (picked.length) {
            this.game.userPlay = true;
            this.game.selection = new Set(picked.map(x => x.id));
            if (e.shiftKey && this.renderer?.focusTarget) {
              this.renderer.focusTarget(picked[0].x, picked[0].y, 0.9);
              this.game.userCam = true;
            }
            this.sound?.play?.({ type: 'select', heavy: kind !== 'harv' });
            this._selIdleSig = '';
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const loopBtn = e.target?.closest?.('.sel-loop-btn[data-loop-id]');
        if (loopBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(loopBtn.dataset.loopId);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'toggleLoop', id });
          this.sound?.play?.({ type: 'click' });
          this._selSingleHtml = '';
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const pwrBtn = e.target?.closest?.('.sel-pwr-btn[data-pwr-id]');
        if (pwrBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(pwrBtn.dataset.pwrId);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'togglePower', ids: [id] });
          this._selSingleHtml = '';
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const holdProdBtn = e.target?.closest?.('.sel-loop-btn[data-hold-prod]');
        if (holdProdBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(holdProdBtn.dataset.holdProd);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'toggleHoldProd', id });
          this._selSingleHtml = '';
          this._prodStripSig = '';
          this.updateSelInfo();
          this.updateProdStrip();
          return;
        }
        const retOreBtn = e.target?.closest?.('.sel-loop-btn[data-return-id]');
        if (retOreBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(retOreBtn.dataset.returnId);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'returnOre', ids: [id] });
          this._selSingleHtml = '';
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const escortBtn = e.target?.closest?.('.sel-loop-btn[data-escort-vip]');
        if (escortBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(escortBtn.dataset.escortVip);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'callEscort', targetId: id, maxEscorts: 2 });
          this._selSingleHtml = '';
          this.updateSelInfo();
          return;
        }
        const clearRallyBtn = e.target?.closest?.('[data-clear-rally]');
        if (clearRallyBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(clearRallyBtn.dataset.clearRally);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'clearRally', id });
          this.sound?.play?.({ type: 'click' });
          this._selSingleHtml = '';
          this.updateSelInfo();
          return;
        }
        const cancelChip = e.target?.closest?.('.sel-q-chip[data-cancel-item]');
        if (cancelChip) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const item = cancelChip.dataset.cancelItem;
          const buildingId = cancelChip.dataset.cancelBld ? Number(cancelChip.dataset.cancelBld) : null;
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'cancelProduce', item, n: e.shiftKey ? 5 : 1, buildingId });
          this.sound?.play?.({ type: 'click' });
          this._selSingleHtml = '';
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const unloadOneChip = e.target?.closest?.('.sel-pax-chip[data-unload-entity]');
        if (unloadOneChip) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(unloadOneChip.dataset.unloadEntity);
          const index = Number(unloadOneChip.dataset.unloadIdx);
          if (Number.isFinite(id) && Number.isFinite(index)) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'unloadOne', id, index });
            this.sound?.play?.({ type: 'click' });
            this._selSingleHtml = '';
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const deployBtn = e.target?.closest?.('.sel-loop-btn[data-deploy-id]');
        if (deployBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const id = Number(deployBtn.dataset.deployId);
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'deploy', ids: [id] });
          this.sound?.play?.({ type: 'click' });
          this._selSingleHtml = '';
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const bulkBtn = e.target?.closest?.('.sel-loop-btn[data-bulk-act]');
        if (bulkBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const act = bulkBtn.dataset.bulkAct;
          const ids = (bulkBtn.dataset.bulkIds || '').split(',').map(Number).filter(Number.isFinite);
          if (ids.length) {
            this.game.userPlay = true;
            const me = this.world.localSide;
            if (act === 'hold') this.world.issueCommand(me, { type: 'toggleHoldProd', ids });
            else if (act === 'loop') this.world.issueCommand(me, { type: 'toggleLoop', ids });
            else if (act === 'power') this.world.issueCommand(me, { type: 'togglePower', ids });
            else if (act === 'repair') {
              for (const id of ids) this.world.issueCommand(me, { type: 'repairBuilding', id });
            }
            this.sound?.play?.({ type: 'click' });
            this._selMultiSig = '';
            this._prodStripSig = '';
            this._alertSig = '';
            this.updateSelInfo();
            this.updateProdStrip();
            this.updateAlertStrip();
            this.updateDock();
          }
          return;
        }
        const holdFireBtn = e.target?.closest?.('.sel-loop-btn[data-holdfire-ids]');
        if (holdFireBtn) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const ids = holdFireBtn.dataset.holdfireIds.split(',').map(Number).filter(Number.isFinite);
          if (ids.length) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'toggleHoldFire', ids });
            this.sound?.play?.({ type: 'click' });
            this._selSingleHtml = '';
            this._selMultiSig = '';
            this.updateSelInfo();
          }
          return;
        }
        const retreatWoundBtn = e.target?.closest?.('[data-retreat-wounded]');
        if (retreatWoundBtn && this.game.selection.size) {
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const ids = collectWoundedUnitIds(this.world, this.game.selection, 0.5);
          if (ids.length) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids });
            if (this.game.selection.size > ids.length) {
              for (const id of ids) this.game.selection.delete(id);
            }
            this.sound?.play?.({ type: 'order' });
            this._selMultiSig = '';
            this.input?.updateCursorState?.();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const woundBtn = e.target?.closest?.('.sel-wounded-btn');
        if (woundBtn && this.game.selection.size) {
          const sel = [...this.game.selection].map(id => this.world.entities.get(id)).filter(Boolean);
          const next = e.shiftKey
            ? sel.filter(u => u.hp > u.maxHp * 0.5)
            : sel.filter(u => u.hp <= u.maxHp * 0.5);
          if (next.length) {
            if (this.input && !this.input._tabPool?.length) this.input._tabPool = sel.map(u => u.id);
            this.game.selection = new Set(next.map(u => u.id));
            this.sound?.play?.({ type: 'select', heavy: next.some(u => u.kind === 'unit' && !UNITS[u.type]?.inf) });
            this.input?.updateCursorState?.();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const tabRestore = e.target?.closest?.('.sel-tab-all[data-tab-restore]');
        if (tabRestore && this.input?._tabPool?.length) {
          const me = this.world.localSide;
          const live = this.input._tabPool.filter(id => {
            const u = this.world.entities.get(id);
            return u && !u.dead && u.kind === 'unit' && u.side === me;
          });
          if (live.length) {
            this.game.selection = new Set(live);
            this.input._tabTypeIdx = -1;
            this.game.hoverHudIds = null;
            this.sound?.play?.({ type: 'select', heavy: true });
            this.input?.updateCursorState?.();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const tabBtn = e.target?.closest?.('.sel-tab-btn[data-tab-type]');
        if (tabBtn && this.input?._tabPool?.length) {
          const me = this.world.localSide;
          const targetType = tabBtn.dataset.tabType;
          const st = computeTabSubgroupState(this.world, this.game.selection, this.input._tabPool, isEn());
          const live = this.input._tabPool.filter(id => {
            const u = this.world.entities.get(id);
            return u && !u.dead && u.kind === 'unit' && u.side === me && u.type === targetType;
          });
          if (live.length) {
            this.game.selection = new Set(live);
            if (st) this.input._tabTypeIdx = st.types.findIndex(t => t.type === targetType);
            this.game.hoverHudIds = null;
            this.sound?.play?.({ type: 'select', heavy: !UNITS[targetType]?.inf });
            this.input?.updateCursorState?.();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const microTile = e.target?.closest?.('.sel-micro-tile[data-uid]');
        if (microTile && this.game.selection.size) {
          const uid = Number(microTile.dataset.uid);
          const ent = this.world.entities.get(uid);
          if (!ent || ent.dead) return;
          if (e.shiftKey && this.game.selection.size > 1) {
            this.game.selection.delete(uid);
          } else {
            const now = performance.now();
            const isDbl = this._lastMicroUid === uid && (now - (this._lastMicroT || 0)) < 360;
            this._lastMicroUid = uid;
            this._lastMicroT = now;
            this.game.selection = new Set([uid]);
            if (isDbl && this.camera) {
              this.camera.x = ent.x;
              this.camera.y = ent.y;
              this.game.userCam = true;
            }
          }
          this.sound?.play?.({ type: 'select', heavy: !UNITS[ent.type]?.inf });
          this.input?.updateCursorState?.();
          this.updateSelInfo();
          this.updateDock();
          return;
        }
        const pill = e.target?.closest?.('.sel-pill[data-utype]');
        if (!pill || !this.game.selection.size) return;
        const utype = pill.dataset.utype;
        const sel = [...this.game.selection].map(id => this.world.entities.get(id)).filter(Boolean);
        if (sel.length < 2) return;
        if (this.input && !this.input._tabPool?.length) this.input._tabPool = sel.map(u => u.id);
        const next = e.shiftKey
          ? sel.filter(u => u.type !== utype)
          : sel.filter(u => u.type === utype);
        if (!next.length) return;
        this.game.selection = new Set(next.map(u => u.id));
        this.sound?.play?.({ type: 'select', heavy: next.some(u => u.kind === 'unit' && !UNITS[u.type]?.inf) });
        this.input?.updateCursorState?.();
        this.updateSelInfo();
        this.updateDock();
      };
      // V109+V159 右键编队单兵血条格秒撤修 / 右键待产队列芯片紧急插队至下一顺位（不丢进度！）
      this.el.selinfo.oncontextmenu = e => {
        const qChip = e.target?.closest?.('.sel-q-chip[data-q-idx]');
        if (qChip) {
          e.preventDefault();
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const bId = Number(qChip.dataset.cancelBld);
          const qIdx = Number(qChip.dataset.qIdx);
          if (qIdx >= 1) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'prioritizeQueue', buildingId: bId, index: qIdx });
            this._selSingleHtml = '';
            this._prodStripSig = '';
            this.updateSelInfo();
            this.updateProdStrip();
          }
          return;
        }
        const woundCtx = e.target?.closest?.('.sel-wounded-btn');
        if (woundCtx && this.game.selection.size) {
          e.preventDefault();
          if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
          const ids = collectWoundedUnitIds(this.world, this.game.selection, 0.5);
          if (ids.length) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids });
            if (this.game.selection.size > ids.length) {
              for (const id of ids) this.game.selection.delete(id);
            }
            this.sound?.play?.({ type: 'order' });
            this._selMultiSig = '';
            this.input?.updateCursorState?.();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const microTile = e.target?.closest?.('.sel-micro-tile[data-uid]');
        if (!microTile) return;
        e.preventDefault();
        if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
        const uid = Number(microTile.dataset.uid);
        const ent = this.world.entities.get(uid);
        if (!ent || ent.dead || ent.side !== this.world.localSide) return;
        this.game.userPlay = true;
        if (ent.kind === 'building') {
          if (ent.hp < ent.maxHp - 0.5) this.world.issueCommand(this.world.localSide, { type: 'repairBuilding', id: uid });
        } else {
          this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids: [uid] });
          if (this.game.selection.size > 1) this.game.selection.delete(uid);
        }
        this.game.hoverHudIds = null;
        this.sound?.play?.({ type: 'click' });
        this._selMultiSig = '';
        this.input?.updateCursorState?.();
        this.updateSelInfo();
        this.updateDock();
      };
      // V154+V156 悬停微操单兵血条格 / 兵种胶囊 / Tab 子群标签，在 3D 战场同步点亮金色聚焦环（所指即所撤）
      this.el.selinfo.onmouseover = e => {
        const tile = e.target?.closest?.('.sel-micro-tile[data-uid]');
        const pill = !tile ? e.target?.closest?.('.sel-pill[data-utype]') : null;
        const tabBtn = (!tile && !pill) ? e.target?.closest?.('.sel-tab-btn[data-tab-type]') : null;
        const tabAll = (!tile && !pill && !tabBtn) ? e.target?.closest?.('.sel-tab-all[data-tab-restore]') : null;
        if (tile) {
          const ids = resolveHudHoverSpotlightIds(this.world, this.game.selection, this.input?.groups, { uid: tile.dataset.uid });
          this.game.hoverHudIds = ids.length ? new Set(ids) : null;
        } else if (pill) {
          const ids = resolveHudHoverSpotlightIds(this.world, this.game.selection, this.input?.groups, { utype: pill.dataset.utype });
          this.game.hoverHudIds = ids.length ? new Set(ids) : null;
        } else if (tabBtn && this.input?._tabPool?.length) {
          const ids = resolveHudHoverSpotlightIds(this.world, new Set(this.input._tabPool), this.input?.groups, { utype: tabBtn.dataset.tabType });
          this.game.hoverHudIds = ids.length ? new Set(ids) : null;
        } else if (tabAll && this.input?._tabPool?.length) {
          const me = this.world.localSide;
          const ids = this.input._tabPool.filter(id => { const u = this.world.entities.get(id); return u && !u.dead && u.side === me; });
          this.game.hoverHudIds = ids.length ? new Set(ids) : null;
        } else {
          this.game.hoverHudIds = null;
        }
      };
      this.el.selinfo.onmouseleave = () => { this.game.hoverHudIds = null; };
    }
    if (this.el.groupBar) {
      this.el.groupBar.onmouseover = e => {
        const gp = e.target?.closest?.('.grp-pill[data-group]');
        if (gp) {
          const ids = resolveHudHoverSpotlightIds(this.world, this.game.selection, this.input?.groups, { groupKey: gp.dataset.group });
          this.game.hoverHudIds = ids.length ? new Set(ids) : null;
          const html = buildControlGroupTooltipHtml(this.world, gp.dataset.group, ids, isEn());
          if (html && this.el.tooltip) {
            this.el.tooltip.innerHTML = html;
            this.el.tooltip.classList.remove('hidden');
            this.moveTip(e);
          }
        } else {
          this.game.hoverHudIds = null;
          this.hideTip();
        }
      };
      this.el.groupBar.onmousemove = e => {
        if (e.target?.closest?.('.grp-pill[data-group]') && this.el.tooltip && !this.el.tooltip.classList.contains('hidden')) {
          this.moveTip(e);
        }
      };
      this.el.groupBar.onmouseleave = () => {
        this.game.hoverHudIds = null;
        this.hideTip();
      };
    }

    if (this.el.surgeBtn) {
      this.el.surgeBtn.removeAttribute?.('title');
      this.el.surgeBtn.onclick = () => {
        if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'surge' });
      };
      this.el.surgeBtn.onmouseenter = ev => {
        if (!this.el.tooltip) return;
        this.el.tooltip.innerHTML = buildSurgeTooltipHtml(this.world, keyLabel(this.game.keybinds || DEFAULT_KEYBINDS, 'surge'), isEn());
        this.el.tooltip.classList.remove('hidden');
        this.moveTip(ev);
      };
      this.el.surgeBtn.onmousemove = ev => this.moveTip(ev);
      this.el.surgeBtn.onmouseleave = () => this.hideTip();
    }
    if (this.el.doctrineBtn) {
      this.el.doctrineBtn.removeAttribute?.('title');
      this.el.doctrineBtn.onclick = () => {
        if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'doctrineProtocol' });
      };
      this.el.doctrineBtn.onmouseenter = ev => {
        if (!this.el.tooltip) return;
        const html = buildDoctrineTooltipHtml(this.world, this.world.localSide, isEn());
        if (!html) return;
        this.el.tooltip.innerHTML = html;
        this.el.tooltip.classList.remove('hidden');
        this.moveTip(ev);
      };
      this.el.doctrineBtn.onmousemove = ev => this.moveTip(ev);
      this.el.doctrineBtn.onmouseleave = () => this.hideTip();
    }
    if (this.el.nextWaveBtn) {
      this.el.nextWaveBtn.onclick = () => {
        if (this.game.paused || this.world.winner || this.world.observing || this.world.replaying) return;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'nextWave' });
      };
    }

    // 超级武器按钮（旧缓存页面可能没有该元素：缺失时跳过，不影响其他功能）
    if (this.el.superBtn) {
      this.el.superBtn.removeAttribute?.('title');
      this.el.superBtn.onclick = () => {
        if ((this.world.superCd[this.world.localSide] ?? 0) > 0) return;
        this.game.userPlay = true;
        this.superCb?.();
      };
      this.el.superBtn.onmouseenter = ev => {
        if (!this.el.tooltip) return;
        this.el.tooltip.innerHTML = buildSuperweaponTooltipHtml(this.world, keyLabel(this.game.keybinds || DEFAULT_KEYBINDS, 'superweapon'), isEn());
        this.el.tooltip.classList.remove('hidden');
        this.moveTip(ev);
      };
      this.el.superBtn.onmousemove = ev => this.moveTip(ev);
      this.el.superBtn.onmouseleave = () => this.hideTip();
    }

    document.querySelectorAll('.tab').forEach(btn => {
      btn.onclick = () => this.setTab(btn.dataset.tab);
    });
    // P1-6 再来一局保留全部选单配置：直接用上次选择 startGame，不刷新页面
    document.getElementById('restartBtn').onclick = () => {
      this.overlayShown = false;
      this.debriefMetric = 'army';
      this.el.overlay.classList.add('hidden');
      window.__restartGame?.();
    };
    // V90: 战后多维度曲线图交互切换（军力 / 经济 / 击毁）
    if (this.el.statsGrid) {
      this.el.statsGrid.onclick = e => {
        const tab = e.target?.closest?.('.dc-tab[data-metric]');
        if (!tab || !this.world) return;
        const m = tab.dataset.metric;
        if (!m || m === this.debriefMetric) return;
        this.debriefMetric = m;
        this.sound?.play?.({ type: 'click' });
        this.el.statsGrid.innerHTML = resultTable(this.world, this.debriefMetric);
      };
    }

    // 设置面板
    const gear = document.getElementById('gearBtn');
    gear.onclick = () => this.el.settings.classList.toggle('hidden');
    const sfx = document.getElementById('sfxVol');
    const mus = document.getElementById('musVol');
    const mute = document.getElementById('muteChk');
    sfx.value = Math.round(sound.settings.sfx * 100);
    mus.value = Math.round(sound.settings.music * 100);
    mute.checked = sound.settings.muted;
    sfx.oninput = () => { sound.unlock?.(); sound.setSetting('sfx', sfx.value / 100); sound.play({ type: 'select' }); }; // 拖动即试听
    mus.oninput = () => { sound.unlock?.(); sound.setSetting('music', mus.value / 100); };
    mute.onchange = () => { sound.unlock?.(); sound.setSetting('muted', mute.checked); };

    // M6/PR16 画质、操作手感、语音播报与局内存档设置
    const userPref = loadUserSettings();
    const voiceChk = document.getElementById('voiceChk');
    if (voiceChk) {
      voiceChk.checked = userPref.voice !== false;
      sound.voiceEnabled = voiceChk.checked;
      voiceChk.onchange = () => {
        sound.voiceEnabled = !!voiceChk.checked;
        sound.applyVolumes?.();
        saveUserSettings({ voice: sound.voiceEnabled });
        if (sound.voiceEnabled) { sound.unlock?.(); sound.playVoice?.('building_ready', { urgent: true }); }
      };
    }
    const setLangBtn = document.getElementById('setLangBtn');
    if (setLangBtn) {
      setLangBtn.onclick = () => game.onToggleLang?.(true);
    }
    const edgeScrollChk = document.getElementById('edgeScrollChk');
    if (edgeScrollChk) {
      edgeScrollChk.checked = userPref.edgeScroll !== false;
      game.edgeScroll = edgeScrollChk.checked;
      edgeScrollChk.onchange = () => {
        game.edgeScroll = !!edgeScrollChk.checked;
        saveUserSettings({ edgeScroll: game.edgeScroll });
      };
    }
    const camSpeedRng = document.getElementById('camSpeedRng');
    if (camSpeedRng) {
      camSpeedRng.value = String(Math.round((userPref.camSpeed ?? 1.0) * 100));
      game.camSpeed = Number(camSpeedRng.value) / 100;
      camSpeedRng.oninput = () => {
        game.camSpeed = Number(camSpeedRng.value) / 100;
        saveUserSettings({ camSpeed: game.camSpeed });
      };
    }
    const saveGameBtn = document.getElementById('saveGameBtn');
    const loadGameBtn = document.getElementById('loadGameBtn');
    if (saveGameBtn) {
      saveGameBtn.onclick = () => {
        game.onQuickSave?.();
        this.el.settings.classList.add('hidden');
      };
    }
    if (loadGameBtn) {
      loadGameBtn.onclick = () => {
        if (!game.onQuickLoad?.()) {
          world.messages.push({ side: world.localSide, text: '暂无可读取的本地战局存档', ttl: 90 });
          sound.play({ type: 'error' });
        }
        this.el.settings.classList.add('hidden');
      };
    }
    const reopenOnboardBtn = document.getElementById('reopenOnboardBtn');
    if (reopenOnboardBtn) {
      reopenOnboardBtn.onclick = () => {
        game.onReopenOnboarding?.();
        this.el.settings.classList.add('hidden');
      };
    }
    const keybindsBtn = document.getElementById('keybindsBtn');
    if (keybindsBtn) {
      keybindsBtn.onclick = () => {
        this.el.settings.classList.add('hidden');
        game.onOpenKeybinds?.();
      };
    }
    const activeTier = renderer?.qualityTier ?? resolveQualityTier();
    const qBtns = [...document.querySelectorAll('.q-btn[data-quality]')];
    const syncQualityUi = tier => {
      const preset = getQualityPreset(tier);
      for (const b of qBtns) {
        const on = b.dataset.quality === preset.id;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      if (this.el.qualityDesc) this.el.qualityDesc.textContent = isEn() ? (preset.descEn || preset.desc) : preset.desc;
    };
    this._syncQualityUi = syncQualityUi;
    syncQualityUi(activeTier);
    for (const b of qBtns) {
      b.onclick = () => {
        const tier = b.dataset.quality;
        saveUserSettings({ quality: tier });
        renderer?.setQuality?.(tier);
        syncQualityUi(tier);
        sound.play({ type: 'select' });
      };
    }
    this.showFps = !!userPref.showFps;
    if (this.el.fpsChk) {
      this.el.fpsChk.checked = this.showFps;
      this.el.fpsChk.onchange = () => {
        this.showFps = !!this.el.fpsChk.checked;
        saveUserSettings({ showFps: this.showFps });
        this.el.fpsBadge?.classList.toggle('hidden', !this.showFps);
      };
    }
    this.el.fpsBadge?.classList.toggle('hidden', !this.showFps);

    // V82 无障碍高对比 / 色弱友好战术配色（Okabe-Ito 蓝橙色板，纯表现层即时刷新）
    const colorblindChk = document.getElementById('colorblindChk');
    const initCb = !!userPref.colorblind;
    if (renderer?.setColorblindMode) renderer.setColorblindMode(initCb);
    else applyColorblindPalette(initCb);
    if (colorblindChk) {
      colorblindChk.checked = initCb;
      colorblindChk.onchange = () => {
        const on = !!colorblindChk.checked;
        saveUserSettings({ colorblind: on });
        if (renderer?.setColorblindMode) renderer.setColorblindMode(on);
        else applyColorblindPalette(on);
        this.updateSelInfo();
        sound.play({ type: 'select' });
      };
    }

    // 实时天时光线与战场天气切换（默认随地图生态自动匹配，亦可手动切换）
    const todBtns = [...document.querySelectorAll('.q-btn[data-tod]')];
    const weatherBtns = [...document.querySelectorAll('.q-btn[data-weather]')];
    const syncEnvBtns = () => {
      const curTod = renderer?.scenic?.tod || 'day';
      const curW = renderer?.scenic?.weather || 'clear';
      for (const b of todBtns) {
        const on = b.dataset.tod === curTod;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      for (const b of weatherBtns) {
        const on = b.dataset.weather === curW;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
    };
    syncEnvBtns();
    for (const b of todBtns) {
      b.onclick = () => {
        sound.unlock?.();
        renderer?.setTimeOfDay?.(b.dataset.tod);
        syncEnvBtns();
        sound.play({ type: 'select' });
      };
    }
    for (const b of weatherBtns) {
      b.onclick = () => {
        sound.unlock?.();
        const wasRain = renderer?.scenic?.weather === 'rain';
        renderer?.setWeather?.(b.dataset.weather);
        if (b.dataset.weather === 'rain' && !wasRain) renderer?.scenic?.triggerLightning?.();
        syncEnvBtns();
        sound.play({ type: 'select' });
      };
    }

    // 难度徽章
    const diff = DIFFS[game.diff] || DIFFS.normal;
    this.el.diffBadge.textContent = `AI · ${diff.name}`;
    this.el.diffBadge.classList.add('show');

    this.setTab('buildings');
    this.el.overlay.classList.add('hidden');
    this.el.msg.textContent = '';
    this.el.settings.classList.add('hidden');
    this.el.tooltip.classList.add('hidden');
    const hud = document.getElementById('riftHUD');
    hud.hidden = !world.rift;
    document.getElementById('riftHelp').hidden = !world.rift;
    const pause = document.getElementById('pauseBtn');
    pause.onclick = () => input.onKey({ key: 'p', _action: 'pause' }, true);
    this.el.pause = pause;
    document.getElementById('homeBtn').onclick = () => input.onKey({ key: 'h', _action: 'home' }, true);
    this.actions = {};
    for (const button of hud.querySelectorAll('button')) {
      const action = button.dataset.action;
      if (!action) continue;
      this.actions[action] = button;
      button.onclick = () => input.riftAction(action);
    }
    for (const el of hud.querySelectorAll('[id]')) this.el[el.id] = el;
    this.el.killFeed?.classList.add('hidden');
    this.lastModuleOfferKey = '';
    this.lastModuleBadgesKey = '';
    this.shownCredits = Math.floor(world.credits[world.localSide]);
    this.minedHist = [{ tick: world.tickCount, mined: world.stats[world.localSide]?.mined || 0 }];
    this.dockBtns = {};
    try { this.proHud = localStorage.getItem('mra-hud-pro') === '1'; } catch { this.proHud = false; }
    if (this.el.cmdDock) {
      this.el.cmdDock.hidden = !!world.rift || !!world.observing;
      this.el.cmdDock.classList.toggle('pro-open', this.proHud);
      if (this.el.dockProToggle) {
        this.el.dockProToggle.setAttribute('aria-expanded', String(this.proHud));
        this.el.dockProToggle.onclick = () => {
          this.proHud = !this.proHud;
          try { localStorage.setItem('mra-hud-pro', this.proHud ? '1' : '0'); } catch { /* 忽略无痕模式 */ }
          this.el.cmdDock.classList.toggle('pro-open', this.proHud);
          this.el.dockProToggle.setAttribute('aria-expanded', String(this.proHud));
          this.syncKeybindLabels();
        };
      }
      for (const btn of this.el.cmdDock.querySelectorAll('button[data-cmd]')) {
        const cmd = btn.dataset.cmd;
        this.dockBtns[cmd] = btn;
        btn.onclick = () => this.triggerDockCommand(cmd);
      }
      this.el.powerBtns.forEach((btn, idx) => {
        if (!btn) return;
        btn.onclick = () => { this.game.userPlay = true; this.input.startPowerTarget(idx); this.updateDock(); };
        const showPowerTip = ev => {
          const me = this.world.localSide;
          const raw = factionPowers(this.world.sides[me]?.faction)?.[idx];
          const html = raw ? buildCmdPowerTooltipHtml(this.world, raw, isEn()) : '';
          if (!html || !this.el.tooltip) return;
          this.el.tooltip.innerHTML = html;
          this.el.tooltip.classList.remove('hidden');
          this.moveTip(ev);
        };
        btn.onmouseenter = showPowerTip;
        btn.onmousemove = ev => this.moveTip(ev);
        btn.onmouseleave = () => this.hideTip();
      });
      if (this.el.unitSkillBtn) {
        this.el.unitSkillBtn.onclick = () => { this.input.castSelectedHeroSkill(); this.updateDock(); };
        const showHeroTip = ev => {
          this.game.hoverHeroSkill = true;
          const me = this.world.localSide;
          const units = [...this.game.selection].map(id => this.world.entities.get(id)).filter(e => e && !e.dead && e.kind === 'unit' && e.side === me && HERO_SKILLS[e.type]);
          const hero = units.find(u => !(u.skillCd > 0) && !(u.stun > 0)) || units[0];
          const html = hero ? buildHeroSkillTooltipHtml(this.world, hero, keyLabel(this.game.keybinds || DEFAULT_KEYBINDS, 'heroSkill'), isEn()) : '';
          if (!html || !this.el.tooltip) return;
          this.el.tooltip.innerHTML = html;
          this.el.tooltip.classList.remove('hidden');
          this.moveTip(ev);
        };
        this.el.unitSkillBtn.onmouseenter = showHeroTip;
        this.el.unitSkillBtn.onmousemove = ev => this.moveTip(ev);
        this.el.unitSkillBtn.onmouseleave = () => { this.game.hoverHeroSkill = false; this.hideTip(); };
      }
    }
    this.timer = 5;
    this.lastGroupKey = '';
    this.syncKeybindLabels();
    this.update();
  }

  setWorld(nextWorld) {
    this.world = nextWorld;
    this.scoreboard?.setWorld?.(nextWorld);
    this.minedHist = [];
    this._selSingleHtml = '';
    this._selMultiSig = '';
    this._alertSig = '';
    this._advSig = '';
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

  syncKeybindLabels() {
    const binds = this.game.keybinds || DEFAULT_KEYBINDS;
    const K = action => keyLabel(binds, action);
    const tabMap = { buildings: 'tabBuildings', infantry: 'tabInfantry', vehicles: 'tabVehicles', tech: 'tabTech' };
    for (const tab of document.querySelectorAll('#tabs .tab[data-tab]')) {
      const kbd = tab.querySelector('kbd');
      if (kbd && tabMap[tab.dataset.tab]) kbd.textContent = K(tabMap[tab.dataset.tab]);
    }
    const en = isEn();
    const setCmdLabel = (cmd, zh, enTxt, act) => {
      const sp = this.dockBtns?.[cmd]?.querySelector('span');
      if (sp) sp.innerHTML = `${en ? enTxt : zh}<kbd>${K(act)}</kbd>`;
    };
    setCmdLabel('attackmove', '攻移', 'ATK', 'attackmove');
    setCmdLabel('patrol', '巡逻', 'PATROL', 'patrol');
    setCmdLabel('stop', '停止', 'STOP', 'stop');
    setCmdLabel('idle', '闲兵', 'IDLE', 'idle');
    if (this.el.dockRevLabel) this.el.dockRevLabel.innerHTML = `${en ? 'REV' : '倒车'}<kbd>U</kbd>`;
    if (this.el.dockSmokeLabel) this.el.dockSmokeLabel.innerHTML = `${en ? 'SMOKE' : '烟幕'}<kbd>Z</kbd>`;
    if (this.el.dockScatterLabel) this.el.dockScatterLabel.innerHTML = `${en ? 'SCAT' : '散兵'}<kbd>${K('sell')}</kbd>`;
    if (this.el.dockForceFireLabel) this.el.dockForceFireLabel.innerHTML = `${en ? 'BOMB' : '炮击'}<kbd>Alt+G</kbd>`;
    if (this.el.dockRetreatLabel) this.el.dockRetreatLabel.innerHTML = `${en ? 'REPAIR' : '伤撤'}<kbd>Alt+R</kbd>`;
    if (this.el.slowMoBanner) {
      this.el.slowMoBanner.textContent = en
        ? '⏱ 0.25× TACTICAL SLOW-MO (PRESS ` TO EXIT)'
        : '⏱ 0.25× 战术子弹时间（按 ` 退出）';
    }
    if (this.el.dockProLabel) this.el.dockProLabel.textContent = en ? (this.proHud ? 'MICRO ◂' : 'MICRO ▸') : (this.proHud ? '微操 ◂' : '微操 ▸');
    const pwMap = en
      ? { pwAttack: 'ATTACK', pwRally: 'RALLY', pwDefend: 'DEFEND', pwDanger: 'DANGER' }
      : { pwAttack: '进攻集火', pwRally: '集结合流', pwDefend: '紧急协防', pwDanger: '敌情警告' };
    for (const [id, txt] of Object.entries(pwMap)) {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    }
    const heroKbd = this.el.unitSkillBtn?.querySelector('kbd');
    if (heroKbd) heroKbd.textContent = K('heroSkill');
    const surgeKbd = this.el.surgeBtn?.querySelector('kbd');
    if (surgeKbd) surgeKbd.textContent = K('surge');
    // V199: 同步顶栏与指挥坞按钮原生 title 悬停提示，确保切换经典预设或自定义键位后无硬编码旧键
    const homeBtn = document.getElementById('homeBtn');
    if (homeBtn) homeBtn.title = en ? `Center on Base (${K('home')})` : `定位到主基地 (${K('home')})`;
    const pauseBtn = document.getElementById('pauseBtn');
    if (pauseBtn) pauseBtn.title = en ? `Pause / Resume (${K('pause')})` : `暂停 / 继续 (${K('pause')})`;
    const dockTitles = {
      attackmove: en ? `Attack-Move (${K('attackmove')})` : `攻击移动 (${K('attackmove')})`,
      patrol: en ? `Patrol / Repair Building (${K('patrol')})` : `巡逻 / 建筑维修 (${K('patrol')})`,
      hold: en ? `Hold / Guard Stance (${K('hold')})` : `固守 / 警戒 (${K('hold')})`,
      stop: en ? `Stop & Clear Queue (${K('stop')})` : `停止当前指令 (${K('stop')})`,
      idle: en ? `Cycle Idle Combat Unit (${K('idle')})` : `定位空闲战斗单位 (${K('idle')})`,
      scatter: en ? `Smart Scatter (${K('sell')})` : `智能散兵规避 (${K('sell')})`,
    };
    for (const [cmd, tip] of Object.entries(dockTitles)) {
      if (this.dockBtns?.[cmd]) this.dockBtns[cmd].title = tip;
    }
    this._swSig = '';
    this._prodStripSig = '';
    this._bossSig = '';
  }

  triggerDockCommand(cmd) {
    if (this.world.observing || this.world.winner) return;
    if (['attackmove', 'patrol', 'hold', 'stop', 'idle'].includes(cmd)) {
      this.input.onKey({ key: '', _action: cmd }, true);
      this.updateDock();
      return;
    }
    if (cmd === 'reverse') {
      if (this.world.rift) {
        this.input?.riftAction?.('rally');
      } else {
        const hasArmor = this.input.selectedUnits().some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
        if (hasArmor) {
          const next = !this.input.reverseMode;
          this.input.clearAimModes?.();
          this.input.reverseMode = next;
          this.input.updateCursorState?.();
        }
      }
      this.updateDock();
      return;
    }
    if (cmd === 'smoke') {
      if (this.world.rift) {
        this.input?.riftAction?.('blink');
      } else {
        const ids = this.input.selectedUnits().map(u => u.id);
        if (ids.length) this.world.issueCommand(this.world.localSide, { type: 'smoke', ids });
      }
      this.updateDock();
      return;
    }
    if (cmd === 'scatter') {
      const ids = this.input.selectedUnits().map(u => u.id);
      if (ids.length) this.world.issueCommand(this.world.localSide, { type: 'scatter', ids });
      this.updateDock();
      return;
    }
    if (cmd === 'forceFire') {
      const shooters = this.input.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
      if (shooters.length) {
        const next = !this.input.forceFireMode;
        this.input.clearAimModes?.();
        this.input.forceFireMode = next;
        this.input.updateCursorState?.();
      }
      this.updateDock();
      return;
    }
    if (cmd === 'retreatRepair') {
      const ids = this.input.selectedUnits().map(u => u.id);
      if (ids.length) this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids });
      this.updateDock();
      return;
    }
    if (cmd === 'context') {
      const me = this.world.localSide;
      const sel = [...this.game.selection].map(id => this.world.entities.get(id)).filter(Boolean);
      const b = sel.find(e => e.kind === 'building' && e.side === me);
      const mcv = sel.find(e => e.type === 'mcv' && e.side === me);
      const siegeUnit = sel.find(e => UNIT_SKILLS.siege.units.includes(e.type) && e.side === me);
      const loadedTransport = sel.find(e => e.kind === 'unit' && e.side === me && e.cargo?.length > 0);
      const occupiedBunker = sel.find(e => e.kind === 'building' && e.side === me && e.garrison?.length > 0);
      const mineEng = sel.find(e => e.kind === 'unit' && e.side === me && UNITS[e.type]?.capture);
      const loadedHarv = sel.find(e => e.kind === 'unit' && e.side === me && e.type === 'harvester' && (e.load || 0) > 0);
      const offlineBlds = sel.filter(e => e.kind === 'building' && e.side === me && e.poweredOff);
      const heldBlds = sel.filter(e => e.kind === 'building' && e.side === me && e.prodPaused && !e.poweredOff && (e.queue?.length || 0) > 0);
      const loopBld = b && (b.type === 'barracks' || b.type === 'factory') ? b : null;
      const packYard = b && b.type === 'yard' && !this.world.rift ? b : null;
      if (mcv || siegeUnit || loadedTransport || occupiedBunker || mineEng || loadedHarv) this.input.onKey({ key: '', _action: 'deploy' }, true);
      else if (b && b.hp < b.maxHp) this.input.onKey({ key: '', _action: 'patrol' }, true);
      else if (offlineBlds.length) this.world.issueCommand(me, { type: 'togglePower', ids: offlineBlds.map(x => x.id) });
      else if (heldBlds.length) this.world.issueCommand(me, { type: 'toggleHoldProd', ids: heldBlds.map(x => x.id) });
      else if (loopBld || packYard) this.input.onKey({ key: '', _action: 'deploy' }, true);
      else if (b && !BUILDINGS[b.type]?.neutral) this.input.onKey({ key: '', _action: 'sell' }, true);
      else this.input.onKey({ key: '', _action: 'home' }, true);
      this.updateDock();
    }
  }

  destroy() {
    clearTimeout(this.streakTimer);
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

  rebuildGrid() {
    this.el.grid.innerHTML = '';
    this.buttons.clear();
    for (const item of playerProducts(TABS[this.tab], this.world.sides[this.world.localSide].faction)) {
      const def = defOfItem(item);
      const btn = document.createElement('button');
      const isTech = !!UPGRADES[item];
      btn.className = isTech ? 'bbtn is-tech' : 'bbtn';
      const img = document.createElement('img');
      // 科技项使用专属高对比军工 SVG 徽章；单位/建筑使用影棚级 3D 渲染图标（无 GL 自动降级占位）
      if (TECH_ICONS[item]) {
        img.src = TECH_ICONS[item];
      } else {
        try {
          img.src = this.renderer ? this.renderer.getItemIcon(item) : UI.placeholderIcon(item);
        } catch {
          img.src = UI.placeholderIcon(item);
        }
      }
      const itemName = locItemName(item, def.name);
      img.width = 66; img.height = 46;
      img.alt = itemName;
      btn.appendChild(img);
      const powBadge = BUILDINGS[item]?.power
        ? `<span class="bpow${BUILDINGS[item].power < 0 ? ' drain' : ''}">${BUILDINGS[item].power > 0 ? `+${BUILDINGS[item].power}` : BUILDINGS[item].power}⚡</span>`
        : '<span class="bpow"></span>';
      btn.insertAdjacentHTML('beforeend',
        `${powBadge}<span class="bname">${itemName}</span><span class="bcost">$${def.cost}</span>` +
        `<span class="bcount" style="display:none"></span><span class="block"></span><span class="bprog"></span>`);
      // 左键下单（Shift=×5；V84 若前置未解锁则自动切至对应建造页并脉冲高亮根前置项！），右键取消一个
      btn.onclick = (e) => {
        if (this.world.observing || this.world.replaying || this.world.winner) return;
        this.game.userPlay = true;
        const me = this.world.localSide;
        const jump = resolvePrereqJumpTarget(this.world, me, item);
        if (jump && jump.buildable && jump.actionItem !== item) {
          this.setTab(jump.tab);
          this.highlightBuildCard(jump.actionItem);
          const en = isEn();
          const wantNm = locItemName(item, def.name);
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
          return;
        }
        this.world.issueCommand(me, { type: 'produce', item, n: e.shiftKey ? 5 : 1 });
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

  updateRift() {
    const w = this.world, r = w.rift, a = this.actions;
    const en = isEn();
    const set = (name, label) => {
      if (this.el[name] && this.el[name].textContent !== label) this.el[name].textContent = label;
    };
    const seconds = tick => Math.max(0, Math.ceil((tick - w.tickCount) / TICK_RATE));
    const remaining = tick => `${seconds(tick)}s`;
    const [left, right] = scoreTeams(w);
    const teamName = side => (en ? `T${w.sides[side].team}` : `${w.sides[side].team}队`);
    set('leftTeam', w.spectating ? teamName(left) : (en ? 'YOU' : '我方'));
    set('rightTeam', !w.spectating && w.teams.length === 2 ? (en ? 'ENEMY' : '敌方') : teamName(right));
    for (const [side, id] of [[left, 'blueScore'], [right, 'redScore']]) {
      const score = r.score[side];
      set(id, String(Math.floor(score / TICK_RATE)).padStart(2, '0'));
      const team = this.el[id].parentElement;
      team.style.setProperty('--level', `${score * 100 / RIFT.goal}%`);
      team.style.setProperty('--paint', SIDE_COLORS[w.paint(side)]);
      team.title = en
        ? `${teamName(side)} held ${(score / TICK_RATE).toFixed(1)} / ${RIFT.goal / TICK_RATE}s`
        : `${teamName(side)}占领 ${(score / TICK_RATE).toFixed(1)} / ${RIFT.goal / TICK_RATE} 秒`;
    }
    const zoneLetter = 'ABC'[r.index];
    const nextLetter = 'ABC'[(r.index + 1) % r.sites.length];
    const state = !r.control
      ? (en ? 'OPEN' : '待占领')
      : r.control === 'contested'
        ? (en ? 'CONTESTED' : '争夺中')
        : (en ? `${teamName(r.control)} HELD` : `${teamName(r.control)}占领`);
    set('siteName', en ? `ZONE ${zoneLetter} · ${state}` : `${zoneLetter} 区 · ${state}`);
    set('shiftTime', en
      ? `${remaining(r.until)} → ${nextLetter} · ${RIFT.goal / TICK_RATE} PTS`
      : `${remaining(r.until)} 转移至 ${nextLetter}  ·  ${RIFT.goal / TICK_RATE} 分制`);
    this.el.shiftTime.classList.toggle('soon', seconds(r.until) <= 7);
    if (w.observing) return;
    const me = w.localSide;
    const { unit: u, respawnAt } = r.pilots[me];
    const blocked = !u || u.stun > 0 || this.game.paused || !!w.winner;
    set('pilotLabel', en ? 'Falcon' : '白隼');
    set('fieldLabel', en ? 'Field' : '力场');
    set('rallyLabel', en ? 'Rally' : '集结');
    set('quickBuildLabel', en ? 'Deploy Base' : '部署到基地');
    a.pilot.disabled = !u;
    a.pilot.style.setProperty('--level', `${u ? u.hp / u.maxHp * 100 : 0}%`);
    set('pilotHp', u
      ? `${Math.ceil(u.hp)} / ${Math.ceil(u.maxHp)}`
      : w.buildingsOf(me).some(b => b.type === 'yard')
        ? (en ? `Back ${remaining(respawnAt)}` : `重返 ${remaining(respawnAt)}`)
        : (en ? 'No Yard' : '缺建造厂'));
    const item = w.sides[me].placing;
    a.placeNearBase.hidden = !item || !!w.winner;
    a.placeNearBase.disabled = this.game.paused;
    if (item) {
      set('readyBuilding', w.tickCount < this.input.placeFailedUntil
        ? (en ? 'No Space · Place' : '无空位 · 请选址')
        : locItemName(item, BUILDINGS[item].name));
    }

    const aim = this.game.blinkTarget, anchor = u?.anchor, field = u?.field;
    const echo = !!(anchor && field), obstructed = anchor && anchorBlocked(w, anchor);
    const doubleBlink = hasRiftModule(w, me, 'doubleBlink');
    const blinkCharges = u?.blinkCharges ?? 1;
    const status = ready => !u
      ? (en ? 'Offline' : '离线')
      : u.stun > 0
        ? (en ? 'Stunned' : '瘫痪')
        : seconds(ready) ? remaining(ready) : (en ? 'Ready' : '就绪');
    const timer = tick => `${(Math.ceil((tick - w.tickCount) * 10 / TICK_RATE) / 10).toFixed(1)}s`;
    const until = echo ? Math.min(anchor.until, field.until) : anchor?.until;
    a.blink.disabled = blocked || obstructed || (!anchor && (doubleBlink ? blinkCharges <= 0 : w.tickCount < u.blinkReady));
    a.blink.classList.toggle('on', !!anchor || aim);
    a.blink.classList.toggle('echo', echo && !obstructed);
    set('blinkName', en
      ? (echo ? 'Slash' : anchor ? 'Recall' : aim ? 'Cancel' : 'Blink')
      : (echo ? '回斩' : anchor ? '回溯' : aim ? '取消' : '折跃'));
    const blinkReadyLabel = doubleBlink
      ? (blinkCharges > 0 ? (en ? `×${blinkCharges} Ready` : `×${blinkCharges} 就绪`) : remaining(u?.blinkRecharge || u?.blinkReady))
      : status(u?.blinkReady);
    set('blinkState', obstructed
      ? (en ? 'Blocked' : '锚点受阻')
      : u?.stun > 0
        ? (en ? 'Stunned' : '瘫痪')
        : anchor ? timer(until) : aim ? (en ? 'Pick Spot' : '选择落点') : blinkReadyLabel);
    a.field.disabled = blocked || w.tickCount < u.fieldReady;
    a.field.classList.toggle('on', !!field);
    const charge = field ? `${Math.round(field.charge * 100 / RIFT.field.cap)}%` : '0%';
    a.field.style.setProperty('--charge', charge);
    set('fieldState', field ? `${remaining(field.until)} · ${charge}` : status(u?.fieldReady));
    if (a.nova) {
      const nc = Math.floor(r.charge[me]);
      const novaReady = nc >= RIFT.nova.maxCharge;
      const novaAim = this.game.novaTarget;
      a.nova.disabled = blocked || !novaReady;
      a.nova.classList.toggle('ready', novaReady && !blocked);
      a.nova.classList.toggle('on', !!novaAim);
      a.nova.style.setProperty('--charge', `${Math.min(100, nc)}%`);
      set('novaName', en ? (novaAim ? 'Cancel' : 'Nova') : (novaAim ? '取消' : '裂变'));
      set('novaState', !u
        ? (en ? 'Offline' : '离线')
        : u.stun > 0
          ? (en ? 'Stunned' : '瘫痪')
          : novaAim ? (en ? 'Pick Spot' : '选择落点') : novaReady ? (en ? 'Ready' : '就绪') : `${nc}%`);
    }
    const size = w.unitsOf(me).filter(e => e.weapon).length;
    a.rally.disabled = !size || this.game.paused || !!w.winner;
    set('rallyState', `${pilotNeedsRally(r, me) ? (en ? 'To Rift' : '回圈') : (en ? 'All' : '全军')} ×${size}`);

    // M5 星核战术模组三选一浮层（不中断战斗，支持全中英双语切换）
    if (this.el.modulePicker) {
      const pending = !w.winner ? r.pendingModule?.[me] : null;
      this.el.modulePicker.hidden = !pending;
      const offerKey = pending ? `${en ? 'e' : 'z'}:${pending.tier}:${pending.choices.join(',')}` : '';
      if (offerKey !== this.lastModuleOfferKey) {
        this.lastModuleOfferKey = offerKey;
        this.el.modulePicker.innerHTML = '';
        if (pending) {
          const head = document.createElement('div');
          head.className = 'mod-head';
          head.textContent = en
            ? `✦ TACTICAL MODULE · TIER ${pending.tier} (PICK 1 OF 3)`
            : `✦ 战术模组强化 · 阶段 ${pending.tier}（三选一）`;
          const cards = document.createElement('div');
          cards.className = 'mod-cards';
          pending.choices.forEach((id, idx) => {
            const rawMod = RIFT_MODULES.pool[id];
            if (!rawMod) return;
            const mod = locModule(id, rawMod);
            const card = document.createElement('button');
            card.className = 'mod-card';
            card.innerHTML = `<div class="mod-card-top"><span class="mod-card-tag">${mod.tag}</span><kbd>F${idx + 2}</kbd></div>` +
              `<b>${mod.name}</b><small>${mod.desc}</small>`;
            card.onclick = () => {
              this.game.userPlay = true;
              w.issueCommand(me, { type: 'pickModule', id });
              this.updateRift();
            };
            cards.appendChild(card);
          });
          this.el.modulePicker.appendChild(head);
          this.el.modulePicker.appendChild(cards);
        }
      }
      // 星核模组三选一弹出时同样自动暂避左下角新手卡
      const obCard = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
      if (obCard && this.game?.onboarding?.active && pending) obCard.hidden = true;
    }
    if (this.el.moduleBadges) {
      const owned = r.modules?.[me] ?? [];
      const showBadges = owned.length > 0 && !r.pendingModule?.[me] && !w.winner;
      this.el.moduleBadges.hidden = !showBadges;
      const key = `${en ? 'e' : 'z'}:${owned.join(',')}`;
      if (key !== this.lastModuleBadgesKey) {
        this.lastModuleBadgesKey = key;
        this.el.moduleBadges.innerHTML = owned
          .map(id => `<span class="mod-pill">✦ ${locModule(id, RIFT_MODULES.pool[id] || { id, name: id }).name}</span>`).join('');
      }
    }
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
      this.el.msg.textContent = isEn()
        ? (w.spectating ? 'Spectating · Click a seat to focus base, Space for combat' : 'Eliminated · Spectating allied forces')
        : (w.spectating ? '全图观战 · 点席位定位基地，空格跳转交战区' : '你已出局 · 继续观看队友作战');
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
      gs.textContent = isEn() ? `⏸ PAUSED (${keyLabel(binds, 'pause')})` : `⏸ 已暂停（${keyLabel(binds, 'pause')} 继续）`;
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

    // 建造按钮状态与全局在产产线监视带
    if (this.scoreboard.board.hidden) {
      this.updateBuildGrid();
      this.updateProdStrip();
    } else if (this.el.prodStrip) {
      this.el.prodStrip.hidden = true;
    }

    // 无尽生存模式顶栏波次/肉鸽状态
    this.updateSurvival();

    // 全局超级武器倒计时条、实时战地简报栏、动态天象胶囊与观战/回放电竞播报条
    this.updateSuperTimers();
    this.updateBattleTicker();
    this.updateCasterBar();
    this.updateEventPill();

    // 选中信息、1–9 编队栏、右上角可交互警报胶囊与底部统一战术指挥坞
    if (!w.observing && !w.replaying) {
      this.updateSelInfo();
      this.updateGroupBar();
      this.updateDock();
      this.updateAlertStrip();
      this.updateCounterAdvisor();
      this.updateHoverCard();
      this.updateAceSquadBar();
      this.updateBossBar();
      this.updateAimBanner();
    } else {
      if (this.el.cmdDock) this.el.cmdDock.hidden = true;
      if (this.el.groupBar) this.el.groupBar.hidden = true;
      if (this.el.tacticalPicker) this.el.tacticalPicker.hidden = true;
      if (this.el.alertStrip) this.el.alertStrip.hidden = true;
      if (this.el.advisorPill) this.el.advisorPill.hidden = true;
      if (this.el.selinfo) {
        const en = isEn();
        const obsSig = `${w.replaying ? 'rp' : 'ob'}:${en ? 'e' : 'z'}`;
        if (this._selIdleSig !== obsSig) {
          this._selIdleSig = obsSig;
          this._selSingleHtml = '';
          this._selMultiSig = '';
          this.el.selinfo.innerHTML = w.replaying
            ? `<div class="sel-multi-hint">${en ? '🎬 Replay: [ / ] Highlights · V Vision · N Hotspot · Space Pause' : '🎬 录像回放：[ / ] 高光跳转 · V 切换视野 · N 跳战区 · 空格暂停'}</div>`
            : `<div class="sel-multi-hint">${en ? '👁 Spectator: V Vision · N Hotspot · +/- Speed · O Strategic Zoom' : '👁 观战模式：V 切换视野 · N 跳激战 · +/- 变速 · O 战略缩放'}</div>`;
        }
      }
      if (this.el.slowMoBanner) this.el.slowMoBanner.hidden = true;
      if (this.el.hoverCard) this.el.hoverCard.hidden = true;
      if (this.el.aceSquadBar) this.el.aceSquadBar.hidden = true;
      if (this.el.bossBar) this.el.bossBar.hidden = true;
      if (this.el.prodStrip) this.el.prodStrip.hidden = true;
      if (this.el.aimBanner) this.el.aimBanner.hidden = true;
    }
    // V58：观战与回放态同样同步顶栏按钮隐藏（副官/0.25x）与无重叠栈排布（EVA 自动避让 740px 解说栏）
    this.updateSlowMoHud();
    this.layoutHudStacks();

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

  // V72: 战报结算覆盖层独立渲染（支持结算弹窗打开期间即时切换中英文且不重复记入生涯/军功）
  renderDebriefOverlay(w, outcomeMeta = null) {
    const me = w.localSide;
    const en = isEn();
    const won = w.winner === w.teamOf(me);
    const state = w.winner === 'draw' ? 'draw' : (!w.humanSide || won ? 'win' : 'lose');
    const outcome = !w.humanSide ? (en ? 'WINS' : '获胜') : won ? (en ? 'VICTORY' : '胜利') : (en ? 'DEFEAT' : '战败');
    this.el.overlay.dataset.outcome = state;
    if (this.el.overlayCrest) {
      this.el.overlayCrest.innerHTML = debriefCrestSvg(state);
      this.el.overlayCrest.className = `crest-${state}`;
    }
    if (this.el.overlaySub) {
      this.el.overlaySub.textContent = w.dailyChallenge
        ? (en
          ? `📅 DAILY CHALLENGE · ${w.dailyChallenge.dateKey} · SCORE ×${w.dailyChallenge.scoreMul}`
          : `📅 每日战区挑战 · ${w.dailyChallenge.dateKey} · 积分倍率 ×${w.dailyChallenge.scoreMul}`)
        : w.campaignState
          ? `${locText(w.campaignState.act)} · ${locText(w.campaignState.name)} · ${locText(w.winReason || (en ? 'Operation Complete' : '行动结束'))}`
          : `${locText(w.mode?.name || (en ? 'Skirmish' : '战区对抗'))} · ${locText(w.winReason || (en ? 'Debrief' : '作战结算'))}`;
    }
    this.el.overlayText.textContent = w.winner === 'draw' ? (en ? 'DRAW' : '战局平手')
      : w.mode?.survival ? (en ? `SURVIVED ${w.survivalState?.wavesCleared || 0} WAVES` : `无尽生存 · 守过 ${w.survivalState?.wavesCleared || 0} 波`)
      : w.campaignState && won ? (en ? `${locText(w.campaignState.act)} VICTORY` : `${w.campaignState.act} 凯旋`)
      : w.humanSide && !won ? (en ? `DEFEAT · TEAM ${w.sides[w.winner].team} WINS` : `战败 · ${w.sides[w.winner].team} 队获胜`)
      : (en ? `TEAM ${w.sides[w.winner].team} ${outcome}` : `${w.sides[w.winner].team} 队${outcome}`);
    this.el.overlayText.className = state === 'draw' ? '' : state;
    if (this.el.overlayRank) {
      const rank = computeMatchRank(w);
      this.el.overlayRank.className = `rank-${rank.tone}`;
      this.el.overlayRank.innerHTML = `<b>${rank.grade}</b><small>${rank.label}</small>`;
      const { newlyUnlocked = [], meritEarned = 0 } = outcomeMeta || {};
      if (this.el.overlayMerit) {
        this.el.overlayMerit.hidden = meritEarned <= 0;
        if (meritEarned > 0) {
          this.el.overlayMerit.innerHTML = en
            ? `<strong>⚡ +${meritEarned} WAR MERIT</strong><small>Upgrade Commander Talents in the Lobby Workshop</small>`
            : `<strong>⚡ 战局嘉奖 +${meritEarned} 军功点</strong><small>返回大厅点击「天赋·勋章」永久升级指挥官天赋</small>`;
        }
      }
      if (this.el.overlayMedals) {
        this.el.overlayMedals.hidden = newlyUnlocked.length === 0;
        if (newlyUnlocked.length) {
          const md = dict().medals;
          this.el.overlayMedals.innerHTML = `<span class="om-label">${en ? '✦ NEW MEDAL' : '✦ 解锁新勋章'}</span>`
            + newlyUnlocked.map(m => `<span class="om-pill" title="${md[m.id]?.[1] || m.desc}">${m.icon} ${md[m.id]?.[0] || m.name}</span>`).join('');
        }
      }
    }
    if (this.el.nextMissionBtn) {
      const curIdx = w.campaignState ? CAMPAIGN_ORDER.indexOf(w.campaignState.missionId) : -1;
      const nextId = won && curIdx >= 0 ? CAMPAIGN_ORDER[curIdx + 1] : null;
      this.el.nextMissionBtn.hidden = !nextId;
      if (nextId) {
        const nm = CAMPAIGN_MISSIONS[nextId];
        this.el.nextMissionBtn.textContent = en
          ? `NEXT ACT · ${locText(nm.act)} ${locText(nm.name)} →`
          : `进入下一幕 · ${nm.act}《${nm.name}》 →`;
      }
    }
    if (this.el.rewindTurnBtn) {
      const rw = (!w.observing && !w.replaying && !this.game.isLan) ? this.game.getRewindTurningPointInfo?.() : null;
      this.el.rewindTurnBtn.hidden = !rw;
      if (rw) {
        this.el.rewindTurnBtn.textContent = en
          ? `⚡ REWIND & RETRY (${rw.clock})`
          : `⚡ 回到转折点重战 (${rw.clock})`;
        this.el.rewindTurnBtn.title = en
          ? 'Jump 10s before the turning point and take command live [R]'
          : '一键回溯至战局转折点前 10 秒并立即接管实战 [R]';
      }
    }
    this.el.statsGrid.innerHTML = resultTable(w, this.debriefMetric || 'army');
  }

  updateSurvival() {
    const hud = this.el.survivalHUD;
    if (!hud) return;
    const w = this.world;
    const st = w.survivalState;
    hud.hidden = !w.mode?.survival || !st || !!w.winner;
    if (hud.hidden) return;
    const en = isEn();
    hud.classList.toggle('boss', !!st.isBoss && st.phase === 'active');
    const showWave = st.phase === 'prep' ? st.wave + 1 : st.wave;
    if (this.el.survWave) {
      const dailyTag = w.dailyChallenge ? '📅 ' : '';
      this.el.survWave.textContent = st.isBoss && st.phase === 'active'
        ? (en ? `${dailyTag}WAVE ${showWave} · BOSS` : `${dailyTag}第 ${showWave} 波 · BOSS`)
        : (en ? `${dailyTag}WAVE ${showWave}` : `${dailyTag}第 ${showWave} 波`);
    }
    if (this.el.survStatus) {
      if (st.phase === 'prep') {
        const secs = Math.max(0, Math.ceil((st.nextWaveTick - w.tickCount) / TICK_RATE));
        this.el.survStatus.textContent = en ? `Next wave in ${secs}s` : `距来袭 ${secs}s`;
      } else {
        this.el.survStatus.textContent = en ? `Hostiles ${st.remaining}/${st.total}` : `残敌 ${st.remaining}/${st.total}`;
      }
    }
    if (this.el.survScore) {
      this.el.survScore.textContent = `${(st.score || 0).toLocaleString()} PTS`;
    }
    if (this.el.nextWaveBtn) {
      this.el.nextWaveBtn.hidden = st.phase !== 'prep' || !!w.replaying || !!w.observing;
    }
    if (this.el.survIntel) {
      const showIntel = st.phase === 'prep';
      this.el.survIntel.hidden = !showIntel;
      if (showIntel) {
        const intel = st.nextWaveIntel || summarizeSurvivalWave(st.wave + 1);
        const key = `${en ? 'e' : 'z'}:${intel.waveNo}:${intel.total}`;
        if (key !== this._lastSurvIntelKey) {
          this._lastSurvIntelKey = key;
          const fmt = formatSurvivalWaveIntel(intel, en);
          if (fmt) {
            this.el.survIntel.title = fmt.tooltip;
            this.el.survIntel.innerHTML = fmt.chips
              .map(c => `<span class="surv-intel-chip ${c.cls}">${c.text}</span>`)
              .join('');
          }
        }
      }
    }
    if (this.el.survPerks) {
      const perks = st.perks || [];
      this.el.survPerks.hidden = perks.length === 0;
      const key = `${en ? 'e' : 'z'}:${perks.join(',')}`;
      if (key !== this.lastSurvPerksKey) {
        this.lastSurvPerksKey = key;
        const counts = {};
        for (const id of perks) counts[id] = (counts[id] || 0) + 1;
        this.el.survPerks.innerHTML = Object.entries(counts).map(([id, n]) => {
          const base = SURVIVAL_PERK_MAP[id];
          const loc = locSurvivalPerk(base || { id, tag: id, name: id });
          return `<span class="surv-perk-pill${base?.core ? ' is-core' : ''}">${base?.core ? '★' : '✦'} ${loc.name}${n > 1 ? ` ×${n}` : ''}</span>`;
        }).join('');
      }
    }
  }

  updateBuildGrid() {
    const world = this.world, me = world.localSide;
    const buildings = world.buildingsOf(me);
    const { sparePower, counts, progress, lowestQueuedPower, holdState } = computeBuildGridCardMeta(world, me);
    const en = isEn();
    for (const [item, button] of this.buttons) {
      const status = world.canProduce(me, item, buildings);
      const locked = !status.ok && !status.insufficientFunds;
      const hs = holdState.get(item) || null;
      button.classList.toggle('disabled', locked);
      button.classList.toggle('has-jump', !!(locked && status.missing));
      button.classList.toggle('placing', world.sides[me].placing === item);
      button.classList.toggle('on-hold', hs === 'hold');
      button.classList.toggle('off-line', hs === 'offline');
      const power = BUILDINGS[item]?.power ?? 0;
      const balance = lowestQueuedPower.get(item) ?? sparePower + power;
      let label = power < 0 && balance < 0 ? (en ? `Low Pwr -${-balance}` : `将缺电 ${-balance}`) : '';
      if (locked) label = status.missing ? `${en ? 'Need ' : '需要'}${locItemName(status.missing, defOfItem(status.missing).name)}`
        : world.upgrades[me].owned.has(item) ? (en ? '✓ Equipped' : '✓ 已装备全军') : locText(status.reason);
      button.querySelector('.block').textContent = label;
      button.querySelector('.bcost').style.color = world.credits[me] < defOfItem(item).cost ? 'var(--red)' : '';
      const count = counts.get(item) ?? 0;
      const badge = button.querySelector('.bcount');
      badge.style.display = count ? 'block' : 'none';
      badge.textContent = !count ? '' : hs === 'hold' ? `⏸${count}` : hs === 'offline' ? `⏻${count}` : count;
      button.querySelector('.bprog').style.width = (progress.get(item) ?? 0) + '%';
    }
  }

  updateSelInfo() {
    const w = this.world;
    const en = isEn();
    const sel = [...this.game.selection].map(id => w.entities.get(id)).filter(Boolean);
    if (!sel.length) {
      this._selMultiSig = '';
      this._selSingleHtml = '';
      const me = w.localSide;
      const myUnits = w.unitsOf(me);
      const myBlds = w.buildingsOf(me);
      const harvs = myUnits.filter(u => u.type === 'harvester').length;
      const combat = myUnits.filter(u => u.weapon).length;
      const airUnits = myUnits.filter(u => u.weapon && UNITS[u.type]?.fly).length;
      const SIEGE_SPEC = new Set(['mlrs', 'longsword', 'sniper', 'mirage', 'engineer']);
      const siegeUnits = myUnits.filter(u => SIEGE_SPEC.has(u.type)).length;
      const producers = myBlds.filter(b => BUILDINGS[b.type]?.produces?.some(it => !!UNITS[it])).length;
      const turrets = myBlds.filter(b => b.weapon).length;
      const wounded = myUnits.filter(u => u.weapon && u.hp <= u.maxHp * 0.6).length;
      const dmgBlds = myBlds.filter(b => b.hp < b.maxHp - 0.5);
      const offlineBlds = myBlds.filter(b => b.poweredOff);
      const holdBlds = myBlds.filter(b => b.prodPaused && !b.poweredOff);
      const allRepairing = dmgBlds.length > 0 && dmgBlds.every(b => b.repairSelf);
      const busy = myBlds.filter(b => b.queue?.length);
      const busySig = busy.slice(0, 2).map(b => `${b.queue[0]}:${b.queue.length}`).join(',');
      const idleSig = `${en ? 'e' : 'z'}:${harvs}:${combat}:${airUnits}:${siegeUnits}:${producers}:${turrets}:${wounded}:${dmgBlds.length}:${offlineBlds.length}:${holdBlds.length}:${allRepairing ? 1 : 0}:${busySig}`;
      if (this._selIdleSig === idleSig) return;
      this._selIdleSig = idleSig;
      const chip = (macro, label, n, cls = '', tipZh = '', tipEn = '') => (n > 0
        ? `<button type="button" class="sel-macro-chip${cls ? ` ${cls}` : ''}" data-macro="${macro}" title="${en ? tipEn : tipZh}"><b>${label}</b> ${n}</button>`
        : `<span class="sel-macro-chip off"><b>${label}</b> 0</span>`);
      const chips = [
        chip('harv', en ? 'Harv' : '矿车', harvs, '', '点击全选矿车（Shift+点定位）[Alt+I]', 'Click to select all Harvesters (Shift+Click pans) [Alt+I]'),
        chip('army', en ? 'Army' : '战力', combat, '', '点击全选作战部队（Shift+点定位）[Y / Alt+A]', 'Click to select all combat units (Shift+Click pans) [Y / Alt+A]'),
        chip('prod', en ? 'Prod' : '产线', producers, '', '点击全选兵营/车厂，右键统一设集结点！[Shift+Alt+F]', 'Click to select all Barracks/Factories — right-click to unify rally! [Shift+Alt+F]'),
      ];
      if (airUnits > 0) chips.push(chip('air', en ? '✈ Air' : '✈ 空军', airUnits, 'cyan', '点击全选全部空天作战机群（Shift+点定位）[Alt+E]', 'Click to select all Air Wing units (Shift+Click pans) [Alt+E]'));
      if (siegeUnits > 0) chips.push(chip('siege', en ? '🎯 Siege' : '🎯 攻城', siegeUnits, 'cyan', '点击全选远程攻城炮与特种部队（Shift+点定位）[Alt+S]', 'Click to select Siege Artillery & Specialists (Shift+Click pans) [Alt+S]'));
      if (turrets > 0) chips.push(chip('turrets', en ? 'Turr' : '炮塔', turrets, 'cyan', '点击全选防御炮塔以便手动集火', 'Click to select all defense turrets for focus-fire'));
      if (wounded > 0) chips.push(chip('wounded', en ? 'Hurt' : '残血', wounded, 'warn', '点击全选伤兵(<60%血)，按 Alt+R 倒车撤修', 'Click to select wounded units (<60% HP) — press Alt+R to retreat'));
      if (dmgBlds.length > 0) {
        chips.push(chip(
          'repairAll',
          allRepairing ? (en ? '🔧 Fixing' : '🔧 修建中') : (en ? '🔧 Fix Base' : '🔧 全基地维修'),
          dmgBlds.length,
          allRepairing ? 'cyan' : 'gold',
          '一键同步开启/暂停全部受损建筑挂机维修 [Alt+Shift+R]',
          'Toggle base-wide repair on all damaged structures [Alt+Shift+R]',
        ));
      }
      if (offlineBlds.length > 0) {
        chips.push(chip('offline', en ? '⏻ Off' : '⏻ 待机', offlineBlds.length, 'warn', '点击全选断电待机建筑（按 U 复电或 Alt+U 自动恢复）', 'Click to select powered-off structures (press [U] or [Alt+U] to restore)'));
      }
      if (holdBlds.length > 0) {
        chips.push(chip('onhold', en ? '⏸ Hold' : '⏸ 暂挂', holdBlds.length, 'gold', '点击全选暂挂产线 · Shift+点击一键恢复全部暂挂生产', 'Click to select ON HOLD producers · Shift+Click to resume all!'));
      }
      const qTxt = busy.length
        ? `<div class="sel-prod">${en ? 'Queue: ' : '产线：'}${busy.slice(0, 2).map(b => `${locItemName(b.queue[0], defOfItem(b.queue[0]).name)}×${b.queue.length}`).join(' · ')}</div>`
        : `<div class="sel-multi-hint">${en ? 'Click chips to quick-select · Drag box to command' : '点上方芯片一键编组 · 框选部队右键作战'}</div>`;
      this.el.selinfo.innerHTML = `<div class="sel-macro-bar">${chips.join('')}</div>${qTxt}`;
      return;
    }
    this._selIdleSig = '';
    if (sel.length === 1) {
      this._selMultiSig = '';
      const e = sel[0];
      const def = this.world.defOf(e);
      const eName = locItemName(e.type, def.name);
      const binds = this.game.keybinds || DEFAULT_KEYBINDS;
      const sep = en ? ' · ' : '　';
      let html = `<b style="color:${SIDE_COLORS[this.world.paint(e.side)]}">${eName}</b>${sep}HP ${Math.ceil(e.hp)}/${Math.ceil(e.maxHp)}`;
      if (e.maxShield > 0) html += `${sep}<span style="color:#6df2ff">🛡 ${Math.ceil(e.shield || 0)}/${e.maxShield}</span>`;
      if ((e.level || 0) > 0) html += `${sep}<span class="vet">★ ${en ? 'Vet' : '老兵'} Lv${e.level + 1}</span>`;
      for (const b of collectSelectionStatusBadges(this.world, e, en)) {
        html += `${sep}<span style="color:${b.color}">${b.text}</span>`;
      }
      const st = computeEntityCombatStats(this.world, e);
      if (st) {
        const armorTxt = locArmor(st.armor);
        const cells = [];
        if (st.dmg > 0) cells.push(`<span class="sel-stat${st.buffedDmg ? ' up' : ''}">⚔ ${st.dmg} <small>(${st.dps}/s)</small></span>`);
        if (st.range > 0) cells.push(`<span class="sel-stat${st.buffedRng ? ' up' : ''}">🎯 ${st.range}</span>`);
        cells.push(`<span class="sel-stat">🛡 ${armorTxt}</span>`);
        if (st.speed > 0) cells.push(`<span class="sel-stat">💨 ${st.speed}</span>`);
        html += `<div class="sel-stats">${cells.join('')}</div>`;
      }
      if (e.kind === 'unit' && UNITS[e.type]?.stealth) {
        const cloaked = !(e.cloak > 0);
        html += cloaked
          ? `${sep}<span style="color:#62f4ff">◉ ${e.type === 'mirage' ? (en ? 'Stealthed · 150% Ambush Ready' : '光学伪装 · 首击 150% 伏击就绪') : (en ? 'Optical Stealth Active' : '光学隐形中')}</span>`
          : `${sep}<span style="color:#ffbe4d">⚠ ${en ? `Exposed (${Math.ceil(e.cloak / TICK_RATE)}s)` : `已暴露现形 (${Math.ceil(e.cloak / TICK_RATE)}s)`}</span>`;
      }
      if (HERO_SKILLS[e.type]) {
        const hs = locHeroSkill(e.type, HERO_SKILLS[e.type]);
        html += `<br><span style="color:#7ef7ff">${en ? `Press ${keyLabel(binds, 'heroSkill')} for ${hs.name}` : `按 ${keyLabel(binds, 'heroSkill')} 释放「${hs.name}」`}</span>`;
      }
      if (e.type === 'vanguard') html += `<br><span style="color:#7ef9ff">✦ ${en ? 'Command Aura: Allies in 5.5 tiles +15% Attack Speed' : '指挥光环：5.5 格内友军攻速 +15%'}</span>`;
      if (e.type === 'volkov') html += `<br><span style="color:#ff944d">⚡ ${en ? 'Iron Aura: Allies in 5.5 tiles -15% Damage Taken' : '铁幕光环：5.5 格内友军承伤 -15%'}</span>`;
      if (e.kind === 'unit' && e.order?.type && e.order.type !== 'idle') {
        if (e.order.type === 'escort') {
          const vip = this.world.entities.get(e.order.targetId);
          const vName = vip ? locItemName(vip.type, this.world.defOf(vip).name) : (en ? 'Ally' : '友军');
          html += `${sep}<span style="color:#62f4ff">🛡 ${en ? `Escorting ${vName}` : `护航：${vName}`}</span>`;
        } else {
          html += `${sep}${locStance(e.order.type)}`;
        }
      }
      if (e.kind === 'unit' && e.oq?.length) html += en ? `${sep}Queue×${e.oq.length} (Shift)` : `　队列×${e.oq.length}（Shift 追加）`;
      if (e.kind === 'unit') {
        const persona = unitPersona(e, this.world);
        const pName = persona ? (en ? persona.en : persona.zh) : '';
        const pBio = persona ? (en ? persona.bioEn : persona.bioZh) : '';
        const portrait = portraitSvg(persona?.portrait || 'armor');
        const miracle = e.miracleMedal ? `<span class="sel-tag-miracle">✦ ${en ? 'Miracle' : '死里逃生'}</span>` : '';
        const bond = e.bondPartner
          ? `<div class="sel-bond">${en ? 'Buddy: ' : '并肩战友：'}<b>${en ? e.bondPartner.nameEn : e.bondPartner.nameZh}</b>${e.bondPartner.kia ? `<em class="kia">${en ? 'KIA' : '已殉职'}</em>` : ''}</div>`
          : '';
        const mems = (e.memories || []).slice(-2);
        const memHtml = mems.length
          ? `<ul class="sel-mems">${mems.map(m => `<li><b>${m.clock}</b><span>${en ? m.en : m.zh}</span></li>`).join('')}</ul>`
          : (pBio ? `<div class="sel-bio">“${pBio}”</div>` : '');
        const vetP = unitVetProgress(e, en);
        const xpHtml = vetP
          ? `<div class="sel-xp${vetP.maxed ? ' max' : ''}"><span>${vetP.label}</span><div class="sel-xp-bar"><i style="width:${vetP.pct}%"></i></div></div>`
          : '';
        html += `<div class="sel-dossier"><div class="sel-portrait">${portrait}</div><div class="sel-dossier-body"><div class="sel-dossier-head"><b>${pName}</b>${miracle}</div><div class="sel-service">${unitServiceRecord(e, this.world.tickCount, en)}</div>${xpHtml}${bond}${memHtml}</div></div>`;
      }
      if (e.kind === 'building' && e.queue?.length) {
        const qName = locItemName(e.queue[0], defOfItem(e.queue[0]).name);
        html += `<br>${UPGRADES[e.queue[0]] ? (en ? 'Researching' : '研发中') : (en ? 'Building' : '生产中')}${en ? ': ' : '：'}${qName} ×${e.queue.length}`;
        if (e.side === this.world.localSide && !this.world.observing && !this.world.replaying) {
          const chips = buildBuildingQueueChips(this.world, e, en, 6);
          const extra = e.queue.length > chips.length ? `<span class="sel-q-chip">+${e.queue.length - chips.length}</span>` : '';
          html += `<div class="sel-q-chips">${chips.map(ch =>
            `<button type="button" class="sel-q-chip${ch.active ? ' active' : ''}" data-cancel-item="${ch.item}" data-cancel-bld="${e.id}" data-q-idx="${ch.index}" title="${ch.active
              ? (en ? `Click to cancel 1 ${ch.label} · Shift+Click cancel ×5` : `点击取消 1 个${ch.label} · Shift+点击批量撤 ×5`)
              : (en ? `Click cancel · Right-click prioritize next · Shift+Click cancel ×5` : `左键取消 · 右键优先插队 · Shift+左键批量撤 ×5`)}">${ch.label}${ch.active ? `<em>${ch.pct}%</em><i style="width:${ch.pct}%"></i>` : ''} ×</button>`,
          ).join('')}${extra}</div>`;
        }
      }
      if (e.type === 'harvester') html += `<br>${en ? 'Ore Load: ' : '载矿：'}${Math.round(e.load || 0)}`;
      if (e.type === 'mcv') html += `<br>${en ? `Press ${keyLabel(binds, 'deploy')} to deploy Construction Yard` : `按 ${keyLabel(binds, 'deploy')} 展开为建造厂`}`;
      if (e.side === this.world.localSide && !this.world.observing && !this.world.replaying && (e.type === 'harvester' || e.type === 'mcv')) {
        const idleGuards = this.world.unitsOf(e.side).filter(u => u.weapon && u.id !== e.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length)).length;
        const retBtn = e.type === 'harvester' && (e.load || 0) > 0
          ? `<button type="button" class="sel-loop-btn on" data-return-id="${e.id}" title="${en ? 'Return immediately to nearest online Refinery to deposit ore [D]' : '立即中断采矿返回最近精炼厂卸矿变现 [D]'}">🚛 ${en ? `Return $${Math.round(e.load)}` : `卸矿 $${Math.round(e.load)}`} [${keyLabel(binds, 'deploy')}]</button>`
          : '';
        const guardBtn = `<button type="button" class="sel-loop-btn${idleGuards > 0 ? ' on' : ''}" data-escort-vip="${e.id}"${idleGuards === 0 ? ' disabled' : ''} title="${en ? 'Assign up to 2 nearest idle combat units to dynamically escort this unit' : '立即派遣最近 2 支空闲作战单位绑定贴身护航'}">🛡 ${en ? `Call Escort (${Math.min(2, idleGuards)})` : `呼叫护航 (${Math.min(2, idleGuards)})`}</button>`;
        html += `<div class="sel-prod-bar">${retBtn}${guardBtn}</div>`;
      }
      if (e.kind === 'unit' && e.weapon && e.side === this.world.localSide && !this.world.observing && !this.world.replaying) {
        const hfOn = !!e.holdFire;
        const hfLabel = hfOn
          ? (en ? 'Hold Fire ON [Alt+H]' : '静默停火 · 开 [Alt+H]')
          : (en ? 'Hold Fire [Alt+H]' : '静默停火 [Alt+H]');
        html += `<div class="sel-prod-bar"><button type="button" class="sel-loop-btn${hfOn ? ' on' : ''}" data-holdfire-ids="${e.id}" title="${en ? 'Toggle Hold-Fire: blocks auto-fire to preserve stealth/ambush; manual right-click attack still fires [Alt+H]' : '开关静默停火：禁止自动开火以免潜行单位提前破隐，手动右键点名仍正常集火 [Alt+H]'}">${hfOn ? '🔇' : '🔥'} ${hfLabel}</button></div>`;
      }
      if (UNIT_SKILLS.siege.units.includes(e.type)) {
        const dk = keyLabel(binds, 'deploy');
        html += `<br>${e.sieged ? (en ? `Press ${dk} to pack up & move` : `按 ${dk} 收起支架恢复机动`) : (en ? `Press ${dk} to Siege (+2.5 range, -20% CD)` : `按 ${dk} 架设（射程 +2.5 · 装填 -20%）`)}`;
      }
      if (e.type === 'derrick') html += `<br><span style="color:#ffd866">🛢 ${en ? 'Capturable Oil Derrick: +$500 bonus & +$75/5s passive income' : '战略油井：占领即奖 +$500，持续产出 +$75/5s'}</span>`;
      if (e.type === 'uplink') html += `<br><span style="color:#6df2ff">🛰 ${en ? 'Tech Uplink: 13-tile radar, -20% power CD & +10% army speed' : '科技卫星站：13 格视野 · 支援/超武冷却 -20% · 全军移速 +10%'}</span>`;
      if (e.type === 'bridge_hut') html += `<br><span style="color:#ffbe4d">🔧 ${en ? 'Bridge Repair Hut: Send an Engineer here to rebuild destroyed bridge' : '桥梁维修小屋：派工程兵抵达即可重建已炸毁的跨河大桥'}</span>`;
      if (e.type === 'fuel_depot') html += `<br><span style="color:#ff7b3d">💥 ${en ? 'Explosive Fuel Depot: Shoot to trigger 270 AoE blast, wildfire & chain detonation!' : '易爆油料弹药堆：集火点爆可触发 270 范围热压巨爆、引燃林火与连锁殉爆！'}</span>`;
      if (e.type === 'hospital') html += `<br><span style="color:#5effb8">✚ ${en ? 'Tech Field Hospital: Capturing grants global +6 HP/s infantry regen (+18 HP/s within 6 tiles)' : '战地野战医院：占领后全军步兵持续自愈 +6 HP/s（院区 6 格内三倍速 +18 HP/s）'}</span>`;
      if (e.type === 'bunker_civ') {
        const occ = e.garrison?.length || 0;
        const cap = BUILDINGS.bunker_civ.garrisonCap;
        const dk = keyLabel(binds, 'deploy');
        html += occ > 0
          ? `<br><span style="color:#7ef9ff">🏰 ${en ? `Garrisoned ${occ}/${cap} (+2.2 RNG · -35% DMG) · Press ${dk} to Evacuate` : `已驻守 ${occ}/${cap} 名步兵（射程 +2.2 · 减伤 35%）· 按 ${dk} 撤离`}</span>`
          : `<br><span style="color:#ffd866">🏰 ${en ? `Urban Bunker (0/${cap}): Right-click with Infantry to garrison` : `城市战术堡垒（0/${cap}）：选中步兵右键即可进驻控场`}</span>`;
        if (occ > 0 && e.side === this.world.localSide && !this.world.observing && !this.world.replaying) {
          const pax = buildPassengerChips(this.world, e, en);
          if (pax.length) {
            html += `<div class="sel-pax-chips">${pax.map(p => {
              const barCol = p.hpPct > 55 ? '#5ef29e' : p.hpPct > 28 ? '#ffd166' : '#ff6254';
              const vet = p.level > 0 ? `<em>★${p.level + 1}</em>` : '';
              return `<button type="button" class="sel-pax-chip" data-unload-entity="${e.id}" data-unload-idx="${p.index}" title="${en ? `Click to evacuate ${p.label} (${p.hpPct}% HP) individually` : `点击单独撤出 ${p.label}（${p.hpPct}% 血量）`}">${p.label}${vet} <span class="pax-exit">↗</span><i style="width:${p.hpPct}%;background:${barCol}"></i></button>`;
            }).join('')}</div>`;
          }
          html += `<div class="sel-prod-bar"><button type="button" class="sel-loop-btn on" data-deploy-id="${e.id}" title="${en ? 'Evacuate all garrisoned infantry immediately [D]' : '立即全员撤离掩体投入战斗 [D]'}">🏰 ${en ? `Evacuate (${occ}) [${dk}]` : `全员撤离 (${occ}) [${dk}]`}</button></div>`;
        }
      }
      if (e.type === 'hovercraft') {
        const used = cargoUsed(e);
        const cap = UNITS.hovercraft.transportCap;
        const dk = keyLabel(binds, 'deploy');
        html += `<br><span style="color:#7ef9ff">🚤 ${en ? `Amphibious Cargo ${used}/${cap}${used ? ` · Press ${dk} near shore to Unload` : ' · Right-click with ground units to board'}` : `两栖载员 ${used}/${cap}${used ? ` · 靠岸按 ${dk} 抢滩卸载` : ' · 选中地面部队右键登艇'}`}</span>`;
        if (e.side === this.world.localSide && !this.world.observing && !this.world.replaying) {
          const pax = buildPassengerChips(this.world, e, en);
          if (pax.length) {
            html += `<div class="sel-pax-chips">${pax.map(p => {
              const barCol = p.hpPct > 55 ? '#5ef29e' : p.hpPct > 28 ? '#ffd166' : '#ff6254';
              const vet = p.level > 0 ? `<em>★${p.level + 1}</em>` : '';
              return `<button type="button" class="sel-pax-chip" data-unload-entity="${e.id}" data-unload-idx="${p.index}" title="${en ? `Click to unload ${p.label} (${p.hpPct}% HP) individually near shore` : `点击近岸单独卸载 ${p.label}（${p.hpPct}% 血量）`}">${p.label}${vet} <span class="pax-exit">↗</span><i style="width:${p.hpPct}%;background:${barCol}"></i></button>`;
            }).join('')}</div>`;
          }
          const idleGuards = this.world.unitsOf(e.side).filter(u => u.weapon && u.id !== e.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length)).length;
          const unloadBtn = used > 0
            ? `<button type="button" class="sel-loop-btn on" data-deploy-id="${e.id}" title="${en ? 'Unload embarked troops onto nearby shore [D]' : '立即向近岸卸载全部载员 [D]'}">🚤 ${en ? `Unload (${e.cargo?.length || 0}) [${dk}]` : `抢滩卸载 (${e.cargo?.length || 0}) [${dk}]`}</button>`
            : '';
          const guardBtn = `<button type="button" class="sel-loop-btn${idleGuards > 0 ? ' on' : ''}" data-escort-vip="${e.id}"${idleGuards === 0 ? ' disabled' : ''} title="${en ? 'Assign up to 2 nearest idle combat units to escort this transport' : '立即派遣最近 2 支空闲作战单位护航登陆艇'}">🛡 ${en ? `Call Escort (${Math.min(2, idleGuards)})` : `呼叫护航 (${Math.min(2, idleGuards)})`}</button>`;
          html += `<div class="sel-prod-bar">${unloadBtn}${guardBtn}</div>`;
        }
      }
      if (e.type === 'flamer') html += `<br><span style="color:#ff944d">🔥 ${en ? 'Bunker Buster: Flame stream clears 2 enemy garrison troops per hit' : '清楼克星：喷射火焰无视掩体，每次直接清除 2 名敌方驻军'}</span>`;
      if (e.type === 'engineer') {
        const dk = keyLabel(binds, 'deploy');
        html += `<br><span style="color:#6df2ff">🔧 ${en ? `Field Repair: Right-click wounded vehicle (+24 HP/s free) or building (+35% patch) · Press ${dk} to lay 3 Stealth Mines ($200)` : `战地焊修：右键受损载具免费焊修（+24 HP/s）或建筑 +35% 紧急抢修 · 按 ${dk} 布设 3 枚潜伏反装甲雷场（$200）`}</span>`;
      }
      if (e.kind === 'building' && BUILDINGS[e.type].produces) {
        if ((e.type === 'barracks' || e.type === 'factory') && e.side === this.world.localSide) {
          const dk = keyLabel(binds, 'deploy');
          const ak = keyLabel(binds, 'attackmove');
          const loopLabel = e.repeatLoop
            ? (en ? `Loop ON [${dk}]` : `循环造兵 · 开 [${dk}]`)
            : (en ? `Loop OFF [${dk}]` : `循环造兵 · 关 [${dk}]`);
          const clearTip = en ? 'Click to clear rally point (spawn at default exit)' : '点击清除集结点（恢复默认出厂位置）';
          const rallyTag = e.rally?.followId != null
            ? `<button type="button" class="sel-rally-tag follow" data-clear-rally="${e.id}" title="${clearTip}">🚩 ${en ? 'Follow Unit' : '跟车增援'} ✕</button>`
            : e.rally?.oreRally
              ? `<button type="button" class="sel-rally-tag ore" data-clear-rally="${e.id}" title="${clearTip}">⛏ ${en ? 'Ore Rally' : '分矿集结'} ✕</button>`
              : e.rally?.attackMove
                ? `<button type="button" class="sel-rally-tag assault" data-clear-rally="${e.id}" title="${clearTip}">⚔ ${en ? 'Assault Rally' : '攻击集结'} ✕</button>`
                : (e.rally ? `<button type="button" class="sel-rally-tag" data-clear-rally="${e.id}" title="${clearTip}">⚑ ${en ? 'Move Rally' : '行军集结'} ✕</button>` : '');
          const holdBtn = (!e.poweredOff && ((e.queue?.length || 0) > 0 || e.prodPaused))
            ? `<button type="button" class="sel-loop-btn${e.prodPaused ? ' on' : ''}" data-hold-prod="${e.id}" title="${en ? 'Classic ON HOLD: freeze production progress without canceling queue or powering off' : '经典红警暂挂：冻结本产线生产进度，保留队列与进度不断电'}">${e.prodPaused ? (en ? '▶ Resume' : '▶ 恢复') : (en ? '⏸ Hold' : '⏸ 暂挂')}</button>`
            : '';
          html += `<div class="sel-prod-bar"><button type="button" class="sel-loop-btn${e.repeatLoop ? ' on' : ''}" data-loop-id="${e.id}" title="${en ? 'Toggle infinite auto-requeue when funded (excludes unique heroes)' : '资金充足时自动续排同款单位（不含唯一英雄）'}">🔁 ${loopLabel}</button>${holdBtn}${rallyTag}</div>`;
          html += `<div class="sel-multi-hint">${en ? `Right-click: Move Rally · ${ak}/Shift+Right-click: Attack-Move Rally` : `右键设行军集结 · ${ak}/Shift+右键设攻击集结`}</div>`;
        } else {
          if (e.side === this.world.localSide && !e.poweredOff && ((e.queue?.length || 0) > 0 || e.prodPaused)) {
            html += `<div class="sel-prod-bar"><button type="button" class="sel-loop-btn${e.prodPaused ? ' on' : ''}" data-hold-prod="${e.id}" title="${en ? 'Classic ON HOLD: pause build/research while preserving 100% progress' : '经典红警暂挂：暂停建造/研发并完整保留当前进度'}">${e.prodPaused ? (en ? '▶ Resume Queue' : '▶ 恢复建造') : (en ? '⏸ Hold Queue' : '⏸ 暂挂建造')}</button></div>`;
          }
          html += `<br>${en ? 'Right-click map to set rally point' : '右键地图设集结点'}`;
        }
      }
      if (e.kind === 'building' && e.poweredOff) {
        const drain = -(BUILDINGS[e.type]?.power || 0);
        const restoreHint = this.world.rift
          ? (en ? 'Click button below to Restore' : '点击下方按钮恢复供电')
          : (en ? 'Press U to Restore' : '按 U 恢复供电');
        html += `<br><span style="color:#ffbe4d">⏻ ${en ? `Powered Off (Saving +${drain}⚡) · ${restoreHint}` : `手动断电待机中（节电 +${drain}⚡）· ${restoreHint}`}</span>`;
      } else if (e.kind === 'building' && e.weapon && (this.world.power[e.side]?.low || e.stun > 0)) {
        html += `<br><span style="color:#ffbe4d">⚡ ${e.stun > 0 ? (en ? 'EMP Disabled — Weapon Offline' : 'EMP 瘫痪中 · 防御火力暂时离线') : (en ? 'Low Power — Defense Turret Offline!' : '电力不足 · 防御炮塔已停机！请速补电厂')}</span>`;
      }
      if (e.kind === 'building' && e.type !== 'yard' && e.side === this.world.localSide && (BUILDINGS[e.type]?.power || 0) < 0) {
        const drain = -BUILDINGS[e.type].power;
        const uKeyTag = this.world.rift ? '' : ' [U]';
        const pwrLbl = e.poweredOff
          ? (en ? `Restore Power (+${drain}⚡)${uKeyTag}` : `恢复供电${uKeyTag}`)
          : (en ? `Power OFF (Save ${drain}⚡)${uKeyTag}` : `断电节能 (-${drain}⚡)${uKeyTag}`);
        html += `<div class="sel-prod-bar"><button type="button" class="sel-pwr-btn${e.poweredOff ? ' off' : ''}" data-pwr-id="${e.id}" title="${en ? `Toggle selective building power to rescue low-power defenses${uKeyTag}` : `选择性切断建筑电力以紧急恢复前线防御塔供电${uKeyTag}`}">⏻ ${pwrLbl}</button></div>`;
      }
      if (e.kind === 'building' && e.weapon && e.side === this.world.localSide) {
        const ft = e.focusTargetId != null ? this.world.entities.get(e.focusTargetId) : null;
        if (ft && !ft.dead) {
          const ftName = locItemName(ft.type, this.world.defOf(ft).name);
          const sk = keyLabel(binds, 'stop');
          html += `<div class="sel-multi-hint" style="color:#ff8a7a">🎯 ${en ? `Focus-Fire Locked: ${ftName} · Press ${sk} to clear` : `已锁定集火：${ftName} · 按 ${sk} 取消`}</div>`;
        } else {
          html += `<div class="sel-multi-hint">${en ? 'Right-click an enemy to manually Focus-Fire' : '右键点击敌军可手动指定炮塔集火目标'}</div>`;
        }
      }
      if (e.kind === 'building') {
        const rk = keyLabel(binds, 'patrol');
        if (e.repairSelf && e.hp < e.maxHp) html += `${sep}<span class="vet">🔧 ${en ? 'Repairing' : '挂机维修中'}</span>`;
        else if (e.hp < e.maxHp) html += `${sep}<span style="color:var(--dim)">${en ? `Press ${rk} to Repair` : `按 ${rk} 挂机维修`}</span>`;
        if (e.type === 'yard' && !this.world.rift) {
          const dk = keyLabel(binds, 'deploy');
          html += `<div class="sel-multi-hint">${en ? `Press ${dk} to Pack into MCV (relocate base!)` : `按 ${dk} 打包为基地车（转移基地/躲核弹！）`}</div>`;
        }
      }
      const tabStSingle = computeTabSubgroupState(this.world, this.game.selection, this.input?._tabPool, en);
      if (tabStSingle) {
        html += `<div class="sel-tab-bar"><kbd>TAB</kbd>${tabStSingle.types.map(t =>
          `<button type="button" class="sel-tab-btn${t.active ? ' active' : ''}" data-tab-type="${t.type}">${t.label}×${t.count}</button>`,
        ).join('')}<button type="button" class="sel-tab-all" data-tab-restore="1" title="${en ? 'Restore full mixed army selection' : '一键还原完整混编部队'}">↩ ${en ? `All ${tabStSingle.poolCount}` : `全选 ${tabStSingle.poolCount}`}</button></div>`;
      }
      if (this._selSingleHtml !== html) {
        this._selSingleHtml = html;
        this.el.selinfo.innerHTML = html;
      }
      return;
    }
    this._selSingleHtml = '';
    const groups = new Map();
    let vet = 0, totalDps = 0, wounded = 0;
    for (const e of sel) {
      const rec = groups.get(e.type) || { type: e.type, name: locItemName(e.type, this.world.defOf(e).name), count: 0, hp: 0, maxHp: 0, vet: 0 };
      rec.count++;
      rec.hp += e.hp;
      rec.maxHp += e.maxHp;
      if ((e.level || 0) > 0) { rec.vet++; vet++; }
      if (e.hp <= e.maxHp * 0.5) wounded++;
      const st = computeEntityCombatStats(this.world, e);
      if (st?.dps) totalDps += st.dps;
      groups.set(e.type, rec);
    }
    const tiles = buildMicroTiles(this.world, sel, en, 16);
    const tileSig = tiles.map(t => `${t.id}:${Math.round(t.hpPct / 4)}:${t.vet}:${t.isMvp ? 1 : 0}`).join(',');
    const combatUnits = sel.filter(u => u.kind === 'unit' && u.weapon && u.side === this.world.localSide);
    const holdFireCnt = combatUnits.filter(u => u.holdFire).length;
    const bulkBlds = (!this.world.observing && !this.world.replaying) ? collectMultiBuildingActions(this.world, sel, en) : null;
    const bulkSig = bulkBlds ? bulkBlds.actions.map(a => `${a.kind}:${a.active ? 1 : 0}:${a.ids.length}`).join(',') : '';
    const tabStMulti = computeTabSubgroupState(this.world, this.game.selection, this.input?._tabPool, en);
    const tabSig = tabStMulti ? `${tabStMulti.activeType || ''}:${tabStMulti.poolCount}:${tabStMulti.types.map(t => `${t.type}${t.count}`).join(',')}` : '';
    const sig = [...groups.values()].map(g => `${g.type}:${g.count}:${Math.round(g.hp * 10 / Math.max(1, g.maxHp))}:${g.vet}`).join('|') + `|${totalDps}|${wounded}|${holdFireCnt}|${bulkSig}|${en}|${tileSig}|${tabSig}`;
    if (this._selMultiSig === sig) return;
    this._selMultiSig = sig;
    const woundedUnitIds = !bulkBlds ? collectWoundedUnitIds(this.world, this.game.selection, 0.5) : [];
    const woundBtn = !bulkBlds && wounded > 0
      ? `<button type="button" class="sel-wounded-btn" data-sel-wounded="1" title="${en ? 'Click: isolate wounded (<50% HP) · Right-click: Retreat wounded · Shift+Click: keep healthy' : '左键单选残血(<50%) · 右键全员撤修 · Shift+左键剔除残血'}">🔧 ${en ? `Wounded ×${wounded}` : `残血 ×${wounded}`}</button>`
        + (woundedUnitIds.length > 0 && !this.world.observing && !this.world.replaying
          ? `<button type="button" class="sel-wounded-btn" data-retreat-wounded="1" title="${en ? 'Peel & reverse-retreat wounded units [Alt+W] to Repair Bay / Hospital while healthy frontline stays selected' : '一键令编队内所有残血单位倒车撤修 [Alt+W]，同时保留健康主力继续作战'}">↩</button>`
          : '')
      : '';
    const holdFireBtn = combatUnits.length > 0 && !this.world.observing && !this.world.replaying
      ? `<button type="button" class="sel-loop-btn${holdFireCnt > 0 ? ' on' : ''}" data-holdfire-ids="${combatUnits.map(u => u.id).join(',')}" title="${en ? 'Toggle Squad Hold-Fire [Alt+H]: preserve stealth/ambush; manual right-click still fires' : '切换编队静默停火 [Alt+H]：防止潜行破隐，手动右键点名仍正常集火'}">${holdFireCnt > 0 ? '🔇' : '🔥'} ${holdFireCnt > 0 ? (en ? `Hold ${holdFireCnt}` : `停火 ${holdFireCnt}`) : (en ? 'Hold' : '停火')}</button>`
      : '';
    const headLabel = bulkBlds ? bulkBlds.header : (en ? `Squad ${sel.length}` : `编队 ${sel.length}`);
    const armyHead = `<div class="sel-army-head"><span>${headLabel}${totalDps > 0 ? ` · ⚔ ${totalDps}/s` : ''}</span><span style="display:inline-flex;gap:4px;align-items:center">${holdFireBtn}${woundBtn}</span></div>`;
    const bulkBarHtml = bulkBlds?.actions.length
      ? `<div class="sel-prod-bar">${bulkBlds.actions.map(a =>
          `<button type="button" class="sel-loop-btn${a.active ? ' on' : ''}" data-bulk-act="${a.kind}" data-bulk-ids="${a.ids.join(',')}" title="${a.tip}">${a.label}</button>`,
        ).join('')}</div>`
      : '';
    const tabBarHtml = tabStMulti
      ? `<div class="sel-tab-bar"><kbd>TAB</kbd>${tabStMulti.types.map(t =>
          `<button type="button" class="sel-tab-btn${t.active ? ' active' : ''}" data-tab-type="${t.type}">${t.label}×${t.count}</button>`,
        ).join('')}<button type="button" class="sel-tab-all" data-tab-restore="1" title="${en ? 'Restore full mixed army selection' : '一键还原完整混编部队'}">↩ ${en ? `All ${tabStMulti.poolCount}` : `全选 ${tabStMulti.poolCount}`}</button></div>`
      : '';
    const pills = [...groups.values()].map(g => {
      const pct = Math.max(4, Math.min(100, Math.round(g.hp * 100 / Math.max(1, g.maxHp))));
      const col = pct > 55 ? '#65e69a' : pct > 28 ? '#ffd866' : '#ff6b62';
      return `<button type="button" class="sel-pill" data-utype="${g.type}" title="${en ? 'Click to isolate · Shift+Click to remove' : '点击单独选中 · Shift+点击剔除'}"><span class="sp-n">${g.name}${g.vet ? '<em>★</em>' : ''}</span><b>×${g.count}</b><i style="width:${pct}%;background:${col}"></i></button>`;
    }).join('');
    const microHtml = tiles.length
      ? `<div class="sel-micro-grid">${tiles.map(t =>
          `<button type="button" class="sel-micro-tile tone-${t.tone}${t.isHero || t.isMvp ? ' hero' : ''}" data-uid="${t.id}" title="${t.title}"><span class="smt-tag">${t.shortTag}${t.isMvp ? '<em>👑</em>' : (t.vet ? `<em>${t.vet >= 2 ? '✦' : '★'}</em>` : '')}</span><span class="smt-bar"><i style="width:${t.hpPct}%"></i></span></button>`,
        ).join('')}</div>`
      : '';
    const hint = bulkBlds
      ? `<div class="sel-multi-hint">${en ? 'Click tile select · Right-click damaged tile Repair · Right-click map Rally/Focus' : '左键微操格单选 · 右键受损建筑格挂机维修 · 右键地图统一集结/集火'}</div>`
      : `<div class="sel-multi-hint">${en ? 'Click tile select · Right-click tile Retreat-Repair · Shift drop' : '左键微操格单选 · 右键残血格秒撤修 · Shift 剔除'}${vet ? ` · <span class="vet">★ ${vet}</span>` : ''}</div>`;
    this.el.selinfo.innerHTML = `${armyHead}${bulkBarHtml}${tabBarHtml}<div class="sel-pills">${pills}</div>${microHtml}${hint}`;
  }

  // PR #18 + V136 1–9 战术编队徽章栏（实时血条 + 受击红闪预警 + 产线忙闲圆点；单击选中，Shift+单击合并选中，双击跳镜头，右键清空）
  updateGroupBar() {
    const bar = this.el.groupBar;
    if (!bar) return;
    const w = this.world;
    const show = !w.observing && !w.winner && !w.rift;
    if (!show) { bar.hidden = true; return; }
    const groups = this.input?.groups || {};
    const activeEntries = computeControlGroupSummary(w, groups, this.game.selection, w.localSide);
    const liveKeys = new Set(activeEntries.map(g => g.k));
    for (let i = 1; i <= 9; i++) {
      const k = String(i);
      if (groups[k] && !liveKeys.has(k)) delete groups[k];
    }
    for (const g of activeEntries) groups[g.k] = g.ids;
    const wasVisible = !bar.hidden;
    bar.hidden = activeEntries.length === 0;
    if (bar.hidden) {
      if (wasVisible) {
        this.hideTip?.();
        if (this.game.hoverHudIds?.size) this.game.hoverHudIds = new Set();
      }
      return;
    }
    const en = isEn();
    const sig = activeEntries.map(g => `${g.k}:${g.count}:${Math.round(g.hpPct / 5)}:${g.selMatch ? 1 : 0}:${g.underFire ? 1 : 0}:${g.allHoldFire ? 1 : 0}:${g.prodState || ''}:${g.icon}`).join('|') + `|${en ? 1 : 0}`;
    if (sig === this.lastGroupKey) return;
    this.lastGroupKey = sig;
    bar.innerHTML = activeEntries.map(g => {
      const hpCls = g.hpPct <= 30 ? ' low' : g.hpPct <= 65 ? ' mid' : '';
      const statusCls = `${g.underFire ? ' under-fire' : ''}${g.prodState ? ` prod-${g.prodState}` : ''}`;
      const fireTag = g.underFire ? (en ? ' · ⚠ UNDER FIRE!' : ' · ⚠ 正在受击！') : '';
      const holdFireTag = g.allHoldFire ? (en ? ' · 🔇 Hold-Fire' : ' · 🔇 静默停火') : '';
      const prodTag = g.prodState === 'busy' ? (en ? ' · Producing' : ' · 生产中')
        : g.prodState === 'hold' ? (en ? ' · ⏸ On Hold' : ' · ⏸ 暂挂中')
        : g.prodState === 'idle' ? (en ? ' · Idle' : ' · 产线空闲')
        : g.prodState === 'offline' ? (en ? ' · Powered Off' : ' · 已断电') : '';
      const tip = en
        ? `Group ${g.k}: ${g.leadName} ×${g.count}${prodTag}${holdFireTag}${fireTag} (Click select · Shift+Click combine · Double-click focus · Right-click clear)`
        : `第 ${g.k} 编队：${g.leadName} 等 ×${g.count}${prodTag}${holdFireTag}${fireTag}（单击选中 · Shift+单击合并 · 双击定位 · 右键清除）`;
      const alertEl = g.underFire ? `<span class="grp-alert" aria-hidden="true">⚠</span>` : '';
      const holdEl = g.allHoldFire && !g.underFire ? `<span class="grp-hold" aria-hidden="true" style="font-size:10px;opacity:.9">🔇</span>` : '';
      const dotEl = g.prodState ? `<i class="grp-dot ${g.prodState}" aria-hidden="true"></i>` : '';
      return `<button type="button" class="grp-pill${g.selMatch ? ' active' : ''}${statusCls}" data-group="${g.k}" aria-label="${tip}">` +
        `<kbd>${g.k}</kbd><span>${g.icon}</span><span class="grp-cnt">×${g.count}</span>${dotEl}${holdEl}${alertEl}` +
        `<span class="grp-hp${hpCls}"><i style="width:${g.hpPct}%"></i></span></button>`;
    }).join('');
    for (const btn of bar.querySelectorAll('.grp-pill[data-group]')) {
      const k = btn.dataset.group;
      btn.onclick = ev => {
        this.game.userPlay = true;
        if (ev?.shiftKey && this.input.groups?.[k]?.length) {
          for (const id of this.input.groups[k]) {
            const e = w.entities.get(id);
            if (e && !e.dead && e.side === w.localSide) this.game.selection.add(id);
          }
          this.input.sound?.play?.({ type: 'select' });
          this.input.updateCursorState?.();
        } else {
          this.input.selectControlGroup(k, false);
        }
        this.lastGroupKey = '';
        this.updateGroupBar();
      };
      btn.ondblclick = () => { this.game.userPlay = true; this.input.selectControlGroup(k, true); };
      btn.oncontextmenu = ev => {
        ev.preventDefault();
        delete this.input.groups[k];
        this.lastGroupKey = '';
        this.hideTip?.();
        if (this.game.hoverHudIds?.size) this.game.hoverHudIds = new Set();
        this.updateGroupBar();
      };
    }
  }

  updateDock() {
    const dock = this.el.cmdDock;
    if (!dock) return;
    const w = this.world;
    const en = isEn();
    const binds = this.game.keybinds || DEFAULT_KEYBINDS;
    const K = act => keyLabel(binds, act);
    dock.hidden = !!w.rift || !!w.observing || !!w.winner;
    if (dock.hidden) {
      if (this.el.tacticalPicker) this.el.tacticalPicker.hidden = true;
      return;
    }
    const me = w.localSide;
    const sel = [...this.game.selection].map(id => w.entities.get(id)).filter(e => e && !e.dead);
    const units = sel.filter(e => e.kind === 'unit' && e.side === me);
    const bld = sel.find(e => e.kind === 'building' && e.side === me);
    const hpFill = this.el.dockHpBar?.firstElementChild;
    if (sel.length === 1) {
      const e = sel[0];
      const pct = Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100));
      const { title, meta } = formatDockSingleStatus(w, e, en);
      if (this.el.dockUnit) { this.el.dockUnit.textContent = title; this.el.dockUnit.title = title; }
      if (this.el.dockMeta) { this.el.dockMeta.textContent = meta; this.el.dockMeta.title = meta; }
      if (hpFill) hpFill.style.width = `${pct}%`;
    } else if (sel.length > 1) {
      const { title, meta, hpPct } = formatDockMultiStatus(w, sel, en);
      if (this.el.dockUnit) { this.el.dockUnit.textContent = title; this.el.dockUnit.title = title; }
      if (this.el.dockMeta) { this.el.dockMeta.textContent = meta; this.el.dockMeta.title = meta; }
      if (hpFill) hpFill.style.width = `${hpPct}%`;
    } else {
      const armed = w.unitsOf(me).filter(u => u.weapon).length;
      const idle = w.unitsOf(me).filter(u => u.weapon && (!u.order || u.order.type === 'idle')).length;
      if (this.el.dockUnit) this.el.dockUnit.textContent = en ? 'COMMAND HQ' : '战术指挥部';
      if (this.el.dockMeta) this.el.dockMeta.textContent = en
        ? `Forces ${armed} · Idle ${idle} · [${K('idle')}] Rally`
        : `作战部队 ${armed} · 空闲 ${idle} · 按 ${K('idle')} 集结`;
      if (hpFill) hpFill.style.width = '100%';
    }
    const b = this.dockBtns;
    const hasCombat = units.some(u => u.weapon);
    const hasProd = sel.some(e => e.kind === 'building' && e.side === me && BUILDINGS[e.type]?.produces);
    if (b.attackmove) {
      b.attackmove.disabled = !units.length && !hasProd;
      b.attackmove.classList.toggle('active', !!this.input.attackMove);
    }
    if (b.patrol) {
      b.patrol.disabled = !units.some(u => u.type !== 'harvester');
      b.patrol.classList.toggle('active', !!this.input.patrolMode);
    }
    if (b.hold) {
      const allHold = units.length > 0 && units.every(u => u.order?.type === 'hold');
      const allGuard = units.length > 0 && units.every(u => u.order?.type === 'guard');
      b.hold.disabled = !units.length;
      b.hold.classList.toggle('active', allHold || allGuard);
      if (this.el.dockHoldLabel) this.el.dockHoldLabel.innerHTML = `${allHold ? (en ? 'GUARD' : '警戒') : (en ? 'HOLD' : '固守')}<kbd>${K('hold')}</kbd>`;
    }
    if (b.stop) {
      const hasTurretLock = sel.some(e => e.kind === 'building' && e.side === me && e.focusTargetId != null);
      b.stop.disabled = !units.length && !hasTurretLock;
    }
    if (b.idle) {
      const idleN = w.unitsOf(me).filter(u => u.weapon && (!u.order || u.order.type === 'idle')).length;
      b.idle.disabled = !idleN;
      b.idle.classList.toggle('active', idleN > 0 && !hasCombat);
    }
    if (b.reverse) {
      const hasArmor = units.some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
      b.reverse.disabled = !hasArmor;
      b.reverse.classList.toggle('active', !!this.input.reverseMode);
    }
    if (b.smoke) {
      const smokeUnits = units.filter(canUseSmoke);
      const ready = smokeUnits.some(u => !(u.smokeCd > 0) && !(u.stun > 0));
      b.smoke.disabled = !smokeUnits.length || !ready;
      b.smoke.classList.toggle('active', ready);
      if (this.el.dockProToggle) {
        const proActive = !!(this.input.reverseMode || this.input.patrolMode || this.input.forceFireMode);
        this.el.dockProToggle.classList.toggle('active', !this.proHud && proActive);
      }
      if (this.el.dockSmokeLabel) {
        if (smokeUnits.length && !ready) {
          const minCd = Math.ceil(Math.min(...smokeUnits.map(u => u.smokeCd || 0)) / TICK_RATE);
          this.el.dockSmokeLabel.innerHTML = `${minCd}s<kbd>Z</kbd>`;
        } else {
          this.el.dockSmokeLabel.innerHTML = `${en ? 'SMOKE' : '烟幕'}<kbd>Z</kbd>`;
        }
      }
    }
    if (b.scatter) {
      b.scatter.disabled = !units.length;
    }
    if (b.forceFire) {
      const canBombard = units.some(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
      b.forceFire.disabled = !canBombard;
      b.forceFire.classList.toggle('active', !!this.input.forceFireMode);
    }
    if (b.context && this.el.dockCtxLabel) {
      const mcv = units.find(u => u.type === 'mcv');
      const siegeUnit = units.find(u => UNIT_SKILLS.siege.units.includes(u.type));
      const loadedTransport = units.find(u => u.cargo?.length > 0);
      const occupiedBunker = bld && bld.garrison?.length > 0;
      const mineEng = units.find(u => UNITS[u.type]?.capture);
      const loadedHarv = units.find(u => u.type === 'harvester' && (u.load || 0) > 0);
      const loopBld = bld && (bld.type === 'barracks' || bld.type === 'factory') ? bld : null;
      const packYard = bld && bld.type === 'yard' && !w.rift ? bld : null;
      b.context.classList.remove('active', 'danger');
      if (mcv) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'DEPLOY' : '展开'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.add('active');
      } else if (loadedTransport) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'UNLOAD' : '卸载'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.add('active');
      } else if (occupiedBunker) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'EVAC' : '撤离'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.add('active');
      } else if (siegeUnit) {
        this.el.dockCtxLabel.innerHTML = `${siegeUnit.sieged ? (en ? 'PACK' : '收起') : (en ? 'SIEGE' : '架设')}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.toggle('active', !!siegeUnit.sieged);
      } else if (mineEng) {
        const cdSec = mineEng.mineCd > 0 ? Math.ceil(mineEng.mineCd / TICK_RATE) : 0;
        this.el.dockCtxLabel.innerHTML = cdSec
          ? `${en ? `MINES ${cdSec}s` : `布雷 ${cdSec}s`}`
          : `${en ? 'MINES' : '布雷'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.toggle('active', !cdSec);
      } else if (loadedHarv) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'UNLOAD' : '卸矿'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.add('active');
      } else if (bld && bld.hp < bld.maxHp) {
        this.el.dockCtxLabel.innerHTML = `${bld.repairSelf ? (en ? 'STOP' : '停修') : (en ? 'REPAIR' : '自修')}<kbd>${K('patrol')}</kbd>`;
        b.context.classList.toggle('active', !!bld.repairSelf);
      } else if (bld && bld.poweredOff) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'POWER ON' : '复电'}<kbd>U</kbd>`;
        b.context.classList.add('active');
      } else if (sel.some(e => e.kind === 'building' && e.side === me && e.prodPaused && !e.poweredOff && (e.queue?.length || 0) > 0)) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'RESUME' : '恢复'}<kbd>Alt+P</kbd>`;
        b.context.classList.add('active');
      } else if (loopBld) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'LOOP' : '循环'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.toggle('active', !!loopBld.repeatLoop);
      } else if (packYard) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'PACK MCV' : '打包基地'}<kbd>${K('deploy')}</kbd>`;
        b.context.classList.add('active');
      } else if (bld && !BUILDINGS[bld.type]?.neutral) {
        this.el.dockCtxLabel.innerHTML = `${en ? 'SELL' : '变卖'}<kbd>${K('sell')}</kbd>`;
        b.context.classList.add('danger');
      } else {
        this.el.dockCtxLabel.innerHTML = `${en ? 'BASE' : '基地'}<kbd>${K('home')}</kbd>`;
      }
    }
    // 终极英雄单位主动技能按钮（仅选中泰坦/天启/航母时闪耀浮现）
    const skillBtn = this.el.unitSkillBtn;
    if (skillBtn) {
      const heroUnits = units.filter(u => HERO_SKILLS[u.type]);
      const hero = heroUnits.find(u => !(u.skillCd > 0) && !(u.stun > 0)) || heroUnits[0];
      skillBtn.hidden = !hero;
      if (!hero && this.game.hoverHeroSkill) {
        this.game.hoverHeroSkill = false;
        this.hideTip?.();
      }
      if (hero) {
        const spec = locHeroSkill(hero.type, HERO_SKILLS[hero.type]);
        const cd = hero.skillCd || 0;
        const pct = cd <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cd / spec.cooldown) * 100));
        const ready = cd <= 0 && !(hero.stun > 0) && !this.game.paused;
        skillBtn.classList.toggle('ready', ready);
        skillBtn.classList.toggle('is-red', hero.type === 'apoc' || hero.type === 'kirov' || hero.type === 'volkov');
        skillBtn.classList.toggle('is-amber', hero.type === 'carrier');
        skillBtn.disabled = this.game.paused || !!w.winner || !ready;
        skillBtn.style.setProperty('--cd', `${pct.toFixed(1)}%`);
        skillBtn.removeAttribute?.('title');
        skillBtn.setAttribute?.('aria-label', `${spec.name} (${K('heroSkill')})`);
        if (this.el.unitSkillName) this.el.unitSkillName.textContent = en ? spec.name : (HERO_SKILLS[hero.type].shortName || spec.name);
        if (this.el.unitSkillState) {
          this.el.unitSkillState.textContent = hero.juggernaut > 0 ? (en ? 'ACTIVE!' : '冲锋中!')
            : hero.stun > 0 ? (en ? 'STUN' : '瘫痪')
            : cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : (en ? 'READY' : '就绪');
        }
      }
    }
    // M5 指挥官支援技能槽实时刷新
    const powers = factionPowers(w.sides[me].faction);
    const isRed = w.sides[me].faction === 'enemy';
    powers.forEach((rawPower, idx) => {
      const power = locPower(rawPower);
      const btn = this.el.powerBtns?.[idx];
      if (!btn) return;
      const status = canCastPower(w, me, power.id);
      const cd = w.powerCd?.[me]?.[power.id] ?? 0;
      const pct = cd <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cd / power.cooldown) * 100));
      const aiming = this.game.powerTarget === power.id;
      btn.classList.toggle('is-red', isRed);
      btn.classList.toggle('ready', status.ok && !this.game.paused);
      btn.classList.toggle('on', aiming);
      btn.disabled = this.game.paused || !!w.winner || (!status.ok && !aiming);
      btn.style.setProperty('--cd', `${pct.toFixed(1)}%`);
      btn.removeAttribute?.('title');
      btn.setAttribute?.('aria-label', `${power.name} (${power.hotkey})`);
      if (this.el.powerNames?.[idx]) this.el.powerNames[idx].textContent = power.name;
      if (this.el.powerStates?.[idx]) {
        this.el.powerStates[idx].textContent = aiming ? (en ? 'AIM' : '选目标') : cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : (en ? 'READY' : '就绪');
      }
    });
    // PR #15 战术狂热爆发键 & 战中战术三选一浮层实时刷新
    const rw = w.rewards;
    if (this.el.surgeBtn && rw) {
      const activeLeft = Math.max(0, rw.surgeActiveUntil - w.tickCount);
      const pct = Math.min(100, Math.floor(rw.surge || 0));
      const ready = pct >= 100 && !this.game.paused && !w.winner;
      this.el.surgeBtn.style.setProperty('--surge', `${activeLeft > 0 ? 100 : pct}%`);
      this.el.surgeBtn.classList.toggle('ready', ready && activeLeft <= 0);
      this.el.surgeBtn.classList.toggle('active', activeLeft > 0);
      this.el.surgeBtn.disabled = this.game.paused || !!w.winner || (!ready && activeLeft <= 0);
      if (this.el.surgeState) {
        this.el.surgeState.textContent = activeLeft > 0 ? `${en ? 'SURGE ' : '狂热 '}${Math.ceil(activeLeft / TICK_RATE)}s`
          : pct >= 100 ? (en ? 'READY!' : '就绪!') : `${pct}%`;
      }
    }
    // V208 侧栏子阵营专属战地主动协议条刷新
    if (this.el.doctrineWrap && this.el.doctrineBtn) {
      const docSt = (!w.observing && !w.replaying && !w.rift) ? getDoctrineProtocol(w, me) : null;
      const wasShown = !this.el.doctrineWrap.hidden;
      this.el.doctrineWrap.hidden = !docSt;
      if (!docSt && wasShown) this.hideTip?.();
      if (docSt) {
        const { spec, cdTicks, activeTicks, ready } = docSt;
        const pct = cdTicks <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cdTicks / spec.cooldown) * 100));
        this.el.doctrineBtn.style.setProperty('--doc-pct', `${activeTicks > 0 ? 100 : pct.toFixed(1)}%`);
        this.el.doctrineBtn.classList.toggle('is-red', isRed);
        this.el.doctrineBtn.classList.toggle('ready', ready && activeTicks <= 0 && !this.game.paused);
        this.el.doctrineBtn.classList.toggle('active', activeTicks > 0);
        this.el.doctrineBtn.disabled = this.game.paused || !!w.winner || (!ready && activeTicks <= 0);
        if (this.el.doctrineIcon) this.el.doctrineIcon.textContent = spec.icon;
        if (this.el.doctrineLabel) this.el.doctrineLabel.textContent = en ? spec.shortEn : spec.shortZh;
        if (this.el.doctrineCd) {
          this.el.doctrineCd.textContent = activeTicks > 0 ? `${Math.ceil(activeTicks / TICK_RATE)}s`
            : ready ? (en ? 'READY!' : '就绪!') : `${Math.ceil(cdTicks / TICK_RATE)}s`;
        }
      }
    }
    const tp = this.el.tacticalPicker;
    if (tp && rw) {
      const pending = !w.winner && !w.observing && !w.replaying ? rw.pendingChoice : null;
      tp.hidden = !pending;
      const key = pending ? `${en ? 'e' : 'z'}:${pending.title}:${pending.options.map(o => o.id).join(',')}` : '';
      if (key !== this.lastChoiceKey) {
        this.lastChoiceKey = key;
        if (pending) {
          tp.innerHTML = `<div class="tp-head"><b>${locText(pending.title)}</b><small>${locText(pending.subtitle)}</small></div><div class="tp-cards">`
            + pending.options.map((rawOpt, idx) => {
              const opt = locSurvivalPerk(rawOpt);
              return `<button type="button" class="tp-card tone-${opt.tone || 'cyan'}${opt.core ? ' is-core' : ''}" data-choice="${opt.id}"><kbd>F${idx + 5}</kbd><span>${opt.tag}</span><strong>${opt.name}</strong><p>${opt.desc}</p></button>`;
            }).join('') + '</div>';
          for (const btn of tp.querySelectorAll('.tp-card[data-choice]')) {
            btn.onclick = () => {
              this.game.userPlay = true;
              this.world.issueCommand(this.world.localSide, { type: 'pickChoice', id: btn.dataset.choice });
              this.updateDock();
            };
          }
          // V56：底部已完整展示带 F5/F6/F7 热键的 3 选 1 战术卡时，不再在左上角敌方电台里重复塞 2 个阉割版按钮，避免新手困惑
          if (this.el.evaChoices) {
            this.el.evaChoices.hidden = true;
            this.el.evaChoices.innerHTML = '';
          }
        } else {
          tp.innerHTML = '';
          if (this.el.evaChoices) { this.el.evaChoices.hidden = true; this.el.evaChoices.innerHTML = ''; }
        }
      }
      // V56：三选一浮层弹出时自动让位隐藏左下角新手特训卡，彻底杜绝 45×132px 重叠遮字；选完自动恢复
      const obCard = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
      if (obCard && this.game?.onboarding?.active) {
        obCard.hidden = !!pending;
      }
    }
  }

  // V47 顶栏动态实时战区反制建议一键胶囊（严守迷雾，零 DOM 抖动）
  updateCounterAdvisor() {
    const el = this.el.advisorPill;
    if (!el) return;
    const adv = computeCounterAdvisor(this.world, this.world.localSide, { en: isEn() });
    el.hidden = !adv;
    if (!adv) { this._advSig = ''; return; }
    const actKey = adv.action ? `${adv.action.type || ''}:${adv.action.item || ''}:${adv.action.id ?? ''}` : '';
    const sig = `${adv.id}:${adv.text}:${adv.cta}:${adv.canAfford}:${actKey}`;
    if (sig === this._advSig) return;
    this._advSig = sig;
    el.className = `tone-${adv.tone || 'amber'}${adv.canAfford ? '' : ' cant-afford'}`;
    el.innerHTML = `<span>${adv.icon} ${adv.text}</span><em>${adv.cta}</em>`;
    this._lastAdv = adv;
    el.onmouseover = () => {
      const cur = this._lastAdv;
      if (!cur) return;
      if (cur.focusPt) this.game.hoverCoordBeacon = cur.focusPt;
      if (cur.highlightIds?.length) this.game.hoverHudIds = new Set(cur.highlightIds);
    };
    el.onmouseleave = () => {
      this.game.hoverCoordBeacon = null;
      if (this._lastAdv?.highlightIds?.length) this.game.hoverHudIds = null;
    };
    el.onclick = () => {
      this.game.userPlay = true;
      this.game.hoverCoordBeacon = null;
      if (adv.highlightIds?.length) this.game.hoverHudIds = null;
      const ok = this.world.issueCommand(this.world.localSide, adv.action);
      if (ok) this.sound?.play?.({ type: 'select' });
      else this.sound?.play?.({ type: 'error' });
      this._advSig = '';
      this.update();
    };
  }

  // V47/V51 0.25x 战术子弹时间 & 智能后勤副官顶栏按钮同步
  updateSlowMoHud() {
    const en = isEn();
    const on = !!this.game.tacticalSlow && !this.game.isLan && !this.world.observing && !this.world.replaying && !this.world.winner;
    if (this.el.slowMoBtn) {
      this.el.slowMoBtn.hidden = !!this.game.isLan || !!this.world.observing || !!this.world.replaying;
      this.el.slowMoBtn.classList.toggle('active', on);
      this.el.slowMoBtn.setAttribute('aria-pressed', String(on));
    }
    if (this.el.autoMacroBtn) {
      const hideMacro = !!this.world.rift || !!this.world.observing || !!this.world.replaying;
      this.el.autoMacroBtn.hidden = hideMacro;
      if (!hideMacro) {
        const autoOn = !!this.world.autoMacro?.[this.world.localSide];
        this.el.autoMacroBtn.classList.toggle('active', autoOn);
        this.el.autoMacroBtn.setAttribute('aria-pressed', String(autoOn));
        this.el.autoMacroBtn.textContent = en ? (autoOn ? '⚙ AUTO' : 'AUTO') : (autoOn ? '⚙ 副官' : '副官');
        if (!this._autoMacroBound) {
          this._autoMacroBound = true;
          this.el.autoMacroBtn.onclick = () => {
            if (this.world.winner || this.world.observing || this.world.replaying) return;
            const cur = !!this.world.autoMacro?.[this.world.localSide];
            this.world.issueCommand(this.world.localSide, { type: 'setAutoMacro', enabled: !cur });
            this.updateSlowMoHud();
          };
        }
      }
    }
    if (this.el.slowMoBanner) this.el.slowMoBanner.hidden = !on;
    if (typeof document !== 'undefined') document.body?.classList?.toggle('tactical-slow', on);
  }

  // PR #36 右上角可交互战场态势警报胶囊刷新（签名缓存防 DOM 抖动，点击可靠）
  updateAlertStrip() {
    const el = this.el.alertStrip;
    if (!el) return;
    const alerts = collectTacticalAlerts(this.world, isEn());
    el.hidden = !alerts.length;
    if (!alerts.length) {
      if (this._alertSig !== '') { this._alertSig = ''; el.innerHTML = ''; }
      else if (el.innerHTML) { el.innerHTML = ''; }
      return;
    }
    const sig = alerts.map(a => `${a.kind}:${a.label}:${a.count ?? ''}:${a.canShed ? 1 : 0}:${a.id ?? ''}:${a.item ?? ''}:${a.x != null ? Math.round(a.x) : ''}:${a.y != null ? Math.round(a.y) : ''}`).join('|');
    if (this._alertSig === sig) return;
    this._alertSig = sig;
    const en = isEn();
    const ICONS = {
      incomingStrike: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/><path stroke="currentColor" stroke-width="1.5" d="M8 0.5v2.5M8 13v2.5M0.5 8H3M13 8h2.5"/></svg>',
      airThreat: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.5 14.5 13H1.5L8 1.5zm-.8 4v3.8h1.6V5.5H7.2zm0 4.8v1.6h1.6v-1.6H7.2z"/></svg>',
      harvDanger: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.5 14.5 8 8 14.5 1.5 8 8 1.5zm-.8 3.2v4.1h1.6V4.7H7.2zm0 5.1v1.6h1.6V9.8H7.2z"/></svg>',
      superReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.2a6.8 6.8 0 1 0 0 13.6A6.8 6.8 0 0 0 8 1.2zm0 2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zm0 2.3L5.6 8.6h2L6.8 11l3.6-3.3h-2L9.2 5.5z"/></svg>',
      surgeReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1.2C6.4 3.4 4.8 6 4.8 8.8c0 2.7 1.8 5 4.4 5.7-1.1-1.3-1.2-2.9-.2-4.2.9 1.2 1.8 2 1.8 3.6 1.7-1.1 2.7-3 2.7-5.2 0-2.8-1.6-5.3-4.1-7.5z"/></svg>',
      protocolReady: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1 10.6 5.4 15 8l-4.4 2.6L8 15l-2.6-4.4L1 8l4.4-2.6L8 1z"/></svg>',
      lowPower: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3 9h4.2L6.6 15 13 7H8.8L9.4 1z"/></svg>',
      idleHarv: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 2 13.5 8 8 14 2.5 8 8 2zm0 3.2L5.2 8 8 10.8 10.8 8 8 5.2z"/></svg>',
      supplyCrate: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2.5 4.2 8 1.5l5.5 2.7v7.6L8 14.5l-5.5-2.7V4.2zm1.5.9v5.6L7.3 12.4V6.8L4 5.1zm8 0L8.7 6.8v5.6l3.3-1.7V5.1z"/></svg>',
      readyBuild: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 13V6l6-4 6 4v7H9.8V9.2H6.2V13H2z"/></svg>',
      prodOnHold: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3.4" height="11" rx="0.8" fill="currentColor"/><rect x="9.1" y="2.5" width="3.4" height="11" rx="0.8" fill="currentColor"/></svg>',
      idleProd: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M7 1h2l.5 2a5.2 5.2 0 0 1 1.5.6l1.7-1.1 1.4 1.4-1.1 1.7c.3.5.5 1 .6 1.5l2 .5v2l-2 .5a5.2 5.2 0 0 1-.6 1.5l1.1 1.7-1.4 1.4-1.7-1.1c-.5.3-1 .5-1.5.6L9 15H7l-.5-2a5.2 5.2 0 0 1-1.5-.6l-1.7 1.1-1.4-1.4 1.1-1.7a5.2 5.2 0 0 1-.6-1.5L.5 9V7l2-.5c.1-.5.3-1 .6-1.5L2 3.3l1.4-1.4L5 3c.5-.3 1-.5 1.5-.6L7 1zm1 4.5A2.5 2.5 0 1 0 8 10.5 2.5 2.5 0 0 0 8 5.5z"/></svg>',
    };
    el.innerHTML = alerts.map(a => {
      const actPill = a.kind === 'lowPower' && a.canShed
        ? `<span class="t-alert-act" data-al-act="shedPower" title="${en ? 'Emergency load-shed non-defense buildings to restore turrets [Alt+U]' : '紧急关停非防御耗电建筑，立即恢复前线防御塔电力 [Alt+U]'}">${en ? '⚡ SHED' : '⚡ 减载'}</span>`
        : a.kind === 'harvDanger' && a.id != null
          ? `<span class="t-alert-act" data-al-act="escortHarv" data-hid="${a.id}" title="${en ? 'Dispatch nearest 2 idle combat units to escort this Harvester' : '立即派遣最近 2 支空闲战力护航遇袭采矿车'}">${en ? '🛡 ESCORT' : '🛡 护航'}</span>`
          : a.kind === 'prodOnHold'
            ? `<span class="t-alert-act" data-al-act="resumeHold" title="${en ? 'Resume all ON HOLD production queues immediately' : '一键恢复所有暂挂生产线的排队进度'}">${en ? '▶ RESUME' : '▶ 恢复'}</span>`
            : a.kind === 'idleHarv'
              ? `<span class="t-alert-act" data-al-act="resumeMine" title="${en ? 'Dispatch all idle Harvesters to nearest safe ore veins without leaving combat' : '不切离前线视角，一键派所有闲置采矿车恢复安全采矿'}">${en ? '⛏ MINE' : '⛏ 采矿'}</span>`
              : a.kind === 'superReady'
                ? `<span class="t-alert-act" data-al-act="armSuper" title="${en ? 'Enter Superweapon targeting mode immediately' : '立即进入超级武器瞄准发射模式'}">${a.isNuke ? (en ? '☢ ARM' : '☢ 瞄准') : (en ? '⚡ ARM' : '⚡ 瞄准')}</span>`
                : a.kind === 'surgeReady'
                  ? `<span class="t-alert-act" data-al-act="triggerSurge" title="${en ? 'Trigger Tactical Surge army-wide overclock immediately [T]' : '立即触发全军战术狂热超频爆发 [T]'}">${en ? '🔥 SURGE' : '🔥 爆发'}</span>`
                  : a.kind === 'protocolReady'
                    ? `<span class="t-alert-act" data-al-act="castProtocol" title="${en ? 'Cast Sub-Faction Field Protocol immediately [Alt+Q]' : '立即释放子阵营王牌战术协议 [Alt+Q]'}">${a.icon || '⚡'} ${en ? 'CAST' : '释放'}</span>`
                    : a.kind === 'incomingStrike' && a.atRisk > 0
                  ? `<span class="t-alert-act" data-al-act="evadeStrike" data-sx="${a.x.toFixed(1)}" data-sy="${a.y.toFixed(1)}" data-sr="${a.r.toFixed(1)}" title="${en ? 'Radially scatter all friendly units out of superweapon blast zone immediately' : '立即将爆心半径内全部友军向外径向紧急疏散'}">${en ? '💨 EVADE' : '💨 疏散'}</span>`
                  : '';
      return `<button type="button" class="t-alert ${a.tone}" data-kind="${a.kind}"${a.id != null ? ` data-id="${a.id}"` : ''}${a.tab ? ` data-tab="${a.tab}"` : ''}${a.x != null ? ` data-x="${a.x.toFixed(1)}" data-y="${a.y.toFixed(1)}"` : ''}><span class="t-alert-ico">${ICONS[a.kind] || ''}</span><b>${a.label}</b><small>${a.sub}</small>${actPill}</button>`;
    }).join('');
  }

  // PR #37 悬停目标即时战术侦察卡片刷新（单选已展示同实体或三选一浮层展开时自动避让隐藏，签名缓存零抖动）
  updateHoverCard() {
    const el = this.el.hoverCard;
    if (!el) return;
    const pickerOpen = !!(this.el.tacticalPicker && !this.el.tacticalPicker.hidden)
      || !!(this.el.modulePicker && !this.el.modulePicker.hidden);
    if (pickerOpen) {
      el.hidden = true;
      this._hoverSig = '';
      return;
    }
    const hid = this.game.hoverId;
    const redundant = hid != null && this.game.selection.size === 1 && this.game.selection.has(hid);
    const ent = (hid != null && !redundant && !this.world.winner) ? this.world.entities.get(hid) : null;
    const selUnits = ent && this.game.selection.size
      ? [...this.game.selection].map(id => this.world.entities.get(id)).filter(u => u && !u.dead && u.kind === 'unit')
      : null;
    const data = ent ? buildHoverCardData(this.world, ent, isEn(), selUnits) : null;
    el.hidden = !data;
    if (!data) { this._hoverSig = ''; return; }
    // V87 新手特训卡 (#onboardCard) 可见时自动停靠画布右下角，杜绝左下角层级遮挡
    const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
    el.classList.toggle('dock-right', !!(obEl && !obEl.hidden));
    const sig = `${isEn() ? 'e' : 'z'}:${ent.id}:${data.name}:${data.relLabel}:${data.hpText}:${data.shieldPct ?? ''}:${data.tags.map(t => t.text).join(',')}:${data.matchup?.label ?? ''}:${data.note}`;
    if (this._hoverSig === sig) return;
    this._hoverSig = sig;
    el.style.setProperty('--hc-col', data.color);
    const barCol = data.hpPct > 55 ? '#65e69a' : data.hpPct > 28 ? '#ffd866' : '#ff6b62';
    const shdHtml = data.shieldPct != null ? `<div class="hc-shd"><i style="width:${data.shieldPct}%"></i></div>` : '';
    const matchHtml = data.matchup
      ? `<div class="hc-matchup tone-${data.matchup.tone}">${data.matchup.label}</div>`
      : '';
    const tagsHtml = data.tags.length
      ? `<div class="hc-tags">${data.tags.map(t => `<span class="hc-tag${t.warn ? ' warn' : ''}">${t.text}</span>`).join('')}</div>`
      : '';
    const noteHtml = data.note ? `<div class="hc-note">${data.note}</div>` : '';
    el.innerHTML = `<div class="hc-head"><span class="hc-name">${data.name}</span><span class="hc-rel">${data.relLabel}</span></div>`
      + `<div class="hc-bar-row"><div class="hc-bar"><i style="width:${data.hpPct}%;background:${barCol}"></i></div><span class="hc-hp">${data.hpText}</span></div>`
      + shdHtml + matchHtml + tagsHtml + noteHtml;
  }

  // PR #38 经典红警全局超级武器倒计时条刷新（签名缓存防抖，己方就绪可点击开火）
  updateSuperTimers() {
    const el = this.el.swTimers;
    if (!el) return;
    const timers = collectSuperTimers(this.world, isEn(), this.game.keybinds || DEFAULT_KEYBINDS);
    el.hidden = !timers.length;
    if (!timers.length) { this._swSig = ''; return; }
    const en = isEn();
    const swK = keyLabel(this.game.keybinds || DEFAULT_KEYBINDS, 'superweapon');
    const sig = timers.map(t => {
      const nav = resolveSuperTimerTarget(this.world, t.side);
      return `${t.side}:${t.label}:${t.clock}:${t.urgent ? 1 : 0}:${nav ? nav.action : 'none'}`;
    }).join('|') + `|${en ? 1 : 0}|${swK}`;
    if (this._swSig === sig) return;
    this._swSig = sig;
    const ION_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3 9h4.2L6.6 15 13 7H8.8L9.4 1z"/></svg>';
    const NUKE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.1" fill="currentColor"/><path fill="currentColor" d="M8 1.4a6.6 6.6 0 0 1 5.7 3.3l-2.6 1.5A3.6 3.6 0 0 0 8 4.4V1.4zm5.7 9.9A6.6 6.6 0 0 1 8 14.6v-3a3.6 3.6 0 0 0 3.1-1.8l2.6 1.5zM2.3 4.7A6.6 6.6 0 0 0 2.3 11.3l2.6-1.5a3.6 3.6 0 0 1 0-3.6L2.3 4.7z"/></svg>';
    el.innerHTML = timers.map(t => {
      const nav = resolveSuperTimerTarget(this.world, t.side);
      const clickable = !!nav;
      const cls = `sw-row${t.hostile ? ' hostile' : ''}${t.urgent ? ' urgent' : ''}${t.ready ? ' ready' : ''}${clickable ? ' clickable' : ''}`;
      const tip = nav?.action === 'aim'
        ? (en ? `Click to aim & fire Superweapon [${swK}]` : `点击立即瞄准发射超级武器 [${swK}]`)
        : nav?.action === 'focus'
          ? (en ? 'Click to center camera on Superweapon command base' : '点击跳转视角定位该超级武器指挥基地')
          : '';
      const tag = clickable ? `button type="button" data-sw-side="${t.side}" title="${tip}"` : 'div';
      const close = clickable ? 'button' : 'div';
      return `<${tag} class="${cls}" style="--sw-col:${t.color}"><span class="sw-ico">${t.isNuke ? NUKE_SVG : ION_SVG}</span><span class="sw-name">${t.label}</span><span class="sw-clock">${t.clock}</span></${close}>`;
    }).join('');
  }

  // V97: 动态战区天象倒计时胶囊（暴风雪/离子风暴存续期间常驻可读）
  updateEventPill() {
    const el = this.el.eventPill;
    if (!el) return;
    const data = collectTheaterEventPill(this.world, isEn());
    if (!data) {
      if (!el.hidden) el.hidden = true;
      this._eventPillSig = '';
      return;
    }
    el.hidden = false;
    const sig = `${data.kind}:${data.clock}:${isEn() ? 'e' : 'z'}`;
    if (this._eventPillSig === sig) return;
    this._eventPillSig = sig;
    el.className = `ev-pill tone-${data.kind}`;
    el.innerHTML = `<span class="ev-ico">${data.icon}</span><b>${data.title}</b><span class="ev-clk">${data.clock}</span><small>${data.effect}</small>`;
  }

  // PR #39 左中侧实时可点击战地编年简报栏刷新（签名缓存零抖动；新手特训卡显示时自动避让防重叠）
  updateBattleTicker() {
    const el = this.el.battleTicker;
    if (!el) return;
    const choiceOpen = !this.world.winner && !this.world.observing && !this.world.replaying && !!this.world.rewards?.pendingChoice;
    const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
    const obOpen = !!(obEl && !obEl.hidden);
    if (choiceOpen || obOpen) { el.hidden = true; return; }
    const rows = collectBattleTicker(this.world, isEn());
    el.hidden = !rows.length;
    if (!rows.length) { this._btSig = ''; return; }
    const sig = rows.map(r => `${r.tick}:${r.kind}:${r.text}`).join('|');
    if (this._btSig === sig) return;
    this._btSig = sig;
    el.innerHTML = rows.map(r => {
      const jump = r.x != null && r.y != null;
      const tag = jump ? `button type="button" data-x="${r.x}" data-y="${r.y}"` : 'div';
      const close = jump ? 'button' : 'div';
      return `<${tag} class="bt-row${jump ? ' jump' : ''}" style="--bt-col:${r.color}"><span class="bt-time">${r.clock}</span><span class="bt-text">${r.text}</span>${jump ? '<span class="bt-pin">⌖</span>' : ''}</${close}>`;
    }).join('');
  }

  // PR #40 电竞观战 / 录像回放顶部双边对比播报条刷新
  updateCasterBar() {
    const el = this.el.casterBar;
    if (!el) return;
    const en = isEn();
    const data = collectCasterSummary(this.world, en);
    el.hidden = !data;
    if (!data) { this._casterSig = ''; return; }
    const { left, right, leftShare, modeTag } = data;
    const obsVis = this.world.observerVision || null;
    const leftTech = this.world.upgrades?.[left.leadSide]?.owned?.size || 0;
    const rightTech = this.world.upgrades?.[right.leadSide]?.owned?.size || 0;
    const sig = `${en}|${obsVis || 'all'}|${modeTag}|${left.credits}:${left.armyValue}:${left.killsValue}:${leftTech}:${left.aces}:${left.landmarks}:${left.superStatus?.label || ''}:${left.queues.join(',')}|${right.credits}:${right.armyValue}:${right.killsValue}:${rightTech}:${right.aces}:${right.landmarks}:${right.superStatus?.label || ''}:${right.queues.join(',')}`;
    if (this._casterSig === sig) return;
    this._casterSig = sig;
    const renderSide = (tm, cls, techN) => {
      const qLine = tm.queues.length
        ? `<div class="cb-queue">${en ? 'Prod: ' : '在产：'}${tm.queues.join(' · ')}</div>`
        : `<div class="cb-queue" style="opacity:.55">${en ? 'Prod: Idle' : '产线空闲'}</div>`;
      const head = cls === 'left'
        ? `<div class="cb-head"><span class="cb-name">${tm.name}</span><span class="cb-funds">$${tm.credits.toLocaleString()}</span></div>`
        : `<div class="cb-head"><span class="cb-funds">$${tm.credits.toLocaleString()}</span><span class="cb-name">${tm.name}</span></div>`;
      const activeVis = obsVis === tm.leadSide ? ' vis-focus' : '';
      const lmChip = tm.landmarks > 0 ? `<span title="${en ? 'Captured Strategic Landmarks' : '已占战略地标'}">🚩${tm.landmarks}</span>` : '';
      const aceChip = tm.aces > 0 ? `<span style="color:#ffd85e" title="${en ? 'Lv2+ Veteran Aces' : 'Lv2+ 王牌精锐'}">★${tm.aces}</span>` : '';
      const swChip = tm.superStatus ? `<span style="color:${tm.superStatus.ready ? '#62f6ff' : '#ffb866'};font-weight:800">${tm.superStatus.label}</span>` : '';
      return `<button type="button" class="cb-team ${cls}${activeVis}" data-side="${tm.leadSide}" style="--cb-col:${tm.color}">${head}<div class="cb-stats"><span>${en ? 'ARMY' : '现役'} $${tm.armyValue.toLocaleString()}</span><span>${en ? 'KILLS' : '战果'} $${tm.killsValue.toLocaleString()}</span><span>${en ? 'HARV' : '矿车'} ×${tm.harvs}</span><span>🔬 ${techN}</span>${lmChip}${aceChip}${swChip}</div>${qLine}</button>`;
    };
    const visLabel = obsVis === left.leadSide
      ? (en ? '👁 T1 FOG' : '👁 1队视野')
      : obsVis === right.leadSide
        ? (en ? '👁 T2 FOG' : '👁 2队视野')
        : (en ? '👁 ALL' : '👁 全图');
    const visTip = en ? 'Switch Fog-of-War perspective (All / Team 1 / Team 2) · Hotkey [V] · [N] Jump to Hotspot' : '切换战争迷雾视野（全图 / 1队 / 2队）· 快捷键 [V] · [N] 跳转交火热点';
    el.innerHTML = `<div class="cb-row">${renderSide(left, 'left', leftTech)}<div class="cb-vs"><b>VS</b><small>${modeTag}</small><button type="button" class="cb-vis-btn${obsVis ? ' filtered' : ''}" title="${visTip}">${visLabel}</button></div>${renderSide(right, 'right', rightTech)}</div>`
      + `<div class="cb-bar"><i style="width:${leftShare}%;background:${left.color}"></i><i style="width:${100 - leftShare}%;background:${right.color}"></i></div>`;
  }

  // PR #42 侧栏全局在产产线监视带刷新（跨页一屏掌握全部在产队列）
  updateProdStrip() {
    const el = this.el.prodStrip;
    if (!el) return;
    if (!this.scoreboard.board.hidden) { el.hidden = true; return; }
    const en = isEn();
    const rows = collectProductionQueues(this.world, en, this.game.keybinds || DEFAULT_KEYBINDS);
    el.hidden = !rows.length;
    if (!rows.length) { this._prodStripSig = ''; return; }
    const sig = `${en}|${this.tab}|` + rows.map(r => `${r.id}:${r.badge}:${r.item}:${r.count}:${Math.floor(r.pct / 2)}:${r.etaSec ?? ''}:${r.loop ? 1 : 0}:${r.ready ? 1 : 0}:${r.lowPower ? 1 : 0}:${r.paused ? 1 : 0}:${r.onHold ? 1 : 0}`).join('|');
    if (this._prodStripSig === sig) return;
    this._prodStripSig = sig;
    el.innerHTML = rows.map(r => {
      const cls = `ps-pill${r.ready ? ' ready' : ''}${r.paused && !r.ready ? ' paused' : ''}${r.loop ? ' loop' : ''}${r.lowPower && !r.ready && !r.paused ? ' low' : ''}${r.tab === this.tab ? ' active-tab' : ''}`;
      const hc = r.headCount ?? r.count;
      const other = Math.max(0, r.count - hc);
      const countTag = other > 0
        ? (hc > 1 ? `×${hc}+${other}` : `+${other}`)
        : (r.count > 1 ? `×${r.count}` : '');
      const etaLabel = r.etaSec != null ? `${r.etaSec}s` : `${r.pct}%`;
      const stat = r.ready
        ? (en ? 'READY' : '就绪')
        : r.poweredOff
          ? (en ? '⏻ OFF' : '⏻ 断电')
          : r.onHold
            ? (en ? '⏸ HOLD' : '⏸ 暂挂')
            : (r.loop ? `∞${countTag || `×${r.count}`} ${etaLabel}` : (countTag ? `${countTag} ${etaLabel}` : etaLabel));
      const etaTip = r.etaSec != null ? ` · ~${r.etaSec}s` : '';
      const tip = r.ready
        ? (en ? `${r.name} ready · Click to focus base & place · Right-click cancel` : `${r.name} 已就绪 · 点击定位基地放置 · 右键取消`)
        : r.poweredOff
          ? (en ? `${r.name} paused (building powered off · click to select & press [U] or [Alt+U] to restore)` : `${r.name} 已暂停（建筑断电待机 · 点击选中后按 U 或 Alt+U 恢复供电）`)
          : r.onHold
            ? (en ? `${r.name} ON HOLD (${r.pct}% preserved) · Click ▶ to resume · Right-click cancel` : `${r.name} 生产暂挂中（保留 ${r.pct}% 进度）· 点 ▶ 恢复 · 右键取消`)
            : (en ? `${r.name} (${r.pct}%${etaTip}) · Click select · 2× focus · ⏸ Hold · Shift+Click +1 · Right-click cancel` : `${r.name}（${r.pct}%${etaTip}）· 左键选中 · 双击定位 · ⏸ 暂挂 · Shift+左键加排 · 右键取消`);
      const holdChip = (!r.ready && !r.poweredOff)
        ? `<span class="ps-hold-btn${r.onHold ? ' active' : ''}" data-hold-id="${r.id}" title="${r.onHold ? (en ? 'Resume production' : '恢复生产') : (en ? 'Put queue ON HOLD (preserves progress)' : '暂挂生产（保留当前进度）')}">${r.onHold ? '▶' : '⏸'}</span>`
        : '';
      return `<button type="button" class="${cls}" data-id="${r.id}" data-tab="${r.tab}" data-item="${r.item}" data-ready="${r.ready ? 1 : 0}" title="${tip}">`
        + `<div class="ps-top"><kbd>${r.badge}</kbd><span class="ps-name">${r.name}</span><span class="ps-stat">${stat}</span>${holdChip}</div>`
        + `<span class="ps-bar"><i style="width:${r.pct}%"></i></span></button>`;
    }).join('');
  }

  // V49 英雄 / 跨幕王牌连队左侧快选肖像栏（左键选中、二次/双击聚焦、危急一键撤修，自动避让 EVA 电台）
  updateAceSquadBar() {
    const el = this.el.aceSquadBar;
    if (!el) return;
    const en = isEn();
    const rows = collectAceSquad(this.world, this.world.localSide, en);
    el.hidden = !rows.length;
    if (!rows.length) { this._aceSig = ''; return; }
    const evaEl = document.getElementById('evaComms');
    const objEl = document.getElementById('campaignObj');
    const swEl = this.el.swTimers;
    const evaOpen = !!(evaEl && !evaEl.hidden);
    const objOpen = !!(objEl && !objEl.hidden);
    const swOpen = !!(swEl && !swEl.hidden);
    el.classList.toggle('below-eva', evaOpen);
    el.classList.toggle('below-obj', !evaOpen && objOpen);
    el.classList.toggle('below-sw', !evaOpen && swOpen);
    const selSig = rows.map(r => `${r.id}:${this.game.selection.has(r.id) ? 1 : 0}:${Math.round(r.hpPct / 3)}:${r.critical ? 1 : 0}:${r.shieldPct ?? ''}:${r.shred}:${r.suppressed ? 1 : 0}:${r.stunSec}:${r.ironSec}:${r.skillReady ? 1 : 0}:${r.kills}`).join('|');
    const sig = `${en}|${selSig}`;
    if (this._aceSig === sig) return;
    this._aceSig = sig;
    const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    el.innerHTML = rows.map(r => {
      const selected = this.game.selection.has(r.id);
      const hpCol = r.hpPct > 55 ? '#58e69a' : r.hpPct > 30 ? '#ffd166' : '#ff5a4e';
      const pips = [
        r.stunSec > 0 ? `<em class="ace-pip emp">⚡${r.stunSec}s</em>` : '',
        r.ironSec > 0 ? `<em class="ace-pip iron">🛡${r.ironSec}s</em>` : '',
        r.shred > 0 ? `<em class="ace-pip warn">🔥×${r.shred}</em>` : '',
        r.suppressed ? `<em class="ace-pip warn">▼</em>` : '',
        r.skillReady ? `<em class="ace-pip ready">⚡</em>` : '',
      ].filter(Boolean).join('');
      const ultBtn = r.skillReady
        ? `<button type="button" class="ace-ult" data-ult-id="${r.id}" title="${en ? `Quick-Cast ${esc(r.skillName || 'Hero Ultimate')}` : `一键释放「${esc(r.skillName || '英雄大招')}」`}">⚡</button>`
        : '';
      const retreatBtn = r.critical
        ? `<button type="button" class="ace-retreat" data-retreat-id="${r.id}" title="${en ? 'Emergency Retreat & Repair' : '危急一键倒车撤修'}">🔧</button>`
        : '';
      return `<div class="ace-row${selected ? ' sel' : ''}${r.critical ? ' crit' : ''}">`
        + `<button type="button" class="ace-card" data-ace-id="${r.id}" title="${esc(r.name)} · ${esc(r.unitLabel)} (${r.hpPct}% HP) · ${en ? 'Click select · 2× focus · Right-click retreat-repair' : '左键选中 · 再点定位 · 右键撤退回修'}">`
        + `<span class="ace-ico">${portraitSvg(r.portrait)}</span>`
        + `<span class="ace-body">`
        + `<span class="ace-top"><b>${esc(r.name)}</b><i>${esc(r.tag)}</i></span>`
        + `<span class="ace-sub"><span>${esc(r.unitLabel)}${r.kills > 0 ? ` · ${r.kills}K` : ''}</span><span class="ace-pips">${pips}</span></span>`
        + `<span class="ace-bars"><span class="ace-hp"><b style="width:${r.hpPct}%;background:${hpCol}"></b></span>`
        + (r.shieldPct != null ? `<span class="ace-shd"><b style="width:${r.shieldPct}%"></b></span>` : '')
        + `</span></span></button>${ultBtn}${retreatBtn}</div>`;
    }).join('');
    if (!this._aceBound) {
      this._aceBound = true;
      el.onclick = e => {
        if (this.world.winner || this.world.observing || this.world.replaying) return;
        const ultBtn = e.target?.closest?.('[data-ult-id]');
        if (ultBtn) {
          e.stopPropagation();
          const uid = Number(ultBtn.dataset.ultId);
          const u = this.world.entities.get(uid);
          if (u && !u.dead) {
            this.game.userPlay = true;
            this.game.selection = new Set([uid]);
            const ok = this.world.issueCommand(this.world.localSide, { type: 'unitSkill', ids: [uid] });
            this.sound?.play?.({ type: ok ? 'select' : 'error', heavy: true });
            this.renderer?.focusTarget?.(u.x, u.y, 1.0);
            this._aceSig = '';
            this.updateAceSquadBar();
            this.updateSelInfo();
            this.updateDock();
          }
          return;
        }
        const retBtn = e.target?.closest?.('[data-retreat-id]');
        if (retBtn) {
          e.stopPropagation();
          const rid = Number(retBtn.dataset.retreatId);
          const u = this.world.entities.get(rid);
          if (u && !u.dead) {
            this.game.userPlay = true;
            this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids: [rid] });
            this.renderer?.focusTarget?.(u.x, u.y, 1.0);
          }
          return;
        }
        const card = e.target?.closest?.('[data-ace-id]');
        if (!card) return;
        const id = Number(card.dataset.aceId);
        const u = this.world.entities.get(id);
        if (!u || u.dead) return;
        this.game.userPlay = true;
        const alreadySole = this.game.selection.size === 1 && this.game.selection.has(id);
        if (e.shiftKey) {
          if (this.game.selection.has(id)) this.game.selection.delete(id);
          else this.game.selection.add(id);
        } else {
          this.game.selection = new Set([id]);
        }
        if (alreadySole || e.detail >= 2) {
          this.renderer?.focusTarget?.(u.x, u.y, 0.9);
          this.game.userCam = true;
        }
        this.sound?.play?.({ type: 'select', heavy: true });
        this._aceSig = '';
        this.updateSelInfo();
        this.updateDock();
        this.updateAceSquadBar();
      };
      // V172 悬停王牌卡片同步点亮 3D 战场金色定位环 + 右键王牌卡片直接紧急撤退回修
      el.onmouseover = e => {
        const card = e.target?.closest?.('[data-ace-id]');
        if (!card) return;
        const id = Number(card.dataset.aceId);
        if (Number.isFinite(id)) this.game.hoverHudIds = new Set([id]);
      };
      el.onmouseleave = () => {
        if (this.game.hoverHudIds?.size) this.game.hoverHudIds = new Set();
      };
      el.oncontextmenu = e => {
        const card = e.target?.closest?.('[data-ace-id]');
        if (!card || this.world.winner || this.world.observing || this.world.replaying) return;
        e.preventDefault();
        const id = Number(card.dataset.aceId);
        const u = this.world.entities.get(id);
        if (!u || u.dead) return;
        this.game.userPlay = true;
        this.world.issueCommand(this.world.localSide, { type: 'retreatRepair', ids: [id] });
        this.sound?.play?.({ type: 'order' });
      };
    }
  }

  // V50 顶置电影级敌方旗舰 / Boss 压迫感血条 + 实时蓄力读条与一键 EMP 打断
  updateBossBar() {
    const el = this.el.bossBar;
    if (!el) return;
    const dramaOpen = !!(document.getElementById('dramaBanner') && !document.getElementById('dramaBanner').hidden);
    const aimOpen = !!(this.el.aimBanner && !this.el.aimBanner.hidden);
    const casterOpen = !!(this.el.casterBar && !this.el.casterBar.hidden);
    if (dramaOpen || aimOpen || casterOpen) { el.hidden = true; return; }
    const en = isEn();
    const boss = collectActiveBoss(this.world, this.world.localSide, en);
    el.hidden = !boss;
    if (!boss) { this._bossSig = ''; this._bossData = null; return; }
    this._bossData = boss;
    const slowOpen = !!(this.el.slowMoBanner && !this.el.slowMoBanner.hidden);
    el.classList.toggle('below-slow', slowOpen);
    el.classList.toggle('phase-2', boss.phase >= 2);
    el.classList.toggle('casting', !!boss.telegraph);
    const tgSig = boss.telegraph ? `${boss.telegraph.label}:${boss.telegraph.remSec}:${Math.round(boss.telegraph.pct / 4)}:${boss.canQuickEmp ? 1 : 0}` : '';
    const sig = `${en}|${boss.id}|${boss.phase}|${boss.hp}|${boss.shield}|${boss.shred}|${boss.stunned ? 1 : 0}|${tgSig}`;
    if (this._bossSig === sig) return;
    this._bossSig = sig;
    const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const phaseTag = boss.phase >= 2
      ? (en ? '☠ PHASE II · OVERDRIVE' : '☠ 二阶段 · 过载狂暴')
      : (en ? 'PHASE I' : '阶段 I');
    const tags = [];
    if (boss.shred >= 3) tags.push(`<span class="bb-tag hot">${en ? '🔥 SHRED ×3 · SHATTER READY' : '🔥 破甲 ×3 · 可爆裂处决'}</span>`);
    else if (boss.shred > 0) tags.push(`<span class="bb-tag warn">${en ? `🔥 SHRED ×${boss.shred}` : `🔥 破甲 ×${boss.shred}`}</span>`);
    if (boss.stunned) tags.push(`<span class="bb-tag emp">${en ? '⚡ EMP STUNNED' : '⚡ EMP 瘫痪'}</span>`);
    const scatK = keyLabel(this.game.keybinds || DEFAULT_KEYBINDS, 'sell');
    const castHtml = boss.telegraph ? `
      <div class="bb-cast">
        <div class="bb-cast-track"><i style="width:${boss.telegraph.pct}%"></i><span>⚠ ${esc(boss.telegraph.label)} · ${boss.telegraph.remSec}s · ${en ? `[${scatK}] Scatter / EMP Interrupt` : `[${scatK}] 智能散兵 / EMP 可打断`}</span></div>
        ${boss.canQuickEmp ? `<button type="button" class="bb-emp" data-boss-emp="1">⚡ ${en ? 'EMP [F3]' : 'EMP 打断 [F3]'}</button>` : ''}
      </div>` : '';
    const portraitKey = boss.unitType === 'vanguard' || boss.unitType === 'titan' ? 'hero_ally' : 'hero_soviet';
    el.innerHTML = `
      <div class="bb-ico">${portraitSvg(portraitKey)}</div>
      <div class="bb-main">
        <div class="bb-head">
          <strong class="bb-title">${esc(boss.title)}</strong>
          <span class="bb-phase">${phaseTag}</span>
          ${tags.join('')}
          <span class="bb-nums">${boss.hp} / ${boss.maxHp}${boss.shield > 0 ? ` <em>+${boss.shield}</em>` : ''}</span>
        </div>
        <div class="bb-bar">
          <i class="bb-hp" style="width:${boss.hpPct}%"></i>
          ${boss.shieldPct > 0 ? `<i class="bb-shd" style="width:${boss.shieldPct}%"></i>` : ''}
          <b class="bb-notch" title="${en ? '50% Phase II Overdrive Threshold' : '50% 二阶段觉醒阈值'}"></b>
        </div>
        ${castHtml}
      </div>`;
    if (!this._bossBound) {
      this._bossBound = true;
      el.onclick = e => {
        const b = this._bossData;
        if (!b || this.world.winner || this.world.observing || this.world.replaying) return;
        if (e.target?.closest?.('[data-boss-emp]')) {
          e.stopPropagation();
          this.game.userPlay = true;
          this.world.issueCommand(this.world.localSide, { type: 'power', power: 'emp', x: b.x, y: b.y });
          this.renderer?.focusTarget?.(b.x, b.y, 1.1);
          this._bossSig = '';
          this.updateBossBar();
          return;
        }
        this.renderer?.focusTarget?.(b.x, b.y, 1.0);
        this.game.userCam = true;
        this.sound?.play?.({ type: 'select' });
      };
    }
  }

  // PR #44 顶部中央火控瞄准态实时横幅刷新（签名缓存防抖，实时显示杀伤圈锁定敌军数量）
  updateAimBanner() {
    const el = this.el.aimBanner;
    if (!el) return;
    const en = isEn();
    const data = buildAimBannerData(this.world, this.game, this.input, en);
    el.hidden = !data;
    if (!data) { this._aimSig = ''; return; }
    const sig = `${en}|${data.mode}|${data.tone}|${data.title}|${data.badge}|${data.hot ? 1 : 0}|${this.world.rift ? 1 : 0}`;
    if (this._aimSig === sig) return;
    this._aimSig = sig;
    el.className = `tone-${data.tone}${this.world.rift ? ' in-rift' : ''}`;
    el.innerHTML = `<span class="ab-ico">${data.icon}</span>`
      + `<div class="ab-main"><div class="ab-title">${data.title}</div><div class="ab-hint">${data.hint}</div></div>`
      + `<span class="ab-badge${data.hot ? ' hot' : ''}">${data.badge}</span>`
      + `<button type="button" class="ab-cancel" aria-label="${en ? 'Cancel targeting' : '取消瞄准'}">×</button>`;
  }

  // V56 左上角与顶部中央动态无重叠排布器（杜绝超武倒计时×王牌栏、剧情横幅×子弹时间条任何组合撞车）
  layoutHudStacks() {
    if (typeof document === 'undefined') return;
    layoutTopCenterHud(document);
    layoutTopLeftHud(document);
  }
}

export function layoutTopLeftHud(doc) {
  if (!doc) return {};
  const specs = [
    { id: 'campaignObj', fallbackH: 28, gap: 4 },
    { id: 'campaignBonus', fallbackH: 23, gap: 8 },
    { id: 'swTimers', fallbackH: 58, gap: 8 },
    { id: 'evaComms', fallbackH: 108, gap: 8 },
    { id: 'aceSquadBar', fallbackH: 52, gap: 8 },
  ];
  // V58+V68+V118：计算顶部中央栏是否侵入左侧 392px 或右侧 #alertStrip 通道，确保 720p 左右零重叠
  let leftBannerFloor = 0;
  let rightBannerFloor = 12;
  const wrap = doc.getElementById?.('canvasWrap');
  const wrapW = wrap?.clientWidth || 1180;
  const alertStripEl = doc.getElementById?.('alertStrip');
  const alertW = (alertStripEl && alertStripEl.offsetWidth > 4) ? alertStripEl.offsetWidth : 240;
  const centerFallbacks = {
    casterBar: { w: 740, top: 10, h: 86 },
    eventPill: { w: 380, top: 10, h: 28 },
    aimBanner: { w: 440, top: 12, h: 44 },
    survivalHUD: { w: 320, top: 10, h: 46 },
    dramaBanner: { w: 420, top: 64, h: 66 },
    bossBar: { w: 480, top: 56, h: 74 },
  };
  for (const cid of Object.keys(centerFallbacks)) {
    const cel = doc.getElementById?.(cid);
    if (!cel || cel.hidden || cel.classList?.contains?.('hidden')) continue;
    const fb = centerFallbacks[cid];
    const cw = (cel.offsetWidth && cel.offsetWidth > 4) ? cel.offsetWidth : fb.w;
    const leftEdge = (wrapW - cw) * 0.5;
    const rightEdge = (wrapW + cw) * 0.5;
    if (leftEdge < 392 || rightEdge > wrapW - alertW - 24) {
      const cTop = parseInt(cel.style?.top, 10) || fb.top;
      const ch = (cel.offsetHeight && cel.offsetHeight > 4) ? cel.offsetHeight : fb.h;
      if (leftEdge < 392) leftBannerFloor = Math.max(leftBannerFloor, cTop + ch + 8);
      if (rightEdge > wrapW - alertW - 24) rightBannerFloor = Math.max(rightBannerFloor, cTop + ch + 8);
    }
  }
  let y = 12;
  const tops = {};
  for (const s of specs) {
    const el = doc.getElementById?.(s.id);
    if (!el || el.hidden || el.classList?.contains?.('hidden')) continue;
    if (s.id === 'evaComms' && leftBannerFloor > y) y = leftBannerFloor;
    if (el.style) el.style.top = `${y}px`;
    tops[s.id] = y;
    const h = (el.offsetHeight && el.offsetHeight > 4) ? el.offsetHeight : s.fallbackH;
    y += h + s.gap;
  }
  let rightY = rightBannerFloor;
  if (alertStripEl && !alertStripEl.hidden && alertStripEl.style) {
    alertStripEl.style.top = `${rightY}px`;
    tops.alertStrip = rightY;
    const ah = (alertStripEl.offsetHeight && alertStripEl.offsetHeight > 4) ? alertStripEl.offsetHeight : 44;
    rightY += ah + 8;
  }
  // V200: 720p 防撞 #1 — #comboToast 严格顺延排在 #alertStrip 下方
  const comboEl = doc.getElementById?.('comboToast');
  if (comboEl && !comboEl.hidden && comboEl.style) {
    const comboTop = Math.max(62, rightY);
    comboEl.style.top = `${comboTop}px`;
    tops.comboToast = comboTop;
    const ch = (comboEl.offsetHeight && comboEl.offsetHeight > 4) ? comboEl.offsetHeight : 44;
    rightY = comboTop + ch + 8;
  }
  // V213: 右侧高价值战报微胶囊 (#hvFeed) 严格顺延排在 #alertStrip / #comboToast 下方
  const hvFeedEl = doc.getElementById?.('hvFeed');
  if (hvFeedEl && !hvFeedEl.hidden && hvFeedEl.style) {
    const hvTop = Math.max(12, rightY);
    hvFeedEl.style.top = `${hvTop}px`;
    tops.hvFeed = hvTop;
  }
  // V200: 720p 防撞 #2 — #battleTicker 自动避让左侧 #aceSquadBar / #evaComms 底沿
  const tickerEl = doc.getElementById?.('battleTicker');
  if (tickerEl && !tickerEl.hidden && tickerEl.style) {
    const wrapH = wrap?.clientHeight || 674;
    const tickerH = (tickerEl.offsetHeight && tickerEl.offsetHeight > 4) ? tickerEl.offsetHeight : 86;
    const defaultBottom = 205;
    const minBottom = 88;
    const maxAllowedBottom = wrapH - y - tickerH - 8;
    if (maxAllowedBottom < minBottom) {
      tickerEl.style.visibility = 'hidden';
      tickerEl.style.pointerEvents = 'none';
      tops.battleTickerHidden = true;
    } else {
      tickerEl.style.visibility = '';
      tickerEl.style.pointerEvents = '';
      const clampedBottom = Math.min(defaultBottom, Math.max(minBottom, Math.floor(maxAllowedBottom)));
      tickerEl.style.bottom = clampedBottom < defaultBottom ? `${clampedBottom}px` : '';
      tops.battleTickerBottom = clampedBottom;
    }
  }
  // V200: 720p 防撞 #3 — 底部编队栏 (#groupBar) 显示时抬升新手特训卡 (#onboardCard) 杜绝与 5+ 编队徽章相撞
  const onboardEl = doc.getElementById?.('onboardCard');
  const groupBarEl = doc.getElementById?.('groupBar');
  if (onboardEl && !onboardEl.hidden && onboardEl.style) {
    const grpOpen = !!(groupBarEl && !groupBarEl.hidden);
    onboardEl.style.bottom = grpOpen ? '118px' : '';
    tops.onboardBottom = grpOpen ? 118 : 92;
  }
  return tops;
}

export function layoutTopCenterHud(doc) {
  if (!doc) return {};
  const riftHud = doc.getElementById?.('riftHUD');
  const objEl = (riftHud && !riftHud.hidden) ? doc.getElementById?.('objective') : null;
  const casterEl = doc.getElementById?.('casterBar');
  const survEl = doc.getElementById?.('survivalHUD');
  const slowEl = doc.getElementById?.('slowMoBanner');
  const eventEl = doc.getElementById?.('eventPill');
  const bossEl = doc.getElementById?.('bossBar');
  const alertEl = doc.getElementById?.('alertBanner');
  const aimEl = doc.getElementById?.('aimBanner');
  const dramaEl = doc.getElementById?.('dramaBanner');
  const objOpen = !!(objEl && !objEl.hidden);
  const casterOpen = !!(casterEl && !casterEl.hidden && !casterEl.classList?.contains?.('hidden'));
  const survOpen = !!(survEl && !survEl.hidden);
  const slowOpen = !!(slowEl && !slowEl.hidden);
  const eventOpen = !!(eventEl && !eventEl.hidden);
  const bossOpen = !!(bossEl && !bossEl.hidden);
  const alertOpen = !!(alertEl && !alertEl.hidden && alertEl.style?.display !== 'none' && String(alertEl.textContent || '').trim().length > 0);
  const aimOpen = !!(aimEl && !aimEl.hidden);
  const tops = {};
  let y = 10;
  // V57+V58：星核比分牌 (#objective)、观战/回放解说栏 (#casterBar) 与无尽生存波次牌 (#survivalHUD) 占顶中第 1 层，子弹时间/火控瞄准/剧情横幅自动顺延下移绝不撞车！
  if (objOpen) {
    const h = (objEl.offsetHeight && objEl.offsetHeight > 4) ? objEl.offsetHeight : 54;
    tops.objective = 0;
    y = h + 6;
  }
  if (casterOpen) {
    const cTop = Math.max(10, y);
    if (casterEl.style) casterEl.style.top = `${cTop}px`;
    tops.casterBar = cTop;
    const h = (casterEl.offsetHeight && casterEl.offsetHeight > 4) ? casterEl.offsetHeight : 86;
    y = cTop + h + 8;
  }
  if (survOpen) {
    const sTop = Math.max(10, y);
    if (survEl.style) survEl.style.top = `${sTop}px`;
    tops.survivalHUD = sTop;
    const h = (survEl.offsetHeight && survEl.offsetHeight > 4) ? survEl.offsetHeight : 46;
    y = sTop + h + 8;
  }
  if (slowOpen) {
    const slowTop = Math.max(10, y);
    if (slowEl.style) slowEl.style.top = `${slowTop}px`;
    tops.slowMoBanner = slowTop;
    y = slowTop + ((slowEl.offsetHeight && slowEl.offsetHeight > 4) ? slowEl.offsetHeight : 28) + 6;
  }
  if (eventOpen) {
    const evTop = Math.max(10, y);
    if (eventEl.style) eventEl.style.top = `${evTop}px`;
    tops.eventPill = evTop;
    y = evTop + ((eventEl.offsetHeight && eventEl.offsetHeight > 4) ? eventEl.offsetHeight : 28) + 6;
  }
  if (bossOpen) {
    const bossTop = Math.max(10, y);
    if (bossEl.style) bossEl.style.top = `${bossTop}px`;
    tops.bossBar = bossTop;
    y = bossTop + ((bossEl.offsetHeight && bossEl.offsetHeight > 4) ? bossEl.offsetHeight : 74) + 6;
  }
  if (alertOpen) {
    const alertTop = Math.max(10, y);
    if (alertEl.style) alertEl.style.top = `${alertTop}px`;
    tops.alertBanner = alertTop;
    y = alertTop + ((alertEl.offsetHeight && alertEl.offsetHeight > 4) ? alertEl.offsetHeight : 32) + 6;
  }
  if (aimOpen) {
    const aimTop = Math.max(12, y);
    if (aimEl.style) aimEl.style.top = `${aimTop}px`;
    tops.aimBanner = aimTop;
    y = aimTop + ((aimEl.offsetHeight && aimEl.offsetHeight > 4) ? aimEl.offsetHeight : 44) + 6;
  }
  if (dramaEl && !dramaEl.hidden) {
    const dTop = Math.max(12, y);
    if (dramaEl.style) dramaEl.style.top = `${dTop}px`;
    tops.dramaBanner = dTop;
  }
  return tops;
}
