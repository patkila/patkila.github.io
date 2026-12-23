import * as THREE from 'three'
import type { System } from '../src/contract.ts'
import { createFx } from '../src/fx/index.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

/**
 * ?view=front&dist=6&gap=30 looks back uphill at the avalanche with the gap pinned (no gap: live chase).
 * ?brake=1 holds the brake, ?crash=2 / ?smash=2 fire those events at that second.
 */
const q = new URLSearchParams(location.search)
const game = devGame({ ground: false })
game.scene.fog = new THREE.FogExp2(game.env.fogColor.value, game.env.fogDensity.value)
const { track } = game

// longer ground than the harness one: the avalanche lives uphill of the start
{
  const s0 = game.startS - 220, ns = 260, nu = 90, p = new THREE.Vector3(), index: number[] = []
  const pos = new Float32Array((nu + 1) * (ns + 1) * 3)
  for (let i = 0; i <= ns; i++) for (let j = 0; j <= nu; j++) {
    track.surface(s0 + i * 2, (j / nu * 2 - 1) * track.uMax(s0 + i * 2), p).toArray(pos, (i * (nu + 1) + j) * 3)
    if (i < ns && j < nu) {
      const a = i * (nu + 1) + j, b = a + nu + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const inCave = track.cave(game.startS) > 0.5
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: inCave ? 0x3f7f96 : 0xe9f0fa, roughness: 0.8, side: THREE.DoubleSide }))
  m.receiveShadow = true
  game.scene.add(m)
}

// stand-in goat
const goat = new THREE.Group()
const fur = new THREE.MeshStandardMaterial({ color: 0x8a6a4a })
for (const [w, h, d, x, y, z] of [[0.45, 0.45, 0.95, 0, 0.9, 0], [0.26, 0.45, 0.35, 0, 1.3, -0.6], [0.1, 0.7, 0.1, -0.17, 0.35, -0.35], [0.1, 0.7, 0.1, 0.17, 0.35, -0.35], [0.1, 0.7, 0.1, -0.17, 0.35, 0.35], [0.1, 0.7, 0.1, 0.17, 0.35, 0.35]] as const) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fur)
  b.position.set(x, y, z)
  b.castShadow = true
  goat.add(b)
}
game.scene.add(goat)

const fx = createFx(game)
const gap = q.get('gap')
let time = 0, travelled = 0, hoof = 0
const driver: System = {
  reset() { time = travelled = 0 },
  update(dt) {
    const p = game.player
    const before = time
    time += dt
    game.score.distance = p.s - game.startS
    p.brake = q.has('brake') ? 1 : 0
    goat.position.copy(p.pos)
    goat.quaternion.copy(p.quat)
    travelled += p.speed * dt
    if (travelled > 1.1 && p.mode === 'ride') {
      travelled = 0
      hoof = (hoof + 1) % 4
      const pos = p.pos.clone().addScaledVector(p.right, hoof % 2 ? 0.17 : -0.17).addScaledVector(p.fwd, hoof < 2 ? 0.4 : -0.4)
      game.events.emit('step', { pos, hoof, hard: 0.6 })
    }
    const fire = (key: string) => q.has(key) && before < Number(q.get(key)) && time >= Number(q.get(key))
    if (fire('crash')) game.events.emit('crash', { vel: p.vel.clone(), cause: 'obstacle' })
    if (fire('smash')) {
      const at = p.pos.clone().addScaledVector(p.fwd, 2)
      game.events.emit('smash', { rammed: false, vel: p.vel.clone(), obstacle: { id: 1, kind: 'snowman', s: p.s, u: p.u, pos: at, up: p.up.clone(), radius: 0.5, height: 1.6, solid: false, points: 1, gone: true } })
    }
    if (gap !== null) fx.chase.front = p.s - Number(gap)
  },
}
run(game, [fakeRide(game), driver, fx, orbitCam(game)])
