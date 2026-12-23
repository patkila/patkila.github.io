# Goatfall

Ride a goat down an endless Alpine descent while an avalanche chases you. It runs in the browser, built with Three.js.

![The rider and goat gallop into an Alpine village as a headbutted cow flies ahead](docs/goatfall.jpg)

## Play

Download `goatfall.html` from the latest release and open it in Chrome on a desktop computer. The file contains the whole game and works offline.

| Key | Action |
|---|---|
| A / D | Steer, or spin in the air |
| W | Gallop, or frontflip in the air |
| S | Brake, or backflip in the air |
| Space | Hold and release to jump; mash after a crash to climb back on |
| Shift | Headbutt |
| B | Bleat |
| C | Look back |
| Esc / M | Pause / sound |

The arrow keys work too. Steer up the gorge walls to ride them, jump the crevasses, and keep moving.

## Develop

```bash
npm install
npm run dev     # http://localhost:5199
npm test
npm run build   # writes the whole game to dist/index.html
```

`src/contract.ts` holds the shared types and `src/track.ts` the one surface that physics and rendering both use. Every other folder in `src` is one system of the game. `tools/shot.mjs` plays a scripted run, saves pictures of it, and measures the cost of a frame.
