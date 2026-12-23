import * as THREE from 'three'
import { noise2, smoothstep } from '../util/math.ts'
import { ellipsoid, prim, roundCone, sdfMesh, type Prim, type Sdf } from '../util/sdfMesh.ts'
import { B, enlarge, EYE, LEGS, type BoneName, type V3 } from './skeleton.ts'

/**
 * The goat's flesh as soft primitives. Two skins: `bodyGeometry` (torso, neck, legs, tail) and
 * `faceGeometry` (head, ears, lower jaw), both carrying color, aFur (hair length, m) and aFlow (hair direction).
 */
const p = (bone: BoneName, d: Sdf, fur: number, k = 0.06): Prim => prim(B[bone], d, { k, attr: { fur: [fur] } })

function torso(): Prim[] {
  return [
    p('chest', ellipsoid([0, 0.875, -0.23], [0.24, 0.268, 0.3]), 0.07, 0.09),
    p('chest', ellipsoid([0, 0.83, -0.39], [0.17, 0.205, 0.17]), 0.11, 0.08),
    p('chest', ellipsoid([0, 1.035, -0.25], [0.125, 0.105, 0.21]), 0.06, 0.08),
    p('chest', roundCone([0, 1.0, -0.22], [0, 1.0, 0.12], 0.128, 0.122), 0.045, 0.09),
    p('hips', roundCone([0, 1.0, 0.1], [0, 1.01, 0.36], 0.122, 0.125), 0.045, 0.09),
    p('body', ellipsoid([0, 0.9, 0.06], [0.232, 0.215, 0.3]), 0.07, 0.09),
    p('belly', ellipsoid([0, 0.785, -0.05], [0.195, 0.165, 0.25]), 0.1, 0.09),
    p('hips', ellipsoid([0, 0.95, 0.3], [0.2, 0.188, 0.23]), 0.055, 0.08),
    p('hips', ellipsoid([0, 1.02, 0.41], [0.075, 0.085, 0.12]), 0.05, 0.05),
    // the two haunches stand proud either side of the spine
    p('hips', ellipsoid([-0.112, 0.965, 0.415], [0.1, 0.122, 0.14], [0.3, 0, -0.25]), 0.045, 0.03),
    p('hips', ellipsoid([0.112, 0.965, 0.415], [0.1, 0.122, 0.14], [0.3, 0, 0.25]), 0.045, 0.03),
  ]
}

function neck(): Prim[] {
  return [
    p('neck1', roundCone([0, 0.96, -0.42], [0, 1.17, -0.585], 0.175, 0.118), 0.09, 0.08),
    p('neck2', roundCone([0, 1.17, -0.585], [0, 1.345, -0.72], 0.118, 0.082), 0.08, 0.05),
    p('neck1', roundCone([0, 0.88, -0.47], [0, 1.16, -0.65], 0.085, 0.045), 0.12, 0.07),
  ]
}

function legs(): Prim[] {
  const out: Prim[] = []
  LEGS.forEach((leg, i) => {
    const n = i as 0 | 1 | 2 | 3
    const [S, E, K, F, H] = leg.joints
    const x = leg.side
    const pastern: V3 = [H[0], 0.066, H[2] + 0.012]
    if (leg.front) {
      out.push(
        p('chest', ellipsoid([x * 0.15, 0.875, -0.33], [0.102, 0.2, 0.145], [0.35, 0, 0]), 0.06, 0.06),
        p(`up${n}`, roundCone([x * 0.15, 0.8, -0.36], E, 0.104, 0.07), 0.045, 0.05),
        p(`mid${n}`, roundCone(E, K, 0.074, 0.041), 0.028, 0.028),
        p(`can${n}`, ellipsoid(K, [0.046, 0.054, 0.05]), 0.016, 0.02),
        p(`can${n}`, roundCone(K, F, 0.037, 0.034), 0.014, 0.012),
      )
    } else {
      out.push(
        p(`up${n}`, ellipsoid([x * 0.17, 0.87, 0.39], [0.125, 0.215, 0.175], [0.45, 0, 0]), 0.085, 0.045),
        p(`up${n}`, roundCone([x * 0.16, 0.86, 0.34], E, 0.11, 0.072), 0.075, 0.045),
        p(`mid${n}`, roundCone(E, K, 0.082, 0.04), 0.038, 0.03),
        p(`can${n}`, roundCone([K[0], K[1] + 0.015, K[2] + 0.008], [K[0], K[1] - 0.045, K[2] - 0.006], 0.048, 0.037), 0.018, 0.02),
        p(`can${n}`, roundCone(K, F, 0.039, 0.034), 0.015, 0.012),
      )
    }
    out.push(
      p(`can${n}`, ellipsoid([F[0], F[1], F[2] + 0.004], [0.043, 0.043, 0.05]), 0.02, 0.016),
      p(`hoof${n}`, roundCone(F, pastern, 0.036, 0.045), 0.022, 0.014),
    )
  })
  return out
}

