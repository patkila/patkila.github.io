/**
 * Generative alpine chase music. `update(state, until)` sets the stem mix and books every 16th note
 * up to `until` on the audio clock. 32-bar form; melody and arrangement change on every pass.
 */
import { hash2, rng } from '../util/math.ts'
import { pluck } from './dsp.ts'
import type { Engine } from './engine.ts'

export interface MusicState {
  playing: 'title' | 'run' | 'over'
  cave: number
  threat: number
  air: number // seconds airborne
}

export const BPM = 132
const STEP = 60 / BPM / 4

type Q = 'maj' | 'min' | 'dom'
const CH: Record<string, [number, Q]> = { F: [5, 'maj'], Bb: [10, 'maj'], C7: [0, 'dom'], Dm: [2, 'min'], Gm: [7, 'min'], A7: [9, 'dom'] }
const TONES: Record<Q, number[]> = { maj: [0, 4, 7], min: [0, 3, 7], dom: [0, 4, 10] }
const FORM = (
  'F F C7 C7 C7 C7 F F ' + // A
  'F Bb C7 F Dm Gm C7 F ' + // A'
  'Bb Bb F F C7 C7 Dm C7 ' + // B
  'Dm Bb F C7 Dm Gm C7 F' // C
).split(' ')
const MINOR: Record<string, string> = { F: 'Dm', Bb: 'Gm', C7: 'A7' }
const SCALE_MAJ = [5, 7, 9, 10, 0, 2, 4] // F major
const SCALE_MIN = [2, 4, 5, 7, 9, 10, 1] // D harmonic minor
const RHYTHMS = [
  [0, 4, 6, 8, 12], [0, 2, 4, 8, 10, 12, 14], [0, 6, 8, 14], [0, 3, 6, 8, 12], [2, 4, 8, 11, 12, 14], [0, 8, 10, 12],
]
const ARPS = [[0, 1, 2, 3, 2, 1, 2, 3], [0, 2, 1, 3, 2, 4, 3, 2], [3, 2, 1, 0, 1, 2, 3, 4], [0, 3, 1, 3, 2, 3, 1, 3]]

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

/** Nearest MIDI note to `near` whose pitch class is in `set`. */
function nearest(near: number, set: number[]): number {
  for (let d = 0; d < 12; d++) {
    for (const m of d ? [near - d, near + d] : [near]) if (set.includes(((m % 12) + 12) % 12)) return m
  }
  return near
}

