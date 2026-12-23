import * as THREE from 'three'
import { createAudio } from './audio/index.ts'
import { createGame, type Quality, type System } from './contract.ts'
import { createFx } from './fx/index.ts'
import { createGoat } from './goat/index.ts'
import { createProps } from './props/index.ts'
import { createRider } from './rider/index.ts'
import { createSim } from './sim/index.ts'
import { createSky } from './sky/index.ts'
import { createTerrain } from './terrain/index.ts'
import { BLEND, Track, type ZoneKind } from './track.ts'
import { createUi } from './ui/index.ts'

/**
 * URL switches for testing: ?seed=3 &q=low|medium|high &zone=cave &at=800 (start position)
 * Without ?seed every page load is a new mountain, and every restart begins somewhere else on it.
 * &auto=1 (skip the title) &bot=1 (autopilot) &manual=1 (no clock; call window.__step(dt))
 */
const q = new URLSearchParams(location.search)
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
document.body.prepend(renderer.domElement)

const track = new Track(Number(q.get('seed') ?? 1 + Math.floor(Math.random() * 1e6)))
const game = createGame(renderer, track, (q.get('q') as Quality | null) ?? 'high')
const zone = q.get('zone') as ZoneKind | null
if (zone) game.startS = track.zones(0, 6000).find((z) => z.kind === zone)!.s0 + (zone === 'slope' ? 12 : BLEND + 4)
if (q.has('at')) game.startS = Number(q.get('at'))

const fixedStart = zone !== null || q.has('at')
let runs = 0

const sky = createSky(game)
const terrain = createTerrain(game)
const props = createProps(game)
const sim = createSim(game)
const goat = createGoat(game)
const rider = createRider(game)
const fx = createFx(game)
const ui = createUi(game)
const audio = createAudio(game)
// Order matters: sim moves the player, goat poses on it, rider grips the goat, ui aims the camera last.
const systems: System[] = [sim, goat, rider, fx, terrain, props, ui, sky, audio]
const reset = () => systems.forEach((s) => s.reset())

game.events.on('start', () => {
  if (game.phase !== 'title') {
    if (!fixedStart) game.startS = track.start(++runs)
    reset()
  }
  game.phase = 'run'
})
game.events.on('caught', () => {
  if (game.phase !== 'run') return
  game.phase = 'over'
  game.events.emit('over', { cause: 'avalanche' })
})

function resize() {
  game.camera.aspect = innerWidth / innerHeight
  game.camera.updateProjectionMatrix()
  sky.resize(innerWidth, innerHeight)
}
addEventListener('resize', resize)
resize()
reset()

/** Draws the whole scene once, idle pools included, so shaders and buffers reach the GPU at load and not mid-run. */
function warmUp() {
  const undo: Array<() => void> = []
  game.scene.traverse((o) => {
    if (o instanceof THREE.Light) return
    const { visible, frustumCulled } = o
    o.visible = true
    o.frustumCulled = false
    undo.push(() => Object.assign(o, { visible, frustumCulled }))
    if (o instanceof THREE.InstancedMesh && o.count === 0) {
      o.count = 1
      undo.push(() => (o.count = 0))
    }
    const g = (o as THREE.Mesh).geometry
    if (g instanceof THREE.InstancedBufferGeometry && g.instanceCount === 0) {
      g.instanceCount = 1
      undo.push(() => (g.instanceCount = 0))
    }
  })
  sky.render(0)
  for (const f of undo) f()
}
warmUp()

function step(realDt: number) {
  const dt = Math.min(realDt, 1 / 20) * game.timeScale
  for (const s of systems) s.update(dt)
  sky.render(dt)
  for (const s of systems) s.afterRender?.()
}
Object.assign(window, { __game: game, __step: step })
document.body.dataset['ready'] = '1'
if (q.has('auto')) game.events.emit('start', {})

if (!q.has('manual')) {
  let last = performance.now()
  renderer.setAnimationLoop((now) => {
    step((now - last) / 1000)
    last = now
  })
}
