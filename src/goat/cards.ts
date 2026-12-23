import * as THREE from 'three'
import { rng, smoothstep } from '../util/math.ts'
import { B } from './skeleton.ts'

/**
 * Loose locks of hair as tapered strips. They break up the shell fur's silhouette on the shaggy parts
 * and make the beard. All roots ride the same bones as the skin under them.
 */
const SEG = 3

interface Lock {
  root: THREE.Vector3; normal: THREE.Vector3; flow: THREE.Vector3; color: THREE.Color
  length: number; width: number; lift: number; droop: number
  /** skin indices and weights at parameter t along the lock */
  bind: (t: number) => [number[], number[]]
}

function build(locks: Lock[], r: () => number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], flo: number[] = [], fur: number[] = []
  const card: number[] = [], si: number[] = [], sw: number[] = [], index: number[] = []
  const p = new THREE.Vector3(), side = new THREE.Vector3()
  for (const lock of locks) {
    side.crossVectors(lock.normal, lock.flow).normalize()
    if (side.lengthSq() < 0.1) side.set(1, 0, 0)
    const rand = r(), base = pos.length / 3
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, l = lock.length
      p.copy(lock.root).addScaledVector(lock.normal, t * l * lock.lift).addScaledVector(lock.flow, t * l * (1 - lock.lift * 0.4))
      p.y -= t * t * l * lock.droop
      p.addScaledVector(side, Math.sin(t * 4.5 + rand * 40) * l * 0.09) // wavy, not straw
      const w = lock.width * (1 - 0.55 * t)
      const [bi, bw] = lock.bind(t)
      for (const v of [-1, 1]) {
        pos.push(p.x + side.x * w * v, p.y + side.y * w * v, p.z + side.z * w * v)
        nor.push(lock.normal.x, lock.normal.y, lock.normal.z)
        col.push(lock.color.r, lock.color.g, lock.color.b)
        flo.push(lock.flow.x, lock.flow.y, lock.flow.z)
        fur.push(l)
        card.push(t, v, rand)
        si.push(...bi)
        sw.push(...bw)
      }
      if (i < SEG) {
        const a = base + i * 2
        index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  const set = (name: string, data: number[], size: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, size))
  set('position', pos, 3); set('normal', nor, 3); set('color', col, 3); set('aFlow', flo, 3); set('aFur', fur, 1); set('aCard', card, 3)
  set('skinWeight', sw, 4)
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4))
  g.setIndex(index)
  return g
}

/** Locks grown from `skin` wherever its fur is long. */
export function coatCards(skin: THREE.BufferGeometry, count: number): THREE.BufferGeometry {
  const r = rng(9137)
  const a = skin.attributes, n = a['position']!.count
  const weights = new Float32Array(n)
  let total = 0
  for (let i = 0; i < n; i++) {
    const fur = a['aFur']!.getX(i)
    total += weights[i] = Math.pow(smoothstep(0.05, 0.13, fur), 1.5) + 0.04 * smoothstep(0.035, 0.05, fur)
  }
  const locks: Lock[] = []
  const step = total / count
  let acc = step * r()
  for (let i = 0; i < n; i++) {
    acc += weights[i]!
    while (acc >= step) {
      acc -= step
      const normal = new THREE.Vector3().fromBufferAttribute(a['normal']!, i)
      const flow = new THREE.Vector3().fromBufferAttribute(a['aFlow']!, i)
      flow.x += (r() - 0.5) * 0.35; flow.y += (r() - 0.5) * 0.35; flow.z += (r() - 0.5) * 0.35
      const fur = a['aFur']!.getX(i)
      const root = new THREE.Vector3().fromBufferAttribute(a['position']!, i).addScaledVector(normal, fur * 0.15)
      root.x += (r() - 0.5) * 0.02; root.y += (r() - 0.5) * 0.02; root.z += (r() - 0.5) * 0.02
      const bi = [0, 1, 2, 3].map((k) => a['skinIndex']!.getComponent(i, k))
      const bw = [0, 1, 2, 3].map((k) => a['skinWeight']!.getComponent(i, k))
      const color = new THREE.Color().fromBufferAttribute(a['color']!, i).multiplyScalar(0.85 + r() * 0.3)
      locks.push({
        root, normal, flow: flow.normalize(), color, length: fur * (0.85 + r() * 0.55), width: 0.012 + r() * 0.01,
        lift: 0.22 + r() * 0.22, droop: 0.24, bind: () => [bi, bw],
      })
    }
  }
  return build(locks, r)
}

/** The billy's beard: long locks under the chin, swinging on two bones; plus a forelock between the horns. */
export function beardCards(count: number): THREE.BufferGeometry {
  const r = rng(77)
  const locks: Lock[] = []
  const dark = new THREE.Color(0x5b3f28), light = new THREE.Color(0xc6a372)
  for (let i = 0; i < count; i++) {
    const x = (r() - 0.5) * 0.05, z = -0.985 + r() * 0.085
    const long = 0.13 + r() * 0.11 - Math.abs(z + 0.94) * 0.5
    const root = new THREE.Vector3(x, 1.182 + (z + 0.99) * 0.5, z)
    const normal = new THREE.Vector3(x * 8, -0.3, -0.9 + r() * 0.3).normalize()
    locks.push({
      root, normal, flow: new THREE.Vector3(x * 1.5, -1, 0.05 + r() * 0.2).normalize(),
      color: dark.clone().lerp(light, r() * r()), length: long, width: 0.008 + r() * 0.008, lift: 0.08 + r() * 0.1, droop: 0.05,
      bind: (t) => {
        const low = smoothstep(0.35, 0.85, t)
        return [[B.beard1, B.beard2, 0, 0], [1 - low, low, 0, 0]]
      },
    })
  }
  for (let i = 0; i < count / 3; i++) {
    const x = (r() - 0.5) * 0.085
    locks.push({
      root: new THREE.Vector3(x, 1.482 - Math.abs(x) * 0.3, -0.835 + r() * 0.07),
      normal: new THREE.Vector3(x * 4, 1, -0.2).normalize(),
      flow: new THREE.Vector3(x * 3, 0.1, -0.5 + r()).normalize(),
      color: dark.clone().lerp(light, r() * 0.5), length: 0.045 + r() * 0.05, width: 0.008, lift: 0.7, droop: 0.4,
      bind: () => [[B.head, 0, 0, 0], [1, 0, 0, 0]],
    })
  }
  return build(locks, r)
}
