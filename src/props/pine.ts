import * as THREE from 'three'
import { rng } from '../util/math.ts'
import { merge, M, part } from './geo.ts'
import { CELL } from './materials.ts'

/** Snow-laden spruce, about 5.5 m at scale 1. `pineGeometry(variant, true)` is the cheap far version, `sparse` thins it for low quality. */

type Cell = readonly [number, number, number, number]

/** A (nu x nv) sheet with its own uv cell, normals and shade per vertex. */
function sheet(
  nu: number, nv: number, cell: Cell, shade: (a: number) => number,
  at: (a: number, b: number, p: THREE.Vector3, n: THREE.Vector3) => void,
): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], shades: number[] = [], index: number[] = []
  const p = new THREE.Vector3(), n = new THREE.Vector3()
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const a = i / nu, b = j / nv
    at(a, b, p, n)
    n.normalize()
    pos.push(p.x, p.y, p.z)
    nor.push(n.x, n.y, n.z)
    uv.push(cell[0] + (cell[2] - cell[0]) * a, cell[1] + (cell[3] - cell[1]) * b)
    shades.push(shade(a))
    if (i < nu && j < nv) {
      const k = i * (nv + 1) + j, m = k + nv + 1
      index.push(k, m, k + 1, k + 1, m, m + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  part(g, 0xffffff, M.leaf)
  const c = g.attributes['color'] as THREE.BufferAttribute
  shades.forEach((s, i) => c.setXYZ(i, s, s, s))
  return g
}

export function pineGeometry(variant: number, far: boolean, sparse = false): THREE.BufferGeometry {
  const r = rng(311 + variant * 17)
  const height = [5.6, 6.6, 4.8][variant]!
  const spread = [1.9, 1.7, 2.0][variant]!
  const tiers = sparse ? 5 : far ? 7 : [13, 15, 12][variant]!
  const parts: THREE.BufferGeometry[] = []
  const ring = (cell: Cell, seg: number, y0: number, y1: number, r0: number, r1: number, shade = 1) =>
    sheet(seg, 1, cell, () => shade, (a, b, p, n) => {
      const ang = a * Math.PI * 2
      const rad = r0 + (r1 - r0) * b
      p.set(Math.cos(ang) * rad, y0 + (y1 - y0) * b, Math.sin(ang) * rad)
      n.set(Math.cos(ang), 0.3, Math.sin(ang))
    })
  parts.push(ring(CELL.bark, far ? 5 : 10, -0.6, height * 0.9, 0.3, 0.03))
  // dark core so the sky does not show through the middle
  parts.push(ring(CELL.dense, far ? 6 : 14, 0.9, height - 0.5, spread * 0.28, 0.02, 0.75))

  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1)
    const y = 0.85 + (height - 1.5) * k
    const reach = spread * Math.pow(1 - k * 0.82, 0.9)
    const count = sparse ? 4 : far ? 5 : Math.max(6, Math.round(9 - k * 3))
    for (let c = 0; c < count; c++) {
      const yaw = (c / count) * Math.PI * 2 + t * 2.4 + (r() - 0.5) * 0.5
      const len = reach * (0.82 + r() * 0.34)
      const width = len * (sparse ? 1.15 : far ? 0.95 : 0.88)
      const lift = (r() - 0.5) * 0.18
      const droop = 0.28 + r() * 0.2
      const cos = Math.cos(yaw), sin = Math.sin(yaw)
      // along the branch a, across it b; droops, then the tip turns up, edges hang
      const branch = (a: number, b: number, p: THREE.Vector3, n: THREE.Vector3, over = 0) => {
        const along = 0.05 + a * len
        const side = (b - 0.5) * width
        const down = len * (droop * Math.sin(a * 2.2) - 0.1 * a * a * a) + Math.abs(b - 0.5) * width * 0.3
        p.set(cos * along - sin * side, y + lift + len * 0.2 - down + over, sin * along + cos * side)
        n.set(cos * 0.45 - sin * (b - 0.5) * 0.7, 0.9, sin * 0.45 + cos * (b - 0.5) * 0.7)
      }
      parts.push(sheet(far ? 2 : 3, 2, r() < 0.5 ? CELL.branchA : CELL.branchB, (a) => 0.45 + 0.55 * a, (a, b, p, n) => branch(a, b, p, n)))
      if (!far && r() < 0.7) {
        // snow pillow riding on the branch: a shallow dome over its middle
        const a0 = 0.3 + r() * 0.2, a1 = 0.78 + r() * 0.18
        parts.push(sheet(5, 4, CELL.snow, (a) => 0.9 + 0.1 * a, (a, b, p, n) => {
          const dome = Math.sin(a * Math.PI) * Math.sin(b * Math.PI)
          const half = 0.36 * Math.sin((0.12 + a * 0.76) * Math.PI)
          branch(a0 + (a1 - a0) * a, 0.5 + (b - 0.5) * 2 * half, p, n, 0.015 + dome * 0.07)
          n.set(cos * (a - 0.5) - sin * (b - 0.5) * 1.5, 0.8, sin * (a - 0.5) + cos * (b - 0.5) * 1.5)
        }))
      }
    }
  }
  parts.push(ring(CELL.branchB, far ? 5 : 8, height - 0.9, height + 0.1, 0.34, 0.0))
  parts.push(ring(CELL.snow, far ? 5 : 8, height - 0.2, height + 0.22, 0.09, 0.0))
  return merge(parts)
}
