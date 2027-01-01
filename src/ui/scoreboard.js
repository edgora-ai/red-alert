import { DIFFS, TICK_RATE, UNITS, BUILDINGS, UPGRADES } from '../config.js';
import { PAINTS } from '../sim/roster.js';
import { dict, isEn, locDiffName, locItemName, locModeName, locRankLabel, locText } from '../i18n/i18n.js';
import { pickMatchMvp, formatChronicleClock } from '../sim/chronicle.js';
import { buildEndingEpilogue, buildActDebrief, summarizeCampaignDossier } from '../sim/campaignCarry.js';
import { AI_PERSONALITIES } from '../sim/ai.js';
import { formatMutatorIcons, formatMutatorLabels } from '../sim/mutators.js';
import { portraitSvg } from './drama.js';
import { escapeHtml } from './html.js';
import { shareImageNative } from '../platform/runtime.js';

function clock(ticks) {
  const seconds = Math.ceil(ticks / TICK_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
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

// V224: 战况面板席位实时摘要格式化器（盟友/观战显示科技阶梯/军力/超武就绪，敌方严守战争迷雾绝不泄密）
export function formatSeatStatusLine(world, side, en = false) {
  const seat = world?.sides?.[side];
  if (!seat) return '';
  const me = world.localSide;
  const out = world.eliminated?.has?.(side) || false;
  const ally = world.allied?.(me, side) || false;
  const fullIntel = !!(world.spectating || world.replaying || ally);
  const relation = en
    ? (world.spectating ? (seat.faction === 'player' ? 'Allies' : 'Soviet') : side === me ? 'You' : ally ? 'Ally' : 'Enemy')
    : (world.spectating ? (seat.faction === 'player' ? '蓝军' : '红军') : side === me ? '本方' : ally ? '友军' : '敌军');
  const pInfo = seat.role === 'ai' && seat.personality ? AI_PERSONALITIES[seat.personality] : null;
  const pTag = pInfo ? ` · ${en ? pInfo.en : pInfo.zh}` : '';
  const score = world.rift ? ` · ${Math.floor(world.rift.score[seat.teamSide] / TICK_RATE)}${en ? 'pt' : ' 分'}` : '';
  const stats = world.stats?.[side] || { kills: 0 };
  let intel = '';
  if (fullIntel && !out) {
    const blds = world.buildingsOf ? world.buildingsOf(side) : [];
    const units = world.unitsOf ? world.unitsOf(side) : [];
    const hasSuper = !!world.upgrades?.[side]?.owned?.has('super');
    const hasRadar = blds.some(b => b.type === 'radar' && !b.dead);
    const hasNpower = blds.some(b => b.type === 'npower' && !b.dead);
    const hasFactory = blds.some(b => b.type === 'factory' && !b.dead);
    const tier = (hasSuper || (hasRadar && hasNpower)) ? 'T3' : (hasRadar || hasFactory) ? 'T2' : 'T1';
    const combatN = units.filter(u => !u.dead && u.type !== 'harvester' && u.type !== 'mcv').length;
    const harvN = units.filter(u => !u.dead && u.type === 'harvester').length;
    const swReady = hasSuper && !world.noSuperweapons && (world.superCd?.[side] ?? 0) <= 0;
    intel = ` · ${tier} · ⚔${combatN}${swReady ? (en ? ' · ⚡SW' : ' · ⚡超武') : ''} · ⛏${harvN}`;
  }
  return `${relation}${pTag}${out ? (en ? ' · OUT' : ' · 出局') : ''}${intel}${score} · ${en ? 'Kills' : '击毁'} ${stats.kills}`;
}

// V271: 战况面板底部防穿雾战区掌控与战损效能摘要（我方/友军采矿车、已占战略地标、王牌数与实时战损交换比，绝不泄露迷雾内敌方数据）
export function computeTheaterControlSummary(world, en = false) {
  if (!world) return { harvs: 0, landmarks: 0, aces: 0, tradePct: null, line: '' };
  const me = world.localSide;
  const fullObs = !!(world.spectating || world.replaying);
  let harvs = 0, landmarks = 0, aces = 0;
  let kVal = 0, lVal = 0;
  for (const e of world.entities?.values?.() || []) {
    if (e.dead) continue;
    const mine = fullObs ? true : !!(world.allied?.(me, e.side));
    if (!mine) continue;
    if (e.kind === 'unit') {
      if (e.type === 'harvester') harvs++;
      if ((e.level || 0) >= 2) aces++;
    } else if (e.kind === 'building' && (e.type === 'derrick' || e.type === 'uplink' || e.type === 'hospital') && e.side !== 'neutral') {
      landmarks++;
    }
  }
  for (const s of world.sideIds || Object.keys(world.sides || {})) {
    if (!fullObs && !world.allied?.(me, s)) continue;
    const st = world.stats?.[s];
    if (st) {
      kVal += st.killsValue || 0;
      lVal += st.lostValue || 0;
    }
  }
  const totalVal = kVal + lVal;
  const tradePct = totalVal > 0 ? Math.round((kVal * 100) / totalVal) : null;
  const parts = [
    en ? `⛏ Harvs ${harvs}` : `⛏ 矿车 ${harvs}`,
    en ? `🛢 Landmarks ${landmarks}` : `🛢 地标 ${landmarks}`,
    en ? `★ Aces ${aces}` : `★ 王牌 ${aces}`,
  ];
  if (tradePct != null) parts.push(en ? `⚖ Trade ${tradePct}%` : `⚖ 战损比 ${tradePct}%`);
  return { harvs, landmarks, aces, tradePct, line: parts.join(' · ') };
}

export class Scoreboard {
  constructor(world, input, game) {
    this.world = world;
    this.game = game;
    this.board = document.getElementById('battleRoster');
    this.toggle = document.getElementById('scoreBtn');
    const en = isEn();
    this.board.innerHTML = '<header></header>' + world.seats.map(seat =>
      `<div class="roster-item"><button data-side="${seat.side}" style="--paint:${PAINTS[seat.color].color}"><strong>${escapeHtml(seatName(seat, world))}</strong><span>${en ? `T${seat.team}` : `${seat.team} 队`}</span><small></small></button><button class="ally-aid-btn" data-aid="${seat.side}" hidden title="${en ? 'Send $500 war funds to this teammate' : '划拨 $500 应急军费援助该队友'}">+$500</button></div>`).join('')
      + '<footer class="roster-theater" style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(120,210,255,.16);font-size:11px;color:#9cc7e6;text-align:center"></footer>';
    this.footer = this.board.querySelector?.('.roster-theater') || null;
    this.rows = [...this.board.querySelectorAll('button[data-side]')];
    this.aidBtns = [...this.board.querySelectorAll('button[data-aid]')].filter(b => b.dataset?.aid);
    for (const row of this.rows) row.onclick = () => input.focusSeat(row.dataset.side);
    for (const btn of this.aidBtns) {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (this.world.observing || this.world.replaying) return;
        this.world.issueCommand(this.world.localSide, { type: 'transfer', toSide: btn.dataset.aid, amount: 500 });
        this.update();
      };
    }
    this.toggle.onclick = () => {
      if (this.world.observing || this.world.replaying) game.speedIdx = (game.speedIdx + 1) % game.SPEEDS.length;
      else this.setOpen(this.board.hidden);
      this.update();
    };
    this.setOpen(!!(world.observing || world.replaying));
  }

  setWorld(nextWorld) {
    this.world = nextWorld;
    this.observing = undefined;
    if (nextWorld && !nextWorld.observing && !nextWorld.replaying) this.setOpen(false);
    this.update();
  }

  destroy() {
    for (const row of this.rows || []) row.onclick = null;
    for (const btn of this.aidBtns || []) btn.onclick = null;
    if (this.toggle) this.toggle.onclick = null;
    this.rows = [];
    this.aidBtns = [];
    this.world = null;
    this.game = null;
  }

  setOpen(open) {
    this.board.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.textContent = isEn() ? (open ? 'BUILD' : 'STATUS') : (open ? '建造' : '战况');
  }

  update() {
    const world = this.world;
    const en = isEn();
    const isReadOnly = !!(world.observing || world.replaying);
    if (isReadOnly !== this.observing) {
      const wasObs = this.observing;
      this.observing = isReadOnly;
      document.body.classList.toggle('observing', isReadOnly);
      if (isReadOnly) this.setOpen(true);
      else if (wasObs === true) this.setOpen(false);
    }
    if (isReadOnly) setText(this.toggle, `${en ? 'SPEC' : '观战'} ${this.game.SPEEDS[this.game.speedIdx]}×`);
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
      const disabled = out || (!world.spectating && !world.replaying && !ally);
      if (row.disabled !== disabled) row.disabled = disabled;
      row.classList.toggle('out', out);
      const nameEl = row.querySelector('strong');
      if (nameEl) setText(nameEl, seatName(seat, world));
      const teamEl = row.querySelector('span');
      if (teamEl) setText(teamEl, en ? `T${seat.team}` : `${seat.team} 队`);
      const relation = en
        ? (world.spectating ? (seat.faction === 'player' ? 'Allies' : 'Soviet') : side === me ? 'You' : ally ? 'Ally' : 'Enemy')
        : (world.spectating ? (seat.faction === 'player' ? '蓝军' : '红军') : side === me ? '本方' : ally ? '友军' : '敌军');
      setText(row.querySelector('small'), formatSeatStatusLine(world, side, en));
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
    if (this.footer) {
      setText(this.footer, computeTheaterControlSummary(world, en).line);
    }
  }
}

export function computeMatchRank(world, en = isEn()) {
  const focusSide = world.humanSide || world.winner || world.localSide;
  const stats = world.stats[focusSide] || { kills: 0, lost: 0, killsValue: 0, mined: 0 };
  const won = !world.humanSide ? world.winner !== 'draw' : world.winner === world.teamOf(world.humanSide);
  const wrap = (grade, label, tone) => ({ grade, label: locRankLabel(label, en), tone });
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

export const TIMELINE_METRICS = ['army', 'mined', 'kills'];

// V90: 纯函数提取多维度战况时间轴曲线与转折点遥测（军力 / 经济 / 击毁价值）
export function buildTimelineSeries(world, myTeamId, rivalTeamId, metric = 'army') {
  const key = TIMELINE_METRICS.includes(metric) ? metric : 'army';
  const raw = world?.timeline;
  if (!Array.isArray(raw) || raw.length === 0 || myTeamId == null || rivalTeamId == null) return null;
  const samples = raw.length >= 2 ? raw : [{ t: 0, teams: raw[0].teams }, { t: Math.max(1, raw[0].t || 10), teams: raw[0].teams }];
  const maxT = Math.max(1, samples[samples.length - 1].t);
  let maxVal = key === 'army' ? 1200 : 800;
  let myPeak = 0, rivalPeak = 0;
  const points = samples.map(s => {
    const a = s.teams?.[myTeamId] || {};
    const b = s.teams?.[rivalTeamId] || {};
    const myVal = a[key] || 0;
    const rivalVal = b[key] || 0;
    const myKills = a.kills || 0;
    const rivalKills = b.kills || 0;
    if (myVal > myPeak) myPeak = myVal;
    if (rivalVal > rivalPeak) rivalPeak = rivalVal;
    maxVal = Math.max(maxVal, myVal, rivalVal, key === 'army' ? myKills : 0, key === 'army' ? rivalKills : 0);
    return { t: s.t, myVal, rivalVal, myKills, rivalKills };
  });
  // 转折点：找出我方与对手差值斜率突变最大或最大领先优势点（用于曲线标注高光菱形）
  let turningPoint = null;
  if (points.length >= 3) {
    let bestScore = -1;
    for (let i = 1; i < points.length; i++) {
      const prevGap = points[i - 1].myVal - points[i - 1].rivalVal;
      const curGap = points[i].myVal - points[i].rivalVal;
      const swing = Math.abs(curGap - prevGap);
      const crossed = (prevGap <= 0 && curGap > 0) || (prevGap >= 0 && curGap < 0);
      const score = swing * (crossed ? 1.55 : 1) + Math.abs(curGap) * 0.15;
      if (score > bestScore && (points[i].myVal > 0 || points[i].rivalVal > 0)) {
        bestScore = score;
        turningPoint = { t: points[i].t, val: points[i].myVal >= points[i].rivalVal ? points[i].myVal : points[i].rivalVal, favorMy: curGap >= 0 };
      }
    }
  }
  return { metric: key, points, maxT, maxVal, myPeak, rivalPeak, turningPoint };
}

// V113: 计算战后「⚡ 回到转折点重战」的精准回溯帧（默认回溯至转折点前 leadSeconds 秒，避免落入终局已分胜负帧）
export function computeTurningPointRewindTick(world, replay = null, leadSeconds = 10) {
  const endTick = Math.max(0, Math.round(Number(replay?.endTick ?? world?.tickCount ?? 0)));
  if (endTick < TICK_RATE) return null;
  const me = world?.localSide;
  // V197: recordTimelineSample 以数字 seat.team (1/2/...) 为键，必须优先取 sides[me].team 与 seats 内的数字队号，兼容旧 mock 再回退 teamOf/teams
  const myTeamId = world?.sides?.[me]?.team ?? world?.teamOf?.(me) ?? 1;
  let rivalTeamId = null;
  if (Array.isArray(world?.seats)) {
    const rivalSeat = world.seats.find(s => s && s.team != null && s.team !== myTeamId);
    if (rivalSeat) rivalTeamId = rivalSeat.team;
  }
  if (rivalTeamId == null && world?.sides) {
    for (const s of Object.values(world.sides)) {
      if (s && s.team != null && s.team !== myTeamId) { rivalTeamId = s.team; break; }
    }
  }
  if (rivalTeamId == null && Array.isArray(world?.teams)) {
    rivalTeamId = world.teams.find(t => t !== myTeamId) ?? null;
  }
  const series = (myTeamId != null && rivalTeamId != null)
    ? buildTimelineSeries(world, myTeamId, rivalTeamId, 'army')
    : null;
  const leadTicks = Math.max(0, Math.round(leadSeconds * TICK_RATE));
  let rawTick;
  let source;
  let turnSec;
  if (series?.turningPoint && Number.isFinite(series.turningPoint.t)) {
    turnSec = Math.max(0, Math.round(series.turningPoint.t));
    rawTick = Math.round(series.turningPoint.t * TICK_RATE) - leadTicks;
    source = 'turningPoint';
  } else {
    rawTick = Math.round(endTick * 0.55) - leadTicks;
    turnSec = Math.round((endTick * 0.55) / TICK_RATE);
    source = 'midpoint';
  }
  const maxSafeTick = Math.max(0, endTick - Math.min(TICK_RATE * 2, Math.floor(endTick * 0.25)));
  const tick = Math.max(0, Math.min(maxSafeTick, rawTick));
  const sec = Math.floor(tick / TICK_RATE);
  const clockStr = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  return { tick, sec, clock: clockStr, turnSec, source, endTick };
}

// V121: 战后双方科技攀升与建造时序（Build Order）复盘对比条
export function buildOrderCompareHtml(world, focusSide, rivalSide, en = isEn()) {
  const log = world?.buildLog;
  if (!Array.isArray(log) || !log.length || !focusSide) return '';
  const fmtName = item => {
    if (item === 'expansion') return en ? 'Expansion Yard' : '分矿基地';
    if (item === 'refinery2') return en ? '2nd Refinery' : '二矿精炼厂';
    if (item === 'super') return en ? 'Superweapon' : '超级武器';
    const def = BUILDINGS[item] || UNITS[item] || UPGRADES[item];
    return locItemName(item, def?.name || item);
  };
  const fmtTime = tick => {
    const s = Math.max(0, Math.floor((tick || 0) / TICK_RATE));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const renderRow = (side, fallbackLabel) => {
    if (!side || !world.sides?.[side]) return '';
    const entries = log.filter(m => m.side === side).slice(0, 8);
    if (!entries.length) return '';
    const color = PAINTS[world.sides[side].color]?.color || '#6df2ff';
    const seat = world.seats?.find(s => s.side === side);
    const label = seat ? seatName(seat, world) : fallbackLabel;
    return `<div class="dbl-row"><span class="dbl-side" style="color:${color}">${escapeHtml(label)}</span><div class="dbl-chips">${entries.map(m => `<span class="dbl-chip${m.kind === 'upgrade' || m.kind === 'unit' ? ' major' : ''}"><b>${fmtTime(m.tick)}</b> ${escapeHtml(fmtName(m.item))}</span>`).join('')}</div></div>`;
  };
  const myRow = renderRow(focusSide, en ? 'YOU' : '我方');
  const rivalRow = rivalSide ? renderRow(rivalSide, en ? 'RIVAL' : '对手') : '';
  if (!myRow && !rivalRow) return '';
  return `<div class="debrief-buildlog"><div class="dbl-kicker">${en ? '📋 TECH & BUILD-ORDER TIMING' : '📋 科技攀升与建造时序复盘'}</div>${myRow}${rivalRow}</div>`;
}

// V130 战损转化率与经济效率复盘对比条（纯函数，EN 零中文残留）
export function buildEfficiencyCompareHtml(world, focusSide, rivalSide, en = isEn()) {
  if (!world?.stats?.[focusSide]) return '';
  const mins = Math.max(0.25, (world.tickCount || 0) / (TICK_RATE * 60));
  const metric = (side) => {
    const st = world.stats[side] || {};
    const seat = world.sides?.[side];
    const col = seat ? (PAINTS[seat.color]?.color || '#66f2ff') : '#66f2ff';
    const tradePct = Math.round(((st.killsValue || 0) / Math.max(1, st.spent || 1)) * 100);
    const epm = Math.round((st.mined || 0) / mins);
    const kd = (st.lost || 0) > 0 ? ((st.kills || 0) / st.lost).toFixed(2) : `${st.kills || 0}.0`;
    const plays = (st.flanks || 0) + (st.shatters || 0) + (st.interrupts || 0) + (st.retreats || 0);
    return {
      name: seat ? seatName(seat, world) : side,
      col,
      tradePct,
      epm,
      kd,
      plays,
    };
  };
  const a = metric(focusSide);
  const b = rivalSide && world.stats?.[rivalSide] ? metric(rivalSide) : null;
  const card = (m) => `<div class="db-eff-row"><span class="db-eff-who" style="color:${m.col}">${escapeHtml(m.name)}</span>`
    + `<span class="db-eff-chip"><b>${en ? 'Trade ROI' : '战损比'}</b> ${m.tradePct}%</span>`
    + `<span class="db-eff-chip"><b>${en ? 'Income/m' : '每分采矿'}</b> $${m.epm.toLocaleString()}</span>`
    + `<span class="db-eff-chip"><b>K/D</b> ${m.kd}</span>`
    + (m.plays > 0 ? `<span class="db-eff-chip gold"><b>${en ? 'Tactics' : '战术高光'}</b> ×${m.plays}</span>` : '')
    + `</div>`;
  return `<div class="debrief-eff"><div class="dbl-kicker">${en ? '📈 COMBAT & MACRO EFFICIENCY' : '📈 战损转化率与经济效率复盘'}</div>${card(a)}${b ? card(b) : ''}</div>`;
}

// PR #34 + V90 战后商业级多维度交互 SVG 曲线图（支持军力 / 采矿经济 / 击毁价值即时切换 + 转折点菱形标注）
export function buildTimelineChartHtml(world, myTeam, rivalTeam, en = isEn(), metric = 'army') {
  const samples = world?.timeline;
  if (!myTeam || !rivalTeam || !Array.isArray(samples) || samples.length < 2) return '';
  const series = buildTimelineSeries(world, myTeam.team, rivalTeam.team, metric);
  if (!series) return '';
  const { metric: key, points, maxT, maxVal, myPeak, rivalPeak, turningPoint } = series;
  const W = 760, H = 94, padL = 46, padR = 14, padT = 10, padB = 18;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const toX = t => +(padL + (t / maxT) * plotW).toFixed(1);
  const toY = v => +(padT + plotH - (v / maxVal) * plotH).toFixed(1);
  const poly = field => points.map(p => `${toX(p.t)},${toY(p[field])}`).join(' ');
  const area = field => `${toX(points[0].t)},${padT + plotH} ${poly(field)} ${toX(points[points.length - 1].t)},${padT + plotH}`;
  const fmtK = v => (v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v)}`);
  const fmtClk = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const midT = Math.round(maxT / 2);

  const kicker = key === 'mined'
    ? (en ? '⛏ ECONOMY & ORE HARVEST TIMELINE' : '⛏ 战局采矿经济演变曲线')
    : key === 'kills'
      ? (en ? '💥 CUMULATIVE KILL VALUE TIMELINE' : '💥 累计击毁价值演变曲线')
      : (en ? '📈 BATTLE POWER & KILL VALUE TIMELINE' : '📈 现役军力与击毁价值演变曲线');

  const tabsHtml = `<div class="dc-tabs" role="tablist" aria-label="${en ? 'Timeline metric' : '曲线维度'}">${
    [
      ['army', en ? 'ARMY' : '军力'],
      ['mined', en ? 'ECON' : '经济'],
      ['kills', en ? 'KILLS' : '击毁'],
    ].map(([id, label]) => `<button type="button" class="dc-tab${key === id ? ' active' : ''}" data-metric="${id}" role="tab" aria-selected="${key === id}">${label}</button>`).join('')
  }</div>`;

  const tpMarker = turningPoint
    ? (() => {
      const tx = toX(turningPoint.t), ty = toY(turningPoint.val);
      const col = turningPoint.favorMy ? myTeam.color : rivalTeam.color;
      const anchor = tx > W - 95 ? 'end' : tx < padL + 55 ? 'start' : 'middle';
      return `<g class="dc-tp">
        <line x1="${tx}" y1="${padT}" x2="${tx}" y2="${padT + plotH}" stroke="${col}" stroke-opacity="0.32" stroke-dasharray="2 2"/>
        <circle cx="${tx}" cy="${ty}" r="3.6" fill="#071220" stroke="${col}" stroke-width="2"/>
        <text x="${tx}" y="${Math.max(padT + 9, ty - 6)}" text-anchor="${anchor}" class="dc-tp-lbl" fill="${col}">◆ ${fmtClk(turningPoint.t)}</text>
      </g>`;
    })()
    : '';

  return `<div class="debrief-chart" data-metric="${key}">
    <div class="dc-chart-head">
      <span class="dc-kicker">${kicker}</span>
      ${tabsHtml}
      <div class="dc-legend">
        <span><i style="background:${myTeam.color}"></i>${en ? `T${myTeam.team}` : `${myTeam.team} 队`}</span>
        <span><i style="background:${rivalTeam.color}"></i>${en ? `T${rivalTeam.team}` : `${rivalTeam.team} 队`}</span>
        ${key === 'army' ? `<span class="dc-dash"><i></i>${en ? 'Dashed: Kills' : '虚线:击毁'}</span>` : ''}
        <span class="dc-peak">${en ? 'Peak' : '峰值'} ${fmtK(myPeak)} / ${fmtK(rivalPeak)}</span>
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
      <polygon points="${area('rivalVal')}" fill="${rivalTeam.color}" fill-opacity="0.11"/>
      <polygon points="${area('myVal')}" fill="${myTeam.color}" fill-opacity="0.15"/>
      ${key === 'army' ? `<polyline points="${poly('rivalKills')}" fill="none" stroke="${rivalTeam.color}" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.72"/>
      <polyline points="${poly('myKills')}" fill="none" stroke="${myTeam.color}" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.82"/>` : ''}
      <polyline points="${poly('rivalVal')}" fill="none" stroke="${rivalTeam.color}" stroke-width="2.2" stroke-linejoin="round"/>
      <polyline points="${poly('myVal')}" fill="none" stroke="${myTeam.color}" stroke-width="2.4" stroke-linejoin="round"/>
      ${tpMarker}
    </svg>
  </div>`;
}

// V90: 纯函数构造可分享战报海报数据载荷（1200×630 PNG 渲染 + Node 单元测试零中文泄漏校验）
export function buildPosterPayload(world, { en = isEn(), replayCode = '' } = {}) {
  const focusSide = world.humanSide || world.seats?.[0]?.side || world.localSide || 'player';
  const focusSeat = world.sides?.[focusSide] || world.seats?.[0];
  const ps = world.stats?.[focusSide] || { kills: 0, lost: 0, killsValue: 0, mined: 0, built: 0, spent: 0 };
  const won = !world.humanSide ? world.winner !== 'draw' : world.winner === world.teamOf(world.humanSide);
  const state = world.winner === 'draw' ? 'draw' : (!world.humanSide || won ? 'win' : 'lose');
  const rank = computeMatchRank(world, en);
  const d = dict(en ? 'en' : 'zh');
  const mapKey = world.mapType || world.mapKey || 'standard';
  const mapLabel = d.maps?.[mapKey] || mapKey || (en ? 'Skirmish' : '战区');
  const modeLabel = world.mode?.key ? locModeName(world.mode.key, world.mode.name, en) : locText(world.mode?.name || (en ? 'Skirmish' : '经典歼灭'), en);
  const reason = locText(world.winReason || (en ? 'Operation Complete' : '战役结算'), en);
  const title = state === 'draw'
    ? (en ? 'TACTICAL STALEMATE' : '战局平手 · 势均力敌')
    : state === 'win'
      ? (en ? 'OPERATION VICTORY' : '战役凯旋 · 制霸战区')
      : (en ? 'OPERATION DEFEAT' : '战线告急 · 战略撤退');

  const teamTotals = new Map();
  for (const seat of world.seats || []) {
    const st = world.stats?.[seat.side] || { kills: 0, killsValue: 0, mined: 0, built: 0 };
    const cur = teamTotals.get(seat.team) || { team: seat.team, color: PAINTS[seat.color]?.color || '#45b7ff', kills: 0, killsValue: 0, mined: 0, built: 0 };
    cur.kills += st.kills; cur.killsValue += st.killsValue; cur.mined += st.mined; cur.built += st.built;
    teamTotals.set(seat.team, cur);
  }
  const myTeam = teamTotals.get(focusSeat?.team) || [...teamTotals.values()][0] || { team: 'A', color: '#45b7ff' };
  const rivalTeam = [...teamTotals.values()].filter(t => t.team !== myTeam.team).sort((a, b) => b.killsValue - a.killsValue)[0] || { team: 'B', color: '#ff6054' };
  const kdText = ps.lost > 0 ? (ps.kills / ps.lost).toFixed(2) : `${ps.kills}.0`;
  const tradeEffPct = (ps.spent || 0) > 0 ? Math.round(((ps.killsValue || 0) * 100) / ps.spent) : 0;
  const mvpRaw = pickMatchMvp(world);
  const mvp = mvpRaw ? {
    name: mvpRaw.persona ? (en ? mvpRaw.persona.en : mvpRaw.persona.zh) : (en ? (mvpRaw.nameEn || mvpRaw.callsignEn || 'Veteran') : (mvpRaw.nameZh || mvpRaw.callsignZh || '战地老兵')),
    unit: mvpRaw.type ? locItemName(mvpRaw.type, UNITS[mvpRaw.type]?.name || mvpRaw.type, en) : (en ? 'Ace Unit' : '王牌单位'),
    kills: mvpRaw.kills || 0,
    kia: !!mvpRaw.kia,
  } : null;

  const mutIcons = (!world.dailyChallenge && world.mutators?.length) ? ` · ${formatMutatorIcons(world.mutators)}` : '';
  const mutLabels = (!world.dailyChallenge && world.mutators?.length) ? formatMutatorLabels(world.mutators, en) : '';
  return {
    en,
    state,
    title,
    subtitle: `${mapLabel} · ${modeLabel} · ${reason}${mutIcons}`,
    mutatorsLine: mutLabels,
    duration: clock(world.tickCount || 0),
    rank,
    tradeEffPct,
    kpis: [
      { label: en ? 'DURATION' : '作战时长', value: clock(world.tickCount || 0), sub: mapLabel },
      { label: en ? 'KILLS / LOSSES' : '击毁 / 战损', value: `${ps.kills} / ${ps.lost}`, sub: `K/D ${kdText}` },
      {
        label: en ? 'DESTROYED VALUE' : '总击毁价值',
        value: `$${(ps.killsValue || 0).toLocaleString()}`,
        sub: tradeEffPct > 0
          ? (en ? `Trade Eff ${tradeEffPct}%` : `战损转化 ${tradeEffPct}%`)
          : (en ? 'Combat Output' : '火力压制估值'),
      },
      { label: en ? 'ORE HARVESTED' : '累计采矿军费', value: `$${(ps.mined || 0).toLocaleString()}`, sub: en ? `${ps.built || 0} Built` : `建造 ${ps.built || 0} 项` },
    ],
    myTeam,
    rivalTeam,
    armySeries: buildTimelineSeries(world, myTeam.team, rivalTeam.team, 'army'),
    econSeries: buildTimelineSeries(world, myTeam.team, rivalTeam.team, 'mined'),
    mvp,
    insights: buildDebriefInsights(world, focusSide, world.seats.find(s => rivalTeam && s.team === rivalTeam.team)?.side || null, en),
    replayTag: replayCode ? `${replayCode.slice(0, 26)}…` : '',
    footer: en ? 'FUTURE WAR · RED ALERT · V300 GOLD — COMMANDER BATTLE REPORT' : '未来战争 · 红色警戒 V300 黄金版 — 指挥官战地荣誉战报',
  };
}

// V90: 一键渲染 1200×630 军工质感战报海报 Canvas
export function renderBattlePosterCanvas(world, opts = {}) {
  const payload = buildPosterPayload(world, opts);
  const canvas = opts.canvas || document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, payload };

  const accent = payload.state === 'win' ? '#ffd866' : payload.state === 'lose' ? '#ff6454' : '#66e0ff';
  const grad = ctx.createRadialGradient(260, 120, 40, 600, 320, 780);
  grad.addColorStop(0, '#10263f');
  grad.addColorStop(0.55, '#081525');
  grad.addColorStop(1, '#040a12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);

  // 战术坐标网格
  ctx.strokeStyle = 'rgba(110, 195, 245, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 40; x < 1200; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 630); ctx.stroke(); }
  for (let y = 40; y < 630; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1200, y); ctx.stroke(); }

  // 顶部状态亮条 & 外框角标
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 1200, 5);
  ctx.strokeStyle = 'rgba(110, 200, 248, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 22, 1152, 586);

  // 标题与副标题
  ctx.fillStyle = accent;
  ctx.font = '700 14px "Orbitron", "Rajdhani", system-ui, sans-serif';
  ctx.fillText(payload.en ? 'COMMANDER DEBRIEF DOSSIER' : '指挥官战地结算档案 · FUTURE WAR', 52, 62);
  ctx.fillStyle = '#f2f9ff';
  ctx.font = '800 40px "Orbitron", "PingFang SC", system-ui, sans-serif';
  ctx.fillText(payload.title, 52, 108);
  ctx.fillStyle = '#9ec4dc';
  ctx.font = '500 16px "PingFang SC", system-ui, sans-serif';
  ctx.fillText(payload.subtitle, 52, 138);

  // 右上角 S/A/B/C 战功勋章环
  const rx = 1086, ry = 94;
  ctx.save();
  ctx.beginPath(); ctx.arc(rx, ry, 52, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 22, 38, 0.92)'; ctx.fill();
  ctx.lineWidth = 3.5; ctx.strokeStyle = accent; ctx.stroke();
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.font = '800 44px "Orbitron", system-ui, sans-serif';
  ctx.fillText(payload.rank.grade, rx, ry + 10);
  ctx.fillStyle = '#d9eefc';
  ctx.font = '600 12px "PingFang SC", system-ui, sans-serif';
  ctx.fillText(payload.rank.label, rx, ry + 32);
  ctx.restore();

  // 4 张 KPI 卡片
  const cardW = 262, cardH = 88, gap = 18, startX = 52, kpiY = 166;
  payload.kpis.forEach((k, i) => {
    const cx = startX + i * (cardW + gap);
    ctx.fillStyle = 'rgba(10, 26, 44, 0.88)';
    ctx.fillRect(cx, kpiY, cardW, cardH);
    ctx.strokeStyle = 'rgba(98, 190, 238, 0.30)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx, kpiY, cardW, cardH);
    ctx.fillStyle = '#87b2cf';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText(k.label, cx + 14, kpiY + 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px "Orbitron", system-ui, sans-serif';
    ctx.fillText(k.value, cx + 14, kpiY + 58);
    ctx.fillStyle = '#73e8ff';
    ctx.font = '500 12px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(k.sub, cx + 14, kpiY + 78);
  });

  // 左侧主区：双队现役军力 + 经济演变曲线面板
  const chartX = 52, chartY = 276, chartW = payload.mvp ? 748 : 1096, chartH = 256;
  ctx.fillStyle = 'rgba(7, 18, 31, 0.90)';
  ctx.fillRect(chartX, chartY, chartW, chartH);
  ctx.strokeStyle = 'rgba(98, 190, 238, 0.32)';
  ctx.strokeRect(chartX, chartY, chartW, chartH);
  ctx.fillStyle = '#79e7ff';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(payload.en ? 'BATTLE POWER TIMELINE (SOLID: ARMY · DASHED: KILLS)' : '现役军力与击毁价值演变曲线（实线：军力 · 虚线：累计击毁）', chartX + 16, chartY + 26);

  const series = payload.armySeries;
  if (series && series.points.length >= 2) {
    const px = chartX + 58, py = chartY + 46, pw = chartW - 80, ph = chartH - 78;
    const toX = t => px + (t / series.maxT) * pw;
    const toY = v => py + ph - (v / series.maxVal) * ph;
    ctx.strokeStyle = 'rgba(120, 175, 215, 0.16)';
    for (let g = 0; g <= 2; g++) {
      const gy = py + (ph * g) / 2;
      ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px + pw, gy); ctx.stroke();
    }
    const drawCurve = (field, color, fillAlpha, dashed = false) => {
      if (fillAlpha > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(toX(series.points[0].t), py + ph);
        for (const pt of series.points) ctx.lineTo(toX(pt.t), toY(pt[field]));
        ctx.lineTo(toX(series.points[series.points.length - 1].t), py + ph);
        ctx.closePath();
        ctx.globalAlpha = fillAlpha;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.beginPath();
      if (dashed) ctx.setLineDash([6, 4]);
      series.points.forEach((pt, idx) => {
        const x = toX(pt.t), y = toY(pt[field]);
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 1.8 : 3;
      ctx.stroke();
      ctx.restore();
    };
    drawCurve('rivalVal', payload.rivalTeam.color, 0.12);
    drawCurve('myVal', payload.myTeam.color, 0.16);
    drawCurve('rivalKills', payload.rivalTeam.color, 0, true);
    drawCurve('myKills', payload.myTeam.color, 0, true);
    ctx.fillStyle = '#89b0cb';
    ctx.font = '12px monospace';
    ctx.fillText(`$${(series.maxVal / 1000).toFixed(1)}k`, chartX + 10, py + 6);
    ctx.fillText('$0', chartX + 26, py + ph);
    ctx.fillText('00:00', px, py + ph + 18);
    ctx.fillText(payload.duration, px + pw - 36, py + ph + 18);
  }

  // 右侧：本场英雄榜 MVP 卡片
  if (payload.mvp) {
    const mx = 818, my = 276, mw = 330, mh = 256;
    ctx.fillStyle = 'rgba(12, 27, 46, 0.90)';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = 'rgba(255, 212, 102, 0.42)';
    ctx.strokeRect(mx, my, mw, mh);
    ctx.fillStyle = '#ffd866';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(payload.en ? '★ BATTLE MVP · HONOR ROLL' : '★ 本场英雄榜 · 王牌功勋', mx + 18, my + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(payload.mvp.name, mx + 18, my + 78);
    ctx.fillStyle = '#79e7ff';
    ctx.font = '600 15px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(payload.mvp.unit, mx + 18, my + 108);
    ctx.fillStyle = payload.mvp.kia ? '#ff8577' : '#6ff7bc';
    ctx.font = '700 14px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(payload.mvp.kia ? (payload.en ? '✦ FALLEN HERO (KIA)' : '✦ 壮烈殉职 · 永垂不朽') : (payload.en ? '★ SURVIVED WITH HONOR' : '★ 荣耀凯旋'), mx + 18, my + 144);
    ctx.fillStyle = '#d4eaf8';
    ctx.font = '700 34px "Orbitron", system-ui, sans-serif';
    ctx.fillText(`${payload.mvp.kills}`, mx + 18, my + 206);
    ctx.fillStyle = '#89b0cb';
    ctx.font = '600 13px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(payload.en ? 'CONFIRMED KILLS' : '确认击毁战果', mx + 18, my + 230);
  }

  // V299 战略洞察徽章条 + 页脚签名 + 活跃变异规则 + 录像码标识
  if (Array.isArray(payload.insights) && payload.insights.length) {
    let ix = 52;
    const iy = 558;
    const toneCols = { gold: '#ffd85e', green: '#5ef5a8', cyan: '#62eeff', warn: '#ff9c54' };
    ctx.font = '700 12px "PingFang SC", system-ui, sans-serif';
    for (const ins of payload.insights.slice(0, 3)) {
      const txt = `${ins.icon} ${ins.title}`;
      const bw = Math.min(340, Math.ceil((ctx.measureText?.(txt)?.width || txt.length * 8) + 20));
      ctx.fillStyle = 'rgba(10, 26, 44, 0.88)';
      ctx.fillRect(ix, iy - 14, bw, 22);
      ctx.strokeStyle = toneCols[ins.tone] || '#62eeff';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(ix, iy - 14, bw, 22);
      ctx.fillStyle = toneCols[ins.tone] || '#e8f7ff';
      ctx.fillText(txt, ix + 10, iy + 1);
      ix += bw + 12;
      if (ix > 1060) break;
    }
  }
  ctx.fillStyle = '#7da5c0';
  ctx.font = '600 13px system-ui, sans-serif';
  const footLine = payload.mutatorsLine ? `${payload.footer}  ·  🧪 ${payload.mutatorsLine}` : payload.footer;
  ctx.fillText(footLine, 52, 593);
  if (payload.replayTag) {
    ctx.fillStyle = '#6fe8ff';
    ctx.textAlign = 'right';
    ctx.font = '600 12px monospace';
    ctx.fillText(`REPLAY ${payload.replayTag}`, 1148, 593);
    ctx.textAlign = 'left';
  }
  return { canvas, payload };
}

export function exportBattlePosterPng(world, opts = {}) {
  const { canvas, payload } = renderBattlePosterCanvas(world, opts);
  const dataUrl = typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : '';
  const safeMap = (world.mapType || world.mapKey || 'match').replace(/[^a-z0-9_-]/gi, '');
  const filename = `future-war-${safeMap}-${payload.rank.grade}.png`;
  let shared = false;
  if (dataUrl) {
    shared = shareImageNative(filename, dataUrl, payload.title || filename);
    if (!shared && typeof document !== 'undefined' && document.createElement) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body?.appendChild?.(a);
      a.click();
      a.remove();
    }
  }
  return { dataUrl, filename, payload, shared };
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
    const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
    if (microScore >= 6) {
      coachTip = en
        ? 'Masterful combined-arms micro! Your flank crits, armor shatters, and tactical saves dismantled enemy lines.'
        : '顶级多兵种微操！侧背暴击、破甲爆裂与伤撤保兵完美撕碎了敌方防线。';
    } else if (rank.grade === 'S') {
      coachTip = isMob
        ? (en ? 'Legendary S-Rank command! Pair 0.25× Tactical Slow-Mo & flank crits into Brutal Skirmish or Endless Survival next.'
              : '传奇 S 级指挥表现！下局不妨配合 0.25× 战术减速与绕后暴击，挑战残酷遭遇战或无尽生存！')
        : (en ? 'Legendary S-Rank command! Take [`] 0.25× Tactical Slow-Mo + Flank Crits (1.45×) into Brutal Skirmish or Endless Survival next.'
              : '传奇 S 级指挥表现！下局不妨带入 [`] 0.25× 战术子弹时间与绕后暴击，挑战残酷遭遇战或无尽生存！');
    } else {
      coachTip = isMob
        ? (en ? 'Solid victory! Try 0.25× Tactical Slow-Mo + Flank Crits (1.45×) next match to push for an S-Rank!'
              : '漂亮的胜利！下局试试菜单中的 0.25× 战术减速配合绕后 1.45× 暴击冲刺 S 级传奇评价！')
        : (en ? 'Solid victory! Try [`] 0.25× Tactical Slow-Mo + Flank Crits (1.45×) next match to push for an S-Rank!'
              : '漂亮的胜利！下局试试按 [`] 开启 0.25× 战术子弹时间配合绕后 1.45× 暴击冲刺 S 级传奇评价！');
    }
  } else if (enemyAir) {
    const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
    coachTip = isMob
      ? (en ? 'Coach Tip: Enemy air power pressured your line — build AA Hunters ($700) or SAM sites early to shut down gunships and Kirovs.'
            : '复盘建议：敌方空军造成重创——尽早补防空猎手或防空导弹阵地拦截武装直升机与基洛夫飞艇。')
      : (en ? 'Coach Tip: Enemy air power pressured your line — deploy AA Hunters ($700) or SAM sites early when the topbar Advisor flashes.'
            : '复盘建议：敌方空军造成重创——留意顶栏克制顾问提示，尽早补防空猎手或防空导弹阵地拦截。');
  } else if ((st.mined || 0) < 3500) {
    coachTip = en
      ? 'Coach Tip: Economy fell behind — maintain 2 Harvesters and send an Engineer to capture neutral Oil Derricks early.'
      : '复盘建议：前中期采矿节奏偏慢——保持 2 辆矿车运转，并尽早派工程师占领中立油井建立资金优势。';
  } else {
    const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
    coachTip = isMob
      ? (en ? 'Coach Tip: Use 0.25× Slow-Mo with bottom Heal & Scatter buttons to save veterans and dodge Boss AoE telegraphs.'
            : '复盘建议：团战关键时刻开启 0.25× 战术减速，配合底部「撤修」保老兵与「散兵」躲避 Boss 红圈！')
      : (en ? 'Coach Tip: Use [`] 0.25× Slow-Mo to issue [Alt+R] Retreat Repair on wounded veterans and [X] Smart Scatter out of Boss red telegraphs.'
            : '复盘建议：团战关键时刻按 [`] 切入 0.25× 战术子弹时间，配合 [Alt+R] 倒车撤修保老兵与 [X] 散兵躲避 Boss 红圈！');
  }
  return { badges, coachTip, won };
}

