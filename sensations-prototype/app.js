const $ = id => document.getElementById(id);
const fail = text => { $('msg').textContent = text; $('rate').textContent = ''; };

let THREE, OrbitControls, BODY;
try {
  [THREE, { OrbitControls }, { default: BODY }] = await Promise.all([
    import('three'), import('three/addons/controls/OrbitControls.js'), import('./body.js')]);
} catch (e) { fail('The 3D library could not load. Check the connection and reload.'); throw e; }

// ---------- State: what each sensation is set to ----------
// The colours, movements and starting values are first guesses, to be tuned by feel.
const KINDS = [
  { id: 'forehead', name: 'Forehead', color: '#ff7f6b', on: true, amount: 70, speed: 0, rate: .45 },
  { id: 'spine',    name: 'Spine',    color: '#ffc46b', on: true, amount: 70, speed: 1, rate: .28 },
  { id: 'heart',    name: 'Heart',    color: '#6fe3a1', on: true, amount: 70, speed: 1, rate: .12 },
  { id: 'crown',    name: 'Crown',    color: '#c9a8ff', on: true, amount: 70, speed: 1, rate: .30 },
];
const KEY = 'body-sensations-1';
let selected = 'spine', wasPoint = false;   // selected is one of KINDS, or 'point'
try {
  const s = JSON.parse(localStorage.getItem(KEY));
  if (s) { selected = KINDS.some(k => k.id === s.selected) ? s.selected : selected; wasPoint = s.selected === 'point';
    for (const k of KINDS) if (s[k.id]) ({ on: k.on, amount: k.amount, speed: k.speed } = s[k.id]); }
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ selected,
  ...Object.fromEntries(KINDS.map(k => [k.id, { on: k.on, amount: k.amount, speed: k.speed }])) })); } catch {} };
const kind = Object.fromEntries(KINDS.map(k => [k.id, k]));
for (const k of KINDS) { k.level = k.on ? k.amount / 100 : 0; k.phase = .62; }
// The point placed by touch: a triangle of the skin and where in it (three weights that add up to 1).
// Both poses share the same triangles, so this is the same spot of the body in each of them.
const PRESSURE = '#7cc8ff';
let spot = null;
// Size 1 is about 8 cm across. The slider grows it by a steady ratio, from a fingertip to a hand's length.
const SIZE = { min: .4, max: 3 }, STRENGTH = { min: 10, max: 100, normal: 70 };
const sizeAt = t => SIZE.min * (SIZE.max / SIZE.min) ** (t / 100), sizeSlider = size => Math.log(size / SIZE.min) / Math.log(SIZE.max / SIZE.min) * 100;
const brightness = strength => .2 + .008 * strength;   // the weakest point is still easy to find
const feel = { size: 1, strength: STRENGTH.normal };
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Scene ----------
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); }
catch (e) { fail('This browser could not start 3D graphics.'); throw e; }
renderer.setClearColor('#0b1312');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, .05, 30);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: .08, minDistance: .4, maxDistance: 7, rotateSpeed: .8 });

const vec = hex => { const n = parseInt(hex.slice(1), 16); return new THREE.Vector3(n >> 16, n >> 8 & 255, n & 255).divideScalar(255); };
const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const inside = { ...glow, depthTest: false };   // drawn through the skin

// ---------- Body ----------
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
// Each pose is its own set of positions for the same skin, made from the skeleton by build_body.py.
const skinOf = pose => { const q = new Uint16Array(bytes(pose.positions)), p = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) p[i] = pose.lo[i % 3] + q[i] * pose.step[i % 3];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(triangles); g.computeVertexNormals(); return g; };
const triangles = new THREE.BufferAttribute(new Uint16Array(bytes(BODY.triangles)), 1);
const skins = { stand: skinOf(BODY.poses.stand), sit: skinOf(BODY.poses.sit) };
const body = skins.stand, P = body.attributes.position.array, N = body.attributes.normal.array;
let H = 0; for (let i = 1; i < P.length; i += 3) H = Math.max(H, P[i]);

// Places on the body, measured from the mesh so that another body would still work.
const surface = (y, side) => { let z = -9; for (let i = 0; i < P.length; i += 3)
  if (Math.abs(P[i + 1] - y) < .012 && Math.abs(P[i]) < .02) z = Math.max(z, side * P[i + 2]); return side * z; };
