import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, lerp, smoothstep } from '../util/math.ts'
import { horn } from './horns.ts'
import { B, enlarge, EYE, LEGS, type Rig, skinned } from './skeleton.ts'

/** Hard and wet bits: horns, hooves, eyes, lids, mouth, tongue. All skinned to the rig, three draw calls. */

/** Binds a whole geometry to one bone and gives it one colour. */
export function rigid(geo: THREE.BufferGeometry, bone: number, color?: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  g.deleteAttribute('uv')
  const n = g.getAttribute('position').count
  const skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) { skinIndex[i * 4] = bone; skinWeight[i * 4] = 1 }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4))
  if (color !== undefined) paint(g, new THREE.Color(color))
  return g
}
function paint(g: THREE.BufferGeometry, c: THREE.Color): void {
  const n = g.getAttribute('position').count, data = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(data, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(data, 3))
}

/** Grid of rings; point(t, a, out) gives ring t (0..1) at angle a. */
export function loft(rings: number, sides: number, point: (t: number, a: number, out: THREE.Vector3, color: THREE.Color) => void): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], index: number[] = []
  const v = new THREE.Vector3(), c = new THREE.Color()
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= sides; j++) {
    c.set(0xffffff)
    point(i / rings, (j / sides) * Math.PI * 2, v, c)
    pos.push(v.x, v.y, v.z)
    col.push(c.r, c.g, c.b)
    if (i < rings && j < sides) {
      const a = i * (sides + 1) + j, b = a + sides + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function hooves(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  const dark = new THREE.Color(0x191310), worn = new THREE.Color(0x55453a)
  LEGS.forEach((leg, i) => {
    const bone = B[`hoof${i as 0 | 1 | 2 | 3}`]
    const H = leg.joints[4], F = leg.joints[3]
    for (const toe of [-1, 1]) {
      const g = loft(6, 14, (t, a, v, color) => {
        const y = 0.078 * (1 - t)
        const front = Math.sin(a) < 0
        const rx = lerp(0.025, 0.031, t), rz = lerp(0.036, front ? 0.066 : 0.04, t)
        let x = Math.cos(a) * rx
        if (x * toe < -0.008) x = -0.008 * toe // flat faces at the cleft
        v.set(H[0] + toe * (0.022 + 0.007 * t) + x, y, H[2] + lerp(0.014, -0.006, t) + Math.sin(a) * rz * (front ? 1 - 0.1 * Math.abs(Math.cos(a)) : 1))
        color.copy(dark).lerp(worn, smoothstep(0.86, 1, t) + 0.25 * smoothstep(0.1, 0.02, t))
      })
      out.push(rigid(g, bone))
      // sole
      const sole = new THREE.CircleGeometry(0.028, 12).rotateX(Math.PI / 2).scale(0.9, 1, 1.7).translate(H[0] + toe * 0.028, 0.001, H[2] - 0.004)
      sole.computeVertexNormals()
      out.push(rigid(sole, bone, 0x2b221d))
      const claw = new THREE.ConeGeometry(0.011, 0.032, 8).rotateX(Math.PI).rotateX(-0.4).translate(F[0] + toe * 0.015, 0.092, F[2] + 0.038)
      out.push(rigid(claw, bone, 0x221a15))
    }
  })
  return out
}

export const eyeAxis = (side: number) => new THREE.Vector3(side * 0.9, 0.06, -0.43).normalize()
const EYE_R = 0.027 // model scale; enlarged with the head

function eyes(): THREE.BufferGeometry {
  const parts = [-1, 1].map((side) => {
    const g = new THREE.SphereGeometry(EYE_R, 24, 18)
    const axis = eyeAxis(side), right = new THREE.Vector3(0, 1, 0).cross(axis).normalize(), up = axis.clone().cross(right)
    const pos = g.getAttribute('position'), local = new Float32Array(pos.count * 3), v = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize()
      local.set([v.dot(right), v.dot(up), v.dot(axis)], i * 3)
    }
    g.setAttribute('aEye', new THREE.BufferAttribute(local, 3))
    g.translate(side * EYE[0], EYE[1], EYE[2])
    return rigid(g, B.head)
  })
  return enlarge(mergeGeometries(parts))
}

function eyeMaterial(): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0 })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aEye; varying vec3 vEye;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = aEye;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
      .replace('#include <color_fragment>', `
        float r = length(vEye.xy);
        float iris = smoothstep(0.86, 0.8, r) * step(0.0, vEye.z);
        vec2 slit = vec2(vEye.x / 0.55, vEye.y / 0.17);
        float pupil = smoothstep(1.15, 0.85, pow(pow(abs(slit.x), 4.0) + pow(abs(slit.y), 2.0), 0.5)) * step(0.0, vEye.z);
        vec3 amber = mix(vec3(1.0, 0.72, 0.08), vec3(0.62, 0.2, 0.005), smoothstep(0.15, 0.82, r));
        amber *= 0.85 + 0.3 * abs(sin(atan(vEye.y, vEye.x) * 13.0));
        diffuseColor.rgb = mix(vec3(0.16, 0.07, 0.035), amber, iris);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), pupil);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 nv = normalize(normal);
        float glint = smoothstep(0.968, 0.988, dot(nv, normalize(vec3(-0.38, 0.5, 0.78))));
        float glint2 = smoothstep(0.985, 0.996, dot(nv, normalize(vec3(0.3, -0.22, 0.93))));
        totalEmissiveRadiance += diffuseColor.rgb * iris * 0.35 + vec3(1.6) * glint + vec3(0.5) * glint2;
      `)
  }
  return m
}

