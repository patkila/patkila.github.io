import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { bind, FEATHER, HAT, HEAD, type Pose } from './skeleton.ts'

/**
 * The hat in a crash: it leaves his head and whips about on the end of its chin cord.
 * `launch` on the crash, `update` after the ragdoll each frame while down; it moves the hat and feather joints.
 */
const CORD = 0.45

export function createHat(game: Game) {
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 1, 5),
    new THREE.MeshStandardMaterial({ color: 0x3a2213, roughness: 0.7 }),
  )
  cord.frustumCulled = false
  cord.visible = false
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), chin = new THREE.Vector3(), a = new THREE.Vector3()
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion(), axis = new THREE.Vector3(1, 0.3, 0.4).normalize()
  /** The chin, from the head joint. */
  const toChin = new THREE.Vector3(0, -0.02, -0.084)
  const toFeather = new THREE.Vector3().subVectors(bind[FEATHER]!, bind[HAT]!)
  const contact = createContact()
  let s = 0

  function launch(joints: THREE.Vector3[], pose: Pose, velocity: THREE.Vector3): void {
    pos.copy(joints[HAT]!)
    q.copy(pose.q[HAT]!)
    vel.copy(velocity).multiplyScalar(0.85).add(a.set(Math.random() - 0.5, 3, Math.random() - 0.5))
    s = game.player.s
    cord.visible = true
  }

  function update(dt: number, joints: THREE.Vector3[], pose: Pose, root: THREE.Vector3): void {
    if (!cord.visible) return
    chin.copy(toChin).applyQuaternion(pose.q[HEAD]!).add(joints[HEAD]!)
    vel.y -= 7 * dt
    vel.multiplyScalar(Math.exp(-1.4 * dt))
    pos.addScaledVector(vel, dt)
    a.subVectors(pos, chin)
    const d = a.length()
    if (d > CORD) {
      // taut: the cord takes away the speed that pulls outwards and hands it the head's pace
      pos.copy(chin).addScaledVector(a.divideScalar(d), CORD)
      const out = vel.dot(a)
      vel.addScaledVector(a, -out * Math.min(1, dt * 30)).addScaledVector(a, -Math.min((d - CORD) / Math.max(dt, 1e-3), 12) * 0.5)
    }
    game.track.project(pos, s, contact)
    s = contact.s
    if (contact.height < 0.07) {
      pos.addScaledVector(contact.normal, 0.07 - contact.height)
      vel.multiplyScalar(Math.exp(-6 * dt))
    } else q.premultiply(turn.setFromAxisAngle(axis, Math.min(vel.length(), 14) * dt))
    joints[HAT]!.copy(pos)
    joints[FEATHER]!.copy(toFeather).applyQuaternion(q).add(pos)
    pose.q[HAT]!.copy(q)
    pose.q[FEATHER]!.copy(q)

    cord.position.addVectors(chin, pos).multiplyScalar(0.5).sub(root)
    a.subVectors(pos, chin)
    cord.scale.y = Math.max(a.length(), 1e-3)
    cord.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, a.normalize())
  }

  return { mesh: cord, launch, update, stow: () => { cord.visible = false } }
}
