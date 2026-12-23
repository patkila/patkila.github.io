import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { clamp, damp, lerp, smoothstep } from '../util/math.ts'
import type { Pose } from './cameraChase.ts'
import { aimAt, levelUp, orbitLerp, segmentDistance, wrapAngle } from './cameraMath.ts'
import { blocked, keepInside } from './cameraSpace.ts'

/** The shots that are not the follow: title, crash, pit fall and being caught. */

const UP = new THREE.Vector3(0, 1, 0)
const DEG = Math.PI / 180

/** World position of the thrown (or seated) rider's chest. */
export function riderChest(game: Game, out: THREE.Vector3): THREE.Vector3 {
  const chest = game.scene.getObjectByName('rider')?.userData['chest'] as THREE.Vector3 | undefined
  return chest ? out.copy(chest) : out.copy(game.player.pos).addScaledVector(game.player.up, 1.5)
}

/** The surface point at (s, u), or where it would be if a pit were not there. */
function ground(game: Game, s: number, u: number, out: THREE.Vector3): THREE.Vector3 {
  const d = game.track.bump(s, u)
  return game.track.surface(s, u, out, d < -2 ? -d : 0)
}

/** Low view of his face from the front quarter, the peaks behind, swaying over a narrow arc where nothing can cover him. */
export function titlePose(game: Game, clock: number, out: Pose): void {
  const { player: p, camera } = game
  const a = (74 + 9 * Math.sin(clock * 0.17)) * DEG // 0 is dead ahead of him
  const dist = 4.8 * Math.max(1, 1.3 / camera.aspect)
  v.set(p.fwd.x, 0, p.fwd.z).normalize().applyAxisAngle(UP, a)
  out.eye.copy(p.pos).addScaledVector(v, dist)
  out.eye.y += 0.5
  out.fov = 40
  keepInside(game, out.eye, p.s + dist, 0.5)

  const head = game.mounts?.head
  if (head) head.getWorldPosition(w)
  else w.copy(p.pos).addScaledVector(p.fwd, 0.8).addScaledVector(UP, 1.4)
  w.sub(out.eye).setY(0).normalize()
  // his face at 60% of the width: turn the camera left of it
  w.applyAxisAngle(UP, Math.atan(0.2 * Math.tan(20 * DEG) * camera.aspect))
  v.copy(p.pos).addScaledVector(UP, 1.3).sub(out.eye)
  aimAt(v, w, UP, 0.5, out.fov, out.look)
  levelUp(out.look, out.up)
}

/** Azimuths from "behind the direction of travel" that the crash camera can take, then straight above. */
const SIDES = [35, -35, 80, -80, 130, -130]

/** Rider first, goat second, close and with a clear line to both. `start()` at the crash, then `update()`. */
export class CrashCam {
  #az = 0
  #el = 0.3
  #fov = 50
  #pit = false
  #first = true

  start(game: Game, pit: boolean, from: Pose): void {
    this.#pit = pit
    this.#first = true
    this.#fov = from.fov
    this.#az = pit ? 0 : 35 * DEG
    this.#el = pit ? PIT_EL[0]! : 0.3
  }

