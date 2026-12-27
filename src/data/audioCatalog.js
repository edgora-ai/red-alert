// L3 Red Alert Audio Catalog — Leaf Module Shared by Audio Mixer & Synth Banks
// Breaks circular dependency between `src/audio/audio.js` and `src/audio/audioSynth.js`.

export const WEAPON_SOUND_KEYS = [
  'mg', 'rpg', 'cannon', 'hcannon', 'aamissile', 'cruise',
  'beam', 'pods', 'laserT', 'samW', 'railW', 'mlrsW',
  'reaperW', 'sniperW', 'titanW', 'teslaW', 'prismW', 'prismTowerW', 'mirageW',
  'kirovW', 'apocW', 'ray', 'plasmaW', 'droneW', 'vanguardW', 'volkovW',
  'flameW', 'hoverMg', 'teslaInfW', 'droneClaw',
];

export const MUSIC_THEMES = {
  allied: {
    id: 'allied',
    baseBpm: 98,
    boostBpm: 20,
    roots: [55.0, 43.65, 65.41, 49.0],
    minorBars: [true, false, false, false],
    perc: 'electro',
    bassLp: 420,
    leadType: 'triangle',
    melody: [
      0, -1, -1, 2, 3, -1, 2, -1, 0, -1, -1, -1, -1, -1, 4, -1,
      3, -1, -1, 2, 3, -1, 5, -1, 4, -1, 3, -1, 2, -1, -1, -1,
      0, -1, -1, 2, 3, -1, 2, -1, 5, -1, -1, 4, 3, -1, 2, -1,
      1, -1, 2, -1, 3, -1, -1, -1, 2, -1, 1, -1, 0, -1, -1, -1,
    ],
  },
  soviet: {
    id: 'soviet',
    baseBpm: 92,
    boostBpm: 18,
    roots: [41.20, 43.65, 49.0, 43.65],
    minorBars: [true, false, false, true],
    perc: 'industrial',
    bassLp: 310,
    leadType: 'sawtooth',
    melody: [
      0, -1, 0, -1, 1, -1, 4, -1, 5, -1, 4, -1, 1, -1, 0, -1,
      0, -1, 0, -1, 7, -1, 5, -1, 4, -1, 1, -1, 0, -1, -1, -1,
      5, -1, 4, -1, 1, -1, 0, -1, 7, -1, 8, -1, 7, -1, 5, -1,
      4, -1, 1, -1, 0, -1, -1, 1, 0, -1, -1, -1, -1, -1, -1, -1,
    ],
  },
  boss: {
    id: 'boss',
    baseBpm: 114,
    boostBpm: 20,
    roots: [36.71, 46.25, 49.0, 55.0],
    minorBars: [true, false, true, false],
    perc: 'overdrive',
    bassLp: 520,
    leadType: 'sawtooth',
    melody: [
      0, -1, 3, -1, 7, -1, 5, -1, 3, -1, 7, -1, 10, -1, 7, -1,
      12, -1, 10, -1, 7, -1, 8, -1, 7, -1, 5, -1, 3, -1, -1, -1,
      0, 3, 7, -1, 10, -1, 12, -1, 15, -1, 12, -1, 10, -1, 7, -1,
      8, -1, 7, -1, 5, -1, 4, -1, 7, -1, 4, -1, 0, -1, -1, -1,
    ],
  },
};

export const BIOME_REVERB = {
  standard: 0.48,
  river: 0.56,
  maze: 0.78,
  plains: 0.34,
  urban: 0.66,
  arctic: 0.72,
};
