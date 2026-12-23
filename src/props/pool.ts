import * as THREE from 'three'

/** A densely packed InstancedMesh: `const h = pool.add(matrix)`, later `pool.remove(h)`. */
export interface Handle { pool: Pool; i: number }

export class Pool {
  readonly mesh: THREE.InstancedMesh
  readonly extra: THREE.InstancedBufferAttribute // tint rgb, brush time
  #owners: Handle[] = []

  constructor(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, cast: boolean) {
    const g = geometry.clone()
    this.extra = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    g.setAttribute('aExtra', this.extra)
    this.mesh = new THREE.InstancedMesh(g, material, capacity)
    this.mesh.name = name
    this.mesh.castShadow = cast
    this.mesh.receiveShadow = true
    // instances stream along the whole window, so one bounding sphere would be useless
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
  }

  /** Returns null when full. */
  add(m: THREE.Matrix4, tint?: THREE.Color): Handle | null {
    const i = this.mesh.count
    if (i >= this.mesh.instanceMatrix.count) return null
    const h = { pool: this, i }
    this.#owners[i] = h
    this.mesh.count++
    this.mesh.visible = true
    this.set(h, m)
    this.extra.setXYZW(i, tint?.r ?? 1, tint?.g ?? 1, tint?.b ?? 1, -10)
    this.extra.needsUpdate = true
    return h
  }

  set(h: Handle, m: THREE.Matrix4): void {
    this.mesh.setMatrixAt(h.i, m)
    this.mesh.instanceMatrix.needsUpdate = true
  }

  shake(h: Handle, time: number): void {
    this.extra.setW(h.i, time)
    this.extra.needsUpdate = true
  }

  remove(h: Handle): void {
    if (this.#owners[h.i] !== h) return
    const last = --this.mesh.count
    const moved = this.#owners[last]!
    if (moved !== h) {
      const a = this.mesh.instanceMatrix.array as Float32Array
      a.copyWithin(h.i * 16, last * 16, last * 16 + 16)
      const e = this.extra.array as Float32Array
      e.copyWithin(h.i * 4, last * 4, last * 4 + 4)
      moved.i = h.i
      this.#owners[h.i] = moved
      this.mesh.instanceMatrix.needsUpdate = true
      this.extra.needsUpdate = true
    }
    this.#owners.length = last
    this.mesh.visible = last > 0
  }

  clear(): void {
    this.#owners.length = 0
    this.mesh.count = 0
    this.mesh.visible = false
  }
}
