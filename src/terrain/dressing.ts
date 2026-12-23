import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { curvePoint, type CurvePoint, type Track, type TrackFrame } from '../track.ts'
import { rng } from '../util/math.ts'
import { mouthShape } from './portal.ts'
import { createRow, fillRow, LIPS, outerPoint, type Span } from './profile.ts'

/**
 * Icicles, ice columns, crystals and ice blocks, instanced. Nothing here collides, so nothing reaches
 * more than 1.5 m in from the surface it grows on: it can never cover the goat.
 */

export const ICICLE = 0, COLUMN = 1, CRYSTAL = 2, FRINGE = 3, BLOCK = 4
export interface Deco { type: number; matrix: THREE.Matrix4; s: number }

const frame: TrackFrame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
const pt: CurvePoint = { x: 0, y: 0, theta: 0 }
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), pos = new THREE.Vector3(), scale = new THREE.Vector3()
const quat = new THREE.Quaternion(), twist = new THREE.Quaternion(), basis = new THREE.Matrix4()

/** Matrix with local +Y along `y` and +X close to `axis`, at (x, h) of the current frame plus `ahead` metres. */
function place(x: number, h: number, ahead: number, y: THREE.Vector3, spin: number, sx: number, sy: number, sz: number, axis = frame.fwd): THREE.Matrix4 {
  Y.copy(y).normalize()
  X.copy(axis).addScaledVector(Y, -axis.dot(Y)).normalize()
  Z.crossVectors(X, Y)
  quat.setFromRotationMatrix(basis.makeBasis(X, Y, Z))
  if (spin) quat.multiply(twist.setFromAxisAngle(Y.set(0, 1, 0), spin))
  pos.copy(frame.pos).addScaledVector(frame.right, x).addScaledVector(frame.up, h).addScaledVector(frame.fwd, ahead)
  return new THREE.Matrix4().compose(pos, quat, scale.set(sx, sy, sz))
}

const dirT = new THREE.Vector3()
const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0)

