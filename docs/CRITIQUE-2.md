# GOATFALL: second critique

Written by an independent critic who did not build the game.
The scores were set after more than ten hand-played runs on ten seeds, a start in every zone and one 145 s bot run, before the first critique was opened.
All images are in `shots/critic2/`.

## Cold scores

| What was ordered | Score |
|---|---|
| A goat with real fur and weight | 8 |
| A full rider, with hands gripping the horns | 8 |
| An endless Alps descent: ice caves, wall runs, avalanches | 8 |
| A third-person chase cam, so you can see the whole mess | 6 |
| All in the browser, with Three.js | 9 |
| Fun | 7 |
| **Overall** | **7.5** |

**Verdict.** This is now a real game: the wall runs, the ice loops, the flying cows and the look back at the avalanche are worth showing to anyone.
The weak part is the camera, which loses the goat behind pines, at every remount and in every crevasse, so you miss parts of the mess you were promised.
Fix the first five findings below and it is an 8.5; none of them needs new content.

## Limits of this check

- I played through a tool that steps the clock and saves stills. I cannot feel timing in real time and I cannot hear sound.
- Hint and callout fades run on the wall clock, so stills can show two prompts on top of each other. I did not count that as a fault.
- Whole-frame times are not reliable: another project was using the graphics card. JavaScript times are usable.

## The 25 earlier findings

18 fixed, 7 partly, 0 not fixed.

| # | Finding | State | Measured |
|---|---|---|---|
| 1 | Holding W beats the game | Fixed | Seeds 1 to 6. W only dies at 918 to 1069 m (target 700 to 2000). No input dies at 562 to 820 m; four of six pass the 700 m limit by up to 120 m, but the problem is gone. Bot reaches 5572 to 6156 m with a mean gap of 53 to 60 m. |
| 2 | Wall run throws the camera through the cornice | Fixed | Goat and rider whole in 12 of 12 frames with `D` and with `A`. |
| 3 | You never see the thing chasing you | Partly | Look back, frost and boulders work very well. The mirror still shows empty snow at 33 to 41 m. See finding 4. |
| 4 | Flip keys silently ignored | Fixed | `up.y` at 3.9 s is -0.62 and -0.98. Unit tests are in `test/sim.test.ts`; I read their names, not whether 30 Hz is covered. |
| 5 | Crashing costs almost nothing | Fixed | Pit 44 to 56 m, tree 31 to 35 m (target 30 to 45). Mashing cuts the down time from 2.38 to 1.78 s. In the first 10 s a crash costs only 6 to 13 m, because the avalanche is still gathering speed. That is fair to a beginner. |
| 6 | The star is less than a quarter of the screen | Fixed | About 38% of the frame height at 101 km/h (target 36 to 42%). |
| 7 | You cannot see that he holds the horns | Fixed | Both gloves are visible round the horns from behind (`crop-hands.jpg`, `crop-cavefur.jpg`). |
| 8 | Being swallowed is a blue slide | Partly | On open snow: wall, whiteout, hat and boot in the snow, goat's head. Excellent. In a crevasse nobody is in the picture. See finding 2. |
| 9 | Pit fall shows fog and darkness | Partly | Both bodies are readable for the first 0.9 s, as asked. Then about 1 s of near black. See finding 6. |
| 10 | Crash camera behind a tree and too far away | Partly | Slope and village are good. Seven of seven tree crashes hide the rider for 0.17 to 0.53 s. See finding 1. |
| 11 | Headbutt does nothing | Fixed | 1780 against 224 points at 2.5 s (8 times; target 2.5). 28 against 17.4 m/s at 2.1 s (target +6). |
| 12 | Every run is the same mountain | Partly | A page load is a new mountain. A restart can repeat: seed 9 starts at 4773, 2061, 4773 m. See finding 12. |
| 13 | Style points are handed out and buy nothing | Fixed | No input: combo never above x1 on six seeds. A clean backflip lifts him from about 27 to 33.8 m/s. The 5 to 8 m gain is covered by a unit test; I did not measure it myself. |
| 14 | Wall runs and loops pass without a word | Fixed | Live counter within 0.3 s, loop ring, rolling camera. |
| 15 | The first ten seconds teach the wrong thing | Partly | Hints now follow the situation, but stay too long. See finding 5. I cannot test "a newcomer lands a flip within 40 s". |
| 16 | Legs buzz at speed | Fixed | One cycle in about 0.28 to 0.30 s, with a gathered flight frame and an arched back (`gait28-07.jpg`). |
| 17 | Breath looks like smoke | Fixed | No vapour on the rider in 16 frames in a row at 110 km/h. |
| 18 | Impact clouds swallow the goat | Fixed | Hat and horns visible in every frame of the ram run. |
| 19 | The rim of the gorge looks unfinished | Partly | Rounded lip and good icicles. The underside is still one smooth blue face, far wider than 80 px, on a ruler-straight rock edge (`f2D-04.jpg`, `crop-cornice.jpg`). At speed it passes; not worth more work now. |
| 20 | The title hides its hero | Fixed | The eye reads clearly and nothing covers him during the orbit. |
| 21 | The cave mouth looks painted on | Fixed | A thick ring of ice blocks (`f21-03.jpg`). |
| 22 | Scales on the face, glitter in the fur | Fixed | No cells at `look=head`; no sparkling pixels in a 0.05 s burst in the cave. |
| 23 | Gaps in the sound code | Fixed in code | `zone` is emitted in `src/sim/index.ts`; rumble gain is above 0 below 150 m. Not heard. |
| 24 | One dropped frame in caves and the village | Fixed | JavaScript maximum 6.5, 5.1 and 5.5 ms in the cave, 2.9 ms in the village (was 16 to 23). One run misses the 6 ms target by 0.5 ms; that cannot drop a frame. |
| 25 | "New best!" covers the number | Fixed | Every label is readable. |

