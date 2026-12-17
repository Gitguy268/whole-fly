// Which cells the world talks to, and which cells the body listens to.
// From sugar, touch, loom, speed, small, groundUp and court to the commands, everything in between is the connectome.
// `go` and `steer` are mine: they push the walking and turning neurons directly, because nothing else starts them.
export const SENSES = {
  sugarL: ['LB3b|LB3c|claw_tpGRN|dorsal_tpGRN', 'L'], sugarR: ['LB3b|LB3c|claw_tpGRN|dorsal_tpGRN', 'R'], // sugar and taste-peg cells of the mouth
  touch: ['BM_InOm|JO-E.*'], //                        bristles between the eye facets, and the antenna's deflection cells
  loomL: ['LPLC2', 'L'], loomR: ['LPLC2', 'R'], //     eye cells for something large coming closer
  speedL: ['LC4', 'L'], speedR: ['LC4', 'R'], //       eye cells for how fast it grows
  smallL: ['LC10.*', 'L'], smallR: ['LC10.*', 'R'], // eye cells for a small moving object, such as another fly
  groundUp: ['LPLC4'], //                              eye cells that reach the landing neuron
  fruitL: ['ORN_(DM1|DM2|DM4|VA2)', 'L'], fruitR: ['ORN_(DM1|DM2|DM4|VA2)', 'R'], // smell cells for fruit and vinegar
  court: ['pC1_.*'], //                                courtship cells, only in males
  go: ['DNg97|DNp09'], //                              oDN1 and P9, start walking
  steerL: ['DNa02', 'L'], steerR: ['DNa02', 'R'],
};
export const COMMANDS = {
  walk: ['DNg97|DNp09'], left: ['DNa02', 'L'], right: ['DNa02', 'R'], groom: ['DNg62'],
  eat: ['MN9'], jump: ['DNp01'], land: ['DNp07'], sing: ['pIP10'],
};

export function wire(brain) {
  const pick = (table) => Object.fromEntries(Object.entries(table).map(([k, [re, side]]) => {
    const cells = brain.cells(re, side);
    if (!cells.length) throw new Error(`no cells for ${k}`);
    return [k, cells];
  }));
  const senses = pick(SENSES), commands = pick(COMMANDS), last = {};
  // MN9 answers on one side only in this dataset, so the louder cell counts; elsewhere the average does.
  const total = (k, s) => { const c = commands[k].map((i) => s[i]); return k === 'eat' ? Math.max(...c) : c.reduce((a, b) => a + b, 0) / c.length; };
  return {
    senses, commands,
    reset(seed) { brain.reset(seed); for (const k in commands) last[k] = 0; },
    // Feed sense rates (Hz), run the brain, return the command neurons' rates (Hz).
    think(rates, ms) {
      const sum = new Map(); // a cell can belong to two senses
      for (const k in senses) for (const i of senses[k]) sum.set(i, Math.max(sum.get(i) || 0, rates[k] || 0));
      for (const [i, hz] of sum) brain.drive([i], hz);
      brain.step(ms);
      const s = brain.spikes(), out = {};
      for (const k in commands) { const t = total(k, s); out[k] = ((t - last[k]) / ms) * 1000; last[k] = t; }
      return out;
    },
  };
}
