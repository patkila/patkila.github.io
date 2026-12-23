import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { createGame, type Game, type Obstacle, type ObstacleField, type System } from '../src/contract.ts'
import { Placement } from '../src/props/placement.ts'
import { createSim, type Pilot } from '../src/sim/index.ts'
import { BLEND, Track, type ZoneKind } from '../src/track.ts'
import { rng } from '../src/util/math.ts'

const DT = 1 / 60
// createGame sizes its camera from the window
Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 })

/** Seeded rocks, pines and hay bales every few metres, avoiding pits. */
function stubField(track: Track): ObstacleField {
  const r = rng(track.seed + 999), all: Obstacle[] = []
  for (let s = 60; s < 5200; s += 11 + r() * 10) {
    const floor = track.section(s).floor
    const u = (r() * 2 - 1) * Math.max(floor - 1, 3)
    if (track.features(s - 14, s + 4).some((f) => f.kind === 'pit' || (f.kind === 'kicker' && Math.abs(f.u - u) < 7))) continue
    const solid = r() < 0.55
    const pos = track.surface(s, u, new THREE.Vector3()), up = track.normalAt(s, u, new THREE.Vector3())
    all.push({ id: all.length, kind: solid ? 'rock' : 'hay', s, u, pos, up, radius: 0.8, height: 1.2, solid, points: 50, gone: false })
  }
  return {
    near: (s0, s1) => all.filter((o) => o.s >= s0 && o.s <= s1),
    smash: (o) => { o.gone = true },
  }
}

function realField(track: Track): ObstacleField {
  const placement = new Placement(track)
  return { near: (s0, s1) => placement.near(s0, s1), smash: (o) => { o.gone = true } }
}

function setup(seed: number, o: { pilot?: Pilot; startS?: number; field?: (t: Track) => ObstacleField } = {}) {
  const track = new Track(seed)
  const game = createGame(null as unknown as THREE.WebGLRenderer, track, 'high')
  if (o.startS !== undefined) game.startS = o.startS
  if (o.field) game.obstacles = o.field(track)
  const sim = createSim(game, { pilot: o.pilot ?? 'none' })
  game.phase = 'run'
  return { game, sim, track }
}

const zoneStart = (track: Track, kind: ZoneKind) => track.zones(0, 6000).find((z) => z.kind === kind)!.s0 + BLEND + 4

/** Depth of the root under the undisturbed surface the hooves should be on. */
function under(game: Game): number {
  const { track, player: p } = game
  const c = track.project(p.pos, p.s, { s: 0, u: 0, height: 0, base: 0, theta: 0, point: new THREE.Vector3(), normal: new THREE.Vector3() })
  return c.base > -1 ? -c.height : 0
}

function ride(game: Game, sim: System, metres: number) {
  const p = game.player
  const stats = { time: 0, crashes: [] as string[], wall: 0, gorgeWall: 0, air: 0, tricks: new Map<string, number>(), depth: 0, maxS: p.s, stuck: 0, ms: 0 }
  game.events.on('crash', (e) => stats.crashes.push(`${e.cause}@${p.s.toFixed(0)} u${p.u.toFixed(1)} ${game.track.zoneAt(p.s).kind}`))
  game.events.on('trick', (e) => stats.tricks.set(e.name, (stats.tricks.get(e.name) ?? 0) + 1))
  const start = p.s
  const t0 = performance.now()
  while (p.s - start < metres && stats.time < metres / 8) {
    sim.update(DT)
    stats.time += DT
    const nums = [...p.pos.toArray(), ...p.quat.toArray(), ...p.up.toArray(), ...p.normal.toArray(), ...p.accel.toArray(), p.speed, p.height, game.score.style]
    assert.ok(nums.every(Number.isFinite), `NaN at s=${p.s}`)
    if (p.wallrun) {
      stats.wall += DT
      if (game.track.zoneAt(p.s).kind === 'gorge') stats.gorgeWall += DT
    }
    if (p.mode === 'air') stats.air += DT
    if (p.mode === 'ride') stats.depth = Math.max(stats.depth, under(game))
  }
  stats.ms = (performance.now() - t0) / (stats.time / DT)
  return { ...stats, metres: p.s - start, speed: (p.s - start) / stats.time }
}

