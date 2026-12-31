// L4 Animated Dual-Host Broadcast Anchor Avatars (Pure SVG + Real-Time WebAudio RMS Lip-Sync & Mood Expressions)
// Zero external dependencies, zero Three.js (ARCH-6 compliant).
// Replaces static emoji icons with expressive cartoon esports commentators:
//   - 老孙 (`lead`): Veteran RTS tactician with studio mic headset, sharp brows & warm amber rim light
//   - 阿岚 (`cohost`): Razor-sharp analyst with cyber-cyan visor headset & playful smirk
//   - 蓝/红指挥官 (`blue`/`red`): Tactical battlefield comms officer portraits

function buildEyePaths(speaker, mood) {
  if (mood === 'karma' || mood === 'roast') {
    // Playful squinting laugh / smirk eyes (^ ^ or half-lidded)
    return speaker === 'cohost'
      ? '<path d="M18 25 Q22 21 26 25" fill="none" stroke="#102030" stroke-width="2.2" stroke-linecap="round"/><path d="M34 25 Q38 21 42 25" fill="none" stroke="#102030" stroke-width="2.2" stroke-linecap="round"/>'
      : '<path d="M18 24 L26 25.5" stroke="#102030" stroke-width="2.3" stroke-linecap="round"/><path d="M34 25.5 L42 24" stroke="#102030" stroke-width="2.3" stroke-linecap="round"/><circle cx="22" cy="27" r="1.7" fill="#102030"/><circle cx="38" cy="27" r="1.7" fill="#102030"/>';
  }
  if (mood === 'hype' || mood === 'epic') {
    // Fired-up focused eyes with bright highlights & angled brows
    return '<path d="M17 21 L26 23" stroke="#102030" stroke-width="2.1" stroke-linecap="round"/><path d="M43 21 L34 23" stroke="#102030" stroke-width="2.1" stroke-linecap="round"/>'
      + '<ellipse cx="22" cy="26.5" rx="2.5" ry="2.8" fill="#102030"/><ellipse cx="38" cy="26.5" rx="2.5" ry="2.8" fill="#102030"/>'
      + '<circle cx="23" cy="25.5" r="0.9" fill="#ffffff"/><circle cx="39" cy="25.5" r="0.9" fill="#ffffff"/>';
  }
  if (mood === 'vip') {
    // Warm smiling eyes + star sparkle
    return '<path d="M18.5 26.5 Q22 22.5 25.5 26.5" fill="none" stroke="#102030" stroke-width="2.2" stroke-linecap="round"/>'
      + '<path d="M34.5 26.5 Q38 22.5 41.5 26.5" fill="none" stroke="#102030" stroke-width="2.2" stroke-linecap="round"/>'
      + '<circle cx="15" cy="18" r="1.3" fill="#ffe16b"/><circle cx="45" cy="18" r="1.3" fill="#ffe16b"/>';
  }
  // Calm default eyes (with blink class toggleable!)
  return '<path d="M18 22 Q22 20.5 26 22" fill="none" stroke="#102030" stroke-width="1.6" stroke-linecap="round"/>'
    + '<path d="M34 22 Q38 20.5 42 22" fill="none" stroke="#102030" stroke-width="1.6" stroke-linecap="round"/>'
    + '<ellipse class="av-eye" cx="22" cy="26.5" rx="2.2" ry="2.4" fill="#102030"/><ellipse class="av-eye" cx="38" cy="26.5" rx="2.2" ry="2.4" fill="#102030"/>'
    + '<circle cx="22.8" cy="25.6" r="0.8" fill="#ffffff"/><circle cx="38.8" cy="25.6" r="0.8" fill="#ffffff"/>';
}

