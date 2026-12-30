import * as THREE from 'three';
import { computeBakedVertexAo, type BakedOccluderBox } from '../../../shared/baking';
import type { MaterialPalette } from '../textures';
import { WALL_DECAL_LIFT, generateDecalPlacements, type DecalPlacement } from './decalPlan';

export interface VillageDockDecalsBuild {
  group: THREE.Group;
  zoneMeshes: THREE.Mesh[];
  decalCount: number;
  dispose: () => void;
}

/** [sx, sy, u, v] 6-vertex non-indexed quad (CCW) */
const QUAD_VERTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-0.5, -0.5, 0, 0],
  [0.5, -0.5, 1, 0],
  [0.5, 0.5, 1, 1],
  [-0.5, -0.5, 0, 0],
  [0.5, 0.5, 1, 1],
  [-0.5, 0.5, 0, 1],
];

export function buildVillageAndDockDecals(
  mat: MaterialPalette,
  worldOccluders: ReadonlyArray<BakedOccluderBox>
): VillageDockDecalsBuild {
  const group = new THREE.Group();
  group.name = 'village_dock_decals';
  group.matrixAutoUpdate = false;
  group.updateMatrix();

  const byZone = new Map<string, DecalPlacement[]>();
  for (const p of generateDecalPlacements()) {
    const list = byZone.get(p.zone);
    if (list) list.push(p);
    else byZone.set(p.zone, [p]);
  }

  const zoneMeshes: THREE.Mesh[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();

  for (const [zone, items] of byZone) {
    const count = items.length * 6;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const colors = new Float32Array(count * 3);
    const atlasRects = new Float32Array(count * 4);
    const atlasMats = new Float32Array(count * 2);

    let v = 0;
    for (const p of items) {
      const tile = mat.decalTiles[p.kind];
      tmpColor.set(p.tint);
      const cosYaw = Math.cos(p.yaw);
      const sinYaw = Math.sin(p.yaw);
      const cosTilt = Math.cos(p.tilt);
      const sinTilt = Math.sin(p.tilt);
      const nx = p.orientation === 'ground' ? 0 : sinYaw;
      const ny = p.orientation === 'ground' ? 1 : 0;
      const nz = p.orientation === 'ground' ? 0 : cosYaw;

      for (const [sx, sy, u, vv] of QUAD_VERTS) {
        let wx: number;
        let wy: number;
        let wz: number;
        if (p.orientation === 'ground') {
          const lx = sx * p.w;
          const lz = -sy * p.h;
          wx = p.x + lx * cosYaw + lz * sinYaw;
          wy = p.y;
          wz = p.z - lx * sinYaw + lz * cosYaw;
        } else {
          const lx = sx * p.w;
          const ly = sy * p.h;
          const du = lx * cosTilt - ly * sinTilt;
          const dy = lx * sinTilt + ly * cosTilt;
          wx = p.x + WALL_DECAL_LIFT * sinYaw + du * cosYaw;
          wy = p.y + dy;
          wz = p.z + WALL_DECAL_LIFT * cosYaw - du * sinYaw;
        }

        const ao = computeBakedVertexAo(wx, wy, wz, nx, ny, nz, worldOccluders, {
          floorY: 0,
          contactHeight: 0.6,
          minAo: 0.64,
        });

        const i3 = v * 3;
        const i2 = v * 2;
        const i4 = v * 4;
        positions[i3] = wx;
        positions[i3 + 1] = wy;
        positions[i3 + 2] = wz;
        normals[i3] = nx;
        normals[i3 + 1] = ny;
        normals[i3 + 2] = nz;
        uvs[i2] = u;
        uvs[i2 + 1] = vv;
        colors[i3] = tmpColor.r * ao;
        colors[i3 + 1] = tmpColor.g * ao;
        colors[i3 + 2] = tmpColor.b * ao;
        atlasRects[i4] = tile.u0;
        atlasRects[i4 + 1] = tile.v0;
        atlasRects[i4 + 2] = tile.rx;
        atlasRects[i4 + 3] = tile.ry;
        atlasMats[i2] = tile.roughness;
        atlasMats[i2 + 1] = tile.metalness;
        v++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aAtlasRect', new THREE.BufferAttribute(atlasRects, 4));
    geo.setAttribute('aAtlasMat', new THREE.BufferAttribute(atlasMats, 2));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geos.push(geo);

    const mesh = new THREE.Mesh(geo, mat.decalMaterial);
    mesh.name = zone;
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.updateMatrix();
    mesh.userData.skipReflection = true;
    group.add(mesh);
    zoneMeshes.push(mesh);
  }

  group.updateMatrixWorld(true);

  return {
    group,
    zoneMeshes,
    decalCount: zoneMeshes.reduce((sum, m) => sum + m.geometry.getAttribute('position').count / 6, 0),
    dispose: () => {
      for (const g of geos) g.dispose();
    },
  };
}