## What to fix now, in this order

There is no blocker. The first five are what stands between this and "the coolest".

### 1. Pines cover the goat, while riding and in every tree crash
- **Severity:** major. **Owner:** ui-camera, with props.
- **Saw:** At 111 km/h a pine fills the whole picture and only a speck of the rider shows (`pipetree-06.jpg`). In all seven tree crashes the camera starts behind or inside the tree, for 0.17 to 0.53 s (`runE-05.jpg`; `runD-11.jpg` is an almost black screen). A snowman does the same (`runA-16.jpg`). Over a whole run it is rare: my probe counted 0 to 2% of the riding frames. That is a low estimate, because it counts pines as thin cones. It comes exactly when you pass close: in the command below a pine covers him in five of six frames.
- **Reproduce:** `node tools/shot.mjs "/?seed=3&auto=1&zone=halfpipe" --out shots/critic2/pipetree --at 9.5,10.17,10.5,11.83,12.17,12.5 --keys "KeyW:0-12,KeyA:1-2.5,KeyD:3-5,KeyA:6-8" --sheet 3 --size 1600x900`
- **Why it hurts:** The near miss and the crash are the best moments, and they are the ones you cannot see. The steering is blind for that time too.
- **Do:** The chase camera ignores props on purpose, and nothing fades them. Dither out every pine and other tall prop that is within 1.5 m of the line from the camera to the rider's chest, or within 3 m of the camera. Fade over 0.1 s, down to 15% opacity or less, and keep the shadow. The avalanche chunks already have such a dither in `src/fx/avalanche.ts`. Use the same rule for the crash camera, active from the first frame of the crash.
- **Fixed when:** in the command above the rider's hat and the goat's rump show in every frame, and in seven tree crashes the rider is never hidden for more than 0.1 s.