/** Deterministic dressing of one chunk s0..s0+len. */
export function dressChunk(track: Track, spans: Span[], s0: number, len: number, index: number): Deco[] {
  const out: Deco[] = []
  const r = rng(track.seed * 131 + index * 7717 + 5)
  const row = createRow()
  const add = (type: number, s: number, matrix: THREE.Matrix4) => out.push({ type, s, matrix })

  for (let s = s0 + r() * 2; s < s0 + len; s += 1.8 + r() * 1.8) {
    fillRow(track, s, spans, row)
    const c = row.sec
    track.frame(s, frame)
    const sg = r() < 0.5 ? -1 : 1
    if (c.a > 2.55 && row.cover) {
      // ceiling: bank angle 2.45 and up is well out of reach
      const th = 2.45 + r() * (c.a - 2.45)
      const x = sg * (c.floor + c.R * Math.sin(th)), h = c.R * (1 - Math.cos(th))
      const sc = 0.55 + r() * 0.5
      add(ICICLE, s, place(x, h + 0.1, r() * 2, frame.up, r() * 7, sc, sc, sc))
      // and a curtain on the other side of the apex
      const t2 = 2.5 + r() * (c.a - 2.5)
      add(FRINGE, s, place(-sg * (c.floor + c.R * Math.sin(t2)), c.R * (1 - Math.cos(t2)) + 0.05, r() * 2, frame.up, 0, 0.8 + r() * 0.6, 0.6 + r() * 0.55, 1))
      if (r() < 0.2) {
        // a straight column across the curve of the upper wall: ends buried, waist standing free
        const sd = -sg, lo = 1.9 + r() * 0.2, hi = lo + 0.55 + r() * 0.25
        curvePoint(c, c.floor + c.R * lo, pt)
        const x0 = pt.x, y0 = pt.y
        curvePoint(c, c.floor + c.R * Math.min(hi, c.a), pt)
        dirT.copy(frame.right).multiplyScalar(sd * (pt.x - x0)).addScaledVector(frame.up, pt.y - y0)
        const len = dirT.length() + 0.5, w = 0.6 + r() * 0.5
        add(COLUMN, s, place(sd * (x0 + pt.x) / 2, (y0 + pt.y) / 2, 0, dirT, r() * 7, w, len, w))
      }
      if (r() < 0.22) {
        const t3 = 2.3 + r() * 0.75, sd = r() < 0.5 ? -1 : 1
        const x3 = sd * (c.floor + c.R * Math.sin(t3)), h3 = c.R * (1 - Math.cos(t3))
        dirT.copy(frame.right).multiplyScalar(-sd * Math.sin(t3)).addScaledVector(frame.up, Math.cos(t3))
        const k = 0.4 + r() * 0.45
        add(CRYSTAL, s, place(x3, h3, 0, dirT, r() * 7, k, k, k))
      }
    } else if (row.cornice > 0.6 && !row.cover) {
      // fringes rooted in the underside of both lips
      for (const side of [-1, 1]) {
        outerPoint(track.seed, row, side, 2, 30, pt)
        const x2 = pt.x, y2 = pt.y
        outerPoint(track.seed, row, side, 3, 30, pt)
        const sc = 0.6 + r() * 0.6
        add(FRINGE, s, place(side * (x2 + pt.x) / 2, (y2 + pt.y) / 2 + 0.2, 0, frame.up, 0, sc, sc * (0.7 + r() * 0.5), sc))
      }
    }
  }

  // ice blocks and long icicles ringing each mouth
  for (const p of spans) for (const [s, dir] of [[p.in, -1], [p.out, 1]] as const) {
    if (s < s0 || s >= s0 + len) continue
    const m = rng(track.seed * 977 + Math.round(s))
    const { frame: at, row, inner, normal } = mouthShape(track, p, dir)
    track.frame(s, frame)
    const tangent = new THREE.Vector3()
    for (let c = 1; c < inner.length - 1; c += 2) {
      const q = inner[c]!, n = normal[c]!
      if (q.y < 3) continue
      tangent.copy(at.right).multiplyScalar(-n.y).addScaledVector(at.up, n.x)
      // long teeth hanging off the front of the ring: rooted far enough out that their tips stay clear
      if (n.y > -0.2) {
        const out = 0.7 + m() * 0.9, long = (0.45 + 0.55 * m()) * (out + 1.2) / 1.5
        add(ICICLE, s, place(q.x + n.x * out, q.y + n.y * out, dir * (2.5 + m() * 0.4), at.up, m() * 7, 1.2 + m() * 0.8, long * 1.15, 1.1, tangent))
      }
      if (c % 6 === 1) {
        const size = 0.8 + m() * m() * 1.3, out = 1.5 + size * 0.55 + m() * 0.8
        dirT.set(m() - 0.5, 1 + m(), m() - 0.5)
        add(BLOCK, s, place(q.x + n.x * out, q.y + n.y * out, dir * (1.5 + size * 0.3 + m() * 0.6), dirT, m() * 7, size * (0.8 + m() * 0.6), size, size * (0.8 + m() * 0.5)))
      }
    }
    // blocks tumbled into the drift along the foot of the face
    for (let i = 0; i < 16; i++) {
      const sg = i % 2 ? 1 : -1, ahead = dir * (0.6 + m() * 2.6)
      fillRow(track, s + ahead, spans, row)
      outerPoint(track.seed, row, sg, LIPS - 2 + Math.floor(m() * 14), 30, pt)
      const size = 0.4 + m() * m() * 1.3
      track.frame(s + ahead, frame)
      dirT.set(m() - 0.5, 1, m() - 0.5)
      add(BLOCK, s, place(sg * pt.x, pt.y + size * 0.5, 0, dirT, m() * 7, size, size * (0.6 + m() * 0.5), size))
    }
  }
  return out
}

