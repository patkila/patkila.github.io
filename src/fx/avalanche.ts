import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Env, Quality } from '../contract.ts'
import { rng } from '../util/math.ts'
import { LENS } from './debris.ts'
import { fxMaterial, NOISE, OUT, PREMUL, quadGeometry, SNOW_LIGHT } from './glsl.ts'
import { GRID_GLSL, type TrackGrid } from './grid.ts'

export interface AvalancheUniforms {
  uTime: THREE.IUniform<number>
  uFront: THREE.IUniform<number>
  uBreak: THREE.IUniform<number> // 0..1 the crest topples forward, on the catch
  uSink: THREE.IUniform<number> // metres into the ground, for the slide parked on the title ridge
}

const COUNTS = { low: { lobes: 300, haze: 60 }, medium: { lobes: 520, haze: 110 }, high: { lobes: 760, haze: 170 } }

/**
 * Snow lobe layout: aSeat = (k across, h as fraction of the wall, metres behind the front, radius),
 * aRoll = (phase, roll rate, roll radius, random).
 */
function lobeLayout(n: number, seed: number) {
  const r = rng(seed), seat = new Float32Array(n * 4), roll = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const kind = i / n
    const k = (r() * 2 - 1) * (r() < 0.5 ? 0.62 : 1)
    let h: number, d: number, size: number, rr: number
    if (kind < 0.2) { // the great billows of the face
      h = 0.1 + r() * 0.55; d = 5 + r() * 9; size = 4 + r() * 2.6; rr = 1.6
    } else if (kind < 0.58) { // cauliflower on the face and crest
      h = Math.pow(r(), 0.8) * 0.92; d = 0.5 + h * h * 9 + r() * 5; size = 1.6 + r() * 1.9; rr = 1.5
    } else if (kind < 0.72) { // the churning foot
      h = r() * 0.09; d = -1.5 + r() * 4; size = 1 + r() * 1.3; rr = 0.9
    } else { // the long powder cloud behind
      h = 0.12 + r() * 0.8; d = 12 + r() * 70; size = 4.5 + r() * 4; rr = 2.5
    }
    seat.set([k, h, d, size], i * 4)
    roll.set([r() * 6.2832, 0.5 + r() * 0.9, rr * (0.5 + r()), r()], i * 4)
  }
  return { seat: new THREE.InstancedBufferAttribute(seat, 4), roll: new THREE.InstancedBufferAttribute(roll, 4) }
}

/** Where a lobe is: wheels forward over the top and back under, so the wall rolls downhill. */
const PLACE = /* glsl */ `
attribute vec4 aSeat, aRoll;
uniform float uTime, uFront, uBreak, uSink;
vec3 lobeCentre(out float size, out float hf, out float depth){
  float a = aRoll.x + uTime * aRoll.y * 1.6;
  depth = aSeat.z - sin(a) * aRoll.z - uBreak * aSeat.y * aSeat.y * 16.0;
  Spot sp = trackAt(uFront - depth, aSeat.x + sin(a * 0.31 + aRoll.w * 20.0) * 0.025);
  float tube = mix(1.0, 0.62, sp.cave);
  float crest = 0.8 + 0.28 * sin(aSeat.x * 7.0 + uTime * 0.7) * sin(aSeat.x * 3.1 - uTime * 0.43 + 2.0)
    + 0.6 * pow(max(sin(aSeat.x * 4.3 - uTime * 0.31) * sin(aSeat.x * 9.7 + uTime * 0.53 + 1.0), 0.0), 2.0);
  size = aSeat.w * clamp(sp.H / 24.0, 0.42, 1.0) * (0.88 + 0.18 * sin(a * 0.73 + aRoll.w * 6.0));
  float h = aSeat.y * sp.H * mix(crest, 0.95, sp.cave) + cos(a) * aRoll.z * tube + size * 0.25;
  h *= 1.0 - smoothstep(35.0, 85.0, depth) * 0.45;
  hf = h / sp.H;
  return sp.p + sp.n * (h - uSink);
}
`

