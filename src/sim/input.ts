import type { Game, InputState } from '../contract.ts'
import { clamp, damp } from '../util/math.ts'
import { H } from './body.ts'

export const createInputState = (): InputState => ({
  steer: 0, throttle: 0, brake: 0, jump: false, ram: false, bleat: false, pitch: 0, spin: 0,
})

/**
 * Keyboard and standard gamepad into `game.input`: call update(dt) once per frame before stepping.
 * Safe to construct without a window (Node), where it only ever writes the hands-off values.
 */
export function createInput(game: Game): { update(dt: number): void; reset(): void } {
  const down = new Set<string>()
  const tapped = new Map<string, number>() // seconds a press still counts, so a tap shorter than a frame is not lost
  if (typeof window !== 'undefined') {
    addEventListener('keydown', (e) => {
      down.add(e.code)
      tapped.set(e.code, H)
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
    })
    addEventListener('keyup', (e) => down.delete(e.code))
    addEventListener('blur', () => down.clear())
  }
  const held = (code: string) => down.has(code) || tapped.has(code)
  const key = (a: string, b?: string) => (held(a) || (b !== undefined && held(b)) ? 1 : 0)
  let steer = 0
  let wasBack = 0, flipKey = false // S pressed in the air is a flip, and stays one until released

  return {
    reset() {
      steer = 0
      flipKey = false
      Object.assign(game.input, createInputState())
    },
    update(dt) {
      const i = game.input
      const up = key('KeyW', 'ArrowUp'), back = key('KeyS', 'ArrowDown')
      flipKey = back > 0 && (flipKey || (!wasBack && game.player.mode === 'air'))
      wasBack = back
      const slowing = flipKey ? 0 : back
      const x = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft')
      if (x * steer < 0) steer = 0 // a change of direction starts from the middle, not from the old side
      steer = damp(steer, x, 22, dt)
      let st = steer, pi = up - back, sp = x // pitch and spin stay raw: air.ts eases the rotation itself
      let throttle = slowing ? 0 : up ? 1 : 0.6
      let brake = slowing
      let jump = key('Space') > 0, ram = key('ShiftLeft', 'ShiftRight') > 0, bleat = key('KeyB') > 0

      const pad = typeof navigator !== 'undefined' ? navigator.getGamepads?.().find((g) => g?.mapping === 'standard') : null
      if (pad) {
        const dead = (v = 0) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85)
        const ax = dead(pad.axes[0]), ay = dead(pad.axes[1])
        const rt = pad.buttons[7]?.value ?? 0, lt = pad.buttons[6]?.value ?? 0
        if (ax) { st = ax; sp = ax }
        if (ay) pi = -ay
        if (rt > 0.05) throttle = 0.6 + 0.4 * rt
        if (lt > 0.05) { brake = lt; throttle = 0 }
        jump ||= !!pad.buttons[0]?.pressed
        ram ||= !!(pad.buttons[2]?.pressed || pad.buttons[5]?.pressed)
        bleat ||= !!pad.buttons[3]?.pressed
      }

      i.steer = clamp(st, -1, 1)
      i.spin = clamp(sp, -1, 1)
      i.pitch = clamp(pi, -1, 1)
      i.throttle = throttle
      i.brake = brake
      i.jump = jump
      i.ram = ram
      i.bleat = bleat

      // gone once a physics step has surely seen it, and never kept through a pause (dt 0)
      for (const [code, left] of tapped) {
        if (dt && left - dt > 1e-6) tapped.set(code, left - dt)
        else tapped.delete(code)
      }
    },
  }
}
