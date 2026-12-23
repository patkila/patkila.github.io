/** Ears by numbers: level, brightness, length, and pitch / tremolo / formants for the voices. */
export const db = (x: number) => (20 * Math.log10(x + 1e-9)).toFixed(1)

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a), j = i + k + len / 2
      const x = re[j]! * c - im[j]! * s, y = re[j]! * s + im[j]! * c
      re[j] = re[i + k]! - x; im[j] = im[i + k]! - y
      re[i + k]! += x; im[i + k]! += y
    }
  }
}

/** peak and RMS in dBFS (RMS over the audible part), spectral centroid in Hz, audible duration in s. */
export function stats(ch: Float32Array[], sr: number) {
  const n = ch[0]!.length
  let peak = 0, first = -1, last = 0
  for (const c of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(c[i]!))
  for (let i = 0; i < n; i++) if (ch.some((c) => Math.abs(c[i]!) > peak * 0.01)) { if (first < 0) first = i; last = i }
  let sum = 0
  for (const c of ch) for (let i = Math.max(first, 0); i <= last; i++) sum += c[i]! ** 2
  const rms = Math.sqrt(sum / (ch.length * (last - Math.max(first, 0) + 1)))
  const N = 4096
  let num = 0, den = 0
  for (let at = Math.max(first, 0); at < last; at += N) {
    const re = new Float64Array(N), im = new Float64Array(N)
    for (let i = 0; i < N && at + i < n; i++) re[i] = ch[0]![at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
    fft(re, im)
    for (let k = 1; k < N / 2; k++) { const p = re[k]! ** 2 + im[k]! ** 2; num += p * ((k * sr) / N); den += p }
  }
  return { peak, rms, centroid: num / (den || 1), dur: (last - Math.max(first, 0)) / sr }
}

export function line(name: string, ch: Float32Array[], sr: number): string {
  const s = stats(ch, sr)
  return `${name.padEnd(18)} peak ${s.peak.toFixed(3)} (${db(s.peak)} dB)  rms ${db(s.rms).padStart(6)} dB  centroid ${s.centroid.toFixed(0).padStart(5)} Hz  dur ${s.dur.toFixed(2)} s`
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0

/** f0 by autocorrelation, tremolo from the envelope spectrum, formants from an LPC fit. */
export function voiceReport(x: Float32Array, sr: number): string {
  // fundamental: normalised autocorrelation over 40 ms frames, 70..900 Hz
  const f0: number[] = [], W = Math.floor(sr * 0.04)
  for (let at = Math.floor(x.length * 0.15); at + W * 2 < x.length * 0.9; at += W / 2) {
    const r: number[] = []
    let best = 0
    for (let lag = Math.floor(sr / 900); lag <= sr / 70; lag++) {
      let s = 0, a = 0, b = 0
      for (let i = 0; i < W; i += 2) { const p = x[at + i]!, q = x[at + i + lag]!; s += p * q; a += p * p; b += q * q }
      r[lag] = s / (Math.sqrt(a * b) || 1)
      best = Math.max(best, r[lag]!)
    }
    // the shortest lag that is nearly as good as the best: avoids reporting an octave down
    const lag = r.findIndex((v, i) => v > best * 0.9 && v >= (r[i + 1] ?? -1) && v >= (r[i - 1] ?? -1))
    if (lag > 0 && best > 0.4) f0.push(sr / lag)
  }
  // tremolo: strongest 4..20 Hz component of the loudness envelope
  const hop = Math.floor(sr / 200), env: number[] = []
  for (let at = Math.floor(x.length * 0.15); at + hop * 2 < x.length * 0.84; at += hop) {
    let s = 0
    for (let i = 0; i < hop * 2; i++) s += x[at + i]! ** 2
    env.push(Math.sqrt(s / (hop * 2)))
  }
  const mean = env.reduce((a, b) => a + b, 0) / env.length
  let trem = 0, tremAmp = 0
  for (let hz = 4; hz <= 20; hz += 0.1) {
    let c = 0, s = 0
    env.forEach((v, i) => { const a = (2 * Math.PI * hz * i) / 200; c += (v - mean) * Math.cos(a); s += (v - mean) * Math.sin(a) })
    const amp = Math.hypot(c, s) / env.length
    if (amp > tremAmp) { tremAmp = amp; trem = hz }
  }
  // formants: LPC on a ~11 kHz copy, autocorrelation averaged over the whole call
  const dec = Math.round(sr / 11025), rate = sr / dec, y: number[] = []
  for (let i = 0; i + dec <= x.length; i += dec) { let s = 0; for (let k = 0; k < dec; k++) s += x[i + k]!; y.push(s / dec) }
  const order = 14, R = new Array<number>(order + 1).fill(0), F = 275
  for (let at = 0; at + F < y.length; at += F / 2 | 0) {
    const w = Array.from({ length: F }, (_, i) => ((y[at + i + 1] ?? 0) - 0.95 * y[at + i]!) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / F)))
    for (let k = 0; k <= order; k++) for (let i = k; i < F; i++) R[k]! += w[i]! * w[i - k]!
  }
  const a = [1], err = { v: R[0]! }
  for (let m = 1; m <= order; m++) {
    let k = R[m]!
    for (let i = 1; i < m; i++) k += a[i]! * R[m - i]!
    k = -k / err.v
    const prev = [...a]
    for (let i = 1; i < m; i++) a[i] = prev[i]! + k * prev[m - i]!
    a[m] = k
    err.v *= 1 - k * k
  }
  const spec: number[] = []
  for (let hz = 150; hz < rate / 2; hz += 20) {
    let re = 0, im = 0
    a.forEach((c, i) => { const w = (2 * Math.PI * hz * i) / rate; re += c * Math.cos(w); im -= c * Math.sin(w) })
    spec.push(1 / Math.hypot(re, im))
  }
  const formants = spec.flatMap((v, i) => (v > (spec[i - 1] ?? Infinity) && v > (spec[i + 1] ?? Infinity) ? [150 + i * 20] : []))
  return `f0 median ${median(f0).toFixed(0)} Hz (${Math.min(...f0).toFixed(0)}-${Math.max(...f0).toFixed(0)})  tremolo ${trem.toFixed(1)} Hz depth ${(2 * tremAmp / mean).toFixed(2)}  formants ${formants.slice(0, 4).join(' / ')} Hz`
}
