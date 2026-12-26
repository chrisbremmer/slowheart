// The sounds that are too rich to build from live nodes, written sample by sample before play. No recordings.
// Every recipe is a generator that yields often and returns its channels, for any number of samples a second.
import { TAU, clamp, mix, smooth, rng, blocks, curve, Svf, Mode, Pink, Drift, seam, finish } from './dsp.js';

const F = n => new Float32Array(Math.round(n));

// Air: pink noise in two unrelated channels, the raw material of every wind band.
function* air(sr) {
  const n = 8 * sr, x = 0.5 * sr, L = F(n + x), R = F(n + x), a = new Pink(rng(11)), b = new Pink(rng(12));
  yield* blocks(n + x, (i, e) => { for (; i < e; i++) { L[i] = a.run(); R[i] = b.run(); } });
  return yield* finish([seam(L, n), seam(R, n)], sr, { loop: true, peak: 0.95 });
}

// A throat tens of metres long, one utterance at a time. Whales sing in units: a cry, a silence, an answer. So each unit is baked
// alone and the phrases are put together in play (CALLS in audio.js), which costs less memory and never repeats itself exactly.
// What makes it an animal and not a machine: the folds slip into beating at half their rate (halves), lose their period altogether for
// a moment (wild) and jump from one note to another; the pulse of a grunt is uneven; the throat opens with the cry, so its ringing moves.
function* voice(sr, o) {
  const n = o.dur * sr, out = F(n), r = rng(o.seed), pink = new Pink(r), jit = new Drift(r, 9, sr), slow = new Drift(r, 0.9, sr), waver = new Drift(r, 4.3, sr), beat = new Drift(r, 2.6, sr), size = o.size || 1, off = curve(0, 0);
  const { pitch, voice, open, breath = off, song = off, halves = off, wild = off, pulse = off, pulseRate = off } = o;
  // A whole body rings low, but the folds of the mouth carry the part that small speakers and far ears pick up: 300 Hz to 2 kHz.
  const base = [88, 205, 410, 760, 1390, 2350], up = [165, 460, 930, 1420, 2350, 3500], q = [4, 6, 8, 8, 7, 5], g = [0.5, 1.0, 1.75, 1.75, 1.2, 0.55], fl = base.map((f, k) => new Svf(sr, f, q[k])), tilt = new Svf(sr, 900, 0.6), gasp = new Svf(sr, 420, 0.8);
  let ph = 0, hi = 0, tp = 0, f = 40, va = 0, ba = 0, ua = 0, hv = 0, wd = 0, pd = 0, pr = 0, prev = 0, odd = 0, x = 0.37, am = 1, pm = 1, soft = 1;
  yield* blocks(n, (i, e) => {
    for (; i < e; i++) {
      if (!(i & 15)) {
        const t = i / sr, op = clamp(open(t) + (slow.v - 0.5) * 0.14, 0, 1);
        f = pitch(t) * (1 + 0.035 * (slow.v - 0.5) + 0.03 * (waver.v - 0.5)); va = voice(t); ba = breath(t); ua = song(t); hv = halves(t); wd = wild(t); pd = pulse(t); pr = pulseRate(t) * (0.8 + 0.4 * beat.v);
        for (let k = 0; k < 6; k++) fl[k].set(mix(base[k], up[k], op) * size, q[k]);
        tilt.set(mix(340, 2500, op * va), 0.6);
      }
      const j = 1 + (jit.run() - 0.5) * 0.03; slow.run(); waver.run(); beat.run();
      ph += f * j * pm / sr; hi += f * j * 8 * (0.5 + 0.5 * pm) / sr; if (hi >= 1) hi -= 1;
      // One shutting of the folds decides the strength and the length of the next: that is where the roughness of a big animal comes from.
      if (ph >= 1) { ph -= 1; odd ^= 1; x = 3.93 * x * (1 - x); am = (1 - 0.62 * hv * odd) * (1 - 0.8 * wd * x); pm = 1 + 0.07 * hv * (odd ? 1 : -1) + 0.42 * wd * (x - 0.5); }
      soft += (am - soft) * 0.004;
      // Folds: open slowly, shut fast. The shutting is what rings the throat.
      const flow = ph < 0.62 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.62) : ph < 0.80 ? Math.cos(Math.PI / 2 * (ph - 0.62) / 0.18) : 0, slam = (flow - prev) * sr / 450; prev = flow;
      let gate = 1; if (pd > 0) { tp += pr / sr; if (tp >= 1) tp -= 1; gate = 1 - pd * (1 - Math.min(1, tp / 0.12) * Math.exp(-3.2 * Math.max(0, tp - 0.12))); }
      const nz = pink.run(); gasp.run(nz);
      // A thinner voice three octaves up carries the tune: the ear fills in the giant below it.
      const thin = (Math.sin(TAU * hi + 0.9 * Math.sin(TAU * ph)) + 0.42 * Math.sin(2 * TAU * hi + 0.5) + 0.26 * Math.sin(3 * TAU * hi) + 0.12 * Math.sin(5 * TAU * hi)) * ua * soft * (0.75 + 0.5 * jit.v) * 0.45;
      const src = (tilt.run(slam * am) * va + nz * va * 0.10 * flow + thin * 0.22) * gate + gasp.bp * ba * 0.8;
      let l = 0; for (let k = 0; k < 6; k++) { fl[k].run(src); l += fl[k].bp * g[k]; }
      out[i] = l * 4.6 + thin * gate;
    }
  });
  return yield* finish([out], sr, { fadeIn: 0.02, fadeOut: 0.12, drive: o.drive || 1.3 });
}
// The units: how the pitch runs, how loud the folds are, how far the throat opens, and when it breaks up.
export const UNITS = {
  low: { dur: 3.2, seed: 71, drive: 2, pitch: curve(0, 35, 0.35, 46, 1.3, 43, 2.2, 36, 3.2, 28), voice: curve(0.02, 0, 0.3, 0.9, 1.6, 1, 2.4, 0.7, 3.05, 0), open: curve(0, 0.05, 0.7, 0.4, 1.8, 0.25, 3, 0), breath: curve(0, 0.35, 0.25, 0.1, 2.3, 0.15, 2.7, 0.4, 3.1, 0), halves: curve(1.3, 0, 1.7, 0.8, 2.5, 0.5), wild: curve(2.1, 0, 2.6, 0.7) },
  rise: { dur: 2.8, seed: 172, size: 0.95, pitch: curve(0, 40, 0.9, 43, 1.7, 58, 2.3, 88, 2.62, 118), voice: curve(0.02, 0, 0.35, 0.65, 1.6, 0.9, 2.4, 1, 2.68, 0), open: curve(0, 0.05, 1.2, 0.2, 2.3, 1), song: curve(1.0, 0, 1.9, 0.5, 2.45, 0.9, 2.68, 0), breath: curve(0, 0.3, 0.3, 0.08, 2.5, 0.08, 2.72, 0.3, 2.78, 0), halves: curve(0.2, 0.7, 0.9, 0.5, 1.2, 0) },
  cry: { dur: 2.4, seed: 273, size: 0.92, pitch: curve(0, 62, 0.22, 100, 0.8, 108, 1.28, 98, 1.33, 74, 1.8, 66, 2.4, 50), voice: curve(0.01, 0, 0.12, 0.9, 1.2, 1, 1.34, 0.75, 1.7, 0.8, 2.28, 0), open: curve(0, 0.35, 0.3, 1, 1.25, 0.8, 1.45, 0.4, 2.3, 0.05), song: curve(0.05, 0, 0.3, 0.85, 1.25, 0.7, 1.4, 0.3, 2.1, 0), breath: curve(0, 0.1, 1.4, 0.05, 1.9, 0.3, 2.3, 0), wild: curve(1.26, 0, 1.31, 0.8, 1.38, 0), halves: curve(1.5, 0, 1.9, 0.6) },
  growl: { dur: 2.6, seed: 374, drive: 2, size: 1.05, pitch: curve(0, 40, 0.5, 34, 1.5, 37, 2.6, 28), voice: curve(0.02, 0, 0.18, 1, 1.9, 0.9, 2.5, 0), open: curve(0, 0.15, 0.6, 0.35, 1.3, 0.1, 1.9, 0.3, 2.5, 0), breath: curve(0, 0.3, 0.6, 0.2, 2.0, 0.5, 2.5, 0), halves: curve(0, 0.9, 0.9, 0.5, 1.2, 1), wild: curve(0.3, 0, 0.6, 0.8, 0.95, 0.1, 1.5, 0.3, 1.9, 1), pulse: curve(0, 0.35, 1, 0.75, 1.9, 0.5), pulseRate: curve(0, 17, 1.2, 12, 2.6, 7) },
  fall: { dur: 3.4, seed: 475, pitch: curve(0, 78, 0.25, 99, 0.9, 90, 1.55, 66, 1.60, 48, 2.2, 45, 3.4, 27), voice: curve(0.01, 0, 0.2, 1, 1.5, 0.9, 1.62, 0.65, 2.4, 0.8, 3.25, 0), open: curve(0, 0.5, 0.4, 1, 1.5, 0.5, 1.8, 0.3, 3.2, 0), song: curve(0.05, 0, 0.4, 0.75, 1.5, 0.45, 1.65, 0), breath: curve(0, 0.15, 1.5, 0.08, 2.4, 0.3, 3.2, 0), halves: curve(1.75, 0, 2.0, 0.6, 2.4, 0.1, 2.9, 0.9), wild: curve(1.5, 0, 1.58, 0.8, 1.68, 0, 2.7, 0, 3.1, 0.8) },
  grunts: { dur: 2.2, seed: 576, drive: 4.5, size: 1.02, pitch: curve(0, 52, 0.3, 38, 0.42, 50, 0.75, 36, 1.0, 56, 1.35, 38, 1.62, 47, 2.2, 30), voice: curve(0, 0, 0.05, 1, 0.16, 0.7, 0.3, 0, 0.44, 0, 0.49, 0.8, 0.6, 0.5, 0.72, 0, 1.0, 0, 1.06, 1, 1.24, 0.6, 1.38, 0, 1.6, 0, 1.66, 0.75, 1.85, 0.4, 2.12, 0), open: curve(0, 0.4, 0.3, 0.1, 0.5, 0.35, 0.72, 0.1, 1.08, 0.6, 1.4, 0.1, 1.7, 0.3, 2.1, 0), breath: curve(0, 0, 0.2, 0.2, 0.35, 0, 1.2, 0.3, 1.4, 0, 1.8, 0.3, 2.1, 0), halves: curve(0, 0.4, 1, 0.7), wild: curve(0, 0.3, 1.2, 0.6, 1.4, 0.2) },
  ask: { dur: 2.4, seed: 677, drive: 1.6, size: 0.9, pitch: curve(0, 58, 0.5, 47, 1.2, 50, 1.72, 70, 1.78, 92, 2.1, 104, 2.4, 98), voice: curve(0.02, 0, 0.3, 0.8, 1.6, 0.85, 1.8, 1, 2.1, 0.8, 2.3, 0), open: curve(0, 0.2, 0.6, 0.1, 1.5, 0.4, 1.95, 1, 2.3, 0.5), song: curve(1.3, 0, 1.8, 0.6, 2.05, 0.85, 2.32, 0), breath: curve(0, 0.2, 0.4, 0.1, 2, 0.1, 2.3, 0), halves: curve(0.2, 0, 0.5, 0.7, 1.3, 0.2, 1.6, 0), wild: curve(1.66, 0, 1.76, 0.6, 1.86, 0) },
  sigh: { dur: 3.6, seed: 93, pitch: curve(0, 60, 0.6, 74, 1.5, 70, 2.3, 55, 3.6, 41), voice: curve(0.05, 0, 0.7, 0.55, 1.6, 0.65, 2.6, 0.35, 3.4, 0), open: curve(0, 0.1, 0.9, 0.65, 2, 0.4, 3.2, 0.05), song: curve(0.2, 0, 0.9, 0.7, 1.8, 0.5, 2.8, 0), breath: curve(0, 0.25, 0.8, 0.12, 2.2, 0.35, 2.9, 0.5, 3.5, 0), halves: curve(2, 0, 2.5, 0.6) },
  roar: { dur: 4, seed: 778, pitch: curve(0, 54, 0.45, 92, 1.4, 106, 2.0, 95, 2.06, 71, 2.9, 62, 4, 36), voice: curve(0.01, 0, 0.2, 0.9, 1.4, 1, 2.1, 0.75, 2.8, 0.85, 3.8, 0), open: curve(0, 0.2, 0.5, 0.9, 1.6, 1, 2.2, 0.5, 2.7, 0.6, 3.8, 0), song: curve(0.2, 0, 0.7, 0.6, 1.8, 0.6, 2.1, 0.15, 3, 0), breath: curve(0, 0.35, 0.4, 0.15, 2, 0.15, 3.1, 0.6, 3.85, 0), halves: curve(0, 0.6, 0.4, 0, 2, 0, 2.2, 0.8, 3, 0.4, 3.4, 1), wild: curve(0.9, 0, 1.15, 0.55, 1.4, 0, 1.95, 0, 2.05, 1, 2.35, 0.2, 3, 0.3, 3.5, 1) },
  bray: { dur: 2.8, seed: 879, size: 0.94, pitch: curve(0, 84, 0.15, 112, 0.7, 116, 0.75, 80, 1.15, 78, 1.2, 104, 1.7, 98, 2.8, 44), voice: curve(0.01, 0, 0.1, 1, 0.7, 0.9, 0.78, 0.6, 1.15, 0.7, 1.25, 1, 1.9, 0.8, 2.65, 0), open: curve(0, 0.5, 0.3, 1, 0.8, 0.45, 1.1, 0.4, 1.35, 1, 2.6, 0), song: curve(0.05, 0, 0.25, 0.7, 0.72, 0.6, 0.8, 0.1, 1.2, 0.2, 1.4, 0.7, 2.1, 0), breath: curve(0, 0.2, 1.8, 0.1, 2.2, 0.4, 2.65, 0), wild: curve(0.62, 0, 0.75, 1, 1, 0.4, 1.2, 0.9, 1.32, 0, 1.9, 0, 2.3, 0.8), halves: curve(0.7, 0, 0.8, 0.7, 1.2, 0, 1.8, 0, 2.1, 0.9) },
};
// The pressure that comes before the first unit and lies under all of them: felt more than heard.
function* under(sr) {
  const n = 9.8 * sr, o = F(n), f = curve(0, 23, 2.6, 36, 4.4, 33, 6.5, 30, 9.8, 23), a = curve(0, 0, 1.6, 1, 3.4, 0.6, 5, 0.75, 7, 0.4, 8.4, 0.5, 9.6, 0), sway = new Drift(rng(61), 1.7, sr); let p = 0;
  yield* blocks(n, (i, e) => { for (; i < e; i++) { const t = i / sr; p += f(t) / sr; o[i] = (Math.sin(TAU * p) + 0.25 * Math.sin(2 * TAU * p + 0.6) + 0.12 * Math.sin(3 * TAU * p)) * a(t) * (0.7 + 0.6 * sway.run()); } });
  return yield* finish([o], sr, { fadeOut: 0.2 });
}

