import * as THREE from 'three';
import { BOAT_DOCK_Z, BOAT_VILLAGE_Z, getCurrentVillageRoute, getVillageVisitPhase } from '../../shared/calendar';
import { PRODUCTS } from '../../shared/catalog';
import {
  moveWithCollisions,
  resolveBoatOverlap,
  resolveCircleVsCircle,
  type SpatialGrid,
} from '../../shared/collision';
import { dampAngle, dampValue } from '../../shared/math';
import {
  computeLodTier,
  distanceSq2,
  getAnimIntervalForTier,
  shouldShowPlanarShadow,
  type LodTier,
} from '../../shared/lod';
import { getCustomerArrivalIntervalSeconds, getMaxActiveCustomers } from '../../shared/rules';
import { computeProductDemandWeight, evaluatePriceSentiment } from '../../shared/market';
import { getVillageDemandPool } from '../../shared/villageVisit';
import type { ActiveCustomerData, BoatStop, CustomerKind, ProductPricing, ProjectedCustomerOrder } from '../../shared/types';
import { buildCustomerBoatLod } from './models/customerBoat';
import type { PlanarShadowBatch, PlanarShadowHandle } from './planarShadow';
import { createRiggedCharacter, type CharacterAnimState, type RiggedCharacter } from './skeleton';
import type { MaterialPalette } from './textures';

const BOAT_NAMES = ['Bu Sari', 'Pak Budi', 'Mbak Ani', 'Pak Joko', 'Bu Wati', 'Mas Dodi', 'Bu Rina', 'Pak Agus', 'Mbak Dewi', 'Pak Hendra'];
const KID_NAMES = ['Adit', 'Rara', 'Dimas', 'Putri', 'Bagas', 'Nadia', 'Bima', 'Citra'];
const FAMILY_NAMES = ['Ibu Tini', 'Pak Rahman', 'Ibu Lestari', 'Bu Ningsih', 'Pak Wawan', 'Mbak Yanti', 'Bu Fatma', 'Pak Slamet'];

const SHIRTS = ['#2c6f73', '#b85c38', '#4d7c42', '#7a4f7a', '#c98a2c', '#3d5a80'];
const KID_SHIRTS = ['#faf7f2', '#eef4f8', '#fdf6e9'];
const KID_SHORTS = ['#9b2c2c', '#284068', '#3c4856'];
const BACKPACK_COLORS = ['#d9534f', '#2b6cb0', '#d69e2e', '#38a169'];
const SKIN_TONES = ['#d29c6e', '#c68d5e', '#b97f53', '#dca87c'];
const BOAT_COLORS = ['#6b4226', '#5a4636', '#7d4d2a', '#4f3a2c'];

export interface SimCustomer {
  kind: CustomerKind;
  data: ActiveCustomerData;
  boatGroup: THREE.Group;
  boatMesh: THREE.LOD;
  disposeBoat: () => void;
  rig: RiggedCharacter;
  paddleMesh: THREE.Mesh;
  parcelMesh: THREE.Mesh | null;
  shadow: PlanarShadowHandle;
  lodTier: LodTier;
  animAccum: number;
  // Boat coordinates (river, for 'boat' customers)
  boatX: number;
  boatZ: number;
  boatYaw: number;
  // Village home spawn coordinates (opposite bank, for foot customers)
  homeX: number;
  homeZ: number;
  // Character coordinates (boat, pier, or inside minimarket)
  x: number;
  y: number;
  z: number;
  yaw: number;
  walkSpeed: number;
  inBoat: boolean;
  waypoints: Array<[number, number]>;
  browsePause: number;
  state: 'arriving' | 'walking_in' | 'browsing' | 'waiting' | 'walking_out' | 'leaving';
  reaction: CharacterAnimState;
  reactionTimer: number;
  slotIndex: number;
  bobPhase: number;
  radius: number;
  boatZAnchor: number;
  // Stuck-recovery tracking when navigating around interior racks/crowds
  stuckTimer?: number;
  // True for outside shoppers turned away at closing time (never entered the barge)
  turnedAway?: boolean;
}

// 6 mooring berths along the minimarket's south river edge relative to boatZ = 6.2 (+5.5 / +8.1 offset)
const MOORING_BERTH_OFFSETS: Array<[number, number]> = [
  [-5.1, 5.5],
  [-2.7, 5.5],
  [-0.3, 5.5],
  [2.1, 5.5],
  [4.5, 5.5],
  [-1.5, 8.1],
];

// 6 opposite-bank home origin coordinates behind Halte Desa Seberang plaza
const VILLAGE_HOME_SPOTS: Array<[number, number]> = [
  [-11.2, 24.5],
  [-7.2, 24.6],
  [-2.4, 24.7],
  [2.4, 24.7],
  [7.2, 24.6],
  [11.4, 24.5],
];

// 6 land queue spots on the Halte Desa Seberang landing stage (front row closest to the boat doorway)
const LAND_QUEUE_SPOTS: Array<[number, number]> = [
  [-1.0, 20.35],
  [1.0, 20.35],
  [-1.0, 21.25],
  [1.0, 21.25],
  [-1.0, 22.15],
  [1.0, 22.15],
];

// Spacious interior browsing spots relative to boatZ (all reachable with 0.7m clearance)
export const BROWSE_LOCAL: Array<[number, number]> = [
  [-1.05, 0.95],  // Center aisle south (facing gondolas 1 & 2)
  [-1.05, -1.05], // Center aisle north (facing gondolas 1 & 2)
  [2.15, 0.95],   // East gondola aisle (facing gondola 2)
  [3.85, 0.95],   // Drinks chiller & ice cream freezer
  [2.85, 1.48],   // East display area
  [-1.05, -0.05], // Center aisle mid
];

