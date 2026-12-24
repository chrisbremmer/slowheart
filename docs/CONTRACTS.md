# Slowheart: shared interfaces

Plain ES modules, WebGL2, three.js 0.187.0 from `vendor/`. No build step, no other libraries. Everything is made in code.
Units are metres, seconds, radians. Y is up. The player starts flying toward -Z. The sun is ahead and to the right (`SUN_DIR`, 7.8 degrees up).

## Who owns what
| Folder | Owner | Must export |
|---|---|---|
| `src/env/` | environment (sky, clouds, light, exposure, colour: one agent only) | `Env` in env.js; `GLSL_LIGHT`, `LIGHT_UNIFORMS` in lighting.js |
| `src/creature/` | creature (body, hide, eye, fins, growths, motion, harpoons and chains on its back) | `Creature` in creature.js |
| `src/flight/` | flight (physics, chase camera) | `Flight` in flight.js |
| `src/glider/` | glider model | `buildGlider(ctx) -> { object, update(dt, flight) }` |
| `src/fx/` | spray, falling water, cloud wisps, speed streaks | `Fx`: `build()`, `object`, `reset()`, `update(dt)` |
| `src/audio/` | wind, creature call | `Audio`: `start()` (from a click), `update(dt)`, `reset()`, `setMuted(b)` |
| `src/ui/` | loading, start, pause, readouts | `Ui`: `build()`, `update(dt)` |
| `src/input/` | keyboard, mouse, later pad and touch | `Input` |
| `src/core/`, `src/main.js`, `index.html`, `tools/` | lead | |

Change only your own folder. If you need something from another part, write it in your report; do not edit it.

## Frame order
`input.step, autopilot.step, director.step, creature.step, flight.step` run in equal steps of at most 1/120 s. Then once per frame:
`creature.update, env.update, flight.updateCamera, fx.update, audio.update, ui.update`, then `env.render(scene, camera)`.
`reset()` must put a part back exactly to its start, with no leftovers. The same time steps must always give the same result: use seeded randomness, never `Math.random()` or the wall clock in anything that is drawn or simulated.
Never allocate per frame in hot paths. Never compile a shader or upload a big texture after `build()`.

## The spine
`Spine` (core/spine.js) is the only description of the body's pose: 128 samples from nose (s=0) to tail tip (s=1), written by the creature's motion code, read by the CPU (`frame(s)`) and by shaders (`shSpine(s)` in `GLSL_SPINE`) with identical interpolation. Skin, fins, trees, barnacles, chains and collision all hang from it. The tangent points to the head. theta is the angle round the body: 0 back, +PI/2 its right, PI belly. Textures live in resting (s, theta) space, so skin never slides.

`Creature`: `object`, `spine`, `build(progress)`, `reset()`, `breach(playerPos, playerYaw)`, `step(dt)`, `update(dt)`, `surface(s, theta) -> {point, normal, tangent, velocity}`, `project(p) -> {distance, s, theta, normal, velocity}`. `surface` and `project` include large relief (within 1 m of what is drawn). Optional critic cameras: `eyeView(dist, fov)`, `chainView()` returning `{pos, look, fov}`.

`Flight` state others read: `pos, vel, quat, yaw, pitch, roll, speed, boost` (charge 0..1), `boosting, skim` (metres to the nearest hide, cloud or chain), `skimKind, load` (g), `kick(amount)` to ask for camera shake.
`ctx.game`: `start(), restart(), pause(on), started, paused`; `ctx.events` fires `start, restart, pause, breach, splash`. `ctx.input.state`: `x, y` in -1..1 (right, climb), `boost, tether`.

## Light
Every world material includes `GLSL_LIGHT`, spreads `LIGHT_UNIFORMS`, and outputs linear HDR radiance: `shSunColor()`, `shSky(dir)`, `shAmbient(n)`, `shCloudShadow(worldPos)`, `shAtmosphere(col, worldPos)`. No tone mapping, gamma or private light colours in materials. Do not hard-code brightness to suit the baseline sky: use physical ratios (wet dark skin albedo 0.02 to 0.12, rust 0.05 to 0.25).

## Clouds
Mean cloud top y = 0, towers to about +900, base about -350, dark ocean at -1400. `env.cloudHeight(x, z)` and `env.cloudDensity(p)` must roughly match what is drawn. Clouds read the spine and part around the body, with a wake that closes over 10 to 20 s, updated in `env.update(dt)` even for frames that are not drawn.
The scene is drawn into an HDR target with a depth texture; camera near 1, far 40000. Transparent effects write premultiplied radiance.

## Budget at 1080p on an M1 Pro, uncapped: 13.5 ms in the worst second
clouds 6.0, creature 2.5, post 1.2, fx 1.0, glider 0.3, the rest spare. CPU under 3 ms.

## Tools
- `node tools/shot.mjs --root . --out <dir outside the repo> --moments glide,wide,hide` (list in core/moments.js). Fails on any console error. Look at every picture you take.
- `--seq breach-start --count 12 --every 0.5 [--cam chase]` gives a strip in time order plus a contact sheet. Use `--every 0.0167` to check motion between neighbouring frames.
- `--js "code"` runs in the page before each picture; `SH.camera([x,y,z],[x,y,z],fov)` puts the camera anywhere.
- `node tools/perf.mjs --root .` waits until nobody else uses the graphics card, then measures. Do not measure any other way.
- Keep checks to about a minute, and run independent ones side by side with at most 2 browsers of your own at once.

## The photo test
Nothing visual is finished until it has been beside a real photo. Each round: make a sheet with the reference and our frame at the same size, write down the three biggest differences, fix the worst, compare again. Sample colours from both instead of trusting the eye. Report what a photographer would still spot as fake. Lead and critics apply the same test to every merge.
- Cloud: one connected mass, crisp lobes at three scales, small ones riding on large ones, torn shreds around it; the lit side is gold, not white; large dark areas make the light blaze.
- Hide: almost black, coloured by a broad cool reflection of the sky, broken by fine parallel ridges, beads and running water. No brown, no blotches, no painted-on scars.
- Fins: even glow between dark, tapering rays; thin, scalloped, uneven edges.
- Iron: dark brown and matte with flakes and pits, near-black contact shadows, worn metal only where parts rub.
- Motion: watch neighbouring frames too. A still that looks real can move like a toy.

## Git
Work on your own branch in your own worktree. Commit each working step with a clear message. The lead merges and pushes. Never commit reference photos, screenshots, local paths, names or addresses.
