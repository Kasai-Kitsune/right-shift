export type Vec3 = { x: number; y: number; z: number }
export type Box = {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  material: 'stone' | 'teal' | 'wood' | 'dark' | 'trim'
  solid: boolean
  // Visual chamfer width in metres, chosen per piece: broad on heavy stone,
  // tighter on roofs and lids, crisp on small blocks.
  bevel: number
}
export const boxes: Box[] = []
const box = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: Box['material'] = 'stone',
  solid = true,
  bevel = 0.05,
) => boxes.push({ x, y, z, w, h, d, material, solid, bevel })

// Inner wall faces sit at x = ±hx and z = ±hz; w and d include the 2 m walls.
export const arena = { hx: 39, hz: 33, w: 82, d: 70 }

// Base plinth (index 0: drawn as the floor, skipped by the wall loop).
box(0, -0.6, 0, arena.w, 1.2, arena.d, 'stone', true, 0.08)
// Perimeter walls.
box(-40, 4, 0, 2, 8, 70, 'stone', true, 0.055)
box(40, 4, 0, 2, 8, 70, 'stone', true, 0.055)
box(0, 4, -34, 82, 8, 2, 'stone', true, 0.055)
box(0, 4, 34, 82, 8, 2, 'stone', true, 0.055)

// West workshop with a covered arcade. Doorway on its south wall.
box(-21, 2.9, -13, 1, 5.8, 10, 'stone', true, 0.05)
box(-9, 2.9, -13, 1, 5.8, 10, 'stone', true, 0.05)
box(-15, 2.9, -18, 13, 5.8, 1, 'stone', true, 0.05)
box(-19.6, 2.9, -8, 4.8, 5.8, 1, 'stone', true, 0.05)
box(-10.4, 2.9, -8, 4.8, 5.8, 1, 'stone', true, 0.05)
box(-15, 4.8, -8, 4.4, 2, 1, 'stone', true, 0.045)
box(-15, 6, -13, 14, 0.5, 11, 'trim', true, 0.04)

// East storage with a cut-through on its north wall and roof skylights.
box(15, 3.6, 10, 13, 7.2, 1, 'stone', true, 0.05)
box(21, 3.6, 5, 1, 7.2, 10, 'stone', true, 0.05)
box(9, 3.6, 5, 1, 7.2, 10, 'stone', true, 0.05)
box(11, 3.6, 0, 4, 7.2, 1, 'stone', true, 0.05)
box(19, 3.6, 0, 4, 7.2, 1, 'stone', true, 0.05)
box(15, 6, 0, 4, 2.4, 1, 'stone', true, 0.04)
box(15, 7.4, 5, 14, 0.4, 11, 'trim', true, 0.04)

// Central stone saw and its landmark tower.
box(-1, 1.2, -1, 6, 2.4, 4, 'stone', true, 0.065)
box(-1, 2.52, -1, 6.3, 0.24, 4.3, 'trim', true, 0.045)
box(3.4, 3.9, -2.1, 1.2, 7.8, 1.2, 'stone', true, 0.05)
box(3.4, 7.9, -2.1, 1.7, 0.4, 1.7, 'trim', true, 0.045)

// Shipping containers: two near the centre, three out in the yards.
box(-10, 1.45, 8, 3.2, 2.9, 6.4, 'teal', true, 0.06)
box(-10, 2.95, 8, 3.4, 0.18, 6.6, 'trim', true, 0.038)
box(13, 1.35, -11, 5.4, 2.7, 3, 'teal', true, 0.06)
box(13, 2.78, -11, 5.6, 0.16, 3.2, 'trim', true, 0.038)
box(-30, 1.4, -14, 5.6, 2.8, 3.2, 'teal', true, 0.06)
box(-30, 2.88, -14, 5.8, 0.16, 3.4, 'trim', true, 0.038)
box(14, 1.45, 25, 6.2, 2.9, 3.2, 'teal', true, 0.06)
box(14, 2.98, 25, 6.4, 0.16, 3.4, 'trim', true, 0.038)
box(31, 1.4, -24, 5.6, 2.8, 3.2, 'teal', true, 0.06)
box(31, 2.88, -24, 5.8, 0.16, 3.4, 'trim', true, 0.038)

// Timber crates.
box(-4, 0.65, 12, 2.3, 1.3, 2.3, 'wood', true, 0.045)
box(-5, 0.45, 14.6, 2, 0.9, 2, 'wood', true, 0.04)
box(5, 0.65, -14, 2.4, 1.3, 2.4, 'wood', true, 0.045)
box(7.7, 0.6, -15.6, 2, 1.2, 2, 'wood', true, 0.04)
box(-33.5, 0.6, -5, 2.2, 1.2, 2.2, 'wood', true, 0.04)
box(-35.6, 0.45, -3, 1.8, 0.9, 1.8, 'wood', true, 0.04)
box(-25.5, 0.7, 20, 2.4, 1.4, 2.4, 'wood', true, 0.045)
box(-33.5, 0.65, 22, 2.3, 1.3, 2.3, 'wood', true, 0.045)
box(24, 0.7, 21, 2.4, 1.4, 2.4, 'wood', true, 0.045)
box(26, 0.5, 23, 1.8, 1, 1.8, 'wood', true, 0.04)
box(6.5, 0.6, 29.5, 2, 1.2, 2, 'wood', true, 0.04)
box(24, 0.65, -20, 2.3, 1.3, 2.3, 'wood', true, 0.045)
box(22.3, 0.5, -22.4, 1.9, 1, 1.9, 'wood', true, 0.04)
box(35, 0.6, -15, 2.2, 1.2, 2.2, 'wood', true, 0.04)
box(31, 0.6, 4, 2.2, 1.2, 2.2, 'wood', true, 0.04)
box(35.5, 0.75, 2, 2.5, 1.5, 2.5, 'wood', true, 0.045)
box(19, 0.7, -28, 2.4, 1.4, 2.4, 'wood', true, 0.045)
box(16.5, 0.5, -29.5, 1.9, 1, 1.9, 'wood', true, 0.04)

