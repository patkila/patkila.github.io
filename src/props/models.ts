import * as THREE from 'three'
import { rng } from '../util/math.ts'
import { ball, box, lump, merge, M, part, rod } from './geo.ts'
import { ARCH_HALF } from './placement.ts'

/** Every non-tree prop: origin on the ground, facing -Z, sized to DIMS in placement.ts. */
type G = THREE.BufferGeometry
const SNOW = 0xf2f6ff, WOOD = 0x6b4a2e, DARKWOOD = 0x3d2718, STONE = 0x8a8078

export function rock(variant: number): G {
  const s = 40 + variant * 7
  const main = variant === 0
    ? [lump([0, 0.38, 0], [0.95, 0.8, 0.85], 0.2, s, 0x7a7068, M.rock, 30), lump([0.55, 0.14, 0.45], [0.42, 0.34, 0.4], 0.25, s + 2, 0x70675f, M.rock, 14)]
    : [lump([-0.1, 0.5, 0], [0.75, 1.05, 0.7], 0.24, s, 0x756b63, M.rock, 30), lump([0.55, 0.2, -0.15], [0.55, 0.5, 0.5], 0.22, s + 3, 0x6c645e, M.rock, 18)]
  const cap = lump(variant === 0 ? [0, 1.02, 0] : [-0.1, 1.4, 0], variant === 0 ? [0.55, 0.2, 0.52] : [0.42, 0.2, 0.4], 0.16, s + 5, SNOW, M.snow, 18)
  return merge([...main, cap, lump([0, 0.0, 0], [1.2, 0.17, 1.1], 0.2, s + 9, SNOW, M.snow, 20)])
}

/** Split-rail fence segment, 2.4 m, spanning X. */
export function railFence(): G {
  const p: G[] = []
  for (const x of [-1.15, 1.15]) {
    p.push(rod([x, -0.3, 0], [x * 1.01, 1.18, 0.01], 0.09, 0.075, 0x5c3f28, M.wood, 7), ball([x, 1.21, 0], [0.11, 0.07, 0.11], SNOW, M.snow, 9))
  }
  const rails: Array<[number, number, number]> = [[0.42, 0.05, 0.06], [0.72, -0.06, -0.05], [1.0, 0.03, 0.04]]
  for (const [y, tilt, z] of rails) p.push(rod([-1.26, y - tilt, z], [1.26, y + tilt, -z], 0.062, 0.052, WOOD, M.wood, 6))
  return merge(p)
}

export function log(): G {
  return merge([
    rod([-1.3, 0.26, 0], [1.3, 0.3, 0], 0.3, 0.25, 0x5a3f2a, M.wood, 14),
    rod([-1.32, 0.26, 0], [-1.3, 0.26, 0], 0.27, 0.27, 0xc8995f, M.wood, 14),
    rod([1.3, 0.3, 0], [1.32, 0.3, 0], 0.225, 0.225, 0xc8995f, M.wood, 14),
    rod([0.3, 0.4, 0], [0.55, 0.85, -0.15], 0.09, 0.05, 0x4a3322, M.wood),
    lump([-0.45, 0.55, 0], [0.62, 0.1, 0.2], 0.2, 71, SNOW, M.snow),
    lump([0.8, 0.55, 0], [0.34, 0.09, 0.18], 0.2, 72, SNOW, M.snow),
  ])
}

/** Round bale lying on its side, ragged straw on the faces, netting bands. */
export function hay(): G {
  const profile = [[0, -0.6], [0.45, -0.6], [0.62, -0.56], [0.68, -0.45], [0.7, 0], [0.68, 0.45], [0.62, 0.56], [0.45, 0.6], [0, 0.6]]
  const body = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 28)
  body.rotateZ(Math.PI / 2).translate(0, 0.68, 0)
  const p: G[] = [part(body, 0xc29a3f, M.straw)]
  for (const x of [-0.25, 0.25]) p.push(part(new THREE.TorusGeometry(0.702, 0.014, 5, 30).rotateY(Math.PI / 2).translate(x, 0.68, 0), 0x6d5526, M.straw))
  for (const x of [-0.6, 0.6]) {
    for (const rad of [0.17, 0.34, 0.5]) p.push(part(new THREE.TorusGeometry(rad, 0.025, 5, 24).rotateY(Math.PI / 2).translate(x, 0.68, 0), 0xd9b454, M.straw))
  }
  const r = rng(5)
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2, x = (r() - 0.5) * 1.3, c = Math.cos(a), s = Math.sin(a)
    p.push(rod([x, 0.68 + s * 0.68, c * 0.68], [x + (r() - 0.5) * 0.25, 0.68 + s * 0.8 + (r() - 0.5) * 0.12, c * 0.8], 0.008, 0.003, 0xe0bd60, M.straw, 3))
  }
  p.push(lump([0, 1.34, 0], [0.55, 0.11, 0.38], 0.2, 80, SNOW, M.snow))
  return merge(p)
}

