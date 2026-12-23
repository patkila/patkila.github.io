/**
 * The mix graph on any BaseAudioContext (live or offline). `play()` fires a bank sound, `own()` adopts
 * hand-built nodes; both disconnect themselves when their source ends, so `live` stays flat.
 */
import SynthWorker from './synth.worker.ts?worker&inline'
import { rng } from '../util/math.ts'
import { SOUNDS, type Sound, type SoundName } from './bank.ts'
import { LAYERS, type LayerName } from './layers.ts'

export interface PlayOpts { when?: number; gain?: number; rate?: number; pan?: number; bus?: AudioNode; wet?: boolean }

const MAX_VOICES = 56

/** Linear up to 0.7, then bends so that nothing can leave above 0.95. */
function softClip(): Float32Array<ArrayBuffer> {
  const n = 2049, c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x)
    c[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25))
  }
  return c
}

export function createEngine(ctx: BaseAudioContext) {
  const rand = rng(1234)
  const sr = ctx.sampleRate
  const gain = (v: number, to?: AudioNode) => {
    const g = ctx.createGain()
    g.gain.value = v
    if (to) g.connect(to)
    return g
  }
  const out = gain(1, ctx.destination) // mute and pause duck
  const clip = ctx.createWaveShaper()
  clip.curve = softClip()
  clip.connect(out)
  // Chrome's compressor adds its own make-up gain; the trim takes it back
  const limit = ctx.createDynamicsCompressor()
  limit.threshold.value = -8; limit.knee.value = 4; limit.ratio.value = 16; limit.attack.value = 0.002; limit.release.value = 0.18
  limit.connect(gain(0.72, clip))
  const muffle = ctx.createBiquadFilter()
  muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = 0.5
  muffle.connect(limit)

  const toBuffer = (data: Float32Array<ArrayBuffer>, rate = sr) => {
    const b = ctx.createBuffer(1, data.length, rate)
    b.copyToChannel(data, 0)
    return b
  }

  // live contexts get every buffer from a worker: no synthesis on a frame. Offline renders and a failed worker make them here.
  const takes = new Map<SoundName, AudioBuffer[]>()
  const waiting = new Map<LayerName, (b: AudioBuffer) => void>()
  let worker: Worker | null = null
  const makeLayer = (name: LayerName) => {
    const channels = LAYERS[name](sr, rand)
    const b = ctx.createBuffer(channels.length, channels[0]!.length, sr)
    channels.forEach((c, i) => b.copyToChannel(c, i))
    return b
  }
  /** Calls `use` with a long buffer: at once offline, a moment later from the worker. */
  const layer = (name: LayerName, use: (b: AudioBuffer) => void) => {
    if (worker) waiting.set(name, use)
    else use(makeLayer(name))
  }
  if (typeof Worker !== 'undefined' && !(typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext)) {
    worker = new SynthWorker()
    worker.onmessage = ({ data }: MessageEvent<{ name: string; sr: number; channels: Float32Array<ArrayBuffer>[] }>) => {
      const b = ctx.createBuffer(data.channels.length, data.channels[0]!.length, data.sr)
      data.channels.forEach((c, i) => b.copyToChannel(c, i))
      if (data.name in LAYERS) return waiting.get(data.name as LayerName)?.(b)
      let list = takes.get(data.name as SoundName)
      if (!list) takes.set(data.name as SoundName, (list = []))
      list.push(b)
    }
    worker.onerror = () => {
      worker = null
      for (const [name, use] of waiting) use(makeLayer(name))
    }
  }

  const reverb = (name: LayerName) => {
    const conv = ctx.createConvolver()
    layer(name, (b) => (conv.buffer = b))
    conv.connect(muffle)
    return conv
  }
  const snowWet = gain(0.22, reverb('snowIr'))
  const caveWet = gain(0, reverb('caveIr'))

  const bus = (level: number, send: number) => {
    const g = gain(level, muffle)
    const s = gain(send)
    g.connect(s)
    s.connect(snowWet)
    s.connect(caveWet)
    return g
  }
  const sfx = bus(1.3, 0.7)
  const music = bus(0.98, 0.25)
  const beds = bus(1, 0.15)

  // ---- voices

  const playing = new Set<AudioBufferSourceNode | OscillatorNode>()
  const next = new Map<SoundName, number>()
  let live = 0, detune = 0

  const make = (name: SoundName) => {
    let list = takes.get(name)
    if (!list) takes.set(name, (list = []))
    const { make: synth, sr: rate = sr } = SOUNDS[name] as Sound
    list.push(toBuffer(synth(rate, rand), rate))
    return list
  }
  const queue = (Object.keys(SOUNDS) as SoundName[]).flatMap((n) => Array.from({ length: SOUNDS[n].v }, () => n))
    .map((n, i, all) => ({ n, k: all.slice(0, i).filter((x) => x === n).length }))
    .sort((a, b) => a.k - b.k) // one take of everything first

  /** Synthesises one pending take; call once per frame until the bank is full. */
  function warm(): boolean {
    if (worker) return false
    const job = queue.shift()
    if (!job) return false
    if ((takes.get(job.n)?.length ?? 0) < SOUNDS[job.n].v) make(job.n)
    return true
  }

  /** Takes ownership of a source and the nodes behind it until the source ends. */
  function own(src: AudioBufferSourceNode | OscillatorNode, ...nodes: AudioNode[]): void {
    live += nodes.length + 1
    playing.add(src)
    src.detune.value = detune
    src.onended = () => {
      playing.delete(src)
      src.disconnect()
      for (const n of nodes) n.disconnect()
      live -= nodes.length + 1
    }
  }

  function playBuffer(buffer: AudioBuffer, level: number, o: PlayOpts = {}): AudioBufferSourceNode {
    const when = Math.max(o.when ?? 0, ctx.currentTime)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = o.rate ?? 1
    const g = gain(level)
    src.connect(g)
    const chain: AudioNode[] = [g]
    let tail: AudioNode = g
    if (o.pan) {
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, o.pan))
      tail.connect(p)
      chain.push((tail = p))
    }
    tail.connect(o.bus ?? sfx)
    own(src, ...chain)
    src.start(when)
    return src
  }

  /** Plays the next take of a bank sound. Drops quiet ones when too much is already sounding. */
  function play(name: SoundName, o: PlayOpts = {}): AudioBufferSourceNode | undefined {
    const s = SOUNDS[name]
    const level = s.gain * (o.gain ?? 1)
    if (playing.size > MAX_VOICES && level < 0.3) return
    let list = takes.get(name)
    if (!list?.length) {
      if (worker) return // ready within the first second; a stall would be worse than one missing sound
      list = make(name)
    }
    const i = next.get(name) ?? 0
    next.set(name, i + 1)
    return playBuffer(list[i % list.length]!, level, o)
  }

  /** Slow motion: everything sags in pitch, including notes already sounding. */
  function setDetune(cents: number): void {
    detune = cents
    for (const s of playing) s.detune.setTargetAtTime(cents, ctx.currentTime, 0.08)
  }

  return {
    ctx, rand, gain, layer, out, muffle, sfx, music, beds, snowWet, caveWet,
    play, playBuffer, own, toBuffer, warm, setDetune,
    get live() { return live },
    get voices() { return playing.size },
    stopAll() { for (const s of playing) s.stop() },
  }
}

export type Engine = ReturnType<typeof createEngine>
