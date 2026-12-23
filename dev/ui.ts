import * as THREE from 'three'
import type { Game, Obstacle, System } from '../src/contract.ts'
import { prim, roundCone, sdfMesh } from '../src/util/sdfMesh.ts'
import { createInput } from '../src/sim/input.ts'
import { createUi } from '../src/ui/index.ts'
import { devGame, fakeRide } from './harness.ts'

/**
 * UI and camera sandbox. ?mode=title|run|over, &speed=36, &air=2 &crash=2 (seconds into the run),
 * &hot=1 (avalanche close), &tricks=1, &pause=3, &die=3, &goat=0 (force the blob), plus the harness switches.
 * Stand-ins for other modules: &mirror=1, &live=1, &loop=1 (use with zone=cave), &bonk=1, &surge=1.
 */
const q = new URLSearchParams(location.search)
const num = (k: string, d = 0) => Number(q.get(k) ?? d)
const game = devGame()

async function optional(path: Record<string, () => Promise<unknown>>, name: string): Promise<System | null> {
  const load = Object.values(path)[0]
  if (!load || q.get('goat') === '0') return null
  try {
    const mod = (await load()) as Record<string, (g: Game) => System>
    return mod[name]!(game)
  } catch (e) {
    console.log(`${name} unavailable: ${String(e)}`)
    return null
  }
}

function blob(): System {
  const m = new THREE.Mesh(
    sdfMesh([
      prim(0, roundCone([0, 0.75, -0.45], [0, 0.8, 0.45], 0.3, 0.27), { attr: { color: [0.75, 0.68, 0.55] } }),
      prim(1, roundCone([0, 0.9, -0.55], [0, 1.45, -0.75], 0.16, 0.13), { k: 0.12, attr: { color: [0.85, 0.8, 0.7] } }),
      prim(2, roundCone([0, 1.25, 0.15], [0, 2.05, -0.05], 0.2, 0.15), { k: 0.05, attr: { color: [0.6, 0.12, 0.1] } }),
      prim(3, roundCone([0, 2.3, -0.08], [0, 2.32, -0.08], 0.17, 0.17), { k: 0.02, attr: { color: [0.9, 0.65, 0.5] } }),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true }),
  )
  m.castShadow = true
  game.scene.add(m)
  return { reset() {}, update() { m.position.copy(game.player.pos); m.quaternion.copy(game.player.quat) } }
}

const goat = await optional(import.meta.glob('../src/goat/index.ts'), 'createGoat')
const rider = goat && (await optional(import.meta.glob('../src/rider/index.ts'), 'createRider'))
const body = goat ? [goat, ...(rider ? [rider] : [])] : [blob()]

// scattered posts so speed and distance read
const post = new THREE.ConeGeometry(0.8, 3, 7).translate(0, 1.5, 0)
const posts = new THREE.InstancedMesh(post, new THREE.MeshStandardMaterial({ color: 0x24513d }), 120)
const mat = new THREE.Matrix4(), at = new THREE.Vector3()
for (let i = 0; i < 120; i++) {
  const s = game.startS + i * 4, side = i % 2 ? 1 : -1
  game.track.surface(s, side * Math.min(13, game.track.uMax(s) * 0.8), at)
  posts.setMatrixAt(i, mat.makeTranslation(at))
}
game.scene.add(posts)

const chest = new THREE.Mesh(new THREE.SphereGeometry(0.35), new THREE.MeshStandardMaterial({ color: 0xb3261e }))
chest.name = 'riderChest'
chest.visible = false
game.scene.add(chest)

// the sim's real keyboard reader, constructed before the UI as main does
const input = createInput(game)
// the camera owns mirror.show in the real game
if (q.has('mirror')) Object.defineProperty(game.mirror, 'show', { get: () => 1, set() {} })
const ride = fakeRide(game, num('speed', 22))
const ui = createUi(game)
const p = game.player
let t = 0, crashed = false, landed = false
const crashVel = new THREE.Vector3()