export function snowman(): G {
  const COAL = 0x17161a
  const p: G[] = [
    lump([0, 0.42, 0], [0.55, 0.5, 0.55], 0.04, 3, SNOW, M.snow, 24),
    lump([0, 1.08, 0], [0.39, 0.36, 0.39], 0.04, 4, SNOW, M.snow, 22),
    lump([0, 1.56, 0], [0.27, 0.26, 0.27], 0.03, 5, SNOW, M.snow, 20),
    rod([0, 1.56, -0.25], [0.02, 1.54, -0.56], 0.055, 0.004, 0xf07a18, M.paint, 9),
    ball([-0.09, 1.65, -0.235], 0.035, COAL, M.paint, 8), ball([0.09, 1.65, -0.235], 0.035, COAL, M.paint, 8),
    // scarf with a flying end
    part(new THREE.TorusGeometry(0.245, 0.07, 8, 24).rotateX(Math.PI / 2).translate(0, 1.33, 0), 0xc8202c, M.paint),
    box([0.21, 1.13, -0.3], [0.13, 0.4, 0.05], 0xc8202c, M.paint, [0.35, 0, 0.25]),
    // top hat
    rod([0, 1.77, 0], [0.02, 1.8, 0], 0.27, 0.27, 0x1c1b22, M.paint, 20),
    rod([0, 1.79, 0], [0.06, 2.1, 0], 0.17, 0.185, 0x1c1b22, M.paint, 18),
    rod([0.008, 1.83, 0], [0.018, 1.89, 0], 0.178, 0.18, 0xb8242e, M.paint, 18),
  ]
  for (let i = 0; i < 5; i++) p.push(ball([(i - 2) * 0.05, 1.45 + Math.abs(i - 2) * 0.018, -0.25], 0.018, COAL, M.paint, 6))
  for (const y of [0.98, 1.14]) p.push(ball([0, y, -0.385], 0.035, COAL, M.paint, 8))
  for (const s of [-1, 1]) {
    p.push(rod([s * 0.33, 1.14, 0], [s * 0.82, 1.42, -0.06], 0.028, 0.016, DARKWOOD, M.wood, 5))
    for (const d of [-0.12, 0.13]) p.push(rod([s * 0.66, 1.33, -0.04], [s * (0.8 + d * 0.3), 1.33 + d, -0.12], 0.014, 0.007, DARKWOOD, M.wood, 4))
  }
  return merge(p)
}

