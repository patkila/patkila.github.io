import * as THREE from 'three'
import type { Env } from '../contract.ts'

/** Values of the per-vertex `mat` attribute; the shader below branches on them. */
export const MAT = { wool: 0, leather: 1, felt: 2, knit: 3, skin: 4, glass: 5, metal: 6, hair: 7 } as const

const NOISE = /* glsl */ `
varying float vMat;
varying vec3 vBind;
varying vec3 vBindN;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform float uSnow;
float rh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rn(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z);
}
/* Detail at frequency f fades out before it can alias. */
float keep(float f) { return clamp(1.4 - length(fwidth(vBind)) * f * 2.0, 0.0, 1.0); }
/* A stitched seam at signed distance d from the line, dashed along t: x = groove, y = thread. */
vec2 seam(float d, float t) {
  float w = fwidth(d) + 0.0008;
  float groove = 1.0 - smoothstep(0.001, 0.001 + w, abs(d));
  float thread = (1.0 - smoothstep(0.0012, 0.0012 + w, abs(abs(d) - 0.0055))) * step(0.35, fract(t * 90.0));
  return vec2(groove, thread) * clamp(1.3 - w * 180.0, 0.0, 1.0);
}
`

const SURFACE = /* glsl */ `
int mi = int(vMat + 0.5);
float bumpH = 0.0, rough = 0.85, metal = 0.0, fuzz = 0.0;
vec3 p = vBind;
if (mi == 0) { // boiled wool: fleck, weave, sun-faded shoulders, seams, leather elbow patches
  float fleck = rn(p * 260.0), blot = rn(p * 17.0), weave = sin((p.x + p.y) * 900.0) * sin((p.z - p.y) * 900.0);
  diffuseColor.rgb *= 1.0 + (fleck - 0.5) * 0.55 * keep(260.0) + (blot - 0.5) * 0.3 + weave * 0.08 * keep(150.0);
  float faded = smoothstep(1.3, 1.48, p.y) * smoothstep(0.35, 0.8, vBindN.y + rn(p * 30.0) * 0.4);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.5, 1.45) + 0.012, faded * 0.6);
  bumpH = fleck * 0.0014 * keep(260.0) + (rn(p * vec3(30.0, 55.0, 30.0)) - 0.5) * 0.004;
  rough = 0.96; fuzz = 1.0;
  float ax = abs(p.x);
  vec2 s = vec2(0.0);
  if (ax < 0.2) {
    if (vBindN.z > 0.2) s = max(s, seam(p.x, p.y)); // centre back
    s = max(s, seam(p.y - 1.33 + 0.55 * min(ax, 0.1) * step(0.0, vBindN.z), p.x)); // yoke
    if (vBindN.z < -0.3) s = max(s, seam(p.x - 0.012, p.y)); // button placket
    s = max(s, seam(p.y - 1.01, p.x + p.z)); // hem
  } else {
    float along = dot(vec2(ax, p.y) - vec2(0.185, 1.41), vec2(0.643, -0.766));
    s = max(s, seam(along - 0.03, p.z + p.y)); // shoulder
    s = max(s, seam(along - 0.52, p.z + p.y)); // cuff
    float patchD = length(vec2((along - 0.305) * 0.75, (p.z - 0.012 - 0.045) * 0.9));
    if (p.z > 0.028 && patchD < 0.038) {
      diffuseColor.rgb = vec3(0.17, 0.085, 0.035) * (0.8 + rn(p * 140.0) * 0.4);
      rough = 0.55; fuzz = 0.0; bumpH = rn(p * 300.0) * 0.0006 * keep(300.0) + 0.002;
    }
    s = max(s, seam(patchD - 0.04, along + p.x) * step(0.028, p.z));
  }
  diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.6 * s.x), vec3(0.45, 0.3, 0.16), s.y * 0.65);
  bumpH -= s.x * 0.0025;
} else if (mi == 1) { // leather: grain, creases, polished wear on the high spots
  float grain = rn(p * 330.0), crease = rn(p * vec3(45.0, 110.0, 45.0)), wear = rn(p * 24.0);
  diffuseColor.rgb *= 0.74 + wear * 0.52 + (grain - 0.5) * 0.3 * keep(330.0);
  bumpH = grain * 0.0005 * keep(330.0) + crease * 0.0012 * keep(110.0);
  rough = 0.66 - wear * 0.24;
} else if (mi == 2) { // felt: soft mottling, deep matte
  float n = rn(p * 120.0), n2 = rn(p * 420.0);
  diffuseColor.rgb *= 0.85 + n * 0.3 + (n2 - 0.5) * 0.3 * keep(420.0);
  bumpH = n2 * 0.0009 * keep(420.0);
  rough = 1.0; fuzz = 0.9;
} else if (mi == 3) { // knit: ribs with interlocked V stitches
  float around = atan(p.z, abs(p.x) - (p.y < 0.6 ? 0.125 : 0.0)) * 22.0;
  float rib = abs(sin(around));
  float st = abs(sin(p.y * 520.0 + abs(fract(around / 3.14159) - 0.5) * 5.0));
  float k = keep(60.0);
  diffuseColor.rgb *= mix(1.0, 0.62 + 0.3 * rib + 0.3 * st, k) * (0.92 + rn(p * 200.0) * 0.16);
  bumpH = (rib * 0.004 + st * 0.0012 * keep(160.0)) * k;
  rough = 0.95; fuzz = 0.8;
} else if (mi == 4) { // skin: blotches, pores, wind-burn
  float n = rn(p * 70.0), pore = rn(p * 500.0);
  diffuseColor.rgb *= vec3(1.0 + (n - 0.5) * 0.25, 1.0 - (n - 0.5) * 0.08, 1.0 - (n - 0.5) * 0.06);
  diffuseColor.rgb *= 1.0 + (pore - 0.5) * 0.2 * keep(500.0);
  bumpH = pore * 0.0003 * keep(500.0);
  rough = 0.55;
} else if (mi == 5) { // glacier glass
  rough = 0.04; metal = 0.7;
} else if (mi == 6) {
  diffuseColor.rgb *= 0.8 + rn(p * 180.0) * 0.4;
  rough = 0.32; metal = 0.9;
} else { // hair: strands running sideways and down
  float strand = rn(p * vec3(90.0, 420.0, 420.0));
  diffuseColor.rgb *= 0.55 + strand * 0.95;
  bumpH = strand * 0.0022 * keep(200.0);
  rough = 0.6;
}
if (uSnow > 0.001 && mi != 5) { // powder caught in the cloth after a tumble
  float n = rn(p * 24.0) * 0.45 + rn(p * 90.0) * 0.35 + rn(p * 260.0) * 0.2;
  float patchS = smoothstep(0.7 - uSnow * 0.2, 0.86 - uSnow * 0.2, n) * 0.85;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.87, 0.95), patchS);
  rough = mix(rough, 0.9, patchS); fuzz *= 1.0 - patchS; bumpH += patchS * 0.004;
}
`

