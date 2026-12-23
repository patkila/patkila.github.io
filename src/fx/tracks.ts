import * as THREE from 'three'
import type { Env } from '../contract.ts'
import { createContact, type Track } from '../track.ts'
import { fxMaterial, NOISE, OUT, PREMUL } from './glsl.ts'

const PRINTS = 360
const SEGMENTS = 220
const ACROSS = [-1, -0.55, 0, 0.55, 1]
const FADE = 'uniform float uDist; float age(float born){ return 1.0 - smoothstep(90.0, 125.0, uDist - born); }'

/** Shading of a dent from its rim-to-centre profile: blue shadow on the sunward wall, lit far wall and raised lip. */
const DENT = /* glsl */ `
vec4 dent(float r, float slopeToSun, float alpha){
  float wall = smoothstep(1.0, 0.45, r), lip = smoothstep(1.0, 0.82, r) * smoothstep(0.6, 0.8, r);
  float lit = clamp(slopeToSun, -1.0, 1.0);
  vec3 col = mix(skyColor * 0.52, skyColor * 0.9, smoothstep(-0.6, 0.6, lit));
  col = mix(col, vec3(1.15) * sunColor, max(lit, 0.0) * 0.6 + lip * max(-lit, 0.0));
  float a = (wall * (0.55 + 0.25 * abs(lit)) + lip * 0.75) * alpha;
  return vec4(col, a);
}
`

/**
 * Marks left in the snow. `print` per hoof contact, `groove` while carving or braking; both conform to
 * track.surface and fade about 120 m behind (`setDistance`). On ice they become thin white scratches.
 */
