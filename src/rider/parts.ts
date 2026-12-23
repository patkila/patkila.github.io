import * as THREE from 'three'
import type { Quality } from '../contract.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { sdfMesh, type Prim, type Vec3 } from '../util/sdfMesh.ts'
import { CHEST, PELVIS, SPINE } from './skeleton.ts'

/** Small builders for the rider mesh. Every part ends with the same attributes so they merge into one draw. */

/** Which bones move a vertex: one bone, or a function for garments that span the spine. */
export type Skin = number | ((x: number, y: number, z: number) => [number, number, number])

/** Pelvis to spine to chest blend by height; returns [boneA, boneB, weightB]. */
export const torsoSkin: Skin = (_x, y) => {
  if (y < 1.13) return [PELVIS, SPINE, THREE.MathUtils.smoothstep(y, 0.99, 1.13)]
  return [SPINE, CHEST, THREE.MathUtils.smoothstep(y, 1.13, 1.27)]
}

export const linear = (hex: number): [number, number, number] => new THREE.Color(hex).toArray() as [number, number, number]

function finish(g: THREE.BufferGeometry, mat: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count
  g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(n).fill(mat), 1))
  return g
}

/** Box round some points, for soft(): sdfMesh's own bounds search would dominate the load time. */
export function box(margin: number, ...pts: Vec3[]): [Vec3, Vec3] {
  const b = new THREE.Box3().setFromPoints(pts.map((p) => new THREE.Vector3(...p))).expandByScalar(margin)
  return [b.min.toArray(), b.max.toArray()]
}

let coarse = 1
/** Call before building: low quality meshes with a coarser grid, about half the triangles. */
export const setQuality = (q: Quality) => { coarse = q === 'low' ? 1.4 : 1 }

/** A smooth skinned surface from soft prims, all of one material. */
export const soft = (prims: Prim[], mat: number, cell: number, bounds: [Vec3, Vec3], spread = 0.028) =>
  finish(sdfMesh(prims, { cell: cell * coarse, spread, bounds }), mat)

/** A hard-edged three geometry bound to bones. colour may vary by vertex position. */
export function hard(
  g: THREE.BufferGeometry, skin: Skin, mat: number,
  color: number | ((x: number, y: number, z: number) => number),
): THREE.BufferGeometry {
  g.deleteAttribute('uv')
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const p = g.getAttribute('position')
  const n = p.count
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3)
  const c = new THREE.Color()
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    if (typeof skin === 'number') {
      si[i * 4] = skin
      sw[i * 4] = 1
    } else {
      const [a, b, w] = skin(x, y, z)
      si.set([a, b], i * 4)
      sw.set([1 - w, w], i * 4)
    }
    c.setHex(typeof color === 'number' ? color : color(x, y, z)).toArray(col, i * 3)
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return finish(g, mat)
}

/** A flat strap or ribbon along points, its width perpendicular to the path and to `normals`. */
export function ribbon(points: THREE.Vector3[], normals: THREE.Vector3[], width: number | ((t: number) => number), thick = 0.006): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = []
  const side = new THREE.Vector3(), tan = new THREE.Vector3(), v = new THREE.Vector3()
  const ring = [[-0.5, 0], [-0.36, 1], [0.36, 1], [0.5, 0], [0.36, -0.3], [-0.36, -0.3]] as const
  points.forEach((p, i) => {
    tan.subVectors(points[Math.min(i + 1, points.length - 1)]!, points[Math.max(i - 1, 0)]!).normalize()
    side.crossVectors(tan, normals[i]!).normalize()
    const w = typeof width === 'number' ? width : width(i / (points.length - 1))
    for (const [a, b] of ring) v.copy(p).addScaledVector(side, a * w).addScaledVector(normals[i]!, b * thick).toArray(pos, pos.length)
  })
  const k = ring.length
  for (let i = 0; i + 1 < points.length; i++) for (let j = 0; j < k; j++) {
    const a = i * k + j, b = i * k + ((j + 1) % k)
    index.push(a, a + k, b, b, a + k, b + k)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** Smooth path through control points. */
export const path = (pts: Vec3[], n = 24) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))).getPoints(n)

/** Merges parts and keeps their bind shape in `rest` so the material's detail sticks to the cloth. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)
  if (!g) throw new Error('rider parts have mismatched attributes')
  g.setAttribute('rest', g.getAttribute('position').clone())
  g.setAttribute('restN', g.getAttribute('normal').clone())
  parts.forEach((p) => p.dispose())
  return g
}
