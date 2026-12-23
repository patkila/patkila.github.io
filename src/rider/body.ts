import * as THREE from 'three'
import { ellipsoid, prim, roundCone, type Prim, type Sdf, type Vec3 } from '../util/sdfMesh.ts'
import { MAT } from './material.ts'
import { box, linear, soft } from './parts.ts'
import { ARMS, bind, CHEST, FINGER, handBind, HEAD, KNUCKLE, LEGS, NECK, PELVIS, SPINE, THUMB } from './skeleton.ts'

/** The organic parts of the rider: jacket, lederhosen, socks, boots, gloves, head. Returns one geometry per garment. */

const v = (i: number): Vec3 => bind[i]!.toArray()
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const add = (a: Vec3, b: THREE.Vector3, s: number): Vec3 => [a[0] + b.x * s, a[1] + b.y * s, a[2] + b.z * s]

/** Adds cloth creases that run across `axis`, fading out `r` metres from `c`. */
function creased(d: Sdf, c: Vec3, r: number, axis: Vec3, amp = 0.005, freq = 120): Sdf {
  return (x, y, z) => {
    const dx = x - c[0], dy = y - c[1], dz = z - c[2]
    const f = 1 - (dx * dx + dy * dy + dz * dz) / (r * r)
    const base = d(x, y, z)
    if (f <= 0) return base
    const t = dx * axis[0] + dy * axis[1] + dz * axis[2]
    return base + amp * f * Math.sin(t * freq + 2.2 * Math.sin(dx * 41 + dz * 53))
  }
}

const RED = linear(0x9e2b20), RED_DARK = linear(0x86231b)
const HOSE = linear(0x52341f), HOSE_DARK = linear(0x40281a)
const GLOVE = linear(0xc69457), CUFF = linear(0x2e1a0d) // boot collar
const SOCK = linear(0xd9cdb0)
const BOOT = linear(0x4a2c17), SOLE = linear(0x17110d)
const SKIN = linear(0xc48464), CHEEK = linear(0xb95f4c), NOSE = linear(0xbc6a52), LIP = linear(0x8a4238)
const STACHE = linear(0x7a4a28), GREY = linear(0x9b8a78), HAIR = linear(0x74512f)

function jacket(): THREE.BufferGeometry {
  const c = (col: number[], k = 0.05) => ({ k, attr: { color: col } })
  const prims: Prim[] = [
    prim(PELVIS, ellipsoid([0, 1.015, 0.012], [0.158, 0.06, 0.118]), c(RED_DARK, 0.04)),
    prim(SPINE, creased(ellipsoid([0, 1.11, 0.008], [0.142, 0.11, 0.104]), [0, 1.08, 0], 0.22, [0, 1, 0.2], 0.006, 115), c(RED)),
    prim(CHEST, ellipsoid([0, 1.265, 0.008], [0.172, 0.14, 0.122]), c(RED, 0.06)),
    prim(CHEST, ellipsoid([0, 1.355, 0.018], [0.188, 0.09, 0.108]), c(RED, 0.06)),
    prim(CHEST, roundCone([0, 1.45, 0.018], [0, 1.49, 0.014], 0.074, 0.066), c(RED_DARK, 0.025)),
  ]
  for (const a of ARMS) {
    const s = v(a.upper), e = v(a.fore), w = v(a.hand)
    const dir: Vec3 = [a.side * 0.643, -0.766, 0]
    prims.push(
      prim(a.clav, roundCone([a.side * 0.05, 1.435, 0.02], [a.side * 0.165, 1.42, 0.014], 0.056, 0.052), c(RED, 0.05)),
      prim(a.upper, ellipsoid(mix(s, e, 0.08), [0.06, 0.06, 0.062]), c(RED, 0.04)),
      prim(a.upper, creased(roundCone(mix(s, e, 0.08), e, 0.051, 0.041), e, 0.14, dir), c(RED, 0.035)),
      prim(a.fore, creased(roundCone(e, mix(e, w, 0.76), 0.043, 0.034), e, 0.15, dir), c(RED, 0.03)),
      prim(a.fore, roundCone(mix(e, w, 0.6), mix(e, w, 0.77), 0.038, 0.036), c(RED_DARK, 0.012)),
    )
  }
  return soft(prims, MAT.wool, 0.013, box(0.03, [-0.59, 0.93, -0.14], [0.59, 1.55, 0.14]))
}

