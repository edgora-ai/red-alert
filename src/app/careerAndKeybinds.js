// L4 App Shell — Career Dossier, Talents, Daily Challenge, Profile Backup & Custom Keybinds

import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../sim/campaign.js';
import { summarizeCampaignDossier } from '../sim/campaignCarry.js';
import { getDailyChallenge, evaluateDailyParMedal } from '../sim/daily.js';
import {
  TALENT_BRANCHES, COMMANDER_TALENTS, COMMANDER_KEYSTONES, MERIT_UNLOCKS,
  talentUpgradeCost, totalSpentMerit,
} from '../sim/talents.js';
import {
  loadCareer, CAREER_MEDALS, upgradeTalent, resetTalents,
  unlockOrEquipKeystone, purchaseMeritUnlock, setFairMode,
  loadCampaignProfile, resetCampaignProfile,
  exportCommanderProfile, importCommanderProfile,
} from '../meta/progression.js';
import { escapeHtml } from '../ui/html.js';
import { copyToClipboard, shareNative } from '../platform/runtime.js';
import { portraitSvg } from '../ui/drama.js';
import { dict, getLang, isEn, refreshHelpManual } from '../i18n/i18n.js';
import {
  DEFAULT_KEYBINDS, KEYBIND_META, KEYBIND_PRESETS, PRO_CHORD_SHORTCUTS,
  isValidBindKey, rebindAction, saveKeybinds,
} from '../input/keybinds.js';

