/** One formant synthesiser and the table of creatures that use it. `speak(sr, VOICES.bleat, rand)`. */
import { bq, keys, render, type Rand } from './dsp.ts'

export interface Voice {
  dur: [number, number]
  pitch: number // random pitch spread, +- fraction
  f0: number[][] // [t 0..1, Hz]
  formants: number[][] // [t 0..1, F1, F2, F3]
  amps: [number, number, number]
  trem?: { rate: [number, number]; am: number; fm: number; from: number } // from: seconds before it sets in
  breaks?: number // voice breaks per second
  breath?: number
  drive?: number // saturation, for screaming
  rough?: number // subharmonic growl
  body?: number // unfiltered low harmonics
  nasal?: number // seconds of closed-mouth "m" at the start
}

export const VOICES = {
  // "m-eeeh-eh-eh-eh"
  bleat: {
    dur: [0.75, 1.35], pitch: 0.12, nasal: 0.09,
    f0: [[0, 290], [0.12, 345], [0.6, 325], [1, 270]],
    formants: [[0, 400, 1500, 2600], [0.14, 640, 1850, 2750], [0.7, 610, 1800, 2700], [1, 500, 1650, 2600]],
    amps: [1, 0.8, 0.45], trem: { rate: [8.2, 10.5], am: 0.78, fm: 0.055, from: 0.12 },
    breaks: 1.4, breath: 0.08, drive: 1.6, body: 0.35,
  },
  // the man in the goat
  scream: {
    dur: [0.95, 1.5], pitch: 0.1,
    f0: [[0, 330], [0.08, 450], [0.55, 440], [1, 360]],
    formants: [[0, 650, 1200, 2600], [0.1, 920, 1500, 2900], [1, 800, 1350, 2800]],
    amps: [1, 0.95, 0.6], trem: { rate: [7.5, 9], am: 0.25, fm: 0.022, from: 0.35 },
    breaks: 1.2, breath: 0.14, drive: 4, rough: 0.35, body: 0.2,
  },
  // rider: "WOOOAH"
  yell: {
    dur: [0.9, 1.25], pitch: 0.1,
    f0: [[0, 170], [0.3, 310], [0.75, 280], [1, 190]],
    formants: [[0, 300, 620, 2300], [0.22, 450, 800, 2500], [0.55, 560, 950, 2550], [0.75, 780, 1200, 2650], [1, 720, 1150, 2600]],
    amps: [1, 0.7, 0.25], breaks: 0.5, breath: 0.1, drive: 2, rough: 0.1, body: 0.25,
  },
  moo: {
    dur: [1.1, 1.5], pitch: 0.08, nasal: 0.16,
    f0: [[0, 105], [0.3, 138], [0.75, 128], [1, 88]],
    formants: [[0, 260, 850, 2200], [0.25, 380, 820, 2300], [1, 320, 700, 2200]],
    amps: [1, 0.6, 0.18], breath: 0.12, drive: 1.8, rough: 0.15, body: 0.5,
  },
  yelp: {
    dur: [0.28, 0.45], pitch: 0.18,
    f0: [[0, 420], [0.35, 760], [1, 560]],
    formants: [[0, 500, 1500, 2700], [0.4, 800, 1900, 3000], [1, 450, 2200, 2900]],
    amps: [1, 0.8, 0.4], breath: 0.1, drive: 1.6, body: 0.2,
  },
  grunt: {
    dur: [0.13, 0.26], pitch: 0.15, nasal: 0.05,
    f0: [[0, 175], [0.4, 150], [1, 105]],
    formants: [[0, 450, 1100, 2400], [1, 380, 900, 2300]],
    amps: [1, 0.55, 0.2], breath: 0.35, drive: 2.5, rough: 0.3, body: 0.4,
  },
} satisfies Record<string, Voice>

/** Renders one random take of a voice. */
export function speak(sr: number, v: Voice, rand: Rand): Float32Array<ArrayBuffer> {
  const dur = v.dur[0] + rand() * (v.dur[1] - v.dur[0])
  const tune = 1 + (rand() * 2 - 1) * v.pitch
  const rate = v.trem ? v.trem.rate[0] + rand() * (v.trem.rate[1] - v.trem.rate[0]) : 0
  const f = [bq('bp', 500, 5, sr), bq('bp', 1500, 9, sr), bq('bp', 2700, 11, sr)]
  const lip = bq('lp', 5200, 0.7, sr), mouth = bq('lp', 450, 0.8, sr), body = bq('lp', 700, 0.7, sr), air = bq('bp', 2200, 0.8, sr)
  const hz = [0], fm = [0, 0, 0]
  let ph = 0, sub = 0, tph = rand() * 6, jit = 0, brkLeft = 0, brkMul = 1
  return render(sr, dur, (t, i) => {
    const x = t / dur
    const trem = v.trem ? Math.min(Math.max((t - v.trem.from) / 0.15, 0), 1) : 0
    tph += (2 * Math.PI * rate * (1 + jit * 4)) / sr
    const wob = Math.sin(tph)
    if (i % 64 === 0) {
      jit += (rand() * 2 - 1) * 0.008 - jit * 0.12
      keys(v.formants, x, fm)
      // the jaw moves with the tremolo, which is what makes it "eh-eh-eh"
      const jaw = 1 + trem * wob * 0.09
      for (let k = 0; k < 3; k++) f[k]!.set('bp', fm[k]! * (k === 0 ? jaw : 1), fm[k]! / (90 + k * 50), sr)
      if (brkLeft <= 0 && x > 0.15 && x < 0.9 && rand() < ((v.breaks ?? 0) * 64) / sr) {
        brkLeft = 0.03 + rand() * 0.06
        brkMul = rand() < 0.6 ? 1.3 + rand() * 0.25 : 0.72
      }
    }
    brkLeft -= 1 / sr
    const freq = keys(v.f0, x, hz)[0]! * tune * (1 + jit + (v.trem?.fm ?? 0) * trem * wob) * (brkLeft > 0 ? brkMul : 1)
    const dt = freq / sr
    ph = (ph + dt) % 1
    sub = (sub + dt * 0.5) % 1
    // polyBLEP sawtooth
    let saw = 2 * ph - 1
    if (ph < dt) { const k = ph / dt; saw -= k + k - k * k - 1 } else if (ph > 1 - dt) { const k = (ph - 1) / dt; saw -= k * k + k + k + 1 }
    let src = saw * (1 - (v.rough ?? 0) * (sub < 0.5 ? 1 : 0))
    src += (rand() * 2 - 1) * (v.breath ?? 0)
    let y = 0
    for (let k = 0; k < 3; k++) y += f[k]!.run(src) * v.amps[k]!
    y += body.run(src) * (v.body ?? 0) * 0.5 + air.run(rand() * 2 - 1) * (v.breath ?? 0) * 0.25
    if (v.drive) y = Math.tanh(y * v.drive)
    y = lip.run(y)
    const m = mouth.run(src) * 0.5
    if (v.nasal && t < v.nasal + 0.04) y += (m - y) * Math.min(Math.max((v.nasal + 0.04 - t) / 0.04, 0), 1)
    const am = 1 - (v.trem?.am ?? 0) * trem * (0.5 - 0.5 * wob)
    return y * am * Math.min(t / 0.025, 1) * Math.min((dur - t) / (dur * 0.16), 1)
  })
}