const at = (y, z) => new THREE.Vector3(0, y, z);
const foreheadAt = at(H * .955, surface(H * .955, 1));
const heartAt = at(H * .735, surface(H * .735, 1));
const crownAt = at(H, .045);
const spine = new THREE.CatmullRomCurve3([.525, .56, .60, .64, .68, .72, .76, .80, .84, .875].map(f =>
  at(f * H, f > .85 ? .012 : surface(f * H, -1) + .034)).concat(at(H * .92, .03), at(H * .985, .045)));
const spineTable = spine.getSpacedPoints(60);
const along = new Float32Array(P.length / 3 * 2);
for (let i = 0; i < P.length / 3; i++) {
  let best = 9, s = 0;
  for (let j = 0; j <= 60; j++) { const p = spineTable[j], d = Math.hypot(P[i * 3] - p.x, P[i * 3 + 1] - p.y, P[i * 3 + 2] - p.z); best = Math.min(best, d);
    if (j && P[i * 3 + 1] > spineTable[j - 1].y) s = Math.min(1, (j - 1 + (P[i * 3 + 1] - spineTable[j - 1].y) / (p.y - spineTable[j - 1].y)) / 60); }
  along[i * 2] = s; along[i * 2 + 1] = Math.exp(-((best / .085) ** 2));
}
// Measured once on the standing body and carried by the skin, so it follows every pose.
for (const g of Object.values(skins)) g.setAttribute('along', new THREE.BufferAttribute(along, 2));

const U = { lift: { value: 0 }, show: { value: 1 }, level: { value: new THREE.Vector4() }, phase: { value: new THREE.Vector4() }, scale: { value: 1 },
  spotAt: { value: new THREE.Vector3() }, spotOut: { value: new THREE.Vector3(0, 0, 1) }, spotLevel: { value: 0 }, spotSize: { value: 1 }, cT: { value: vec(PRESSURE) },
  cF: { value: vec(kind.forehead.color) }, cS: { value: vec(kind.spine.color) }, cH: { value: vec(kind.heart.color) }, cC: { value: vec(kind.crown.color) },
  pF: { value: foreheadAt }, pH: { value: heartAt }, pC: { value: crownAt } };

const COMMON = `
uniform vec4 level, phase; uniform vec3 cF, cS, cH, cC, pF, pH, pC; uniform float scale, lift, show; uniform vec3 spotAt, spotOut, cT; uniform float spotLevel, spotSize;
// a wave with a clear front that climbs from 0 to 1 and leaves a fading trail below it
float rise(float s){ float k = fract(phase.y - s * .9); return exp(-k * 3.4) * smoothstep(0., .05, k) * 1.2; }
// near is the distance to the point along the skin; the point only reaches skin this close to it
float spotReach(float near){ return 1. - smoothstep(.06, .11, near / spotSize); }
// the same wave, with a soft front, for light that reaches the skin
float softRise(float s){ float k = fract(phase.y - s * .9); return exp(-k * 3.4) * smoothstep(0., .22, k) * 1.5; }
`;
const PRESS = `
vec3 press(vec3 p, float reach){ float d = distance(p - vec3(0., lift, 0.), pF) / .034, t = distance(p, spotAt) / (.022 * spotSize);
  return p - vec3(0., 0., 1.) * exp(-d * d) * .011 * level.x * (1. + .35 * sin(phase.x * 6.283))
    - spotOut * exp(-t * t) * .006 * sqrt(spotSize) * spotLevel * spotReach(reach); }`;
const mat = (vertexShader, fragmentShader, options, uniforms = {}) => new THREE.ShaderMaterial({
  uniforms: { ...U, ...uniforms }, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + fragmentShader, ...options });

const skinV = `${PRESS} attribute vec2 along; attribute float near; varying vec3 vN, vE, vP, vQ; varying vec2 vA; varying float vR;
void main(){ vP = position - vec3(0., lift, 0.); vQ = position; vR = near; vA = along; vN = normalize(normalMatrix * normal);
  vec4 e = modelViewMatrix * vec4(press(position, near), 1.); vE = -e.xyz; gl_Position = projectionMatrix * e; }`;
