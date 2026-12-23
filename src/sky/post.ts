import * as THREE from 'three'
import type { Quality } from '../contract.ts'
import { BRIGHT, DOWN, FINAL, RAYS, UP, VERT } from './post.glsl.ts'

const CONFIG = {
  low: { samples: 0, base: 4, levels: 3 },
  medium: { samples: 2, base: 2, levels: 4 },
  high: { samples: 4, base: 2, levels: 5 },
}

export interface Look {
  exposure: number
  bloom: number
  rays: number // 0 when the sun is out of view
  sunUv: THREE.Vector2
  blur: number // 0..1 radial motion blur
  fringe: number // 0..1 chromatic aberration
  time: number
  hero: THREE.Vector4 // screen ellipse (uv centre, radii) that motion blur leaves sharp
  mirror: number // 0..1 rear-view opacity
  mirrorRect: THREE.Vector4 // uv: left, bottom, width, height
  ratio: number // drawing-buffer pixels per CSS pixel
}

/** HDR scene target, bloom pyramid, sun shafts and one combined grade/tonemap pass to the screen. */
export function createPost(renderer: THREE.WebGLRenderer, quality: Quality) {
  const cfg = CONFIG[quality]
  const target = (samples = 0, depth = false) =>
    new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer: depth })
  const main = target(cfg.samples, true)
  const down = Array.from({ length: cfg.levels }, () => target())
  const up = Array.from({ length: cfg.levels - 1 }, () => target())
  const rays = target()
  const mirror = target(0, true)
  const res = new THREE.Vector2(1, 1)

  const tri = new THREE.BufferGeometry()
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const quad = new THREE.Mesh(tri)
  quad.frustumCulled = false
  const cam = new THREE.Camera()

  const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string> = {}) =>
    new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false })
  const u = <T>(value: T) => ({ value })
  const bright = mat(BRIGHT, { tSrc: u(main.texture), uTexel: u(new THREE.Vector2()), uExposure: u(1) })
  const downM = mat(DOWN, { tSrc: u<THREE.Texture | null>(null), uTexel: u(new THREE.Vector2()) })
  const upM = mat(UP, { tSrc: u<THREE.Texture | null>(null), tAdd: u<THREE.Texture | null>(null), uTexel: u(new THREE.Vector2()) })
  const raysM = mat(RAYS, { tSrc: u(down[1]!.texture), uSun: u(new THREE.Vector2()) })
  const final = mat(FINAL, {
    tScene: u(main.texture), tBloom: u(up[0]!.texture), tRays: u(rays.texture),
    uExposure: u(1), uBloom: u(0), uRays: u(0), uBlur: u(0), uFringe: u(0), uTime: u(0),
    tMirror: u(mirror.texture), uMirror: u(0), uRatio: u(1), uRes: u(res),
    uHero: u(new THREE.Vector4()), uMirrorRect: u(new THREE.Vector4()),
  }, quality === 'low' ? {} : { MOTION_BLUR: '' })

  const pass = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = material
    renderer.setRenderTarget(to)
    renderer.render(quad, cam)
  }
  const texel = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) =>
    (m.uniforms['uTexel']!.value as THREE.Vector2).set(1 / t.width, 1 / t.height)

  return {
    /** Mirror picture size in pixels; cheap to call every frame, reallocates only on change. */
    sizeMirror(w: number, h: number) {
      if (mirror.width !== w || mirror.height !== h) mirror.setSize(w, h)
    },
    /** Size in drawing-buffer pixels. */
    resize(w: number, h: number) {
      res.set(w, h)
      main.setSize(w, h)
      down.forEach((t, i) => t.setSize(Math.max(1, Math.floor(w / (cfg.base << i))), Math.max(1, Math.floor(h / (cfg.base << i)))))
      up.forEach((t, i) => t.setSize(down[i]!.width, down[i]!.height))
      rays.setSize(down[1]!.width, down[1]!.height)
    },
    /** `drawMirror` runs after the main picture, so it can reuse this frame's matrices and shadow map. */
    render(scene: THREE.Scene, camera: THREE.Camera, look: Look, drawMirror: ((to: THREE.WebGLRenderTarget) => void) | null) {
      renderer.setRenderTarget(main)
      renderer.render(scene, camera)
      drawMirror?.(mirror)

      bright.uniforms['uExposure']!.value = look.exposure
      texel(bright, main)
      pass(bright, down[0]!)
      for (let i = 1; i < down.length; i++) {
        downM.uniforms['tSrc']!.value = down[i - 1]!.texture
        texel(downM, down[i - 1]!)
        pass(downM, down[i]!)
      }
      for (let i = up.length - 1; i >= 0; i--) {
        const src = i === up.length - 1 ? down[i + 1]! : up[i + 1]!
        upM.uniforms['tSrc']!.value = src.texture
        upM.uniforms['tAdd']!.value = down[i]!.texture
        texel(upM, src)
        pass(upM, up[i]!)
      }
      const shafts = quality === 'low' ? 0 : look.rays
      if (shafts > 0) {
        ;(raysM.uniforms['uSun']!.value as THREE.Vector2).copy(look.sunUv)
        pass(raysM, rays)
      }
      const f = final.uniforms
      f['uExposure']!.value = look.exposure
      f['uBloom']!.value = look.bloom
      f['uRays']!.value = shafts
      f['uBlur']!.value = look.blur
      f['uFringe']!.value = look.fringe
      f['uTime']!.value = look.time
      f['uMirror']!.value = look.mirror
      f['uRatio']!.value = look.ratio
      ;(f['uHero']!.value as THREE.Vector4).copy(look.hero)
      ;(f['uMirrorRect']!.value as THREE.Vector4).copy(look.mirrorRect)
      pass(final, null)
    },
  }
}
