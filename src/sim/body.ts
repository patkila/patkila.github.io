import * as THREE from 'three'
import { FIT, type Game, type InputState } from '../contract.ts'
import { clamp, lerp } from '../util/math.ts'
import type { Scoring } from './score.ts'
import { createProbe, type Probe } from './surface.ts'

export const G = 14 // heavier than real so air time reads snappy, not floaty
export const H = 1 / 120
export const COM = FIT.comHeight

export type State = 'ground' | 'air' | 'tumble' | 'buried'

/** All physics state of the goat at the current substep. PlayerState is an interpolated view of this. */
export interface Body {
  state: State
  stateTime: number
  pos: THREE.Vector3 // root
  vel: THREE.Vector3
  quat: THREE.Quaternion
  com: THREE.Vector3 // integrated while airborne or tumbling
  probe: Probe // under the root on the ground, under the COM in the air
  up: THREE.Vector3 // smoothed up while grounded
  psi: number // heading relative to downhill, radians, + to the right
  height: number
  charge: number
  buffer: number // seconds a released jump stays queued
  bufferCharge: number
  jumped: boolean // this air time started with a jump (or has lasted long enough to show)
  wall: number // 0..1 adhesion
  wallrun: boolean
  wallTime: number
  loop: number // unwrapped bank angle, for tube loops
  wobble: number
  immune: number
  ram: number
  ramTime: number
  ramUsed: boolean // this lunge has already paid its burst and combo step
  stumble: number // seconds until the next soft hit without a headbutt can slow him again
  boostTime: number // seconds left of a speed burst
  boostPower: number // m/s the burst lifts his cruising speed by
  kick: number // m/s of that burst not yet added to the velocity
  lockJump: boolean // jump was mashed while down: ignored until released
  prevJump: boolean
  prevRam: boolean
  prevBleat: boolean
  // air tricks
  flip: number // accumulated, + backwards
  spin: number // accumulated, + to the left
  flipRate: number
  spinRate: number
  pitchHeld: number // sign of an axis held at takeoff: it does not trick until released or reversed
  spinHeld: number
  hopped: boolean // this air time was asked for with the jump key
  fromTheta: number
  overPit: boolean
  landN: THREE.Vector3
  landT: number // predicted seconds to touchdown
  predict: number
  // crash
  omega: THREE.Vector3
  duration: number
  mashed: number // jump presses while down
  downGap: number // how far back the avalanche was when he fell
  cause: 'obstacle' | 'landing' | 'pit'
}

export function createBody(): Body {
  return {
    state: 'ground', stateTime: 0,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), com: new THREE.Vector3(),
    probe: createProbe(), up: new THREE.Vector3(0, 1, 0),
    psi: 0, height: 0, charge: 0, buffer: 0, bufferCharge: 0, jumped: false,
    wall: 0, wallrun: false, wallTime: 0, loop: 0, wobble: 0, immune: 0, ram: 0, ramTime: 9, ramUsed: false, stumble: 0,
    boostTime: 0, boostPower: 0, kick: 0, lockJump: false,
    prevJump: false, prevRam: false, prevBleat: false,
    flip: 0, spin: 0, flipRate: 0, spinRate: 0, pitchHeld: 0, spinHeld: 0, hopped: false,
    fromTheta: 0, overPit: false, landN: new THREE.Vector3(0, 1, 0), landT: 0, predict: 0,
    omega: new THREE.Vector3(), duration: 0, mashed: 0, downGap: 0, cause: 'obstacle',
  }
}

/** What every physics step gets to work with. */
export interface Sim {
  game: Game
  b: Body
  score: Scoring
  ctl: InputState
}

export function setState(b: Body, state: State): void {
  b.state = state
  b.stateTime = 0
}

export const BOOST_SECONDS = 1.2

/** Buys speed with style: `power` m/s now, and the same again on the cruising speed while it lasts. */
export function boost(b: Body, power: number): void {
  b.boostTime = BOOST_SECONDS
  b.boostPower = Math.max(power, b.boostPower)
  b.kick = Math.min(6, b.kick + power)
}

export const WALL_PAY = 120 // points per second on a wall

/** Starts or ends a wall ride; ending one that lasted banks what `score.live` showed. */
export function setWallrun({ game, b, score }: Sim, on: boolean): void {
  if (b.wallrun === on) return
  b.wallrun = on
  if (!on && b.wallTime > 0.8 && b.state !== 'tumble') {
    const points = Math.round(b.wallTime * WALL_PAY)
    score.award('Wall Ride', points)
    boost(b, Math.min(6, points / 200))
  }
  b.wallTime = 0
  game.score.live = on ? 'Wall Ride' : ''
  game.score.livePoints = 0
  game.events.emit('wallrun', { on })
}

/** Places the centre of mass above the root as drawn (lean included), so ground to air has no pop. */
export function liftCom(b: Body): void {
  b.com.set(0, COM, 0).applyQuaternion(b.quat).add(b.pos)
}

/** Ground to air. Velocity is already whatever the surface gave him. */
export function enterAir(sim: Sim, jumped: boolean): void {
  const { b, ctl } = sim
  liftCom(b)
  b.jumped = jumped
  b.flip = b.spin = b.flipRate = b.spinRate = 0
  b.pitchHeld = Math.abs(ctl.pitch) < 0.1 ? 0 : Math.sign(ctl.pitch)
  b.spinHeld = Math.abs(ctl.spin) < 0.1 ? 0 : Math.sign(ctl.spin)
  b.hopped = false
  b.fromTheta = b.probe.c.theta
  b.overPit = false
  b.landN.copy(b.probe.n)
  b.landT = 0.5
  b.predict = 0
  setState(b, 'air')
  setWallrun(sim, false)
}

const push = new THREE.Vector3()
/** Releases a charged jump from the ground (or within coyote time). Off a wall it also throws him across. */
export function jump(sim: Sim, charge: number): void {
  const { game, b } = sim
  const n = b.probe.n
  const wall = clamp((Math.abs(b.probe.c.theta) - 0.45) / 0.45, 0, 1)
  push.copy(n).multiplyScalar(lerp(lerp(4.5, 9, charge), lerp(12, 15, charge), wall))
  push.y += wall * Math.max(0, 1 - Math.max(n.y, 0)) * lerp(6, 9, charge)
  if (b.state === 'ground') enterAir(sim, true)
  else if (b.vel.y < 0) b.vel.y = 0
  b.vel.add(push)
  b.jumped = b.hopped = true
  b.charge = b.buffer = 0
  game.events.emit('jump', { power: charge })
}
