// Plays a page for a scripted stretch of GAME time and saves frames. Needs `npm run dev` on port 5199.
//
//   node tools/shot.mjs "/dev/ride.html?view=side" --out shots/ride --at 0.5,1,2
//   node tools/shot.mjs "/?auto=1&zone=cave" --out shots/cave --at 1,2,3,4 --keys "KeyD:1-2.5,Space:3-3.2" --sheet 2
//   node tools/shot.mjs "/?auto=1&bot=1" --fps 300        cost of 300 frames, CPU + finished GPU work (run it alone)
// --repeat with --fps: play it this often and keep each frame's fastest time, which takes out other programs' load
//
// --at     game seconds to capture at (the clock is stepped at 60 Hz, so results do not depend on GPU speed)
// --keys   Code:from-to in game seconds, comma separated
// --sheet  also tile the frames into <out>-sheet.jpg with this many columns
// --eval   JS expression printed at every capture, e.g. "__game.player.speed"
// --size   default 1280x720
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { chromium } from 'playwright-core'

const [path, ...rest] = process.argv.slice(2)
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].slice(2)] = rest[i + 1]
const [width, height] = (opt.size ?? '1280x720').split('x').map(Number)
const out = opt.out ?? 'shots/shot'
mkdirSync(dirname(out), { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
})
let failed = false
try {
  const page = await browser.newPage({ viewport: { width, height } })
  const seen = new Set()
  const report = (kind, text) => {
    if (seen.has(text)) return
    seen.add(text)
    if (kind === 'error') failed = true
    console.log(`[${kind}] ${text.slice(0, 1500)}`)
  }
  page.on('pageerror', (e) => report('error', e.stack ?? e.message))
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.location().url.endsWith('favicon.ico') && report(m.type(), m.text()))
  const url = new URL(path, 'http://localhost:5199')
  url.searchParams.set('manual', '1')
  await page.goto(url.href)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })

  if (opt.fps) {
    // rAF timing is capped by vsync, and uncapped it outruns the GPU. Reading a pixel back waits for the real work.
    const measure = () => page.evaluate((frames) => {
      const gl = window.__game.renderer.getContext(), px = new Uint8Array(4), cpu = [], all = []
      for (let i = 0; i < 60 + frames; i++) {
        const t0 = performance.now()
        window.__step(1 / 60)
        const t1 = performance.now()
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
        if (i >= 60) { cpu.push(t1 - t0); all.push(performance.now() - t0) }
      }
      window.__game.renderer.state.reset()
      return { cpu, all }
    }, Number(opt.fps))
    const { cpu, all } = await measure()
    for (let n = 1; n < Number(opt.repeat ?? 1); n++) {
      await page.reload()
      await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
      const again = await measure()
      for (const i of cpu.keys()) {
        cpu[i] = Math.min(cpu[i], again.cpu[i])
        all[i] = Math.min(all[i], again.all[i])
      }
    }
    const stat = (d) => { d.sort((a, b) => a - b); return `median ${d[d.length >> 1].toFixed(1)}  p95 ${d[Math.floor(d.length * 0.95)].toFixed(1)}  max ${d.at(-1).toFixed(1)}` }
    const info = await page.evaluate(() => {
      const i = window.__game?.renderer.info
      return i && { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures }
    })
    console.log(`ms per frame, whole: ${stat(all)}   of that JS: ${stat(cpu)}   (16.7 = 60 fps)`, info)
  } else {
    const keys = (opt.keys ?? '').split(',').filter(Boolean).map((k) => {
      const [code, span] = k.split(':')
      const [from, to] = span.split('-').map(Number)
      return { code, from, to, down: false }
    })
    const files = []
    let frame = 0
    const at = (opt.at ?? '1').split(',').map(Number)
    for (const [i, t] of at.entries()) {
      while (frame / 60 < t) {
        const now = frame / 60
        for (const k of keys) {
          const want = now >= k.from && now < k.to
          if (want !== k.down) { await page.keyboard[want ? 'down' : 'up'](k.code); k.down = want }
        }
        const next = Math.min(...keys.flatMap((k) => [k.from, k.to]).filter((x) => x > now), t)
        const n = Math.max(1, Math.ceil((next - now) * 60 - 1e-6))
        await page.evaluate((n) => { for (let i = 0; i < n; i++) window.__step(1 / 60) }, n)
        frame += n
      }
      const file = `${out}-${String(i).padStart(2, '0')}.jpg`
      await page.screenshot({ path: file, type: 'jpeg', quality: 88 })
      files.push(file)
      const value = opt.eval ? ` ${JSON.stringify(await page.evaluate(opt.eval))}` : ''
      console.log(`${file} t=${t}s${value}`)
    }
    if (opt.sheet) {
      const cols = Number(opt.sheet), w = Math.min(960, Math.floor(1920 / cols))
      const inputs = files.flatMap((f) => ['-i', f])
      const n = files.length
      const scaled = files.map((_, i) => `[${i}:v]scale=${w}:-2[v${i}]`).join(';')
      const h = Math.round((w * height) / width / 2) * 2
      const layout = files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join('|')
      const graph = n > 1 ? `${scaled};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${n}:layout=${layout}:fill=black` : `[0:v]scale=${w}:-2`
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, `${out}-sheet.jpg`])
      console.log(`${out}-sheet.jpg`)
    }
  }
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
