// The table: a checked tea towel seen thread by thread, juice, a slice of banana, spilled flour and a blueberry.
import * as THREE from 'three';

const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

// One repeat of plain weave, 8 by 8 threads. R: height, G: which thread set is on top, BA: slope of the surface.
function weave() {
  const N = 512, n = 8, s = N / n, h = new Float32Array(N * N), top = new Uint8Array(N * N), rand = random(5), wob = Array.from({ length: 16 }, () => rand() * 0.16 - 0.08);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = Math.floor(x / s), j = Math.floor(y / s), u = (x / s) % 1 - 0.5 + wob[i], v = (y / s) % 1 - 0.5 + wob[8 + j], warp = (i + j) % 2 === 0;
    const [a, l] = warp ? [u, v] : [v, u]; // across and along the upper thread
    const round = Math.cos(Math.min(1, Math.abs(a) / 0.49) * Math.PI / 2) ** 0.7, over = Math.cos(l * Math.PI * 0.9), k = warp ? i : 8 + j;
    const twist = Math.abs(Math.sin((l * 1.5 + a * 1.1 + k * 0.37) * Math.PI * 2)) ** 0.6, fibre = 0.16 * twist + 0.07 * Math.sin((a * 17 - l * 5 + k) * 6.28) + 0.05 * rand(); // twisted yarn
    const under = Math.cos(Math.min(1, Math.abs(l) / 0.49) * Math.PI / 2) * 0.22, z = round * over * (0.8 + fibre);
    h[y * N + x] = Math.max(z, under); top[y * N + x] = (z > under) === warp ? 255 : 0;
  }
  const d = new Uint8Array(N * N * 4), at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4;
    d[k] = 255 * Math.min(1, at(x, y)); d[k + 1] = top[y * N + x];
    d[k + 2] = 128 + 127 * Math.max(-1, Math.min(1, (at(x + 1, y) - at(x - 1, y)) * 5)); d[k + 3] = 128 + 127 * Math.max(-1, Math.min(1, (at(x, y + 1) - at(x, y - 1)) * 5));
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}

function towel(scene, uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, transparent: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xy;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vP; uniform sampler2D tWeave; uniform vec3 uFocus; uniform vec4 uJuice, uFlour;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { return .5 * noise(p) + .25 * noise(p * 2.03) + .125 * noise(p * 4.1) + .0625 * noise(p * 8.3); }
        float stripe(float x, float soft) { float k = abs(fract(x / 26.) - .5) * 26.; float wide = 1. - smoothstep(6.2 - soft, 6.2 + soft, k), line = smoothstep(9.2 - soft, 9.2 + soft, k) * (1. - smoothstep(10. - soft, 10. + soft, k)); return clamp(wide + line, 0., 1.); }
        vec4 cloth; float wet, powder;`)
      .replace('#include <map_fragment>', `
        float away = length(vViewPosition) - uFocus.x, blur = clamp(abs(away) * uFocus.y, 0., 6.); // out of focus: read a blurrier copy
        float edge = length(vP - uJuice.xy) + 1.6 * (fbm(vP * .45) - .45), pool = 1. - smoothstep(uJuice.z - .9, uJuice.z + .2, length(vP - uJuice.xy));
        vec2 P = vP + .16 * (vec2(noise(vP * 1.3), noise(vP * 1.3 + 40.)) - .5) + .09 * pool * (vec2(noise(vP * 3.), noise(vP * 3. + 9.)) - .5); // no weave is perfectly even
        blur += 2.2 * pool;
        cloth = texture2D(tWeave, P / 2.2, blur);
        float soft = .12 + blur * .5, T = .275, tx = floor(P.x / T) * T, ty = floor(P.y / T) * T;
        vec3 white = vec3(.74, .72, .66), blue = vec3(.022, .065, .20);
        vec3 warp = mix(white, blue, stripe(tx, soft)) * (.88 + .2 * hash(vec2(tx, 1.))), weft = mix(white, blue, stripe(ty, soft)) * (.88 + .2 * hash(vec2(ty, 2.)));
        diffuseColor.rgb = mix(weft, warp, cloth.g) * mix(1., .30 + .95 * cloth.r, clamp(1.35 - blur * .3, .3, 1.)) * (.9 + .2 * noise(vP * 1.7));
        wet = 1. - smoothstep(uJuice.z + .6, uJuice.z + 2.4, edge);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.66, .42, .17), wet) * mix(vec3(1.), vec3(1.15, .78, .30), pool);
        float fd = length(vP - uFlour.xy) / uFlour.z;
        powder = smoothstep(.30, .62, (1.25 - fd) * .62 + (fbm(vP * .9) - .45) * .9 - .1 * cloth.r + .12 * noise(vP * 9.));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .91, .86) * (.85 + .2 * noise(vP * 14.)), powder * .96);
        diffuseColor.a = 1. - smoothstep(70., 170., length(vViewPosition)); // the far end melts into the room`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .55, wet * (1. - powder));')
      .replace('#include <normal_fragment_maps>', `vec2 slope = (cloth.ba - .5) * 2. * clamp(1.3 - blur * .35, 0., 1.) * mix(1., .25, powder); slope += (vec2(noise(vP * 9. + 3.), noise(vP * 9. + 11.)) - .5) * .7 * powder;
        normal = normalize(normal + (viewMatrix * vec4(-slope * 1.15, 0., 0.)).xyz);`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), m); mesh.receiveShadow = true; mesh.position.z = -0.02; mesh.renderOrder = -1; scene.add(mesh);
}

