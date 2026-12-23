/** The whole game with the avalanche pinned: /dev/fxgame.html?auto=1&bot=1&zone=cave&gap=30&surge=1 (same switches as `/`). */
import * as THREE from 'three'
import { createFx } from '../src/fx/index.ts'
import { createAudio } from '../src/audio/index.ts'
import { createGame, type System } from '../src/contract.ts'
import { createGoat } from '../src/goat/index.ts'
import { createProps } from '../src/props/index.ts'
import { createRider } from '../src/rider/index.ts'
import { createSim } from '../src/sim/index.ts'
import { createSky } from '../src/sky/index.ts'
import { createTerrain } from '../src/terrain/index.ts'
import { BLEND, Track, type ZoneKind } from '../src/track.ts'
import { createUi } from '../src/ui/index.ts'

const q = new URLSearchParams(location.search)
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
document.body.prepend(renderer.domElement)
const track = new Track(Number(q.get('seed') ?? 1))
const game = createGame(renderer, track, 'high')
const zone = q.get('zone') as ZoneKind | null
if (zone) game.startS = track.zones(0, 6000).find((z) => z.kind === zone)!.s0 + (zone === 'slope' ? 12 : BLEND + 4)
if (q.has('at')) game.startS = Number(q.get('at'))
const sky = createSky(game), terrain = createTerrain(game), props = createProps(game), sim = createSim(game)
const goat = createGoat(game), rider = createRider(game), fx = createFx(game), ui = createUi(game), audio = createAudio(game)
const pinned: System = {
  reset: () => fx.reset(),
  update(dt) {
    if (q.has('gap') && game.phase === 'run') fx.chase.front = game.player.s - Number(q.get('gap'))
    if (q.has('surge')) fx.chase.surge = true
    const t = performance.now()
    fx.update(dt)
    ;(window as unknown as { __fxms: number[] }).__fxms.push(performance.now() - t)
  },
}
const systems: System[] = [sim, goat, rider, pinned, terrain, props, ui, sky, audio]
game.events.on('start', () => { game.phase = 'run' })
game.events.on('caught', () => {
  if (game.phase !== 'run') return
  game.phase = 'over'
  game.events.emit('over', { cause: 'avalanche' })
})
game.camera.aspect = innerWidth / innerHeight
game.camera.updateProjectionMatrix()
sky.resize(innerWidth, innerHeight)
systems.forEach((s) => s.reset())
Object.assign(window, {
  __game: game, __fxms: [], __step(realDt: number) {
    const dt = Math.min(realDt, 1 / 20) * game.timeScale
    for (const s of systems) s.update(dt)
    sky.render(dt)
    for (const s of systems) s.afterRender?.()
  },
})
document.body.dataset['ready'] = '1'
if (q.has('auto')) game.events.emit('start', {})
