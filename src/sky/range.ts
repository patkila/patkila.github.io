import * as THREE from 'three'
import { clamp, noise1, noise2, rng, smoothstep } from '../util/math.ts'

export interface LayerSpec {
  r0: number; r1: number // inner and outer radius
  base: number // foot height relative to the camera
  top: [number, number] // summit heights relative to the camera
  peaks: number
  ahead: number // summit scale straight downhill (-Z), so the valley stays open
  behind: number // extra summit scale uphill
  parallax: number // how far the layer lags behind the camera, metres
  haze: number // aerial perspective 0..1
  cols: number; rows: number // mesh resolution: azimuth x radial
}

export const LAYERS: LayerSpec[] = [
  { r0: 800, r1: 2900, base: -680, top: [-20, 280], peaks: 9, ahead: 0.55, behind: 0.8, parallax: 260, haze: 0.06, cols: 1440, rows: 120 },
  { r0: 2600, r1: 4200, base: -700, top: [80, 420], peaks: 14, ahead: 0.6, behind: 0.6, parallax: 130, haze: 0.34, cols: 960, rows: 72 },
  { r0: 4100, r1: 5500, base: -800, top: [200, 620], peaks: 20, ahead: 0.8, behind: 0.35, parallax: 60, haze: 0.56, cols: 720, rows: 44 },
]

export interface Peak { x: number; z: number; h: number; R: number } // h is above the layer's base

/** A crest line from a to b (x, y, z). Flanks fall off `top` steep at the crest, easing to `low`. */
interface Crest { ax: number; ay: number; az: number; bx: number; by: number; bz: number; top: number; low: number; round: number; id: number; reach: number }

// The hero summits of the near ring: azimuth (0 = downhill, + = right), summit height above the camera, kind
const HEROES: [number, number, 'horn' | 'wall' | 'massif'][] = [
  [0.42, 520, 'horn'], [-1.05, 470, 'massif'], [1.75, 520, 'wall'], [-2.55, 640, 'horn'],
]

