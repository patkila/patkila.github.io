import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { createGame } from '../src/contract.ts'
import { createSim } from '../src/sim/index.ts'
import { Track } from '../src/track.ts'

// node --test test/input.test.ts
// Real key events through the real game: how soon does the player see an answer?
const listeners: Record<string, Array<(e: object) => void>> = {}
Object.assign(globalThis, {
  window: globalThis, innerWidth: 1600, innerHeight: 900,
  addEventListener: (type: string, fn: (e: object) => void) => (listeners[type] ??= []).push(fn),
})
const send = (type: string, code: string) => listeners[type]!.forEach((fn) => fn({ code, preventDefault() {} }))
const press = (code: string) => send('keydown', code), release = (code: string) => send('keyup', code)

/** Two seconds of gallop on open snow, then the keys are yours. `step(seconds)` plays on at `fps`. */
function ride(fps = 60) {
  for (const type in listeners) listeners[type] = []
  const track = new Track(3)
  const game = createGame(null as unknown as THREE.WebGLRenderer, track, 'high')
  game.startS = 40
  const sim = createSim(game, { pilot: 'keys' })
  const step = (seconds: number) => { for (let i = 0; i < Math.round(seconds * fps); i++) sim.update(1 / fps) }
  const paused = () => sim.update(0)
  game.phase = 'run'
  press('KeyW')
  step(2)
  const { fwd, right } = track.frame(game.player.s, { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() })
  const heading = () => Math.atan2(game.player.fwd.dot(right), game.player.fwd.dot(fwd)) // radians to the right of downhill
  return { game, step, paused, heading }
}

test('jump answers in the frame of the press, and takes off in the frame of the release', () => {
  const { game, step } = ride()
  const seen: string[] = []
  game.events.on('crouch', () => seen.push('crouch'))
  game.events.on('jump', () => seen.push('jump'))
  press('Space')
  step(1 / 60)
  assert.deepEqual(seen, ['crouch'])
  assert.ok(game.player.crouch > 0.2, `visible crouch ${game.player.crouch}`)
  step(0.2)
  assert.deepEqual(seen, ['crouch'], 'one answer per press')
  release('Space')
  step(1 / 60)
  assert.deepEqual(seen, ['crouch', 'jump'])
  assert.equal(game.player.mode, 'air')
})

test('a tap shorter than a frame still jumps, at any frame rate', () => {
  for (const fps of [30, 60, 144, 240]) {
    const { game, step } = ride(fps)
    let jumps = 0
    game.events.on('jump', () => jumps++)
    press('Space')
    release('Space')
    step(0.1)
    assert.equal(jumps, 1, `${fps} fps`)
  }
})

test('a key tapped while paused does nothing after the pause', () => {
  const { game, step, paused } = ride()
  game.events.on('jump', () => assert.fail('jumped'))
  game.events.on('ram', () => assert.fail('butted'))
  for (const code of ['Space', 'ShiftLeft']) {
    press(code)
    release(code)
  }
  paused()
  step(0.2)
})

test('a change of direction turns him past straight ahead within 100 ms', () => {
  for (const [from, to, way] of [['KeyA', 'KeyD', 1], ['KeyD', 'KeyA', -1]] as const) {
    const { game, step, heading } = ride()
    press(from)
    step(0.6)
    assert.ok(heading() * way < -0.3, `carving first: ${heading()}`)
    release(from)
    press(to)
    step(1 / 60)
    assert.ok(game.input.steer * way > 0, 'the stick is on the new side in the first frame')
    step(0.09)
    assert.ok(heading() * way > 0, `${from} to ${to}: ${heading()}`)
  }
})