const tail = (): Prim[] => [
  p('tail', roundCone([0, 1.06, 0.54], [0, 1.16, 0.675], 0.052, 0.04), 0.075, 0.02),
  p('tail', roundCone([0, 1.16, 0.675], [0, 1.26, 0.7], 0.042, 0.018), 0.11, 0.02),
]

function head(): Prim[] {
  const out = [
    p('head', ellipsoid([0, 1.4, -0.79], [0.09, 0.092, 0.11]), 0.014, 0.04),
    p('head', roundCone([0, 1.392, -0.85], [0, 1.278, -0.995], 0.066, 0.047), 0.006, 0.035),
    p('head', ellipsoid([0, 1.262, -1.012], [0.05, 0.047, 0.052]), 0.002, 0.025),
    p('head', ellipsoid([0, 1.238, -1.028], [0.038, 0.022, 0.034]), 0, 0.014),
  ]
  for (const x of [-1, 1]) {
    const ear = x < 0 ? 'earL' : 'earR'
    out.push(
      p('head', ellipsoid([x * 0.052, 1.432, -0.858], [0.043, 0.024, 0.05], [-0.5, 0, x * 0.18]), 0.012, 0.018),
      p('head', ellipsoid([x * 0.044, 1.34, -0.835], [0.042, 0.058, 0.066], [0.6, 0, 0]), 0.014, 0.035),
      p('head', ellipsoid([x * 0.027, 1.272, -1.045], [0.019, 0.016, 0.022]), 0.001, 0.012),
      p(ear, roundCone([x * 0.074, 1.43, -0.765], [x * 0.12, 1.424, -0.755], 0.02, 0.024), 0.012, 0.012),
      p(ear, ellipsoid([x * 0.175, 1.41, -0.742], [0.078, 0.014, 0.038], [0.25, x * 0.2, -x * 0.24]), 0.01, 0.022),
    )
  }
  return out
}

const jaw = (): Prim[] => [
  p('jaw', roundCone([0, 1.29, -0.855], [0, 1.206, -0.992], 0.04, 0.026), 0.006, 0.02),
  p('jaw', ellipsoid([0, 1.2, -0.985], [0.027, 0.022, 0.032]), 0.004, 0.016),
  p('jaw', roundCone([-0.044, 1.315, -0.81], [-0.018, 1.235, -0.93], 0.028, 0.02), 0.012, 0.02),
  p('jaw', roundCone([0.044, 1.315, -0.81], [0.018, 1.235, -0.93], 0.028, 0.02), 0.012, 0.02),
  p('beard1', roundCone([0, 1.21, -0.945], [0, 1.13, -0.935], 0.022, 0.012), 0.05, 0.016),
]

// ---- paint

const C = {
  coat: new THREE.Color(0xa17145), light: new THREE.Color(0xc0925f), pale: new THREE.Color(0xdfcba6),
  dorsal: new THREE.Color(0x3a2517), leg: new THREE.Color(0x3b2a1f), chest: new THREE.Color(0x6e4c31),
  face: new THREE.Color(0x66482f), stripe: new THREE.Color(0xe6d5b4), muzzle: new THREE.Color(0xcbb795),
  nose: new THREE.Color(0x231a18), earIn: new THREE.Color(0xb07c6e),
}

type Paint = (pos: THREE.Vector3, n: THREE.Vector3, fur: number, color: THREE.Color, flow: THREE.Vector3) => number

