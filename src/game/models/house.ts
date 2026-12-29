import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import { createSignTexture, type MaterialPalette } from '../textures';
import type { ModelBuild } from './shopBoat';

export function buildHouse(mat: MaterialPalette, ox = -8.5, oy = 0, oz = -6.2): ModelBuild {
  const group = new THREE.Group();
  group.name = 'stilt_house';
  group.position.set(ox, oy, oz);

  const staticParts: StaticPartSpec[] = [
    // Raised stilts
    { name: 'stilt_fl', geometry: createBox(0.32, 0.72, 0.32), material: mat.teakDark, position: [-2.8, 0.36, 2.2] },
    { name: 'stilt_fr', geometry: createBox(0.32, 0.72, 0.32), material: mat.teakDark, position: [2.8, 0.36, 2.2] },
    { name: 'stilt_bl', geometry: createBox(0.32, 0.72, 0.32), material: mat.teakDark, position: [-2.8, 0.36, -2.2] },
    { name: 'stilt_br', geometry: createBox(0.32, 0.72, 0.32), material: mat.teakDark, position: [2.8, 0.36, -2.2] },
    // Floor deck + veranda steps
    { name: 'floor', geometry: createBox(6.4, 0.24, 5.2), material: mat.teakMid, position: [0, 0.72, 0] },
    { name: 'step_1', geometry: createBox(2.2, 0.22, 0.55), material: mat.teakLight, position: [0, 0.45, 2.85] },
    { name: 'step_2', geometry: createBox(2.2, 0.22, 0.55), material: mat.teakLight, position: [0, 0.16, 3.3] },
    // Outer walls (front split for doorway [-0.85, 0.85])
    { name: 'wall_back', geometry: createBox(6.0, 2.75, 0.24), material: mat.plasterWarm, position: [0, 2.2, -2.25] },
    { name: 'wall_left', geometry: createBox(0.24, 2.75, 4.7), material: mat.plasterWarm, position: [-2.9, 2.2, 0] },
    { name: 'wall_right', geometry: createBox(0.24, 2.75, 4.7), material: mat.plasterWarm, position: [2.9, 2.2, 0] },
    { name: 'wall_front_l', geometry: createBox(2.15, 2.75, 0.24), material: mat.plasterWarm, position: [-1.92, 2.2, 2.25] },
    { name: 'wall_front_r', geometry: createBox(2.15, 2.75, 0.24), material: mat.plasterWarm, position: [1.92, 2.2, 2.25] },
    { name: 'wall_front_header', geometry: createBox(1.85, 0.65, 0.24), material: mat.plasterWarm, position: [0, 3.25, 2.25] },
    // Interior resting bed & table (static)
    { name: 'bed_frame', geometry: createBox(1.6, 0.48, 2.1), material: mat.teakDark, position: [-1.65, 1.08, -0.75] },
    { name: 'bed_mattress', geometry: createBox(1.45, 0.18, 1.95), material: mat.awningGreen, position: [-1.65, 1.38, -0.75] },
    { name: 'table_top', geometry: createBox(1.4, 0.08, 0.9), material: mat.teakLight, position: [1.5, 1.56, -0.8] },
    { name: 'table_legs', geometry: createBox(1.2, 0.72, 0.72), material: mat.teakDark, position: [1.5, 1.18, -0.8] },
    // Traditional pitched roof
    { name: 'roof_l', geometry: createBox(4.35, 0.18, 6.2), material: mat.terracottaRoof, position: [-1.7, 4.25, 0.1], rotation: [0, 0, 0.42] },
    { name: 'roof_r', geometry: createBox(4.35, 0.18, 6.2), material: mat.terracottaRoof, position: [1.7, 4.25, 0.1], rotation: [0, 0, -0.42] },
    { name: 'roof_ridge', geometry: createBox(0.32, 0.24, 6.3), material: mat.teakDark, position: [0, 5.1, 0.1] },
    // Static warm porch lamp shade merged into baked world
    { name: 'porch_lamp_shade', geometry: new THREE.ConeGeometry(0.28, 0.24, 8), material: mat.lampShade, position: [0, 3.15, 2.75] },
  ];

  group.add(buildMergedStaticGroup('house_static', staticParts, false));

  const signTex = createSignTexture('HOME', 'REST & DAILY REPORTS', '#594331', '#faf7f2', '#e0a943');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 });
  const sign = new THREE.Mesh(createBox(2.3, 0.62, 0.1), signMat);
  sign.position.set(0, 2.88, 3.18);
  group.add(sign);

  const movingParts: MovingPart[] = [];

  // Hinged front door (linked to collider doorId: 'house_door')
  const doorPivot = new THREE.Group();
  doorPivot.name = 'house_front_door_pivot';
  doorPivot.position.set(-0.82, 1.88, 2.25);
  const doorMesh = new THREE.Mesh(createBox(1.64, 2.1, 0.1), mat.teakDark);
  doorMesh.position.set(0.82, 0, 0);
  doorPivot.add(doorMesh);
  group.add(doorPivot);
  movingParts.push({
    name: 'houseFrontDoor',
    pivot: doorPivot,
    motion: 'hingeY',
    trigger: 'door',
    doorId: 'house_door',
    closedValue: 0,
    openValue: -1.45,
    currentValue: 0,
  });

  // Spinning ceiling fan inside (merged cross-blades = 1 draw call)
  const fanPivot = new THREE.Group();
  fanPivot.name = 'house_ceiling_fan';
  fanPivot.position.set(0, 3.35, -0.2);
  const b1 = createBox(1.9, 0.04, 0.18).toNonIndexed();
  const b2 = createBox(0.18, 0.04, 1.9).toNonIndexed();
  const fanGeo = mergeGeometries([b1, b2], false)!;
  b1.dispose();
  b2.dispose();
  const fanMesh = new THREE.Mesh(fanGeo, mat.teakDark);
  fanPivot.add(fanMesh);
  fanPivot.userData.skipReflection = true;
  group.add(fanPivot);
  movingParts.push({
    name: 'houseCeilingFan',
    pivot: fanPivot,
    motion: 'spinY',
    trigger: 'always',
    closedValue: 0,
    openValue: Math.PI * 2,
    currentValue: 0,
  });

  // Window shutters on front-left & front-right
  const shutterL = new THREE.Group();
  shutterL.position.set(-2.35, 2.25, 2.42);
  shutterL.add(new THREE.Mesh(createBox(0.7, 0.9, 0.06), mat.awningGreen));
  group.add(shutterL);
  movingParts.push({
    name: 'houseShutterL',
    pivot: shutterL,
    motion: 'hingeY',
    trigger: 'openSession',
    closedValue: 0,
    openValue: -0.9,
    currentValue: -0.9,
  });

  const colliders: WorldCollider[] = [
    { id: 'house_back', label: 'House back wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.1, maxX: ox + 3.1, minZ: oz - 2.45, maxZ: oz - 2.05, minY: 0, maxY: 4.5 } },
    { id: 'house_left', label: 'House left wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.1, maxX: ox - 2.75, minZ: oz - 2.45, maxZ: oz + 2.45, minY: 0, maxY: 4.5 } },
    { id: 'house_right', label: 'House right wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 2.75, maxX: ox + 3.1, minZ: oz - 2.45, maxZ: oz + 2.45, minY: 0, maxY: 4.5 } },
    { id: 'house_front_l', label: 'House front-left wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox - 3.1, maxX: ox - 0.85, minZ: oz + 2.05, maxZ: oz + 2.45, minY: 0, maxY: 4.5 } },
    { id: 'house_front_r', label: 'House front-right wall', solid: true, tag: 'wall', shape: { kind: 'aabb', minX: ox + 0.85, maxX: ox + 3.1, minZ: oz + 2.05, maxZ: oz + 2.45, minY: 0, maxY: 4.5 } },
    {
      id: 'house_door_col',
      label: 'House front door',
      solid: true,
      doorId: 'house_door',
      tag: 'door',
      shape: { kind: 'aabb', minX: ox - 0.85, maxX: ox + 0.85, minZ: oz + 2.1, maxZ: oz + 2.38, minY: 0, maxY: 2.5 },
    },
    { id: 'house_bed', label: 'House bed', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox - 2.5, maxX: ox - 0.8, minZ: oz - 1.85, maxZ: oz + 0.35, minY: 0, maxY: 1.5 } },
    { id: 'house_table', label: 'House table', solid: true, tag: 'furniture', shape: { kind: 'aabb', minX: ox + 0.8, maxX: ox + 2.2, minZ: oz - 1.3, maxZ: oz - 0.3, minY: 0, maxY: 1.6 } },
  ];

  const interactions: InteractionZone[] = [
    {
      id: 'zone_house_door',
      label: 'House Door',
      hint: 'Open or close door',
      cx: ox,
      cz: oz + 2.95,
      radius: 1.8,
      action: 'door',
      doorId: 'house_door',
    },
    {
      id: 'zone_house_rest',
      label: 'Home & Reports',
      hint: 'Rest, skip session, read daily report',
      cx: ox,
      cz: oz + 0.5,
      radius: 2.5,
      action: 'house',
    },
  ];

  return {
    group,
    movingParts,
    colliders,
    interactions,
    dispose: () => {
      fanGeo.dispose();
      signTex.dispose();
      signMat.dispose();
    },
  };
}
