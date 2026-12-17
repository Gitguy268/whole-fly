// Spiking model of Shiu et al. 2024 (Nature 634:210), same equations and constants:
//   dv/dt = (g - v)/20 ms,  dg/dt = -g/5 ms,  spike at +7 mV above rest,
//   2.2 ms refractory, 1.8 ms synaptic delay. v is measured from rest (-52 mV).
// One addition: a neuron that fires gets harder to fire. Each spike raises its threshold by
// `tire` mV, which fades with a 500 ms time constant. Without it some loops never stop.
// Blocks of 64 neurons with nothing going on are skipped.
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#define DELAY 18
#define B 64
static int N, NB, T, clock, fired[DELAY];
static const uint32_t *ptr, *post;
static const int16_t *w;
static float *v, *g, *in, *th, W, tire;
static uint8_t *rf, *busy;
static int32_t *ring[DELAY];
static uint32_t *spk, seed;

void *alloc(int bytes) { return malloc(bytes); }
float *inputs(void) { return in; }
uint32_t *spikes(void) { return spk; }

void reset(float mv_per_contact, float tire_mv, uint32_t s) {
  W = mv_per_contact; tire = tire_mv; seed = s ? s : 1; T = 0;
  memset(v, 0, 4 * NB * B); memset(g, 0, 4 * NB * B); memset(rf, 0, NB * B); memset(busy, 0, NB);
  for (int i = 0; i < NB * B; i++) th[i] = 7;
  memset(in, 0, 4 * N); memset(spk, 0, 4 * N); memset(fired, 0, sizeof fired);
}
void init(int n, const uint32_t *p, const uint32_t *q, const int16_t *c) {
  N = n; NB = (n + B - 1) / B; ptr = p; post = q; w = c;
  v = malloc(4 * NB * B); g = malloc(4 * NB * B); rf = malloc(NB * B); busy = malloc(NB);
  th = malloc(4 * NB * B); in = malloc(4 * N); spk = malloc(4 * N);
  for (int i = 0; i < DELAY; i++) ring[i] = malloc(4 * N);
  reset(0, 0, 1);
}
static inline float rnd(void) { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return seed * 2.3283064e-10f; }

// Advance `steps` of 0.1 ms. in[i] is a Poisson rate in Hz forced onto neuron i.
void step(int steps) {
  const float a = expf(-.1f / 20), b = expf(-.1f / 5), c = (a - b) / 3.f;  // exact solution of the two equations
  static int driven[1 << 18]; int nd = 0;
  for (int i = 0; i < N; i++) if (in[i] > 0) driven[nd++] = i;
  while (steps--) {
    if (++clock % 100 == 0) for (int i = 0; i < NB * B; i++) th[i] = 7 + (th[i] - 7) * .980199f;  // exp(-10 ms/500 ms)
    int32_t *out = ring[T], m = fired[T], o = 0;
    for (int i = 0; i < m; i++)
      for (uint32_t j = ptr[out[i]], e = ptr[out[i] + 1]; j < e; j++) { g[post[j]] += w[j] * W; busy[post[j] / B] = 1; }
    for (int k = 0; k < NB; k++) {
      if (!busy[k]) continue;
      float *V = v + k * B, *G = g + k * B, top = 0, mag = 0; uint8_t *R = rf + k * B; int ref = 0;
      for (int i = 0; i < B; i++) {
        float live = R[i] ? 0.f : 1.f;
        V[i] = live * (V[i] * a + G[i] * c); G[i] = live * G[i] * b + (1 - live) * G[i];
        R[i] -= R[i] > 0; ref |= R[i];
        top = V[i] > top ? V[i] : top; mag += fabsf(V[i]) + fabsf(G[i]);
      }
      if (top > 7.f) for (int i = 0; i < B; i++) if (V[i] > th[k * B + i]) { V[i] = G[i] = 0; th[k * B + i] += tire; R[i] = 22; out[o++] = k * B + i; spk[k * B + i]++; }
      if (mag < 1e-2f && !ref) { memset(V, 0, 4 * B); memset(G, 0, 4 * B); busy[k] = 0; }
    }
    for (int i = 0; i < nd; i++) { int n = driven[i]; if (!rf[n] && rnd() < in[n] * 1e-4f) { v[n] = g[n] = 0; rf[n] = 22; busy[n / B] = 1; out[o++] = n; spk[n]++; } }
    fired[T] = o; T = (T + 1) % DELAY;
  }
}
