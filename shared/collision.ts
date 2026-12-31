import type { SupplierId } from './types';

export type ColliderShape =
  | {
      kind: 'aabb';
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      minY?: number;
      maxY?: number;
    }
  | {
      kind: 'circle';
      cx: number;
      cz: number;
      radius: number;
      minY?: number;
      maxY?: number;
    };

export interface WorldCollider {
  id: string;
  label: string;
  shape: ColliderShape;
  solid: boolean;
  /** Optional door link: when door is open, solid check is skipped */
  doorId?: string;
  /** Layer tags for filtering (e.g. water edge, wall, boat, furniture) */
  tag: 'wall' | 'door' | 'furniture' | 'water' | 'vehicle' | 'boat' | 'prop' | 'person';
}

export interface InteractionZone {
  id: string;
  label: string;
  hint: string;
  cx: number;
  cz: number;
  radius: number;
  action: 'pos' | 'warehouse' | 'house' | 'travel' | 'bike' | 'supplier' | 'door' | 'lift' | 'sail';
  doorId?: string;
  supplierId?: SupplierId;
}

export class SpatialGrid {
  private readonly cellSize: number;
  private readonly cells = new Map<string, WorldCollider[]>();
  public readonly all: WorldCollider[] = [];

  constructor(cellSize = 6) {
    this.cellSize = cellSize;
  }

  private getBounds(c: WorldCollider): { minX: number; maxX: number; minZ: number; maxZ: number } {
    if (c.shape.kind === 'aabb') {
      return {
        minX: c.shape.minX,
        maxX: c.shape.maxX,
        minZ: c.shape.minZ,
        maxZ: c.shape.maxZ,
      };
    }
    return {
      minX: c.shape.cx - c.shape.radius,
      maxX: c.shape.cx + c.shape.radius,
      minZ: c.shape.cz - c.shape.radius,
      maxZ: c.shape.cz + c.shape.radius,
    };
  }

  private key(ix: number, iz: number): string {
    return `${ix},${iz}`;
  }

  add(collider: WorldCollider): void {
    this.all.push(collider);
    const b = this.getBounds(collider);
    const x0 = Math.floor(b.minX / this.cellSize);
    const x1 = Math.floor(b.maxX / this.cellSize);
    const z0 = Math.floor(b.minZ / this.cellSize);
    const z1 = Math.floor(b.maxZ / this.cellSize);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        const list = this.cells.get(k);
        if (list) list.push(collider);
        else this.cells.set(k, [collider]);
      }
    }
  }

  query(minX: number, minZ: number, maxX: number, maxZ: number): WorldCollider[] {
    const x0 = Math.floor(minX / this.cellSize);
    const x1 = Math.floor(maxX / this.cellSize);
    const z0 = Math.floor(minZ / this.cellSize);
    const z1 = Math.floor(maxZ / this.cellSize);
    const seen = new Set<string>();
    const out: WorldCollider[] = [];
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const list = this.cells.get(this.key(ix, iz));
        if (!list) continue;
        for (const c of list) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            out.push(c);
          }
        }
      }
    }
    return out;
  }
}

export function isColliderActive(
  c: WorldCollider,
  openDoorIds: ReadonlySet<string>
): boolean {
  if (!c.solid) return false;
  if (c.doorId && openDoorIds.has(c.doorId)) return false;
  return true;
}

function resolveCircleVsAABB(
  px: number,
  pz: number,
  radius: number,
  box: Extract<ColliderShape, { kind: 'aabb' }>
): { x: number; z: number; hit: boolean } {
  const closestX = Math.max(box.minX, Math.min(px, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));
  const dx = px - closestX;
  const dz = pz - closestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) {
    return { x: px, z: pz, hit: false };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: px + (dx / dist) * push,
      z: pz + (dz / dist) * push,
      hit: true,
    };
  }

  // Center is inside box; push out along minimum penetration axis
  const left = Math.abs(px - box.minX);
  const right = Math.abs(box.maxX - px);
  const top = Math.abs(pz - box.minZ);
  const bottom = Math.abs(box.maxZ - pz);
  const minPen = Math.min(left, right, top, bottom);
  if (minPen === left) return { x: box.minX - radius, z: pz, hit: true };
  if (minPen === right) return { x: box.maxX + radius, z: pz, hit: true };
  if (minPen === top) return { x: px, z: box.minZ - radius, hit: true };
  return { x: px, z: box.maxZ + radius, hit: true };
}

function resolveCircleVsCircle(
  px: number,
  pz: number,
  radius: number,
  other: Extract<ColliderShape, { kind: 'circle' }>
): { x: number; z: number; hit: boolean } {
  const dx = px - other.cx;
  const dz = pz - other.cz;
  const minDist = radius + other.radius;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return { x: px, z: pz, hit: false };
  }
  if (distSq < 1e-8) {
    return { x: px + minDist, z: pz, hit: true };
  }
  const dist = Math.sqrt(distSq);
  const push = minDist - dist;
  return {
    x: px + (dx / dist) * push,
    z: pz + (dz / dist) * push,
    hit: true,
  };
}

/**
 * Swept-substep movement resolver with smooth wall sliding and anti-tunneling.
 * Prevents walking through thin walls or doors even when sprinting.
 */
