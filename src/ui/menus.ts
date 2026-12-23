import { fmt } from './hud.ts'
import { copyCard, saveCard } from './postcard.ts'
import { el } from './style.ts'

export interface RunSummary {
  cause: string
  distance: number
  style: number
  newBest: boolean
  best: number
  tricks: Array<[name: string, count: number, points: number]>
}

export type Screen = 'none' | 'title' | 'pause' | 'over'

const CARD_AFTER = 1.8, RESTART_AFTER = 0.6

/** Keys as src/sim/input.ts binds them (arrows work too); C and right mouse are the camera's own, M is audio's. */
type Keys = Array<[keys: string[], label: string]>
const BASICS: Keys[] = [
  [[['A', 'D'], 'Steer'], [['W'], 'Gallop'], [['S'], 'Brake'], [['Space'], 'Jump']],
  [[['Shift'], 'Headbutt'], [['C'], 'Look back'], [['Esc'], 'Pause'], [['M'], 'Sound']],
]
const AIR: Keys = [[['W', 'S'], 'Flip in the air'], [['A', 'D'], 'Spin in the air'], [['B'], 'Bleat']]
const legend = (rows: Keys[]) =>
  `<div class="gf-legend print">${rows.map((r) => `<p>${r.map(([k, label]) => `<span>${k.map((x) => `<kbd>${x}</kbd>`).join('')} ${label}</span>`).join('')}</p>`).join('')}</div>`

const HORN = 'M16 30C18-40-30-64-68-54C-92-47-108-30-116-4C-100-24-84-32-64-30C-40-28-18-10-16 30Z'
const RIDGES = 'M14-26l-24 10M-10-47l-12 22M-42-57l-4 27M-74-50l8 19M-97-32l12 8'
const horn = (transform: string) =>
  `<g transform="${transform}"><path d="${HORN}" fill="#e8c27a" stroke="#10222e" stroke-width="7" stroke-linejoin="round"/><path d="${RIDGES}" stroke="#8a5a2c" stroke-width="4" stroke-linecap="round" fill="none"/></g>`
// one box per letter, so the horns find the O and the A whatever font the machine has
const BOXES = [88, 88, 84, 68, 68, 84, 60, 60]
const word = (dx: number, dy: number, fill: string, stroke: string, w: number) => {
  let x = 60
  return BOXES.map((width, i) => {
    const t = `<text x="${x + dx}" y="${176 + dy}" textLength="${width - 4}" lengthAdjust="spacingAndGlyphs" font-size="150" font-weight="900" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" paint-order="stroke">${'GOATFALL'[i]}</text>`
    x += width
    return t
  }).join('')
}
const O = 60 + BOXES[0]! + BOXES[1]! / 2, A = 60 + BOXES[0]! + BOXES[1]! + BOXES[2]! / 2
const LOGO = `<svg class="gf-logo" viewBox="40 -8 660 236" role="img" aria-label="Goatfall">
${word(9, 9, '#10222e', '#10222e', 14)}
${horn(`translate(${O} 50)`)}${horn(`translate(${A} 50) scale(-1 1)`)}
${word(0, 0, '#f4ead2', '#b3261e', 16)}
<path d="M70 196l66-9 40 6 84-10 52 8 70-6 96 9 70-8 102 7" fill="none" stroke="#f4ead2" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
<text x="360" y="220" text-anchor="middle" font-size="24" letter-spacing="9" fill="#f4ead2" stroke="#10222e" stroke-width="5" paint-order="stroke">OUTRUN THE MOUNTAIN</text></svg>`

const CAUSES: Record<string, string> = { avalanche: 'Swallowed by the avalanche' }

/**
 * Title, pause and game-over screens. show() swaps them; update(realDt) brings the result card and the
 * postcard in after the burial has been seen. armed() says whether Space may restart.
 */