export function createMusic(eng: Engine) {
  const { ctx } = eng
  const stem = (to: AudioNode) => eng.gain(0, to)
  // everything goes through one lowpass (cave muffling) and an echo that only caves open up
  const tone = ctx.createBiquadFilter()
  tone.type = 'lowpass'; tone.frequency.value = 16000; tone.Q.value = 0.4
  tone.connect(eng.music)
  const echo = ctx.createDelay(1)
  echo.delayTime.value = STEP * 3
  const feed = eng.gain(0, echo)
  echo.connect(eng.gain(0.42, echo))
  echo.connect(eng.music)
  tone.connect(feed)
  const drumLp = ctx.createBiquadFilter()
  drumLp.type = 'lowpass'; drumLp.frequency.value = 16000; drumLp.Q.value = 0.7
  drumLp.connect(tone)

  const bus = {
    zither: stem(tone), horn: stem(tone), lead: stem(tone), chords: stem(tone),
    bass: stem(tone), drums: stem(drumLp), urgent: stem(drumLp), bells: stem(tone),
  }
  bus.bells.connect(feed)

  const strings = new Map<number, AudioBuffer>()
  const zrand = rng(99)
  function zither(m: number, when: number, vel: number): void {
    let b = strings.get(m)
    if (!b) strings.set(m, (b = eng.toBuffer(pluck(ctx.sampleRate, hz(m), 1, zrand))))
    eng.playBuffer(b, 0.17 * vel, { when, bus: bus.zither, pan: ((m % 7) - 3) * 0.09 })
  }

  /** Sustained note: oscillators into an optional lowpass and an envelope. */
  function note(o: {
    m: number; when: number; dur: number; vel: number; to: AudioNode; wave: OscillatorType
    attack?: number; release?: number; lp?: number; q?: number; detune?: number; vib?: number; from?: number
  }): void {
    const { when, dur, vel } = o
    const attack = o.attack ?? 0.01, release = o.release ?? 0.08, end = when + dur + release
    const g = eng.gain(0, o.to)
    g.gain.setValueAtTime(0, when)
    g.gain.linearRampToValueAtTime(vel, when + attack)
    g.gain.setTargetAtTime(vel * 0.75, when + attack, dur * 0.5)
    g.gain.setTargetAtTime(0, when + dur, release / 4)
    let into: AudioNode = g
    const extra: AudioNode[] = [g]
    if (o.lp) {
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q ?? 0.7
      f.connect(g)
      into = f
      extra.push(f)
    }
    const oscs = (o.detune ? [-o.detune, o.detune] : [0]).map((cents) => {
      const osc = ctx.createOscillator()
      osc.type = o.wave
      const f = hz(o.m) * Math.pow(2, cents / 1200)
      if (o.from !== undefined) {
        osc.frequency.setValueAtTime(hz(o.from), when)
        osc.frequency.setValueAtTime(hz(o.from), when + 0.045)
        osc.frequency.exponentialRampToValueAtTime(f, when + 0.07)
      } else osc.frequency.value = f
      osc.connect(into)
      return osc
    })
    let lfo: OscillatorNode | null = null
    if (o.vib) {
      lfo = ctx.createOscillator()
      lfo.frequency.value = 5.5
      const depth = eng.gain(hz(o.m) * o.vib)
      lfo.connect(depth)
      for (const osc of oscs) depth.connect(osc.frequency)
      eng.own(lfo, depth)
      lfo.start(when)
      lfo.stop(end)
    }
    oscs.forEach((osc, i) => {
      eng.own(osc, ...(i === oscs.length - 1 ? extra : []))
      osc.start(when)
      osc.stop(end)
    })
  }

  let step = 0, time = 0, minor = false, prevLead = 72, voicing = [60, 65, 69]

  function sixteenth(state: MusicState, t: number): void {
    const i = step % 16, bar = Math.floor(step / 16), inForm = bar % FORM.length, pass = Math.floor(bar / FORM.length)
    const section = Math.floor(inForm / 8) // 0 A, 1 A', 2 B, 3 C
    if (i === 0) minor = state.threat > (minor ? 0.4 : 0.55)
    let name = FORM[inForm]!
    if (minor) name = MINOR[name] ?? name
    const [root, quality] = CH[name]!
    const tones = TONES[quality].map((x) => (root + x) % 12)
    const scale = minor ? SCALE_MIN : SCALE_MAJ
    if (i === 0) {
      // voice leading: each voice moves to the nearest free chord tone
      const free = [...tones]
      voicing = voicing.map((v) => {
        const m = nearest(Math.max(57, Math.min(72, v)), free)
        free.splice(free.indexOf(((m % 12) + 12) % 12), 1)
        return m
      })
    }
    const high = [...voicing].sort((a, b) => a - b)
    high.push(high[0]! + 12, high[1]! + 12)

    if (state.playing !== 'run') {
      if (i % 2 === 0 && bar % 2 === 0) zither(high[ARPS[bar % 4 < 2 ? 0 : 1]![i / 2]!]! + 12, t, i % 8 === 0 ? 0.9 : 0.6)
      // alphorn call over two bars, natural-horn intervals
      if (bar % 4 === 1 && i % 4 === 0) {
        const call = [[65, 69, 72, 69], [72, 77, 72, 69], [69, 72, 76, 74]][hash2(bar, 1) * 3 | 0]!
        note({ m: call[i / 4]! - 12, when: t, dur: i === 12 ? STEP * 14 : STEP * 3.6, vel: 0.17, to: bus.horn, wave: 'sawtooth', lp: 700, attack: 0.09, release: 0.5, vib: 0.004 })
      }
      return
    }

    // zither: running arpeggio, busier in B
    const arp = ARPS[(Math.floor(inForm / 4) + pass) % 4]!
    if (i % 2 === 0 || (section === 2 && i > 8)) zither(high[arp[(i >> 1) % 8]!]! + (section === 2 ? 12 : 0), t, i % 4 === 0 ? 0.9 : 0.55)

    // accordion off-beats
    if (i % 4 === 2 && section !== 0) {
      for (const m of voicing) note({ m, when: t, dur: STEP * 1.2, vel: 0.042, to: bus.chords, wave: 'square', lp: 1900, detune: 7 })
    }

    // tuba: root and fifth, walking into the next section
    const low = 36 + ((root + 8) % 12) - 4
    const walk = inForm % 8 === 7 && i >= 8 && i % 2 === 0
    if (walk) note({ m: nearest(low + (i - 8) / 2 + 1, scale), when: t, dur: STEP * 1.6, vel: 0.14, to: bus.bass, wave: 'sawtooth', lp: 420, attack: 0.02 })
    else if (i % 4 === 0 && (i % 8 === 0 || minor || section > 0)) {
      const m = i % 8 === 0 ? (i === 8 ? low + 7 : low) : low + 12
      note({ m, when: t, dur: STEP * 2.6, vel: i % 8 === 0 ? 0.16 : 0.08, to: bus.bass, wave: 'sawtooth', lp: 380, attack: 0.02 })
    }

    // drums
    if (i === 0 || i === 8 || (i === 14 && inForm % 4 === 3) || (minor && i % 4 === 0)) eng.play('kick', { when: t, bus: bus.drums, gain: i % 8 === 0 ? 1 : 0.7 })
    if (i === 4 || i === 12) eng.play('brush', { when: t, bus: bus.drums })
    else if (i % 2 === 0 || (inForm % 8 === 7 && i > 11)) eng.play('brush', { when: t, bus: bus.drums, gain: i % 4 === 2 ? 0.45 : 0.25, rate: 1.3, pan: 0.3 })

    // threat percussion: rolling toms
    if (state.threat > 0.25 && (i % 2 === 1 || i % 8 === 6)) eng.play('tom', { when: t, bus: bus.urgent, gain: i === 15 || i % 8 === 6 ? 0.8 : 0.4, rate: i > 11 ? 1.3 : 1, pan: i % 4 === 1 ? -0.4 : 0.4 })
    if (state.threat > 0.25 && i === 0 && bar % 2 === 0) note({ m: low + 24, when: t, dur: STEP * 30, vel: 0.02, to: bus.urgent, wave: 'sawtooth', lp: 1400, detune: 18, attack: 1.2, release: 0.6 })

    // cave: icy bells
    if (state.cave > 0.03 && i % 4 === 0 && hash2(step, 7) < 0.45) {
      const m = nearest(86 + Math.floor(hash2(step, 8) * 12), tones)
      note({ m, when: t, dur: 0.05, vel: 0.035, to: bus.bells, wave: 'sine', release: 0.9 })
      note({ m: m + 19, when: t, dur: 0.02, vel: 0.012, to: bus.bells, wave: 'sine', release: 0.35 })
    }

    // lead: A sections share a motif per pass; every other pass leaves A to the zither
    if (section === 0 && pass % 2 === 1) return
    const phrase = rng(31 + pass * 17 + (section < 2 ? 0 : section) * 5 + (inForm % 4))
    const rhythm = RHYTHMS[Math.floor(phrase() * RHYTHMS.length)]!
    const last = inForm % 8 === 7
    const at = (last ? [0, 4, 8] : rhythm).indexOf(i)
    if (at < 0) return
    let dir = 0
    for (let k = 0; k <= at; k++) dir = Math.floor(phrase() * 5) - 2
    const yodel = section === 2
    let m: number
    if (i % 4 === 0) m = nearest(prevLead + dir * 2, tones)
    else m = nearest(prevLead + (dir || 1), scale)
    if (last && i === 8) m = nearest(prevLead, [root % 12])
    if (yodel && i % 8 === 4) m = nearest(m + 9, tones)
    while (m > 84) m -= 12
    while (m < 65) m += 12
    const nextAt = (last ? [0, 4, 8] : rhythm)[at + 1] ?? 16
    const dur = STEP * (nextAt - i) * 0.9
    if (yodel) {
      note({ m, when: t, dur, vel: 0.12, to: bus.lead, wave: 'triangle', attack: 0.015, vib: 0.008, from: m - (m > prevLead ? 7 : -5) })
      note({ m: m + 12, when: t, dur, vel: 0.012, to: bus.lead, wave: 'sine', attack: 0.04 })
    } else {
      note({ m, when: t, dur, vel: 0.062, to: bus.lead, wave: 'sawtooth', lp: 2600, q: 1.4, detune: 9, attack: 0.025, vib: 0.004 })
    }
    prevLead = m
  }

  const last = new Map<AudioParam, number>()
  const to = (p: AudioParam, v: number, tc: number) => {
    if (last.get(p) === v) return
    last.set(p, v)
    p.setTargetAtTime(v, ctx.currentTime, tc)
  }

  function update(s: MusicState, until: number): void {
    const run = s.playing === 'run'
    const cave = run ? s.cave : 0, threat = run ? s.threat : 0
    const q = (x: number) => Math.round(x * 20) / 20 // coarse steps keep automation sparse
    to(bus.zither.gain, run ? 0.9 : s.playing === 'over' ? 0.5 : 1, 0.4)
    to(bus.horn.gain, run ? 0 : 1, 0.6)
    to(bus.lead.gain, run ? q(1 - cave * 0.5) : 0, 0.4)
    to(bus.chords.gain, run ? q(1 - cave * 0.6) : 0, 0.4)
    to(bus.bass.gain, run ? 1 : 0, 0.3)
    to(bus.drums.gain, run ? q(1 - cave * 0.35) : 0, 0.3)
    to(bus.urgent.gain, q(Math.max(0, Math.min((threat - 0.3) / 0.5, 1))), 0.5)
    to(bus.bells.gain, q(cave), 0.6)
    to(feed.gain, q(cave) * 0.35, 0.6)
    to(tone.frequency, cave > 0.5 ? 2600 : 16000, 0.7)
    to(drumLp.frequency, s.air > 1 ? 220 : 16000, s.air > 1 ? 0.25 : 0.03)
    // a hidden tab or a long hitch must not burst a backlog of notes
    if (time < ctx.currentTime - 0.05) time = ctx.currentTime + 0.05
    while (time < until) {
      sixteenth(s, time)
      step++
      time += STEP
    }
  }

  return { update, restart() { step = 0; prevLead = 72 } }
}