// Short noise hits with a pitch: slabs of water slapping, canvas snapping.
function slap(out, sr, at, f, q, decay, amp, r, wrap = false) {
  const flt = new Svf(sr, f, q), n = decay * 5 * sr | 0, a0 = 0.0015 * sr, N = out.length, fade = Math.exp(-1 / (decay * sr)); let j = at | 0, g = amp;
  for (let i = 0; i < n; i++, j++) { if (j >= N) { if (!wrap) return; j -= N; } flt.run(r() * 2 - 1); out[j] += flt.bp * g * (i < a0 ? i / a0 : 1); g *= fade; }
}
// A bubble closing under falling water: a tiny sine that rises as it dies.
function bubble(out, sr, at, f, decay, amp, wrap) {
  const n = decay * 5 * sr | 0, N = out.length, fade = Math.exp(-1 / (decay * sr)), rise = 0.12 / (decay * sr); let p = 0, j = at | 0, g = amp, step = TAU * f / sr; const more = step * rise;
  for (let i = 0; i < n; i++, j++) { if (j >= N) { if (!wrap) return; j -= N; } p += step; step += more; out[j] += Math.sin(p) * g * (i < 24 ? i / 24 : 1); g *= fade; }
}

// A mile of hide tearing up through cloud and water: pressure, a crack, a roar that breaks up into spray, one huge breath out.
// It is over in about three seconds. The water that comes down afterwards is separate: see mass().
function* burst(sr) {
  const n = 5.6 * sr, out = [F(n), F(n)], T0 = 0.75, mono = new Pink(rng(502)), M = F(n);
  yield* blocks(n, (i, e) => { for (; i < e; i++) M[i] = mono.run(); });
  let p = 0; const thump = F(n), pre = curve(0, 0, T0 - 0.05, 0.5, T0 + 0.05, 0), body = curve(T0 - 0.02, 0, T0 + 0.18, 1, T0 + 1.1, 0.72, T0 + 2.2, 0.26, T0 + 3.4, 0.07, 6.3, 0);
  yield* blocks(n, (i, e) => { for (; i < e; i++) { const t = i / sr - T0; if (t < 0) continue; p += (26 + 48 * Math.exp(-t * 3.2)) / sr; thump[i] = Math.tanh(2.2 * Math.sin(TAU * p) * Math.exp(-t * 0.85) * Math.min(1, t / 0.012)) * 0.8; } });
  for (let c = 0; c < 2; c++) {
    const own = new Pink(rng(510 + c)), rr = rng(520 + c), lo = new Svf(sr, 90, 0.7), mid = new Svf(sr, 500, 0.6), top = new Svf(sr, 4200, 0.33), blow = new Svf(sr, 420, 1.6), crack = new Svf(sr, 1400, 0.5), press = new Svf(sr, 120, 0.8);
    const churn = new Drift(rr, 5.5, sr), churn2 = new Drift(rr, 13, sr), tear = new Drift(rr, 38, sr), sway = new Drift(rr, 1.3, sr), o = out[c];
    const spray = curve(T0, 0, T0 + 0.4, 0.7, T0 + 1.2, 1, T0 + 2.4, 0.35, T0 + 3.8, 0.08, 5.5, 0), vent = curve(T0 + 0.7, 0, T0 + 1.25, 1, T0 + 2.0, 0.5, T0 + 3.0, 0);
    let eb = 0, es = 0, ev = 0, ep = 0;
    yield* blocks(n, (i, e) => {
      for (; i < e; i++) {
        if (!(i & 63)) { const t = i / sr; eb = body(t); es = spray(t); ev = vent(t); ep = pre(t); mid.set(mix(260, 1050, eb) * (0.75 + 0.5 * sway.v), 0.6); lo.set(mix(48, 130, eb), 0.8); blow.set(mix(260, 640, ev), 1.3); press.set(mix(60, 420, smooth(0, T0, t)), 0.9); }
        const w = own.run() * 0.75 + M[i] * 0.45, a = churn.run(), b = churn2.run(), k = tear.run(), t = i / sr - T0; sway.run();
        lo.run(M[i]); mid.run(w); top.run(w); blow.run(w); crack.run(w); press.run(M[i]);
        o[i] = Math.tanh(1.15 * (thump[i] * 0.75 + lo.lp * 3.4 * eb * (0.45 + 0.9 * a) + mid.bp * 3.6 * eb * (0.4 + 0.8 * b) * (0.75 + 0.5 * k) + top.bp * 2.6 * es * (0.5 + 0.7 * k * a) * 0.8 + blow.bp * 1.5 * ev * (0.8 + 0.4 * k) + press.bp * 2.2 * ep + (t > 0 ? crack.bp * 5.5 * Math.exp(-t * 7) * Math.min(1, t / 0.004) : 0)));
      }
    });
    // The skin of the cloud sea breaks in many places at once: this is the part that small speakers can carry.
    for (let k = 0; k < 70; k++) { const s = rr(); slap(o, sr, (T0 + 0.16 * rr() * rr()) * sr, mix(2000, 240, s), 0.8, mix(0.03, 0.16, s), mix(0.35, 0.8, s) * (0.4 + rr()), rr); if (!(k & 15)) yield; }
    // Slabs of water coming off, thick at first and then in ones and twos.
    for (let k = 0; k < 260; k++) { const u = rr(), t = T0 + 0.06 + 3.6 * Math.pow(u, 1.9), size = rr(); slap(o, sr, t * sr, mix(1500, 170, size) * (0.7 + 0.6 * rr()), 0.9, mix(0.018, 0.13, size * size), mix(0.10, 0.55, size) * (1 - u * 0.75) * (0.3 + rr()), rr); if (!(k & 15)) yield; }
  }
  return yield* finish(out, sr, { fadeIn: 0.03, fadeOut: 1.5, drive: 1.6 });
}