/** The crest skeleton of one ring: hero mountains plus a connected chain of summits with spurs. */
function crests(L: LayerSpec, index: number, r: () => number): { list: Crest[]; peaks: Peak[] } {
  const list: Crest[] = [], peaks: Peak[] = []
  const mid = (L.r0 + L.r1) / 2, width = L.r1 - L.r0
  // summit scale by azimuth: a = 0 is straight downhill; the ground behind rises, so peaks there must be taller
  const open = (a: number) => {
    const off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))
    return L.ahead + (1 - L.ahead) * smoothstep(0.2, 1.0, off) + L.behind * smoothstep(1.7, 2.8, off)
  }
  const at = (a: number, rad: number, y: number) => [Math.sin(a) * rad, y, -Math.cos(a) * rad] as const
  const crest = (a: readonly number[], b: readonly number[], top: number, low: number, round: number) => {
    const lowest = Math.min(a[1]!, b[1]!), highest = Math.max(a[1]!, b[1]!)
    list.push({ ax: a[0]!, ay: a[1]!, az: a[2]!, bx: b[0]!, by: b[1]!, bz: b[2]!, top, low, round, id: list.length * 7 + index * 101, reach: (highest - L.base) / low + 40 + (highest - lowest) * 0.2 })
  }
  // ridges leaving a summit: `turn` is relative to the direction of the viewer, so faces and arêtes are composed
  const spur = (s: readonly number[], turn: number, len: number, drop: number, top: number, low: number, round: number) => {
    const t = Math.atan2(-s[0]!, -s[2]!) + turn
    const end = [s[0]! + Math.sin(t) * len, s[1]! - drop, s[2]! + Math.cos(t) * len]
    const bend = (r() - 0.5) * 0.28 * len
    const knee = [(s[0]! + end[0]!) / 2 + Math.cos(t) * bend, s[1]! - drop * (0.4 + r() * 0.3), (s[2]! + end[2]!) / 2 - Math.sin(t) * bend]
    crest(s, knee, top, low, round)
    crest(knee, end, top * 0.8, low, round * 1.5)
  }
  const summit = (a: number, rad: number, y: number) => {
    const p = at(a, rad, y)
    peaks.push({ x: p[0], z: p[2], h: y - L.base, R: (y - L.base) * 0.8 })
    return p
  }

  const heroAz: number[] = []
  if (index === 0) for (const [a0, y, kind] of HEROES) {
    const a = a0 + (r() - 0.5) * 0.2, rad = mid + (r() - 0.5) * 200
    heroAz.push(a)
    if (kind === 'horn') {
      const s = summit(a, rad, y)
      spur(s, 0.35 + r() * 0.2, 540, 620, 1.9, 1.05, 4) // the arête that splits lit from shaded face
      spur(s, -1.55, 600, 660, 1.85, 1.0, 4)
      spur(s, 1.9, 580, 580, 1.8, 1.0, 6)
      spur(s, 3.3, 540, 520, 1.6, 0.9, 8)
      crest(s, at(a + 0.012, rad, y - 75), 1.9, 1.1, 3) // the hooked summit crest
    } else if (kind === 'wall') {
      const w = summit(a - 0.13, rad, y - 90), m = summit(a, rad + 60, y), e = summit(a + 0.14, rad - 40, y - 170)
      crest(w, m, 2.0, 1.05, 5); crest(m, e, 2.0, 1.05, 5) // a long summit ridge over one great face
      spur(w, -1.4, 620, 520, 1.45, 0.85, 8)
      spur(e, 1.35, 600, 470, 1.45, 0.82, 8)
      spur(m, 0.12, 380, 640, 2.0, 1.1, 8)
      spur(m, 3.14, 500, 300, 0.9, 0.55, 30)
    } else {
      const d1 = summit(a - 0.19, rad + 80, y - 120), d2 = summit(a, rad, y), d3 = summit(a + 0.15, rad + 40, y - 70), d4 = summit(a + 0.27, rad - 120, y - 260)
      crest(d1, d2, 1.2, 0.8, 50); crest(d2, d3, 1.2, 0.8, 40); crest(d3, d4, 1.6, 0.9, 16)
      spur(d1, -0.7, 640, 480, 1.1, 0.75, 60)
      spur(d2, 0.25, 620, 580, 1.55, 0.85, 30)
      spur(d3, -0.2, 500, 540, 1.85, 0.95, 10) // aiguilles and buttresses under the white dome
      spur(d4, 1.0, 420, 420, 1.75, 0.95, 8)
    }
  }

  // a connected range all round: summit, saddle, summit, each with spurs toward and away from the viewer
  const nodes: (readonly [number, number, number])[] = []
  const n = L.peaks
  for (let i = 0; i < n; i++) {
    const a = (i + (r() - 0.5) * 0.55) / n * Math.PI * 2 + 0.13
    const near = heroAz.some((h) => Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h))) < 0.4)
    const rad = mid + (r() - 0.5) * width * 0.3 + (index === 0 ? (near ? 420 : 60) : 0)
    let y = L.top[0] + (L.top[1] - L.top[0]) * (i % 2 ? 0.35 * r() : 0.4 + 0.6 * r())
    y = L.base + (y - L.base) * (0.62 + 0.38 * open(a))
    if (near) y -= 170 // heroes stand clear of the chain
    nodes.push(summit(a, rad, y))
  }
  const soft = index === 2 ? 1.8 : 1
  for (let i = 0; i < n; i++) {
    const p = nodes[i]!, q = nodes[(i + 1) % n]!
    const drop = 90 + r() * 170
    const saddle = [(p[0] + q[0]) / 2 + (r() - 0.5) * 220, Math.min(p[1], q[1]) - drop, (p[2] + q[2]) / 2 + (r() - 0.5) * 220] as const
    // gaps in the chain: valleys open between some neighbours
    if (r() < 0.82) {
      crest(p, saddle, 1.35 / soft, 0.82 / soft, 14 * soft * soft)
      crest(saddle, q, 1.35 / soft, 0.82 / soft, 14 * soft * soft)
    }
    spur(p, (r() - 0.5) * 1.1, 360 + r() * 260, 330 + r() * 180, (1.55 + r() * 0.3) / soft, 0.9 / soft, 10 * soft * soft)
    spur(p, (r() < 0.5 ? 1 : -1) * (1.5 + r() * 0.5), 300 + r() * 260, 260 + r() * 200, 1.4 / soft, 0.82 / soft, 14 * soft * soft)
    if (index < 2) spur(p, 3.14 + (r() - 0.5), 380, 300, 1.3, 0.75, 30)
  }
  return { list, peaks }
}

/**
 * One ring of mountains as a polar heightfield around the origin, built as the envelope of crest lines
 * (arêtes, shoulders, saddles) with gullies running down the fall line. Sun shadows are ray-marched once.
 * `parts` are azimuth sectors sharing one vertex buffer, so only the visible ones are drawn.
 * Vertex attribute `aux` = (sunlit 0..1, gully 0..1, metres from the crest).
 */
