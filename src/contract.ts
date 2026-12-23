import * as THREE from 'three'
import type { Track, ZoneKind } from './track.ts'

/**
 * Shared vocabulary. Every module exports `createX(game): System` and talks to the
 * others only through the `Game` object below. Each mutable field has ONE writer,
 * named in its comment; everyone else reads.
 *
 * Space: metres, seconds, Y up. Every body and every frame faces -Z with +X to its right
 * (same as a three.js camera). Object3D.lookAt points +Z, so do not use it on bodies.
 */

export type Quality = 'low' | 'medium' | 'high'

/** ride: hooves on a surface. air: ballistic. crash: ragdoll, rider thrown. buried: run over. */
export type RideMode = 'ride' | 'air' | 'crash' | 'buried'

/** Writer: sim. */
export interface PlayerState {
  mode: RideMode
  modeTime: number // seconds in the current mode
  pos: THREE.Vector3 // root of the goat: between the hooves, at hoof level
  vel: THREE.Vector3
  quat: THREE.Quaternion // root orientation, including air tricks
  fwd: THREE.Vector3 // unit axes of quat
  right: THREE.Vector3
  up: THREE.Vector3
  s: number // track coordinates of pos
  u: number
  height: number // metres above the surface along its normal
  theta: number // surface bank under the goat, radians: 0 floor, +PI/2 right wall, -PI/2 left wall, +-PI ceiling
  normal: THREE.Vector3 // surface normal under the goat
  speed: number
  steer: number // smoothed -1 left .. 1 right
  throttle: number // 0..1
  brake: number // 0..1
  jumpCharge: number // 0..1 while jump is held on the ground
  crouch: number // 0..1 how far he is gathered for a jump: half of it at once when the key goes down
  airTime: number // seconds since leaving the ground, 0 on the ground
  ram: number // 0..1 headbutt envelope
  wallrun: boolean
  ice: number // 0 snow .. 1 ice underfoot
  boost: number // 0..1 speed burst bought with a clean trick or a headbutt hit
  recover: number // 0..1 progress of getting up in crash mode, 0 otherwise; mashing jump speeds it up
  accel: THREE.Vector3 // smoothed felt acceleration in m/s^2 (dv/dt without gravity); landings spike it
}

/** Writer: sim. */
export interface ScoreState {
  distance: number // metres
  style: number
  combo: number // multiplier, 1 = none
  comboTime: number // 0..1 remaining
  best: number // best total from localStorage
  live: string // what is earning points right now ("Wall Ride"), '' when nothing is
  livePoints: number // earned so far by `live`, banked with a `trick` event when it ends
  loop: number // 0..1 of a full turn round the ice tube
}

/** Writer: fx (avalanche). */
export interface AvalancheState {
  front: number // track s of the leading edge
  gap: number // player.s - front, metres
  threat: number // 0 far .. 1 about to swallow you
  surge: boolean
}

/** Writer: sim/input. Analogue values so keyboard, gamepad and bot look the same. */
export interface InputState {
  steer: number // -1..1
  throttle: number
  brake: number
  jump: boolean
  ram: boolean
  bleat: boolean
  pitch: number // air trick axes, -1 back flip .. 1 front flip
  spin: number // -1..1
}

/**
 * Writer: goat. World-space anchors on the animated goat, valid after goat.update().
 * grip*: on the horn's centre line where a fist closes. +Y runs along the horn to its tip, -Z faces forward-ish.
 * seat: top of the back; +Y out of the back, -Z to the head. foot*: where the rider's soles rest on the flanks.
 */
export interface GoatMounts {
  seat: THREE.Object3D
  gripL: THREE.Object3D
  gripR: THREE.Object3D
  footL: THREE.Object3D
  footR: THREE.Object3D
  head: THREE.Object3D
}

/** Rest pose in goat root space. The goat model must honour these so the rider fits. L is -X. */
export const FIT = {
  withers: 1.15,
  seat: [0, 1.14, 0.14],
  gripR: [0.36, 1.55, -0.42], // wide like handlebars, so the chase camera sees both fists
  footR: [0.31, 0.62, 0.02],
  hornRadius: 0.035, // at the grip
  comHeight: 0.85,
} as const

export type ObstacleKind =
  | 'pine' | 'rock' | 'fence' | 'hay' | 'snowman' | 'skier' | 'cow' | 'hut' | 'icicle' | 'sign' | 'gate'

/** Writer: ui. A rear-view picture. While show > 0, sky renders the scene again with this camera into rect. */
export interface Mirror {
  show: number // 0 off .. 1 fully faded in
  camera: THREE.PerspectiveCamera
  rect: { x: number; y: number; w: number; h: number } // CSS pixels from the top left
}

/** Placed by props from the track seed. A vertical capsule in the local surface frame. */
export interface Obstacle {
  id: number
  kind: ObstacleKind
  s: number
  u: number
  pos: THREE.Vector3 // on the surface
  up: THREE.Vector3
  radius: number
  height: number
  solid: boolean // true: crash into it. false: smashable, bursts and scores
  points: number
  gone: boolean // smashed already
}

