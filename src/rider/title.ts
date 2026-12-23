import * as THREE from 'three'
import { handQuat } from './hands.ts'
import { HEAD, type Arm } from './skeleton.ts'

/**
 * The title screen pose, the first picture of the game: sat back with both fists on the horns, turning
 * with the goat's head, and now and then tipping his hat with the hand farther from the camera.
 */

/** Spine lean at rest; negative is back from upright. */
export const TITLE_LEAN = -0.04
/** How far forward of the saddle mount he sits; riding uses 0.1. */
export const TITLE_SEAT = 0.02

/** The title camera looks from the goat's left, so the far hand is the right one. */
export const titleTips = (arm: Arm, time: number) => arm.side > 0 && time % 9 > 7.1 && time % 9 < 8.4

const line = new THREE.Vector3()

/**
 * The goat looks about on the title and swings its horns with its head. Returns the yaw of the grip line
 * and its sideways offset from the saddle: turned and shifted by these he never ends up with a horn in his ribs.
 */
export function followHorns(
  left: THREE.Vector3, rightGrip: THREE.Vector3, seat: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3,
): { yaw: number; side: number } {
  line.subVectors(rightGrip, left)
  const yaw = Math.atan2(line.dot(fwd), line.dot(right))
  line.addVectors(left, rightGrip).multiplyScalar(0.5).sub(seat)
  return { yaw, side: line.dot(right) }
}

const dir = new THREE.Vector3()

/** Wrist position and hand rotation at the hat brim. */
export function tipHand(
  arm: Arm, joints: THREE.Vector3[], up: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3,
  outPos: THREE.Vector3, outQ: THREE.Quaternion,
): void {
  outPos.copy(joints[HEAD]!).addScaledVector(up, 0.155).addScaledVector(fwd, 0.17).addScaledVector(right, arm.side * 0.14)
  dir.copy(right).multiplyScalar(-arm.side).addScaledVector(up, 0.25).addScaledVector(fwd, -0.35)
  handQuat(arm, dir, up, outQ)
}
