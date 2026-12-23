import * as THREE from 'three'
import type { Quality } from '../contract.ts'
import { cloudSea, CLOUD_Y } from './atmosphere.ts'
import { createPuffs } from './puffs.ts'
import { buildLayer, LAYERS } from './range.ts'

/** The 360 degree Alps. `follow(camera)` each frame keeps them around the viewer with per-layer parallax. */
export function createMountains(sunDir: THREE.Vector3, uniforms: Record<string, THREE.IUniform>, seed: number, quality: Quality) {
  const group = new THREE.Group()
  const layers = LAYERS.map((L, i) => {
    const { parts, peaks } = buildLayer(L, i, seed, sunDir, quality === 'low' ? 0.5 : 1)
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSun: { value: sunDir }, uHazeAmt: { value: L.haze } },
      vertexShader: /* glsl */ `
        attribute vec3 aux;
        varying vec3 vPos, vNormal, vView, vAux;
        void main() {
          vPos = position;
          vNormal = normal;
          vAux = aux;
          vec4 w = modelMatrix * vec4( position, 1.0 );
          vView = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun;
        uniform float uHazeAmt;
        varying vec3 vPos, vNormal, vView, vAux;
        ${cloudSea(sunDir)}

        vec4 detail( vec3 p, vec3 w, float scale ) {
          return texture2D( uNoise, p.zy * scale ) * w.x + texture2D( uNoise, p.xz * scale ) * w.y + texture2D( uNoise, p.xy * scale ) * w.z;
        }

        void main() {
          vec3 dir = normalize( vView );
          vec3 n = normalize( vNormal );
          vec3 w = n * n * n * n;
          w /= w.x + w.y + w.z;
          vec4 a = detail( vPos, w, 1.0 / 390.0 );
          vec4 b = detail( vPos, w, 1.0 / 115.0 );
          vec4 c = detail( vPos, w, 1.0 / 34.0 );
          vec3 bumped = normalize( n + ( b.rgb - 0.5 ) * 0.75 + ( c.rgb - 0.5 ) * 0.6 );
          float height = vPos.y - ( ${CLOUD_Y.toFixed(1)} );
          float gully = vAux.y;

          // tilted strata: snow lies on the ledges and in the couloirs, rock shows where it is too steep
          float bed = vPos.y + vPos.x * 0.16 - vPos.z * 0.09 + ( a.r - 0.5 ) * 150.0 + ( b.g - 0.5 ) * 40.0;
          float ledge = texture2D( uNoise, vec2( bed / 610.0, 0.37 ) ).b;
          float hold = n.y + ( ledge - 0.5 ) * 0.5 + gully * 0.3 + ( b.a - 0.5 ) * 0.3 + ( c.a - 0.5 ) * 0.22
            + smoothstep( 250.0, 900.0, height ) * 0.05;
          float snow = smoothstep( 0.66, 0.72, hold );
          float band = texture2D( uNoise, vec2( bed / 270.0, 0.71 ) ).r;
          vec3 rock = mix( vec3( 0.030, 0.029, 0.036 ), vec3( 0.125, 0.103, 0.092 ), smoothstep( 0.25, 0.75, band * 0.65 + c.g * 0.35 ) );
          // hanging glaciers in the gentle hollows below the crests, broken into blue ice falls where they steepen
          float glacier = smoothstep( 55.0, 130.0, vAux.z + ( a.g - 0.5 ) * 170.0 ) * smoothstep( 0.56, 0.68, n.y ) * smoothstep( 0.42, 0.6, a.b );
          snow = max( snow, glacier );
          float crevasse = smoothstep( 0.60, 0.72, texture2D( uNoise, vec2( bed / 130.0, ( vPos.x - vPos.z ) / 640.0 ) ).g + ( c.r - 0.5 ) * 0.3 );
          float fall = glacier * crevasse * smoothstep( 0.86, 0.68, n.y );
          vec3 snowCol = mix( vec3( 0.84, 0.87, 0.93 ), vec3( 0.30, 0.55, 0.78 ), fall );
          vec3 albedo = mix( rock, snowCol, snow );

          vec3 nl = normalize( mix( bumped, n, snow * 0.72 ) );
          float sun = smoothstep( -0.04, 0.62, dot( nl, uSun ) ) * vAux.x;
          vec3 amb = mix( vec3( 0.05, 0.085, 0.21 ), vec3( 0.12, 0.22, 0.48 ), 0.5 + 0.5 * nl.y ) * ( 1.0 - gully * 0.25 );
          vec3 warm = mix( vec3( 2.05, 1.12, 0.58 ), vec3( 2.15, 1.42, 0.86 ), smoothstep( 500.0, 100.0, height ) );
          vec3 col = albedo * ( warm * sun + amb );

          float haze = uHazeAmt + ( 1.0 - uHazeAmt ) * 0.34 * smoothstep( 420.0, -60.0, height );
          col = mix( col, sunScatter( uHaze, dir ), haze );
          float sea = smoothstep( 190.0, -30.0, height + ( a.r - 0.5 ) * 150.0 + ( b.r - 0.5 ) * 60.0 );
          if ( sea > 0.0 ) col = mix( col, cloudSea( dir ), sea );
          gl_FragColor = vec4( col, 1.0 );
        }`,
    })
    const holder = new THREE.Group()
    for (const geometry of parts) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.renderOrder = 900 + i
      holder.add(mesh)
    }
    group.add(holder)
    return { L, holder, peaks }
  })
  // cumulus wrapped around the two nearest rings
  for (const { L, holder, peaks } of layers.slice(0, 2)) holder.add(createPuffs(peaks, L, sunDir, uniforms, seed))

  return {
    object: group,
    follow(camera: THREE.Camera) {
      const c = camera.position
      for (const { L, holder } of layers) {
        const A = L.parallax
        holder.position.set(c.x - A * Math.sin(c.x / (A * 3)), c.y, c.z - A * Math.sin(c.z / (A * 3)))
      }
    },
  }
}