// One mass of water, tons of it, letting go of the body and coming down past the listener. Three things are heard in turn: the
// edge rips, the sheet falls and breaks up (its pitch drops with it), it lands with weight and leaves a patter that thins to drops.
const MASS_LAND = [1.15, 0.85, 1.4, 0.62, 1.0, 0.72];
function* mass(sr, i) {
  const r = rng(1500 + i * 19), big = [1, 0.62, 0.9, 0.3, 0.75, 0.42][i], land = MASS_LAND[i], dur = land + 1.3 + 1.5 * big, n = dur * sr, o = F(n), pink = new Pink(rng(1600 + i)), sheet = new Svf(sr, 1800, 0.8), air = new Svf(sr, 5000, 0.5), body = new Svf(sr, 300, 0.7), edge = new Svf(sr, 90, 0.8);
  const f0 = mix(3200, 1500, big), f1 = mix(1000, 380, big), rags = new Drift(r, 11, sr), rags2 = new Drift(r, 34, sr), tail = mix(0.20, 0.42, big), low = mix(74, 40, big); let p = 0, es = 0, ex = 0;
  yield* blocks(n, (a, e) => { for (; a < e; a++) {
    const t = a / sr, u = t - land; if (!(a & 31)) { const q = clamp(t / land, 0, 1.6); es = (smooth(0.02, 0.35, q) * (0.22 + 0.78 * q * q)) * (u > 0 ? Math.exp(-u / 0.09) : 1); ex = u > 0 ? Math.exp(-u / tail) : 0; sheet.set(mix(f0, f1, Math.min(1, q)), 0.8); body.set(mix(170, 620, ex) * mix(1.5, 0.9, big), 0.7); }
    const w = pink.run(), g = rags.run(), h = rags2.run(), hole = mix(1, (0.22 + 0.78 * smooth(0.25, 0.75, g)) * (0.5 + h), smooth(0.2, 1, t / land)); sheet.run(w); air.run(w); body.run(w); edge.run(w); let y = (sheet.bp * 5.0 + air.bp * 2.2 * (1 - 0.6 * big)) * es * hole;
    if (u > 0) { p += (low + low * 1.5 * Math.exp(-u * 16)) / sr; const hit = Math.min(1, u / 0.006); y += Math.tanh(2 * Math.sin(TAU * p) * Math.exp(-u * mix(6, 2.6, big))) * 0.5 * big * hit + (body.bp * 5.5 + edge.lp * 1.2 * big) * ex * hit * (0.6 + 0.8 * h) + air.bp * 3.4 * Math.exp(-u / 0.16) * hit; }
    o[a] = y;
  } });
  for (let k = 0; k < 26; k++) slap(o, sr, (0.01 + 0.30 * land * r() * r()) * sr, mix(500, 2200, r()), 0.9, 0.006 + 0.016 * r(), 0.42 * (0.4 + r()), r); yield;
  const drops = 150 + 170 * big | 0; for (let k = 0; k < drops; k++) { const u = r(), t = land + 0.01 + (dur - land - 0.25) * Math.pow(u, 2.1), s = r(); slap(o, sr, t * sr, mix(2600, 320, s) * (0.8 + 0.4 * r()), 0.9, mix(0.004, 0.045, s * s), mix(0.30, 0.75, s) * (1 - 0.8 * u) * (0.3 + r()), r); if (s < 0.5) bubble(o, sr, (t + 0.02) * sr, 500 * Math.pow(6, r()), 0.004 + 0.008 * r(), 0.10 * r() * (1 - 0.6 * u)); if (!(k & 31)) yield; }
  return yield* finish([o], sr, { fadeIn: 0.004, fadeOut: 0.4, drive: 1.1 });
}

