import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { curl } from './hands.ts'
import {
  aimQuat, ARMS, basisQuat, bind, bindInverse, CHEST, FEATHER, HAT, HEAD, LEGS, NECK, PELVIS, SPINE, type Pose,
} from './skeleton.ts'

/**
 * The thrown rider: verlet particles on the joints with rod and range constraints, one track probe
 * per particle per frame. `start(joints, velocities)` then `step(dt, pose)` writes the same Pose
 * the riding solver does, so bones can never stretch.
 */

const P = { pelvis: 0, chest: 1, neck: 2, head: 3, shL: 4, elL: 5, wrL: 6, shR: 7, elR: 8, wrR: 9, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15 } as const
const N = 16
const RADIUS = [0.13, 0.15, 0.08, 0.13, 0.08, 0.06, 0.055, 0.08, 0.06, 0.055, 0.1, 0.08, 0.085, 0.1, 0.08, 0.085]
const ARM_P = [[P.shL, P.elL, P.wrL], [P.shR, P.elR, P.wrR]] as const
const LEG_P = [[P.hipL, P.knL, P.anL], [P.hipR, P.knR, P.anR]] as const

/** [a, b, min, max] as multiples of the rest distance, plus how much of the error to fix per pass. */
type Link = [number, number, number, number, number?]
const LINKS: Link[] = [
  [P.pelvis, P.chest, 1, 1], [P.chest, P.neck, 1, 1], [P.neck, P.head, 1, 1], [P.pelvis, P.neck, 0.88, 1],
  [P.pelvis, P.hipL, 1, 1], [P.pelvis, P.hipR, 1, 1], [P.hipL, P.hipR, 1, 1],
  [P.chest, P.shL, 1, 1], [P.chest, P.shR, 1, 1], [P.shL, P.shR, 1, 1], [P.neck, P.shL, 1, 1], [P.neck, P.shR, 1, 1],
  [P.hipL, P.chest, 0.95, 1.05, 0.5], [P.hipR, P.chest, 0.95, 1.05, 0.5], [P.shL, P.pelvis, 0.93, 1.04, 0.4], [P.shR, P.pelvis, 0.93, 1.04, 0.4],
  [P.head, P.chest, 0.9, 1], [P.head, P.shL, 0.85, 1.15, 0.5], [P.head, P.shR, 0.85, 1.15, 0.5],
  [P.shL, P.elL, 1, 1], [P.elL, P.wrL, 1, 1], [P.shR, P.elR, 1, 1], [P.elR, P.wrR, 1, 1],
  [P.hipL, P.knL, 1, 1], [P.knL, P.anL, 1, 1], [P.hipR, P.knR, 1, 1], [P.knR, P.anR, 1, 1],
]
/** [a, b, metres]: joint limits expressed as minimum spacing. */
const APART: [number, number, number][] = [
  [P.shL, P.wrL, 0.24], [P.shR, P.wrR, 0.24], [P.hipL, P.anL, 0.34], [P.hipR, P.anR, 0.34],
  [P.chest, P.elL, 0.24], [P.chest, P.elR, 0.24], [P.chest, P.knL, 0.36], [P.chest, P.knR, 0.36],
  [P.knL, P.knR, 0.17], [P.anL, P.anR, 0.16], [P.head, P.wrL, 0.19], [P.head, P.wrR, 0.19], [P.pelvis, P.wrL, 0.16], [P.pelvis, P.wrR, 0.16],
]

const v = () => new THREE.Vector3()
const headCentre = new THREE.Vector3(0, 0.1, -0.01)
/** Bind position of each particle, in P order. */
const REST: THREE.Vector3[] = [
  bind[PELVIS]!, bind[CHEST]!, bind[NECK]!, bind[HEAD]!.clone().add(headCentre),
  ...ARMS.flatMap((a) => [bind[a.upper]!, bind[a.fore]!, bind[a.hand]!]),
  ...LEGS.flatMap((l) => [bind[l.thigh]!, bind[l.shin]!, bind[l.foot]!]),
]
const atRest = (i: number) => REST[i]!
const fwdB = new THREE.Vector3(0, 0, -1), backB = new THREE.Vector3(0, 0, 1)
const inv = (from: number, to: number, pole: THREE.Vector3) => {
  const dir = v().subVectors(bind[to]!, bind[from]!).normalize()
  return bindInverse(dir, v().crossVectors(pole, dir).normalize())
}
const armInv = ARMS.map((a) => [inv(a.upper, a.fore, backB), inv(a.fore, a.hand, backB)] as const)
const legInv = LEGS.map((l) => [inv(l.thigh, l.shin, fwdB), inv(l.shin, l.foot, fwdB)] as const)

