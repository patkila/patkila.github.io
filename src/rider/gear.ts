import * as THREE from 'three'
import type { Vec3 } from '../util/sdfMesh.ts'
import { MAT } from './material.ts'
import { hard, path, ribbon, torsoSkin } from './parts.ts'
import { ARMS, bind, CHEST, FEATHER, HAT, HEAD, LEGS, PELVIS } from './skeleton.ts'

/** The made things on the rider: hat, feather, goggles, braces, belt, buttons, coat tails, scarf collar, laces. */

const torus = (r: number, tube: number, at: Vec3, rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], seg = 40, radial = 8) =>
  new THREE.TorusGeometry(r, tube, radial, seg).applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale),
    ),
  )

function hat(): THREE.BufferGeometry[] {
  // (radius, height) from under the brim, round the edge, up the crown to the dented top
  const profile = [
    [0.088, 0], [0.13, -0.004], [0.163, -0.002], [0.17, 0.005], [0.163, 0.011], [0.13, 0.012], [0.101, 0.016],
    [0.1, 0.045], [0.093, 0.085], [0.081, 0.118], [0.064, 0.134], [0.042, 0.136], [0.022, 0.126], [0.001, 0.122],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const g = new THREE.LatheGeometry(profile, 48)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const r = Math.hypot(x, z), front = -z / (r || 1), out = THREE.MathUtils.smoothstep(r, 0.1, 0.17)
    y += out * (front > 0 ? -0.022 * front * front : 0.03 * front * front) // brim snaps down in front, up behind
    y += out * 0.012 * (x / (r || 1)) ** 2
    const high = THREE.MathUtils.smoothstep(y, 0.05, 0.13)
    x *= 1 - high * 0.22 * Math.max(front, 0) // pinched crown
    y -= high * 0.02 * Math.max(0, 1 - Math.abs(x) / 0.035) // centre crease
    p.setXYZ(i, x, y, z)
  }
  g.computeVertexNormals()
  g.rotateX(-0.06).translate(0, 1.7, 0.006)
  const out = [hard(g, HAT, MAT.felt, 0x2f4730)]
  out.push(hard(torus(0.1035, 0.0062, [0, 1.73, 0.004], [Math.PI / 2 - 0.06, 0, 0], [1, 1, 1], 56), HAT, MAT.knit, 0xb3261c))
  out.push(hard(torus(0.103, 0.004, [0, 1.742, 0.004], [Math.PI / 2 - 0.06, 0, 0], [1, 1, 1], 56), HAT, MAT.knit, 0xd9b45a))
  // chin strap keeps the hat on
  for (const s of [-1, 1]) {
    const pts = path([[s * 0.098, 1.712, -0.002], [s * 0.096, 1.645, -0.024], [s * 0.07, 1.578, -0.046], [s * 0.03, 1.545, -0.076], [0, 1.54, -0.084]], 18)
    const normals = pts.map((q) => new THREE.Vector3(q.x, (q.y - 1.63) * 0.6, q.z + 0.005).normalize())
    out.push(hard(ribbon(pts, normals, 0.011, 0.004), HEAD, MAT.leather, 0x3a2213))
  }
  // feather: a barred blade swept back from the band, with a red tuft at its root
  const spine = path([[0.1, 1.728, 0.02], [0.122, 1.8, 0.04], [0.14, 1.865, 0.085], [0.148, 1.9, 0.15], [0.15, 1.905, 0.2]], 22)
  const side = spine.map(() => new THREE.Vector3(1, 0.1, 0).normalize())
  const blade = ribbon(spine, side, (t) => 0.004 + 0.05 * Math.sin(Math.PI * Math.min(t * 0.92 + 0.04, 1)) ** 0.8, 0.003)
  out.push(hard(blade, FEATHER, MAT.felt, (_x, y, z) => (z > 0.17 ? 0xe8e0cd : Math.sin((y + z) * 190) > 0.35 ? 0x1c1613 : 0xd7ccb2)))
  out.push(hard(ribbon(spine, side, 0.003, 0.0045), FEATHER, MAT.leather, 0xf1ead8))
  out.push(hard(new THREE.SphereGeometry(0.02, 12, 10).scale(0.7, 1.3, 1).translate(0.104, 1.742, 0.022), HAT, MAT.hair, 0xc23a22))
  return out
}

