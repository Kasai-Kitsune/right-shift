import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { arena, boxes, solids, type Box } from '../shared/world'
import { EYE, spray, WEAPONS, type Weapon } from '../shared/physics'
import type { GameEvent, Player } from '../shared/protocol'
import { chamferBox, clothPanel, leafBlade, type BatchGeometry } from './geometry'
import { BodyRig, GunHolds, HandHold } from './rig'
import { ViewArms } from './viewmodel'
import {
  HORIZON_HEX,
  PALETTE_HEX,
  SUN_DIR,
  buildBeamTexture,
  buildGlowTexture,
  buildMoteTexture,
  buildSkyTexture,
  buildSurface,
  containerStencil,
  crateStamp,
  floorStain,
  grimeStreaks,
  loadSurface,
  mulberry,
  POLY_SURFACES,
  workshopSign,
  type SurfaceKind,
  type SurfaceSet,
} from './textures'

type BatchKind = SurfaceKind | 'glass'

const RIM_COLOR = 0xbcd8f2
const GRIME = [0.4, 0.33, 0.26]

type MatProps = {
  metal: number
  rough: number
  nScale: number
  rim: number
  env: number
  ao: number
  wear: number
  wearHex: number
  grime: number
  jitter: number
}

const MAT: Record<SurfaceKind, MatProps> = {
  floor: { metal: 0, rough: 1, nScale: 1, rim: 0.05, env: 0.9, ao: 0.92, wear: 0.4, wearHex: 0xdfcfb0, grime: 0, jitter: 0.03 },
  stone: { metal: 0, rough: 1, nScale: 1, rim: 0.06, env: 0.9, ao: 0.92, wear: 0.58, wearHex: 0xdcc9a8, grime: 1, jitter: 0.06 },
  trim: { metal: 0, rough: 1, nScale: 0.85, rim: 0.07, env: 0.9, ao: 0.85, wear: 0.42, wearHex: 0xfaf0dc, grime: 0.8, jitter: 0.05 },
  teal: { metal: 0.12, rough: 1, nScale: 1, rim: 0.2, env: 1.0, ao: 0.85, wear: 0.8, wearHex: 0x73908a, grime: 0.8, jitter: 0.07 },
  wood: { metal: 0, rough: 1, nScale: 1, rim: 0.08, env: 0.8, ao: 0.92, wear: 0.62, wearHex: 0xc7a578, grime: 0.92, jitter: 0.08 },
  dark: { metal: 0.55, rough: 1, nScale: 0.9, rim: 0.22, env: 1.1, ao: 0.75, wear: 0.62, wearHex: 0x8fa0a3, grime: 0.62, jitter: 0.06 },
  rock: { metal: 0, rough: 1, nScale: 1.1, rim: 0.04, env: 0.8, ao: 0, wear: 0.5, wearHex: 0xcfc1a8, grime: 0, jitter: 0.1 },
  sand: { metal: 0, rough: 1, nScale: 1, rim: 0.03, env: 0.8, ao: 0, wear: 0.22, wearHex: 0xd6c5a6, grime: 0, jitter: 0.04 },
  fabric: { metal: 0, rough: 1, nScale: 0.9, rim: 0.12, env: 0.8, ao: 0.35, wear: 0.22, wearHex: 0xe0c79c, grime: 0.3, jitter: 0.04 },
  foliage: { metal: 0, rough: 1, nScale: 0.8, rim: 0.12, env: 0.8, ao: 0.35, wear: 0.18, wearHex: 0x9cb07a, grime: 0.2, jitter: 0.06 },
}

type Batch = { pos: number[]; nor: number[]; uv: number[]; col: number[] }

type AddOptions = {
  color?: number
  ry?: number
  wear?: number
  grime?: number
  ao?: boolean
  segments?: [number, number, number]
  jitter?: number
}

type Effect = {
  mesh: T.Object3D
  life: number
  maxLife: number
  velocity?: T.Vector3
  shared?: boolean
  grow?: number
  scale0?: number
  spin?: T.Vector3
  sprite?: boolean
}

type GunKey = 'gunMetal' | 'gunSteel' | 'gunWood' | 'gunBlade'

const GUN_SPECS: Record<GunKey, { baseHex: number; wearHex: number; wear: number; tile: number }> = {
  gunMetal: { baseHex: 0x303f42, wearHex: 0x6f7b7b, wear: 0.8, tile: 0.55 },
  gunSteel: { baseHex: 0x303f42, wearHex: 0x93a19f, wear: 0.92, tile: 0.55 },
  gunWood: { baseHex: 0x9c7d55, wearHex: 0xa58058, wear: 0.55, tile: 0.42 },
  gunBlade: { baseHex: 0xd7e3db, wearHex: 0xffffff, wear: 0.85, tile: 1 },
}

// Opponents use the rigged GNM body from the asset bank. Each one gets a
// slightly different dusty clay tint so they read apart at a distance.
const BODY_SCALE = 1.06
const BODY_BASE_TINT = 0x746a5c
const BODY_TINTS: Record<string, number> = {
  flint: 0x7b7060,
  mica: 0x6f766c,
  slate: 0x66707b,
  onyx: 0x635b52,
  jasper: 0x7d6453,
}

type ActorVisual = {
  id: string
  root: T.Group
  tilt: T.Group
  body: T.Group
  rig: BodyRig | null
  gun: T.Group | null
  gunKind: 'rifle' | 'sniper' | 'none'
  mat: T.MeshStandardMaterial | null
  fallback: T.Group | null
  shadow: T.Mesh
  stride: number
  aim: number
  hit: number
  dead: boolean
  death: number
  seed: number
  lastTime: number
}

// Where a hand holds the weapon, in weapon-local space: wrist position, the
// direction the fingers run, and the way the palm faces.
const hold = (
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  px: number, py: number, pz: number,
): HandHold => ({
  pos: new T.Vector3(x, y, z),
  dir: new T.Vector3(dx, dy, dz).normalize(),
  palm: new T.Vector3(px, py, pz).normalize(),
})
// Accepted first-person holds for the stand-in box rifle: right hand closed
// round the pistol grip or stock wrist, left hand cupping the box fore-end
// from below-left.
const GRIP_R = hold(0.048, -0.14, 0.14, -0.25, 0.2, -0.95, -0.9, 0.3, 0.28)
const FOREND_L = hold(-0.055, -0.088, -0.215, 0.6, 0.22, -0.77, 0.62, 0.76, 0.18)
// Left hand cradling the bolt-action rifle's long fore-end from below-left.
const SNIPER_L = hold(-0.05, -0.078, -0.36, 0.6, 0.22, -0.77, 0.62, 0.76, 0.2)
// Left hand holding a box magazine from the left, fingers forward.
const MAG_L = { pos: new T.Vector3(-0.055, -0.02, 0.085), dir: new T.Vector3(0.1, 0.08, -0.99).normalize(), palm: new T.Vector3(0.94, 0.3, 0.12).normalize() }

// VerzatileDev Assault Rifle Mark1 (CC0). The FBX lies along +X with the muzzle
// at +X, +Y up and the top of the receiver near y 20. Before baking, points are
// shifted so the origin sits in the receiver above the trigger, then turned a
// quarter turn to game forward (-Z). 0.0094 makes the 133-unit model 1.25 m.
const AK_VIEW_SCALE = 0.0094
// Third-person copy: about 0.9 m, with the left hand on the handguard at the
// rig's 0.3 m reach from the grip.
const AK_ACTOR_SCALE = 0.0069
const AK_SRC_ORIGIN = new T.Vector3(-37.55, 14.5, -166.4)
// 82.9 source units from the origin to the muzzle tip (source x 45.35).
const AK_MUZZLE_AHEAD = 82.9
// Source materials that use the wood photo map: stock, upper and lower
// handguard and the pistol grip (the FBX calls every map base_color_texture).
const AK_WOOD_MATS = new Set(['Material.009', 'Material.007', 'Material.008', 'Material.011'])
// Aim-down-sights pose: the rifle comes to the middle of the screen, but its
// top stays below the reticle so the reticle and the target stay clear. The
// receiver top runs at y 0.042, the rear sight reaches y 0.056 and the front
// sight tip y 0.066 (z -0.75). At y -0.145 the front sight tip sits about
// 26 px under the centre on a 576p screen (the aim reticle dots reach 5 px
// below it), and a shot's kick lifts the sight about 10 px, so it stays clear
// while firing too.
const AK_AIM_POS = new T.Vector3(0, -0.145, -0.70)
// Accepted first-person holds on the AK, in gun-local space: right around the
// wooden pistol grip, left cupping the fore-end from below, left again on the
// magazine.
const AK_GRIP_R = hold(0.032, -0.128, 0.085, -0.25, 0.2, -0.95, -0.9, 0.3, 0.28)
const AK_FOREND_L = hold(-0.045, -0.082, -0.3, 0.6, 0.22, -0.77, 0.62, 0.76, 0.18)
const AK_MAG_L = hold(-0.045, -0.17, -0.17, 0.1, 0.08, -0.99, 0.94, 0.3, 0.12)
// Support hand of a bot on the AK handguard (wood box x +-0.023, y -0.05..0.03,
// z -0.42..-0.22), fitted for the new rig's articulated fingers: palm on its
// left side, fingers under it and around the right side, thumb over the top.
const AK_ACTOR_FOREND_L = hold(-0.046, -0.044, -0.232, 0.3, -0.32, -0.895, 0.93, 0.28, 0.18)

// Third-person holds. Actors draw their weapon from a template whose +Z is the
// muzzle and +X the character's left, while the view-space holds above have the
// muzzle on -Z. So a view hold is scaled and shifted into the actor template,
// then turned half around the vertical axis. This keeps both hands on exactly
// the same spots of the weapon the first-person model uses.
const AY = new T.Vector3(0, 1, 0)
const mirrorHold = (
  h: HandHold,
  scale = 1,
  shift = new T.Vector3(),
  origin = new T.Vector3(),
): HandHold => {
  const turn = (v: T.Vector3) => v.clone().applyAxisAngle(AY, Math.PI)
  return {
    pos: turn(h.pos.clone().sub(origin).multiplyScalar(scale).add(shift)),
    dir: turn(h.dir),
    palm: turn(h.palm),
  }
}
// AK: the actor copy is AK_ACTOR_SCALE / AK_VIEW_SCALE the view copy, and its
// template origin sits at the right-hand grip, so view holds scale by that ratio.
const AK_ACTOR_K = AK_ACTOR_SCALE / AK_VIEW_SCALE
const AK_ACTOR_HOLDS: GunHolds = {
  right: mirrorHold(AK_GRIP_R, AK_ACTOR_K, new T.Vector3(), AK_GRIP_R.pos),
  left: mirrorHold(AK_ACTOR_FOREND_L, AK_ACTOR_K, new T.Vector3(), AK_GRIP_R.pos),
}
// Sniper: the actor copy is 0.95/1.12 the view copy and its origin sits at the
// view origin, 5 cm higher and back from where the same mesh point lands.
const SNIPER_ACTOR_HOLDS: GunHolds = {
  right: mirrorHold(GRIP_R, 0.95 / 1.12, new T.Vector3(0, 0.0485, -0.0501)),
  left: mirrorHold(SNIPER_L, 0.95 / 1.12, new T.Vector3(0, 0.0485, -0.0501)),
}
// Box stand-in rifle (makeActorRifle), already in the actor frame: origin at
// the grip, left hand on the wooden guard ahead of the magazine.
const BOX_RIFLE_HOLDS: GunHolds = {
  right: hold(0, -0.03, -0.01, 0.25, 0.2, 0.95, 0.9, 0.3, -0.28),
  left: hold(0, 0.085, 0.31, -0.6, 0.22, 0.77, -0.62, 0.76, -0.18),
}

// A first-person weapon: its mesh, hand holds and rest/shoulder poses.
type ViewWeapon = {
  group: T.Group
  right: HandHold
  left: HandHold
  hipPos: T.Vector3
  hipQ: T.Quaternion
  aimPos: T.Vector3
  aimQ: T.Quaternion
  muzzle: T.Vector3
  /** Detachable magazine: its own group and the left-hand hold on it. */
  mag: T.Group | null
  magRest: T.Vector3
  magHand: T.Vector3
  magDir: T.Vector3
  magPalm: T.Vector3
  /** Bolt action (sniper only): the Poly Haven rifle's own bolt parts. */
  bolt?: {
    body: T.Object3D
    handle: T.Object3D
    baseBodyX: number
    baseHandleX: number
    travel: number
    lift: number
  }
}

const easeCurve = (t: number) => t * t * (3 - 2 * t)
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1)
const blend = (a: number, b: number, t: number) => a + (b - a) * t
// Quaternion that points the weapon's -Z axis along `dir`, rolled about it.
function bladeQuat(dir: T.Vector3, roll: number) {
  return new T.Quaternion()
    .setFromUnitVectors(new T.Vector3(0, 0, -1), dir.clone().normalize())
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), roll))
}

// Longsword swing: hilt position, blade direction and roll over time (seconds).
type SwordKey = { t: number; pos: [number, number, number]; dir: [number, number, number]; roll: number }
// Rest hold: hilt in the lower right corner, blade upright with a forward
// lean. Like Minecraft and Hytale, the hilt sits at about 78% across and 90%
// down a 16:9 screen, so the hands stay at (mostly out of) the bottom-right
// edge and the blade's tip lands near 60% across, 21% down: clear of the
// centre of the screen and the top timer.
const SWORD_REST: SwordKey = { t: 0, pos: [0.39, -0.34, -0.62], dir: [-0.06, 0.72, -0.69], roll: 0.85 }
const SWORD_SWING: SwordKey[] = [
  SWORD_REST,
  { t: 0.075, pos: [0.46, -0.25, -0.56], dir: [0.18, 0.56, -0.81], roll: 0.3 },
  { t: 0.15, pos: [0.24, -0.28, -0.61], dir: [-0.28, 0.26, -0.92], roll: 0.95 },
  { t: 0.22, pos: [0.03, -0.32, -0.56], dir: [-0.78, -0.12, -0.61], roll: 1.05 },
  { t: 0.31, pos: [0.16, -0.34, -0.57], dir: [-0.5, 0.2, -0.84], roll: 0.9 },
  { ...SWORD_REST, t: 0.46 },
]

// Cosine-weighted hemisphere directions for baked vertex ambient occlusion.
const AO_SAMPLES: [number, number, number][] = Array.from({ length: 8 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 8) * 0.92
  const a = i * 2.39996323
  return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(Math.max(0, 1 - r * r))]
})

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v
}

function ratioTo(base: number, target: number): [number, number, number] {
  const a = new T.Color(base),
    b = new T.Color(target)
  return [clamp(b.r / Math.max(a.r, 1e-4), 0.02, 4.8), clamp(b.g / Math.max(a.g, 1e-4), 0.02, 4.8), clamp(b.b / Math.max(a.b, 1e-4), 0.02, 4.8)]
}

function hash3(x: number, y: number, z: number) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
  return s - Math.floor(s)
}

