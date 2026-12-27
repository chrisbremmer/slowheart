# Progress

This page says where the work stands, so that anyone can pick it up. Read [docs/CONTRACTS.md](docs/CONTRACTS.md) first. Written on 24 December 2026 at about 22:15, while the second round was running. The table of branches will be out of date first.

## State on 26 December 2026
- **`main` and the private test page now hold the second round's merge** (`wip/opening` at 9896cbb): the winning skin and breach water of the blind judging, the glider's second pass, sound, growth and iron, menus and loading, the faster sky, and the fix for water over the head.
- **Checks:** 15 of 18 pass, against 11 before the merge. Still failing, as before: in hard left, hard right and low flights the head or tail leaves the picture.
- **Speed, quiet M1 Pro, 1920 x 1080, high quality, one minute:** without a frame limit 80 frames a second, half of the frames under 12.4 ms, 99 % under 14.8 ms, 2 of 4820 over 16.7 ms. At 60 Hz: 60 a second, 99 % under 17.5 ms, longest 24.9 ms. No shader was compiled during play.
- **Not merged, each with a note in its branch's hand-over:** the camera that holds the leap in hard turns (`wip/r2-flight` 66b54ee, lets a player sit inside a cloud tower), the glider's third pass (`wip/r2-glider` ec98a6d), lighter relief maps (`wip/r2-skin-relief` c716531), and unfinished work on skin light, fins, falling water and trees.
- **Blind judging:** no part passes for a photo yet. Best scores are about 60 of 100. Critic round 2 of at most 4 has not run.
- The published page was not opened by the tests after this update: they cannot sign in. The same files were flown locally with no console errors.
- **Later on 26 December:** critic round 2 found 12 major problems (realism 5, motion 2, fun 3, readability 2, speed 0). A fix round followed. `main` and the test page now hold `wip/opening` at 784ed0f: the camera that keeps the leap in the picture in hard turns, no sitting inside cloud towers, boost charge by closeness to the creature, true boost hints, an edge mark toward the creature, a lumpy swell before the breach, lighter tower shade, the glider's third pass. All 18 checks pass. Speed in the leap is the same as before, old and new timed by turns.
- **Held back:** the foam at the breach (`wip/r2-fx` 55ce144: reads as a smooth white plate and costs 0.4 to 1.6 ms in the leap), the wet skin (`wip/r2-skin` e9560e4: beige far head, brick pattern on the belly), the nearer leap (`wip/creature-final` a166ec5: one test line just over its limit). The cloud still does not react where the body goes through.

## In short
- **Stage 1 is the opening:** sky, clouds, the creature's leap beside the player, and the glider. It plays from start to end on the branch `wip/opening`.
- **Stage 2 is the full hunt.** It has not been started. It starts only when the owner says so.
- `main` holds the opening with the second round merged (`wip/opening` at 784ed0f).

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
At about 22:00 on 24 December every part changed hands. Each agent committed and pushed its work and wrote a handover note (done, in the middle of, dead ends, next steps), and a new agent took over from that note. The notes, the shared brief and the role of each part are the lead's working notes. They name local folders, so they are kept outside this repository.

| Branch | Part | State at the handover |
|---|---|---|
| `wip/env-final` | Sky and clouds, one owner | f74013b is the last state with no known loss. 223684f is 1.4 to 2.8 ms faster than the published version (busy computer, old and new by turns) and cures lit towers that came out too narrow. The two newest commits are marked WIP |
| `wip/r2-skin` | Skin, rival A | 3644b8e: the hose-like bands round the throat are gone, two views meet most photo targets. A pale pleated throat was added and still needs a decision |
| `wip/r2-skin-b` | Skin, rival B, light first | 17b19b9: from afar it still reads as brown fur. Its e7046d2 paints the fin maps about twenty times faster |
| `wip/r2-skin-c` | Skin, rival C, real relief | 5a3fb9a: 9 of 26 photo measurements in range, up from 1. Folds round the eye flash like foil |
| `wip/r2-fx` | Water, rival A | 1d966ec: separate drops, 205 to 295 in a patch of 100 x 100 px where photos show 130 to 160 and the old water 13. Costs more than twice its budget |
| `wip/r2-fx-b` | Water, rival B, torn sheets | 4a3f5f8: no round puffs, falls from the belly read as waterfalls. Weak splash at 37 to 41 s. Never timed |
| `wip/creature-final` | Leap, rival A | 8013f13 is WIP: a leap that runs beside the player, not working yet. e65294e is the last sound commit |
| `wip/r2-motion-b` | Leap, rival B, weight and momentum | d45b650 is WIP. cc523ff meets the old distance limits (795 m and 830 m) in simulation, but has never run in the real game |
| `wip/r2-growth` | Barnacles, harpoons, chains | 6018f68: chains that hang with weight, rust per link, cheaper iron far away. Never timed |
| `wip/r2-glider` | Glider | 68e2354 is accepted: soft bars, wings that swing with weight, no trails. A second pass on pilot and cloth is in e8eb54e, and b416d2a after it is unmeasured |
| `wip/r2-flight` | Flight and camera | 73f6e2a: flies round towers, finds the way out of deep cloud in 5.6 s where it took 37, fuller boost. Simulated players see less of the first leap than before (head in view 79 % of the time, down from 89) |
| `wip/r2-ui` | Interface and loading | a5b7d6f: a first visit loads in about 17 s where it took 23 on a busy computer, about 13 s once other parts take their patches |
| `wip/r2-audio` | Sound | f5117ec: sounds follow what the body does. Nobody has listened to it yet |
| `wip/r2-tests` | Test tools | 47c4a9c: `tools/play.mjs` flies the page with real keys, `tools/blind.mjs` makes sheets for blind judges, and test browsers queue for the graphics card. Newer commits are WIP |
| `wip/r2-docs` | README, this page, how it was made | Merged into `main` |

