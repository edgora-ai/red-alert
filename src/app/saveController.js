// L4 App Shell — Match Quick-Save, Multi-Slot Snapshots & Lobby Resume Controller
// Acyclic controller communicating strictly through the shared `app` runtime context.

import { GAME_MODES } from '../config.js';
import {
  deserializeMatch, loadSnapshotFromStorage,
  saveSnapshotToSlot, loadSnapshotFromSlot, deleteSnapshotSlot, listSnapshotSlots,
} from '../sim/snapshot.js';
import { escapeHtml } from '../ui/html.js';
import { isEn, locMapName, locModeName, locText } from '../i18n/i18n.js';

export function createSaveController(app) {
  const { game, camera } = app;
  const resumeBtn = document.getElementById('resumeBtn');

  function quickSaveMatch(silent = false, slotId = 'quick') {
    const { match, world, lockstep, input, sound } = app;
    if (!match || !world || world.winner || world.observing || world.replaying) return false;
    if (lockstep || game?.isArena) {
      if (!silent) {
        world.messages.push({
          side: world.localSide,
          text: isEn()
            ? (game?.isArena ? 'Online Arena match cannot be quick-saved locally' : 'LAN match auto-saves replay on finish')
            : (game?.isArena ? '在线 Arena 对局暂不支持本地快存' : '局域网联机暂不支持本地快存，完局自动归档录像'),
          ttl: 140,
        });
      }
      return false;
    }
    const snap = saveSnapshotToSlot(slotId, match, camera, null, {
      groups: input?.groups || null,
      camBookmarks: input?.camBookmarks || null,
    });
    if (!snap) return false;
    renderSaveSlots();
    if (!silent) {
      const slotTag = slotId === 'quick' ? '' : ` [${slotId.toUpperCase()}]`;
      const isMob = typeof document !== 'undefined' && document.body?.classList?.contains('is-mobile');
      world.messages.push({
        side: world.localSide,
        text: isEn()
          ? (isMob ? `💾 Match saved${slotTag} (${snap.meta.clock})` : `💾 Match saved${slotTag} (${snap.meta.clock} · press F9 anytime to quick-save)`)
          : (isMob ? `💾 战局已保存${slotTag}（${snap.meta.label} · ${snap.meta.clock}）` : `💾 战局已保存${slotTag}（${snap.meta.label} · ${snap.meta.clock}，按 F9 随时快存）`),
        ttl: 160,
      });
      sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
    }
    return true;
  }

  function syncLobbyFromSnapshot(restored) {
    if (typeof document === 'undefined' || !restored) return;
    const meta = restored.meta || {};
    const w = restored.match?.world || restored.world;
    const modeKey = restored.modeKey || w?.modeKey || meta.modeKey || 'classic';
    const missionId = restored.mission || w?.campaignState?.missionId || meta.missionId || null;
    const mapKey = restored.map || w?.mapType || meta.mapType || null;
    for (const b of document.querySelectorAll('.mode-btn')) {
      const on = b.dataset.mode === modeKey;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      if (on && b.closest('#moreModes')) document.getElementById('moreModes')?.setAttribute('open', '');
    }
    if (missionId) {
      for (const b of document.querySelectorAll('.mission-btn')) {
        const on = b.dataset.mission === missionId;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
    }
    if (mapKey) {
      for (const b of document.querySelectorAll('.map-btn')) {
        const on = b.dataset.map === mapKey;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
    }
  }

  function quickLoadMatch(slotId = 'quick') {
    if (app.lockstep || game?.isArena) return false;
    const raw = loadSnapshotFromSlot(slotId);
    if (!raw) return false;
    const restored = deserializeMatch(raw);
    if (!restored) return false;
    syncLobbyFromSnapshot(restored);
    app.startGame(restored);
    app.world?.messages.push({
      side: app.world.localSide,
      text: isEn()
        ? `📂 Match snapshot restored (${restored.meta.clock})`
        : `📂 已读取战局存档（${restored.meta.label} · ${restored.meta.clock}）`,
      ttl: 160,
    });
    app.sound?.play?.({ type: 'ready', kind: 'building', silentVoice: true });
    return true;
  }

  function renderSaveSlots() {
    const host = document.getElementById('saveSlotList');
    if (!host) return;
    const en = isEn();
    const { match, world, lockstep } = app;
    const onlineBlocked = !!(lockstep || game?.isArena);
    const canSaveNow = !!(match && world && !world.winner && !world.observing && !world.replaying && !onlineBlocked);
    const hasQuick = !!loadSnapshotFromStorage();
    const saveBtn = document.getElementById('saveGameBtn');
    const loadBtn = document.getElementById('loadGameBtn');
    if (saveBtn) saveBtn.disabled = !canSaveNow;
    if (loadBtn) loadBtn.disabled = onlineBlocked || !hasQuick;
    const slots = listSnapshotSlots().filter(s => s.slotId !== 'quick');
    host.innerHTML = slots.map((s, idx) => {
      const label = en ? `Slot ${idx + 1}` : `存档位 ${idx + 1}`;
      const mapTag = s.map ? ` · ${locMapName(s.map, s.map, en)}` : '';
      const modeTxt = en
        ? (s.modeKey === 'campaign' && s.meta?.label ? locText(s.meta.label) : locModeName(s.modeKey, locText(s.meta?.label || '')))
        : (s.meta?.label || '');
      const info = s.exists
        ? `${modeTxt}${mapTag} · ${s.meta?.clock || '00:00'}`
        : (en ? 'Empty' : '空槽位');
      return `<div class="save-slot-row" data-slot="${escapeHtml(s.slotId)}">`
        + `<div class="save-slot-meta"><b>${escapeHtml(label)}</b><small>${escapeHtml(info)}</small></div>`
        + `<div class="save-slot-btns">`
        + `<button type="button" data-act="save"${canSaveNow ? '' : ' disabled'} title="${en ? 'Save to slot' : '保存到此槽位'}">💾</button>`
        + `<button type="button" data-act="load"${s.exists && !onlineBlocked ? '' : ' disabled'} title="${en ? 'Load slot' : '读取此槽位'}">📂</button>`
        + `<button type="button" class="del" data-act="del"${s.exists ? '' : ' disabled'} title="${en ? 'Clear slot' : '清空槽位'}">×</button>`
        + `</div></div>`;
    }).join('');
    for (const row of host.querySelectorAll('.save-slot-row[data-slot]')) {
      const sid = row.dataset.slot;
      row.querySelector('[data-act="save"]').onclick = () => quickSaveMatch(false, sid);
      row.querySelector('[data-act="load"]').onclick = () => {
        if (quickLoadMatch(sid)) document.getElementById('settings')?.classList.add('hidden');
      };
      const delBtn = row.querySelector('[data-act="del"]');
      delBtn.onclick = () => {
        if (document.body?.classList?.contains('is-mobile') && delBtn.dataset.armed !== '1') {
          delBtn.dataset.armed = '1';
          delBtn.classList.add('armed');
          delBtn.textContent = '✓?';
          setTimeout(() => {
            if (delBtn.isConnected && delBtn.dataset.armed === '1') {
              delete delBtn.dataset.armed;
              delBtn.classList.remove('armed');
              delBtn.textContent = '×';
            }
          }, 3000);
          return;
        }
        deleteSnapshotSlot(sid);
        renderSaveSlots();
      };
    }
  }

  function syncResumeMeta() {
    const snap = loadSnapshotFromStorage();
    if (resumeBtn) resumeBtn.hidden = !snap;
    const metaEl = document.getElementById('resumeMeta');
    if (!metaEl || !snap) return;
    const modeDef = GAME_MODES[snap.modeKey];
    const modeLabel = isEn()
      ? (snap.modeKey === 'campaign' && snap.meta?.label ? locText(snap.meta.label) : locModeName(snap.modeKey, modeDef?.name ? locText(modeDef.name) : 'SAVED MATCH'))
      : (snap.meta?.label || modeDef?.name || '未完成战局');
    metaEl.textContent = `${modeLabel} · ${snap.meta?.clock || '00:00'}`;
  }

  const flushOnBg = () => {
    if (app.game?.started) quickSaveMatch(true);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushOnBg();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushOnBg);
    window.__onAndroidBeforeReload = flushOnBg;
  }

  game.onQuickSave = () => quickSaveMatch(false);
  game.onQuickLoad = () => quickLoadMatch();
  document.getElementById('gearBtn')?.addEventListener('click', () => renderSaveSlots());

  if (resumeBtn) {
    resumeBtn.onclick = e => {
      try {
        if (e.isTrusted) app.sound?.unlock?.();
        if (!quickLoadMatch()) app.startGame();
      } catch (err) { app.showFatal(err.message); console.error(err); }
    };
    syncResumeMeta();
  }

  return { quickSaveMatch, quickLoadMatch, renderSaveSlots, syncResumeMeta };
}