// Water pouring off the body and falling a long way: a dense sheet, clumps, and single drops on top. Loops.
function* water(sr) {
  const n = 6 * sr, x = 0.5 * sr, out = [];
  for (let c = 0; c < 2; c++) {
    const r = rng(610 + c), pink = new Pink(rng(620 + c)), lo = new Svf(sr, 170, 0.6), mid = new Svf(sr, 900, 0.45), hi = new Svf(sr, 4300, 0.32), a = new Drift(r, 2.1, sr), b = new Drift(r, 17, sr), d = new Drift(r, 61, sr), B = F(n + x);
    yield* blocks(n + x, (i, e) => { for (; i < e; i++) { const w = pink.run(), s = a.run(), g = b.run(), h = d.run(); lo.run(w); mid.run(w); hi.run(w); B[i] = lo.lp * 0.55 * (0.6 + 0.8 * s) + mid.bp * 1.0 * (0.55 + 0.5 * s + 0.4 * g) + hi.bp * 1.25 * (0.45 + 0.5 * g + 0.6 * h * h); } });
    const o = seam(B, n);
    for (let k = 0; k < 1740; k++) { const u = r(); bubble(o, sr, r() * n, 380 * Math.pow(11, u), mix(0.016, 0.003, u), 0.13 * r() * r() * mix(1, 0.45, u), true); if (!(k & 127)) yield; }
    for (let k = 0; k < 160; k++) { const u = r(); slap(o, sr, r() * n, mix(260, 1700, u), 0.8, mix(0.07, 0.015, u), 0.22 * r(), r, true); if (!(k & 15)) yield; }
    out.push(o);
  }
  return yield* finish(out, sr, { loop: true });
}

