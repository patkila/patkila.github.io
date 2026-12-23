import * as THREE from 'three'
import type { Game, ObstacleKind } from '../contract.ts'
import { createContact, type ZoneKind } from '../track.ts'
import { clamp, rng } from '../util/math.ts'
import { fmt, ZONE_CARDS } from './hud.ts'

/**
 * The postcard. createPostcard(game) watches the run and keeps ONE picture, the best disaster so far
 * in which the goat is big and nobody is down a hole.
 * Call update(realDt) each frame, afterRender() right after the final image, compose() on game over.
 */

type Moment =
  | 'caught' | 'cows' | 'skier' | 'snowman' | 'smash' | 'landing' | 'obstacle'
  | 'flip' | 'air' | 'loop' | 'wall' | 'chase'

/** {n} is the number of things sent flying, {m} the metres. */
export const LINES: Record<Moment, string[]> = {
  caught: ['The snow sends its regards.', 'Wish you were here. Instead of me.', 'We stopped early. The mountain did not.'],
  cows: ['{n} cows. No regrets.', 'The cows can fly here. Who knew?', 'Fresh milkshake, straight from the Alps.'],
  skier: ['Met a lovely skier. Briefly.', 'Making friends on the piste.'],
  snowman: ['The snowman started it.', 'Built a snowman. Then met him at speed.'],
  smash: ['{n} things rearranged. You are welcome.', 'Redecorated the village. They seem thrilled.', 'The goat does not do fences.'],
  landing: ['Stuck the landing. Face first.', 'Took off beautifully. That is all I will say.'],
  obstacle: ['The tree did not move. Rude.', 'My rider went ahead to check the view.', 'Hat is fine. Thank you for asking.'],
  flip: ['Upside down and loving the scenery.', 'The goat insisted on a backflip.'],
  air: ['{m} m from the start and nowhere near the ground.', 'Flying lessons, one goat, no certificate.'],
  loop: ['The ceiling is lovely this time of year.', 'Went right round the ice. Twice as cold.'],
  wall: ['No floor today. Used the wall.', 'Goats do not believe in gravity.'],
  chase: ['Out for a stroll. Something is following.', 'Lovely weather. Rather a lot of snow behind.'],
}

const SOFT: Partial<Record<ObstacleKind, number>> = { cow: 22, skier: 16, snowman: 10 }
const PW = 1128, PH = 640 // the picture
const W = 1200, H = 820 // the card
const GAP = 0.5 // seconds between two copies of the canvas
const LATE = 0.25 // seconds after which a request that had to wait for that no longer shows its moment

export interface Shot { score: number; moment: Moment; count: number; zone: ZoneKind }

// hooves, horn tips, nose and tail in the goat's own frame: (right, up, forward)
const OUTLINE: Array<[number, number, number]> = [[0, 0, 0], [0.36, 1.6, 0.4], [-0.36, 1.6, 0.4], [0, 1.35, 0.95], [0, 1.05, -0.7]]
const MIN_SIZE = 0.25 // of the picture height
const CROP = 0.8 // of the free canvas height
const LETTERING = 0.45 // share of the picture, from the top, where the goat's middle would meet the zone name

