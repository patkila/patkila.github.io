// A whole run by hand, title to restart, with the postcard buttons. Needs the server on 5199.
//   node dev/ui-play.mjs 1280x720 ["KeyW:0-8,KeyS:8-40"] ["?seed=1"]
import { chromium } from 'playwright-core'

const [size = '1280x720', script = 'KeyW:0-6,KeyS:6-60', query = '?seed=1'] = process.argv.slice(2)
const [width, height] = size.split('x').map(Number)
const out = `shots/ui/play-${size}`
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
try {
  const context = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('[error]', e.message))
  page.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text()))
  await page.goto(`http://localhost:5199/${query}&manual=1`)
  await page.waitForSelector('body[data-ready]', { timeout: 60_000, state: 'attached' })
  // time every copy of the canvas into the postcard, and remember when the wall arrives
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    window.__copies = []
    CanvasRenderingContext2D.prototype.drawImage = function (src, ...rest) {
      if (!(src instanceof HTMLCanvasElement) || !src.isConnected) return draw.call(this, src, ...rest)
      const t = performance.now()
      draw.call(this, src, ...rest)
      window.__copies.push(+(performance.now() - t).toFixed(2))
    }
    window.__game.events.on('caught', () => (window.__caught = true))
  })
  const run = (seconds) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__step(1 / 60) }, Math.round(seconds * 60))
  const shot = async (name) => {
    await page.waitForTimeout(900) // CSS entrances run on the wall clock
    await page.screenshot({ path: `${out}-${name}.jpg`, type: 'jpeg', quality: 90 })
  }
  const state = () => page.evaluate(() => ({ phase: window.__game.phase, d: window.__game.score.distance | 0, style: window.__game.score.style | 0, gap: window.__game.avalanche.gap | 0, mode: window.__game.player.mode }))

  await run(1)
  await shot('0title')
  await page.keyboard.press('Space')
  const keys = script.split(',').map((k) => { const [code, span] = k.split(':'); const [from, to] = span.split('-').map(Number); return { code, from, to, down: false } })
  let t = 0
  const marks = [1.7, 4, 9]
  while (t < 90 && !(await page.evaluate(() => window.__caught))) {
    for (const k of keys) {
      const want = t >= k.from && t < k.to
      if (want !== k.down) { await page.keyboard[want ? 'down' : 'up'](k.code); k.down = want }
    }
    await run(0.1)
    t += 0.1
    if (marks.length && t >= marks[0]) { await shot(`1run-${marks.shift()}`); console.log(t.toFixed(1), await state()) }
  }
  for (const k of keys) if (k.down) await page.keyboard.up(k.code)
  console.log('caught at', t.toFixed(1), await state())
  await run(0.1)
  await shot('2caught-0.1')
  await run(0.5)
  await page.keyboard.press('KeyW') // harmless: must not restart
  await run(1.5)
  await shot('3over')
  const card = await page.evaluate(() => document.querySelector('.gf-post canvas')?.toDataURL('image/png') ?? null)
  if (card) (await import('node:fs')).writeFileSync(`${out}-card.png`, Buffer.from(card.split(',')[1], 'base64'))
  await run(2)
  await shot('4over-later')

  if (card) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save' }).click()])
    console.log('saved as', download.suggestedFilename())
    await page.getByRole('button', { name: 'Copy' }).focus()
    await page.keyboard.press('Enter') // a focused button presses itself and does not restart
    await page.waitForFunction(() => document.querySelector('.gf-post output').textContent, null, { timeout: 8000 }).catch(() => console.log('no status'))
    console.log('copy says', await page.locator('.gf-post output').textContent(), await page.evaluate(async () => (await navigator.clipboard.read()).map((i) => i.types)), await state())
    await page.getByRole('button', { name: 'Ride again' }).focus()
  }
  await page.keyboard.press('KeyR')
  await run(2.5)
  await shot('5restart')
  console.log('after R', await state(), 'copy ms', await page.evaluate(() => window.__copies))
} finally {
  await browser.close()
}
