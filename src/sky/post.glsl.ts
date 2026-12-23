export const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`

// Soft-knee threshold on exposed luminance: only sun, sparkles, glows and hot speculars pass. min() stops fireflies.
export const BRIGHT = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uExposure; varying vec2 vUv;
void main() {
  vec3 c = vec3( 0.0 );
  for ( int i = 0; i < 4; i++ ) {
    vec2 o = vec2( i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0 ) * uTexel;
    c += min( max( texture2D( tSrc, vUv + o ).rgb, 0.0 ), vec3( 24.0 ) ) * 0.25;
  }
  float l = max( max( c.r, c.g ), c.b ) * uExposure;
  float knee = clamp( l - 0.85, 0.0, 0.7 );
  float w = max( knee * knee / 1.4, l - 1.2 ) / max( l, 1e-4 );
  gl_FragColor = vec4( c * w, 1.0 );
}`

export const DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec3 c = texture2D( tSrc, vUv ).rgb * 0.5;
  c += texture2D( tSrc, vUv + uTexel ).rgb * 0.125;
  c += texture2D( tSrc, vUv - uTexel ).rgb * 0.125;
  c += texture2D( tSrc, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb * 0.125;
  c += texture2D( tSrc, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb * 0.125;
  gl_FragColor = vec4( c, 1.0 );
}`

export const UP = /* glsl */ `
uniform sampler2D tSrc, tAdd; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec3 c = vec3( 0.0 );
  c += texture2D( tSrc, vUv + uTexel * vec2( 1.0, 0.0 ) ).rgb + texture2D( tSrc, vUv - uTexel * vec2( 1.0, 0.0 ) ).rgb;
  c += texture2D( tSrc, vUv + uTexel * vec2( 0.0, 1.0 ) ).rgb + texture2D( tSrc, vUv - uTexel * vec2( 0.0, 1.0 ) ).rgb;
  c = c * 0.125 + texture2D( tSrc, vUv ).rgb * 0.5;
  gl_FragColor = vec4( c * 0.75 + texture2D( tAdd, vUv ).rgb, 1.0 );
}`

// March from each pixel towards the sun through the bright image; occluders leave gaps, which become shafts.
export const RAYS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uSun; varying vec2 vUv;
void main() {
  vec2 step = ( uSun - vUv ) / 32.0;
  vec2 p = vUv;
  vec3 sum = vec3( 0.0 );
  float w = 1.0;
  for ( int i = 0; i < 32; i++ ) {
    vec3 s = texture2D( tSrc, p ).rgb;
    float near = 1.0 - smoothstep( 0.05, 0.35, length( ( p - uSun ) * vec2( 1.7, 1.0 ) ) );
    sum += min( s, vec3( 6.0 ) ) * near * w;
    w *= 0.94;
    p += step;
  }
  gl_FragColor = vec4( sum / 14.0, 1.0 );
}`

export const FINAL = /* glsl */ `
uniform sampler2D tScene, tBloom, tRays, tMirror;
uniform vec4 uHero, uMirrorRect; // hero ellipse: centre, radii; mirror: left, bottom, width, height (all in uv)
uniform vec2 uRes;
uniform float uMirror, uRatio;
uniform float uExposure, uBloom, uRays, uBlur, uFringe, uTime;
varying vec2 vUv;

vec3 rrt( vec3 v ) { return ( v * ( v + 0.0245786 ) - 0.000090537 ) / ( v * ( 0.983729 * v + 0.4329510 ) + 0.238081 ); }
vec3 aces( vec3 c ) {
  const mat3 i = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 );
  const mat3 o = mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 );
  return clamp( o * rrt( i * ( c / 0.6 ) ), 0.0, 1.0 );
}

void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot( d, d );
  vec3 col = texture2D( tScene, vUv ).rgb;
#ifdef MOTION_BLUR
  // goat and rider stay sharp at any speed
  float amount = uBlur * smoothstep( 0.05, 0.4, r2 ) * smoothstep( 1.0, 1.6, length( ( vUv - uHero.xy ) / uHero.zw ) ) * 0.07;
  if ( amount > 0.0005 ) {
    float jitter = fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( 0.0671, 0.00584 ) ) ) );
    for ( int i = 1; i < 8; i++ ) col += texture2D( tScene, vUv - d * amount * ( float( i ) - 0.5 + jitter ) / 7.0 ).rgb;
    col /= 8.0;
  }
#endif
  if ( uFringe > 0.01 ) {
    vec2 o = d * uFringe * 0.014 * ( 0.3 + r2 * 3.0 );
    col.r = mix( col.r, texture2D( tScene, vUv + o ).r, 0.85 );
    col.b = mix( col.b, texture2D( tScene, vUv - o ).b, 0.85 );
  }
  col += texture2D( tBloom, vUv ).rgb * uBloom;
  col += texture2D( tRays, vUv ).rgb * uRays * vec3( 1.0, 0.78, 0.52 );
  // rear-view mirror: flipped like a real one, rounded, with a shaded inner edge; same exposure and grade
  if ( uMirror > 0.0 ) {
    vec2 half_ = uMirrorRect.zw * uRes * 0.5;
    vec2 q = ( vUv - uMirrorRect.xy - uMirrorRect.zw * 0.5 ) * uRes;
    float radius = 18.0 * uRatio;
    vec2 e = abs( q ) - half_ + radius;
    float sdf = length( max( e, 0.0 ) ) + min( max( e.x, e.y ), 0.0 ) - radius;
    if ( sdf < 0.5 ) {
      vec2 muv = ( vUv - uMirrorRect.xy ) / uMirrorRect.zw;
      vec3 m = texture2D( tMirror, vec2( 1.0 - muv.x, muv.y ) ).rgb;
      m *= 1.0 - 0.55 * smoothstep( -22.0 * uRatio, 0.0, sdf );
      col = mix( col, m, uMirror * clamp( 0.5 - sdf, 0.0, 1.0 ) );
    }
  }
  col = aces( col * uExposure );
  col = pow( col, vec3( 1.0 / 2.2 ) );

  // grade: blue shadows, warm highlights, gentle S curve, a touch of saturation
  float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
  col += vec3( -0.018, 0.002, 0.034 ) * ( 1.0 - smoothstep( 0.05, 0.6, l ) );
  col += vec3( 0.022, 0.006, -0.022 ) * smoothstep( 0.5, 0.95, l );
  col = mix( col, col * col * ( 3.0 - 2.0 * col ), 0.16 );
  col = mix( vec3( dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ) ), col, 1.08 );
  col *= 1.0 - 0.18 * smoothstep( 0.18, 0.55, r2 );
  col += ( fract( sin( dot( gl_FragCoord.xy + uTime, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
  gl_FragColor = vec4( col, 1.0 );
}`
