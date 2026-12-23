// Rider checks on the real game (server on 5199). Prints numbers, saves nothing but what is named.
//   node dev/rider-title.mjs            title: horn-to-cloth and horn-to-arm clearance, grip error, wrist bend, over 75 s
//   node dev/rider-title.mjs ride out.json   riding: rider bone matrices at fixed times, to diff before and after
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [mode = 'title', out] = process.argv.slice(2)
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
})

// runs in the page: signed distance from the horn surface to the rider's surface, gloves excluded
function measure() {
  const scene = window.__game.scene
  const root = scene.getObjectByName('rider')
  const body = root.children.find((o) => o.isSkinnedMesh)
  let keratin
  scene.getObjectByName('goat').traverse((o) => { if (o.isSkinnedMesh && o.material.roughness === 0.42) keratin = o })
  const V = body.position.constructor
  scene.updateMatrixWorld(true)
  const names = body.skeleton.bones.map((b) => b.name)
  const geo = body.geometry, p = new V(), n = new V(), wrist = [new V(), new V()]
  ;['handL', 'handR'].forEach((h, i) => wrist[i].setFromMatrixPosition(body.skeleton.bones[names.indexOf(h)].matrixWorld).add(root.position))
  const CELL = 0.12, grid = new Map(), key = (x, y, z) => `${x},${y},${z}`
  for (let i = 0; i < geo.attributes.position.count; i++) {
    let best = 0
    for (let k = 1; k < 4; k++) if (geo.attributes.skinWeight.getComponent(i, k) > geo.attributes.skinWeight.getComponent(i, best)) best = k
    const bone = geo.attributes.skinIndex.getComponent(i, best), name = names[bone]
    if (/^(hand|f\d|t\d)/.test(name)) continue
    body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld)
    const arm = /^(upper|fore)/.test(name)
    if (arm && p.distanceTo(wrist[name.endsWith('L') ? 0 : 1]) < 0.11) continue // the cuff touches the horn by design
    n.fromBufferAttribute(geo.attributes.normal, i).transformDirection(body.skeleton.bones[bone].matrixWorld)
    const k = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push({ p: p.clone(), n: n.clone(), part: arm ? 'arm' : 'cloth', name })
  }
  const result = { cloth: CELL, arm: CELL, at: {} }
  const h = new V(), d = new V()
  for (let i = 0; i < keratin.geometry.attributes.position.count; i++) {
    if (keratin.geometry.attributes.position.getY(i) < 1.3) continue // hooves
    keratin.getVertexPosition(i, h).applyMatrix4(keratin.matrixWorld)
    const c = [h.x, h.y, h.z].map((v) => Math.floor(v / CELL))
    let near, dist = CELL
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
      for (const v of grid.get(key(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
        const l = v.p.distanceTo(h)
        if (l < dist) { dist = l; near = v }
      }
    }
    if (!near) continue
    // the normal only says "inside" close to the surface
    const signed = dist < 0.05 && d.subVectors(h, near.p).dot(near.n) < -0.004 ? -dist : dist
    if (signed < result[near.part]) { result[near.part] = signed; result.at[near.part] = near.name }
  }
  const gap = root.userData.gripError
  let wristBend = 0
  ;[['L', -1], ['R', 1]].forEach(([tag, side], i) => {
    if (Number.isNaN(gap[i])) return
    const fore = new V().setFromMatrixPosition(body.skeleton.bones[names.indexOf('fore' + tag)].matrixWorld)
    const hand = body.skeleton.bones[names.indexOf('hand' + tag)].matrixWorld
    const at = new V().setFromMatrixPosition(hand).sub(fore)
    wristBend = Math.max(wristBend, new V(side * 0.643, -0.766, 0).transformDirection(hand).angleTo(at) * 180 / Math.PI)
  })
  return { ...result, gap: [...gap], wrist: wristBend }
}

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
page.on('pageerror', (e) => console.log('[error]', e.message))
await page.goto(`http://localhost:5199/?seed=1&manual=1${mode === 'ride' ? '&auto=1&bot=1' : ''}`)
await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__step(1 / 60) }, n)

if (mode === 'ride') {
  const dump = []
  for (let s = 1; s <= 16; s++) {
    await step(60)
    dump.push(await page.evaluate(() => {
      const root = window.__game.scene.getObjectByName('rider')
      const body = root.children.find((o) => o.isSkinnedMesh)
      return { mode: window.__game.player.mode, m: body.skeleton.bones.flatMap((b) => [...b.matrixWorld.elements]) }
    }))
  }
  writeFileSync(out, JSON.stringify(dump))
  console.log(out, dump.map((d) => d.mode).join(' '))
} else {
  const worst = { cloth: 0.12, arm: 0.12, gap: 0, wrist: 0 }
  const when = {}
  let held = 0, one = 0, samples = 0
  for (let t = 0.25; t <= 75; t += 0.25) {
    await step(15)
    const r = await page.evaluate(measure)
    samples++
    const gaps = r.gap.filter((g) => !Number.isNaN(g))
    if (gaps.length === 2) held++
    else if (gaps.length === 1 && !Number.isNaN(r.gap[0])) one++
    if (t < 1) continue
    for (const part of ['cloth', 'arm']) if (r[part] < (part === 'cloth' ? 0.05 : 0.02)) console.log(`  t=${t} ${part} ${(r[part] * 100).toFixed(1)} ${r.at[part]} hands ${r.gap.map((g) => (Number.isNaN(g) ? 'off' : 'on')).join('/')}`)
    for (const part of ['cloth', 'arm']) if (r[part] < worst[part]) { worst[part] = r[part]; when[part] = `t=${t} ${r.at[part]}` }
    worst.gap = Math.max(worst.gap, ...gaps)
    worst.wrist = Math.max(worst.wrist, r.wrist)
  }
  console.log(`clearance cm: cloth ${(worst.cloth * 100).toFixed(1)} (${when.cloth}), arm ${(worst.arm * 100).toFixed(1)} (${when.arm})`)
  console.log(`grip error max ${(worst.gap * 1000).toFixed(1)} mm, wrist bend max ${worst.wrist.toFixed(0)} deg`)
  console.log(`samples ${samples}: both on horns ${held}, near hand only ${one}, other ${samples - held - one}`)
}
await browser.close()
