/** Seeded PRNG: `const r = rng(7); r()` gives 0..1. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Hash of two integers and a seed to 0..1. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** Smooth value noise, -1..1, C2 continuous. */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x)
  const a = hash2(i, 0, seed), b = hash2(i + 1, 0, seed)
  return (a + (b - a) * fade(x - i)) * 2 - 1
}
export function noise2(x: number, y: number, seed = 0): number {
  const i = Math.floor(x), j = Math.floor(y)
  const u = fade(x - i), v = fade(y - j)
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed)
  const c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent approach: `x = damp(x, target, 8, dt)`. */
export const damp = (x: number, target: number, rate: number, dt: number) =>
  target + (x - target) * Math.exp(-rate * dt)

/** Critically tunable spring for secondary motion: `s.step(target, stiffness, damping, dt)`. */
export class Spring {
  x = 0
  v = 0
  step(target: number, k: number, c: number, dt: number): number {
    const n = Math.max(1, Math.ceil(dt * 120))
    const h = dt / n
    for (let i = 0; i < n; i++) {
      this.v += (k * (target - this.x) - c * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
}
