// Grows every plant from rules: stems, leaves, fronds, rosettes and thousands of moss shoots.
import * as THREE from 'three';
import { rng, noise3, fbm, clamp, lerp, smooth } from './noise.js';
import { surface } from './textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Collects triangles for one plant. ao darkens hidden parts, dry browns them. */
export class Sheet {
  constructor() { this.p = []; this.uv = []; this.ao = []; this.dry = []; this.tint = []; this.i = []; }
  v(x, y, z, u, v, ao, dry, tint) { this.p.push(x, y, z); this.uv.push(u, v); this.ao.push(ao); this.dry.push(dry); this.tint.push(tint); return this.p.length / 3 - 1; }
  geometry() {
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(this.p, 3)); g.setAttribute('uv', new F(this.uv, 2)); g.setAttribute('ao', new F(this.ao, 1)); g.setAttribute('dry', new F(this.dry, 1)); g.setAttribute('tint', new F(this.tint, 1));
    g.setIndex(this.i); g.computeVertexNormals(); return g;
  }
}
const SHAPE = {
  ovate: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.8), heart: (u) => (u < 0.18 ? 0.62 + 2.1 * u : Math.pow(Math.cos((Math.PI / 2) * clamp((u - 0.18) / 0.82)), 0.7)),
  oval: (u) => Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0.002, 0.998), 0.84)), 0.62), round: (u) => Math.sqrt(clamp(1 - (2 * u - 1) ** 2)), lance: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.55)), 0.9), strap: (u) => Math.min(1, 0.72 + u) * Math.pow(clamp(1 - Math.pow(u, 3)), 0.8),
  spike: (u) => (1 - u) * (0.8 + 0.6 * u), spoon: (u) => (0.55 + 0.6 * Math.sin(u * 2.4)) * Math.pow(clamp(1 - Math.pow(u, 7)), 0.7),
};
/** One leaf: a small curved grid. pitch is its angle above the ground at the base, droop how far it arches over. */
export function leaf(S, o) {
  const { at, yaw, pitch, len, wid, droop = 0.6, fold = 0.2, cup = 0, roll = 0, nu = 7, nv = 4, shape = 'ovate', ao0 = 0.6, ao1 = 1, dry = 0, tint = 1, thick = 0, wave = 0, seed = 0 } = o;
  const w = SHAPE[shape], cy = Math.cos(yaw), sy = Math.sin(yaw), base = S.p.length / 3; let x = 0, y = 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, a = pitch - droop * (u * u * 0.5 + u * 0.5) * 2 * 0.8; if (i) { x += (Math.cos(a) * len) / nu; y += (Math.sin(a) * len) / nu; }
    const nx = -Math.sin(a), ny = Math.cos(a), W = Math.max(0.015, w(u)) * wid * 0.5;
    for (let j = 0; j <= nv; j++) {
      const v = (j / nv) * 2 - 1, s = v * W, h = Math.abs(v) * W * fold + v * v * W * cup + (wave ? wave * W * Math.sin(u * 17 + v * 3 + seed) * v * v : 0);
      const ss = s * cr - h * sr, hh = s * sr + h * cr, fx = x + nx * hh, fy = y + ny * hh;
      S.v(at.x + cy * fx - sy * ss, at.y + fy, at.z + sy * fx + cy * ss, j / nv, u, lerp(ao0, ao1, u), clamp(dry * (0.55 + 0.9 * u * (0.5 + Math.abs(v))) ), tint);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = base + i * (nv + 1) + j; S.i.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1); }
  if (thick) { // fleshy leaves get an underside
    const b2 = S.p.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const k = (base + i * (nv + 1) + j) * 3, u = i / nu, v = (j / nv) * 2 - 1, t = thick * Math.sqrt(1 - v * v) * Math.sin(Math.PI * clamp(u * 0.9 + 0.08)); const a = pitch - droop * u * 0.8; S.v(S.p[k] + cy * Math.sin(a) * t, S.p[k + 1] - Math.cos(a) * t, S.p[k + 2] + sy * Math.sin(a) * t, j / nv, u, lerp(ao0 * 0.8, ao1 * 0.85, u), dry * u, tint * 0.95); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b2 + i * (nv + 1) + j; S.i.push(a, a + nv + 1, a + 1, a + 1, a + nv + 1, a + nv + 2); }
  }
}
export function stem(S, pts, r0, r1, ao0 = 0.35, ao1 = 0.9, dry = 0, sides = 5) {
  const b = S.p.length / 3, n = pts.length;
  for (let i = 0; i < n; i++) {
    const t = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize(), a = V(0, 0, 1).cross(t); if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); const c = t.clone().cross(a), f = i / (n - 1), r = lerp(r0, r1, f);
    for (let k = 0; k < sides; k++) { const q = (k / sides) * 6.2832, x = Math.cos(q) * r, y = Math.sin(q) * r; S.v(pts[i].x + a.x * x + c.x * y, pts[i].y + a.y * x + c.y * y, pts[i].z + a.z * x + c.z * y, 0.5, 0.15, lerp(ao0, ao1, f), dry, 0.9); }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = b + i * sides + k, d = b + i * sides + ((k + 1) % sides); S.i.push(a, a + sides, d, d, a + sides, d + sides); }
}
const arc = (at, yaw, pitch, droop, len, n = 7) => { const o = [at.clone()], p = at.clone(); for (let i = 1; i <= n; i++) { const a = pitch - droop * (i / n); p.x += (Math.cos(yaw) * Math.cos(a) * len) / n; p.z += (Math.sin(yaw) * Math.cos(a) * len) / n; p.y += (Math.sin(a) * len) / n; o.push(p.clone()); } return o; };

