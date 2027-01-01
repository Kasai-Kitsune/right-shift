// Seeded procedural textures: surface albedo/normal/roughness sets, an HDRI
// equirect sky, paint decals, grime overlays and effect sprites. Everything is
// generated once at startup so the build stays asset-free.
import * as T from 'three'

const TAU = Math.PI * 2

export type SurfaceKind =
  | 'floor'
  | 'stone'
  | 'trim'
  | 'teal'
  | 'wood'
  | 'dark'
  | 'rock'
  | 'sand'
  | 'fabric'
  | 'foliage'

export const PALETTE_HEX: Record<SurfaceKind, number> = {
  floor: 0xccb590,
  stone: 0xcbb08b,
  trim: 0xecd8b2,
  teal: 0x44716d,
  wood: 0x9c7d55,
  dark: 0x303f42,
  rock: 0xb6a78e,
  sand: 0xc2ad8d,
  fabric: 0xd1af78,
  foliage: 0x667c50,
}

export const SUN_DIR = new T.Vector3(-28, 46, 23).normalize()
export const HORIZON_HEX = 0xead7b8

export function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix3 = (a: number[], b: number[], t: number): number[] => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
]

function hash2(ix: number, iy: number, seed: number) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

// Tileable value noise with independent x/y periods.
function tnoise(x: number, y: number, px: number, py: number, seed: number) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const fx = x - x0,
    fy = y - y0
  const sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy)
  const ix0 = ((x0 % px) + px) % px,
    iy0 = ((y0 % py) + py) % py
  const ix1 = (ix0 + 1) % px,
    iy1 = (iy0 + 1) % py
  const a = hash2(ix0, iy0, seed),
    b = hash2(ix1, iy0, seed),
    c = hash2(ix0, iy1, seed),
    d = hash2(ix1, iy1, seed)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

function fbm(u: number, v: number, freq: number, oct: number, seed: number, gain = 0.5) {
  let amp = 1,
    sum = 0,
    nrm = 0,
    f = freq
  for (let o = 0; o < oct; o++) {
    sum += amp * tnoise(u * f, v * f, f, f, seed + o * 131)
    nrm += amp
    amp *= gain
    f *= 2
  }
  return sum / nrm
}

function fbmFree(x: number, y: number, oct: number, seed: number, gain = 0.5) {
  let amp = 1,
    sum = 0,
    nrm = 0
  for (let o = 0; o < oct; o++) {
    const f = 1 << o
    sum += amp * tnoise(x * f, y * f, 1 << 20, 1 << 20, seed + o * 17)
    nrm += amp
    amp *= gain
  }
  return sum / nrm
}

function hexRgb(hex: number): number[] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
}

type Texel = { c: number[]; h: number; ro: number }

