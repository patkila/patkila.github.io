import * as THREE from 'three'
import { LEGS, type Rig } from './skeleton.ts'

/**
 * Analytic leg IK: given where a hoof sole should be (goat space), pose shoulder, elbow, knee and pastern.
 * The upper bone swings with the leg and folds as it shortens; the lower two are two-bone IK.
 */
type YZ = { y: number; z: number }

const v = new THREE.Vector3(), w = new THREE.Vector3(), S = new THREE.Vector3(), T = new THREE.Vector3()
const Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0)
const roll = new THREE.Quaternion(), tilt = new THREE.Quaternion()
const world = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()]
const parentQ = new THREE.Quaternion()

const angle = (y: number, z: number) => Math.atan2(-z, -y) // from straight down, forward positive

/** Middle joint of a two-bone chain from a to c; `bend` +1 points it back (+Z), -1 forward. */
function twoBone(a: YZ, c: YZ, l1: number, l2: number, bend: number, out: YZ): YZ {
  let dy = c.y - a.y, dz = c.z - a.z
  const d = Math.min(Math.max(Math.hypot(dy, dz), Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
  const n = Math.hypot(dy, dz) || 1
  dy /= n; dz /= n
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - x * x, 0))
  out.y = a.y + dy * x + bend * dz * h
  out.z = a.z + dz * x - bend * dy * h
  return out
}

const info = LEGS.map((leg) => {
  const [s, e, k, f, h] = leg.joints.map((p) => new THREE.Vector3(...p)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
  const dirs = [e.clone().sub(s), k.clone().sub(e), f.clone().sub(k)]
  return {
    front: leg.front,
    dirs,
    len: dirs.map((d) => d.length()) as [number, number, number],
    pastern: f.clone().sub(h),
    hoofRest: h,
    d0: f.distanceTo(s),
    a0: angle(f.y - s.y, f.z - s.z),
    u0: angle(e.y - s.y, e.z - s.z),
  }
})

export const hoofRest = (i: number) => info[i]!.hoofRest

const O: YZ = { y: 0, z: 0 }, C: YZ = { y: 0, z: 0 }, E: YZ = { y: 0, z: 0 }, K: YZ = { y: 0, z: 0 }

/**
 * Poses leg i so its sole is at `hoof`. `curl` folds the pastern backwards (swing), `ground` is the
 * surface normal in goat space for a planted hoof. The rig's torso matrices must be up to date.
 */
export function solveLeg(rig: Rig, i: number, hoof: THREE.Vector3, curl: number, ground: THREE.Vector3): void {
  const leg = info[i]!
  const n = i as 0 | 1 | 2 | 3
  const up = rig.bones[`up${n}`], mid = rig.bones[`mid${n}`], can = rig.bones[`can${n}`], foot = rig.bones[`hoof${n}`]
  up.parent!.getWorldQuaternion(parentQ)
  S.copy(up.position).applyMatrix4(up.parent!.matrixWorld)

  // the pastern follows the ground when planted and curls back in the swing
  tilt.setFromUnitVectors(v.set(0, 1, 0), ground)
  world[3]!.setFromAxisAngle(X, -curl).premultiply(tilt)
  T.copy(leg.pastern).applyQuaternion(world[3]!).add(hoof)

  // solve in the plane through the shoulder and the fetlock
  const dx = T.x - S.x, dy = T.y - S.y
  roll.setFromAxisAngle(Z, Math.atan2(dx, -dy))
  C.y = -Math.hypot(dx, dy)
  C.z = T.z - S.z
  O.y = 0; O.z = 0
  const [l1, l2, l3] = leg.len
  const lower = (l2 + l3) * 0.996
  const reach = l1 + lower
  let d = Math.hypot(C.y, C.z)
  if (d > reach) { C.y *= reach / d; C.z *= reach / d; d = reach }
  if (d < 0.2) { C.y = -0.2; C.z = 0; d = 0.2 }
  const bend = leg.front ? 1 : -1
  const a = leg.u0 + (angle(C.y, C.z) - leg.a0) * 0.85 - bend * 1.25 * Math.max(1 - d / leg.d0, -0.08)
  E.y = -Math.cos(a) * l1
  E.z = -Math.sin(a) * l1
  if (Math.hypot(C.y - E.y, C.z - E.z) > lower) twoBone(O, C, l1, lower, bend, E)
  twoBone(E, C, l2, l3, -bend, K)
  // the fetlock the chain can actually reach
  let ty = C.y - K.y, tz = C.z - K.z
  const tl = Math.hypot(ty, tz) || 1
  ty /= tl; tz /= tl

  w.set(leg.dirs[0]!.x * 0.6, E.y, E.z).normalize() // shoulders keep their splay
  world[0]!.setFromUnitVectors(v.copy(leg.dirs[0]!).normalize(), w).premultiply(roll)
  w.set(0, K.y - E.y, K.z - E.z).normalize()
  world[1]!.setFromUnitVectors(v.copy(leg.dirs[1]!).normalize(), w).premultiply(roll)
  world[2]!.setFromUnitVectors(v.copy(leg.dirs[2]!).normalize(), w.set(0, ty, tz)).premultiply(roll)

  up.quaternion.copy(parentQ).invert().multiply(world[0]!)
  mid.quaternion.copy(world[0]!).invert().multiply(world[1]!)
  can.quaternion.copy(world[1]!).invert().multiply(world[2]!)
  foot.quaternion.copy(world[2]!).invert().multiply(world[3]!)
}
