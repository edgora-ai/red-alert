import * as THREE from '../../vendor/three.module.min.js';
import { RIFT, TICK_RATE } from '../config.js';
import { anchorBlocked, blinkPoint, novaPoint } from '../sim/rift.js';
import { PAINTS, PAINT_HEX } from '../sim/roster.js';
import { applyWorldFog } from './terrain.js';

const TAU = Math.PI * 2;
const colors = { ...PAINT_HEX, player: 0x2ddcff, enemy: 0xff4425, contested: 0xffcb34 };

function padTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const c = cv.getContext('2d');
  c.translate(512, 512);
  function arc(radius, width, color, start = 0, end = TAU) {
    c.beginPath(); c.arc(0, 0, radius, start, end);
    c.lineWidth = width; c.strokeStyle = color; c.stroke();
  }
  c.fillStyle = '#111e27'; c.fillRect(-512, -512, 1024, 1024);
  arc(300, 355, '#455568');
  for (let i = 0; i < 24; i++) {
    const a = 0, b = TAU / 24;
    arc(291, 225, ['#52606b','#5b6872','#495866'][i % 3], a + .004, b - .004);
    arc(479, 54, i % 3 ? '#667582' : '#3a4a56', a + .007, b - .007);
    arc(505, 4, '#9eabb6', a + .007, b - .007);
    arc(487, 17, '#142331', a + .039, b - .039);
    arc(491, 2, '#0d1720', a + .02, b - .02);
    if (i % 3 === 0) arc(487, 10, '#eb9948', a + .044, b - .044);
    arc(388, 5, '#112230', a + .02, b - .02);
    arc(382, 2, '#839098', a + .02, b - .02);
    arc(288, 2, '#31414b', a + .005, b - .005);
    arc(277, 3, '#829099', a + .005, b - .005);
    arc(199, 7, '#303d4b', a + .02, b - .02);
    c.rotate(TAU / 24);
    c.fillStyle = '#242e38'; c.fillRect(165, -1, 244, 3);
    for (const r of [217, 351, 472]) {
      c.fillStyle = '#102030'; c.fillRect(r, 10, 7, 7); c.fillRect(r, -17, 7, 7);
      c.fillStyle = '#9aa7b2'; c.fillRect(r, 16, 7, 2); c.fillRect(r, -11, 7, 2);
    }
  }
  for (const r of [86, 155, 410, 441, 462]) {
    arc(r, 13, '#14212b'); arc(r + 7, 2, '#93a1a9');
  }
  for (let i = 0; i < 96; i++) {
    c.rotate(TAU / 96);
    c.fillStyle = i % 4 ? '#8795a0' : '#dce6ea'; c.fillRect(409, 0, i % 4 ? 9 : 19, 3);
    c.fillStyle = '#0d131d'; c.fillRect(99, 0, 45, 5);
    if (i % 12 === 0) {
      c.fillStyle = '#d1d9dd';
      c.beginPath(); c.moveTo(310, 0); c.lineTo(335, -30); c.lineTo(350, -30); c.lineTo(325, 0); c.lineTo(350, 30); c.lineTo(335, 30); c.fill();
    }
  }
  const pixels = c.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const d = Math.random() * 14 - 7;
    for (let j = 0; j < 3; j++) pixels.data[i + j] += d;
  }
  c.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function ring(parent, r, width, color, alpha = 1) {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(r - width, r, 96), new THREE.MeshBasicMaterial({
    color, transparent: true, depthWrite: false, opacity: alpha, blending: THREE.AdditiveBlending,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 6;
  parent.add(mesh);
  return mesh;
}

function curtain(parent, radius, height, dome = false) {
  const geometry = dome ? new THREE.SphereGeometry(radius, 48, 20, 0, TAU, 0, Math.PI / 2)
    : new THREE.CylinderGeometry(radius, radius, height, 96, 1, true);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: dome ? THREE.FrontSide : THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color() }, power: { value: 0 }, time: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying float rim;
      void main() {
        vUv = uv;
        vec4 pos = modelViewMatrix * vec4(position, 1.);
        rim = 1. - abs(dot(normalize(normalMatrix * normal), normalize(pos.xyz)));
        gl_Position = projectionMatrix * pos;
      }`,
    fragmentShader: `varying vec2 vUv; varying float rim;
      uniform vec3 tint; uniform float power, time;
      void main() {
        float edge = pow(1. - vUv.y, 5.);
        float sweep = pow(max(0., cos(vUv.x * 25.13274 + time * 2.5)), 18.);
        float band = smoothstep(.96, 1., cos(vUv.y * 24. - time * 4.));
        float grid = smoothstep(.94, 1., cos(vUv.x * 301.5929));
        float light = (1. - vUv.y) * (.012 + .08 * grid + .12 * band + .16 * sweep + edge * .28);
        gl_FragColor = vec4(tint, (light + .26 * rim * rim * rim) * (.62 + power * .38));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.y = dome ? 0 : height / 2;
  mesh.renderOrder = 7;
  parent.add(mesh);
  return mat.uniforms;
}

function echoTrail(parent, side) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      tint: { value: new THREE.Color(side === 'player' ? 0xffb638 : colors[side]) },
      radius: { value: RIFT.field.echoRadius }, span: { value: 0 },
      time: { value: 0 }, power: { value: 0 }, burst: { value: 0 },
    },
    vertexShader: `varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec2 vUv;
      uniform vec3 tint;
      uniform float radius, span, time, power, burst;
      void main() {
        vec2 p = (vUv - .5) * vec2(span + 2. * radius, 2. * radius);
        float inset = radius - length(vec2(max(0., abs(p.x) - span * .5), p.y));
        if (inset < 0.) discard;
        float edge = 1. - smoothstep(.025, .095, inset);
        float phase = fract((p.x + .83 * abs(p.y)) * .84 - time * 1.55);
        float arrows = (1. - smoothstep(.022, .085, abs(phase - .5))) * (1. - smoothstep(.32, .56, abs(p.y)));
        float alpha = .17 + .12 * power + .71 * edge + .51 * arrows;
        vec3 col = tint * (.64 + edge + arrows);
        if (burst > 0.) {
          float wave = 1. - smoothstep(.0, .22, abs(vUv.x - (1. - burst) * 1.4));
          col = tint * (1.25 + wave) + vec3(.8, .72, .53) * wave;
          alpha = (.46 + .5 * edge + .45 * wave) * burst;
        }
        gl_FragColor = vec4(col, min(1., alpha) * smoothstep(0., .028, inset));
        #include <colorspace_fragment>
      }`,
  });
  const trail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  trail.renderOrder = 8;
  parent.add(trail);
  return trail;
}