/** Alpine chalet, 4.4 x 3.8 m, gable end with balcony facing -Z. */
export function chalet(variant: number): G {
  const wood = variant === 0 ? 0x4a2c19 : 0x6e4526
  const shutter = variant === 0 ? 0xa3242a : 0x2f6b46
  const W = 2.2, D = 1.9, EAVE = 3.1, RIDGE = 4.65
  const p: G[] = [
    box([0, 0.0, 0], [W * 2 + 0.25, 2.4, D * 2 + 0.25], STONE, M.stone),
    box([0, 2.15, 0], [W * 2, 1.9, D * 2], wood, M.wood),
    box([0, 1.23, 0], [W * 2 + 0.3, 0.12, D * 2 + 0.3], DARKWOOD, M.wood),
  ]
  const gable = new THREE.Shape([new THREE.Vector2(-W, EAVE), new THREE.Vector2(W, EAVE), new THREE.Vector2(0, RIDGE)])
  const attic = new THREE.ExtrudeGeometry(gable, { depth: D * 2, bevelEnabled: false }).translate(0, 0, -D)
  attic.setIndex([...Array(attic.attributes['position']!.count).keys()])
  p.push(part(attic, wood, M.wood))
  for (let y = 1.55; y < EAVE; y += 0.3) for (const z of [-D - 0.02, D + 0.02]) p.push(box([0, y, z], [W * 2 + 0.06, 0.03, 0.03], DARKWOOD, M.wood))
  for (const x of [-W, W]) for (const z of [-D, D]) p.push(box([x, 2.15, z], [0.22, 1.9, 0.22], DARKWOOD, M.wood))
  // roof planks, a thick snow load with rounded edges, icicles under the eaves
  const slope = Math.atan2(RIDGE - EAVE, W), run = Math.hypot(W, RIDGE - EAVE) + 0.55
  for (const s of [-1, 1]) {
    const mid = run / 2 - 0.05
    const at = (up: number): [number, number, number] => [s * (Math.cos(slope) * mid + Math.sin(slope) * up), RIDGE - Math.sin(slope) * mid + Math.cos(slope) * up, 0]
    p.push(box(at(0.09), [run, 0.14, D * 2 + 1], DARKWOOD, M.wood, [0, 0, -s * slope]))
    p.push(box(at(0.29), [run - 0.1, 0.26, D * 2 + 0.9], SNOW, M.snow, [0, 0, -s * slope]))
    const ex = s * Math.cos(slope) * run, ey = RIDGE - Math.sin(slope) * run + 0.26
    p.push(rod([ex, ey, -D - 0.45], [ex, ey, D + 0.45], 0.17, 0.17, SNOW, M.snow, 12), ball([ex, ey, -D - 0.45], 0.17, SNOW, M.snow, 10), ball([ex, ey, D + 0.45], 0.17, SNOW, M.snow, 10))
    for (let z = -D - 0.3; z < D + 0.4; z += 0.21) {
      const len = 0.12 + 0.3 * Math.abs(Math.sin(z * 37.7))
      p.push(rod([ex, ey - 0.14, z], [ex, ey - 0.14 - len, z], 0.028, 0.002, 0xbfe6ff, M.ice, 5))
    }
  }
  p.push(rod([0, RIDGE + 0.34, -D - 0.42], [0, RIDGE + 0.34, D + 0.42], 0.22, 0.22, SNOW, M.snow, 14), ball([0, RIDGE + 0.34, -D - 0.42], 0.22, SNOW, M.snow), ball([0, RIDGE + 0.34, D + 0.42], 0.22, SNOW, M.snow))
  // chimney
  p.push(box([1.05, 4.3, 0.6], [0.55, 1.5, 0.55], STONE, M.stone), box([1.05, 5.1, 0.6], [0.7, 0.14, 0.7], 0x55504c, M.stone), lump([1.05, 5.22, 0.6], [0.34, 0.12, 0.34], 0.1, 8, SNOW, M.snow))
  const window = (x: number, y: number, z: number, side: boolean, shut: boolean) => {
    const nx = side ? Math.sign(x) : 0, nz = side ? 0 : Math.sign(z)
    const at = (u: number, v: number, o: number): [number, number, number] => [x + (side ? 0 : u) + nx * o, y + v, z + (side ? u : 0) + nz * o]
    const sz = (w: number, h: number, t: number): [number, number, number] => (side ? [t, h, w] : [w, h, t])
    p.push(box(at(0, 0, 0.02), sz(0.62, 0.66, 0.05), 0xffb04a, M.glow))
    for (const u of [-0.32, 0, 0.32]) p.push(box(at(u, 0, 0.06), sz(u ? 0.07 : 0.04, 0.72, 0.05), 0xe8dcc4, M.paint))
    for (const v of [-0.35, 0.03, 0.35]) p.push(box(at(0, v, 0.06), sz(0.72, v ? 0.07 : 0.04, 0.05), 0xe8dcc4, M.paint))
    p.push(box(at(0, -0.43, 0.09), sz(0.8, 0.08, 0.16), DARKWOOD, M.wood), lump(at(0, -0.37, 0.1), side ? [0.09, 0.05, 0.4] : [0.4, 0.05, 0.09], 0.15, 9, SNOW, M.snow, 10))
    if (shut) for (const u of [-0.55, 0.55]) p.push(box(at(u, 0, 0.05), sz(0.34, 0.72, 0.06), shutter, M.wood))
  }
  window(-1.15, 2.2, -D, false, false); window(1.15, 2.2, -D, false, false)
  window(0, 3.55, -D, false, true)
  window(-1.1, 0.62, -D - 0.125, false, true)
  for (const x of [-W, W]) { window(x, 2.2, -0.8, true, true); window(x, 2.2, 0.85, true, true) }
  window(-0.9, 2.2, D, false, true); window(0.9, 2.2, D, false, true)
  // door with a lamp
  p.push(box([0.85, 0.6, -D - 0.15], [0.9, 1.35, 0.06], DARKWOOD, M.wood), box([0.85, 1.33, -D - 0.17], [1.08, 0.12, 0.1], WOOD, M.wood), ball([1.11, 0.62, -D - 0.2], 0.04, 0xd8a83c, M.metal, 8), ball([0.25, 1.0, -D - 0.2], 0.09, 0xffc060, M.glow, 10))
  // balcony across the front, snow on the rail
  p.push(box([0, 1.45, -D - 0.45], [W * 2 + 0.3, 0.1, 0.9], WOOD, M.wood), box([0, 2.12, -D - 0.86], [W * 2 + 0.3, 0.09, 0.1], WOOD, M.wood))
  p.push(rod([-W - 0.1, 2.21, -D - 0.86], [W + 0.1, 2.21, -D - 0.86], 0.075, 0.075, SNOW, M.snow, 9))
  for (let x = -W - 0.05; x <= W + 0.1; x += 0.3) p.push(box([x, 1.8, -D - 0.86], [0.13, 0.62, 0.04], wood, M.wood))
  // woodpile
  for (let i = 0; i < 4; i++) for (let j = 0; j < 7 - i; j++) p.push(rod([W + 0.05, 0.14 + i * 0.22, -0.9 + j * 0.24 + i * 0.12], [W + 0.55, 0.14 + i * 0.22, -0.9 + j * 0.24 + i * 0.12], 0.11, 0.11, 0xa9773f, M.wood, 8))
  return merge(p)
}