// Re-entry. Built from things that happen, not from shaped noise: the flat slam of hide on water, the hole behind it closing with a
// deep gulp, then the thrown-up water coming down in clumps, each a crowd of slaps and of bubbles that ring at the pitch of their size.
function* boom(sr) {
  const n = 8.5 * sr, out = [F(n), F(n)], low = F(n), hits = [[0, 1, 50, 0], [0.42, 0.34, 62, 0], [1.12, 0.8, 27, 1], [2.55, 0.34, 40, 0], [4.1, 0.2, 34, 0]];
  for (const [at, amp, f, gulp] of hits) { let p = 0; const s = at * sr | 0; yield* blocks(n - s, (i, e) => { for (; i < e; i++) { const t = i / sr; p += (gulp ? f + 34 * smooth(0, 0.5, t) : 21 + (f - 21 + 30 * Math.exp(-t * 22)) * Math.exp(-t * 1.5)) / sr; low[s + i] += Math.tanh(2.6 * Math.sin(TAU * p) * Math.exp(-t * (gulp ? 2.6 : 1.7)) * (gulp ? smooth(0, 0.16, t) : Math.min(1, t / 0.01))) * amp; } }); }
  const rc = rng(700), clumps = Array.from({ length: 15 }, (_, k) => { const t = 0.75 + 5.6 * Math.pow((k + 0.9 * rc()) / 15, 1.35); return { t, w: (0.35 + rc()) * Math.exp(-t * 0.24), wide: 0.03 + 0.12 * rc(), pan: 0.25 + 0.5 * rc(), size: rc() }; }), sum = clumps.reduce((a, c) => a + c.w, 0);
  for (let c = 0; c < 2; c++) {
    const r = rng(710 + c), pink = new Pink(rng(720 + c)), roll = new Svf(sr, 200, 0.7), a = new Drift(r, 4.5, sr), o = out[c], bed = curve(0, 0, 0.05, 1, 0.5, 0.35, 1.3, 0.6, 3, 0.35, 6, 0.12, 8.2, 0); let x = 0;
    // When: mostly in a clump, sharp at its front and trailing off; some in between.
    const when = () => { if (r() < 0.24) return 0.2 + 7 * r() * r(); let u = r() * sum, k = 0; while (k < 14 && (u -= clumps[k].w * 1) > 0) k++; const q = clumps[k]; return (r() < (c ? q.pan : 1 - q.pan) * 1.6 ? q.t : q.t + 0.05) - Math.log(1 - 0.98 * r()) * q.wide; };
    yield* blocks(n, (i, e) => { for (; i < e; i++) { if (!(i & 63)) { const t = i / sr; x = bed(t); roll.set(mix(80, 300, Math.exp(-t * 0.7)), 0.8); } roll.run(pink.run()); o[i] = low[i] * 0.55 + roll.lp * 1.3 * x * (0.3 + 1.2 * a.run()); } });
    for (let j = 0; j < 46; j++) { const s = r(); slap(o, sr, 0.07 * r() * r() * sr, mix(1500, 130, s), 0.8, mix(0.02, 0.16, s * s), mix(0.5, 0.9, s) * (0.4 + r()), r); if (!(j & 15)) yield; }
    for (let j = 0; j < 330; j++) { const s = r(), t = when(); slap(o, sr, t * sr, mix(2100, 170, s), 0.9, mix(0.006, 0.09, s * s), mix(0.28, 0.95, s) * (0.25 + r()) * Math.exp(-t * 0.16), r); if (!(j & 15)) yield; }
    for (let j = 0; j < 170; j++) { const s = r(), t = 0.9 + when() * 0.8; bubble(o, sr, t * sr, 60 * Math.pow(5.5, s), mix(0.11, 0.03, s), 0.5 * r() * Math.exp(-t * 0.2)); if (!(j & 15)) yield; }
    for (let j = 0; j < 3300; j++) { const s = Math.pow(r(), 0.7), t = when() + 0.03; bubble(o, sr, t * sr, 330 * Math.pow(12, s), mix(0.020, 0.0035, s), 0.55 * r() * r() * mix(1, 0.4, s) * Math.exp(-t * 0.12)); if (!(j & 127)) yield; }
  }
  return yield* finish(out, sr, { fadeIn: 0.002, fadeOut: 1, drive: 1.5 });
}

