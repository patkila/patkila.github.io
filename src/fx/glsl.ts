import * as THREE from 'three'
import type { Env } from '../contract.ts'

/** Value noise shared by all fx shaders. */
export const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.3183099 + vec3(0.11,0.27,0.43)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z);
}
`

/** Sun and sky lighting of snow, shared so particles and the avalanche match. */
export const SNOW_LIGHT = /* glsl */ `
uniform vec3 sunDir, sunColor, skyColor;
vec3 snowLight(vec3 n, float occl){
  float sun = pow(clamp((dot(n, sunDir) + 0.25) / 1.25, 0.0, 1.0), 1.7);
  vec3 amb = skyColor * (0.64 + 0.3 * n.y);
  return (amb * mix(0.48, 1.0, occl) + sunColor * sun * 0.95 * occl) * vec3(0.95, 0.965, 1.0);
}
`

export const OUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
`

type Params = THREE.ShaderMaterialParameters

/** ShaderMaterial that follows scene fog and takes the shared env light uniforms. */
export function fxMaterial(env: Env, uniforms: Record<string, THREE.IUniform>, p: Params): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ ...p, fog: true })
  m.uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    sunDir: env.sunDir, sunColor: env.sunColor, skyColor: env.skyColor,
    ...uniforms,
  }
  return m
}

/** Premultiplied blending: output rgb*a, and alpha 0 to add light instead of covering. */
export const PREMUL = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const

export function quadGeometry(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.instanceCount = count
  return g
}
