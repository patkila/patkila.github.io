import * as THREE from 'three'
import { prim, roundCone, sdfMesh } from '../src/util/sdfMesh.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

// Smallest sandbox: a two-prim blob rides the bare track. Copy this file to start your own.
const game = devGame()
const blob = new THREE.Mesh(
  sdfMesh([
    prim(0, roundCone([0, 0.8, -0.4], [0, 0.8, 0.4], 0.28, 0.24), { attr: { color: [0.8, 0.5, 0.3] } }),
    prim(1, roundCone([0, 0.9, -0.5], [0, 1.4, -0.7], 0.13, 0.1), { k: 0.12, attr: { color: [1, 1, 1] } }),
  ]),
  new THREE.MeshStandardMaterial({ vertexColors: true }),
)
blob.castShadow = true
game.scene.add(blob)
const follow = { reset() {}, update() { blob.position.copy(game.player.pos); blob.quaternion.copy(game.player.quat) } }
run(game, [fakeRide(game), follow, orbitCam(game)])
