// 侧边建造栏、资源/电力 HUD、消息、选中信息、警报横幅、结算面板、音频设置

import { UNITS, BUILDINGS, UPGRADES, WEAPONS, buildTicks, DIFFS, RIFT, TICK_RATE } from '../config.js';
import { SIDE_COLORS } from './renderer.js';
import { anchorBlocked } from '../sim/rift.js';

// 队列项/实体查定义：科技研发项不在 UNITS/BUILDINGS 里，必须兜底 UPGRADES（否则选中信息崩）
function defOfItem(item) { return UNITS[item] || BUILDINGS[item] || UPGRADES[item]; }

const TABS = {
  buildings: () => BUILDINGS.yard.produces.filter(t => !BUILDINGS[t].side || BUILDINGS[t].side === 'player'),
  infantry: () => BUILDINGS.barracks.produces,
  vehicles: () => BUILDINGS.factory.produces.filter(t => UNITS[t].side !== 'enemy'),
  tech: () => Object.keys(UPGRADES).filter(t => !UPGRADES[t].side || UPGRADES[t].side === 'player'),
};
const ARMOR_NAMES = { light: '轻甲', heavy: '重甲', air: '空中' };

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
    this.tab = 'buildings';
    this.buttons = new Map();
    this.timer = 0;
    this.msgTtl = 0;
    this.alertTtl = 0;
    this.overlayShown = false;

    this.el = {
      credits: document.getElementById('credits'),
      kills: document.getElementById('killsBadge'),
      powerWrap: document.getElementById('powerWrap'),
      powerFill: document.getElementById('powerFill'),
      power: document.getElementById('power'),
      msg: document.getElementById('msg'),
      grid: document.getElementById('buildgrid'),
      selinfo: document.getElementById('selinfo'),
      overlay: document.getElementById('overlay'),
      overlayText: document.getElementById('overlayText'),
      statsGrid: document.getElementById('statsGrid'),
      tooltip: document.getElementById('tooltip'),
      alertBanner: document.getElementById('alertBanner'),
      gameState: document.getElementById('gameState'),
      diffBadge: document.getElementById('diffBadge'),
      settings: document.getElementById('settings'),
      superWrap: document.getElementById('superWrap'),
      superBtn: document.getElementById('superBtn'),
      superCd: document.getElementById('superCd'),
    };

    // 超级武器按钮（旧缓存页面可能没有该元素：缺失时跳过，不影响其他功能）
    if (this.el.superBtn) {
      this.el.superBtn.onclick = () => {
        if ((this.world.superCd.player ?? 0) > 0) return;
        this.game.userPlay = true;
        this.superCb?.();
      };
    }

    document.querySelectorAll('.tab').forEach(btn => {
      btn.onclick = () => this.setTab(btn.dataset.tab);
    });
    // P1-6 再来一局保留全部选单配置：直接用上次选择 startGame，不刷新页面
    document.getElementById('restartBtn').onclick = () => {
      this.overlayShown = false;
      this.el.overlay.classList.add('hidden');
      window.__restartGame?.();
    };

    // 设置面板
    const gear = document.getElementById('gearBtn');
    gear.onclick = () => this.el.settings.classList.toggle('hidden');
    const sfx = document.getElementById('sfxVol');
    const mus = document.getElementById('musVol');
    const mute = document.getElementById('muteChk');
    sfx.value = Math.round(sound.settings.sfx * 100);
    mus.value = Math.round(sound.settings.music * 100);
    mute.checked = sound.settings.muted;
    sfx.oninput = () => { sound.setSetting('sfx', sfx.value / 100); sound.play({ type: 'select' }); }; // 拖动即试听
    mus.oninput = () => sound.setSetting('music', mus.value / 100);
    mute.onchange = () => sound.setSetting('muted', mute.checked);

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
    pause.onclick = () => input.onKey({ key: 'p' }, true);
    this.el.pause = pause;
    document.getElementById('homeBtn').onclick = () => input.onKey({ key: 'h' }, true);
    this.actions = {};
    for (const button of hud.querySelectorAll('button')) {
      const action = button.dataset.action;
      this.actions[action] = button;
      button.onclick = () => input.riftAction(action);
    }
    for (const el of hud.querySelectorAll('[id]')) this.el[el.id] = el;
    this.el.killFeed?.classList.add('hidden');
    clearTimeout(this.streakTimer);
    this.timer = 5;
    this.update();
  }

  showStreak(label, sub = '', tier = 2) {
    const el = this.el.killFeed;
    if (!el) return;
    this.el.killTitle.textContent = label;
    this.el.killSub.textContent = sub;
    el.className = `tier-${Math.min(5, Math.max(2, tier))}`;
    clearTimeout(this.streakTimer);
    this.streakTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  setTab(tab) {
    this.tab = tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    this.rebuildGrid();
  }

  // main 注入：点击超武按钮 → 进入瞄准模式
  bindSuper(cb) { this.superCb = cb; }

  rebuildGrid() {
    this.el.grid.innerHTML = '';
    this.buttons.clear();
    for (const item of TABS[this.tab]()) {
      const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
      const btn = document.createElement('button');
      btn.className = 'bbtn';
      const img = document.createElement('img');
      // 真机兜底：无 GL 环境下 Renderer 构造失败（null），建造栏用占位图而不抛异常
      // （逻辑层继续跑，3D 画布黑屏但游戏不崩；有 GL 时正常走 3D 快照图标）
      try {
        img.src = this.renderer ? this.renderer.getItemIcon(item) : UI.placeholderIcon(item);
      } catch {
        img.src = UI.placeholderIcon(item);
      }
      img.width = 64; img.height = 48;
      img.alt = def.name;
      btn.appendChild(img);
      btn.insertAdjacentHTML('beforeend',
        `<span class="bname">${def.name}</span><span class="bcost">$${def.cost}</span>` +
        `<span class="bcount" style="display:none"></span><span class="block"></span><span class="bprog"></span>`);
      // 左键下单（Shift=×5），右键取消一个
      btn.onclick = (e) => { this.game.userPlay = true; this.world.issueCommand('player', { type: 'produce', item, n: e.shiftKey ? 5 : 1 }); };
      btn.oncontextmenu = e => { e.preventDefault(); this.game.userPlay = true; this.world.issueCommand('player', { type: 'cancelProduce', item }); };
      // 工具提示
      btn.onmouseenter = e => this.showTip(item, e);
      btn.onmousemove = e => this.moveTip(e);
      btn.onmouseleave = () => this.el.tooltip.classList.add('hidden');
      this.el.grid.appendChild(btn);
      this.buttons.set(item, btn);
    }
  }

  showTip(item, e) {
    const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
    const w = UNITS[item]?.weapon ? WEAPONS[UNITS[item].weapon] : (BUILDINGS[item]?.weapon ? WEAPONS[BUILDINGS[item].weapon] : null);
    const rows = [];
    rows.push(`<span class="tt-cost">造价 $${def.cost} · 建造 ${def.buildTime}s</span>`);
    if (UPGRADES[item]) {
      rows.push(def.desc);
      rows.push('研发后全军永久生效');
      if (def.side) rows.push(`<span class="tt-sub">${def.side === 'player' ? '蓝军专属科技' : '红军专属科技'}</span>`);
    } else if (UNITS[item]) {
      rows.push(`耐久 ${def.hp} · ${ARMOR_NAMES[def.armor] || def.armor} · 速度 ${def.speed}`);
      if (w) {
        let fire = `火力 ${w.dmg}${w.burst ? `×${w.burst} 齐射` : ''} / ${(w.cooldown / 30).toFixed(0)}s · 射程 ${w.range}${w.canAir ? ' · 可对空' : ''}`;
        if (w.chain) fire += ` · 链式跳跃×${w.chain + 1}`;
        if (w.stun) fire += ' · 麻痹';
        rows.push(fire);
      }
      if (def.stealth) rows.push('光学迷彩：静止时隐形/伪装，开火现形');
      if (def.capture) rows.push('可占领受损敌方建筑（<50%）');
      if (def.harvester) rows.push('自动采矿运输');
      if (def.deploys) rows.push('按 D 展开为建造厂');
      if (def.fly) rows.push('飞行单位，无视地形');
    } else {
      rows.push(`耐久 ${def.hp}`);
      if (def.power) rows.push(def.power > 0 ? `供电 +${def.power}` : `耗电 ${-def.power}`);
      if (w) rows.push(`火力 ${w.dmg} / ${w.cooldown / 30}s · 射程 ${w.range}${w.canAir ? ' · 可对空' : ''}`);
      rows.push('受损时选中按 R 挂机维修（$0.5/HP）');
      if (def.repair) rows.push('自动维修范围内载具（按耐久扣费）');
      // 阵营限定项（如红军磁暴线圈）不进玩家侧生产列表
      if (def.produces) rows.push('生产：' + def.produces.filter(t => BUILDINGS[t] && BUILDINGS[t].side !== 'enemy').map(t => BUILDINGS[t].name).join('、'));
    }
    if (def.prereq) rows.push(`<span class="tt-sub">前置：${def.prereq.map(t => BUILDINGS[t].name).join('/')}</span>`);
    this.el.tooltip.innerHTML = `<div class="tt-name">${def.name}</div>` + rows.map(r => `<div>${r}</div>`).join('');
    this.el.tooltip.classList.remove('hidden');
    this.moveTip(e);
  }

  moveTip(e) {
    const tip = this.el.tooltip;
    const x = Math.min(e.clientX + 14, window.innerWidth - 240);
    const y = Math.min(e.clientY + 10, window.innerHeight - tip.offsetHeight - 12);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  updateRift() {
    const w = this.world, r = w.rift, a = this.actions;
    const set = (name, label) => {
      if (this.el[name].textContent !== label) this.el[name].textContent = label;
    };
    const seconds = tick => Math.max(0, Math.ceil((tick - w.tickCount) / TICK_RATE));
    const remaining = tick => `${seconds(tick)}s`;
    for (const [side, id] of [['player', 'blueScore'], ['enemy', 'redScore']]) {
      const score = r.score[side];
      set(id, String(Math.floor(score / TICK_RATE)).padStart(2, '0'));
      const team = this.el[id].parentElement;
      team.style.setProperty('--level', `${score * 100 / RIFT.goal}%`);
      team.title = `${side === 'player' ? '我方' : '敌方'}占领 ${(score / TICK_RATE).toFixed(1)} / ${RIFT.goal / TICK_RATE} 秒`;
    }
    const state = { player: '我方占领', enemy: '敌方占领', contested: '争夺中' }[r.control] || '待占领';
    set('siteName', `${'ABC'[r.index]} 区 · ${state}`);
    set('shiftTime', `${remaining(r.until)} 转移至 ${'ABC'[(r.index + 1) % r.sites.length]}  ·  ${RIFT.goal / TICK_RATE} 分制`);
    this.el.shiftTime.classList.toggle('soon', seconds(r.until) <= 7);
    const { unit: u, respawnAt } = r.pilots.player;
    const blocked = !u || u.stun > 0 || this.game.paused || !!w.winner;
    a.pilot.disabled = !u;
    a.pilot.style.setProperty('--level', `${u ? u.hp / u.maxHp * 100 : 0}%`);
    set('pilotHp', u ? `${Math.ceil(u.hp)} / ${Math.ceil(u.maxHp)}` : w.buildingsOf('player').some(b => b.type === 'yard') ? `重返 ${remaining(respawnAt)}` : '缺建造厂');
    const item = w.sides.player.placing;
    a.placeNearBase.hidden = !item || !!w.winner;
    a.placeNearBase.disabled = this.game.paused;
    if (item) set('readyBuilding', w.tickCount < this.input.placeFailedUntil ? '无空位 · 请选址' : BUILDINGS[item].name);

    const aim = this.game.blinkTarget, anchor = u?.anchor, field = u?.field;
    const echo = !!(anchor && field), obstructed = anchor && anchorBlocked(w, anchor);
    const status = ready => !u ? '离线' : u.stun > 0 ? '瘫痪' : seconds(ready) ? remaining(ready) : '就绪';
    const timer = tick => `${(Math.ceil((tick - w.tickCount) * 10 / TICK_RATE) / 10).toFixed(1)}s`;
    const until = echo ? Math.min(anchor.until, field.until) : anchor?.until;
    a.blink.disabled = blocked || obstructed || (!anchor && w.tickCount < u.blinkReady);
    a.blink.classList.toggle('on', !!anchor || aim);
    a.blink.classList.toggle('echo', echo && !obstructed);
    set('blinkName', echo ? '回斩' : anchor ? '回溯' : aim ? '取消' : '折跃');
    set('blinkState', obstructed ? '锚点受阻' : u?.stun > 0 ? '瘫痪' : anchor ? timer(until) : aim ? '选择落点' : status(u?.blinkReady));
    a.field.disabled = blocked || w.tickCount < u.fieldReady;
    a.field.classList.toggle('on', !!field);
    const charge = field ? `${Math.round(field.charge * 100 / RIFT.field.cap)}%` : '0%';
    a.field.style.setProperty('--charge', charge);
    set('fieldState', field ? `${remaining(field.until)} · ${charge}` : status(u?.fieldReady));
    if (a.nova) {
      const nc = Math.floor(r.charge.player);
      const novaReady = nc >= RIFT.nova.maxCharge;
      const novaAim = this.game.novaTarget;
      a.nova.disabled = blocked || !novaReady;
      a.nova.classList.toggle('ready', novaReady && !blocked);
      a.nova.classList.toggle('on', !!novaAim);
      a.nova.style.setProperty('--charge', `${Math.min(100, nc)}%`);
      set('novaName', novaAim ? '取消' : '裂变');
      set('novaState', !u ? '离线' : u.stun > 0 ? '瘫痪' : novaAim ? '选择落点' : novaReady ? '就绪' : `${nc}%`);
    }
    const size = w.unitsOf('player').filter(e => e.weapon).length;
    a.rally.disabled = !size || this.game.paused || !!w.winner;
    set('rallyState', `全军 ×${size}`);
  }

  update() {
    const w = this.world;
    if (w.rift) this.updateRift();
    const pilot = w.rift?.pilots.player.unit;
    const selectedHp = pilot && this.game.selection.size === 1 && this.game.selection.has(pilot.id) ? pilot.hp : null;
    if (++this.timer % 6 !== 0 && !w.winner && selectedHp === this.lastPilotHp) return;
    this.lastPilotHp = selectedHp;

    // 顶部栏：资金 + 电力条 + 实时战况（击毁/损失）
    this.el.credits.textContent = `${Math.floor(w.credits.player)}`;
    this.el.kills.textContent = `${w.stats.player.kills}/${w.stats.player.lost}`;
    const p = w.power.player;
    const pct = p.supply > 0 ? Math.min(100, (p.demand / p.supply) * 100) : 100;
    this.el.powerFill.style.width = pct + '%';
    this.el.power.textContent = `${p.demand}/${p.supply}`;
    this.el.powerWrap.classList.toggle('low', p.low);

    // 消息
    const msgs = w.messages.filter(m => m.side === 'player');
    if (msgs.length) {
      this.el.msg.textContent = msgs[msgs.length - 1].text;
      this.el.msg.style.opacity = 1;
      this.msgTtl = 36; // ~3.6s
      w.messages.length = 0;
    } else if (this.msgTtl > 0 && --this.msgTtl === 0) {
      this.el.msg.style.opacity = 0;
    }

    // 受击警报横幅（game.alertTtl 由 main 驱动衰减；敌方超武预警期间强制显示）
    const strikeIncoming = (w.strikeAlarm?.ttl ?? 0) > 0;
    if (this.game.alertTtl > 0 || strikeIncoming) {
      this.el.alertBanner.style.display = 'block';
      this.el.alertBanner.textContent = strikeIncoming ? '⚠ 轨道打击来袭 — 疏散！' : '⚠ 遭到攻击';
    } else {
      this.el.alertBanner.style.display = 'none';
    }

    // 暂停/变速徽章
    this.el.pause.textContent = this.game.paused ? '▶' : 'Ⅱ';
    this.el.pause.setAttribute('aria-pressed', String(this.game.paused));
    const gs = this.el.gameState;
    if (this.game.paused) { gs.textContent = '⏸ 已暂停（P 继续）'; gs.className = 'badge warn show'; }
    else if (this.game.SPEEDS[this.game.speedIdx] !== 1) {
      gs.textContent = `⏩ ${this.game.SPEEDS[this.game.speedIdx]}x`;
      gs.className = 'badge show';
    } else gs.className = 'badge';

    // 超级武器按钮：研发授权后显示，冷却倒数（元素缺失时静默跳过）
    if (this.el.superWrap && this.el.superBtn && this.el.superCd) {
      const supReady = w.upgrades.player.owned.has('super');
      this.el.superWrap.classList.toggle('hidden', !supReady);
      if (supReady) {
        const cd = w.superCd.player ?? 0;
        this.el.superCd.textContent = cd > 0 ? `${Math.ceil(cd / 30)}s` : '就绪 · V';
        this.el.superBtn.classList.toggle('ready', cd <= 0);
      }
    }

    // 建造按钮状态
    const owned = new Set(w.buildingsOf('player').map(b => b.type));
    const producers = w.buildingsOf('player').filter(b => b.queue !== undefined);
    for (const [item, btn] of this.buttons) {
      const def = UNITS[item] || BUILDINGS[item] || UPGRADES[item];
      const isUp = !!UPGRADES[item];
      const producerType = UNITS[item] ? UNITS[item].producer : (isUp ? 'radar' : 'yard');
      const hasProducer = owned.has(producerType);
      const prereqOk = w.hasPrereq('player', def);
      const ownedAlready = isUp && w.upgrades.player.owned.has(item);
      const locked = (!hasProducer && !ownedAlready) || !prereqOk;
      btn.classList.toggle('disabled', locked || ownedAlready);
      btn.classList.toggle('placing', w.sides.player.placing === item);
      btn.querySelector('.block').textContent = ownedAlready ? '✓ 已装备全军'
        : locked
          ? (!hasProducer ? `需要${BUILDINGS[producerType].name}` : `需要${def.prereq.map(t => BUILDINGS[t].name).join('/')}`)
          : '';
      btn.querySelector('.bcost').style.color = w.credits.player < def.cost ? 'var(--red)' : '';

      // 队列数量与队首进度
      let count = 0, pct = 0;
      for (const b of producers) {
        for (const q of b.queue) if (q === item) count++;
        if (b.queue[0] === item) pct = Math.min(100, (b.progress / buildTicks(def)) * 100);
      }
      const cnt = btn.querySelector('.bcount');
      cnt.style.display = count ? 'block' : 'none';
      cnt.textContent = count;
      btn.querySelector('.bprog').style.width = pct + '%';
    }

    // 选中信息
    this.updateSelInfo();

    // 胜负结算（附战报统计）
    if (w.winner && !this.overlayShown) {
      this.overlayShown = true;
      this.el.overlay.classList.remove('hidden');
      const scoreWin = w.rift?.score[w.winner] >= RIFT.goal;
      this.el.overlayText.textContent = scoreWin ? (w.winner === 'player' ? '星核夺取' : '星核失守')
        : (w.winner === 'player' ? '任 务 完 成' : '基 地 陷 落');
      this.el.overlayText.className = w.winner === 'player' ? 'win' : 'lose';
      const s = w.stats, c = w.credits;
      const mm = String(Math.floor(w.tickCount / TICK_RATE / 60)).padStart(2, '0');
      const ss = String(Math.floor(w.tickCount / TICK_RATE) % 60).padStart(2, '0');
      this.el.statsGrid.innerHTML = [
        '<span class="h"></span><span class="h pl">蓝军（你）</span><span class="h en">红军（AI）</span><span class="h"></span>',
        w.rift ? `<span class="h">星核积分</span><span class="pl">${Math.floor(w.rift.score.player / TICK_RATE)}</span><span class="en">${Math.floor(w.rift.score.enemy / TICK_RATE)}</span><span></span>` : '',
        `<span class="h">对局时长</span><span class="pl">${mm}:${ss}</span><span class="h"></span><span class="h"></span>`,
        `<span class="h">击毁</span><span class="pl">${s.player.kills}</span><span class="en">${s.enemy.kills}</span><span class="h"></span>`,
        `<span class="h">击毁价值</span><span class="pl">$${s.player.killsValue ?? 0}</span><span class="en">$${s.enemy.killsValue ?? 0}</span><span class="h"></span>`,
        `<span class="h">损失</span><span class="pl">${s.player.lost}</span><span class="en">${s.enemy.lost}</span><span class="h"></span>`,
        `<span class="h">采矿总量</span><span class="pl">$${s.player.mined ?? 0}</span><span class="en">$${s.enemy.mined ?? 0}</span><span class="h"></span>`,
        `<span class="h">超武发射</span><span class="pl">${s.player.superFired ?? 0} 次</span><span class="en">${s.enemy.superFired ?? 0} 次</span><span class="h"></span>`,
        `<span class="h">建造</span><span class="pl">${s.player.built}</span><span class="en">${s.enemy.built}</span><span class="h"></span>`,
        `<span class="h">军费开支</span><span class="pl">$${s.player.spent}</span><span class="en">$${s.enemy.spent}</span><span class="h"></span>`,
        `<span class="h">剩余资金</span><span class="pl">$${Math.floor(c.player)}</span><span class="en">$${Math.floor(c.enemy)}</span><span class="h"></span>`,
      ].join('');
    }
  }

  updateSelInfo() {
    const sel = [...this.game.selection].map(id => this.world.entities.get(id)).filter(Boolean);
    if (!sel.length) { this.el.selinfo.innerHTML = '<span style="color:var(--dim)">点击单位查看详情</span>'; return; }
    const STANCE = { hold: '固守', guard: '警戒', patrol: '巡逻', attackmove: '攻击移动', attack: '攻击', move: '移动', harvest: '采矿', capture: '占领' };
    if (sel.length === 1) {
      const e = sel[0];
      const def = this.world.defOf(e);
      let html = `<b style="color:${SIDE_COLORS[e.side]}">${def.name}</b>　HP ${Math.ceil(e.hp)}/${Math.ceil(e.maxHp)}`;
      if ((e.level || 0) > 0) html += `　<span class="vet">★ 老兵 Lv${e.level + 1}</span>`;
      if (e.kind === 'unit' && e.order?.type && e.order.type !== 'idle') html += `　${STANCE[e.order.type] || e.order.type}`;
      if (e.kind === 'unit' && e.oq?.length) html += `　队列×${e.oq.length}（Shift 追加）`;
      if (e.kind === 'building' && e.queue?.length) html += `<br>${UPGRADES[e.queue[0]] ? '研发中' : '生产中'}：${defOfItem(e.queue[0]).name} ×${e.queue.length}`;
      if (e.type === 'harvester') html += `<br>载矿：${Math.round(e.load || 0)}`;
      if (e.type === 'mcv') html += '<br>按 D 展开为建造厂';
      if (e.kind === 'building' && BUILDINGS[e.type].produces) html += '<br>右键地图设集结点';
      if (e.kind === 'building') {
        if (e.repairSelf && e.hp < e.maxHp) html += '　<span class="vet">🔧 挂机维修中</span>';
        else if (e.hp < e.maxHp) html += '　<span style="color:var(--dim)">按 R 挂机维修</span>';
      }
      this.el.selinfo.innerHTML = html;
      return;
    }
    const counts = {};
    let vet = 0;
    for (const e of sel) {
      const n = this.world.defOf(e).name;
      counts[n] = (counts[n] || 0) + 1;
      if ((e.level || 0) > 0) vet++;
    }
    this.el.selinfo.innerHTML = Object.entries(counts).map(([n, c]) => `${n}×${c}`).join('　') +
      (vet ? `<br><span class="vet">★ 含 ${vet} 名老兵</span>` : '');
  }
}
