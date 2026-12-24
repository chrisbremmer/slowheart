// Headless check of the feel: node src/flight/flight.test.mjs   Prints the numbers and fails if one leaves its range.
import * as THREE from 'three';
import { Flight } from './flight.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), DEG = 180 / Math.PI; let bad = 0;
const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(46)} ${value.toFixed(2).padStart(9)} ${unit}   [${lo} .. ${hi}]`); };
// A straight fat tube along Z at (x, y), moving forward, stands in for the creature. Far away unless a test wants it.
function world({ x = -9000, y = 0, r = 58, v = 90, cloud = () => 0 } = {}) {
  const data = new Float32Array(128 * 16); for (let i = 0; i < 128; i++) { data[i * 4] = x; data[i * 4 + 1] = y; data[i * 4 + 2] = -800 + i * 12; }
  const ctx = { input: { state: { x: 0, y: 0, boost: false } }, director: { phase: 'free' }, time: 0,
    env: { cloudHeight: cloud, cloudDensity: p => p.y < cloud(p.x, p.z) ? 1 : 0 },
    creature: { spine: { data }, project: p => { const dx = p.x - x, dy = p.y - y, l = Math.hypot(dx, dy) || 1; return { distance: l - r, s: 0.4, theta: 0, normal: V(dx / l, dy / l, 0), velocity: V(0, 0, -v) }; } } };
  ctx.flight = new Flight(ctx); return ctx;
}
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 1, 40000);
// Runs like the game does: frames of 1/fps, cut into equal steps of at most 1/120 s.
function fly(ctx, seconds, hands = () => ({}), fps = 60, each) {
  const n = Math.round(seconds * fps), dt = 1 / fps, m = Math.max(1, Math.ceil(dt * 120 - 1e-6)), t0 = ctx.time;
  for (let k = 0; k < n; k++) { for (let j = 0; j < m; j++) { ctx.time += dt / m; Object.assign(ctx.input.state, { x: 0, y: 0, boost: false }, hands(ctx.time - t0 - 1e-9)); ctx.flight.step(dt / m); } ctx.flight.updateCamera(cam, dt); each?.(ctx.flight, cam, dt); }
  return ctx.flight;
}
console.log('-- turning');
{ const c = world(), f = c.flight; f.pos.y = 300; fly(c, 0.25, () => ({ x: 1 })); check('nose after 0.25 s of full right', -f.yaw * DEG, 2, 12, 'deg'); check('bank after 0.25 s', -f.roll * DEG, 12, 60, 'deg'); fly(c, 1.25, () => ({ x: 1 })); const y0 = f.yaw; fly(c, 1, () => ({ x: 1 })); check('turn rate near cruise', (y0 - f.yaw) * DEG, 38, 58, 'deg/s'); fly(c, 4, () => ({ x: 1 })); check('speed after 6.5 s of hard turning', f.speed, 48, 58, 'm/s'); check('drift angle', Math.abs(f.slip) * DEG, 4, 14, 'deg'); check('load', f.load, 3, 7, 'g'); }
{ const c = world(), f = c.flight; f.pos.y = 300; f.speed = 150; f.boost = 1; fly(c, 1.2, () => ({ x: 1, boost: true })); const y0 = f.yaw; fly(c, 1, () => ({ x: 1, boost: true })); check('turn rate at about 150 m/s', (y0 - f.yaw) * DEG, 18, 34, 'deg/s'); }
console.log('-- energy');
{ const c = world(), f = c.flight; f.pos.y = 850; const v0 = f.speed; fly(c, 6, () => ({ y: -1 })); const v1 = f.speed, h1 = f.pos.y; check('speed after a 6 s dive', v1, 125, 175, 'm/s'); check('height spent', 850 - h1, 300, 620, 'm'); fly(c, 2); const v2 = f.speed; check('speed kept 2 s after levelling', v2, 95, 160, 'm/s'); fly(c, 5, () => ({ y: 1 })); check('height won back in a 5 s zoom', f.pos.y - h1, 120, 420, 'm'); fly(c, 12, () => ({ y: 1 })); check('slowest climb never stalls', f.speed, 40, 60, 'm/s'); fly(c, 8); check('hands off returns to cruise', f.speed, 59, 66, 'm/s'); }
{ const c = world(), f = c.flight; f.pos.y = 300; f.boost = 1; fly(c, 0.3, () => ({ boost: true })); check('boost punch in 0.3 s', f.speed - 62, 12, 30, 'm/s'); let top = 0; fly(c, 3.7, () => ({ boost: true }), 60, q => { top = Math.max(top, q.speed); }); check('level boost top speed', top, 148, 170, 'm/s'); check('a full charge is spent', f.boost, 0, 0.05); fly(c, 4); check('speed left 4 s after boost', f.speed, 75, 125, 'm/s'); }
console.log('-- skimming');
for (const [gap, lo, hi] of [[46, 0, 0.001], [30, 0.03, 0.16], [15, 0.15, 0.35], [4, 0.36, 0.43]]) { const c = world({ x: -58 - gap - 2.5, y: 300, v: 62 }), f = c.flight; f.pos.y = 300; f.boost = 0; f.step(1 / 120); check(`charge per second ${gap} m from the hide`, f.boost * 120, lo, hi); }
{ const c = world(), f = c.flight; fly(c, 8, () => ({ y: -1 })); let lo = 1e9, hi = -1e9; fly(c, 4, () => ({ y: -1 }), 60, q => { lo = Math.min(lo, q.pos.y); hi = Math.max(hi, q.pos.y); }); check('stick held down rides the deck: lowest', lo, -8, 2, 'm'); check('stick held down rides the deck: highest', hi, -8, 4, 'm'); }
console.log('-- recovery');
{ const c = world(), f = c.flight; f.pos.y = 300; fly(c, 2, () => ({ x: 1, y: -1 })); fly(c, 1.5); check('bank 1.5 s after letting go', Math.abs(f.roll) * DEG, 0, 3, 'deg'); check('nose 1.5 s after letting go', Math.abs(f.pitch) * DEG, 0, 3, 'deg'); }
{ const c = world(), f = c.flight; f.pos.y = -120; fly(c, 8); check('height 8 s after starting 120 m deep', f.pos.y, 0, 60, 'm'); }
{ const c = world({ cloud: (x, z) => 25 * Math.sin(x * 0.011) * Math.sin(z * 0.013) + 700 * Math.exp(-((x - 20) ** 2 + (z + 900) ** 2) / 90000) }), f = c.flight; let up = 0; fly(c, 25, () => ({}), 60, q => { up = Math.max(up, Math.abs(q.pitchRate)); }); check('through a 700 m tower, hands off: speed', f.speed, 45, 90, 'm/s'); check('pitch rate stays calm', up, 0, 1.3, 'rad/s'); }
for (const [name, yaw, v0, gap] of [['glancing', 0.35, 62, 60], ['head-on', 1.57, 62, 140], ['head-on, boosting', 1.57, 150, 200]]) { const c = world({ x: -58 - gap, y: 300 }), f = c.flight; f.pos.y = 300; f.yaw = f.pathYaw = yaw; f.speed = v0; let near = 1e9, slow = 1e9, camNear = 1e9; fly(c, 8, () => ({ x: name === 'glancing' ? -0.3 : 0 }), 60, (q, cm) => { near = Math.min(near, q.hide); slow = Math.min(slow, q.speed); camNear = Math.min(camNear, c.creature.project(cm.position).distance); }); check(`${name} into the hide: closest`, near, -1.5, 25, 'm'); check(`${name} into the hide: slowest`, slow, 36, 120, 'm/s'); check(`${name}: camera to hide`, camNear, 4.5, 999, 'm'); }
console.log('-- same flight at any frame rate');
{ const plan = t => t < 1 ? {} : t < 3 ? { x: 1 } : t < 5 ? { x: -0.6, y: -1 } : t < 7 ? { y: 1, boost: true } : t < 9 ? { x: 0.7 } : {}; const run = fps => { const c = world(), f = c.flight; f.pos.y = 420; f.boost = 1; fly(c, 12, plan, fps); return { p: f.pos.clone(), v: f.speed, c: cam.position.clone(), q: cam.quaternion.clone() }; }; const ref = run(480); for (const fps of [30, 60, 75, 100, 144, 240]) { const r = run(fps); check(`${fps} Hz: glider off by, after 12 s and 1 km`, r.p.distanceTo(ref.p), 0, 6, 'm'); check(`${fps} Hz: camera turned by`, r.q.angleTo(ref.q) * DEG, 0, 0.6, 'deg'); } const a = run(60), b = run(60); check('two runs differ by', a.p.distanceTo(b.p) + a.c.distanceTo(b.c), 0, 0, 'm'); }
console.log('-- framing');
{ // where the glider sits on screen, how wide it is, and how evenly it moves between frames
  for (const fps of [60, 120]) { const c = world(), f = c.flight; f.pos.y = 420; f.boost = 1; let last = null, lastV = null, jerk = 0, x = 0, lo = 9, hi = -9, wmin = 9, wmax = 0, fmin = 999, fmax = 0; const p = V(0, 0, 0), a = V(0, 0, 0);
    fly(c, 14, t => t < 1 ? {} : t < 3 ? { x: 1 } : t < 5 ? { x: -1 } : t < 6.5 ? { y: -1 } : t < 9 ? { boost: true, y: 0.3 } : t < 11 ? { x: 1, y: 0.5 } : {}, fps, (q, cm) => { cm.updateMatrixWorld(); p.copy(q.pos).project(cm); const w = T => 10 / (2 * Math.tan(cm.fov / 2 / DEG) * cm.aspect * cm.position.distanceTo(q.pos)); const s = w(); wmin = Math.min(wmin, s); wmax = Math.max(wmax, s); fmin = Math.min(fmin, cm.fov); fmax = Math.max(fmax, cm.fov); x = Math.max(x, Math.abs(p.x)); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); if (last) { a.copy(p).sub(last); if (lastV && q.shake < 0.01 && q.buffet < 0.02) jerk = Math.max(jerk, Math.hypot(a.x - lastV.x, a.y - lastV.y) * 960); lastV = a.clone(); } last = p.clone(); });
    check(`${fps} Hz: glider width, least`, wmin * 100, 5.5, 9, '%'); check(`${fps} Hz: glider width, most`, wmax * 100, 7, 10, '%'); check(`${fps} Hz: glider sideways, most`, x, 0.05, 0.45, 'ndc'); check(`${fps} Hz: glider height on screen`, lo, -0.75, -0.2, 'ndc'); check(`${fps} Hz: and highest`, hi, -0.5, 0.05, 'ndc'); check(`${fps} Hz: lens narrowest`, fmin, 56, 60, 'deg'); check(`${fps} Hz: lens widest`, fmax, 74, 86, 'deg'); check(`${fps} Hz: worst change of screen speed, per frame`, jerk, 0, 1.5, 'px'); } }
console.log(bad ? `${bad} out of range` : 'all in range'); process.exit(bad ? 1 : 0);
