// All sound, made in code. Two halves: sounds baked sample by sample before play (bake.js), and live nodes that follow the flight.
// The creature is so large that sound takes seconds to cross to the player: its sources run through real delay lines, so far
// events arrive late and dark, and movement bends their pitch.
import { clamp, mix, smooth, rng } from './dsp.js';
import { RECIPES, COUNT, FIRST } from './bake.js';

const SR = 48000, C = 343, N = 128;           // sample rate, speed of sound, spine samples
const CALL_LEAD = 9.5, BURST_T0 = 0.75;       // the call starts this long before the breach; the burst sample peaks after T0
const IRON = [[0.30, 0.2], [0.40, 0.3], [0.50, -0.2]]; // where harpoons and chains sit on the back, unless creature.ironSpots says otherwise
const WIND = 0.8, ECHO = 0.6, NEAR = 180;                             // levels of all wind and of the echo in the mix; metres from the hide at which its own sounds begin

// Sets a live value without clicks, and only when it has really changed.
const glide = (p, v, t, tau, eps = 0.003) => { if (Math.abs(v - (p._v ?? 1e9)) <= eps * Math.max(Math.abs(v), 0.02)) return; p._v = v; p.setTargetAtTime(v, t, tau); };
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

export class Audio {
  constructor(ctx) {
    this.ctx = ctx; this.ac = null; this.live = false; this.wanted = false; this.dead = typeof AudioBuffer === 'undefined'; this.muted = false; this.paused = false; this.hidden = false; this.buf = {}; this.voices = []; this.resetState();
    if (this.dead) return;
    // The wind needs only the first few sounds, so it can start before the rest have arrived.
    this.baked = new Promise(ok => bake(m => {
      if (!m) return ok(); this.keep(m[0], m[1]); if (this.ready || !FIRST.every(n => this.buf[n])) return;
      this.ready = true; if (this.wanted) this.open(); else if (this.ac) this.makeEcho(this.ac, 80);
    }, () => { this.dead = !this.live; ok(); }));
    if (!ctx.test) this.prepare();
    ctx.events?.addEventListener('splash', e => { if (this.live) this.splash(e.detail?.strength ?? 1); });
    // The loop stops when the page is hidden, so the wind must stop too. Phones may also interrupt sound: any touch brings it back.
    if (typeof document !== 'undefined') { document.addEventListener('visibilitychange', () => { this.hidden = document.hidden; this.breathe(); }); for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, () => { if (this.live && this.ac.state !== 'running') this.breathe(); }, { passive: true }); }
  }
  keep(name, chans) { const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: chans.length, sampleRate: SR }); chans.forEach((c, i) => b.copyToChannel(c, i)); this.buf[name] = b; }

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
  setMuted(on) { this.muted = !!on; this.breathe(); }
  setPaused(on) { this.paused = !!on; this.breathe(); }
  // Fades to where the switches say, and rests the sound card once it is silent.
  breathe(tau = 0.05) {
    if (!this.live) return; const ac = this.ac, stop = this.paused || this.hidden; clearTimeout(this.rest);
    const g = this.out.gain, to = stop || this.muted ? 0 : 1; g.cancelScheduledValues(ac.currentTime); g.setTargetAtTime(to, ac.currentTime, to ? tau : 0.025);
    if (this.offline) return;
    if (stop) this.rest = setTimeout(() => ac.suspend?.().catch(() => {}), 180); else if (ac.state !== 'running' && ac.state !== 'closed') ac.resume?.().catch(() => {});
  }
  resetState() {
    this.r = rng(4711); this.called = -1; this.calledAt = -99; this.noseUp = null; this.lastBurst = this.lastSplash = -99; this.bellowAt = this.moanAt = Infinity; this.wet = 0; this.nextCreak = this.nextGroan = this.nextClank = this.nextTick = 0;
    this.ironNear = false; this.gap = 1e4; this.gapT = 0; this.gapSide = 0; this.gapUp = 0; this.irritate = 0; this.beatT = 0; this.beatWas = 0; this.inCloud = 0; this.punchAt = -9; this.boostWas = false; this.boost = 0; this.speed = 62; this.rollWas = 0; this.flutter = 0; this.dive = 0; this.deck = 0;
  }
  reset() {
    this.resetState(); if (!this.live) return; const t = this.ac.currentTime;
    for (const v of this.voices) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.012); try { v.src.stop(t + 0.12); } catch {} }
    this.voices.length = 0; for (const k in this.em) { const e = this.em[k]; e.idle = true; e.hot = 0; e.g.cancelScheduledValues(t); e.g.setTargetAtTime(0, t, 0.012); e.g._v = 0; } // the delay lines still hold the last flight: shut them until they are needed again
    // Over to the other echo, so nothing from the last flight hangs in the air.
    for (const e of this.echoes) { e.on = !e.on; e.in.gain.setTargetAtTime(e.on ? 1 : 0, t, 0.01); e.out.gain.setTargetAtTime(e.on ? ECHO : 0, t, 0.02); }
  }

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
    this.mix = B('highpass', 21, 0.7, glue); this.windBus = G(WIND, this.mix); this.beast = G(1, this.mix); this.send = G(1); this.send.channelCount = 2; this.send.channelCountMode = 'explicit';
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
    this.em = { mouth: E('mouth', { echo: 0.55, ref: 190, veil: 0.45 }), exit: E('exit', { echo: 0.28, ref: 170 }), entry: E('entry', { echo: 0.4, ref: 200 }), rain: E('rain', { echo: 0.10, ref: 90 }), hide: E('hide', { delay: false, echo: 0.10, ref: 40 }), iron: E('iron', { delay: false, echo: 0.35, ref: 60 }) };
    const e = this.em, pour = (name, src, f, type, em) => { const g = G(0, em.in), b = B(type, f, 0.5, g); src.connect(b); w[name] = { g: g.gain, f: b.frequency }; }, w1 = this.loop('water', 0), w2 = this.loop('water', 4.7), w3 = this.loop('water', 6.1), a2 = this.loop('air', 5.2);
    pour('exitLow', a2, 160, 'lowpass', e.exit); pour('exitWater', w1, 7000, 'lowpass', e.exit); pour('entryLow', a2, 130, 'lowpass', e.entry); pour('entryWater', w2, 4000, 'lowpass', e.entry); pour('rain', w3, 300, 'highpass', e.rain);
    pour('hideAir', a2, 420, 'bandpass', e.hide); pour('hideDrip', w2, 1400, 'highpass', e.hide);
  }
  makeEcho(ac, apart = 0) { this.echoes = [true, false].map(on => { const c = ac.createConvolver(), i = ac.createGain(), o = ac.createGain(); c.normalize = false; const fill = () => { if (ac.sampleRate === SR) c.buffer = this.buf.canyon; }; if (apart) setTimeout(fill, on ? 0 : apart); else fill(); i.gain.value = on ? 1 : 0; o.gain.value = on ? ECHO : 0; i.connect(c); c.connect(o); return { on, in: i, out: o }; }); }
  loop(name, at) { const s = this.ac.createBufferSource(), g = this.ac.createGain(); s.buffer = this.buf[name]; s.loop = true; s.connect(g); s.start(0, at); g.src = s; return g; }

  // ---- one-shots ----
  play(name, to, gain, { rate = 1, bend = 1, delay = 0, offset = 0, fade = 0, dur = 0 } = {}) {
    const b = this.buf[name]; if (!b || !this.live || this.voices.length > 14) return; const t = this.ac.currentTime + 0.005 + delay, src = this.ac.createBufferSource(), g = this.ac.createGain(), len = dur || (b.duration - offset) / (rate * Math.min(1, bend));
    src.buffer = b; src.playbackRate.setValueAtTime(rate, t); if (bend !== 1) src.playbackRate.linearRampToValueAtTime(rate * bend, t + len);
    if (fade) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fade); } else g.gain.setValueAtTime(gain, t);
    if (dur) { g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur); }
    src.connect(g); g.connect(to); src.start(t, offset); if (dur) src.stop(t + dur + 0.02); const v = { src, g }; src.onended = () => { const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); g.disconnect(); }; this.voices.push(v);
  }
  shout(em, name, gain, o) { if (!this.buf[name]) return; em.hot = Math.max(em.hot, this.ctx.time + this.buf[name].duration / (o?.rate || 1) + 6); this.place(em, true); this.play(name, em.in, gain, o); }
  splash(strength = 1) { const t = this.ctx.time; if (t - this.lastSplash < 10) return; this.lastSplash = t; this.at(this.em.entry, 2); this.shout(this.em.entry, 'boom', 3.0 * clamp(strength, 0.3, 1.3)); this.moanAt = t + 13; }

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
    if (!this.live || (!this.offline && this.ac.state !== 'running') || dt <= 0) return;
    this.dt = dt; const T = this.ctx.time, t = this.ac.currentTime;
    try { this.wind(dt, T, t); this.creature(dt, T, t); } catch (e) { if (this.offline) throw e; this.live = false; this.out.gain.setTargetAtTime(0, t, 0.1); console.warn('Sound stopped:', e.message); } // sound must never stop the flight
  }
  wind(dt, T, t) {
    const f = this.ctx.flight, env = this.ctx.env, w = this.w, k = 1 - Math.exp(-dt * 6); this.speed += ((f.speed || 60) - this.speed) * k;
    const v0 = this.speed / 62, v = v0 < 1 ? v0 : 1 + (v0 - 1) * 0.75, v2 = v * v, sink = -(f.vel?.y || 0) / Math.max(f.speed || 60, 1), near = smooth(60, 3, this.gap); this.dive += (clamp(sink * 1.7, 0, 1) - this.dive) * k; this.boost += ((f.boosting ? 1 : 0) - this.boost) * (1 - Math.exp(-dt * (f.boosting ? 5 : 2)));
    // Gusts: slow swells, then buffets on top that grow with speed, load and closeness.
    const swell = 1 + 0.26 * gust(T * 0.31, 0) + 0.16 * gust(T * 0.93, 1), rough = 0.10 + 0.10 * this.dive + 0.16 * near + 0.12 * this.boost + 0.2 * clamp(f.buffet || 0, 0, 1), buffet = 1 + rough * (gust(T * 5.3, 2) + 0.7 * gust(T * 11.7, 3)), a = Math.max(0.1, swell * buffet), d = this.dive, b = this.boost;
    glide(w.rumble.g, (0.52 * v2 + 0.30 * b + 0.16 * near) * a, t, 0.05); glide(w.rumble.f, 75 + 40 * v + 40 * b, t, 0.1);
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
    let best = 0, bd = 1e18, up = -1, down = -1, upA = 0, downA = 0, air = 0, ab = -1, ad = 1e18; const deck = this.deck;
    for (let i = 0, a = 0; i < N; i++, a += 4) {
      const x = sp[a] - cx, y = sp[a + 1] - cy, z = sp[a + 2] - cz, q = x * x + y * y + z * z; if (q < bd) { bd = q; best = i; }
      const h = sp[a + 1] - deck; if (h > 50) { air++; if (q < ad) { ad = q; ab = i; } }
      if (i && (h > 0) !== (sp[a - 3] - deck > 0)) { const vy = sp[V + a + 1], thick = Math.pow(Math.max(0.02, 1 - i / N), 0.6), k = clamp(Math.abs(vy) / 45, 0, 1.4) * thick; if (vy > 2 && k > upA) { upA = k; up = i; } else if (vy < -2 && k > downA) { downA = k; down = i; } }
    }
    const nose = 2, ny = sp[nose * 4 + 1], nvy = sp[V + nose * 4 + 1], nh = ny - deck; if (env.cloudHeight) { const near = up >= 0 ? up : nose, want = clamp(env.cloudHeight(sp[near * 4], sp[near * 4 + 2]) || 0, -120, 120); this.deck += (want - this.deck) * Math.min(1, dt * 1.5); }

    // The call before the breach: it starts with a pressure that is felt more than heard.
    const next = director?.next ?? Infinity; if (next !== this.called && next - T < CALL_LEAD && next - T > 1) { this.called = next; this.calledAt = T; this.at(e.mouth, 1); this.shout(e.mouth, 'call', 0.6); this.moanAt = Infinity; }
    // Bursting out: from the nose really passing through the deck, not from a timer.
    const above = nh > 0; if (this.noseUp === false && above && nvy > 8 && T - this.lastBurst > 12) { this.lastBurst = T; this.at(e.exit, nose); this.shout(e.exit, 'burst', 2.9, { offset: BURST_T0 * 0.6 }); this.bellowAt = T + 4.2; this.wet = 1; this.lastSplash = Math.min(this.lastSplash, T - 8); }
    if (this.noseUp === true && !above && nvy < -8 && T - this.lastBurst < 60) this.splash(1); this.noseUp = above;
    if (T > this.bellowAt) { this.bellowAt = Infinity; this.at(e.mouth, 1); this.shout(e.mouth, 'call', 0.65, { rate: 1.12, offset: 2.9, fade: 0.5 }); }
    if (T > this.moanAt) { this.moanAt = T + 26 + 16 * this.r(); if (next - T > 22) { this.at(e.mouth, 1); this.shout(e.mouth, 'moan', 0.45, { rate: 0.86 + 0.22 * this.r(), bend: 0.94 + 0.1 * this.r() }); } }
    this.wet = Math.max(this.wet * Math.exp(-dt / 16), upA > 0.05 ? 1 : 0);

    // Roar where the body tears up through the cloud, and the pressure building just before; the same going in; water off the arch.
    const build = nvy > 5 && !above ? smooth(-240, -10, nh) * 0.7 : 0, xi = up >= 0 ? up : build ? nose : -1, ex = Math.max(upA, build), en = downA, ra = clamp(air / 34, 0, 1) * this.wet;
    if (xi >= 0) this.at(e.exit, xi); if (down >= 0) this.at(e.entry, down); if (ab >= 0) this.at(e.rain, ab, -45);
    glide(w.exitLow.g, 1.1 * ex * (0.8 + 0.5 * gust(T * 3.7, 30)), t, 0.18); glide(w.exitWater.g, 0.85 * upA * (0.85 + 0.3 * gust(T * 1.9, 31)), t, 0.25);
    glide(w.entryLow.g, 1.0 * en * (0.8 + 0.5 * gust(T * 3.3, 32)), t, 0.22); glide(w.entryWater.g, 0.7 * en, t, 0.3); glide(w.rain.g, 0.7 * ra, t, 0.35);
    const live = (em, on) => { if (on) em.hot = Math.max(em.hot, T + 6); if (T < em.hot && em.x !== undefined) this.place(em); else em.idle = true; }; live(e.exit, ex > 0.01); live(e.entry, en > 0.01); live(e.rain, ra > 0.01); if (T < e.mouth.hot) { this.at(e.mouth, 1); live(e.mouth, false); } else e.mouth.idle = true;

    // Close to the hide. The exact gap is asked for a few times a second and filled in between.
    const dist = Math.sqrt(bd); if (T >= this.gapT) { this.gapT = T + 0.12; this.gapTo = dist < 420 && creature.project ? creature.project(cam.position).distance : dist; } this.gap += (Math.max(this.gapTo, 0) - this.gap) * (1 - Math.exp(-dt * (this.gap > 2000 ? 1e3 : 7)));
    const gap = this.gap, close = smooth(NEAR, 12, gap), touch = smooth(34, 2, gap), a = best * 4, rvx = (f.vel?.x || 0) - sp[V + a], rvy = (f.vel?.y || 0) - sp[V + a + 1], rvz = (f.vel?.z || 0) - sp[V + a + 2], rel = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);
    if (close > 0) {
      // The near wall, not the middle of the body, is what is heard. Relief going by beats the air.
      const m = clamp(gap / Math.max(dist, 1), 0.05, 1); e.hide.x = mix(cx, sp[a], m); e.hide.y = mix(cy, sp[a + 1], m); e.hide.z = mix(cz, sp[a + 2], m); this.irritate += rel * dt / 15;
      live(e.hide, true); const beat = Math.max(0, 0.7 + 0.8 * gust(this.irritate, 40) + 0.4 * gust(this.irritate * 2.7, 41)); glide(w.hideAir.g, 0.85 * close * close * beat * clamp(0.35 + rel / 70, 0, 1.6), t, 0.05); glide(w.hideAir.f, 300 + 260 * clamp(rel / 60, 0, 2) + 260 * touch, t, 0.1, 0.01); glide(w.hideDrip.g, 0.32 * touch * (0.25 + 0.75 * this.wet), t, 0.2);
      if (T > this.nextCreak) { this.nextCreak = T + mix(9, 3.2, close) * (0.5 + this.r()); if (close > 0.08 && sp[a + 1] - deck > -90) this.play('creak' + (this.r() * COUNT.creak | 0), e.hide.in, (0.35 + 0.5 * this.r()) * (0.4 + 0.6 * close), { rate: 0.5 + 0.4 * this.r(), bend: 0.8 + 0.35 * this.r(), delay: gap / C }); }
    } else { glide(w.hideAir.g, 0, t, 0.3); glide(w.hideDrip.g, 0, t, 0.3); live(e.hide, false); }
    glide(this.reflG, 0.75 * touch, t, 0.08); glide(this.reflD, clamp(2 * gap / C, 0.002, 0.45), t, 0.12, 0.002); if (touch > 0) glide(this.reflP.pan, e.hide.p._v * 0.9 || 0, t, 0.1, 0.01);

    // Iron: groans under strain and links that knock, near where the chains lie.
    let id = 1e18; for (const s of creature.ironSpots || IRON) { const i = Math.round(s[0] * (N - 1)) * 4, x = sp[i] - cx, y = sp[i + 1] - cy, z = sp[i + 2] - cz, q = x * x + y * y + z * z; if (q < id) { id = q; this.at(e.iron, i / 4, 50); } }
    const iron = smooth(420, 70, Math.sqrt(id)); if (iron > 0.02) {
      const bend = clamp(0.5 + 0.5 * this.wet, 0, 1); live(e.iron, true); if (!this.ironNear) { this.ironNear = true; this.nextGroan = T + 1 + 4 * this.r(); this.nextClank = T + 0.5 + 5 * this.r(); }
      if (T > this.nextGroan) { this.nextGroan = T + mix(16, 8, iron) * (0.6 + 0.8 * this.r()); this.play('groan' + (this.r() * COUNT.groan | 0), e.iron.in, (0.4 + 0.45 * this.r()) * bend, { rate: 0.72 + 0.4 * this.r(), bend: 0.93 + 0.12 * this.r(), delay: Math.sqrt(id) / C }); }
      if (T > this.nextClank) { this.nextClank = T + mix(11, 3.4, iron) * (0.3 + 1.4 * this.r()); this.play('clank' + (this.r() * COUNT.clank | 0), e.iron.in, (0.15 + 0.4 * this.r() ** 2), { rate: 0.7 + 0.5 * this.r(), delay: Math.sqrt(id) / C }); }
    } else { this.ironNear = false; live(e.iron, false); }

    // The slow heart. If the creature shows a pulse (heart, 0..1), the sound lands on it.
    const h = typeof creature.heart === 'number' ? creature.heart : (this.beatT = (this.beatT + dt / 4.6) % 1), hit = 0.2; if (this.beatWas < hit && h >= hit && gap < 95) this.play('heart', this.beast, 1.5 * smooth(95, 10, gap)); this.beatWas = h;
    // Room for it: the wind gives way a little to the call, the burst and the heart.
    const called = T - this.calledAt - e.mouth.d / C, loud = Math.max(T < this.lastBurst + 5 ? 0.35 : 0, touch * 0.28, 0.42 * smooth(2, 4.5, called) * smooth(11, 8.5, called)); glide(this.windBus.gain, WIND * (1 - loud), t, 0.4);
  }
}