export function createMenus(root: HTMLElement, on: { start(): void; resume(): void; restart(): void; card(): HTMLCanvasElement | null }) {
  const title = el(root, 'div', 'gf-screen gf-title', `<div>${LOGO}<div class="gf-best print"></div></div>
<div><button type="button">Ride!</button>${legend(BASICS)}</div>`)
  const best = title.querySelector('.gf-best') as HTMLElement
  const pause = el(root, 'div', 'gf-screen gf-dim gf-pause', `<h1 class="print">Paused</h1><button type="button">Resume</button><button type="button" class="alt">Restart</button>${legend([...BASICS, AIR])}`)
  const [resume, restart] = pause.querySelectorAll('button') as unknown as [HTMLButtonElement, HTMLButtonElement]
  const over = el(root, 'div', 'gf-screen gf-over')
  const screens = { title, pause, over }
  let current: Screen = 'none'
  let summary: RunSummary | null = null
  let overTime = 0
  let arrived = false

  title.addEventListener('click', on.start)
  resume.addEventListener('click', on.resume)
  restart.addEventListener('click', on.restart)
  const armed = () => current === 'over' && overTime >= RESTART_AFTER

  const postcard = (s: RunSummary) => {
    const card = on.card()
    if (!card) return
    const post = el(over, 'div', 'gf-post', '<nav><button type="button">Copy</button><button type="button">Save</button></nav><output class="print" aria-live="polite"></output>')
    card.setAttribute('role', 'img')
    post.prepend(card)
    const [copy, save] = post.querySelectorAll('button') as unknown as [HTMLButtonElement, HTMLButtonElement]
    const status = post.querySelector('output')!
    copy.addEventListener('click', async () => {
      status.textContent = (await copyCard(card)) ? 'Copied. Send it to someone.' : 'No clipboard here. Use Save.'
    })
    save.addEventListener('click', () => saveCard(card, `goatfall-${Math.floor(s.distance)}m.png`))
  }

  const arrive = (s: RunSummary) => {
    const total = Math.floor(s.distance) + Math.floor(s.style)
    const short = Math.floor(s.best) - total
    over.innerHTML = `<div class="gf-results"><h1 class="print">${CAUSES[s.cause] ?? s.cause}</h1>
<div class="gf-ticket">${s.newBest ? '<div class="gf-stamp">New best!</div>' : ''}
<div class="gf-total"><div><small>Total</small><b class="num">${fmt(total)}</b></div><div><small>Best</small><b class="num">${fmt(s.best)}</b></div></div>
${!s.newBest && short > 0 ? `<div class="gf-short">${fmt(short)} short of your best</div>` : ''}
<div class="gf-parts"><span><small>Distance</small> ${fmt(s.distance)} m</span><span><small>Style</small> ${fmt(s.style)}</span></div>
<ul class="gf-tricks">${s.tricks.map(([, , p]) => `<li><span></span><span>+${fmt(p)}</span></li>`).join('') || '<li><span>No tricks. The goat is disappointed.</span></li>'}</ul></div>
<button type="button">Ride again</button><div class="gf-again print">or press <kbd>Space</kbd> / <kbd>R</kbd></div></div>`
    // trick names come from another module: set as text, not markup
    over.querySelectorAll('.gf-tricks li > span:first-child').forEach((e, i) => {
      const t = s.tricks[i]
      if (t) e.textContent = t[1] > 1 ? `${t[0]} ×${t[1]}` : t[0]
    })
    const again = over.querySelector('button')!
    again.addEventListener('click', on.restart)
    postcard(s)
    over.classList.add('in')
    again.focus({ preventScroll: true })
  }

  const show = (screen: Screen, bestScore: number) => {
    if (screen === current) return
    current = screen
    for (const [name, e] of Object.entries(screens)) e.hidden = name !== screen
    overTime = 0
    arrived = false
    over.classList.remove('in')
    over.replaceChildren()
    if (screen === 'title') best.textContent = bestScore > 0 ? `Best ${fmt(bestScore)}` : 'No tracks in the snow yet'
    if (screen === 'pause') resume.focus({ preventScroll: true })
    else if (screen === 'title') title.querySelector('button')!.focus({ preventScroll: true })
    else (document.activeElement as HTMLElement | null)?.blur()
  }
  for (const e of Object.values(screens)) e.hidden = true

  return {
    show,
    armed,
    update(real: number): void {
      if (current !== 'over') return
      overTime += real
      if (arrived || overTime < CARD_AFTER || !summary) return
      arrived = true
      arrive(summary)
    },
    setSummary: (s: RunSummary) => (summary = s),
  }
}
