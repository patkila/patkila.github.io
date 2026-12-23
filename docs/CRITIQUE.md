# GOATFALL: independent critique

Viewed in about 480 captured frames: all seven zones, seeds 1 to 8, bot runs, hand-played runs through `--keys`, and runs with no input. All images are in `shots/critic/`.

## Verdict

GOATFALL looks like a shipped game and plays like its attract mode: the ice cave, the goat and the flying cows are showpieces, but a player who only holds W rides 5 km and earns 30 000 to 66 000 points while crashing 8 to 11 times. The avalanche, which is the whole premise, sits 80 to 130 m behind, out of view and inaudible, and when it finally wins it cuts to an empty blue screen. The camera breaks on the one move the game tells you to make (steer up the wall), so fix danger, wall and camera before adding anything.

| Promise | Score |
|---|---|
| 1. Goat with real fur and weight | 7.5 |
| 2. Full rider, IK hands on the horns | 7 |
| 3. Endless descent: caves, wall runs, avalanches | 6 |
| 4. Chase cam, see the whole mess | 5 |
| 5. In the browser, with Three.js | 9 |
| Fun | 4 |
| **Overall** | **6.5** |

## Protect

1. The ice cave: the teal light, the depth down the tube, and riding right round it. Holding D gives a full loop in 4 s and it works (`handcave-sheet.jpg`).
2. The goat's face and silhouette: slot pupils, blaze, beard, ringed horns (`goat-close-sheet.jpg`, `details-sheet.jpg`).
3. The rider's costume: hat with feather, goggles, moustache, knitted scarf, stitched jacket. The fist really closes round the horn (`r-handR-00.jpg`).
4. The village: cows cartwheeling away, exploding hay and fences (`village-07.jpg`, `ram-sheet.jpg`).
5. The avalanche model seen from the front, at 15 to 100 m (`lookback-01.jpg`, `backcaught-sheet.jpg`), and the late-afternoon light with the far peaks.
6. The poster-style HUD type, the fast restart, and the frame cost: about 6 ms per frame at 1600x900 on high.

## Findings, ranked

### 1. Holding W beats the game
- **Severity:** blocker. **Owner:** fx (`chase.ts`), track and props (placement).
- **Saw:** With W held and nothing else for 200 s, seeds 1 to 6 reached 4874 to 5399 m with 8 to 11 crashes each; three of the six were still running. With no key touched at all, seed 1 reached 3454 m and 23 204 style points, and seed 4 reached 3737 m. The bot's gap is mostly 80 to 130 m, and still 103 to 124 m beyond 2.6 km, so difficulty does not rise. See `nohandslong-sheet.jpg`, `deep-sheet.jpg`.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&seed=4" --out shots/critic/w --at 200 --keys "KeyW:0-200" --eval "[__game.phase,__game.score.distance|0,__game.score.style|0]"`
- **Why it hurts:** No decision matters, so there is no tension, no skill and no reason to retry.
- **Do:**
  - fx: in `Chase.step` use base speed `22 + 8 * smoothstep(300, 5000, distance)` and rubber band `max(0, gap - 35) * 0.2`. Set `START_GAP` 90 and `MAX_GAP` 110, first surge at 18 s. Keep the hesitation on the player's heels; it makes escapes possible.
  - track: cave pits are 9 to 16 m long and a galloping goat clears them without jumping. Make them 18 to 24 m.
  - props: keep the clear corridor, but whenever it is more than 3 m from u = 0, put a solid (rock, pine pair, hut, woodpile) on the straight line. One every 60 to 90 m from s = 200 in slope, forest, village and drop.
- **Fixed when:** over seeds 1 to 6, W-only dies between 700 and 2000 m, no input dies before 700 m, and the bot still passes 4000 m on at least four seeds with a mean gap of 30 to 70 m.

