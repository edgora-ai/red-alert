import { DIFFS, TICK_RATE, UNITS } from '../config.js';
import { PAINTS } from '../sim/roster.js';
import { isEn, locDiffName, locItemName, locRankLabel, locText } from '../i18n.js';
import { pickMatchMvp, formatChronicleClock } from '../sim/chronicle.js';
import { buildEndingEpilogue, summarizeCampaignDossier } from '../sim/campaignCarry.js';
import { AI_PERSONALITIES } from '../sim/ai.js';
import { portraitSvg } from './drama.js';

function clock(ticks) {
  const seconds = Math.ceil(ticks / TICK_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function seatName(seat, world = null) {
  if (seat.name) return `${seat.slot} · ${seat.name}`;
  if (isEn()) {
    const label = seat.role === 'human'
      ? (world && seat.side !== world.humanSide ? `P${seat.slot}` : 'YOU')
      : `${locDiffName(seat.difficulty, DIFFS[seat.difficulty].name)} AI`;
    return `${seat.slot} · ${label}`;
  }
  const label = seat.role === 'human'
    ? (world && seat.side !== world.humanSide ? `玩家${seat.slot}` : '你')
    : `${DIFFS[seat.difficulty].name} AI`;
  return `${seat.slot} · ${label}`;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

export function scoreTeams(world) {
  const eligible = new Set(world.seats.filter(seat => !world.eliminated.has(seat.side)).map(seat => seat.teamSide));
  const teams = [...world.teams].sort((left, right) => Number(eligible.has(right)) - Number(eligible.has(left))
    || world.rift.score[right] - world.rift.score[left]);
  if (world.spectating) return teams.slice(0, 2);
  const myTeam = world.teamOf(world.localSide);
  return [myTeam, teams.find(team => team !== myTeam)];
}

export class Scoreboard {
  constructor(world, input, game) {
    this.world = world;
    this.game = game;
    this.board = document.getElementById('battleRoster');
    this.toggle = document.getElementById('scoreBtn');
    const en = isEn();
    this.board.innerHTML = '<header></header>' + world.seats.map(seat =>
      `<div class="roster-item"><button data-side="${seat.side}" style="--paint:${PAINTS[seat.color].color}"><strong>${escapeHtml(seatName(seat, world))}</strong><span>${en ? `T${seat.team}` : `${seat.team} 队`}</span><small></small></button><button class="ally-aid-btn" data-aid="${seat.side}" hidden title="${en ? 'Send $500 war funds to this teammate' : '划拨 $500 应急军费援助该队友'}">+$500</button></div>`).join('');
    this.rows = [...this.board.querySelectorAll('button[data-side]')];
    this.aidBtns = [...this.board.querySelectorAll('button[data-aid]')].filter(b => b.dataset?.aid);
    for (const row of this.rows) row.onclick = () => input.focusSeat(row.dataset.side);
    for (const btn of this.aidBtns) {
      btn.onclick = (e) => {
        e.stopPropagation();
        world.issueCommand(world.localSide, { type: 'transfer', toSide: btn.dataset.aid, amount: 500 });
        this.update();
      };
    }
    this.toggle.onclick = () => {
      if (world.observing) game.speedIdx = (game.speedIdx + 1) % game.SPEEDS.length;
      else this.setOpen(this.board.hidden);
      this.update();
    };
    this.setOpen(world.observing);
  }

  setOpen(open) {
    this.board.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.textContent = isEn() ? (open ? 'BUILD' : 'STATUS') : (open ? '建造' : '战况');
  }

  update() {
    const world = this.world;
    const en = isEn();
    if (world.observing !== this.observing) {
      this.observing = world.observing;
      document.body.classList.toggle('observing', world.observing);
      if (world.observing) this.setOpen(true);
    }
    if (world.observing) setText(this.toggle, `${en ? 'SPEC' : '观战'} ${this.game.SPEEDS[this.game.speedIdx]}×`);
    if (this.board.hidden) return;
    const time = world.timeLimit ? `${en ? 'Left ' : '剩余 '}${clock(Math.max(0, world.timeLimit - world.tickCount))}` : clock(world.tickCount);
    const label = en
      ? (world.spectating ? 'Spectator' : world.observing ? 'Ally Vision' : 'Battle Status')
      : (world.spectating ? '全图观战' : world.observing ? '队友视野' : '战况');
    setText(this.board.firstElementChild, `${label} · ${time}`);
    const me = world.localSide;
    for (const row of this.rows) {
      const side = row.dataset.side, seat = world.sides[side];
      const out = world.eliminated.has(side);
      const ally = world.allied(me, side);
      const disabled = out || (!world.spectating && !ally);
      if (row.disabled !== disabled) row.disabled = disabled;
      row.classList.toggle('out', out);
      const nameEl = row.querySelector('strong');
      if (nameEl) setText(nameEl, seatName(seat, world));
      const teamEl = row.querySelector('span');
      if (teamEl) setText(teamEl, en ? `T${seat.team}` : `${seat.team} 队`);
      const relation = en
        ? (world.spectating ? (seat.faction === 'player' ? 'Allies' : 'Soviet') : side === me ? 'You' : ally ? 'Ally' : 'Enemy')
        : (world.spectating ? (seat.faction === 'player' ? '蓝军' : '红军') : side === me ? '本方' : ally ? '友军' : '敌军');
      const pInfo = seat.role === 'ai' && seat.personality ? AI_PERSONALITIES[seat.personality] : null;
      const pTag = pInfo ? ` · ${en ? pInfo.en : pInfo.zh}` : '';
      const score = world.rift ? ` · ${Math.floor(world.rift.score[seat.teamSide] / TICK_RATE)}${en ? 'pt' : ' 分'}` : '';
      const stats = world.stats[side];
      setText(row.querySelector('small'), `${relation}${pTag}${out ? (en ? ' · OUT' : ' · 出局') : ''}${score} · ${en ? 'Kills' : '击毁'} ${stats.kills}`);
      const title = disabled ? relation : `${en ? 'Focus Base' : '定位基地'} · ${seatName(seat, world)}`;
      if (row.title !== title) row.title = title;
      const aidBtn = this.aidBtns?.find(b => b.dataset.aid === side);
      if (aidBtn) {
        const canShowAid = !world.observing && !world.replaying && ally && side !== me && !out;
        aidBtn.hidden = !canShowAid;
        if (canShowAid) {
          aidBtn.disabled = (world.credits[me] || 0) < 500;
          setText(aidBtn, en ? '+$500 AID' : '+$500 援助');
          aidBtn.title = en ? 'Send $500 war funds to this teammate' : '向该盟友划拨 $500 应急军费';
        }
      }
    }
  }
}

export function computeMatchRank(world) {
  const focusSide = world.humanSide || world.winner || world.localSide;
  const stats = world.stats[focusSide] || { kills: 0, lost: 0, killsValue: 0, mined: 0 };
  const won = !world.humanSide ? world.winner !== 'draw' : world.winner === world.teamOf(world.humanSide);
  const wrap = (grade, label, tone) => ({ grade, label: locRankLabel(label), tone });
  if (world.winner === 'draw') return wrap('B', '势均力敌', 'info');
  if (world.mode?.survival && world.survivalState) {
    const cleared = world.survivalState.wavesCleared || 0;
    if (cleared >= 7) return wrap('S', '传奇统帅', 'gold');
    if (cleared >= 5) return wrap('A', '王牌指挥', 'cyan');
    if (cleared >= 3) return wrap('B', '浴血奋战', 'info');
    return wrap('C', '重整旗鼓', 'danger');
  }
  const kd = stats.kills / Math.max(1, stats.lost);
  const mins = world.tickCount / (TICK_RATE * 60);
  let score = won ? 52 : 18;
  score += Math.min(24, kd * 11);
  score += Math.min(14, (stats.killsValue || 0) / 800);
  if (won && mins < 8) score += 10;
  else if (won && mins < 14) score += 5;
  if (won && score >= 84) return wrap('S', '传奇统帅', 'gold');
  if (won && score >= 68) return wrap('A', '王牌指挥', 'cyan');
  if (score >= 46) return wrap('B', won ? '精锐上校' : '浴血奋战', 'info');
  return wrap('C', won ? '险胜过关' : '重整旗鼓', 'danger');
}

export function debriefCrestSvg(state = 'win') {
  if (state === 'lose') {
    return '<svg viewBox="0 0 64 64"><path fill="none" stroke="currentColor" stroke-width="2.4" d="M32 6 54 15v16c0 14-9.5 23.5-22 27C19.5 54.5 10 45 10 31V15z"/><path fill="none" stroke="currentColor" stroke-width="2.2" d="M35 14 27 29l9 5-7 16"/></svg>';
  }
  if (state === 'draw') {
    return '<svg viewBox="0 0 64 64"><polygon fill="none" stroke="currentColor" stroke-width="2.4" points="32,6 54,19 54,45 32,58 10,45 10,19"/><path fill="none" stroke="currentColor" stroke-width="2.2" d="M20 32h24M32 20v24"/></svg>';
  }
  return '<svg viewBox="0 0 64 64"><path fill="none" stroke="currentColor" stroke-width="2" d="M16 49C10 41 9 28 15 18M48 49c6-8 7-21 1-31"/><polygon fill="currentColor" points="32,9 37.5,23.5 53,24.5 41,34.5 45,49.5 32,40.8 19,49.5 23,34.5 11,24.5 26.5,23.5"/></svg>';
}

// PR #34 战后商业级 SVG 现役军力 & 战果演变曲线图（双队半透明面积 + 虚线击毁估值）
export function buildTimelineChartHtml(world, myTeam, rivalTeam, en = isEn()) {
  const samples = world?.timeline;
  if (!myTeam || !rivalTeam || !Array.isArray(samples) || samples.length < 2) return '';
  const W = 760, H = 86, padL = 44, padR = 12, padT = 8, padB = 18;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxT = Math.max(1, samples[samples.length - 1].t);
  let maxVal = 1200;
  for (const s of samples) {
    const a = s.teams?.[myTeam.team];
    const b = s.teams?.[rivalTeam.team];
    maxVal = Math.max(maxVal, a?.army || 0, b?.army || 0, a?.kills || 0, b?.kills || 0);
  }
  const toX = t => +(padL + (t / maxT) * plotW).toFixed(1);
  const toY = v => +(padT + plotH - (v / maxVal) * plotH).toFixed(1);
  const poly = (teamId, key) => samples.map(s => `${toX(s.t)},${toY(s.teams?.[teamId]?.[key] || 0)}`).join(' ');
  const area = (teamId, key) => `${toX(samples[0].t)},${padT + plotH} ${poly(teamId, key)} ${toX(samples[samples.length - 1].t)},${padT + plotH}`;
  const fmtK = v => (v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`);
  const fmtClk = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const midT = Math.round(maxT / 2);

  return `<div class="debrief-chart">
    <div class="dc-chart-head">
      <span class="dc-kicker">${en ? '📈 BATTLE POWER & KILL VALUE TIMELINE' : '📈 现役军力与击毁价值演变曲线'}</span>
      <div class="dc-legend">
        <span><i style="background:${myTeam.color}"></i>${en ? `Team ${myTeam.team} Army` : `${myTeam.team} 队军力`}</span>
        <span><i style="background:${rivalTeam.color}"></i>${en ? `Team ${rivalTeam.team} Army` : `${rivalTeam.team} 队军力`}</span>
        <span class="dc-dash"><i></i>${en ? 'Dashed: Kill Value' : '虚线：累计击毁价值'}</span>
      </div>
    </div>
    <svg viewBox="0 0 ${W} ${H}" class="dc-svg" role="img" aria-label="${en ? 'Battle timeline chart' : '战况演变曲线'}">
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(120,175,215,0.16)" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${(padT + plotH * 0.5).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH * 0.5).toFixed(1)}" stroke="rgba(120,175,215,0.14)" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(120,175,215,0.28)"/>
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" class="dc-ax">${fmtK(maxVal)}</text>
      <text x="${padL - 5}" y="${(padT + plotH * 0.5 + 3).toFixed(1)}" text-anchor="end" class="dc-ax">${fmtK(Math.round(maxVal * 0.5))}</text>
      <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" class="dc-ax">$0</text>
      <text x="${padL}" y="${H - 4}" text-anchor="start" class="dc-ax">00:00</text>
      <text x="${toX(midT)}" y="${H - 4}" text-anchor="middle" class="dc-ax">${fmtClk(midT)}</text>
      <text x="${W - padR}" y="${H - 4}" text-anchor="end" class="dc-ax">${fmtClk(maxT)}</text>
      <polygon points="${area(rivalTeam.team, 'army')}" fill="${rivalTeam.color}" fill-opacity="0.11"/>
      <polygon points="${area(myTeam.team, 'army')}" fill="${myTeam.color}" fill-opacity="0.14"/>
      <polyline points="${poly(rivalTeam.team, 'kills')}" fill="none" stroke="${rivalTeam.color}" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.72"/>
      <polyline points="${poly(myTeam.team, 'kills')}" fill="none" stroke="${myTeam.color}" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.82"/>
      <polyline points="${poly(rivalTeam.team, 'army')}" fill="none" stroke="${rivalTeam.color}" stroke-width="2.2" stroke-linejoin="round"/>
      <polyline points="${poly(myTeam.team, 'army')}" fill="none" stroke="${myTeam.color}" stroke-width="2.4" stroke-linejoin="round"/>
    </svg>
  </div>`;
}

// V50 战后「战术操作高光 & 智能复盘教练」（纯函数，全中英双语零中文泄漏）
export function buildTacticalDebrief(world, side = world?.humanSide || world?.localSide, en = false) {
  if (!world || !side) return { badges: [], coachTip: '', won: false };
  const st = world.stats?.[side] || {};
  const won = !world.humanSide ? world.winner !== 'draw' : world.winner === world.teamOf(world.humanSide);
  const badges = [];
  if ((st.flankCrits || 0) > 0) badges.push({ icon: '💥', label: en ? 'Flank Crits' : '侧背暴击', value: `×${st.flankCrits}`, tone: 'gold' });
  if ((st.shatters || 0) > 0) badges.push({ icon: '⚔', label: en ? 'Armor Shatters' : '破甲爆裂', value: `×${st.shatters}`, tone: 'amber' });
  if ((st.interrupts || 0) > 0) badges.push({ icon: '⚡', label: en ? 'Boss Interrupts' : '打断 Boss', value: `×${st.interrupts}`, tone: 'cyan' });
  if ((st.suppressions || 0) > 0) badges.push({ icon: '⚠', label: en ? 'Suppressions' : '火力压制', value: `×${st.suppressions}`, tone: 'amber' });
  if ((st.retreats || 0) > 0) badges.push({ icon: '🔧', label: en ? 'Retreat Saves' : '伤撤保兵', value: `×${st.retreats}`, tone: 'green' });

  const microScore = (st.flankCrits || 0) + (st.shatters || 0) * 2 + (st.interrupts || 0) * 3 + (st.retreats || 0) * 2;
  const rank = computeMatchRank(world);
  const enemyAir = [...world.entities.values()].some(e => !e.dead && e.kind === 'unit' && world.hostile(side, e.side) && UNITS[e.type]?.fly);
  let coachTip = '';
  if (won) {
    if (microScore >= 6) {
      coachTip = en
        ? 'Masterful combined-arms micro! Your flank crits, armor shatters, and tactical saves dismantled enemy lines.'
        : '顶级多兵种微操！侧背暴击、破甲爆裂与伤撤保兵完美撕碎了敌方防线。';
    } else if (rank.grade === 'S') {
      coachTip = en
        ? 'Legendary S-Rank command! Take [`] 0.25× Tactical Slow-Mo + Flank Crits (1.45×) into Brutal Skirmish or Endless Survival next.'
        : '传奇 S 级指挥表现！下局不妨带入 [`] 0.25× 战术子弹时间与绕后暴击，挑战残酷遭遇战或无尽生存！';
    } else {
      coachTip = en
        ? 'Solid victory! Try [`] 0.25× Tactical Slow-Mo + Flank Crits (1.45×) next match to push for an S-Rank!'
        : '漂亮的胜利！下局试试按 [`] 开启 0.25× 战术子弹时间配合绕后 1.45× 暴击冲刺 S 级传奇评价！';
    }
  } else if (enemyAir) {
    coachTip = en
      ? 'Coach Tip: Enemy air power pressured your line — deploy AA Hunters ($700) or SAM sites early when the topbar Advisor flashes.'
      : '复盘建议：敌方空军造成重创——留意顶栏克制顾问提示，尽早补防空猎手或防空导弹阵地拦截。';
  } else if ((st.mined || 0) < 3500) {
    coachTip = en
      ? 'Coach Tip: Economy fell behind — maintain 2 Harvesters and send an Engineer to capture neutral Oil Derricks early.'
      : '复盘建议：前中期采矿节奏偏慢——保持 2 辆矿车运转，并尽早派工程师占领中立油井建立资金优势。';
  } else {
    coachTip = en
      ? 'Coach Tip: Use [`] 0.25× Slow-Mo to issue [Alt+R] Retreat Repair on wounded veterans and [X] Smart Scatter out of Boss red telegraphs.'
      : '复盘建议：团战关键时刻按 [`] 切入 0.25× 战术子弹时间，配合 [Alt+R] 倒车撤修保老兵与 [X] 散兵躲避 Boss 红圈！';
  }
  return { badges, coachTip, won };
}

export function resultTable(world) {
  const focusSide = world.humanSide || world.seats[0]?.side || 'player';
  const focusSeat = world.sides[focusSide] || world.seats[0];
  const ps = world.stats[focusSide] || { kills: 0, lost: 0, killsValue: 0, mined: 0, built: 0 };
  const kdText = ps.lost > 0 ? (ps.kills / ps.lost).toFixed(2) : `${ps.kills}.0`;

  // 聚合我方阵营 vs 最强对手阵营数据，生成直观双边对比条
  const teamTotals = new Map();
  for (const seat of world.seats) {
    const st = world.stats[seat.side];
    const cur = teamTotals.get(seat.team) || { team: seat.team, color: PAINTS[seat.color].color, kills: 0, killsValue: 0, mined: 0, built: 0 };
    cur.kills += st.kills; cur.killsValue += st.killsValue; cur.mined += st.mined; cur.built += st.built;
    teamTotals.set(seat.team, cur);
  }
  const myTeam = teamTotals.get(focusSeat?.team) || [...teamTotals.values()][0];
  const rivalTeam = [...teamTotals.values()].filter(t => t.team !== myTeam?.team).sort((a, b) => b.killsValue - a.killsValue)[0];

  const barRow = (label, aVal, bVal, fmt = v => v) => {
    const sum = Math.max(1, aVal + bVal);
    const aPct = Math.round((aVal / sum) * 100);
    return `<div class="db-bar-row"><span class="db-val a">${fmt(aVal)}</span><div class="db-bar-mid"><small>${label}</small><div class="db-track"><i style="width:${aPct}%;background:${myTeam.color}"></i><em style="width:${100 - aPct}%;background:${rivalTeam.color}"></em></div></div><span class="db-val b">${fmt(bVal)}</span></div>`;
  };

  const en = isEn();
  const reason = locText(world.winReason || (en ? 'Operation Complete' : '战役结算'));
  const kpis = `<div class="debrief-kpis">
    <div class="dk-card"><span>${en ? 'DURATION' : '作战时长'}</span><strong>${clock(world.tickCount)}</strong><small>${reason}</small></div>
    <div class="dk-card"><span>${en ? 'KILLS / LOSSES' : '击毁 / 战损'}</span><strong>${ps.kills} / ${ps.lost}</strong><small>K/D ${kdText}</small></div>
    <div class="dk-card"><span>${en ? 'DESTROYED VALUE' : '总击毁价值'}</span><strong>$${(ps.killsValue || 0).toLocaleString()}</strong><small>${en ? 'Combat value' : '火力压制估值'}</small></div>
    <div class="dk-card"><span>${en ? 'ORE HARVESTED' : '累计采矿军费'}</span><strong>$${(ps.mined || 0).toLocaleString()}</strong><small>${en ? `Built ${ps.built || 0}` : `建造 ${ps.built || 0} 项设施`}</small></div>
  </div>`;

  const bars = myTeam && rivalTeam ? `<div class="debrief-bars">
    ${barRow(en ? 'Kill Value' : '击毁价值', myTeam.killsValue, rivalTeam.killsValue, v => `$${v.toLocaleString()}`)}
    ${barRow(en ? 'Ore Mined' : '累计采矿', myTeam.mined, rivalTeam.mined, v => `$${v.toLocaleString()}`)}
    ${barRow(en ? 'Units Destroyed' : '击毁单位', myTeam.kills, rivalTeam.kills)}
    ${barRow(en ? 'Built' : '设施建造', myTeam.built, rivalTeam.built)}
  </div>` : '';

  const mvp = pickMatchMvp(world);
  const logs = (world.chronicle || []).slice(-4);
  const fallenList = (world.fallenHeroes || []).filter(f => !world.humanSide || world.allied(world.humanSide, f.side)).slice(-3);
  const mvpMems = (mvp?.memories || []).slice(-2);
  const mvpName = mvp ? (mvp.persona ? (en ? mvp.persona.en : mvp.persona.zh) : (en ? (mvp.nameEn || mvp.callsignEn || 'Veteran') : (mvp.nameZh || mvp.callsignZh || '战地老兵'))) : '';
  const mvpUnit = mvp ? (mvp.type ? locItemName(mvp.type, UNITS[mvp.type]?.name || mvp.type) : (en ? 'Veteran' : '王牌单位')) : '';
  const mvpBio = mvp?.persona ? (en ? (mvp.persona.bioEn || '') : (mvp.persona.bioZh || '')) : '';
  const chronicleHtml = (mvp || logs.length) ? `<div class="debrief-chronicle">
    ${mvp ? `<div class="dc-mvp">
      <div class="dc-kicker">${en ? '★ BATTLE MVP · HONOR ROLL' : '★ 本场英雄榜 · 战地纪念碑'}</div>
      <div class="dc-mvp-wrap">
        <div class="dc-portrait">${portraitSvg(mvp.portrait || mvp.persona?.portrait || 'armor')}</div>
        <div class="dc-mvp-body">
          <div class="dc-hero-head">
            <strong>${escapeHtml(mvpName)}</strong>
            <span class="dc-status ${mvp.kia ? 'kia' : 'alive'}">${mvp.kia ? (en ? '✦ FALLEN HERO (KIA)' : '✦ 壮烈殉职 · 永垂不朽') : (en ? '★ SURVIVED' : '★ 荣耀凯旋')}</span>
          </div>
          <div class="dc-meta">${escapeHtml(mvpUnit)} · ${en ? 'Kills' : '击毁'} ${mvp.kills || 0}${mvp.level > 0 ? ` · ★Lv${mvp.level + 1}` : ''}${mvp.miracleMedal ? (en ? ' · ✦ Miracle Survivor' : ' · ✦ 死里逃生') : ''}</div>
          ${mvpMems.length ? `<ul class="dc-mems">${mvpMems.map(m => `<li><b>${m.clock}</b><span>${escapeHtml(en ? m.en : m.zh)}</span></li>`).join('')}</ul>` : (mvpBio ? `<p class="dc-bio">“${escapeHtml(mvpBio)}”</p>` : '')}
        </div>
      </div>
      ${fallenList.length ? `<div class="dc-memoriam"><span>${en ? 'IN MEMORIAM' : '悼念阵亡战友'}</span>${fallenList.map(f => {
        const fallenName = f.persona
          ? (en ? f.persona.en : f.persona.zh)
          : (en ? (f.nameEn || f.callsignEn || f.name || 'Unit') : (f.nameZh || f.callsignZh || f.name || '阵亡单位'));
        return `<em>${escapeHtml(fallenName)} · ${en ? `${f.kills || 0}K` : `${f.kills || 0} 杀`} (${formatChronicleClock(f.diedTick || 0)})</em>`;
      }).join('')}</div>` : ''}
    </div>` : ''}
    ${logs.length ? `<div class="dc-diary">
      <div class="dc-kicker">${en ? '📜 CAMPAIGN WAR CHRONICLE' : '📜 本场战役编年史'}</div>
      <ul>${logs.map(c => `<li><b>${c.clock}</b><span>${escapeHtml(en ? c.en : c.zh)}</span></li>`).join('')}</ul>
    </div>` : ''}
  </div>` : '';

  const rows = world.seats.map(seat => {
    const stats = world.stats[seat.side];
    const points = world.rift ? `<td>${(world.rift.score[seat.teamSide] / TICK_RATE).toFixed(1)}</td>` : '';
    return `<tr><th style="color:${PAINTS[seat.color].color}">${escapeHtml(seatName(seat, world))}</th><td>${en ? `T${seat.team}` : `${seat.team} 队`}</td>${points}
      <td>${stats.kills} / ${stats.lost}</td><td>$${stats.killsValue}</td><td>$${stats.mined}</td><td>${stats.built}</td>
      <td>${stats.superFired}</td><td>$${stats.spent}</td><td>$${Math.floor(world.credits[seat.side])}</td></tr>`;
  });
  const chartHtml = buildTimelineChartHtml(world, myTeam, rivalTeam, en);
  const tac = buildTacticalDebrief(world, focusSide, en);
  const tacticsHtml = `<div class="debrief-tactics">
    <div class="dt-head">
      <span class="dt-kicker">${en ? '🎯 TACTICAL MASTERY & DEBRIEF COACH' : '🎯 本场战术微操高光 · 复盘教练'}</span>
      ${tac.badges.length ? `<div class="dt-badges">${tac.badges.map(b => `<span class="dt-badge tone-${b.tone}">${b.icon} ${escapeHtml(b.label)} <b>${escapeHtml(b.value)}</b></span>`).join('')}</div>` : ''}
    </div>
    <p class="dt-tip">${escapeHtml(tac.coachTip)}</p>
  </div>`;
  let epilogueHtml = '';
  if (world.campaignState && world.campaignProfile && world.winner === world.teamOf(world.humanSide || world.localSide)) {
    const ep = buildEndingEpilogue(world.campaignProfile, en);
    const dos = summarizeCampaignDossier(world.campaignProfile, en);
    const vets = (world.campaignProfile.veterans || []).slice(0, 4);
    epilogueHtml = `<div class="debrief-epilogue doc-${world.campaignProfile.doctrine || 'balanced'}">
      <span class="de-badge">${escapeHtml(ep.badge)}</span>
      <h4>${escapeHtml(ep.title)}</h4>
      <p>${escapeHtml(ep.text)}</p>
      ${vets.length ? `<div class="de-vets">${vets.map(v => `<span class="de-vet">★ ${escapeHtml(en ? v.callsignEn : v.callsignZh)} · ${escapeHtml(locItemName(v.type, UNITS[v.type]?.name || v.type))} (${v.kills || 0}K)</span>`).join('')}</div>` : ''}
      ${dos.memorial.length ? `<div class="de-memorial"><span>🕯 ${en ? 'CAMPAIGN MEMORIAL' : '跨幕英灵碑'}</span>${dos.memorial.map(m => `<em>${escapeHtml(m.callsign)} · ${m.kills}K (${escapeHtml(m.missionName)})</em>`).join('')}</div>` : ''}
    </div>`;
  }
  return `${kpis}${tacticsHtml}${epilogueHtml}${chronicleHtml}${chartHtml}${bars}<table><caption>${reason} · ${clock(world.tickCount)}</caption><thead><tr><th>${en ? 'Seat' : '席位'}</th><th>${en ? 'Team' : '队伍'}</th>${world.rift ? `<th>${en ? 'Pts' : '队分'}</th>` : ''}
    <th>${en ? 'K / L' : '击毁 / 损失'}</th><th>${en ? 'Value' : '击毁价值'}</th><th>${en ? 'Mined' : '采矿'}</th><th>${en ? 'Built' : '建造'}</th><th>${en ? 'SW' : '超武'}</th><th>${en ? 'Spent' : '军费'}</th><th>${en ? 'Bank' : '余额'}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
