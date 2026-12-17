// The page: draws what the two workers calculate. No simulation happens here.
import * as THREE from 'three';
import { HDRLoader } from './lib/three/HDRLoader.js';
import { unpackBody } from './lib/body.js';
import { FlyView } from './lib/fly-view.js';
import { buildTable } from './lib/table-view.js';
import { SCENE } from './lib/sim.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const seed = Number(query.get('seed')) || 1 + Math.floor(Math.random() * 1e6);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SAY = {
  still: 'He stops for a moment.', walking: 'He goes for a walk.', smell: 'He smells banana.', drinking: 'He drinks the juice.',
  cleaning: 'Flour in his eyes. He wipes it off.', chasing: 'He has seen a female and runs after her.', singing: 'He sings to her with one wing.',
  escaping: 'Something big is coming. He jumps.', landing: 'He stretches his legs and lands.',
};
const COMMANDS = [['walk', 'Walk', 70], ['left', 'Turn left', 130], ['right', 'Turn right', 130], ['eat', 'Proboscis out', 70], ['groom', 'Clean the head', 130], ['sing', 'Sing', 110], ['jump', 'Jump', 100], ['land', 'Legs out to land', 160]];

const fail = (e) => { console.error(e); $('start').disabled = true; $('start').textContent = 'Could not start'; $('intro').classList.remove('gone'); $('intro').querySelector('p').textContent = `Your browser could not load the fly (${e.message || e}). It needs a recent browser with WebGL and WebAssembly.`; };

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.2, 600);
camera.up.set(0, 0, 1);
const sun = new THREE.DirectionalLight('#ffe9c8', 5); // the window
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 2.5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 80 });
scene.add(sun, sun.target);
const table = buildTable(scene, SCENE);

// Looking around: drag to orbit, wheel or pinch to move closer.
const view = { yaw: 2.3, pitch: 0.24, dist: 10, want: 10, user: 0 }, fingers = new Map();
const el = $('view');
el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); };
el.onpointerup = el.onpointercancel = (e) => fingers.delete(e.pointerId);
el.onpointermove = (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const others = [...fingers].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
  if (others.length) view.want *= Math.hypot(was[0] - others[0][0], was[1] - others[0][1]) / Math.max(1, Math.hypot(e.clientX - others[0][0], e.clientY - others[0][1]));
  else { view.yaw -= (e.clientX - was[0]) * 0.006; view.pitch += (e.clientY - was[1]) * 0.005; }
  fingers.set(e.pointerId, [e.clientX, e.clientY]); view.user = performance.now();
};
el.addEventListener('wheel', (e) => { e.preventDefault(); view.want *= Math.exp(e.deltaY * 0.0012); }, { passive: false });
el.onkeydown = (e) => { const k = { ArrowLeft: ['yaw', -0.12], ArrowRight: ['yaw', 0.12], ArrowUp: ['pitch', 0.08], ArrowDown: ['pitch', -0.08] }[e.key]; if (k) { view[k[0]] += k[1]; view.user = performance.now(); e.preventDefault(); } if (e.key === '+' || e.key === '=') view.want *= 0.85; if (e.key === '-') view.want *= 1.18; };