// ---- growth habits --------------------------------------------------------
// g: size multiplier, h: health 0..1, r: random source, o: species look
const HABIT = {
  bushy(S, r, g, h, o) {
    const wilt = (1 - h) * 0.9, n = Math.round(o.stems * lerp(0.75, 1.35, clamp(g - 0.5)));
    for (let s = 0; s < n; s++) {
      if (r() > 0.35 + h) continue; const yaw = s * 2.4 + r() * 0.8, out = Math.sqrt((s + 0.4) / n), H = o.height * g * r.range(0.65, 1.05) * (1 - out * 0.35), nodes = Math.max(2, Math.round(o.nodes * lerp(0.8, 1.2, g - 0.5)));
      const base = V(Math.cos(yaw) * out * o.crown, -0.05, Math.sin(yaw) * out * o.crown), pts = arc(base, yaw, 1.45 - out * 0.65 - wilt * 0.35, 0.25 + wilt * 1.1, H, nodes);
      stem(S, pts, 0.038, 0.022, 0.25, 0.75, (1 - h) * 0.5);
      for (let k = 1; k <= nodes; k++) { const f = k / nodes, size = o.leaf * lerp(1.05, 0.62, Math.pow(f, 2.2)) * r.range(0.85, 1.12) * lerp(0.85, 1.05, clamp(g - 0.5));
        for (const side of [0, 1]) { if (r() > 0.45 + h * 0.75) continue; const a = yaw + (k % 2) * 1.57 + side * Math.PI + r.range(-0.35, 0.35), at = pts[k], pe = size * 0.16, p2 = V(at.x + Math.cos(a) * pe, at.y + pe * 0.4, at.z + Math.sin(a) * pe); stem(S, [at, p2], 0.014, 0.012, 0.5, 0.7, 0, 4);
          leaf(S, { at: p2, yaw: a, pitch: lerp(0.35, 0.75, f) - wilt * 1.3 + r.range(-0.2, 0.2), len: size, wid: size * o.ratio * lerp(0.75, 1, h), droop: o.droop + wilt * 0.8 + r.range(-0.15, 0.2), fold: 0.14 + (1 - h) * 0.5, cup: o.cup || 0.1, roll: r.range(-0.25, 0.25), shape: o.shape || 'ovate', nu: 8, nv: 6, ao0: lerp(0.32, 0.7, f), ao1: lerp(0.6, 1, f), dry: (1 - h) * r.range(0.2, 1.2), tint: r.range(0.85, 1.12), wave: 0.05, seed: s }); }
      }
    }
  },
  rosette(S, r, g, h, o) {
    const n = Math.round(o.leaves * lerp(0.75, 1.3, clamp(g - 0.5)));
    for (let k = 0; k < n; k++) { const f = k / n, a = k * 2.39996 + r.range(-0.08, 0.08), len = o.leaf * g * lerp(1, o.inner ?? 0.45, Math.pow(f, 1.3)) * r.range(0.92, 1.08), old = clamp(1.6 - f * 2.2);
      leaf(S, { at: V(Math.cos(a) * o.crown * (1 - f), lerp(0.02, o.rise ?? 0.12, f) * g, Math.sin(a) * o.crown * (1 - f)), yaw: a, pitch: lerp(o.low, o.high, Math.pow(f, 0.8)) - (1 - h) * old * 0.4, len, wid: len * o.ratio * lerp(1, 1.25, f), droop: o.droop * r.range(0.8, 1.2) * lerp(1, 0.4, f), fold: o.fold ?? 0.35, cup: o.cup ?? 0.2, shape: o.shape, nu: 10, nv: 6, ao0: 0.35, ao1: lerp(0.8, 1, f), dry: (1 - h) * old * r.range(0.6, 1.2), tint: r.range(0.92, 1.08), thick: (o.thick || 0) * g, wave: o.wave || 0, seed: k }); }
  },
  cluster(S, r, g, h, o) {
    const n = Math.round(o.leaves * lerp(0.7, 1.35, clamp(g - 0.5))), wilt = 1 - h;
    for (let k = 0; k < n; k++) { const f = k / n, a = k * 2.39996 + r.range(-0.3, 0.3), L = o.height * g * lerp(0.6, 1, Math.sin(f * 2.2)) * r.range(0.8, 1.15), pit = lerp(0.45, 1.42, f) - wilt * 0.7, pts = arc(V(Math.cos(a) * 0.05, -0.04, Math.sin(a) * 0.05), a, pit, 0.35 + wilt * 0.7, L, 7), e = pts[7], size = o.leaf * lerp(0.95, 0.7, f) * lerp(0.85, 1.1, clamp(g - 0.5)) * r.range(0.8, 1.12);
      stem(S, pts, 0.026, 0.018, 0.2, 0.8, wilt * 0.4); leaf(S, { at: e, yaw: a + r.range(-0.3, 0.3), pitch: lerp(-0.1, 0.55, f) - wilt * 0.8, len: size, wid: size * o.ratio, droop: 0.65 + wilt * 0.6, fold: -0.05, cup: 0.25, roll: r.range(-0.2, 0.2), shape: 'heart', nu: 9, nv: 8, ao0: lerp(0.4, 0.75, f), ao1: lerp(0.65, 1, f), dry: wilt * r.range(0.2, 1.1), tint: r.range(0.85, 1.15), wave: 0.06, seed: k }); }
  },
  fern(S, r, g, h, o) {
    const n = Math.round(o.fronds * lerp(0.7, 1.4, clamp(g - 0.5))), wilt = 1 - h;
    for (let k = 0; k < n; k++) { const f = k / n, a = k * 2.39996 + r.range(-0.3, 0.3), L = o.height * g * r.range(0.7, 1.12), N = 26, pts = arc(V(Math.cos(a) * 0.06, -0.03, Math.sin(a) * 0.06), a, lerp(0.75, 1.5, f) - wilt * 0.3, o.droop * r.range(0.8, 1.2) + wilt * 0.9, L, N), tone = r.range(0.85, 1.12), dead = wilt * r.range(0.1, 1.4);
      stem(S, pts, 0.02, 0.008, 0.25, 0.9, 0.35 + dead * 0.5, 4);
      const m = o.pairs; for (let q = 0; q < m; q++) { const u = lerp(o.start ?? 0.1, 0.995, q / (m - 1)), i = Math.min(N - 1, Math.floor(u * N)), at = pts[i].clone().lerp(pts[i + 1], u * N - i), sz = o.leaf * Math.pow(Math.sin(Math.PI * clamp(0.1 + u * 0.84)), 0.6) * lerp(0.9, 1.1, r()), dir = Math.atan2(pts[i + 1].y - pts[i].y, Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z));
        for (const s of [-1, 1]) leaf(S, { at, yaw: a + s * (1.45 - u * (o.sweep ?? 0.35)), pitch: 0.18 + Math.max(0, dir) * 0.12 - wilt * 0.6 + r.range(-0.15, 0.15), len: sz, wid: sz * o.ratio, droop: o.pdroop ?? 0.4, fold: 0.05, roll: s * -dir * 0.75, shape: o.shape, nu: o.nu ?? 4, nv: o.nv ?? 4, ao0: lerp(0.35, 0.85, u), ao1: lerp(0.55, 1, u), dry: clamp(dead * (0.4 + u)), tint: tone * r.range(0.93, 1.07), seed: q }); }
    }
  },
  vine(S, r, g, h, o) {
    const n = Math.round(o.stems * g), wilt = 1 - h;
    for (let s = 0; s < n; s++) { let a = s * 2.4 + r(); const L = o.height * g * r.range(0.7, 1.25), N = Math.round(L / 0.13); let p = V(0, 0.03, 0), pts = [p.clone()];
      for (let i = 1; i < N; i++) { a += r.range(-0.45, 0.45); p = p.clone().add(V(Math.cos(a) * 0.13, 0.13 * (o.climb * noise3(i * 0.2, s, 3) + 0.02), Math.sin(a) * 0.13)); p.y = Math.max(0.03, p.y); pts.push(p.clone()); }
      stem(S, pts, 0.018, 0.01, 0.4, 0.8, 0.3 + wilt * 0.4, 4);
      for (let i = 1; i < pts.length; i++) { const sz = o.leaf * r.range(0.7, 1.15), y = Math.atan2(pts[i].z - pts[i - 1].z, pts[i].x - pts[i - 1].x); for (const sd of r() > 0.4 ? [-1, 1] : [i % 2 ? 1 : -1]) leaf(S, { at: pts[i], yaw: y + sd * 1.1 + r.range(-0.3, 0.3), pitch: r.range(0.15, 0.7) - wilt * 0.8, len: sz, wid: sz * o.ratio, droop: 0.35, fold: 0.12, cup: 0.15, roll: r.range(-0.4, 0.4), shape: 'heart', nu: 6, nv: 4, ao0: 0.55, ao1: 0.95, dry: wilt * r.range(0.2, 1.2), tint: r.range(0.8, 1.2) }); }
    }
  },
};

