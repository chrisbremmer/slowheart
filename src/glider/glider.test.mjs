// Headless test of how the glider moves: node src/glider/glider.test.mjs   Prints the numbers and fails if one leaves its range.
// The real flight model flies over flat cloud; the graphics card is a stand-in, so nothing is drawn.
import * as THREE from 'three';
import { Flight } from '../flight/flight.js';
import { buildGlider } from './glider.js';
const DEG = 180 / Math.PI; let bad = 0;
const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${value.toFixed(3).padStart(9)} ${unit}  [${lo}, ${hi}]`); };
const nothing = () => {}, renderer = { getRenderTarget: () => null, setRenderTarget: nothing, clear: nothing, render: nothing }, FAR = { distance: Infinity, s: 0.5, theta: 0, normal: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3() };
const ctx = { renderer, scene: new THREE.Scene(), quality: 'high', time: 0, settings: { reducedShake: false }, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), director: { phase: 'free', next: 1e9 }, input: { state: { x: 0, y: 0, boost: false, tether: false } }, env: { cloudHeight: () => 0, cloudDensity: () => 0 }, creature: { spine: { data: new Float32Array(128 * 16).fill(-9000) }, project: () => FAR } };
ctx.flight = new Flight(ctx); const g = ctx.glider = await buildGlider(ctx), u = g.debug.rig;
// Flies a plan the way main.js does. each(state, t) runs after every frame; tip = how far each wing tip stands above its resting line, in metres.
const S = { l: 0, r: 0 };
function fly(sec, plan, { fps = 60, calm = false, high = 400, each } = {}) {
  ctx.settings.reducedShake = calm; ctx.time = 0; ctx.flight.reset(); ctx.flight.pos.y = high; const n = Math.max(1, Math.ceil(120 / fps - 1e-6)), h = 1 / fps / n;
  for (let i = 0; i < Math.round(sec * fps); i++) {
    for (let k = 0; k < n; k++) { ctx.time += h; const s = ctx.input.state; s.x = s.y = 0; s.boost = false; plan(s, ctx.time - 1e-9); ctx.flight.step(h); }
    ctx.flight.updateCamera(ctx.camera, 1 / fps); g.update(1 / fps, ctx.flight); S.l = u.uWing.value.x + u.uTip.value.x; S.r = u.uWing.value.y + u.uTip.value.y; each?.(S, ctx.time);
  }
  return { l: S.l, r: S.r };
}
const level = () => {}, turn = (s, t) => { if (t > 2 && t < 4) s.x = 1; };

console.log('\nThe model');
check('full craft built before any camera came close (1 = yes)', g.debug.full ? 1 : 0, 0, 0); g.debug.grow(); // from here on the close-up meshes are checked too
let broken = 0; ctx.flight.object.add(g.object); g.object.traverse(o => { if (o.geometry) for (const k in o.geometry.attributes) for (const v of o.geometry.attributes[k].array) if (!Number.isFinite(v)) broken++; });
check('numbers in the meshes that are not numbers', broken, 0, 0); check('triangles from the chase camera', g.stats.chase, 4000, 12500);

console.log('\nWeight');
{
  const rest = fly(3, level); check('wing tips above their unloaded line in level flight', (rest.l + rest.r) / 2, 0.08, 0.2, 'm'); check('left against right in level flight', Math.abs(rest.l - rest.r), 0, 0.06, 'm');
  let trail = 0, most = 0, lean = 0, last = 0, swings = 0, was = 0, load = 0;
  fly(9, turn, { each: (s, t) => {
    if (t > 2 && t < 2.6) trail = Math.max(trail, s.r - s.l); // rolling right: the left wing rises and must hang back
    if (t > 2 && t < 4) { most = Math.max(most, (s.l + s.r) / 2); lean = Math.max(lean, u.uBody.value.x); load = Math.max(load, ctx.flight.load); }
    if (t > 4) { const d = (s.l + s.r) / 2 - 0.135; if (Math.abs(d) > 0.05) last = t - 4; if (Math.abs(d) > 0.02) { if (was && Math.sign(d) !== was) swings++; was = Math.sign(d); } }
  } });
  check('the rising wing hangs behind the sinking one in a roll', trail, 0.12, 0.6, 'm'); check(`wing tips up under ${load.toFixed(1)} g`, most, 0.35, 0.9, 'm'); check('the pilot leans into the turn', lean, 0.5, 1); check('time until the wings are at rest again', last, 0.6, 3.2, 's'); check('swings through rest on the way', swings, 0, 4);
  let v = 0, a, worst = 0; fly(6, turn, { each: s => { if (a !== undefined) { v = (s.l - a) * 60; worst = Math.max(worst, Math.abs(v)); } a = s.l; } }); check('fastest a wing tip moves against the hull', worst, 0.4, 2.6, 'm/s');
}
console.log('\nCalm');
{
  // Boosting flat out shakes everything. The same flight with "reduce camera shake": how much is left of what trembles faster than twice a second.
  const plan = (s, t) => { ctx.flight.body.boost = 1; s.boost = t > 1; }, tremble = calm => { let slow = 0, sum = 0, n = 0; fly(6, plan, { calm, each: (s, t) => { slow += (s.l - slow) * (1 - Math.exp(-12 / 60)); if (t > 3) { sum += (s.l - slow) ** 2; n++; } } }); return Math.sqrt(sum / n) * 100; };
  const a = tremble(false), b = tremble(true); check('wing tips tremble at full boost', a, 0.3, 6, 'cm'); check('with reduced shake, of that is left', b / a * 100, 0, 45, '%');
  fly(4, level); const f1 = u.uAir.value.y; fly(4, (s, t) => { s.y = t > 1 ? 1 : 0; ctx.flight.body.speed = Math.min(ctx.flight.body.speed, 40); }, {}); const f2 = u.uAir.value.y; check('cloth flutter at cruise', f1, 0.2, 0.6); check('cloth flutter close to a stall', f2, 0.7, 1.6);
}
console.log('\nThe same everywhere');
{
  const ref = []; fly(5, turn, { fps: 120, each: (s, t) => ref.push([t, s.l, s.r]) }); const at = t => ref.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a);
  for (const fps of [30, 60, 75, 144]) { let off = 0; fly(5, turn, { fps, each: (s, t) => { const q = at(t); off = Math.max(off, Math.abs(q[1] - s.l), Math.abs(q[2] - s.r)); } }); check(`${fps} against 120 frames a second: tips off by at most`, off, 0, 0.07, 'm'); }
  const a = fly(4, turn), b = fly(4, turn); check('the same flight twice', Math.abs(a.l - b.l) + Math.abs(a.r - b.r), 0, 0);
  const t = process.cpuUsage(); for (let i = 0; i < 2000; i++) { ctx.time += 1 / 60; g.update(1 / 60, ctx.flight); } const c = process.cpuUsage(t); check('processor time of an update without drawing', (c.user + c.system) / 2e6, 0, 0.12, 'ms'); // not the clock on the wall: other programs may be busy
}
console.log(bad ? `\n${bad} out of range` : '\nall in range'); process.exit(bad ? 1 : 0);
