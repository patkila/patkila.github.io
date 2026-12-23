import type { Game } from '../contract.ts'
import { BLEND, type ZoneKind } from '../track.ts'
import { el } from './style.ts'

export const ZONE_CARDS: Record<ZoneKind, [string, string]> = {
  slope: ['Die Hochalm', 'The High Pasture'],
  forest: ['Der Wald', 'The Pine Woods'],
  cave: ['Eishöhle', 'The Ice Cave'],
  gorge: ['Die Wand', 'Ride the wall!'],
  village: ['Das Dorf', 'The Village'],
  drop: ['Der Absturz', 'The Big Drop'],
  halfpipe: ['Die Rinne', 'The Gully'],
}

// in order of urgency: an earlier hint replaces a later one, never the other way round
export const HINT_ORDER = ['wall', 'flip', 'jump', 'ram', 'look', 'carve'] as const
export type Hint = (typeof HINT_ORDER)[number]

/** One hint: offered on `trigger`, stays while `valid`, is never shown again once `done`; `never` takes it off at once. */
export interface HintRule {
  text: string
  max: number // longest it stays, seconds
  trigger(g: Game, runTime: number): boolean
  valid(g: Game): boolean
  done(g: Game, looking: boolean): boolean
  never?(g: Game): boolean
}

/** A gorge pit between s + min and s + max, or still under him. */
const gorgePit = ({ player: p, track }: Game, min: number, max: number) =>
  track.features(p.s, p.s + max).some((f) => f.kind === 'pit' && f.s1 > p.s && f.s0 - p.s >= min && track.zoneAt(f.s0).kind === 'gorge')
/** A kicker on his course whose lip is at least `lip` metres ahead and whose foot is near. */
const kicker = ({ player: p, track }: Game, lip: number, margin: number) =>
  p.mode === 'ride' && track.features(p.s, p.s + 35).some((f) => f.kind === 'kicker' && f.s1 - p.s > lip && f.s0 - p.s <= 35 && Math.abs(f.u - p.u) < f.halfWidth + margin)
/** Something to headbutt, `min` to 30 m ahead and `beside` off his line; never with him or it on a wall. */
const target = ({ player: p, track, obstacles }: Game, min: number, beside: number) =>
  p.mode === 'ride' && !p.wallrun && Math.abs(p.theta) < 0.5 && obstacles.near(p.s + min, p.s + 30).some((o) => {
    const sec = track.section(o.s)
    return !o.solid && !o.gone && Math.abs(o.u - p.u) < beside && (Math.abs(o.u) - sec.floor) / sec.R < 0.5
  })
/** Metres a second moving away from the surface. */
const rising = ({ player: p }: Game) => p.vel.dot(p.normal)

// triggers ask for about half a second more than `valid` does, so a hint that appears has time to be read
export const HINTS: Record<Hint, HintRule> = {
  wall: {
    text: 'Steer up the wall', max: 8,
    trigger: (g) => !g.player.wallrun && g.player.mode !== 'crash' && gorgePit(g, g.player.speed * 0.5, 60),
    valid: (g) => !g.player.wallrun && gorgePit(g, -100, 65),
    done: (g) => g.player.wallrun,
  },
  flip: {
    text: 'Release <kbd>Space</kbd>, then <kbd>S</kbd>: backflip', max: 3.5,
    trigger: (g) => g.player.mode === 'air' && g.player.airTime > 0.1 && g.player.height > 1 && rising(g) > 2,
    valid: (g) => g.player.mode === 'air' && (g.player.height > 0.8 || rising(g) > 0),
    done: (g) => g.player.mode === 'air' && g.input.pitch < -0.6,
    never: (g) => g.player.mode !== 'air',
  },
  jump: {
    text: 'Hold <kbd>Space</kbd>', max: 5,
    trigger: (g) => kicker(g, g.player.speed * 0.5, 1),
    valid: (g) => kicker(g, 0, 2),
    done: (g) => g.player.jumpCharge > 0.2,
  },
  ram: {
    text: '<kbd>Shift</kbd> headbutt', max: 5,
    trigger: (g) => target(g, 8 + g.player.speed * 0.5, 1.2),
    valid: (g) => target(g, 8, 1.5),
    done: (g) => g.input.ram,
  },
  look: {
    text: '<kbd>C</kbd> look back', max: 5,
    trigger: (g) => g.avalanche.surge,
    valid: (g) => g.avalanche.surge,
    done: (_, looking) => looking,
  },
  carve: {
    text: '<kbd>A</kbd> <kbd>D</kbd> carve', max: 5,
    trigger: (g, runTime) => runTime > 1.5 && g.player.mode === 'ride',
    valid: (g) => g.player.mode === 'ride' || g.player.height < 1, // not dropped for a small hop
    done: (g) => Math.abs(g.input.steer) > 0.6,
  },
}