function flesh(): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = []
  const lidColor = 0x4a3324
  for (const side of [-1, 1]) {
    const c = new THREE.Vector3(side * EYE[0], EYE[1], EYE[2])
    const lid = new THREE.SphereGeometry(EYE_R * 1.13, 20, 7, 0, Math.PI * 2, 0, Math.PI * 0.33)
    lid.rotateZ(-side * 0.18).translate(c.x, c.y, c.z)
    out.push(rigid(lid, side < 0 ? B.lidL : B.lidR, lidColor))
    const axis = eyeAxis(side)
    const rim = new THREE.TorusGeometry(EYE_R * 0.96, 0.0055, 8, 24)
    rim.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis))
    rim.translate(c.x + axis.x * 0.008, c.y + axis.y * 0.008, c.z + axis.z * 0.008)
    out.push(rigid(rim, B.head, 0x35231a))
  }
  const palate = new THREE.SphereGeometry(1, 12, 8).scale(0.027, 0.01, 0.075).rotateX(-0.62).translate(0, 1.262, -0.945)
  out.push(rigid(palate, B.head, 0x3a0d10))
  const floor = new THREE.SphereGeometry(1, 12, 8).scale(0.024, 0.008, 0.07).rotateX(-0.6).translate(0, 1.248, -0.93)
  out.push(rigid(floor, B.jaw, 0x4a1216))
  const teeth = new THREE.BoxGeometry(0.03, 0.013, 0.007, 4, 1, 1).rotateX(-0.6).translate(0, 1.217, -1.0)
  out.push(rigid(teeth, B.jaw, 0xd8c9a0))
  out.push(tongue())
  return enlarge(mergeGeometries(out))
}

/** A flat strap along two bones so it can loll and flap. */
function tongue(): THREE.BufferGeometry {
  const a = new THREE.Vector3(0, 1.253, -0.9), b = new THREE.Vector3(0, 1.212, -1.02)
  const g = loft(12, 10, (t, ang, v) => {
    const w = 0.019 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.55) / 0.45, 2))) + 0.001
    v.lerpVectors(a, b, t)
    v.x += Math.cos(ang) * w
    v.y += Math.sin(ang) * 0.0055 * (1 - 0.5 * t) - Math.cos(ang) ** 2 * -0.002
  }).toNonIndexed()
  paint(g, new THREE.Color(0xc2525c))
  const pos = g.getAttribute('position'), n = pos.count
  const skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const w = smoothstep(-0.945, -0.985, pos.getZ(i))
    skinIndex.set([B.tongue1, B.tongue2, 0, 0], i * 4)
    skinWeight.set([1 - w, w, 0, 0], i * 4)
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4))
  return g
}

export function makeParts(rig: Rig): THREE.SkinnedMesh[] {
  const keratin = mergeGeometries([horn(-1), horn(1), ...hooves()])
  const meshes = [
    skinned(rig, keratin, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 })),
    skinned(rig, flesh(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })),
    skinned(rig, eyes(), eyeMaterial()),
  ]
  for (const m of meshes) { m.castShadow = true; m.receiveShadow = true }
  return meshes
}

