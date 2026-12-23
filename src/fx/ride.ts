import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { createContact } from '../track.ts'
import { Kind, type Particles } from './particles.ts'
import type { createTracks } from './tracks.ts'

/**
 * Turns what the goat does into particles and marks. Subscribes to the ride events at construction;
 * `update(dt)` adds the continuous spray, breath and grooves.
 */
export function createRideFx(game: Game, pool: Particles, tracks: ReturnType<typeof createTracks>) {
  const scale = game.quality === 'low' ? 0.4 : game.quality === 'medium' ? 0.7 : 1
  const p = game.player
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), ground = new THREE.Vector3(), nrm = new THREE.Vector3()
  const contact = createContact()
  let spray = 0, glint = 0, breath = 0, kick = 0, boosted = false
  const side = new THREE.Vector3(), aside = new THREE.Vector3()

  const rnd = (a = 1) => (Math.random() * 2 - 1) * a

  /** Sets the ground plane the next particles settle on. */
  const groundAt = (at: THREE.Vector3) => {
    game.track.project(at, p.s, contact)
    ground.copy(contact.point)
    nrm.copy(contact.normal)
  }
  const emit = (size: number, life: number, kind: number) => pool.emit(pos, vel, size, life, kind, ground, nrm)

  /** Radial burst around `centre`, hugging the current ground plane. */
  const burst = (centre: THREE.Vector3, n: number, speed: number, lift: number, size: number, life: number, kind: number, carry = 0.35) => {
    for (let i = 0; i < n * scale; i++) {
      vel.set(rnd(), rnd(), rnd()).addScaledVector(nrm, -vel.dot(nrm)).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8))
      vel.addScaledVector(nrm, lift * Math.random()).addScaledVector(p.vel, carry)
      pos.copy(centre).addScaledVector(nrm, 0.1 + Math.random() * 0.3).addScaledVector(vel, 0.02)
      emit(size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), kind)
    }
  }

  /** Powder thrown to both sides and onward, clear of the camera's line to the goat. */
  const fling = (centre: THREE.Vector3, n: number, speed: number, size: number, life: number) => {
    aside.subVectors(centre, game.camera.position).cross(nrm).normalize()
    for (let i = 0; i < n * scale; i++) {
      const way = i % 2 ? 1 : -1
      vel.copy(p.vel).multiplyScalar(0.45).addScaledVector(aside, way * speed * (0.5 + Math.random()))
        .addScaledVector(p.fwd, rnd(speed * 0.4)).addScaledVector(nrm, Math.random() * speed * 0.35)
      pos.copy(centre).addScaledVector(aside, way * (0.6 + Math.random() * 0.8)).addScaledVector(nrm, 0.1 + Math.random() * 0.3)
      emit(size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), Kind.powder)
    }
  }

  game.events.on('step', ({ pos: at, hard }) => {
    const ice = p.ice > 0.5 ? 1 : 0
    tracks.print(at, p.fwd, p.s, ice)
    groundAt(at)
    if (ice) burst(at, 3 + hard * 5, 2, 2, 0.035, 0.35, Kind.glint, 0.5)
    else {
      burst(at, 3 + hard * 6, 1.2 + hard * 1.5, 1.6, 0.1 + hard * 0.08, 0.7, Kind.powder, 0.3)
      burst(at, 3 + hard * 6, 1.5, 3, 0.028, 0.55, Kind.chunk, 0.45)
    }
  })
  game.events.on('crouch', () => {
    groundAt(p.pos)
    burst(p.pos, 16, 3.5, 0.8, 0.12, 0.5, p.ice > 0.5 ? Kind.glint : Kind.powder, 0.6)
    burst(p.pos, 14, 3.5, 1.6, 0.03, 0.4, Kind.chunk, 0.6)
  })
  game.events.on('jump', ({ power }) => {
    groundAt(p.pos)
    burst(p.pos, 18 + power * 24, 3, 2, 0.22, 0.9, p.ice > 0.5 ? Kind.glint : Kind.powder)
  })
  game.events.on('land', ({ impact }) => {
    groundAt(p.pos)
    const k = Math.min(impact / 9, 1.8)
    burst(p.pos, 45 * k, 5 + 5 * k, 1.2, 0.32 + 0.14 * k, 1.1, Kind.powder, 0.45)
    burst(p.pos, 50 * k, 5, 5, 0.04, 0.9, Kind.chunk, 0.5)
    if (p.ice > 0.5) burst(p.pos, 40 * k, 8, 3, 0.06, 0.6, Kind.glint, 0.6)
  })
  game.events.on('crash', ({ vel: v, cause }) => {
    groundAt(p.pos)
    if (cause === 'pit') {
      // only ice off the lip now; the puff comes with the `land` at the bottom
      burst(p.pos, 40, 3, 2.5, 0.05, 0.9, Kind.chunk, 0.3)
      burst(p.pos, 18, 2, 2, 0.03, 0.6, Kind.glint, 0.3)
      return
    }
    const speed = Math.min(v.length(), 30)
    fling(p.pos, 90, 4 + speed * 0.3, 0.34, 1.5)
    burst(p.pos, 150, 6, 8, 0.05, 1.3, Kind.chunk, 0.45)
  })
  game.events.on('smash', ({ obstacle, vel: v }) => {
    groundAt(obstacle.pos)
    pos.copy(obstacle.pos)
    fling(obstacle.pos, 36, 5, 0.26, 1)
    const carry = v.clone().multiplyScalar(0.4) // events are rare, a clone is fine
    for (let i = 0; i < 60 * scale; i++) {
      pos.copy(obstacle.pos).addScaledVector(obstacle.up, Math.random() * obstacle.height)
      vel.set(rnd(4), rnd(4) + 2, rnd(4)).add(carry)
      emit(0.04 + Math.random() * 0.07, 1.1, Kind.chunk)
    }
  })

  return {
    reset(): void {
      spray = glint = breath = kick = 0
      boosted = false
    },
    update(dt: number): void {
      const grounded = p.mode === 'ride' && p.speed > 3
      const carve = Math.abs(p.steer), ice = p.ice > 0.5
      tracks.groove(grounded && (p.brake > 0.2 || carve > 0.4), p.pos, p.s, 0.24 + p.brake * 0.2, ice ? 1 : 0)

      if (grounded) {
        groundAt(p.pos)
        const amount = (0.12 + carve * 1.1 + p.brake * 1.4 + (p.wallrun ? 0.7 : 0)) * Math.min(p.speed / 22, 1.6)
        const outward = -Math.sign(p.steer) * carve
        spray += dt * (ice ? 50 : 230) * amount * scale
        for (; spray >= 1; spray--) {
          pos.copy(p.pos).addScaledVector(p.fwd, -0.55 + rnd(0.25)).addScaledVector(p.right, rnd(0.28)).addScaledVector(nrm, 0.08)
          // carried along, thrown up and to the outside of the turn
          vel.copy(p.vel).multiplyScalar(0.62 + rnd(0.18))
            .addScaledVector(p.right, outward * (4 + Math.random() * 9) + rnd(1.8))
            .addScaledVector(nrm, 1 + Math.random() * (2 + amount * 3.5))
            .addScaledVector(p.fwd, p.brake * 3 * Math.random())
          if (Math.random() < 0.65) emit(0.018 + Math.random() * 0.035, 0.5 + Math.random() * 0.5, Kind.chunk)
          else emit(0.06 + Math.random() * 0.08 * (0.6 + amount), 0.35 + Math.random() * 0.5, Kind.powder)
        }
        if (ice || p.wallrun) {
          glint += dt * (p.wallrun ? 190 : 80) * (0.4 + carve + p.brake) * scale
          for (; glint >= 1; glint--) {
            pos.copy(p.pos).addScaledVector(p.fwd, rnd(0.6)).addScaledVector(p.right, rnd(0.3)).addScaledVector(nrm, 0.04)
            vel.copy(p.vel).multiplyScalar(0.5 + rnd(0.2)).addScaledVector(nrm, Math.random() * 4).addScaledVector(p.right, outward * 5 + rnd(3))
            emit(0.018 + Math.random() * 0.035, 0.25 + Math.random() * 0.35, Kind.glint)
          }
        }
      }

      // a bought burst of speed: a kick of snow off the hind hooves, then a short bright trail
      if (p.boost > 0.02) {
        groundAt(p.pos)
        kick += dt * 430 * p.boost * scale + (boosted ? 0 : 160 * scale)
        for (; kick >= 1; kick--) {
          pos.copy(p.pos).addScaledVector(p.fwd, -0.55 - Math.random() * 0.3).addScaledVector(p.right, (kick % 2 < 1 ? -1 : 1) * (0.14 + Math.random() * 0.1)).addScaledVector(p.up, 0.1)
          vel.copy(p.vel).multiplyScalar(0.35 + Math.random() * 0.3).addScaledVector(p.right, rnd(2.5)).addScaledVector(p.up, 1.5 + Math.random() * 3.5)
          const roll = Math.random()
          emit(roll < 0.5 ? 0.045 : roll < 0.7 ? 0.05 : 0.15, 0.35 + Math.random() * 0.35, roll < 0.5 ? Kind.chunk : roll < 0.7 ? Kind.glint : Kind.powder)
        }
      } else kick = 0
      boosted = p.boost > 0.02

      breath -= dt
      if (breath <= 0 && p.mode !== 'buried') {
        const slow = p.speed < 6
        breath = slow ? 0.75 : 0.34
        const head = game.mounts?.head
        if (head) head.getWorldPosition(ground)
        else ground.copy(p.pos).addScaledVector(p.up, 1.45).addScaledVector(p.fwd, 0.8)
        nrm.copy(p.up)
        // ground plane far below the muzzle so vapour is never clipped
        if (slow) for (let i = 0; i < 6; i++) {
          pos.copy(ground).addScaledVector(p.fwd, 0.18).addScaledVector(p.up, -0.1)
          vel.copy(p.vel).multiplyScalar(0.8).addScaledVector(p.fwd, 1.2 + rnd(0.5)).addScaledVector(p.right, rnd(0.5)).addScaledVector(p.up, rnd(0.3))
          pool.emit(pos, vel, 0.07, 0.55, Kind.vapor, p.pos, p.up)
        }
        // at a gallop: one thin wisp off each nostril, gone before it reaches the rider
        else for (let i = -1; i <= 1; i += 2) {
          pos.copy(ground).addScaledVector(p.fwd, 0.18).addScaledVector(p.up, -0.1).addScaledVector(p.right, i * 0.35)
          side.copy(p.right).multiplyScalar(i * 0.7)
          vel.copy(p.vel).add(side)
          pool.emit(pos, vel, 0.045, 0.25, Kind.vapor, p.pos, p.up)
        }
      }
    },
  }
}
