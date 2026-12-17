<h1 align="center">Whole Fly</h1>

<p align="center">Press Start, and a fruit fly goes about its business on a kitchen table.</p>

<p align="center"><a href="https://gitguy268.github.io/whole-fly/"><b>Open it in your browser</b></a></p>

<p align="center"><img src="docs/fly.webp" width="720" alt="A fruit fly walks over a blue and white checked tea towel and drinks from a puddle of juice while a picture of its nervous system lights up."></p>

His nervous system is the wiring of one real male fly: 166,700 neurons with 6.2 million connections, from the [MaleCNS connectome](https://male-cns.janelia.org/). All of them are simulated on your computer while you watch. His legs are a physics model of a real fly's body, so he stands because his feet push against the table.

Nobody tells him what to do next. Juice on his mouth makes taste cells fire, the signal runs through the wiring, and the neuron that pushes out the proboscis fires or it doesn't. The panel on the right lights up the cells that fire, at the place where they sit in the fly. It draws the 139,662 cells with a known cell body position. Almost all sensory cells are missing from that picture, because their cell bodies lie outside the scanned tissue.

Nothing is uploaded and no server does any of the work. The page is about 26 MB.

## What he does

| | |
|---|---|
| <img src="docs/drinking.webp" alt="The fly drinks with its proboscis unfolded"> | <img src="docs/cleaning.webp" alt="The fly wipes flour off its head with its front legs"> |
| Walks around, follows the smell of banana, and drinks until he is full. | Walks into flour, stops, and wipes his eyes with his front legs. |
| <img src="docs/singing.webp" alt="The male vibrates one wing beside a female"> | <img src="docs/escaping.webp" alt="The fly in the air after jumping"> |
| Chases a female and sings to her by vibrating one wing. | Jumps and flies off when a blueberry rolls at him, then lands. |

Drag to look around and scroll or pinch to get closer. Every visit is different. Add `?seed=5` to the address to get the same fly again.

## What is real wiring and what I added

The connectome says who is connected to whom. It does not say how strong a cell's answer is, what hunger feels like, or how to walk. This is where the line runs.

| Behaviour | From the wiring | Added by me |
|---|---|---|
| Drinking | Sugar cells to the proboscis motor neuron MN9 | Juice counts as tasted when his mouth is over it. Sugar cells fire less as he fills up. He stops walking to drink. |
| Cleaning | Bristles between the eye facets and antenna cells to DNg62 | The leg movement is a recording of a real fly. He stops walking to clean. |
| Jumping | Two kinds of eye cells (LC4, LPLC2) to the giant fiber DNp01 | Which way he jumps |
| Landing | Eye cells LPLC4 to DNp07 | Flight is one averaged force. His wings do not push on simulated air. |
| Courtship | Courtship cells (pC1) to the song neuron pIP10. Small-object cells (LC10) to the steering neurons DNa02 | What arouses him, and for how long |
| Walking | Nothing starts it by itself | The urge to walk, random turns, turning toward fruit and away from the edge. I drive DNg97, DNp09 and DNa02 directly. |
| Steps | Nothing. The leg motor neurons stay almost silent in this model | Steps recorded from a real fly, played by coupled oscillators |

The cells are the simplest kind that works, the leaky integrate-and-fire model of [Shiu et al.](https://github.com/philshiu/Drosophila_brain_model). I chose two numbers for all 166,700 cells together: 0.15 mV per contact, and a threshold that rises 0.05 mV per spike so loops of cells die out. One class of cells in the smell center is set to inhibitory, because with the predicted transmitters any smell set off about 7,000 cells that never stopped firing.

He has no real sight. The page works out where the berry and the female are and tells the matching eye cells how big they look. The female is a puppet with no brain.

## Tests

I wrote down four pass marks before building the page. `npm test` runs the first three.

| Check | Pass mark | Result |
|---|---|---|
| Taste, touch and a looming object each reach their own neuron | Own neuron above 20 Hz and the other two below 10 Hz | 30 of 30 runs |
| The same test with the connections shuffled | Must fail | 0 of 9 runs right. Nothing reached any of the three neurons |
| Walking next to a recording of a real fly | Step rate within 15%, time on the ground within 0.08, left and right within 0.1 of a step, 10 to 35 mm/s, no fall in 60 s | 11.0 against 10.9 steps per second, 0.60 against 0.58, 0.50 against 0.51, 17 mm/s, no fall |
| Speed in the browser with brain and body together | At least 0.25× real time | 0.74× on an M4 MacBook Air that was also training two other models. 0.40× in the slowest two seconds |

The taste test changed on the way. The first plan used all LB3 taste cells, but [Tastekin et al.](https://www.biorxiv.org/content/10.1101/2025.08.25.671814v2.full) show that some of those sense water or strong salt. The test now uses the sugar cells and the taste pegs.

Matching the recorded steps is partly a given, since the steps themselves come from recordings by the same lab. What the test shows is that the physical body keeps that rhythm without slipping or falling.

Not tested: phones (only the layout at phone size), Safari, Firefox, Windows, and whether a fly expert would believe any of it. There is no check that he spends his time the way real flies do.

## Run it yourself

```sh
git clone https://github.com/Gitguy268/whole-fly
cd whole-fly
npm start        # then open http://localhost:8797
```

On a Mac you can double-click `start.command` instead. You need Python 3 for the local server, and Node 22 or newer for the tests.

<details>
<summary>Rebuild the brain, the engine and the body from the original data</summary>

```sh
# Brain: body-annotations, body-neurotransmitters and connectome-weights from
# gs://flyem-male-cns/v1.0/connectome-data/flat-connectome/ in one folder
python tools/build_brain.py <that folder> <output folder>

# Engine: needs Emscripten
sh tools/build_engine.sh

# Body: run inside a clone of NeLy-EPFL/flygym with its environment and fast-simplification installed.
# The argument is a grooming recording from NeLy-EPFL/NeuroMechFly, data/joint_tracking/grooming
python tools/build_body.py <joint_angles.pkl> <output folder>
```

</details>

## Other people's fly brains

[flymsg](https://github.com/gianlucamazza/flymsg), [FLYCNS](https://github.com/IONOFIELD/FLYCNS) and [OrigoZero](https://origozero.ai/blog/fruit-fly-brain-in-your-browser) also run a fly connectome. No code here comes from them.

## Credits and licence

The code is MIT. The connectome is by the FlyEM team at HHMI Janelia and collaborators (CC BY 4.0). The neuron model follows Shiu et al. (MIT). The body, the steps and the grooming come from [flygym](https://github.com/NeLy-EPFL/flygym) and [NeuroMechFly](https://github.com/NeLy-EPFL/NeuroMechFly) (Apache 2.0), and the physics engine is [MuJoCo](https://github.com/google-deepmind/mujoco) (Apache 2.0). The 3D drawing uses [Three.js](https://threejs.org) (MIT). [NOTICE](NOTICE) lists every file that came from someone else and what I changed in it.
