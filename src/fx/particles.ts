import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { fxMaterial, NOISE, OUT, PREMUL, quadGeometry, SNOW_LIGHT } from './glsl.ts'

/** powder: growing soft clump. chunk: small hard flecks. glint: additive ice sparkle. vapor: breath. gust: fast streak of blown snow. */
export const Kind = { powder: 0, chunk: 1, glint: 2, vapor: 3, gust: 4 } as const

const STRIDE = 16

/**
 * Ring buffer of particles animated entirely in the vertex shader from birth data.
 * `emit(pos, vel, size, life, kind, groundPoint, groundNormal)` then `update(time)` once per frame.
 */
export class Particles {
  readonly mesh: THREE.Mesh
  #data: Float32Array<ArrayBuffer>
  #buf: THREE.InstancedInterleavedBuffer
  #max: number
  #head = 0
  #from = 0
  #count = 0
  #time = { value: 0 }
  /** World points big powder must not hide from the camera; protect 0 lets it bury them. */
  readonly view = { uGoat: { value: new THREE.Vector3() }, uRider: { value: new THREE.Vector3() }, uProtect: { value: 1 } }

  constructor(env: Env, max: number) {
    this.#max = max
    this.#data = new Float32Array(max * STRIDE)
    this.#buf = new THREE.InstancedInterleavedBuffer(this.#data, STRIDE)
    this.#buf.setUsage(THREE.DynamicDrawUsage)
    const g = quadGeometry(max)
    ;['aPos', 'aVel', 'aInfo', 'aPlane'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.#buf, 4, i * 4)))
    const m = fxMaterial(env, { uTime: this.#time, ...this.view }, {
      ...PREMUL,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aInfo, aPlane;
        uniform float uTime, uProtect;
        uniform vec3 uGoat, uRider;
        varying vec2 vUv; varying float vA, vKind, vSeed, vGround;
        #include <fog_pars_vertex>
        /** Distance of w from the line of sight to target, a little past it. */
        float sight(vec3 w, vec3 target){
          vec3 d = target - cameraPosition;
          return distance(w, cameraPosition + d * clamp(dot(w - cameraPosition, d) / max(dot(d, d), 1e-4), 0.0, 1.12));
        }
        void main(){
          float age = uTime - aInfo.x, t = age / aInfo.y, kind = aInfo.w;
          if (age < 0.0 || t >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float drag = kind == 1.0 ? 0.8 : kind == 2.0 ? 1.6 : 2.8;
          float grav = kind == 1.0 ? 9.0 : kind == 2.0 ? 6.0 : kind == 3.0 ? -0.5 : 2.6;
          if (kind == 4.0) { drag = 0.4; grav = 1.0; }
          float e = (1.0 - exp(-drag * age)) / drag;
          vec3 p = aPos.xyz + aVel.xyz * e;
          p.y -= grav * (age - e) / drag;
          float size = aInfo.z * (kind == 1.0 || kind == 2.0 ? 1.0 - t * 0.5 : 0.45 + 2.1 * sqrt(t));
          // settle on the ground the particle was born over
          float h = dot(p, aPlane.xyz) - aPlane.w;
          p += aPlane.xyz * max(size * 0.25 - h, 0.0);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          float near = smoothstep(0.4, 2.5, -mvPosition.z);
          if (kind == 4.0) { size = aInfo.z; near = smoothstep(1.5, 5.0, -mvPosition.z); }
          size *= min(1.0, 0.22 * max(-mvPosition.z, 0.1) / max(size, 1e-4));
          vA = (1.0 - t * t) * smoothstep(0.0, 0.04, age) * near;
          vec3 w = (modelMatrix * vec4(p, 1.0)).xyz;
          if (kind == 0.0 || kind == 4.0) {
            float d = min(sight(w, uGoat), sight(w, uRider));
            vA *= 1.0 - uProtect * smoothstep(0.13, 0.24, size) * (1.0 - smoothstep(0.7, 1.1 + size, d));
          }
          if (kind == 3.0) vA *= smoothstep(0.35, 0.7, distance(w, uRider));
          vKind = kind; vSeed = aPos.w * 40.0;
          vUv = position.xy;
          vec3 vv = (modelViewMatrix * vec4(aVel.xyz * exp(-drag * age), 0.0)).xyz;
          vec2 c = position.xy;
          if (kind == 2.0) {
            vec2 d = normalize(vv.xy + vec2(1e-4, 0.0));
            c = d * position.x * (1.0 + min(length(vv.xy) * 0.25, 4.0)) + vec2(-d.y, d.x) * position.y * 0.6;
          } else if (kind == 4.0) {
            vec2 d = normalize(vv.xy - mvPosition.xy / min(mvPosition.z, -0.5) * vv.z + vec2(1e-4, 0.0));
            c = d * position.x * 2.2 + vec2(-d.y, d.x) * position.y * 0.55;
          } else {
            float an = aPos.w * 6.28 + age * (aPos.w - 0.5) * 3.0;
            c = mat2(cos(an), sin(an), -sin(an), cos(an)) * c;
          }
          mvPosition.xy += c * size;
          vGround = (dot(p, aPlane.xyz) - aPlane.w + dot(mat3(modelViewMatrix) * aPlane.xyz, vec3(c * size, 0.0))) / max(size, 0.05);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        ${NOISE}${SNOW_LIGHT}
        varying vec2 vUv; varying float vA, vKind, vSeed, vGround;
        #include <fog_pars_fragment>
        void main(){
          float d = dot(vUv, vUv);
          if (d > 1.0) discard;
          vec3 N = normalize(vec3(vUv, sqrt(1.0 - d)) * mat3(viewMatrix) + vec3(0.0, 0.35, 0.0));
          float a, add = 0.0;
          vec3 col = snowLight(N, 1.12);
          if (vKind == 1.0) { a = smoothstep(1.0, 0.45, d + (vnoise(vec3(vUv * 2.5, vSeed)) - 0.5)); }
          else if (vKind == 2.0) { a = pow(1.0 - d, 2.0); col = mix(vec3(0.6, 0.9, 1.0), sunColor, fract(vSeed)) * 2.2; add = 0.85; }
          else {
            float n = vnoise(vec3(vUv * 2.4, vSeed)) * 0.6 + vnoise(vec3(vUv * 6.5, vSeed + 9.0)) * 0.4;
            a = smoothstep(0.02, 0.45, (1.0 - d) * n * 1.6 - 0.16) * (vKind == 3.0 ? 0.28 : vKind == 4.0 ? 0.4 : 0.68);
          }
          a *= vA * smoothstep(0.0, 0.4, vGround);
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
          ${OUT}
          gl_FragColor.rgb *= a;
          gl_FragColor.a *= 1.0 - add;
        }`,
    })
    this.mesh = new THREE.Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }

  reset(origin: THREE.Vector3): void {
    this.mesh.position.copy(origin)
    this.#data.fill(0)
    this.#head = this.#from = this.#count = 0
    this.#time.value = 0
    // an explicit full range survives the partial ones added before the next render
    this.#buf.clearUpdateRanges()
    this.#buf.addUpdateRange(0, this.#data.length)
    this.#buf.needsUpdate = true
  }

  emit(pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, kind: number, ground: THREE.Vector3, n: THREE.Vector3): void {
    const d = this.#data, i = this.#head * STRIDE, o = this.mesh.position
    const x = pos.x - o.x, y = pos.y - o.y, z = pos.z - o.z
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = Math.random()
    d[i + 4] = vel.x; d[i + 5] = vel.y; d[i + 6] = vel.z
    d[i + 8] = this.#time.value; d[i + 9] = life; d[i + 10] = size; d[i + 11] = kind
    d[i + 12] = n.x; d[i + 13] = n.y; d[i + 14] = n.z
    d[i + 15] = n.x * (ground.x - o.x) + n.y * (ground.y - o.y) + n.z * (ground.z - o.z)
    this.#head = (this.#head + 1) % this.#max
    this.#count++
  }

  update(time: number): void {
    this.#time.value = time
    if (!this.#count) return
    // ranges accumulate until the renderer uploads and clears them
    if (this.#count >= this.#max) this.#buf.addUpdateRange(0, this.#data.length)
    else {
      const first = Math.min(this.#count, this.#max - this.#from)
      this.#buf.addUpdateRange(this.#from * STRIDE, first * STRIDE)
      if (this.#count > first) this.#buf.addUpdateRange(0, (this.#count - first) * STRIDE)
    }
    this.#buf.needsUpdate = true
    this.#from = this.#head
    this.#count = 0
  }
}
