import * as THREE from 'three';

export interface ShadowSurfaceBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

export interface PlanarShadowDisc {
  mesh: THREE.Mesh;
  update: (
    cx: number,
    cz: number,
    radiusX: number,
    radiusZ: number,
    sunDirX: number,
    sunDirZ: number,
    sunElevation: number,
    bounds: ShadowSurfaceBounds
  ) => void;
  dispose: () => void;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedShadowGeo: THREE.PlaneGeometry | null = null;

function getSharedResources() {
  if (!sharedShadowTex) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 30);
    grad.addColorStop(0, 'rgba(18, 16, 12, 0.55)');
    grad.addColorStop(0.65, 'rgba(18, 16, 12, 0.25)');
    grad.addColorStop(1, 'rgba(18, 16, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    sharedShadowTex = new THREE.CanvasTexture(c);
    sharedShadowTex.needsUpdate = true;
  }
  if (!sharedShadowMat) {
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: sharedShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }
  if (!sharedShadowGeo) {
    sharedShadowGeo = new THREE.PlaneGeometry(1, 1);
    sharedShadowGeo.rotateX(-Math.PI / 2);
  }
  return { geo: sharedShadowGeo, mat: sharedShadowMat };
}

/**
 * Fast flattened planar shadow projected along the sun vector onto a ground/deck/dock surface,
 * clamped so it never spills past the surface rectangle.
 */
export function createPlanarShadow(name: string): PlanarShadowDisc {
  const { geo, mat } = getSharedResources();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.userData.skipReflection = true;
  mesh.renderOrder = 1;

  return {
    mesh,
    update: (cx, cz, radiusX, radiusZ, sunDirX, sunDirZ, sunElevation, bounds) => {
      const stretch = Math.max(0.25, Math.min(1.35, 1 / Math.max(0.35, sunElevation)));
      const offsetX = -sunDirX * 0.42 * stretch;
      const offsetZ = -sunDirZ * 0.42 * stretch;

      const desiredW = radiusX * (1.7 + stretch * 0.45);
      const desiredD = radiusZ * (1.7 + stretch * 0.45);

      const minX = Math.max(bounds.minX, cx + offsetX - desiredW * 0.5);
      const maxX = Math.min(bounds.maxX, cx + offsetX + desiredW * 0.5);
      const minZ = Math.max(bounds.minZ, cz + offsetZ - desiredD * 0.5);
      const maxZ = Math.min(bounds.maxZ, cz + offsetZ + desiredD * 0.5);

      const clampedW = maxX - minX;
      const clampedD = maxZ - minZ;

      if (clampedW <= 0.05 || clampedD <= 0.05) {
        mesh.visible = false;
        return;
      }

      mesh.visible = true;
      mesh.position.set((minX + maxX) * 0.5, bounds.y + 0.025, (minZ + maxZ) * 0.5);
      mesh.scale.set(clampedW, 1, clampedD);
    },
    dispose: () => {
      // Geometry/material are shared across shadow discs
    },
  };
}
