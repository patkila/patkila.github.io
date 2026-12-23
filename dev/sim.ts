import * as THREE from 'three'
import type { Obstacle, System } from '../src/contract.ts'
import { Placement } from '../src/props/placement.ts'
import { createSim } from '../src/sim/index.ts'
import { devGame, run } from './harness.ts'

/**
 * The real sim with a blob goat, real obstacle positions as boxes and a chase cam.
 * ?bot=1 autopilot, ?zone=, ?at=, ?plot=1 traces speed / height / theta / roll over game time.
 */
const q = new URLSearchParams(location.search)
const game = devGame({ ground: false })
const { track, player: p, scene, camera } = game

const placement = new Placement(track)
game.obstacles = { near: (a, b) => placement.near(a, b), smash: (o: Obstacle) => { o.gone = true } }
const sim = createSim(game)

// ---- ground and obstacle boxes, built in 100 m pieces around the goat
const snow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
const boxGeo = new THREE.BoxGeometry(1, 1, 1)
const solidMat = new THREE.MeshStandardMaterial({ color: 0x4a3f38 }), softMat = new THREE.MeshStandardMaterial({ color: 0xd98a2b })
const chunks = new Map<number, THREE.Group>()
function chunk(i: number): THREE.Group {
  const g = new THREE.Group(), nu = 96, ns = 100, s0 = i * ns
  const origin = track.surface(s0, 0, new THREE.Vector3()), v = new THREE.Vector3()
  const pos = new Float32Array((nu + 1) * (ns + 1) * 3), col = new Float32Array(pos.length), index: number[] = []
  for (let a = 0; a <= ns; a++) for (let b = 0; b <= nu; b++) {
    const s = s0 + a, u = (b / nu * 2 - 1) * track.uMax(s), k = (a * (nu + 1) + b) * 3
    track.surface(s, u, v).sub(origin).toArray(pos, k)
    const stripe = (Math.floor(s / 5) + Math.floor(u / 4)) & 1 ? 1 : 0.86
    const ice = track.ice(s), deep = track.bump(s, u) < -2 ? 0.25 : 1
    col.set([(0.92 - ice * 0.5) * stripe * deep, (0.94 - ice * 0.2) * stripe * deep, stripe * deep], k)
    if (a < ns && b < nu) {
      const j = a * (nu + 1) + b, n = j + nu + 1
      index.push(j, j + 1, n, n, j + 1, n + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  const ground = new THREE.Mesh(geo, snow)
  ground.position.copy(origin)
  ground.receiveShadow = true
  g.add(ground)
  for (const o of placement.near(s0, s0 + ns - 0.01)) {
    const box = new THREE.Mesh(boxGeo, o.solid ? solidMat : softMat)
    box.scale.set(o.radius * 1.6, o.height, o.radius * 1.6)
    box.position.copy(o.pos).addScaledVector(o.up, o.height / 2)
    box.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), o.up)
    box.userData = o
    g.add(box)
  }
  return g
}
const world: System = {
  reset() {},
  update() {
    const at = Math.floor(p.s / 100)
    for (let i = Math.max(0, at - 1); i <= at + 4; i++) if (!chunks.has(i)) {
      const c = chunk(i)
      chunks.set(i, c)
      scene.add(c)
    }
    for (const [i, c] of chunks) {
      if (i < at - 1) { scene.remove(c); chunks.delete(i) }
      else for (const m of c.children) if ((m.userData as Obstacle).gone) m.visible = false
    }
  },
}

// ---- blob goat: barrel, head (shows heading), four legs (shows roll)
const blob = new THREE.Group()
const hide = new THREE.MeshStandardMaterial({ color: 0x9c6b43 })
const part = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = hide) => {
  const b = new THREE.Mesh(boxGeo, m)
  b.scale.set(w, h, d)
  b.position.set(x, y, z)
  b.castShadow = true
  blob.add(b)
  return b
}
const body = part(0.55, 0.5, 1.15, 0, 0.85, 0)
part(0.3, 0.32, 0.45, 0, 1.3, -0.68)
part(0.5, 0.06, 0.06, 0, 1.55, -0.6, solidMat)
part(0.2, 0.75, 0.3, 0, 1.45, 0.1, softMat)
for (const x of [-0.2, 0.2]) for (const z of [-0.45, 0.45]) part(0.12, 0.65, 0.12, x, 0.32, z)
scene.add(blob)
const follow: System = {
  reset() {},
  update() {
    blob.position.copy(p.pos)
    blob.quaternion.copy(p.quat)
    body.scale.y = 0.5 * (1 - 0.25 * p.jumpCharge)
  },
}