function banana({ x, y, r }) {
  const g = new THREE.Group(), [c, k] = canvas(1024, 1024), rand = random(11);
  k.fillStyle = '#f3e3b0'; k.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 2600; i++) { const a = rand() * 6.283, d = 120 + rand() * 380; k.strokeStyle = `rgba(${rand() < 0.5 ? '255,248,214' : '214,186,112'},.16)`; k.lineWidth = 2 + rand() * 3; k.beginPath(); k.moveTo(512 + Math.cos(a) * d, 512 + Math.sin(a) * d); k.lineTo(512 + Math.cos(a) * (d + 60), 512 + Math.sin(a) * (d + 60)); k.stroke(); }
  for (let s = 0; s < 3; s++) { const a = s * 2.094 + 0.4; k.save(); k.translate(512, 512); k.rotate(a); k.fillStyle = 'rgba(206,170,96,.5)'; k.beginPath(); k.ellipse(90, 0, 130, 46, 0, 0, 7); k.fill(); for (let i = 0; i < 5; i++) for (const q of [-1, 1]) { k.fillStyle = '#4b3520'; k.beginPath(); k.ellipse(50 + i * 32, q * (12 + 6 * rand()), 9, 5, 0.3 * q, 0, 7); k.fill(); } k.restore(); }
  k.strokeStyle = 'rgba(196,160,84,.55)'; k.lineWidth = 5; k.beginPath(); k.arc(512, 512, 330, 0, 7); k.stroke();
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const pts = []; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; pts.push(new THREE.Vector2(r - 0.7 + 0.7 * Math.cos(a), 5.3 + 0.7 * Math.sin(a))); }
  const flesh = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.55, r - 0.55, 6, 72), new THREE.MeshPhysicalMaterial({ map, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3, sheen: 0.5, sheenColor: new THREE.Color('#fff0c0') }));
  flesh.rotation.x = Math.PI / 2; flesh.position.z = 3;
  const peel = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(r, 0), ...pts, new THREE.Vector2(r - 0.9, 5.9)], 72), new THREE.MeshPhysicalMaterial({ color: '#d9a51c', roughness: 0.5, clearcoat: 0.3, side: THREE.DoubleSide }));
  peel.rotation.x = Math.PI / 2;
  g.add(flesh, peel); g.position.set(x, y, 0); g.rotation.z = 0.7; g.scale.y = 0.93;
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  return g;
}