// 6 spaced interior checkout queue positions in front of POS counter (relative to boatZ)
// Every spot keeps >= 0.20m extra clearance beyond BOAT_CUSTOMER_COLLISION_RADIUS from fixtures & walls
export const QUEUE_LOCAL: Array<[number, number]> = [
  [2.55, 0.02],
  [3.85, 0.02],
  [2.15, 0.78],
  [3.45, 0.78],
  [2.35, 1.62],
  [3.75, 1.62],
];

const EMPTY_OPEN_DOORS = new Set<string>();
const BOAT_CUSTOMER_COLLISION_RADIUS = 0.7;
const SHOP_SOUTH_PASS_LOCAL_Z = 1.785;
const SHOP_CENTER_AISLE_LOCAL_X = -1.05;
const SHOP_EAST_AISLE_LOCAL_X = 2.15;

/**
 * Computes rack-safe waypoints inside the minimarket barge for a 0.7m-radius shopper.
 * Prevents straight-line routes from cutting into gondolas, checkout counter, chiller, or walls.
 */
export function planShopInteriorRoute(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  boatZ: number
): Array<[number, number]> {
  const flx = fromX;
  const flz = fromZ - boatZ;
  const tlx = toX;
  const tlz = toZ - boatZ;

  const isEast = (lx: number) => lx > 1.45;
  const isCenter = (lx: number) => lx < 0.0;
  const inAisleDepth = (lz: number) => lz < 1.66;

  const pts: Array<[number, number]> = [];
  const pushUnique = (wx: number, wz: number) => {
    const prev = pts.length > 0 ? pts[pts.length - 1] : [fromX, fromZ];
    if (Math.hypot(wx - prev[0], wz - prev[1]) > 0.14) {
      pts.push([wx, wz]);
    }
  };

  const crossHorizontally =
    (isCenter(flx) && isEast(tlx)) ||
    (isEast(flx) && isCenter(tlx)) ||
    (flx <= 1.45 && flx >= 0.0 && isEast(tlx) && inAisleDepth(tlz)) ||
    (tlx <= 1.45 && tlx >= 0.0 && isEast(flx) && inAisleDepth(flz));

  const leavesOrEntersWestDoor =
    (flz > 2.2 && (isEast(tlx) || (tlx < -0.5 && inAisleDepth(tlz)))) ||
    (tlz > 2.2 && (isEast(flx) || (flx < -0.5 && inAisleDepth(flz))));

  if (crossHorizontally || leavesOrEntersWestDoor) {
    // Exit current aisle straight down to the clear south cross-corridor
    if (isEast(flx) && inAisleDepth(flz)) {
      pushUnique(SHOP_EAST_AISLE_LOCAL_X, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
    } else if (isCenter(flx) && inAisleDepth(flz)) {
      pushUnique(SHOP_CENTER_AISLE_LOCAL_X, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
    } else if (flz > 2.2) {
      pushUnique(0, boatZ + 2.75);
      pushUnique(0, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
    }

    // Travel cleanly along the south cross-corridor past boat_gondola_2
    if (isEast(tlx) && inAisleDepth(tlz)) {
      pushUnique(SHOP_EAST_AISLE_LOCAL_X, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
    } else if (isCenter(tlx) && inAisleDepth(tlz)) {
      pushUnique(SHOP_CENTER_AISLE_LOCAL_X, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
    } else if (tlz > 2.2) {
      pushUnique(0, boatZ + SHOP_SOUTH_PASS_LOCAL_Z);
      pushUnique(0, boatZ + 2.75);
    }
  }

  pushUnique(toX, toZ);
  return pts;
}

function appendChainedShopRoute(
  stops: ReadonlyArray<[number, number]>,
  startX: number,
  startZ: number,
  boatZ: number
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cx = startX;
  let cz = startZ;
  for (const [tx, tz] of stops) {
    const leg = planShopInteriorRoute(cx, cz, tx, tz, boatZ);
    for (const wp of leg) {
      const prev = out.length > 0 ? out[out.length - 1] : null;
      if (!prev || Math.hypot(wp[0] - prev[0], wp[1] - prev[1]) > 0.12) {
        out.push(wp);
      }
    }
    cx = tx;
    cz = tz;
  }
  return out;
}

export class CustomerManager {
  private readonly mat: MaterialPalette;
  private readonly scene: THREE.Scene;
  private readonly shadowBatch: PlanarShadowBatch;
  private readonly blockedBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  public readonly customers: SimCustomer[] = [];
  private spawnTimer = 2.0;
  private seq = 1;
  private pricing: Record<string, ProductPricing> = {};
  private rainIntensity = 0;
  private helperServeBonus = false;
  private readonly _projVec = new THREE.Vector3();
  private readonly _otherBoats: Array<{ x: number; z: number; radius: number }> = [];
  public lodSummary = { high: 0, med: 0, low: 0 };

  constructor(
    scene: THREE.Scene,
    mat: MaterialPalette,
    shadowBatch: PlanarShadowBatch,
    blockedBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>
  ) {
    this.scene = scene;
    this.mat = mat;
    this.shadowBatch = shadowBatch;
    this.blockedBoxes = blockedBoxes;
  }

  public setPricing(pricing: Record<string, ProductPricing>): void {
    this.pricing = pricing;
  }

  public setEnvironmentModifiers(rainIntensity: number, helperServeBonus: boolean): void {
    this.rainIntensity = Math.max(0, Math.min(1, rainIntensity));
    this.helperServeBonus = helperServeBonus;
  }

  private pickOrderItems(
    kind: CustomerKind,
    reputation: number,
    morningVisit: boolean,
    day = 1
  ): Array<{ productId: string; quantity: number }> {
    const allowed = kind === 'boat' ? null : new Set(getVillageDemandPool(kind, morningVisit));

    const basePool = PRODUCTS.filter((p) => {
      if (allowed && !allowed.has(p.id)) return false;
      return !p.needsCold || Math.random() > 0.35;
    });
    const pool = basePool.length > 0 ? basePool : PRODUCTS;

    // Weight orders by daily seasonal demand, rain weather, custom price sensitivity, and promos
    const weights = pool.map((p) =>
      computeProductDemandWeight(p, day, this.pricing, this.rainIntensity)
    );
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);

    const pickWeighted = () => {
      let r = Math.random() * Math.max(0.001, totalWeight);
      for (let i = 0; i < pool.length; i++) {
        r -= weights[i];
        if (r <= 0) return pool[i];
      }
      return pool[pool.length - 1];
    };

    const itemCount =
      kind === 'village_kid'
        ? 1 + (Math.random() > 0.55 ? 1 : 0)
        : 1 + (Math.random() > 0.35 ? 1 : 0) + (reputation > 45 && Math.random() > 0.45 ? 1 : 0);

    const chosen = new Set<string>();
    const items: Array<{ productId: string; quantity: number }> = [];
    let guard = 0;
    while (items.length < itemCount && chosen.size < pool.length && guard < 24) {
      guard++;
      const p = pickWeighted();
      if (chosen.has(p.id)) continue;
      chosen.add(p.id);
      const qty = kind === 'village_kid' ? 1 : 1 + (Math.random() > 0.7 ? 1 : 0);
      items.push({ productId: p.id, quantity: qty });
    }
    return items;
  }

  /**
   * Immediately replaces active shoppers when sailing between Home Dock and Halte Desa Seberang
   * so arrivals immediately greet boat customers or village families/kids at the landing stage.
   */
  public reseedForStop(
    stop: BoatStop,
    reputation: number,
    minuteOfDay: number,
    shopOpen = true,
    day = 1
  ): void {
    this.clearAll();
    this.spawnTimer = 2.0;
    if (!shopOpen) return;
    const targetBoatZ = stop === 'village' ? BOAT_VILLAGE_Z : BOAT_DOCK_Z;
    if (stop === 'dock') {
      for (let i = 0; i < 4; i++) {
        this.spawnCustomer(reputation, true, 'dock', targetBoatZ, minuteOfDay, day);
      }
    } else {
      for (let i = 0; i < 4; i++) {
        // 2 villagers already waiting on the landing stage + 2 walking in from their homes
        this.spawnCustomer(reputation, i < 2, 'village', targetBoatZ, minuteOfDay, day);
      }
    }
  }

  public clearAll(): void {
    for (const c of this.customers) {
      this.scene.remove(c.boatGroup, c.rig.root);
      c.rig.dispose();
      c.disposeBoat();
      c.shadow.dispose();
    }
    this.customers.length = 0;
  }

  public spawnCustomer(
    reputation: number,
    startInside = false,
    stop: BoatStop = 'dock',
    boatZ = BOAT_DOCK_Z,
    minuteOfDay = 480,
    day = 1
  ): void {
    const usedSlots = new Set(this.customers.filter((c) => c.state !== 'leaving').map((c) => c.slotIndex));
    let slotIndex = -1;
    for (let i = 0; i < MOORING_BERTH_OFFSETS.length; i++) {
      if (!usedSlots.has(i)) {
        slotIndex = i;
        break;
      }
    }
    if (slotIndex === -1) return;

    const seqNum = this.seq++;
    const morningVisit = getVillageVisitPhase(day, minuteOfDay) === 'active';
    const kind: CustomerKind =
      stop === 'dock'
        ? 'boat'
        : morningVisit
        ? seqNum % 2 === 1
          ? 'village_kid'
          : 'village_family'
        : 'village_family';

    const id = `cust_${seqNum}`;
    const name =
      kind === 'village_kid'
        ? KID_NAMES[seqNum % KID_NAMES.length]
        : kind === 'village_family'
        ? FAMILY_NAMES[seqNum % FAMILY_NAMES.length]
        : BOAT_NAMES[seqNum % BOAT_NAMES.length];

    const skinColor = SKIN_TONES[seqNum % SKIN_TONES.length];
    const shirtColor =
      kind === 'village_kid'
        ? KID_SHIRTS[seqNum % KID_SHIRTS.length]
        : SHIRTS[seqNum % SHIRTS.length];
    const pantsColor =
      kind === 'village_kid'
        ? KID_SHORTS[seqNum % KID_SHORTS.length]
        : '#3a4a54';
    const boatColor = BOAT_COLORS[seqNum % BOAT_COLORS.length];

    const items = this.pickOrderItems(kind, reputation, morningVisit, day);
    let patienceMultSum = 0;
    let hasSteal = false;
    let hasPricey = false;
    for (const item of items) {
      const prod = PRODUCTS.find((p) => p.id === item.productId);
      if (!prod) continue;
      const sent = evaluatePriceSentiment(prod, this.pricing);
      patienceMultSum += sent.patienceMultiplier;
      if (sent.sentiment === 'steal') hasSteal = true;
      if (sent.sentiment === 'pricey') hasPricey = true;
    }
    const avgPatienceMult = items.length > 0 ? patienceMultSum / items.length : 1;
    const baseTag =
      kind === 'village_kid'
        ? 'School Breakfast'
        : kind === 'village_family'
        ? morningVisit
          ? 'Morning Breakfast'
          : 'Family Dinner'
        : 'River Boat';
    const orderTag = hasSteal
      ? `${baseTag} · Promo Buzz`
      : hasPricey
      ? `${baseTag} · Pricey`
      : baseTag;

    const maxPatienceSeconds = Math.round((kind === 'boat' ? 90 : 105) * avgPatienceMult);
    const data: ActiveCustomerData = {
      id,
      name,
      outfitColor: shirtColor,
      hatColor: '#d4b472',
      shirtColor,
      skinColor,
      items,
      patience: 1,
      maxPatienceSeconds,
      customerKind: kind,
      orderTag,
    };

    const boatGroup = new THREE.Group();
    boatGroup.name = `customer_boat_${id}`;
    const boatBuilt = buildCustomerBoatLod(this.mat, boatColor);
    const boatMesh = boatBuilt.lod;
    boatGroup.add(boatMesh);
    boatGroup.visible = kind === 'boat';

    const rig = createRiggedCharacter({
      skinColor,
      shirtColor,
      pantsColor,
      hatColor: '#d4b472',
      hasCapingHat: kind === 'boat' || (kind === 'village_family' && seqNum % 2 === 0),
      hasBackpack: kind === 'village_kid',
      backpackColor: BACKPACK_COLORS[seqNum % BACKPACK_COLORS.length],
      scale: kind === 'village_kid' ? 0.74 : 1,
    });
    const paddleMesh = rig.attachPaddle();
    const shadow = this.shadowBatch.acquire(`shadow_${id}`);

    const [berthOffX, berthOffZ] = MOORING_BERTH_OFFSETS[slotIndex];
    const berthX = berthOffX;
    const berthZ = boatZ + berthOffZ;
    const [homeX, homeZ] = VILLAGE_HOME_SPOTS[slotIndex];

    const toWorldSpot = ([lx, lz]: [number, number]): [number, number] => [lx, boatZ + lz];
    const browseA = toWorldSpot(BROWSE_LOCAL[(slotIndex * 2) % BROWSE_LOCAL.length]);
    const browseB = toWorldSpot(BROWSE_LOCAL[(slotIndex * 2 + 3) % BROWSE_LOCAL.length]);
    const queueSpot = toWorldSpot(QUEUE_LOCAL[slotIndex]);
    const [landQueueX, landQueueZ] = LAND_QUEUE_SPOTS[slotIndex];

    let sc: SimCustomer;

    if (startInside && kind === 'boat') {
      boatGroup.position.set(berthX, -0.35, berthZ);
      boatGroup.rotation.y = Math.PI;
      this.scene.add(boatGroup);
      paddleMesh.visible = false;
      this.scene.add(rig.root);
      const startSpot = slotIndex < 2 ? queueSpot : browseA;
      rig.root.position.set(startSpot[0], 0.15, startSpot[1]);

      sc = {
        kind,
        data,
        boatGroup,
        boatMesh,
        disposeBoat: boatBuilt.dispose,
        rig,
        paddleMesh,
        parcelMesh: null,
        shadow,
        lodTier: 0,
        animAccum: 0,
        boatX: berthX,
        boatZ: berthZ,
        boatYaw: Math.PI,
        homeX,
        homeZ,
        x: startSpot[0],
        y: 0.15,
        z: startSpot[1],
        yaw: Math.PI,
        walkSpeed: 0,
        inBoat: false,
        waypoints: slotIndex < 2 ? [] : appendChainedShopRoute([browseB, queueSpot], startSpot[0], startSpot[1], boatZ),
        browsePause: slotIndex < 2 ? 0 : 1.4 + slotIndex * 0.35,
        state: slotIndex < 2 ? 'waiting' : 'browsing',
        reaction: slotIndex < 2 ? 'wave' : 'idle',
        reactionTimer: 1.5,
        slotIndex,
        bobPhase: Math.random() * Math.PI * 2,
        radius: 1.05,
        boatZAnchor: boatZ,
      };
    } else if (startInside) {
      // Boatless villager already waiting in the land queue on the landing stage
      paddleMesh.visible = false;
      this.scene.add(rig.root);
      rig.root.position.set(landQueueX, 0.15, landQueueZ);

      sc = {
        kind,
        data,
        boatGroup,
        boatMesh,
        disposeBoat: boatBuilt.dispose,
        rig,
        paddleMesh,
        parcelMesh: null,
        shadow,
        lodTier: 0,
        animAccum: 0,
        boatX: 0,
        boatZ: 0,
        boatYaw: Math.PI,
        homeX,
        homeZ,
        x: landQueueX,
        y: 0.15,
        z: landQueueZ,
        yaw: Math.PI,
        walkSpeed: 0,
        inBoat: false,
        waypoints: [],
        browsePause: 0,
        state: 'waiting',
        reaction: 'wave',
        reactionTimer: 1.5,
        slotIndex,
        bobPhase: Math.random() * Math.PI * 2,
        radius: kind === 'village_kid' ? 0.3 : 0.38,
        boatZAnchor: boatZ,
      };
    } else if (kind === 'boat') {
      const fromLeft = slotIndex % 2 === 0;
      const startX = fromLeft ? -22.5 : 22.5;
      const startZ = boatZ + 7.6 + (slotIndex % 3) * 0.8;
      boatGroup.position.set(startX, -0.35, startZ);
      rig.root.position.set(0, 0.05, -0.15);
      boatGroup.add(rig.root);
      this.scene.add(boatGroup);

      sc = {
        kind,
        data,
        boatGroup,
        boatMesh,
        disposeBoat: boatBuilt.dispose,
        rig,
        paddleMesh,
        parcelMesh: null,
        shadow,
        lodTier: 0,
        animAccum: 0,
        boatX: startX,
        boatZ: startZ,
        boatYaw: fromLeft ? Math.PI / 2 : -Math.PI / 2,
        homeX,
        homeZ,
        x: startX,
        y: -0.3,
        z: startZ,
        yaw: fromLeft ? Math.PI / 2 : -Math.PI / 2,
        walkSpeed: 0,
        inBoat: true,
        waypoints: [
          [berthX * 0.45, boatZ + 3.2], // onto south boarding deck
          [0, boatZ + 3.0],             // center wide river doorway
          ...appendChainedShopRoute([browseA, browseB, queueSpot], 0, boatZ + 3.0, boatZ),
        ],
        browsePause: 0,
        state: 'arriving',
        reaction: 'paddle',
        reactionTimer: 0,
        slotIndex,
        bobPhase: Math.random() * Math.PI * 2,
        radius: 1.05,
        boatZAnchor: boatZ,
      };
    } else {
      // Boatless villager walking on foot from opposite-bank stilt houses to the landing stage queue
      paddleMesh.visible = false;
      this.scene.add(rig.root);
      rig.root.position.set(homeX, 0.14, homeZ);

      sc = {
        kind,
        data,
        boatGroup,
        boatMesh,
        disposeBoat: boatBuilt.dispose,
        rig,
        paddleMesh,
        parcelMesh: null,
        shadow,
        lodTier: 0,
        animAccum: 0,
        boatX: 0,
        boatZ: 0,
        boatYaw: Math.PI,
        homeX,
        homeZ,
        x: homeX,
        y: 0.14,
        z: homeZ,
        yaw: Math.PI,
        walkSpeed: 0,
        inBoat: false,
        waypoints: [
          [homeX * 0.42, 22.8],
          [landQueueX * 0.55, 22.15],
          [landQueueX, landQueueZ],
        ],
        browsePause: 0,
        state: 'walking_in',
        reaction: 'walk',
        reactionTimer: 0,
        slotIndex,
        bobPhase: Math.random() * Math.PI * 2,
        radius: kind === 'village_kid' ? 0.3 : 0.38,
        boatZAnchor: boatZ,
      };
    }

    this.customers.push(sc);
  }

  private buildExitWaypoints(c: SimCustomer): Array<[number, number]> {
    const bz = c.boatZAnchor;
    if (c.kind === 'boat') {
      return [
        ...planShopInteriorRoute(c.x, c.z, 0, bz + 3.0, bz),
        [0, bz + 3.22],
        [c.boatX * 0.55, bz + 3.3],
        [c.boatX, bz + 3.55],
      ];
    }
    const [landQueueX] = LAND_QUEUE_SPOTS[c.slotIndex];
    return [
      [landQueueX * 0.55, 22.15],
      [c.homeX * 0.42, 22.8],
      [c.homeX, c.homeZ],
    ];
  }

  public triggerServed(customerId: string, happy: boolean): void {
    const c = this.customers.find((sc) => sc.data.id === customerId);
    if (!c) return;
    if (!c.parcelMesh) {
      c.parcelMesh = c.rig.attachGoodsParcel('#d9b982');
    } else {
      c.parcelMesh.visible = true;
    }
    c.reaction = happy ? 'happy' : 'unhappy';
    c.reactionTimer = 1.1;
    c.state = 'walking_out';
    c.waypoints = this.buildExitWaypoints(c);
  }

  public getWaitingList(): ActiveCustomerData[] {
    return this.customers
      .filter((c) => c.state !== 'leaving' && c.state !== 'walking_out')
      .map((c) => ({ ...c.data }));
  }

  /**
   * Projects waiting & in-shop browsing customers onto screen space for quick-view 3D order previews.
   */
  public getProjectedOrderPreviews(
    camera: THREE.Camera,
    playerX: number,
    playerZ: number
  ): ProjectedCustomerOrder[] {
    const results: Array<ProjectedCustomerOrder & { score: number }> = [];
    for (const c of this.customers) {
      if (c.inBoat) continue;
      if (c.state !== 'waiting' && c.state !== 'browsing' && c.state !== 'walking_in') continue;
      const dist = Math.hypot(c.x - playerX, c.z - playerZ);
      if (dist > 8.5) continue;

      const headY = c.y + (c.kind === 'village_kid' ? 1.56 : 2.04);
      this._projVec.set(c.x, headY, c.z).project(camera);
      if (this._projVec.z >= 1 || this._projVec.z <= -1) continue;

      const screenX = (this._projVec.x + 1) * 0.5;
      const screenY = (1 - this._projVec.y) * 0.5;
      if (screenX < 0.08 || screenX > 0.92 || screenY < 0.1 || screenY > 0.86) continue;

      const centerDist = Math.hypot(screenX - 0.5, screenY - 0.45);
      const stateBonus = c.state === 'waiting' ? 0 : 0.35;
      results.push({
        customer: { ...c.data },
        screenX: Number(screenX.toFixed(3)),
        screenY: Number(screenY.toFixed(3)),
        distance: Number(dist.toFixed(2)),
        focused: false,
        score: centerDist * 3 + dist * 0.12 + stateBonus,
      });
    }

    results.sort((a, b) => a.score - b.score);
    const sliced = results.slice(0, 3);
    if (sliced.length > 0 && sliced[0].distance <= 7.2) {
      sliced[0].focused = true;
    }
    return sliced.map(({ score: _score, ...rest }) => rest);
  }

  /** Solid collision circles for every customer walking outside their boat (minimarket or village pier). */
  public getSolidCircles(): Array<{ cx: number; cz: number; radius: number }> {
    const out: Array<{ cx: number; cz: number; radius: number }> = [];
    for (const c of this.customers) {
      if (!c.inBoat) {
        out.push({ cx: c.x, cz: c.z, radius: c.kind === 'village_kid' ? 0.3 : 0.38 });
      }
    }
    return out;
  }

  public update(
    dt: number,
    elapsed: number,
    shopOpen: boolean,
    reputation: number,
    isClockPaused: boolean,
    cameraFrustum: THREE.Frustum,
    sunDirX: number,
    sunDirZ: number,
    sunElevation: number,
    onTimeout: (customerId: string) => void,
    playerPos?: { x: number; z: number; radius: number },
    boatStop: BoatStop = 'dock',
    boatZ = BOAT_DOCK_Z,
    minuteOfDay = 480,
    day = 1,
    camX = 0,
    camZ = BOAT_DOCK_Z,
    collisionGrid?: SpatialGrid,
    openDoorIds: ReadonlySet<string> = EMPTY_OPEN_DOORS
  ): void {
    // At Home Dock, paddle-boat shoppers arrive whenever the player keeps the market open (Mon–Sat).
    // At Halte Desa Seberang, boatless families & kids walk to the landing stage and queue on land
    // during the morning visit (06:30-08:00) and the afternoon family dinner run (15:00-19:00).
    const villageRoute = getCurrentVillageRoute(day, minuteOfDay);
    const canSpawn = shopOpen;

    if (canSpawn && !isClockPaused) {
      const activeCount = this.customers.filter((c) => c.state !== 'leaving' && c.state !== 'walking_out').length;
      const baseMax = getMaxActiveCustomers(reputation);
      const maxActive = boatStop === 'village' && villageRoute ? Math.min(6, baseMax + 1) : boatStop === 'village' ? Math.max(3, baseMax - 1) : baseMax;
      if (activeCount < maxActive) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnCustomer(reputation, false, boatStop, boatZ, minuteOfDay, day);
          this.spawnTimer = getCustomerArrivalIntervalSeconds(reputation);
        }
      }
    }

    const toRemove: number[] = [];
    let lodHigh = 0;
    let lodMed = 0;
    let lodLow = 0;

    for (let i = 0; i < this.customers.length; i++) {
      const c = this.customers[i];
      c.bobPhase += dt * 1.9;
      const [berthOffX, berthOffZ] = MOORING_BERTH_OFFSETS[c.slotIndex];
      const berthX = berthOffX;
      const berthZ = c.boatZAnchor + berthOffZ;

      this._otherBoats.length = 0;
      if (c.state === 'arriving' && c.kind === 'boat') {
        for (let j = 0; j < this.customers.length; j++) {
          if (j === i) continue;
          const o = this.customers[j];
          if (o.kind === 'boat') {
            this._otherBoats.push({ x: o.boatX, z: o.boatZ, radius: o.radius });
          }
        }
      }
      const otherBoats = this._otherBoats;

      const bobY = -0.35 + Math.sin(c.bobPhase) * 0.032;
      let targetWalkSpeed = 0;

      // When market closes, shoppers still outside heading in turn back (or paddle away).
      // Shoppers already inside the barge (browsing, waiting, or past the doorway) finish & pay.
      if (!shopOpen) {
        if (c.state === 'arriving' && c.kind === 'boat') {
          c.state = 'leaving';
          c.reaction = 'paddle';
          c.reactionTimer = 0;
          c.browsePause = 0;
        } else if (c.state === 'walking_in') {
          const bz = c.boatZAnchor;
          const pastDoorway =
            c.kind === 'boat' && Math.abs(c.x) < 5.8 && c.z > bz - 2.8 && c.z < bz + 2.55;
          if (!pastDoorway) {
            c.browsePause = 0;
            c.reactionTimer = 0;
            c.turnedAway = true;
            c.state = 'walking_out';
            c.reaction = 'walk';
            if (c.kind === 'boat') {
              c.waypoints = [
                [c.x * 0.5, bz + 3.2],
                [c.boatX * 0.55, bz + 3.35],
                [c.boatX, bz + 3.55],
              ];
            } else {
              c.waypoints = [
                [c.x * 0.55, Math.max(c.z, 22.15)],
                [c.homeX * 0.42, 22.8],
                [c.homeX, c.homeZ],
              ];
            }
          }
        }
      }

      if (c.state === 'arriving' && c.kind === 'boat') {
        const dx = berthX - c.boatX;
        const dz = berthZ - c.boatZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.3) {
          const speed = 2.6;
          const step = Math.min(dist, speed * dt);
          const nx = c.boatX + (dx / dist) * step;
          const nz = c.boatZ + (dz / dist) * step;
          const resolved = resolveBoatOverlap(nx, nz, c.radius, otherBoats, this.blockedBoxes);
          c.boatX = resolved.x;
          c.boatZ = resolved.z;
          c.boatYaw = Math.atan2(dx, dz);
          c.reaction = 'paddle';
        } else {
          c.boatYaw = Math.PI;
          c.inBoat = false;
          c.paddleMesh.visible = false;
          this.scene.add(c.rig.root);
          c.x = c.boatX * 0.8;
          c.y = -0.06;
          c.z = c.boatZAnchor + 3.35;
          c.walkSpeed = 0.6;
          c.state = 'walking_in';
          c.reaction = 'walk';
        }
      } else if (c.state === 'walking_in' || c.state === 'browsing') {
        if (c.browsePause > 0) {
          c.browsePause -= dt;
          c.stuckTimer = 0;
          c.reaction = 'idle';
        } else if (c.waypoints.length > 0) {
          const [tx, tz] = c.waypoints[0];
          const dx = tx - c.x;
          const dz = tz - c.z;
          const dist = Math.hypot(dx, dz);
          const isFinal = c.waypoints.length === 1;
          const reachRadius = isFinal ? 0.18 : 0.24;
          if (dist > reachRadius) {
            const prevX = c.x;
            const prevZ = c.z;
            targetWalkSpeed = c.kind === 'village_kid' ? 1.85 : 1.65;
            c.walkSpeed = dampValue(c.walkSpeed, targetWalkSpeed, 8.5, dt);
            const step = Math.min(dist, c.walkSpeed * dt);
            this.moveWalker(c, (dx / dist) * step, (dz / dist) * step, collisionGrid, openDoorIds);
            c.yaw = Math.atan2(dx, dz);
            c.reaction = 'walk';
            this.separateWalkers(c, i, dt, playerPos, collisionGrid, openDoorIds);

            if (c.kind === 'boat') {
              if (Math.hypot(c.x - prevX, c.z - prevZ) < Math.max(0.004, step * 0.12)) {
                c.stuckTimer = (c.stuckTimer ?? 0) + dt;
                if (c.stuckTimer > 0.6) {
                  const dest = c.waypoints[c.waypoints.length - 1];
                  c.waypoints = planShopInteriorRoute(c.x, c.z, dest[0], dest[1], c.boatZAnchor);
                  c.stuckTimer = 0;
                }
              } else {
                c.stuckTimer = 0;
              }
            }
          } else {
            c.stuckTimer = 0;
            c.waypoints.shift();
            if (c.waypoints.length > 0) {
              const bz = c.boatZAnchor;
              const isBrowseStop =
                c.kind === 'boat' &&
                BROWSE_LOCAL.some(([bx, bzOff]) => Math.hypot(tx - bx, tz - (bz + bzOff)) < 0.22);
              if (isBrowseStop) {
                c.state = 'browsing';
                c.browsePause = 1.9 + Math.random() * 1.4;
              }
            } else {
              c.state = 'waiting';
              c.yaw = Math.PI; // face checkout counter (-Z)
              c.reaction = 'wave';
              c.reactionTimer = 1.8;
            }
          }
        }
      } else if (c.state === 'waiting') {
        if (c.reactionTimer > 0) {
          c.reactionTimer -= dt;
          if (c.reactionTimer <= 0) c.reaction = 'idle';
        }
        this.separateWalkers(c, i, dt, playerPos, collisionGrid, openDoorIds);
        if (!isClockPaused) {
          const patienceDrainMult = this.helperServeBonus ? 0.65 : 1.0;
          c.data.patience = Math.max(0, c.data.patience - (dt * patienceDrainMult) / c.data.maxPatienceSeconds);
          if (c.data.patience <= 0) {
            c.reaction = 'unhappy';
            c.reactionTimer = 1.1;
            c.state = 'walking_out';
            c.waypoints = this.buildExitWaypoints(c);
            onTimeout(c.data.id);
          }
        }
      } else if (c.state === 'walking_out') {
        if (c.reactionTimer > 0) {
          c.reactionTimer -= dt;
          c.stuckTimer = 0;
        } else if (c.waypoints.length > 0) {
          const [tx, tz] = c.waypoints[0];
          const dx = tx - c.x;
          const dz = tz - c.z;
          const dist = Math.hypot(dx, dz);
          const isFinal = c.waypoints.length === 1;
          if (dist > (isFinal ? 0.2 : 0.24)) {
            const prevX = c.x;
            const prevZ = c.z;
            targetWalkSpeed = c.kind === 'village_kid' ? 2.0 : 1.85;
            c.walkSpeed = dampValue(c.walkSpeed, targetWalkSpeed, 8.5, dt);
            const step = Math.min(dist, c.walkSpeed * dt);
            this.moveWalker(c, (dx / dist) * step, (dz / dist) * step, collisionGrid, openDoorIds);
            c.yaw = Math.atan2(dx, dz);
            c.reaction = 'walk';
            this.separateWalkers(c, i, dt, playerPos, collisionGrid, openDoorIds);

            if (c.kind === 'boat') {
              if (Math.hypot(c.x - prevX, c.z - prevZ) < Math.max(0.004, step * 0.12)) {
                c.stuckTimer = (c.stuckTimer ?? 0) + dt;
                if (c.stuckTimer > 0.6) {
                  c.waypoints = this.buildExitWaypoints(c);
                  c.stuckTimer = 0;
                }
              } else {
                c.stuckTimer = 0;
              }
            }
          } else {
            c.stuckTimer = 0;
            c.waypoints.shift();
          }
        } else if (c.kind === 'boat') {
          c.inBoat = true;
          c.walkSpeed = 0;
          if (c.parcelMesh) c.parcelMesh.visible = false;
          c.paddleMesh.visible = true;
          c.boatGroup.add(c.rig.root);
          c.rig.root.position.set(0, 0.05, -0.15);
          c.rig.root.rotation.y = 0;
          c.state = 'leaving';
          c.reaction = 'paddle';
        } else {
          // Foot customer arrived back at their kampung home
          toRemove.push(i);
          continue;
        }
      } else if (c.state === 'leaving' && c.kind === 'boat') {
        const leaveX = c.boatX < 0 ? -26 : 26;
        const leaveZ = c.boatZAnchor + 8.0;
        const dx = leaveX - c.boatX;
        const dz = leaveZ - c.boatZ;
        const dist = Math.hypot(dx, dz);
        const speed = 2.7;
        const step = Math.min(dist, speed * dt);
        c.boatX += dist > 0.1 ? (dx / dist) * step : 0;
        c.boatZ += dist > 0.1 ? (dz / dist) * step : 0;
        c.boatYaw = Math.atan2(dx, dz);
        c.reaction = 'paddle';
        if (Math.abs(c.boatX) > 24.5) {
          toRemove.push(i);
          continue;
        }
      }

      if (targetWalkSpeed === 0) {
        c.walkSpeed = dampValue(c.walkSpeed, 0, 10, dt);
      }

      if (c.kind === 'boat') {
        c.boatGroup.position.set(c.boatX, bobY, c.boatZ);
        c.boatGroup.rotation.y = dampAngle(c.boatGroup.rotation.y, c.boatYaw, 4.5, dt);
        c.boatGroup.rotation.z = Math.sin(elapsed * 1.4 + c.bobPhase) * 0.025;
      }

      if (!c.inBoat) {
        const onPier = c.z > c.boatZAnchor + 3.6;
        const targetY = onPier ? 0.14 : 0.15;
        c.y = dampValue(c.y, targetY, 10, dt);
        c.rig.root.position.set(c.x, c.y, c.z);
        c.rig.root.rotation.y = dampAngle(c.rig.root.rotation.y, c.yaw, 9, dt);

        const distSq = distanceSq2(camX, camZ, c.x, c.z);
        c.lodTier = computeLodTier(distSq, c.lodTier);
        if (c.lodTier === 0) lodHigh++;
        else if (c.lodTier === 1) lodMed++;
        else lodLow++;

        if (cameraFrustum.containsPoint(c.rig.root.position)) {
          const interval = getAnimIntervalForTier(c.lodTier);
          c.animAccum += dt;
          if (interval === 0 || c.animAccum >= interval) {
            c.rig.updateAnimation(c.animAccum, c.reaction, c.reaction === 'walk' ? Math.max(0.4, c.walkSpeed) : 0);
            c.animAccum = 0;
          }
        }

        const showShadow = shouldShowPlanarShadow(distSq, c.shadow.visible);
        if (showShadow) {
          const shadowSize = c.kind === 'village_kid' ? 0.26 : 0.34;
          c.shadow.update(
            c.x,
            c.z,
            shadowSize,
            shadowSize,
            sunDirX,
            sunDirZ,
            sunElevation,
            onPier
              ? {
                  minX: -14.5,
                  maxX: 14.5,
                  minZ: 19.6,
                  maxZ: 25.8,
                  y: 0.15,
                }
              : {
                  minX: -6.2,
                  maxX: 6.2,
                  minZ: c.boatZAnchor - 3.6,
                  maxZ: c.boatZAnchor + 3.6,
                  y: 0.16,
                }
          );
        } else {
          c.shadow.visible = false;
        }
      } else {
        const distSq = distanceSq2(camX, camZ, c.boatX, c.boatZ);
        c.lodTier = computeLodTier(distSq, c.lodTier);
        if (c.lodTier === 0) lodHigh++;
        else if (c.lodTier === 1) lodMed++;
        else lodLow++;

        if (cameraFrustum.containsPoint(c.boatGroup.position)) {
          const interval = getAnimIntervalForTier(c.lodTier);
          c.animAccum += dt;
          if (interval === 0 || c.animAccum >= interval) {
            c.rig.updateAnimation(c.animAccum, c.reaction, 0);
            c.animAccum = 0;
          }
        }

        const showShadow = shouldShowPlanarShadow(distSq, c.shadow.visible);
        if (showShadow) {
          c.shadow.update(c.boatX, c.boatZ, 0.72, 1.35, sunDirX, sunDirZ, sunElevation, {
            minX: -36,
            maxX: 36,
            minZ: 9.8,
            maxZ: 19.6,
            y: -0.34,
          });
        } else {
          c.shadow.visible = false;
        }
      }
    }

    this.lodSummary.high = lodHigh;
    this.lodSummary.med = lodMed;
    this.lodSummary.low = lodLow;

    for (let i = toRemove.length - 1; i >= 0; i--) {
      const idx = toRemove[i];
      const rem = this.customers[idx];
      this.scene.remove(rem.boatGroup, rem.rig.root);
      rem.rig.dispose();
      rem.disposeBoat();
      rem.shadow.dispose();
      this.customers.splice(idx, 1);
    }
  }

  private moveWalker(
    c: SimCustomer,
    dx: number,
    dz: number,
    collisionGrid?: SpatialGrid,
    openDoorIds: ReadonlySet<string> = EMPTY_OPEN_DOORS
  ): void {
    if (c.kind !== 'boat' || !collisionGrid) {
      c.x += dx;
      c.z += dz;
      return;
    }
    // The exterior south boarding deck between the shop wall (2.9) and river edge/bollards (3.52–3.72)
    // is narrower than 2 * BOAT_CUSTOMER_COLLISION_RADIUS. When outside the walls and doors are open
    // (or heading out), let shoppers traverse the planks along the deck without pinching on wall ends.
    const bz = c.boatZAnchor;
    if (
      bz !== undefined &&
      c.z - bz > 2.92 &&
      (openDoorIds.has('boat_doors') || c.state === 'walking_out') &&
      (c.state === 'walking_in' || c.state === 'walking_out')
    ) {
      const nextX = Math.max(-5.8, Math.min(5.8, c.x + dx));
      const nextZ = Math.min(bz + 3.62, c.z + dz);
      // Crossing back inside through the open doorway keeps full interior collision checks
      if (nextZ - bz <= 2.92) {
        const moved = moveWithCollisions(c.x, c.z, dx, dz, BOAT_CUSTOMER_COLLISION_RADIUS, collisionGrid, openDoorIds);
        c.x = moved.x;
        c.z = moved.z;
        return;
      }
      c.x = nextX;
      c.z = nextZ;
      return;
    }
    const moved = moveWithCollisions(c.x, c.z, dx, dz, BOAT_CUSTOMER_COLLISION_RADIUS, collisionGrid, openDoorIds);
    c.x = moved.x;
    c.z = moved.z;
  }

  private separateWalkers(
    c: SimCustomer,
    selfIdx: number,
    dt: number,
    playerPos?: { x: number; z: number; radius: number },
    collisionGrid?: SpatialGrid,
    openDoorIds: ReadonlySet<string> = EMPTY_OPEN_DOORS
  ): void {
    // Prevent lateral crowd pushes from pinning a shopper inside the narrow south gondola pass
    const localZ = c.z - (c.boatZAnchor ?? 0);
    const inSouthGondolaPass =
      c.kind === 'boat' &&
      c.state !== 'waiting' &&
      localZ > 1.56 &&
      localZ < 2.06 &&
      c.x > -0.15 &&
      c.x < 1.9;
    if (inSouthGondolaPass) return;

    const minDist = 0.84;
    for (let j = 0; j < this.customers.length; j++) {
      if (j === selfIdx) continue;
      const o = this.customers[j];
      if (o.inBoat) continue;
      const separation = resolveCircleVsCircle(c.x, c.z, minDist / 2, {
        kind: 'circle',
        cx: o.x,
        cz: o.z,
        radius: minDist / 2,
      });
      if (separation.hit) {
        const push = Math.min(1, dt * 6) * 0.5;
        this.moveWalker(c, (separation.x - c.x) * push, (separation.z - c.z) * push, collisionGrid, openDoorIds);
      }
    }
    if (playerPos) {
      const radius = c.kind === 'village_kid' ? 0.3 : 0.38;
      const separation = resolveCircleVsCircle(c.x, c.z, radius, {
        kind: 'circle',
        cx: playerPos.x,
        cz: playerPos.z,
        radius: playerPos.radius,
      });
      if (separation.hit) {
        const push = Math.min(1, dt * 10);
        this.moveWalker(c, (separation.x - c.x) * push, (separation.z - c.z) * push, collisionGrid, openDoorIds);
      }
    }
  }

  public dispose(): void {
    for (const c of this.customers) {
      this.scene.remove(c.boatGroup, c.rig.root);
      c.rig.dispose();
      c.disposeBoat();
      c.shadow.dispose();
    }
    this.customers.length = 0;
  }
}