for (const [label, field] of [['stub', stubField], ['real', realField]] as const) {
  test(`the bot rides 4 km over ${label} obstacles, seeds 1-5`, () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { game, sim } = setup(seed, { pilot: 'bot', field })
      const r = ride(game, sim, 4000)
      if (process.env['SIM_STATS']) {
        console.log(label, seed, `v ${r.speed.toFixed(1)} wall ${r.wall.toFixed(1)}/${r.gorgeWall.toFixed(1)}s air ${r.air.toFixed(0)}s depth ${r.depth.toFixed(2)} ${r.ms.toFixed(3)}ms/frame`,
          r.crashes, Object.fromEntries(r.tricks), Math.round(game.score.style))
      }
      const at = `${label} seed ${seed}: ${r.crashes.join(', ')}`
      assert.ok(r.metres >= 4000, `only ${r.metres.toFixed(0)} m, ${at}`)
      assert.ok(r.speed > 17, `average ${r.speed.toFixed(1)} m/s, ${at}`)
      assert.ok(r.crashes.length <= 8, `${r.crashes.length} crashes, ${at}`)
      assert.ok(r.depth < 0.6, `${r.depth.toFixed(2)} m under the snow, ${at}`)
      assert.ok(r.gorgeWall > 0, `no wall run in the gorge, ${at}`)
    }
  })
}

test('doing nothing on the opening slope for 10 s does not crash', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const { game, sim } = setup(seed)
    game.input.throttle = 0.6
    let crashes = 0
    game.events.on('crash', () => crashes++)
    for (let i = 0; i < 600; i++) sim.update(DT)
    assert.equal(crashes, 0, `seed ${seed}`)
    assert.ok(game.player.s > 150, `seed ${seed} only reached ${game.player.s}`)
    assert.ok(game.player.speed > 18 && game.player.speed < 32, `seed ${seed} at ${game.player.speed} m/s`)
  }
})

test('a charged jump clears a 15 m crevasse at 24 m/s', () => {
  const track = new Track(1)
  const gap = { kind: 'pit' as const, s0: 100, s1: 115, u0: -80, u1: 80, depth: 30 }
  const bump = track.bump.bind(track), features = track.features.bind(track)
  track.bump = (s, u) => (s > 90 && s < 125 ? (s > 100 && s < 115 ? -30 : 0) : bump(s, u))
  track.features = (a, b) => [gap, ...features(a, b)].filter((f) => f.s1 >= a && f.s0 <= b)
  const game = createGame(null as unknown as THREE.WebGLRenderer, track, 'high')
  game.startS = 40
  const sim = createSim(game, { pilot: 'none' })
  game.phase = 'run'
  const p = game.player
  let crashes = 0, speedAtLip = 0
  game.events.on('crash', () => crashes++)
  while (p.s < 130) {
    game.input.throttle = p.speed < 24 ? 1 : 0.3
    // held for 0.6 s, released just short of the edge
    game.input.jump = p.s > 84 && p.s < 98.5
    sim.update(DT)
    if (p.s < 100) speedAtLip = p.speed
    assert.ok(!crashes, `crashed at s=${p.s.toFixed(1)}`)
  }
  assert.ok(speedAtLip > 19 && speedAtLip < 27, `lip speed ${speedAtLip}`)
  for (let i = 0; i < 120; i++) sim.update(DT)
  assert.equal(p.mode, 'ride')
  assert.equal(crashes, 0)
})

test('riding into a crevasse drops him in and remounts him past it', () => {
  const track = new Track(1)
  const gap = { kind: 'pit' as const, s0: 100, s1: 190, u0: -80, u1: 80, depth: 30 }
  const bump = track.bump.bind(track), features = track.features.bind(track)
  track.bump = (s, u) => (s > 90 && s < 200 ? (s > 100 && s < 190 ? -30 : 0) : bump(s, u))
  track.features = (a, b) => [gap, ...features(a, b)].filter((f) => f.s1 >= a && f.s0 <= b)
  const game = createGame(null as unknown as THREE.WebGLRenderer, track, 'high')
  game.startS = 60
  const sim = createSim(game, { pilot: 'none' })
  game.phase = 'run'
  const seen: string[] = []
  game.events.on('crash', (e) => seen.push(e.cause))
  game.events.on('remount', () => seen.push('remount'))
  game.input.throttle = 1
  for (let i = 0; i < 360 && seen.length < 2; i++) sim.update(DT)
  assert.deepEqual(seen, ['pit', 'remount'])
  assert.ok(game.player.s > 190 && game.player.mode === 'ride', `s=${game.player.s}`)
})

