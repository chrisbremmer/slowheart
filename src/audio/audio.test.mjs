// Headless sound test: node src/audio/audio.test.mjs [name]   No browser and nothing to hear: the game's own director, leap and flight, with a sound
// device that only writes down what it is told and refuses what a real one refuses. It asks whether every great sound comes when the body does the
// thing, also for a leap that runs faster or slower than today's, and whether pause, restart, mute, jumps and odd steps leave anything behind.
import * as THREE from 'three';
import { Flight } from '../flight/flight.js'; import { Autopilot } from '../core/autopilot.js'; import { Director } from '../core/director.js'; import { Spine } from '../core/spine.js'; import { Motion } from '../creature/motion.js';
import { recipes, UNITS, FIRST } from './bake.js';
let bad = 0; const only = process.argv[2]?.toLowerCase();
const check = (name, value, lo, hi, unit = '') => { const ok = value >= lo && value <= hi; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(74)} ${(+value).toFixed(2).padStart(7)} ${unit}  [${lo}, ${hi}]`); };
const part = async (name, fn) => { if (only && !name.toLowerCase().includes(only)) return; console.log('\n' + name); await fn(); };
const nap = ms => new Promise(r => setTimeout(r, ms));

// ---- a sound device that only takes notes ----
const num = (...x) => { for (const v of x) if (!Number.isFinite(v)) throw new TypeError('not a number: ' + x); };
class Param { constructor(v = 0) { this.value = v; } setValueAtTime(v, t) { num(v, t); this.value = v; } linearRampToValueAtTime(v, t) { num(v, t); this.value = v; } setTargetAtTime(v, t, k) { num(v, t, k); if (t < 0 || k < 0) throw new RangeError('time'); this.value = v; } cancelScheduledValues(t) { num(t); } }
class Node { constructor(ac, kind) { this.ac = ac; this.kind = kind; for (const k of ['gain', 'frequency', 'Q', 'pan', 'delayTime', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[k] = new Param(k === 'gain' || k === 'playbackRate' ? 1 : 0); } connect(n) { if (!n) throw new TypeError('connect to nothing'); return n; } disconnect() {} }
class Source extends Node {
  start(when = 0, offset = 0, dur) { num(when, offset); if (offset < 0 || when < 0) throw new RangeError('start'); if (this.from !== undefined) throw new Error('started twice'); this.from = Math.max(when, this.ac.currentTime); this.offset = offset; this.till = this.loop ? Infinity : this.from + Math.min((this.buffer.duration - offset) / this.playbackRate.value, dur === undefined ? 1e9 : dur / this.playbackRate.value); this.ac.playing.add(this); }
  stop(when = 0) { if (this.from === undefined) throw new Error('stopped before it was started'); this.till = Math.min(this.till, Math.max(when, this.ac.currentTime)); }
}
class Device {
  constructor({ sampleRate = 48000 } = {}) { this.currentTime = 0; this.sampleRate = sampleRate; this.state = 'running'; this.playing = new Set(); this.destination = new Node(this, 'out'); for (const k of ['Gain', 'BiquadFilter', 'StereoPanner', 'WaveShaper', 'DynamicsCompressor', 'Delay', 'Convolver', 'ChannelSplitter']) this['create' + k] = () => new Node(this, k); }
  createBufferSource() { return new Source(this, 'source'); }
  // A real sound card takes a while to come to rest or to life, and until then `state` still says what it was.
  turn(to) { clearTimeout(this.soon); this.soon = setTimeout(() => { if (this.state !== to) { this.state = to; this.onstatechange?.(); } }, 25); return Promise.resolve(); }
  suspend() { return this.turn('suspended'); } resume() { return this.refuse ? Promise.resolve() : this.turn('running'); } close() { return this.turn('closed'); }
  run(dt) { if (this.state !== 'running') return; this.currentTime += dt; for (const s of this.playing) if (s.till <= this.currentTime) { this.playing.delete(s); s.onended?.(); } }
}
globalThis.AudioContext = Device;
globalThis.AudioBuffer = class { constructor({ length, numberOfChannels, sampleRate }) { if (sampleRate < 8000 || sampleRate > 96000) throw new RangeError('rate'); this.length = length; this.numberOfChannels = numberOfChannels; this.sampleRate = sampleRate; this.duration = length / sampleRate; } copyToChannel() {} };
// The baking worker, with every sound baked only once for all flights. Only the lengths matter here.
const made = {}, all = q => made[q] ||= recipes(q).map(([name, rate, make]) => { const g = make(rate); let r; do r = g.next(); while (!r.done); for (const c of r.value) for (const x of c) if (!(Math.abs(x) <= (name === 'smear' ? 9 : 1.0001))) throw new Error(name + ' leaves its range'); return [name, rate, r.value]; });
globalThis.Worker = class { postMessage({ quality, rest }) { const l = all(quality).filter(m => FIRST(quality).includes(m[0]) !== rest); setTimeout(() => { for (const m of l) this.onmessage({ data: m }); if (rest) this.onmessage({ data: null }); }); } terminate() {} };
const { Audio } = await import('./audio.js');

// ---- the flight ----
const R = s => 58 * Math.min(1, Math.sqrt(s / 0.05)) * Math.min(1, 1.15 - s);
async function game({ hands = null, pace = 1, cloud = (x, z) => -20 + 26 * Math.sin(x / 210) * Math.sin(z / 260), seed = 9, quality = 'high' } = {}) {
  const ctx = { time: 0, quality, test: false, settings: { reducedShake: false }, camera: new THREE.PerspectiveCamera(58, 16 / 9, 1, 40000), events: new EventTarget(), autoplay: !hands, replaying: false, input: { state: { x: 0, y: 0, boost: false, tether: false } }, env: { cloudHeight: cloud, cloudDensity: p => p.y < cloud(p.x, p.z) ? 1 : 0 } };
  ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx); const spine = new Spine(), motion = new Motion(spine, ctx.director.pilot.view), f = Spine.makeFrame();
  // pace: the body lives faster (above 1) or slower from the moment it is told to leap.
  let leapt = false; const clock = () => leapt ? pace : 1;
  ctx.creature = { spine, heart: 0, step(h) { motion.step(h * clock()); this.heart = (this.heart + h / 5.2) % 1; }, breach(p, y) { leapt = true; motion.breach(p, y); }, project(p) { const s = spine.nearest(p); spine.frame(s, f); const n = p.clone().sub(f.pos), l = n.length() || 1; n.divideScalar(l); return { distance: l - R(s), s, theta: 0, normal: n, velocity: f.vel.clone() }; } };
  ctx.flight = new Flight(ctx); const au = ctx.audio = new Audio(ctx); au.seed = seed; const log = [], play = au.play; au.play = function (name, to, gain, o = {}) { const v = play.call(this, name, to, gain, o); const em = Object.values(this.em).find(e => e.in === to); if (v) log.push({ t: ctx.time, name, gain, v, late: o.delay || 0, d: em ? em.d : null, offset: o.offset || 0, len: this.buf[name].duration / (o.rate || 1), at: name === 'burst' ? this.lastBurst : name === 'boom' ? this.lastSplash : ctx.time, far: [2, 123].map(i => Math.hypot(spine.data[i * 4] - ctx.camera.position.x, spine.data[i * 4 + 1] - ctx.camera.position.y, spine.data[i * 4 + 2] - ctx.camera.position.z)) }); return v; };
  const high = [false, false], sink = [NaN, NaN], seen = { splash: [], breach: NaN, burst: NaN, top: NaN, topY: -1e9, next: NaN };
  const g = { ctx, au, log, seen, sound: true, async ready() { await au.baked; await nap(0); },
    reset() { ctx.time = 0; leapt = false; for (const p of [ctx.autopilot, ctx.director, motion, ctx.flight, au]) p.reset(); },
    // One frame as main.js flies it; the sound clock keeps pace unless told otherwise.
    frame(dt = 1 / 60, real = dt) {
      const n = Math.max(1, Math.ceil(dt * 120 - 0.05)), h = dt / n; for (let i = 0; i < n; i++) { ctx.time += h; if (hands) hands(ctx.input.state, ctx.time); else ctx.autopilot.step(h); ctx.director.step(h); ctx.creature.step(h); ctx.flight.step(h); } ctx.flight.updateCamera(ctx.camera, dt); ctx.camera.updateMatrixWorld();
      const D = spine.data, y = D[9], top = Math.max(-120, Math.min(120, cloud(D[8], D[10]))), t = ctx.time; if (ctx.director.phase === 'breach' && isNaN(seen.breach)) seen.breach = t; if (seen.breach > 0 && isNaN(seen.burst) && y > top) { seen.burst = t; seen.far = Math.hypot(D[8] - ctx.camera.position.x, y - ctx.camera.position.y, D[10] - ctx.camera.position.z); } if (seen.burst > 0 && y > seen.topY && !seen.splash.length) { seen.topY = y; seen.top = t; }
      // An end has gone in when it fell through the tops (a tower counts up to 140 m, a gap from -120 m down) and stayed in for 1.2 s; it went in at the moment it fell through.
      for (const k of [0, 1]) { const i = (k ? 123 : 2) * 4, h = D[i + 1], c = Math.max(-120, Math.min(140, cloud(D[i], D[i + 2]))); if (h > Math.max(c, 0) + 40) { high[k] = true; sink[k] = NaN; continue; } if (!high[k] || (k && high[0])) continue; if (h > c + 25) sink[k] = NaN; else if (isNaN(sink[k]) && h <= c && D[1536 + i + 1] < 0) sink[k] = t;
        if (t - sink[k] >= 1.2) { high[k] = false; if (!ctx.replaying) seen.splash.push([sink[k], k ? 'tail' : 'head']); sink[k] = NaN; } }
      if (ctx.replaying) au.follow(dt); else { au.ac?.run?.(real); au.update(dt); }
    },
    fly(to, dt) { while (ctx.time < to) this.frame(dt); } };
  g.reset(); await g.ready(); return g;
}
const none = s => { s.x = s.y = 0; }, left = (s, t) => { s.x = (t > 4 && t < 6) || (t > 10 && t < 12) || (t > 22 && t < 24.5) || (t > 31 && t < 33) ? -0.55 : 0; s.y = 0; }, weave = (s, t) => { s.x = 0.6 * Math.sin(t * 0.9); s.y = 0; };
const named = (g, re) => g.log.filter(l => re.test(l.name)), VOICE = new RegExp('^(' + Object.keys(UNITS).join('|') + ')$');

for (const [name, o] of Object.entries({ straight: { hands: none }, left: { hands: left }, weaving: { hands: weave }, autopilot: {}, 'a faster leap': { hands: none, pace: 1.13 }, 'a slower leap': { hands: weave, pace: 0.88 }, 'long frames': { hands: left, dt: 1 / 21 }, 'high cloud': { hands: none, cloud: () => 60 }, 'low cloud': { hands: none, cloud: () => -90 }, 'towers of cloud': { hands: none, cloud: (x, z) => -20 + 340 * Math.max(0, Math.sin(x / 170) * Math.sin(z / 230)) ** 3 } })) await part('Flight: ' + name, async () => {
  const g = await game(o), { seen, au } = g; g.au.start(); let next = NaN; while (g.ctx.time < 74) { g.frame(o.dt); if (isNaN(next) && au.calledAt > 0) next = g.ctx.director.next; }
  const dt = o.dt || 1 / 60, burst = named(g, /^burst$/), boom = named(g, /^boom$/), head = seen.splash.find(s => s[1] === 'head')?.[0], tail = seen.splash.find(s => s[1] === 'tail')?.[0], sung = named(g, VOICE).filter(l => l.t < seen.burst), call = sung.filter(l => l.t <= next - 1.3), run = sung.filter(l => l.t > next - 1.3), cry = named(g, VOICE).filter(l => l.t > seen.burst && l.t < head), mass = named(g, /^mass/);
  console.log(`     head out ${seen.burst.toFixed(1)} s, ${Math.round(seen.far)} m away, highest ${seen.top.toFixed(1)}, in ${head?.toFixed(1)}, tail in ${tail.toFixed(1)}. Sung: ${call.map(l => l.name + '@' + l.t.toFixed(1)).join(' ')} | ${run.map(l => l.name + '@' + l.t.toFixed(1)).join(' ') || '-'} | ${cry.map(l => l.name + '@' + l.t.toFixed(1)).join(' ')}. Water: ${mass.map(l => l.t.toFixed(0)).join(' ')}`);
  check('the call begins this long before the leap is due', next - au.log?.call || next - named(g, /^under$/)[0].t, 9.3, 9.6, 's'); check('units in the call', call.length, 2, 3);
  // The burst and the slams are decided a little after the fact (the head must stand clear, an end must stay in), and that wait is taken off their way through the air.
  const heard = l => l.t - l.at + l.late; check('bursts', burst.length, 1, 1); check('burst after the head has passed the clouds', burst[0].at - seen.burst, -0.1, 0.25, 's'); check('the way through the air it is given, against the real one', heard(burst[0]) - burst[0].far[0] / 343, -0.06, 0.06, 's'); check('decided while the sound would still be on its way', burst[0].late, 0.5, 6, 's');
  check('cries on the run-up', run.length, 0, 1); if (run.length) check('it begins this long before the burst', seen.burst - run[0].t, 1.5, 7, 's');
  const last = sung.at(-1), end = Math.max(...sung.map(l => l.t + l.len)); check('quiet between the call and the burst (a call that is cut short counts as 0)', Math.max(0, burst[0].at - end), 0, 5, 's'); if (end > burst[0].t) check('a call still sounding at the burst is faded out', last.v.g.gain.value, 0, 0);
  check('the cry in the air comes after the highest point', cry.length ? cry[0].t - seen.top : 1, 0, 4, 's'); if (cry.length) check('and is over before the head goes in', head - Math.max(...cry.map(l => l.t + l.len)), 0, 9, 's');
  check('splashes', boom.length, 2, 2); check('head splash after the head went in', boom[0].at - head, -dt, 0.05, 's'); check('tail splash after the tail went in', boom[1].at - tail, -dt, 0.05, 's'); check('their way through the air, against the real one', Math.max(...boom.map((l, k) => Math.abs(heard(l) - l.far[k] / 343))), 0, 0.06, 's');
  check('masses of water while the body comes up and hangs there', mass.filter(l => l.t < head).length, 5, 15); check('and around the hole where it goes in', mass.filter(l => l.t >= head).length, 6, 16); check('first one after the burst', mass[0].t - burst[0].at, 1, 4, 's'); check('last one after the tail', mass.at(-1).t - tail, 1, 8, 's');
  check('no two the same within three seconds', Math.min(...mass.map((l, i) => { const p = mass.slice(0, i).filter(q => q.name === l.name).at(-1); return p ? l.t - p.t : 99; })), 1.2, 99, 's');
  check('one-shots still sounding at 74 s', au.voices.length, 0, 3); check('the sound is still on', +au.live, 1, 1);
});

// ---- a body on rails ----
// The real sky has towers of cloud kilometres high and gaps far down, and a leap may begin with a hump that sinks back when the player turns away. Here the
// body is moved by hand: the nose follows a path of heights, eased from point to point, every other part comes the same way later, and all of it drifts along x.
const ease = pts => t => { let i = 0; while (i < pts.length - 2 && t > pts[i + 1][0]) i++; const [a, ya] = pts[i], [b, yb] = pts[i + 1], f = Math.min(1, Math.max(0, (t - a) / (b - a))); return ya + (yb - ya) * f * f * (3 - 2 * f); };
const PATH = [[0, -220], [9.5, -120], [12.3, 10], [14.3, -150], [16.5, -420], [24.5, 330], [36, -400], [99, -400]], LAG = 11, X = t => 700 + 40 * (t - 20); // a hump at 11 s, the leap at 20.7 s, back in at 30 s
async function rails(cloud, next = 12) {
  const g = await game({ hands: none, cloud }), { ctx } = g, D = ctx.creature.spine.data, Y = ease(PATH);
  ctx.director = { next, phase: 'free', step() { this.phase = ctx.time >= next ? 'breach' : 'free'; } };
  ctx.creature.step = () => { const t = ctx.time, z = ctx.flight.pos.z - 300; for (let i = 0; i < 128; i++) { const u = t - LAG * i / 127, a = i * 4; D[a] = X(u); D[a + 1] = Y(u); D[a + 2] = z; D[1536 + a] = 40; D[1536 + a + 1] = (Y(u + 0.004) - Y(u - 0.004)) / 0.008; D[1536 + a + 2] = 0; } };
  g.au.start(); return g;
}
await part('A hump before the leap, towers and gaps (the body moved by hand)', async () => {
  const Y = ease(PATH), when = (y, from, dir) => { for (let t = from; t < from + 30; t += 1 / 960) if (dir * (Y(t) - y) > 0) return t; return NaN; }, tail = LAG * 123 / 127, nose = LAG * 2 / 127, between = (a, b, h, else_ = -20) => x => x > X(a) && x < X(b) ? h : else_;
  for (const [name, cloud, level, twice] of [['level cloud', () => -20, -20], ['the top of a tower clipped on the way down', between(27.9, 28.8, 600), -20], ['a tower it stays in', between(27.9, 29.8, 600), 140], ['a gap where it comes down', between(29.4, 33.5, -430), -120]]) {
    const g = await rails(cloud); g.fly(62); const burst = named(g, /^burst$/), boom = named(g, /^boom$/), voice = named(g, VOICE), out = when(-20, 16.5, 1) + nose, down = when(level, 24.5, -1), run = voice.filter(l => l.t > 15 && l.t < out), cry = voice.filter(l => l.t > out && l.t < down); console.log(`     ${name}: bursts ${burst.map(l => l.at.toFixed(2)).join(' ')} (out ${out.toFixed(2)}), splashes ${boom.map(l => l.at.toFixed(2)).join(' ')} (in ${(down + nose).toFixed(2)} and ${(down + tail).toFixed(2)}), on the run-up ${run.map(l => l.name + '@' + l.t.toFixed(1)).join(' ')}, in the air ${cry.map(l => l.name + '@' + l.t.toFixed(1)).join(' ')}`);
    check(name + ': bursts (none for the hump)', burst.length, 1, 1); check('the burst is held to have begun when the head came through', burst[0].at - out, -0.02, 0.04, 's'); check('and is given its way through the air from then', burst[0].t - burst[0].at + burst[0].late - burst[0].far[0] / 343, -0.06, 0.06, 's');
    check('one cry on the run-up', run.length, 1, 1); check('this long before the burst', out - run[0]?.t, 1.5, 7, 's'); check('it cries in the air', cry.length, 1, 3);
    check('splashes, one for each end', boom.length, 2, 2); check('head splash when the head went in for good', boom[0].at - down - nose, -0.02, 0.04, 's'); check('tail splash when the tail did', boom[1]?.at - down - tail, -0.02, 0.04, 's');
  }
});

await part('Second and third breach', async () => {
  const g = await game({ hands: none }); g.au.start(); g.fly(200); const at = re => named(g, re).map(l => +l.t.toFixed(1)), calls = at(/^under$/), bursts = at(/^burst$/), booms = at(/^boom$/), moans = named(g, VOICE).filter(l => l.gain < 0.5).map(l => +l.t.toFixed(1)); console.log('     calls ' + calls.join(' ') + ', bursts ' + bursts.join(' ') + ', splashes ' + booms.join(' ') + ', moans ' + moans.join(' '));
  check('calls', calls.length, 4, 4); check('bursts, each after its own call', bursts.filter((b, i) => b - calls[i] > 9 && b - calls[i] < 15).length, 3, 4); check('bursts in all', bursts.length, 3, 4); check('splashes', booms.length, 6, 6); check('moans in quiet flight', moans.length, 2, 12); check('none within a call', moans.filter(m => calls.some(c => m > c - 8 && m < c + 12)).length, 0, 0);
});
await part('Order of the calls', async () => {
  const firsts = new Set(), rows = new Set(), song = (g, n) => { g.au.sung = n; g.au.breaches = 1; g.au.calledAt = 0; g.au.call(0); return g.au.song.map(u => u.name).join('+'); };
  const g = await game({ hands: none }); g.au.start(); g.fly(1); let twice = 0;
  for (let seed = 1; seed <= 40; seed++) { g.au.seed = seed * 7717; const row = []; for (let n = 0; n < 40; n++) row.push(song(g, n)); firsts.add(row[0]); rows.add(row.slice(0, 8).join()); if (new Set(row.slice(0, 8)).size < 8) twice += 100; for (let n = 1; n < 40; n++) if (row[n] === row[n - 1]) twice++; }
  check('different first calls over 40 visits', firsts.size, 6, 8); check('different orders over 40 visits', rows.size, 38, 40); check('the same call twice running, or one missing from a round of eight', twice, 0, 0);
  const h = await game({ hands: none, seed: 77 }); h.au.start(); h.fly(17); const a = named(h, VOICE).map(l => l.name).join('+'); h.log.length = 0; h.reset(); h.fly(17); const b = named(h, VOICE).map(l => l.name).join('+'); console.log('     ' + a + ', after a restart ' + b); check('a restart brings another call', +(a !== b), 1, 1);
});
await part('Switches', async () => {
  const g = await game({ hands: none }), { au, ctx } = g, ac = au.ac, sounding = () => [...ac.playing].filter(s => !s.loop && s.till > ac.currentTime + 0.2).length;
  g.fly(2); check('nothing sounds before the click', ac.playing.size, 0, 0); g.reset(); au.start();
  for (const at of [9, 14, 19.5, 28, 36, 47]) { g.fly(at); g.reset(); g.frame(); g.frame(); check(`restart at ${at} s: one-shots left`, sounding(), 0, 0); let e = 0; for (const k in au.em) e = Math.max(e, au.em[k].g.value); check('and every far place shut', e, 0, 0); }
  g.fly(12); au.setPaused(true); await nap(230); check('paused: the device rests', +(ac.state === 'suspended'), 1, 1); check('and the way out is shut', au.out.gain.value, 0, 0); const n = g.log.length; for (let i = 0; i < 30; i++) { au.setPaused(i % 2 === 1); } au.setPaused(false); await nap(230); check('thirty quick pauses, then on: it runs', +(ac.state === 'running'), 1, 1); check('and is open', au.out.gain.value, 1, 1); g.fly(12.5); check('nothing was started twice', named(g, /^(under|burst|boom)$/).length - g.log.slice(0, n).filter(l => /^(under|burst|boom)$/.test(l.name)).length, 0, 0);
  let deaf = 0; for (const ms of [150, 178, 182, 186, 190, 195, 200, 204, 208, 215, 240]) { au.setPaused(true); await nap(ms); au.setPaused(false); await nap(90); if (ac.state !== 'running') deaf++; } check('on again just as the device comes to rest: left silent', deaf, 0, 0);
  g.fly(18); au.setMuted(true); g.fly(23); await nap(230); check('muted through the burst: nothing sounds', sounding(), 0, 0); au.setMuted(false); await nap(60); g.frame(); g.frame(); const late = g.log.filter(l => l.name === 'burst').at(-1); check('sound back on: the burst is joined part of the way through', late.offset, 1, 5, 's');
  const c = g.log.length; for (const x of [0, -1, NaN, -0]) { au.update(x); au.follow(0); } check('zero, negative and no-number steps start nothing', g.log.length - c, 0, 0); check('and leave it on', +au.live, 1, 1); au.update(1e-7); g.frame(1e-5); g.frame(0.05); check('a step of a ten-millionth too', +au.live, 1, 1);
});
await part('Jumps', async () => {
  const g = await game({ hands: none }), { au, ctx } = g; au.start(); g.fly(3); let most = 0;
  for (const to of [12, 19.2, 22, 30, 36, 40, 48, 60, 9]) { g.reset(); g.log.length = 0; ctx.replaying = true; g.fly(to, 1 / 20); ctx.replaying = false; check(`jump to ${to} s: started while no time passed`, g.log.length, 0, 0); g.fly(to + 1); const now = g.log.map(l => `${l.name}${l.offset ? ' from ' + l.offset.toFixed(1) : ''}${l.late ? ' in ' + l.late.toFixed(1) : ''}`); console.log('     then: ' + (now.join(', ') || 'wind')); most = Math.max(most, au.voices.length); g.fly(to + 3); }
  check('most one-shots at once', most, 1, 8); check('still on', +au.live, 1, 1);
});
await part('Loading', async () => {
  for (const workers of [true, false]) { const W = globalThis.Worker; if (!workers) globalThis.Worker = undefined; const au = new Audio({ quality: 'low', events: new EventTarget(), camera: {}, creature: {}, director: {}, flight: {}, env: {} }), n = () => Object.keys(au.buf).length; await nap(workers ? 50 : 3000); check(`${workers ? 'in a worker' : 'in slices'}: sounds made while the game loads`, n(), 3, 3); check('enough for the wind', +au.ready, 1, 1); au.update(0.016); await au.done; check('and after the first frame', n(), 25, 45); globalThis.Worker = W; }
});
await part('No sound to be had', async () => {
  const g = await game({ hands: none }); g.au.ac.state = 'suspended'; g.au.ac.refuse = true; g.au.start(); await nap(5); g.fly(8); check('refused until a click: it says so', +g.au.blocked, 1, 1); check('and starts nothing', g.log.length, 0, 0); g.au.ac.refuse = false; g.au.breathe(); await nap(60); g.fly(9); check('then the click: the call is joined', named(g, /^under$/).length, 1, 1); check('no longer refused', +g.au.blocked, 0, 0);
  const AC = globalThis.AudioContext; globalThis.AudioContext = undefined; const n = await game({ hands: none }); n.au.start(); n.fly(1); n.au.setMuted(true); n.au.setPaused(true); n.reset(); check('no sound device at all: silent, no error', +n.au.dead, 1, 1); globalThis.AudioContext = AC;
  const W = globalThis.Worker; globalThis.Worker = undefined; const m = await game({ hands: none, quality: 'low' }); check('no workers: baked in slices', Object.keys(m.au.buf).length, 25, 45); globalThis.Worker = W;
});
await part('Size', async () => { for (const q of ['high', 'low']) { check(q + ' quality: baked sounds', all(q).reduce((a, [, , c]) => a + c.length * c[0].length * 4, 0) / 1e6, 5, q === 'low' ? 13 : 18, 'MB'); } });
console.log(bad ? `\n${bad} failed` : '\nall good'); process.exit(bad ? 1 : 0);
