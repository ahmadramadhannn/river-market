import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { MaterialPalette } from './textures';
import { buildInstancedFoliageAndProps } from './models/foliage';
import {
  buildLaundryWindZone,
  createLaundryWindMaterial,
  type WindTimeUniform,
} from './wind';
import type { StaticPartSpec } from './geometryMerge';

function stubFoliagePalette() {
  const m = () => new THREE.MeshStandardMaterial({ color: 0xffffff });
  const mats = [m(), m(), m(), m()];
  return {
    mat: {
      palmLeaf: mats[0],
      palmTrunk: mats[1],
      reed: mats[2],
      crateWood: mats[3],
    } as unknown as MaterialPalette,
    dispose: () => mats.forEach((x) => x.dispose()),
  };
}

function runVertexShaderHook(mat: THREE.MeshStandardMaterial, windTime: WindTimeUniform) {
  const shader = {
    uniforms: {} as Record<string, { value: number }>,
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader: '',
  };
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as never);
  assert.equal(shader.uniforms.uWindTime, windTime, 'wind uniform object must be shared by reference');
  assert.ok(shader.vertexShader.includes('uniform float uWindTime;'));
  assert.ok(shader.vertexShader.includes('aWind'));
  return shader.vertexShader;
}

test('palm fronds and reeds get per-instance wind attributes, shared time uniform, and unchanged geometry/colliders', () => {
  const windTime = { value: 0 };
  const a = stubFoliagePalette();
  const b = stubFoliagePalette();
  const buildWind = buildInstancedFoliageAndProps(a.mat, windTime);
  const buildPlain = buildInstancedFoliageAndProps(b.mat, undefined);
  try {
    assert.deepEqual(buildWind.colliders, buildPlain.colliders, 'foliage colliders must be unchanged by wind');

    const fronds = buildWind.group.getObjectByName('instanced_palm_fronds') as THREE.InstancedMesh;
    const plainFronds = buildPlain.group.getObjectByName('instanced_palm_fronds') as THREE.InstancedMesh;
    assert.deepEqual(
      Array.from(fronds.instanceMatrix.array),
      Array.from(plainFronds.instanceMatrix.array),
      'frond instance transforms unchanged'
    );

    const frondWind = fronds.geometry.getAttribute('aWind') as THREE.InstancedBufferAttribute;
    assert.ok(frondWind);
    assert.equal(frondWind.isInstancedBufferAttribute, true);
    assert.equal(frondWind.itemSize, 2);
    assert.equal(frondWind.count, fronds.count);
    const frondPhases = new Set<number>();
    const frondFlex = new Set<number>();
    for (let i = 0; i < frondWind.count; i++) {
      frondPhases.add(frondWind.getX(i));
      frondFlex.add(frondWind.getY(i));
    }
    assert.equal(frondPhases.size, fronds.count, 'every frond instance has its own phase');
    assert.ok(frondFlex.size >= 3, 'frond flexibility varies per instance');

    const reeds = buildWind.group.getObjectByName('instanced_reeds') as THREE.InstancedMesh;
    const reedWind = reeds.geometry.getAttribute('aWind') as THREE.InstancedBufferAttribute;
    assert.ok(reedWind);
    assert.equal(reedWind.count, reeds.count);
    assert.equal(new Set(Array.from({ length: reedWind.count }, (_, i) => reedWind.getX(i))).size, reedWind.count);

    fronds.geometry.computeBoundingBox();
    const fyMin = fronds.geometry.boundingBox!.min.y;
    const fyMax = fronds.geometry.boundingBox!.max.y;
    assert.ok(Math.pow(Math.max(0, Math.min(1, (fyMin + 0.05) / 3.1)), 2) < 1e-6, 'frond base weight is ~0');
    assert.ok(Math.pow(Math.max(0, Math.min(1, (fyMax + 0.05) / 3.1)), 2) > 1 - 1e-6, 'frond tip weight is ~1');

    reeds.geometry.computeBoundingBox();
    const ryMin = reeds.geometry.boundingBox!.min.y;
    const ryMax = reeds.geometry.boundingBox!.max.y;
    assert.ok(Math.pow(Math.max(0, Math.min(1, (ryMin + 0.125) / 1.25)), 2) < 1e-6, 'reed base weight is ~0');
    assert.ok(Math.pow(Math.max(0, Math.min(1, (ryMax + 0.125) / 1.25)), 2) > 1 - 1e-6, 'reed tip weight is ~1');

    const palmShader = runVertexShaderHook(a.mat.palmLeaf, windTime);
    assert.ok(palmShader.includes('transformed.x += windW * sway * flex;'));
    const reedShader = runVertexShaderHook(a.mat.reed, windTime);
    assert.ok(reedShader.includes('windW * (sin(uWindTime'));
    assert.notEqual(a.mat.palmLeaf.customProgramCacheKey(), a.mat.reed.customProgramCacheKey());
  } finally {
    buildWind.dispose();
    buildPlain.dispose();
    a.dispose();
    b.dispose();
  }
});

