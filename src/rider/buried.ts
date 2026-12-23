import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { bindOf, curl, handQuat } from './hands.ts'
import { ARMS, basisQuat, bind, BONES, FEATHER, HAT, LEGS, LEN, type Pose } from './skeleton.ts'

/**
 * What is left above the snow after the avalanche: one boot that twitches, the hat a metre off, and
 * later a thumbs-up. `place(t)` returns every bone's world matrix, all else shrunk away under the surface.
 */
export function createBuried(game: Game) {
  const matrices = Array.from({ length: BONES }, () => new THREE.Matrix4())
  const contact = createContact()
  const v = () => new THREE.Vector3()
  const boot = v(), hat = v(), glove = v(), up = v(), side = v(), dir = v(), ref = v(), p = v(), hand = v()
  const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), scale = v()
  const pose: Pose = { pos: v(), q: Array.from({ length: BONES }, () => new THREE.Quaternion()) }
  const Y = new THREE.Vector3(0, 1, 0)
  const away = v(), across = v()
  let last = Infinity

  const put = (bone: number, at: THREE.Vector3, rot: THREE.Quaternion, size: number) =>
    matrices[bone]!.compose(at, rot, scale.setScalar(size))

  /** Point on the snow, offset from the goat away from the camera and to the camera's right. */
  function spot(far: number, right: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(game.player.pos).addScaledVector(away, far).addScaledVector(across, right)
    game.track.project(out, game.player.s, contact)
    return game.track.surface(contact.s, contact.u, out)
  }

  /** t: seconds buried. Returns the matrices and the spot to report as the rider's position. */
  function place(t: number): { matrices: THREE.Matrix4[]; at: THREE.Vector3 } {
    // the viewing direction settles under the whiteout, then holds so nothing slides while the camera orbits
    if (t < 2.4 || t < last) {
      away.copy(game.player.pos).sub(game.camera.position).setY(0).normalize()
      across.crossVectors(away, Y)
    }
    last = t
    // the results card covers the lower left, so everything sits behind or right of the goat's head
    spot(1.15, 0.15, boot)
    spot(0.6, 1.2, hat)
    spot(-0.55, 0.85, glove)
    game.track.project(boot, game.player.s, contact)
    up.copy(contact.normal)

    // everything else: a dot well under the boot
    p.copy(boot).addScaledVector(up, -0.6)
    for (let i = 0; i < BONES; i++) put(i, p, q.identity(), 0.001)

    // the boot: shin upside down out of the snow, kicking now and then
    const kick = t % 2.3 < 0.45 ? Math.sin((t % 2.3) * 28) * 0.22 * (1 - (t % 2.3) / 0.45) : 0
    const leg = LEGS[1]
    dir.subVectors(bind[leg.foot]!, bind[leg.shin]!).normalize()
    tilt.setFromUnitVectors(dir, ref.copy(up).applyAxisAngle(side.set(1, 0, 0), 0.2 + kick))
    p.copy(boot).addScaledVector(ref, -0.1)
    put(leg.shin, p, tilt, 1.35)
    p.addScaledVector(ref, LEN.shin * 1.35)
    put(leg.foot, p, tilt, 1.35)

    // the hat, upright and a little askew
    tilt.setFromUnitVectors(Y, up).multiply(q.setFromAxisAngle(side.set(0, 0, 1), 0.22))
    p.copy(hat).addScaledVector(up, 0.02)
    put(HAT, p, tilt, 1.15)
    put(FEATHER, p.add(dir.subVectors(bind[FEATHER]!, bind[HAT]!).multiplyScalar(1.15).applyQuaternion(tilt)), tilt, 1.15)

    // thumbs-up: the fist breaks the surface at five seconds
    const rise = THREE.MathUtils.smoothstep(t, 5, 5.45)
    if (rise > 0) {
      const arm = ARMS[1]
      // knuckles level and facing the viewer's side, thumb to the sky
      side.copy(game.camera.position).sub(glove)
      side.addScaledVector(up, -side.dot(up)).normalize()
      ref.crossVectors(up, side).normalize()
      handQuat(arm, ref, up, pose.q[arm.hand]!)
      curl(arm, 1, pose)
      const b = bindOf(arm)
      dir.copy(b.thumbDir).applyQuaternion(pose.q[arm.hand]!)
      q.setFromUnitVectors(dir, up)
      for (const bone of arm.thumb) pose.q[bone]!.copy(q).multiply(pose.q[arm.hand]!)

      const size = 1.7
      hand.copy(glove).addScaledVector(up, -0.3 + rise * 0.5 + Math.sin(t * 5) * 0.008)
      put(arm.hand, hand, pose.q[arm.hand]!, size)
      const joint = (bone: number) => p.subVectors(bind[bone]!, bind[arm.hand]!).multiplyScalar(size).applyQuaternion(pose.q[arm.hand]!).add(hand)
      for (const bone of arm.fingers) put(bone, joint(bone), pose.q[bone]!, size)
      // the second thumb joint hangs off the first, which has been stood upright
      joint(arm.thumb[0])
      put(arm.thumb[0], p, pose.q[arm.thumb[0]]!, size)
      p.addScaledVector(up, bind[arm.thumb[0]]!.distanceTo(bind[arm.thumb[1]]!) * size)
      put(arm.thumb[1], p, pose.q[arm.thumb[1]]!, size)
      // the sleeve reaches down into the snow
      dir.subVectors(bind[arm.hand]!, bind[arm.fore]!).normalize()
      basisQuat(up, side, q).multiply(tilt.copy(basisQuat(dir, ref.set(0, 0, 1), tilt)).invert())
      p.copy(hand).addScaledVector(up, -LEN.fore * size)
      put(arm.fore, p, q, size)
    }
    return { matrices, at: boot }
  }

  return { place }
}
