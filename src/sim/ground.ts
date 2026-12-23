import * as THREE from 'three'
import type { Section, Track } from '../track.ts'
import { clamp, damp, lerp, smoothstep } from '../util/math.ts'
import { boost, enterAir, G, H, jump, setWallrun, WALL_PAY, type Sim } from './body.ts'
import { basis, edgeU, probe, trackFrame } from './surface.ts'

const THRUST = 12, TOP_GALLOP = 38, TOP_BOOST = 42, DRAG = 0.0066, FRICTION = 0.8

const prevN = new THREE.Vector3(), rawN = new THREE.Vector3(), tmp = new THREE.Vector3()
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), m = new THREE.Matrix4()

/** One substep with hooves on the surface: forces, grip, then the surface constraint. */
export function groundStep(sim: Sim): void {
  const { game, b, ctl, score } = sim
  const pr = b.probe, n = pr.n, c = pr.c
  const ice = game.track.ice(c.s)
  const speed = b.vel.length()

  // wall adhesion fades in with bank angle and speed
  const bank = Math.abs(c.theta)
  b.wall = smoothstep(0.4, 0.8, bank) * smoothstep(9, 12, speed)
  if (!b.wallrun && bank > 0.8 && speed > 11) setWallrun(sim, true)
  else if (b.wallrun && (bank < 0.7 || speed < 10)) setWallrun(sim, false)
  if (b.wallrun) {
    b.wallTime += H
    game.score.livePoints = Math.round(b.wallTime * WALL_PAY)
  }
  if (n.y < 0.12 && speed < 10) {
    // too slow to stay on a wall or ceiling
    b.vel.addScaledVector(n, 2)
    enterAir(sim, false)
    return
  }

  // gravity along the surface; adhesion takes most of the across-slope pull away
  tmp.set(0, -G, 0).addScaledVector(n, G * n.y)
  const across = tmp.dot(pr.r) * (1 - 0.6 * b.wall)
  b.vel.addScaledVector(pr.t, tmp.dot(pr.t) * H).addScaledVector(pr.r, across * H)

  // tangent velocity as (speed, angle from downhill)
  const vn = b.vel.dot(n)
  const vt = b.vel.dot(pr.t), vr = b.vel.dot(pr.r)
  let v = Math.hypot(vt, vr)
  let phi = v > 0.5 ? Math.atan2(vr, vt) : b.psi

  const brake = ctl.brake
  // a boost lifts the speed he cruises at, then lets drag take it back
  const lift = b.boostTime > 0 ? b.boostPower : 0
  const drive = ctl.throttle ** 3 * THRUST * Math.max(0, 1 - v / (TOP_GALLOP + lift)) * (1 - brake)
  const slow = brake * clamp(3 + (v - 8) * 1.5, 0, 16)
  v = Math.max(0, v + (drive - slow - DRAG * Math.max(0, v - lift) ** 2 - FRICTION) * H)
  const kick = Math.min(b.kick, 30 * H)
  b.kick -= kick
  v += Math.max(0, Math.min(kick, TOP_BOOST - v))

  // heading follows the stick; grip swings the velocity round to it, ice and walls only slowly
  const maxPsi = lerp(lerp(1.05, 0.7, clamp(speed / 30, 0, 1)) * (1 - 0.2 * ice), 0.85, b.wall) // on a wall a hard turn must not give away the run downhill
  let steer = ctl.steer
  const side = Math.sign(c.u)
  // towards the rail the stick fades out, looking a third of a second ahead, so a held key settles on it
  if (steer * side > 0) steer *= clamp((railU(game.track, c.s) - Math.abs(c.u) - b.vel.dot(pr.r) * side * 0.35) / 5, -0.25, 1)
  b.psi = damp(b.psi, steer * maxPsi, lerp(13, 7, ice), H)
  let slip = b.psi - phi
  slip = Math.atan2(Math.sin(slip), Math.cos(slip))
  const rate = lerp(lerp(13, 4, ice), 1.7, b.wall)
  const limit = (lerp(lerp(38, 15, ice), 40, b.wall) * H) / Math.max(v, 4)
  phi += clamp(slip * (1 - Math.exp(-rate * H)), -limit, limit)
  v *= 1 - Math.min(Math.abs(slip), 1) * lerp(0.12, 0.03, ice) * H

  b.vel.copy(pr.t).multiplyScalar(Math.cos(phi) * v).addScaledVector(pr.r, Math.sin(phi) * v).addScaledVector(n, vn)

  const theta0 = c.theta

  bounds(sim)
  b.pos.addScaledVector(b.vel, H)

  prevN.copy(n)
  probe(game.track, b.pos, c.s, pr)
  rawN.copy(n)
  // a lip or a ragged edge swings the normal hard: keep steering on the last good one
  const sharp = rawN.dot(prevN) < 0.9
  if (sharp) {
    n.copy(prevN)
    basis(pr, trackFrame(game.track, c.s).fwd)
  }

  if (c.base < -2.5) {
    enterAir(sim, false)
    return
  }
  let gap = c.height
  const sp = b.vel.length()
  let out = b.vel.dot(n)
  if (gap <= 0) {
    b.pos.addScaledVector(pr.curveN, -gap)
    gap = 0
    if (out < 0) {
      b.vel.addScaledVector(n, -out)
      // following a concave surface must not bleed speed
      if (-out < sp * 0.12) b.vel.setLength(sp)
      out = 0
    }
  }
  // suction: the surface can only pull so hard, faster convex curves throw him off
  const pull = G * Math.max(n.y, 0) + 12 + b.wall * 60
  if (out > 0 && gap < 0.4) {
    const d = Math.min(out, pull * H)
    b.vel.addScaledVector(n, -d)
    if (d < sp * 0.12) b.vel.setLength(sp)
  } else if (gap > 0 && out <= 0 && !sharp) {
    b.vel.addScaledVector(n, -pull * H)
  }
  b.height = gap
  if (gap > lerp(0.28, 0.9, b.wall)) {
    enterAir(sim, false)
    return
  }

  // bank angle turned through since he left the floor: a whole circle in the tube is a loop, paid on the spot
  if (game.track.cave(c.s) > 0.9) {
    const d = c.theta - theta0
    b.loop += Math.atan2(Math.sin(d), Math.cos(d))
    if (Math.abs(b.loop) > Math.PI * 1.96) {
      b.loop -= Math.sign(b.loop) * Math.PI * 2
      score.award('Loop-de-Goat', 1500)
      boost(b, 6)
    }
  } else b.loop = 0
  game.score.loop = Math.min(1, Math.abs(b.loop) / (Math.PI * 2))

  if (ctl.jump && !b.lockJump) {
    if (!b.charge) game.events.emit('crouch', {})
    b.charge = Math.min(1, b.charge + H / 0.6)
  } else if (b.prevJump) {
    jump(sim, b.charge)
    return
  } else b.charge = 0

  orient(sim)
}

