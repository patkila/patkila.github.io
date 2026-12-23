// `node dev/fx-perf.mjs`: cost of the avalanche's only CPU-heavy part, building cross-section rows.
import { TrackGrid } from '../src/fx/grid.ts'
import { Track } from '../src/track.ts'

const grid = new TrackGrid(new Track(1))
let t = performance.now()
grid.reset(400)
console.log(`reset (62 rows) ${(performance.now() - t).toFixed(2)} ms`)
let worst = 0, total = 0
for (let i = 1; i <= 6000; i++) {
  t = performance.now()
  grid.update(400 + i * 0.4)
  const d = performance.now() - t
  total += d
  worst = Math.max(worst, d)
}
console.log(`update avg ${(total / 6000).toFixed(3)} ms, worst ${worst.toFixed(2)} ms`)