export function moveWithCollisions(
  startX: number,
  startZ: number,
  dx: number,
  dz: number,
  radius: number,
  grid: SpatialGrid,
  openDoorIds: ReadonlySet<string>,
  dynamicCircles: Array<{ cx: number; cz: number; radius: number }> = []
): { x: number; z: number; collided: boolean } {
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    return { x: startX, z: startZ, collided: false };
  }

  // Max step <= 0.4 * radius guarantees we never tunnel through thin walls/doors
  const maxStep = Math.max(0.08, radius * 0.4);
  const steps = Math.max(1, Math.ceil(dist / maxStep));
  const stepX = dx / steps;
  const stepZ = dz / steps;

  let x = startX;
  let z = startZ;
  let collided = false;

  for (let s = 0; s < steps; s++) {
    x += stepX;
    z += stepZ;

    const nearby = grid.query(x - radius - 0.5, z - radius - 0.5, x + radius + 0.5, z + radius + 0.5);
    // Run two relaxation passes so corners resolve cleanly without jitter
    for (let pass = 0; pass < 2; pass++) {
      for (const c of nearby) {
        if (!isColliderActive(c, openDoorIds)) continue;
        const res =
          c.shape.kind === 'aabb'
            ? resolveCircleVsAABB(x, z, radius, c.shape)
            : resolveCircleVsCircle(x, z, radius, c.shape);
        if (res.hit) {
          x = res.x;
          z = res.z;
          collided = true;
        }
      }
      for (const dc of dynamicCircles) {
        const res = resolveCircleVsCircle(x, z, radius, {
          kind: 'circle',
          cx: dc.cx,
          cz: dc.cz,
          radius: dc.radius,
        });
        if (res.hit) {
          x = res.x;
          z = res.z;
          collided = true;
        }
      }
    }
  }

  return { x, z, collided };
}

/**
 * Checks whether a line segment (e.g., third-person camera ray) intersects an AABB in 3D,
 * returning the closest hit t in [0, 1].
 */
export function raycastAABB3D(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  box: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
): number | null {
  const dx = tx - ox;
  const dy = ty - oy;
  const dz = tz - oz;

  let tmin = 0;
  let tmax = 1;

  const axes: Array<[number, number, number, number]> = [
    [ox, dx, box.minX, box.maxX],
    [oy, dy, box.minY, box.maxY],
    [oz, dz, box.minZ, box.maxZ],
  ];

  for (const [o, d, min, max] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
    } else {
      const inv = 1 / d;
      let t1 = (min - o) * inv;
      let t2 = (max - o) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }

  return tmin;
}

/**
 * Pulls the third-person camera closer when walls/roofs lie between anchor and desired eye.
 */
export function pullCameraFromWalls(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  grid: SpatialGrid,
  openDoorIds: ReadonlySet<string>,
  margin = 0.25
): { x: number; y: number; z: number } {
  const minX = Math.min(ox, tx) - 0.5;
  const maxX = Math.max(ox, tx) + 0.5;
  const minZ = Math.min(oz, tz) - 0.5;
  const maxZ = Math.max(oz, tz) + 0.5;
  const candidates = grid.query(minX, minZ, maxX, maxZ);

  let closestT = 1;
  for (const c of candidates) {
    if (!isColliderActive(c, openDoorIds)) continue;
    const isTallStructure =
      c.tag === 'wall' ||
      c.tag === 'door' ||
      ((c.tag === 'prop' || c.tag === 'furniture') && (c.shape.maxY ?? 0) >= 1.9);
    if (!isTallStructure) continue;
    if (c.shape.kind !== 'aabb') continue;
    const hitT = raycastAABB3D(ox, oy, oz, tx, ty, tz, {
      minX: c.shape.minX,
      maxX: c.shape.maxX,
      minY: c.shape.minY ?? 0,
      maxY: c.shape.maxY ?? 3.6,
      minZ: c.shape.minZ,
      maxZ: c.shape.maxZ,
    });
    if (hitT !== null && hitT < closestT) {
      closestT = hitT;
    }
  }

  if (closestT >= 1) return { x: tx, y: ty, z: tz };
  const totalDist = Math.hypot(tx - ox, ty - oy, tz - oz);
  const safeDist = Math.max(0.55, closestT * totalDist - margin);
  const ratio = totalDist > 1e-6 ? safeDist / totalDist : 0;
  return {
    x: ox + (tx - ox) * ratio,
    y: oy + (ty - oy) * ratio,
    z: oz + (tz - oz) * ratio,
  };
}

export function findNearestInteraction(
  px: number,
  pz: number,
  zones: InteractionZone[]
): InteractionZone | null {
  let best: InteractionZone | null = null;
  let bestDist = Infinity;
  for (const z of zones) {
    const d = Math.hypot(px - z.cx, pz - z.cz);
    if (d <= z.radius && d < bestDist) {
      bestDist = d;
      best = z;
    }
  }
  return best;
}

/**
 * Separates customer paddle boats from each other, the shop boat, and the dock.
 */
export function resolveBoatOverlap(
  x: number,
  z: number,
  radius: number,
  otherBoats: Array<{ x: number; z: number; radius: number }>,
  blockedBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): { x: number; z: number } {
  let nx = x;
  let nz = z;
  for (let pass = 0; pass < 4; pass++) {
    for (const b of otherBoats) {
      const res = resolveCircleVsCircle(nx, nz, radius, {
        kind: 'circle',
        cx: b.x,
        cz: b.z,
        radius: b.radius,
      });
      if (res.hit) {
        // Add tiny tangential separation when collinear so boats fan out smoothly
        if (Math.abs(nx - b.x) < 0.05 && pass < 2) {
          nx += 0.35 * radius;
        } else {
          nx = res.x;
        }
        nz = res.z;
      }
    }
    for (const box of blockedBoxes) {
      const res = resolveCircleVsAABB(nx, nz, radius, { kind: 'aabb', ...box });
      nx = res.x;
      nz = res.z;
    }
  }
  return { x: nx, z: nz };
}
