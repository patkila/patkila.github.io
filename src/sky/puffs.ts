import * as THREE from 'three'
import { rng } from '../util/math.ts'
import { CLOUD_Y, inscatter } from './atmosphere.ts'
import type { LayerSpec, Peak } from './range.ts'

/** Cumulus billboards hugging the flanks of some peaks: one instanced draw per mountain layer. */
export function createPuffs(peaks: Peak[], L: LayerSpec, sunDir: THREE.Vector3, uniforms: Record<string, THREE.IUniform>, seed: number): THREE.Mesh {
  const r = rng(seed * 53 + L.r0)
  const data: number[] = [] // x, y, z, size
  peaks.forEach((p, i) => {
    if (i % 4 !== 1) return
    const inward = 1 - (p.R * 0.45) / Math.hypot(p.x, p.z)
    const y = CLOUD_Y + 40 + r() * 110 // banks resting on the cloud sea, never cutting a face in half
    const tx = -p.z / Math.hypot(p.x, p.z), tz = p.x / Math.hypot(p.x, p.z)
    const spread = p.R * 0.8
    for (let k = 0; k < 11; k++) {
      const o = (k / 10 - 0.5) * spread + (r() - 0.5) * 90
      const bulge = 1 - (2 * o / (spread + 90)) ** 2
      const size = (40 + 70 * Math.max(bulge, 0) + r() * 40) * (L.r0 / 800) ** 0.6
      data.push(p.x * inward + tx * o, y + size * 0.35 + (r() - 0.5) * 30, p.z * inward + tz * o, size)
    }
  })
  const quad = new THREE.PlaneGeometry(2, 2)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.getAttribute('position'))
  geometry.setAttribute('puff', new THREE.InstancedBufferAttribute(new Float32Array(data), 4))
  geometry.instanceCount = data.length / 4
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...uniforms, uSun: { value: sunDir }, uHazeAmt: { value: L.haze } },
    vertexShader: /* glsl */ `
      attribute vec4 puff;
      varying vec2 vUv;
      varying vec3 vView, vRight;
      varying float vSeed;
      void main() {
        vUv = position.xy;
        vec4 c = modelMatrix * vec4( puff.xyz, 1.0 );
        vec3 fwd = normalize( c.xyz - cameraPosition );
        vRight = normalize( cross( fwd, vec3( 0.0, 1.0, 0.0 ) ) );
        vec3 up = cross( vRight, fwd );
        vec3 w = c.xyz + ( vRight * position.x * 1.35 + up * position.y * 0.85 ) * puff.w;
        vView = w - cameraPosition;
        vSeed = fract( puff.x * 0.0137 + puff.z * 0.0071 );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uHazeAmt;
      uniform vec3 uHaze, uSun;
      varying vec2 vUv;
      varying vec3 vView, vRight;
      varying float vSeed;
      ${inscatter(sunDir)}
      void main() {
        vec3 dir = normalize( vView );
        vec2 p = vUv * 0.22 + vSeed * 7.0 + vec2( uTime * 0.002, 0.0 );
        float n = texture2D( uNoise, p ).r * 0.65 + texture2D( uNoise, p * 3.1 ).g * 0.35;
        float d = length( vUv ) + ( 0.5 - n ) * 1.3;
        float alpha = smoothstep( 0.95, 0.35, d ) * smoothstep( -0.75, -0.25, vUv.y ) * smoothstep( 1.0, 0.8, length( vUv ) );
        if ( alpha < 0.01 ) discard;
        float side = vUv.x * dot( vRight, uSun );
        float light = clamp( 0.45 + side * 0.45 + vUv.y * 0.55 + ( n - 0.5 ) * 1.4, 0.0, 1.0 );
        vec3 col = mix( vec3( 0.30, 0.38, 0.62 ), vec3( 1.05, 0.88, 0.74 ), light );
        col += vec3( 0.9, 0.55, 0.3 ) * pow( max( dot( dir, uSun ), 0.0 ), 8.0 ) * smoothstep( 0.3, 0.9, d );
        col = mix( col, sunScatter( uHaze, dir ), uHazeAmt * 0.9 );
        gl_FragColor = vec4( col, alpha * 0.93 );
      }`,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  return mesh
}
