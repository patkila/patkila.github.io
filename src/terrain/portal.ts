import * as THREE from 'three'
import { curvePoint, type CurvePoint, type Track, type TrackFrame } from '../track.ts'
import { noise2, smoothstep } from '../util/math.ts'
import { createRow, fillRow, LIPS, outerDist, outerPoint, type Row, type Span } from './profile.ts'
import type { Built } from './chunk.ts'

const K = 30, HALF = 40, ARCH = 20, RINGS = 22
const CREST = 16 // half width of the top edge of the face

export interface Mouth {
  s: number
  frame: TrackFrame
  row: Row // the covered cross-section just inside
  inner: THREE.Vector2[] // the tube wall at the mouth, left floor edge over the arch to the right one, in frame x/y
  normal: THREE.Vector2[] // unit, pointing out of the tube
}

/** The outline of one mouth. dir -1 is the entrance (faces uphill), +1 the exit. */
export function mouthShape(track: Track, span: Span, dir: -1 | 1): Mouth {
  const s = dir < 0 ? span.in : span.out
  const row = fillRow(track, s + (dir < 0 ? 0.01 : -0.01), [span], createRow())
  const frame: TrackFrame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  track.frame(s, frame)
  const p = new THREE.Vector3()
  const wall = (side: -1 | 1, t: number) => {
    // on the displaced surface, so no slit opens between the face and the tube
    track.surface(s, side * (row.sec.floor + (row.uMax - row.sec.floor) * t), p).sub(frame.pos)
    return new THREE.Vector2(p.dot(frame.right), p.dot(frame.up))
  }
  const inner: THREE.Vector2[] = []
  for (let i = 0; i <= HALF; i++) inner.push(wall(-1, i / HALF))
  const a = inner[HALF]!, z = wall(1, 1)
  for (let i = 1; i < ARCH; i++) {
    const t = i / ARCH
    inner.push(new THREE.Vector2().lerpVectors(a, z, t).add(new THREE.Vector2(0, Math.sin(t * Math.PI) * 1.2)))
  }
  for (let i = HALF; i >= 0; i--) inner.push(wall(1, i / HALF))
  const normal = inner.map((q, c) => {
    const l = inner[Math.max(c - 1, 0)]!, h = inner[Math.min(c + 1, inner.length - 1)]!
    const n = new THREE.Vector2(h.y - l.y, l.x - h.x).normalize()
    if (n.x * q.x + n.y * (q.y - row.sec.R) < 0) n.negate()
    return n
  })
  return { s, frame, row, inner, normal }
}

/**
 * The daylight in an exit, seen from inside: a warm sheet over the opening that hides the unlit landscape
 * far off and dissolves as the camera closes in. Faces uphill, so it is never seen from outside.
 */
export function buildGlow(track: Track, span: Span): Built {
  const { frame, row, inner } = mouthShape(track, span, 1)
  const origin = frame.pos.clone().addScaledVector(frame.up, row.sec.R)
  const pos: number[] = [0, 0, 0], edge: number[] = [0], index: number[] = []
  const p = new THREE.Vector3()
  inner.forEach((q, i) => {
    p.set(0, 0, 0).addScaledVector(frame.right, q.x * 1.05).addScaledVector(frame.up, (q.y - row.sec.R) * 1.05)
    pos.push(p.x, p.y, p.z)
    edge.push(1)
    index.push(0, 1 + ((i + 1) % inner.length), 1 + i)
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))
  g.setIndex(index)
  g.computeBoundingSphere()
  return { geometry: g, origin }
}

