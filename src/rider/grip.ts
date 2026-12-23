import * as THREE from 'three'
import { clamp, damp, type Spring } from '../util/math.ts'
import { GRIP_H, GRIP_N } from './hands.ts'
import { twoBone } from './ik.ts'
import { LEN, type Arm } from './skeleton.ts'

/**
 * One hand on one horn: where the wrist goes, which way the knuckles and thumb face, how far the elbow
 * swivels. The ride pose owns the saddle frame and the joints; this only reads them.
 */

export interface Grip { pos: THREE.Vector3; axis: THREE.Vector3; h: THREE.Vector3; a: THREE.Vector3; wrist: THREE.Vector3; sign: number; flip: number; swivel: number }

interface Saddle {
  up: THREE.Vector3; fwd: THREE.Vector3; right: THREE.Vector3; seatPos: THREE.Vector3
  joints: THREE.Vector3[]; turn: Spring
}

const v = () => new THREE.Vector3()
const SWIVELS = [0, -0.35, 0.35, -0.7, 0.7, -1.05, 1.05]
/** How far the elbow hangs below the shoulder, radians. */
const ELBOW_DROP = 0.65

export function createGripSolver({ up, fwd, right, seatPos, joints, turn }: Saddle) {
  const tmp = v(), tmp2 = v(), tmp3 = v(), pole = v(), mid = v(), end = v(), swing = v(), trial = v()

  /** Hand frame and wrist target for one horn, knuckles following the line from `from` to `to`. */
  function aimGrip(arm: Arm, g: Grip, from: THREE.Vector3, to = g.pos): void {
    tmp.subVectors(to, from).normalize()
    g.h.copy(tmp).addScaledVector(g.axis, -tmp.dot(g.axis))
    // a horn pointing straight along the arm leaves no knuckle direction: favour forward and down
    const weak = Math.max(0, 0.55 - g.h.length())
    tmp2.copy(fwd).addScaledVector(up, -0.3).addScaledVector(right, arm.side * 0.25)
    tmp2.addScaledVector(g.axis, -tmp2.dot(g.axis)).normalize()
    // never let the fallback cancel the arm direction, or the knuckles would fold back past the wrist
    const along = g.h.lengthSq()
    if (along > 1e-6) tmp2.addScaledVector(g.h, -Math.min(tmp2.dot(g.h), 0) / along)
    g.h.addScaledVector(tmp2, weak).normalize()
    g.a.copy(g.axis).multiplyScalar(g.sign)
    tmp2.crossVectors(g.a, g.h).multiplyScalar(arm.side) // palm normal
    g.wrist.copy(g.pos).addScaledVector(g.h, -GRIP_H).addScaledVector(tmp2, -GRIP_N)
  }

  /** Elbows down and in, so the forearms splay out to the horns; the inside one flares back as it pulls. Returns `pole`. */
  function elbowBase(arm: Arm): THREE.Vector3 {
    const pull = Math.max(0, turn.x * arm.side)
    return pole.copy(right).multiplyScalar(arm.side * (pull * 0.4 - 0.15)).addScaledVector(up, -1).addScaledVector(fwd, -0.15 - pull * 0.55).normalize()
  }

  /** The elbow pole as last swivelled. */
  const elbowPole = (arm: Arm, g: Grip) =>
    elbowBase(arm).applyAxisAngle(tmp.subVectors(g.pos, joints[arm.upper]!).normalize(), g.swivel)

  /** Settles elbow, wrist and knuckles together for one pole. Returns the wrist bend. */
  function settle(arm: Arm, g: Grip, s: THREE.Vector3, elbowPole: THREE.Vector3): number {
    aimGrip(arm, g, s)
    for (let it = 0; ; it++) {
      twoBone(s, g.wrist, LEN.upper, LEN.fore, elbowPole, mid, end)
      if (it === 3) break
      tmp3.copy(g.wrist)
      aimGrip(arm, g, mid, tmp3)
    }
    return tmp.subVectors(g.wrist, mid).angleTo(g.h)
  }

  /** Swings the elbow round the shoulder-wrist line to where it hangs below the shoulder, clear of the ribs, with an easy wrist. */
  function elbow(arm: Arm, g: Grip, s: THREE.Vector3, base: THREE.Vector3, dt: number, fresh: boolean): void {
    swing.subVectors(g.pos, s).normalize()
    let best = 0, cost = Infinity
    for (const angle of SWIVELS) {
      const bend = settle(arm, g, s, trial.copy(base).applyAxisAngle(swing, angle))
      tmp.subVectors(mid, s)
      const drop = Math.asin(clamp(-tmp.dot(up) / LEN.upper, -1, 1))
      const out = tmp.dot(right) * arm.side
      const c = bend + Math.max(0, bend - 0.8) * 8 + Math.abs(drop - ELBOW_DROP) * 3 + Math.abs(out - 0.11) * 8 + Math.abs(angle) * 0.1
      if (c < cost) { cost = c; best = angle }
    }
    g.swivel = fresh ? best : damp(g.swivel, best, 8, dt)
    base.applyAxisAngle(swing, g.swivel)
  }

  /** Picks which end of the horn the thumb faces so palms sit over and outside it. */
  function thumbSide(arm: Arm, g: Grip, dt: number, fresh: boolean): void {
    tmp.subVectors(g.pos, seatPos).normalize()
    tmp.addScaledVector(g.axis, -tmp.dot(g.axis)).normalize()
    const pref = tmp2.copy(right).multiplyScalar(-arm.side * 0.6).addScaledVector(up, -1)
    const score = tmp3.crossVectors(g.axis, tmp).dot(pref) * arm.side
    // hysteresis in time: a horn waving through the ambiguous angle must not flip the hand
    g.flip = score * g.sign < -0.3 ? g.flip + dt : 0
    if (g.flip > 0.15 || (fresh && score * g.sign < 0)) { g.sign = -g.sign; g.flip = 0 }
  }

  return { elbowBase, elbowPole, settle, elbow, thumbSide }
}
