import * as THREE from 'three'

/**
 * Soft powder clouds: `puffs.burst(pos, vel, n, spread, size, color)`, then `puffs.update(dt)`.
 * Set `focus` to the goat (world space): puffs shrink and thin out near the line from the camera to it.
 */
const MAX = 700

export class Puffs {
  readonly points: THREE.Points
  readonly focus = new THREE.Vector3()
  #pos = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)
  #look = new THREE.BufferAttribute(new Float32Array(MAX * 2), 2) // size, alpha
  #color = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)
  #vel = new Float32Array(MAX * 3)
  #age = new Float32Array(MAX).fill(9)
  #life = new Float32Array(MAX).fill(1)
  #size = new Float32Array(MAX)
  #next = 0
  #alive = false

  constructor() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', this.#pos)
    g.setAttribute('aLook', this.#look)
    g.setAttribute('color', this.#color)
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const x = c.getContext('2d')!
    const grad = x.createRadialGradient(32, 32, 2, 32, 32, 31)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.55, 'rgba(255,255,255,0.55)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = grad
    x.fillRect(0, 0, 64, 64)
    const m = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, depthWrite: false, size: 2.4 })
    const goat = { value: new THREE.Vector3() }
    m.onBeforeCompile = (shader) => {
      shader.uniforms['uGoat'] = goat
      // world diameter is 2.4 * aLook.x / projectionMatrix[1][1]; within 1.2 m of the line it stays under 0.25 m
      shader.vertexShader = 'attribute vec2 aLook;\nuniform vec3 uGoat;\nvarying float vAlpha;\n' + shader.vertexShader
        .replace('gl_PointSize = size;', /* glsl */ `
vec4 pv = modelViewMatrix * vec4(position, 1.0);
float len = length(uGoat);
vec3 dir = uGoat / max(len, 1e-3);
float off = length(pv.xyz - dir * clamp(dot(pv.xyz, dir), 0.0, len + 0.5));
float room = clamp(2.0 * (off - 1.2), 0.25, 1.4);
gl_PointSize = size * min(aLook.x, room * projectionMatrix[1][1] / 2.4);
vAlpha = aLook.y * (0.45 + 0.55 * smoothstep(0.6, 1.8, off)) * smoothstep(1.5, 5.0, -pv.z);`)
      shader.fragmentShader = 'varying float vAlpha;\n' + shader.fragmentShader
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );')
    }
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
    this.points.visible = false
    this.points.name = 'props-powder'
    this.points.onBeforeRender = (_r, _s, camera) => void goat.value.copy(this.focus).applyMatrix4(camera.matrixWorldInverse)
  }

  /** pos and vel are relative to the object's position. */
  burst(pos: THREE.Vector3, vel: THREE.Vector3, n: number, spread: number, size: number, color: THREE.Color): void {
    for (let k = 0; k < n; k++) {
      const i = this.#next
      this.#next = (i + 1) % MAX
      const a = Math.random() * Math.PI * 2, y = Math.random() * 2 - 1, r = Math.sqrt(1 - y * y)
      const dx = Math.cos(a) * r, dz = Math.sin(a) * r, d = Math.random()
      this.#pos.setXYZ(i, pos.x + dx * d * spread, pos.y + y * d * spread, pos.z + dz * d * spread)
      this.#vel[i * 3] = vel.x + dx * spread * 2
      this.#vel[i * 3 + 1] = vel.y + y * spread * 1.5 + 0.8
      this.#vel[i * 3 + 2] = vel.z + dz * spread * 2
      this.#age[i] = 0
      this.#life[i] = 0.7 + Math.random() * 0.8
      this.#size[i] = size * (0.5 + Math.random())
      this.#color.setXYZ(i, color.r, color.g, color.b)
    }
    this.#color.needsUpdate = true
    this.#alive = true
    this.points.visible = true
  }

  update(dt: number): void {
    if (!this.#alive) return
    let any = false
    const drag = Math.exp(-2.5 * dt)
    for (let i = 0; i < MAX; i++) {
      const age = (this.#age[i] = this.#age[i]! + dt)
      const t = age / this.#life[i]!
      if (t >= 1) {
        this.#look.setXY(i, 0, 0)
        continue
      }
      any = true
      const v = this.#vel, k = i * 3
      v[k] = v[k]! * drag
      v[k + 1] = v[k + 1]! * drag - 3.5 * dt
      v[k + 2] = v[k + 2]! * drag
      this.#pos.setXYZ(i, this.#pos.getX(i) + v[k]! * dt, this.#pos.getY(i) + v[k + 1]! * dt, this.#pos.getZ(i) + v[k + 2]! * dt)
      this.#look.setXY(i, this.#size[i]! * (0.6 + 1.4 * t), Math.min(1, 1.4 * (1 - t)) * Math.min(1, age * 20))
    }
    this.#pos.needsUpdate = true
    this.#look.needsUpdate = true
    this.#alive = this.points.visible = any
  }

  clear(): void {
    this.#age.fill(9)
    this.#alive = this.points.visible = false
  }
}
