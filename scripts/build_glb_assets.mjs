#!/usr/bin/env node
// AI Game Forge — Deterministic Binary glTF 2.0 (.glb) Commercial Sculpted Asset Builder
// Builds sculpted, beveled, multi-material PBR .glb assets with articulated node trees
// (Prism Tank: hull/Turret/Barrel/PrismCore; Oil Derrick: hull/PumpArm) validated by validate_glb_asset.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/three-addons/BufferGeometryUtils.js';

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942;  // "BIN\0"

function normalizeGeo(rawGeo) {
  let g = rawGeo.clone();
  if (g.index) {
    const nonIdx = g.toNonIndexed();
    g.dispose();
    g = nonIdx;
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  // Keep strictly POSITION, NORMAL, UV
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  g.clearGroups();
  return g;
}

function addPart(buckets, matKey, geo, transform = {}) {
  const g = normalizeGeo(geo);
  geo.dispose();
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3(transform.x ?? 0, transform.y ?? 0, transform.z ?? 0);
  const euler = new THREE.Euler(transform.rx ?? 0, transform.ry ?? 0, transform.rz ?? 0, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const scl = new THREE.Vector3(transform.sx ?? 1, transform.sy ?? 1, transform.sz ?? 1);
  m.compose(pos, quat, scl);
  g.applyMatrix4(m);
  if (!buckets.has(matKey)) buckets.set(matKey, []);
  buckets.get(matKey).push(g);
}

function addStrut(buckets, matKey, a, b, radius = 0.025, radialSegs = 6) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  if (len < 1e-4) return;
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const g = normalizeGeo(new THREE.CylinderGeometry(radius, radius, len, radialSegs));
  const m = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  if (!buckets.has(matKey)) buckets.set(matKey, []);
  buckets.get(matKey).push(g);
}

function mergeNodeBuckets(buckets) {
  const out = [];
  for (const [matKey, list] of buckets.entries()) {
    if (!list.length) continue;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) throw new Error(`Failed to merge geometry bucket "${matKey}"`);
    out.push({ matKey, geo: merged });
  }
  return out;
}

