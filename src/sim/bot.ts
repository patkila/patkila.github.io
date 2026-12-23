import type { Game, Obstacle, System } from '../contract.ts'
import { BLEND, type Section } from '../track.ts'
import { clamp, hash2 } from '../util/math.ts'
import { createInputState } from './input.ts'

/**
 * Autopilot that only writes game.input, playing like a good human: clean lines, kickers, wall rides, loops in the
 * tube, the odd flip. airLeft() is the sim's predicted seconds to touchdown.
 */
export function createBot(game: Game, airLeft: () => number): System {
  const sec: Section = { floor: 0, R: 0, a: 0, h: 0 }
  let prevU = 0, vu = 0, target = 0, think = 0
  let charge = 0, ramWait = 0, flips = 0
  let trick = 0, trickTime = 0, wasAir = false
  let loop = 0, loopDir = 1, loopWait = 0, side = 1

  function reset(): void {
    prevU = vu = target = think = charge = ramWait = flips = trick = trickTime = loop = loopWait = 0
    wasAir = false
    side = loopDir = 1
    Object.assign(game.input, createInputState())
  }

  /** Cheapest lane ahead: away from solids, towards things to smash and kickers to fly off. */
  function lane(s: number, u: number, v: number, limit: number, obs: Obstacle[]): number {
    const feats = game.track.features(s - 14, s + v * 1.5)
    const kickers = feats.filter((f) => f.kind === 'kicker' && f.s1 > s + 4)
    // a kicker that lands him in the next crevasse is a trap, not a treat
    const traps = kickers.filter((k) => game.track.features(k.s1 + 12, k.s1 + 75).some((f) => f.kind === 'pit' && f.u0 < -12))
    let best = 0, bestCost = Infinity
    for (let x = -limit; x <= limit; x += 1.1) {
      let cost = Math.abs(x - u) * 0.09 + Math.abs(x) * 0.07 + Math.abs(x - target) * 0.05
      for (const o of obs) {
        const ahead = o.s - s
        if (o.gone || ahead < 1) continue
        // where he will be when he gets there, not just where the lane ends up
        const at = u + (x - u) * clamp(ahead / (v * 0.55), 0, 1)
        const d = Math.min(Math.abs(o.u - x), Math.abs(o.u - at) + 0.3)
        const need = o.radius + 1.5
        // soft things pay if he can headbutt them, and trip him if he cannot
        if (!o.solid) cost += d < need ? (ramWait <= ahead / v ? -0.25 : 1.2) : 0
        else if (d < need) cost += 6 + 14 * Math.max(0, 1 - ahead / (v * 1.7))
        else if (d < need + 1.5) cost += 1.2
      }
      for (const k of kickers) {
        if (k.kind !== 'kicker') continue
        const off = Math.abs(k.u - x)
        if (traps.includes(k)) cost += off < k.halfWidth + 2 ? 4 : 0
        else if (off < k.halfWidth * 0.6) cost -= 1.1
      }
      if (cost < bestCost) {
        bestCost = cost
        best = x
      }
    }
    return best
  }

  function update(dt: number): void {
    const inp = game.input
    Object.assign(inp, createInputState())
    const p = game.player
    if (game.phase !== 'run' || p.mode === 'crash' || p.mode === 'buried' || dt <= 0) {
      charge = trickTime = loop = 0
      // get up: mash jump, five presses a second like anybody
      if (p.mode === 'crash') inp.jump = p.modeTime % 0.2 < 0.1
      return
    }
    const { s, u } = p
    const v = Math.max(p.speed, 8)
    const du = u - prevU
    if (Math.abs(du) < 5) vu += (du / dt - vu) * (1 - Math.exp(-14 * dt))
    prevU = u
    const zone = game.track.zoneAt(s)
    const ahead = game.track.section(s + v * 0.8, sec)
    const tube = ahead.a > 2.6
    const air = p.mode === 'air'
    ramWait -= dt
    loopWait -= dt
    inp.throttle = tube ? 0.85 : 1

    const obs = game.obstacles.near(s, s + v * 1.7)
    const feats = game.track.features(s - 3, s + Math.max(70, v * 2.6))
    const pit = feats.find((f) => f.kind === 'pit' && f.s1 > s + 0.5)
    const across = pit?.kind === 'pit' && pit.u0 < -ahead.floor - 4 && pit.u1 > ahead.floor + 4
    const floorPit = pit?.kind === 'pit' && !across ? pit : undefined

    think -= dt
    if (think <= 0) {
      think = 0.08
      const limit = Math.min(ahead.floor + ahead.R * 0.3, ahead.floor + ahead.R * ahead.a + ahead.h - 3)
      target = lane(s, u, v, tube ? Math.min(limit, 4) : limit, obs)
    }
    let want = target
    const nextGorge = zone.kind === 'gorge' || (game.track.zoneAt(s + 40).kind === 'gorge' && s + 40 > zone.s1 + BLEND * 0.5)
    if (floorPit && floorPit.s0 - s < Math.max(45, v * 1.8)) {
      // missing floor: get up on a wall
      if (Math.abs(u) > 2) side = Math.sign(u)
      want = side * (tube ? floorPit.u1 + 4 : ahead.floor + ahead.R * 1.05)
      inp.throttle = 1
    } else if (nextGorge) {
      want = side * (ahead.floor + ahead.R * 1.05)
    } else if (Math.abs(u) > 2) side = Math.sign(u)

    // a full barrel roll when the tube ahead is whole
    // showing off only with room behind
    if (loop <= 0 && loopWait <= 0 && tube && game.avalanche.gap > 55 && !game.avalanche.surge && game.track.section(s + 70, sec).a > 3 && Math.abs(u) < 3 && v > 17
      && !(pit && pit.s0 - s < 90) && obs.every((o) => !o.solid || o.gone || o.s - s > 30)) {
      loop = 3.4
      loopDir = hash2(zone.index, flips++, game.track.seed) < 0.5 ? -1 : 1
    }
    // ice answers late, so lead it: less pull, more damping
    const slick = p.ice > 0.5
    let steer = clamp((want - u) * (slick ? 0.13 : 0.22) - vu * (slick ? 0.085 : 0.05), -1, 1)
    if (loop > 0) {
      loop -= dt
      steer = loopDir
      // done once he is back over the floor
      if (loop < 1.8 && Math.abs(u) < 5 && Math.sign(u || 1) === -loopDir) loop = 0
      if (loop <= 0) loopWait = 4
    } else if (p.wallrun && Math.abs(want) > ahead.floor + ahead.R * 0.6) {
      // hold the height: lean up-wall
      steer = clamp((want - u) * 0.3 - vu * 0.09, -1, 1)
    }
    inp.steer = steer

    // jumps: crevasses at the lip, and anything he cannot steer around
    let hold = false
    if (across && pit) {
      const d = pit.s0 - s
      hold = d > 1.2 + v * 0.02 && d < v * 0.55
    }
    if (!across && !tube && !air) {
      const wall = obs.find((o) => o.solid && !o.gone && o.s - s > 2 && o.s - s < v * 0.5 && o.height < 2.2
        && Math.abs(o.u - (u + vu * ((o.s - s) / v))) < o.radius + 0.6)
      if (wall) hold = wall.s - s > v * 0.22
    }
    charge = hold ? charge + dt : 0
    inp.jump = hold

    // headbutt whatever soft is right in front; a rock or a pine only to save himself from riding into it
    if (ramWait <= 0 && !air && obs.some((o) => !o.gone && o.s - s > 1 && (o.solid
      ? (o.kind === 'rock' || o.kind === 'pine') && o.s - s < v * 0.2 && Math.abs(o.u - u) < o.radius
      : o.s - s < v * 0.3 && Math.abs(o.u - u) < o.radius + 0.6))) {
      inp.ram = true
      ramWait = 1.2
    }

    // a flip or a spin when there is plenty of air
    if (air && !wasAir) trick = 0
    if (air && trick === 0 && p.airTime > 0.08 && p.airTime < 0.4 && airLeft() > 0.95 && !tube && !nextGorge) {
      const roll = hash2(Math.floor(s / 10), 3, game.track.seed)
      trick = roll < 0.4 ? -1 : roll < 0.55 ? 1 : roll < 0.75 ? 2 : 3
      trickTime = trick === 2 ? 0.66 : 0.72
    }
    if (air && trickTime > 0) {
      trickTime -= dt
      // the first frame stays neutral so the sim arms the axis
      if (Math.abs(trick) === 1) inp.pitch = trick
      else if (trick === 2) inp.spin = side
      inp.throttle = 0.6
      if (inp.spin) inp.steer = inp.spin * 0.3
    } else if (air) {
      inp.spin = 0
    }
    if (!air) trickTime = 0
    wasAir = air
    inp.bleat = air && p.airTime > 1.1
  }

  return { reset, update }
}
