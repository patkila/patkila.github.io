import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { rng } from '../util/math.ts'

/**
 * One patched MeshStandardMaterial for every solid prop (surface ids from geo.ts pick the
 * procedural detail) and one alpha-tested atlas material for the spruces. Instanced attribute
 * aExtra = (tint rgb, time the tree was brushed).
 */
const VERT_HEAD = /* glsl */ `
attribute float aMat;
attribute float aArm;
attribute vec4 aExtra;
uniform float uTime;
varying float vMat;
varying vec3 vObj;
varying vec3 vUpN;
varying vec3 vTint;
`

/**
 * Screen-door fade so that no prop hides the action: anything near the camera, or near the line from the camera
 * to either target (world space), thins out. Set the targets once per frame; cameraPosition is whichever camera
 * renders, so the mirror works too. Shadows use the depth material and are not touched.
 */
export const fadeTargets = { uFadeA: { value: new THREE.Vector3() }, uFadeB: { value: new THREE.Vector3() } }

// The threshold depends only on the pixel, so stacked needle cards do not add back up to a solid tree.
const FADE_PARS = /* glsl */ `
uniform vec3 uFadeA;
uniform vec3 uFadeB;
varying vec3 vFadeRel;
float fadeLine(vec3 target) {
  float len = max(length(target), 1e-3);
  vec3 dir = target / len;
  float h = dot(vFadeRel, dir);
  float off = length(vFadeRel - dir * clamp(h, 0.0, len));
  // what stands behind the target hides nothing
  return max(smoothstep(1.5, 2.3, off), smoothstep(len - 0.3, len + 0.5, h));
}
void fade(float least) {
  // almost every fragment is well beyond the rider: leave early, the forest has a lot of overdraw
  vec3 ta = uFadeA - cameraPosition, tb = uFadeB - cameraPosition;
  if (dot(vFadeRel, vFadeRel) > 2.25 * max(dot(ta, ta), dot(tb, tb)) + 16.0) return;
  float a = min(smoothstep(3.0, 3.8, length(vFadeRel)), min(fadeLine(ta), fadeLine(tb)));
  if (mix(least, 1.0, a) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
}
`

/** Adds the fade to a patched material; `least` is the GLSL opacity that stays. */
function addFade(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, least: string): void {
  Object.assign(shader.uniforms, fadeTargets)
  shader.vertexShader = 'varying vec3 vFadeRel;\n' + shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
#include <project_vertex>
vec4 fadeW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
fadeW = instanceMatrix * fadeW;
#endif
vFadeRel = (modelMatrix * fadeW).xyz - cameraPosition;`)
  shader.fragmentShader = FADE_PARS + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nfade(${least});`)
}

const NOISE = /* glsl */ `
float pHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pHash(i), pHash(i + vec3(1,0,0)), f.x), mix(pHash(i + vec3(0,1,0)), pHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pHash(i + vec3(0,0,1)), pHash(i + vec3(1,0,1)), f.x), mix(pHash(i + vec3(0,1,1)), pHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float pFbm(vec3 p) { return 0.55 * pNoise(p) + 0.3 * pNoise(p * 2.7) + 0.15 * pNoise(p * 7.1); }
`

