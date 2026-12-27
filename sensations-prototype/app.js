const $ = id => document.getElementById(id);
const fail = text => { $('msg').textContent = text; $('rate').textContent = ''; };

let THREE, OrbitControls, BODY;
try {
  [THREE, { OrbitControls }, { default: BODY }] = await Promise.all([
    import('three'), import('three/addons/controls/OrbitControls.js'), import('./body.js')]);
} catch (e) { fail('The 3D library could not load. Check the connection and reload.'); throw e; }

// ---------- What can be felt ----------
const KEY = 'body-sensations-1';
// The seven chakras: points with a fixed place and colour. All but the crown lie inside the body: the third eye in the
// middle of the head, the others along the spine. The height is a share of the standing body's.
// Each has a lotus of its own, with the traditional number of petals. The thousand of the crown are three full rings here.
// The effects, sizes and heights they start with are first guesses, to be tuned by feel.
const CHAKRAS = [
  { id: 'crown',     name: 'Crown',        color: '#c9a8ff', type: 'sparks', size: 1.7, petals: [28, 24, 20] },
  { id: 'third-eye', name: 'Third eye',    color: '#8a90ff', height: .947, type: 'opening', size: .6, petals: [2] },
  { id: 'throat',    name: 'Throat',       color: '#63b4ff', height: .845, type: 'opening', size: .8, petals: [16] },
  { id: 'heart',     name: 'Heart',        color: '#6fe3a1', height: .735, type: 'opening', size: 1.3, petals: [12] },
  { id: 'solar',     name: 'Solar plexus', color: '#ffd84d', height: .665, type: 'opening', size: .9, petals: [10] },
  { id: 'sacral',    name: 'Sacral',       color: '#ff9a4d', height: .59,  type: 'opening', size: .85, petals: [6] },
  { id: 'root',      name: 'Root',         color: '#ff5f5f', height: .525, type: 'opening', size: .85, petals: [4] },
];
// What a point can look like. The colour is for a point of your own; a chakra keeps its own colour, except as a temperature.
// Pressure and temperature can pulse. The other two move by themselves, at a speed that can be set; pace is in rounds a second.
const EFFECTS = {
  pressure:    { name: 'Pressure', color: '#e9ecf4', pulses: true },
  temperature: { name: 'Temperature', pulses: true },
  opening:     { name: 'Opening', color: '#6fe3a1', pace: .12 },
  sparks:      { name: 'Sparks', color: '#c9a8ff', pace: .30 },
};
// Points placed by touch. Each is a triangle of the skin and where in it (three weights that add up to 1).
// Both poses share the same triangles, so a point is on the same spot of the body in each of them.
// Pressure is white, because any hue would hint at warm or cold.
const PRESSURE = EFFECTS.pressure.color, COLD = '#4aa3ff', MILD = '#cfd9d6', WARM = '#ffab40', HOT = '#ff5a1f';
const points = [];
let current = null;   // the selected point or chakra, with the ring of controls around it
// Size 1 is about 8 cm across. The slider grows it by a steady ratio, from a fingertip to a hand's length.
const SIZE = { min: .4, max: 3 }, STRENGTH = { min: 10, max: 100, normal: 70 };
const sizeAt = t => SIZE.min * (SIZE.max / SIZE.min) ** (t / 100), sizeSlider = size => Math.log(size / SIZE.min) / Math.log(SIZE.max / SIZE.min) * 100;
const HEAT = { min: -100, max: 100, normal: 60 };   // from cold, through mild at 0, to hot
// Beats a minute of a point that pulses, or 0 for one that is still. The fastest stays below three flashes a second,
// the limit for people whom flashing light can harm.
const BEAT = { still: 28, min: 32, max: 160 };
const DUTY = { min: 10, max: 90, normal: 30 };   // the percentage of each beat that the point is on
const SPEED = { min: 0, max: 3, normal: 1 };
const brightness = strength => .2 + .008 * strength;   // the weakest point is still easy to find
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

const at = (y, z) => new THREE.Vector3(0, y, z);
const U = { show: { value: 1 }, scale: { value: 1 }, sharp: { value: 1 }, breath: { value: 0 } };

const COMMON = `
uniform float scale, show, breath;
// each point has its own values for these
uniform vec3 spotAt, spotX, spotY, spotOut, spotTint; uniform float spotLevel, spotSize, spotPress, spotHeat, spotPulse, spotWave, spotOpening, spotSparks, spotPhase;
`;
const PRESS = `
attribute vec3 dent;   // how far the points press the skin in
vec3 press(vec3 p){ return p + dent; }`;
const mat = (vertexShader, fragmentShader, options, uniforms = {}) => new THREE.ShaderMaterial({
  uniforms: { ...U, ...uniforms }, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + fragmentShader, ...options });

const skinV = `${PRESS} invariant gl_Position; varying vec3 vN, vE;
void main(){ vN = normalize(normalMatrix * normal);
  vec4 e = modelViewMatrix * vec4(press(position), 1.); vE = -e.xyz; gl_Position = projectionMatrix * e; }`;
const skinF = `uniform float back; varying vec3 vN, vE;
void main(){
  float f = abs(dot(normalize(vN), normalize(vE)));
  float rim = pow(1. - f, 2.4);
  gl_FragColor = vec4(vec3(.70, .90, .88) * mix(.12 + .86 * rim, .03 + .16 * rim, back) * show, 1.); }`;
const figure = new THREE.Group(); scene.add(figure);
const layer = (geo, material, order, Type = THREE.Mesh) => { const m = new Type(geo, material); m.renderOrder = order; m.frustumCulled = false; figure.add(m); return m; };
const bodies = [], skin = (material, order) => { const m = layer(body, material, order); bodies.push(m); };
skin(mat(skinV, skinF, { ...glow, side: THREE.BackSide }, { back: { value: 1 } }), 0);
skin(mat(skinV, 'void main(){ gl_FragColor = vec4(0.); }', { colorWrite: false }), 1);
skin(mat(skinV, skinF, { ...glow }, { back: { value: 0 } }), 2);

// ---------- Pressure: rings pressing in towards the skin ----------
const ringGeo = new THREE.PlaneGeometry(.17, .17);
const pressRings = (color, level, phase, uniforms = {}) => [0, 1, 2].map(i =>
  layer(ringGeo, mat(`uniform float i; varying vec2 u; varying float k;
    void main(){ u = uv * 2. - 1.; k = fract(i / 3. + .12 - ${phase});
      vec3 p = position * (.32 + .68 * k); p.z += .008 + .075 * k; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    `varying vec2 u; varying float k; void main(){ float r = length(u);
      float a = (1. - smoothstep(.0, .10, abs(r - .78))) + .25 * (1. - smoothstep(.3, .78, r)) * step(k, .3);
      gl_FragColor = vec4(${color} * a * ${level} * (1. - k) * smoothstep(0., .08, k), 1.); }`,
    { ...glow, side: THREE.DoubleSide }, { ...uniforms, i: { value: i } }), 4));
const random = (seed => () => (seed = seed * 16807 % 2147483647) / 2147483647)(7);
const DOT = `float dot_(){ float r = length(gl_PointCoord - .5) * 2.; return pow(max(0., 1. - r), 1.8); }`;
const sparks = (n, fill) => { const a = new Float32Array(n * 3), b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) fill(i, a, b);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('extra', new THREE.BufferAttribute(b, 3)); return g; };

// ---------- Opening: a flower of petals that open ----------
// The flower has one or more rings of petals, from the outside in. The more petals in a ring, the narrower they are.
const PLAIN = [8, 6];   // the flower of a point of your own
const petalGeo = rings => {
  const pos = [], ring = [], index = [], A = 12, B = 4, fine = Math.min(1, 14 / rings.reduce((a, b) => a + b));   // many petals overlap, so each is fainter
  rings.forEach((count, r) => { const inner = rings.length > 1 ? r / (rings.length - 1) : 0, wide = Math.min(.046, .1 * Math.tan(Math.PI / count)) * (1 - .2 * inner);
    for (let n = 0; n < count; n++) {
      const base = pos.length / 3, turn = (n + .5 * (r % 2)) / count * 2 * Math.PI + (rings.length === 1 && count !== 2 ? Math.PI / 2 : 0);   // a petal points up; a pair lies left and right
      for (let u = 0; u <= A; u++) for (let v = 0; v <= B; v++) { pos.push(u / A, v / B * 2 - 1, 0); ring.push(turn, inner, wide, fine); }
      for (let u = 0; u < A; u++) for (let v = 0; v < B; v++) { const k = base + u * (B + 1) + v; index.push(k, k + 1, k + B + 1, k + 1, k + B + 2, k + B + 1); }
    } });
  const g = new THREE.BufferGeometry(); g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 4));
  return g;
};
const petals = (rings, uniforms) => layer(petalGeo(rings), mat(`attribute vec4 ring; varying vec2 uvp; varying float inner, fine;
    void main(){ float u = position.x, v = position.y; uvp = position.xy; inner = ring.y; fine = ring.w;
      float open = smoothstep(.0, .75, .5 - .5 * cos(spotPhase * 6.283));
      float bend = mix(.32, mix(1.15, .72, ring.y), open) * (.55 + .65 * u);
      float len = mix(.135, .095, ring.y) * mix(.62, 1., open);
      float width = ring.z * mix(.5, 1., open) * pow(sin(3.1416 * pow(u * .97 + .015, .75)), .8);
      vec3 p = vec3(len * u * sin(bend), v * width, len * u * cos(bend) + .012 * v * v * u);
      float c = cos(ring.x), s = sin(ring.x);
      p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z - .008);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    `varying vec2 uvp; varying float inner, fine; void main(){ float e = abs(uvp.y);
      float a = .11 + .48 * smoothstep(.62, .98, e) + .22 * (1. - smoothstep(.0, .12, e)); a *= mix(1., .55, uvp.x) * smoothstep(.0, .35, uvp.x);
      gl_FragColor = vec4(mix(spotTint, vec3(1., 1., .92), .18 + .3 * inner) * a * fine * spotLevel, 1.); }`, { ...inside, side: THREE.DoubleSide }, uniforms), 7);

// ---------- Sparks: fine lights lifting off the skin ----------
const SPARKS = 150;
const sparkCloud = (uniforms, options) => layer(sparks(SPARKS, (i, a, b) => { b[i * 3] = random(); b[i * 3 + 1] = random(); b[i * 3 + 2] = random(); }).setAttribute('normal', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3)),
  mat(`attribute vec3 extra; varying float a;
    void main(){ float s = fract(extra.x + spotPhase * (.6 + .6 * extra.y));
      vec3 p = position + normalize(normal + spotOut * 1.2) * s * s * (.03 + .08 * extra.z) * spotSize;
      a = smoothstep(0., .12, s) * (1. - s) * (.55 + .45 * sin(40. * s + extra.y * 6.283));
      vec4 e = modelViewMatrix * vec4(p, 1.); gl_PointSize = scale * (.005 + .007 * extra.z) * sqrt(spotSize) / -e.z; gl_Position = projectionMatrix * e; }`,
    `${DOT} varying float a; void main(){ gl_FragColor = vec4(mix(spotTint, vec3(1.), .45) * dot_() * a * spotLevel * 1.5, 1.); }`, options, uniforms), 6, THREE.Points);
