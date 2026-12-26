// Does every player see the leap? Headless: node src/creature/leap.test.mjs [name] [--list] [--fps 20,60] [--jobs 2]
// Some two hundred pilots fly the first minute with the real flight, director, course and motion, among the towers of the real sky, and for each
// is measured: when the head bursts out, how far off, how far the nearest part ever is until the tail is under, how much of what stands above
// the clouds is inside the picture, and how much of it no cloud hides from the camera. Exit code 1 when a pilot flying normally misses it.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { fork } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Flight } from '../flight/flight.js'; import { Autopilot } from '../core/autopilot.js'; import { Director } from '../core/director.js'; import { Spine } from '../core/spine.js';
import { Motion } from './motion.js'; import { profile, L } from './shape.js'; import { growTowers } from '../env/cloudfield.js'; import { TILE, Y0, volV, volY } from '../env/lighting.js'; import { Env } from '../env/env.js';

const ARGV = process.argv.slice(2), args = [...ARGV], opt = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; }, flag = n => { const i = args.indexOf(n); return i >= 0 && !!args.splice(i, 1); };
const FPS = (opt('--fps') || '60').split(',').map(Number), LIST = flag('--list'), JOBS = +(opt('--jobs') || 2), SKY = opt('--sky'), ONLY = args[0];

// ---- the sky: a grid of 32 m, filled from the list of lumps the towers are built of, over gently rolling cloud ----
const HN = 512, HY = 72, CELL = TILE / HN, solid = new Uint8Array(HN * HN * HY), height = new Float32Array(HN * HN);
if (SKY) { const g = f => zlib.gunzipSync(fs.readFileSync(SKY + '/' + f)); solid.set(g('solid.gz')); const h = g('height.gz'); height.set(new Float32Array(h.buffer.slice(h.byteOffset, h.byteOffset + h.length))); } // the baked one, saved from a browser
else {
  const ys = Array.from({ length: HY }, (_, i) => volY((i + 0.5) / HY)); for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) height[j * HN + i] = -8 + 18 * Math.sin(i * 0.31) * Math.sin(j * 0.23);
  for (let k = 0; k < HY; k++) if (ys[k] < 20) for (let o = k * HN * HN, i = 0; i < HN * HN; i++) solid[o + i] = height[i] > ys[k] ? 255 : 0;
  for (const [x, y, z, r, squash] of growTowers().out) for (let k = 0; k < HY; k++) {
    const dy = (ys[k] - y) * squash, q = r * r - dy * dy; if (q <= 0) continue; const w = Math.sqrt(q), o = k * HN * HN, u = (x / TILE + 0.5) * HN - 0.5, v = (z / TILE + 0.5) * HN - 0.5, c = w / CELL;
    for (let j = Math.ceil(v - c); j <= v + c; j++) for (let i = Math.ceil(u - Math.sqrt(Math.max(0, c * c - (j - v) ** 2))), e = 2 * u - i; i <= e; i++) solid[o + ((j % HN + HN) % HN) * HN + (i % HN + HN) % HN] = 255;
  }
  for (let i = 0; i < HN * HN; i++) { let open = 0, h = height[i]; for (let k = 0; k < HY && open <= 170; k++) if (solid[k * HN * HN + i]) { h = Math.max(h, ys[k] + 14); open = 0; } else open += k ? ys[k] - ys[k - 1] : 0; height[i] = h; }
}
const wrapN = i => (i % HN + HN) % HN;
const sky = { field: { HN, HY, solid, height }, wake: { hole: () => 1e9 } }, env = Object.fromEntries(['cloudHeight', 'cloudDensity', 'blocked'].map(n => [n, Env.prototype[n].bind(sky)])); // the sky's own functions

