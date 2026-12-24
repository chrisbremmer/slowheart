# Slowheart: shared interfaces

Plain ES modules, WebGL2, three.js 0.187.0 from `vendor/`. No build step, no other libraries. Everything is made in code.
Units are metres, seconds, radians. Y is up. The player starts flying toward -Z. The sun is ahead and to the right (`SUN_DIR`, 4.2 degrees up; clouds are shaded by a light 8.2 degrees up, see `LIGHT_DIR` in `src/env/lighting.js`).

## Who owns what
| Folder | Owner | Must export |
|---|---|---|
| `src/env/` | environment (sky, clouds, light, exposure, colour: one agent only) | `Env` in env.js; `GLSL_LIGHT`, `LIGHT_UNIFORMS` in lighting.js |
| `src/creature/` | creature (body, hide, eye, fins, growths, motion, harpoons and chains on its back) | `Creature` in creature.js |
| `src/flight/` | flight (physics, chase camera) | `Flight` in flight.js |
| `src/glider/` | glider model | `buildGlider(ctx) -> { object, update(dt, flight) }` |
| `src/fx/` | spray, falling water, cloud wisps, speed streaks | `Fx`: `build()`, `object`, `reset()`, `update(dt)` |
| `src/audio/` | wind, creature call | `Audio`: `start()` (from a click), `update(dt)`, `follow(dt)` (a frame of a jump), `reset()`, `setMuted(b)`, `setPaused(b)` |
| `src/ui/` | loading, start, pause, readouts, the player's settings | `Ui`: `build()`, `progress(f, text)`, `ready()`, `failed(message)`, `update(dt)`; `loadSettings()` in settings.js |
| `src/input/` | keyboard, mouse, pad and touch | `Input`: `state`, `device`, `capture()`, `step(dt)`, `reset()` |
| `src/core/`, `src/main.js`, `index.html`, `tools/` | lead | |

Change only your own folder. If you need something from another part, write it in your report; do not edit it.

## Frame order
`input.step, autopilot.step, director.step, creature.step, flight.step` run in equal steps of about 1/120 s (`steps(dt)` in core/shared.js says how many). Then once per frame:
`creature.update, env.update, flight.updateCamera, fx.update, audio.update, ui.update`, then `env.render(scene, camera)`.
A frame longer than 50 ms is flown as 50 ms; after a gap of over 250 ms (hidden tab, stall) the flight goes on from where it stopped.
While `SH.goto` replays the flight up to a moment `ctx.replaying` is true: `audio.update` and `ui.update` are not called; `audio.follow(dt)` silently takes note of what the creature does, so the sound can come in at the right place.
Events still fire during a replay, so a listener that makes a sound or shows a word must look at `ctx.replaying`.
`reset()` must put a part back exactly to its start, with no leftovers. The same time steps must always give the same result: use seeded randomness, never `Math.random()` or the wall clock in anything that is drawn or simulated.
Never allocate per frame in hot paths. Never compile a shader or upload a big texture after `build()`.

## The spine
`Spine` (core/spine.js) is the only description of the body's pose: 128 samples from nose (s=0) to tail tip (s=1), written by the creature's motion code, read by the CPU (`frame(s)`) and by shaders (`shSpine(s)` in `GLSL_SPINE`) with identical interpolation. Skin, fins, trees, barnacles, chains and collision all hang from it. The tangent points to the head. theta is the angle round the body: 0 back, +PI/2 its right, PI belly. Textures live in resting (s, theta) space, so skin never slides.

`Creature`: `object`, `spine`, `build(progress)`, `reset()`, `breach(playerPos, playerYaw)`, `step(dt)`, `update(dt)`, `surface(s, theta) -> {point, normal, tangent, velocity}`, `project(p) -> {distance, s, theta, normal, velocity}`. `surface` and `project` include large relief (within 1 m of what is drawn). Optional critic cameras: `eyeView(dist, fov)`, `chainView()` returning `{pos, look, fov}`.

`Flight` state others read: `pos, vel, quat, yaw, pitch, roll, speed, boost` (charge 0..1), `boosting, skim` (metres to the nearest hide, cloud or chain), `skimKind, load` (g), `spills` (counts the hard touches that cost boost), `kick(amount)` to ask for camera shake.
`ctx.game`: `start(), restart(), pause(on), started, paused`. `ctx.input.state`: `x, y` in -1..1 (right, climb), `boost, tether`.
`ctx.input.capture() -> boolean` takes the mouse for steering. Call it only inside a click (Start, Resume, Restart), after `game.start()` or `game.pause(false)`. True means held, asked for or due soon; read `mouse.locked` for the outcome.
`ctx.input.device`: `'mouse' | 'keys' | 'pad' | 'touch'`, the last one really used. `ctx.input.mouse.guide` (one reused object, read it every frame): `on, locked, cx, cy` (centre), `px, py` (dot), `reach` (full stick), `dead, held`, in CSS pixels. `ctx.input.touch`: `active, ox, oy, tx, ty`.

