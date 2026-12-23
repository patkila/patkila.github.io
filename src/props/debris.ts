import * as THREE from 'three'
import type { Obstacle } from '../contract.ts'
import { clamp } from '../util/math.ts'
import { createContact, type Track } from '../track.ts'
import { ball, box, M, merge, rod } from './geo.ts'
import * as models from './models.ts'
import { Puffs } from './puffs.ts'

/**
 * Everything that flies after a smash: tumbling chunks, powder, and whole cows and skiers.
 * `debris.smash(obstacle, vel, tint, ram)` then `debris.update(dt)`. Positions are relative to `group`.
 * `onFlight` hears every airborne cow and skier once per update, for chain reactions.
 */
type Shape = 'plank' | 'straw' | 'snow' | 'shard' | 'stick' | 'hat'
const CAP: Record<Shape, number> = { plank: 70, straw: 160, snow: 80, shard: 90, stick: 50, hat: 8 }
const LIFE = 3.2
const FLY_LIFE = 4.5
const G = 16 // heavier than real, reads better at speed

interface Bit {
  p: THREE.Vector3; v: THREE.Vector3; axis: THREE.Vector3; spin: number; q: THREE.Quaternion
  scale: THREE.Vector3; age: number; life: number; floor: THREE.Vector3; n: THREE.Vector3; rest: number
}
interface Flock { mesh: THREE.InstancedMesh; bits: Bit[]; next: number }
interface Flyer extends Bit { s: number; mesh: THREE.InstancedMesh; bell: THREE.InstancedMesh | null; chains: boolean }

const bit = (): Bit => ({
  p: new THREE.Vector3(), v: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), spin: 0, q: new THREE.Quaternion(),
  scale: new THREE.Vector3(1, 1, 1), age: 99, life: LIFE, floor: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), rest: 0.1,
})

const m4 = new THREE.Matrix4(), dq = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3()
const sc = new THREE.Vector3(), col = new THREE.Color(), zero = new THREE.Matrix4().makeScale(0, 0, 0)
const contact = createContact()
const pivotM = new THREE.Matrix4(), bellM = new THREE.Matrix4(), bellE = new THREE.Euler()
const fwd = new THREE.Vector3(), side = new THREE.Vector3(), world = new THREE.Vector3()
// a touch darker and bluer than the ground, or powder vanishes against it
const WHITE = new THREE.Color(0xb4c8ea)
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)

export class Debris {
  readonly group = new THREE.Group()
  readonly puffs = new Puffs()
  /** pos is in world space, vel is the flyer's own vector: copy what you keep. */
  onFlight: ((pos: THREE.Vector3, vel: THREE.Vector3, s: number) => void) | null = null
  #track: Track
  #flocks = new Map<Shape, Flock>()
  #flyers: Record<'cow' | 'skier', Flyer[]>
  #flyNext = 0
  playerSpeed = 0