const skinF = `uniform float back; varying vec3 vN, vE, vP, vQ; varying vec2 vA; varying float vR;
void main(){
  float f = abs(dot(normalize(vN), normalize(vE)));
  float rim = pow(1. - f, 2.4);
  vec3 c = vec3(.70, .90, .88) * mix(.12 + .86 * rim, .03 + .16 * rim, back);
  // forehead: a dense, still weight with tight rings around it
  float d = distance(vP, pF);
  float beat = 1. + .3 * sin(phase.x * 6.283);
  float rings = .55 + .45 * cos(d * 420. + phase.x * 6.283);
  c += cF * level.x * (1.25 * beat * exp(-d * d / .00042) + .55 * rings * exp(-d * d / .0021));
  // the point placed by touch: the same still weight, smaller
  d = distance(vQ, spotAt) / spotSize;
  rings = .55 + .45 * cos(d * 620. + 3.9);
  c += cT * spotLevel * spotReach(vR) * (1.35 * exp(-d * d / .00022) + .6 * rings * exp(-d * d / .0010));
  // spine: light from inside reaching the skin
  c += cS * level.y * vA.y * (.14 + .8 * softRise(vA.x));
  // heart: soft waves moving outwards over the chest
  d = distance(vP, pH);
  float open = .5 - .5 * cos(phase.z * 6.283);
  float wave = pow(.5 + .5 * cos(d * 62. - phase.z * 25.13), 3.);
  c += cH * level.z * (.38 * exp(-d * d / .0045) + (.15 + .4 * open) * wave * exp(-d * d / .022));
  // crown: a glowing cap
  float cap = (1. - smoothstep(.0, .085, distance(vP, pC) * .8));
  c += cC * level.w * cap * (.5 + .18 * sin(phase.w * 6.283));
  gl_FragColor = vec4(c * show, 1.); }`;
const figure = new THREE.Group(), torso = new THREE.Group(); scene.add(figure); figure.add(torso);
const layer = (geo, material, order, Type = THREE.Mesh) => { const m = new Type(geo, material); m.renderOrder = order; m.frustumCulled = false; torso.add(m); return m; };
const bodies = [], skin = (material, order) => { const m = layer(body, material, order); figure.add(m); bodies.push(m); };
skin(mat(skinV, skinF, { ...glow, side: THREE.BackSide }, { back: { value: 1 } }), 0);
skin(mat(skinV, 'void main(){ gl_FragColor = vec4(0.); }', { colorWrite: false }), 1);
skin(mat(skinV, skinF, { ...glow }, { back: { value: 0 } }), 2);

