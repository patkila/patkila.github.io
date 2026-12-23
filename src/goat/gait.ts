import { clamp, lerp, smoothstep } from '../util/math.ts'

/**
 * Footfall timing for walk, trot and bounding gallop, blended by ground speed.
 * The body moves `stride` metres per cycle and a hoof is down for `duty` of it, so a planted hoof
 * travels duty*stride backwards: exactly the ground speed, no sliding. The gallop caps the cadence, so
 * its strides get long and the hooves skid a little in the snow.
 */
export interface Gait {
  stride: number
  duty: number
  offset: number[] // phase of touchdown per leg, FL FR BL BR (BL = 0)
  lift: number // swing height
  trot: number // 0..1 weights for body motion
  gallop: number
}

const WALK = [0.25, 0.75, 0, 0.5]
const TROT = [0.5, 1, 0, 0.5]
const GALLOP = [0.42, 0.52, 0, 0.08] // hinds drive, fronts catch, then a gathered flight until the hinds land
const CADENCE = 3.4 // most strides per second
/** Longest stroke a planted hoof can travel. */
const STROKE = 0.84

export const createGait = (): Gait => ({ stride: 1, duty: 0.6, offset: [...WALK], lift: 0.08, trot: 0, gallop: 0 })

export function gaitAt(speed: number, out: Gait): Gait {
  const t = smoothstep(1.6, 3.6, speed), g = smoothstep(4.5, 8.5, speed)
  out.trot = t * (1 - g)
  out.gallop = g
  out.stride = lerp(lerp(0.85, 1.35, t), Math.max(1.4 + speed * 0.11, speed / CADENCE), g)
  out.duty = lerp(Math.min(lerp(0.64, 0.46, t), 0.82 / out.stride), 0.24, g)
  out.lift = lerp(lerp(0.09, 0.16, t), 0.25, g)
  for (let i = 0; i < 4; i++) out.offset[i] = lerp(lerp(WALK[i]!, TROT[i]!, t), GALLOP[i]!, g)
  return out
}

export interface Step { stance: boolean; x: number; lift: number }

/** Where leg `i` is at body phase `phase`: x is the hoof's offset behind its neutral spot, in metres. */
export function footStep(gait: Gait, i: number, phase: number, out: Step): Step {
  let c = (phase - gait.offset[i]!) % 1
  if (c < 0) c += 1
  const reach = Math.min(gait.duty * gait.stride, STROKE) / 2
  if (c < gait.duty) {
    out.stance = true
    out.x = lerp(-reach, reach, c / gait.duty)
    out.lift = 0
  } else {
    const s = (c - gait.duty) / (1 - gait.duty)
    out.stance = false
    out.x = lerp(reach, -reach, smoothstep(0, 1, clamp(s * 1.08 - 0.04, 0, 1)))
    out.lift = Math.sin(Math.PI * Math.pow(s, 0.75)) // 0..1, peaks early: flick up, reach, set down
  }
  return out
}

// Body over one gallop cycle, ten samples each: heave in metres, pitch in radians (nose up), and the
// spine from -1 (stretched, hollow) to 1 (gathered, arched). Front hooves slam down between 0.4 and 0.6.
export const HEAVE = [0.05, 0.022, 0.006, 0.006, -0.012, -0.042, -0.055, -0.032, 0.02, 0.064]
export const PITCH = [0.09, 0.122, 0.075, 0, -0.04, -0.11, -0.122, -0.07, -0.01, 0.045]
export const ARCH = [0.55, 0, -0.55, -0.95, -0.8, -0.3, 0.1, 0.55, 0.95, 1]

/** Periodic Catmull-Rom through evenly spaced samples; c is the cycle phase. */
export function cycle(keys: readonly number[], c: number): number {
  const n = keys.length, x = (((c % 1) + 1) % 1) * n, i = Math.floor(x), t = x - i
  const a = keys[(i + n - 1) % n]!, b = keys[i % n]!, d = keys[(i + 1) % n]!, e = keys[(i + 2) % n]!
  return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)))
}