// Friction that sticks and slips. Slow slips are separate ticks, fast ones become a tone: hide, rope, a ship's hull.
const slips = (sr, r, rate, dur, rough) => { const at = []; let t = 0.02; while (t < dur) { const gap = 1 / rate(t); at.push([t * sr | 0, gap]); t += gap * (1 + rough * (r() * 2 - 1)); } return at; };
function* creak(sr, i) {
  const r = rng(800 + i * 7), dur = 2.2 + r() * 1.8, n = dur * sr, o = F(n), lo = 9 + 10 * r(), hi = 38 + 46 * r(), mid = dur * (0.35 + 0.3 * r());
  const rate = curve(0, lo, mid, hi, dur, lo * 0.7), env = curve(0, 0.15, mid * 0.8, 1, dur * 0.8, 0.5, dur, 0), size = 0.75 + 0.5 * r(), ex = F(n);
  for (const [at, gap] of slips(sr, r, rate, dur - 0.1, 0.28)) { const a = (0.5 + 0.5 * r()) * Math.min(1, gap * 40), len = sr * 0.0022 | 0; for (let k = 0; k < len && at + k < n; k++) ex[at + k] += a * (1 - k / len) * (0.65 + 0.7 * (r() - 0.5)); }
  const body = [[74, 0.10, 0.35], [131, 0.09, 0.5], [212, 0.07, 0.8], [347, 0.05, 0.9], [545, 0.036, 0.9], [890, 0.024, 0.8], [1430, 0.015, 0.65], [2350, 0.009, 0.45]].map(([f, d, g]) => new Mode(sr, f * size * (0.94 + 0.12 * r()), d * 2.4, g));
  yield* blocks(n, (a, e) => { let g = 0; for (; a < e; a++) { if (!(a & 63) || g === 0) g = env(a / sr); let y = 0; const x = ex[a] * g; for (const m of body) y += m.run(x); o[a] = y; } });
  return yield* finish([o], sr, { fadeOut: 0.3, drive: 1.5 });
}
const IRON = [1, 1.51, 2.13, 2.76, 3.43, 4.27, 5.38, 6.19, 7.93, 9.31, 11.7, 14.3];
// Tons of iron taking the strain: the same friction, driving a long bar that rings.
function* groan(sr, i) {
  const r = rng(900 + i * 13), dur = 5 + r() * 2, n = dur * sr, L = F(n), f0 = 46 + 34 * r(), a0 = 24 + 22 * r(), a1 = a0 * (1.35 + 0.5 * r());
  const rate = curve(0, a0, dur * 0.35, a1, dur * 0.6, a0 * 1.1, dur, a0 * 0.8), env = curve(0, 0, dur * 0.22, 0.9, dur * 0.5, 1, dur * 0.72, 0.25, dur * 0.85, 0), wob = new Drift(r, 6, sr), pink = new Pink(r), hp = new Svf(sr, 700, 0.6);
  const ml = []; IRON.forEach((k, j) => { const f = f0 * k * (1 + 0.03 * (r() - 0.5)), d = 3.4 / (1 + j * 0.42), g = 0.35 + 0.65 * Math.min(1, j / 3) / (1 + Math.max(0, j - 3) * 0.12); ml.push(new Mode(sr, f, d, g * (0.6 + 0.8 * r()))); r(); });
  let ph = 0, g = 0, rt = a0;
  yield* blocks(n, (a, e) => { for (; a < e; a++) {
    if (!(a & 31)) { g = env(a / sr); rt = rate(a / sr); } const w = wob.run(); ph += rt * (0.9 + 0.2 * w) / sr; let kick = 0; if (ph >= 1) { ph -= 1; kick = 1; }
    hp.run(pink.run()); const x = (kick * (0.5 + w) * 1.0 + (ph - 0.5) * 0.010 + hp.bp * 0.035 * (1 - ph)) * g; let l = 0; for (let k = 0; k < ml.length; k++) l += ml[k].run(x);
    L[a] = l;
  } });
  return yield* finish([L], sr, { fadeIn: 0.02, fadeOut: 0.6, drive: 1.3 });
}
// Links the size of a car knocking together.
function* clank(sr, i) {
  const r = rng(1000 + i * 17), n = 2.6 * sr, o = F(n), hits = 1 + (r() * 4 | 0); let t = 0.005;
  for (let h = 0; h < hits; h++) {
    const f0 = 150 + 170 * r(), amp = (h ? 0.35 + 0.4 * r() : 1), s = t * sr | 0, bank = IRON.map((k, j) => new Mode(sr, f0 * k * (1 + 0.05 * (r() - 0.5)), (1.5 + 0.6 * r()) / (1 + j * 0.5), (0.4 + r()) / (1 + j * 0.16)));
    yield* blocks(n - s, (a, e) => { for (; a < e; a++) { const u = a / sr, x = u < 0.004 ? (r() * 2 - 1) * (1 - u / 0.004) + (u < 0.0015 ? 0.8 : 0) : 0; let y = 0; for (const m of bank) y += m.run(x); o[s + a] += y * amp * 0.2; } });
    t += 0.07 + 0.26 * r() * r();
  }
  return yield* finish([o], sr, { fadeIn: 0.001, fadeOut: 0.5 });
}

