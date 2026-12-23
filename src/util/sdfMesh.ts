import * as THREE from 'three'

/**
 * Turns a list of soft primitives into ONE smooth, skinned mesh (surface nets).
 * Use it for organic bodies: put a `prim` on each bone, get back a BufferGeometry with
 * position, normal, skinIndex, skinWeight and your own per-vertex attributes blended across joints.
 *
 *   const geo = sdfMesh([
 *     prim(BONE.chest, roundCone([0, .9, -.3], [0, .85, .3], .26, .24), { k: .08, attr: { color: [1, .95, .9], fur: [.06] } }),
 *   ], { cell: 0.022 })
 *
 * Coordinates are bind-pose, model space. Overlap neighbouring prims so the smooth union has no holes.
 */
export type Vec3 = readonly [number, number, number]
export type Sdf = (x: number, y: number, z: number) => number
export interface Prim {
  bone: number
  d: Sdf
  k: number // smooth-union radius in metres
  attr: Record<string, readonly number[]>
}

export const prim = (bone: number, d: Sdf, o: { k?: number; attr?: Record<string, readonly number[]> } = {}): Prim => ({
  bone, d, k: o.k ?? 0.05, attr: o.attr ?? {},
})

/** Capsule from a to b with radius ra tapering to rb. */
export function roundCone(a: Vec3, b: Vec3, ra: number, rb = ra): Sdf {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
  const l2 = bx * bx + by * by + bz * bz || 1e-9
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2]
    let t = (px * bx + py * by + pz * bz) / l2
    t = t < 0 ? 0 : t > 1 ? 1 : t
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)
  }
}

/** Ellipsoid with half-axes r, optionally rotated by Euler XYZ radians. */
export function ellipsoid(c: Vec3, r: Vec3, rot: Vec3 = [0, 0, 0]): Sdf {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).transpose().elements
  return (x, y, z) => {
    const a = x - c[0], b = y - c[1], d = z - c[2]
    const px = m[0]! * a + m[4]! * b + m[8]! * d
    const py = m[1]! * a + m[5]! * b + m[9]! * d
    const pz = m[2]! * a + m[6]! * b + m[10]! * d
    const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2])
    const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]))
    return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1
  }
}

export interface SdfMeshOptions {
  cell?: number // grid size in metres; 0.02 is fine detail on a goat-sized body
  pad?: number
  bounds?: [Vec3, Vec3] // default: found by sampling
  spread?: number // skin-weight softness in metres
}

