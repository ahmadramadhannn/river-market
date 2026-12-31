import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'ride'
  | 'paddle'
  | 'handOver'
  | 'wave'
  | 'happy'
  | 'unhappy';

export interface CharacterLook {
  skinColor: string;
  shirtColor: string;
  pantsColor: string;
  hatColor?: string;
  hasCapingHat?: boolean;
  hasBackpack?: boolean;
  backpackColor?: string;
  scale?: number;
  isVendor?: boolean;
}

export interface RiggedCharacter {
  root: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  bones: {
    hips: THREE.Bone;
    spine: THREE.Bone;
    chest: THREE.Bone;
    neck: THREE.Bone;
    head: THREE.Bone;
    shoulderL: THREE.Bone;
    elbowL: THREE.Bone;
    handL: THREE.Bone;
    shoulderR: THREE.Bone;
    elbowR: THREE.Bone;
    handR: THREE.Bone;
    hipL: THREE.Bone;
    kneeL: THREE.Bone;
    footL: THREE.Bone;
    hipR: THREE.Bone;
    kneeR: THREE.Bone;
    footR: THREE.Bone;
  };
  animState: CharacterAnimState;
  phase: number;
  blendWeight: number;
  dispose: () => void;
  attachPaddle: () => THREE.Mesh;
  attachGoodsParcel: (color?: string) => THREE.Mesh;
  updateAnimation: (dt: number, state: CharacterAnimState, speedMetersPerSec: number) => void;
}

// Shared material across rigged characters so vertex colors vary outfits at 1 draw call per character!
const sharedSkinMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.02,
});

// Shared merged paddle geometry & material (replaces 2 separate meshes + material per boat customer)
let sharedPaddleGeo: THREE.BufferGeometry | null = null;
const sharedPaddleMat = new THREE.MeshStandardMaterial({ color: 0x7a4f28, roughness: 0.85 });
const sharedParcelGeo = new THREE.BoxGeometry(0.24, 0.18, 0.2);
const sharedParcelMats = new Map<string, THREE.MeshStandardMaterial>();

function getSharedPaddleGeometry(): THREE.BufferGeometry {
  if (!sharedPaddleGeo) {
    const shaft = new THREE.CylinderGeometry(0.024, 0.024, 1.45, 6).toNonIndexed();
    const blade = new THREE.BoxGeometry(0.14, 0.34, 0.02).toNonIndexed();
    blade.translate(0, -0.78, 0);
    sharedPaddleGeo = mergeGeometries([shaft, blade], false)!;
    shaft.dispose();
    blade.dispose();
  }
  return sharedPaddleGeo;
}

function getSharedParcelMaterial(color: string): THREE.MeshStandardMaterial {
  let mat = sharedParcelMats.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    sharedParcelMats.set(color, mat);
  }
  return mat;
}

function appendColoredPart(
  arrays: {
    pos: number[];
    norm: number[];
    uv: number[];
    col: number[];
    skinIdx: number[];
    skinWgt: number[];
  },
  geo: THREE.BufferGeometry,
  boneIndex: number,
  colorHex: string,
  tx = 0,
  ty = 0,
  tz = 0
): void {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.translate(tx, ty, tz);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = new THREE.Color(colorHex);

  for (let i = 0; i < p.count; i++) {
    arrays.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    arrays.norm.push(n.getX(i), n.getY(i), n.getZ(i));
    arrays.uv.push(0, 0);
    arrays.col.push(c.r, c.g, c.b);
    arrays.skinIdx.push(boneIndex, 0, 0, 0);
    arrays.skinWgt.push(1, 0, 0, 0);
  }
  g.dispose();
  geo.dispose();
}

/**
 * Builds a single-draw-call rigged SkinnedMesh humanoid character using the full skeleton
 * requested in Section 16: hips, spine, chest, neck, head, L/R shoulder/elbow/hand/hip/knee/foot.
 */
