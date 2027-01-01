// Red Alert L4 HUD Build Grid, Control-Group Bar & Command Dock Updaters
// Acyclic sibling module re-exported by hudPanels.js.

import { UNITS, BUILDINGS, WEAPONS, UNIT_SKILLS, HERO_SKILLS, TICK_RATE } from '../config.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { SURVIVAL_SETS, computeSurvivalSets } from '../sim/survival.js';
import { isEn, locHeroSkill, locItemName, locPower, locSurvivalPerk, locText } from '../i18n/i18n.js';
import { canUseSmoke } from '../sim/teamplay.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import { defOfItem } from './hudTooltips.js';
import {
  computeControlGroupSummary,
  computeBuildGridCardMeta,
  formatDockMultiStatus,
  formatDockSingleStatus,
} from './hudSelectors.js';

export function updateBuildGrid(ui) {
  const world = ui.world, me = world.localSide;
  const buildings = world.buildingsOf(me);
  const { sparePower, counts, progress, lowestQueuedPower, holdState } = computeBuildGridCardMeta(world, me);
  const en = isEn();
  for (const [item, button] of ui.buttons) {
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
    button.classList.toggle('has-queue', count > 0);
    const badge = button.querySelector('.bcount');
    badge.style.display = count ? 'block' : 'none';
    badge.textContent = !count ? '' : hs === 'hold' ? `⏸${count}` : hs === 'offline' ? `⏻${count}` : count;
    button.querySelector('.bprog').style.width = (progress.get(item) ?? 0) + '%';
  }
}

// PR #18 + V136 1–9 战术编队徽章栏（实时血条 + 受击红闪预警 + 产线忙闲圆点；单击选中，Shift+单击合并选中，双击跳镜头，右键清空）
export function updateGroupBar(ui) {
  const bar = ui.el.groupBar;
  if (!bar) return;
  const w = ui.world;
  const show = !w.observing && !w.winner && !w.rift;
  if (!show) { bar.hidden = true; return; }
  const groups = ui.input?.groups || {};
  const activeEntries = computeControlGroupSummary(w, groups, ui.game.selection, w.localSide);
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
      ui.hideTip?.();
      if (ui.game.hoverHudIds?.size) ui.game.hoverHudIds = new Set();
    }
    return;
  }
  const en = isEn();
  const sig = activeEntries.map(g => `${g.k}:${g.count}:${Math.round(g.hpPct / 5)}:${g.selMatch ? 1 : 0}:${g.underFire ? 1 : 0}:${g.allHoldFire ? 1 : 0}:${g.prodState || ''}:${g.icon}`).join('|') + `|${en ? 1 : 0}`;
  if (sig === ui.lastGroupKey) return;
  ui.lastGroupKey = sig;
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
      ui.game.userPlay = true;
      if (ev?.shiftKey && ui.input.groups?.[k]?.length) {
        const cw = ui.world;
        for (const id of ui.input.groups[k]) {
          const e = cw.entities.get(id);
          if (e && !e.dead && e.side === cw.localSide) ui.game.selection.add(id);
        }
        ui.input.sound?.play?.({ type: 'select' });
        ui.input.updateCursorState?.();
      } else {
        ui.input.selectControlGroup(k, false);
      }
      ui.lastGroupKey = '';
      ui.updateGroupBar();
    };
    btn.ondblclick = () => { ui.game.userPlay = true; ui.input.selectControlGroup(k, true); };
    btn.oncontextmenu = ev => {
      ev.preventDefault();
      delete ui.input.groups[k];
      ui.lastGroupKey = '';
      ui.hideTip?.();
      if (ui.game.hoverHudIds?.size) ui.game.hoverHudIds = new Set();
      ui.updateGroupBar();
    };
  }
}

