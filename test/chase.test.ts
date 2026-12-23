import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Chase, START_GAP, TITLE_GAP } from '../src/fx/chase.ts'

const DT = 1 / 60

/** Runs a player at a constant speed; returns when the avalanche caught them and how often it said so. */
function ride(chase: Chase, speed: number, seconds: number) {
  let s = 12, caughtAt = -1, caughtCount = 0, minGap = Infinity
  chase.reset(s)
  for (let t = 0; t < seconds; t += DT) {
    s += speed * DT
    const e = chase.step(DT, s, s - 12, 'run')
    minGap = Math.min(minGap, chase.gap)
    if (e.caught) { caughtCount++; caughtAt = t }
  }
  return { caughtAt, caughtCount, minGap }
}

test('a steady 24 m/s is never caught in the first 2 km', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = ride(new Chase(seed), 24, 2000 / 24)
    assert.equal(r.caughtCount, 0)
    assert.ok(r.minGap > 15, `seed ${seed} got within ${r.minGap}`)
  }
})

test('a standing player is caught within 12 s, exactly once', () => {
  const r = ride(new Chase(1), 0, 30)
  assert.ok(r.caughtAt > 3 && r.caughtAt < 12, `caught at ${r.caughtAt}`)
  assert.equal(r.caughtCount, 1)
})

test('reset restores a fresh run, also from another start', () => {
  const c = new Chase(2)
  ride(c, 0, 30)
  c.reset(800)
  assert.deepEqual([c.caught, c.surge, c.threat, c.gap, c.front], [false, false, 0, TITLE_GAP, 800 - TITLE_GAP])
  c.step(DT, 800, 0, 'run')
  assert.ok(Math.abs(c.gap - START_GAP) < 1)
})
