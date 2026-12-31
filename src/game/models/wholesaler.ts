import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';
import type { ModelBuild } from './shopBoat';
import { SUPPLIER_WORLD } from '../../../shared/supplierLocations';
import {
  WHOLESALER_CANOPY_POSTS,
  WHOLESALER_COUNTER_BOX,
  WHOLESALER_PALLET_STACK,
  buildSupplierShopInteraction,
  buildWholesalerShopColliders,
} from './supplierPlan';

/**
 * Wholesaler depot at Grosir Kota featuring the goods lift plus a physical
 * storefront counter with blue canopy where riders shop and load cartons onto the bike.
 */
export function buildWholesaler(mat: MaterialPalette, ox = 68, oy = 0, oz = -25): ModelBuild {
  const group = new THREE.Group();
  group.name = 'wholesaler';
  group.position.set(ox, oy, oz);

  const cLocalX = WHOLESALER_COUNTER_BOX.x - ox;
  const cLocalZ = WHOLESALER_COUNTER_BOX.z - oz;
  const canopyBackWorldZ = oz + 2.4;
  const canopyFrontWorldZ = Math.max(...WHOLESALER_CANOPY_POSTS.map((p) => p[1])) + 1.0;
  const canopyDepth = canopyFrontWorldZ - canopyBackWorldZ;
  const canopyCenterZ = (canopyBackWorldZ + canopyFrontWorldZ) / 2 - oz;
  const canopyFrontZ = canopyFrontWorldZ - oz - 0.09;

  const staticParts: StaticPartSpec[] = [
    { name: 'floor_lower', geometry: createBox(7.2, 0.24, 5.2), material: mat.concrete, position: [0, 0.12, 0] },
    { name: 'floor_upper', geometry: createBox(4.8, 0.2, 4.8), material: mat.concrete, position: [-1.1, 3.1, 0] },
    { name: 'wall_back', geometry: createBox(7.0, 5.8, 0.28), material: mat.plasterWarm, position: [0, 3.0, -2.45] },
    { name: 'wall_left', geometry: createBox(0.28, 5.8, 5.0), material: mat.plasterWarm, position: [-3.4, 3.0, 0] },
    { name: 'pillar_shaft_f', geometry: createBox(0.2, 5.8, 0.2), material: mat.zincRoof, position: [3.2, 3.0, 2.2] },
    { name: 'pillar_shaft_b', geometry: createBox(0.2, 5.8, 0.2), material: mat.zincRoof, position: [3.2, 3.0, -2.2] },
    { name: 'roof', geometry: createBox(7.8, 0.25, 5.8), material: mat.zincRoof, position: [0, 6.0, 0] },
    // Storefront counter facing main road (matches WHOLESALER_COUNTER_BOX collider)
    { name: 'ws_counter_body', geometry: createBox(WHOLESALER_COUNTER_BOX.w - 0.2, WHOLESALER_COUNTER_BOX.h - 0.14, WHOLESALER_COUNTER_BOX.d - 0.1), material: mat.teakDark, position: [cLocalX, (WHOLESALER_COUNTER_BOX.h - 0.14) / 2, cLocalZ] },
    { name: 'ws_counter_top', geometry: createBox(WHOLESALER_COUNTER_BOX.w, 0.08, WHOLESALER_COUNTER_BOX.d), material: mat.teakMid, position: [cLocalX, WHOLESALER_COUNTER_BOX.h - 0.04, cLocalZ] },
    { name: 'ws_counter_banner', geometry: createBox(WHOLESALER_COUNTER_BOX.w - 0.24, 0.42, 0.05), material: mat.plasterBlue, position: [cLocalX, 0.5, cLocalZ + (WHOLESALER_COUNTER_BOX.d - 0.1) / 2 + 0.024] },
    { name: 'ws_counter_cartons_a', geometry: createBox(0.85, 0.42, 0.62), material: mat.crateWood, position: [cLocalX - 1.25, WHOLESALER_COUNTER_BOX.h + 0.21, cLocalZ] },
    { name: 'ws_counter_cartons_b', geometry: createBox(0.72, 0.36, 0.56), material: mat.concrete, position: [cLocalX + 0.15, WHOLESALER_COUNTER_BOX.h + 0.18, cLocalZ] },
    { name: 'ws_counter_cartons_c', geometry: createBox(0.62, 0.34, 0.5), material: mat.crateWood, position: [cLocalX + 1.25, WHOLESALER_COUNTER_BOX.h + 0.17, cLocalZ] },
    // Blue storefront canopy + posts + fascia sign board
    { name: 'ws_shop_canopy', geometry: createBox(5.6, 0.16, canopyDepth), material: mat.plasterBlue, position: [cLocalX, 3.12, canopyCenterZ] },
    { name: 'ws_shop_canopy_valance', geometry: createBox(5.6, 0.22, 0.06), material: mat.plasterBlue, position: [cLocalX, 2.98, canopyCenterZ + canopyDepth / 2 - 0.02] },
    { name: 'ws_shop_sign_frame', geometry: createBox(5.8, 1.05, 0.18), material: mat.teakDark, position: [cLocalX, 3.62, canopyFrontZ] },
    ...WHOLESALER_CANOPY_POSTS.map(([px, pz], i) => ({
      name: `ws_canopy_post_${i}`,
      geometry: createBox(0.16, 3.1, 0.16),
      material: mat.zincRoof,
      position: [px - ox, 1.55, pz - oz] as [number, number, number],
    })),
    // Pallet stack of wholesale cartons beside counter
    { name: 'ws_pallet_base', geometry: createBox(WHOLESALER_PALLET_STACK.w, 0.14, WHOLESALER_PALLET_STACK.d), material: mat.teakDark, position: [WHOLESALER_PALLET_STACK.x - ox, 0.07, WHOLESALER_PALLET_STACK.z - oz] },
    { name: 'ws_pallet_box_1', geometry: createBox(0.95, 0.62, 1.5), material: mat.crateWood, position: [WHOLESALER_PALLET_STACK.x - ox - 0.5, 0.45, WHOLESALER_PALLET_STACK.z - oz] },
    { name: 'ws_pallet_box_2', geometry: createBox(0.95, 0.62, 1.5), material: mat.concrete, position: [WHOLESALER_PALLET_STACK.x - ox + 0.5, 0.45, WHOLESALER_PALLET_STACK.z - oz] },
    { name: 'ws_pallet_box_3', geometry: createBox(1.4, 0.58, 1.25), material: mat.crateWood, position: [WHOLESALER_PALLET_STACK.x - ox, 1.05, WHOLESALER_PALLET_STACK.z - oz] },
    { name: 'ws_pallet_box_4', geometry: createBox(1.0, 0.42, 0.95), material: mat.plasterWarm, position: [WHOLESALER_PALLET_STACK.x - ox + 0.1, 1.55, WHOLESALER_PALLET_STACK.z - oz] },
  ];
  group.add(buildMergedStaticGroup('wholesaler_static', staticParts, false));

  const site = SUPPLIER_WORLD.wholesaler;
  const signTex = createSignTexture(site.signTitle, site.signSubtitle, site.signBg, '#faf7f2', '#f4d35e');
  signTex.anisotropy = 4;
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 });
  const signGeo = createBox(5.4, 0.86, 0.1);
  const sign = new THREE.Mesh(signGeo, signMat);
  sign.position.set(cLocalX, 3.62, canopyFrontZ + 0.13);
  sign.name = 'supplier_sign_wholesaler';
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
    ...buildWholesalerShopColliders(),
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
    buildSupplierShopInteraction('wholesaler'),
  ];

  return {
    group,
    movingParts,
    colliders,
    interactions,
    dispose: () => {
      liftGeo.dispose();
      liftMat.dispose();
      signGeo.dispose();
      signTex.dispose();
      signMat.dispose();
    },
  };
}