const paintBody: Paint = (v, n, fur, c, flow) => {
  const ax = Math.abs(v.x)
  const mottle = noise2(v.z * 9 + v.x * 4, v.y * 9, 3)
  c.copy(C.coat).lerp(C.light, smoothstep(0.1, 0.9, mottle))
  // dark chest and throat, pale underside
  c.lerp(C.chest, smoothstep(-0.34, -0.52, v.z) * smoothstep(1.3, 1.05, v.y) * 0.85)
  c.lerp(C.pale, smoothstep(0.82, 0.68, v.y + mottle * 0.03) * smoothstep(-0.38, -0.22, v.z))
  // flank stripe where the flank turns under
  c.lerp(C.chest, Math.exp(-(((v.y - 0.8 - mottle * 0.015) / 0.035) ** 2)) * smoothstep(0.12, 0.2, ax) * smoothstep(0.32, 0.2, Math.abs(v.z - 0.02)))
  // rump patch, then the dark saddle line over it
  const rump = smoothstep(0.46, 0.54, v.z) * smoothstep(0.74, 0.86, v.y) * smoothstep(1.11, 1.0, v.y + ax * 0.9) * smoothstep(0.15, 0.08, ax)
  c.lerp(C.pale, rump)
  // the split between the thighs, and a shadow that curves under each haunch
  c.lerp(C.leg, smoothstep(0.05, 0.008, ax) * smoothstep(0.42, 0.52, v.z) * smoothstep(1.0, 0.9, v.y) * 0.95)
  const crease = Math.exp(-(((Math.hypot((ax - 0.11) * 1.2, v.y - 0.98) - 0.16) / 0.028) ** 2)) * smoothstep(0.4, 0.5, v.z) * smoothstep(0.96, 0.86, v.y)
  c.lerp(C.dorsal, crease * 0.6)
  // sunlit crown of each haunch
  c.lerp(C.light, Math.exp(-((Math.hypot(ax - 0.14, v.y - 1.0, v.z - 0.45) / 0.09) ** 2)) * 0.7)
  const dorsal = smoothstep(0.1, 0.035, ax + mottle * 0.014) * smoothstep(0.3, 0.75, n.y) * smoothstep(0.98, 1.06, v.y)
  c.lerp(C.dorsal, dorsal * 0.92)
  // neck mane
  const mane = smoothstep(-0.34, -0.46, v.z) * smoothstep(1.0, 1.12, v.y) * smoothstep(0.1, 0.03, ax) * smoothstep(0.1, 0.5, n.y + n.z)
  c.lerp(C.dorsal, mane * 0.8)
  // dark legs with a pale band above the hooves
  const leg = smoothstep(0.68, 0.5, v.y + mottle * 0.02)
  c.lerp(C.leg, leg)
  c.lerp(C.muzzle, leg * smoothstep(0.15, 0.1, v.y) * smoothstep(0.05, 0.075, v.y) * 0.7)
  // the tail is a dark flag over the pale patch, white only underneath
  const flag = smoothstep(0.53, 0.58, v.z) * smoothstep(1.03, 1.08, v.y)
  c.lerp(C.dorsal, flag * smoothstep(-0.7, -0.1, n.y))

  // hair grows down and back; straight down on the legs
  flow.set(0, -0.72, 0.7)
  if (v.y < 0.62) flow.set(0, -1, 0.12)
  // on the haunches the coat sweeps down and round the thigh
  if (v.z > 0.24 && v.y > 0.62 && v.y < 1.04) flow.set(Math.sign(v.x) * smoothstep(0.02, 0.16, ax) * 0.55, -0.8, 0.5)
  if (v.z < -0.42) flow.set(0, -0.9, 0.42)
  if (v.z > 0.54 && v.y > 1.04) flow.set(0, 0.5, 0.85)
  // shaggy skirt, haunch breeches, mane
  const under = smoothstep(0.25, -0.35, n.y) * smoothstep(0.55, 0.66, v.y) * smoothstep(0.92, 0.78, v.y)
  fur = Math.max(fur, 0.12 * under)
  const breeches = smoothstep(0.34, 0.48, v.z) * smoothstep(0.58, 0.7, v.y) * smoothstep(0.98, 0.84, v.y)
  // shorter at the back of the thighs so their shape reads from the chase camera
  fur = Math.max(fur, 0.11 * breeches * (1 - 0.35 * smoothstep(0.45, 0.55, v.z)))
  fur = Math.max(fur, 0.14 * mane)
  if (dorsal > 0.5 && v.z < -0.05) fur = Math.max(fur, 0.07)
  return fur * (0.9 + 0.25 * noise2(v.z * 23, v.x * 23 + v.y * 17, 5))
}

