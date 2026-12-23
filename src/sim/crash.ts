import * as THREE from 'three'
import { clamp, smoothstep } from '../util/math.ts'
import { COM, G, H, liftCom, setState, setWallrun, type Sim } from './body.ts'
import { orient } from './ground.ts'
import { basis, findSafe, probe, trackFrame, UP } from './surface.ts'

const REST = 0.6 // tumbling radius
// seconds down, what each press of jump takes off, and the least it can come to
const DOWN = 1.8, MASH = 0.15, DOWN_MIN = 1.2
const PIT_DOWN = 1.6 // no sliding on down there, so every second costs the full closing speed
// one mistake from a safe distance is never the last: with the wall this close he scrambles up early
const SAFE_GAP = 20, SCRAMBLE_GAP = 10, SCRAMBLE_AT = 0.9
const before = new THREE.Vector3()
const up = new THREE.Vector3(), tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3()
const q = new THREE.Quaternion(), m = new THREE.Matrix4()
// the hole he is falling into, and whether he has hit its floor
let hole = { s0: 0, s1: 0, u0: 0, u1: 0, landed: false }

/** Throws the rider and starts the goat tumbling. The event carries the rider's launch velocity. */
export function crash(sim: Sim, cause: 'obstacle' | 'landing' | 'pit'): void {
  const { game, b, score } = sim
  if (b.state === 'ground') liftCom(b)
  const speed = b.vel.length()
  b.cause = cause
  b.duration = cause === 'pit' ? PIT_DOWN : DOWN
  b.mashed = 0
  b.downGap = game.avalanche.gap
  const n = b.probe.n
  if (cause === 'pit') {
    const { s, u } = b.probe.c
    const pit = game.track.features(s - 3, s + 3).find((f) => f.kind === 'pit')
    hole = pit ? { ...pit, landed: false } : { s0: s - 6, s1: s + 6, u0: u - 5, u1: u + 5, landed: false }
  }
  b.omega.crossVectors(n, b.vel).multiplyScalar(cause === 'pit' ? 0.12 : 1 / 2.4).clampLength(0, 11)
  const throwVel = b.vel.clone().addScaledVector(n.y > 0 ? UP : n, 4.5)
  if (speed > 1) throwVel.addScaledVector(tmp.copy(b.vel).normalize(), 3)
  if (cause === 'obstacle') b.vel.multiplyScalar(0.35).addScaledVector(n, 3)
  else if (cause === 'landing') b.vel.multiplyScalar(0.55) // ploughs in rather than sliding on at full tilt
  setState(b, 'tumble')
  setWallrun(sim, false)
  b.charge = b.buffer = b.wobble = b.loop = 0
  score.breakCombo()
  score.save()
  game.events.emit('crash', { vel: throwVel, cause })
}