function hose(): THREE.BufferGeometry {
  const c = (col: number[], k = 0.04) => ({ k, attr: { color: col } })
  const prims: Prim[] = [
    prim(PELVIS, ellipsoid([0, 0.955, 0.008], [0.146, 0.085, 0.108]), c(HOSE, 0.05)),
    prim(PELVIS, ellipsoid([0, 0.885, 0.0], [0.07, 0.07, 0.082]), c(HOSE_DARK, 0.04)),
  ]
  for (const l of LEGS) {
    const h = v(l.thigh), k = v(l.shin)
    prims.push(
      prim(PELVIS, ellipsoid([l.side * 0.068, 0.915, 0.04], [0.082, 0.092, 0.08]), c(HOSE)),
      prim(l.thigh, creased(roundCone(mix(h, k, 0.06), mix(h, k, 0.94), 0.086, 0.062), h, 0.17, [0.3 * l.side, 1, 0], 0.006, 140), c(HOSE, 0.035)),
      prim(l.thigh, roundCone(mix(h, k, 0.9), mix(h, k, 0.99), 0.066, 0.064), c(HOSE_DARK, 0.008)),
    )
  }
  return soft(prims, MAT.felt, 0.0125, box(0.03, [-0.2, 0.46, -0.1], [0.2, 1.05, 0.13])) // suede
}

function socks(): THREE.BufferGeometry {
  const prims: Prim[] = []
  for (const l of LEGS) {
    const k = v(l.shin), a = v(l.foot)
    const c = (col: number[], kk = 0.03) => ({ k: kk, attr: { color: col } })
    prims.push(
      prim(l.shin, roundCone(mix(k, a, -0.02), mix(k, a, 0.75), 0.052, 0.042), c(SOCK)),
      prim(l.shin, ellipsoid(add(mix(k, a, 0.27), new THREE.Vector3(0, 0, 1), 0.016), [0.052, 0.11, 0.054]), c(SOCK)),
      prim(l.shin, roundCone(mix(k, a, 0.04), mix(k, a, 0.13), 0.064, 0.064), c(linear(0x3d5c38), 0.006)),
    )
  }
  return soft(prims, MAT.knit, 0.012, box(0.03, [-0.19, 0.15, -0.07], [0.19, 0.54, 0.07]))
}

function boots(): THREE.BufferGeometry[] {
  const uppers: Prim[] = [], soles: Prim[] = []
  for (const l of LEGS) {
    const k = v(l.shin), a = v(l.foot), x = a[0]
    const c = (col: number[], kk = 0.025) => ({ k: kk, attr: { color: col } })
    uppers.push(
      prim(l.shin, roundCone(mix(k, a, 0.68), a, 0.056, 0.054), c(BOOT)),
      prim(l.shin, roundCone(mix(k, a, 0.66), mix(k, a, 0.71), 0.064, 0.064), c(CUFF, 0.008)),
      prim(l.foot, roundCone([x, 0.062, 0.028], [x, 0.052, -0.115], 0.056, 0.048), c(BOOT, 0.035)),
    )
    soles.push(
      prim(l.foot, ellipsoid([x, 0.022, -0.045], [0.066, 0.022, 0.13]), c(SOLE, 0.012)),
      prim(l.foot, ellipsoid([x, 0.016, 0.03], [0.058, 0.026, 0.05]), c(SOLE, 0.012)),
    )
  }
  const around = box(0.03, [-0.19, 0, -0.17], [0.19, 0.3, 0.09])
  return [soft(uppers, MAT.leather, 0.012, around), soft(soles, MAT.leather, 0.012, around)]
}

function gloves(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  for (const arm of ARMS) {
    const f = handBind(arm.side), w = v(arm.hand)
    const at = (h: number, n: number, a: number): Vec3 => add(add(add(w, f.h, h), f.n, n), f.a, a)
    const c = { k: 0.014, attr: { color: GLOVE } }
    const palm: Prim[] = [
      prim(arm.hand, roundCone(at(-0.012, 0, 0), at(0.02, 0, 0), 0.031, 0.027), c),
      prim(arm.hand, roundCone(at(0.02, 0, 0.022), at(KNUCKLE - 0.006, -0.002, 0.033), 0.019, 0.0145), c),
      prim(arm.hand, roundCone(at(0.02, 0, 0.004), at(KNUCKLE, -0.003, 0.011), 0.019, 0.0145), c),
      prim(arm.hand, roundCone(at(0.02, 0, -0.016), at(KNUCKLE - 0.002, -0.003, -0.011), 0.019, 0.0145), c),
      prim(arm.hand, roundCone(at(0.02, 0, -0.026), at(KNUCKLE - 0.012, -0.002, -0.031), 0.018, 0.013), c),
      prim(arm.hand, roundCone(at(0.012, 0.008, 0.022), at(0.032, 0.012, 0.031), 0.022, 0.016), c),
    ]
    out.push(soft(palm, MAT.leather, 0.0063, box(0.05, w, at(KNUCKLE, 0, 0)), 0.012))
    // one mesh per finger so neighbours never web together
    const offsets = [0.033, 0.0112, -0.0112, -0.032] as const
    offsets.forEach((o, i) => {
      const r = i === 3 ? 0.0108 : 0.012
      let h = KNUCKLE - 0.004
      const prims = arm.fingers.map((bone, s) => {
        const next = KNUCKLE + FINGER.slice(0, s + 1).reduce((a, b) => a + b, 0) - (s === 2 ? r * 0.8 : 0)
        const p = prim(bone, roundCone(at(h, -0.001, o), at(next, -0.001, o), r - s * 0.0007, r - (s + 1) * 0.0007), { k: 0.004, attr: { color: GLOVE } })
        h = next
        return p
      })
      out.push(soft(prims, MAT.leather, 0.0056, box(0.022, at(KNUCKLE, 0, o), at(h, 0, o)), 0.005))
    })
    const root = bind[arm.thumb[0]]!.toArray(), mid = bind[arm.thumb[1]]!.toArray()
    out.push(soft([
      prim(arm.thumb[0], roundCone(root, mid, 0.017, 0.0135), { k: 0.006, attr: { color: GLOVE } }),
      prim(arm.thumb[1], roundCone(mid, add(mid, f.thumbDir, THUMB[1] - 0.008), 0.0132, 0.0112), { k: 0.006, attr: { color: GLOVE } }),
    ], MAT.leather, 0.0056, box(0.03, root, add(mid, f.thumbDir, THUMB[1])), 0.006))
  }
  return out
}