### 2. Die in a crevasse and the ending has nobody in it
- **Severity:** major. **Owner:** ui-camera, with fx (burial).
- **Saw:** 12 of 12 beginner runs (seeds 1 to 6, W only and no input) end inside a crevasse. The result screen is then an empty blue hole with logs and snow lumps hanging in the air (`ending-02.jpg`, `pitend3-02.jpg`, `pitnone-sheet.jpg`). In five endings at 1600x900 there was no goat, no hat and no boot, up to 17 s after the catch. In small windows a boot hangs in mid-air. The postcard shows two tiny dark figures.
- **Reproduce:** `node tools/shot.mjs "/?seed=1&auto=1" --out shots/critic2/pitswallow --at 45.6,46.8,47.2,47.6,49.6,51.6 --keys "KeyW:0-90" --sheet 3 --size 1600x900`
- **Why it hurts:** The joke with the buried hat and the goat's head is the best ending in the game, and a new player does not get it.
- **Do:** When he is caught in a pit, fill the pit: raise a snow surface to 0.5 m below the rim during the whiteout, put the burial on it, and use the camera of the open-snow ending. If that is too much, move the burial and its camera 12 m past the far rim. For the postcard, take the best moment with the goat at least 25% of the picture height, and never one from inside a pit.
- **Fixed when:** at +4 s the same 12 runs show snow, the hat or boot, and the goat's head, with nothing hanging in the air.

### 3. The goat is lost at every remount
- **Severity:** major. **Owner:** ui-camera.
- **Saw:** After a crash the camera glides for 1 s from a fixed point in the world while the goat leaves at 14 m/s. He is out of the picture for 0.02 to 0.33 s, and then smaller than 12% of the height for up to 0.6 s. In `house-21.jpg` the player has control and there is no goat on the screen, only snow and a shadow. See also `recover-03.jpg` to `recover-09.jpg`.
- **Reproduce:** `node tools/shot.mjs "/?seed=17&auto=1&zone=village" --out shots/critic2/house --at 7.4,7.6,7.8,8.0,8.2,8.4 --keys "KeyW:0-20,KeyA:1.5-2.2,KeyA:4.2-4.7" --sheet 3 --size 1600x900`
- **Why it hurts:** You get the reins back and cannot see what you steer, often with the avalanche 15 m behind. Climbing back on is also a gag that nobody sees.
- **Do:** Store the start of the glide relative to the goat, not to the world, and cut it to 0.3 s. Or cut hard to the chase camera behind a 0.2 s burst of snow. Start it 0.3 s before the remount, so that the rider is seen landing in the saddle.
- **Fixed when:** he is on the screen in every frame of the remount, and at least 25% of the height within 0.25 s.

### 4. The mirror shows empty snow when the avalanche is right behind
- **Severity:** major. **Owner:** ui-camera (`cameraMirror.ts`).
- **Saw:** With the gap at 33 to 41 m the plate says "LAWINE 35 M" and the mirror shows a quiet slope (`wall-18.jpg` to `wall-20.jpg`, `mir-02.jpg` to `mir-06.jpg`). At the same second `C` shows a huge white wall (`mirc-02.jpg`). In a cave there is one lump at 13 m and almost nothing at 12 m (`runE-22.jpg`, `runE-26.jpg`). Two loose scarf ends float in the middle of the glass. On an open floor at 10 to 15 m it works.
- **Reproduce:** `node tools/shot.mjs "/?seed=31&auto=1&zone=gorge" --out shots/critic2/mir --at 15,15.4,15.8,16.2,16.6,17 --keys "KeyW:0-20,KeyD:0.7-3,KeyA:6-9.5,Space:12-12.5,KeyD:12.6-15" --sheet 3 --size 1600x900`
- **Why it hurts:** It is the one instrument that sells the chase, and it says "all clear" when it is not.
- **Do:** Aim at the real front of the avalanche, at his own height on the wall and not at the valley floor. Put the horizon in the upper third, so that the front is in the glass at every gap below 55 m. In a cave, send the front up the full tube. Hide the scarf and the rider in the mirror pass.
- **Fixed when:** in the command above, and in a cave at 12 to 40 m, snow from the avalanche covers at least a quarter of the glass in every frame.

