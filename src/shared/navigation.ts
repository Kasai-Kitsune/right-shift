import { arena, solids, type Vec3 } from './world'
// A ground navigation grid derived from the arena bounds. Cells overlapping
// cover or door frames (with a body-width margin) are blocked.
const size = 1.5
const width = Math.floor((2 * arena.hx) / size) + 1
const depth = Math.floor((2 * arena.hz) / size) + 1
const originX = (-(width - 1) * size) / 2
const originZ = (-(depth - 1) * size) / 2
const point = (id: number): Vec3 => ({
  x: originX + (id % width) * size,
  y: 0,
  z: originZ + Math.floor(id / width) * size,
})
const clear = (p: Vec3) =>
  !solids.some(
    (b) =>
      b.y + b.h / 2 > 0.05 &&
      b.y - b.h / 2 < 1.8 &&
      Math.abs(p.x - b.x) < b.w / 2 + 0.45 &&
      Math.abs(p.z - b.z) < b.d / 2 + 0.45,
  )
const walkable = Array.from({ length: width * depth }, (_, i) => clear(point(i)))
const neighbors = walkable.map((ok, id) =>
  ok
    ? [-width, -1, 1, width]
        .map((d) => id + d)
        .filter(
          (n) =>
            n >= 0 &&
            n < walkable.length &&
            walkable[n] &&
            Math.abs((n % width) - (id % width)) <= 1,
        )
    : [],
)
function nearest(p: Vec3) {
  let best = -1,
    distance = Infinity
  for (let id = 0; id < walkable.length; id++) {
    if (!walkable[id]) continue
    const q = point(id),
      d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
    if (d < distance) {
      distance = d
      best = id
    }
  }
  return best
}
export function route(from: Vec3, to: Vec3): Vec3[] {
  const start = nearest(from),
    goal = nearest(to)
  if (start < 0 || goal < 0) return []
  const queue = [start],
    parent = new Map<number, number>([[start, -1]])
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor]
    if (id === goal) {
      const path: Vec3[] = []
      for (let at = id; at !== start; at = parent.get(at)!) path.push(point(at))
      path.reverse()
      // Finish on the exact destination unless the grid cell already covers it.
      const g = point(goal)
      if (Math.hypot(g.x - to.x, g.z - to.z) > 0.4) path.push({ x: to.x, y: 0, z: to.z })
      return path
    }
    for (const n of neighbors[id])
      if (!parent.has(n)) {
        parent.set(n, id)
        queue.push(n)
      }
  }
  return []
}
