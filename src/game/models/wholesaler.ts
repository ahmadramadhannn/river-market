import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';
import type { ModelBuild } from './shopBoat';

/**
 * Wholesaler building on the east bank featuring the prompt's first elevator (goods lift).
 */
export function buildWholesaler(mat: MaterialPalette, ox = 18.5, oy = 0, oz = -5.8): ModelBuild {
  const group = new THREE.Group();
  group.name = 'wholesaler';
  group.position.set(ox, oy, oz);

  const staticParts: StaticPartSpec[] = [
    { name: 'floor_lower', geometry: createBox(7.2, 0.24, 5.2), material: mat.concrete, position: [0, 0.12, 0] },
    { name: 'floor_upper', geometry: createBox(4.8, 0.2, 4.8), material: mat.concrete, position: [-1.1, 3.1, 0] },
    { name: 'wall_back', geometry: createBox(7.0, 5.8, 0.28), material: mat.plasterWarm, position: [0, 3.0, -2.45] },
    { name: 'wall_left', geometry: createBox(0.28, 5.8, 5.0), material: mat.plasterWarm, position: [-3.4, 3.0, 0] },
    { name: 'pillar_shaft_f', geometry: createBox(0.2, 5.8, 0.2), material: mat.zincRoof, position: [3.2, 3.0, 2.2] },
    { name: 'pillar_shaft_b', geometry: createBox(0.2, 5.8, 0.2), material: mat.zincRoof, position: [3.2, 3.0, -2.2] },
    { name: 'roof', geometry: createBox(7.8, 0.25, 5.8), material: mat.zincRoof, position: [0, 6.0, 0] },
  ];
  group.add(buildMergedStaticGroup('wholesaler_static', staticParts, false));

  const signTex = createSignTexture('GROSIR KOTA', 'WHOLESALER & GOODS LIFT', '#293d52', '#faf7f2', '#e0a943');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 });
  const sign = new THREE.Mesh(createBox(3.6, 0.8, 0.1), signMat);
  sign.position.set(-0.5, 5.0, 2.55);
  group.add(sign);

  // Separate moving goods lift (elevator) merged into 1 vertex-colored draw call
  const liftPivot = new THREE.Group();
  liftPivot.name = 'goods_lift_platform';
  liftPivot.position.set(2.35, 0.35, 0.6);
  const deckGeo = createBox(1.55, 0.14, 1.85).toNonIndexed();
  const crateGeo = createBox(0.7, 0.55, 0.7).toNonIndexed();
  crateGeo.translate(0, 0.35, 0);
  const fillCol = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  };
  fillCol(deckGeo, mat.awningAmber.color);
  fillCol(crateGeo, mat.crateWood.color);
  const liftGeo = mergeGeometries([deckGeo, crateGeo], false)!;
  deckGeo.dispose();
  crateGeo.dispose();
  const liftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85 });
  liftPivot.add(new THREE.Mesh(liftGeo, liftMat));
  group.add(liftPivot);

  const movingParts: MovingPart[] = [
    {
      name: 'goodsLift',
      pivot: liftPivot,
      motion: 'liftY',
      trigger: 'lift',
      closedValue: 0.35,
      openValue: 3.15,
      currentValue: 0.35,
    },
  ];

  const colliders: WorldCollider[] = [
    { id: 'ws_body', label: 'Wholesaler building', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.6, maxX: ox + 3.6, minZ: oz - 2.65, maxZ: oz + 2.4, minY: 0, maxY: 6.0 } },
  ];

  const interactions: InteractionZone[] = [
    {
      id: 'zone_lift',
      label: 'Goods Lift',
      hint: 'Toggle wholesaler cargo lift',
      cx: ox + 2.35,
      cz: oz + 3.25,
      radius: 2.3,
      action: 'lift',
    },
  ];

  return {
    group,
    movingParts,
    colliders,
    interactions,
    dispose: () => {
      liftGeo.dispose();
      liftMat.dispose();
      signTex.dispose();
      signMat.dispose();
    },
  };
}
