import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { MaterialPalette } from '../textures';
import { SHOP_FLOOR_LOCAL_Y } from './decalPlan';
import { buildVillageAndDockDecals } from './decals';

function stubPalette() {
  const decalMaterial = new THREE.MeshStandardMaterial();
  const tile = { u0: 0, v0: 0, rx: 1, ry: 1, roughness: 0.8, metalness: 0 };
  const decalTiles = {
    moss: tile,
    stain: tile,
    leaves: tile,
    crack: tile,
    poster: tile,
    chalk: tile,
  };
  return {
    decalMaterial,
    decalTiles,
    dispose: () => decalMaterial.dispose(),
  } as unknown as MaterialPalette;
}

test('shop floor decals merge into one boat-local mesh that follows barge position and rotation', () => {
  const mat = stubPalette();
  const build = buildVillageAndDockDecals(mat, [], []);
  try {
    assert.equal(build.boatMeshes.length, 1);
    assert.equal(build.boatMeshes[0].name, 'decal_shop_interior');
    assert.equal(build.boatGroup.children.length, 1);
    assert.ok(build.boatMeshes.every((m) => m.material === mat.decalMaterial));
    assert.ok(build.zoneMeshes.every((m) => m.material === mat.decalMaterial));

    const barge = new THREE.Group();
    barge.position.set(0, -0.35, 15.8);
    barge.rotation.set(0.02, 0, -0.01);
    barge.add(build.boatGroup);
    barge.updateMatrixWorld(true);

    const mesh = build.boatMeshes[0];
    const pos = mesh.geometry.getAttribute('position');
    const vLocal = new THREE.Vector3();
    const vFromMesh = new THREE.Vector3();
    for (const idx of [0, Math.floor(pos.count * 0.5), pos.count - 1]) {
      vLocal.fromBufferAttribute(pos, idx);
      vFromMesh.copy(vLocal).applyMatrix4(mesh.matrixWorld);
      const expected = vLocal.clone().applyMatrix4(barge.matrixWorld);
      assert.ok(vFromMesh.distanceTo(expected) < 1e-6, 'boat decal matrixWorld must match barge transform');
    }

    // Move barge across river and verify mesh matrixWorld follows without manual mesh updates
    barge.position.set(0, -0.35, 6.2);
    barge.updateMatrixWorld(true);
    vLocal.fromBufferAttribute(pos, 0);
    vFromMesh.copy(vLocal).applyMatrix4(mesh.matrixWorld);
    assert.ok(vFromMesh.distanceTo(vLocal.clone().applyMatrix4(barge.matrixWorld)) < 1e-6);

    // Boat-local decal quads stay just above local tiled floor surface (0.54 + lift)
    const yMin = mesh.geometry.boundingBox!.min.y;
    const yMax = mesh.geometry.boundingBox!.max.y;
    assert.ok(yMin > SHOP_FLOOR_LOCAL_Y && yMax < SHOP_FLOOR_LOCAL_Y + 0.03, `boat decal local y range ${yMin}..${yMax}`);
    assert.equal(mesh.matrixWorldAutoUpdate, true);
  } finally {
    build.dispose();
    mat.dispose();
  }
});