function sampleSurface(kind: SurfaceKind, u: number, v: number): Texel {
  const P = hexRgb(PALETTE_HEX[kind])
  let col = [0, 0, 0]
  let h = 0.5,
    ro = 0.9
  switch (kind) {
    case 'floor': {
      const su = u * 2,
        sv = v * 2
      const fu = su - Math.floor(su),
        fv = sv - Math.floor(sv)
      const d = Math.min(fu, 1 - fu, fv, 1 - fv)
      const joint = 1 - smooth(0.007, 0.022, d)
      const bevel = smooth(0.01, 0.055, d)
      const slab = Math.floor(su) + Math.floor(sv) * 2
      const tone = 0.93 + hash2(slab, 7, 91) * 0.12
      const big = fbm(u, v, 3, 4, 11)
      const mid = fbm(u, v, 9, 3, 23)
      const fine = tnoise(u * 110, v * 110, 110, 110, 5)
      const cr = fbm(u + 0.13, v + 0.37, 5, 4, 41)
      const crack = (1 - smooth(0, 0.011, Math.abs(cr - 0.5))) * smooth(0.35, 0.6, fbm(u, v, 2, 2, 43))
      const pit = smooth(0.82, 0.92, tnoise(u * 48, v * 48, 48, 48, 77))
      const wear = smooth(0.45, 0.8, fbm(u, v, 2, 3, 53))
      let sh = tone * (0.87 + big * 0.15 + (mid - 0.5) * 0.09 + (fine - 0.5) * 0.055)
      sh *= 1 - joint * 0.42 - crack * 0.3 - pit * 0.12
      col = [P[0] * sh * (1 + wear * 0.05), P[1] * sh * (1 + wear * 0.025), P[2] * sh * (1 - wear * 0.03)]
      const stain = smooth(0.58, 0.92, fbm(u + 0.5, v + 0.2, 2.2, 3, 61))
      col = mix3(col, col.map((c) => c * 0.84), stain * 0.45)
      h = 0.55 + (mid - 0.5) * 0.22 + (fine - 0.5) * 0.14 - joint * 0.5 - crack * 0.34 - pit * 0.16 + bevel * 0.14
      ro = 0.9 + (mid - 0.5) * 0.09 - wear * 0.08 + stain * 0.05
      break
    }
    case 'stone': {
      const big = fbm(u, v, 2, 3, 101)
      const mid = fbm(u, v, 6, 4, 102)
      const fine = tnoise(u * 84, v * 84, 84, 84, 103)
      const streak = tnoise(u * 22, v * 2, 22, 2, 104) * 0.6 + tnoise(u * 44, v * 3, 44, 3, 105) * 0.4
      const patch = smooth(0.5, 0.8, fbm(u, v, 2, 2, 106))
      const stain = Math.max(0, streak - 0.42) * patch * 1.5
      const pit = smooth(0.83, 0.93, tnoise(u * 44, v * 44, 44, 44, 107))
      const sh = 0.92 + (big - 0.5) * 0.14 + (mid - 0.5) * 0.12 + (fine - 0.5) * 0.05
      col = [P[0] * sh * (1 + stain * 0.1 - pit * 0.15), P[1] * sh * (1 - stain * 0.04 - pit * 0.15), P[2] * sh * (1 - stain * 0.16 - pit * 0.13)]
      h = 0.5 + (mid - 0.5) * 0.34 + (fine - 0.5) * 0.16 - pit * 0.22
      ro = 0.93 - (big - 0.5) * 0.09 + (fine - 0.5) * 0.05
      break
    }
    case 'trim': {
      const big = fbm(u, v, 2, 3, 201)
      const mid = fbm(u, v, 6, 3, 202)
      const fine = tnoise(u * 96, v * 96, 96, 96, 203)
      const veinN = fbm(u + 0.31, v + 0.17, 3, 4, 204)
      const vein =
        (1 - smooth(0, 0.011, Math.abs(veinN - 0.5))) * smooth(0.5, 0.75, fbm(u, v, 2, 2, 206))
      const chip = smooth(0.68, 0.8, fbm(u, v, 7, 3, 205)) * 0.8
      const sh = 0.95 + (big - 0.5) * 0.09 + (mid - 0.5) * 0.08 + (fine - 0.5) * 0.035 - chip * 0.12 - vein * 0.12
      col = [P[0] * sh, P[1] * sh * (1 - vein * 0.03), P[2] * sh * (1 - vein * 0.08)]
      h = 0.55 + (mid - 0.5) * 0.24 + (fine - 0.5) * 0.12 - chip * 0.34 - vein * 0.24
      ro = 0.82 + (mid - 0.5) * 0.1 + chip * 0.1
      break
    }
    case 'teal': {
      const big = fbm(u, v, 2, 3, 301)
      const mid = fbm(u, v, 6, 4, 302)
      const fine = tnoise(u * 90, v * 90, 90, 90, 303)
      const fade = smooth(0.42, 0.82, big)
      const sh = 0.88 + (mid - 0.5) * 0.18 + (fine - 0.5) * 0.06
      col = [P[0] * sh, P[1] * sh, P[2] * sh]
      col = mix3(col, [0.58, 0.67, 0.64], fade * 0.34)
      // Rust gathers in stretched vertical blooms (small u period, long v period).
      const n = 0.46 * tnoise(u * 14, v * 4, 14, 4, 305) + 0.4 * fbm(u, v, 5, 3, 309) + 0.25 * (fine - 0.5)
      const halo = smooth(0.56, 0.64, n)
      const chip = smooth(0.64, 0.68, n)
      col = mix3(col, [0.42, 0.31, 0.24], halo * (1 - chip) * 0.3)
      col = mix3(col, [0.31, 0.24, 0.19], chip * 0.85)
      const streak = tnoise(u * 30, v * 2, 30, 2, 306)
      const trail = smooth(0.66, 0.9, streak) * smooth(0.42, 0.64, fbm(u, v, 3, 2, 307))
      col = mix3(col, [0.45, 0.31, 0.22], trail * 0.26)
      h = 0.56 + (mid - 0.5) * 0.2 - chip * 0.5 - halo * 0.06
      ro = 0.5 + (mid - 0.5) * 0.16 + chip * 0.4 + halo * 0.12
      break
    }
    case 'wood': {
      const pv = v * 5,
        pi = Math.floor(pv),
        pl = pv - pi
      const gap = 1 - smooth(0, 0.05, Math.min(pl, 1 - pl))
      const tone = 0.86 + hash2(pi, 3, 401) * 0.26
      const g1 = tnoise(u * 4, pl * 10, 4, 10, 402 + pi * 13)
      const g2 = tnoise(u * 18, pl * 22, 18, 22, 403 + pi * 29)
      const warp = fbm(u, v, 3, 3, 404)
      const knot = Math.exp(-((u - 0.34) ** 2 * 1400 + (pl - 0.42) ** 2 * 180)) + Math.exp(-((u - 0.72) ** 2 * 1600 + (pl - 0.6) ** 2 * 220)) * 0.7
      const sh = tone * (0.85 + g1 * 0.2 + (g2 - 0.5) * 0.14 + (warp - 0.5) * 0.08)
      col = [P[0] * sh * (1 + (warp - 0.5) * 0.12), P[1] * sh, P[2] * sh * (1 - (warp - 0.5) * 0.1)]
      col = mix3(col, [0.55, 0.51, 0.44], smooth(0.55, 0.82, fbm(u, v, 2, 3, 405)) * 0.22)
      col = mix3(col, [0.2, 0.13, 0.08], Math.min(1, knot) * 0.55)
      col = col.map((c, i) => c * (1 - gap * (i === 0 ? 0.55 : 0.62)))
      h = 0.55 + (g1 - 0.5) * 0.34 + (g2 - 0.5) * 0.2 - gap * 0.5 - Math.min(1, knot) * 0.15
      ro = 0.82 + (g1 - 0.5) * 0.14 + gap * 0.05
      break
    }
    case 'dark': {
      const big = fbm(u, v, 2, 3, 501)
      const mid = fbm(u, v, 7, 4, 502)
      const fine = tnoise(u * 96, v * 96, 96, 96, 503)
      const oil = smooth(0.5, 0.78, fbm(u, v, 2.5, 3, 504))
      const rust = smooth(0.68, 0.8, fbm(u, v, 9, 3, 505)) * 0.5
      const scr = smooth(0.74, 0.86, tnoise(u * 5 + v * 9, v * 42 - u * 6, 64, 64, 506)) * 0.35
      const sh = 0.9 + (mid - 0.5) * 0.24 + (fine - 0.5) * 0.1 + oil * 0.14 + scr * 0.5
      col = [P[0] * sh, P[1] * sh, P[2] * sh]
      col = mix3(col, [0.42, 0.27, 0.17], rust * 0.8)
      h = 0.55 + (mid - 0.5) * 0.2 + (fine - 0.5) * 0.12 - rust * 0.3
      ro = 0.48 + (mid - 0.5) * 0.22 + rust * 0.35 - oil * 0.12
      break
    }
    case 'rock': {
      const big = fbm(u, v, 2, 4, 601)
      const band = tnoise(u * 2, v * 11 + (big - 0.5) * 1.1, 2, 13, 602)
      const band2 = tnoise(u * 5, v * 22, 5, 22, 603)
      const fine = tnoise(u * 64, v * 64, 64, 64, 604)
      // Crisp horizontal strata seams every ~0.8 m of cliff face.
      const bp = v * 9 + (big - 0.5) * 0.9
      const fr = bp - Math.floor(bp)
      const seam = (1 - smooth(0, 0.05, Math.min(fr, 1 - fr))) * (0.55 + 0.45 * band2)
      const cn = fbm(u + 0.5, v + 0.2, 5, 4, 605)
      const crack =
        (1 - smooth(0, 0.007, Math.abs(cn - 0.5))) * smooth(0.5, 0.72, fbm(u, v, 3, 2, 607))
      const sh =
        0.86 + (big - 0.5) * 0.26 + (band - 0.5) * 0.22 + (band2 - 0.5) * 0.1 + (fine - 0.5) * 0.08 - crack * 0.26 - seam * 0.3
      col = [P[0] * sh * (1 + (big - 0.5) * 0.1), P[1] * sh, P[2] * sh * (1 - (big - 0.5) * 0.1)]
      h = 0.5 + (band - 0.5) * 0.42 + (band2 - 0.5) * 0.22 + (fine - 0.5) * 0.12 - crack * 0.45 - seam * 0.4
      ro = 0.94 + (band - 0.5) * 0.06
      break
    }
    case 'sand': {
      const big = fbm(u, v, 2, 3, 701)
      const rip = tnoise(u * 4 + fbm(u, v, 3, 2, 702) * 1.5, v * 16, 6, 17, 703)
      const fine = tnoise(u * 90, v * 90, 90, 90, 704)
      const peb = smooth(0.8, 0.9, tnoise(u * 44, v * 44, 44, 44, 705))
      const sh = 0.88 + (big - 0.5) * 0.16 + (rip - 0.5) * 0.14 + (fine - 0.5) * 0.07 - peb * 0.22
      col = [P[0] * sh, P[1] * sh, P[2] * sh * 0.95]
      h = 0.5 + (rip - 0.5) * 0.35 + (fine - 0.5) * 0.15 - peb * 0.3
      ro = 0.95
      break
    }
    case 'fabric': {
      const cu = u * 64,
        cv = v * 64
      const wu = Math.sin(u * TAU * 64) * 0.5 + 0.5
      const wv = Math.sin(v * TAU * 64) * 0.5 + 0.5
      const over = (Math.floor(cu) + Math.floor(cv)) & 1
      const weave = over ? wu * 0.62 + (1 - wv) * 0.38 : wv * 0.62 + (1 - wu) * 0.38
      const tn = tnoise(u * 96, v * 96, 96, 96, 801)
      const big = fbm(u, v, 2, 3, 802)
      const stain = smooth(0.5, 0.8, fbm(u, v, 3, 3, 803))
      const sh = 0.84 + weave * 0.14 + (big - 0.5) * 0.1 + (tn - 0.5) * 0.06 - stain * 0.18
      col = [P[0] * sh, P[1] * sh, P[2] * sh]
      h = 0.3 + weave * 0.5 + (tn - 0.5) * 0.15
      ro = 0.94
      break
    }
    case 'foliage': {
      const streak = tnoise(u * 28, v * 4, 28, 4, 901)
      const fine = tnoise(u * 64, v * 64, 64, 64, 902)
      const big = fbm(u, v, 2, 3, 903)
      const sh = 0.86 + (streak - 0.5) * 0.2 + (big - 0.5) * 0.16 + (fine - 0.5) * 0.05
      col = [P[0] * sh * (0.95 + streak * 0.14), P[1] * sh * (1 + (big - 0.5) * 0.1), P[2] * sh]
      h = 0.5 + (streak - 0.5) * 0.35 + (fine - 0.5) * 0.1
      ro = 0.74 + (streak - 0.5) * 0.1
      break
    }
  }
  return { c: col, h, ro }
}

