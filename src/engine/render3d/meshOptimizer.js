// L2 Reusable 3D Render Toolkit — Static Sub-Hierarchy Mesh Merger (BufferGeometryUtils.mergeGeometries)
// Safely collapses static multi-part meshes sharing the same Material into ONE draw call per material
// inside each animation root, while preserving every animated/referenced node in userData or name pattern.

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

export function optimizeStaticMeshes(root, {
  dynamicNamePattern = DEFAULT_DYNAMIC_NODE_PATTERN,
  shouldSkip = node => !!node.userData?.glbAsset,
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

  // Every protected container (root, turret, barrel, hip, knee, etc.) is a merge scope.
  // Within each scope, traverse static descendants (stopping at nested protected sub-roots)
  // and merge all static leaf meshes sharing (material, castShadow, receiveShadow).
  const scopes = [];
  root.traverse(node => {
    if (protectedNodes.has(node) && !node.isMesh && node.children?.length) scopes.push(node);
  });
  scopes.reverse();

  const matIds = new Map();
  let nextMatId = 1;
  const getMatId = mat => {
    let id = matIds.get(mat);
    if (!id) { id = nextMatId++; matIds.set(mat, id); }
    return id;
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
          const key = `${getMatId(child.material)}:${child.castShadow ? 1 : 0}:${child.receiveShadow ? 1 : 0}`;
          let list = buckets.get(key);
          if (!list) { list = []; buckets.set(key, list); }
          list.push(child);
        } else if (isStaticGroup(child, protectedNodes)) {
          walk(child);
        }
      }
    };
    walk(scope);

    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const geos = [];
      let valid = true;
      for (const m of list) {
        const g = normalizeWorldToParent(m, invScope);
        if (!g) { valid = false; break; }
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
      const combined = new THREE.Mesh(merged, proto.material);
      combined.castShadow = proto.castShadow;
      combined.receiveShadow = proto.receiveShadow;
      const removedGeos = new Set();
      for (const old of list) {
        old.parent?.remove(old);
        if (old.geometry && !old.geometry.userData?.shared) removedGeos.add(old.geometry);
      }
      scope.add(combined);
      if (removedGeos.size) {
        const stillReferenced = new Set();
        root.traverse(n => { if (n.isMesh && n.geometry) stillReferenced.add(n.geometry); });
        for (const g of removedGeos) {
          if (!stillReferenced.has(g)) g.dispose?.();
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
