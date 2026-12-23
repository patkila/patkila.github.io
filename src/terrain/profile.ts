import { BLEND, curvePoint, type CurvePoint, type Section, type Track, type ZoneKind } from '../track.ts'
import { lerp, noise2, smoothstep } from '../util/math.ts'

/** Cross-section math outside the ride curve: rim points, outer mountain profile and where cave mouths sit. */

/** Bank angle at which the curling walls count as a cave mouth and get a mountain face. */
const MOUTH_A = 2.6

/** A tunnel's two mouths. index is the cave zone's index. */
export interface Span { index: number; in: number; out: number }

function solveA(track: Track, lo: number, hi: number, rising: boolean): number {
  const sec: Section = { floor: 0, R: 0, a: 0, h: 0 }
  for (let i = 0; i < 20; i++) {
    const m = (lo + hi) / 2
    if ((track.section(m, sec).a < MOUTH_A) === rising) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

/** Cave mouths that can affect s0..s1. */
export function caveSpans(track: Track, s0: number, s1: number): Span[] {
  const out: Span[] = []
  for (const z of track.zones(Math.max(0, s0 - 600), s1 + 200)) {
    if (z.kind !== 'cave') continue
    const next = track.zoneAt(z.s1 + 1)
    out.push({ index: z.index, in: solveA(track, z.s0, z.s0 + BLEND, true), out: solveA(track, next.s0, next.s0 + BLEND, false) })
  }
  return out
}

/** How high the flanks rise, per zone. */
const AMP: Record<ZoneKind, number> = { slope: 22, forest: 15, cave: 30, gorge: 24, village: 14, drop: 32, halfpipe: 17 }
const CORNICE: Record<ZoneKind, number> = { slope: 0, forest: 0, cave: 0, gorge: 1, village: 0, drop: 0.45, halfpipe: 0.9 }

/** Everything about one cross-section that the outer profile needs. */
export interface Row {
  s: number
  sec: Section
  uMax: number
  ex: number // rim point of the ride curve, |x|
  ey: number
  amp: number
  cornice: number
  cover: boolean // inside a tunnel: the mountain closes over the top
  near: number // 0..1 how close to a cave, flanks swell towards it
  kappa: number // yaw rate, >0 turns right
}

export function createRow(): Row {
  return { s: 0, sec: { floor: 0, R: 0, a: 0, h: 0 }, uMax: 0, ex: 0, ey: 0, amp: 0, cornice: 0, cover: false, near: 0, kappa: 0 }
}

const tmp: CurvePoint = { x: 0, y: 0, theta: 0 }

export function fillRow(track: Track, s: number, spans: Span[], row: Row): Row {
  row.s = s
  const c = track.section(s, row.sec)
  row.uMax = c.floor + c.R * c.a + c.h
  curvePoint(c, row.uMax, tmp)
  row.ex = tmp.x
  row.ey = tmp.y
  const z = track.zoneAt(s)
  const t = z.index === 0 ? 1 : smoothstep(z.s0, z.s0 + BLEND, s)
  const prev = t < 1 ? track.zoneAt(z.s0 - 1).kind : z.kind
  row.amp = lerp(AMP[prev], AMP[z.kind], t)
  row.cornice = lerp(CORNICE[prev], CORNICE[z.kind], t)
  row.cover = false
  row.near = 0
  for (const p of spans) {
    if (s >= p.in && s <= p.out) row.cover = true
    row.near = Math.max(row.near, smoothstep(p.in - 170, p.in - 5, s) * smoothstep(p.out + 150, p.out + 5, s))
  }
  row.kappa = (track.yaw(s + 6) - track.yaw(s - 6)) / 12
  return row
}

export const OUTER_WIDTH = 180

/** The first columns outside the ride curve round off its top edge: cornice, or the thick edge of a curled wall. */
export const LIPS = 8

/** Outward distance of outer column k of K. */
export function outerDist(k: number, K: number): number {
  return k < LIPS
    ? [0, 0.25, 0.55, 0.9, 1.3, 1.8, 2.4, 3][k]!
    : 3.8 + (OUTER_WIDTH - 3.8) * ((k - LIPS) / (K - LIPS - 1)) ** 1.7
}

// rim-relative [along the wall's tangent, into the valley] per lip column
const CORNICE_LIP = [[0, 0], [-0.15, 0.55], [-0.1, 1.05], [0.2, 1.33], [0.7, 1.42], [1.15, 1.25], [1.5, 0.75], [1.65, -0.1]]
const CURL_LIP = [[0, 0], [0.2, 0.2], [0.55, -0.1], [0.65, -0.55], [0.6, -1.05], [0.45, -1.45], [0.25, -1.75], [0, -2]]

const ridge = (x: number, y: number, seed: number) => (1 - Math.abs(noise2(x, y, seed))) ** 2

/** Outer mountain point of one side. x is |x| from the centre line, y the height in the cross-section. */
export function outerPoint(seed: number, row: Row, side: number, k: number, K: number, out: CurvePoint): CurvePoint {
  const d = outerDist(k, K)
  const s = row.s, sd = seed + (side < 0 ? 31 : 57)
  const grow = smoothstep(3, 48, d)
  // crests along the valley, then couloirs running down the fall line
  const warp = 9 * noise2(s / 40, d / 40, sd + 8)
  const r = 0.72 * ridge((s + warp) / 74, d / 52, sd) ** 1.4 + 0.42 * ridge((s + warp) / 21, d / 62, sd + 1) + 0.13 * ridge((s - warp) / 9, d / 23, sd + 2) - 0.3
  const amp = row.amp * (1 + 0.55 * row.near)
  let y = row.ey
    + amp * (0.6 * smoothstep(5, 62, d) + 0.8 * d / OUTER_WIDTH)
    + r * grow * (13 + d * 0.22)
    + (noise2(s / 6.5, d / 4.5, sd + 3) * 1.1 + 0.25 * d ** 0.5) * smoothstep(0.5, 7, d)
  let x = row.ex + d
  if (row.cover) {
    // sags towards the middle, below the mouth face's crest (16 m out), or the roof pokes up behind the face
    const dp = Math.max(d, 16)
    const peak = 2 * row.sec.R + 14 + 30 * Math.exp(-dp / 55) + 15 * ridge(s / 27, dp / 17, sd + 4) + 4 * noise2(s / 7, dp / 5, sd + 5)
      - 0.8 * (dp - d)
    y = Math.max(y, peak)
    x = d + row.ex * smoothstep(0, 7, d)
  } else {
    // wind-built lip over the drop. It never reaches more than 1.45 m in from the wall, so it cannot hide the goat
    const q = row.cornice > 0
      ? Math.min(row.cornice * (0.85 + 0.2 * noise2(s / 7, side * 3, sd + 6) + 0.15 * noise2(s / 2.3, side, sd + 7)), 1)
      : 0
    const overhang = smoothstep(0.05, 0.35, q)
    if (k < LIPS) {
      const curl = smoothstep(1.7, 2.3, row.sec.a)
      const w = Math.max(overhang, curl)
      if (w > 0) {
        let [along, into] = (overhang > curl ? CORNICE_LIP : CURL_LIP)[k] as [number, number]
        if (overhang > curl) {
          const n = k > 0 && k < 6 ? noise2(s / 1.9, k * 0.8, sd + 9) : 0
          along = (along + 0.38 * n) * Math.max(q, 0.4)
          into = Math.min(into * q + 0.14 * n, 1.45)
        }
        const c = Math.cos(row.sec.a), a = Math.sin(row.sec.a)
        x = lerp(x, Math.max(row.ex + c * along - a * into, row.ex - 1.45), w)
        y = lerp(y, row.ey + a * along + c * into, w)
      }
    } else if (k === LIPS) y += 1.3 * overhang
    else if (k === LIPS + 1) y += 0.6 * overhang
  }
  // inside of a bend: squeeze so rows never cross at the centre of curvature
  if (side * row.kappa > 0) {
    const L = 0.8 / Math.abs(row.kappa)
    if (x > L * 0.5) x = L * 0.5 * (1 + Math.tanh((x - L * 0.5) / (L * 0.5)))
  }
  out.x = x
  out.y = y
  out.theta = 0
  return out
}
