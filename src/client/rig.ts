import * as T from 'three'

// Procedural animation for the rigged "gnm_body_me" mesh from the asset repo.
// The source is a T/A-pose skeleton with no clips, so every pose here is built
// from the rest pose each frame:
//  - legs and torso use simple model-space swings driven by stride and speed
//  - each arm is a two-bone IK solve that reaches for a hand hold
//  - a gun is placed first (a two-handed carry blending to the shouldered aim),
//    then both hands go exactly to the gun's own holds, so the weapon is always
//    held the same way in third person as it is posed in first person
//  - the hand bones are turned to the holds, every finger joint curls around
//    the grip (the rig has three joints per finger and a thumb chain), and a
//    share of the wrist twist is passed to the forearm twist bones
// Model space (the mesh's own): +X is the character's left, +Y is up, +Z is
// forward. The scene wraps the model in a group that turns it to game forward.

/** Where a hand holds a weapon, in weapon-local space: wrist position, the
 *  direction the fingers run, and the way the palm faces. */
export type HandHold = { pos: T.Vector3; dir: T.Vector3; palm: T.Vector3 }
/** Both hands on a weapon, in the weapon template's own frame: origin at the
 *  weapon group, +Z toward the muzzle, +Y top, +X the character's left. */
export type GunHolds = { right: HandHold; left: HandHold }

export type PoseInput = {
  time: number
  seed: number
  speed: number
  grounded: boolean
  stride: number
  aim: number
  pitch: number
  hit: number
  dead: boolean
  /** Weapon holds; null or missing when the actor holds no gun. */
  gun?: GunHolds | null
}

const AX = new T.Vector3(1, 0, 0)
const AY = new T.Vector3(0, 1, 0)
const AZ = new T.Vector3(0, 0, 1)
const v3 = (x: number, y: number, z: number) => new T.Vector3(x, y, z).normalize()

// Hand bind frames, measured from the mesh (all bones rest with identity
// rotation, so bone axes and model axes match): f0 runs wrist to knuckles, n0
// is the palm normal, k0 = f0 x n0 is the knuckle line the fingers curl about.
export const HAND_F0 = { R: v3(-0.688, -0.639, 0.344), L: v3(0.688, -0.639, 0.344) }
export const HAND_N0 = { R: v3(0.66, -0.748, -0.069), L: v3(-0.658, -0.749, -0.074) }
export const HAND_K0 = {
  R: new T.Vector3().crossVectors(HAND_F0.R, HAND_N0.R).normalize(),
  L: new T.Vector3().crossVectors(HAND_F0.L, HAND_N0.L).normalize(),
}

type JointAngles = [number, number, number]
type HandPoseSpec = {
  index: JointAngles
  middle: JointAngles
  ring: JointAngles
  pinky: JointAngles
  thumb: JointAngles
  /** Thumb turn across the palm (rotation about the palm normal). */
  oppose: number
}

// Finger curl poses in radians, proximal joint first. Positive angles close
// the hand toward the palm. `trigger` keeps the index finger along the trigger
// guard while the other three close around a pistol grip.
export type HandPose = 'relaxed' | 'trigger' | 'forend' | 'mag' | 'hilt'

