#!/usr/bin/env node
// AI Game Forge — Zero-Dependency glTF 2.0 Binary (.glb) Commercial Asset Validator
// Enforces hard budgets on external AI-generated 3D assets (Hunyuan3D / Meshy / Tripo / Blender):
//   - File size budget, triangle budget, draw-call primitive budget
//   - Embedded PNG/JPEG/WebP texture resolution cap
//   - Ground-contact upright pivot alignment (minY)
//   - Required articulated node naming contract (e.g. hull, turret, muzzle)
//   - PBR material check (flags unlit/baked-lighting shortcuts)

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942;  // "BIN\0"

function probeImageDimensions(buf) {
  if (!buf || buf.length < 16) return null;
  // PNG: 89 50 4E 47 ... IHDR width@16, height@20 (big-endian)
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length >= 24) {
    return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // WebP: "RIFF....WEBP"
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' && buf.length >= 30) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return { format: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
  }
  // JPEG: FF D8 ... scan SOF0/SOF2
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return { format: 'jpeg', height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

export function validateGlbBuffer(buf, opts = {}) {
  const maxKb = opts.maxKb ?? 600;
  const maxTris = opts.maxTris ?? 3500;
  const maxPrimitives = opts.maxPrimitives ?? 12;
  const maxTexDim = opts.maxTexDim ?? 1024;
  const requireNodes = opts.requireNodes ?? [];
  const airUnit = !!opts.airUnit;

  const errors = [];
  const warnings = [];
  if (!Buffer.isBuffer(buf) || buf.length < 20) {
    return { ok: false, errors: ['INVALID_GLB: file smaller than 20 bytes'], warnings, metrics: {} };
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== GLB_MAGIC || version !== 2) {
    return { ok: false, errors: [`INVALID_GLB_HEADER: magic=0x${magic.toString(16)}, version=${version}`], warnings, metrics: {} };
  }
  if (totalLen > buf.length) {
    errors.push(`TRUNCATED_GLB: header length ${totalLen} > file size ${buf.length}`);
  }

  let offset = 12;
  let gltf = null;
  let binChunk = Buffer.alloc(0);
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + chunkLen);
    if (chunkType === CHUNK_JSON) {
      try { gltf = JSON.parse(buf.toString('utf8', dataStart, dataEnd)); }
      catch (err) { return { ok: false, errors: [`INVALID_JSON_CHUNK: ${err.message}`], warnings, metrics: {} }; }
    } else if (chunkType === CHUNK_BIN) {
      binChunk = buf.subarray(dataStart, dataEnd);
    }
    offset = dataStart + chunkLen;
  }
  if (!gltf) return { ok: false, errors: ['MISSING_JSON_CHUNK'], warnings, metrics: {} };

  const accessors = gltf.accessors || [];
  const meshes = gltf.meshes || [];
  const nodes = gltf.nodes || [];
  const materials = gltf.materials || [];
  const images = gltf.images || [];
  const bufferViews = gltf.bufferViews || [];
  const extensionsUsed = gltf.extensionsUsed || [];

  let triangles = 0;
  let primitives = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

  for (const mesh of meshes) {
    for (const prim of (mesh.primitives || [])) {
      primitives++;
      const mode = prim.mode ?? 4; // 4 = TRIANGLES
      if (prim.indices != null && accessors[prim.indices]) {
        const cnt = accessors[prim.indices].count || 0;
        triangles += mode === 4 ? Math.floor(cnt / 3) : Math.max(0, cnt - 2);
      } else if (prim.attributes?.POSITION != null && accessors[prim.attributes.POSITION]) {
        const cnt = accessors[prim.attributes.POSITION].count || 0;
        triangles += mode === 4 ? Math.floor(cnt / 3) : Math.max(0, cnt - 2);
      }
      const posAcc = prim.attributes?.POSITION != null ? accessors[prim.attributes.POSITION] : null;
      if (posAcc?.min?.length === 3 && posAcc?.max?.length === 3) {
        minX = Math.min(minX, posAcc.min[0]); maxX = Math.max(maxX, posAcc.max[0]);
        minY = Math.min(minY, posAcc.min[1]); maxY = Math.max(maxY, posAcc.max[1]);
        minZ = Math.min(minZ, posAcc.min[2]); maxZ = Math.max(maxZ, posAcc.max[2]);
      }
    }
  }

  // Embedded image resolution inspection
  let maxImageDim = 0;
  const imageReport = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (img.bufferView != null && bufferViews[img.bufferView]) {
      const bv = bufferViews[img.bufferView];
      const start = bv.byteOffset || 0;
      const slice = binChunk.subarray(start, start + bv.byteLength);
      const dims = probeImageDimensions(slice);
      if (dims) {
        maxImageDim = Math.max(maxImageDim, dims.width, dims.height);
        imageReport.push({ index: i, ...dims, kb: +(bv.byteLength / 1024).toFixed(1) });
      }
    }
  }

  const sizeKb = +(buf.length / 1024).toFixed(1);
  const nodeNames = new Set(nodes.map(n => (n.name || '').toLowerCase()).filter(Boolean));
  const hasDraco = extensionsUsed.includes('KHR_draco_mesh_compression');
  const hasUnlit = extensionsUsed.includes('KHR_materials_unlit') || materials.some(m => m.extensions?.KHR_materials_unlit);
  const hasPbr = materials.some(m => m.pbrMetallicRoughness);

  // Hard Commercial Gates
  if (sizeKb > maxKb) errors.push(`SIZE_EXCEEDED: ${sizeKb}KB > ${maxKb}KB (apply Blender Decimate + Draco + WebP textures)`);
  if (triangles > maxTris) errors.push(`POLY_EXPLOSION: ${triangles} tris > ${maxTris} budget (raw AI mesh must be retopologized/decimated)`);
  if (triangles === 0) errors.push('EMPTY_MESH: 0 triangles found');
  if (primitives > maxPrimitives) warnings.push(`DRAW_CALL_PRESSURE: ${primitives} primitives > ${maxPrimitives} (merge static materials/parts)`);
  if (maxImageDim > maxTexDim) errors.push(`TEXTURE_OVERSIZED: ${maxImageDim}px > ${maxTexDim}px cap (downscale to <=${maxTexDim}px WebP/KTX2)`);
  if (hasUnlit) errors.push('UNLIT_MATERIAL: KHR_materials_unlit detected (AI baked-lighting shortcut breaks dynamic scene lights)');
  if (materials.length > 0 && !hasPbr) warnings.push('MISSING_PBR: no pbrMetallicRoughness material found');
  if (!airUnit && Number.isFinite(minY) && (minY < -0.15 || minY > 0.15)) {
    errors.push(`PIVOT_MISALIGNED: ground minY=${minY.toFixed(3)} (expected within [-0.15, +0.15] so unit rests flush on terrain)`);
  }
  for (const req of requireNodes) {
    if (!nodeNames.has(req.toLowerCase())) {
      errors.push(`MISSING_REQUIRED_NODE: "${req}" not found (found: ${[...nodeNames].join(', ') || 'none'})`);
    }
  }
  if (sizeKb > 150 && !hasDraco) warnings.push('NO_DRACO: consider KHR_draco_mesh_compression for faster WebGL load');

  const metrics = {
    sizeKb,
    triangles,
    meshes: meshes.length,
    primitives,
    materials: materials.length,
    images: images.length,
    maxImageDim,
    hasDraco,
    hasPbr,
    nodeNames: [...nodeNames],
    bbox: Number.isFinite(minY)
      ? { w: +(maxX - minX).toFixed(2), h: +(maxY - minY).toFixed(2), d: +(maxZ - minZ).toFixed(2), minY: +minY.toFixed(3) }
      : null,
    imageReport,
  };
  return { ok: errors.length === 0, errors, warnings, metrics };
}

