import * as THREE from 'three'

/** Height of the cloud sea below the camera, metres. */
export const CLOUD_Y = -430

const glslVec = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`

let patched = false

/**
 * Sun in-scatter for every fogged material. Call once before the first compile; the sun never moves,
 * so its direction is baked into the chunk instead of needing a uniform on every material.
 * The tint multiplies fogColor, so dark cave fog stays dark.
 */
export function patchFog(sunDir: THREE.Vector3): void {
  if (patched) return
  patched = true
  const C = THREE.ShaderChunk
  C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogDir;')
  C.fog_vertex = C.fog_vertex.replace(
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = - mvPosition.z;\n\tvFogDir = mvPosition.xyz * mat3( viewMatrix );',
  )
  C.fog_pars_fragment = C.fog_pars_fragment.replace(
    'varying float vFogDepth;',
    `varying float vFogDepth;\n\tvarying vec3 vFogDir;\n\t${inscatter(sunDir)}`,
  )
  C.fog_fragment = C.fog_fragment.replace('fogColor, fogFactor', 'sunScatter( fogColor, normalize( vFogDir ) ), fogFactor')
}

/** GLSL: the horizon haze colour seen along dir. Shared by fog, dome and mountains so they meet seamlessly. */
export const inscatter = (sunDir: THREE.Vector3) => /* glsl */ `
vec3 sunScatter( vec3 base, vec3 dir ) {
  float s = max( dot( dir, ${glslVec(sunDir)} ), 0.0 );
  return base * ( 1.0 + vec3( 0.55, 0.22, -0.08 ) * s * s * s + vec3( 0.55, 0.3, 0.05 ) * pow( s, 24.0 ) );
}`

/** GLSL: the valley cloud sea hit by a downward ray. Needs uNoise, uCam (camera xz, wrapped), uTime, uHaze. */
export const cloudSea = (sunDir: THREE.Vector3) => /* glsl */ `
uniform sampler2D uNoise;
uniform vec2 uCam;
uniform float uTime;
uniform vec3 uHaze;
${inscatter(sunDir)}
vec3 cloudSea( vec3 dir ) {
  float dist = ${(-CLOUD_Y).toFixed(1)} / max( -dir.y, 0.015 );
  vec2 p = ( uCam + dir.xz * dist + uTime * vec2( 6.0, 2.0 ) ) / 4096.0;
  float a = texture2D( uNoise, p ).r * 0.7 + texture2D( uNoise, p * 4.0 ).g * 0.3;
  vec2 toSun = normalize( ${glslVec(sunDir)}.xz ) * 0.012;
  float b = texture2D( uNoise, p + toSun ).r * 0.7 + texture2D( uNoise, ( p + toSun ) * 4.0 ).g * 0.3;
  float lit = clamp( 0.5 + ( a - b ) * 5.0, 0.0, 1.0 );
  vec3 col = mix( vec3( 0.30, 0.40, 0.62 ), vec3( 0.92, 0.78, 0.70 ), lit ) * mix( 0.75, 1.1, smoothstep( 0.25, 0.75, a ) );
  float haze = 1.0 - exp( -dist / 7000.0 );
  return mix( col, sunScatter( uHaze, dir ), max( haze, smoothstep( 0.07, 0.0, -dir.y ) ) );
}`
