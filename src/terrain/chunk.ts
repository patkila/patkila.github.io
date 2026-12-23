import * as THREE from 'three'
import { curvePoint, type CurvePoint, type Feature, type Track, type TrackFrame } from '../track.ts'
import { lerp, smoothstep } from '../util/math.ts'
import { createRow, fillRow, LIPS, outerDist, outerPoint, type Row, type Span } from './profile.ts'

/** One slice of the valley, both mountain flanks and the ride surface in a single mesh. */

export const CHUNK = 32

type Pit = Extract<Feature, { kind: 'pit' }>

/** half: ride columns each side of the centre, outer: flank columns each side, rows: segments along s. */
export interface Lod { rows: number; half: number; outer: number }

export interface Built {
  geometry: THREE.BufferGeometry
  origin: THREE.Vector3
}

const MOUTH_EPS = 0.001
const MOUTH_BLEND = 0.3 // metres each side of a tunnel mouth over which snow turns into ice
// extra rows around a pit's ends, relative to the end: a rounded lip, then the drop
const LIP_ROWS = [-0.75, -0.58, -0.45, -0.25, 0.05, 0.4, 0.75]
const SKIRT = 1.6

/**
 * Incremental builder: call step() until it returns a result. Each call does one row, so the caller
 * can stop whenever its time slice is used up.
 */
