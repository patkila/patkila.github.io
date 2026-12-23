import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { clamp, damp, smoothstep, Spring } from '../util/math.ts'
import { createGripSolver, type Grip } from './grip.ts'
import { bindOf, curl, GRIP_H, GRIP_N, handQuat } from './hands.ts'
import { limbQuats, twoBone } from './ik.ts'
import {
  ARMS, bind, bindInverse, CHEST, createJoints, FEATHER, fk, HAT, HEAD, LEGS, LEN, NECK, PELVIS, SPINE,
  type Arm, type Pose,
} from './skeleton.ts'
import { followHorns, tipHand, TITLE_LEAN, TITLE_SEAT, titleTips } from './title.ts'

/**
 * The rider in the saddle: pelvis on a spring over mounts.seat, torso that leans only as far as the
 * horns demand or the ride suggests, IK arms and legs, and a head that stays level and looks ahead.
 * `solve(dt, pose)` writes world rotations; `land(impact)` kicks him into the saddle.
 */

const REACH = (LEN.upper + LEN.fore) * 0.955
const v = () => new THREE.Vector3()
const quat = () => new THREE.Quaternion()
const WORLD_UP = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)

const armInv = ARMS.map((a) => {
  const dir = v().subVectors(bind[a.fore]!, bind[a.upper]!).normalize()
  return bindInverse(dir, v().crossVectors(Z, dir).normalize())
})
const legInv = LEGS.map((l) => {
  const ref = v().crossVectors(v().set(0, 0, -1), v().subVectors(bind[l.foot]!, bind[l.thigh]!)).normalize()
  return [
    bindInverse(v().subVectors(bind[l.shin]!, bind[l.thigh]!).normalize(), ref),
    bindInverse(v().subVectors(bind[l.foot]!, bind[l.shin]!).normalize(), ref),
  ] as const
})

/** The torso may trail the saddle's pitch by this much, so a gallop rocks under him instead of shaking him. */
const TRAIL = 0.13

