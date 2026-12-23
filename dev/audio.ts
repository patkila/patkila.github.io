import { createAudio, createStack } from '../src/audio/index.ts'
import { SOUNDS, LOW_SR, type Sound, type SoundName } from '../src/audio/bank.ts'
import { speak, VOICES } from '../src/audio/voices.ts'
import type { BedState } from '../src/audio/beds.ts'
import type { MusicState } from '../src/audio/music.ts'
import { rng } from '../src/util/math.ts'
import { type Obstacle, type ObstacleKind, type System } from '../src/contract.ts'
import { db, line, stats, voiceReport } from './audio-analyse.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

// Sandbox: buttons for every event, sliders for speed/threat/cave/ice. ?test=1 renders everything offline
// and leaves the numbers in window.__report (used by dev/audio-run.mjs).
const SR = 48000

async function offline(seconds: number, book: (stack: ReturnType<typeof createStack>) => void) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR)
  book(createStack(ctx))
  const out = await ctx.startRendering()
  return [out.getChannelData(0), out.getChannelData(1)]
}

const quiet: BedState = { speed: 0, air: 0, carve: 0, scrape: 0, threat: 0, surge: false, rumblePan: 0, gap: Infinity, dirX: 0, dirZ: 1 }
const riding: MusicState = { playing: 'run', cave: 0, threat: 0, air: 0 }

async function report(): Promise<string[]> {
  const out: string[] = ['--- one-shots through the master chain']
  for (const name of Object.keys(SOUNDS) as SoundName[]) {
    out.push(line(name, await offline(4, ({ eng }) => eng.play(name)), SR))
  }
  out.push('--- beds (2 s)')
  const beds: Array<[string, Partial<BedState>]> = [
    ['wind 8 m/s', { speed: 8 }], ['wind 35 m/s', { speed: 35 }], ['carve', { speed: 25, carve: 1 }], ['ice scrape', { speed: 25, scrape: 1 }],
    ['avalanche 0', { threat: 0 }], ['avalanche 0.4', { threat: 0.4 }], ['avalanche 1', { threat: 1, surge: true }],
  ]
  for (const [name, s] of beds) out.push(line(name, await offline(2, (st) => st.beds.set({ ...quiet, ...s }, 0.4)), SR))
  out.push('--- far rumble by gap (4 s), straight behind')
  for (const [gap, surge] of [[170, false], [130, false], [100, false], [100, true], [60, false], [30, false]] as const) {
    out.push(line(`gap ${gap}${surge ? ' surge' : ''}`, await offline(4, (st) => st.beds.set({ ...quiet, gap, surge }, 0.4)), SR))
  }
  out.push('--- music (30 s)')
  const tracks: Array<[string, Partial<MusicState>]> = [
    ['title', { playing: 'title' }], ['run', {}], ['cave', { cave: 1 }], ['threat', { threat: 1 }], ['air', { air: 2 }],
  ]
  for (const [name, s] of tracks) out.push(line(`music ${name}`, await offline(30, (st) => st.music.update({ ...riding, ...s }, 30)), SR))
  // five minutes of notes must render without error; every 32-bar pass differs
  const long = await offline(150, (st) => st.music.update(riding, 150))
  out.push(line('music run 150s', long, SR))

  out.push('--- worst case: crash + surge + full speed + threat music')
  const mix = await offline(6, (st) => {
    st.beds.set({ speed: 40, air: 1, carve: 1, scrape: 1, threat: 1, surge: true, rumblePan: 0, gap: 10, dirX: 0, dirZ: 1 }, 0.4)
    st.music.update({ ...riding, threat: 1 }, 6)
    for (const n of ['crashThud', 'boom', 'snowBurst', 'yell', 'scream', 'bleat', 'horn', 'roar', 'thump', 'wood', 'shatter', 'moo', 'bonk', 'hooray', 'boulder'] as SoundName[]) st.eng.play(n, { when: 1, gain: 1.3 })
  })
  const s = stats(mix, SR)
  out.push(`worst case peak ${s.peak.toFixed(3)} (${db(s.peak)} dB) ${s.peak < 0.98 ? 'OK' : 'CLIPPING'}`)

  out.push('--- raw voices')
  for (const name of ['bleat', 'scream', 'yell', 'moo'] as const) {
    const r = rng(1234)
    for (let k = 0; k < (name === 'bleat' ? 6 : 2); k++) {
      const x = speak(SR, VOICES[name], r)
      out.push(`${name}${k} ${(x.length / SR).toFixed(2)} s  ${voiceReport(x, SR)}`)
    }
  }
  const t = performance.now()
  for (let i = 0; i < 10; i++) speak(LOW_SR, VOICES.bleat, rng(i))
  out.push(`synth cost per bleat take ${((performance.now() - t) / 10).toFixed(1)} ms`)
  const cost = (Object.keys(SOUNDS) as SoundName[]).map((n) => { const s: Sound = SOUNDS[n], r = rng(2); let ms = 0; for (let i = 0; i < 3; i++) { const t0 = performance.now(); s.make(s.sr ?? SR, r); ms += performance.now() - t0 } return [n, ms / 3] as const }).sort((a, b) => b[1] - a[1])
  out.push('slowest takes (one is synthesised per frame while the bank fills): ' + cost.slice(0, 6).map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', '))
  return out
}

