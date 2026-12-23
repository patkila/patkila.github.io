import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { fxMaterial, OUT, PREMUL, quadGeometry, SNOW_LIGHT } from './glsl.ts'

const BOX = 36

/**
 * Snowfall in a box that wraps around the camera. At speed the flakes stretch into streaks;
 * in caves they thin out into glittering ice dust.
 */
export function createAmbient(env: Env, count: number) {
  const g = quadGeometry(count), a = new Float32Array(count * 4)
  for (let i = 0; i < a.length; i++) a[i] = Math.random()
  g.setAttribute('aRand', new THREE.InstancedBufferAttribute(a, 4))
  const uniforms = {
    uTime: { value: 0 }, uCave: { value: 0 }, uRush: { value: 0 },
    uCamVel: { value: new THREE.Vector3() }, uDrift: { value: new THREE.Vector3() }, wind: env.wind,
  }
  const m = fxMaterial(env, uniforms, {
    ...PREMUL,
    vertexShader: /* glsl */ `
      attribute vec4 aRand;
      uniform float uTime, uCave, uRush; uniform vec3 uCamVel, uDrift, wind;
      varying vec2 vUv; varying float vA, vSpark;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = aRand.xyz * ${BOX}.0 + uDrift;
        p += vec3(sin(uTime * 0.8 + aRand.w * 30.0), 0.0, cos(uTime * 0.6 + aRand.w * 17.0)) * 0.6;
        p = cameraPosition + mod(p - cameraPosition, ${BOX}.0) - ${BOX / 2}.0;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        float z = -mvPosition.z;
        float size = 0.012 + aRand.w * aRand.w * 0.028;
        vec3 rel = (viewMatrix * vec4(wind * (1.0 - uCave) - vec3(0.0, 1.2, 0.0) - uCamVel, 0.0)).xyz;
        // screen-space direction of the flake's motion, perspective included
        vec2 flow = (rel.xy - mvPosition.xy / min(mvPosition.z, -0.5) * rel.z) * 0.014 * uRush;
        float len = min(length(flow), 0.65);
        vec2 d = normalize(flow + vec2(1e-5, 0.0));
        mvPosition.xy += d * position.x * (size + len) + vec2(-d.y, d.x) * position.y * size;
        vUv = position.xy;
        float keep = step(uCave * 0.65, fract(aRand.w * 7.3));
        vSpark = uCave * pow(max(sin(uTime * 4.0 + aRand.x * 90.0), 0.0), 8.0);
        vA = keep * smoothstep(1.2, 3.5, z) * (1.0 - smoothstep(13.0, 18.0, z)) * mix(0.85, 0.22 + 0.4 * uRush, clamp(len * 2.0, 0.0, 1.0));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${SNOW_LIGHT}
      uniform float uCave;
      varying vec2 vUv; varying float vA, vSpark;
      #include <fog_pars_fragment>
      void main(){
        float a = smoothstep(1.0, 0.2, dot(vUv, vUv)) * vA;
        if (a < 0.004) discard;
        vec3 col = mix(snowLight(vec3(0.0, 1.0, 0.0), 1.0) * 1.15, vec3(0.45, 0.85, 1.0) * (0.6 + vSpark * 3.0), uCave);
        gl_FragColor = vec4(col, a);
        ${OUT}
        gl_FragColor.rgb *= a;
        gl_FragColor.a *= 1.0 - uCave * 0.8;
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  return { mesh, uniforms }
}
