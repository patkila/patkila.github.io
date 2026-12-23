import * as THREE from 'three'
import { FIT } from '../contract.ts'
import { clamp, lerp, smoothstep } from '../util/math.ts'
import { loft, rigid } from './parts.ts'
import { B } from './skeleton.ts'

/**
 * The rack: up and back out of the skull, down through the rider's fists at FIT.gripR, then curling
 * back up to the tips. Twisted like a markhor's, knobbed like an ibex's, smooth where a fist closes.
 */
const curve = new THREE.CatmullRomCurve3(
  [[0.046, 1.45, -0.805], [0.078, 1.6, -0.78], [0.14, 1.69, -0.65], [0.245, 1.648, -0.475], FIT.gripR,
    [0.47, 1.492, -0.405], [0.58, 1.482, -0.32], [0.668, 1.545, -0.225], [0.69, 1.665, -0.2], [0.655, 1.76, -0.268]]
    .map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal')

const length = curve.getLength()
/** Arc-length parameter of the grip on the curve. */
const gripAt = (() => {
  const at = new THREE.Vector3(...FIT.gripR), q = new THREE.Vector3()
  let best = Infinity, u = 0
  for (let i = 0; i <= 400; i++) {
    const d = curve.getPointAt(i / 400, q).distanceToSquared(at)
    if (d < best) { best = d; u = i / 400 }
  }
  return u
})()
/** Unit vector along the horn at the grip (right side), towards the tip. */
export const GRIP_AXIS = curve.getTangentAt(gripAt, new THREE.Vector3())

const RINGS = 150, SIDES = 16
const dark = new THREE.Color(0x33251a), ring = new THREE.Color(0xc7ae86), mid = new THREE.Color(0x7d6347), tip = new THREE.Color(0x241a13)

export function horn(side: -1 | 1): THREE.BufferGeometry {
  // parallel transport keeps the leading face steady round the bends; it starts facing forward
  const front = new THREE.Vector3(0, 0, -1), t = new THREE.Vector3(), prev = curve.getTangentAt(0), turn = new THREE.Quaternion()
  front.addScaledVector(prev, -front.dot(prev)).normalize()
  const fronts = Array.from({ length: RINGS + 1 }, (_, i) => {
    curve.getTangentAt(i / RINGS, t)
    front.applyQuaternion(turn.setFromUnitVectors(prev, t))
    prev.copy(t)
    return front.clone()
  })
  const n1 = new THREE.Vector3(), n2 = new THREE.Vector3()
  const g = loft(RINGS, SIDES, (u, a, out, color) => {
    curve.getPointAt(u, out)
    curve.getTangentAt(u, t)
    n2.copy(fronts[Math.round(u * RINGS)]!)
    n1.crossVectors(t, n2)
    const free = smoothstep(0.03, 0.1, Math.abs(u - gripAt) * length) // 0 under the fist
    const base = u < gripAt
      ? lerp(0.068, FIT.hornRadius, smoothstep(0, gripAt, u) ** 0.8)
      : lerp(FIT.hornRadius, 0.004, ((u - gripAt) / (1 - gripAt)) ** 1.9)
    const phase = (u * length) / 0.054 + 0.18 * Math.sin(u * 31)
    const knob = Math.sin(Math.PI * Math.pow(phase - Math.floor(phase), 0.6)) ** 3
    const lead = 0.18 + 0.82 * clamp(Math.sin(a) * 1.6 + 0.2, 0, 1)
    // the flattened section and its keel wind round the horn
    const wind = u * length * 9 * free
    const keel = 0.2 * free * Math.max(0, Math.cos(a - Math.PI / 2 - u * length * 9)) ** 8
    const r = base * (1 + (0.03 + 0.24 * free * lead) * knob * smoothstep(1, 0.82, u) + keel)
    const x = Math.cos(a - wind) * r * lerp(1, 0.82, free), y = Math.sin(a - wind) * r * lerp(1, 1.14, free)
    const c = Math.cos(wind), s = Math.sin(wind)
    out.addScaledVector(n1, x * c - y * s).addScaledVector(n2, x * s + y * c)
    color.copy(dark).lerp(mid, smoothstep(0.05, 0.45, u)).lerp(ring, knob * 0.85 * smoothstep(0.02, 0.2, u)).lerp(tip, smoothstep(0.76, 0.97, u))
    color.multiplyScalar((0.9 + 0.2 * Math.abs(Math.sin(a * 9 + u * 7))) * (1 + keel * 1.2))
    out.x *= side
  })
  // the loft winds inwards with this frame, and mirroring flips it once more
  if (side > 0) {
    const idx = g.getIndex()!
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1)
      idx.setX(i + 1, idx.getX(i + 2))
      idx.setX(i + 2, b)
    }
  }
  g.computeVertexNormals()
  return rigid(g, B.head)
}
