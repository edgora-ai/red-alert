// L4 App Shell — Career Dossier, Talents, Daily Challenge, Profile Backup & Custom Keybinds

import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../sim/campaign.js';
import { summarizeCampaignDossier } from '../sim/campaignCarry.js';
import { getDailyChallenge } from '../sim/daily.js';
import { TALENT_BRANCHES, COMMANDER_TALENTS, talentUpgradeCost, totalSpentMerit } from '../sim/talents.js';
import {
  loadCareer, CAREER_MEDALS, upgradeTalent, resetTalents,
  loadCampaignProfile, resetCampaignProfile,
  exportCommanderProfile, importCommanderProfile,
} from '../progression.js';
import { escapeHtml } from '../render/html.js';
import { portraitSvg } from '../render/drama.js';
import { dict, getLang, isEn, refreshHelpManual } from '../i18n.js';
import {
  DEFAULT_KEYBINDS, KEYBIND_META, KEYBIND_PRESETS, PRO_CHORD_SHORTCUTS,
  isValidBindKey, rebindAction, saveKeybinds,
} from '../keybinds.js';

export function createCareerController(app) {
  const { game } = app;
  const career = loadCareer();
  const careerBadge = document.getElementById('careerBadge');
  const careerDialog = document.getElementById('careerDialog');

  function renderCampaignDossier() {
    const el = document.getElementById('campaignDossier');
    const profile = loadCampaignProfile();
    const en = isEn();
    const summary = summarizeCampaignDossier(profile, en);
    const completedSet = new Set(summary.completed);
    for (const btn of document.querySelectorAll('.mission-btn[data-mission]')) {
      btn.classList.toggle('is-cleared', completedSet.has(btn.dataset.mission));
    }
    if (!el) return;
    el.className = `campaign-dossier tone-${summary.tone}`;
    const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const rosterHtml = summary.veterans.length
      ? `<div class="cd-roster">${summary.veterans.map(v => `
        <div class="cd-vet">
          <span class="cd-vet-ico">${portraitSvg(v.portrait)}</span>
          <div class="cd-vet-info">
            <strong>${esc(v.callsign)}</strong>
            <small>Lv${v.level} · ${en ? `${v.kills} Kills · Tour #${v.tours}` : `${v.kills} 击杀 · 第${v.tours}次出征`}</small>
          </div>
        </div>`).join('')}</div>`
      : `<div class="cd-empty">${en ? 'Surviving Lv2/Lv3 veterans carry over automatically into your next campaign mission.' : '战役存活的 Lv2/Lv3 老兵将自动携带姓名与军衔跨幕空降至下一关！'}</div>`;
    const memorialHtml = summary.memorialCount > 0
      ? `<span>🕯 ${en ? `Fallen ${summary.memorialCount}` : `纪念碑 ${summary.memorialCount}`}</span>`
      : '';
    const memorialWallHtml = summary.memorial?.length
      ? `<div class="cd-memorial"><span>🕯 ${en ? 'Fallen Honor:' : '英灵铭刻：'}</span>${summary.memorial.map(m => `<em>${esc(m.callsign)} · ${m.kills}K (${esc(m.missionName)})</em>`).join('')}</div>`
      : '';
    const resetHtml = summary.hasProgress
      ? `<button type="button" class="cd-reset" id="resetCampaignBtn">${en ? 'Reset Run' : '重置档案'}</button>`
      : '';
    el.innerHTML = `
      <div class="cd-head">
        <span class="cd-doctrine">${esc(summary.badge)}</span>
        <div class="cd-meta">
          <span>${en ? 'Acts' : '进度'} <strong>${summary.completedCount}/${summary.totalActs}</strong></span>
          ${memorialHtml}
          ${resetHtml}
        </div>
      </div>
      <div class="cd-perk">${esc(summary.perk)}</div>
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
    const bestText = best
      ? (en ? ` · BEST W${best.wave} (${best.score.toLocaleString()})` : ` · 今日最佳 ${best.wave} 波 / ${best.score.toLocaleString()} 分`)
      : '';
    if (titleEl) titleEl.textContent = `${d.dailyBadge} · ${daily.dateKey}${bestText}`;
    if (mutEl) {
      const mutStr = daily.mutators.map(m => `${m.badge} ${en ? m.enName : m.name}`).join('  +  ');
      mutEl.textContent = `${mapName} · ${en ? daily.envEnName : daily.envName} · ${mutStr}`;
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
      talEl.innerHTML = TALENT_BRANCHES.map(branch => {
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
        return `<div class="cm-card${on ? ' unlocked' : ''}"><div class="cm-icon">${on ? m.icon : '🔒'}</div><div class="cm-body"><b>${loc ? loc[0] : m.name}</b><small>${loc ? loc[1] : m.desc}</small></div></div>`;
      }).join('');
    }
  }

  function syncCareerBadge() {
    const c = loadCareer();
    if (careerBadge) careerBadge.textContent = dict().careerLabel(c.medals.length, CAREER_MEDALS.length, c.wins, c.merit);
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
    try { await navigator.clipboard?.writeText?.(code); } catch { /* ignore */ }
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
