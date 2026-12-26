// Headless test of the chains, seconds: node src/creature/iron/rope.test.mjs
// The creature's own motion with a body of the right girth, flown straight and steered hard: no corners, no stretched links, no wild swings
// while anything can be seen, the same result every time, and a step of no length changes nothing.
import * as THREE from 'three';
import { Creature } from '../creature.js';
import { sectionRadius, L } from '../shape.js';
import { buildIron } from './iron.js';
import { Flight } from '../../flight/flight.js';
import { Autopilot } from '../../core/autopilot.js';
import { Director } from '../../core/director.js';
const only = process.argv[2]; let bad = 0; const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(58)} ${value.toFixed(3).padStart(9)} ${unit}  [${lo}, ${hi}]`); };
const renderer = { getRenderTarget: () => null, setRenderTarget() {}, render() {}, initTexture() {} };
function fly(hands, seconds, each) {
  const ctx = { time: 0, settings: { reducedShake: false }, quality: 'high', renderer, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), input: { state: { x: 0, y: 0, boost: false, tether: false } } }, top = (x, z) => 26 * Math.sin(x / 210) * Math.sin(z / 260);
  ctx.env = { cloudHeight: top, cloudDensity: p => p.y < top(p.x, p.z) ? 1 : 0 }; ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx); const c = ctx.creature = new Creature(ctx.director.pilot.view); c.radius = (s, t) => sectionRadius(Math.min(Math.max(s, 0.0005), 0.9995) * L, t);
  ctx.flight = new Flight(ctx); for (const p of [ctx.autopilot, ctx.director, c, ctx.flight]) p.reset(); c.iron = buildIron({ renderer, camera: ctx.camera }, c); c.iron.reset(); const h = 1 / 120;
  for (let f = 0; f < seconds * 60; f++) { for (let k = 0; k < 2; k++) { ctx.time += h; if (hands) [ctx.input.state.x, ctx.input.state.y] = hands(ctx.time); else ctx.autopilot.step(h); ctx.director.step(h); c.motion.step(h); c.iron.step(h); ctx.flight.step(h); } c.iron.update(1 / 60); each?.(c.iron, ctx.time); }
  return c.iron;
}
const sum = r => { let s = 0; for (let i = 0; i < r.count; i++) s += r.x[i] * 1.1 + r.y[i] * 1.7 + r.z[i]; return s; }, SEEN = -80; // metres: below this the cloud hides everything

if (!only || only === 'zero') {
  const iron = fly(null, 3), r = iron.ropes, before = sum(r), v = r.vx[9]; for (const dt of [0, -0.01, NaN]) { iron.step(dt); r.step(dt); }
  check('a step of no length moves the chains', Math.abs(sum(r) - before) + Math.abs(r.vx[9] - v), 0, 0); iron.update(0); iron.step(1 / 120); iron.update(1 / 60);
  check('numbers that are not numbers after it', [...r.x, ...r.vy, ...iron.debug.data].filter(q => !Number.isFinite(q)).length, 0, 0);
  check('ropes and poles are open to the sound', iron.ropes === iron.debug.ropes && iron.poles === iron.debug.poles && iron.poles.length === iron.ropes.chains.length ? 1 : 0, 1, 1);
}
const plans = { straight: null, 'full right': t => [t > 20.5 && t < 30 ? 1 : 0, 0], weaving: t => [t > 14 ? Math.sign(Math.sin(t * 1.3)) : 0, 0.3 * Math.sin(t * 0.9)], 'turning early': t => [t > 12 && t < 16 ? 1 : t > 18 && t < 23 ? -1 : 0, 0], circling: t => [t > 21 ? 1 : 0, 0] };
for (const [name, hands] of Object.entries(plans)) {
  if (only && !name.includes(only)) continue; let bend = 0, long = 0, swing = 0, turn = 0; const last = {};
  const iron = fly(hands, 48, ({ ropes: r }, t) => { if (t < 16) return; r.chains.forEach((c, k) => { for (let i = c.a + 2; i < c.a + c.n; i++) { if (r.y[i] < SEEN) { last[i] = null; continue; } const j = i - 1, ax = r.x[i] - r.x[j], ay = r.y[i] - r.y[j], az = r.z[i] - r.z[j], bx = r.x[i + 1] - r.x[i], by = r.y[i + 1] - r.y[i], bz = r.z[i + 1] - r.z[i], l = Math.hypot(ax, ay, az);
    bend = Math.max(bend, Math.acos(Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / l / Math.hypot(bx, by, bz)))) * 180 / Math.PI); long = Math.max(long, Math.abs(l / r.seg[i] - 1)); const v = [r.vx[i] - r.bx[i], r.vy[i] - r.by[i], r.vz[i] - r.bz[i]]; swing = Math.max(swing, Math.hypot(...v)); const free = r.h[i] > c.clear + 1; if (last[i] && free) turn = Math.max(turn, Math.hypot(...v.map((q, n) => q - last[i][n]))); last[i] = free ? v : null; /* a link that lands on the skin may stop at once */ } }); });
  console.log('\n' + name); check('sharpest corner between two links', bend, 0, 45, 'deg'); check('longest stretch of a link', long, 0, 0.03); check('fastest swing against the skin', swing, 0, 30, 'm/s'); check('largest change of it in one frame, in the air', turn, 0, 6, 'm/s');
  if (name === 'weaving') check('the same flight again differs by', Math.abs(sum(iron.ropes) - sum(fly(hands, 48).ropes)), 0, 0);
}
console.log(bad ? `\n${bad} FAILED` : '\nall fine'); process.exit(bad ? 1 : 0);