// Starts the sparks at random places on the skin around a point, or in a small ball around one inside the body.
const scatter = (seed => Array.from({ length: SPARKS * 3 }, () => (seed = seed * 16807 % 2147483647) / 2147483647))(11);
function sow(p) {
  if (p.type !== 'sparks') return;
  if (p.inner) {
    const { position, normal } = p.cloud.geometry.attributes, v = new THREE.Vector3();
    for (let i = 0; i < SPARKS; i++) { const [a, b, c] = scatter.slice(i * 3), up = b * 2 - 1, flat = Math.sqrt(1 - up * up);
      v.set(flat * Math.cos(a * 6.283), up, flat * Math.sin(a * 6.283)); normal.setXYZ(i, v.x, v.y, v.z);
      v.multiplyScalar(.035 * p.size * Math.cbrt(c)).add(p.u.spotAt.value); position.setXYZ(i, v.x, v.y, v.z); }
    position.needsUpdate = normal.needsUpdate = true; return;
  }
  const g = p.cloud.geometry, index = p.patch.index.array, all = p.reached.findIndex(d => d > .042 * p.size), n = all < 0 ? p.reached.length : Math.max(1, all), v = new THREE.Vector3();
  for (const name of ['position', 'normal']) { const from = skins[pose].attributes[name], to = g.attributes[name];
    for (let i = 0; i < SPARKS; i++) { const t = Math.floor(scatter[i * 3] * n) * 3, a = Math.sqrt(scatter[i * 3 + 1]), b = scatter[i * 3 + 2], w = [1 - a, a * (1 - b), a * b];
      v.set(0, 0, 0); for (let j = 0; j < 3; j++) v.addScaledVector(corner.fromBufferAttribute(from, index[t + j]), w[j]); to.setXYZ(i, v.x, v.y, v.z); }
    to.needsUpdate = true; }
}

// ---------- Soft halos, and a pool of light on the floor ----------
const disc = (size, strength, color, level, options, uniforms = {}) => layer(new THREE.PlaneGeometry(size, size), mat(`varying vec2 u; void main(){ u = uv * 2. - 1.;
      vec4 e = modelViewMatrix * vec4(0., 0., 0., 1.); e.xy += position.xy * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * e; }`,
    `uniform vec3 tint; varying vec2 u; void main(){ float a = max(0., 1. - length(u)); gl_FragColor = vec4(tint * a * a * ${strength.toFixed(2)} * ${level}, 1.); }`,
    options, { tint: { value: vec(color) }, ...uniforms }), 3);
