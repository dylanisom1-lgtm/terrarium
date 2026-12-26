// The jar, measured from a photo: 4.75 in across, about 14 in tall with the cork in,
// with an oval opening in the front whose lower lip sits about 3.1 in above the table.
import * as THREE from 'three';

export const DEFAULT_JAR = { diameter: 4.75, height: 14, lip: 3.1 };

/** Turn the three measurements a person can take into every dimension the model needs (inches). */
export function jarDims(j = DEFAULT_JAR) {
  const R = j.diameter / 2, sx = j.diameter / 4.75, H = j.height - 0.9, wall = 0.09;
  const half = Math.min(2.0 * (H / 13.1), (H * 0.74 - j.lip) / 2 - 0.2);
  return {
    R, wall, H, inner: R - wall, neck: 1.83 * sx, neckInner: 1.83 * sx - wall,
    shoulder: H * 0.775, neckY: H * 0.89, lip: j.lip, openHalf: half, openY: j.lip + half,
    openAngle: Math.min(0.72, (half * 0.85) / R), floor: 0.16, corkBottom: H - 0.62, corkTop: H + 0.9 - 0.02,
  };
}
export const areaIn2 = (d) => Math.PI * d.inner * d.inner;
export const inFrontOpening = (d, x, y, z) => {
  const th = Math.atan2(x, z); const a = th / d.openAngle, b = (y - d.openY) / d.openHalf; return a * a + b * b < 0.86;
};
export function outerRadius(d, y) {
  const c = 0.22;
  if (y < c) return d.R - c + Math.sqrt(Math.max(0, c * c - (c - y) ** 2));
  if (y <= d.shoulder) return d.R;
  if (y < d.neckY) { const t = (y - d.shoulder) / (d.neckY - d.shoulder); return d.R + (d.neck - d.R) * (0.5 - 0.5 * Math.cos(Math.PI * t)); }
  return d.neck;
}

