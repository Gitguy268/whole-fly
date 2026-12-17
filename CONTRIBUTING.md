# Contributing

Corrections from people who know flies are the most useful thing you can send. There is an issue template for that.

## Set up

There is no build step. Run `npm start` and open http://localhost:8797. Opening `index.html` from a folder does not work, because browsers block module scripts on `file://`.

`?seed=5` in the address gives the same fly the same luck each time.

## Before a pull request

```sh
npm test
```

| File | Holds |
|---|---|
| `web/lib/wiring.js` | Which cells the world talks to, and which cells the body listens to |
| `web/lib/brain.js`, `tools/lif.c` | The neurons |
| `web/lib/body.js` | Physics, steps, flight and grooming |
| `web/lib/sim.js` | The table, the senses and what each command does |
| `web/lib/fly-view.js`, `web/lib/table-view.js`, `web/main.js` | Everything you see |

If you connect something that the connectome does not connect, say so in the README table. Do not add GPL, LGPL, AGPL or non-commercial code or data.
