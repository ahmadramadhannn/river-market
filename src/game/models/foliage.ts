import * as THREE from 'three';
import type { WorldCollider } from '../../../shared/collision';
import { distanceSq2, shouldShowSmallProps } from '../../../shared/lod';
import { freezeStaticObject } from '../baking';
import type { MaterialPalette } from '../textures';

export interface FoliageBuild {
  group: THREE.Group;
  colliders: WorldCollider[];
  updateLod: (camX: number, camZ: number) => void;
  dispose: () => void;
}

/**
 * Instanced coconut palms, riverside reeds, crates, and wooden barrels (1 draw call per repeated shape).
 */
export function buildInstancedFoliageAndProps(mat: MaterialPalette): FoliageBuild {
  const group = new THREE.Group();
  group.name = 'instanced_foliage_props';

  const palmCoords: Array<[number, number, number]> = [
    [-29, 0, -2.5],
    [-22.2, 0, -1.5],
    [-14.2, 0, -1.2],
    [-20.5, 0, -16.8],
    [-11.5, 0, -17.0],
    [-3.8, 0, -17.2],
    [4.6, 0, -16.9],
    [13.8, 0, -16.5],
    [22.5, 0, -2.0],
    [30.5, 0, -1.6],
    [24.5, 0, -16.6],
    [-31, 0, 21.8], // opposite riverbank kampung palms
    [-24, 0, 23.8],
    [-16, 0, 21.5],
    [-9.2, 0, 25.0],
    [0, 0, 26.2],
    [8.8, 0, 22.3],
    [17, 0, 24.0],
    [25, 0, 21.5],
    [33, 0, 23.8],
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 4.8, 7);
  trunkGeo.translate(0, 2.4, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat.palmTrunk, palmCoords.length);
  trunks.name = 'instanced_palm_trunks';

  const frondCount = palmCoords.length * 7;
  const frondGeo = new THREE.ConeGeometry(0.62, 3.1, 4);
  frondGeo.scale(1, 1, 0.22);
  frondGeo.translate(0, 1.5, 0);
  const fronds = new THREE.InstancedMesh(frondGeo, mat.palmLeaf, frondCount);
  fronds.name = 'instanced_palm_fronds';

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const color = new THREE.Color();
  const colliders: WorldCollider[] = [];

  let fIdx = 0;
  palmCoords.forEach(([x, y, z], i) => {
    const scale = 0.9 + ((i * 37) % 30) / 100;
    const leanZ = (i % 2 === 0 ? 1 : -1) * 0.06;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, i * 0.9, leanZ);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    const topX = x - Math.sin(leanZ) * 4.7 * scale;
    const topY = y + Math.cos(leanZ) * 4.7 * scale;
    for (let f = 0; f < 7; f++) {
      dummy.position.set(topX, topY, z);
      dummy.rotation.set(1.52 + (f % 2) * 0.2, (f / 7) * Math.PI * 2 + i * 0.55, 0);
      dummy.scale.setScalar(scale * (0.86 + (f % 3) * 0.1));
      dummy.updateMatrix();
      fronds.setMatrixAt(fIdx, dummy.matrix);
      color.setHex(f % 3 === 0 ? 0x569643 : f % 3 === 1 ? 0x3e7832 : 0x67a34b);
      fronds.setColorAt(fIdx, color);
      fIdx++;
    }

    colliders.push({
      id: `palm_${i}`,
      label: 'Coconut palm',
      solid: true,
      tag: 'prop',
      shape: { kind: 'circle', cx: x, cz: z, radius: 0.42, minY: 0, maxY: 4.5 },
    });
  });
  trunks.instanceMatrix.needsUpdate = true;
  fronds.instanceMatrix.needsUpdate = true;
  if (fronds.instanceColor) fronds.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  fronds.computeBoundingSphere();
  freezeStaticObject(trunks);
  freezeStaticObject(fronds);
  group.add(trunks, fronds);

  // Riverside reeds (skip in planar reflection to save fill rate)
  const reedPositions: Array<[number, number]> = [];
  for (let x = -34; x <= 34; x += 2.3) {
    if (x > -9.2 && x < 9.2) continue; // keep main dock clear
    reedPositions.push([x + Math.sin(x) * 0.5, 1.05]);
    reedPositions.push([x + 0.7, 19.8 + Math.cos(x) * 0.45]);
  }
  const reedGeo = new THREE.ConeGeometry(0.18, 1.25, 4);
  reedGeo.translate(0, 0.5, 0);
  const reeds = new THREE.InstancedMesh(reedGeo, mat.reed, reedPositions.length);
  reeds.name = 'instanced_reeds';
  reeds.userData.skipReflection = true;
  reedPositions.forEach(([x, z], i) => {
    dummy.position.set(x, -0.35, z);
    dummy.rotation.set(Math.sin(i) * 0.08, i * 0.7, Math.cos(i) * 0.08);
    dummy.scale.set(1 + (i % 3) * 0.2, 0.8 + (i % 4) * 0.18, 1);
    dummy.updateMatrix();
    reeds.setMatrixAt(i, dummy.matrix);
  });
  reeds.instanceMatrix.needsUpdate = true;
  reeds.computeBoundingSphere();
  freezeStaticObject(reeds);
  group.add(reeds);

  // Stacked dock & warehouse wooden crates
  const cratePositions: Array<[number, number, number]> = [
    [-4.3, 0.4, -0.4],
    [-4.3, 0.96, -0.4],
    [-4.3, 0.4, 0.45],
    [4.4, 0.4, -0.35],
    [4.4, 0.4, 0.48],
    [11.4, 0.28, -4.6],
    [11.4, 0.84, -4.6],
  ];
  const crateGeo = new THREE.BoxGeometry(0.62, 0.56, 0.62);
  const crates = new THREE.InstancedMesh(crateGeo, mat.crateWood, cratePositions.length);
  crates.name = 'instanced_crates';
  crates.userData.skipReflection = true;
  cratePositions.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, (i % 3) * 0.15, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    crates.setMatrixAt(i, dummy.matrix);
  });
  crates.instanceMatrix.needsUpdate = true;
  crates.computeBoundingSphere();
  freezeStaticObject(crates);
  group.add(crates);

  // Solid colliders for every unique ground crate stack (half-extent 0.34m for 0.62m box)
  const seenCrateStacks = new Set<string>();
  cratePositions.forEach(([x, _y, z]) => {
    const key = `${x.toFixed(1)},${z.toFixed(1)}`;
    if (seenCrateStacks.has(key)) return;
    seenCrateStacks.add(key);
    colliders.push({
      id: `crate_stack_${key.replace(/[^0-9-]/g, '_')}`,
      label: 'Wooden cargo crate',
      solid: true,
      tag: 'prop',
      shape: {
        kind: 'aabb',
        minX: x - 0.36,
        maxX: x + 0.36,
        minZ: z - 0.36,
        maxZ: z + 0.36,
        minY: 0,
        maxY: 1.3,
      },
    });
  });

  // Approximate centroid of dock/warehouse wooden crates for distance culling
  const cratesCenterX = 3.5;
  const cratesCenterZ = -1.6;
  const updateLod = (camX: number, camZ: number) => {
    const distSq = distanceSq2(camX, camZ, cratesCenterX, cratesCenterZ);
    crates.visible = shouldShowSmallProps(distSq, crates.visible);
  };

  return {
    group,
    colliders,
    updateLod,
    dispose: () => {
      trunkGeo.dispose();
      frondGeo.dispose();
      reedGeo.dispose();
      crateGeo.dispose();
    },
  };
}