/** Writer: props. */
export interface ObstacleField {
  /** Obstacles with s0 <= s <= s1, including gone ones. */
  near(s0: number, s1: number): Obstacle[]
  /** Called by sim on contact with a non-solid obstacle. Props animates the debris. */
  smash(o: Obstacle, vel: THREE.Vector3): void
}

/** Writer: sky. Shared uniform objects: put them straight into shader `uniforms`. */
export interface Env {
  time: { value: number }
  sunDir: { value: THREE.Vector3 } // unit, towards the sun
  sunColor: { value: THREE.Color }
  skyColor: { value: THREE.Color } // ambient from above
  fogColor: { value: THREE.Color }
  fogDensity: { value: number }
  cave: { value: number } // 0 outside .. 1 deep in an ice cave, at the player
  wind: { value: THREE.Vector3 } // m/s, world
}

export interface EventMap {
  start: Record<string, never>
  over: { cause: string }
  zone: { kind: ZoneKind }
  crouch: Record<string, never> // jump pressed on the ground, the take-off comes on release
  jump: { power: number }
  land: { impact: number; airTime: number } // impact: m/s into the surface
  crash: { vel: THREE.Vector3; cause: 'obstacle' | 'landing' | 'pit' }
  remount: Record<string, never>
  ram: Record<string, never>
  smash: { obstacle: Obstacle; vel: THREE.Vector3; rammed: boolean } // rammed: hit with a headbutt
  trick: { name: string; points: number }
  nearMiss: { obstacle: Obstacle }
  wallrun: { on: boolean }
  bleat: Record<string, never>
  step: { pos: THREE.Vector3; hoof: number; hard: number } // from goat on hoof contact; hoof 0 FL 1 FR 2 BL 3 BR
  surge: { on: boolean }
  caught: Record<string, never>
}

export class Events {
  #subs = new Map<string, Array<(e: never) => void>>()
  on<K extends keyof EventMap>(type: K, fn: (e: EventMap[K]) => void): void {
    const list = this.#subs.get(type) ?? []
    list.push(fn as (e: never) => void)
    this.#subs.set(type, list)
  }
  emit<K extends keyof EventMap>(type: K, e: EventMap[K]): void {
    for (const fn of this.#subs.get(type) ?? []) fn(e as never)
  }
}

export type Phase = 'title' | 'run' | 'over'

export interface Game {
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly renderer: THREE.WebGLRenderer
  readonly track: Track
  readonly events: Events
  readonly quality: Quality
  readonly env: Env
  readonly player: PlayerState
  readonly score: ScoreState
  readonly avalanche: AvalancheState
  readonly input: InputState
  phase: Phase // writer: main
  startS: number // where sim.reset() puts the goat; main moves it down the mountain for every restart
  readonly mirror: Mirror
  mounts: GoatMounts | null // set by goat at construction
  obstacles: ObstacleField // set by props at construction
  timeScale: number // writer: ui (camera), for slow motion
}

/** main calls update once per frame in a fixed order, and reset() on every new run (also before the first). */
export interface System {
  update(dt: number): void
  reset(): void
  afterRender?(): void // right after the final image is drawn: the only moment the canvas can be copied
}

export function createPlayer(): PlayerState {
  return {
    mode: 'ride', modeTime: 0,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(),
    fwd: new THREE.Vector3(0, 0, -1), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0),
    s: 0, u: 0, height: 0, theta: 0, normal: new THREE.Vector3(0, 1, 0),
    speed: 0, steer: 0, throttle: 0, brake: 0, jumpCharge: 0, crouch: 0, airTime: 0, ram: 0, boost: 0, recover: 0,
    wallrun: false, ice: 0, accel: new THREE.Vector3(),
  }
}

export function createEnv(): Env {
  return {
    time: { value: 0 },
    sunDir: { value: new THREE.Vector3(-0.55, 0.42, -0.72).normalize() },
    sunColor: { value: new THREE.Color(1.0, 0.86, 0.68) },
    skyColor: { value: new THREE.Color(0.42, 0.58, 0.86) },
    fogColor: { value: new THREE.Color(0.72, 0.8, 0.92) },
    fogDensity: { value: 0.0016 },
    cave: { value: 0 },
    wind: { value: new THREE.Vector3(3, 0, 1) },
  }
}

/** Assembles the shared context. main and the dev harness both start here. */
export function createGame(renderer: THREE.WebGLRenderer, track: Track, quality: Quality): Game {
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 6000),
    renderer, track, quality,
    events: new Events(),
    env: createEnv(),
    player: createPlayer(),
    score: { distance: 0, style: 0, combo: 1, comboTime: 0, best: 0, live: '', livePoints: 0, loop: 0 },
    avalanche: { front: -200, gap: 200, threat: 0, surge: false },
    input: { steer: 0, throttle: 0, brake: 0, jump: false, ram: false, bleat: false, pitch: 0, spin: 0 },
    phase: 'title',
    startS: 12,
    mirror: { show: 0, camera: new THREE.PerspectiveCamera(60, 16 / 7, 0.3, 2500), rect: { x: 0, y: 0, w: 0, h: 0 } },
    mounts: null,
    obstacles: { near: () => [], smash: () => {} },
    timeScale: 1,
  }
}