/** Where the flying cow's bell hangs; debris swings `cowBell()` about it. */
export const BELL: [number, number, number] = [0, 1.02, -0.84]

/** Strap and bell with the origin at the collar. */
export function cowBell(): G {
  return merge([
    rod([0, 0, 0], [0, -0.14, -0.02], 0.035, 0.035, 0xc22b25, M.paint),
    rod([0, -0.1, -0.02], [0, -0.36, -0.04], 0.09, 0.17, 0xd9a635, M.metal, 14),
    ball([0, -0.1, -0.02], 0.09, 0xd9a635, M.metal, 10),
    ball([0, -0.39, -0.04], 0.05, 0x2a1a12, M.metal, 8),
  ])
}

/** Brown-and-white cow with a bell and a very surprised face. `flying` splays the legs and leaves the bell off. */
export function cow(flying: boolean): G {
  const HIDE = 0x6a3518, PINK = 0xe8a2a0, DARK = 0x2a1a12, HORN = 0xe8dcc0
  const p: G[] = [
    lump([0, 0.98, 0.1], [0.46, 0.47, 0.78], 0.035, 11, HIDE, M.hide, 28),
    ball([0, 1.05, -0.45], [0.36, 0.38, 0.36], HIDE, M.hide, 20),
    ball([0, 1.04, 0.64], [0.39, 0.39, 0.36], HIDE, M.hide, 20),
    rod([0, 1.12, -0.6], [0, 1.4, -0.92], 0.23, 0.17, HIDE, M.hide, 14),
    ball([0, 1.47, -1.02], [0.23, 0.24, 0.23], HIDE, M.hide, 20),
    box([0, 1.6, -1.22], [0.09, 0.2, 0.02], 0xf0e8da, M.hide, [-0.7, 0, 0]),
    ball([0, 1.33, -1.24], [0.185, 0.14, 0.16], PINK, M.paint, 18),
    ball([0, 1.2, -1.2], [0.12, 0.07, 0.11], 0x501418, M.paint, 12), // mouth hanging open
    ball([0, 1.15, -1.18], [0.13, 0.04, 0.12], PINK, M.paint, 12),
    ball([0, 0.56, 0.45], [0.2, 0.16, 0.22], PINK, M.paint, 14),
    // tail
    rod([0, 1.22, 0.96], flying ? [0.1, 1.7, 1.45] : [0.05, 0.55, 1.08], 0.035, 0.025, HIDE, M.hide, 6),
    ball(flying ? [0.11, 1.75, 1.5] : [0.05, 0.5, 1.09], [0.07, 0.12, 0.07], DARK, M.paint, 8),
    // collar and bell
    part(new THREE.TorusGeometry(0.215, 0.035, 6, 24).rotateX(1.0).translate(0, 1.22, -0.73), 0xc22b25, M.paint),
    ...(flying ? [] : [
      rod([0, 1.0, -0.86], [0, 0.82, -0.88], 0.065, 0.115, 0xd9a635, M.metal, 14),
      ball([0, 1.0, -0.86], 0.065, 0xd9a635, M.metal, 10), ball([0, 0.8, -0.88], 0.035, DARK, M.metal, 8),
    ]),
    lump([0, 1.41, 0.22], [0.22, 0.05, 0.36], 0.35, 14, SNOW, M.snow),
  ]
  for (const s of [-1, 1]) {
    p.push(
      ball([s * 0.105, 1.57, -1.17], 0.093, 0xffffff, M.paint, 16),
      ball([s * 0.112, 1.572, -1.258], 0.03, 0x08060a, M.paint, 10),
      rod([s * 0.05, 1.69, -1.18], [s * 0.19, 1.73, -1.13], 0.018, 0.018, DARK, M.paint, 6), // raised brows
      ball([s * 0.065, 1.36, -1.39], [0.025, 0.035, 0.015], DARK, M.paint, 8),
      rod([s * 0.14, 1.66, -0.98], [s * 0.25, 1.84, -0.99], 0.042, 0.025, HORN, M.paint, 8),
      rod([s * 0.25, 1.84, -0.99], [s * 0.23, 1.94, -1.04], 0.025, 0.004, HORN, M.paint, 8),
      lump([s * 0.34, 1.57, -0.97], [0.16, 0.075, 0.05], 0.1, 15, HIDE, M.hide, 10),
      ball([s * 0.35, 1.57, -1.005], [0.1, 0.045, 0.02], PINK, M.paint, 8),
    )
    for (const z of [-0.45, 0.68]) {
      const foot: [number, number, number] = flying ? [s * 0.95, 0.55, z + Math.sign(z) * 0.55] : [s * 0.28, 0.1, z]
      const knee: [number, number, number] = flying ? [s * 0.65, 0.72, z + Math.sign(z) * 0.25] : [s * 0.28, 0.45, z]
      p.push(rod([s * 0.25, 0.9, z], knee, 0.16, 0.085, HIDE, M.hide, 12), ball(knee, 0.087, HIDE, M.hide, 10))
      p.push(rod(knee, foot, 0.08, 0.065, 0xded3c2, M.hide, 10))
      p.push(rod(foot, [foot[0] + (flying ? s * 0.11 : 0), foot[1] - (flying ? 0.06 : 0.12), foot[2]], 0.078, 0.09, DARK, M.paint, 10))
    }
  }
  return merge(p)
}

