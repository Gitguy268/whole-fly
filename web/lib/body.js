// The fly's body: MuJoCo physics for the legs, plus the controller that turns a few
// command values into joint targets. Units are mm, g, s, so forces are in micronewtons.
import loadMujoco from './mujoco/mujoco.js';

const TAU = Math.PI * 2;
const DT = 2e-4; // flygym uses 0.1 ms; 0.2 ms walks the same (test/gate.mjs) in half the time
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
// Legs held in the air: neutral pose plus these offsets per pair (coxa pitch, roll, yaw, femur pitch, roll, tibia, tarsus).
const FLIGHT_POSE = [[-0.5, 0, 0, -0.35, 0, 0.55, 0.2], [0.1, -0.25, 0, -0.3, 0, 0.5, 0.2], [0.45, -0.2, 0, 0.2, 0, -0.1, 0.3]];
const LANDING_POSE = [[0.3, 0, 0, 0.45, 0, -0.5, -0.1], [0, 0.1, 0, 0.35, 0, -0.35, 0], [-0.2, 0.1, 0, 0.3, 0, -0.3, 0]];
const JUMP_POSE = [0, 0, 0, 0.9, 0, -0.9, 0]; // middle legs: femur and tibia extend

export async function unpackBody(gz) {
  const raw = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const headLen = new DataView(raw.buffer).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + headLen)));
  let at = 4 + headLen;
  for (const m of Object.values(meta.meshes)) {
    m.q = new Uint16Array(raw.buffer, at, m.verts * 3); at += m.verts * 6;
    m.index = new Uint16Array(raw.buffer, at, m.tris * 3); at += m.tris * 6;
  }
  for (const f in meta.files) meta.files[f] = raw.subarray(at, (at += meta.files[f]));
  return meta;
}

export async function createBody(meta) {
  const mj = await loadMujoco();
  mj.FS.mkdir('/fly');
  for (const f in meta.files) mj.FS.writeFile('/fly/' + f, meta.files[f]);
  const model = mj.MjModel.from_xml_path('/fly/fly.xml');
  model.opt.timestep = DT;
  return new Body(mj, model, meta);
}

class Body {
  constructor(mj, model, meta) {
    Object.assign(this, { mj, model, meta });
    this.data = new mj.MjData(model);
    this.thorax = meta.bodies.find((b) => b.name === 'c_thorax').id;
    this.feet = meta.legs.map((l) => meta.bodies.find((b) => b.name === l + '_tarsus5').id);
    this.n = meta.steps[0].length;
    this.reset();
  }

  reset(x = 0, y = 0, heading = 0, rand = Math.random) {
    const { mj, model, data } = this;
    mj.mj_resetDataKeyframe(model, data, 0);
    data.qpos[0] = x; data.qpos[1] = y;
    data.qpos[3] = Math.cos(heading / 2); data.qpos[4] = data.qpos[5] = 0; data.qpos[6] = Math.sin(heading / 2);
    mj.mj_forward(model, data);
    const r = rand() * TAU;
    this.phase = [0, 1, 0, 1, 0, 1].map((k) => r + k * Math.PI); // alternating tripod
    this.mag = [0, 0, 0, 0, 0, 0];
    this.groomAt = 0; this.groomMix = 0; this.pose = 0;
    this.cmd = { left: 0, right: 0, groom: false, mode: 'ground', push: null, flight: null };
    data.xfrc_applied.fill(0);
  }

  // Advance `ms` milliseconds under this.cmd.
  step(ms) {
    const { mj, model, data, cmd } = this, ctrl = data.ctrl, push = data.xfrc_applied, t6 = this.thorax * 6;
    for (let s = Math.round(ms / 1000 / DT); s > 0; s--) {
      if (s % 5 === 0) {
        this.#targets(ctrl, 5 * DT);
        const f = cmd.push || (cmd.flight ? this.#wings(cmd.flight) : null);
        for (let k = 0; k < 6; k++) push[t6 + k] = f ? f[k] : 0;
      }
      mj.mj_step(model, data);
    }
  }

  // Flight is averaged over the wing beat: one force and one torque on the thorax, as in
  // stroke-averaged models. The wings on screen are drawn; they do not push on simulated air.
  #wings({ velocity, heading, pitch }) {
    const m = this.meta.mass, v = this.vel, G = 9810, I = this.model.body_inertia, t = this.thorax * 3;
    const lift = [0, 1, 2].map((k) => (velocity[k] - v[k]) * 25 + (k === 2 ? G : 0));
    lift[2] = Math.max(0, lift[2]);
    const cap = Math.min(1, (2.2 * G) / Math.hypot(...lift)); // flies can lift about twice their weight
    const [f, l, u] = this.axes, ch = Math.cos(heading), sh = Math.sin(heading), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const F = [ch * cp, sh * cp, sp], U = [-ch * sp, -sh * sp, cp];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const e1 = cross(f, F), e2 = cross(u, U), w = this.spin, inertia = 1.6 * Math.max(I[t], I[t + 1], I[t + 2]);
    const turn = [0, 1, 2].map((k) => inertia * (8000 * (e1[k] + e2[k]) / 2 - 180 * (f[k] * w[0] + l[k] * w[1] + u[k] * w[2])));
    return [lift[0] * m * cap, lift[1] * m * cap, lift[2] * m * cap, ...turn];
  }

