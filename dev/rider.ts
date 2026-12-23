import * as THREE from 'three'
import type { System } from '../src/contract.ts'
import { createGoat } from '../src/goat/index.ts'
import { createRider } from '../src/rider/index.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'
import { standInGoat } from './rider-goat.ts'

/**
 * Rider sandbox. Harness switches plus ?crash=1 (crash at 3 s, remount at 6 s), ?title=1, ?threat=1,
 * ?steer=, ?charge=, ?ram=, ?brake= (force a state), ?speed=, ?buried=1 (swallowed at 2 s), ?pit=1 (with ?crash=1), ?real=1 (ride the goat module), ?zoom=30 (fov while down), ?cam=hands|handR|face|back|rear|front|full (close-ups).
 */
const q = new URLSearchParams(location.search)
const game = devGame()
const built = performance.now()
const rider = createRider(game)
Object.assign(window, { __buildMs: performance.now() - built })

let clock = 0, next = 3, down = false
const script: System = {
  reset() { clock = 0; next = 3; down = false },
  update(dt) {
    clock += dt
    const p = game.player
    for (const k of ['steer', 'brake', 'ram'] as const) if (q.has(k)) p[k] = Number(q.get(k))
    if (q.has('charge')) p.jumpCharge = p.crouch = Number(q.get('charge'))
    if (q.has('title')) game.phase = 'title'
    if (q.has('threat')) game.avalanche.threat = Number(q.get('threat'))
    if (down) p.mode = 'crash'
    if (q.has('buried') && clock > 2) p.mode = 'buried'
    if (q.has('crash') && clock > next) {
      down = !down
      if (down) { game.events.emit('crash', { vel: p.vel.clone().multiplyScalar(0.7), cause: q.has('pit') ? 'pit' : 'obstacle' }); next += 3 }
      else { p.mode = 'ride'; game.events.emit('remount', {}); next += 3 }
    }
  },
}

// [eye, look-at] in goat space
const CAMS: Record<string, [number[], number[]]> = {
  hands: [[0.35, 2.25, 0.35], [0, 1.58, -0.45]],
  handR: [[0.75, 1.85, -0.75], [0.17, 1.6, -0.48]],
  handTop: [[0.3, 2.35, -0.45], [0.16, 1.6, -0.5]],
  grip: [[0.72, 1.95, -0.2], [0.17, 1.59, -0.5]],
  outer: [[0.8, 1.8, -0.75], [0.17, 1.6, -0.5]],
  above: [[0.55, 2.2, -0.75], [0.17, 1.6, -0.5]],
  under: [[0.75, 1.3, -0.65], [0.17, 1.6, -0.5]],
  tight: [[0.44, 1.78, -0.62], [0.17, 1.6, -0.49]],
  tight2: [[0.3, 1.72, -0.22], [0.17, 1.6, -0.5]],
  gripIn: [[-0.25, 1.9, -0.95], [0.17, 1.59, -0.5]],
  glance: [[0, 2.4, 3], [0, 1.6, 0]],
  face: [[0.55, 1.95, -1.6], [0, 1.82, -0.1]],
  back: [[0.9, 2.3, 2.1], [0, 1.45, 0]],
  rear: [[0, 2.9, 4.2], [0, 1.3, -0.6]],
  front: [[-0.9, 1.9, -2.6], [0, 1.45, 0]],
  full: [[2.6, 1.7, -0.7], [0, 1.25, 0]],
}
const cam = CAMS[q.get('cam') ?? '']
const eye = new THREE.Vector3(), at = new THREE.Vector3()
const closeCam: System = {
  reset() {},
  update() {
    const { player: p, camera } = game
    camera.fov = 35
    camera.updateProjectionMatrix()
    camera.position.copy(eye.fromArray(cam![0]).applyQuaternion(p.quat).add(p.pos))
    camera.up.copy(p.up)
    camera.lookAt(at.fromArray(cam![1]).applyQuaternion(p.quat).add(p.pos))
  },
}
// while he is down, watch him rather than the goat
const chase: System = {
  reset() {},
  update() {
    if (!down && game.player.mode !== 'buried') return
    const chest = game.scene.getObjectByName('rider')!.userData['chest'] as THREE.Vector3
    game.camera.position.copy(chest).add(eye.set(3.5, 2, 3))
    game.camera.up.set(0, 1, 0)
    game.camera.lookAt(chest)
    game.camera.fov = Number(q.get('zoom') ?? 68)
    game.camera.updateProjectionMatrix()
  },
}
// average and worst CPU cost of the rider, in ms, for the perf check
const cost = { frames: 0, sum: 0, max: 0, grip: 0, wrist: 0, bent: 0, hands: 0, wristAt: 0, lean: 0, drop: 0, bad: undefined as string[] | undefined }
const h = new THREE.Vector3(), fore = new THREE.Vector3(), hand = new THREE.Vector3()
/** Worst hand-to-horn gap (m) and wrist bend (degrees) seen so far. */
function measure() {
  const root = game.scene.getObjectByName('rider')!
  if (down) return
  const gap = root.userData['gripError'] as number[]
  const bones = (root.children[0] as THREE.SkinnedMesh).skeleton.bones
  const at = (name: string, out: THREE.Vector3) => out.setFromMatrixPosition(bones.find((b) => b.name === name)!.matrixWorld)
  // latest back angle and elbow drop below the shoulder, degrees, in the goat's frame
  h.copy(at('neck', hand)).sub(at('pelvis', fore))
  cost.lean = THREE.MathUtils.radToDeg(Math.atan2(h.dot(game.player.fwd), h.dot(game.player.up)))
  h.copy(at('upperR', hand)).sub(at('foreR', fore))
  cost.drop = THREE.MathUtils.radToDeg(Math.asin(h.dot(game.player.up) / h.length()))
  for (const [tag, side] of [['L', -1], ['R', 1]] as const) {
    const g = gap[side < 0 ? 0 : 1]!
    if (Number.isNaN(g)) continue
    cost.grip = Math.max(cost.grip, g)
    const f = bones.find((b) => b.name === 'fore' + tag)!, w = bones.find((b) => b.name === 'hand' + tag)!
    fore.setFromMatrixPosition(f.matrixWorld)
    hand.setFromMatrixPosition(w.matrixWorld)
    h.set(side * 0.643, -0.766, 0).transformDirection(w.matrixWorld)
    const bend = THREE.MathUtils.radToDeg(h.angleTo(hand.sub(fore)))
    cost.hands++
    if (bend > 70) cost.bent++
    if (bend > 70 && cost.bent % 4 === 1) (cost.bad ??= []).push(`${clock.toFixed(2)} ${tag} ${game.player.mode} steer ${game.player.steer.toFixed(1)} ${bend.toFixed(0)} gap ${g.toFixed(3)}`)
    if (bend > cost.wrist) { cost.wrist = bend; cost.wristAt = clock }
  }
}
Object.assign(window, { __cost: cost })
const timed: System = {
  reset: () => rider.reset(),
  update(dt) {
    const t = performance.now()
    rider.update(dt)
    const ms = performance.now() - t
    measure()
    cost.frames++
    cost.sum += ms
    if (cost.frames > 30) cost.max = Math.max(cost.max, ms)
  },
}
const goat = q.has('real') ? createGoat(game) : standInGoat(game)
run(game, [fakeRide(game, q.has('speed') ? Number(q.get('speed')) : undefined), goat, script, timed, cam ? closeCam : orbitCam(game), chase])