// ---- one flight ----
const girth = Array.from({ length: 41 }, (_, i) => Math.max(...profile(i / 40 * L).slice(0, 3))), R = s => girth[Math.round(Math.min(Math.max(s, 0), 1) * 40)], EYES = Array.from({ length: 40 }, (_, i) => Math.round(i / 39 * 127));
const p = new THREE.Vector3(), q = new THREE.Vector3();
function blocked(a, x, y, z, r) { // cloud between the lens and the skin: about 25 m of solid cloud hides it
  const dx = x - a.x, dy = y - a.y, dz = z - a.z, l = Math.hypot(dx, dy, dz), end = l - r - 20; let sum = 0; for (let d = 40; d < end; d += 16) { p.set(a.x + dx * d / l, a.y + dy * d / l, a.z + dz * d / l); sum += env.cloudDensity(p); if (sum > 1.6) return true; } return false;
}
export function fly(hands, fps = 60, until = 75) {
  const ctx = { time: 0, autoplay: !hands, settings: { reducedShake: false }, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), env, input: { state: { x: 0, y: 0, boost: false, tether: false } } }, spine = new Spine(), f = Spine.makeFrame();
  ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx); const motion = new Motion(spine, ctx.director.pilot.view), D = spine.data, out = { call: NaN, burst: NaN, dist: NaN, far: 0, headFar: 0, inView: 0, clear: 0, near: 1e9, jump: 0, end: NaN, sees: 0 };
  ctx.creature = { spine, motion, breach(a, b) { out.call = ctx.time; motion.breach(a, b); ctx.events.dispatchEvent(new Event('breach')); }, project(a) { const s = spine.nearest(a); spine.frame(s, f); const n = a.clone().sub(f.pos), l = n.length() || 1; n.divideScalar(l); return { distance: l - R(s), s, theta: Math.atan2(n.dot(f.right), n.dot(f.up)), normal: n, velocity: f.vel.clone() }; } };
  const F = ctx.flight = new Flight(ctx); ctx.autopilot.reset(); ctx.director.reset(); motion.reset(); F.reset();
  const n = Math.max(1, Math.ceil(120 / fps - 1e-6)), h = 1 / fps / n, cam = ctx.camera; let samples = 0, was = null, inS = 0, clS = 0, seesS = 0;
  for (let i = 0; ctx.time < until; i++) {
    for (let k = 0; k < n; k++) { ctx.time += h; if (hands) hands(ctx.input.state, ctx.time, F, ctx); else ctx.autopilot.step(h); ctx.director.step(h); motion.step(h); F.step(h); }
    F.updateCamera(cam, 1 / fps); const t = ctx.time;
    // A body that is suddenly elsewhere may only be so where nobody can see it.
    if (was) { const j = Math.hypot(D[0] - was[0], D[1] - was[1], D[2] - was[2]); if (j > 40 && [was, D].some(B => EYES.some(m => { const x = B[m * 4], y = B[m * 4 + 1], z = B[m * 4 + 2], r = R(m / 127); q.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); return q.z < 0 && Math.abs(q.x) < -q.z * 1.15 && y + r > -330 && !blocked(cam.position, x, y + r * 0.7, z, r * 0.3); }))) out.jump = Math.max(out.jump, j); } was = D.slice(0, 512);
    if (Math.round(t * fps) % Math.max(1, Math.round(fps / 6))) continue;
    const g = F.pos, over = m => D[m * 4 + 1] - Math.max(env.cloudHeight(D[m * 4], D[m * 4 + 2]), -40), head = Math.hypot(D[8] - g.x, D[9] - g.y, D[10] - g.z); if (F.body.gap + 3.2 < out.near) { out.near = F.body.gap + 3.2; out.nearT = t; out.nearS = spine.nearest(g); out.nearY = g.y; }
    if (!(out.burst > 0)) { if (over(2) < 0 || D[9] < -20) continue; out.burst = t; out.dist = head; }
    if (out.end > 0) continue; let up = 0, seen = 0, free = 0, near = 1e9; cam.updateMatrixWorld();
    for (const m of EYES) { if (over(m) < -20) continue; const x = D[m * 4], y = D[m * 4 + 1], z = D[m * 4 + 2]; up++; near = Math.min(near, Math.hypot(x - g.x, y - g.y, z - g.z)); q.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); if (q.z > 0) continue; q.applyMatrix4(cam.projectionMatrix); if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue; seen++; if (!blocked(cam.position, x, y, z, R(m / 127))) free++; }
    if (process.env.TRACE && samples % 6 === 0) console.log(t.toFixed(1), 'player', g.toArray().map(Math.round).join(), 'head', [D[8], D[9], D[10]].map(Math.round).join(), 'off', head.toFixed(0), 'nearest', near.toFixed(0), 'out', up, 'in view', seen, 'free', free);
    if (!up) { if (t > out.burst + 14) out.end = t; continue; }
    samples++; inS += seen / up; if (seen) clS += free / seen; if (free >= 3 || free > up * 0.3) seesS++; if (over(2) > 0) out.headFar = Math.max(out.headFar, head); out.far = Math.max(out.far, near);
  }
  if (samples) { out.inView = inS / samples; out.clear = clS / Math.max(1, samples); out.sees = seesS / samples; } out.motion = motion; return out;
}

