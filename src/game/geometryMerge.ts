import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MovingPart {
  name: string;
  pivot: THREE.Object3D;
  motion: 'hingeY' | 'hingeX' | 'slideX' | 'slideZ' | 'spinY' | 'spinX' | 'liftY' | 'swayZ';
  trigger: 'door' | 'interact' | 'always' | 'openSession' | 'travel' | 'lift';
  closedValue: number;
  openValue: number;
  currentValue: number;
  doorId?: string;
}

export interface StaticPartSpec {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  matrix?: THREE.Matrix4;
}

/**
 * Merges static named parts grouped by material into one batched BufferGeometry per material.
 * Dramatically cuts draw calls while keeping every part declared by name in its model file.
 */
export function buildMergedStaticGroup(
  name: string,
  parts: StaticPartSpec[],
  skipReflection = false
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;

  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  for (const part of parts) {
    const nonIdx = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    // Ensure consistent attributes for merging (position, normal, uv)
    if (!nonIdx.getAttribute('normal')) {
      nonIdx.computeVertexNormals();
    }
    if (!nonIdx.getAttribute('uv')) {
      const count = nonIdx.getAttribute('position').count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip unexpected attributes so mergeGeometries never fails
    for (const key of Object.keys(nonIdx.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        nonIdx.deleteAttribute(key);
      }
    }

    pos.set(...(part.position ?? [0, 0, 0]));
    euler.set(...(part.rotation ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    scl.set(...(part.scale ?? [1, 1, 1]));
    if (part.matrix) {
      mat4.copy(part.matrix);
    } else {
      mat4.compose(pos, quat, scl);
    }
    nonIdx.applyMatrix4(mat4);

    part.geometry.dispose();

    const arr = byMat.get(part.material);
    if (arr) arr.push(nonIdx);
    else byMat.set(part.material, [nonIdx]);
  }

  let idx = 0;
  for (const [material, geos] of byMat.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `${name}_batch_${idx++}`;
    mesh.userData.skipReflection = skipReflection;
    group.add(mesh);
  }

  return group;
}

export function createBox(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}
