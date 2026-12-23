// Frame-by-frame "can you see them?" probe of the whole game. Needs the vite server on port 5199.
//
//   node dev/probe.mjs "/?seed=17&auto=1&zone=village" --to 12 --keys "KeyW:0-12,KeyA:1.5-2.2"
//
// --to      game seconds to run (stops 8 s after the avalanche has him)
// --keys    Code:from-to, comma separated
// --catch   game second at which the avalanche is put on his heels (checks an ending wherever he is then)
// --shots   file prefix; with --at (game seconds) saves frames there, --sheet n tiles them
// --mirror  at every --at also measure how much of the glass the avalanche covers
// --size    default 640x360
//
// Reports, per state, the worst visible height (share of the screen) of goat and rider: points on screen and not
// behind snow. Props are ignored (they dither out of the way). Endings also report what is visible and what floats.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { chromium } from 'playwright-core'

const [path, ...rest] = process.argv.slice(2)
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].slice(2)] = rest[i + 1]
const [width, height] = (opt.size ?? '640x360').split('x').map(Number)
const at = (opt.at ?? '').split(',').filter(Boolean).map(Number)
const keys = (opt.keys ?? '').split(',').filter(Boolean).map((k) => {
  const [code, span] = k.split(':')
  const [from, to] = span.split('-').map(Number)
  return { code, from, to, down: false }
})

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
const rows = [], files = []
try {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => console.log('[error]', e.message))
  const url = new URL(path, 'http://localhost:5199')
  url.searchParams.set('manual', '1')
  await page.goto(url.href)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
  await page.evaluate(async () => {
    const { createContact } = await import('/src/track.ts')
    const { Chase } = await import('/src/fx/chase.ts')
    const { blocked } = await import('/src/ui/cameraSpace.ts')
    const step = Chase.prototype.step
    Chase.prototype.step = function (dt, s, ...more) {
      if (window.__catch && !this.caught) this.front = s - 1
      return step.call(this, dt, s, ...more)
    }
    const g = window.__game, p = g.player, contact = createContact()
    const v = () => g.camera.position.clone()
    const point = v(), q = v()
    // under the snow surface, including the point itself
    const snowed = (eye, to) => {
      const len = eye.distanceTo(to)
      for (let i = 1; i <= 14; i++) {
        q.copy(eye).lerp(to, i === 14 ? 1 : (i / 14) * Math.max(0, 1 - 0.35 / len))
        g.track.project(q, p.s, contact)
        if (contact.height < (i === 14 ? -0.2 : -0.1)) return true
      }
      return false
    }
    const seen = (world) => {
      point.copy(world).project(g.camera)
      if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || point.z > 1 || point.z < -1) return null
      return snowed(g.camera.position, world) ? null : point.y
    }
    const tall = (points) => {
      const ys = points.map(seen).filter((y) => y !== null)
      return ys.length ? (Math.max(...ys) - Math.min(...ys)) / 2 : -1
    }
    window.__look = () => {
      g.camera.updateMatrixWorld()
      const m = g.mounts
      const goat = [p.pos.clone().addScaledVector(p.up, 0.1), ...[m.head, m.gripL, m.gripR, m.seat, m.footL, m.footR].map((o) => o.getWorldPosition(v()))]
      const rider = g.scene.getObjectByName('rider')
      const bones = rider.children.find((o) => o.isSkinnedMesh).skeleton.bones
      const bone = bones.map((b) => v().set(b.matrixWorld.elements[12], b.matrixWorld.elements[13], b.matrixWorld.elements[14]).add(rider.position))
      const named = (n) => bone[bones.findIndex((b) => b.name === n)]
      g.track.project(p.pos, p.s, contact)
      const out = {
        phase: g.phase, mode: p.mode, s: Math.round(p.s), u: +p.u.toFixed(1), gap: Math.round(g.avalanche.gap), base: +contact.base.toFixed(1),
        goat: tall(goat), rider: tall(bone), dist: +g.camera.position.distanceTo(named('riderChest') ?? p.pos).toFixed(1),
      }
      // a solid prop (tree, hut, rock) between the lens and his chest, as the camera itself judges it
      if (p.mode === 'crash') out.blocked = blocked(g, g.camera.position, named('riderChest'), p.s, g.obstacles.near(p.s - 14, p.s + 24).filter((o) => o.solid))
      if (g.phase === 'over') {
        out.head = seen(goat[1]) !== null
        out.hat = seen(named('hat')) !== null
        out.boot = seen(named('footR')) !== null
        // anything of the burial or the goat that hangs over a hole or in the air
        let floating = 0
        const mat = g.camera.matrixWorld.clone()
        g.scene.traverse((o) => {
          if (!o.isInstancedMesh || !o.parent?.visible || o.parent.name !== 'burial') return
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, mat)
            q.setFromMatrixPosition(mat).add(o.parent.position)
            g.track.project(q, p.s, contact)
            if (contact.height > 2 || contact.base < -2.5) floating++
          }
        })
        out.floating = floating
      }
      return out
    }
  })
  let next = 0, ended = 0
  for (let f = 0; f < Number(opt.to ?? 8) * 60; f++) {
    const now = f / 60
    for (const k of keys) {
      const want = now >= k.from && now < k.to
      if (want !== k.down) { await page.keyboard[want ? 'down' : 'up'](k.code); k.down = want }
    }
    rows.push(await page.evaluate((c) => {
      if (c) window.__catch = true
      window.__step(1 / 60)
      return window.__look()
    }, opt.catch !== undefined && now >= Number(opt.catch)))
    if (rows.at(-1).phase === 'over' && ++ended > 480) break // eight seconds of the result screen are enough
    if (next < at.length && (f + 1) / 60 >= at[next]) {
      mkdirSync(dirname(opt.shots), { recursive: true })
      const file = `${opt.shots}-${String(next).padStart(2, '0')}.jpg`
      await page.screenshot({ path: file, type: 'jpeg', quality: 88 })
      files.push(file)
      const r = rows.at(-1)
      let extra = ''
      if ('mirror' in opt) {
        const rect = await page.evaluate(() => ({ ...window.__game.mirror.rect, show: window.__game.mirror.show, seed: 0 }))
        if (rect.show > 0.9) {
          // the same glass with and without the slide: what differs is avalanche
          const clip = { x: rect.x + 4, y: rect.y + 4, width: rect.w - 8, height: rect.h - 8 }
          const paint = (on) => page.evaluate((on) => {
            window.__game.scene.getObjectByName('avalanche').children.forEach((o) => (o.visible = on))
            window.__step(0)
          }, on)
          await paint(true)
          const a = (await page.screenshot({ clip })).toString('base64')
          await paint(false)
          const b = (await page.screenshot({ clip })).toString('base64')
          await paint(true)
          const share = await page.evaluate(async ([a, b]) => {
            const read = async (d) => {
              const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${d}`)).blob())
              const c = new OffscreenCanvas(img.width, img.height).getContext('2d')
              c.drawImage(img, 0, 0)
              return c.getImageData(0, 0, img.width, img.height).data
            }
            const x = await read(a), y = await read(b)
            let n = 0
            for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 12) n++
            return n / (x.length / 4)
          }, [a, b])
          extra = ` mirror covered ${(share * 100).toFixed(0)}%`
        } else extra = ` mirror off (${rect.show.toFixed(1)})`
      }
      console.log(`${file} t=${at[next]} ${r.phase}/${r.mode} s=${r.s} u=${r.u} gap=${r.gap} goat ${pct(r.goat)} rider ${pct(r.rider)} cam ${r.dist} m${extra}`)
      next++
    }
  }
} finally {
  await browser.close()
}

function pct(x) { return x < 0 ? 'hidden' : `${(x * 100).toFixed(0)}%` }

if (opt.sheet && files.length > 1) {
  const cols = Number(opt.sheet), w = Math.floor(1920 / cols), h = Math.round((w * height) / width / 2) * 2
  const scaled = files.map((_, i) => `[${i}:v]scale=${w}:${h}[v${i}]`).join(';')
  const layout = files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join('|')
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex',
    `${scaled};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=black`, `${opt.shots}-sheet.jpg`])
  console.log(`${opt.shots}-sheet.jpg`)
}

// ---- report
const groups = { ride: [], crash: [], remount: [], ending: [] }
let remount = -1, over = -1
const remounts = []
rows.forEach((r, i) => {
  const before = rows[i - 1]
  if (before?.mode === 'crash' && (r.mode === 'ride' || r.mode === 'air')) { remount = i; remounts.push(i) }
  if (r.phase === 'over' && over < 0) over = i
  if (over >= 0) { if (i - over > 120) groups.ending.push(r) }
  else if (r.phase !== 'run' || i < 100) return
  else if (r.mode === 'crash') groups.crash.push(r)
  else if (remount >= 0 && i - remount < 60) groups.remount.push(r)
  else if (r.mode !== 'buried') groups.ride.push(r)
})
for (const [name, list] of Object.entries(groups)) {
  if (!list.length) continue
  const worst = (k) => pct(Math.min(...list.map((r) => r[k])))
  const median = (k) => pct([...list].sort((a, b) => a[k] - b[k])[list.length >> 1][k])
  const longest = (k) => {
    let run = 0, best = 0
    for (const r of list) best = Math.max(best, (run = r[k] < 0 ? run + 1 : 0))
    return `${(best / 60).toFixed(2)} s`
  }
  const low = list.reduce((a, b) => (b.goat < a.goat ? b : a))
  if (name === 'ride' && low.goat < 0.15) console.log(`  lowest riding frame at ${(rows.indexOf(low) / 60).toFixed(2)} s, s=${low.s}`)
  console.log(`${name.padEnd(7)} ${String(list.length).padStart(4)} frames  goat worst ${worst('goat')} median ${median('goat')} hidden<=${longest('goat')}  rider worst ${worst('rider')} median ${median('rider')} hidden<=${longest('rider')}  cam ${Math.min(...list.map((r) => r.dist))}..${Math.max(...list.map((r) => r.dist))} m`)
}
rows.forEach((r, i) => {
  if (r.mode !== 'crash' || rows[i - 1]?.mode === 'crash') return
  let n = 0, run = 0, best = 0
  for (let j = i; rows[j]?.mode === 'crash'; j++) {
    n += rows[j].blocked
    best = Math.max(best, (run = rows[j].blocked ? run + 1 : 0))
  }
  console.log(`crash at ${(i / 60).toFixed(2)} s (s=${r.s}${r.base < -2 ? ', pit' : ''}): first frame ${r.blocked ? 'BLOCKED' : 'clear'}, behind a prop ${(n / 60).toFixed(2)} s, longest ${(best / 60).toFixed(2)} s`)
})
for (const i of remounts) {
  const h = (a, b) => pct(Math.min(...rows.slice(i + a, i + b).map((r) => r.goat)))
  console.log(`remount at ${(i / 60).toFixed(2)} s: goat in first 0.25 s ${h(0, 15)}, at 0.25 s ${h(15, 16)}, after that (to 1 s) ${h(15, 60)}`)
}
if (groups.ending.length) {
  const list = groups.ending, share = (k) => `${Math.round((100 * list.filter((r) => r[k]).length) / list.length)}%`
  const end = list[Math.min(120, list.length - 1)]
  console.log(`ending  +4 s: s=${end.s} u=${end.u} base=${end.base}  head seen ${share('head')}, hat ${share('hat')}, boot ${share('boot')} of frames from +2 s; floating pieces max ${Math.max(...list.map((r) => r.floating))}`)
}