### 2. The wall run throws the camera through the cornice
- **Severity:** blocker. **Owner:** ui (`camera.ts`), sim (`ground.ts` `bounds`).
- **Saw:** Obeying "steer up the wall" and holding D parks the goat at u = 26.2, 2.3 m below the rim. The camera then sits inside the overhang: flat grey slabs cross the screen, icicles fill it, and the goat vanishes for most of 4 s (`handwall-06.jpg`, `handwall-07.jpg`, `handwall-09.jpg`). The left wall does the same (`wallleft-sheet.jpg`). The bot never shows this, because it rides the foot of the wall at u = 13.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=895" --out shots/critic/handwall --at 1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,7,8 --sheet 3 --size 1600x900 --keys "KeyW:0-12,KeyD:1.5-12"`
- **Why it hurts:** This is promise 3 and promise 4 failing together, for every new player, on first contact.
- **Do:**
  - sim: where the wall is steeper than 1.2 rad, start the soft rail 8 m below the edge instead of 3.5 m, so a held key settles at u of about 20.
  - ui: in `keepInside`, also clamp the eye to `|u| <= uMax - 2.5` and to the inner side of the wall. If something still blocks the line from eye to goat, shorten the distance down to 2.5 m; never push through geometry.
- **Fixed when:** the command above, and the same with `KeyA`, shows the whole goat and rider in all 12 frames.

### 3. You never see the thing that is chasing you
- **Severity:** blocker. **Owner:** ui (camera, HUD), fx.
- **Saw:** At 18 m behind, the forward view shows a faint pale vignette and nothing else (`near-03.jpg`, `near-04.jpg`). At 7 m it is still an empty sunny slope (`caught-03.jpg`). During a surge at 28 m only the bar turns red (`surge2-sheet.jpg`; `"/?auto=1&bot=1" --at 43,44.5,46,47.5,49,50`). `threat` is 0 beyond 80 m, so in normal play there is no visual or audible sign at all. Looking back is spectacular, but only holding C shows it, and the game never prompts for it.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=370" --out shots/critic/near --at 5,6,7,8,9,10,11,12,13 --sheet 3 --size 1600x900 --keys "KeyS:2-6.5,KeyW:7-20"`
- **Why it hurts:** The best asset in the game is invisible and the danger is a progress bar.
- **Do:**
  - fx: ramp `threat` from 110 m to 5 m. From 45 m down, send snow boulders bouncing past both sides of the camera (2 per second at 45 m, 10 per second at 10 m) and lay the wall's moving shadow over the slope from behind.
  - ui: on every surge start, and the first time the gap drops below 40 m, show a 0.9 s picture-in-picture rear view, framed like a wing mirror, top centre, 26% of the screen width. If a second scene render costs over 3 ms, instead swing the main camera to a side view for 0.8 s while the goat is on the ground with nothing solid within 40 m.
  - ui: show "C: look back" once, at the first surge.
- **Fixed when:** in the command above, every frame with a gap under 45 m shows snow from the avalanche without C, and a stranger can say what is behind them after 30 s of play.

### 4. Flip keys are silently ignored
- **Severity:** major. **Owner:** sim (`air.ts` `rotate`, `input.ts`).
- **Saw:** Release W 0.1 s before pressing S in the air and the backflip never starts, however long S is held. Press S in the same frame as releasing W and it works. Cause: `pitchArmed` needs a substep with `|pitch| < 0.1`, but the smoothed pitch jumps from 0.17 to below -0.1 in one frame. Everybody gallops with W into a jump, so everybody hits this.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=90" --out shots/critic/flipC --at 3.5,3.7,3.9,4.1,4.3 --size 640x360 --keys "KeyW:0-3.4,Space:2.4-3.3,KeyS:3.5-4.4" --eval "[__game.input.pitch.toFixed(2),__game.player.up.y.toFixed(2)]"` (`up.y` stays 0.97; the working case is `KeyS:3.4-4.3`).
- **Why it hurts:** Tricks feel broken at random, and they are the only expressive verb in the game.
- **Do:** Arm on the raw key, not the smoothed axis: armed as soon as the raw axis is 0 or has the opposite sign to its takeoff value. Do the same for spin.
- **Fixed when:** both key timings give `up.y < 0` by t = 3.9, and a unit test in `test/sim.test.ts` covers the sign-change case at 60 Hz and 30 Hz.

