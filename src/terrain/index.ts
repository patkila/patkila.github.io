import * as THREE from 'three'
import type { Game, System } from '../contract.ts'
import { CHUNK, createChunkJob, type Built, type Lod } from './chunk.ts'
import { createDressing, dressChunk, type Deco } from './dressing.ts'
import { createTerrainMaterial } from './material.ts'
import { buildGlow, buildPortal, createGlowMaterial } from './portal.ts'
import { caveSpans, type Span } from './profile.ts'
import { createTextures } from './textures.ts'

/** Streams the valley around the player: chunks, tunnel mouths and ice dressing. */

const NEAR: Lod = { rows: 40, half: 56, outer: 30 }
const MID: Lod = { rows: 16, half: 30, outer: 26 }
const FAR: Lod = { rows: 8, half: 18, outer: 20 }

const BEHIND = 80
const BUDGET_MS = 1.2

interface Slot { lod: Lod; mesh: THREE.Mesh; deco: Deco[] }

export function createTerrain(game: Game): System {
  const { track, scene, env, quality } = game
  const low = quality === 'low'
  const AHEAD = low ? 520 : 700
  const near: Lod = low ? MID : quality === 'medium' ? { rows: 32, half: 46, outer: 28 } : NEAR
  const mid = low ? FAR : MID
  const material = createTerrainMaterial(env, createTextures(), quality)
  const dressing = createDressing(env)
  const glow = createGlowMaterial()
  const root = new THREE.Group()
  root.name = 'terrain'
  root.add(...dressing.meshes)
  scene.add(root)

  const chunks = new Map<number, Slot>()
  const portals = new Map<string, THREE.Mesh>()
  let spans: Span[] = []
  let job: { index: number; lod: Lod; step(): Built | null } | null = null
  let dirty = true
  let dressedAt = 0
  let checkedAt = -Infinity // player s at the last look for work
  let spansAt = 0

  function findSpans(s: number): void {
    spans = caveSpans(track, s - BEHIND - 100, s + AHEAD + 150)
    spansAt = s
  }

  const wanted = (index: number, s: number): Lod => {
    const ahead = index * CHUNK - s
    return ahead < 112 && ahead > -64 ? near : ahead < 280 ? mid : FAR
  }

  function mesh(b: Built, cast: boolean): THREE.Mesh {
    const m = new THREE.Mesh(b.geometry, material)
    m.position.copy(b.origin)
    m.receiveShadow = true
    m.castShadow = cast
    m.updateMatrixWorld()
    root.add(m)
    return m
  }

  function drop(m: THREE.Mesh): void {
    root.remove(m)
    m.geometry.dispose()
    for (const c of m.children) (c as THREE.Mesh).geometry.dispose()
  }

  function commit(index: number, lod: Lod, built: Built): void {
    const old = chunks.get(index)
    if (old) drop(old.mesh)
    const s0 = index * CHUNK
    // tunnel shells would shadow their own insides to black
    const cast = !low && lod === near && !spans.some((p) => s0 + CHUNK > p.in - 20 && s0 < p.out + 20)
    chunks.set(index, { lod, mesh: mesh(built, cast), deco: old?.deco ?? dressChunk(track, spans, s0, CHUNK, index) })
    dirty = true
  }

  /** The most urgent chunk that is missing or at the wrong detail. */
  function next(s: number): [number, Lod] | null {
    const first = Math.max(-2, Math.floor((s - BEHIND) / CHUNK)), last = Math.floor((s + AHEAD) / CHUNK)
    let upgrade: [number, Lod] | null = null
    for (let i = first; i <= last; i++) {
      const have = chunks.get(i), lod = wanted(i, s)
      if (!have) {
        if (i * CHUNK < s + 200) return [i, lod]
        upgrade ??= [i, lod]
      } else if (have.lod !== lod) upgrade ??= [i, lod]
    }
    return upgrade
  }

  function sweep(s: number): void {
    for (const [i, c] of chunks) {
      if ((i + 1) * CHUNK < s - BEHIND - 8 || i * CHUNK > s + AHEAD + CHUNK * 2) {
        drop(c.mesh)
        chunks.delete(i)
        dirty = true
      }
    }
  }

  /** At most one tunnel mouth is built per call. */
  function updatePortals(s: number, all: boolean): void {
    for (const p of spans) for (const dir of [-1, 1] as const) {
      const at = dir < 0 ? p.in : p.out
      const key = `${p.index}:${dir}`
      const have = portals.get(key)
      const wantIt = at > s - BEHIND - 20 && at < s + AHEAD
      if (have && !wantIt) {
        drop(have)
        portals.delete(key)
      } else if (!have && wantIt) {
        const portal = mesh(buildPortal(track, p, dir), false)
        portals.set(key, portal)
        if (dir > 0) {
          const g = buildGlow(track, p), sheet = new THREE.Mesh(g.geometry, glow)
          sheet.renderOrder = 0.5 // over the far clouds, under the snow spray
          sheet.position.copy(g.origin).sub(portal.position)
          portal.add(sheet)
          portal.updateMatrixWorld()
        }
        if (!all) return
      }
    }
  }

  function start(index: number, lod: Lod) {
    const j = createChunkJob(track, spans, env.sunDir.value, index, lod)
    return { index, lod, step: j.step }
  }

  function redress(s: number): void {
    const keys = [...chunks.keys()].sort((a, b) => a - b)
    dressing.fill(keys.map((k) => chunks.get(k)!.deco), s)
    dirty = false
    dressedAt = s
  }

  return {
    reset() {
      for (const c of chunks.values()) drop(c.mesh)
      for (const m of portals.values()) drop(m)
      chunks.clear()
      portals.clear()
      job = null
      const s = game.startS
      findSpans(s)
      checkedAt = s
      for (let n = next(s); n; n = next(s)) {
        const j = start(n[0], n[1])
        let built: Built | null = null
        while (!built) built = j.step()
        commit(j.index, j.lod, built)
      }
      updatePortals(s, true)
      redress(s)
    },
    update() {
      const s = game.player.s
      const t0 = performance.now()
      if (!job && Math.abs(s - checkedAt) > 2) {
        checkedAt = s
        if (Math.abs(s - spansAt) > 100) findSpans(s)
        sweep(s)
        updatePortals(s, false)
        const n = next(s)
        if (n) job = start(n[0], n[1])
        if (dirty || Math.abs(s - dressedAt) > 40) redress(s)
      }
      while (job && performance.now() - t0 < BUDGET_MS) {
        const built = job.step()
        if (built) {
          commit(job.index, job.lod, built)
          job = null
          checkedAt = -Infinity // there may be more waiting
        }
      }
    },
  }
}