The creature does not get `ctx` itself but `ctx.director.pilot.view`: the same, except that `flight` is the player as the creature should see them: `pos`, `speed` and `yaw`, where `yaw` is the course they hold, not every weave of the nose (core/pilot.js). It plans its leap on that. Everybody else reads `ctx.flight`.

## Events (`ctx.events`)
| Name | When | Carries |
|---|---|---|
| `start`, `restart`, `pause` | the player did so; for `pause` read `ctx.game.paused` | |
| `breach` | the creature is told to leap; its nose shows about 2 s later, up to 7 s if it first had to come round | |
| `splash` | one end of the body falls back through the cloud tops: the head about 17 s after the breach, the tail about 11 s after that | `detail: { part: 'head' or 'tail', s, strength (about 0.3 to 1.25), position, time }` |
| `lockloss` | the browser let go of the captured mouse, for example by Escape. Cancelable: unless `preventDefault()` is called, input pauses the game | |
| `command` | a pad button in a menu. Cancelable: unless `preventDefault()` is called, input does it itself | `action`: `'start'`, `'pause'` or `'resume'` |
| `padpress` | any button of a pad went down | |
| `settings` | the player changed a setting | `key` |
| `quality` | the automatic quality changed the number of pixels | `scale` |

The director reads `splash` from the spine. If the creature sends its own with the same `part`, the director's stays silent.

## When things happen
`ctx.director`: `next` (time of the coming breach), `phase`: `glide`, `shape` (the last 8 s before a breach), `breach` (until the tail is in), `free`.
First breach at 17 s, then every 60 s, and never less than 24 s after the tail went in. A player who is inside the cloud, diving or circling 12 s before a breach is waited for, 15 s at most. After that point `next` never moves, so the creature may gather and call by it. The autopilot is never waited for: named moments stay where they are.

## Settings and quality
`ctx.settings` exists before any part is constructed: `sound, sensitivity (0.5..1.5), invertY, reducedShake, quality ('auto' or a level)`. Read it live.
`ctx.quality` is `low`, `medium` or `high`, settled before the first constructor and fixed until the page reloads: `?q=` in the address, else the player's choice, else a measured guess (core/quality.js). After a lost graphics card the next visit starts one level lower, once even against the choice. The test page (`?test=1`) always gets `high` unless `?q=` says otherwise.
On `auto` the number of drawn pixels may later drop to 0.85, 0.72 or 0.6 of each edge when frames stay slow, never during a breach or the 4 s before it. A part learns of any new size through `env.resize(w, h)` and `U.uRes`. A window being dragged gets new buffers only once it has rested for 0.16 s.

## Light
Every world material includes `GLSL_LIGHT`, spreads `LIGHT_UNIFORMS`, and outputs linear HDR radiance: `shSunColor()`, `shSky(dir)`, `shAmbient(n)`, `shCloudShadow(worldPos)`, `shAtmosphere(col, worldPos)`. No tone mapping, gamma or private light colours in materials. Do not hard-code brightness to suit the baseline sky: use physical ratios (wet dark skin albedo 0.02 to 0.12, rust 0.05 to 0.25).

## Clouds
Mean cloud top y = 0, towers mostly +400 to +1700 with a few giants near +2600, thin anvil sheets at about +2660, base about -350, dark ocean at -1400. `env.cloudHeight(x, z)` and `env.cloudDensity(p)` must roughly match what is drawn. `env.blocked(a, b)` says how much of the straight line between two points is hidden by towers, banks and ledges: 0 clear, 1 out of sight, the deck left out; it takes microseconds and allocates nothing. `env.depthTexture` is the depth of the solid scene; during the scene pass it still holds the last frame's. Clouds read the spine and part around the body, with a wake that closes over 10 to 20 s, updated in `env.update(dt)` even for frames that are not drawn.
The scene is drawn into an HDR target with a depth texture; camera near 1, far 40000. Transparent effects write premultiplied radiance.

## Budget at 1080p on an M1 Pro, uncapped: 13.5 ms in the worst second
clouds 6.0, creature 2.5, post 1.2, fx 1.0, glider 0.3, the rest spare. CPU under 3 ms.

