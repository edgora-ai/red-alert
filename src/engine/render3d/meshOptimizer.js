// L2 Reusable 3D Render Toolkit — Static Sub-Hierarchy Mesh Merger (BufferGeometryUtils.mergeGeometries)
// Safely collapses static multi-part meshes inside each animation root via:
//   1. Exact PBR/Basic material signature deduplication (merges identical materials even across distinct instances), AND
//   2. Solid-color PBR vertex-color coalescing (bakes linear RGB into vertex colors so untextured static parts sharing
//      surface properties merge into ONE Draw Call while preserving exact shading, normal/roughness maps & emissive Bloom).
// Always preserves every animated/referenced node in userData or dynamic name patterns.

import * as THREE from '../../../vendor/three.module.min.js';
import { mergeGeometries } from '../../../vendor/three-addons/BufferGeometryUtils.js';

export const DEFAULT_DYNAMIC_NODE_PATTERN = /turret|barrel|muzzle|shield|strobe|spin|rotor|prop|leg|knee|hip|wing|arm|pump|dish|beacon|anim/i;

function collectProtected(value, out, visited = new WeakSet()) {
  if (!value || typeof value !== 'object') return;
  if (visited.has(value)) return;
  visited.add(value);
  if (value.isObject3D) { out.add(value); return; }
  if (Array.isArray(value)) {
    for (const item of value) collectProtected(item, out, visited);
    return;
  }
  for (const v of Object.values(value)) collectProtected(v, out, visited);
}