const BUMP = /* glsl */ `
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dFdx(bumpH) * r1 + dFdy(bumpH) * r2);
  normal = normalize(abs(det) * normal - grad);
}
`

const GLOW = /* glsl */ `
{
  vec3 V = normalize(vViewPosition);
  float edge = pow(1.0 - clamp(dot(normal, V), 0.0, 1.0), 3.0);
  vec3 sunV = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
  float back = clamp(dot(normal, sunV) * 0.6 + 0.4, 0.0, 1.0);
  totalEmissiveRadiance += (uSunColor * back * 0.55 + uSky * 0.18) * edge * fuzz * (diffuseColor.rgb + 0.03);
  if (mi == 4) totalEmissiveRadiance += diffuseColor.rgb * vec3(0.09, 0.02, 0.01);
  if (mi == 5) {
    vec3 R = inverseTransformDirection(reflect(-V, normal), viewMatrix);
    vec3 sky = mix(vec3(0.75, 0.82, 0.9), uSky * 0.8, clamp(R.y * 2.0, 0.0, 1.0));
    sky = mix(vec3(0.06, 0.07, 0.09), sky, smoothstep(-0.15, 0.1, R.y));
    totalEmissiveRadiance += sky * vec3(0.55, 0.75, 0.95) * 0.45 + uSunColor * pow(max(dot(R, uSun), 0.0), 40.0) * 3.0;
  }
}
`

/** One material for the whole rider: vertex colour gives the hue, `mat` gives wool, leather, felt and so on. */
export function riderMaterial(env: Env, snow: { value: number }, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side })
  m.onBeforeCompile = (s) => {
    s.uniforms['uSnow'] = snow
    s.uniforms['uSun'] = env.sunDir
    s.uniforms['uSunColor'] = env.sunColor
    s.uniforms['uSky'] = env.skyColor
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float mat;\nattribute vec3 rest;\nattribute vec3 restN;\nvarying float vMat;\nvarying vec3 vBind;\nvarying vec3 vBindN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = mat; vBind = rest; vBindN = restN;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + BUMP)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + GLOW)
  }
  m.customProgramCacheKey = () => 'goatfall-rider'
  return m
}
