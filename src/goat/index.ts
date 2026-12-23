import * as THREE from 'three'
import { FIT, type Game, type GoatMounts, type System } from '../contract.ts'
import { clamp, damp, Spring } from '../util/math.ts'
import { bodyGeometry, faceGeometry } from './body.ts'
import { snowGeometry } from './buried.ts'
import { beardCards, coatCards } from './cards.ts'
import { furMaterial, furUniforms, guardCanvas, shellMesh } from './fur.ts'
import { GRIP_AXIS } from './horns.ts'
import { makeParts } from './parts.ts'
import { createPose } from './pose.ts'
import { B, makeRig, skinned, type BoneName } from './skeleton.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const QUALITY = {
  high: { coarse: 1, shells: 22, face: 8, cards: 3600, beard: 260 },
  medium: { coarse: 1.12, shells: 15, face: 7, cards: 2200, beard: 170 },
  low: { coarse: 1.35, shells: 10, face: 5, cards: 1100, beard: 100 },
}

/** The goat: builds the model, animates it on game.player and owns game.mounts. */
export function createGoat(game: Game): System {
  const spec = QUALITY[game.quality]
  const rig = makeRig()
  const uniforms = furUniforms(game.env)
  const group = new THREE.Group()
  group.name = 'goat'
  game.scene.add(group)

  const body = bodyGeometry(spec.coarse)
  const { head, jaw } = faceGeometry(spec.coarse)
  const face = mergeGeometries([head, jaw])
  const a2c = game.quality !== 'low' // the low post target has no MSAA
  const cardMat = furMaterial('card', uniforms, { a2c })
  for (const [geo, fine] of [[body, false], [face, true]] as const) {
    const mesh = skinned(rig, geo, furMaterial('skin', uniforms, { fine, a2c }))
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  group.add(shellMesh(rig, body, uniforms, spec.shells, false, a2c), shellMesh(rig, face, uniforms, spec.face, true, a2c))
  const locks = skinned(rig, mergeGeometries([coatCards(body, spec.cards), beardCards(spec.beard)]), cardMat)
  locks.receiveShadow = true
  guardCanvas(locks)
  group.add(locks, ...makeParts(rig))

  // ---- avalanche ending: snow on his head, and the heap he bursts through
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe8eef8, roughness: 0.85 })
  const snowBits = snowGeometry()
  const headBone = rig.list[B.head]!, headRest = rig.rest[B.head]!
  const cap = new THREE.Mesh(mergeGeometries(snowBits.cap).translate(-headRest.x, -headRest.y, -headRest.z), snowMat)
  const heap = new THREE.Mesh(mergeGeometries(snowBits.heap), snowMat)
  cap.matrixAutoUpdate = false
  cap.castShadow = heap.castShadow = heap.receiveShadow = true
  cap.visible = heap.visible = false
  group.add(cap)
  game.scene.add(heap)

  // ---- mounts: fixed spots in the bind pose that ride a bone
  const anchor = (bone: BoneName, at: readonly number[], q = new THREE.Quaternion()) => {
    const node = new THREE.Object3D()
    group.add(node)
    return { node, bone: B[bone], offset: new THREE.Vector3(at[0], at[1], at[2]).sub(rig.rest[B[bone]]!), bind: q }
  }
  const grip = (side: -1 | 1) => {
    const y = new THREE.Vector3(GRIP_AXIS.x * side, GRIP_AXIS.y, GRIP_AXIS.z).normalize()
    const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize()
    const x = new THREE.Vector3().crossVectors(y, z)
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
    return anchor('head', [side * FIT.gripR[0], FIT.gripR[1], FIT.gripR[2]], q)
  }
  const anchors = {
    seat: anchor('body', FIT.seat),
    gripL: grip(-1),
    gripR: grip(1),
    footL: anchor('body', [-FIT.footR[0], FIT.footR[1], FIT.footR[2]]),
    footR: anchor('body', FIT.footR),
    head: anchor('head', [0, 1.4, -0.79]),
  }
  const mounts = Object.fromEntries(Object.entries(anchors).map(([k, a]) => [k, a.node])) as unknown as GoatMounts
  game.mounts = mounts
  const list = Object.values(anchors)
  const scale = new THREE.Vector3(), pos = new THREE.Vector3(), q = new THREE.Quaternion()

  // ---- coat
  const lag = [new Spring(), new Spring(), new Spring()]
  const target = new THREE.Vector3(), tmp = new THREE.Vector3(), inv = new THREE.Quaternion()
  let snow = 0, bump = 0

  const pose = createPose(game, rig)
  game.events.on('land', ({ impact }) => {
    pose.impact(impact)
    bump = Math.min(impact, 15)
    snow = Math.min(snow + impact * 0.006 * (1 - game.player.ice), 1)
  })
  game.events.on('crash', () => { snow = Math.min(snow + 0.65, 1); pose.impact(9) })
  game.events.on('remount', () => pose.impact(3))
  game.events.on('smash', ({ rammed }) => { snow = Math.min(snow + 0.05, 1); pose.hit(rammed) })
  game.events.on('ram', () => pose.ram())
  game.events.on('bleat', () => pose.bleat())

  function coat(dt: number): void {
    const p = game.player
    inv.copy(p.quat).invert()
    // hair tips: gravity, inertia against the felt acceleration, and the airstream
    target.set(0, -0.32, 0).applyQuaternion(inv)
    target.addScaledVector(tmp.copy(p.accel).applyQuaternion(inv).clampLength(0, 40), -0.014)
    tmp.copy(game.env.wind.value).sub(p.vel).applyQuaternion(inv).multiplyScalar(0.016)
    target.add(tmp.clampLength(0, 0.55))
    bump += pose.thud * 3
    if (bump) { lag[1]!.v -= bump * 0.5; bump = 0 }
    for (let i = 0; i < 3; i++) lag[i]!.step(target.getComponent(i), 130, 9, dt)
    uniforms.uLag.value.set(lag[0]!.x, lag[1]!.x, lag[2]!.x).clampLength(0, 1.1)
    uniforms.uRipple.value = damp(uniforms.uRipple.value, clamp(p.speed / 32 + (p.mode === 'crash' ? 0.5 : 0), 0.06, 1), 4, dt)
    // powder kicked up at speed settles into the coat, then melts
    const powder = p.mode === 'ride' && p.ice < 0.2 && p.speed > 18 ? 0.012 : 0
    snow = clamp(snow + (powder - 0.045 * (snow > powder * 8 ? 1 : 0)) * dt, 0, 1)
    if (p.mode === 'buried') snow = 1
    uniforms.uSnow.value = snow
    // legs wade through it: snow clumps build with speed and drop off slowly, none on bare ice
    const wading = p.mode === 'ride' ? clamp(0.35 + p.speed / 30, 0, 1) * (1 - p.ice) * (1 - game.env.cave.value) : 0.2
    uniforms.uLegSnow.value = damp(uniforms.uLegSnow.value, wading, wading > uniforms.uLegSnow.value ? 1.2 : 0.2, dt)
  }

  const tumble = new THREE.Quaternion(), com = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1)
  const NECK = new THREE.Vector3(0, 1.15, -0.6), RIGHT = new THREE.Vector3(1, 0, 0)
  /** Under the avalanche: stand him along the snow normal, roll him over, sink him, then rear the head out. */
  function bury(): void {
    const p = game.player, b = pose.buried
    group.quaternion.premultiply(tumble.setFromUnitVectors(p.up, p.normal))
    com.set(0, FIT.comHeight, 0).applyQuaternion(group.quaternion)
    group.position.add(com)
    group.quaternion.multiply(tumble.setFromAxisAngle(FWD, b.roll))
    group.position.sub(com.set(0, FIT.comHeight, 0).applyQuaternion(group.quaternion)).addScaledVector(p.normal, -b.depth)
    // the heap sits where the neck breaks the surface; the tilt turns about that same spot
    heap.position.copy(NECK).applyQuaternion(group.quaternion).add(group.position)
    group.quaternion.multiply(tumble.setFromAxisAngle(RIGHT, b.rear))
    group.position.copy(heap.position).sub(com.copy(NECK).applyQuaternion(group.quaternion))
    heap.position.addScaledVector(p.normal, -com.copy(heap.position).sub(p.pos).dot(p.normal))
    heap.quaternion.setFromUnitVectors(UP, p.normal)
    heap.scale.setScalar(0.35 + 0.65 * b.up)
  }

  function place(dt: number): void {
    const p = game.player
    group.position.copy(p.pos)
    group.quaternion.copy(p.quat)
    pose.update(dt)
    const buried = p.mode === 'buried'
    if (buried) bury()
    cap.visible = buried && pose.buried.up > 0.5
    heap.visible = buried && pose.buried.roll === 0 && pose.buried.depth > 0.5
    if (cap.visible) cap.matrix.copy(headBone.matrixWorld)
    coat(dt)
    for (const a of list) {
      rig.list[a.bone]!.matrixWorld.decompose(pos, q, scale)
      a.node.position.copy(a.offset).applyQuaternion(q).add(pos)
      a.node.quaternion.copy(q).multiply(a.bind)
    }
    group.updateMatrixWorld(true)
  }

  return {
    reset() {
      pose.reset()
      for (const s of lag) s.x = s.v = 0
      lag[1]!.x = -0.32
      snow = bump = 0
      uniforms.uRipple.value = uniforms.uLegSnow.value = 0
      place(0)
    },
    update: place,
  }
}
