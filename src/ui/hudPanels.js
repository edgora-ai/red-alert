// Red Alert L4 Tactical HUD Panels & L2 HudPanelRegistry Assembly
// Modular subsystem operating on the HudHost contract.

import { UNITS, BUILDINGS, UPGRADES, UNIT_SKILLS, HERO_SKILLS, TICK_RATE } from '../config.js';
import { SIDE_COLORS } from '../data/sidePalette.js';
import { portraitSvg } from './drama.js';
import { escapeHtml as esc } from './html.js';
import { isEn, locArmor, locHeroSkill, locItemName, locStance } from '../i18n/i18n.js';
import { cargoUsed } from '../sim/garrison.js';
import { unitServiceRecord } from '../data/unitIdentity.js';
import { unitPersona } from '../sim/chronicle.js';
import { DEFAULT_KEYBINDS, keyLabel } from '../input/keybinds.js';
import {
  buildMicroTiles,
  computeEntityCombatStats,
  computeTabSubgroupState,
  collectActiveBoss,
  collectAceSquad,
  unitVetProgress,
  buildBuildingQueueChips,
  collectWoundedUnitIds,
  collectMultiBuildingActions,
  collectSelectionStatusBadges,
  buildPassengerChips,
} from './hudSelectors.js';
import { defOfItem } from './hudTooltips.js';
import { createHudPanelRegistry } from '../engine/hudController.js';

import { updateDoctrineProtocol, updateTacticalPicker } from './hudDockPanels.js';
export { updateBuildGrid, updateGroupBar, updateDock, updateDoctrineProtocol, updateTacticalPicker } from './hudDockPanels.js';
export {
  updateCounterAdvisor,
  updateSlowMoHud,
  updateAlertStrip,
  updateHoverCard,
  updateSuperTimers,
  updateEventPill,
  updateBattleTicker,
  updateCasterBar,
  updateProdStrip,
  updateAimBanner,
} from './hudTelemetryPanels.js';

