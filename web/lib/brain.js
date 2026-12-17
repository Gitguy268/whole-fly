// Loads the packed connectome and runs it. Works in a web worker and in Node.
import createEngine from './lif.js';

// The two fitted numbers in the brain (see README).
export const WSYN = 0.15; // mV per synaptic contact
export const TIRE = 0.05; // mV added to a neuron's threshold by each of its spikes

function varints(bytes, count, out) {
  let p = 0;
  for (let i = 0; i < count; i++) {
    let x = 0, shift = 0, b;
    do { b = bytes[p++]; x |= (b & 127) << shift; shift += 7; } while (b & 128);
    out[i] = x;
  }
}

export async function loadBrain(gz) {
  const raw = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const headLen = new DataView(raw.buffer).getUint32(0, true);
  const { n, edges, parts, names, kinds } = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + headLen)));
  let at = 4 + headLen;
  const [count, inhibits, pos, gap, weight, name, kind, side] = parts.map((len) => raw.subarray(at, (at += len)));

  const m = await createEngine();
  const ptrP = m._alloc(4 * (n + 1)), postP = m._alloc(4 * edges), wP = m._alloc(2 * edges), tmp = new Uint32Array(Math.max(n, edges));
  varints(count, n, tmp);
  const ptr = new Uint32Array(m.HEAPU8.buffer, ptrP, n + 1);
  for (let i = 0; i < n; i++) ptr[i + 1] = ptr[i] + tmp[i];
  varints(gap, edges, tmp);
  const post = new Uint32Array(m.HEAPU8.buffer, postP, edges);
  for (let i = 0; i < n; i++) for (let j = ptr[i], q = 0; j < ptr[i + 1]; j++) post[j] = q += tmp[j];
  varints(weight, edges, tmp);
  const w = new Int16Array(m.HEAPU8.buffer, wP, edges);
  for (let i = 0; i < n; i++) for (let j = ptr[i]; j < ptr[i + 1]; j++) w[j] = inhibits[i] ? -tmp[j] : tmp[j];
  m._init(n, ptrP, postP, wP);
  varints(name, n, tmp);
  const typeOf = tmp.slice(0, n), sides = side.slice();

  return {
    n, edges, ptr, post, w, kinds, kind: kind.slice(), typeName: (i) => names[typeOf[i]],
    // All cells whose type matches, optionally on one side ('L' or 'R').
    cells(pattern, which) {
      const re = new RegExp(`^(${pattern})$`), hit = names.map((t) => re.test(t)), want = { L: 1, R: 2 }[which], out = [];
      for (let i = 0; i < n; i++) if (hit[typeOf[i]] && (!want || sides[i] === want)) out.push(i);
      return out;
    },
    pos: new Uint16Array(pos.slice().buffer),
    reset: (seed = 1, wsyn = WSYN, tire = TIRE) => m._reset(wsyn, tire, seed),
    step: (ms) => m._step(Math.round(ms * 10)),
    drive(cells, hz) { const r = m._inputs() >> 2; for (const i of cells) m.HEAPF32[r + i] = hz; },
    spikes: () => new Uint32Array(m.HEAPU8.buffer, m._spikes(), n), // running totals since reset
  };
}
