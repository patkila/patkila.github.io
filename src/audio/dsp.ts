/** Pure sample-level building blocks. Everything here works without an AudioContext. */
export type Rand = () => number

/** Biquad filter: `f.set('bp', 800, 4, sr)` then `y = f.run(x)` per sample. bp has 0 dB peak gain. */
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; z1 = 0; z2 = 0
  set(type: 'lp' | 'hp' | 'bp', f: number, q: number, sr: number): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al
    const b0 = type === 'lp' ? (1 - c) / 2 : type === 'hp' ? (1 + c) / 2 : al
    const b1 = type === 'lp' ? 1 - c : type === 'hp' ? -(1 + c) : 0
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = (type === 'bp' ? -al : b0) / a0
    this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0
    return this
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1
    this.z1 = this.b1 * x - this.a1 * y + this.z2
    this.z2 = this.b2 * x - this.a2 * y
    return y
  }
}

export const bq = (type: 'lp' | 'hp' | 'bp', f: number, q: number, sr: number) => new Biquad().set(type, f, q, sr)

/** Fills a buffer of `dur` seconds from `fn(t)`, removes clicks at the end and normalises the peak to 1. */
export function render(sr: number, dur: number, fn: (t: number, i: number) => number): Float32Array<ArrayBuffer> {
  const n = Math.ceil(dur * sr), out = new Float32Array(n)
  let peak = 1e-6
  const tail = Math.min(n, Math.ceil(sr * 0.008))
  for (let i = 0; i < n; i++) {
    let v = fn(i / sr, i)
    if (i > n - tail) v *= (n - i) / tail
    out[i] = v
    peak = Math.max(peak, Math.abs(v))
  }
  for (let i = 0; i < n; i++) out[i]! /= peak
  return out
}

/** Attack-decay envelope: rises over `a` seconds, then falls with time constant `d`. 0 before t = 0. */
export const perc = (t: number, a: number, d: number) => (t < 0 ? 0 : t < a ? t / a : Math.exp(-(t - a) / d))

/** Piecewise linear lookup in [[x, ...values]] rows sorted by x; writes the values into `out`. */
export function keys(rows: number[][], x: number, out: number[]): number[] {
  let i = 0
  while (i < rows.length - 2 && x > rows[i + 1]![0]!) i++
  const a = rows[i]!, b = rows[i + 1] ?? a
  const k = Math.min(Math.max((x - a[0]!) / (b[0]! - a[0]! || 1), 0), 1)
  for (let j = 1; j < a.length; j++) out[j - 1] = a[j]! + (b[j]! - a[j]!) * k
  return out
}

/** Plucked string (Karplus-Strong), used for the zither. */
export function pluck(sr: number, hz: number, dur: number, rand: Rand): Float32Array<ArrayBuffer> {
  const period = sr / hz - 0.5, len = Math.floor(period), frac = period - len
  const line = new Float32Array(len)
  const lp = bq('lp', Math.min(hz * 9, 7000), 0.7, sr)
  for (let i = 0; i < len; i++) line[i] = lp.run(rand() * 2 - 1)
  let at = 0, prev = 0, ap = 0
  const c = (1 - frac) / (1 + frac)
  const loss = Math.pow(0.001, 1 / (hz * dur * 1.3))
  return render(sr, dur, () => {
    const x = line[at]!
    const avg = (x + prev) * 0.5 * loss
    prev = x
    // allpass keeps the pitch true despite the integer delay line
    const y = c * avg + ap
    ap = avg - c * y
    line[at] = y
    at = (at + 1) % len
    return x
  })
}