// ---- the pilots ----
const pilots = [], add = (group, name, hands, normal = true) => pilots.push({ group, name: group + ' ' + name, hands, normal }), set = (s, x, y, b = false) => { s.x = x; s.y = y; s.boost = b; };
add('straight', 'hands off', s => set(s, 0, 0)); add('autopilot', '', null);
for (const y of [-0.3, -0.15, 0.15, 0.3]) add('straight', `nose ${y}`, (s, t) => set(s, 0, t < 6 ? y : 0));
for (const g of [-1, 1]) {
  for (const x of [0.1, 0.18, 0.28, 0.4]) for (const [a, b] of [[2, 5], [5, 8], [8, 11], [11, 14], [13, 17], [16, 20], [20, 26]]) add('gentle turn', `${(g * x).toFixed(2)} from ${a} to ${b} s`, (s, t) => set(s, t > a && t < b ? g * x : 0, 0));
  for (const x of [0.35, 0.6, 1]) for (const a of [1, 4, 8, 12, 15]) add('long turn', `${g * x} from ${a} s for ${(1.6 / x + 1).toFixed(1)} s`, (s, t) => set(s, t > a && t < a + 1.6 / x + 1 ? g * x : 0, 0));
  for (const x of [0.12, 0.2]) add('drifting', `${g * x} all the time to 24 s`, (s, t) => set(s, t < 24 ? g * x : 0, 0));
  for (const x of [0.3, 0.6]) for (const y of [-0.5, 0.5]) add('turn and climb or dive', `${g * x} ${y}`, (s, t) => set(s, t > 3 && t < 9 ? g * x : 0, t > 4 && t < 9 ? y : 0));
  for (const a of [2, 5, 9, 12, 16]) for (const x of [0, 0.3]) add('early boost', `at ${a} s, turning ${g * x}`, (s, t) => set(s, t > a && t < a + 4 ? g * x : 0, 0, t > a && t < a + 3));
}
for (const x of [0.25, 0.5, 0.8]) for (const w of [0.25, 0.45, 0.7, 1.1]) for (const k of [0, 2]) add('weaving', `${x} at ${w}, begun at ${k}`, (s, t) => set(s, x * Math.sin(t * w + k), 0.15 * Math.sin(t * 0.5)));
for (const y of [0.4, 0.8]) for (const [a, b] of [[1, 6], [6, 12], [10, 20]]) add('climbing', `${y} from ${a} to ${b} s`, (s, t) => set(s, 0, t > a && t < b ? y : 0));
for (const y of [-0.4, -0.9]) for (const [a, b] of [[1, 6], [6, 12], [10, 20]]) add('diving', `${y} from ${a} to ${b} s`, (s, t) => set(s, 0, t > a && t < b ? y : 0));
let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
for (let k = 0; k < 50; k++) { const legs = []; for (let t = 1 + rnd() * 3; t < 34;) { const d = 0.6 + rnd() * 2.6, x = rnd() < 0.35 ? 0 : (rnd() * 2 - 1) * 0.8, y = rnd() < 0.6 ? 0 : (rnd() * 2 - 1) * 0.5, b = rnd() < 0.12; legs.push([t, t + d, x, y, b]); t += d + rnd() * 2.5; } add('any hands', `${k}`, (s, t) => { const l = legs.find(l => t > l[0] && t < l[1]); if (l) set(s, l[2], l[3], l[4]); else set(s, 0, 0); }); }
for (const x of [-1, -0.6, 0.6, 1]) add('circling', `${x}`, s => set(s, x, 0), false);
for (const x of [-0.35, 0.35]) add('circling', `${x}, wide`, s => set(s, x, 0), false);
// A player's own flight, as recorded: time, x, y, z. The hands steer for the place it was half a second later.
const PATH = [[2.2, 0, 95, -134], [5.4, 88, 95, -300], [9, 37, 131, -493], [12.8, -55, 60, -781], [14.6, -120, 60, -987], [16.8, -127, 60, -1212], [18.8, -197, 60, -1385], [21.2, -287, 60, -1566], [23.2, -361, 60, -1713], [25.2, -473, 60, -1805], [29.2, -716, 60, -1973], [32, -871, 60, -2103], [34.2, -886, 60, -2263], [37.2, -872, 62, -2499], [40, -731, 63, -2679]];
const along = t => { const i = Math.max(1, PATH.findIndex(a => a[0] > t)); if (t >= PATH.at(-1)[0]) return null; const a = PATH[i - 1], b = PATH[i], u = Math.max(0, (t - a[0]) / (b[0] - a[0])); return a.map((v, j) => v + (b[j] - v) * u); };
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
for (let n = 0; n < 16; n++) add('recorded', n ? `with other small errors ${n}` : 'a mild left turn, one boost', (s, t, f) => { const a = along(t + 1.6); if (!a) return set(s, 0, 0); const yaw = Math.atan2(-(a[1] - f.pos.x), -(a[3] - f.pos.z)), d = Math.hypot(a[1] - f.pos.x, a[3] - f.pos.z); set(s, t < 2 ? 0 : Math.max(-1, Math.min(1, -2.2 * wrap(yaw - f.yaw) + (n ? 0.1 * Math.sin(t * (0.5 + n * 0.11) + n * 2) : 0))), Math.max(-1, Math.min(1, (a[2] - f.pos.y) / 40)), t > 11 && t < 12.8); });