export type SurfaceSet = {
  map: T.Texture
  normalMap: T.Texture
  roughnessMap: T.Texture
  tile: number
}

const TILE: Record<SurfaceKind, number> = {
  floor: 1.8,
  stone: 2.4,
  trim: 2,
  teal: 2.4,
  wood: 1.5,
  dark: 1.6,
  rock: 7,
  sand: 2.53,
  fabric: 0.5,
  foliage: 0.6,
}

const NORMAL_STRENGTH: Record<SurfaceKind, number> = {
  floor: 2.1,
  stone: 1.7,
  trim: 1.25,
  teal: 1.6,
  wood: 2.1,
  dark: 1.15,
  rock: 3.4,
  sand: 1.7,
  fabric: 1.5,
  foliage: 1.0,
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function canvasTexture(c: HTMLCanvasElement, srgb: boolean, aniso: number) {
  const tex = new T.CanvasTexture(c)
  tex.wrapS = T.RepeatWrapping
  tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = aniso
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export function buildSurface(kind: SurfaceKind, aniso: number): SurfaceSet {
  const size = kind === 'floor' ? 512 : 256
  const albedo = new Uint8ClampedArray(size * size * 4)
  const rough = new Uint8ClampedArray(size * size * 4)
  const height = new Float32Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size
      const t = sampleSurface(kind, u, v)
      const i = y * size + x,
        j = i * 4
      albedo[j] = clamp01(t.c[0]) * 255
      albedo[j + 1] = clamp01(t.c[1]) * 255
      albedo[j + 2] = clamp01(t.c[2]) * 255
      albedo[j + 3] = 255
      const rv = clamp01(t.ro) * 255
      rough[j] = rv
      rough[j + 1] = rv
      rough[j + 2] = rv
      rough[j + 3] = 255
      height[i] = t.h
    }
  const normal = new Uint8ClampedArray(size * size * 4)
  const s = NORMAL_STRENGTH[kind] * (size / 256) * 0.35
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * s
      const ny = at(x, y + 1) - at(x, y - 1)
      const nz = 1
      const l = Math.hypot(nx, ny, nz)
      const j = (y * size + x) * 4
      normal[j] = (nx / l * 0.5 + 0.5) * 255
      normal[j + 1] = (ny / l * 0.5 + 0.5) * 255
      normal[j + 2] = (nz / l * 0.5 + 0.5) * 255
      normal[j + 3] = 255
    }
  const ca = makeCanvas(size, size),
    cn = makeCanvas(size, size),
    cr = makeCanvas(size, size)
  ca.getContext('2d')!.putImageData(new ImageData(albedo, size, size), 0, 0)
  cn.getContext('2d')!.putImageData(new ImageData(normal, size, size), 0, 0)
  cr.getContext('2d')!.putImageData(new ImageData(rough, size, size), 0, 0)
  return {
    map: canvasTexture(ca, true, aniso),
    normalMap: canvasTexture(cn, false, aniso),
    roughnessMap: canvasTexture(cr, false, aniso),
    tile: TILE[kind],
  }
}

