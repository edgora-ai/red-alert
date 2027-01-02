// Red Alert L4 Special Mode HUD Controllers (Rift, Survival, Debrief Overlay)
// Modular subsystem operating on the HudHost contract.

import { BUILDINGS, RIFT, RIFT_MODULES, TICK_RATE } from '../config.js';
import { SIDE_COLORS } from '../data/sidePalette.js';
import { anchorBlocked, pilotNeedsRally, hasRiftModule } from '../sim/rift.js';
import { scoreTeams, resultTable, computeMatchRank, debriefCrestSvg } from './scoreboard.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../sim/campaign.js';
import { dict, isEn, locItemName, locModule, locSurvivalPerk, locText } from '../i18n/i18n.js';
import { SURVIVAL_PERK_MAP, SURVIVAL_SETS, computeSurvivalSets, summarizeSurvivalWave } from '../sim/survival.js';
import { loadCareer, upgradeTalent, computeNearMissGoals } from '../meta/progression.js';
import { evaluateDailyParMedal } from '../sim/daily.js';
import { formatSurvivalWaveIntel } from "./hudSelectors.js";

export function updateRift(ui) {
  const w = ui.world, r = w.rift, a = ui.actions;
  const en = isEn();
  const set = (name, label) => {
    if (ui.el[name] && ui.el[name].textContent !== label) ui.el[name].textContent = label;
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
    const team = ui.el[id].parentElement;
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
  ui.el.shiftTime.classList.toggle('soon', seconds(r.until) <= 7);
  if (w.observing) return;
  const me = w.localSide;
  const { unit: u, respawnAt } = r.pilots[me];
  const blocked = !u || u.stun > 0 || ui.game.paused || !!w.winner;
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
  a.placeNearBase.disabled = ui.game.paused;
  if (item) {
    set('readyBuilding', w.tickCount < ui.input.placeFailedUntil
      ? (en ? 'No Space · Place' : '无空位 · 请选址')
      : locItemName(item, BUILDINGS[item].name));
  }

  const aim = ui.game.blinkTarget, anchor = u?.anchor, field = u?.field;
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
    const novaAim = ui.game.novaTarget;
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
  a.rally.disabled = !size || ui.game.paused || !!w.winner;
  set('rallyState', `${pilotNeedsRally(r, me) ? (en ? 'To Rift' : '回圈') : (en ? 'All' : '全军')} ×${size}`);

  // M5 星核战术模组三选一浮层（不中断战斗，支持全中英双语切换）
  if (ui.el.modulePicker) {
    const pending = !w.winner ? r.pendingModule?.[me] : null;
    ui.el.modulePicker.hidden = !pending;
    const offerKey = pending ? `${en ? 'e' : 'z'}:${pending.tier}:${pending.choices.join(',')}` : '';
    if (offerKey !== ui.lastModuleOfferKey) {
      ui.lastModuleOfferKey = offerKey;
      ui.el.modulePicker.innerHTML = '';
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
            ui.game.userPlay = true;
            ui.world.issueCommand(ui.world.localSide, { type: 'pickModule', id });
            ui.updateRift();
          };
          cards.appendChild(card);
        });
        ui.el.modulePicker.appendChild(head);
        ui.el.modulePicker.appendChild(cards);
      }
    }
    // 星核模组三选一弹出时同样自动暂避左下角新手卡
    const obCard = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
    if (obCard && ui.game?.onboarding?.active && pending) obCard.hidden = true;
  }
  if (ui.el.moduleBadges) {
    const owned = r.modules?.[me] ?? [];
    const showBadges = owned.length > 0 && !r.pendingModule?.[me] && !w.winner;
    ui.el.moduleBadges.hidden = !showBadges;
    const key = `${en ? 'e' : 'z'}:${owned.join(',')}`;
    if (key !== ui.lastModuleBadgesKey) {
      ui.lastModuleBadgesKey = key;
      ui.el.moduleBadges.innerHTML = owned
        .map(id => `<span class="mod-pill">✦ ${locModule(id, RIFT_MODULES.pool[id] || { id, name: id }).name}</span>`).join('');
    }
  }
}