const HAND_POSES: Record<HandPose, HandPoseSpec> = {
  relaxed: {
    index: [0.34, 0.4, 0.26],
    middle: [0.4, 0.48, 0.3],
    ring: [0.44, 0.52, 0.34],
    pinky: [0.48, 0.56, 0.36],
    thumb: [0.1, 0.16, 0.12],
    oppose: 0.1,
  },
  trigger: {
    index: [0.32, 0.42, 0.28],
    middle: [0.98, 1.08, 0.74],
    ring: [1.0, 1.1, 0.76],
    pinky: [1.02, 1.1, 0.74],
    thumb: [0.38, 0.52, 0.55],
    oppose: 0.3,
  },
  // Support hand on a fore-end: fingers close under it and up the far side,
  // the thumb crosses over the top (a small negative oppose keeps it there
  // instead of swinging back across the palm).
  forend: {
    index: [0.52, 0.86, 0.68],
    middle: [0.56, 0.9, 0.7],
    ring: [0.6, 0.9, 0.7],
    pinky: [0.62, 0.9, 0.7],
    thumb: [0.05, 0.2, 0.25],
    oppose: -0.1,
  },
  mag: {
    index: [0.78, 0.9, 0.62],
    middle: [0.86, 0.98, 0.68],
    ring: [0.9, 1.0, 0.7],
    pinky: [0.92, 1.0, 0.68],
    thumb: [0.36, 0.5, 0.5],
    oppose: 0.28,
  },
  hilt: {
    index: [0.96, 1.04, 0.72],
    middle: [1.02, 1.1, 0.76],
    ring: [1.04, 1.1, 0.78],
    pinky: [1.06, 1.12, 0.76],
    thumb: [0.4, 0.52, 0.58],
    oppose: 0.3,
  },
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const

// Bones pose() drives every frame; a body without them keeps the box stand-in.
const REQUIRED_BONES = [
  'root', 'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
  'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
]

// Third-person rifle pose, relative to the right shoulder joint in model space.
// Aim: stock in the right shoulder pocket, muzzle along the look pitch; the
// grip sits close enough that the left hand reaches the front of the rifle.
const AIM_OFFSET = new T.Vector3(0.07, -0.055, 0.155)
// Carry: rifle held across the chest, muzzle up and to the left, right hand by
// the right hip, left hand on the handguard. Blended to the aim pose.
const CARRY_OFFSET = new T.Vector3(0.05, -0.19, 0.1)
const CARRY_Q = new T.Quaternion().setFromEuler(new T.Euler(-0.55, 0.72, 0.38, 'YXZ'))

const smooth = (t: number) => t * t * (3 - 2 * t)

export class BodyRig {
  readonly bones: Record<string, T.Bone> = {}
  /** Gun origin (weapon group position) in model space; the gun is drawn here. */
  readonly grip = new T.Vector3()
  /** Orientation of the gun in model space. */
  readonly gunQ = new T.Quaternion()
  private list: T.Bone[] = []
  private restQ = new Map<T.Bone, T.Quaternion>()
  private restP = new Map<T.Bone, T.Vector3>()
  private parent = new Map<T.Bone, T.Bone | null>()
  private cache = new Map<T.Bone, T.Quaternion>()

  constructor(scene: T.Object3D) {
    scene.traverse((o) => {
      if ((o as T.Bone).isBone) {
        const b = o as T.Bone
        this.bones[b.name] = b
        this.list.push(b)
        this.restQ.set(b, b.quaternion.clone())
        this.restP.set(b, b.position.clone())
        const p = b.parent
        this.parent.set(b, p && (p as T.Bone).isBone ? (p as T.Bone) : null)
      }
    })
    const missing = REQUIRED_BONES.filter((n) => !this.bones[n])
    if (missing.length) throw new Error('Body rig is missing bones: ' + missing.join(', '))
  }

  /** Restore every bone to the bind pose (used by the first-person arms). */
  reset() {
    for (const b of this.list) b.quaternion.copy(this.restQ.get(b)!)
    const root = this.bones.root
    root.position.copy(this.restP.get(root)!)
    this.cache.clear()
  }

  private wq(b: T.Bone): T.Quaternion {
    const hit = this.cache.get(b)
    if (hit) return hit
    const p = this.parent.get(b)
    const q = p ? this.wq(p).clone().multiply(b.quaternion) : b.quaternion.clone()
    this.cache.set(b, q)
    return q
  }
  private setQ(b: T.Bone, q: T.Quaternion) {
    b.quaternion.copy(q)
    this.cache.clear()
  }
  // Rotate a bone about its own origin by `r`, with axes read in model space.
  private turn(b: T.Bone, r: T.Quaternion) {
    const p = this.parent.get(b)
    if (p) {
      const P = this.wq(p)
      this.setQ(b, P.clone().invert().multiply(r).multiply(P).multiply(b.quaternion))
    } else this.setQ(b, r.clone().multiply(b.quaternion))
  }
  private turnX(b: T.Bone, a: number) {
    this.turn(b, new T.Quaternion().setFromAxisAngle(AX, a))
  }
  private turnY(b: T.Bone, a: number) {
    this.turn(b, new T.Quaternion().setFromAxisAngle(AY, a))
  }
  private turnZ(b: T.Bone, a: number) {
    this.turn(b, new T.Quaternion().setFromAxisAngle(AZ, a))
  }
  // Position of a joint in model space under the current pose.
  private joint(b: T.Bone, out: T.Vector3): T.Vector3 {
    const p = this.parent.get(b)
    if (!p) return out.copy(b.position)
    this.joint(p, out)
    return out.add(b.position.clone().applyQuaternion(this.wq(p)))
  }

  /**
   * Roll a shoulder forward (scapular protraction) so the hand can reach the
   * fore-end of a shouldered rifle. Model +X is the character's left and +Z is
   * forward, so the left shoulder moves forward with a negative turn about Y
   * and the right shoulder with a positive one.
   */
  shoulderForward(side: 'L' | 'R', amount: number) {
    if (amount <= 0) return
    const clav = this.bones['clavicle' + side]
    if (clav) this.turnY(clav, (side === 'L' ? -1 : 1) * amount)
  }

  /** Set a bone's model-space rotation outright, once the chain above it is posed. */
  setWorldQ(b: T.Bone, q: T.Quaternion) {
    const p = this.parent.get(b)
    this.setQ(b, p ? this.wq(p).clone().invert().multiply(q) : q.clone())
  }

  // Two-bone IK: place the wrist of `side` on `target`, elbow toward `pole`.
  aimArm(side: 'L' | 'R', target: T.Vector3, pole: T.Vector3) {
    const upper = this.bones['upperArm' + side],
      lower = this.bones['forearm' + side],
      hand = this.bones['hand' + side]
    const parent = this.parent.get(upper)
    if (!upper || !lower || !hand || !parent) return
    const S = this.joint(upper, new T.Vector3())
    const P = this.wq(parent)
    const v1 = lower.position.clone(),
      v2 = hand.position.clone()
    const L1 = v1.length(),
      L2 = v2.length()
    const toT = target.clone().sub(S)
    const want = toT.length()
    const d = Math.min(Math.max(want, Math.abs(L1 - L2) + 0.02), (L1 + L2) * 0.992)
    const dir = toT.normalize()
    const poleDir = pole.clone().sub(S)
    poleDir.addScaledVector(dir, -poleDir.dot(dir))
    if (poleDir.lengthSq() < 1e-6) poleDir.set(0, -1, 0)
    poleDir.normalize()
    const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA))
    const E = S.clone()
      .addScaledVector(dir, L1 * cosA)
      .addScaledVector(poleDir, L1 * sinA)
    const Tp = S.clone().addScaledVector(dir, d)
    const rest1 = v1.clone().normalize().applyQuaternion(this.restQ.get(upper)!).applyQuaternion(P)
    this.turn(upper, new T.Quaternion().setFromUnitVectors(rest1, E.clone().sub(S).normalize()))
    const P1 = this.wq(upper)
    const rest2 = v2.clone().normalize().applyQuaternion(this.restQ.get(lower)!).applyQuaternion(P1)
    const R2 = new T.Quaternion().setFromUnitVectors(rest2, Tp.clone().sub(E).normalize())
    this.turn(lower, R2)
  }

  /** Turn a hand in model space so its bind frame (f0, n0, k0) lands on (f, n, k). */
  orientHand(side: 'L' | 'R', fIn: T.Vector3, nIn: T.Vector3) {
    const b = this.bones['hand' + side]
    if (!b) return
    const f = fIn.clone().normalize()
    const n = nIn.clone().addScaledVector(f, -nIn.dot(f))
    if (n.lengthSq() < 1e-6) return
    n.normalize()
    const k = new T.Vector3().crossVectors(f, n).normalize()
    const m0 = new T.Matrix4().makeBasis(HAND_F0[side], HAND_N0[side], HAND_K0[side])
    const m1 = new T.Matrix4().makeBasis(f, n, k)
    this.setWorldQ(b, new T.Quaternion().setFromRotationMatrix(m1.multiply(m0.transpose())))
  }

  /**
   * Curl the fingers of one hand into a pose: three joints per finger and a
   * thumb chain. `from` blends out of another pose by `weight` (0 = all from,
   * 1 = all `pose`), so a hand that changes grip does not pop.
   */
  poseHand(side: 'L' | 'R', pose: HandPose, amount = 1, from?: HandPose, fromWeight = 1) {
    if (amount <= 0) return
    const to = HAND_POSES[pose]
    const w = from ? Math.min(1, Math.max(0, fromWeight)) : 1
    const src = from && w < 1 ? HAND_POSES[from] : null
    const mix = (a: JointAngles, b: JointAngles): JointAngles =>
      src ? [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w] : b
    const k = HAND_K0[side]
    const n = HAND_N0[side]
    for (const finger of FINGERS) {
      const a = mix(src ? src[finger] : to[finger], to[finger])
      for (let j = 0; j < 3; j++) {
        const b = this.bones[finger + (j + 1) + side]
        if (b) b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(k, a[j] * amount))
      }
    }
    // Thumb: close toward the palm, and turn it across the palm to oppose the fingers.
    const t1 = this.bones['thumb1' + side]
    if (t1) {
      const oppose = src ? src.oppose + (to.oppose - src.oppose) * w : to.oppose
      t1.quaternion.multiply(new T.Quaternion().setFromAxisAngle(n, oppose * amount * (side === 'L' ? 1 : -1)))
    }
    for (let j = 0; j < 3; j++) {
      const b = this.bones['thumb' + (j + 1) + side]
      if (!b) continue
      const t = mix(src ? src.thumb : to.thumb, to.thumb)[j]
      b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(k, t * amount))
    }
    // Finger bones changed directly, so drop the cached world rotations.
    this.cache.clear()
  }

  /**
   * Pass a share of the wrist's twist to the forearm twist bone so the forearm
   * skin follows the hand instead of pinching at the wrist. Only the new rig
   * has forearmTwist bones; older rigs skip this.
   */
  twistForearm(side: 'L' | 'R', share = 0.55) {
    const hand = this.bones['hand' + side]
    const twist = this.bones['forearmTwist' + side]
    if (!hand || !twist) return
    // Forearm-local long axis (toward the wrist): identity rest rotation, so the
    // hand's rest offset points along it.
    const axis = hand.position.clone().normalize()
    const q = hand.quaternion
    const v = new T.Vector3(q.x, q.y, q.z)
    const proj = axis.clone().multiplyScalar(v.dot(axis))
    const t = new T.Quaternion(q.w, proj.x, proj.y, proj.z)
    const len = Math.hypot(t.w, t.x, t.y, t.z)
    if (len < 1e-6) return
    t.set(t.w / len, t.x / len, t.y / len, t.z / len)
    if (t.w < 0) t.set(-t.x, -t.y, -t.z, -t.w)
    twist.quaternion.copy(new T.Quaternion().identity().slerp(t, share))
  }

  pose(s: PoseInput): number {
    const B = this.bones
    for (const b of this.list) b.quaternion.copy(this.restQ.get(b)!)
    B.root.position.copy(this.restP.get(B.root)!)
    this.cache.clear()

    const run = Math.min(1, s.speed / 6.4)
    const amp = s.dead ? 0 : run * (s.grounded ? 1 : 0.22)
    const sw = Math.sin(s.stride),
      cw = Math.cos(s.stride)
    const air = !s.grounded && !s.dead ? 1 : 0
    const aim = s.dead ? 0 : smooth(Math.min(1, Math.max(0, s.aim)))
    const breathe = Math.sin(s.time * 1.7 + s.seed) * 0.012
    const hit = s.dead ? 0 : s.hit

    // --- Legs: stride swing, knee lift, feet kept near level. ---
    const swing = sw * 0.66 * amp
    const sL = -swing - air * 0.36,
      sR = swing + air * 0.14
    const kL = 0.09 + Math.max(0, cw) * 0.95 * amp + air * 0.6 + (s.dead ? 0.12 : 0)
    const kR = 0.09 + Math.max(0, -cw) * 0.95 * amp + air * 0.3 + (s.dead ? 0.08 : 0)
    this.turnZ(B.thighL, 0.04)
    this.turnZ(B.thighR, -0.04)
    this.turnX(B.thighL, sL)
    this.turnX(B.thighR, sR)
    this.turnX(B.shinL, kL)
    this.turnX(B.shinR, kR)
    this.turnX(B.footL, -0.72 * (kL + sL))
    this.turnX(B.footR, -0.72 * (kR + sR))

    // --- Hips and spine: counter-twist, forward lean, breathing, pain. ---
    this.turnY(B.hips, sw * 0.07 * amp)
    this.turnX(B.hips, 0.025 + run * 0.045)
    this.turnY(B.spine, -sw * 0.055 * amp)
    this.turnX(B.spine, 0.025 + run * 0.08 + breathe - hit * 0.16 + (s.dead ? 0.1 : 0))
    // The left side turns toward the target so the rifle can sit on the right shoulder.
    this.turnY(B.chest, -sw * 0.085 * amp - aim * 0.32)
    this.turnX(B.chest, run * 0.05 - aim * s.pitch * 0.24 + hit * 0.04)
    this.turnY(B.upperChest, -aim * 0.1)
    this.turnX(B.upperChest, -aim * s.pitch * 0.16)
    this.turnY(B.neck, aim * 0.2)
    this.turnX(B.neck, -aim * s.pitch * 0.2)
    this.turnY(B.head, aim * 0.22 + Math.sin(s.time * 0.5 + s.seed) * 0.05 * (1 - aim))
    this.turnX(B.head, -aim * s.pitch * 0.5 + hit * 0.14 + Math.sin(s.time * 0.37 + s.seed * 2) * 0.02 * (1 - aim))

    // Vertical bob: lowest at full stride, highest as the legs pass. It goes on
    // the root before the arms are solved so shoulders, hands and gun bob as one.
    const bob = -0.03 * amp * (0.5 + 0.5 * Math.cos(s.stride * 2)) - 0.02 * air
    B.root.position.y += bob

    // --- Arms. With a gun, place the gun first and send both hands to its holds. ---
    // The support shoulder rolls forward as the rifle comes up to the aim.
    if (s.gun) this.shoulderForward('L', aim * 0.3)
    const shoulderR = this.joint(B.upperArmR, new T.Vector3())
    const shoulderL = this.joint(B.upperArmL, new T.Vector3())
    const pitchQ = new T.Quaternion().setFromAxisAngle(AX, -s.pitch)
    const gun = s.gun ?? null
    if (gun) {
      const carryR = CARRY_OFFSET.clone().add(shoulderR)
      const aimR = AIM_OFFSET.clone().applyQuaternion(pitchQ).add(shoulderR)
      const wristR = carryR.lerp(aimR, aim)
      const q = CARRY_Q.clone().slerp(pitchQ, aim)
      const origin = wristR.clone().addScaledVector(gun.right.pos.clone().applyQuaternion(q), -1)
      const wristL = origin.clone().add(gun.left.pos.clone().applyQuaternion(q))
      const poleR = new T.Vector3(-0.3, -0.5, -0.5).lerp(new T.Vector3(-0.34, -0.5, -0.12), aim).add(shoulderR)
      const poleL = new T.Vector3(0.3, -0.5, -0.5).lerp(new T.Vector3(0.4, -0.55, 0.02), aim).add(shoulderL)
      this.aimArm('R', wristR, poleR)
      this.aimArm('L', wristL, poleL)
      this.orientHand('R', gun.right.dir.clone().applyQuaternion(q), gun.right.palm.clone().applyQuaternion(q))
      this.twistForearm('R')
      this.poseHand('R', 'trigger')
      this.orientHand('L', gun.left.dir.clone().applyQuaternion(q), gun.left.palm.clone().applyQuaternion(q))
      this.twistForearm('L')
      this.poseHand('L', 'forend')
      this.grip.copy(origin)
      this.gunQ.copy(q)
    } else {
      // No gun in hand (the longsword is not drawn on actors): relaxed swinging arms.
      const armSwing = sw * 0.17 * amp
      const relR = new T.Vector3(-0.1, -0.29, 0.06 + armSwing).add(shoulderR)
      const relL = new T.Vector3(0.1, -0.29, 0.06 - armSwing).add(shoulderL)
      const poleR = new T.Vector3(-0.3, -0.5, -0.5).add(shoulderR)
      const poleL = new T.Vector3(0.3, -0.5, -0.5).add(shoulderL)
      this.aimArm('R', relR, poleR)
      this.aimArm('L', relL, poleL)
      this.poseHand('R', 'relaxed')
      this.poseHand('L', 'relaxed')
      this.grip.set(0, 0, 0)
      this.gunQ.identity()
    }
    return bob
  }
}
