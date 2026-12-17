// The pass/fail criteria set before the build. node test/gate.mjs [reflexes|shuffled|walking]
import { body, brain, realWalk } from './load.mjs';
import { wire } from '../web/lib/wiring.js';
import { mulberry } from '../web/lib/sim.js';
import { gait } from './gait.mjs';

const part = process.argv[2], RUNS = part === 'shuffled' ? 3 : 10;
const INPUTS = [['sugar', { sugarL: 100, sugarR: 100 }, 'eat'], ['touch', { touch: 100 }, 'groom'], ['looming', { loomL: 100, loomR: 100, speedL: 100, speedR: 100 }, 'jump']];
let ok = true;
const check = (pass, text) => { ok &&= pass; console.log(`${pass ? 'pass' : 'FAIL'}  ${text}`); };

// Each input must drive its own neuron above 20 Hz and leave the other two below 10 Hz, in every run.
function reflexes(b) {
  const w = wire(b), table = {}, t = [];
  let good = 0;
  for (let seed = 1; seed <= RUNS; seed++) for (const [name, rates, own] of INPUTS) {
    w.reset(seed * 7919);
    const r = w.think(rates, 400);
    good += r[own] > 20 && ['eat', 'groom', 'jump'].every((k) => k === own || r[k] < 10);
    for (const k of ['eat', 'groom', 'jump']) ((table[name] ??= {})[k] ??= []).push(r[k]);
  }
  for (const n in table) t.push(`${n}: ` + Object.entries(table[n]).map(([k, v]) => `${k} ${Math.min(...v).toFixed(0)} to ${Math.max(...v).toFixed(0)} Hz`).join(', '));
  return { good, of: RUNS * INPUTS.length, text: t.join('; ') };
}

if (part === 'reflexes') {
  const b = await brain(), r = reflexes(b);
  check(r.good === r.of, `${r.good} of ${r.of} reflex runs. ${r.text}`);
  // The plan's first table used all LB3 taste cells. Tastekin et al. 2026 separate sugar (b, c) from water (a) and salt (d).
  const w = wire(b); w.reset(1); const lb3 = b.cells('LB3[abcd]'); b.drive(lb3, 100); b.step(400);
  console.log(`      all LB3 cells, as in the plan: MN9 ${(Math.max(...w.commands.eat.map((i) => b.spikes()[i])) / 0.4).toFixed(0)} Hz`);
}

if (part === 'shuffled') {
  const b = await brain(), rand = mulberry(1);
  // Swap the targets of all connections. Every neuron keeps its number of inputs and outputs, and its strengths.
  for (let i = b.post.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b.post[i], b.post[j]] = [b.post[j], b.post[i]]; }
  const r = reflexes(b);
  check(r.good < r.of, `with shuffled wiring only ${r.good} of ${r.of} runs are right. ${r.text}`);
}

if (part === 'walking') {
  const b = await body(), feet = [], T = 60;
  b.step(150); b.cmd.left = b.cmd.right = 1; b.step(500);
  let up = 1, path = 0, last = b.pos, low = 9;
  for (let k = 0; k < T * 200; k++) {
    b.step(5);
    const p = b.pos, ax = b.axes;
    path += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p; up = Math.min(up, ax[2][2]); low = Math.min(low, p[2]);
    if (k < 800) feet.push([0, 1, 2, 3, 4, 5].map((i) => { const f = b.foot(i); return (f[0] - p[0]) * ax[0][0] + (f[1] - p[1]) * ax[0][1] + (f[2] - p[2]) * ax[0][2]; }));
  }
  const sim = gait(feet, 200), real = gait(realWalk.forward, realWalk.fps), say = (g) => `${g.hz.toFixed(1)} steps/s, feet down ${(g.ground * 100).toFixed(0)}%, left/right ${g.leftRight.toFixed(2)}`;
  console.log(`      real fly:  ${say(real)}\n      this fly:  ${say(sim)}, ${(path / T).toFixed(1)} mm/s`);
  check(Math.abs(sim.hz / real.hz - 1) < 0.15, 'step rate within 15%');
  check(Math.abs(sim.ground - real.ground) < 0.08, 'ground share within 0.08');
  check(Math.abs(((sim.leftRight - real.leftRight + 1.5) % 1) - 0.5) < 0.1, 'left/right timing within 0.1 of a step');
  check(path / T > 10 && path / T < 35, 'speed between 10 and 35 mm/s');
  check(up > 0.8 && low > 0.7, `no fall in ${T} s (lowest tilt ${up.toFixed(2)}, lowest height ${low.toFixed(2)} mm)`);
}
process.exitCode = ok ? 0 : 1;