### 5. Crashing costs almost nothing, and falling in a hole moves you forward
- **Severity:** major. **Owner:** sim (`crash.ts`).
- **Saw:** A pit fall at s = 980 remounts at s = 998, beyond the pit; the whole mistake costs 18 m of gap (98 to 80, `pit2-sheet.jpg`). After a botched landing the goat slides on at 100 km/h for 1.6 s and the crash costs 15 m (`landcrash-sheet.jpg`). A tree costs 37 m, which is about right.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=915" --out shots/critic/pit2 --at 3.2,3.8,4.4,5,5.6,6.5 --sheet 3 --keys "KeyW:0-10" --eval "[__game.player.s|0,__game.avalanche.gap|0]"`
- **Why it hurts:** The brief says time is the only currency. Right now crashes are free.
- **Do:** Every crash should cost 30 to 45 m of gap. For a pit, hold the player until the avalanche has gained 35 m, then remount past the hole. For landings, raise the tumbling friction from 8 to 16 m/s². Give the player agency while down: each press of Space takes 0.15 s off, to a floor of 1.2 s, with the prompt "Mash SPACE!".
- **Fixed when:** gap before minus gap 3 s after remount is 30 to 45 m for pit, landing and tree, and mashing visibly shortens it.

### 6. The star of the game is less than a quarter of the screen high
- **Severity:** major. **Owner:** ui (`cameraMath.ts` `chaseShape`).
- **Saw:** At cruising speed goat plus rider take 21 to 26% of the frame height and the goat alone about 11% (`first60-03.jpg`, `gaitgame-sheet.jpg`). The faster you go, the smaller he gets: fov rises from 62 to 82 while distance grows from 4.8 to 5.6 m. The fur, the gait and the grip are all lost.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&bot=1" --out shots/critic/first60 --at 6,9,12 --sheet 3 --size 1600x900`
- **Why it hurts:** Promise 1 and 2 are paid for and then not shown.
- **Do:** Distance 4.4 m at low speed to 4.0 m at 36 m/s, fov 60 to 74, height 2.5 to 2.2 m, look point raised so the goat's back sits at 62% of the frame height. Get the sense of speed from the streaks, blur and shake that already exist. Add a carve offset: slide the camera 0.9 m to the outside of a turn, so the flank and the reaching arm show.
- **Fixed when:** goat plus rider measure 36 to 42% of the frame height at 100 km/h on open slope, and obstacles 40 m ahead are still visible above the hat.

### 7. In play you cannot see that he holds the horns
- **Severity:** major. **Owner:** goat (grip mounts, horn shape), then rider.
- **Saw:** From the chase camera both fists are hidden behind his chest and head. The elbows stick out at shoulder height and seem to end in stumps (`breath-crops.jpg`, all four). The grip itself is good, but only from the front (`r-handR-00.jpg`, `lookback-01.jpg`).
- **Reproduce:** `node tools/shot.mjs "/?auto=1" --out shots/critic/nohands --at 3,27 --sheet 2 --size 1600x900`
- **Why it hurts:** It is the exact detail the commissioner asked for by name.
- **Do:** Move the grip out along the horn to where it flares: about x = ±0.36 m, y = 1.55, z = -0.42 instead of x = ±0.17 (`FIT.gripR` in the contract, so the lead must agree). Drop the elbows 25 to 30 degrees below the shoulders. At speeds over 25 m/s lean the torso forward 20 degrees like a jockey, so posture changes with speed.
- **Fixed when:** in a straight-ahead chase frame at 100 km/h both gloves are visible outside the torso, wrapped round the horns.