const MIN_SHOWN = 0.8, GRACE = 0.3, SCAN = 0.1

/** Which hint is up. update(dt, looking) once a frame returns it or null; `learned` is the caller's to keep. */
export function createHints(game: Game, learned = new Set<Hint>()) {
  const offered = new Set<Hint>() // once per run
  let active: Hint | null = null
  let age = 0, gone = 0, scan = 0, runTime = 0
  return {
    learned,
    reset(): void {
      offered.clear()
      active = null
      scan = runTime = 0
    },
    update(dt: number, looking = false): Hint | null {
      runTime += dt
      for (const k of HINT_ORDER) if (!learned.has(k) && HINTS[k].done(game, looking)) learned.add(k)
      const { mode } = game.player
      // while he is down the only prompt is the mash one
      if (mode === 'crash' || mode === 'buried' || (active && HINTS[active].never?.(game))) active = null
      if (mode === 'crash' || mode === 'buried') return null
      age += dt
      scan -= dt
      if (scan > 0) return active
      const step = SCAN - scan
      scan = SCAN
      if (active) {
        const rule = HINTS[active]
        gone = !learned.has(active) && age < rule.max && rule.valid(game) ? 0 : gone + step
        if (gone && (age >= MIN_SHOWN || gone >= GRACE)) active = null
      }
      if (runTime < 1.5) return active
      const rank = !active ? HINT_ORDER.length : age < MIN_SHOWN ? 0 : HINT_ORDER.indexOf(active)
      for (let i = 0; i < rank; i++) {
        const k = HINT_ORDER[i]!
        if (learned.has(k) || offered.has(k) || !HINTS[k].trigger(game, runTime)) continue
        active = k
        offered.add(k)
        age = gone = 0
        break
      }
      return active
    },
  }
}

const BONKS: Partial<Record<string, string[]>> = {
  cow: ['Moo!', 'Holy cow!', 'Beef airlines'],
  skier: ['Entschuldigung!', 'Yard sale!', 'Ski heil!'],
}
const JOKES = ['', 'Jawohl!', '']

const LEARNED = 'goatfall.learned'

const WALL_SVG = `<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path fill="#f4fbff" d="M0 0H92Q100 4 95 9Q101 14 96 19Q102 25 95 29Q100 35 93 40H0Z"/>
<path fill="#9fd8e8" d="M0 24Q20 16 36 27T70 24Q84 20 93 33L92 40H0Z"/></svg>`
const GOAT_SVG = `<svg class="gf-goat" viewBox="0 0 40 30"><path fill="#f4ead2" d="M3 13q4-5 13-4h8l4-6 5 1 5 6-2 3-5-1-3 8 4 8h-3l-6-8-7 1-6 8H6l4-9-4-3z"/>
<path fill="none" stroke="#f0b84a" stroke-width="2.2" stroke-linecap="round" d="M29 5q-3-5-9-3M32 5q0-4-5-5"/></svg>`
const ARC = 2 * Math.PI * 28 * 0.66
const RING = 2 * Math.PI * 28
const ring = (cls: string) => `<svg class="${cls}" viewBox="0 0 70 70"><g transform="rotate(-90 35 35)"><circle cx="35" cy="35" r="28" stroke="#10222e" stroke-width="12"/><circle class="fill" cx="35" cy="35" r="28" stroke="#f4ead2" stroke-width="6" stroke-dasharray="0 999"/></g></svg>`

