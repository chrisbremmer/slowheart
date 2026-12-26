// Headless flight test: node src/flight/flight.test.mjs   Prints the numbers and fails if one leaves its range.
// Flat or rolling cloud and a straight tube for the feel; the creature's own motion code, with a round body, for the staging.
import * as THREE from 'three';
import { Flight } from './flight.js';
import { Autopilot } from '../core/autopilot.js';
import { Director } from '../core/director.js';
import { Spine } from '../core/spine.js';
import { Motion } from '../creature/motion.js';
const DEG = 180 / Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z); let bad = 0; const only = process.argv[2];
const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(62)} ${value.toFixed(2).padStart(8)} ${unit}  [${lo}, ${hi}]`); };
const part = (name, fn) => { if (only && !name.toLowerCase().includes(only)) return; console.log('\n' + name); fn(); };

function base(cloud) {
  const ctx = { time: 0, settings: { reducedShake: false }, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), director: { phase: 'free', next: 1e9 }, input: { state: { x: 0, y: 0, boost: false, tether: false } } };
  ctx.env = { cloudHeight: cloud, cloudDensity: p => p.y < cloud(p.x, p.z) ? 1 : 0 }; return ctx;
}
// A level tube along Z that may move, far below unless a test wants it.
function world({ cloud = () => 0, tube = { x: 0, y: -3000, r: 50, speed: 0 } } = {}) {
  const ctx = base(cloud), data = new Float32Array(128 * 16), velocity = V(0, 0, -(tube.speed || 0)), T = tube; ctx.tube = T;
  for (let i = 0; i < 128; i++) { data[i * 4] = T.x; data[i * 4 + 1] = T.y; data[i * 4 + 2] = -900 + i * 12.6; }
  ctx.creature = { spine: { data }, project(p) { const x = p.x - T.x, y = p.y - T.y, l = Math.hypot(x, y) || 1; return { distance: l - T.r, s: 0.4, theta: 0, normal: V(x / l, y / l, 0), velocity }; } };
  ctx.flight = new Flight(ctx); ctx.flight.reset(); return ctx;
}
// The real opening, body as round as its girth, over gently rolling cloud.
const rolling = (x, z) => 26 * Math.sin(x / 210) * Math.sin(z / 260);
function opening(hands, cloud = rolling) {
  const ctx = base(cloud); ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx); const spine = new Spine(), motion = new Motion(spine, ctx.director.pilot.view), f = Spine.makeFrame();
  const R = s => 58 * Math.min(1, Math.sqrt(s / 0.05)) * Math.min(1, 1.15 - s);
  ctx.creature = { spine, step: h => motion.step(h), breach(p, y) { motion.breach(p, y); ctx.events.dispatchEvent(new Event('breach')); }, surface(s, th) { spine.frame(s, f); const n = f.up.clone().multiplyScalar(Math.cos(th)).addScaledVector(f.right, Math.sin(th)); return { point: f.pos.clone().addScaledVector(n, R(s)), normal: n, tangent: f.tan.clone(), velocity: f.vel.clone() }; },
    project(p) { const s = spine.nearest(p); spine.frame(s, f); const n = p.clone().sub(f.pos), l = n.length() || 1; n.divideScalar(l); return { distance: l - R(s), s, theta: Math.atan2(n.dot(f.right), n.dot(f.up)), normal: n, velocity: f.vel.clone() }; } };
  ctx.flight = new Flight(ctx); ctx.auto = !hands; ctx.hands = hands; ctx.autopilot.reset(); ctx.director.reset(); motion.reset(); ctx.flight.reset(); return ctx;
}
// Steps the way main.js does: frames of 1/fps, cut into equal parts of at most 1/120 s.
function fly(ctx, sec, hands, fps = 60, each) {
  const f = ctx.flight, frames = Math.round(sec * fps), n = Math.max(1, Math.ceil(120 / fps - 1e-6)), h = 1 / fps / n, t0 = ctx.time;
  for (let i = 0; i < frames; i++) { for (let k = 0; k < n; k++) { ctx.time += h; if (ctx.auto) ctx.autopilot.step(h); else hands?.(ctx.input.state, ctx.time - t0 - 1e-9, f); ctx.director.step?.(h); ctx.creature.step?.(h); f.step(h); } f.updateCamera(ctx.camera, 1 / fps); each?.(f, ctx.camera, i); }
  return f;
}
const hold = (x, y, boost = false) => s => { s.x = x; s.y = y; s.boost = boost; }, none = hold(0, 0), P = V(0, 0, 0);
const onScreen = (cam, p, out = V(0, 0, 0)) => { cam.updateMatrixWorld(); out.copy(p).applyMatrix4(cam.matrixWorldInverse); const back = out.z > 0; out.applyMatrix4(cam.projectionMatrix); if (back) out.set(9, 9, 0); return out; };
const share = (f, cam) => 100 * 10.5 / (2 * Math.tan(cam.fov / 2 / DEG) * cam.aspect * f.pos.distanceTo(cam.position)), above = (f, cam) => Math.asin(P.copy(cam.position).sub(f.pos).normalize().dot(f.body.up)) * DEG;
const span = () => ({ lo: 1e9, hi: -1e9, add(x) { this.lo = Math.min(this.lo, x); this.hi = Math.max(this.hi, x); } });

part('Turning', () => {
  let c = world(), f = c.flight; f.pos.y = 300; fly(c, 0.25, hold(1, 0)); check('nose after 0.25 s of full right', -f.yaw * DEG, 2, 12, 'deg'); check('bank after 0.25 s', -f.roll * DEG, 12, 60, 'deg');
  fly(c, 1.25, hold(1, 0)); let y = f.yaw; fly(c, 1, hold(1, 0)); check('turn rate near cruise', (y - f.yaw) * DEG, 38, 58, 'deg/s'); fly(c, 4, hold(1, 0)); check('speed after 6.5 s of it', f.speed, 48, 58, 'm/s'); check('load', f.load, 3, 7, 'g');
  fly(c, 1.5, none); check('bank 1.5 s after letting go', Math.abs(f.roll) * DEG, 0, 3, 'deg');
});
part('Energy', () => {
  let c = world(), f = c.flight, top = 0, low = 1e9; f.pos.y = 500; fly(c, 14, hold(0, -1), 60, () => { top = Math.max(top, f.speed); low = Math.min(low, f.pos.y); }); check('dive from 500 m, no boost: top speed', top, 142, 160, 'm/s'); check('and its lowest point over the clouds: it may dip into the white', low, -4, 6, 'm');
  c = world(); f = c.flight; f.pos.y = 850; fly(c, 6, hold(0, -1)); const h = f.pos.y; let peak = h; fly(c, 8, hold(0, 1), 60, () => { peak = Math.max(peak, f.pos.y); }); check('height won back by the climb after a dive', peak - h, 150, 700, 'm'); fly(c, 12, hold(0, 1)); check('a held climb never stalls', f.speed, 40, 63, 'm/s'); fly(c, 10, none); check('hands off returns to cruise', f.speed, 59, 70, 'm/s');
});
part('Boost', () => {
  let c = world(), f = c.flight, top = 0, on = 0, jump = 0, last = 62; f.pos.y = 300; f.body.boost = 1; fly(c, 0.3, hold(0, 0, true), 60, () => { jump = Math.max(jump, f.speed - last); last = f.speed; if (f.boosting) on++; }); check('gained in the first 0.3 s', f.speed - 62, 12, 30, 'm/s'); check('most of it in one frame', jump, 0, 2.5, 'm/s');
  fly(c, 6, hold(0, 0, true), 60, () => { top = Math.max(top, f.speed); if (f.boosting) on++; }); check('level top speed', top, 135, 170, 'm/s'); check('a full charge lasts', on / 60, 2.5, 4, 's');
  // Held down for a minute while skimming the hide at 5 m, and again while tapping: neither may keep it alight.
  for (const [name, hands] of [['held', hold(0, 0, true)], ['tapped', (s, t) => { none(s); s.boost = t % 1.1 < 0.8; }]]) { c = world({ tube: { x: -58 - 3.2 - 5, y: 300, r: 58, speed: 90 } }); f = c.flight; f.pos.y = 300; f.body.boost = 1; on = 0; fly(c, 60, hands, 60, () => { f.pos.x = 0; f.pos.y = 300; f.body.yaw = f.body.pathYaw = 0; f.body.push.set(0, 0, 0); if (f.boosting) on++; }); check(`skimming for a minute, button ${name}: share of time alight`, on / 3600, 0, 0.62); }
  let before = -1; for (const gap of [46, 30, 15, 4]) { c = world({ tube: { x: -58 - 3.2 - gap, y: 300, r: 58, speed: 62 } }); f = c.flight; f.pos.y = 300; f.body.boost = 0; f.step(1 / 120); const r = f.boost * 120; check(`charge a second, ${gap} m from the hide`, r, ...{ 46: [0, 0], 30: [0.03, 0.16], 15: [0.15, 0.35], 4: [0.36, 0.43] }[gap]); if (gap < 46 && gap > 4 && r <= before) check('closer charges faster', 0, 1, 1); before = r; }
  // Nobody has to search for boost, but danger pays far better.
  c = world(); f = c.flight; f.pos.y = 120; f.body.boost = 0; fly(c, 10, none); check('clear air alone, after 10 s', f.boost, 0.15, 0.35); fly(c, 30, none); check('clear air alone, after 40 s: part of a charge, never all', f.boost, 0.5, 0.65); f.body.boost = 0.1; fly(c, 1, none); check('a near miss at 4 m pays more than clear air, times', before / (f.boost - 0.1), 8, 20);
  // The air round the creature fills the bar long before the near miss: plainly at 100 m, a little at 200 m, and by the hide more than a held skim of the cloud tops gives.
  for (const [gap, lo, hi] of [[200, 0.03, 0.06], [100, 0.11, 0.15], [50, 0.14, 0.16]]) { c = world({ tube: { x: -58 - 3.2 - gap, y: 300, r: 58, speed: 62 } }); f = c.flight; f.pos.y = 300; f.body.boost = 0.63; const pin = () => { f.pos.x = 0; f.pos.y = 300; f.body.yaw = f.body.pathYaw = 0; f.body.push.set(0, 0, 0); }; fly(c, 1.6, none, 60, pin); const b0 = f.boost; fly(c, 1, none, 60, pin); check(`beside the creature at ${gap} m, charge a second`, f.boost - b0, lo, hi); if (gap === 100) check('  and the interface is told what fills it (1: the creature\'s air)', +(f.gainKind === 'wake' && Math.abs(f.gain - (f.boost - b0)) < 0.01), 1, 1); }
  c = world(); f = c.flight; f.pos.y = 15; f.body.boost = 0.7; fly(c, 3, none); { const b0 = f.boost; fly(c, 1, none); check('held 15 m over the cloud tops, charge a second: less than 100 m from the creature gives', f.boost - b0, 0, 0.08); }
  // The first press of a new player, and the shortest burn there is: both must be felt.
  c = world(); f = c.flight; f.pos.y = 300; on = 0; fly(c, 6, hold(0, 0, true), 60, () => { if (f.boosting) on++; }); check('the first press of a flight burns for', on / 60, 1.5, 2.5, 's'); none(c.input.state); fly(c, 1, none); let lit = -1; on = 0; for (let i = 0; i < 1800 && lit < 0; i++) { fly(c, 1 / 60, hold(0, 0, i % 12 > 5)); if (f.boosting) lit = i; } fly(c, 2, hold(0, 0, true), 60, () => { if (f.boosting) on++; }); check('emptied and pressed again and again: the next burn lasts', on / 60, 0.45, 2, 's');
  c = world(); f = c.flight; f.pos.y = 300; f.body.boost = 1; fly(c, 2, none); let fov = c.camera.fov, step = 0, wide = 0; fly(c, 1, hold(0, 0, true), 60, (f, cam) => { step = Math.max(step, cam.fov - fov); fov = cam.fov; wide = Math.max(wide, fov); }); check('lens punch: opens to', wide, 66, 84, 'deg'); check('lens punch: most in one frame', step, 0.3, 1.8, 'deg');
});
part('Cloud floor', () => {
  let c = world(), f = c.flight, y = span(); fly(c, 12, hold(0, -1)); f.body.boost = 0; fly(c, 4, hold(0, -1), 60, () => y.add(f.pos.y)); check('stick held down: the cushion over the tops carries it, lowest', y.lo, 10, 16, 'm'); check('highest', y.hi, 10, 18, 'm'); const lazy = f.boost / 4;
  c = world(); f = c.flight; const d = span(); fly(c, 12, (s, t) => { none(s); s.y = t % 2.4 < 1.1 ? -1 : 0.25; }); f.body.boost = 0; fly(c, 2.4, (s, t) => { none(s); s.y = t % 2.4 < 1.1 ? -1 : 0.25; }, 60, () => d.add(f.pos.y)); check('dabs go down to the very tops', d.lo, 0, 8, 'm'); check('and fill the boost faster than leaning on the stick, times', f.boost / 2.4 / lazy, 2, 12);
  const pit = (x, z) => -10 - 340 * Math.exp(-((Math.hypot(x, z + 900) / 420) ** 4)); c = world({ cloud: pit }); f = c.flight; let paid = 0, was = 0, lo = 1e9; fly(c, 24, hold(0, -1), 60, () => { if (pit(f.pos.x, f.pos.z) < -120 && f.boost > was + 1e-9) paid++; was = f.boost; lo = Math.min(lo, f.pos.y); }); check('a dive into a hole in the deck: frames that filled the boost over it', paid, 0, 0); check('deepest', lo, -80, -30, 'm');
  const hills = (x, z) => 45 * Math.sin(x / 150) * Math.sin(z / 170); c = world({ cloud: hills }); f = c.flight; let under = 0, n = 0, deep = 1e9; fly(c, 40, hold(0.15, -1), 60, () => { const g = f.pos.y - hills(f.pos.x, f.pos.z); deep = Math.min(deep, g); n++; if (g < -4) under++; }); check('held down over 90 m hills: share of time in white', under / n, 0, 0.02); check('deepest', deep, -14, 8, 'm');
  const tower = (x, z) => 700 * Math.exp(-1 * (Math.hypot(x - 20, z + 1500) / 260) ** 4);
  for (const [name, hands] of [['hands off', none], ['boosting', hold(0, 0, true)], ['steered into it', (s, t, f) => { none(s); s.x = Math.max(-1, Math.min(1, 2 * (f.yaw - Math.atan2(-(20 - f.pos.x), 1500 + f.pos.z)))); if (f.pos.z < -1500) s.x = 0; }]]) { c = world({ cloud: tower }); f = c.flight; f.body.boost = 1; n = under = 0; fly(c, 30, hands, 60, () => { n++; if (f.pos.y < tower(f.pos.x, f.pos.z) - 3) under++; }); check(`a 700 m tower dead ahead, ${name}: seconds in white`, under / 60, 0, name === 'steered into it' ? 1.5 : 0.1); }
  c = world(); f = c.flight; f.pos.y = -120; fly(c, 8, none); check('height 8 s after starting 120 m deep', f.pos.y, 0, 60, 'm');
  for (const [name, hands] of [['hands off', none], ['turning', hold(1, 0)]]) { c = world(); f = c.flight; f.pos.y = -250; f.body.deck.set(0); let out = 20, spun = 0, was = f.yaw; fly(c, 20, hands, 60, (f, cam, i) => { if (f.pos.y > 0) out = Math.min(out, i / 60); else if (out === 20) spun += Math.abs(f.yaw - was); was = f.yaw; }); check(`250 m deep under the plain deck, ${name}: out after`, out, 0, 8, 's'); if (name === 'hands off') check('and turned on the way by', spun * DEG, 0, 60, 'deg'); }
  // The dodge helps the hand and may overrule it only in the last seconds: a turn held toward a tower goes on until then.
  { const side = (x, z) => 700 * Math.exp(-1 * (Math.hypot(x + 700, z + 900) / 260) ** 4); c = world({ cloud: side }); f = c.flight; let taken = 0; n = under = 0; fly(c, 20, (s, t, f) => { none(s); s.x = t < 1.2 ? -1 : t < 9 ? -0.6 : 0; }, 60, () => { n++; if (Math.abs(c.input.state.x) > 0.5 && f.body.wallAt / f.speed > 5 && f.body.turn * -c.input.state.x < 0) taken++; if (f.pos.y < side(f.pos.x, f.pos.z) - 3) under++; }); check('a turn held toward a tower: seconds the stick was overruled with the wall over 5 s away', taken / 60, 0, 0); check('and seconds in white', under / 60, 0, 1.5); }
});
part('Hide', () => {
  for (const [name, yaw, v0, gap, boost] of [['glancing', 0.35, 62, 60], ['head-on', 1.57, 62, 140], ['head-on at 150 m/s', 1.57, 150, 200, true]]) {
    const c = world({ tube: { x: -58 - gap, y: 300, r: 58, speed: 90 } }), f = c.flight, near = span(), slow = span(), cam = span(); let jolt = 0, dp = 0; const v = V(0, 0, 0), p = V(0, 0, 0); f.pos.y = 300; f.body.yaw = f.body.pathYaw = f.cam.boomYaw.x = yaw; f.body.speed = v0; f.body.boost = 1; f.step(1 / 120); v.copy(f.vel); p.copy(f.pos);
    fly(c, 8, hold(name === 'glancing' ? -0.3 : 0, 0, !!boost), 60, (q, cm) => { near.add(c.creature.project(q.pos).distance); slow.add(q.speed); cam.add(c.creature.project(cm.position).distance); jolt = Math.max(jolt, v.distanceTo(q.vel)); dp = Math.max(dp, Math.abs(p.distanceTo(q.pos) * 60 - q.vel.length())); v.copy(q.vel); p.copy(q.pos); });
    check(`${name}: closest`, near.lo, 1.5, 28, 'm'); check(`${name}: slowest`, slow.lo, 37, 120, 'm/s'); check(`${name}: most change of velocity in one frame`, jolt, 0, 9, 'm/s'); check(`${name}: camera to hide`, cam.lo, 4, 999, 'm');
  }
  // The body comes up under a glider that does nothing.
  const c = world({ tube: { x: 0, y: 100, r: 58, speed: 60 } }), T = c.tube, f = c.flight; f.pos.y = 300; let near = 1e9, jolt = 0; const v = f.vel.clone(), project = c.creature.project; c.creature.project = p => { const h = project(p); h.velocity = V(0, 40, -60); return h; };
  for (let i = 0; i < 360; i++) { T.y += 40 / 60; fly(c, 1 / 60, none, 60, () => { near = Math.min(near, project(f.pos).distance); jolt = Math.max(jolt, v.distanceTo(f.vel)); v.copy(f.vel); }); } check('hide rising into the glider at 40 m/s: closest', near, 0, 20, 'm'); check('and most change of velocity in one frame', jolt, 0, 5, 'm/s');
  const d = world({ tube: { x: -9, y: 90, r: 58, speed: 0 } }); let hop = 0; const q = d.flight.pos.clone(); fly(d, 4, none, 60, f => { hop = Math.max(hop, q.distanceTo(f.pos)); q.copy(f.pos); }); check('started inside the body: clear after 4 s', d.creature.project(d.flight.pos).distance, 2, 90, 'm'); check('most moved in one frame on the way out', hop, 0, 4, 'm');
});
part('Picture', () => {
  for (const reduced of [false, true]) {
    const c = world(), f = c.flight, w = span(), x = span(), y = span(), fov = span(), wing = span(); c.settings.reducedShake = reduced; const see = (f, cam) => { const p = onScreen(cam, f.pos); w.add(share(f, cam)); x.add(p.x); y.add(p.y); fov.add(cam.fov); wing.add(above(f, cam)); if (process.env.WHERE && above(f, cam) < 8) console.log(c.time.toFixed(2), above(f, cam).toFixed(1), 'pitch', (f.pitch * DEG).toFixed(0), 'roll', (f.roll * DEG).toFixed(0), 'wide', share(f, cam).toFixed(1)); };
    f.pos.y = 500; f.body.boost = 1; fly(c, 4, none, 60, see); fly(c, 5, hold(1, 0), 60, see); fly(c, 3, hold(-1, 0.6), 60, see); fly(c, 2, hold(1, -0.5), 60, see); fly(c, 5, hold(0.2, -1), 60, see); fly(c, 4, hold(0, 0, true), 60, see); fly(c, 6, hold(0, 1), 60, see);
    const n = reduced ? 'less shake, ' : ''; check(n + 'glider width, least', w.lo, 11, 16.6, '%'); check(n + 'glider width, most', w.hi, 15.6, 18, '%'); check(n + 'seen from above its wing by at least', wing.lo, 7, 30, 'deg'); check(n + 'furthest left', x.lo, -0.45, 0); check(n + 'furthest right', x.hi, 0, 0.45); check(n + 'lowest', y.lo, -0.75, -0.3); check(n + 'highest', y.hi, -0.4, 0.1); check(n + 'narrowest lens', fov.lo, 56, 60, 'deg'); check(n + 'widest lens', fov.hi, 76, 90, 'deg');
  }
  // reducedShake is read live: the same kick, with and without.
  const shake = on => { const c = world(), f = c.flight, q = new THREE.Quaternion(); f.pos.y = 300; fly(c, 2, none); c.settings.reducedShake = on; fly(c, 0.1, none); f.kick(1); let s = 0; q.copy(c.camera.quaternion); fly(c, 1, none, 60, (f, cam) => { s = Math.max(s, q.angleTo(cam.quaternion) * DEG); q.copy(cam.quaternion); }); return s; }; check('a full kick, most turn in one frame', shake(false), 0.05, 1.2, 'deg'); check('the same with less shake chosen', shake(true), 0, 0.03, 'deg');
});
part('Staging with the real creature', () => {
  for (const [name, hands] of [['autopilot', null], ['hands off', none], ['weaving', (s, t) => { s.x = 0.5 * Math.sin(t * 0.7); s.y = 0.2 * Math.sin(t * 0.5); s.boost = false; }]]) {
    const c = opening(hands), D = c.creature.spine.data, q = V(0, 0, 0), w = span(), wing = span(), near = span(); let head = 0, headIn = 0, up = 0, seen = 0, wideOpen = 0, arch = 0, spin = 0; let silly = 0, flukes = 0, under = 49; const tail = [], tf = Spine.makeFrame(), last = new THREE.Quaternion();
    fly(c, 17, hands); last.copy(c.camera.quaternion);
    fly(c, name === 'weaving' ? 45 : 39, hands, 60, (f, cam) => {   // for a weaving player it comes later
      if (!Number.isFinite(c.input.state.x + c.input.state.y)) silly++;
      const at = i => onScreen(cam, q.set(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]), q), clear = i => D[i * 4 + 1] - c.env.cloudHeight(D[i * 4], D[i * 4 + 2]); w.add(share(f, cam)); wing.add(above(f, cam)); near.add(c.creature.project(f.pos).distance); spin = Math.max(spin, last.angleTo(cam.quaternion) * DEG * 60); last.copy(cam.quaternion);
      if (clear(4) > 0) { head++; at(4); if (Math.abs(q.x) < 0.98 && Math.abs(q.y) < 0.98) headIn++; else if (process.env.WHERE) console.log(name, 'head', c.time.toFixed(2), q.x.toFixed(2), q.y.toFixed(2), 'over', clear(4).toFixed(0), 'gap', f.body.gap.toFixed(0), 'poi', (f.cam.poiYaw.x * DEG).toFixed(0), 'x', c.input.state.x.toFixed(1)); }
      let out = 0, inn = 0; for (let i = 0; i < 128; i += 3) if (clear(i) > -30) { out++; at(i); if (Math.abs(q.x) < 1 && Math.abs(q.y) < 1) inn++; } if (out > 6) { up++; if (inn / out > 0.3) seen++; } if (f.cam.wide.x > 0.5) wideOpen++; { c.creature.spine.frame(0.975, tf); let both = 1; for (const k of [-75, 75]) { onScreen(cam, q.copy(tf.pos).addScaledVector(tf.right, k), q); if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) both = 0; } tail.push([clear(123), both]); } if (f.cam.wide.x > 0.9) arch = Math.max(arch, inn / out);
    });
    { let end = -1, up = false; tail.forEach(([h], i) => { if (h > 60) up = true; if (up && h < 0 && end < 0) end = i; }); if (end > 0) { under = 17 + end / 60; const l = tail.slice(end - 180, end); flukes = l.reduce((a, b) => a + b[1], 0) / l.length; } }
    if (!hands) check('autopilot: stick that was not a number', silly, 0, 0);
    check(`${name}: head in the picture while it is out`, headIn / head, name === 'weaving' ? 0.94 : 0.97, 1); check(`${name}: a good part of the body in it while it is up`, seen / up, name === 'weaving' ? 0.9 : 0.94, 1); check(`${name}: at the pull-back, share of the arch in it`, arch, name === 'autopilot' ? 0.8 : 0.7, 1); check(`${name}: pull-back lasts`, wideOpen / 60, 5, 20, 's'); if (name !== 'weaving') check(`${name}: both flukes in the picture for the last 3 s before they go under`, flukes, 0.6, 1);   // who steers away from it may lose the tail
    fly(c, Math.max(0, under + 7 - c.time), hands); check(`${name}: watching again only the sky, 7 s after the tail`, c.flight.cam.watch.x, 0, 0.1); check(`${name}: glider width, least`, w.lo, 11.5, 17, '%'); check(`${name}: above its wing by at least`, wing.lo, 7, 30, 'deg'); check(`${name}: nearest hide`, near.lo, 12, 200, 'm'); check(`${name}: fastest turn of the camera`, spin, 0, 60, 'deg/s');
  }
});
// A hard turn of two seconds toward the tail just before it goes under, on a wide screen and on a phone held upright, and the phone with
// hands off. (A turn the other way at that moment puts it straight behind the player: that is steering away.)
part('Turning during the dive', () => {
  for (const [screen, aspect, way, x] of [['wide', 16 / 9, 'right', 1], ['phone', 390 / 844, 'right', 1], ['phone', 390 / 844, 'hands off', 0]]) {
    const hands = (s, t) => { none(s); if (c.time > 40 && c.time < 42) s.x = x; }, c = opening(hands), D = c.creature.spine.data, tf = Spine.makeFrame(), q = V(0, 0, 0), last = new THREE.Quaternion(), tail = []; c.camera.aspect = aspect; let tips = 0, n = 0, spin = 0, up = false, end = -1;
    fly(c, 36, hands); last.copy(c.camera.quaternion);
    fly(c, 16, hands, 60, (f, cam) => {
      spin = Math.max(spin, last.angleTo(cam.quaternion) * DEG * 60); last.copy(cam.quaternion); const seen = p => { onScreen(cam, p, q); return Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1; }, over = D[493] - c.env.cloudHeight(D[492], D[494]); if (over > 60) up = true; if (up && over < 0 && end < 0) end = tail.length;
      n++; if ([-5.25, 0, 5.25].every(k => seen(P.set(k, 0, 0).applyQuaternion(f.quat).add(f.pos)))) tips++;
      c.creature.spine.frame(0.975, tf); tail.push([-75, 75].some(k => seen(P.copy(tf.pos).addScaledVector(tf.right, k))) ? 1 : 0);
    });
    const l = tail.slice(Math.max(0, end - 180), Math.max(1, end)); check(`${screen}, ${way}: a fluke in the picture for the last 3 s before they go under`, end < 0 ? 0 : l.reduce((a, b) => a + b, 0) / l.length, x ? 0.9 : 0.6, 1);   // hands off: the mark the wide screen has above
    check(`${screen}, ${way}: glider in the picture, wing tips and all`, tips / n, 0.99, 1); check(`${screen}, ${way}: fastest turn of the camera`, spin, 0, 100, 'deg/s');
  }
});
// The leap goes over a cloud tower on its way: that is not the moment it is back in the clouds.
part('A tower under the leap', () => {
  const head = c => c.creature.spine.data.subarray(8, 11), top = [0, -1e9, 0]; let c = opening(none), most = -1e9, past = false; fly(c, 40, none, 60, () => { const h = head(c); most = Math.max(most, h[1]); if (!past && most > 200 && h[1] < most - 50) { past = true; top.splice(0, 3, ...h); } }); // where the nose is already falling
  const tower = (x, z) => rolling(x, z) + (top[1] + 60) * Math.exp(-1 * (Math.hypot(x - top[0], z - top[2]) / 170) ** 4), at = []; c = opening(none, tower); let dive = 0; c.events.addEventListener('splash', e => at.push(e.detail.part, head(c)[1])); fly(c, 44, none, 60, f => { if (!dive && f.cam.dive > 0.05) dive = head(c)[1]; });
  check('the leap goes this high', most, 200, 500, 'm'); check('one splash for the head, first', at[0] === 'head' && at.indexOf('head', 1) < 0 ? 1 : 0, 1, 1); check('height of the nose when it splashes', at[1], -150, 140, 'm'); check('and when the camera turns to the tail', dive, -250, 140, 'm');
});
part('Rough handling', () => {
  const c = world(), f = c.flight, s = c.input.state, sane = () => [...f.pos.toArray(), ...f.vel.toArray(), ...f.quat.toArray(), f.speed, f.boost, ...c.camera.position.toArray(), ...c.camera.quaternion.toArray(), c.camera.fov].every(Number.isFinite) ? 1 : 0;
  fly(c, 1, none); const p = f.pos.clone(); f.step(0); f.updateCamera(c.camera, 0); f.step(NaN); f.step(-1); check('a step of nothing moves it by', p.distanceTo(f.pos), 0, 0, 'm'); check('and all is still a number', sane(), 1, 1);
  s.x = NaN; s.y = undefined; s.boost = undefined; for (let i = 0; i < 60; i++) f.step(1 / 60); f.updateCamera(c.camera, 1 / 60); check('stick that is not a number', sane(), 1, 1); s.x = Infinity; s.y = -Infinity; f.step(1 / 60); none(s); check('stick at infinity', sane(), 1, 1);
  for (const dt of [0.05, 0.2, 5, 60]) f.step(dt); f.updateCamera(c.camera, 1); check('frames of 0.05 to 60 s', sane(), 1, 1); f.pos.x = NaN; f.step(1 / 60); f.step(1 / 60); f.updateCamera(c.camera, 1 / 60); check('position lost: recovers', sane(), 1, 1);
  f.kick(NaN); f.step(1 / 60); f.updateCamera(c.camera, 1 / 60); check('a kick that is not a number', sane(), 1, 1);
  const hands = (s, t) => { s.x = Math.sin(t * 2); s.y = Math.cos(t * 1.3); s.boost = t % 3 > 1; }, log = c => [...c.flight.pos.toArray(), ...c.camera.position.toArray(), ...c.camera.quaternion.toArray(), c.flight.boost].join();
  const once = () => { const c = world(); fly(c, 8, hands); return log(c); }, ref = once(); let same = 1; for (const t of [0, 0.3, 4.1, 9]) { const c = world(); fly(c, t, hands); f.kick(1); c.flight.kick(1); c.flight.reset(); c.time = 0; fly(c, 8, hands); if (log(c) !== ref) same = 0; } check('restart at any time replays exactly', same, 1, 1); check('two runs are the same', once() === ref ? 1 : 0, 1, 1);
});
part('Same flight at any frame rate', () => {
  const plan = (s, t) => { s.x = t < 1 ? 0 : t < 3 ? 1 : t < 5 ? -0.6 : t < 7 ? 0 : t < 9 ? 0.7 : 0; s.y = t < 3 ? 0 : t < 5 ? -1 : t < 7 ? 1 : 0; s.boost = t > 5 && t < 7; }, cloud = (x, z) => 20 * Math.sin(x / 90) * Math.sin(z / 110);
  const go = fps => { const c = world({ cloud }), f = c.flight; f.pos.y = 420; f.body.boost = 1; fly(c, 12, plan, fps); return { p: f.pos.clone(), v: f.speed, b: f.boost, c: c.camera.position.clone().sub(f.pos), q: c.camera.quaternion.clone() }; }, ref = go(120);
  for (const fps of [30, 60, 75, 100, 144, 240]) { const r = go(fps); check(`${fps} against 120 Hz after 12 s and 1 km: glider off by`, r.p.distanceTo(ref.p), 0, 5, 'm'); if (fps < 70) { check('  speed off by', Math.abs(r.v - ref.v), 0, 0.5, 'm/s'); check('  charge off by', Math.abs(r.b - ref.b), 0, 0.02); check('  camera, seen from the glider, off by', r.c.distanceTo(ref.c), 0, 0.5, 'm'); check('  camera turned by', r.q.angleTo(ref.q) * DEG, 0, 0.6, 'deg'); } }
  // Judder: the largest change of the glider's screen speed between neighbouring frames, in pixels at 1080p.
  for (const fps of [60, 120]) { const c = world({ cloud }), f = c.flight; f.pos.y = 420; f.body.boost = 1; f.cam.steady = true; let a, b, worst = 0; fly(c, 14, plan, fps, (f, cam) => { const p = onScreen(cam, f.pos); if (a && b) worst = Math.max(worst, Math.hypot((p.x - 2 * b.x + a.x) * 960, (p.y - 2 * b.y + a.y) * 540)); a = b; b = p; }); check(`${fps} Hz: worst jump in the glider's motion on screen`, worst, 0, 2.5, 'px'); }
  const c = opening(null); const t = process.hrtime.bigint(); fly(c, 30, null); check('cost of a frame, creature motion included', Number(process.hrtime.bigint() - t) / 1e6 / 1800, 0, 1.5, 'ms');
});
// Round 3: a pass close by the hide pays in one lump when the glider is clear again, far level flight pays nothing, and a bar too low to light fills anywhere.
part('What pays', () => {
  const beside = (gap, sec, v, boost) => { const c = world({ tube: { x: -58 - 3.2 - gap, y: 300, r: 58, speed: 62 } }), f = c.flight; f.pos.y = 300; f.body.boost = boost; const pin = () => { f.pos.x = 0; f.pos.y = 300; f.body.yaw = f.body.pathYaw = 0; f.body.push.set(0, 0, 0); if (v) f.body.speed = v; }; fly(c, sec, none, 60, pin); return { c, f, pin }; };
  for (const [gap, v, lo, hi] of [[15, 140, 0.38, 0.47], [15, 62, 0.22, 0.30], [40, 140, 0.15, 0.30], [65, 140, 0, 0.03]]) {
    const { c, f } = beside(gap, 1, v, 0.05), b0 = f.boost, n0 = f.body.lumps; c.tube.x = -3000; let kind = 0; fly(c, 1.2, none, 60, () => { if (f.gainKind === 'pass') kind = 1; }); const dip = 0.32;
    check(`a pass at ${gap} m and ${v} m/s, a second long: paid when clear of it`, f.boost - b0, lo, hi); if (gap === 15 && v === 140) { check('  more than a second with the wing in the cloud tops gives, times', (f.boost - b0) / dip, 1.2, 2); check('  one lump, and the interface is told (1)', +(f.body.lumps === n0 + 1 && kind === 1), 1, 1); }
  }
  { const { c, f } = beside(15, 1, 140, 0.05); f.body.sinceTouch = 0; const b0 = f.boost; c.tube.x = -3000; fly(c, 1.2, none); check('a pass that touched the hide: no lump', f.boost - b0, 0, 0.06); }
  { const { c, f, pin } = beside(300, 1.6, 0, 0.63), b0 = f.boost; fly(c, 3, none, 60, pin); check('level flight 300 m from the creature, charge in 3 s', f.boost - b0, 0, 0.001); }
  { const c = world({ cloud: () => -400 }), f = c.flight; f.pos.y = 150; f.body.boost = 0; let lit = 99; fly(c, 12, none, 60, (f, cam, i) => { if (f.boost > 0.2 && lit > 90) lit = i / 60; }); check('over a hole in the deck, from empty: enough to light after', lit, 2, 7, 's'); fly(c, 20, none); check('  and there it rests clear of the mark, not just under it', f.boost, 0.23, 0.32); }
});
console.log(bad ? `\n${bad} out of range` : '\nall in range'); process.exit(bad ? 1 : 0);
