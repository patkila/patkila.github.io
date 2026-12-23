import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { BLEND, createContact, Track } from '../src/track.ts'

test('project finds the surface point that surface() produced, on floors, walls and ceilings', () => {
  const t = new Track(1), p = new THREE.Vector3(), n = new THREE.Vector3(), c = createContact()
  let worst = 0
  for (let s = 5; s < 4000; s += 7.3) {
    for (const k of [-0.9, -0.55, -0.2, 0, 0.3, 0.6, 0.88]) {
      const u = k * t.uMax(s)
      if (t.features(s - 2, s + 2).length) continue
      t.surface(s, u, p)
      t.project(p, s + 6, c)
      worst = Math.max(worst, Math.abs(c.height), c.point.distanceTo(p))
      if (s < t.zoneAt(s).s0 + BLEND) continue // walls slant along s here, so height is not the 3D distance
      t.normalAt(s, u, n)
      t.project(p.addScaledVector(n, 1), s - 3, c)
      worst = Math.max(worst, Math.abs(c.height - 1) * 0.5)
    }
  }
  assert.ok(worst < 0.25, `worst error ${worst}`)
})

test('the descent never climbs, never folds and closes the cave tube', () => {
  const t = new Track(3)
  const f = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  let y = Infinity
  for (let s = 0; s < 6000; s += 5) {
    t.frame(s, f)
    assert.ok(f.pos.y < y, `climbs at ${s}`)
    y = f.pos.y
    assert.ok(Math.abs(t.yaw(s + 1) - t.yaw(s)) < 1 / 75, `bend too tight at ${s}`)
  }
  const cave = t.zones(0, 3000).find((z) => z.kind === 'cave')!
  const s = cave.s1 - 20, a = new THREE.Vector3(), b = new THREE.Vector3(), m = t.uMax(s)
  assert.ok(t.surface(s, m, a).distanceTo(t.surface(s, -m, b)) < 0.05)
  assert.equal(t.cave(s), 1)
})

test('no kicker throws you into a crevasse', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const f = new Track(seed).features(0, 8000)
    for (const pit of f) {
      if (pit.kind !== 'pit' || pit.u1 < 15) continue
      const ramps = f.filter((k) => k.kind === 'kicker' && k.s1 < pit.s0 && k.s1 > pit.s0 - 75)
      assert.equal(ramps.length, 1, `seed ${seed}: ${ramps.length} ramps before the crevasse at ${pit.s0}`)
    }
  }
})

test('the feature index finds every feature, and reading far down the track stays cheap', () => {
  const t = new Track(5)
  const all = t.features(0, 60000)
  assert.ok(all.every((f) => f.s1 - f.s0 < 80))
  for (const f of all.slice(-50)) assert.ok(t.features(f.s1 - 0.1, f.s1).includes(f))
  // best of several short runs, so a busy machine cannot fail this
  const time = (s0: number) => Math.min(...Array.from({ length: 12 }, () => {
    const from = performance.now()
    for (let i = 0; i < 2000; i++) t.bump(s0 + (i % 300), 3)
    return performance.now() - from
  }))
  time(1000)
  assert.ok(time(59000) < time(1000) * 4 + 1)
})

test('every restart begins on open ground, somewhere else, and repeatably', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const t = new Track(seed)
    const starts = [1, 2, 3, 4, 5, 6].map((n) => t.start(n))
    assert.equal(new Set(starts).size, 6, `seed ${seed} repeats: ${starts}`)
    assert.deepEqual(starts, [1, 2, 3, 4, 5, 6].map((n) => new Track(seed).start(n)))
    for (const s of starts) assert.ok(!t.features(s, s + 100).some((f) => f.kind === 'pit'))
  }
})
