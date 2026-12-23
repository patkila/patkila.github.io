import * as THREE from 'three'
import { aimQuat } from './skeleton.ts'

const dir = new THREE.Vector3(), perp = new THREE.Vector3(), a = new THREE.Vector3()

/**
 * Analytic two-bone solve from `root` to `target`, bending toward the `pole` direction.
 * Writes the joint between the bones to `mid` and the reachable end to `end`.
 */
export function twoBone(
  root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3,
  mid: THREE.Vector3, end: THREE.Vector3,
): void {
  dir.subVectors(target, root)
  const raw = dir.length() || 1e-6
  dir.divideScalar(raw)
  const d = THREE.MathUtils.clamp(raw, Math.abs(l1 - l2) + 0.02, l1 + l2 - 1e-4)
  const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
  perp.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize()
  mid.copy(root).addScaledVector(dir, l1 * cos).addScaledVector(perp, l1 * Math.sqrt(1 - cos * cos))
  end.copy(root).addScaledVector(dir, d)
}

const d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), hinge = new THREE.Vector3()

/** Rotations for both bones of a solved limb. The hinge axis is the normal of the bend plane. */
export function limbQuats(
  root: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3, pole: THREE.Vector3,
  inv1: THREE.Quaternion, inv2: THREE.Quaternion, q1: THREE.Quaternion, q2: THREE.Quaternion,
): void {
  d1.subVectors(mid, root).normalize()
  d2.subVectors(end, mid).normalize()
  hinge.crossVectors(pole, a.subVectors(end, root)).normalize()
  aimQuat(d1, hinge, inv1, q1)
  aimQuat(d2, hinge, inv2, q2)
}