/** Skier in a tinted jacket. Arms and poles are tagged to wave in the shader. `flying` has lost skis and poles. */
export function skier(flying: boolean): G {
  const PANTS = 0x222a3a, SKIN = 0xe0a983, BLACK = 0x15151a
  const p: G[] = [
    rod([0, 0.82, 0.04], [0, 1.34, -0.04], 0.19, 0.23, 0xffffff, M.tint, 16),
    ball([0, 1.33, -0.04], [0.245, 0.17, 0.19], 0xffffff, M.tint, 16),
    ball([0, 0.84, 0.04], [0.2, 0.14, 0.17], PANTS, M.paint, 14),
    ball([0, 1.62, -0.07], 0.135, SKIN, M.paint, 18),
    ball([0, 1.67, -0.06], [0.16, 0.135, 0.165], 0xffffff, M.tint, 18),
    ball([0, 1.82, -0.06], 0.06, SNOW, M.snow, 10),
    box([0, 1.635, -0.185], [0.21, 0.07, 0.06], 0xff9a1f, M.metal), // goggles
    ball([0, 1.555, -0.2], [0.045, 0.028, 0.02], 0x6a1f22, M.paint, 8), // open mouth
    part(new THREE.TorusGeometry(0.12, 0.05, 6, 18).rotateX(Math.PI / 2).translate(0, 1.49, -0.05), 0xf4d03a, M.paint),
  ]
  for (const s of [-1, 1]) {
    const hip: [number, number, number] = [s * 0.11, 0.82, 0.04]
    const knee: [number, number, number] = flying ? [s * 0.45, 0.6, -0.2 * s] : [s * 0.15, 0.48, -0.14]
    const boot: [number, number, number] = flying ? [s * 0.75, 0.3, -0.35 * s] : [s * 0.16, 0.13, 0.02]
    p.push(rod(hip, knee, 0.11, 0.085, PANTS, M.paint, 10), ball(knee, 0.087, PANTS, M.paint, 10), rod(knee, boot, 0.082, 0.075, PANTS, M.paint, 10))
    p.push(box(boot, [0.14, 0.17, 0.27], BLACK, M.paint))
    if (!flying) {
      const ski: [number, number, number] = [boot[0], boot[1] - 0.1, boot[2] - 0.1]
      p.push(box(ski, [0.11, 0.035, 1.6], 0xd8323c, M.paint))
      p.push(box([ski[0], ski[1] + 0.05, ski[2] - 0.86], [0.11, 0.03, 0.22], 0xd8323c, M.paint, [0.55, 0, 0]))
    }
    const arm = flying ? 0 : s
    const elbow: [number, number, number] = flying ? [s * 0.55, 1.5, 0] : [s * 0.38, 1.1, -0.02]
    const hand: [number, number, number] = flying ? [s * 0.82, 1.72, 0] : [s * 0.42, 1.06, -0.3]
    p.push(rod([s * 0.21, 1.34, -0.03], elbow, 0.09, 0.07, 0xffffff, M.tint, 10, arm), ball(elbow, 0.072, 0xffffff, M.tint, 10, arm))
    p.push(rod(elbow, hand, 0.068, 0.055, 0xffffff, M.tint, 10, arm), ball(hand, 0.07, BLACK, M.paint, 10, arm))
    if (flying) continue
    const tip: [number, number, number] = [s * 0.55, 0.12, 0.25]
    p.push(rod(hand, tip, 0.016, 0.012, 0xb8c0cc, M.metal, 6, arm))
    p.push(part(new THREE.TorusGeometry(0.07, 0.012, 5, 14).rotateX(Math.PI / 2).translate(tip[0], tip[1] + 0.06, tip[2]), BLACK, M.paint, arm))
  }
  return merge(p)
}

