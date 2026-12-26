// What sits in the bottom of the jar: drainage, barrier, charcoal, soil, stones and wood.
import * as THREE from 'three';
import { rng, noise3, fbm, clamp, lerp, smooth } from './noise.js';
import { surface } from './textures.js';
import { natural } from './foliage.js';

const pebbleCache = new Map();
function pebble(kind, v) {
  const key = kind + v; if (pebbleCache.has(key)) return pebbleCache.get(key);
  const g = new THREE.IcosahedronGeometry(1, kind === 'chip' ? 1 : 3), P = g.attributes.position, p = new THREE.Vector3(), s = v * 9.7 + 2;
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); let k = 1;
    if (kind === 'leca') k = 1 + 0.10 * noise3(p.x * 1.6 + s, p.y * 1.6, p.z * 1.6) + 0.035 * noise3(p.x * 7, p.y * 7 + s, p.z * 7);
    else if (kind === 'gravel') { k = 1 + 0.32 * noise3(p.x * 1.1 + s, p.y * 1.1, p.z * 1.1) + 0.05 * noise3(p.x * 4 + s, p.y * 4, p.z * 4); }
    else k = 1 + 0.75 * noise3(p.x * 1.3 + s, p.y * 1.3, p.z * 1.3);
    p.multiplyScalar(k); if (kind === 'gravel') p.y *= 0.7; P.setXYZ(i, p.x, p.y, p.z); }
  if (kind !== 'chip') { const m = weld(g); pebbleCache.set(key, m); return m; }
  g.computeVertexNormals(); pebbleCache.set(key, g); return g;
}
function weld(g) { // icosahedra come as loose triangles; share corners so they shade smoothly
  const P = g.attributes.position, U = g.attributes.uv, map = new Map(), pos = [], uv = [], idx = [];
  for (let i = 0; i < P.count; i++) { const k = `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`; let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(P.getX(i), P.getY(i), P.getZ(i)); uv.push(U.getX(i), U.getY(i)); } idx.push(j); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setIndex(idx); o.computeVertexNormals(); return o;
}

export const DRAIN = {
  leca: { kind: 'leca', r: [0.13, 0.2], cols: ['#a4603c', '#b87247', '#8d4f33', '#9f6a4a'], rough: 0.95, back: '#3a2015' },
  gravel: { kind: 'gravel', r: [0.1, 0.17], cols: ['#b9ab96', '#8f8576', '#d2c9b8', '#75685b', '#a58c70', '#5e5a55'], rough: 0.6, back: '#2b2621' },
  black: { kind: 'gravel', r: [0.09, 0.14], cols: ['#26282a', '#33363a', '#1b1c1e'], rough: 0.45, back: '#0b0b0c' },
};
export const SOILS = {
  tropical: { tex: ['soil', { a: '#2a1d16', b: '#443124', p: [0.012, 0.22, 1, 0], bump: 2.0 }], crumbs: ['#3b291d', '#54402c', '#2a1c14', '#6a4a2e', '#7a5636'], perl: 0.02, bark: 0.2 },
  potting: { tex: ['soil', { a: '#241a14', b: '#3b2c20', p: [0.05, 0.1, 1, 0], bump: 1.8 }], crumbs: ['#2c2018', '#3a2a1e', '#1e1510'], perl: 0.12, bark: 0.06 },
  gritty: { tex: ['soil', { a: '#6a5540', b: '#8f7a5e', p: [0.2, 0.12, 1.25, 0], bump: 2.0 }], crumbs: ['#8a765c', '#5a4735', '#a8957a', '#6e5c48'], perl: 0.2, bark: 0.05 },
};
export const TOPS = { none: null, sand: ['sand', { a: '#d9c39a', b: '#b08f62', size: 1024, bump: 1.0 }], pebbles: null };

/** Heights of each layer, front to back, in inches above the table. */
export function layerStack(b, d) {
  const y0 = d.floor, dr = y0 + b.drain.depth, bar = dr + (b.barrier !== 'none' ? 0.05 : 0), ch = bar + b.charcoal;
  const y = (z) => ch + b.soil.depth + b.soil.slope * clamp(0.5 - z / (2 * d.inner));
  return { y0, drainTop: dr, barTop: bar, charTop: ch, soilFront: ch + b.soil.depth, soilBack: ch + b.soil.depth + b.soil.slope, soilY: y };
}
export function groundFn(b, d, stage = 99) {
  const L = layerStack(b, d);
  return (x, z) => {
    if (stage < 4) return stage < 1 ? d.floor : stage < 2 ? L.drainTop : stage < 3 ? L.barTop : L.charTop;
    const rough = 0.09 * fbm(x * 0.9 + 4, z * 0.9, b.seed || 1, 4), rim = smooth(d.inner * 0.75, d.inner, Math.hypot(x, z)) * 0.03; return L.soilY(z) + rough - rim;
  };
}

