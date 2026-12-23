import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { skinned, type Rig } from './skeleton.ts'

/**
 * Fur: shells (instanced copies of a skin pushed out along normal + comb direction) and hair cards.
 * All fur materials share `FurUniforms`; the pose code writes them each frame.
 */
export interface FurUniforms {
  uTime: { value: number }
  uLag: { value: THREE.Vector3 } // goat space; displaces hair tips, scaled by hair length
  uRipple: { value: number } // 0..1 wind flutter
  uSnow: { value: number } // 0..1 snow caught in the coat
  uLegSnow: { value: number } // 0..1 snow clumped on the lower legs
  uCave: { value: number } // env.cave: the warm rim is turned down in there
  uSunDir: { value: THREE.Vector3 }
  uSunColor: { value: THREE.Color }
}

export const furUniforms = (env: Env): FurUniforms => ({
  uTime: env.time, uLag: { value: new THREE.Vector3(0, -0.25, 0) }, uRipple: { value: 0 }, uSnow: { value: 0 }, uLegSnow: { value: 0 }, uCave: env.cave,
  uSunDir: env.sunDir, uSunColor: env.sunColor,
})

type Kind = 'skin' | 'shell' | 'card'

const VERT_PARS = /* glsl */ `
attribute float aFur;
attribute vec3 aFlow;
uniform float uTime, uRipple;
uniform vec3 uLag;
varying vec3 vBind, vBindN, vStrand;
varying float vH, vFur;
#ifdef SHELL
uniform float uShells;
#endif
#ifdef CARD
attribute vec3 aCard; // t along the lock, v across -1..1, random
varying vec3 vCard;
#endif
`
const VERT_MAIN = /* glsl */ `
vBind = position;
vBindN = normal;
vFur = aFur;
vec3 flowS = aFlow;
#ifdef USE_SKINNING
  flowS = (skinMatrix * vec4(aFlow, 0.0)).xyz;
#endif
#ifdef SHELL
  vH = (float(gl_InstanceID) + 1.0) / uShells;
#endif
#ifdef CARD
  vCard = aCard;
  vH = aCard.x;
#endif
#ifdef SKIN
  vH = 0.0;
#endif
vec3 hairN = normalize(objectNormal);
vStrand = normalize(normalMatrix * normalize(hairN * 0.4 + flowS));
`
/** Applied after skinning, so the wind and lag act in goat space. */
const VERT_GROW = /* glsl */ `
{
  float bend = vH * vH * aFur;
  float flutter = sin(dot(position, vec3(17.0, 23.0, 13.0)) - uTime * 21.0) * sin(dot(position, vec3(-11.0, 7.0, 19.0)) - uTime * 13.0);
  vec3 wave = (hairN * 0.55 + vec3(flutter * 0.3, flutter * 0.5, 0.35)) * flutter * uRipple * 0.42;
#ifdef SHELL
  // hair lies along the comb direction and lifts as it grows
  transformed += (hairN * (vH * 0.62) + flowS * (vH * vH * 0.62)) * aFur;
  transformed += (uLag + wave) * bend;
#endif
#ifdef CARD
  transformed += (uLag * 0.9 + wave * 1.5) * bend * 1.5;
#endif
}
`
const FRAG_PARS = /* glsl */ `
uniform float uSnow, uLegSnow, uCave;
uniform vec3 uSunDir, uSunColor;
varying vec3 vBind, vBindN, vStrand;
varying float vH, vFur;
#ifdef CARD
varying vec3 vCard;
#endif
vec4 furHash(vec3 c) {
  vec4 p = fract(vec4(c.xyzx) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p += dot(p, p.wzxy + 33.33);
  return fract((p.xxyz + p.yzzw) * p.zywx);
}
float furNoise(vec3 c) {
  vec3 i = floor(c), f = fract(c);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(furHash(i).x, furHash(i + vec3(1, 0, 0)).x, f.x), mix(furHash(i + vec3(0, 1, 0)).x, furHash(i + vec3(1, 1, 0)).x, f.x), f.y),
    mix(mix(furHash(i + vec3(0, 0, 1)).x, furHash(i + vec3(1, 0, 1)).x, f.x), mix(furHash(i + vec3(0, 1, 1)).x, furHash(i + 1.0).x, f.x), f.y), f.z);
}
`
/**
 * Strand coverage and colour. The coat is cells of 7 mm strands in 4 cm clumps and 12 cm locks; the face is
 * short strokes along the skull. Coverage is one pixel wide at the edge (alpha to coverage) and turns into
 * the average of the strands once they are smaller than a pixel, so the outline neither glitters nor stipples.
 */
