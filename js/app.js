// The panel: design, forecast and build guide, plus saving and sharing.
import { Stage } from './stage.js';
import { PLANTS, GROUPS, HARDSCAPE, DRAINS, SOILN, WINDOWS, PRESETS, CATS, SOURCES } from './data.js';
import { forecast, checks, suggestWater, dailyLight, volumes, seal, why } from './model.js';
import { layerStack } from './ground.js';
import { steps, inch, spoons } from './guide.js';
import { clamp } from './noise.js';

const $ = (s, r = document) => r.querySelector(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('terrarium.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('terrarium.' + k, JSON.stringify(v)); } catch { /* private window: carry on without saving */ } } };
const clone = (x) => structuredClone(x);

// ---- links and checking what comes in ----------------------------------------
const enc = (b) => btoa(unescape(encodeURIComponent(JSON.stringify(b)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
function tidy(raw) { // a shared link can hold anything, so rebuild it from known values only
  const D = clone(PRESETS[0].build), n = (v, lo, hi, d) => (Number.isFinite(+v) ? clamp(+v, lo, hi) : d), o = (v, set, d) => (Object.hasOwn(set, v) ? v : d), b = raw && typeof raw === 'object' ? raw : {}, g = (k) => b[k] && typeof b[k] === 'object' ? b[k] : {};
  const L = { mesh: 1, sphagnum: 1, none: 1 };
  return { v: 1, jar: { diameter: n(g('jar').diameter, 4, 10, 4.75), height: n(g('jar').height, 9, 20, 14), lip: n(g('jar').lip, 2, 5, 3.1) }, drain: { type: o(g('drain').type, DRAINS, 'leca'), depth: n(g('drain').depth, 0, 1.5, 0.75) }, barrier: o(b.barrier, L, 'mesh'), charcoal: n(b.charcoal, 0, 0.5, 0.2), soil: { type: o(g('soil').type, SOILN, 'tropical'), depth: n(g('soil').depth, 0.8, 3, 1.5), slope: n(g('soil').slope, 0, 2, 0.8) }, top: o(b.top, { none: 1, sand: 1, pebbles: 1 }, 'none'), lid: o(b.lid, { on: 1, ajar: 1, off: 1 }, 'on'), cover: !!b.cover,
    light: { type: o(g('light').type, { usb: 1, battery: 1, none: 1 }, 'usb'), on: g('light').on !== false, kelvin: +o(g('light').kelvin, { 3000: 1, 4000: 1, 5000: 1, 6500: 1 }, 4000), lumens: n(g('light').lumens, 50, 800, 300), hours: n(g('light').hours, 4, 18, 12) }, water: { ml: n(g('water').ml, 5, 150, 20), every: Math.round(n(g('water').every, 2, 120, 60)), mist: Math.round(n(g('water').mist, 0, 2, 0)) }, room: { window: o(g('room').window, WINDOWS, 'north'), rh: n(g('room').rh, 15, 80, 40), temp: n(g('room').temp, 55, 90, 70) }, seed: 3,
    items: (Array.isArray(b.items) ? b.items : D.items).slice(0, 24).filter((i) => i && (Object.hasOwn(PLANTS, i.kind) || Object.hasOwn(HARDSCAPE, i.kind))).map((i, k) => ({ id: k + 1, type: Object.hasOwn(HARDSCAPE, i.kind) ? 'hard' : 'plant', kind: i.kind, x: n(i.x, -5, 5, 0), z: n(i.z, -5, 5, 0), size: n(i.size, 0.4, 1.8, 1), rot: n(i.rot, -7, 7, 0), seed: Math.round(n(i.seed, 1, 9999, 4)) })) };
}
const fresh = (p) => { const b = clone(p.build); if (p.id !== 'wrong') Object.assign(b.water, suggestWater(b)); return b; };
let B; const params = new URLSearchParams(location.hash.slice(1)); try { B = params.has('b') ? tidy(dec(params.get('b'))) : tidy(store.get('build', null) || fresh(PRESETS[0])); } catch { B = fresh(PRESETS[0]); }

const S = { tab: 'design', week: 0, step: store.get('step', 0), ticks: store.get('ticks', {}), evening: false, sel: null, preset: !params.has('b') && !store.get('build', null) ? 'forest' : null, open: new Set(['Plants']), playing: false }; let F = forecast(B), undo = [];
const stage = new Stage($('#c'), matchMedia('(max-width:900px)').matches ? { samples: 64, detail: 0.6, maxPixels: 1.3e6 } : {});

// ---- keeping the picture in step with the panel -------------------------------
function paint() {
  const guide = S.tab === 'guide' && steps(B)[S.step], w = S.tab === 'forecast' ? F.weeks[S.week] : F.weeks[0], b = clone(B); let st = 99;
  if (guide) { st = guide.stage; const mid = st >= 1 && st < 8; if (mid || (st === 0 && guide.id !== 'light')) b.cover = false; if (guide.lid) b.lid = guide.lid; else if (mid || guide.id === 'clean') b.lid = 'off'; }
  const lit = b.light.on && b.light.type !== 'none' && b.lid !== 'off' && !(guide && st < 8 && !guide.lit); if (!lit) b.light.on = false;
  const mist = !guide || st === 8 ? clamp((w.rh - 87) / 10) * 0.55 : 0;
  stage.setRoom({ day: S.evening ? 0.12 : WINDOWS[B.room.window].day, led: lit ? B.light.lumens : 0, kelvin: B.light.kelvin });
  stage.setBuild({ build: b, stage: st, junk: !!guide?.junk, wet: guide && st < 8 ? 0.35 : w.theta, pool: guide && st < 8 ? 0 : w.pool, mist, state: Object.fromEntries(Object.entries(w.plants).map(([k, v]) => [k, { growth: v.growth, health: S.tab === 'forecast' ? v.health : 1 }])), locked: S.tab !== 'design' });
}
let later; const paintSoon = () => { clearTimeout(later); later = setTimeout(paint, 60); };
function change(fn, { redraw = true, mark = true } = {}) { if (mark) { undo.push(clone(B)); if (undo.length > 60) undo.shift(); } fn(B); F = forecast(B); store.set('build', B); if (redraw) render(); paintSoon(); }
let live = null; // one undo step for a whole slider drag

// ---- small pieces of interface -------------------------------------------------
const img = (k) => `assets/thumbs/${k}.webp`;
const slider = (id, label, val, lo, hi, step, text) => `<div class="field"><label for="${id}">${label}</label><output>${text}</output><input type="range" id="${id}" data-f="${id}" min="${lo}" max="${hi}" step="${step}" value="${val}"></div>`;
const pick = (id, label, val, opts) => `<div class="field"><label for="${id}">${label}</label><select id="${id}" data-f="${id}">${Object.entries(opts).map(([k, v]) => `<option value="${k}"${String(k) === String(val) ? ' selected' : ''}>${esc(v.name || v)}</option>`).join('')}</select></div>`;
const seg = (id, val, opts, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([k, v]) => `<button data-seg="${id}" data-v="${k}" aria-pressed="${String(k) === String(val)}">${v}</button>`).join('')}</div>`;
const part = (name, hint, html) => `<details data-part="${name}"${S.open.has(name) ? ' open' : ''}><summary>${name}<span>${hint}</span></summary><div>${html}</div></details>`;
const FIELD = { // how each control writes to the build, and how it reads back
  drain: [(b, v) => (b.drain.depth = v), (v) => inch(v)], drainType: [(b, v) => (b.drain.type = v)], barrier: [(b, v) => (b.barrier = v)], char: [(b, v) => (b.charcoal = v), (v) => (v < 0.03 ? 'none' : inch(v))], soilType: [(b, v) => (b.soil.type = v)], soil: [(b, v) => (b.soil.depth = v), (v) => inch(v)], slope: [(b, v) => (b.soil.slope = v), (v) => (v < 0.06 ? 'flat' : '+' + inch(v))], top: [(b, v) => (b.top = v)],
  lightType: [(b, v) => (b.light.type = v)], lumens: [(b, v) => (b.light.lumens = v), (v) => `${v} lumens`], hours: [(b, v) => (b.light.hours = v), (v) => `${v} hours`], kelvin: [(b, v) => (b.light.kelvin = +v)], window: [(b, v) => (b.room.window = v)],
  ml: [(b, v) => (b.water.ml = v), (v) => `${v} ml, ${spoons(v)}`], every: [(b, v) => (b.water.every = v), (v) => (v === 1 ? 'every day' : `every ${v} days`)], mist: [(b, v) => (b.water.mist = +v)], rh: [(b, v) => (b.room.rh = v), (v) => `${v}%`], temp: [(b, v) => (b.room.temp = v), (v) => `${v}°F`],
  diameter: [(b, v) => (b.jar.diameter = v), (v) => inch(v)], height: [(b, v) => (b.jar.height = v), (v) => inch(v)], lip: [(b, v) => (b.jar.lip = v), (v) => inch(v)],
};
const LID = { on: 'Cork on', ajar: 'Ajar', off: 'Cork off' }, KEL = { 3000: 'Warm', 4000: 'Neutral', 5000: 'Daylight', 6500: 'Cool' };
const readouts = (w) => { const L = layerStack(B, volumes(B).d); return `<dl class="read"><div><dt>Humidity</dt><dd>${Math.round(w.rh)}%</dd></div><div><dt>Daily light</dt><dd>${dailyLight(B, L.soilFront + 1).total.toFixed(1)} mol</dd></div><div><dt>Soil</dt><dd>${w.theta > 0.95 ? 'Soggy' : w.theta > 0.75 ? 'Wet' : w.theta > 0.38 ? 'Damp' : w.theta > 0.16 ? 'Drying' : 'Dry'}</dd></div></dl>`; };
let fixes = []; const checkList = () => { const c = checks(B, F); fixes = c.map((x) => x.fix); return `<ul class="checks">${c.length ? c.map((x, i) => `<li class="${x.level}"><b>${esc(x.text)}</b><span>${esc(x.why)}</span>${x.fix ? `<button class="btn" data-fix="${i}">${x.fix.label}</button>` : ''}</li>`).join('') : '<li class="ok"><b>This build should do well</b><span>Every plant suits the air, light and water it will get.</span></li>'}</ul>`; };

function design() {
  const b = B, V = volumes(b), saved = store.get('saved', []);
  return `<h2>Start from</h2><div class="presets">${PRESETS.map((p) => `<button data-preset="${p.id}" aria-pressed="${S.preset === p.id}"><b>${p.name}</b><span>${p.note}</span></button>`).join('')}</div>
  <h2>How this build looks</h2>${readouts(F.weeks[0])}${checkList()}
  ${part('Plants', `${b.items.filter((i) => i.type === 'plant').length} planted`, `<p class="muted small">Tap to add. Drag a plant in the jar to move it, or tap it to resize or remove it.</p>${Object.entries(GROUPS).map(([g, t]) => `<h3>${t}</h3><div class="species">${Object.entries(PLANTS).filter(([, p]) => p.group === g).map(([k, p]) => `<button data-add="${k}"><img src="${img(k)}" alt="" loading="lazy">${p.name}<small class="${p.cats === 'avoid' ? 'avoid' : ''}">${p.cats === 'avoid' ? 'Not for cats' : p.easy}</small></button>`).join('')}</div>`).join('')}`)}
  ${part('Stones and wood', `${b.items.filter((i) => i.type === 'hard').length} placed`, `<div class="species">${Object.entries(HARDSCAPE).map(([k, n]) => `<button data-add="${k}"><img src="${img(k)}" alt="" loading="lazy">${n}</button>`).join('')}</div>`)}
  ${part('Layers', `${inch(layerStack(b, V.d).soilFront)} deep at the front`, slider('drain', 'Drainage', b.drain.depth, 0, 1.5, 0.05, FIELD.drain[1](b.drain.depth)) + pick('drainType', 'Drainage material', b.drain.type, DRAINS) + pick('barrier', 'Barrier', b.barrier, { mesh: 'Mesh', sphagnum: 'Sphagnum moss', none: 'None' }) + slider('char', 'Charcoal', b.charcoal, 0, 0.5, 0.05, FIELD.char[1](b.charcoal)) + slider('soil', 'Soil at the front', b.soil.depth, 0.8, 3, 0.05, FIELD.soil[1](b.soil.depth)) + slider('slope', 'Rise toward the back', b.soil.slope, 0, 2, 0.05, FIELD.slope[1](b.soil.slope)) + pick('soilType', 'Soil', b.soil.type, SOILN) + pick('top', 'Topping', b.top, { none: 'None', sand: 'Sand', pebbles: 'Pebbles' }))}
  ${part('Light', b.light.type === 'none' ? 'Room light only' : `${b.light.lumens} lumens, ${b.light.hours} hours`, pick('lightType', 'In the cork', b.light.type, { usb: 'USB LED puck', battery: 'Battery LED puck', none: 'No light' }) + (b.light.type === 'none' ? '' : slider('lumens', 'Brightness', b.light.lumens, 50, 800, 25, FIELD.lumens[1](b.light.lumens)) + slider('hours', 'Hours a day', b.light.hours, 4, 18, 1, FIELD.hours[1](b.light.hours)) + seg('kelvin', b.light.kelvin, KEL, 'Light color')) + pick('window', 'Where it stands', b.room.window, WINDOWS))}
  ${part('Air and water', b.cover ? 'Opening covered' : 'Opening uncovered', seg('lid', b.lid, LID, 'Cork') + seg('cover', b.cover ? 'yes' : 'no', { no: 'Front open', yes: 'Front covered' }, 'Front opening') + slider('ml', 'Each watering', b.water.ml, 5, 150, 5, FIELD.ml[1](b.water.ml)) + slider('every', 'How often', b.water.every, 2, 120, 1, FIELD.every[1](b.water.every)) + seg('mist', b.water.mist, { 0: 'No misting', 1: 'Mist daily', 2: 'Twice daily' }, 'Misting') + `<button class="btn" data-act="water">Use the suggested watering</button><h3>Your room</h3>` + slider('rh', 'Humidity', b.room.rh, 15, 80, 1, FIELD.rh[1](b.room.rh)) + slider('temp', 'Temperature', b.room.temp, 55, 90, 1, FIELD.temp[1](b.room.temp)) + '<p class="muted small">Heated rooms in winter often sit near 25–35%.</p>')}
  ${part('Jar size', `${inch(b.jar.diameter)} across`, slider('diameter', 'Width, side to side', b.jar.diameter, 4, 10, 0.125, FIELD.diameter[1](b.jar.diameter)) + slider('height', 'Height with the cork in', b.jar.height, 9, 20, 0.25, FIELD.height[1](b.jar.height)) + slider('lip', 'Table to the lip of the opening', b.jar.lip, 2, 5, 0.1, FIELD.lip[1](b.jar.lip)) + '<p class="muted small">Set from a photo. Measure yours and correct these, because every amount in the build guide depends on them.</p>')}
  <h2>Saved builds</h2><form class="saverow" data-form="save"><input name="n" maxlength="40" placeholder="Name this build" aria-label="Name this build"><button class="btn">Save</button></form>${saved.length ? `<ul class="saved">${saved.map((s, i) => `<li>${esc(s.name)}<div><button class="link" data-load="${i}">Open</button><button class="link" data-del="${i}">Delete</button></div></li>`).join('')}</ul>` : '<p class="muted small">Saved in this browser only. Use Copy link to move a build to another device.</p>'}`;
}
function outcome() {
  const w = F.weeks[S.week], plants = B.items.filter((i) => i.type === 'plant');
  return `<div class="week"><div class="top"><strong>${S.week === 0 ? 'Planting day' : S.week < 9 ? `Week ${S.week}` : `Month ${Math.min(12, Math.round(S.week / 4.345))}`}</strong><button class="btn" data-act="play">${S.playing ? 'Pause' : S.week >= 52 ? 'Play again' : 'Play the year'}</button></div><input type="range" id="week" min="0" max="52" step="1" value="${S.week}" aria-label="Week"></div>
  <div style="margin-top:14px">${readouts(w)}</div><ul class="fate">${plants.length ? plants.map((i) => { const s = w.plants[i.id], p = PLANTS[i.kind], r = F.plants.find((q) => q.id === i.id), h = s.health, c = s.cause || (h < 0.72 ? r.cause : null); const word = h > 0.85 ? (s.growth > 1.12 ? `Healthy, ${Math.round((s.growth - 1) * 100)}% bigger` : 'Healthy') : h > 0.72 ? 'Slightly stressed' : h > 0.45 ? 'Struggling' : h > 0.15 ? 'Dying back' : 'Dead'; return `<li><img src="${img(i.kind)}" alt=""><b>${p.name}</b><div class="bar ${h > 0.72 ? '' : h > 0.45 ? 'mid' : 'low'}"><i style="width:${Math.max(3, h * 100)}%"></i></div><span>${word}${h < 0.85 && c ? `: ${why(c)}` : ''}${r.first !== null && S.week < r.first ? `. Trouble shows around week ${r.first}` : ''}</span></li>`; }).join('') : '<li style="display:block">Nothing is planted yet. Add plants in Design.</li>'}</ul>
  <h2>What to change</h2>${checkList()}
  <details data-part="how"${S.open.has('how') ? ' open' : ''}><summary>How the forecast works<span></span></summary><div class="small muted"><p>Each day it works out how much water leaves the jar, how damp the air and soil are, and how much light reaches each plant. Then it compares that with what the species likes.</p><p style="margin-top:8px">The light sum uses a published conversion for white LEDs, and the comfort ranges follow the sources below, rounded by hand. The leak rates and the speed of decline are estimates, so trust it to compare two builds, not to name a date. A small hygrometer inside your jar will beat it.</p><ul class="src" style="margin-top:8px">${SOURCES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a></li>`).join('')}</ul></div></details>`;
}
function guide() {
  const G = steps(B); S.step = clamp(S.step, 0, G.length - 1); const g = G[S.step], done = (q) => q.check.length ? q.check.every((_, i) => S.ticks[q.id + i]) : false;
  return `<div class="prog" aria-label="Steps">${G.map((q, i) => `<button data-step="${i}" class="${done(q) ? 'done' : ''}" ${i === S.step ? 'aria-current="step"' : ''} title="${i + 1}. ${q.title}" aria-label="Step ${i + 1}: ${q.title}"></button>`).join('')}</div>
  <div class="step"><p class="muted">Step ${S.step + 1} of ${G.length}</p><h2>${g.title}</h2>${g.list ? `<table>${g.list.map(([a, c]) => `<tr><td>${esc(a)}</td><td>${esc(c)}</td></tr>`).join('')}</table>` : ''}<ol>${g.do.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
  ${g.table ? `<table>${g.table.map(([a, c]) => `<tr><td>${esc(a)}</td><td>${esc(c)}</td></tr>`).join('')}</table>` : ''}${g.safe ? `<p class="safe">${esc(g.safe)}</p>` : ''}<div class="why"><b>Why this matters</b>${esc(g.why)}</div>${g.more ? `<p>${esc(g.more)}</p>` : ''}
  ${g.tips?.length ? `<h3>For your plants</h3><table>${g.tips.map(([a, c]) => `<tr><td>${esc(a)}</td><td>${esc(c)}</td></tr>`).join('')}</table>` : ''}${g.check.length ? `<h3>Before you move on</h3>${g.check.map((t, i) => `<label class="tick"><input type="checkbox" data-tick="${g.id + i}"${S.ticks[g.id + i] ? ' checked' : ''}>${esc(t)}</label>`).join('')}` : ''}</div>
  <div class="steps-nav"><button class="btn" data-step="${S.step - 1}"${S.step ? '' : ' disabled'}>Back</button><button class="btn fill" data-step="${S.step + 1}"${S.step < G.length - 1 ? '' : ' disabled'}>${S.step < G.length - 1 ? `Next: ${G[S.step + 1].title}` : 'That’s the whole build'}</button></div>`;
}
const TABS = { design: 'Design', forecast: 'Forecast', guide: 'Build it' };
function render(top = false) {
  const el = $('#body'), y = el.scrollTop, fid = document.activeElement?.id; $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === S.tab}">${t}</button>`).join('');
  $('#tools').innerHTML = `<button class="link" data-act="undo"${undo.length ? '' : ' disabled style="opacity:.4"'}>Undo</button><button class="link" data-act="share">Copy link</button>`;
  el.innerHTML = { design, forecast: outcome, guide }[S.tab](); el.firstElementChild?.classList.add('first'); el.scrollTop = top ? 0 : y; if (fid && el.contains(document.getElementById(fid))) document.getElementById(fid).focus({ preventScroll: true });
  $('#views').innerHTML = [['front', 'Front'], ['inside', 'Close'], ['layers', 'Layers'], ['top', 'Above']].map(([k, t]) => `<button data-look="${k}">${t}</button>`).join('') + `<span class="gap"></span><button data-act="night">${S.evening ? 'Day' : 'Night'}</button><button data-act="photo">Photo</button>`; card();
}
function card() { const it = B.items.find((i) => i.id === S.sel), el = $('#sel'); if (!it || S.tab !== 'design') { el.hidden = true; return; } const p = PLANTS[it.kind], c = p && CATS[p.cats]; el.hidden = false; el.innerHTML = `<h2>${p ? `${p.name} <span class="latin">${esc(p.latin)}</span>` : HARDSCAPE[it.kind]}</h2><button class="link" data-act="close">Done</button>${p ? `<p>${p.about} Likes ${p.rh[0]}–${Math.min(95, p.rh[1])}% humidity and ${p.dli[0]}–${p.dli[1]} mol of light a day. <span title="${esc(p.catNote || c.note)}">${c.label}.</span></p>` : ''}<div class="row"><label>Size <input type="range" id="size" min="0.4" max="1.8" step="0.05" value="${it.size}"></label><label>Turn <input type="range" id="rot" min="-3.14" max="3.14" step="0.05" value="${it.rot}"></label><button class="btn" data-act="remove">Remove</button></div>`; }
let tt; const toast = (t) => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(tt); tt = setTimeout(() => (e.hidden = true), 3200); };

// ---- actions ---------------------------------------------------------------------
function add(kind) { // find the emptiest spot, tall things toward the back
  const p = PLANTS[kind], d = volumes(B).d, R = d.inner * 0.72, want = p?.group === 'tall' ? -0.55 : p?.group === 'moss' ? 0.35 : 0; let best = [0, 0], bs = -1e9; for (let k = 0; k < 80; k++) { const a = k * 2.4, r = R * Math.sqrt(k / 80), x = Math.cos(a) * r, z = Math.sin(a) * r; const near = Math.min(3, ...B.items.filter((i) => i.kind !== 'sheetMoss').map((i) => Math.hypot(i.x - x, i.z - z))); const s = near - Math.abs(z / R - want) * 0.7; if (s > bs) { bs = s; best = [x, z]; } }
  if (B.items.length >= 24) return toast('That is as much as this jar can hold.'); const id = Math.max(0, ...B.items.map((i) => i.id)) + 1; S.sel = id; S.preset = null; stage.sel = id; change((b) => b.items.push({ id, type: p ? 'plant' : 'hard', kind, x: +best[0].toFixed(2), z: +best[1].toFixed(2), size: 0.85, rot: +(Math.random() * 6 - 3).toFixed(2), seed: 1 + Math.floor(Math.random() * 900) }));
}
const select = (id) => { S.sel = id; stage.setSelected(S.tab === 'design' ? id : null); card(); };
function setTab(t) { S.tab = t; S.playing = false; if (t !== 'design') select(null); render(true); paint(); if (t === 'guide') stage.look(steps(B)[S.step].view); }
function go(i) { S.step = i; store.set('step', i); render(true); paint(); stage.look(steps(B)[S.step].view); }
function play() { if (S.playing) { S.playing = false; return render(); } S.playing = true; if (S.week >= 52) S.week = 0; let last = 0; const tick = (t) => { if (!S.playing || S.tab !== 'forecast') return; if (t - last > 420) { last = t; S.week = Math.min(52, S.week + 2); if (S.week >= 52) S.playing = false; render(); paint(); } requestAnimationFrame(tick); }; render(); requestAnimationFrame(tick); }
const ACT = {
  undo() { if (!undo.length) return; B = undo.pop(); F = forecast(B); store.set('build', B); if (!B.items.some((i) => i.id === S.sel)) select(null); render(); paint(); },
  async share() { const u = `${location.origin}${location.pathname}#b=${enc(B)}`; try { await navigator.clipboard.writeText(u); toast('Link copied. It opens this exact build.'); } catch { location.hash = 'b=' + enc(B); toast('The address bar now holds a link to this build.'); } },
  night() { S.evening = !S.evening; render(); paint(); }, close: () => select(null), remove() { const id = S.sel; select(null); change((b) => { b.items = b.items.filter((i) => i.id !== id); }); }, water: () => change((b) => Object.assign(b.water, suggestWater(b))), play,
  async photo() { toast('Taking the photo'); const s = stage.sel; stage.setSelected(null); stage.paused = true; const blob = await stage.photo(); stage.paused = false; stage.setSelected(s); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'terrarium.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Photo saved to your downloads.'); },
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.tab) setTab(d.tab); else if (d.act) ACT[d.act](); else if (d.look) stage.look(d.look); else if (d.add) add(d.add); else if (d.step !== undefined) go(+d.step);
  else if (d.preset) { const p = PRESETS.find((x) => x.id === d.preset); S.preset = p.id; S.week = 0; select(null); change((b) => { const jar = b.jar; Object.assign(b, fresh(p)); b.jar = jar; }); }
  else if (d.fix) { const f = fixes[+d.fix]; change((b) => f.do(b)); toast('Done. Undo brings it back.'); }
  else if (d.seg) { change((b) => { if (d.seg === 'lid') b.lid = d.v; else if (d.seg === 'cover') b.cover = d.v === 'yes'; else FIELD[d.seg][0](b, d.v); }); }
  else if (d.load) { select(null); change((b) => { const n = tidy(store.get('saved', [])[+d.load].build); Object.keys(n).forEach((k) => (b[k] = n[k])); }); } else if (d.del) { const s = store.get('saved', []); s.splice(+d.del, 1); store.set('saved', s); render(); }
});
document.addEventListener('submit', (e) => { e.preventDefault(); const n = e.target.n.value.trim() || `Build ${new Date().toLocaleDateString()}`, s = store.get('saved', []); s.push({ name: n, build: B }); store.set('saved', s); render(); toast(`Saved “${n}”.`); });
document.addEventListener('input', (e) => {
  const t = e.target; if (t.id === 'week') { S.week = +t.value; S.playing = false; render(); paintSoon(); return; } if (t.type !== 'range') return; if (live !== t) { undo.push(clone(B)); live = t; }
  if (t.id === 'size' || t.id === 'rot') { change((b) => { b.items.find((i) => i.id === S.sel)[t.id] = +t.value; }, { redraw: false, mark: false }); return; }
  const f = FIELD[t.dataset.f]; if (f) { change((b) => f[0](b, +t.value), { redraw: false, mark: false }); t.parentElement.querySelector('output').textContent = f[1](+t.value); }
});
document.addEventListener('change', (e) => { const t = e.target; if (t.dataset.tick) { S.ticks[t.dataset.tick] = t.checked; store.set('ticks', S.ticks); render(); return; } if (t.tagName === 'SELECT') change((b) => FIELD[t.dataset.f][0](b, t.value)); else if (t.type === 'range' && t.id !== 'week') { live = null; render(); } });
document.addEventListener('toggle', (e) => { const n = e.target.dataset?.part; if (n) e.target.open ? S.open.add(n) : S.open.delete(n); }, true);
document.addEventListener('keydown', (e) => { if (e.target.matches('input,select')) return; const it = B.items.find((i) => i.id === S.sel); if ((e.key === 'z') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ACT.undo(); } else if (it && S.tab === 'design' && (e.key === 'Delete' || e.key === 'Backspace')) ACT.remove(); else if (it && document.activeElement === $('#c') && e.key.startsWith('Arrow')) { e.preventDefault(); const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key], L = volumes(B).d.inner - 0.4; change((b) => { const q = b.items.find((i) => i.id === S.sel), x = q.x + k[0], z = q.z + k[1]; if (Math.hypot(x, z) < L) { q.x = +x.toFixed(2); q.z = +z.toFixed(2); } }); } else if (e.key === 'Escape') select(null); });

// ---- go -----------------------------------------------------------------------------
render();
try {
  await stage.init(); stage.onpick = (id) => { if (S.tab === 'design') select(id); }; stage.onmove = (id, x, z) => { S.sel = id; stage.sel = id; S.preset = null; change((b) => Object.assign(b.items.find((i) => i.id === id), { x, z })); };
  paint(); new ResizeObserver(() => stage.resize()).observe($('#view')); if (!new URLSearchParams(location.search).has('still')) stage.start(); $('#loading').classList.add('done'); window.bench = { stage, S, get B() { return B; } };
} catch (err) { console.error(err); $('#loading').innerHTML = '<p style="max-width:22em;text-align:center;padding:20px">The 3D view could not start. It needs WebGL 2. Turn on hardware acceleration in your browser settings, or try another browser. The forecast and build guide still work.</p>'; stage.setBuild = stage.setRoom = stage.look = stage.setSelected = () => {}; }
