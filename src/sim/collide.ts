import * as THREE from 'three'
import type { Obstacle } from '../contract.ts'
import { boost, COM, type Sim } from './body.ts'
import { crash } from './crash.ts'

const BODY = 0.42
const LAUNCH = 2.5 // a headbutted target flies this much faster
const d = new THREE.Vector3(), n = new THREE.Vector3(), probe = new THREE.Vector3()

/** Ids already dealt with this run. */
export interface Memory {
  missed: Set<number> // near misses scored
  bounced: Set<number> // rammed once
  touched: Set<number>
  close: Map<number, Obstacle> // solids passing close by
}
export const createMemory = (): Memory => ({ missed: new Set(), bounced: new Set(), touched: new Set(), close: new Map() })

/** Goat against the capsules around him: deflect, crash, smash, and score the near misses. */
export function collide(sim: Sim, mem: Memory): void {
  const { game, b, score } = sim
  if (b.state !== 'ground' && b.state !== 'air') return
  const s = b.probe.c.s
  const speed = b.vel.length()
  for (const o of game.obstacles.near(s - 5, s + 5)) {
    if (o.gone) continue
    // test the chest, a little ahead of the root, so the head does not sink in
    probe.set(0, COM, -0.35).applyQuaternion(b.quat).add(b.pos)
    d.subVectors(probe, o.pos)
    const h = d.dot(o.up)
    d.addScaledVector(o.up, -h)
    const dist = d.length()
    const gap = dist - o.radius - BODY
    if (h - COM > o.height || h + 0.5 < 0) continue
    if (gap > 0) {
      if (o.solid && gap < 1.1 && speed > 14 && !mem.missed.has(o.id) && !mem.touched.has(o.id)) mem.close.set(o.id, o)
      continue
    }
    if (!o.solid) {
      if (mem.touched.has(o.id)) continue
      mem.touched.add(o.id)
      const vel = b.vel.clone()
      const rammed = b.ram > 0.3
      game.obstacles.smash(o, rammed ? vel.clone().multiplyScalar(LAUNCH) : vel)
      game.events.emit('smash', { obstacle: o, vel, rammed })
      if (rammed) {
        // the first hit of a lunge pays the burst and the combo step, so a fence row counts once
        score.award(null, o.points, !b.ramUsed)
        if (!b.ramUsed) boost(b, 4)
        b.ramUsed = true
      } else {
        score.award(null, o.points * 0.4, false)
        if (b.stumble <= 0 && b.immune <= 0) {
          b.vel.multiplyScalar(0.75)
          b.wobble = 1
          b.stumble = 1.5
        }
      }
      continue
    }
    mem.close.delete(o.id)
    n.copy(d).divideScalar(dist || 1)
    const approach = -b.vel.dot(n)
    const fresh = !mem.touched.has(o.id)
    mem.touched.add(o.id)
    // eased out over a few steps: a deep overlap must not pop the camera
    const out = Math.min(-gap, 0.12)
    b.pos.addScaledVector(n, out)
    b.com.addScaledVector(n, out)
    if (approach <= 0) continue
    const frontal = approach > 9 && approach > speed * 0.6
    const rammed = b.ram > 0.3 && (o.kind === 'rock' || o.kind === 'pine') && !mem.bounced.has(o.id)
    if (rammed) {
      mem.bounced.add(o.id)
      b.vel.addScaledVector(n, approach * 1.45).multiplyScalar(0.8)
      b.wobble = 0.6
      score.award('Headbutt', 300)
    } else if (frontal && b.immune <= 0) {
      crash(sim, 'obstacle')
      return
    } else {
      b.vel.addScaledVector(n, approach * 1.25)
      if (fresh) {
        b.vel.multiplyScalar(0.85)
        b.wobble = Math.min(1, approach / 9)
        score.breakCombo()
      }
    }
  }
  for (const [id, o] of mem.close) {
    if (s < o.s + 1.2) continue
    mem.close.delete(id)
    mem.missed.add(id)
    game.events.emit('nearMiss', { obstacle: o })
    // only a dodge he steered for builds the combo
    score.award(null, 60, Math.abs(sim.ctl.steer) > 0.2)
  }
}