// Packs a structured node/material descriptor into a spec-compliant Binary glTF 2.0 (.glb) buffer.
export function packGlb({ generator = 'ai-game-forge-glb-builder', materials, nodes }) {
  const matIndex = new Map();
  const gltfMaterials = materials.map((m, idx) => {
    matIndex.set(m.name, idx);
    const entry = {
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: m.baseColorFactor ?? [0.6, 0.6, 0.6, 1.0],
        metallicFactor: m.metallicFactor ?? 0.4,
        roughnessFactor: m.roughnessFactor ?? 0.5,
      },
      ...(m.emissiveFactor ? { emissiveFactor: m.emissiveFactor } : {}),
      ...(m.doubleSided ? { doubleSided: true } : {}),
    };
    return entry;
  });

  const binParts = [];
  const bufferViews = [];
  const accessors = [];
  const gltfMeshes = [];
  const gltfNodes = [];
  let byteOffset = 0;

  const appendBufferView = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad) {
      binParts.push(Buffer.alloc(pad));
      byteOffset += pad;
    }
    const bvIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    });
    binParts.push(raw);
    byteOffset += raw.length;
    return bvIndex;
  };

  const nodeIdxByName = new Map();
  nodes.forEach((n, idx) => nodeIdxByName.set(n.name, idx));

  for (const n of nodes) {
    const nodeEntry = { name: n.name };
    if (n.translation) nodeEntry.translation = n.translation;
    if (n.rotation) nodeEntry.rotation = n.rotation;
    if (n.scale) nodeEntry.scale = n.scale;
    if (n.children?.length) {
      nodeEntry.children = n.children.map(cn => {
        const idx = nodeIdxByName.get(cn);
        if (idx == null) throw new Error(`Unknown child node "${cn}"`);
        return idx;
      });
    }
    if (n.primitives?.length) {
      const prims = [];
      for (const { matKey, geo } of n.primitives) {
        const rawPos = geo.attributes.position.array;
        const rawNor = geo.attributes.normal.array;
        const rawUv = geo.attributes.uv.array;
        const rawCount = rawPos.length / 3;

        // Deduplicate vertices into compact indexed UNSIGNED_SHORT (5123) geometry (~55% smaller .glb!)
        const vertMap = new Map();
        const uPos = [], uNor = [], uUv = [];
        const indices = new Uint16Array(rawCount);
        const q = v => Math.round(v * 2000);
        for (let i = 0; i < rawCount; i++) {
          const px = rawPos[i * 3], py = rawPos[i * 3 + 1], pz = rawPos[i * 3 + 2];
          const nx = rawNor[i * 3], ny = rawNor[i * 3 + 1], nz = rawNor[i * 3 + 2];
          const ux = rawUv[i * 2], uy = rawUv[i * 2 + 1];
          const key = `${q(px)},${q(py)},${q(pz)}|${q(nx)},${q(ny)},${q(nz)}|${q(ux)},${q(uy)}`;
          let idx = vertMap.get(key);
          if (idx === undefined) {
            idx = uPos.length / 3;
            vertMap.set(key, idx);
            uPos.push(px, py, pz);
            uNor.push(nx, ny, nz);
            uUv.push(ux, uy);
          }
          indices[i] = idx;
        }

        const posArr = new Float32Array(uPos);
        const norArr = new Float32Array(uNor);
        const uvArr = new Float32Array(uUv);
        const vCount = posArr.length / 3;

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < posArr.length; i += 3) {
          const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }

        const idxBv = appendBufferView(indices, 34963); // ELEMENT_ARRAY_BUFFER
        const posBv = appendBufferView(posArr, 34962);  // ARRAY_BUFFER
        const norBv = appendBufferView(norArr, 34962);
        const uvBv = appendBufferView(uvArr, 34962);

        const idxAcc = accessors.length;
        accessors.push({
          bufferView: idxBv, componentType: 5123, count: indices.length, type: 'SCALAR',
          min: [0], max: [Math.max(0, vCount - 1)],
        });
        const posAcc = accessors.length;
        accessors.push({
          bufferView: posBv, componentType: 5126, count: vCount, type: 'VEC3',
          min: [+minX.toFixed(6), +minY.toFixed(6), +minZ.toFixed(6)],
          max: [+maxX.toFixed(6), +maxY.toFixed(6), +maxZ.toFixed(6)],
        });
        const norAcc = accessors.length;
        accessors.push({ bufferView: norBv, componentType: 5126, count: vCount, type: 'VEC3' });
        const uvAcc = accessors.length;
        accessors.push({ bufferView: uvBv, componentType: 5126, count: vCount, type: 'VEC2' });

        prims.push({
          attributes: { POSITION: posAcc, NORMAL: norAcc, TEXCOORD_0: uvAcc },
          indices: idxAcc,
          material: matIndex.get(matKey) ?? 0,
          mode: 4,
        });
        geo.dispose();
      }
      const meshIdx = gltfMeshes.length;
      gltfMeshes.push({ name: `${n.name}_mesh`, primitives: prims });
      nodeEntry.mesh = meshIdx;
    }
    gltfNodes.push(nodeEntry);
  }

  const childSet = new Set();
  for (const n of gltfNodes) for (const c of (n.children || [])) childSet.add(c);
  const rootNodes = gltfNodes.map((_, i) => i).filter(i => !childSet.has(i));

  let bin = Buffer.concat(binParts);
  const binPad = (4 - (bin.length % 4)) % 4;
  if (binPad) bin = Buffer.concat([bin, Buffer.alloc(binPad)]);

  const gltf = {
    asset: { version: '2.0', generator },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: rootNodes }],
    nodes: gltfNodes,
    meshes: gltfMeshes,
    materials: gltfMaterials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(CHUNK_JSON, 4);

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(bin.length, 0);
  binHdr.writeUInt32LE(CHUNK_BIN, 4);

  return Buffer.concat([header, jsonHdr, jsonBuf, binHdr, bin]);
}