function lobes(env: Env, grid: TrackGrid, shared: AvalancheUniforms, n: number, seed: number): THREE.Mesh {
  const ico = new THREE.IcosahedronGeometry(1, 7)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const base = mergeVertices(ico)
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', base.getAttribute('position'))
  g.setIndex(base.getIndex())
  const lay = lobeLayout(n, seed)
  g.setAttribute('aSeat', lay.seat)
  g.setAttribute('aRoll', lay.roll)
  g.instanceCount = n
  const m = fxMaterial(env, { ...grid.uniforms, ...shared }, {
    vertexShader: /* glsl */ `
      ${NOISE}${GRID_GLSL}${PLACE}
      varying vec3 vN, vW, vView; varying float vOccl, vTop;
      #include <fog_pars_vertex>
      float billow(vec3 p){ return abs(vnoise(p) * 2.0 - 1.0); }
      float shape(vec3 d, vec3 off){
        float b = billow(d * 1.7 + off), c = billow(d * 3.9 + off * 1.7);
        return 0.7 + 0.5 * b + 0.22 * c + 0.07 * billow(d * 8.5 - off);
      }
      void main(){
        float size, hf, depth;
        vec3 centre = lobeCentre(size, hf, depth);
        // a billow this close would be a flat grey wall across the screen: leave it out altogether
        size *= step(${LENS.toFixed(1)} + size * 1.3, distance((modelMatrix * vec4(centre, 1.0)).xyz, cameraPosition));
        vec3 d = normalize(position);
        vec3 off = vec3(aRoll.w * 31.0) + vec3(0.0, -uTime * 0.35, uTime * 0.2);
        vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0))), t2 = cross(d, t1);
        float r0 = shape(d, off);
        vec3 d1 = normalize(d + t1 * 0.09), d2 = normalize(d + t2 * 0.09);
        vec3 p0 = d * r0;
        vec3 nl = normalize(cross(d1 * shape(d1, off) - p0, d2 * shape(d2, off) - p0));
        if (dot(nl, d) < 0.0) nl = -nl;
        vec3 world = centre + p0 * size;
        vW = world;
        vN = normalize(mix(nl, d, 0.25));
        // dark creases, shaded undersides and a dim foot give the stacked billows their volume
        vOccl = (0.3 + 0.7 * smoothstep(0.78, 1.28, r0)) * mix(0.42, 1.1, smoothstep(-0.05, 0.85, hf + d.y * size * 0.045))
          * (0.72 + 0.28 * smoothstep(-0.8, 0.5, nl.y));
        vOccl *= 1.0 - smoothstep(20.0, 60.0, depth) * 0.25;
        vTop = smoothstep(0.3, 0.95, hf + d.y * size * 0.05);
        vec4 mvPosition = modelViewMatrix * vec4(world, 1.0);
        vView = (modelMatrix * vec4(world, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      uniform float uTime;
      varying vec3 vN, vW, vView; varying float vOccl, vTop;
      #include <fog_pars_fragment>
      void main(){
        float dist = length(vView);
        vec3 V = -vView / dist;
        vec3 q = vW * 1.15 + vec3(0.0, -uTime * 1.3, 0.0);
        float g1 = vnoise(q), g2 = vnoise(q * 3.3);
        vec3 N = normalize(vN + (vec3(g1, vnoise(q + 11.3), vnoise(q + 23.7)) - 0.5) * 0.75 + (g2 - 0.5) * 0.35);
        // fluffy, torn silhouettes instead of hard shells
        float facing = dot(normalize(vN), V);
        if (facing < 0.5 * g1 * g2 + 0.06) discard;
        float crisp = vnoise(q * 9.0);
        vec3 col = snowLight(N, clamp(vOccl - (1.0 - g2) * 0.18 + (crisp - 0.5) * 0.16, 0.0, 1.15));
        // low sun gilds the crest and the upper lobes; the foot stays blue
        col += sunColor * vTop * (0.1 + 0.28 * max(N.y, 0.0)) * clamp(vOccl, 0.0, 1.0);
        col *= mix(vec3(0.9, 0.97, 1.07), vec3(1.05, 1.0, 0.95), vTop);
        float through = pow(max(dot(-V, sunDir), 0.0), 3.0);
        col += sunColor * pow(1.0 - clamp(facing, 0.0, 1.0), 2.0) * (0.08 + 0.45 * through);
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  return mesh
}

/** A lumpy sheet inside the cloud so nothing shows through between the lobes. */
function curtain(env: Env, grid: TrackGrid, shared: AvalancheUniforms): THREE.Mesh {
  const g = new THREE.PlaneGeometry(2, 1, 96, 24)
  const m = fxMaterial(env, { ...grid.uniforms, ...shared }, {
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${NOISE}${GRID_GLSL}
      uniform float uTime, uFront, uSink;
      varying vec3 vW; varying float vH;
      #include <fog_pars_vertex>
      void main(){
        float k = position.x, v = position.y + 0.5;
        float lump = vnoise(vec3(k * 14.0, v * 5.0 - uTime, uTime * 0.4));
        Spot sp = trackAt(uFront - 13.0 - v * v * 12.0 + lump * 4.0, k);
        float h = v * sp.H * mix(0.5 + 0.2 * vnoise(vec3(k * 9.0, uTime * 0.5, 3.0)), 1.15, sp.cave) - 1.0;
        vec3 w = sp.p + sp.n * (h - uSink);
        vW = w; vH = v;
        vec4 mvPosition = modelViewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      uniform float uTime;
      varying vec3 vW; varying float vH;
      #include <fog_pars_fragment>
      void main(){
        if (1.0 / gl_FragCoord.w < ${LENS.toFixed(1)}) discard;
        vec3 q = vW * 0.5 + vec3(0.0, -uTime, 0.0);
        vec3 N = normalize(vec3(vnoise(q), vnoise(q + 7.1) + 0.3, vnoise(q + 13.9)) - 0.5);
        gl_FragColor = vec4(snowLight(N, 0.3 + vH * 0.5), 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  return mesh
}

/** Soft powder veils and the tongues that shoot out ahead. Shrinks away when it would fill the screen. */
function haze(env: Env, grid: TrackGrid, shared: AvalancheUniforms, n: number, seed: number): THREE.Mesh {
  const r = rng(seed), a = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) a.set([r() * 2 - 1, r(), r(), r()], i * 4)
  const g = quadGeometry(n)
  g.setAttribute('aRand', new THREE.InstancedBufferAttribute(a, 4))
  const m = fxMaterial(env, { ...grid.uniforms, ...shared }, {
    ...PREMUL,
    vertexShader: /* glsl */ `
      ${GRID_GLSL}
      attribute vec4 aRand; uniform float uTime, uFront, uSink;
      varying vec2 vUv; varying float vA, vSeed, vOccl;
      #include <fog_pars_vertex>
      void main(){
        float cyc = fract(uTime * (0.22 + aRand.z * 0.35) + aRand.w);
        bool tongue = aRand.y < 0.4;
        float s, h, size, alpha;
        float k = aRand.x * (tongue ? 0.75 : 1.0);
        if (tongue) { s = uFront - 3.0 + cyc * (7.0 + aRand.z * 11.0); h = 0.2 + cyc * 1.1; size = 0.6 + cyc * 1.7; alpha = 0.6; }
        else { s = uFront - 3.0 - aRand.z * 34.0 + cyc * 8.0; h = 0.0; size = 3.0 + cyc * 6.0; alpha = 0.62; }
        Spot sp = trackAt(s, k);
        // in a tube "above" runs into the middle, so veils stay inside it
        if (!tongue) h = sp.H * mix(0.4 + aRand.y * 0.95 + cyc * 0.45, 0.15 + aRand.y * 0.5, sp.cave);
        size *= clamp(sp.H / 24.0, 0.4, 1.0) * mix(1.0, 0.7, sp.cave);
        alpha *= mix(1.0, 0.55, sp.cave);
        vec4 mvPosition = modelViewMatrix * vec4(sp.p + sp.n * (h - uSink), 1.0);
        float big = size / max(-mvPosition.z, 1.0);
        size *= min(1.0, 0.45 / max(big, 1e-4));
        vA = alpha * smoothstep(0.0, 0.15, cyc) * (1.0 - smoothstep(0.6, 1.0, cyc)) * smoothstep(1.5, 8.0, -mvPosition.z);
        float an = aRand.w * 6.28 + uTime * (aRand.z - 0.5);
        vUv = position.xy; vSeed = aRand.w * 50.0;
        vec2 c = mat2(cos(an), sin(an), -sin(an), cos(an)) * position.xy;
        mvPosition.xy += c * size * vec2(1.0, tongue ? 0.55 : 1.0);
        vOccl = 0.75 + 0.25 * aRand.y;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      uniform float uTime;
      varying vec2 vUv; varying float vA, vSeed, vOccl;
      #include <fog_pars_fragment>
      void main(){
        float d = dot(vUv, vUv);
        if (d > 1.0) discard;
        float nz = vnoise(vec3(vUv * 3.0, vSeed + uTime * 0.6)) * 0.55 + vnoise(vec3(vUv * 8.0, vSeed - uTime)) * 0.3
          + vnoise(vec3(vUv * 19.0, vSeed)) * 0.15;
        float a = smoothstep(0.0, 0.4, (1.0 - d) * 1.4 * nz - 0.2) * vA;
        vec3 N = normalize(vec3(vUv.x, vUv.y + 0.4, 0.6));
        gl_FragColor = vec4(snowLight(N, vOccl), a);
        ${OUT}
        gl_FragColor.rgb *= a;
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return mesh
}

/** The whole wall: lobes, inner curtain and veils. Position of the group = grid origin. */
export function createWall(env: Env, grid: TrackGrid, shared: AvalancheUniforms, quality: Quality, seed: number): THREE.Group {
  const c = COUNTS[quality], group = new THREE.Group()
  group.name = 'avalanche'
  group.add(lobes(env, grid, shared, c.lobes, seed + 91), curtain(env, grid, shared), haze(env, grid, shared, c.haze, seed + 92))
  return group
}
