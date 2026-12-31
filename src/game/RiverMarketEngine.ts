import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BOAT_DOCK_Z,
  BOAT_VILLAGE_Z,
  getMarketScheduleOpen,
  getSunProgress,
  isMarketOpenEffective,
  isShopOpen,
} from '../../shared/calendar';
import {
  findNearestInteraction,
  moveWithCollisions,
  pullCameraFromWalls,
  resolveCircleVsCircle,
  type InteractionZone,
} from '../../shared/collision';
import { dampAngle, dampValue, normalizeAngle, smoothstep01 } from '../../shared/math';
import {
  computeLodTier,
  distanceSq2,
  getAnimIntervalForTier,
  shouldShowPlanarShadow,
  type LodTier,
} from '../../shared/lod';
import type {
  ActiveCustomerData,
  BikePose,
  BoatStop,
  GraphicsQuality,
  HelperDuty,
  PlaceId,
  PlayerPose,
  ProductPricing,
  ProjectedCustomerOrder,
  RenderScale,
  RideStatus,
  StockBatch,
  SupplierId,
} from '../../shared/types';
import { getBikeTopSpeedMs, getUpgradeLevel } from '../../shared/upgrades';
import {
  BIKE_HOME,
  SUPPLIER_WORLD,
  WORLD_LIMITS,
  computeRideClockMinutesPerSecond,
  findSupplierAtPosition,
} from '../../shared/supplierLocations';
import {
  getWeatherState,
  isWeatherPhase,
  type WeatherPhase,
  type WeatherState,
} from '../../shared/weather';
import {
  playBoatHornAndEngine,
  playShopBell,
  playWaterSplash,
  playWoodClick,
  stopAmbience,
  unlockAudio,
  updateAmbience,
} from './audio';
import { createBoatWake, createRiverWildlife, type BoatWakeFx, type RiverWildlifeFx } from './ambientFx';
import { CustomerManager } from './customers';
import { disposeCachedHullMaterials } from './models/customerBoat';
import {
  createPlanarShadowBatch,
  type PlanarShadowBatch,
  type PlanarShadowHandle,
  type ShadowSurfaceBounds,
} from './planarShadow';
import { createRiggedCharacter, type CharacterAnimState, type RiggedCharacter } from './skeleton';
import { buildRideableMotorbike, type RideableMotorbike } from './models/motorbike';
import { WHOLESALER_ATTENDANT } from './models/supplierPlan';
import {
  MAIN_VILLAGE_PATHS,
  VILLAGE_WALK_BOUNDS,
  computePathLengths,
  getVillagerActivityLevel,
  isCommunityVillagerActive,
  samplePolylineAtDistance,
  type PathLengths,
} from './models/villagePlan';
import { createMaterialPalette } from './textures';
import { createPlanarWater } from './water';
import { createWeatherFx } from './weatherFx';
import { buildRiverWorld } from './worldLayout';

export interface EngineStats {
  fps: number;
  frameTimeMs?: number;
  minFps?: number;
  drawCalls: number;
  triangles: number;
  lodHigh?: number;
  lodMed?: number;
  lodLow?: number;
  shelfPropsVisible?: boolean;
  interiorVisible?: boolean;
  bakedSourceMeshes?: number;
  bakedBatches?: number;
  bakedZones?: number;
}

export interface EngineCallbacks {
  onInteractionChange: (zone: InteractionZone | null) => void;
  onAction: (zone: InteractionZone) => void;
  onCustomersChange: (list: ActiveCustomerData[]) => void;
  onCustomerTimeout: (customerId: string) => void;
  onClockTick: (deltaMinutes: number) => void;
  onPoseSave: (pose: PlayerPose, bikePose?: BikePose) => void;
  onRideStatusChange?: (status: RideStatus) => void;
  onStatsUpdate: (stats: EngineStats) => void;
  onDebugToggle: (which: 'f3' | 'f4') => void;
  onViewModeChange: (mode: 'first' | 'third') => void;
  onWeatherChange?: (weather: WeatherState) => void;
  onOrderPreviewsChange?: (previews: ProjectedCustomerOrder[]) => void;
  onToggleShopOpen?: () => void;
  onEscape: () => void;
}

const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _npcSphere = new THREE.Sphere(new THREE.Vector3(), 1.15);
const VILLAGE_MAIN_PATH_LENGTHS: PathLengths[] = MAIN_VILLAGE_PATHS.map((p) => computePathLengths(p.points));
const _skyMorning = new THREE.Color('#c8e1ee');
const _skyNoon = new THREE.Color('#9fd0eb');
const _skyEvening = new THREE.Color('#de9363');
const _skyNight = new THREE.Color('#182438');
const _skyOvercast = new THREE.Color('#8ea5b2');
const _waterMorning = new THREE.Color('#1d6968');
const _waterNoon = new THREE.Color('#187478');
const _waterEvening = new THREE.Color('#274759');
const _waterNight = new THREE.Color('#0c1829');
const _waterOvercast = new THREE.Color('#244f58');
const _sunDay = new THREE.Color('#fff1d6');
const _sunDusk = new THREE.Color('#ff9d5c');
const _sunMoon = new THREE.Color('#7a9ad1');
const _hemiSkyDay = new THREE.Color('#cde6f5');
const _hemiSkyDusk = new THREE.Color('#7c6e8f');
const _hemiSkyNight = new THREE.Color('#2b3c5c');
const _hemiGroundDay = new THREE.Color('#7b6343');
const _hemiGroundNight = new THREE.Color('#231d19');
const _curSky = new THREE.Color();
const _curWater = new THREE.Color();
const _curSun = new THREE.Color();
const _curHemiSky = new THREE.Color();
const _curHemiGround = new THREE.Color();
const _camFpPos = new THREE.Vector3();
const _camTpPos = new THREE.Vector3();
const _camSmoothTpPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _camQuatFp = new THREE.Quaternion();
const _camQuatTp = new THREE.Quaternion();
const _camLookMat = new THREE.Matrix4();
const _camUp = new THREE.Vector3(0, 1, 0);

