import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { noise1, smoothstep } from '../util/math.ts'
import { ChaseCam, createPose, type Pose } from './cameraChase.ts'
import { keepInView, orbitLerp } from './cameraMath.ts'
import { MirrorCam } from './cameraMirror.ts'
import { CaughtCam, CrashCam, riderChest, titlePose } from './cameraShots.ts'
import { keepInside } from './cameraSpace.ts'

const INTRO = 1.4
const SLOW_CRASH = 0.9, SLOW_CAUGHT = 0.5, SLOW_APEX = 0.35, HIT_STOP = 0.07
const REMOUNT_GLIDE = 0.2 // seconds: there before the rider has swung back into the saddle

type Shot = 'title' | 'chase' | 'crash' | 'pit' | 'over'

/**
 * The only writer of the camera pose and fov. It picks the shot from the game state, glides between shots,
 * and listens to the game's events for shake, hit-stop and slow motion. Call update() once per frame, then read slow().
 */
export class CameraRig {
  #chase = new ChaseCam()
  #crash = new CrashCam()
  #caught = new CaughtCam()
  #mirror: MirrorCam
  #shot: Shot | null = null // null: cut straight to whatever comes next
  #pose = createPose() // as last shown, before shake
  #glide = new Glide()
  #goat = new THREE.Vector3() // where the goat was last frame
  #cause = ''
  #trauma = 0
  #clock = 0
  #hitStop = 0
  #sinceStop = 9 // seconds since a hit-stop ended
  #slowCrash = 0
  #slowCaught = 0
  #slowApex = 0
  #apexCooldown = 0
  #prevVy = 0
  #intro = INTRO
  #introFrom = new THREE.Vector3()

