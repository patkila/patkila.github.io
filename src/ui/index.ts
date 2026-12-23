import type { Game, System } from '../contract.ts'
import { CameraRig } from './camera.ts'
import { createHud } from './hud.ts'
import { createMenus, type Screen } from './menus.ts'
import { createPostcard } from './postcard.ts'
import { el, injectStyle } from './style.ts'

/** Chase camera, HUD and menus. Sole writer of game.camera and game.timeScale. */
export function createUi(game: Game): System {
  injectStyle()
  const root = el(document.body, 'div', 'gf')
  const rig = new CameraRig(game)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  rig.calm = motion.matches
  motion.addEventListener('change', (e) => (rig.calm = e.matches))

  let paused = false
  let inRun = false // the camera has started following this run
  let lookKey = false, lookMouse = false
  let bestAtStart = 0
  const tricks = new Map<string, [string, number, number]>()
  const hud = createHud(root, game)
  const postcard = createPostcard(game)

  const start = () => {
    if (game.phase !== 'run') game.events.emit('start', {})
  }
  const restart = () => {
    paused = false
    game.timeScale = 1
    game.events.emit('start', {})
  }
  const setPaused = (on: boolean) => {
    if (game.phase !== 'run' || paused === on) return
    paused = on
    game.timeScale = on ? 0 : 1
    sync()
  }
  const menus = createMenus(root, { start, resume: () => setPaused(false), restart: () => (game.phase === 'run' ? restart() : start()), card: () => postcard.compose() })

  const sync = () => {
    const screen: Screen = paused ? 'pause' : game.phase === 'run' ? 'none' : game.phase
    menus.show(screen, game.score.best)
    hud.root.hidden = game.phase !== 'run' || paused
  }

  // Keys used by a menu are hidden from the sim until released, so Space never also jumps.
  const swallowed = new Map<string, boolean>() // code -> leave the native button click alone
  const swallow = (e: KeyboardEvent, native = false) => {
    swallowed.set(e.code, native)
    e.stopImmediatePropagation()
    if (!native) e.preventDefault()
  }
  addEventListener('keydown', (e) => {
    if (swallowed.has(e.code)) return swallow(e, swallowed.get(e.code))
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    const confirm = e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter'
    const onButton = e.target instanceof HTMLButtonElement
    if (e.code === 'KeyC') lookKey = true
    else if (game.phase === 'run') {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        swallow(e)
        setPaused(!paused)
      } else if (paused && confirm) {
        swallow(e, onButton)
        if (!onButton) setPaused(false)
      } else if (paused && e.code === 'KeyR') {
        swallow(e)
        restart()
      }
    } else if (confirm && onButton && game.phase === 'over') {
      swallow(e, true) // Copy, Save and Ride again press themselves
    } else if (confirm || (e.code === 'KeyR' && game.phase === 'over')) {
      swallow(e)
      if (game.phase === 'title' || menus.armed()) start()
    }
  }, true)
  addEventListener('keyup', (e) => {
    if (e.code === 'KeyC') lookKey = false
    const native = swallowed.get(e.code)
    if (native === undefined) return
    swallowed.delete(e.code)
    e.stopImmediatePropagation()
    if (!native) e.preventDefault()
  }, true)
  addEventListener('mousedown', (e) => e.button === 2 && (lookMouse = true))
  addEventListener('mouseup', (e) => e.button === 2 && (lookMouse = false))
  addEventListener('contextmenu', (e) => e.preventDefault())
  const away = () => {
    lookKey = lookMouse = false
    swallowed.clear()
    setPaused(true)
  }
  addEventListener('blur', away)
  document.addEventListener('visibilitychange', () => document.hidden && away())

  const { events } = game
  events.on('trick', ({ name, points }) => {
    const t = tricks.get(name)
    if (t) {
      t[1]++
      t[2] += points
    } else tricks.set(name, [name, 1, points])
    hud.call(name, points)
  })
  events.on('crash', () => {
    hud.call('Autsch!', 0)
  })
  events.on('over', ({ cause }) => {
    const { distance, style, best } = game.score
    const total = Math.floor(distance + style)
    menus.setSummary({
      cause, distance, style,
      best: Math.max(best, total),
      newBest: total > 0 && (best > bestAtStart || total > bestAtStart),
      tricks: [...tricks.values()].sort((a, b) => b[2] - a[2]).slice(0, 3),
    })
  })

  return {
    reset() {
      paused = false
      inRun = false
      tricks.clear()
      bestAtStart = game.score.best
      game.timeScale = 1
      rig.reset()
      hud.reset()
      postcard.reset()
    },
    update(dt) {
      // dt arrives scaled; the camera and its slow-motion timers run on real time
      const real = game.timeScale > 0 ? dt / game.timeScale : 0
      if (game.phase === 'run' && !inRun) {
        inRun = true
        rig.intro(game)
      }
      sync()
      rig.update(game, real, lookKey || lookMouse)
      menus.update(real)
      postcard.update(real)
      game.timeScale = paused ? 0 : game.phase === 'title' ? 1 : rig.slow()
      if (game.phase === 'run') hud.update(dt, lookKey || lookMouse)
    },
    afterRender: () => postcard.afterRender(),
  }
}