/** Cluster of ice spikes growing from a frosty base. */
export function icicle(): G {
  const r = rng(61), p: G[] = [lump([0, 0.04, 0], [0.75, 0.2, 0.75], 0.25, 62, 0x6fc3d8, M.ice, 20)]
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, d = i === 0 ? 0 : 0.2 + r() * 0.42
    const h = i === 0 ? 1.45 : 0.4 + r() * 0.75
    const base: [number, number, number] = [Math.cos(a) * d, 0, Math.sin(a) * d]
    const tip: [number, number, number] = [base[0] * 1.6, h, base[2] * 1.6]
    p.push(rod(base, tip, 0.09 + h * 0.08, 0.003, 0x3fb7d6, M.ice, 7))
  }
  return merge(p)
}

/** Wooden trail sign with two arrow boards. */
export function sign(): G {
  const p: G[] = [rod([0, -0.3, 0], [0.02, 1.85, 0], 0.075, 0.06, DARKWOOD, M.wood, 9), ball([0.02, 1.9, 0], [0.11, 0.07, 0.11], SNOW, M.snow, 10)]
  for (const [y, dir, colr] of [[1.58, 1, 0xd9a441], [1.22, -1, 0xc23a30]] as const) {
    const shape = new THREE.Shape([[-0.45, -0.13], [0.35, -0.13], [0.55, 0], [0.35, 0.13], [-0.45, 0.13]].map(([x, v]) => new THREE.Vector2(x! * dir, v)))
    if (dir < 0) shape.curves.reverse()
    const board = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 }).translate(dir * 0.15, y, -0.11)
    board.setIndex([...Array(board.attributes['position']!.count).keys()])
    p.push(part(board, colr, M.wood))
    for (let i = 0; i < 4; i++) p.push(box([dir * (-0.12 + i * 0.13), y + (i % 2) * 0.012, -0.125], [0.075, 0.085, 0.008], 0xf6efe0, M.paint))
  }
  return merge(p)
}