// The nervous system as 139,662 points, one per cell body. A cell lights up when it fires.
class Cells {
  constructor(pos) {
    this.renderer = new THREE.WebGLRenderer({ canvas: $('cells'), alpha: true, antialias: false });
    this.scene = new THREE.Scene(); this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
    const n = pos.length / 3; this.slot = new Int32Array(n).fill(-1);
    const keep = []; for (let i = 0; i < n; i++) if (pos[i * 3] || pos[i * 3 + 1]) { this.slot[i] = keep.length; keep.push(i); }
    const p = new Float32Array(keep.length * 3), lo = [1e9, 1e9, 1e9], hi = [0, 0, 0];
    for (const i of keep) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i * 3 + k]); hi[k] = Math.max(hi[k], pos[i * 3 + k]); }
    const size = Math.max(...hi.map((h, k) => h - lo[k]));
    keep.forEach((i, j) => { for (let k = 0; k < 3; k++) p[j * 3 + k] = ((pos[i * 3 + k] - (lo[k] + hi[k]) / 2) / size) * 2; });
    this.heat = new Float32Array(keep.length);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('heat', (this.attr = new THREE.BufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage)));
    this.material = new THREE.ShaderMaterial({ transparent: true, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { scale: { value: 1 } },
      vertexShader: 'attribute float heat; varying float h; uniform float scale; void main(){ h = heat; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = scale * (1.1 + 2.6 * h); }',
      fragmentShader: 'varying float h; void main(){ vec2 q = gl_PointCoord - .5; if (dot(q, q) > .25) discard; vec3 c = mix(vec3(.30, .42, .66), vec3(1., .78, .32), min(1., h * 1.6)); gl_FragColor = vec4(c, .10 + .9 * h); }' });
    this.points = new THREE.Points(g, this.material); this.points.rotation.x = 2.15; // brain on top, nerve cord hanging below
    this.turn = new THREE.Group(); this.turn.add(this.points); this.scene.add(this.turn);
  }
  fire(list) { for (const i of list) { const s = this.slot[i]; if (s >= 0) this.heat[s] = 1; } }
  draw(dt, time) {
    const c = this.renderer.domElement, w = c.clientWidth, h = c.clientHeight, ratio = Math.min(devicePixelRatio, 2);
    if (!w) return;
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); this.material.uniforms.scale.value = ratio; }
    const fade = Math.exp(-dt / 0.09); for (let i = 0; i < this.heat.length; i++) this.heat[i] *= fade;
    this.attr.needsUpdate = true;
    const a = w / h, z = Math.max(1.12, 0.78 / a); Object.assign(this.camera, { left: -a * z, right: a * z, top: z, bottom: -z }); this.camera.updateProjectionMatrix();
    this.turn.rotation.y = calm ? 0.2 : 0.5 * Math.sin(time * 0.25);
    this.renderer.render(this.scene, this.camera);
  }
}

const bars = {};
for (const [key, label] of COMMANDS) { const dt = document.createElement('dt'), dd = document.createElement('dd'), i = document.createElement('i'); dt.textContent = label; dd.append(i); $('commands').append(dt, dd); bars[key] = { dt, i, v: 0 }; }

let he, she, cells, frames = [], clock = 0, rate = 1, running = false, shown = '', since = 0, pending = '', made = [], target = new THREE.Vector3(0, 0, 1), last = performance.now(), spoke = 0;

const brain = new Worker('brain-worker.js', { type: 'module' }), body = new Worker('body-worker.js', { type: 'module' });
const ready = (w, use) => new Promise((ok, no) => { w.onerror = (e) => no(new Error(e.message || 'worker failed')); w.onmessage = ({ data }) => { if (data.error) return no(new Error(data.error)); if (data.ready) ok(data); else use(data); }; });
const { port1, port2 } = new MessageChannel();
const brainReady = ready(brain, ({ fired }) => cells?.fire(fired)), bodyReady = ready(body, take);
brain.postMessage({ port: port1, seed }, [port1]); body.postMessage({ port: port2, seed }, [port2]);

function take({ poses, state }) {
  poses.forEach((p, i) => frames.push({ t: state.t - (poses.length - 1 - i) * 0.005, p, s: state }));
  made.push([performance.now(), state.t]); while (made.length > 2 && made.at(-1)[0] - made[0][0] > 1500) made.shift();
}

function caption(state) {
  let k = state.doing; if (k === 'walking' && state.smell > 0.42 && state.crop < 0.6) k = 'smell';
  if (k !== pending) { pending = k; since = clock; }
  const hold = k === 'escaping' ? 0 : k === 'still' ? 0.5 : 0.14;
  if (k !== shown && clock - since >= hold) { shown = k; $('caption').textContent = SAY[k]; }
}

