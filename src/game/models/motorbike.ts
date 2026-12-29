import * as THREE from 'three';
import type { InteractionZone, WorldCollider } from '../../../shared/collision';
import { buildMergedStaticGroup, createBox, type MovingPart, type StaticPartSpec } from '../geometryMerge';
import type { MaterialPalette } from '../textures';
import type { ModelBuild } from './shopBoat';

export function buildMotorbike(mat: MaterialPalette, ox = -0.8, oy = 0, oz = -9.6): ModelBuild {
  const group = new THREE.Group();
  group.name = 'motorbike';
  group.position.set(ox, oy, oz);
  group.rotation.y = Math.PI * 0.5;

  const staticParts: StaticPartSpec[] = [
    { name: 'chassis', geometry: createBox(0.32, 0.36, 1.38), material: mat.bikeRed, position: [0, 0.56, 0] },
    { name: 'seat', geometry: createBox(0.3, 0.14, 0.72), material: mat.tireRubber, position: [0, 0.8, -0.18] },
    { name: 'fork_front', geometry: createBox(0.28, 0.62, 0.12), material: mat.chrome, position: [0, 0.68, 0.6], rotation: [-0.25, 0, 0] },
    { name: 'handlebar', geometry: createBox(0.76, 0.06, 0.06), material: mat.chrome, position: [0, 0.98, 0.5] },
    { name: 'headlight', geometry: createBox(0.18, 0.16, 0.16), material: mat.lampShade, position: [0, 0.92, 0.66] },
    { name: 'cargo_rack', geometry: createBox(0.48, 0.06, 0.45), material: mat.chrome, position: [0, 0.78, -0.78] },
    { name: 'crate_rear', geometry: createBox(0.44, 0.32, 0.4), material: mat.crateWood, position: [0, 0.97, -0.78] },
  ];
  group.add(buildMergedStaticGroup('motorbike_static', staticParts, true));

  const movingParts: MovingPart[] = [];
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.12, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  const frontWheel = new THREE.Group();
  frontWheel.name = 'bike_wheel_front';
  frontWheel.position.set(0, 0.32, 0.7);
  frontWheel.add(new THREE.Mesh(wheelGeo, mat.tireRubber));
  group.add(frontWheel);
  movingParts.push({
    name: 'bikeFrontWheel',
    pivot: frontWheel,
    motion: 'spinX',
    trigger: 'travel',
    closedValue: 0,
    openValue: Math.PI * 2,
    currentValue: 0,
  });

  const rearWheel = new THREE.Group();
  rearWheel.name = 'bike_wheel_rear';
  rearWheel.position.set(0, 0.32, -0.68);
  rearWheel.add(new THREE.Mesh(wheelGeo, mat.tireRubber));
  group.add(rearWheel);
  movingParts.push({
    name: 'bikeRearWheel',
    pivot: rearWheel,
    motion: 'spinX',
    trigger: 'travel',
    closedValue: 0,
    openValue: Math.PI * 2,
    currentValue: 0,
  });

  const colliders: WorldCollider[] = [
    {
      id: 'motorbike_col',
      label: 'Motorbike',
      solid: true,
      tag: 'vehicle',
      shape: { kind: 'aabb', minX: ox - 1.0, maxX: ox + 1.0, minZ: oz - 0.55, maxZ: oz + 0.55, minY: 0, maxY: 1.3 },
    },
  ];

  const interactions: InteractionZone[] = [
    {
      id: 'zone_travel',
      label: 'Suppliers & Motorbike',
      hint: 'Ride to Local Market, Farmer, or Wholesaler',
      cx: ox,
      cz: oz + 0.85,
      radius: 2.3,
      action: 'travel',
    },
  ];

  return { group, movingParts, colliders, interactions };
}