  constructor(track: Track, material: THREE.Material) {
    this.#track = track
    const shapes: Record<Shape, THREE.BufferGeometry> = {
      plank: box([0, 0, 0], [1, 0.11, 0.05], 0xffffff, M.wood),
      straw: rod([-0.25, 0, 0], [0.25, 0.02, 0], 0.013, 0.008, 0xffffff, M.straw, 4),
      snow: ball([0, 0, 0], 1, 0xffffff, M.snow, 10),
      shard: rod([0, -0.5, 0], [0, 0.5, 0], 0.22, 0.01, 0xffffff, M.ice, 5),
      stick: rod([-0.6, 0, 0], [0.6, 0, 0], 0.028, 0.028, 0xffffff, M.paint, 6),
      hat: merge([rod([0, -0.02, 0], [0, 0.02, 0], 0.27, 0.27, 0x1c1b22, M.paint, 18), rod([0, 0, 0], [0, 0.32, 0], 0.17, 0.185, 0x1c1b22, M.paint, 16), rod([0, 0.04, 0], [0, 0.1, 0], 0.178, 0.18, 0xb8242e, M.paint, 16)]),
    }
    for (const [name, geometry] of Object.entries(shapes) as Array<[Shape, THREE.BufferGeometry]>) {
      const mesh = new THREE.InstancedMesh(geometry, material, CAP[name])
      for (let i = 0; i < CAP[name]; i++) {
        mesh.setMatrixAt(i, zero)
        mesh.setColorAt(i, WHITE)
      }
      mesh.castShadow = true
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.name = `props-debris-${name}`
      this.group.add(mesh)
      this.#flocks.set(name, { mesh, bits: Array.from({ length: CAP[name] }, bit), next: 0 })
    }
    const instanced = (name: string, geometry: THREE.BufferGeometry) => {
      geometry.setAttribute('aExtra', new THREE.InstancedBufferAttribute(new Float32Array(4 * 4), 4))
      const mesh = new THREE.InstancedMesh(geometry, material, 4)
      mesh.name = name
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.visible = false
      for (let i = 0; i < 4; i++) mesh.setMatrixAt(i, zero)
      this.group.add(mesh)
      return mesh
    }
    const flyers = (mesh: THREE.InstancedMesh, bell: THREE.InstancedMesh | null): Flyer[] =>
      Array.from({ length: 4 }, () => ({ ...bit(), s: 0, mesh, bell, chains: false }))
    this.#flyers = {
      cow: flyers(instanced('props-flying-cow', models.cow(true)), instanced('props-flying-bell', models.cowBell())),
      skier: flyers(instanced('props-flying-skier', models.skier(true)), null),
    }
    this.group.add(this.puffs.points)
  }

  /** tint colours the launched skier's jacket. ram: a headbutt, so cows and skiers fly 2.5 times as far. chains: they take others with them. */
  smash(o: Obstacle, vel: THREE.Vector3, tint: THREE.Color, ram: boolean, chains = ram): void {
    const at = a.subVectors(o.pos, this.group.position).addScaledVector(o.up, o.height * 0.5).clone()
    // everything leaves forwards and to both sides, so nothing lingers between the camera and the goat
    fwd.copy(vel).addScaledVector(o.up, -vel.dot(o.up))
    if (fwd.lengthSq() < 1) fwd.set(0, 0, -1)
    fwd.normalize()
    side.crossVectors(fwd, o.up).normalize()
    const chunks = (shape: Shape, n: number, colors: number[], size: [number, number, number], spread: number, lift: number) => {
      const f = this.#flocks.get(shape)!
      for (let k = 0; k < n; k++) {
        const i = f.next
        f.next = (i + 1) % f.bits.length
        const x = f.bits[i]!
        const lr = k & 1 ? 1 : -1
        x.p.copy(at).addScaledVector(side, lr * rand(0.3, 1) * Math.max(o.radius, 0.6)).addScaledVector(fwd, rand(0, 1))
        x.p.y += rand(-0.45, 0.45) * o.height
        // faster than the goat, or he runs straight into his own wreckage
        x.v.copy(vel).multiplyScalar(rand(1.1, 1.5)).addScaledVector(side, lr * rand(spread, spread * 2.5))
        x.v.addScaledVector(o.up, rand(lift * 0.4, lift))
        x.axis.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize()
        x.spin = rand(4, 16)
        x.q.setFromAxisAngle(x.axis, rand(0, 6))
        const v = rand(0.6, 1.3)
        x.scale.set(size[0] * v, size[1] * v, size[2] * v)
        x.rest = shape === 'snow' ? size[1] * v * 0.8 : shape === 'hat' ? 0.05 : 0.04
        x.age = 0
        x.life = LIFE * rand(0.8, 1.15)
        x.floor.subVectors(o.pos, this.group.position)
        x.n.copy(o.up)
        f.mesh.setColorAt(i, col.set(colors[k % colors.length]!))
      }
      f.mesh.instanceColor!.needsUpdate = true
      f.mesh.visible = true
    }
    const powder = (n: number, spread: number, size: number, color = WHITE) => {
      for (const lr of [-1, 1]) {
        this.puffs.burst(
          world.copy(at).addScaledVector(side, lr * 0.8).addScaledVector(fwd, 0.6),
          b.copy(vel).multiplyScalar(0.8).addScaledVector(side, lr * 7), Math.round(n * 0.8), spread, size, color,
        )
      }
    }

    switch (o.kind) {
      case 'fence':
        chunks('plank', 18, [0xa8794a, 0x7c5634, 0x56381f], [1.3, 1.5, 2.6], 4, 8)
        powder(18, 1, 0.5)
        break
      case 'hay':
        chunks('straw', 40, [0xe6c35a, 0xc29a3f, 0xf0d680], [1.2, 2.2, 2.2], 5, 9)
        powder(30, 0.9, 0.4, col.set(0xd9b454).clone())
        break
      case 'snowman':
        chunks('snow', 20, [0xf4f8ff, 0xd4e0f4], [0.2, 0.2, 0.2], 5, 9)
        chunks('hat', 1, [0xffffff], [1.5, 1.5, 1.5], 2, 12)
        chunks('stick', 2, [0x3d2718], [0.5, 0.9, 0.9], 4, 9)
        chunks('shard', 1, [0xf07a18], [0.3, 0.3, 0.3], 4, 9)
        powder(45, 1.2, 0.7)
        break
      case 'icicle':
        chunks('shard', 28, [0x7fe4ff, 0xc8f4ff, 0x3fb7d6], [0.75, 0.8, 0.75], 6, 8)
        powder(25, 0.9, 0.35, col.set(0xbfefff).clone())
        break
      case 'sign':
        chunks('plank', 11, [0xd9a441, 0xc23a30, 0x4a3020], [0.7, 2.2, 2], 4, 9)
        powder(10, 0.6, 0.4)
        break
      case 'gate':
        chunks('stick', o.height > 3 ? 4 : 9, [0xe02a34, 0xf4f4f4], [0.65, 2, 2], 4, 9)
        if (o.height > 3) chunks('plank', 14, [0x6b4a2e, 0xb3242c], [1.6, 1.8, 3], 4, 9)
        powder(14, 0.8, 0.5)
        break
      case 'cow':
        this.#launch('cow', o, vel, tint, at, ram, chains)
        powder(40, 1.2, 0.8)
        break
      case 'skier':
        this.#launch('skier', o, vel, tint, at, ram, chains)
        chunks('stick', 2, [0xd8323c], [1.3, 1, 4], 5, 10)
        chunks('stick', 2, [0xb8c0cc], [1, 0.5, 0.5], 5, 10)
        chunks('snow', 6, [0xf4f8ff], [0.1, 0.1, 0.1], 4, 7)
        powder(30, 1, 0.6)
        break
      case 'pine':
      case 'hut':
        chunks('plank', 14, [0x5a3a24, 0x3d2718, 0x8a6440], [0.35, 0.8, 1], 3, 8) // bark and splinters
        chunks('straw', 50, [0x2f5a30, 0x1f4226, 0x4c7a3a], [0.35, 0.9, 0.9], 3, 9) // needles
        chunks('snow', 14, [0xf4f8ff, 0xd4e0f4], [0.06, 0.06, 0.06], 3, 8)
        powder(30, 1.2, 0.6)
        break
      default:
        powder(30, 1.2, 0.8)
    }
  }

  #launch(kind: 'cow' | 'skier', o: Obstacle, vel: THREE.Vector3, tint: THREE.Color, at: THREE.Vector3, ram: boolean, chains: boolean): void {
    const list = this.#flyers[kind]
    const i = this.#flyNext++ % list.length
    const f = list[i]!
    f.p.copy(at)
    f.v.copy(vel).multiplyScalar(1.25)
    // sim already sends a faster vel on a headbutt; the extra air time makes up the rest of 2.5 times the distance
    const hang = ram ? clamp(2.5 / Math.max(vel.length() / Math.max(this.playerSpeed, 8), 1), 1, 1.8) : 1
    f.v.addScaledVector(o.up, rand(11, 14) * hang)
    f.v.addScaledVector(side, rand(-4, 4))
    // mostly a flat turn with a bit of tumble, so the legs and face stay readable
    f.axis.set(rand(-0.45, 0.45), Math.random() < 0.5 ? -1 : 1, rand(-0.45, 0.45)).normalize()
    f.spin = rand(3.5, 5.5) * (ram ? 1.9 : 1)
    f.q.identity()
    f.scale.set(1, 1, 1)
    f.age = 0
    f.life = FLY_LIFE
    f.s = o.s
    f.chains = chains
    f.rest = 0.7
    const extra = f.mesh.geometry.attributes['aExtra'] as THREE.InstancedBufferAttribute
    extra.setXYZW(i, tint.r, tint.g, tint.b, -10)
    extra.needsUpdate = true
    f.mesh.visible = true
    if (f.bell) f.bell.visible = true
  }

  /** Integrates one bit; writes its matrix. Flyers pivot about their middle. */
  #step(x: Bit, dt: number, mesh: THREE.InstancedMesh, i: number, pivot: number): void {
    x.v.y -= G * dt
    x.p.addScaledVector(x.v, dt)
    const h = sc.subVectors(x.p, x.floor).dot(x.n) - x.rest
    if (h < 0) {
      x.p.addScaledVector(x.n, -h)
      const vn = x.v.dot(x.n)
      if (vn < 0) x.v.addScaledVector(x.n, -1.45 * vn).multiplyScalar(0.7)
      x.spin *= 0.65
      if (vn < -5 && pivot) this.puffs.burst(x.p, x.n, 16, 1, 0.8, WHITE)
    }
    x.q.premultiply(dq.setFromAxisAngle(x.axis, x.spin * dt))
    const fade = Math.min(1, (x.life - x.age) * 2)
    m4.compose(x.p, x.q, sc.copy(x.scale).multiplyScalar(fade))
    if (pivot) m4.multiply(pivotM.makeTranslation(0, -pivot, 0))
    mesh.setMatrixAt(i, m4)
  }

  update(dt: number): void {
    for (const f of this.#flocks.values()) {
      if (!f.mesh.visible) continue
      let any = false
      for (let i = 0; i < f.bits.length; i++) {
        const x = f.bits[i]!
        if (x.age >= x.life) continue
        x.age += dt
        if (x.age >= x.life) f.mesh.setMatrixAt(i, zero)
        else {
          this.#step(x, dt, f.mesh, i, 0)
          any = true
        }
      }
      f.mesh.instanceMatrix.needsUpdate = true
      f.mesh.visible = any
    }
    for (const kind of ['cow', 'skier'] as const) {
      const list = this.#flyers[kind]
      const mesh = list[0]!.mesh
      if (!mesh.visible) continue
      let any = false
      for (let i = 0; i < list.length; i++) {
        const f = list[i]!
        if (f.age >= f.life) continue
        f.age += dt
        if (f.age >= f.life) {
          mesh.setMatrixAt(i, zero)
          f.bell?.setMatrixAt(i, zero)
          continue
        }
        // the real track under a long flight, not a flat plane
        this.#track.project(a.addVectors(f.p, this.group.position), f.s, contact)
        f.s = contact.s
        f.floor.subVectors(contact.point, this.group.position)
        f.n.copy(contact.normal)
        this.#step(f, dt, mesh, i, kind === 'cow' ? 1 : 0.95)
        if (f.bell) {
          // m4 still holds the cow's matrix
          bellM.makeRotationFromEuler(bellE.set(Math.sin(f.age * 13) * 1.1, 0, Math.cos(f.age * 9) * 0.7)).setPosition(...models.BELL)
          f.bell.setMatrixAt(i, m4.multiply(bellM))
        }
        if (f.chains) this.onFlight?.(a.addVectors(f.p, this.group.position), f.v, f.s)
        any = true
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.visible = any
      const bell = list[0]!.bell
      if (bell) {
        bell.instanceMatrix.needsUpdate = true
        bell.visible = any
      }
    }
    this.puffs.update(dt)
  }

  clear(): void {
    for (const f of this.#flocks.values()) {
      f.mesh.visible = false
      for (let i = 0; i < f.bits.length; i++) {
        f.bits[i]!.age = 99
        f.mesh.setMatrixAt(i, zero)
      }
    }
    for (const list of Object.values(this.#flyers)) {
      list[0]!.mesh.visible = false
      if (list[0]!.bell) list[0]!.bell.visible = false
      list.forEach((f, i) => {
        f.age = 99
        f.mesh.setMatrixAt(i, zero)
        f.bell?.setMatrixAt(i, zero)
      })
    }
    this.puffs.clear()
  }
}