const floor = layer(new THREE.PlaneGeometry(1.5, 1.5), mat('varying vec2 u; void main(){ u = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  'varying vec2 u; void main(){ float a = max(0., 1. - length(u)); gl_FragColor = vec4(vec3(.42, .62, .58) * a * a * .42, 1.); }', { ...glow, side: THREE.DoubleSide }), -1);
floor.rotation.x = -Math.PI / 2;

// ---------- Points: the chakras, and those placed by touch ----------
const T = triangles.array, COUNT = P.length / 3;
const dent = new THREE.BufferAttribute(new Float32Array(P.length), 3);
for (const g of Object.values(skins)) g.setAttribute('dent', dent);

// The glow of a point is drawn on its own patch of skin, so many points cost little more than one.
const patchV = `${PRESS} invariant gl_Position; attribute float near; varying vec3 vQ; varying float vR;
void main(){ vQ = position; vR = near; vec4 e = modelViewMatrix * vec4(press(position), 1.); gl_Position = projectionMatrix * e; }`;   // the same sums as the skin, to land on the same depth
const patchF = `varying vec3 vQ; varying float vR;
// One arm of a frost star, repeated six times, with side branches that get shorter towards the tip.
float frost(vec2 q, float reach){
  float r = length(q), a = mod(atan(q.y, q.x) + .5236, 1.0472) - .5236, x = r * cos(a), y = abs(r * sin(a));
  float thin = max(.0008, fwidth(r) * .7);
  float arm = 1. - smoothstep(thin, thin * 2., y);
  float along = x - y * .577, twig = abs(mod(along, .0085) - .00425) * .866;
  float branch = (1. - smoothstep(thin * .8, thin * 1.8, twig)) * step(.006, along) * step(y, .42 * (reach - along));
  return max(arm, branch * .8) * (1. - smoothstep(reach * .92, reach, r)); }
void main(){
  vec3 q = (vQ - spotAt) / spotSize; float d = length(q), rings = .55 + .45 * cos(d * 620. + 3.9), a = 0.;
  // pressure: the forehead's still weight and tight rings, but smaller
  float weight = 1.35 * exp(-d * d / .00022) + .6 * rings * exp(-d * d / .0010);
  // warm: a wide soft glow without edges, that slowly breathes
  float slow = mix(breath, .4, spotPulse), wide = .00062 * (1. + .75 * slow), glow = (.75 + .4 * slow) * exp(-d * d / wide);
  // cold: a still star of frost with crisp lines, on a thin film that ends sharply
  float reach = .040, film = .20 * (1. - smoothstep(reach * .9, reach, d)) + .35 * exp(-d * d / .00012);
  float ice = film + 1.1 * frost(vec2(dot(q, spotX), dot(q, spotY)), reach);
  float mild = .45 * exp(-d * d / .0005), k = abs(spotHeat);
  a = mix(mix(mild, spotHeat < 0. ? ice : glow, smoothstep(0., .35, k)) * (.55 + .45 * k), weight, spotPress);
  // opening: soft waves moving outwards; sparks: a glowing cap under them
  float open = .5 - .5 * cos(spotPhase * 6.283), swells = pow(.5 + .5 * cos(d * 110. - spotPhase * 25.13), 3.);
  a = mix(a, .42 * exp(-d * d / .0014) + (.15 + .4 * open) * swells * exp(-d * d / .0045), spotOpening);
  a = mix(a, (1. - smoothstep(0., .062, d)) * (.5 + .15 * sin(spotPhase * 6.283)), spotSparks);
  // pulsing: every beat sends one ring out over the skin
  float ring = (d - .012 - .058 * spotWave) / mix(.0075, .004, spotPress);
  a += spotPulse * .75 * exp(-ring * ring) * pow(1. - spotWave, 1.5) * smoothstep(0., .08, spotWave);
  // only on skin close to the point
  gl_FragColor = vec4(spotTint * spotLevel * (1. - smoothstep(.06, .11, vR / spotSize)) * a, 1.); }`;
// Inside the body there is no skin to draw on, so there the same glow faces the viewer, and looks alike from every side.
const orbGeo = new THREE.CircleGeometry(1, 40);   // a circle, because the distance to its middle is only right along spokes
const orbV = `varying vec3 vQ; varying float vR; void main(){ vec2 q = position.xy * .11 * spotSize; vR = length(q); vQ = spotAt + spotX * q.x + spotY * q.y;
  vec4 e = modelViewMatrix * vec4(spotAt, 1.); e.xy += q; gl_Position = projectionMatrix * e; }`;
function dress(within = false, lotus = PLAIN) {
  const u = { spotAt: { value: new THREE.Vector3() }, spotLevel: { value: 0 }, spotSize: { value: 1 }, spotX: { value: new THREE.Vector3(1, 0, 0) }, spotY: { value: new THREE.Vector3(0, 1, 0) },
    spotTint: { value: vec(PRESSURE) }, spotPress: { value: 1 }, spotHeat: { value: 0 }, spotPulse: { value: 0 }, spotWave: { value: 0 },
    spotOut: { value: new THREE.Vector3(0, 0, 1) }, spotOpening: { value: 0 }, spotSparks: { value: 0 }, spotPhase: { value: 0 } };
  const group = new THREE.Group(), rings = new THREE.Group(); group.visible = false; figure.add(group);
  const patches = within ? [] : [[THREE.BackSide, 0], [THREE.FrontSide, 2]].map(([side, order]) => layer(body, mat(patchV, patchF, { ...glow, side, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }, u), order));
  // The halo is seen through the body too, so that a point on the far side or on the edge of a hand is not lost.
  const halo = disc(.15, .5, PRESSURE, 'spotLevel * (1. + (1. - spotPress) * (1. - spotPulse) * max(spotHeat, 0.) * (breath - .3))', inside, { ...u, tint: u.spotTint });
  const flower = petals(lotus, u), cloud = sparkCloud(u, within ? inside : glow);
  if (within) group.add(layer(orbGeo, mat(orbV, patchF, inside, u), 5));
  rings.add(...pressRings('spotTint', 'spotLevel', '.62', u)); group.add(...patches, rings, halo, flower, cloud);
  return { u, group, rings, halo, patches, flower, cloud, out: u.spotOut.value };
}
dress();   // never shown: it keeps the shaders ready, so that placing a point does not stutter

// How far the skin near a point is from it. Measured along the skin, so that a point on one finger
// or on a thigh does not light up the next finger or the hand resting there.
const FAR = .12 * SIZE.max;   // the largest point reaches no further
let neighbours = null;
// How far each vertex is from a place, walking over the skin and no further than the limit. If given, via gets the vertex before each one.
function walk({ triangle, weights }, limit, via) {
  if (!neighbours) { neighbours = Array.from({ length: COUNT }, () => new Set());
    for (let i = 0; i < T.length; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; neighbours[a].add(b); neighbours[b].add(a); } }
  const corners = [0, 1, 2].map(j => T[triangle * 3 + j]), at = [0, 1, 2].map(k => corners.reduce((t, v, j) => t + weights[j] * P[v * 3 + k], 0));
  const gap = (v, x, y, z) => Math.hypot(P[v * 3] - x, P[v * 3 + 1] - y, P[v * 3 + 2] - z);
  const far = new Map(corners.map(v => [v, gap(v, ...at)])), queue = [...corners];
  for (const v of queue) { const d = far.get(v);
    for (const w of neighbours[v]) { const e = d + gap(w, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); if (e < limit && e < (far.get(w) ?? 9)) { far.set(w, e); via?.set(w, v); queue.push(w); } } }
  return far;
}
function measureNear(p) {
  const far = walk(p, FAR);
  const near = new Float32Array(COUNT).fill(FAR); for (const [v, d] of far) near[v] = d;
  // nearest triangles first, so that a small point can draw just the start of the list
  const reached = []; for (let i = 0; i < T.length; i += 3) { const d = Math.min(near[T[i]], near[T[i + 1]], near[T[i + 2]]); if (d < FAR) reached.push([d, i]); }
  reached.sort((a, b) => a[0] - b[0]);
  undress(p);
  const g = new THREE.BufferGeometry(); g.setAttribute('near', new THREE.BufferAttribute(near, 1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(reached.flatMap(([, i]) => [T[i], T[i + 1], T[i + 2]])), 1));
  Object.assign(p, { near, skin: [...far.keys()], reached: reached.map(([d]) => d), patch: g });
  for (const m of p.patches) m.geometry = g;
}
// The patch borrows the body's own positions; hand them back first, or freeing it would free the body's too.
function undress(p) { if (!p.patch) return; for (const name of ['position', 'normal', 'dent']) p.patch.deleteAttribute(name); p.patch.dispose(); p.patch = null; }

// Finds a point again on the skin of a pose.
const corner = new THREE.Vector3(), OUT = new THREE.Vector3(0, 0, 1);
const onSkin = (p, which, name, to) => { to.set(0, 0, 0);
  for (let j = 0; j < 3; j++) to.addScaledVector(corner.fromBufferAttribute(skins[which].attributes[name], T[p.triangle * 3 + j]), p.weights[j]); return to; };
// Where a point is in a pose. The torso and head keep their shape in both poses, so what is inside only moves up or down.
const whereIs = (p, which, to) => p.inner ? to.copy(p.inner).setY(p.inner.y + BODY.poses[which].lift) : onSkin(p, which, 'position', to);
let pressed = true;   // the dents need working out again
function followSkin(p) {
  p.rings.position.copy(whereIs(p, pose, p.u.spotAt.value)); p.halo.position.copy(p.u.spotAt.value);
  // Inside the body the flower faces the front, and sparks rise along the spine.
  p.rings.quaternion.setFromUnitVectors(OUT, p.inner ? p.out.set(0, 1, 0) : onSkin(p, pose, 'normal', p.out).normalize());
  p.flower.position.copy(p.u.spotAt.value); p.inner ? p.flower.quaternion.identity() : p.flower.quaternion.copy(p.rings.quaternion);
  if (p.inner) return sow(p);
  // Two directions along the skin, taken from the point's own triangle, so that frost turns with a limb.
  const { spotX, spotY } = p.u, side = skins[pose].attributes.position, [a, b] = [0, 1].map(j => T[p.triangle * 3 + j]);
  spotX.value.fromBufferAttribute(side, b).sub(corner.fromBufferAttribute(side, a)); spotX.value.addScaledVector(p.out, -spotX.value.dot(p.out)).normalize();
  spotY.value.crossVectors(p.out, spotX.value);
  const { position, normal } = skins[pose].attributes; p.patch.setAttribute('position', position); p.patch.setAttribute('normal', normal); p.patch.setAttribute('dent', dent);
  sow(p); p.hollow = null; pressed = true;
}
const SWELL = .3;   // how much a beat widens a point
function resize(p) {
  swell(p, 1);
  if (p.inner) return sow(p);
  const n = p.reached.findIndex(d => d > .11 * p.size * (1 + SWELL)); p.patch.setDrawRange(0, (n < 0 ? p.reached.length : n) * 3);
  sow(p); p.hollow = null; pressed = true;
}
function swell(p, by) {
  const size = p.size * by; p.u.spotSize.value = size; p.halo.scale.setScalar(size); p.flower.scale.setScalar(size * .62);
  p.rings.scale.set(size, size, Math.sqrt(size)).multiplyScalar(.6);   // large rings stay close to the skin
}
// The strength of a beat, from the time since it began. It hits fast, stays for the duty cycle's share of the beat and then
// ebbs away, unlike the even swell of a breath. Counted at half strength, it is on for exactly that share.
function hit(t, period, duty) {
  const on = period * duty / 100, short = Math.min(on, period - on), rise = Math.min(.1, short * .5), fall = Math.min(.35, short * .8), end = rise / 2 + on, { smoothstep } = THREE.MathUtils;
  return smoothstep(t, 0, rise) * (1 - smoothstep(t, end - fall / 2, end + fall / 2));
}
function heatTint(t) {
  const [from, to, k] = t < 0 ? [MILD, COLD, Math.min(1, -t * 1.6)] : t < .5 ? [MILD, WARM, t * 2] : [WARM, HOT, t * 2 - 1];
  return vec(from).lerp(vec(to), k);
}
// Colour and shape of a point, from its effect and temperature.
function tune(p) {
  const { type, u } = p, t = p.heat / 100, is = name => type === name ? 1 : 0;
  u.spotTint.value.copy(is('temperature') ? heatTint(t) : vec(p.chakra?.color ?? EFFECTS[type].color)); u.spotHeat.value = is('temperature') * t;
  u.spotPress.value = is('pressure'); u.spotOpening.value = is('opening'); u.spotSparks.value = is('sparks');
  p.rings.visible = !!is('pressure') && !p.inner; p.flower.visible = !!is('opening'); p.cloud.visible = !!is('sparks');
  sow(p); pressed = true;
}
// Where a point presses the skin in, and how deep. Kept until it moves or changes size, because a pulsing point needs it in every frame.
function hollow(p) {
  const q = skins[pose].attributes.position.array, at = p.u.spotAt.value, where = [], depth = [];
  for (const v of p.skin) { const i = v * 3, t = Math.hypot(q[i] - at.x, q[i + 1] - at.y, q[i + 2] - at.z) / (.022 * p.size); if (t > 3) continue;
    where.push(i); depth.push(.006 * Math.sqrt(p.size) * Math.exp(-t * t) * (1 - THREE.MathUtils.smoothstep(p.near[v] / p.size, .06, .11))); }
  return { where, depth };
}
function pressSkin() {
  const d = dent.array; d.fill(0);
  for (const p of points) { if (p.type !== 'pressure' || p.inner) continue; const { where, depth } = p.hollow ??= hollow(p), by = p.level * p.bright * p.push;
    where.forEach((i, n) => { const a = depth[n] * by; d[i] -= p.out.x * a; d[i + 1] -= p.out.y * a; d[i + 2] -= p.out.z * a; }); }
  dent.needsUpdate = true; pressed = false;
}
function place(p, { triangle, weights, inner }) { Object.assign(p, { triangle, weights, inner, level: 0 }); if (!inner) measureNear(p); followSkin(p); resize(p); }
// The settings of a point, with anything missing or out of range set to normal.
const within = (v, { min, max }, normal) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : normal;
const settings = (s, type = 'pressure', size = 1) => ({ type: Object.hasOwn(EFFECTS, s.type) ? s.type : type, size: within(s.size, SIZE, size), strength: within(s.strength, STRENGTH, STRENGTH.normal),
  heat: within(s.heat, HEAT, HEAT.normal), beat: s.beat ? within(s.beat, BEAT, 0) : 0, duty: within(s.duty, DUTY, DUTY.normal), speed: within(s.speed, SPEED, SPEED.normal) });
function addPoint(spot, set, more) { const p = { ...dress(!!spot.inner, more?.chakra.petals), ...settings(set), chakra: null, on: true, bright: 1, push: 1, pulsing: 0, since: 0, phase: .62, gone: false, ...more }; place(p, spot); tune(p); points.push(p); return p; }
const placed = () => points.filter(p => !p.gone && !p.chakra), chakras = () => points.filter(p => p.chakra);
const kept = ({ type, size, strength, heat, beat, duty, speed }) => ({ type, size, strength, heat, beat, duty, speed });
function savePoints() { try { localStorage.setItem(KEY + '-points', JSON.stringify(placed().map(p => ({ triangle: p.triangle, weights: p.weights, ...kept(p) }))));
  localStorage.setItem(KEY + '-chakras', JSON.stringify({ lotus: true, ...Object.fromEntries(chakras().map(p => [p.chakra.id, { on: p.on, ...kept(p) }])) }));
  localStorage.removeItem(KEY + '-point'); } catch {} }
function stepPoints(dt) {
  for (const p of [...points]) {
    const { pulses, pace } = EFFECTS[p.type], beat = pulses ? p.beat : 0;
    const goal = p.gone || !p.on && !test ? 0 : 1, bright = p.type !== 'temperature' ? brightness(p.strength) / brightness(STRENGTH.normal) : 1;   // a temperature is its own strength
    if (p.level !== goal || p.bright !== bright) pressed = true;
    p.bright = bright; p.level += (goal - p.level) * (1 - Math.exp(-dt * 9)); if (Math.abs(goal - p.level) < .002) p.level = goal;
    if (playing && pace) p.phase = (p.phase + dt * p.speed * pace) % 1000; p.u.spotPhase.value = p.phase;
    if (beat || p.pulsing) {
      const period = 60 / (beat || p.lastBeat); p.lastBeat = 60 / period; if (playing) p.since = (p.since + dt / period) % 1;   // counted in beats, so that a new speed does not make it jump
      p.pulsing += ((beat ? 1 : 0) - p.pulsing) * (1 - Math.exp(-dt * 9)); if (Math.abs((beat ? 1 : 0) - p.pulsing) < .002) p.pulsing = beat ? 1 : 0;
      const now = hit(p.since * period, period, p.duty), mix = (still, beating) => still + (beating - still) * p.pulsing;
      p.shine = mix(1, .45 + .95 * now); p.push = mix(1, .3 + 1.7 * now); swell(p, mix(1, 1 - SWELL * .3 + SWELL * 1.3 * now));
      p.u.spotPulse.value = p.pulsing; p.u.spotWave.value = Math.min(1, p.since * period / Math.min(.9, period)); if (p.type === 'pressure') pressed = true;
    }
    p.u.spotLevel.value = p.level * bright * (p.shine ?? 1) * U.show.value; p.group.visible = p.level > 0;
    if (p.gone && p.level === 0) { points.splice(points.indexOf(p), 1); undress(p); p.cloud.geometry.dispose(); p.flower.geometry.dispose(); figure.remove(p.group); p.group.traverse(m => m.material?.dispose()); }
  }
  if (pressed) pressSkin();
  const ringed = hovered && !hovered.spots ? hovered : current;
  marker.visible = !!ringed; if (ringed) { marker.position.copy(ringed.u.spotAt.value); marker.material.uniforms.around.value = ringed.size * EDGE; }
  ends.forEach((m, i) => { m.visible = !!flow && (i > 0 || !onward);   // while continuing, only the end it goes on from
    if (flow) m.position.copy(flow.path[i * (KNOTS - 1)]); });
}
// The ring that shows which point is selected. It faces the viewer, and stays findable around a tiny point.
const EDGE = .052;
const mark = around => { const m = layer(new THREE.PlaneGeometry(2, 2), mat(`uniform float around, sharp; varying vec2 u; varying float r;
  void main(){ vec4 e = modelViewMatrix * vec4(0., 0., 0., 1.); float pixel = -e.z * 2. / scale * sharp;
    r = max(around / pixel, 13.); u = position.xy * (r + 3.); e.xy += u * pixel; gl_Position = projectionMatrix * e; }`,
  `varying vec2 u; varying float r; void main(){ float d = abs(length(u) - r); gl_FragColor = vec4(vec3(.93, .96, .95), .9 * show * (1. - smoothstep(.5, 1.5, d))); }`,
  { transparent: true, depthWrite: false, depthTest: false }, { around: { value: around } }), 9); return m; };
const marker = mark(EDGE), ends = [mark(0), mark(0)];   // a selected flow has a small ring at both ends

// ---------- Flows drawn by touch ----------
// A flow is a line of places on the skin, in the order they were drawn, so it follows the body in every pose.
// The energy runs in that order. It starts in gold.
const FLOW = { color: '#ffc46b', amount: 70, speed: 1, pace: .24, gap: .42, depth: .012, shortest: .05 };   // pace in metres a second, gap between two waves in metres
const COLORS = [['Red', '#ff5f5f'], ['Orange', '#ff9a4d'], ['Gold', FLOW.color], ['Green', '#6fe3a1'], ['Blue', '#63b4ff'], ['Violet', '#b48cff'], ['White', '#e9ecf4']];
const isColor = c => /^#[0-9a-f]{6}$/i.test(c);
// Flows are made of light, so a dark colour is shown as the bright version of it. Black would be invisible.
const asLight = hex => { const c = vec(hex), most = Math.max(c.x, c.y, c.z); return most < .02 ? c.set(.8, .8, .8) : c.multiplyScalar(Math.max(1, .85 / most)); };
const css = c => `rgb(${c.toArray().map(v => Math.round(v * 255)).join(' ')})`;
const KNOTS = 64, flows = [];
let flow = null, drawing = false;   // the selected flow, and whether the next stroke on the body draws one
const FLOWING = `uniform vec3 path[${KNOTS}], cE; uniform float len, run, turns, power;
vec3 onPath(float s){ float x = clamp(s, 0., 1.) * ${KNOTS - 1}. * .99999, t = fract(x); int i = int(x);
  vec3 a = path[max(i - 1, 0)], b = path[i], c = path[i + 1], d = path[min(i + 2, ${KNOTS - 1})];
  return .5 * (2. * b + (c - a) * t + (2. * a - 5. * b + 4. * c - d) * t * t + (3. * b - a - 3. * c + d) * t * t * t); }
// a wave with a clear front and a fading trail, evenly spaced however long the path is
float wave(float s, float front){ float k = fract((run - s * len) / ${FLOW.gap}); return exp(-k * 4.2) * smoothstep(0., front, k) * (1. - smoothstep(.85, 1., k)); }
float tips(float s){ float m = min(s, 1. - s) * len; return smoothstep(-.004, .03, m); }
// the path lies just under the skin, so its depth is taken a little closer to the viewer
void put(vec3 p, float size){ vec4 e = modelViewMatrix * vec4(p, 1.); gl_PointSize = scale * size / -e.z; gl_Position = projectionMatrix * e;
  vec4 n = projectionMatrix * (e + vec4(0., 0., .035, 0.)); gl_Position.z = n.z / n.w * gl_Position.w; }
void skip(){ gl_PointSize = 0.; gl_Position = vec4(2., 2., 2., 1.); }
`;
// The light is a row of soft dots that overlap. Unlike a ribbon or tube it looks right from every side and in sharp bends.
const row = n => { const g = new THREE.BufferGeometry(), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a[i * 3] = i;
  g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g; };
const flowRows = { halo: row(260), core: row(1100), sparks: sparks(150, (i, a, b) => { a[i * 3] = i; b[i * 3] = random(); b[i * 3 + 1] = random() * 6.283; b[i * 3 + 2] = random(); }) };
const flowRow = (n, every, size, front, light) => [`${FLOWING} varying float a; varying float w;
  void main(){ float n = min(${n}., ceil(len / ${every}) + 1.); if (position.x >= n) { skip(); return; }
    float s = position.x / max(1., n - 1.); w = wave(s, ${front}); a = (${light}) * tips(s) * max(1., len / n / ${every}); put(onPath(s), ${size}); }`,
  `uniform vec3 cE; uniform float power; varying float a; varying float w; void main(){ float r = length(gl_PointCoord - .5) * 2.;
    float d = max(0., 1. - r * r); gl_FragColor = vec4(mix(cE, vec3(1.), .4 * w) * d * d * a * power, 1.); }`];
function dressFlow() {
  const u = { path: { value: Array.from({ length: KNOTS }, () => new THREE.Vector3()) }, cE: { value: vec(FLOW.color) }, len: { value: 0 }, run: { value: 0 }, turns: { value: 0 }, power: { value: 0 } };
  const group = new THREE.Group(); group.visible = false; figure.add(group);
  // The wide glow shines through the body; the bright line and the sparks are only seen from the side they are on.
  group.add(layer(flowRows.halo, mat(...flowRow(260, '.012', '.085', '.16', '.035 + .15 * w'), inside, u), 5, THREE.Points),
    layer(flowRows.core, mat(...flowRow(1100, '.0035', '.017', '.05', '.05 + .42 * w'), glow, u), 6, THREE.Points),
    layer(flowRows.sparks, mat(`${FLOWING} attribute vec3 extra; varying float a;
      void main(){ if (position.x >= len / .011) { skip(); return; }
        float s = fract(extra.x + turns * (.8 + .5 * extra.z)), t = extra.y + s * len * 14.;
        vec3 p = onPath(s), way = normalize(onPath(s + .02) - onPath(s - .02) + 1e-5), side = normalize(cross(way, abs(way.y) < .8 ? vec3(0., 1., 0.) : vec3(1., 0., 0.)));
        p += (side * cos(t) + cross(way, side) * sin(t)) * (.006 + .017 * extra.z);
        a = tips(s) * (.3 + 1.1 * wave(s, .05)); put(p, .006 + .008 * extra.z); }`,
      `${DOT} uniform vec3 cE; uniform float power; varying float a; void main(){ gl_FragColor = vec4(mix(cE, vec3(1.), .4) * dot_() * a * power, 1.); }`, glow, u), 7, THREE.Points));
  return { u, group, path: u.path.value };
}
dressFlow();   // never shown: it keeps the shaders ready

// Evenly spaced places along a line of positions.
function evenly(line, n, to = Array.from({ length: n }, () => new THREE.Vector3())) {
  const far = [0]; for (let i = 1; i < line.length; i++) far.push(far[i - 1] + line[i].distanceTo(line[i - 1]));
  const all = far.at(-1); let j = 1;
  for (let i = 0; i < n; i++) { const d = all * i / (n - 1); while (j < line.length - 1 && far[j] < d) j++;
    to[i].lerpVectors(line[j - 1], line[j], far[j] > far[j - 1] ? Math.min(1, (d - far[j - 1]) / (far[j] - far[j - 1])) : 0); }
  return to;
}
const lengthOf = line => line.reduce((t, p, i) => i ? t + p.distanceTo(line[i - 1]) : 0, 0);
// The path in a pose: just under the skin, with the trembling of the hand smoothed out.
function pathIn(spots, which, to) {
  const out = new THREE.Vector3();
  const raw = spots.map(s => onSkin(s, which, 'position', new THREE.Vector3()).addScaledVector(onSkin(s, which, 'normal', out).normalize(), -FLOW.depth));
  const line = evenly(raw, Math.min(400, Math.max(8, Math.ceil(lengthOf(raw) / .015))));
  for (let k = 0; k < 8; k++) { let before = line[0].clone();
    for (let i = 1; i < line.length - 1; i++) { const here = line[i].clone(); line[i].multiplyScalar(2).add(before).add(line[i + 1]).multiplyScalar(.25); before = here; } }
  return evenly(line, KNOTS, to);
}
function route(f) { if (f.spots.length > 1) { pathIn(f.spots, pose, f.path); f.u.len.value = lengthOf(f.path); } }
function addFlow(spots, { amount = FLOW.amount, speed = FLOW.speed, color = FLOW.color } = {}) {
  const f = { ...dressFlow(), spots, amount, speed, color, hold: .5, level: 0, lit: 0, gone: false }; f.u.run.value = FLOW.gap * .3; f.u.cE.value.copy(asLight(color)); route(f); flows.push(f); return f; }
const drawn = () => flows.filter(f => !f.gone && f !== stroke?.flow);
function saveFlows() { try { localStorage.setItem(KEY + '-flows', JSON.stringify(drawn().map(({ spots, amount, speed, color }) => ({ amount, speed, color,
  spots: spots.map(s => [s.triangle, ...s.weights.map(w => +w.toFixed(3))]) })))); } catch {} }
function stepFlows(dt) {
  for (const f of [...flows]) {
    const goal = f.gone ? 0 : f.amount / 100; f.lit += ((f === hovered ? 1 : 0) - f.lit) * (1 - Math.exp(-dt * 14)); f.level += (goal - f.level) * (1 - Math.exp(-dt * 7)); if (Math.abs(goal - f.level) < .002) f.level = goal;
    const { len, run, turns, power } = f.u;
    if (playing && len.value) { const d = dt * f.speed * FLOW.pace; run.value = (run.value + d) % FLOW.gap; turns.value = (turns.value + d / Math.max(len.value, .1)) % 1000; }
    power.value = Math.max(f.level, f.lit * .6) * (1 + .9 * f.lit) * 1.4 * U.show.value; f.group.visible = power.value > 0 && len.value > 0;
    if (f.gone && f.level === 0) { flows.splice(flows.indexOf(f), 1); figure.remove(f.group); f.group.traverse(m => m.material?.dispose()); }
  }
}

// ---------- Camera ----------
const upperBody = [at(H * .76, 0), 2.0];   // what Closer shows when nothing is selected
const TOP = { stand: H, sit: H + BODY.poses.sit.lift };
let pose = 'stand', nextPose = 'stand';
try { if (localStorage.getItem(KEY + '-pose') === 'sit') nextPose = 'sit'; } catch {}
function wear(p) { pose = nextPose = p; for (const m of bodies) m.geometry = skins[p]; points.forEach(followSkin); flows.forEach(route); pressed = true; }
wear(nextPose);
try {
  // '-point' is where the version with a single point kept it
  const saved = JSON.parse(localStorage.getItem(KEY + '-points')) ?? [JSON.parse(localStorage.getItem(KEY + '-point'))];
  for (const s of saved) if (s && Number.isInteger(s.triangle) && s.triangle >= 0 && s.triangle < T.length / 3 && s.weights?.length === 3 && s.weights.every(Number.isFinite))
    addPoint({ triangle: s.triangle, weights: s.weights }, s);
} catch {}
try {
  const isSpot = s => Array.isArray(s) && s.length === 4 && Number.isInteger(s[0]) && s[0] >= 0 && s[0] < T.length / 3 && s.every(Number.isFinite);
  const within = (v, max, normal) => Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : normal;
  for (const f of JSON.parse(localStorage.getItem(KEY + '-flows')) ?? []) if (Array.isArray(f?.spots) && f.spots.length > 1 && f.spots.every(isSpot))
    addFlow(f.spots.map(([triangle, ...weights]) => ({ triangle, weights })), { amount: within(f.amount, 100, FLOW.amount), speed: within(f.speed, 3, FLOW.speed), color: isColor(f.color) ? f.color : FLOW.color });
} catch {}
// The chakras are placed by measuring the standing body.
{
  const surface = (y, side) => { let z = -9; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - y) < .012 && Math.abs(P[i]) < .02) z = Math.max(z, side * P[i + 2]); return side * z; };
  const onSpine = y => surface(y, -1) + .034, inHead = y => (surface(y, 1) + surface(y, -1)) / 2;
  const [top] = new THREE.Raycaster(new THREE.Vector3(.0005, H + 1, .03), new THREE.Vector3(0, -1, 0)).intersectObject(new THREE.Mesh(skins.stand), false);
  let saved = null, before = null;
  try { saved = JSON.parse(localStorage.getItem(KEY + '-chakras')); before = JSON.parse(localStorage.getItem(KEY)); } catch {}
  // the version with four built-in sensations kept three of these under other names
  const old = id => { const k = before?.[{ 'third-eye': 'forehead', heart: 'heart', crown: 'crown' }[id]]; return k && { on: k.on && k.amount > 0, strength: k.amount, speed: k.speed || undefined }; };
  CHAKRAS.forEach((c, i) => {
    const s = { ...saved?.[c.id] ?? old(c.id) }, y = c.height * H;
    // The version before the lotuses began with other effects and sizes. What was never changed gets the new ones.
    if (!saved?.lotus) { if (s.type === 'pressure') delete s.type; if (s.size === { 'third-eye': 1, heart: 1.5, solar: 1, sacral: 1, root: 1.3 }[c.id]) delete s.size; }
    const spot = c.id === 'crown' ? { triangle: top.faceIndex, weights: top.barycoord.toArray() } : { inner: at(y, c.id === 'third-eye' ? inHead(y) : onSpine(y)) };
    addPoint(spot, settings(s, c.type, c.size), { chakra: c, on: s.on !== false, phase: .62 + i * .06 });   // slightly out of step, so that the opening travels up
  });
}
let close = false, closeTo = null, angle = .42, move = null;
const wholeDistance = () => { const t = Math.tan(camera.fov * Math.PI / 360); return nextPose === 'sit' ? Math.max(TOP.sit * .74 / t, .60 / t / camera.aspect) : Math.max(H * .60 / t, .40 / t / camera.aspect); };
const around = path => { const ball = new THREE.Sphere().setFromPoints(path); return [ball.center, Math.max(.9, ball.radius * 4.6)]; };
function look(jump) {
  const own = close && closeTo;   // a point, a chakra or a flow
  const [place, base] = own ? closeTo.spots ? around(pathIn(closeTo.spots, nextPose)) : [whereIs(closeTo, nextPose, new THREE.Vector3()), .9] : close ? upperBody : [at(nextPose === 'sit' ? TOP.sit * .56 : H * .545, 0), 0];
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
  const whole = camera.aspect; camera.aspect = w / h; camera.updateProjectionMatrix(); laid = false;
  U.sharp.value = sharp; U.scale.value = h * sharp / Math.tan(camera.fov * Math.PI / 360) / 1.0;
  if (Math.abs(whole - camera.aspect) > .001 && !close) look(true);
}
const watch = new ResizeObserver(size); watch.observe($('view').parentElement);