  update(game: Game, dt: number, dir: THREE.Vector3, out: Pose): void {
    const { player: p } = game
    riderChest(game, chest)
    goat.copy(p.pos).addScaledVector(p.normal, 0.8)
    const sep = chest.distanceTo(goat)
    if (this.#pit) this.#fall(game, dt, sep, out)
    else this.#tumble(game, dt, dir, sep, out)
    out.fov = this.#fov
    levelUp(out.look, out.up)
  }

  /** Down the hole with them, PIT_DIST from the rider, from a side where no wall is in the way. */
  #fall(game: Game, dt: number, sep: number, out: Pose): void {
    const { player: p, track } = game
    track.frame(p.s, frame)
    const place = (az: number, el: number, to: THREE.Vector3) => to.copy(chest)
      .addScaledVector(frame.fwd, -Math.cos(az) * Math.cos(el) * PIT_DIST)
      .addScaledVector(frame.right, Math.sin(az) * Math.cos(el) * PIT_DIST)
      .addScaledVector(UP, Math.sin(el) * PIT_DIST)
    const open = (eye: THREE.Vector3) => clear(game, eye, chest, 0.5) && clear(game, eye, goat, 0)
    // hold the side until a wall comes between
    if (this.#first || !open(place(this.#az, this.#el, probe))) {
      search: for (const el of PIT_EL) for (const az of PIT_AZ) {
        if (!open(place(az * DEG, el, probe))) continue
        this.#az = az * DEG
        this.#el = el
        break search
      }
    }
    place(this.#az, this.#el, out.eye)
    focus.copy(chest).lerp(goat, 0.5)
    out.look.copy(focus).sub(out.eye).normalize()
    const fov = clamp((2 * Math.atan((sep * 0.8 + 1.2) / PIT_DIST)) / DEG, 40, 72)
    this.#fov = this.#first ? fov : damp(this.#fov, fov, 6, dt)
    this.#first = false
  }

  #tumble(game: Game, dt: number, dir: THREE.Vector3, sep: number, out: Pose): void {
    const { player: p } = game
    focus.copy(goat).sub(chest).clampLength(0, 1.6).multiplyScalar(0.45).add(chest)
    const dist = Math.min(5.5, 3 + 0.4 * sep)
    const behind = Math.atan2(-dir.x, -dir.z)
    const obstacles = game.obstacles.near(p.s - 14, p.s + 24)
    const level = Math.asin(clamp(1.4 / dist, 0, 0.8))

    let bestAz = this.#az, bestEl = level, bestD = dist, best = Infinity
    this.#place(game, behind + this.#az, this.#el, dist, probe)
    const jump = this.#first || blocked(game, probe, chest, p.s, obstacles)
    for (let i = 0; i <= SIDES.length; i++) {
      const az = i < SIDES.length ? SIDES[i]! * DEG : this.#az
      const el = i < SIDES.length ? level : 72 * DEG
      const d = dist
      this.#place(game, behind + az, el, d, probe)
      // turning costs a little, so it holds its side until something gets in the way
      let cost = Math.abs(wrapAngle(az - this.#az)) + 0.25 * Math.abs(az) + (i < SIDES.length ? 0 : 4)
      if (blocked(game, probe, chest, p.s, obstacles)) cost += 100
      if (blocked(game, probe, goat, p.s, obstacles)) cost += 4
      // the goat in front of the rider hides him
      if (probe.distanceTo(goat) < probe.distanceTo(chest) && segmentDistance(probe, chest, p.pos, goat) < 0.6) cost += 10
      if (cost < best) {
        best = cost
        bestAz = az
        bestEl = el
        bestD = best >= 100 ? 2.5 : d
      }
    }
    // a blocked view is left in one step: easing round would drag the lens through the trunk
    const k = jump ? 1 : 1 - Math.exp(-7 * dt)
    this.#first = false
    this.#az += wrapAngle(bestAz - this.#az) * k
    this.#el += (bestEl - this.#el) * k
    this.#place(game, behind + this.#az, this.#el, bestD, out.eye)
    out.look.copy(focus).sub(out.eye).normalize()
    this.#fov = damp(this.#fov, 50, 8, dt)
  }

  #place(game: Game, az: number, el: number, dist: number, out: THREE.Vector3): void {
    const flat = Math.cos(el) * dist
    out.set(focus.x + Math.sin(az) * flat, focus.y + Math.sin(el) * dist, focus.z + Math.cos(az) * flat)
    keepInside(game, out, game.player.s, 0.6)
  }
}

const PIT_DIST = 5
const PIT_EL = [40 * DEG, 62 * DEG, 80 * DEG]
const PIT_AZ = [0, 45, -45, 90, -90, 135, -135, 180] // degrees from uphill of him

/** No snow between eye and target, inside a hole too; the eye itself stays a good half metre off any surface. */
function clear(game: Game, eye: THREE.Vector3, target: THREE.Vector3, skip: number): boolean {
  const len = eye.distanceTo(target)
  for (let i = 0; i < 6; i++) {
    rel.copy(eye).lerp(target, (i / 6) * Math.max(0, 1 - skip / len))
    game.track.project(rel, game.player.s, contact)
    if (contact.height < (i ? 0.1 : 0.6)) return false
  }
  return true
}

const THROW = 0.45, CUT = 1.05 // seconds: the camera lands ahead of him; it cuts to the burial while the screen is white

/**
 * Caught: thrown ahead and turned back so the wall breaks over him, then a slow low orbit of the burial spot
 * for as long as the card stays. `start()` with the last pose, then `update()` every frame.
 */
export class CaughtCam {
  #t = 0
  #angle = 0 // middle of the arc
  #sway = 0
  #sense = 1
  #fov = 60
  #from = new THREE.Vector3()
  #focus = new THREE.Vector3()

