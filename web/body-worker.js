// Runs the world and the fly's body, in step with the brain worker.
import { unpackBody, createBody } from './lib/body.js';
import { Sim } from './lib/sim.js';

const MS = 10; // the brain and the body swap messages every 10 ms of fly time, about a fly's reflex delay
let sim, body, port, running = false, cmd = { walk: 0, left: 0, right: 0, groom: 0, eat: 0, jump: 0, land: 0, sing: 0 }, answer;

const state = () => ({
  t: sim.t, proboscis: sim.proboscis, groom: body.groomMix, head: [...sim.head], wings: [...sim.wings], dust: sim.dust, crop: sim.crop,
  flying: sim.mode === 'air' || sim.mode === 'landing', doing: sim.doing, berry: sim.berry && { ...sim.berry },
  smell: !sim.rates || sim.onJuice ? 0 : Math.max(sim.rates.fruitL, sim.rates.fruitR) / 90, cmd: { ...cmd },
});
function pose() {
  const out = new Float32Array(body.meta.bodies.length * 14);
  sim.her.p.writePose(out, body.writePose(out));
  return out;
}
async function run() {
  let wall = performance.now(), t0 = sim.t;
  while (running) {
    const reply = new Promise((done) => (answer = done));
    port.postMessage({ rates: sim.senses(MS / 1000), ms: MS });
    const poses = [];
    sim.act(cmd, MS, () => poses.push(pose()));
    cmd = await reply;
    postMessage({ poses, state: state() }, poses.map((p) => p.buffer));
    // Never faster than real life; when the computer is slower, the fly is in slow motion.
    const ahead = (sim.t - t0) * 1000 - (performance.now() - wall);
    if (ahead > 4) await new Promise((r) => setTimeout(r, ahead));
    else if (ahead < -200) { wall = performance.now(); t0 = sim.t; }
  }
}
onmessage = async ({ data }) => {
  if (data.port) {
    try {
      port = data.port; port.onmessage = (e) => answer(e.data);
      const file = await fetch('data/body.bin');
      if (!file.ok) throw new Error(`body.bin: ${file.status}`);
      body = await createBody(await unpackBody(await file.arrayBuffer()));
      sim = new Sim(body, data.seed);
      sim.her.p.pose(sim.her.x, sim.her.y, sim.her.h, 0, 0.01);
      postMessage({ ready: true, poses: [pose()], state: state() });
    } catch (e) { postMessage({ error: String(e) }); }
  } else if (data.run !== running) { running = data.run; if (running) run(); }
};