### 8. Being swallowed is a blue slide with a table on it
- **Severity:** major. **Owner:** fx (`overlay.ts`, `chase.ts`), ui (`camera.ts` `#buried`, `menus.ts`).
- **Saw:** The results card appears in the very frame the wall touches him; within 0.3 s the view is plain murky blue and stays that way for good (`swallow-sheet.jpg`, `caught-sheet.jpg`). The code has an orbit camera for this moment, but the overlay at 97% opacity hides it completely.
- **Reproduce:** `node tools/shot.mjs "/?auto=1" --out shots/critic/swallow --at 10.2,10.4,10.6,10.8,11,12,14 --sheet 3 --size 1600x900 --keys "KeyS:4-30"`
- **Why it hurts:** The only ending in the game, and the biggest "mess" of all, is not shown.
- **Do:** 0 to 0.5 s: slow motion at 0.35, camera thrown 9 m ahead and turned back, so the wall breaks over goat and rider. 0.5 to 1.4 s: whiteout, fading out again by 2.2 s. After that: calm snow, settling powder, and the hat, one boot and two horn tips sticking out; the goat's head pops up at 3.5 s and bleats. Bring the card in at 1.8 s, in the lower third or on the right, with the dim layer at 25%. Space must still restart from 0.6 s.
- **Fixed when:** in frames at +0.3 s, +2.5 s and +4 s you can see, in order, the wall hitting them, the buried props, and the goat's head.

### 9. Falling into a pit shows fog and darkness
- **Severity:** major. **Owner:** ui (camera), fx (`ride.ts` crash burst).
- **Saw:** 160 powder puffs burst in mid-air and hide the goat; the camera hangs over a black hole; the rider is a 20-pixel speck (`pit2-01.jpg` to `pit2-05.jpg`, `seed2-03.jpg`). Then a hard cut 18 m ahead to a tiny goat without its rider (`pit2-06.jpg`). In the gorge this is the most common crash.
- **Reproduce:** the command of finding 5.
- **Do:** No powder for cause `pit`; a few ice chips off the lip instead. Camera stays at the near rim, 3 m above it, looking down: both bodies fall away against ice walls lit well enough to read (lift the pit wall brightness by half for the first 15 m), scarf trailing, a small puff and a distant bleat at the bottom. Then a 0.25 s snow wipe, and both of them clamber over the far rim.
- **Fixed when:** goat and rider are both identifiable in every frame of the first 0.9 s of the fall, and no frame shows the goat alone after a remount.

### 10. The crash camera watches from behind a tree, and from too far
- **Severity:** major. **Owner:** ui (`camera.ts`).
- **Saw:** In a forest crash the camera ends up behind pines, with goat and rider hidden or a few pixels high (`handforest-03.jpg` to `handforest-07.jpg`). The hut crash hides them too (`handvillage-10.jpg`). In the open, both bodies are only about 11% of the frame height (`landcrash-03.jpg`), and slow motion ends before the best part.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=250" --out shots/critic/handforest --at 2.5,3,3.5,4,4.5,5,5.5 --sheet 3 --size 1600x900 --keys "KeyW:0-10,KeyA:1.5-4"`
- **Do:** Follow the rider first, the goat second. Distance `3 + 0.4 * separation`, capped at 7 m, fov 50, height 1.6 m. Test eye-to-rider and eye-to-goat against `game.obstacles.near()` capsules (pine radius 1.6 m for this test). If blocked, try the other side, then straight above; hide any pine still within 2.5 m of the line. Slow motion 0.35 for 0.9 s.
- **Fixed when:** the rider is at least 20% of the frame height and unobstructed in every crash frame up to 1.2 s, in forest, village and slope.

### 11. The headbutt does nothing
- **Severity:** major. **Owner:** sim (`collide.ts`), props (smash strength).
- **Saw:** The same run into the cows, with and without Shift, scores the same 5300 points; the difference is 4 m of track. Running into things is enough, yet the first hint the game gives is "Headbutt soft things with Shift".
- **Reproduce:** `node tools/shot.mjs "/?auto=1&at=1122" --out shots/critic/ram --at 1.7,1.86,2.1,2.5,3.2 --sheet 3 --keys "KeyW:0-9,ShiftLeft:1.75-1.9" --eval "__game.score.style"`, then again without `ShiftLeft`.
- **Do:** Without ram: smashing costs 25% speed, scores 40%, no combo, the goat stumbles. With ram: 0.07 s of hit-stop (time scale 0.05), +4 m/s, full points, a "BONK!" callout, and the target flies 2.5 times as far with its own spin. A rammed cow or skier that hits another prop smashes it too.
- **Fixed when:** the two runs differ by at least 2.5 times in score and by 6 m/s in speed after the hit.

