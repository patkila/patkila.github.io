import * as THREE from 'three'
import type { Game, Obstacle } from '../contract.ts'
import { createRow, fillRow } from '../terrain/profile.ts'
import { createContact, curvePoint } from '../track.ts'
import { smoothstep } from '../util/math.ts'
import { segmentDistance, softLimit } from './cameraMath.ts'

/** Where a camera may be and what it can see: the track walls, the cornice with its icicles, and obstacles. */

const contact = createContact()
const row = createRow()
const rim = { x: 0, y: 0, theta: 0 }
const section = { floor: 0, R: 0, a: 0, h: 0 }
const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
const NONE: [] = []

/**
 * Moves a camera position out of snow and walls, and out from under the overhanging lip.
 * `margin` is the least distance to the surface; `sHint` a track s within about 40 m.
 */
export function keepInside(game: Game, pos: THREE.Vector3, sHint: number, margin = 0.9): void {
  const { track } = game
  track.project(pos, sHint, contact)
  // base: never follow him below the rim of a pit, the walls down there are not a surface we can test
  const push = Math.max(margin - contact.height, 0.4 - contact.base)
  if (push > 0) pos.addScaledVector(contact.normal, push)

  // steep open walls carry a cornice that curls 1.5 m over the wall, fringed with icicles: stay inside that lip.
  // Everything here fades in by `weight`: zones morph, and a clamp that switches on is a jump cut.
  const s = contact.s
  const { a } = track.section(s, section)
  const steep = smoothstep(1.1, 1.35, a) * (1 - smoothstep(1.55, 1.75, a))
  if (steep <= 0) return
  fillRow(track, s, NONE, row)
  curvePoint(row.sec, row.uMax, rim)
  track.frame(s, frame)
  rel.subVectors(pos, frame.pos)
  const x = rel.dot(frame.right), y = rel.dot(frame.up)
  const under = smoothstep(rim.y - 8, rim.y - 5, y) * (1 - smoothstep(rim.y + 2, rim.y + 6, y))
  const weight = steep * under * Math.min(1, row.cornice * 2.5)
  if (weight <= 0) return
  const inside = Math.sign(x) * softLimit(Math.abs(x), rim.x - 2.5, 1)
  pos.addScaledVector(frame.right, (inside - x) * weight)
}

/** The drawn size of an obstacle as a camera sees it: pines and huts are far bigger than their collision capsules. */
function bulk(o: Obstacle): [radius: number, height: number] {
  if (o.kind === 'pine') return [o.height * 0.42, o.height * 1.35]
  if (o.kind === 'hut') return [o.radius * 1.35, o.height * 1.35]
  return [o.radius, o.height]
}

/**
 * True if snow or one of `obstacles` stands between eye and target. The last `skip` metres at the target
 * end do not count, and of the thing he is lying in only the core does: something has to be allowed to touch him.
 */
export function blocked(game: Game, eye: THREE.Vector3, target: THREE.Vector3, sHint: number, obstacles: Obstacle[], skip = 0.6): boolean {
  const len = eye.distanceTo(target)
  if (len <= skip) return false
  end.copy(target).lerp(eye, skip / len)
  for (const o of obstacles) {
    if (o.gone || o.height < 0.8) continue
    const [r, h] = bulk(o)
    base.copy(o.pos)
    top.copy(o.pos).addScaledVector(o.up, h)
    if (segmentDistance(eye, eye, base, top) < r) return true
    const core = Math.min(r, Math.max(0.35, segmentDistance(target, target, base, top) - 0.2))
    if (segmentDistance(eye, end, base, top) < core) return true
  }
  for (let i = 0; i < 4; i++) {
    rel.copy(eye).lerp(end, i / 4)
    game.track.project(rel, sHint, contact)
    if (contact.height < 0.15 && contact.base > -1) return true
  }
  return false
}

const rel = new THREE.Vector3(), end = new THREE.Vector3(), base = new THREE.Vector3(), top = new THREE.Vector3()
