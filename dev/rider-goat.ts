import * as THREE from 'three'
import { FIT, type Game, type System } from '../src/contract.ts'
import { ellipsoid, prim, roundCone, sdfMesh, type Vec3 } from '../src/util/sdfMesh.ts'

/**
 * Stand-in goat for the rider sandbox: barrel, neck, head and two horns through FIT.grip*,
 * galloping and tossing its head. It owns game.mounts. ?calm=1 stops the head, ?axis=up|side|back bends the horns.
 */
export function standInGoat(game: Game): System {
  const q = new URLSearchParams(location.search)
  const fur = new THREE.MeshStandardMaterial({ color: 0x8d7b66, roughness: 0.95 })
  const hornMat = new THREE.MeshStandardMaterial({ color: 0x3b332c, roughness: 0.55 })
  const soft = (prims: ReturnType<typeof prim>[]) => {
    const m = new THREE.Mesh(sdfMesh(prims, { cell: 0.03 }), fur)
    m.castShadow = m.receiveShadow = true
    return m
  }
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group()
  const headAt = new THREE.Vector3(0, 1.45, -0.62)

  const legs = ([[-0.17, -0.42], [0.17, -0.42], [-0.17, 0.45], [0.17, 0.45]] as const).map(([x, z]) =>
    prim(0, roundCone([x, 0.75, z], [x, 0.04, z + 0.03], 0.1, 0.045), { k: 0.08 }))
  body.add(soft([
    prim(0, ellipsoid([0, 0.88, 0.06], [0.27, 0.26, 0.58]), { k: 0.1 }),
    prim(0, roundCone([0, 0.98, -0.34], [0, 1.34, -0.57], 0.17, 0.11), { k: 0.12 }),
    ...legs,
  ]))
  const headMesh = soft([
    prim(0, ellipsoid([0, 1.45, -0.64], [0.11, 0.11, 0.13]), { k: 0.08 }),
    prim(0, roundCone([0, 1.43, -0.68], [0, 1.3, -0.9], 0.085, 0.055), { k: 0.08 }),
  ])
  headMesh.position.copy(headAt).negate()
  head.add(headMesh)

  const mount = (parent: THREE.Object3D, p: Vec3) => {
    const o = new THREE.Object3D()
    o.position.set(...p)
    parent.add(o)
    return o
  }
  const axes: Record<string, Vec3> = { default: [0.45, 0.5, 0.72], up: [0.2, 0.95, 0.2], side: [0.97, 0.2, 0.15], back: [0.1, 0.15, 0.98] }
  const axis = axes[q.get('axis') ?? 'default']!
  const grips = [-1, 1].map((s) => {
    const g = new THREE.Vector3(s * FIT.gripR[0], FIT.gripR[1], FIT.gripR[2])
    const a = new THREE.Vector3(s * axis[0], axis[1], axis[2]).normalize()
    const pts = [
      new THREE.Vector3(s * 0.06, 1.52, -0.66), g.clone().addScaledVector(a, -0.08), g.clone(),
      g.clone().addScaledVector(a, 0.08), g.clone().addScaledVector(a, 0.2).add(new THREE.Vector3(s * 0.02, -0.06, 0)),
    ]
    const curve = new THREE.CatmullRomCurve3(pts)
    const tube = new THREE.TubeGeometry(curve, 40, FIT.hornRadius, 16)
    const horn = new THREE.Mesh(tube, hornMat)
    horn.castShadow = true
    horn.position.copy(headAt).negate()
    head.add(horn)
    // the grip frame: +Y along the curve's own tangent at the grip, -Z forward-ish
    let best = 0
    for (let i = 0; i <= 200; i++) if (curve.getPoint(i / 200).distanceTo(g) < curve.getPoint(best).distanceTo(g)) best = i / 200
    const o = mount(head, [g.x - headAt.x, g.y - headAt.y, g.z - headAt.z])
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(best))
    return o
  })
  head.position.copy(headAt)

  const seat = mount(body, [...FIT.seat] as unknown as Vec3)
  const footL = mount(body, [-FIT.footR[0], FIT.footR[1], FIT.footR[2]])
  const footR = mount(body, [...FIT.footR] as unknown as Vec3)
  body.add(head)
  root.add(body)
  game.scene.add(root)
  game.mounts = { seat, gripL: grips[0]!, gripR: grips[1]!, footL, footR, head }

  let t = 0
  return {
    reset() { t = 0 },
    update(dt) {
      t += dt
      const p = game.player
      root.position.copy(p.pos)
      root.quaternion.copy(p.quat)
      const run = game.phase === 'title' ? 0 : p.mode === 'air' ? 0.15 : Math.min(p.speed / 15, 1)
      const stride = t * Math.PI * 2 * 2.8
      body.position.set(0, Math.abs(Math.sin(stride / 2)) * 0.09 * run, 0)
      body.rotation.set(Math.sin(stride) * 0.07 * run, 0, Math.sin(stride * 0.5) * 0.03 * run)
      const k = q.has('calm') || game.phase === 'title' ? 0 : 1
      head.position.copy(headAt).add(new THREE.Vector3(Math.sin(t * 3.1) * 0.12, Math.sin(t * 4.3 + 1) * 0.12, Math.sin(t * 2.3 + 2) * 0.12).multiplyScalar(k))
      head.rotation.set(Math.sin(t * 2.7) * 0.35 * k, Math.sin(t * 1.9 + 1) * 0.35 * k, Math.sin(t * 3.7 + 2) * 0.35 * k)
      root.updateMatrixWorld(true)
    },
  }
}
