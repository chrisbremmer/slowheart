// Headless flight test: node src/flight/flight.test.mjs   Prints the numbers and fails if one leaves its range.
import * as THREE from 'three';
import { Flight } from './flight.js';
const DEG = 180 / Math.PI; let bad = 0;
const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(58)} ${value.toFixed(2)} ${unit}  [${lo}, ${hi}]`); };
// A stand-in world: rolling cloud tops and a level tube that may move.
function world({ hill = 0, tube = null } = {}) {
  const N = 128, data = new Float32Array(N * 16), vel = new THREE.Vector3(0, 0, tube?.speed ? -tube.speed : 0);
  const ctx = { time: 0, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), input: { state: { x: 0, y: 0, boost: false, tether: false } },
    env: { cloudHeight: (x, z) => hill * Math.sin(x / 90) * Math.sin(z / 110), cloudDensity: p => p.y < hill * Math.sin(p.x / 90) * Math.sin(p.z / 110) ? 1 : 0 } };
  const T = tube || { x: 0, y: -3000, r: 50 };
  ctx.creature = { spine: { data }, project(p) { const x = p.x - T.x, y = p.y - T.y, l = Math.hypot(x, y) || 1; return { distance: l - T.r, s: 0.4, theta: 0, normal: new THREE.Vector3(x / l, y / l, 0), velocity: vel }; } };
  for (let i = 0; i < N; i++) { data[i * 4] = T.x; data[i * 4 + 1] = T.y; data[i * 4 + 2] = -700 + i * 12.6; }
  ctx.flight = new Flight(ctx); ctx.flight.reset(); return ctx;
}
// Steps the way main.js does: frames of 1/fps, cut into equal parts of at most 1/120 s.
function fly(ctx, sec, hands, fps = 60, each) {
  const f = ctx.flight, frames = Math.round(sec * fps), n = Math.max(1, Math.ceil(120 / fps - 1e-6)), h = 1 / fps / n;
  for (let i = 0; i < frames; i++) { for (let k = 0; k < n; k++) { ctx.time += h; if (hands) hands(ctx.input.state, ctx.time, f); f.step(h); } f.updateCamera(ctx.camera, 1 / fps); each?.(f, ctx.camera, i); }
  return f;
}
const hold = (x, y, boost = false) => s => { s.x = x; s.y = y; s.boost = boost; };
const onScreen = (f, cam) => { cam.updateMatrixWorld(); return f.pos.clone().project(cam); };
const share = (f, cam) => 10 / (2 * Math.tan(cam.fov / 2 / DEG) * cam.aspect * f.pos.distanceTo(cam.position));

console.log('\nTurning');
{ let c = world(), f = fly(c, 3, hold(1, 0)), y = f.yaw; fly(c, 1, hold(1, 0)); check('full bank at cruise', (y - f.yaw) * DEG, 30, 42, 'deg/s'); check('speed left after 4 s of it', f.speed, 46, 58, 'm/s'); check('load', f.load, 3, 5.5, 'g');
  const n = new THREE.Vector3(-Math.sin(f.yaw), 0, -Math.cos(f.yaw)); check('sideslip', Math.acos(n.dot(f.vel.clone().setY(0).normalize())) * DEG, 2, 11, 'deg');
  c = world(); f = c.flight; let t = 0; fly(c, 2, hold(1, 0), 120, () => { if (-f.roll < 0.9 * 1.12) t++; }); check('time to 90% of full bank', t / 120, 0.35, 0.95, 's');
  const roll = -f.roll; t = 0; fly(c, 3, hold(0, 0), 120, () => { if (-f.roll > 0.1 * roll) t++; }); check('hands off: time to 90% level', t / 120, 0.3, 0.95, 's'); }

console.log('\nEnergy');
{ let c = world(), f = c.flight; f.pos.y = 900; fly(c, 7, hold(0, -1)); check('7 s dive', f.speed, 115, 165, 'm/s'); const fast = f.speed, h = f.pos.y; let top = h; fly(c, 9, hold(0, 1), 60, () => { top = Math.max(top, f.pos.y); });
  check('height won back by the climb after it', top - h, 120, 700, 'm'); check('speed after the climb', f.speed, 38, 70, 'm/s');
  c = world(); f = fly(c, 40, hold(0, 1)); check('climb held for 40 s: slowest it gets', f.speed, 38, 56, 'm/s'); check('and still gaining', f.vel.y, 10, 30, 'm/s');
  c = world(); f = c.flight; f.pos.y = 500; f.body.boost = 1; let peak = 0, g = 0, gone = 0, last = 62; fly(c, 8, hold(0, 0, true), 60, () => { peak = Math.max(peak, f.speed); g = Math.max(g, (f.speed - last) * 60); last = f.speed; if (f.boosting) gone++; });
  check('boost, level: top speed', peak, 130, 175, 'm/s'); check('boost: hardest shove', g, 25, 70, 'm/s2'); check('boost: full charge lasts', gone / 60, 2, 4, 's'); fly(c, 25, hold(0, 0)); check('25 s later', f.speed, 60, 75, 'm/s'); }

console.log('\nRecovery');
{ let c = world(), f = c.flight, low = 1e9; f.pos.y = 500; fly(c, 16, hold(0, -1), 60, () => { low = Math.min(low, f.pos.y); }); check('dive held into the deck: deepest', low, -40, 8, 'm'); check('height after it', f.pos.y, -14, 14, 'm');
  c = world(); f = c.flight; f.pos.y = -160; let t = 0; fly(c, 15, hold(0, 0), 60, () => { if (f.pos.y < 0) t++; }); check('dropped 160 m into cloud, hands off: time to the top', t / 60, 3, 11, 's');
  c = world({ hill: 60 }); f = c.flight; low = 0; fly(c, 40, hold(0.2, -1), 60, () => { low = Math.min(low, f.pos.y - c.env.cloudHeight(f.pos.x, f.pos.z)); }); check('dive held over 120 m hills: deepest under the tops', low, -45, 0, 'm');
  c = world(); f = fly(c, 2, hold(1, -1)); let t0 = 0; fly(c, 4, hold(0, 0), 60, () => { if (Math.abs(f.roll) > 0.09 || Math.abs(f.pitch) > 0.09) t0++; }); check('hands off from a diving turn: time to level', t0 / 60, 0.4, 1.6, 's'); }

console.log('\nHide');
{ let c = world({ tube: { x: -160, y: 95, r: 58, speed: 70 } }), f = c.flight, min = 1e9, slow = 1e9, shake = 0, near = 1e9; fly(c, 20, hold(-0.8, 0), 60, (f, cam) => { min = Math.min(min, f.body.hide.distance); slow = Math.min(slow, f.speed); shake = Math.max(shake, f.shake); near = Math.min(near, c.creature.project(cam.position).distance); });
  check('held into the hide for 20 s: closest', min, 0, 6, 'm'); check('slowest', slow, 32, 70, 'm/s'); check('camera to hide, closest', near, 3, 60, 'm'); check('charge gathered', f.boost, 0.6, 1);
  c = world({ tube: { x: -9, y: 90, r: 58, speed: 0 } }); f = c.flight; fly(c, 4, hold(0, 0)); check('started inside the body: clear after 4 s', c.creature.project(f.pos).distance, 3, 80, 'm');
  c = world(); f = c.flight; for (const [h, lo, hi] of [[4, 0.95, 1.05], [15, 0.5, 0.75], [30, 0.1, 0.35], [46, 0, 0]]) { f.body.boost = 0; f.body.boosting = false; f.body.charge(h, 1e9, 1 / 0.28); check(`charge rate at ${h} m, share of full`, f.body.boost, lo, hi); } }

console.log('\nCamera');
{ let c = world(), f = c.flight, w = [1, 0], X = [1, -1], Y = [1, -1], fov = [99, 0]; const see = (f, cam) => { const p = onScreen(f, cam), s = share(f, cam); w = [Math.min(w[0], s), Math.max(w[1], s)]; X = [Math.min(X[0], p.x), Math.max(X[1], p.x)]; Y = [Math.min(Y[0], p.y), Math.max(Y[1], p.y)]; fov = [Math.min(fov[0], cam.fov), Math.max(fov[1], cam.fov)]; };
  f.pos.y = 700; f.body.boost = 1; fly(c, 6, hold(0, 0), 60, see); fly(c, 6, hold(1, 0), 60, see); fly(c, 6, hold(-1, 0.6), 60, see); fly(c, 6, hold(0.2, -1), 60, see); fly(c, 4, hold(0, 0, true), 60, see); fly(c, 6, hold(0, 1), 60, see);
  check('glider width, smallest', w[0] * 100, 5.6, 9, '% of frame'); check('glider width, largest', w[1] * 100, 7, 10, '% of frame'); check('glider furthest left', X[0], -0.42, 0); check('glider furthest right', X[1], 0, 0.42); check('glider lowest', Y[0], -0.72, -0.3); check('glider highest', Y[1], -0.4, 0.05); check('lens, narrowest', fov[0], 56, 60, 'deg'); check('lens, widest', fov[1], 78, 88, 'deg'); }

console.log('\nFrame rate');
{ const hands = (s, t) => { s.x = t < 2 ? 0 : t < 5 ? 1 : t < 9 ? -0.7 : 0; s.y = t < 3 ? 0.4 : t < 8 ? -0.8 : 0.5; s.boost = t > 6 && t < 8; }, runs = [30, 60, 90, 120, 144, 240].map(fps => { const c = world({ hill: 20 }), f = c.flight; f.pos.y = 300; f.body.boost = 1; fly(c, 12, hands, fps); return { fps, p: f.pos.clone(), cam: c.camera.position.clone(), v: f.speed, path: 12 * 90 }; });
  const ref = runs.find(r => r.fps === 240); for (const r of runs) if (r !== ref) { check(`${r.fps} against 240 fps after 12 s: glider off by`, r.p.distanceTo(ref.p), 0, 6, 'm'); if (r.fps === 144) check('  camera off by', r.cam.distanceTo(ref.cam), 0, 6, 'm'); }
  // Judder: the largest jump of the glider's screen speed between neighbouring frames, in pixels at 1080p.
  for (const fps of [60, 120]) { const c = world({ hill: 20 }), f = c.flight; f.pos.y = 300; f.cam.steady = true; let a, b, worst = 0; fly(c, 14, hands, fps, (f, cam) => { const p = onScreen(f, cam); if (a && b) worst = Math.max(worst, Math.hypot((p.x - 2 * b.x + a.x) * 960, (p.y - 2 * b.y + a.y) * 540)); a = b; b = p; }); check(`${fps} fps: worst jump in the glider's motion on screen`, worst, 0, 2.5, 'px'); }
  const c = world({ hill: 20 }); let t = process.hrtime.bigint(); fly(c, 60, hands, 60); check('cost of a frame', Number(process.hrtime.bigint() - t) / 1e6 / 3600, 0, 0.3, 'ms');
  const again = () => { const c = world({ hill: 20 }); fly(c, 5, hands); c.flight.reset(); c.time = 0; fly(c, 8, hands); return [...c.flight.pos.toArray(), ...c.camera.quaternion.toArray()].join(); }, once = () => { const c = world({ hill: 20 }); fly(c, 8, hands); return [...c.flight.pos.toArray(), ...c.camera.quaternion.toArray()].join(); };
  check('reset replays exactly', again() === once() ? 1 : 0, 1, 1); }
console.log(bad ? `\n${bad} out of range` : '\nall in range'); process.exit(bad ? 1 : 0);
