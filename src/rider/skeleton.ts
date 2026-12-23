import * as THREE from 'three'

/**
 * The rider's bones and the one pose format shared by riding, ragdoll and remount blend:
 * a pelvis position plus a world rotation per bone. Bind rotations are identity, so a bone's
 * rotation maps bind space to world, and fk() derives every joint without ever stretching a limb.
 */
export type V3 = [number, number, number]

/** Upper arm, forearm, thigh, shin lengths. */
export const LEN = { upper: 0.305, fore: 0.27, thigh: 0.43, shin: 0.425 }

/** A-pose arm direction for the right side; mirror x for the left. */
export const ARM: V3 = [0.643, -0.766, 0]

const names: string[] = []
const parents: number[] = []
export const bind: THREE.Vector3[] = []
function bone(name: string, parent: number, p: V3): number {
  names.push(name)
  parents.push(parent)
  bind.push(new THREE.Vector3(...p))
  return names.length - 1
}

export const PELVIS = bone('pelvis', -1, [0, 0.95, 0])
export const SPINE = bone('spine', PELVIS, [0, 1.07, 0.005])
export const CHEST = bone('riderChest', SPINE, [0, 1.22, 0.01])
export const NECK = bone('neck', CHEST, [0, 1.46, 0.015])
export const HEAD = bone('head', NECK, [0, 1.56, 0])
export const HAT = bone('hat', HEAD, [0, 1.71, 0])
export const FEATHER = bone('feather', HAT, [0.098, 1.725, 0.02])

export interface Arm { side: number; clav: number; upper: number; fore: number; hand: number; fingers: [number, number, number]; thumb: [number, number] }
export interface Leg { side: number; thigh: number; shin: number; foot: number; tail: number }

/** Finger segment lengths and thumb segment lengths. */
export const FINGER = [0.04, 0.032, 0.028] as const
export const THUMB = [0.04, 0.034] as const

/** Hand-local frame in bind pose: h runs wrist to knuckles, a to the index side, n out of the palm. */
export function handBind(side: number) {
  const h = new THREE.Vector3(side * ARM[0], ARM[1], 0)
  const a = new THREE.Vector3(0, 0, -1)
  const n = side > 0 ? new THREE.Vector3().crossVectors(a, h) : new THREE.Vector3().crossVectors(h, a)
  const thumbDir = h.clone().multiplyScalar(0.75).addScaledVector(a, 0.6).addScaledVector(n, 0.15).normalize()
  return { h, a, n, thumbDir }
}

export const KNUCKLE = 0.088
/** Thumb root in (h, n, a) hand coordinates. */
export const THUMB_ROOT: V3 = [0.03, 0.012, 0.03]

function arm(side: number): Arm {
  const tag = side < 0 ? 'L' : 'R'
  const clav = bone('clav' + tag, CHEST, [side * 0.035, 1.405, 0.01])
  const s: V3 = [side * 0.185, 1.41, 0.012]
  const upper = bone('upper' + tag, clav, s)
  const along = (l: number): V3 => [s[0] + side * ARM[0] * l, s[1] + ARM[1] * l, s[2]]
  const fore = bone('fore' + tag, upper, along(LEN.upper))
  const wrist = along(LEN.upper + LEN.fore)
  const hand = bone('hand' + tag, fore, wrist)
  const f = handBind(side)
  const at = (h: number, n: number, a: number): V3 => [
    wrist[0] + f.h.x * h + f.n.x * n + f.a.x * a,
    wrist[1] + f.h.y * h + f.n.y * n + f.a.y * a,
    wrist[2] + f.h.z * h + f.n.z * n + f.a.z * a,
  ]
  const f1 = bone('f1' + tag, hand, at(KNUCKLE, 0, 0))
  const f2 = bone('f2' + tag, f1, at(KNUCKLE + FINGER[0], 0, 0))
  const f3 = bone('f3' + tag, f2, at(KNUCKLE + FINGER[0] + FINGER[1], 0, 0))
  const root = at(...THUMB_ROOT)
  const t1 = bone('t1' + tag, hand, root)
  const t2 = bone('t2' + tag, t1, [
    root[0] + f.thumbDir.x * THUMB[0], root[1] + f.thumbDir.y * THUMB[0], root[2] + f.thumbDir.z * THUMB[0],
  ])
  return { side, clav, upper, fore, hand, fingers: [f1, f2, f3], thumb: [t1, t2] }
}

function leg(side: number): Leg {
  const tag = side < 0 ? 'L' : 'R'
  const thigh = bone('thigh' + tag, PELVIS, [side * 0.098, 0.92, 0])
  const shin = bone('shin' + tag, thigh, [side * 0.12, 0.5, -0.012])
  const foot = bone('foot' + tag, shin, [side * 0.138, 0.085, 0.012])
  const tail = bone('tail' + tag, PELVIS, [side * 0.065, 1.0, 0.115])
  return { side, thigh, shin, foot, tail }
}

export const ARMS = [arm(-1), arm(1)] as const
export const LEGS = [leg(-1), leg(1)] as const
export const BONES = names.length
export const boneName = (i: number) => names[i]!
export const parentOf = (i: number) => parents[i]!

export interface Pose { pos: THREE.Vector3; q: THREE.Quaternion[] }
export const createPose = (): Pose => ({ pos: new THREE.Vector3(), q: Array.from({ length: BONES }, () => new THREE.Quaternion()) })

const t = new THREE.Vector3()
/** Position of bone i's joint from its parent's, already in `joints`. */
export function joint(pose: Pose, joints: THREE.Vector3[], i: number): THREE.Vector3 {
  const p = parents[i]!
  if (p < 0) return joints[i]!.copy(pose.pos)
  t.subVectors(bind[i]!, bind[p]!).applyQuaternion(pose.q[p]!)
  return joints[i]!.copy(joints[p]!).add(t)
}
/** Fills every joint. Parents precede children in the table. */
export function fk(pose: Pose, joints: THREE.Vector3[]): void {
  for (let i = 0; i < BONES; i++) joint(pose, joints, i)
}
export const createJoints = () => Array.from({ length: BONES }, () => new THREE.Vector3())

const m = new THREE.Matrix4()
const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3()
/** Rotation whose +Y is `dir` and whose +X is `ref` made perpendicular to it. */
export function basisQuat(dir: THREE.Vector3, ref: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  by.copy(dir).normalize()
  bx.copy(ref).addScaledVector(by, -ref.dot(by))
  if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0).addScaledVector(by, -by.x)
  bx.normalize()
  bz.crossVectors(bx, by)
  return out.setFromRotationMatrix(m.makeBasis(bx, by, bz))
}
/** Maps the bind pair (dir0, ref0) onto a posed pair: inv0 = basisQuat(dir0, ref0).invert(). */
export function aimQuat(dir: THREE.Vector3, ref: THREE.Vector3, inv0: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
  return basisQuat(dir, ref, out).multiply(inv0)
}
export const bindInverse = (dir: THREE.Vector3, ref: THREE.Vector3) => basisQuat(dir, ref, new THREE.Quaternion()).invert()
