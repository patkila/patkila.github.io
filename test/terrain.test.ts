// node --test test/terrain.test.ts : what is drawn is what is touched, and chunks of one detail level meet exactly.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { CHUNK, createChunkJob, type Built } from '../src/terrain/chunk.ts'
import { caveSpans, createRow, fillRow, LIPS, outerPoint } from '../src/terrain/profile.ts'
import { Track } from '../src/track.ts'

const track = new Track(1)
const spans = caveSpans(track, 0, 2000)
const sun = new THREE.Vector3(-0.55, 0.42, -0.72).normalize()
const lod = { rows: 8, half: 18, outer: 20 }
const cols = 2 * lod.outer + 2 * lod.half + 1

function build(index: number): Built {
  const job = createChunkJob(track, spans, sun, index, lod)
  for (;;) {
    const b = job.step()
    if (b) return b
  }
}

/** World position of vertex (row, col). */
function at(b: Built, row: number, col: number): THREE.Vector3 {
  return new THREE.Vector3().fromBufferAttribute(b.geometry.getAttribute('position'), row * cols + col).add(b.origin)
}

test('ride vertices lie on track.surface and neighbouring chunks share their border row', () => {
  // slope, forest, a tunnel mouth, inside a cave, gorge
  for (const s of [64, 320, spans[0]!.in, 704, 960]) {
    const k = Math.floor(s / CHUNK)
    const a = build(k), b = build(k + 1)
    const lastRow = a.geometry.getAttribute('position').count / cols - 3 // two skirt rows follow
    for (let c = 0; c < cols; c++) assert.ok(at(a, lastRow, c).distanceTo(at(b, 0, c)) < 0.01, `seam at chunk ${k} col ${c}`)
    const s0 = k * CHUNK, mid = lod.outer + lod.half
    assert.ok(at(a, 0, mid).distanceTo(track.surface(s0, 0, new THREE.Vector3())) < 0.01, `centre line at s=${s0}`)
  }
})

test('no rim lip reaches more than 1.5 m in from the wall, so it can never cover the goat', () => {
  const row = createRow(), pt = { x: 0, y: 0, theta: 0 }
  for (let s = 0; s < 2300; s += 0.7) {
    fillRow(track, s, spans, row)
    if (row.cover) continue
    for (const side of [-1, 1]) for (let k = 0; k < LIPS; k++) {
      assert.ok(outerPoint(track.seed, row, side, k, 30, pt).x > row.ex - 1.5, `s=${s.toFixed(1)} column ${k}`)
    }
  }
})

test('every cave has both mouths where the walls are curling over', () => {
  for (const p of spans) for (const s of [p.in, p.out]) assert.ok(Math.abs(track.section(s).a - 2.6) < 0.01)
})
