import * as T from 'three'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { BodyRig, HAND_K0 } from './rig'

// First-person arms lifted from the older body mesh rig. Only the arm geometry
// (sleeve, forearm, hand) is kept, re-coloured as a rolled teal sleeve and a
// bare forearm, and driven by the same two-bone IK as the opponents' bodies.
// The older rig keeps rigid forearm and wrist weights, so the arm holds its
// shape at the large first-person scale; the newer rig with finger chains is
// used for the opponents, at true body scale. Targets and poles are given in
// view space; the class converts them into the armature's own space.

export type ArmsPose = {
  /** View-space wrist targets. */
  right: T.Vector3
  left: T.Vector3
  /** View-space finger direction and palm normal: where the hand points and which way the palm faces. */
  fingersRight?: T.Vector3
  palmRight?: T.Vector3
  fingersLeft?: T.Vector3
  palmLeft?: T.Vector3
  /** View-space elbow hints, relative to each shoulder (+x right, -x left). */
  poleRight?: T.Vector3
  poleLeft?: T.Vector3
  /** Finger curl, 0 = relaxed, 1 = closed around a grip. */
  gripRight?: number
  gripLeft?: number
}

const SCALE = 1.38
const CURL = 1.5

// Where the middle of the two shoulders sits in view space when idle.
const SHOULDER_MID = new T.Vector3(0.06, -0.355, -0.3)
const MODEL_MID = new T.Vector3(0, 1.322, -0.005)
const MODEL_SHOULDER_X = 0.175
const POLE_R = new T.Vector3(0.5, -0.72, 0.18)
const POLE_L = new T.Vector3(-0.5, -0.72, 0.18)

const SLEEVE = new T.Color(0x3c5a53)
const SLEEVE_DARK = new T.Color(0x2c423d)
const CUFF = new T.Color(0x527a72)
const SKIN = new T.Color(0xc29a79)
const SKIN_ROSY = new T.Color(0xb58a6d)
// Every bone that belongs to an arm. Without them, arm vertices would lose
// their weights and drop out of the first-person mesh.
const ARM_BONE = /^(upperArm|forearm|hand|fingers)(L|R)$/

