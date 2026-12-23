import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Env, Quality } from '../contract.ts'
import { rng } from '../util/math.ts'
import type { AvalancheUniforms } from './avalanche.ts'
import { fxMaterial, NOISE, OUT, SNOW_LIGHT } from './glsl.ts'
import { GRID_GLSL, type TrackGrid } from './grid.ts'

type Kind = 'slab' | 'tree' | 'fall'

/** Nothing solid thrown by the slide is drawn closer to the camera than this, metres. */
export const LENS = 6

/**
 * Solid things carried by the avalanche, all instanced and animated in the vertex shader:
 * tumbling slabs/ice at the leading edge, swept pines, and icicles dropping ahead of it in caves.
 */
function swarm(env: Env, grid: TrackGrid, shared: AvalancheUniforms, base: THREE.BufferGeometry, kind: Kind, n: number, seed: number): THREE.Mesh {
  const r = rng(seed), a = new Float32Array(n * 4), b = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    a.set([r() * 2 - 1, r(), r(), r()], i * 4)
    b.set([r() - 0.5, r() - 0.5, r() - 0.5, r()], i * 4)
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', base.getAttribute('position'))
  g.setAttribute('normal', base.getAttribute('normal'))
  g.setAttribute('color', base.getAttribute('color'))
  g.setIndex(base.getIndex())
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4))
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4))
  g.instanceCount = n
  const move = {
    slab: /* glsl */ `
      float cyc = fract(uTime * (0.25 + aA.z * 0.3) + aA.w);
      float s = uFront - 5.0 + cyc * (9.0 + aA.y * 10.0);
      Spot sp = trackAt(s, aA.x * 0.85);
      size = (0.3 + pow(aB.w, 3.0) * 1.5) * clamp(sp.H / 30.0, 0.55, 1.0) * mix(1.0, 0.5, sp.cave) * smoothstep(0.0, 0.1, cyc) * (1.0 - smoothstep(0.85, 1.0, cyc));
      float hop = abs(sin(cyc * 9.42 + aA.y * 6.0)) * (1.0 - cyc * 0.8) * (1.0 + aA.z * 3.5) * mix(1.0, 0.45, sp.cave);
      centre = sp.p + sp.n * (hop + size * 0.45 + step(0.72, aA.y) * sin(cyc * 3.14) * sp.H * 0.55 * aA.z * (1.0 - sp.cave));
      angle = uTime * (3.0 + aA.z * 5.0) + aA.w * 20.0;`,
    tree: /* glsl */ `
      float cyc = fract(uTime * (0.09 + aA.z * 0.07) + aA.w);
      float s = uFront - 12.0 + cyc * 14.0;
      Spot sp = trackAt(s, aA.x * 0.7);
      size = (0.9 + aB.w * 0.7) * (1.0 - sp.cave) * smoothstep(0.0, 0.15, cyc) * (1.0 - smoothstep(0.85, 1.0, cyc));
      centre = sp.p + sp.n * (1.0 + sin(cyc * 3.14) * sp.H * (0.08 + 0.3 * aA.y));
      angle = uTime * (1.2 + aA.z * 2.0) + aA.w * 20.0;`,
    fall: /* glsl */ `
      float cyc = fract(uTime * (0.55 + aA.z * 0.3) + aA.w);
      float s = uFront + 2.0 + aA.y * 26.0;
      Spot sp = trackAt(s, (aA.x < 0.0 ? -1.0 : 1.0) * (0.76 + 0.24 * abs(aA.x)));
      size = (0.35 + aB.w * 0.6) * smoothstep(0.55, 0.9, sp.cave) * (1.0 - smoothstep(0.9, 1.0, cyc));
      float t = cyc * 1.5;
      centre = sp.p + sp.n * 0.5 + vec3(0.0, -7.5 * t * t, 0.0);
      angle = t * aB.x * 3.0;`,
  }[kind]
  const m = fxMaterial(env, { ...grid.uniforms, ...shared }, {
    vertexColors: true,
    vertexShader: /* glsl */ `
      ${GRID_GLSL}
      attribute vec4 aA, aB; uniform float uTime, uFront;
      varying vec3 vN, vCol, vW, vView;
      #include <fog_pars_vertex>
      vec3 turn(vec3 v, vec3 ax, float an){ return v * cos(an) + cross(ax, v) * sin(an) + ax * dot(ax, v) * (1.0 - cos(an)); }
      void main(){
        vec3 centre; float size, angle;
        ${move}
        // nothing carried by the slide may fill the lens: gone completely, never half drawn
        size *= step(${LENS.toFixed(1)}, distance((modelMatrix * vec4(centre, 1.0)).xyz, cameraPosition) - size * ${kind === 'tree' ? '3.0' : '1.5'});
        vec3 ax = normalize(aB.xyz + vec3(0.001, 0.0, 0.0));
        vec3 w = centre + turn(position, ax, angle) * size;
        vN = turn(normal, ax, angle); vCol = color; vW = position * 3.0 + aB.w * 9.0;
        vec4 mvPosition = modelViewMatrix * vec4(w, 1.0);
        vView = (modelMatrix * vec4(w, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}${SNOW_LIGHT}
      varying vec3 vN, vCol, vW, vView;
      #include <fog_pars_fragment>
      void main(){
        float g1 = vnoise(vW * 2.0);
        vec3 N = normalize(vN + (vec3(g1, vnoise(vW * 2.0 + 5.0), vnoise(vW * 2.0 + 9.0)) - 0.5) * 0.7
          + (vec3(vnoise(vW * 7.0), vnoise(vW * 7.0 + 3.0), vnoise(vW * 7.0 + 6.0)) - 0.5) * 0.45);
        vec3 V = -normalize(vView);
        vec3 col = vCol * snowLight(N, 0.85);
        ${kind === 'tree' ? 'col = mix(col, snowLight(N, 0.9), smoothstep(0.45, 0.75, g1 * 0.6 + N.y * 0.4));' : `
        float spec = pow(max(dot(reflect(-V, N), sunDir), 0.0), 40.0);
        col += sunColor * spec * 0.9 + vec3(0.05, 0.16, 0.22) * pow(1.0 - abs(dot(N, V)), 2.0);`}
        ${kind === 'tree' ? '' : 'col = mix(col, snowLight(N, 0.9), smoothstep(0.55, 0.75, vnoise(vW * 4.0) * 0.7 + max(N.y, 0.0) * 0.35) * vCol.r);'}
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  return mesh
}

export function paint(g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count, c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  g.deleteAttribute('uv')
  return g
}

/** Broken slab: a sphere squashed toward a box and dented. */
export function chunkGeometry(seed: number): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, 4)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const g = mergeVertices(ico), p = g.getAttribute('position'), r = rng(seed), v = new THREE.Vector3()
  const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.55 + r() * 0.35 }))
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d
      if (over > 0) v.addScaledVector(c.n, -over)
    }
    v.multiplyScalar(0.86 + r() * 0.24) // rough, broken surface
    p.setXYZ(i, v.x * 1.25, v.y * 0.7, v.z)
  }
  // non-indexed normals keep the fracture faces crisp
  g.computeVertexNormals()
  const flat = g.toNonIndexed(), smooth = flat.getAttribute('normal').clone()
  flat.computeVertexNormals()
  // half way between faceted and smooth: readable fracture faces without a low-poly look
  const n = flat.getAttribute('normal')
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i).add(new THREE.Vector3().fromBufferAttribute(smooth, i)).normalize()
    n.setXYZ(i, v.x, v.y, v.z)
  }
  flat.setIndex([...Array(n.count).keys()])
  return flat
}

/** A pine with ragged, snow-caught boughs. open = false closes the underside, for one lying in full view. */
export function pineGeometry(open = true): THREE.BufferGeometry {
  const r = rng(11)
  const parts = [paint(new THREE.CylinderGeometry(0.1, 0.2, 4.6, 8), 0.14, 0.08, 0.05)]
  for (let i = 0; i < 8; i++) {
    const cone = new THREE.ConeGeometry(1.2 - i * 0.13, 0.85, 19, 2, open)
    const at = cone.getAttribute('position')
    for (let j = 0; j < at.count; j++) {
      if (at.getY(j) > 0.3) continue
      // every bough tip its own length, drooping where it reaches furthest
      const x = at.getX(j), z = at.getZ(j), k = 0.55 + 0.75 * Math.abs(Math.sin(Math.atan2(z, x) * 4.5 + i * 2.3)) * (0.7 + r() * 0.5)
      at.setXYZ(j, x * k, at.getY(j) - (k - 0.8) * 0.3, z * k)
    }
    cone.computeVertexNormals()
    cone.translate(0, -1.1 + i * 0.47, 0)
    const bough = paint(cone, 0.035, 0.09, 0.06), c = bough.getAttribute('color')
    for (let j = 0; j < c.count; j++) if (r() > 0.8) c.setXYZ(j, 0.5, 0.58, 0.68)
    parts.push(bough)
  }
  return mergeGeometries(parts)
}

export function createDebris(env: Env, grid: TrackGrid, shared: AvalancheUniforms, quality: Quality, seed: number): THREE.Group {
  const q = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1
  const group = new THREE.Group()
  const icicle = new THREE.ConeGeometry(0.35, 2.6, 7)
  icicle.rotateX(Math.PI)
  group.add(
    swarm(env, grid, shared, paint(chunkGeometry(seed + 3), 0.93, 0.96, 1), 'slab', Math.round(90 * q), seed + 93),
    swarm(env, grid, shared, paint(chunkGeometry(seed + 4), 0.45, 0.78, 0.95), 'slab', Math.round(30 * q), seed + 94),
    swarm(env, grid, shared, pineGeometry(), 'tree', Math.round(12 * q), seed + 95),
    swarm(env, grid, shared, paint(icicle, 0.55, 0.85, 1), 'fall', Math.round(44 * q), seed + 96),
  )
  return group
}
