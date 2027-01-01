// Chamfered hard-surface geometry. Every box gets flat-cut 45 degree bevels
// on its 12 edges and 8 corners, with optional face subdivision so baked
// vertex colour (grime, wear, ambient occlusion) can vary across big faces.
export type V3 = [number, number, number]

export type BatchGeometry = {
  position: number[]
  normal: number[]
  uv: number[]
  wear: number[]
  count: number
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

function project(nx: number, ny: number, nz: number, x: number, y: number, z: number): [number, number] {
  const ax = Math.abs(nx),
    ay = Math.abs(ny),
    az = Math.abs(nz)
  if (ax >= ay && ax >= az) return [z, y]
  if (ay >= ax && ay >= az) return [x, z]
  return [x, y]
}

export function chamferBox(
  w: number,
  h: number,
  d: number,
  bevel: number,
  segs: [number, number, number] = [1, 1, 1],
): BatchGeometry {
  const hx = w / 2,
    hy = h / 2,
    hz = d / 2
  const b = Math.max(0, Math.min(bevel, 0.45 * Math.min(w, h, d)))
  const ix = hx - b,
    iy = hy - b,
    iz = hz - b
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    wear: number[] = []
  const pushTri = (a: V3, bb: V3, c: V3, n: V3, wr: number) => {
    const e1 = sub(bb, a),
      e2 = sub(c, a)
    const cr = cross(e1, e2)
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) {
      const t = bb
      bb = c
      c = t
    }
    for (const p of [a, bb, c]) {
      position.push(p[0], p[1], p[2])
      normal.push(n[0], n[1], n[2])
      wear.push(wr)
      const t = project(n[0], n[1], n[2], p[0], p[1], p[2])
      uv.push(t[0], t[1])
    }
  }
  const pushQuad = (a: V3, bb: V3, c: V3, dd: V3, n: V3, wr: number) => {
    pushTri(a, bb, c, n, wr)
    pushTri(a, c, dd, n, wr)
  }
  const addFace = (n: V3, c: V3, uAxis: number, vAxis: number, su: number, sv: number, nu: number, nv: number) => {
    const u: V3 = [0, 0, 0]
    u[uAxis] = 1
    const v: V3 = [0, 0, 0]
    v[vAxis] = 1
    const pt = (uu: number, vv: number): V3 => [
      c[0] + u[0] * su * uu + v[0] * sv * vv,
      c[1] + u[1] * su * uu + v[1] * sv * vv,
      c[2] + u[2] * su * uu + v[2] * sv * vv,
    ]
    for (let iu = 0; iu < nu; iu++)
      for (let iv = 0; iv < nv; iv++) {
        const u0 = -1 + (2 * iu) / nu,
          u1 = -1 + (2 * (iu + 1)) / nu,
          v0 = -1 + (2 * iv) / nv,
          v1 = -1 + (2 * (iv + 1)) / nv
        pushQuad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), n, 0)
      }
  }
  const sx = Math.max(1, Math.round(segs[0])),
    sy = Math.max(1, Math.round(segs[1])),
    sz = Math.max(1, Math.round(segs[2]))
  addFace([1, 0, 0], [hx, 0, 0], 1, 2, iy, iz, sy, sz)
  addFace([-1, 0, 0], [-hx, 0, 0], 2, 1, iz, iy, sz, sy)
  addFace([0, 1, 0], [0, hy, 0], 2, 0, iz, ix, sz, sx)
  addFace([0, -1, 0], [0, -hy, 0], 0, 2, ix, iz, sx, sz)
  addFace([0, 0, 1], [0, 0, hz], 0, 1, ix, iy, sx, sy)
  addFace([0, 0, -1], [0, 0, -hz], 1, 0, iy, ix, sy, sx)
  if (b > 0) {
    for (const ax of [-1, 1])
      for (const ay of [-1, 1])
        pushQuad(
          [ax * hx, ay * iy, -iz],
          [ax * hx, ay * iy, iz],
          [ax * ix, ay * hy, iz],
          [ax * ix, ay * hy, -iz],
          norm([ax, ay, 0]),
          1,
        )
    for (const ay of [-1, 1])
      for (const az of [-1, 1])
        pushQuad(
          [-ix, ay * hy, az * iz],
          [ix, ay * hy, az * iz],
          [ix, ay * iy, az * hz],
          [-ix, ay * iy, az * hz],
          norm([0, ay, az]),
          1,
        )
    for (const ax of [-1, 1])
      for (const az of [-1, 1])
        pushQuad(
          [ax * hx, -iy, az * iz],
          [ax * hx, iy, az * iz],
          [ax * ix, iy, az * hz],
          [ax * ix, -iy, az * hz],
          norm([ax, 0, az]),
          1,
        )
    for (const ax of [-1, 1])
      for (const ay of [-1, 1])
        for (const az of [-1, 1])
          pushTri(
            [ax * hx, ay * iy, az * iz],
            [ax * ix, ay * hy, az * iz],
            [ax * ix, ay * iy, az * hz],
            norm([ax, ay, az]),
            1.25,
          )
  }
  return { position, normal, uv, wear, count: wear.length }
}

