// Draws one fly: the scanned meshes, plus the hairs, eye lenses, wing veins and colours the scan lacks.
import * as THREE from 'three';

const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mix = (a, b, t) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = { amber: new THREE.Color('#6f4317'), tan: new THREE.Color('#99672c'), cream: new THREE.Color('#c79a5c'), black: new THREE.Color('#0c0705'), brown: new THREE.Color('#3f210d') };

function geometry(mesh, mirror) {
  const pos = new Float32Array(mesh.verts * 3), index = new Uint16Array(mesh.index);
  for (let i = 0; i < pos.length; i++) pos[i] = ((mesh.q[i] / 65535) * mesh.size + mesh.lo[i % 3]) * (mirror && i % 3 === 1 ? -1 : 1);
  if (mirror) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals(); g.computeBoundingBox();
  return g;
}

// Random points on a surface, with normals.
function scatter(g, count, rand, keep = () => true) {
  const p = g.attributes.position, idx = g.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), sums = [], out = [];
  let sum = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]).sub(a); c.fromBufferAttribute(p, idx[i + 2]).sub(a);
    sums.push((sum += b.cross(c).length()));
  }
  for (let tries = 0; out.length < count && tries < count * 8; tries++) {
    const r = rand() * sum; let lo = 0, hi = sums.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m] < r) lo = m + 1; else hi = m; }
    const u = Math.sqrt(rand()), v = rand(), i = lo * 3;
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), at = a.clone().multiplyScalar(1 - u).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v);
    if (keep(at, n)) out.push({ at, n });
  }
  return out;
}

function tint(part, female) {
  const { amber, tan, cream, black, brown } = C, male = !female;
  if (part === 'c_thorax') return (p) => mix(mix(tan, amber, step(-0.1, 0.35, p.z)), brown, 0.45 * step(0.3, 0.42, p.z) * (Math.abs(Math.abs(p.y) - 0.1) < 0.05 ? 1 : 0.15));
  if (part.startsWith('c_abdomen')) {
    const n = +part.at(-1);
    return (p, b) => {
      const top = step(-0.12, 0.08, p.z), back = 1 - (p.x - b.min.x) / (b.max.x - b.min.x);
      const band = n === 2 ? step(0.82, 0.9, back) : step(0.5, 0.66, back), solid = male && n >= 5 ? step(0.0, 0.14, back) : 0;
      return mix(mix(cream, tan, 0.5 * top), black, Math.max(band, solid) * top * 0.96);
    };
  }
  if (part === 'c_head') return (p) => mix(mix(tan, amber, step(0, 0.3, p.z)), black, 0.75 * (1 - step(0.03, 0.06, Math.hypot(p.x - 0.14, p.y))) * step(0.25, 0.33, p.z));
  if (/tarsus/.test(part)) return () => mix(tan, brown, 0.12 + 0.1 * +part.at(-1));
  if (/arista/.test(part)) return () => brown.clone().multiplyScalar(0.6);
  if (/haltere/.test(part)) return () => cream;
  if (/rostrum|haustellum/.test(part)) return () => mix(tan, cream, 0.4);
  return () => tan;
}