// ---- mosses and carpets: one tiny shoot, repeated thousands of times --------
function shootGeometry(kind, seed) {
  const S = new Sheet(), r = rng(seed);
  if (kind === 'cushion') { for (let k = 0; k < 15; k++) { const f = k / 15, a = k * 2.4; leaf(S, { at: V(0, 0.01 + f * 0.05, 0), yaw: a, pitch: lerp(0.35, 1.35, f), len: lerp(0.095, 0.06, f), wid: 0.022, droop: lerp(-0.7, 0.2, f), fold: 0.3, shape: 'lance', nu: 3, nv: 1, ao0: 0.3, ao1: 1 }); } }
  else if (kind === 'mood') { for (let k = 0; k < 16; k++) { const f = k / 16, a = 0.6 * Math.sin(k * 2.4) ; leaf(S, { at: V(0, f * 0.16, 0), yaw: a + (k % 2) * 0.4, pitch: 1.25, len: 0.16, wid: 0.017, droop: 1.5, fold: 0.3, shape: 'spike', nu: 4, nv: 1, ao0: 0.35 + f * 0.3, ao1: 1 }); } }
  else if (kind === 'sheet') { const pts = arc(V(0, 0.02, 0), 0, 0.5, 0.9, 0.42, 7); stem(S, pts, 0.007, 0.003, 0.5, 0.9, 0, 3); for (let q = 1; q <= 7; q++) for (const s of [-1, 1]) { const L = 0.15 * Math.sin(0.5 + q * 0.33); for (let m = 0; m < 3; m++) leaf(S, { at: V(pts[q].x + Math.cos(s * 1) * L * m * 0.26, pts[q].y + 0.006, pts[q].z + Math.sin(s * 1) * L * m * 0.26), yaw: s * (1.0 - m * 0.12), pitch: 0.35, len: L * 0.62, wid: 0.034, droop: 0.9, fold: 0.5, shape: 'lance', nu: 2, nv: 1, ao0: 0.5, ao1: 1 }); } }
  else if (kind === 'tears') { for (let k = 0; k < 7; k++) { const a = k * 2.4 + r(), R = 0.035 + 0.028 * k, y = 0.1 + r() * 0.09; stem(S, [V(0, 0, 0), V(Math.cos(a) * R, y, Math.sin(a) * R)], 0.005, 0.004, 0.2, 0.7, 0, 3); leaf(S, { at: V(Math.cos(a) * R, y, Math.sin(a) * R), yaw: a, pitch: 0.25, len: 0.1, wid: 0.09, droop: 0.4, cup: 0.35, fold: 0, shape: 'round', nu: 4, nv: 3, ao0: 0.7, ao1: 1, tint: r.range(0.85, 1.15) }); } }
  else if (kind === 'club') { const main = arc(V(0, 0, 0), 0, 1.15, 1.25, 0.95, 12); const twig = (pts, w) => { stem(S, pts, 0.008, 0.004, 0.3, 0.9, 0, 3); for (let i = 1; i < pts.length; i++) { const d = pts[i].clone().sub(pts[i - 1]), y = Math.atan2(d.z, d.x), p = Math.atan2(d.y, Math.hypot(d.x, d.z)), f = i / pts.length; for (const s of [-1, 1]) leaf(S, { at: pts[i], yaw: y + s * 0.95, pitch: p * 0.4 + 0.12, len: w, wid: w * 0.55, droop: 0.4, shape: 'ovate', nu: 2, nv: 2, ao0: 0.45 + f * 0.3, ao1: 0.7 + f * 0.3 }); } }; twig(main, 0.075); for (let q = 2; q < 11; q++) { const s = q % 2 ? 1 : -1, L = 0.4 * Math.sin(0.55 + q * 0.21); twig(arc(main[q], s * 0.85, 0.45, 0.7, L, 6), 0.062); twig(arc(main[q], -s * 0.95, 0.4, 0.7, L * 0.55, 4), 0.055); } }
  return S.geometry();
}
const shoots = new Map(); const shoot = (k) => { if (!shoots.has(k)) shoots.set(k, shootGeometry(k, 11)); return shoots.get(k); };

