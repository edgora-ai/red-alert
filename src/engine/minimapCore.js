// L2 Reusable Tactical 2D Minimap Core — Pure Game-Agnostic Canvas & Pointer Controller
// ZERO Red Alert imports, ZERO wall-clock / Math.random calls (100% deterministic & headless-safe).
// Handles run-length terrain & fog offscreen caching, world<->canvas projection, viewport quads,
// focus pings, blip layers, click/drag panning, right-click commands, and clean DOM teardown.

export const DEFAULT_MINIMAP_FOG_COLORS = [
  'rgba(6,13,22,0.58)',
  'rgba(6,13,22,0.28)',
  null,
];

/**
 * Run-length horizontal span painter for tile-indexed terrain or fog layers.
 * Accepts either a color table (array/object indexed by tile value) or a resolver `(tile, tx, ty) => color|null`.
 */
export function paintTileRunLayer(canvas, worldW, worldH, tiles, colorTableOrFn) {
  if (!canvas || !tiles || !(worldW > 0) || !(worldH > 0)) return false;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return false;
  const scaleX = canvas.width / worldW;
  const scaleY = canvas.height / worldH;
  const isFn = typeof colorTableOrFn === 'function';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < worldH; row++) {
    const start = row * worldW;
    let left = 0;
    while (left < worldW) {
      const tile = tiles[start + left];
      const color = isFn ? colorTableOrFn(tile, left, row) : colorTableOrFn?.[tile];
      let right = left + 1;
      while (right < worldW) {
        const nextTile = tiles[start + right];
        if (!isFn) {
          if (nextTile !== tile) break;
        } else {
          if (colorTableOrFn(nextTile, right, row) !== color) break;
        }
        right++;
      }
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(left * scaleX, row * scaleY, (right - left) * scaleX, scaleY);
      }
      left = right;
    }
  }
  return true;
}

/** Projects a client pointer coordinate onto clamped world tile coordinates. */
export function projectClientToWorld(rect, clientX, clientY, worldW, worldH) {
  const rw = rect && Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 1;
  const rh = rect && Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 1;
  const left = Number.isFinite(rect?.left) ? rect.left : 0;
  const top = Number.isFinite(rect?.top) ? rect.top : 0;
  const cx = Number.isFinite(clientX) ? clientX : left;
  const cy = Number.isFinite(clientY) ? clientY : top;
  const wSafe = Number.isFinite(worldW) && worldW > 0 ? worldW : 1;
  const hSafe = Number.isFinite(worldH) && worldH > 0 ? worldH : 1;
  const nx = Math.max(0, Math.min(1, (cx - left) / rw));
  const ny = Math.max(0, Math.min(1, (cy - top) / rh));
  return { x: nx * wSafe, y: ny * hSafe };
}

/** Draws a projected 3D camera frustum polygon on the minimap. */
export function drawViewportQuad(ctx, corners, scaleX, scaleY = scaleX, opts = {}) {
  if (!ctx || !Array.isArray(corners) || corners.length < 3) return;
  ctx.save?.();
  ctx.strokeStyle = opts.strokeStyle ?? 'rgba(255,255,255,0.85)';
  ctx.lineWidth = opts.lineWidth ?? 1;
  ctx.beginPath();
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i];
    if (!p) continue;
    const px = p.x * scaleX;
    const py = p.y * scaleY;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore?.();
}