export function createUiHudPanels() {
  const isMobileHud = () => typeof document !== 'undefined' && !!document.body?.classList?.contains?.('is-mobile');
  const isDrawerOpen = () => typeof document !== 'undefined' && !!document.body?.classList?.contains?.('mobile-drawer-open');
  return createHudPanelRegistry([
    {
      id: "build_and_prod",
      order: 10,
      update: ui => {
        if (isMobileHud() && !isDrawerOpen()) return;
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
        if (!isMobileHud()) ui.updateBattleTicker();
        ui.updateCasterBar();
        ui.updateEventPill();
      },
    },
    {
      id: "combat_interactive_panels",
      order: 40,
      update: ui => {
        const w = ui.world;
        const mob = isMobileHud();
        if (!w.observing && !w.replaying) {
          if (mob) {
            ui.updateBossBar();
            updateDoctrineProtocol(ui);
            updateTacticalPicker(ui);
            return;
          }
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
          if (mob) {
            if (ui.el.tacticalPicker) ui.el.tacticalPicker.hidden = true;
            if (ui.el.doctrineWrap) ui.el.doctrineWrap.hidden = true;
            if (ui.el.bossBar) ui.el.bossBar.hidden = true;
            if (ui.el.slowMoBanner) ui.el.slowMoBanner.hidden = true;
            return;
          }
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
        if (isMobileHud()) {
          // Dirty-gate mobile stack layout to avoid 10-20 Hz offsetHeight forced sync reflow inside rAF
          const doc = typeof document !== 'undefined' ? document : null;
          const vis = id => {
            const el = doc?.getElementById?.(id);
            if (!el || el.hidden || el.classList?.contains?.('hidden') || el.style?.display === 'none') return 0;
            if (id === 'alertBanner' && !String(el.textContent || '').trim()) return 0;
            return 1;
          };
          const alertOn = vis('alertBanner');
          const dramaOn = alertOn ? 0 : vis('dramaBanner');
          const sig = `${vis('casterBar')}${vis('eventPill')}${vis('survivalHUD')}${vis('bossBar')}${dramaOn}${alertOn}${vis('mobileModeBanner')}${vis('campaignObj')}${vis('campaignBonus')}${vis('swTimers')}${vis('evaComms')}${vis('arenaHud')}${vis('mobileEngBtn')}${window?.innerWidth || 0}x${window?.innerHeight || 0}`;
          if (sig === ui._mobLayoutSig && ((ui._mobLayoutSeq = (ui._mobLayoutSeq || 0) + 1) % 8 !== 0)) return;
          ui._mobLayoutSig = sig;
        }
        ui.layoutHudStacks();
      },
    },
  ]);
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
      const pName = persona ? esc(en ? persona.en : persona.zh) : '';
      const pBio = persona ? esc(en ? persona.bioEn : persona.bioZh) : '';
      const portrait = portraitSvg(persona?.portrait || 'armor');
      const miracle = e.miracleMedal ? `<span class="sel-tag-miracle">✦ ${en ? 'Miracle' : '死里逃生'}</span>` : '';
      const bond = e.bondPartner
        ? `<div class="sel-bond">${en ? 'Buddy: ' : '并肩战友：'}<b>${esc(en ? e.bondPartner.nameEn : e.bondPartner.nameZh)}</b>${e.bondPartner.kia ? `<em class="kia">${en ? 'KIA' : '已殉职'}</em>` : ''}</div>`
        : '';
      const mems = (e.memories || []).slice(-2);
      const memHtml = mems.length
        ? `<ul class="sel-mems">${mems.map(m => `<li><b>${esc(m.clock)}</b><span>${esc(en ? m.en : m.zh)}</span></li>`).join('')}</ul>`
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
      html += `<br><span style="color:#6df2ff">🔧 ${en ? `Hijack / Capture / Weld: Right-click EMP-stunned or <35% HP enemy vehicles/harvesters to HIJACK! Weld allies (+24 HP/s free) or [D] lay 3 Stealth Mines ($200)` : `破门劫车 / 占领 / 焊修：右键瘫痪或残血(<35%)敌方载具/矿车瞬间策反劫持！右键友军免费焊修（+24 HP/s）· 按 ${dk} 布雷场（$200）`}</span>`;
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
  // Never hide Boss HP bar + [F3] EMP interrupt button during Phase 2 dramaBanner!
  if (aimOpen || casterOpen) { el.hidden = true; return; }
  const en = isEn();
  const boss = collectActiveBoss(ui.world, ui.world.localSide, en);
  el.hidden = !boss;
  if (!boss) { ui._bossSig = ''; ui._bossData = null; return; }
  ui._bossData = boss;
  const slowOpen = !!(ui.el.slowMoBanner && !ui.el.slowMoBanner.hidden);
  el.classList.toggle('below-slow', slowOpen);
  el.classList.toggle('below-drama', dramaOpen);
  el.classList.toggle('phase-2', boss.phase >= 2);
  el.classList.toggle('casting', !!boss.telegraph);
  const tgSig = boss.telegraph ? `${boss.telegraph.label}:${boss.telegraph.remSec}:${Math.round(boss.telegraph.pct / 4)}:${boss.canQuickEmp ? 1 : 0}` : '';
  const sig = `${en}|${boss.id}|${boss.phase}|${boss.hp}|${boss.shield}|${boss.shred}|${boss.stunned ? 1 : 0}|${tgSig}`;
  if (ui._bossSig === sig) return;
  ui._bossSig = sig;
  const phaseTag = boss.phase >= 2
    ? (en ? '☠ PHASE II · OVERDRIVE' : '☠ 二阶段 · 过载狂暴')
    : (en ? 'PHASE I' : '阶段 I');
  const tags = [];
  if (boss.shred >= 3) tags.push(`<span class="bb-tag hot">${en ? '🔥 SHRED ×3 · SHATTER READY' : '🔥 破甲 ×3 · 可爆裂处决'}</span>`);
  else if (boss.shred > 0) tags.push(`<span class="bb-tag warn">${en ? `🔥 SHRED ×${boss.shred}` : `🔥 破甲 ×${boss.shred}`}</span>`);
  if (boss.stunned) tags.push(`<span class="bb-tag emp">${en ? '⚡ EMP STUNNED' : '⚡ EMP 瘫痪'}</span>`);
  const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
  const scatK = keyLabel(ui.game.keybinds || DEFAULT_KEYBINDS, 'sell');
  const castHtml = boss.telegraph ? `
    <div class="bb-cast">
      <div class="bb-cast-track"><i style="width:${boss.telegraph.pct}%"></i><span>⚠ ${esc(boss.telegraph.label)} · ${boss.telegraph.remSec}s · ${isMob ? (en ? 'Tap Scatter / EMP' : '点底部散兵 / EMP 打断') : (en ? `[${scatK}] Scatter / EMP Interrupt` : `[${scatK}] 智能散兵 / EMP 可打断`)}</span></div>
      ${boss.canQuickEmp ? `<button type="button" class="bb-emp" data-boss-emp="1">⚡ ${isMob ? (en ? 'EMP' : 'EMP 打断') : (en ? 'EMP [F3]' : 'EMP 打断 [F3]')}</button>` : ''}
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