### 5. Hints stay after their moment and then give wrong advice
- **Severity:** major. **Owner:** ui-hud (`hud.ts`).
- **Saw:** "HOLD SPACE" stays for 5 s after the ramp has gone by (seed 1234 from 33 to 137 m, seed 23 from 37 to 112 m). "SHIFT HEADBUTT" shows on the gorge wall with nothing to hit (`f2A-sheet.jpg`, 3 to 8 s). "Release Space, then S: backflip" is still there after the landing, when `S` is the brake.
- **Reproduce:** `node tools/shot.mjs "/?seed=1&auto=1&at=895" --out shots/critic2/f2A --at 3,4,5,6,7,8 --keys "KeyW:0-12,KeyA:1.5-12" --sheet 3 --size 1600x900`
- **Why it hurts:** A beginner obeys the hint. He jumps on flat snow, rams the air, or stops himself in front of an avalanche.
- **Do:** End each hint with its cause: jump when the kicker is passed, headbutt when the target is passed or not on his course, flip at touchdown. Show headbutt only if the obstacle is 8 to 30 m ahead and less than 1.5 m beside his path (it is 8 m now), and never on a wall. Keep a minimum of 0.8 s so that nothing flickers.
- **Fixed when:** on seeds 1, 23, 42 and 1234 no hint is visible more than 0.5 s after its cause is gone, and never the flip hint on the ground.

### 6. The pit fall ends in a black screen, and an avalanche block can cover it
- **Severity:** major. **Owner:** ui-camera and terrain; fx for the block.
- **Saw:** From 0.9 s after the fall the picture is near black, with a powder cloud over both bodies, for about 1 s (`f5pit-09.jpg` to `f5pit-14.jpg`). With the avalanche close, one flat grey block fills the screen, half of it in dither noise (`pitswallow-08.jpg`, `runF-19.jpg`).
- **Reproduce:** `node tools/shot.mjs "/?seed=1&auto=1&at=915" --out shots/critic2/f5pit --at 3.6,4.4,4.6,4.8,5,5.4 --keys "KeyW:0-10" --sheet 3 --size 1600x900`; for the block, use the command of finding 2 at 47.2 s.
- **Why it hurts:** W-only runs fall into four or five pits before they die, and each fall is a second of nothing with "MASH SPACE" on it.
- **Do:** Put a snow floor with a blue glow 9 m down, let them land on it with a puff, and hold the camera 5 m from the rider for the mash. Light the lower half to at least 15% brightness. Hide any avalanche block within 6 m of the camera completely instead of dithering it; the limit is 4 m now.
- **Fixed when:** both bodies read in every frame until the remount, and no single block covers more than a third of the screen.

### 7. The flip key becomes the brake at touchdown
- **Severity:** major. **Owner:** sim (`input.ts`, `air.ts`).
- **Saw:** With `S` held through the landing of a backflip he goes from 27 to 12.7 m/s in 0.6 s, although the flip was meant to be a reward. Let go in the air and he keeps 30 to 34 m/s.
- **Reproduce:** `node tools/shot.mjs "/?seed=8&auto=1" --out shots/critic2/flip --at 3.8,4,4.2,4.4,4.6 --keys "KeyW:0-2.6,Space:2.2-3.0,KeyS:3.15-5.2" --sheet 3 --size 1600x900 --eval "__game.player.speed"`. Compare with `KeyS:3.15-3.95`.
- **Why it hurts:** Everybody holds the key too long the first few times. The trick then feels like a crash, and they stop doing it.
- **Do:** A pitch key that was pressed in the air must not brake after landing until it is released once. The game already ignores keys held from before takeoff for tricks; do the same in the other direction.
- **Fixed when:** both versions differ by less than 2 m/s one second after landing.

