import * as THREE from 'three'
import type { Game, Obstacle, ObstacleKind, System } from '../contract.ts'
import { damp } from '../util/math.ts'
import { Debris } from './debris.ts'
import { fadeTargets, propMaterial, treeMaterial } from './materials.ts'
import * as models from './models.ts'
import { pineGeometry } from './pine.ts'
import { ARCH_L, ARCH_R, LOG, Placement, SKI_RUN, SLAB, SLALOM, type Decor, type Prop } from './placement.ts'
import { Pool, type Handle } from './pool.ts'

/**
 * Trees, rocks, huts, cows and the rest of the obstacles: `createProps(game)` sets game.obstacles.
 * Slabs stream into shared instance pools; a slab is rewritten only when it enters, leaves or changes LOD.
 */

const NEAR = 1, FAR = 2
type Tier = typeof NEAR | typeof FAR
const JACKETS = [0xe0342c, 0x1f7ae0, 0xf5b81f, 0x21b06a, 0xd23c9a, 0xff6a13].map((c) => new THREE.Color(c))
const jacket = (id: number) => JACKETS[Math.abs(id) % JACKETS.length]!
/** Trees further than this from the middle of the track never need the detailed mesh. */
const DETAIL_U = 24

interface Live { tier: Tier; handles: Handle[]; props: Prop[] }