// V275 战后战略复盘洞察与可执行指挥官建议（纯函数，全中英双语零中文泄漏）
export function buildDebriefInsights(world, focusSide = world?.humanSide || world?.localSide, rivalSide = null, en = false) {
  if (!world || !focusSide) return [];
  const st = world.stats?.[focusSide] || {};
  const rivalSt = rivalSide ? (world.stats?.[rivalSide] || null) : null;
  const won = !world.humanSide ? world.winner !== 'draw' : world.winner === world.teamOf(world.humanSide);
  const kVal = Math.max(0, st.killsValue || 0);
  const spent = Math.max(0, st.spent || 0);
  const mined = Math.max(0, st.mined || 0);
  const tradePct = spent > 0 ? Math.round((kVal * 100) / spent) : (kVal > 0 ? 150 : 0);

  let harvs = 0, aces = 0, forged = 0, landmarks = 0;
  for (const e of world.entities?.values?.() || []) {
    if (e.dead || !world.allied?.(focusSide, e.side)) continue;
    if (e.kind === 'unit') {
      if (e.type === 'harvester') harvs++;
      if ((e.level || 0) >= 2) aces++;
      if ((e.scrapLevel || 0) >= 1) forged++;
    } else if (e.kind === 'building' && (e.type === 'derrick' || e.type === 'uplink' || e.type === 'hospital')) {
      landmarks++;
    }
  }

  const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
  const insights = [];

  // 1. 战损转化效率洞察
  if (spent >= 500 && tradePct >= 135) {
    insights.push({
      id: 'trade_master',
      icon: '🏆',
      tone: 'gold',
      title: en ? `Elite Trade ROI (${tradePct}%)` : `顶级战损转化（${tradePct}%）`,
      detail: en
        ? `Destroyed $${kVal.toLocaleString()} vs $${spent.toLocaleString()} spent — superior focus-fire & preservation.`
        : `以 $${spent.toLocaleString()} 军费打出 $${kVal.toLocaleString()} 击毁价值，集火与保兵拉满。`,
    });
  } else if (spent >= 1000 && tradePct < 90) {
    insights.push({
      id: 'trade_deficit',
      icon: '📉',
      tone: 'warn',
      title: en ? `Trade Deficit (${tradePct}%)` : `战损偏高（${tradePct}%）`,
      detail: isMob
        ? (en ? 'Tap bottom Heal to pull wounded armor back to Repair Depots before losses snowball.'
              : '善用底部「撤修」将残血重甲及时拉回修理厂，避免高价单位白白损耗滚雪球。')
        : (en ? 'Use [Alt+J] Wounded Triage & [Alt+R] Reverse-Retreat Repair to save costly armor before losses snowball.'
              : '善用 [Alt+J] 全局伤兵筛选与 [Alt+R] 倒车撤修，避免高价重甲白白损耗滚雪球。'),
    });
  }

  // 2. 经济采矿与地标洞察
  const rivalMined = rivalSt ? Math.max(0, rivalSt.mined || 0) : 0;
  if (rivalSt && mined >= Math.max(2000, Math.round(rivalMined * 1.25))) {
    const leadPct = Math.round(((mined - rivalMined) / Math.max(1, rivalMined)) * 100);
    insights.push({
      id: 'eco_lead',
      icon: '⛏',
      tone: 'green',
      title: en ? `Economic Dominance (+${leadPct}%)` : `经济全面领跑（+${leadPct}%）`,
      detail: en
        ? `Mined $${mined.toLocaleString()} vs rival $${rivalMined.toLocaleString()}${landmarks ? ` · ${landmarks} landmark(s) held` : ''}.`
        : `累计采矿 $${mined.toLocaleString()} 领先对手 $${rivalMined.toLocaleString()}${landmarks ? ` · 掌控 ${landmarks} 处战略地标` : ''}。`,
    });
  } else if (harvs === 0 || (rivalSt && rivalMined >= 1500 && mined < rivalMined * 0.8)) {
    insights.push({
      id: 'eco_lag',
      icon: '⛏',
      tone: 'warn',
      title: en ? 'Economy Under Pressure' : '矿产经济承压',
      detail: isMob
        ? (en ? 'Tap the top-right Harvester SOS alert to escort miners, and tap Eng on the right rail to capture neutral Oil Derricks.'
              : '矿车遇袭立刻轻点右上「矿车遇袭」急援，并用右侧「工兵」按钮派工程师抢占中立油井建立被动收入。')
        : (en ? 'Respond to Harvester SOS with [Shift+Alt+I] & dispatch [Alt+V] Engineers to capture neutral Oil Derricks.'
              : '矿车遇袭立刻按 [Shift+Alt+I] 急援，并派 [Alt+V] 工程师抢占中立油井建立被动收入。'),
    });
  }

  // 3. 精锐王牌 / 废墟强化 / 战略地标掌控洞察
  if (aces > 0 || forged > 0) {
    insights.push({
      id: 'veteran_core',
      icon: '★',
      tone: 'cyan',
      title: en ? 'Veteran Core Preserved' : '精锐王牌班底留存',
      detail: en
        ? `${aces} Lv2+ Ace(s) & ${forged} Scrap-Forged hull(s) survived — salvage wrecks to scale mid-game armor.`
        : `保留 ${aces} 支 Lv2+ 王牌与 ${forged} 辆废墟强化载具，持续拾取战损残骸滚起装备雪球。`,
    });
  } else if (landmarks >= 2) {
    insights.push({
      id: 'map_control',
      icon: '🚩',
      tone: 'gold',
      title: en ? `Map Control (${landmarks} Landmarks)` : `战区地标制霸（${landmarks} 处）`,
      detail: en
        ? 'Neutral Oil Derricks, Radar Uplinks & Hospitals amplified your economy, intel & frontline sustain.'
        : '中立油井、雷达中继与野战医院协同放大了你的资金、视野与前线续航优势。',
    });
  }

  // 4. 补足至 2–3 条可执行指挥官洞察
  if (insights.length < 3) {
    if (!won) {
      insights.push({
        id: 'counter_macro',
        icon: '🎯',
        tone: 'warn',
        title: en ? 'Siege & Air Tempo Drill' : '空炮协同破局演练',
        detail: isMob
          ? (en ? 'Pair Gunship flank raids with Siege Artillery (tap Deploy) to dismantle fortified enemy defenses cleanly.'
                : '结合空军绕后突袭与远程火炮点底部「架设」，从射程外无伤瓦解敌军重防。')
          : (en ? 'Combine [Shift+Alt+E] Idle Air sorties with [Shift+Alt+S] Siege Artillery + [D] to crack fortified lines.'
                : '结合 [Shift+Alt+E] 空闲空军突袭与 [Shift+Alt+S] 远程火炮 + [D] 架设，无伤瓦解敌军重防。'),
      });
    } else {
      insights.push({
        id: 'pro_tempo',
        icon: '⚡',
        tone: 'cyan',
        title: en ? 'Next-Match Command Edge' : '进阶多线指挥提速',
        detail: isMob
          ? (en ? 'Combine thumb groups 1/2/3, Siege Deploy & 0.25× Tactical Slow-Mo to push even higher S-Rank scores.'
                : '串联左侧 1/2/3 拇指编队、火炮架设与 0.25× 战术缓速，冲击更高 S 级战功。')
          : (en ? 'Chain [Shift+Alt+S] Artillery + [D], [Shift+Alt+E] Idle Air & [`] 0.25× Slow-Mo to push higher S-Ranks.'
                : '串联 [Shift+Alt+S] 火炮架设、[Shift+Alt+E] 空闲空军与 [`] 0.25× 战术缓速，冲击更高 S 级战功。'),
      });
    }
  }
  return insights.slice(0, 3);
}

