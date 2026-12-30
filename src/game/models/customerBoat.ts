import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOAT_LOD_DIST_LOW, BOAT_LOD_DIST_MED } from '../../../shared/lod';
import type { MaterialPalette } from '../textures';

// Single shared vertex-colored material for ALL moored & customer sampan boats (1 draw call per boat!)
let sharedSampanMat: THREE.MeshStandardMaterial | null = null;

function getSharedSampanMaterial(): THREE.MeshStandardMaterial {
  if (!sharedSampanMat) {
    sharedSampanMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.02,
    });
  }
  return sharedSampanMat;
}

export function disposeCachedHullMaterials(): void {
  if (sharedSampanMat) {
    sharedSampanMat.dispose();
    sharedSampanMat = null;
  }
}

interface ColoredBoxSpec {
  w: number;
  h: number;
  d: number;
  color: string;
  position: [number, number, number];
  rotation?: [number, number, number];
}

function buildMergedColoredMesh(
  name: string,
  specs: ColoredBoxSpec[]
): { mesh: THREE.Mesh; geo: THREE.BufferGeometry } {
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();

  const geos: THREE.BufferGeometry[] = [];
  for (const s of specs) {
    const g = new THREE.BoxGeometry(s.w, s.h, s.d).toNonIndexed();
    pos.set(...s.position);
    euler.set(...(s.rotation ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    mat4.compose(pos, quat, scl);
    g.applyMatrix4(mat4);

    // Strip uv to keep attributes lean and consistent
    if (g.getAttribute('uv')) g.deleteAttribute('uv');

    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    col.set(s.color);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      colors[i3] = col.r;
      colors[i3 + 1] = col.g;
      colors[i3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geos.push(g);
  }

  const merged = mergeGeometries(geos, false)!;
  geos.forEach((g) => g.dispose());
  merged.computeBoundingSphere();

  const mesh = new THREE.Mesh(merged, getSharedSampanMaterial());
  mesh.name = name;
  return { mesh, geo: merged };
}

/**
 * Full-detail single-draw-call sampan boat (7 merged vertex-colored boxes across hull, gunwales, thwart & basket).
 */
export function buildCustomerBoatMesh(_mat: MaterialPalette, hullColorHex = '#6b4226'): THREE.Group {
  const group = new THREE.Group();
  group.name = 'customer_sampan';
  const built = buildMergedColoredMesh('sampan_high', [
    { w: 1.15, h: 0.28, d: 2.2, color: hullColorHex, position: [0, 0.05, 0] },
    { w: 0.75, h: 0.34, d: 0.72, color: hullColorHex, position: [0, 0.14, 1.3], rotation: [-0.28, 0, 0] },
    { w: 0.75, h: 0.34, d: 0.72, color: hullColorHex, position: [0, 0.14, -1.3], rotation: [0.28, 0, 0] },
    { w: 0.1, h: 0.2, d: 2.35, color: '#4d321d', position: [-0.55, 0.24, 0] },
    { w: 0.1, h: 0.2, d: 2.35, color: '#4d321d', position: [0.55, 0.24, 0] },
    { w: 1.05, h: 0.06, d: 0.35, color: '#a87d4e', position: [0, 0.2, -0.15] },
    { w: 0.55, h: 0.22, d: 0.42, color: '#c8aa74', position: [0, 0.26, 0.72] },
  ]);
  group.add(built.mesh);
  return group;
}

const SAMPAN_HULL_SPEC = {
  body: (color: string): ColoredBoxSpec => ({ w: 1.15, h: 0.28, d: 2.2, color, position: [0, 0.05, 0] }),
  bow: (color: string): ColoredBoxSpec => ({ w: 0.75, h: 0.34, d: 0.72, color, position: [0, 0.14, 1.3], rotation: [-0.28, 0, 0] }),
  stern: (color: string): ColoredBoxSpec => ({ w: 0.75, h: 0.34, d: 0.72, color, position: [0, 0.14, -1.3], rotation: [0.28, 0, 0] }),
};

function gunwaleSpecs(thickness = 0.1): ColoredBoxSpec[] {
  return [
    { w: thickness, h: 0.2, d: 2.35, color: '#4d321d', position: [-0.55, 0.24, 0] },
    { w: thickness, h: 0.2, d: 2.35, color: '#4d321d', position: [0.55, 0.24, 0] },
  ];
}

/**
 * 3-tier distance-based THREE.LOD sampan boat — EVERY tier is exactly 1 draw call
 * sharing ONE single vertex-colored material across all moored & customer boats!
 * Every tier keeps the open hull (prows + side gunwales over an exposed floor) so a distant
 * boat never degrades into a flat plank, and switches far beyond normal dock viewing range.
 */
export function buildCustomerBoatLod(
  _mat: MaterialPalette,
  hullColorHex = '#6b4226'
): { lod: THREE.LOD; dispose: () => void } {
  const lod = new THREE.LOD();
  lod.name = 'customer_sampan_lod';

  const high = buildMergedColoredMesh('sampan_high', [
    SAMPAN_HULL_SPEC.body(hullColorHex),
    SAMPAN_HULL_SPEC.bow(hullColorHex),
    SAMPAN_HULL_SPEC.stern(hullColorHex),
    ...gunwaleSpecs(),
    { w: 1.05, h: 0.06, d: 0.35, color: '#a87d4e', position: [0, 0.2, -0.15] },
    { w: 0.55, h: 0.22, d: 0.42, color: '#c8aa74', position: [0, 0.26, 0.72] },
  ]);

  const med = buildMergedColoredMesh('sampan_med', [
    SAMPAN_HULL_SPEC.body(hullColorHex),
    SAMPAN_HULL_SPEC.bow(hullColorHex),
    SAMPAN_HULL_SPEC.stern(hullColorHex),
    ...gunwaleSpecs(0.13),
    { w: 0.55, h: 0.22, d: 0.42, color: '#c8aa74', position: [0, 0.26, 0.72] },
  ]);

  const low = buildMergedColoredMesh('sampan_low', [
    SAMPAN_HULL_SPEC.body(hullColorHex),
    SAMPAN_HULL_SPEC.bow(hullColorHex),
    SAMPAN_HULL_SPEC.stern(hullColorHex),
    ...gunwaleSpecs(0.16),
  ]);

  lod.addLevel(high.mesh, 0);
  lod.addLevel(med.mesh, BOAT_LOD_DIST_MED, 0.15);
  lod.addLevel(low.mesh, BOAT_LOD_DIST_LOW, 0.15);

  return {
    lod,
    dispose: () => {
      high.geo.dispose();
      med.geo.dispose();
      low.geo.dispose();
    },
  };
}
