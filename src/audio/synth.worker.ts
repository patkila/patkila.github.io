/** Synthesises the noise loops, reverb impulses and the sound bank off the main thread, one message per buffer. */
import { rng } from '../util/math.ts'
import { SOUNDS, type Sound, type SoundName } from './bank.ts'
import { LAYERS, type LayerName } from './layers.ts'

/** The live context is opened at this rate, which a ConvolverNode buffer must match. */
const RATE = 48000
const rand = rng(1234)
const post = (name: string, sr: number, channels: Float32Array<ArrayBuffer>[]) =>
  postMessage({ name, sr, channels }, { transfer: channels.map((c) => c.buffer) })

for (const name of Object.keys(LAYERS) as LayerName[]) post(name, RATE, LAYERS[name](RATE, rand))
const names = Object.keys(SOUNDS) as SoundName[]
// one take of everything first
for (let k = 0; names.some((n) => k < SOUNDS[n].v); k++) {
  for (const name of names) {
    const s: Sound = SOUNDS[name]
    if (k >= s.v) continue
    const sr = s.sr ?? RATE
    post(name, sr, [s.make(sr, rand)])
  }
}
