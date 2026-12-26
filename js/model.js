// The test bench. A simple day-by-day estimate of air, water and light in the jar and how each plant copes.
// The rules are rough on purpose: they rank one build against another, they do not predict a date.
import { PLANTS, WINDOWS } from './data.js';
import { jarDims, areaIn2 } from './jar.js';
import { layerStack } from './ground.js';
import { clamp, lerp } from './noise.js';

export const ML_IN3 = 16.387, CUP_IN3 = 14.4375;
const HOLD = { tropical: 0.38, potting: 0.45, gritty: 0.2 }; // share of the soil's volume that can hold water
/** How well the jar holds its own air: 0 is an open plate, 1 is sealed. */
export const seal = (b) => (b.cover ? { on: 0.95, ajar: 0.72, off: 0.5 } : { on: 0.38, ajar: 0.28, off: 0.15 })[b.lid];

export function volumes(b) {
  const d = jarDims(b.jar), A = areaIn2(d), soil = A * (b.soil.depth + b.soil.slope / 2);
  return { d, area: A, drain: A * b.drain.depth, charcoal: A * b.charcoal, soil, capacity: soil * ML_IN3 * HOLD[b.soil.type], reservoir: A * b.drain.depth * ML_IN3 * 0.4 };
}
/** Daily light at height y, in mol per square metre. White LEDs give about 1 umol/m2/s for every 54 lux. */
export function dailyLight(b, y) {
  const d = jarDims(b.jar); let led = 0;
  if (b.light.on && b.light.type !== 'none' && b.lid !== 'off') { const m = Math.max(0.05, (d.corkBottom - y) * 0.0254); led = 0.75 * ((b.light.lumens / Math.PI / (m * m)) / 53.8) * b.light.hours * 3600 / 1e6; }
  return { led, room: WINDOWS[b.room.window].dli, total: led + WINDOWS[b.room.window].dli };
}
export function dailyLoss(b, theta = 0.6) { return volumes(b).area * 6.4516 * 0.13 * (1 - seal(b)) * (1 - b.room.rh / 100) * Math.pow(clamp(theta, 0, 1), 0.6); }
export function humidity(b, theta) { const S = seal(b); return clamp(b.room.rh + (97 - b.room.rh) * S * clamp(0.35 + 1.0 * theta, 0, 1) + b.water.mist * 6 * (1 - S), 5, 99); }
export function temperature(b) { return b.room.temp + (b.light.on && b.lid !== 'off' ? (b.light.lumens / 100) * 0.7 * lerp(0.5, 1, seal(b)) : 0) + (b.room.window === 'sun' ? lerp(8, 28, seal(b)) : 0); }
/** The soil moisture that suits everything planted here, or the best compromise. */
export function targetWet(b) { const w = b.items.filter((i) => i.type === 'plant').map((i) => PLANTS[i.kind].wet); if (!w.length) return 0.55; const lo = Math.max(...w.map((x) => x[0])), hi = Math.min(...w.map((x) => x[1])); return lo < hi ? lerp(lo, hi, 0.45) : w.reduce((a, x) => a + (x[0] + x[1]) / 2, 0) / w.length; }
/** Replace exactly what the jar loses, in a practical amount. */
export function suggestWater(b) { const t = targetWet(b), loss = Math.max(0.08, dailyLoss(b, t) - b.water.mist * 1.5), ml = clamp(Math.round((loss * (seal(b) > 0.8 ? 60 : 9)) / 5) * 5, 10, 120); return { ml, every: clamp(Math.round(ml / loss), 3, 120) }; }

const WORD = { dry: 'air too dry', damp: 'air too damp', dark: 'too little light', bright: 'too much light', thirsty: 'soil too dry', soggy: 'soil too wet', hot: 'too hot' };
export const why = (k) => WORD[k];
function stresses(p, rh, dli, th, t) { return { dry: (p.rh[0] - rh) / 24, damp: (rh - p.rh[1]) / 22, dark: (p.dli[0] - dli) / p.dli[0], bright: (dli - p.dli[1]) / (2.2 * p.dli[1]), thirsty: (p.wet[0] - th) / 0.24, soggy: (th - p.wet[1]) / 0.2, hot: (t - 84) / 12 }; }