function shell(kind, r, cols, R, y0, y1, seed, material, group, fill = 1) {
  const rd = rng(seed), H = y1 - y0; if (H < 0.03) return; const mean = (r[0] + r[1]) / 2, nv = kind === 'chip' ? 5 : 4, lists = Array.from({ length: nv }, () => []), depth = 2;
  const rows = Math.max(1, Math.round((H / (mean * 1.55)))), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  for (let k = 0; k < depth; k++) { const RR = R - mean * (0.95 + k * 1.5), n = Math.round((2 * Math.PI * RR) / (mean * 1.85) * fill); for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const s = rd.range(r[0], r[1]), a = ((i + (j % 2) * 0.5 + rd.range(-0.28, 0.28)) / n) * 6.2832, rr = Math.min(R - s * 0.98, RR + rd.range(-0.3, 0.3) * mean), y = Math.min(y1 - s * 0.55, y0 + s * 0.8 + (j / Math.max(1, rows)) * H + rd.range(-0.2, 0.2) * mean); e.set(rd() * 6, rd() * 6, rd() * 6); lists[Math.floor(rd() * nv)].push([Math.sin(a) * rr, y, Math.cos(a) * rr, s, q.setFromEuler(e).clone(), c.set(rd.pick(cols)).multiplyScalar(rd.range(0.75, 1.2)).clone()]); } }
  // the top surface too, for the build steps when nothing covers it yet
  const top = Math.round((Math.PI * R * R) / (mean * mean * 3.1) * fill); for (let i = 0; i < top; i++) { const rr = Math.sqrt((i + 0.5) / top) * (R - mean), a = i * 2.39996, s = rd.range(r[0], r[1]); e.set(rd() * 6, rd() * 6, rd() * 6); lists[Math.floor(rd() * nv)].push([Math.sin(a) * rr, y1 - s * rd.range(0.55, 0.9), Math.cos(a) * rr, s, q.setFromEuler(e).clone(), c.set(rd.pick(cols)).multiplyScalar(rd.range(0.75, 1.2)).clone()]); }
  lists.forEach((l, v) => { if (!l.length) return; const m = new THREE.InstancedMesh(pebble(kind, v), material, l.length); l.forEach((o, i) => { M.compose(new THREE.Vector3(o[0], o[1], o[2]), o[4], new THREE.Vector3(o[3], o[3], o[3])); m.setMatrixAt(i, M); m.setColorAt(i, o[5]); }); group.add(m); });
}
const std = (o, n) => natural(new THREE.MeshPhysicalMaterial(o), n);
const cylinder = (R, y0, y1, mat, seg = 72) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Math.max(0.01, y1 - y0), seg, 1), mat); m.position.y = (y0 + y1) / 2; return m; };