function goggles(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    const at: Vec3 = [s * 0.039, 1.66, -0.108]
    const rot: Vec3 = [0, -s * 0.3, 0]
    out.push(hard(torus(0.029, 0.0062, at, rot, [1, 1, 1.4], 36), HEAD, MAT.metal, 0x8d7a55))
    out.push(hard(torus(0.033, 0.006, [at[0], at[1], at[2] + 0.011], rot, [1, 1, 1], 32), HEAD, MAT.leather, 0x2b190e))
    const lens = new THREE.SphereGeometry(0.028, 24, 16).scale(1, 1, 0.3)
    lens.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot))).translate(...at)
    out.push(hard(lens, HEAD, MAT.glass, 0x131a22))
  }
  const bridge = path([[-0.012, 1.668, -0.114], [0, 1.674, -0.121], [0.012, 1.668, -0.114]], 8)
  out.push(hard(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bridge), 10, 0.0035, 6), HEAD, MAT.metal, 0x8d7a55))
  const strap = path([[-0.066, 1.66, -0.092], [-0.098, 1.66, -0.035], [-0.1, 1.662, 0.04], [-0.062, 1.66, 0.1], [0, 1.658, 0.117], [0.062, 1.66, 0.1], [0.1, 1.662, 0.04], [0.098, 1.66, -0.035], [0.066, 1.66, -0.092]], 48)
  const normals = strap.map((q) => new THREE.Vector3(q.x, 0, q.z - 0.004).normalize())
  out.push(hard(ribbon(strap, normals, 0.02, 0.006), HEAD, MAT.leather, 0x2b190e))
  return out
}

/** A strap laid over the torso: waypoints with the outward direction at each. */
function strap(way: [Vec3, Vec3][], width: number, mat: number, color: number | ((x: number, y: number, z: number) => number)): THREE.BufferGeometry {
  const n = 48
  const pts = path(way.map((w) => w[0]), n)
  const dirs = path(way.map((w) => w[1]), n).map((d) => d.normalize())
  return hard(ribbon(pts, dirs, width, 0.008), torsoSkin, mat, color)
}

function harness(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  const leather = 0x2e1b0e
  for (const s of [-1, 1]) {
    // braces: up the chest, over the shoulder, down the back to an H-bar and on to the belt
    out.push(strap([
      [[s * 0.072, 1.015, -0.112], [0, 0, -1]],
      [[s * 0.08, 1.12, -0.11], [0, 0, -1]],
      [[s * 0.094, 1.27, -0.118], [s * 0.1, 0.05, -1]],
      [[s * 0.1, 1.385, -0.093], [s * 0.1, 0.5, -0.9]],
      [[s * 0.102, 1.458, -0.03], [s * 0.15, 1, -0.2]],
      [[s * 0.1, 1.462, 0.052], [s * 0.1, 0.9, 0.4]],
      [[s * 0.088, 1.39, 0.118], [0, 0.35, 1]],
      [[s * 0.066, 1.28, 0.134], [0, 0, 1]],
      [[s * 0.058, 1.15, 0.114], [0, 0, 1]],
      [[s * 0.066, 1.016, 0.122], [0, 0, 1]],
    ], 0.034, MAT.leather, leather))
    for (const y of [1.035, 1.36]) {
      out.push(hard(new THREE.SphereGeometry(0.009, 10, 8).scale(1, 1, 0.55).translate(s * (y > 1.2 ? 0.098 : 0.073), y, y > 1.2 ? -0.116 : -0.124), torsoSkin, MAT.metal, 0xbfa35c))
    }
  }
  // the embroidered cross bar, front and back
  out.push(strap([[[-0.066, 1.28, 0.138], [0, 0, 1]], [[0, 1.285, 0.137], [0, 0, 1]], [[0.066, 1.28, 0.138], [0, 0, 1]]], 0.045, MAT.knit,
    (x, y) => (Math.abs(y - 1.283) < 0.011 - Math.abs(Math.sin(x * 150)) * 0.008 ? 0xe9dfc2 : 0x23402a)))
  out.push(strap([[[-0.09, 1.25, -0.126], [-0.1, 0, -1]], [[0, 1.248, -0.134], [0, 0, -1]], [[0.09, 1.25, -0.126], [0.1, 0, -1]]], 0.042, MAT.leather, leather))
  // belt and buckle
  const ring = 40
  const belt: [Vec3, Vec3][] = []
  for (let i = 0; i <= ring; i++) {
    const a = (i / ring) * Math.PI * 2, x = Math.sin(a), z = -Math.cos(a)
    belt.push([[x * 0.157, 1.0, 0.012 + z * 0.118], [x, 0, z]])
  }
  out.push(strap(belt, 0.052, MAT.leather, 0x22140b))
  out.push(hard(new THREE.TorusGeometry(0.027, 0.0065, 6, 4).rotateZ(Math.PI / 4).scale(1.25, 1, 1).translate(0, 1.0, -0.117), PELVIS, MAT.metal, 0xc7aa5e))
  // horn buttons down the front
  for (const [y, z] of [[1.085, -0.104], [1.17, -0.112], [1.32, -0.116], [1.4, -0.096]] as const) {
    out.push(hard(new THREE.SphereGeometry(0.011, 10, 8).scale(1, 1, 0.5).translate(0, y, z), torsoSkin, MAT.leather, 0xd6c29a))
  }
  return out
}