// Poly Haven CC0 PBR sets that replace the procedural terrain surfaces once
// they load (see CREDITS.md). The tile sizes match the scanned footprint of
// each set, so the swaps keep the same world-scale mapping as the fallbacks.
export type PolySurfaceSource = { slug: string; tile: number }

export const POLY_SURFACES: Partial<Record<SurfaceKind, PolySurfaceSource>> = {
  floor: { slug: 'concrete_pavement', tile: TILE.floor },
  sand: { slug: 'sandy_gravel_02', tile: TILE.sand },
}

export async function loadSurface(
  slug: string,
  aniso: number,
): Promise<Pick<SurfaceSet, 'map' | 'normalMap' | 'roughnessMap'>> {
  const loader = new T.TextureLoader()
  const base = `textures/${slug}/`
  const [map, normalMap, roughnessMap] = await Promise.all([
    loader.loadAsync(base + 'diff.jpg'),
    loader.loadAsync(base + 'nor.jpg'),
    loader.loadAsync(base + 'arm.jpg'),
  ])
  for (const tex of [map, normalMap, roughnessMap]) {
    tex.wrapS = T.RepeatWrapping
    tex.wrapT = T.RepeatWrapping
    tex.generateMipmaps = true
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.magFilter = T.LinearFilter
    tex.anisotropy = aniso
  }
  map.colorSpace = T.SRGBColorSpace
  normalMap.colorSpace = T.NoColorSpace
  // The arm map packs AO, roughness and metalness into R, G and B; Three
  // reads the green channel for roughness.
  roughnessMap.colorSpace = T.NoColorSpace
  return { map, normalMap, roughnessMap }
}