const FRAG_COLOR = /* glsl */ `
float pm = floor(vMat + 0.5);
float pn = pFbm(vObj * 7.0);
float pRough = 0.8;
float pHeight = 0.0;
vec3 pGlow = vec3(0.0);
float snowTop = 0.0;
if (pm == 0.0) {
  diffuseColor.rgb *= 0.93 + 0.1 * pn; pHeight = pFbm(vObj * 11.0) * 0.012; pRough = 0.62;
  pGlow = vec3(step(0.985, pNoise(vObj * 90.0))) * 0.35;
} else if (pm == 1.0) {
  float strata = pNoise(vec3(vObj.x * 2.0, vObj.y * 11.0 + pn * 3.0, vObj.z * 2.0));
  diffuseColor.rgb *= 0.55 + 0.6 * pn + 0.25 * strata;
  float lichen = smoothstep(0.6, 0.68, pFbm(vObj * 3.3 + 7.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, pNoise(vObj * 1.7) > 0.5 ? vec3(0.23, 0.26, 0.08) : vec3(0.42, 0.22, 0.05), lichen * smoothstep(0.35, 0.7, pNoise(vObj * 25.0)));
  pHeight = pn * 0.05; snowTop = smoothstep(0.42, 0.62, vUpN.y + (pn - 0.5) * 0.7);
} else if (pm == 2.0) {
  float grain = pNoise(vec3(vObj.x * 3.0, vObj.y * 34.0, vObj.z * 34.0)) * 0.5 + pNoise(vec3(vObj.x * 34.0, vObj.y * 3.0, vObj.z * 34.0)) * 0.5;
  diffuseColor.rgb *= 0.55 + 0.9 * grain; pHeight = grain * 0.012;
  snowTop = smoothstep(0.75, 0.92, vUpN.y + (pn - 0.5) * 0.4);
} else if (pm == 3.0 || pm == 9.0) {
  if (pm == 9.0) diffuseColor.rgb *= vTint;
  diffuseColor.rgb *= 0.88 + 0.24 * pNoise(vObj * 30.0); pRough = 0.65; pHeight = pFbm(vObj * 9.0) * 0.012;
} else if (pm == 4.0) {
  float straw = pNoise(vec3(vObj.x * 9.0, vObj.y * 60.0, vObj.z * 60.0));
  diffuseColor.rgb *= 0.5 + straw + 0.2 * pn; pHeight = straw * 0.025;
  snowTop = smoothstep(0.82, 0.97, vUpN.y + (pn - 0.5) * 0.5);
} else if (pm == 5.0) {
  float crack = 1.0 - smoothstep(0.0, 0.05, abs(pNoise(vObj * 3.0) - 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.97, 1.0), crack * 0.7 + pn * 0.2); pRough = 0.08; pHeight = pn * 0.02;
  pGlow = diffuseColor.rgb * (0.18 + 0.9 * pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.0));
} else if (pm == 6.0) {
  pGlow = diffuseColor.rgb * (1.4 + 0.9 * pNoise(vObj * 3.0)); diffuseColor.rgb *= 0.15; pRough = 0.15;
} else if (pm == 7.0) {
  float patchy = smoothstep(0.49, 0.53, pFbm(vObj * 2.1 + 3.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.76, 0.68), patchy) * (0.85 + 0.3 * pNoise(vObj * vec3(60.0, 22.0, 60.0)));
  pHeight = pNoise(vObj * 45.0) * 0.008;
} else if (pm == 8.0) {
  vec3 q = vObj * vec3(2.6, 4.2, 2.6); q.xz += 0.5 * floor(q.y);
  vec3 f = abs(fract(q) - 0.5);
  float mortar = smoothstep(0.4, 0.47, max(f.y, min(f.x, f.z) < 0.02 ? 0.0 : max(f.x * step(f.z, f.x), f.z * step(f.x, f.z))));
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.6 + 0.8 * pHash(floor(q))), vec3(0.45, 0.43, 0.4), mortar) * (0.8 + 0.4 * pn);
  pHeight = (1.0 - mortar) * 0.03 + pn * 0.02;
} else if (pm == 10.0) {
  pRough = 0.35;
}
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.97), snowTop);
pRough = mix(pRough, 0.6, snowTop);
pHeight *= 1.0 - snowTop * 0.7;
`

/** Bump from a height in object space, using screen-space derivatives. */
const FRAG_BUMP = /* glsl */ `
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(pHeight) * r1 + dFdy(pHeight) * r2);
  normal = normalize(abs(det) * normal - grad);
}
`