// ---------- Controls ----------
const view = $('view');
$('list').innerHTML = CHAKRAS.map(c => `<div class="row" data-id="${c.id}" style="--k:${c.color}"><button class="name" id="pick-${c.id}">${c.name}</button><button class="sw" id="on-${c.id}" role="switch" aria-label="${c.name}"><i></i></button></div>`).join('');
const chakra = id => points.find(p => p.chakra?.id === id);
const chosen = () => current ?? flow, alone = () => !!flow || !!current && !current.chakra;   // a chakra leaves the panel as it is
function paint() {
  for (const row of document.querySelectorAll('.row')) { const p = chakra(row.dataset.id), on = p === current;
    row.classList.toggle('sel', on); row.children[0].setAttribute('aria-pressed', on); row.children[1].setAttribute('aria-checked', p.on); }
  paintPoint(); paintRing();
  view.classList.toggle('drawing', drawing);
  listing &&= !drawing && placed().length + drawn().length > 0; $('placements').hidden = !listing; if (listing) paintList();
  $('list').hidden = listing;
  $('point').parentElement.classList.toggle('bare', alone() && !listing);
  $('pose').textContent = nextPose === 'sit' ? 'Stand' : 'Sit'; $('v-close').textContent = close ? 'Whole' : 'Closer'; $('play').textContent = playing ? 'Pause' : 'Play';
}
// The switch turns a chakra on or off. Its name selects it, so that the ring of controls opens around it.
$('list').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  const p = chakra(b.parentElement.dataset.id); flow = null; draw(false);
  if (b.classList.contains('sw')) { p.on = !p.on; if (!p.on && current === p) current = null; }
  else { p.on = true; current = current === p ? null : p; if (current) show(p); }
  paint(); savePoints(); });