// Curved, tapered succulent blade (agave-style leaf) with chamfered ridge.
export function leafBlade(
  width: number,
  thickness: number,
  length: number,
  curve: number,
  spread = 0,
): BatchGeometry {
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    wear: number[] = []
  const pushTri = (a: V3, bb: V3, c: V3, n: V3) => {
    const cr = cross(sub(bb, a), sub(c, a))
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) {
      const t = bb
      bb = c
      c = t
    }
    for (const p of [a, bb, c]) {
      position.push(p[0], p[1], p[2])
      normal.push(n[0], n[1], n[2])
      wear.push(0.6)
      uv.push(p[2] * 2, p[1] * 2)
    }
  }
  const stations = [0, 0.28, 0.58, 0.84, 1]
  const scaleW = [0.7, 1, 0.78, 0.42, 0.04]
  const scaleT = [0.9, 1, 0.82, 0.5, 0.06]
  const rings: V3[][] = stations.map((t, k) => {
    const y = t * length
    const zc = curve * t * t * length + spread * Math.sin(t * Math.PI) * 0.05
    const w = (width / 2) * scaleW[k],
      th = (thickness / 2) * scaleT[k]
    const c = Math.min(w, th) * 0.45
    return [
      [-w + c, y, zc],
      [-w, y, zc + th - c],
      [-w + c, y, zc + th],
      [w - c, y, zc + th],
      [w, y, zc + th - c],
      [w, y, zc - th + c],
      [w - c, y, zc - th],
      [-w + c, y, zc - th],
    ] as V3[]
  })
  const avg = (ring: V3[]): V3 => {
    let x = 0,
      y = 0,
      z = 0
    for (const p of ring) {
      x += p[0]
      y += p[1]
      z += p[2]
    }
    return [x / 8, y / 8, z / 8]
  }
  for (let k = 0; k < rings.length - 1; k++) {
    const a = rings[k],
      b = rings[k + 1]
    const ca = avg(a),
      cb = avg(b)
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      const p0 = a[i],
        p1 = a[j],
        p2 = b[j],
        p3 = b[i]
      const fc: V3 = [
        (p0[0] + p1[0] + p2[0] + p3[0]) / 4 - (ca[0] + cb[0]) / 2,
        0,
        (p0[2] + p1[2] + p2[2] + p3[2]) / 4 - (ca[2] + cb[2]) / 2,
      ]
      const nOut = norm([fc[0], (k - 1.5) * 0.02, fc[2] + (i === 3 || i === 7 ? 0.4 : 0)])
      pushTri(p0, p1, p2, nOut)
      pushTri(p0, p2, p3, nOut)
    }
  }
  const base = rings[0],
    tip = rings[rings.length - 1]
  const cb = avg(base),
    ct = avg(tip)
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8
    pushTri(cb, base[j], base[i], [0, -1, 0])
    pushTri(ct, tip[i], tip[j], norm([tip[i][0] - ct[0], 0.3, tip[i][2] - ct[2]]))
  }
  return { position, normal, uv, wear, count: wear.length }
}

// Soft sagging cloth panel over a triangle (u,v in 0..1 barycentric grid).
export function clothPanel(
  a: V3,
  b: V3,
  c: V3,
  n: number,
  sag: number,
): { position: number[]; normal: number[]; uv: number[] } {
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = []
  const at = (u: number, v: number): V3 => {
    const w = 1 - u - v
    const x = a[0] * w + b[0] * u + c[0] * v
    const y = a[1] * w + b[1] * u + c[1] * v
    const z = a[2] * w + b[2] * u + c[2] * v
    const drop = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * Math.sin(w * Math.PI)
    return [x, y - sag * drop * 4, z + sag * drop * 0.4]
  }
  const push = (p0: V3, p1: V3, p2: V3) => {
    const nOut = norm(cross(sub(p1, p0), sub(p2, p0)))
    for (const p of [p0, p1, p2]) {
      position.push(p[0], p[1], p[2])
      normal.push(nOut[0], nOut[1], nOut[2])
      uv.push(p[0] * 1.15 + p[2] * 0.4, (p[1] - p[2]) * 1.15)
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n - i; j++) {
      const u0 = i / n,
        v0 = j / n,
        u1 = (i + 1) / n,
        v1 = (j + 1) / n
      push(at(u0, v0), at(u1, v0), at(u0, v1))
      if (j < n - i - 1) push(at(u1, v0), at(u1, v1), at(u0, v1))
    }
  return { position, normal, uv }
}