const sim: System = {
  reset() { ride.reset(); game.score.distance = game.score.style = 0; t = 0; crashed = landed = false; chest.visible = false; p.airTime = 0 },
  update(dt) {
    input.update(dt)
    if (game.phase !== 'run') return
    t += dt
    const crashAt = num('crash', -1)
    if (crashAt >= 0 && t >= crashAt && t < crashAt + 2.6) {
      if (!crashed) {
        crashed = true
        p.mode = 'crash'
        crashVel.copy(p.vel)
        chest.visible = true
        chest.position.copy(p.pos).addScaledVector(p.up, 1.8)
        game.events.emit('crash', { vel: crashVel, cause: 'obstacle' })
      }
      const k = t - crashAt
      p.vel.multiplyScalar(Math.exp(-2.5 * dt))
      p.pos.addScaledVector(p.vel, dt)
      chest.position.addScaledVector(crashVel, dt * Math.exp(-1.2 * k) * 0.8)
      chest.position.y += (5 - 9 * k) * dt * (k < 1.1 ? 1 : 0)
      p.speed = p.vel.length()
      return
    }
    if (crashed && p.mode === 'crash') { p.mode = 'ride'; chest.visible = false; game.events.emit('remount', {}) }
    ride.update(dt)
    if (q.has('wall')) {
      // ride a chosen u (metres across the section) to check roll on walls and ceilings
      const u = num('wall') * Math.min(1, t / 2.5)
      game.track.surface(p.s, u, p.pos)
      game.track.normalAt(p.s, u, p.normal, 0.8)
      p.u = u
      p.up.copy(p.normal)
      p.fwd.addScaledVector(p.up, -p.fwd.dot(p.up)).normalize()
      p.right.crossVectors(p.fwd, p.up)
      p.quat.setFromRotationMatrix(new THREE.Matrix4().makeBasis(p.right, p.up, p.fwd.clone().negate()))
      p.vel.copy(p.fwd).multiplyScalar(p.speed)
    }
    const airAt = num('air', -1), k = t - airAt
    if (airAt >= 0 && k > 0 && k < 2.8) {
      const h = Math.max(0, 4 * 7.5 * (k / 2.8) * (1 - k / 2.8))
      p.pos.addScaledVector(p.normal, h)
      p.height = h
      p.mode = 'air'
      p.airTime = k
      p.vel.y += 7.5 * 4 * (1 - (2 * k) / 2.8) / 2.8
      // trick flip: the camera must not follow it
      p.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), k * 4.5))
      p.up.set(0, 1, 0).applyQuaternion(p.quat)
    } else if (airAt >= 0 && k >= 2.8 && !landed) { landed = true; p.mode = 'ride'; p.airTime = 0; game.events.emit('land', { impact: 14, airTime: 2.8 }) }
    const sc = game.score
    sc.distance += p.speed * dt
    sc.style += dt * 90
    if (q.has('tricks')) {
      sc.combo = 3.5
      sc.comboTime = 1 - (t % 3) / 3
      if (t % 1 < dt && t < 4) game.events.emit('trick', { name: ['Double Backflip', 'Near Miss', 'Wall Run', 'Snowman Smash'][Math.floor(t) % 4]!, points: 250 * (1 + Math.floor(t)) })
      p.jumpCharge = Math.min(1, (t % 2) / 1.2)
    }
    if (q.has('live')) {
      sc.live = t > 2 && t < 6 ? 'Wall Ride' : ''
      sc.livePoints = Math.floor((t - 2) * 120)
    }
    if (q.has('loop')) sc.loop = Math.min(1, t / 5)
    if (q.has('crash')) p.recover = p.mode === 'crash' ? Math.min(1, (t - crashAt) / 2.6) : 0
    if (q.has('surge') && t >= 2 && t - dt < 2) game.events.emit('surge', { on: true })
    if (q.has('bonk') && t >= 2 && t - dt < 2) game.events.emit('smash', { obstacle: { kind: 'cow' } as Obstacle, vel: p.vel, rammed: true })
    const hot = q.has('hot')
    game.avalanche.gap = hot ? Math.max(12, 70 - t * 20) : 130
    game.avalanche.threat = hot ? Math.min(0.95, t * 0.35) : 0.05
    if (num('die', -1) >= 0 && t >= num('die')) game.events.emit('caught', {})
  },
}

game.events.on('start', () => {
  if (game.phase === 'over') { sim.reset(); ui.reset() }
  game.phase = 'run'
})
game.events.on('caught', () => {
  if (game.phase !== 'run') return
  game.phase = 'over'
  game.events.emit('over', { cause: 'avalanche' })
})

sim.reset()
for (const s of body) s.reset()
ui.reset()
if ((q.get('mode') ?? 'run') !== 'title') game.events.emit('start', {})

let paused = false
const step = (real: number) => {
  const dt = Math.min(real, 0.05) * game.timeScale
  sim.update(dt)
  for (const s of body) s.update(dt)
  if (!paused && num('pause', -1) >= 0 && t >= num('pause')) { paused = true; dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })) }
  ui.update(dt)
  game.renderer.render(game.scene, game.camera)
  ui.afterRender?.()
}

/** Where a goat-relative point lands on screen, -1..1. */
const ndc = (h: number) => at.copy(p.pos).addScaledVector(p.up, h).project(game.camera).toArray().slice(0, 2).map((n) => +n.toFixed(2))
/** Median and worst CPU cost of ui.update in ms, measured in batches because timers are coarse. */
const cost = () => {
  const times = Array.from({ length: 50 }, () => {
    const t0 = performance.now()
    for (let i = 0; i < 20; i++) { sim.update(1 / 60); const a = performance.now(); ui.update(1 / 60); total += performance.now() - a }
    const all = performance.now() - t0
    return all / 20
  }).sort((a, b) => a - b)
  return { uiMean: +(total / 1000).toFixed(3), simPlusUiMedian: +times[25]!.toFixed(3), worstBatch: +times[49]!.toFixed(3) }
}
let total = 0
Object.assign(window, { __game: game, __step: step, __ndc: ndc, __cost: cost })
document.body.dataset['ready'] = '1'
if (!q.has('manual')) {
  let last = performance.now()
  game.renderer.setAnimationLoop((now) => { step((now - last) / 1000); last = now })
}
