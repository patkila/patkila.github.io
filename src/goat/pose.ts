import * as THREE from 'three'
import { FIT, type Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { clamp, damp, lerp, noise1, smoothstep, Spring } from '../util/math.ts'
import { BLEAT, buriedAt, type Buried } from './buried.ts'
import { ARCH, createGait, cycle, footStep, gaitAt, HEAVE, PITCH, type Step } from './gait.ts'
import { hoofRest, solveLeg } from './legs.ts'
import { eyeAxis } from './parts.ts'
import { B, LEGS, type Rig } from './skeleton.ts'

/**
 * Procedural animation: reads game.player, writes every bone of the rig. `impact` feeds the landing spring,
 * `ram` starts the headbutt, `hit` a smash into something (rammed or not). After update, `thud` is the
 * strength of a front-hoof set-down in that frame and `buried` how he sits in the avalanche.
 */
export interface Pose {
  update(dt: number): void
  reset(): void
  impact(speed: number): void
  bleat(): void
  ram(): void
  hit(rammed: boolean): void
  thud: number
  buried: Buried
}

const TAU = Math.PI * 2
const SHOULDER = [new THREE.Vector3(-0.2, 1.62, -0.02), new THREE.Vector3(0.2, 1.62, -0.02)]
const GRIPS = [-1, 1].map((s) => new THREE.Vector3(s * FIT.gripR[0], FIT.gripR[1], FIT.gripR[2]))
const REACH = 0.6
const UPPER = ['up0', 'up1', 'up2', 'up3'] as const

export function createPose(game: Game, rig: Rig): Pose {
  const b = rig.bones
  const rest = (name: keyof typeof b) => rig.rest[B[name]]!
  const restLocal = rig.list.map((bone) => bone.position.clone())

  const gait = createGait(), step: Step = { stance: true, x: 0, lift: 0 }
  const squash = new Spring(), lagX = new Spring(), lagY = new Spring(), lagZ = new Spring()
  const earSpring = [new Spring(), new Spring()], tailSpring = new Spring(), bellySpring = new Spring(), beardSpring = new Spring()
  const steer = new Spring()
  let time = 0, phase = 0, air = 0, crash = 0, bleatT = 0, blinkIn = 2, blinkT = 0, twitchIn = 1, twitchEar = 0, ramS = 0, brakeS = 0, chargeS = 0
  const wasStance = [true, true, true, true]
  let ramT = 9, recoilT = 9, stumbleT = 9, buriedT = 0, gaze = 0
  const buried: Buried = { depth: 0, rear: 0, roll: 0, up: 0, headPitch: 0, yaw: 0, shake: 0, lid: 0, kick: 0 }
  /** 0 before a, 1 between b and c, 0 after d. */
  const bump = (t: number, a: number, b: number, c: number, d: number) => smoothstep(a, b, t) * (1 - smoothstep(c, d, t))
  const contact = createContact()
  const hoofPos = LEGS.map(() => new THREE.Vector3())
  const normal = LEGS.map(() => new THREE.Vector3(0, 1, 0))
  const stepPos = LEGS.map(() => new THREE.Vector3())
  const q = new THREE.Quaternion(), invRoot = new THREE.Quaternion(), accel = new THREE.Vector3(), wp = new THREE.Vector3()
  const e = new THREE.Euler(), g = new THREE.Vector3(), c = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
  const eyes = [-1, 1].map(eyeAxis)
  const lidAxis = eyes.map((axis) => up.clone().cross(axis).normalize())

  const rot = (name: keyof typeof b, x: number, y = 0, z = 0) => b[name].quaternion.setFromEuler(e.set(x, y, z, 'YXZ'))
  const shift = (name: keyof typeof b, x: number, y: number, z: number) => {
    const at = restLocal[B[name]]!
    b[name].position.set(at.x + x, at.y + y, at.z + z)
  }

  /** Target sole position of leg i in goat space, plus its pastern curl. */
  function foot(i: number, dt: number, speed: number, moving: number): number {
    const p = game.player
    const leg = LEGS[i]!, home = hoofRest(i), out = hoofPos[i]!
    const front = leg.front
    footStep(gait, i, phase, step)
    const ice = p.ice
    let x = home.x * (1 + 0.35 * ice * moving + 0.1 * moving * gait.gallop)
    let z = home.z + step.x * moving - 0.05 * gait.gallop * moving
    // in the flight phases every hoof rides up with the body
    let y = (step.lift * gait.lift * (front ? 1.15 : 0.95) + (step.stance ? 0 : Math.max(0, cycle(HEAVE, phase)) * gait.gallop)) * moving
    let curl = step.lift * (front ? 1.9 : 1.3) * moving
    if (front) z += step.lift * 0.07 * moving
    // ice: hooves scrabble and skate
    if (ice > 0.3 && moving > 0) {
      x += Math.sin(time * 27 + i * 2.4) * 0.03 * ice
      z += Math.sin(time * 19 + i * 4.1) * 0.06 * ice
    }
    // brake: front hooves dig in ahead, hind feet slide under
    z += brakeS * (front ? -0.3 : -0.17)
    x *= 1 + brakeS * 0.15 + chargeS * 0.2
    // headbutt: front hooves stab out ahead, hind legs drive; stumble: the front pair crosses up
    const butt = bump(ramT, 0.1, 0.2, 0.36, 0.6)
    z += butt * (front ? -0.22 : 0.18)
    x *= 1 + butt * (front ? 0.45 : 0.2) // braced wide, so it shows from behind
    const trip = front ? bump(stumbleT, 0, 0.07, 0.2, 0.45) : 0
    z += trip * (leg.side < 0 ? 0.22 : -0.16)
    x *= 1 + trip * 0.5
    normal[i]!.set(0, 1, 0)

    // plant on the real surface
    if (p.mode === 'ride') {
      wp.set(x, 0, z).applyQuaternion(p.quat).add(p.pos)
      game.track.project(wp, p.s - z, contact)
      const h = c.copy(contact.point).sub(wp).dot(p.up)
      y += clamp(h, -0.3, 0.3)
      if (step.stance) normal[i]!.copy(contact.normal).applyQuaternion(invRoot).lerp(up, 0.3).normalize()
      if (dt > 0 && step.stance && !wasStance[i] && speed > 0.4) {
        game.events.emit('step', { pos: stepPos[i]!.copy(contact.point), hoof: i, hard: clamp(speed / 28, 0.15, 1) })
      }
      wasStance[i] = step.stance
    }
    out.set(x, y, z)

    if (air > 0.001) {
      const vn = p.vel.dot(p.normal)
      const rise = smoothstep(-1, 4, vn) * smoothstep(0.5, 0.05, p.airTime)
      const reach = smoothstep(0, -3, vn) * smoothstep(2.2, 0.5, p.height)
      let ax = home.x * 1.05, ay = front ? 0.36 : 0.3, az = home.z + (front ? -0.08 : 0.14), ac = front ? 1.9 : 1.1
      ay = lerp(ay, front ? 0.3 : 0.05, rise); az = lerp(az, home.z + (front ? -0.2 : 0.3), rise); ac = lerp(ac, front ? 1.5 : 1.0, rise)
      ay = lerp(ay, front ? 0.02 : 0.08, reach); az = lerp(az, home.z + (front ? -0.24 : -0.06), reach); ac = lerp(ac, 0, reach)
      const kick = Math.sin(time * 9 + (front ? 0 : 1.6) + i) * 0.035
      out.lerp(g.set(ax, ay + kick, az + kick), air)
      curl = lerp(curl, ac, air)
    }
    if (crash > 0.001) {
      const wild = time * (10 + i * 1.3) + i * 2.1
      out.lerp(g.set(home.x * (1.7 + 0.4 * Math.sin(wild * 0.7)), 0.3 + 0.28 * Math.sin(wild), home.z + 0.34 * Math.cos(wild * 0.83)), crash)
      curl = lerp(curl, 0.8 + Math.sin(wild), crash)
    }
    return curl
  }

  /** The rider must always reach the horns: pull the neck back if a pose took them out of range. */
  function holdGrips(): void {
    const head = B.head
    for (let side = 0; side < 2; side++) {
      g.copy(GRIPS[side]!).sub(rig.rest[head]!).applyMatrix4(b.head.matrixWorld)
      const d = g.distanceTo(SHOULDER[side]!)
      if (d <= REACH) continue
      c.copy(SHOULDER[side]!).sub(g).multiplyScalar((d - REACH) / d)
      c.applyQuaternion(b.chest.getWorldQuaternion(q).invert())
      b.neck1.position.add(c)
      b.neck1.updateMatrixWorld(true)
    }
  }

  return {
    impact(speed) {
      squash.v -= Math.min(speed, 15) * 0.16
      bellySpring.v -= Math.min(speed, 15) * 0.09
      tailSpring.v += Math.min(speed, 15) * 0.5
      for (const s of earSpring) s.v -= Math.min(speed, 15) * 0.8
    },
    bleat() { bleatT = 0.75 },
    ram() { ramT = 0 },
    hit(rammed) {
      if (rammed) {
        recoilT = 0
        for (const s of earSpring) s.v -= 7
        beardSpring.v += 4
        tailSpring.v += 4
      } else if (stumbleT > 0.45) stumbleT = 0
    },
    thud: 0,
    buried,
    reset() {
      time = phase = air = crash = bleatT = blinkT = ramS = brakeS = chargeS = buriedT = 0
      ramT = recoilT = stumbleT = 9
      this.thud = 0
      buriedAt(0, 0, buried)
      for (const s of [squash, lagX, lagY, lagZ, ...earSpring, tailSpring, bellySpring, beardSpring, steer]) s.x = s.v = 0
      wasStance.fill(true)
    },
    update(dt) {
      const p = game.player
      const under = p.mode === 'buried'
      time += dt
      const speed = under ? 0 : p.speed
      this.thud = 0
      if (under) {
        const was = buriedT
        buriedT += dt
        if (was < BLEAT && buriedT >= BLEAT) game.events.emit('bleat', {})
        // yaw from his nose to the camera
        g.copy(game.camera.position).sub(p.pos).applyQuaternion(q.copy(p.quat).invert())
        gaze = damp(gaze, clamp(Math.atan2(-g.x, -g.z), -1.1, 1.1), 4, dt)
        buriedAt(buriedT, gaze, buried)
      } else if (buriedT) {
        buriedT = 0
        buriedAt(0, 0, buried)
      }
      ramT += dt
      recoilT += dt
      stumbleT += dt
      air = damp(air, p.mode === 'air' ? 1 : 0, p.mode === 'air' ? 14 : 22, dt)
      crash = damp(crash, p.mode === 'crash' ? 1 : under ? buried.kick : 0, 10, dt)
      ramS = damp(ramS, p.ram, 18, dt)
      brakeS = damp(brakeS, p.mode === 'ride' ? p.brake * smoothstep(0.5, 4, speed) : 0, 9, dt)
      chargeS = damp(chargeS, p.mode === 'ride' ? p.jumpCharge : 0, 12, dt)
      const moving = smoothstep(0.1, 1, speed)
      gaitAt(speed, gait)
      const before = phase
      if (p.mode === 'ride' && moving > 0) phase = (phase + (speed * dt * (stumbleT < 0.3 ? 0.6 : 1)) / gait.stride) % 1
      invRoot.copy(p.quat).invert()
      accel.copy(p.accel).applyQuaternion(invRoot).clampLength(0, 45)
      steer.step(p.steer, 90, 14, dt)
      const st = clamp(steer.x, -1.2, 1.2)
      const gal = gait.gallop * moving * (1 - air) * (1 - crash) * (1 - 0.85 * brakeS)
      const trot = gait.trot * moving * (1 - air)
      const walk = moving * (1 - gait.gallop - gait.trot) * (1 - air)
      const idle = (1 - moving) * (1 - air) * (1 - crash) * (under ? 0 : 1)

      // the front pair sets down hard: belly, beard, ears, tail and coat follow through
      if (gal > 0.4 && before < 0.46 && phase >= 0.46) {
        this.thud = gal * clamp(speed / 20, 0.4, 1)
        bellySpring.v -= 0.65 * this.thud
        beardSpring.v += 3.5 * this.thud
        tailSpring.v += 3 * this.thud
        for (const s of earSpring) s.v -= 4.5 * this.thud
      }

      // headbutt: rear back, slam forward and down, hold, gather up again
      const wind = bump(ramT, 0, 0.09, 0.1, 0.19)
      const lunge = bump(ramT, 0.1, 0.2, 0.36, 0.62)
      const recoil = bump(recoilT, 0, 0.05, 0.08, 0.34)
      const trip = bump(stumbleT, 0, 0.08, 0.14, 0.45)
      const reel = trip * Math.sin(stumbleT * 24)

      // ---- torso
      const at = TAU * phase
      const arch = cycle(ARCH, phase) * gal
      let pitch = cycle(PITCH, phase) * gal
      let y = gal * cycle(HEAVE, phase)
        + trot * (0.022 * Math.cos(2 * at) - 0.012) + walk * 0.012 * Math.cos(2 * at)
      const breathe = Math.sin(time * 2.1)
      y += idle * breathe * 0.004
      squash.step(0, 150, 12, dt)
      y += clamp(squash.x, -0.2, 0.09)
      lagX.step(clamp(-accel.x * 0.0022, -0.05, 0.05), 90, 11, dt)
      lagY.step(clamp(-accel.y * 0.0014, -0.05, 0.04), 110, 11, dt)
      lagZ.step(clamp(-accel.z * 0.0018, -0.05, 0.05), 90, 11, dt)
      y += lagY.x - 0.23 * chargeS - 0.1 * brakeS + brakeS * 0.008 * Math.sin(time * 41)
      y += -0.04 * wind - 0.11 * lunge + 0.03 * recoil - 0.09 * trip
      pitch += 0.15 * brakeS + 0.02 * chargeS
      pitch += 0.13 * wind - 0.19 * lunge + 0.12 * recoil - 0.13 * trip
      if (p.mode === 'air') pitch += clamp(p.vel.dot(p.normal) * 0.018, -0.09, 0.14) * air
      const roll = -st * 0.14 * smoothstep(1, 9, speed) + walk * 0.025 * Math.sin(at) + lagX.x * 0.8
      shift('body', lagX.x * 0.5, y, lagZ.x + 0.06 * brakeS + 0.06 * wind - 0.13 * lunge + 0.08 * recoil)
      rot('body', pitch + crash * Math.sin(time * 7) * 0.12, -st * 0.04, roll + reel * 0.09)
      rot('chest', -arch * 0.14 - 0.1 * lunge + 0.04 * wind, -st * 0.05)
      rot('hips', arch * 0.22 - 0.11 * chargeS - 0.1 * brakeS + 0.1 * lunge, st * 0.06)
      shift('hips', 0, 0.06 * lunge, 0) // rump up as the head goes down
      bellySpring.step(0, 190, 9, dt)
      shift('belly', -roll * 0.05, clamp(bellySpring.x + lagY.x * 0.6 + arch * 0.02, -0.06, 0.04), lagZ.x * 0.4)
      b.belly.scale.set(1 + 0.022 * idle * breathe, 1 + 0.03 * idle * breathe, 1)

      // ---- neck and head: stays level while the body heaves, pulled sideways by the horns
      const look = idle * smoothstep(0, 0.5, Math.abs(noise1(time * 0.23, 31))) * Math.sign(noise1(time * 0.23, 31))
      const bleat = bleatT > 0 ? Math.sin(Math.PI * Math.min((0.75 - bleatT) / 0.75, 1)) ** 0.5 : 0
      bleatT -= dt
      const loose = under ? 0 : crash * Math.sin(time * 9.3)
      const turn = under ? buried.yaw : 0, shake = under ? buried.shake : 0
      const nx = -pitch * 0.5 + arch * 0.08 - 0.22 * chargeS + 0.04 * bleat + idle * 0.015 * breathe + loose * 0.3
        + 0.2 * wind - 0.3 * lunge + 0.24 * recoil - 0.12 * trip
      shift('neck1', 0, -0.1 * lunge + 0.02 * wind, 0.05 * wind - 0.05 * lunge + 0.05 * recoil)
      rot('neck1', nx, -st * 0.15 + look * 0.22 + turn * 0.35 + (under ? 0 : crash * Math.sin(time * 6.1) * 0.35))
      rot('neck2', 0.05 * bleat - 0.05 * lunge, -st * 0.1 + look * 0.2 + turn * 0.3 + shake * 0.3, reel * 0.15)
      const butt = under ? buried.headPitch : -0.2 * wind - 0.34 * lunge + 0.3 * recoil
      const hx = -pitch * 0.35 + butt + 0.28 * chargeS + 0.22 * bleat - 0.05 * gal + loose * 0.25 + idle * 0.05 * noise1(time * 0.9, 7)
      rot('head', hx, -st * 0.1 + look * 0.22 + turn * 0.35 + shake * 0.5, st * 0.08 - look * 0.05 + reel * 0.3 + shake + (under ? 0 : crash * Math.sin(time * 8) * 0.3))

      // ---- face
      const panting = under ? 0 : Math.max(smoothstep(14, 30, speed) * (p.mode === 'crash' ? 0 : 1), crash)
      const chew = idle * Math.max(0, noise1(time * 0.4, 12)) * (0.5 + 0.5 * Math.sin(time * 9)) * 0.12
      rot('jaw', -(bleat * 0.5 + panting * 0.3 + crash * 0.25 + chew + 0.01), Math.sin(time * 9) * chew * 0.6)
      const flap = Math.sin(time * 23)
      shift('tongue1', 0.026 * panting, -0.01 * panting, -0.028 * panting - 0.01 * bleat)
      rot('tongue1', -0.12 * panting + 0.08 * flap * panting, -0.45 * panting, -0.3 * panting)
      rot('tongue2', -0.55 * panting + 0.45 * flap * panting + 0.15 * bleat, -0.5 * panting, -0.4 * panting)

      blinkIn -= dt
      if (blinkIn <= 0) { blinkIn = 1.6 + Math.random() * 3.5; blinkT = 0.16 }
      blinkT -= dt
      const blink = blinkT > 0 ? Math.sin(Math.PI * (1 - blinkT / 0.16)) : 0
      const lid = under ? buried.lid : crash > 0.5 ? -0.25 : clamp(blink * 1.8 + 0.3 * ramS, -0.3, 1.8)
      // tipped inner corners: an indignant frown once he is out of the snow
      const frown = under ? 0.5 * buried.up : 0
      b.lidL.quaternion.setFromAxisAngle(eyes[0]!, -frown).multiply(q.setFromAxisAngle(lidAxis[0]!, lid))
      b.lidR.quaternion.setFromAxisAngle(eyes[1]!, frown).multiply(q.setFromAxisAngle(lidAxis[1]!, lid))

      twitchIn -= dt
      if (twitchIn <= 0) {
        twitchIn = 0.8 + Math.random() * 2.5
        twitchEar = Math.random() < 0.5 ? 0 : 1
        earSpring[twitchEar]!.v += 5 * idle
      }
      const gust = smoothstep(4, 30, speed)
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1
        const s = earSpring[i]!
        s.step(clamp(accel.y * 0.012, -0.4, 0.4), 120, 7, dt)
        const flutter = Math.sin(time * 26 + i * 2) * gust * 0.14 + shake * 0.9 * side
        rot(i ? 'earR' : 'earL', 0, -side * gust * 0.75 + side * 0.2 * brakeS, side * (s.x * 0.5 + flutter - 0.05 - 0.35 * ramS - (under ? 0.3 * buried.up : 0)))
      }
      tailSpring.step(clamp(accel.y * 0.02, -0.5, 0.5), 100, 8, dt)
      // the tail: flagged up at a gallop and on a butt, clamped down under braking, swings against a turn
      rot('tail', tailSpring.x * 0.8 - 0.28 * gal + 0.3 * arch - 0.5 * lunge - 0.6 * air + 0.55 * brakeS + idle * 0.15 * noise1(time * 3, 4),
        Math.sin(time * 13) * (0.3 * gal + 0.5 * idle * Math.max(0, noise1(time * 0.5, 5))) + st * 0.45, st * 0.2)

      // the beard hangs toward gravity and streams back with the wind
      beardSpring.step(clamp(-accel.z * 0.012 + accel.y * 0.015, -0.6, 0.6), 60, 5, dt)
      const headPitch = pitch + nx + hx
      const stream = gust * (0.75 + 0.2 * Math.sin(time * 17))
      rot('beard1', -headPitch * 0.8 - stream * 0.55 + beardSpring.x * 0.6, 0, -st * 0.3)
      rot('beard2', -stream * 0.45 + beardSpring.x * 0.5 + Math.sin(time * 21) * 0.12 * gust)

      // ---- legs
      rig.root.updateMatrixWorld(true)
      for (let i = 0; i < 4; i++) {
        const curl = foot(i, dt, speed, p.mode === 'ride' ? moving * (1 - 0.85 * brakeS) : 0)
        // the shoulder blade and pelvis slide with the leg, so long strides reach the ground
        shift(UPPER[i]!, 0, 0, clamp((hoofPos[i]!.z - hoofRest(i).z) * 0.3, -0.12, 0.12))
        solveLeg(rig, i, hoofPos[i]!, curl, normal[i]!)
      }
      rig.root.updateMatrixWorld(true)
      if (crash < 0.5 && !under) holdGrips() // a thrown rider holds nothing
    },
  }
}