export function createPostcard(game: Game) {
  const v = new THREE.Vector3(), contact = createContact()
  const photo = document.createElement('canvas')
  photo.width = PW
  photo.height = PH
  const ctx = photo.getContext('2d', { alpha: false })!
  let best: Shot | null = null
  let pending: (Shot & { wait: number }) | null = null
  let clock = 0, last = -GAP, prevVy = 0
  let hits = 0, hitTime = -1, hitScore = 0
  let looped = false

  /** Asks for a picture `wait` seconds from now; the better of two waiting requests wins. */
  const want = (moment: Moment, score: number, wait = 0.3, count = 0) => {
    // the avalanche right behind makes any picture better
    score += Math.max(0, 30 - game.avalanche.gap)
    if (score <= Math.max(best?.score ?? 0, pending?.score ?? 0)) return
    pending = { moment, score, count, wait, zone: game.track.zoneAt(game.player.s).kind }
  }

  const { events } = game
  events.on('crash', ({ cause, vel }) => cause !== 'pit' && want(cause, 24 + vel.length() / 2, 0.35))
  events.on('smash', ({ obstacle, rammed }) => {
    if (clock - hitTime > 0.5) hits = hitScore = 0
    hitTime = clock
    hits++
    hitScore += SOFT[obstacle.kind] ?? 5
    if (hits < 2 && !(rammed && SOFT[obstacle.kind])) return
    const moment: Moment = obstacle.kind === 'cow' ? 'cows' : obstacle.kind === 'skier' || obstacle.kind === 'snowman' ? obstacle.kind : 'smash'
    want(moment, 20 + hitScore + (rammed ? 12 : 0) + (moment === 'cows' ? 30 : 0), 0.3, hits)
  })

  /** Down a crevasse: the goat or the eye below the snow line. */
  const inPit = () => {
    const p = game.player
    return [p.pos, game.camera.position].some((at) => game.track.project(at, p.s, contact).base < -1)
  }

  const snap = (shot: Shot) => {
    const src = game.renderer.domElement
    // the rear-view picture is part of the canvas: cut the top off while it shows
    const { rect, show } = game.mirror
    const top = show > 0.05 ? ((rect.y + rect.h) / innerHeight) * src.height : 0
    const p = game.player
    let lo = Infinity, hi = -Infinity, cx = 0, cy = 0
    for (const [r, u, f] of OUTLINE) {
      v.copy(p.pos).addScaledVector(p.right, r).addScaledVector(p.up, u).addScaledVector(p.fwd, f).project(game.camera)
      const x = ((v.x + 1) / 2) * src.width, y = ((1 - v.y) / 2) * src.height
      lo = Math.min(lo, y)
      hi = Math.max(hi, y)
      cx += x / OUTLINE.length
      cy += y / OUTLINE.length
    }
    // cropped round the goat, who must be big, inside and clear of the lettering
    const h = Math.min((src.height - top) * CROP, (src.width * PH) / PW), w = (h * PW) / PH
    const x0 = clamp(cx - w / 2, 0, src.width - w), y0 = clamp(cy - h * 0.62, top, src.height - h)
    if (hi - lo < h * MIN_SIZE || cx < x0 || cx > x0 + w || cy < y0 + h * LETTERING || cy > y0 + h || inPit()) return
    ctx.drawImage(src, x0, y0, w, h, 0, 0, PW, PH)
    best = shot
    last = clock
  }

  return {
    reset(): void {
      best = pending = null
      clock = 0
      last = -GAP
      hitTime = -1
      looped = false
    },
    update(real: number): void {
      clock += real
      if (pending && (pending.wait -= real) < -LATE) pending = null
      const p = game.player
      if (game.phase !== 'run') return
      // the last look: taken while he is still in sight, the wall itself hides him
      if (game.avalanche.gap < 14) want('caught', 50, 0)
      // something to send home even from a run without a single stunt
      else if (!best && p.mode === 'ride') want('chase', 1, 0)
      if (p.mode === 'air') {
        if (p.up.y < 0 && p.height > 1.5) want('flip', 70 + p.height * 4, 0)
        // the top of a jump, upside down counts extra
        if (prevVy > 0 && p.vel.y <= 0 && p.height > 2.5) {
          const flipping = p.up.y < 0.2
          want(flipping ? 'flip' : 'air', 30 + p.height * 5 + p.airTime * 8 + (flipping ? 30 : 0), 0, 0)
        }
        prevVy = p.vel.y
      } else prevVy = 0
      const upside = p.mode === 'ride' && Math.abs(p.theta) > 2.6
      if (upside && !looped) want('loop', 55, 0)
      looped = upside
      if (p.wallrun && Math.abs(p.theta) > 1.1) want('wall', 30, 0)
    },
    afterRender(): void {
      if (!pending || pending.wait > 0 || clock - last < GAP) return
      snap(pending)
      pending = null
    },
    /** The finished card, or null if nothing was ever captured. */
    compose(): HTMLCanvasElement | null {
      return best && drawCard(photo, best, game.score.distance, game.track.seed)
    },
  }
}