export function createCareerController(app) {
  const { game } = app;
  const career = loadCareer();
  const careerBadge = document.getElementById('careerBadge');
  const careerDialog = document.getElementById('careerDialog');

  function renderCampaignDossier() {
    const el = document.getElementById('campaignDossier');
    const profile = loadCampaignProfile();
    const curCareer = loadCareer();
    const en = isEn();
    const summary = summarizeCampaignDossier(profile, en);
    const completedSet = new Set(summary.completed);
    for (const btn of document.querySelectorAll('.mission-btn[data-mission]')) {
      btn.classList.toggle('is-cleared', completedSet.has(btn.dataset.mission));
      const grade = curCareer.missionRanks?.[btn.dataset.mission];
      let tag = btn.querySelector('.mission-rank');
      if (grade) {
        if (!tag) { tag = document.createElement('em'); tag.className = 'mission-rank'; btn.appendChild(tag); }
        tag.textContent = `★ ${grade}`;
      } else if (tag) {
        tag.remove();
      }
    }
    if (!el) return;
    el.className = `campaign-dossier tone-${summary.tone}`;
    const rosterHtml = summary.veterans.length
      ? `<div class="cd-roster">${summary.veterans.map(v => `
        <div class="cd-vet">
          <span class="cd-vet-ico">${portraitSvg(v.portrait)}</span>
          <div class="cd-vet-info">
            <strong>${escapeHtml(v.callsign)}</strong>
            <small>Lv${v.level} · ${en ? `${v.kills} Kills · Tour #${v.tours}` : `${v.kills} 击杀 · 第${v.tours}次出征`}</small>
          </div>
        </div>`).join('')}</div>`
      : `<div class="cd-empty">${en ? 'Surviving Lv2/Lv3 veterans carry over automatically into your next campaign mission.' : '战役存活的 Lv2/Lv3 老兵将自动携带姓名与军衔跨幕空降至下一关！'}</div>`;
    const memorialHtml = summary.memorialCount > 0
      ? `<span>🕯 ${en ? `Fallen ${summary.memorialCount}` : `纪念碑 ${summary.memorialCount}`}</span>`
      : '';
    const memorialWallHtml = summary.memorial?.length
      ? `<div class="cd-memorial"><span>🕯 ${en ? 'Fallen Honor:' : '英灵铭刻：'}</span>${summary.memorial.map(m => `<em>${escapeHtml(m.callsign)} · ${m.kills}K (${escapeHtml(m.missionName)})</em>`).join('')}</div>`
      : '';
    const resetHtml = summary.hasProgress
      ? `<button type="button" class="cd-reset" id="resetCampaignBtn">${en ? 'Reset Run' : '重置档案'}</button>`
      : '';
    el.innerHTML = `
      <div class="cd-head">
        <span class="cd-doctrine">${escapeHtml(summary.badge)}</span>
        <div class="cd-meta">
          <span>${en ? 'Acts' : '进度'} <strong>${summary.completedCount}/${summary.totalActs}</strong></span>
          ${memorialHtml}
          ${resetHtml}
        </div>
      </div>
      <div class="cd-perk">${escapeHtml(summary.perk)}</div>
      ${rosterHtml}${memorialWallHtml}`;
    const resetBtn = el.querySelector('#resetCampaignBtn');
    if (resetBtn) {
      resetBtn.onclick = () => {
        if (!resetBtn.classList.contains('confirming')) {
          resetBtn.classList.add('confirming');
          resetBtn.textContent = en ? 'Confirm?' : '确认重置?';
          clearTimeout(renderCampaignDossier._resetTimer);
          renderCampaignDossier._resetTimer = setTimeout(() => {
            resetBtn.classList.remove('confirming');
            resetBtn.textContent = en ? 'Reset Run' : '重置档案';
          }, 4000);
          return;
        }
        clearTimeout(renderCampaignDossier._resetTimer);
        resetCampaignProfile();
        renderCampaignDossier();
      };
    }
  }

  function syncPrologueSpotlight() {
    const spot = document.getElementById('prologueSpotlight');
    const startEl = document.getElementById('start');
    if (!spot) return;
    const c = loadCareer();
    const isCamp = document.querySelector('.mode-btn.active')?.dataset.mode === 'campaign';
    const show = (c.matches || 0) === 0 && !isCamp;
    spot.hidden = !show;
    startEl?.classList.toggle('is-rookie', show);
  }

  function renderDailyCard() {
    const dailyBtn = document.getElementById('dailyBtn');
    if (!dailyBtn) return;
    const en = isEn();
    const d = dict();
    const daily = getDailyChallenge();
    const c = loadCareer();
    const best = c.dailyRecords?.[daily.dateKey];
    const titleEl = document.getElementById('dailyTitle');
    const mutEl = document.getElementById('dailyMutators');
    const mulEl = document.getElementById('dailyMul');
    const goEl = document.getElementById('dailyGo');
    const mapName = d.maps[daily.map] || daily.map;
    const bestPar = best ? evaluateDailyParMedal(best.score, daily.scoreMul).achieved : null;
    const streakStr = (c.dailyStreak || 0) > 0
      ? (en ? ` · 🔥 ${c.dailyStreak}d Streak` : ` · 🔥 连续 ${c.dailyStreak} 天`)
      : '';
    const bestText = best
      ? (en
        ? ` · ${bestPar ? `${bestPar.icon} ` : ''}BEST W${best.wave} (${best.score.toLocaleString()})`
        : ` · ${bestPar ? `${bestPar.icon} ` : ''}今日最佳 ${best.wave} 波 / ${best.score.toLocaleString()} 分`)
      : '';
    if (titleEl) titleEl.textContent = `${d.dailyBadge} · ${daily.dateKey}${streakStr}${bestText}`;
    if (mutEl) {
      const mutStr = daily.mutators.map(m => `${m.badge}${en ? m.enName : m.name}`).join('+');
      const fmtK = n => (n >= 10000 ? `${Math.round(n / 1000)}k` : `${(n / 1000).toFixed(1)}k`);
      const parStr = (daily.parMedals || []).map(p => `${p.icon}${fmtK(p.target)}`).join(' ');
      mutEl.textContent = `${mapName} · ${mutStr}${parStr ? ` · ${parStr}` : ''}`;
    }
    if (mulEl) mulEl.textContent = `×${daily.scoreMul}`;
    if (goEl) goEl.textContent = d.dailyLaunch;
    syncPrologueSpotlight();
  }

  function renderCareerDialog() {
    const c = loadCareer();
    const d = dict();
    const en = isEn();
    const winRate = c.matches > 0 ? Math.round((c.wins / c.matches) * 100) : 0;
    const sumEl = document.getElementById('careerSummary');
    if (sumEl) {
      sumEl.innerHTML = [
        [d.careerStats[0], c.matches],
        [d.careerStats[1], c.wins],
        [d.careerStats[2], `${winRate}%`],
        [d.careerStats[3], `×${c.bestCombo || 0}`],
      ].map(([k, v]) => `<div class="ck-card"><span>${k}</span><strong>${v}</strong></div>`).join('');
    }
    const meritEl = document.getElementById('careerMerit');
    if (meritEl) meritEl.textContent = en ? `⚡ ${c.merit || 0} MERIT` : `⚡ ${c.merit || 0} 军功点`;
    const resetBtn = document.getElementById('resetTalentsBtn');
    const spent = totalSpentMerit(c.talents);
    if (resetBtn) {
      resetBtn.disabled = spent <= 0;
      resetBtn.textContent = spent > 0
        ? (en ? `↺ FREE RESET (+${spent})` : `↺ 免费重置返还 (+${spent})`)
        : d.resetTalentsBtn;
    }
    const talEl = document.getElementById('careerTalents');
    if (talEl) {
      const branchesHtml = TALENT_BRANCHES.map(branch => {
        const nodes = COMMANDER_TALENTS.filter(t => t.branch === branch.id);
        const pts = nodes.reduce((s, t) => s + (c.talents[t.id] || 0), 0);
        const maxPts = nodes.reduce((s, t) => s + t.maxLevel, 0);
        return `<div class="ct-branch tone-${branch.tone}">` +
          `<div class="ct-branch-title"><span>${en ? branch.enName : branch.name}</span><small>${pts}/${maxPts}</small></div>` +
          nodes.map(t => {
            const lv = c.talents[t.id] || 0;
            const maxed = lv >= t.maxLevel;
            const cost = talentUpgradeCost(t.id, lv);
            const canBuy = !maxed && cost != null && (c.merit || 0) >= cost;
            const pips = Array.from({ length: t.maxLevel }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
            const cls = `ct-node${lv > 0 ? ' owned' : ''}${maxed ? ' maxed' : ''}${canBuy ? ' affordable' : ''}`;
            const costBadge = maxed
              ? `<span class="ct-cost max">MAX ✓</span>`
              : `<span class="ct-cost${canBuy ? '' : ' cant'}">⚡ ${cost}</span>`;
            return `<button type="button" class="${cls}" data-talent="${t.id}"${!canBuy ? ' disabled' : ''}>` +
              `<div class="ct-node-top"><span class="ct-node-name">${t.icon} ${en ? t.enName : t.name}</span><span class="ct-pips">${pips}</span></div>` +
              `<p class="ct-node-desc">${en ? t.enDesc : t.desc}</p>` +
              `<div class="ct-node-foot"><span class="ct-stat">${en ? t.enStat(lv) : t.stat(lv)}</span>${costBadge}</div>` +
              `</button>`;
          }).join('') +
          `</div>`;
      }).join('');

      const ownedKs = new Set(c.unlockedKeystones || []);
      const keystonesHtml = `<div class="ct-keystones"><div class="ct-sub-head">${en ? '⚖ MUTUALLY-EXCLUSIVE KEYSTONES (Pick 1 Active · Real Trade-off)' : '⚖ 互斥统帅基石（同时仅激活 1 项 · 真实收益与代价取舍）'}</div><div class="ct-ks-grid">` +
        COMMANDER_KEYSTONES.map(k => {
          const unlocked = ownedKs.has(k.id);
          const active = c.activeKeystone === k.id;
          const canBuy = unlocked || (c.merit || 0) >= k.cost;
          const badge = active ? (en ? 'ACTIVE ✓' : '已装配 ✓')
            : unlocked ? (en ? 'EQUIP' : '点击装配')
            : `⚡ ${k.cost}`;
          return `<button type="button" class="ct-ks-card tone-${k.tone}${active ? ' active' : ''}${unlocked ? ' unlocked' : ''}" data-keystone="${k.id}"${!canBuy ? ' disabled' : ''}>` +
            `<div class="ct-node-top"><span class="ct-node-name">${k.icon} ${en ? k.enName : k.name}</span><span class="ct-cost${active ? ' max' : canBuy ? '' : ' cant'}">${badge}</span></div>` +
            `<p class="ct-ks-up">+ ${en ? k.enUpside : k.upside}</p>` +
            `<p class="ct-ks-down">− ${en ? k.enTradeoff : k.tradeoff}</p>` +
            `</button>`;
        }).join('') + `</div></div>`;

      const ownedSinks = new Set(c.meritUnlocks || []);
      const sinksHtml = `<div class="ct-sinks"><div class="ct-sub-head">${en ? '🎖 PRESTIGE MERIT ARMORY (Long-Term Unlocks & Reroll Chips)' : '🎖 军功军械库（长期消耗口 · 重随芯片与统帅荣誉）'}</div><div class="ct-sink-grid">` +
        MERIT_UNLOCKS.map(u => {
          const owned = ownedSinks.has(u.id);
          const canBuy = !owned && (c.merit || 0) >= u.cost;
          return `<button type="button" class="ct-sink-card${owned ? ' owned' : ''}${canBuy ? ' affordable' : ''}" data-sink="${u.id}"${!canBuy ? ' disabled' : ''}>` +
            `<div class="ct-node-top"><span class="ct-node-name">${u.icon} ${en ? u.enName : u.name}</span><span class="ct-cost${owned ? ' max' : canBuy ? '' : ' cant'}">${owned ? (en ? 'OWNED ✓' : '已拥有 ✓') : `⚡ ${u.cost}`}</span></div>` +
            `<p class="ct-node-desc">${en ? u.enDesc : u.desc}</p>` +
            `</button>`;
        }).join('') + `</div></div>`;

      const fairOn = !!c.fairMode;
      const fairBarHtml = `<div class="ct-fair-bar"><button type="button" class="ct-fair-btn${fairOn ? ' active' : ''}" data-fair-toggle aria-pressed="${fairOn}">` +
        `${fairOn
          ? (en ? '⚖ FAIR PLAY: ON (Meta Talents & Keystones Disabled in Solo Matches)' : '⚖ 纯公平竞技：已开启（单人局自动禁用局外天赋与基石）')
          : (en ? '⚖ Fair Play Mode: OFF (Click to disable Meta Talents without resetting)' : '⚖ 纯公平竞技模式：关（点此免重置禁用局外天赋与基石）')}` +
        `</button></div>`;

      talEl.innerHTML = fairBarHtml + branchesHtml + keystonesHtml + sinksHtml;
      const fairBtn = talEl.querySelector('[data-fair-toggle]');
      if (fairBtn) {
        fairBtn.onclick = () => {
          setFairMode(!c.fairMode);
          app.sound?.unlock?.();
          app.sound?.play?.({ type: 'select', silentVoice: true });
          renderCareerDialog();
          syncCareerBadge();
        };
      }
      for (const btn of talEl.querySelectorAll('.ct-node[data-talent]')) {
        btn.onclick = () => {
          const res = upgradeTalent(btn.dataset.talent);
          if (res.ok) {
            app.sound?.unlock?.();
            app.sound?.play?.({ type: 'techDone', silentVoice: true });
            renderCareerDialog();
            syncCareerBadge();
          }
        };
      }
      for (const btn of talEl.querySelectorAll('.ct-ks-card[data-keystone]')) {
        btn.onclick = () => {
          const res = unlockOrEquipKeystone(btn.dataset.keystone);
          if (res.ok) {
            app.sound?.unlock?.();
            app.sound?.play?.({ type: res.unlocked ? 'techDone' : 'select', silentVoice: true });
            renderCareerDialog();
            syncCareerBadge();
          }
        };
      }
      for (const btn of talEl.querySelectorAll('.ct-sink-card[data-sink]')) {
        btn.onclick = () => {
          const res = purchaseMeritUnlock(btn.dataset.sink);
          if (res.ok) {
            app.sound?.unlock?.();
            app.sound?.play?.({ type: 'techDone', silentVoice: true });
            renderCareerDialog();
            syncCareerBadge();
          }
        };
      }
    }
    const actsEl = document.getElementById('careerCampaigns');
    if (actsEl) {
      actsEl.innerHTML = CAMPAIGN_ORDER.map(id => {
        const m = CAMPAIGN_MISSIONS[id];
        const locM = d.missions[id];
        const g = c.missionRanks[id];
        return `<div class="ca-card${g ? ' cleared' : ''}"><div><b>${escapeHtml(locM ? `${locM[0]} · ${locM[1]}` : `${m.act} · ${m.name}`)}</b><small>${escapeHtml(g ? d.careerCleared : d.careerPending)}</small></div><span class="ca-grade">${escapeHtml(g || '—')}</span></div>`;
      }).join('');
    }
    const survEl = document.getElementById('careerSurvival');
    if (survEl) {
      const runs = c.survivalBoard || [];
      survEl.innerHTML = runs.length
        ? runs.slice(0, 3).map((r, i) =>
          `<div class="cs-run"><span>#${i + 1} · ${en ? `Wave ${Math.max(0, Number(r.wave) || 0)}` : `第 ${Math.max(0, Number(r.wave) || 0)} 波`}</span><b>${Math.max(0, Number(r.score) || 0).toLocaleString()} PTS</b><small>${Math.max(0, Number(r.kills) || 0)} ${en ? 'kills' : '击毁'}</small></div>`
        ).join('')
        : `<div class="cs-run"><span>${en ? 'No Survival runs yet — try Endless Survival!' : '暂无无尽生存纪录 · 立即挑战无尽波次！'}</span><b>${en ? 'BEST 0' : '最高 0 波'}</b></div>`;
    }
    const gridEl = document.getElementById('careerMedalsGrid');
    if (gridEl) {
      gridEl.innerHTML = CAREER_MEDALS.map(m => {
        const on = c.medals.includes(m.id);
        const loc = d.medals[m.id];
        const rew = m.reward ? `<em class="cm-reward">${on ? '✓ ' : ''}+${m.reward}⚡</em>` : '';
        return `<div class="cm-card${on ? ' unlocked' : ''}"><div class="cm-icon">${on ? m.icon : '🔒'}</div><div class="cm-body"><b>${loc ? loc[0] : m.name} ${rew}</b><small>${loc ? loc[1] : m.desc}</small></div></div>`;
      }).join('');
    }
  }

  function syncCareerBadge() {
    const c = loadCareer();
    if (careerBadge) {
      const gilded = (c.meritUnlocks || []).includes('sink_ace_skin');
      careerBadge.classList.toggle('is-gilded', gilded);
      careerBadge.classList.toggle('is-fair-mode', !!c.fairMode);
      const prefix = `${gilded ? '✨ ' : ''}${c.fairMode ? '⚖ ' : ''}`;
      careerBadge.textContent = prefix + dict().careerLabel(c.medals.length, CAREER_MEDALS.length, c.wins, c.merit);
    }
    syncPrologueSpotlight();
  }

  game.onCareerUpdated = () => {
    syncCareerBadge();
    renderDailyCard();
    renderCampaignDossier();
  };
  if (careerBadge) {
    syncCareerBadge();
    careerBadge.onclick = () => { renderCareerDialog(); careerDialog?.showModal?.(); };
  }
  document.getElementById('closeCareer')?.addEventListener('click', () => careerDialog?.close?.());
  document.getElementById('resetTalentsBtn')?.addEventListener('click', () => {
    const res = resetTalents();
    if (res.ok) {
      app.sound?.unlock?.();
      app.sound?.play?.({ type: 'select' });
      renderCareerDialog();
      syncCareerBadge();
    }
  });
  document.getElementById('exportProfileBtn')?.addEventListener('click', async () => {
    const code = exportCommanderProfile();
    const inp = document.getElementById('profileCodeInput');
    const msg = document.getElementById('profileBackupMsg');
    if (inp) { inp.value = code; inp.select?.(); }
    await copyToClipboard(code);
    if (typeof window !== 'undefined' && typeof window.AndroidNative?.shareText === 'function') {
      await shareNative(isEn() ? 'Future War Commander Backup' : '未来战争 指挥官档案备份', code);
    }
    if (msg) msg.textContent = isEn() ? `✓ Backup code copied (${code.length} chars) — save it safely!` : `✓ 档案备份码已复制（${code.length} 字符），请妥善保存！`;
    app.sound?.play?.({ type: 'select' });
  });
  document.getElementById('importProfileBtn')?.addEventListener('click', () => {
    const inp = document.getElementById('profileCodeInput');
    const msg = document.getElementById('profileBackupMsg');
    const res = importCommanderProfile(inp?.value || '');
    if (!res.ok) {
      if (msg) msg.textContent = isEn() ? '⚠ Invalid FWP_PROF1: backup code' : '⚠ 档案备份码无效（需以 FWP_PROF1: 开头）';
      app.sound?.play?.({ type: 'error' });
      return;
    }
    syncCareerBadge();
    renderDailyCard();
    renderCampaignDossier();
    renderCareerDialog();
    if (msg) msg.textContent = isEn() ? `✓ Commander archive restored (${res.career.medals.length} medals · ⚡${res.career.merit} merit)!` : `✓ 指挥官档案已成功恢复（${res.career.medals.length} 枚勋章 · ⚡${res.career.merit} 军功）！`;
    app.sound?.play?.({ type: 'ready', kind: 'building' });
  });

  const prologueSpotBtn = document.getElementById('prologueSpotlight');
  if (prologueSpotBtn) {
    prologueSpotBtn.onclick = e => {
      try {
        if (e.isTrusted) app.sound?.unlock?.();
        document.querySelector('.mode-btn[data-mode="campaign"]')?.click();
        document.querySelector('.mission-btn[data-mission="first_contact"]')?.click();
        app.startGame();
      } catch (err) { app.showFatal(err.message); console.error(err); }
    };
  }
  const dailyBtn = document.getElementById('dailyBtn');
  if (dailyBtn) {
    renderDailyCard();
    dailyBtn.onclick = e => {
      try {
        if (e.isTrusted) app.sound?.unlock?.();
        app.startGame(null, { dailyChallenge: getDailyChallenge() });
      } catch (err) { app.showFatal(err.message); console.error(err); }
    };
  }
  for (const btn of document.querySelectorAll('.mission-btn[data-mission]')) {
    const grade = career.missionRanks[btn.dataset.mission];
    if (grade) {
      const tag = document.createElement('em');
      tag.className = 'mission-rank';
      tag.textContent = `★ ${grade}`;
      btn.appendChild(tag);
    }
  }

  return {
    renderCampaignDossier,
    renderDailyCard,
    syncPrologueSpotlight,
    renderCareerDialog,
    syncCareerBadge,
    isDialogOpen: () => !!careerDialog?.open,
  };
}

export function createKeybindsController(app) {
  const { game } = app;
  const keybindDialog = document.getElementById('keybindDialog');
  const keybindGrid = document.getElementById('keybindGrid');
  let listeningAction = null;

  function applyKeybinds(next) {
    game.keybinds = saveKeybinds(next);
    app.ui?.syncKeybindLabels?.();
    refreshHelpManual(getLang(), game.keybinds);
    renderKeybindGrid();
  }

  function renderKeybindGrid() {
    if (!keybindGrid) return;
    const en = isEn();
    const binds = game.keybinds || DEFAULT_KEYBINDS;
    const pressLabel = dict().keybindPress;
    keybindGrid.innerHTML = KEYBIND_META.map(m => {
      const active = listeningAction === m.id;
      const label = active ? pressLabel : (binds[m.id] || '').toUpperCase();
      return `<div class="kb-row"><span>${en ? m.en : m.zh}</span><button type="button" class="kb-btn${active ? ' listening' : ''}" data-action="${m.id}">${label}</button></div>`;
    }).join('');
    for (const btn of keybindGrid.querySelectorAll('.kb-btn[data-action]')) {
      btn.onclick = () => {
        listeningAction = listeningAction === btn.dataset.action ? null : btn.dataset.action;
        renderKeybindGrid();
      };
    }
    const chordsHost = document.getElementById('keybindChords');
    if (chordsHost) {
      chordsHost.innerHTML = `<div class="kb-chords-head">${en ? 'PRO TACTICAL CHORDS & MACRO SHORTCUTS' : '职业进阶组合键与宏操速查'}</div>`
        + `<div class="kb-chords-grid">${PRO_CHORD_SHORTCUTS.map(c =>
          `<div class="kb-chord-row"><kbd>${c.keys}</kbd><span>${en ? c.en : c.zh}</span></div>`,
        ).join('')}</div>`;
    }
  }

  window.addEventListener('keydown', e => {
    if (!listeningAction || !keybindDialog?.open) return;
    if (e.key === 'Escape') { listeningAction = null; renderKeybindGrid(); e.preventDefault(); return; }
    if (isValidBindKey(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      const act = listeningAction;
      listeningAction = null;
      applyKeybinds(rebindAction(game.keybinds, act, e.key));
      app.sound?.play?.({ type: 'select' });
    } else if (/^[a-z0-9]$/i.test(e.key || '')) {
      e.preventDefault();
      e.stopPropagation();
      const hint = document.getElementById('keybindHint');
      if (hint) {
        const kUp = String(e.key).toUpperCase();
        hint.textContent = isEn()
          ? `Key [${kUp}] is reserved for squad/camera/tactical controls — choose another letter.`
          : `键位 [${kUp}] 为编队/视角/微操保留键，请改按其他字母键。`;
      }
      app.sound?.play?.({ type: 'error' });
    }
  }, true);

  document.getElementById('closeKeybinds')?.addEventListener('click', () => { listeningAction = null; keybindDialog?.close?.(); });
  document.getElementById('presetStdBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(KEYBIND_PRESETS.standard); app.sound?.play?.({ type: 'select' }); });
  document.getElementById('presetClassicBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(KEYBIND_PRESETS.classic); app.sound?.play?.({ type: 'select' }); });
  document.getElementById('resetKeybindsBtn')?.addEventListener('click', () => { listeningAction = null; applyKeybinds(DEFAULT_KEYBINDS); app.sound?.play?.({ type: 'select' }); });
  game.onOpenKeybinds = () => {
    listeningAction = null;
    renderKeybindGrid();
    keybindDialog?.showModal?.();
  };

  return {
    renderKeybindGrid,
    isDialogOpen: () => !!keybindDialog?.open,
  };
}