// ---------- Forehead: rings pressing in towards the skin ----------
const ringGeo = new THREE.PlaneGeometry(.17, .17);
const parts = { forehead: [], spine: [], heart: [], crown: [] };
const slope = new THREE.Euler(-.2, 0, 0);
const pressRings = (color, level, phase) => [0, 1, 2].map(i =>
  layer(ringGeo, mat(`uniform float i; varying vec2 u; varying float k;
    void main(){ u = uv * 2. - 1.; k = fract(i / 3. + .12 - ${phase});
      vec3 p = position * (.32 + .68 * k); p.z += .008 + .075 * k; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    `varying vec2 u; varying float k; void main(){ float r = length(u);
      float a = (1. - smoothstep(.0, .10, abs(r - .78))) + .25 * (1. - smoothstep(.3, .78, r)) * step(k, .3);
      gl_FragColor = vec4(${color} * a * ${level} * (1. - k) * smoothstep(0., .08, k), 1.); }`,
    { ...glow, side: THREE.DoubleSide }, { i: { value: i } }), 4));
for (const m of pressRings('cF', 'level.x', 'phase.x')) { m.position.copy(foreheadAt); m.rotation.copy(slope); parts.forehead.push(m); }

// ---------- Spine: a column of light and rising sparks ----------
const tubeV = `varying float s; varying vec3 vN, vE; void main(){ s = uv.x; vN = normalize(normalMatrix * normal);
  vec4 e = modelViewMatrix * vec4(position, 1.); vE = -e.xyz; gl_Position = projectionMatrix * e; }`;
for (const [radius, power, gain] of [[.0075, 1., 1.1], [.030, 2.2, .42]])
  parts.spine.push(layer(new THREE.TubeGeometry(spine, 90, radius, 10), mat(tubeV,
    `varying float s; varying vec3 vN, vE; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vE))), ${power.toFixed(1)});
      float ends = smoothstep(0., .03, s) * (1. - smoothstep(.93, 1., s));
      gl_FragColor = vec4(mix(cS, vec3(1.), .45 * rise(s)) * f * ends * level.y * ${gain.toFixed(2)} * (.18 + .95 * rise(s)), 1.); }`, inside), 5));

const random = (seed => () => (seed = seed * 16807 % 2147483647) / 2147483647)(7);
const DOT = `float dot_(){ float r = length(gl_PointCoord - .5) * 2.; return pow(max(0., 1. - r), 1.8); }`;
const points = (n, fill) => { const a = new Float32Array(n * 3), b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) fill(i, a, b);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('extra', new THREE.BufferAttribute(b, 3)); return g; };

// The curve is handed to the shader as 16 points, so the sparks cost the processor nothing.
const path = { value: spine.getSpacedPoints(15) };
parts.spine.push(layer(points(110, (i, a, b) => { b[i * 3] = random(); b[i * 3 + 1] = random() * 6.283; b[i * 3 + 2] = random(); }),
  mat(`uniform vec3 path[16]; attribute vec3 extra; varying float a;
    void main(){ float s = fract(extra.x + phase.y * (.7 + .5 * extra.z)), x = s * 14.999; int i = int(x);
      vec3 p = mix(path[i], path[i + 1], fract(x)); float t = extra.y + s * 11.;
      p.xz += vec2(cos(t), sin(t)) * (.010 + .026 * extra.z);
      a = sin(s * 3.1416) * (.35 + rise(s)); vec4 e = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = scale * (.007 + .009 * extra.z) / -e.z; gl_Position = projectionMatrix * e; }`,
    `${DOT} varying float a; void main(){ gl_FragColor = vec4(mix(cS, vec3(1.), .4) * dot_() * a * level.y * .85, 1.); }`, inside, { path }), 6, THREE.Points));

// ---------- Heart: petals that open out of the chest ----------
{
  const pos = [], ring = [], index = [], A = 12, B = 4;
  for (const [count, inner] of [[8, 0], [6, 1]]) for (let n = 0; n < count; n++) {
    const base = pos.length / 3;
    for (let u = 0; u <= A; u++) for (let v = 0; v <= B; v++) { pos.push(u / A, v / B * 2 - 1, 0); ring.push((n + .5 * inner) / count * 6.283, inner); }
    for (let u = 0; u < A; u++) for (let v = 0; v < B; v++) { const k = base + u * (B + 1) + v; index.push(k, k + 1, k + B + 1, k + 1, k + B + 2, k + B + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 2));
  const m = layer(g, mat(`attribute vec2 ring; varying vec2 uvp; varying float inner;
    void main(){ float u = position.x, v = position.y; uvp = position.xy; inner = ring.y;
      float open = smoothstep(.0, .75, .5 - .5 * cos(phase.z * 6.283));
      float bend = mix(.10, mix(1.15, .72, ring.y), open) * (.55 + .65 * u);
      float len = mix(.135, .095, ring.y) * (.7 + .45 * level.z) * mix(.62, 1., open);
      float width = mix(.034, .024, ring.y) * mix(.5, 1., open) * pow(sin(3.1416 * pow(u * .97 + .015, .75)), .8);
      vec3 p = vec3(len * u * sin(bend), v * width, len * u * cos(bend) + .012 * v * v * u);
      float c = cos(ring.x), s = sin(ring.x);
      p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z - .008);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    `varying vec2 uvp; varying float inner; void main(){ float e = abs(uvp.y);
      float a = .11 + .48 * smoothstep(.62, .98, e) + .22 * (1. - smoothstep(.0, .12, e)); a *= mix(1., .55, uvp.x) * smoothstep(.0, .35, uvp.x);
      gl_FragColor = vec4(mix(cH, vec3(1., 1., .92), .18 + .3 * inner) * a * level.z, 1.); }`, { ...inside, side: THREE.DoubleSide }), 7);
  m.position.copy(heartAt); parts.heart.push(m);
}

// ---------- Crown: fine sparks lifting off the scalp ----------
{
  const scalp = []; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > H - .055 && N[i + 1] > .45) scalp.push(i);
  parts.crown.push(layer(points(170, (i, a, b) => { const k = scalp[Math.floor(random() * scalp.length)];
    for (let j = 0; j < 3; j++) a[i * 3 + j] = P[k + j] + (random() - .5) * .012;
    b[i * 3] = random(); b[i * 3 + 1] = random(); b[i * 3 + 2] = random(); }),
    mat(`attribute vec3 extra; varying float a;
      void main(){ float s = fract(extra.x + phase.w * (.6 + .6 * extra.y));
        vec3 out_ = position - vec3(0., pC.y - .09, pC.z); vec3 p = position + normalize(out_ * vec3(.6, 1.6, .6)) * s * s * (.05 + .13 * extra.z);
        a = smoothstep(0., .12, s) * (1. - s) * (.55 + .45 * sin(40. * s + extra.y * 6.283));
        vec4 e = modelViewMatrix * vec4(p, 1.); gl_PointSize = scale * (.006 + .008 * extra.z) / -e.z; gl_Position = projectionMatrix * e; }`,
      `${DOT} varying float a; void main(){ gl_FragColor = vec4(mix(cC, vec3(1.), .45) * dot_() * a * level.w * 1.5, 1.); }`, glow), 6, THREE.Points));
}