export function createProps(game: Game): System {
  const { track, scene, env } = game
  const low = game.quality === 'low'
  const view = { behind: 60, ahead: low ? 300 : 420, nearBehind: 30, nearAhead: low ? 50 : 100 }

  const solid = propMaterial(env)
  const tree = treeMaterial(env)
  const pools: Pool[] = []
  const pool = (name: string, g: THREE.BufferGeometry, capacity: number, cast = true, material: THREE.Material = solid) => {
    const p = new Pool(`props-${name}`, g, material, capacity, cast && !low)
    pools.push(p)
    scene.add(p.mesh)
    return p
  }

  const nearPine = [0, 1, 2].map((v) => pool(`pine-near-${v}`, pineGeometry(v, low), 160, true, tree))
  // the only shadows kept on low
  for (const p of nearPine) p.mesh.castShadow = true
  const farPine = [0, 1, 2].map((v) => pool(`pine-far-${v}`, pineGeometry(v, true, low), 900, false, tree))
  const rocks = [0, 1].map(models.rock)
  const nearRock = rocks.map((g, v) => pool(`rock-near-${v}`, g, 90))
  const farRock = rocks.map((g, v) => pool(`rock-far-${v}`, g, 200, false))
  const huts = [0, 1].map((v) => pool(`hut-${v}`, models.chalet(v), 30))
  const kinds: Partial<Record<ObstacleKind, Pool>> = {
    hay: pool('hay', models.hay(), 60),
    snowman: pool('snowman', models.snowman(), 80),
    skier: pool('skier', models.skier(false), 40),
    cow: pool('cow', models.cow(false), 40),
    icicle: pool('icicle', models.icicle(), 200),
    sign: pool('sign', models.sign(), 60),
  }
  const fences = [pool('fence', models.railFence(), 90), pool('log', models.log(), 40)]
  const gates = { [SLALOM]: pool('gate-slalom', models.slalomGate(), 120), [ARCH_L]: pool('arch-l', models.arch(1), 6), [ARCH_R]: pool('arch-r', models.arch(-1), 6) }

  const debris = new Debris(track, propMaterial(env, false))
  scene.add(debris.group)

  const placement = new Placement(track)
  const live = new Map<number, Live>()
  const handles = new Map<number, Handle>() // obstacle id -> instance
  const skiing = new WeakMap<Prop, { s: number; u: number; age: number }>()
  const brushed = new Set<number>()
  const origin = new THREE.Vector3()

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion()
  const p = new THREE.Vector3(), size = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0)
  const snow = new THREE.Color(0xf0f5ff)
  const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }

  /** Things that grow or are built stay upright; things that rest lie on the slope and face down the track. */
  function matrix(o: Prop | Decor, kind: ObstacleKind): THREE.Matrix4 {
    const upright = kind === 'pine' || kind === 'hut' || kind === 'snowman' || kind === 'sign' || kind === 'gate'
    up.copy(o.up)
    if (upright) up.lerp(Y, kind === 'gate' ? 0.6 : 0.85).normalize()
    let yaw = o.yaw
    if (kind !== 'pine' && kind !== 'rock' && kind !== 'icicle') yaw -= track.yaw(o.s)
    q.setFromUnitVectors(Y, up).multiply(qy.setFromAxisAngle(Y, yaw))
    p.subVectors(o.pos, origin)
    if (kind === 'pine' || kind === 'rock') p.y -= 0.12 * o.scale
    return m.compose(p, q, size.setScalar(o.scale))
  }

  function poolFor(o: Prop, tier: Tier): Pool {
    switch (o.kind) {
      case 'pine': return (tier === NEAR && Math.abs(o.u) < DETAIL_U ? nearPine : farPine)[o.variant]!
      case 'rock': return (tier === NEAR ? nearRock : farRock)[o.variant]!
      case 'hut': return huts[o.variant]!
      case 'fence': return fences[o.variant === LOG ? 1 : 0]!
      case 'gate': return gates[o.variant as 0 | 1 | 2]
      default: return kinds[o.kind]!
    }
  }

  function unload(i: number): void {
    const slab = live.get(i)
    if (!slab) return
    for (const h of slab.handles) h.pool.remove(h)
    for (const o of slab.props) handles.delete(o.id)
    live.delete(i)
  }

  function load(i: number, tier: Tier): void {
    unload(i)
    const { props, decor } = placement.slab(i)
    const slab: Live = { tier, handles: [], props }
    for (const o of props) {
      if (o.gone) continue
      const h = poolFor(o, tier).add(matrix(o, o.kind), o.kind === 'skier' ? jacket(o.id) : undefined)
      if (!h) continue
      slab.handles.push(h)
      handles.set(o.id, h)
    }
    for (let k = 0; k < decor.length; k += low ? 3 : 1) {
      const d = decor[k]!
      // decor stands far out on the banks, so the cheap trees are enough at any range
      const h = (d.kind === 'pine' ? farPine : farRock)[d.variant]!.add(matrix(d, d.kind))
      if (h) slab.handles.push(h)
    }
    live.set(i, slab)
  }

  /** Brings at most `budget` slabs to the tier they should have, nearest first. */
  function stream(budget: number, s: number): void {
    const first = Math.max(0, Math.floor((s - view.behind) / SLAB)), last = Math.floor((s + view.ahead) / SLAB)
    for (const i of live.keys()) {
      if (i < first || i > last) unload(i)
    }
    for (let i = first; i <= last && budget > 0; i++) {
      const tier: Tier = i * SLAB < s + view.nearAhead && (i + 1) * SLAB > s - view.nearBehind ? NEAR : FAR
      if (live.get(i)?.tier !== tier) {
        load(i, tier)
        budget--
      }
    }
  }

  function ski(o: Prop, dt: number): void {
    let k = skiing.get(o)
    if (!k) skiing.set(o, (k = { s: o.s, u: o.u, age: 0 }))
    k.age += dt
    const run = SKI_RUN * (1 - Math.exp(-k.age / 7))
    const phase = k.age * 1.1 + o.id
    o.s = k.s + run
    o.u = k.u + (Math.sin(phase) - Math.sin(o.id)) * 1.3 * damp(1, 0, 0.3, k.age)
    track.surface(o.s, o.u, o.pos)
    track.normalAt(o.s, o.u, o.up, 0.8)
    o.yaw = -Math.cos(phase) * 0.55
    const h = handles.get(o.id)
    h?.pool.set(h, matrix(o, 'skier'))
  }

  function smash(o: Obstacle, vel: THREE.Vector3, ram: boolean, chains = ram): void {
    if (o.gone) return
    o.gone = true
    const h = handles.get(o.id)
    if (h) {
      h.pool.remove(h)
      const slab = live.get(Math.floor(o.id / 1000))
      if (slab) slab.handles.splice(slab.handles.indexOf(h), 1)
      handles.delete(o.id)
    }
    debris.playerSpeed = game.player.speed
    debris.smash(o, vel, jacket(o.id), ram, chains)
  }

  // a crash into something standing throws bark, needles and snow from the point of contact
  game.events.on('crash', ({ vel, cause }) => {
    if (cause !== 'obstacle') return
    const { pos, s } = game.player
    let hit: Obstacle | undefined, gap = 3
    for (const o of placement.near(s - 6, s + 6)) {
      const d = Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) - o.radius
      if ((o.kind === 'pine' || o.kind === 'hut') && d < gap) [hit, gap] = [o, d]
    }
    if (!hit) return
    const at = pos.clone().sub(hit.pos).setY(0).clampLength(0, hit.radius).add(hit.pos)
    debris.smash({ ...hit, pos: at, radius: 0.6, height: 2.4 }, vel.clone().multiplyScalar(0.3), snow, false)
  })

  let rider: THREE.Object3D | undefined

  game.obstacles = {
    near: (s0, s1) => placement.near(s0, s1),
    smash: (o, vel) => smash(o, vel, game.player.ram > 0.3),
  }

  // chain reaction: whatever a rammed cow or skier meets bursts too. Collected first, smashed after the flight step.
  const hits: Array<{ o: Obstacle; vel: THREE.Vector3 }> = []
  debris.onFlight = (pos, vel, s) => {
    for (let i = Math.floor((s - 3) / SLAB); i <= Math.floor((s + 3) / SLAB); i++) {
      for (const o of live.get(i)?.props ?? []) {
        if (o.gone || o.solid || Math.abs(o.s - s) > 3 || hits.some((h) => h.o === o)) continue
        // what is right under the goat's nose is his to hit
        if (o.pos.distanceToSquared(game.player.pos) < 36) continue
        p.subVectors(pos, o.pos)
        const h = p.dot(o.up)
        if (h < -1 || h > o.height + 2.5 || p.addScaledVector(o.up, -h).length() > o.radius + 1.6) continue
        // the next one leaves a little slower, or a fence row would accelerate the cows into orbit
        hits.push({ o, vel: new THREE.Vector3(vel.x * 0.65, 0, vel.z * 0.65) })
      }
    }
  }

  return {
    reset() {
      for (const pl of pools) pl.clear()
      live.clear()
      handles.clear()
      brushed.clear()
      placement.clear(game.startS)
      debris.clear()
      // shortcut: instances are relative to the run's start; float error stays under 1 mm for about 10 km
      track.frame(game.startS, frame)
      origin.copy(frame.pos)
      for (const pl of pools) pl.mesh.position.copy(origin)
      debris.group.position.copy(origin)
      // sim owns player.s and may not have moved it yet
      stream(Infinity, game.startS)
    },

    update(dt) {
      const player = game.player
      stream(1, player.s)
      rider ??= scene.getObjectByName('rider')
      const chest = rider?.userData['chest'] as THREE.Vector3 | undefined
      const down = player.mode === 'crash' || player.mode === 'buried'
      fadeTargets.uFadeB.value.copy(player.pos).addScaledVector(player.up, 0.8)
      fadeTargets.uFadeA.value.copy(chest ?? fadeTargets.uFadeB.value)
      if (!down) fadeTargets.uFadeB.value.copy(fadeTargets.uFadeA.value)
      for (const slab of live.values()) {
        if (slab.tier !== NEAR) continue
        for (const o of slab.props) {
          if (o.gone) continue
          if (o.kind === 'skier') ski(o, dt)
          else if (o.kind === 'pine' && player.speed > 3 && Math.abs(o.s - player.s) < 6 && !brushed.has(o.id) && o.pos.distanceToSquared(player.pos) < (2.2 * o.scale) ** 2 + 4) {
            brushed.add(o.id)
            const h = handles.get(o.id)
            if (!h) continue
            h.pool.shake(h, env.time.value)
            p.copy(o.pos).sub(origin)
            up.set(0, -0.5, 0)
            for (const y of [1.6, 2.7, 3.7]) {
              p.y = o.pos.y - origin.y + y * o.scale
              debris.puffs.burst(p, up, 20, 1.6 * o.scale * (1 - y / 6), 0.24, snow)
            }
          }
        }
      }
      debris.puffs.focus.copy(player.pos).addScaledVector(player.up, 1)
      debris.update(dt)
      for (const { o, vel } of hits) {
        smash(o, vel, false, true)
        game.events.emit('smash', { obstacle: o, vel, rammed: true })
      }
      hits.length = 0
    },
  }
}
