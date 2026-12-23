import * as THREE from 'three'
import { cloudSea } from './atmosphere.ts'

/**
 * Sky dome: gradient, sun, cirrus, contrail and the cloud sea below the horizon. Drawn at the far plane after
 * opaques. uSunPower is lowered for the environment-map bake to avoid fireflies.
 */
export function createDome(sunDir: THREE.Vector3, uniforms: Record<string, THREE.IUniform>): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...uniforms, uSun: { value: sunDir }, uSunPower: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
        gl_Position = p.xyww;
        gl_Position.z *= 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uSunPower;
      varying vec3 vDir;
      ${cloudSea(sunDir)}

      void main() {
        vec3 d = normalize( vDir );
        float h = max( d.y, 0.0 );
        float s = max( dot( d, uSun ), 0.0 );

        vec3 col = mix( vec3( 0.13, 0.33, 0.74 ), vec3( 0.016, 0.062, 0.27 ), smoothstep( 0.08, 0.68, h ) );
        vec3 horizon = sunScatter( uHaze, d );
        col = mix( col, horizon, exp( -h * 11.0 ) );
        col += vec3( 0.30, 0.17, 0.07 ) * pow( s, 6.0 );

        if ( d.y > 0.02 ) {
          vec2 p = d.xz / ( d.y + 0.12 );
          // cirrus: noise stretched hard along the wind, broken up by a second field
          vec2 q = vec2( p.x * 0.8 + p.y * 0.6, -p.x * 0.6 + p.y * 0.8 );
          vec2 warp = texture2D( uNoise, q * 0.13 + 0.31 ).ba - 0.5;
          float streak = texture2D( uNoise, vec2( q.x * 0.055 + uTime * 0.0006, q.y * 0.34 ) + warp * 0.12 ).g;
          float fine = texture2D( uNoise, vec2( q.x * 0.21, q.y * 1.1 ) + warp * 0.3 ).b;
          float patchy = smoothstep( 0.42, 0.75, texture2D( uNoise, q * 0.09 + 0.7 ).r );
          float cirrus = smoothstep( 0.46, 0.95, streak * 0.75 + fine * 0.35 ) * patchy * smoothstep( 0.02, 0.18, d.y );
          col = mix( col, vec3( 0.85, 0.82, 0.86 ) + vec3( 0.7, 0.4, 0.15 ) * pow( s, 4.0 ), cirrus * 0.75 );

          // contrail: a thin, slowly dispersing line on a great circle
          vec3 n = normalize( vec3( 0.35, 0.82, 0.45 ) );
          float off = dot( d, n ) - 0.17 + ( texture2D( uNoise, p * 0.7 ).r - 0.5 ) * 0.008;
          float along = dot( d, normalize( cross( n, vec3( 0.0, 1.0, 0.0 ) ) ) );
          float age = smoothstep( -0.55, 0.55, along );
          float trail = exp( -off * off / mix( 0.0000025, 0.00006, age ) ) * smoothstep( 0.6, 0.5, along ) * smoothstep( -0.75, -0.2, along );
          col = mix( col, vec3( 1.0, 0.93, 0.88 ), trail * ( 0.75 - age * 0.5 ) );
        }

        col += vec3( 1.0, 0.72, 0.42 ) * ( pow( s, 180.0 ) * 0.55 + pow( s, 1600.0 ) * 2.0 ) * uSunPower;
        col += vec3( 1.0, 0.86, 0.62 ) * smoothstep( 0.99984, 0.99991, s ) * 40.0 * uSunPower;
        // 22 degree halo, barely there
        float halo = ( s - 0.927 ) * 140.0;
        col += vec3( 0.05, 0.036, 0.028 ) * exp( -halo * halo );

        if ( d.y < 0.0 ) col = mix( col, cloudSea( d ), smoothstep( 0.0, -0.012, d.y ) );
        gl_FragColor = vec4( col, 1.0 );
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1000
  return mesh
}