export function createRagdoll(game: Game) {
  const pos = Array.from({ length: N }, v), prev = Array.from({ length: N }, v)
  const contact = Array.from({ length: N }, () => ({ point: v(), normal: v(), s: 0 }))
  const rest = new Array<number>(LINKS.length).fill(0)
  const probe = createContact()
  const a = v(), b = v(), c = v(), x = v(), y = v(), pole = v()
  let age = 0, sink = false, pit = false, landed = false, acc = 0
  const H = 1 / 120

  /** joints/vel: world position and velocity per bone. */
  function start(joints: THREE.Vector3[], vel: THREE.Vector3[], pose: Pose, swallow: boolean, hole: boolean): void {
    pit = hole
    landed = false
    age = 0
    acc = 0
    sink = swallow
    const set = (i: number, at: THREE.Vector3, velocity: THREE.Vector3) => {
      pos[i]!.copy(at)
      prev[i]!.copy(at).addScaledVector(velocity, -H)
      contact[i]!.s = game.player.s
    }
    const take = (i: number, bone: number) => set(i, joints[bone]!, vel[bone]!)
    take(P.pelvis, PELVIS); take(P.chest, CHEST); take(P.neck, NECK)
    set(P.head, a.copy(headCentre).applyQuaternion(pose.q[HEAD]!).add(joints[HEAD]!), vel[HEAD]!)
    ARMS.forEach((arm, i) => { const [s, e, w] = ARM_P[i]!; take(s, arm.upper); take(e, arm.fore); take(w, arm.hand) })
    LEGS.forEach((leg, i) => { const [h, k, f] = LEG_P[i]!; take(h, leg.thigh); take(k, leg.shin); take(f, leg.foot) })
    LINKS.forEach(([i, j], n) => { rest[n] = bindDistance(i, j) })
  }

  /** Rest length between two particles, from the bind pose so a bent starting pose cannot shorten a limb. */
  function bindDistance(i: number, j: number): number {
    return atRest(i).distanceTo(atRest(j))
  }

  function link(i: number, j: number, min: number, max: number, k: number): void {
    x.subVectors(pos[j]!, pos[i]!)
    const len = x.length()
    const want = len < min ? min : len > max ? max : len
    if (want === len || len < 1e-6) return
    x.multiplyScalar((0.5 * k * (len - want)) / len)
    pos[i]!.add(x)
    pos[j]!.sub(x)
  }

  /** Keeps a knee in front of, or an elbow behind, the line between its neighbours. */
  function hinge(root: number, joint: number, end: number, way: THREE.Vector3): void {
    a.addVectors(pos[root]!, pos[end]!).multiplyScalar(0.5)
    const along = b.subVectors(pos[joint]!, a).dot(way)
    if (along >= 0.02) return
    const push = (0.02 - along) * 0.35
    pos[joint]!.addScaledVector(way, push)
    pos[root]!.addScaledVector(way, -push * 0.5)
    pos[end]!.addScaledVector(way, -push * 0.5)
  }

  /** Torso forward from the pelvis and chest. */
  function facing(out: THREE.Vector3): THREE.Vector3 {
    x.subVectors(pos[P.shR]!, pos[P.shL]!)
    y.subVectors(pos[P.chest]!, pos[P.pelvis]!)
    return out.crossVectors(y, x).normalize()
  }

  function probeAll(): void {
    for (let i = 0; i < N; i++) {
      const k = contact[i]!
      game.track.project(pos[i]!, k.s, probe)
      k.s = probe.s
      k.point.copy(probe.point)
      k.normal.copy(probe.normal)
    }
  }

  function substep(): void {
    const depth = sink ? Math.max(0, age - 0.6) * 0.9 : 0
    for (let i = 0; i < N; i++) {
      const p = pos[i]!, o = prev[i]!
      a.subVectors(p, o).multiplyScalar(0.999).clampLength(0, 45 * H)
      o.copy(p)
      p.add(a)
      p.y -= 9.8 * H * H
    }
    for (let it = 0; it < 5; it++) {
      LINKS.forEach(([i, j, min, max, k], n) => link(i, j, rest[n]! * min, rest[n]! * max, k ?? 1))
      for (const [i, j, min] of APART) link(i, j, min, 1e9, 0.6)
    }
    facing(pole)
    for (const [h, k, f] of LEG_P) hinge(h, k, f, pole)
    pole.negate()
    for (const [s, e, w] of ARM_P) hinge(s, e, w, pole)
    for (let i = 0; i < N; i++) {
      const p = pos[i]!, o = prev[i]!, k = contact[i]!
      const under = a.subVectors(p, k.point).dot(k.normal) - RADIUS[i]! + depth
      if (under >= 0) continue
      p.addScaledVector(k.normal, -under)
      if (i <= P.head && age > 0.2) landed = true
      // snow: kill most of the rebound, keep sliding. The floor of a pit gives a hard fall one bounce back
      b.subVectors(p, o)
      const into = b.dot(k.normal)
      o.addScaledVector(k.normal, into * (pit && into < -4 * H ? 1.35 : 0.8))
      b.subVectors(p, o)
      b.addScaledVector(k.normal, -b.dot(k.normal))
      o.addScaledVector(b, Math.min(0.012 + -under * 1.5, 0.12))
    }
  }

  function write(pose: Pose): void {
    pose.pos.copy(pos[P.pelvis]!)
    x.subVectors(pos[P.hipR]!, pos[P.hipL]!)
    y.subVectors(pos[P.chest]!, pos[P.pelvis]!)
    basisQuat(y, x, pose.q[PELVIS]!)
    x.subVectors(pos[P.shR]!, pos[P.shL]!)
    y.subVectors(pos[P.neck]!, pos[P.chest]!)
    const chest = basisQuat(y, x, pose.q[CHEST]!)
    pose.q[SPINE]!.copy(pose.q[PELVIS]!).slerp(chest, 0.5)
    x.set(1, 0, 0).applyQuaternion(chest)
    y.subVectors(pos[P.head]!, pos[P.neck]!)
    basisQuat(y, x, pose.q[HEAD]!)
    pose.q[NECK]!.copy(chest).slerp(pose.q[HEAD]!, 0.5)
    pose.q[HAT]!.copy(pose.q[HEAD]!)
    pose.q[FEATHER]!.copy(pose.q[HEAD]!)
    facing(c)
    ARMS.forEach((arm, i) => {
      const [s, e, w] = ARM_P[i]!
      pose.q[arm.clav]!.copy(chest)
      a.subVectors(pos[e]!, pos[s]!).add(b.subVectors(pos[e]!, pos[w]!)).addScaledVector(c, -0.08)
      pole.copy(a).normalize()
      x.subVectors(pos[w]!, pos[s]!)
      a.crossVectors(pole, x).normalize()
      aimQuat(b.subVectors(pos[e]!, pos[s]!).normalize(), a, armInv[i]![0], pose.q[arm.upper]!)
      aimQuat(b.subVectors(pos[w]!, pos[e]!).normalize(), a, armInv[i]![1], pose.q[arm.fore]!)
      pose.q[arm.hand]!.copy(pose.q[arm.fore]!)
      curl(arm, 0.3, pose)
    })
    LEGS.forEach((leg, i) => {
      const [h, k, f] = LEG_P[i]!
      a.subVectors(pos[k]!, pos[h]!).add(b.subVectors(pos[k]!, pos[f]!)).addScaledVector(c, 0.08)
      pole.copy(a).normalize()
      x.subVectors(pos[f]!, pos[h]!)
      a.crossVectors(pole, x).normalize()
      aimQuat(b.subVectors(pos[k]!, pos[h]!).normalize(), a, legInv[i]![0], pose.q[leg.thigh]!)
      aimQuat(b.subVectors(pos[f]!, pos[k]!).normalize(), a, legInv[i]![1], pose.q[leg.shin]!)
      pose.q[leg.foot]!.copy(pose.q[leg.shin]!)
      pose.q[leg.tail]!.copy(pose.q[PELVIS]!)
    })
  }

  /** Down a hole: kick his limbs and steer him, sideways only, after the goat. The kicking stops once he hits the floor. */
  function flail(near: THREE.Vector3, vel: THREE.Vector3, dt: number): void {
    const h = Math.min(dt, 0.05)
    a.subVectors(near, pos[P.pelvis]!).setY(0)
    const far = a.length()
    a.multiplyScalar(far > 0.7 ? ((far - 0.7) / far) * Math.min(1, 10 * h) : 0)
    for (let i = 0; i < N; i++) {
      const p = pos[i]!, o = prev[i]!
      // drag his speed towards the goat's, then pull the whole body over without adding speed
      o.lerp(b.copy(p).addScaledVector(vel, -H).setY(o.y), 1 - Math.exp(-3 * h))
      p.add(a)
      o.add(a)
    }
    if (!landed) [P.wrL, P.wrR, P.anL, P.anR].forEach((i, n) => {
      const w = age * 13 + n * 2.1
      prev[i]!.x += Math.sin(w) * 0.55 * H * h * 60
      prev[i]!.y += Math.cos(w * 1.3) * 0.55 * H * h * 60
      prev[i]!.z += Math.sin(w * 0.7 + 1) * 0.55 * H * h * 60
    })
  }

  function step(dt: number, pose: Pose): void {
    age += dt
    acc = Math.min(acc + dt, 0.05)
    if (acc >= H) probeAll()
    while (acc >= H) { substep(); acc -= H }
    // never let a bad probe tear him apart
    const root = pos[P.pelvis]!
    for (let i = 1; i < N; i++) if (!(pos[i]!.distanceToSquared(root) < 4)) { pos[i]!.copy(root); prev[i]!.copy(root) }
    write(pose)
  }

  return { start, step, flail }
}