for (const [id, a] of [['v-front', 0], ['v-side', Math.PI / 2], ['v-back', Math.PI]]) $(id).addEventListener('click', () => { angle = a; look(); });
$('v-close').addEventListener('click', () => { angle = controls.getAzimuthalAngle(); close = !close; closeTo = current ?? flow; look(); paint(); });
$('pose').addEventListener('click', () => { nextPose = nextPose === 'sit' ? 'stand' : 'sit'; angle = controls.getAzimuthalAngle(); look(); paint();
  try { localStorage.setItem(KEY + '-pose', nextPose); } catch {} });
$('play').addEventListener('click', () => { playing = !playing; paint(); });

// ---------- Placing and selecting points ----------
// Only a press that stays still counts as a tap. Anything that travels, or uses a second finger, only turns and zooms.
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
// The point or chakra under a finger. A chakra inside the body can be picked from every side, but a point on the skin goes
// first, and while such a point is selected the tap is left to move it. The selected one is left out: tapping close to it nudges it.
const seen = new THREE.Vector3(), eye = new THREE.Vector3();
function pointUnder(x, y, slack) {
  const box = $('view').getBoundingClientRect(), perMetre = box.height / 2 / Math.tan(camera.fov * Math.PI / 360);
  let best = null, least = 2;
  for (const p of points) { if (p === current || p.gone || !p.on || p.inner && current && !current.chakra) continue;
    figure.localToWorld(seen.copy(p.u.spotAt.value)); const away = seen.distanceTo(eye.setFromMatrixPosition(camera.matrixWorld));
    const way = seen.clone().sub(eye).normalize();
    seen.project(camera); const d = Math.hypot((seen.x + 1) / 2 * box.width + box.left - x, (1 - seen.y) / 2 * box.height + box.top - y) / Math.max(slack, .022 * p.size * perMetre / away);
    if (d >= 1 || d + (p.inner ? 1 : 0) >= least) continue;
    ray.set(eye, way); if (!p.inner) { const [hit] = ray.intersectObject(bodies[2], false); if (hit && hit.distance < away - .03) continue; }   // behind other skin
    least = d + (p.inner ? 1 : 0); best = p; }
  return best;
}
// The drawn flow under a finger. All of its glow counts, because that is what looks like the flow. Through the body, where
// the glow is faint, and while a point is selected, which may be moved close to a flow, only the middle of it does.
// Also tells how far along the flow the finger is, from 0 to 1.
function flowUnder(x, y, touch) {
  const box = view.getBoundingClientRect(), perMetre = box.height / 2 / Math.tan(camera.fov * Math.PI / 360);
  const spot = new THREE.Vector2(x, y), a = new THREE.Vector2(), b = new THREE.Vector2(), side = new THREE.Vector2(), narrow = touch ? 13 : 9, wide = touch ? 22 : 16;
  const skinAt = skinUnder(x, y, 0), skin = skinAt && figure.localToWorld(onSkin(skinAt, pose, 'position', new THREE.Vector3()));
  let best = null, least = 2;
  eye.setFromMatrixPosition(camera.matrixWorld);
  for (const f of drawn()) f.path.forEach((p, i) => {
    figure.localToWorld(seen.copy(p)); const away = seen.distanceTo(eye), hidden = skin && skin.distanceTo(eye) < away - .07;
    seen.project(camera); a.copy(b); b.set((seen.x + 1) / 2 * box.width + box.left, (1 - seen.y) / 2 * box.height + box.top); if (!i) return;
    side.subVectors(b, a); const t = ((spot.x - a.x) * side.x + (spot.y - a.y) * side.y) / (side.lengthSq() || 1);
    const d = a.clone().addScaledVector(side, Math.min(1, Math.max(0, t))).distanceTo(spot) / (hidden || current ? narrow : Math.max(wide, .034 * perMetre / away));
    // a flow on the near side goes before one that shines through
    if (d < 1 && d + (hidden ? 1 : 0) < least) { least = d + (hidden ? 1 : 0); best = { flow: f, at: (i - 1 + Math.min(1, Math.max(0, t))) / (KNOTS - 1) }; } });
  return best;
}
// With a mouse, what a click would select lights up first.
let hovered = null;
function hover(e) {
  const free = e?.pointerType === 'mouse' && !e.buttons && !drawing && !test && nextPose === pose, point = free && pointUnder(e.clientX, e.clientY, 8);
  hovered = free && !point ? flowUnder(e.clientX, e.clientY, false)?.flow : null; if (hovered === flow) hovered = null;
  view.classList.toggle('pick', !!(point || hovered));
}