export function slalomGate(): G {
  const p: G[] = [lump([0, 0.02, 0], [0.22, 0.08, 0.22], 0.2, 66, SNOW, M.snow, 10)]
  for (let i = 0; i < 8; i++) p.push(rod([0, i * 0.24, 0], [0, (i + 1) * 0.24, 0], 0.035, 0.035, i % 2 ? 0xf4f4f4 : 0xe02a34, M.paint, 9))
  p.push(box([0.24, 1.66, 0], [0.44, 0.34, 0.02], 0xe02a34, M.paint, [0, 0, -0.04]), box([0.24, 1.66, 0], [0.3, 0.07, 0.03], 0xf4f4f4, M.paint))
  p.push(ball([0, 1.94, 0], 0.055, 0xf2c230, M.metal, 8))
  return merge(p)
}

/** One half of the start arch: post at the origin, beam and bunting reaching `dir` * ARCH_HALF. */
export function arch(dir: 1 | -1): G {
  const p: G[] = [
    rod([0, -0.4, 0], [0, 4.1, 0], 0.2, 0.17, WOOD, M.wood, 14),
    rod([0, 2.9, 0], [dir * 1.1, 4.0, 0], 0.08, 0.08, DARKWOOD, M.wood, 8),
    rod([-dir * 0.4, 3.95, 0], [dir * ARCH_HALF, 3.95, 0], 0.13, 0.13, DARKWOOD, M.wood, 12),
    rod([-dir * 0.4, 4.11, 0], [dir * ARCH_HALF, 4.11, 0], 0.11, 0.11, SNOW, M.snow, 10),
    ball([0, 4.22, 0], [0.28, 0.16, 0.28], SNOW, M.snow),
    lump([0, 0, 0], [0.5, 0.18, 0.5], 0.2, 90, SNOW, M.snow),
    box([dir * (ARCH_HALF / 2 + 0.3), 3.52, 0], [ARCH_HALF - 0.6, 0.56, 0.06], 0xb3242c, M.paint),
    box([dir * (ARCH_HALF / 2 + 0.3), 3.76, 0], [ARCH_HALF - 0.6, 0.06, 0.08], 0xf6efe0, M.paint),
    box([dir * (ARCH_HALF / 2 + 0.3), 3.28, 0], [ARCH_HALF - 0.6, 0.06, 0.08], 0xf6efe0, M.paint),
  ]
  // painted goat-horn chevrons on the banner
  for (let i = 0; i < 5; i++) {
    const x = dir * (0.8 + i * 0.58)
    for (const s of [-1, 1]) p.push(box([x, 3.52 + s * 0.09, 0], [0.09, 0.26, 0.09], 0xf6efe0, M.paint, [0, 0, s * dir * 0.75]))
  }
  const colors = [0xf2c230, 0x2f7fd0, 0xe02a34, 0x3fa35a]
  for (let i = 0; i < 10; i++) {
    const flag = new THREE.ConeGeometry(0.13, 0.3, 3).scale(1, 1, 0.15).rotateX(Math.PI).translate(dir * (0.45 + i * 0.33), 3.08 - Math.sin((i / 9) * Math.PI) * 0.12, 0)
    p.push(part(flag, colors[i % 4]!, M.paint))
  }
  for (const s of [-1, 1]) p.push(rod([dir * 0.1, 0.5 + s * 0.02, s * 0.19], [dir * 0.1, 3.0, s * 0.17], 0.012, 0.012, DARKWOOD, M.wood, 4))
  return merge(p)
}