/**
 * The coat's hem: two pleated flaps from the belt round each hip, split at the back over the goat.
 * The rear of each hangs on its own jiggle bone, the sides stay with the pelvis.
 */
function tails(): THREE.BufferGeometry[] {
  const COLS = 36, ROWS = 8
  return LEGS.flatMap((l) => [1, -1].map((face) => {
    const pos: number[] = [], index: number[] = []
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
      // a: angle from the middle of the back round to the hip
      const t = r / ROWS, a = 0.09 + (c / COLS) * 1.75 + t * t * 0.2 * (1 - c / COLS)
      const fold = Math.sin((c / COLS) * Math.PI * 9) * 0.017 * t
      const flare = 1 + t * 0.34 + (face > 0 ? 0 : -0.05)
      const len = 0.135 + 0.045 * Math.max(0, Math.cos(a))
      pos.push(
        l.side * Math.sin(a) * (0.157 * flare + fold), 1.0 - t * len,
        0.012 + Math.cos(a) * (0.118 * flare + fold) + t * 0.022 * Math.max(0, Math.cos(a)),
      )
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * (COLS + 1) + c, j = i + COLS + 1
      if (l.side * face > 0) index.push(i, j, i + 1, i + 1, j, j + 1)
      else index.push(i, i + 1, j, i + 1, j + 1, j)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(index)
    const skin = (_x: number, y: number, z: number): [number, number, number] =>
      [PELVIS, l.tail, THREE.MathUtils.clamp((1.0 - y) / 0.13, 0, 1) * THREE.MathUtils.clamp(z / 0.12, 0, 1)]
    // a darker band along the hem so the edge and the split read from far off
    return hard(g, skin, MAT.wool, (_x, y) => (face < 0 ? 0x5a1710 : y < 0.875 ? 0x3d5c38 : 0x8c241c))
  }))
}

/** The scarf's wrap round the neck. The loose ends are in scarf.ts. */
function collar(): THREE.BufferGeometry[] {
  const stripes = (x: number, _y: number, z: number) => (Math.sin(Math.atan2(x, z) * 9) > 0.55 ? 0x24462f : 0xcf9a26)
  return [
    hard(torus(0.066, 0.028, [0, 1.515, 0.008], [Math.PI / 2 + 0.16, 0, 0], [1.05, 1.08, 1], 40, 12), CHEST, MAT.knit, stripes),
    hard(torus(0.062, 0.022, [0, 1.548, 0.006], [Math.PI / 2 - 0.08, 0, 0.0], [1, 1.04, 1], 40, 10), CHEST, MAT.knit, stripes),
    hard(new THREE.SphereGeometry(0.038, 16, 12).scale(1.1, 1, 0.8).translate(0.035, 1.49, 0.085), CHEST, MAT.knit, 0xcf9a26),
  ]
}

/** Boot laces criss-crossing the shin of each boot. */
function laces(): THREE.BufferGeometry[] {
  return LEGS.map((l) => {
    const x = l.side * 0.137
    const pts = [
      [x - 0.022, 0.2, -0.052], [x + 0.022, 0.175, -0.052], [x - 0.022, 0.15, -0.053], [x + 0.022, 0.125, -0.055],
      [x - 0.022, 0.108, -0.064], [x + 0.022, 0.108, -0.09], [x - 0.02, 0.105, -0.11],
    ].map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1)
    return hard(new THREE.TubeGeometry(curve, 48, 0.0045, 5), (_x, y) => [l.shin, l.foot, y < 0.11 ? 1 : 0], MAT.leather, 0xb5342a)
  })
}

/** Gauntlets: a flared leather cuff with sheepskin turned out at its mouth, so glove and sleeve never read as one. */
function gauntlets(): THREE.BufferGeometry[] {
  return ARMS.flatMap((a) => {
    const dir = new THREE.Vector3().subVectors(bind[a.hand]!, bind[a.fore]!)
    const length = dir.length()
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    const place = (g: THREE.BufferGeometry, t: number) => {
      const at = bind[a.fore]!.clone().addScaledVector(dir, t * length)
      return g.applyQuaternion(turn).translate(at.x, at.y, at.z)
    }
    return [
      hard(place(new THREE.CylinderGeometry(0.031, 0.049, 0.064, 28, 4, true), 0.875), a.fore, MAT.leather, 0xb07c40),
      hard(place(new THREE.TorusGeometry(0.047, 0.0095, 10, 28).rotateX(Math.PI / 2), 0.76), a.fore, MAT.hair, 0xeadfc4),
    ]
  })
}

export const gearParts = (): THREE.BufferGeometry[] => [...gauntlets(), ...hat(), ...goggles(), ...harness(), ...tails(), ...collar(), ...laces()]