const sec: Section = { floor: 0, R: 0, a: 0, h: 0 }
/** Where a held key comes to rest. On near-vertical walls well below the rim, clear of the overhang. */
export function railU(track: Track, s: number): number {
  const edge = edgeU(track, s)
  track.section(s, sec)
  return edge - lerp(3.5, 8, smoothstep(1.2, 1.4, sec.a))
}

/** Safety net behind the steering fade, so momentum or a flight can never carry him off the world. */
export function bounds({ game, b }: Sim): void {
  const { c, r } = b.probe
  const over = Math.abs(c.u) - (railU(game.track, c.s) + 1)
  if (over <= 0) return
  const side = Math.sign(c.u)
  const out = b.vel.dot(r) * side
  b.vel.addScaledVector(r, -side * over * 14 * H)
  if (out > 0) {
    b.vel.addScaledVector(r, -side * out * Math.min(1, over * 3 * H + (over > 3 ? 1 : 0)))
    b.psi = damp(b.psi, -side * 0.25, 4 * over, H)
  }
}

/** Body frame on the ground: eased surface normal, heading, lean into the turn and landing wobble. */
export function orient({ b }: Sim): void {
  const { n, t, r } = b.probe
  b.up.lerp(n, 1 - Math.exp(-18 * H)).normalize()
  fwd.copy(t).multiplyScalar(Math.cos(b.psi)).addScaledVector(r, Math.sin(b.psi))
  fwd.addScaledVector(b.up, -fwd.dot(b.up)).normalize()
  right.crossVectors(fwd, b.up)
  const lean = clamp(b.vel.dot(right) * -0.012, -0.12, 0.12) + (b.psi * 0.16 * (1 - b.wall)) * clamp(b.vel.length() / 20, 0, 1)
    + Math.sin(b.stateTime * 17) * b.wobble * 0.28
  up.copy(b.up).multiplyScalar(Math.cos(lean)).addScaledVector(right, Math.sin(lean))
  right.crossVectors(fwd, up).normalize()
  m.makeBasis(right, up, tmp.copy(fwd).negate())
  b.quat.setFromRotationMatrix(m)
}
