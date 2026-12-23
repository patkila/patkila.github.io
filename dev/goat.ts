import { createGoat } from '../src/goat/index.ts'
import { devGame, fakeRide, orbitCam, run } from './harness.ts'

/**
 * Goat sandbox. Harness switches plus: ?speed=6, ?mode=brake|charge|ram|steerL|steerR|bleat|crash|air|ice|buried,
 * ?mode=ram butts at t=1 and every second after, rammed=hit lands too, stumble=smash without a butt.
 * ?look=head|flank|rump|hoof for close-ups.
 */
const q = new URLSearchParams(location.search)
const game = devGame()
const goat = createGoat(game)
const speed = q.has('speed') ? Number(q.get('speed')) : q.has('still') ? 0 : 22
const mode = q.get('mode')
const p = game.player
let t = 0, next = 1
const smash = (rammed: boolean) => game.events.emit('smash', {
  obstacle: game.obstacles.near(0, 0)[0]!, vel: p.vel, rammed,
})
const force = {
  reset() { t = 0; next = 1 },
  update(dt: number) {
    t += dt
    if (t >= next) {
      next += 1
      if (mode === 'ram' || mode === 'rammed') game.events.emit('ram', {})
      if (mode === 'stumble') smash(false)
    }
    if (mode === 'rammed' && t >= next - 0.8 && t - dt < next - 0.8 && t > 1) smash(true)
    if (mode === 'buried') p.mode = 'buried'
    if (mode === 'brake') p.brake = 1
    if (mode === 'charge') p.jumpCharge = p.crouch = 1
    if (mode === 'ram' || mode === 'rammed') p.ram = t > 1 && (t - 1) % 1 < 0.4 ? 1 : 0
    if (mode === 'steerL') p.steer = -1
    if (mode === 'steerR') p.steer = 1
    if (mode === 'crash') p.mode = 'crash'
    if (mode === 'ice') p.ice = 1
    if (mode === 'bleat' && p.modeTime % 1.5 < 0.02) game.events.emit('bleat', {})
  },
}
const cam = orbitCam(game)
const looks: Record<string, [number[], number[]]> = {
  head: [[0.62, 1.52, -1.45], [0, 1.36, -0.88]],
  flank: [[0.95, 1.0, 0.1], [0.2, 0.82, 0.05]],
  rump: [[0.35, 1.45, 1.5], [0, 0.95, 0.4]],
  hoof: [[0.8, 0.35, -0.9], [0.15, 0.15, -0.38]],
}
const look = looks[q.get('look') ?? '']
const closeCam = {
  reset() {},
  update() {
    const [from, at] = look!
    game.camera.fov = 45
    game.camera.updateProjectionMatrix()
    game.camera.position.set(from![0]!, from![1]!, from![2]!).applyQuaternion(p.quat).add(p.pos)
    game.camera.up.copy(p.up)
    game.camera.lookAt(game.camera.position.clone().set(at![0]!, at![1]!, at![2]!).applyQuaternion(p.quat).add(p.pos))
  },
}
run(game, [fakeRide(game, speed), force, goat, look ? closeCam : cam])