/** Fill a patch with shoots. ground(x,z) gives the height under it; keep(x,y,z) trims shoots outside the jar. */
function carpet(look, seed, g, h, ground, keep, detail) {
  const r = rng(seed), geo = shoot(look.shoot), rad = look.radius * g, dome = look.dome * g, area = Math.PI * rad * rad * (1 + 1.6 * (dome / rad) ** 2), n = Math.min(6000, Math.round((area * look.density) * detail));
  const m = new Float32Array(n * 16), col = new Float32Array(n * 3), M = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), up = V(0, 1, 0), nn = V(), sc = V(), p = V(), A = new THREE.Color(look.a), B = new THREE.Color(look.b), D = new THREE.Color(look.dead || '#8a6f3d'), c = new THREE.Color(); let k = 0;
  const edge = (a) => 1 + 0.22 * fbm(Math.cos(a) * 1.7 + seed, Math.sin(a) * 1.7, 2, 3);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 0.5, t = Math.pow((i + r()) / n, dome > 0.1 ? 0.42 : 0.5), R = rad * t * edge(a), x = Math.cos(a) * R, z = Math.sin(a) * R, lump = 1 + 0.16 * noise3(x * 2.6 + seed, z * 2.6, 1);
    const dy = dome * Math.pow(Math.max(0, 1 - Math.pow(t, 3.2)), 0.6) * lump, y = ground(x, z) + dy - 0.015; if (!keep(x, y, z)) continue; if (h < 0.35 && r() > h * 2 + 0.35) continue;
    const sl = dome > 0.1 ? Math.min(1.25, (dome / rad) * 1.7 * Math.pow(t, 2.2) * 1.4) : 0; nn.set(Math.cos(a) * sl + r.range(-0.14, 0.14), 1, Math.sin(a) * sl + r.range(-0.14, 0.14)).normalize(); q.setFromUnitVectors(up, nn); q2.setFromAxisAngle(up, look.shoot === 'club' ? a * -1 + r.range(-0.6, 0.6) : r() * 6.283); q.multiply(q2);
    const s = look.scale * r.range(0.78, 1.2) * (look.shoot === 'club' ? lerp(0.8, 1.15, g - 0.5) : 1); M.compose(p.set(x, y, z), q, sc.set(s, s * lerp(0.75, 1.1, h), s)); M.toArray(m, k * 16);
    const patch = clamp(0.5 + fbm(x * 1.9 + seed, z * 1.9, 5, 3)); c.copy(A).lerp(B, clamp(patch * 0.8 + r() * 0.35)); c.lerp(D, clamp((1 - h) * (0.5 + patch) * 1.1)); c.multiplyScalar(r.range(0.82, 1.15) * lerp(0.82, 1.06, dome ? dy / dome : 0.7)); col.set([c.r, c.g, c.b], k * 3); k++;
  }
  return { geo, m: m.subarray(0, k * 16), col: col.subarray(0, k * 3), n: k };
}

