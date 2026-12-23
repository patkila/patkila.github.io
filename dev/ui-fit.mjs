// Longest call-outs, every BONK joke, the live counter and both wall hints at three sizes: nothing may leave the
// screen (24 px margin) or cover another. Needs the server on 5199:  node dev/ui-fit.mjs
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
try {
  for (const [width, height] of [[1600, 900], [1280, 720], [900, 600]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    page.on('pageerror', (e) => console.log('[error]', e.message))
    await page.goto('http://localhost:5199/dev/ui.html?manual=1&goat=0')
    await page.waitForSelector('body[data-ready]', { timeout: 60_000, state: 'attached' })
    const bad = []
    for (const [kind, n] of [['cow', 0], ['cow', 1], ['cow', 2], ['skier', 0], ['skier', 1], ['skier', 2]]) {
      const found = await page.evaluate(({ kind, n }) => {
        const g = window.__game; g.score.live = 'Wall Ride'; g.score.livePoints = 12345
        const run = (s) => { for (let i = 0; i < s * 60; i++) window.__step(1 / 60) }
        run(n || kind === 'skier' ? 0.9 : 2.5)
        g.events.emit('smash', { obstacle: { kind }, vel: g.player.vel, rammed: true })
        for (const name of ['Sketchy Triple Backflip Goat 1080 Wall Transfer', 'Sketchy Double Frontflip Goat 720', 'Crevasse Clear', 'Headbutt']) g.events.emit('trick', { name, points: 12345 })
        run(0.1)
        const q = (s) => document.querySelector(s)
        const hint = q('.gf-hint'), out = []
        if (!q('.gf-live.on')) out.push('live counter not shown')
        hint.classList.add('on')
        const boxes = (sel) => [...document.querySelectorAll(sel)].map((e) => [sel, e.getBoundingClientRect()])
        for (const html of ['&#8592; <kbd>A</kbd> Steer up the wall', 'Steer up the wall <kbd>D</kbd> &#8594;', 'Release <kbd>Space</kbd>, then <kbd>S</kbd>: backflip']) {
          hint.firstElementChild.innerHTML = html
          const all = [...boxes('.gf-hint div'), ...boxes('.gf-live.on'), ...boxes('.gf-call.on b'), ...boxes('.gf-call.on span'), ...boxes('.gf-bonk'), ...boxes('.gf-aval')]
          for (const [i, [a, r]] of all.entries()) {
            if (r.right > innerWidth - 24 || r.bottom > innerHeight || r.left < 0) out.push(`${a} off screen: ${r.left | 0}..${r.right | 0}`)
            for (const [b, o] of all.slice(i + 1)) {
              if (a.split(' ')[0] !== b.split(' ')[0] && r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) out.push(`${a} covers ${b}`)
            }
          }
        }
        return out
      }, { kind, n })
      bad.push(...found)
    }
    await page.waitForTimeout(600)
    await page.screenshot({ path: `shots/ui/fit-${width}.jpg`, type: 'jpeg', quality: 85 })
    console.log(`${width}x${height}`, bad.length ? [...new Set(bad)] : 'ok')
    await page.close()
  }
} finally {
  await browser.close()
}