export function renderAnchorAvatarSvg(speaker = 'lead', mood = 'calm') {
  const isCohost = speaker === 'cohost';
  const isBlue = speaker === 'blue';
  const isRed = speaker === 'red';
  const rim = isCohost ? '#5ce8ff' : isBlue ? '#4da3ff' : isRed ? '#ff5545' : '#ff8a3d';
  const bg = isCohost ? '#0e283b' : isBlue ? '#0f2442' : isRed ? '#381519' : '#2a1a10';
  const hair = isCohost ? '#192940' : isBlue ? '#1c2b3a' : isRed ? '#2b1918' : '#2b221c';
  const skin = isCohost ? '#ffe0c8' : '#f7cda9';
  const coat = isCohost ? '#153a54' : isBlue ? '#184478' : isRed ? '#6e1e1c' : '#3a271a';
  const eyes = buildEyePaths(speaker, mood);

  // Distinct hair silhouettes so 老孙 & 阿岚 are unmistakably recognizable at a glance!
  const hairBack = isCohost
    ? `<path d="M12 26 Q11 10 30 9 Q49 10 48 26 L47 40 Q42 36 41 28 L19 28 Q18 36 13 40 Z" fill="${hair}"/>`
    : `<path d="M14 25 Q14 11 30 10 Q46 11 46 25 Q42 18 30 17 Q18 18 14 25 Z" fill="${hair}"/>`;
  const hairFront = isCohost
    ? `<path d="M16 21 Q22 13 31 15 Q39 14 44 21 Q38 17 31 18 Q23 17 16 21 Z" fill="${hair}"/>`
    : `<path d="M16 20 Q23 12 31 14 Q39 12 44 20 Q36 16 29 17 Q22 16 16 20 Z" fill="${hair}"/>`;
  const accessory = isCohost
    ? `<rect x="14" y="13" width="32" height="4" rx="2" fill="none" stroke="${rim}" stroke-width="1.5" opacity="0.85"/>`
    : (isBlue || isRed)
      ? `<path d="M14 19 Q30 11 46 19 L44 14 Q30 8 16 14 Z" fill="${coat}" stroke="${rim}" stroke-width="1.2"/>`
      : `<path d="M15 24 L27 24 L25 28 L17 28 Z M33 24 L45 24 L43 28 L35 28 Z" fill="${rim}" fill-opacity="0.18" stroke="${rim}" stroke-width="1.1"/>`;

  return `<svg class="asc-svg-avatar" viewBox="0 0 60 60" width="44" height="44" aria-hidden="true">`
    + `<circle cx="30" cy="30" r="29" fill="${bg}"/>`
    + `<path d="M11 56 Q14 43 30 43 Q46 43 49 56 Z" fill="${coat}"/>`
    + `<path d="M25 43 L30 50 L35 43 Z" fill="${rim}" opacity="0.72"/>`
    + hairBack
    // Studio Headset Cups + Boom Mic
    + `<rect x="10" y="23" width="5" height="12" rx="2.5" fill="#172433" stroke="${rim}" stroke-width="1.4"/>`
    + `<rect x="45" y="23" width="5" height="12" rx="2.5" fill="#172433" stroke="${rim}" stroke-width="1.4"/>`
    + `<path d="M13 24 Q13 7 30 7 Q47 7 47 24" fill="none" stroke="#223548" stroke-width="2.4"/>`
    // Face
    + `<ellipse cx="30" cy="29" rx="14" ry="15" fill="${skin}"/>`
    + hairFront
    + accessory
    // Cheek blush on hype/vip/roast
    + (mood === 'hype' || mood === 'vip' || mood === 'karma' ? '<ellipse cx="19" cy="32" rx="2.6" ry="1.3" fill="#ff7d7d" opacity="0.35"/><ellipse cx="41" cy="32" rx="2.6" ry="1.3" fill="#ff7d7d" opacity="0.35"/>' : '')
    // Eyes group (blink animated smoothly via scaleY)
    + `<g class="av-eyes" style="transform-origin:30px 26px">${eyes}</g>`
    // Dynamic Lip-Sync Mouth (JS updates `ry` / `d` at 60fps from WebAudio analyser!)
    + `<g class="av-mouth-g" style="transform-origin:30px 36px">`
    + `<ellipse class="av-mouth-open" cx="30" cy="36.5" rx="4.4" ry="1.2" fill="#6b1d24" stroke="#2a1416" stroke-width="1.1"/>`
    + `<path class="av-mouth-tongue" d="M27.2 37.2 Q30 38.6 32.8 37.2" fill="none" stroke="#ff8888" stroke-width="1.2" opacity="0"/>`
    + `</g>`
    // Boom microphone arm
    + `<path d="M13 33 Q17 40 25 38.5" fill="none" stroke="#182634" stroke-width="1.8" stroke-linecap="round"/>`
    + `<circle cx="25.5" cy="38.5" r="2" fill="${rim}"/>`
    + `</svg>`;
}

// Updates real-time mouth openness (0..1) and natural blinking on the rendered avatar SVG!
export function updateAnchorAvatarAnimation(cardEl, { level = 0, speaking = false, blinkClosed = false } = {}) {
  if (!cardEl) return;
  const mouth = cardEl.querySelector('.av-mouth-open');
  const tongue = cardEl.querySelector('.av-mouth-tongue');
  const eyes = cardEl.querySelector('.av-eyes');
  if (mouth) {
    const open = speaking ? Math.max(0.18, Math.min(1, level)) : 0;
    const ry = 0.8 + open * 3.8;
    const rx = 3.8 + open * 1.4;
    mouth.setAttribute('ry', ry.toFixed(2));
    mouth.setAttribute('rx', rx.toFixed(2));
    if (tongue) tongue.setAttribute('opacity', open > 0.45 ? '0.85' : '0');
  }
  if (eyes) {
    eyes.style.transform = blinkClosed ? 'scaleY(0.14)' : 'scaleY(1)';
  }
}
