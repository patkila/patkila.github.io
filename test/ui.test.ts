import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { createGame } from '../src/contract.ts'
import { createContact, curvePoint, Track } from '../src/track.ts'
import { rng } from '../src/util/math.ts'
import { createSim } from '../src/sim/index.ts'
import { CameraRig } from '../src/ui/camera.ts'

// node --test test/ui.test.ts
Object.assign(globalThis, { innerWidth: 1600, innerHeight: 900 }) // createGame sizes its camera from the window
const make = (track: Track) => {
  const game = createGame(null as never, track, 'high')
  game.camera.aspect = 16 / 9
  game.phase = 'run'
  return game
}
const inFrame = (game: ReturnType<typeof make>, height: number) => {
  game.camera.updateMatrixWorld()
  const q = game.player.pos.clone().addScaledVector(game.player.up, height).project(game.camera)
  return Math.abs(q.x) < 1 && Math.abs(q.y) < 1 && q.z < 1
}

test('steady speed holds the camera still relative to the goat at any frame rate', () => {
  const flat = { project: (_p: unknown, _s: number, c: { height: number; base: number }) => ((c.height = c.base = 9), c), cave: () => 0, section: () => ({ floor: 14, R: 30, a: 0.6, h: 24 }) }
  const game = make(flat as unknown as Track)
  const rig = new CameraRig(game)
  const p = game.player, r = rng(3), offset = new THREE.Vector3(), prev = new THREE.Vector3()
  p.vel.set(0, -10, -34)
  let t = 0, worst = 0
  while (t < 8) {
    const dt = 0.001 + r() * 0.049
    t += dt
    p.pos.addScaledVector(p.vel, dt)
    rig.update(game, dt, false)
    offset.copy(game.camera.position).sub(p.pos)
    if (t > 4) worst = Math.max(worst, offset.distanceTo(prev))
    prev.copy(offset)
  }
  assert.ok(worst < 1e-3, `offset moved ${worst} m in one frame`)
})

test('goat and rider stay in frame and the camera stays out of the snow at 36 m/s', () => {
  const track = new Track(1), c = createContact()
  for (const kind of ['slope', 'cave', 'gorge', 'halfpipe'] as const) {
    const game = make(track)
    const rig = new CameraRig(game)
    const p = game.player, prev = new THREE.Vector3()
    const zone = track.zones(0, 6000).find((z) => z.kind === kind)!
    let s = zone.s0 + 60, t = 0
    while (s < zone.s1 - 20) {
      const dt = 1 / 60
      t += dt
      s += 36 * dt
      // weave hard from wall to wall, staying on the surface even over pits
      const u = Math.sin(t * 1.4) * Math.min(14, track.uMax(s) * 0.45)
      track.surface(s, u, p.pos, Math.max(0, -track.bump(s, u)))
      track.normalAt(s, u, p.normal, 0.8)
      p.up.copy(p.normal)
      p.s = s
      if (t > dt) p.vel.copy(p.pos).sub(prev).divideScalar(dt)
      prev.copy(p.pos)
      p.fwd.copy(p.vel).normalize()
      rig.update(game, dt, t % 4 > 3)
      if (t < 0.1) continue
      assert.ok(inFrame(game, 0.1) && inFrame(game, 2.4), `${kind}: lost him at s=${s.toFixed(0)} u=${u.toFixed(1)}`)
      track.project(game.camera.position, s - 5, c)
      assert.ok(c.height > 0.2, `${kind}: camera ${c.height.toFixed(2)} m from the surface at s=${s.toFixed(0)}`)
    }
  }
})

test('the eye stays inside the walls, under no cornice, while D or A is held up a gorge wall', () => {
  const track = new Track(1), c = createContact(), sec = track.section(0)
  const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  const rim = { x: 0, y: 0, theta: 0 }
  const zone = track.zones(0, 6000).find((z) => z.kind === 'gorge')!
  for (const side of [-1, 1]) {
    const game = make(track)
    const rig = new CameraRig(game)
    const p = game.player, prev = new THREE.Vector3()
    for (let s = zone.s0 + 60, t = 0; s < zone.s1 - 30; s += 30 / 60) {
      t += 1 / 60
      // to within two metres of the rim, further than the sim ever lets him go
      const u = side * (track.uMax(s) - 2) * Math.min(1, t / 2)
      track.surface(s, u, p.pos, Math.max(0, -track.bump(s, u)))
      track.normalAt(s, u, p.normal, 0.8)
      p.up.copy(p.normal)
      p.s = s
      if (t > 0.02) p.vel.copy(p.pos).sub(prev).multiplyScalar(60)
      prev.copy(p.pos)
      p.fwd.copy(p.vel).normalize()
      rig.update(game, 1 / 60, false)
      if (t < 0.1) continue
      track.project(game.camera.position, s - 4, c)
      assert.ok(c.height > 0.6, `side ${side}: ${c.height.toFixed(2)} m from the wall at s=${s.toFixed(0)}`)
      curvePoint(track.section(c.s, sec), track.uMax(c.s), rim)
      track.frame(c.s, frame)
      const d = game.camera.position.clone().sub(frame.pos)
      const x = Math.abs(d.dot(frame.right)), y = d.dot(frame.up)
      if (y > rim.y - 4) assert.ok(x < rim.x - 2, `side ${side}: under the lip, ${(rim.x - x).toFixed(1)} m in at s=${s.toFixed(0)}`)
      assert.ok(inFrame(game, 0.1) && inFrame(game, 2.4), `side ${side}: lost him at s=${s.toFixed(0)}`)
    }
  }
})

test('a remount that moves the goat far down the mountain never loses him', () => {
  const track = new Track(1)
  const game = make(track)
  const rig = new CameraRig(game)
  const p = game.player
  const at = (s: number) => {
    track.surface(s, 0, p.pos)
    track.normalAt(s, 0, p.normal)
    p.up.copy(p.normal)
    p.s = s
    p.vel.copy(track.surface(s + 1, 0, new THREE.Vector3())).sub(p.pos).setLength(14)
    p.fwd.copy(p.vel).normalize()
  }
  const run = (frames: number) => { for (let i = 0; i < frames; i++) rig.update(game, 1 / 60, false) }
  at(100)
  run(30)
  p.mode = 'crash'
  game.events.emit('crash', { vel: p.vel.clone(), cause: 'obstacle' })
  run(60)
  at(140)
  p.mode = 'ride'
  for (let i = 0; i < 30; i++) {
    run(1)
    assert.ok(inFrame(game, 0.1) && inFrame(game, 1.4), `lost him ${i} frames after the remount`)
  }
})

test('caught down a crevasse, he is buried on open snow beyond it', () => {
  const track = new Track(1)
  const game = make(track)
  const pit = track.features(0, 3000).find((f) => f.kind === 'pit')!
  game.startS = pit.s0 - 6
  const sim = createSim(game, { pilot: 'none' })
  game.input.throttle = 1
  let fell = false
  game.events.on('crash', (e) => (fell = e.cause === 'pit'))
  for (let i = 0; i < 300 && !fell; i++) sim.update(1 / 60)
  assert.ok(fell, 'never fell in')
  game.events.emit('caught', {})
  game.phase = 'over'
  for (let i = 0; i < 60; i++) sim.update(1 / 60)
  const c = track.project(game.player.pos, game.player.s, createContact())
  assert.ok(c.base > -1, `still ${(-c.base).toFixed(1)} m down`)
  assert.ok(!track.features(c.s - 14, c.s + 14).some((f) => f.kind === 'pit'), 'the wreckage would hang over a hole')
})
