import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { chunkGeometry, LENS } from './debris.ts'
import { fxMaterial, NOISE, OUT, SNOW_LIGHT } from './glsl.ts'
import { Kind, type Particles } from './particles.ts'

const MAX = 72

/**
 * Snow boulders and slabs thrown past the goat by the wall behind. Purely visual: no collision.
 * `update(dt, gap, surge)` spawns by closeness, `breaker()` throws a crest over him when he is caught.
 */
export function createBoulders(game: Game, pool: Particles, seed: number) {
  const { track, player: p } = game
  const m = fxMaterial(game.env, {}, {
    vertexShader: /* glsl */ `
      varying vec3 vN, vQ;
      #include <fog_pars_vertex>
      void main(){
        mat3 rot = mat3(instanceMatrix);
        vN = normalize(rot * normal);
        vQ = position * 3.0 + float(gl_InstanceID) * 1.7;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      varying vec3 vN, vQ;
      #include <fog_pars_fragment>
      void main(){
        vec3 n = normalize(vN + (vec3(vnoise(vQ * 2.0), vnoise(vQ * 2.0 + 5.0), vnoise(vQ * 2.0 + 9.0)) - 0.5) * 0.8
          + (vec3(vnoise(vQ * 7.0), vnoise(vQ * 7.0 + 3.0), vnoise(vQ * 7.0 + 6.0)) - 0.5) * 0.5);
        // a shade bluer and darker than the slope, or white lumps vanish on white snow
        vec3 col = snowLight(n, 0.55 + 0.4 * vnoise(vQ * 4.0)) * vec3(0.84, 0.9, 1.0);
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.InstancedMesh(chunkGeometry(seed), m, MAX)
  mesh.frustumCulled = false
  mesh.count = 0

  const list = Array.from({ length: MAX }, () => ({
    live: false, s: 0, u: 0, vs: 0, vu: 0, side: 1, r: 0, flat: 1, age: 0, hop: 0, freq: 0, spin: 0, puff: 0, die: 0,
    axis: new THREE.Vector3(),
  }))
  const at = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3(), mat = new THREE.Matrix4()
  const up = new THREE.Vector3(), vel = new THREE.Vector3()
  const line = new THREE.Vector3(), rel = new THREE.Vector3()
  const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1)
  const frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  let due = 0, side = 1, head = 0, breaking = false

  const spawn = (close: number) => {
    const b = list[head]!
    head = (head + 1) % MAX
    side = -side
    b.live = true
    b.side = side
    // less room in a tube or a gorge
    const room = track.section(p.s).a > 1.2 ? 0.55 : 1
    b.r = (0.2 + Math.random() ** 2 * (0.45 + close * 0.95)) * room
    b.flat = Math.random() < 0.35 ? 0.45 : 1
    b.s = p.s - 7 - Math.random() * 5
    b.u = p.u + side * (b.r * 2 + 1.7 + Math.random() ** 1.5 * 6.5)
    b.vs = Math.max(p.speed, 12) + 3 + Math.random() * 9
    b.vu = side * (0.3 + Math.random() * 1.6)
    b.age = 0
    b.hop = 0.4 + Math.random() * (1.4 + close * 1.4)
    b.freq = 4 + Math.random() * 4
    b.spin = (5 + Math.random() * 9) * (Math.random() < 0.5 ? -1 : 1)
    b.puff = 0
    b.die = 15 + Math.random() * 14
    b.hop *= room
    b.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
  }

  return {
    mesh,
    reset(): void {
      due = head = mesh.count = 0
      side = 1
      breaking = false
      for (const b of list) b.live = false
    },
    /** The crest coming down: a spread of lumps arcing over goat and rider. */
    breaker(): void {
      breaking = true
      for (let i = 0; i < 46; i++) {
        spawn(1)
        const b = list[(head + MAX - 1) % MAX]!
        b.s = p.s - 2 - Math.random() * 9
        b.u = p.u + (Math.random() * 2 - 1) * 7
        b.vs = p.speed + 7 + Math.random() * 16
        b.hop = 2.5 + Math.random() * 4
        b.freq = 3 + Math.random() * 2
        b.die = 30
      }
    },
    update(dt: number, gap: number, surge: boolean): void {
      let rate = gap <= 45 ? 2 + 8 * Math.min((45 - gap) / 35, 1) : 0
      if (surge && gap < 70) rate = Math.max(rate, 3) * 1.8
      if (game.phase !== 'run') rate = 0
      if (game.quality === 'low') rate *= 0.6
      due = rate ? due + dt * rate : 0
      for (; due >= 1; due--) spawn(Math.min(Math.max((45 - gap) / 35, 0), 1) + (surge ? 0.3 : 0))

      let n = 0
      for (const b of list) {
        if (!b.live) continue
        b.age += dt
        b.s += b.vs * dt
        b.u += b.vu * dt
        // never through him or the middle of the view
        if (!breaking && b.side * (b.u - p.u) < b.r + 1.4) b.u = p.u + b.side * (b.r + 1.4)
        const max = track.uMax(b.s) - 0.5
        const u = Math.min(Math.max(b.u, -max), max)
        if (b.s - p.s > b.die || p.s - b.s > 18 || b.age > 4) {
          b.live = false
          continue
        }
        // tube walls and the track edge can squeeze a lump back onto the line: hide it then
        if (!breaking && b.side * (u - p.u) < 1.2) continue
        const hop = Math.abs(Math.sin(b.age * b.freq)) * b.hop * Math.max(0, 1 - b.age * (breaking ? 0.1 : 0.3))
        track.surface(b.s, u, at, hop + b.r * 0.5 - Math.min(track.bump(b.s, u), 0))
        let grow = Math.min(b.age * 7, 1) * Math.min(Math.max((b.die - (b.s - p.s)) / 4, 0), 1)
        // shrink away rather than fill the lens, or cross the line of sight to him
        if (!breaking) {
          const cam = game.camera.position
          line.copy(p.pos).addScaledVector(p.up, 1.2).sub(cam)
          rel.copy(at).sub(cam)
          const along = Math.min(Math.max(rel.dot(line) / line.lengthSq(), 0), 3)
          const clear = rel.distanceTo(line.multiplyScalar(along)) - b.r * 1.3
          // closer than LENS it is gone at once: half a block fading in the lens reads as a grey wall
          grow *= (rel.length() - b.r * 1.5 > LENS ? 1 : 0) * clamp01((clear - 0.5) / 0.8)
          if (grow < 0.05) continue
        } else if (at.distanceTo(game.camera.position) - b.r * 1.5 < LENS) continue
        q.setFromAxisAngle(b.axis, b.age * b.spin)
        mat.compose(at, q, scale.set(b.r * grow, b.r * grow * b.flat, b.r * grow))
        mesh.setMatrixAt(n, mat)
        n++
        b.puff -= dt
        if (b.puff <= 0) {
          b.puff = 0.025 + Math.random() * 0.07
          track.frame(b.s, frame)
          up.copy(frame.up)
          vel.copy(frame.fwd).multiplyScalar(b.vs * 0.45).addScaledVector(up, 0.5 + Math.random() * 1.2).addScaledVector(frame.right, Math.random() * 3 - 1.5)
          pool.emit(at, vel, b.r * (0.35 + Math.random() * 0.4), 0.45 + Math.random() * 0.35, Kind.powder, track.surface(b.s, u, scale), up)
        }
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