export function sdfMesh(prims: Prim[], o: SdfMeshOptions = {}): THREE.BufferGeometry {
  const cell = o.cell ?? 0.025
  const spread = o.spread ?? 0.03
  const field: Sdf = (x, y, z) => {
    let d = 1e3
    for (const p of prims) {
      const e = p.d(x, y, z)
      const h = p.k - Math.abs(d - e)
      d = Math.min(d, e) - (h > 0 ? (h * h) / (4 * p.k) : 0)
    }
    return d
  }
  const [lo, hi] = o.bounds ?? findBounds(field, o.pad ?? 0.05)
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1

  const grid = new Float32Array(nx * ny * nz)
  // The field is close to a distance, so far samples let the next few cells be skipped.
  for (let k = 0, n = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; ) {
        const d = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell)
        const run = Math.min(nx - i, Math.max(1, Math.floor(Math.abs(d) / cell / 2)))
        for (let r = 0; r < run; r++) grid[n++] = d
        i += run
      }
    }
  }

  const pos: number[] = []
  const index: number[] = []
  const cellVert = new Int32Array(nx * ny * nz).fill(-1)
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = at(i, j, k)
    let mask = 0
    for (let q = 0; q < 8; q++) if (grid[c + corner[q]!]! < 0) mask |= 1 << q
    if (mask === 0 || mask === 255) continue
    let x = 0, y = 0, z = 0, n = 0
    for (const [a, b] of edges) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue
      const da = grid[c + corner[a]!]!, db = grid[c + corner[b]!]!
      const t = da / (da - db)
      x += (a & 1) + ((b & 1) - (a & 1)) * t
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t
      n++
    }
    cellVert[c] = pos.length / 3
    pos.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell)
  }
  const step = [1, nx, nx * ny] as const
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = at(i, j, k)
    const inside = grid[c]! < 0
    for (let ax = 0; ax < 3; ax++) {
      if (inside === grid[c + step[ax]!]! < 0) continue
      const u = step[(ax + 1) % 3]!, v = step[(ax + 2) % 3]!
      const a = cellVert[c]!, b = cellVert[c - u]!, d = cellVert[c - v]!, e = cellVert[c - u - v]!
      if (inside) index.push(a, b, e, a, e, d)
      else index.push(a, e, b, a, d, e)
    }
  }

  const count = pos.length / 3
  const normal = new Float32Array(count * 3)
  const skinIndex = new Uint16Array(count * 4)
  const skinWeight = new Float32Array(count * 4)
  const sizes = new Map<string, number>()
  for (const p of prims) for (const [name, v] of Object.entries(p.attr)) sizes.set(name, v.length)
  const attrs = [...sizes].map(([name, size]) => ({ name, size, data: new Float32Array(count * size) }))
  const e = cell * 0.5
  const dist = new Float64Array(prims.length)
  const byBone = new Map<number, number>()
  for (let v = 0; v < count; v++) {
    let x = pos[v * 3]!, y = pos[v * 3 + 1]!, z = pos[v * 3 + 2]!
    let gx = 0, gy = 0, gz = 0
    for (let it = 0; it < 2; it++) { // pull the vertex onto the true surface, then take the gradient there
      gx = field(x + e, y, z) - field(x - e, y, z)
      gy = field(x, y + e, z) - field(x, y - e, z)
      gz = field(x, y, z + e) - field(x, y, z - e)
      const g = Math.hypot(gx, gy, gz) || 1
      gx /= g; gy /= g; gz /= g
      if (it === 0) {
        const d = THREE.MathUtils.clamp(field(x, y, z), -cell * 0.5, cell * 0.5)
        x -= gx * d; y -= gy * d; z -= gz * d
      }
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z
    normal.set([gx, gy, gz], v * 3)

    let min = Infinity
    for (let p = 0; p < prims.length; p++) min = Math.min(min, (dist[p] = prims[p]!.d(x, y, z)))
    byBone.clear()
    let total = 0
    for (let p = 0; p < prims.length; p++) {
      const w = Math.exp(-(dist[p]! - min) / spread)
      dist[p] = w
      total += w
      byBone.set(prims[p]!.bone, (byBone.get(prims[p]!.bone) ?? 0) + w)
    }
    const top = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 4)
    const sum = top.reduce((a, b) => a + b[1], 0)
    top.forEach(([bone, w], i) => { skinIndex[v * 4 + i] = bone; skinWeight[v * 4 + i] = w / sum })
    for (const a of attrs) for (let p = 0; p < prims.length; p++) {
      const val = prims[p]!.attr[a.name]
      if (val) for (let q = 0; q < a.size; q++) a.data[v * a.size + q]! += (val[q]! * dist[p]!) / total
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4))
  for (const a of attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.data, a.size))
  g.setIndex(index)
  g.computeBoundingSphere()
  return g
}

function findBounds(f: Sdf, pad: number): [Vec3, Vec3] {
  const lo: [number, number, number] = [9, 9, 9], hi: [number, number, number] = [-9, -9, -9]
  const n = 50, r = 2.5
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) {
    const p = [(i / n - 0.5) * 2 * r, (j / n - 0.5) * 2 * r, (k / n - 0.5) * 2 * r] as const
    if (f(...p) > r / n * 2) continue
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!) }
  }
  return [[lo[0] - pad, lo[1] - pad, lo[2] - pad], [hi[0] + pad, hi[1] + pad, hi[2] + pad]]
}