/** Merge lathe-like parts into one non-indexed geometry with a 0..1 `aTip` along each part. facet keeps hard edges. */
function merge(parts: THREE.BufferGeometry[], facet = false): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], tip: number[] = []
  for (const part of parts) {
    part.computeVertexNormals()
    const g = part.toNonIndexed()
    if (facet) g.computeVertexNormals()
    const n = g.getAttribute('normal')
    part.computeBoundingBox()
    const { min, max } = part.boundingBox!
    const a = g.getAttribute('position')
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i), a.getY(i), a.getZ(i))
      nor.push(n.getX(i), n.getY(i), n.getZ(i))
      tip.push((a.getY(i) - min.y) / (max.y - min.y || 1))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1))
  return g
}

/** One rippled icicle of length h, its root reaching a little into whatever it hangs from. */
function icicle(h: number, phase: number): THREE.BufferGeometry {
  const w = 0.05 + h * 0.085
  const profile = [new THREE.Vector2(0.003, -h)]
  for (let k = 4; k >= 0; k--) {
    const t = k / 5
    profile.push(new THREE.Vector2(w * (1 - t) ** 0.8 * (1 + 0.2 * Math.sin(t * 14 + phase)) + 0.008, -h * t))
  }
  profile.push(new THREE.Vector2(w * 0.55, 0.22))
  return new THREE.LatheGeometry(profile, 9)
}

/** A round cluster under 1.5 m long, lengths varying fourfold. */
function icicleGeometry(): THREE.BufferGeometry {
  const r = rng(42)
  return merge(Array.from({ length: 8 }, (_, i) => {
    const g = icicle(i === 0 ? 1.4 : 0.35 + r() * r() * 0.9, r() * 6)
    const a = r() * 6.28, d = i === 0 ? 0 : 0.12 + r() * 0.4
    return g.translate(Math.cos(a) * d, 0, Math.sin(a) * d)
  }))
}

/** A curtain 2 m long along X, for the underside of a cornice. */
function fringeGeometry(): THREE.BufferGeometry {
  const r = rng(23)
  return merge(Array.from({ length: 12 }, (_, i) => {
    const g = icicle(0.3 + r() * r() * 1.05, r() * 6)
    return g.translate((i + r()) / 6 - 1, 0, (r() - 0.5) * 0.2)
  }))
}

/** A knocked-about block of glacier ice, about 2 m across. */
function blockGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 1.6, 1.8, 3, 3, 3)
  const a = g.getAttribute('position'), v = new THREE.Vector3()
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i)
    // noise of the position alone, so the box's faces stay joined
    const k = 1 + 0.09 * Math.sin(v.x * 3.1 + v.y * 5.3) + 0.06 * Math.sin(v.z * 4.7 - v.x * 2.3 + 1)
    v.lerp(v.clone().setLength(1.2), 0.45).multiplyScalar(k)
    a.setXYZ(i, v.x, v.y, v.z)
  }
  return merge([g])
}

/** Three ice columns, 1 m long along Y, waisted and flaring into the wall at both ends. */
function columnGeometry(): THREE.BufferGeometry {
  const r = rng(7), parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 3; i++) {
    const w = i === 0 ? 0.32 : 0.1 + r() * 0.12
    const profile = Array.from({ length: 15 }, (_, k) => {
      const t = k / 14
      const flare = 0.55 + 2.2 * (2 * t - 1) ** 6 + 0.16 * Math.sin(t * 23 + i * 2)
      return new THREE.Vector2(w * flare, t - 0.5)
    })
    const g = new THREE.LatheGeometry(profile, 10)
    if (i) g.translate((i === 1 ? -1 : 1) * (0.45 + r() * 0.25), 0, 0)
    parts.push(g)
  }
  return merge(parts)
}

function crystalGeometry(): THREE.BufferGeometry {
  const r = rng(99), parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 7; i++) {
    const h = i === 0 ? 1.7 : 0.5 + r() * 0.9
    const w = 0.07 + h * 0.07
    const g = new THREE.LatheGeometry([new THREE.Vector2(w * 0.7, 0), new THREE.Vector2(w, h * 0.72), new THREE.Vector2(0, h)], 6)
    if (i) g.rotateZ((r() - 0.5) * 1.6).rotateX((r() - 0.5) * 1.6)
    parts.push(g)
  }
  return merge(parts, true)
}