/** Run a year. Returns weekly snapshots plus the first week each plant is in trouble, and why. */
export function forecast(b) {
  const V = volumes(b), L = layerStack(b, V.d), T = temperature(b), start = targetWet(b); let water = V.capacity * start, pool = 0;
  const ps = b.items.filter((i) => i.type === 'plant').map((i) => { const p = PLANTS[i.kind], tall = { tall: 2.2, leafy: 1, moss: 0.4, dry: 0.8 }[p.group], li = dailyLight(b, L.soilY(i.z) + tall); return { i, p, dli: li.total, health: 1, growth: 1, first: null, acc: {}, now: {} }; });
  const weeks = [];
  const snap = (w) => { const th = clamp(water / V.capacity, 0, 1.15); weeks.push({ w, theta: th, rh: humidity(b, th), pool: clamp(pool / Math.max(1, V.reservoir), 0, 1.2), temp: T, plants: Object.fromEntries(ps.map((q) => [q.i.id, { health: q.health, growth: q.growth, cause: Object.entries(q.now).filter((e) => e[1] > 0.08).sort((a, c) => c[1] - a[1])[0]?.[0] || null }])) }); };
  snap(0);
  for (let day = 1; day <= 364; day++) {
    if (day % b.water.every === 0) water += b.water.ml; water += b.water.mist * 1.5;
    if (water > V.capacity * 0.9) { const ex = water - V.capacity * 0.9; pool += ex; water -= ex; } if (pool > V.reservoir) { water = Math.min(V.capacity * 1.15, water + pool - V.reservoir); pool = Math.min(pool, V.reservoir * 1.2); }
    const th = water / V.capacity, loss = dailyLoss(b, th); water = Math.max(0, water - loss); const wick = Math.min(pool, loss * 0.25); pool -= wick; water += wick * 0.6; const rh = humidity(b, th);
    for (const q of ps) { const s = stresses(q.p, rh, q.dli, th, T); let m = 0; for (const k in s) { const v = clamp(s[k], 0, 1.4); q.now[k] = lerp(q.now[k] || 0, v, 0.12); q.acc[k] = (q.acc[k] || 0) + v; m = Math.max(m, q.now[k]); }
      q.health = clamp(m < 0.1 ? q.health + 0.01 * (1 - q.health) : q.health - 0.015 * Math.pow(m, 1.25)); if (q.first === null && q.health < 0.72) q.first = Math.ceil(day / 7); q.growth += (q.p.grow / 364) * q.health * (q.health > 0.5 ? 1 : 0) * clamp(q.dli / (q.p.dli[0] * 1.6), 0.2, 1.1); }
    if (day % 7 === 0) snap(day / 7);
  }
  return { weeks, temp: T, load: ps.reduce((a, q) => a + Object.values(q.acc).reduce((x, y) => x + y, 0), 0), plants: ps.map((q) => ({ id: q.i.id, kind: q.i.kind, dli: q.dli, first: q.first, end: q.health, cause: Object.entries(q.acc).sort((a, c) => c[1] - a[1])[0].filter((x, i, a) => a[1] > 8)[0] || null })) };
}