/** The goat as a rigid ball: bounce, roll, grind to a halt, get up, remount. */
export function tumbleStep(sim: Sim): void {
  const { game, b } = sim
  const pr = b.probe
  const pit = b.cause === 'pit'
  if (sim.ctl.jump && !b.prevJump) b.duration = Math.max(DOWN_MIN, (pit ? PIT_DOWN : DOWN) - MASH * ++b.mashed)
  if (sim.ctl.jump) b.lockJump = true
  b.vel.y -= G * H
  before.copy(b.com)
  b.com.addScaledVector(b.vel, H)
  probe(game.track, b.com, pr.c.s, pr)
  const c = pr.c
  const getUp = pit ? 0 : smoothstep(b.duration - 0.55, b.duration, b.stateTime)
  const rest = REST + (COM - REST) * getUp

  if (pit) {
    // swallowed: lose the forward speed and hit the floor
    b.vel.x *= 1 - 3 * H
    b.vel.z *= 1 - 3 * H
    // the walls hold him: below the lip he is eased in from them, never through into the snow
    const s = clamp(c.s, hole.s0 + 2.5, hole.s1 - 2.5), u = clamp(c.u, hole.u0 + 2.5, hole.u1 - 2.5)
    if (c.base < -1.5 && (s !== c.s || u !== c.u)) {
      game.track.surface(s, u, tmp)
      const ease = 1 - Math.exp(-14 * H)
      b.com.x += (tmp.x - b.com.x) * ease
      b.com.z += (tmp.z - b.com.z) * ease
      b.vel.x *= 1 - ease
      b.vel.z *= 1 - ease
    }
    if (c.base < -22) b.vel.multiplyScalar(0.9) // never out of the world
    const deep = game.track.bump(s, u) + rest - c.base
    if (deep > 0 && c.base < -5) {
      b.com.addScaledVector(pr.curveN, deep)
      const into = b.vel.dot(pr.curveN)
      if (into < 0) b.vel.addScaledVector(pr.curveN, into < -4 ? -into * 1.2 : -into)
      b.vel.multiplyScalar(Math.exp(-5 * H))
      b.omega.multiplyScalar(Math.exp(-5 * H))
      if (!hole.landed) {
        hole.landed = true
        game.events.emit('land', { impact: -into, airTime: b.stateTime })
      }
    }
  } else if (c.height < rest) {
    b.com.addScaledVector(pr.curveN, rest - c.height)
    const n = pr.n
    const into = b.vel.dot(n)
    if (into < 0) b.vel.addScaledVector(n, into < -3 ? -into * 1.3 : -into)
    const out = b.vel.dot(n)
    tmp.copy(b.vel).addScaledVector(n, -out)
    const v = tmp.length()
    if (v > 0.01) b.vel.addScaledVector(tmp, -Math.min(v, ((b.cause === 'landing' ? 16 : 8) + getUp * 30) * H) / v)
    b.omega.lerp(tmp.crossVectors(n, b.vel).multiplyScalar(1 / 1.2), 1 - Math.exp(-6 * H))
  }

  const spin = b.omega.length()
  if (spin > 0.01 && getUp < 0.6) b.quat.premultiply(q.setFromAxisAngle(tmp.copy(b.omega).divideScalar(spin), spin * H)).normalize()
  if (getUp > 0) {
    up.copy(pr.n)
    fwd.copy(pr.t)
    right.crossVectors(fwd, up)
    m.makeBasis(right, up, tmp.copy(fwd).negate())
    q.setFromRotationMatrix(m)
    b.quat.slerp(q, 1 - Math.exp(-(3 + 14 * getUp) * H))
  }
  up.set(0, 1, 0).applyQuaternion(b.quat)
  b.pos.copy(b.com).addScaledVector(up, -COM)
  b.height = Math.max(0, c.height - rest)
  b.omega.multiplyScalar(Math.exp(-0.4 * H))

  const scramble = b.downGap >= SAFE_GAP && game.avalanche.gap < SCRAMBLE_GAP && b.stateTime >= SCRAMBLE_AT
  if (b.stateTime >= b.duration || scramble) remount(sim)
}

/** Back on the hooves at a safe spot, with a head start and a moment of immunity. */
function remount(sim: Sim): void {
  const { game, b } = sim
  const pr = b.probe
  let { s, u } = pr.c
  const safe = findSafe(game, s)
  const hereOk = b.cause !== 'pit' && safe.s === s && pr.c.base > -1 && Math.abs(u) < 12 && pr.n.y > 0.7
    && game.obstacles.near(s - 3, s + 12).every((o) => o.gone || Math.abs(o.u - u) > o.radius + 1.5)
  if (!hereOk) {
    s = safe.s
    u = safe.u
  }
  game.track.surface(s, u, b.pos)
  probe(game.track, b.pos, s, pr)
  basis(pr, trackFrame(game.track, pr.c.s).fwd)
  b.vel.copy(pr.t).multiplyScalar(14)
  b.up.copy(pr.n)
  b.psi = b.wall = 0
  b.height = 0
  orient(sim) // or he shows up for a frame or two still the way he tumbled, upside down
  b.immune = 1.5
  b.omega.set(0, 0, 0)
  setState(b, 'ground')
  game.events.emit('remount', {})
}

/** Metres of pit-free run around a burial: the wreckage lies up to 14 m out. */
const CLEAR = 16

/**
 * Under the snow, hidden by the whiteout: if he was caught somewhere that makes no picture (down a hole or beside
 * one, up a wall, in the air, against a tree), lay him on open floor just past it. True if it moved him.
 */
export function layOut(sim: Sim): boolean {
  const { game, b } = sim
  const { track, obstacles } = game
  const pr = b.probe, c = pr.c
  const pitAt = (s: number) => track.features(s - CLEAR, s + CLEAR).find((f) => f.kind === 'pit')
  const crowded = (s: number, u: number) => obstacles.near(s - 5, s + 5).some((o) => !o.gone && o.solid && Math.abs(o.u - u) < o.radius + 3)
  const open = c.base > -1 && c.height < 1.5 && Math.abs(c.u) < track.section(c.s).floor + 3
  if (open && !pitAt(c.s) && !crowded(c.s, c.u)) return false

  let s = c.s, u = 0
  for (let i = 0; i < 100; i++, s += 3) {
    if (pitAt(s) || track.features(s - 6, s + 6).length) continue
    const lane = [0, 3, -3].find((l) => !crowded(s, l))
    if (lane === undefined) continue
    u = lane
    break
  }
  track.surface(s, u, b.pos)
  probe(track, b.pos, s, pr)
  b.vel.set(0, 0, 0)
  b.omega.set(0, 0, 0)
  b.up.copy(pr.n)
  b.psi = b.height = 0
  orient(sim)
  return true
}
