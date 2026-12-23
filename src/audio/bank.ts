/**
 * Every one-shot sound as a recipe: `SOUNDS.thump.make(sr, rand)` returns a normalised take.
 * `gain` is its level in the mix, `v` how many takes the engine keeps.
 */
import { bq, perc, render, type Rand } from './dsp.ts'
import { speak, VOICES, type Voice } from './voices.ts'

/** Long or dull sounds are synthesised at half rate, so no take costs more than a frame can spare. */
export const LOW_SR = 24000

export interface Sound { gain: number; v: number; sr?: number; make: (sr: number, r: Rand) => Float32Array<ArrayBuffer> }

const TAU = Math.PI * 2
const nz = (r: Rand) => r() * 2 - 1
const sound = (gain: number, v: number, make: Sound['make']): Sound => ({ gain, v, make })

const low = (s: Sound): Sound => ({ ...s, sr: LOW_SR })
const voice = (gain: number, v: number, who: Voice): Sound => ({ gain, v, sr: LOW_SR, make: (sr, r) => speak(sr, who, r) })

/** Sine with a falling pitch: the body of every thud. */
function drop(sr: number, from: number, to: number, speed: number) {
  let ph = 0
  return (t: number) => Math.sin((ph += (TAU * (to + (from - to) * Math.exp(-t * speed))) / sr))
}

/** Inharmonic struck metal or glass: partials [ratio, amp, decay]. */
function ring(t: number, hz: number, parts: number[][]) {
  let y = 0
  for (const [ratio, amp, dec] of parts) if (t < dec! * 7) y += Math.sin(TAU * hz * ratio! * t) * amp! * Math.exp(-t / dec!)
  return y * Math.min(t / 0.001, 1)
}

/** Sparse random grains through a bandpass: snow crunch, splintering, straw. */
function grains(sr: number, r: Rand, hz: number, q: number, density: number, grain: number) {
  const f = bq('bp', hz, q, sr)
  let env = 0
  return () => {
    env *= Math.exp(-1 / (grain * sr))
    if (r() < density / sr) env = 0.4 + r() * 0.6
    return f.run(nz(r) * env)
  }
}

/** Air moving past: noise through a bandpass that sweeps up and back. */
function whoosh(sr: number, r: Rand, dur: number, lo: number, hi: number) {
  const f = bq('bp', lo, 1.6, sr)
  return render(sr, dur, (t, i) => {
    const x = Math.sin((Math.PI * t) / dur)
    if (i % 64 === 0) f.set('bp', lo + (hi - lo) * x * x, 1.6, sr)
    return f.run(nz(r)) * x * x
  })
}

function woodBreak(sr: number, r: Rand) {
  const c = grains(sr, r, 2100, 1.2, 160, 0.004), thud = drop(sr, 190, 70, 30)
  const snap = bq('bp', 900, 2, sr)
  return render(sr, 0.55, (t) => snap.run(nz(r)) * perc(t, 0.001, 0.018) * 4 + c() * perc(t, 0.002, 0.14) * 3 + thud(t) * perc(t, 0.002, 0.07))
}

