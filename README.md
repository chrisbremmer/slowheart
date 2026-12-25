# Slowheart

![A huge whale-like creature rises out of a sea of clouds at sunrise. A small glider with orange cloth wings flies in front of it.](docs/gameplay.jpg)

Something a mile long is swimming under the clouds. You fly a tiny glider beside it.

Slowheart is a flying game for the web browser. You start above a sea of clouds just after sunrise. A shape gathers below you, you hear it call, and after about twenty seconds it leaps out of the clouds, arches over and dives back in. The picture is a frame of play, made smaller and not changed in any other way.

## State
This is only the opening, about a minute long. You can fly on after it, and the creature leaps again about once a minute. The full game, a hunt, is not built, so there is nothing to win yet.

The opening is still being worked on. [PROGRESS.md](PROGRESS.md) says where it stands, and there is a list of [what still looks fake](docs/how-it-was-made.md#what-still-looks-fake).

## Run it
Get the files of this repository and [Node.js](https://nodejs.org), which runs its small web server. Nothing else has to be installed or built.

```
node tools/serve.mjs . 5173
```

Then open http://127.0.0.1:5173/ in your browser. Any other web server will do too, but opening `index.html` straight from the disk does not work.

## Controls
| | Mouse and keyboard | Gamepad | Touch screen |
|---|---|---|---|
| Begin | Click, Enter or Space | A or Start | Tap |
| Steer | Mouse, arrow keys or W A S D | Left stick or d-pad | Drag on the left half |
| Boost | Hold the left button, Shift or Space | Hold A or the right trigger | Hold the right half |
| Pause | Escape or P | Start | Button at the top right |
| Restart | R | In the pause menu | In the pause menu |

Up climbs and down dives. The bar at the bottom left is your boost. Dip to the cloud tops or pass close to the creature to fill it. Hitting the creature hard spills some.

Settings, on the title screen and in the pause menu, has sound, steering sensitivity, inverted up and down, less camera shake, picture quality and full screen.

To look around: 1 to 6 jump to moments of the flight (4 is the top of the leap), O lets the game fly itself, and F shows the frame rate and other numbers.

## What it needs
- **A browser with WebGL 2.** A current Chrome, Edge, Firefox or Safari should do. So far it has only been tested in Chrome on a Mac.
- **A good graphics card.** On an Apple M1 Pro at 1920 x 1080 and high quality it last ran at about 50 to 60 frames a second, slowest during the leap. A steady 60 is the goal and is not reached yet.
- **Slower computers.** The game times your graphics card at the start, picks low, medium or high quality, and draws fewer pixels if frames stay slow. You can also choose the quality yourself.
- **Phones.** Touch controls are built in, but the game itself warns that a phone may run it slowly.

It loads about 3 MB. It sends nothing anywhere, and your settings stay in your browser.

## How it was made
It was built with Claude Code, by many agents working in parallel. They made several versions of the clouds, the creature and the flight, judged how they look against real photos, and merged the best parts.

Code makes every model, surface and sound when the page opens. There are no 3D files, photos or recordings in the game. [How it was made](docs/how-it-was-made.md) tells more. If you want to read the code, begin with [docs/CONTRACTS.md](docs/CONTRACTS.md), the rules that all its parts share.

## Credits and licences
- **Slowheart:** MIT licence, see [LICENSE](LICENSE).
- **[three.js](https://threejs.org) 0.187.0,** the library that draws the 3D picture, shipped in `vendor/`: MIT licence, see [vendor/three-LICENSE](vendor/three-LICENSE).
- **[Brygada 1918](https://github.com/kosmynkab/Brygada-1918),** the lettering, by the Brygada 1918 Project Authors: SIL Open Font License 1.1, see [assets/fonts/OFL.txt](assets/fonts/OFL.txt).