// ---------- Drawing a flow ----------
// After pressing Draw flow, one stroke on the body draws. A drag that starts beside the body, or two fingers, still turn it.
let stroke = null, tooShort = false, tooFar = false, onward = null, lastColor = FLOW.color;   // a new flow starts in the last colour chosen
// While continuing the selected flow, onward holds how many places it had before each new stroke, for Undo.
function draw(on, more = false) { if (!on) dropStroke(); drawing = on; onward = on && more ? [] : null; tooShort = tooFar = false; controls.enableRotate = true; controls.touches.TWO = on ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN; }
function dropStroke() { if (!stroke) return; const { flow: f, before } = stroke; stroke = null;
  if (before) { f.spots.length = before; route(f); } else f.gone = true; }
// The shortest way over the skin from one place to another, so that a flow can go on around the edge of the body or over the head.
const REACH = .5;
function skinWay(a, b) {
  const via = new Map(), far = walk(a, REACH, via), to = onSkin(b, 'stand', 'position', new THREE.Vector3());
  let v = null, least = REACH;
  for (let j = 0; j < 3; j++) { const w = T[b.triangle * 3 + j], d = (far.get(w) ?? 9) + corner.fromArray(P, w * 3).distanceTo(to); if (d < least) { least = d; v = w; } }
  if (v === null) return null;
  const way = [b];
  for (; v !== undefined; v = via.get(v)) { const i = T.indexOf(v); way.unshift({ triangle: Math.floor(i / 3), weights: [0, 1, 2].map(j => j === i % 3 ? 1 : 0) }); }
  return way;
}
// The next place must be close by over the skin, so that a stroke along an arm does not jump to the hip behind it.
const LEAP = .14;
function joined(a, b) {
  const far = walk(a, LEAP), to = onSkin(b, 'stand', 'position', new THREE.Vector3());
  return [0, 1, 2].some(j => { const v = T[b.triangle * 3 + j]; return (far.get(v) ?? 9) + corner.fromArray(P, v * 3).distanceTo(to) < LEAP; });
}
function extend(x, y, slack) {
  const { flow: f } = stroke, steps = Math.min(12, Math.ceil(Math.hypot(x - stroke.x, y - stroke.y) / 8)), from = [stroke.x, stroke.y], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 1; i <= steps; i++) {
    const found = skinUnder(from[0] + (x - from[0]) * i / steps, from[1] + (y - from[1]) * i / steps, i === steps ? slack : 0), end = f.spots.at(-1);
    if (found && onSkin(found, pose, 'position', a).distanceTo(onSkin(end, pose, 'position', b)) > .008 && joined(end, found)) f.spots.push(found);
  }
  stroke.x = x; stroke.y = y; route(f);
}
// Heard before the camera controls hear it, to keep them from turning the body during a stroke.
view.parentElement.addEventListener('pointerdown', e => {
  if (!drawing || e.target !== view) return;
  controls.enableRotate = true;
  if (!e.isPrimary) { dropStroke(); return; }
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || nextPose !== pose || test) return;
  const slack = e.pointerType === 'mouse' ? 4 : 12, found = skinUnder(e.clientX, e.clientY, slack); if (!found) return;
  dropStroke();
  const way = onward && skinWay(flow.spots.at(-1), found);
  if (onward && !way) { tooFar = true; tooShort = false; paint(); return; }   // this drag turns the body instead
  controls.enableRotate = false; move = null;
  stroke = { id: e.pointerId, x: e.clientX, y: e.clientY, slack, flow: onward ? flow : addFlow([found], { color: lastColor }), before: onward ? flow.spots.length : 0, from: 0 };
  if (way) { flow.spots.push(...way); route(flow); stroke.from = flow.u.len.value; }   // the bridge alone, from a stray tap, does not count
}, true);
view.addEventListener('pointermove', e => { if (stroke?.id === e.pointerId) extend(e.clientX, e.clientY, stroke.slack); });
view.addEventListener('pointerup', e => { if (stroke?.id !== e.pointerId) return;
  extend(e.clientX, e.clientY, stroke.slack); const f = stroke.flow;
  if (f.u.len.value - stroke.from < FLOW.shortest) { dropStroke(); controls.enableRotate = tooShort = true; tooFar = false; }
  else if (onward) { onward.push(stroke.before); stroke = null; tooShort = tooFar = false; controls.enableRotate = true; saveFlows(); }
  else { stroke = null; draw(false); flow = f; f.hold = 1; saveFlows(); }
  paint(); });
view.addEventListener('pointercancel', e => { if (stroke?.id === e.pointerId) { dropStroke(); controls.enableRotate = true; } });
$('draw').addEventListener('click', () => { current = flow = null; draw(!drawing); paint(); });
$('reverse').addEventListener('click', () => { if (!flow) return; flow.spots.reverse(); flow.hold = 1 - flow.hold; route(flow); saveFlows(); paint(); });
$('continue').addEventListener('click', () => { if (flow) draw(true, true); paint(); });
$('undo').addEventListener('click', () => { if (!onward?.length) return; dropStroke(); flow.spots.length = onward.pop(); route(flow); tooShort = tooFar = false; saveFlows(); paint(); });

function recolor(hex) { if (!flow) return; flow.color = lastColor = hex; flow.u.cE.value.copy(asLight(hex)); paint(); saveFlows(); }
$('color').addEventListener('input', e => recolor(e.target.value.toLowerCase()));

const fingers = new Set(); let press = null;
view.addEventListener('pointerdown', e => {
  if (e.isPrimary) fingers.clear();   // in case the end of an earlier touch was never reported
  fingers.add(e.pointerId); press = null;
  if (fingers.size > 1 || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || nextPose !== pose || test || drawing) return;
  const touch = e.pointerType !== 'mouse';
  // Looked up now, because the figure may still be turning when the finger lifts.
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, reach: touch ? 9 : 4, found: skinUnder(e.clientX, e.clientY, touch ? 14 : 4), point: pointUnder(e.clientX, e.clientY, touch ? 13 : 8),
    flow: flowUnder(e.clientX, e.clientY, touch) };
});
const travelled = e => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.reach) press = null; };
view.addEventListener('pointermove', e => { travelled(e); hover(e); });
view.addEventListener('pointerleave', () => hover());
view.addEventListener('pointerup', e => { travelled(e); fingers.delete(e.pointerId);
  if (press?.id === e.pointerId) {
    if (press.point) { current = press.point; flow = null; }
    else if (dial) dial = null;   // the first tap elsewhere only leaves the slider, so that a miss does not move the point
    else if (press.flow) { ({ flow } = press.flow); flow.hold = press.flow.at; current = null; }
    else if (!press.found || flow || current?.chakra) current = flow = null;
    else { if (current) place(current, press.found); else current = addPoint(press.found, latest); savePoints(); }
    hovered = null; listing = false; view.classList.remove('pick'); paint(); }
  press = null; });
