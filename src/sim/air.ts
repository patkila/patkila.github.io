import * as THREE from 'three'
import { clamp, damp } from '../util/math.ts'
import { boost, COM, G, H, jump, setState, type Sim } from './body.ts'
import { crash } from './crash.ts'
import { bounds, orient } from './ground.ts'
import { createProbe, probe, trackFrame, UP } from './surface.ts'

const FLIP = 7.6, SPIN = 8.6
const X = new THREE.Vector3(1, 0, 0)
const look = createProbe()
const p = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3()
const q = new THREE.Quaternion(), dq = new THREE.Quaternion(), m = new THREE.Matrix4()

/** One substep of flight. The centre of mass follows the parabola; the body turns about it. */
export function airStep(sim: Sim): void {
  const { game, b, ctl } = sim
  const pr = b.probe
  b.vel.y -= G * H
  const v0 = b.vel.length()
  b.vel.multiplyScalar(1 - (0.0009 * v0 + Math.max(0, v0 - 33) * 0.015) * H)
  if (ctl.steer) b.vel.applyAxisAngle(UP, -ctl.steer * 0.32 * H)
  bounds(sim)
  b.com.addScaledVector(b.vel, H)
  probe(game.track, b.com, pr.c.s, pr)

  b.predict -= H
  b.landT -= H
  if (b.predict <= 0) {
    predictLanding(sim)
    b.predict = 0.1
  }
  rotate(sim)
  up.set(0, 1, 0).applyQuaternion(b.quat)
  b.pos.copy(b.com).addScaledVector(up, -COM)
  const c = pr.c
  b.height = Math.max(0, c.height - COM * up.dot(pr.n))
  b.up.copy(up)
  if (!b.jumped && b.stateTime > 0.12 && c.height > COM + 0.15) b.jumped = true
  if (c.base - c.height < -8) b.overPit = true

  // coyote time and jump buffer
  if (ctl.jump) b.charge = b.stateTime < 0.12 && !b.jumped ? Math.min(1, b.charge + H / 0.6) : b.charge
  else if (b.prevJump) {
    if (b.stateTime < 0.12 && !b.jumped) {
      jump(sim, b.charge)
      return
    }
    b.buffer = 0.12
    b.bufferCharge = b.charge
  }
  b.buffer = Math.max(0, b.buffer - H)

  if (c.base < -2.5) {
    crash(sim, 'pit')
    return
  }
  const touch = COM * Math.max(up.dot(pr.n), 0.45)
  const into = b.vel.dot(pr.n)
  if (c.height < touch && into < 0.8 && (b.stateTime > 0.05 || c.height < touch - 0.2)) land(sim, -into)
  else if (c.height < touch - 0.25 && c.base > -1.5) {
    // rising into a surface (tube ceiling, far lip): keep him out of it
    b.com.addScaledVector(pr.curveN, touch - 0.25 - c.height)
    if (into < 0) b.vel.addScaledVector(pr.n, -into)
  }
}

/** Coarse ballistic look-ahead for the landing normal and time. Used for self-righting. */
function predictLanding({ game, b }: Sim): void {
  p.copy(b.com)
  v.copy(b.vel)
  let s = b.probe.c.s
  const step = 0.06
  for (let i = 1; i <= 50; i++) {
    v.y -= G * step
    p.addScaledVector(v, step)
    probe(game.track, p, s, look)
    s = look.c.s
    if (look.c.height < COM && v.dot(look.n) < 0) {
      b.landN.copy(look.n)
      b.landT = i * step
      return
    }
  }
  b.landN.copy(look.n.y > 0.3 ? look.n : UP)
  b.landT = 3
}

/** Trick rotation while keys are held, otherwise self-righting towards the predicted landing. */
function rotate({ b, ctl }: Sim): void {
  // armed by the raw key: released, or pushed the other way
  if (Math.abs(ctl.pitch) < 0.1 || ctl.pitch * b.pitchHeld < 0) b.pitchHeld = 0
  if (Math.abs(ctl.spin) < 0.1 || ctl.spin * b.spinHeld < 0) b.spinHeld = 0
  // a key held a little too long must not spoil a trick that is as good as landed
  const landed = b.landT < 0.4 && up.set(0, 1, 0).applyQuaternion(b.quat).dot(b.landN) > 0.36
  const pitch = b.pitchHeld || landed ? 0 : ctl.pitch, spin = b.spinHeld || landed ? 0 : ctl.spin
  b.flipRate = damp(b.flipRate, -pitch * FLIP, 16, H)
  b.spinRate = damp(b.spinRate, -spin * SPIN, 16, H)
  b.flip += b.flipRate * H
  b.spin += b.spinRate * H
  b.quat.multiply(dq.setFromAxisAngle(X, b.flipRate * H)).multiply(dq.setFromAxisAngle(UP, b.spinRate * H)).normalize()
  if (pitch || spin || b.stateTime < 0.08) return

  up.copy(b.landN)
  fwd.copy(b.vel).addScaledVector(up, -b.vel.dot(up))
  if (fwd.lengthSq() < 4) fwd.set(0, 0, -1).applyQuaternion(b.quat).addScaledVector(up, -fwd.dot(up))
  fwd.normalize()
  right.crossVectors(fwd, up).normalize()
  m.makeBasis(right, up, v.copy(fwd).negate())
  q.setFromRotationMatrix(m)
  const angle = b.quat.angleTo(q)
  if (angle < 1e-4) return
  // faster when the ground is close
  const rate = b.landT < 0.35 ? 12 : 6
  const step = Math.min(angle * (1 - Math.exp(-rate * H)), rate * 1.4 * H)
  dq.copy(b.quat)
  b.quat.rotateTowards(q, step)
  dq.invert().multiply(b.quat)
  const sign = dq.w < 0 ? -2 : 2
  b.flip += dq.x * sign
  b.spin += dq.y * sign
}

