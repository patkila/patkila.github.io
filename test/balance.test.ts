import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { createGame } from '../src/contract.ts'
import { Chase } from '../src/fx/chase.ts'
import { Placement } from '../src/props/placement.ts'
import { createSim, type Pilot } from '../src/sim/index.ts'
import { Track } from '../src/track.ts'

/**
 * Is it a game? Sim, avalanche and obstacle placement together, wired the way fx and props wire them.
 * SIM_STATS=1 prints every run; START=n plays the n-th restart of each mountain instead of the first run.
 */
const DT = 1 / 60
Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 })

type Player = 'w' | 'none' | 'bot'
const SEEDS = [1, 2, 3, 4, 5, 6]

function play(seed: number, who: Player, metres: number, seconds = metres / 8) {
  const track = new Track(seed)
  const game = createGame(null as never, track, 'high')
  game.startS = track.start(Number(process.env['START'] ?? 0))
  const placement = new Placement(track)
  placement.clear(game.startS)
  game.obstacles = { near: (a, b) => placement.near(a, b), smash: (o) => { o.gone = true } }
  const chase = new Chase(seed)
  chase.reset(game.startS)
  const sim = createSim(game, { pilot: (who === 'bot' ? 'bot' : 'none') satisfies Pilot })
  game.phase = 'run'
  // what the keyboard writes: nothing held is a 0.6 gallop, W is flat out
  game.input.throttle = who === 'w' ? 1 : 0.6
  game.input.pitch = who === 'w' ? 1 : 0

  const crashes: string[] = []
  const costs: { cause: string; cost: number }[] = []
  let down: { cause: string; gap: number; until: number } | null = null
  let time = 0, gapSum = 0, minGap = Infinity, maxCombo = 1, caught = false, surgeMin = Infinity, surges = 0
  game.events.on('crash', (e) => {
    crashes.push(`${e.cause}@${game.score.distance.toFixed(0)}/${game.avalanche.gap.toFixed(0)}`)
    down = { cause: e.cause, gap: game.avalanche.gap, until: Infinity }
  })
  game.events.on('remount', () => { if (down) down.until = time + 3 })
  game.events.on('caught', () => { caught = true })
  while (!caught && game.score.distance < metres && time < seconds) {
    sim.update(DT)
    const e = chase.step(DT, game.player.s, game.score.distance, game.phase)
    Object.assign(game.avalanche, { front: chase.front, gap: chase.gap, threat: chase.threat, surge: chase.surge })
    if (e.surge !== undefined) { game.events.emit('surge', { on: e.surge }); if (e.surge) surges++ }
    if (e.caught) game.events.emit('caught', {})
    time += DT
    gapSum += chase.gap * DT
    minGap = Math.min(minGap, chase.gap)
    if (surges === 1 && chase.surge) surgeMin = Math.min(surgeMin, chase.gap)
    maxCombo = Math.max(maxCombo, game.score.combo)
    const d = down as { cause: string; gap: number; until: number } | null
    if (d && time >= d.until) {
      costs.push({ cause: d.cause, cost: d.gap - chase.gap })
      down = null
    }
  }
  const r = {
    distance: game.score.distance, caught, gap: gapSum / time, minGap, surgeMin, maxCombo,
    speed: game.score.distance / time, style: game.score.style, crashes, costs,
  }
  if (process.env['SIM_STATS']) {
    console.log(who, seed, `${r.distance.toFixed(0)} m ${caught ? 'caught' : 'alive'} v ${r.speed.toFixed(1)} gap ${r.gap.toFixed(0)} min ${minGap.toFixed(0)} surge1 ${surgeMin.toFixed(0)} x${maxCombo} style ${r.style}`,
      crashes.join(' '), costs.map((c) => `${c.cause[0]}${c.cost.toFixed(0)}`).join(' '))
  }
  return r
}

const table = (who: Player, metres: number) => SEEDS.map((seed) => ({ seed, ...play(seed, who, metres) }))
const line = (runs: ReturnType<typeof table>) => runs.map((r) => `${r.seed}:${r.distance.toFixed(0)}`).join(' ')

test('holding only W dies between 700 and 2000 m on every seed', () => {
  const runs = table('w', 5000)
  for (const r of runs) assert.ok(r.caught && r.distance >= 700 && r.distance <= 2000, line(runs))
})