function head(): THREE.BufferGeometry[] {
  const c = (col: number[], k = 0.02) => ({ k, attr: { color: col } })
  const face: Prim[] = [
    prim(NECK, roundCone([0, 1.465, 0.018], [0, 1.585, 0.004], 0.056, 0.053), c(SKIN, 0.03)),
    prim(HEAD, ellipsoid([0, 1.655, 0.004], [0.089, 0.1, 0.098]), c(SKIN, 0.03)),
    prim(HEAD, ellipsoid([0, 1.603, -0.022], [0.072, 0.058, 0.07]), c(SKIN, 0.035)),
    prim(HEAD, ellipsoid([0, 1.565, -0.062], [0.032, 0.024, 0.03]), c(SKIN, 0.022)),
    prim(HEAD, roundCone([0, 1.662, -0.088], [0, 1.625, -0.118], 0.011, 0.017), c(NOSE, 0.016)),
    prim(HEAD, ellipsoid([0, 1.684, -0.074], [0.064, 0.017, 0.026]), c(SKIN)),
    prim(HEAD, ellipsoid([0, 1.578, -0.084], [0.022, 0.008, 0.012]), c(LIP, 0.008)),
  ]
  const hair: Prim[] = [
    prim(HEAD, ellipsoid([0, 1.65, 0.048], [0.092, 0.075, 0.068]), c(HAIR, 0.03)),
    prim(HEAD, ellipsoid([0, 1.61, 0.052], [0.07, 0.045, 0.05]), c(HAIR, 0.03)),
  ]
  const stache: Prim[] = []
  for (const s of [-1, 1]) {
    face.push(
      prim(HEAD, ellipsoid([s * 0.045, 1.625, -0.062], [0.03, 0.026, 0.028]), c(CHEEK, 0.024)),
      prim(HEAD, ellipsoid([s * 0.022, 1.625, -0.1], [0.012, 0.011, 0.012]), c(NOSE, 0.01)),
      prim(HEAD, ellipsoid([s * 0.091, 1.645, 0.008], [0.013, 0.032, 0.022]), c(CHEEK, 0.01)),
    )
    hair.push(
      prim(HEAD, ellipsoid([s * 0.078, 1.628, -0.022], [0.016, 0.045, 0.026]), c(HAIR, 0.012)),
      prim(HEAD, roundCone([s * 0.016, 1.69, -0.098], [s * 0.064, 1.694, -0.078], 0.0095, 0.006), c(STACHE, 0.008)),
    )
    stache.push(
      prim(HEAD, roundCone([s * 0.004, 1.603, -0.11], [s * 0.045, 1.588, -0.099], 0.019, 0.016), c(STACHE, 0.012)),
      prim(HEAD, roundCone([s * 0.045, 1.588, -0.099], [s * 0.082, 1.587, -0.075], 0.016, 0.008), c(STACHE, 0.008)),
      prim(HEAD, roundCone([s * 0.082, 1.587, -0.075], [s * 0.103, 1.612, -0.062], 0.008, 0.003), c(GREY, 0.008)),
    )
  }
  return [
    soft(face, MAT.skin, 0.0078, box(0.02, [-0.11, 1.43, -0.14], [0.11, 1.76, 0.11])),
    soft(hair, MAT.hair, 0.01, box(0.02, [-0.1, 1.56, -0.11], [0.1, 1.73, 0.12])),
    soft(stache, MAT.hair, 0.0062, box(0.02, [-0.11, 1.56, -0.13], [0.11, 1.63, -0.05])),
  ]
}

export const bodyParts = (): THREE.BufferGeometry[] => [jacket(), hose(), socks(), ...boots(), ...gloves(), ...head()]