view.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); press = null; });
let dial = null, laid = false;   // the setting that the ring shows, and whether the ring is in place
let latest = {};   // a new point starts as the same kind of point as the last one changed
function paintPoint() {
  const fine = matchMedia('(pointer: fine)').matches, tap = fine ? 'Click' : 'Tap', p = current, any = placed().length + drawn().length;
  const count = (n, one) => n ? [`${n} ${one}${n > 1 ? 's' : ''}`] : [];
  $('point').classList.toggle('sel', !!p || !!flow || drawing); $('done').hidden = !p && !flow; 
  $('undo').hidden = !onward; $('undo').disabled = !onward?.length;
  $('open-list').disabled = drawing || !any; $('open-list').setAttribute('aria-expanded', listing);
  $('draw').hidden = !!p || !!flow; $('draw').textContent = drawing ? 'Cancel' : 'Draw flow';
  [$('title').textContent, $('hint').textContent] = onward ? [tooFar ? 'Start nearer the circle' : tooShort ? 'Draw a longer line' : 'Go on from the circle', 'Drag beside it to turn']
    : drawing ? [tooShort ? 'Draw a longer line' : 'Draw on the body', 'Drag beside it to turn']
    : dial ? [DIALS[dial].name, DIALS[dial].text(chosen())] : p?.chakra ? [p.chakra.name, `${tap} beside it when done`] : p ? ['Your point', `${tap} the body to move it`] : flow ? ['Your flow', `${tap} beside it when done`]
    : [any ? [...count(placed().length, 'point'), ...count(drawn().length, 'flow')].join(', ') : 'Nothing placed yet', listing ? 'Choose one' : any ? `${tap} the body to add` : `${tap} to place a point`];
}
// ---------- The list of everything placed ----------
let listing = false;
// The name of a place, from where it is on the standing body. Left and right are the figure's own.
function placeName(spot) {
  const p = onSkin(spot, 'stand', 'position', new THREE.Vector3()), front = onSkin(spot, 'stand', 'normal', new THREE.Vector3()).z > 0;
  const f = p.y / H, x = Math.abs(p.x), side = name => `${p.x > 0 ? 'left' : 'right'} ${name}`;
  if (f > .975) return 'crown';
  if (f > .87) return !front ? 'back of head' : f > .935 ? 'forehead' : 'face';
  if (f > .835 && x < .08) return 'neck';
  if (f > .78 && x > .14) return side('shoulder');
  if (f > .44 && x > (f < .6 ? .19 : .16)) return side(f < .53 ? 'hand' : f < .63 ? 'forearm' : f < .68 ? 'elbow' : 'upper arm');
  if (f > .70) return front ? 'chest' : 'upper back';
  if (f > .55) return front ? 'belly' : 'lower back';
  if (f > (x > .05 ? .5 : .46)) return front ? 'lower belly' : 'seat';
  return side(f > .31 ? 'thigh' : f > .25 ? 'knee' : f > .05 ? 'lower leg' : 'foot');
}
function flowName({ spots }) { const from = placeName(spots[0]), to = placeName(spots.at(-1)); return from === to ? from : `${from} to ${to}`; }
const heatName = t => t <= -55 ? 'Cold' : t <= -15 ? 'Cool' : t < 15 ? 'Mild' : t < 75 ? 'Warm' : 'Hot';
let rows = [];
function paintList() {
  rows = [...placed(), ...drawn()];
  const top = $('placements').scrollTop;
  $('placements').replaceChildren(...rows.map((item, i) => { const b = document.createElement('button'), icon = document.createElement('i'), name = document.createElement('b'), where = document.createElement('span');
    b.dataset.row = i; b.setAttribute('aria-pressed', item === current || item === flow);
    icon.className = item.spots ? 'flow' : item.type; icon.style.setProperty('--k', css(item.spots ? item.u.cE.value : item.u.spotTint.value));
    name.textContent = item.spots ? 'Flow' : `${item.beat && EFFECTS[item.type].pulses ? 'Pulsing ' : ''}${(item.type === 'temperature' ? heatName(item.heat) : EFFECTS[item.type].name).toLowerCase()}`.replace(/^./, c => c.toUpperCase()); where.textContent = item.spots ? flowName(item) : placeName(item);
    b.append(icon, name, where); return b; }));
  $('placements').scrollTop = top;
}
// Turns the body only when the chosen item is on the side facing away, or when the view is close up.
function show(item) {
  const out = new THREE.Vector3(), n = new THREE.Vector3();
  if (item.spots) item.spots.forEach(s => out.add(onSkin(s, nextPose, 'normal', n).normalize())); else if (!item.inner) onSkin(item, nextPose, 'normal', out);
  out.y = 0; angle = controls.getAzimuthalAngle();
  const away = out.length() > (item.spots ? 1e-3 : .3) && out.normalize().dot(n.set(Math.sin(angle), 0, Math.cos(angle))) < .35;
  if (away) angle = Math.atan2(out.x, out.z);
  if (close) closeTo = item;
  if (away || close) look();
}
$('open-list').addEventListener('click', () => { listing = !listing; hovered = null; paint(); });
$('placements').addEventListener('click', e => { const item = rows[e.target.closest('button')?.dataset.row]; if (!item) return;
  current = item.spots ? null : item; flow = item.spots ? item : null; listing = false; hovered = null; show(item); paint(); });
// Pointing at a row lights its flow, or puts the ring on its point.
$('placements').addEventListener('pointerover', e => { if (e.pointerType === 'mouse') hovered = rows[e.target.closest('button')?.dataset.row] ?? null; });
$('placements').addEventListener('pointerleave', () => { hovered = null; });

$('done').addEventListener('click', () => { if (onward) { flow.hold = 1; draw(false); } else current = flow = null; paint(); });
function removeSelected() { (current ?? flow).gone = true; current = flow = null; savePoints(); saveFlows(); paint(); }

// ---------- The ring of controls around the selected point or flow ----------
// Pressing an icon turns the ring into a curved slider, or into the effects or colors to choose from. The point stays in the middle, so a finger never covers it.
const DIALS = {
  effect: { name: 'Effect', text: p => EFFECTS[p.type].name },
  color: { name: 'Flow color', text: f => COLORS.find(([, hex]) => hex === f.color)?.[0] ?? 'Your own' },
  amount: { name: 'Flow intensity', min: 0, max: 100, step: 1, get: f => f.amount, set: (f, v) => { f.amount = v; }, text: f => `${f.amount}%` },
  size: { name: 'Point size', min: 0, max: 100, step: 1, get: p => sizeSlider(p.size), set: (p, v) => { p.size = sizeAt(v); resize(p); }, text: p => `${Math.round(p.size * 8)} cm` },
  strength: { name: 'Point strength', ...STRENGTH, step: 1, get: p => p.strength, set: (p, v) => { p.strength = v; }, text: p => `${p.strength}%` },
  heat: { name: 'Temperature', ...HEAT, step: 1, get: p => p.heat, set: (p, v) => { p.heat = v; remember(p); tune(p); }, text: p => heatName(p.heat) },
  beat: { name: 'Pulses a minute', min: BEAT.still, max: BEAT.max, step: 4, get: p => p.beat || BEAT.still, set: (p, v) => { if (!p.beat) p.since = 0; p.beat = v < BEAT.min ? 0 : v; }, text: p => p.beat ? `${p.beat}` : 'Still' },
  speed: { name: 'Speed', ...SPEED, step: .1, get: p => p.speed, set: (p, v) => { p.speed = v; }, text: p => p.speed ? `${p.speed.toFixed(1)}×` : 'Still' },
  duty: { name: 'Duty cycle', ...DUTY, step: 5, get: p => p.duty, set: (p, v) => { p.duty = v; }, text: p => `${p.duty}%` },
};
const remember = p => { if (!p.chakra) latest = { type: p.type, heat: p.heat }; };
const ICON = 22, GAP = 48, QUARTER = Math.PI / 2;   // half an icon and the least distance between two, in pixels
$('own-color').insertAdjacentHTML('beforebegin', COLORS.map(([name, hex]) => `<button data-color="${hex}" aria-label="${name}" title="${name}" style="--k:${hex}"><i></i></button>`).join(''));
const ring = $('ring'), icons = [...ring.querySelectorAll('button, label')], here = new THREE.Vector2(-1, -1), spot = new THREE.Vector3();
let ringOf = null, rest = 0, arc = { from: 0, to: 1, radius: 72 };
// Where the point is on the screen, or the place where the flow was tapped. If it is outside the picture, the ring stays at the nearest edge.
function onScreen(p, to) {
  const box = view.getBoundingClientRect(); camera.updateMatrixWorld(); figure.localToWorld(spot.copy(p.spots ? p.path[Math.round(p.hold * (KNOTS - 1))] : p.u.spotAt.value)).project(camera);
  const within = (v, size) => Math.min(size - 12, Math.max(12, v));
  return to.set(box.left + within((spot.x + 1) / 2 * box.width, box.width), box.top + within((1 - spot.y) / 2 * box.height, box.height));
}
const touches = (rect, x, y) => Math.hypot(x - Math.min(rect.right, Math.max(rect.left, x)), y - Math.min(rect.bottom, Math.max(rect.top, y))) < ICON + 2;
// The part of a circle around the point that is on the screen and clear of the other buttons. Near an edge it is a fan that
// opens to the free side, in a wider circle if needed, so the icons never cover the point.
function freeArc(x, y, n) {
  const aside = $('point').parentElement, below = aside.getBoundingClientRect().top >= view.getBoundingClientRect().bottom - 1;
  const taken = [$('views'), below && alone() ? $('point') : aside].map(e => e.getBoundingClientRect()), N = 120, turn = 2 * Math.PI / N;
  let best = null;
  for (const radius of [72, 84, 98, 114, 130, 144]) {
    const free = Array.from({ length: N }, (_, i) => { const a = x + radius * Math.cos(i * turn), b = y + radius * Math.sin(i * turn);
      return a > ICON + 2 && b > ICON + 2 && a < innerWidth - ICON - 2 && b < innerHeight - ICON - 2 && !taken.some(r => touches(r, a, b)); });
    if (free.every(Boolean)) return { radius, whole: true };
    let from = 0, most = 0;
    for (let i = 0, run = 0; i < 2 * N; i++) { run = free[i % N] ? run + 1 : 0; if (run > most) { most = run; from = i - run + 1; } }
    const room = Math.max(0, most - 1) * turn, short = (n - 1) * 2 * Math.asin(GAP / 2 / radius) - room;   // room for all icons
    if (!best || short < best.short) best = { radius, from: from * turn, to: from * turn + room, short };
    if (short <= 0) break;
  }
  return best.short < .5 ? best : { radius: 72, whole: true };
}
const put = (b, angle, radius) => { b.style.setProperty('--x', `${radius * Math.cos(angle)}px`); b.style.setProperty('--y', `${radius * Math.sin(angle)}px`); };
const line = (from, to, radius) => { const at = a => `${(radius * Math.cos(a)).toFixed(2)} ${(radius * Math.sin(a)).toFixed(2)}`, mid = (from + to) / 2;
  return `M${at(from)}A${radius} ${radius} 0 0 1 ${at(mid)}A${radius} ${radius} 0 0 1 ${at(to)}`; };
