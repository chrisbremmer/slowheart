// All sound, made in code. Two halves: sounds baked sample by sample before play (bake.js), and live nodes that follow the flight.
// The creature is so large that sound takes seconds to cross to the player: its sources run through real delay lines, so far
// events arrive late and dark, and movement bends their pitch.
import { clamp, mix, smooth, rng } from './dsp.js';
import { RECIPES, COUNT, FIRST, RATE } from './bake.js';

const SR = 48000, C = 343, N = 128;           // sample rate, speed of sound, spine samples
const CALL_LEAD = 9.5, BURST_T0 = 0.75;       // the call starts this long before the breach; the burst sample peaks after T0
const LAG = 0.15;                             // the game may run this many seconds ahead of the sound clock before it counts as a jump
const WIND = 0.8, ECHO = 0.6, NEAR = 180;                             // levels of all wind and of the echo in the mix; metres from the hide at which its own sounds begin

// Sets a live value without clicks, and only when it has really changed. A value that is not a number is ignored: the last good one stays.
const glide = (p, v, t, tau, eps = 0.003) => { if (!Number.isFinite(v) || Math.abs(v - (p._v ?? 1e9)) <= eps * Math.max(Math.abs(v), 0.02)) return; p._v = v; p.setTargetAtTime(v, t, tau); };
// Smooth seeded noise over time, -1..1. The gusts are read from it, so the same flight has the same wind.
const hash = (i, k) => { let h = Math.imul(i ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(k + 1, 0xC2B2AE35); h = Math.imul(h ^ h >>> 13, 0x27D4EB2F); return ((h ^ h >>> 15) >>> 0) / 2147483648 - 1; };
const gust = (t, k) => { const i = Math.floor(t), f = t - i; return mix(hash(i, k), hash(i + 1, k), f * f * (3 - 2 * f)); };

// Runs the recipes in a worker, or in short slices on the main thread where workers are not allowed.
function bake(got, failed) {
  let left = RECIPES.slice();
  const slices = () => { let g = null; const go = () => { try { const end = performance.now() + 3; while (performance.now() < end) { if (!g) { if (!left.length) return got(null); g = left[0][1](SR); } const r = g.next(); if (r.done) { got([left.shift()[0], r.value]); g = null; } } setTimeout(go, 4); } catch (e) { failed(e); } }; go(); };
  try {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => { if (e.data) left = left.filter(r => r[0] !== e.data[0]); else w.terminate(); got(e.data); };
    w.onerror = e => { e.preventDefault?.(); w.terminate(); slices(); }; w.postMessage(SR);
  } catch { slices(); }
}

// Levels of the great events, and how each breach differs: which performance, how fast, all from the number of the breach.
const MASS_ORDER = [0, 3, 1, 2, 5, 4, 1, 3];      // big and small in turn
const SPOTS = [0.25, 0.152, 0.335, 0.222, 0.425, 0.30]; // where the harpoons stand along the body, for a creature that does not show its chains
const CALL = 1.0, ROAR = 0.95, BURST = 2.2, BOOM = 1.2, SEED = 9;
const pick = (n, k, count) => { const x = (hash(n >> 2, 90 + k) + 1) * 0.5 * count | 0; return (n + (n >> 2 ? x : 0)) % count; }; // every one is heard before any repeats

export class Audio {
  constructor(ctx) {
    this.chains = Array.from({ length: 6 }, () => ({ u: 0, was: 0, tug: 0, next: 0, d: 1e4, x: 0, y: 0, z: 0, ox: 0, oy: 0, oz: 0, on: false, v: null }));
    this.ctx = ctx; this.ac = null; this.live = false; this.wanted = false; this.dead = typeof AudioBuffer === 'undefined'; this.muted = false; this.paused = false; this.hidden = false; this.still = true; this.clock = 0; this.buf = {}; this.voices = []; this.resetState();
    if (this.dead) return;
    // The wind needs only the first few sounds, so it can start before the rest have arrived.
    this.baked = new Promise(ok => bake(m => {
      if (!m) return ok(); this.keep(m[0], m[1]); if (this.ready || !FIRST.every(n => this.buf[n])) return;
      this.ready = true; if (this.wanted) this.open(); else if (this.ac) this.makeEcho(this.ac, 80);
    }, () => { this.dead = !this.live; ok(); }));
    if (!ctx.test) this.prepare();
    ctx.events?.addEventListener('splash', e => { if (this.live || ctx.replaying) this.splash(e.detail?.strength ?? 1); });
    // The loop stops when the page is hidden, so the wind must stop too. Phones may also interrupt sound: any touch brings it back.
    const again = () => { if (this.live && this.ac.state !== 'running') this.breathe(); }; ctx.events?.addEventListener('padpress', again);
    if (typeof document !== 'undefined') { document.addEventListener('visibilitychange', () => { this.hidden = document.hidden; this.breathe(); }); for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, again, { passive: true }); }
  }
  keep(name, chans) { const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: chans.length, sampleRate: RATE(name) }); chans.forEach((c, i) => b.copyToChannel(c, i)); this.buf[name] = b; }

  // ---- switches ----
  // Opening the sound device can block for a fifth of a second, so it happens while loading. It stays silent until the click.
  prepare() {
    if (this.dead || this.ac) return; const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) { this.dead = true; return; }
    try { try { this.ac = new AC({ sampleRate: SR, latencyHint: 'balanced' }); } catch { this.ac = new AC(); } } catch { this.ac = null; this.dead = true; }
  }
  start() { // from the player's first click
    this.prepare(); if (this.dead || this.wanted) return this.breathe();
    this.wanted = true; this.ac.resume?.().catch(() => {}); if (this.ready) this.open();
  }
  open() { if (this.live || this.dead) return; try { this.graph(this.ac); this.live = true; this.breathe(0.7); } catch (e) { this.dead = true; console.warn('Sound is off:', e.message); } }
  // Sound is wanted but the browser has not let it begin: some do not count a pad button as a gesture.
  get blocked() { return this.live && !this.offline && !this.muted && !this.paused && !this.hidden && this.ac.state !== 'running'; }
  setMuted(on) { this.muted = !!on; this.breathe(); }
  setPaused(on) { this.paused = !!on; this.breathe(); }
  // Fades to where the switches say, and rests the sound card once it is silent.
  breathe(tau = 0.05) {
    if (!this.live) return; const ac = this.ac, stop = this.paused || this.hidden || this.muted; clearTimeout(this.rest);
    const g = this.out.gain, to = stop || this.still ? 0 : 1; g.cancelScheduledValues(ac.currentTime); g.setTargetAtTime(to, ac.currentTime, to ? tau : 0.025);
    if (this.offline) return;
    if (stop) this.rest = setTimeout(() => ac.suspend?.().catch(() => {}), 180); else if (ac.state !== 'running' && ac.state !== 'closed') ac.resume?.().catch(() => {});
  }
  resetState() {
    this.r = rng(4711); this.breaches = 0; this.called = -1; this.calledAt = this.roaredAt = -99; this.noseUp = null; this.lastBurst = this.lastSplash = -99; this.bellowAt = this.moanAt = this.massAt = Infinity; this.masses = 0; this.wet = 0; this.rest1 = 0; this.nextCreak = this.nextGroan = this.nextClank = this.nextTick = 0;
    this.gap = 1e4; this.gapT = 0; this.gapSide = 0; this.gapUp = 0; this.dwell = 0; this.irritate = 0; this.beatT = 0; this.beatWas = 0; this.inCloud = 0; this.punchAt = -9; this.boostWas = false; this.boost = 0; this.speed = 62; this.rollWas = 0; this.flutter = 0; this.dive = 0; this.deck = 0; this.a0 = this.a1 = 0;
    this.ahead = 1; for (const c of this.chains) { c.u = c.was = c.tug = 0; c.next = 0; c.on = false; }
  }
  reset() {
    this.resetState(); if (!this.live) return; this.hush(); const t = this.ac.currentTime;
    for (const k in this.em) { const e = this.em[k]; e.idle = true; e.hot = 0; e.g.cancelScheduledValues(t); e.g.setTargetAtTime(0, t, 0.012); e.g._v = 0; } // the delay lines still hold the last flight: shut them until they are needed again
    // Over to the other echo, so nothing from the last flight hangs in the air.
    for (const e of this.echoes) { e.on = !e.on; e.in.gain.setTargetAtTime(e.on ? 1 : 0, t, 0.01); e.out.gain.setTargetAtTime(e.on ? ECHO : 0, t, 0.02); }
  }

  // ---- jumps ----
  // A jump to a moment replays thousands of steps while no time passes for the ear. Then nothing is played and no node is touched:
  // track() only remembers what happened when. Once the game keeps pace again, sound returns in the middle of whatever is going on.
  hush() { this.still = true; const t = this.ac.currentTime; for (const v of this.voices) this.end(v, t); this.voices.length = 0; for (const c of this.chains) c.v = null; const g = this.out.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.015); }
  wake(T) {
    this.still = false; this.breathe(0.12); for (const k in this.em) this.em[k].idle = true; this.em.iron0.k = this.em.iron1.k = -1; const e = this.em, S = this.ctx.creature.spine?.data; this.gapT = 0; this.speed = this.ctx.flight.speed || 62; this.boostWas = !!this.ctx.flight.boosting; if (!S) return;
    const late = (at, em, i, name, gain, o = {}) => { const rate = o.rate || 1, b = this.buf[name], on = (T - at) * rate + (o.offset || 0); if (T - at < 0.02 || !b || on > b.duration - 0.7) return; this.at(em, i); this.shout(em, name, gain, { ...o, offset: on, fade: 0.4 }); };
    if (this.lastBurst < this.calledAt) this.call(late); late(this.lastBurst, e.exit, 2, 'burst', BURST, { offset: BURST_T0 * 0.6 }); late(this.lastSplash, e.entry, 2, 'boom', BOOM); if (this.roaredAt > 0) this.roar(late);
    if (this.moanAt < T) this.moanAt = T + 6; for (const k of ['nextCreak', 'nextGroan', 'nextClank', 'nextTick']) this[k] = T + 1; this.rest1 = T + 0.8;
  }
  end(v, t) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.012); v.src.stop(t + 0.12); } catch {} }

  // ---- the live graph ----
  graph(ac) {
    const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.gain._v = v; if (to) g.connect(to); return g; };
    const B = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
    const P = to => { const p = ac.createStereoPanner(); p.connect(to); return p; };
    // Out: mix, gentle glue that lets the creature push the wind down, limiter, a rounded ceiling, then the fade switch.
    this.out = G(0, ac.destination); const ceil = ac.createWaveShaper(), n = 4097, cur = new Float32Array(n), knee = 0.70, top = 0.90;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 2, a = Math.abs(x); cur[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee))); } ceil.curve = cur; ceil.connect(this.out);
    const half = G(0.5, ceil), lim = ac.createDynamicsCompressor(); lim.threshold.value = -7; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.16; lim.connect(half);
    const glue = ac.createDynamicsCompressor(); glue.threshold.value = -15; glue.knee.value = 10; glue.ratio.value = 2; glue.attack.value = 0.03; glue.release.value = 0.45; const trim = G(0.36, lim); glue.connect(trim); // both compressors add make-up gain of their own (about 8 dB); trim takes it back out
    this.mix = B('highpass', 21, 0.7, glue); this.windBus = G(WIND, this.mix); this.beast = G(1, this.mix); this.send = B('highpass', 150, 0.6); this.send.channelCount = 2; this.send.channelCountMode = 'explicit';
    if (!this.echoes) this.makeEcho(ac); for (const e of this.echoes) { this.send.connect(e.in); e.out.connect(this.mix); }

    // Wind. One long stereo noise feeds every band.
    const air = this.loop('air', 0), w = this.w = {}; this.windLow = B('lowpass', 18000, 0.5, this.windBus); this.windPan = P(this.windLow);
    const band = (name, type, f, q, to = this.windPan) => { const g = G(0, to), b = B(type, f, q, g); air.connect(b); w[name] = { f: b.frequency, g: g.gain, node: b }; b.frequency._v = f; return b; };
    band('rumble', 'lowpass', 110, 0.8); band('body', 'bandpass', 270, 0.42); band('rush', 'bandpass', 1300, 0.55); band('hiss', 'highpass', 4200, 0.5, this.windLow);
    // Rigging: thin wires shed eddies at a pitch set by the airspeed; the same wires hum low when they are loaded.
    const rig = G(1, this.windLow); this.wires = [[9.6, 34, -0.55], [13.7, 40, 0.5], [21.5, 46, 0.1]].map(([k, q, pan], i) => { const p = P(rig); p.pan.value = pan; const g = G(0, p), b = B('bandpass', k * 62, q, g); air.connect(b); return { k, i, f: b.frequency, g: g.gain }; });
    this.hums = [[92, 30, -0.3], [139, 38, 0.3], [277, 44, 0]].map(([f, q, pan], i) => { const p = P(rig); p.pan.value = pan; const g = G(0, p), b = B('bandpass', f, q, g); air.connect(b); return { base: f, i, f: b.frequency, g: g.gain }; });
    // Canvas in turns.
    const fl = this.loop('flap', 0); this.flapRate = fl.src.playbackRate; const fg = G(0, this.windPan); fl.connect(fg); w.flap = { g: fg.gain };
    // Wind thrown back by a wall of hide close by: a short late copy that sweeps as the gap closes.
    const refl = ac.createDelay(0.5); refl.delayTime.value = 0.2; const rf = B('lowpass', 2600, 0.6, refl); w.rush.node.connect(rf); w.body.node.connect(rf); this.reflD = refl.delayTime; this.reflP = P(this.windBus); const rg = G(0, this.reflP); refl.connect(rg); this.reflG = rg.gain;
    // Cloud: a wet, close rush, brighter at its edge than inside.
    const cg = this.cloudG = G(0, this.windBus), cb = B('bandpass', 2400, 0.45, cg), cl = B('bandpass', 420, 0.6, cg), wet = this.loop('water', 3.3); air.connect(cb); air.connect(cl); this.cloudF = cb.frequency; const ws = G(0, B('highpass', 2500, 0.5, this.windBus)); wet.connect(ws); this.cloudWet = ws.gain;

    // The creature. Each emitter is a place: delay by distance, air that swallows treble, left and right, echo.
    // Always two channels: if that changed while sound was still inside the delay line, it would click.
    const E = (name, { delay = true, echo = 0.3, ref = 130, veil = 0.2 } = {}) => { const o = { name, ref, idle: true, hot: 0, d: 500, echo, veil }; const two = n => { n.channelCount = 2; n.channelCountMode = 'explicit'; return n; }; let x = o.in = two(G(1)); if (delay) { const d = two(ac.createDelay(6)); d.delayTime.value = 1; o.delay = d.delayTime; x.connect(d); x = d; } const lp = two(B('lowpass', 8000, 0.5)), g = two(G(0)), p = P(this.beast), s = two(G(echo, this.send)); x.connect(lp); lp.connect(g); g.connect(p); g.connect(s); o.f = lp.frequency; o.g = g.gain; o.p = p.pan; o.s = s.gain; return o; };
    this.em = { mouth: E('mouth', { echo: 0.36, ref: 500, veil: 0.55 }), exit: E('exit', { echo: 0.28, ref: 400 }), entry: E('entry', { echo: 0.4, ref: 600 }), rain: E('rain', { echo: 0.10, ref: 90 }), hide: E('hide', { delay: false, echo: 0.10, ref: 40 }), iron0: E('iron0', { delay: false, echo: 0.35, ref: 60 }), iron1: E('iron1', { delay: false, echo: 0.35, ref: 60 }) };
    const e = this.em, pour = (name, src, f, type, em) => { const g = G(0, em.in), b = B(type, f, 0.5, g); src.connect(b); w[name] = { g: g.gain, f: b.frequency }; }, w1 = this.loop('water', 0), w2 = this.loop('water', 4.7), w3 = this.loop('water', 6.1), a2 = this.loop('air', 5.2);
    pour('exitLow', a2, 160, 'lowpass', e.exit); pour('exitWater', w1, 7000, 'lowpass', e.exit); pour('entryLow', a2, 130, 'lowpass', e.entry); pour('entryWater', w2, 4000, 'lowpass', e.entry); pour('rain', w3, 300, 'highpass', e.rain);
    pour('hideAir', a2, 420, 'bandpass', e.hide); pour('hideDrip', w2, 1400, 'highpass', e.hide);
  }
  // The convolved echo is three quarters of the whole cost of sound (about a tenth of one core). Low quality gets four plain returns instead.
  makeEcho(ac, apart = 0) { this.echoes = [true, false].map(on => {
    if (this.ctx.quality === 'low') { const i = ac.createGain(), o = ac.createGain(); i.gain.value = on ? 1 : 0; o.gain.value = on ? ECHO : 0; for (const [at, g, f, pan] of [[0.46, 0.5, 2500, -0.7], [0.83, 0.42, 1700, 0.7], [1.38, 0.36, 1200, -0.3], [1.93, 0.26, 900, 0.5]]) { const d = ac.createDelay(2), l = ac.createBiquadFilter(), v = ac.createGain(), p = ac.createStereoPanner(); d.delayTime.value = at; l.frequency.value = f; v.gain.value = g; p.pan.value = pan; i.connect(d); d.connect(l); l.connect(v); v.connect(p); p.connect(o); } return { on, in: i, out: o }; }
    const c = ac.createConvolver(), i = ac.createGain(), o = ac.createGain(); c.normalize = false; const fill = () => { if (ac.sampleRate === SR) c.buffer = this.buf.canyon; }; if (apart) setTimeout(fill, on ? 0 : apart); else fill(); i.gain.value = on ? 1 : 0; o.gain.value = on ? ECHO : 0; i.connect(c); c.connect(o); return { on, in: i, out: o }; }); }
  loop(name, at) { const s = this.ac.createBufferSource(), g = this.ac.createGain(); s.buffer = this.buf[name]; s.loop = true; s.connect(g); s.start(0, at); g.src = s; return g; }

  // ---- one-shots ----
  // A sound that cannot be started is left out; it must never stop the others. Voices end by themselves: no stop() is ever queued on them here.
  play(name, to, gain, { rate = 1, bend = 1, delay = 0, offset = 0, fade = 0, dur = 0 } = {}) {
    const b = this.buf[name]; if (!b || !this.live || this.still || this.voices.length > 14) return null; const t = this.ac.currentTime + 0.005 + delay, src = this.ac.createBufferSource(), g = this.ac.createGain(), len = dur || (b.duration - offset) / (rate * Math.min(1, bend)); if (!(len > 0)) return null;
    src.buffer = b; src.playbackRate.setValueAtTime(rate, t); if (bend !== 1) src.playbackRate.linearRampToValueAtTime(rate * bend, t + len);
    if (fade) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fade); } else g.gain.setValueAtTime(gain, t);
    if (dur) { g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur); }
    src.connect(g); g.connect(to); const v = { src, g, extra: null, done: false };
    try { if (dur) src.start(t, offset, (dur + 0.05) * rate * Math.max(1, bend)); else src.start(t, offset); } catch { g.disconnect(); return null; }
    src.onended = () => { v.done = true; const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); g.disconnect(); v.extra?.disconnect(); }; this.voices.push(v); return v;
  }
  shout(em, name, gain, o) { if (!this.buf[name]) return null; em.hot = Math.max(em.hot, this.ctx.time + this.buf[name].duration / (o?.rate || 1) + 6); this.place(em, true); return this.play(name, em.in, gain, o); }
  // One sound at one point in the world, with its own side, distance and delay. For things that happen once and are over.
  drop(name, x, y, z, gain, rate, ref = 170) {
    const c = this.ctx.camera, q = c.quaternion; x -= c.position.x; y -= c.position.y; z -= c.position.z; const d = Math.max(Math.sqrt(x * x + y * y + z * z), 1), side = (x * (1 - 2 * (q.y * q.y + q.z * q.z)) + y * 2 * (q.x * q.y + q.w * q.z) + z * 2 * (q.x * q.z - q.w * q.y)) / d;
    const p = this.ac.createStereoPanner(), lp = this.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = 19000 / (1 + d / 420); p.pan.value = clamp(side, -0.9, 0.9); lp.connect(p); p.connect(this.beast); const s = this.ac.createGain(); s.gain.value = 0.22; p.connect(s); s.connect(this.send);
    const v = this.play(name, lp, Math.min(0.85, gain * ref / (ref + Math.max(0, d - ref * 0.4))), { rate, delay: Math.min(d / C, 5) }); if (v) v.extra = { disconnect() { p.disconnect(); s.disconnect(); lp.disconnect(); } }; else { p.disconnect(); s.disconnect(); } return v;
  }
  // The performance of this breach. how: this.sing (from the start) or late (from the middle, after a jump).
  sing(at, em, i, name, gain, o) { this.at(em, i); this.shout(em, name, gain, o); }
  call(how) { const n = Math.max(this.breaches - 1, 0); how.call(this, this.calledAt, this.em.mouth, 1, 'call' + pick(n, SEED, COUNT.call), CALL, { rate: 1 + (n > 0 ? 0.07 * hash(n, 91) : 0) }); }
  roar(how) { const n = Math.max(this.breaches - 1, 0); how.call(this, this.roaredAt, this.em.mouth, 1, 'roar' + pick(n, SEED + 1, COUNT.roar), ROAR, { rate: 1 + 0.08 * hash(n, 92) }); }
  splash(strength = 1) { const t = this.ctx.time; if (t - this.lastSplash < 10) return; this.lastSplash = t; this.moanAt = t + 13; this.masses = 0; this.massAt = t + 2.4; if (this.still) return; this.sing(t, this.em.entry, 2, 'boom', BOOM * clamp(strength, 0.3, 1.3)); }

  // ---- where things are ----
  at(em, i, dy = 0) { const d = this.ctx.creature.spine.data, a = i * 4; em.x = d[a]; em.y = d[a + 1] + dy; em.z = d[a + 2]; }
  // Distance, side and air for one emitter. Delay follows distance at a limited rate, so a new nearest point never squeals.
  place(em, now) {
    const cam = this.ctx.camera, q = cam.quaternion, t = this.ac.currentTime, x = em.x - cam.position.x, y = em.y - cam.position.y, z = em.z - cam.position.z, dist = Math.max(Math.sqrt(x * x + y * y + z * z), 1);
    const rx = 1 - 2 * (q.y * q.y + q.z * q.z), ry = 2 * (q.x * q.y + q.w * q.z), rz = 2 * (q.x * q.z - q.w * q.y), bx = 2 * (q.x * q.z + q.w * q.y), by = 2 * (q.y * q.z - q.w * q.x), bz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const side = (x * rx + y * ry + z * rz) / dist, back = (x * bx + y * by + z * bz) / dist, snap = em.idle, step = 90 * this.dt; em.idle = false;
    em.d = snap ? dist : em.d + clamp(dist - em.d, -step, step);
    // Cloud swallows treble too: what is still under the deck is dull.
    const f = 19000 / (1 + em.d / 260) * mix(1, 0.62, smooth(-0.2, 1, back)) * mix(em.veil, 1, smooth(-130, 0, em.y - this.deck)), g = em.ref / (em.ref + Math.max(0, em.d - em.ref * 0.4)), p = clamp(side * 0.9, -0.85, 0.85) * smooth(0, em.ref * 0.7, dist), s = em.echo * mix(1, 1.8, smooth(100, 1100, em.d));
    if (snap) { for (const [k, v] of [[em.f, f], [em.g, g], [em.p, p], [em.s, s], [em.delay, Math.min(em.d / C, 5.9)]]) if (k) { k.cancelScheduledValues(t); k.setTargetAtTime(v, t, 0.004); k._v = v; } }
    else { glide(em.f, f, t, 0.08, 0.01); glide(em.g, g, t, 0.08); glide(em.p, p, t, 0.10, 0.004); glide(em.s, s, t, 0.1, 0.01); if (em.delay) glide(em.delay, Math.min(em.d / C, 5.9), t, 0.10, 0.0001); }
  }

  // ---- once per frame ----
  update(dt) {
    if (!this.live || dt <= 0) return; const T = this.ctx.time, t = this.ac.currentTime, real = t - this.clock; this.clock = t; this.dt = dt;
    if (real > 0) this.ahead *= Math.exp(-6 * real); this.ahead = clamp(this.ahead + dt - real, 0, 0.5);
    try {
      if (this.ahead > LAG || this.muted || this.paused || (!this.offline && this.ac.state !== 'running')) { if (!this.still) this.hush(); this.track(dt, T); return; }
      if (this.still) this.wake(T); this.wind(dt, T, t); this.creature(dt, T, t);
    } catch (e) { if (this.offline) throw e; this.live = false; this.out.gain.setTargetAtTime(0, t, 0.1); console.warn('Sound stopped:', e.message); } // sound must never stop the flight
  }
  // What is worth remembering, whether or not anything is heard. Answers true for the frame in which it happened.
  sawCall(T) { const next = this.ctx.director?.next ?? Infinity; if (next === this.called || next - T >= CALL_LEAD || next - T <= 1) return false; this.called = next; this.calledAt = T; this.breaches++; this.moanAt = Infinity; return true; }
  sawBurst(T, ny, nvy) { // from the nose really passing through the deck, not from a timer
    const above = ny > this.deck, was = this.noseUp; this.noseUp = above; if (was === true && !above && nvy < -8 && T - this.lastBurst < 60) this.splash(1);
    if (was !== false || !above || nvy <= 8 || T - this.lastBurst <= 12 || T < this.called - 2) return false; // gathering itself, it may show its nose in a hollow of the clouds: that is not the breach
     this.lastBurst = T; this.bellowAt = T + 9.4; this.massAt = T + 2.3; this.masses = 0; this.wet = 1; this.lastSplash = Math.min(this.lastSplash, T - 8); return true;
  }
  // For each frame of a jump, in place of update(): makes no sound, but the burst, the cry and the falling water keep their times.
  follow(dt) { if (!this.dead) this.track(dt, this.ctx.time); }
  track(dt, T) {
    const S = this.ctx.creature.spine?.data; if (!S) return; const ny = S[9]; if (this.ctx.env.cloudHeight && Math.abs(ny) < 200) this.deck += (clamp(this.ctx.env.cloudHeight(S[8], S[10]) || 0, -120, 120) - this.deck) * Math.min(1, dt * 1.5);
    this.sawCall(T); this.sawBurst(T, ny, S[N * 12 + 9]); if (T > this.bellowAt) { this.roaredAt = T; this.bellowAt = Infinity; } while (T > this.massAt) this.massNext(); this.wet = Math.max(this.wet * Math.exp(-dt / 16), 0); this.beatWas = this.ctx.creature.heart ?? 0;
  }
  // Water comes off in masses: seven or so one after another, then now and then while the body still hangs in the air.
  massNext() { const n = this.masses++, few = n >= 8; this.massAt += few ? 3.5 + 4 * this.r() : 0.62 + 0.55 * this.r() + (n % 3 === 2 ? 0.35 : 0); return n; }
  wind(dt, T, t) {
    const f = this.ctx.flight, env = this.ctx.env, w = this.w, k = 1 - Math.exp(-dt * 6); this.speed += ((f.speed || 60) - this.speed) * k;
    const e0 = mix(this.speed, this.rel ?? this.speed, 0.55 * smooth(70, 12, this.gap)) / 62, v0 = Math.min(e0, 2.6), // beside the body the air is dragged along with the hide: a lee
      v = v0 < 1 ? v0 : 1 + (v0 - 1) * 0.75, v2 = v * v, sink = -(f.vel?.y || 0) / Math.max(f.speed || 60, 1), near = smooth(60, 3, this.gap) * mix(1, 0.4, this.dwell); this.dive += (clamp(sink * 1.7, 0, 1) - this.dive) * k; this.boost += ((f.boosting ? 1 : 0) - this.boost) * (1 - Math.exp(-dt * (f.boosting ? 5 : 2)));
    // Gusts: slow swells, then buffets on top that grow with speed, load and closeness.
    const swell = 1 + 0.26 * gust(T * 0.31, 0) + 0.16 * gust(T * 0.93, 1), rough = 0.10 + 0.10 * this.dive + 0.10 * near + 0.12 * this.boost + 0.2 * clamp(f.buffet || 0, 0, 1), buffet = 1 + rough * (gust(T * 5.3, 2) + 0.7 * gust(T * 11.7, 3)), a = Math.max(0.1, swell * buffet), d = this.dive, b = this.boost;
    glide(w.rumble.g, (0.52 * v2 + 0.30 * b + 0.06 * near) * a, t, 0.05); glide(w.rumble.f, 75 + 40 * v + 40 * b, t, 0.1);
    glide(w.body.g, 0.52 * Math.pow(v, 1.7) * a * (1 + 0.5 * d), t, 0.05); glide(w.body.f, (150 + 120 * v) * (1 + 0.10 * gust(T * 0.7, 4)), t, 0.08);
    glide(w.rush.g, (0.22 * v2 * v + 0.20 * d * v + 0.42 * b) * a, t, 0.05); glide(w.rush.f, (640 + 640 * v + 700 * d + 700 * b) * (1 + 0.13 * gust(T * 1.1, 5)), t, 0.08);
    glide(w.hiss.g, (0.075 * v2 * v + 0.10 * d + 0.20 * b) * Math.max(0.1, 1 + 0.5 * gust(T * 2.3, 6)), t, 0.05);
    // Banking turns the head into the airflow: the wind leans to the low side.
    glide(this.windPan.pan, clamp(-(f.roll || 0) * 0.30 + 0.10 * gust(T * 0.4, 7), -0.5, 0.5), t, 0.12, 0.01);
    const load = clamp(Math.abs((f.load ?? 1) - 1) * 0.7, 0, 1); for (const o of this.wires) { glide(o.f, o.k * this.speed * (1 + 0.018 * gust(T * 1.7, 10 + o.i)), t, 0.06, 0.001); glide(o.g, 0.55 * Math.pow(v, 2.2) * Math.max(0, 0.28 + 0.75 * gust(T * 0.55 + o.i * 7.3, 13 + o.i)) * (1 + d), t, 0.12); }
    for (const o of this.hums) { glide(o.f, o.base * (0.97 + 0.05 * v + 0.06 * load), t, 0.15, 0.001); glide(o.g, (0.5 * v + 1.3 * load + 0.6 * b) * Math.max(0, 0.5 + 0.7 * gust(T * 0.8, 16 + o.i)), t, 0.15); }
    // Canvas shakes when the roll changes quickly or the wing is loaded, and a little in a fast dive.
    const spin = Math.abs((f.roll || 0) - this.rollWas) / dt; this.rollWas = f.roll || 0; const want = clamp(spin * 0.55, 0, 0.8) + load * 0.5 + 0.3 * d * smooth(1, 1.7, v) + 0.35 * b + near * 0.12; this.flutter += (clamp(want, 0, 1) - this.flutter) * (1 - Math.exp(-dt * (want > this.flutter ? 9 : 3)));
    glide(w.flap.g, 1.05 * this.flutter * v * Math.max(0.15, 1 + 0.6 * gust(T * 3.1, 20)), t, 0.04); glide(this.flapRate, clamp(0.72 + 0.35 * v + 0.3 * this.flutter, 0.6, 1.9), t, 0.1, 0.01);
    if (load > 0.35 && T > 1.5 && T > this.nextTick) { this.nextTick = T + 0.5 + 1.5 * this.r(); this.play('creak' + (this.r() * COUNT.creak | 0), this.windBus, 0.05 + 0.06 * load, { rate: 3 + 1.4 * this.r(), dur: 0.4 }); } // bamboo and rope
    if (f.boosting && !this.boostWas) this.play('surge', this.windBus, 0.75); this.boostWas = !!f.boosting;
    // Cloud. Skimming its top hisses; inside, the world goes soft and wet.
    const den = clamp(env.cloudDensity ? env.cloudDensity(f.pos) : 0, 0, 1), over = f.pos.y - (env.cloudHeight ? env.cloudHeight(f.pos.x, f.pos.z) : 0), skim = Math.min(over, f.skimKind === 'cloud' ? f.skim : Infinity), edge = Math.max(smooth(28, 2, skim) * smooth(-30, -4, over), 0), was = this.inCloud; this.inCloud += (den - was) * (1 - Math.exp(-dt * 7));
    const c = Math.max(edge * 0.85, this.inCloud); glide(this.cloudG.gain, 0.55 * c * v * (0.8 + 0.35 * gust(T * 4.1, 21) + 0.25 * gust(T * 9.7, 22)), t, 0.05); glide(this.cloudWet, 0.16 * edge * v + 0.05 * this.inCloud, t, 0.06); glide(this.cloudF, mix(3000, 1300, this.inCloud) * (0.9 + 0.2 * v), t, 0.1, 0.01); glide(this.windLow.frequency, mix(18000, 2600, smooth(0.2, 0.9, this.inCloud)), t, 0.12, 0.01);
    if (was < 0.4 && this.inCloud >= 0.4 && T - this.punchAt > 1.4) { this.punchAt = T; this.play('surge', this.windBus, clamp(0.55 * v, 0.2, 0.9), { rate: 0.62, offset: 0.15, fade: 0.03, dur: 1.6 }); }
  }
  creature(dt, T, t) {
    const { creature, flight: f, camera: cam, env, director } = this.ctx, sp = creature.spine?.data; if (!sp) return; const e = this.em, w = this.w, V = N * 12, cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    // One pass over the spine: nearest point, places where it goes through the deck, how much of it hangs in the air.
    let best = 0, bd = 1e18, up = -1, down = -1, upA = 0, downA = 0, air = 0, ab = -1, ad = 1e18, a0 = -1, a1 = -1; const deck = this.deck;
    for (let i = 0, a = 0; i < N; i++, a += 4) {
      const x = sp[a] - cx, y = sp[a + 1] - cy, z = sp[a + 2] - cz, q = x * x + y * y + z * z; if (q < bd) { bd = q; best = i; }
      const h = sp[a + 1] - deck; if (h > 50) { air++; if (a0 < 0) a0 = i; a1 = i; if (q < ad) { ad = q; ab = i; } }
      if (i && (h > 0) !== (sp[a - 3] - deck > 0)) { const vy = sp[V + a + 1], thick = Math.pow(Math.max(0.02, 1 - i / N), 0.6), k = clamp(Math.abs(vy) / 45, 0, 1.4) * thick; if (vy > 2 && k > upA) { upA = k; up = i; } else if (vy < -2 && k > downA) { downA = k; down = i; } }
    }
    const nose = 2, ny = sp[nose * 4 + 1], nvy = sp[V + nose * 4 + 1], nh = ny - deck; if (env.cloudHeight) { const near = up >= 0 ? up : nose, want = clamp(env.cloudHeight(sp[near * 4], sp[near * 4 + 2]) || 0, -120, 120); this.deck += (want - this.deck) * Math.min(1, dt * 1.5); }

    // The call before the breach: it starts with a pressure that is felt more than heard.
    if (this.sawCall(T)) this.call(this.sing);
    if (this.sawBurst(T, ny, nvy)) this.sing(T, e.exit, nose, 'burst', BURST, { offset: BURST_T0 * 0.6 });
    // Up in the open, once the water has thinned out, it cries again.
    if (T > this.bellowAt) { this.bellowAt = Infinity; this.roaredAt = T; this.roar(this.sing); }
    if (T > this.moanAt) { this.moanAt = T + 26 + 16 * this.r(); if ((director?.next ?? Infinity) - T > 22) this.sing(T, e.mouth, 1, 'moan', 0.42, { rate: 0.86 + 0.22 * this.r(), bend: 0.94 + 0.1 * this.r() }); }
    // Falling water: each mass leaves the body at a place of its own, so they come from different sides and distances.
    if (T > this.massAt) {
      const n = this.massNext(), few = n >= 8, i = a0 < 0 ? -1 : Math.min(a0 + ((a1 - a0) * (n < 3 ? 0.5 : 0.85) * this.r() | 0), N - 1) * 4, q = this.r();
      if (i >= 0) this.drop('mass' + (few ? this.r() * COUNT.mass | 0 : MASS_ORDER[n]), sp[i], sp[i + 1] - 45, sp[i + 2], few ? 1.0 : 3.0 - 0.16 * n, 0.84 + 0.3 * q); else if (T - this.lastSplash < 9 && e.entry.x !== undefined) this.drop('mass' + MASS_ORDER[n & 7], e.entry.x + 160 * (q - 0.5), e.entry.y, e.entry.z + 160 * (this.r() - 0.5), 1.9, 0.72 + 0.2 * q); else if (few) this.massAt = Infinity;
    }
    this.wet = Math.max(this.wet * Math.exp(-dt / 16), upA > 0.05 ? 1 : 0);

    // Roar where the body tears up through the cloud, and the pressure building just before; the same going in; water off the arch.
    const build = nvy > 5 && nh <= 0 ? smooth(-240, -10, nh) * 0.7 : 0, xi = up >= 0 ? up : build ? nose : -1, ex = Math.max(upA, build), en = downA, ra = clamp(air / 34, 0, 1) * this.wet;
    if (xi >= 0) this.at(e.exit, xi); if (down >= 0) this.at(e.entry, down); if (ab >= 0) this.at(e.rain, ab, -45);
    glide(w.exitLow.g, 0.30 * ex * (0.8 + 0.5 * gust(T * 3.7, 30)), t, 0.18); glide(w.exitWater.g, 0.14 * upA * (0.8 + 0.5 * gust(T * 1.9, 31)), t, 0.25);
    glide(w.entryLow.g, 0.32 * en * (0.8 + 0.5 * gust(T * 3.3, 32)), t, 0.22); glide(w.entryWater.g, 0.14 * en, t, 0.3); glide(w.rain.g, 0.30 * ra * (0.7 + 0.6 * gust(T * 0.6, 33)), t, 0.35);
    const live = (em, on) => { if (on) em.hot = Math.max(em.hot, T + 6); if (T < em.hot && em.x !== undefined) this.place(em); else em.idle = true; }; live(e.exit, ex > 0.01); live(e.entry, en > 0.01); live(e.rain, ra > 0.01); if (T < e.mouth.hot) { this.at(e.mouth, 1); live(e.mouth, false); } else e.mouth.idle = true;

    // Close to the hide. The exact gap is asked for a few times a second and filled in between.
    const dist = Math.sqrt(bd); if (T >= this.gapT) { this.gapT = T + 0.12; this.gapTo = dist < 420 && creature.project ? creature.project(cam.position).distance : dist; } this.gap += (Math.max(this.gapTo, 0) - this.gap) * (1 - Math.exp(-dt * (this.gap > 2000 ? 1e3 : 7)));
    this.dwell = clamp(this.dwell + dt * (this.gap < 90 ? 1 / 14 : -1 / 9), 0, 1); // the longer beside it, the more the ear is spared
    const gap = this.gap, close = smooth(NEAR, 12, gap), touch = smooth(34, 2, gap), a = best * 4, rvx = (f.vel?.x || 0) - sp[V + a], rvy = (f.vel?.y || 0) - sp[V + a + 1], rvz = (f.vel?.z || 0) - sp[V + a + 2], rel = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz), spare = mix(1, 0.45, this.dwell); this.rel = rel;
    if (close > 0) {
      // The near wall, not the middle of the body, is what is heard. Relief going by beats the air.
      const m = clamp(gap / Math.max(dist, 1), 0.05, 1); e.hide.x = mix(cx, sp[a], m); e.hide.y = mix(cy, sp[a + 1], m); e.hide.z = mix(cz, sp[a + 2], m); this.irritate += rel * dt / 15;
      live(e.hide, true); const beat = Math.max(0, 0.7 + 0.8 * gust(this.irritate, 40) + 0.4 * gust(this.irritate * 2.7, 41)); glide(w.hideAir.g, 0.42 * spare * close * close * beat * clamp(0.35 + rel / 70, 0, 1.6), t, 0.05); glide(w.hideAir.f, 300 + 260 * clamp(rel / 60, 0, 2) + 260 * touch, t, 0.1, 0.01); glide(w.hideDrip.g, 0.20 * touch * (0.25 + 0.75 * this.wet) * mix(1, 0.6, this.dwell), t, 0.2);
      if (T > this.nextCreak && T > this.rest1) { this.nextCreak = T + (mix(12, 6, close) + 7 * this.dwell) * (0.6 + 0.8 * this.r()); if (close > 0.08 && sp[a + 1] - deck > -90 && this.rested(T)) this.play('creak' + (this.r() * COUNT.creak | 0), e.hide.in, (0.35 + 0.5 * this.r()) * (0.4 + 0.6 * close), { rate: 0.5 + 0.4 * this.r(), bend: 0.8 + 0.35 * this.r(), delay: gap / C }); }
    } else { glide(w.hideAir.g, 0, t, 0.3); glide(w.hideDrip.g, 0, t, 0.3); live(e.hide, false); }
    glide(this.reflG, 0.42 * spare * touch, t, 0.08); glide(this.reflD, clamp(2 * gap / C, 0.002, 0.45), t, 0.12, 0.002); if (touch > 0) glide(this.reflP.pan, e.hide.p._v * 0.9 || 0, t, 0.1, 0.01);

    this.iron(dt, T, t);

    // The slow heart. If the creature shows a pulse (heart, 0..1), the sound lands on it.
    const h = typeof creature.heart === 'number' ? creature.heart : (this.beatT = (this.beatT + dt / 4.6) % 1), hit = 0.2; if (this.beatWas < hit && h >= hit && gap < 95) this.play('heart', this.beast, 0.9 * mix(1, 0.7, this.dwell) * smooth(95, 10, gap)); this.beatWas = h;
    // Room for it: the wind gives way a little to the call, the burst and the heart.
    const called = T - this.calledAt - e.mouth.d / C, roared = T - this.roaredAt - e.mouth.d / C, loud = Math.max(T < this.lastBurst + 4 ? 0.35 : 0, touch * 0.25, 0.62 * smooth(1.2, 3.4, called) * smooth(11.4, 9.4, called), 0.5 * smooth(-0.6, 0.5, roared) * smooth(6.4, 4.6, roared)); glide(this.windBus.gain, WIND * (1 - loud), t, 0.4);
  }
  // Close to the body only one thing at a time may speak, with a rest after it. True: go ahead.
  rested(T) { if (T < this.rest1) return false; this.rest1 = T + 1.8 + 2.2 * this.r() + 2.5 * this.dwell; return true; }

  // ---- iron ----
  // The two nearest harpoons are heard. What drives them is the real chain: how fast its hanging part moves against the ring it hangs
  // from. A groan begins as the chain starts to swing, bends with it, sinks where it turns back; a sudden tug knocks the links.
  iron(dt, T, t) {
    const creature = this.ctx.creature, cam = this.ctx.camera.position, I = creature.iron, ropes = I?.ropes || I?.debug?.ropes, poles = I?.poles || I?.debug?.poles, sp = creature.spine.data, K = this.chains, e = this.em; let n0 = -1, n1 = -1;
    for (let k = 0; k < K.length; k++) {
      const c = K[k], p = poles?.[k]?.eyeW, h = ropes?.chains?.[k]; let v;
      if (p && h) { const j = h.a + Math.min(8, h.n), x = ropes.x[j] - p.x, y = ropes.y[j] - p.y, z = ropes.z[j] - p.z, dx = x - c.ox, dy = y - c.oy, dz = z - c.oz; v = Math.min(Math.sqrt(dx * dx + dy * dy + dz * dz) / dt, 30); c.ox = x; c.oy = y; c.oz = z; c.x = ropes.x[j]; c.y = ropes.y[j]; c.z = ropes.z[j]; }
      else { const i = Math.round(SPOTS[k] * (N - 1)) * 4; c.x = sp[i]; c.y = sp[i + 1] + 45; c.z = sp[i + 2]; v = 4 + 5 * gust(T * 0.33, 50 + k); }
      const u = c.u + (Math.max(v, 0) - c.u) * (1 - Math.exp(-7 * dt)); c.was = c.u; c.tug += (Math.abs(u - c.u) / dt - c.tug) * (1 - Math.exp(-20 * dt)); c.u = u; const x = c.x - cam.x, y = c.y - cam.y, z = c.z - cam.z; c.d = Math.sqrt(x * x + y * y + z * z); if (!(c.d < 1e6)) { c.d = 1e6; c.u = c.tug = c.ox = c.oy = c.oz = 0; } // a chain that has lost its place is not heard
      if (n0 < 0 || c.d < K[n0].d) { n1 = n0; n0 = k; } else if (n1 < 0 || c.d < K[n1].d) n1 = k;
    }
    for (let q = 0; q < 2; q++) {
      const em = q ? e.iron1 : e.iron0, other = q ? e.iron0 : e.iron1; let k = em.k ?? -1; const busy = k >= 0 && T < em.hot;
      if (!busy) { k = other.k === n0 ? n1 : n0; em.k = k; em.idle = true; } const c = K[k], near = smooth(430, 60, c.d); if (near < 0.05) { if (!busy) { em.k = -1; em.idle = true; } else { em.x = c.x; em.y = c.y; em.z = c.z; this.place(em); } continue; }
      em.x = c.x; em.y = c.y; em.z = c.z; this.place(em); const wait = c.d / C;
      if (c.v && (c.v.done || T > c.off)) c.v = null;
      if (c.v) { if (T > c.at) { glide(c.v.g.gain, c.vol * (0.12 + 0.88 * smooth(0.6, 6.5, c.u)), t, 0.14); glide(c.v.src.playbackRate, c.rate * (0.84 + 0.032 * Math.min(c.u, 11)), t, 0.18); } }
      else if (c.u > 2.6 && c.u > c.was && T > c.next && T > this.nextGroan && this.rested(T)) { // starts softly and is then led by the swing
        c.vol = 0.95 * (0.5 + 0.5 * this.r()); c.rate = 0.86 + 0.3 * this.r(); c.next = T + 7 + 6 * this.r() + 7 * this.dwell; this.nextGroan = T + 3.5; c.at = T + 0.35 + wait; c.off = T + 8; em.hot = T + 8.5; c.v = this.play('groan' + (this.r() * COUNT.groan | 0), em.in, c.vol * 0.35, { rate: c.rate * 0.95, fade: 0.25, delay: wait });
        if (c.v) { c.v.g.gain._v = c.vol * 0.35; c.v.src.playbackRate._v = c.rate; }
      }
      if (c.tug > 9 && T > this.nextClank && c.d < 420 && this.rested(T)) { this.nextClank = T + 4 + 5 * this.r() + 5 * this.dwell; em.hot = Math.max(em.hot, T + 4); this.play('clank' + (this.r() * COUNT.clank | 0), em.in, 0.16 + 0.34 * smooth(9, 45, c.tug), { rate: 0.7 + 0.5 * this.r(), delay: wait }); }
    }
  }
}
