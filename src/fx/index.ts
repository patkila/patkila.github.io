import * as THREE from 'three'
import type { Game, System } from '../contract.ts'
import { damp, smoothstep } from '../util/math.ts'
import { createAmbient } from './ambient.ts'
import { createWall, type AvalancheUniforms } from './avalanche.ts'
import { createBoulders } from './boulders.ts'
import { createBurial } from './burial.ts'
import { Chase } from './chase.ts'
import { createDebris } from './debris.ts'
import { TrackGrid } from './grid.ts'
import { createOverlay } from './overlay.ts'
import { Kind, Particles } from './particles.ts'
import { createRideFx } from './ride.ts'
import { createSheet } from './sheet.ts'
import { createTracks } from './tracks.ts'

/**
 * Avalanche (logic and looks), ride particles, snowfall and tracks. Sole writer of game.avalanche.
 * `chase` is exposed so a sandbox or test can pin the front.
 */
export function createFx(game: Game): System & { chase: Chase } {
  const { track, env, scene, camera, quality, player: p } = game
  const chase = new Chase(track.seed)
  const grid = new TrackGrid(track)
  const shared: AvalancheUniforms = { uTime: { value: 0 }, uFront: { value: 0 }, uBreak: { value: 0 }, uSink: { value: 0 } }
  const wall = createWall(env, grid, shared, quality, track.seed)
  const debris = createDebris(env, grid, shared, quality, track.seed)
  const overlay = createOverlay(env)
  const pool = new Particles(env, quality === 'low' ? 1500 : quality === 'medium' ? 3000 : 5000)
  const ambient = createAmbient(env, quality === 'low' ? 500 : quality === 'medium' ? 1100 : 1800)
  const tracks = createTracks(env, track)
  const ride = createRideFx(game, pool, tracks)
  const boulders = createBoulders(game, pool, track.seed + 97)
  const sheet = createSheet(env, track)
  const burial = createBurial(env, track, pool)
  scene.add(wall, debris, overlay.mesh, pool.mesh, ambient.mesh, tracks.group, boulders.mesh, sheet.mesh, burial.group)

  const camPrev = new THREE.Vector3(), camVel = new THREE.Vector3(), v = new THREE.Vector3()
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), fwd = new THREE.Vector3()
  let time = 0, spill = 0, sink = 0
  let caught = -1 // real seconds since the slide hit him, -1 before
  let riderChest: THREE.Object3D | undefined

  /** The crest of powder that comes down over him in the half second after the catch. */
  const breaking = () => {
    track.frame(p.s, frame)
    for (let i = 0; i < (quality === 'low' ? 90 : 220); i++) {
      pos.copy(p.pos).addScaledVector(frame.fwd, -2 - Math.random() * 10).addScaledVector(frame.right, (Math.random() * 2 - 1) * 9)
        .addScaledVector(frame.up, 1 + Math.random() * 7)
      vel.copy(frame.fwd).multiplyScalar(p.speed + 6 + Math.random() * 18).addScaledVector(frame.up, Math.random() * 3 - 2)
      v.copy(p.pos).addScaledVector(frame.up, -0.1)
      pool.emit(pos, vel, 0.45 + Math.random() * 0.8, 0.9 + Math.random() * 0.7, Kind.powder, v, frame.up)
    }
  }

  const publish = () => {
    const a = game.avalanche
    a.front = chase.front
    a.gap = chase.gap
    a.threat = chase.threat
    a.surge = chase.surge
  }

  return {
    chase,
    reset() {
      time = spill = 0
      caught = -1
      sink = game.phase === 'title' ? 1 : 0
      wall.visible = debris.visible = tracks.group.visible = true
      chase.reset(game.startS)
      publish()
      grid.reset(chase.front)
      wall.position.copy(grid.origin)
      debris.position.copy(grid.origin)
      pos.set(0, 0, 0)
      track.surface(game.startS, 0, pos)
      pool.reset(pos)
      tracks.reset(pos)
      ride.reset()
      boulders.reset()
      sheet.reset(game.startS, pos)
      burial.reset()
      camPrev.copy(camera.position)
      camVel.set(0, 0, 0)
    },
    update(dt) {
      time += dt
      const e = chase.step(dt, p.s, game.score.distance, game.phase)
      publish()
      if (e.surge !== undefined) game.events.emit('surge', { on: e.surge })
      if (e.caught) game.events.emit('caught', {})

      if (e.caught) {
        caught = 0
        boulders.breaker()
        breaking()
      }
      // the swallow runs on wall-clock time, whatever the camera does with slow motion
      else if (caught >= 0) caught += dt / Math.max(game.timeScale, 0.05)

      // parked on the ridge above the title: close enough to have ground under it, sunk so its belly is hidden
      sink = damp(sink, game.phase === 'title' ? 1 : 0, 4, dt)
      const front = game.phase === 'title' ? p.s - 84 : chase.front
      shared.uTime.value = time
      shared.uFront.value = front
      shared.uSink.value = sink * 13
      shared.uBreak.value = caught < 0 ? 0 : smoothstep(0, 0.45, caught)
      grid.update(front)

      // camera velocity for the streaks; a cut or restart must not smear the screen
      v.subVectors(camera.position, camPrev)
      camPrev.copy(camera.position)
      if (dt > 0 && v.lengthSq() < 25) camVel.lerp(v.divideScalar(dt), 1 - Math.exp(-8 * dt))
      const a = ambient.uniforms
      a.uTime.value = time
      a.uCamVel.value.copy(camVel)
      a.uCave.value = env.cave.value || track.cave(p.s)
      a.uRush.value = smoothstep(18, 30, camVel.length())
      v.copy(env.wind.value).multiplyScalar(1 - a.uCave.value)
      v.y -= 1.2
      a.uDrift.value.addScaledVector(v, dt)

      // under the whiteout the slide is swapped for what it leaves behind
      if (caught > 1.35 && !burial.group.visible) {
        burial.place(pos.copy(p.pos).addScaledVector(p.vel, 0.3), p.s)
        wall.visible = debris.visible = tracks.group.visible = false
        boulders.reset()
      }
      burial.update(dt)

      const running = game.phase === 'run'
      const near = running ? smoothstep(48, 10, chase.gap) : 0
      const surge = running && chase.surge && chase.gap < 80 ? 1 : 0
      const white = caught < 0 ? 0 : smoothstep(0.42, 0.66, caught) * (1 - smoothstep(1.45, 2.2, caught))
      overlay.uniforms.uTime.value = time
      overlay.uniforms.uAspect.value = camera.aspect
      overlay.uniforms.uEdge.value = caught < 0 ? smoothstep(0.1, 1, near + surge * 0.3) : 1 - smoothstep(0.5, 1.3, caught)
      overlay.uniforms.uGust.value = caught < 0 ? Math.min(near * 1.2 + surge * 0.6, 1) : 0
      overlay.uniforms.uBury.value = white
      overlay.uniforms.uFlow.value = 1 - smoothstep(0.8, 1.8, caught)
      sheet.update(p.s, -1 + near * 17 + surge * 9, caught < 0 ? Math.min(near * 1.5, 1) * 0.85 + surge * 0.25 : caught < 1.35 ? 1 : 0)

      // in a tube the whole wall is "bank": long bright stripes there read as light beams
      sheet.uniforms.uStream.value = 1 - 0.85 * track.cave(p.s)
      sheet.uniforms.uTime.value = time

      boulders.update(dt, chase.gap, chase.surge)

      // gusts of blown snow overtaking him on both sides
      const gusts = caught < 0 ? near * 55 + surge * 45 : 0
      if (gusts > 1) {
        track.frame(p.s, frame)
        spill += dt * gusts * (quality === 'low' ? 0.4 : 1)
        for (; spill >= 1; spill--) {
          const way = Math.random() < 0.5 ? -1 : 1
          const u = p.u + way * (3 + Math.random() * 7), s = p.s - 4 - Math.random() * 6
          track.surface(s, u, pos, 0.3 + Math.random() ** 2 * 3)
          vel.copy(frame.fwd).multiplyScalar(p.speed + 12 + Math.random() * 14).addScaledVector(frame.right, way * Math.random() * 2)
          v.copy(p.pos).addScaledVector(frame.up, -6)
          pool.emit(pos, vel, 0.3 + Math.random() * 0.45, 0.6 + Math.random() * 0.5, Kind.gust, v, frame.up)
        }
      }

      pool.view.uProtect.value = caught < 0 || caught > 1.35 ? 1 : 0
      pool.view.uGoat.value.copy(p.pos).addScaledVector(p.up, 0.9)
      riderChest ??= scene.getObjectByName('riderChest')
      if (riderChest) riderChest.getWorldPosition(pool.view.uRider.value)
      else pool.view.uRider.value.copy(p.pos).addScaledVector(p.up, 1.8)

      tracks.setDistance(p.s)
      ride.update(dt)
      pool.update(time)
    },
  }
}

const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