// Helper: builds a minimal valid glTF 2.0 binary (.glb) buffer for pipeline/unit tests
export function buildTestGlb({
  triangles = 120,
  minY = 0,
  maxY = 1.0,
  nodeNames = ['hull', 'turret'],
  unlit = false,
  embedPngDim = null,
} = {}) {
  const vertexCount = triangles * 3;
  const posMin = [-0.8, minY, -0.6];
  const posMax = [0.8, maxY, 0.6];
  // Compact BIN buffer: we store metadata-valid accessor + optional fake PNG IHDR header
  const parts = [];
  const bufferViews = [];
  const images = [];
  let byteOffset = 0;

  // Minimal 36-byte position buffer slice (for valid BIN chunk)
  const dummyPos = Buffer.alloc(36);
  parts.push(dummyPos);
  bufferViews.push({ buffer: 0, byteOffset, byteLength: dummyPos.length });
  byteOffset += dummyPos.length;

  if (embedPngDim) {
    const png = Buffer.alloc(24);
    png[0] = 0x89; png[1] = 0x50; png[2] = 0x4e; png[3] = 0x47;
    png.writeUInt32BE(embedPngDim, 16);
    png.writeUInt32BE(embedPngDim, 20);
    parts.push(png);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: png.length });
    images.push({ bufferView: bufferViews.length - 1, mimeType: 'image/png' });
    byteOffset += png.length;
  }

  let bin = Buffer.concat(parts);
  const binPad = (4 - (bin.length % 4)) % 4;
  if (binPad) bin = Buffer.concat([bin, Buffer.alloc(binPad)]);

  const gltf = {
    asset: { version: '2.0', generator: 'ai-game-forge-test' },
    scene: 0,
    scenes: [{ nodes: nodeNames.map((_, i) => i) }],
    nodes: nodeNames.map((name, i) => ({ name, ...(i === 0 ? { mesh: 0 } : {}) })),
    meshes: [{
      name: 'unit_mesh',
      primitives: [{ attributes: { POSITION: 0 }, material: 0, mode: 4 }],
    }],
    materials: [{
      name: 'armor_pbr',
      ...(unlit
        ? { extensions: { KHR_materials_unlit: {} } }
        : { pbrMetallicRoughness: { baseColorFactor: [0.4, 0.5, 0.6, 1], metallicFactor: 0.6, roughnessFactor: 0.45 } }),
    }],
    ...(unlit ? { extensionsUsed: ['KHR_materials_unlit'] } : {}),
    accessors: [{
      bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min: posMin, max: posMax,
    }],
    bufferViews,
    ...(images.length ? { images } : {}),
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--'));
  if (!file) {
    console.error('Usage: node validate_glb_asset.mjs <model.glb> [--max-tris=3500] [--max-kb=600] [--max-tex=1024] [--require-nodes=hull,turret] [--air]');
    process.exit(2);
  }
  const numArg = (name, def) => {
    const raw = args.find(a => a.startsWith(`--${name}=`));
    return raw ? Number(raw.split('=')[1]) : def;
  };
  const reqRaw = args.find(a => a.startsWith('--require-nodes='))?.slice(16) || '';
  const opts = {
    maxTris: numArg('max-tris', 3500),
    maxKb: numArg('max-kb', 600),
    maxTexDim: numArg('max-tex', 1024),
    requireNodes: reqRaw ? reqRaw.split(',').filter(Boolean) : [],
    airUnit: args.includes('--air'),
  };
  const buf = fs.readFileSync(path.resolve(file));
  const res = validateGlbBuffer(buf, opts);
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.ok ? 0 : 1);
}
