import * as THREE from 'three'
import type { Track } from '../track.ts'
import { lerp } from '../util/math.ts'

export const COLS = 33
export const ROWS = 64
export const SPACING = 3 // metres of s per row

/** GLSL: trackAt(s, k, h) is the world-minus-origin point h metres above the surface, k = -1..1 across. */
export const GRID_GLSL = /* glsl */ `
uniform highp sampler2D uPos, uNor;
struct Spot { vec3 p; vec3 n; float H; float cave; };
Spot trackAt(float s, float k){
  float fr = s / ${SPACING.toFixed(1)}, i = floor(fr), t = fr - i;
  float fc = (clamp(k, -1.0, 1.0) * 0.5 + 0.5) * ${(COLS - 1).toFixed(1)}, j = min(floor(fc), ${(COLS - 2).toFixed(1)}), w = fc - j;
  int r0 = int(mod(i, ${ROWS.toFixed(1)})), r1 = int(mod(i + 1.0, ${ROWS.toFixed(1)})), c = int(j);
  vec4 p = mix(mix(texelFetch(uPos, ivec2(c, r0), 0), texelFetch(uPos, ivec2(c+1, r0), 0), w),
               mix(texelFetch(uPos, ivec2(c, r1), 0), texelFetch(uPos, ivec2(c+1, r1), 0), w), t);
  vec4 n = mix(mix(texelFetch(uNor, ivec2(c, r0), 0), texelFetch(uNor, ivec2(c+1, r0), 0), w),
               mix(texelFetch(uNor, ivec2(c, r1), 0), texelFetch(uNor, ivec2(c+1, r1), 0), w), t);
  return Spot(p.xyz, normalize(n.xyz), p.w, n.w);
}
`

/**
 * The track cross-sections around the avalanche as two float textures, so everything that moves with it
 * is animated on the GPU. Call `update(front)` each frame; only rows that scroll into view are computed.
 */
export class TrackGrid {
  readonly origin = new THREE.Vector3()
  readonly uniforms: { uPos: THREE.IUniform<THREE.DataTexture>; uNor: THREE.IUniform<THREE.DataTexture> }
  #pos = new Float32Array(COLS * ROWS * 4)
  #nor = new Float32Array(COLS * ROWS * 4)
  #rows = new Int32Array(ROWS)
  #track: Track
  #p = new THREE.Vector3()
  #n = new THREE.Vector3()
  #sec = { floor: 0, R: 0, a: 0, h: 0 }
  #frame = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }

  constructor(track: Track) {
    this.#track = track
    const tex = (data: Float32Array<ArrayBuffer>) => new THREE.DataTexture(data, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType)
    this.uniforms = { uPos: { value: tex(this.#pos) }, uNor: { value: tex(this.#nor) } }
  }

  reset(front: number): void {
    this.#track.frame(front, this.#frame)
    this.origin.copy(this.#frame.pos)
    this.#rows.fill(-1e9)
    this.update(front)
  }

  /** Keeps rows for front-130 .. front+55 current. */
  update(front: number): void {
    const first = Math.floor((front - 130) / SPACING)
    let dirty = false
    for (let i = first; i < first + 62; i++) {
      const slot = ((i % ROWS) + ROWS) % ROWS
      if (this.#rows[slot] === i) continue
      this.#rows[slot] = i
      this.#row(i * SPACING, slot)
      dirty = true
    }
    if (dirty) {
      this.uniforms.uPos.value.needsUpdate = true
      this.uniforms.uNor.value.needsUpdate = true
    }
  }

  #row(s: number, slot: number): void {
    const t = this.#track, sec = t.section(s, this.#sec), f = this.#frame
    t.frame(s, f)
    const uMax = t.uMax(s), cave = t.cave(s)
    const half = Math.min(uMax, sec.floor + sec.R * sec.a + 20)
    // as tall as the valley, except inside a tube, whose roof bounds it
    const H = lerp(Math.min(30, Math.max(19, sec.R * 1.15)), sec.R * 1.05, cave)
    for (let j = 0; j < COLS; j++) {
      const u = (j / (COLS - 1) * 2 - 1) * half
      // the flow bridges pits instead of dropping into them
      t.surface(s, u, this.#p, -Math.min(t.bump(s, u), 0)).sub(this.origin)
      const th = Math.sign(u) * Math.min(Math.max((Math.abs(u) - sec.floor) / sec.R, 0), sec.a)
      this.#n.copy(f.up).multiplyScalar(Math.cos(th)).addScaledVector(f.right, -Math.sin(th))
      const k = (slot * COLS + j) * 4
      this.#p.toArray(this.#pos, k)
      this.#n.toArray(this.#nor, k)
      this.#pos[k + 3] = H
      this.#nor[k + 3] = cave
    }
  }
}
