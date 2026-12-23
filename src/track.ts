import * as THREE from 'three'
import { lerp, noise1, noise2, rng, smoothstep } from './util/math.ts'

/**
 * The endless descent as one swept curve. Rendering and physics both call `surface(s, u)`,
 * so what you see is what the hooves touch.
 *
 * s: metres along the centre line, downhill. u: metres across the cross-section, measured ALONG the curve,
 * negative left, positive right. The cross-section is floor (flat) -> arc of radius R turning by angle a ->
 * straight wall of length h. a = 0.6 is an open bowl, a = 1.5 a vertical wall, a = PI a closed ice tube.
 * `bump(s, u)` displaces the surface along its normal: moguls, kickers (+) and pits (-).
 */

export type ZoneKind = 'slope' | 'forest' | 'cave' | 'gorge' | 'village' | 'drop' | 'halfpipe'

export interface Section { floor: number; R: number; a: number; h: number }

interface ZoneSpec extends Section { pitch: number; ice: number; rough: number; len: [number, number] }

/** pitch is added to the base slope of -0.3 rad. rough scales the moguls. */
export const ZONES: Record<ZoneKind, ZoneSpec> = {
  slope:    { floor: 14,  R: 30, a: 0.6,     h: 24,  pitch: 0,     ice: 0,    rough: 1,    len: [200, 320] },
  forest:   { floor: 13,  R: 32, a: 0.5,     h: 28,  pitch: 0.02,  ice: 0,    rough: 0.8,  len: [200, 300] },
  cave:     { floor: 2.5, R: 8,  a: Math.PI, h: 2.5, pitch: 0.05,  ice: 1,    rough: 0.18, len: [260, 420] },
  gorge:    { floor: 4,   R: 9,  a: 1.5,     h: 11,  pitch: 0,     ice: 0.35, rough: 0.25, len: [260, 380] },
  village:  { floor: 17,  R: 34, a: 0.45,    h: 26,  pitch: 0.1,   ice: 0,    rough: 0.4,  len: [200, 280] },
  drop:     { floor: 8,   R: 17, a: 1.0,     h: 14,  pitch: -0.24, ice: 0.15, rough: 0.7,  len: [180, 260] },
  halfpipe: { floor: 4,   R: 11, a: 1.45,    h: 3,   pitch: -0.03, ice: 0.75, rough: 0.12, len: [220, 320] },
}
const OPENING: ZoneKind[] = ['slope', 'forest', 'cave', 'gorge', 'village', 'drop', 'halfpipe']

/** The first BLEND metres of a zone morph from the previous zone's section. */
export const BLEND = 48

export interface Zone { index: number; kind: ZoneKind; s0: number; s1: number }

/** kicker: ramp from s0 to its lip at s1, centred on u, h high. pit: bottomless between s0..s1 and u0..u1. */
export type Feature =
  | { kind: 'kicker'; s0: number; s1: number; u: number; halfWidth: number; h: number }
  | { kind: 'pit'; s0: number; s1: number; u0: number; u1: number; depth: number }

export interface TrackFrame { pos: THREE.Vector3; fwd: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 }

export interface Contact {
  s: number
  u: number
  height: number // above the displaced surface, measured in the cross-section plane (exact at 0); negative = penetrating
  base: number // above the undisplaced curve; below about -2.5 means "fell into a pit"
  theta: number // signed bank angle: 0 floor, +PI/2 right wall, -PI/2 left wall
  point: THREE.Vector3 // on the surface
  normal: THREE.Vector3
}
export const createContact = (): Contact => ({
  s: 0, u: 0, height: 0, base: 0, theta: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0),
})

const DS = 2
const BASE_PITCH = -0.3
const PIT_DEPTH = 10 // deep enough to be lost in, shallow enough that the floor and the fallen stay visible
const LONGEST_FEATURE = 80 // metres; gorge pits are the longest at 70

export class Track {
  readonly seed: number
  #zones: Zone[] = []
  #features: Feature[] = [] // sorted by s0
  #nodes: number[] = [0, 0, 0] // x,y,z every DS metres
  // one-entry cache: terrain rows and contact probes hit the same s many times
  #cs = NaN
  #cf: TrackFrame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  #csec: Section = { floor: 0, R: 0, a: 0, h: 0 }

  constructor(seed = 1) {
    this.seed = seed
  }

  // ---- layout

  #ensureZones(s: number): void {
    let last = this.#zones.at(-1)
    while (!last || last.s1 < s + 400) {
      const index = this.#zones.length
      const r = rng(this.seed * 7919 + index * 104729)
      let kind = OPENING[index]
      if (!kind) {
        const pool = OPENING.filter((k) => k !== last!.kind && k !== this.#zones[index - 2]?.kind)
        kind = pool[Math.floor(r() * pool.length)]!
      }
      const [a, b] = ZONES[kind].len
      const s0: number = last ? last.s1 : 0
      const zone: Zone = { index, kind, s0, s1: s0 + Math.round(lerp(a, b, r())) }
      this.#zones.push(zone)
      this.#addFeatures(zone, r)
      last = zone
    }
  }