## Tools
- `node tools/shot.mjs --root . --out <dir outside the repo> --moments glide,wide,hide` (list in core/moments.js). Fails on any console error. Look at every picture you take.
- `--seq breach-start --count 12 --every 0.5 [--cam chase]` gives a strip in time order plus a contact sheet. Use `--every 0.0167` to check motion between neighbouring frames.
- `--js "code"` runs in the page before each picture; `SH.camera([x,y,z],[x,y,z],fov)` puts the camera anywhere.
- Headless, no browser, seconds each: `node src/flight/flight.test.mjs` (feel, staging with the creature's own motion), `node src/input/hands.test.mjs` (devices through the merged flight). Run both after any change to the leap, the flight or the controls.
- `node tools/check.mjs --root .` runs ten automatic checks (`--list` says what each means, `--only spine,motion` picks some, `--jobs 1` uses one browser). Run it before every merge.
- `node tools/checks/core.test.mjs` tests the director and the automatic quality without a browser. `node tools/checks/live.mjs --root .` tests the page a player gets: start, window drag, stall, jump, hidden tab, restart, lost graphics card.
- `node tools/perf.mjs --root .` waits until nobody else uses the graphics card, then measures. Do not measure any other way.
- Keep checks to about a minute, and run independent ones side by side with at most 2 browsers of your own at once.

## Git
Work on your own branch in your own worktree. Commit each working step with a clear message. The lead merges and pushes. Never commit reference photos, screenshots, local paths, names or addresses.

## Creature: decisions and known faults (critics and lead, read this)
Decision: the user chose to keep the one enormous, almond-shaped eye. It is not a fault. Do not make it small or round to match real whales.
Known faults seen in the merged version at 7722f5b. Critics: check each one and say whether it is still there. Lead: fix the major ones first, the dive before the rest.
- Major: the dive (breach-over) hangs straight down like a post, the pectoral fins read as thin spikes and the throat pleats are as even as corduroy.
- Major: at the crest (breach-apex) much of the body is above the frame.
- Major: blocky, pixelated edges where vapour meets the body, and on chains seen in front of it.
- Major: hide too dark in shade, and the flank (hide view) looks combed, like fur.
- Major: in the wide view it reads as an eel, not as something a mile long.
- Minor: the iris has turned a cloudy tan; it was darker and better on wip/cf-head at ac19202.
- Minor: small barnacles read as gold beads; some chains stick out in stiff, sharp angles instead of hanging with weight.
- Lead, before fixing: merge the newest wip/env-final (17ac55f or later). It puts solid cloud where the body dives back in; the sky owner is now adding the hole, rim and shreds round the body. Do not judge the dive on the older sky.

## Timing on a busy computer
The computer is also in use for other work, so frame times can read too slow. Print the load average (`uptime`) beside every timed result. Above about 10, treat numbers as rough: compare only interleaved A/B runs, never one number against an older one, and never call a target met or missed. The final frame-rate test waits for a quiet computer.

## Sky: one more merge
wip/env-final is final for this round at d3ca398 (only src/env/). Merge it before the next set of pictures: it removes the outline of the hidden head at 34 s and has a leaner cloud shader when the sun is ahead. Then check the timing of the spray against the cloud: collar at 35 to 37 s, torn well at 43 to 46 s.

## Creature: polished version ready
Merge wip/creature-final at 1973396 or later before the next set of pictures: bending tail with broad flukes, wetter hide, slack chains, blunter head. The 'wide' moment in src/core/moments.js now sees the leap end on; use t 29, f = spine.frame(0.35), pos = f.pos + (1000, 30, 570), look = f.pos + (20, -110, 20), fov 54. Re-check clearance with the real flight code while steering at the creature. A global lift of the sky fill was tried and declined: it changes the approved sunrise colors.

## For the lead's next fix pass
1. Merge wip/op-fixes (loading faults, texture burst at the breach, step count, two pads, safe areas; merges cleanly, tests pass) before changing the same files.
2. The breach can be missed: after a mild left turn it came 950 m away, behind a tower. The creature's owner is fixing this on wip/creature-final (motion.js and src/core/pilot.js). Do not fix it here too; merge it when it is pushed.
3. The glider is too small in the frame: about 155 px of 1920 at the breach, less than half of what it was before the pull-back (about 480). Bring it back to at least 300 px in normal flight and 220 px at the widest, and frame the arch by aiming the camera, not only by distance.
4. The spray reads as cotton balls and white specks on the body. Real reference: refs/skin/06. Fewer, finer, denser near the cloud line, lit by the sun from behind; no loose dots on the hide.
5. White scrap of cloud at the lower right, 27 to 41 s, and dark pieces of the body showing at 49 s.
6. Merge wip/env-final at a43b989 or later (deep shade away from the sun, falling rain on the left, higher collar at the dive). It merges cleanly.