const TITLE = '"Avenir Next Condensed","Roboto Condensed","Arial Narrow",system-ui,sans-serif'
const SCRIPT = '"Snell Roundhand","Savoye LET","Brush Script MT",cursive'
const INK = '#10222e', RED = '#b3261e', CREAM = '#f4ead2'
const GOAT_HEAD = 'M-16-8C-22-12-30-10-33-5C-27-5-22-3-18 2C-19 12-13 22-8 30C-6 36-3 40 0 46C3 40 6 36 8 30C13 22 19 12 18 2C22-3 27-5 33-5C30-10 22-12 16-8C10-14-10-14-16-8Z'
const GOAT_HORN = 'M-6-11C-8-34-28-44-44-34C-54-26-52-10-40-8C-33-7-30-14-34-18C-38-15-44-18-42-24C-38-34-20-32-14-9Z'

function drawCard(photo: HTMLCanvasElement, shot: Shot, metres: number, seed: number): HTMLCanvasElement {
  const card = document.createElement('canvas')
  card.width = W
  card.height = H
  const g = card.getContext('2d')!
  const r = rng(seed + Math.floor(metres))

  // deckled paper
  g.beginPath()
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 14)
    for (let i = 0; i < n; i++) g.lineTo(x0 + ((x1 - x0) * i) / n + r() * 7 - 3.5, y0 + ((y1 - y0) * i) / n + r() * 7 - 3.5)
  }
  edge(6, 6, W - 6, 6)
  edge(W - 6, 6, W - 6, H - 6)
  edge(W - 6, H - 6, 6, H - 6)
  edge(6, H - 6, 6, 6)
  g.closePath()
  g.fillStyle = '#fbf6e9'
  g.fill()
  g.fillStyle = 'rgba(120,90,50,.09)'
  for (let i = 0; i < 2600; i++) g.fillRect(8 + r() * (W - 18), 8 + r() * (H - 18), 2, 2)

  // the picture, warmed like an old print
  g.save()
  g.translate(36, 36)
  g.beginPath()
  g.rect(0, 0, PW, PH)
  g.clip()
  g.drawImage(photo, 0, 0)
  g.globalCompositeOperation = 'soft-light'
  g.fillStyle = 'rgba(255,170,80,.45)'
  g.fillRect(0, 0, PW, PH)
  g.globalCompositeOperation = 'source-over'
  const shade = g.createRadialGradient(PW / 2, PH / 2, PH * 0.45, PW / 2, PH / 2, PW * 0.65)
  shade.addColorStop(0, 'rgba(10,24,40,0)')
  shade.addColorStop(1, 'rgba(10,24,40,.45)')
  g.fillStyle = shade
  g.fillRect(0, 0, PW, PH)

  // lettering
  g.lineJoin = 'round'
  g.textBaseline = 'alphabetic'
  const letter = (text: string, x: number, y: number, font: string, fill: string, stroke: string, width: number, drop: number) => {
    g.font = font
    g.fillStyle = g.strokeStyle = INK
    g.lineWidth = width
    g.strokeText(text, x + drop, y + drop)
    g.fillText(text, x + drop, y + drop)
    g.strokeStyle = stroke
    g.strokeText(text, x, y)
    g.fillStyle = fill
    g.fillText(text, x, y)
  }
  letter('Greetings from', 34, 76, `700 58px ${SCRIPT}`, CREAM, INK, 7, 3)
  letter(ZONE_CARDS[shot.zone][0].toUpperCase(), 30, 182, `italic 900 108px ${TITLE}`, CREAM, RED, 13, 8)
  g.restore()
  g.strokeStyle = 'rgba(16,34,46,.5)'
  g.lineWidth = 2
  g.strokeRect(36, 36, PW, PH)

  // postage stamp with the goat's head
  g.save()
  g.translate(1050, 144)
  g.rotate(0.07)
  g.fillStyle = '#fbf6e9'
  g.shadowColor = 'rgba(0,0,0,.35)'
  g.shadowBlur = 12
  g.shadowOffsetY = 4
  const perforated = new Path2D()
  const sw = 160, sh = 192, step = 16
  perforated.moveTo(-sw / 2, -sh / 2)
  for (const [dx, dy, n] of [[1, 0, sw / step], [0, 1, sh / step], [-1, 0, sw / step], [0, -1, sh / step]] as const) {
    const from = dx === 1 ? [-sw / 2, -sh / 2] : dy === 1 ? [sw / 2, -sh / 2] : dx === -1 ? [sw / 2, sh / 2] : [-sw / 2, sh / 2]
    const a = Math.atan2(dy, dx)
    for (let i = 0; i < n; i++) perforated.arc(from[0]! + dx * step * (i + 0.5), from[1]! + dy * step * (i + 0.5), 5, a + Math.PI, a, true)
    perforated.lineTo(from[0]! + dx * step * n, from[1]! + dy * step * n)
  }
  g.fill(perforated)
  g.shadowColor = 'transparent'
  g.fillStyle = '#1f4a38'
  g.fillRect(-66, -82, 132, 164)
  g.fillStyle = CREAM
  g.textAlign = 'center'
  g.font = `900 22px ${TITLE}`
  g.fillText('GOATFALL', 0, -58)
  g.fillText('ALPEN  50', 0, 72)
  g.translate(0, -4)
  g.fillStyle = '#e8c27a'
  const horn = new Path2D(GOAT_HORN)
  g.fill(horn)
  g.scale(-1, 1)
  g.fill(horn)
  g.fillStyle = CREAM
  g.fill(new Path2D(GOAT_HEAD))
  g.fillStyle = INK
  g.fillRect(-13, 1, 8, 4)
  g.fillRect(5, 1, 8, 4)
  g.fillRect(-6, 27, 4, 3)
  g.fillRect(2, 27, 4, 3)
  g.restore()

  // postmark over the stamp's corner
  g.save()
  g.translate(912, 240)
  g.rotate(-0.22)
  g.strokeStyle = g.fillStyle = 'rgba(16,34,46,.82)'
  g.textAlign = 'center'
  g.lineWidth = 4
  for (const radius of [80, 72]) {
    g.beginPath()
    g.arc(0, 0, radius, 0, Math.PI * 2)
    g.stroke()
    g.lineWidth = 2
  }
  g.fillStyle = 'rgba(251,246,233,.72)'
  g.beginPath()
  g.arc(0, 0, 70, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = INK
  g.font = `800 20px ${TITLE}`
  g.fillText('LAWINENTAL', 0, -36)
  g.font = `900 40px ${TITLE}`
  g.fillText(`${fmt(metres)} m`, 0, 10)
  g.font = `800 20px ${TITLE}`
  g.fillText(new Date().toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }), 0, 44)
  g.lineWidth = 3
  for (let y = -30; y <= 30; y += 20) {
    g.beginPath()
    g.moveTo(84, y)
    for (let x = 84; x < 250; x += 40) g.quadraticCurveTo(x + 10, y - 10, x + 20, y), g.quadraticCurveTo(x + 30, y + 10, x + 40, y)
    g.stroke()
  }
  g.restore()

  // the line that fits what happened
  const lines = LINES[shot.moment].filter((l) => shot.count > 1 || !l.includes('{n}'))
  const line = lines[Math.floor(r() * lines.length)]!.replace('{n}', String(shot.count)).replace('{m}', fmt(metres))
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = `italic 800 58px ${TITLE}`
  g.fillText(line, W / 2, 748, W - 110)
  g.fillStyle = RED
  g.font = `800 24px ${TITLE}`
  g.fillText('GOATFALL  ·  OUTRUN THE MOUNTAIN', W / 2, 790)
  return card
}

const png = (card: HTMLCanvasElement): Promise<Blob> =>
  new Promise((ok, no) => card.toBlob((b) => (b ? ok(b) : no(new Error('no image'))), 'image/png'))

/** Puts the card on the clipboard; false when the browser will not allow it. */
export async function copyCard(card: HTMLCanvasElement): Promise<boolean> {
  try {
    // the promise goes in unresolved, so Safari still sees the click
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(card) })])
    return true
  } catch {
    return false
  }
}

/** Downloads the card as a PNG. */
export async function saveCard(card: HTMLCanvasElement, name: string): Promise<void> {
  const url = URL.createObjectURL(await png(card))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