export function buildLayer(L: LayerSpec, index: number, seed: number, sunDir: THREE.Vector3, detail = 1): { parts: THREE.BufferGeometry[]; peaks: Peak[] } {
  const r = rng(seed * 31 + index * 977 + 5)
  const NA = L.cols * detail, NR = L.rows * detail
  const { list, peaks } = crests(L, index, r)

  // coarse grid over the crest lines, so each vertex only tests those that can reach it
  const CELL = 300, SPAN = 40
  const cell = (v: number) => clamp(Math.floor(v / CELL) + SPAN / 2, 0, SPAN - 1)
  const grid: Crest[][] = Array.from({ length: SPAN * SPAN }, () => [])
  for (const c of list) {
    for (let i = cell(Math.min(c.ax, c.bx) - c.reach); i <= cell(Math.max(c.ax, c.bx) + c.reach); i++) {
      for (let j = cell(Math.min(c.az, c.bz) - c.reach); j <= cell(Math.max(c.az, c.bz) + c.reach); j++) grid[i * SPAN + j]!.push(c)
    }
  }

  const pos = new Float32Array(NA * (NR + 1) * 3)
  const aux = new Float32Array(NA * (NR + 1) * 3)
  const ys = new Float32Array(NA * (NR + 1))
  for (let i = 0; i < NA; i++) {
    const a = (i / NA) * Math.PI * 2
    for (let j = 0; j <= NR; j++) {
      const t = j / NR, rad = L.r0 + (L.r1 - L.r0) * t
      const x = Math.sin(a) * rad, z = -Math.cos(a) * rad
      // warping the lookup makes crest lines wander and faces buckle
      const wx = x + noise2(x / 310, z / 310, seed + 3) * 62 + noise2(x / 84, z / 84, seed + 5) * 17
      const wz = z + noise2(x / 310, z / 310, seed + 4) * 62 + noise2(x / 84, z / 84, seed + 6) * 17
      let best = L.base + 70 * noise2(x / 420, z / 420, seed + 8), dist = 900, along = 0, id = 0
      for (const c of grid[cell(wx) * SPAN + cell(wz)]!) {
        const ex = c.bx - c.ax, ez = c.bz - c.az
        const len2 = ex * ex + ez * ez
        const u = clamp(((wx - c.ax) * ex + (wz - c.az) * ez) / len2, 0, 1)
        const dx = wx - c.ax - ex * u, dz = wz - c.az - ez * u
        const d2 = dx * dx + dz * dz
        if (d2 > c.reach * c.reach) continue
        const d = Math.sqrt(d2)
        const de = d2 / (d + c.round)
        const h = c.ay + (c.by - c.ay) * u - c.low * de - (c.top - c.low) * 190 * (1 - Math.exp(-de / 190))
        if (h <= best) continue
        best = h
        dist = d
        along = u * Math.sqrt(len2)
        id = c.id + (dx * ez - dz * ex > 0 ? 3 : 0)
      }
      // gullies and ribs run straight down from the crest they belong to
      const open = smoothstep(14, 130, dist) * smoothstep(800, 380, dist)
      const g1 = (1 - Math.abs(noise1(along / 92 + dist * 0.0012, id))) ** 3
      const g2 = (1 - Math.abs(noise1(along / 37 - dist * 0.002, id + 1))) ** 3
      const gully = (g1 * 0.75 + g2 * 0.25) * open
      // jagged crest and broken rock
      const notch = noise1(along / 58, id + 2) * 14 * smoothstep(90, 0, dist) * smoothstep(0, 30, along)
      const crag = (1 - Math.abs(noise2(wx / 120, wz / 120, seed + 40))) * 16 + (1 - Math.abs(noise2(wx / 47, wz / 47, seed + 41))) * 6
      const edge = smoothstep(0, 0.2, t) * smoothstep(1, 0.86, t)
      const y = L.base - 60 + (best - L.base + 60 - gully * 66 + notch + crag - 16) * edge
      const k = i * (NR + 1) + j
      ys[k] = y
      pos.set([x, y, z], k * 3)
      aux.set([1, gully, dist], k * 3)
    }
  }

  const sample = (x: number, z: number) => {
    const rad = Math.hypot(x, z)
    const fj = ((rad - L.r0) / (L.r1 - L.r0)) * NR
    if (fj < 0 || fj >= NR) return -Infinity
    const fi = ((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * NA
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j
    const at = (ii: number, jj: number) => ys[(ii % NA) * (NR + 1) + jj]!
    const p = at(i, j) + (at(i + 1, j) - at(i, j)) * u
    const q = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u
    return p + (q - p) * v
  }
  const flat = Math.hypot(sunDir.x, sunDir.z), sx = sunDir.x / flat, sz = sunDir.z / flat, rise = sunDir.y / flat
  for (let k = 0; k < ys.length; k++) {
    const x = pos[k * 3]!, y = pos[k * 3 + 1]!, z = pos[k * 3 + 2]!
    if (y < -470) continue // under the cloud sea
    let over = 0
    for (let n = 1, d = 14; n <= 26 && over < 1; n++, d += 8 + n * 2.6) {
      over = Math.max(over, (sample(x + sx * d, z + sz * d) - y - rise * d) / (12 + d * 0.06))
    }
    aux[k * 3] = 1 - clamp(over, 0, 1)
  }

  const full: number[] = []
  for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) {
    const a = i * (NR + 1) + j, b = ((i + 1) % NA) * (NR + 1) + j
    full.push(a, b, a + 1, b, b + 1, a + 1)
  }
  const whole = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(pos, 3), auxiliary = new THREE.BufferAttribute(aux, 3)
  whole.setAttribute('position', position)
  whole.setIndex(full)
  whole.computeVertexNormals()

  const SECTORS = 12, per = full.length / SECTORS, v = new THREE.Vector3()
  const parts = Array.from({ length: SECTORS }, (_, s) => {
    const index = full.slice(s * per, (s + 1) * per)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', position)
    g.setAttribute('normal', whole.getAttribute('normal'))
    g.setAttribute('aux', auxiliary)
    g.setIndex(index)
    const box = new THREE.Box3()
    for (const i of index) box.expandByPoint(v.fromBufferAttribute(position, i))
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    return g
  })
  return { parts, peaks }
}