// ---- chase cam along the velocity, level-ish on walls
const dir = new THREE.Vector3(), want = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3()
const chase: System = {
  reset() { dir.set(0, -0.3, -1).normalize(); up.set(0, 1, 0) },
  update(dt) {
    if (p.speed > 3 && p.mode !== 'crash') dir.lerp(want.copy(p.vel).normalize(), 1 - Math.exp(-4 * dt)).normalize()
    up.lerp(want.set(0, 0.6, 0).add(p.normal).normalize(), 1 - Math.exp(-4 * dt)).normalize()
    camera.up.copy(up)
    camera.position.copy(p.pos).addScaledVector(dir, -Number(q.get('dist') ?? 6)).addScaledVector(up, 2.4)
    camera.lookAt(at.copy(p.pos).addScaledVector(up, 0.9).addScaledVector(dir, 3))
  },
}

// ---- readout and traces
const hud = document.createElement('canvas')
hud.width = innerWidth
hud.height = innerHeight
hud.style.cssText = 'position:fixed;inset:0;pointer-events:none'
document.body.append(hud)
const g2 = hud.getContext('2d')!
const hist: number[][] = []
const log: string[] = []
let t = 0
game.events.on('trick', (e) => log.push(`${t.toFixed(1)} ${e.name} +${e.points}`))
game.events.on('crash', (e) => log.push(`${t.toFixed(1)} CRASH ${e.cause}`))
game.events.on('land', (e) => log.push(`${t.toFixed(1)} land ${e.impact.toFixed(1)} after ${e.airTime.toFixed(2)}s`))
const traces = [
  { name: 'speed 0..40', lo: 0, hi: 40, color: '#c33' }, { name: 'height 0..8', lo: 0, hi: 8, color: '#06c' },
  { name: 'theta -3.14..3.14', lo: -3.14, hi: 3.14, color: '#093' }, { name: 'body roll -3.14..3.14', lo: -3.14, hi: 3.14, color: '#a0a' },
  { name: 'felt accel 0..150', lo: 0, hi: 150, color: '#e80' },
  { name: 'drift angle -1.5..1.5', lo: -1.5, hi: 1.5, color: '#700' }, { name: 'steer -1..1', lo: -1, hi: 1, color: '#000' },
]
const flat = new THREE.Vector3()
const plot: System = {
  reset() { hist.length = 0; log.length = 0; t = 0 },
  update(dt) {
    t += dt
    flat.crossVectors(p.fwd, THREE.Object3D.DEFAULT_UP).normalize()
    const roll = Math.atan2(p.up.dot(flat), p.up.y)
    const slip = Math.atan2(flat.copy(p.vel).dot(p.right), p.vel.dot(p.fwd))
    hist.push([t, p.speed, p.height, p.theta, -roll, p.accel.length(), p.mode === 'ride' && p.speed > 3 ? -slip : 0, p.steer])
    g2.clearRect(0, 0, hud.width, hud.height)
    g2.font = '14px monospace'
    g2.fillStyle = '#000'
    g2.fillText(`${p.mode} v=${p.speed.toFixed(1)} s=${p.s.toFixed(0)} u=${p.u.toFixed(1)} th=${p.theta.toFixed(2)} h=${p.height.toFixed(2)}`
      + ` ${p.wallrun ? 'WALL' : ''} combo ${game.score.combo} style ${game.score.style}`, 10, 18)
    log.slice(-6).forEach((l, i) => g2.fillText(l, 10, 36 + i * 16))
    if (!q.has('plot')) return
    const w = hud.width, rowH = 90, span = Number(q.get('span') ?? 40)
    traces.forEach((tr, i) => {
      const y0 = hud.height - (traces.length - i) * rowH
      g2.fillStyle = 'rgba(255,255,255,0.9)'
      g2.fillRect(0, y0, w, rowH - 2)
      g2.strokeStyle = '#999'
      g2.beginPath()
      const zero = y0 + rowH - 4 - ((0 - tr.lo) / (tr.hi - tr.lo)) * (rowH - 8)
      g2.moveTo(0, zero); g2.lineTo(w, zero); g2.stroke()
      g2.strokeStyle = tr.color
      g2.beginPath()
      for (const h of hist) {
        if (h[0]! < t - span) continue
        const x = w * (1 - (t - h[0]!) / span)
        g2.lineTo(x, y0 + rowH - 4 - ((Math.min(Math.max(h[i + 1]!, tr.lo), tr.hi) - tr.lo) / (tr.hi - tr.lo)) * (rowH - 8))
      }
      g2.stroke()
      g2.fillStyle = tr.color
      g2.fillText(`${tr.name}  (${span}s)`, 6, y0 + 14)
    })
  },
}

run(game, [sim, world, follow, chase, plot])
