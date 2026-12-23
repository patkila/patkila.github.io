import * as THREE from 'three'
import type { Game, System } from '../contract.ts'
import { bodyParts } from './body.ts'
import { createBuried } from './buried.ts'
import { gearParts } from './gear.ts'
import { createHat } from './hat.ts'
import { riderMaterial } from './material.ts'
import { merge, setQuality } from './parts.ts'
import { createRagdoll } from './ragdoll.ts'
import { createRidePose } from './ride.ts'
import { createScarf } from './scarf.ts'
import { bind, BONES, boneName, CHEST, createJoints, createPose, fk, HEAD, PELVIS } from './skeleton.ts'

const REMOUNT = 0.25
/** Seconds the avalanche throws him about before the snow closes over him. */
const THROWN = 0.5

/**
 * The rider. Adds an Object3D named 'rider' with a child 'riderChest' (and userData.chest, world space)
 * for cameras. userData.gripError holds the last hand-to-horn distances in metres, left then right.
 */
export function createRider(game: Game): System {
  const root = new THREE.Group()
  root.name = 'rider'
  const bones = Array.from({ length: BONES }, (_, i) => {
    const b = new THREE.Bone()
    b.name = boneName(i)
    return b
  })
  setQuality(game.quality)
  const snow = { value: 0 }
  const skeleton = new THREE.Skeleton(bones, bind.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)))
  const mesh = new THREE.SkinnedMesh(merge([...bodyParts(), ...gearParts()]), riderMaterial(game.env, snow))
  // bones live in root space and never join the scene, so large world coordinates cost no precision
  mesh.bindMode = THREE.DetachedBindMode
  mesh.bind(skeleton, new THREE.Matrix4())
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  const chest = new THREE.Object3D()
  chest.name = 'riderChest'
  const scarf = createScarf(game, snow)
  const hat = createHat(game)
  const buried = createBuried(game)
  // everything of his hangs under 'rider': the mirror pass hides him by that name
  root.add(mesh, chest, hat.mesh, scarf.mesh)
  game.scene.add(root)

  const ride = createRidePose(game)
  const ragdoll = createRagdoll(game)
  const pose = createPose()
  const joints = createJoints(), prevJoints = createJoints(), jointVel = createJoints()
  const one = new THREE.Vector3(1, 1, 1), rel = new THREE.Vector3(), relVel = new THREE.Vector3(), seat = new THREE.Vector3()
  const lean = new THREE.Quaternion()
  const chestWorld = new THREE.Vector3()
  root.userData['chest'] = chestWorld
  root.userData['gripError'] = ride.error

  let down = false
  let blend = 1
  let side = 1
  let under = 0
  let dusty = 0
  let posed = false

  function fall(vel: THREE.Vector3, swallow: boolean): void {
    if (down || !posed) return
    down = true
    blend = 1
    // launch velocity: the goat's momentum, the pose's own motion, an upward toss and a somersault
    const up = ride.up
    const pit = !swallow && fallingIn
    const mean = relVel.copy(jointVel[CHEST]!)
    const right = game.player.right
    const spin = 3.5 + Math.random() * 3
    const centre = joints[CHEST]!
    const launch = joints.map((p, i) => {
      const v = vel.clone().multiplyScalar(pit ? 1 : 0.8).add(rel.subVectors(jointVel[i]!, mean).clampLength(0, 6))
      v.addScaledVector(up, pit ? 1.5 : 4.2).addScaledVector(game.player.fwd, swallow ? 8 : pit ? 0 : 2)
      v.add(rel.subVectors(p, centre).cross(right).multiplyScalar(spin))
      v.addScaledVector(right, (Math.random() - 0.5) * 1.5)
      return v
    })
    ragdoll.start(joints, launch, pose, swallow, pit)
    hat.launch(joints, pose, launch[HEAD]!)
    dusty = 0
  }

  let fallingIn = false
  game.events.on('crash', (e) => { fallingIn = e.cause === 'pit'; fall(e.vel, false) })
  game.events.on('caught', () => fall(game.player.vel, true))
  game.events.on('remount', () => {
    if (!down) return
    down = false
    blend = 0
    // never lerp from where he fell: he swings up from beside the saddle, on the side he was on
    side = rel.subVectors(joints[PELVIS]!, game.player.pos).dot(game.player.right) < 0 ? -1 : 1
    hat.stow()
    ride.reset()
  })
  game.events.on('land', (e) => ride.land(e.impact))

  function reset(): void {
    down = posed = false
    blend = 1
    under = dusty = snow.value = 0
    fallingIn = false
    hat.stow()
    ride.reset()
    scarf.reset()
  }

  function update(dt: number): void {
    if (!game.mounts) return
    game.mounts.seat.updateWorldMatrix(true, false)
    if (!down && game.player.mode === 'buried') fall(game.player.vel, true)

    under = game.player.mode === 'buried' ? under + dt : 0
    if (down) {
      if (fallingIn) ragdoll.flail(seat.copy(game.player.pos).addScaledVector(game.player.right, side * 0.7), game.player.vel, dt)
      ragdoll.step(dt, pose)
      // the snow sticks once he has hit it
      dusty += dt
      if (!fallingIn && dusty > 0.3) snow.value = Math.min(snow.value + dt * 2, 0.6)
    } else {
      snow.value = Math.max(0, snow.value - dt * 0.25)
      ride.solve(dt, pose)
      if (blend < 1) {
        blend = Math.min(blend + dt / REMOUNT, 1)
        const off = 1 - THREE.MathUtils.smoothstep(blend, 0, 1)
        pose.pos.addScaledVector(game.player.right, side * 0.55 * off)
          .addScaledVector(ride.up, (Math.sin(Math.PI * blend) * 0.3 - 0.25 * off))
        lean.setFromAxisAngle(game.player.fwd, side * 0.7 * off)
        pose.q.forEach((q) => q.premultiply(lean))
      }
    }

    fk(pose, joints)
    if (down) hat.update(dt, joints, pose, joints[0]!)
    for (let i = 0; i < BONES; i++) {
      if (dt > 1e-5 && posed) jointVel[i]!.subVectors(joints[i]!, prevJoints[i]!).divideScalar(dt)
      else if (!posed) jointVel[i]!.set(0, 0, 0)
      prevJoints[i]!.copy(joints[i]!)
    }
    posed = true

    const gone = under > THROWN
    scarf.mesh.visible = !gone
    if (gone) {
      hat.stow()
      const left = buried.place(under)
      root.position.copy(left.at)
      chestWorld.copy(left.at)
      chest.position.set(0, 0, 0)
      for (let i = 0; i < BONES; i++) {
        bones[i]!.matrixWorld.copy(left.matrices[i]!)
        bones[i]!.matrixWorld.elements[12]! -= left.at.x
        bones[i]!.matrixWorld.elements[13]! -= left.at.y
        bones[i]!.matrixWorld.elements[14]! -= left.at.z
      }
      return
    }
    root.position.copy(joints[0]!)
    for (let i = 0; i < BONES; i++) {
      bones[i]!.matrixWorld.compose(rel.subVectors(joints[i]!, root.position), pose.q[i]!, one)
    }
    chestWorld.copy(joints[CHEST]!)
    chest.position.subVectors(chestWorld, root.position)
    chest.quaternion.copy(pose.q[CHEST]!)
    scarf.update(dt, pose, joints)
    scarf.mesh.position.sub(root.position)
  }

  return { update, reset }
}