// ---- the plant library's looks ----------------------------------------------
export const LOOK = {
  fittoniaWhite: { habit: 'bushy', shape: 'oval', stems: 7, height: 1.35, nodes: 4, crown: 0.34, leaf: 0.92, ratio: 0.68, droop: 0.5, tex: ['veined', { a: '#2f6a2c', b: '#1d4a20', c: '#e9f2dc', p: [1.0, 7, 0.85, 0.1], bump: 0.8 }], rough: 0.5, trans: 0.5 },
  fittoniaPink: { habit: 'bushy', shape: 'oval', stems: 7, height: 1.2, nodes: 4, crown: 0.34, leaf: 0.86, ratio: 0.7, droop: 0.5, tex: ['veined', { a: '#4a5a2a', b: '#2f431f', c: '#cf1f7e', p: [1.3, 7, 0.95, 0.55], bump: 0.8 }], rough: 0.5, trans: 0.5 },
  polka: { habit: 'bushy', stems: 6, height: 1.9, nodes: 4, crown: 0.26, leaf: 0.95, ratio: 0.6, droop: 0.45, tex: ['splash', { a: '#3d6b33', b: '#28502a', c: '#ee84bd', bump: 0.6 }], rough: 0.55, trans: 0.5 },
  pilea: { habit: 'bushy', shape: 'oval', stems: 6, height: 1.45, nodes: 4, crown: 0.3, leaf: 0.95, ratio: 0.72, droop: 0.4, tex: ['veined', { a: '#5f8638', b: '#3f6228', c: '#3d2416', p: [1.5, 6, 0.8, 0.35], bump: 1.9 }], rough: 0.6, trans: 0.4 },
  peperomia: { habit: 'cluster', leaves: 38, height: 1.2, leaf: 0.98, ratio: 0.88, tex: ['ripple', { a: '#1d3a1c', b: '#3d6a33', c: '#8d3f3a', bump: 2.2 }], rough: 0.36, trans: 0.25 },
  buttonFern: { habit: 'fern', fronds: 17, height: 3.0, droop: 1.15, leaf: 0.25, ratio: 0.8, pairs: 17, shape: 'round', start: 0.07, tex: ['plain', { a: '#3f7a2c', b: '#6b9a3c', c: '#94b560', bump: 0.5 }], rough: 0.45, trans: 0.4 },
  palm: { habit: 'fern', fronds: 7, height: 5.6, droop: 0.85, leaf: 1.5, ratio: 0.17, pairs: 9, shape: 'lance', start: 0.42, sweep: 0.75, pdroop: 0.7, nu: 8, nv: 4, tex: ['frond', { a: '#2d5f27', b: '#4d8436', c: '#5d9240', bump: 0.7 }], rough: 0.42, trans: 0.5 },
  earthStar: { habit: 'rosette', leaves: 18, leaf: 1.65, crown: 0.12, low: 0.12, high: 1.1, droop: 0.45, ratio: 0.27, shape: 'strap', fold: 0.12, wave: 0.28, inner: 0.35, tex: ['star', { a: '#3d5b34', b: '#d98a92', c: '#b04452', bump: 0.6 }], rough: 0.48, trans: 0.2 },
  haworthia: { habit: 'rosette', leaves: 20, leaf: 1.35, crown: 0.14, low: 0.35, high: 1.35, droop: -0.35, ratio: 0.19, shape: 'spike', fold: 0.05, cup: -0.35, thick: 0.13, inner: 0.7, tex: ['zebra', { a: '#2f5f35', b: '#4b7a48', c: '#f2f5e8', bump: 1.0 }], rough: 0.42, trans: 0 },
  echeveria: { habit: 'rosette', leaves: 34, leaf: 0.92, crown: 0.1, low: 0.12, high: 1.4, droop: -0.75, ratio: 0.52, shape: 'spoon', fold: 0.05, cup: 0.42, thick: 0.1, inner: 0.35, tex: ['bloom', { a: '#a9cbbd', b: '#c4dccf', c: '#dd97a5', bump: 0.2 }], rough: 0.7, trans: 0.05 },
  airplant: { habit: 'rosette', leaves: 32, leaf: 1.5, crown: 0.06, low: 0.05, high: 1.45, droop: 0.95, ratio: 0.075, shape: 'spike', fold: 0.5, cup: 0.3, inner: 0.6, rise: 0.28, tex: ['frond', { a: '#8fa287', b: '#a9b79a', c: '#b9685a', bump: 0.4 }], rough: 0.8, trans: 0.15 },
  creepingFig: { habit: 'vine', stems: 7, height: 2.6, leaf: 0.3, ratio: 0.72, climb: 0.35, tex: ['veined', { a: '#417a35', b: '#2f6129', c: '#8fb571', p: [0.7, 5, 0.3, 0], bump: 1.1 }], rough: 0.55, trans: 0.4 },
  cushionMoss: { carpet: true, shoot: 'cushion', radius: 0.78, dome: 0.62, density: 300, scale: 1, a: '#4b7a37', b: '#93b562', dead: '#b9b08a', trans: 0.38 },
  moodMoss: { carpet: true, shoot: 'mood', radius: 0.85, dome: 0.42, density: 230, scale: 1.05, a: '#2f6420', b: '#6a9a35', dead: '#8f8048', trans: 0.38 },
  sheetMoss: { carpet: true, shoot: 'sheet', radius: 1.25, dome: 0.07, density: 125, scale: 0.85, a: '#3a6b20', b: '#86a03c', dead: '#93803f', trans: 0.38 },
  babysTears: { carpet: true, shoot: 'tears', radius: 0.95, dome: 0.2, density: 68, scale: 1.05, a: '#3d7c2e', b: '#74ad4c', dead: '#7a6236', trans: 0.38 },
  clubMoss: { carpet: true, shoot: 'club', radius: 0.7, dome: 0.18, density: 26, scale: 1, a: '#2f7030', b: '#6ba344', dead: '#8a6b3b', trans: 0.38 },
};