// Stone cover near the middle.
box(2, 1, 18.6, 8, 2, 1.2, 'stone', true, 0.05)
box(-1, 2.08, 18.6, 2, 0.16, 1.4, 'trim', true, 0.035)
box(-19, 0.5, 4, 3, 1, 3, 'stone', true, 0.065)
box(-19, 0.2, 6.2, 3, 0.4, 1.4, 'stone', true, 0.04)
box(19, 0.5, -4, 3, 1, 2.8, 'stone', true, 0.065)
box(19, 0.2, -6, 3, 0.4, 1.4, 'stone', true, 0.04)

// North yard: broken walls, a pillar and stacked blocks.
box(-6, 1.25, -26, 9, 2.5, 1.1, 'stone', true, 0.06)
box(8, 1.25, -26, 7, 2.5, 1.1, 'stone', true, 0.06)
box(-18, 1.3, -27, 8, 2.6, 1.2, 'stone', true, 0.055)
box(-1, 2.1, -14, 3.6, 4.2, 3.6, 'stone', true, 0.07)
box(24, 1.6, -29, 4.2, 3.2, 4.2, 'stone', true, 0.065)
// West lane.
box(-30, 1.15, -25, 9, 2.3, 1.1, 'stone', true, 0.06)
box(-28, 1.25, 3, 1.1, 2.5, 9, 'stone', true, 0.06)
box(-34, 2.6, 12, 5, 5.2, 5, 'stone', true, 0.07)
// South yard.
box(-12, 0.9, 30.5, 8, 1.8, 1.2, 'stone', true, 0.055)
box(-14, 1.1, 24, 10, 2.2, 1.1, 'stone', true, 0.06)
box(2, 1.2, 27, 1.2, 2.4, 10, 'stone', true, 0.06)
box(31, 1.5, 28, 4.5, 3, 4.5, 'stone', true, 0.065)
// East lane.
box(28, 1.25, 12, 1.1, 2.5, 9, 'stone', true, 0.06)
box(34, 2.2, 16, 4.5, 4.4, 4.5, 'stone', true, 0.07)
box(33.5, 1.1, 24, 8, 2.2, 1.1, 'stone', true, 0.06)
box(30, 1.2, -10, 1.1, 2.4, 8, 'stone', true, 0.06)
box(34.5, 1.75, -4, 3.4, 3.5, 3.4, 'stone', true, 0.065)

export const solids = boxes.filter((b) => b.solid)

// Thirteen spawn points around the outer ring, each against cover and facing in.
const spawnRing: [number, number][] = [
  [-35.5, 28],
  [35.5, 28],
  [35.5, -28],
  [-35.5, -28],
  [-36.5, 0],
  [36.5, -10],
  [0, -30.5],
  [0, 31],
  [-12, -29.5],
  [37.5, 20],
  [-37.5, -18],
  [14, 31.5],
  [-22, 30.5],
]
export const spawns = spawnRing.map(([x, z]) => ({
  x,
  y: 0,
  z,
  yaw: Math.atan2(x, z),
}))

export const waypoints = [
  [-34, 29],
  [-28, 24],
  [-34, 19],
  [-30, 6],
  [-24, -4],
  [-36, -8],
  [-33, -20],
  [-25, -22],
  [-12, -24],
  [-5, -29],
  [3, -29],
  [12, -23],
  [13.5, -31.5],
  [28, -29],
  [34, -18],
  [36, -8],
  [37.5, 4],
  [36, 10],
  [26, 18],
  [20, 29],
  [7, 23],
  [-3, 29],
  [-20, 29],
  [-22, 21],
  [-15, 15],
  [-15, -4],
  [-5, 5],
  [-5, -5],
  [4, 5],
  [4, -8],
  [13, -4],
  [17, 4],
  [0, 12],
  [1, -9.5],
  [10, 17],
  [-10, 18],
].map(([x, z]) => ({ x, y: 0, z }))

export function rayBox(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3): number {
  let lo = 0,
    hi = Infinity
  for (const a of ['x', 'y', 'z'] as const) {
    if (Math.abs(dir[a]) < 1e-8) {
      if (origin[a] < min[a] || origin[a] > max[a]) return Infinity
      continue
    }
    let t1 = (min[a] - origin[a]) / dir[a],
      t2 = (max[a] - origin[a]) / dir[a]
    if (t1 > t2) [t1, t2] = [t2, t1]
    lo = Math.max(lo, t1)
    hi = Math.min(hi, t2)
    if (lo > hi) return Infinity
  }
  return lo
}
export function wallDistance(origin: Vec3, dir: Vec3): number {
  let nearest = Infinity
  for (const b of solids)
    nearest = Math.min(
      nearest,
      rayBox(
        origin,
        dir,
        { x: b.x - b.w / 2, y: b.y - b.h / 2, z: b.z - b.d / 2 },
        { x: b.x + b.w / 2, y: b.y + b.h / 2, z: b.z + b.d / 2 },
      ),
    )
  return nearest
}
export const direction = (yaw: number, pitch: number): Vec3 => ({
  x: -Math.sin(yaw) * Math.cos(pitch),
  y: Math.sin(pitch),
  z: -Math.cos(yaw) * Math.cos(pitch),
})