export class RiverMarketEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private readonly water: ReturnType<typeof createPlanarWater>;
  private readonly world: ReturnType<typeof buildRiverWorld>;
  private readonly materials: ReturnType<typeof createMaterialPalette>;
  private readonly shadowBatch: PlanarShadowBatch;
  private readonly playerRig: RiggedCharacter;
  private readonly playerShadow: PlanarShadowHandle;
  private readonly villagerRig: RiggedCharacter;
  private readonly villagerShadow: PlanarShadowHandle;
  private villagerLodTier: LodTier = 1;
  private villagerAnimAccum = 0;
  private readonly villagerNpcs: Array<{
    rig: RiggedCharacter;
    shadow: PlanarShadowHandle;
    x: number;
    z: number;
    baseY: number;
    yaw: number;
    pathIndex?: number;
    pathDist: number;
    dir: 1 | -1;
    speed: number;
    lateral: number;
    activityTier: 0 | 1 | 2;
    active: boolean;
    moving: boolean;
    lodTier: LodTier;
    animAccum: number;
  }>;
  private readonly customers: CustomerManager;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.Fog;
  private readonly weatherFx: ReturnType<typeof createWeatherFx>;
  private readonly boatWake: BoatWakeFx;
  private readonly riverWildlife: RiverWildlifeFx;
  private readonly helperRig: RiggedCharacter;
  private helperHired = false;
  private helperDuty: HelperDuty = 'restock';
  private readonly colliderDebugGroup = new THREE.Group();
  private readonly callbacksRef: { current: EngineCallbacks };

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private mode: 'title' | 'playing' | 'paused' = 'title';
  private panelOpen = false;
  private clockPaused = false;
  private shopCloseContext = '';
  private graphicsQuality: GraphicsQuality = 'high';
  private renderScale: RenderScale = 100;
  private readonly basePixelRatio: number;
  private showColliders = false;

  // Player kinematic state
  private px = 0;
  private py = 0;
  private pz = -0.6;
  private vx = 0;
  private vz = 0;
  private smoothMoveSpeed = 0;
  private smoothBobWeight = 0;
  private yaw = 0;
  private targetYaw = 0;
  private pitch = -0.05;
  private targetPitch = -0.05;
  private playerFacingYaw = Math.PI;
  private viewMode: 'first' | 'third' = 'first';
  private viewBlend = 0;
  private openDoors = new Set<string>(['wh_door', 'boat_doors']);
  private lastSessionOpen: boolean | null = null;
  private liftOpen = false;
  private travelSpinTimer = 0;

  // Rideable motorbike (dynamic, never in static bake zones or SpatialGrid)
  private readonly bike: RideableMotorbike;
  private bikeX: number;
  private bikeZ: number;
  private bikeHeading: number;
  private bikeSpeed = 0;
  private bikeSteerVisual = 0;
  private bikeLean = 0;
  private isRidingBike = false;
  private savedViewModeBeforeRide: 'first' | 'third' = 'first';
  private engineTier = 1;
  private waypointSupplier: SupplierId | null = null;
  private rideSyncAccumSec = 0;
  private readonly bikeZone: InteractionZone = {
    id: 'zone_dynamic_bike',
    label: 'Ride Motorbike',
    hint: 'Press E to ride · W/S throttle · A/D steer · Shift boost · F get off',
    cx: 0,
    cz: 0,
    radius: 2.8,
    action: 'bike',
  };
  private ridingAllowedInteractions: Record<BoatStop, InteractionZone[]>;
  private readonly beaconGroup = new THREE.Group();
  private readonly beaconDiamond: THREE.Mesh;
  private readonly beaconPillarGeo: THREE.BufferGeometry;
  private readonly beaconDiamondGeo: THREE.BufferGeometry;
  private readonly beaconPillarMat: THREE.MeshBasicMaterial;
  private readonly beaconDiamondMat: THREE.MeshBasicMaterial;

  // Floating minimarket mooring & river crossing state
  private boatStop: BoatStop = 'dock';
  private boatZ = BOAT_DOCK_Z;
  private boatTargetZ = BOAT_DOCK_Z;
  private sailStartZ = BOAT_DOCK_Z;
  private sailElapsed = 0;
  private sailDuration = 2.0;
  private boatBuoyancyOffset = 0;
  private isSailing = false;
  private sailPlayerOffsetX = 0;
  private sailPlayerOffsetZ = 0;

  // Game state mirror (synced via setGameState)
  private day = 1;
  private minuteOfDay = 360;
  private reputation = 42;
  private weatherOverride: WeatherPhase | null = null;
  private weatherState: WeatherState = getWeatherState(1, 360);
  private smoothWeather: WeatherState = getWeatherState(1, 360);
  private smoothSunProgress = getSunProgress(360);
  private smoothNightGlow = 0;
  private lastWeatherLabel = '';
  private clockAccumSec = 0;
  private poseSaveAccumSec = 0;
  private custSyncAccumSec = 0;
  private orderPreviewAccumSec = 0;
  private ambienceSyncAccumSec = 0;
  private fpsAccumSec = 0;
  private fpsFrames = 0;
  private fpsLastWallMs = 0;
  private fpsMaxFrameMs = 0;
  private lastNearestId: string | null = null;
  private lastNearestMarketOpen: boolean | null = null;
  private lastNearestInside: boolean | null = null;
  // Shopkeeper door pass while the market is closed: the door slides open just long enough to
  // step out (E from inside) or back in (E from outside), then re-seals; the market stays closed
  private staffDoor: { side: 'dock' | 'river'; mode: 'exit' | 'enter' } | null = null;
  private staffDoorTimer = 0;

  // Input state
  private keys = new Set<string>();
  private touchMove = { x: 0, z: 0 };
  private hasPointerSample = false;
  private snapCamera = true;
  private hasSmoothTpPos = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialPose: PlayerPose,
    callbacksRef: { current: EngineCallbacks },
    initialBoatStop: BoatStop = 'dock',
    initialMinuteOfDay = 360,
    initialBikePose: BikePose = BIKE_HOME
  ) {
    this.container = container;
    this.callbacksRef = callbacksRef;

    this.px = initialPose.x;
    this.pz = initialPose.z;
    this.yaw = normalizeAngle(initialPose.yaw);
    this.targetYaw = this.yaw;
    this.pitch = initialPose.pitch;
    this.targetPitch = this.pitch;
    this.playerFacingYaw = normalizeAngle(this.yaw + Math.PI);
    this.viewMode = initialPose.viewMode;
    this.viewBlend = this.viewMode === 'third' ? 1 : 0;
    this.boatStop = initialBoatStop;
    this.boatZ = initialBoatStop === 'village' ? BOAT_VILLAGE_Z : BOAT_DOCK_Z;
    this.boatTargetZ = this.boatZ;
    this.sailStartZ = this.boatZ;
    this.minuteOfDay = initialMinuteOfDay;
    this.smoothSunProgress = getSunProgress(initialMinuteOfDay);
    this.bikeX = initialBikePose.x;
    this.bikeZ = initialBikePose.z;
    this.bikeHeading = normalizeAngle(initialBikePose.yaw);

    // Detect software WebGL (SwiftShader/llvmpipe) to pace loop safely without changing scene content
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // Opaque WebGL canvas (MDN optimization!) with NO real-time shadow maps (planar shadows instead!)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.basePixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.shadowMap.enabled = false;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c8dce6');
    this.fog = new THREE.Fog('#c8dce6', 26, 96);
    this.scene.fog = this.fog;

    // Procedural studio environment map so metal/freezer/chrome read brightly
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.15, 200);

    // Warm directional key sun + cool sky/ground HemisphereLight
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
    this.sunLight.position.set(16, 22, 12);
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0xcde6f5, 0x7b6343, 0.85);
    this.scene.add(this.hemiLight);

    // Shared procedural textures & materials
    this.materials = createMaterialPalette(this.renderer.capabilities.getMaxAnisotropy());

    // Modular 3D world (merged static parts + separate moving parts + dual-stop SpatialGrids)
    this.world = buildRiverWorld(this.materials);
    this.world.shopBoatGroup.position.z = this.boatZ;
    this.world.setBoatVisualStop(this.boatStop);
    this.scene.add(this.world.root);

    // Planar reflection river (widened channel z = 0.8..20.4)
    this.water = createPlanarWater(-0.35, 198, 19.6, 10.6, this.isSoftwareGl);
    this.scene.add(this.water.mesh);

    // Optional URL weather preview param (?weather=sunny|breezy|shower|sunbreak)
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('weather');
      if (isWeatherPhase(param)) {
        this.weatherOverride = param;
      }
    }
    // Dynamic tropical weather FX (drifting clouds, volumetric sun rays, rain streaks, river ripples)
    this.weatherFx = createWeatherFx(-0.35);
    this.scene.add(this.weatherFx.group);

    // Animated boat wake & bow ripples + ambient tropical river wildlife
    this.boatWake = createBoatWake(-0.35);
    this.boatWake.mesh.position.z = this.boatZ;
    this.scene.add(this.boatWake.mesh);
    this.riverWildlife = createRiverWildlife(-0.35);
    this.scene.add(this.riverWildlife.group);

    // Hireable shop helper deckhand (visible inside the barge once hired)
    this.helperRig = createRiggedCharacter({
      skinColor: '#c99466',
      shirtColor: '#2d6a6b',
      pantsColor: '#3a4a54',
      hatColor: '#e2c275',
      hasCapingHat: false,
      isVendor: true,
    });
    this.helperRig.root.visible = false;
    this.helperRig.root.position.set(-2.0, 0.56, this.boatZ + 0.25);
    this.scene.add(this.helperRig.root);

    // Single-draw-call InstancedMesh batch for ALL dynamic character & customer-boat planar shadows
    this.shadowBatch = createPlanarShadowBatch(32);
    this.scene.add(this.shadowBatch.mesh);

    // Rigged player character (hidden in first-person, visible in third-person & title tour)
    this.playerRig = createRiggedCharacter({
      skinColor: '#d29c6e',
      shirtColor: '#f2ead9',
      pantsColor: '#2e4a52',
      hatColor: '#d8b46d',
      hasCapingHat: true,
      isVendor: true,
    });
    this.playerShadow = this.shadowBatch.acquire('player_planar_shadow');
    this.scene.add(this.playerRig.root);

    // Friendly wholesaler attendant standing near the goods lift
    this.villagerRig = createRiggedCharacter({
      skinColor: '#c68d5e',
      shirtColor: '#b85c38',
      pantsColor: '#3a4a54',
      hasCapingHat: false,
    });
    this.villagerRig.root.position.set(WHOLESALER_ATTENDANT.x, 0, WHOLESALER_ATTENDANT.z);
    this.villagerRig.root.rotation.y = WHOLESALER_ATTENDANT.yaw;
    this.villagerShadow = this.shadowBatch.acquire('villager_planar_shadow');
    this.scene.add(this.villagerRig.root);

    // Dynamic rideable motorbike (3 base draw calls + optional cargo crate mesh)
    this.bike = buildRideableMotorbike(this.materials);
    this.bike.group.position.set(this.bikeX, 0.06, this.bikeZ);
    this.bike.group.rotation.y = this.bikeHeading + Math.PI;
    this.scene.add(this.bike.group);

    this.ridingAllowedInteractions = {
      dock: this.world.interactionsByStop.dock.filter(
        (z) => z.action === 'supplier' || z.action === 'warehouse' || z.action === 'pos'
      ),
      village: this.world.interactionsByStop.village.filter(
        (z) => z.action === 'supplier' || z.action === 'warehouse' || z.action === 'pos'
      ),
    };

    // GPS waypoint beacon (hidden until player picks a destination on the route map)
    this.beaconPillarGeo = new THREE.CylinderGeometry(0.28, 0.28, 7.2, 12, 1, true);
    this.beaconPillarMat = new THREE.MeshBasicMaterial({
      color: '#f4d35e',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beaconPillar = new THREE.Mesh(this.beaconPillarGeo, this.beaconPillarMat);
    beaconPillar.position.y = 3.6;
    this.beaconDiamondGeo = new THREE.OctahedronGeometry(0.68, 0);
    this.beaconDiamondMat = new THREE.MeshBasicMaterial({
      color: '#f4d35e',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.beaconDiamond = new THREE.Mesh(this.beaconDiamondGeo, this.beaconDiamondMat);
    this.beaconDiamond.position.y = 7.6;
    this.beaconGroup.add(beaconPillar, this.beaconDiamond);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);

    // Kampung neighbors: near-bank standers + path-walking Halte Desa Seberang community walkers
    this.villagerNpcs = this.world.villagerSpots.map((spot, idx) => {
      const isWalker = spot.pathIndex !== undefined;
      const baseY = isWalker ? VILLAGE_WALK_BOUNDS.y + 0.022 : 0;
      const rig = createRiggedCharacter({
        skinColor: spot.skin,
        shirtColor: spot.shirt,
        pantsColor: spot.pants ?? '#3a4a54',
        hatColor: '#d4b472',
        hasCapingHat: spot.hat,
        scale: spot.scale,
      });
      rig.root.position.set(spot.x, baseY, spot.z);
      rig.root.rotation.y = spot.yaw;
      const shadow = this.shadowBatch.acquire(`npc_shadow_${idx}`);
      this.scene.add(rig.root);
      const pathIndex = spot.pathIndex;
      const startDist =
        pathIndex !== undefined
          ? Math.max(0, Math.min(1, spot.startT ?? 0)) * VILLAGE_MAIN_PATH_LENGTHS[pathIndex].total
          : 0;
      return {
        rig,
        shadow,
        x: spot.x,
        z: spot.z,
        baseY,
        yaw: spot.yaw,
        pathIndex,
        pathDist: startDist,
        dir: 1 as const,
        speed: spot.speed ?? 0,
        lateral: spot.lateral ?? 0,
        activityTier: spot.activityTier ?? 0,
        active: true,
        moving: false,
        lodTier: 1 as LodTier,
        animAccum: 0,
      };
    });

    // Customer paddle-boat & walk-in minimarket manager
    this.customers = new CustomerManager(
      this.scene,
      this.materials,
      this.shadowBatch,
      this.world.blockedBoatBoxes
    );
    this.customers.reseedForStop(
      this.boatStop,
      this.reputation,
      this.minuteOfDay,
      isMarketOpenEffective(this.boatStop, this.day, this.minuteOfDay, this.shopCloseContext),
      this.day
    );

    // Build F4 collider debug overlay (hidden by default)
    this.buildColliderDebugMesh();
    this.colliderDebugGroup.visible = false;
    this.scene.add(this.colliderDebugGroup);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.updateAtmosphere(0.016, true);
    // Paint Frame 0 synchronously so the title screen is never blank sky on mount
    this.step(0.016);
    this.render();
    this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
    this.lastTime = performance.now();
    this.startLoop();
  }

  private buildColliderDebugMesh(): void {
    while (this.colliderDebugGroup.children.length > 0) {
      const child = this.colliderDebugGroup.children[0] as THREE.LineSegments;
      this.colliderDebugGroup.remove(child);
      child.geometry.dispose();
    }
    const lineMatWall = new THREE.LineBasicMaterial({ color: 0xef4444 });
    const lineMatDoor = new THREE.LineBasicMaterial({ color: 0x22c55e });
    const lineMatWater = new THREE.LineBasicMaterial({ color: 0x3b82f6 });

    for (const c of this.world.grids[this.boatStop].all) {
      const mat = c.tag === 'door' ? lineMatDoor : c.tag === 'water' ? lineMatWater : lineMatWall;
      if (c.shape.kind === 'aabb') {
        const w = c.shape.maxX - c.shape.minX;
        const h = (c.shape.maxY ?? 1.5) - (c.shape.minY ?? 0);
        const d = c.shape.maxZ - c.shape.minZ;
        const g = new THREE.BoxGeometry(w, h, d);
        const edges = new THREE.EdgesGeometry(g);
        g.dispose();
        const line = new THREE.LineSegments(edges, mat);
        line.position.set(
          (c.shape.minX + c.shape.maxX) * 0.5,
          ((c.shape.minY ?? 0) + (c.shape.maxY ?? 1.5)) * 0.5,
          (c.shape.minZ + c.shape.maxZ) * 0.5
        );
        line.userData.skipReflection = true;
        this.colliderDebugGroup.add(line);
      } else {
        const g = new THREE.CylinderGeometry(c.shape.radius, c.shape.radius, 1.4, 12);
        const edges = new THREE.EdgesGeometry(g);
        g.dispose();
        const line = new THREE.LineSegments(edges, mat);
        line.position.set(c.shape.cx, 0.7, c.shape.cz);
        line.userData.skipReflection = true;
        this.colliderDebugGroup.add(line);
      }
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private applyRenderScale(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(this.basePixelRatio * (this.renderScale / 100));
    this.renderer.setSize(w, h);
    this.water.setQualityScale(this.renderScale);
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerenter', this.onPointerEnter);
    window.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onPointerEnter = () => {
    this.hasPointerSample = false;
  };

  private onBlur = () => {
    this.keys.clear();
    this.hasPointerSample = false;
  };

  private onVisibilityChange = () => {
    this.keys.clear();
    this.hasPointerSample = false;
    if (document.hidden) {
      this.callbacksRef.current.onPoseSave(this.getPose());
      this.stopLoop();
    } else {
      this.lastTime = performance.now();
      this.startLoop();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const key = e.key.toLowerCase();
    if (e.key === 'F3') {
      e.preventDefault();
      this.callbacksRef.current.onDebugToggle('f3');
      return;
    }
    if (e.key === 'F4') {
      e.preventDefault();
      this.showColliders = !this.showColliders;
      this.colliderDebugGroup.visible = this.showColliders;
      this.callbacksRef.current.onDebugToggle('f4');
      return;
    }
    if (key === 'escape') {
      this.callbacksRef.current.onEscape();
      return;
    }

    if (this.mode !== 'playing' || this.panelOpen) return;
    unlockAudio();

    if (key === 'v' && !e.repeat) {
      this.toggleViewMode();
      return;
    }
    if (key === 'e' && !e.repeat) {
      this.triggerNearestInteraction();
      return;
    }
    if (key === 'f' && !e.repeat) {
      this.toggleBikeMountOrDismount();
      return;
    }
    if (key === 'o' && !e.repeat) {
      this.callbacksRef.current.onToggleShopOpen?.();
      return;
    }
    this.keys.add(key);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onPointerDown = () => {
    if (this.mode !== 'playing' || this.panelOpen) return;
    unlockAudio();
    // Optional pointer lock on canvas click for seamless infinite 360° look (hover look already works even without lock!)
    const dom = this.renderer.domElement;
    if (document.pointerLockElement !== dom && typeof dom.requestPointerLock === 'function') {
      try {
        const res = dom.requestPointerLock() as unknown as Promise<void> | undefined;
        res?.catch?.(() => {});
      } catch {
        // Ignore iframe pointer-lock restriction; direct mouse-move still works smoothly
      }
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.mode !== 'playing' || this.panelOpen) {
      this.hasPointerSample = false;
      return;
    }

    let dx = 0;
    let dy = 0;
    if (document.pointerLockElement === this.renderer.domElement) {
      dx = e.movementX || 0;
      dy = e.movementY || 0;
    } else {
      if (!this.hasPointerSample) {
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.hasPointerSample = true;
        return;
      }
      dx = e.clientX - this.lastPointerX;
      dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      // Guard against huge cursor re-entry jumps
      if (Math.abs(dx) > 220 || Math.abs(dy) > 220) return;
    }

    this.targetYaw = normalizeAngle(this.targetYaw - dx * 0.0046);
    this.targetPitch = Math.max(-0.85, Math.min(0.65, this.targetPitch - dy * 0.004));
  };

  public setTouchMove(x: number, z: number): void {
    this.touchMove.x = x;
    this.touchMove.z = z;
  }

  public toggleViewMode(): void {
    if (this.isRidingBike) return;
    this.viewMode = this.viewMode === 'first' ? 'third' : 'first';
    this.callbacksRef.current.onViewModeChange(this.viewMode);
    this.callbacksRef.current.onPoseSave(this.getPose(), this.getBikePose());
  }

  public setMode(mode: 'title' | 'playing' | 'paused'): void {
    if (this.mode !== mode && mode === 'playing') {
      this.snapCamera = true;
    }
    this.mode = mode;
    if (mode !== 'playing') {
      this.keys.clear();
      this.hasPointerSample = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.pushAmbienceUpdate();
  }

  public setPanelState(open: boolean, clockPaused: boolean): void {
    this.panelOpen = open;
    this.clockPaused = clockPaused;
    this.hasPointerSample = false;
    if (open) {
      this.keys.clear();
      this.callbacksRef.current.onOrderPreviewsChange?.([]);
      this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.pushAmbienceUpdate();
  }

  private pushAmbienceUpdate(): void {
    updateAmbience({
      playerZ: this.pz,
      minuteOfDay: this.minuteOfDay,
      mode: this.mode === 'title' ? 'title' : 'playing',
      paused: this.mode === 'paused' || this.clockPaused,
      rainIntensity: this.weatherState.rainIntensity,
    });
  }

  public syncState(data: {
    day: number;
    minuteOfDay: number;
    reputation: number;
    graphicsQuality: GraphicsQuality;
    renderScale?: RenderScale;
    boatStop?: BoatStop;
    engineTier?: number;
    helperHired?: boolean;
    helperDuty?: HelperDuty;
    shopCloseContext?: string;
    batches?: StockBatch[];
    pricing?: Record<string, ProductPricing>;
  }): void {
    this.day = data.day;
    if (data.shopCloseContext !== undefined) {
      this.shopCloseContext = data.shopCloseContext;
    }
    if (data.helperHired !== undefined) {
      this.helperHired = data.helperHired;
    }
    if (data.helperDuty !== undefined) {
      this.helperDuty = data.helperDuty;
    }
    const minuteDelta = Math.abs(data.minuteOfDay - this.minuteOfDay);
    this.minuteOfDay = data.minuteOfDay;
    this.reputation = data.reputation;
    this.graphicsQuality = data.graphicsQuality;
    if (data.renderScale !== undefined && data.renderScale !== this.renderScale) {
      this.renderScale = data.renderScale;
      this.applyRenderScale();
    }
    if (data.engineTier !== undefined) {
      this.engineTier = data.engineTier;
      this.sailDuration = getUpgradeLevel('engine', data.engineTier).sailAnimSeconds ?? 2.0;
    }
    if (data.pricing) {
      this.customers.setPricing(data.pricing);
    }
    if (data.batches) {
      const boatQuantities: Record<string, number> = {};
      let bikeUnits = 0;
      for (const b of data.batches) {
        if (b.location === 'boat' && b.quantity > 0) {
          boatQuantities[b.productId] = (boatQuantities[b.productId] ?? 0) + b.quantity;
        } else if (b.location === 'bike' && b.quantity > 0) {
          bikeUnits += b.quantity;
        }
      }
      this.world.syncBoatStock(boatQuantities);
      this.bike.setCargoUnits(bikeUnits);
    }
    if (data.boatStop && data.boatStop !== this.boatStop && !this.isSailing) {
      this.setBoatStopImmediate(data.boatStop);
    }
    this.updateAtmosphere(0.016, minuteDelta > 30);
    this.pushAmbienceUpdate();
  }

  public setBoatStopImmediate(stop: BoatStop): void {
    this.boatStop = stop;
    this.boatZ = stop === 'village' ? BOAT_VILLAGE_Z : BOAT_DOCK_Z;
    this.boatTargetZ = this.boatZ;
    this.sailStartZ = this.boatZ;
    this.isSailing = false;
    this.world.shopBoatGroup.position.z = this.boatZ;
    this.world.shopBoatGroup.rotation.set(0, 0, 0);
    this.world.setBoatVisualStop(stop);
    this.buildColliderDebugMesh();
    this.lastNearestId = null;
    this.staffDoor = null;
    this.customers.reseedForStop(
      stop,
      this.reputation,
      this.minuteOfDay,
      isMarketOpenEffective(stop, this.day, this.minuteOfDay, this.shopCloseContext),
      this.day
    );
    this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
  }

  public sailToStop(stop: BoatStop): void {
    if (this.boatStop === stop && !this.isSailing) return;
    if (this.isRidingBike) this.dismountBike(false);
    // Safely bring the shopkeeper aboard inside the wheelhouse area for the crossing
    const onBoat =
      Math.abs(this.px) <= 5.8 &&
      this.pz >= this.boatZ - 3.6 &&
      this.pz <= this.boatZ + 3.6;
    if (!onBoat) {
      this.px = -3.6;
      this.pz = this.boatZ - 1.4;
      this.snapCamera = true;
    }
    this.sailPlayerOffsetX = Math.max(-4.8, Math.min(4.8, this.px));
    this.sailPlayerOffsetZ = Math.max(-2.6, Math.min(2.4, this.pz - this.boatZ));

    this.vx = 0;
    this.vz = 0;
    this.smoothMoveSpeed = 0;
    this.smoothBobWeight = 0;
    this.boatStop = stop;
    this.sailStartZ = this.boatZ;
    this.sailElapsed = 0;
    this.boatTargetZ = stop === 'village' ? BOAT_VILLAGE_Z : BOAT_DOCK_Z;
    this.isSailing = true;
    this.travelSpinTimer = 2.4;
    this.lastNearestId = null;
    this.staffDoor = null;
    this.callbacksRef.current.onInteractionChange(null);
    this.customers.clearAll();
    this.callbacksRef.current.onCustomersChange([]);
    playBoatHornAndEngine(this.sailDuration);
  }

  public resolveCustomer(customerId: string, happy: boolean): void {
    this.customers.triggerServed(customerId, happy);
    this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
  }

  private isPlayerInsideBoat(): boolean {
    return (
      Math.abs(this.px) < 6.0 && this.pz > this.boatZ - 2.9 && this.pz < this.boatZ + 2.6
    );
  }

  public getBikePose(): BikePose {
    return {
      x: Number(this.bikeX.toFixed(2)),
      z: Number(this.bikeZ.toFixed(2)),
      yaw: Number(this.bikeHeading.toFixed(3)),
    };
  }

  public getRideStatus(): RideStatus {
    return {
      riding: this.isRidingBike,
      bikeX: Number(this.bikeX.toFixed(2)),
      bikeZ: Number(this.bikeZ.toFixed(2)),
      speedKmh: Math.round(Math.abs(this.bikeSpeed) * 3.6),
      waypointSupplier: this.waypointSupplier,
    };
  }

  private emitRideStatus(): void {
    this.callbacksRef.current.onRideStatusChange?.(this.getRideStatus());
  }

  public setBikePose(pose: BikePose): void {
    if (this.isRidingBike) this.dismountBike(false);
    this.bikeX = pose.x;
    this.bikeZ = pose.z;
    this.bikeHeading = normalizeAngle(pose.yaw);
    this.bikeSpeed = 0;
    this.bikeLean = 0;
    this.bikeSteerVisual = 0;
    this.bike.group.position.set(this.bikeX, 0.06, this.bikeZ);
    this.bike.group.rotation.y = this.bikeHeading + Math.PI;
    this.bike.leanGroup.rotation.z = 0;
    this.bike.frontWheel.rotation.y = 0;
    this.snapCamera = true;
    this.lastNearestId = null;
    this.emitRideStatus();
  }

  public mountBike(): boolean {
    if (this.isRidingBike || this.isSailing || this.mode !== 'playing') return false;
    if (Math.hypot(this.px - this.bikeX, this.pz - this.bikeZ) > 3.4) return false;
    this.savedViewModeBeforeRide = this.viewMode;
    if (this.viewMode !== 'third') {
      this.viewMode = 'third';
      this.callbacksRef.current.onViewModeChange('third');
    }
    this.isRidingBike = true;
    this.bikeSpeed = 0;
    this.vx = 0;
    this.vz = 0;
    this.px = this.bikeX;
    this.pz = this.bikeZ;
    this.yaw = this.bikeHeading;
    this.targetYaw = this.bikeHeading;
    this.pitch = -0.06;
    this.targetPitch = -0.06;
    this.playerFacingYaw = this.bikeHeading + Math.PI;
    this.snapCamera = true;
    this.poseSaveAccumSec = 0;
    this.rideSyncAccumSec = 0;
    this.lastNearestId = null;
    this.callbacksRef.current.onInteractionChange(null);
    this.emitRideStatus();
    this.callbacksRef.current.onPoseSave(this.getPose(), this.getBikePose());
    return true;
  }

  public dismountBike(persist = true): void {
    if (!this.isRidingBike) return;
    const leftX = -Math.cos(this.bikeHeading);
    const leftZ = Math.sin(this.bikeHeading);
    const activeGrid = this.world.grids[this.boatStop];
    const avoidBike = [{ cx: this.bikeX, cz: this.bikeZ, radius: 0.64 }];
    const rearX = Math.sin(this.bikeHeading);
    const rearZ = Math.cos(this.bikeHeading);
    const candidates: Array<[number, number]> = [
      [leftX * 1.3, leftZ * 1.3],
      [-leftX * 1.3, -leftZ * 1.3],
      [leftX * 1.0 + rearX * 1.3, leftZ * 1.0 + rearZ * 1.3],
      [rearX * 1.6, rearZ * 1.6],
    ];
    let destX = this.bikeX + leftX * 1.3;
    let destZ = this.bikeZ + leftZ * 1.3;
    for (const [ox, oz] of candidates) {
      const res = moveWithCollisions(
        this.bikeX,
        this.bikeZ,
        ox,
        oz,
        0.38,
        activeGrid,
        this.openDoors,
        avoidBike
      );
      if (Math.hypot(res.x - this.bikeX, res.z - this.bikeZ) >= 0.95) {
        destX = res.x;
        destZ = res.z;
        break;
      }
    }
    this.px = Math.max(WORLD_LIMITS.minX + 0.5, Math.min(WORLD_LIMITS.maxX - 0.5, destX));
    this.pz = Math.max(WORLD_LIMITS.minZ + 0.5, Math.min(WORLD_LIMITS.maxZ - 0.3, destZ));
    this.py = this.getFloorHeight(this.px, this.pz).y;
    this.isRidingBike = false;
    this.bikeSpeed = 0;
    this.bikeSteerVisual = 0;
    this.bikeLean = 0;
    this.bike.leanGroup.rotation.z = 0;
    this.bike.frontWheel.rotation.y = 0;
    this.vx = 0;
    this.vz = 0;
    this.smoothMoveSpeed = 0;
    this.smoothBobWeight = 0;
    this.viewMode = this.savedViewModeBeforeRide;
    this.callbacksRef.current.onViewModeChange(this.viewMode);
    this.yaw = this.bikeHeading;
    this.targetYaw = this.bikeHeading;
    this.playerFacingYaw = this.bikeHeading + Math.PI;
    this.snapCamera = true;
    this.lastNearestId = null;
    this.callbacksRef.current.onInteractionChange(null);
    this.emitRideStatus();
    if (persist) this.callbacksRef.current.onPoseSave(this.getPose(), this.getBikePose());
  }

  public toggleBikeMountOrDismount(): void {
    if (this.isRidingBike) {
      this.dismountBike(true);
    } else {
      this.mountBike();
    }
  }

  public setWaypoint(id: SupplierId | null): void {
    this.waypointSupplier = id;
    if (!id) {
      this.beaconGroup.visible = false;
    } else {
      const site = SUPPLIER_WORLD[id];
      this.beaconGroup.position.set(site.counter.x, 0.05, site.counter.z);
      this.beaconPillarMat.color.set(site.accentColor);
      this.beaconDiamondMat.color.set(site.accentColor);
      this.beaconGroup.visible = true;
    }
    this.emitRideStatus();
  }

  private findCurrentNearestInteraction(): InteractionZone | null {
    if (this.isRidingBike) {
      return findNearestInteraction(this.px, this.pz, this.ridingAllowedInteractions[this.boatStop]);
    }
    const staticZone = findNearestInteraction(
      this.px,
      this.pz,
      this.world.interactionsByStop[this.boatStop]
    );
    const bikeDist = Math.hypot(this.px - this.bikeX, this.pz - this.bikeZ);
    if (bikeDist <= this.bikeZone.radius) {
      const staticDist = staticZone
        ? Math.hypot(this.px - staticZone.cx, this.pz - staticZone.cz)
        : Infinity;
      if (bikeDist < staticDist) return { ...this.bikeZone, cx: this.bikeX, cz: this.bikeZ };
    }
    return staticZone;
  }

  public triggerNearestInteraction(): void {
    if (this.isSailing) return;
    const zone = this.findCurrentNearestInteraction();
    if (!zone) return;
    if (zone.action === 'bike') {
      this.mountBike();
      return;
    }
    if (this.isRidingBike) {
      if (zone.action === 'supplier' || zone.action === 'warehouse' || zone.action === 'pos') {
        this.playClickAndOpenZone(zone);
      }
      return;
    }
    if (zone.action === 'door' && zone.doorId) {
      if (
        zone.doorId === 'boat_doors' &&
        !isMarketOpenEffective(this.boatStop, this.day, this.minuteOfDay, this.shopCloseContext)
      ) {
        // Staff pass: slide the door open just long enough for the shopkeeper to step out or
        // back in; the market stays closed and sealed to shoppers (reopen via O or HUD button)
        this.staffDoor = {
          side: zone.id === 'zone_boat_door_dock' ? 'dock' : 'river',
          mode: this.isPlayerInsideBoat() ? 'exit' : 'enter',
        };
        this.staffDoorTimer = 0;
        playWoodClick();
        return;
      }
      if (this.openDoors.has(zone.doorId)) {
        if (zone.doorId === 'boat_doors') {
          const dockDoorZ = this.boatZ - 3.0;
          const riverDoorZ = this.boatZ + 2.7;
          if (Math.abs(this.px) < 1.95 && Math.abs(this.pz - dockDoorZ) < 0.65) {
            this.pz = this.pz < dockDoorZ ? dockDoorZ - 0.65 : dockDoorZ + 0.65;
          } else if (Math.abs(this.px) < 1.95 && Math.abs(this.pz - riverDoorZ) < 0.65) {
            this.pz = this.pz < riverDoorZ ? riverDoorZ - 0.65 : riverDoorZ + 0.65;
          }
        }
        this.openDoors.delete(zone.doorId);
      } else {
        this.openDoors.add(zone.doorId);
      }
      playWoodClick();
      return;
    }
    if (zone.action === 'lift') {
      this.liftOpen = !this.liftOpen;
      playWoodClick();
      return;
    }
    this.playClickAndOpenZone(zone);
  }

  private playClickAndOpenZone(zone: InteractionZone): void {
    playWoodClick();
    this.callbacksRef.current.onAction(zone);
  }

  public setPose(pose: PlayerPose): void {
    if (this.isRidingBike) this.dismountBike(false);
    this.px = pose.x;
    this.pz = pose.z;
    this.yaw = normalizeAngle(pose.yaw);
    this.targetYaw = this.yaw;
    this.pitch = pose.pitch;
    this.targetPitch = this.pitch;
    this.playerFacingYaw = normalizeAngle(this.yaw + Math.PI);
    this.viewMode = pose.viewMode;
    this.viewBlend = this.viewMode === 'third' ? 1 : 0;
    this.vx = 0;
    this.vz = 0;
    this.smoothMoveSpeed = 0;
    this.smoothBobWeight = 0;
    this.snapCamera = true;
    this.callbacksRef.current.onViewModeChange(this.viewMode);
  }

  private inferArea(): PlaceId {
    if (this.pz >= this.boatZ - 4.0 && this.pz <= this.boatZ + 4.0 && Math.abs(this.px) <= 6.85) {
      return 'boat';
    }
    if (this.pz >= 19.2) return 'village';
    if (this.pz >= -2.1 && this.pz <= 2.4 && Math.abs(this.px) <= 8.4) return 'dock';
    if (this.px < -5.0 && this.pz > -9.2 && this.pz < -3.2) return 'house';
    if (this.px > 4.0 && this.px < 11.2 && this.pz > -9.2 && this.pz < -3.2) return 'warehouse';
    const supplier = findSupplierAtPosition(this.px, this.pz);
    if (supplier) return supplier;
    return 'road';
  }

  public getPose(): PlayerPose {
    return {
      x: Number(this.px.toFixed(2)),
      y: Number(this.py.toFixed(2)),
      z: Number(this.pz.toFixed(2)),
      yaw: Number(this.yaw.toFixed(3)),
      pitch: Number(this.pitch.toFixed(3)),
      viewMode: this.viewMode,
      area: this.inferArea(),
    };
  }

  private getFloorHeight(x: number, z: number): { y: number; bounds: ShadowSurfaceBounds } {
    if (z >= this.boatZ - 4.05 && z <= this.boatZ + 4.05 && Math.abs(x) <= 6.85) {
      return {
        y: 0.15 + this.boatBuoyancyOffset,
        bounds: {
          minX: -6.7,
          maxX: 6.7,
          minZ: this.boatZ - 3.9,
          maxZ: this.boatZ + 3.9,
          y: 0.16 + this.boatBuoyancyOffset,
        },
      };
    }
    if (z >= 19.3) {
      return { y: VILLAGE_WALK_BOUNDS.y + 0.02, bounds: { minX: -29.5, maxX: 29.5, minZ: 19.5, maxZ: 46.5, y: VILLAGE_WALK_BOUNDS.y + 0.025 } };
    }
    if (z >= -2.0 && Math.abs(x) <= 8.4) {
      return { y: 0.14, bounds: { minX: -8.3, maxX: 8.3, minZ: -2.0, maxZ: 2.0, y: 0.15 } };
    }
    if (x > -11.7 && x < -5.3 && z > -8.7 && z < -3.7) {
      return { y: 0.84, bounds: { minX: -11.5, maxX: -5.5, minZ: -8.5, maxZ: -3.9, y: 0.84 } };
    }
    if (x > 4.0 && x < 11.0 && z > -9.0 && z < -3.4) {
      return { y: 0.2, bounds: { minX: 4.1, maxX: 10.9, minZ: -8.9, maxZ: -3.5, y: 0.2 } };
    }
    return { y: 0.06, bounds: { minX: -94, maxX: 94, minZ: -113, maxZ: 1.0, y: 0.064 } };
  }

  private computeNightFactor(minuteOfDay: number, rainIntensity: number): number {
    const m = ((minuteOfDay % 1440) + 1440) % 1440;
    let night = 0;
    if (m < 350) night = 1;
    else if (m < 420) night = 1 - smoothstep01((m - 350) / 70);
    else if (m >= 1005 && m < 1160) night = smoothstep01((m - 1005) / 155);
    else if (m >= 1160) night = 1;
    return Math.min(1, Math.max(night, rainIntensity * 0.4));
  }

  private computeTwilightFactor(minuteOfDay: number): number {
    const m = ((minuteOfDay % 1440) + 1440) % 1440;
    if (m < 340) return 1;
    if (m < 405) return 1 - smoothstep01((m - 340) / 65);
    if (m >= 1035 && m < 1170) return smoothstep01((m - 1035) / 135);
    if (m >= 1170) return 1;
    return 0;
  }

  private updateAtmosphere(dt: number, instant = false): void {
    const targetP = getSunProgress(this.minuteOfDay); // 0 = dawn, 0.5 = noon, 1 = dusk
    const weather = getWeatherState(this.day, this.minuteOfDay, this.weatherOverride);
    this.weatherState = weather;
    if (weather.label !== this.lastWeatherLabel) {
      this.lastWeatherLabel = weather.label;
      this.callbacksRef.current.onWeatherChange?.(weather);
    }

    const targetNight = this.computeNightFactor(this.minuteOfDay, weather.rainIntensity);

    if (instant || Math.abs(targetP - this.smoothSunProgress) > 0.25) {
      this.smoothSunProgress = targetP;
      this.smoothNightGlow = targetNight;
      this.smoothWeather = { ...weather };
    } else {
      this.smoothSunProgress = dampValue(this.smoothSunProgress, targetP, 2.5, dt);
      this.smoothNightGlow = dampValue(this.smoothNightGlow, targetNight, 2.2, dt);
      this.smoothWeather = {
        phase: weather.phase,
        label: weather.label,
        rainIntensity: dampValue(this.smoothWeather.rainIntensity, weather.rainIntensity, 1.6, dt),
        cloudCover: dampValue(this.smoothWeather.cloudCover, weather.cloudCover, 1.6, dt),
        sunRayStrength: dampValue(this.smoothWeather.sunRayStrength, weather.sunRayStrength, 1.6, dt),
        windStrength: dampValue(this.smoothWeather.windStrength, weather.windStrength, 1.6, dt),
        mistFactor: dampValue(this.smoothWeather.mistFactor, weather.mistFactor, 1.6, dt),
      };
    }

    const p = this.smoothSunProgress;
    const sw = this.smoothWeather;
    const twilightMix = this.computeTwilightFactor(this.minuteOfDay);

    if (p < 0.5) {
      _curSky.lerpColors(_skyMorning, _skyNoon, p * 2);
      _curWater.lerpColors(_waterMorning, _waterNoon, p * 2);
    } else {
      _curSky.lerpColors(_skyNoon, _skyEvening, (p - 0.5) * 2);
      _curWater.lerpColors(_waterNoon, _waterEvening, (p - 0.5) * 2);
    }

    if (twilightMix > 0.01) {
      _curSky.lerp(_skyNight, twilightMix * 0.92);
      _curWater.lerp(_waterNight, twilightMix * 0.88);
    }

    // Soft overcast cooling & tropical mist during passing rain showers
    const overcastMix = sw.cloudCover * 0.4 + sw.rainIntensity * 0.42;
    _curSky.lerp(_skyOvercast, Math.min(0.8, overcastMix * (1 - twilightMix * 0.65)));
    _curWater.lerp(_waterOvercast, Math.min(0.7, sw.rainIntensity * 0.65));

    const fogNear = THREE.MathUtils.lerp(26, 15, sw.mistFactor);
    const fogFar = THREE.MathUtils.lerp(96, 58, sw.mistFactor);
    this.fog.near = fogNear;
    this.fog.far = fogFar;

    this.scene.background = _curSky;
    this.fog.color.copy(_curSky);
    this.water.setSunColors(_curSky, _curWater);
    this.water.setRainIntensity(sw.rainIntensity, fogNear, fogFar);

    const angle = THREE.MathUtils.lerp(0.32, Math.PI - 0.32, p);
    const sx = Math.cos(angle) * 28;
    const sy = Math.max(8, Math.sin(angle) * 26);
    const sz = 11;
    this.sunLight.position.set(sx, sy, sz);
    const warmth = 1 - Math.abs(p - 0.5) * 2;
    const duskArc = Math.min(1, twilightMix * 2);
    _curSun.lerpColors(_sunDay, _sunDusk, duskArc);
    if (twilightMix > 0.5) {
      _curSun.lerp(_sunMoon, (twilightMix - 0.5) * 2);
    }
    this.sunLight.color.copy(_curSun);

    _curHemiSky.lerpColors(_hemiSkyDay, _hemiSkyDusk, duskArc);
    if (twilightMix > 0.45) {
      _curHemiSky.lerp(_hemiSkyNight, (twilightMix - 0.45) / 0.55);
    }
    _curHemiGround.lerpColors(_hemiGroundDay, _hemiGroundNight, twilightMix);
    this.hemiLight.color.copy(_curHemiSky);
    this.hemiLight.groundColor.copy(_curHemiGround);

    const rainDim = THREE.MathUtils.lerp(1.0, 0.44, sw.rainIntensity);
    const cloudDim = THREE.MathUtils.lerp(1.0, 0.78, sw.cloudCover * 0.5);
    const nightSunScale = THREE.MathUtils.lerp(1.0, 0.22, twilightMix);
    this.sunLight.intensity = (1.35 + warmth * 0.65) * rainDim * cloudDim * nightSunScale;
    this.hemiLight.intensity =
      THREE.MathUtils.lerp(0.85, 0.7, sw.rainIntensity) * THREE.MathUtils.lerp(1.0, 0.3, twilightMix);
    // Dim the studio RoomEnvironment probe at dusk/night so warm lanterns & shop interiors actually pop!
    this.scene.environmentIntensity =
      THREE.MathUtils.lerp(0.95, 0.65, sw.rainIntensity) * THREE.MathUtils.lerp(1.0, 0.14, twilightMix);
    this.world.setNightGlow(this.smoothNightGlow, this.elapsed);
    this.world.setWindTime(this.elapsed);
  }

  private startLoop(): void {
    if (this.frameId || this.disposed) return;
    const tick = () => {
      if (this.disposed || document.hidden) {
        this.frameId = 0;
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.step(dt);
      this.render();

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private stopLoop(): void {
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || document.hidden) {
        if (sync) gl.deleteSync(sync);
        this.frameId = 0;
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private step(dt: number): void {
    this.elapsed += dt;
    const scheduleOpen = isShopOpen(this.day, this.minuteOfDay);
    const marketOpen = isMarketOpenEffective(this.boatStop, this.day, this.minuteOfDay, this.shopCloseContext);

    this.ambienceSyncAccumSec += dt;
    if (this.ambienceSyncAccumSec >= 0.25) {
      this.ambienceSyncAccumSec = 0;
      this.pushAmbienceUpdate();
    }

    this.updateAtmosphere(dt, false);

    // Subtle river buoyancy & smoothstep river crossing curve for the floating minimarket barge
    const floatY = -0.35 + Math.sin(this.elapsed * 1.15) * 0.014;
    this.boatBuoyancyOffset = floatY + 0.35;
    const floatRoll = Math.sin(this.elapsed * 0.85) * 0.005;
    let sailPitch = 0;
    let sailRoll = 0;

    if (this.isSailing) {
      this.sailElapsed += dt;
      const u = Math.min(1, this.sailElapsed / this.sailDuration);
      const eased = smoothstep01(u);
      this.boatZ = THREE.MathUtils.lerp(this.sailStartZ, this.boatTargetZ, eased);
      const dir = this.boatTargetZ > this.sailStartZ ? -1 : 1;
      sailPitch = Math.sin(u * Math.PI) * 0.022 * dir;
      sailRoll = Math.sin(u * Math.PI * 2) * 0.012;
      this.px = this.sailPlayerOffsetX;
      this.pz = this.boatZ + this.sailPlayerOffsetZ;

      if (u >= 1) {
        this.boatZ = this.boatTargetZ;
        this.isSailing = false;
        this.world.setBoatVisualStop(this.boatStop);
        this.buildColliderDebugMesh();
        playShopBell();
        this.customers.reseedForStop(
          this.boatStop,
          this.reputation,
          this.minuteOfDay,
          marketOpen,
          this.day
        );
        this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
      }
    }
    this.world.shopBoatGroup.position.set(0, floatY, this.boatZ);
    this.world.shopBoatGroup.rotation.set(sailPitch, 0, floatRoll + sailRoll);
    // Update animated boat wake & bow ripples
    const wakeSpeed = this.isSailing
      ? Math.sin(Math.min(1, this.sailElapsed / Math.max(0.1, this.sailDuration)) * Math.PI)
      : 0;
    const wakeDir = this.boatTargetZ >= this.sailStartZ ? 1 : -1;
    this.boatWake.mesh.position.z = this.boatZ;
    this.boatWake.update(this.elapsed, wakeSpeed, wakeDir);
    // Keep hired helper aboard & gently animated inside the shop barge
    this.helperRig.root.visible = this.helperHired;
    if (this.helperHired) {
      const targetX = this.helperDuty === 'serve' ? 3.45 : -2.05;
      const targetZ = this.helperDuty === 'serve' ? -2.0 : 0.25 + Math.sin(this.elapsed * 0.55) * 0.6;
      this.helperRig.root.position.set(targetX, floatY + 0.89, this.boatZ + targetZ);
      this.helperRig.root.rotation.y = this.helperDuty === 'serve' ? 0 : Math.sin(this.elapsed * 0.6) * 0.8;
      this.helperRig.updateAnimation(
        dt,
        this.helperDuty === 'restock' ? 'walk' : 'idle',
        this.helperDuty === 'restock' ? 0.6 : 0
      );
    }

    // Minimarket doors & window shutters follow effective market open (schedule or manual override).
    // While closed, doors stay shut except for two local cases: the shopkeeper stepping through
    // after pressing E (staff exit / re-entry), and inside shoppers leaving after paying/timing out.
    this.world.setMarketShuttersOpen(marketOpen, dt);
    const dockDoorZ = this.boatZ - 3.0;
    const riverDoorZ = this.boatZ + 2.7;
    if (marketOpen) {
      this.staffDoor = null;
      if (this.lastSessionOpen !== true) {
        this.openDoors.add('boat_doors');
        this.lastSessionOpen = true;
      }
    } else {
      this.lastSessionOpen = false;
      if (this.staffDoor) {
        this.staffDoorTimer += dt;
        const side = this.staffDoor.side;
        const doorZ = side === 'dock' ? dockDoorZ : riverDoorZ;
        const exiting = this.staffDoor.mode === 'exit';
        const passedThrough = exiting
          ? side === 'dock'
            ? this.pz < doorZ - 0.85
            : this.pz > doorZ + 0.6
          : side === 'dock'
          ? this.pz > doorZ + 0.85
          : this.pz < doorZ - 0.85;
        const walkedBack = exiting
          ? side === 'dock'
            ? this.pz > doorZ + 2.4
            : this.pz < doorZ - 2.4
          : side === 'dock'
          ? this.pz < doorZ - 2.4
          : this.pz > doorZ + 2.4;
        if (passedThrough || walkedBack || this.staffDoorTimer > 6) {
          this.staffDoor = null;
        }
      }
      let exitingAtDoor = false;
      for (const c of this.customers.customers) {
        if (c.state !== 'walking_out' || c.turnedAway) continue;
        if (
          Math.abs(c.x) < 1.7 &&
          (Math.abs(c.z - riverDoorZ) < 1.35 || Math.abs(c.z - dockDoorZ) < 1.35)
        ) {
          exitingAtDoor = true;
          break;
        }
      }
      if (this.staffDoor !== null || exitingAtDoor) {
        this.openDoors.add('boat_doors');
      } else {
        this.openDoors.delete('boat_doors');
        if (Math.abs(this.px) < 2.15) {
          if (Math.abs(this.pz - dockDoorZ) < 0.65) {
            this.pz = this.pz < dockDoorZ ? dockDoorZ - 0.65 : dockDoorZ + 0.65;
          } else if (Math.abs(this.pz - riverDoorZ) < 0.65) {
            this.pz = this.pz < riverDoorZ ? riverDoorZ - 0.65 : riverDoorZ + 0.65;
          }
        }
      }
    }

    // Advance game clock: 1 real second = 1 game minute (riding speeds up clock with speed)
    if (this.mode === 'playing' && !this.clockPaused) {
      const clockRate = this.isRidingBike
        ? computeRideClockMinutesPerSecond(Math.abs(this.bikeSpeed), getBikeTopSpeedMs(this.engineTier))
        : 1;
      this.clockAccumSec += dt * clockRate;
      if (this.clockAccumSec >= 1.0) {
        const mins = Math.floor(this.clockAccumSec);
        this.clockAccumSec -= mins;
        this.callbacksRef.current.onClockTick(mins);
      }
    }

    // Smooth pointer look damping
    if (this.mode === 'playing' && !this.panelOpen) {
      this.yaw = dampAngle(this.yaw, this.targetYaw, 26, dt);
      this.pitch = dampValue(this.pitch, this.targetPitch, 26, dt);
    }

    // Kampung community villagers: advance walkers along main lanes, apply visit-time crowd tiers
    const crowdLevel = getVillagerActivityLevel(this.minuteOfDay, this.day);
    const walkDt = Math.min(dt, 0.1);
    let communityIdx = 0;
    for (const npc of this.villagerNpcs) {
      if (npc.pathIndex === undefined) {
        npc.active = true;
        npc.moving = false;
        continue;
      }
      npc.active = isCommunityVillagerActive(npc.activityTier, crowdLevel, communityIdx++);
      if (!npc.active) {
        npc.moving = false;
        continue;
      }
      const path = MAIN_VILLAGE_PATHS[npc.pathIndex];
      const lengths = VILLAGE_MAIN_PATH_LENGTHS[npc.pathIndex];
      let nextD = npc.pathDist + npc.dir * npc.speed * walkDt;
      if (nextD >= lengths.total) {
        nextD = lengths.total - (nextD - lengths.total);
        npc.dir = -1;
      } else if (nextD <= 0) {
        nextD = -nextD;
        npc.dir = 1;
      }
      npc.pathDist = Math.max(0, Math.min(lengths.total, nextD));
      const sample = samplePolylineAtDistance(path.points, lengths, npc.pathDist);
      const dirSign = npc.dir;
      const nx = -sample.tz * dirSign;
      const nz = sample.tx * dirSign;
      npc.x = sample.x + nx * npc.lateral;
      npc.z = sample.z + nz * npc.lateral;
      npc.yaw = Math.atan2(sample.tx * dirSign, sample.tz * dirSign);
      npc.moving = true;
      npc.rig.root.position.set(npc.x, npc.baseY, npc.z);
      npc.rig.root.rotation.y = npc.yaw;
    }

    // Velocity-damped player & motorbike movement (suppressed briefly while crossing the river)
    const activeGrid = this.world.grids[this.boatStop];
    let targetVx = 0;
    let targetVz = 0;
    let hasMoveInput = false;

    if (this.mode === 'playing' && !this.panelOpen && !this.isSailing) {
      if (this.isRidingBike) {
        let throttle = this.touchMove.z;
        if (this.keys.has('w') || this.keys.has('arrowup')) throttle += 1;
        if (this.keys.has('s') || this.keys.has('arrowdown')) throttle -= 1;
        throttle = Math.max(-1, Math.min(1, throttle));

        let steerInput = -this.touchMove.x;
        if (this.keys.has('a') || this.keys.has('arrowleft')) steerInput += 1;
        if (this.keys.has('d') || this.keys.has('arrowright')) steerInput -= 1;
        steerInput = Math.max(-1, Math.min(1, steerInput));

        const topSpeed = getBikeTopSpeedMs(this.engineTier) * (this.keys.has('shift') ? 1.22 : 1);
        if (throttle > 0.01) {
          this.bikeSpeed = dampValue(this.bikeSpeed, topSpeed * throttle, 2.4, dt);
        } else if (throttle < -0.01) {
          if (this.bikeSpeed > 0.4) this.bikeSpeed = dampValue(this.bikeSpeed, 0, 6.0, dt);
          else this.bikeSpeed = dampValue(this.bikeSpeed, -4.8, 3.0, dt);
        } else {
          this.bikeSpeed = dampValue(this.bikeSpeed, 0, 1.9, dt);
        }
        if (throttle === 0 && Math.abs(this.bikeSpeed) < 0.015) this.bikeSpeed = 0;

        const speedFactor = Math.min(1, Math.abs(this.bikeSpeed) / 1.1 + (Math.abs(throttle) > 0.05 ? 0.2 : 0));
        const turnRate = (1.95 / (1 + Math.abs(this.bikeSpeed) * 0.045)) * speedFactor;
        this.bikeHeading = normalizeAngle(
          this.bikeHeading + steerInput * turnRate * (this.bikeSpeed < -0.1 ? -1 : 1) * dt
        );

        const fwdX = -Math.sin(this.bikeHeading);
        const fwdZ = -Math.cos(this.bikeHeading);
        const bikeCircles = [
          { cx: WHOLESALER_ATTENDANT.x, cz: WHOLESALER_ATTENDANT.z, radius: 0.42 },
          ...this.villagerNpcs
            .filter((npc) => npc.active && distanceSq2(this.bikeX, this.bikeZ, npc.x, npc.z) < 144)
            .map((npc) => ({ cx: npc.x, cz: npc.z, radius: 0.4 })),
          ...this.customers.getSolidCircles(),
        ];
        const stepX = fwdX * this.bikeSpeed * dt;
        const stepZ = fwdZ * this.bikeSpeed * dt;
        const resolved = moveWithCollisions(
          this.bikeX,
          this.bikeZ,
          stepX,
          stepZ,
          0.72,
          activeGrid,
          this.openDoors,
          bikeCircles
        );
        const actualDx = resolved.x - this.bikeX;
        const actualDz = resolved.z - this.bikeZ;
        this.bikeX = Math.max(WORLD_LIMITS.minX + 0.8, Math.min(WORLD_LIMITS.maxX - 0.8, resolved.x));
        this.bikeZ = Math.max(WORLD_LIMITS.minZ + 0.8, Math.min(WORLD_LIMITS.maxZ - 0.5, resolved.z));
        this.px = this.bikeX;
        this.pz = this.bikeZ;
        this.vx = dt > 0 ? actualDx / dt : 0;
        this.vz = dt > 0 ? actualDz / dt : 0;
        if (resolved.collided) this.bikeSpeed *= 0.72;

        this.bikeSteerVisual = dampValue(this.bikeSteerVisual, steerInput, 10, dt);
        this.bike.frontWheel.rotation.x += (this.bikeSpeed * dt) / 0.32;
        this.bike.rearWheel.rotation.x += (this.bikeSpeed * dt) / 0.32;
        if (Math.abs(this.bikeSpeed) > 0.8) {
          this.targetYaw = dampAngle(this.targetYaw, this.bikeHeading, 3.4, dt);
        }

        this.poseSaveAccumSec += dt;
        if (this.poseSaveAccumSec >= 4.0) {
          this.poseSaveAccumSec = 0;
          this.callbacksRef.current.onPoseSave(this.getPose(), this.getBikePose());
        }
        this.rideSyncAccumSec += dt;
        if (this.rideSyncAccumSec >= 0.12) {
          this.rideSyncAccumSec = 0;
          this.emitRideStatus();
        }
      } else {
        let forward = this.touchMove.z;
        let strafe = this.touchMove.x;
        if (this.keys.has('w') || this.keys.has('arrowup')) forward += 1;
        if (this.keys.has('s') || this.keys.has('arrowdown')) forward -= 1;
        if (this.keys.has('a') || this.keys.has('arrowleft')) strafe -= 1;
        if (this.keys.has('d') || this.keys.has('arrowright')) strafe += 1;

        const mag = Math.hypot(forward, strafe);
        if (mag > 0.01) {
          hasMoveInput = true;
          forward /= Math.max(1, mag);
          strafe /= Math.max(1, mag);
          const sprinting = this.keys.has('shift');
          const speed = (sprinting ? 6.4 : 3.9) * Math.min(1, mag);
          const fwdX = -Math.sin(this.yaw);
          const fwdZ = -Math.cos(this.yaw);
          const rgtX = Math.cos(this.yaw);
          const rgtZ = -Math.sin(this.yaw);
          targetVx = (fwdX * forward + rgtX * strafe) * speed;
          targetVz = (fwdZ * forward + rgtZ * strafe) * speed;
        }

        const accelLambda = hasMoveInput ? 16 : 13;
        this.vx = dampValue(this.vx, targetVx, accelLambda, dt);
        this.vz = dampValue(this.vz, targetVz, accelLambda, dt);

        const speedNow = Math.hypot(this.vx, this.vz);
        if (speedNow > 0.025) {
          const dynamicCircles = [
            { cx: WHOLESALER_ATTENDANT.x, cz: WHOLESALER_ATTENDANT.z, radius: 0.42 },
            { cx: this.bikeX, cz: this.bikeZ, radius: 0.6 },
            ...this.villagerNpcs
              .filter((npc) => npc.active && distanceSq2(this.px, this.pz, npc.x, npc.z) < 144)
              .map((npc) => ({ cx: npc.x, cz: npc.z, radius: 0.4 })),
            ...this.customers.getSolidCircles(),
          ];
          const resolved = moveWithCollisions(
            this.px,
            this.pz,
            this.vx * dt,
            this.vz * dt,
            0.38,
            activeGrid,
            this.openDoors,
            dynamicCircles
          );
          this.px = resolved.x;
          this.pz = resolved.z;

          this.poseSaveAccumSec += dt;
          if (this.poseSaveAccumSec >= 4.0) {
            this.poseSaveAccumSec = 0;
            this.callbacksRef.current.onPoseSave(this.getPose(), this.getBikePose());
          }
        } else {
          this.vx = 0;
          this.vz = 0;
          const people = this.customers.getSolidCircles();
          for (const p of people) {
            const separation = resolveCircleVsCircle(this.px, this.pz, 0.38, {
              kind: 'circle',
              cx: p.cx,
              cz: p.cz,
              radius: p.radius,
            });
            if (separation.hit) {
              const push = Math.min(1, dt * 10);
              const res = moveWithCollisions(
                this.px,
                this.pz,
                (separation.x - this.px) * push,
                (separation.z - this.pz) * push,
                0.38,
                activeGrid,
                this.openDoors
              );
              this.px = res.x;
              this.pz = res.z;
            }
          }
        }
      }

      const nearest = this.findCurrentNearestInteraction();
      const nextId = nearest ? nearest.id : null;
      const insideBoat = this.isPlayerInsideBoat();
      if (
        nextId !== this.lastNearestId ||
        (nextId !== null &&
          (marketOpen !== this.lastNearestMarketOpen || insideBoat !== this.lastNearestInside))
      ) {
        this.lastNearestId = nextId;
        this.lastNearestMarketOpen = marketOpen;
        this.lastNearestInside = insideBoat;
        if (nearest && nearest.doorId === 'boat_doors' && !marketOpen) {
          this.callbacksRef.current.onInteractionChange({
            ...nearest,
            label: 'Minimarket Closed',
            hint: insideBoat
              ? 'Press E to open door and step out'
              : getMarketScheduleOpen(this.boatStop, this.day, this.minuteOfDay)
              ? 'Press E to open door and step in · O reopens market'
              : 'Press E to open door and step in',
          });
        } else {
          this.callbacksRef.current.onInteractionChange(nearest);
        }
      }
    } else {
      this.vx = dampValue(this.vx, 0, 14, dt);
      this.vz = dampValue(this.vz, 0, 14, dt);
      if (this.isRidingBike) this.bikeSpeed = dampValue(this.bikeSpeed, 0, 8, dt);
    }

    if (!this.isRidingBike) {
      this.bikeSteerVisual = dampValue(this.bikeSteerVisual, 0, 10, dt);
    }
    this.bike.group.position.set(this.bikeX, 0.06, this.bikeZ);
    this.bike.group.rotation.y = this.bikeHeading + Math.PI;
    const bikeSpeedRatio = Math.min(1, Math.abs(this.bikeSpeed) / Math.max(1, getBikeTopSpeedMs(this.engineTier)));
    this.bikeLean = dampValue(this.bikeLean, this.isRidingBike ? -this.bikeSteerVisual * 0.16 * bikeSpeedRatio : 0, 8, dt);
    this.bike.leanGroup.rotation.z = this.bikeLean;
    this.bike.frontWheel.rotation.y = this.bikeSteerVisual * 0.36;

    if (this.beaconGroup.visible) {
      this.beaconDiamond.rotation.y += dt * 2.2;
      this.beaconDiamond.position.y = 7.6 + Math.sin(this.elapsed * 2.6) * 0.45;
    }

    const actualSpeed = Math.hypot(this.vx, this.vz);
    this.smoothMoveSpeed = dampValue(this.smoothMoveSpeed, this.isRidingBike ? 0 : actualSpeed, 12, dt);
    this.smoothBobWeight = dampValue(this.smoothBobWeight, this.smoothMoveSpeed > 0.35 ? 1 : 0, 10, dt);
    const animState: CharacterAnimState =
      this.smoothMoveSpeed > 4.9 ? 'run' : this.smoothMoveSpeed > 0.28 ? 'walk' : 'idle';

    // Smooth floor height for player rig (dock / house deck / boat deck / village pier)
    const floor = this.getFloorHeight(this.px, this.pz);
    this.py = dampValue(this.py, floor.y, 14, dt);

    // Smooth camera (title tour vs continuous first-person <-> third-person blend with wall pull-in)
    const targetViewBlend = this.isRidingBike ? 1 : this.viewMode === 'third' ? 1 : 0;
    if (this.snapCamera) {
      this.viewBlend = targetViewBlend;
    } else {
      this.viewBlend = dampValue(this.viewBlend, targetViewBlend, 9, dt);
    }

    let hidePlayerTooClose = false;
    if (this.mode === 'title') {
      const orbitAngle = Math.sin(this.elapsed * 0.12) * 0.22 + 0.44;
      const dist = 16.5;
      this.camera.position.set(
        Math.sin(orbitAngle) * dist,
        7.4 + Math.sin(this.elapsed * 0.18) * 0.3,
        this.boatStop === 'village'
          ? this.boatZ - 9.5
          : Math.min(18.5, Math.cos(orbitAngle) * dist + 0.5)
      );
      this.camera.lookAt(-1.2, 1.5, this.boatZ);
      this.snapCamera = false;
    } else {
      const fpEyeY = this.py + 1.62 + this.smoothBobWeight * Math.sin(this.elapsed * 9) * 0.034;
      _camFpPos.set(this.px, fpEyeY, this.pz);
      _camEuler.set(this.pitch, this.yaw, 0, 'YXZ');
      _camQuatFp.setFromEuler(_camEuler);

      if (this.viewBlend <= 0.005) {
        this.camera.position.copy(_camFpPos);
        this.camera.quaternion.copy(_camQuatFp);
        hidePlayerTooClose = true;
        this.hasSmoothTpPos = false;
        this.snapCamera = false;
      } else {
        const insideBoat =
          this.pz >= this.boatZ - 3.6 &&
          this.pz <= this.boatZ + 3.4 &&
          Math.abs(this.px) <= 6.2;
        const anchorY = this.py + (this.isRidingBike ? 1.32 : insideBoat ? 1.52 : 1.72);
        const desiredDist = this.isRidingBike ? 6.2 : insideBoat ? 3.1 : 4.5;
        const shoulder = this.isRidingBike ? 0 : 0.35;
        const cosPitch = Math.cos(this.pitch);
        const rgtX = Math.cos(this.yaw);
        const rgtZ = -Math.sin(this.yaw);
        const tx = this.px + Math.sin(this.yaw) * cosPitch * desiredDist + rgtX * shoulder;
        const rawTy =
          anchorY - Math.sin(this.pitch) * desiredDist + (this.isRidingBike ? 1.35 : insideBoat ? 0.38 : 1.05);
        const ty = this.isRidingBike
          ? Math.max(1.4, rawTy)
          : insideBoat
          ? Math.min(2.95, Math.max(0.95, rawTy))
          : Math.max(0.95, rawTy);
        const tz = this.pz + Math.cos(this.yaw) * cosPitch * desiredDist + rgtZ * shoulder;
        const pulled = pullCameraFromWalls(
          this.px,
          anchorY,
          this.pz,
          tx,
          ty,
          tz,
          activeGrid,
          this.openDoors,
          0.35
        );
        _camTpPos.set(pulled.x, pulled.y, pulled.z);
        if (this.snapCamera || !this.hasSmoothTpPos) {
          _camSmoothTpPos.copy(_camTpPos);
          this.hasSmoothTpPos = true;
        } else {
          const curDistSq =
            (_camSmoothTpPos.x - this.px) ** 2 + (_camSmoothTpPos.z - this.pz) ** 2;
          const targetDistSq =
            (_camTpPos.x - this.px) ** 2 + (_camTpPos.z - this.pz) ** 2;
          const lambda = targetDistSq < curDistSq - 0.04 ? 40 : 14;
          const posAlpha = 1 - Math.exp(-lambda * dt);
          _camSmoothTpPos.lerp(_camTpPos, posAlpha);
        }

        _camLookAt.set(
          this.px + rgtX * (this.isRidingBike ? 0 : 0.2),
          anchorY + (this.isRidingBike ? 0.15 : 0),
          this.pz + rgtZ * (this.isRidingBike ? 0 : 0.2)
        );
        _camLookMat.lookAt(_camSmoothTpPos, _camLookAt, _camUp);
        _camQuatTp.setFromRotationMatrix(_camLookMat);

        this.camera.position.lerpVectors(_camFpPos, _camSmoothTpPos, this.viewBlend);
        this.camera.quaternion.copy(_camQuatFp).slerp(_camQuatTp, this.viewBlend);

        const camDist = Math.hypot(this.camera.position.x - this.px, this.camera.position.z - this.pz);
        if (this.viewBlend < 0.24 || camDist < 1.15) {
          hidePlayerTooClose = true;
        }
        this.snapCamera = false;
      }
    }

    // Update player rigged mesh visibility, smooth facing & animation (hide when inside skull / FP)
    if (this.isRidingBike) {
      this.playerFacingYaw = this.bikeHeading + Math.PI;
      this.playerRig.root.visible = true;
      this.playerRig.root.position.set(
        this.bikeX + 0.18 * Math.sin(this.bikeHeading),
        this.py + 0.26,
        this.bikeZ + 0.18 * Math.cos(this.bikeHeading)
      );
      this.playerRig.root.rotation.y = this.playerFacingYaw;
      this.playerRig.updateAnimation(dt, 'ride', Math.abs(this.bikeSpeed));
    } else {
      this.playerFacingYaw = dampAngle(this.playerFacingYaw, this.yaw + Math.PI, 14, dt);
      this.playerRig.root.visible = (this.mode === 'title' || this.viewBlend > 0.2) && !hidePlayerTooClose;
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.playerRig.root.rotation.y = this.playerFacingYaw;
      if (this.playerRig.root.visible) {
        this.playerRig.updateAnimation(dt, animState, this.smoothMoveSpeed);
      }
    }

    // Update drifting clouds, diagonal sun rays, rain streaks & river ripples
    const sunWarmth = 1 - Math.abs(this.smoothSunProgress - 0.5) * 2;
    const weatherAnchorX = this.mode === 'title' ? 0 : this.px;
    const weatherAnchorZ = this.mode === 'title' ? 6.2 : this.pz;
    this.weatherFx.update(
      dt,
      this.elapsed,
      this.smoothWeather,
      this.sunLight.position,
      weatherAnchorX,
      weatherAnchorZ,
      sunWarmth
    );
    this.riverWildlife.update(this.elapsed, this.smoothNightGlow, this.smoothWeather.rainIntensity);
    this.customers.setEnvironmentModifiers(
      this.smoothWeather.rainIntensity,
      this.helperHired && this.helperDuty === 'serve'
    );

    // Sun direction vector for planar shadows
    const sunLen = Math.max(0.01, this.sunLight.position.length());
    const sdx = this.sunLight.position.x / sunLen;
    const sdy = this.sunLight.position.y / sunLen;
    const sdz = this.sunLight.position.z / sunLen;

    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;

    // Refresh camera world matrix + frustum before culling minimarket interior & NPC animation
    this.camera.updateMatrixWorld();
    _projScreen.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);

    // Frustum + occlusion culling for minimarket interior (plus foliage LOD)
    this.world.updateLod(this.camera, _frustum);

    if (this.isRidingBike) {
      this.playerShadow.update(this.bikeX, this.bikeZ, 0.5, 0.6, sdx, sdz, sdy, {
        minX: this.bikeX - 4,
        maxX: this.bikeX + 4,
        minZ: this.bikeZ - 4,
        maxZ: this.bikeZ + 4,
        y: 0.062,
      });
    } else {
      this.playerShadow.update(this.px, this.pz, 0.36, 0.36, sdx, sdz, sdy, floor.bounds);
    }

    let npcHigh = 0;
    let npcMed = 0;
    let npcLow = 0;

    // Wholesaler attendant NPC LOD animation & shadow culling
    const vDistSq = distanceSq2(camX, camZ, WHOLESALER_ATTENDANT.x, WHOLESALER_ATTENDANT.z);
    this.villagerLodTier = computeLodTier(vDistSq, this.villagerLodTier);
    if (this.villagerLodTier === 0) npcHigh++;
    else if (this.villagerLodTier === 1) npcMed++;
    else npcLow++;
    if (shouldShowPlanarShadow(vDistSq, this.villagerShadow.visible)) {
      this.villagerShadow.update(WHOLESALER_ATTENDANT.x, WHOLESALER_ATTENDANT.z, 0.36, 0.36, sdx, sdz, sdy, {
        minX: 52,
        maxX: 86,
        minZ: -36,
        maxZ: -15.8,
        y: 0.06,
      });
    } else {
      this.villagerShadow.visible = false;
    }
    if (_frustum.containsPoint(this.villagerRig.root.position)) {
      const interval = getAnimIntervalForTier(this.villagerLodTier);
      this.villagerAnimAccum += dt;
      if (interval === 0 || this.villagerAnimAccum >= interval) {
        this.villagerRig.updateAnimation(this.villagerAnimAccum, 'idle', 0);
        this.villagerAnimAccum = 0;
      }
    }

    // Kampung neighbors LOD animation & shadow culling (out-of-view villagers are never animated or drawn)
    for (const npc of this.villagerNpcs) {
      if (!npc.active) {
        npc.rig.root.visible = false;
        npc.shadow.visible = false;
        continue;
      }
      const distSq = distanceSq2(camX, camZ, npc.x, npc.z);
      npc.lodTier = computeLodTier(distSq, npc.lodTier);
      _npcSphere.center.set(npc.x, npc.baseY + 0.9, npc.z);
      const inView = distSq <= 48 * 48 && _frustum.intersectsSphere(_npcSphere);
      npc.rig.root.visible = inView;
      if (npc.lodTier === 0) npcHigh++;
      else if (npc.lodTier === 1) npcMed++;
      else npcLow++;
      if (inView && shouldShowPlanarShadow(distSq, npc.shadow.visible)) {
        npc.shadow.update(npc.x, npc.z, 0.34, 0.34, sdx, sdz, sdy, npc.z >= 19
          ? { minX: -29.8, maxX: 29.8, minZ: 19.6, maxZ: 46.4, y: npc.baseY + 0.005 }
          : { minX: -32, maxX: 36, minZ: -12, maxZ: 1.0, y: 0.04 });
      } else {
        npc.shadow.visible = false;
      }
      if (inView) {
        const interval = getAnimIntervalForTier(npc.lodTier);
        npc.animAccum += dt;
        if (interval === 0 || npc.animAccum >= interval) {
          const state: CharacterAnimState = npc.moving ? 'walk' : 'idle';
          npc.rig.updateAnimation(npc.animAccum, state, npc.moving ? npc.speed : 0);
          npc.animAccum = 0;
        }
      }
    }

    // Animate moving parts (doors, shutters, ceiling fan, lanterns, cash drawer, wheels, goods lift)
    if (this.travelSpinTimer > 0) this.travelSpinTimer -= dt;
    for (const mp of this.world.movingParts) {
      let target = mp.closedValue;
      if (mp.trigger === 'door' && mp.doorId) {
        target = this.openDoors.has(mp.doorId) ? mp.openValue : mp.closedValue;
      } else if (mp.trigger === 'openSession') {
        target = scheduleOpen ? mp.openValue : mp.closedValue;
      } else if (mp.trigger === 'interact') {
        target = this.panelOpen ? mp.openValue : mp.closedValue;
      } else if (mp.trigger === 'lift') {
        target = this.liftOpen ? mp.openValue : mp.closedValue;
      } else if (mp.trigger === 'always') {
        if (mp.motion === 'spinY') {
          mp.currentValue += dt * 3.8;
          mp.pivot.rotation.y = mp.currentValue;
          continue;
        }
        if (mp.motion === 'swayZ') {
          mp.pivot.rotation.z = Math.sin(this.elapsed * 2.1) * mp.openValue;
          continue;
        }
      } else if (mp.trigger === 'travel') {
        if (this.travelSpinTimer > 0) {
          mp.currentValue += dt * 14;
          if (mp.motion === 'spinY') mp.pivot.rotation.y = mp.currentValue;
          else mp.pivot.rotation.x = mp.currentValue;
        }
        continue;
      }

      mp.currentValue = THREE.MathUtils.damp(mp.currentValue, target, 7, dt);
      if (mp.motion === 'hingeY') mp.pivot.rotation.y = mp.currentValue;
      else if (mp.motion === 'hingeX') mp.pivot.rotation.x = mp.currentValue;
      else if (mp.motion === 'slideX') mp.pivot.position.x = mp.currentValue;
      else if (mp.motion === 'slideZ') mp.pivot.position.z = mp.currentValue;
      else if (mp.motion === 'liftY') mp.pivot.position.y = mp.currentValue;
    }

    // Update customer paddle boats & on-foot village kids/families (frozen briefly during crossing)
    if (!this.isSailing) {
      this.customers.update(
        dt,
        this.elapsed,
        marketOpen,
        this.reputation,
        this.mode !== 'playing' || this.clockPaused,
        _frustum,
        sdx,
        sdz,
        sdy,
        (timedOutId) => {
          playWaterSplash();
          this.callbacksRef.current.onCustomerTimeout(timedOutId);
        },
        { x: this.px, z: this.pz, radius: this.isRidingBike ? 0.72 : 0.38 },
        this.boatStop,
        this.boatZ,
        this.minuteOfDay,
        this.day,
        camX,
        camZ,
        this.world.grids[this.boatStop],
        this.openDoors
      );
    }

    // Flush ALL dynamic planar shadows into 1 single InstancedMesh draw call
    this.shadowBatch.commit();

    // Sync customer list to React UI at ~2 Hz (never 60Hz!)
    this.custSyncAccumSec += dt;
    if (this.custSyncAccumSec >= 0.5) {
      this.custSyncAccumSec = 0;
      this.callbacksRef.current.onCustomersChange(this.customers.getWaitingList());
    }

    // Update quick-view 3D order preview bubbles at ~12Hz while active in the world
    if (this.mode === 'playing' && !this.panelOpen && !this.isSailing) {
      this.orderPreviewAccumSec += dt;
      if (this.orderPreviewAccumSec >= 0.08) {
        this.orderPreviewAccumSec = 0;
        this.callbacksRef.current.onOrderPreviewsChange?.(
          this.customers.getProjectedOrderPreviews(this.camera, this.px, this.pz)
        );
      }
    }

    // Update wall-clock FPS, frame time (ms), and draw-call counter (~2 Hz, decoupled from clamped physics dt)
    const wallNow = performance.now();
    if (this.fpsLastWallMs === 0) {
      this.fpsLastWallMs = wallNow;
    } else {
      const wallDtMs = Math.max(0.1, wallNow - this.fpsLastWallMs);
      this.fpsLastWallMs = wallNow;
      if (wallDtMs <= 2000) {
        this.fpsAccumSec += wallDtMs / 1000;
        this.fpsFrames += 1;
        if (wallDtMs > this.fpsMaxFrameMs) {
          this.fpsMaxFrameMs = wallDtMs;
        }
      }
      if (this.fpsAccumSec >= 0.5) {
        const avgFrameMs = (this.fpsAccumSec * 1000) / this.fpsFrames;
        const fps = Math.round(this.fpsFrames / this.fpsAccumSec);
        const minFps = Math.max(1, Math.round(1000 / Math.max(1, this.fpsMaxFrameMs)));
        this.callbacksRef.current.onStatsUpdate({
          fps,
          frameTimeMs: Number(avgFrameMs.toFixed(1)),
          minFps,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          lodHigh: npcHigh + this.customers.lodSummary.high,
          lodMed: npcMed + this.customers.lodSummary.med,
          lodLow: npcLow + this.customers.lodSummary.low,
          shelfPropsVisible: this.world.areShelfPropsVisible(),
          bakedSourceMeshes: this.world.bakeStats.sourceMeshes,
          bakedBatches: this.world.bakeStats.bakedBatches,
        });
        this.fpsAccumSec = 0;
        this.fpsFrames = 0;
        this.fpsMaxFrameMs = 0;
      }
    }
  }

  private render(): void {
    // 1. Planar reflection pass (skipped if Graphics=Low or river out of view)
    this.water.renderReflection(
      this.renderer,
      this.scene,
      this.camera,
      this.graphicsQuality === 'high',
      this.elapsed
    );
    // 2. Main scene pass
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopLoop();
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointerenter', this.onPointerEnter);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);

    stopAmbience();
    this.customers.dispose();
    this.playerRig.dispose();
    this.villagerRig.dispose();
    for (const npc of this.villagerNpcs) {
      npc.rig.dispose();
      npc.shadow.dispose();
    }
    this.weatherFx.dispose();
    this.boatWake.dispose();
    this.riverWildlife.dispose();
    this.helperRig.dispose();
    this.bike.dispose();
    this.beaconPillarGeo.dispose();
    this.beaconDiamondGeo.dispose();
    this.beaconPillarMat.dispose();
    this.beaconDiamondMat.dispose();
    this.shadowBatch.dispose();
    this.water.dispose();
    this.world.dispose();
    disposeCachedHullMaterials();
    this.materials.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