  #addFeatures(z: Zone, r: () => number): void {
    const add = this.#features
    const spec = ZONES[z.kind]
    const edge = spec.floor + spec.R * spec.a
    const kicker = (s: number, u: number, h: number, halfWidth = 5) =>
      add.push({ kind: 'kicker', s0: s, s1: s + 9 + h * 2.6, u, halfWidth, h })
    const start = z.s0 + BLEND + (z.index === 0 ? 30 : 12)
    const end = z.s1 - 12
    if (z.kind === 'gorge') {
      // the floor drops out: ride a wall or die
      for (let s = start + 10; s + 40 < end; ) {
        const len = 36 + r() * 34
        const low = spec.floor + spec.R * 0.42
        add.push({ kind: 'pit', s0: s, s1: Math.min(s + len, end), u0: -low, u1: low, depth: PIT_DEPTH })
        s += len + 34 + r() * 16
      }
    } else if (z.kind === 'cave') {
      for (let s = start + 40; s + 20 < end; s += 80 + r() * 50) {
        const len = 18 + r() * 6 // longer than a gallop carries: jump or take the wall
        add.push({ kind: 'pit', s0: s, s1: s + len, u0: -6.5, u1: 6.5, depth: PIT_DEPTH })
      }
    } else if (z.kind !== 'halfpipe') {
      const wide = z.kind === 'drop' ? 5 : 10
      for (let s = start; s + 30 < end; s += 58 + r() * 40) {
        kicker(s, (r() * 2 - 1) * wide, 1.6 + r() * 1.5, 4 + r() * 2)
      }
      if ((z.kind === 'slope' || z.kind === 'drop') && z.index > 0) {
        // one crevasse across the whole slope, with a wide ramp before it
        const s = lerp(start + 40, end - 40, r())
        // no kicker within a flight's length uphill, or it would throw him straight in
        for (let i = add.length - 1; i >= 0 && add[i]!.s1 > s - 95; i--) if (add[i]!.s0 < s + 40) add.splice(i, 1)
        kicker(s - 14, 0, 1.7, spec.floor * 0.8)
        const lip = (add.at(-1) as Feature).s1
        add.push({ kind: 'pit', s0: lip + 0.6, s1: lip + 10 + r() * 7, u0: -edge, u1: edge, depth: PIT_DEPTH })
      }
    }
    add.sort((a, b) => a.s0 - b.s0)
  }

  zoneAt(s: number): Zone {
    this.#ensureZones(s)
    let lo = 0, hi = this.#zones.length - 1
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      if (this.#zones[m]!.s0 <= s) lo = m
      else hi = m - 1
    }
    return this.#zones[lo]!
  }

  /** Zones overlapping s0..s1, in order. */
  zones(s0: number, s1: number): Zone[] {
    this.#ensureZones(s1)
    return this.#zones.filter((z) => z.s1 >= s0 && z.s0 <= s1)
  }

  /** Index of the first feature that can still reach s. Endless runs must not scan from the start. */
  #firstFeature(s: number): number {
    const from = s - LONGEST_FEATURE
    let lo = 0, hi = this.#features.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (this.#features[m]!.s0 < from) lo = m + 1
      else hi = m
    }
    return lo
  }

  /** Start of the n-th run (n = 0 is the summit): an open zone, pit-free for 160 m, no repeats until all are used. */
  start(n: number): number {
    if (n === 0) return 12
    const open = this.zones(1800, 12000).filter((z) =>
      ['slope', 'forest', 'village'].includes(z.kind) && !this.features(z.s0, z.s0 + BLEND + 160).some((f) => f.kind === 'pit'))
    const r = rng(this.seed * 31)
    for (let i = open.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[open[i], open[j]] = [open[j]!, open[i]!]
    }
    return open[(n - 1) % open.length]!.s0 + BLEND
  }

  /** Kickers and pits overlapping s0..s1, in order. */
  features(s0: number, s1: number): Feature[] {
    this.#ensureZones(s1)
    const out: Feature[] = []
    for (let i = this.#firstFeature(s0); i < this.#features.length && this.#features[i]!.s0 <= s1; i++) {
      if (this.#features[i]!.s1 >= s0) out.push(this.#features[i]!)
    }
    return out
  }

  /** Blends any per-zone number across the zone border. */
  #mix(s: number, key: keyof Omit<ZoneSpec, 'len'>): number {
    const z = this.zoneAt(s)
    const to = ZONES[z.kind][key]
    if (z.index === 0 || s > z.s0 + BLEND) return to
    return lerp(ZONES[this.#zones[z.index - 1]!.kind][key], to, smoothstep(z.s0, z.s0 + BLEND, s))
  }

  section(s: number, out: Section = { floor: 0, R: 0, a: 0, h: 0 }): Section {
    out.floor = this.#mix(s, 'floor')
    out.R = this.#mix(s, 'R')
    out.a = this.#mix(s, 'a')
    out.h = this.#mix(s, 'h')
    return out
  }
  /** Half width of the cross-section in u. The surface spans -uMax..uMax. */
  uMax(s: number): number {
    const c = this.#at(s)
    return c.floor + c.R * c.a + c.h
  }
  /** 0 snow .. 1 glassy ice. */
  ice(s: number): number {
    return this.#mix(s, 'ice')
  }
  /** 0 open sky .. 1 closed tube. */
  cave(s: number): number {
    return smoothstep(1.6, 2.9, this.#at(s).a)
  }

  // ---- centre line

  yaw(s: number): number {
    s = Math.max(s, 0)
    return 0.75 * noise1(s / 420 + 0.37, this.seed + 11) + 0.2 * noise1(s / 160, this.seed + 12)
  }
  pitch(s: number): number {
    s = Math.max(s, 0)
    return BASE_PITCH + 0.09 * noise1(s / 210, this.seed + 13) + this.#mix(s, 'pitch')
  }
  #dir(s: number, out: THREE.Vector3): THREE.Vector3 {
    const y = this.yaw(s), p = this.pitch(s), c = Math.cos(p)
    return out.set(Math.sin(y) * c, Math.sin(p), -Math.cos(y) * c)
  }

  /** Centre-line frame. up is normal to the slope, right is always horizontal. */
  frame(s: number, out: TrackFrame): TrackFrame {
    this.#at(s)
    out.pos.copy(this.#cf.pos)
    out.fwd.copy(this.#cf.fwd)
    out.right.copy(this.#cf.right)
    out.up.copy(this.#cf.up)
    return out
  }

  /** Fills the cache for s and returns its section. */
  #at(s: number): Section {
    if (s === this.#cs) return this.#csec
    this.section(s, this.#csec)
    const f = this.#cf
    const c = Math.max(s, 0)
    const i = Math.floor(c / DS)
    while (this.#nodes.length < (i + 2) * 3) {
      const n = this.#nodes.length / 3 - 1
      this.#dir((n + 0.5) * DS, v0)
      this.#nodes.push(this.#nodes[n * 3]! + v0.x * DS, this.#nodes[n * 3 + 1]! + v0.y * DS, this.#nodes[n * 3 + 2]! + v0.z * DS)
    }
    const t = c / DS - i, t2 = t * t, t3 = t2 * t
    this.#dir(i * DS, v0)
    this.#dir((i + 1) * DS, v1)
    const h0 = 2 * t3 - 3 * t2 + 1, h1 = (t3 - 2 * t2 + t) * DS, h2 = -2 * t3 + 3 * t2, h3 = (t3 - t2) * DS
    const n = this.#nodes, k = i * 3
    f.pos.set(
      h0 * n[k]! + h1 * v0.x + h2 * n[k + 3]! + h3 * v1.x,
      h0 * n[k + 1]! + h1 * v0.y + h2 * n[k + 4]! + h3 * v1.y,
      h0 * n[k + 2]! + h1 * v0.z + h2 * n[k + 5]! + h3 * v1.z,
    )
    this.#dir(s, f.fwd)
    if (s < 0) f.pos.addScaledVector(f.fwd, s)
    const y = this.yaw(s)
    f.right.set(Math.cos(y), 0, Math.sin(y))
    f.up.crossVectors(f.right, f.fwd)
    this.#cs = s
    return this.#csec
  }

  // ---- surface

  /** Displacement along the surface normal. */
  bump(s: number, u: number): number {
    const c = this.#at(s)
    const max = c.floor + c.R * c.a + c.h
    const rough = this.#mix(s, 'rough')
    const n = this.seed
    let d = rough * (0.75 * noise2(s / 19, u / 13, n + 21) + 0.16 * noise2(s / 5.5, u / 4.5, n + 22))
    d *= smoothstep(max, max * 0.8, Math.abs(u)) // the tube seam and the outer edge stay on the curve
    for (let i = this.#firstFeature(s - 4); i < this.#features.length; i++) {
      const f = this.#features[i]!
      if (f.s0 > s + 4) break
      if (f.s1 < s - 4) continue
      if (f.kind === 'kicker') {
        if (s < f.s0 || s > f.s1 + 0.8) continue
        const t = Math.min((s - f.s0) / (f.s1 - f.s0), 1)
        const drop = s > f.s1 ? 1 - (s - f.s1) / 0.8 : 1
        d += f.h * t * t * (1.6 - 0.6 * t) * drop * smoothstep(f.halfWidth + 2, f.halfWidth, Math.abs(u - f.u))
      } else {
        const ragged = this.pitRagged(f, u)
        const along = smoothstep(f.s0 + ragged - 0.7, f.s0 + ragged + 0.7, s) * smoothstep(f.s1 + ragged + 0.7, f.s1 + ragged - 0.7, s)
        const edge = this.pitEdge(f, s)
        const across = smoothstep(f.u0 + edge - 0.7, f.u0 + edge + 0.7, u) * smoothstep(f.u1 + edge + 0.7, f.u1 + edge - 0.7, u)
        d -= f.depth * along * across
      }
    }
    return d
  }

  /** How far a pit's s borders are shifted at this u, and its u borders at this s. */
  pitRagged(f: Feature, u: number): number {
    return noise2(u / 2.5, f.s0, this.seed + 23) * 0.8
  }
  pitEdge(f: Feature, s: number): number {
    return noise2(s / 3, f.s0, this.seed + 24) * 0.6
  }

  /** World position of the displaced surface. lift moves it along the undisplaced curve normal. */
  surface(s: number, u: number, out: THREE.Vector3, lift = 0): THREE.Vector3 {
    const d = this.bump(s, u) + lift
    const c = this.#at(s), f = this.#cf
    const side = u < 0 ? -1 : 1
    curvePoint(c, Math.abs(u), pt)
    const x = side * (pt.x - Math.sin(pt.theta) * d)
    const y = pt.y + Math.cos(pt.theta) * d
    return out.copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.up, y)
  }

  /** Surface normal by central differences. */
  normalAt(s: number, u: number, out: THREE.Vector3, eps = 0.4): THREE.Vector3 {
    this.surface(s, u + eps, p0)
    this.surface(s, u - eps, p1)
    p0.sub(p1)
    this.surface(s + eps, u, p1)
    this.surface(s - eps, u, p2)
    p1.sub(p2)
    return out.crossVectors(p0, p1).normalize()
  }

  /** Nearest surface point to a world position. sHint must be within about 40 m; pass last frame's s. */
  project(p: THREE.Vector3, sHint: number, out: Contact): Contact {
    let s = sHint
    for (let i = 0; i < 6; i++) {
      this.#at(s)
      const e = p0.subVectors(p, this.#cf.pos).dot(this.#cf.fwd)
      s += e
      if (Math.abs(e) < 1e-3) break
    }
    const c = this.#at(s), f = this.#cf
    p0.subVectors(p, f.pos)
    const lx = p0.dot(f.right), y = p0.dot(f.up)
    const side = lx < 0 ? -1 : 1
    const x = Math.abs(lx)

    let u = 0, dist = Infinity, score = Infinity
    if (x <= c.floor) { u = x; dist = y; score = Math.abs(y) }
    const phi = Math.atan2(x - c.floor, c.R - y)
    if (phi >= 0 && phi <= c.a) {
      const d = c.R - Math.hypot(x - c.floor, c.R - y)
      if (Math.abs(d) < score) { u = c.floor + c.R * phi; dist = d; score = Math.abs(d) }
    }
    const ex = x - (c.floor + c.R * Math.sin(c.a)), ey = y - c.R * (1 - Math.cos(c.a))
    const ca = Math.cos(c.a), sa = Math.sin(c.a)
    const t = Math.min(Math.max(ex * ca + ey * sa, 0), c.h)
    const far = Math.hypot(ex - t * ca, ey - t * sa)
    if (far < score - 1e-9) { u = c.floor + c.R * c.a + t; dist = -ex * sa + ey * ca }

    out.s = s
    out.u = side * u
    out.theta = side * Math.min(Math.max((u - c.floor) / c.R, 0), c.a)
    out.base = dist
    out.height = dist - this.bump(s, out.u)
    this.surface(s, out.u, out.point)
    this.normalAt(s, out.u, out.normal)
    return out
  }
}

export interface CurvePoint { x: number; y: number; theta: number }

/** Point and turning angle of the undisplaced half cross-section at arc length u >= 0. */
export function curvePoint(c: Section, u: number, out: CurvePoint): CurvePoint {
  const th = Math.min(Math.max((u - c.floor) / c.R, 0), c.a)
  out.theta = th
  out.x = u <= c.floor ? u : c.floor + c.R * Math.sin(th)
  out.y = c.R * (1 - Math.cos(th))
  const rest = u - c.floor - c.R * c.a
  if (rest > 0) {
    out.x += rest * Math.cos(c.a)
    out.y += rest * Math.sin(c.a)
  }
  return out
}

const pt = { x: 0, y: 0, theta: 0 }
const v0 = new THREE.Vector3(), v1 = new THREE.Vector3()
const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3()