export function createTracks(env: Env, track: Track) {
  const uDist = { value: 0 }
  const group = new THREE.Group()
  const contact = createContact()

  // hoofprints: a small grid per print, each vertex placed on the surface
  const NV = 9
  const pPos = new Float32Array(PRINTS * NV * 3), pData = new Float32Array(PRINTS * NV * 4), pSun = new Float32Array(PRINTS * NV * 2)
  const groundGeometry = (pos: Float32Array<ArrayBuffer>, data: Float32Array<ArrayBuffer>, sun: Float32Array<ArrayBuffer>, index: number[]) => {
    const g = new THREE.BufferGeometry()
    for (const [name, array, size] of [['position', pos, 3], ['aData', data, 4], ['aSun', sun, 2]] as const) {
      g.setAttribute(name, new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage))
    }
    g.setIndex(index)
    return g
  }
  const material = (body: string) => fxMaterial(env, { uDist }, {
    ...PREMUL,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute vec4 aData; attribute vec2 aSun;
      varying vec4 vData; varying vec2 vSun; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vData = aData; vSun = aSun; vW = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec3 sunColor, skyColor;
      varying vec4 vData; varying vec2 vSun; varying vec3 vW;
      #include <fog_pars_fragment>
      ${FADE}
      ${DENT}
      void main(){
        vec4 c;
        ${body}
        if (c.a < 0.01) discard;
        gl_FragColor = c;
        ${OUT}
        gl_FragColor.rgb *= c.a;
      }`,
  })
  const pIndex: number[] = []
  for (let i = 0; i < PRINTS; i++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const a = i * NV + y * 3 + x
    pIndex.push(a, a + 1, a + 4, a, a + 4, a + 3)
  }
  const prints = new THREE.Mesh(groundGeometry(pPos, pData, pSun, pIndex), material(/* glsl */ `
    // aData: xy = print coordinates, z = ice, w = distance when made
    vec2 q = vData.xy;
    float fade = age(vData.w);
    if (vData.z > 0.5) {
      float line = smoothstep(0.16, 0.03, abs(q.x - 0.3 + q.y * 0.15)) + smoothstep(0.12, 0.02, abs(q.x + 0.35 - q.y * 0.05));
      c = vec4(0.92, 0.98, 1.0, line * smoothstep(1.0, 0.2, abs(q.y)) * 0.75 * fade * vnoise(vW * 14.0));
    } else {
      // cloven hoof: two toes
      vec2 toe = vec2((abs(q.x) - 0.36) / 0.36, q.y / (0.85 - q.x * q.x * 0.25));
      float r = length(toe) * 0.92 + (vnoise(vW * 11.0) - 0.5) * 0.22;
      c = dent(r, dot(toe, vSun) * 1.6, fade);
    }`))

  // grooves: independent quads strips, one per segment, so the ring buffer never needs stitching
  const W = ACROSS.length, SV = W * 2
  const gPos = new Float32Array(SEGMENTS * SV * 3), gData = new Float32Array(SEGMENTS * SV * 4), gSun = new Float32Array(SEGMENTS * SV * 2)
  const gIndex: number[] = []
  for (let i = 0; i < SEGMENTS; i++) for (let j = 0; j < W - 1; j++) {
    const a = i * SV + j, b = a + W
    gIndex.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const grooves = new THREE.Mesh(groundGeometry(gPos, gData, gSun, gIndex), material(/* glsl */ `
    // aData: x = across -1..1, y = metres along, z = ice, w = distance when made
    float fade = age(vData.w), x = vData.x;
    float rough = vnoise(vW * 5.0) - 0.5;
    if (vData.z > 0.5) {
      float line = smoothstep(0.1, 0.0, abs(x - 0.6 + rough * 0.1)) + smoothstep(0.08, 0.0, abs(x + 0.55 + rough * 0.15));
      c = vec4(0.9, 0.97, 1.0, line * 0.7 * fade * (0.5 + vnoise(vW * 17.0)));
    } else {
      float r = abs(x) + rough * 0.3;
      c = dent(r, sign(x) * vSun.x * smoothstep(0.1, 0.7, abs(x)) * 1.4, fade);
      c.rgb *= 1.0 + (vnoise(vW * 23.0) - 0.5) * 0.25;
    }`))
  for (const m of [prints, grooves]) {
    m.frustumCulled = false
    m.renderOrder = 1
  }
  group.add(prints, grooves)

  const p = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(), n = new THREE.Vector3()
  const lastPos = new THREE.Vector3(), lastSide = new THREE.Vector3()
  let printHead = 0, segHead = 0, run = 0, open = false, lastS = 0, lastU = 0

  /** Writes a surface-conforming vertex at (s, u) plus world offsets. */
  const vertex = (arr: Float32Array, i: number, s: number, u: number) => {
    track.surface(s, u, p, 0.035).sub(group.position).toArray(arr, i * 3)
  }
  const touch = (mesh: THREE.Mesh, first: number, count: number) => {
    for (const name of ['position', 'aData', 'aSun']) {
      const a = mesh.geometry.getAttribute(name) as THREE.BufferAttribute
      a.addUpdateRange(first * a.itemSize, count * a.itemSize)
      a.needsUpdate = true
    }
  }

  return {
    group,
    reset(origin: THREE.Vector3): void {
      group.position.copy(origin)
      printHead = segHead = run = 0
      open = false
      uDist.value = 0
      for (const mesh of [prints, grooves]) for (const name of ['position', 'aData']) {
        const a = mesh.geometry.getAttribute(name) as THREE.BufferAttribute
        ;(a.array as Float32Array).fill(0)
        a.clearUpdateRanges()
        a.addUpdateRange(0, a.array.length)
        a.needsUpdate = true
      }
    },
    setDistance(d: number): void {
      uDist.value = d
    },
    print(pos: THREE.Vector3, fwd: THREE.Vector3, sHint: number, ice: number): void {
      track.project(pos, sHint, contact)
      if (Math.abs(contact.height) > 0.6) return
      const s = contact.s, u = contact.u
      // direction of travel expressed in (s, u)
      track.frame(s, frameTmp)
      const fs = fwd.dot(frameTmp.fwd), fu = fwd.dot(frameTmp.right), len = Math.hypot(fs, fu) || 1
      const cs = fs / len, su = fu / len
      const sun = env.sunDir.value
      const sx = sun.dot(frameTmp.fwd), su2 = sun.dot(frameTmp.right)
      const sunX = -sx * su + su2 * cs, sunY = sx * cs + su2 * su
      const base = printHead * NV
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const qx = x - 1, qy = y - 1, i = base + y * 3 + x
        vertex(pPos, i, s + qy * cs * 0.17 - qx * su * 0.15, u + qy * su * 0.17 + qx * cs * 0.15)
        pData.set([qx, qy, ice, uDist.value], i * 4)
        pSun.set([sunX, sunY], i * 2)
      }
      touch(prints, base, NV)
      printHead = (printHead + 1) % PRINTS
    },
    /** Call every frame; active false ends the current groove. */
    groove(active: boolean, pos: THREE.Vector3, sHint: number, halfWidth: number, ice: number): void {
      if (!active) { open = false; return }
      if (open && pos.distanceToSquared(lastPos) < 0.3) return
      track.project(pos, sHint, contact)
      if (Math.abs(contact.height) > 0.6) { open = false; return }
      const s = contact.s, u = contact.u
      if (open && pos.distanceToSquared(lastPos) < 16) {
        along.subVectors(pos, lastPos).normalize()
        side.crossVectors(along, contact.normal).normalize()
        const base = segHead * SV, len = pos.distanceTo(lastPos)
        const sun = env.sunDir.value
        for (let row = 0; row < 2; row++) {
          const cs = row ? s : lastS, cu = row ? u : lastU, across = row ? side : lastSide
          track.frame(cs, frameTmp)
          n.copy(across)
          const ds = n.dot(frameTmp.fwd), du = n.dot(frameTmp.right) / Math.max(Math.abs(contact.normal.dot(frameTmp.up)), 0.3)
          for (let j = 0; j < W; j++) {
            const i = base + row * W + j, o = ACROSS[j]! * halfWidth
            vertex(gPos, i, cs + ds * o, cu + du * o)
            gData.set([ACROSS[j]!, run + row * len, ice, uDist.value], i * 4)
            gSun.set([sun.dot(n), 0], i * 2)
          }
        }
        run += len
        touch(grooves, base, SV)
        segHead = (segHead + 1) % SEGMENTS
        lastSide.copy(side)
      } else {
        track.frame(s, frameTmp)
        lastSide.copy(frameTmp.right)
      }
      open = true
      lastPos.copy(pos)
      lastS = s
      lastU = u
    },
  }
}

const frameTmp = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() }
