# Progress

Read `docs/CONTRACTS.md` first. This file says where the work stands so that anyone can pick it up.

## Stage 1: the opening (in progress)
Scope: sky, clouds, the breach beside the player, glider flight. Nothing else is playable yet.
- [x] Shared interfaces, baseline of every part, test tools
- [ ] Competing versions: creature, clouds, flight
- [ ] Winners merged, one owner for sky, clouds, light and colour
- [ ] Critic rounds (up to 4)
- [ ] 60 fps at 1080p through the breach, no console errors
- [ ] Published and checked live

## Stage 2: the full game (waits for approval)

## Decisions
- three.js 0.187.0, shipped in `vendor/`. 0.188.0 was only days old.
- Blender is not installed on the build machine, so every model is made in code.
- Clouds: the sculpted version (`wip/clouds-b`) is chosen. Direction: more sunrise (lower, warmer sun, blue shadows) and taller towers. One owner continues it on `wip/env-final`.
- Creature direction approved from the first comparison. Working mix: motion and body of `wip/creature-c`, head and eye of `-a`, fin of `-b`, wet hide of `-d`, subject to the judges.
- Known when combined: barnacles too dark in the real light, throat grooves shimmer at distance.
- Colour (user's choice after seeing sky pass 6): a little more orange and pink, deep blue shadows kept, checked against real photos. Measured: real cloud shifts from gold up close (hue 37) to orange-pink far away (hue 19); ours stayed at hue 32 at every distance. The colour goes into distance, low sky and high ice cloud, never a tint over the whole picture. Shade stays at hue 205 to 222.
- The user approved the orange and pink of the view into the sun (`wip/env-final` at 57ea502). Do not change it. The view away from the sun is still being reworked.
- The user chose to keep the one enormous, almond-shaped eye. It is a design choice, not a fault: do not make it small or round to match real whales. Lids, colour and wetness still have to pass the photo test.
