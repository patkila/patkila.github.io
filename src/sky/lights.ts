import * as THREE from 'three'
import type { Game } from '../contract.ts'
import { lerp } from '../util/math.ts'

const SHADOW = { low: { size: 1024, half: 16 }, medium: { size: 2048, half: 22 }, high: { size: 4096, half: 30 } }
const HEMI_SKY = new THREE.Color(0.30, 0.48, 1.0), HEMI_GROUND = new THREE.Color(0.55, 0.52, 0.56)
const CAVE_SKY = new THREE.Color(0.12, 0.62, 0.66), CAVE_GROUND = new THREE.Color(0.03, 0.18, 0.30)

/**
 * Fades sun shadows out over the last 8 m of the map, so its border never shows as a hard line.
 * Patches the shared PCF chunk; call before the first compile.
 */
function fadeShadowEdge(half: number): void {
  const C = THREE.ShaderChunk
  if (C.shadowmap_pars_fragment.includes('mapEdge')) return
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('return mix( 1.0, shadow, shadowIntensity );', `vec2 mapEdge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
			shadow = mix( 1.0, shadow, smoothstep( 0.0, ${(4 / half).toFixed(4)}, min( mapEdge.x, mapEdge.y ) ) );
			return mix( 1.0, shadow, shadowIntensity );`)
}

/** Sun (one texel-snapped shadow map centred a little ahead of the camera view), sky ambient and a cave fill. */
export function createLights(game: Game) {
  const { env, scene } = game
  const cfg = SHADOW[game.quality]
  fadeShadowEdge(cfg.half)
  const sun = new THREE.DirectionalLight(0xffffff, 4.4)
  sun.color = env.sunColor.value
  sun.castShadow = true
  const sh = sun.shadow
  sh.mapSize.set(cfg.size, cfg.size)
  // shortcut: one map, no cascades; shadows fade out `half` metres out. Add a second cascade if far slopes look bare.
  Object.assign(sh.camera, { left: -cfg.half, right: cfg.half, top: cfg.half, bottom: -cfg.half, near: 1, far: 220 })
  sh.bias = -0.00008
  sh.normalBias = 0.025
  sh.radius = 2
  const hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, 0.46)
  // always present (intensity 0 outdoors) so no material recompiles at the cave mouth
  const fill = new THREE.DirectionalLight(0xbdf4ff, 0)
  // a small warm lamp that travels with them: rim light on the title, key light against the cave ice.
  // Also always present, and short-ranged so it barely touches the surroundings.
  const key = new THREE.PointLight(0xffd9b0, 0, 6, 1.6)
  scene.add(sun, sun.target, hemi, fill, fill.target, key)

  const right = new THREE.Vector3(), up = new THREE.Vector3(), t = new THREE.Vector3(), look = new THREE.Vector3()
  const texel = (cfg.half * 2) / cfg.size

  return {
    update(cave: number) {
      sun.intensity = lerp(4.4, 0.12, cave)
      hemi.intensity = lerp(0.46, 0.34, cave)
      hemi.color.lerpColors(HEMI_SKY, CAVE_SKY, cave)
      hemi.groundColor.lerpColors(HEMI_GROUND, CAVE_GROUND, cave)
      fill.intensity = 1.1 * cave
      scene.environmentIntensity = lerp(0.55, 0.12, cave)
    },
    /** Call after the camera is final. */
    follow() {
      const dir = env.sunDir.value
      game.camera.getWorldDirection(look)
      t.copy(game.player.pos).addScaledVector(look, cfg.half * 0.55)
      right.set(0, 1, 0).cross(dir).normalize()
      up.crossVectors(dir, right)
      // snap in light space so shadow edges do not crawl
      const x = Math.round(t.dot(right) / texel) * texel, y = Math.round(t.dot(up) / texel) * texel, z = t.dot(dir)
      sun.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(dir, z)
      sun.position.copy(sun.target.position).addScaledVector(dir, 110)
      sun.target.updateMatrixWorld()
      sun.updateMatrixWorld()
      // over the camera's shoulder, so goat and rider still read inside the ice
      fill.target.position.copy(game.player.pos)
      fill.position.copy(game.camera.position).addScaledVector(game.player.up, 2).addScaledVector(game.player.right, -2)
      fill.target.updateMatrixWorld()
      fill.updateMatrixWorld()

      const title = game.phase === 'title'
      look.copy(game.camera.position).sub(game.player.pos).setY(0).normalize()
      right.set(0, 1, 0).cross(look).normalize()
      // title: behind and beside them, seen from the camera. Otherwise: camera side, above the shoulder
      key.position.copy(game.player.pos)
        .addScaledVector(look, title ? -1.3 : 1.5)
        .addScaledVector(right, title ? -1.4 : -0.9)
        .addScaledVector(game.player.up, title ? 1.9 : 2.5)
      key.intensity = title ? 14 : 9 * game.env.cave.value
      key.updateMatrixWorld()
    },
  }
}
