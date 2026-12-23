import * as THREE from 'three'
import { FIT } from '../contract.ts'
import { ARMS, basisQuat, bindInverse, FINGER, handBind, KNUCKLE, THUMB, THUMB_ROOT, type Arm, type Pose } from './skeleton.ts'

/** How a glove sits on a horn. Hand coordinates are (h: wrist to knuckles, n: out of the palm). */

/** Where the horn's centre line passes through a closed fist. */
export const GRIP_H = 0.07
export const GRIP_N = 0.052

/**
 * Curls a finger or thumb chain onto the horn: each segment turns (in `sign` direction from `from`)
 * as far as it can without sinking into the horn. Returns the segment angles.
 */
function wrap(root: readonly [number, number], lengths: readonly number[], radius: number, from: number, sign: number): number[] {
  const clear = FIT.hornRadius + radius - 0.0015
  let x = root[0], y = root[1], angle = from
  return lengths.map((len) => {
    const limit = angle + sign * 1.9
    while (sign * (limit - angle) > 0) {
      const next = angle + sign * 0.02
      const dx = Math.cos(next) * len, dy = Math.sin(next) * len
      const t = THREE.MathUtils.clamp(((GRIP_H - x) * dx + (GRIP_N - y) * dy) / (len * len), 0, 1)
      if (Math.hypot(x + dx * t - GRIP_H, y + dy * t - GRIP_N) < clear) break
      angle = next
    }
    x += Math.cos(angle) * len
    y += Math.sin(angle) * len
    return angle
  })
}

export const FINGER_GRIP = wrap([KNUCKLE, -0.001], FINGER, 0.0112, 0, 1)
export const THUMB_GRIP = wrap([THUMB_ROOT[0], THUMB_ROOT[1]], THUMB, 0.0135, 2.3, -1)
export const FINGER_OPEN = [0.12, 0.3, 0.45]

const binds = ARMS.map((arm) => {
  const f = handBind(arm.side)
  return { ...f, inv: bindInverse(f.h, f.a), flex: new THREE.Vector3().crossVectors(f.h, f.n).normalize() }
})
export const bindOf = (arm: Arm) => binds[arm.side < 0 ? 0 : 1]!

/** Hand rotation from the knuckle direction h and the index-side axis a. */
export function handQuat(arm: Arm, h: THREE.Vector3, a: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  return basisQuat(h, a, out).multiply(bindOf(arm).inv)
}

const q = new THREE.Quaternion(), axis = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3()
/** Writes finger and thumb rotations. grip 1 is wrapped on the horn, 0 is an open waving hand. */
export function curl(arm: Arm, grip: number, pose: Pose): void {
  const b = bindOf(arm), hand = pose.q[arm.hand]!
  axis.copy(b.flex).applyQuaternion(hand)
  arm.fingers.forEach((bone, i) => {
    const open = FINGER_OPEN.slice(0, i + 1).reduce((s, x) => s + x, 0)
    pose.q[bone]!.copy(q.setFromAxisAngle(axis, open + (FINGER_GRIP[i]! - open) * grip)).multiply(hand)
  })
  from.copy(b.thumbDir).applyQuaternion(hand)
  arm.thumb.forEach((bone, i) => {
    const angle = THUMB_GRIP[i]!
    to.copy(b.h).multiplyScalar(Math.cos(angle)).addScaledVector(b.n, Math.sin(angle)).addScaledVector(b.a, 0.1).normalize()
    to.lerp(b.thumbDir, 1 - grip).normalize().applyQuaternion(hand)
    pose.q[bone]!.copy(q.setFromUnitVectors(from, to)).multiply(hand)
  })
}