### 8. The title shows him holding on with one hand
- **Severity:** polish. **Owner:** rider (`ride.ts`).
- **Saw:** In all six title frames from 1 to 30 s the near hand rests on his thigh, and the near horn cuts across his chest into the jacket (`crop-title1.jpg`, `crop-title20.jpg`).
- **Reproduce:** `node tools/shot.mjs "/?seed=1" --out shots/critic2/f20 --at 1,3,6,10,20,30 --sheet 2 --size 1600x900`
- **Why it hurts:** "Hands gripping the horns" was ordered, and this is the first picture and the likely screenshot.
- **Do:** Both hands on the horns on the title. Free one hand only for the hat tip, and use the far one. Lean the torso back about 10 cm, so that the horn clears the jacket by 5 cm.
- **Fixed when:** both gloves hold a horn in five of the six frames, and the horn never enters the cloth.

### 9. A hard shadow edge travels with the goat
- **Severity:** polish. **Owner:** sky (`lights.ts`).
- **Saw:** Shadows stop at a straight line about 30 m out, and the line moves with him (`f2D-00.jpg` left of centre, `title-05.jpg` left). In the look back it is a jagged dark slab in front of the avalanche (`caught-09.jpg`).
- **Reproduce:** `node tools/shot.mjs "/?seed=9&auto=1" --out shots/critic2/caught --at 9.5,10 --keys "KeyS:1-14,KeyC:9-11" --sheet 2 --size 1600x900`
- **Why it hurts:** It is the only thing in the landscape that says "computer graphics", and it spoils the best view in the game.
- **Do:** Fade the shadow to nothing over the last 8 m of the map. If the far slopes then look too bare, add a second, coarse map to 120 m on high quality only.
- **Fixed when:** no straight shadow border can be found in these frames.

### 10. The way out of a cave is a paper cut-out
- **Severity:** polish. **Owner:** terrain, with sky.
- **Saw:** For about 3 s before the exit, from about 100 m away, the outside is a few flat dark blue shapes without texture (`caveexit-03.jpg`, `crop-exit.jpg`). Close up it is fine.
- **Reproduce:** `node tools/shot.mjs "/?seed=3&auto=1&bot=1&zone=cave" --out shots/critic2/caveexit --at 9.35,10.05,10.75,11.45 --sheet 2 --size 1600x900`
- **Why it hurts:** The light at the end of the tunnel should pull you on. It looks unfinished instead.
- **Do:** Put a warm white glow in the opening from 120 m, and dissolve it from 40 m to 15 m into the finished landscape. It hides the shapes and costs one plane.
- **Fixed when:** from 120 to 40 m the exit is the brightest spot on the screen, and no flat polygon shows in it.

### 11. "BONK! Beef airlines" does not fit on the screen
- **Severity:** polish. **Owner:** ui-hud (`style.ts`).
- **Saw:** At 1600x900 the text settles at 957 to 1705 px, so 105 px are cut off (`f11ram-05.jpg`). The best joke loses its last word.
- **Reproduce:** `node tools/shot.mjs "/?seed=1&auto=1&at=1122" --out shots/critic2/f11ram --at 2.1,2.3,2.5 --keys "KeyW:0-9,ShiftLeft:1.75-1.9" --sheet 3 --size 1600x900`
- **Do:** Break the line after "BONK!", with the second line at 60% of the size. Hold it at least 0.8 s: the next hit replaced it after 0.25 s.
- **Fixed when:** every callout, the longest one included, ends at least 24 px before the edge at 1600x900 and 1280x720.

### 12. Restarts can repeat the same start
- **Severity:** polish. **Owner:** track (`Track.start`).
- **Saw:** Seed 9 starts its restarts at 4773, 2061, 4773, 9253 and 2061 m. Seed 12345 repeats the second start on the fourth try. Seeds 1 and 777 are fine for the first three.
- **Reproduce:** call `new Track(9).start(n)` for n = 1 to 5.
- **Do:** Shuffle the list of open zones once per seed and walk through it, instead of drawing again each time.
- **Fixed when:** no start repeats before the list is used up, for seeds 1 to 50.

## Leave these alone

The wall ride and its camera roll, the ice loops, the cows, the look back, the burial on open snow, the postcard and the lettering.
They are the reason to show this game to somebody.
