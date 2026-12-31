export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Aabb3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Pure slab test checking whether the line segment P(t) = origin + t * dir hits `box`
 * for any t in [tMin, tMax]. Zero allocations.
 */
export function segmentIntersectsAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: Aabb3,
  tMin = 0.001,
  tMax = 0.999
): boolean {
  let lo = tMin;
  let hi = tMax;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > lo) lo = t1;
    if (t2 < hi) hi = t2;
    if (lo > hi) return false;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < box.minY || oy > box.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > lo) lo = t1;
    if (t2 < hi) hi = t2;
    if (lo > hi) return false;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > lo) lo = t1;
    if (t2 < hi) hi = t2;
    if (lo > hi) return false;
  }

  return hi >= lo;
}

/**
 * Returns true if `p` lies inside or on the boundary of `box`.
 */
export function pointInAabb(p: Vec3, box: Aabb3): boolean {
  return (
    p.x >= box.minX &&
    p.x <= box.maxX &&
    p.y >= box.minY &&
    p.y <= box.maxY &&
    p.z >= box.minZ &&
    p.z <= box.maxZ
  );
}

/**
 * Conservative single-wall convex occlusion check.
 * Because both `targetBox` and `wallBox` are convex AABBs, if the camera is outside both
 * and EVERY segment from `cam` to all 8 corners of `targetBox` passes through `wallBox`,
 * then the entire `targetBox` lies strictly inside the umbra of `wallBox` and zero pixels
 * of `targetBox` can be seen.
 */
export function isBoxOccludedBySolidWall(
  cam: Vec3,
  targetBox: Aabb3,
  wallBox: Aabb3
): boolean {
  if (pointInAabb(cam, targetBox) || pointInAabb(cam, wallBox)) {
    return false;
  }

  const xs = [targetBox.minX, targetBox.maxX];
  const ys = [targetBox.minY, targetBox.maxY];
  const zs = [targetBox.minZ, targetBox.maxZ];

  for (let ix = 0; ix < 2; ix++) {
    const dx = xs[ix] - cam.x;
    for (let iy = 0; iy < 2; iy++) {
      const dy = ys[iy] - cam.y;
      for (let iz = 0; iz < 2; iz++) {
        const dz = zs[iz] - cam.z;
        if (!segmentIntersectsAabb(cam.x, cam.y, cam.z, dx, dy, dz, wallBox, 0.001, 0.999)) {
          return false;
        }
      }
    }
  }
  return true;
}

export function isBoxOccludedByAnySolidWall(
  cam: Vec3,
  targetBox: Aabb3,
  walls: ReadonlyArray<Aabb3>
): boolean {
  if (pointInAabb(cam, targetBox)) return false;
  for (let i = 0; i < walls.length; i++) {
    if (isBoxOccludedBySolidWall(cam, targetBox, walls[i])) {
      return true;
    }
  }
  return false;
}
