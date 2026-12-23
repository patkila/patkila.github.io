import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { clamp, damp, smoothstep, Spring } from '../util/math.ts'
import { aimAt, bankAbout, chaseShape, keepInView, levelUp, rollShare, wrapAngle, type ChaseShape } from './cameraMath.ts'
import { blocked, keepInside } from './cameraSpace.ts'

/** Where a shot wants the camera: position, unit view direction, up and vertical fov. */
export interface Pose {
  eye: THREE.Vector3
  look: THREE.Vector3
  up: THREE.Vector3
  fov: number
}
export const createPose = (): Pose => ({ eye: new THREE.Vector3(), look: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), fov: 60 })

/**
 * The third-person follow. Everything is smoothed as an OFFSET from the goat, never as a world position,
 * so steady speed cannot jitter at any frame rate. `update()` once per frame writes the pose.
 */
export class ChaseCam {
  calm = false
  readonly dir = new THREE.Vector3(0, 0, -1) // smoothed direction of travel
  #roll = new Spring()
  #lag = new THREE.Vector3()
  #lift = 0 // smoothed goat height, partly ignored by the camera so jumps read
  #now: ChaseShape = { dist: 4.4, height: 2.5, side: 0, fov: 60 }
  #want: ChaseShape = { dist: 4.4, height: 2.5, side: 0, fov: 60 }
  #dolly = new Spring()
  #back = 0
  #carve = 0 // metres of sideways slide to the outside of the turn
  #boost = 0 // extra fov
  #reach = 1 // shortened when something is between camera and goat
  #snap = true

  reset(): void {
    this.#snap = true
    this.#back = this.#boost = this.#carve = 0
    this.#reach = 1
    this.#lag.set(0, 0, 0)
    this.#dolly = new Spring()
    this.#roll = new Spring()
  }

  /** The next update jumps straight to the wanted framing. */
  snap(): void {
    this.#snap = true
  }

  /** A small push in, the moment he gathers himself. */
  crouch(): void {
    this.#dolly.v -= 1.6
  }

  jump(power: number): void {
    this.#dolly.v += 2.5 * power
  }

  /** punch is 0..1, the quick push in after a headbutt lands. */
  update(game: Game, dt: number, lookBack: boolean, punch: number, out: Pose): void {
    const { player: p, camera, track } = game
    const snap = this.#snap
    this.#snap = false
    const rate = (r: number) => (snap ? 1 : 1 - Math.exp(-r * dt))
    const settle = (from: number, to: number, r: number) => (snap ? to : damp(from, to, r, dt))

    // heading follows velocity, never the trick rotation
    const speed = p.vel.length()
    const dir = this.dir
    if (speed > 3) v.copy(p.vel).divideScalar(speed)
    else if (p.mode === 'ride') v.copy(p.fwd)
    else v.copy(dir)
    v.y = clamp(v.y, -0.55, 0.4)
    v.normalize()
    if (snap) dir.copy(v)
    else dir.lerp(v, rate(speed > 3 ? 5 : 2)).normalize()

    const cave = track.cave(p.s)
    const riding = p.mode === 'ride'
    const bank = riding ? bankAbout(dir, p.normal) : 0
    const wall = smoothstep(0.5, 0.9, Math.abs(bank)) * (1 - cave)
    // a spring, not a filter: the roll speed never jumps, even where the tube ceiling flips the bank sign
    const roll = this.#roll
    const target = roll.x + wrapAngle(bank * rollShare(bank, cave) - roll.x)
    if (snap) {
      roll.x = target
      roll.v = 0
    } else if (dt) roll.step(target, riding ? 64 : 16, riding ? 16 : 8, dt)
    roll.x = wrapAngle(roll.x)
    levelUp(dir, up).applyAxisAngle(dir, roll.x)

    const want = chaseShape(speed, p.mode === 'air' ? p.airTime : 0, cave, wall, camera.aspect, this.calm, this.#want)
    const now = this.#now
    now.dist = settle(now.dist, want.dist, 3)
    now.height = settle(now.height, want.height, 4)
    now.side = settle(now.side, want.side, 2)
    now.fov = settle(now.fov, want.fov, 3)

    // inertia: hard acceleration drags the camera a little, bounded so it can never lose him
    v.copy(p.accel).multiplyScalar(-0.022).clampLength(0, 0.6)
    this.#lag.lerp(v, rate(5))
    this.#lift = settle(this.#lift, p.mode === 'air' ? clamp(p.height, 0, 7) : 0, 6)
    const dolly = dt ? this.#dolly.step(0, 40, 9, dt) : this.#dolly.x
    this.#carve = settle(this.#carve, riding ? -p.steer * 0.9 * (1 - cave) * (1 - wall) : 0, 3)
    const boost = 6 * p.boost * (this.calm ? 0.3 : 1)
    this.#boost = settle(this.#boost, boost, boost > this.#boost ? 14 : 2.5)

    this.#back = settle(this.#back, lookBack ? 1 : 0, 9)
    heading.copy(dir).applyAxisAngle(up, Math.PI * this.#back)
    right.crossVectors(heading, up).normalize()

    const eye = out.eye
    eye.copy(p.pos)
      .addScaledVector(heading, -(now.dist + dolly) * (1 - 0.14 * punch))
      .addScaledVector(up, now.height - this.#lift * 0.3)
      .addScaledVector(right, now.side + this.#carve)
      .add(this.#lag)
    out.fov = now.fov + this.#boost - 7 * punch

    const sHint = p.s - now.dist
    keepInside(game, eye, sHint)
    // something in the way: come closer, never push through
    centre.copy(p.pos).addScaledVector(p.up, 1.2)
    const hidden = blocked(game, eye, centre, sHint, NO_OBSTACLES)
    const reach = hidden ? Math.min(1, 2.5 / eye.distanceTo(centre)) : 1
    this.#reach = settle(this.#reach, reach, hidden ? 8 : 1.5)
    if (this.#reach < 0.999) {
      eye.lerp(centre, 1 - this.#reach)
      keepInside(game, eye, sHint, 0.6)
    }

    // his back sits low in the frame so the route shows above the hat; in big air he rides higher and the camera looks down
    const air = smoothstep(0.7, 2, p.mode === 'air' ? p.airTime : 0)
    v.copy(p.pos).addScaledVector(p.up, 1.1).addScaledVector(up, -this.#lift * 0.4).sub(eye)
    aimAt(v, heading, up, 0.63 - 0.14 * air, out.fov, out.look)
    keepInView(eye, out.look, centre, 1.3, out.fov, camera.aspect)
    out.up.copy(up)
  }
}

const NO_OBSTACLES: [] = []
const v = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3()
const heading = new THREE.Vector3(), centre = new THREE.Vector3()
