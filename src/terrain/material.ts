import * as THREE from 'three'
import type { Env, Quality } from '../contract.ts'
import type { Textures } from './textures.ts'

/**
 * One material for the whole valley: snow, ice, rock and pit walls, chosen per pixel.
 * Geometry must carry aUv = (s wrapped to 1024, u, pit depth, rim) and aMix = (ice, cave, sun shade, rock).
 */
export function createTerrainMaterial(env: Env, tex: Textures, quality: Quality): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0 })
  m.customProgramCacheKey = () => 'terrain-' + quality
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tSnow: { value: tex.snow }, tNoise: { value: tex.noise }, tIce: { value: tex.ice },
      uSunDir: env.sunDir, uSunColor: env.sunColor, uSkyColor: env.skyColor, uCave: env.cave,
    })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aUv;
attribute vec4 aMix;
varying vec4 vUvT;
varying vec4 vMix;
varying vec3 vW;
varying vec3 vRel;
varying vec3 vWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUvT = aUv;
vMix = aMix;
vW = position + mod(modelMatrix[3].xyz, 1024.0);
vRel = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
vWN = mat3(modelMatrix) * normal;`)
    sh.fragmentShader = (quality === 'low' ? '' : '#define SPARKLE\n') + sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SURFACE}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LIGHT}`)
  }
  return m
}

const PARS = /* glsl */ `
uniform sampler2D tSnow;
uniform sampler2D tNoise;
uniform sampler2D tIce;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform float uCave;
varying vec4 vUvT;
varying vec4 vMix;
varying vec3 vW;
varying vec3 vRel;
varying vec3 vWN;

vec3 hashCell(vec2 c) {
  uvec3 q = uvec3(ivec3(ivec2(c), 7)) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z);
  uvec3 r = n * uvec3(1597334673u, 3812015801u, 2798796415u);
  return vec3(r) / 4294967295.0;
}
#ifdef SPARKLE
// one size of glint cells, fixed to the surface so they hold still while the camera moves
float glints(vec2 p, float cell, vec3 n, vec3 h) {
  vec2 g = p / cell;
  vec3 r = hashCell(floor(g));
  vec3 facet = normalize(n + (r - 0.5) * 1.5);
  float shape = smoothstep(0.42, 0.12, length(fract(g) - 0.3 - 0.4 * r.xy));
  return pow(max(dot(facet, h), 0.0), 260.0) * shape;
}
#endif
`