function normalizeWorldToParent(mesh, invParent) {
  if (!mesh.geometry?.attributes?.position) return null;
  const rel = new THREE.Matrix4().multiplyMatrices(invParent, mesh.matrixWorld);
  // Skip mirrored (negative-determinant) meshes so triangle winding never flips inside-out under FrontSide culling
  if (rel.determinant() < 0) return null;
  let geo = mesh.geometry.clone();
  if (geo.index) {
    const nonIdx = geo.toNonIndexed();
    geo.dispose();
    geo = nonIdx;
  }
  geo.applyMatrix4(rel);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

function bakeVertexColor(geo, mat) {
  const count = geo.attributes.position.count;
  const existing = mat.vertexColors && geo.attributes.color ? geo.attributes.color : null;
  const r = mat.color ? mat.color.r : 1;
  const g = mat.color ? mat.color.g : 1;
  const b = mat.color ? mat.color.b : 1;
  const arr = new Float32Array(count * 3);
  if (existing) {
    for (let i = 0; i < count; i++) {
      arr[i * 3] = existing.getX(i) * r;
      arr[i * 3 + 1] = existing.getY(i) * g;
      arr[i * 3 + 2] = existing.getZ(i) * b;
    }
  } else {
    for (let i = 0; i < count; i++) {
      arr[i * 3] = r;
      arr[i * 3 + 1] = g;
      arr[i * 3 + 2] = b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function harmonizeAttributes(geos) {
  const anyUv = geos.some(g => !!g.attributes.uv);
  const allColor = geos.every(g => !!g.attributes.color);
  for (const g of geos) {
    if (anyUv && !g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attr of Object.keys(g.attributes)) {
      if (attr === 'position' || attr === 'normal') continue;
      if (attr === 'uv' && anyUv) continue;
      if (attr === 'color' && allColor) continue;
      g.deleteAttribute(attr);
    }
    g.clearGroups();
  }
}

function isStaticGroup(node, protectedNodes) {
  if (node.isMesh || protectedNodes.has(node)) return false;
  if (node.userData && Object.keys(node.userData).length > 0) return false;
  return true;
}

function hasCustomCompile(mat) {
  return typeof mat.onBeforeCompile === 'function' && mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
}

function canCoalesceSolidColor(mat) {
  if (!mat || mat.isShaderMaterial || hasCustomCompile(mat)) return false;
  if (!mat.isMeshStandardMaterial && !mat.isMeshBasicMaterial) return false;
  if (mat.transparent || (mat.opacity ?? 1) < 0.999 || (mat.alphaTest ?? 0) > 0) return false;
  if (mat.blending !== undefined && mat.blending !== THREE.NormalBlending) return false;
  if (mat.fog === false || mat.depthTest === false || mat.depthWrite === false || mat.polygonOffset) return false;
  if (mat.alphaMap || mat.emissiveMap || mat.aoMap || mat.envMap || mat.bumpMap || mat.displacementMap || mat.lightMap) return false;
  if (mat.wireframe) return false;
  if (mat.isMeshStandardMaterial) {
    const emHex = mat.emissive ? mat.emissive.getHex() : 0;
    const emInt = mat.emissiveIntensity ?? 1;
    if (emHex !== 0 && emInt > 0) return false;
  }
  return true;
}

function q(v, step = 10) {
  return Math.round((Number.isFinite(v) ? v : 0) * step);
}

function pbrSurfaceTier(mat) {
  const r = Number.isFinite(mat.roughness) ? mat.roughness : 0.6;
  const m = Number.isFinite(mat.metalness) ? mat.metalness : 0.2;
  if (r < 0.46 || m > 0.72) return 'metal';
  if (m <= 0.15 && r >= 0.70) return 'matte';
  return 'armor';
}

export function optimizeStaticMeshes(root, {
  dynamicNamePattern = DEFAULT_DYNAMIC_NODE_PATTERN,
  shouldSkip = node => !!node.userData?.glbAsset,
  coalesceColors = true,
} = {}) {
  if (!root || !root.isObject3D || shouldSkip(root)) return root;
  const protectedNodes = new Set([root]);
  root.traverse(node => {
    if (node.userData && Object.keys(node.userData).length) {
      collectProtected(node.userData, protectedNodes);
    }
    if (node.name && dynamicNamePattern?.test(node.name)) {
      protectedNodes.add(node);
    }
  });

  root.updateMatrixWorld(true);

  const scopes = [];
  root.traverse(node => {
    if (protectedNodes.has(node) && !node.isMesh && node.children?.length) scopes.push(node);
  });
  scopes.reverse();

  const objIds = new Map();
  let nextObjId = 1;
  const getObjId = obj => {
    if (!obj) return 0;
    let id = objIds.get(obj);
    if (!id) { id = nextObjId++; objIds.set(obj, id); }
    return id;
  };

  const getMaterialBucketKey = (mat, castShadow, receiveShadow) => {
    const sh = `${castShadow ? 1 : 0}:${receiveShadow ? 1 : 0}`;
    if (hasCustomCompile(mat)) {
      return `ref:${getObjId(mat)}:${sh}`;
    }
    if (coalesceColors && canCoalesceSolidColor(mat)) {
      if (mat.isMeshStandardMaterial) {
        return `vc:std:${getObjId(mat.map)}:${getObjId(mat.normalMap)}:${getObjId(mat.roughnessMap)}:${getObjId(mat.metalnessMap)}:${mat.flatShading ? 1 : 0}:${mat.side}:${pbrSurfaceTier(mat)}:${sh}`;
      }
      return `vc:bas:${getObjId(mat.map)}:${mat.side}:${sh}`;
    }
    if (mat.isMeshStandardMaterial || mat.isMeshBasicMaterial) {
      const col = mat.color ? mat.color.getHex() : 0xffffff;
      const em = mat.emissive ? mat.emissive.getHex() : 0;
      const emI = mat.emissive ? q(mat.emissiveIntensity ?? 1, 20) : 0;
      const ns = mat.normalMap && mat.normalScale ? `${q(mat.normalScale.x, 10)},${q(mat.normalScale.y, 10)}` : '0';
      return `sig:${mat.type}:${col}:${em}:${emI}:${getObjId(mat.map)}:${getObjId(mat.normalMap)}:${ns}:${getObjId(mat.roughnessMap)}:${getObjId(mat.metalnessMap)}:${getObjId(mat.emissiveMap)}:${getObjId(mat.alphaMap)}:${q(mat.roughness ?? 0, 20)}:${q(mat.metalness ?? 0, 20)}:${mat.flatShading ? 1 : 0}:${mat.transparent ? 1 : 0}:${q(mat.opacity ?? 1, 50)}:${mat.blending}:${mat.depthWrite ? 1 : 0}:${mat.side}:${mat.vertexColors ? 1 : 0}:${mat.wireframe ? 1 : 0}:${q(mat.envMapIntensity ?? 1, 10)}:${sh}`;
    }
    return `ref:${getObjId(mat)}:${sh}`;
  };

  for (const scope of scopes) {
    scope.updateMatrixWorld(true);
    const invScope = new THREE.Matrix4().copy(scope.matrixWorld).invert();
    const buckets = new Map();

    const walk = (parent) => {
      for (const child of parent.children) {
        if (child.visible === false) continue;
        if (protectedNodes.has(child)) continue;
        if (child.isMesh) {
          if (!child.geometry || !child.material || Array.isArray(child.material)) continue;
          if (child.children.length > 0) continue;
          if (child.material.isShaderMaterial || (child.material.transparent && child.material.blending !== THREE.AdditiveBlending)) continue;
          if (child.renderOrder !== 0) continue;
          const key = getMaterialBucketKey(child.material, child.castShadow, child.receiveShadow);
          let list = buckets.get(key);
          if (!list) { list = []; buckets.set(key, list); }
          list.push(child);
        } else if (isStaticGroup(child, protectedNodes)) {
          walk(child);
        }
      }
    };
    walk(scope);

    for (const [key, list] of buckets.entries()) {
      if (list.length < 2) continue;
      const isVcBucket = key.startsWith('vc:');
      const firstHex = list[0].material.color ? list[0].material.color.getHex() : 0xffffff;
      const needsVertexColors = isVcBucket && list.some(m =>
        (m.material.color ? m.material.color.getHex() : 0xffffff) !== firstHex || !!m.material.vertexColors,
      );

      const geos = [];
      let valid = true;
      for (const m of list) {
        const g = normalizeWorldToParent(m, invScope);
        if (!g) { valid = false; break; }
        if (needsVertexColors) bakeVertexColor(g, m.material);
        geos.push(g);
      }
      if (!valid) {
        for (const g of geos) g.dispose();
        continue;
      }
      harmonizeAttributes(geos);
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;

      const proto = list[0];
      let targetMat = proto.material;
      if (needsVertexColors) {
        targetMat = proto.material.clone();
        targetMat.color.setHex(0xffffff);
        targetMat.vertexColors = true;
        if (targetMat.isMeshStandardMaterial) {
          let sumR = 0, sumM = 0, sumE = 0, sumNx = 0, sumNy = 0;
          for (const m of list) {
            sumR += Number.isFinite(m.material.roughness) ? m.material.roughness : 0.6;
            sumM += Number.isFinite(m.material.metalness) ? m.material.metalness : 0.3;
            sumE += Number.isFinite(m.material.envMapIntensity) ? m.material.envMapIntensity : 0.85;
            if (m.material.normalScale) {
              sumNx += m.material.normalScale.x;
              sumNy += m.material.normalScale.y;
            }
          }
          targetMat.roughness = sumR / list.length;
          targetMat.metalness = sumM / list.length;
          targetMat.envMapIntensity = sumE / list.length;
          if (targetMat.normalMap && targetMat.normalScale) {
            targetMat.normalScale.set(sumNx / list.length, sumNy / list.length);
          }
        }
        targetMat.userData = {};
      }
      const combined = new THREE.Mesh(merged, targetMat);
      combined.castShadow = proto.castShadow;
      combined.receiveShadow = proto.receiveShadow;

      const removedGeos = new Set();
      const removedMats = new Set();
      for (const old of list) {
        old.parent?.remove(old);
        if (old.geometry && !old.geometry.userData?.shared) removedGeos.add(old.geometry);
        if (old.material && old.material !== targetMat && !old.material.userData?.shared) removedMats.add(old.material);
      }
      scope.add(combined);

      if (removedGeos.size || removedMats.size) {
        const stillRefGeos = new Set();
        const stillRefMats = new Set();
        root.traverse(n => {
          if (!n.isMesh) return;
          if (n.geometry) stillRefGeos.add(n.geometry);
          if (n.material) {
            if (Array.isArray(n.material)) { for (const mt of n.material) stillRefMats.add(mt); }
            else stillRefMats.add(n.material);
          }
        });
        for (const g of removedGeos) {
          if (!stillRefGeos.has(g)) g.dispose?.();
        }
        for (const mt of removedMats) {
          if (!stillRefMats.has(mt)) mt.dispose?.();
        }
      }
    }

    // Prune now-empty static sub-groups
    const prune = (parent) => {
      for (let i = parent.children.length - 1; i >= 0; i--) {
        const ch = parent.children[i];
        if (isStaticGroup(ch, protectedNodes)) {
          prune(ch);
          if (ch.children.length === 0) parent.remove(ch);
        }
      }
    };
    prune(scope);
  }
  return root;
}