export function createChunkJob(track: Track, spans: Span[], sun: THREE.Vector3, index: number, lod: Lod): { step(): Built | null } {
  const s0 = index * CHUNK, s1 = s0 + CHUNK
  const ds = CHUNK / lod.rows
  const pits = track.features(s0 - 6, s1 + 6).filter((f): f is Pit => f.kind === 'pit')
  // Rows are a function of s alone, so neighbours agree. One extra row at each end so normals match.
  const ends = pits.flatMap((f) => [f.s0, f.s1])
  const rows: number[] = []
  for (let i = -2; i <= lod.rows + 2; i++) {
    const s = s0 + i * ds
    if (i === 0 || i === lod.rows || !ends.some((e) => Math.abs(s - e) < 0.9)) rows.push(s)
  }
  for (const e of ends) for (const o of LIP_ROWS) {
    if (Math.abs(e + o - s0) > 0.1 && Math.abs(e + o - s1) > 0.1) rows.push(e + o)
  }
  for (const p of spans) for (const m of [p.in, p.out]) {
    for (const o of [-MOUTH_BLEND, -MOUTH_EPS, MOUTH_EPS, MOUTH_BLEND]) rows.push(m + o)
  }
  rows.sort((a, b) => a - b)
  const first = rows.findIndex((s) => s > s0 - 0.01), last = rows.findIndex((s) => s > s1 + 0.01)
  const list = rows.slice(first - 1, last + 1)
  const { half: H, outer: K } = lod
  const rideN = 2 * H + 1
  const cols = 2 * K + rideN
  const R0 = K, R1 = K + rideN - 1 // first and last ride column
  const n = list.length * cols
  const P = new Float64Array(n * 3), uvt = new Float32Array(n * 4), mix = new Float32Array(n * 4)
  const cover: boolean[] = []
  const frame: TrackFrame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  const origin = new THREE.Vector3()
  track.frame(s0 + CHUNK / 2, frame)
  origin.copy(frame.pos)
  const sWrap = Math.floor(s0 / 1024) * 1024
  const rowData: Row = createRow()
  const p = new THREE.Vector3()
  const pt: CurvePoint = { x: 0, y: 0, theta: 0 }
  // outer profile of the current row: [side][k]
  const ox = [new Float64Array(K), new Float64Array(K)], oy = [new Float64Array(K), new Float64Array(K)]
  let row = 0

  /** Is the point (x signed, y) of this cross-section hidden from the sun by the valley side towards it? */
  function sunShade(x: number, y: number, lx: number, ly: number): number {
    if (Math.abs(lx) < 0.02) return 0
    const sg = lx < 0 ? -1 : 1
    const side = sg < 0 ? 0 : 1
    // a lower sun than the real one for longer shadows, lower still across wide valleys
    const m = (ly / Math.abs(lx)) * lerp(0.62, 0.4, smoothstep(18, 45, rowData.ex))
    let over = -9
    for (let k = 0; k < K; k += 1) {
      const dx = (sg * ox[side]![k]! - x) * sg
      if (dx < 1) continue
      over = Math.max(over, oy[side]![k]! - y - m * dx - 0.02 * dx)
    }
    return smoothstep(-0.6, 3.5, over)
  }

  function put(i: number, x: number, y: number): void {
    p.copy(frame.pos).addScaledVector(frame.right, x).addScaledVector(frame.up, y)
    P[i * 3] = p.x - origin.x
    P[i * 3 + 1] = p.y - origin.y
    P[i * 3 + 2] = p.z - origin.z
  }

  function buildRow(r: number): void {
    const s = list[r]!
    fillRow(track, s, spans, rowData)
    const c = rowData.sec, uMax = rowData.uMax
    cover[r] = rowData.cover
    track.frame(s, frame)
    const lx = sun.dot(frame.right), ly = sun.dot(frame.up)
    const caveAmt = track.cave(s)
    // snow runs right up to a tunnel mouth, ice starts inside it
    let inside = 0, mouthDist = Infinity
    for (const p of spans) {
      inside = Math.max(inside, smoothstep(p.in - MOUTH_BLEND, p.in + MOUTH_BLEND, s) * smoothstep(p.out + MOUTH_BLEND, p.out - MOUTH_BLEND, s))
      mouthDist = Math.min(mouthDist, Math.abs(s - p.in), Math.abs(s - p.out))
    }
    const iceAmt = lerp(track.ice(s) * smoothstep(5, 45, mouthDist), Math.max(track.ice(s), caveAmt), inside)
    const caveMix = caveAmt * inside
    const sw = s - sWrap

    for (let side = 0; side < 2; side++) {
      const sg = side ? 1 : -1
      for (let k = 0; k < K; k++) {
        outerPoint(track.seed, rowData, sg, k, K, pt)
        ox[side]![k] = pt.x
        oy[side]![k] = pt.y
      }
    }
    for (let side = 0; side < 2; side++) {
      const sg = side ? 1 : -1
      for (let k = 0; k < K; k++) {
        const col = side ? R1 + 1 + k : K - 1 - k
        const i = r * cols + col
        put(i, sg * ox[side]![k]!, oy[side]![k]!)
        const d = outerDist(k, K)
        uvt[i * 4] = sw
        uvt[i * 4 + 1] = sg * (uMax + d + oy[side]![0]! - rowData.ey)
        uvt[i * 4 + 2] = 0
        uvt[i * 4 + 3] = 0
        // ice streaks hang down the face around a tunnel
        // under cover the first column is the apex of the slot above the tube: ice, like the tube itself
        const apex = rowData.cover && k === 0
        mix[i * 4] = apex ? 1 : rowData.cover ? 0.25 * Math.exp(-d / 20) : 0
        mix[i * 4 + 1] = apex ? caveAmt : 0
        mix[i * 4 + 2] = sunShade(sg * ox[side]![k]!, oy[side]![k]!, lx, ly)
        mix[i * 4 + 3] = apex ? 0 : k < LIPS + 2 && !rowData.cover ? 1 - Math.min(rowData.cornice, 1) : 1
      }
    }

    for (let j = -H; j <= H; j++) {
      const t = Math.abs(j) / H
      const au = uMax * (0.72 * t + 0.28 * t * t)
      const u0 = j < 0 ? -au : au
      // conform the grid to the ragged pit edges: columns follow the sides, rows the ends
      let u = u0, sv = s
      for (const f of pits) {
        if (s < f.s0 - 3 || s > f.s1 + 3 || Math.abs(f.u0) > uMax - 3) continue
        u += track.pitEdge(f, s) * (smoothstep(2.6, 0.8, Math.abs(u0 - f.u0)) + smoothstep(2.6, 0.8, Math.abs(u0 - f.u1)))
      }
      for (const f of pits) {
        const near = smoothstep(2.6, 0.8, Math.abs(s - f.s0)) + smoothstep(2.6, 0.8, Math.abs(s - f.s1))
        if (near > 0) sv += track.pitRagged(f, u) * near * smoothstep(uMax, uMax - 3, Math.abs(u))
      }
      const i = r * cols + K + j + H
      track.surface(sv, u, p)
      P[i * 3] = p.x - origin.x
      P[i * 3 + 1] = p.y - origin.y
      P[i * 3 + 2] = p.z - origin.z
      // displacement along the curve normal: how far below the undisturbed floor this is
      curvePoint(c, Math.abs(u), pt)
      const sg = j < 0 ? -1 : 1
      p.sub(frame.pos)
      const x = p.dot(frame.right), y = p.dot(frame.up)
      const depth = (x - sg * pt.x) * sg * Math.sin(pt.theta) - (y - pt.y) * Math.cos(pt.theta)
      let rim = 0
      for (const f of pits) {
        if (sv < f.s0 - 4 || sv > f.s1 + 4) continue
        const ragged = track.pitRagged(f, u)
        const edge = track.pitEdge(f, sv)
        const dx = Math.max(f.s0 + ragged - sv, sv - f.s1 - ragged, 0)
        const dy = Math.max(f.u0 + edge - u, u - f.u1 - edge, 0)
        const out = Math.hypot(dx, dy)
        rim = Math.max(rim, smoothstep(2.1, 0.5, out))
      }
      uvt[i * 4] = sw + sv - s
      // in a closed tube u wraps after 64 m, a whole number of texture tiles, so the ceiling seam vanishes
      uvt[i * 4 + 1] = u * lerp(1, 32 / uMax, caveAmt)
      uvt[i * 4 + 2] = depth
      uvt[i * 4 + 3] = rim
      mix[i * 4] = iceAmt
      mix[i * 4 + 1] = caveMix
      mix[i * 4 + 2] = sunShade(x, y, lx, ly) * (1 - caveMix)
      mix[i * 4 + 3] = smoothstep(0.9, 1.4, pt.theta)
    }
  }

  function finish(): Built {
    const rows = list.length - 2 // rows that are drawn
    const normals = new Float32Array(n * 3)
    const a = new THREE.Vector3(), b = new THREE.Vector3()
    // columns are differenced within their own segment: flank, ride, flank
    const segments = [[0, K - 1], [R0, R1], [R1 + 1, cols - 1]] as const
    for (let r = 1; r <= rows; r++) {
      // never difference across a tunnel mouth
      const rp = cover[r - 1] === cover[r] ? r - 1 : r
      const rn = cover[r + 1] === cover[r] ? r + 1 : r
      for (const [c0, c1] of segments) for (let c = c0; c <= c1; c++) {
        const l = r * cols + Math.max(c - 1, c0), h = r * cols + Math.min(c + 1, c1)
        const q = rp * cols + c, w = rn * cols + c
        a.set(P[h * 3]! - P[l * 3]!, P[h * 3 + 1]! - P[l * 3 + 1]!, P[h * 3 + 2]! - P[l * 3 + 2]!)
        b.set(P[w * 3]! - P[q * 3]!, P[w * 3 + 1]! - P[q * 3 + 1]!, P[w * 3 + 2]! - P[q * 3 + 2]!)
        a.cross(b).normalize().toArray(normals, (r * cols + c) * 3)
      }
      // the two ride edges meet at the top of a closed tube
      const e0 = r * cols + R0, e1 = r * cols + R1
      if (Math.hypot(P[e0 * 3]! - P[e1 * 3]!, P[e0 * 3 + 1]! - P[e1 * 3 + 1]!, P[e0 * 3 + 2]! - P[e1 * 3 + 2]!) < 0.05) {
        a.fromArray(normals, e0 * 3).add(b.fromArray(normals, e1 * 3)).normalize()
        a.toArray(normals, e0 * 3)
        a.toArray(normals, e1 * 3)
      }
      if (!cover[r]) {
        for (const [i, j] of [[r * cols + K - 1, r * cols + R0], [r * cols + R1 + 1, r * cols + R1]] as const) {
          a.fromArray(normals, i * 3).add(b.fromArray(normals, j * 3)).normalize()
          a.toArray(normals, i * 3)
          a.toArray(normals, j * 3)
        }
      }
    }

    // drawn rows, then a skirt under the first and last one to hide cracks between detail levels
    const total = (rows + 2) * cols
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3)
    const au = new Float32Array(total * 4), am = new Float32Array(total * 4)
    const copy = (from: number, to: number, drop: number) => {
      for (let c = 0; c < cols; c++) {
        const i = from * cols + c, o = to * cols + c
        for (let q = 0; q < 3; q++) {
          pos[o * 3 + q] = P[i * 3 + q]! - normals[i * 3 + q]! * drop
          nor[o * 3 + q] = normals[i * 3 + q]!
        }
        for (let q = 0; q < 4; q++) {
          au[o * 4 + q] = uvt[i * 4 + q]!
          am[o * 4 + q] = mix[i * 4 + q]!
        }
      }
    }
    for (let r = 0; r < rows; r++) copy(r + 1, r, 0)
    copy(1, rows, SKIRT)
    copy(rows, rows + 1, SKIRT)

    const index: number[] = []
    const quad = (a0: number, b0: number, c: number) => {
      const p0 = a0 * cols + c, p1 = b0 * cols + c
      index.push(p0, p0 + 1, p1, p1, p0 + 1, p1 + 1)
    }
    for (let r = 0; r < rows - 1; r++) {
      const same = cover[r + 1] === cover[r + 2]
      for (let c = 0; c < cols - 1; c++) {
        if (!same && (c < R0 || c >= R1)) continue // the mouth face belongs to the portal
        quad(r, r + 1, c)
      }
    }
    for (let c = 0; c < cols - 1; c++) {
      quad(rows, 0, c)
      quad(rows - 1, rows + 1, c)
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    g.setAttribute('aUv', new THREE.BufferAttribute(au, 4))
    g.setAttribute('aMix', new THREE.BufferAttribute(am, 4))
    g.setIndex(index)
    g.computeBoundingSphere()
    return { geometry: g, origin }
  }

  return {
    step() {
      if (row < list.length) {
        buildRow(row++)
        return null
      }
      return finish()
    },
  }
}