### 12. Every run is the same mountain
- **Severity:** major. **Owner:** track (seed and start in `main.ts`).
- **Saw:** Without `?seed` the seed is always 1, and "Ride again" starts at the same metre with the same snowmen, pits and surge times (`restart-sheet.jpg` against `start-sheet.jpg`).
- **Why it hurts:** "Endless" becomes "memorised" on the second try.
- **Do:** First run of a page load: a random seed, keeping the authored zone order. Every restart: set `game.startS` to the start of a random slope zone beyond the seventh zone. `reset()` already supports another start, so nothing needs rebuilding. Seed the surge timer from `startS` as well. Keep `?seed=` for tests, and base prop density on distance run, not on s.
- **Fixed when:** three restarts in a row show three different first 200 m, and `?seed=1` is still repeatable.

### 13. Style points are handed out and buy nothing
- **Severity:** major. **Owner:** sim (`score.ts`, `body.ts`).
- **Saw:** Four panels of one fence give ×5. The hands-off run holds ×8 (`nohandslong-01.jpg`). "Loop-de-Goat" can be paid 300 m after the loop, in the next flat zone: the bot looped in the cave (s about 870) and got it in the village at s = 1176. None of it affects survival.
- **Do:** Combo steps only for named tricks, rammed hits, near misses and wall rides; a fence row counts once. Pay the loop when theta passes a full turn, on the spot. Turn style into escape: each clean named trick gives a boost of `min(6, basePoints / 200)` m/s for 1.2 s, with a snow kick and a fov pulse, up to 42 m/s. Sketchy landings give none.
- **Fixed when:** a no-input run never goes above ×2, and one clean backflip visibly widens the gap by 5 to 8 m.

### 14. Wall runs and loops pass without a word
- **Severity:** major. **Owner:** ui.
- **Saw:** Eight seconds of wall run with the score at 0 the whole time; "Wall Ride" appears only after leaving (`gorge-sheet.jpg`). The camera copies 55% of the bank, so at the foot of the wall it reads as riding beside a wall, not on it (`gorge-05.jpg`).
- **Do:** While `wallrun` is on, show a live "WALL RIDE 3.2 s +384" next to the goat, growing with time, and bank it with a punch on exit. In the tube show an arc that fills over 360 degrees. Raise `rollShare` to 0.8 above a 0.9 rad bank, and drop the camera to 1.8 m above the wall, so the pit gapes sideways beneath him.
- **Fixed when:** a still from the gorge makes a stranger say "he is running on the wall", and the counter is visible within 0.4 s of touching it.

### 15. The first ten seconds teach the wrong thing
- **Severity:** major. **Owner:** ui (`hud.ts`).
- **Saw:** The first hint, at 0.1 s, is the headbutt, while the camera is still swinging and nothing is in reach (`start-sheet.jpg`). Flips are never mentioned after the title. The hint "Hold Space" appears even if the player has already jumped (`handjump-10.jpg`). Hints and zone cards sit on the horizon, exactly where the next obstacle appears.
- **Do:** Order by situation, one at a time, each ending as soon as the player does it: "A D carve" at 1.5 s; "Hold Space" 35 m before the first kicker; "Release Space, then S: backflip" at the first takeoff; "Shift: headbutt" 30 m before the first smashable; "Steer up the wall" 60 m before the first gorge pit, with an arrow to the nearer wall. Place hints at 72% of the height, zone cards top left under the speed.
- **Note:** I could not judge how long hints last. They run on wall-clock time and the capture tool does not. They should use game time.
- **Fixed when:** a newcomer lands a flip within 40 s without reading the title legend.

### 16. At speed his legs buzz
- **Severity:** major. **Owner:** goat (`gait.ts`).
- **Saw:** A full gallop cycle lasts 0.16 s at 28 m/s, over 6 strides per second; a real goat makes about 3. In motion this reads as a wind-up toy and takes away the weight (`gait28-sheet.jpg`, `gait-sheet.jpg`: frames repeat every 0.18 s).
- **Reproduce:** `node tools/shot.mjs "/dev/goat.html?view=side&dist=2.8&speed=28" --out shots/critic/gait28 --at 2,2.03,2.06,2.09,2.12,2.15,2.18,2.21,2.24,2.27,2.30,2.33 --sheet 4 --size 960x720`
- **Do:** Cap the cadence at 3.4 strides per second: gallop stride `max(1.4 + 0.11 * v, v / 3.4)`. Give it a real flight phase, body rising 0.12 m and pitching ±7 degrees, with a hard set-down on the front pair that shakes belly fur and beard. A little hoof slip in snow is fine.
- **Fixed when:** the same burst covers one cycle in 0.28 to 0.32 s and shows one frame with all hooves off the ground and the back arched.

