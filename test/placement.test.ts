import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARCH_L, ARCH_R, corridorU, Placement, SKI_RUN, SLAB } from '../src/props/placement.ts'
import { Track } from '../src/track.ts'

test('over 5 seeds and 5 km: clear line, clear pits and kicker lanes, deterministic', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const track = new Track(seed), pl = new Placement(track)
    const props = pl.near(0, 5000)
    assert.ok(props.length > 800, `seed ${seed}: only ${props.length} props`)
    const features = track.features(0, 5100)
    for (const p of props) {
      const at = `seed ${seed} ${p.kind} at s=${p.s.toFixed(1)} u=${p.u.toFixed(1)}`
      if (p.solid) {
        assert.ok(p.s > 80, `solid near the start: ${at}`)
        for (let k = -p.radius; k <= p.radius; k += p.radius / 2) {
          assert.ok(Math.abs(p.u - corridorU(track, p.s + k)) - p.radius >= 2.5, `blocks the line: ${at}`)
        }
      }
      const run = p.kind === 'skier' ? SKI_RUN : 0
      for (const f of features) {
        if (f.kind === 'pit') {
          assert.ok(!(p.s + run > f.s0 - 12 && p.s < f.s1 && p.u > f.u0 && p.u < f.u1), `pit: ${at}`)
        } else {
          assert.ok(!(p.s + run > f.s0 - 15 && p.s < f.s1 + 35 && Math.abs(p.u - f.u) < f.halfWidth), `kicker: ${at}`)
        }
      }
    }
    for (const side of [ARCH_L, ARCH_R]) assert.ok(props.some((p) => p.kind === 'gate' && p.variant === side), `seed ${seed}: no arch`)

    const again = new Placement(new Track(seed))
    again.slab(90) // another generation order must not matter
    for (let i = 0; i < 5000 / SLAB; i += 7) assert.deepEqual(again.slab(i), pl.slab(i))
  }
})

test('difficulty ramps from the start of the run, wherever on the mountain that is', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const track = new Track(seed), pl = new Placement(track)
    const start = track.start(1)
    const late = pl.near(start, start + 600).length // as if the run had begun at the summit
    pl.clear(start)
    const fresh = pl.near(start, start + 600)
    assert.ok(!fresh.some((p) => p.solid && p.s < start + 68), `seed ${seed}: solid on the run-in`)
    assert.ok(fresh.length < late * 0.85, `seed ${seed}: ${fresh.length} props against ${late}`)
  }
})