export function updateDock(ui) {
  const dock = ui.el.cmdDock;
  if (!dock) return;
  const w = ui.world;
  const en = isEn();
  const binds = ui.game.keybinds || DEFAULT_KEYBINDS;
  const K = act => keyLabel(binds, act);
  dock.hidden = !!w.rift || !!w.observing || !!w.winner;
  if (dock.hidden) {
    if (ui.el.tacticalPicker) ui.el.tacticalPicker.hidden = true;
    return;
  }
  const me = w.localSide;
  const sel = [...ui.game.selection].map(id => w.entities.get(id)).filter(e => e && !e.dead);
  const units = sel.filter(e => e.kind === 'unit' && e.side === me);
  const bld = sel.find(e => e.kind === 'building' && e.side === me);
  const hpFill = ui.el.dockHpBar?.firstElementChild;
  if (sel.length === 1) {
    const e = sel[0];
    const pct = Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100));
    const { title, meta } = formatDockSingleStatus(w, e, en);
    if (ui.el.dockUnit) { ui.el.dockUnit.textContent = title; ui.el.dockUnit.title = title; }
    if (ui.el.dockMeta) { ui.el.dockMeta.textContent = meta; ui.el.dockMeta.title = meta; }
    if (hpFill) hpFill.style.width = `${pct}%`;
  } else if (sel.length > 1) {
    const { title, meta, hpPct } = formatDockMultiStatus(w, sel, en);
    if (ui.el.dockUnit) { ui.el.dockUnit.textContent = title; ui.el.dockUnit.title = title; }
    if (ui.el.dockMeta) { ui.el.dockMeta.textContent = meta; ui.el.dockMeta.title = meta; }
    if (hpFill) hpFill.style.width = `${hpPct}%`;
  } else {
    const armed = w.unitsOf(me).filter(u => u.weapon).length;
    const idle = w.unitsOf(me).filter(u => u.weapon && (!u.order || u.order.type === 'idle')).length;
    if (ui.el.dockUnit) ui.el.dockUnit.textContent = en ? 'COMMAND HQ' : '战术指挥部';
    if (ui.el.dockMeta) ui.el.dockMeta.textContent = en
      ? `Forces ${armed} · Idle ${idle} · [${K('idle')}] Rally`
      : `作战部队 ${armed} · 空闲 ${idle} · 按 ${K('idle')} 集结`;
    if (hpFill) hpFill.style.width = '100%';
  }
  const b = ui.dockBtns;
  const hasCombat = units.some(u => u.weapon);
  const hasProd = sel.some(e => e.kind === 'building' && e.side === me && BUILDINGS[e.type]?.produces);
  if (b.attackmove) {
    b.attackmove.disabled = !units.length && !hasProd;
    b.attackmove.classList.toggle('active', !!ui.input.attackMove);
  }
  if (b.patrol) {
    b.patrol.disabled = !units.some(u => u.type !== 'harvester');
    b.patrol.classList.toggle('active', !!ui.input.patrolMode);
  }
  if (b.hold) {
    const allHold = units.length > 0 && units.every(u => u.order?.type === 'hold');
    const allGuard = units.length > 0 && units.every(u => u.order?.type === 'guard');
    b.hold.disabled = !units.length;
    b.hold.classList.toggle('active', allHold || allGuard);
    if (ui.el.dockHoldLabel) ui.el.dockHoldLabel.innerHTML = `${allHold ? (en ? 'GUARD' : '警戒') : (en ? 'HOLD' : '固守')}<kbd>${K('hold')}</kbd>`;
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
    b.reverse.classList.toggle('active', !!ui.input.reverseMode);
  }
  if (b.smoke) {
    const smokeUnits = units.filter(canUseSmoke);
    const ready = smokeUnits.some(u => !(u.smokeCd > 0) && !(u.stun > 0));
    b.smoke.disabled = !smokeUnits.length || !ready;
    b.smoke.classList.toggle('active', ready);
    if (ui.el.dockProToggle) {
      const proActive = !!(ui.input.patrolMode || ui.input.forceFireMode);
      ui.el.dockProToggle.classList.toggle('active', !ui.proHud && proActive);
    }
    if (ui.el.dockSmokeLabel) {
      if (smokeUnits.length && !ready) {
        const minCd = Math.ceil(Math.min(...smokeUnits.map(u => u.smokeCd || 0)) / TICK_RATE);
        ui.el.dockSmokeLabel.innerHTML = `${minCd}s<kbd>Z</kbd>`;
      } else {
        ui.el.dockSmokeLabel.innerHTML = `${en ? 'SMOKE' : '烟幕'}<kbd>Z</kbd>`;
      }
    }
  }
  if (b.scatter) {
    b.scatter.disabled = !units.length;
  }
  if (b.forceFire) {
    const canBombard = units.some(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
    b.forceFire.disabled = !canBombard;
    b.forceFire.classList.toggle('active', !!ui.input.forceFireMode);
  }
  if (b.context && ui.el.dockCtxLabel) {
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
      ui.el.dockCtxLabel.innerHTML = `${en ? 'DEPLOY' : '展开'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.add('active');
    } else if (loadedTransport) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'UNLOAD' : '卸载'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.add('active');
    } else if (occupiedBunker) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'EVAC' : '撤离'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.add('active');
    } else if (siegeUnit) {
      ui.el.dockCtxLabel.innerHTML = `${siegeUnit.sieged ? (en ? 'PACK' : '收起') : (en ? 'SIEGE' : '架设')}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.toggle('active', !!siegeUnit.sieged);
    } else if (mineEng) {
      const cdSec = mineEng.mineCd > 0 ? Math.ceil(mineEng.mineCd / TICK_RATE) : 0;
      ui.el.dockCtxLabel.innerHTML = cdSec
        ? `${en ? `MINES ${cdSec}s` : `布雷 ${cdSec}s`}`
        : `${en ? 'MINES' : '布雷'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.toggle('active', !cdSec);
    } else if (loadedHarv) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'UNLOAD' : '卸矿'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.add('active');
    } else if (bld && bld.hp < bld.maxHp) {
      ui.el.dockCtxLabel.innerHTML = `${bld.repairSelf ? (en ? 'STOP' : '停修') : (en ? 'REPAIR' : '自修')}<kbd>${K('patrol')}</kbd>`;
      b.context.classList.toggle('active', !!bld.repairSelf);
    } else if (bld && bld.poweredOff) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'POWER ON' : '复电'}<kbd>U</kbd>`;
      b.context.classList.add('active');
    } else if (sel.some(e => e.kind === 'building' && e.side === me && e.prodPaused && !e.poweredOff && (e.queue?.length || 0) > 0)) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'RESUME' : '恢复'}<kbd>Alt+P</kbd>`;
      b.context.classList.add('active');
    } else if (loopBld) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'LOOP' : '循环'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.toggle('active', !!loopBld.repeatLoop);
    } else if (packYard) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'PACK MCV' : '打包基地'}<kbd>${K('deploy')}</kbd>`;
      b.context.classList.add('active');
    } else if (bld && !BUILDINGS[bld.type]?.neutral) {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'SELL' : '变卖'}<kbd>${K('sell')}</kbd>`;
      b.context.classList.add('danger');
    } else {
      ui.el.dockCtxLabel.innerHTML = `${en ? 'BASE' : '基地'}<kbd>${K('home')}</kbd>`;
    }
  }
  // 终极英雄单位主动技能按钮（仅选中泰坦/天启/航母时闪耀浮现）
  const skillBtn = ui.el.unitSkillBtn;
  if (skillBtn) {
    const heroUnits = units.filter(u => HERO_SKILLS[u.type]);
    const hero = heroUnits.find(u => !(u.skillCd > 0) && !(u.stun > 0)) || heroUnits[0];
    skillBtn.hidden = !hero;
    if (!hero && ui.game.hoverHeroSkill) {
      ui.game.hoverHeroSkill = false;
      ui.hideTip?.();
    }
    if (hero) {
      const spec = locHeroSkill(hero.type, HERO_SKILLS[hero.type]);
      const cd = hero.skillCd || 0;
      const pct = cd <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cd / spec.cooldown) * 100));
      const ready = cd <= 0 && !(hero.stun > 0) && !ui.game.paused;
      skillBtn.classList.toggle('ready', ready);
      skillBtn.classList.toggle('is-red', hero.type === 'apoc' || hero.type === 'kirov' || hero.type === 'volkov');
      skillBtn.classList.toggle('is-amber', hero.type === 'carrier');
      skillBtn.disabled = ui.game.paused || !!w.winner || !ready;
      skillBtn.style.setProperty('--cd', `${pct.toFixed(1)}%`);
      skillBtn.removeAttribute?.('title');
      skillBtn.setAttribute?.('aria-label', `${spec.name} (${K('heroSkill')})`);
      if (ui.el.unitSkillName) ui.el.unitSkillName.textContent = en ? spec.name : (HERO_SKILLS[hero.type].shortName || spec.name);
      if (ui.el.unitSkillState) {
        ui.el.unitSkillState.textContent = hero.juggernaut > 0 ? (en ? 'ACTIVE!' : '冲锋中!')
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
    const btn = ui.el.powerBtns?.[idx];
    if (!btn) return;
    const status = canCastPower(w, me, power.id);
    const cd = w.powerCd?.[me]?.[power.id] ?? 0;
    const pct = cd <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cd / power.cooldown) * 100));
    const aiming = ui.game.powerTarget === power.id;
    btn.classList.toggle('is-red', isRed);
    btn.classList.toggle('ready', status.ok && !ui.game.paused);
    btn.classList.toggle('on', aiming);
    btn.disabled = ui.game.paused || !!w.winner || (!status.ok && !aiming);
    btn.style.setProperty('--cd', `${pct.toFixed(1)}%`);
    btn.removeAttribute?.('title');
    btn.setAttribute?.('aria-label', `${power.name} (${power.hotkey})`);
    if (ui.el.powerNames?.[idx]) ui.el.powerNames[idx].textContent = power.name;
    if (ui.el.powerStates?.[idx]) {
      ui.el.powerStates[idx].textContent = aiming ? (en ? 'AIM' : '选目标') : cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : (en ? 'READY' : '就绪');
    }
  });
  // PR #15 战术狂热爆发键 & 战中战术三选一浮层实时刷新
  const rw = w.rewards;
  if (ui.el.surgeBtn && rw) {
    const activeLeft = Math.max(0, rw.surgeActiveUntil - w.tickCount);
    const pct = Math.min(100, Math.floor(rw.surge || 0));
    const ready = pct >= 100 && !ui.game.paused && !w.winner;
    ui.el.surgeBtn.style.setProperty('--surge', `${activeLeft > 0 ? 100 : pct}%`);
    ui.el.surgeBtn.classList.toggle('ready', ready && activeLeft <= 0);
    ui.el.surgeBtn.classList.toggle('active', activeLeft > 0);
    ui.el.surgeBtn.disabled = ui.game.paused || !!w.winner || (!ready && activeLeft <= 0);
    if (ui.el.surgeState) {
      ui.el.surgeState.textContent = activeLeft > 0 ? `${en ? 'SURGE ' : '狂热 '}${Math.ceil(activeLeft / TICK_RATE)}s`
        : pct >= 100 ? (en ? 'READY!' : '就绪!') : `${pct}%`;
    }
  }
  // V208 侧栏子阵营专属战地主动协议条与三选一战术抉择（移动端由 hudPanels 直接复用）
  updateDoctrineProtocol(ui);
  updateTacticalPicker(ui);
}

export function updateDoctrineProtocol(ui) {
  const w = ui.world, me = w.localSide;
  const en = isEn();
  const isRed = w.sides[me]?.faction === 'enemy';
  if (ui.el.doctrineWrap && ui.el.doctrineBtn) {
    const docSt = (!w.observing && !w.replaying && !w.rift) ? getDoctrineProtocol(w, me) : null;
    const wasShown = !ui.el.doctrineWrap.hidden;
    ui.el.doctrineWrap.hidden = !docSt;
    if (!docSt && wasShown) ui.hideTip?.();
    if (docSt) {
      const { spec, cdTicks, activeTicks, ready } = docSt;
      const pct = cdTicks <= 0 ? 100 : Math.max(0, Math.min(100, (1 - cdTicks / spec.cooldown) * 100));
      ui.el.doctrineBtn.style.setProperty('--doc-pct', `${activeTicks > 0 ? 100 : pct.toFixed(1)}%`);
      ui.el.doctrineBtn.classList.toggle('is-red', isRed);
      ui.el.doctrineBtn.classList.toggle('ready', ready && activeTicks <= 0 && !ui.game.paused);
      ui.el.doctrineBtn.classList.toggle('active', activeTicks > 0);
      ui.el.doctrineBtn.disabled = ui.game.paused || !!w.winner || (!ready && activeTicks <= 0);
      if (ui.el.doctrineIcon) ui.el.doctrineIcon.textContent = spec.icon;
      if (ui.el.doctrineLabel) ui.el.doctrineLabel.textContent = en ? spec.shortEn : spec.shortZh;
      if (ui.el.doctrineCd) {
        ui.el.doctrineCd.textContent = activeTicks > 0 ? `${Math.ceil(activeTicks / TICK_RATE)}s`
          : ready ? (en ? 'READY!' : '就绪!') : `${Math.ceil(cdTicks / TICK_RATE)}s`;
      }
    }
  }
}

export function updateTacticalPicker(ui) {
  const w = ui.world, me = w.localSide;
  const en = isEn();
  const rw = w.rewardsBySide?.[me] || w.rewards;
  const tp = ui.el.tacticalPicker;
  if (tp && rw) {
    const pending = !w.winner && !w.observing && !w.replaying ? rw.pendingChoice : null;
    tp.hidden = !pending;
    const isSurvivalChoice = !!(pending && pending.options?.every(o => String(o.id || '').startsWith('perk_')));
    const rerolls = isSurvivalChoice ? (w.survivalState?.rerollsLeft ?? pending?.rerollsLeft ?? 0) : 0;
    const key = pending ? `${en ? 'e' : 'z'}:${pending.title}:${rerolls}:${pending.options.map(o => o.id).join(',')}` : '';
    if (key !== ui.lastChoiceKey) {
      ui.lastChoiceKey = key;
      if (pending) {
        const setCounts = isSurvivalChoice
          ? Object.fromEntries(computeSurvivalSets(w.survivalState?.perks || []).map(s => [s.id, s.count]))
          : {};
        const rerollHtml = isSurvivalChoice
          ? `<button type="button" class="tp-reroll" id="tpRerollBtn"${rerolls <= 0 ? ' disabled' : ''}>🎲 ${en ? `Reroll (${rerolls})` : `刷新词条 (${rerolls})`}</button>`
          : '';
        tp.innerHTML = `<div class="tp-head"><div class="tp-head-txt"><b>${locText(pending.title)}</b><small>${locText(pending.subtitle)}</small></div>${rerollHtml}</div><div class="tp-cards">`
          + pending.options.map((rawOpt, idx) => {
            const opt = locSurvivalPerk(rawOpt);
            const setDef = rawOpt.build && SURVIVAL_SETS[rawOpt.build] ? SURVIVAL_SETS[rawOpt.build] : null;
            const nextN = setDef ? (setCounts[setDef.id] || 0) + 1 : 0;
            const setHint = setDef
              ? `<em class="tp-set-chip${nextN === 2 || nextN === 4 ? ' will-trigger' : ''}">${setDef.icon} ${en ? setDef.nameEn : setDef.nameZh} ${nextN}/4${nextN === 2 || nextN === 4 ? ' ★' : ''}</em>`
              : '';
            const choiceKey = ['F5', 'F7', 'F8'][idx] || `F${idx + 5}`;
            return `<button type="button" class="tp-card tone-${opt.tone || 'cyan'}${opt.core ? ' is-core' : ''}" data-choice="${opt.id}"><kbd>${choiceKey}</kbd><span>${opt.tag}</span><strong>${opt.name}</strong><p>${opt.desc}</p>${setHint}</button>`;
          }).join('') + '</div>';
        for (const btn of tp.querySelectorAll('.tp-card[data-choice]')) {
          btn.onclick = () => {
            ui.game.userPlay = true;
            ui.world.issueCommand(ui.world.localSide, { type: 'pickChoice', id: btn.dataset.choice });
            updateTacticalPicker(ui);
            ui.updateDock();
          };
        }
        const rrBtn = tp.querySelector('#tpRerollBtn');
        if (rrBtn) {
          rrBtn.onclick = () => {
            ui.game.userPlay = true;
            ui.world.issueCommand(ui.world.localSide, { type: 'rerollChoice' });
            ui.sound?.play?.({ type: 'select' });
            updateTacticalPicker(ui);
          };
        }
        // V56：底部已完整展示带 F5/F6/F7 热键的 3 选 1 战术卡时，不再在左上角敌方电台里重复塞 2 个阉割版按钮，避免新手困惑
        if (ui.el.evaChoices) {
          ui.el.evaChoices.hidden = true;
          ui.el.evaChoices.innerHTML = '';
        }
      } else {
        tp.innerHTML = '';
        if (ui.el.evaChoices) { ui.el.evaChoices.hidden = true; ui.el.evaChoices.innerHTML = ''; }
      }
    }
    // V56：三选一浮层弹出时自动让位隐藏左下角新手特训卡，彻底杜绝 45×132px 重叠遮字；选完自动恢复
    const obCard = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
    if (obCard && ui.game?.onboarding?.active) {
      obCard.hidden = !!pending;
    }
  }
}
