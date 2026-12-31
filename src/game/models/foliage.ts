import * as THREE from 'three';
import type { WorldCollider } from '../../../shared/collision';
import { freezeStaticObject } from '../baking';
import type { MaterialPalette } from '../textures';
import { applyPalmFrondWind, applyReedWind, type WindTimeUniform } from '../wind';
import { buildInstancedBroadTrees } from './broadTrees';
import { VILLAGE_EXTRA_PALMS, VILLAGE_SCENIC_BANK_PALMS } from './villagePlan';

export interface FoliageBuild {
  group: THREE.Group;
  colliders: WorldCollider[];
  dispose: () => void;
}

/**
 * Instanced coconut palms, riverside reeds, crates, and wooden barrels (1 draw call per repeated shape).
 */
export function buildInstancedFoliageAndProps(mat: MaterialPalette, windTime?: WindTimeUniform): FoliageBuild {
  const group = new THREE.Group();
  group.name = 'instanced_foliage_props';

  const palmCoords: Array<[number, number, number]> = [
    [-29, 0, -2.5],
    [-22.2, 0, -1.5],
    [-14.2, 0, -1.2],
    [-20.5, 0, -16.8],
    [-11.5, 0, -17.0],
    [-4.8, 0, -17.2],
    [4.6, 0, -16.9],
    [13.8, 0, -16.5],
    [22.5, 0, -2.0],
    [30.5, 0, -1.6],
    [24.5, 0, -16.6],
    ...VILLAGE_SCENIC_BANK_PALMS.map(([x, z]) => [x, 0, z] as [number, number, number]),
    ...VILLAGE_EXTRA_PALMS.map((p) => [p.x, 0, p.z] as [number, number, number]),
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 4.8, 7);
  trunkGeo.translate(0, 2.4, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat.palmTrunk, palmCoords.length);
  trunks.name = 'instanced_palm_trunks';

  const frondCount = palmCoords.length * 7;
  const frondWind = new Float32Array(frondCount * 2);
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
      frondWind[fIdx * 2] = i * 1.37 + f * 0.83;
      frondWind[fIdx * 2 + 1] = 0.8 + ((i + f) % 5) * 0.1;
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
  frondGeo.setAttribute('aWind', new THREE.InstancedBufferAttribute(frondWind, 2));
  if (windTime) {
    applyPalmFrondWind(mat.palmLeaf, windTime);
    applyReedWind(mat.reed, windTime);
  }
  trunks.computeBoundingSphere();
  fronds.computeBoundingSphere();
  fronds.boundingSphere!.radius += 0.45;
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
  const reedWind = new Float32Array(reedPositions.length * 2);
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
    reedWind[i * 2] = i * 0.73 + x * 0.19;
    reedWind[i * 2 + 1] = 0.8 + (i % 5) * 0.1;
  });
  reedGeo.setAttribute('aWind', new THREE.InstancedBufferAttribute(reedWind, 2));
  reeds.instanceMatrix.needsUpdate = true;
  reeds.computeBoundingSphere();
  reeds.boundingSphere!.radius += 0.25;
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

  // Seeded fractal broad trees (3 merged designs, instanced per spatial zone, trunk collision only)
  const broadTrees = buildInstancedBroadTrees();
  group.add(broadTrees.group);
  colliders.push(...broadTrees.colliders);

  return {
    group,
    colliders,
    dispose: () => {
      trunkGeo.dispose();
      frondGeo.dispose();
      reedGeo.dispose();
      crateGeo.dispose();
      broadTrees.dispose();
    },
  };
}
