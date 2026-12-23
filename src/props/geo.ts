import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { noise2 } from '../util/math.ts'

/**
 * Small kit for building one merged geometry per model. Every part carries a colour, a surface
 * id (see materials.ts) and an arm side for the waving limbs: `merge([ball(...), rod(...)])`.
 */
export const M = { snow: 0, rock: 1, wood: 2, paint: 3, straw: 4, ice: 5, glow: 6, hide: 7, stone: 8, tint: 9, metal: 10, leaf: 11 } as const
export type Mat = (typeof M)[keyof typeof M]
type V3 = [number, number, number]

const col = new THREE.Color()

export function part(g: THREE.BufferGeometry, color: number, mat: Mat, arm = 0): THREE.BufferGeometry {
  const n = g.attributes['position']!.count
  col.set(color)
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.toArray(c, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(mat), 1))
  g.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n).fill(arm), 1))
  return g
}

export function ball(p: V3, r: number | V3, color: number, mat: Mat, seg = 14, arm = 0): THREE.BufferGeometry {
  const s: V3 = typeof r === 'number' ? [r, r, r] : r
  return part(new THREE.SphereGeometry(1, seg, Math.ceil(seg * 0.7)).scale(...s).translate(...p), color, mat, arm)
}

/** Tapered round limb from a to b. */
export function rod(a: V3, b: V3, ra: number, rb: number, color: number, mat: Mat, seg = 8, arm = 0): THREE.BufferGeometry {
  const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a))
  const g = new THREE.CylinderGeometry(rb, ra, d.length(), seg, 1)
  g.translate(0, d.length() / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
  return part(g.translate(...a), color, mat, arm)
}

export function box(p: V3, size: V3, color: number, mat: Mat, rot: V3 = [0, 0, 0], arm = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(...size)
  g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot))).translate(...p)
  return part(g, color, mat, arm)
}

/** A sphere pushed around by noise and welded, so it shades smoothly: boulders, snow pillows. */
export function lump(p: V3, r: V3, rough: number, seed: number, color: number, mat: Mat, seg = 20): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.ceil(seg * 0.7))
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  const welded = mergeVertices(g, 1e-4)
  const pos = welded.attributes['position'] as THREE.BufferAttribute
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const k = 1 + rough * (noise2(v.x * 2.1 + v.y, v.z * 2.1 - v.y, seed) + 0.45 * noise2(v.x * 5 - v.y * 3, v.z * 5 + v.y * 2, seed + 1))
    pos.setXYZ(i, p[0] + v.x * r[0] * k, p[1] + v.y * r[1] * k, p[2] + v.z * r[2] * k)
  }
  welded.computeVertexNormals()
  welded.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2))
  return part(welded, color, mat)
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)
  if (!g) throw new Error('props: parts do not merge')
  g.computeBoundingSphere()
  parts.forEach((p) => p.dispose())
  return g
}