/** Draws the waveform and spectrogram of a take so it can be judged by eye. */
function picture(data: Float32Array, label: string): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 620; c.height = 300
  const g = c.getContext('2d')!
  g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#8cf'
  for (let x = 0; x < c.width; x++) {
    let p = 0
    for (let i = Math.floor((x / c.width) * data.length); i < ((x + 1) / c.width) * data.length; i++) p = Math.max(p, Math.abs(data[i]!))
    g.fillRect(x, 40 - p * 38, 1, p * 76 + 1)
  }
  const N = 2048
  for (let x = 0; x < c.width; x += 4) {
    const at = Math.floor((x / c.width) * (data.length - N))
    for (let y = 0; y < 110; y++) {
      const hz = (y + 1) * 36
      let re = 0, im = 0
      for (let i = 0; i < N; i += 4) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N), a = (2 * Math.PI * hz * i) / SR
        re += data[at + i]! * w * Math.cos(a); im += data[at + i]! * w * Math.sin(a)
      }
      const l = Math.max(0, Math.min(1, (20 * Math.log10(Math.hypot(re, im) / (N / 16) + 1e-6) + 55) / 55))
      g.fillStyle = `hsl(${260 - l * 220} 90% ${l * 60}%)`
      g.fillRect(x, 298 - y * 2, 4, 2)
    }
  }
  g.fillStyle = '#fff'; g.fillText(`${label}  (0-4 kHz)`, 8, 94)
  return c
}

if (new URLSearchParams(location.search).has('test')) {
  const lines = await report()
  const r = rng(1234)
  for (const n of ['bleat', 'bleat', 'scream', 'yell'] as const) document.body.append(picture(speak(SR, VOICES[n], r), n))
  Object.assign(window, { __report: lines })
  document.body.dataset['ready'] = '1'
} else {
  sandbox()
}