### 17. The goat's breath looks like smoke from the rider's backside
- **Severity:** polish, but on screen all the time. **Owner:** fx (`ride.ts`).
- **Saw:** Vapour is born at the muzzle, falls back through the rider and hangs as a white ball on his back or on the goat's rump (`breath-crops.jpg`, top left, top right, bottom left).
- **Reproduce:** `node tools/shot.mjs "/?auto=1" --out shots/critic/nohands --at 3,27 --sheet 2 --size 1600x900`
- **Do:** Above 10 m/s emit two thin wisps, one per side, starting 0.35 m out from the muzzle, life 0.25 s, size at most 0.05, and fade anything within 0.4 m of the rider. Keep the big clouds for standing still.
- **Fixed when:** no vapour overlaps the rider in ten consecutive frames at 90 km/h.

### 18. Impact clouds swallow the goat
- **Severity:** polish. **Owner:** fx, props (`puffs.ts`).
- **Saw:** After a smash he is invisible for about 0.2 s, just when the hit should read (`ram-04.jpg`, `ram-05.jpg`). The landing cloud covers his legs.
- **Do:** Throw the powder sideways and forward, clear of the camera axis: nothing larger than 0.25 m within 1.2 m of the line from camera to goat. Fade puffs by distance to that line.
- **Fixed when:** horns and hat are visible in every frame of the `ram` command in finding 11.

### 19. The rim of the gorge looks unfinished
- **Severity:** polish. **Owner:** terrain (`dressing.ts`, `profile.ts`).
- **Saw:** Seen from the wall, the cornice is a flat grey ribbon with a ruler-straight edge, and the icicles are faceted, evenly lit teal cones floating off the lip (`handwall-04.jpg`, `handwall-07.jpg`).
- **Do:** Give the underside the snow material with noise displacement of ±0.4 m, a blue occlusion gradient, and a rounded lip of at least 4 segments. Attach icicles 0.2 m inside the snow, raise lathe sides from 5 to 9, add fresnel and a clear core, and vary length by 4 times. Bare rock streaks should also stop reading as brown blur near the camera: add a detail layer at 0.5 m scale.
- **Fixed when:** `handwall-04` at full size has no flat single-colour area wider than 80 px.

### 20. The title hides its hero
- **Severity:** polish. **Owner:** ui, sky and fx for the avalanche.
- **Saw:** Goat and rider take a third of the height, and the button stands on the hooves. The parked avalanche looks like a boulder floating in the sky, because its underside shows above the ridge (`title-00.jpg`, `title-01.jpg`). The horns on the logo hover above the letters.
- **Reproduce:** `node tools/shot.mjs "/" --out shots/critic/title --at 1,3,6,10 --sheet 2 --size 1600x900`
- **Do:** Low three-quarter camera at 3.6 m, fov 40, goat's face at 60% of the width, logo top left, button and a two-line legend bottom left. Rest the avalanche on the ridge line (sink it 15 m) and let it rumble and spill. Grow the horns out of the O and the A.
- **Fixed when:** the goat's eye is readable in a 640 px wide thumbnail and nothing overlaps him during the whole orbit.

### 21. The cave mouth looks painted onto the snow
- **Severity:** polish. **Owner:** terrain (`material.ts`, `portal.ts`).
- **Saw:** Ice texture bleeds over snow and rock with soft ragged edges, and a thin dark line cuts across it (`first60-06.jpg`, `near-07.jpg`).
- **Reproduce:** `node tools/shot.mjs "/?auto=1&bot=1" --out shots/critic/mouth --at 17,17.5,18 --sheet 3 --size 1600x900`
- **Do:** Blend by height and slope with a narrow 0.6 m transition, heap a snow drift along the foot, and set a ring of real ice blocks and long icicles round the opening to cover the seam.
- **Fixed when:** the border between snow and ice has a visible thickness and the dark line is gone.