// Along an arc that a clockwise turn would follow downwards or to the left, things run the other way.
const backwards = middle => -Math.sin(middle) - Math.cos(middle) < -1e-6;
const sliding = () => dial && !!DIALS[dial].get;
function layRing() {
  const shown = icons.filter(b => !b.hidden), n = shown.length, { radius, whole, from, to } = freeArc(here.x, here.y, Math.max(6, n));   // at least six, so that the ring keeps its size
  if (sliding()) {
    // the slider, and beside it the button that leads back
    const space = 2 * Math.asin(GAP / 2 / radius);
    if (whole) { arc = { from: -QUARTER - 2.45, to: -QUARTER + 2.45, radius }; put($('dial-done'), QUARTER, radius); }
    else { const last = Math.sin(to) >= Math.sin(from); arc = { from: from + (last ? 0 : space), to: to - (last ? space : 0), radius }; put($('dial-done'), last ? to : from, radius); }
    arc.flip = backwards((arc.from + arc.to) / 2); $('grab').setAttribute('d', line(arc.from, arc.to, radius)); drawDial();
  } else if (whole) shown.forEach((b, i) => put(b, QUARTER + (i + 1) * 2 * Math.PI / n, radius));   // the last one, usually Remove or Back, is at the bottom
  else { const middle = (from + to) / 2, apart = Math.min((to - from) / (n - 1), 2 * Math.PI / n) * (backwards(middle) ? -1 : 1);
    shown.forEach((b, i) => put(b, middle + (i - (n - 1) / 2) * apart, radius)); }
  $('guide').setAttribute('d', whole ? line(0, 2 * Math.PI, radius) : line(from, to, radius));
  const box = $('fps').getBoundingClientRect(); $('fps').classList.toggle('under', touches(box, here.x, here.y) || Array.from({ length: 36 }, (_, i) => i / 36 * 2 * Math.PI)
    .some(a => (whole || (a - from + 4 * Math.PI) % (2 * Math.PI) <= to - from) && touches(box, here.x + radius * Math.cos(a), here.y + radius * Math.sin(a))));
  laid = true;
}
function drawDial() {
  const { min, max, get } = DIALS[dial], t = (get(chosen()) - min) / (max - min), { from, to, radius, flip } = arc, at = t => flip ? to + (from - to) * t : from + (to - from) * t;
  const piece = (a, b, color) => `<path d="${line(Math.min(at(a), at(b)), Math.max(at(a), at(b)), radius)}" style="stroke:${color}"/>`, parts = 32;
  $('track').innerHTML = dial === 'heat' ? Array.from({ length: parts }, (_, i) => piece(i / parts, Math.min(1, (i + 1.15) / parts), css(heatTint((i + .5) / parts * 2 - 1)))).join('')
    : piece(0, 1, '#40524e') + (t > 0 ? piece(0, t, flow ? css(asLight(flow.color)) : PRESSURE) : '');
  $('thumb').setAttribute('cx', radius * Math.cos(at(t))); $('thumb').setAttribute('cy', radius * Math.sin(at(t)));
}
function paintRing() {
  const p = chosen(); if (ringOf !== p) { dial = null; ringOf = p; }
  laid = false; if (!p) return;
  const slider = sliding();
  if (flow) {
    const shown = dial === 'color' ? ['own-color', 'dial-done'] : dial ? ['dial-done'] : ['flow-color', 'amount', 'speed', 'reverse', 'continue', 'ring-remove'];
    for (const b of icons) { const { color } = b.dataset; b.hidden = color ? dial !== 'color' : !shown.includes(b.id || b.dataset.dial); if (color) b.setAttribute('aria-pressed', color === flow.color); }
    $('flow-color').firstChild.style.setProperty('--k', css(asLight(flow.color))); $('color').value = flow.color; $('own-color').classList.toggle('on', !COLORS.some(([, hex]) => hex === flow.color));
  } else paintIcons(p);
  for (const id of ['track', 'grab', 'thumb']) $(id).style.display = slider ? '' : 'none';
  $('guide').style.display = slider ? 'none' : ''; $('dial').hidden = !slider; if (!slider) return;
  const { name, min, max, step, get, text } = DIALS[dial]; Object.assign($('dial'), { min, max, step }); $('dial').value = get(p);
  $('dial').setAttribute('aria-label', name); $('dial').setAttribute('aria-valuetext', text(p));
}
// The icons of a point or chakra.
const forFlow = b => !!b.dataset.color || ['flow-color', 'own-color', 'reverse', 'continue'].includes(b.id) || b.dataset.dial === 'amount';
function paintIcons(p) {
  const { pulses } = EFFECTS[p.type], first = $('kind').firstChild;
  first.className = p.type; first.style.setProperty('--k', css(p.u.spotTint.value)); $('kind').setAttribute('aria-label', `Effect: ${EFFECTS[p.type].name}`); $('kind').title = 'Effect';
  const fits = { strength: p.type !== 'temperature', heat: p.type === 'temperature', beat: !!pulses, duty: !!(pulses && p.beat), speed: !pulses };
  for (const b of icons) { const { dial: d, effect } = b.dataset;
    b.hidden = forFlow(b) || (effect ? dial !== 'effect' : b.id === 'dial-done' ? !dial : !!dial || !(fits[d] ?? true) || b.id === 'ring-remove' && !!p.chakra);
    if (effect) { b.setAttribute('aria-pressed', effect === p.type); if (effect !== 'temperature') b.firstChild.style.setProperty('--k', p.chakra?.color ?? EFFECTS[effect].color); } }
}
// The ring steps aside while the figure turns, and comes back once its place holds still. It is away while a flow is drawn on.
function stepRing(dt) {
  const free = chosen() && !drawing && !listing && !test && nextPose === pose;
  if (free) { const { x, y } = here; onScreen(chosen(), here); rest = Math.hypot(here.x - x, here.y - y) > .3 ? 0 : rest + dt; ring.style.transform = `translate(${here.x}px,${here.y}px)`; if (!rest) laid = false; }
  const on = free && (rest > .1 || held !== null); if (on && !laid) layRing();
  ring.classList.toggle('on', !!on); if (!on) $('fps').classList.remove('under');
}
ring.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !chosen() || b.id === 'reverse' || b.id === 'continue') return;   // those two are heard where flows are drawn
  if (b.id === 'ring-remove') return removeSelected();
  if (b.dataset.effect) { current.type = b.dataset.effect; remember(current); tune(current); savePoints(); paint(); return; }   // the choice stays open, to try them one by one
  if (b.dataset.color) return recolor(b.dataset.color);
  const before = dial; dial = b.dataset.dial ?? null; paint();
  (sliding() ? $('dial') : dial ? icons.find(i => dial === 'color' ? i.dataset.color === flow.color : i.dataset.effect === current.type) : icons.find(i => i.dataset.dial === before))?.focus({ preventScroll: true }); });
ring.addEventListener('keydown', e => { if (e.key === 'Escape' && dial) $('dial-done').click(); });
$('dial').addEventListener('input', e => { if (!chosen() || !sliding()) return; DIALS[dial].set(chosen(), +e.target.value); paint(); if (flow) saveFlows(); else savePoints(); });
let held = null, heldAt = 0;   // the finger on the slider, and how far along it is
function drag(e, first) {
  const { from, to, flip } = arc, middle = (from + to) / 2, a = Math.atan2(e.clientY - here.y, e.clientX - here.x) - middle;
  let t = Math.min(1, Math.max(0, Math.atan2(Math.sin(a), Math.cos(a)) / (to - from) + .5)); if (flip) t = 1 - t;
  if (!first && Math.abs(t - heldAt) > .5) t = Math.round(heldAt);   // past one end it stays there, instead of jumping to the other
  heldAt = t; const input = $('dial'); input.value = +input.min + t * (input.max - input.min); input.dispatchEvent(new Event('input'));
}
$('grab').addEventListener('pointerdown', e => { if (e.button !== 0 || held !== null) return; held = e.pointerId; $('grab').setPointerCapture(held); ring.classList.add('held'); drag(e, true); });
$('grab').addEventListener('pointermove', e => { if (e.pointerId === held) drag(e); });
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) $('grab').addEventListener(end, e => { if (e.pointerId === held) { held = null; ring.classList.remove('held'); } });
// On a phone the emptied panel looks like part of the stage, so a tap there does what a tap beside the body does.
$('point').parentElement.addEventListener('click', e => { if (e.target !== e.currentTarget || !alone() || drawing || listing) return; if (dial) dial = null; else current = flow = null; paint(); });

// ---------- Speed readout and test ----------
let frames = 0, since = 0, slowSeconds = 0, test = null;
$('test').addEventListener('click', () => { if (test) return;
  draw(false); paint();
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
let breathing = .25;
function step(dt) {
  if (playing) breathing = (breathing + dt / 5) % 1;   // one breath every five seconds
  U.breath.value = .5 - .5 * Math.cos(breathing * 2 * Math.PI);
  // changing pose: the figure fades out, moves, and fades back in
  U.show.value = nextPose !== pose ? Math.max(0, U.show.value - dt * 4) : Math.min(1, U.show.value + dt * 2.5);
  if (nextPose !== pose && U.show.value === 0) wear(nextPose);
  stepPoints(dt); stepFlows(dt);
  glide(dt); controls.update(); stepRing(dt); renderer.render(scene, camera);
}
let last = 0;
function loop(now) { const ms = now - last; last = now; if (ms < 1000) { step(Math.min(ms, 100) / 1000); measure(ms); } requestAnimationFrame(loop); }

paint(); size(); look(true); renderer.compile(scene, camera); $('msg').textContent = '';
if (window.__still) window.__still({ camera, controls, placed, current: () => current, flows, flow: () => flow, step, chakra, wear, look, set: o => { if ('close' in o) close = o.close; if ('angle' in o) angle = o.angle; if ('current' in o) current = o.current; closeTo = current; look(true); paint(); } });
else requestAnimationFrame(loop);