// ============================================================================
// 1. SCULPTED NEXT-GEN PRISM TANK (assets/models/prism.glb)
//    - Chamfered reactive-armor stealth glacis + twin beveled caterpillar track pods
//    - Articulated Turret with winged optical cheek shields, gold focus halo,
//      twin recoiling emitter waveguide rails (Barrel) & rotating PrismCore crystal
// ============================================================================
export function buildPrismGlbBuffer() {
  const materials = [
    { name: 'armor_steel', baseColorFactor: [0.46, 0.54, 0.64, 1], metallicFactor: 0.72, roughnessFactor: 0.30 },
    { name: 'armor_dark', baseColorFactor: [0.13, 0.16, 0.20, 1], metallicFactor: 0.42, roughnessFactor: 0.66 },
    { name: 'team_paint', baseColorFactor: [0.22, 0.54, 0.90, 1], metallicFactor: 0.54, roughnessFactor: 0.30 },
    { name: 'gold_trim', baseColorFactor: [0.90, 0.73, 0.34, 1], metallicFactor: 0.88, roughnessFactor: 0.22 },
    { name: 'emissive_accent', baseColorFactor: [0.72, 0.98, 1.0, 1], metallicFactor: 0.15, roughnessFactor: 0.12, emissiveFactor: [0.48, 0.92, 1.0] },
  ];

  // --- HULL (ground flush minY = 0.000, facing +X) ---
  const hull = new Map();

  // Sculpted side-profile caterpillar track shape (extruded along Z)
  const trackShape = new THREE.Shape();
  trackShape.moveTo(-0.56, 0.02);
  trackShape.lineTo(0.56, 0.02);
  trackShape.lineTo(0.66, 0.14);
  trackShape.lineTo(0.60, 0.27);
  trackShape.lineTo(-0.58, 0.27);
  trackShape.lineTo(-0.66, 0.14);
  trackShape.closePath();
  for (const s of [-1, 1]) {
    const trackGeo = new THREE.ExtrudeGeometry(trackShape, {
      depth: 0.17, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1,
    });
    trackGeo.translate(0, 0, -0.085);
    addPart(hull, 'armor_dark', trackGeo, { z: s * 0.34 });

    // 5 recessed armored roadwheels + sprocket/idler caps
    for (let i = 0; i < 5; i++) {
      const wx = -0.44 + i * 0.22;
      addPart(hull, 'armor_steel', new THREE.CylinderGeometry(0.082, 0.082, 0.22, 8), {
        x: wx, y: 0.115, z: s * 0.34, rx: Math.PI / 2,
      });
    }
    // Beveled armored side-skirt fenders (team-painted!)
    const skirtShape = new THREE.Shape();
    skirtShape.moveTo(-0.62, 0.21);
    skirtShape.lineTo(0.64, 0.21);
    skirtShape.lineTo(0.56, 0.36);
    skirtShape.lineTo(-0.58, 0.36);
    skirtShape.closePath();
    const skirtGeo = new THREE.ExtrudeGeometry(skirtShape, {
      depth: 0.075, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 1,
    });
    skirtGeo.translate(0, 0, -0.0375);
    addPart(hull, 'team_paint', skirtGeo, { z: s * 0.43 });

    // Side reactive ERA plates + beveled upper trim rail
    for (const ex of [-0.36, -0.06, 0.24]) {
      addPart(hull, 'armor_steel', new THREE.BoxGeometry(0.22, 0.095, 0.035), { x: ex, y: 0.29, z: s * 0.478 });
    }
    addPart(hull, 'armor_steel', new THREE.BoxGeometry(0.86, 0.026, 0.03), { x: -0.04, y: 0.385, z: s * 0.36 });
  }

  // Main sloped stealth chassis hull (side-profile extruded along Z, width 0.56)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.62, 0.13);
  hullShape.lineTo(0.56, 0.13);
  hullShape.lineTo(0.70, 0.26);
  hullShape.lineTo(0.46, 0.41);
  hullShape.lineTo(-0.56, 0.41);
  hullShape.lineTo(-0.66, 0.28);
  hullShape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.52, bevelEnabled: true, bevelThickness: 0.028, bevelSize: 0.022, bevelSegments: 1,
  });
  hullGeo.translate(0, 0, -0.26);
  addPart(hull, 'armor_steel', hullGeo);

  // Team-painted beveled upper glacis & rear engine deck cowling
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-0.52, 0.39);
  deckShape.lineTo(0.42, 0.39);
  deckShape.lineTo(0.58, 0.30);
  deckShape.lineTo(0.44, 0.45);
  deckShape.lineTo(-0.48, 0.45);
  deckShape.closePath();
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.42, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.016, bevelSegments: 1,
  });
  deckGeo.translate(0, 0, -0.21);
  addPart(hull, 'team_paint', deckGeo);

  // Front reactive nose wedge + glowing driver optic slit + twin headlights
  addPart(hull, 'armor_dark', new THREE.BoxGeometry(0.16, 0.055, 0.26), { x: 0.58, y: 0.31, z: 0, rz: -0.45 });
  addPart(hull, 'emissive_accent', new THREE.BoxGeometry(0.05, 0.032, 0.20), { x: 0.55, y: 0.355, z: 0, rz: -0.35 });
  for (const s of [-1, 1]) {
    addPart(hull, 'emissive_accent', new THREE.BoxGeometry(0.035, 0.035, 0.065), { x: 0.65, y: 0.27, z: s * 0.31 });
  }

  // Rear twin turbine capacitor radiators + glowing cooling ribs
  for (const s of [-1, 1]) {
    addPart(hull, 'armor_dark', new THREE.BoxGeometry(0.28, 0.11, 0.16), { x: -0.44, y: 0.46, z: s * 0.16 });
    addPart(hull, 'emissive_accent', new THREE.BoxGeometry(0.20, 0.035, 0.10), { x: -0.44, y: 0.515, z: s * 0.16 });
    addPart(hull, 'armor_dark', new THREE.CylinderGeometry(0.042, 0.05, 0.16, 8), { x: -0.64, y: 0.33, z: s * 0.16, rz: Math.PI / 2 });
  }

  // --- TURRET (articulated at [0.04, 0.44, 0]) ---
  const turret = new Map();
  // Stepped lathe-turned bearing pedestal + brass optical collar
  const pedPts = [
    [0.30, 0.00], [0.30, 0.05], [0.26, 0.09], [0.22, 0.15], [0.16, 0.17], [0.02, 0.17],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  addPart(turret, 'armor_steel', new THREE.LatheGeometry(pedPts, 12));
  addPart(turret, 'gold_trim', new THREE.CylinderGeometry(0.275, 0.285, 0.038, 12), { y: 0.068 });

  // Twin sculpted winged cheek cowls (team-painted!) cradling the crystal chamber
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.34, 0.04);
  cheekShape.lineTo(0.28, 0.04);
  cheekShape.lineTo(0.36, 0.18);
  cheekShape.lineTo(0.14, 0.32);
  cheekShape.lineTo(-0.30, 0.30);
  cheekShape.lineTo(-0.40, 0.16);
  cheekShape.closePath();
  for (const s of [-1, 1]) {
    const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
      depth: 0.075, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.016, bevelSegments: 1,
    });
    cheekGeo.translate(0, 0, -0.0375);
    addPart(turret, 'team_paint', cheekGeo, { y: 0.02, z: s * 0.24 });
    // Glowing side energy slits
    addPart(turret, 'emissive_accent', new THREE.BoxGeometry(0.28, 0.035, 0.028), { x: -0.04, y: 0.18, z: s * 0.292 });
    // Focusing support arms up to upper optical ring
    addStrut(turret, 'armor_steel', [-0.14, 0.24, s * 0.22], [0.06, 0.42, s * 0.16], 0.026, 6);
  }
  // Rear prism capacitor bustle
  addPart(turret, 'armor_steel', new THREE.BoxGeometry(0.22, 0.22, 0.38), { x: -0.28, y: 0.18, z: 0 });
  addPart(turret, 'emissive_accent', new THREE.BoxGeometry(0.045, 0.12, 0.26), { x: -0.39, y: 0.19, z: 0 });
  // Angled golden optical focusing ring framing the floating prism crystal
  addPart(turret, 'gold_trim', new THREE.TorusGeometry(0.20, 0.024, 8, 16), { x: 0.06, y: 0.30, z: 0, ry: Math.PI / 2 });

  // --- BARREL (recoils along X inside Turret at [0.16, 0.11, 0], local geometry shifted +0.17Y so minY >= 0.000) ---
  const barrel = new Map();
  const by = 0.17;
  // Lathe-turned parabolic optical emitter shroud facing +X
  const dishPts = [
    [0.05, 0.00], [0.11, 0.04], [0.16, 0.11], [0.17, 0.17], [0.14, 0.17], [0.08, 0.08], [0.02, 0.04],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  addPart(barrel, 'armor_steel', new THREE.LatheGeometry(dishPts, 12), { x: 0.04, y: by, z: 0, rz: -Math.PI / 2 });
  // Twin forward optical waveguide focusing rails + brass accelerator coils
  for (const s of [-1, 1]) {
    addPart(barrel, 'armor_steel', new THREE.BoxGeometry(0.56, 0.045, 0.042), { x: 0.32, y: by, z: s * 0.11 });
    addPart(barrel, 'gold_trim', new THREE.BoxGeometry(0.055, 0.062, 0.058), { x: 0.24, y: by, z: s * 0.11 });
    addPart(barrel, 'gold_trim', new THREE.BoxGeometry(0.055, 0.062, 0.058), { x: 0.44, y: by, z: s * 0.11 });
  }
  // Forward laser focusing crystal ring + glowing core waveguide along +X barrel axis
  addPart(barrel, 'gold_trim', new THREE.TorusGeometry(0.092, 0.018, 6, 12), { x: 0.56, y: by, z: 0, ry: Math.PI / 2 });
  addPart(barrel, 'emissive_accent', new THREE.CylinderGeometry(0.034, 0.048, 0.44, 8), { x: 0.32, y: by, z: 0, rz: -Math.PI / 2 });

  // --- PRISM CORE (spins cleanly around Y via ud.prism, centered on [0, 0.19, 0] so minY >= 0.000) ---
  const prismCore = new Map();
  addPart(prismCore, 'emissive_accent', new THREE.OctahedronGeometry(0.145, 0), { y: 0.19, sy: 1.28 });

  return packGlb({
    materials,
    nodes: [
      { name: 'hull', children: ['Turret'], primitives: mergeNodeBuckets(hull) },
      { name: 'Turret', translation: [0.04, 0.44, 0], children: ['Barrel', 'PrismCore'], primitives: mergeNodeBuckets(turret) },
      { name: 'Barrel', translation: [0.16, 0.11, 0], primitives: mergeNodeBuckets(barrel) },
      { name: 'PrismCore', translation: [0.06, 0.11, 0], primitives: mergeNodeBuckets(prismCore) },
    ],
  });
}

