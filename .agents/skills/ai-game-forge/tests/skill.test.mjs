// End-to-end self-test for the ai-game-forge workspace skill package
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateGlbBuffer, buildTestGlb } from '../scripts/validate_glb_asset.mjs';
import { auditProjectModels } from '../scripts/audit_3d_budget.mjs';
import { runQualityAudit } from '../scripts/audit_game_quality.mjs';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(skillDir, '../../..');

test('SKILL.md frontmatter is valid and all relative links resolve', () => {
  const md = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  assert.match(md, /^---\nname:\s*ai-game-forge\n/, 'SKILL.md starts with valid name frontmatter');
  assert.match(md, /\ndescription:\s*>-\n/, 'SKILL.md contains description frontmatter');

  const links = [...md.matchAll(/\]\((\.\/[^)]+)\)/g)].map(m => m[1]);
  assert.ok(links.length >= 7, 'SKILL.md links to scripts, references, and templates');
  for (const rel of links) {
    const full = path.resolve(skillDir, rel);
    assert.ok(fs.existsSync(full), `linked file exists: ${rel}`);
  }
});

test('validate_glb_asset passes game-ready GLB and rejects raw AI-slop GLB defects', () => {
  const ready = buildTestGlb({
    triangles: 1850, minY: 0, maxY: 1.4,
    nodeNames: ['hull', 'turret', 'muzzle'], unlit: false, embedPngDim: 512,
  });
  const okRes = validateGlbBuffer(ready, { maxTris: 3500, maxTexDim: 1024, requireNodes: ['hull', 'turret'] });
  assert.equal(okRes.ok, true, 'compliant tank GLB passes all commercial gates');
  assert.equal(okRes.metrics.triangles, 1850);
  assert.equal(okRes.metrics.maxImageDim, 512);

  const slop = buildTestGlb({
    triangles: 148000, minY: 0.48, maxY: 2.6,
    nodeNames: ['Meshy_Export_001'], unlit: true, embedPngDim: 4096,
  });
  const failRes = validateGlbBuffer(slop, { maxTris: 3500, maxTexDim: 1024, requireNodes: ['hull', 'turret'] });
  assert.equal(failRes.ok, false, 'raw AI-slop GLB is rejected');
  const joined = failRes.errors.join('\n');
  for (const code of ['POLY_EXPLOSION', 'TEXTURE_OVERSIZED', 'UNLIT_MATERIAL', 'PIVOT_MISALIGNED', 'MISSING_REQUIRED_NODE']) {
    assert.ok(joined.includes(code), `catches ${code}`);
  }

  // Corrupt binary header check
  const bad = validateGlbBuffer(Buffer.from('not-a-glb-file-at-all'));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors[0].includes('INVALID_GLB_HEADER'));
});

test('audit_3d_budget measures all unit & building models in red-alert', async () => {
  const rep = await auditProjectModels(repoRoot);
  assert.ok(rep.count >= 40, `audited ${rep.count} models`);
  assert.ok(rep.totalTris > 50000);
  assert.ok(['titan', 'apoc', 'carrier', 'kirov'].includes(rep.topByTris[0].type), `identifies flagship as top triangle model (got ${rep.topByTris[0].type})`);
  assert.equal(rep.flagged.length, 0, 'all 45 models pass 3D triangle & draw-call budget');
  assert.ok(rep.topByMeshes[0].rawMeshes >= 100, 'captures raw unmerged mesh count on flagship');
  assert.ok(rep.topByMeshes[0].meshes < rep.topByMeshes[0].rawMeshes, 'runtime static merger reduces draw calls');
  assert.ok(rep.avgMeshes < rep.avgRawMeshes * 0.65, `avg runtime meshes (${rep.avgMeshes}) cut >=35% vs raw (${rep.avgRawMeshes})`);
});

test('audit_game_quality passes all 4 commercial engineering gates on red-alert', async () => {
  const res = await runQualityAudit(repoRoot);
  assert.equal(res.ok, true, 'all commercial gates pass');
  assert.equal(res.gates.sim.status, 'PASS');
  assert.equal(res.gates.juice.status, 'PASS');
  assert.equal(res.gates.i18n.status, 'PASS');
  assert.equal(res.gates.bundle.status, 'PASS');
});