const SURFACE = /* glsl */ `
vec3 roughAmb = vec3(0.0);
float caveF = vMix.y;
float depth = vUvT.z;
float rim = vUvT.w;
float dist = length(vRel);
float pxm = length(fwidth(vRel)); // metres under one pixel
// per axis, so layers stay crisp on a wall seen at a grazing angle
float pxS = fwidth(vUvT.x), pxY = fwidth(vW.y);
vec3 V = -vRel / dist;
vec3 Ng = normalize(vWN) * faceDirection;
vec2 st = vUvT.xy;

// tangent frame of the (s,u) parametrisation from screen derivatives
vec3 q0 = dFdx(vRel), q1 = dFdy(vRel);
vec2 st0 = dFdx(st), st1 = dFdy(st);
vec3 q1p = cross(q1, Ng), q0p = cross(Ng, q0);
vec3 Ts = q1p * st0.x + q0p * st1.x;
vec3 Tu = q1p * st0.y + q0p * st1.y;
float tl = max(dot(Ts, Ts), dot(Tu, Tu));
float inv = tl > 0.0 ? inversesqrt(tl) : 0.0;
Ts *= inv; Tu *= inv;

vec4 lowN = texture2D(tNoise, st / 64.0);
vec4 midN = texture2D(tNoise, mat2(3.0, 1.0, -1.0, 3.0) * st / 64.0);

// ---- what is here
float frosted = mix(0.72, 1.0, max(smoothstep(0.35, 0.85, vMix.x), caveF));
float fray = texture2D(tNoise, st / 8.0).g - 0.5;
float iceAmt = smoothstep(0.63, 0.77, vMix.x * 1.25 + ((midN.r - 0.5) * 1.1 + fray * 0.6 + (texture2D(tNoise, st / 2.0).r - 0.5) * 0.12) * (1.0 - vMix.x * vMix.x) - 0.12);
iceAmt = max(iceAmt * frosted, smoothstep(0.55, 0.9, caveF));
float ledge = (texture2D(tNoise, vec2(vW.x + vW.z, vW.y * 2.0) / 64.0).r - 0.5);
float rockAmt = vMix.w * smoothstep(0.82, 0.64, Ng.y + (midN.g - 0.5) * 0.3 + ledge * 0.55);
rockAmt *= (1.0 - smoothstep(0.55, 0.9, caveF));
float pit = smoothstep(0.6, 1.8, depth);

// ---- snow
vec3 snowAlb = mix(vec3(0.5, 0.61, 0.82), vec3(0.74, 0.76, 0.8), smoothstep(0.25, 0.75, lowN.r * 0.7 + midN.r * 0.3));
vec2 g1 = texture2D(tSnow, st * vec2(1.0 / 16.0, 1.0 / 8.0)).rg - 0.5;
vec2 g2 = texture2D(tSnow, mat2(2.0, 1.0, -1.0, 2.0) * st / 64.0).rg - 0.5;
vec2 gg = texture2D(tSnow, st / 2.0).ba - 0.5;
float groomed = 1.0 - 0.6 * smoothstep(0.15, 0.7, vMix.x);
float windy = smoothstep(0.3, 0.75, lowN.g);
// broad wind drifts give the flats their form under a low sun
vec2 drift = texture2D(tIce, mat2(1.0, 1.0, -1.0, 1.0) * st / 64.0 + 0.21).rg - 0.5;
vec2 slope = (g1 * (0.12 + 0.62 * windy) + mat2(2.0, -1.0, 1.0, 2.0) * g2 * 0.4 + drift * 0.55 * (1.0 - vMix.w)) * groomed + gg * 0.35;
// large-scale form: broad relief on the far slopes, and patches the wind has scoured down to glaze
slope += (texture2D(tIce, st / 128.0 + 0.47).rg - 0.5) * 1.1 * smoothstep(30.0, 140.0, dist);
float scour = smoothstep(0.6, 0.76, texture2D(tNoise, mat2(1.0, 1.0, -1.0, 1.0) * st / 256.0 + (midN.r - 0.5) * 0.06).r) * (1.0 - vMix.x);
slope *= 1.0 - 0.6 * scour;
vec3 N = normalize(Ng - (slope.x * Ts + slope.y * Tu));
vec3 col = mix(snowAlb, vec3(0.43, 0.6, 0.8), scour * 0.5);
float rough = mix(0.6, 0.3, scour);
vec3 emis = vec3(0.0);

// ---- rock: warm dark grey with faulted strata, cracked facets and snow caught on ledges
if (rockAmt > 0.001) {
  vec3 wgt = abs(Ng); wgt *= wgt; wgt /= (wgt.x + wgt.y + wgt.z);
  vec4 rx = texture2D(tIce, vec2(vW.z, vW.y * 0.6) / 16.0);
  vec4 ry = texture2D(tIce, vW.xz / 16.0);
  vec4 rz = texture2D(tIce, vec2(vW.x, vW.y * 0.6) / 16.0);
  vec4 bx = texture2D(tIce, vec2(vW.z, vW.y * 0.5) / 64.0 + 0.3);
  vec4 bz = texture2D(tIce, vec2(vW.x, vW.y * 0.5) / 64.0 + 0.6);
  float warp = texture2D(tNoise, vec2(vW.x + vW.z, vW.x - vW.z) / 128.0).r;
  float band = texture2D(tNoise, vec2((vW.x - vW.z) / 64.0, (vW.y + warp * 30.0) / 128.0)).a;
  float speck = texture2D(tNoise, vec2(vW.x + vW.z, vW.y * 2.0) / 8.0).g;
  vec3 rock = mix(vec3(0.055, 0.052, 0.058), vec3(0.27, 0.215, 0.17), smoothstep(0.3, 0.72, band * 0.55 + midN.g * 0.45));
  float crack = rx.b * wgt.x + ry.b * wgt.y + rz.b * wgt.z;
  // layered ledges a metre or so apart, plus grain close up
  vec2 face = vec2(wgt.x > wgt.z ? vW.z : vW.x, vW.y);
  vec4 block = texture2D(tIce, face / vec2(16.0, 24.0) + warp * 0.2);
  float layer = texture2D(tNoise, vec2((vW.x + vW.z) / 64.0, vW.y / 16.0 + warp * 2.0)).a;
  float grit = texture2D(tNoise, vec2(vW.x - vW.z, vW.y * 2.0 + vW.x) / 4.0).r;
  rock *= (0.45 + 1.1 * speck) * (1.0 - 0.6 * crack) * (0.85 + 0.3 * layer) * (0.6 + 0.8 * grit) * (0.55 + 0.9 * (block.r * 0.5 + block.g * 0.5));
  vec3 bump = vec3(0.0, rx.g - 0.5, rx.r - 0.5) * wgt.x + vec3(ry.r - 0.5, 0.0, ry.g - 0.5) * wgt.y + vec3(rz.r - 0.5, rz.g - 0.5, 0.0) * wgt.z;
  vec3 bigBump = vec3(0.0, bx.g - 0.5, bx.r - 0.5) * wgt.x + vec3(bz.r - 0.5, bz.g - 0.5, 0.0) * wgt.z;
  vec3 side = normalize(vec3(-Ng.z, 0.0, Ng.x) + 1e-4);
  vec3 rn = normalize(Ng - bump * 1.8 - bigBump * 2.0 - ((block.r - 0.5) * side + vec3(0.0, block.g - 0.5, 0.0)) * 2.6 * (1.0 - wgt.y));

  // close up: half-metre beds broken into blocks, with lit ledges and shadowed undercuts
  float detail = 1.0 - smoothstep(0.12, 0.45, pxY);
  float aa = clamp(pxY * 2.0, 0.02, 0.4);
  float L = vW.y * 2.0 + (texture2D(tNoise, vec2(st.x / 32.0, vW.y / 64.0)).g - 0.5) * 4.0 + (texture2D(tNoise, vec2(st.x, vW.y * 2.0) / 8.0).r - 0.5) * 0.7;
  float bed = floor(L), f = L - bed;
  vec3 hb = hashCell(vec2(mod(bed, 2048.0), 5.0));
  float stick = hb.z - hashCell(vec2(mod(bed + 1.0, 2048.0), 5.0)).z;
  float blockW = 0.8 + 2.6 * hb.y;
  float blk = (st.x + f * (hb.z - 0.5) * 1.4) / blockW + hb.x * 19.0; // joints lean, or it reads as masonry
  vec3 hc = hashCell(vec2(floor(blk), bed));
  float joint = (1.0 - smoothstep(0.03, 0.1 + pxS, min(fract(blk), 1.0 - fract(blk)) * blockW)) * step(0.2, hc.x) * (1.0 - smoothstep(0.15, 0.6, pxS));
  float fb = f + (hc.z - 0.5) * 0.55; // each block sits a little high or low
  float ledgeTop = smoothstep(0.74 - aa, 0.74 + aa, fb) * smoothstep(0.05, 0.3, stick);
  float undercut = smoothstep(0.55 - aa * 2.0, 0.55 + aa, fb) * smoothstep(0.05, 0.3, -stick);
  float fine = texture2D(tIce, vec2(st.x + vW.y * 0.5, vW.y) / 4.0).b;
  vec2 gr = texture2D(tSnow, vec2(st.x, vW.y) / 2.0).ba - 0.5;
  float tone = 0.78 + 0.44 * hb.x + 0.16 * (hc.y - 0.5);
  rock *= mix(1.0, tone * (1.0 - 0.55 * undercut) * (1.0 - 0.65 * joint) * (1.0 - 0.65 * fine) * (1.0 + 0.3 * ledgeTop) * (1.0 + 1.1 * gr.x), detail);
  float dust = smoothstep(0.54, 0.66, rn.y + (speck - 0.5) * 0.5 + (warp - 0.5) * 0.3);
  rn = normalize(rn + detail * (vec3(0.0, ledgeTop * 0.6 - undercut * 0.6 + gr.y, 0.0) + side * ((hc.z - 0.5) * 0.7 + gr.x)));
  // snow lies on the ledges in clumps of uneven depth
  float lie = texture2D(tNoise, vec2(st.x / 4.0, mod(bed, 64.0) / 64.0)).r;
  float cap = smoothstep(1.0 - aa - lie * 0.5, 1.0 + aa - lie * 0.5, fb) * smoothstep(0.0, 0.2, stick) * smoothstep(0.52, 0.66, lie) * step(0.45, fract(hc.x * 7.0 + hc.y)) * detail;
  rock = mix(rock, snowAlb * 0.85, max(dust * 0.9, cap));
  // thin veins of blue ice run down the joints
  float vn = texture2D(tNoise, vec2(st.x * 2.0 + vW.y * 0.5, vW.y * 0.25) / 32.0).r;
  float vein = (1.0 - smoothstep(0.001, 0.006, abs(vn - 0.56))) * smoothstep(0.6, 0.78, midN.r) * detail;
  rock = mix(rock, vec3(0.16, 0.33, 0.45), vein);
  emis += vec3(0.01, 0.06, 0.1) * vein * rockAmt;
  // sky fill in the crevices' opposite: keeps shaded faces from going black
  emis += rock * uSkyColor * (0.1 + 0.2 * max(dot(rn, normalize(vec3(uSunDir.x, 0.6, -uSunDir.z))), 0.0)) * rockAmt;
  col = mix(col, rock, rockAmt);
  N = normalize(mix(N, rn, rockAmt));
  rough = mix(rough, mix(0.82, 0.2, vein), rockAmt);
}
iceAmt *= 1.0 - 0.85 * rockAmt; // no soft blotches over the rock: its ice is the veins

// ---- ice
if (iceAmt > 0.001) {
  vec3 vt = vec3(dot(V, Ts), dot(V, Tu), max(dot(V, Ng), 0.35));
  vec2 shift = vt.xy / vt.z;
  vec4 i0 = texture2D(tIce, st / 8.0);
  vec4 i1 = texture2D(tIce, (st - shift * 0.45) / 8.0 + 0.37);
  vec4 i2 = texture2D(tIce, (st - shift * 1.5) / 16.0 + 0.71);
  float wall = smoothstep(2.0, 7.0, abs(st.y));
  // the riding surface of a cave is calm (large soft forms), the upper walls and ceiling keep the glitter
  float ride = caveF * (1.0 - smoothstep(9.0, 18.0, abs(st.y)));
  float upper = caveF * smoothstep(12.0, 22.0, abs(st.y));
  vec2 sg = texture2D(tIce, st / 32.0 + 0.13).rg - 0.5;
  // one clear scallop size over broad swells, so the bowls read as carved ice
  vec2 isl = (i0.rg - 0.5) * mix(0.3, 1.25, wall) + sg * mix(0.1, 0.55, wall);
  isl = mix(isl, (texture2D(tIce, st / vec2(32.0, 16.0) + 0.6).rg - 0.5) * 1.1, ride);
  vec3 ni = normalize(Ng - (isl.x * Ts + isl.y * Tu));

  float thick = texture2D(tNoise, (st - shift * 2.0) / vec2(32.0, 32.0), 3.5).r;
  float thick2 = texture2D(tNoise, (st - shift * 0.8) / vec2(16.0, 16.0) + 0.5, 3.0).g;
  // light through the ice is soft, the crisp detail belongs to the scalloped surface
  float thin = smoothstep(0.34, 1.08, thick * 0.75 + thick2 * 0.38 + wall * 0.05);
  float facing = 0.5 + 0.5 * dot(ni, normalize(vec3(uSunDir.x, 0.8, uSunDir.z)));
  vec3 deep = vec3(0.001, 0.012, 0.045);
  vec3 mid = vec3(0.008, 0.13, 0.2);
  vec3 bright = vec3(0.07, 0.5, 0.66);
  thin = mix(thin, 0.22 + 0.58 * smoothstep(0.25, 0.75, texture2D(tNoise, st / vec2(64.0, 32.0) + 0.3, 2.0).g), ride);
  vec3 body = mix(deep, mid, smoothstep(0.25, 0.75, mix(midN.g + (i2.r - 0.5) * 0.8, 0.55 + (lowN.g - 0.5) * 0.5, ride)));
  body = mix(body, bright, thin * thin);
  // where the ice is thinnest, daylight burns through
  body += vec3(0.03, 0.3, 0.32) * smoothstep(0.68, 0.95, thin);
  body += vec3(0.4, 0.85, 1.0) * thin * thin * thin * thin * 0.22;
  body *= 1.0 - 0.45 * smoothstep(0.55, 0.9, i2.g) * (1.0 - ride);
  // slopes peak where two scallops meet: that crest catches the light
  float crest = smoothstep(0.2, 0.42, length(i0.rg - 0.5));
  crest *= 1.0 - 0.9 * ride;
  body *= 1.0 - 0.3 * wall * (1.0 - crest) * (1.0 - ride);
  body += vec3(0.08, 0.34, 0.42) * crest * crest * wall * (0.2 + thin);
  float speckle = 1.0 - 0.9 * ride;
  body += speckle * vec3(0.3, 0.75, 0.9) * (i1.b * i1.b * 0.2 * smoothstep(0.35, 0.7, midN.r) + i2.b * 0.08) * (0.25 + thin);
  body += speckle * vec3(0.5, 0.9, 1.0) * (i1.a * 0.22 + texture2D(tIce, (st - shift * 0.9) / 4.0).a * 0.1) * (0.2 + thin);
  // the floor stays dark and glassy so that pits and the riding line read at speed
  body *= mix(0.55, 1.0, max(wall, 1.0 - caveF));
  body *= (1.0 - 0.3 * ride) * (1.0 + 0.3 * upper);
  thin *= mix(0.55, 1.0, max(wall, caveF));
  // scallop shading keeps the form readable where light only comes from inside the ice
  float cup = mix(0.35 + 1.15 * facing * facing, 0.45 + 0.85 * facing * facing, ride);

  float fres = 0.02 + 0.55 * pow(1.0 - clamp(dot(ni, V), 0.0, 1.0), 5.0);
  vec3 R = reflect(-V, ni);
  vec3 open = mix(vec3(0.25, 0.36, 0.5), uSkyColor * 1.25, smoothstep(-0.1, 0.7, R.y));
  float blot = texture2D(tNoise, vec2(R.x + R.z, R.y * 2.0) * 0.35 + st / 64.0).r;
  vec3 inside = mix(vec3(0.002, 0.025, 0.06), vec3(0.3, 0.7, 0.9), smoothstep(0.6, 0.9, blot));
  vec3 envc = mix(open, inside, caveF);
  float sunSpec = pow(max(dot(R, uSunDir), 0.0), 140.0) * 2.2 * (1.0 - vMix.z * 0.8) * (1.0 - smoothstep(0.1, 0.6, caveF));
  float wet = pow(max(dot(ni, normalize(V + vec3(0.0, 0.9, 0.0))), 0.0), 90.0);
  float wet2 = pow(max(dot(ni, normalize(V + normalize(vec3(uSunDir.x, 0.3, uSunDir.z)))), 0.0), 140.0);

  vec3 iceE = body * cup * mix(0.14, 0.95, caveF) * mix(1.4, 1.0, uCave);
  iceE += envc * fres * mix(0.75, 0.9, caveF) * (1.0 - 0.65 * ride);
  iceE += uSunColor * sunSpec + vec3(0.55, 0.9, 1.0) * (wet * 0.25 + wet2 * 0.45) * (0.1 + 0.9 * caveF) * (0.4 + 0.6 * wall) * (1.0 - 0.75 * ride);
  vec3 alb = mix(vec3(0.16, 0.42, 0.55), vec3(0.55, 0.78, 0.86), thin);
  // wind-packed snow lies on the flat of the open floor
  col = mix(col, alb * mix(0.8, 0.3, caveF), iceAmt);
  N = normalize(mix(N, ni, iceAmt));
  rough = mix(rough, mix(0.34, mix(0.14, 0.34, ride), caveF), iceAmt);
  emis += iceE * iceAmt;
}

// ---- pits and crevasses: blue glacier walls in their own shade, a soft glowing snow floor
if (pit > 0.001) {
  float along = st.x + st.y;
  // broad soft forms and upright flutes, no hard beds: they turn into painted stripes with the camera inside
  float broad = texture2D(tNoise, vec2(along / 24.0, depth / 32.0)).g;
  float flute = texture2D(tNoise, vec2(along / 8.0 + broad * 0.3, depth / 128.0)).r;
  float hollow = texture2D(tNoise, vec2(along / 16.0, depth / 12.0) + 0.37).a;
  // sky light at the rim, dimmest in the middle, the floor's glow from below
  float light = mix(0.8, 0.45, smoothstep(1.0, 5.0, depth)) + 0.55 * smoothstep(4.5, 9.5, depth);
  float form = (0.55 + 0.9 * smoothstep(0.25, 0.75, flute)) * (0.85 + 0.3 * hollow) * (0.85 + 0.3 * dot(Ng, vec3(0.6, 0.5, 0.62)));
  vec3 wallC = mix(vec3(0.014, 0.075, 0.19), vec3(0.035, 0.17, 0.32), smoothstep(0.3, 0.7, broad)) * light * form;
  float bottom = smoothstep(8.8, 9.8, depth);
  // soft drifts, shaded as if lit from one side, over patches where the blue glow comes through
  vec2 heap = texture2D(tIce, st / 16.0).rg - 0.5;
  float pool = smoothstep(0.35, 0.72, texture2D(tNoise, st / 16.0 + 0.19).g * 0.7 + midN.r * 0.3);
  vec3 floorC = mix(vec3(0.016, 0.07, 0.19), vec3(0.07, 0.25, 0.48), pool) * (1.0 + 1.3 * dot(heap, vec2(0.8, 0.6)) + 0.5 * gg.x);
  floorC *= 0.6 + 0.4 * smoothstep(9.6, 10.0, depth);
  col = mix(col, mix(wallC * 0.5, snowAlb * 0.3, bottom), pit);
  emis = mix(emis, mix(wallC, floorC, bottom), pit);
  rough = mix(rough, mix(0.45, 0.8, bottom), pit);
  N = normalize(mix(N, Ng, pit * 0.7 * (1.0 - bottom)));
  roughAmb.x = mix(1.0, mix(0.4, 0.15, smoothstep(1.0, 8.0, depth)), pit);
} else roughAmb.x = 1.0;
float ring = smoothstep(0.05, 0.6, rim) * (1.0 - pit);
float lip = smoothstep(mix(0.62, 0.22, caveF), mix(0.9, 0.7, caveF), rim) * (1.0 - smoothstep(0.15, 0.8, depth));
col = mix(col, vec3(0.1, 0.36, 0.62), ring * 0.75 * (1.0 - lip));
col = mix(col, vec3(0.75, 0.95, 1.0), lip);
emis = mix(emis, emis * 0.5, ring * caveF);
emis += vec3(0.35, 0.85, 1.0) * lip * mix(0.45, 1.3, caveF);

// ---- undersides of cornices and curled walls sit in their own blue shade
float under = smoothstep(0.3, -0.6, Ng.y) * (1.0 - caveF) * (1.0 - pit);
float mottle = texture2D(tNoise, vec2(st.x, st.y * 2.0 + vW.y) / 4.0).r;
col *= mix(vec3(1.0), mix(vec3(0.3, 0.48, 0.85), vec3(0.75, 0.86, 1.05), smoothstep(0.3, 0.7, mottle)), under);
roughAmb.x *= 1.0 - 0.45 * under;

// ---- blue light scattering back out of shaded snow
float ndl = max(dot(N, uSunDir), 0.0) * (1.0 - vMix.z);
float snowy = (1.0 - iceAmt) * (1.0 - rockAmt) * (1.0 - pit);
emis += snowy * snowAlb * uSkyColor * vec3(0.5, 0.75, 1.15) * 0.14 * (1.0 - smoothstep(0.0, 0.6, ndl));
// sky fill from one side, so drifts and ripples keep their shape inside shadows
emis += snowy * snowAlb * uSkyColor * 0.5 * vMix.z * dot(N - Ng, normalize(vec3(-uSunDir.x, 0.35, -uSunDir.z)));

#ifdef SPARKLE
{
  vec3 H = normalize(uSunDir + V);
  float lvl = max(log2(dist / 9.0), 0.0);
  float l0 = floor(lvl), f = lvl - l0;
  float cell = 0.03125 * exp2(l0);
  float g = mix(glints(st, cell, N, H), glints(st, cell * 2.0, N, H), f);
  // plus a sparse layer that catches any light, so snow glitters off the sun line too
  float any = glints(st + 7.3, cell * 2.0, Ng, normalize(Ng + V * 0.35));
  float fadeFar = 1.0 - smoothstep(35.0, 140.0, dist);
  emis += uSunColor * (g * 14.0 + any * 1.2) * fadeFar * (snowy + iceAmt * 0.15) * (1.0 - vMix.z * 0.9) * (1.0 - caveF);
}
#endif

diffuseColor.rgb *= col;
roughnessFactor = rough;
normal = normalize((viewMatrix * vec4(N * faceDirection, 0.0)).xyz) * faceDirection;
totalEmissiveRadiance += emis;
`

const LIGHT = /* glsl */ `
{
  float sunVis = (1.0 - 0.88 * vMix.z) * (1.0 - vMix.y) * roughAmb.x;
  reflectedLight.directDiffuse *= sunVis;
  reflectedLight.directSpecular *= sunVis * 0.6;
  float amb = (1.0 - vMix.y * 0.86) * mix(0.15, 1.0, roughAmb.x) * (1.0 - vMix.z * 0.12);
  reflectedLight.indirectDiffuse *= amb;
  reflectedLight.indirectSpecular *= amb;
}
`
