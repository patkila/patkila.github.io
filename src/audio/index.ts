/** All sound, synthesised. `createAudio(game)` is silent until the first user gesture. M mutes. */
import { Quaternion, Vector3 } from 'three'
import type { Game, ObstacleKind, System } from '../contract.ts'
import type { SoundName } from './bank.ts'
import { createBeds, type BedState } from './beds.ts'
import { createEngine } from './engine.ts'
import { createMusic, type MusicState } from './music.ts'

const MUTE_KEY = 'goatfall.mute'
/** Seconds after `over` when the postcard hits the table. */
const POSTCARD = 1.8

const SMASH: Record<ObstacleKind, SoundName[]> = {
  pine: ['wood', 'poof'], rock: ['crashThud'], fence: ['wood'], hay: ['straw'], snowman: ['poof'],
  skier: ['yelp', 'poof'], cow: ['moo', 'cowbell', 'poof'], hut: ['wood', 'crashThud'], icicle: ['shatter'],
  sign: ['wood'], gate: ['wood'],
}

/** Builds the whole audio stack on a context; the sandbox reuses it for offline renders. */
export function createStack(ctx: BaseAudioContext) {
  const eng = createEngine(ctx)
  return { eng, beds: createBeds(eng), music: createMusic(eng) }
}

export function createAudio(game: Game): System & { stats(): { live: number; voices: number; state: string } } {
  let stack: ReturnType<typeof createStack> | null = null
  let muted = false
  try { muted = localStorage.getItem(MUTE_KEY) === '1' } catch { /* private mode */ }

  const bedState: BedState = { speed: 0, air: 0, carve: 0, scrape: 0, threat: 0, surge: false, rumblePan: 0, gap: Infinity, dirX: 0, dirZ: 1 }
  const musicState: MusicState = { playing: 'title', cave: 0, threat: 0, air: 0 }
  const tmp = new Vector3(), right = new Vector3(), invCamera = new Quaternion()
  let buried = false, wasSlow = 1, wasCave = -1, bedAt = 0
  let nextBleat = 9, nextBreath = 1, nextHoof = 0, nextBell = 0, jingle = 0, nextHeart = 0, nextBleatOk = 0
  let buriedAt = 0, lonely = false, danger = false, wasBoost = 0, wasJump = false, nextGrunt = 0, nextBoulder = 0, boulderSide = 1
  let live: { osc: OscillatorNode; gain: GainNode; since: number; nextRoll: number } | null = null
  let postcard: Array<AudioBufferSourceNode | undefined> = []

  // opening the audio device can block for hundreds of ms: pay that while loading, not on the first press.
  // It stays suspended and silent until a gesture resumes it. 48 kHz is what the synth worker renders.
  let device: AudioContext | null = null
  try { device = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }) } catch { /* no Web Audio */ }

  const init = () => {
    if (!stack) {
      if (!device) return
      try { stack = createStack(device) } catch { return }
      applyOut()
    }
    const ctx = stack.eng.ctx as AudioContext
    if (ctx.state === 'suspended' && !document.hidden) void ctx.resume().catch(() => {})
  }
  addEventListener('pointerdown', init)
  addEventListener('touchend', init)
  // a pad press is a gesture only in some browsers; where it is not, resume() stays pending and does no harm
  let padTimer = 0
  addEventListener('gamepadconnected', () => {
    padTimer ||= window.setInterval(() => {
      if (stack?.eng.ctx.state === 'running') return
      if (navigator.getGamepads().some((pad) => pad?.buttons.some((b) => b.pressed))) init()
    }, 100)
  })
  addEventListener('keydown', (e) => {
    init()
    if (e.code !== 'KeyM' || e.repeat) return
    muted = !muted
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* private mode */ }
    applyOut()
  })
  addEventListener('visibilitychange', () => {
    const ctx = stack?.eng.ctx as AudioContext | undefined
    if (!ctx) return
    void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {})
  })

  function applyOut(): void {
    if (!stack) return
    const { out, ctx } = stack.eng
    out.gain.setTargetAtTime(muted ? 0 : game.timeScale < 0.05 ? 0.02 : 1, ctx.currentTime, 0.05)
  }

  const panOf = (pos: Vector3) => {
    right.set(1, 0, 0).applyQuaternion(game.camera.quaternion)
    tmp.subVectors(pos, game.camera.position)
    return (tmp.dot(right) / (tmp.length() || 1)) * 0.8
  }
  const vary = (spread = 0.08) => 1 + (Math.random() * 2 - 1) * spread

  /** Runs only once sound exists, so no handler has to check. */
  const on: Game['events']['on'] = (type, fn) => game.events.on(type, (e) => { if (stack) fn(e) })

  const bleat = (delay = 0, gain = 1) => {
    const now = stack!.eng.ctx.currentTime
    if (now < nextBleatOk) return
    nextBleatOk = now + delay + 1.2
    stack!.eng.play('bleat', { when: now + delay, gain, rate: vary(0.07) })
    nextBleat = 9 + Math.random() * 14
  }
  const later = (name: SoundName, delay: number, gain = 1, rate = 1, pan = 0) =>
    stack!.eng.play(name, { when: stack!.eng.ctx.currentTime + delay, gain, rate, pan })

  game.events.on('start', () => {
    // a synthetic start (?auto=1) is no gesture, and a context made then would only log a warning
    if (navigator.userActivation?.hasBeenActive ?? true) init()
  })
  // answers the key at once: hooves dig in and he sucks in air, the grunt comes with the take-off
  on('crouch', () => {
    if (game.player.ice > 0.5) later('hoofIce', 0, 1.2, 0.8)
    else later('thump', 0, 0.4, 1.6)
    later('huff', 0, 0.9, 1.3)
  })
  on('jump', ({ power }) => {
    later('whoosh', 0, 0.5 + power * 0.5, 0.85 + power * 0.3)
    later('grunt', 0, 0.6 + power * 0.4, vary())
    if (power > 0.75 && Math.random() < 0.55) bleat(0.18)
  })
  on('land', ({ impact }) => {
    const k = Math.min(impact / 14, 1)
    later('thump', 0, 0.35 + k * 0.75, vary())
    later('bell', 0, 0.6 + k)
    if (impact > 8) later('boom', 0, k)
    if (impact > 10) later('grunt', 0.06, 0.8, 0.85)
  })
  on('crash', () => {
    later('crashThud', 0)
    later('boom', 0, 1)
    later('snowBurst', 0.03)
    stopLive(0.05)
    later('cowbell', 0.05, 0.35, 1.8)
    later('yell', 0.1, 1, vary())
    if (Math.random() < 0.55) later('scream', 0.32, 1, vary(0.06), 0.2)
    else bleat(0.3, 1.1)
  })
  on('smash', ({ obstacle, rammed }) => {
    const pan = panOf(obstacle.pos)
    for (const name of SMASH[obstacle.kind]) later(name, name === 'cowbell' ? 0.12 : 0, 1, vary(), pan)
    // chain reactions far down the slope are rammed too; only his own head bonks
    if (rammed && obstacle.pos.distanceToSquared(game.player.pos) < 36) later('bonk', 0, 1, vary(0.04))
    if (rammed && obstacle.kind === 'cow') later('moo', 0.55, 0.7, 1.25, pan)
  })
  on('ram', () => {
    later('ram', 0, 1, vary())
    later('grunt', 0, 0.9, 1.15)
  })
  on('trick', () => {
    if (live) {
      // the roll lands: the rising tone stops on a hit
      stopLive(0.03)
      later('kick', 0, 1.6)
      later('brush', 0, 2.2, 0.7)
    }
    later('sting', 0, 1, Math.pow(2, Math.min(game.score.combo - 1, 8) * 2 / 12))
  })
  on('nearMiss', ({ obstacle }) => later('nearMiss', 0, 1, vary(0.15), panOf(obstacle.pos)))
  on('remount', () => {
    later('whoosh', 0, 0.5, 1.4)
    later('bell', 0.1, 1.4)
    later('sting', 0.12, 0.5, 0.75)
  })
  on('zone', () => later('shimmer', 0.05))
  on('wallrun', ({ on: up }) => later('whoosh', 0, up ? 0.6 : 0.35, up ? 1.2 : 0.8, game.player.u < 0 ? -0.5 : 0.5))
  on('bleat', () => {
    if (!buried) return bleat()
    // the head pops out of the snow: one clear call past the muffle, then nothing
    if (lonely || stack!.eng.ctx.currentTime - buriedAt < 2) return
    lonely = true
    stack!.eng.play('bleat', { bus: stack!.eng.out, gain: 1.1 })
  })
  on('over', () => {
    const { eng } = stack!
    const at = eng.ctx.currentTime + POSTCARD
    postcard = [eng.play('paper', { when: at, bus: eng.out }), eng.play('stamp', { when: at + 0.28, bus: eng.out })]
  })
  on('step', ({ pos, hoof, hard }) => {
    const now = stack!.eng.ctx.currentTime
    if (now < nextHoof) return
    nextHoof = now + 0.035
    const pan = panOf(pos) + (hoof % 2 ? 0.12 : -0.12)
    const gain = 0.55 + Math.min(hard, 1) * 0.75, ice = game.player.ice
    if (ice < 0.6) later('hoofSnow', 0, gain * (1 - ice * 0.7), vary(0.12), pan)
    if (ice > 0.3) {
      later('hoofIce', 0, gain * ice, vary(0.12), pan)
      if (Math.random() < ice * 0.2) later('skitter', 0.03, ice, vary(0.2), pan)
    }
  })
  on('surge', ({ on: up }) => {
    if (!up) return
    later('horn', 0)
    later('swell', 0.1)
  })
  on('caught', () => {
    const { eng } = stack!, now = eng.ctx.currentTime
    buried = true
    lonely = false
    buriedAt = now
    nextHeart = now + 1.1
    stopLive(0.05)
    later('roar', 0, 1.2)
    // the roar is swallowed with him: muffled, then only the heart
    eng.muffle.frequency.setTargetAtTime(230, now + 0.5, 0.2)
    eng.music.gain.setTargetAtTime(0, now + 0.3, 0.2)
    eng.beds.gain.setTargetAtTime(0, now + 0.3, 0.2)
    eng.sfx.gain.setTargetAtTime(0, now + 1.1, 0.25)
  })

  /** The rising tone and drum roll while a wall ride or loop is building points. */
  function tension(now: number, on: boolean): void {
    const { eng } = stack!
    if (!on) return stopLive(0.15)
    if (!live) {
      const osc = eng.ctx.createOscillator(), lp = eng.ctx.createBiquadFilter(), gain = eng.gain(0, eng.sfx)
      osc.type = 'sawtooth'
      osc.frequency.value = 196
      lp.type = 'lowpass'
      lp.frequency.value = 1100
      osc.connect(lp).connect(gain)
      eng.own(osc, lp, gain)
      osc.start()
      live = { osc, gain, since: now, nextRoll: now }
    }
    const k = Math.max(Math.min((now - live.since) / 4, 1), game.score.loop)
    live.osc.frequency.setTargetAtTime(196 * 4 ** k, now, 0.08)
    live.gain.gain.setTargetAtTime(0.025 + k * 0.035, now, 0.1)
    if (now >= live.nextRoll) {
      eng.play('tom', { gain: 0.25 + k * 0.6, rate: 1.1 + k * 0.5 })
      live.nextRoll = now + 0.13 - k * 0.07
    }
  }
  function stopLive(fade: number): void {
    if (!live || !stack) return
    const now = stack.eng.ctx.currentTime
    live.gain.gain.cancelScheduledValues(now)
    live.gain.gain.setTargetAtTime(0, now, fade / 3)
    live.osc.stop(now + fade * 2)
    live = null
  }

  function reset(): void {
    stopLive(0.05)
    for (const s of postcard) s?.stop()
    postcard = []
    danger = false
    wasBoost = 0
    musicState.air = 0
    nextBleat = 9
    jingle = 0
    wasSlow = -1
    wasCave = -1
    if (buried && stack) {
      const { eng, music } = stack, now = eng.ctx.currentTime
      // same levels as the engine's buses
      for (const [bus, level] of [[eng.sfx, 1.3], [eng.music, 0.98], [eng.beds, 1]] as const) {
        bus.gain.cancelScheduledValues(now)
        bus.gain.setTargetAtTime(level, now, 0.03)
      }
      music.restart()
    }
    buried = false
  }

  function update(dt: number): void {
    if (!stack) return
    const { eng, beds, music } = stack
    const ctx = eng.ctx, now = ctx.currentTime
    eng.warm()
    if (ctx.state !== 'running') return
    const p = game.player, run = game.phase === 'run', riding = run && p.mode === 'ride'

    if (game.timeScale !== wasSlow) {
      wasSlow = game.timeScale
      // a headbutt's hit-stop is a freeze of the picture, not slow motion: the BONK must ring clear through it
      const k = wasSlow > 0.02 && wasSlow < 0.1 ? 1 : Math.min(Math.max(wasSlow, 0), 1)
      if (!buried) eng.muffle.frequency.setTargetAtTime(k >= 0.99 ? 20000 : 500 + k * k * 15000, now, 0.08)
      eng.setDetune((k - 1) * 420)
      applyOut()
    }
    const cave = Math.round(game.env.cave.value * 50) / 50
    if (cave !== wasCave) {
      wasCave = cave
      eng.caveWet.gain.setTargetAtTime(cave * 0.75, now, 0.3)
      eng.snowWet.gain.setTargetAtTime((1 - cave) * 0.22, now, 0.3)
    }

    musicState.playing = buried ? 'over' : game.phase
    musicState.cave = cave
    // the chase music starts at a gap of 60 m and holds until he is 68 m clear
    const gap = run && !buried ? game.avalanche.gap : Infinity
    danger = gap < (danger ? 68 : 60)
    musicState.threat = danger ? Math.min(0.6 + Math.max(60 - gap, 0) / 110, 1) : 0
    musicState.air = run && p.mode === 'air' ? p.airTime : 0
    music.update(musicState, now + 0.18)

    if (now >= bedAt) {
      bedAt = now + 1 / 40
      bedState.speed = run ? p.speed : 4
      bedState.air = run ? p.airTime : 0
      bedState.carve = riding ? Math.min(Math.max(Math.abs(p.steer) - 0.15, 0) * 0.9 + p.brake, 1) * (1 - p.ice * 0.8) * Math.min(p.speed / 8, 1) : 0
      bedState.scrape = riding ? p.ice * Math.min(Math.abs(p.steer) * 0.7 + p.brake + 0.15, 1) * Math.min(p.speed / 8, 1) : 0
      bedState.threat = run && !buried ? game.avalanche.threat : 0
      bedState.surge = game.avalanche.surge
      tmp.copy(p.pos).addScaledVector(p.fwd, -Math.max(game.avalanche.gap, 8))
      bedState.rumblePan = panOf(tmp)
      bedState.gap = gap
      tmp.sub(game.camera.position).applyQuaternion(invCamera.copy(game.camera.quaternion).invert()).normalize()
      bedState.dirX = tmp.x
      bedState.dirZ = tmp.z
      beds.set(bedState, now)
    }

    if (buried) {
      if (now > nextHeart) {
        if (!lonely) eng.play('heart', { bus: eng.out })
        nextHeart = now + 1.15
      }
      return
    }
    if (!run) return

    tension(now, game.score.live !== '' && p.mode !== 'crash')
    if (p.boost > 0.3 && wasBoost <= 0.3) {
      eng.play('whoosh', { gain: 1.4, rate: 0.8 })
      eng.play('hooray')
    }
    wasBoost = p.boost
    // mashing his way up
    if (p.mode === 'crash' && game.input.jump && !wasJump && now >= nextGrunt) {
      eng.play('grunt', { gain: 0.6 + p.recover * 0.5, rate: 0.95 + p.recover * 0.4 })
      nextGrunt = now + 0.14
    }
    wasJump = game.input.jump
    const threat = game.avalanche.threat
    if (threat > 0.4 && now >= nextBoulder) {
      boulderSide = -boulderSide
      eng.play('boulder', { gain: 0.4 + threat * 0.6, rate: vary(0.2), pan: boulderSide * 0.85 })
      nextBoulder = now + (1 / (1 + (threat - 0.4) * 12)) * vary(0.35)
    }

    // the collar bell answers to being thrown around
    nextBell -= dt
    jingle += dt * (Math.max(p.accel.length() - 6, 0) * 0.12 + (riding ? p.speed * 0.02 : 0))
    if (jingle > 1 && nextBell <= 0) {
      eng.play('bell', { gain: 0.5 + Math.min(p.accel.length() / 25, 1), rate: vary(0.03) })
      jingle = 0
      nextBell = 0.13
    }
    nextBreath -= dt
    if (nextBreath <= 0) {
      const effort = Math.min(p.throttle * 0.5 + p.speed / 50 + p.jumpCharge * 0.3, 1)
      if (riding) {
        eng.play('huff', { gain: 0.4 + effort, rate: vary(0.12) })
        if (effort > 0.7 && Math.random() < 0.12) eng.play('grunt', { gain: 0.45, rate: vary(0.15) })
      }
      nextBreath = 1.15 - effort * 0.7
    }
    nextBleat -= dt
    if (nextBleat <= 0) bleat(0, 0.8)
    // launched a long way: he has something to say about it
    if (p.mode === 'air' && p.airTime > 1.1 && p.airTime - dt <= 1.1 && Math.random() < 0.8) bleat()
  }

  return {
    update,
    reset,
    stats: () => ({ live: stack?.eng.live ?? 0, voices: stack?.eng.voices ?? 0, state: stack?.eng.ctx.state ?? 'none' }),
  }
}
