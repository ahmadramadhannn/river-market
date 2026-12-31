import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MaterialPalette } from '../textures';

export interface RideableMotorbike {
  /** World position & heading group (rotation.y = heading + PI because local +Z is front) */
  group: THREE.Group;
  /** Inner group that rolls slightly into turns */
  leanGroup: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  cargoMesh: THREE.Mesh;
  setCargoUnits: (units: number) => void;
  dispose: () => void;
}

interface TintedPart {
  geo: THREE.BufferGeometry;
  color: THREE.Color;
}

function tintedBox(
  w: number,
  h: number,
  d: number,
  color: THREE.Color,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): TintedPart {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    const e = new THREE.Euler(rx, ry, rz);
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e));
  }
  geo.translate(x, y, z);
  return { geo, color };
}

function buildTintedMesh(parts: TintedPart[], material: THREE.Material): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    for (const key of Object.keys(p.geo.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') p.geo.deleteAttribute(key);
    }
    const n = p.geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = p.color.r;
      col[i * 3 + 1] = p.color.g;
      col[i * 3 + 2] = p.color.b;
    }
    p.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(p.geo);
  }
  const merged = mergeGeometries(geos, false)!;
  geos.forEach((g) => g.dispose());
  return new THREE.Mesh(merged, material);
}

/**
 * Dynamic rideable motorbike: 1 vertex-colored body mesh + 2 spinning wheels + 1 cargo load mesh.
 * Never added to static bake zones or static SpatialGrid colliders — engine moves it every frame.
 */
export function buildRideableMotorbike(mat: MaterialPalette): RideableMotorbike {
  const group = new THREE.Group();
  group.name = 'motorbike_dynamic';
  const leanGroup = new THREE.Group();
  leanGroup.name = 'motorbike_lean';
  group.add(leanGroup);

  const cRed = mat.bikeRed.color;
  const cDark = mat.tireRubber.color;
  const cChrome = mat.chrome.color;
  const cCrate = mat.crateWood.color;
  const cCream = new THREE.Color('#fff1b8');
  const cEngine = new THREE.Color('#3c454d');
  const cStrap = new THREE.Color('#d99a2b');

  const bodyMesh = buildTintedMesh(
    [
      tintedBox(0.32, 0.34, 1.36, cRed, 0, 0.56, 0),
      tintedBox(0.3, 0.24, 0.5, cEngine, 0, 0.42, -0.02),
      tintedBox(0.32, 0.13, 0.74, cDark, 0, 0.8, -0.18),
      tintedBox(0.24, 0.62, 0.1, cChrome, 0, 0.68, 0.6, -0.25),
      tintedBox(0.27, 0.08, 0.56, cRed, 0, 0.65, 0.69, -0.14),
      tintedBox(0.34, 0.22, 0.42, cRed, 0, 0.68, -0.52),
      tintedBox(0.44, 0.46, 0.08, cRed, 0, 0.78, 0.44, -0.2),
      tintedBox(0.78, 0.06, 0.06, cChrome, 0, 0.98, 0.5),
      tintedBox(0.12, 0.07, 0.08, cDark, -0.34, 0.98, 0.5),
      tintedBox(0.12, 0.07, 0.08, cDark, 0.34, 0.98, 0.5),
      tintedBox(0.04, 0.18, 0.04, cChrome, -0.3, 1.09, 0.5),
      tintedBox(0.04, 0.18, 0.04, cChrome, 0.3, 1.09, 0.5),
      tintedBox(0.11, 0.09, 0.04, cEngine, -0.3, 1.19, 0.5),
      tintedBox(0.11, 0.09, 0.04, cEngine, 0.3, 1.19, 0.5),
      tintedBox(0.18, 0.16, 0.14, cCream, 0, 0.92, 0.66),
      tintedBox(0.5, 0.05, 0.46, cChrome, 0, 0.78, -0.8),
      tintedBox(0.1, 0.05, 0.16, cDark, -0.26, 0.36, -0.05),
      tintedBox(0.1, 0.05, 0.16, cDark, 0.26, 0.36, -0.05),
      tintedBox(0.08, 0.08, 0.52, cChrome, 0.2, 0.32, -0.42),
      tintedBox(0.2, 0.1, 0.04, cRed, 0, 0.74, -1.02),
    ],
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.12 })
  );
  bodyMesh.name = 'motorbike_body_merged';
  leanGroup.add(bodyMesh);

  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.13, 12).toNonIndexed();
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.15, 8).toNonIndexed();
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeoA = new THREE.BoxGeometry(0.145, 0.5, 0.045).toNonIndexed();
  const spokeGeoB = new THREE.BoxGeometry(0.145, 0.045, 0.5).toNonIndexed();
  const wheelParts: TintedPart[] = [
    { geo: wheelGeo, color: cDark },
    { geo: hubGeo, color: cChrome },
    { geo: spokeGeoA, color: cChrome },
    { geo: spokeGeoB, color: cChrome },
  ];
  const mergedWheel = mergeGeometries(
    wheelParts.map((p) => {
      for (const key of Object.keys(p.geo.attributes)) {
        if (key !== 'position' && key !== 'normal' && key !== 'uv') p.geo.deleteAttribute(key);
      }
      const n = p.geo.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        col[i * 3] = p.color.r;
        col[i * 3 + 1] = p.color.g;
        col[i * 3 + 2] = p.color.b;
      }
      p.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return p.geo;
    }),
    false
  )!;
  for (const p of wheelParts) p.geo.dispose();

  const makeWheel = (name: string, z: number): THREE.Group => {
    const w = new THREE.Group();
    w.name = name;
    w.position.set(0, 0.32, z);
    w.add(new THREE.Mesh(mergedWheel, bodyMesh.material));
    leanGroup.add(w);
    return w;
  };

  const frontWheel = makeWheel('bike_wheel_front_dynamic', 0.7);
  const rearWheel = makeWheel('bike_wheel_rear_dynamic', -0.68);

  const cargoMesh = buildTintedMesh(
    [
      tintedBox(0.52, 0.34, 0.42, cCrate, 0, 0.17, 0),
      tintedBox(0.54, 0.05, 0.08, cStrap, 0, 0.35, 0),
      tintedBox(0.44, 0.26, 0.36, cCrate, 0.02, 0.46, -0.01),
      tintedBox(0.46, 0.04, 0.07, cStrap, 0.02, 0.6, -0.01),
    ],
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, metalness: 0.02 })
  );
  cargoMesh.name = 'motorbike_cargo_parcels';
  cargoMesh.position.set(0, 0.8, -0.8);
  cargoMesh.visible = false;
  leanGroup.add(cargoMesh);

  let lastCargoUnits = -1;
  const setCargoUnits = (units: number) => {
    if (units === lastCargoUnits) return;
    lastCargoUnits = units;
    cargoMesh.visible = units > 0;
    cargoMesh.scale.set(1, units >= 10 ? 1.22 : 1, 1);
  };

  return {
    group,
    leanGroup,
    frontWheel,
    rearWheel,
    cargoMesh,
    setCargoUnits,
    dispose: () => {
      bodyMesh.geometry.dispose();
      (bodyMesh.material as THREE.Material).dispose();
      cargoMesh.geometry.dispose();
      (cargoMesh.material as THREE.Material).dispose();
      mergedWheel.dispose();
    },
  };
}
