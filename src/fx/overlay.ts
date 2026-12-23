import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { fxMaterial, NOISE, OUT, PREMUL, SNOW_LIGHT } from './glsl.ts'

/** Screen-space snow: mist creeping in from the edges as the avalanche nears, whiteout when it buries you. */
export function createOverlay(env: Env) {
  const uniforms = { uTime: { value: 0 }, uEdge: { value: 0 }, uBury: { value: 0 }, uAspect: { value: 1.6 }, uFlow: { value: 0 }, uGust: { value: 0 } }
  const m = fxMaterial(env, uniforms, {
    ...PREMUL,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){ vUv = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      uniform float uTime, uEdge, uBury, uAspect, uFlow, uGust;
      varying vec2 vUv;
      void main(){
        vec2 p = vec2(vUv.x * uAspect, vUv.y);
        float r = length(vUv * vec2(0.8, 0.9));
        vec2 w = p * (1.0 - 0.12 * fract(uTime * 0.5)) + vec2(uTime * 1.7, uTime * 0.6); // blown across the lens
        float n = vnoise(vec3(w * 2.2, uTime * 0.7)) * 0.55 + vnoise(vec3(w * 6.0, uTime * 1.3)) * 0.3 + vnoise(vec3(w * 17.0, uTime * 2.0)) * 0.15;
        float edge = smoothstep(0.55, 1.35, r + (n - 0.5) * 0.9) * uEdge;
        float bury = smoothstep(0.0, 0.35, uBury * 1.5 + (n - 0.5) * 0.9 * (1.0 - uBury) - (1.0 - r) * 0.2 * (1.0 - uBury)) * min(uBury * 4.0, 1.0);
        // gusts overtaking: streaks of powder sweeping inward from the frame edges, low and at the sides
        float ang = atan(vUv.y, vUv.x * uAspect);
        float streak = vnoise(vec3(ang * 9.0, r * 2.2 + uTime * 5.5, uTime * 0.6)) * 0.65 + vnoise(vec3(ang * 23.0, r * 4.0 + uTime * 9.0, 2.0)) * 0.35;
        float gust = smoothstep(0.52, 0.8, streak) * smoothstep(0.62, 1.15, r) * (1.0 - smoothstep(0.35, 0.9, vUv.y)) * uGust;
        float a = clamp(max(max(edge * 0.6, gust * 0.8), bury), 0.0, 0.97);
        if (a < 0.003) discard;
        vec3 N = normalize(vec3((n - 0.5) * 1.6, vnoise(vec3(w * 3.0, 5.0)) - 0.1, 0.4));
        vec3 col = snowLight(N, 0.55 + n * 0.45);
        if (bury > 0.0) {
          // inside the slide: clumps and grit tumbling over the lens
          mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
          vec2 q = p + vec2(sin(uTime * 0.7 + p.y * 2.0), -uTime * 1.4) * 0.35;
          float clump = vnoise(vec3(q * 3.5, uTime * 0.8)) * 0.55 + vnoise(vec3(turn * q * 8.0, uTime * 1.6)) * 0.3
            + vnoise(vec3(turn * turn * q * 21.0, uTime * 2.4)) * 0.15;
          // round grit of varied size in two rotated layers, gone once the slide settles
          float fleck = 0.0;
          vec2 g = turn * p * 7.0 + vec2(uTime * 2.0, -uTime * 6.0);
          for (int i = 0; i < 2; i++) {
            vec2 cell = floor(g);
            float h = hash13(vec3(cell, 3.0));
            vec2 at = fract(g) - 0.15 - 0.7 * vec2(hash13(vec3(cell, 7.0)), hash13(vec3(cell, 11.0)));
            fleck += smoothstep(0.15, 0.02, length(at) / (0.3 + h * h)) * step(0.7, h);
            g = turn * g * 1.9 + 17.3;
          }
          fleck *= uFlow;
          col = mix(col, col * (0.82 + clump * 0.5) + fleck * 0.3, bury);
        }
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb *= a;
      }`,
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 1000
  return { mesh, uniforms }
}