export const fmt = (n: number) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')

const readLearned = (): Hint[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LEARNED) ?? '[]')
    return Array.isArray(v) ? HINT_ORDER.filter((k) => v.includes(k)) : []
  } catch {
    return []
  }
}

/** In-run overlay. Call update(dt, lookingBack) once per frame; it writes the DOM only when a shown value changes. */
export function createHud(root: HTMLElement, game: Game) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const hud = el(root, 'div', 'abs')
  hud.style.inset = '0'
  const frost = el(hud, 'div', 'abs gf-frost')
  const dist = el(hud, 'div', 'abs gf-dist print', '<span class="tag">Distance</span><div class="num"><b>0</b><small>m</small></div><div class="gf-speed num"><b>0</b><small>km/h</small></div>')
  const [distN, speedN] = dist.querySelectorAll('b') as unknown as [HTMLElement, HTMLElement]
  const score = el(hud, 'div', 'abs gf-score print', '<span class="tag">Style</span><div class="num">0</div><div class="gf-combo" hidden><span></span><i></i></div>')
  const styleN = score.querySelector('.num') as HTMLElement
  const combo = score.querySelector('.gf-combo') as HTMLElement
  const comboN = combo.querySelector('span') as HTMLElement, comboBar = combo.querySelector('i') as HTMLElement
  const calls = el(hud, 'div', 'abs gf-calls print')
  const pool = Array.from({ length: 4 }, () => el(calls, 'div', 'gf-call gf-pop', '<b></b><span></span>'))
  const card = el(hud, 'div', 'abs gf-card gf-pop print', '<h2></h2><span class="tag"></span>')
  const hint = el(hud, 'div', 'abs gf-hint gf-pop', '<div></div>')
  const bonk = el(hud, 'div', 'abs gf-bonk gf-pop print', 'BONK!<span></span>')
  const live = el(hud, 'div', 'abs gf-live gf-pop print', `${ring('gf-loop')}<b></b><span class="num"></span>`)
  const [liveName, livePts] = [live.querySelector('b')!, live.querySelector('span')!]
  const loop = live.querySelector('.gf-loop') as SVGElement, loopArc = loop.querySelector('.fill')!
  const mash = el(hud, 'div', 'abs gf-mash print', `<div>${ring('gf-ring')}<b>Mash <kbd>Space</kbd>!</b></div>`)
  const mashArc = mash.querySelector('.fill')!
  const aval = el(hud, 'div', 'abs gf-aval', `<div class="gf-gap print"><span class="tag">Lawine</span><b></b></div><div class="gf-track"><div class="gf-wall">${WALL_SVG}</div>${GOAT_SVG}</div>`)
  const gapN = aval.querySelector('b') as HTMLElement, wall = aval.querySelector('.gf-wall') as HTMLElement
  const charge = el(hud, 'div', 'abs gf-charge', `<svg viewBox="0 0 70 70"><g transform="rotate(150 35 35)"><circle cx="35" cy="35" r="28" stroke="#10222e" stroke-width="11" stroke-dasharray="${ARC} 999"/><circle class="fill" cx="35" cy="35" r="28" stroke="#f4ead2" stroke-width="6" stroke-dasharray="${ARC} 999"/></g></svg>`)
  const arc = charge.querySelector('.fill') as SVGCircleElement
  const mirror = el(hud, 'div', 'abs gf-mirror', '<div><i class="stem"></i><i class="leather"></i><i class="chrome"></i><span class="num print"><small>Lawine</small> <b></b></span></div>')
  const mirrorGap = mirror.querySelector('b')!

  // the sky draws the picture into this rect; it only moves when the window does
  const place = () => {
    const w = Math.round(innerWidth * 0.26), h = Math.round((w * 7) / 16)
    const rect = game.mirror.rect
    Object.assign(rect, { x: Math.round((innerWidth - w) / 2), y: Math.round(Math.max(12, innerHeight * 0.03)), w, h })
    Object.assign(mirror.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${w}px`, height: `${h}px` })
  }
  place()
  addEventListener('resize', place)

  const shown: Record<string, string | number | boolean> = {}
  const set = <T extends string | number | boolean>(key: string, value: T, write: (v: T) => void) => {
    if (shown[key] === value) return
    shown[key] = value
    write(value)
  }

  // pop-ups live in game time, so slow motion and pause hold them
  const timers = new Map<HTMLElement, number>()
  const punch = (e: Element, from = 1.35) => {
    if (!calm.matches) e.animate([{ transform: `scale(${from})` }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(.2,1.6,.4,1)', composite: 'add' })
  }
  const pop = (e: HTMLElement, seconds: number) => {
    timers.set(e, seconds)
    e.classList.add('on')
    punch(e)
  }
  const hide = (e: HTMLElement) => {
    timers.delete(e)
    e.classList.remove('on')
  }

  const hints = createHints(game, new Set(readLearned()))
  let saved = hints.learned.size
  let shownHint: Hint | null = null
  let zone = -1
  let next = 0
  let bonks = 0
  let runTime = 0
  let liveWas = ''
  let liveTime = 0
  let jumpWas = false

  game.events.on('smash', ({ obstacle, rammed }) => {
    if (!rammed) return
    // each joke is held long enough to be read before the next may replace it
    if ((timers.get(bonk) ?? 0) > 0.3) return
    const jokes = BONKS[obstacle.kind] ?? JOKES
    bonk.firstElementChild!.textContent = jokes[bonks++ % jokes.length]!
    pop(bonk, 1.1)
  })

  // the nearer wall; steering decides while he is still in the middle
  const wallHint = () => {
    const { player: p, input } = game
    const left = Math.abs(p.u) < 5 && input.steer !== 0 ? input.steer < 0 : p.u < 0
    return left ? `&#8592; <kbd>A</kbd> ${HINTS.wall.text}` : `${HINTS.wall.text} <kbd>D</kbd> &#8594;`
  }

  const showHint = (dt: number, looking: boolean) => {
    const k = hints.update(dt, looking)
    if (hints.learned.size !== saved) {
      saved = hints.learned.size
      try {
        localStorage.setItem(LEARNED, JSON.stringify([...hints.learned]))
      } catch {
        // private mode or quota: hints are only remembered until reload
      }
    }
    if (k !== shownHint) {
      shownHint = k
      delete shown['wallHint']
      if (!k) hide(hint)
      else {
        if (k !== 'wall') hint.firstElementChild!.innerHTML = HINTS[k].text
        pop(hint, Infinity)
      }
    }
    // crashed: gone at once, not faded, so nothing stands beside the mash prompt
    set('hintOff', game.player.mode === 'crash', (v) => (hint.style.visibility = v ? 'hidden' : ''))
    if (k === 'wall') set('wallHint', wallHint(), (v) => (hint.firstElementChild!.innerHTML = v))
  }

  return {
    root: hud,
    /** Slams in a callout; newest on top. */
    call(name: string, points: number): void {
      const e = pool[next++ % pool.length]!
      e.children[0]!.textContent = name
      e.children[1]!.textContent = points > 0 ? `+${fmt(points)}` : ''
      calls.prepend(e)
      pop(e, 1.9)
    },
    reset(): void {
      zone = -1
      runTime = bonks = liveTime = 0
      shownHint = null
      liveWas = ''
      hints.reset()
      for (const e of [...pool, card, hint, bonk, live]) hide(e)
    },
    update(dt: number, looking = false): void {
      const { player: p, score: sc, avalanche: av, track } = game
      runTime += dt
      for (const [e, t] of timers) {
        if (t > dt) timers.set(e, t - dt)
        else hide(e)
      }
      set('dist', Math.floor(sc.distance), (v) => (distN.textContent = fmt(v)))
      set('speed', Math.round(p.speed * 3.6), (v) => (speedN.textContent = String(v)))
      set('style', Math.floor(sc.style), (v) => (styleN.textContent = fmt(v)))
      set('comboOn', sc.combo > 1, (v) => (combo.hidden = !v))
      if (sc.combo > 1) {
        set('combo', Math.round(sc.combo * 10) / 10, (v) => (comboN.textContent = `×${v}`))
        set('comboT', Math.round(sc.comboTime * 100), (v) => (comboBar.style.transform = `scaleX(${v / 100})`))
      }

      // the wall of snow fills the bar as the gap closes; the goat sits at the right end
      const gap = Math.max(0, av.gap)
      set('gap', Math.round(gap), (v) => (gapN.textContent = mirrorGap.textContent = `${v} m`))
      set('wall', Math.round((1 - Math.min(gap / 160, 1)) * 172) / 2, (v) => (wall.style.transform = `translateX(${v}%)`))
      set('hot', av.threat > 0.6 || av.surge, (v) => aval.classList.toggle('hot', v))
      set('frost', Math.round(Math.max(0, av.threat - 0.2) * 50) / 40, (v) => (frost.style.opacity = String(v)))

      set('mirror', Math.round(game.mirror.show * 20) / 20, (v) => (mirror.style.opacity = String(v)))
      set('shake', game.mirror.show > 0 && gap < 30, (v) => mirror.classList.toggle('shake', v))

      const jc = p.mode === 'ride' ? Math.ceil(p.jumpCharge * 40) / 40 : 0 // up: the ring shows from the first step
      set('charging', jc > 0, (v) => {
        charge.style.opacity = v ? '1' : '0'
        if (v) punch(charge, 1.5)
      })
      set('charge', jc, (v) => {
        arc.setAttribute('stroke-dasharray', `${(v * ARC).toFixed(1)} 999`)
        arc.setAttribute('stroke', v >= 1 ? '#b3261e' : '#f4ead2')
      })

      // live counter: grows while the sim says something is earning, then is banked with a punch
      if (sc.live && p.mode !== 'crash') {
        if (sc.live !== liveWas) {
          liveTime = 0
          liveName.textContent = sc.live
          pop(live, Infinity)
        }
        liveTime += dt
        set('live', `${liveTime.toFixed(1)} s +${fmt(sc.livePoints)}`, (v) => (livePts.textContent = v))
        set('liveSize', Math.round(Math.min(liveTime, 8) * 10), (v) => (live.style.fontSize = `calc(var(--k) * ${28 + v / 6})`))
        liveWas = sc.live
      } else if (liveWas) {
        liveWas = ''
        if (p.mode === 'crash') hide(live)
        else {
          pop(live, 0.8)
          punch(live, 1.9)
        }
      }
      const turn = track.cave(p.s) > 0.5 && p.mode !== 'crash' ? Math.round(Math.min(Math.abs(sc.loop), 1) * 50) / 50 : 0
      set('looping', turn > 0.04, (v) => live.classList.toggle('loop', v))
      set('loop', turn, (v) => loopArc.setAttribute('stroke-dasharray', `${(v * RING).toFixed(1)} 999`))

      const down = p.mode === 'crash'
      set('down', down, (v) => mash.classList.toggle('on', v))
      if (down) {
        set('recover', Math.round(p.recover * 50) / 50, (v) => mashArc.setAttribute('stroke-dasharray', `${(v * RING).toFixed(1)} 999`))
        if (game.input.jump && !jumpWas) punch(mash.firstElementChild!, 1.2)
      }
      jumpWas = game.input.jump

      const z = track.zoneAt(p.s)
      if (z.index !== zone && p.s >= z.s0 + (zone === -1 ? 0 : BLEND / 4)) {
        // the opening card waits until the camera has arrived
        if (zone !== -1 || runTime > 1.2) {
          zone = z.index
          const [title, sub] = ZONE_CARDS[z.kind]
          card.children[0]!.textContent = title
          card.children[1]!.textContent = sub
          pop(card, 2.5)
        }
      }
      showHint(dt, looking)
    },
  }
}