// Lub, dub. Pressure more than sound, with enough warmth above to survive small speakers.
const DUB = 0.62;
function* heart(sr) {
  const n = 1.9 * sr, o = F(n), pink = new Pink(rng(1101)), lp = new Svf(sr, 210, 1.1);
  for (const [at, amp, f, d] of [[0.01, 1, 40, 0.17], [0.01 + DUB, 0.72, 50, 0.12]]) { let p = 0; const s = at * sr | 0; yield* blocks(n - s, (i, e) => { for (; i < e; i++) { const t = i / sr; p += (f + 34 * Math.exp(-t * 26)) / sr; const env = Math.min(1, t / 0.022) * Math.exp(-Math.max(0, t - 0.03) / d); lp.run(pink.run()); o[s + i] += Math.tanh(2.4 * Math.sin(TAU * p) * env) * amp * 0.8 + lp.lp * 1.7 * amp * env; } }); }
  return yield* finish([o], sr, { fadeOut: 0.3 });
}

// Loose canvas: quick soft snaps, never quite regular. Loops; its speed follows the airspeed.
function* flap(sr) {
  const n = 5 * sr, o = F(n), r = rng(1201); let t = 0;
  while (t < 5) { const a = 0.35 + 0.65 * r(), at = t * sr; slap(o, sr, at, 330 + 260 * r(), 0.9, 0.013 + 0.008 * r(), a, r, true); slap(o, sr, at + 0.003 * sr, 125 + 40 * r(), 1.5, 0.024, a * 0.9, r, true); slap(o, sr, at, 1900 + 900 * r(), 0.7, 0.006, a * 0.22, r, true); t += (r() < 0.12 ? 0.11 : 0.058) * (0.75 + 0.5 * r()); yield; }
  return yield* finish([o], sr, { loop: true });
}

