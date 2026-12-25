# Progress

This page says where the work stands, so that anyone can pick it up. Read [docs/CONTRACTS.md](docs/CONTRACTS.md) first. Written on 24 December 2026 at about 21:00, while the second round was running. The table of branches will be out of date first.

## In short
- **Stage 1 is the opening:** sky, clouds, the creature's leap beside the player, and the glider. It plays from start to end on the branch `wip/opening`.
- **Stage 2 is the full hunt.** It has not been started. It starts only when the owner says so.
- `main` holds the opening as it stood after the first round (`wip/opening` at 223acb5). The second round goes there once it is merged and better.

## Stage 1: the opening
### Done
- [x] Shared rules, a plain version of every part, test tools
- [x] Rival versions: 3 of the sky, 4 of the creature, 3 of the flight. Winners chosen and merged
- [x] Sound, controls, interface, water, glider, chains and automatic picture quality, built and merged
- [x] First critics: 2 on the creature, 5 on the whole opening, and a code review, followed by a round of fixes
- [x] The colors of the view into the sun, approved by the owner

### Not done
- [ ] Second round merged (running now). At most four rounds are planned
- [ ] Pictures that hold up beside a real photo. See [what still looks fake](docs/how-it-was-made.md#what-still-looks-fake)
- [ ] A steady 60 frames a second at 1920 x 1080 on high quality, on an M1 Pro, and no console errors. Last measured without a frame limit: half of the frames took under 16.0 ms, 95 % under 19 ms, 99 % under 20.3 ms. The slowest part is 18 to 33 s, the leap. The target is 13.5 ms in the worst second
- [ ] Other browsers and other computers. The tests run only in Chrome on a Mac
- [ ] The finished opening published, and the published page checked. A private test page holds 223acb5

### Running now: the second round
| Branch | Part | Committed so far |
|---|---|---|
| `wip/env-final` | Sky and clouds | About 1.5 ms faster, a calmer blue on the shaded deck |
| `wip/r2-skin`, `wip/r2-skin-b`, `wip/r2-skin-c` | Three rival skins | The first has new skin tones, water sheets and throat grooves. Nothing yet on the other two |
| `wip/r2-fx`, `wip/r2-fx-b` | Two rival waters for the leap | The first throws torn sheets instead of balls of vapor. Nothing yet on the other |
| `wip/creature-final`, `wip/r2-motion-b` | Two rival leaps | Nothing yet |
| `wip/r2-growth` | Barnacles, harpoons, chains | Chains that hang with weight, rust, cheaper iron far away |
| `wip/r2-glider` | Glider | Softer bars, wings that swing with weight, no trails behind the wing tips |
| `wip/r2-flight` | Flight and camera | Flies round towers, keeps the tail in the picture, boost trickles back |
| `wip/r2-ui` | Interface and loading | A hint that says how the boost fills, and a new way of preparing the shaders while loading |
| `wip/r2-audio` | Sound | Nothing yet |
| `wip/r2-tests` | Test tools | `tools/play.mjs`: flies the live page with real keys and saves pictures and numbers |
| `wip/r2-docs` | README, this page, how it was made | |

Rivals do not look at each other's work, and the judges are not told whose is whose.

### What comes next
1. Judge the rival skins, waters and leaps beside real photos. The best one wins and takes over good ideas from the others.
2. Merge the winners and the other branches into `wip/opening`, one at a time, and run the checks after each. In a trial merge only two branches clashed: `wip/r2-fx` and `wip/r2-flight`, in `src/fx/fx.js` and `src/fx/mist.js`.
3. Measure the speed on a quiet computer.
4. Make the loading picture again (`node src/ui/cover.mjs`, which also needs cwebp), replace the README picture (see below), and bring this page, the README and the list of what still looks fake up to date.
5. Merge `wip/opening` into `main`, publish, and check the published page. Make sure that `docs/CONTRACTS.md` still has the section "The photo test", which so far stands only on `main`.

## Stage 2: the full hunt
Waits for the owner. The controls already read a key for a tether (E, the right mouse button, X or the left trigger, a second finger on the right half), but nothing in the game uses it.

## How to resume
1. Run `git fetch`, then make a branch and a working copy for one part: `git worktree add --no-track -b wip/NAME ../NAME origin/wip/opening`. Change only the files of that part. The table in docs/CONTRACTS.md says who owns what.
2. Play it: `node tools/serve.mjs . 5173`, then open http://127.0.0.1:5173/. This needs only Node.js.
3. The tests need `npm install` once. Those that take pictures also need Google Chrome and ffmpeg.
4. Without a browser: `node src/flight/flight.test.mjs`, `node src/input/hands.test.mjs`, `node tools/checks/core.test.mjs`. For the leap `node src/creature/leap.test.mjs`, which flies some two hundred pilots and takes several minutes.
5. With Chrome: `node tools/check.mjs --root .` runs ten checks. `node tools/shot.mjs --root . --out DIR --moments breach-rise,breach-over` takes pictures. `node tools/compare.mjs` puts versions and photos side by side.
6. Look at every picture beside a real photo of the same thing before calling it better.
7. Speed: `node tools/perf.mjs --root . --from 0 --to 60`, only on a quiet computer.
8. Before a push: `sh tools/check-push.sh origin/main..HEAD`. It refuses private addresses, paths and secrets. Git runs it by itself after `git config core.hooksPath tools/hooks`.

At the start of this round two checks failed by a hair on `wip/opening`: flicker (10.2, limit 10, at 23 s) and motion (1.5, limit 1.5).

## Known problems besides the looks
- A new player hardly finds out how to fill the boost bar, so it stays empty.
- Little happens between the first leap and the second.
- On `wip/r2-flight` the boost also comes back slowly in clear air. Once that is merged, the sentence about the boost bar in README.md needs a word about it.

docs/CONTRACTS.md lists older faults with their times. Some of them have been fixed since, so check each one before working on it.

## Decisions
- **three.js** 0.187.0, shipped in `vendor/`. 0.188.0 was only days old.
- **Models:** Blender is not installed on the build machine, so every model is made in code.
- **Clouds:** the sculpted version (`wip/clouds-b`) was chosen, with more sunrise (a lower, warmer sun and blue shadows) and taller towers. One owner continues it on `wip/env-final`.
- **Creature:** the direction was approved after the first comparison. The mix: movement and body of `wip/creature-c`, head and eye of `wip/creature-a`, fin of `wip/creature-b`, wet skin of `wip/creature-d`.
- **The eye** stays enormous and almond-shaped. This is a choice of the owner and not a fault: do not make it small or round. Lids, color and wetness still have to hold up beside a photo.
- **Color into the sun:** the orange and pink of `wip/env-final` at 57ea502 are approved. Do not change them.
- **Color elsewhere:** a little more orange and pink, deep blue shadows kept, checked against real photos. Real cloud shifts from gold up close (hue 37) to orange-pink far away (hue 19). Ours stayed at hue 32 at every distance when this was measured. The color belongs in the distance, the low sky and the high ice cloud, never as a tint over the whole picture. Shade stays at hue 205 to 222.
- **Pictures in the repository:** no reference photos and no screenshots, except the one in the README.

## Replace the README picture
Take a frame of play at 1920 x 1080 with the interface in it, and run this in the project folder. It shrinks the frame to 1600 wide and strips everything but the pixels:

```
ffmpeg -y -i NEW.jpg -vf "scale=1600:-2:flags=lanczos,sidedata=delete:type=ICC_PROFILE" -map_metadata -1 -bitexact -q:v 2 docs/gameplay.jpg
```

Keep it under 400 KB, and check that the description of the picture in README.md still fits. The present one shows `wip/opening` at 223acb5, 25 seconds into a flight. Once `wip/r2-tests` is merged, `node tools/play.mjs --root . --out DIR --query q=high` takes the same frame again as `DIR/25-rise.jpg`.
