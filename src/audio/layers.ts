/** The long buffers (noise loops and reverb impulses), pure so that the worker can make them. */
import { bq, render, type Rand } from './dsp.ts'

export const LAYERS = {
  white: (sr: number, r: Rand) => [render(sr, 2.9, () => r() * 2 - 1)],
  brown: (sr: number, r: Rand) => {
    let b = 0
    return [render(sr, 4.3, () => (b = (b + (r() * 2 - 1) * 0.06) * 0.997))]
  },
  // splintering trees and blocks of snow inside the rumble
  crackle: (sr: number, r: Rand) => {
    const f = bq('bp', 1300, 1.1, sr)
    let env = 0
    return [render(sr, 3.7, () => {
      env *= 0.996
      if (r() < 14 / sr) env = r() ** 2
      return f.run((r() * 2 - 1) * env)
    })]
  },
  snowIr: (sr: number, r: Rand) => impulse(sr, r, 0.7, 0.13, 2200, 0),
  caveIr: (sr: number, r: Rand) => impulse(sr, r, 2.8, 0.62, 7500, 14),
}
export type LayerName = keyof typeof LAYERS

/** Decaying stereo noise, darker as it fades. */
function impulse(sr: number, r: Rand, dur: number, decay: number, cutoff: number, early: number): Float32Array<ArrayBuffer>[] {
  const len = Math.ceil(dur * sr)
  return [0, 1].map(() => {
    const d = new Float32Array(len), lp = bq('lp', cutoff, 0.6, sr)
    for (let i = 0; i < len; i++) {
      const t = i / sr
      d[i] = lp.run(r() * 2 - 1) * Math.exp(-t / decay) * Math.min(t / 0.012, 1)
    }
    for (let k = 0; k < early; k++) d[Math.floor((0.02 + r() * 0.25) * sr)]! += (r() - 0.5) * 3 * (1 - k / early)
    return d
  })
}
