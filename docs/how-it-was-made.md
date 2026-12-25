# How Slowheart was made

Slowheart contains no 3D models, textures or recordings. Code makes every shape, surface and sound when the page opens. Only two things come from elsewhere: three.js, the library that draws the 3D picture, and the typeface.

The game was built with Claude Code, by many agents working in parallel, each on its own branch. The owner of the project set the goal and made the choices of taste, such as the colours of the sunrise and the creature's enormous, almond-shaped eyes. This page was written on 24 December 2026, the evening of the first day.

## How the work went
**Shared ground first.** The first commits hold the [rules that all parts share](CONTRACTS.md), a plain working version of every part, and the test tools. From there the parts could be built side by side.

**Rival versions.** The parts that matter most were built several times at once, by different agents. The versions were photographed at the same moments and laid next to each other. Clouds and creatures were also judged against real photos: clouds at sunrise, wet whales, bat wings and fish tails with light behind them. Flight was judged in test flights. That makes ten versions in the first round, seven of them held against real photos. One went into the game whole, and six gave it parts or ideas. Seven more are being built in the second round.

| Part | Versions | What came of it |
|---|---|---|
| Sky and clouds | 3 | One was chosen whole and has been worked on ever since. |
| Creature | 4 | No single winner. The final one began as the fourth, took its movement from the third, and followed the first for head and eye and the second for the fins. |
| Flight and camera | 3 | A mix: the way it flies comes mostly from the second, the camera from the third. |
| Skin, second round | 3 | Being built now. |
| Water of the leap, second round | 2 | Being built now. |
| The leap itself, second round | 2 | Being built now. |

Water, glider, sound, controls, interface and chains had one version each in the first round.

**Critics.** Once the winners were merged, critics looked for faults: two at the creature, on realism and movement, then five at the whole opening, on realism, movement, readability, speed and fun. What they found went back to the builders.

**In numbers.** By nine in the evening there were 334 commits, 44 merges and 46 working branches. In the second round more than twenty agents work at the same time. The real photos were only used to compare with. None of them is in the game or in this repository.

## Sky and clouds
The colour of the sky is worked out once, from the way air, haze and ozone scatter sunlight when the sun stands four degrees high. A few dawn colours that such a simple model misses are added by hand.

The big clouds are solid shapes, not pictures. Each tower grows from spheres that bud smaller spheres, all melted together. Around the towers lies a bumpy deck with lanes, holes and shelves of rain. At high quality all this is stored in a block of 1024 by 128 by 1024 cells, which covers 16 km and then repeats. The sunlight inside the clouds is worked out beforehand. Only the thin, high clouds are painted onto the sky, once, at the start.

To draw the big clouds, the game sends out one ray for every seven or eight pixels at high quality. A ray leaps through the empty air, then walks slowly through the first stretch of cloud, where finer lumps are added. The missing pixels are filled in over the next 16 frames.

A second, smaller block follows the creature and remembers how far it has pushed the cloud. So the cloud parts round the body, swells before the leap, tears open where the creature comes through, and closes again over 10 to 20 seconds.

## The creature
It is 1,609 metres long, which is one mile, and up to 154 metres wide. The body follows a short table of widths and heights. The head is made of simple solids melted together. Code then adds muscles, throat grooves, wrinkles, scars and wounds.

Each eye is a ball 20 metres across under heavy lids. It looks for you, and it blinks. Each fin starts as a fleshy arm and thins out to a wet sheet between soft fingers, so the sun shines through it from behind. Barnacles, moss, grass and up to 210 small thorn trees grow on the back. Six old harpoons stick in it, and their chains, up to 300 metres long, hang and drag like heavy ropes.

One line of 128 points from nose to tail holds everything together. Skin, fins, trees, chains, water, clouds and collisions all read their place from that line.

## Its skin
The skin is almost black. Most of what you see on it is reflection: the sky above and the clouds below, in a film of water that breaks up, runs down and dries. The graphics card paints the patterns at the start: one map for the whole body, a finer one round each eye, and small repeating ones for the grain of the skin, the running water and the moss. Deep in the old wounds there is a faint glow that beats with the heart.

## How it moves
The head lays down one smooth path and the whole body runs along it, so all of it passes through the same hole in the clouds. On top of that comes a slow swimming wave, small at the head and large at the tail. In the air the arch sinks under its own weight. The fins are chains of ten joints, and each joint follows the one before it a little late.

Before a leap the game works out three ways you might fly on, and judges 40 places to come up. It picks one that is near you, in front of you and not behind a tower.

## The water
Twenty times a second the game writes down where the body is. Every drop looks up where the skin was when the drop was born, and one formula says where it is now. So the drops, up to 23,500 of them, and the falling sheets of water need no step-by-step simulation. Large clear drops also make a rainbow, at the same angles as a real one.

## The glider and the flight
The glider is 10.5 metres wide: ash, brass, wire and varnished linen. Its wings end in long fingers, like a hand. The cloth bulges and flutters. The pilot leans into the turns and looks at the creature, and the scarf is a chain of points pulled by the wind.

The flight is not a simulation of a real aircraft. The stick asks for an angle, springs decide how the glider gets there, and a dive gives more speed than a climb costs. The camera moves like a person carrying something heavy: a little late in the turns, and with a wider lens when the creature is up.

## The sound
The game computes 36 sounds sample by sample in the background: calls, roars, falling water, creaking iron, a heart. The voice is a model of a throat tens of metres long. The wind, the humming wires and the flapping cloth are made live and follow your speed. Sound travels at its real speed here, so what happens far away is heard late and dull.

## The lettering
The letters are the one thing you see that this project did not make. They are Brygada 1918, a free typeface under the SIL Open Font License, repacked so that it loads faster. A single ruled line shows the loading first and your boost later. The picture you see while the game loads is its own first frame.

## How it is checked
Flown in equal time steps, the same flight always gives the same pictures, so two versions can be compared frame by frame. Ten automatic checks look for flicker, holes in the skin, jerky movement, drawing errors, stops during play and flights that come too close to the body. A check cannot tell whether a picture looks real. For that there is a rule: put it beside a real photo, write down the three biggest differences, fix the worst one, and compare again.

## What still looks fake
This is about the version in the picture on the front page. The second round is working on most of it.

- **The water.** A real whale throws up thousands of hard white drops and thin, torn sheets. Ours looks like cotton wool, with blocky edges where it meets the body. In patches of the same size, real photos show at least ten times as many separate drops.
- **The size and shape of the body.** From the side and from behind it looks like an eel, not like something a mile long. At the top of the leap it stands there like a post with a sharp bend.
- **The skin.** From close by it looks a little out of focus, because its finest detail is several times weaker than in photos of whales. The dark side turns into flat black. The grooves of the throat look knitted.
- **Clouds in the shade.** They look like flat blue plates instead of domes. Our shade is about ten times darker than the sunlit cloud next to it. In photos it is two to five times darker.
- **Clouds in the sun.** Some towers have dark specks and orange-brown streaks that look like dirt.
- **The cloud round the leap.** Where it swells it looks like a cloth laid over something.
- **Edges.** While you fly, the edges of clouds in front of the sun show small steps.
- **The iron.** The chains and harpoons are smooth and brown, without the pits and flakes of real rust.
- **The glider.** From behind, its thin bars and wires break up into dots.

Some things do not feel right yet either. The boost bar stays empty for a player who does not find out how to fill it. Little happens between one leap and the next. The speed is not a steady 60 frames a second.
