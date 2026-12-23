import * as THREE from 'three'
import { clamp, lerp, smoothstep } from '../util/math.ts'

/**
 * The avalanche ending as a timeline over seconds since it swallowed him: bowled over, under the snow
 * with only the horn tips out, then at 3.5 s his head bursts up, shakes, looks around, blinks and bleats.
 * `buriedAt(t)` returns how deep and how he holds himself; the pose and the model apply it.
 */
export interface Buried {
  depth: number // metres the goat sits below the snow
  rear: number // nose-up tilt about the neck, so only head and neck come out of the hole
  roll: number // tumble angle while bowled over
  up: number // 0 under .. 1 head out
  headPitch: number // nose down is negative
  yaw: number // neck and head turn, radians
  shake: number // head roll while throwing the snow off
  lid: number // 0 open .. 1.8 shut
  kick: number // 0..1 legs flailing
}

export const POP = 3.5
export const BLEAT = 4.95
const TIPS_OUT = 1.78 // depth that leaves only the horn tips showing
const HEAD_OUT = 1.1

/** `gaze` is the yaw towards whoever is watching: he ends up staring at them. */
export function buriedAt(t: number, gaze: number, out: Buried): Buried {
  const tumble = smoothstep(0, 0.55, t)
  const s = clamp((t - POP) / 0.45, 0, 1)
  const pop = s && 1 + 2.7 * (s - 1) ** 3 + 1.7 * (s - 1) ** 2 // overshoots, then settles
  out.depth = lerp(TIPS_OUT * smoothstep(0.1, 0.55, t), HEAD_OUT, pop)
  out.rear = 0.95 * pop
  out.roll = tumble < 1 ? tumble * Math.PI * 2 : 0
  out.kick = 1 - smoothstep(0.35, 0.6, t)
  out.up = smoothstep(POP, POP + 0.2, t)
  // nose down under the snow so the tips stand highest
  out.headPitch = lerp(-0.5 + 0.03 * Math.sin(t * 2.3), -0.72, out.up)
  const shaking = smoothstep(POP + 0.15, POP + 0.3, t) * smoothstep(POP + 1, POP + 0.5, t)
  out.shake = Math.sin(t * 33) * 0.5 * shaking
  // look one way, the other, then stare
  const left = smoothstep(4.3, 4.45, t) - smoothstep(4.95, 5.15, t)
  const right = smoothstep(4.95, 5.15, t) - smoothstep(5.7, 5.95, t)
  out.yaw = (left * 0.75 - right * 0.75) + gaze * smoothstep(5.7, 6, t)
  const blink = (at: number) => Math.max(0, 1 - Math.abs(t - at) / 0.09)
  const slow = (t - 6.4) % 2.9
  // shut against the snow, then narrowed: indignant
  out.lid = t < POP + 0.3 ? 1.8 : clamp(0.55 + 1.4 * (blink(4.62) + blink(4.82) + blink(6.2) + Math.max(0, 1 - Math.abs(slow - 1.4) / 0.1)), 0, 1.8)
  return out
}

function lump(radius: number, x: number, y: number, z: number, flat: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 2)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i)
    const k = 1 + 0.22 * Math.sin((px * 61 + seed) / radius * 0.06) * Math.sin(py * 3.1 / radius + seed) * Math.sin(pz * 2.7 / radius)
    pos.setXYZ(i, px * k + x, py * k * flat + y, pz * k + z)
  }
  g.computeVertexNormals()
  return g
}

/** Snow sitting on his head (goat rest space) and the broken heap he comes up through. */
export function snowGeometry(): { cap: THREE.BufferGeometry[]; heap: THREE.BufferGeometry[] } {
  const cap = [
    lump(0.05, 0.004, 1.505, -0.815, 0.55, 1), lump(0.028, -0.05, 1.49, -0.85, 0.6, 2), lump(0.014, 0.008, 1.405, -0.965, 0.5, 3),
    lump(0.014, -0.004, 1.34, -1.045, 0.5, 4), lump(0.028, 0.17, 1.43, -0.745, 0.5, 5), lump(0.022, -0.12, 1.437, -0.758, 0.5, 6),
    lump(0.045, 0.02, 1.3, -0.56, 0.6, 7),
  ]
  // broken slabs thrown out round the neck, origin on the snow surface
  const heap = Array.from({ length: 30 }, (_, i) => {
    const a = i * 2.399, far = (i * 0.618) % 1, d = 0.16 + 0.34 * far * far
    return lump(0.02 + 0.085 * ((i * 0.37) % 1) * (1 - far * 0.6), Math.cos(a) * d, 0, Math.sin(a) * d * 1.15, 0.45 + 0.4 * ((i * 0.83) % 1), i)
  })
  return { cap, heap }
}