/** Vertex code shared by both materials: waving arms, wind, brush shake, world-up normal. */
function vertex(shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, env: Env, extra: string): void {
  shader.uniforms['uTime'] = env.time
  shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
#include <begin_vertex>
vMat = aMat; vObj = position; vTint = aExtra.rgb;
mat4 pInst = mat4(1.0);
#ifdef USE_INSTANCING
pInst = instanceMatrix;
#endif
vUpN = normalize(mat3(modelMatrix) * mat3(pInst) * objectNormal);
float phase = dot(pInst[3].xyz, vec3(0.7, 0.3, 0.5));
${extra}
`)
}

/** `fade: false` is for flying debris, which has to stay readable right in front of the camera. */
export function propMaterial(env: Env, fade = true): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 })
  m.onBeforeCompile = (shader) => {
    vertex(shader, env, /* glsl */ `
if (aArm != 0.0) {
  float a = sin(uTime * 4.0 + phase + aArm * 1.3) * 0.6 - 0.15;
  vec3 pivot = vec3(0.0, 1.32, 0.0);
  vec3 d = transformed - pivot;
  transformed = pivot + vec3(d.x, cos(a) * d.y - sin(a) * d.z, sin(a) * d.y + cos(a) * d.z);
}`)
    shader.fragmentShader = 'varying float vMat;\nvarying vec3 vObj;\nvarying vec3 vUpN;\nvarying vec3 vTint;\n' + NOISE +
      shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pRough;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_BUMP)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pGlow;')
    if (fade) addFade(shader, '0.12')
  }
  // three caches programs by the source of onBeforeCompile, which is the same for both values
  m.customProgramCacheKey = () => `prop-${fade}`
  return m
}

/** Spruce foliage, bark and snow pads from one atlas, swaying in the wind and shaking when brushed. */
export function treeMaterial(env: Env): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: needleAtlas(), alphaTest: 0.34, side: THREE.DoubleSide, vertexColors: true, roughness: 0.82,
  })
  m.onBeforeCompile = (shader) => {
    vertex(shader, env, /* glsl */ `
float h = max(position.y - 0.6, 0.0);
float tip = length(position.xz);
float since = uTime - aExtra.w;
float shake = since >= 0.0 && since < 1.6 ? exp(-3.0 * since) * sin(since * 22.0) : 0.0;
transformed.x += sin(uTime * 1.3 + phase + position.y * 0.7) * 0.012 * h + shake * 0.09 * (h * 0.5 + tip);
transformed.z += cos(uTime * 1.1 + phase) * 0.008 * h + shake * 0.05 * h;
transformed.y += sin(uTime * 2.3 + phase + position.x * 3.0 + position.z * 3.0) * 0.018 * tip + shake * 0.07 * tip;`)
    // both faces of a needle card use the upward normal it was built with
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
    // bark (lower left of the atlas) stays a little more visible than the branches
    addFade(shader, 'vMapUv.x < 0.5 && vMapUv.y < 0.5 ? 0.24 : 0.1')
  }
  return m
}

/** Atlas cells in uv space (v up): two needle branches, bark, snow, dense needles. */
export const CELL = {
  branchA: [0.005, 0.506, 0.495, 0.995], branchB: [0.505, 0.506, 0.995, 0.995], bark: [0.02, 0.02, 0.48, 0.48],
  snow: [0.52, 0.27, 0.98, 0.48], dense: [0.52, 0.02, 0.98, 0.23],
} as const

function needleAtlas(): THREE.CanvasTexture {
  const S = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const g = canvas.getContext('2d')!
  const r = rng(99)
  const stroke = (x0: number, y0: number, x1: number, y1: number, w: number, style: string) => {
    g.strokeStyle = style
    g.lineWidth = w
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    g.stroke()
  }
  g.lineCap = 'round'
  const needle = () => `hsl(${135 + r() * 35},${24 + r() * 22}%,${13 + r() * 21}%)`
  const tuft = (x: number, y: number, ang: number, len: number) => {
    for (const side of [-1, 1]) {
      const a = ang + side * (0.5 + r() * 0.7)
      stroke(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, 5, needle())
    }
  }
  const blob = (x: number, y: number, rx: number, ry: number) => {
    const grad = g.createRadialGradient(x, y - ry * 0.3, 1, x, y, rx)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(1, '#c9d8ee')
    g.fillStyle = grad
    g.beginPath()
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    g.fill()
  }
  // two branches seen from above: stem at the left edge of the cell, tip at the right
  for (const [ox, snowy] of [[0, 110], [512, 200]] as const) {
    const cy = 256
    stroke(ox + 4, cy, ox + 480, cy, 11, '#3a2a1c')
    for (let t = 0.02; t < 0.97; t += 0.042) {
      const x = ox + 8 + t * 470
      const reach = 235 * (1 - t * 0.8) * (0.75 + r() * 0.3)
      for (const side of [-1, 1]) {
        const ang = side * (0.75 + r() * 0.3)
        const ex = x + Math.cos(ang) * reach, ey = cy + Math.sin(ang) * reach
        stroke(x, cy, ex, ey, 5, '#3f2f1f')
        for (let k = 0; k <= 1; k += 6 / reach) tuft(x + (ex - x) * k, cy + (ey - cy) * k, ang, 20 + r() * 16)
      }
      for (let k = 0; k < 6; k++) tuft(x + r() * 24, cy + (r() - 0.5) * 14, 0, 30)
    }
    for (let k = 0; k < snowy * 5; k++) {
      // clumps gathered round a few spots, so it reads as granular snow and not as painted ovals
      const t = (Math.floor(r() * 14) + r() * 1.3) / 15
      const spread = 120 * (1 - t * 0.8)
      const size = 2.5 + r() * r() * 8
      blob(ox + 20 + t * 420, cy + (r() - 0.5) * (r() + 0.25) * spread, size, size * (0.7 + r() * 0.3))
    }
  }
  g.fillStyle = '#4a3527'
  g.fillRect(0, 512, 512, 512)
  for (let k = 0; k < 1400; k++) {
    const x = r() * 512, y = 512 + r() * 512
    stroke(x, y, x + (r() - 0.5) * 8, y + 12 + r() * 40, 2 + r() * 5, `hsl(22,${18 + r() * 20}%,${9 + r() * 26}%)`)
  }
  // snow pad: overlapping clumps with a ragged, see-through outline
  for (let k = 0; k < 1100; k++) {
    const t = r(), y = r() - 0.5
    const edge = Math.abs(y) * 2
    const size = 17 - 14 * edge + r() * 5
    blob(540 + t * 456, 640 + y * 160 * Math.sin((0.08 + t * 0.84) * Math.PI), size, size * 0.8)
  }
  // blue hollows and bright grains
  for (let k = 0; k < 700; k++) {
    g.fillStyle = r() < 0.6 ? 'rgba(130,160,205,0.22)' : 'rgba(255,255,255,0.7)'
    g.globalCompositeOperation = 'source-atop'
    g.beginPath()
    g.arc(520 + r() * 500, 540 + r() * 200, 1.5 + r() * 5, 0, Math.PI * 2)
    g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  g.save()
  g.beginPath()
  g.rect(512, 768, 512, 256)
  g.clip()
  // see-through between the needles: a solid fill reads as a black post at three metres
  for (let k = 0; k < 900; k++) tuft(512 + r() * 512, 768 + r() * 256, r() * 6.3, 17)
  g.restore()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