/** Shared lighting tweaks for everything inside the jar: hidden-corner shading, light glowing through leaves, browning. */
export const LIGHT = { uDiffIBL: { value: 0.5 }, uSpecIBL: { value: 0.6 } };
export function natural(mat, { ao = false, dry = false, trans = 0, wet = null } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LIGHT, { uTrans: { value: trans }, uWet: wet || { value: 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${ao ? 'attribute float ao; varying float vAo;' : ''}${dry ? 'attribute float dry; attribute float tint; varying vec2 vDry;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${ao ? 'vAo=ao;' : ''}${dry ? 'vDry=vec2(dry,tint);' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uDiffIBL,uSpecIBL,uTrans,uWet;${ao ? 'varying float vAo;' : ''}${dry ? 'varying vec2 vDry;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${dry ? `diffuseColor.rgb*=vDry.y; float lum0=dot(diffuseColor.rgb,vec3(.3,.6,.1)); vec3 yel=vec3(.62,.50,.12)*(lum0*2.6+.05), brn=vec3(.30,.17,.07)*(lum0*2.+.12); diffuseColor.rgb=mix(diffuseColor.rgb,mix(yel,brn,smoothstep(.45,1.,vDry.x)),smoothstep(.08,.75,vDry.x));` : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.3,uWet);')
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', `reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F ); reflectedLight.directDiffuse += uTrans * saturate(-dot(geometryNormal,directLight.direction)) * directLight.color * diffuseBRDF * vec3(1.1,1.18,.8);`))
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\nirradiance*=uDiffIBL${ao ? '*vAo*vAo' : ''}; radiance*=uSpecIBL${ao ? '*vAo*vAo' : ''};`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${ao ? 'reflectedLight.directDiffuse*=mix(.55,1.,vAo); reflectedLight.directSpecular*=vAo;' : ''}`);
  };
  mat.customProgramCacheKey = () => `nat${ao}${dry}`;
  return mat;
}
const mats = new Map();
function leafMaterial(renderer, name) {
  if (mats.has(name)) return mats.get(name); const L = LOOK[name]; let m;
  if (L.carpet) m = natural(new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.62, side: THREE.DoubleSide, specularIntensity: 0.6 }), { ao: true, trans: L.trans });
  else { const t = surface(renderer, L.tex[0], { size: 512, ...L.tex[1] }); m = natural(new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: L.rough, side: THREE.DoubleSide, specularIntensity: 0.8 }), { ao: true, dry: true, trans: L.trans }); }
  mats.set(name, m); return m;
}