### 22. Scales on his face, glitter in his fur
- **Severity:** polish. **Owner:** goat (`fur.ts`, `parts.ts`).
- **Saw:** Up close, cheek and ear have a cell pattern like reptile skin (`goathead-00.jpg`). In the cave the fur edge breaks into bright gold single pixels (`breath-crops.jpg`, bottom right).
- **Do:** Replace the cell pattern with short hair strokes that follow the bone, 6 to 10 mm long, normal strength halved. For fur tips, use alpha to coverage with a mip-stable width of at least 1.2 px and lower the rim light in caves by 40%.
- **Fixed when:** no cells show at `look=head`, and a 0.06 s burst in the cave shows no sparkling pixels on the outline.

### 23. Gaps in the sound code (read, not heard)
- **Severity:** polish. **Owner:** audio, plus ui for the key hint.
- **Saw in the code:** Avalanche rumble and threat music depend on `threat`, so they are silent beyond 80 m, which is almost all of normal play. Audio listens for the `zone` event, but no module ever emits it, so the zone shimmer never plays. M mutes, but neither title nor pause screen says so.
- **Do:** Drive a low rumble from the gap itself: audible at 130 m, clearly directional, doubled during a surge. Emit `zone` from sim when `zoneAt(p.s)` changes. Add "M Sound" to title and pause.
- **Fixed when:** `grep -rn "emit('zone'" src` finds a line, and rumble gain is above 0 at a gap of 100 m.

### 24. One dropped frame in caves and the village
- **Severity:** polish. **Owner:** not located; look at terrain chunk building first.
- **Saw:** Frames are cheap: median 6.0 to 6.6 ms, p95 about 8 ms at high quality, 3.2 ms on low. But all five cave runs, and one of two village runs, had a JavaScript spike of 16 to 23 ms. Slope, forest and gorge stayed near 3 ms (one run each). The machine had other load, so treat the size with care.
- **Reproduce:** `node tools/shot.mjs "/?auto=1&bot=1&zone=cave" --fps 300 --size 1600x900`
- **Do:** Log the slowest frame with the system that caused it, then split that work or warm it up during the title.
- **Fixed when:** the maximum JS time is below 6 ms in three runs in a row.

### 25. "New best!" covers the number it celebrates
- **Severity:** polish. **Owner:** ui (`menus.ts`, `style.ts`).
- **Saw:** The stamp lies over the DISTANCE label (`caught-06.jpg`). "Best" mixes metres and points into one figure, without saying so.
- **Do:** Put the stamp on the top right corner, half off the ticket. Show Total = distance + style as the large number, with "Best" beside it, and one line on how far short you fell ("312 short of your best").
- **Fixed when:** every label is readable with the stamp on.

## One bold idea: the postcard

Every run ends with a picture worth sending. During the run the game quietly keeps one frame of the best disaster: the longest rider flight, the most cows in the air, or the last look at the wall. On the game-over screen it lands on the table as an Alpine postcard: white border, slight tilt, the real screenshot, a stamp with the goat's head, a postmark with the metres, and a line that fits what happened, such as "Greetings from the Eishöhle. Four cows. No regrets." One button copies it, one saves it.

It fits in an hour. On `crash`, `smash` with two or more props in 0.5 s, and `caught`, wait 0.3 s, then call `drawImage` from the WebGL canvas into an 800x500 2D canvas right after `sky.render()` in the same step, and keep the frame with the highest score. Text and stamp are drawn into the same canvas, `toBlob` feeds the clipboard and the download link. It pays for the crash camera work in findings 8, 9 and 10, so do those first.

## Not verified

- Sound was only read in code.
- Real-time feel, gamepad, and frame cost on a high-density screen (the game renders at up to 1.5 times there; the tool uses 1).
- How long hints, callouts and zone cards stay up, for the reason given in finding 15. Their overlaps in my images may come from the tool.