  // Coupled oscillators, one per leg, play back a step recorded from a real fly (both from flygym).
  #targets(ctrl, dt) {
    const { phase, mag, meta, cmd } = this, air = cmd.mode !== 'ground';
    const gain = [cmd.left, cmd.left, cmd.left, cmd.right, cmd.right, cmd.right];
    const rate = phase.map((p, i) => {
      // Flies step faster when they walk faster; full drive gives the 11 steps/s of the reference recordings.
      const hz = gain[i] ? Math.sign(gain[i]) * (5 + 6 * Math.min(1.2, Math.abs(gain[i]))) : 0;
      let pull = 0;
      for (let j = 0; j < 6; j++) if ((i + j) % 2) pull += 10 * mag[j] * Math.sin(phase[j] - p - Math.PI);
      return TAU * hz + pull * (mag[i] > 0.05 ? 1 : 0);
    });
    this.groomMix = clamp(this.groomMix + (cmd.groom && !air ? dt : -dt) / 0.15, 0, 1);
    this.pose = clamp(this.pose + (air ? dt : -dt) / (cmd.mode === 'jump' ? 0.004 : 0.04), 0, 1);
    this.groomAt = (this.groomAt + dt * meta.groomFps) % (meta.groom.length * 2 - 2);
    const back = this.groomAt < meta.groom.length - 1 ? this.groomAt : meta.groom.length * 2 - 2 - this.groomAt;
    const g0 = Math.floor(back), g1 = Math.min(g0 + 1, meta.groom.length - 1), gf = back - g0;
    for (let i = 0; i < 6; i++) {
      phase[i] += rate[i] * dt;
      mag[i] += 20 * (Math.min(1, Math.abs(gain[i]) * 1.6) - mag[i]) * dt;
      const p = ((phase[i] % TAU) + TAU) % TAU, x = (p / TAU) * this.n, a = Math.floor(x) % this.n, b = (a + 1) % this.n, f = x - Math.floor(x);
      const pair = i % 3, front = pair === 0;
      for (let d = 0; d < 7; d++) {
        const rest = meta.neutral[i][d], walk = meta.steps[i][a][d] * (1 - f) + meta.steps[i][b][d] * f;
        let q = rest + mag[i] * (walk - rest);
        if (front && this.groomMix) {
          const side = i ? 1 : 0, g = meta.groom[g0][side][d] * (1 - gf) + meta.groom[g1][side][d] * gf;
          q += this.groomMix * (g - q);
        }
        if (this.pose) {
          const off = cmd.mode === 'jump' ? (pair === 1 ? JUMP_POSE[d] : 0) : (cmd.mode === 'landing' ? LANDING_POSE : FLIGHT_POSE)[pair][d];
          q += this.pose * (rest + off - q);
        }
        ctrl[meta.ctrl[i][d]] = q;
      }
      const [s0, s1] = meta.swing[i], swinging = mag[i] > 0.15 && p > s0 && p < s1;
      ctrl[meta.grip[i]] = air || swinging || (front && this.groomMix > 0.02) ? 0 : 1;
    }
  }

  get pos() { const p = this.data.xpos, i = this.thorax * 3; return [p[i], p[i + 1], p[i + 2]]; }
  get vel() { return Array.from(this.data.qvel.subarray(0, 3)); }
  get spin() { return Array.from(this.data.qvel.subarray(3, 6)); } // in the body's own frame
  // Columns of the thorax orientation: forward, left, up.
  get axes() { const m = this.data.xmat, i = this.thorax * 9; return [0, 1, 2].map((c) => [m[i + c], m[i + 3 + c], m[i + 6 + c]]); }
  get heading() { const [f] = this.axes; return Math.atan2(f[1], f[0]); }
  foot(i) { const p = this.data.xpos, k = this.feet[i] * 3; return [p[k], p[k + 1], p[k + 2]]; }

  // Position and orientation of every body, for drawing.
  writePose(out, at = 0) {
    const { xpos, xquat } = this.data;
    for (const b of this.meta.bodies) {
      for (let k = 0; k < 3; k++) out[at++] = xpos[b.id * 3 + k];
      for (let k = 0; k < 4; k++) out[at++] = xquat[b.id * 4 + k];
    }
    return at;
  }
}

// A second fly that is only moved, not simulated: it replays the recorded steps along a path.
export class Puppet {
  constructor(body) {
    this.body = body;
    this.data = new body.mj.MjData(body.model);
    const { model, meta } = body;
    this.q = meta.ctrl.map((leg) => leg.map((c) => model.jnt_qposadr[model.actuator_trnid[c * 2]]));
    body.mj.mj_resetDataKeyframe(model, this.data, 0);
    this.phase = 0; this.mag = 0;
  }
  // speed in mm/s; the step rate follows the same rule as the simulated fly.
  pose(x, y, heading, speed, dt) {
    const { body, data, q } = this, { meta } = body, gain = clamp(speed / 14, 0, 1.2);
    this.mag += clamp(Math.min(1, gain * 1.6) - this.mag, -10 * dt, 10 * dt);
    if (gain > 0.02) this.phase = (this.phase + TAU * (5 + 6 * gain) * dt) % TAU;
    const p = data.qpos;
    p[0] = x; p[1] = y; p[2] = 1.14;
    p[3] = Math.cos(heading / 2); p[4] = p[5] = 0; p[6] = Math.sin(heading / 2);
    for (let i = 0; i < 6; i++) {
      const a = Math.floor((((this.phase + (i % 2) * Math.PI) % TAU) / TAU) * body.n) % body.n;
      for (let d = 0; d < 7; d++) p[q[i][d]] = meta.neutral[i][d] + this.mag * (meta.steps[i][a][d] - meta.neutral[i][d]);
    }
    body.mj.mj_kinematics(body.model, data);
  }
}
Puppet.prototype.writePose = Body.prototype.writePose;
Object.defineProperty(Puppet.prototype, 'meta', { get() { return this.body.meta; } });