// ---------- Soft halos, and a pool of light on the floor ----------
const disc = (size, strength, color, level, options) => layer(new THREE.PlaneGeometry(size, size), mat(`varying vec2 u; void main(){ u = uv * 2. - 1.;
      vec4 e = modelViewMatrix * vec4(0., 0., 0., 1.); e.xy += position.xy * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * e; }`,
    `uniform vec3 tint; varying vec2 u; void main(){ float a = max(0., 1. - length(u)); gl_FragColor = vec4(tint * a * a * ${strength.toFixed(2)} * ${level}, 1.); }`,
    options, { tint: { value: vec(color) } }), 3);
const halo = (id, at, size, strength, axis, options = inside) => {
  const m = disc(size, strength, kind[id].color, `level.${axis}`, options);
  m.position.copy(at); parts[id].push(m);
};
halo('forehead', foreheadAt, .20, .30, 'x', glow);
halo('heart', heartAt, .50, .42, 'z');
halo('crown', at(H + .01, .045), .44, .40, 'w');
const floor = layer(new THREE.PlaneGeometry(1.5, 1.5), mat('varying vec2 u; void main(){ u = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  'varying vec2 u; void main(){ float a = max(0., 1. - length(u)); gl_FragColor = vec4(vec3(.42, .62, .58) * a * a * .42, 1.); }', { ...glow, side: THREE.DoubleSide }), -1);
figure.add(floor); floor.rotation.x = -Math.PI / 2;

// ---------- The point placed by touch ----------
const spotRings = new THREE.Group(); figure.add(spotRings); spotRings.visible = false;
spotRings.add(...pressRings('cT', 'spotLevel', '.62'));
// Seen through the body too, so that a point on the far side or on the edge of a hand is not lost.
const spotHalo = disc(.15, .5, PRESSURE, 'spotLevel', inside); figure.add(spotHalo);
// How far each part of the skin is from the point. Measured along the skin, so that a point on one finger
// or on a thigh does not light up the next finger or the hand resting there.
const near = new THREE.BufferAttribute(new Float32Array(P.length / 3), 1);
for (const g of Object.values(skins)) g.setAttribute('near', near);
const T = triangles.array;
const FAR = .12 * SIZE.max;   // the largest point reaches no further
let neighbours = null;
function measureNear() {
  if (!neighbours) { neighbours = Array.from({ length: near.count }, () => new Set());
    for (let i = 0; i < T.length; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; neighbours[a].add(b); neighbours[b].add(a); } }
  const corners = [0, 1, 2].map(j => T[spot.triangle * 3 + j]), p = [0, 1, 2].map(k => corners.reduce((t, v, j) => t + spot.weights[j] * P[v * 3 + k], 0));
  const gap = (v, x, y, z) => Math.hypot(P[v * 3] - x, P[v * 3 + 1] - y, P[v * 3 + 2] - z);
  const far = new Map(corners.map(v => [v, gap(v, ...p)])), queue = [...corners];
  for (const v of queue) { const d = far.get(v);
    for (const w of neighbours[v]) { const e = d + gap(w, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); if (e < FAR && e < (far.get(w) ?? 9)) { far.set(w, e); queue.push(w); } } }
  near.array.fill(FAR);
  for (const [v, d] of far) near.array[v] = d;
  near.needsUpdate = true;
}
// Finds the spot again on the skin of the pose being shown.
const corner = new THREE.Vector3(), OUT = new THREE.Vector3(0, 0, 1);
const onSkin = (which, name, to) => { to.set(0, 0, 0);
  for (let j = 0; j < 3; j++) to.addScaledVector(corner.fromBufferAttribute(skins[which].attributes[name], T[spot.triangle * 3 + j]), spot.weights[j]); return to; };
function followSkin() {
  if (!spot) return;
  spotRings.position.copy(onSkin(pose, 'position', U.spotAt.value)); spotHalo.position.copy(U.spotAt.value);
  spotRings.quaternion.setFromUnitVectors(OUT, onSkin(pose, 'normal', U.spotOut.value).normalize());
}
function resize() {
  U.spotSize.value = feel.size; spotHalo.scale.setScalar(feel.size);
  spotRings.scale.set(feel.size, feel.size, Math.sqrt(feel.size)).multiplyScalar(.6);   // large rings stay close to the skin
}
resize();
let spotOn = false, spotLevel = 0;
function place(next) { spot = next; spotOn = true; spotLevel = 0; measureNear(); followSkin(); }
function saveSpot() { try { spotOn ? localStorage.setItem(KEY + '-point', JSON.stringify({ ...spot, ...feel })) : localStorage.removeItem(KEY + '-point'); } catch {} }

// ---------- Camera ----------
const focus = { forehead: [foreheadAt, .85], spine: [at(H * .72, 0), 2.1], heart: [heartAt, 1.25], crown: [at(H * .985, .03), 1.0] };
const TOP = { stand: H, sit: H + BODY.poses.sit.lift };
let pose = 'stand', nextPose = 'stand';
try { if (localStorage.getItem(KEY + '-pose') === 'sit') nextPose = 'sit'; } catch {}
function wear(p) { pose = nextPose = p; for (const m of bodies) m.geometry = skins[p]; U.lift.value = torso.position.y = BODY.poses[p].lift; followSkin(); }
wear(nextPose);
try { const s = JSON.parse(localStorage.getItem(KEY + '-point'));
  if (s && Number.isInteger(s.triangle) && s.triangle >= 0 && s.triangle < T.length / 3 && s.weights?.length === 3 && s.weights.every(Number.isFinite)) {
    const within = (v, { min, max }, normal) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : normal;
    feel.size = within(s.size, SIZE, 1); feel.strength = within(s.strength, STRENGTH, STRENGTH.normal); resize();
    place({ triangle: s.triangle, weights: s.weights }); if (wasPoint) selected = 'point'; } } catch {}
let close = false, angle = .42, move = null;
const wholeDistance = () => { const t = Math.tan(camera.fov * Math.PI / 360); return nextPose === 'sit' ? Math.max(TOP.sit * .74 / t, .60 / t / camera.aspect) : Math.max(H * .60 / t, .40 / t / camera.aspect); };
function look(jump) {
  const own = close && selected === 'point';
  const [place, base] = own ? [onSkin(nextPose, 'position', new THREE.Vector3()), .9] : close ? focus[selected] : [at(nextPose === 'sit' ? TOP.sit * .56 : H * .545, 0), 0];
  const centre = place.clone(); if (close && !own) centre.y += BODY.poses[nextPose].lift;
  const distance = close ? base * Math.max(1, .75 / camera.aspect) : wholeDistance(), up = .06;
  const to = new THREE.Vector3(Math.sin(angle) * Math.cos(up), Math.sin(up), Math.cos(angle) * Math.cos(up)).multiplyScalar(distance);
  move = { target: centre.clone(), offset: new THREE.Spherical().setFromVector3(to) };
  if (jump) { controls.target.copy(centre); camera.position.copy(centre).add(to); controls.update(); move = null; }
}
controls.addEventListener('start', () => { move = null; });
const offset = new THREE.Vector3(), ball = new THREE.Spherical();
function glide(dt) {
  if (!move) return;
  const k = 1 - Math.exp(-dt * 6);
  ball.setFromVector3(offset.copy(camera.position).sub(controls.target));
  const turn = Math.atan2(Math.sin(move.offset.theta - ball.theta), Math.cos(move.offset.theta - ball.theta));
  const left = Math.abs(turn) + Math.abs(move.offset.radius - ball.radius) + controls.target.distanceTo(move.target);
  ball.theta += turn * k; ball.phi += (move.offset.phi - ball.phi) * k; ball.radius += (move.offset.radius - ball.radius) * k;
  controls.target.lerp(move.target, k); camera.position.setFromSpherical(ball).add(controls.target);
  if (left < .003) move = null;
}

// ---------- Size and sharpness ----------
let sharp = Math.min(devicePixelRatio || 1, 2);
function size() {
  const { clientWidth: w, clientHeight: h } = $('view').parentElement; if (!w || !h) return;
  renderer.setPixelRatio(sharp); renderer.setSize(w, h, false);
  const whole = camera.aspect; camera.aspect = w / h; camera.updateProjectionMatrix();
  U.scale.value = h * sharp / Math.tan(camera.fov * Math.PI / 360) / 1.0;
  if (Math.abs(whole - camera.aspect) > .001 && !close) look(true);
}
const watch = new ResizeObserver(size); watch.observe($('view').parentElement);

// ---------- Controls ----------
$('list').innerHTML = KINDS.map(k => `<div class="row" data-id="${k.id}" style="--k:${k.color}"><button class="name" id="pick-${k.id}">${k.name}</button><button class="sw" id="on-${k.id}" role="switch" aria-label="${k.name}"><i></i></button></div>`).join('');
function paint() {
  for (const row of document.querySelectorAll('.row')) { const k = kind[row.dataset.id];
    row.classList.toggle('sel', k.id === selected); row.children[0].setAttribute('aria-pressed', k.id === selected); row.children[1].setAttribute('aria-checked', k.on); }
  const own = selected === 'point', k = kind[selected];
  paintPoint(own);
  $('of-kind').hidden = own; $('of-point').hidden = !own;
  document.documentElement.style.setProperty('--c', own ? PRESSURE : k.color);
  $('pose').textContent = nextPose === 'sit' ? 'Stand' : 'Sit'; $('v-close').textContent = close ? 'Whole' : 'Closer'; $('play').textContent = playing ? 'Pause' : 'Play';
  if (own) return;
  $('l-amount').textContent = `${k.name} intensity`; $('l-speed').textContent = `${k.name} speed`;
  $('amount').value = k.amount; $('speed').value = k.speed;
  $('amount').style.setProperty('--p', `${k.amount}%`); $('speed').style.setProperty('--p', `${k.speed / 3 * 100}%`);
  $('o-amount').textContent = `${k.amount}%`; $('o-speed').textContent = k.speed ? `${(+k.speed).toFixed(1)}×` : 'Still';
  $('speed').setAttribute('aria-valuetext', $('o-speed').textContent);
}
$('list').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  const k = kind[b.parentElement.dataset.id]; const changed = selected !== k.id; selected = k.id;
  if (b.classList.contains('sw')) k.on = !k.on;
  if (close && changed) look(); paint(); save(); });
