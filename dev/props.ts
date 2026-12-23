import * as THREE from 'three'
import type { Obstacle, ObstacleKind, System } from '../src/contract.ts'
import { createProps } from '../src/props/index.ts'
import { propMaterial, treeMaterial } from '../src/props/materials.ts'
import * as models from '../src/props/models.ts'
import { pineGeometry } from '../src/props/pine.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

/**
 * Props sandbox. Default: ride the track. ?lineup=1&row=0|1|2 (&turn=0.6, &closeup=<i>) shows the models.
 * ?smash=1 throws each smashable kind in front of the goat and breaks it.
 */
const q = new URLSearchParams(location.search)
const lineup = q.has('lineup')
const game = devGame({ ground: !lineup })

if (lineup) {
  const solid = propMaterial(game.env), tree = treeMaterial(game.env)
  type Entry = [THREE.BufferGeometry, THREE.Material, number] // model, material, half width
  const rows: Entry[][] = [
    [[pineGeometry(0, false), tree, 2], [pineGeometry(1, false), tree, 1.8], [pineGeometry(2, false), tree, 2.1], [pineGeometry(0, true), tree, 2], [models.rock(0), solid, 1.3], [models.rock(1), solid, 1.2]],
    [[models.chalet(0), solid, 3.2], [models.chalet(1), solid, 3.2], [models.arch(1), solid, 2], [models.arch(-1), solid, 3.6], [models.slalomGate(), solid, 0.6], [models.sign(), solid, 0.8]],
    [[models.cow(false), solid, 1.1], [models.skier(false), solid, 1], [models.snowman(), solid, 0.9], [models.hay(), solid, 0.9], [models.railFence(), solid, 1.4], [models.log(), solid, 1.5], [models.icicle(), solid, 1]],
    [[models.cow(true), solid, 1.5], [models.skier(true), solid, 1.5]],
  ]
  const row = rows[Number(q.get('row') ?? 2)]!
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe9f0fa }))
  floor.receiveShadow = true
  game.scene.add(floor)
  const xs: number[] = []
  let x = 0
  for (const [g, material, half] of row) {
    g.setAttribute('aExtra', new THREE.InstancedBufferAttribute(new Float32Array([0.85, 0.08, 0.05, -10]), 4))
    const mesh = new THREE.InstancedMesh(g, material, 1)
    mesh.setMatrixAt(0, new THREE.Matrix4())
    mesh.castShadow = mesh.receiveShadow = true
    x += half
    mesh.position.x = x
    xs.push(x)
    x += half
    // show the fronts, lit from the same side as in game
    mesh.rotation.y = Number(q.get('turn') ?? 0.5)
    game.scene.add(mesh)
  }
  const sun = game.scene.children.find((o) => o instanceof THREE.DirectionalLight) as THREE.DirectionalLight
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 })
  sun.shadow.camera.updateProjectionMatrix()
  const one = q.has('closeup') ? Number(q.get('closeup')) : null
  const cam: System = {
    reset() {},
    update(dt) {
      game.env.time.value += dt
      const half = one === null ? x / 2 : row[one]![2]
      const cx = one === null ? x / 2 : xs[one]!
      game.camera.fov = 35
      game.camera.updateProjectionMatrix()
      const dist = Number(q.get('dist') ?? Math.max(half * (one === null ? 2 : 5), 4))
      const cy = Math.min(2.6, one === null ? half * 0.3 + 0.5 : half * 0.9)
      game.player.pos.set(cx, 0, 0)
      game.camera.position.set(cx, cy + dist * 0.22, -dist)
      game.camera.lookAt(cx, cy, 0)
    },
  }
  run(game, [cam])
} else {
  const props = createProps(game)
  const systems: System[] = [fakeRide(game, q.has('still') ? 0 : Number(q.get('speed') ?? 22)), props, orbitCam(game)]
  const blob = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.7, 8, 16).rotateX(Math.PI / 2).translate(0, 0.8, 0), new THREE.MeshStandardMaterial({ color: 0x8a5a3a }))
  blob.castShadow = true
  game.scene.add(blob)
  systems.push({ reset() {}, update() { blob.position.copy(game.player.pos); blob.quaternion.copy(game.player.quat) } })

  if (q.has('smash')) {
    const kinds: ObstacleKind[] = ['cow', 'snowman', 'hay', 'fence', 'skier', 'icicle', 'sign', 'gate']
    const only = q.get('smash') as ObstacleKind
    let t = 0, n = 0
    systems.push({
      reset() { t = 0; n = 0 },
      update(dt) {
        t += dt
        if (t < 0.5) return
        t -= Number(q.get('every') ?? 1)
        const kind = kinds.includes(only) ? only : kinds[n % kinds.length]!
        const s = game.player.s + 7, u = game.player.u
        const o: Obstacle = {
          id: -1 - n++, kind, s, u, pos: game.track.surface(s, u, new THREE.Vector3()), up: game.track.normalAt(s, u, new THREE.Vector3()),
          radius: 0.8, height: 1.5, solid: false, points: 1, gone: false,
        }
        game.obstacles.smash(o, game.player.vel.clone())
      },
    })
  }
  const stats = q.has('stats')
  if (stats) {
    let cpu = 0, peak = 0, frames = 0
    const update = props.update.bind(props)
    props.update = (dt) => {
      const a = performance.now()
      update(dt)
      const d = performance.now() - a
      cpu += d; frames++
      peak = Math.max(peak, d)
      Object.assign(window, { __props: { avg: +(cpu / frames).toFixed(3), peak: +peak.toFixed(2), calls: game.renderer.info.render.calls, tris: game.renderer.info.render.triangles } })
    }
  }
  Object.assign(window, { __sys: props })
  run(game, systems)
}
