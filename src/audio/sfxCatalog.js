// V54 商业级 CC0 实录与多层母带音效目录（纯数据模块，零 DOM 依赖）
// 全部音效由 scripts/build-sfx-pack.mjs 经 CC0 1.0 实录分层混音 + ffmpeg 母带链离线压制到 assets/sfx/<id>.mp3

export const SFX_CLIPS = {
  // ---------- 武器实录分层库（叠加随机变调防机械重复） ----------
  wpn_mg:           { cat: 'weapon', gain: 0.72, rateSpread: 0.08, prewarm: true },
  wpn_cannon:       { cat: 'weapon', gain: 0.92, rateSpread: 0.07, prewarm: true },
  wpn_heavy_cannon: { cat: 'weapon', gain: 0.98, rateSpread: 0.06, prewarm: true },
  wpn_sniper:       { cat: 'weapon', gain: 0.94, rateSpread: 0.05, prewarm: true },
  wpn_rocket:       { cat: 'weapon', gain: 0.85, rateSpread: 0.07, prewarm: true },
  wpn_railgun:      { cat: 'weapon', gain: 0.96, rateSpread: 0.04, prewarm: true },
  wpn_tesla:        { cat: 'weapon', gain: 0.86, rateSpread: 0.08, prewarm: true },
  wpn_plasma:       { cat: 'weapon', gain: 0.80, rateSpread: 0.08, prewarm: true },
  wpn_laser:        { cat: 'weapon', gain: 0.74, rateSpread: 0.06, prewarm: true },
  wpn_flame:        { cat: 'weapon', gain: 0.78, rateSpread: 0.09, prewarm: false },

  // ---------- 多级爆炸与分材质受击 ----------
  boom_small:       { cat: 'boom',   gain: 0.86, rateSpread: 0.09, prewarm: true },
  boom_med:         { cat: 'boom',   gain: 0.96, rateSpread: 0.07, prewarm: true },
  boom_big:         { cat: 'boom',   gain: 1.05, rateSpread: 0.06, prewarm: true },
  boom_nuke:        { cat: 'boom',   gain: 1.15, rateSpread: 0.03, prewarm: false },
  hit_ricochet1:    { cat: 'impact', gain: 0.68, rateSpread: 0.10, prewarm: true },
  hit_ricochet2:    { cat: 'impact', gain: 0.68, rateSpread: 0.10, prewarm: true },
  hit_metal:        { cat: 'impact', gain: 0.74, rateSpread: 0.10, prewarm: true },
  hit_debris:       { cat: 'impact', gain: 0.80, rateSpread: 0.09, prewarm: true },
  hit_shield:       { cat: 'impact', gain: 0.72, rateSpread: 0.07, prewarm: false },
  kill_confirm:     { cat: 'ui',     gain: 0.56, rateSpread: 0.03, prewarm: true },

  // ---------- 活体世界自然与机械拟音（零电子蜂鸣感！） ----------
  foley_leaf:       { cat: 'foley',  gain: 0.78, rateSpread: 0.12, prewarm: true },
  foley_bird:       { cat: 'foley',  gain: 0.74, rateSpread: 0.10, prewarm: true },
  foley_water:      { cat: 'foley',  gain: 0.88, rateSpread: 0.10, prewarm: true },
  foley_crystal:    { cat: 'foley',  gain: 0.72, rateSpread: 0.08, prewarm: true },
  foley_metal:      { cat: 'foley',  gain: 0.78, rateSpread: 0.10, prewarm: true },
  foley_electric:   { cat: 'foley',  gain: 0.76, rateSpread: 0.10, prewarm: false },
  foley_steam:      { cat: 'foley',  gain: 0.72, rateSpread: 0.08, prewarm: true },
  foley_mech:       { cat: 'foley',  gain: 0.70, rateSpread: 0.07, prewarm: true },
  foley_radio:      { cat: 'foley',  gain: 0.52, rateSpread: 0.05, prewarm: true },
  foley_thunder:    { cat: 'foley',  gain: 1.05, rateSpread: 0.06, prewarm: false },
  foley_cheer:      { cat: 'foley',  gain: 0.70, rateSpread: 0.05, prewarm: false },

  // ---------- 军工交互 UI 与史诗号角 ----------
  ui_click:         { cat: 'ui',     gain: 0.58, rateSpread: 0.04, prewarm: true },
  ui_coin:          { cat: 'ui',     gain: 0.62, rateSpread: 0.05, prewarm: true },
  ui_alarm:         { cat: 'ui',     gain: 0.66, rateSpread: 0.02, prewarm: false },
  ui_horn:          { cat: 'ui',     gain: 0.78, rateSpread: 0.02, prewarm: false },

  // ---------- 动态配乐真鼓组实录采样（彻底告别 8-bit 电子小游戏鼓点！） ----------
  drum_kick:        { cat: 'music',  gain: 0.82, rateSpread: 0.02, prewarm: true },
  drum_snare:       { cat: 'music',  gain: 0.72, rateSpread: 0.03, prewarm: true },
  drum_hat:         { cat: 'music',  gain: 0.42, rateSpread: 0.05, prewarm: true },
  drum_crash:       { cat: 'music',  gain: 0.52, rateSpread: 0.03, prewarm: true },
  drum_tom:         { cat: 'music',  gain: 0.80, rateSpread: 0.04, prewarm: true },
};

export const SFX_CLIP_IDS = Object.keys(SFX_CLIPS);
export const PREWARM_SFX_IDS = SFX_CLIP_IDS.filter(id => SFX_CLIPS[id].prewarm);