$('amount').addEventListener('input', e => { const k = kind[selected]; k.amount = +e.target.value; k.on = true; paint(); save(); });
$('speed').addEventListener('input', e => { kind[selected].speed = +e.target.value; paint(); save(); });
for (const [id, a] of [['v-front', 0], ['v-side', Math.PI / 2], ['v-back', Math.PI]]) $(id).addEventListener('click', () => { angle = a; look(); });
$('v-close').addEventListener('click', () => { angle = controls.getAzimuthalAngle(); close = !close; look(); paint(); });
$('pose').addEventListener('click', () => { nextPose = nextPose === 'sit' ? 'stand' : 'sit'; angle = controls.getAzimuthalAngle(); look(); paint();
  try { localStorage.setItem(KEY + '-pose', nextPose); } catch {} });
$('play').addEventListener('click', () => { playing = !playing; paint(); });

// ---------- Placing a point ----------
// A press that stays still places or moves the point. Anything that travels, or uses a second finger, only turns and zooms.
const ray = new THREE.Raycaster(), screen = new THREE.Vector2();
function skinUnder(x, y, slack) {
  const box = $('view').getBoundingClientRect();
  camera.updateMatrixWorld(); figure.updateMatrixWorld();
  // The exact spot first, then just around it: an arm is thinner than a fingertip.
  for (const r of [0, slack / 2, slack]) for (let i = 0; i < (r ? 8 : 1); i++) {
    const a = i * Math.PI / 4;
    screen.set((x + r * Math.cos(a) - box.left) / box.width * 2 - 1, 1 - (y + r * Math.sin(a) - box.top) / box.height * 2);
    ray.setFromCamera(screen, camera);
    const [hit] = ray.intersectObject(bodies[2], false);
    if (hit) return { triangle: hit.faceIndex, weights: hit.barycoord.toArray() };
  }
  return null;
}
const fingers = new Set(); let press = null;
const view = $('view');
view.addEventListener('pointerdown', e => {
  if (e.isPrimary) fingers.clear();   // in case the end of an earlier touch was never reported
  fingers.add(e.pointerId); press = null;
  if (fingers.size > 1 || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || nextPose !== pose || test) return;
  const touch = e.pointerType !== 'mouse';
  // Looked up now, because the figure may still be turning when the finger lifts.
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, reach: touch ? 9 : 4, found: skinUnder(e.clientX, e.clientY, touch ? 14 : 4) };
});
const travelled = e => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.reach) press = null; };
view.addEventListener('pointermove', travelled);
view.addEventListener('pointerup', e => { travelled(e); fingers.delete(e.pointerId);
  if (press?.id === e.pointerId && press.found) { place(press.found); selected = 'point'; saveSpot(); paint(); save(); }
  press = null; });
