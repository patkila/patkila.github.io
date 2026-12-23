import * as THREE from 'three'
import type { Env } from '../contract.ts'
import type { Track } from '../track.ts'
import { fxMaterial, NOISE, OUT, PREMUL, SNOW_LIGHT } from './glsl.ts'

const COLS = 31
const SEGMENTS = 52
const SPACING = 1.5

/**
 * A skin over the snow around the goat that carries the wall's moving shadow, sliding up from behind,
 * and snow streams running down the banks. Rows are fixed in s, so only new ones cost CPU.
 * `update(s, lead, strength)`: lead = metres the shadow reaches ahead of s.
 */
export function createSheet(env: Env, track: Track) {
  const N = SEGMENTS * COLS * 2
  const pos = new Float32Array(N * 3), data = new Float32Array(N * 3) // s, u, bank (negative = over a pit)
  const index: number[] = []
  for (let i = 0; i < SEGMENTS; i++) for (let j = 0; j < COLS - 1; j++) {
    const a = i * COLS * 2 + j, b = a + COLS
    index.push(a, a + 1, b, b, a + 1, b + 1)
  }
  const g = new THREE.BufferGeometry()
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)
  const aData = new THREE.BufferAttribute(data, 3).setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', aPos)
  g.setAttribute('aData', aData)
  g.setIndex(index)
  const uniforms = { uTime: { value: 0 }, uLead: { value: 0 }, uFrom: { value: 0 }, uStrength: { value: 0 }, uStream: { value: 1 } }
  const m = fxMaterial(env, uniforms, {
    ...PREMUL,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute vec3 aData;
      varying vec3 vData;
      #include <fog_pars_vertex>
      void main(){
        vData = aData;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      uniform float uTime, uLead, uFrom, uStrength, uStream;
      varying vec3 vData;
      #include <fog_pars_fragment>
      void main(){
        float s = vData.x, u = vData.y;
        if (vData.z < -50.0) discard;
        // billowing front edge of the shadow
        float lead = uLead + (vnoise(vec3(u * 0.13, uTime * 0.9, 1.0)) - 0.5) * 13.0 + (vnoise(vec3(u * 0.4, uTime * 1.6, s * 0.12)) - 0.5) * 6.0;
        float shade = 1.0 - smoothstep(lead - 3.0, lead + 2.0, s);
        float roll = vnoise(vec3(u * 0.22, (s - uTime * 34.0) * 0.11, uTime * 0.5));
        float a = shade * uStrength * (0.58 + 0.3 * roll);
        vec3 col = vec3(0.05, 0.1, 0.25);
        // tongues of loose snow racing down the banks, lit on top and blue underneath
        float bank = smoothstep(-2.0, 3.0, vData.z);
        vec2 q = vec2(u * 0.75 + vnoise(vec3(s * 0.07, u * 0.2, 0.0)) * 3.0, (s - uTime * 46.0) * 0.2);
        float n = vnoise(vec3(q, 3.0)) * 0.7 + vnoise(vec3(q * 2.7, 7.0)) * 0.3;
        float under = vnoise(vec3(q + vec2(0.45, 0.0), 3.0)) * 0.7 + vnoise(vec3((q + vec2(0.45, 0.0)) * 2.7, 7.0)) * 0.3;
        float reach = smoothstep(lead + 14.0, lead - 2.0, s) * min(uStrength * 1.7, 1.0) * bank * uStream;
        float body = smoothstep(0.56, 0.7, n) * reach, dark = smoothstep(0.56, 0.7, under) * reach * (1.0 - body);
        col = mix(col, vec3(0.16, 0.27, 0.5), dark);
        a = mix(a, 0.75, dark);
        col = mix(col, snowLight(vec3(0.0, 1.0, 0.0), 1.1) * 1.08, body);
        a = mix(a, 0.55 + 0.4 * vnoise(vec3(q * 9.0, 1.0)), body);
        a *= smoothstep(uFrom, uFrom + 8.0, s);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        ${OUT}
        gl_FragColor.rgb *= a;
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  const rows = new Int32Array(SEGMENTS)
  const p = new THREE.Vector3()
  let s0 = 0

  const row = (at: number, s: number) => {
    const half = Math.min(track.uMax(s), 30), floor = track.section(s).floor
    for (let j = 0; j < COLS; j++) {
      const u = (j / (COLS - 1) * 2 - 1) * half, bump = track.bump(s, u), k = (at + j) * 3
      track.surface(s, u, p, 0.14 - Math.min(bump, 0) * (bump < -1.5 ? 1 : 0)).sub(mesh.position).toArray(pos, k)
      data[k] = s - s0
      data[k + 1] = u
      data[k + 2] = bump < -1.5 ? -100 : Math.abs(u) - floor
    }
  }

  return {
    mesh,
    uniforms,
    reset(s: number, origin: THREE.Vector3): void {
      mesh.position.copy(origin)
      s0 = s
      rows.fill(-1e9)
      mesh.visible = false
    },
    update(s: number, lead: number, strength: number): void {
      mesh.visible = strength > 0.01
      if (!mesh.visible) return
      uniforms.uLead.value = s - s0 + lead
      uniforms.uFrom.value = s - s0 - 16
      uniforms.uStrength.value = strength
      const first = Math.floor((s - 16) / SPACING)
      // a fresh sheet (restart, or first use) fills over a few frames
      let budget = 4
      for (let i = first; i < first + SEGMENTS && budget; i++) {
        const slot = ((i % SEGMENTS) + SEGMENTS) % SEGMENTS
        if (rows[slot] === i) continue
        rows[slot] = i
        const at = slot * COLS * 2
        row(at, i * SPACING)
        row(at + COLS, (i + 1) * SPACING)
        for (const a of [aPos, aData]) {
          a.addUpdateRange(at * 3, COLS * 6)
          a.needsUpdate = true
        }
        budget--
      }
    },
  }
}
