import * as THREE from 'three'
import { prim, roundCone, sdfMesh } from '../src/util/sdfMesh.ts'
import { createTerrain } from '../src/terrain/index.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

// ?cam=high&h=90&back=60 : static high camera for holes. ?cam=look&s=800&x=0&y=20 : static camera at track coords.
// ?fog=0 turns the sandbox fog off. window.__stats() reports draw calls and terrain build time.
const q = new URLSearchParams(location.search)
const game = devGame({ ground: false })
if (q.get('fog') !== '0') game.scene.fog = new THREE.FogExp2(0xa9c4e8, Number(q.get('fogd') ?? 0.0022))
const blob = new THREE.Mesh(
  sdfMesh([
    prim(0, roundCone([0, 0.8, -0.4], [0, 0.8, 0.4], 0.28, 0.24), { attr: { color: [0.25, 0.16, 0.09] } }),
    prim(1, roundCone([0, 0.9, -0.5], [0, 1.4, -0.7], 0.13, 0.1), { k: 0.12, attr: { color: [0.3, 0.2, 0.1] } }),
  ]),
  new THREE.MeshStandardMaterial({ vertexColors: true }),
)
blob.castShadow = true
game.scene.add(blob)
const follow = { reset() {}, update() { blob.position.copy(game.player.pos); blob.quaternion.copy(game.player.quat) } }

const tr = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
const num = (k: string, d: number) => Number(q.get(k) ?? d)
const target = new THREE.Vector3()
const staticCam = {
  reset() {},
  update() {
    const { camera, track, player } = game
    const s = num('s', player.s)
    track.frame(s, tr)
    camera.up.set(0, 1, 0)
    if (q.get('cam') === 'high') {
      camera.position.copy(tr.pos).addScaledVector(tr.fwd, -num('back', 60)).addScaledVector(tr.right, num('x', 0))
      camera.position.y += num('h', 90)
      track.frame(s + num('look', 90), tr)
      target.copy(tr.pos)
    } else {
      camera.position.copy(tr.pos).addScaledVector(tr.right, num('x', 0)).addScaledVector(tr.up, num('y', 6))
      track.frame(s + num('look', 30), tr)
      target.copy(tr.pos).addScaledVector(tr.right, num('lx', 0)).addScaledVector(tr.up, num('ly', 4))
    }
    camera.lookAt(target)
  },
}

const terrain = createTerrain(game)
let worst = 0, total = 0, frames = 0
let resetMs = 0
const timed = {
  reset() {
    const t = performance.now()
    terrain.reset()
    resetMs = performance.now() - t
  },
  update(dt: number) {
    game.env.cave.value = game.track.cave(game.player.s) // the sky module's job in the real game
    const t = performance.now()
    terrain.update(dt)
    const ms = performance.now() - t
    worst = Math.max(worst, ms)
    total += ms
    frames++
  },
}
Object.assign(window, {
  // restart at another place, to check that nothing is left behind
  __reset: (at: number) => { game.startS = at; timed.reset(); game.renderer.render(game.scene, game.camera); return game.renderer.info.memory.geometries },
  __stats: () => ({ calls: game.renderer.info.render.calls, tris: game.renderer.info.render.triangles, resetMs: Math.round(resetMs), avgMs: +(total / Math.max(frames, 1)).toFixed(2), worstMs: +worst.toFixed(2), s: Math.round(game.player.s) }),
})
run(game, [fakeRide(game, q.has('still') ? 0 : num('speed', 22)), follow, timed, q.has('cam') ? staticCam : orbitCam(game)])