function paint(g, color) {
  const p = g.attributes.position, out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) color(v.fromBufferAttribute(p, i), g.boundingBox).toArray(out, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

// Veins of a Drosophila wing: L1 to L5 and the two cross veins. u runs to the tip, v to the front edge.
function wingTexture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), line = (w, ...pts) => {
    x.lineWidth = w; x.beginPath(); x.moveTo(pts[0] * W, (1 - pts[1]) * H);
    for (let i = 2; i < pts.length; i += 4) x.quadraticCurveTo(pts[i] * W, (1 - pts[i + 1]) * H, pts[i + 2] * W, (1 - pts[i + 3]) * H);
    x.stroke();
  };
  x.fillStyle = 'rgba(214,200,176,0.16)'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(58,34,16,0.92)'; x.lineCap = 'round';
  line(9, 0, 0.63, 0.1, 0.93, 0.42, 0.975, 0.7, 1.0, 0.9, 0.86);
  line(6, 0.03, 0.62, 0.2, 0.76, 0.45, 0.95);
  line(6, 0.06, 0.62, 0.4, 0.74, 0.82, 0.93);
  line(6, 0.06, 0.6, 0.45, 0.72, 0.985, 0.66);
  line(6, 0.05, 0.57, 0.45, 0.58, 0.975, 0.48);
  line(6, 0.05, 0.54, 0.4, 0.42, 0.74, 0.1);
  line(5, 0.44, 0.69, 0.44, 0.63, 0.445, 0.575); line(5, 0.64, 0.555, 0.62, 0.4, 0.6, 0.27);
  for (let i = 0; i < 9000; i++) { x.fillStyle = 'rgba(60,40,22,0.22)'; x.fillRect(Math.random() * W, Math.random() * H, 1.6, 1.2); } // the tiny hairs on the membrane
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const shared = {};
function eyeLenses(g) { // evenly spread points: repeatedly take the one farthest from all chosen so far
  const pts = scatter(g, 7000, random(7), (p, n) => n.y > 0.02 && p.y > 0.215), far = new Float32Array(pts.length).fill(1e9), out = [];
  for (let k = 0, at = 0; k < 740; k++) {
    out.push(pts[at]); let best = 0;
    for (let i = 0; i < pts.length; i++) { const d = pts[i].at.distanceToSquared(pts[at].at); if (d < far[i]) far[i] = d; if (far[i] > far[best]) best = i; }
    at = best;
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
function instances(shape, material, list, place) {
  const m = new THREE.InstancedMesh(shape, material, list.length), o = new THREE.Object3D();
  list.forEach((s, i) => { place(o, s, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  return m;
}

export class FlyView extends THREE.Group {
  constructor(meta, { female = false } = {}) {
    super();
    this.meta = meta; this.groups = {};
    const skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.28, emissive: '#6b2f06', emissiveIntensity: 0.07, side: THREE.DoubleSide });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1d110a', roughness: 0.5 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#4a0d08', roughness: 0.7 });
    const lensMat = new THREE.MeshPhysicalMaterial({ color: '#a02c14', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12, emissive: '#3a0502', emissiveIntensity: 0.35 });
    const flourMat = new THREE.MeshStandardMaterial({ color: '#fbf7ee', roughness: 1 });
    const wingMat = (shared.wing ??= new THREE.MeshPhysicalMaterial({ map: wingTexture(), transparent: true, roughness: 0.25, iridescence: 1, iridescenceIOR: 1.5, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 420, side: THREE.DoubleSide, depthWrite: false }));
    const hair = (shared.hair ??= new THREE.ConeGeometry(0.0045, 1, 4, 1, true).translate(0, 0.5, 0));
    const lens = (shared.lens ??= new THREE.IcosahedronGeometry(1, 1)), grain = (shared.grain ??= new THREE.IcosahedronGeometry(1, 0));
    const rand = random(female ? 99 : 42);
    this.flour = [];

    const add = (name, parent) => {
      const right = name[0] === 'r', key = right ? 'l' + name.slice(1) : name, mesh = meta.meshes[key], group = new THREE.Group();
      this.groups[name] = group; parent.add(group);
      if (!mesh) return group;
      const g = geometry(mesh, right), y = right ? -1 : 1;
      if (/wing/.test(name)) {
        const p = g.attributes.position, uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getY(i) * y) / 2.3; uv[i * 2 + 1] = (p.getX(i) + 0.68) / 1.09; }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        const w = new THREE.Mesh(g, wingMat); w.renderOrder = 2; w.castShadow = true; group.add(w);
        return group;
      }
      if (/eye/.test(name)) {
        group.add(new THREE.Mesh(g, eyeMat));
        const list = (shared.lenses ??= eyeLenses(geometry(meta.meshes.l_eye, false)));
        const m = instances(lens, lensMat, list, (o, s) => { o.position.set(s.at.x, s.at.y * y, s.at.z); o.quaternion.setFromUnitVectors(UP, new THREE.Vector3(s.n.x, s.n.y * y, s.n.z)); o.scale.set(0.0108, 0.007, 0.0108); });
        const c = new THREE.Color(); list.forEach((_, i) => m.setColorAt(i, c.setHSL(0.012 + 0.012 * rand(), 0.75, 0.42 + 0.16 * rand())));
        m.receiveShadow = true; group.add(m);
        return group;
      }
      paint(g, tint(name, female));
      const body = new THREE.Mesh(g, skin); body.castShadow = body.receiveShadow = true; group.add(body);

      // Hairs lean towards the tail or the foot.
      const leg = /coxa|femur|tibia|tarsus/.test(name), n = name === 'c_thorax' ? 520 : name === 'c_head' ? 150 : /abdomen/.test(name) ? 130 : /tarsus1|tibia|femur/.test(name) ? 70 : /tarsus|coxa/.test(name) ? 22 : 0;
      if (n) {
        const lean = leg ? new THREE.Vector3(0, 0, -1.3) : new THREE.Vector3(-1.2, 0, 0.1), size = leg ? 0.045 : /abdomen/.test(name) ? 0.085 : 0.06;
        const list = scatter(g, n, rand, (p, nn) => leg || nn.z > -0.35);
        group.add(instances(hair, hairMat, list, (o, s, i) => {
          const big = name === 'c_thorax' && i < 26 && s.at.z > 0.25;
          o.position.copy(s.at); o.quaternion.setFromUnitVectors(UP, s.n.clone().add(lean).normalize());
          o.scale.set(big ? 2 : 0.75, big ? 0.34 : size * (0.7 + 0.7 * rand()), big ? 2 : 0.75);
        }));
      }
      const f = name === 'c_head' ? 260 : name === 'c_thorax' ? 160 : /^.f_(tibia|tarsus|femur)/.test(name) ? 40 : 0;
      if (f) {
        const m = instances(grain, flourMat, scatter(g, f, rand), (o, s) => { o.position.copy(s.at).addScaledVector(s.n, 0.006); o.rotation.set(rand() * 6, rand() * 6, 0); o.scale.setScalar(0.008 + 0.014 * rand()); });
        m.userData.max = f; m.count = 0; this.flour.push(m); group.add(m);
      }
      return group;
    };

    for (const b of meta.bodies) add(b.name, this);
    this.rest = {};
    for (const p of meta.parts) for (const name of p.name[0] === 'l' ? [p.name, 'r' + p.name.slice(1)] : [p.name]) {
      const s = name[0] === 'r' ? -1 : 1, on = p.on[0] === 'l' && s < 0 ? 'r' + p.on.slice(1) : p.on, g = add(name, this.groups[on]);
      g.position.set(p.pos[0], p.pos[1] * s, p.pos[2]);
      g.quaternion.set(p.quat[1] * s, p.quat[2], p.quat[3] * s, p.quat[0]);
      this.rest[name] = g.quaternion.clone();
    }
    if (female) for (const n of ['c_abdomen3']) this.groups[n].scale.setScalar(1.1);
    // While the wings beat, five faint copies of each wing spread over the stroke stand in for the blur.
    this.blur = ['l_wing', 'r_wing'].map((n) => {
      const w = this.groups[n].children[0], m = wingMat.clone(); m.opacity = 0.3;
      return [0, 1, 2, 3, 4].map(() => { const g = new THREE.Group(), c = new THREE.Mesh(w.geometry, m); c.renderOrder = 2; g.add(c); g.position.copy(this.groups[n].position); g.visible = false; this.groups.c_thorax.add(g); return g; });
    });
  }

  // Blend two recorded poses and set the parts that hang from the thorax.
  set(a, b, t, at, s, time) {
    const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
    for (const body of this.meta.bodies) {
      const g = this.groups[body.name];
      g.position.set(a[at] + (b[at] - a[at]) * t, a[at + 1] + (b[at + 1] - a[at + 1]) * t, a[at + 2] + (b[at + 2] - a[at + 2]) * t);
      q0.set(a[at + 4], a[at + 5], a[at + 6], a[at + 3]); q1.set(b[at + 4], b[at + 5], b[at + 6], b[at + 3]);
      g.quaternion.slerpQuaternions(q0, q1, t);
      at += 7;
    }
    const turn = (name, x, y, z) => this.groups[name].quaternion.copy(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).multiply(this.rest[name]));
    const [hy, hp, hr] = s.head;
    turn('c_head', hr, hp, hy);
    // The proboscis is scanned folded like a Z under the head; drinking unfolds it straight down.
    turn('c_rostrum', 0, -1.15 * s.proboscis, 0);
    turn('c_haustellum', 0, s.proboscis * (2.45 + 0.07 * Math.sin(time * 40)), 0);
    for (const [k, side] of [['l', 1], ['r', -1]]) {
      const sway = 0.05 * Math.sin(time * 5.3 + side) + 0.03 * Math.sin(time * 13.7 + 2 * side);
      turn(k + '_pedicel', sway * side, sway, 0);
    }
    const breathe = 0.018 * Math.sin(time * 9) + (s.flying ? 0.1 : 0);
    for (const n of [12, 3, 4, 5]) turn('c_abdomen' + n, 0, breathe, 0);
    const z = new THREE.Vector3(0, 0, 1), span = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
    ['l_wing', 'r_wing'].forEach((n, i) => {
      const side = i ? -1 : 1, g = this.groups[n], out = s.wings[i];
      const pose = (group, angle, twist, lift) => group.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lift * side).multiply(q.setFromAxisAngle(z, -side * angle)).multiply(this.rest[n]).multiply(q.setFromAxisAngle(span, twist * side));
      g.visible = !s.flying;
      if (!s.flying) pose(g, out * 1.35, out * 0.16 * Math.sin(time * 900), 0.06 * out); // the singing wing hums at about 150 Hz
      this.blur[i].forEach((c, k) => { c.visible = s.flying; if (s.flying) { const p = time * 60 + k * 1.257, st = Math.sin(p); pose(c, 1.5 + 1.1 * st, 0.8 * Math.cos(p), 0.15 + 0.1 * Math.sin(2 * p)); } });
      turn((i ? 'r' : 'l') + '_haltere', s.flying ? 0.6 * Math.sin(time * 60 + 3.1) : 0, 0, 0);
    });
    for (const m of this.flour) m.count = Math.round(m.userData.max * Math.min(1, s.dust * 1.4));
  }
}
