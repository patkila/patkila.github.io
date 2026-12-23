/** Continuous layers: wind, carving snow, ice scrape and the avalanche. `set()` once per frame or less. */
import { noise1 } from '../util/math.ts'
import type { Engine } from './engine.ts'

export interface BedState {
  speed: number // m/s
  air: number // air time, s
  carve: number // 0..1
  scrape: number // 0..1
  threat: number // 0..1
  surge: boolean
  rumblePan: number // where the avalanche is relative to the camera
  gap: number // metres to the avalanche; Infinity outside a run
  dirX: number // unit direction to it in camera space, for front/back cues
  dirZ: number
}

export function createBeds(eng: Engine) {
  const { ctx } = eng

  // the far rumble goes through HRTF, so "behind" sounds like behind
  const behind = ctx.createPanner()
  behind.panningModel = 'HRTF'
  behind.rolloffFactor = 0
  behind.positionZ.value = 1
  behind.connect(eng.beds)

  const layer = (noise: 'white' | 'brown' | 'crackle', type: BiquadFilterType, hz: number, q: number, pan: number, offset: number, into?: AudioNode) => {
    const src = ctx.createBufferSource()
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = type; f.frequency.value = hz; f.Q.value = q
    const g = eng.gain(0)
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    if (into) src.connect(f).connect(g).connect(into)
    else src.connect(f).connect(g).connect(p).connect(eng.beds)
    eng.layer(noise, (buffer) => {
      src.buffer = buffer
      src.start(0, offset)
    })
    return { f, g, p }
  }
  const windL = layer('white', 'bandpass', 500, 0.8, -0.75, 0), windR = layer('white', 'bandpass', 600, 0.8, 0.75, 1.3)
  const howl = layer('white', 'bandpass', 900, 7, 0, 2.1)
  const carve = layer('white', 'bandpass', 2400, 0.7, 0, 0.7)
  const scrape = layer('white', 'bandpass', 5200, 5, 0, 1.9)
  const deep = layer('brown', 'lowpass', 70, 0.9, 0, 0)
  const bodyL = layer('brown', 'lowpass', 200, 0.7, -0.6, 1.7), bodyR = layer('brown', 'lowpass', 240, 0.7, 0.6, 3.1)
  const crack = layer('crackle', 'highpass', 500, 0.7, 0, 0)
  const farLow = layer('brown', 'lowpass', 150, 0.8, 0, 2.3, behind)
  // small speakers cannot play the low end, so the grinding carries the distance
  const farMid = layer('brown', 'bandpass', 330, 0.8, 0, 0.9, behind)

  const last = new Map<AudioParam, number>()
  const to = (p: AudioParam, v: number, tc = 0.08) => {
    const prev = last.get(p)
    if (prev !== undefined && Math.abs(v - prev) <= Math.abs(prev) * 0.02 + 1e-4) return
    last.set(p, v)
    p.setTargetAtTime(v, ctx.currentTime, tc)
  }

  let pulse = 0
  function set(s: BedState, t: number): void {
    const v = Math.min(s.speed / 40, 1.3), air = Math.min(s.air / 1.2, 1)
    const wind = 0.028 + v * v * 0.3 + air * 0.18
    for (const [w, seed] of [[windL, 5], [windR, 9]] as const) {
      const gust = noise1(t * 0.55, seed), flutter = noise1(t * 2.6, seed + 1)
      to(w.g.gain, wind * (1 + gust * 0.5 + flutter * 0.2))
      to(w.f.frequency, 260 + v * 800 + air * 500 + gust * 220)
    }
    to(howl.g.gain, (v * v * 0.03 + air * 0.08) * (0.6 + 0.4 * noise1(t * 0.8, 3)))
    to(howl.f.frequency, 650 + v * 500 + air * 450 + noise1(t * 0.4, 4) * 250)
    to(carve.g.gain, s.carve * (0.05 + v * 0.2) * (1 + noise1(t * 14, 6) * 0.35), 0.04)
    to(carve.f.frequency, 1500 + v * 1800)
    to(scrape.g.gain, s.scrape * (0.2 + v * 0.3) * (1 + noise1(t * 22, 7) * 0.6), 0.03)
    to(scrape.f.frequency, 4200 + noise1(t * 5, 8) * 900 + v * 1200)

    const th = Math.min(s.threat, 1) ** 1.6 * (s.surge ? 1.25 : 1)
    const roll = 1 + noise1(t * 3.1, 11) * 0.45 + noise1(t * 0.7, 12) * 0.3
    pulse = Math.max(0, noise1(t * 1.4, 13)) * 1.4
    to(deep.g.gain, th * 0.55 * (roll + pulse), 0.06)
    to(deep.f.frequency, 55 + th * 70)
    for (const l of [bodyL, bodyR]) {
      to(l.g.gain, th * 0.36 * roll)
      to(l.f.frequency, 110 + th * th * 900)
    }
    to(crack.g.gain, th * th * 0.34 * (0.6 + pulse))
    to(crack.f.frequency, 900 - th * 600)
    const near = Math.min(Math.max((150 - s.gap) / 110, 0), 1)
    const far = s.gap < 150 ? (0.16 + near * 0.5) * (s.surge ? 2 : 1) * (1 + noise1(t * 0.9, 14) * 0.35) : 0
    to(farLow.g.gain, far, 0.15)
    to(farMid.g.gain, far * 0.9, 0.15)
    to(farMid.f.frequency, 280 + near * 220 + noise1(t * 1.7, 15) * 90)
    to(behind.positionX, s.dirX, 0.2)
    to(behind.positionZ, s.dirZ, 0.2)
    to(deep.p.pan, s.rumblePan, 0.2)
    to(crack.p.pan, s.rumblePan, 0.2)
  }
  return { set }
}
