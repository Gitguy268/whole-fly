// Step rate, share of time on the ground, and left/right timing, from how far forward each foot is
// relative to the body. A foot on the ground moves backwards relative to a walking fly.
export function gait(forward, fps) {
  const T = forward.length, legs = [0, 1, 2, 3, 4, 5].map((i) => {
    const y = forward.map((r) => r[i]), mean = y.reduce((a, b) => a + b) / T, win = y.map((v, t) => (v - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / (T - 1))));
    let best = 0, hz = 0;
    for (let f = 3; f <= 25; f += 0.05) { let a = 0, b = 0; for (let t = 0; t < T; t++) { a += win[t] * Math.cos((2 * Math.PI * f * t) / fps); b += win[t] * Math.sin((2 * Math.PI * f * t) / fps); } if (a * a + b * b > best) { best = a * a + b * b; hz = f; } }
    const k = Math.max(1, Math.round(fps / 66)), smooth = y.map((_, t) => { let s = 0, n = 0; for (let j = Math.max(0, t - k + 1); j <= Math.min(T - 1, t + k - 1); j++) { s += y[j]; n++; } return s / n; });
    let down = 0; for (let t = 1; t < T; t++) down += smooth[t] < smooth[t - 1];
    return { hz, ground: down / (T - 1), win };
  });
  const hz = legs.map((l) => l.hz).sort((a, b) => a - b), f0 = (hz[2] + hz[3]) / 2;
  const phase = (w) => { let a = 0, b = 0; w.forEach((v, t) => { a += v * Math.cos((2 * Math.PI * f0 * t) / fps); b -= v * Math.sin((2 * Math.PI * f0 * t) / fps); }); return Math.atan2(b, a) / (2 * Math.PI); };
  return { hz: f0, ground: legs.reduce((s, l) => s + l.ground, 0) / 6, leftRight: (((phase(legs[3].win) - phase(legs[0].win)) % 1) + 1) % 1 };
}