function showTrail(trail, x, y, tx, ty, time, power, burst = 0, elev = 0) {
  const dx = tx - x, dy = ty - y, span = Math.hypot(dx, dy), width = RIFT.field.echoRadius * 2;
  trail.visible = true;
  trail.position.set((x + tx) / 2, elev + .126, (y + ty) / 2);
  trail.rotation.set(-Math.PI / 2, -Math.atan2(dy, dx), 0, 'YXZ');
  trail.scale.set(span + width, width, 1);
  const u = trail.material.uniforms;
  u.span.value = span; u.time.value = time; u.power.value = power; u.burst.value = burst;
}

function abilityLayer(parent, side) {
  const shield = new THREE.Group(), anchor = new THREE.Group();
  parent.add(shield, anchor);
  const color = colors[side];
  const surface = curtain(shield, RIFT.field.radius, 0, true);
  surface.tint.value.setHex(color);
  ring(shield, RIFT.field.radius, .055, color, .82);
  const meter = ring(shield, RIFT.field.radius - .1, .09, color, .66);
  ring(anchor, .82, .065, color);
  ring(anchor, .57, .13, color, .6);
  const pin = new THREE.Mesh(new THREE.OctahedronGeometry(.27), new THREE.MeshBasicMaterial({ color, wireframe: true }));
  pin.position.y = .46; anchor.add(pin);
  return { shield, anchor, surface, meter, trail: echoTrail(parent, side) };
}