function juice({ x, y, r }) { // a low dome with an uneven rim
  const g = new THREE.CircleGeometry(r, 96, 0, Math.PI * 2), rings = 14, seg = 96, pos = [], idx = [], rand = random(3), w = [rand(), rand(), rand(), rand()].map((v) => v * 6);
  for (let i = 0; i <= rings; i++) for (let j = 0; j < seg; j++) {
    const a = (j / seg) * Math.PI * 2, t = i / rings, R = r * (1 + 0.07 * Math.sin(2 * a + w[0]) + 0.05 * Math.sin(3 * a + w[1]) + 0.03 * Math.sin(5 * a + w[2])) * t;
    pos.push(Math.cos(a) * R, Math.sin(a) * R, 0.2 * Math.pow(1 - t ** 5, 0.6) + 0.012 * Math.sin(a * 3 + t * 9) * (1 - t));
    if (i < rings) { const p = i * seg + j, q = i * seg + ((j + 1) % seg); idx.push(p, p + seg, q, q, p + seg, q + seg); }
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: '#8a4a05', roughness: 0.02, transparent: true, opacity: 0.4, clearcoat: 1, clearcoatRoughness: 0.01, envMapIntensity: 2.6, depthWrite: false }));
  m.position.set(x, y, 0.0); m.receiveShadow = true; m.renderOrder = 1;
  return m;
}

function blueberry(r) {
  const g = new THREE.SphereGeometry(r, 96, 64), p = g.attributes.position, v = new THREE.Vector3(), col = [], a = new THREE.Color('#1b2348'), b = new THREE.Color('#7d8fc4'), rand = random(8);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const up = v.y / r, ang = Math.atan2(v.z, v.x);
    let s = 1 - 0.05 * Math.abs(up) ** 3;
    if (up > 0.86) s -= 0.13 * Math.min(1, (up - 0.86) / 0.08) - 0.16 * Math.exp(-(((up - 0.885) / 0.018) ** 2)) * (0.55 + 0.45 * Math.cos(5 * ang)); // the crown
    v.multiplyScalar(s); p.setXYZ(i, v.x, v.y, v.z);
    const bloom = 0.35 + 0.3 * Math.sin(ang * 2 + up * 5) * Math.cos(up * 7 + 1) + 0.12 * rand();
    a.clone().lerp(b, Math.max(0.05, Math.min(0.85, bloom))).toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.6, sheenColor: new THREE.Color('#9fb2ee') })); m.castShadow = true;
  return m;
}

export function buildTable(scene, S) {
  const uniforms = { tWeave: { value: weave() }, uFocus: { value: new THREE.Vector3(10, 0.1, 0) }, uJuice: { value: new THREE.Vector4(S.juice.x, S.juice.y, S.juice.r, 0) }, uFlour: { value: new THREE.Vector4(S.flour.x, S.flour.y, S.flour.r, 0) } };
  towel(scene, uniforms); scene.add(banana(S.fruit), juice(S.juice));
  const rand = random(21), n = 2600, grains = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#fbf8f0', roughness: 1 }), n), o = new THREE.Object3D();
  for (let i = 0; i < n; i++) { const a = rand() * 6.283, d = S.flour.r * 1.35 * Math.pow(rand(), 0.62), s = 0.025 + 0.1 * rand() ** 4; o.position.set(S.flour.x + Math.cos(a) * d, S.flour.y + Math.sin(a) * d, s * 0.5); o.rotation.set(rand() * 6, rand() * 6, 0); o.scale.set(s, s * (0.6 + 0.5 * rand()), s * 0.7); o.updateMatrix(); grains.setMatrixAt(i, o.matrix); }
  grains.castShadow = grains.receiveShadow = true; scene.add(grains);
  const berry = blueberry(S.berry); berry.visible = false; scene.add(berry);
  return { berry, focus: uniforms.uFocus.value };
}