view.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); press = null; });
function paintPoint(own) {
  const tap = matchMedia('(pointer: fine)').matches ? 'Click' : 'Tap';
  $('point').classList.toggle('sel', own); $('pick-point').hidden = $('remove').hidden = !spotOn; $('hint').hidden = spotOn;
  $('pick-point').setAttribute('aria-pressed', own);
  $('hint').textContent = `${tap} the body to place a pressure point`; $('move').textContent = `${tap} elsewhere to move it`;
  const t = sizeSlider(feel.size), { min, max } = STRENGTH;
  $('size').value = t; $('size').style.setProperty('--p', `${t}%`);
  $('strength').value = feel.strength; $('strength').style.setProperty('--p', `${(feel.strength - min) / (max - min) * 100}%`);
  $('o-size').textContent = `${Math.round(feel.size * 8)} cm`; $('o-strength').textContent = `${feel.strength}%`;
  $('size').setAttribute('aria-valuetext', $('o-size').textContent);
}
$('pick-point').addEventListener('click', () => { const changed = selected !== 'point'; selected = 'point'; if (close && changed) look(); paint(); save(); });
$('size').addEventListener('input', e => { feel.size = sizeAt(+e.target.value); resize(); paint(); saveSpot(); });
$('strength').addEventListener('input', e => { feel.strength = +e.target.value; paint(); saveSpot(); });
$('remove').addEventListener('click', () => { spotOn = false; if (selected === 'point') selected = 'spine'; saveSpot(); paint(); save(); });