function injectRim(mat: T.MeshStandardMaterial, hex: number, strength: number) {
  const c = new T.Color(hex)
  const r = (c.r * strength).toFixed(4),
    g = (c.g * strength).toFixed(4),
    b = (c.b * strength).toFixed(4)
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
       float rimF = pow(1.0 - saturate(dot(normalize(geometryNormal), normalize(geometryViewDir))), 3.5);
       reflectedLight.indirectSpecular += vec3(${r}, ${g}, ${b}) * rimF;`,
    )
  }
  mat.customProgramCacheKey = () => `rim-${r}-${g}-${b}`
}

function batchGeometry(g: BatchGeometry, withUv = true): T.BufferGeometry {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(g.position, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(g.normal, 3))
  if (withUv) geo.setAttribute('uv', new T.Float32BufferAttribute(g.uv, 2))
  geo.computeBoundingSphere()
  return geo
}

export class World {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(85, 1, 0.06, 320)
  viewScene = new T.Scene()
  viewCamera = new T.PerspectiveCamera(63, 1, 0.02, 10)
  arms: ViewArms | null = null
  muzzle: T.Object3D = new T.Group()
  muzzleLight!: T.PointLight
  players = new Map<string, ActorVisual>()
  effects: Effect[] = []
  kick = 0
  reload = 0
  bob = 0
  landing = 0
  aim = 0
  lastY = 0
  wasGrounded = false
  fov = 85
  time = 0
  menu = true
  private flashTime = 0
  private frozen = false
  private software = false
  private rand = mulberry(20261230)
  private surfaces = {} as Record<SurfaceKind, SurfaceSet>
  private mats = {} as Record<BatchKind, T.MeshStandardMaterial>
  private gunMats = {} as Record<GunKey, T.MeshStandardMaterial>
  private batches = new Map<BatchKind, Batch>()
  private occ: number[] = []
  private composer!: EffectComposer
  private bloom?: UnrealBloomPass
  private motes!: T.Points
  private clothSun = { value: new T.Vector3(0, 1, 0) }
  private sparkGeo!: T.BufferGeometry
  private sparkMats: T.Material[] = []
  private effectTex!: { glow: T.CanvasTexture; beam: T.CanvasTexture; mote: T.CanvasTexture }
  private envMap!: T.Texture
  private bodySource: T.Object3D | null = null
  private gunTemplates: Partial<Record<'rifle' | 'sniper', T.Group>> = {}
  private gunHolds: Partial<Record<'rifle' | 'sniper', GunHolds>> = {}
  private pending = 4
  private readyResolve: () => void = () => {}
  /** Resolves once the body, assault rifle, sniper rifle and cliffs have loaded (or failed). */
  readonly ready = new Promise<void>((resolve) => {
    this.readyResolve = resolve
  })
  private viewWeapons: Partial<Record<Weapon, ViewWeapon>> = {}
  private viewWeapon: Weapon = 'rifle'
  private switchT = 0
  private swingT = 99
  private boltT = 99
  private swingYaw = 0
  private lungePulse = 0
  private swayX = 0
  private swayY = 0
  private lastLookYaw = 0
  private lastLookPitch = 0
  private viewHasLook = false
  private muzzleOwner: T.Object3D | null = null
  private viewClock = 0

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    const gl = this.renderer.getContext()
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : ''
    // Software rasterizers (cloud VMs) get a lighter path so play stays usable.
    // Append ?hq to the URL to force the full path (bloom + MSAA) anywhere.
    this.software = /swiftshader|llvmpipe|software|swangle/i.test(gpuName) && !/[?&]hq(&|$)/.test(location.search)
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.software ? 1 : 1.5))
    this.renderer.outputColorSpace = T.SRGBColorSpace
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFSoftShadowMap

    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    for (const kind of Object.keys(PALETTE_HEX) as SurfaceKind[])
      this.surfaces[kind] = buildSurface(kind, aniso)
    this.buildMaterials()
    this.setupEnvironment()
    this.buildMap()
    this.buildAtmosphere()
    this.setupViewScene()
    this.setupRenderer()
    this.resize()
    this.loadBody()
    this.loadAssaultRifle()
    this.loadRifle()
    this.loadCliffs()
    this.upgradeSurfaces(aniso)
    window.addEventListener('resize', () => this.resize())
  }

  private buildMaterials() {
    for (const kind of Object.keys(this.surfaces) as SurfaceKind[]) {
      const set = this.surfaces[kind],
        p = MAT[kind]
      let mat: T.MeshStandardMaterial
      if (kind === 'fabric') {
        mat = new T.MeshStandardMaterial({
          color: 0xffffff,
          map: set.map,
          normalMap: set.normalMap,
          roughnessMap: set.roughnessMap,
          roughness: p.rough,
          metalness: 0,
          vertexColors: true,
          normalScale: new T.Vector2(p.nScale, p.nScale),
          envMapIntensity: p.env,
          side: T.DoubleSide,
        })
        // Thin cloth: grazing rim + warm backlit transmission (SSS pass).
        const sun = this.clothSun
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uClothSun = sun
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uClothSun;')
            .replace(
              '#include <lights_fragment_end>',
              `#include <lights_fragment_end>
               vec3 rimN = normalize(geometryNormal);
               vec3 rimV = normalize(geometryViewDir);
               float rimF = pow(1.0 - saturate(dot(rimN, rimV)), 3.2);
               reflectedLight.indirectSpecular += vec3(0.42, 0.56, 0.72) * rimF * 0.07;
               float back = pow(saturate(dot(-rimV, normalize(uClothSun))), 2.2);
               float trans = back * (0.35 + 0.65 * saturate(dot(diffuseColor.rgb, vec3(0.6))));
               reflectedLight.indirectDiffuse += vec3(1.0, 0.72, 0.42) * trans * 0.34;`,
            )
        }
        mat.customProgramCacheKey = () => 'cloth-sss'
      } else {
        mat = new T.MeshStandardMaterial({
          color: 0xffffff,
          map: set.map,
          normalMap: set.normalMap,
          roughnessMap: set.roughnessMap,
          roughness: p.rough,
          metalness: p.metal,
          vertexColors: true,
          normalScale: new T.Vector2(p.nScale, p.nScale),
          envMapIntensity: p.env,
        })
        if (p.rim > 0) injectRim(mat, RIM_COLOR, p.rim)
      }
      this.mats[kind] = mat
    }
    const glass = new T.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.35,
      vertexColors: true,
      envMapIntensity: 1.0,
    })
    injectRim(glass, RIM_COLOR, 0.34)
    this.mats.glass = glass
    this.occ = solids.flatMap((b) => [
      b.x - b.w / 2,
      b.x + b.w / 2,
      b.y - b.h / 2,
      b.y + b.h / 2,
      b.z - b.d / 2,
      b.z + b.d / 2,
    ])
  }

  private setupEnvironment() {
    const sky = buildSkyTexture()
    sky.mapping = T.EquirectangularReflectionMapping
    this.scene.background = sky
    const pmrem = new T.PMREMGenerator(this.renderer)
    this.envMap = pmrem.fromEquirectangular(sky).texture
    pmrem.dispose()
    this.scene.environment = this.envMap
    this.scene.environmentIntensity = 0.52
    this.scene.fog = new T.Fog(HORIZON_HEX, 68, 195)

    this.scene.add(new T.HemisphereLight(0xcfe3ff, 0xa5805a, 0.82))
    const sun = new T.DirectionalLight(0xffdfb0, 3.3)
    sun.position.set(-28, 46, 23)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(this.software ? 1024 : 2048)
    Object.assign(sun.shadow.camera, {
      left: -56,
      right: 56,
      top: 56,
      bottom: -56,
      near: 4,
      far: 170,
    })
    sun.shadow.bias = -0.00035
    sun.shadow.normalBias = 0.035
    this.scene.add(sun)
    // Warm bounce from sunlit stone and sand opposite the key light.
    const bounce = new T.DirectionalLight(0xffbf85, 0.5)
    bounce.position.set(24, 9, -20)
    this.scene.add(bounce)
  }

  private batch(kind: BatchKind): Batch {
    let b = this.batches.get(kind)
    if (!b) {
      b = { pos: [], nor: [], uv: [], col: [] }
      this.batches.set(kind, b)
    }
    return b
  }

  // Ray vs expanded AABB, used by the hemisphere AO sampler.
  private blocked(px: number, py: number, pz: number, dx: number, dy: number, dz: number, maxT: number) {
    const o = this.occ
    for (let i = 0; i < o.length; i += 6) {
      let tmin = 0.02,
        tmax = maxT
      if (Math.abs(dx) < 1e-7) {
        if (px < o[i] || px > o[i + 1]) continue
      } else {
        let t1 = (o[i] - px) / dx,
          t2 = (o[i + 1] - px) / dx
        if (t1 > t2) {
          const t = t1
          t1 = t2
          t2 = t
        }
        if (t1 > tmin) tmin = t1
        if (t2 < tmax) tmax = t2
        if (tmin > tmax) continue
      }
      if (Math.abs(dy) < 1e-7) {
        if (py < o[i + 2] || py > o[i + 3]) continue
      } else {
        let t1 = (o[i + 2] - py) / dy,
          t2 = (o[i + 3] - py) / dy
        if (t1 > t2) {
          const t = t1
          t1 = t2
          t2 = t
        }
        if (t1 > tmin) tmin = t1
        if (t2 < tmax) tmax = t2
        if (tmin > tmax) continue
      }
      if (Math.abs(dz) < 1e-7) {
        if (pz < o[i + 4] || pz > o[i + 5]) continue
      } else {
        let t1 = (o[i + 4] - pz) / dz,
          t2 = (o[i + 5] - pz) / dz
        if (t1 > t2) {
          const t = t1
          t1 = t2
          t2 = t
        }
        if (t1 > tmin) tmin = t1
        if (t2 < tmax) tmax = t2
        if (tmin > tmax) continue
      }
      return true
    }
    return false
  }

  private visibility(px: number, py: number, pz: number, nx: number, ny: number, nz: number) {
    let tx = 0,
      ty = 0,
      tz = 0
    if (Math.abs(ny) > 0.85) tx = 1
    else ty = 1
    // t = normalize(ref x n)
    let ax = ty * nz - tz * ny,
      ay = tz * nx - tx * nz,
      az = tx * ny - ty * nx
    const tl = Math.hypot(ax, ay, az) || 1
    ax /= tl
    ay /= tl
    az /= tl
    // b = n x t
    const bx = ny * az - nz * ay,
      by = nz * ax - nx * az,
      bz = nx * ay - ny * ax
    let vis = 0
    for (const s of AO_SAMPLES) {
      const dx = ax * s[0] + bx * s[1] + nx * s[2]
      const dy = ay * s[0] + by * s[1] + ny * s[2]
      const dz = az * s[0] + bz * s[1] + nz * s[2]
      if (!this.blocked(px, py, pz, dx, dy, dz, 2.4)) vis += 1
    }
    return vis / AO_SAMPLES.length
  }

  private add(kind: BatchKind, x: number, y: number, z: number, w: number, h: number, d: number, bevel: number, o: AddOptions = {}) {
    const geo = chamferBox(w, h, d, bevel, o.segments ?? [1, 1, 1])
    const b = this.batch(kind)
    const isGlass = kind === 'glass'
    const p = isGlass ? null : MAT[kind]
    const tile = isGlass ? 1 : this.surfaces[kind].tile
    const ry = o.ry ?? 0
    const cos = Math.cos(ry),
      sin = Math.sin(ry)
    const tint = o.color !== undefined ? ratioTo(isGlass ? 0xffffff : PALETTE_HEX[kind as SurfaceKind], o.color) : [1, 1, 1]
    const jitter = 1 + (this.rand() - 0.5) * (p?.jitter ?? 0.05) * (o.jitter ?? 1)
    const skew = (this.rand() - 0.5) * 0.02
    const cr0 = tint[0] * jitter * (1 + skew),
      cg0 = tint[1] * jitter,
      cb0 = tint[2] * jitter * (1 - skew)
    const offU = this.rand(),
      offV = this.rand()
    const wearRgb = p ? ratioTo(PALETTE_HEX[kind as SurfaceKind], p.wearHex) : [1, 1, 1]
    const wearAmt = (p?.wear ?? 0) * (o.wear ?? 1)
    const grimeAmt = (p?.grime ?? 0) * (o.grime ?? 1)
    const grounded = y - h / 2 < 0.35
    const aoStrength = o.ao === false ? 0 : p?.ao ?? 0
    for (let i = 0; i < geo.count; i++) {
      const lx = geo.position[i * 3],
        ly = geo.position[i * 3 + 1],
        lz = geo.position[i * 3 + 2]
      const lnx = geo.normal[i * 3],
        lny = geo.normal[i * 3 + 1],
        lnz = geo.normal[i * 3 + 2]
      const wx = lx * cos + lz * sin + x,
        wy = ly + y,
        wz = -lx * sin + lz * cos + z
      const nx = lnx * cos + lnz * sin,
        ny = lny,
        nz = -lnx * sin + lnz * cos
      b.pos.push(wx, wy, wz)
      b.nor.push(nx, ny, nz)
      if (isGlass) b.uv.push(geo.uv[i * 2], geo.uv[i * 2 + 1])
      else b.uv.push(geo.uv[i * 2] / tile + offU, geo.uv[i * 2 + 1] / tile + offV)
      let cr = cr0,
        cg = cg0,
        cb = cb0
      const micro = 0.965 + hash3(wx * 3.1, wy * 3.1, wz * 3.1) * 0.07
      cr *= micro
      cg *= micro
      cb *= micro
      const wv = geo.wear[i]
      if (wv > 0 && wearAmt > 0) {
        const n = hash3(Math.round(wx * 9), Math.round(wy * 9), Math.round(wz * 9))
        const wf = Math.min(1, wv * wearAmt * (0.72 + n * 0.55))
        cr += (wearRgb[0] - cr) * wf
        cg += (wearRgb[1] - cg) * wf
        cb += (wearRgb[2] - cb) * wf
      }
      if (grounded && grimeAmt > 0 && ny < 0.6) {
        const rel = (ly + h / 2) / h
        const splash = Math.pow(Math.max(0, 1 - rel), 2.4)
        const g = Math.min(0.85, splash * grimeAmt * (0.62 + 0.38 * hash3(wx * 2.3, ly * 3.1, wz * 2.3)))
        cr *= 1 - g * (1 - GRIME[0])
        cg *= 1 - g * (1 - GRIME[1])
        cb *= 1 - g * (1 - GRIME[2])
      }
      if (aoStrength > 0) {
        const vis = this.visibility(wx + nx * 0.03, wy + ny * 0.03, wz + nz * 0.03, nx, ny, nz)
        const shade = 1 - aoStrength * (1 - (0.32 + 0.68 * vis))
        cr *= shade
        cg *= shade
        cb *= shade
      }
      b.col.push(cr, cg, cb)
    }
  }

  // Floor surface: sub-grid so baked AO darkens contact lines under cover.
  private addFloor(x0: number, x1: number, z0: number, z1: number, cell: number) {
    const b = this.batch('floor')
    const p = MAT.floor
    const tile = this.surfaces.floor.tile
    const nx = Math.ceil((x1 - x0) / cell),
      nz = Math.ceil((z1 - z0) / cell)
    const dx = (x1 - x0) / nx,
      dz = (z1 - z0) / nz
    const colorAt = (x: number, z: number) => {
      const vis = this.visibility(x, 0.03, z, 0, 1, 0)
      const jitter = 0.95 + hash3(x * 0.37, 0.5, z * 0.41) * 0.1
      const shade = (1 - p.ao * (1 - (0.3 + 0.7 * vis))) * jitter
      const rnd = 1 + (hash3(x * 1.7, 2.3, z * 1.9) - 0.5) * 0.05
      return [shade * rnd, shade, shade / rnd]
    }
    const quad = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx2: number, dz2: number) => {
      const pts: [number, number][] = [
        [ax, az],
        [bx, bz],
        [cx, cz],
        [ax, az],
        [cx, cz],
        [dx2, dz2],
      ]
      for (const [x, z] of pts) {
        b.pos.push(x, 0, z)
        b.nor.push(0, 1, 0)
        b.uv.push(x / tile, z / tile)
        const c = colorAt(x, z)
        b.col.push(c[0], c[1], c[2])
      }
    }
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const xa = x0 + i * dx,
          xb = xa + dx,
          za = z0 + j * dz,
          zb = za + dz
        quad(xa, za, xa, zb, xb, zb, xb, za)
      }
  }

  private flushBatches() {
    for (const [kind, b] of this.batches) {
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
      geo.setAttribute('normal', new T.Float32BufferAttribute(b.nor, 3))
      geo.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
      geo.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      geo.computeBoundingSphere()
      const mesh = new T.Mesh(geo, this.mats[kind])
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.scene.add(mesh)
    }
    this.batches.clear()
  }

  buildMap() {
    // Outer desert apron, arena plinth, then the walkable floor grid.
    this.add('sand', 0, -1.5, 0, 240, 1, 240, 0.22, { ao: false })
    this.add('floor', 0, -0.615, 0, arena.w, 1.2, arena.d, 0.07, { ao: false })
    this.addFloor(-arena.hx, arena.hx, -arena.hz, arena.hz, 1.5)

    // Structural pieces from the shared collision list, chamfered per piece.
    for (let i = 1; i < boxes.length; i++) {
      const bx: Box = boxes[i]
      const kind: BatchKind = bx.material
      const isTall = bx.h >= 5
      const segs: [number, number, number] = isTall
        ? [Math.max(1, Math.round(bx.w / 4)), Math.max(2, Math.round(bx.h / 1.1)), Math.max(1, Math.round(bx.d / 4))]
        : bx.material === 'wood' || bx.material === 'teal'
          ? [2, 2, 2]
          : [1, 1, 1]
      this.add(kind, bx.x, bx.y, bx.z, bx.w, bx.h, bx.d, bx.bevel, { segments: segs })
      if (bx.material === 'stone' && bx.h > 2)
        this.add('trim', bx.x, bx.y + bx.h / 2 + 0.08, bx.z, bx.w + 0.15, 0.16, bx.d + 0.15, 0.044, {
          color: 0xe4d0aa,
          ao: false,
        })
    }

    // Masonry joints on the outer walls (inner faces sit at ±arena.hx, ±arena.hz).
    for (const side of [-1, 1]) {
      const x = side * (arena.hx - 0.03)
      for (let z = -arena.hz + 1.1; z < arena.hz; z += 2.2) {
        for (const y of [1.6, 3.2, 4.8])
          this.add('stone', x, y, z + 1.1, 0.032, 0.03, 2.18, 0, { color: 0x8c7a62, ao: false, grime: 0.5 })
        for (const y of [2.4, 4.0])
          this.add('stone', x, y, z, 0.032, 1.55, 0.03, 0, { color: 0x9a876d, ao: false, grime: 0.5 })
      }
      const z = side * (arena.hz - 0.03)
      for (let px = -arena.hx + 1.1; px < arena.hx; px += 2.2) {
        for (const y of [1.6, 3.2, 4.8])
          this.add('stone', px + 1.1, y, z, 2.18, 0.03, 0.032, 0, { color: 0x8c7a62, ao: false, grime: 0.5 })
        for (const y of [2.4, 4.0])
          this.add('stone', px, y, z, 0.03, 1.55, 0.032, 0, { color: 0x9a876d, ao: false, grime: 0.5 })
      }
    }

    // Teal shutters and inset workshop windows.
    for (const [x, z] of [
      [-19.5, -7.47],
      [-10.4, -7.47],
      [11, 10.53],
      [19, 10.53],
    ]) {
      this.add('teal', x, 2.1, z, 2.7, 3.8, 0.1, 0.035, { color: 0x2f4a4c, ao: false, segments: [2, 3, 1] })
      for (let n = 0; n < 9; n++)
        this.add('teal', x, 0.5 + n * 0.4, z + 0.07, 2.6, 0.3, 0.12, 0.032, {
          color: 0x5b837d,
          ao: false,
          wear: 1.15,
        })
      this.add('trim', x, 4.2, z, 3.2, 0.24, 0.46, 0.05, { color: 0xead5af, ao: false })
    }

    // Arcade posts, cross beams and timber slats.
    for (const x of [-21, -18, -12, -9]) {
      this.add('wood', x, 3, -5.4, 0.22, 6, 0.22, 0.028, { color: 0x7d6a52, segments: [1, 4, 1] })
      this.add('wood', x, 5.9, -4.8, 0.3, 0.3, 6, 0.036, { color: 0x7d6a52, ao: false })
    }
    for (let x = -21.5; x < -8; x += 0.65)
      this.add('wood', x, 6.02, -5.2, 0.22, 0.16, 5.6, 0.024, { color: 0xb9a581, ao: false, jitter: 0.11 })

    // Container corrugation and corner castings.
    for (let z = 5; z <= 11; z += 0.35)
      this.add('teal', -8.38, 1.4, z, 0.08, 2.7, 0.1, 0.022, { color: 0x578a82, ao: false })
    for (let x = 10.5; x <= 15.5; x += 0.35)
      this.add('teal', x, 1.3, -9.46, 0.1, 2.5, 0.08, 0.022, { color: 0x578a82, ao: false })
    const corrugate = (cx: number, cz: number, w: number, h: number, d: number, y: number, zFace: number) => {
      for (let x = cx - w / 2 + 0.35; x <= cx + w / 2 - 0.34; x += 0.35)
        this.add('teal', x, y - 0.03, zFace, 0.1, h * 0.9, 0.08, 0.022, { color: 0x578a82, ao: false })
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          this.add('dark', cx + sx * (w / 2 - 0.03), y, cz + sz * (d / 2 - 0.03), 0.1, h + 0.1, 0.1, 0.018, { color: 0x2a4442, ao: false })
    }
    for (const z of [4.85, 11.15])
      for (const x of [-11.55, -8.45])
        this.add('dark', x, 1.45, z, 0.1, 2.9, 0.1, 0.018, { color: 0x2a4442, ao: false })
    for (const x of [10.45, 15.55])
      for (const z of [-12.35, -9.65])
        this.add('dark', x, 1.35, z, 0.1, 2.8, 0.1, 0.018, { color: 0x2a4442, ao: false })
    corrugate(-30, -14, 5.6, 2.8, 3.2, 1.4, -12.42)
    corrugate(14, 25, 6.2, 2.9, 3.2, 1.45, 23.42)
    corrugate(31, -24, 5.6, 2.8, 3.2, 1.4, -22.42)

    // Crate battens and dark metal straps.
    for (const bx of boxes.filter((q) => q.material === 'wood')) {
      for (let h = -bx.h / 2 + 0.1; h < bx.h / 2; h += 0.3)
        this.add('wood', bx.x, bx.y + h, bx.z + bx.d / 2 + 0.012, bx.w, 0.026, 0.026, 0.008, {
          color: 0x6f563d,
          ao: false,
          wear: 1.2,
        })
      for (const x of [-0.35, 0.35])
        this.add('dark', bx.x + x * bx.w, bx.y, bx.z + bx.d / 2 + 0.032, 0.1, bx.h * 0.96, 0.05, 0.014, {
          color: 0x3b4744,
          ao: false,
        })
    }

    // Roof skylights: stone kerb, glass pane.
    for (const x of [11, 14, 17, 20]) {
      this.add('trim', x, 7.65, 5, 1.86, 0.1, 7.5, 0.03, { color: 0xcbb894, ao: false })
      this.add('glass', x, 7.68, 5, 1.56, 0.14, 7.2, 0.035, { color: 0x6b8784, ao: false })
    }

    // Painted lane marks and west kerb stones.
    for (let z = -31.5; z < 32; z += 3.4)
      this.add('trim', 6.5, 0.012, z, 0.14, 0.024, 1.4, 0.008, { color: 0xe7d7b8, ao: false, grime: 0.35, wear: 0.8 })
    for (let z = -19.5; z < 16; z += 3.6)
      this.add('trim', -24.5, 0.012, z, 0.14, 0.024, 1.5, 0.008, { color: 0xe7d7b8, ao: false, grime: 0.4, wear: 0.85 })
    for (let z = -22; z < 25; z += 1.1)
      this.add('stone', -22.7, 0.08, z, 0.5, 0.16, 0.9, 0.036, { color: 0xd2bd9c, grime: 0.9 })

    // Tower sign plate.
    this.add('teal', 3.4, 6.8, -2.74, 0.65, 0.7, 0.06, 0.02, { color: 0x386460, ao: false })
    this.add('trim', 3.4, 6.8, -2.78, 0.08, 0.45, 0.022, 0.007, { color: 0xe3ceaa, ao: false })

    // Quarry cliffs load asynchronously from the Poly Haven rock-face meshes
    // (see loadCliffs); block terraces stand in only if they fail.

    // Planters with agave rosettes.
    for (const [x, z] of [
      [-22, 19],
      [22, -19],
      [-6, -20],
      [21, 20],
      [-26, 30.5],
      [37, 31],
      [10, -31.5],
      [37.5, 6],
      [-37, 22],
    ]) {
      this.add('stone', x, 0.38, z, 1.15, 0.76, 1.15, 0.12, {
        color: 0xa06846,
        grime: 1.15,
        wear: 1.0,
        segments: [2, 2, 2],
      })
      this.add('sand', x, 0.765, z, 0.9, 0.05, 0.9, 0.025, { color: 0x5a4939, ao: false, grime: 0 })
      const r = mulberry(77 + Math.round(x * 13 + z * 7))
      for (let n = 0; n < 10; n++) {
        const yaw = (n / 10) * Math.PI * 2 + r() * 0.35
        const tilt = n < 4 ? 0.28 + r() * 0.12 : 0.62 + r() * 0.26
        const len = 0.72 + r() * 0.38
        this.addLeaf(x, 0.745, z, yaw, tilt, len, r() * 10)
      }
    }

    // Sagging fabric shade sail over the arcade.
    const sail = clothPanel([-21, 6.2, -7], [-8, 6.2, -7], [-19, 6.1, -2], 12, 0.32)
    const sg = new T.BufferGeometry()
    const scol: number[] = []
    for (let i = 0; i < sail.position.length; i += 3) {
      const n = 0.93 + hash3(sail.position[i] * 1.7, sail.position[i + 1] * 1.3, sail.position[i + 2] * 1.9) * 0.14
      scol.push(n * 0.85, n * 0.75, n * 0.65)
    }
    sg.setAttribute('position', new T.Float32BufferAttribute(sail.position, 3))
    sg.setAttribute('normal', new T.Float32BufferAttribute(sail.normal, 3))
    sg.setAttribute('uv', new T.Float32BufferAttribute(sail.uv, 2))
    sg.setAttribute('color', new T.Float32BufferAttribute(scol, 3))
    const sailMesh = new T.Mesh(sg, this.mats.fabric)
    sailMesh.castShadow = true
    sailMesh.receiveShadow = true
    this.scene.add(sailMesh)

    this.flushBatches()

    // Overhead cables.
    const cableMat = new T.MeshStandardMaterial({ color: 0x3c3830, roughness: 0.7, metalness: 0.2 })
    const cable = (pts: [number, number, number][], radius: number) => {
      const curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(p[0], p[1], p[2])))
      const mesh = new T.Mesh(new T.TubeGeometry(curve, 56, radius, 6, false), cableMat)
      mesh.castShadow = true
      this.scene.add(mesh)
    }
    cable(
      [
        [-24, 8.14, -5.1],
        [-16, 7.0, -5.06],
        [-4, 6.42, -5.0],
        [8, 7.05, -5.08],
        [17, 7.8, -5.14],
        [24, 8.14, -5.2],
      ],
      0.03,
    )
    cable(
      [
        [-24, 8.08, -5.5],
        [-14, 6.72, -5.44],
        [-2, 6.18, -5.4],
        [10, 6.95, -5.46],
        [19, 7.65, -5.5],
        [24, 8.08, -5.56],
      ],
      0.022,
    )

    // Paint stencils and stains as decals.
    const dec = (tex: T.Texture, w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, opacity = 1) => {
      const mat = new T.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity,
        roughness: 0.86,
        metalness: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
      const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat)
      mesh.position.set(x, y, z)
      mesh.rotation.set(rx, ry, rz)
      mesh.receiveShadow = true
      mesh.renderOrder = 1
      this.scene.add(mesh)
    }
    const half = Math.PI / 2
    dec(containerStencil('RS', '07', 11), 2.75, 1.72, -10, 1.42, 11.208, 0, 0, 0)
    dec(containerStencil('RS', '12', 23), 2.5, 1.56, 10.284, 1.32, -11, 0, -half, 0)
    dec(workshopSign(31), 4.1, 1.54, -15, 4.82, -7.492, 0, 0, 0)
    dec(crateStamp('Q-14', 'FRAGILE', 41), 1.2, 0.8, -4, 0.68, 10.822, 0, Math.PI, 0)
    dec(crateStamp('AX-3', 'KEEP DRY', 43), 1.25, 0.83, 5, 0.68, -12.77, 0, 0, 0)
    dec(crateStamp('B-2', 'STORE', 47), 0.95, 0.63, -5, 0.47, 13.572, 0, Math.PI, 0)
    dec(containerStencil('RS', '21', 71), 2.75, 1.72, -30, 1.42, -12.382, 0, 0, 0)
    dec(containerStencil('RS', '33', 73), 2.9, 1.8, 14, 1.46, 23.382, 0, Math.PI, 0)
    dec(containerStencil('RS', '08', 79), 2.6, 1.62, 31, 1.42, -22.382, 0, 0, 0)
    dec(grimeStreaks(61), 3.6, 5.6, -10, 4.3, -32.984, 0, 0, 0, 0.9)
    dec(grimeStreaks(63), 3.2, 5.2, -39.984, 4.0, 9, 0, half, 0, 0.9)
    dec(grimeStreaks(67), 3.2, 5.4, 39.984, 4.3, -9, 0, -half, 0, 0.9)
    dec(grimeStreaks(69), 2.8, 2.6, 15.8, 5.7, 10.512, 0, 0, 0, 0.85)
    dec(grimeStreaks(75), 3.4, 5.8, 14, 4.4, -32.984, 0, 0, 0, 0.9)
    dec(grimeStreaks(81), 3.8, 5.4, -26, 4.2, 32.984, 0, Math.PI, 0, 0.9)
    dec(grimeStreaks(85), 3.2, 5.6, 39.984, 4.2, 27, 0, -half, 0, 0.9)
    dec(grimeStreaks(87), 3.0, 5.2, -39.984, 4.4, -24, 0, half, 0, 0.9)
    dec(grimeStreaks(89), 3.0, 5.0, 30, 4.3, -32.984, 0, 0, 0, 0.85)
    dec(floorStain(51), 3.2, 4.2, -6.8, 0.013, 6.5, -half, 0, 0.3, 0.85)
    dec(floorStain(53), 3.6, 3.0, -15, 0.013, -5.6, -half, 0, 0.1, 0.8)
    dec(floorStain(57), 2.4, 2.0, -2.2, 0.013, 11.2, -half, 0, 0.8, 0.8)
    dec(floorStain(59), 2.2, 2.6, 4.2, 0.013, -0.2, -half, 0, 0.4, 0.8)
    dec(floorStain(55), 3.0, 2.4, 15, 0.013, 2.4, -half, 0, 0.6, 0.75)
    dec(floorStain(91), 4.2, 3.4, -22, 0.013, 13, -half, 0, 0.5, 0.8)
    dec(floorStain(93), 3.8, 3.0, 26, 0.013, -16, -half, 0, 0.9, 0.8)
    dec(floorStain(95), 3.4, 3.2, 4, 0.013, -23, -half, 0, 0.2, 0.8)
    dec(floorStain(97), 3.0, 2.6, -30, 0.013, 8, -half, 0, 0.7, 0.75)
    dec(floorStain(99), 3.6, 3.0, 20, 0.013, 8, -half, 0, 0.4, 0.75)

    // Warm industrial wall lamps around the yard.
    this.addLamp(-7, 6.05, -32.97, 0)
    this.addLamp(24, 6.05, -32.97, 0)
    this.addLamp(39.97, 6.05, 8, -half)
    this.addLamp(39.97, 6.05, -18, -half)
    this.addLamp(-39.97, 6.05, -8, half)
    this.addLamp(-39.97, 6.05, 20, half)
    this.addLamp(12, 6.05, 32.97, Math.PI)
    this.addLamp(-26, 6.05, 32.97, Math.PI)
  }

  // Quarry cliffs: Poly Haven rock faces (CC0) in two tiered rings beyond the
  // walls, replacing the old chamfered block terraces. They sit outside the
  // shadow camera and deep in the fog, so diffuse, normal and roughness carry
  // the read; if the glTF files fail the block terraces come back instead.
  private loadCliffs() {
    const loader = new GLTFLoader()
    Promise.all([
      loader.loadAsync('models/rock_face_01/rock_face_01_1k.gltf'),
      loader.loadAsync('models/rock_face_02/rock_face_02_1k.gltf'),
    ])
      .then(([faceA, faceB]) => this.buildCliffs(faceA.scene, faceB.scene))
      .catch((err) => {
        console.warn('Quarry cliff meshes did not load; using the block terraces.', err)
        this.buildBlockTerraces()
        this.flushBatches()
      })
      .finally(() => this.assetDone())
  }

  private buildCliffs(faceA: T.Object3D, faceB: T.Object3D) {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    const prep = (src: T.Object3D) => {
      const model = src.clone(true)
      model.traverse((o) => {
        if (!(o instanceof T.Mesh)) return
        o.castShadow = false
        o.receiveShadow = false
        const m = o.material as T.MeshStandardMaterial
        m.envMapIntensity = 0.8
        // Nudge the source scan's cool lichen toward sun-warmed quarry rock.
        m.color.setRGB(1.0, 0.93, 0.84)
        for (const tex of [m.map, m.normalMap, m.roughnessMap]) if (tex) tex.anisotropy = aniso
      })
      return model
    }
    const templates = [prep(faceA), prep(faceB)]
    const rand = mulberry(1771)
    const place = (template: T.Object3D, angle: number, radius: number, scale: number, flip: boolean) => {
      const m = template.clone(true)
      const a = angle + (rand() - 0.5) * 0.05
      m.position.set(Math.sin(a) * radius, -1.6, Math.cos(a) * radius)
      m.rotation.y = a + Math.PI + (rand() - 0.5) * 0.12
      m.scale.set(flip ? -scale : scale, scale, scale)
      this.scene.add(m)
    }
    // Front tier: an almost continuous broken wall just past the apron.
    const n = 20
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const scale = 4.7 + Math.sin(i * 2.3 + 0.4) * 0.6
      const radius = 82 + Math.sin(i * 5) * 5
      place(templates[i % 3 === 1 ? 1 : 0], a, radius, scale, rand() < 0.5)
    }
    // Back ridge: taller, broader faces that close the gaps above the front.
    const nb = 12
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2 + 0.22
      const scale = 6.2 + Math.cos(i * 1.7) * 0.7
      const radius = 101 + Math.sin(i * 2.1) * 4
      place(templates[i % 2 === 0 ? 0 : 1], a, radius, scale, rand() < 0.5)
    }
  }

  // Block terraces used only if the cliff meshes cannot be loaded.
  private buildBlockTerraces() {
    for (let i = 0; i < 30; i++) {
      const angle = (i / 30) * Math.PI * 2,
        r = 78 + Math.sin(i * 5) * 9,
        h = 11 + Math.sin(i * 3.2) * 6
      const x = Math.sin(angle) * r,
        z = Math.cos(angle) * r
      const cool = i % 3 === 0
      this.add('rock', x, h / 2 - 1, z, 24, h, 21, 0.24, {
        ry: angle * 0.6,
        color: cool ? 0x9ca59b : 0xbaac95,
        ao: false,
        segments: [1, 2, 1],
      })
      if (h > 8)
        this.add('rock', x - Math.sin(angle) * 1.6, h - 1 + h * 0.12, z - Math.cos(angle) * 1.6, 20, h * 0.26, 17.5, 0.18, {
          ry: angle * 0.6 + 0.12,
          color: cool ? 0xa9b1a6 : 0xc4b69e,
          ao: false,
          segments: [1, 2, 1],
        })
      const r2 = r + 15 + Math.sin(i * 2.1) * 4,
        h2 = h + 9 + Math.cos(i * 1.7) * 3
      this.add('rock', Math.sin(angle + 0.05) * r2, h2 / 2 - 1, Math.cos(angle + 0.05) * r2, 26, h2, 22, 0.26, {
        ry: angle * 0.6 + 0.18,
        color: cool ? 0x8d978f : 0xa99c86,
        ao: false,
        segments: [1, 2, 1],
      })
    }
  }

  // Swap the procedural terrain textures for the Poly Haven PBR scans once
  // they arrive; the map UVs already use the scans' own footprint scale.
  private upgradeSurfaces(aniso: number) {
    for (const [kind, src] of Object.entries(POLY_SURFACES) as [SurfaceKind, { slug: string; tile: number }][]) {
      loadSurface(src.slug, aniso)
        .then((set) => {
          const mat = this.mats[kind]
          mat.map = set.map
          mat.normalMap = set.normalMap
          mat.roughnessMap = set.roughnessMap
          // The scan is neutral gray; lift it back into the yard's warm sun.
          if (kind === 'floor') mat.color.setRGB(1.16, 1.07, 0.95)
          if (kind === 'sand') mat.color.setRGB(1.28, 1.16, 1.0)
          mat.needsUpdate = true
          const old = this.surfaces[kind]
          old.map.dispose()
          old.normalMap.dispose()
          old.roughnessMap.dispose()
          this.surfaces[kind] = { ...old, ...set, tile: src.tile }
        })
        .catch((err) => console.warn(`Texture set ${src.slug} did not load; keeping the procedural surface.`, err))
    }
  }

  private addLeaf(x: number, y: number, z: number, yaw: number, tilt: number, len: number, noise: number) {
    const geo = leafBlade(0.15 + len * 0.05, 0.075, len, 0.52, noise)
    const b = this.batch('foliage')
    const tile = this.surfaces.foliage.tile
    const ct = Math.cos(tilt),
      st = Math.sin(tilt)
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw)
    const tint = ratioTo(PALETTE_HEX.foliage, 0x6b8452)
    const offU = this.rand(),
      offV = this.rand()
    for (let i = 0; i < geo.count; i++) {
      const px = geo.position[i * 3],
        py = geo.position[i * 3 + 1],
        pz = geo.position[i * 3 + 2]
      // tilt outward around X, then yaw around Y
      const ty = py * ct - pz * st,
        tz = py * st + pz * ct
      const wx = px * cy + tz * sy + x,
        wy = ty + y,
        wz = -px * sy + tz * cy + z
      const nx0 = geo.normal[i * 3],
        ny0 = geo.normal[i * 3 + 1],
        nz0 = geo.normal[i * 3 + 2]
      const ny1 = ny0 * ct - nz0 * st,
        nz1 = ny0 * st + nz0 * ct
      b.pos.push(wx, wy, wz)
      b.nor.push(nx0 * cy + nz1 * sy, ny1, -nx0 * sy + nz1 * cy)
      b.uv.push(geo.uv[i * 2] / tile + offU, geo.uv[i * 2 + 1] / tile + offV)
      const t = py / len
      const g = 0.72 + t * 0.36 + (noise - 5) * 0.02
      b.col.push(tint[0] * g * (0.94 + t * 0.16), tint[1] * g, tint[2] * g * (1.05 - t * 0.12))
    }
  }

  private addLamp(x: number, y: number, z: number, yaw: number) {
    const g = new T.Group()
    g.position.set(x, y, z)
    g.rotation.y = yaw
    const metal = new T.MeshStandardMaterial({ color: 0x2e3a3b, roughness: 0.55, metalness: 0.6, envMapIntensity: 1.0 })
    const shadeMat = new T.MeshStandardMaterial({
      color: 0x35544c,
      roughness: 0.45,
      metalness: 0.35,
      side: T.DoubleSide,
      flatShading: true,
    })
    const bulbMat = new T.MeshStandardMaterial({
      color: 0x1a1208,
      emissive: 0xffd18c,
      emissiveIntensity: 2.6,
      roughness: 0.4,
    })
    const plate = new T.Mesh(batchGeometry(chamferBox(0.3, 0.42, 0.06, 0.022), false), metal)
    plate.position.set(0, 0, 0.035)
    const arm = new T.Mesh(batchGeometry(chamferBox(0.065, 0.065, 0.8, 0.02), false), metal)
    arm.position.set(0, 0.11, 0.4)
    const shade = new T.Mesh(new T.CylinderGeometry(0.15, 0.46, 0.3, 16, 1, true), shadeMat)
    shade.position.set(0, -0.05, 0.78)
    const cap = new T.Mesh(new T.CylinderGeometry(0.1, 0.17, 0.1, 16), metal)
    cap.position.set(0, 0.13, 0.78)
    const bulb = new T.Mesh(new T.SphereGeometry(0.105, 16, 12), bulbMat)
    bulb.position.set(0, -0.04, 0.78)
    const light = new T.PointLight(0xffc37d, 30, 14, 2)
    light.position.set(0, -0.24, 0.78)
    g.add(plate, arm, shade, cap, bulb, light)
    g.traverse((o) => {
      if (o instanceof T.Mesh) o.castShadow = false
    })
    this.scene.add(g)
  }

  private buildAtmosphere() {
    this.effectTex = { glow: buildGlowTexture(), beam: buildBeamTexture(), mote: buildMoteTexture() }
    this.sparkGeo = batchGeometry(chamferBox(0.05, 0.05, 0.05, 0.012), false)
    this.sparkMats = [
      new T.MeshStandardMaterial({ color: 0xd9c7a8, roughness: 0.9, flatShading: true }),
      new T.MeshStandardMaterial({ color: 0xc99166, roughness: 0.85, flatShading: true }),
      new T.MeshStandardMaterial({ color: 0xcfe6ff, emissive: 0x3d6a99, roughness: 0.5, flatShading: true }),
    ]
    // Volumetric sun shafts (crossed additive planes aligned with the sun).
    const beamMat = (opacity: number) =>
      new T.MeshBasicMaterial({
        map: this.effectTex.beam,
        color: 0xffe3b8,
        transparent: true,
        opacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      })
    const shaft = (cx: number, cy: number, cz: number, len: number, width: number, opacity: number, roll: number) => {
      const geo = new T.PlaneGeometry(width, len)
      const mat = beamMat(opacity)
      for (const extra of [0, Math.PI / 2]) {
        const m = new T.Mesh(geo, mat)
        m.position.set(cx, cy, cz)
        m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), SUN_DIR)
        m.rotateY(roll + extra)
        m.renderOrder = 2
        this.scene.add(m)
      }
    }
    shaft(-12.5, 4.0, -3.0, 17, 2.8, 0.07, 0.3)
    shaft(-15, 2.8, -8.1, 12, 2.2, 0.08, 0.9)
    shaft(2.5, 3.4, 3.5, 16, 2.6, 0.055, 0.5)
    shaft(15, 2.6, 3.2, 12, 2.2, 0.07, 0.2)
    shaft(18.5, 3.2, -8.5, 14, 2.4, 0.05, 0.7)
    shaft(-19, 3.4, 15, 14, 2.6, 0.045, 0.4)
    shaft(28.5, 3.4, -18, 15, 2.6, 0.05, 0.5)
    shaft(-30, 3.6, 16, 15, 2.8, 0.045, 0.35)
    shaft(8, 3.4, 24, 15, 2.6, 0.05, 0.6)
    shaft(-20, 3.4, -27, 13, 2.4, 0.045, 0.25)

    // Drifting dust motes.
    const N = 300
    const pos = new Float32Array(N * 3)
    const r = mulberry(4242)
    for (let i = 0; i < N; i++) {
      pos[i * 3] = -38 + r() * 76
      pos[i * 3 + 1] = 0.3 + r() * 6.6
      pos[i * 3 + 2] = -32 + r() * 64
    }
    const pg = new T.BufferGeometry()
    pg.setAttribute('position', new T.BufferAttribute(pos, 3))
    const pm = new T.PointsMaterial({
      map: this.effectTex.mote,
      color: 0xffe8c2,
      size: 0.055,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    this.motes = new T.Points(pg, pm)
    this.motes.frustumCulled = false
    this.scene.add(this.motes)
  }

  private setupViewScene() {
    this.viewScene.environment = this.envMap
    this.viewScene.environmentIntensity = 0.4
    this.viewScene.add(new T.HemisphereLight(0xe9f1ff, 0x8d6a52, 0.72))
    const key = new T.DirectionalLight(0xfff0dc, 1.95)
    key.position.set(-2.2, 3.6, 1.2)
    this.viewScene.add(key)
    const rim = new T.DirectionalLight(0xc4d3dd, 0.55)
    rim.position.set(2.4, 0.8, -2.6)
    this.viewScene.add(rim)

    const dark = this.surfaces.dark,
      wood = this.surfaces.wood
    const mk = (o: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, ...o })
    const metal = mk({
      map: dark.map,
      normalMap: dark.normalMap,
      roughnessMap: dark.roughnessMap,
      roughness: 1.1,
      metalness: 0.32,
      normalScale: new T.Vector2(0.55, 0.55),
      envMapIntensity: 0.28,
    })
    injectRim(metal, 0xbcd7f0, 0.08)
    const steel = mk({
      map: dark.map,
      normalMap: dark.normalMap,
      roughnessMap: dark.roughnessMap,
      roughness: 0.72,
      metalness: 0.66,
      normalScale: new T.Vector2(0.4, 0.4),
      envMapIntensity: 0.4,
    })
    injectRim(steel, 0xbcd7f0, 0.1)
    const gunWood = mk({
      map: wood.map,
      normalMap: wood.normalMap,
      roughnessMap: wood.roughnessMap,
      roughness: 0.74,
      metalness: 0,
      normalScale: new T.Vector2(0.55, 0.55),
      envMapIntensity: 0.35,
    })
    injectRim(gunWood, 0xffd9b0, 0.05)
    const blade = mk({
      roughness: 0.24,
      metalness: 0.95,
      envMapIntensity: 1.05,
    })
    blade.color.setHex(0xdfeae4)
    injectRim(blade, 0xd8ecff, 0.3)
    this.gunMats = { gunMetal: metal, gunSteel: steel, gunWood, gunBlade: blade }

    const rifle = this.makeRifle()
    const sniper = this.makeSniperStub()
    const sword = this.makeSword()
    this.viewWeapons = { rifle, sniper, sword }
    for (const w of [rifle, sniper, sword]) {
      w.group.visible = false
      this.viewScene.add(w.group)
    }

    // Muzzle flash: additive cone + glow sprite + brief point light.
    const flashMat = new T.MeshBasicMaterial({
      color: new T.Color(0xffe2a0).multiplyScalar(2.8),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
    })
    const cone = new T.Mesh(new T.ConeGeometry(0.06, 0.24, 12, 1, true), flashMat)
    cone.rotation.x = -Math.PI / 2
    cone.position.set(0, 0.045, -0.12)
    const glow = new T.Sprite(
      new T.SpriteMaterial({
        map: this.effectTex.glow,
        color: 0xffc87d,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      }),
    )
    glow.scale.setScalar(0.44)
    glow.position.set(0, 0.05, -0.08)
    this.muzzleLight = new T.PointLight(0xffbe73, 0, 2.6, 2)
    this.muzzleLight.position.set(0, 0.1, -0.04)
    this.muzzle = new T.Group()
    this.muzzle.add(cone, glow, this.muzzleLight)
    this.muzzle.visible = false
    rifle.group.add(this.muzzle)
  }

  private setupRenderer() {
    const w = innerWidth,
      h = innerHeight
    const target = new T.WebGLRenderTarget(w, h, {
      type: T.HalfFloatType,
      samples: this.software ? 0 : Math.min(4, this.renderer.capabilities.maxSamples ?? 0),
    })
    this.composer = new EffectComposer(this.renderer, target)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    if (!this.software) {
      this.bloom = new UnrealBloomPass(new T.Vector2(w, h), 0.36, 0.55, 1.05)
      this.composer.addPass(this.bloom)
    }
    this.composer.addPass(new OutputPass())
  }

  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.viewCamera.aspect = w / h
    this.viewCamera.updateProjectionMatrix()
    this.composer?.setSize(w, h)
  }

  // Chamfered box part used by the weapon builders and the stand-in body.
  part(
    group: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    rx = 0,
  ) {
    const mesh = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({
        color,
        roughness: 0.64,
        metalness: color === 0x283236 ? 0.5 : 0,
        flatShading: true,
      }),
    )
    mesh.position.set(x, y, z)
    mesh.rotation.x = rx
    group.add(mesh)
    return mesh
  }

  private gunGeo(
    batches: Map<GunKey, Batch>,
    key: GunKey,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    bevel: number,
    colorHex: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const spec = GUN_SPECS[key]
    let b = batches.get(key)
    if (!b) {
      b = { pos: [], nor: [], uv: [], col: [] }
      batches.set(key, b)
    }
    const geo = chamferBox(w, h, d, bevel)
    const tint = ratioTo(spec.baseHex, colorHex)
    const wear = ratioTo(spec.baseHex, spec.wearHex)
    const jitter = 1 + (this.rand() - 0.5) * 0.08
    const offU = this.rand(),
      offV = this.rand()
    const rot = new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz))
    const v = new T.Vector3()
    for (let i = 0; i < geo.count; i++) {
      const px = geo.position[i * 3],
        py = geo.position[i * 3 + 1],
        pz = geo.position[i * 3 + 2]
      v.set(px, py, pz).applyQuaternion(rot)
      b.pos.push(x + v.x, y + v.y, z + v.z)
      v.set(geo.normal[i * 3], geo.normal[i * 3 + 1], geo.normal[i * 3 + 2]).applyQuaternion(rot)
      b.nor.push(v.x, v.y, v.z)
      b.uv.push(geo.uv[i * 2] / spec.tile + offU, geo.uv[i * 2 + 1] / spec.tile + offV)
      let cr = tint[0] * jitter,
        cg = tint[1] * jitter,
        cb = tint[2] * jitter
      const micro = 0.96 + hash3(px * 21, py * 19, pz * 17) * 0.08
      cr *= micro
      cg *= micro
      cb *= micro
      const wv = geo.wear[i]
      if (wv > 0) {
        const n = hash3(Math.round(px * 140), Math.round(py * 140), Math.round(pz * 140))
        const wf = Math.min(1, wv * spec.wear * (0.7 + n * 0.55))
        cr += (wear[0] - cr) * wf
        cg += (wear[1] - cg) * wf
        cb += (wear[2] - cb) * wf
      }
      b.col.push(cr, cg, cb)
    }
  }

  private finishGun(group: T.Group, batches: Map<GunKey, Batch>) {
    for (const [key, b] of batches) {
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
      geo.setAttribute('normal', new T.Float32BufferAttribute(b.nor, 3))
      geo.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
      geo.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      geo.computeBoundingSphere()
      const mesh = new T.Mesh(geo, this.gunMats[key])
      group.add(mesh)
    }
  }

  // Single round or orb part using one of the gun materials and a flat tint.
  private tinted(geo: T.BufferGeometry, key: GunKey, hex: number) {
    const c = ratioTo(GUN_SPECS[key].baseHex, hex)
    const n = geo.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      col[i * 3] = c[0]
      col[i * 3 + 1] = c[1]
      col[i * 3 + 2] = c[2]
    }
    geo.setAttribute('color', new T.BufferAttribute(col, 3))
    geo.computeBoundingSphere()
    const mesh = new T.Mesh(geo, this.gunMats[key])
    mesh.frustumCulled = false
    return mesh
  }
  // Cylinder along Z by default (front radius at -Z, toward the muzzle).
  private tube(
    parent: T.Group,
    key: GunKey,
    x: number,
    y: number,
    z: number,
    rFront: number,
    rBack: number,
    len: number,
    hex: number,
    segs = 14,
    rx = -Math.PI / 2,
    ry = 0,
    rz = 0,
  ) {
    const geo = new T.CylinderGeometry(rFront, rBack, len, segs, 1)
    geo.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)))
    geo.translate(x, y, z)
    parent.add(this.tinted(geo, key, hex))
  }
  private orb(
    parent: T.Group,
    key: GunKey,
    x: number,
    y: number,
    z: number,
    r: number,
    hex: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ) {
    const geo = new T.SphereGeometry(r, 14, 10)
    geo.scale(sx, sy, sz)
    geo.translate(x, y, z)
    parent.add(this.tinted(geo, key, hex))
  }

  makeRifle(): ViewWeapon {
    const g = new T.Group()
    const batches = new Map<GunKey, Batch>()
    const p = (
      key: GunKey,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      bevel: number,
      color: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => this.gunGeo(batches, key, x, y, z, w, h, d, bevel, color, rx, ry, rz)
    p('gunMetal', 0, 0, 0, 0.095, 0.12, 0.38, 0.016, 0x1e2426)
    p('gunMetal', 0, 0.065, -0.075, 0.073, 0.035, 0.23, 0.011, 0x2c3537)
    p('gunWood', 0, -0.005, -0.32, 0.086, 0.09, 0.25, 0.016, 0x64412d)
    p('gunMetal', 0, 0.045, -0.37, 0.039, 0.035, 0.33, 0.009, 0x20272a)
    p('gunMetal', 0, 0.027, -0.59, 0.031, 0.04, 0.3, 0.009, 0x20272a)
    p('gunMetal', 0, 0.09, -0.65, 0.025, 0.1, 0.033, 0.006, 0x22292b)
    p('gunMetal', 0, 0.145, -0.66, 0.055, 0.02, 0.025, 0.006, 0x22292b)
    p('gunWood', 0, -0.12, 0.07, 0.064, 0.18, 0.075, 0.016, 0x5c4633, -0.22)
    p('gunWood', 0, -0.027, 0.3, 0.09, 0.14, 0.25, 0.018, 0x64412d)
    p('gunMetal', 0, -0.027, 0.44, 0.1, 0.15, 0.03, 0.011, 0x20272a)
    for (let n = 0; n < 5; n++)
      p('gunWood', 0.046, -0.01, -0.25 - n * 0.032, 0.009, 0.07, 0.015, 0.003, 0x6d4b36)
    p('gunSteel', 0.043, 0.027, 0.05, 0.05, 0.018, 0.055, 0.006, 0x8b9895)
    p('gunMetal', 0, 0.09, 0.04, 0.052, 0.028, 0.04, 0.007, 0x22292b)
    p('gunSteel', 0, 0.106, 0.036, 0.03, 0.008, 0.014, 0.003, 0x6f7c79)
    this.finishGun(g, batches)
    // The magazine lives on its own group so it can drop out during a reload.
    const mag = new T.Group()
    const mb = new Map<GunKey, Batch>()
    this.gunGeo(mb, 'gunMetal', 0, 0, 0, 0.07, 0.24, 0.1, 0.014, 0x22292b, -0.2)
    this.gunGeo(mb, 'gunMetal', 0, -0.14, 0.035, 0.065, 0.09, 0.09, 0.014, 0x2f3a3d, -0.4)
    for (let n = 0; n < 5; n++)
      this.gunGeo(mb, 'gunSteel', 0.038, -n * 0.025, -0.015 + n * 0.005, 0.007, 0.008, 0.06, 0.0025, 0x6a7774)
    this.finishGun(mag, mb)
    const magRest = new T.Vector3(0, -0.15, -0.115)
    mag.position.copy(magRest)
    g.add(mag)
    return {
      group: g,
      right: GRIP_R,
      left: FOREND_L,
      hipPos: new T.Vector3(0.265, -0.285, -0.57),
      hipQ: new T.Quaternion().setFromEuler(new T.Euler(0.01, 0.045, -0.035)),
      // Same low stance as the loaded AK (AK_AIM_POS): the box front sight
      // hood reaches y 0.155 (z -0.66), so y -0.23 keeps its top about 26 px
      // below the centre on a 576p screen instead of on the reticle.
      aimPos: new T.Vector3(0, -0.23, -0.70),
      aimQ: new T.Quaternion(),
      muzzle: new T.Vector3(0, 0.05, -0.77),
      mag,
      magRest,
      magHand: MAG_L.pos.clone(),
      magDir: MAG_L.dir,
      magPalm: MAG_L.palm,
    }
  }

  // The sniper starts as a box rifle so switching to it never waits on the
  // network and a failed mesh load still leaves a gun in hand; loadRifle()
  // swaps in the Poly Haven bolt-action mesh.
  private makeSniperStub(): ViewWeapon {
    const g = new T.Group()
    const batches = new Map<GunKey, Batch>()
    const p = (
      key: GunKey,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      bevel: number,
      color: number,
      rx = 0,
    ) => this.gunGeo(batches, key, x, y, z, w, h, d, bevel, color, rx)
    p('gunMetal', 0, 0.025, -0.1, 0.062, 0.075, 0.36, 0.012, 0x1c2325)
    p('gunWood', 0, -0.01, 0.2, 0.058, 0.115, 0.3, 0.016, 0x5a4030, 0.1)
    p('gunWood', 0, 0, -0.36, 0.054, 0.06, 0.24, 0.014, 0x64452f)
    p('gunMetal', 0, 0.04, -0.72, 0.03, 0.036, 0.52, 0.008, 0x20272a)
    p('gunSteel', 0, 0.04, -0.985, 0.036, 0.044, 0.06, 0.009, 0x39464a)
    p('gunMetal', 0, 0.095, -0.1, 0.036, 0.036, 0.3, 0.01, 0x1c2325)
    p('gunMetal', 0, 0.095, -0.26, 0.05, 0.05, 0.05, 0.012, 0x1c2325)
    p('gunWood', 0, -0.105, 0.03, 0.05, 0.15, 0.07, 0.014, 0x5c4633, -0.25)
    this.finishGun(g, batches)
    return {
      group: g,
      right: GRIP_R,
      left: SNIPER_L,
      hipPos: new T.Vector3(0.13, -0.235, -0.5),
      hipQ: new T.Quaternion().setFromEuler(new T.Euler(0.015, 0.03, -0.04)),
      aimPos: new T.Vector3(0.015, -0.065, -0.46),
      aimQ: new T.Quaternion(),
      muzzle: new T.Vector3(0, 0.045, -1.0),
      mag: null,
      magRest: new T.Vector3(),
      magHand: MAG_L.pos.clone(),
      magDir: MAG_L.dir,
      magPalm: MAG_L.palm,
    }
  }

  // Poly Haven bolt-action rifle 7.62 (CC0). The glTF runs along +X with the
  // muzzle at +X, top at +Y and the bolt handle on +Z. A quarter turn puts
  // the muzzle on -Z (the first-person forward) and the bolt on the right;
  // `tz` and `ty` slide it so the stock wrist sits in the right hand.
  private prepareSniper(source: T.Object3D, scale: number, tz: number, ty: number) {
    const model = source.clone(true)
    const inner = new T.Group()
    inner.add(model)
    inner.rotation.y = Math.PI / 2
    inner.scale.setScalar(scale)
    inner.position.set(0, ty, tz)
    const group = new T.Group()
    group.add(inner)
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    const tuned = new Set<T.Material>()
    const parts: { body?: T.Object3D; handle?: T.Object3D } = {}
    model.traverse((o) => {
      // bolt_b is the bolt cylinder; bolt_a is the turned-down handle.
      if (o.name.endsWith('bolt_b')) parts.body = o
      else if (o.name.endsWith('bolt_a')) parts.handle = o
      // Drop the loose display round that sits under the receiver.
      if (o.name.includes('bullet')) o.visible = false
      if (!(o instanceof T.Mesh)) return
      o.castShadow = false
      o.receiveShadow = true
      o.frustumCulled = false
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!(m instanceof T.MeshStandardMaterial) || tuned.has(m)) continue
        tuned.add(m)
        m.envMapIntensity = 0.5
        if (/glass/i.test(m.name)) {
          // Scope lenses: dark coated glass, no depth write.
          m.depthWrite = false
          m.envMapIntensity = 1.6
          m.roughness = 0.06
        }
        for (const tex of [m.map, m.normalMap, m.roughnessMap]) if (tex) tex.anisotropy = aniso
      }
    })
    const bolt =
      parts.body && parts.handle
        ? {
            body: parts.body,
            handle: parts.handle,
            baseBodyX: parts.body.position.x,
            baseHandleX: parts.handle.position.x,
            // The glTF's +X runs toward the muzzle, so negative X draws back.
            travel: 0.085,
            lift: 1.3,
          }
        : undefined
    // Muzzle tip of the mesh: glTF x 0.596, y 0.05.
    const muzzle = new T.Vector3(0, 0.05 * scale + ty, -0.596 * scale + tz)
    return { group, bolt, muzzle }
  }

  makeSword(): ViewWeapon {
    const g = new T.Group()
    const batches = new Map<GunKey, Batch>()
    const p = (
      key: GunKey,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      bevel: number,
      color: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => this.gunGeo(batches, key, x, y, z, w, h, d, bevel, color, rx, ry, rz)
    g.add(this.swordBlade())
    // Crossguard: centre block, quillons sweeping toward the blade, finials.
    p('gunSteel', 0, 0, -0.072, 0.044, 0.058, 0.052, 0.013, 0xa9b7b2)
    p('gunSteel', -0.105, 0, -0.086, 0.17, 0.026, 0.028, 0.009, 0xb2c0bb, 0, -0.24, 0)
    p('gunSteel', 0.105, 0, -0.086, 0.17, 0.026, 0.028, 0.009, 0xb2c0bb, 0, 0.24, 0)
    p('gunSteel', 0, 0, -0.096, 0.034, 0.03, 0.07, 0.008, 0x92a19c)
    // Two-hand grip: a long leather-wrapped handle over a wooden core, sized
    // for the rigged hands (right hand under the guard, left hand by the pommel).
    p('gunWood', 0, 0, 0.07, 0.044, 0.056, 0.285, 0.013, 0x3d2c20)
    for (let n = 0; n < 11; n++)
      p('gunWood', 0, 0, -0.056 + n * 0.0265, 0.052 + (n % 2) * 0.002, 0.064, 0.017, 0.006, n % 2 ? 0x5b4332 : 0x493426)
    p('gunSteel', 0, 0, -0.06, 0.05, 0.062, 0.024, 0.007, 0xa9b7b2)
    this.finishGun(g, batches)
    this.orb(g, 'gunSteel', -0.187, 0, -0.107, 0.018, 0xb6c3be)
    this.orb(g, 'gunSteel', 0.187, 0, -0.107, 0.018, 0xb6c3be)
    this.orb(g, 'gunSteel', 0, 0, 0.236, 0.034, 0xacbab5, 1, 0.86, 0.92)
    this.orb(g, 'gunSteel', 0, 0, 0.262, 0.014, 0x93a29d)
    const restDir = new T.Vector3(...SWORD_REST.dir)
    return {
      group: g,
      // Fingers wrap the handle along its length (knuckle line = local Z):
      // right hand on the right side, left hand on the left, thumbs inward.
      right: hold(0.07, -0.1, 0.012, 0, 1, 0, -1, 0, 0),
      left: hold(-0.07, -0.1, 0.13, 0, 1, 0, 1, 0, 0),
      hipPos: new T.Vector3(...SWORD_REST.pos),
      hipQ: bladeQuat(restDir, SWORD_REST.roll),
      aimPos: new T.Vector3(),
      aimQ: new T.Quaternion(),
      muzzle: new T.Vector3(0, -5, 0),
      mag: null,
      magRest: new T.Vector3(),
      magHand: new T.Vector3(),
      magDir: new T.Vector3(0, 0, -1),
      magPalm: new T.Vector3(1, 0, 0),
    }
  }

  // Double-edged longsword blade: a fuller that fades into a diamond point.
  private swordBlade() {
    type Station = { z: number; w: number; t: number; f: number }
    const stations: Station[] = [
      { z: -0.09, w: 0.05, t: 0.0115, f: 0.2 },
      { z: -0.16, w: 0.049, t: 0.0115, f: 1 },
      { z: -0.34, w: 0.046, t: 0.0106, f: 1 },
      { z: -0.58, w: 0.041, t: 0.0094, f: 1 },
      { z: -0.8, w: 0.034, t: 0.0078, f: 0.75 },
      { z: -0.96, w: 0.025, t: 0.0058, f: 0.1 },
      { z: -1.06, w: 0.013, t: 0.0032, f: 0 },
      { z: -1.115, w: 0.0012, t: 0.0007, f: 0 },
    ]
    type P = [number, number, number]
    const ring = (s: Station): [number, number][] => {
      const { w, t, f } = s
      const fw = w * 0.34
      const tc = t * (1 - 0.45 * f)
      return [
        [-w, 0], [-w * 0.68, t * 0.84], [-fw, t], [-fw * 0.45, tc], [0, tc], [fw * 0.45, tc],
        [fw, t], [w * 0.68, t * 0.84], [w, 0], [w * 0.68, -t * 0.84], [fw, -t], [fw * 0.45, -tc],
        [0, -tc], [-fw * 0.45, -tc], [-fw, -t], [-w * 0.68, -t * 0.84],
      ]
    }
    const rings = stations.map(ring)
    const base = ratioTo(GUN_SPECS.gunBlade.baseHex, 0xf4fff9)
    const bevel = ratioTo(GUN_SPECS.gunBlade.baseHex, 0xd2dfd9)
    const flat = ratioTo(GUN_SPECS.gunBlade.baseHex, 0xafbdb8)
    const hollow = ratioTo(GUN_SPECS.gunBlade.baseHex, 0x7d8d88)
    const tone = [base, bevel, flat, hollow, hollow, hollow, flat, bevel, base, bevel, flat, hollow, hollow, hollow, flat, bevel]
    const pos: number[] = []
    const nor: number[] = []
    const col: number[] = []
    const tri = (a: P, b: P, c: P, ca: number[], cb: number[], cc: number[], hint?: P) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const l = Math.hypot(nx, ny, nz) || 1
      nx /= l; ny /= l; nz /= l
      const ox = hint ? hint[0] : (a[0] + b[0] + c[0]) / 3
      const oy = hint ? hint[1] : (a[1] + b[1] + c[1]) / 3
      const oz = hint ? hint[2] : 0
      if (nx * ox + ny * oy + nz * oz < 0) {
        const tb = b; b = c; c = tb
        const tc2 = cb; cb = cc; cc = tc2
        nx = -nx; ny = -ny; nz = -nz
      }
      const pts: [P, number[]][] = [[a, ca], [b, cb], [c, cc]]
      for (const [pt, k] of pts) {
        pos.push(pt[0], pt[1], pt[2])
        nor.push(nx, ny, nz)
        col.push(k[0], k[1], k[2])
      }
    }
    for (let k = 0; k < rings.length - 1; k++) {
      const a = rings[k], b = rings[k + 1], za = stations[k].z, zb = stations[k + 1].z
      for (let i = 0; i < 16; i++) {
        const j = (i + 1) % 16
        const p00: P = [a[i][0], a[i][1], za]
        const p10: P = [a[j][0], a[j][1], za]
        const p11: P = [b[j][0], b[j][1], zb]
        const p01: P = [b[i][0], b[i][1], zb]
        const vary = 0.93 + hash3(k * 3.7, i * 1.3, 5.1) * 0.13
        const c0 = tone[i].map((v) => v * vary), c1 = tone[j].map((v) => v * vary)
        tri(p00, p10, p11, c0, c1, c1)
        tri(p00, p11, p01, c0, c1, c0)
      }
    }
    // Cap the blade end that sits inside the guard.
    const first = rings[0], z0 = stations[0].z
    const scrape = ratioTo(GUN_SPECS.gunBlade.baseHex, 0x8fa09b)
    for (let i = 1; i < 15; i++) {
      const a: P = [first[0][0], first[0][1], z0]
      const b: P = [first[i][0], first[i][1], z0]
      const c: P = [first[i + 1][0], first[i + 1][1], z0]
      tri(a, b, c, scrape, scrape, scrape, [0, 0, 1])
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3))
    geo.computeBoundingSphere()
    const mesh = new T.Mesh(geo, this.gunMats.gunBlade)
    mesh.frustumCulled = false
    return mesh
  }

  private loadBody() {
    new GLTFLoader().load(
      'models/gnm_body_rigged.glb',
      (gltf) => {
        this.bodySource = gltf.scene
        // Install the box rifle only if the AK mesh has not replaced it yet:
        // the small FBX often loads before the body, and overwriting the
        // template here would put the old box gun back in every bot's hands.
        if (!this.gunTemplates.rifle) {
          this.gunTemplates.rifle = this.makeActorRifle()
          this.gunHolds.rifle = BOX_RIFLE_HOLDS
        }
        for (const a of this.players.values()) this.attachBody(a)
        this.assetDone()
      },
      undefined,
      () => {
        console.warn('Body mesh did not load; keeping the box stand-ins.')
        this.assetDone()
      },
    )
    // First-person arms use the older arm rig: its rigid forearm and wrist
    // weights hold their shape at the large first-person scale, while the
    // bots use the newer rig with the finger chains at true body scale.
    this.pending++
    new GLTFLoader().load(
      'models/gnm_body_rigged_old.glb',
      (gltf) => {
        try {
          this.arms = new ViewArms(gltf.scene)
          this.viewScene.add(this.arms.group)
        } catch (err) {
          console.warn('View arms could not be built from the arm mesh.', err)
        }
        this.assetDone()
      },
      undefined,
      () => {
        console.warn('Arm mesh did not load; the first-person view has no arms.')
        this.assetDone()
      },
    )
  }

  // Placeholder clay for the rigged body: dusty grain, grime up the legs and a
  // cool rim. Swap this material when the final body materials arrive.
  private bodyMaterial(tint: number) {
    const mat = new T.MeshStandardMaterial({
      color: new T.Color(tint),
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.35,
    })
    const rim = new T.Color(RIM_COLOR).multiplyScalar(0.16)
    const rs = `${rim.r.toFixed(4)}, ${rim.g.toFixed(4)}, ${rim.b.toFixed(4)}`
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vBodyY;\nvarying vec3 vBodyPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBodyY = position.y;\n  vBodyPos = position.xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBodyY;\nvarying vec3 vBodyPos;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float grain = fract(sin(dot(floor(vBodyPos * 42.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float fold = sin(vBodyPos.y * 19.0 + vBodyPos.x * 7.0) * sin(vBodyPos.z * 15.0 - vBodyPos.y * 6.0);
          diffuseColor.rgb *= 0.94 + grain * 0.08 + fold * 0.03;
          float dust = 1.0 - smoothstep(0.03, 0.6, vBodyY);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.34, 0.27), dust * 0.55);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float rimF = pow(1.0 - saturate(dot(normalize(geometryNormal), normalize(geometryViewDir))), 3.5);
          reflectedLight.indirectSpecular += vec3(${rs}) * rimF;`)
    }
    mat.customProgramCacheKey = () => 'body-clay'
    return mat
  }

  // Compact rifle carried by opponents, in model space: origin at the grip,
  // muzzle toward +Z. The left hand rests on the barrel guard.
  private makeActorRifle() {
    const g = new T.Group()
    const batches = new Map<GunKey, Batch>()
    const p = (key: GunKey, x: number, y: number, z: number, w: number, h: number, d: number, bevel: number, color: number, rx = 0) =>
      this.gunGeo(batches, key, x, y, z, w, h, d, bevel, color, rx)
    p('gunMetal', 0, 0.075, 0.08, 0.085, 0.1, 0.32, 0.014, 0x232b2d)
    p('gunMetal', 0, 0.132, 0.09, 0.066, 0.028, 0.24, 0.01, 0x1c2325)
    p('gunWood', 0, 0.026, -0.19, 0.08, 0.11, 0.24, 0.016, 0x5a4030, -0.1)
    p('gunMetal', 0, 0.015, -0.315, 0.086, 0.125, 0.028, 0.01, 0x1c2325)
    p('gunWood', 0, -0.035, -0.025, 0.056, 0.145, 0.072, 0.014, 0x64452f, 0.26)
    p('gunMetal', 0, -0.05, 0.14, 0.058, 0.19, 0.09, 0.014, 0x232b2d, -0.28)
    p('gunWood', 0, 0.078, 0.32, 0.074, 0.072, 0.25, 0.014, 0x64452f)
    p('gunMetal', 0, 0.124, 0.35, 0.032, 0.034, 0.21, 0.008, 0x1c2325)
    p('gunSteel', 0, 0.088, 0.47, 0.028, 0.032, 0.2, 0.008, 0x39464a)
    p('gunMetal', 0, 0.12, 0.54, 0.026, 0.074, 0.03, 0.007, 0x1c2325)
    p('gunMetal', 0, 0.088, 0.585, 0.036, 0.044, 0.05, 0.009, 0x1c2325)
    this.finishGun(g, batches)
    g.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = false
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    return g
  }

  private assetDone() {
    if (--this.pending <= 0) this.readyResolve()
  }

  // Replace the box stand-in parts of a first-person weapon with a loaded
  // mesh, keeping the shared muzzle and freeing the stand-in geometry.
  private swapViewWeapon(v: ViewWeapon, mesh: T.Object3D) {
    for (const c of [...v.group.children]) {
      if (c === this.muzzle) continue
      v.group.remove(c)
      c.traverse((o) => {
        if (o instanceof T.Mesh) o.geometry.dispose()
      })
    }
    v.group.add(mesh)
  }

  // Swap the box sniper for the Poly Haven bolt-action rifle, in first person
  // and in the hands of the marksman bots (including killcams).
  private loadRifle() {
    new GLTFLoader().load(
      'models/bolt_action_rifle_7_62/bolt_action_rifle_7_62_1k.gltf',
      (gltf) => {
        const view = this.prepareSniper(gltf.scene, 1.12, -0.33, -0.01)
        const v = this.viewWeapons.sniper!
        this.swapViewWeapon(v, view.group)
        if (view.bolt) v.bolt = view.bolt
        v.muzzle.copy(view.muzzle)
        // Third-person copy: the actor rig points its weapon along +Z, so the
        // view-space rifle is turned around and lifted onto the grip.
        const actor = this.prepareSniper(gltf.scene, 0.95, -0.33, 0.04)
        // The half turn sits under an identity holder: the actor drives the
        // template root's position and quaternion straight from the rig, so
        // the root frame must be the hold frame (+Z muzzle, +X the left).
        const holder = new T.Group()
        const flip = new T.Group()
        flip.rotation.y = Math.PI
        flip.add(actor.group)
        holder.add(flip)
        this.gunTemplates.sniper = holder
        this.gunHolds.sniper = SNIPER_ACTOR_HOLDS
        for (const a of this.players.values()) this.attachGun(a)
        this.assetDone()
      },
      undefined,
      () => {
        console.warn('Sniper rifle mesh did not load.')
        this.assetDone()
      },
    )
  }

  // VerzatileDev's Assault Rifle Mark1 FBX: two meshes (rifle and magazine),
  // world-space transforms baked into game space, photo diffuse maps turned
  // into standard materials. The magazine stays a separate group so the
  // reload can drop it.
  private prepareAssaultRifle(source: T.Object3D, scale: number, separateMag = true) {
    source.updateMatrixWorld(true)
    const bake = new T.Matrix4()
      .makeRotationY(Math.PI / 2)
      .multiply(new T.Matrix4().makeScale(scale, scale, scale))
      .multiply(new T.Matrix4().makeTranslation(-AK_SRC_ORIGIN.x, -AK_SRC_ORIGIN.y, -AK_SRC_ORIGIN.z))
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    const tuned = new Map<T.Material, T.MeshStandardMaterial>()
    const convert = (mat: T.Material) => {
      const hit = tuned.get(mat)
      if (hit) return hit
      const phong = mat as T.MeshPhongMaterial
      const map = phong.map ?? null
      // The wood photo maps the stock, handguards and pistol grip; the two
      // toaster photos are the dark, worn metal of the receiver and barrel.
      // (The FBX names every map "base_color_texture", so pick by material.)
      const wood = AK_WOOD_MATS.has(mat.name)
      if (map) {
        map.colorSpace = T.SRGBColorSpace
        map.anisotropy = aniso
      }
      const out = new T.MeshStandardMaterial({
        name: mat.name,
        map,
        color: wood ? 0xf4e9df : 0xcdd2d6,
        roughness: wood ? 0.62 : 0.44,
        metalness: wood ? 0 : 0.7,
        envMapIntensity: wood ? 0.35 : 0.55,
      })
      tuned.set(mat, out)
      return out
    }
    const group = new T.Group()
    const mag = new T.Group()
    const step = new T.Matrix4()
    source.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const geo = o.geometry.clone()
      step.copy(bake).multiply(o.matrixWorld)
      geo.applyMatrix4(step)
      const mesh = new T.Mesh(
        geo,
        Array.isArray(o.material) ? o.material.map(convert) : convert(o.material),
      )
      mesh.castShadow = false
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      // Cylinder014 is the curved box magazine; it lives in its own group.
      if (separateMag && /Cylinder014/i.test(o.name)) mag.add(mesh)
      else group.add(mesh)
    })
    if (separateMag) group.add(mag)
    return { group, mag, muzzle: new T.Vector3(0, 0.045, -AK_MUZZLE_AHEAD * scale) }
  }

  // Swap the box AK for the VerzatileDev mesh in first person and in the
  // hands of the rifle bots. On failure the box AK stays in place.
  private loadAssaultRifle() {
    // FBXLoader is the one heavy addon, so it loads as its own chunk and the
    // main bundle stays lean. Any failure keeps the box AK in place.
    const fail = () => {
      console.warn('Assault rifle mesh did not load; keeping the box rifle.')
      this.assetDone()
    }
    import('three/addons/loaders/FBXLoader.js')
      .then(({ FBXLoader }) => {
        new FBXLoader().load(
          'models/assault_rifle/VerzatileAK.fbx',
          (fbx) => {
            const view = this.prepareAssaultRifle(fbx, AK_VIEW_SCALE)
            const v = this.viewWeapons.rifle!
            this.swapViewWeapon(v, view.group)
            v.mag = view.mag
            v.magRest.set(0, 0, 0)
            v.magHand.copy(AK_MAG_L.pos)
            v.magDir.copy(AK_MAG_L.dir)
            v.magPalm.copy(AK_MAG_L.palm)
            v.right = AK_GRIP_R
            v.left = AK_FOREND_L
            v.aimPos.copy(AK_AIM_POS)
            v.aimQ.identity()
            v.muzzle.copy(view.muzzle)
            // Third-person copy: right-hand grip at the origin, muzzle on +Z.
            const actor = this.prepareAssaultRifle(fbx, AK_ACTOR_SCALE, false)
            // The source meshes and Phong materials only fed the two converted
            // copies; release them (the diffuse maps are shared, so they stay).
            fbx.traverse((o) => {
              if (!(o instanceof T.Mesh)) return
              o.geometry.dispose()
              for (const m of Array.isArray(o.material) ? o.material : [o.material]) m?.dispose()
            })
            actor.group.position.copy(AK_GRIP_R.pos).multiplyScalar(-AK_ACTOR_K)
            // The half turn sits under an identity holder: the actor drives the
            // template root's position and quaternion straight from the rig, so
            // the root frame must be the hold frame (+Z muzzle, +X the left).
            const holder = new T.Group()
            const flip = new T.Group()
            flip.rotation.y = Math.PI
            flip.add(actor.group)
            holder.add(flip)
            this.gunTemplates.rifle = holder
            this.gunHolds.rifle = AK_ACTOR_HOLDS
            for (const a of this.players.values()) {
              if (a.gunKind !== 'rifle') continue
              if (a.gun) {
                a.body.remove(a.gun)
                a.gun = null
              }
              this.attachGun(a)
            }
            this.assetDone()
          },
          undefined,
          fail,
        )
      })
      .catch(fail)
  }

  // Box stand-in shown only while the body mesh loads (or if it fails).
  private buildStandIn(g: T.Group) {
    const part = this.part.bind(this, g)
    part(0, 1.04, 0, 0.58, 0.52, 0.32, 0x3f6563)
    part(0, 1.47, 0, 0.36, 0.35, 0.33, 0xb79b7a)
    part(0, 1.66, 0, 0.43, 0.14, 0.4, 0x3a5350)
    for (const side of [-1, 1]) {
      part(side * 0.16, 0.49, 0, 0.23, 0.72, 0.25, 0x535c50)
      part(side * 0.37, 0.93, -0.1, 0.2, 0.6, 0.22, 0x4c6b5c)
    }
    part(0.22, 0.98, -0.45, 0.07, 0.08, 0.6, 0x283236)
  }

  private attachBody(a: ActorVisual) {
    if (!this.bodySource || a.rig) return
    const model = cloneSkeleton(this.bodySource)
    let rig: BodyRig
    try {
      rig = new BodyRig(model)
    } catch (err) {
      model.traverse((o) => {
        if (o instanceof T.SkinnedMesh) o.skeleton.dispose()
      })
      console.warn('Body rig cannot drive this body; keeping the box stand-ins.', err)
      return
    }
    const mat = this.bodyMaterial(BODY_TINTS[a.id] ?? BODY_BASE_TINT)
    a.mat = mat
    model.traverse((o) => {
      if (o instanceof T.SkinnedMesh) {
        o.material = mat
        o.castShadow = false
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    // The asset faces +Z; the game's forward is -Z.
    a.body.rotation.y = Math.PI
    a.body.scale.setScalar(BODY_SCALE)
    a.body.add(model)
    a.rig = rig
    this.attachGun(a)
    if (a.fallback) {
      a.tilt.remove(a.fallback)
      a.fallback.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose()
          ;(o.material as T.Material).dispose()
        }
      })
      a.fallback = null
    }
  }

  // Attach the actor's weapon template once both the body and the weapon
  // mesh are loaded, whichever arrives last.
  private attachGun(a: ActorVisual) {
    if (a.gun || a.gunKind === 'none' || !a.rig) return
    const template = this.gunTemplates[a.gunKind]
    if (!template) return
    a.gun = template.clone(true)
    a.body.add(a.gun)
  }

  // Keep the gun in a third-person actor's hands in step with its weapon, so
  // the body seen in a killcam never carries the weapon of an earlier death.
  private setActorGun(a: ActorVisual, weapon: Weapon) {
    const kind = weapon === 'sniper' ? 'sniper' : weapon === 'sword' ? 'none' : 'rifle'
    if (a.gunKind === kind) return
    a.gunKind = kind
    if (a.gun) {
      a.body.remove(a.gun)
      a.gun = null
    }
    this.attachGun(a)
  }

  // Rig geometry, gun meshes and their materials are shared, so they stay.
  private removeActor(a: ActorVisual) {
    this.scene.remove(a.root, a.shadow)
    // cloneSkeleton gives every actor its own skeleton (and bone texture).
    a.body.traverse((o) => {
      if (o instanceof T.SkinnedMesh) o.skeleton.dispose()
    })
    a.mat?.dispose()
    a.shadow.geometry.dispose()
    ;(a.shadow.material as T.Material).dispose()
    if (a.fallback) {
      a.fallback.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose()
          ;(o.material as T.Material).dispose()
        }
      })
      a.fallback = null
    }
  }

  actor(p: Player) {
    const root = new T.Group(),
      tilt = new T.Group(),
      body = new T.Group(),
      fallback = new T.Group()
    root.add(tilt)
    tilt.add(body, fallback)
    this.buildStandIn(fallback)
    const shadow = new T.Mesh(
      new T.CircleGeometry(0.52, 20),
      new T.MeshBasicMaterial({
        color: 0x343730,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    this.scene.add(shadow, root)
    let hash = 2166136261
    for (let i = 0; i < p.id.length; i++) hash = Math.imul(hash ^ p.id.charCodeAt(i), 16777619)
    const a: ActorVisual = {
      id: p.id,
      root,
      tilt,
      body,
      rig: null,
      gun: null,
      gunKind: p.weapon === 'sniper' ? 'sniper' : p.weapon === 'sword' ? 'none' : 'rifle',
      mat: null,
      fallback,
      shadow,
      stride: (hash % 628) / 100,
      aim: 0,
      hit: 0,
      dead: false,
      death: 0,
      seed: ((hash >>> 8) % 1000) / 100,
      lastTime: this.time,
    }
    this.players.set(p.id, a)
    if (this.bodySource) this.attachBody(a)
    return a
  }

  updatePlayers(players: Player[], localId: string) {
    const seen = new Set<string>()
    for (const p of players) {
      seen.add(p.id)
      if (p.id === localId) {
        // The watched player never shows a body. Keep a built actor and hide
        // it instead of deleting it, so switching who is watched (killcam,
        // then back to your own eyes) never rebuilds a body mid-fight.
        const own = this.players.get(p.id)
        if (own) {
          own.root.visible = false
          own.shadow.visible = false
        }
        continue
      }
      const a = this.players.get(p.id) ?? this.actor(p)
      a.root.visible = true
      this.setActorGun(a, p.weapon)
      const alive = p.health > 0
      const now = this.time
      const dt = Math.max(0, Math.min(0.05, now - a.lastTime))
      a.lastTime = now
      if (alive) {
        if (a.dead) {
          a.dead = false
          a.death = 0
          a.hit = 0
        }
      } else if (!a.dead) {
        a.dead = true
        a.death = 0
        a.hit = 1
      }
      a.root.position.set(p.x, p.y, p.z)
      a.root.rotation.y = p.yaw
      a.shadow.visible = alive
      a.shadow.position.set(p.x, 0.018, p.z)
      a.shadow.scale.setScalar(1 + Math.max(0, p.y) * 0.1)
      a.hit = Math.max(0, a.hit - dt * 5)
      const speed = Math.hypot(p.vx, p.vz)
      if (a.dead) {
        // Collapse backwards onto the dust and stay there until respawn.
        a.death = Math.min(1, a.death + dt / 0.42)
        const t = a.death,
          e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        a.tilt.rotation.x = e * 1.48
        a.tilt.position.y = -0.1 * e
        a.tilt.position.z = 0.2 * e
        a.aim += (0 - a.aim) * Math.min(1, dt * 12)
      } else {
        a.tilt.rotation.x = 0
        a.tilt.position.y = 0
        a.tilt.position.z = 0
        if (p.grounded && speed > 0.35) a.stride += dt * (2.2 + speed * 1.05)
        const want = p.aim && p.weapon === 'rifle' ? 1 : 0
        a.aim += (want - a.aim) * (1 - Math.exp(-dt * (want ? 10 : 7)))
      }
      if (a.rig) {
        a.rig.pose({
          time: now,
          seed: a.seed,
          speed: a.dead ? 0 : speed,
          grounded: p.grounded,
          stride: a.stride,
          aim: a.aim,
          pitch: p.pitch,
          hit: a.hit,
          dead: a.dead,
          gun: a.gunKind === 'none' ? null : this.gunHolds[a.gunKind] ?? null,
        })
        if (a.gun) {
          a.gun.position.copy(a.rig.grip)
          a.gun.quaternion.copy(a.rig.gunQ)
        }
      }
    }
    for (const [id, a] of this.players)
      if (!seen.has(id)) {
        this.removeActor(a)
        this.players.delete(id)
      }
  }

  shot(weapon: Weapon, stickYaw = 0, hit = false) {
    if (weapon === 'rifle') {
      this.kick = Math.min(0.12, this.kick + 0.065)
      this.flashTime = 0.05
      this.muzzle.visible = true
      this.muzzleLight.intensity = 11
    } else if (weapon === 'sniper') {
      this.kick = Math.min(0.24, this.kick + 0.19)
      this.flashTime = 0.07
      this.muzzle.visible = true
      this.muzzleLight.intensity = 20
      this.boltT = 0
    } else {
      this.swingT = 0
      this.swingYaw = stickYaw
      this.lungePulse = hit ? 1 : 0.5
    }
  }

  private release(e: Effect) {
    this.scene.remove(e.mesh)
    if (e.shared) return
    if (e.sprite) {
      ;((e.mesh as T.Sprite).material as T.Material).dispose()
      return
    }
    const m = e.mesh as T.Mesh
    m.geometry?.dispose()
    const mat = m.material as T.Material | T.Material[] | undefined
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
    else mat?.dispose()
  }

  event(e: GameEvent, localId: string) {
    if (e.type === 'shot' && e.hit) {
      const v = this.players.get(e.hit)
      if (v) v.hit = 1
    }
    if (e.type !== 'shot') return
    const big = e.weapon === 'sniper'
    if (e.id !== localId && (e.weapon === 'rifle' || big)) {
      const points = [new T.Vector3(e.from.x, e.from.y - 0.16, e.from.z), new T.Vector3(e.to.x, e.to.y, e.to.z)]
      const line = new T.Line(
        new T.BufferGeometry().setFromPoints(points),
        new T.LineBasicMaterial({
          color: big ? new T.Color(3.3, 2.7, 1.9) : new T.Color(2.2, 1.6, 0.85),
          transparent: true,
          opacity: big ? 0.95 : 0.85,
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      )
      this.scene.add(line)
      const life = big ? 0.15 : 0.07
      this.effects.push({ mesh: line, life, maxLife: life })
    }
    if (e.weapon !== 'sword' || e.hit) {
      const puff = new T.Sprite(
        new T.SpriteMaterial({
          map: this.effectTex.glow,
          color: e.parry ? 0xcfe6ff : e.hit ? 0xdfa47a : 0xe9d9bc,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      )
      puff.position.set(e.to.x, e.to.y, e.to.z)
      const s0 = (big ? 0.2 : 0.14) + Math.random() * 0.08
      puff.scale.setScalar(s0)
      this.scene.add(puff)
      const life = big ? 0.32 : 0.24
      this.effects.push({ mesh: puff, life, maxLife: life, grow: 2.2, scale0: s0, sprite: true })
      // A warded hit throws a bright spray of steel sparks.
      const sparks = (big ? (e.hit ? 9 : 5) : e.hit ? 5 : 3) + (e.parry ? 6 : 0)
      for (let n = 0; n < sparks; n++) {
        const mesh = new T.Mesh(this.sparkGeo, this.sparkMats[e.parry ? 2 : e.hit ? 1 : 0])
        mesh.position.set(e.to.x, e.to.y, e.to.z)
        mesh.scale.setScalar(0.55 + Math.random() * 0.8)
        mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3)
        this.scene.add(mesh)
        this.effects.push({
          mesh,
          life: 0.28 + Math.random() * 0.2,
          maxLife: 0.45,
          shared: true,
          velocity: new T.Vector3((Math.random() - 0.5) * 3.4, Math.random() * 3.2, (Math.random() - 0.5) * 3.4),
          spin: new T.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, 0),
        })
      }
    }
  }

  // Sword pose at `t` seconds after the swing began. Fills the hilt position
  // and rotation; the blade bends toward the sticky target when there is one.
  private swordSwingPose(t: number, pos: T.Vector3, quat: T.Quaternion) {
    const keys = SWORD_SWING
    const last = keys[keys.length - 1]
    if (t >= last.t) {
      pos.set(...keys[0].pos)
      quat.copy(bladeQuat(new T.Vector3(...keys[0].dir), keys[0].roll))
      return
    }
    let i = 0
    while (i < keys.length - 2 && t > keys[i + 1].t) i++
    const a = keys[i],
      b = keys[i + 1]
    const u = easeCurve(span(t, a.t, b.t))
    pos.set(
      blend(a.pos[0], b.pos[0], u),
      blend(a.pos[1], b.pos[1], u),
      blend(a.pos[2], b.pos[2], u),
    )
    quat
      .copy(bladeQuat(new T.Vector3(...a.dir), a.roll))
      .slerp(bladeQuat(new T.Vector3(...b.dir), b.roll), u)
    const env = Math.sin(Math.PI * span(t, 0.06, 0.36))
    if (env > 0 && this.swingYaw) {
      quat.premultiply(
        new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), this.swingYaw * 0.6 * env),
      )
      pos.x += -Math.sin(this.swingYaw) * 0.16 * env
      pos.z += -Math.cos(this.swingYaw) * 0.05 * env
    }
  }

  // First-person rig: weapon pose, reload and swing animation, rigged arms.
  private poseView(dt: number, local: Player, look: { yaw: number; pitch: number; aim: boolean }) {
    const alive = local.health > 0
    if (this.viewWeapon !== local.weapon) {
      this.viewWeapon = local.weapon
      this.switchT = 0.28
    }
    const w = this.viewWeapons[this.viewWeapon]!
    this.viewClock += dt
    this.switchT = Math.max(0, this.switchT - dt)
    if (this.swingT < 9) this.swingT += dt
    if (this.boltT < 9) this.boltT += dt
    const wantAim = look.aim && (this.viewWeapon === 'rifle' || this.viewWeapon === 'sniper')
    this.aim += (Number(wantAim) - this.aim) * (1 - Math.exp(-dt * (wantAim ? 15 : 11)))
    const aimK = easeCurve(this.aim)

    // Mouse lag: the weapon trails behind quick turns and settles back.
    if (!this.viewHasLook) {
      this.lastLookYaw = look.yaw
      this.lastLookPitch = look.pitch
      this.viewHasLook = true
    }
    let dy = look.yaw - this.lastLookYaw
    dy = ((((dy + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI
    const dp = look.pitch - this.lastLookPitch
    this.lastLookYaw = look.yaw
    this.lastLookPitch = look.pitch
    const follow = 1 - Math.exp(-dt * 9)
    this.swayX += (clamp(dy * 1.1, -0.045, 0.045) - this.swayX) * follow
    this.swayY += (clamp(-dp * 1.1, -0.04, 0.04) - this.swayY) * follow

    const scoped = this.scoped
    const show = alive && !scoped
    for (const [key, view] of Object.entries(this.viewWeapons) as [Weapon, ViewWeapon][])
      view.group.visible = show && key === this.viewWeapon
    if (this.arms) this.arms.group.visible = show

    const pos = new T.Vector3()
    const quat = new T.Quaternion()
    if (this.viewWeapon === 'sword') {
      this.swordSwingPose(this.swingT, pos, quat)
    } else {
      pos.copy(w.hipPos).lerp(w.aimPos, aimK)
      quat.copy(w.hipQ).slerp(w.aimQ, aimK)
    }

    // Bob, breathing, landing, mouse lag and switch-in all push the same rig.
    const bobK = 1 - 0.72 * aimK
    const lower = this.switchT > 0 ? easeCurve(this.switchT / 0.28) : 0
    pos.x += Math.cos(this.bob) * 0.0085 * bobK + this.swayX * (1 - 0.55 * aimK)
    pos.y +=
      -Math.abs(Math.sin(this.bob)) * 0.009 * bobK +
      Math.sin(this.viewClock * 1.35) * 0.0024 * bobK -
      this.landing * 0.6 +
      this.swayY * (1 - 0.55 * aimK) -
      lower * 0.34
    pos.z += this.kick + lower * 0.05
    quat.premultiply(
      new T.Quaternion().setFromEuler(
        new T.Euler(
          this.kick * 0.55 + this.swayY * 1.5 + lower * 0.6,
          -this.swayX * 1.5,
          -this.swayX * 0.55 - lower * 0.3,
        ),
      ),
    )

    // Reload: cant the gun, drop the magazine, and let the left hand work it.
    let magHandView: T.Vector3 | null = null
    let hold = 0
    if (this.viewWeapon !== 'sword' && local.reloadUntil > 0) {
      const r = clamp(this.reload, 0, 1)
      const cant = easeCurve(span(r, 0.03, 0.15) * (1 - span(r, 0.86, 1)))
      // Lift the weapon into view, turned so the magazine well faces the left hand.
      pos.x -= 0.09 * cant
      pos.y += 0.115 * cant
      pos.z += 0.06 * cant
      quat.premultiply(
        new T.Quaternion().setFromEuler(new T.Euler(0.16 * cant, 0.2 * cant, 0.5 * cant)),
      )
      if (w.mag) {
        // Out 0.15-0.33, carried off 0.33-0.44, fresh one up 0.56-0.62, in 0.62-0.78, seat 0.78-0.86.
        let off = 0
        if (r > 0.15 && r < 0.33) off = -easeCurve(span(r, 0.15, 0.33)) * 0.18
        else if (r >= 0.33 && r < 0.44) off = -0.18 - easeCurve(span(r, 0.33, 0.44)) * 0.5
        else if (r >= 0.44 && r < 0.56) off = -0.68
        else if (r >= 0.56 && r < 0.62) off = -0.68 + easeCurve(span(r, 0.56, 0.62)) * 0.5
        else if (r >= 0.62 && r < 0.78) {
          const u = span(r, 0.62, 0.78)
          off = -0.18 + easeCurve(u) * 0.18 + Math.sin(u * Math.PI) * 0.02
        } else if (r >= 0.78 && r < 0.86) off = Math.sin(span(r, 0.78, 0.86) * Math.PI) * 0.012
        w.mag.position.set(w.magRest.x, w.magRest.y + off, w.magRest.z)
        magHandView = new T.Vector3(w.magRest.x, w.magRest.y + off, w.magRest.z)
          .add(w.magHand)
          .applyQuaternion(quat)
          .add(pos)
        hold = span(r, 0.05, 0.14) * (1 - span(r, 0.84, 0.97))
      }
    }

    // Sniper bolt: after each shot the handle lifts, the bolt draws back,
    // feeds forward and locks, beat for beat with the bolt-action sound. Only
    // rigid parts move, so the weapon mesh itself can never distort.
    if (w.bolt) {
      const cycle = WEAPONS.sniper.interval
      const rest = this.viewWeapon !== 'sniper' || local.reloadUntil > 0 || this.boltT >= cycle
      const ph = rest ? 1 : clamp(this.boltT / cycle, 0, 1)
      const lift = easeCurve(span(ph, 0.12, 0.19))
      const draw = easeCurve(span(ph, 0.24, 0.42))
      const push = easeCurve(span(ph, 0.56, 0.72))
      const lock = easeCurve(span(ph, 0.8, 0.9))
      const back = (draw - push) * w.bolt.travel
      w.bolt.body.position.x = w.bolt.baseBodyX - back
      w.bolt.handle.position.x = w.bolt.baseHandleX - back
      w.bolt.handle.rotation.x = -lift * (1 - lock) * w.bolt.lift
    }

    // Final weapon transform; both hand holds come from its local anchors.
    w.group.position.copy(pos)
    w.group.quaternion.copy(quat)
    const toView = (localP: T.Vector3) => localP.clone().applyQuaternion(quat).add(pos)
    const dirView = (localD: T.Vector3) => localD.clone().applyQuaternion(quat)
    const rightView = toView(w.right.pos)
    const leftView = toView(w.left.pos)
    if (magHandView) leftView.lerp(magHandView, hold)
    const fingersLeft = dirView(w.left.dir)
    const palmLeft = dirView(w.left.palm)
    if (hold > 0) {
      fingersLeft.lerp(dirView(w.magDir), hold).normalize()
      palmLeft.lerp(dirView(w.magPalm), hold).normalize()
    }

    if (this.muzzleOwner !== w.group) {
      w.group.add(this.muzzle)
      this.muzzleOwner = w.group
    }
    this.muzzle.position.copy(w.muzzle)
    this.muzzle.scale.setScalar(this.viewWeapon === 'sniper' ? 1.45 : 1)
    if (this.viewWeapon === 'sword') this.muzzle.visible = false

    if (this.arms && show)
      this.arms.pose({
        right: rightView,
        left: leftView,
        fingersRight: dirView(w.right.dir),
        palmRight: dirView(w.right.palm),
        fingersLeft,
        palmLeft,
        gripLeft: 1,
        gripRight: 1,
      })
  }

  /** True while the first-person view looks through the sniper scope. */
  get scoped() {
    return this.viewWeapon === 'sniper' && this.aim > 0.55
  }

  /**
   * Reset the first-person rig for a new viewer (killcam), with no draw-in.
   * `aim` seeds the shoulder/scope blend so an already-scoped killer starts scoped.
   */
  viewAs(weapon: Weapon, aim = 0) {
    this.viewWeapon = weapon
    this.switchT = 0
    this.swingT = 99
    this.swingYaw = 0
    this.boltT = 99
    this.lungePulse = 0
    this.kick = 0
    this.reload = 0
    this.aim = weapon === 'sword' ? 0 : Math.max(0, Math.min(1, aim))
    this.swayX = 0
    this.swayY = 0
    this.viewHasLook = false
  }

  render(
    dt: number,
    local?: Player,
    look?: { yaw: number; pitch: number; aim: boolean },
    idle = false,
  ) {
    this.time += dt
    for (let n = this.effects.length - 1; n >= 0; n--) {
      const e = this.effects[n]
      e.life -= dt
      if (e.velocity) {
        e.velocity.y -= 10 * dt
        e.mesh.position.addScaledVector(e.velocity, dt)
      }
      if (e.spin) {
        e.mesh.rotation.x += e.spin.x * dt
        e.mesh.rotation.y += e.spin.y * dt
      }
      if (e.grow && e.scale0) {
        const t = 1 - Math.max(0, e.life) / e.maxLife
        e.mesh.scale.setScalar(e.scale0 * (1 + e.grow * t))
        ;((e.mesh as T.Sprite).material as T.SpriteMaterial).opacity = 0.5 * (1 - t)
      }
      if (e.life <= 0) {
        this.release(e)
        this.effects.splice(n, 1)
      }
    }
    this.kick *= Math.exp(-dt * 19)
    this.lungePulse *= Math.exp(-dt * 8)
    this.flashTime = Math.max(0, this.flashTime - dt)
    if (this.flashTime <= 0) this.muzzle.visible = false
    this.muzzleLight.intensity *= Math.exp(-dt * 26)
    this.motes.rotation.y += dt * 0.008
    this.motes.position.y = Math.sin(this.time * 0.17) * 0.22
    if (!local) {
      const a = Math.sin(this.time * 0.045) * 0.08
      this.camera.position.set(33 + Math.sin(a) * 4, 21.5, 42)
      this.camera.lookAt(-2, 2.2, -2)
      this.camera.fov = 58
      this.camera.updateProjectionMatrix()
    } else if (look) {
      const speed = Math.hypot(local.vx, local.vz)
      this.bob += dt * speed * 1.5
      if (!this.wasGrounded && local.grounded) this.landing = 0.055
      this.wasGrounded = local.grounded
      this.landing *= Math.exp(-dt * 14)
      this.poseView(dt, local, look)
      this.camera.position.set(
        local.x,
        local.y +
          EYE -
          this.landing +
          (local.grounded ? Math.sin(this.bob * 2) * 0.012 : 0),
        local.z,
      )
      const recoil =
        local.weapon === 'rifle' ? spray(Math.max(0, local.shot - 1), look.aim) : { pitch: 0, yaw: 0 }
      const swing =
        this.viewWeapon === 'sword' && this.swingT < 0.42
          ? Math.sin(Math.PI * (this.swingT / 0.42)) * -0.022 * Math.sign(this.swingYaw || 0)
          : 0
      this.camera.rotation.order = 'YXZ'
      this.camera.rotation.set(
        look.pitch + this.kick * (local.weapon === 'sniper' ? 0.2 : 0.24) + recoil.pitch,
        look.yaw + recoil.yaw,
        swing,
      )
      const zoom = this.viewWeapon === 'sniper' ? easeCurve(this.aim) : 0
      this.camera.fov =
        (this.fov - this.aim * (this.viewWeapon === 'rifle' ? 18 : 0)) * (1 - 0.72 * zoom) +
        Math.max(0, speed - 8) * 0.35 +
        this.lungePulse * 4.5
      this.camera.updateProjectionMatrix()
    }
    this.camera.updateMatrixWorld()
    this.clothSun.value.copy(SUN_DIR).transformDirection(this.camera.matrixWorldInverse)
    this.composer.render()
    if (local && look && !idle) {
      this.renderer.autoClear = false
      this.renderer.clearDepth()
      this.renderer.render(this.viewScene, this.viewCamera)
      this.renderer.autoClear = true
    }
    if (!this.frozen) {
      this.renderer.shadowMap.autoUpdate = false
      this.frozen = true
    }
  }
}