const FRAG_COLOR = /* glsl */ `
float cov = 1.0, tip = 0.0;
#ifdef FINE
  // strokes follow the bone: skull and muzzle run down and forward, ears run sideways
  vec3 boneAxis = abs(vBind.x) > 0.12 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, -0.53, -0.848);
  vec3 across = normalize(cross(boneAxis, vec3(0.0, 0.848, -0.53)));
  vec3 hairP = vec3(dot(vBind, across), dot(vBind, cross(boneAxis, across)), dot(vBind, boneAxis));
  vec3 furP = hairP * vec3(460.0, 460.0, 105.0); // 2 mm wide, 9 mm long
  float fineSize = length(fwidth(furP.xy));
  float stroke = mix(furNoise(furP) * 0.65 + furNoise(furP * vec3(0.45, 0.45, 0.6) + 11.0) * 0.35, 0.5, smoothstep(0.55, 1.3, fineSize));
  vec4 rnd = vec4(0.5);
#else
  vec3 furP = vBind * vec3(160.0, 100.0, 122.0); // cells stretched along the way hair falls
  float footprint = length(fwidth(furP));
  float far = smoothstep(0.55, 1.35, footprint);
  vec4 rnd = furHash(floor(furP));
#endif
vec3 clumpP = vBind * vec3(30.0, 22.0, 26.0);
vec4 clump = furHash(floor(clumpP + (rnd.xyz - 0.5) * 0.7));
vec4 lock = furHash(floor(vBind * 8.5 + (clump.xyz - 0.5) * 0.9) + 17.0);
#ifdef SHELL
{
  if (vFur < 0.0025) discard;
#ifdef FINE
  tip = vH;
  float cut = mix(0.12, 0.72, vH);
  cov = clamp((stroke - cut) / max(fwidth(stroke), 0.04) + 0.5, 0.0, 1.0);
  cov = mix(cov, 1.0 - smoothstep(0.25, 1.0, vH), smoothstep(0.55, 1.3, fineSize));
#else
  float body = (0.66 + 0.34 * clump.w) * (0.82 + 0.18 * lock.w);
  float reach = (0.42 + 0.58 * rnd.w) * body;
  tip = clamp(vH / reach, 0.0, 1.0);
  vec3 n = normalize(vBindN);
  vec3 q = fract(furP) - 0.5 - (rnd.xyz - 0.5) * 0.5;
  // strands lean into their clump centre as they grow
  q += (fract(clumpP) - 0.5) * tip * tip * 0.55;
  q -= n * dot(q, n);
  float radius = mix(0.68, 0.24, tip * tip);
  float near = clamp((radius - length(q)) / max(footprint * 0.7, 0.05) + 0.5, 0.0, 1.0) * step(vH, reach);
  float soft = clamp((0.72 * body - vH) * 2.6 + 0.5, 0.0, 1.0);
  cov = mix(near, soft, far);
  rnd = mix(rnd, vec4(0.5), far);
  tip = mix(tip, clamp(vH / (0.72 * body), 0.0, 1.0), far);
#endif
}
#endif
#ifdef CARD
{
  float lane = (vCard.y * 0.5 + 0.5) * 3.0 + sin(vCard.x * 5.0 + vCard.z * 40.0) * 0.25;
  vec4 h = furHash(vec3(floor(lane), floor(vCard.z * 977.0), 5.0));
  float len = 0.5 + 0.5 * h.x;
  tip = clamp(vCard.x / len, 0.0, 1.0);
  float half_ = 0.48 * (1.0 - tip * 0.85);
  float w = max(fwidth((vCard.y * 0.5 + 0.5) * 3.0), 0.02);
  // never thinner than 1.2 px while a lock is still wide enough to show three hairs
  cov = clamp((max(half_, min(w * 0.6, 0.4)) - abs(fract(lane) - 0.5)) / w + 0.5, 0.0, 1.0);
  cov = mix(cov, min(half_ * 2.0, 1.0), smoothstep(0.45, 1.1, w));
  cov *= clamp((len - vCard.x) / max(fwidth(vCard.x), 0.06) + 0.5, 0.0, 1.0);
  rnd = mix(h, vec4(0.5), smoothstep(0.35, 1.0, w));
}
#endif
#ifndef SKIN
  if (cov < ALPHA_CUT) discard;
  diffuseColor.a = cov;
#endif
{
  float shade = 1.0;
#ifdef SKIN
  // under-fur: darker the longer the coat; bare nose and lips keep their colour
  shade = mix(1.0, 0.62, smoothstep(0.001, 0.02, vFur));
#ifdef FINE
  shade *= 1.0 + (stroke - 0.5) * 0.42 * smoothstep(0.0, 0.002, vFur);
#endif
#else
  shade = mix(0.46, 1.16, smoothstep(0.0, 1.0, mix(vH, tip, 0.4)));
  shade *= 0.84 + 0.32 * rnd.y;
  shade *= 0.9 + 0.2 * clump.y;
#ifdef FINE
  shade = mix(0.78, 1.1, vH) * (1.0 + (stroke - 0.5) * 0.3);
#endif
#endif
  diffuseColor.rgb *= shade * (0.9 + 0.2 * lock.y);
#ifndef SKIN
  // sun-bleached tips
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.24, 1.05) + 0.015, smoothstep(0.55, 1.0, tip) * rnd.z);
#endif
  float up = smoothstep(-0.1, 0.8, vBindN.y);
  float snow = step(1.0 - uSnow * (0.04 + 0.34 * up), furHash(floor(vBind * 55.0)).x * 0.65 + rnd.x * 0.35) * smoothstep(0.35, 0.7, vH) * smoothstep(0.008, 0.035, vFur);
  // snow balled up round the fetlocks and thinning up the cannon bones
  float wade = uLegSnow * (1.0 - smoothstep(0.06, 0.5, vBind.y)) * step(0.05, vBind.y);
  snow = max(snow, smoothstep(0.0, 0.2, wade * 0.8 - furNoise(vBind * 85.0 + vH * 0.7)) * 0.75);
#ifdef FINE
  // caked on the upturned face after the avalanche
  snow = max(snow, smoothstep(0.0, 0.1, smoothstep(0.85, 1.0, uSnow) * up * 0.44 - furNoise(vBind * 38.0)));
#endif
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.88, 0.96), snow * 0.92);
}
`
/** Kajiya-Kay sheen along the hair plus a warm back-light on the fringe. */
const FRAG_SHEEN = /* glsl */ `
#ifndef SKIN
{
  vec3 V = normalize(vViewPosition);
  vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  vec3 T = normalize(vStrand);
  vec3 N = normalize(normal);
  float sunlit = getShadowMask();
  float wrap = smoothstep(-0.45, 0.45, dot(N, L));
  float th = dot(T, normalize(L + V));
  float sheen = pow(max(0.0, 1.0 - th * th), 24.0);
  float th2 = dot(normalize(T + N * 0.25), normalize(L + V));
  float sheen2 = pow(max(0.0, 1.0 - th2 * th2), 7.0);
  outgoingLight += uSunColor * (sheen * 0.07 + sheen2 * 0.09 * diffuseColor.rgb * 3.0) * wrap * sunlit * vH;
  float edge = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.2);
  float back = 0.3 + 0.7 * pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 1.5);
  outgoingLight += uSunColor * (diffuseColor.rgb * 1.7 + 0.02) * edge * back * smoothstep(0.15, 1.0, vH) * (0.3 + 0.7 * sunlit) * 0.7 * (1.0 - 0.4 * uCave);
}
#endif
`

