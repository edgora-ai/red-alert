// PR #12 战场戏剧演出控制器：EVA 全息战术通讯窗 + 高光警报横幅 + 战役目标追踪条
// 自动响应全模式高光事件（Boss 首现红警、首个 Lv3 王牌授勋、超武锁定、战役剧情播报与天象骤变）

import { BUILDINGS, UNITS } from '../config.js';
import { isEn, locBossLine, locItemName, locText } from '../i18n/i18n.js';
import { DOCTRINE_PROTOCOLS } from '../sim/doctrines.js';
import { hasFullVision } from '../sim/visibility.js';

// V213: 高价值战报快讯纯格式化器（严格迷雾校验：未探明黑雾中的敌方事件绝不泄密）
export function formatHvFeedEntry(e, world, en = false) {
  if (!e || !e.type) return null;
  const fullVis = !world || hasFullVision(world);
  const local = world?.localSide || 'player';
  const tileFog = (x, y) => {
    if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return 0;
    const tx = Math.floor(x), ty = Math.floor(y);
    return world.inBounds?.(tx, ty) ? (world.fog?.[world.idx(tx, ty)] ?? 0) : 0;
  };
  const safeFocus = (x, y, side, color, minFog = 1) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (fullVis) return { x, y, color };
    if (side && world?.allied?.(local, side)) return { x, y, color };
    return tileFog(x, y) >= minFog ? { x, y, color } : null;
  };
  if (e.type === 'hvKill') {
    const victimAllied = !!(e.victimSide && world?.allied?.(local, e.victimSide));
    const killerAllied = !!(e.killerSide && world?.allied?.(local, e.killerSide));
    if (!fullVis && !victimAllied && !killerAllied && tileFog(e.x, e.y) < 1) return null;
    const def = e.kind === 'building' ? BUILDINGS[e.victimType] : UNITS[e.victimType];
    const nameZh = def?.name || e.victimType || '高价值目标';
    const nameEn = locItemName(e.victimType, nameZh, true);
    const aceTagZh = (e.victimLevel || 0) >= 2 ? 'Lv3 ' : '';
    const aceTagEn = (e.victimLevel || 0) >= 2 ? 'Lv3 ' : '';
    const icon = e.kind === 'building' ? '🏛' : (e.victimLevel || 0) >= 2 ? '★' : '☠';
    const tone = victimAllied ? 'danger' : (killerAllied ? 'gold' : 'ally');
    const color = tone === 'danger' ? '#ff6452' : '#ffd866';
    const textZh = victimAllied ? `我方 ${aceTagZh}${nameZh} 损毁` : `击毁 ${aceTagZh}${nameZh}`;
    const textEn = victimAllied ? `Lost ${aceTagEn}${nameEn}` : `Destroyed ${aceTagEn}${nameEn}`;
    return {
      key: `hvKill:${e.victimType}:${e.victimSide}:${Math.round(e.x || 0)}:${Math.round(e.y || 0)}`,
      icon,
      tone,
      textZh,
      textEn,
      text: en ? textEn : textZh,
      focus: safeFocus(e.x, e.y, victimAllied ? e.victimSide : e.killerSide, color, 1),
    };
  }
  if (e.type === 'hijack') {
    const allied = !!(e.side && world?.allied?.(local, e.side));
    if (!fullVis && !allied && tileFog(e.x, e.y) < 1) return null;
    const nameZh = UNITS[e.unitType]?.name || '载具';
    const nameEn = locItemName(e.unitType, nameZh, true);
    const textZh = allied ? `劫持敌方 ${nameZh}` : `敌方劫持 ${nameZh}`;
    const textEn = allied ? `Hijacked ${nameEn}` : `Enemy hijacked ${nameEn}`;
    return {
      key: `hijack:${e.unitType}:${Math.round(e.x || 0)}:${Math.round(e.y || 0)}`,
      icon: '🔧',
      tone: allied ? 'gold' : 'danger',
      textZh,
      textEn,
      text: en ? textEn : textZh,
      focus: safeFocus(e.x, e.y, e.side, allied ? '#ffd866' : '#ff6452', 1),
    };
  }
  if (e.type === 'bridgeCollapse') {
    const textZh = e.drowned > 0 ? `大桥炸毁 · ${e.drowned} 队坠河` : '河谷大桥炸毁';
    const textEn = e.drowned > 0 ? `Bridge Down · ${e.drowned} Drowned` : 'River Bridge Destroyed';
    return {
      key: `bridgeCollapse:${e.bridgeId ?? Math.round(e.x || 0)}`,
      icon: '💥',
      tone: 'danger',
      textZh,
      textEn,
      text: en ? textEn : textZh,
      focus: Number.isFinite(e.x) && Number.isFinite(e.y) ? { x: e.x, y: e.y, color: '#ff6452' } : null,
    };
  }
  if (e.type === 'bridgeRepair') {
    const textZh = e.rebuilt ? '河谷大桥修复通车' : '河谷大桥已加固';
    const textEn = e.rebuilt ? 'River Bridge Rebuilt' : 'Bridge Repaired';
    return {
      key: `bridgeRepair:${e.bridgeId ?? Math.round(e.x || 0)}`,
      icon: '🔧',
      tone: 'ally',
      textZh,
      textEn,
      text: en ? textEn : textZh,
      focus: Number.isFinite(e.x) && Number.isFinite(e.y) ? { x: e.x, y: e.y, color: '#6df6ff' } : null,
    };
  }
  if (e.type === 'doctrineProtocol') {
    const allied = !!(e.side && world?.allied?.(local, e.side));
    if (!fullVis && !allied && tileFog(e.x, e.y) < 1) return null;
    const spec = Object.values(DOCTRINE_PROTOCOLS).find(p => p.id === e.protocol);
    if (!spec) return null;
    const textZh = `${allied ? '' : '敌方 '}${spec.nameZh}`;
    const textEn = `${allied ? '' : 'Enemy '}${spec.nameEn}`;
    return {
      key: `protocol:${spec.id}:${e.side || ''}`,
      icon: spec.icon || '⚡',
      tone: allied ? 'gold' : 'danger',
      textZh,
      textEn,
      text: en ? textEn : textZh,
      focus: safeFocus(e.x, e.y, e.side, allied ? '#ffd866' : '#ff6452', 1),
    };
  }
  return null;
}

