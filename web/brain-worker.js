// Runs the 166,700 neurons. Gets sense rates from the body worker, answers with command rates,
// and tells the page which cells fired.
import { loadBrain } from './lib/brain.js';
import { wire } from './lib/wiring.js';

onmessage = async ({ data: { port, seed } }) => {
  try {
    const file = await fetch('data/brain.bin');
    if (!file.ok) throw new Error(`brain.bin: ${file.status}`);
    const brain = await loadBrain(await file.arrayBuffer()), w = wire(brain);
    w.reset(seed);
    const before = new Uint32Array(brain.n);
    port.onmessage = ({ data: { rates, ms } }) => {
      port.postMessage(w.think(rates, ms));
      const now = brain.spikes(), fired = [];
      for (let i = 0; i < brain.n; i++) if (now[i] !== before[i]) { fired.push(i); before[i] = now[i]; }
      const out = new Uint32Array(fired);
      postMessage({ fired: out }, [out.buffer]);
    };
    postMessage({ ready: true, pos: brain.pos, n: brain.n, edges: brain.edges });
  } catch (e) { postMessage({ error: String(e) }); }
};