A commit whose message begins with "WIP" is unfinished and must not be merged. Rivals do not look at each other's work, and the judges are not told whose is whose.

Readers who never edit code check the work and write advice: where the sky's frame time goes, what everything else costs and why loading is slow, how the clouds differ from real photos, measured gaps between our pictures and the photos, what simulated first-time players run into, what breaks in other browsers, and bugs in the merged code. A second reader checks each first reader's points.

### What comes next
1. Judge the rival skins, waters and leaps beside real photos, planned for 23:15 on 24 December. Each judged build is the published version (223acb5) plus only that rival's own files from its newest commit that is not marked WIP, so that camera and motion are the same in every version. `tools/blind.mjs` on `wip/r2-tests` makes the sheets, with the versions under letters, for three judges per group. The best one wins and takes over good ideas from the others.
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

Reported by readers at the handover, each still to be confirmed by a second reader:
- The words that say on which side the creature is rising named the wrong side in about 1 of 5 calls on 223acb5.
- After a hard right turn at 4 to 7 s the first leap can happen out of sight.
- A run cannot be replayed from its keys, because the length of a step follows the frame time. The full game needs replays for its challenge codes.
- In the engine of Safari the untouched title screen drew at 22 frames a second, so the automatic quality lowered the resolution for the whole visit. A first visit took 37 s to reach the title there and 100 s in the engine of Firefox. Both were test builds on a Mac. No Windows computer and no phone has been tried.
- The slowest frame of a minute comes at 13.3 s, when the leap is laid out.
- A pale see-through strip down the left edge of the body at 29 s may not come from the water at all.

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

## 26 December, evening: fifth published version (wip/opening 2e1dd12)
- In: flight 78236ec (camera, lump for a near pass, pull toward the creature), interface 9513764 (true boost words, first-sight ring, stronger off-screen mark) with a crash fix found by flying in a real browser window, skin 138ae29 (wet sheen). Old slow-screen notes are dropped (new storage keys, one day).
- Held back, not better than published: foam 98fbafc, sky 93c530c, leap b48d019 (it clashes with the new camera: five flight test lines fail when both are in).
- Checks 18 of 18. A player reported lag and odd movement while builders loaded the computer; a quiet full-minute timing of this version is still owed.
- Critic round 3: 17 majors. One round of four is left for the opening.

## 27 December: seventh version on the page (wip/opening e32df55)
- A person played it: stutter on a 120 Hz screen. Cause: frames 8 and 17 ms apart by turns. The game now draws every second tick there (even 60; `?hz=free` for the old behavior). Measured in a visible Chrome window, 55 s: 99.5% of frames 16.7 ms apart.
- The same person: "controls and movement feel a bit weird" (keyboard). Steering now reaches 90% of its bank in 0.43 s (was 0.77), the flown path in 0.55 s (was 1.02), pitch in 0.68 s (was 1.25). The game no longer steers toward the creature while the left and right keys rest. The camera stays nearer the course and opens its lens less.
- Critic round 4, the last: 25 majors (realism 5, motion 7, fun 7, controls 4, readability 1, performance 1).
- Open: 17 of 18 checks (motion: a velocity jump of 1.502 m/s against the limit 1.5); a full-stick dive still loses the horizon; the camera still turns to the burst and the tail's dive while the player steers; mouse steering has two hidden modes; white water, towers, cloud round the body, size of the animal, the dull stretch after the leap.
- Even pacing on 90 and 144 Hz screens is untested.
- Stage 1's four critic rounds are used up. Next: the Stage 1 report, then wait for the go-ahead.