export function createRidePose(game: Game) {
  const joints = createJoints()
  const seatPos = v(), seatQ = quat(), up = v(), fwd = v(), right = v()
  const prevSeat = v(), prevVel = v(), vel = v(), accel = v(), tmp = v(), tmp2 = v(), tmp3 = v()
  const pelvis = v(), target = v(), pole = v(), mid = v(), end = v()
  const q1 = quat(), q2 = quat(), q3 = quat(), headQ = quat(), lookQ = quat(), freeQ = quat(), torsoQ = quat()
  const free = [v(), v()], m = new THREE.Matrix4()
  const grips: Grip[] = ARMS.map(() => ({ pos: v(), axis: v(), h: v(), a: v(), wrist: v(), sign: 1, flip: 0, swivel: 0 }))
  const lift = new Spring(), lean = new Spring(), sway = new Spring(), turn = new Spring(), slam = new Spring()
  let crouch = 0, tuck = 0, hang = 0, uphill = 0
  const hatBob = new Spring(), feather = new Spring(), tailLift = new Spring()
  const weight = [0, 0]
  const error = [0, 0]
  const { elbowBase, elbowPole, settle, elbow, thumbSide } = createGripSolver({ up, fwd, right, seatPos, joints, turn })
  let fresh = true, time = 0, glance = 0, glanceSide = 1, glanceTime = 0, waveSide = 1, waving = false, prevHeight = 0, fall = 0

  function reset(): void {
    fresh = true
    time = glanceTime = glance = prevHeight = fall = 0
    waveSide = 1
    waving = false
    weight.fill(0)
    for (const s of [lift, lean, sway, turn, slam, hatBob, feather, tailLift]) s.x = s.v = 0
    lean.x = 0.1
    crouch = tuck = hang = uphill = 0
    grips.forEach((g) => { g.sign = 1; g.flip = 0; g.swivel = 0 })
  }

  /** Torso chain from the three lean, twist and roll amounts. */
  function torso(pose: Pose, leanA: number, twist: number, roll: number): void {
    pose.pos.copy(pelvis)
    // hunched when upright, a flat back in the jockey's crouch
    for (const [bone, t, l, r] of [[PELVIS, 0.3, 0.42, 0.3], [SPINE, 0.65, 0.8, 0.7], [CHEST, 1, 1.15, 1]] as const) {
      pose.q[bone]!.copy(torsoQ)
        .multiply(q1.setFromAxisAngle(Y, twist * t))
        .multiply(q2.setFromAxisAngle(X, -leanA * l))
        .multiply(q3.setFromAxisAngle(Z, roll * r))
    }
    for (const a of ARMS) pose.q[a.clav]!.copy(pose.q[CHEST]!)
  }

  function solve(dt: number, pose: Pose): void {
    const p = game.player, mounts = game.mounts!
    const title = game.phase === 'title'
    time += dt

    mounts.seat.getWorldPosition(seatPos)
    mounts.seat.getWorldQuaternion(seatQ)
    up.set(0, 1, 0).applyQuaternion(seatQ)
    fwd.set(0, 0, -1).applyQuaternion(seatQ)
    right.set(1, 0, 0).applyQuaternion(seatQ)

    // felt acceleration of the saddle drives the springs
    if (fresh || seatPos.distanceToSquared(prevSeat) > 25) {
      prevSeat.copy(seatPos); prevVel.set(0, 0, 0); accel.set(0, 0, 0)
    } else if (dt > 1e-5) {
      vel.subVectors(seatPos, prevSeat).divideScalar(dt)
      tmp.subVectors(vel, prevVel).divideScalar(dt)
      if (prevVel.lengthSq() === 0) tmp.set(0, 0, 0)
      tmp.clampLength(0, 45)
      accel.lerp(tmp, 1 - Math.exp(-22 * dt))
      prevVel.copy(vel); prevSeat.copy(seatPos)
    }
    const aUp = accel.dot(up), aSide = accel.dot(right), aFwd = accel.dot(fwd)

    const airborne = p.mode === 'air'
    if (dt > 1e-5) fall = damp(fall, (p.height - prevHeight) / dt, 14, dt)
    prevHeight = p.height
    const hover = airborne ? clamp((p.airTime - 0.1) * 0.55, 0, 0.17) : 0
    // a drop pulls the saddle away, a landing drives him into it
    lift.v += clamp(-aUp * 0.7, -16, 16) * dt
    lift.step(hover, 150, 13, dt)
    if (lift.x < -0.1) { lift.x = -0.1; lift.v = Math.max(lift.v, 0) }
    const ceiling = airborne ? 0.26 : 0.05
    if (lift.x > ceiling) { lift.x = ceiling; lift.v = Math.min(lift.v, 0) }
    const squash = Math.max(-lift.x, 0)
    slam.step(0, 110, 10, dt)

    // posture: upright when slow, a jockey above 25 m/s, folded flat for a headbutt or a plunge
    const plunging = airborne ? fall < -2.5 : p.fwd.y < -0.47
    crouch = damp(crouch, title ? 0 : smoothstep(12, 25, p.speed), 6, dt)
    tuck = damp(tuck, title ? 0 : Math.max(p.ram, plunging && p.speed > 8 ? 1 : 0), 9, dt)
    // hard carve: he hangs off to the inside. On a wall he leans up the slope, which is goat-right when positive
    const carve = title ? 0 : Math.sign(p.steer) * smoothstep(0.4, 0.9, Math.abs(p.steer))
    hang = damp(hang, carve, 7, dt)
    uphill = damp(uphill, title ? 0 : p.wallrun ? clamp(right.y * 1.4, -1, 1) : clamp(right.y * 0.4, -0.25, 0.25), 6, dt)

    const steer = title ? 0 : p.steer
    const charge = p.jumpCharge, ram = p.ram, brake = p.brake
    const sit = crouch * (1 - tuck)
    const breathe = Math.sin(time * 1.7)
    const wantLean = title
      ? TITLE_LEAN + breathe * 0.012
      : 0.1 + crouch * 0.34 + tuck * 0.5 + charge * 0.35 - brake * 0.35 + squash * 2.5 + Math.max(lift.x, 0) * 0.6 - clamp(aFwd * 0.003, -0.06, 0.06)
    lean.step(wantLean, 90, 15, dt)
    turn.step(steer, 70, 14, dt)
    sway.step(clamp(-aSide * 0.0022, -0.07, 0.07), 80, 10, dt)

    // glance over the shoulder while the avalanche is close
    const scared = !title && game.avalanche.threat > 0.5
    glanceTime = scared ? glanceTime + dt : 0
    const looking = scared && glanceTime % 3.4 > 2.1
    if (!looking && glance < 0.02) glanceSide = Math.floor(glanceTime / 3.4) % 2 ? -1 : 1
    glance = damp(glance, looking ? 1 : 0, 9, dt)

    // one hand up like a rodeo rider in long air, back on the horn before touchdown
    const soon = fall < -0.5 && p.height / -fall < 0.45
    const wave = !title && airborne && p.airTime > 0.55 && p.height > 0.6 && !soon && ram < 0.3
    if (wave && !waving) waveSide = -waveSide
    waving = wave
    ARMS.forEach((arm, i) => {
      const want = (title ? titleTips(arm, time) : wave && arm.side === waveSide) ? 1 : 0
      weight[i] = fresh ? want : damp(weight[i]!, want, title ? 7 : want ? 10 : 15, dt)
      if (!want && weight[i]! < 0.015) weight[i] = 0
    })

    if (fresh) torsoQ.copy(seatQ)
    else torsoQ.slerp(seatQ, 1 - Math.exp(-11 * dt))
    const trail = torsoQ.angleTo(seatQ)
    if (trail > TRAIL) torsoQ.slerp(seatQ, 1 - TRAIL / trail)

    ARMS.forEach((arm, i) => {
      const g = grips[i]!, mount = arm.side < 0 ? mounts.gripL : mounts.gripR
      mount.getWorldPosition(g.pos)
      mount.getWorldQuaternion(q1)
      g.axis.set(0, 1, 0).applyQuaternion(q1).normalize()
      thumbSide(arm, g, dt, fresh)
    })

    const horns = title ? followHorns(grips[0]!.pos, grips[1]!.pos, seatPos, fwd, right) : null

    pelvis.copy(seatPos)
      .addScaledVector(up, 0.125 + lift.x - charge * 0.035 + sit * 0.03 - tuck * 0.02 - Math.abs(hang) * 0.02)
      .addScaledVector(fwd, (title ? TITLE_SEAT : 0.1) - sit * 0.05 + tuck * 0.02 - charge * 0.07 - brake * 0.11)
      .addScaledVector(right, sway.x + hang * 0.11 + uphill * 0.09 + (horns?.side ?? 0))

    // right turn: inside (right) shoulder comes to its horn so that arm bends, torso counter-leans outward
    const twist = turn.x * 0.3 - hang * 0.4 + glance * glanceSide * 0.45 + (horns?.yaw ?? 0)
    const roll = turn.x * 0.12 - hang * 0.34 - uphill * 0.32 + sway.x * 0.6
    // reach: bend the spine, then extend the clavicle, then slide forward. Arms never stretch.
    let bend = clamp(lean.x + slam.x, -0.2, 1.25)
    const shortfall = () => {
      let worst = -1
      ARMS.forEach((arm, i) => {
        if (weight[i]! > 0.5) return
        const g = grips[i]!, s = joints[arm.upper]!
        settle(arm, g, s, elbowPole(arm, g))
        worst = Math.max(worst, g.wrist.distanceTo(s) - REACH)
      })
      return worst
    }
    for (let it = 0; it < 7; it++) {
      torso(pose, bend, twist, roll)
      fk(pose, joints)
      const over = shortfall()
      if (over <= 0.002 || bend >= 1.25) break
      bend = Math.min(bend + over * 2.2 + 0.01, 1.25)
    }
    ARMS.forEach((arm, i) => {
      const g = grips[i]!, s = joints[arm.upper]!, root = joints[arm.clav]!
      if (weight[i]! > 0.5) { // free hand: shoulder rises with a waving arm
        if (!title) pose.q[arm.clav]!.premultiply(q1.setFromAxisAngle(fwd, -arm.side * 0.25 * weight[i]!))
        return
      }
      const over = g.wrist.distanceTo(s) - REACH
      tmp.subVectors(s, root).normalize()
      tmp2.subVectors(g.wrist, root).normalize()
      const angle = tmp.angleTo(tmp2)
      const turnBy = Math.min(angle, clamp(0.08 + over * 8, 0.05, 0.5))
      if (angle > 1e-3) pose.q[arm.clav]!.premultiply(q1.identity().slerp(q2.setFromUnitVectors(tmp, tmp2), turnBy / angle))
    })
    for (let it = 0; it < 3; it++) {
      fk(pose, joints)
      let moved = false
      ARMS.forEach((arm, i) => {
        if (weight[i]! > 0.5) return
        const g = grips[i]!, s = joints[arm.upper]!
        settle(arm, g, s, elbowPole(arm, g))
        const over = g.wrist.distanceTo(s) - (LEN.upper + LEN.fore) * 0.97
        if (over <= 0) return
        pose.pos.addScaledVector(tmp.subVectors(g.wrist, s).normalize(), over)
        moved = true
      })
      if (!moved) break
    }
    fk(pose, joints)

    head(dt, pose, title, glance * glanceSide)
    fk(pose, joints)

    ARMS.forEach((arm, i) => {
      const g = grips[i]!, s = joints[arm.upper]!, w = weight[i]!
      const bendTo = elbowBase(arm)
      elbow(arm, g, s, bendTo, dt, fresh)
      settle(arm, g, s, bendTo)
      handQuat(arm, g.h, g.a, pose.q[arm.hand]!)
      target.copy(g.wrist)
      pole.copy(bendTo)
      if (w > 0.001) {
        if (title) tipHand(arm, joints, up, fwd, right, free[i]!, freeQ)
        else waveHand(arm, free[i]!, freeQ)
        target.lerp(free[i]!, w).addScaledVector(right, arm.side * 0.16 * Math.sin(Math.PI * w))
        pose.q[arm.hand]!.slerp(freeQ, w)
        if (!title) pole.copy(right).multiplyScalar(arm.side).addScaledVector(fwd, -0.4).normalize()
      }
      twoBone(s, target, LEN.upper, LEN.fore, pole, mid, end)
      limbQuats(s, mid, end, pole, armInv[i]!, armInv[i]!, pose.q[arm.upper]!, pose.q[arm.fore]!)
      // forearm takes most of the wrist twist so the glove cuff does not wring
      tmp.copy(bindOf(arm).h).applyQuaternion(pose.q[arm.hand]!)
      q1.setFromUnitVectors(tmp, tmp2.subVectors(end, mid).normalize()).multiply(pose.q[arm.hand]!)
      pose.q[arm.fore]!.slerp(q1, 0.65)
      curl(arm, 1 - w, pose)
    })

    LEGS.forEach((leg, i) => {
      const mount = leg.side < 0 ? mounts.footL : mounts.footR
      mount.getWorldPosition(target)
      target.addScaledVector(up, 0.02).addScaledVector(fwd, -0.09).addScaledVector(right, leg.side * 0.015)
      const hip = joints[leg.thigh]!
      pole.copy(fwd).addScaledVector(right, leg.side * 0.55).normalize()
      twoBone(hip, target, LEN.thigh, LEN.shin, pole, mid, end)
      limbQuats(hip, mid, end, pole, legInv[i]![0], legInv[i]![1], pose.q[leg.thigh]!, pose.q[leg.shin]!)
      pose.q[leg.foot]!.copy(seatQ).multiply(q1.setFromAxisAngle(Y, -leg.side * 0.2)).multiply(q2.setFromAxisAngle(X, -0.12))
    })

    // loose things
    hatBob.v += clamp(-aUp * 0.25, -5, 5) * dt
    hatBob.step(0, 420, 14, dt)
    feather.v += (clamp(-aUp * 0.6, -20, 20) + (Math.sin(time * 31) + Math.sin(time * 19)) * p.speed * 0.25) * dt
    feather.step(p.speed * 0.012, 160, 6, dt)
    pose.q[HAT]!.copy(pose.q[HEAD]!).multiply(q1.setFromAxisAngle(X, clamp(hatBob.x * 2.5, -0.09, 0.09)))
    pose.q[FEATHER]!.copy(pose.q[HAT]!).multiply(q1.setFromAxisAngle(X, clamp(feather.x, -0.3, 0.5)))
    tailLift.v += (clamp(-aUp * 0.35, -14, 14) + Math.sin(time * 23) * p.speed * 0.2) * dt
    tailLift.step(Math.min(p.speed * 0.028, 0.8), 70, 7, dt)
    LEGS.forEach((leg) => {
      const flap = tailLift.x + Math.sin(time * 17 + leg.side * 2) * Math.min(p.speed, 25) * 0.006
      pose.q[leg.tail]!.copy(pose.q[PELVIS]!).multiply(q1.setFromAxisAngle(X, -clamp(flap, -0.15, 1.2)))
    })
    fk(pose, joints)

    ARMS.forEach((arm, i) => {
      const b = bindOf(arm)
      tmp.copy(b.h).multiplyScalar(GRIP_H).addScaledVector(b.n, GRIP_N).applyQuaternion(pose.q[arm.hand]!).add(joints[arm.hand]!)
      // NaN while the hand is off the horn
      error[i] = weight[i] === 0 ? tmp.distanceTo(grips[i]!.pos) : NaN
    })
    fresh = false
  }

  function head(dt: number, pose: Pose, title: boolean, back: number): void {
    const p = game.player
    tmp.copy(p.fwd).addScaledVector(WORLD_UP, -p.fwd.y)
    if (tmp.lengthSq() < 0.05) tmp.copy(fwd)
    tmp.normalize()
    // on walls and in loops "level" follows the saddle
    tmp3.copy(WORLD_UP).lerp(up, clamp(1.2 - up.y * 1.4, 0.2, 1)).normalize()
    tmp.applyAxisAngle(tmp3, -turn.x * 0.45 + back * 2.7 + (title ? Math.sin(time * 0.37) * 0.35 : 0))
    tmp.y += p.fwd.y * 0.5 * (1 - Math.abs(back)) - 0.04 - p.ram * 0.35 - slam.x * 0.9
    tmp.normalize()
    tmp2.crossVectors(tmp, tmp3).normalize()
    tmp3.crossVectors(tmp2, tmp)
    lookQ.setFromRotationMatrix(m.makeBasis(tmp2, tmp3, tmp.negate()))
    const chest = pose.q[CHEST]!
    const off = chest.angleTo(lookQ)
    const limit = 1.45 + 0.75 * Math.abs(back)
    if (off > limit) lookQ.slerp(chest, 1 - limit / off)
    if (fresh) headQ.copy(lookQ)
    else headQ.slerp(lookQ, 1 - Math.exp(-13 * dt))
    pose.q[HEAD]!.copy(headQ)
    pose.q[NECK]!.copy(chest).slerp(headQ, 0.5)
  }

  /** A rodeo hand circling overhead in long air. */
  function waveHand(arm: Arm, outPos: THREE.Vector3, outQ: THREE.Quaternion): void {
    const side = arm.side, a = time * 9
    outPos.copy(joints[arm.upper]!)
      .addScaledVector(right, side * (0.22 + Math.cos(a) * 0.1))
      .addScaledVector(up, 0.42)
      .addScaledVector(fwd, -0.02 + Math.sin(a) * 0.1)
    tmp.copy(up).addScaledVector(right, side * (0.2 + Math.cos(a) * 0.4))
    tmp2.copy(right).multiplyScalar(-side)
    handQuat(arm, tmp, tmp2, outQ)
  }

  reset()
  return { solve, reset, joints, error, up, land: (impact: number) => { lift.v -= Math.min(impact, 16) * 0.22; slam.v += Math.min(impact, 16) * 0.55 } }
}