/** Glassy ice lit mostly from within. clear: see-through core and frosted root. cap: snow lies on top. */
function iceMaterial(env: Env, glow: THREE.Color, body: number, look: 'solid' | 'clear' | 'cap' = 'solid'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: body, roughness: 0.06, metalness: 0.1, transparent: look === 'clear' })
  m.customProgramCacheKey = () => 'terrain-ice-' + look
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uGlow: { value: glow }, uCave: env.cave })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTip;\nvarying float vTip;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTip = aTip;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow;\nuniform float uCave;\nvarying float vTip;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float fr = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.0);
// dark in the core, light gathering along the edges and on top faces
float up = max(dot(normal, normalize(viewMatrix[1].xyz)), 0.0);
vec3 lit = uGlow * (0.07 + 1.5 * fr + 0.25 * up * up) * mix(1.25, 1.0, uCave);
float frost = ${look === 'clear' ? 'smoothstep(0.72, 0.98, vTip)' : look === 'cap' ? 'smoothstep(-0.35, 0.45, up)' : '0.0'};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.8, 0.9), frost);
diffuseColor.a = ${look === 'clear' ? 'clamp(0.4 + 0.8 * fr + 0.6 * frost, 0.0, 1.0)' : '1.0'};
totalEmissiveRadiance += lit * (1.0 - frost) + frost * vec3(0.02, 0.05, 0.1);`)
  }
  return m
}

export interface Dressing {
  meshes: THREE.InstancedMesh[]
  /** Refill the instances from the live chunks, nearest first. */
  fill(lists: Deco[][], playerS: number): void
}

export function createDressing(env: Env): Dressing {
  const make = (g: THREE.BufferGeometry, m: THREE.Material, cap: number) => {
    const mesh = new THREE.InstancedMesh(g, m, cap)
    mesh.count = 0 // until the first fill
    mesh.frustumCulled = false // instances span the whole view anyway
    mesh.receiveShadow = false
    return mesh
  }
  const meshes = [
    make(icicleGeometry(), iceMaterial(env, new THREE.Color(0.12, 0.5, 0.65), 0x2a7890, 'clear'), 420),
    make(columnGeometry(), iceMaterial(env, new THREE.Color(0.1, 0.5, 0.65), 0x2a7890), 90),
    make(crystalGeometry(), iceMaterial(env, new THREE.Color(0.2, 0.75, 0.9), 0x3fb0c8), 120),
    make(fringeGeometry(), iceMaterial(env, new THREE.Color(0.12, 0.45, 0.6), 0x4a90a8, 'clear'), 420),
    make(blockGeometry(), iceMaterial(env, new THREE.Color(0.08, 0.3, 0.42), 0x6ba3b8, 'cap'), 120),
  ]
  const origin = new THREE.Vector3(), local = new THREE.Matrix4()
  return {
    meshes,
    fill(lists, playerS) {
      const counts = [0, 0, 0, 0, 0]
      let first = true
      for (const list of lists) {
        for (const d of list) {
          if (d.s < playerS - 70 || d.s > playerS + 300) continue
          const mesh = meshes[d.type]!
          if (counts[d.type]! >= mesh.instanceMatrix.count) continue
          if (first) {
            // nearby origin so instance matrices keep float precision far down the track
            origin.setFromMatrixPosition(d.matrix)
            for (const m of meshes) m.position.copy(origin)
            first = false
          }
          local.copy(d.matrix)
          local.elements[12]! -= origin.x
          local.elements[13]! -= origin.y
          local.elements[14]! -= origin.z
          mesh.setMatrixAt(counts[d.type]!++, local)
        }
      }
      meshes.forEach((m, i) => {
        // an empty mesh still draws one zero-sized instance: the GPU driver builds its pipeline on the title
        // screen, not in a 25 ms hitch when the first icicle comes into view
        if (!counts[i]) m.setMatrixAt(0, NOTHING)
        m.count = Math.max(counts[i]!, 1)
        m.instanceMatrix.needsUpdate = true
      })
    },
  }
}
