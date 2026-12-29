import * as THREE from 'three';
import { LOD_DIST_LOW, LOD_DIST_MED } from '../../../shared/lod';
import { buildMergedStaticGroup, createBox, type StaticPartSpec } from '../geometryMerge';
import type { MaterialPalette } from '../textures';

const cachedHullMaterials = new Map<string, THREE.MeshStandardMaterial>();

function getHullMaterial(mat: MaterialPalette, hullColorHex: string): THREE.MeshStandardMaterial {
  if (hullColorHex === '#6b4226') return mat.boatHull;
  let cached = cachedHullMaterials.get(hullColorHex);
  if (!cached) {
    cached = new THREE.MeshStandardMaterial({ color: hullColorHex, roughness: 0.78 });
    cachedHullMaterials.set(hullColorHex, cached);
  }
  return cached;
}

export function disposeCachedHullMaterials(): void {
  cachedHullMaterials.forEach((m) => m.dispose());
  cachedHullMaterials.clear();
}

function disposeGroupGeometries(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.dispose();
    }
  });
}

/**
 * Full-detail sampan boat (7 merged boxes across hull, gunwales, thwart & basket).
 */
export function buildCustomerBoatMesh(mat: MaterialPalette, hullColorHex = '#6b4226'): THREE.Group {
  const group = new THREE.Group();
  group.name = 'customer_sampan';

  const hullMat = getHullMaterial(mat, hullColorHex);

  const staticParts: StaticPartSpec[] = [
    { name: 'hull_center', geometry: createBox(1.15, 0.28, 2.2), material: hullMat, position: [0, 0.05, 0] },
    { name: 'hull_bow', geometry: createBox(0.75, 0.34, 0.72), material: hullMat, position: [0, 0.14, 1.3], rotation: [-0.28, 0, 0] },
    { name: 'hull_stern', geometry: createBox(0.75, 0.34, 0.72), material: hullMat, position: [0, 0.14, -1.3], rotation: [0.28, 0, 0] },
    { name: 'gunwale_l', geometry: createBox(0.1, 0.2, 2.35), material: mat.teakDark, position: [-0.55, 0.24, 0] },
    { name: 'gunwale_r', geometry: createBox(0.1, 0.2, 2.35), material: mat.teakDark, position: [0.55, 0.24, 0] },
    { name: 'thwart_mid', geometry: createBox(1.05, 0.06, 0.35), material: mat.teakLight, position: [0, 0.2, -0.15] },
    { name: 'basket_front', geometry: createBox(0.55, 0.22, 0.42), material: mat.bamboo, position: [0, 0.26, 0.72] },
  ];

  group.add(buildMergedStaticGroup('sampan_static', staticParts, false));
  return group;
}

/**
 * 3-tier distance-based THREE.LOD sampan boat:
 * - High (0m+): Full multi-part sampan with gunwales, thwart & cargo basket (84 tris)
 * - Med (12m+): Simplified hull + upper trim slab (24 tris)
 * - Low (24m+): Minimal single hull prism silhouette (12 tris)
 */
export function buildCustomerBoatLod(
  mat: MaterialPalette,
  hullColorHex = '#6b4226'
): { lod: THREE.LOD; dispose: () => void } {
  const hullMat = getHullMaterial(mat, hullColorHex);
  const lod = new THREE.LOD();
  lod.name = 'customer_sampan_lod';

  const high = buildCustomerBoatMesh(mat, hullColorHex);

  const medParts: StaticPartSpec[] = [
    { name: 'hull_med', geometry: createBox(1.12, 0.3, 3.05), material: hullMat, position: [0, 0.08, 0] },
    { name: 'rim_med', geometry: createBox(1.18, 0.14, 2.45), material: mat.teakDark, position: [0, 0.24, 0] },
  ];
  const med = buildMergedStaticGroup('sampan_med', medParts, false);

  const lowGeo = createBox(1.1, 0.34, 3.0);
  const low = new THREE.Mesh(lowGeo, hullMat);
  low.name = 'sampan_low';
  low.position.set(0, 0.1, 0);

  lod.addLevel(high, 0);
  lod.addLevel(med, LOD_DIST_MED);
  lod.addLevel(low, LOD_DIST_LOW);

  return {
    lod,
    dispose: () => {
      disposeGroupGeometries(high);
      disposeGroupGeometries(med);
      lowGeo.dispose();
    },
  };
}
