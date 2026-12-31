import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  INTERIOR_ATLAS_COLS,
  INTERIOR_ATLAS_ROWS,
  INTERIOR_ATLAS_SIZE,
  buildInteriorWindowsMesh,
  computeAtlasCellUv,
  computeInteriorWindowMatrix,
  hashWindowId,
  mulberry32,
  type InteriorWindowSpec,
} from './interiorMapping';

test('interior mapping PRNG and window ID hashing are deterministic', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assert.deepEqual(
    [a(), a(), a()],
    [b(), b(), b()]
  );
  assert.equal(hashWindowId('house_0_win_f1'), hashWindowId('house_0_win_f1'));
  assert.notEqual(hashWindowId('house_0_win_f1'), hashWindowId('house_0_win_s1'));
});

test('atlas cell UVs stay strictly inside padded cell bounds to prevent bleeding', () => {
  const cellW = 1 / INTERIOR_ATLAS_COLS;
  const cellH = 1 / INTERIOR_ATLAS_ROWS;
  for (let row = 0; row < INTERIOR_ATLAS_ROWS; row++) {
    for (let col = 0; col < INTERIOR_ATLAS_COLS; col++) {
      const lo = computeAtlasCellUv(0, 0, col, row, INTERIOR_ATLAS_SIZE);
      const hi = computeAtlasCellUv(1, 1, col, row, INTERIOR_ATLAS_SIZE);
      assert.ok(lo.u > col * cellW && hi.u < (col + 1) * cellW);
      assert.ok(lo.v > row * cellH && hi.v < (row + 1) * cellH);
    }
  }
});

test('computeInteriorWindowMatrix aligns outward normal and scale properly', () => {
  const m = computeInteriorWindowMatrix(null, 2, 1.5, 3, Math.PI / 2, 0.84, 0.72);
  const pos = new THREE.Vector3().applyMatrix4(m);
  const normal = new THREE.Vector3(0, 0, 1).transformDirection(m);
  const sx = new THREE.Vector3(1, 0, 0).multiplyScalar(1);
  sx.setFromMatrixColumn(m, 0);
  const sy = new THREE.Vector3().setFromMatrixColumn(m, 1);

  assert.ok(pos.distanceTo(new THREE.Vector3(2, 1.5, 3)) < 1e-6);
  assert.ok(normal.distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-6);
  assert.ok(Math.abs(sx.length() - 0.84) < 1e-6);
  assert.ok(Math.abs(sy.length() - 0.72) < 1e-6);
});

test('buildInteriorWindowsMesh creates 1 InstancedMesh with room attributes and night glow control', () => {
  const specs: InteriorWindowSpec[] = [
    { id: 'win_a', matrix: computeInteriorWindowMatrix(null, 0, 1.4, 2, 0, 0.85, 0.72), width: 0.85, height: 0.72 },
    { id: 'win_b', matrix: computeInteriorWindowMatrix(null, 4, 1.4, 2, Math.PI, 0.84, 0.68), width: 0.84, height: 0.68, styleIndex: 3 },
  ];
  const built = buildInteriorWindowsMesh(specs);
  try {
    assert.equal(built.count, 2);
    assert.equal(built.mesh.count, 2);
    const attr = built.mesh.geometry.getAttribute('aRoomData') as THREE.InstancedBufferAttribute;
    assert.ok(attr);
    assert.equal(attr.getX(1), 3); // Surau explicit style preserved
    assert.equal(attr.getY(1), 1); // Surau lit at night

    built.setNightGlow(0.75);
    const mat = built.mesh.material as THREE.ShaderMaterial;
    assert.equal(mat.uniforms.uNightGlow.value, 0.75);
  } finally {
    built.dispose();
  }
});
