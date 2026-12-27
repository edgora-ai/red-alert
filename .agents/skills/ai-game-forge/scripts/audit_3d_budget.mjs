#!/usr/bin/env node
// AI Game Forge — 3D Procedural & Scene Model Budget Auditor
// Instantiates every unit & building model in Three.js headless Node to measure
// triangle counts, unmerged mesh draw-calls, material diversity, footprint & ground pivot.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

function installHeadlessCanvasStub() {
  if (typeof globalThis.document !== 'undefined') return () => {};
  const prev = globalThis.document;
  const ctx2d = new Proxy({
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, font: '',
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
  });
  globalThis.document = {
    createElement: () => ({ width: 128, height: 128, getContext: () => ctx2d }),
  };
  return () => { globalThis.document = prev; };
}

function measureObject(THREE, root) {
  root.updateMatrixWorld(true);
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  const materials = new Set();
  const box = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  let hasGeo = false;

  root.traverse(obj => {
    if (!obj.isMesh || !obj.geometry) return;
    meshes++;
    const geo = obj.geometry;
    const pos = geo.attributes?.position;
    if (pos) {
      vertices += pos.count;
      triangles += geo.index ? Math.floor(geo.index.count / 3) : Math.floor(pos.count / 3);
      geo.computeBoundingBox();
      if (geo.boundingBox) {
        tmpBox.copy(geo.boundingBox).applyMatrix4(obj.matrixWorld);
        if (!hasGeo) { box.copy(tmpBox); hasGeo = true; }
        else box.union(tmpBox);
      }
    }
    if (Array.isArray(obj.material)) obj.material.forEach(m => m && materials.add(m));
    else if (obj.material) materials.add(obj.material);
  });

  const size = hasGeo ? box.getSize(new THREE.Vector3()) : new THREE.Vector3();
  return {
    triangles,
    vertices,
    meshes,
    materials: materials.size,
    w: +size.x.toFixed(2),
    h: +size.y.toFixed(2),
    d: +size.z.toFixed(2),
    minY: hasGeo ? +box.min.y.toFixed(3) : 0,
  };
}

export async function auditProjectModels(repoRoot = process.cwd(), opts = {}) {
  const restoreDoc = installHeadlessCanvasStub();
  try {
    const THREE = await import(pathToFileURL(path.join(repoRoot, 'vendor/three.module.min.js')).href);
    const config = await import(pathToFileURL(path.join(repoRoot, 'src/config.js')).href);
    const models = await import(pathToFileURL(path.join(repoRoot, 'src/render/models.js')).href);
    let optimizer = null;
    try {
      const optMod = await import(pathToFileURL(path.join(repoRoot, 'src/engine/render3d/meshOptimizer.js')).href);
      optimizer = optMod.optimizeStaticMeshes;
    } catch { /* optional */ }

    const maxUnitTris = opts.maxUnitTris ?? 3500;
    const maxFlagshipTris = opts.maxFlagshipTris ?? 8000;
    const maxBldTris = opts.maxBldTris ?? 6500;
    const maxMeshesWarn = opts.maxMeshesWarn ?? 45;
    const flagships = new Set(['titan', 'apoc', 'kirov', 'carrier', 'vanguard', 'volkov', 'mcv', 'falcon']);

    const rows = [];
    for (const [type, def] of Object.entries(config.UNITS)) {
      const m = models.buildUnitModel(type, 'player');
      const rawMeshes = measureObject(THREE, m).meshes;
      if (optimizer) optimizer(m);
      const stats = measureObject(THREE, m);
      const triCap = flagships.has(type) ? maxFlagshipTris : maxUnitTris;
      const flags = [];
      if (stats.triangles > triCap) flags.push(`TRI>${triCap}`);
      if (stats.meshes > maxMeshesWarn) flags.push(`MESHES>${maxMeshesWarn}`);
      if (!def.fly && (stats.minY < -0.18 || stats.minY > 0.22)) flags.push(`PIVOT_Y=${stats.minY}`);
      rows.push({ kind: 'unit', type, name: def.name, fly: !!def.fly, rawMeshes, ...stats, triCap, flags });
    }
    for (const [type, def] of Object.entries(config.BUILDINGS)) {
      const m = models.buildBuildingModel(type, 'player');
      const rawMeshes = measureObject(THREE, m).meshes;
      if (optimizer) optimizer(m);
      const stats = measureObject(THREE, m);
      const flags = [];
      if (stats.triangles > maxBldTris) flags.push(`TRI>${maxBldTris}`);
      if (stats.meshes > maxMeshesWarn + 20) flags.push(`MESHES>${maxMeshesWarn + 20}`);
      if (stats.minY < -0.25 || stats.minY > 0.25) flags.push(`PIVOT_Y=${stats.minY}`);
      rows.push({ kind: 'building', type, name: def.name, fly: false, rawMeshes, ...stats, triCap: maxBldTris, flags });
    }

    const totalTris = rows.reduce((s, r) => s + r.triangles, 0);
    const avgRawMeshes = +(rows.reduce((s, r) => s + r.rawMeshes, 0) / Math.max(1, rows.length)).toFixed(1);
    const avgMeshes = +(rows.reduce((s, r) => s + r.meshes, 0) / Math.max(1, rows.length)).toFixed(1);
    const flagged = rows.filter(r => r.flags.length > 0);
    return {
      count: rows.length,
      totalTris,
      avgRawMeshes,
      avgMeshes,
      topByTris: [...rows].sort((a, b) => b.triangles - a.triangles).slice(0, 8),
      topByMeshes: [...rows].sort((a, b) => b.meshes - a.meshes).slice(0, 8),
      flagged,
      rows,
    };
  } finally {
    restoreDoc();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const rootArg = args.find(a => a.startsWith('--root='))?.slice(7) || process.cwd();
  const report = await auditProjectModels(path.resolve(rootArg));
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`=== 3D Asset Budget Audit (${report.count} models) ===`);
    console.log(`Total unique catalog tris: ${report.totalTris.toLocaleString()} | Avg meshes/model: ${report.avgRawMeshes} raw -> ${report.avgMeshes} runtime (${Math.round((1 - report.avgMeshes / Math.max(1, report.avgRawMeshes)) * 100)}% draw-call cut)`);
    console.log('\nTop 8 by Triangle Count:');
    console.log('| Kind | Type | Tris | Meshes | Mats | BBox (W×H×D) | minY | Flags |');
    console.log('| :--- | :--- | ---: | ---: | ---: | :--- | ---: | :--- |');
    for (const r of report.topByTris) {
      console.log(`| ${r.kind} | ${r.type} | ${r.triangles} | ${r.meshes} | ${r.materials} | ${r.w}×${r.h}×${r.d} | ${r.minY} | ${r.flags.join(', ') || 'OK'} |`);
    }
    console.log('\nTop 8 by Unmerged Child Meshes (Draw-Call Pressure):');
    for (const r of report.topByMeshes) {
      console.log(`- ${r.kind}/${r.type}: ${r.meshes} meshes, ${r.triangles} tris, ${r.materials} mats (${r.flags.join(', ') || 'OK'})`);
    }
    console.log(`\nBudget warnings: ${report.flagged.length}/${report.count}`);
    for (const r of report.flagged) {
      console.log(`  [WARN] ${r.kind}/${r.type}: ${r.flags.join(', ')}`);
    }
  }
}
