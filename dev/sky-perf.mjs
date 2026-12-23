// Mirror cost and late shader compiles in the full game: `node dev/sky-perf.mjs [zone]` (needs the server on 5199).
import { chromium } from 'playwright-core'
const zone = process.argv[2] ?? 'slope'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.on('pageerror', (e) => console.log(e.message.slice(0, 300)))
  await page.goto(`http://localhost:5199/?manual=1&seed=1&auto=1&bot=1&zone=${zone}`)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
  const out = await page.evaluate(() => {
    const g = window.__game, r = g.renderer, gl = r.getContext(), px = new Uint8Array(4)
    let forced = 0
    Object.defineProperty(g.mirror, 'show', { get: () => forced, set() {} })
    const frame = () => {
      const t = performance.now()
      window.__step(1 / 60)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return performance.now() - t
    }
    for (let i = 0; i < 60; i++) frame()
    const early = new Set(r.info.programs)
    const q = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)]
    // alternate every frame, so both see the same mountain and the same machine load
    const on = [], off = [], calls = [0, 0]
    r.info.autoReset = false
    for (let i = 0; i < 900; i++) {
      forced = i % 2
      r.info.reset()
      const ms = frame()
      ;(forced ? on : off).push(ms)
      calls[forced] = r.info.render.calls
    }
    r.info.autoReset = true
    forced = 0
    const owner = (p) => {
      const found = []
      g.scene.traverse((o) => {
        for (const m of [o.material].flat()) {
          if (m && r.properties.get(m).programs && [...r.properties.get(m).programs.values()].includes(p)) {
            let q = o
            while (q.parent && q.parent !== g.scene) q = q.parent
            found.push(`${q.name || q.type}:${o.name || o.type}:${m.type}`)
          }
        }
      })
      return found.slice(0, 3).join(' ') || '(no scene material: depth/internal)'
    }
    return {
      offMs: [q(off, 0.25), q(off, 0.5)].map((v) => +v.toFixed(2)), onMs: [q(on, 0.25), q(on, 0.5)].map((v) => +v.toFixed(2)), drawCalls: { off: calls[0], on: calls[1] },
      late: r.info.programs.filter((p) => !early.has(p)).map((p) => `${p.name || p.type} ${owner(p)}`),
    }
  })
  console.log(zone, out)
} finally {
  await browser.close()
}