/** Judges the touchdown: clean, sketchy or wipe-out, then names whatever he pulled off. */
function land(sim: Sim, impact: number): void {
  const { game, b, score, ctl } = sim
  const pr = b.probe, n = pr.n
  up.set(0, 1, 0).applyQuaternion(b.quat)
  fwd.set(0, 0, -1).applyQuaternion(b.quat)
  const tilt = Math.acos(clamp(up.dot(n), -1, 1))
  fwd.addScaledVector(n, -fwd.dot(n)).normalize()
  v.copy(b.vel).addScaledVector(n, -b.vel.dot(n))
  const yaw = v.lengthSq() > 9 && fwd.lengthSq() > 0.5 ? Math.acos(clamp(fwd.dot(v) / v.length(), -1, 1)) : 0
  const flips = Math.floor((Math.abs(b.flip) + 1.3) / (Math.PI * 2))
  const spins = Math.floor((Math.abs(b.spin) + 1.3) / (Math.PI * 2))
  const tricked = Math.abs(b.flip) > 1.5 || Math.abs(b.spin) > 1.5
  const airTime = b.stateTime
  const shown = b.jumped || airTime > 0.2

  const wipe = tilt > 2.4 || impact > 34 || (tricked && (tilt > 1.25 || yaw > 2))
  if (wipe && b.immune <= 0) {
    b.vel.copy(v)
    crash(sim, 'landing')
    return
  }
  const sketchy = shown && (tilt > 0.65 || (tricked && yaw > 0.8) || impact > 24)

  // keep the speed along the surface, then settle on it
  b.vel.copy(v).multiplyScalar(sketchy ? 0.72 : 1)
  // drop the root straight onto the surface, no sideways pop
  b.pos.addScaledVector(n, COM * up.dot(n) - pr.c.height)
  const t = fwd.dot(pr.t), r = fwd.dot(pr.r)
  b.psi = clamp(Math.atan2(r, t), -1.2, 1.2)
  if (Math.abs(b.psi) > 1.19 || yaw > 1.6) b.psi = clamp(Math.atan2(v.dot(pr.r), v.dot(pr.t)), -1.2, 1.2)
  b.up.copy(up.dot(n) > 0 ? up : n)
  b.height = 0
  // the root sits beside the point the centre of mass was judged over: on a steep pit edge that can leave it under the snow
  probe(game.track, b.pos, pr.c.s, pr)
  if (pr.c.height < 0 && pr.c.base > -2.5) b.pos.addScaledVector(pr.curveN, -pr.c.height)
  if (airTime > 0.45) b.loop = 0
  if (sketchy) {
    b.wobble = 1
    score.breakCombo()
  }
  const theta = pr.c.theta
  setState(b, 'ground')
  if (shown) game.events.emit('land', { impact: Math.max(0, impact), airTime })
  orient(sim)

  if (shown) {
    let name = ''
    let points = 0
    if (flips) {
      name = `${['', '', 'Double ', 'Triple '][flips] ?? `${flips}x `}${b.flip > 0 ? 'Backflip' : 'Frontflip'}`
      points += 500 * flips * flips
    }
    if (spins) {
      name += `${name ? ' ' : ''}Goat ${spins * 360}`
      points += 400 * spins * spins
    }
    if (Math.abs(b.fromTheta) > 0.6 && Math.abs(theta) > 0.6 && Math.sign(theta) !== Math.sign(b.fromTheta)) {
      name += `${name ? ' ' : ''}Wall Transfer`
      points += 600
    }
    if (airTime > 1.3) {
      name ||= airTime > 2.2 ? 'Colossal Air' : 'Big Air'
      points += Math.round(airTime * 150)
    }
    if (b.overPit && !name) {
      name = 'Crevasse Clear'
      points += 250
    }
    if (name) {
      // air that nobody asked for pays but builds no combo and buys no speed
      const clean = !sketchy && (b.hopped || tricked)
      score.award(sketchy ? `Sketchy ${name}` : name, sketchy ? points / 2 : points, clean)
      if (clean) boost(b, Math.min(6, points / 200))
    }
  }
  b.flip = b.spin = 0
  if (shown) b.charge = 0 // a bump too short to notice does not cost a jump he is still charging
  if (b.buffer > 0 && !ctl.jump) jump(sim, b.bufferCharge)
}
