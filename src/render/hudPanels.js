// Red Alert L4 Tactical HUD Panels & L2 HudPanelRegistry Assembly
// Modular subsystem operating on the HudHost contract.

import { UNITS, BUILDINGS, UPGRADES, WEAPONS, UNIT_SKILLS, HERO_SKILLS, TICK_RATE } from '../config.js';
import { SIDE_COLORS } from './renderer.js';
import { portraitSvg } from './drama.js';
import { factionPowers, canCastPower } from '../sim/powers.js';
import { getDoctrineProtocol } from '../sim/doctrines.js';
import { computeCounterAdvisor } from './tacticalUx.js';
import { isEn, locArmor, locHeroSkill, locItemName, locPower, locStance, locSurvivalPerk, locText } from '../i18n.js';
import { cargoUsed } from '../sim/garrison.js';
import { canUseSmoke } from '../sim/teamplay.js';
import { unitServiceRecord } from './livingWorld.js';
import { unitPersona } from '../sim/chronicle.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../keybinds.js';
import { collectTacticalAlerts } from "../data/alertRules.js";
import { buildMicroTiles, computeEntityCombatStats, buildHoverCardData, collectSuperTimers, resolveSuperTimerTarget, computeTabSubgroupState, collectActiveBoss, collectAceSquad, collectBattleTicker, unitVetProgress, collectCasterSummary, collectProductionQueues, buildAimBannerData, collectTheaterEventPill, buildBuildingQueueChips, computeControlGroupSummary, collectWoundedUnitIds, collectMultiBuildingActions, collectSelectionStatusBadges, computeBuildGridCardMeta, buildPassengerChips, formatDockMultiStatus, formatDockSingleStatus } from "./hudSelectors.js";
import { defOfItem } from "./hudTooltips.js";

import { createHudPanelRegistry } from "../engine/hudController.js";

export function createUiHudPanels() {
  return createHudPanelRegistry([
    {
      id: "build_and_prod",
      order: 10,
      update: ui => {
        if (ui.scoreboard.board.hidden) {
          ui.updateBuildGrid();
          ui.updateProdStrip();
        } else if (ui.el.prodStrip) {
          ui.el.prodStrip.hidden = true;
        }
      },
    },
    {
      id: "survival_hud",
      order: 20,
      update: ui => ui.updateSurvival(),
    },
    {
      id: "theater_telemetry",
      order: 30,
      update: ui => {
        ui.updateSuperTimers();
        ui.updateBattleTicker();
        ui.updateCasterBar();
        ui.updateEventPill();
      },
    },
    {
      id: "combat_interactive_panels",
      order: 40,
      update: ui => {
        const w = ui.world;
        if (!w.observing && !w.replaying) {
          ui.updateSelInfo();
          ui.updateGroupBar();
          ui.updateDock();
          ui.updateAlertStrip();
          ui.updateCounterAdvisor();
          ui.updateHoverCard();
          ui.updateAceSquadBar();
          ui.updateBossBar();
          ui.updateAimBanner();
        } else {
          if (ui.el.cmdDock) ui.el.cmdDock.hidden = true;
          if (ui.el.groupBar) ui.el.groupBar.hidden = true;
          if (ui.el.tacticalPicker) ui.el.tacticalPicker.hidden = true;
          if (ui.el.alertStrip) ui.el.alertStrip.hidden = true;
          if (ui.el.advisorPill) ui.el.advisorPill.hidden = true;
          if (ui.el.selinfo) {
            const en = isEn();
            const obsSig = `${w.replaying ? "rp" : "ob"}:${en ? "e" : "z"}`;
            if (ui._selIdleSig !== obsSig) {
              ui._selIdleSig = obsSig;
              ui._selSingleHtml = "";
              ui._selMultiSig = "";
              ui.el.selinfo.innerHTML = w.replaying
                ? `<div class="sel-multi-hint">${en ? "🎬 Replay: [ / ] Highlights · V Vision · N Hotspot · Space Pause" : "🎬 录像回放：[ / ] 高光跳转 · V 切换视野 · N 跳战区 · 空格暂停"}</div>`
                : `<div class="sel-multi-hint">${en ? "👁 Spectator: V Vision · N Hotspot · +/- Speed · O Strategic Zoom" : "👁 观战模式：V 切换视野 · N 跳激战 · +/- 变速 · O 战略缩放"}</div>`;
            }
          }
          if (ui.el.slowMoBanner) ui.el.slowMoBanner.hidden = true;
          if (ui.el.hoverCard) ui.el.hoverCard.hidden = true;
          if (ui.el.aceSquadBar) ui.el.aceSquadBar.hidden = true;
          if (ui.el.bossBar) ui.el.bossBar.hidden = true;
          if (ui.el.prodStrip) ui.el.prodStrip.hidden = true;
          if (ui.el.aimBanner) ui.el.aimBanner.hidden = true;
        }
      },
    },
    {
      id: "slowmo_and_stack_layout",
      order: 50,
      update: ui => {
        ui.updateSlowMoHud();
        ui.layoutHudStacks();
      },
    },
  ]);
}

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
    const badge = button.querySelector('.bcount');
    badge.style.display = count ? 'block' : 'none';
    badge.textContent = !count ? '' : hs === 'hold' ? `⏸${count}` : hs === 'offline' ? `⏻${count}` : count;
    button.querySelector('.bprog').style.width = (progress.get(item) ?? 0) + '%';
  }
}

