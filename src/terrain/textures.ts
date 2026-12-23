import * as THREE from 'three'
import { hash2 } from '../util/math.ts'

/** Tiling noise textures for the terrain shader. Mipmaps do the distance fade, so nothing shimmers. */

const fade = (t: number) => t * t * (3 - 2 * t)

/** Value noise periodic in px by py cells, 0..1. x,y are 0..1 across the tile. */
function pnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = x * px, fy = y * py
  const i = Math.floor(fx), j = Math.floor(fy)
  const u = fade(fx - i), v = fade(fy - j)
  const i0 = ((i % px) + px) % px, j0 = ((j % py) + py) % py
  const i1 = (i0 + 1) % px, j1 = (j0 + 1) % py
  const a = hash2(i0, j0, seed), b = hash2(i1, j0, seed), c = hash2(i0, j1, seed), d = hash2(i1, j1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function fbm(x: number, y: number, px: number, py: number, seed: number, oct: number): number {
  let sum = 0, amp = 0.5, norm = 0
  for (let o = 0; o < oct; o++) {
    sum += amp * pnoise(x, y, px << o, py << o, seed + o * 17)
    norm += amp
    amp *= 0.5
  }
  return sum / norm
}

/** Periodic Worley: distances to the nearest and second nearest of n by n jittered points, in cells,
 *  and a soft minimum that has no creases, for surfaces that must not look faceted. */
function worley(x: number, y: number, n: number, seed: number): [number, number, number] {
  const fx = x * n, fy = y * n, i = Math.floor(fx), j = Math.floor(fy)
  let a = 9, b = 9, soft = 0
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = (((i + di) % n) + n) % n, cj = (((j + dj) % n) + n) % n
    const dx = i + di + hash2(ci, cj, seed) - fx, dy = j + dj + hash2(ci, cj, seed + 1) - fy
    const d = Math.hypot(dx, dy)
    soft += Math.exp(-40 * d)
    if (d < a) { b = a; a = d }
    else if (d < b) b = d
  }
  return [a, b, Math.max(0, -Math.log(soft) / 40)]
}

function texture(size: number, fill: (x: number, y: number, px: Float32Array) => void): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4), px = new Float32Array(4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    fill(i / size, j / size, px)
    for (let c = 0; c < 4; c++) data[(j * size + i) * 4 + c] = Math.max(0, Math.min(255, Math.round(px[c]! * 255)))
  }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Heights to two slope channels, 0.5 = flat. */
function slopes(size: number, h: (x: number, y: number) => number, gain: number) {
  const grid = new Float32Array(size * size)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) grid[j * size + i] = h(i / size, j / size)
  const at = (i: number, j: number) => grid[((j + size) % size) * size + ((i + size) % size)]!
  return (x: number, y: number): [number, number] => {
    const i = Math.round(x * size), j = Math.round(y * size)
    return [0.5 + (at(i + 1, j) - at(i - 1, j)) * gain, 0.5 + (at(i, j + 1) - at(i, j - 1)) * gain]
  }
}

export interface Textures { snow: THREE.DataTexture; noise: THREE.DataTexture; ice: THREE.DataTexture }

export function createTextures(): Textures {
  const N = 512
  // wind-carved ridges: long in x, sharp crests, warped so they never read as stripes
  const sastrugi = slopes(N, (x, y) => {
    const wx = x + (fbm(x, y, 4, 4, 3, 3) - 0.5) * 0.16, wy = y + (fbm(x, y, 4, 4, 9, 3) - 0.5) * 0.12
    const crest = 1 - Math.abs(pnoise(wx, wy, 5, 18, 21) * 2 - 1)
    const fine = 1 - Math.abs(pnoise(wx, wy, 11, 43, 23) * 2 - 1)
    const patch = fbm(x, y, 3, 3, 31, 3)
    return (crest ** 3 + 0.35 * fine ** 2) * Math.max(0, patch * 2.2 - 0.6) + 0.35 * fbm(x, y, 6, 6, 41, 3)
  }, 4.5)
  const grain = slopes(N, (x, y) => fbm(x, y, 48, 48, 51, 3), 2.2)
  const snow = texture(N, (x, y, p) => {
    ;[p[0], p[1]] = sastrugi(x, y)
    ;[p[2], p[3]] = grain(x, y)
  })
  const noise = texture(256, (x, y, p) => {
    p[0] = (fbm(x, y, 4, 4, 61, 5) - 0.5) * 1.7 + 0.5
    p[1] = (fbm(x, y, 8, 8, 67, 4) - 0.5) * 1.7 + 0.5
    p[2] = 1 - Math.abs(fbm(x, y, 6, 6, 71, 4) * 2 - 1) * 2.2
    p[3] = (fbm(x + (fbm(x, y, 4, 4, 5, 3) - 0.5) * 0.1, y, 3, 28, 73, 3) - 0.5) * 2 + 0.5
  })
  // scalloped bowls with crisp rims, as melt water carves them
  const scallop = slopes(N, (x, y) => {
    const wx = x + (fbm(x, y, 5, 5, 81, 4) - 0.5) * 0.13, wy = y + (fbm(x, y, 5, 5, 83, 4) - 0.5) * 0.13
    const a = worley(wx, wy, 7, 85)[2]
    const c = worley(wx, wy, 17, 87)[2]
    return Math.min(a, 1) ** 2 + 0.07 * Math.min(c, 1) ** 2
  }, 7)
  const ice = texture(N, (x, y, p) => {
    ;[p[0], p[1]] = scallop(x, y)
    const wx = x + (fbm(x, y, 7, 7, 91, 4) - 0.5) * 0.14, wy = y + (fbm(x, y, 7, 7, 93, 4) - 0.5) * 0.14
    const [a, b] = worley(wx, wy, 5, 95)
    const [c, d] = worley(wx, wy, 11, 97)
    const big = Math.max(0, 1 - (b - a) / 0.045) * Math.max(0, fbm(x, y, 4, 4, 99, 2) * 3 - 0.9)
    const small = Math.max(0, 1 - (d - c) / 0.05) * Math.max(0, fbm(x, y, 6, 6, 101, 2) * 3 - 1.4)
    p[2] = Math.min(1, big + small * 0.6)
    const [e] = worley(x, y, 34, 103)
    const [f] = worley(x, y, 71, 105)
    const clump = Math.max(0, fbm(x, y, 5, 5, 107, 3) * 3 - 1.2)
    p[3] = Math.min(1, (Math.max(0, 1 - e / 0.22) + 0.7 * Math.max(0, 1 - f / 0.25)) * clump)
  })
  return { snow, noise, ice }
}
