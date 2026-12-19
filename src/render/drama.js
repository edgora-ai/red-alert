// PR #12 战场戏剧演出控制器：EVA 全息战术通讯窗 + 高光警报横幅 + 战役目标追踪条
// 自动响应全模式高光事件（Boss 首现红警、首个 Lv3 王牌授勋、超武锁定、战役剧情播报与天象骤变）

import { UNITS } from '../config.js';
import { isEn, locBossLine, locItemName, locText } from '../i18n.js';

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
};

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
    this.titleEl = document.getElementById('evaTitle');
    this.textEl = document.getElementById('evaText');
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
    this.commsTtl = 0;
    this.bannerTtl = 0;
    this.comboTtl = 0;
    this.aceAnnounced = false;
    this.reset();
  }

  setRenderer(renderer) {
    this.renderer = renderer;
  }

  reset() {
    this.commsTtl = 0;
    this.bannerTtl = 0;
    this.comboTtl = 0;
    this.aceAnnounced = false;
    if (this.commsEl) { this.commsEl.hidden = true; this.commsEl.className = ''; }
    if (this.bannerEl) { this.bannerEl.hidden = true; this.bannerEl.className = ''; }
    if (this.objEl) this.objEl.hidden = true;
    if (this.bonusEl) { this.bonusEl.hidden = true; this.bonusEl.classList.remove('done'); }
    if (this.comboEl) { this.comboEl.hidden = true; this.comboEl.className = ''; }
  }

  showEva({ speaker = 'eva', callsign = 'EVA · 战术情报中枢', tone = 'ally', title = '', text = '' }, duration = 6.2) {
    if (!this.commsEl) return;
    if (this.portraitEl) this.portraitEl.innerHTML = PORTRAITS[speaker] || PORTRAITS.eva;
    if (this.callsignEl) this.callsignEl.textContent = locText(callsign);
    if (this.titleEl) this.titleEl.textContent = locText(title);
    if (this.textEl) this.textEl.textContent = locText(text);
    this.commsEl.className = `tone-${tone} show`;
    this.commsEl.hidden = false;
    this.commsTtl = duration;
  }

  showBanner(level, title, sub = '', duration = 4.2) {
    if (!this.bannerEl) return;
    if (this.bannerTitleEl) this.bannerTitleEl.textContent = locText(title);
    if (this.bannerSubEl) this.bannerSubEl.textContent = locText(sub);
    this.bannerEl.className = `lvl-${level} show`;
    this.bannerEl.hidden = false;
    this.bannerTtl = duration;
  }

  showCombo(count, label, bounty, tier = 1) {
    if (!this.comboEl) return;
    if (this.comboCountEl) this.comboCountEl.textContent = `×${count}`;
    if (this.comboLabelEl) this.comboLabelEl.textContent = locText(label);
    if (this.comboBountyEl) this.comboBountyEl.textContent = `+$${bounty}`;
    this.comboEl.className = `tier-${Math.min(5, tier)} show`;
    this.comboEl.hidden = false;
    this.comboTtl = 3.2;
  }

  setObjective(act, name, stage, total, text, bonusText = null, bonusDone = false) {
    if (!this.objEl) return;
    if (this.objActEl) this.objActEl.textContent = `${locText(act)} · ${locText(name)} (${stage}/${total})`;
    if (this.objTextEl) this.objTextEl.textContent = locText(text);
    this.objEl.hidden = false;
    if (this.bonusEl && bonusText) {
      this.bonusEl.textContent = locText(bonusText);
      this.bonusEl.classList.toggle('done', !!bonusDone);
      this.bonusEl.hidden = false;
    }
  }

  consumeEvents(events, world) {
    if (!events?.length) return;
    for (const e of events) {
      if (e.type === 'eva') {
        this.showEva(e);
      } else if (e.type === 'dramaBanner') {
        this.showBanner(e.level || 'info', e.title, e.sub);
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
          this.showBanner('danger', line[0], isEn() ? 'High-threat dreadnought detected · Deploy countermeasures!' : '战区高威胁目标现身 · 请立即部署反制力量', 4.6);
          this.showEva({ speaker: 'eva', callsign: isEn() ? 'EVA · CRITICAL ALERT' : 'EVA · 最高战术警报', tone: 'danger', title: line[0], text: line[1] }, 5.6);
          if (this.renderer?.scenic && this.renderer.scenic.weather === 'rain') {
            this.renderer.scenic.triggerLightning(e.x, e.y);
          }
        }
      } else if (e.type === 'promote' && e.level >= 2 && e.side === world?.humanSide) {
        const name = locItemName(e.unitType, UNITS[e.unitType]?.name || (isEn() ? 'Combat Unit' : '作战单位'));
        this.showBanner('gold',
          isEn() ? `★ ACE PROMOTION · ${name} LV3 ELITE` : `★ 王牌授勋 · ${name} 晋升 Lv3 精英`,
          isEn() ? 'Unlocked golden firepower boost, critical penetration & Ace halo!' : '解锁赤金强化火力、暴击穿透与贴地王牌光环！', 4.2);
        if (!this.aceAnnounced) {
          this.aceAnnounced = true;
          this.showEva({
            speaker: 'eva', callsign: isEn() ? 'EVA · CITATION' : 'EVA · 荣誉授勋频道', tone: 'gold',
            title: isEn() ? 'First Lv3 Elite Ace Promoted' : '首位 Lv3 精英王牌诞生',
            text: isEn() ? `${name} reached Lv3 Elite Ace rank with upgraded firepower and golden chevron halo.`
              : `${name} 在激战中晋升为最高级 Lv3 精英王牌！火力弹道全面强化并获得地面金环标识。`,
          }, 5.4);
        }
      } else if (e.type === 'superLaunch') {
        const isEnemy = world && world.hostile(world.humanSide, e.side);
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
      if (this.commsTtl <= 0 && this.commsEl) {
        this.commsEl.classList.remove('show');
        this.commsEl.hidden = true;
      }
    }
    if (this.bannerTtl > 0) {
      this.bannerTtl -= dt;
      if (this.bannerTtl <= 0 && this.bannerEl) {
        this.bannerEl.classList.remove('show');
        this.bannerEl.hidden = true;
      }
    }
    if (this.comboTtl > 0) {
      this.comboTtl -= dt;
      if (this.comboTtl <= 0 && this.comboEl) {
        this.comboEl.classList.remove('show');
        this.comboEl.hidden = true;
      }
    }
  }
}