export function updateSelInfo(ui) {
  const w = ui.world;
  const en = isEn();
  const sel = [...ui.game.selection].map(id => w.entities.get(id)).filter(Boolean);
  if (!sel.length) {
    ui._selMultiSig = '';
    ui._selSingleHtml = '';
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
    if (ui._selIdleSig === idleSig) return;
    ui._selIdleSig = idleSig;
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
    ui.el.selinfo.innerHTML = `<div class="sel-macro-bar">${chips.join('')}</div>${qTxt}`;
    return;
  }
  ui._selIdleSig = '';
  if (sel.length === 1) {
    ui._selMultiSig = '';
    const e = sel[0];
    const def = ui.world.defOf(e);
    const eName = locItemName(e.type, def.name);
    const binds = ui.game.keybinds || DEFAULT_KEYBINDS;
    const sep = en ? ' · ' : '　';
    let html = `<b style="color:${SIDE_COLORS[ui.world.paint(e.side)]}">${eName}</b>${sep}HP ${Math.ceil(e.hp)}/${Math.ceil(e.maxHp)}`;
    if (e.maxShield > 0) html += `${sep}<span style="color:#6df2ff">🛡 ${Math.ceil(e.shield || 0)}/${e.maxShield}</span>`;
    if ((e.level || 0) > 0) html += `${sep}<span class="vet">★ ${en ? 'Vet' : '老兵'} Lv${e.level + 1}</span>`;
    for (const b of collectSelectionStatusBadges(ui.world, e, en)) {
      html += `${sep}<span style="color:${b.color}">${b.text}</span>`;
    }
    const st = computeEntityCombatStats(ui.world, e);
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
        const vip = ui.world.entities.get(e.order.targetId);
        const vName = vip ? locItemName(vip.type, ui.world.defOf(vip).name) : (en ? 'Ally' : '友军');
        html += `${sep}<span style="color:#62f4ff">🛡 ${en ? `Escorting ${vName}` : `护航：${vName}`}</span>`;
      } else {
        html += `${sep}${locStance(e.order.type)}`;
      }
    }
    if (e.kind === 'unit' && e.oq?.length) html += en ? `${sep}Queue×${e.oq.length} (Shift)` : `　队列×${e.oq.length}（Shift 追加）`;
    if (e.kind === 'unit') {
      const persona = unitPersona(e, ui.world);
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
      html += `<div class="sel-dossier"><div class="sel-portrait">${portrait}</div><div class="sel-dossier-body"><div class="sel-dossier-head"><b>${pName}</b>${miracle}</div><div class="sel-service">${unitServiceRecord(e, ui.world.tickCount, en)}</div>${xpHtml}${bond}${memHtml}</div></div>`;
    }
    if (e.kind === 'building' && e.queue?.length) {
      const qName = locItemName(e.queue[0], defOfItem(e.queue[0]).name);
      html += `<br>${UPGRADES[e.queue[0]] ? (en ? 'Researching' : '研发中') : (en ? 'Building' : '生产中')}${en ? ': ' : '：'}${qName} ×${e.queue.length}`;
      if (e.side === ui.world.localSide && !ui.world.observing && !ui.world.replaying) {
        const chips = buildBuildingQueueChips(ui.world, e, en, 6);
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
    if (e.side === ui.world.localSide && !ui.world.observing && !ui.world.replaying && (e.type === 'harvester' || e.type === 'mcv')) {
      const idleGuards = ui.world.unitsOf(e.side).filter(u => u.weapon && u.id !== e.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length)).length;
      const retBtn = e.type === 'harvester' && (e.load || 0) > 0
        ? `<button type="button" class="sel-loop-btn on" data-return-id="${e.id}" title="${en ? 'Return immediately to nearest online Refinery to deposit ore [D]' : '立即中断采矿返回最近精炼厂卸矿变现 [D]'}">🚛 ${en ? `Return $${Math.round(e.load)}` : `卸矿 $${Math.round(e.load)}`} [${keyLabel(binds, 'deploy')}]</button>`
        : '';
      const guardBtn = `<button type="button" class="sel-loop-btn${idleGuards > 0 ? ' on' : ''}" data-escort-vip="${e.id}"${idleGuards === 0 ? ' disabled' : ''} title="${en ? 'Assign up to 2 nearest idle combat units to dynamically escort this unit' : '立即派遣最近 2 支空闲作战单位绑定贴身护航'}">🛡 ${en ? `Call Escort (${Math.min(2, idleGuards)})` : `呼叫护航 (${Math.min(2, idleGuards)})`}</button>`;
      html += `<div class="sel-prod-bar">${retBtn}${guardBtn}</div>`;
    }
    if (e.kind === 'unit' && e.weapon && e.side === ui.world.localSide && !ui.world.observing && !ui.world.replaying) {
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
      if (occ > 0 && e.side === ui.world.localSide && !ui.world.observing && !ui.world.replaying) {
        const pax = buildPassengerChips(ui.world, e, en);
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
      if (e.side === ui.world.localSide && !ui.world.observing && !ui.world.replaying) {
        const pax = buildPassengerChips(ui.world, e, en);
        if (pax.length) {
          html += `<div class="sel-pax-chips">${pax.map(p => {
            const barCol = p.hpPct > 55 ? '#5ef29e' : p.hpPct > 28 ? '#ffd166' : '#ff6254';
            const vet = p.level > 0 ? `<em>★${p.level + 1}</em>` : '';
            return `<button type="button" class="sel-pax-chip" data-unload-entity="${e.id}" data-unload-idx="${p.index}" title="${en ? `Click to unload ${p.label} (${p.hpPct}% HP) individually near shore` : `点击近岸单独卸载 ${p.label}（${p.hpPct}% 血量）`}">${p.label}${vet} <span class="pax-exit">↗</span><i style="width:${p.hpPct}%;background:${barCol}"></i></button>`;
          }).join('')}</div>`;
        }
        const idleGuards = ui.world.unitsOf(e.side).filter(u => u.weapon && u.id !== e.id && (!u.order || u.order.type === 'idle') && !(u.oq?.length)).length;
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
      if ((e.type === 'barracks' || e.type === 'factory') && e.side === ui.world.localSide) {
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
        if (e.side === ui.world.localSide && !e.poweredOff && ((e.queue?.length || 0) > 0 || e.prodPaused)) {
          html += `<div class="sel-prod-bar"><button type="button" class="sel-loop-btn${e.prodPaused ? ' on' : ''}" data-hold-prod="${e.id}" title="${en ? 'Classic ON HOLD: pause build/research while preserving 100% progress' : '经典红警暂挂：暂停建造/研发并完整保留当前进度'}">${e.prodPaused ? (en ? '▶ Resume Queue' : '▶ 恢复建造') : (en ? '⏸ Hold Queue' : '⏸ 暂挂建造')}</button></div>`;
        }
        html += `<br>${en ? 'Right-click map to set rally point' : '右键地图设集结点'}`;
      }
    }
    if (e.kind === 'building' && e.poweredOff) {
      const drain = -(BUILDINGS[e.type]?.power || 0);
      const restoreHint = ui.world.rift
        ? (en ? 'Click button below to Restore' : '点击下方按钮恢复供电')
        : (en ? 'Press U to Restore' : '按 U 恢复供电');
      html += `<br><span style="color:#ffbe4d">⏻ ${en ? `Powered Off (Saving +${drain}⚡) · ${restoreHint}` : `手动断电待机中（节电 +${drain}⚡）· ${restoreHint}`}</span>`;
    } else if (e.kind === 'building' && e.weapon && (ui.world.power[e.side]?.low || e.stun > 0)) {
      html += `<br><span style="color:#ffbe4d">⚡ ${e.stun > 0 ? (en ? 'EMP Disabled — Weapon Offline' : 'EMP 瘫痪中 · 防御火力暂时离线') : (en ? 'Low Power — Defense Turret Offline!' : '电力不足 · 防御炮塔已停机！请速补电厂')}</span>`;
    }
    if (e.kind === 'building' && e.type !== 'yard' && e.side === ui.world.localSide && (BUILDINGS[e.type]?.power || 0) < 0) {
      const drain = -BUILDINGS[e.type].power;
      const uKeyTag = ui.world.rift ? '' : ' [U]';
      const pwrLbl = e.poweredOff
        ? (en ? `Restore Power (+${drain}⚡)${uKeyTag}` : `恢复供电${uKeyTag}`)
        : (en ? `Power OFF (Save ${drain}⚡)${uKeyTag}` : `断电节能 (-${drain}⚡)${uKeyTag}`);
      html += `<div class="sel-prod-bar"><button type="button" class="sel-pwr-btn${e.poweredOff ? ' off' : ''}" data-pwr-id="${e.id}" title="${en ? `Toggle selective building power to rescue low-power defenses${uKeyTag}` : `选择性切断建筑电力以紧急恢复前线防御塔供电${uKeyTag}`}">⏻ ${pwrLbl}</button></div>`;
    }
    if (e.kind === 'building' && e.weapon && e.side === ui.world.localSide) {
      const ft = e.focusTargetId != null ? ui.world.entities.get(e.focusTargetId) : null;
      if (ft && !ft.dead) {
        const ftName = locItemName(ft.type, ui.world.defOf(ft).name);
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
      if (e.type === 'yard' && !ui.world.rift) {
        const dk = keyLabel(binds, 'deploy');
        html += `<div class="sel-multi-hint">${en ? `Press ${dk} to Pack into MCV (relocate base!)` : `按 ${dk} 打包为基地车（转移基地/躲核弹！）`}</div>`;
      }
    }
    const tabStSingle = computeTabSubgroupState(ui.world, ui.game.selection, ui.input?._tabPool, en);
    if (tabStSingle) {
      html += `<div class="sel-tab-bar"><kbd>TAB</kbd>${tabStSingle.types.map(t =>
        `<button type="button" class="sel-tab-btn${t.active ? ' active' : ''}" data-tab-type="${t.type}">${t.label}×${t.count}</button>`,
      ).join('')}<button type="button" class="sel-tab-all" data-tab-restore="1" title="${en ? 'Restore full mixed army selection' : '一键还原完整混编部队'}">↩ ${en ? `All ${tabStSingle.poolCount}` : `全选 ${tabStSingle.poolCount}`}</button></div>`;
    }
    if (ui._selSingleHtml !== html) {
      ui._selSingleHtml = html;
      ui.el.selinfo.innerHTML = html;
    }
    return;
  }
  ui._selSingleHtml = '';
  const groups = new Map();
  let vet = 0, totalDps = 0, wounded = 0;
  for (const e of sel) {
    const rec = groups.get(e.type) || { type: e.type, name: locItemName(e.type, ui.world.defOf(e).name), count: 0, hp: 0, maxHp: 0, vet: 0 };
    rec.count++;
    rec.hp += e.hp;
    rec.maxHp += e.maxHp;
    if ((e.level || 0) > 0) { rec.vet++; vet++; }
    if (e.hp <= e.maxHp * 0.5) wounded++;
    const st = computeEntityCombatStats(ui.world, e);
    if (st?.dps) totalDps += st.dps;
    groups.set(e.type, rec);
  }
  const tiles = buildMicroTiles(ui.world, sel, en, 16);
  const tileSig = tiles.map(t => `${t.id}:${Math.round(t.hpPct / 4)}:${t.vet}:${t.isMvp ? 1 : 0}`).join(',');
  const combatUnits = sel.filter(u => u.kind === 'unit' && u.weapon && u.side === ui.world.localSide);
  const holdFireCnt = combatUnits.filter(u => u.holdFire).length;
  const bulkBlds = (!ui.world.observing && !ui.world.replaying) ? collectMultiBuildingActions(ui.world, sel, en) : null;
  const bulkSig = bulkBlds ? bulkBlds.actions.map(a => `${a.kind}:${a.active ? 1 : 0}:${a.ids.length}`).join(',') : '';
  const tabStMulti = computeTabSubgroupState(ui.world, ui.game.selection, ui.input?._tabPool, en);
  const tabSig = tabStMulti ? `${tabStMulti.activeType || ''}:${tabStMulti.poolCount}:${tabStMulti.types.map(t => `${t.type}${t.count}`).join(',')}` : '';
  const sig = [...groups.values()].map(g => `${g.type}:${g.count}:${Math.round(g.hp * 10 / Math.max(1, g.maxHp))}:${g.vet}`).join('|') + `|${totalDps}|${wounded}|${holdFireCnt}|${bulkSig}|${en}|${tileSig}|${tabSig}`;
  if (ui._selMultiSig === sig) return;
  ui._selMultiSig = sig;
  const woundedUnitIds = !bulkBlds ? collectWoundedUnitIds(ui.world, ui.game.selection, 0.5) : [];
  const woundBtn = !bulkBlds && wounded > 0
    ? `<button type="button" class="sel-wounded-btn" data-sel-wounded="1" title="${en ? 'Click: isolate wounded (<50% HP) · Right-click: Retreat wounded · Shift+Click: keep healthy' : '左键单选残血(<50%) · 右键全员撤修 · Shift+左键剔除残血'}">🔧 ${en ? `Wounded ×${wounded}` : `残血 ×${wounded}`}</button>`
      + (woundedUnitIds.length > 0 && !ui.world.observing && !ui.world.replaying
        ? `<button type="button" class="sel-wounded-btn" data-retreat-wounded="1" title="${en ? 'Peel & reverse-retreat wounded units [Alt+W] to Repair Bay / Hospital while healthy frontline stays selected' : '一键令编队内所有残血单位倒车撤修 [Alt+W]，同时保留健康主力继续作战'}">↩</button>`
        : '')
    : '';
  const holdFireBtn = combatUnits.length > 0 && !ui.world.observing && !ui.world.replaying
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
  ui.el.selinfo.innerHTML = `${armyHead}${bulkBarHtml}${tabBarHtml}<div class="sel-pills">${pills}</div>${microHtml}${hint}`;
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
      const proActive = !!(ui.input.reverseMode || ui.input.patrolMode || ui.input.forceFireMode);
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
  // V208 侧栏子阵营专属战地主动协议条刷新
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
  const tp = ui.el.tacticalPicker;
  if (tp && rw) {
    const pending = !w.winner && !w.observing && !w.replaying ? rw.pendingChoice : null;
    tp.hidden = !pending;
    const key = pending ? `${en ? 'e' : 'z'}:${pending.title}:${pending.options.map(o => o.id).join(',')}` : '';
    if (key !== ui.lastChoiceKey) {
      ui.lastChoiceKey = key;
      if (pending) {
        tp.innerHTML = `<div class="tp-head"><b>${locText(pending.title)}</b><small>${locText(pending.subtitle)}</small></div><div class="tp-cards">`
          + pending.options.map((rawOpt, idx) => {
            const opt = locSurvivalPerk(rawOpt);
            return `<button type="button" class="tp-card tone-${opt.tone || 'cyan'}${opt.core ? ' is-core' : ''}" data-choice="${opt.id}"><kbd>F${idx + 5}</kbd><span>${opt.tag}</span><strong>${opt.name}</strong><p>${opt.desc}</p></button>`;
          }).join('') + '</div>';
        for (const btn of tp.querySelectorAll('.tp-card[data-choice]')) {
          btn.onclick = () => {
            ui.game.userPlay = true;
            ui.world.issueCommand(ui.world.localSide, { type: 'pickChoice', id: btn.dataset.choice });
            ui.updateDock();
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

// V47 顶栏动态实时战区反制建议一键胶囊（严守迷雾，零 DOM 抖动）
export function updateCounterAdvisor(ui) {
  const el = ui.el.advisorPill;
  if (!el) return;
  const adv = computeCounterAdvisor(ui.world, ui.world.localSide, { en: isEn() });
  el.hidden = !adv;
  if (!adv) { ui._advSig = ''; return; }
  const actKey = adv.action ? `${adv.action.type || ''}:${adv.action.item || ''}:${adv.action.id ?? ''}` : '';
  const sig = `${adv.id}:${adv.text}:${adv.cta}:${adv.canAfford}:${actKey}`;
  if (sig === ui._advSig) return;
  ui._advSig = sig;
  el.className = `tone-${adv.tone || 'amber'}${adv.canAfford ? '' : ' cant-afford'}`;
  el.innerHTML = `<span>${adv.icon} ${adv.text}</span><em>${adv.cta}</em>`;
  ui._lastAdv = adv;
  el.onmouseover = () => {
    const cur = ui._lastAdv;
    if (!cur) return;
    if (cur.focusPt) ui.game.hoverCoordBeacon = cur.focusPt;
    if (cur.highlightIds?.length) ui.game.hoverHudIds = new Set(cur.highlightIds);
  };
  el.onmouseleave = () => {
    ui.game.hoverCoordBeacon = null;
    if (ui._lastAdv?.highlightIds?.length) ui.game.hoverHudIds = null;
  };
  el.onclick = () => {
    ui.game.userPlay = true;
    ui.game.hoverCoordBeacon = null;
    if (adv.highlightIds?.length) ui.game.hoverHudIds = null;
    const ok = ui.world.issueCommand(ui.world.localSide, adv.action);
    if (ok) ui.sound?.play?.({ type: 'select' });
    else ui.sound?.play?.({ type: 'error' });
    ui._advSig = '';
    ui.update();
  };
}

// V47/V51 0.25x 战术子弹时间 & 智能后勤副官顶栏按钮同步
export function updateSlowMoHud(ui) {
  const en = isEn();
  const on = !!ui.game.tacticalSlow && !ui.game.isLan && !ui.world.observing && !ui.world.replaying && !ui.world.winner;
  if (ui.el.slowMoBtn) {
    ui.el.slowMoBtn.hidden = !!ui.game.isLan || !!ui.world.observing || !!ui.world.replaying;
    ui.el.slowMoBtn.classList.toggle('active', on);
    ui.el.slowMoBtn.setAttribute('aria-pressed', String(on));
  }
  if (ui.el.autoMacroBtn) {
    const hideMacro = !!ui.world.rift || !!ui.world.observing || !!ui.world.replaying;
    ui.el.autoMacroBtn.hidden = hideMacro;
    if (!hideMacro) {
      const autoOn = !!ui.world.autoMacro?.[ui.world.localSide];
      ui.el.autoMacroBtn.classList.toggle('active', autoOn);
      ui.el.autoMacroBtn.setAttribute('aria-pressed', String(autoOn));
      ui.el.autoMacroBtn.textContent = en ? (autoOn ? '⚙ AUTO' : 'AUTO') : (autoOn ? '⚙ 副官' : '副官');
      if (!ui._autoMacroBound) {
        ui._autoMacroBound = true;
        ui.el.autoMacroBtn.onclick = () => {
          if (ui.world.winner || ui.world.observing || ui.world.replaying) return;
          const cur = !!ui.world.autoMacro?.[ui.world.localSide];
          ui.world.issueCommand(ui.world.localSide, { type: 'setAutoMacro', enabled: !cur });
          ui.updateSlowMoHud();
        };
      }
    }
  }
  if (ui.el.slowMoBanner) ui.el.slowMoBanner.hidden = !on;
  if (typeof document !== 'undefined') document.body?.classList?.toggle('tactical-slow', on);
}

// PR #36 右上角可交互战场态势警报胶囊刷新（签名缓存防 DOM 抖动，点击可靠）
export function updateAlertStrip(ui) {
  const el = ui.el.alertStrip;
  if (!el) return;
  const alerts = collectTacticalAlerts(ui.world, isEn());
  el.hidden = !alerts.length;
  if (!alerts.length) {
    if (ui._alertSig !== '') { ui._alertSig = ''; el.innerHTML = ''; }
    else if (el.innerHTML) { el.innerHTML = ''; }
    return;
  }
  const sig = alerts.map(a => `${a.kind}:${a.label}:${a.count ?? ''}:${a.canShed ? 1 : 0}:${a.id ?? ''}:${a.item ?? ''}:${a.x != null ? Math.round(a.x) : ''}:${a.y != null ? Math.round(a.y) : ''}`).join('|');
  if (ui._alertSig === sig) return;
  ui._alertSig = sig;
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
export function updateHoverCard(ui) {
  const el = ui.el.hoverCard;
  if (!el) return;
  const pickerOpen = !!(ui.el.tacticalPicker && !ui.el.tacticalPicker.hidden)
    || !!(ui.el.modulePicker && !ui.el.modulePicker.hidden);
  if (pickerOpen) {
    el.hidden = true;
    ui._hoverSig = '';
    return;
  }
  const hid = ui.game.hoverId;
  const redundant = hid != null && ui.game.selection.size === 1 && ui.game.selection.has(hid);
  const ent = (hid != null && !redundant && !ui.world.winner) ? ui.world.entities.get(hid) : null;
  const selUnits = ent && ui.game.selection.size
    ? [...ui.game.selection].map(id => ui.world.entities.get(id)).filter(u => u && !u.dead && u.kind === 'unit')
    : null;
  const data = ent ? buildHoverCardData(ui.world, ent, isEn(), selUnits) : null;
  el.hidden = !data;
  if (!data) { ui._hoverSig = ''; return; }
  // V87 新手特训卡 (#onboardCard) 可见时自动停靠画布右下角，杜绝左下角层级遮挡
  const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
  el.classList.toggle('dock-right', !!(obEl && !obEl.hidden));
  const sig = `${isEn() ? 'e' : 'z'}:${ent.id}:${data.name}:${data.relLabel}:${data.hpText}:${data.shieldPct ?? ''}:${data.tags.map(t => t.text).join(',')}:${data.matchup?.label ?? ''}:${data.note}`;
  if (ui._hoverSig === sig) return;
  ui._hoverSig = sig;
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
export function updateSuperTimers(ui) {
  const el = ui.el.swTimers;
  if (!el) return;
  const timers = collectSuperTimers(ui.world, isEn(), ui.game.keybinds || DEFAULT_KEYBINDS);
  el.hidden = !timers.length;
  if (!timers.length) { ui._swSig = ''; return; }
  const en = isEn();
  const swK = keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'superweapon');
  const sig = timers.map(t => {
    const nav = resolveSuperTimerTarget(ui.world, t.side);
    return `${t.side}:${t.label}:${t.clock}:${t.urgent ? 1 : 0}:${nav ? nav.action : 'none'}`;
  }).join('|') + `|${en ? 1 : 0}|${swK}`;
  if (ui._swSig === sig) return;
  ui._swSig = sig;
  const ION_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3 9h4.2L6.6 15 13 7H8.8L9.4 1z"/></svg>';
  const NUKE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.1" fill="currentColor"/><path fill="currentColor" d="M8 1.4a6.6 6.6 0 0 1 5.7 3.3l-2.6 1.5A3.6 3.6 0 0 0 8 4.4V1.4zm5.7 9.9A6.6 6.6 0 0 1 8 14.6v-3a3.6 3.6 0 0 0 3.1-1.8l2.6 1.5zM2.3 4.7A6.6 6.6 0 0 0 2.3 11.3l2.6-1.5a3.6 3.6 0 0 1 0-3.6L2.3 4.7z"/></svg>';
  el.innerHTML = timers.map(t => {
    const nav = resolveSuperTimerTarget(ui.world, t.side);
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
export function updateEventPill(ui) {
  const el = ui.el.eventPill;
  if (!el) return;
  const data = collectTheaterEventPill(ui.world, isEn());
  if (!data) {
    if (!el.hidden) el.hidden = true;
    ui._eventPillSig = '';
    return;
  }
  el.hidden = false;
  const sig = `${data.kind}:${data.clock}:${isEn() ? 'e' : 'z'}`;
  if (ui._eventPillSig === sig) return;
  ui._eventPillSig = sig;
  el.className = `ev-pill tone-${data.kind}`;
  el.innerHTML = `<span class="ev-ico">${data.icon}</span><b>${data.title}</b><span class="ev-clk">${data.clock}</span><small>${data.effect}</small>`;
}

// PR #39 左中侧实时可点击战地编年简报栏刷新（签名缓存零抖动；新手特训卡显示时自动避让防重叠）
export function updateBattleTicker(ui) {
  const el = ui.el.battleTicker;
  if (!el) return;
  const choiceOpen = !ui.world.winner && !ui.world.observing && !ui.world.replaying && !!ui.world.rewards?.pendingChoice;
  const obEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
  const obOpen = !!(obEl && !obEl.hidden);
  if (choiceOpen || obOpen) { el.hidden = true; return; }
  const rows = collectBattleTicker(ui.world, isEn());
  el.hidden = !rows.length;
  if (!rows.length) { ui._btSig = ''; return; }
  const sig = rows.map(r => `${r.tick}:${r.kind}:${r.text}`).join('|');
  if (ui._btSig === sig) return;
  ui._btSig = sig;
  el.innerHTML = rows.map(r => {
    const jump = r.x != null && r.y != null;
    const tag = jump ? `button type="button" data-x="${r.x}" data-y="${r.y}"` : 'div';
    const close = jump ? 'button' : 'div';
    return `<${tag} class="bt-row${jump ? ' jump' : ''}" style="--bt-col:${r.color}"><span class="bt-time">${r.clock}</span><span class="bt-text">${r.text}</span>${jump ? '<span class="bt-pin">⌖</span>' : ''}</${close}>`;
  }).join('');
}

// PR #40 电竞观战 / 录像回放顶部双边对比播报条刷新
export function updateCasterBar(ui) {
  const el = ui.el.casterBar;
  if (!el) return;
  const en = isEn();
  const data = collectCasterSummary(ui.world, en);
  el.hidden = !data;
  if (!data) { ui._casterSig = ''; return; }
  const { left, right, leftShare, modeTag } = data;
  const obsVis = ui.world.observerVision || null;
  const leftTech = ui.world.upgrades?.[left.leadSide]?.owned?.size || 0;
  const rightTech = ui.world.upgrades?.[right.leadSide]?.owned?.size || 0;
  const sig = `${en}|${obsVis || 'all'}|${modeTag}|${left.credits}:${left.armyValue}:${left.killsValue}:${leftTech}:${left.aces}:${left.landmarks}:${left.superStatus?.label || ''}:${left.queues.join(',')}|${right.credits}:${right.armyValue}:${right.killsValue}:${rightTech}:${right.aces}:${right.landmarks}:${right.superStatus?.label || ''}:${right.queues.join(',')}`;
  if (ui._casterSig === sig) return;
  ui._casterSig = sig;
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
export function updateProdStrip(ui) {
  const el = ui.el.prodStrip;
  if (!el) return;
  if (!ui.scoreboard.board.hidden) { el.hidden = true; return; }
  const en = isEn();
  const rows = collectProductionQueues(ui.world, en, ui.game.keybinds || DEFAULT_KEYBINDS);
  el.hidden = !rows.length;
  if (!rows.length) { ui._prodStripSig = ''; return; }
  const sig = `${en}|${ui.tab}|` + rows.map(r => `${r.id}:${r.badge}:${r.item}:${r.count}:${Math.floor(r.pct / 2)}:${r.etaSec ?? ''}:${r.loop ? 1 : 0}:${r.ready ? 1 : 0}:${r.lowPower ? 1 : 0}:${r.paused ? 1 : 0}:${r.onHold ? 1 : 0}`).join('|');
  if (ui._prodStripSig === sig) return;
  ui._prodStripSig = sig;
  el.innerHTML = rows.map(r => {
    const cls = `ps-pill${r.ready ? ' ready' : ''}${r.paused && !r.ready ? ' paused' : ''}${r.loop ? ' loop' : ''}${r.lowPower && !r.ready && !r.paused ? ' low' : ''}${r.tab === ui.tab ? ' active-tab' : ''}`;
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
export function updateAceSquadBar(ui) {
  const el = ui.el.aceSquadBar;
  if (!el) return;
  const en = isEn();
  const rows = collectAceSquad(ui.world, ui.world.localSide, en);
  el.hidden = !rows.length;
  if (!rows.length) { ui._aceSig = ''; return; }
  const doc = typeof document !== 'undefined' ? document : null;
  const evaEl = doc?.getElementById('evaComms');
  const objEl = doc?.getElementById('campaignObj');
  const swEl = ui.el.swTimers;
  const evaOpen = !!(evaEl && !evaEl.hidden);
  const objOpen = !!(objEl && !objEl.hidden);
  const swOpen = !!(swEl && !swEl.hidden);
  el.classList.toggle('below-eva', evaOpen);
  el.classList.toggle('below-obj', !evaOpen && objOpen);
  el.classList.toggle('below-sw', !evaOpen && swOpen);
  const selSig = rows.map(r => `${r.id}:${ui.game.selection.has(r.id) ? 1 : 0}:${Math.round(r.hpPct / 3)}:${r.critical ? 1 : 0}:${r.shieldPct ?? ''}:${r.shred}:${r.suppressed ? 1 : 0}:${r.stunSec}:${r.ironSec}:${r.skillReady ? 1 : 0}:${r.kills}`).join('|');
  const sig = `${en}|${selSig}`;
  if (ui._aceSig === sig) return;
  ui._aceSig = sig;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  el.innerHTML = rows.map(r => {
    const selected = ui.game.selection.has(r.id);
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
  if (!ui._aceBound) {
    ui._aceBound = true;
    el.onclick = e => {
      if (ui.world.winner || ui.world.observing || ui.world.replaying) return;
      const ultBtn = e.target?.closest?.('[data-ult-id]');
      if (ultBtn) {
        e.stopPropagation();
        const uid = Number(ultBtn.dataset.ultId);
        const u = ui.world.entities.get(uid);
        if (u && !u.dead) {
          ui.game.userPlay = true;
          ui.game.selection = new Set([uid]);
          const ok = ui.world.issueCommand(ui.world.localSide, { type: 'unitSkill', ids: [uid] });
          ui.sound?.play?.({ type: ok ? 'select' : 'error', heavy: true });
          ui.renderer?.focusTarget?.(u.x, u.y, 1.0);
          ui._aceSig = '';
          ui.updateAceSquadBar();
          ui.updateSelInfo();
          ui.updateDock();
        }
        return;
      }
      const retBtn = e.target?.closest?.('[data-retreat-id]');
      if (retBtn) {
        e.stopPropagation();
        const rid = Number(retBtn.dataset.retreatId);
        const u = ui.world.entities.get(rid);
        if (u && !u.dead) {
          ui.game.userPlay = true;
          ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids: [rid] });
          ui.renderer?.focusTarget?.(u.x, u.y, 1.0);
        }
        return;
      }
      const card = e.target?.closest?.('[data-ace-id]');
      if (!card) return;
      const id = Number(card.dataset.aceId);
      const u = ui.world.entities.get(id);
      if (!u || u.dead) return;
      ui.game.userPlay = true;
      const alreadySole = ui.game.selection.size === 1 && ui.game.selection.has(id);
      if (e.shiftKey) {
        if (ui.game.selection.has(id)) ui.game.selection.delete(id);
        else ui.game.selection.add(id);
      } else {
        ui.game.selection = new Set([id]);
      }
      if (alreadySole || e.detail >= 2) {
        ui.renderer?.focusTarget?.(u.x, u.y, 0.9);
        ui.game.userCam = true;
      }
      ui.sound?.play?.({ type: 'select', heavy: true });
      ui._aceSig = '';
      ui.updateSelInfo();
      ui.updateDock();
      ui.updateAceSquadBar();
    };
    // V172 悬停王牌卡片同步点亮 3D 战场金色定位环 + 右键王牌卡片直接紧急撤退回修
    el.onmouseover = e => {
      const card = e.target?.closest?.('[data-ace-id]');
      if (!card) return;
      const id = Number(card.dataset.aceId);
      if (Number.isFinite(id)) ui.game.hoverHudIds = new Set([id]);
    };
    el.onmouseleave = () => {
      if (ui.game.hoverHudIds?.size) ui.game.hoverHudIds = new Set();
    };
    el.oncontextmenu = e => {
      const card = e.target?.closest?.('[data-ace-id]');
      if (!card || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      e.preventDefault();
      const id = Number(card.dataset.aceId);
      const u = ui.world.entities.get(id);
      if (!u || u.dead) return;
      ui.game.userPlay = true;
      ui.world.issueCommand(ui.world.localSide, { type: 'retreatRepair', ids: [id] });
      ui.sound?.play?.({ type: 'order' });
    };
  }
}

// V50 顶置电影级敌方旗舰 / Boss 压迫感血条 + 实时蓄力读条与一键 EMP 打断
export function updateBossBar(ui) {
  const el = ui.el.bossBar;
  if (!el) return;
  const dramaEl = typeof document !== 'undefined' ? document.getElementById('dramaBanner') : null;
  const dramaOpen = !!(dramaEl && !dramaEl.hidden);
  const aimOpen = !!(ui.el.aimBanner && !ui.el.aimBanner.hidden);
  const casterOpen = !!(ui.el.casterBar && !ui.el.casterBar.hidden);
  if (dramaOpen || aimOpen || casterOpen) { el.hidden = true; return; }
  const en = isEn();
  const boss = collectActiveBoss(ui.world, ui.world.localSide, en);
  el.hidden = !boss;
  if (!boss) { ui._bossSig = ''; ui._bossData = null; return; }
  ui._bossData = boss;
  const slowOpen = !!(ui.el.slowMoBanner && !ui.el.slowMoBanner.hidden);
  el.classList.toggle('below-slow', slowOpen);
  el.classList.toggle('phase-2', boss.phase >= 2);
  el.classList.toggle('casting', !!boss.telegraph);
  const tgSig = boss.telegraph ? `${boss.telegraph.label}:${boss.telegraph.remSec}:${Math.round(boss.telegraph.pct / 4)}:${boss.canQuickEmp ? 1 : 0}` : '';
  const sig = `${en}|${boss.id}|${boss.phase}|${boss.hp}|${boss.shield}|${boss.shred}|${boss.stunned ? 1 : 0}|${tgSig}`;
  if (ui._bossSig === sig) return;
  ui._bossSig = sig;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const phaseTag = boss.phase >= 2
    ? (en ? '☠ PHASE II · OVERDRIVE' : '☠ 二阶段 · 过载狂暴')
    : (en ? 'PHASE I' : '阶段 I');
  const tags = [];
  if (boss.shred >= 3) tags.push(`<span class="bb-tag hot">${en ? '🔥 SHRED ×3 · SHATTER READY' : '🔥 破甲 ×3 · 可爆裂处决'}</span>`);
  else if (boss.shred > 0) tags.push(`<span class="bb-tag warn">${en ? `🔥 SHRED ×${boss.shred}` : `🔥 破甲 ×${boss.shred}`}</span>`);
  if (boss.stunned) tags.push(`<span class="bb-tag emp">${en ? '⚡ EMP STUNNED' : '⚡ EMP 瘫痪'}</span>`);
  const scatK = keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'sell');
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
  if (!ui._bossBound) {
    ui._bossBound = true;
    el.onclick = e => {
      const b = ui._bossData;
      if (!b || ui.world.winner || ui.world.observing || ui.world.replaying) return;
      if (e.target?.closest?.('[data-boss-emp]')) {
        e.stopPropagation();
        ui.game.userPlay = true;
        ui.world.issueCommand(ui.world.localSide, { type: 'power', power: 'emp', x: b.x, y: b.y });
        ui.renderer?.focusTarget?.(b.x, b.y, 1.1);
        ui._bossSig = '';
        ui.updateBossBar();
        return;
      }
      ui.renderer?.focusTarget?.(b.x, b.y, 1.0);
      ui.game.userCam = true;
      ui.sound?.play?.({ type: 'select' });
    };
  }
}

// PR #44 顶部中央火控瞄准态实时横幅刷新（签名缓存防抖，实时显示杀伤圈锁定敌军数量）
export function updateAimBanner(ui) {
  const el = ui.el.aimBanner;
  if (!el) return;
  const en = isEn();
  const data = buildAimBannerData(ui.world, ui.game, ui.input, en);
  el.hidden = !data;
  if (!data) { ui._aimSig = ''; return; }
  const sig = `${en}|${data.mode}|${data.tone}|${data.title}|${data.badge}|${data.hot ? 1 : 0}|${ui.world.rift ? 1 : 0}`;
  if (ui._aimSig === sig) return;
  ui._aimSig = sig;
  el.className = `tone-${data.tone}${ui.world.rift ? ' in-rift' : ''}`;
  el.innerHTML = `<span class="ab-ico">${data.icon}</span>`
    + `<div class="ab-main"><div class="ab-title">${data.title}</div><div class="ab-hint">${data.hint}</div></div>`
    + `<span class="ab-badge${data.hot ? ' hot' : ''}">${data.badge}</span>`
    + `<button type="button" class="ab-cancel" aria-label="${en ? 'Cancel targeting' : '取消瞄准'}">×</button>`;
}

// V56 左上角与顶部中央动态无重叠排布器（杜绝超武倒计时×王牌栏、剧情横幅×子弹时间条任何组合撞车）