/** Draws expanding concentric camera-focus pings and returns the pruned active array. */
export function drawFocusPings(ctx, pings, scaleX, scaleY, nowMs, opts = {}) {
  if (!Array.isArray(pings) || !pings.length) return [];
  const durationMs = opts.durationMs ?? 780;
  const active = pings.filter(p => p && (nowMs - p.t0) < durationMs);
  if (!ctx || !active.length) return active;
  ctx.save?.();
  for (const p of active) {
    const k = Math.max(0, Math.min(1, (nowMs - p.t0) / durationMs));
    const px = p.x * scaleX;
    const py = p.y * scaleY;
    ctx.strokeStyle = p.color || '#66f2ff';
    ctx.globalAlpha = (1 - k) * 0.92;
    ctx.lineWidth = 1.8 - k * 0.8;
    ctx.beginPath();
    ctx.arc(px, py, 3 + k * 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 1.5 + k * 7, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore?.();
  return active;
}

/** Draws an array of declarative entity blips `{ x, y, r, color, shape }` onto a minimap context. */
export function drawMinimapBlips(ctx, blips, scaleX, scaleY = scaleX) {
  if (!ctx || !Array.isArray(blips) || !blips.length) return;
  for (const b of blips) {
    if (!b) continue;
    const px = b.x * scaleX;
    const py = b.y * scaleY;
    const r = b.r ?? 2.2;
    ctx.fillStyle = b.color || '#ffffff';
    if (b.shape === 'rect') {
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
      if (b.stroke) {
        ctx.strokeStyle = b.stroke;
        ctx.lineWidth = b.lineWidth ?? 1;
        ctx.strokeRect(px - r, py - r, r * 2, r * 2);
      }
      continue;
    } else if (b.shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (b.stroke) {
      ctx.strokeStyle = b.stroke;
      ctx.lineWidth = b.lineWidth ?? 1;
      ctx.stroke();
    }
  }
}

function makeOffscreenCanvas(width, height) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * Stateful L2 tactical minimap engine: offscreen terrain/fog caches + interactive pointer/drag routing + teardown.
 */
export function createMinimapCore({
  canvas = null,
  worldW = 1,
  worldH = 1,
  fogColors = DEFAULT_MINIMAP_FOG_COLORS,
  onPan = null,
  onCommand = null,
  onLeftAction = null,
  onHover = null,
  onLeave = null,
} = {}) {
  let w = Number.isFinite(worldW) && worldW > 0 ? worldW : 1;
  let h = Number.isFinite(worldH) && worldH > 0 ? worldH : 1;
  let dragging = false;
  let terrainVersion = -1;
  let fogVersion = -1;
  let destroyed = false;

  const width = canvas?.width > 0 ? canvas.width : 180;
  const height = canvas?.height > 0 ? canvas.height : 180;
  const terrain = makeOffscreenCanvas(width, height);
  const fogLayer = makeOffscreenCanvas(width, height);

  const syncLayerSize = (layer) => {
    if (!layer || !canvas || !(canvas.width > 0 && canvas.height > 0)) return false;
    if (layer.width !== canvas.width || layer.height !== canvas.height) {
      layer.width = canvas.width;
      layer.height = canvas.height;
      return true;
    }
    return false;
  };

  const toWorld = (clientX, clientY) => {
    const rect = canvas?.getBoundingClientRect?.() || { left: 0, top: 0, width, height };
    return projectClientToWorld(rect, clientX, clientY, w, h);
  };

  const onCtx = e => { e.preventDefault?.(); };
  const onDown = e => {
    const p = toWorld(e.clientX, e.clientY);
    const mods = {
      shift: !!e.shiftKey,
      alt: !!e.altKey,
      ctrl: !!(e.ctrlKey || e.metaKey),
    };
    if (e.button === 2) {
      if (onCommand && onCommand(p.x, p.y, mods) !== false) return;
      onPan?.(p.x, p.y);
      return;
    }
    if (e.button !== 0) return;
    if (onLeftAction && onLeftAction(p.x, p.y, mods)) return;
    onPan?.(p.x, p.y);
    dragging = true;
  };
  const onMove = e => {
    if (dragging) return; // window mousemove handles drag panning once without double onPan
    const p = toWorld(e.clientX, e.clientY);
    onHover?.(p.x, p.y, e);
  };
  const onWinMove = e => {
    if (!dragging) return;
    const p = toWorld(e.clientX, e.clientY);
    onPan?.(p.x, p.y);
  };
  let activeTouchId = null;
  const onTouchStart = e => {
    if (!e.touches?.length) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    if (dragging && activeTouchId != null) return;
    const t = e.changedTouches?.[0] || e.touches[0];
    activeTouchId = t.identifier ?? null;
    const p = toWorld(t.clientX, t.clientY);
    if (onLeftAction && onLeftAction(p.x, p.y, { shift: false, alt: false, ctrl: false })) {
      activeTouchId = null;
      return;
    }
    dragging = true;
    onPan?.(p.x, p.y);
  };
  const onTouchMove = e => {
    if (!dragging || !e.touches?.length) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    let t = e.touches[0];
    if (activeTouchId != null) {
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === activeTouchId) { t = e.touches[i]; break; }
      }
    }
    const p = toWorld(t.clientX, t.clientY);
    onPan?.(p.x, p.y);
  };
  const onTouchEnd = e => {
    e.stopPropagation?.();
    if (!e.touches?.length) { dragging = false; activeTouchId = null; return; }
    if (activeTouchId != null) {
      let stillDown = false;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === activeTouchId) { stillDown = true; break; }
      }
      if (!stillDown) { dragging = false; activeTouchId = null; }
    }
  };
  const onLeaveEv = () => {
    onLeave?.();
  };
  const onUp = () => {
    dragging = false;
    activeTouchId = null;
  };

  if (canvas && typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('contextmenu', onCtx);
    canvas.addEventListener('mousedown', onDown);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeaveEv);
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    canvas.addEventListener('touchcancel', onTouchEnd);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  }

  return {
    canvas,
    terrain,
    fogLayer,
    get worldW() { return w; },
    get worldH() { return h; },
    get scaleX() { return (canvas?.width || width) / w; },
    get scaleY() { return (canvas?.height || height) / h; },
    get dragging() { return dragging; },
    set dragging(v) { dragging = !!v; },
    get terrainVersion() { return terrainVersion; },
    set terrainVersion(v) { terrainVersion = v; },
    get fogVersion() { return fogVersion; },
    set fogVersion(v) { fogVersion = v; },

    setWorldSize(nextW, nextH) {
      w = Number.isFinite(nextW) && nextW > 0 ? nextW : 1;
      h = Number.isFinite(nextH) && nextH > 0 ? nextH : 1;
      dragging = false;
      terrainVersion = -1;
      fogVersion = -1;
    },

    syncTerrain(tiles, colorTableOrFn, version) {
      const resized = syncLayerSize(terrain);
      if (!resized && version !== undefined && version === terrainVersion) return false;
      if (terrain) paintTileRunLayer(terrain, w, h, tiles, colorTableOrFn);
      terrainVersion = version;
      return true;
    },

    syncFog(fogGrid, versionKey, { fullReveal = false, colors = fogColors } = {}) {
      const resized = syncLayerSize(fogLayer);
      if (!resized && versionKey !== undefined && versionKey === fogVersion) return false;
      if (!fullReveal && fogLayer && fogGrid) {
        paintTileRunLayer(fogLayer, w, h, fogGrid, colors);
      }
      fogVersion = versionKey;
      return true;
    },

    drawTerrain(ctx) {
      if (ctx && terrain) ctx.drawImage(terrain, 0, 0);
    },

    drawFog(ctx, { fullReveal = false } = {}) {
      if (!fullReveal && ctx && fogLayer) ctx.drawImage(fogLayer, 0, 0);
    },

    drawBlips(ctx, blips) {
      drawMinimapBlips(ctx, blips, this.scaleX, this.scaleY);
    },

    drawViewport(ctx, corners, opts) {
      drawViewportQuad(ctx, corners, this.scaleX, this.scaleY, opts);
    },

    toWorld,

    destroy() {
      if (destroyed) return;
      destroyed = true;
      dragging = false;
      if (canvas && typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('contextmenu', onCtx);
        canvas.removeEventListener('mousedown', onDown);
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeaveEv);
        canvas.removeEventListener('touchstart', onTouchStart);
        canvas.removeEventListener('touchmove', onTouchMove);
        canvas.removeEventListener('touchend', onTouchEnd);
        canvas.removeEventListener('touchcancel', onTouchEnd);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('mousemove', onWinMove);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('blur', onUp);
      }
    },
  };
}