function armMaterial() {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0,
    envMapIntensity: 0.5,
  })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vArmPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vArmPos = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vArmPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float pores = fract(sin(dot(floor(vArmPos * 190.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
         float mottle = sin(vArmPos.y * 34.0 + vArmPos.x * 19.0) * sin(vArmPos.z * 29.0 - vArmPos.y * 13.0);
         diffuseColor.rgb *= 0.955 + pores * 0.055 + mottle * 0.03;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float armRim = pow(1.0 - saturate(dot(normalize(geometryNormal), normalize(geometryViewDir))), 3.2);
         reflectedLight.indirectSpecular += vec3(0.24, 0.31, 0.35) * armRim * 0.5;`,
      )
  }
  mat.customProgramCacheKey = () => 'view-arms'
  return mat
}

export class ViewArms {
  readonly group = new T.Group()
  readonly rig: BodyRig
  private inv = new T.Matrix4()
  private invQ = new T.Quaternion()
  private shoulderR = new T.Vector3()
  private shoulderL = new T.Vector3()
  private tmp = new T.Vector3()

  constructor(source: T.Object3D) {
    let srcMesh: T.SkinnedMesh | null = null
    source.traverse((o) => {
      if (!srcMesh && o instanceof T.SkinnedMesh) srcMesh = o
    })
    if (!srcMesh) throw new Error('Body mesh has no skinned mesh')
    const src = srcMesh as T.SkinnedMesh
    const model = cloneSkeleton(source)
    let mesh: T.SkinnedMesh | null = null
    model.traverse((o) => {
      if (!mesh && o instanceof T.SkinnedMesh) mesh = o
    })
    if (!mesh) throw new Error('Cloned body has no skinned mesh')
    const target = mesh as T.SkinnedMesh

    target.geometry = this.armsGeometry(src)
    target.material = armMaterial()
    target.frustumCulled = false
    target.castShadow = false
    target.receiveShadow = false

    this.rig = new BodyRig(model)
    this.group.add(model)
    // The asset faces +Z; the camera looks down -Z, so the body's left (+X)
    // must land on the screen's left.
    this.group.rotation.y = Math.PI
    this.group.scale.setScalar(SCALE)
    this.group.position.set(
      SHOULDER_MID.x,
      SHOULDER_MID.y - SCALE * MODEL_MID.y,
      SHOULDER_MID.z + SCALE * MODEL_MID.z,
    )
    this.group.updateMatrix()
    this.inv.copy(this.group.matrix).invert()
    this.invQ.copy(this.group.quaternion).invert()

    const sx = MODEL_SHOULDER_X * SCALE
    // Model +X (character left) maps to view -X after the Y turn.
    this.shoulderL.set(SHOULDER_MID.x - sx, SHOULDER_MID.y, SHOULDER_MID.z)
    this.shoulderR.set(SHOULDER_MID.x + sx, SHOULDER_MID.y, SHOULDER_MID.z)
  }

  // Keep only the triangles that belong to the arms, and colour them.
  private armsGeometry(src: T.SkinnedMesh): T.BufferGeometry {
    const geo = src.geometry
    const pos = geo.attributes.position as T.BufferAttribute
    const nor = geo.attributes.normal as T.BufferAttribute
    const si = geo.attributes.skinIndex as T.BufferAttribute
    const sw = geo.attributes.skinWeight as T.BufferAttribute
    const index = geo.index
    if (!index) throw new Error('Body mesh is not indexed')
    const names = src.skeleton.bones.map((b) => b.name)
    // Per bone: side (0 none, 1 left, 2 right) and whether it is proximal (upper arm).
    const side = names.map((n) => {
      const m = ARM_BONE.exec(n)
      return m ? (m[2] === 'L' ? 1 : 2) : 0
    })
    const proximal = names.map((n) => n.startsWith('upperArm'))
    const count = pos.count
    const vSide = new Uint8Array(count)
    const vFrac = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      let upper = [0, 0, 0],
        distal = [0, 0, 0]
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k)
        if (w <= 0) continue
        const b = si.getComponent(i, k)
        const sd = side[b]
        if (!sd) continue
        if (proximal[b]) upper[sd] += w
        else distal[sd] += w
      }
      let sd = 0,
        best = 0.5
      for (const s of [1, 2]) {
        const total = upper[s] + distal[s]
        if (total > best) {
          best = total
          sd = s
        }
      }
      vSide[i] = sd
      if (sd) {
        const total = upper[sd] + distal[sd]
        // 0 = shoulder end, 1 = fingertips.
        vFrac[i] = distal[sd] / total
      }
    }
    const remap = new Int32Array(count).fill(-1)
    const outPos: number[] = [],
      outNor: number[] = [],
      outSi: number[] = [],
      outSw: number[] = [],
      outCol: number[] = []
    const outIndex: number[] = []
    const c = new T.Color()
    const addVertex = (i: number) => {
      const f = vFrac[i]
      // Rolled sleeve ending just below the elbow, skin from there on.
      const k1 = T.MathUtils.smoothstep(f, 0.34, 0.48)
      const roll = Math.exp(-Math.pow((f - 0.4) / 0.045, 2))
      c.copy(SLEEVE).lerp(SLEEVE_DARK, T.MathUtils.smoothstep(f, 0.05, 0.34) * 0.55)
      c.lerp(SKIN, k1)
      c.lerp(SKIN_ROSY, Math.pow(Math.max(0, f - 0.6), 1.2) * 0.6)
      c.lerp(CUFF, roll * 0.75)
      // A little grime and tone variation so it does not read as plastic.
      const n =
        Math.sin(pos.getX(i) * 53 + pos.getY(i) * 37) * 0.5 +
        Math.sin(pos.getZ(i) * 61 - pos.getY(i) * 23) * 0.5
      const shade = 0.95 + n * 0.045
      outPos.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      outNor.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      outSi.push(si.getX(i), si.getY(i), si.getZ(i), si.getW(i))
      outSw.push(sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i))
      outCol.push(c.r * shade, c.g * shade, c.b * shade)
    }
    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t),
        b = index.getX(t + 1),
        d = index.getX(t + 2)
      const s = vSide[a]
      if (!s || vSide[b] !== s || vSide[d] !== s) continue
      for (const i of [a, b, d]) {
        if (remap[i] < 0) {
          remap[i] = outPos.length / 3
          addVertex(i)
        }
        outIndex.push(remap[i])
      }
    }
    const out = new T.BufferGeometry()
    out.setAttribute('position', new T.Float32BufferAttribute(outPos, 3))
    out.setAttribute('normal', new T.Float32BufferAttribute(outNor, 3))
    out.setAttribute('skinIndex', new T.Uint16BufferAttribute(outSi, 4))
    out.setAttribute('skinWeight', new T.Float32BufferAttribute(outSw, 4))
    out.setAttribute('color', new T.Float32BufferAttribute(outCol, 3))
    out.setIndex(outIndex)
    out.computeBoundingSphere()
    return out
  }

  /** Pose both arms in view space. */
  pose(p: ArmsPose) {
    const rig = this.rig
    rig.reset()
    const toModel = (v: T.Vector3) => v.clone().applyMatrix4(this.inv)
    const dirModel = (v: T.Vector3) => v.clone().applyQuaternion(this.invQ).normalize()
    const tR = toModel(p.right)
    const tL = toModel(p.left)
    const poleR = toModel(this.tmp.copy(this.shoulderR).add(p.poleRight ?? POLE_R))
    const poleL = toModel(this.tmp.copy(this.shoulderL).add(p.poleLeft ?? POLE_L))
    rig.aimArm('R', tR, poleR)
    rig.aimArm('L', tL, poleL)
    // Hands are free to take any orientation at the wrist: fingers along f,
    // palm toward n. Without this the hand just continues the forearm line.
    if (p.fingersRight && p.palmRight) rig.orientHand('R', dirModel(p.fingersRight), dirModel(p.palmRight))
    if (p.fingersLeft && p.palmLeft) rig.orientHand('L', dirModel(p.fingersLeft), dirModel(p.palmLeft))
    this.grip(p.gripRight ?? 0.35, 'R')
    this.grip(p.gripLeft ?? 0.35, 'L')
  }

  // Curl the fingers toward the palm about the knuckle line.
  private grip(amount: number, side: 'R' | 'L') {
    if (amount <= 0) return
    const b = this.rig.bones['fingers' + side]
    if (!b) return
    b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(HAND_K0[side], amount * CURL))
  }
}
