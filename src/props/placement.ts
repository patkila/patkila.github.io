import * as THREE from 'three'
import type { Obstacle, ObstacleKind } from '../contract.ts'
import type { Track, Zone, ZoneKind } from '../track.ts'
import { clamp, noise1, rng, smoothstep } from '../util/math.ts'

/**
 * Pure, deterministic placement of everything standing on the descent. No DOM, no rendering.
 * `const pl = new Placement(track); pl.slab(i)` gives the obstacles and decor of s in [40i, 40i+40).
 */

export const SLAB = 40
/** Half width of the line that never holds anything solid. */
export const CORRIDOR = 2.8
// straight-line solids: spacing, how far the search for a free spot may slide, and the run-in without any
const LINE_EVERY = 75, LINE_REACH = 45, LINE_FROM = 280

/** An obstacle plus what only the renderer needs. */
export interface Prop extends Obstacle { variant: number; yaw: number; scale: number }
/** Scenery on the outer banks, without collision. */
export interface Decor { kind: 'pine' | 'rock'; s: number; u: number; pos: THREE.Vector3; up: THREE.Vector3; variant: number; yaw: number; scale: number }
export interface Slab { props: Prop[]; decor: Decor[] }

/** Variants of 'fence' and 'gate'. */
export const RAIL = 0, LOG = 1
export const SLALOM = 0, ARCH_L = 1, ARCH_R = 2
export const ARCH_HALF = 3.6

interface Dim { radius: number; height: number; solid: boolean; points: number; variants: number }
export const DIMS: Record<ObstacleKind, Dim> = {
  pine:    { radius: 0.35, height: 4,   solid: true,  points: 0,   variants: 3 },
  rock:    { radius: 0.9,  height: 1.2, solid: true,  points: 0,   variants: 2 },
  hut:     { radius: 2.7,  height: 4.5, solid: true,  points: 0,   variants: 2 },
  fence:   { radius: 1.15, height: 1.1, solid: false, points: 40,  variants: 1 },
  hay:     { radius: 0.75, height: 1.3, solid: false, points: 60,  variants: 1 },
  snowman: { radius: 0.55, height: 1.8, solid: false, points: 100, variants: 1 },
  skier:   { radius: 0.45, height: 1.7, solid: false, points: 250, variants: 1 },
  cow:     { radius: 0.9,  height: 1.5, solid: false, points: 500, variants: 1 },
  icicle:  { radius: 0.7,  height: 1.4, solid: false, points: 80,  variants: 1 },
  sign:    { radius: 0.35, height: 1.9, solid: false, points: 50,  variants: 1 },
  gate:    { radius: 0.3,  height: 2,   solid: false, points: 75,  variants: 1 },
}

/** u of the middle of the always-rideable line. */
export function corridorU(track: Track, s: number): number {
  return noise1(s / 65, track.seed + 401) * track.section(s).floor * 0.5
}

/** True if a footprint of radius r at (s,u) stays off every kicker lane, landing zone and pit. */
export function allowed(track: Track, s: number, u: number, r: number): boolean {
  for (const f of track.features(s - 60, s + 30)) {
    if (f.kind === 'kicker') {
      if (s + r > f.s0 - 15 && s - r < f.s1 + 35 && Math.abs(u - f.u) < f.halfWidth + 2 + r) return false
    } else if (s + r > f.s0 - 12 && s - r < f.s1 + 1.5 && u + r > f.u0 - 1.5 && u - r < f.u1 + 1.5) return false
  }
  return true
}

const tmpUp = new THREE.Vector3()

export class Placement {
  readonly track: Track
  #cache = new Map<number, Slab>()
  #start = 12 // track s the run began at: difficulty ramps from here

  constructor(track: Track) {
    this.track = track
  }

  /** Forget everything, so smashed and moved props come back as generated, for a run beginning at `start`. */
  clear(start = 12): void {
    this.#start = start
    this.#cache.clear()
  }

  slab(i: number): Slab {
    let slab = this.#cache.get(i)
    if (!slab) this.#cache.set(i, (slab = this.#generate(i)))
    return slab
  }

  near(s0: number, s1: number): Prop[] {
    const out: Prop[] = []
    for (let i = Math.max(0, Math.floor((s0 - 14) / SLAB)); i <= Math.floor(s1 / SLAB); i++) {
      for (const p of this.slab(i).props) if (p.s >= s0 && p.s <= s1) out.push(p)
    }
    return out
  }

