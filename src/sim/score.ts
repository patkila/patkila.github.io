import type { Game } from '../contract.ts'

const KEY = 'goatfall.best'
const COMBO_SECONDS = 6

export interface Scoring {
  /** Adds points and emits `trick` when named. chain steps the combo and is paid times it; without, flat. */
  award(name: string | null, points: number, chain?: boolean): void
  breakCombo(): void
  progress(s: number): void
  update(dt: number): void
  save(): void
  reset(): void
}

/** The only writer of game.score. Best total survives reloads where localStorage exists. */
export function createScoring(game: Game): Scoring {
  const sc = game.score
  const store = (): Storage | null => {
    try {
      return typeof window !== 'undefined' ? window.localStorage : null
    } catch {
      return null
    }
  }
  sc.best = Number(store()?.getItem(KEY)) || 0
  const save = () => {
    try {
      store()?.setItem(KEY, String(Math.round(sc.best)))
    } catch {
      // private mode or quota: the best score just stays in memory
    }
  }
  if (typeof window !== 'undefined') addEventListener('pagehide', save)
  return {
    award(name, points, chain = true) {
      const gained = Math.round(points * (chain ? sc.combo : 1))
      sc.style += gained
      if (chain) {
        sc.combo = Math.min(8, sc.combo + 1)
        sc.comboTime = 1
      }
      if (name) game.events.emit('trick', { name, points: gained })
    },
    breakCombo() {
      sc.combo = 1
      sc.comboTime = 0
    },
    progress(s) {
      sc.distance = Math.max(sc.distance, s - game.startS)
    },
    update(dt) {
      sc.comboTime = Math.max(0, sc.comboTime - dt / COMBO_SECONDS)
      if (sc.comboTime === 0) sc.combo = 1
      sc.best = Math.max(sc.best, sc.distance + sc.style)
    },
    save,
    reset() {
      save()
      sc.distance = sc.style = sc.comboTime = sc.livePoints = sc.loop = 0
      sc.live = ''
      sc.combo = 1
    },
  }
}