export const run = name => { const P = pilots.find(p => p.name.includes(name)), r = fly(P.hands, FPS[0]); console.log(line(P.name, r)); };
if (process.env.SHARD) { // a helper: every OFth pilot, sent back to the one that asked
  const [K, OF] = process.env.SHARD.split('/').map(Number);
  for (const [i, P] of pilots.entries()) if (i % OF === K && (!ONLY || P.name.includes(ONLY))) for (const fps of FPS) await new Promise(sent => process.send({ i, group: P.group, name: P.name + (FPS.length > 1 ? ` @${fps}` : ''), normal: P.normal, ...fly(P.hands, fps) }, sent));
  process.disconnect();
} else if (import.meta.url === 'file://' + fs.realpathSync(process.argv[1])) {
  const rows = [], OF = ONLY ? 1 : JOBS; await Promise.all(Array.from({ length: OF }, (_, k) => new Promise(done => fork(fileURLToPath(import.meta.url), ARGV, { env: { ...process.env, SHARD: `${k}/${OF}` }, serialization: 'advanced' }).on('message', m => rows.push(m)).on('disconnect', done)))); rows.sort((a, b) => a.i - b.i);
  if (LIST || ONLY) for (const r of rows) console.log(line(r.name, r));
  const by = {}; for (const r of rows) (by[r.group] ||= []).push(r); const col = (a, k, pick) => pick(...a.map(r => Number.isFinite(r[k]) ? r[k] : pick === Math.max ? 999 : 0));
  console.log('\n' + 'group'.padEnd(24) + 'n   burst s      head then m  nearest at most  in picture  free of cloud  sees it  clearance');
  for (const [g, a] of Object.entries(by)) console.log(g.padEnd(24) + `${a.length}`.padEnd(4) + `${col(a, 'burst', Math.min).toFixed(1)}..${col(a, 'burst', Math.max).toFixed(1)}`.padEnd(13) + `${col(a, 'dist', Math.min).toFixed(0)}..${col(a, 'dist', Math.max).toFixed(0)}`.padEnd(13) + `${col(a, 'far', Math.max).toFixed(0)}`.padEnd(17) + ['inView', 'clear', 'sees'].map((k, i) => `${(100 * col(a, k, Math.min)).toFixed(0)}+%`.padEnd([12, 15, 9][i])).join('') + `${col(a, 'near', Math.min).toFixed(0)}`);
  if (!ONLY) {
    const N = rows.filter(r => r.normal), of = (k, f) => N.map(r => Number.isFinite(r[k]) ? r[k] : 999).sort((a, b) => a - b)[Math.round((N.length - 1) * f)], part = f => N.filter(f).length / N.length; let bad = 0;
    const check = (what, v, lo, hi) => { const ok = v >= lo && v <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what.padEnd(64)} ${v.toFixed(2)}   [${lo}, ${hi}]`); }; console.log(`\n${N.length} who fly anything like normally`);
    check('share whose head bursts out within 12 s of the call', part(r => r.burst - r.call <= 12), 0.98, 1); check('and who see no leap at all', part(r => !Number.isFinite(r.burst)), 0, 0); check('share whose head bursts out by 32 s', part(r => r.burst <= 32), 0.98, 1);
    check('hands off: burst at, s', N[0].burst, 18.5, 21); check('head at the burst, m: middle one', of('dist', 0.5), 600, 860); check('and furthest in ten', of('dist', 0.9), 600, 950);
    check('share of what stands above the clouds that is seen: middle one', of('sees', 0.5), 0.95, 1); check('and worst in ten', of('sees', 0.1), 0.6, 1); check('share who see less than a third', part(r => r.sees < 0.33), 0, 0.02);
    check('share who come nearer than 60 m to it', part(r => r.near < 60), 0, 0.05); check('share in front of whom it was moved in plain sight', part(r => r.jump > 0), 0, 0.01); process.exitCode = bad ? 1 : 0;
  }
}
function line(n, r) { return n.padEnd(48) + `call ${r.call.toFixed(1)}  burst ${r.burst.toFixed(1)}  head ${r.dist.toFixed(0)}  nearest<=${r.far.toFixed(0)}  in ${(r.inView * 100).toFixed(0)}%  free ${(r.clear * 100).toFixed(0)}%  sees ${(r.sees * 100).toFixed(0)}%  clear ${r.near.toFixed(0)} at ${(r.nearT ?? NaN).toFixed(0)} s, ${(r.nearS ?? NaN).toFixed(2)} along, player at ${(r.nearY ?? NaN).toFixed(0)} m  end ${r.end.toFixed(0)}${r.jump ? '  JUMP ' + r.jump.toFixed(0) : ''}`; }
