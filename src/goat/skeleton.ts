import * as THREE from 'three'

/**
 * The goat's bone table and rest pose, in goat root space (-Z forward, +X right).
 * Every bone has identity rotation at rest, so a bone's rig-space rotation is also its delta from bind.
 */
export type V3 = readonly [number, number, number]

export interface LegSpec {
  front: boolean
  side: -1 | 1
  /** shoulder/hip, elbow/stifle, knee/hock, fetlock, hoof sole. */
  joints: readonly [V3, V3, V3, V3, V3]
}

const front = (side: -1 | 1): LegSpec => ({
  front: true, side,
  joints: [[side * 0.14, 0.88, -0.4], [side * 0.16, 0.62, -0.29], [side * 0.16, 0.34, -0.385], [side * 0.162, 0.12, -0.362], [side * 0.163, 0, -0.405]],
})
const hind = (side: -1 | 1): LegSpec => ({
  front: false, side,
  joints: [[side * 0.15, 0.94, 0.37], [side * 0.19, 0.67, 0.23], [side * 0.175, 0.42, 0.52], [side * 0.175, 0.12, 0.44], [side * 0.176, 0, 0.4]],
})
/** Order matches the step event: 0 FL 1 FR 2 BL 3 BR. */
export const LEGS: readonly LegSpec[] = [front(-1), front(1), hind(-1), hind(1)]

export const EYE: V3 = [0.078, 1.392, -0.866]
/** The head is modelled at 1:1 and then enlarged about this point: a goat's face should be big. */
export const HEAD_AT: V3 = [0, 1.41, -0.79]
export const HEAD_SCALE = 1.12
export const grow = (p: V3): V3 => [
  HEAD_AT[0] + (p[0] - HEAD_AT[0]) * HEAD_SCALE, HEAD_AT[1] + (p[1] - HEAD_AT[1]) * HEAD_SCALE, HEAD_AT[2] + (p[2] - HEAD_AT[2]) * HEAD_SCALE,
]
export const enlarge = (g: THREE.BufferGeometry) =>
  g.translate(-HEAD_AT[0], -HEAD_AT[1], -HEAD_AT[2]).scale(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE).translate(...HEAD_AT)

const core = {
  body: ['', [0, 0.95, 0.06]],
  chest: ['body', [0, 0.96, 0.02]],
  hips: ['body', [0, 0.96, 0.08]],
  belly: ['body', [0, 0.86, 0.05]],
  neck1: ['chest', [0, 0.98, -0.4]],
  neck2: ['neck1', [0, 1.17, -0.58]],
  head: ['neck2', [0, 1.34, -0.71]],
  jaw: ['head', [0, 1.318, -0.82]],
  tongue1: ['jaw', [0, 1.247, -0.91]],
  tongue2: ['tongue1', [0, 1.228, -0.975]],
  earL: ['head', [-0.072, 1.432, -0.765]],
  earR: ['head', [0.072, 1.432, -0.765]],
  lidL: ['head', [-0.0874, 1.3898, -0.8751]],
  lidR: ['head', [0.0874, 1.3898, -0.8751]],
  beard1: ['jaw', [0, 1.2, -0.945]],
  beard2: ['beard1', [0, 1.09, -0.93]],
  tail: ['hips', [0, 1.07, 0.54]],
} as const satisfies Record<string, readonly [string, V3]>

type CoreName = keyof typeof core
type LegBone = `${'up' | 'mid' | 'can' | 'hoof'}${0 | 1 | 2 | 3}`
export type BoneName = CoreName | LegBone

const table: [BoneName, string, V3][] = Object.entries(core).map(([n, [p, at]]) => [n as BoneName, p, at])
LEGS.forEach((leg, i) => {
  const n = i as 0 | 1 | 2 | 3
  const parent = leg.front ? 'chest' : 'hips'
  table.push([`up${n}`, parent, leg.joints[0]], [`mid${n}`, `up${n}`, leg.joints[1]],
    [`can${n}`, `mid${n}`, leg.joints[2]], [`hoof${n}`, `can${n}`, leg.joints[3]])
})

/** Bone name to skin index. */
export const B = Object.fromEntries(table.map(([n], i) => [n, i])) as Record<BoneName, number>

export interface Rig {
  root: THREE.Object3D // never added to the scene: bone matrices stay near the origin for float precision
  bones: Record<BoneName, THREE.Bone>
  list: THREE.Bone[]
  rest: THREE.Vector3[] // bind position of each bone, root space
  skeleton: THREE.Skeleton
}

export function makeRig(): Rig {
  const root = new THREE.Object3D()
  const bones = {} as Record<BoneName, THREE.Bone>
  const list: THREE.Bone[] = [], rest: THREE.Vector3[] = []
  for (const [name, parent, at] of table) {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.set(...at)
    if (parent) {
      bone.position.sub(rest[B[parent as BoneName]]!)
      bones[parent as BoneName].add(bone)
    } else root.add(bone)
    bones[name] = bone
    list.push(bone)
    rest.push(new THREE.Vector3(...at))
  }
  root.updateMatrixWorld(true)
  return { root, bones, list, rest, skeleton: new THREE.Skeleton(list) }
}

/** A skinned mesh that follows the rig but is drawn wherever its parent sits. */
export function skinned(rig: Rig, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geo, mat)
  mesh.bindMode = THREE.DetachedBindMode
  mesh.bind(rig.skeleton, new THREE.Matrix4())
  mesh.frustumCulled = false
  return mesh
}
