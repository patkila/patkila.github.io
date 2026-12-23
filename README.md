# Goatfall

Ride a goat down an endless Alpine descent while an avalanche chases you. It runs in the browser, built with Three.js.

Goatfall is inspired by [Goat Kicker](https://lumhop.com/goatkicker) by [offsyntax](https://x.com/offsyntax/status/2135464555870290047). The feature list in the [initial prompt](docs/initial_prompt.md) comes from their post.

**[Play Goatfall in your browser](https://rupertgermann.github.io/goatfall/)**. There is nothing to install.

[![The Goatfall title screen: a rider in a red jacket grips the horns of a furry goat on a snowy slope](docs/screenshots/title.jpg)](https://rupertgermann.github.io/goatfall/)

## The ride

The mountain never ends, and the avalanche never stops. If you only gallop straight ahead, it catches you after about a kilometre. Flips, wall rides and headbutts score style points.

<p>
  <img src="docs/screenshots/village.jpg" alt="The rider and goat gallop into a village as a headbutted cow flies ahead" width="49%">
  <img src="docs/screenshots/wall-ride.jpg" alt="The goat gallops along a gorge wall beside a deep blue crevasse" width="49%">
</p>
<p>
  <img src="docs/screenshots/ice-cave.jpg" alt="The goat races through a turquoise ice cave towards the bright exit" width="49%">
  <img src="docs/screenshots/avalanche.jpg" alt="Looking back at the goat and rider with a wall of snow close behind them" width="49%">
</p>

When it is over, you get your score and a postcard from the mountain.

![The end of a run: the goat's head, a boot, a hat and a hand stick out of the snow beside a postcard and a score of 12,901](docs/screenshots/end.jpg)

## Controls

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

Goatfall is tested in Chrome on a desktop computer. Safari, Firefox and gamepads are untested.

## Play offline

Download `goatfall.html` from the [latest release](https://github.com/rupertgermann/goatfall/releases/latest) and open it in Chrome. The file contains the whole game.

## Develop

```bash
npm install
npm run dev     # http://localhost:5199
npm test
npm run build   # writes the whole game to dist/index.html
```

`src/contract.ts` holds the shared types and `src/track.ts` the one surface that physics and rendering both use. Every other folder in `src` is one system of the game. `tools/shot.mjs` plays a scripted run, saves pictures of it, and measures the cost of a frame.

Every push to `main` runs the tests, builds the game and publishes it with the [Pages workflow](.github/workflows/pages.yml). If a test or the build fails, the previous version stays online.

## Support

Support development on [Patreon](https://patreon.com/rupertgermann) or [Buy Me a Coffee](https://buymeacoffee.com/rupertgermann).

## License

Goatfall is released under the [MIT license](LICENSE). Three.js has its own MIT copyright notice, and the built HTML file includes both.