/** `fine` is the short face hair; `a2c` needs an MSAA target and is off on low quality. */
export function furMaterial(kind: Kind, u: FurUniforms, o: { shells?: number; fine?: boolean; a2c?: boolean } = {}): THREE.MeshStandardMaterial {
  const { shells = 1, fine = false, a2c = true } = o
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.55,
    side: kind === 'card' ? THREE.DoubleSide : THREE.FrontSide,
    alphaToCoverage: a2c && kind !== 'skin',
  })
  Object.assign(m, { blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })
  m.defines = { ...m.defines, [kind.toUpperCase()]: '', ALPHA_CUT: a2c ? '0.12' : '0.45', ...(fine && { FINE: '' }) }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uShells: { value: shells } })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${VERT_GROW}`)
      .replace('#include <begin_vertex>', `${VERT_MAIN}\n#include <begin_vertex>`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
      // hair cards are lit like the skin they grow from, not by their own facing
      .replace('#include <normal_fragment_begin>', kind === 'card' ? 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>')
      .replace('#include <opaque_fragment>', `${FRAG_SHEEN}\n#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => `fur-${kind}-${fine}-${a2c}`
  return m
}

/**
 * For every fur mesh. Alpha only picks MSAA samples: drawing straight to the canvas it must also be kept
 * out of the buffer, or the page shows through the fur. Offscreen that blend is pure cost, so it is off.
 */
export function guardCanvas(mesh: THREE.Mesh): void {
  mesh.onBeforeRender = (renderer, _scene, _camera, _geometry, material) => {
    material.blending = renderer.getRenderTarget() ? THREE.NormalBlending : THREE.CustomBlending
  }
}

/** The same vertex buffers drawn `count` times; the shader offsets instance i to shell i. */
export function shellMesh(rig: Rig, geo: THREE.BufferGeometry, u: FurUniforms, count: number, fine: boolean, a2c: boolean): THREE.SkinnedMesh {
  const g = new THREE.InstancedBufferGeometry()
  for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, a)
  g.setIndex(geo.index)
  g.instanceCount = count
  const mesh = skinned(rig, g, furMaterial('shell', u, { shells: count, fine, a2c }))
  mesh.receiveShadow = true
  guardCanvas(mesh)
  return mesh
}
