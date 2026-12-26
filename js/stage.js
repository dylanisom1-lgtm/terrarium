// The 3D view. While you move, it draws a quick frame. When you stop, it takes about a hundred
// slightly different exposures (light from a new part of the room each time) and averages them,
// which gives soft shadows, light under leaves and a shallow depth of field, like a photograph.
import * as THREE from 'three';
import { OrbitControls } from './../vendor/OrbitControls.min.js';
import { EXRLoader } from './../vendor/EXRLoader.min.js';
import { jarDims, glassGeometry, corkGeometry, inFrontOpening, outerRadius } from './jar.js';
import { surface } from './textures.js';
import { growPlant, natural, LIGHT, LOOK } from './foliage.js';
import { buildGround, buildHard, groundFn, HARD } from './ground.js';
import { clamp, lerp, smooth } from './noise.js';

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export const KELVIN = { 3000: '#ffc58f', 4000: '#ffdfbf', 5000: '#fff1e2', 6500: '#eef2ff' };

export class Stage {
  constructor(canvas, { samples = 96, detail = 1, maxPixels = 2.4e6 } = {}) {
    this.canvas = canvas; this.N = samples; this.detail = detail; this.maxPixels = maxPixels;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.0; r.autoClear = true;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(27, 1, 1, 300); this.camera.position.set(-6.6, 11.4, 35.5);
    this.controls = new OrbitControls(this.camera, canvas); Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, minDistance: 7, maxDistance: 60, maxPolarAngle: 1.63, enablePan: true, screenSpacePanning: true, zoomSpeed: 0.8 }); this.controls.target.set(0, 6.9, 0);
    this.controls.addEventListener('change', () => this.touch()); this.k = 0; this.stillSince = 0; this.meshes = new Map(); this.view = null; this.onpick = this.onmove = () => {};
    this.dayU = { value: 1 }; this.glow = { value: new THREE.Vector3() }; this.lastMove = 0; this.ring = null; this.paused = false; this.offset = [0, 0];
  }
  async init() {
    const tex = await new EXRLoader().setDataType(THREE.HalfFloatType).loadAsync(new URL('../assets/room.exr', import.meta.url).href);
    this.#room(tex); this.#lights(); this.#table(); this.#post(); this.#pointer(); this.resize(); this.controls.update(); return this;
  }
  // -- lighting -------------------------------------------------------------
  #room(tex) {
    const { width: W, height: H, data } = tex.image, ch = data.length / (W * H), out = new Uint16Array(W * H * 4), shift = Math.round(W * 0.262); const lum = new Float64Array(W * H); let sum = 0; const f = THREE.DataUtils.fromHalfFloat; const rgb = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * W + ((x + shift) % W)) * ch, d = y * W + x; const raw = [f(data[s]) * 0.93, f(data[s + 1]) * 1.0, f(data[s + 2]) * 1.14], l0 = raw[1], gain = 1 + 2.4 * smooth(2.2, 6, l0); for (let c = 0; c < 3; c++) { rgb[d * 3 + c] = raw[c] * gain; out[d * 4 + c] = THREE.DataUtils.toHalfFloat(Math.min(60, raw[c] * gain)); } out[d * 4 + 3] = 15360; const v = ((y + 0.5) / H) * Math.PI, L = (rgb[d * 3] * 0.3 + rgb[d * 3 + 1] * 0.6 + rgb[d * 3 + 2] * 0.1) * Math.sin(v); lum[d] = L; sum += L; }
    const env = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType); env.colorSpace = THREE.LinearSRGBColorSpace; env.mapping = THREE.EquirectangularReflectionMapping; env.minFilter = env.magFilter = THREE.LinearFilter; env.flipY = false; env.needsUpdate = true;
    this.scene.environment = env;
    // the room behind the jar is far out of focus, so blur it once here
    let A = new Float32Array(rgb.map((v) => Math.min(v, 5))), B = new Float32Array(A.length); for (let pass = 0; pass < 3; pass++) for (const ax of [0, 1]) { const rad = ax ? 2 : 3; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let q = 0; for (let j = -rad; j <= rad; j++) { const X = ax ? x : (x + j + W) % W, Y = ax ? Math.min(H - 1, Math.max(0, y + j)) : y; q += A[(Y * W + X) * 3 + c]; } B[(y * W + x) * 3 + c] = q / (2 * rad + 1); } [A, B] = [B, A]; }
    const bd = new Uint16Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) bd[i * 4 + c] = THREE.DataUtils.toHalfFloat(A[i * 3 + c]); bd[i * 4 + 3] = 15360; } const bg = env.clone(); bg.image = { data: bd, width: W, height: H }; bg.wrapS = THREE.RepeatWrapping; bg.needsUpdate = true; this.scene.background = bg;
    // pick light directions in proportion to how bright each part of the room is
    const cdf = new Float64Array(W * H); let a = 0; for (let i = 0; i < W * H; i++) { a += lum[i]; cdf[i] = a / sum; } const dA = (2 * Math.PI / W) * (Math.PI / H); this.sky = [];
    let best = [0, 0, 0], tot = [0, 0, 0];
    for (let i = 0; i < 512; i++) { const u = halton(i + 1, 2); let lo = 0, hi = W * H - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < u) lo = m + 1; else hi = m; } const y = Math.floor(lo / W), x = lo % W, jx = halton(i + 1, 3), jy = halton(i + 1, 5); const ph = ((x + jx) / W - 0.5) * 2 * Math.PI, el = ((y + jy) / H - 0.5) * Math.PI; // row 0 is the floor in this image
      const dir = new THREE.Vector3(Math.cos(ph) * Math.cos(el), Math.sin(el), Math.sin(ph) * Math.cos(el)); const p = lum[lo] / sum / (dA * Math.sin(((y + 0.5) / H) * Math.PI)); const c = [0, 1, 2].map((q) => rgb[lo * 3 + q] / p); this.sky.push({ dir, c }); if (dir.y > 0.05) for (let q = 0; q < 3; q++) { best[q] += dir.getComponent(q) / 512; tot[q] += c[q] / 512; } }
    this.sun = { dir: new THREE.Vector3(...best).normalize(), c: tot };
  }
  #lights() {
    const s = this.skyLight = new THREE.DirectionalLight('#fff', 1); s.castShadow = true; s.shadow.mapSize.set(1536, 1536); const c = s.shadow.camera; c.left = -10; c.right = 10; c.top = 10; c.bottom = -10; c.near = 1; c.far = 70; s.shadow.bias = -0.0006; s.shadow.normalBias = 0.025; s.shadow.radius = 1.5; this.scene.add(s, s.target); s.target.position.set(0, 6, 0);
    const l = this.led = new THREE.SpotLight('#fff', 0, 0, 1.12, 0.75, 2); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.001; l.shadow.normalBias = 0.02; l.shadow.camera.near = 0.2; l.shadow.camera.far = 30; l.shadow.radius = 1.5; this.scene.add(l, l.target);
  }
  #table() {
    const t = surface(this.renderer, 'wood', { size: 2048, bump: 0.5 }), g = new THREE.BoxGeometry(76, 1.3, 34), uv = g.attributes.uv, P = g.attributes.position; for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / 76 + 0.5, P.getZ(i) / 34 + 0.33 + P.getY(i) / 34);
    const m = this.table = new THREE.Mesh(g, natural(new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.22, 0.22), roughness: 0.56, specularIntensity: 0.55 }))); m.position.set(0, -0.65, 3); m.receiveShadow = m.castShadow = true; this.scene.add(m);
  }
  // -- averaging and display --------------------------------------------------
  #post() {
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.rt = new THREE.WebGLRenderTarget(4, 4, { ...o, samples: 0 }); this.fast = new THREE.WebGLRenderTarget(4, 4, { ...o, samples: 4 });
    const F = { ...o, type: this.renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; this.acc = [new THREE.WebGLRenderTarget(4, 4, F), new THREE.WebGLRenderTarget(4, 4, F)]; this.bl = [new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false }), new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false })];
    const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'; const mk = (u, fs, tm = false) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: tm, blending: THREE.NoBlending });
    this.mAdd = mk({ a: { value: null }, b: { value: null }, w: { value: 1 } }, 'varying vec2 vUv; uniform sampler2D a,b; uniform float w; void main(){ gl_FragColor=vec4(mix(texture2D(a,vUv).rgb,min(texture2D(b,vUv).rgb,vec3(14.)),w),1.); }');
    this.mBlur = mk({ t: { value: null }, d: { value: new THREE.Vector2() }, th: { value: 0 } }, 'varying vec2 vUv; uniform sampler2D t; uniform vec2 d; uniform float th; void main(){ vec3 c=vec3(0.); float s=0.; for(int i=-9;i<=9;i++){ float w=exp(-float(i*i)/28.); vec3 q=min(texture2D(t,vUv+d*float(i)).rgb,vec3(14.)); if(th>0.) q=max(q-th,0.); c+=q*w; s+=w; } gl_FragColor=vec4(c/s,1.); }');
    this.mShow = mk({ a: { value: null }, b: { value: null }, g: { value: null }, w: { value: 0 }, res: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D a,b,g; uniform float w; uniform vec2 res; float n(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec3 c=mix(texture2D(a,vUv).rgb,texture2D(b,vUv).rgb,w)+texture2D(g,vUv).rgb*.22; vec2 q=vUv-.5; c*=1.-.42*dot(q,q); gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      gl_FragColor.rgb=pow(max(gl_FragColor.rgb,0.),vec3(1.2)); float L=dot(gl_FragColor.rgb,vec3(.2,.7,.1)); gl_FragColor.rgb=max(mix(vec3(L),gl_FragColor.rgb,1.22),0.);
      #include <colorspace_fragment>
      gl_FragColor.rgb+=(n(vUv*res)-.5)*.012; }`, true);
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mShow); this.q.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.q); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  #quad(m, rt) { this.q.material = m; this.renderer.setRenderTarget(rt); this.renderer.render(this.qs, this.qc); }
  resize() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600; let pr = Math.min(window.devicePixelRatio || 1, 2); pr = Math.min(pr, Math.sqrt(this.maxPixels / (w * h))); const W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(h * pr)); if (W === this.W && H === this.H) return; this.W = W; this.H = H;
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); this.camera.aspect = W / H; this.camera.updateProjectionMatrix(); this.rt.setSize(W, H); this.fast.setSize(W, H); this.acc.forEach((a) => a.setSize(W, H)); this.bl.forEach((a) => a.setSize(W >> 2, H >> 2)); this.touch();
  }
  touch() { this.k = 0; this.lastMove = performance.now(); }
  setRoom({ day = 1, led = 0, kelvin = 4000 }) { // led is lumens
    this.day = day; this.ledPower = led; this.dayU.value = day; const kc = new THREE.Color(KELVIN[kelvin]); this.glow.value.set(kc.r, kc.g, kc.b).multiplyScalar(led / 260); const S = this.scene; S.environmentIntensity = 0.8 * day; S.backgroundIntensity = 0.8 * day; this.led.color.set(KELVIN[kelvin] || '#fff'); this.ledColor = this.led.color.clone(); this.renderer.toneMappingExposure = lerp(3.0, 1.75, smooth(0.05, 0.8, day)); this.touch();
  }
  #sample(k) { // k < 0: the quick frame
    const s = this.skyLight, gain = 0.8 * this.day, d = this.d; const ledI = this.ledPower * 1.3;
    const y = d.corkBottom - 0.03; if (k < 0) { s.color.setRGB(...this.sun.c); s.intensity = gain * 0.75; s.position.copy(this.sun.dir).multiplyScalar(36).add(s.target.position); this.led.position.set(0, y, 0); this.led.intensity = ledI; LIGHT.uDiffIBL.value = 0.42; LIGHT.uSpecIBL.value = 0.7; }
    else { const e = this.sky[(k * 1) % this.sky.length]; s.color.setRGB(...e.c.map((c) => Math.max(c, 0))); s.intensity = gain; s.position.copy(e.dir).multiplyScalar(36).add(s.target.position); const a = halton(k + 1, 2) * 6.283, q = Math.sqrt(halton(k + 1, 3)) * this.ledR * 0.9; this.led.position.set(Math.cos(a) * q, y, Math.sin(a) * q); this.led.intensity = ledI; LIGHT.uDiffIBL.value = 0.3; LIGHT.uSpecIBL.value = 0.25; }
    this.led.target.position.set(this.led.position.x, 0, this.led.position.z); this.led.target.updateMatrixWorld(); s.updateMatrixWorld(); this.led.updateMatrixWorld();
  }
  frame() { // returns true while there is still something to improve
    if (!this.d) return false; const now = performance.now(), moving = now - this.lastMove < 140 || this.dragging; const r = this.renderer, cam = this.camera;
    if (moving || this.needFast) { this.#sample(-1); cam.clearViewOffset(); r.shadowMap.needsUpdate = true; r.setRenderTarget(this.fast); r.render(this.scene, cam); this.#show(0); this.needFast = moving; if (!moving) this.k = 0; if (moving) return true; }
    if (this.k >= this.N) return false;
    this.#exposure(); this.#show(Math.min(1, this.k / 14)); return this.k < this.N;
  }
  #exposure() {
    const r = this.renderer, cam = this.camera, k = this.k; this.#sample(k); r.shadowMap.needsUpdate = true;
    const p = cam.position.clone(), t = this.controls.target, fd = p.distanceTo(new THREE.Vector3(t.x * 0.6, t.y, 0.9)), ap = this.aperture ?? 0.12, a = halton(k + 1, 5) * 6.283, q = Math.sqrt(halton(k + 1, 7)) * ap, lx = Math.cos(a) * q, ly = Math.sin(a) * q; cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1); cam.position.addScaledVector(right, lx).addScaledVector(up, ly);
    const hh = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * fd * 2, px = this.H / hh; cam.setViewOffset(this.W, this.H, halton(k + 1, 2) - 0.5 - lx * px, halton(k + 1, 3) - 0.5 + ly * px, this.W, this.H); cam.updateMatrixWorld();
    r.setRenderTarget(this.rt); r.render(this.scene, cam); cam.position.copy(p); cam.clearViewOffset(); cam.updateMatrixWorld();
    this.mAdd.uniforms.a.value = this.acc[0].texture; this.mAdd.uniforms.b.value = this.rt.texture; this.mAdd.uniforms.w.value = 1 / (k + 1); this.#quad(this.mAdd, this.acc[1]); this.acc.reverse(); this.k++;
  }
  #show(w) {
    const src = w > 0.5 ? this.acc[0].texture : this.fast.texture, b = this.mBlur.uniforms; b.t.value = src; b.th.value = 1.6; b.d.value.set(1.6 / (this.W >> 2), 0); this.#quad(this.mBlur, this.bl[0]); b.t.value = this.bl[0].texture; b.th.value = 0; b.d.value.set(0, 1.6 / (this.H >> 2)); this.#quad(this.mBlur, this.bl[1]);
    const u = this.mShow.uniforms; u.a.value = this.fast.texture; u.b.value = this.acc[0].texture; u.g.value = this.bl[1].texture; u.w.value = w; u.res.value.set(this.W, this.H); this.#quad(this.mShow, null);
  }
  start() { let last = 0, slow = 0; const loop = (t) => { requestAnimationFrame(loop); const dt = t - last; last = t; if (this.paused || document.hidden) return;
      // on a slower graphics chip, trade sharpness for smooth movement
      if (this.dragging || t - this.lastMove < 100) { slow = dt > 48 && dt < 1000 ? slow + 1 : Math.max(0, slow - 1); if (slow > 14 && this.maxPixels > 5e5) { this.maxPixels = Math.min(this.maxPixels, this.W * this.H) * 0.62; slow = 0; this.resize(); } } this.controls.update(); this.tick?.(); this.frame(); }; requestAnimationFrame(loop); }
  async photo(n = this.N) { this.needFast = true; this.lastMove = 0; this.k = 0; const keep = this.N; this.N = n; this.frame(); while (this.k < n) { this.frame(); if (this.k % 4 === 0) await new Promise((r) => setTimeout(r)); } this.#show(1); const b = await new Promise((r) => this.canvas.toBlob(r, 'image/png')); this.N = keep; return b; }

  // -- the terrarium itself -----------------------------------------------------
  #put(key, sig, make) { const old = this.meshes.get(key); if (old && old.sig === sig) return old.o; if (old) this.#drop(key); const o = make(); if (!o) return null; this.meshes.set(key, { sig, o }); this.scene.add(o); return o; }
  #drop(key) { const m = this.meshes.get(key); if (!m) return; this.scene.remove(m.o); m.o.traverse?.((x) => { if (x.isInstancedMesh) x.dispose(); else if (x.geometry && !x.userData.keep) x.geometry.dispose?.(); }); this.meshes.delete(key); }
  setBuild(v) {
    this.view = v; const b = v.build, st = v.stage ?? 99, d = this.d = jarDims(b.jar), R = this.renderer, jk = JSON.stringify(b.jar), used = new Set(['glass']);
    this.ledR = 1.0 * (d.neckInner / 1.74);
    this.#put('glass', jk, () => { const geo = glassGeometry(d), G = new THREE.Group(); [THREE.BackSide, THREE.FrontSide].forEach((side, i) => { const g = new THREE.Mesh(geo, (this.gms ??= [])[i] ??= this.#glassMat(side)); g.renderOrder = 4 + i; G.add(g); }); const c = new THREE.Mesh(new THREE.TorusGeometry(d.R - 0.12, 0.05, 6, 96), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); c.rotation.x = Math.PI / 2; c.position.y = 0.04; c.castShadow = true; G.add(c); return G; });
    const lid = b.lid; if (lid !== 'off') { used.add('cork'); this.#put('cork', jk + lid + b.light.type + b.light.on + b.light.kelvin + st, () => this.#cork(d, b, st)); }
    if (b.cover) { used.add('cover'); this.#put('cover', jk, () => this.#cover(d)); }
    const mist = clamp(v.mist || 0); if (mist > 0.02) { used.add('mist'); this.#put('mist', jk + mist.toFixed(2) + b.cover + JSON.stringify([b.soil, b.drain, b.charcoal]), () => this.#mist(d, mist, b)); }
    const gk = JSON.stringify([b.jar, b.drain, b.barrier, b.charcoal, b.soil, b.top, b.seed, Math.min(st, 7), Math.round((v.wet || 0) * 6)]); used.add('ground'); this.#put('ground', gk, () => buildGround(R, b, d, { stage: st, wet: v.wet || 0, detail: this.detail }));
    if (st < 4 && st >= 0 && v.junk) { used.add('junk'); this.#put('junk', jk, () => this.#junk(d)); }
    if (v.pool > 0.03 && b.drain.depth > 0.05 && st > 1) { used.add('pool'); this.#put('pool', jk + v.pool.toFixed(2), () => { const h = v.pool * b.drain.depth; const m = new THREE.Mesh(new THREE.CylinderGeometry(d.inner - 0.004, d.inner - 0.004, h, 72, 1), new THREE.MeshPhysicalMaterial({ color: '#4a3d28', transparent: true, opacity: 0.45, roughness: 0.05, depthWrite: false })); m.position.y = d.floor + h / 2; return m; }); }
    const ground = this.ground = groundFn(b, d, st), lim = d.inner - 0.05;
    const clampIn = (x, y, z) => { const r = Math.hypot(x, z), L = y > d.shoulder ? outerRadius(d, y) - d.wall - 0.06 : lim; if (r < L * 0.84) return [x, z]; if (r < d.R + 0.55 && inFrontOpening(d, x, y, z)) return [x, z]; const t = L * 0.84 + L * 0.16 * (1 - Math.exp(-(r - L * 0.84) / (L * 0.16))); return [(x / r) * t, (z / r) * t]; };
    const inside = (x, y, z) => Math.hypot(x, z) < lim - 0.15;
    for (const it of b.items) {
      const need = it.type === 'hard' ? 5 : LOOK[it.kind].carpet ? 7 : 6; if (st < need) continue; const key = 'i' + it.id; used.add(key); const s = v.state?.[it.id] || { growth: 1, health: 1 };
      const sig = JSON.stringify([it.kind, it.x, it.z, it.rot, it.size, it.seed, s.growth.toFixed(2), Math.round(s.health * 14), jk, b.drain, b.barrier, b.charcoal, b.soil.depth, b.soil.slope]);
      this.#put(key, sig, () => { if (it.type === 'hard') return buildHard(R, it, ground); const m = growPlant(R, it.kind, { seed: it.seed, size: it.size, growth: s.growth, health: s.health, at: it, ground, clampIn, inside, detail: this.detail }); m.castShadow = m.receiveShadow = true; if (m.isInstancedMesh) m.userData.keep = true; return m; });
    }
    for (const k of [...this.meshes.keys()]) if (!used.has(k)) this.#drop(k); this.setSelected(this.sel); this.touch();
  }
  // Each glass surface adds its reflection and holds back a little of what is behind it.
  // Seen edge-on the light crosses more glass, so edges reflect more and turn darker and greener.
  #glassMat(side) {
    const m = new THREE.MeshPhysicalMaterial({ color: '#000', roughness: 0.02, ior: 1.5, side, transparent: true, depthWrite: false, envMapIntensity: 1, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.customProgramCacheKey = () => 'glass' + side; m.onBeforeCompile = (s) => { s.uniforms.uLed = this.glow; const F = side === THREE.FrontSide ? '.62' : '.30'; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLed;').replace('#include <opaque_fragment>', `float nv=abs(dot(normalize(vViewPosition),normal)); float gz=1.-nv; float fr=.04+.96*pow(gz,5.); float ab=.006+.08*smoothstep(.45,1.,gz)+.34*pow(gz,7.);
      vec3 refl=reflectedLight.indirectSpecular; refl=min(refl,vec3(9.))*(FACE); vec3 body=vec3(.55,.66,.60)*ab*(.16*uDay)+uLed*pow(gz,3.)*.10; gl_FragColor=vec4(refl+body,clamp(fr+ab,0.,1.));`).replace('(FACE)', F).replace('uniform vec3 uLed;', 'uniform vec3 uLed; uniform float uDay;'); s.uniforms.uDay = this.dayU; };
    return m;
  }
  #cork(d, b, st) {
    const G = new THREE.Group(), t = surface(this.renderer, 'cork', { size: 1024, bump: 0.9 }), { geometry, hole } = corkGeometry(d); const c = new THREE.Mesh(geometry, natural(new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.9, side: THREE.DoubleSide, specularIntensity: 0.5 }))); G.add(c);
    const y = d.corkBottom; const on = b.light.on && b.light.type !== 'none';
    if (b.light.type === 'none') { const p = new THREE.Mesh(new THREE.CircleGeometry(hole, 64), c.material); p.rotation.x = Math.PI / 2; p.position.y = y + 0.01; G.add(p); }
    else { const rim = new THREE.Mesh(new THREE.TorusGeometry(hole - 0.05, 0.05, 10, 72), new THREE.MeshPhysicalMaterial({ color: '#d9dadb', roughness: 0.35, metalness: 0.7 })); rim.rotation.x = Math.PI / 2; rim.position.y = y + 0.02; G.add(rim);
      const col = new THREE.Color(KELVIN[b.light.kelvin]); const disc = new THREE.Mesh(new THREE.CircleGeometry(hole - 0.05, 64), on ? new THREE.MeshBasicMaterial({ color: col.multiplyScalar(5) }) : new THREE.MeshPhysicalMaterial({ color: '#f3f3ee', roughness: 0.5 })); disc.rotation.x = Math.PI / 2; disc.position.y = y + 0.05; G.add(disc);
      if (b.light.type === 'usb') { const H = d.corkTop, w = d.neck + 0.1, q = 0.82, P3 = (o, y, r) => new THREE.Vector3(Math.cos(q) * r - Math.sin(q) * o, y, -Math.sin(q) * r - Math.cos(q) * o), crv = new THREE.CatmullRomCurve3([P3(0, H - 0.05, 0), P3(0, H + 0.13, 0.12), P3(0.02, H + 0.08, 0.9), P3(0.05, H + 0.04, w - 0.05), P3(0.07, H - 0.5, w + 0.2), P3(0.1, H * 0.6, d.R + 0.35), P3(0.1, 1.1, d.R + 0.42), P3(0.15, 0.22, d.R + 0.7), new THREE.Vector3(d.R + 0.9, 0.055, -d.R - 0.5), new THREE.Vector3(d.R + 2.6, 0.055, -d.R - 0.9), new THREE.Vector3(d.R + 6, 0.055, -d.R - 0.3), new THREE.Vector3(d.R + 13, 0.055, -d.R - 1.6), new THREE.Vector3(d.R + 33, 0.055, -d.R - 1)]);  const cable = new THREE.Mesh(new THREE.TubeGeometry(crv, 220, 0.045, 8), new THREE.MeshPhysicalMaterial({ color: '#6b5f52', roughness: 0.7 })); G.add(cable); const gr = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.07, 24), cable.material); gr.position.y = H + 0.02; G.add(gr); } }
    G.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); if (b.lid === 'ajar') { G.rotation.z = 0.11; G.position.set(d.H * 0.11 + 0.18, 0.16, 0); } return G;
  }
  #cover(d) { const n = 48, m = 8, p = [], idx = [], nr = []; for (let i = 0; i <= m; i++) for (let k = 0; k <= n; k++) { const f = (i / m) * 1.1, a = (k / n) * 6.2832, t = d.openAngle * f * Math.cos(a), y = d.openY + d.openHalf * f * Math.sin(a), R = d.R + 0.05; p.push(R * Math.sin(t), y, R * Math.cos(t)); nr.push(Math.sin(t), 0, Math.cos(t)); if (i < m && k < n) { const q = i * (n + 1) + k; idx.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.setIndex(idx);
    const G = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: '#0a0c0c', transparent: true, opacity: 0.045, roughness: 0.06, side: THREE.FrontSide, depthWrite: false, envMapIntensity: 6, specularIntensity: 1 })); mesh.renderOrder = 8; G.add(mesh); const e = []; for (let k = 0; k <= 96; k++) { const a = (k / 96) * 6.2832, t = d.openAngle * 1.1 * Math.cos(a); e.push(new THREE.Vector3((d.R + 0.05) * Math.sin(t), d.openY + d.openHalf * 1.1 * Math.sin(a), (d.R + 0.05) * Math.cos(t))); } const ed = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(e, true), 120, 0.014, 5, true), new THREE.MeshPhysicalMaterial({ color: '#dfe9ee', roughness: 0.2, transparent: true, opacity: 0.55 })); G.add(ed); return G; }
  #mist(d, a, b) {
    const L = b.soil.depth + b.drain.depth + b.charcoal + b.soil.slope + d.floor, y0 = L + 0.1, pts = []; for (let i = 0; i <= 40; i++) { const y = lerp(y0, d.H - 0.7, i / 40); pts.push(new THREE.Vector2(outerRadius(d, y) + 0.004, y)); } const g = new THREE.LatheGeometry(pts, 96, Math.PI, Math.PI * 2); this.mistU = { a: { value: a }, uB: { value: y0 }, o: { value: new THREE.Vector4(d.openAngle * 1.05, d.openHalf * 1.05, d.openY, d.H) }, lit: { value: 0.35 }, dir: { value: this.sun.dir } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.mistU, vertexShader: 'varying vec3 p; varying float f; void main(){ p=position; vec4 v=modelViewMatrix*vec4(position,1.); f=abs(dot(normalize(normalMatrix*normal),normalize(v.xyz))); gl_Position=projectionMatrix*v; }',
      fragmentShader: `varying vec3 p; varying float f; uniform float a,lit,uB; uniform vec4 o; float h(vec2 q){ q=fract(q*vec2(123.34,456.21)); q+=dot(q,q+45.32); return fract(q.x*q.y); } float vn(vec2 q){ vec2 i=floor(q),r=fract(q); r=r*r*(3.-2.*r); return mix(mix(h(i),h(i+vec2(1,0)),r.x),mix(h(i+vec2(0,1)),h(i+1.),r.x),r.y); }
      vec2 drops(vec2 q,float d){ vec2 i=floor(q),r=fract(q)-.5; float k=h(i); vec2 c=(vec2(h(i+3.1),h(i+7.7))-.5)*.5; float R=.12+.26*k; vec2 e=(r-c)/R; float l=length(e); float in_=smoothstep(1.,.85,l)*step(1.-d,h(i+1.3)); float hi=smoothstep(.42,.1,length(e-vec2(-.35,.42)))+.35*smoothstep(.6,.1,length(e-vec2(.3,-.45))); return vec2(in_,hi*in_); }
      void main(){ float th=atan(p.x,p.z); vec2 e=vec2(th/o.x,(p.y-o.z)/o.y); if(dot(e,e)<1.) discard; vec2 q=vec2(th*2.4,p.y); float cl=vn(q*1.1)*.6+vn(q*2.7)*.4; float dens=a*smoothstep(uB,uB+2.4,p.y)*smoothstep(.15,.75,cl+.35*p.y/o.w)*smoothstep(1.05,1.4,length(e)); float fog=dens*.42*(.8+.4*vn(q*40.)); vec2 A=drops(q*11.,dens*.75),B=drops(q*24.+5.,dens*.9); float al=max(fog*(1.-.55*max(A.x,B.x)),max(A.y,B.y)*.8*dens); al*=mix(.5,1.,f); gl_FragColor=vec4(vec3(1.)*lit*(1.+1.6*max(A.y,B.y)),al); }` })); m.renderOrder = 7; m.onBeforeRender = () => { this.mistU.lit.value = 0.03 + 0.72 * this.day + this.ledPower * 0.0002; }; return m;
  }
  #junk(d) { const im = new THREE.InstancedMesh(new THREE.TorusGeometry(0.34, 0.014, 4, 14, 3.6), natural(new THREE.MeshPhysicalMaterial({ roughness: 0.9 })), 1500), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(); let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 1500; i++) { const rr = Math.sqrt(r()) * (d.inner - 0.34), a = r() * 6.283, y = d.floor + 0.2 + Math.pow(r(), 0.9) * (3.1 - 0.3 * rr); e.set(r() * 6, r() * 6, r() * 6); const k = 0.6 + 0.6 * r(); M.compose(new THREE.Vector3(Math.sin(a) * rr, y, Math.cos(a) * rr), q.setFromEuler(e), new THREE.Vector3(k, k, k)); im.setMatrixAt(i, M); im.setColorAt(i, c.set(['#8d6b49', '#6c4e35', '#a98659', '#4c3727'][i % 4]).multiplyScalar(0.7 + 0.5 * r())); } im.castShadow = im.receiveShadow = true; return im; }

  // -- picking and dragging --------------------------------------------------------
  footprint(it) { if (it.type === 'hard') return { r: 0.8 * HARD[it.kind].size * it.size, h: it.kind === 'drift' || it.kind === 'cork' ? 2.6 : 0.8 }; const L = LOOK[it.kind], s = (this.view?.state?.[it.id]?.growth || 1) * it.size; return { r: (L.radius || (L.habit === 'bushy' ? 0.95 : L.habit === 'fern' ? 1.05 : L.leaf)) * s, h: (L.dome || L.height || L.leaf) * s }; }
  setSelected(id) { this.sel = id; if (this.ring) { this.scene.remove(this.ring); this.ring.geometry.dispose(); this.ring = null; } const it = this.view?.build.items.find((i) => i.id === id); if (!it || (this.view.stage ?? 99) < 99) { this.touch(); return; } const f = this.footprint(it), n = 64, p = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, r = Math.max(0.35, f.r) * 1.04; let x = it.x + Math.cos(a) * r, z = it.z + Math.sin(a) * r; const q = Math.hypot(x, z), L = this.d.inner - 0.06; if (q > L) { x *= L / q; z *= L / q; } p.push(new THREE.Vector3(x, this.ground(x, z) + 0.07, z)); } this.ring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 128, 0.017, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 1.1), depthTest: false, transparent: true, opacity: 0.8 })); this.ring.renderOrder = 9; this.scene.add(this.ring); this.touch(); }
  #ray(ev) { const b = this.canvas.getBoundingClientRect(), r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1), this.camera); return r.ray; }
  pick(ray) { let best = null, bs = 1; const c = new THREE.Vector3(), q = new THREE.Vector3(); for (const it of this.view.build.items) { if (!this.meshes.has('i' + it.id)) continue; const f = this.footprint(it), y = this.ground(it.x, it.z); const hh = Math.max(0.35, f.h); for (let j = 0; j < 4; j++) { c.set(it.x, y + hh * (0.2 + 0.25 * j), it.z); ray.closestPointToPoint(c, q); const s = q.distanceTo(c) / (Math.max(0.42, f.r) * 0.9) + 0.012 * f.r; if (s < bs) { bs = s; best = it; } } } return best; }
  #pointer() {
    let down = null; const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0)), hit = new THREE.Vector3();
    this.canvas.addEventListener('pointerdown', (e) => { if (!this.view || (this.view.stage ?? 99) < 99 || this.view.locked) return; const ray = this.#ray(e), it = this.pick(ray); down = { x: e.clientX, y: e.clientY, it, id: e.pointerId, moved: false }; if (it) { this.controls.enabled = false; plane.constant = -this.ground(it.x, it.z) - 0.15; ray.intersectPlane(plane, hit); down.off = [it.x - hit.x, it.z - hit.z]; down.from = [it.x, it.z]; } }, true);
    addEventListener('pointermove', (e) => { if (!down || e.pointerId !== down.id) return; if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true; if (!down.moved || !down.it) return; if (!this.#ray(e).intersectPlane(plane, hit)) return; let x = hit.x + down.off[0], z = hit.z + down.off[1]; const L = this.d.inner - Math.min(0.5, this.footprint(down.it).r * 0.45), r = Math.hypot(x, z); if (r > L) { x *= L / r; z *= L / r; } const m = this.meshes.get('i' + down.it.id).o; m.userData.base ??= m.position.clone(); m.position.set(m.userData.base.x + x - down.from[0], m.userData.base.y + this.ground(x, z) - this.ground(...down.from), m.userData.base.z + z - down.from[1]); down.to = [x, z]; if (this.ring) this.ring.position.set(x - down.from[0], 0, z - down.from[1]); this.dragging = true; this.touch(); });
    const up = (e) => { if (!down || e.pointerId !== down.id) return; this.controls.enabled = true; this.dragging = false; const d = down; down = null; if (d.it && d.to) this.onmove(d.it.id, +d.to[0].toFixed(3), +d.to[1].toFixed(3)); else if (!d.moved) this.onpick(d.it?.id ?? null); }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  look(name) { const c = this.camera, t = this.controls.target, portrait = this.W / this.H < 0.95; const V = { front: [[-6.6, 11.4, 35.5], [0, 6.9, 0]], inside: [[-2.6, 7.6, 14.5], [0, 4.0, 0]], top: [[0.4, 26, 13], [0, 3.6, 0]], layers: [[-9, 4.2, 14], [0, 2.1, 0]], cork: [[-6, 7.5, 17], [0, 12.2, 0]] }[name] || null; if (!V) return; const k = portrait ? 1.12 : 1; this.fly = { p0: c.position.clone(), t0: t.clone(), p1: new THREE.Vector3(...V[0]).sub(new THREE.Vector3(...V[1])).multiplyScalar(k).add(new THREE.Vector3(...V[1])), t1: new THREE.Vector3(...V[1]), s: performance.now() };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; if (reduce) { c.position.copy(this.fly.p1); t.copy(this.fly.t1); this.fly = null; this.touch(); return; } this.tick = () => { if (!this.fly) return; const f = clamp((performance.now() - this.fly.s) / 900), e = f * f * (3 - 2 * f); c.position.lerpVectors(this.fly.p0, this.fly.p1, e); t.lerpVectors(this.fly.t0, this.fly.t1, e); this.touch(); if (f >= 1) this.fly = null; }; }
}