export function createRiggedCharacter(look: CharacterLook): RiggedCharacter {
  const hips = new THREE.Bone();
  hips.name = 'hips';
  hips.position.set(0, 0.92, 0);

  const spine = new THREE.Bone();
  spine.name = 'spine';
  spine.position.set(0, 0.16, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = 'chest';
  chest.position.set(0, 0.22, 0);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = 'neck';
  neck.position.set(0, 0.18, 0);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.12, 0);
  neck.add(head);

  const shoulderL = new THREE.Bone();
  shoulderL.name = 'shoulderL';
  shoulderL.position.set(-0.22, 0.11, 0);
  chest.add(shoulderL);

  const elbowL = new THREE.Bone();
  elbowL.name = 'elbowL';
  elbowL.position.set(-0.04, -0.25, 0);
  shoulderL.add(elbowL);

  const handL = new THREE.Bone();
  handL.name = 'handL';
  handL.position.set(0, -0.24, 0);
  elbowL.add(handL);

  const shoulderR = new THREE.Bone();
  shoulderR.name = 'shoulderR';
  shoulderR.position.set(0.22, 0.11, 0);
  chest.add(shoulderR);

  const elbowR = new THREE.Bone();
  elbowR.name = 'elbowR';
  elbowR.position.set(0.04, -0.25, 0);
  shoulderR.add(elbowR);

  const handR = new THREE.Bone();
  handR.name = 'handR';
  handR.position.set(0, -0.24, 0);
  elbowR.add(handR);

  const hipL = new THREE.Bone();
  hipL.name = 'hipL';
  hipL.position.set(-0.11, -0.05, 0);
  hips.add(hipL);

  const kneeL = new THREE.Bone();
  kneeL.name = 'kneeL';
  kneeL.position.set(0, -0.4, 0);
  hipL.add(kneeL);

  const footL = new THREE.Bone();
  footL.name = 'footL';
  footL.position.set(0, -0.39, 0.04);
  kneeL.add(footL);

  const hipR = new THREE.Bone();
  hipR.name = 'hipR';
  hipR.position.set(0.11, -0.05, 0);
  hips.add(hipR);

  const kneeR = new THREE.Bone();
  kneeR.name = 'kneeR';
  kneeR.position.set(0, -0.4, 0);
  hipR.add(kneeR);

  const footR = new THREE.Bone();
  footR.name = 'footR';
  footR.position.set(0, -0.39, 0.04);
  kneeR.add(footR);

  const boneList = [
    hips, // 0
    spine, // 1
    chest, // 2
    neck, // 3
    head, // 4
    shoulderL, // 5
    elbowL, // 6
    handL, // 7
    shoulderR, // 8
    elbowR, // 9
    handR, // 10
    hipL, // 11
    kneeL, // 12
    footL, // 13
    hipR, // 14
    kneeR, // 15
    footR, // 16
  ];

  // Build vertices in rest-pose world space relative to character root (0,0,0)
  const arrays = {
    pos: [] as number[],
    norm: [] as number[],
    uv: [] as number[],
    col: [] as number[],
    skinIdx: [] as number[],
    skinWgt: [] as number[],
  };

  // Pelvis / sarong top
  appendColoredPart(arrays, new THREE.BoxGeometry(0.32, 0.16, 0.2), 0, look.pantsColor, 0, 0.92, 0);
  // Spine / mid torso
  appendColoredPart(arrays, new THREE.BoxGeometry(0.31, 0.22, 0.19), 1, look.shirtColor, 0, 1.09, 0);
  // Chest / shoulders
  appendColoredPart(arrays, new THREE.BoxGeometry(0.38, 0.25, 0.21), 2, look.shirtColor, 0, 1.31, 0);
  // Neck
  appendColoredPart(arrays, new THREE.CylinderGeometry(0.055, 0.065, 0.12, 8), 3, look.skinColor, 0, 1.48, 0);
  // Head
  appendColoredPart(arrays, new THREE.BoxGeometry(0.24, 0.26, 0.24), 4, look.skinColor, 0, 1.65, 0);
  // Hair cap
  appendColoredPart(arrays, new THREE.BoxGeometry(0.25, 0.09, 0.25), 4, '#241c17', 0, 1.77, -0.01);
  // Eyes
  appendColoredPart(arrays, new THREE.BoxGeometry(0.036, 0.036, 0.02), 4, '#1b1410', -0.055, 1.67, 0.12);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.036, 0.036, 0.02), 4, '#1b1410', 0.055, 1.67, 0.12);

  // Arms (left)
  appendColoredPart(arrays, new THREE.BoxGeometry(0.11, 0.27, 0.11), 5, look.shirtColor, -0.24, 1.29, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.095, 0.24, 0.095), 6, look.skinColor, -0.26, 1.04, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.09, 0.09, 0.09), 7, look.skinColor, -0.26, 0.89, 0);

  // Arms (right)
  appendColoredPart(arrays, new THREE.BoxGeometry(0.11, 0.27, 0.11), 8, look.shirtColor, 0.24, 1.29, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.095, 0.24, 0.095), 9, look.skinColor, 0.26, 1.04, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.09, 0.09, 0.09), 10, look.skinColor, 0.26, 0.89, 0);

  // Legs (left)
  appendColoredPart(arrays, new THREE.BoxGeometry(0.13, 0.38, 0.13), 11, look.pantsColor, -0.11, 0.67, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.115, 0.36, 0.115), 12, look.skinColor, -0.11, 0.29, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.12, 0.08, 0.2), 13, '#3b2b1e', -0.11, 0.05, 0.04);

  // Legs (right)
  appendColoredPart(arrays, new THREE.BoxGeometry(0.13, 0.38, 0.13), 14, look.pantsColor, 0.11, 0.67, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.115, 0.36, 0.115), 15, look.skinColor, 0.11, 0.29, 0);
  appendColoredPart(arrays, new THREE.BoxGeometry(0.12, 0.08, 0.2), 16, '#3b2b1e', 0.11, 0.05, 0.04);

  // Optional apron for shopkeeper
  if (look.isVendor) {
    appendColoredPart(arrays, new THREE.BoxGeometry(0.32, 0.38, 0.03), 1, '#22736e', 0, 1.02, 0.115);
  }

  // Bake conical woven bamboo hat (caping) directly into SkinnedMesh (bound to head bone #4) -> 0 extra draw calls!
  if (look.hasCapingHat) {
    appendColoredPart(
      arrays,
      new THREE.ConeGeometry(0.35, 0.17, 10),
      4,
      look.hatColor ?? '#d4b472',
      0,
      1.86,
      0
    );
  }

  // Bake school backpack directly into SkinnedMesh (bound to spine bone #1) -> 0 extra draw calls!
  if (look.hasBackpack) {
    appendColoredPart(
      arrays,
      new THREE.BoxGeometry(0.24, 0.28, 0.14),
      1,
      look.backpackColor ?? '#d9534f',
      0,
      1.2,
      -0.15
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arrays.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(arrays.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(arrays.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arrays.col, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(arrays.skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(arrays.skinWgt, 4));
  geo.computeBoundingSphere();

  const skinnedMesh = new THREE.SkinnedMesh(geo, sharedSkinMat);
  skinnedMesh.name = 'character_skinned';
  skinnedMesh.add(hips);
  const skeleton = new THREE.Skeleton(boneList);
  skinnedMesh.bind(skeleton);
  skinnedMesh.frustumCulled = true;

  const root = new THREE.Group();
  root.add(skinnedMesh);
  if (look.scale !== undefined && look.scale !== 1) {
    root.scale.setScalar(look.scale);
  }

  // Target bone rotations used for smooth blending
  const damp = (cur: number, target: number, lambda: number, dt: number) =>
    THREE.MathUtils.damp(cur, target, lambda, dt);

  const rig: RiggedCharacter = {
    root,
    skinnedMesh,
    bones: {
      hips,
      spine,
      chest,
      neck,
      head,
      shoulderL,
      elbowL,
      handL,
      shoulderR,
      elbowR,
      handR,
      hipL,
      kneeL,
      footL,
      hipR,
      kneeR,
      footR,
    },
    animState: 'idle',
    phase: Math.random() * Math.PI * 2,
    blendWeight: 1,
    attachPaddle: () => {
      const paddle = new THREE.Mesh(getSharedPaddleGeometry(), sharedPaddleMat);
      paddle.position.set(0, -0.05, 0.16);
      paddle.rotation.set(Math.PI * 0.36, 0, 0);
      handR.add(paddle);
      return paddle;
    },
    attachGoodsParcel: (color = '#d9b982') => {
      const box = new THREE.Mesh(sharedParcelGeo, getSharedParcelMaterial(color));
      box.position.set(0, -0.05, 0.14);
      handL.add(box);
      return box;
    },
    updateAnimation: (dt: number, state: CharacterAnimState, speedMetersPerSec: number) => {
      rig.animState = state;
      const k = 10;

      // Sync stride phase directly to walking speed so feet do not slide
      let freq = 1.6;
      if (state === 'walk') freq = Math.max(4.5, speedMetersPerSec * 2.55);
      else if (state === 'run') freq = Math.max(7.2, speedMetersPerSec * 2.15);
      else if (state === 'paddle') freq = 3.2;
      else if (state === 'wave') freq = 6.0;
      else if (state === 'happy') freq = 7.5;
      else if (state === 'unhappy') freq = 2.4;

      rig.phase += dt * freq;
      const s = Math.sin(rig.phase);
      const c = Math.cos(rig.phase);

      let tHipY = 0.92;
      let tSpineX = 0;
      let tChestY = 0;
      let tHeadX = 0;
      let tHeadY = 0;
      let tShLX = 0;
      let tShLZ = -0.06;
      let tElLX = -0.15;
      let tShRX = 0;
      let tShRZ = 0.06;
      let tElRX = -0.15;
      let tHipLX = 0;
      let tKneeLX = 0;
      let tHipRX = 0;
      let tKneeRX = 0;
      let tHipLZ = 0;
      let tHipRZ = 0;

      if (state === 'idle') {
        tHipY = 0.92 + s * 0.012;
        tSpineX = s * 0.018;
        tShLX = s * 0.035;
        tShRX = -s * 0.035;
      } else if (state === 'walk' || state === 'run') {
        const amp = state === 'run' ? 0.85 : 0.48;
        tHipY = 0.92 + Math.abs(c) * (state === 'run' ? 0.075 : 0.032);
        tSpineX = state === 'run' ? 0.14 : 0.04;
        tChestY = s * 0.12;
        tHipLX = s * amp;
        tKneeLX = Math.max(0, -c) * amp * 1.15;
        tHipRX = -s * amp;
        tKneeRX = Math.max(0, c) * amp * 1.15;
        tShLX = -s * amp * 0.85;
        tElLX = -0.25 - Math.max(0, -s) * 0.4;
        tShRX = s * amp * 0.85;
        tElRX = -0.25 - Math.max(0, s) * 0.4;
      } else if (state === 'ride') {
        // Seated astride motorbike seat with hands reaching forward to handlebars
        tHipY = 0.62;
        tSpineX = 0.2;
        tHeadX = -0.12;
        tShLX = -0.88;
        tShLZ = -0.14;
        tElLX = -0.48;
        tShRX = -0.88;
        tShRZ = 0.14;
        tElRX = -0.48;
        tHipLX = -1.18;
        tKneeLX = 1.24;
        tHipRX = -1.18;
        tKneeRX = 1.24;
        tHipLZ = 0.24;
        tHipRZ = -0.24;
      } else if (state === 'paddle') {
        // Seated rowing pose inside sampan boat
        tHipY = 0.56;
        tHipLX = -1.25;
        tKneeLX = 1.2;
        tHipRX = -1.25;
        tKneeRX = 1.2;
        tSpineX = 0.12 + s * 0.18;
        tChestY = c * 0.28;
        tShRX = -0.95 + s * 0.55;
        tElRX = -0.55 - c * 0.25;
        tShLX = -0.85 + s * 0.45;
        tElLX = -0.45;
      } else if (state === 'handOver') {
        tShRX = -1.05;
        tElRX = -0.35;
        tShLX = -0.75;
        tElLX = -0.4;
        tSpineX = 0.1;
      } else if (state === 'wave') {
        tShRX = -2.25;
        tShRZ = 0.45 + s * 0.35;
        tElRX = -0.45;
        tHeadY = 0.12;
      } else if (state === 'happy') {
        tHipY = 0.92 + Math.abs(s) * 0.08;
        tShLX = -2.1 + c * 0.25;
        tShRX = -2.1 - c * 0.25;
        tHeadX = -0.12;
      } else if (state === 'unhappy') {
        tSpineX = 0.22;
        tHeadX = 0.22;
        tHeadY = s * 0.35;
        tShLX = -0.2;
        tShRX = -0.2;
      }

      hips.position.y = damp(hips.position.y, tHipY, k, dt);
      spine.rotation.x = damp(spine.rotation.x, tSpineX, k, dt);
      chest.rotation.y = damp(chest.rotation.y, tChestY, k, dt);
      head.rotation.x = damp(head.rotation.x, tHeadX, k, dt);
      head.rotation.y = damp(head.rotation.y, tHeadY, k, dt);
      shoulderL.rotation.x = damp(shoulderL.rotation.x, tShLX, k, dt);
      shoulderL.rotation.z = damp(shoulderL.rotation.z, tShLZ, k, dt);
      elbowL.rotation.x = damp(elbowL.rotation.x, tElLX, k, dt);
      shoulderR.rotation.x = damp(shoulderR.rotation.x, tShRX, k, dt);
      shoulderR.rotation.z = damp(shoulderR.rotation.z, tShRZ, k, dt);
      elbowR.rotation.x = damp(elbowR.rotation.x, tElRX, k, dt);
      hipL.rotation.x = damp(hipL.rotation.x, tHipLX, k, dt);
      kneeL.rotation.x = damp(kneeL.rotation.x, tKneeLX, k, dt);
      hipR.rotation.x = damp(hipR.rotation.x, tHipRX, k, dt);
      kneeR.rotation.x = damp(kneeR.rotation.x, tKneeRX, k, dt);
      hipL.rotation.z = damp(hipL.rotation.z, tHipLZ, k, dt);
      hipR.rotation.z = damp(hipR.rotation.z, tHipRZ, k, dt);
    },
    dispose: () => {
      geo.dispose();
      skeleton.dispose();
    },
  };

  return rig;
}