export const SOUNDS = {
  hoofSnow: sound(0.45, 5, (sr, r) => {
    const c = grains(sr, r, 1300 + r() * 500, 0.8, 1400, 0.003), thud = drop(sr, 130, 62, 40), lp = bq('lp', 380, 0.7, sr)
    return render(sr, 0.17, (t) => thud(t) * perc(t, 0.003, 0.035) * 0.9 + lp.run(nz(r)) * perc(t, 0.002, 0.03) * 1.2 + c() * perc(t, 0.008, 0.045) * 1.6)
  }),
  hoofIce: sound(0.55, 5, (sr, r) => {
    const hp = bq('hp', 2500, 0.8, sr), hz = 1700 + r() * 700, thud = drop(sr, 190, 100, 60)
    return render(sr, 0.12, (t) => hp.run(nz(r)) * perc(t, 0.0005, 0.006) * 2 + ring(t, hz, [[1, 0.5, 0.018], [1.73, 0.35, 0.01], [2.9, 0.2, 0.008]]) + thud(t) * perc(t, 0.001, 0.016) * 0.5)
  }),
  skitter: sound(0.3, 3, (sr, r) => {
    const c = grains(sr, r, 4200 + r() * 1500, 3, 110, 0.0025)
    return render(sr, 0.22, (t) => c() * perc(t, 0.01, 0.08))
  }),
  thump: sound(0.5, 3, (sr, r) => {
    const thud = drop(sr, 150, 46, 18), lp = bq('lp', 900, 0.7, sr), c = grains(sr, r, 1100, 0.7, 2000, 0.004)
    return render(sr, 0.5, (t) => Math.tanh(thud(t) * perc(t, 0.004, 0.13) * 1.6 + lp.run(nz(r)) * perc(t, 0.002, 0.06) * 1.5 + c() * perc(t, 0.015, 0.11) * 1.5))
  }),
  boom: low(sound(0.42, 2, (sr, r) => {
    const thud = drop(sr, 80, 33, 7), lp = bq('lp', 130, 0.8, sr)
    return render(sr, 0.9, (t) => thud(t) * perc(t, 0.012, 0.25) + lp.run(nz(r)) * perc(t, 0.02, 0.2) * 2)
  })),
  crashThud: low(sound(0.8, 3, (sr, r) => {
    const a = drop(sr, 170, 42, 14), b = drop(sr, 240, 80, 20), lp = bq('lp', 1600, 0.6, sr), c = grains(sr, r, 700, 1, 300, 0.012)
    return render(sr, 0.85, (t) => Math.tanh((a(t) * perc(t, 0.002, 0.18) + b(t - 0.17) * perc(t - 0.17, 0.002, 0.08) * 0.8 + lp.run(nz(r)) * perc(t, 0.001, 0.09) * 2 + c() * perc(t, 0.05, 0.18) * 3) * 2.2))
  })),
  snowBurst: sound(0.4, 2, (sr, r) => {
    const lp = bq('lp', 3200, 0.6, sr), hp = bq('hp', 350, 0.7, sr), c = grains(sr, r, 2400, 0.7, 500, 0.006)
    return render(sr, 1.1, (t) => hp.run(lp.run(nz(r))) * perc(t, 0.025, 0.24) + c() * perc(t, 0.1, 0.3))
  }),
  whoosh: sound(0.3, 3, (sr, r) => whoosh(sr, r, 0.45, 300, 1900 + r() * 600)),
  nearMiss: sound(0.34, 3, (sr, r) => whoosh(sr, r, 0.32, 600, 3400 + r() * 800)),
  wood: sound(0.95, 3, woodBreak),
  straw: sound(0.45, 2, (sr, r) => {
    const c = grains(sr, r, 3600, 0.9, 900, 0.004), lp = bq('lp', 700, 0.7, sr)
    return render(sr, 0.65, (t) => c() * perc(t, 0.02, 0.19) * 2 + lp.run(nz(r)) * perc(t, 0.005, 0.08))
  }),
  shatter: low(sound(0.8, 3, (sr, r) => {
    const hp = bq('hp', 2800, 0.7, sr)
    const shards = Array.from({ length: 22 }, () => ({ at: r() * r() * 0.45, hz: 1800 + r() * 5200, d: 0.02 + r() * 0.09 }))
    return render(sr, 0.9, (t) => {
      let y = hp.run(nz(r)) * perc(t, 0.001, 0.05) * 3
      for (const s of shards) if (t > s.at && t - s.at < s.d * 7) y += Math.sin(TAU * s.hz * (t - s.at)) * Math.exp(-(t - s.at) / s.d) * 0.35
      return y
    })
  })),
  poof: sound(0.6, 2, (sr, r) => {
    const lp = bq('lp', 1100, 0.6, sr), thud = drop(sr, 120, 55, 20)
    return render(sr, 0.55, (t) => lp.run(nz(r)) * perc(t, 0.02, 0.13) * 2 + thud(t) * perc(t, 0.01, 0.08) * 0.6)
  }),
  cowbell: low(sound(0.3, 2, (sr, r) => {
    const hz = 520 + r() * 60
    return render(sr, 1.1, (t) => {
      let y = 0
      for (const at of [0, 0.19, 0.33, 0.58]) if (t > at) y += ring(t - at, hz, [[1, 1, 0.22], [1.48, 0.8, 0.16], [2.71, 0.4, 0.07], [4.1, 0.2, 0.05]]) * (at ? 0.6 : 1)
      return y
    })
  })),
  bell: sound(0.14, 4, (sr, r) => {
    const hz = 1450 + r() * 90, again = 0.05 + r() * 0.05
    const p = [[1, 1, 0.14], [1.51, 0.6, 0.1], [2.63, 0.45, 0.07], [3.9, 0.2, 0.04]]
    return render(sr, 0.45, (t) => ring(t, hz, p) + (t > again ? ring(t - again, hz * 1.004, p) * 0.55 : 0))
  }),
  ram: sound(1.1, 3, (sr, r) => {
    const thud = drop(sr, 260, 90, 35), c = bq('bp', 1400, 3, sr)
    return render(sr, 0.25, (t) => thud(t) * perc(t, 0.001, 0.05) + c.run(nz(r)) * perc(t, 0.001, 0.012) * 3 + ring(t, 410, [[1, 0.5, 0.03], [2.3, 0.3, 0.015]]))
  }),
  huff: sound(0.15, 4, (sr, r) => {
    const f = bq('bp', 650 + r() * 350, 1.3, sr), g = bq('bp', 1900, 2, sr)
    return render(sr, 0.24, (t) => { const x = nz(r); return (f.run(x) + g.run(x) * 0.4) * perc(t, 0.06, 0.05) })
  }),
  /** Trick sting: a quick rising major arpeggio. The engine pitches it up with the combo. */
  sting: low(sound(0.22, 1, (sr) =>
    render(sr, 0.8, (t) => {
      let y = 0
      ;[523.25, 659.25, 783.99, 1046.5].forEach((hz, k) => {
        if (t > k * 0.065) y += ring(t - k * 0.065, hz, [[1, 1, 0.2], [2, 0.35, 0.12], [3.01, 0.2, 0.06]])
      })
      return y
    }))),
  shimmer: low(sound(0.14, 1, (sr, r) => {
    const parts = Array.from({ length: 10 }, (_, k) => ({ hz: 880 * Math.pow(2, [0, 4, 7, 11, 14][k % 5]! / 12 + Math.floor(k / 5)), at: k * 0.05 + r() * 0.02 }))
    return render(sr, 1.8, (t) => {
      let y = 0
      for (const p of parts) if (t > p.at) y += Math.sin(TAU * p.hz * (t - p.at)) * perc(t - p.at, 0.04, 0.3) * 0.2
      return y
    })
  })),
  /** Alphorn-like warning call when the avalanche surges. */
  horn: low(sound(0.36, 1, (sr, r) => {
    const lp = bq('lp', 900, 1.1, sr)
    let ph = 0, ph2 = 0
    return render(sr, 2, (t) => {
      const hz = (t < 0.55 ? 146.8 : 138.6) * (1 + Math.sin(t * 31) * 0.004)
      ph = (ph + hz / sr) % 1; ph2 = (ph2 + (hz * 1.008) / sr) % 1
      const env = t < 0.55 ? Math.min(t / 0.08, 1) * Math.min((0.55 - t) / 0.06, 1) : Math.min((t - 0.55) / 0.12, 1) * Math.min((2 - t) / 0.6, 1)
      return Math.tanh(lp.run(ph + ph2 - 1 + nz(r) * 0.05) * 2) * env
    })
  })),
  swell: low(sound(0.55, 1, (sr, r) => {
    const lp = bq('lp', 260, 0.9, sr)
    return render(sr, 2.6, (t) => lp.run(nz(r)) * Math.sin((Math.PI * t) / 2.6) ** 2 * (1 + 0.5 * Math.sin(t * 40)))
  })),
  roar: low(sound(0.8, 1, (sr, r) => {
    const lp = bq('lp', 900, 0.6, sr), low = bq('lp', 120, 1, sr), c = grains(sr, r, 1500, 0.8, 120, 0.02)
    return render(sr, 2.4, (t) => {
      if (t % 0.01 < 1 / sr) lp.set('lp', 1800 * Math.exp(-t * 1.2) + 120, 0.6, sr)
      const x = nz(r)
      return Math.tanh((lp.run(x) * 1.6 + low.run(x) * 5 + c() * 2 * Math.exp(-t)) * 1.4) * Math.min(t / 0.25, 1) * Math.exp(-Math.max(t - 0.9, 0) / 0.45)
    })
  })),
  heart: low(sound(0.5, 1, (sr) => {
    const a = drop(sr, 75, 40, 20), b = drop(sr, 68, 38, 20)
    return render(sr, 0.55, (t) => a(t) * perc(t, 0.012, 0.06) + b(t - 0.24) * perc(t - 0.24, 0.012, 0.05) * 0.7)
  })),
  bleat: voice(0.55, 6, VOICES.bleat),
  scream: voice(0.6, 3, VOICES.scream),
  yell: voice(0.45, 3, VOICES.yell),
  moo: voice(0.5, 2, VOICES.moo),
  yelp: voice(0.3, 3, VOICES.yelp),
  grunt: voice(0.4, 4, VOICES.grunt),
  kick: sound(0.3, 1, (sr, r) => {
    const thud = drop(sr, 140, 50, 28)
    return render(sr, 0.3, (t) => thud(t) * perc(t, 0.002, 0.09) + nz(r) * perc(t, 0.0005, 0.002) * 0.2)
  }),
  brush: sound(0.13, 3, (sr, r) => {
    const f = bq('bp', 3800, 0.7, sr)
    return render(sr, 0.22, (t) => f.run(nz(r)) * perc(t, 0.018, 0.05))
  }),
  tom: sound(0.26, 2, (sr, r) => {
    const thud = drop(sr, 190, 95, 14), f = bq('bp', 900, 1, sr)
    return render(sr, 0.3, (t) => thud(t) * perc(t, 0.002, 0.08) + f.run(nz(r)) * perc(t, 0.001, 0.02))
  }),
  /** Headbutt that lands: a fat falling drop, a hollow wooden skull knock and a short ringing tail. */
  bonk: sound(0.85, 2, (sr, r) => {
    const thud = drop(sr, 230, 48, 16), knock = drop(sr, 620, 330, 30), c = bq('bp', 1800, 2, sr)
    return render(sr, 0.8, (t) => Math.tanh(thud(t) * perc(t, 0.001, 0.14) * 2.4 + knock(t) * perc(t, 0.001, 0.06) * 0.9 + c.run(nz(r)) * perc(t, 0.0005, 0.01) * 4 + ring(t, 196, [[1, 0.35, 0.2], [2.76, 0.15, 0.09]])))
  }),
  /** Cheerful horn note that scoops up, for a speed boost. */
  hooray: low(sound(0.24, 1, (sr) => {
    const lp = bq('lp', 2200, 1, sr)
    let a = 0, b = 0
    return render(sr, 0.75, (t) => {
      const up = 1 - 0.11 * Math.exp(-t * 18)
      a = (a + (392 * up) / sr) % 1; b = (b + (493.9 * up) / sr) % 1
      return lp.run(a + b - 1) * Math.min(t / 0.03, 1) * Math.min((0.75 - t) / 0.3, 1)
    })
  })),
  /** A boulder tumbling past the camera. */
  boulder: low(sound(0.5, 3, (sr, r) => {
    const rush = whoosh(sr, r, 0.6, 110, 520 + r() * 200), lp = bq('lp', 300, 0.7, sr), c = grains(sr, r, 800, 1, 90, 0.012)
    return render(sr, 0.6, (t, i) => rush[i]! + (lp.run(nz(r)) + c()) * Math.sin((Math.PI * t) / 0.6) ** 4 * 1.5)
  })),
  /** The postcard lands on the table. */
  paper: low(sound(0.6, 1, (sr, r) => {
    const hp = bq('hp', 900, 0.7, sr), lp = bq('lp', 5000, 0.7, sr), thud = drop(sr, 160, 80, 30)
    return render(sr, 0.3, (t) => lp.run(hp.run(nz(r))) * (perc(t, 0.001, 0.022) + perc(t - 0.05, 0.004, 0.04) * 0.35) * 2 + thud(t) * perc(t, 0.002, 0.04) * 0.5)
  })),
  stamp: low(sound(0.75, 1, (sr, r) => {
    const thud = drop(sr, 130, 55, 25), lp = bq('lp', 700, 0.7, sr)
    return render(sr, 0.4, (t) => Math.tanh(thud(t) * perc(t, 0.002, 0.09) * 2 + lp.run(nz(r)) * perc(t, 0.001, 0.03) * 2.5))
  })),
} satisfies Record<string, Sound>

export type SoundName = keyof typeof SOUNDS
