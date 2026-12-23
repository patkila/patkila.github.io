import * as THREE from 'three'
import { createGame, type Game, type Quality, type System } from '../src/contract.ts'
import { createContact, Track, type ZoneKind } from '../src/track.ts'
import { damp } from '../src/util/math.ts'

/**
 * Sandbox for building ONE module without the others: plain light, plain ground, a scripted ride.
 *
 *   const game = devGame()
 *   const goat = createGoat(game)
 *   run(game, [fakeRide(game), goat, orbitCam(game)])
 *
 * URL: ?zone=cave | ?at=800, ?q=low, ?seed=, ?manual=1 (window.__step(dt) advances), ?still=1 (goat stands),
 * ?view=side|front|back|top|chase|34 and ?dist=4 for the camera.
 */
const q = new URLSearchParams(location.search)

export function devGame(o: { lights?: boolean; ground?: boolean } = {}): Game {
  document.body.style.margin = '0'
  document.body.style.overflow = 'hidden'
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(innerWidth, innerHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  document.body.append(renderer.domElement)
  const track = new Track(Number(q.get('seed') ?? 1))
  const game = createGame(renderer, track, (q.get('q') as Quality | null) ?? 'high')
  const zone = q.get('zone') as ZoneKind | null
  if (zone) game.startS = track.zones(0, 6000).find((z) => z.kind === zone)!.s0 + 52
  if (q.has('at')) game.startS = Number(q.get('at'))
  if (o.lights !== false) {
    const { env, scene } = game
    scene.background = new THREE.Color(0x9fc0e6)
    scene.add(new THREE.HemisphereLight(0xa8c4ee, 0x8d97a8, 1.6))
    const sun = new THREE.DirectionalLight(env.sunColor.value, 3.2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 60 })
    sun.shadow.normalBias = 0.02
    scene.add(sun, sun.target)
    scene.onBeforeRender = () => {
      sun.target.position.copy(game.player.pos)
      sun.position.copy(game.player.pos).addScaledVector(env.sunDir.value, 30)
      sun.target.updateMatrixWorld()
      sun.updateMatrixWorld()
    }
  }
  if (o.ground !== false) game.scene.add(plainGround(track, game.startS - 40, game.startS + 500))
  return game
}

function plainGround(track: Track, s0: number, s1: number): THREE.Mesh {
  const nu = 80, ns = Math.ceil(s1 - s0)
  const pos = new Float32Array((nu + 1) * (ns + 1) * 3), p = new THREE.Vector3(), index: number[] = []
  for (let i = 0; i <= ns; i++) for (let j = 0; j <= nu; j++) {
    track.surface(s0 + i, (j / nu * 2 - 1) * track.uMax(s0 + i), p)
    p.toArray(pos, (i * (nu + 1) + j) * 3)
    if (i < ns && j < nu) {
      const a = i * (nu + 1) + j, b = a + nu + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe9f0fa, roughness: 0.8, side: THREE.DoubleSide }))
  m.receiveShadow = true
  return m
}

/** Kinematic stand-in for sim: gallops down the track, weaving, with a hop every 5 s. Real keys are not read. */
export function fakeRide(game: Game, speed = q.has('still') ? 0 : 22): System {
  const p = game.player, c = createContact()
  const tr = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
  const prev = new THREE.Vector3(), prevVel = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Matrix4()
  let t = 0, s = game.startS
  const place = (dt: number) => {
    const weave = speed ? Math.sin(t * 0.9) : 0
    const u = weave * Math.min(8, game.track.uMax(s) * 0.4)
    const hop = speed ? Math.max(0, 1 - ((t % 5) - 1) ** 2) * 2.2 : 0
    game.track.surface(s, u, p.pos)
    game.track.normalAt(s, u, p.normal, 0.8)
    game.track.project(p.pos, s, c)
    p.pos.addScaledVector(p.normal, hop)
    game.track.frame(s, tr)
    const fwd = a.copy(tr.fwd).addScaledVector(tr.right, speed ? Math.cos(t * 0.9) * 0.3 : 0)
    p.up.lerp(p.normal, dt ? 1 - Math.exp(-10 * dt) : 1).normalize()
    fwd.addScaledVector(p.up, -fwd.dot(p.up)).normalize()
    b.crossVectors(fwd, p.up)
    p.fwd.copy(fwd); p.right.copy(b)
    p.quat.setFromRotationMatrix(m.makeBasis(b, p.up, fwd.clone().negate()))
    p.s = s; p.u = u; p.height = hop; p.theta = c.theta
    if (dt) {
      p.vel.subVectors(p.pos, prev).divideScalar(dt)
      p.accel.lerp(a.subVectors(p.vel, prevVel).divideScalar(dt), 1 - Math.exp(-12 * dt))
    }
    prev.copy(p.pos); prevVel.copy(p.vel)
    p.speed = p.vel.length()
    p.steer = damp(p.steer, speed ? -Math.sin(t * 0.9) : 0, 6, dt)
    p.throttle = speed ? 0.7 : 0
    const air = hop > 0.05
    if (air && p.mode !== 'air') { p.mode = 'air'; p.modeTime = 0; game.events.emit('jump', { power: 0.6 }) }
    if (!air && p.mode === 'air') { p.mode = 'ride'; p.modeTime = 0; game.events.emit('land', { impact: 6, airTime: p.airTime }) }
    p.airTime = air ? p.airTime + dt : 0
    p.modeTime += dt
    p.ice = game.track.ice(s)
  }
  return {
    reset() { t = 0; s = game.startS; p.mode = 'ride'; place(0); p.vel.set(0, 0, 0) },
    update(dt) { t += dt; s += speed * dt; game.env.time.value += dt; place(dt) },
  }
}

/** Camera fixed relative to the goat. */
export function orbitCam(game: Game): System {
  const views: Record<string, [number, number, number]> = {
    side: [1, 0.15, 0], front: [0.15, 0.1, -1], back: [0, 0.35, 1], top: [0, 1, 0.01], chase: [0, 0.4, 1], '34': [0.8, 0.35, -0.8],
  }
  const v = new THREE.Vector3(...(views[q.get('view') ?? '34'] ?? views['34']!)).normalize().multiplyScalar(Number(q.get('dist') ?? 4))
  const t = new THREE.Vector3()
  return {
    reset() {},
    update() {
      const { player: p, camera } = game
      t.copy(p.pos).addScaledVector(p.up, 1)
      camera.up.copy(p.up)
      camera.position.copy(v).applyQuaternion(p.quat).add(t)
      camera.lookAt(t)
    },
  }
}

export function run(game: Game, systems: System[], render = () => game.renderer.render(game.scene, game.camera)): void {
  game.phase = 'run'
  systems.forEach((s) => s.reset())
  const step = (dt: number) => { systems.forEach((s) => s.update(dt)); render() }
  Object.assign(window, { __game: game, __step: step })
  document.body.dataset['ready'] = '1'
  if (q.has('manual')) return
  let last = performance.now()
  game.renderer.setAnimationLoop((now) => { step(Math.min((now - last) / 1000, 0.05)); last = now })
}