// ============================================================================
// 2. SCULPTED NEXT-GEN STRATEGIC OIL DERRICK (assets/models/derrick.glb)
//    - Reinforced beveled industrial concrete pad + yellow safety curbing
//    - 4-leg tapered structural steel lattice derrick tower + crown pulley + beacon
//    - Twin lathe-turned pressurized oil separator tanks + transfer manifold pipes
//    - Team-painted control cabin + articulated rocking horsehead PumpArm
// ============================================================================
export function buildDerrickGlbBuffer() {
  const materials = [
    { name: 'concrete_pad', baseColorFactor: [0.46, 0.49, 0.52, 1], metallicFactor: 0.08, roughnessFactor: 0.88 },
    { name: 'armor_steel', baseColorFactor: [0.42, 0.48, 0.55, 1], metallicFactor: 0.74, roughnessFactor: 0.34 },
    { name: 'armor_dark', baseColorFactor: [0.15, 0.18, 0.22, 1], metallicFactor: 0.50, roughnessFactor: 0.54 },
    { name: 'team_paint', baseColorFactor: [0.85, 0.76, 0.40, 1], metallicFactor: 0.46, roughnessFactor: 0.34 },
    { name: 'gold_trim', baseColorFactor: [0.92, 0.70, 0.22, 1], metallicFactor: 0.82, roughnessFactor: 0.24 },
    { name: 'emissive_accent', baseColorFactor: [1.0, 0.90, 0.52, 1], metallicFactor: 0.15, roughnessFactor: 0.15, emissiveFactor: [0.95, 0.72, 0.24] },
  ];

  const hull = new Map();

  // Chamfered 2x2 octagonal reinforced concrete pad (ground flush minY = 0.000)
  const padShape = new THREE.Shape();
  const r = 0.88, c = 0.22;
  padShape.moveTo(-r + c, -r);
  padShape.lineTo(r - c, -r);
  padShape.lineTo(r, -r + c);
  padShape.lineTo(r, r - c);
  padShape.lineTo(r - c, r);
  padShape.lineTo(-r + c, r);
  padShape.lineTo(-r, r - c);
  padShape.lineTo(-r, -r + c);
  padShape.closePath();
  const padGeo = new THREE.ExtrudeGeometry(padShape, {
    depth: 0.09, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 1,
  });
  padGeo.rotateX(Math.PI / 2);
  // rotateX(+PI/2) puts depth in [-0.09..0], with bevelThickness 0.025 -> [-0.115..+0.025]; lift by +0.115 so minY = 0.000!
  addPart(hull, 'concrete_pad', padGeo, { y: 0.115 });

  // Yellow-gold perimeter industrial containment curbing + 4 corner bollards
  for (const s of [-1, 1]) {
    addPart(hull, 'gold_trim', new THREE.BoxGeometry(1.26, 0.05, 0.055), { x: 0, y: 0.155, z: s * 0.84 });
    addPart(hull, 'gold_trim', new THREE.BoxGeometry(0.055, 0.05, 1.26), { x: s * 0.84, y: 0.155, z: 0 });
    for (const s2 of [-1, 1]) {
      addPart(hull, 'armor_dark', new THREE.CylinderGeometry(0.048, 0.058, 0.18, 6), { x: s * 0.72, y: 0.22, z: s2 * 0.72 });
    }
  }

  // Towering 4-leg tapered steel lattice derrick at [-0.34, 0.14, -0.32]
  const dx = -0.34, dz = -0.32;
  const baseY = 0.14, topY = 2.04, bSpan = 0.34, tSpan = 0.11;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const lerpedPt = (cx, cz, t) => [
    dx + cx * (bSpan + (tSpan - bSpan) * t),
    baseY + (topY - baseY) * t,
    dz + cz * (bSpan + (tSpan - bSpan) * t),
  ];
  for (const [cx, cz] of corners) {
    addStrut(hull, 'armor_steel', lerpedPt(cx, cz, 0), lerpedPt(cx, cz, 1), 0.028, 6);
  }
  const tiers = [0.28, 0.56, 0.84, 1.0];
  for (let ti = 0; ti < tiers.length; ti++) {
    const t = tiers[ti];
    const tPrev = ti === 0 ? 0.02 : tiers[ti - 1];
    for (let i = 0; i < 4; i++) {
      const [c1x, c1z] = corners[i];
      const [c2x, c2z] = corners[(i + 1) % 4];
      addStrut(hull, 'armor_steel', lerpedPt(c1x, c1z, t), lerpedPt(c2x, c2z, t), 0.017, 5);
      // X-bracing diagonal struts on each face
      addStrut(hull, 'armor_dark', lerpedPt(c1x, c1z, tPrev), lerpedPt(c2x, c2z, t), 0.013, 4);
      addStrut(hull, 'armor_dark', lerpedPt(c2x, c2z, tPrev), lerpedPt(c1x, c1z, t), 0.013, 4);
    }
  }
  // Mid-tower observation catwalk + team banner band + crown pulley block + aviation beacon
  addPart(hull, 'armor_dark', new THREE.BoxGeometry(0.50, 0.04, 0.50), { x: dx, y: 1.20, z: dz });
  addPart(hull, 'team_paint', new THREE.BoxGeometry(0.46, 0.12, 0.46), { x: dx, y: 1.29, z: dz });
  addPart(hull, 'armor_steel', new THREE.BoxGeometry(0.32, 0.12, 0.32), { x: dx, y: 2.08, z: dz });
  addPart(hull, 'gold_trim', new THREE.CylinderGeometry(0.085, 0.085, 0.08, 10), { x: dx, y: 2.18, z: dz, rx: Math.PI / 2 });
  addPart(hull, 'emissive_accent', new THREE.OctahedronGeometry(0.095, 0), { x: dx, y: 2.34, z: dz });
  // Vertical central drill pipe column
  addPart(hull, 'armor_dark', new THREE.CylinderGeometry(0.048, 0.068, 1.88, 8), { x: dx, y: 1.08, z: dz });

  // Twin Lathe-Turned Pressurized Oil Separator Tanks (front-left & front-center)
  const tankPts = [
    [0.01, 0.00], [0.22, 0.00], [0.23, 0.06], [0.23, 0.62], [0.21, 0.70], [0.14, 0.76], [0.01, 0.78],
  ].map(([rr, yy]) => new THREE.Vector2(rr, yy));
  for (const [tx, tz, sc] of [[-0.46, 0.44, 1.0], [0.04, 0.52, 0.88]]) {
    addPart(hull, 'armor_steel', new THREE.LatheGeometry(tankPts, 14), { x: tx, y: 0.14, z: tz, sx: sc, sy: sc, sz: sc });
    addPart(hull, 'team_paint', new THREE.CylinderGeometry(0.242 * sc, 0.242 * sc, 0.14 * sc, 14), { x: tx, y: 0.14 + 0.36 * sc, z: tz });
    addPart(hull, 'gold_trim', new THREE.TorusGeometry(0.235 * sc, 0.018 * sc, 6, 14), { x: tx, y: 0.14 + 0.52 * sc, z: tz, rx: Math.PI / 2 });
    addPart(hull, 'gold_trim', new THREE.TorusGeometry(0.235 * sc, 0.018 * sc, 6, 14), { x: tx, y: 0.14 + 0.18 * sc, z: tz, rx: Math.PI / 2 });
  }
  // Overhead crude transfer manifold pipes connecting drill -> tanks -> control cabin
  addStrut(hull, 'armor_dark', [dx, 0.62, dz], [-0.46, 0.62, 0.44], 0.032, 6);
  addStrut(hull, 'armor_dark', [-0.46, 0.58, 0.44], [0.04, 0.58, 0.52], 0.030, 6);
  addStrut(hull, 'gold_trim', [0.04, 0.46, 0.52], [0.46, 0.46, -0.36], 0.026, 6);

  // Sculpted Team-Painted Control & Telemetry Bunker (rear-right [0.44, 0.14, -0.44])
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-0.28, 0.0);
  cabShape.lineTo(0.28, 0.0);
  cabShape.lineTo(0.30, 0.38);
  cabShape.lineTo(0.20, 0.48);
  cabShape.lineTo(-0.22, 0.48);
  cabShape.lineTo(-0.30, 0.36);
  cabShape.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 0.42, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1,
  });
  cabGeo.translate(0, 0, -0.21);
  addPart(hull, 'team_paint', cabGeo, { x: 0.44, y: 0.14, z: -0.44 });
  addPart(hull, 'armor_dark', new THREE.BoxGeometry(0.56, 0.06, 0.46), { x: 0.44, y: 0.64, z: -0.44 });
  addPart(hull, 'emissive_accent', new THREE.BoxGeometry(0.32, 0.10, 0.04), { x: 0.44, y: 0.44, z: -0.21 });

  // Pumpjack Samson A-frame support post & wellhead collar (front-right [0.40, 0.14, 0.14])
  const px = 0.38, pz = 0.12;
  addStrut(hull, 'armor_steel', [px - 0.14, 0.14, pz - 0.12], [px, 0.78, pz], 0.028, 6);
  addStrut(hull, 'armor_steel', [px - 0.14, 0.14, pz + 0.12], [px, 0.78, pz], 0.028, 6);
  addStrut(hull, 'armor_steel', [px + 0.14, 0.14, pz - 0.12], [px, 0.78, pz], 0.028, 6);
  addStrut(hull, 'armor_steel', [px + 0.14, 0.14, pz + 0.12], [px, 0.78, pz], 0.028, 6);
  addPart(hull, 'gold_trim', new THREE.CylinderGeometry(0.065, 0.075, 0.14, 8), { x: px + 0.34, y: 0.21, z: pz });
  addPart(hull, 'armor_dark', new THREE.CylinderGeometry(0.025, 0.025, 0.56, 6), { x: px + 0.34, y: 0.46, z: pz });

  // --- PUMP ARM (articulated rocking horsehead beam at [0.38, 0.78, 0.12], local minY >= -0.09) ---
  const pumpArm = new Map();
  // Main walking I-beam
  addPart(pumpArm, 'armor_steel', new THREE.BoxGeometry(0.68, 0.075, 0.08), { x: 0.0, y: 0.02, z: 0 });
  addPart(pumpArm, 'gold_trim', new THREE.BoxGeometry(0.56, 0.025, 0.105), { x: 0.0, y: 0.065, z: 0 });
  // Sculpted curved horsehead arc on +X wellhead side
  const headShape = new THREE.Shape();
  headShape.moveTo(0.28, -0.08);
  headShape.lineTo(0.36, -0.08);
  headShape.quadraticCurveTo(0.45, 0.03, 0.38, 0.17);
  headShape.lineTo(0.26, 0.11);
  headShape.closePath();
  const headGeo = new THREE.ExtrudeGeometry(headShape, {
    depth: 0.10, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1,
  });
  headGeo.translate(0, 0, -0.05);
  addPart(pumpArm, 'team_paint', headGeo);
  // Counterweight block on -X crank end
  addPart(pumpArm, 'armor_dark', new THREE.BoxGeometry(0.14, 0.14, 0.15), { x: -0.30, y: 0.02, z: 0 });
  addPart(pumpArm, 'gold_trim', new THREE.CylinderGeometry(0.055, 0.055, 0.13, 8), { x: 0.0, y: 0.02, z: 0, rx: Math.PI / 2 });

  return packGlb({
    materials,
    nodes: [
      { name: 'hull', children: ['PumpArm'], primitives: mergeNodeBuckets(hull) },
      { name: 'PumpArm', translation: [px, 0.78, pz], primitives: mergeNodeBuckets(pumpArm) },
    ],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outDir = path.resolve('assets/models');
  fs.mkdirSync(outDir, { recursive: true });
  const targets = [
    { file: 'prism.glb', build: buildPrismGlbBuffer },
    { file: 'derrick.glb', build: buildDerrickGlbBuffer },
  ];
  for (const t of targets) {
    const buf = t.build();
    const outPath = path.join(outDir, t.file);
    fs.writeFileSync(outPath, buf);
    console.log(`Built ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
  }
}