test('touching nothing dies too, never before 400 m, and builds no combo to speak of', () => {
  const runs = table('none', 5000)
  for (const r of runs) {
    assert.ok(r.caught && r.distance >= 400, line(runs))
    assert.ok(r.maxCombo <= 2, `seed ${r.seed} reached x${r.maxCombo}`)
  }
})

test('riding well passes 4000 m on four seeds of six, with the wall 30 to 70 m behind on average', () => {
  const runs = table('bot', 4000)
  const through = runs.filter((r) => r.distance >= 4000)
  assert.ok(through.length >= 4, line(runs))
  const gap = through.reduce((a, r) => a + r.gap, 0) / through.length
  assert.ok(gap >= 30 && gap <= 70, `mean gap ${gap.toFixed(0)} m`)
})

/** Flat out into one prepared mistake at about 290 m: what it costs in metres of gap, 3 s after getting up. */
function price(cause: 'obstacle' | 'landing' | 'pit', mash: boolean) {
  const track = new Track(1)
  const game = createGame(null as never, track, 'high')
  const tree = { id: 1, kind: 'pine' as const, s: 290, u: 0, radius: 1, height: 4, solid: true, points: 0, gone: false }
  const pos = track.surface(290, 0, new THREE.Vector3()), up = track.normalAt(290, 0, new THREE.Vector3())
  game.obstacles = { near: () => (cause === 'obstacle' ? [{ ...tree, pos, up }] : []), smash() {} }
  // open snow, apart from the hole under test
  const pit = { kind: 'pit' as const, s0: 290, s1: 324, u0: -80, u1: 80, depth: 30 }
  const holes = cause === 'pit' ? [pit] : []
  track.features = (a, b) => holes.filter((f) => f.s1 >= a && f.s0 <= b)
  const bump = track.bump.bind(track)
  track.bump = (s, u) => (holes.length && s > pit.s0 && s < pit.s1 ? -30 : bump(s, u))

  const chase = new Chase(1)
  chase.reset(game.startS)
  const sim = createSim(game, { pilot: 'none' })
  game.phase = 'run'
  game.input.throttle = 1
  let time = 0, before = 0, at = Infinity, up2 = Infinity, seen = ''
  game.events.on('crash', (e) => { seen = e.cause; before = chase.gap; at = time })
  game.events.on('remount', () => { up2 = time })
  while (time < up2 + 3 && time < 30) {
    // a botched landing: a jump with the back flip held until it goes wrong
    if (cause === 'landing' && at === Infinity) {
      game.input.jump = game.player.s > 240 && game.player.s < 270
      game.input.pitch = game.player.mode === 'air' && game.player.airTime > 0.3 ? -1 : 0
    } else game.input.pitch = 0
    if (at !== Infinity) game.input.jump = mash && game.player.mode === 'crash' && time % 0.2 < 0.1
    game.input.steer = game.player.mode === 'ride' ? Math.max(-1, Math.min(1, -game.player.u * 0.3)) : 0
    sim.update(DT)
    chase.step(DT, game.player.s, game.score.distance, 'run')
    Object.assign(game.avalanche, { gap: chase.gap, front: chase.front })
    time += DT
  }
  assert.equal(seen, cause)
  return { cost: before - chase.gap, down: up2 - at, before }
}

test('every crash costs 30 to 45 m of gap, and mashing jump buys some of it back', () => {
  for (const cause of ['obstacle', 'landing', 'pit'] as const) {
    const lazy = price(cause, false), quick = price(cause, true)
    const at = `${cause}: ${lazy.cost.toFixed(0)} m and ${quick.cost.toFixed(0)} m mashed, from a gap of ${lazy.before.toFixed(0)} m`
    if (process.env['SIM_STATS']) console.log(at, `down ${lazy.down.toFixed(2)} / ${quick.down.toFixed(2)} s`)
    for (const c of [lazy.cost, quick.cost]) assert.ok(c >= 30 && c <= 45, at)
    assert.ok(quick.down < lazy.down - 0.3 && quick.cost < lazy.cost - 3, at)
  }
})

test('the first 25 seconds forgive a player who holds W or rides well, first surge included', () => {
  for (const who of ['w', 'bot'] as const) {
    for (const seed of SEEDS) {
      const r = play(seed, who, 1e9, 25)
      assert.ok(!r.caught, `${who} seed ${seed} caught at ${r.distance.toFixed(0)} m, ${r.crashes.join(' ')}`)
    }
  }
})
