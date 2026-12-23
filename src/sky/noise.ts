import * as THREE from 'three'
import { hash2 } from '../util/math.ts'

/** Tileable value-noise fbm in 0..1: four independent channels, sampled by the sky shaders as `texture2D(uNoise, uv)`. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let c = 0; c < 4; c++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, amp = 0.5
    for (let cells = 8; cells <= 128; cells *= 2) {
      const fx = (x / size) * cells, fy = (y / size) * cells, i = Math.floor(fx), j = Math.floor(fy)
      let tx = fx - i, ty = fy - j
      tx *= tx * (3 - 2 * tx); ty *= ty * (3 - 2 * ty)
      const h = (a: number, b: number) => hash2(a % cells, b % cells, c * 31 + cells)
      const top = h(i, j) + (h(i + 1, j) - h(i, j)) * tx
      const bot = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * tx
      v += (top + (bot - top) * ty) * amp
      amp *= 0.5
    }
    data[(y * size + x) * 4 + c] = Math.round(Math.min(Math.max((v / 0.97 - 0.5) * 1.6 + 0.5, 0), 1) * 255)
  }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