export function syncRiftBar(rec, e, selected, time, zoom, enemy) {
  const pilot = !!rec.group.userData.airframe;
  if (!pilot && !selected && e.hp >= e.maxHp - .5) {
    if (rec.bar) rec.bar.visible = false;
    rec.health = 1;
    return;
  }
  if (!rec.bar || rec.bar.isInstancedBar) {
    const cv = document.createElement('canvas');
    cv.width = pilot ? 132 : 64; cv.height = pilot ? 14 : 10;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    sp.position.y = rec.topY + (pilot ? 1.42 : .37);
    // Three.js 先按所属 Group 再按物体排序，耐久条必须排在整组光束之后。
    const layer = new THREE.Group();
    layer.renderOrder = pilot ? 23 : 20;
    layer.add(sp); rec.group.add(layer);
    rec.bar = sp;
  }
  rec.bar.visible = true;
  if (pilot) rec.bar.scale.set(2.08 * zoom, .21 * zoom, 1);
  else rec.bar.scale.set(.92 * zoom, .14 * zoom, 1);
  const hp = Math.max(0, e.hp / e.maxHp);
  if (hp < rec.health) {
    rec.chip = Math.max(rec.health, rec.shownChip ?? 0);
    rec.hitTime = time;
  }
  rec.health = hp;
  const elapsed = time - (rec.hitTime ?? -1);
  rec.shownChip = elapsed < .54 ? hp + Math.max(0, rec.chip - hp) * Math.min(1, (.54 - elapsed) / .4) : hp;
  const tex = rec.bar.material.map, cv = tex.image, width = cv.width - 4, h = cv.height - 4;
  const live = Math.ceil(width * hp), chip = Math.ceil(width * rec.shownChip);
  if (rec.lastHp === live && rec.lastChip === chip) return;
  rec.lastHp = live; rec.lastChip = chip;
  const c = cv.getContext('2d');
  c.fillStyle = '#0a1620'; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = '#ffdf9a'; c.fillRect(2, 2, chip, h);
  c.fillStyle = PAINTS[rec.paint].color; c.fillRect(2, 2, live, h);
  if (enemy) {
    c.save();
    c.beginPath(); c.rect(2, 2, live, h); c.clip();
    c.strokeStyle = '#661f2999'; c.lineWidth = 2.2;
    c.beginPath();
    for (let x = 0; x < live + h; x += 8) { c.moveTo(x, 2 + h); c.lineTo(x + h * .65, 2); }
    c.stroke(); c.restore();
  }
  c.fillStyle = '#ffffff59'; c.fillRect(2, 2, live, 1);
  if (pilot) {
    c.fillStyle = '#0a1620';
    for (let i = 1; i < 8; i++) c.fillRect(1 + i * width / 8, 2, 2, h);
  }
  tex.needsUpdate = true;
}

