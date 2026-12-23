import * as THREE from 'three'
import { clamp, lerp, smoothstep } from '../util/math.ts'

/** Pure camera math: no game state, no DOM. The rig uses it; tests and sandboxes can plot it. */

export interface ChaseShape {
  dist: number // metres behind the goat
  height: number // metres above his hooves, along the camera's up
  side: number // metres to the right
  fov: number // vertical, degrees
}

/** Chase framing for a speed (m/s), seconds airborne, cave amount 0..1, wall-run amount 0..1 and viewport aspect. */
export function chaseShape(speed: number, airTime: number, cave: number, wall: number, aspect: number, calm: boolean, out: ChaseShape): ChaseShape {
  const t = smoothstep(6, 36, speed)
  const air = smoothstep(0.7, 2, airTime)
  out.dist = (lerp(4.2, 3.85, t) + 1.4 * air) * lerp(1, 1.05, cave) * Math.max(1, 1.45 / aspect)
  // low on a wall, so the drop opens sideways under him
  out.height = lerp(lerp(2.5, 2.2, t), 1.8, wall) * lerp(1, 0.45, air)
  out.side = 1.6 * air * lerp(1, 0.4, cave)
  out.fov = calm ? lerp(60, 65, t) : lerp(60, 72, t)
  return out
}

/** How much of the surface bank the camera copies: 80% on open walls; in the ice tube 55%, rising towards the ceiling. */
export const rollShare = (bank: number, cave = 0) => {
  const b = Math.abs(bank)
  return lerp(lerp(0.55, 0.8, smoothstep(0.5, 0.9, b)), lerp(0.55, 0.8, smoothstep(1.7, 2.7, b)), cave)
}

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3()
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, -1)

/** Level up vector for a view direction: world up with the component along dir removed. */
export function levelUp(dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(Y).addScaledVector(dir, -dir.y)
  return out.lengthSq() < 1e-6 ? out.copy(Z) : out.normalize()
}

/** Signed angle about dir from level up to the surface normal. */
export function bankAbout(dir: THREE.Vector3, normal: THREE.Vector3): number {
  levelUp(dir, a)
  b.copy(normal).addScaledVector(dir, -normal.dot(dir))
  if (b.lengthSq() < 1e-6) return 0
  return Math.atan2(c.crossVectors(a, b).dot(dir), a.dot(b))
}

/**
 * The view direction that puts a point, seen along `to` from the eye, at `screenY` (0 top .. 1 bottom)
 * with the camera yawed along `heading` and rolled to `up`.
 */
export function aimAt(to: THREE.Vector3, heading: THREE.Vector3, up: THREE.Vector3, screenY: number, fov: number, out: THREE.Vector3): THREE.Vector3 {
  const elevation = Math.atan2(to.dot(up), to.dot(heading))
  const pitch = elevation + Math.atan((screenY * 2 - 1) * Math.tan((fov * Math.PI) / 360))
  return out.copy(heading).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)).normalize()
}

/**
 * Turns unit `look` just far enough that a sphere (centre, radius) seen from `eye` lies inside
 * the vertical and horizontal view cone. This is the "never lose the goat" guarantee.
 */
export function keepInView(eye: THREE.Vector3, look: THREE.Vector3, centre: THREE.Vector3, radius: number, fov: number, aspect: number): void {
  a.copy(centre).sub(eye)
  const dist = a.length()
  if (dist < 1e-3) return
  a.divideScalar(dist)
  const half = (fov * Math.PI) / 360
  const limit = Math.max(Math.min(half, Math.atan(Math.tan(half) * aspect)) - Math.asin(clamp(radius / dist, 0, 0.95)) - 0.02, 0.05)
  const angle = look.angleTo(a)
  if (angle <= limit) return
  b.crossVectors(look, a)
  if (b.lengthSq() < 1e-9) b.copy(Y)
  look.applyAxisAngle(b.normalize(), angle - limit)
}

/** Blends two offsets from a subject by angle round it, distance and height, so a move swings past him, not through him. */
export function orbitLerp(from: THREE.Vector3, to: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const a0 = Math.atan2(from.x, from.z)
  const angle = a0 + wrapAngle(Math.atan2(to.x, to.z) - a0) * t
  const r = lerp(Math.hypot(from.x, from.z), Math.hypot(to.x, to.z), t)
  return out.set(Math.sin(angle) * r, lerp(from.y, to.y, t), Math.cos(angle) * r)
}

/** x limited to `limit`, easing into it over the last `ease` metres so nothing pops. */
export const softLimit = (x: number, limit: number, ease: number) =>
  x <= limit - ease ? x : limit - ease * Math.exp(-(x - limit + ease) / ease)

/** Shortest distance between segments p0-p1 and q0-q1. */
export function segmentDistance(p0: THREE.Vector3, p1: THREE.Vector3, q0: THREE.Vector3, q1: THREE.Vector3): number {
  a.subVectors(p1, p0)
  b.subVectors(q1, q0)
  c.subVectors(p0, q0)
  const aa = a.dot(a), bb = b.dot(b), ab = a.dot(b), ac = a.dot(c), bc = b.dot(c)
  const den = aa * bb - ab * ab
  let s = den > 1e-9 ? clamp((ab * bc - ac * bb) / den, 0, 1) : 0
  const t = bb > 1e-9 ? clamp((ab * s + bc) / bb, 0, 1) : 0
  s = aa > 1e-9 ? clamp((ab * t - ac) / aa, 0, 1) : 0
  return d.copy(c).addScaledVector(a, s).addScaledVector(b, -t).length()
}
