import * as THREE from 'three';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';
import type { ModelBuild } from './shopBoat';

export function buildWarehouse(mat: MaterialPalette, ox = 7.5, oy = 0, oz = -6.2): ModelBuild {
  const group = new THREE.Group();
  group.name = 'warehouse';
  group.position.set(ox, oy, oz);

  const staticParts: StaticPartSpec[] = [
    { name: 'slab', geometry: createBox(7.2, 0.2, 5.6), material: mat.concrete, position: [0, 0.1, 0] },
    // Walls (doorway gap [-1.15, 1.15])
    { name: 'wall_back', geometry: createBox(6.8, 3.3, 0.28), material: mat.teakMid, position: [0, 1.85, -2.55] },
    { name: 'wall_left', geometry: createBox(0.28, 3.3, 5.3), material: mat.teakMid, position: [-3.3, 1.85, 0] },
    { name: 'wall_right', geometry: createBox(0.28, 3.3, 5.3), material: mat.teakMid, position: [3.3, 1.85, 0] },
    { name: 'wall_front_l', geometry: createBox(2.25, 3.3, 0.28), material: mat.teakMid, position: [-2.28, 1.85, 2.55] },
    { name: 'wall_front_r', geometry: createBox(2.25, 3.3, 0.28), material: mat.teakMid, position: [2.28, 1.85, 2.55] },
    { name: 'wall_front_hdr', geometry: createBox(2.4, 0.8, 0.28), material: mat.teakMid, position: [0, 3.1, 2.55] },
    // Corrugated zinc roof
    { name: 'roof_l', geometry: createBox(4.3, 0.14, 6.4), material: mat.zincRoof, position: [-1.85, 3.9, 0], rotation: [0, 0, 0.24] },
    { name: 'roof_r', geometry: createBox(4.3, 0.14, 6.4), material: mat.zincRoof, position: [1.85, 3.9, 0], rotation: [0, 0, -0.24] },
    // Static storage racks + chest freezer body
    { name: 'rack_l', geometry: createBox(1.1, 2.1, 3.6), material: mat.bamboo, position: [-2.45, 1.25, -0.3] },
    { name: 'rack_back', geometry: createBox(3.4, 1.9, 0.8), material: mat.crateWood, position: [0.3, 1.15, -1.95] },
    { name: 'freezer_body', geometry: createBox(1.75, 0.92, 0.95), material: mat.freezerMetal, position: [2.05, 0.66, -0.35] },
  ];

  group.add(buildMergedStaticGroup('warehouse_static', staticParts, false));

  const signTex = createSignTexture('WAREHOUSE', 'STOCK · FREEZER · LOAD BOAT', '#2d5943', '#faf7f2', '#e0a943');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 });
  const sign = new THREE.Mesh(createBox(3.2, 0.72, 0.1), signMat);
  sign.position.set(0, 2.92, 3.26);
  group.add(sign);

  const movingParts: MovingPart[] = [];

  // Double hinged doors linked to collider doorId: 'wh_door'
  const doorLPivot = new THREE.Group();
  doorLPivot.position.set(-1.12, 1.45, 2.55);
  const doorLMesh = new THREE.Mesh(createBox(1.1, 2.5, 0.12), mat.teakDark);
  doorLMesh.position.set(0.55, 0, 0);
  doorLPivot.add(doorLMesh);
  group.add(doorLPivot);
  movingParts.push({
    name: 'warehouseDoorL',
    pivot: doorLPivot,
    motion: 'hingeY',
    trigger: 'door',
    doorId: 'wh_door',
    closedValue: 0,
    openValue: -1.45,
    currentValue: -1.45, // start open for welcoming first visit!
  });

  const doorRPivot = new THREE.Group();
  doorRPivot.position.set(1.12, 1.45, 2.55);
  const doorRMesh = new THREE.Mesh(createBox(1.1, 2.5, 0.12), mat.teakDark);
  doorRMesh.position.set(-0.55, 0, 0);
  doorRPivot.add(doorRMesh);
  group.add(doorRPivot);
  movingParts.push({
    name: 'warehouseDoorR',
    pivot: doorRPivot,
    motion: 'hingeY',
    trigger: 'door',
    doorId: 'wh_door',
    closedValue: 0,
    openValue: 1.45,
    currentValue: 1.45,
  });

  // Freezer lid hinged at back
  const lidPivot = new THREE.Group();
  lidPivot.position.set(2.05, 1.14, -0.82);
  const lidMesh = new THREE.Mesh(createBox(1.78, 0.08, 0.98), mat.chrome);
  lidMesh.position.set(0, 0.02, 0.49);
  lidPivot.add(lidMesh);
  lidPivot.userData.skipReflection = true;
  group.add(lidPivot);
  movingParts.push({
    name: 'freezerLid',
    pivot: lidPivot,
    motion: 'hingeX',
    trigger: 'interact',
    closedValue: 0,
    openValue: -0.95,
    currentValue: 0,
  });

  // Warm overhead lamp shade
  const lamp = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 8), mat.lampShade);
  lamp.position.set(0, 3.1, 3.0);
  lamp.userData.skipReflection = true;
  group.add(lamp);

  const colliders: WorldCollider[] = [
    { id: 'wh_back', label: 'Warehouse back wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.5, maxX: ox + 3.5, minZ: oz - 2.75, maxZ: oz - 2.35, minY: 0, maxY: 4.5 } },
    { id: 'wh_left', label: 'Warehouse left wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.5, maxX: ox - 3.12, minZ: oz - 2.75, maxZ: oz + 2.75, minY: 0, maxY: 4.5 } },
    { id: 'wh_right', label: 'Warehouse right wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 3.12, maxX: ox + 3.5, minZ: oz - 2.75, maxZ: oz + 2.75, minY: 0, maxY: 4.5 } },
    { id: 'wh_front_l', label: 'Warehouse front-left wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.5, maxX: ox - 1.15, minZ: oz + 2.35, maxZ: oz + 2.75, minY: 0, maxY: 4.5 } },
    { id: 'wh_front_r', label: 'Warehouse front-right wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 1.15, maxX: ox + 3.5, minZ: oz + 2.35, maxZ: oz + 2.75, minY: 0, maxY: 4.5 } },
    {
      id: 'wh_door_col',
      label: 'Warehouse double door',
      solid: true,
      doorId: 'wh_door',
      tag: 'door',
      shape: { kind: 'aabb', minX: ox - 1.15, maxX: ox + 1.15, minZ: oz + 2.38, maxZ: oz + 2.7, minY: 0, maxY: 2.8 },
    },
    { id: 'wh_freezer', label: 'Warehouse freezer', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 1.15, maxX: ox + 2.95, minZ: oz - 0.88, maxZ: oz + 0.16, minY: 0, maxY: 1.2 } },
    { id: 'wh_rack_l', label: 'Warehouse rack', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 3.05, maxX: ox - 1.85, minZ: oz - 2.15, maxZ: oz + 1.55, minY: 0, maxY: 2.2 } },
    { id: 'wh_rack_back', label: 'Warehouse back rack', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 1.45, maxX: ox + 2.05, minZ: oz - 2.38, maxZ: oz - 1.5, minY: 0, maxY: 2.1 } },
  ];

  const interactions: InteractionZone[] = [
    {
      id: 'zone_warehouse',
      label: 'Warehouse Inventory',
      hint: 'Check stock, batches & load boat',
      cx: ox,
      cz: oz + 3.25,
      radius: 2.7,
      action: 'warehouse',
    },
  ];

  return {
    group,
    movingParts,
    colliders,
    interactions,
    dispose: () => {
      signTex.dispose();
      signMat.dispose();
    },
  };
}