export class RiftScene {
  constructor(w, fogUniforms = null, groundAt = null) {
    this.groundAt = typeof groundAt === 'function' ? groundAt : () => 0;
    this.group = new THREE.Group();
    const padMat = new THREE.MeshStandardMaterial({ map: padTexture(), metalness: .4, roughness: .73 });
    if (fogUniforms) applyWorldFog(padMat, fogUniforms, { hideUnexplored: false });
    const base = new THREE.Mesh(new THREE.CircleGeometry(RIFT.radius * 1.16, 96), padMat);
    base.rotation.x = -Math.PI / 2; base.receiveShadow = true;
    for (const p of w.rift.sites) {
      const pad = base.clone();
      pad.position.set(p.x, this.groundAt(p.x, p.y) + .014, p.y); this.group.add(pad);
    }
    const active = this.active = new THREE.Group();
    this.group.add(active);
    this.boundary = ring(active, RIFT.radius, .076, 0xffffff);
    this.halo = ring(active, RIFT.radius - .09, .33, 0xffffff, .14);
    this.clock = ring(active, RIFT.radius + .18, .05, 0xffffff);
    this.wall = curtain(active, RIFT.radius, .68);
    this.pillar = curtain(active, .43, 3.8);
    this.orbit = ring(active, 1.01, .05, 0xffffff);
    this.baseGlow = ring(active, .64, .62, 0xffffff, .44);
    const core = this.core = new THREE.Mesh(new THREE.OctahedronGeometry(.47), new THREE.MeshStandardMaterial({
      color: 0xabcfff, metalness: .48, roughness: .22, emissiveIntensity: .64, flatShading: true,
    }));
    core.scale.y = 1.6; active.add(core);
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(core.geometry), new THREE.LineBasicMaterial({ color: 0xfff9de }));
    outline.scale.setScalar(1.09); core.add(outline);
    this.satellites = new THREE.Group(); active.add(this.satellites);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(.86, .017, 4, 48), new THREE.MeshBasicMaterial({ color: 0xfff8d8 }));
    frame.rotation.x = 1.1; this.satellites.add(frame);
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(.115), new THREE.MeshBasicMaterial());
    this.shard = shard.material;
    for (let i = 0; i < 4; i++) {
      const m = shard.clone(); m.position.set(.86 * Math.cos(i * TAU / 4), .86 * Math.sin(i * TAU / 4), 0);
      frame.add(m);
    }
    this.teams = w.perSide(side => abilityLayer(this.group, w.paint(side)));
    const myColor = colors[w.localSide] ?? colors.player;
    this.range = ring(this.group, RIFT.blink.range, .034, myColor, .74);
    this.target = ring(this.group, RIFT.blink.radius, .08, myColor);
    this.fill = ring(this.group, RIFT.blink.radius, RIFT.blink.radius, myColor, .13);

    // 下一据点 10s 预告全息信标
    this.nextBeacon = new THREE.Group();
    this.nextBeacon.visible = false;
    this.group.add(this.nextBeacon);
    this.nextRing = ring(this.nextBeacon, RIFT.radius, .07, 0x8beeff, .55);
    this.nextInner = ring(this.nextBeacon, RIFT.radius * .52, .05, 0xffd36b, .65);
    this.nextPillar = curtain(this.nextBeacon, .36, 4.4);
    this.nextPillar.tint.value.setHex(0x6fe8ff);

    // 星核战术能量核（3D 悬浮晶体 + 双旋转环 + 地面光晕）
    this.orbGroup = new THREE.Group();
    this.orbGroup.visible = false;
    this.group.add(this.orbGroup);
    this.orbGround = ring(this.orbGroup, RIFT.orb.pickupRadius, .09, 0x5cf5ff, .85);
    this.orbHalo = ring(this.orbGroup, RIFT.orb.pickupRadius * .68, RIFT.orb.pickupRadius * .68, 0xffd56b, .2);
    this.orbCore = new THREE.Mesh(new THREE.OctahedronGeometry(.34), new THREE.MeshBasicMaterial({ color: 0x9ef9ff }));
    this.orbCore.scale.y = 1.35;
    this.orbCore.position.y = .85;
    this.orbGroup.add(this.orbCore);
    const orbWire = new THREE.LineSegments(new THREE.EdgesGeometry(this.orbCore.geometry), new THREE.LineBasicMaterial({ color: 0xffe48f }));
    orbWire.scale.setScalar(1.22);
    this.orbCore.add(orbWire);
    this.orbRingA = new THREE.Mesh(new THREE.TorusGeometry(.56, .024, 6, 36), new THREE.MeshBasicMaterial({ color: 0x4df0ff }));
    this.orbRingB = new THREE.Mesh(new THREE.TorusGeometry(.72, .02, 6, 36), new THREE.MeshBasicMaterial({ color: 0xffcc55 }));
    this.orbRingA.position.y = this.orbRingB.position.y = .85;
    this.orbGroup.add(this.orbRingA, this.orbRingB);
    this.orbBeam = curtain(this.orbGroup, .24, 3.6);
    this.orbBeam.tint.value.setHex(0x6ef6ff);

    // 终极技「星穹裂变」瞄准圈 + 预警坍缩矩阵池
    this.novaRange = ring(this.group, RIFT.nova.range, .04, 0xffd36b, .72);
    this.novaTarget = ring(this.group, RIFT.nova.radius, .1, 0x7df9ff, .95);
    this.novaFill = ring(this.group, RIFT.nova.radius, RIFT.nova.radius, 0x7df9ff, .16);
    this.novaRange.visible = this.novaTarget.visible = this.novaFill.visible = false;
    this.novaPool = Array.from({ length: Math.max(4, w.seats.length) }, () => {
      const g = new THREE.Group();
      g.visible = false;
      this.group.add(g);
      const outer = ring(g, RIFT.nova.radius, .12, 0xffffff, .95);
      const disk = ring(g, RIFT.nova.radius, RIFT.nova.radius, 0xffffff, .16);
      const collapse = ring(g, RIFT.nova.radius, .14, 0xfff6d0, .95);
      const lance = new THREE.Mesh(
        new THREE.CylinderGeometry(.22, .65, 24, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      lance.position.y = 12;
      lance.renderOrder = 8;
      g.add(lance);
      return { g, outer, disk, collapse, lance };
    });
  }

  update(w, game, meshMap, point) {
    const r = w.rift, p = r.sites[r.index], t = w.tickCount / TICK_RATE;
    const gy = (x, z) => Math.max(0, this.groundAt(x, z) || 0);
    const fullVision = !!(w.observing || w.replaying);
    this.active.position.set(p.x, gy(p.x, p.y) + .088, p.y);
    const tint = colors[w.paint(r.control)] || 0xffa02f;
    this.core.material.emissive.setHex(tint);
    this.shard.color.setHex(tint).multiplyScalar(2);
    for (const part of [this.boundary, this.halo, this.clock, this.orbit, this.baseGlow]) part.material.color.copy(this.shard.color);
    this.wall.tint.value.setHex(tint); this.wall.time.value = t;
    this.wall.power.value = r.control === 'contested' ? 1 + .7 * Math.sin(t * 7) : .3;
    this.pillar.tint.value.setHex(tint); this.pillar.time.value = -t;
    this.core.rotation.y = t * 1.39;
    this.satellites.rotation.y = -t * 1.25;
    this.satellites.position.y = this.core.position.y = 1.25 + Math.sin(t * 2.8) * .11;
    this.halo.material.opacity = .12 + .06 * Math.sin(t * 4);
    this.orbit.scale.setScalar(1 + .12 * Math.sin(t * 2.8));
    this.clock.geometry.setDrawRange(0, 6 * Math.ceil(96 * (r.until - w.tickCount) / RIFT.rotation));

    // 换区前 10 秒点亮下一星核全息预告信标
    const remainTicks = r.until - w.tickCount;
    this.nextBeacon.visible = remainTicks <= 10 * TICK_RATE && !w.winner;
    if (this.nextBeacon.visible) {
      const nextSite = r.sites[(r.index + 1) % r.sites.length];
      this.nextBeacon.position.set(nextSite.x, gy(nextSite.x, nextSite.y) + .09, nextSite.y);
      const pulse = .5 + .5 * Math.sin(t * (remainTicks <= 4 * TICK_RATE ? 11 : 5));
      this.nextRing.material.opacity = .35 + .45 * pulse;
      this.nextInner.scale.setScalar(.8 + .35 * pulse);
      this.nextPillar.time.value = t * 1.6;
      this.nextPillar.power.value = .45 + .55 * pulse;
    }

    // 星核战术能量核
    this.orbGroup.visible = !!r.orb;
    if (r.orb) {
      this.orbGroup.position.set(r.orb.x, gy(r.orb.x, r.orb.y) + .1, r.orb.y);
      this.orbCore.position.y = .88 + Math.sin(t * 3.4) * .12;
      this.orbCore.rotation.y = t * 2.2;
      this.orbRingA.position.y = this.orbRingB.position.y = this.orbCore.position.y;
      this.orbRingA.rotation.set(t * 1.9, t * 1.3, 0);
      this.orbRingB.rotation.set(-t * 1.4, 0, t * 2.1);
      this.orbGround.scale.setScalar(.94 + .09 * Math.sin(t * 5));
      this.orbBeam.time.value = t * 2.2;
      this.orbBeam.power.value = .75;
    }

    // 空中汇聚中的「星穹裂变」矩阵预警
    let ni = 0;
    for (const n of r.novas) {
      if (ni >= this.novaPool.length) break;
      const me = w.localSide;
      const seen = fullVision || w.allied(me, n.side) || w.fog[w.idx(Math.floor(n.x), Math.floor(n.y))] >= 1;
      if (!seen) continue;
      const slot = this.novaPool[ni++];
      const k = 1 - Math.max(0, n.t) / n.max;
      const col = colors[w.paint(n.side)];
      slot.g.visible = true;
      slot.g.position.set(n.x, gy(n.x, n.y) + .13, n.y);
      slot.outer.material.color.setHex(col);
      slot.disk.material.color.setHex(col);
      slot.disk.material.opacity = .14 + .28 * k;
      slot.collapse.scale.setScalar(Math.max(.08, 1 - k * .92));
      slot.collapse.material.color.setHex(w.allied(w.localSide, n.side) ? 0xffe48f : 0xffaa70);
      slot.lance.material.color.setHex(col);
      slot.lance.material.opacity = .18 + .72 * k * k;
      slot.lance.scale.set(1.3 - k * .7, 1, 1.3 - k * .7);
    }
    for (; ni < this.novaPool.length; ni++) this.novaPool[ni].g.visible = false;

    for (const [side, layer] of Object.entries(this.teams)) {
      const u = r.pilots[side].unit, visible = u && meshMap.get(u.id)?.group.visible;
      layer.shield.visible = !!(visible && u.field);
      layer.anchor.visible = !!(visible && u.anchor && (fullVision || w.allied(w.localSide, side)));
      if (layer.shield.visible) {
        layer.shield.position.set(u.x, gy(u.x, u.y) + .1, u.y);
        layer.surface.time.value = t;
        layer.surface.power.value = u.field.charge / RIFT.field.cap;
        layer.meter.geometry.setDrawRange(0, 6 * Math.ceil(96 * layer.surface.power.value));
      }
      layer.trail.visible = false;
      if (layer.anchor.visible) {
        const aGy = gy(u.anchor.x, u.anchor.y);
        layer.anchor.position.set(u.anchor.x, aGy + .1, u.anchor.y);
        layer.anchor.rotation.y = t * 2.4;
        if (u.field && !u.stun && !anchorBlocked(w, u.anchor)) {
          showTrail(layer.trail, u.x, u.y, u.anchor.x, u.anchor.y, t, layer.surface.power.value, 0, Math.max(gy(u.x, u.y), aGy));
        }
      }
    }
    for (const f of w.fx) {
      if (f.echo && f._mesh) {
        showTrail(this.teams[f.side].trail, f.x1, f.y1, f.x2, f.y2, t, 1, f.ttl / f.max, Math.max(gy(f.x1, f.y1), gy(f.x2, f.y2)));
      }
    }
    const u = r.pilots[w.localSide]?.unit;
    this.range.visible = !!(game.blinkTarget && u);
    if (this.range.visible) this.range.position.set(u.x, gy(u.x, u.y) + .11, u.y);
    this.target.visible = this.fill.visible = !!(this.range.visible && point);
    if (this.target.visible) {
      const dest = blinkPoint(w, u, point.x, point.y);
      const dGy = gy(dest.x, dest.y);
      for (const m of [this.target, this.fill]) {
        m.position.set(dest.x, dGy + .12, dest.y);
        m.material.color.setHex(dest.valid ? (colors[w.localSide] ?? colors.player) : colors.enemy);
      }
    }
    this.novaRange.visible = !!(game.novaTarget && u);
    if (this.novaRange.visible) this.novaRange.position.set(u.x, gy(u.x, u.y) + .11, u.y);
    this.novaTarget.visible = this.novaFill.visible = !!(this.novaRange.visible && point);
    if (this.novaTarget.visible) {
      const dest = novaPoint(w, u, point.x, point.y);
      const nGy = gy(dest.x, dest.y);
      for (const m of [this.novaTarget, this.novaFill]) {
        m.position.set(dest.x, nGy + .125, dest.y);
        m.material.color.setHex(dest.valid ? 0xffd36b : colors.enemy);
      }
    }
  }
}