test('a full tube loop is possible in the cave', () => {
  const probe = new Track(1)
  const s = zoneStart(probe, 'cave')
  const { game, sim } = setup(1, { startS: s })
  const p = game.player
  let looped = false, maxBank = 0
  game.events.on('trick', (e) => { looped ||= e.name === 'Loop-de-Goat' })
  for (let i = 0; i < 60 * 12 && !looped; i++) {
    game.input.throttle = 0.9
    game.input.steer = p.speed > 17 ? 1 : 0
    sim.update(DT)
    maxBank = Math.max(maxBank, Math.abs(p.theta))
  }
  assert.ok(looped, `no loop, max bank ${maxBank.toFixed(2)} at s=${p.s.toFixed(0)}`)
})

test('reset restores a fresh run at a new start', () => {
  const { game, sim } = setup(1, { pilot: 'bot', field: stubField })
  for (let i = 0; i < 900; i++) sim.update(DT)
  game.startS = 500
  sim.reset()
  assert.ok(Math.abs(game.player.s - 500) < 0.5)
  assert.equal(game.player.speed, 0)
  assert.equal(game.score.style + game.score.distance, 0)
  assert.equal(game.score.combo, 1)
})

test('keys held at takeoff do not trick; a fresh back flip lands clean and is named', () => {
  const { game, sim } = setup(1)
  const p = game.player
  const tricks: string[] = []
  let crashes = 0
  game.events.on('trick', (e) => tricks.push(e.name))
  game.events.on('crash', () => crashes++)
  const run = (frames: number) => { for (let i = 0; i < frames; i++) sim.update(DT) }
  const jump = () => { game.input.jump = true; run(40); game.input.jump = false; run(6) }

  game.input.throttle = 1
  run(120)
  game.input.pitch = 1
  jump()
  let lowest = 1
  for (let i = 0; i < 90; i++) { run(1); lowest = Math.min(lowest, p.up.y) }
  assert.ok(lowest > 0.7, `flipped with the key held from before takeoff, up.y ${lowest}`)

  game.input.pitch = 0
  run(60)
  jump()
  game.input.pitch = -1
  run(45)
  game.input.pitch = 0
  run(90)
  assert.ok(tricks.includes('Backflip'), tricks.join(', '))
  assert.equal(crashes, 0)
  assert.equal(p.mode, 'ride')
})

test('a flip key held through the touchdown lands like one released in time', () => {
  const land = (held: number) => {
    const { game, sim } = setup(1)
    const tricks: string[] = []
    let crashes = 0
    game.events.on('trick', (e) => tricks.push(e.name))
    game.events.on('crash', () => crashes++)
    const run = (frames: number) => { for (let i = 0; i < frames; i++) sim.update(DT) }
    game.input.throttle = 1
    run(120)
    game.input.jump = true; run(40); game.input.jump = false; run(6)
    game.input.pitch = -1; run(held); game.input.pitch = 0; run(135 - held)
    assert.ok(tricks.includes('Backflip'), `held ${held}: ${tricks}`)
    assert.equal(crashes, 0)
    return game.player.speed
  }
  assert.ok(Math.abs(land(45) - land(110)) < 2)
})

for (const hz of [60, 30]) {
  test(`at ${hz} Hz, a key held into the jump arms as soon as it is reversed, with no release in between`, () => {
    const { game, sim } = setup(1)
    const p = game.player
    const run = (seconds: number) => { for (let i = 0; i < seconds * hz; i++) sim.update(1 / hz) }
    game.input.throttle = 1
    game.input.pitch = 1 // W
    run(2)
    game.input.jump = true
    run(0.7)
    game.input.jump = false
    run(0.1)
    game.input.pitch = -1 // straight to S
    let lowest = 1
    for (let t = 0; t < 0.7; t += 1 / hz) { sim.update(1 / hz); lowest = Math.min(lowest, p.up.y) }
    assert.ok(lowest < 0, `no back flip, up.y only fell to ${lowest.toFixed(2)}`)
  })
}