  start(game: Game, dir: THREE.Vector3, from: Pose): void {
    this.#t = this.#sway = 0
    this.#sense = 1
    this.#fov = from.fov
    this.#from.copy(from.eye).sub(game.player.pos)
    this.#focus.copy(from.eye).addScaledVector(from.look, 6).sub(game.player.pos)
    this.#angle = Math.atan2(dir.x, dir.z) + 35 * DEG // downhill of him, three-quarter
  }

  update(game: Game, dt: number, dir: THREE.Vector3, out: Pose): void {
    const { player: p } = game
    this.#t += dt
    if (this.#t < CUT) {
      const k = smoothstep(0, THROW, this.#t)
      ground(game, p.s + 9, p.u * 0.5, probe)
      probe.addScaledVector(UP, 2.4).sub(p.pos)
      orbitLerp(this.#from, probe, k, out.eye).add(p.pos)
      keepInside(game, out.eye, p.s + 6 * k)
      focus.copy(p.pos).addScaledVector(dir, -3).addScaledVector(UP, 2)
      w.copy(this.#focus).add(p.pos).lerp(focus, k)
      out.look.copy(w).sub(out.eye).normalize()
      out.fov = lerp(this.#fov, 66, k)
    } else {
      ground(game, p.s, p.u, focus)
      // to and fro over a narrow arc (what lies there is laid out for this side), turning back early at any obstacle
      const next = this.#sway + this.#sense * 0.07 * dt
      this.#orbit(focus, out.eye, this.#angle + next)
      const hit = blocked(game, out.eye, w.copy(focus).addScaledVector(UP, 0.6), p.s, game.obstacles.near(p.s - 10, p.s + 10))
      if (hit || Math.abs(next) > 0.35) this.#sense = next > 0 ? -1 : 1
      this.#sway += this.#sense * 0.07 * dt
      this.#orbit(focus, out.eye, this.#angle + this.#sway)
      keepInside(game, out.eye, p.s, 0.7)
      // the card takes the right and the postcard the lower left: the spot sits just left of the middle, head above it
      v.copy(focus).sub(out.eye).setY(0).normalize()
      focus.addScaledVector(w.crossVectors(v, UP), 0.25).addScaledVector(UP, 0.05)
      out.look.copy(focus).sub(out.eye).normalize()
      out.fov = 48
    }
    levelUp(out.look, out.up)
  }

  #orbit(spot: THREE.Vector3, out: THREE.Vector3, angle: number): void {
    out.set(spot.x + Math.sin(angle) * 3.8, spot.y + 1.6, spot.z + Math.cos(angle) * 3.8)
  }
}

const v = new THREE.Vector3(), w = new THREE.Vector3(), probe = new THREE.Vector3()
const chest = new THREE.Vector3(), goat = new THREE.Vector3(), focus = new THREE.Vector3()
const rel = new THREE.Vector3(), contact = createContact()
const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
