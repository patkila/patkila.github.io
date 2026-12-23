import * as THREE from 'three'
import type { Game, System } from '../contract.ts'
import { damp, lerp, smoothstep } from '../util/math.ts'
import { patchFog } from './atmosphere.ts'
import { createDome } from './dome.ts'
import { createLights } from './lights.ts'
import { createMountains } from './mountains.ts'
import { noiseTexture } from './noise.ts'
import { createPost, type Look } from './post.ts'
import { caveSpans, type Span } from '../terrain/profile.ts'

const SUN = new THREE.Vector3(-0.55, 0.36, -0.72).normalize()
const HAZE = new THREE.Color(0.46, 0.59, 0.84), CAVE_HAZE = new THREE.Color(0.003, 0.045, 0.085)
const FOG_DENSITY = 0.0015, CAVE_DENSITY = 0.011
const EXPOSURE = 0.9, CAVE_EXPOSURE = 1.25

/**
 * Sky, light, atmosphere and the final image. main calls `update` with the other systems, then `render`
 * once the camera is placed. Owns renderer size, pixel ratio, shadow settings, scene.fog and game.env.
 */
export function createSky(game: Game): System & { render(dt: number): void; resize(w: number, h: number): void } {
  const { renderer, scene, camera, env, player, quality } = game
  const manual = new URLSearchParams(location.search).has('manual')
  env.sunDir.value.copy(SUN)
  env.sunColor.value.setRGB(1.0, 0.73, 0.45)
  env.skyColor.value.setRGB(0.34, 0.52, 0.92)
  env.fogColor.value.copy(HAZE)
  env.fogDensity.value = FOG_DENSITY
  env.wind.value.set(3, 0, 1)
  patchFog(SUN)

  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const fog = new THREE.FogExp2(0, FOG_DENSITY)
  fog.color = env.fogColor.value
  scene.fog = fog
  scene.background = null

  const camXZ = new THREE.Vector2()
  const uniforms = { uNoise: { value: noiseTexture() }, uCam: { value: camXZ }, uTime: env.time, uHaze: { value: HAZE } }
  const dome = createDome(env.sunDir.value, uniforms)
  const mountains = createMountains(env.sunDir.value, uniforms, game.track.seed, quality)
  scene.add(dome, mountains.object)

  // environment map from our own sky, so ice and horns reflect it
  const pmrem = new THREE.PMREMGenerator(renderer)
  const bake = new THREE.Scene()
  bake.add(new THREE.Mesh(dome.geometry, dome.material))
  dome.material.uniforms['uSunPower']!.value = 0.15
  scene.environment = pmrem.fromScene(bake, 0, 0.1, 100).texture
  dome.material.uniforms['uSunPower']!.value = 1
  pmrem.dispose()

  const lights = createLights(game)
  const post = createPost(renderer, quality)
  const look: Look = { exposure: EXPOSURE, bloom: 0, rays: 0, sunUv: new THREE.Vector2(), blur: 0, fringe: 0, time: 0,
    hero: new THREE.Vector4(0.5, 0.4, 0.1, 0.2), mirror: 0, mirrorRect: new THREE.Vector4(), ratio: 1,
  }

  // ---- resolution
  const maxRatio = quality === 'low' ? 1 : Math.min(devicePixelRatio, 1.5)
  const minRatio = Math.min(0.7, maxRatio)
  let ratio = maxRatio, width = innerWidth, height = innerHeight
  let last = 0, frame = 16.7, held = 0
  const resize = (w: number, h: number) => {
    width = w; height = h
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h)
    post.resize(Math.floor(w * ratio), Math.floor(h * ratio))
  }
  const adapt = () => {
    const now = performance.now(), ms = now - last
    last = now
    if (ms > 100) return // tab switch or first frame
    frame += (ms - frame) * 0.05
    held += ms / 1000
    const next = frame > 20 && held > 1 ? ratio - 0.15 : frame < 17.5 && held > 5 ? ratio + 0.1 : ratio
    const clamped = Math.min(Math.max(next, minRatio), maxRatio)
    if (clamped === ratio) return
    ratio = clamped
    held = 0
    resize(width, height)
  }

  // ---- cave and impacts
  let cave = 0, exposure = EXPOSURE, fringe = 0, snap = true
  game.events.on('land', (e) => { fringe = Math.max(fringe, smoothstep(5, 16, e.impact)) })
  game.events.on('crash', () => { fringe = 1 })
  const caveAt = (s: number) => (game.track.cave(s - 8) + game.track.cave(s) + game.track.cave(s + 10)) / 3

  // daylight spills in near an exit: fog and lights turn outdoor early, so the landscape ahead is finished
  let spans: Span[] = [], spansAt = -Infinity
  const beforeExit = (s: number) => {
    if (Math.abs(s - spansAt) > 100) { spans = caveSpans(game.track, s - 20, s + 200); spansAt = s }
    let open = 1
    for (const p of spans) if (s > p.in && s < p.out + 1) open = smoothstep(12, 55, p.out - s)
    return open
  }

  const sunPos = new THREE.Vector3(), forward = new THREE.Vector3(), feet = new THREE.Vector3(), head = new THREE.Vector3()

  // the hero's outline on screen: hooves to hat
  const frameHero = () => {
    feet.copy(player.pos).addScaledVector(player.up, -0.1).project(camera)
    head.copy(player.pos).addScaledVector(player.up, 2.3).project(camera)
    const ry = Math.max(Math.hypot((head.x - feet.x) * camera.aspect, head.y - feet.y) * 0.25, 0.04)
    look.hero.set((feet.x + head.x) * 0.25 + 0.5, (feet.y + head.y) * 0.25 + 0.5, (ry * 0.9) / camera.aspect, ry * 1.15)
  }

  // ---- rear-view mirror: skip what it cannot see or must not show (goat fur is the dearest thing in the scene)
  let unseen: THREE.Object3D[] | null = null
  let warm = false // draw the mirror once while nothing shows it, so buffers and programs exist before it appears
  const findUnseen = () => scene.children.filter((o) => {
    const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms
    // fx gives no names: its lens overlay and camera-wrapped snowfall are told apart by their uniforms
    return o.name === 'goat' || o.name === 'rider' || !!u && ('uBury' in u || 'uCamVel' in u)
  })
  const shown: boolean[] = []
  const drawMirror = (to: THREE.WebGLRenderTarget) => {
    const { camera: eye, rect } = game.mirror
    const aspect = rect.w > 0 && rect.h > 0 ? rect.w / rect.h : 16 / 7
    if (eye.aspect !== aspect || eye.far !== camera.far) {
      eye.aspect = aspect
      eye.far = camera.far // the far range lies beyond the contract's default
      eye.updateProjectionMatrix()
    }
    unseen ??= findUnseen()
    unseen.forEach((o, i) => { shown[i] = o.visible; o.visible = false })
    eye.updateMatrixWorld()
    camXZ.set(eye.position.x % 4096, eye.position.z % 4096)
    mountains.follow(eye)
    mountains.object.updateMatrixWorld(true)
    renderer.shadowMap.autoUpdate = false
    scene.matrixWorldAutoUpdate = false
    renderer.setRenderTarget(to)
    renderer.render(scene, eye)
    renderer.shadowMap.autoUpdate = true
    scene.matrixWorldAutoUpdate = true
    unseen.forEach((o, i) => { o.visible = shown[i]! })
    mountains.follow(camera)
    camXZ.set(camera.position.x % 4096, camera.position.z % 4096)
  }

  return {
    reset() {
      snap = true
      spansAt = -Infinity
      fringe = 0
      last = 0
    },
    update(dt) {
      env.time.value += dt
      const target = caveAt(player.s)
      cave = snap ? target : damp(cave, target, 4, dt)
      env.cave.value = cave
      // the eye adapts: slowly into the dark, a bit faster into glare, so the exit flashes
      const want = lerp(EXPOSURE, CAVE_EXPOSURE, cave)
      exposure = snap ? want : damp(exposure, want, want > exposure ? 0.7 : 0.8, dt)
      snap = false
      const dark = cave * beforeExit(player.s)
      env.fogColor.value.lerpColors(HAZE, CAVE_HAZE, dark)
      env.fogDensity.value = fog.density = lerp(FOG_DENSITY, CAVE_DENSITY, dark)
      lights.update(dark)
      fringe = damp(fringe, 0, 6, dt)
    },
    render() {
      if (!manual) adapt()
      camera.updateMatrixWorld()
      camXZ.set(camera.position.x % 4096, camera.position.z % 4096)
      mountains.follow(camera)
      lights.follow()

      camera.getWorldDirection(forward)
      sunPos.copy(env.sunDir.value).multiplyScalar(1000).add(camera.position).project(camera)
      look.sunUv.set(sunPos.x * 0.5 + 0.5, sunPos.y * 0.5 + 0.5)
      const inView = forward.dot(env.sunDir.value) > 0
        ? smoothstep(1.9, 0.9, Math.max(Math.abs(sunPos.x), Math.abs(sunPos.y))) : 0
      const glare = Math.max(exposure - lerp(EXPOSURE, CAVE_EXPOSURE, cave), 0)
      look.exposure = exposure
      // the title is a portrait against the sunlit panorama, with a touch of lens bloom
      look.bloom = (game.phase === 'title' ? 0.3 : 0.16) + cave * 0.1 + glare * 2.2
      look.rays = inView * (1 - cave) * 0.45
      look.blur = game.phase === 'run' ? smoothstep(24, 46, player.speed) : 0
      look.fringe = fringe
      look.time = env.time.value % 64
      frameHero()

      const { show, rect } = game.mirror
      const w = rect.w || width * 0.26, h = rect.h || w * 7 / 16
      // 0.7 of full resolution, no MSAA: soft enough to be cheap, sharp enough to read the slide
      post.sizeMirror(Math.round(w * ratio * 0.7), Math.round(h * ratio * 0.7))
      look.mirror = show
      look.ratio = ratio
      look.mirrorRect.set(rect.x / width, 1 - (rect.y + h) / height, w / width, h / height)
      if (!warm) look.rays ||= 1e-6 // the shaft pass would otherwise compile when the sun first shows
      post.render(scene, camera, look, show > 0 || !warm ? drawMirror : null)
      warm = true
    },
    resize,
  }
}
