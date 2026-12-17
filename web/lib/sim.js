// The world around the fly, what the fly senses in it, and what its command neurons make it do.
// Nothing here picks a behaviour: the world sets sense rates, the brain answers, the body follows.
import { Puppet } from './body.js';

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const JUMP = 15000; // mm/s2

export const SCENE = {
  edge: 48, // mm from the middle where the fly starts turning back
  juice: { x: 25, y: 9, r: 6.5 },
  fruit: { x: 40, y: 15, r: 11 },
  flour: { x: -21, y: 13, r: 9 },
  berry: 6.5, // radius
};

export function mulberry(seed) {
  return () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Sim {
  constructor(body, seed = 1, { quiet = false } = {}) {
    this.body = body; this.rand = mulberry(seed); this.quiet = quiet;
    body.reset(0, 0, quiet ? 0 : this.rand() * 6.28, this.rand);
    body.step(150); // settle on his feet
    this.t = 0;
    this.mode = 'ground'; this.modeT = 0;
    this.f = { walk: 0, left: 0, right: 0, groom: 0, eat: 0, sing: 0, land: 0 }; // smoothed command rates
    this.proboscis = 0; this.wings = [0, 0]; this.head = [0, 0, 0];
    this.dust = 0; this.crop = 0.15; this.desire = 0; this.desireRest = 14;
    this.bout = { on: true, left: 1.5, pace: 60 }; this.veer = { side: 0, left: 0 };
    this.berry = null; this.nextBerry = quiet ? Infinity : 24; this.seen = 0;
    this.her = quiet ? null : { p: new Puppet(body), x: 6, y: -26, h: 1, v: 0, go: 2, turn: 0 };
    this.jumps = 0; this.why = {};
  }
  #exp(mean) { return -mean * Math.log(1 - this.rand() * 0.98); }

  // What the fly senses right now, as firing rates (Hz) for the groups in wiring.js.
  senses(dt) {
    const { body } = this, [x, y, z] = body.pos, h = body.heading, ground = this.mode === 'ground', r = {};
    const mouth = [x + Math.cos(h) * 1.05, y + Math.sin(h) * 1.05];
    const seen = (px, py) => { const d = Math.hypot(px - x, py - y); return [d, wrap(Math.atan2(py - y, px - x) - h)]; };
    const eyes = (az, hz, key) => { if (Math.abs(az) < 2.8) { if (az > -0.2) r[key + 'L'] = hz; if (az < 0.2) r[key + 'R'] = hz; } };
    let steer = 0; // + is left

    // Taste: the mouth touches juice. A full crop turns the sugar cells down.
    const J = SCENE.juice, onJuice = !this.quiet && ground && Math.hypot(mouth[0] - J.x, mouth[1] - J.y) < J.r;
    this.onJuice = onJuice;
    if (onJuice) r.sugarL = r.sugarR = 100 * clamp(1.15 - this.crop);

    // Touch: flour on the eyes and antennae.
    if (this.dust > 0.25) this.itch = true;
    if (this.dust < 0.04) this.itch = false;
    if (this.itch) r.touch = 100 * clamp(0.4 + this.dust);

    // Smell of the fruit, and the pull it has on a hungry fly.
    const [jd, ja] = seen(J.x, J.y), smell = this.quiet ? 0 : Math.exp(-jd / 28), hunger = clamp(1 - this.crop * 1.3);
    r.fruitL = 90 * smell * (1 + 0.3 * Math.sin(ja)); r.fruitR = 90 * smell * (1 - 0.3 * Math.sin(ja));
    if (!onJuice) steer += 110 * smell * hunger * Math.sin(ja) * (Math.abs(ja) > 1.6 ? 1.3 : 1);

    // A berry rolling closer: how big it looks and how fast that grows.
    if (this.berry) {
      const [d, az] = seen(this.berry.x, this.berry.y), size = 2 * Math.asin(Math.min(1, SCENE.berry / Math.max(d, SCENE.berry))), grow = (size - this.seen) / dt;
      this.seen = size;
      if (grow > 0.4) { eyes(az, 150 * clamp(grow / 6), 'speed'); eyes(az, 130 * clamp((size - 0.35) / 0.6), 'loom'); }
    }

    // The female: LC10 cells see her better when he is aroused (Hindmarsh Sten et al. 2021).
    let chase = false;
    if (this.her && ground) {
      const [d, az] = seen(this.her.x, this.her.y);
      if (this.desireRest > 0) this.desireRest -= dt;
      else if (d < 11 && this.dust < 0.2 && !onJuice) { this.desire = 1; this.desireRest = 1e9; this.desireLeft = 9 + 6 * this.rand(); }
      if (this.desire) {
        this.desireLeft -= dt;
        if (this.desireLeft < 0 || d > 22) { this.desire = 0; this.desireRest = 22; }
      }
      r.court = 80 * this.desire; chase = this.desire > 0;
      if (d < 25) eyes(az, 80 * clamp(8 / d) * (0.35 + 0.65 * clamp(Math.abs(az) / 0.8)) * (0.15 + 0.85 * this.desire), 'small');
      this.herD = d; this.herAz = az;
    }

    // The ground rushing up during descent.
    if (this.mode === 'air' || this.mode === 'landing') r.groundUp = 130 * clamp((11 - z) / 8) * (body.vel[2] < -8 ? 1 : 0);

    // Urge to walk: bouts and pauses, with a turn now and then. This part is my input, not the wiring.
    const B = this.bout, V = this.veer;
    if ((B.left -= dt) < 0) { B.on = !B.on; B.left = B.on ? 0.6 + this.#exp(2.6) : 0.25 + this.#exp(0.6); B.pace = 35 + 35 * this.rand(); }
    if ((V.left -= dt) < 0) { V.side = V.side ? 0 : this.rand() < 0.5 ? -1 : 1; V.left = V.side ? 0.12 + this.#exp(0.18) : 0.5 + this.#exp(1.0); }
    const rad = Math.hypot(x, y), home = wrap(Math.atan2(-y, -x) - h);
    if (rad > SCENE.edge) { steer = 130 * Math.sign(home) * clamp(Math.abs(home)); }
    else if (!chase) steer += 70 * V.side * (onJuice ? 0 : 1);
    const F = SCENE.fruit, [fd, fa] = seen(F.x, F.y);
    if (!this.quiet && fd < F.r + 3.5 && Math.abs(fa) < 1.4) steer -= 150 * (Math.sign(fa) || 1);
    const busy = !ground || (onJuice && this.f.eat > 12) || this.f.groom > 25;
    r.go = this.quiet ? 70 : busy ? 0 : chase ? (this.herD > 3.2 ? 75 : 0) : B.on || rad > SCENE.edge ? B.pace : 0;
    if (this.quiet || busy || (chase && rad < SCENE.edge)) steer = 0;
    r.steerL = clamp(steer, 0, 130); r.steerR = clamp(-steer, 0, 130);
    return (this.rates = r);
  }

  // One tick: the command neurons' rates from the last tick move the body for `ms`.
  act(cmd, ms, onHalf) {
    const { body, f } = this, dt = ms / 1000, c = body.cmd;
    const slow = (k, tau) => { f[k] += (cmd[k] - f[k]) * (1 - Math.exp(-dt / tau)); };
    slow('walk', 0.14); slow('left', 0.07); slow('right', 0.07); slow('groom', 0.09); slow('eat', 0.3); slow('sing', 0.12); slow('land', 0.03);
    this.modeT += dt; this.t += dt;

    if (this.mode === 'ground') {
      c.mode = 'ground'; c.push = c.flight = null;
      c.groom = f.groom > 20;
      let go = clamp(f.walk / 65, 0, 1.15), turn = clamp((f.left - f.right) / 110, -1, 1); // + is left
      if (go < 0.12) go = 0;
      if (Math.abs(turn) < 0.08) turn = 0;
      if (c.groom || (this.onJuice && this.proboscis > 0.25)) go = turn = 0;
      c.left = clamp(go - 0.75 * turn, -0.6, 1.2); c.right = clamp(go + 0.75 * turn, -0.6, 1.2);
      if (cmd.jump >= 50) this.#takeOff(); // one spike in either giant fibre is enough
    }
    if (this.mode !== 'ground') this.#fly(dt, c);

    const before = body.pos;
    body.step(ms / 2); onHalf?.(0);
    body.step(ms / 2); onHalf?.(1);
    this.#table(dt, before);
    this.#her(dt);

    // Parts without muscles in the physics model follow their own motor or command neurons.
    this.proboscis += (clamp((f.eat - 10) / 25) * (this.mode === 'ground' ? 1 : 0) - this.proboscis) * (1 - Math.exp(-dt / 0.07));
    const singing = f.sing > 45 && this.mode === 'ground' && this.desire && this.herD < 8, side = this.herAz > 0 ? 0 : 1;
    for (const i of [0, 1]) this.wings[i] += ((singing && i === side ? 1 : 0) - this.wings[i]) * (1 - Math.exp(-dt / 0.06));
    const turnNow = clamp((f.left - f.right) / 110, -1, 1), g = body.groomMix;
    const want = [0.25 * turnNow + (g ? 0.22 * g * Math.sin(this.t * 2.1) : 0), 0.36 * this.proboscis + 0.18 * g, g ? 0.3 * g * Math.sin(this.t * 3.3) : 0];
    for (const k of [0, 1, 2]) this.head[k] += (want[k] - this.head[k]) * (1 - Math.exp(-dt / 0.08));
  }

  // The table and what is on it: flour, juice in the crop, the rolling berry.
  #table(dt, before) {
    const { body } = this, [x, y, z] = body.pos, moved = Math.hypot(x - before[0], y - before[1]);
    const L = SCENE.flour, inFlour = !this.quiet && z < 2 && Math.hypot(x - L.x, y - L.y) < L.r;
    if (inFlour && this.mode === 'ground') this.dust = clamp(this.dust + moved * 0.045);
    if (body.groomMix > 0.9) this.dust = clamp(this.dust - 0.17 * dt);
    if (this.mode !== 'ground') this.dust = clamp(this.dust - 0.3 * dt);
    if (this.proboscis > 0.6 && this.onJuice) this.crop = clamp(this.crop + 0.13 * dt); else this.crop = clamp(this.crop - 0.006 * dt, 0.1);
    const b = this.berry;
    if (b) {
      const v = Math.hypot(b.vx, b.vy), k = Math.max(0, 1 - (90 * dt) / Math.max(v, 1e-6));
      b.vx *= k; b.vy *= k; b.x += b.vx * dt; b.y += b.vy * dt; b.roll += (v * dt) / SCENE.berry;
      if (Math.hypot(b.x, b.y) > 190 || v < 1) this.berry = null;
    } else if (this.t > this.nextBerry && this.mode === 'ground') {
      const a = body.heading + (this.rand() < 0.5 ? 1 : -1) * (0.5 + 1.1 * this.rand()), s = 250 + 120 * this.rand(), d = 130;
      this.berry = { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: -Math.cos(a) * s, vy: -Math.sin(a) * s, roll: 0, dir: a + Math.PI };
      this.seen = 2 * Math.asin(SCENE.berry / d); this.nextBerry = this.t + 28 + 20 * this.rand();
    }
  }

  // She wanders, keeps clear of things, and walks off when he gets close.
  #her(dt) {
    const s = this.her;
    if (!s) return;
    const [x, y] = this.body.pos, d = Math.hypot(s.x - x, s.y - y), near = this.mode === 'ground' && d < 4;
    if ((s.go -= dt) < 0) { s.walk = !s.walk; s.go = s.walk ? 0.8 + this.#exp(2) : 0.4 + this.#exp(1.6); s.turn = (this.rand() - 0.5) * 2.4; }
    let turn = s.walk ? s.turn : 0;
    const away = wrap(Math.atan2(s.y - y, s.x - x) - s.h);
    if (near) turn += 2.5 * clamp(away, -1, 1);
    if (Math.hypot(s.x, s.y) > 38) turn = 3 * clamp(wrap(Math.atan2(-s.y, -s.x) - s.h), -1, 1);
    for (const o of [SCENE.fruit, SCENE.juice, SCENE.flour]) {
      const a = wrap(Math.atan2(o.y - s.y, o.x - s.x) - s.h);
      if (Math.hypot(o.x - s.x, o.y - s.y) < o.r + 4 && Math.abs(a) < 1.6) turn = -4 * (Math.sign(a) || 1);
    }
    const v = near ? (d < 2.6 ? 15 : 10) : s.walk ? 9 : 0;
    s.v += (v - s.v) * (1 - Math.exp(-dt / 0.12));
    if (s.v > 0.5) s.h += turn * dt;
    s.x += Math.cos(s.h) * s.v * dt; s.y += Math.sin(s.h) * s.v * dt;
    if (d < 2) { const k = (2 - d) * 0.5; s.x += ((s.x - x) / d) * k; s.y += ((s.y - y) / d) * k; }
    s.p.pose(s.x, s.y, s.h, s.v, dt);
  }

  #takeOff() {
    const { body, berry } = this, [x, y] = body.pos;
    this.mode = 'jump'; this.modeT = 0; this.jumps++; this.desire = 0; this.desireRest = 12;
    const away = berry ? Math.atan2(y - berry.y, x - berry.x) : body.heading;
    // Aim for an open spot, away from the threat.
    let best = null;
    for (let k = 0; k < 60; k++) {
      const a = away + (this.rand() - 0.5) * 2.4, d = 30 + 30 * this.rand(), p = [x + Math.cos(a) * d, y + Math.sin(a) * d];
      const clear = Math.min(...[SCENE.fruit, SCENE.juice].map((o) => Math.hypot(o.x - p[0], o.y - p[1]) - o.r)) > 5 && (!this.her || Math.hypot(this.her.x - p[0], this.her.y - p[1]) > 8);
      const cost = Math.abs(wrap(a - away)) + Math.max(0, Math.hypot(...p) - 36) * 0.3 + (clear ? 0 : 50);
      if (!best || cost < best.cost) best = { cost, p };
    }
    this.goal = best.p; this.away = away; this.cruise = 11 + 7 * this.rand();
  }

  #fly(dt, c) {
    const { body, f } = this, p = body.pos, v = body.vel;
    c.left = c.right = 0; c.groom = false;
    if (this.mode === 'jump') {
      // The middle legs kick for 5 ms. The walking motors are weaker than the real jump muscle, so part of the push goes on the thorax.
      const a = body.meta.mass * JUMP;
      c.mode = 'jump'; c.push = [a * 0.5 * Math.cos(this.away), a * 0.5 * Math.sin(this.away), a * 0.85 + body.meta.mass * 9810, 0, 0, 0];
      if (this.modeT > 0.011) { this.mode = 'air'; this.modeT = 0; } else return;
    }
    c.push = null;
    const to = [this.goal[0] - p[0], this.goal[1] - p[1]], d = Math.hypot(...to), dir = Math.atan2(to[1], to[0]), low = d < 14;
    if (this.mode === 'air' && f.land > 30) this.mode = 'landing'; // DNp07 says stretch the legs
    c.mode = this.mode;
    const speed = Math.min(190, d * 7), up = low ? -clamp((p[2] - 1.0) * 9, 18, 90) : clamp((this.cruise - p[2]) * 14, -90, 160);
    const yaw = low ? 0 : wrap(dir - body.heading), flat = this.mode === 'landing' ? clamp((p[2] - 1.2) / 3) : 1;
    c.flight = {
      velocity: [speed * Math.cos(dir), speed * Math.sin(dir), up],
      heading: body.heading + clamp(yaw, -0.6, 0.6),
      pitch: flat * (0.55 - 0.3 * clamp(Math.hypot(v[0], v[1]) / 190)), // nose up when slow, level when fast
    };
    if (p[2] < 2.1 && Math.abs(v[2]) < 14 && this.modeT > 0.05) { this.mode = 'ground'; this.modeT = 0; this.bout = { on: false, left: 0.5, pace: 50 }; for (const k in f) f[k] = 0; }
  }

  // In words, read off the command neurons, for the caption.
  get doing() {
    if (this.mode === 'jump' || this.mode === 'air') return 'escaping';
    if (this.mode === 'landing') return 'landing';
    if (this.body.cmd.groom) return 'cleaning';
    if (this.proboscis > 0.3 && this.onJuice) return 'drinking';
    if (Math.max(...this.wings) > 0.4) return 'singing';
    if (this.desire) return 'chasing';
    return Math.abs(this.body.cmd.left) + Math.abs(this.body.cmd.right) > 0.2 ? 'walking' : 'still';
  }
}