// ---------- Speed readout and test ----------
let frames = 0, since = 0, slowSeconds = 0, test = null;
$('test').addEventListener('click', () => { if (test) return;
  test = { left: 6, times: [], playing }; playing = true; $('test').textContent = 'Testing'; });
function measure(ms) {
  if (test) { test.times.push(ms); test.left -= ms / 1000; figure.rotation.y += ms / 1000 * Math.PI / 3;
    if (test.left <= 0) { const t = test.times.slice(3).sort((a, b) => a - b), avg = t.reduce((a, b) => a + b, 0) / t.length;
      const c = renderer.domElement;
      $('test').textContent = `Average ${Math.round(1000 / avg)}, slow moments ${Math.round(1000 / t[Math.floor(t.length * .95)])} (${c.width}×${c.height})`;
      figure.rotation.y = 0; playing = test.playing; test = null; } return; }
  frames++; since += ms;
  if (since >= 1000) { const fps = Math.round(frames * 1000 / since); frames = since = 0;
    $('rate').innerHTML = `<b>${fps}</b> frames a second`;
    slowSeconds = fps < 38 ? slowSeconds + 1 : 0;
    // too slow for three seconds in a row: draw fewer pixels
    if (slowSeconds >= 3 && sharp > 1) { sharp = Math.max(1, sharp - .5); slowSeconds = 0; size(); } }
}

// ---------- Drawing ----------
const AXES = { forehead: 'x', spine: 'y', heart: 'z', crown: 'w' };
function step(dt) {
  // changing pose: the figure fades out, moves, and fades back in
  U.show.value = nextPose !== pose ? Math.max(0, U.show.value - dt * 4) : Math.min(1, U.show.value + dt * 2.5);
  if (nextPose !== pose && U.show.value === 0) wear(nextPose);
  for (const k of KINDS) {
    const goal = k.on || test ? k.amount / 100 : 0; k.level += (goal - k.level) * (1 - Math.exp(-dt * 4));
    if (Math.abs(goal - k.level) < .002) k.level = goal;
    if (playing) k.phase += dt * k.speed * k.rate;
    U.level.value[AXES[k.id]] = k.level * 1.25 * U.show.value; U.phase.value[AXES[k.id]] = k.phase % 1000;
    for (const m of parts[k.id]) m.visible = k.level > .002;
  }
  spotLevel += ((spotOn ? 1 : 0) - spotLevel) * (1 - Math.exp(-dt * 9));
  U.spotLevel.value = spotLevel * U.show.value * brightness(feel.strength) / brightness(STRENGTH.normal); spotRings.visible = spotHalo.visible = spotLevel > .002;
  glide(dt); controls.update(); renderer.render(scene, camera);
}
let last = 0;
function loop(now) { const ms = now - last; last = now; if (ms < 1000) { step(Math.min(ms, 100) / 1000); measure(ms); } requestAnimationFrame(loop); }

paint(); size(); look(true); $('msg').textContent = '';
if (window.__still) window.__still({ camera, controls, spotAt: U.spotAt.value, spot: () => spotOn ? spot : null, feel, step, kind, wear, look, set: o => { if ('close' in o) close = o.close; if ('angle' in o) angle = o.angle; if (o.selected) selected = o.selected; look(true); paint(); } });
else requestAnimationFrame(loop);