// V72: 战报结算覆盖层独立渲染（支持结算弹窗打开期间即时切换中英文且不重复记入生涯/军功）
export function renderDebriefOverlay(ui, w, outcomeMeta = null) {
  const me = w.localSide;
  const en = isEn();
  const won = w.winner === w.teamOf(me);
  const state = w.winner === 'draw' ? 'draw' : (!w.humanSide || won ? 'win' : 'lose');
  const outcome = !w.humanSide ? (en ? 'WINS' : '获胜') : won ? (en ? 'VICTORY' : '胜利') : (en ? 'DEFEAT' : '战败');
  ui.el.overlay.dataset.outcome = state;
  if (ui.el.overlayCrest) {
    const gilded = !w.observing && !w.replaying && (loadCareer().meritUnlocks || []).includes('sink_ace_skin');
    ui.el.overlayCrest.innerHTML = debriefCrestSvg(state) + (gilded ? '<span class="crest-gilded-pip" aria-hidden="true">✦</span>' : '');
    ui.el.overlayCrest.className = `crest-${state}${gilded ? ' crest-gilded' : ''}`;
  }
  if (ui.el.overlaySub) {
    ui.el.overlaySub.textContent = w.dailyChallenge
      ? (en
        ? `📅 DAILY CHALLENGE · ${w.dailyChallenge.dateKey} · SCORE ×${w.dailyChallenge.scoreMul}`
        : `📅 每日战区挑战 · ${w.dailyChallenge.dateKey} · 积分倍率 ×${w.dailyChallenge.scoreMul}`)
      : w.campaignState
        ? `${locText(w.campaignState.act)} · ${locText(w.campaignState.name)} · ${locText(w.winReason || (en ? 'Operation Complete' : '行动结束'))}`
        : `${locText(w.mode?.name || (en ? 'Skirmish' : '战区对抗'))} · ${locText(w.winReason || (en ? 'Debrief' : '作战结算'))}`;
  }
  ui.el.overlayText.textContent = w.winner === 'draw' ? (en ? 'DRAW' : '战局平手')
    : w.mode?.survival ? (en ? `SURVIVED ${w.survivalState?.wavesCleared || 0} WAVES` : `无尽生存 · 守过 ${w.survivalState?.wavesCleared || 0} 波`)
    : w.campaignState && won ? (en ? `${locText(w.campaignState.act)} VICTORY` : `${w.campaignState.act} 凯旋`)
    : w.humanSide && !won ? (en ? `DEFEAT · TEAM ${w.sides[w.winner].team} WINS` : `战败 · ${w.sides[w.winner].team} 队获胜`)
    : (en ? `TEAM ${w.sides[w.winner].team} ${outcome}` : `${w.sides[w.winner].team} 队${outcome}`);
  ui.el.overlayText.className = state === 'draw' ? '' : state;
  if (ui.el.overlayRank) {
    const rank = computeMatchRank(w);
    ui.el.overlayRank.className = `rank-${rank.tone}`;
    ui.el.overlayRank.innerHTML = `<b>${rank.grade}</b><small>${rank.label}</small>`;
    const { newlyUnlocked = [], meritEarned = 0, dailyParAwarded = null, dailyStreakBonus = 0 } = outcomeMeta || {};
    const renderMeritAndQuickTalents = () => {
      if (!ui.el.overlayMerit) return;
      const careerNow = loadCareer();
      const { teasers, affordable } = (!w.observing && !w.replaying)
        ? computeNearMissGoals(w, careerNow, en)
        : { teasers: [], affordable: [] };
      const showMerit = meritEarned > 0 || teasers.length > 0 || affordable.length > 0;
      ui.el.overlayMerit.hidden = !showMerit;
      if (!showMerit) return;
      const bonusParts = [];
      if (dailyParAwarded) bonusParts.push(`${dailyParAwarded.icon} ${en ? dailyParAwarded.nameEn : dailyParAwarded.nameZh} (+${dailyParAwarded.merit}⚡)`);
      if (dailyStreakBonus > 0) bonusParts.push(en ? `🔥 Streak +${dailyStreakBonus}⚡` : `🔥 连续打卡 +${dailyStreakBonus}⚡`);
      const dailyParInfo = w.dailyChallenge && w.survivalState
        ? evaluateDailyParMedal(w.survivalState.score || 0, w.dailyChallenge.scoreMul || 1)
        : null;
      const parBadge = dailyParInfo?.achieved
        ? `<span class="om-par">${dailyParInfo.achieved.icon} ${en ? dailyParInfo.achieved.nameEn : dailyParInfo.achieved.nameZh}</span>`
        : '';
      const headHtml = `<div class="om-top"><strong>⚡ ${en ? (meritEarned > 0 ? `+${meritEarned} WAR MERIT` : 'WAR MERIT') + ` (Bank ${careerNow.merit || 0})` : (meritEarned > 0 ? `战局嘉奖 +${meritEarned} 军功点` : '战局军功') + `（余额 ${careerNow.merit || 0}）`}</strong>${parBadge}${bonusParts.length ? `<small class="om-bonus">${bonusParts.join(' · ')}</small>` : ''}</div>`;
      const teaserHtml = teasers.length
        ? `<div class="debrief-teasers">${teasers.map(t => `<span class="dt-teaser tone-${t.tone}">${t.icon} ${t.text}</span>`).join('')}</div>`
        : '';
      const quickHtml = affordable.length
        ? `<div class="debrief-quick-talents"><span class="dqt-lbl">${en ? '⚡ INSTANT UPGRADE' : '⚡ 页内直点天赋'}</span>${affordable.map(t => `<button type="button" class="dqt-btn" data-quick-talent="${t.id}">${t.icon} ${t.name} Lv${t.lv} <b>⚡${t.cost}</b></button>`).join('')}</div>`
        : '';
      ui.el.overlayMerit.innerHTML = `${headHtml}${teaserHtml}${quickHtml}`;
      for (const btn of (ui.el.overlayMerit.querySelectorAll?.('.dqt-btn[data-quick-talent]') || [])) {
        btn.onclick = () => {
          const res = upgradeTalent(btn.dataset.quickTalent);
          if (res.ok) {
            ui.sound?.play?.({ type: 'techDone', silentVoice: true });
            ui.game.onCareerUpdated?.();
            renderMeritAndQuickTalents();
          }
        };
      }
    };
    renderMeritAndQuickTalents();
    if (ui.el.overlayMedals) {
      ui.el.overlayMedals.hidden = newlyUnlocked.length === 0;
      if (newlyUnlocked.length) {
        const md = dict().medals;
        ui.el.overlayMedals.innerHTML = `<span class="om-label">${en ? '✦ NEW MEDAL' : '✦ 解锁新勋章'}</span>`
          + newlyUnlocked.map(m => `<span class="om-pill" title="${md[m.id]?.[1] || m.desc}">${m.icon} ${md[m.id]?.[0] || m.name}${m.reward ? ` <b>+${m.reward}⚡</b>` : ''}</span>`).join('');
      }
    }
  }
  if (ui.el.nextMissionBtn) {
    const curIdx = w.campaignState ? CAMPAIGN_ORDER.indexOf(w.campaignState.missionId) : -1;
    const nextId = won && curIdx >= 0 ? CAMPAIGN_ORDER[curIdx + 1] : null;
    ui.el.nextMissionBtn.hidden = !nextId;
    if (nextId) {
      const nm = CAMPAIGN_MISSIONS[nextId];
      ui.el.nextMissionBtn.textContent = en
        ? `NEXT ACT · ${locText(nm.act)} ${locText(nm.name)} →`
        : `进入下一幕 · ${nm.act}《${nm.name}》 →`;
    }
  }
  if (ui.el.rewindTurnBtn) {
    const rw = (!w.observing && !w.replaying && !ui.game.isLan) ? ui.game.getRewindTurningPointInfo?.() : null;
    ui.el.rewindTurnBtn.hidden = !rw;
    if (rw) {
      ui.el.rewindTurnBtn.textContent = en
        ? `⚡ REWIND & RETRY (${rw.clock})`
        : `⚡ 回到转折点重战 (${rw.clock})`;
      ui.el.rewindTurnBtn.title = en
        ? 'Jump 10s before the turning point and take command live [R]'
        : '一键回溯至战局转折点前 10 秒并立即接管实战 [R]';
    }
  }
  ui.el.statsGrid.innerHTML = resultTable(w, ui.debriefMetric || 'army');
}