function sandbox(): void {
  const game = devGame()
  const audio = createAudio(game)
  const panel = document.createElement('div')
  panel.style.cssText = 'position:fixed;inset:0 auto auto 0;width:320px;padding:8px;font:12px monospace;background:#000a;color:#fff'
  document.body.append(panel)
  const button = (label: string, fn: () => void) => {
    const b = document.createElement('button')
    b.textContent = label
    b.onclick = fn
    panel.append(b)
  }
  const sliders: Record<string, HTMLInputElement> = {}
  for (const [name, max, value] of [['speed', 40, 22], ['threat', 1, 0], ['cave', 1, 0], ['ice', 1, 0], ['timeScale', 1, 1]] as const) {
    const label = document.createElement('label'), input = document.createElement('input')
    Object.assign(input, { type: 'range', min: 0, max, step: max / 100, value, id: name })
    label.style.display = 'block'
    label.append(input, ` ${name}`)
    panel.append(label)
    sliders[name] = input
  }
  const e = game.events, p = game.player
  const vel = () => p.vel.clone()
  button('start', () => e.emit('start', {}))
  button('jump', () => e.emit('jump', { power: 1 }))
  button('land', () => e.emit('land', { impact: 12, airTime: 1.2 }))
  button('crash', () => e.emit('crash', { vel: vel(), cause: 'obstacle' }))
  button('bleat', () => e.emit('bleat', {}))
  button('ram', () => e.emit('ram', {}))
  button('trick', () => { game.score.combo = 1 + (game.score.combo % 8); e.emit('trick', { name: 'flip', points: 100 }) })
  button('bonk', () => e.emit('smash', { obstacle: { id: 0, kind: 'hay', s: 0, u: 0, pos: p.pos, up: p.up, radius: 1, height: 1, solid: false, points: 0, gone: false }, vel: vel(), rammed: true }))
  button('boost', () => { p.boost = 1 })
  button('live', () => { game.score.live = game.score.live ? '' : 'Wall Ride' })
  button('over', () => e.emit('over', { cause: 'avalanche' }))
  button('remount', () => e.emit('remount', {}))
  button('zone', () => e.emit('zone', { kind: 'cave' }))
  button('surge', () => e.emit('surge', { on: true }))
  button('wallrun', () => e.emit('wallrun', { on: true }))
  button('step', () => e.emit('step', { pos: p.pos, hoof: 0, hard: 1 }))
  button('caught', () => e.emit('caught', {}))
  button('reset', () => audio.reset())
  for (const kind of ['pine', 'rock', 'fence', 'hay', 'snowman', 'skier', 'cow', 'hut', 'icicle', 'sign', 'gate'] as ObstacleKind[]) {
    const obstacle: Obstacle = { id: 0, kind, s: 0, u: 0, pos: p.pos, up: p.up, radius: 1, height: 1, solid: false, points: 0, gone: false }
    button(`smash ${kind}`, () => e.emit('smash', { obstacle, vel: vel(), rammed: false }))
    if (kind === 'cow') button('near miss', () => e.emit('nearMiss', { obstacle }))
  }
  const info = document.createElement('pre')
  panel.append(info)

  let cost = 0, n = 0, hoof = 0, gait = 0, worst = 0
  const controls: System = {
    reset() {},
    update(dt) {
      const v = (k: string) => Number(sliders[k]!.value)
      p.speed = v('speed'); game.avalanche.threat = v('threat'); game.env.cave.value = v('cave'); p.ice = v('ice')
      game.timeScale = v('timeScale')
      gait += dt
      if (p.mode === 'ride' && p.speed > 1 && gait > 2.2 / (p.speed + 3)) { gait = 0; e.emit('step', { pos: p.pos, hoof: hoof++ % 4, hard: 0.5 }) }
    },
  }
  const timed: System = {
    reset: () => audio.reset(),
    update(dt) {
      const t = performance.now()
      audio.update(dt)
      const ms = performance.now() - t
      cost += ms; n++; worst = Math.max(worst, ms)
      const s = audio.stats()
      info.textContent = `ctx ${s.state}  nodes ${s.live}  voices ${s.voices}\nupdate avg ${(cost / n).toFixed(3)} ms  max ${worst.toFixed(1)} ms`
    },
  }
  Object.assign(window, { __audio: () => ({ ...audio.stats(), avg: cost / n, worst }), __resetCost: () => { cost = n = worst = 0 } })
  run(game, [fakeRide(game), controls, orbitCam(game), timed])
}
