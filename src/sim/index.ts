import * as THREE from 'three'
import type { Game, System } from '../contract.ts'
import { clamp, damp, lerp, smoothstep } from '../util/math.ts'
import { airStep } from './air.ts'
import { BOOST_SECONDS, createBody, G, H, setState, setWallrun, type Body, type Sim } from './body.ts'
import { createBot } from './bot.ts'
import { collide, createMemory } from './collide.ts'
import { layOut, tumbleStep } from './crash.ts'
import { groundStep, orient } from './ground.ts'
import { createInput, createInputState } from './input.ts'
import { createScoring } from './score.ts'
import { probe, trackFrame } from './surface.ts'

/** Who writes game.input: the keyboard and pad, the autopilot (?bot=1), or whoever else (tests). */
export type Pilot = 'keys' | 'bot' | 'none'

const NEUTRAL = createInputState()
const tmp = new THREE.Vector3(), before = new THREE.Vector3()

/** Input, goat physics, tricks and scoring. The only writer of game.player, game.score and game.input. */
export function createSim(game: Game, opts: { pilot?: Pilot } = {}): System {
  const pilot: Pilot = opts.pilot ?? (typeof location === 'undefined' ? 'none'
    : new URLSearchParams(location.search).get('bot') === '1' ? 'bot' : 'keys')
  const p = game.player
  const score = createScoring(game)
  const sim: Sim = { game, b: createBody(), score, ctl: NEUTRAL }
  const mem = createMemory()
  const driver = pilot === 'keys' ? createInput(game)
    : pilot === 'bot' ? createBot(game, () => (sim.b.state === 'air' ? sim.b.landT : 0))
    : null

  const prevPos = new THREE.Vector3(), prevVel = new THREE.Vector3(), prevQuat = new THREE.Quaternion()
  const prevC = { s: 0, u: 0, theta: 0, height: 0 }
  let acc = 0
  let zone = -1 // index of the zone he was last announced in
  let laid = false // the burial spot has been checked
  const savePrev = (b: Body) => {
    prevPos.copy(b.pos)
    prevVel.copy(b.vel)
    prevQuat.copy(b.quat)
    prevC.s = b.probe.c.s
    prevC.u = b.probe.c.u
    prevC.theta = b.probe.c.theta
    prevC.height = b.height
  }

  /** Ram envelope and bleat, on the press edge. */
  function actions(): void {
    const { b, ctl } = sim
    b.ramTime += H
    // a lunge of 0.5 s, then 0.6 s to gather himself: timing it beats leaning on the key
    if (ctl.ram && !b.prevRam && b.ramTime > 1.1 && b.state !== 'tumble') {
      b.ramTime = 0
      b.ramUsed = false
      game.events.emit('ram', {})
    }
    const t = b.ramTime
    // a lunge
    if (t < 0.1 && b.state === 'ground') b.vel.addScaledVector(tmp.set(0, 0, -1).applyQuaternion(b.quat), 25 * H)
    b.ram = b.state === 'tumble' ? 0 : t < 0.35 ? clamp(t / 0.08, 0, 1) : 1 - smoothstep(0.35, 0.5, t)
    if (ctl.bleat && !b.prevBleat) game.events.emit('bleat', {})
    b.prevRam = ctl.ram
    b.prevBleat = ctl.bleat
  }

  /** Under the avalanche: grind to rest where he is. */
  function buriedStep(): void {
    const { b } = sim
    // the screen is white from about 0.35 to 1.1 s of game time after the catch: move him while nobody can tell
    if (!laid && b.stateTime >= 0.6) {
      laid = true
      if (layOut(sim)) {
        savePrev(b)
        before.set(0, 0, 0)
      }
    }
    b.vel.y -= G * H
    b.vel.multiplyScalar(Math.exp(-2.5 * H))
    b.pos.addScaledVector(b.vel, H)
    probe(game.track, b.pos, b.probe.c.s, b.probe)
    const { c, curveN, n } = b.probe
    if (c.base < -2.5) return void b.vel.set(0, 0, 0)
    b.height = Math.max(0, c.height)
    if (c.height <= 0) {
      b.pos.addScaledVector(curveN, -c.height)
      const into = b.vel.dot(n)
      if (into < 0) b.vel.addScaledVector(n, -into)
      const v = b.vel.length()
      b.vel.multiplyScalar(v > 6 * H ? 1 - (6 * H) / v : 0)
      b.psi = damp(b.psi, 0, 2, H)
      orient(sim)
    }
  }

  function step(): void {
    const { b } = sim
    b.stateTime += H
    b.immune = Math.max(0, b.immune - H)
    b.wobble = Math.max(0, b.wobble - H * 1.6)
    b.stumble -= H
    b.boostTime = Math.max(0, b.boostTime - H)
    if (!b.boostTime) b.boostPower = 0
    actions()
    before.copy(b.vel)
    const state = b.state
    if (state === 'ground') groundStep(sim)
    else if (state === 'air') airStep(sim)
    else if (state === 'tumble') tumbleStep(sim)
    else buriedStep()
    collide(sim, mem)
    b.prevJump = sim.ctl.jump && !b.lockJump
    if (b.state !== 'tumble' && !sim.ctl.jump) b.lockJump = false

    // felt acceleration: dv/dt without the gravity of free flight, so only contact forces show
    tmp.subVectors(b.vel, before).divideScalar(H)
    if (b.state === 'air') tmp.y += G
    if (state === 'tumble' && b.state === 'ground') tmp.set(0, 0, 0)
    // a landing is one step of huge dv/dt: clamp loosely so it still shows after smoothing
    tmp.clampLength(0, 1500)
    p.accel.lerp(tmp, 1 - Math.exp(-14 * H))
    // a remount teleports: never interpolate across it
    if (state === 'tumble' && b.state === 'ground') savePrev(b)
  }

  /** The interpolated view everyone else reads. */
  function publish(alpha: number, dt: number): void {
    const { b, ctl } = sim
    const c = b.probe.c
    p.pos.lerpVectors(prevPos, b.pos, alpha)
    p.vel.lerpVectors(prevVel, b.vel, alpha)
    p.quat.slerpQuaternions(prevQuat, b.quat, alpha)
    p.fwd.set(0, 0, -1).applyQuaternion(p.quat)
    p.right.set(1, 0, 0).applyQuaternion(p.quat)
    p.up.set(0, 1, 0).applyQuaternion(p.quat)
    // eased, because the nearest wall changes sides in one step when he crosses a gorge in the air
    if (dt) p.normal.lerp(b.probe.n, 1 - Math.exp(-16 * dt)).normalize()
    else p.normal.copy(b.probe.n)
    p.speed = p.vel.length()
    const mode = b.state === 'ground' ? 'ride' : b.state === 'air' ? (b.jumped ? 'air' : 'ride')
      : b.state === 'tumble' ? 'crash' : 'buried'
    p.modeTime = mode === p.mode ? p.modeTime + dt : 0
    p.mode = mode
    p.airTime = mode === 'air' ? b.stateTime : 0
    p.s = lerp(prevC.s, c.s, alpha)
    // u and theta change sign where a tube or a gorge wraps: take the new value there
    p.u = Math.abs(c.u - prevC.u) < 3 ? lerp(prevC.u, c.u, alpha) : c.u
    p.theta = Math.abs(c.theta - prevC.theta) < 1 ? lerp(prevC.theta, c.theta, alpha) : c.theta
    p.height = Math.abs(b.height - prevC.height) < 3 ? lerp(prevC.height, b.height, alpha) : b.height
    p.ice = game.track.ice(c.s)
    p.wallrun = b.wallrun
    p.jumpCharge = mode === 'ride' ? b.charge : 0
    p.crouch = damp(p.crouch, p.jumpCharge && 0.5 + 0.5 * p.jumpCharge, 40, dt)
    p.ram = b.ram
    p.boost = Math.min(1, b.boostTime / BOOST_SECONDS) * Math.min(1, b.boostPower / 4)
    p.recover = b.state === 'tumble' ? Math.min(1, b.stateTime / b.duration) : 0
    p.steer = damp(p.steer, ctl.steer, 30, dt)
    p.throttle = ctl.throttle
    p.brake = ctl.brake
  }

  function reset(): void {
    const b = (sim.b = createBody())
    driver?.reset()
    score.reset()
    for (const set of Object.values(mem)) set.clear()
    acc = 0
    zone = -1
    laid = false
    let s = game.startS
    // never start inside a pit
    while (game.track.features(s - 2, s + 2).some((f) => f.kind === 'pit' && f.u0 < 1 && f.u1 > -1)) s += 6
    game.track.surface(s, 0, b.pos)
    probe(game.track, b.pos, s, b.probe)
    b.up.copy(b.probe.n)
    b.probe.t.copy(trackFrame(game.track, s).fwd).addScaledVector(b.up, -trackFrame(game.track, s).fwd.dot(b.up)).normalize()
    b.probe.r.crossVectors(b.probe.t, b.probe.n)
    orient(sim)
    savePrev(b)
    p.accel.set(0, 0, 0)
    p.mode = 'ride'
    p.modeTime = 0
    p.steer = p.crouch = 0
    sim.ctl = NEUTRAL
    publish(1, 0)
  }

  game.events.on('caught', () => {
    setWallrun(sim, false)
    setState(sim.b, 'buried')
    score.save()
  })
  // what a flung cow or skier takes out on the way (reported by props) is paid too, as part of the same headbutt
  game.events.on('smash', ({ obstacle, rammed }) => {
    if (rammed && game.phase === 'run' && !mem.touched.has(obstacle.id)) score.award(null, obstacle.points, false)
  })
  reset()

  return {
    reset,
    update(dt) {
      driver?.update(dt)
      if (game.phase === 'title') return
      sim.ctl = game.phase === 'run' ? game.input : NEUTRAL
      acc += Math.min(dt, 0.1)
      while (acc >= H) {
        savePrev(sim.b)
        step()
        acc -= H
      }
      publish(acc / H, dt)
      if (game.phase === 'run') {
        score.progress(p.s)
        score.update(dt)
        const z = game.track.zoneAt(p.s)
        if (z.index !== zone) {
          zone = z.index
          game.events.emit('zone', { kind: z.kind })
        }
      }
    },
  }
}
