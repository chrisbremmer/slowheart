// All sound, made in code. Two halves: sounds baked sample by sample before play (bake.js), and live nodes that follow the flight.
// The creature is so large that sound takes seconds to cross to the player: its sources run through real delay lines, so far
// events arrive late and dark, and movement bends their pitch.
import { clamp, mix, smooth, rng } from './dsp.js';
import { recipes, COUNT, FIRST, LIVE } from './bake.js';

const C = 343, N = 128, NOSE = 2, TAIL = 123; // speed of sound, spine samples and which of them are the two ends
const CALL_LEAD = 9.5, BURST_T0 = 0.75;       // the call starts this long before the breach; the burst sample peaks after T0
const CLEAR = 60, STAY = 1.2, FLOOR = -120;   // the head has broken out once it stands this many metres clear; an end has gone in once it has stayed in this long; a gap in the clouds counts as cloud from here down
const AIR = 48000;                            // after d metres of air the treble is 3 dB down at AIR / sqrt(d) hertz. Cool damp air is met by 36000: 900 m take 8 dB off 2 kHz; small speakers get a little more
const LAG = 0.15;                             // the game may run this many seconds ahead of the sound clock before it counts as a jump
const ECHO_LINES = [[0.463, -0.7], [0.829, 0.75], [1.381, -0.3], [1.931, 0.5], [0.613, 0.25], [1.117, -0.55]]; // seconds to each wall and back, and its side
const WIND = 0.8, ECHO = 0.6, NEAR = 180;                             // levels of all wind and of the echo in the mix; metres from the hide at which its own sounds begin

