// Asserts the rider can always reach the horns (<= 0.62 m) in every pose; prints CPU cost. node dev/goat-check.mjs
import { chromium } from 'playwright-core'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
page.on('pageerror', (e) => console.log(e.message))
page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 2000)))
for (const q of ['', 'mode=ram', 'mode=rammed', 'mode=stumble', 'mode=ram&still=1', 'mode=steerL', 'mode=steerR&speed=40', 'mode=brake&speed=9', 'mode=charge', 'mode=bleat&still=1', 'speed=1', 'speed=4', 'speed=45', 'zone=halfpipe', 'zone=cave', 'zone=gorge']) {
  await page.goto(`http://localhost:5199/dev/goat.html?manual=1&${q}`)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
  const r = await page.evaluate(async () => {
    const g = window.__game, p = g.player
    let steps = 0, clamped = 0, was = [0, 0], accel = []
    const dist = []
    g.events.on('step', () => steps++)
    const sys = g.scene.getObjectByName('goat')
    let reach = 0, seat = [9, -9], foot = 0, sink = 0, nan = 0
    const V = p.pos.constructor, a = new V(), q = p.quat.constructor
    const inv = new q()
    for (let i = 0; i < 600; i++) {
      window.__step(1 / 60)
      inv.copy(p.quat).invert()
      const m = g.mounts
      for (const [n, x] of [['gripL', -0.2], ['gripR', 0.2]]) {
        a.setFromMatrixPosition(m[n].matrixWorld).sub(p.pos).applyQuaternion(inv)
        if (!Number.isFinite(a.x)) nan++
        const d = Math.hypot(a.x - x, a.y - 1.62, a.z + 0.02); reach = Math.max(reach, d); if (d > 0.598) clamped++; dist.push(d)
      }
      a.setFromMatrixPosition(m.seat.matrixWorld).sub(p.pos).applyQuaternion(inv)
      seat = [Math.min(seat[0], a.y), Math.max(seat[1], a.y)]
      // seat acceleration in goat space: the rider has to be able to sit this out
      if (i > 1) accel.push(Math.abs(a.y - 2 * was[1] + was[0]) * 3600)
      was = [was[1], a.y]
    }
    dist.sort((x, y) => x - y)
    accel.sort((x, y) => x - y)
    return { clamped: +(clamped / 1200).toFixed(3), med: +dist[600].toFixed(3), reach: +reach.toFixed(3), seatY: seat.map((v) => +v.toFixed(2)), seatAcc95: +accel[Math.floor(accel.length * 0.95)].toFixed(1), steps, nan }
  })
  console.log(q || 'gallop', JSON.stringify(r))
  if (r.reach > 0.62 || r.nan) process.exitCode = 1
}
// the real rider on the real horns: wrist bend (forearm against knuckles) and how far the fists are off the grips
await page.goto('http://localhost:5199/?manual=1&auto=1&bot=1&seed=1')
await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
console.log('rider wrists', await page.evaluate(() => {
  const g = window.__game, rider = g.scene.getObjectByName('rider'), bones = rider.children[0].skeleton.bones
  const at = (n) => new g.player.pos.constructor().setFromMatrixPosition(bones.find((b) => b.name === n).matrixWorld)
  const bend = [], error = []
  for (let i = 0; i < 900; i++) {
    window.__step(1 / 60)
    if (g.player.mode !== 'ride' || i % 3) continue
    for (const [k, side] of ['L', 'R'].entries()) {
      const e = rider.userData.gripError[k]
      if (Number.isNaN(e)) continue
      const hand = at('hand' + side), fore = hand.clone().sub(at('fore' + side)), knuckle = at('f1' + side).sub(hand)
      bend.push(fore.angleTo(knuckle) * 180 / Math.PI)
      error.push(e)
    }
  }
  const q = (a, f) => +a.sort((x, y) => x - y)[Math.floor((a.length - 1) * f)].toFixed(3)
  return { samples: bend.length, bendMedian: q(bend, 0.5), bend95: q(bend, 0.95), bendMax: q(bend, 1), gripErr95: q(error, 0.95) }
}))
// CPU: time the goat's own update by stubbing the renderer
await page.goto('http://localhost:5199/dev/goat.html?manual=1')
await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
console.log('cpu ms/step (ride+goat+cam, no render)', await page.evaluate(() => {
  const g = window.__game, render = g.renderer.render
  g.renderer.render = () => {}
  for (let i = 0; i < 200; i++) window.__step(1 / 60)
  const t = performance.now()
  for (let i = 0; i < 2000; i++) window.__step(1 / 60)
  const ms = (performance.now() - t) / 2000
  g.renderer.render = render
  return ms.toFixed(3)
}))
await browser.close()
