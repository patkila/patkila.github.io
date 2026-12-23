import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { createGame, type Game } from '../src/contract.ts'
import { Placement } from '../src/props/placement.ts'
import { createSim } from '../src/sim/index.ts'
import { Track } from '../src/track.ts'
import { createHints, type Hint } from '../src/ui/hud.ts'

// node --test test/hud.test.ts
Object.assign(globalThis, { innerWidth: 1600, innerHeight: 900 }) // createGame sizes its camera from the window
const DT = 1 / 60, FADE = 0.2 // the CSS opacity transition: still visible that long after hints drop it

/** The critic's idea of each hint's cause, written apart from the rules under test. */
const causes: Record<Hint, (g: Game) => boolean> = {
  wall: ({ player: p, track }) => !p.wallrun && track.features(p.s, p.s + 65).some((f) => f.kind === 'pit' && f.s1 > p.s),
  flip: ({ player: p }) => p.mode === 'air',
  jump: ({ player: p, track }) => p.mode === 'ride' && track.features(p.s, p.s + 40).some((f) => f.kind === 'kicker' && f.s1 > p.s && Math.abs(f.u - p.u) < f.halfWidth + 2),
  ram: ({ player: p, obstacles }) => p.mode === 'ride' && Math.abs(p.theta) < 0.5 && obstacles.near(p.s + 8, p.s + 30).some((o) => !o.solid && !o.gone && Math.abs(o.u - p.u) <= 1.5),
  look: ({ avalanche }) => avalanche.surge,
  carve: ({ player: p }) => p.mode === 'ride' || p.height < 1,
}

test('no hint outlives its cause by more than 0.5 s', () => {
  const seen = new Set<Hint>()
  for (const seed of [1, 23, 42, 1234]) {
    for (const pilot of ['bot', 'none'] as const) {
      const track = new Track(seed)
      const game = createGame(null as unknown as THREE.WebGLRenderer, track, 'high')
      const placement = new Placement(track)
      game.obstacles = { near: (a, b) => placement.near(a, b), smash: (o) => { o.gone = true } }
      const sim = createSim(game, { pilot })
      game.phase = 'run'
      // the hints see hands off the keys, so nothing is ever learned and every trigger counts
      const view: Game = { ...game, input: createGame(null as never, track, 'high').input }
      const hints = createHints(view)
      let was: Hint | null = null, stale = 0
      for (let i = 0; i < 90 / DT; i++) {
        game.avalanche.surge = i % 1200 < 180
        game.input.throttle = pilot === 'none' ? 0.6 : game.input.throttle
        sim.update(DT)
        const k = hints.update(DT)
        const at = `seed ${seed} ${pilot} s=${game.player.s.toFixed(0)} ${k}`
        if (game.player.mode === 'crash') assert.equal(k, null, at)
        if (k === 'flip') assert.equal(game.player.mode, 'air', at)
        if (k === 'ram' && was !== 'ram') assert.ok(causes.ram(game), at)
        stale = k && k === was && !causes[k](game) ? stale + DT : 0
        assert.ok(stale + FADE <= 0.5 + DT, `${at}: ${stale.toFixed(2)} s after its cause`)
        if (k) seen.add(k)
        was = k
        if (i % 1800 === 0) hints.reset() // offered once per run: let them come again
      }
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(causes).sort())
})

test('a hint whose cause lasts stays at least 0.8 s', () => {
  const game = createGame(null as never, new Track(1), 'high')
  const hints = createHints(game)
  game.avalanche.surge = true
  const shownFor = (causeLasts: number) => {
    hints.reset()
    let shown = 0
    for (let t = 0; t < 8; t += DT) {
      game.avalanche.surge = shown < causeLasts
      if (hints.update(DT) === 'look') shown += DT
    }
    return shown
  }
  assert.ok(shownFor(0.5) >= 0.8 - DT && shownFor(0.5) <= 1, `short cause: ${shownFor(0.5)}`)
  assert.ok(shownFor(2) < 2.3, `long cause: ${shownFor(2)}`)
})
