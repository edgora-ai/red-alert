# Third-Party Assets & Licensing

All external assets bundled in this repository are **100% commercially usable** and packaged locally for zero-CDN offline operation.

## Scanned PBR Terrain Textures — CC0 1.0 Public Domain
Source: [Poly Haven](https://polyhaven.com/textures) (License: CC0 1.0 Universal — no attribution required, commercial use permitted).
- `assets/textures/terrain/grass_{diff,nor,rough}.jpg` — `sparse_grass` (resized to 512×512)
- `assets/textures/terrain/dirt_{diff,nor,rough}.jpg` — `brown_mud_rocks_01` (resized to 512×512)
- `assets/textures/terrain/rock_{diff,nor,rough}.jpg` — `cliff_side` (resized to 512×512)
- `assets/textures/terrain/concrete_{diff,nor,rough}.jpg` — `concrete_floor_01` (resized to 512×512)

## Typography — SIL Open Font License 1.1 (OFL)
Source: [Google Fonts — Chakra Petch](https://fonts.google.com/specimen/Chakra+Petch) (Copyright 2018 Cadson Demak, SIL OFL 1.1).
- `assets/fonts/chakra-petch-600.woff2`
- `assets/fonts/chakra-petch-700.woff2`

## Engine & Loaders — MIT License
Source: [Three.js r160](https://github.com/mrdoob/three.js) (MIT License).
- `vendor/three.module.min.js`
- `vendor/three-addons/GLTFLoader.js`
- `vendor/three-addons/BufferGeometryUtils.js`

## Bilingual Neural Voiceover Pack — Locally Mastered Offline Audio
Generated via [`scripts/gen-vo.mjs`](../scripts/gen-vo.mjs) using Microsoft Edge Neural TTS actors (`zh-CN-XiaoyiNeural`, `zh-CN-YunxiNeural`, `zh-CN-YunyangNeural`, `zh-CN-YunjianNeural`, `en-US-JennyNeural`, `en-US-GuyNeural`, `en-GB-RyanNeural`, `en-US-ChristopherNeural`) mastered through custom EVA holographic / tactical helmet radio / heavy armored cockpit DSP chains into compact 22.05 kHz mono 32 kbps MP3 clips:
- `assets/vo/zh/*.mp3` (50 Chinese EVA, unit radio, living crew & poke Easter-egg voiceovers)
- `assets/vo/en/*.mp3` (50 English EVA, unit radio, living crew & poke Easter-egg voiceovers)
- `assets/vo/manifest.json`

## Studio Foley, Weapons, Explosions & Drum Kit — CC0 1.0 Public Domain
Curated and 2-pass true-peak mastered via [`scripts/build-sfx-pack.mjs`](../scripts/build-sfx-pack.mjs) from verified CC0 1.0 Public Domain audio libraries ([Robj1925/free-sfx-library](https://github.com/Robj1925/free-sfx-library): Warfork CC0 weapons & impacts, Kenney Impact/Sci-Fi Audio, Stargate Sample Pack / Fugue State Audio / Freesound CC0 drum kits, Wyzowl SFX-Kit, Soundza SoundKit, PlinkFX nature/foley, 40-CC0 Water Splash & 100-CC0 Wood/Metal SFX):
- `assets/sfx/*.mp3` (40 mastered studio SFX, foley & drum-kit clips, ~211 KB total)
- `assets/sfx/manifest.json`
