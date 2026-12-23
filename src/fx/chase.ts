import { clamp, damp, rng, smoothstep } from '../util/math.ts'

export const START_GAP = 90
export const TITLE_GAP = 220
export const MAX_GAP = 110
const CLOSING = 29 // m/s, on a fallen goat

/** What a step changed, so the caller can emit events. */
export interface ChaseEvents { surge?: boolean; caught?: boolean }

/**
 * Pure avalanche logic: where the front is along the track.
 * `const c = new Chase(seed); c.reset(s); const e = c.step(dt, s, distance, phase)`, then read front/gap/threat/surge.
 */
export class Chase {
  front = 0
  gap = TITLE_GAP
  threat = 0
  surge = false
  speed = 0
  caught = false
  #seed: number
  #r: () => number = Math.random
  #timer = 0 // seconds until the surge starts or ends
  #last = 0 // player s of the step before
  #pace = 0 // how fast the player is making ground, smoothed
  #age = 0 // seconds since the chase began
  #running = false
  #rest = 0 // where the front settles after catching

  constructor(seed: number) {
    this.#seed = seed
  }

  reset(playerS: number): void {
    this.#r = rng(this.#seed * 31 + 5)
    this.#timer = 18
    this.#last = playerS
    this.#age = this.#pace = 0
    this.front = playerS - TITLE_GAP
    this.gap = TITLE_GAP
    this.threat = 0
    this.surge = false
    this.speed = 0
    this.caught = false
    this.#running = false
  }

  step(dt: number, playerS: number, distance: number, phase: 'title' | 'run' | 'over'): ChaseEvents {
    const out: ChaseEvents = {}
    if (this.caught) {
      // rolls over and past the player, then settles
      const before = this.front
      this.front += (this.#rest - this.front) * (1 - Math.exp(-1.1 * dt))
      this.speed = dt > 0 ? (this.front - before) / dt : 0
    } else if (phase === 'title') {
      this.front = playerS - TITLE_GAP
      this.speed = 0
    } else if (phase === 'run') {
      if (!this.#running) {
        this.#running = true
        this.front = playerS - START_GAP
      }
      // a remount past a hole moves the player in one step: the wall comes along, a fall never pays
      if (playerS - this.#last > 8) this.front += playerS - this.#last
      else if (dt > 0) this.#pace = damp(this.#pace, (playerS - this.#last) / dt, 4, dt)
      this.#age += dt
      this.#timer -= dt
      // no lunge at a goat that is down or already has it on his heels
      if (this.#timer <= 0 && !this.surge && (this.gap < 55 || this.#pace < 18)) this.#timer = 3
      if (this.#timer <= 0) {
        this.surge = !this.surge
        this.#timer = this.surge ? 6 : 19 + this.#r() * 20 // 25..45 s from one surge start to the next
        out.surge = this.surge
      }
      const gap = playerS - this.front
      const ramp = smoothstep(300, 5000, distance)
      let v = 14 + 8 * smoothstep(0, 1000, distance) + 7 * ramp // 14 m/s at the start, 22 at 1 km, 29 at 5 km
      // rubber band: hurries after a goat that gallops away. One lying in the snow is closed on at a fixed
      // speed instead, so a fall costs about the same whenever and however far ahead it happens
      const down = smoothstep(22, 12, this.#pace)
      v += Math.max(0, gap - 30) * 0.22 * (1 - down)
      v += Math.max(0, CLOSING - v) * down * smoothstep(4, 9, this.#age) * smoothstep(8, 45, gap)
      // a surge is a lunge from far back that dies out near the goat: riding cleanly survives it, a mistake does not
      if (this.surge) v += Math.max(0, 31 + 3 * ramp - v) * smoothstep(10, 60, gap)
      v *= 0.5 + 0.5 * smoothstep(0, 10, this.#age) // gathers itself while the goat gets going
      v *= 0.9 + 0.1 * smoothstep(5, 25, gap) // and hesitates on the player's heels
      this.speed = v
      this.front = Math.max(this.front + v * dt, playerS - MAX_GAP)
      if (playerS - this.front < 2) {
        this.caught = true
        this.#rest = playerS + 34
        out.caught = true
        if (this.surge) { this.surge = false; out.surge = false }
      }
    }
    this.#last = playerS
    this.gap = playerS - this.front
    this.threat = phase === 'title' ? 0 : clamp(smoothstep(110, 5, this.gap), 0, 1)
    return out
  }
}