// Sets a live value without clicks, and only when it has really changed. A value that is not a number is ignored: the last good one stays.
const glide = (p, v, t, tau, eps = 0.003) => { if (!Number.isFinite(v) || Math.abs(v - (p._v ?? 1e9)) <= eps * Math.max(Math.abs(v), 0.02)) return; p._v = v; p.setTargetAtTime(v, t, tau); };
// Smooth seeded noise over time, -1..1. The gusts are read from it, so the same flight has the same wind.
const hash = (i, k) => { let h = Math.imul(i ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(k + 1, 0xC2B2AE35); h = Math.imul(h ^ h >>> 13, 0x27D4EB2F); return ((h ^ h >>> 15) >>> 0) / 2147483648 - 1; };
const gust = (t, k) => { const i = Math.floor(t), f = t - i; return mix(hash(i, k), hash(i + 1, k), f * f * (3 - 2 * f)); };

// Runs the recipes in a worker, or in short slices on the main thread where workers are not allowed. At first only what the wind needs; the rest waits
// until the function this gives back is called, so that it never competes with loading.
function bake(quality, got, failed) {
  let left = recipes(quality), worker = null, all = false, resting = null; const first = FIRST(quality);
  const slices = () => {
    worker = null; let g = null; const go = () => {
      try {
        const end = performance.now() + 3; while (performance.now() < end) {
          if (!g) { if (!left.length) return got(null); if (!all && !first.includes(left[0][0])) { resting = go; return; } g = left[0][2](left[0][1]); }
          const r = g.next(); if (r.done) { const [name, rate] = left.shift(); got([name, rate, r.value]); g = null; }
        } setTimeout(go, 4);
      } catch (e) { console.warn('Sound is off:', e.message); failed(); }
    }; go();
  };
  try {
    const w = worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => { if (e.data) left = left.filter(r => r[0] !== e.data[0]); else w.terminate(); got(e.data); };
    w.onerror = e => { e.preventDefault?.(); w.terminate(); slices(); }; w.postMessage({ quality, rest: false });
  } catch { slices(); }
  return () => { if (all) return; all = true; worker?.postMessage({ quality, rest: true }); resting?.(); };
}

// Levels of the great events. When they come is never on a clock: burst, cry, falling water and both splashes are read from the body itself.
const MASS_ORDER = [0, 3, 1, 2, 5, 4, 1, 3];      // big and small in turn
const SPOTS = [0.25, 0.152, 0.335, 0.222, 0.425, 0.30]; // where the harpoons stand along the body, for a creature that does not show its chains
const CALL = 0.95, UNDER = 0.5, ROAR = 1.06, MOAN = 0.47, BURST = 3.9, BOOM = 2.2, FAST = 130; // FAST: metres a second at which the head usually breaks out, and BURST is meant for
// What it sings: units (see UNITS in bake.js) with silences between them. [unit, seconds after the start, loudness, speed].
// A call is over 9.6 s after it began, so that a breath of quiet lies between the last cry and the burst.
const CALLS = [
  [['low', 0.8, 0.85, 1], ['fall', 4.9, 1, 0.94]], [['grunts', 0.8, 0.8, 1], ['rise', 3.7, 0.85, 1], ['cry', 7.1, 1, 1.04]], [['cry', 0.9, 0.8, 0.8], ['growl', 4.6, 0.95, 1], ['cry', 7.6, 0.95, 1.2]], [['growl', 0.9, 1, 0.95], ['ask', 4.2, 0.95, 1], ['ask', 7.3, 1.12, 1.12]],
  [['low', 0.8, 0.9, 1.05], ['cry', 4.6, 1, 0.94], ['grunts', 7.6, 0.75, 1.15]], [['rise', 1.0, 0.85, 1], ['fall', 4.5, 1, 0.9]], [['sigh', 0.8, 0.7, 1], ['rise', 5.9, 1, 0.9]], [['fall', 1.0, 0.95, 1], ['growl', 5.2, 1, 0.88]],
];
const ROARS = [[['roar', 0, 1, 1]], [['bray', 0, 1, 1], ['grunts', 3.4, 0.6, 1.1]], [['cry', 0, 0.85, 1.1], ['roar', 2.7, 1, 1.05]], [['rise', 0, 0.8, 1.15], ['bray', 2.9, 1, 0.92]]];
const MOANS = [[['sigh', 0, 1, 0.95]], [['low', 0, 1.3, 1], ['ask', 3.9, 0.95, 0.9]], [['ask', 0, 0.8, 0.85], ['sigh', 3.6, 0.9, 0.86]], [['sigh', 0, 0.9, 1.05], ['low', 4.2, 0.8, 0.9]]];
const RUNS = [[['rise', 0, 1, 1.15]], [['ask', 0, 1.05, 1.04]], [['cry', 0, 0.95, 1.08]]]; // one more cry as it turns upward out of the deep for its run
// The nth of an endless row in which all of a list come once, in an order of its own, before any returns; never the same twice running.
const pick = (list, n, seed) => { const k = list.length, a = list.map((_, i) => i), turn = g => { const r = rng(seed + g * 7919); for (let i = k - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } }; let last = -1; for (let g = 0; ; g++) { a.sort((x, y) => x - y); turn(g); if (a[0] === last) [a[0], a[1]] = [a[1], a[0]]; if (n < k) return list[a[n]]; n -= k; last = a[k - 1]; } };

export class Audio {
  constructor(ctx) {
    this.chains = Array.from({ length: 6 }, () => ({ u: 0, was: 0, tug: 0, next: 0, d: 1e4, x: 0, y: 0, z: 0, ox: 0, oy: 0, oz: 0, on: false, v: null }));
    this.ctx = ctx; this.ac = null; this.live = false; this.wanted = false; this.dead = typeof AudioBuffer === 'undefined'; this.muted = false; this.paused = false; this.hidden = false; this.still = true; this.clock = 0; this.buf = {}; this.voices = []; this.count = COUNT(ctx.quality); this.low = ctx.quality === 'low'; this.sung = 0; this.song = []; this.mouthful = []; this.crown = [];
    this.seen = { best: 0, near: 1e4, up: -1, down: -1, upA: 0, downA: 0, air: 0, ab: -1, a0: -1, a1: -1, nh: 0, nvy: 0, speed: 0 };
    this.seed = ctx.test ? 9 : Math.random() * 1e6 | 0; // every visit has its own order of calls. Nothing that is drawn or flown depends on it
    this.resetState();
    if (this.dead) return;
    // The wind needs only the first few sounds, so it can start before the rest have arrived. They are made once the first frame has been flown.
    this.done = new Promise(ok => { this.finish = bake(ctx.quality, m => {
      if (!m) return ok(); this.keep(...m); if (this.ready || !FIRST(ctx.quality).every(n => this.buf[n])) return;
      this.ready = true; if (this.wanted) this.open();
    }, () => { this.dead = !this.live; ok(); }); });
    if (!ctx.test) this.prepare();
    // The loop stops when the page is hidden, so the wind must stop too. Phones may also interrupt sound: any touch brings it back.
    const again = () => { if (this.live && this.ac.state !== 'running') this.breathe(); }; ctx.events?.addEventListener('padpress', again);
    if (typeof document !== 'undefined') { document.addEventListener('visibilitychange', () => { this.hidden = document.hidden; this.breathe(); }); for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, again, { passive: true }); }
  }
  keep(name, rate, chans) { const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: chans.length, sampleRate: rate }); chans.forEach((c, i) => b.copyToChannel(c, i)); this.buf[name] = b; }

  get baked() { this.finish?.(); return this.done; } // every sound is there

  // ---- switches ----
  // Opening the sound device can block for a fifth of a second, so it happens while loading. It stays silent until the click.
  prepare() {
    if (this.dead || this.ac) return; const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) { this.dead = true; return; }
    try { try { this.ac = new AC({ sampleRate: LIVE(this.ctx.quality), latencyHint: 'balanced' }); } catch { this.ac = new AC(); } } catch { this.ac = null; this.dead = true; }
  }
  start() { // from the player's first click
    this.finish?.(); this.prepare(); if (this.dead || this.wanted) return this.breathe();
    this.wanted = true; this.ac.resume?.().catch(() => {}); if (this.ready) this.open();
  }
  open() { if (this.live || this.dead) return; try { this.graph(this.ac); this.live = true; this.breathe(0.7); this.ac.onstatechange = () => { if (this.live && (this.ac.state === 'running') === this.resting) this.breathe(); }; } catch (e) { this.dead = true; console.warn('Sound is off:', e.message); } }
  // Sound is wanted but the browser has not let it begin: some do not count a pad button as a gesture.
  get blocked() { return this.live && !this.offline && !this.muted && !this.paused && !this.hidden && this.ac.state !== 'running'; }
  get resting() { return this.paused || this.hidden || this.muted; }
  setMuted(on) { this.muted = !!on; this.breathe(); }
  setPaused(on) { this.paused = !!on; this.breathe(); }
  // Fades to where the switches say, and rests the sound card once it is silent. Resting takes the card a moment: should sound be wanted again in the
  // meantime, the change of state that follows brings us back here.
  breathe(tau = 0.05) {
    if (!this.live) return; const ac = this.ac, stop = this.resting; clearTimeout(this.rest);
    const g = this.out.gain, to = stop || this.still ? 0 : 1; g.cancelScheduledValues(ac.currentTime); g.setTargetAtTime(to, ac.currentTime, to ? tau : 0.025);
    if (this.offline) return;
    if (stop) this.rest = setTimeout(() => ac.suspend?.().catch(() => {}), 180); else if (ac.state !== 'running' && ac.state !== 'closed') ac.resume?.().catch(() => {});
  }
  resetState() {
    this.r = rng(4711 + this.seed); this.sung += this.breaches || 0; this.breaches = 0; this.high = [false, false]; this.called = -1; this.calledAt = this.roaredAt = -99; this.noseUp = null; this.lastBurst = this.lastSplash = -99; this.lastSlam = [1, 1]; this.slamAt = NOSE; this.force = 1; this.moanAt = this.outAt = this.inAt = this.dripAt = this.comes = Infinity; this.sinks = [Infinity, Infinity]; this.fell = [0, 0]; this.sankAt = [-99, -99]; this.ran = -1; this.rush = 0; this.masses = 0; this.moans = 0; this.wet = 0;
    this.song.length = this.mouthful.length = this.crown.length = 0; this.singFrom = Infinity; this.singTo = -1; this.singLoud = 0; this.cried = true; this.left = 0; this.nvyWas = null; this.nva = 0; this.rest1 = 0; this.nextCreak = this.nextGroan = this.nextClank = this.nextTick = 0;
    this.gap = 1e4; this.gapT = 0; this.gapSide = 0; this.gapUp = 0; this.dwell = 0; this.irritate = 0; this.beatT = 0; this.beatWas = 0; this.inCloud = 0; this.punchAt = -9; this.boostWas = false; this.boost = 0; this.speed = 62; this.rollWas = 0; this.flutter = 0; this.dive = 0; this.deck = 0; this.a0 = this.a1 = 0;
    this.ahead = 1; for (const c of this.chains) { c.u = c.was = c.tug = 0; c.next = 0; c.on = false; }
  }
  reset() {
    this.resetState(); if (!this.live) return; this.hush(); const t = this.ac.currentTime;
    for (const k in this.em) { const e = this.em[k]; e.idle = true; e.hot = 0; e.g.cancelScheduledValues(t); e.g.setTargetAtTime(0, t, 0.012); e.g._v = 0; } // the delay lines still hold the last flight: shut them until they are needed again
    // A new echo, so nothing from the last flight hangs in the air.
    this.dropEcho(this.echo); this.echo = this.makeEcho(this.ac);
  }

  // ---- jumps ----
  // A jump to a moment replays thousands of steps while no time passes for the ear. Then nothing is played and no node is touched:
  // track() only remembers what happened when. Once the game keeps pace again, sound returns in the middle of whatever is going on.
  hush() { this.still = true; const t = this.ac.currentTime; for (const v of this.voices) this.end(v, t); this.voices.length = this.song.length = this.mouthful.length = 0; this.singTo = -1; for (const c of this.chains) c.v = null; const g = this.out.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.015); }
  wake(T) {
    this.still = false; this.breathe(0.12); for (const k in this.em) this.em[k].idle = true; this.em.iron0.k = this.em.iron1.k = -1; const e = this.em, S = this.ctx.creature.spine?.data; this.gapT = 0; this.speed = this.ctx.flight.speed || 62; this.boostWas = !!this.ctx.flight.boosting; if (!S) return;
    if (this.calledAt > this.lastBurst) this.call(T); else { this.say(e.exit, NOSE, 'burst', BURST * this.force, { offset: BURST_T0 * 0.6, once: true }, T - this.lastBurst); if (this.roaredAt > this.lastBurst) this.roar(); }
    this.say(e.entry, this.slamAt, 'boom', this.lastSlam[0], { rate: this.lastSlam[1], once: true }, T - this.lastSplash);
    if (this.moanAt < T) this.moanAt = T + 6; for (const k of ['nextCreak', 'nextGroan', 'nextClank', 'nextTick']) this[k] = T + 1; this.rest1 = T + 0.8;
  }
  end(v, t) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.012); v.src.stop(t + 0.12); } catch {} }

  // ---- the live graph ----
  graph(ac) {
    const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.gain._v = v; if (to) g.connect(to); return g; };
    const B = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
    const P = to => { const p = ac.createStereoPanner(); p.connect(to); return p; };
    const few = this.low; this.top = 0.47 * ac.sampleRate; // few: fewer wires, shared noise, half the nodes. top: no filter may be set higher
    // Out: mix, gentle glue that lets the creature push the wind down, limiter, a rounded ceiling, then the fade switch.
    this.out = G(0, ac.destination); const ceil = ac.createWaveShaper(), n = 4097, cur = new Float32Array(n), knee = 0.70, top = 0.90;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 2, a = Math.abs(x); cur[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee))); } ceil.curve = cur; ceil.connect(this.out);
    const half = G(0.5, ceil), lim = ac.createDynamicsCompressor(); lim.threshold.value = -7; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.16; lim.connect(half);
    const glue = ac.createDynamicsCompressor(); glue.threshold.value = -15; glue.knee.value = 10; glue.ratio.value = 2; glue.attack.value = 0.03; glue.release.value = 0.45; const trim = G(0.36, lim); glue.connect(trim); // both compressors add make-up gain of their own (about 8 dB); trim takes it back out
    this.mix = B('highpass', 21, 0.7, glue); this.windBus = G(WIND, this.mix); this.beast = G(1, this.mix); this.send = B('highpass', 150, 0.6); this.send.channelCount = 2; this.send.channelCountMode = 'explicit';
    this.echo = this.makeEcho(ac);

    // Wind. One long stereo noise feeds every band.
    const air = this.loop('air', 0), w = this.w = {}; this.windLow = B('lowpass', Math.min(18000, this.top), 0.5, this.windBus); this.windPan = P(this.windLow);
    const band = (name, type, f, q, to = this.windPan) => { const g = G(0, to), b = B(type, f, q, g); air.connect(b); w[name] = { f: b.frequency, g: g.gain, node: b }; b.frequency._v = f; return b; };
    band('rumble', 'lowpass', 110, 0.8); band('body', 'bandpass', 270, 0.42); band('rush', 'bandpass', 1300, 0.55); band('hiss', 'highpass', 4200, 0.5, this.windLow);
    // Rigging: thin wires shed eddies at a pitch set by the airspeed; the same wires hum low when they are loaded.
    const rig = G(1, this.windLow); this.wires = [[9.6, 34, -0.55], [13.7, 40, 0.5], [21.5, 46, 0.1]].slice(0, few ? 1 : 3).map(([k, q, pan], i) => { const p = P(rig); p.pan.value = pan; const g = G(0, p), b = B('bandpass', k * 62, q, g); air.connect(b); return { k, i, f: b.frequency, g: g.gain }; });
    this.hums = [[92, 30, -0.3], [139, 38, 0.3], [277, 44, 0]].slice(0, few ? 1 : 3).map(([f, q, pan], i) => { const p = P(rig); p.pan.value = pan; const g = G(0, p), b = B('bandpass', f, q, g); air.connect(b); return { base: f, i, f: b.frequency, g: g.gain }; });
    // Canvas in turns.
    const fl = this.loop('flap', 0); this.flapRate = fl.src.playbackRate; const fg = G(0, this.windPan); fl.connect(fg); w.flap = { g: fg.gain };
    // Wind thrown back by a wall of hide close by: a short late copy that sweeps as the gap closes.
    const refl = ac.createDelay(0.5); refl.delayTime.value = 0.2; const rf = B('lowpass', 2600, 0.6, refl); w.rush.node.connect(rf); w.body.node.connect(rf); this.reflD = refl.delayTime; this.reflP = P(this.windBus); const rg = G(0, this.reflP); refl.connect(rg); this.reflG = rg.gain;
    // Cloud: a wet, close rush, brighter at its edge than inside.
    const cg = this.cloudG = G(0, this.windBus), cb = B('bandpass', 2400, 0.45, cg), cl = B('bandpass', 420, 0.6, cg), wet = this.loop('water', few ? 0 : 3.3); air.connect(cb); air.connect(cl); this.cloudF = cb.frequency; const ws = G(0, B('highpass', 2500, 0.5, this.windBus)); wet.connect(ws); this.cloudWet = ws.gain;

    // The creature. Each emitter is a place: delay by distance, air that swallows treble, left and right, echo.
    // Always the same number of channels: if that changed while sound was still inside the delay line, it would click.
    const E = (name, { delay = true, echo = 0.3, ref = 130, veil = 0.2, wide = 2 } = {}) => { const o = { name, ref, idle: true, hot: 0, d: 500, echo, veil }; const two = n => { n.channelCount = wide; n.channelCountMode = 'explicit'; return n; }; let x = o.in = two(G(1)); if (delay) { const d = two(ac.createDelay(6)); d.delayTime.value = 1; o.delay = d.delayTime; x.connect(d); x = d; } const lp = two(B('lowpass', 8000, 0.5)), g = two(G(0)), p = P(this.beast), s = two(G(echo, this.send)); x.connect(lp); lp.connect(g); g.connect(p); g.connect(s); o.mid = lp; o.f = lp.frequency; o.g = g.gain; o.p = p.pan; o.s = s.gain; return o; };
    this.em = { mouth: E('mouth', { echo: 0.5, ref: 500, veil: 0.85, wide: 1 }), exit: E('exit', { echo: 0.28, ref: 400 }), entry: E('entry', { echo: 0.4, ref: 520 }), rain: E('rain', { echo: 0.10, ref: 90 }), hide: E('hide', { delay: false, echo: 0.10, ref: 40 }), iron0: E('iron0', { delay: false, echo: 0.35, ref: 60, wide: 1 }), iron1: E('iron1', { delay: false, echo: 0.35, ref: 60, wide: 1 }) };
    const e = this.em, pour = (name, src, f, type, em) => { const g = G(0, em.in), b = B(type, f, 0.5, g); src.connect(b); w[name] = { g: g.gain, f: b.frequency }; }, w1 = few ? wet : this.loop('water', 0), w2 = few ? wet : this.loop('water', 2.1), w3 = few ? wet : this.loop('water', 4.4), a2 = few ? air : this.loop('air', 5.2);
    pour('exitLow', a2, 160, 'lowpass', e.exit); pour('exitWater', w1, 7000, 'lowpass', e.exit); pour('entryLow', a2, 130, 'lowpass', e.entry); pour('entryWater', w2, 4000, 'lowpass', e.entry); pour('rain', w3, 300, 'highpass', e.rain);
    pour('hideAir', a2, 420, 'bandpass', e.hide); pour('hideDrip', w2, 1400, 'highpass', e.hide);
  }
  // Walls of cloud kilometres apart: each sound is smeared a little, then goes round between a few long delays that lose treble at every turn,
  // coming back later, softer and darker for about six seconds. A fifth of the cost of one long convolution. Low quality leaves out the smear.
  makeEcho(ac) {
    const G = v => { const g = ac.createGain(); g.gain.value = v; return g; }, low = this.low, all = [], own = n => { all.push(n); return n; }, i = own(G(1)), o = own(G(ECHO)), split = own(ac.createChannelSplitter(2)), sum = own(G(1)), L = low ? ECHO_LINES.slice(0, 4) : ECHO_LINES, back = own(G(-2 / L.length)); let from = i;
    if (!low) { const c = own(ac.createConvolver()); c.normalize = false; if (ac.sampleRate === this.buf.smear.sampleRate) { c.buffer = this.buf.smear; i.connect(c); from = c; } } from.connect(split); sum.connect(back);
    L.forEach(([at, pan], k) => {
      const d = own(ac.createDelay(2.5)), l = own(ac.createBiquadFilter()), h = own(ac.createBiquadFilter()), g = own(G(Math.pow(10, -3 * at / 6.5))), p = own(ac.createStereoPanner()); d.delayTime.value = at; l.type = 'lowpass'; l.frequency.value = 2300 - 450 * at; l.Q.value = -4; h.type = 'highpass'; h.frequency.value = 90; h.Q.value = -4; p.pan.value = pan;
      split.connect(d, k & 1); back.connect(d); d.connect(l); l.connect(h); h.connect(g); g.connect(sum); g.connect(d); g.connect(p); p.connect(o); // each line hears itself and, turned round, the sum of all: energy moves between the walls and none is made
    });
    this.send.connect(i); o.connect(this.mix); return { in: i, out: o, all };
  }
  dropEcho(e) { const t = this.ac.currentTime; e.out.gain.setTargetAtTime(0, t, 0.02); this.send.disconnect(e.in); setTimeout(() => { for (const n of e.all) n.disconnect(); }, 400); }
  loop(name, at) { const s = this.ac.createBufferSource(), g = this.ac.createGain(); s.buffer = this.buf[name]; s.loop = true; s.connect(g); s.start(0, at); g.src = s; return g; }

  // ---- one-shots ----
  // A sound that cannot be started is left out; it must never stop the others. Voices end by themselves: no stop() is ever queued on them here.
  play(name, to, gain, { rate = 1, bend = 1, delay = 0, offset = 0, fade = 0, dur = 0 } = {}) {
    const b = this.buf[name]; if (!b || !this.live || this.still || this.voices.length > 22) return null; const t = this.ac.currentTime + 0.005 + delay, src = this.ac.createBufferSource(), g = this.ac.createGain(), len = dur || (b.duration - offset) / (rate * Math.min(1, bend)); if (!(len > 0)) return null;
    src.buffer = b; src.playbackRate.setValueAtTime(rate, t); if (bend !== 1) src.playbackRate.linearRampToValueAtTime(rate * bend, t + len);
    if (fade) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fade); } else g.gain.setValueAtTime(gain, t);
    if (dur) { g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur); }
    src.connect(g); g.connect(to); const v = { src, g, extra: null, done: false };
    try { if (dur) src.start(t, offset, (dur + 0.05) * rate * Math.max(1, bend)); else src.start(t, offset); } catch { g.disconnect(); return null; }
    src.onended = () => { v.done = true; const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); g.disconnect(); v.extra?.disconnect(); }; this.voices.push(v); return v;
  }
  shout(em, name, gain, o, to = em.in) { if (!this.buf[name]) return null; em.hot = Math.max(em.hot, this.ctx.time + (o?.delay || 0) + this.buf[name].duration / (o?.rate || 1) + 6); this.place(em); return this.play(name, to, gain, o); }
  // One sound at one point in the world, with its own side, distance and delay. For things that happen once and are over.
  drop(name, x, y, z, gain, rate, ref = 170) {
    const c = this.ctx.camera, q = c.quaternion; x -= c.position.x; y -= c.position.y; z -= c.position.z; const d = Math.max(Math.sqrt(x * x + y * y + z * z), 1), side = (x * (1 - 2 * (q.y * q.y + q.z * q.z)) + y * 2 * (q.x * q.y + q.w * q.z) + z * 2 * (q.x * q.z - q.w * q.y)) / d;
    const p = this.ac.createStereoPanner(), lp = this.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = Math.min(this.top, AIR / Math.sqrt(d)); p.pan.value = clamp(side, -0.9, 0.9); lp.connect(p); p.connect(this.beast); const s = this.ac.createGain(); s.gain.value = 0.22; p.connect(s); s.connect(this.send);
    const v = this.play(name, lp, Math.min(0.9, 1.15 * gain * ref / (ref + Math.max(0, d - ref * 0.4))) * mix(0.6, 1, smooth(0, 400, d)), { rate, delay: Math.min(d / C, 5) }); if (v) v.extra = { disconnect() { p.disconnect(); s.disconnect(); lp.disconnect(); } }; else { p.disconnect(); s.disconnect(); } return v;
  }
  // One sound of a great event at spine sample i. since: how long ago it began; more than a frame only after a jump, and then it comes in as far on as the ear
  // would have it. once: it happens at one spot at one instant (the burst, a slam), so its way through the air is fixed there and then; anything that lasts
  // goes through the delay line and moves with the body.
  say(em, i, name, gain, { offset = 0, once = false, ...o } = {}, since = 0) {
    const b = this.buf[name]; if (!b || since > b.duration / (o.rate || 1) + 6) return null; this.at(em, i); if (!once && since < 0.06) return this.shout(em, name, gain, { ...o, offset });
    const c = this.ctx.camera.position, heard = since - Math.hypot(em.x - c.x, em.y - c.y, em.z - c.z) / C, on = offset + Math.max(heard, 0) * (o.rate || 1);
    return on > b.duration - 0.5 ? null : this.shout(em, name, gain, { ...o, offset: on, delay: Math.max(-heard, 0), fade: heard > 0.06 ? 0.3 : 0 }, em.mid);
  }
  // A phrase that begins at a time `at`: its units wait in this.song until each is due. No two times alike: speed and pauses shift a little with the
  // number of the breach. What would not be over by `until` is left out.
  phrase(units, gain, n, at, until = Infinity) {
    this.song.length = 0; this.singLoud = gain;
    units.forEach(([name, after, loud, rate], k) => { const r = rate * (1 + 0.05 * hash(n, this.seed + k)), start = at + after * (1 + 0.04 * hash(n, this.seed + 20 + k)), b = this.buf[name]; if (b && start + b.duration / r < until) this.song.push({ at: start, name, gain: gain * loud, rate: r }); });
  }
  sing(T) {
    while (this.song.length && T >= this.song[0].at) { const u = this.song.shift(), v = this.say(this.em.mouth, 1, u.name, u.gain, { rate: u.rate }, T - u.at); if (!v) continue; this.mouthful.push(v); const on = T + this.em.mouth.d / C; if (this.singTo < T) this.singFrom = on; this.singTo = on + this.buf[u.name].duration / u.rate; }
  }
  // The head breaks out: nothing more is sung, and what still sounds dies away.
  breakOff() { this.song.length = 0; const t = this.ac.currentTime; for (const v of this.mouthful) if (!v.done) { const g = v.g.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.12); } this.mouthful.length = 0; }
  get turn() { return this.sung + Math.max(this.breaches - 1, 0); } // goes on after a restart, so the next flight begins with another call
  call(T) { const n = this.turn; this.mouthful.length = 0; const v = this.say(this.em.mouth, 1, 'under', UNDER, { rate: 1 + 0.03 * hash(n, 91) }, T - this.calledAt); if (v) this.mouthful.push(v); this.phrase(pick(CALLS, n, this.seed), CALL, n, this.calledAt); }
  roar() { this.phrase(pick(ROARS, this.turn, this.seed + 1), ROAR, this.turn + 300, this.roaredAt, this.roaredAt + this.left - 0.3); }
  // One end of the body goes in: first the head, some ten seconds later the tail. How hard comes from how fast it falls. Right beside the ear the slam is held back.
  // since: how long ago it went through the tops. strength 0: it slid in too slowly for a slam, and nothing is heard.
  splash(part, strength, since = 0) {
    const tail = part === 'tail', t = this.ctx.time - since, i = tail ? TAIL : NOSE, d = this.ctx.creature.spine.data;
    this.cried = true; this.inAt = tail ? Infinity : 30; if (tail) { this.moanAt = t + 9; this.outAt = this.dripAt = Infinity; } if (!strength) return; this.lastSplash = t; this.slamAt = i;
    this.crown.length = 0; for (let j = 0, at = t + 1.1 + 1.2 * strength; j < (tail ? 4 : 3); j++, at += 0.65 + 0.6 * this.r()) this.crown.push(at); // what is thrown up comes back down
    this.lastSlam = [BOOM * strength * this.spare(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], 0.42, 1000), tail ? 1.22 : 1]; if (!this.still) this.say(this.em.entry, i, 'boom', this.lastSlam[0], { rate: this.lastSlam[1], once: true }, since);
  }
  // How much of its strength a slam keeps so close to the ear: least at the body, all of it from `far` metres on.
  spare(x, y, z, least, far) { const c = this.ctx.camera.position; return mix(least, 1, smooth(0, far, Math.hypot(x - c.x, y - c.y, z - c.z))); }
  far(i) { const d = this.ctx.creature.spine.data, c = this.ctx.camera.position, a = i * 4; return Math.hypot(d[a] - c.x, d[a + 1] - c.y, d[a + 2] - c.z); } // metres to spine sample i

  // ---- where things are ----
  at(em, i, dy = 0) { const d = this.ctx.creature.spine.data, a = i * 4; em.x = d[a]; em.y = d[a + 1] + dy; em.z = d[a + 2]; }
  // Distance, side and air for one emitter. Delay follows distance at a limited rate, so a new nearest point never squeals.
  place(em) {
    const cam = this.ctx.camera, q = cam.quaternion, t = this.ac.currentTime, x = em.x - cam.position.x, y = em.y - cam.position.y, z = em.z - cam.position.z, dist = Math.max(Math.sqrt(x * x + y * y + z * z), 1);
    const rx = 1 - 2 * (q.y * q.y + q.z * q.z), ry = 2 * (q.x * q.y + q.w * q.z), rz = 2 * (q.x * q.z - q.w * q.y), bx = 2 * (q.x * q.z + q.w * q.y), by = 2 * (q.y * q.z - q.w * q.x), bz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const side = (x * rx + y * ry + z * rz) / dist, back = (x * bx + y * by + z * bz) / dist, snap = em.idle, step = 90 * this.dt; em.idle = false;
    em.d = snap ? dist : em.d + clamp(dist - em.d, -step, step);
    // Cloud swallows treble too: what is still under the deck is dull.
    const f = Math.min(this.top, AIR / Math.sqrt(em.d)) * mix(1, 0.62, smooth(-0.2, 1, back)) * mix(em.veil, 1, smooth(-130, 0, em.y - this.deck)), g = em.ref / (em.ref + Math.max(0, em.d - em.ref * 0.4)), p = clamp(side * 0.9, -0.85, 0.85) * smooth(0, em.ref * 0.7, dist), s = em.echo * mix(1, 1.8, smooth(100, 1100, em.d));
    if (snap) { for (const [k, v] of [[em.f, f], [em.g, g], [em.p, p], [em.s, s], [em.delay, Math.min(em.d / C, 5.9)]]) if (k) { k.cancelScheduledValues(t); k.setTargetAtTime(v, t, 0.004); k._v = v; } }
    else { glide(em.f, f, t, 0.08, 0.01); glide(em.g, g, t, 0.08); glide(em.p, p, t, 0.10, 0.004); glide(em.s, s, t, 0.1, 0.01); if (em.delay) glide(em.delay, Math.min(em.d / C, 5.9), t, 0.10, 0.0001); }
  }

  // ---- once per frame ----
  update(dt) {
    this.finish?.(); if (!this.live || !(dt > 0)) return; const T = this.ctx.time, t = this.ac.currentTime, real = t - this.clock; this.clock = t; this.dt = dt;
    if (real > 0) this.ahead *= Math.exp(-6 * real); this.ahead = clamp(this.ahead + dt - real, 0, 0.5);
    try {
      if (this.ahead > LAG || this.muted || this.paused || (!this.offline && this.ac.state !== 'running')) { if (!this.still) this.hush(); this.track(dt, T); return; }
      if (this.still) this.wake(T); this.wind(dt, T, t); this.creature(dt, T, t);
    } catch (e) { if (this.offline) throw e; this.live = false; this.out.gain.setTargetAtTime(0, t, 0.1); console.warn('Sound stopped:', e.message); } // sound must never stop the flight
  }
  // What is worth remembering, whether or not anything is heard. Answers true for the frame in which it happened.
  sawCall(T) { const next = this.ctx.director?.next ?? Infinity; if (next === this.called || next - T >= CALL_LEAD || next - T <= 1) return false; this.called = next; this.calledAt = T; this.breaches++; this.moanAt = Infinity; this.cried = true; return true; }
  // An end goes back in: it has stood well clear of the clouds and now falls through their tops, the head before the tail, each once in a leap. Seen on the
  // body itself: the director's `splash` also takes the top of a high tower of cloud for the deck, and would let the slam sound in mid-air. The real sky is
  // rough: an end may clip the top of a tower and come out into clear air again, or fall into a gap. So the slam waits until the end has stayed in for
  // STAY seconds. Its sound needs longer than that to arrive, and the wait is taken off the way: it is heard as if it had begun when the end went through.
  sawEnds(T) {
    const d = this.ctx.creature.spine.data, env = this.ctx.env; if (!env.cloudHeight) return;
    for (let k = 0; k < 2; k++) {
      const i = (k ? TAIL : NOSE) * 4, y = d[i + 1], top = clamp(env.cloudHeight(d[i], d[i + 2]) || 0, FLOOR, 140), fall = -d[N * 12 + i + 1];
      if (y > Math.max(top, 0) + 40) { if (T - this.sankAt[k] > 12) this.high[k] = true; this.sinks[k] = Infinity; continue; }
      if (!this.high[k] || (k && this.high[0])) continue; if (y > top + 25) { this.sinks[k] = Infinity; continue; } // out in clear air again: it only clipped a tower
      if (this.sinks[k] === Infinity) { if (y > top || fall <= 0) continue; this.sinks[k] = T; this.fell[k] = fall; }
      const since = T - this.sinks[k]; if (this.fell[k] < 15) this.fell[k] = Math.max(this.fell[k], fall); if (since < Math.min(STAY, this.far(k ? TAIL : NOSE) / C - 0.1)) continue;
      this.high[k] = false; this.sinks[k] = Infinity; this.sankAt[k] = T - since; this.splash(k ? 'tail' : 'head', this.fell[k] < 15 ? 0 : (k ? 0.6 : 1) * clamp(this.fell[k] / 85, 0.5, 1.25), since);
    }
  }
  // From the nose really passing through the deck in full rush, not from a timer. Gathering itself, it may show its nose slowly in a hollow of the clouds, or
  // hump out fast and sink back when the player turns away: that is not the breach, and the breach that then starts from there is not missed. So the burst
  // waits until the head stands CLEAR metres out and still climbs. As with the slams, the wait is taken off the seconds the sound needs to arrive.
  sawBurst(T, s) {
    const was = this.noseUp, out = this.noseUp = s.nh > 0 && (was || s.nvy > 20); if (!out) { this.comes = Infinity; return false; }
    if (was === false && T - this.lastBurst > 12 && T >= this.called - 3) { this.comes = T; this.rush = s.speed; }
    if (!(this.comes <= T) || s.nvy <= 20 || (s.nh < CLEAR && T - this.comes < this.far(NOSE) / C - 0.1)) return false;
    const at = this.lastBurst = Math.max(this.comes, T - 1.5); this.comes = Infinity; this.force = clamp(this.rush / FAST, 0.6, 1.2); this.cried = false; this.outAt = 22; this.inAt = Infinity; this.crown.length = 0; this.dripAt = at + 9; this.masses = 0; this.wet = 1; this.moanAt = at + 55; return true;
  }
  // Late for its leap it dives for a run-up. As it turns upward out of the deep, well after its call, it cries once more: that cry and the burst belong together.
  sawRun(T, s) {
    if (this.ran === this.called || this.calledAt <= this.lastBurst || T < this.called - 1 || s.nvy < 40 || s.nh > -150) return false;
    this.ran = this.called; return !this.song.length && T > this.singTo - (this.em?.mouth.d ?? 0) / C + 0.6;
  }
  // Past its highest point, the head still well up in the open, it cries again. `left`: seconds until the head goes in, as it is falling now.
  sawCry(T, s) {
    if (this.cried || s.nvy > -9 || s.nh < 60) return false; this.cried = true;
    const a = clamp(-this.nva, 4, 20); this.left = (s.nvy + Math.sqrt(s.nvy * s.nvy + 2 * a * s.nh)) / a; this.roaredAt = T; return true;
  }
  // Falling water, too, goes by what the body does: a mass for every hundred metres or so that have come up through the deck, one for every two hundred
  // that go back in, a crown after each end, and now and then a late one from what still hangs in the air.
  shed(T, s) {
    if (s.up >= this.outAt) { this.outAt = s.up + (s.up < 80 ? 7 + 5 * this.r() : 13 + 9 * this.r()); const i = Math.max(NOSE, s.up - 4 - 22 * this.r() | 0); this.mass(i, 3.1 * Math.sqrt(1 - i / N)); }
    if (s.down >= this.inAt) { this.inAt = s.down + 14 + 8 * this.r(); this.mass(-1, 1.8); }
    while (this.crown.length && T >= this.crown[0]) { this.crown.shift(); this.mass(-1, 1.5 + 0.7 * Math.min(this.lastSlam[0] / BOOM, 1)); }
    if (T > this.dripAt) { this.dripAt = T + 3.5 + 4 * this.r(); if (s.up < 0 && s.a0 >= 0) this.mass(Math.min(s.a0 + ((s.a1 - s.a0) * this.r() | 0), N - 1), 1); }
  }
  // i: the place on the body it comes off, or -1 for the hole where the body goes in.
  mass(i, gain) {
    if (this.still) return; const n = this.masses++, d = this.ctx.creature.spine.data, a = i * 4, e = this.em.entry, name = 'mass' + MASS_ORDER[n & 7] % this.count.mass, q = this.r();
    if (i >= 0) this.drop(name, d[a], d[a + 1] - 45, d[a + 2], gain, 0.84 + 0.3 * q); else if (e.x !== undefined) this.drop(name, e.x + 160 * (q - 0.5), e.y, e.z + 160 * (this.r() - 0.5), gain * this.spare(e.x, e.y, e.z, 0.45, 700), 0.72 + 0.2 * q);
  }
  // For each frame of a jump, in place of update(): makes no sound, but the burst, the cry and the falling water keep their times.
  follow(dt) { if (!this.dead) this.track(dt, this.ctx.time); }
  track(dt, T) { if (!this.ctx.creature.spine?.data) return; const s = this.scan(dt); this.sawCall(T); this.sawRun(T, s); this.sawBurst(T, s); this.sawCry(T, s); this.sawEnds(T); this.shed(T, s); this.wet = s.upA > 0.05 ? 1 : this.wet * Math.exp(-dt / 16); this.beatWas = this.ctx.creature.heart ?? 0; }
  // One pass over the body: its nearest point, where it goes up and down through the deck and how hard, how much of it hangs in the air, and its nose.
  scan(dt) {
    const s = this.seen, sp = this.ctx.creature.spine.data, c = this.ctx.camera.position, V = N * 12, env = this.ctx.env, deck = this.deck; let bd = 1e18, ad = 1e18; s.best = 0; s.up = s.down = s.ab = s.a0 = s.a1 = -1; s.upA = s.downA = s.air = 0;
    for (let i = 0, a = 0; i < N; i++, a += 4) {
      const x = sp[a] - c.x, y = sp[a + 1] - c.y, z = sp[a + 2] - c.z, q = x * x + y * y + z * z, h = sp[a + 1] - deck; if (q < bd) { bd = q; s.best = i; }
      if (h > 50) { s.air++; if (s.a0 < 0) s.a0 = i; s.a1 = i; if (q < ad) { ad = q; s.ab = i; } }
      if (i && (h > 0) !== (sp[a - 3] - deck > 0)) { const vy = sp[V + a + 1], k = clamp(Math.abs(vy) / 45, 0, 1.4) * Math.pow(Math.max(0.02, 1 - i / N), 0.6); if (vy > 2 && k > s.upA) { s.upA = k; s.up = i; } else if (vy < -2 && k > s.downA) { s.downA = k; s.down = i; } }
    }
    const n = NOSE * 4, v = V + n; s.near = Math.sqrt(bd); s.nvy = sp[v + 1]; s.speed = Math.sqrt(sp[v] * sp[v] + s.nvy * s.nvy + sp[v + 2] * sp[v + 2]); if (dt > 0) { if (this.nvyWas !== null) this.nva += ((s.nvy - this.nvyWas) / dt - this.nva) * Math.min(1, dt * 4); this.nvyWas = s.nvy; }
    // The deck where it matters: over the nose until that is out, then where the body comes up.
    if (env.cloudHeight) { const a = (s.up >= 0 && this.outAt < Infinity ? s.up : NOSE) * 4; this.deck += (clamp(env.cloudHeight(sp[a], sp[a + 2]) || 0, -120, 120) - this.deck) * Math.min(1, dt * 1.5); }
    s.nh = sp[n + 1] - this.deck; return s;
  }
  wind(dt, T, t) {
    const f = this.ctx.flight, env = this.ctx.env, w = this.w, k = 1 - Math.exp(-dt * 6); this.speed += ((f.speed || 60) - this.speed) * k;
    const e0 = mix(this.speed, this.rel ?? this.speed, 0.55 * smooth(70, 12, this.gap)) / 62, v0 = Math.min(e0, 2.6), // beside the body the air is dragged along with the hide: a lee
      v = v0 < 1 ? v0 : 1 + 0.76 * (1 - Math.exp((1 - v0) / 0.86)), // steep around cruising speed, then the ear is spared
      v2 = v * v, sink = -(f.vel?.y || 0) / Math.max(f.speed || 60, 1), near = smooth(60, 3, this.gap) * mix(1, 0.4, this.dwell); this.dive += (clamp(sink * 1.7, 0, 1) - this.dive) * k; this.boost += ((f.boosting ? 1 : 0) - this.boost) * (1 - Math.exp(-dt * (f.boosting ? 5 : 2)));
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
    if (load > 0.35 && T > 1.5 && T > this.nextTick) { this.nextTick = T + 0.5 + 1.5 * this.r(); this.play('creak' + (this.r() * this.count.creak | 0), this.windBus, 0.05 + 0.06 * load, { rate: 3 + 1.4 * this.r(), dur: 0.4 }); } // bamboo and rope
    if (f.boosting && !this.boostWas) this.play('surge', this.windBus, 0.75); this.boostWas = !!f.boosting;
    // Cloud. Skimming its top hisses; inside, the world goes soft and wet.
    const den = clamp(env.cloudDensity ? env.cloudDensity(f.pos) : 0, 0, 1), over = f.pos.y - (env.cloudHeight ? env.cloudHeight(f.pos.x, f.pos.z) : 0), skim = Math.min(over, f.skimKind === 'cloud' ? f.skim : Infinity), edge = Math.max(smooth(28, 2, skim) * smooth(-30, -4, over), 0), was = this.inCloud; this.inCloud += (den - was) * (1 - Math.exp(-dt * 7));
    const c = Math.max(edge * 0.85, this.inCloud); glide(this.cloudG.gain, 0.45 * c * v * (0.8 + 0.35 * gust(T * 4.1, 21) + 0.25 * gust(T * 9.7, 22)), t, 0.05); glide(this.cloudWet, 0.16 * edge * v + 0.05 * this.inCloud, t, 0.06); glide(this.cloudF, mix(3000, 1300, this.inCloud) * (0.9 + 0.2 * v), t, 0.1, 0.01); glide(this.windLow.frequency, mix(Math.min(18000, this.top), 2600, smooth(0.2, 0.9, this.inCloud)), t, 0.12, 0.01);
    if (was < 0.4 && this.inCloud >= 0.4 && T - this.punchAt > 1.4) { this.punchAt = T; this.play('surge', this.windBus, clamp(0.55 * v, 0.2, 0.9), { rate: 0.62, offset: 0.15, fade: 0.03, dur: 1.6 }); }
  }
  creature(dt, T, t) {
    const { creature, flight: f, camera: cam, director } = this.ctx, sp = creature.spine?.data; if (!sp) return; const e = this.em, w = this.w, V = N * 12, cx = cam.position.x, cy = cam.position.y, cz = cam.position.z, s = this.scan(dt), { best, up, down, ab, nh, nvy } = s, deck = this.deck;

    // The call before the breach: it starts with a pressure that is felt more than heard. It saves its breath once it rushes upward.
    if (this.sawCall(T)) this.call(T); if (this.calledAt > this.lastBurst && this.song.length && T > this.called - 4 && nvy > 40 && nh > -200) this.song.length = 0;
    if (this.sawRun(T, s)) this.phrase(pick(RUNS, this.turn, this.seed + 3), CALL, this.turn + 900, T);
    if (this.sawBurst(T, s)) { this.breakOff(); this.say(e.exit, NOSE, 'burst', BURST * this.force, { offset: BURST_T0 * 0.6, rate: 0.94 + 0.08 * this.force, once: true }, T - this.lastBurst); }
    if (this.sawCry(T, s)) this.roar();
    // Far off, between two leaps, it moans; only as much of it as is over well before the next call.
    if (T > this.moanAt) { this.moanAt = T + 26 + 16 * this.r(); const until = (director?.next ?? Infinity) - CALL_LEAD - 1.5; if (director?.phase !== 'breach' && until - T > 4.2) this.phrase(pick(MOANS, this.turn + this.moans, this.seed + 2), MOAN, 600 + this.moans++, T, until); }
    this.sing(T); this.sawEnds(T); this.shed(T, s); this.wet = s.upA > 0.05 ? 1 : this.wet * Math.exp(-dt / 16);

    // Roar where the body tears up through the cloud, and the pressure building just before; the same going in; water off the arch.
    const build = nvy > 5 && nh <= 0 ? smooth(-240, -10, nh) * 0.7 : 0, xi = up >= 0 ? up : build ? NOSE : -1, ex = Math.max(s.upA, build) * mix(0.5, 1, smooth(60, 500, e.exit.d)), en = s.downA * mix(0.5, 1, smooth(60, 500, e.entry.d)), ra = clamp(s.air / 34, 0, 1) * this.wet;
    if (xi >= 0) this.at(e.exit, xi); if (down >= 0) this.at(e.entry, down); if (ab >= 0) this.at(e.rain, ab, -45);
    glide(w.exitLow.g, 0.40 * ex * (0.8 + 0.5 * gust(T * 3.7, 30)), t, 0.18); glide(w.exitWater.g, 0.20 * s.upA * (0.8 + 0.5 * gust(T * 1.9, 31)), t, 0.25);
    glide(w.entryLow.g, 0.30 * en * (0.8 + 0.5 * gust(T * 3.3, 32)), t, 0.22); glide(w.entryWater.g, 0.22 * en, t, 0.3); glide(w.rain.g, 0.30 * ra * (0.7 + 0.6 * gust(T * 0.6, 33)), t, 0.35);
    const live = (em, on) => { if (on) em.hot = Math.max(em.hot, T + 6); if (T < em.hot && em.x !== undefined) this.place(em); else em.idle = true; }; live(e.exit, ex > 0.01); live(e.entry, en > 0.01); live(e.rain, ra > 0.01); if (T < e.mouth.hot) { this.at(e.mouth, 1); live(e.mouth, false); } else e.mouth.idle = true;

    // Close to the hide. The exact gap is asked for a few times a second and filled in between.
    const dist = s.near; if (T >= this.gapT) { this.gapT = T + 0.12; this.gapTo = dist < 420 && creature.project ? creature.project(cam.position).distance : dist; } this.gap += (Math.max(this.gapTo, 0) - this.gap) * (1 - Math.exp(-dt * (this.gap > 2000 ? 1e3 : 7)));
    this.dwell = clamp(this.dwell + dt * (this.gap < 90 ? 1 / 14 : -1 / 9), 0, 1); // the longer beside it, the more the ear is spared
    const gap = this.gap, close = smooth(NEAR, 12, gap), touch = smooth(34, 2, gap), a = best * 4, rvx = (f.vel?.x || 0) - sp[V + a], rvy = (f.vel?.y || 0) - sp[V + a + 1], rvz = (f.vel?.z || 0) - sp[V + a + 2], rel = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz), spare = mix(1, 0.45, this.dwell); this.rel = rel;
    if (close > 0) {
      // The near wall, not the middle of the body, is what is heard. Relief going by beats the air.
      const m = clamp(gap / Math.max(dist, 1), 0.05, 1); e.hide.x = mix(cx, sp[a], m); e.hide.y = mix(cy, sp[a + 1], m); e.hide.z = mix(cz, sp[a + 2], m); this.irritate += rel * dt / 15;
      live(e.hide, true); const beat = Math.max(0, 0.7 + 0.8 * gust(this.irritate, 40) + 0.4 * gust(this.irritate * 2.7, 41)); glide(w.hideAir.g, 0.42 * spare * close * close * beat * clamp(0.35 + rel / 70, 0, 1.6), t, 0.05); glide(w.hideAir.f, 300 + 260 * clamp(rel / 60, 0, 2) + 260 * touch, t, 0.1, 0.01); glide(w.hideDrip.g, 0.20 * touch * (0.25 + 0.75 * this.wet) * mix(1, 0.6, this.dwell), t, 0.2);
      if (T > this.nextCreak && T > this.rest1) { this.nextCreak = T + (mix(12, 6, close) + 7 * this.dwell) * (0.6 + 0.8 * this.r()); if (close > 0.08 && sp[a + 1] - deck > -90 && this.rested(T)) this.play('creak' + (this.r() * this.count.creak | 0), e.hide.in, (0.35 + 0.5 * this.r()) * (0.4 + 0.6 * close), { rate: 0.5 + 0.4 * this.r(), bend: 0.8 + 0.35 * this.r(), delay: gap / C }); }
    } else { glide(w.hideAir.g, 0, t, 0.3); glide(w.hideDrip.g, 0, t, 0.3); live(e.hide, false); }
    glide(this.reflG, 0.34 * spare * touch, t, 0.08); glide(this.reflD, clamp(2 * gap / C, 0.002, 0.45), t, 0.12, 0.002); if (touch > 0) glide(this.reflP.pan, e.hide.p._v * 0.9 || 0, t, 0.1, 0.01);

    this.iron(dt, T, t);

    // The slow heart. If the creature shows a pulse (heart, 0..1), the sound lands on it.
    const h = typeof creature.heart === 'number' ? creature.heart : (this.beatT = (this.beatT + dt / 4.6) % 1), hit = 0.2; if (this.beatWas < hit && h >= hit && gap < 95) this.play('heart', this.beast, 0.9 * mix(1, 0.7, this.dwell) * smooth(95, 10, gap)); this.beatWas = h;
    // Room for it: the wind gives way a little to the call, the burst, the slams and the heart.
    const burst = T - this.lastBurst - e.exit.d / C, slam = T - this.lastSplash - e.entry.d / C, sung = T > this.singFrom - 0.3 && T < this.singTo + 0.9; glide(this.windBus.gain, WIND * (1 - Math.max(0.4 * smooth(-0.5, 0, burst) * smooth(4, 2.2, burst), 0.4 * smooth(-0.5, 0.1, slam) * smooth(5.5, 2.5, slam), touch * 0.25, sung ? 0.6 * this.singLoud : 0)), t, 0.4);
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
        c.vol = 0.95 * (0.5 + 0.5 * this.r()); c.rate = 0.86 + 0.3 * this.r(); c.next = T + 7 + 6 * this.r() + 7 * this.dwell; this.nextGroan = T + 3.5; c.at = T + 0.35 + wait; c.off = T + 8; em.hot = T + 8.5; c.v = this.play('groan' + (this.r() * this.count.groan | 0), em.in, c.vol * 0.35, { rate: c.rate * 0.95, fade: 0.25, delay: wait });
        if (c.v) { c.v.g.gain._v = c.vol * 0.35; c.v.src.playbackRate._v = c.rate; }
      }
      if (c.tug > 9 && T > this.nextClank && c.d < 420 && this.rested(T)) { this.nextClank = T + 4 + 5 * this.r() + 5 * this.dwell; em.hot = Math.max(em.hot, T + 4); this.play('clank' + (this.r() * this.count.clank | 0), em.in, 0.16 + 0.34 * smooth(9, 45, c.tug), { rate: 0.7 + 0.5 * this.r(), delay: wait }); }
    }
  }
}