test('one clean back flip buys 5 to 8 m', () => {
  const travel = (flip: boolean) => {
    const { game, sim } = setup(1)
    const run = (frames: number) => { for (let i = 0; i < frames; i++) sim.update(DT) }
    game.input.throttle = 1
    run(180)
    game.input.jump = true
    run(40)
    game.input.jump = false
    run(6)
    game.input.pitch = flip ? -1 : 0
    run(45)
    game.input.pitch = 0
    run(300)
    return game.player.s
  }
  const gained = travel(true) - travel(false)
  assert.ok(gained >= 5 && gained <= 8, `${gained.toFixed(1)} m`)
})

test('a headbutt pays: 2.5 times the score, 6 m/s more speed, and the target flies further', () => {
  const hit = (ram: boolean) => {
    const track = new Track(1)
    const pos = track.surface(150, 0, new THREE.Vector3()), up = track.normalAt(150, 0, new THREE.Vector3())
    const cow: Obstacle = { id: 1, kind: 'cow', s: 150, u: 0, pos, up, radius: 0.9, height: 1.5, solid: false, points: 500, gone: false }
    let flung = 0
    const { game, sim } = setup(1, {
      field: () => ({ near: (a, b) => (b >= 150 && a <= 150 ? [cow] : []), smash: (o, v) => { o.gone = true; flung = v.length() } }),
    })
    const seen: boolean[] = []
    game.events.on('smash', (e) => seen.push(e.rammed))
    game.input.throttle = 1
    while (game.player.s < 160) {
      game.input.ram = ram && game.player.s > 144
      sim.update(DT)
    }
    for (let i = 0; i < 12; i++) sim.update(DT)
    assert.deepEqual(seen, [ram])
    const own = { style: game.score.style, speed: game.player.speed, flung, combo: game.score.combo }
    // the flung cow takes out another, far from the goat
    game.events.emit('smash', { obstacle: { ...cow, id: 2 }, vel: new THREE.Vector3(), rammed: true })
    assert.equal(game.score.style, own.style + 500)
    return own
  }
  const butted = hit(true), bumped = hit(false)
  assert.ok(butted.style >= bumped.style * 2.5, `${butted.style} vs ${bumped.style}`)
  assert.ok(butted.speed - bumped.speed >= 6, `${butted.speed.toFixed(1)} vs ${bumped.speed.toFixed(1)} m/s`)
  assert.ok(butted.flung > bumped.flung * 2.3, `${butted.flung} vs ${bumped.flung}`)
  assert.equal(bumped.combo, 1)
})

test('a held steering key settles well below the rim of the gorge, without jitter', () => {
  for (const key of [1, -1]) {
    const probe = new Track(1)
    const { game, sim, track } = setup(1, { startS: zoneStart(probe, 'gorge') })
    const p = game.player
    // the pits are not the point here
    const bump = track.bump.bind(track), features = track.features.bind(track)
    track.features = (a, b) => features(a, b).filter((f) => f.kind !== 'pit')
    track.bump = (s, u) => Math.max(bump(s, u), -1)
    game.input.throttle = 1
    for (let i = 0; i < 60 * 3; i++) { game.input.steer = key; sim.update(DT) }
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < 60 * 4; i++) {
      sim.update(DT)
      lo = Math.min(lo, p.u * key)
      hi = Math.max(hi, p.u * key)
    }
    assert.ok(lo > 17.5 && hi < 21.5 && hi - lo < 1.5, `u between ${lo.toFixed(1)} and ${hi.toFixed(1)}`)
  }
})

test('the zone is announced at the start of a run and at every border', () => {
  const { game, sim, track } = setup(1, { pilot: 'bot' })
  const seen: string[] = []
  game.events.on('zone', (e) => seen.push(e.kind))
  while (game.player.s < track.zones(0, 1000)[1]!.s0 + 20) sim.update(DT)
  assert.deepEqual(seen, ['slope', 'forest'])
})