export const createGlowMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    attribute float aEdge;
    varying float vEdge, vA;
    void main() {
      vEdge = aEdge;
      float d = distance( cameraPosition, modelMatrix[3].xyz );
      vA = smoothstep( 15.0, 40.0, d ) * ( 1.0 - smoothstep( 130.0, 170.0, d ) );
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`,
  fragmentShader: /* glsl */ `
    varying float vEdge, vA;
    void main() {
      gl_FragColor = vec4( mix( vec3( 4.5, 3.5, 2.2 ), vec3( 1.5, 1.1, 0.7 ), vEdge * vEdge ), vA );
    }`,
})

// the ice ring round a mouth, as [out from the tube wall, forward out of the face]; the outer two rows carry snow
const RING = [[-0.16, -1.1], [-0.14, 0.4], [0, 1.1], [0.45, 1.4], [1, 2.3], [2.1, 2.5], [3.2, 1.5], [3.9, -0.5]]
const ICE_ROWS = 4

/**
 * The mountain face around one tunnel mouth: fills everything between the tube and the mountain's outline,
 * rings the opening with a thick ice collar and heaps a snow drift along its foot.
 */
export function buildPortal(track: Track, span: Span, dir: -1 | 1): Built {
  const { s, frame, row, inner, normal } = mouthShape(track, span, dir)
  const pt: CurvePoint = { x: 0, y: 0, theta: 0 }
  // outline of the mountain per side, as the chunk rows beside the mouth draw it
  const outline = [-1, 1].map((side) => Array.from({ length: K }, (_, k) => ({ ...outerPoint(track.seed, row, side, k, K, pt), d: outerDist(k, K) })))
  const outer = (side: 0 | 1, d: number, to: THREE.Vector2) => {
    const o = outline[side]!
    let k = 1
    while (k < K - 1 && o[k]!.d < d) k++
    const a = o[k - 1]!, b = o[k]!, t = Math.min(Math.max((d - a.d) / (b.d - a.d), 0), 1)
    return to.set((side ? 1 : -1) * (a.x + (b.x - a.x) * t), a.y + (b.y - a.y) * t)
  }

  // where on the outline each point of the opening reaches to
  const rim: THREE.Vector2[] = []
  const wall = (side: 0 | 1, t: number) => rim.push(outer(side, CREST + (180 - CREST) * (1 - t) ** 2, new THREE.Vector2()))
  for (let i = 0; i <= HALF; i++) wall(0, i / HALF)
  const top = [outer(0, CREST, new THREE.Vector2()), outer(1, CREST, new THREE.Vector2())]
  for (let i = 1; i < ARCH; i++) {
    const t = i / ARCH
    rim.push(new THREE.Vector2().lerpVectors(top[0]!, top[1]!, t).setY(top[0]!.y + (top[1]!.y - top[0]!.y) * t + Math.sin(t * Math.PI) * (5 + 5 * noise2(t * 5, s / 9, track.seed + 70))))
  }
  for (let i = HALF; i >= 0; i--) wall(1, i / HALF)

  const cols = inner.length
  const pos = new Float32Array(cols * (RINGS + 1) * 3), aUv = new Float32Array(cols * (RINGS + 1) * 4), aMix = new Float32Array(cols * (RINGS + 1) * 4)
  const origin = frame.pos.clone(), p = new THREE.Vector3(), q = new THREE.Vector2()
  const sWrap = s % 1024
  const bend = new THREE.Vector2()
  for (let c = 0; c < cols; c++) {
    // leave the tube straight outwards before turning to the outline, so the face never cuts across the opening
    const from = inner[c]!
    bend.set(from.x, from.y - row.sec.R).setLength(Math.min(from.distanceTo(rim[c]!) * 0.45, 45)).add(from)
    for (let v = 0; v <= RINGS; v++) {
      const t = (v / RINGS) ** 1.6
      q.copy(from).multiplyScalar((1 - t) ** 2).addScaledVector(bend, 2 * t * (1 - t)).addScaledVector(rim[c]!, t * t)
      // back to nothing at the outline, where the face has to meet the flank rows
      const reach = Math.sin(Math.PI * Math.min(t * 1.15, 1) * 0.87) * smoothstep(1, 0.7, t)
      const along = c * 0.9, out = q.distanceTo(inner[c]!)
      // buttresses and ledges, plus a frozen overhang right at the lip
      // tall buttresses running up the face, broken by ledges
      const crag = reach * (6.5 * (1 - Math.abs(noise2(along / 8, out / 24, track.seed + 71))) ** 3 + 1.8 * (1 - Math.abs(noise2(along / 5, out / 3.5, track.seed + 72))) ** 2 + 0.8 * noise2(along / 2.5, out / 2.5, track.seed + 75))
      const lip = Math.exp(-(((t - 0.035) / 0.03) ** 2)) * (1.3 + noise2(along / 3, 0, track.seed + 73))
      const jag = v < RINGS ? noise2(along / 3, out / 3, track.seed + 74) * 0.8 * smoothstep(1, 5, out) : 0
      p.copy(frame.pos).addScaledVector(frame.right, q.x + jag).addScaledVector(frame.up, q.y + jag).addScaledVector(frame.fwd, dir * (crag + lip))
      p.sub(origin)
      const i = v * cols + c
      p.toArray(pos, i * 3)
      aUv.set([sWrap + out, along - cols * 0.45, 0, 0], i * 4)
      aMix.set([0, 0, dir < 0 ? 0.12 : 0, smoothstep(0.5, 3, out)], i * 4)
    }
  }
  const index: number[] = []
  for (let v = 0; v < RINGS; v++) for (let c = 0; c < cols - 1; c++) {
    const a = v * cols + c, b = a + cols
    if (dir < 0) index.push(a, a + 1, b, b, a + 1, b + 1)
    else index.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const verts = [Array.from(pos), Array.from(aUv), Array.from(aMix)] as const
  const v3 = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), mid = new THREE.Vector3()

  /** Appends a grid of points, wound so that its middle faces `toward`. */
  function grid(nr: number, nc: number, toward: THREE.Vector3, at: (r: number, c: number, to: THREE.Vector3) => { uv: number[]; mix: number[] }): void {
    const base = verts[0].length / 3
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const { uv, mix } = at(r, c, v3)
      v3.sub(origin)
      verts[0].push(v3.x, v3.y, v3.z)
      verts[1].push(...uv)
      verts[2].push(...mix)
    }
    const read = (r: number, c: number, to: THREE.Vector3) => to.fromArray(verts[0], (base + r * nc + c) * 3)
    const r = Math.floor(nr / 2), c = Math.floor(nc / 2)
    read(r, c, mid)
    const flip = read(r, c + 1, e1).sub(mid).cross(read(r + 1, c, e2).sub(mid)).dot(toward) < 0
    for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
      const a = base + r * nc + c, b = a + nc
      if (flip) index.push(a, b, a + 1, a + 1, b, b + 1)
      else index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }

  // the collar: snow on the outside, a sharp edge to the ice that lines the opening
  const ring = [...RING.slice(0, ICE_ROWS), RING[ICE_ROWS - 1]!, ...RING.slice(ICE_ROWS)]
  const out = frame.fwd.clone().multiplyScalar(dir)
  grid(ring.length, inner.length, out, (r, c, to) => {
    const q = inner[c]!, n = normal[c]!, [wide, deep] = ring[r] as [number, number]
    // slim at the floor, where the goat comes through
    const size = 0.15 + 0.85 * smoothstep(0.5, 4.5, q.y)
    const k = r >= ICE_ROWS ? r - 1 : r
    // lumpy, hand-sized and boulder-sized: nothing a lathe would make
    const rough = k > 1 && r < ring.length - 1 ? noise2(c / 3.5, k * 0.9, track.seed + 76) + 0.6 * noise2(c / 1.3, k * 2.3, track.seed + 78) : 0
    const w = wide * size * (1 + 0.55 * rough)
    to.copy(frame.pos).addScaledVector(frame.right, q.x + n.x * w).addScaledVector(frame.up, q.y + n.y * w)
      .addScaledVector(out, deep * (0.5 + 0.5 * size) + 0.45 * rough)
    const snow = r >= ICE_ROWS
    return { uv: [sWrap + c * 0.7, 30 + wide + deep * 0.3, 0, 0], mix: snow ? [0, 0, 0.05, 0] : [1, 0.4, 0.1, 0] }
  })

  // the drift along the foot, following the flanks as they meet the face: [metres out from the face, height]
  const DRIFT = [[5.5, -0.4], [3.6, 0.5], [2.2, 1.5], [1.1, 2.3], [0.1, 2.6], [-1, 1.8]]
  const rows = DRIFT.map(([ahead]) => fillRow(track, s + dir * Math.max(ahead!, 0.01), [span], createRow()))
  const frames = DRIFT.map(([ahead]) => track.frame(s + dir * ahead!, { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }))
  for (const side of [-1, 1] as const) {
    grid(DRIFT.length, K - LIPS + 2, frame.up, (r, c, to) => {
      const k = c + LIPS - 2
      outerPoint(track.seed, rows[r]!, side, k, K, pt)
      const taper = smoothstep(0, 4, c) * smoothstep(90, 50, outerDist(k, K))
      const lift = DRIFT[r]![1]! * (1 + 0.55 * noise2(k / 2.3, side, track.seed + 77)) * taper - 0.3 * (1 - taper)
      to.copy(frames[r]!.pos).addScaledVector(frames[r]!.right, side * pt.x).addScaledVector(frames[r]!.up, pt.y + lift)
      return { uv: [sWrap + dir * DRIFT[r]![0]!, side * (row.uMax + outerDist(k, K)), 0, 0], mix: [0, 0, 0, 0] }
    })
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts[0], 3))
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(verts[1], 4))
  g.setAttribute('aMix', new THREE.Float32BufferAttribute(verts[2], 4))
  g.setIndex(index)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return { geometry: g, origin }
}
