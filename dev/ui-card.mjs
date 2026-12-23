// Rides a run by script and saves the postcard it kept, plus a mid-run frame.
//   node dev/ui-card.mjs "?seed=1" 1600x900 "KeyW:0-90" shots/ui/card
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [query = '?seed=1', size = '1600x900', script = 'KeyW:0-90', out = 'shots/ui/card'] = process.argv.slice(2)
const [width, height] = size.split('x').map(Number)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => console.log('[error]', e.message))
  await page.goto(`http://localhost:5199/${query}&auto=1&manual=1`)
  await page.waitForSelector('body[data-ready]', { timeout: 60_000, state: 'attached' })
  const held = new Set()
  const keys = script.split(',').map((k) => { const [code, span] = k.split(':'); const [from, to] = span.split('-').map(Number); return { code, from, to } })
  for (let t = 0; t < 90 && (await page.evaluate(() => window.__game.phase)) !== 'over'; t += 0.1) {
    for (const k of keys) {
      const want = t >= k.from && t < k.to
      if (want !== held.has(k)) { held[want ? 'add' : 'delete'](k); await page.keyboard[want ? 'down' : 'up'](k.code) }
    }
    await page.evaluate(() => { for (let i = 0; i < 6; i++) window.__step(1 / 60) })
  }
  await page.evaluate(() => { for (let i = 0; i < 180; i++) window.__step(1 / 60) })
  await page.waitForTimeout(900)
  const card = await page.evaluate(() => document.querySelector('.gf-post canvas')?.toDataURL('image/jpeg', 0.9) ?? null)
  if (card) writeFileSync(`${out}.jpg`, Buffer.from(card.split(',')[1], 'base64'))
  else console.log('no postcard')
} finally {
  await browser.close()
}