export function glassGeometry(d) {
  const pos = [], nor = [], idx = [];
  const add = (p, n) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); return pos.length / 3 - 1; };
  const NT = 144, tp = Math.min(Math.round((d.openAngle + 0.3) / (2 * Math.PI / NT)), 40);
  const y0 = Math.max(0.3, d.openY - d.openHalf - 0.5), y1 = Math.min(d.shoulder - 0.1, d.openY + d.openHalf + 0.5), NY = 24;
  const ys = [];
  for (let i = 0; i <= 8; i++) ys.push(0.22 * (1 - Math.cos((i / 8) * Math.PI / 2)));
  const lower = 6; for (let i = 1; i <= lower; i++) ys.push(0.22 + (y0 - 0.22) * i / lower);
  const p0 = ys.length - 1; for (let i = 1; i <= NY; i++) ys.push(y0 + (y1 - y0) * i / NY);
  const p1 = ys.length - 1; for (let i = 1; i <= 6; i++) ys.push(y1 + (d.shoulder - y1) * i / 6);
  for (let i = 1; i <= 26; i++) ys.push(d.shoulder + (d.neckY - d.shoulder) * i / 26);
  for (let i = 1; i <= 6; i++) ys.push(d.neckY + (d.H - d.neckY) * i / 6);

  for (const inner of [0, 1]) {
    const sg = inner ? -1 : 1;
    const point = (th, y) => {
      const e = 0.01, r = outerRadius(d, y), dr = (outerRadius(d, y + e) - outerRadius(d, Math.max(0, y - e))) / (e + Math.min(e, y));
      let n = [1, -dr]; const l = Math.hypot(...n); n = [n[0] / l, n[1] / l];
      let R = r, Y = y; if (inner) { R = Math.max(0, r - n[0] * d.wall); Y = Math.max(d.floor, y - n[1] * d.wall); }
      const s = Math.sin(th), c = Math.cos(th);
      return add([R * s, Y, R * c], [sg * n[0] * s, sg * n[1], sg * n[0] * c]);
    };
    const quadI = (a, b, c, e) => { if (inner) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c); };
    const grid = ys.map((y) => { const row = []; for (let t = 0; t <= NT; t++) row.push(point(((t - NT / 2) / NT) * 2 * Math.PI, y)); return row; });
    for (let i = 0; i < ys.length - 1; i++) for (let t = 0; t < NT; t++) {
      if (i >= p0 && i < p1 && Math.abs(t + 0.5 - NT / 2) < tp) continue;
      quadI(grid[i][t], grid[i][t + 1], grid[i + 1][t], grid[i + 1][t + 1]);
    }
    // patch: rings running from the rectangle's edge in to the oval
    const loop = [], T = (t) => (t / NT) * 2 * Math.PI;
    for (let t = -tp; t < tp; t++) loop.push([T(t), y0]);
    for (let i = 0; i < NY; i++) loop.push([T(tp), y0 + (y1 - y0) * i / NY]);
    for (let t = tp; t > -tp; t--) loop.push([T(t), y1]);
    for (let i = NY; i > 0; i--) loop.push([T(-tp), y0 + (y1 - y0) * i / NY]);
    const oval = loop.map(([t, y]) => { const a = t / d.openAngle, b = (y - d.openY) / d.openHalf, l = Math.hypot(a, b); return [t / l, d.openY + (y - d.openY) / l]; });
    const K = 12; let prev = null;
    for (let k = 0; k <= K; k++) {
      const f = k / K, row = loop.map((p, i) => point(p[0] + (oval[i][0] - p[0]) * f, p[1] + (oval[i][1] - p[1]) * f));
      if (prev) for (let i = 0; i < row.length; i++) { const j = (i + 1) % row.length; quadI(prev[i], prev[j], row[i], row[j]); }
      prev = row;
    }
    // base
    const Yb = inner ? d.floor : 0, Rb = inner ? d.R - 0.22 - 0.0 : d.R - 0.22, c0 = add([0, Yb + (inner ? 0.03 : 0.05), 0], [0, -sg, 0]);
    let first; for (let t = 0; t <= NT; t++) { const a = T(t), v = add([Rb * Math.sin(a), Yb, Rb * Math.cos(a)], [0, -sg, 0]); if (t) inner ? idx.push(c0, first, v) : idx.push(c0, v, first); first = v; }
  }
  // fire-polished beads round the opening and the mouth
  const tube = (curve, n, r) => {
    const rows = []; for (let i = 0; i < n; i++) {
      const p = curve(i / n), q = curve((i + 1) / n), o = curve((i - 1 + n) / n);
      const tg = new THREE.Vector3(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize();
      const rad = new THREE.Vector3(p[0], 0, p[2]).normalize(), bi = new THREE.Vector3().crossVectors(tg, rad).normalize(); rad.crossVectors(bi, tg);
      const row = []; for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); const nn = [rad.x * c + bi.x * s, rad.y * c + bi.y * s, rad.z * c + bi.z * s]; row.push(add([p[0] + nn[0] * r, p[1] + nn[1] * r, p[2] + nn[2] * r], nn)); } rows.push(row);
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 14; k++) { const a = rows[i], b = rows[(i + 1) % n], l = (k + 1) % 14; idx.push(a[k], b[k], a[l], b[k], b[l], a[l]); }
  };
  const rm = d.R - d.wall / 2;
  tube((f) => { const a = f * 2 * Math.PI, t = d.openAngle * Math.cos(a), y = d.openY + d.openHalf * Math.sin(a); return [rm * Math.sin(t), y, rm * Math.cos(t)]; }, 160, 0.075);
  tube((f) => { const a = -f * 2 * Math.PI, r = d.neck - d.wall / 2; return [r * Math.sin(a), d.H, r * Math.cos(a)]; }, 128, 0.066);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  // make every triangle face the way its normals do
  const P = g.attributes.position, N = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), I = g.index;
  for (let i = 0; i < I.count; i += 3) {
    const i0 = I.getX(i), i1 = I.getX(i + 1), i2 = I.getX(i + 2);
    a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1).sub(a); c.fromBufferAttribute(P, i2).sub(a); b.cross(c); n.fromBufferAttribute(N, i0).add(a.fromBufferAttribute(N, i1)).add(a.fromBufferAttribute(N, i2));
    if (b.dot(n) < 0) { I.setX(i + 1, i2); I.setX(i + 2, i1); }
  }
  return g;
}

export function corkGeometry(d) {
  const rb = d.neckInner - 0.06, rt = d.neck + 0.05, y0 = d.corkBottom, y1 = d.corkTop, e = 0.05;
  const hole = 1.12 * (d.neckInner / 1.74), q = 0.012, sl = (rt - rb) / (y1 - y0);
  // tiny extra rings beside each edge keep the flat faces looking flat
  const pts = [[hole, y0 + 0.28], [hole, y0 + q], [hole + q, y0], [rb - e - q, y0], [rb - e, y0], [rb, y0 + e], [rb + sl * q, y0 + e + q], [rt - sl * q, y1 - e - q], [rt, y1 - e], [rt - e, y1], [rt - e - q, y1], [0.001, y1]];
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), 96), P = g.attributes.position, uv = g.attributes.uv, n = pts.length;
  for (let i = 0; i < P.count; i++) { const k = i % n, x = P.getX(i), y = P.getY(i), z = P.getZ(i), th = Math.floor(i / n) / 96; if (k >= 5 && k <= 8) uv.setXY(i, th * 5, y / 2.4); else uv.setXY(i, x / 2.4, z / 2.4); }
  return { geometry: g, hole };
}