export function updateSurvival(ui) {
  const hud = ui.el.survivalHUD;
  if (!hud) return;
  const w = ui.world;
  const st = w.survivalState;
  hud.hidden = !w.mode?.survival || !st || !!w.winner;
  if (hud.hidden) return;
  const en = isEn();
  hud.classList.toggle('boss', !!st.isBoss && st.phase === 'active');
  const showWave = st.phase === 'prep' ? st.wave + 1 : st.wave;
  if (ui.el.survWave) {
    const dailyTag = w.dailyChallenge ? '📅 ' : '';
    ui.el.survWave.textContent = st.isBoss && st.phase === 'active'
      ? (en ? `${dailyTag}WAVE ${showWave} · BOSS` : `${dailyTag}第 ${showWave} 波 · BOSS`)
      : (en ? `${dailyTag}WAVE ${showWave}` : `${dailyTag}第 ${showWave} 波`);
  }
  if (ui.el.survStatus) {
    if (st.phase === 'prep') {
      const secs = Math.max(0, Math.ceil((st.nextWaveTick - w.tickCount) / TICK_RATE));
      ui.el.survStatus.textContent = en ? `Next wave in ${secs}s` : `距来袭 ${secs}s`;
    } else {
      ui.el.survStatus.textContent = en ? `Hostiles ${st.remaining}/${st.total}` : `残敌 ${st.remaining}/${st.total}`;
    }
  }
  if (ui.el.survScore) {
    ui.el.survScore.textContent = `${(st.score || 0).toLocaleString()} PTS`;
  }
  if (ui.el.nextWaveBtn) {
    ui.el.nextWaveBtn.hidden = st.phase !== 'prep' || !!w.replaying || !!w.observing;
  }
  const extractBtn = typeof document !== 'undefined' ? document.getElementById('extractWinBtn') : null;
  if (extractBtn) {
    const showExt = !!st.canExtract && !w.replaying && !w.observing;
    extractBtn.hidden = !showExt;
    if (showExt) {
      extractBtn.textContent = en ? `🏆 Extract Win (W${st.wavesCleared})` : `🏆 凯旋撤离 (${st.wavesCleared}波)`;
      extractBtn.title = en
        ? 'Bank a full Survival Victory right now, or keep pushing Endless Overdrive!'
        : '立即以胜利结算本局战功，或继续留在无尽超频冲分！';
    }
  }
  if (ui.el.survIntel) {
    const showIntel = st.phase === 'prep';
    ui.el.survIntel.hidden = !showIntel;
    if (showIntel) {
      const intel = st.nextWaveIntel || summarizeSurvivalWave(st.wave + 1);
      const key = `${en ? 'e' : 'z'}:${intel.waveNo}:${intel.total}`;
      if (key !== ui._lastSurvIntelKey) {
        ui._lastSurvIntelKey = key;
        const fmt = formatSurvivalWaveIntel(intel, en);
        if (fmt) {
          ui.el.survIntel.title = fmt.tooltip;
          ui.el.survIntel.innerHTML = fmt.chips
            .map(c => `<span class="surv-intel-chip ${c.cls}">${c.text}</span>`)
            .join('');
        }
      }
    }
  }
  if (ui.el.survPerks) {
    const perks = st.perks || [];
    const sets = (st.sets || computeSurvivalSets(perks)).filter(s => s.count >= 2);
    ui.el.survPerks.hidden = perks.length === 0;
    const key = `${en ? 'e' : 'z'}:${perks.join(',')}:${sets.map(s => `${s.id}${s.tier}`).join(',')}`;
    if (key !== ui.lastSurvPerksKey) {
      ui.lastSurvPerksKey = key;
      const counts = {};
      for (const id of perks) counts[id] = (counts[id] || 0) + 1;
      const setHtml = sets.map(s => {
        const def = SURVIVAL_SETS[s.id];
        const desc = s.tier >= 2 ? (en ? def.t4En : def.t4Zh) : (en ? def.t2En : def.t2Zh);
        return `<span class="surv-set-pill tier-${s.tier}" title="${desc}">${def.icon} ${en ? def.nameEn : def.nameZh} ${s.count}/4${s.tier >= 2 ? ' MAX' : ''}</span>`;
      }).join('');
      const perkHtml = Object.entries(counts).map(([id, n]) => {
        const base = SURVIVAL_PERK_MAP[id];
        const loc = locSurvivalPerk(base || { id, tag: id, name: id });
        return `<span class="surv-perk-pill${base?.core ? ' is-core' : ''}">${base?.core ? '★' : '✦'} ${loc.name}${n > 1 ? ` ×${n}` : ''}</span>`;
      }).join('');
      ui.el.survPerks.innerHTML = setHtml + perkHtml;
    }
  }
}