// Equirectangular sky: warm desert haze, high sun disc aligned with SUN_DIR,
// sunlit cumulus banks and wispy cirrus. Used for background and PMREM IBL.
export function buildSkyTexture(): T.CanvasTexture {
  const W = 1024,
    H = 512
  const c = makeCanvas(W, H)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(W, H)
  const d = img.data
  const zenith = [0.13, 0.33, 0.58]
  const mid = [0.4, 0.63, 0.82]
  const horizon = hexRgb(HORIZON_HEX)
  const ground = [0.6, 0.52, 0.41]
  const sunCol = [1.0, 0.92, 0.76]
  const cloudShade = [0.6, 0.64, 0.72]
  const cloudLit = [1.0, 0.96, 0.88]
  const S = SUN_DIR
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H
    const elev = (v - 0.5) * Math.PI
    const dy = Math.sin(elev),
      r = Math.cos(elev)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W
      const phi = (u - 0.5) * TAU
      const dx = r * Math.cos(phi),
        dz = r * Math.sin(phi)
      let col: number[]
      if (elev >= 0) {
        const t1 = smooth(0, 0.15, elev)
        const t2 = smooth(0.06, 0.82, elev)
        col = mix3(mix3(horizon, mid, t1), zenith, t2)
        if (elev > 0.01) {
          const k = 0.17
          const px = (dx / (dy + k)) * 0.85,
            pz = (dz / (dy + k)) * 0.85
          const n = fbmFree(px * 0.8 + 4.2, pz * 0.8 + 1.7, 5, 31)
          const n2 = fbmFree(px * 2.2 + 9.1, pz * 2.2 + 3.3, 4, 57)
          const cover = smooth(0.5, 0.72, n * 0.72 + n2 * 0.4)
          const fade = smooth(0.01, 0.16, elev) * (1 - smooth(0.7, 1.3, elev) * 0.5)
          const cloud = cover * fade
          const nSun = fbmFree((px + S.x * 0.22) * 0.8 + 4.2, (pz + S.z * 0.22) * 0.8 + 1.7, 5, 31)
          const lit = Math.max(0.25, Math.min(1, 0.62 + (n - nSun) * 5))
          const cc = mix3(cloudShade, cloudLit, lit)
          col = mix3(col, cc, cloud * 0.86)
        }
      } else {
        col = mix3(horizon, ground, smooth(0, 0.55, -elev))
      }
      const sd = Math.max(0, dx * S.x + dy * S.y + dz * S.z)
      const disc = smooth(0.99955, 0.99985, sd)
      const glow = Math.pow(sd, 420) * 1.0 + Math.pow(sd, 48) * 0.32 + Math.pow(sd, 6) * 0.14
      const j = (y * W + x) * 4
      d[j] = clamp01(col[0] + sunCol[0] * (disc * 1.6 + glow)) * 255
      d[j + 1] = clamp01(col[1] + sunCol[1] * (disc * 1.6 + glow)) * 255
      d[j + 2] = clamp01(col[2] + sunCol[2] * (disc * 1.6 + glow)) * 255
      d[j + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = T.RepeatWrapping
  tex.wrapT = T.ClampToEdgeWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

function wearPixels(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, amount: number) {
  const r = mulberry(seed)
  ctx.globalCompositeOperation = 'destination-out'
  const n = Math.round(amount * 260)
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.7})`
    const x = r() * w,
      y = r() * h
    ctx.beginPath()
    ctx.ellipse(x, y, 0.8 + r() * 5, 0.8 + r() * 2.6, r() * 3, 0, TAU)
    ctx.fill()
  }
  for (let i = 0; i < amount * 14; i++) {
    ctx.strokeStyle = `rgba(0,0,0,${0.25 + r() * 0.45})`
    ctx.lineWidth = 0.6 + r() * 2
    const x = r() * w,
      y = r() * h
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 22)
    ctx.stroke()
  }
  const g = ctx.createLinearGradient(0, h * 0.55, 0, h)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, `rgba(0,0,0,${0.25 + amount * 0.25})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
}