const PORTRAITS = {
  eva: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <defs><linearGradient id="evaG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8ff7ff"/><stop offset="100%" stop-color="#1d78b8"/></linearGradient></defs>
    <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="6 4" opacity=".6"/>
    <polygon points="32,10 49,21 49,43 32,54 15,43 15,21" fill="rgba(56,220,255,.12)" stroke="url(#evaG)" stroke-width="1.8"/>
    <circle cx="32" cy="26" r="7.5" fill="url(#evaG)" opacity=".92"/>
    <path d="M19 46c2-7 8-10 13-10s11 3 13 10" fill="url(#evaG)" opacity=".82"/>
    <path d="M12 32h9M43 32h9" stroke="#8ff7ff" stroke-width="1.5" opacity=".75"/>
  </svg>`,
  ally_cmd: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="29" fill="none" stroke="#ffd864" stroke-width="1.5" stroke-dasharray="7 3" opacity=".68"/>
    <path d="M16 32c0-10 7-17 16-17s16 7 16 17v8l-6 7H22l-6-7z" fill="rgba(255,212,74,.14)" stroke="#ffd864" stroke-width="1.8"/>
    <path d="M20 29h24l-3 7H23z" fill="#6df2ff" opacity=".92"/>
    <path d="M22 48c3-4 7-6 10-6s7 2 10 6" fill="none" stroke="#ffe48c" stroke-width="2.4"/>
  </svg>`,
  enemy: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="29" fill="none" stroke="#ff5c44" stroke-width="1.5" stroke-dasharray="5 3" opacity=".7"/>
    <polygon points="32,9 53,24 45,51 19,51 11,24" fill="rgba(255,68,48,.14)" stroke="#ff6c52" stroke-width="1.8"/>
    <path d="M22 25l10 5 10-5v7l-10 5-10-5z" fill="#ff785a"/>
    <path d="M20 47l12-8 12 8" fill="none" stroke="#ff9a76" stroke-width="2.4"/>
  </svg>`,
  // PR #28 精致军用单兵与传奇英雄战术通讯头像（头盔/反光面罩/喉麦/军衔肩章/扫描网格）
  armor: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="rgba(10,24,38,.78)" stroke="rgba(104,218,255,.35)" stroke-width="1.2"/>
    <path d="M8 16h6M50 16h6M8 48h6M50 48h6" stroke="currentColor" stroke-width="1.2" opacity=".5"/>
    <path d="M12 58c2-11 9-16 20-16s18 5 20 16" fill="#1d354c" stroke="#6ec6eb" stroke-width="1.4"/>
    <path d="M24 43l8 6 8-6" fill="none" stroke="#ffd866" stroke-width="1.8"/>
    <path d="M17 29c0-10 6.5-17 15-17s15 7 15 17v4l-4 7H21l-4-7z" fill="#233b52" stroke="#8ad8ff" stroke-width="1.6"/>
    <path d="M20 26h24l-2.5 8H22.5z" fill="#102232" stroke="#6df2ff" stroke-width="1.3"/>
    <path d="M22 28.5h15l-2 2.5H22z" fill="#8cf6ff" opacity=".78"/>
    <rect x="14" y="25" width="4" height="10" rx="1.5" fill="#4f6c85"/>
    <rect x="46" y="25" width="4" height="10" rx="1.5" fill="#4f6c85"/>
    <path d="M46 34c-2 4-6 5.5-11 5.5" fill="none" stroke="#9ec4dc" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="34" cy="39.5" r="2" fill="#ffd866"/>
  </svg>`,
  infantry: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="rgba(12,24,34,.78)" stroke="rgba(116,226,255,.35)" stroke-width="1.2"/>
    <path d="M13 58c2-10 9-15 19-15s17 5 19 15" fill="#203848" stroke="#6fc2dc" stroke-width="1.4"/>
    <path d="M18 28c0-9.5 6-16 14-16s14 6.5 14 16v3l-3 9H21l-3-9z" fill="#2b4252" stroke="#85d2e8" stroke-width="1.6"/>
    <path d="M16 25h32l-2 4H18z" fill="#182a38" stroke="#ffd468" stroke-width="1.1"/>
    <path d="M22 29h8l-1 4h-6zM34 29h8l-1 4h-6z" fill="#78f4ff" opacity=".88"/>
    <path d="M24 38h16l-2 4H26z" fill="#13222e" stroke="#6d92aa" stroke-width="1.2"/>
  </svg>`,
  tech: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="rgba(16,24,34,.8)" stroke="rgba(255,212,102,.38)" stroke-width="1.2"/>
    <path d="M13 58c2-10 9-15 19-15s17 5 19 15" fill="#2b3844" stroke="#e8c36c" stroke-width="1.4"/>
    <path d="M18 28c0-9 6.5-15.5 14-15.5S46 19 46 28v3l-4 9H22l-4-9z" fill="#3a4a58" stroke="#f0d17d" stroke-width="1.6"/>
    <rect x="20" y="25" width="24" height="7.5" rx="3" fill="#172430" stroke="#ffd866" stroke-width="1.4"/>
    <circle cx="27" cy="28.8" r="2.2" fill="#78f4ff"/>
    <circle cx="37" cy="28.8" r="2.2" fill="#ffd866"/>
    <path d="M32 12v6M28 15h8" stroke="#ffd866" stroke-width="1.6"/>
  </svg>`,
  pilot: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="rgba(10,20,36,.82)" stroke="rgba(100,235,255,.42)" stroke-width="1.2"/>
    <path d="M12 58c2-11 9-16 20-16s18 5 20 16" fill="#1a2f46" stroke="#6be8ff" stroke-width="1.4"/>
    <ellipse cx="32" cy="28" rx="14.5" ry="15.5" fill="#213a54" stroke="#8ceeff" stroke-width="1.6"/>
    <path d="M20 25c3-4 21-4 24 0l-2 10c-5 2.5-15 2.5-20 0z" fill="#0d1e2e" stroke="#6df2ff" stroke-width="1.4"/>
    <path d="M22 27.5c4-2 12-2 16 0l-1 3.5c-4-1-10-1-14 0z" fill="#7ef9ff" opacity=".82"/>
    <path d="M26 39h12l-2 6h-8z" fill="#162838" stroke="#7cb4d2" stroke-width="1.2"/>
  </svg>`,
  hero_ally: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="3" y="3" width="58" height="58" rx="5" fill="rgba(10,28,46,.88)" stroke="#70f2ff" stroke-width="1.5"/>
    <polygon points="32,7 55,19 51,48 32,57 13,48 9,19" fill="rgba(78,224,255,.08)" stroke="rgba(112,242,255,.32)" stroke-width="1.1"/>
    <path d="M12 58c2-11 9-16 20-16s18 5 20 16" fill="#183b5c" stroke="#7ef6ff" stroke-width="1.6"/>
    <path d="M22 44l10 7 10-7" fill="none" stroke="#ffe074" stroke-width="2.2"/>
    <path d="M18 28c0-9.5 6-16.5 14-16.5S46 18.5 46 28v4l-5 8H23l-5-8z" fill="#1e4466" stroke="#8df6ff" stroke-width="1.7"/>
    <polygon points="21,26 43,26 39,34 25,34" fill="#6df6ff" opacity=".92"/>
    <polygon points="32,12 34.5,17 29.5,17" fill="#ffe074"/>
  </svg>`,
  hero_soviet: `<svg viewBox="0 0 64 64" aria-hidden="true">
    <rect x="3" y="3" width="58" height="58" rx="5" fill="rgba(34,12,14,.88)" stroke="#ff6c4e" stroke-width="1.5"/>
    <path d="M12 58c2-11 9-16 20-16s18 5 20 16" fill="#461b1c" stroke="#ff7a58" stroke-width="1.6"/>
    <path d="M18 28c0-9.5 6-16 14-16s14 6.5 14 16v5l-5 7H23l-5-7z" fill="#522220" stroke="#ff8e62" stroke-width="1.7"/>
    <path d="M21 26l11 4 11-4v6l-11 4-11-4z" fill="#ff9e42" opacity=".94"/>
    <path d="M14 22l4 4M50 22l-4 4" stroke="#70e8ff" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,
};

export function portraitSvg(key = 'armor') {
  return PORTRAITS[key] || PORTRAITS.armor;
}

const BOSS_LINES = {
  kirov:   ['警告 · 基洛夫重型飞艇压境', '侦测到红军「基洛夫」重型空中堡垒进入战区！立即调集防空火力拦截！'],
  apoc:    ['警告 · 天启突击坦克出击', '红军超重型「天启」四履带坦克已突破防线，切勿让步兵正面硬抗！'],
  carrier: ['最高警告 · 空天航母「陨星」升空', '侦测到敌方巨型「陨星」空天航母！其蜂群无人机极具威胁，优先集火！'],
  titan:   ['警告 · 敌方泰坦机甲登场', '侦测到重型「泰坦」机甲进入战区，注意规避其直线电磁贯穿炮！'],
  gunship: ['警告 · 浮空炮艇「晨曦」逼近', '敌方重型等离子浮空炮艇正在低空压进，建议展开防空阵地！'],
};

export class DramaHUD {
  constructor(renderer) {
    this.renderer = renderer;
    this.commsEl = document.getElementById('evaComms');
    this.portraitEl = document.getElementById('evaPortrait');
    this.callsignEl = document.getElementById('evaCallsign');
    this.focusTagEl = document.getElementById('evaFocusTag');
    this.titleEl = document.getElementById('evaTitle');
    this.textEl = document.getElementById('evaText');
    this.choicesEl = document.getElementById('evaChoices');
    this.bannerEl = document.getElementById('dramaBanner');
    this.bannerTitleEl = document.getElementById('dramaTitle');
    this.bannerSubEl = document.getElementById('dramaSub');
    this.objEl = document.getElementById('campaignObj');
    this.objActEl = document.getElementById('objAct');
    this.objTextEl = document.getElementById('objText');
    this.bonusEl = document.getElementById('campaignBonus');
    this.comboEl = document.getElementById('comboToast');
    this.comboCountEl = document.getElementById('comboCount');
    this.comboLabelEl = document.getElementById('comboLabel');
    this.comboBountyEl = document.getElementById('comboBounty');
    this.hvFeedEl = document.getElementById('hvFeed');
    this._hvItems = [];
    this._evaQueue = [];
    this._bannerQueue = [];
    this.commsTtl = 0;
    this.bannerTtl = 0;
    this.comboTtl = 0;
    this.aceAnnounced = false;
    this._evaFocus = null;
    this.onFocus = null;
    this.onHoverCoord = null;
    if (this.commsEl) {
      this.commsEl.onclick = () => {
        if (!this._evaFocus) return;
        this.onFocus?.(this._evaFocus.x, this._evaFocus.y);
      };
      this.commsEl.onmouseenter = () => {
        if (!this._evaFocus) return;
        this.onHoverCoord?.({ x: this._evaFocus.x, y: this._evaFocus.y, color: this._evaFocus.color || '#ffd866' });
      };
      this.commsEl.onmouseleave = () => {
        this.onHoverCoord?.(null);
      };
    }
    this.reset();
  }

  setRenderer(renderer) {
    this.renderer = renderer;
  }

  destroy() {
    this.reset();
    if (this.commsEl) {
      this.commsEl.onclick = null;
      this.commsEl.onmouseenter = null;
      this.commsEl.onmouseleave = null;
    }
    this.onFocus = null;
    this.onHoverCoord = null;
    this.renderer = null;
  }

  reset() {
    this.commsTtl = 0;
    this.bannerTtl = 0;
    this.comboTtl = 0;
    this.aceAnnounced = false;
    this._evaFocus = null;
    if (this.commsEl) { this.commsEl.hidden = true; this.commsEl.className = ''; }
    if (this.focusTagEl) this.focusTagEl.hidden = true;
    if (this.choicesEl) { this.choicesEl.hidden = true; this.choicesEl.innerHTML = ''; }
    if (this.bannerEl) { this.bannerEl.hidden = true; this.bannerEl.className = ''; }
    if (this.objEl) this.objEl.hidden = true;
    if (this.bonusEl) { this.bonusEl.hidden = true; this.bonusEl.classList.remove('done'); }
    if (this.comboEl) { this.comboEl.hidden = true; this.comboEl.className = ''; }
    this._hvItems = [];
    this._evaQueue = [];
    this._bannerQueue = [];
    if (this.hvFeedEl) { this.hvFeedEl.hidden = true; this.hvFeedEl.innerHTML = ''; }
  }

  pushHvFeed(entry, duration = 5.5) {
    if (!entry || !this.hvFeedEl) return;
    const existing = this._hvItems.find(it => it.key === entry.key && it.ttl > duration - 0.5);
    if (existing) return;
    this._hvItems.unshift({ ...entry, ttl: duration });
    if (this._hvItems.length > 2) this._hvItems.length = 2;
    this._renderHvFeed();
  }

  _renderHvFeed() {
    const el = this.hvFeedEl;
    if (!el) return;
    if (!this._hvItems.length) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const en = isEn();
    el.hidden = false;
    el.innerHTML = '';
    for (const item of this._hvItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hv-pill tone-${item.tone || 'ally'}`;
      const ico = document.createElement('span');
      ico.className = 'hv-ico';
      ico.textContent = item.icon || '⚡';
      const txt = document.createElement('span');
      txt.className = 'hv-txt';
      txt.textContent = en ? (item.textEn || item.text) : (item.textZh || item.text);
      btn.append(ico, txt);
      if (item.focus) {
        const pin = document.createElement('span');
        pin.className = 'hv-pin';
        pin.textContent = '📍';
        btn.append(pin);
        btn.title = en ? 'Click to focus camera' : '点击立即跳转定位';
        btn.onclick = () => this.onFocus?.(item.focus.x, item.focus.y);
        btn.onmouseenter = () => this.onHoverCoord?.({ x: item.focus.x, y: item.focus.y, color: item.focus.color || '#ffd866' });
        btn.onmouseleave = () => this.onHoverCoord?.(null);
      }
      el.append(btn);
    }
  }

  showEva(payload, duration = 6.2) {
    if (!this.commsEl) return;
    const {
      speaker = 'eva',
      callsign = 'EVA · 战术情报中枢',
      callsignEn = null,
      tone = 'ally',
      title = '',
      titleEn = null,
      text = '',
      textEn = null,
      focus = null,
      priority = (tone === 'danger' || tone === 'gold') ? 2 : 1,
    } = payload || {};
    // Queue lower/equal non-critical dialogue behind active comms instead of clobbering or dropping it
    if (this.commsTtl > 1.8) {
      const curPri = this._lastEva?.priority ?? 1;
      if (priority < curPri || (priority <= curPri && priority < 2)) {
        if (priority >= 1 && this._evaQueue.length < 3) this._evaQueue.push({ payload: { ...payload, priority }, duration });
        return;
      }
    }
    this._lastEva = { speaker, callsign, callsignEn, tone, title, titleEn, text, textEn, focus, priority };
    this._evaFocus = (focus && Number.isFinite(focus.x) && Number.isFinite(focus.y)) ? focus : null;
    const en = isEn();
    if (this.portraitEl) this.portraitEl.innerHTML = PORTRAITS[speaker] || (speaker === 'hero' ? PORTRAITS.hero_ally : PORTRAITS.eva);
    if (this.callsignEl) this.callsignEl.textContent = en ? (callsignEn || locText(callsign)) : callsign;
    const cleanMob = s => {
      if (!s || typeof document === 'undefined' || !document.body?.classList?.contains('is-mobile')) return s;
      return String(s)
        .replace(/\s*\[W\]\s*/g, ' ')
        .replace(/点击/g, '轻点')
        .replace(/\bClick\b/g, 'Tap')
        .replace(/\bclick\b/g, 'tap')
        .replace(/\s{2,}/g, ' ')
        .trim();
    };
    if (this.titleEl) this.titleEl.textContent = cleanMob(en ? (titleEn || locText(title)) : title);
    if (this.textEl) this.textEl.textContent = cleanMob(en ? (textEn || locText(text)) : text);
    if (this.focusTagEl) {
      this.focusTagEl.hidden = !this._evaFocus;
      this.focusTagEl.textContent = en ? '📍 FOCUS' : '📍 定位';
    }
    this.commsEl.className = `tone-${tone} show${this._evaFocus ? ' can-focus' : ''}`;
    this.commsEl.hidden = false;
    this.commsTtl = duration;
  }

  showBanner(level, title, sub = '', duration = 4.2, enPair = null) {
    if (!this.bannerEl) return;
    const pri = (level === 'danger' || level === 'gold') ? 2 : 1;
    const curPri = this._lastBanner?.pri ?? 1;
    if (this.bannerTtl > 1.6 && pri < curPri) {
      if (this._bannerQueue.length < 3) this._bannerQueue.push({ level, title, sub, duration, enPair });
      return;
    }
    this._lastBanner = { level, title, sub, pri, titleEn: enPair?.titleEn || null, subEn: enPair?.subEn || null };
    const en = isEn();
    const cleanMob = s => {
      if (!s || typeof document === 'undefined' || !document.body?.classList?.contains('is-mobile')) return s;
      return String(s)
        .replace(/\s*\[W\]\s*/g, ' ')
        .replace(/点击/g, '轻点')
        .replace(/\bClick\b/g, 'Tap')
        .replace(/\bclick\b/g, 'tap')
        .replace(/\s{2,}/g, ' ')
        .trim();
    };
    if (this.bannerTitleEl) this.bannerTitleEl.textContent = cleanMob(en ? (this._lastBanner.titleEn || locText(title)) : title);
    if (this.bannerSubEl) this.bannerSubEl.textContent = cleanMob(en ? (this._lastBanner.subEn || locText(sub)) : sub);
    this.bannerEl.className = `lvl-${level} show`;
    this.bannerEl.hidden = false;
    this.bannerTtl = duration;
  }

  showCombo(count, label, bounty, tier = 1) {
    if (!this.comboEl) return;
    this._lastCombo = { count, label, bounty, tier };
    if (this.comboCountEl) this.comboCountEl.textContent = `×${count}`;
    if (this.comboLabelEl) this.comboLabelEl.textContent = locText(label);
    if (this.comboBountyEl) this.comboBountyEl.textContent = `+$${bounty}`;
    this.comboEl.className = `tier-${Math.min(5, tier)} show`;
    this.comboEl.hidden = false;
    this.comboTtl = 3.2;
  }

  setObjective(act, name, stage, total, text, bonusText = null, bonusDone = false) {
    if (!this.objEl || !act || !text) return;
    this._lastObj = { act, name, stage, total, text, bonusText, bonusDone };
    if (this.objActEl) this.objActEl.textContent = `${locText(act)} · ${locText(name)} (${stage}/${total})`;
    if (this.objTextEl) this.objTextEl.textContent = locText(text);
    this.objEl.hidden = false;
    if (this.bonusEl && bonusText) {
      this.bonusEl.textContent = locText(bonusText);
      this.bonusEl.classList.toggle('done', !!bonusDone);
      this.bonusEl.hidden = false;
    }
  }

  // V56 局内中英切换时即时重译正在显示的 EVA 电台、横幅、连杀条与战役目标，杜绝零星汉字残留
  refreshLanguage() {
    const cleanMob = s => {
      if (typeof document === 'undefined' || !document.body?.classList?.contains('is-mobile') || typeof s !== 'string') return s;
      return isEn()
        ? s.replace(/right-click/gi, 'tap').replace(/left-click/gi, 'tap').replace(/\bclick\b/gi, 'tap').replace(/\s*\[[A-Z`]+\]/g, '')
        : s.replace(/按\s*\[?W\]?\s*/g, '点底部「大招」').replace(/右键|左键/g, '轻点').replace(/点击/g, '轻点');
    };
    if (this._lastEva && this.commsEl && !this.commsEl.hidden) {
      const e = this._lastEva, en = isEn();
      if (this.callsignEl) this.callsignEl.textContent = en ? (e.callsignEn || locText(e.callsign)) : e.callsign;
      if (this.titleEl) this.titleEl.textContent = cleanMob(en ? (e.titleEn || locText(e.title)) : e.title);
      if (this.textEl) this.textEl.textContent = cleanMob(en ? (e.textEn || locText(e.text)) : e.text);
      if (this.focusTagEl && !this.focusTagEl.hidden) this.focusTagEl.textContent = en ? '📍 FOCUS' : '📍 定位';
    }
    if (this._lastBanner && this.bannerEl && !this.bannerEl.hidden) {
      const b = this._lastBanner, en = isEn();
      if (this.bannerTitleEl) this.bannerTitleEl.textContent = cleanMob(en ? (b.titleEn || locText(b.title)) : b.title);
      if (this.bannerSubEl) this.bannerSubEl.textContent = cleanMob(en ? (b.subEn || locText(b.sub)) : b.sub);
    }
    if (this._lastCombo && this.comboEl && !this.comboEl.hidden && this.comboLabelEl) {
      this.comboLabelEl.textContent = locText(this._lastCombo.label);
    }
    if (this._lastObj && this.objEl && !this.objEl.hidden) {
      const o = this._lastObj;
      if (this.objActEl) this.objActEl.textContent = `${locText(o.act)} · ${locText(o.name)} (${o.stage}/${o.total})`;
      if (this.objTextEl) this.objTextEl.textContent = locText(o.text);
      if (this.bonusEl && o.bonusText) this.bonusEl.textContent = locText(o.bonusText);
    }
    if (this._hvItems?.length) this._renderHvFeed();
  }

  // V209: 严格战争迷雾校验（未探明黑雾中的敌方事件绝不暴露跳转坐标）
  _safeEventFocus(world, e, color = '#ffd866', requireVisible = false) {
    if (!Number.isFinite(e?.x) || !Number.isFinite(e?.y)) return null;
    if (!world || hasFullVision(world)) return { x: e.x, y: e.y, color };
    if (e.side && world.allied(world.localSide, e.side)) return { x: e.x, y: e.y, color };
    const tx = Math.floor(e.x), ty = Math.floor(e.y);
    if (!world.inBounds(tx, ty)) return null;
    const f = world.fog[world.idx(tx, ty)];
    if (requireVisible ? f === 2 : f >= 1) return { x: e.x, y: e.y, color };
    return null;
  }

  consumeEvents(events, world) {
    if (!events?.length) return;
    const en = isEn();
    for (const e of events) {
      if (e.type === 'hvKill' || e.type === 'hijack' || e.type === 'bridgeCollapse' || e.type === 'bridgeRepair' || e.type === 'doctrineProtocol') {
        const hv = formatHvFeedEntry(e, world, en);
        if (hv) this.pushHvFeed(hv);
      }
      if (e.type === 'eva') {
        const focus = this._safeEventFocus(world, e, '#6df6ff');
        this.showEva(focus ? { ...e, focus } : e);
      } else if (e.type === 'characterComms') {
        const onboardEl = typeof document !== 'undefined' ? document.getElementById('onboardCard') : null;
        const earlyOnboard = !!(onboardEl && !onboardEl.hidden && !world?.campaignState && (world?.tickCount || 0) < 15 * 30);
        const focus = this._safeEventFocus(world, e, e.tone === 'danger' ? '#ff6c52' : '#6df6ff');
        this.showEva({
          speaker: e.speaker || 'armor',
          callsign: e.callsignZh,
          callsignEn: e.callsignEn,
          tone: e.tone || 'ally',
          title: e.titleZh,
          titleEn: e.titleEn,
          text: e.lineZh,
          textEn: e.lineEn,
          focus,
          ...(e.priority != null ? { priority: e.priority } : {}),
        }, earlyOnboard ? 3.8 : 6.8);
      } else if (e.type === 'doctrineProtocol' && e.side === world?.humanSide) {
        const spec = Object.values(DOCTRINE_PROTOCOLS).find(p => p.id === e.protocol);
        if (spec) {
          this.showBanner('gold',
            `${spec.icon} ${spec.nameZh} · 战地协议激活！`,
            spec.descZh, 3.0,
            { titleEn: `${spec.icon} ${spec.nameEn.toUpperCase()} · ACTIVE!`, subEn: spec.descEn });
        }
      } else if (e.type === 'dramaBanner') {
        const enPair = (e.titleEn || e.subEn) ? { titleEn: e.titleEn, subEn: e.subEn } : null;
        this.showBanner(e.level || 'info', e.title, e.sub, e.duration || 4.2, enPair);
      } else if (e.type === 'objective') {
        this.setObjective(e.act, e.name, e.stage, e.total, e.text, e.bonusText, e.bonusDone);
      } else if (e.type === 'combo') {
        this.showCombo(e.count, e.label, e.bounty, e.tier);
      } else if (e.type === 'weatherShift') {
        if (e.tod) this.renderer?.setTimeOfDay?.(e.tod);
        if (e.weather) this.renderer?.setWeather?.(e.weather);
        if (e.lightning && this.renderer?.scenic) {
          const cx = this.renderer.cam?.x ?? 48, cy = this.renderer.cam?.y ?? 48;
          this.renderer.scenic.triggerLightning(cx + 3, cy - 3);
        }
      } else if (e.type === 'bossAlert') {
        const line = locBossLine(e.unitType, BOSS_LINES[e.unitType]);
        if (line) {
          const focus = this._safeEventFocus(world, e, '#ff5e4a', true);
          this.showBanner('danger', line[0], isEn() ? 'High-threat dreadnought detected · Deploy countermeasures!' : '战区高威胁目标现身 · 请立即部署反制力量', 4.6);
          this.showEva({ speaker: 'eva', callsign: isEn() ? 'EVA · CRITICAL ALERT' : 'EVA · 最高战术警报', tone: 'danger', title: line[0], text: line[1], focus }, 5.6);
          if (focus) this.renderer?.triggerShockwaveAt?.(e.x, 1.0, e.y, 0.72, 0.03);
          if (this.renderer?.scenic && this.renderer.scenic.weather === 'rain') {
            this.renderer.scenic.triggerLightning(e.x, e.y);
          }
        }
      } else if (e.type === 'promote' && e.level >= 2 && e.side === world?.humanSide) {
        const nameZh = UNITS[e.unitType]?.name || '作战单位';
        const nameEn = locItemName(e.unitType, nameZh, true);
        const focus = this._safeEventFocus(world, e, '#ffd866');
        this.showBanner('gold',
          `★ 王牌授勋 · ${nameZh} 晋升 Lv3 精英`,
          '解锁赤金强化火力、暴击穿透与贴地王牌光环！', 4.2,
          { titleEn: `★ ACE PROMOTION · ${nameEn} LV3 ELITE`, subEn: 'Unlocked golden firepower boost, critical penetration & Ace halo!' });
        if (!this.aceAnnounced) {
          this.aceAnnounced = true;
          this.showEva({
            speaker: 'eva', callsign: 'EVA · 荣誉授勋频道', callsignEn: 'EVA · CITATION', tone: 'gold',
            title: '首位 Lv3 精英王牌诞生', titleEn: 'First Lv3 Elite Ace Promoted',
            text: `${nameZh} 在激战中晋升为最高级 Lv3 精英王牌！火力弹道全面强化并获得地面金环标识。`,
            textEn: `${nameEn} reached Lv3 Elite Ace rank with upgraded firepower and golden chevron halo.`,
            focus,
          }, 5.4);
        }
      } else if (e.type === 'cameraFocus') {
        this.renderer?.focusTarget?.(e.x, e.y, e.dur || 2.2);
      } else if (e.type === 'bossPhase') {
        const en = isEn();
        const uName = locItemName(e.unitType, UNITS[e.unitType]?.name || (en ? 'Flagship' : '敌方旗舰'));
        this.renderer?.focusTarget?.(e.x, e.y, 2.0);
        this.renderer?.triggerShockwaveAt?.(e.x, 1.0, e.y, 0.95, 0.04);
        this.showBanner('danger',
          en ? `☠ BOSS PHASE 2 · ${uName} OVERDRIVE!` : `☠ 旗舰二阶段觉醒 · ${uName} 过载狂暴！`,
          en ? 'Emergency shield online! Watch red telegraph zones — dodge or EMP interrupt!' : '过载护盾激活！留意地面红色蓄力预警圈，散兵躲避或 EMP 打断！', 4.8);
        this.showEva({
          speaker: 'hero_soviet',
          callsign: en ? 'VOLKOV · OVERDRIVE PROTOCOL' : '沃尔科夫 · 二阶段过载协议',
          tone: 'danger',
          title: en ? 'Maximum Power — Shatter Their Line!' : '反应堆全功率过载！',
          text: en ? `${uName} has entered Phase 2 Overdrive! Dodge its ground telegraph or stun it to shatter armor!`
            : `旗舰${uName}已激活应急护盾与蓄力饱和打击！立即散兵躲避红圈，或用 EMP/磁暴强行打断破甲！`,
          focus: this._safeEventFocus(world, e, '#ff5e4a', true),
        }, 6.2);
      } else if (e.type === 'bossInterrupt') {
        const en = isEn();
        this.showBanner('info',
          en ? '⚡ CHARGE INTERRUPTED · ARMOR SHRED ×2!' : '⚡ 蓄力成功打断 · 敌旗舰破甲 ×2！',
          en ? 'Boss strike canceled — +20% damage window open! Focus fire now!' : '致命蓄力已瘫痪瓦解！全军趁 +20% 易伤窗口集火秒杀！', 3.6);
      } else if (e.type === 'doctrineShift') {
        const en = isEn();
        const isGuard = e.doctrine === 'guardian';
        this.showBanner(isGuard ? 'info' : 'gold',
          isGuard
            ? (en ? '🛡 DOCTRINE · GUARDIAN OF DAWN' : '🛡 指挥官路线 · 仁帅护民确立')
            : (en ? '⚔ DOCTRINE · IRON DOMINANCE' : '⚔ 指挥官路线 · 铁腕强攻确立'),
          en ? `Recorded in campaign dossier: ${e.labelEn}` : `已写入跨幕战役档案：${e.labelZh}（将影响后续增援与终局结局）`, 4.0);
      } else if (e.type === 'superLaunch') {
        const isEnemy = Boolean(e.side && world && world.hostile(world.humanSide, e.side));
        this.showBanner(isEnemy ? 'danger' : 'info',
          isEnemy ? (isEn() ? '⚠ ALERT · ENEMY SUPERWEAPON LAUNCHED!' : '⚠ 最高警报 · 敌方超级武器发射！')
            : (isEn() ? '✦ ORBITAL SUPERWEAPON LOCKED!' : '✦ 我方超级武器轨道锁定！'),
          isEnemy ? (isEn() ? 'Scatter forces immediately to evade blast impact!' : '立即分散部队避开落点冲击波！')
            : (isEn() ? 'Catastrophic orbital strike inbound on target coordinates!' : '毁灭性打击即将降临目标坐标！'), 4.2);
      }
    }
  }

  update(dt) {
    if (this.commsTtl > 0) {
      this.commsTtl -= dt;
      if (this.commsTtl <= 0) {
        if (this._evaQueue.length) {
          const next = this._evaQueue.shift();
          this.showEva(next.payload, next.duration);
        } else if (this.commsEl) {
          this.commsEl.classList.remove('show', 'can-focus');
          this.commsEl.hidden = true;
          if (this._evaFocus) {
            this._evaFocus = null;
            this.onHoverCoord?.(null);
          }
        }
      }
    }
    if (this.bannerTtl > 0) {
      this.bannerTtl -= dt;
      if (this.bannerTtl <= 0) {
        if (this._bannerQueue.length) {
          const next = this._bannerQueue.shift();
          this.showBanner(next.level, next.title, next.sub, next.duration, next.enPair);
        } else if (this.bannerEl) {
          this.bannerEl.classList.remove('show');
          this.bannerEl.hidden = true;
        }
      }
    }
    if (this.comboTtl > 0) {
      this.comboTtl -= dt;
      if (this.comboTtl <= 0 && this.comboEl) {
        this.comboEl.classList.remove('show');
        this.comboEl.hidden = true;
      }
    }
    if (this._hvItems?.length) {
      let dirty = false;
      for (let i = this._hvItems.length - 1; i >= 0; i--) {
        this._hvItems[i].ttl -= dt;
        if (this._hvItems[i].ttl <= 0) {
          this._hvItems.splice(i, 1);
          dirty = true;
        }
      }
      if (dirty) {
        this._renderHvFeed();
        if (!this._hvItems.length) this.onHoverCoord?.(null);
      }
    }
  }
}
