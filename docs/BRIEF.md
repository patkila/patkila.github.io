# GOATFALL: shared brief for everyone who builds or fixes a module

You ride a furious mountain goat down an endless Alpine descent. You steer by its horns.
An avalanche is always behind you. Goat-simulator chaos, premium look, all in the browser with Three.js.

The five promises, in the user's words. Every decision serves these:

1. A goat with real fur and weight.
2. A full rider, with IK hands gripping the horns.
3. An endless Alps descent: ice caves, wall runs, avalanches.
4. A third-person chase cam, so you can see the whole mess.
5. All in the browser, with Three.js.

## Core loop

Gallop, carve, charge jumps off kickers, flip in the air, ride the walls over missing floor, headbutt anything soft.
Mistakes throw the rider off in a ragdoll. Remounting costs time, and time is the only currency: the avalanche gains.
The avalanche catching you is the only game over.

## Art direction

Late-afternoon Alps. Low warm sun from the front-left (`env.sunDir`), long blue shadows, crisp air, snow that sparkles.
Warm rim light on fur. Ice caves are deep teal and cyan with light glowing through the walls. Rock is warm dark grey.
Realistic materials with slightly heroic proportions. Never flat-shaded low-poly, never plastic, never plain grey.
Comedy comes from physics and the goat's face, not from cartoon rendering.

## Architecture (read these files first, in this order)

- `src/contract.ts`: every shared type, who writes which field, the event list, and `FIT` (rider-on-goat dimensions).
- `src/track.ts`: the descent as one surface. `surface(s,u)` is both what is drawn and what is touched.
- `dev/harness.ts` and `dev/ride.ts`: the sandbox. Copy `ride.ts/.html` to `dev/<module>.ts/.html`.
- `src/main.ts`: construction order, update order and URL switches.
- `src/util/math.ts` (rng, noise, damp, Spring) and `src/util/sdfMesh.ts` (soft primitives to one skinned mesh).

Rules:

- You own ONE directory, `src/<module>/`, plus `dev/<module>*`. Write nowhere else. Other agents are working at the
  same time in this folder. If the contract blocks you, do not edit it: finish with the best workaround and say so in your report.
- `src/<module>/index.ts` exports `createX(game)`. Split into files of one clear job each; aim under 400 lines per file.
- Everything faces -Z with +X right. Metres, seconds, Y up. `Object3D.lookAt` points +Z, avoid it on bodies.
- World coordinates run far away from 0. Give meshes a nearby origin (position the Object3D, keep vertices local).
- `reset()` must fully restore a fresh run, including one started at a different `game.startS`.
- `update(dt)` gets scaled time. dt can be tiny (slow motion) or 0.05. Never assume 60 Hz. Motion uses `damp`, `Spring` or dt.
- No allocation per frame in hot paths. Reuse vectors. Dispose what you drop.
- No new npm packages, no external assets, no network. Everything is procedural.
- No `Math.random` for anything placed in the world: use `rng(track.seed + ...)`. Particles may use it.
- Strict TypeScript, `erasableSyntaxOnly` (no enums, no parameter properties), imports end in `.ts`.
- Patch built-in materials with `onBeforeCompile` when you can, so shadows, fog and tone mapping keep working.
- Comments: one or two lines above functions and classes saying how they are used, plus any non-obvious why. No narration.
- Do not start servers (one runs on port 5199, without hot reload) and do not spawn other agents. Do not use git.

## Performance budget (Apple M2 Max, 1600x900, quality high): 60 fps for the WHOLE game

Your module's share: at most 1.2 ms CPU per frame, no frame spike over 6 ms (spread chunk building over frames),
draw calls under 40. `quality` low must be markedly cheaper than high.

## How to verify (required, not optional)

- `npx tsc --noEmit 2>&1 | grep src/<module>` must print nothing.
- `node tools/shot.mjs "/dev/<module>.html?view=side" --out shots/<module>/a --at 1,2,3 --sheet 3`, then open the JPG with
  the Read tool and LOOK at it. The header of `tools/shot.mjs` lists keys, eval and fps modes. Frames advance in game time.
- Write your images only to `shots/<module>/`.
- Judge your images like a hostile art director. Compare with what a shipped game would show. Iterate at least four times
  on what you see. Being correct is the start, not the finish.
- `--fps 300` prints milliseconds per frame including finished GPU work. Run it while nothing else is rendering.

## Report (your final message, under 200 words)

What works, what you verified and how, the numbers you measured, contract problems, and known weaknesses. No file listings.

## Second wave: fixing what the independent critic found

`docs/CRITIQUE.md` ranks 25 findings, each with a command that reproduces it, an instruction and a "Fixed when" line.
Read the Verdict, "Protect", and every finding your brief names. "Fixed when" is your acceptance test: run the finding's
command before you start and after you finish, and look at both. Do not damage anything under "Protect".
If you have a better remedy than the critic's, use it, as long as "Fixed when" holds.

Changed since the first wave (already in `src/contract.ts`, `src/track.ts` and `src/main.ts`; do not edit these three):

- `FIT.gripR` is now `[0.36, 1.55, -0.42]`: wide like handlebars, so the chase camera sees both fists.
- `player.boost`, `player.recover`, `score.live`, `score.livePoints`, `score.loop` (writer: sim).
- `smash` events carry `rammed`. `game.mirror` is the rear-view picture (writer ui, drawn by sky).
- `System.afterRender?()` runs right after the final image is drawn.
- Cave pits are 18 to 24 m long. `track.start(n)` picks the start of the n-th run; `game.startS` is large on restarts,
  so everything that ramps up over a run uses `s - game.startS` or `score.distance`, never `s`.
- `/?seed=1` is repeatable. Without `seed` each page load is a new mountain, so always pass a seed when you test.

Other agents edit their own modules at the same time. If the full game breaks for a moment in a file that is not yours,
wait a little and retry; use your sandbox meanwhile. Captures may run in parallel, but at most two at a time per agent.
Keep checks quick: a script should finish in about a minute. Images go to `shots/<module>/`.

## Third wave: the last mile

`docs/CRITIQUE-2.md` is the second critic's report (7.5 of 10; 18 of the first 25 findings fixed). Read its verdict, "Leave these alone"
and the findings your brief names. Same rules as in the second wave, "Fixed when" is the acceptance test. Keep changes small and safe:
this ships next. Already done by the lead: finding 7 (flip key), finding 12 (restarts), and pits are now 10 m deep with a real floor
that bodies land on (`PIT_DEPTH` in track.ts), and `main.ts` draws everything once at load to avoid mid-run hitches.
