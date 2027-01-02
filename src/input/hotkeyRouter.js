// Red Alert L4 Keyboard Shortcut & Tactical Hotkey Command Router
// Modular subsystem operating on the InputHost contract.

import { T, UNITS, BUILDINGS, WEAPONS, HERO_SKILLS } from '../config.js';
import { DEFAULT_KEYBINDS, resolveKeyAction, keyLabel } from './keybinds.js';
import { isHarvester, isCommandHub, classifyUnitVoice } from '../data/entityTraits.js';
import { collectDistinctAlerts } from "./selectionShortcuts.js";

export function onKey(inp, e, down) {
  if (!inp.world || (inp.game && inp.game.started === false)) return;
  if (typeof document !== 'undefined') {
    if (document.getElementById('keybindDialog')?.open && !e._action) return;
    const tag = document.activeElement?.tagName;
    if (!e._action && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;
  }
  const k = (e.key || '').toLowerCase();
  // 弹窗打开期间屏蔽战场热键（仅放行 Escape / F1 / F6，以及 keyup 释放防卡键）
  if (down && !e._action && typeof document !== 'undefined') {
    const modalOpen = ['techTreePanel', 'helpPanel', 'overlay'].some(id => {
      const el = document.getElementById(id);
      return !!(el && typeof el.classList?.contains === 'function' && !el.classList.contains('hidden'));
    });
    if (modalOpen && !['escape', 'f1', 'f6'].includes(k)) return;
  }
  const binds = inp.game.keybinds || DEFAULT_KEYBINDS;
  const action = e._action || resolveKeyAction(binds, k);
  if (down) {
    if (e.repeat) return; // 按住不松的 keydown repeat 一律忽略：否则 G 疯狂切换固守/警戒、P 抖动暂停
    inp.sound.unlock();
    if (!e.altKey && !e.ctrlKey && !e.metaKey && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k) && !action) {
      inp.keys.add(k);
      inp.renderer?.cancelCameraFocus?.();
      if (k.startsWith('arrow')) e.preventDefault?.();
    }
    // V145+V274 Alt+E 全选全部空天作战机群（+Shift 仅选空闲待命机群，避免打断正在轰炸的前线空军）
    if (e.altKey && (k === 'e' || e.code === 'KeyE') && !inp.world.observing && !inp.world.replaying) {
      inp.selectArmyUnits({ airOnly: true, idleOnly: !!e.shiftKey });
      e.preventDefault?.();
      return;
    }
    // V148+V274 Alt+S 全选火炮/潜行/工兵特种部队（+Shift 专选可架设远程火炮 mlrs/longsword，无缝衔接 [D] 集体架炮）
    if (e.altKey && (k === 's' || e.code === 'KeyS') && !inp.world.observing && !inp.world.replaying) {
      inp.selectArmyUnits({ siegeOnly: true, artilleryOnly: !!e.shiftKey });
      e.preventDefault?.();
      return;
    }
    // V126 Alt+A / Shift+Alt+A 全选全部作战部队 / 全部空闲后备战力；Alt+I 全选全部采矿车
    if (e.altKey && (k === 'a' || e.code === 'KeyA') && !inp.world.observing && !inp.world.replaying) {
      inp.selectArmyUnits({ idleOnly: !!e.shiftKey });
      e.preventDefault?.();
      return;
    }
    if (e.altKey && (k === 'i' || e.code === 'KeyI') && !inp.world.observing && !inp.world.replaying) {
      const nowH = performance.now();
      const dblH = nowH - (inp._lastHarvKeyT || 0) < 420;
      inp._lastHarvKeyT = nowH;
      inp.selectHarvesters(!!e.shiftKey, dblH || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V257 Alt+J / Shift+Alt+J 全图重伤作战单位急救宏操（+Shift 一键全军伤兵紧急撤修）
    if (e.altKey && (k === 'j' || e.code === 'KeyJ') && !inp.world.observing && !inp.world.replaying) {
      inp.selectWoundedCombatUnits(!!e.shiftKey, true);
      e.preventDefault?.();
      return;
    }
    // V141 Alt+H 静默停火开关（潜行幻影/狙击手伏击控隐，仅响应手动右键点名与强制炮击）
    if (e.altKey && (k === 'h' || e.code === 'KeyH') && !inp.world.observing && !inp.world.replaying) {
      const uIds = inp.selectedUnits().filter(u => u.weapon).map(u => u.id);
      if (uIds.length) {
        inp.game.userPlay = true;
        inp.world.issueCommand(inp.world.localSide, { type: 'toggleHoldFire', ids: uIds });
        inp.sound?.play?.({ type: 'click' });
      }
      e.preventDefault?.();
      return;
    }
    // V128 Alt+G 强制炮击地面模式（经典红警盲炸树林/烟雾/雷场/桥梁）
    if (e.altKey && (k === 'g' || e.code === 'KeyG') && !inp.world.observing && !inp.world.replaying) {
      const groundShooters = inp.selectedUnits().filter(u => u.weapon && !WEAPONS[u.weapon]?.airOnly);
      if (groundShooters.length) {
        const next = !inp.forceFireMode;
        inp.clearAimModes();
        inp.forceFireMode = next;
        inp.updateCursorState();
      }
      e.preventDefault?.();
      return;
    }
    // V123 Alt+U 紧急电网减载 / 自动恢复待机建筑（低电瞬间保防御塔，富余自动复电）
    if (e.altKey && (k === 'u' || e.code === 'KeyU') && !inp.world.observing && !inp.world.replaying) {
      inp.game.userPlay = true;
      inp.world.issueCommand(inp.world.localSide, { type: 'shedPower' });
      e.preventDefault?.();
      return;
    }
    // V158 Alt+P 经典红警键盘暂挂 / 恢复生产（优先作用于选中产线，未选产线时自动切控当前在产/暂挂产线，前线微操零切屏）
    if (e.altKey && (k === 'p' || e.code === 'KeyP') && !inp.world.observing && !inp.world.replaying) {
      const me = inp.world.localSide;
      let targets = inp.selectedBuildings().filter(b => BUILDINGS[b.type]?.produces?.length);
      if (!targets.length) {
        targets = inp.world.buildingsOf(me).filter(b =>
          BUILDINGS[b.type]?.produces?.length && !b.poweredOff && ((b.queue?.length || 0) > 0 || b.prodPaused));
      }
      if (targets.length) {
        inp.game.userPlay = true;
        inp.world.issueCommand(me, { type: 'toggleHoldProd', ids: targets.map(b => b.id) });
        inp.sound?.play?.({ type: 'click' });
      }
      e.preventDefault?.();
      return;
    }
    // V117 Alt+Shift+R 全基地受损建筑一键同步抢修；V47 Alt+R 一键残血倒车撤修（不干扰 R 巡逻键位）
    if (e.altKey && e.shiftKey && (k === 'r' || e.code === 'KeyR') && !inp.world.observing && !inp.world.replaying) {
      inp.game.userPlay = true;
      inp.world.issueCommand(inp.world.localSide, { type: 'repairAll' });
      e.preventDefault?.();
      return;
    }
    // V208 Alt+Q 一键瞬发子阵营专属战地主动王牌协议（优先定位当前鼠标格或选区前线）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'q' || e.code === 'KeyQ') && !inp.world.observing && !inp.world.replaying && !inp.world.rift) {
      const pt = inp.game.mouseTile;
      inp.game.userPlay = true;
      inp.world.issueCommand(inp.world.localSide, {
        type: 'doctrineProtocol',
        x: pt ? (pt.tx ?? pt.x) + 0.5 : null,
        y: pt ? (pt.ty ?? pt.y) + 0.5 : null,
      });
      e.preventDefault?.();
      return;
    }
    if (e.altKey && (k === 'r' || e.code === 'KeyR') && !inp.world.observing && !inp.world.replaying) {
      const uIds = inp.selectedUnits().map(u => u.id);
      if (uIds.length) {
        inp.world.issueCommand(inp.world.localSide, { type: 'retreatRepair', ids: uIds });
        inp.sound?.play?.({ type: 'select' });
      }
      e.preventDefault?.();
      return;
    }
    // V217 Alt+W 一键剥离伤兵倒车撤修（混编中仅令残血 ≤55% 单位撤修并剔出选区，保留健康主力无缝继续微操；若未选则全图伤兵撤修）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'w' || e.code === 'KeyW') && !inp.world.observing && !inp.world.replaying) {
      inp.peelWoundedRetreat(0.55);
      e.preventDefault?.();
      return;
    }
    // V221 Alt+C 按耐久从低到高轮询定位受损建筑（Shift+Alt+C 或连按自动开启该建筑自修）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'c' || e.code === 'KeyC') && !inp.world.observing && !inp.world.replaying) {
      inp.cycleDamagedBuilding(!!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V225+V279 Alt+B 多基地宏操：轮询全部己方建造厂与 MCV（Shift+Alt+B 全选所有基地核心）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'b' || e.code === 'KeyB') && !inp.world.observing && !inp.world.replaying) {
      inp.cycleBaseYards(true, !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V229 Alt+T 防线炮塔集群宏操：全选在线防线塔点亮全部 3D 射程圈（连按跳转防线重心，Shift+Alt+T 筛选受损/离线塔）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 't' || e.code === 'KeyT') && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastTurretKeyT || 0)) < 420;
      inp._lastTurretKeyT = now;
      inp.selectDefenseTurrets(!!e.shiftKey, dbl || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V233 Alt+L 战略地标巡检（中立油井/科技卫星站/野战医院/桥梁维修屋优先，Shift+Alt+L 专看未占领地标；支持观战/回放）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'l' || e.code === 'KeyL')) {
      inp.cycleStrategicLandmarks(!!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V237 Alt+M 一键选中载兵登陆艇 / 驻军堡垒（连按聚焦，Shift+Alt+M 全选登陆艇+驻军堡垒，配合 D 瞬时抢滩/撤离）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'm' || e.code === 'KeyM') && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastCargoKeyT || 0)) < 420;
      inp._lastCargoKeyT = now;
      inp.selectLoadedTransportsAndBunkers(!!e.shiftKey, dbl || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V241 Alt+K 一键选中全部 T3 高科精锐/英雄打击群（Shift+Alt+K 仅选英雄与决战旗舰，连按聚焦重心）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'k' || e.code === 'KeyK') && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastApexKeyT || 0)) < 420;
      inp._lastApexKeyT = now;
      inp.selectApexStrikeForce(!!e.shiftKey, dbl || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V243 Alt+N 紧急防空升空宏操：全选可对空机动部队（Shift+Alt+N 连同在线 SAM/激光塔一并选中可右键联合集火，连按聚焦可见敌机）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'n' || e.code === 'KeyN') && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastAaKeyT || 0)) < 420;
      inp._lastAaKeyT = now;
      inp.selectAntiAirForce(!!e.shiftKey, dbl || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V249 Alt+V 工程兵专选宏操（Shift+Alt+V 优先仅选空闲工程兵，连按聚焦重心，自动点亮 2.6 格排雷光环）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'v' || e.code === 'KeyV') && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastEngKeyT || 0)) < 420;
      inp._lastEngKeyT = now;
      inp.selectEngineers(!!e.shiftKey, dbl || !!e.shiftKey);
      e.preventDefault?.();
      return;
    }
    // V117 Shift+Alt+F 一键全选所有己方造兵产线（兵营/战车工厂，统一右键改集结点）；V99 Alt+F 或逗号 [,] 轮询空闲产线
    if (e.altKey && e.shiftKey && (k === 'f' || e.code === 'KeyF') && !inp.world.observing && !inp.world.replaying) {
      const prods = inp.world.buildingsOf(inp.world.localSide)
        .filter(b => BUILDINGS[b.type]?.produces?.some(item => !!UNITS[item]));
      if (prods.length) {
        inp.clearTabPool();
        inp.game.selection = new Set(prods.map(b => b.id));
        inp.game.userPlay = true;
        inp.sound?.play?.({ type: 'select', heavy: true });
      }
      e.preventDefault?.();
      return;
    }
    // V99 Alt+F 或逗号 [,] 职业微操：轮询选中空闲生产建筑并自动切换建造页（连按两次或 Shift+, 同步跳镜头）
    if (((e.altKey && (k === 'f' || e.code === 'KeyF')) || (!e.ctrlKey && !e.metaKey && !e.altKey && (k === ',' || e.code === 'Comma')))
      && !inp.world.observing && !inp.world.replaying) {
      const now = performance.now();
      const dbl = (now - (inp._lastIdleProdKeyT || 0)) < 420;
      inp._lastIdleProdKeyT = now;
      inp.cycleIdleProducer(!!e.shiftKey || dbl);
      e.preventDefault?.();
      return;
    }
    // V47 反引号 ` 或 Shift+Space 切换 0.25x 战术子弹时间指挥模式（单人/战役/遭遇战生效）
    if ((k === '`' || e.code === 'Backquote' || (k === ' ' && e.shiftKey)) && !inp.world.observing && !inp.world.replaying) {
      inp.game.onToggleSlowMo?.();
      e.preventDefault?.();
      return;
    }
    const w = inp.world;
    const isCamBookmark = e.altKey && (/^[1-4]$/.test(k) || /^Digit[1-4]$/.test(e.code || ''));
    const obsAllowed = ['pause', 'home'].includes(action) || ['m', 'o', 'v', 'n', '[', ']', '=', '+', '-', '_', 'f1', 'f6', 'escape', ' '].includes(k) || isCamBookmark;
    if ((w.observing || w.replaying) && !obsAllowed) return;
    // V137 回放高光上下跳转快捷键 [ / ]
    if (w.replaying && (k === '[' || k === ']')) {
      inp.game.onReplayJumpHighlight?.(k === ']' ? 1 : -1);
      e.preventDefault?.();
      return;
    }
    // V80 观战/回放模式专属快捷键 V（切换阵营视野）与 N（跳转战地交火热点），不与正常对局 V/N 键位冲突
    if ((w.spectating || w.replaying) && (k === 'v' || k === 'n')) {
      if (k === 'v') {
        const sides = [null, ...w.sideIds.slice(0, 2)];
        const idx = sides.indexOf(w.observerVision || null);
        w.observerVision = sides[(idx + 1) % sides.length];
        inp.sound?.play?.({ type: 'select' });
      } else {
        const spots = [];
        for (const st of w.strikes || []) spots.push({ x: st.x, y: st.y, pri: 3 });
        for (const u of w.entities.values()) {
          if (!u.dead && u.kind === 'unit' && (u.telegraph || u.targetId != null)) {
            spots.push({ x: u.x, y: u.y, pri: u.telegraph ? 2 : 1 });
          }
        }
        for (const a of w.alerts || []) spots.push({ x: a.x, y: a.y, pri: 2 });
        if (spots.length) {
          spots.sort((a, b) => b.pri - a.pri);
          inp._hotspotIdx = ((inp._hotspotIdx ?? -1) + 1) % spots.length;
          const pick = spots[inp._hotspotIdx];
          inp.cam.x = pick.x; inp.cam.y = pick.y;
          inp.game.userCam = true;
          inp.sound?.play?.({ type: 'select' });
        }
      }
      e.preventDefault?.();
      return;
    }
    const ids = inp.selectedUnits().map(u => u.id);
    if ((inp.game.blinkTarget || inp.game.novaTarget || inp.game.powerTarget)
      && (['attackmove', 'patrol', 'home', 'pause'].includes(action) || k === 'escape')) {
      inp.setBlink(false);
      inp.setNova(false);
      inp.setPowerTarget(null);
      if (k === 'escape') return;
    }
    const noChordMod = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (action && (noChordMod || e._action)) {
      switch (action) {
        case 'heroSkill':
          if (w.rift) {
            // V199: 星核模式若当前选中了非白隼史诗英雄/旗舰（泰坦/天启/林澈/沃尔科夫等），优先释放其 [W] 大招而非吞入白隼相位力场
            const hasUnitHero = inp.selectedUnits().some(u => u.type !== 'falcon' && HERO_SKILLS[u.type]);
            if (hasUnitHero) inp.castSelectedHeroSkill();
            else inp.riftAction('field');
          } else inp.castSelectedHeroSkill();
          inp.updateCursorState();
          return;
        case 'surge': if (!w.observing) w.issueCommand(w.localSide, { type: 'surge' }); inp.updateCursorState(); return;
        case 'attackmove':
          if (ids.length || inp.selectedBuildings().some(b => BUILDINGS[b.type]?.produces)) {
            inp.clearAimModes();
            inp.attackMove = true;
          }
          inp.updateCursorState();
          return;
        case 'patrol':
          if (inp.selectedUnits().some(u => !isHarvester(u))) {
            inp.clearAimModes();
            inp.patrolMode = true;
            inp.updateCursorState();
            return;
          }
          {
            const bs = inp.selectedBuildings().filter(b => b.hp < b.maxHp || b.repairSelf);
            if (bs.length) {
              const turningOn = bs.some(b => !b.repairSelf);
              for (const b of bs) w.issueCommand(w.localSide, { type: 'repairBuilding', id: b.id });
              w.messages.push({ side: w.localSide, text: turningOn ? '建筑开始挂机维修（$0.5/HP）' : '已停止维修', ttl: 90 });
              inp.game.userPlay = true;
            }
          }
          inp.updateCursorState();
          return;
        case 'hold': if (ids.length) w.issueCommand(w.localSide, { type: 'hold', ids }); inp.updateCursorState(); return;
        case 'idle': {
          const idle = w.unitsOf(w.localSide).filter(u => u.weapon && (!u.order || u.order.type === 'idle') && (!u.oq || !u.oq.length));
          if (idle.length) {
            inp.idleIdx = ((inp.idleIdx ?? -1) + 1) % idle.length;
            const pick = idle[inp.idleIdx % idle.length];
            inp.clearTabPool();
            if (e.shiftKey) inp.game.selection.add(pick.id);
            else inp.game.selection = new Set([pick.id]);
            inp.cam.x = pick.x; inp.cam.y = pick.y; inp.game.userCam = true;
            inp.sound.play({
              type: 'select',
              heavy: !w.unitDef(pick)?.inf,
              unitClass: classifyUnitVoice(pick.type, w.unitDef(pick)),
            });
          }
          inp.updateCursorState();
          return;
        }
        case 'superweapon': inp.startSuperTarget(); inp.updateCursorState(); return;
        case 'stop': w.issueCommand(w.localSide, { type: 'stop', ids: [...ids, ...inp.selectedBuildings().map(b => b.id)] }); inp.updateCursorState(); return;
        case 'deploy': {
          const allIds = [...ids, ...inp.selectedBuildings().map(b => b.id)];
          w.issueCommand(w.localSide, { type: 'deploy', ids: allIds });
          // V111 基地车展开 / 建造厂打包后自动无缝切选新实体，避免玩家二次框选
          if (allIds.length) {
            const idSet = new Set(allIds);
            for (const ent of w.entities.values()) {
              if (ent.side !== w.localSide || ent.dead) continue;
              if ((ent._repackedFrom != null && idSet.has(ent._repackedFrom))
                || (ent._unpackedFrom != null && idSet.has(ent._unpackedFrom))) {
                inp.game.selection.delete(ent._repackedFrom ?? ent._unpackedFrom);
                inp.game.selection.add(ent.id);
                delete ent._repackedFrom;
                delete ent._unpackedFrom;
              }
            }
          }
          inp.updateCursorState();
          return;
        }
        case 'tabBuildings': if (typeof document !== 'undefined') document.querySelector('.tab[data-tab="buildings"]')?.click(); inp.updateCursorState(); return;
        case 'tabInfantry': if (typeof document !== 'undefined') document.querySelector('.tab[data-tab="infantry"]')?.click(); inp.updateCursorState(); return;
        case 'tabVehicles': if (typeof document !== 'undefined') document.querySelector('.tab[data-tab="vehicles"]')?.click(); inp.updateCursorState(); return;
        case 'tabTech': if (typeof document !== 'undefined') document.querySelector('.tab[data-tab="tech"]')?.click(); inp.updateCursorState(); return;
        case 'sell': {
          // P0-C: 只要选中了任何移动/战斗单位，按 X 永远优先执行「紧急散兵」，绝不会误卖建筑；
          // 仅选中建筑按 X 时，对全部建筑启用 2.5s 二次按键确认防误卖（杜绝躲核弹手滑秒卖 $2,000 战车工厂！）
          if (ids.length) {
            w.issueCommand(w.localSide, { type: 'scatter', ids });
            inp.updateCursorState();
            return;
          }
          const selBlds = inp.selectedBuildings().filter(b => !BUILDINGS[b.type]?.neutral);
          if (!selBlds.length) { inp.updateCursorState(); return; }
          const targets = selBlds.length === 1
            ? selBlds
            : (selBlds.filter(b => !isCommandHub(b)).length ? selBlds.filter(b => !isCommandHub(b)) : [selBlds[0]]);
          const confirmKey = targets.map(b => b.id).sort((a, b) => a - b).join(',');
          const now = performance.now();
          const sellKeyLbl = keyLabel(binds, 'sell');
          if (inp._sellConfirmKey !== confirmKey || now - (inp._sellConfirmT || 0) >= 2500) {
            inp._sellConfirmKey = confirmKey;
            inp._sellConfirmT = now;
            inp._yardSellConfirmId = targets.length === 1 ? targets[0].id : null;
            inp._yardSellConfirmT = now;
            const refund = targets.reduce((sum, b) => sum + Math.round((BUILDINGS[b.type]?.cost || 0) * 0.5), 0);
            const first = targets[0];
            const isLastYard = targets.length === 1 && isCommandHub(first) && w.buildingsOf(w.localSide).filter(x => isCommandHub(x)).length <= 1;
            const bName = BUILDINGS[first.type]?.name || first.type;
            const msg = isLastYard
              ? `⚠ 确定变卖最后一座建造厂？2.5s 内再按 [${sellKeyLbl}] 确认（或按 D 打包为 MCV）`
              : targets.length === 1
                ? `⚠ 确定变卖「${bName}」（+$${refund}）？2.5s 内再按 [${sellKeyLbl}] 确认，防止团战误卖`
                : `⚠ 确定批量变卖 ${targets.length} 座建筑（+$${refund}）？2.5s 内再按 [${sellKeyLbl}] 确认`;
            w.messages.push({ side: w.localSide, text: msg, ttl: 95 });
            inp.sound?.play?.({ type: 'error' });
            inp.updateCursorState();
            return;
          }
          inp._sellConfirmKey = null;
          inp._yardSellConfirmId = null;
          if (targets.length === 1) {
            w.issueCommand(w.localSide, { type: 'sell', id: targets[0].id });
            inp.game.selection.delete(targets[0].id);
          } else {
            w.issueCommand(w.localSide, { type: 'sell', ids: targets.map(b => b.id) });
            for (const b of targets) inp.game.selection.delete(b.id);
          }
          inp.updateCursorState();
          return;
        }
        case 'pause':
          if (inp.game.onTogglePause) inp.game.onTogglePause();
          else inp.game.paused = !inp.game.paused;
          inp.updateCursorState();
          return;
        case 'home': {
          if (w.observing) {
            const living = w.sideIds.filter(side => !w.eliminated.has(side) && (w.spectating || w.allied(w.localSide, side)));
            if (!living.length) break;
            inp.baseIndex = ((inp.baseIndex ?? -1) + 1) % living.length;
            inp.focusSeat(living[inp.baseIndex]);
          } else inp.focusSeat(w.localSide);
          inp.updateCursorState();
          return;
        }
      }
    }
    const isDigitKey = /^[1-9]$/.test(k) || /^Digit[1-9]$/.test(e.code || '');
    if (!noChordMod && !isDigitKey && !['escape', 'f1', 'f2', 'f3', 'f4', 'f6', 'f9'].includes(k)) return;
    const choiceCodeIdx = e.code === 'BracketLeft' || k === '[' ? 0
      : (e.code === 'BracketRight' || k === ']' ? 1
        : (e.code === 'Backslash' || k === '\\' ? 2 : -1));
    if (noChordMod && choiceCodeIdx >= 0) {
      const opts = !w.observing && !w.replaying ? w.rewards?.pendingChoice?.options : null;
      if (opts?.[choiceCodeIdx]) {
        e.preventDefault?.();
        w.issueCommand(w.localSide, { type: 'pickChoice', id: opts[choiceCodeIdx].id });
        inp.updateCursorState();
        return;
      }
    }
    switch (k) {
      case 'tab':
        if (w.rift) { e.preventDefault?.(); inp.riftAction('nova'); }
        else if (!w.observing && !w.replaying) { e.preventDefault?.(); inp.cycleSubgroup(e.shiftKey ? -1 : 1); }
        break;
      case 'z':
        if (w.rift) inp.riftAction('blink');
        else if (!w.observing && !w.replaying && ids.length) w.issueCommand(w.localSide, { type: 'smoke', ids });
        break;
      case 'u':
        if (w.rift) inp.riftAction('rally');
        else if (!w.observing && !w.replaying && ids.length) {
          const hasArmor = inp.selectedUnits().some(u => !UNITS[u.type]?.inf && !UNITS[u.type]?.fly);
          if (hasArmor) {
            const next = !inp.reverseMode;
            inp.clearAimModes();
            inp.reverseMode = next;
            inp.updateCursorState();
          }
        } else if (!w.observing && !w.replaying) {
          const bIds = inp.selectedBuildings().map(b => b.id);
          if (bIds.length) {
            inp.game.userPlay = true;
            w.issueCommand(w.localSide, { type: 'togglePower', ids: bIds });
          }
        }
        break;
      case 'j':
        if (w.rift) inp.riftAction('pilot');
        break;
      case 'l':
        if (w.rift) inp.riftAction('placeNearBase');
        else if (!w.observing && !w.replaying && w.sides[w.localSide]?.placing) w.issueCommand(w.localSide, { type: 'placeNearBase' });
        break;
      case 'i': { // 选中空闲采矿车
        const harvs = w.unitsOf(w.localSide).filter(u => isHarvester(u) && u.harvest?.state === 'idle' && !u.path);
        if (harvs.length) {
          inp.clearTabPool();
          if (e.shiftKey) harvs.forEach(u => inp.game.selection.add(u.id));
          else inp.game.selection = new Set(harvs.map(u => u.id));
          inp.sound.play({ type: 'select' });
        }
        break;
      }
      case 'y': { // V126 Y 全选全部作战单位 / Shift+Y 仅选空闲待命战力（不拉走巡逻/护航/驻防部队；双击聚焦主力）
        inp.selectArmyUnits({ idleOnly: !!e.shiftKey });
        break;
      }
      case 'o': { // V76 最高指挥官风格：O 键一键切换「战术近景 ↔ 高空战略全图图标视角」
        inp.game.userCam = true;
        if (inp.cam.dist >= 44) {
          inp.cam.dist = inp._savedCamDist || 22;
        } else {
          inp._savedCamDist = inp.cam.dist;
          inp.cam.dist = 56;
        }
        inp.sound?.play?.({ type: 'select' });
        break;
      }
      case 'm': {
        inp.sound.unlock();
        const nextMuted = !inp.sound.settings.muted;
        inp.sound.setSetting('muted', nextMuted);
        const muteChk = typeof document !== 'undefined' ? document.getElementById('muteChk') : null;
        if (muteChk) muteChk.checked = nextMuted;
        inp.game.syncSoundButton?.();
        w.messages.push({
          side: w.localSide,
          text: nextMuted ? '🔇 音频已静音（按 M 恢复）' : '🔊 音频已恢复',
          ttl: 75,
        });
        break;
      }
      case '=': case '+': if (!inp.game.isLan) inp.game.speedIdx = Math.min(inp.game.SPEEDS.length - 1, inp.game.speedIdx + 1); break;
      case '-': case '_': if (!inp.game.isLan) inp.game.speedIdx = Math.max(0, inp.game.speedIdx - 1); break;
      case 'f1': // P2-10 游戏内帮助面板（进阶操作教学常驻游戏内）
        inp.game.toggleTechTree?.(false);
        if (typeof document !== 'undefined') document.getElementById('helpPanel')?.classList.toggle('hidden');
        e.preventDefault?.();
        break;
      case 'f6': { // V95/V199/P1-B F6 专职交互式阵营科技树面板，彻底告别与战术三选一撞车（三选一改用 F5/F7/F8）
        const techEl = typeof document !== 'undefined' ? document.getElementById('techTreePanel') : null;
        const techOpen = !!(techEl && !techEl.classList.contains('hidden'));
        if (techOpen) {
          e.preventDefault?.();
          inp.game.toggleTechTree?.(false);
          break;
        }
        if (typeof document !== 'undefined') document.getElementById('helpPanel')?.classList.add('hidden');
        inp.game.toggleTechTree?.();
        e.preventDefault?.();
        break;
      }
      case 'f2': case 'f3': case 'f4': {
        e.preventDefault?.();
        const idx = Number(k.slice(1)) - 2;
        if (w.rift) {
          const pending = w.rift.pendingModule?.[w.localSide];
          if (pending?.choices?.[idx]) w.issueCommand(w.localSide, { type: 'pickModule', id: pending.choices[idx] });
        } else if (idx < 3) {
          inp.startPowerTarget(idx);
        }
        break;
      }
      case 'f9':
        e.preventDefault?.();
        if (e.shiftKey) inp.game.onQuickLoad?.();
        else inp.game.onQuickSave?.();
        break;
      case 'escape':
        if (typeof document !== 'undefined' && !document.getElementById('techTreePanel')?.classList.contains('hidden')) {
          inp.game.toggleTechTree?.(false);
          break;
        }
        if (typeof document !== 'undefined' && !document.getElementById('helpPanel')?.classList.contains('hidden')) {
          if (typeof document !== 'undefined') document.getElementById('helpPanel')?.classList.add('hidden');
          break;
        }
        if (!w.observing && w.sides[w.localSide]?.placing) w.issueCommand(w.localSide, { type: 'cancelPlace' });
        inp.clearAimModes();
        inp.updateCursorState();
        inp.reverseMode = false;
        inp.forceFireMode = false;
        if (typeof document !== 'undefined') document.getElementById('settings')?.classList.add('hidden'); // 顺手收起设置面板
        break;
      case ' ': { // V121+V193+P1-B 空格：按住+左键拖拽平滑移屏，轻按抬起才触发回放暂停或警报循环跳转
        inp.keys.add(' ');
        inp._spacePanned = false;
        inp._spaceShift = !!e.shiftKey;
        e.preventDefault?.();
        break;
      }
      default: {
        // 兼容真实键盘 Shift/Alt+1..9（e.key 为 '!'/'@'/'¡'... 而 e.code 恒为 'Digit1'..'Digit9'）
        const digit = /^[1-9]$/.test(k) ? k : (/^Digit([1-9])$/.test(e.code || '') ? e.code.slice(5) : '');
        if (digit) {
          if (e.altKey && ['1', '2', '3', '4'].includes(digit)) {
            // PR #42 职业 RTS 镜头位置书签（Shift/Ctrl+Alt+1..4 保存当前视角，Alt+1..4 瞬移回访，含观战/回放模式）
            if (e.shiftKey || e.ctrlKey || e.metaKey) {
              inp.camBookmarks[digit] = { x: inp.cam.x, y: inp.cam.y };
              if (inp.game) inp.game.camBookmarks = inp.camBookmarks;
              w.messages.push({ side: w.localSide, text: `📍 已保存镜头书签 #${digit}（按 Alt+${digit} 瞬移）`, ttl: 120 });
              inp.sound?.play?.({ type: 'select' });
            } else if (inp.camBookmarks[digit]) {
              const bm = inp.camBookmarks[digit];
              inp.cam.x = bm.x;
              inp.cam.y = bm.y;
              inp.game.userCam = true;
              inp.game.minimap?.pingFocus?.(bm.x, bm.y, '#ffd85e');
              inp.sound?.play?.({ type: 'select' });
            } else {
              w.messages.push({ side: w.localSide, text: `📍 镜头书签 #${digit} 未设（Shift+Alt+${digit} 保存当前视角）`, ttl: 110 });
            }
            e.preventDefault?.();
          } else if (e.ctrlKey || e.metaKey) {
            // V73: Ctrl+1..9 编队（支持建筑与部队）；Ctrl+Shift+1..9 夺取编队（从原编队剥离再归入新队）
            inp.bindControlGroup(digit, { append: false, steal: !!e.shiftKey });
            e.preventDefault?.();
          } else if (e.shiftKey) {
            // PR #39+V73 职业 RTS Shift+1..9：将当前选中增援部队或生产建筑无损追加合并进编队
            inp.bindControlGroup(digit, { append: true, steal: false });
            e.preventDefault?.();
          } else {
            inp.selectControlGroup(digit, false);
          }
        }
      }
    }
    inp.updateCursorState();
    // 命令类按键 = 玩家接管（演示模式停止自动化）
    if (['a', 'r', 'g', 'f', 'i', 's', 'd', 'x', 't', 'y', 'v', 'w'].includes(k) || /^[1-9]$/.test(k)) inp.game.userPlay = true;
  } else {
    if (k === ' ' && inp.keys.has(' ')) {
      inp.keys.delete(' ');
      const didPan = !!inp._spacePanned;
      const wasShift = !!inp._spaceShift;
      inp._spacePanned = false;
      inp._spaceShift = false;
      if (!didPan) {
        const w = inp.world;
        if (w.replaying && !wasShift) {
          inp.game.paused = !inp.game.paused;
          const rpBtn = typeof document !== 'undefined' ? document.getElementById('rpPlayBtn') : null;
          if (rpBtn) rpBtn.textContent = inp.game.paused ? '▶' : '⏸';
        } else {
          const spots = collectDistinctAlerts(w.alerts, alert => w.spectating || w.allied(w.localSide, alert.side), 10, 5);
          if (spots.length) {
            const now = performance.now();
            const burst = (now - (inp._lastAlertSpaceT || 0)) < 2200;
            inp._lastAlertSpaceT = now;
            inp.alertCycle = burst ? ((inp.alertCycle ?? 0) + 1) % spots.length : 0;
            const a = spots[inp.alertCycle];
            inp.cam.x = a.x; inp.cam.y = a.y;
            inp.game.userCam = true;
            inp.game.minimap?.pingFocus?.(a.x, a.y, '#ff6e52');
          }
        }
      }
      return;
    }
    inp.keys.delete(k);
  }
}

// V126+V145+V148+V274 全军 / 空闲兵 / 空天机群(+Shift 空闲机群) / 火炮特种(+Shift 专选火炮)一键集结