export function buildDebriefInsightsHtml(world, focusSide, rivalSide, en = isEn()) {
  const list = buildDebriefInsights(world, focusSide, rivalSide, en);
  if (!list.length) return '';
  return `<div class="dt-insights">${list.map(item => `<div class="dt-insight tone-${item.tone}"><div class="dti-head"><span>${item.icon}</span><strong>${escapeHtml(item.title)}</strong></div><p>${escapeHtml(item.detail)}</p></div>`).join('')}</div>`;
}

export function resultTable(world, metric = 'army', { analyticsOpen = false } = {}) {
  const focusSide = world.humanSide || world.seats[0]?.side || 'player';
  const focusSeat = world.sides[focusSide] || world.seats[0];
  const ps = world.stats[focusSide] || { kills: 0, lost: 0, killsValue: 0, mined: 0, built: 0 };
  const kdText = ps.lost > 0 ? (ps.kills / ps.lost).toFixed(2) : `${ps.kills}.0`;
  const tradeEffPct = (ps.spent || 0) > 0 ? Math.round(((ps.killsValue || 0) * 100) / ps.spent) : 0;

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
  const chartHtml = buildTimelineChartHtml(world, myTeam, rivalTeam, en, metric);
  const rivalSeat = world.seats.find(s => rivalTeam && s.team === rivalTeam.team) || null;
  const buildOrderHtml = buildOrderCompareHtml(world, focusSide, rivalSeat?.side || null, en);
  const effHtml = buildEfficiencyCompareHtml(world, focusSide, rivalSeat?.side || null, en);
  const tac = buildTacticalDebrief(world, focusSide, en);
  const insightsHtml = buildDebriefInsightsHtml(world, focusSide, rivalSeat?.side || null, en);
  const tacticsHtml = `<div class="debrief-tactics">
    <div class="dt-head">
      <span class="dt-kicker">${en ? '🎯 TACTICAL MASTERY & DEBRIEF COACH' : '🎯 本场战术微操高光 · 复盘教练'}</span>
      ${tac.badges.length ? `<div class="dt-badges">${tac.badges.map(b => `<span class="dt-badge tone-${b.tone}">${b.icon} ${escapeHtml(b.label)} <b>${escapeHtml(b.value)}</b></span>`).join('')}</div>` : ''}
    </div>
    <p class="dt-tip">${escapeHtml(tac.coachTip)}</p>
    ${insightsHtml}
  </div>`;
  let epilogueHtml = '';
  if (world.campaignState && world.campaignProfile && world.winner === world.teamOf(world.humanSide || world.localSide)) {
    const isFinalAct = world.campaignState.missionId === 'arctic_citadel';
    const ep = isFinalAct
      ? buildEndingEpilogue(world.campaignProfile, en)
      : buildActDebrief(world.campaignProfile, world.campaignState.missionId, en);
    const dos = summarizeCampaignDossier(world.campaignProfile, en);
    const vets = (world.campaignProfile.veterans || []).slice(0, 4);
    epilogueHtml = `<div class="debrief-epilogue doc-${world.campaignProfile.doctrine || 'balanced'}${isFinalAct ? ' is-finale' : ' is-interim'}">
      <span class="de-badge">${escapeHtml(ep.badge)}</span>
      <h4>${escapeHtml(ep.title)}</h4>
      <p>${escapeHtml(ep.text)}</p>
      ${vets.length ? `<div class="de-vets">${vets.map(v => `<span class="de-vet">★ ${escapeHtml(en ? v.callsignEn : v.callsignZh)} · ${escapeHtml(locItemName(v.type, UNITS[v.type]?.name || v.type))} (${v.kills || 0}K)</span>`).join('')}</div>` : ''}
      ${dos.memorial.length ? `<div class="de-memorial"><span>🕯 ${en ? 'CAMPAIGN MEMORIAL' : '跨幕英灵碑'}</span>${dos.memorial.map(m => `<em>${escapeHtml(m.callsign)} · ${m.kills}K (${escapeHtml(m.missionName)})</em>`).join('')}</div>` : ''}
    </div>`;
  }
  const isMobDebrief = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
  const analyticsSummary = en
    ? `📊 Detailed Match Graphs, Build Order & Full Seat Telemetry (${isMobDebrief ? 'Tap' : 'Click'} to Expand)`
    : '📊 展开详细战局曲线、建造节奏对比与全席位数据报表';
  const analyticsHtml = `<details class="debrief-analytics"${analyticsOpen ? ' open' : ''}><summary>${analyticsSummary}</summary><div class="debrief-analytics-body">${chartHtml}${buildOrderHtml}${effHtml}${bars}<table><caption>${reason} · ${clock(world.tickCount)}</caption><thead><tr><th>${en ? 'Seat' : '席位'}</th><th>${en ? 'Team' : '队伍'}</th>${world.rift ? `<th>${en ? 'Pts' : '队分'}</th>` : ''}
    <th>${en ? 'K / L' : '击毁 / 损失'}</th><th>${en ? 'Value' : '击毁价值'}</th><th>${en ? 'Mined' : '采矿'}</th><th>${en ? 'Built' : '建造'}</th><th>${en ? 'SW' : '超武'}</th><th>${en ? 'Spent' : '军费'}</th><th>${en ? 'Bank' : '余额'}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
  return `${kpis}${tacticsHtml}${epilogueHtml}${chronicleHtml}${analyticsHtml}`;
}
