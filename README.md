# Slowheart

Something a mile long is swimming under the clouds. You fly a tiny glider beside it.

A 3D browser game in three.js, in development. The opening comes first: the cloud sea, the breach and the glider.

## Run it
```
node tools/serve.mjs . 5173
```
Then open http://127.0.0.1:5173/ in a browser with WebGL2. There is no build step.

## Controls
| | Mouse and keyboard | Gamepad | Touch |
|---|---|---|---|
| Steer | Mouse, arrow keys or WASD | Left stick or d-pad | Drag on the left half |
| Boost | Hold the left button, Shift or Space | A or right trigger | Hold the right half |
| Pause | Escape or P | Start | Pause button |
| Restart | R | | In the pause menu |

Up climbs. The pause menu can invert that, and also holds sound, steering sensitivity, camera shake and picture quality.
Fly close to the clouds or the creature to charge the boost.

F shows frame rate and flight numbers, 1 to 6 jump ahead to a moment, O hands over to the autopilot.

Picture quality is chosen for you at first. A quality picked in the pause menu wins; it starts with the next page load.
Only after the graphics card let go of the game does one visit start a level lower.

The lettering is [Brygada 1918](https://github.com/kosmynkab/Brygada-1918), shipped under the SIL Open Font License (`assets/fonts/OFL.txt`). `tools/woff2.mjs` packed it.
