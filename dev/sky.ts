import * as THREE from 'three'
import { createSky } from '../src/sky/index.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

// Sky sandbox: test spheres ride with a stand-in goat. ?look=down|up|side|sun gives a chase-like camera.
const game = devGame({ lights: false })
const sky = createSky(game)
const balls = new THREE.Group()
;[
  { color: 0x6b4226, roughness: 0.9, metalness: 0 },
  { color: 0xeeeeee, roughness: 0.6, metalness: 0 },
  { color: 0xdddddd, roughness: 0.15, metalness: 1 },
  { color: 0x9fd8ee, roughness: 0.08, metalness: 0.1 },
].forEach((p, i) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 16), new THREE.MeshStandardMaterial(p))
  m.position.set((i - 1.5) * 1.05, 0.55, 0)
  m.castShadow = m.receiveShadow = true
  balls.add(m)
})
game.scene.add(balls)
const follow = { reset() {}, update() { balls.position.copy(game.player.pos); balls.quaternion.copy(game.player.quat) } }

const look = new URLSearchParams(location.search).get('look')
const yaw = look && { down: 0, up: Math.PI, side: -Math.PI / 2, sun: 0.65 }[look]
const t = new THREE.Vector3(), off = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0)
const chase = {
  reset() {},
  update() {
    const p = game.player
    off.set(p.fwd.x, 0, p.fwd.z).normalize().applyAxisAngle(Y, yaw as number)
    t.copy(p.pos).addScaledVector(Y, 1.4)
    game.camera.position.copy(t).addScaledVector(off, -5.5).addScaledVector(Y, look === 'sun' ? 0.2 : 1.6)
    // look along the view direction: downhill pitches down with the slope, uphill up
    const pitch = look === 'sun' ? 0.12 : look === 'down' ? -0.16 : look === 'up' ? 0.14 : -0.04
    game.camera.lookAt(t.copy(game.camera.position).addScaledVector(off, 10).addScaledVector(Y, 10 * pitch))
  },
}
// ?az=radians: a level look at the panorama from 12 m up (0 = downhill, positive = right)
const az = new URLSearchParams(location.search).get('az')
const pano = {
  reset() {},
  update() {
    const a = Number(az), c = game.camera
    c.position.copy(game.player.pos).addScaledVector(Y, 12)
    c.lookAt(t.copy(c.position).add(off.set(Math.sin(a), 0.07, -Math.cos(a))))
  },
}
// ?mirror=1: force the rear-view picture, its camera over the goat looking back uphill
const mirrorOn = new URLSearchParams(location.search).has('mirror')
const rear = {
  reset() {},
  update() {
    if (!mirrorOn) return
    const p = game.player, m = game.mirror
    m.show = 1
    const w = innerWidth * 0.26
    Object.assign(m.rect, { x: (innerWidth - w) / 2, y: 16, w, h: (w * 7) / 16 })
    m.camera.position.copy(p.pos).addScaledVector(Y, 2.2)
    m.camera.lookAt(t.copy(m.camera.position).addScaledVector(p.fwd, -10).addScaledVector(Y, 1.2))
  },
}
sky.resize(innerWidth, innerHeight)
run(game, [fakeRide(game), follow, az !== null ? pano : look ? chase : orbitCam(game), rear, sky], () => sky.render(1 / 60))