  constructor(game: Game) {
    const { events } = game
    this.#mirror = new MirrorCam(game)
    events.on('crouch', () => this.#chase.crouch())
    events.on('jump', ({ power }) => this.jump(power))
    events.on('land', ({ impact }) => this.kick(Math.min(0.7, Math.max(0, impact - 4) / 22)))
    events.on('crash', ({ cause }) => this.crash(cause))
    events.on('smash', ({ rammed }) => {
      this.kick(0.3)
      // one stop per hit: a rammed herd must not stutter
      if (rammed && !this.calm && this.#sinceStop > 0.5 && this.#hitStop <= 0) this.#hitStop = HIT_STOP
    })
    events.on('surge', ({ on }) => {
      this.#mirror.surge(on)
      if (on) this.kick(0.45)
    })
    events.on('caught', () => (this.#slowCaught = SLOW_CAUGHT))
  }

  /** prefers-reduced-motion */
  get calm(): boolean {
    return this.#chase.calm
  }
  set calm(on: boolean) {
    this.#chase.calm = on
  }

  reset(): void {
    this.#shot = null
    this.#cause = ''
    this.#trauma = this.#hitStop = this.#slowCrash = this.#slowCaught = this.#slowApex = 0
    this.#apexCooldown = this.#prevVy = 0
    this.#sinceStop = 9
    this.#intro = INTRO
    this.#glide.stop()
    this.#chase.reset()
    this.#mirror.reset()
  }

  /** Adds shake trauma, 0..1. */
  kick(amount: number): void {
    this.#trauma = Math.min(1, this.#trauma + amount)
  }

  jump(power: number): void {
    this.#chase.jump(power)
  }

  crash(cause: string): void {
    this.#cause = cause
    this.#slowCrash = SLOW_CRASH
    this.kick(cause === 'pit' ? 0.4 : 0.75)
  }

  /** Starts the single move from the title view round into the chase position. */
  intro(game: Game): void {
    this.reset()
    this.#intro = 0
    titlePose(game, this.#clock, this.#pose)
    this.#introFrom.copy(this.#pose.eye).sub(game.player.pos)
  }

  /** Time scale wanted by the camera's dramatic beats. */
  slow(): number {
    if (this.#hitStop > 0) return 0.05
    return this.#slowCrash > 0 || this.#slowCaught > 0 ? 0.35 : this.#slowApex > 0 ? 0.5 : 1
  }

  /** dt is real (unscaled) seconds; 0 freezes the camera. */
  update(game: Game, dt: number, lookBack: boolean): void {
    const { player: p } = game
    this.#clock += dt
    this.#slowCrash -= dt
    this.#slowCaught -= dt
    this.#slowApex -= dt
    this.#apexCooldown -= dt
    if (this.#hitStop > 0) {
      this.#hitStop -= dt
      if (this.#hitStop <= 0) this.#sinceStop = 0
    } else this.#sinceStop += dt
    // in over five frames, out slowly
    const punch = Math.min(1, this.#sinceStop / 0.08) * Math.exp(-6 * Math.max(0, this.#sinceStop - 0.08))

    const crashed = p.mode === 'crash' || p.mode === 'buried'
    const shot: Shot = game.phase !== 'run' ? game.phase : !crashed ? 'chase' : this.#cause === 'pit' ? 'pit' : 'crash'
    const was = this.#shot
    this.#shot = shot
    const pose = this.#pose

    if (shot !== was) {
      this.#glide.stop()
      if (shot === 'crash') this.#crash.start(game, false, pose)
      if (shot === 'pit') this.#crash.start(game, true, pose)
      if (shot === 'over') this.#caught.start(game, this.#chase.dir, pose)
      if (shot === 'chase') {
        this.#chase.snap()
        this.#slowCrash = 0 // back in the saddle: the crash slow motion ends at once
        // held relative to the goat, who may just have been moved far down the mountain
        if (was === 'crash' || was === 'pit') this.#glide.start(pose, this.#goat, REMOUNT_GLIDE)
      }
      // a botched landing swings round; a tree or a hole is a cut, so nothing blends through the trunk or the rim
      if (shot === 'crash' && this.#cause === 'landing' && was === 'chase') this.#glide.start(pose, riderChest(game, anchor), 0.22)
    }

    if (shot === 'title') titlePose(game, this.#clock, pose)
    else if (shot === 'over') this.#caught.update(game, dt, this.#chase.dir, pose)
    else if (shot === 'chase') this.#chase.update(game, dt, lookBack, punch, pose)
    else this.#crash.update(game, dt, this.#chase.dir, pose)
    if (this.#glide.running) {
      this.#glide.mix(pose, shot === 'crash' ? riderChest(game, anchor) : p.pos, dt)
      if (shot === 'chase') {
        keepInside(game, pose.eye, p.s - 4)
        keepInView(pose.eye, pose.look, v.copy(p.pos).addScaledVector(p.up, 1.1), 1.1, pose.fov, game.camera.aspect)
      }
    }
    this.#goat.copy(p.pos)
    if (shot === 'chase' && this.#intro < INTRO) this.#introMove(game, dt, pose)

    this.#mirror.update(game, dt, this.#slowCrash > 0 || lookBack || shot === 'pit')
    this.#apply(game, pose, dt, shot === 'title' || shot === 'over' ? 0 : game.avalanche.threat)
    this.#apexBeat(game)
  }

  /** Swings from the title view round him into the chase. */
  #introMove(game: Game, dt: number, pose: Pose): void {
    const p = game.player
    this.#intro += dt
    const t = smoothstep(0, INTRO, this.#intro)
    v.copy(pose.eye).sub(p.pos)
    orbitLerp(this.#introFrom, v, t, pose.eye).add(p.pos)
    v.copy(p.pos).addScaledVector(p.up, 1.2).sub(pose.eye).normalize()
    pose.look.lerp(v, 1 - t).normalize()
    pose.fov = 40 + (pose.fov - 40) * t
  }

  /** A rare slow-motion beat at the top of very big air. */
  #apexBeat(game: Game): void {
    const p = game.player
    if (p.mode === 'air' && p.airTime > 0.7 && p.height > 4.5 && this.#prevVy > 0 && p.vel.y <= 0 && this.#apexCooldown <= 0 && !this.calm) {
      this.#slowApex = SLOW_APEX
      this.#apexCooldown = 25
    }
    this.#prevVy = p.vel.y
  }

  #apply(game: Game, pose: Pose, dt: number, threat: number): void {
    const camera = game.camera
    camera.position.copy(pose.eye)
    camera.up.copy(pose.up)
    camera.lookAt(v.copy(pose.eye).add(pose.look))
    this.#trauma = Math.max(Math.max(0, this.#trauma - dt * 1.3), threat * threat * 0.4)
    const shake = this.#trauma * this.#trauma * (this.calm ? 0.2 : 1)
    if (shake > 1e-4) {
      const t = this.#clock * 17
      camera.rotateX(noise1(t, 1) * 0.05 * shake)
      camera.rotateY(noise1(t, 2) * 0.05 * shake)
      camera.rotateZ(noise1(t, 3) * 0.08 * shake)
      camera.position.addScaledVector(pose.up, noise1(t, 4) * 0.12 * shake)
    }
    if (Math.abs(camera.fov - pose.fov) > 0.01) {
      camera.fov = pose.fov
      camera.updateProjectionMatrix()
    }
  }
}

/** Eases from a captured pose, held relative to an anchor, into whatever the new shot wants: round it, not through it. */
class Glide {
  running = false
  #t = 0
  #dur = 1
  #fov = 60
  #eye = new THREE.Vector3()
  #focus = new THREE.Vector3()
  #up = new THREE.Vector3()

  start(from: Pose, anchor: THREE.Vector3, dur: number): void {
    this.running = true
    this.#t = 0
    this.#dur = dur
    this.#fov = from.fov
    this.#up.copy(from.up)
    this.#focus.copy(from.eye).addScaledVector(from.look, 8).sub(anchor)
    // never start further out than he can still be read from
    this.#eye.copy(from.eye).sub(anchor).clampLength(0, 6)
  }

  stop(): void {
    this.running = false
  }

  mix(to: Pose, anchor: THREE.Vector3, dt: number): void {
    this.#t += dt
    const k = smoothstep(0, this.#dur, this.#t)
    if (k >= 1) return void (this.running = false)
    // blend the point looked at, not the direction, and get it there early: the goat is found before the camera arrives
    w.copy(to.eye).addScaledVector(to.look, 8)
    v.copy(this.#focus).add(anchor).lerp(w, smoothstep(0, this.#dur * 0.32, this.#t))
    w.copy(to.eye).sub(anchor)
    orbitLerp(this.#eye, w, k, to.eye).add(anchor)
    to.look.copy(v).sub(to.eye).normalize()
    to.up.lerpVectors(this.#up, to.up, k).normalize()
    to.fov = this.#fov + (to.fov - this.#fov) * k
  }
}

const v = new THREE.Vector3(), w = new THREE.Vector3(), anchor = new THREE.Vector3()
