import * as THREE from 'three'
import type { Game, Obstacle } from '../contract.ts'
import { createContact, type Contact, type Section, type Track, type TrackFrame } from '../track.ts'

export const UP = new THREE.Vector3(0, 1, 0)

/** A contact plus the tangent basis the sim steers in: t downhill, r towards +u, n out of the surface. */
export interface Probe {
  c: Contact
  n: THREE.Vector3
  curveN: THREE.Vector3 // normal of the undisplaced cross-section, the direction c.height is measured in
  t: THREE.Vector3
  r: THREE.Vector3
}

export const createProbe = (): Probe => ({
  c: createContact(),
  n: new THREE.Vector3(0, 1, 0),
  curveN: new THREE.Vector3(0, 1, 0),
  t: new THREE.Vector3(0, 0, -1),
  r: new THREE.Vector3(1, 0, 0),
})

const fr: TrackFrame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
export const trackFrame = (track: Track, s: number): TrackFrame => track.frame(s, fr)

/** Projects p onto the track. Pit walls are replaced by the curve normal, so they never act as ramps or barriers. */
export function probe(track: Track, p: THREE.Vector3, sHint: number, out: Probe): Probe {
  track.project(p, sHint, out.c)
  track.frame(out.c.s, fr)
  out.curveN.copy(fr.up).multiplyScalar(Math.cos(out.c.theta)).addScaledVector(fr.right, -Math.sin(out.c.theta))
  out.n.copy(out.c.normal)
  if (!(out.n.dot(out.curveN) > 0.5)) out.n.copy(out.curveN)
  basis(out, fr.fwd)
  return out
}

/** Rebuilds t and r from out.n. */
export function basis(out: Probe, fwd: THREE.Vector3): void {
  out.t.copy(fwd).addScaledVector(out.n, -fwd.dot(out.n)).normalize()
  out.r.crossVectors(out.t, out.n)
}

const sec: Section = { floor: 0, R: 0, a: 0, h: 0 }
/** Half width in u, or Infinity where the section is a closed tube and u simply wraps. */
export function edgeU(track: Track, s: number): number {
  track.section(s, sec)
  return sec.a > Math.PI - 0.05 ? Infinity : sec.floor + sec.R * sec.a + sec.h
}

/** First spot at or after s with solid ground, no pit within 25 m and nothing to hit, for remounting. */
export function findSafe(game: Game, s: number): { s: number; u: number } {
  const lanes = [0, 3, -3, 6, -6, 9, -9]
  for (let i = 0; i < 200; i++) {
    const pit = game.track.features(s - 3, s + 26).find((f) => f.kind === 'pit')
    if (pit) {
      s = pit.s1 + 6
      continue
    }
    const near: Obstacle[] = game.obstacles.near(s - 4, s + 16)
    const u = lanes.find((l) => near.every((o) => o.gone || Math.abs(o.u - l) > o.radius + 1.8))
    if (u !== undefined) return { s, u }
    s += 6
  }
  return { s, u: 0 }
}