/** Problems with the build as it stands, each with a plain reason and, where possible, a one-tap fix. */
export function checks(b, f = forecast(b)) {
  const V = volumes(b), L = layerStack(b, V.d), out = [], ps = f.plants, say = (level, text, why, fix) => out.push({ level, text, why, fix }); const name = (l) => { const n = [...new Set(l.map((p) => PLANTS[p.kind].name.toLowerCase()))]; return n.length < 3 ? n.join(' and ') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`; };
  const over = L.soilFront - (b.jar.lip - 0.35); if (over > 0.02) say('bad', 'Soil sits too close to the opening', `It should stop at least ⅓ in below the lip, or it will spill every time you water. Lower the front by about ${Math.max(0.1, over).toFixed(1)} in.`, { label: 'Lower the soil', keep: true, do: (x) => { x.soil.depth = Math.max(0.8, +(x.soil.depth - over - 0.03).toFixed(2)); } });
  const by = (c) => ps.filter((p) => p.first !== null && p.cause === c);
  let l; if ((l = by('dry')).length) say('bad', `The air is too dry for ${name(l)}`, `Expect about ${Math.round(f.weeks[4].rh)}% humidity inside. The front opening lets damp air fall out.`, b.cover ? { label: 'Put the cork on', do: (x) => { x.lid = 'on'; } } : { label: 'Cover the opening', do: (x) => { x.cover = true; x.lid = x.lid === 'off' ? 'on' : x.lid; Object.assign(x.water, { mist: 0 }); Object.assign(x.water, suggestWater(x)); } });
  if ((l = by('damp')).length) say('bad', `The air is too damp for ${name(l)}`, 'Succulents store water. Sealed in, they rot from the base.', { label: 'Open the jar up', do: (x) => { x.cover = false; x.lid = 'off'; } });
  if ((l = by('dark')).length) { const need = Math.max(...l.map((p) => PLANTS[p.kind].dli[0])); say('bad', `Not enough light for ${name(l)}`, `They get about ${Math.min(...l.map((p) => p.dli)).toFixed(1)} mol of light a day and need ${need}.`, b.light.lumens < 800 || b.light.hours < 12 || !b.light.on || b.light.type === 'none' ? { label: 'Use a brighter light', do: (x) => { x.light.on = true; if (x.light.type === 'none') x.light.type = 'usb'; if (x.lid === 'off') x.lid = 'on'; x.light.hours = Math.max(12, x.light.hours); const k = dailyLight({ ...x, light: { ...x.light, lumens: 100 } }, L.soilFront + 0.8).led / 100; x.light.lumens = clamp(Math.ceil(((need * 1.15 - WINDOWS[x.room.window].dli) / k) / 50) * 50, x.light.lumens, 800); } } : null); }
  if ((l = by('bright')).length) say('bad', `Too much light for ${name(l)}`, 'Moss and ferns bleach in strong light.', { label: 'Move it away from the sun', do: (x) => { if (x.room.window === 'sun') x.room.window = 'north'; x.light.lumens = Math.min(x.light.lumens, 400); } });
  if (by('thirsty').length || by('soggy').length) { const wet = by('soggy'), s = suggestWater(b); say('bad', wet.length ? `The soil stays too wet for ${name(wet)}` : `The soil dries out under ${name(by('thirsty'))}`, wet.length ? 'Water has nowhere to go in a jar with no drain hole, so it has to be rationed.' : 'More water leaves the jar than you put in.', s.ml !== b.water.ml || s.every !== b.water.every ? { label: 'Use the suggested watering', do: (x) => Object.assign(x.water, suggestWater(x)) } : null); }
  if (f.temp > 84) say('bad', `It could reach ${Math.round(f.temp)}°F inside`, 'Glass traps the sun’s heat. Direct sun can cook a terrarium in an afternoon.', { label: 'Move it out of the sun', do: (x) => { x.room.window = 'bright'; } });
  const dryP = ps.filter((p) => PLANTS[p.kind].group === 'dry'), wetP = ps.filter((p) => PLANTS[p.kind].rh[0] >= 58); if (dryP.length && wetP.length) say('bad', 'These plants want opposite things', `${cap(name(dryP))} need dry air. ${cap(name(wetP))} need damp air. No setting suits both.`, null);
  const cats = [...new Set(ps.filter((p) => PLANTS[p.kind].cats === 'avoid').map((p) => PLANTS[p.kind].name))]; if (cats.length) say('warn', `${cats.join(' and ')}: keep away from cats`, 'The opening is at paw height, so choose something else if a cat can reach the jar.', { label: 'Swap for spikemoss', do: (x) => x.items.forEach((i) => { if (PLANTS[i.kind]?.cats === 'avoid') { i.kind = 'clubMoss'; } }) });
  const foot = b.items.filter((i) => i.type === 'plant' && PLANTS[i.kind].group !== 'moss').length, room = Math.max(2, Math.round(V.area / 4.2)); if (foot > room) say('warn', 'It will get crowded', `This jar comfortably holds about ${room} plants plus moss. Leaves pressed together or against glass stay wet and rot.`, null);
  if (V.soil && b.soil.depth < 1.2 && ps.some((p) => PLANTS[p.kind].group !== 'moss')) say('warn', 'The soil is shallow', 'Roots want at least 1½ in. Moss alone can manage with less.', null);
  if (b.light.type !== 'none' && b.light.lumens > 600) say('warn', 'That is a hot light to bury in cork', 'Anything above about 6 watts needs air around it. Leave the back of the light uncovered and check it by hand after an hour.', null);
  // only offer a fix that really helps: try it on a copy first
  for (const c of out) if (c.fix && !c.fix.keep) { const t = structuredClone(b); c.fix.do(t); const g = forecast(t); if (!(g.load < f.load * 0.97 || g.temp < f.temp - 3 || (c.level === 'warn' && g.load <= f.load + 5))) c.fix = null; }
  return out;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