function clearCanvas(w: number, h: number) {
  const c = makeCanvas(w, h)
  return { c, ctx: c.getContext('2d')! }
}

export function containerStencil(code: string, serial: string, seed: number): T.CanvasTexture {
  const { c, ctx } = clearCanvas(512, 320)
  ctx.fillStyle = '#efe4cc'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '800 150px "Arial Narrow", Arial, sans-serif'
  ctx.fillText(code, 256, 122)
  ctx.font = '700 66px Arial, sans-serif'
  ctx.fillText(serial, 256, 228)
  ctx.fillRect(88, 276, 336, 5)
  const line = 'RIGHT-SHIFT FREIGHT  ·  30,480 KG'
  ctx.font = '600 22px Arial, sans-serif'
  const lineW = ctx.measureText(line).width
  if (lineW > 336) ctx.font = `600 ${Math.floor((22 * 336) / lineW)}px Arial, sans-serif`
  ctx.fillText(line, 256, 300)
  wearPixels(ctx, 512, 320, seed, 1)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function workshopSign(seed: number): T.CanvasTexture {
  const { c, ctx } = clearCanvas(1024, 384)
  ctx.fillStyle = '#2e4c4a'
  ctx.fillRect(0, 0, 1024, 384)
  ctx.strokeStyle = '#e8d9b6'
  ctx.lineWidth = 10
  ctx.strokeRect(22, 22, 980, 340)
  ctx.fillStyle = '#eadcba'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const name = 'RIGHT-SHIFT'
  ctx.font = '800 148px "Arial Narrow", Arial, sans-serif'
  const nameW = ctx.measureText(name).width
  if (nameW > 860) ctx.font = `800 ${Math.floor((148 * 860) / nameW)}px "Arial Narrow", Arial, sans-serif`
  ctx.fillText(name, 512, 148)
  ctx.font = '700 58px Arial, sans-serif'
  ctx.fillText('W O R K S H O P   ·   0 1', 512, 286)
  wearPixels(ctx, 1024, 384, seed, 0.9)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function crateStamp(code: string, sub: string, seed: number): T.CanvasTexture {
  const { c, ctx } = clearCanvas(384, 256)
  ctx.strokeStyle = '#3c2e20'
  ctx.lineWidth = 7
  ctx.strokeRect(16, 16, 352, 224)
  ctx.fillStyle = '#3c2e20'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '800 116px "Arial Narrow", Arial, sans-serif'
  ctx.fillText(code, 192, 102)
  ctx.font = '700 42px Arial, sans-serif'
  ctx.fillText(sub, 192, 190)
  wearPixels(ctx, 384, 256, seed, 1.15)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function grimeStreaks(seed: number, dark = 1): T.CanvasTexture {
  const W = 256,
    H = 512
  const { c, ctx } = clearCanvas(W, H)
  const img = ctx.createImageData(W, H)
  const d = img.data
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W,
        v = (y + 0.5) / H
      const edge = smooth(0, 0.22, u) * smooth(0, 0.22, 1 - u)
      const col = tnoise(u * 16, v * 2, 16, 2, seed) * 0.55 + tnoise(u * 34, v * 3, 34, 3, seed + 7) * 45 * 0.01
      const patch = smooth(0.38, 0.72, fbm(u, v, 2, 3, seed + 3))
      const topFade = smooth(0.0, 0.3, 1 - v) * smooth(0, 0.12, v)
      const a = clamp01(Math.max(0, col - 0.26) * 1.5 * patch * edge * topFade) * 0.8 * dark
      const j = (y * W + x) * 4
      d[j] = 52
      d[j + 1] = 43
      d[j + 2] = 33
      d[j + 3] = a * 255
    }
  ctx.putImageData(img, 0, 0)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export function floorStain(seed: number, strength = 1): T.CanvasTexture {
  const S = 256
  const { c, ctx } = clearCanvas(S, S)
  const img = ctx.createImageData(S, S)
  const d = img.data
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S - 0.5,
        v = (y + 0.5) / S - 0.5
      const ang = Math.atan2(v, u)
      const rad = Math.hypot(u, v)
      const wobble = 1 + (fbmFree(Math.cos(ang) * 2 + 3, Math.sin(ang) * 2 + 3, 3, seed) - 0.5) * 0.55
      const edge = smooth(0.47, 0.3, rad / wobble)
      const inner = fbm(u * 3 + 5, v * 3 + 5, 3, 3, seed + 5)
      const a = clamp01(edge * (0.55 + inner * 0.6)) * 0.62 * strength
      const j = (y * S + x) * 4
      d[j] = 46
      d[j + 1] = 39
      d[j + 2] = 30
      d[j + 3] = a * 255
    }
  ctx.putImageData(img, 0, 0)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export function buildGlowTexture(): T.CanvasTexture {
  const S = 128
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.22, 'rgba(255,246,224,0.85)')
  g.addColorStop(0.5, 'rgba(255,225,170,0.32)')
  g.addColorStop(1, 'rgba(255,210,140,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export function buildMoteTexture(): T.CanvasTexture {
  const S = 64
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.4, 'rgba(255,250,235,0.5)')
  g.addColorStop(1, 'rgba(255,245,220,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export function buildBeamTexture(): T.CanvasTexture {
  const W = 128,
    H = 512
  const { c, ctx } = clearCanvas(W, H)
  const img = ctx.createImageData(W, H)
  const d = img.data
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W,
        v = (y + 0.5) / H
      const across = Math.pow(Math.sin(u * Math.PI), 2.2)
      const along = smooth(0, 0.16, 1 - v) * smooth(0, 0.28, v)
      const streak = 0.55 + 0.45 * tnoise(u * 9, v * 2, 9, 2, 71)
      const a = clamp01(across * along * streak)
      const j = (y * W + x) * 4
      d[j] = 255
      d[j + 1] = 232
      d[j + 2] = 194
      d[j + 3] = a * 255
    }
  ctx.putImageData(img, 0, 0)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.wrapS = T.ClampToEdgeWrapping
  t.wrapT = T.ClampToEdgeWrapping
  return t
}