const paintFace: Paint = (v, n, fur, c, flow) => {
  const ax = Math.abs(v.x)
  const mottle = noise2(v.z * 30 + v.x * 11, v.y * 30, 9)
  c.copy(C.face).lerp(C.coat, smoothstep(-0.83, -0.74, v.z) + mottle * 0.15)
  // coordinates along the muzzle: t runs poll -> nose
  const t = (-(v.y - 1.45) * 0.6 - (v.z + 0.76) * 0.8) / 0.4
  c.lerp(C.dorsal, smoothstep(0.028, 0.008, ax) * smoothstep(0.1, 0.3, n.y - n.z) * 0.7)
  // the two pale alpine face stripes, eye to muzzle
  const stripe = smoothstep(0.016, 0.005, Math.abs(ax - (0.052 - 0.028 * t))) * smoothstep(0.1, 0.28, t) * smoothstep(1.02, 0.85, t) * smoothstep(-0.2, 0.3, n.y)
  c.lerp(C.stripe, stripe)
  c.lerp(C.muzzle, smoothstep(0.66, 0.84, t + mottle * 0.04))
  c.lerp(C.stripe, smoothstep(0.02, 0.0, Math.abs(Math.hypot(v.x * 0.9 - Math.sign(v.x) * EYE[0] * 0.9, v.y - EYE[1], v.z - EYE[2]) - 0.044)) * 0.45)
  c.lerp(C.nose, smoothstep(-1.035, -1.056, v.z) * smoothstep(1.228, 1.245, v.y) * smoothstep(0.052, 0.03, ax))
  c.lerp(C.nose, smoothstep(0.015, 0.007, Math.hypot(ax - 0.026, v.y - 1.272, (v.z + 1.066) * 0.7))) // nostrils
  c.lerp(C.nose, smoothstep(0.009, 0.003, Math.abs(v.y - 1.229 - (v.z + 1.0) * -0.45)) * smoothstep(-0.95, -0.98, v.z)) // lips
  if (ax > 0.11 && v.y > 1.35) c.lerp(n.y < -0.1 || n.z < -0.55 ? C.earIn : C.chest, 0.85)
  if (v.y < 1.19 && v.z > -0.97) c.copy(C.chest).lerp(C.dorsal, 0.35) // beard
  flow.set(0, 0.55, 0.83)
  if (ax > 0.1) flow.set(Math.sign(v.x), -0.1, 0)
  if (v.y < 1.2) flow.set(0, -1, 0.1)
  if (v.z < -1.04) return 0
  return fur * smoothstep(0.03, 0.055, Math.hypot(ax - EYE[0], v.y - EYE[1], v.z - EYE[2]))
}

function dress(geo: THREE.BufferGeometry, paint: Paint): THREE.BufferGeometry {
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), fur = geo.getAttribute('fur')
  const count = pos.count
  const color = new Float32Array(count * 3), len = new Float32Array(count), flow = new Float32Array(count * 3)
  const v = new THREE.Vector3(), n = new THREE.Vector3(), f = new THREE.Vector3(), c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i)
    n.fromBufferAttribute(nor, i)
    len[i] = paint(v, n, fur.getX(i), c, f)
    f.addScaledVector(n, -f.dot(n))
    if (f.lengthSq() < 1e-4) f.set(0, 0, 1).addScaledVector(n, -n.z)
    f.normalize()
    c.toArray(color, i * 3)
    f.toArray(flow, i * 3)
  }
  geo.deleteAttribute('fur')
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3))
  geo.setAttribute('aFur', new THREE.BufferAttribute(len, 1))
  geo.setAttribute('aFlow', new THREE.BufferAttribute(flow, 3))
  return geo
}

/** `coarse` multiplies the grid cell for the lower quality levels. */
export function bodyGeometry(coarse: number): THREE.BufferGeometry {
  return dress(sdfMesh([...torso(), ...neck(), ...legs(), ...tail()], {
    cell: 0.0208 * coarse, spread: 0.028, bounds: [[-0.36, 0.02, -0.82], [0.36, 1.45, 0.73]],
  }), paintBody)
}

/** Head and jaw are meshed apart so the mouth can open. */
export function faceGeometry(coarse: number): { head: THREE.BufferGeometry; jaw: THREE.BufferGeometry } {
  const o = { cell: 0.0092 * coarse, spread: 0.012 }
  return {
    head: enlarge(dress(sdfMesh(head(), { ...o, bounds: [[-0.29, 1.19, -1.1], [0.29, 1.53, -0.66]] }), paintFace)),
    jaw: enlarge(dress(sdfMesh(jaw(), { ...o, bounds: [[-0.1, 1.09, -1.06], [0.1, 1.37, -0.76]] }), paintFace)),
  }
}