  #generate(i: number): Slab {
    const slab: Slab = { props: [], decor: [] }
    if (i < 0) return slab
    const r = rng(this.track.seed * 92821 + i * 68917 + 5)
    this.#onTheLine(slab, i)
    for (const z of this.track.zones(i * SLAB, (i + 1) * SLAB)) {
      const s0 = Math.max(z.s0, i * SLAB), s1 = Math.min(z.s1, (i + 1) * SLAB)
      if (s1 - s0 > 0.5) this.#fill(slab, i, z, s0, s1, r)
    }
    return slab
  }

  /**
   * The lazy line, straight down u = 0, is never free for long: a rock or a pair of pines on it every
   * 60 to 90 m, wherever the clear corridor has swung far enough aside.
   */
  #onTheLine(slab: Slab, i: number): void {
    const track = this.track
    for (let k = Math.max(1, Math.floor((i * SLAB - LINE_REACH) / LINE_EVERY)); k * LINE_EVERY < (i + 1) * SLAB; k++) {
      const r = rng(track.seed * 48611 + k * 7577)
      const s0 = k * LINE_EVERY + r() * 15
      const rock = r() < 0.6
      const need = CORRIDOR + (rock ? DIMS.rock.radius : DIMS.pine.radius) + 0.05
      for (let s = s0; s < s0 + LINE_REACH - 15; s += 3) {
        const kind = track.zoneAt(s).kind
        if (kind !== 'slope' && kind !== 'forest' && kind !== 'village' && kind !== 'drop') continue
        if (s - this.#start < LINE_FROM || Math.abs(corridorU(track, s)) < need + 0.4 || !allowed(track, s, 0, 1.2)) continue
        if (Math.floor(s / SLAB) === i) {
          if (rock) this.#add(slab, i, r, 'rock', s, 0, { scale: 1 })
          else for (const u of [-0.4, 0.4]) this.#add(slab, i, r, 'pine', s + u, u * 0.5, { scale: 1.1 })
        }
        break
      }
    }
  }

  /** Puts one obstacle into slab i if it may stand there. */
  #add(slab: Slab, i: number, r: () => number, type: ObstacleKind, s: number, u: number, o: Partial<Pick<Prop, 'variant' | 'yaw' | 'scale'>>): void {
    const track = this.track
    const d = DIMS[type]
    const scale = o.scale ?? 1
    const radius = d.radius * (type === 'pine' ? 1 : scale)
    const variant = o.variant ?? Math.floor(r() * d.variants)
    const yaw = o.yaw ?? r() * Math.PI * 2
    const run = s - this.#start
    if (run < 12 || (d.solid && run < 68 + radius) || Math.abs(u) > track.uMax(s) * 0.8) return
    if (d.solid) {
      for (const k of [-radius, 0, radius]) if (Math.abs(u - corridorU(track, s + k)) < CORRIDOR + radius) return
    }
    // skiers drift downhill, so they need room for the whole run
    if (!allowed(track, type === 'skier' ? s + SKI_RUN / 2 : s, u, type === 'skier' ? radius + SKI_RUN / 2 : radius)) return
    for (const p of slab.props) {
      if (p.kind === type && (type === 'fence' || type === 'gate')) continue
      if (Math.hypot(p.s - s, p.u - u) < p.radius + radius + (d.solid && p.solid ? 1.2 : 0.3)) return
    }
    const pos = track.surface(s, u, new THREE.Vector3())
    const up = track.normalAt(s, u, new THREE.Vector3())
    slab.props.push({
      id: i * 1000 + slab.props.length, kind: type, s, u, pos, up,
      radius, height: d.height * scale, solid: d.solid, points: d.points, gone: false, variant, yaw, scale,
    })
  }

  #fill(slab: Slab, i: number, z: Zone, s0: number, s1: number, r: () => number): void {
    const track = this.track
    const kind: ZoneKind = z.kind
    const share = (s1 - s0) / SLAB
    // forest and village are set pieces: they are full from the first visit
    const density = Math.max(kind === 'forest' || kind === 'village' ? 0.8 : 0, 0.35 + 0.65 * smoothstep(80, 3500, s0 - this.#start))
    const count = (n: number) => Math.floor(n * share * density + r())
    const along = () => s0 + r() * (s1 - s0)
    const side = () => (r() < 0.5 ? -1 : 1)
    const range = (a: number, b: number) => a + r() * (b - a)
    const sec = track.section((s0 + s1) / 2)
    const floor = sec.floor

    const add = (type: ObstacleKind, s: number, u: number, o: Partial<Pick<Prop, 'variant' | 'yaw' | 'scale'>> = {}) =>
      this.#add(slab, i, r, type, s, u, o)

    const banks = (n: number, a: number, b: number, type: ObstacleKind, min = 0.85, max = 1.25) => {
      for (let k = count(n); k > 0; k--) add(type, along(), side() * range(a, b), { scale: range(min, max) })
    }
    const anywhere = (n: number, half: number, type: ObstacleKind, min = 0.85, max = 1.15) => {
      for (let k = count(n); k > 0; k--) add(type, along(), range(-half, half), { scale: range(min, max) })
    }
    // on the floor near the line, where the goat will actually hit them
    const inLine = (n: number, type: ObstacleKind) => {
      for (let k = count(n); k > 0; k--) {
        const s = along()
        add(type, s, corridorU(track, s) + range(-4, 4))
      }
    }
    const fenceRow = (s: number, u: number, n: number) => {
      for (let k = 0; k < n; k++) add('fence', s, u + k * 2.4, { variant: RAIL, yaw: 0 })
    }

    if (kind === 'slope') {
      anywhere(3.5, floor * 1.2, 'rock', 0.6, 1.5)
      banks(3, floor, floor + 16, 'rock', 0.8, 1.8)
      banks(8, floor + 1, sec.floor + sec.R * sec.a + 10, 'pine', 0.8, 1.3)
      anywhere(2.5, floor, 'snowman')
      inLine(1.2, 'snowman')
      anywhere(2.5, floor * 0.8, 'skier')
      banks(0.8, floor * 0.7, floor, 'sign')
    } else if (kind === 'forest') {
      // thin next to the line, packed up the banks
      for (let k = count(110); k > 0; k--) {
        const s = along()
        const u = side() * (2 + r() ** 1.5 * (track.uMax(s) * 0.8 - 2))
        if (r() < 0.12 + 0.88 * smoothstep(4, 15, Math.abs(u - corridorU(track, s)))) add('pine', s, u, { scale: range(0.75, 1.4) })
      }
      anywhere(3, floor, 'rock', 0.6, 1.2)
      for (let k = count(2); k > 0; k--) add('fence', along(), range(-floor, floor), { variant: LOG, yaw: range(-0.5, 0.5), scale: range(0.9, 1.3) })
      inLine(0.8, 'snowman')
    } else if (kind === 'village') {
      const arch = z.s0 + 56
      if (arch >= s0 && arch < s1) {
        for (let s = arch; s < z.s1 - 10; s += 7) {
          const u = corridorU(track, s)
          if (!allowed(track, s, u, ARCH_HALF + 0.4)) continue
          add('gate', s, u - ARCH_HALF, { variant: ARCH_L, yaw: 0 })
          add('gate', s, u + ARCH_HALF, { variant: ARCH_R, yaw: 0 })
          break
        }
      }
      for (let k = Math.floor(3 * share + r()); k > 0; k--) {
        const sd = side()
        add('hut', along(), sd * range(floor * 0.7, floor + 7), { yaw: -sd * range(0.3, 1.2), scale: range(0.9, 1.15) })
      }
      for (let k = count(2.5); k > 0; k--) fenceRow(along(), range(-floor, floor - 8), 2 + Math.floor(r() * 4))
      anywhere(4, floor * 0.9, 'hay')
      inLine(1, 'hay')
      anywhere(4, floor * 0.9, 'cow')
      inLine(0.8, 'cow')
      anywhere(3, floor, 'snowman')
      anywhere(1.2, floor, 'skier')
      banks(1.2, floor * 0.5, floor, 'sign')
      banks(5, floor + 9, floor + 20, 'pine', 0.8, 1.2)
    } else if (kind === 'drop') {
      banks(4, CORRIDOR + 1.5, floor + 7, 'rock', 0.7, 1.5)
      anywhere(2, floor, 'rock', 0.6, 1.1)
      for (let s = Math.ceil(s0 / 20) * 20; s < s1; s += 20) {
        const u = corridorU(track, s) + (((s / 20) & 1) * 2 - 1) * 1.2
        add('gate', s, u - 1.7, { variant: SLALOM, yaw: 0 })
        add('gate', s, u + 1.7, { variant: SLALOM, yaw: 0 })
      }
    } else if (kind === 'cave') {
      banks(7, floor * 0.3, floor + 4.5, 'icicle', 0.7, 1.5)
    } else {
      // gorge and halfpipe: a few smashables on the lower walls
      const lo = kind === 'gorge' ? floor + 4.5 : floor + 0.5
      banks(1.4, lo, lo + 3.5, 'snowman', 0.8, 1)
      banks(1, lo, lo + 3.5, kind === 'gorge' ? 'icicle' : 'sign')
    }

    this.#decor(slab, kind, s0, s1, share, r)
  }

  #decor(slab: Slab, kind: ZoneKind, s0: number, s1: number, share: number, r: () => number): void {
    if (kind === 'cave' || kind === 'gorge' || kind === 'halfpipe' || kind === 'drop') return
    const n = Math.floor((kind === 'forest' ? 46 : kind === 'slope' ? 18 : 12) * share + r())
    for (let k = 0; k < n; k++) {
      const s = s0 + r() * (s1 - s0)
      // zone borders morph the walls: nothing grows where they are near vertical
      if (this.track.section(s).a > 0.85) continue
      const u = (r() < 0.5 ? -1 : 1) * this.track.uMax(s) * clamp(0.8 + r() * 0.2, 0.8, 0.99)
      const type = r() < 0.88 ? 'pine' : 'rock'
      if (!allowed(this.track, s, u, 1)) continue
      const pos = this.track.surface(s, u, new THREE.Vector3())
      this.track.normalAt(s, u, tmpUp)
      slab.decor.push({
        kind: type, s, u, pos, up: tmpUp.clone(),
        variant: Math.floor(r() * DIMS[type].variants), yaw: r() * Math.PI * 2, scale: type === 'pine' ? 0.9 + r() * 0.7 : 1 + r() * 2,
      })
    }
  }
}

/** How far a skier creeps downhill from its spawn. */
export const SKI_RUN = 14