/**
 * Build one plant as a mesh in world space.
 * at: {x,z,rot}; ground(x,z) -> y; clampIn(x,y,z) -> [x,z] keeps foliage inside the glass.
 */
export function growPlant(renderer, name, { seed, size = 1, growth = 1, health = 1, at, ground, clampIn, inside, detail = 1 }) {
  const L = LOOK[name], g = size * growth, mat = leafMaterial(renderer, name), h = clamp(health);
  if (L.carpet) {
    const c = carpet(L, seed, g, h, (x, z) => ground(at.x + x, at.z + z), (x, y, z) => inside(at.x + x, y, at.z + z), detail);
    const mesh = new THREE.InstancedMesh(c.geo, mat, Math.max(1, c.n)); mesh.count = c.n; mesh.instanceMatrix.array.set(c.m); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, c.n) * 3), 3); mesh.instanceColor.array.set(c.col); mesh.position.set(at.x, 0, at.z); mesh.frustumCulled = false; return mesh;
  }
  const S = new Sheet(); HABIT[L.habit](S, rng(seed), g, h, L);
  const co = Math.cos(at.rot || 0), si = Math.sin(at.rot || 0), y0 = ground(at.x, at.z), vine = L.habit === 'vine';
  for (let i = 0; i < S.p.length; i += 3) { const x = S.p[i], z = S.p[i + 2]; let X = at.x + x * co - z * si, Z = at.z + x * si + z * co; const f = clampIn(X, y0 + S.p[i + 1], Z); X = f[0]; Z = f[1]; const gy = ground(X, Z); const lift = vine ? gy : y0; S.p[i] = X; S.p[i + 2] = Z; S.p[i + 1] = Math.max(gy + 0.015, lift + S.p[i + 1]); }
  return new THREE.Mesh(S.geometry(), mat);
}
