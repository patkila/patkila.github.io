import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { createContact, type Track } from '../track.ts'
import { rng } from '../util/math.ts'
import { chunkGeometry, paint, pineGeometry } from './debris.ts'
import { Kind, type Particles } from './particles.ts'

/**
 * What the slide leaves behind: blocks and slabs, broken pines and a lost ski around the spot,
 * with powder glittering as it settles. The spot itself stays bare for hat, boot, horns and head.
 * `place(centre, sHint)` once under the whiteout, then `update(dt)`.
 */
export function createBurial(env: Env, track: Track, pool: Particles) {
  const group = new THREE.Group()
  const snow = new THREE.MeshStandardMaterial({ color: 0xdde8f8, roughness: 0.75 })
  const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  const red = new THREE.MeshStandardMaterial({ color: 0xc8261c, roughness: 0.35 })
  const blocks = new THREE.InstancedMesh(chunkGeometry(track.seed + 41), snow, 90)
  const trees = new THREE.InstancedMesh(pineGeometry(false), bark, 4)
  const stumps = new THREE.InstancedMesh(paint(new THREE.CylinderGeometry(0.09, 0.15, 1, 7), 0.2, 0.13, 0.08), bark, 7)
  // a ski: long board with a turned-up tip, built lying along +Y
  const ski = new THREE.Group()
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.5, 0.025), red)
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.025), red)
  tip.position.set(0, 0.85, 0.07)
  tip.rotation.x = 0.55
  const binding = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.22, 0.09), new THREE.MeshStandardMaterial({ color: 0x16181c }))
  binding.position.set(0, -0.05, 0.05)
  ski.add(board, tip, binding)
  group.name = 'burial'
  group.add(blocks, trees, stumps, ski)
  group.traverse((o) => {
    o.castShadow = o.receiveShadow = true
    o.frustumCulled = false
  })
  group.visible = false

  const contact = createContact()
  const at = new THREE.Vector3(), up = new THREE.Vector3(), pos = new THREE.Vector3(), vel = new THREE.Vector3()
  const scale = new THREE.Vector3(), q = new THREE.Quaternion(), turn = new THREE.Quaternion(), e = new THREE.Euler()
  const mat = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0)
  const centre = new THREE.Vector3(), normal = new THREE.Vector3(0, 1, 0)
  let age = 0, due = 0

  return {
    group,
    reset(): void {
      group.visible = false
      age = due = 0
    },
    place(spot: THREE.Vector3, sHint: number): void {
      track.project(spot, sHint, contact)
      const s = contact.s, u = contact.u
      centre.copy(contact.point)
      normal.copy(contact.normal)
      group.position.copy(centre)
      group.visible = true
      const r = rng(track.seed + Math.floor(s))
      /** Surface point `d` metres from the spot, and the frame standing on it. */
      const spotAt = (d: number, angle: number, lift: number) => {
        const s1 = s + Math.cos(angle) * d, max = track.uMax(s1) - 0.3
        const u1 = Math.min(Math.max(u + Math.sin(angle) * d, -max), max)
        track.surface(s1, u1, at, -Math.min(track.bump(s1, u1), 0) * (track.bump(s1, u1) < -1.5 ? 1 : 0))
        track.normalAt(s1, u1, up)
        at.addScaledVector(up, lift).sub(group.position)
        q.setFromUnitVectors(Y, up)
      }
      for (let i = 0; i < blocks.count; i++) {
        const big = i < 16
        // big broken slabs stand off, rubble comes close but never onto him
        const d = big ? 3.8 + r() * 9 : 1.6 + r() ** 1.4 * 12
        const size = big ? 0.45 + r() * 0.75 : 0.07 + r() ** 2 * 0.3
        spotAt(d, r() * 6.283, size * 0.12)
        e.set((r() - 0.5) * (big ? 0.9 : 3), r() * 6.283, (r() - 0.5) * (big ? 0.9 : 3))
        q.multiply(turn.setFromEuler(e))
        mat.compose(at, q, scale.set(size, size * (big ? 0.4 + r() * 0.4 : 0.8), size))
        blocks.setMatrixAt(i, mat)
      }
      for (let i = 0; i < trees.count; i++) {
        spotAt(7 + r() * 5, i * 1.7 + r(), 0.6)
        e.set(Math.PI / 2 + (r() - 0.5) * 0.35, 0, r() * 6.283, 'ZXY')
        q.multiply(turn.setFromEuler(e))
        const size = 0.6 + r() * 0.35
        mat.compose(at, q, scale.set(size, size, size))
        trees.setMatrixAt(i, mat)
      }
      for (let i = 0; i < stumps.count; i++) {
        const long = 0.5 + r() * 1.3
        spotAt(2.4 + r() * 6, r() * 6.283, long * 0.18)
        e.set((r() - 0.5) * 2.4, r() * 6.283, (r() - 0.5) * 2.4)
        q.multiply(turn.setFromEuler(e))
        mat.compose(at, q, scale.set(1, long, 1))
        stumps.setMatrixAt(i, mat)
      }
      for (const m of [blocks, trees, stumps]) m.instanceMatrix.needsUpdate = true
      spotAt(2.3, 2.4, 0.45)
      ski.position.copy(at)
      ski.quaternion.copy(q).multiply(turn.setFromEuler(e.set(0.45, 0.8, -0.35)))
    },
    update(dt: number): void {
      if (!group.visible) return
      age += dt
      due += dt * (110 * Math.exp(-age * 0.25) + 25)
      for (; due >= 1; due--) {
        const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * 9
        pos.set(Math.cos(a) * d, 0.3 + Math.random() * 3.5, Math.sin(a) * d).add(centre)
        vel.set(Math.random() - 0.3, -0.2, Math.random() - 0.5)
        if (Math.random() < 0.85) pool.emit(pos, vel, 0.012 + Math.random() * 0.022, 0.5 + Math.random() * 0.8, Kind.glint, centre, normal)
        else if (d > 2.5) pool.emit(pos, vel, 0.14, 1.6, Kind.vapor, centre, normal)
      }
    },
  }
}