export function buildGround(renderer, b, d, { stage = 99, wet = 0, detail = 1 } = {}) {
  const G = new THREE.Group(), R = d.inner - 0.015, L = layerStack(b, d), rd = rng(77 + (b.seed || 1));
  if (stage >= 1 && b.drain.depth > 0.02) { const D = DRAIN[b.drain.type]; const t = surface(renderer, 'rock', { a: '#fff', b: '#cfcfcf', c: '#e8e8e8', bump: 1.2 }); shell(D.kind, D.r, D.cols, R, L.y0, L.drainTop, 5, std({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: D.rough }, {}), G); G.add(cylinder(R - D.r[1] * 2.4, L.y0, L.drainTop - 0.12, std({ color: D.back, roughness: 1 }, {}))); }
  if (stage >= 2 && b.barrier !== 'none') { const mossy = b.barrier === 'sphagnum'; const m = std({ color: mossy ? '#a58d5c' : '#1e2422', roughness: 0.9 }, {}); G.add(cylinder(R - 0.005, L.drainTop - (mossy ? 0.05 : 0.0), L.barTop, m, 96));
    if (mossy) { const rs = rng(3), pts = []; for (let i = 0; i < 900; i++) { const a = rs() * 6.283, rr = rs() < 0.5 ? R - 0.02 : Math.sqrt(rs()) * R, y = L.drainTop + rs.range(-0.06, 0.07); pts.push([Math.sin(a) * rr, y, Math.cos(a) * rr, a + rs.range(1.1, 2)]); } const g = new THREE.CylinderGeometry(0.012, 0.006, 0.3, 4), im = new THREE.InstancedMesh(g, std({ color: '#c3a971', roughness: 0.9 }, {}), pts.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); pts.forEach((p, i) => { e.set(1.57 + rs.range(-0.3, 0.3), 0, p[3], 'YXZ'); e.y = p[3]; q.setFromEuler(e); M.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, M); }); G.add(im); } }
  if (stage >= 3 && b.charcoal > 0.02) { shell('chip', [0.055, 0.1], ['#161718', '#232527', '#0e0f10', '#2e3032'], R, L.barTop, L.charTop, 9, std({ roughness: 0.42, color: '#fff' }, {}), G); G.add(cylinder(R - 0.16, L.barTop, L.charTop - 0.05, std({ color: '#0b0b0b', roughness: 1 }, {}))); }
  if (stage >= 4) {
    const so = SOILS[b.soil.type], t = surface(renderer, so.tex[0], { size: 1024, ...so.tex[1] }), w = { value: wet * 0.55 }, col = new THREE.Color(1, 1, 1).multiplyScalar(lerp(1.25, 0.72, wet)); const g = groundFn(b, d, stage), h = (x, z) => g(x, z) - L.charTop;
    const mat = std({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 1, color: col, specularIntensity: 0.5 }, { wet: w });
    const NR = 40, NA = 96, pos = [], uv = [], idx = []; for (let i = 0; i <= NR; i++) for (let k = 0; k <= NA; k++) { const rr = (i / NR) * R, a = (k / NA) * 6.2832, x = Math.sin(a) * rr, z = Math.cos(a) * rr; pos.push(x, L.charTop + h(x, z), z); uv.push(x / 2.4, z / 2.4); if (i < NR && k < NA) { const q = i * (NA + 1) + k; idx.push(q, q + NA + 1, q + 1, q + 1, q + NA + 1, q + NA + 2); } }
    const base = pos.length / 3; for (let j = 0; j <= 1; j++) for (let k = 0; k <= NA; k++) { const a = (k / NA) * 6.2832, x = Math.sin(a) * R, z = Math.cos(a) * R, y = j ? L.charTop + h(x, z) : L.charTop - 0.03; pos.push(x, y, z); uv.push((k / NA) * Math.round((2 * Math.PI * R) / 2.4), y / 2.4); if (!j && k < NA) { const q = base + k; idx.push(q, q + 1, q + NA + 1, q + 1, q + NA + 2, q + NA + 1); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); const soil = new THREE.Mesh(geo, mat); soil.name = 'soil'; G.add(soil);
    const n = Math.round(1700 * detail), im = new THREE.InstancedMesh(pebble('chip', 1), std({ roughness: 0.95, color: col }, { wet: w }), n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    for (let i = 0; i < n; i++) { const side = i % 5 < 2, a = rd() * 6.283, rr = side ? R - 0.02 : Math.sqrt(rd()) * (R - 0.05), x = Math.sin(a) * rr, z = Math.cos(a) * rr, ty = L.charTop + h(x, z), y = side ? lerp(L.charTop, ty, rd()) : ty, k = rd(); const pe = k < so.perl, bk = !pe && k < so.perl + so.bark, s = pe ? rd.range(0.02, 0.045) : rd.range(0.015, 0.05); e.set(rd() * 6, rd() * 6, rd() * 6); M.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), new THREE.Vector3(s, bk ? s * 0.45 : s * 0.8, bk ? s * 2.4 : s)); im.setMatrixAt(i, M); c.set(pe ? '#ddd8cc' : bk ? rd.pick(['#7a4d2c', '#5d3a22', '#8d5f38']) : rd.pick(so.crumbs)); im.setColorAt(i, c); } G.add(im);
    if (stage >= 7 && b.top === 'sand') { const ts = surface(renderer, ...TOPS.sand), g2 = geo.clone(), P = g2.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); if (i < base + NA + 1 && i >= base) P.setY(i, L.charTop + h(x, z) - 0.02); else P.setY(i, L.charTop + h(x, z) + 0.12 + 0.02 * noise3(x * 2, z * 2)); const r = Math.hypot(x, z); if (r > R - 0.02) { P.setX(i, x * (1 + 0.004)); P.setZ(i, z * (1 + 0.004)); } } g2.computeVertexNormals(); const sm = new THREE.Mesh(g2, std({ map: ts.map, normalMap: ts.normalMap, roughness: 0.9 }, {})); G.add(sm); }
    if (stage >= 7 && b.top === 'pebbles') { const cols = ['#8d877c', '#5d5a55', '#b5ab9a', '#3f3f40', '#a08a6e'], N = 620, lists = [[], [], [], []]; for (let i = 0; i < N; i++) { const rr = Math.sqrt((i + 0.5) / N) * (R - 0.07), a = i * 2.39996 + rd() * 0.3, x = Math.sin(a) * rr, z = Math.cos(a) * rr; lists[i % 4].push([x, L.charTop + h(x, z) + 0.03, z, rd.range(0.06, 0.12)]); } const tr = surface(renderer, 'rock', { a: '#fff', b: '#cfcfcf', c: '#e8e8e8', bump: 1.2 }), pm = std({ map: tr.map, roughness: 0.55 }, {}); lists.forEach((l, v) => { const m = new THREE.InstancedMesh(pebble('gravel', v), pm, l.length); l.forEach((o, i) => { e.set(rd.range(-0.5, 0.5), rd() * 6, rd.range(-0.5, 0.5)); M.compose(new THREE.Vector3(o[0], o[1], o[2]), q.setFromEuler(e), new THREE.Vector3(o[3], o[3], o[3])); m.setMatrixAt(i, M); m.setColorAt(i, c.set(rd.pick(cols)).multiplyScalar(rd.range(0.8, 1.15))); }); G.add(m); }); }
  }
  G.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; } });
  return G;
}