// A gust that takes hold: used for boost, for punching into cloud, and when a fin sweeps past.
function* surge(sr) {
  const n = 3.2 * sr, out = [F(n), F(n)], c0 = curve(0, 160, 0.35, 900, 0.9, 1250, 3.2, 320), env = curve(0, 0, 0.28, 1, 0.8, 0.7, 3.1, 0);
  for (let c = 0; c < 2; c++) { const r = rng(1301 + c), pink = new Pink(r), bp = new Svf(sr, 300, 0.8), lo = new Svf(sr, 120, 0.8), wob = new Drift(r, 14, sr); let g = 0; yield* blocks(n, (i, e) => { for (; i < e; i++) { if (!(i & 63)) { g = env(i / sr); bp.set(c0(i / sr) * (c ? 1.06 : 0.95), 0.8); } const w = pink.run(); bp.run(w); lo.run(w); out[c][i] = (bp.bp + lo.lp * 0.9) * g * (0.75 + 0.5 * wob.run()); } }); }
  return yield* finish(out, sr);
}

// What a wall of cloud does to one sound: it comes back spread over a quarter of a second. The walls themselves are live delays, see makeEcho.
function* smear(sr) {
  const n = 0.5 * sr | 0, out = [F(n), F(n)]; let s = 0;
  for (let c = 0; c < 2; c++) { const r = rng(1401 + c), lp = new Svf(sr, 3400, 0.6), o = out[c]; for (let i = 0; i < n; i++) { const t = i / sr; lp.run(r() * 2 - 1); o[i] = lp.lp * smooth(0, 0.09, t) * Math.exp(-t * 11) * smooth(0.5, 0.4, t); s += o[i] * o[i]; } yield; }
  const g = 1 / Math.sqrt(s / 2); for (const o of out) for (let i = 0; i < n; i++) o[i] *= g; // unit energy, so the send level alone sets how loud the echo is
  return out;
}

// How many different ones of each, and what is written: [name, samples a second, recipe]. Every sound has only the rate it needs:
// iron rings below 1.2 kHz, a voice below 6 kHz, and what is far away has lost its treble in the air.
export const COUNT = quality => quality === 'low' ? { creak: 3, groan: 2, clank: 2, mass: 4 } : { creak: 6, groan: 4, clank: 4, mass: MASS_LAND.length };
export const FIRST = quality => quality === 'low' ? ['air', 'flap', 'water'] : ['air', 'smear', 'flap', 'water']; // enough for the wind to start
export const LIVE = quality => quality === 'low' ? 32000 : 48000; // samples a second of the whole live mix: on low quality nothing above 15 kHz, for a third less work
export function recipes(quality) {
  const c = COUNT(quality), low = quality === 'low', mid = low ? 16000 : 24000, many = (name, rate, fn) => Array.from({ length: c[name] }, (_, i) => [name + i, rate, sr => fn(sr, i)]);
  return [['air', LIVE(quality), air], ...low ? [] : [['smear', LIVE(quality), smear]], ['flap', 24000, flap], ['water', low ? 24000 : 32000, water], ['under', 8000, under], ...Object.entries(UNITS).map(([k, o]) => [k, mid, sr => voice(sr, o)]), ['burst', mid, burst], ...many('mass', mid, mass), ['boom', mid, boom], ['surge', mid, surge], ['heart', 8000, heart], ...many('creak', 16000, creak), ...many('groan', 12000, groan), ...many('clank', 24000, clank)];
}
