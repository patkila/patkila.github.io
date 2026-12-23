import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { clamp, damp, lerp } from '../util/math.ts'

/**
 * The rear-view mirror: drives game.mirror.camera and game.mirror.show (ui writes rect, sky draws).
 * Up for the first 2.5 s of every surge and while the avalanche is closer than 45 m (until 55 m).
 */
export class MirrorCam {
  #near = false
  #surge = 0 // seconds left of the surge preview
  #u = 0
  #sec = { floor: 0, R: 0, a: 0, h: 0 }
  #mirror: Game['mirror']

  constructor(game: Game) {
    this.#mirror = game.mirror
  }

  reset(): void {
    this.#near = false
    this.#surge = 0
    this.#mirror.show = 0
  }

  surge(on: boolean): void {
    this.#surge = on ? 2.5 : 0
  }

  /** quiet hides the mirror during crash slow motion and look back. */
  update(game: Game, dt: number, quiet: boolean): void {
    const { player: p, mirror, avalanche, track } = game
    this.#surge -= dt
    this.#near = avalanche.gap < (this.#near ? 55 : 45)
    if (game.phase !== 'run') {
      mirror.show = 0
      return
    }
    const want = !quiet && (this.#near || this.#surge > 0)
    const fresh = mirror.show === 0
    mirror.show = clamp(mirror.show + (want ? dt / 0.25 : -dt / 0.3), 0, 1)
    if (mirror.show === 0) return

    // back along the run: as far as the front is, up to NEAR; beyond that the glass moves up to meet it,
    // so the wall stays big in it. Never downhill of the goat, so he, his rider and the scarf stay behind the lens.
    const gap = avalanche.gap
    const away = Math.max(Math.min(gap - 3.5, NEAR + Math.max(gap - NEAR, 0) * 0.25), 5)
    const s = p.s - gap + away
    const sec = track.section(s, this.#sec)
    // at his own height on the wall, not down on the valley floor
    const edge = sec.floor + sec.R * sec.a * 0.6
    this.#u = fresh ? p.u : damp(this.#u, p.u, 4, dt)
    const u = clamp(this.#u, -edge, edge)
    const cave = track.cave(s)
    const cam = mirror.camera
    track.surface(s, u, cam.position, lerp(3.6, 3, cave) - Math.min(track.bump(s, u), 0))
    cam.up.copy(Y)
    const front = p.s - gap - 3
    track.surface(front, u * 0.5, w, lerp(8, 5, cave) - Math.min(track.bump(front, u * 0.5), 0))
    cam.lookAt(w)

    const { w: width, h: height } = mirror.rect
    const aspect = height > 0 ? width / height : cam.aspect
    if (cam.fov !== FOV || cam.aspect !== aspect) {
      cam.fov = FOV
      cam.aspect = aspect
      cam.updateProjectionMatrix()
    }
    cam.updateMatrixWorld()
  }
}

const Y = new THREE.Vector3(0, 1, 0)
const w = new THREE.Vector3()
/** Metres from the lens to the front, and a lens long enough for the wall to fill the glass from there. */
const NEAR = 22, FOV = 40