test('laundry zones merge into 1 mesh per zone with rope edge pinned (weight 0) and hem moving (weight 1)', () => {
  const windTime = { value: 0 };
  const mat = createLaundryWindMaterial(windTime);
  const parts: StaticPartSpec[] = [
    { name: 'c0', geometry: new THREE.BoxGeometry(0.44, 0.6, 0.03, 1, 4, 1), material: new THREE.MeshStandardMaterial({ color: '#e07a5f' }), position: [0, 2.12 - 0.3, 21.2] },
    { name: 'c1', geometry: new THREE.BoxGeometry(0.44, 0.48, 0.03, 1, 4, 1), material: new THREE.MeshStandardMaterial({ color: '#81b29a' }), position: [0.6, 2.12 - 0.24, 21.2] },
  ];
  const built = buildLaundryWindZone('test_laundry', parts, [], mat);
  try {
    assert.equal(built.group.name, 'baked_zone_test_laundry');
    assert.equal(built.group.children.length, 1, 'zone merges into a single draw call mesh');
    assert.equal(built.mesh.material, mat);
    assert.ok(built.mesh.geometry.boundingSphere && built.mesh.geometry.boundingSphere.radius > 0.5);

    const pos = built.mesh.geometry.getAttribute('position');
    const wind = built.mesh.geometry.getAttribute('aWind');
    const col = built.mesh.geometry.getAttribute('color');
    assert.equal(wind.itemSize, 3);
    assert.equal(wind.count, pos.count);
    assert.ok(col, 'vertex AO colors baked');

    const half = Math.floor(pos.count / 2);
    const sliceWeights = (start: number, end: number) => {
      const topYs = [];
      const botYs = [];
      const phases = new Set<number>();
      for (let i = start; i < end; i++) {
        const w = wind.getX(i);
        assert.ok(w >= 0 && w <= 1);
        phases.add(+wind.getY(i).toFixed(6));
        if (w === 0) topYs.push(pos.getY(i));
        if (w === 1) botYs.push(pos.getY(i));
      }
      assert.ok(topYs.length > 0 && botYs.length > 0);
      const topMax = Math.max(...topYs);
      const topMin = Math.min(...topYs);
      const botMax = Math.max(...botYs);
      assert.ok(topMax - topMin < 0.01, 'pinned vertices all sit on the rope edge');
      assert.ok(botMax < topMin - 0.4, 'hem vertices hang below pinned rope edge');
      return { phaseCount: phases.size, firstPhase: wind.getY(start) };
    };

    const s0 = sliceWeights(0, half);
    const s1 = sliceWeights(half, pos.count);
    assert.equal(s0.phaseCount, 1, 'phase constant within one cloth piece');
    assert.equal(s1.phaseCount, 1, 'phase constant within second cloth piece');
    assert.notEqual(s0.firstPhase, s1.firstPhase, 'different cloth pieces have different phases');

    const shaderMat = mat;
    const vs = (() => {
      const sh = { uniforms: {} as Record<string, { value: number }>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '' };
      shaderMat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as never);
      assert.equal(sh.uniforms.uWindTime, windTime);
      return sh.vertexShader;
    })();
    assert.ok(vs.includes('transformed.z += dz;'));
  } finally {
    built.dispose();
    for (const m of parts.map((p) => p.material)) m.dispose();
    mat.dispose();
  }
});