// ---- stones and wood ----------------------------------------------------------
export const HARD = {
  river: { name: 'River stone', size: 0.62, sink: 0.3 }, slate: { name: 'Slate shards', size: 0.8, sink: 0.18 }, dragon: { name: 'Dragon stone', size: 0.85, sink: 0.2 },
  drift: { name: 'Driftwood branch', size: 1, sink: 0.05 }, cork: { name: 'Cork bark slab', size: 1, sink: 0.05 },
};
function rockGeo(kind, seed) {
  const g = new THREE.IcosahedronGeometry(1, 26), P = g.attributes.position, p = new THREE.Vector3(), s = seed * 3.7;
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); const a = p.x, b = p.y, c = p.z; let k = 1;
    if (kind === 'river') { k = 1 + 0.16 * noise3(a * 0.9 + s, b * 0.9, c * 0.9); p.multiplyScalar(k); p.y *= 0.62; p.x *= 1.18; }
    else if (kind === 'dragon') { let pits = 0; for (let q = 1; q < 4; q++) { const n = noise3(a * 2.1 * q + s, b * 2.1 * q, c * 2.1 * q + q); pits += Math.pow(1 - Math.abs(n), 6) * 0.17 / q; } k = 1 + 0.45 * noise3(a * 1.1 + s, b * 1.1, c * 1.1) - pits + 0.03 * noise3(a * 14, b * 14, c * 14); p.multiplyScalar(k); p.y *= 1.15; p.x *= 0.92; }
    else { const m = Math.max(Math.abs(a) / 0.95, Math.abs(b) / 1, Math.abs(c) / 0.9); k = lerp(1, 1 / m, 0.72); k *= 1 + 0.12 * noise3(a * 1.3 + s, b * 1.3, c * 1.3); p.multiplyScalar(k); const st = Math.round(p.z * 7 + noise3(p.x * 1.4, p.y * 1.4, s) * 1.6) / 7; p.z = lerp(p.z, st, 0.75) * 0.42; p.y *= 1.25; p.x *= 0.85 * (1 - 0.22 * p.y) + 0.06 * noise3(p.y * 3, s, 1); p.y += 0.25 * p.x * Math.sin(s); }
    P.setXYZ(i, p.x, p.y, p.z); }
  return weldUv(g);
}
function weldUv(g) { const o = weld(g), P = o.attributes.position, U = o.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) * 0.45 + P.getZ(i) * 0.4, P.getY(i) * 0.5 + P.getZ(i) * 0.17); return o; }
function branchGeo(seed) {
  const r = rng(seed), pos = [], uv = [], idx = [];
  const limb = (from, dir, len, r0, r1, depth) => { const N = 34, K = 18, pts = [], p = from.clone(), v = dir.clone(); for (let i = 0; i <= N; i++) { pts.push(p.clone()); v.x += 0.09 * noise3(i * 0.16, seed, depth); v.y += 0.075 * noise3(i * 0.16, seed + 9, depth) ; v.z += 0.09 * noise3(i * 0.16, seed + 5, depth); v.normalize(); p.addScaledVector(v, len / N); }
    const b = pos.length / 3; for (let i = 0; i <= N; i++) { const t = pts[Math.min(N, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize(), a = new THREE.Vector3(0.3, 0.2, 1).cross(t).normalize(), c = t.clone().cross(a), f = i / N, rr = lerp(r0, r1, Math.pow(f, 0.8)) * (1 + 0.16 * noise3(f * 5, seed, depth + 2)) * (i === N ? 0.12 : i === N - 1 ? 0.7 : 1); for (let k = 0; k <= K; k++) { const q = (k / K) * 6.2832, gn = 1 + 0.2 * noise3(Math.cos(q) * 2.4 + seed, Math.sin(q) * 2.4, f * 2.2) + 0.09 * noise3(Math.cos(q) * 7, Math.sin(q) * 7, f * 5); pos.push(pts[i].x + (a.x * Math.cos(q) + c.x * Math.sin(q)) * rr * gn, pts[i].y + (a.y * Math.cos(q) + c.y * Math.sin(q)) * rr * gn, pts[i].z + (a.z * Math.cos(q) + c.z * Math.sin(q)) * rr * gn); uv.push(k / K, f * len * 0.35 + depth * 0.3); if (i < N && k < K) { const z = b + i * (K + 1) + k; idx.push(z, z + K + 1, z + 1, z + 1, z + K + 1, z + K + 2); } } }
    if (depth < 2) for (let m = 0; m < 2; m++) { const i = Math.floor(N * r.range(0.35, 0.75)), d2 = pts[i + 1].clone().sub(pts[i]).normalize().add(new THREE.Vector3(r.range(-0.9, 0.9), r.range(0.1, 0.8), r.range(-0.9, 0.9))).normalize(); limb(pts[i], d2, len * r.range(0.32, 0.5), lerp(r0, r1, i / N) * 0.68, r1 * 0.5, depth + 1); } };
  limb(new THREE.Vector3(-1.15, -0.15, 0), new THREE.Vector3(0.72, 0.68, 0.02).normalize(), 3.7, 0.24, 0.07, 0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function slabGeo(seed) { const g = new THREE.BoxGeometry(1.7, 3.1, 0.26, 60, 100, 4), P = g.attributes.position, U = g.attributes.uv; for (let i = 0; i < P.count; i++) { let x = P.getX(i), y = P.getY(i), z = P.getZ(i); const e = 0.16 * fbm(y * 1.4 + seed, x > 0 ? 3 : 7, 1); const dep = z > 0 ? 0.4 * Math.max(-0.3, fbm(x * 1.7 + seed, y * 0.8, 2)) + 0.1 * fbm(x * 6, y * 3.5, seed) : 0; U.setXY(i, x * 0.4 + 0.5, y * 0.28); x *= 1 + e; y *= 1 + 0.09 * fbm(x * 2.2, seed, y > 0 ? 1 : 5); z += dep - 0.22 * x * x; P.setXYZ(i, x, y + 1.6, z); } g.computeVertexNormals(); return g; }
const hardGeo = new Map();
export function buildHard(renderer, it, ground) {
  const key = it.kind + (it.seed % 6); if (!hardGeo.has(key)) hardGeo.set(key, it.kind === 'drift' ? branchGeo(1 + (it.seed % 6)) : it.kind === 'cork' ? slabGeo(1 + (it.seed % 6)) : rockGeo(it.kind, 1 + (it.seed % 6)));
  const T = { river: ['rock', { a: '#8b8880', b: '#6b6963', c: '#a59d8f', size: 1024, bump: 0.5 }], slate: ['rock', { a: '#4b5257', b: '#343a3f', c: '#6d706c', size: 1024, bump: 1.5 }], dragon: ['rock', { a: '#8d7a5d', b: '#6a573d', c: '#a5977b', size: 1024, bump: 2.0 }], drift: ['bark', { a: '#4c3524', b: '#8a6b4b', c: '#a78a68', size: 1024, bump: 1.9 }], cork: ['bark', { a: '#3b2a1f', b: '#7d6650', c: '#9a8a75', size: 1024, bump: 1.7 }] }[it.kind];
  const t = surface(renderer, ...T), m = new THREE.Mesh(hardGeo.get(key), std({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: it.kind === 'river' ? 0.55 : 0.95, specularIntensity: it.kind === 'river' ? 0.9 : 0.25 }, {}));
  const s = HARD[it.kind].size * it.size; m.scale.setScalar(s); m.rotation.y = it.rot || 0; m.position.set(it.x, ground(it.x, it.z) + (['drift', 'cork'].includes(it.kind) ? -HARD[it.kind].sink : s * (0.62 - HARD[it.kind].sink) * (it.kind === 'river' ? 0.6 : 1.1)), it.z); m.castShadow = m.receiveShadow = true; return m;
}
