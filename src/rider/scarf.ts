import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { MAT, riderMaterial } from './material.ts'
import { CHEST, HEAD, NECK, PELVIS, type Pose } from './skeleton.ts'

/**
 * The two loose ends of the scarf: verlet strips trailing in the wind, simulated around their
 * anchor so speed and world position do not matter. `update(dt, pose, joints)` once per frame.
 */

const TAILS = [
  { x: -0.075, z: 0.09, length: 0.88, width: 0.092 },
  { x: 0.06, z: 0.095, length: 0.56, width: 0.082 },
]
const ROWS = 15, COLS = 5
const COLOURS = [0xcf9a26, 0x24462f, 0xa62a20]

export function createScarf(game: Game, snow: { value: number }) {
  const n = ROWS * TAILS.length * COLS
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), colour = new Float32Array(n * 3)
  const rest = new Float32Array(n * 3), restN = new Float32Array(n * 3), mat = new Float32Array(n).fill(MAT.knit)
  const index: number[] = []
  const c = new THREE.Color()
  TAILS.forEach((tail, t) => {
    for (let r = 0; r < ROWS; r++) {
      const along = (r / (ROWS - 1)) * tail.length
      // broad mustard with paired green and red bars near the end, dark fringe row last
      const fromEnd = ROWS - 1 - r
      c.setHex(COLOURS[fromEnd === 0 ? 1 : fromEnd === 2 || r === 3 ? 1 : fromEnd === 4 || r === 5 ? 2 : 0]!)
      for (let k = 0; k < COLS; k++) {
        const v = (t * ROWS + r) * COLS + k, phi = (k / (COLS - 1) - 0.5) * 1.5
        c.toArray(colour, v * 3)
        rest.set([Math.cos(phi) * 0.05, 10 + along, Math.sin(phi) * 0.05], v * 3)
        restN.set([0, 0, 1], v * 3)
        if (r + 1 < ROWS && k + 1 < COLS) index.push(v, v + COLS, v + 1, v + 1, v + COLS, v + COLS + 1)
      }
    }
  })
  const g = new THREE.BufferGeometry()
  const dynamic = (a: Float32Array) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', dynamic(position))
  g.setAttribute('normal', dynamic(normal))
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3))
  g.setAttribute('rest', new THREE.BufferAttribute(rest, 3))
  g.setAttribute('restN', new THREE.BufferAttribute(restN, 3))
  g.setAttribute('mat', new THREE.BufferAttribute(mat, 1))
  g.setIndex(index)
  const mesh = new THREE.Mesh(g, riderMaterial(game.env, snow, THREE.DoubleSide))
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true

  const v = () => new THREE.Vector3()
  // particle positions are offsets from the chest joint
  const pts = TAILS.map(() => Array.from({ length: ROWS }, v)), old = TAILS.map(() => Array.from({ length: ROWS }, v))
  const prevAnchor = v(), anchorVel = v(), air = v(), a = v(), b = v(), side = v(), tan = v(), nrm = v(), right = v(), back = v()
  const lo = v(), hi = v(), headC = v(), seatPos = v(), seatUp = v(), was = v()
  const q = new THREE.Quaternion()
  let fresh = true, time = 0

  function root(t: number, pose: Pose, joints: THREE.Vector3[], out: THREE.Vector3): THREE.Vector3 {
    return out.set(TAILS[t]!.x, 0.27, TAILS[t]!.z).applyQuaternion(pose.q[CHEST]!).add(joints[CHEST]!)
  }

  /** Pushes p (offset from the anchor) out of a capsule. */
  function capsule(p: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
    a.subVectors(to, from)
    const t = THREE.MathUtils.clamp(b.subVectors(p, from).dot(a) / (a.lengthSq() || 1), 0, 1)
    b.subVectors(p, from).addScaledVector(a, -t)
    const d = b.length()
    if (d >= radius) return
    // a particle that tunnelled inside leaves through the back
    if (b.dot(back) < 0) b.addScaledVector(back, -2 * b.dot(back))
    p.addScaledVector(b.normalize(), radius - d)
  }

  function update(dt: number, pose: Pose, joints: THREE.Vector3[]): void {
    time += dt
    const anchor = joints[CHEST]!
    mesh.position.copy(anchor)
    back.set(0, 0, 1).applyQuaternion(pose.q[CHEST]!)
    right.set(1, 0, 0).applyQuaternion(pose.q[CHEST]!)
    if (fresh || anchor.distanceToSquared(prevAnchor) > 25) {
      anchorVel.set(0, 0, 0)
      TAILS.forEach((tail, t) => {
        root(t, pose, joints, a).sub(anchor)
        pts[t]!.forEach((p, r) => {
          p.copy(a).addScaledVector(back, (r / (ROWS - 1)) * tail.length * 0.8)
          p.y -= (r / (ROWS - 1)) * tail.length * 0.5
          old[t]![r]!.copy(p)
        })
      })
      fresh = false
    } else if (dt > 1e-5) {
      a.subVectors(anchor, prevAnchor).divideScalar(dt).clampLength(0, 45)
      anchorVel.lerp(a, 1 - Math.exp(-15 * dt))
    }
    prevAnchor.copy(anchor)
    air.copy(game.env.wind.value).sub(anchorVel)
    const gust = Math.min(air.length(), 30)

    lo.subVectors(joints[PELVIS]!, anchor)
    hi.subVectors(joints[NECK]!, anchor)
    headC.set(0, 0.09, 0).applyQuaternion(pose.q[HEAD]!).add(joints[HEAD]!).sub(anchor)
    const seat = game.mounts?.seat
    if (seat) {
      seat.getWorldPosition(seatPos).sub(anchor)
      seatUp.set(0, 1, 0).applyQuaternion(seat.getWorldQuaternion(q))
    }

    const steps = Math.min(Math.ceil(dt * 90), 6)
    const h = steps ? Math.min(dt, 0.066) / steps : 0
    const drag = 1 - Math.exp(-2.4 * h)
    for (let s = 0; s < steps; s++) {
      TAILS.forEach((tail, t) => {
        const p = pts[t]!, o = old[t]!, seg = tail.length / (ROWS - 1)
        root(t, pose, joints, p[0]!).sub(anchor)
        for (let r = 1; r < ROWS; r++) {
          a.subVectors(p[r]!, o[r]!).divideScalar(h)
          a.lerp(air, drag)
          a.y -= 9.8 * h
          const wave = time * (13 + t * 2.3) - r * 0.85
          // each end drifts to its own side so his back stays visible to the chase camera
          a.addScaledVector(right, (Math.sin(wave + t * 2) * 1.1 + Math.sign(tail.x) * 0.3) * gust * h)
          a.y += Math.sin(wave * 1.31 + t) * gust * 0.9 * h
          o[r]!.copy(p[r]!)
          p[r]!.addScaledVector(a, h)
        }
        for (let it = 0; it < 2; it++) {
          for (let r = 1; r < ROWS; r++) {
            const q0 = p[r - 1]!, q1 = p[r]!
            was.copy(q1)
            a.subVectors(q1, q0)
            q1.copy(q0).addScaledVector(a.normalize(), seg)
            if (r > 1) {
              capsule(q1, lo, hi, 0.185)
              capsule(q1, headC, headC, 0.17)
              if (seat && q1.distanceToSquared(seatPos) < 0.8) {
                const under = b.subVectors(q1, seatPos).dot(seatUp) - 0.04
                if (under < 0) q1.addScaledVector(seatUp, -under)
              }
            }
            // follow-the-leader gains energy unless the pull is taken back out of the parent's velocity
            o[r - 1]!.addScaledVector(was.subVectors(q1, was), 0.9)
          }
        }
      })
    }

    TAILS.forEach((tail, t) => {
      const p = pts[t]!
      root(t, pose, joints, p[0]!).sub(anchor)
      side.copy(right)
      for (let r = 0; r < ROWS; r++) {
        tan.subVectors(p[Math.min(r + 1, ROWS - 1)]!, p[Math.max(r - 1, 0)]!).normalize()
        side.addScaledVector(tan, -side.dot(tan)).normalize()
        nrm.crossVectors(tan, side)
        const w = tail.width * (r === 0 ? 0.6 : r === ROWS - 1 ? 1.08 : 1)
        for (let k = 0; k < COLS; k++) {
          const u = k / (COLS - 1) - 0.5
          const v3 = ((t * ROWS + r) * COLS + k) * 3
          // slight cup and twist so it reads as thick wool, not a ribbon of paper
          a.copy(p[r]!).addScaledVector(side, u * w).addScaledVector(nrm, (0.25 - u * u) * 0.05 + u * Math.sin(r * 0.7 + time * 6 + t) * 0.03)
          a.toArray(position, v3)
          b.copy(nrm).addScaledVector(side, u * 0.8).normalize().toArray(normal, v3)
        }
      }
    })
    g.getAttribute('position').needsUpdate = true
    g.getAttribute('normal').needsUpdate = true
  }

  return { mesh, update, reset: () => { fresh = true; time = 0 } }
}