function draw(now) {
  requestAnimationFrame(draw);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const w = innerWidth, h = innerHeight, size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) { renderer.setSize(w, h, false); camera.aspect = w / h; }
  if (frames.length) {
    // Play at the speed the workers manage, staying about 50 ms of fly time behind them.
    if (running) {
      if (made.length > 8) rate += (Math.min(1, ((made.at(-1)[1] - made[0][1]) * 1000) / (made.at(-1)[0] - made[0][0])) - rate) * Math.min(1, dt * 3);
      clock = Math.min(frames.at(-1).t, clock + dt * rate * (1 + 2.5 * Math.max(-0.2, Math.min(0.2, frames.at(-1).t - clock - 0.05))));
    }
    while (frames.length > 2 && frames[1].t <= clock) frames.shift();
    const a = frames[0], b = frames[1] || a, mix = b === a ? 0 : Math.min(1, Math.max(0, (clock - a.t) / (b.t - a.t))), s = b.s, n = he.meta.bodies.length * 7;
    he.set(a.p, b.p, mix, 0, s, clock);
    she.set(a.p, b.p, mix, n, { head: [0, 0, 0], proboscis: 0, wings: [0, 0], flying: false, dust: 0 }, clock + 5);
    const fly = he.groups.c_thorax.position, chase = 1 - Math.exp(-dt * (s.flying ? 7 : 4));
    target.x += (fly.x - 0.3 - target.x) * chase; target.y += (fly.y - target.y) * chase; target.z += (Math.max(0.75, fly.z * 0.9) - target.z) * chase;
    table.berry.visible = !!s.berry;
    if (s.berry) { table.berry.position.set(s.berry.x, s.berry.y, SCENE.berry); table.berry.quaternion.setFromAxisAngle(new THREE.Vector3(-Math.sin(s.berry.dir), Math.cos(s.berry.dir), 0), s.berry.roll); }
    if (running) {
      caption(s);
      for (const [k, , full] of COMMANDS) { const b = bars[k]; b.v += (Math.min(1, s.cmd[k] / full) - b.v) * Math.min(1, dt * (s.cmd[k] / full > b.v ? 25 : 6)); b.i.style.transform = `scaleX(${b.v.toFixed(3)})`; b.dt.classList.toggle('on', b.v > 0.2); }
      const text = rate > 0.96 ? 'Real time' : `${rate.toFixed(2)}× real time`; if (now - spoke > 500) { $('speed').textContent = text; spoke = now; }
    }
    const wide = s.flying || s.berry ? 1.55 : s.doing === 'chasing' || s.doing === 'singing' ? 1.1 : 1;
    if (!calm && running && now - view.user > 4000) view.yaw += dt * 0.05;
    view.want = Math.min(60, Math.max(3.2, view.want)); view.pitch = Math.min(1.45, Math.max(0.07, view.pitch));
    view.dist += (view.want * wide * (w < h ? 1.5 : 1) - view.dist) * (1 - Math.exp(-dt * 3));
  }
  const cp = Math.cos(view.pitch);
  camera.position.set(target.x + view.dist * cp * Math.cos(view.yaw), target.y + view.dist * cp * Math.sin(view.yaw), target.z + view.dist * Math.sin(view.pitch));
  camera.lookAt(target);
  const title = !running && !$('intro').inert, tall = h > w;
  camera.setViewOffset(w, h, title && !tall ? -w * 0.14 : 0, title && tall ? h * 0.17 : -h * 0.03, w, h); // leave room for the title
  table.focus.set(view.dist, 1.5 / view.dist, 0);
  sun.position.copy(target).add(new THREE.Vector3(-14, 16, 24)); sun.target.position.copy(target);
  renderer.render(scene, camera);
  if (running) cells?.draw(dt, now / 1000);
}

function setRunning(on) { running = on; body.postMessage({ run: on }); $('pause').textContent = on ? 'Pause' : 'Go on'; made = []; }
$('start').onclick = () => { $('intro').classList.add('gone'); $('intro').inert = true; $('brain').hidden = $('pause').hidden = false; setRunning(true); };
$('pause').onclick = () => setRunning(!running);
document.addEventListener('visibilitychange', () => { if ($('intro').inert) setRunning(!document.hidden); });

try {
  const env = new HDRLoader().loadAsync('data/kitchen.hdr').then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping; scene.environment = scene.background = t;
    scene.environmentIntensity = 0.42; scene.backgroundBlurriness = 0.22; scene.backgroundIntensity = 0.9;
    scene.backgroundRotation.x = scene.environmentRotation.x = Math.PI / 2; // the world has z up
  });
  const meta = fetch('data/body.bin').then((r) => r.arrayBuffer()).then(unpackBody);
  const [b, first, m] = await Promise.all([brainReady, bodyReady, meta, env]);
  he = new FlyView(m); she = new FlyView(m, { female: true }); scene.add(he, she);
  cells = new Cells(b.pos);
  take(first); clock = first.state.t; he.set(frames[0].p, frames[0].p, 0, 0, first.state, 0); target.copy(he.groups.c_thorax.position);
  view.yaw = 0.75 + 2 * Math.atan2(he.groups.c_thorax.quaternion.z, he.groups.c_thorax.quaternion.w);
  requestAnimationFrame(draw);
  $('start').disabled = false; $('start').textContent = 'Start';
} catch (e) { fail(e); }
