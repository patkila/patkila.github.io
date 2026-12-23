// `node dev/audio-run.mjs` : offline numbers for every sound, then a live soak that checks node count and CPU.
// `node dev/audio-run.mjs soak=120` sets the soak length in seconds. Needs the dev server on 5199.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const soak = Number((process.argv[2] ?? 'soak=60').split('=')[1])
mkdirSync('shots/audio', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
let failed = false
const open = async (path) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on('pageerror', (e) => { failed = true; console.log('[error]', e.stack) })
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.location().url.endsWith('favicon.ico') && console.log(`[${m.type()}]`, m.text()))
  await page.goto(`http://localhost:5199${path}`)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 300000 })
  return page
}
try {
  const test = await open('/dev/audio.html?test=1')
  console.log((await test.evaluate(() => window.__report)).join('\n'))
  await test.screenshot({ path: 'shots/audio/voices.png', fullPage: true })
  await test.close()

  const page = await open('/dev/audio.html')
  await page.waitForTimeout(500)
  console.log('--- live, before a gesture', await page.evaluate(() => window.__audio()))
  await page.mouse.click(900, 400)
  await page.keyboard.press('KeyM')
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.__resetCost())
  for (let k = 1; k <= 6; k++) { await page.waitForTimeout(10000); console.log(`idle ${k * 10}s`, JSON.stringify(await page.evaluate(() => window.__audio()))) }
  const names = ['jump', 'land', 'crash', 'bleat', 'ram', 'trick', 'remount', 'zone', 'surge', 'near miss', 'smash cow', 'smash skier', 'smash icicle', 'step']
  const set = (id, v) => page.evaluate(([id, v]) => { document.getElementById(id).value = v }, [id, v])
  const t0 = Date.now()
  let i = 0, next = 10
  while (Date.now() - t0 < soak * 1000) {
    await page.getByRole('button', { name: names[i++ % names.length], exact: true }).click()
    if (i % 12 === 0) { await set('threat', Math.random()); await set('cave', Math.random()); await set('ice', Math.random()) }
    if (i % 40 === 0) { await set('timeScale', 0.3); await page.waitForTimeout(500); await set('timeScale', 1) }
    await page.waitForTimeout(250)
    if (Date.now() - t0 > next * 1000) { console.log(`t=${next}s`, JSON.stringify(await page.evaluate(() => window.__audio()))); next += 10 }
  }
  for (const id of ['threat', 'cave', 'ice']) await set(id, 0)
  await page.waitForTimeout(5000)
  console.log('settled', await page.evaluate(() => window.__audio()))
  await page.getByRole('button', { name: 'caught', exact: true }).click()
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: 'reset', exact: true }).click()
  await page.waitForTimeout(1000)
  console.log('after caught+reset', await page.evaluate(() => window.__audio()))
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
