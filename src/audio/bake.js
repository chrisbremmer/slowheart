// The sounds that are too rich to build from live nodes, written sample by sample before play. No recordings.
// Every recipe is a generator that yields often and returns its channels.
import { TAU, clamp, mix, smooth, rng, blocks, curve, Svf, Mode, Pink, Drift, seam, finish } from './dsp.js';

const F = n => new Float32Array(Math.round(n));

// Air: pink noise in two unrelated channels, the raw material of every wind band.
function* air(sr) {
  const n = 11 * sr, x = 0.5 * sr, L = F(n + x), R = F(n + x), a = new Pink(rng(11)), b = new Pink(rng(12));
  yield* blocks(n + x, (i, e) => { for (; i < e; i++) { L[i] = a.run(); R[i] = b.run(); } });
  return yield* finish([seam(L, n), seam(R, n)], sr, { loop: true, peak: 0.95 });
}

// A throat tens of metres long. The sub-bass glide comes first and is felt; then the folds open and the formants move.
function* voice(sr, o) {
  const n = o.dur * sr, L = F(n), R = F(n), r = rng(o.seed), pink = new Pink(r), jit = new Drift(r, 9, sr), grit = new Drift(r, 27, sr), slow = new Drift(r, 0.7, sr), waver = new Drift(r, 3.1, sr);
  const base = [92, 215, 440, 830, 1480, 2500], up = [150, 390, 790, 1240, 2150, 3300], q = [4, 6, 8, 9, 8, 6], g = [0.7, 1.0, 1.15, 0.85, 0.42, 0.18];
  const fl = base.map((f, k) => new Svf(sr, f, q[k])), fr = base.map((f, k) => new Svf(sr, f, q[k])), tilt = new Svf(sr, 900, 0.6), gasp = new Svf(sr, 420, 0.8);
  let ph = 0, sp = 0, hi = 0, f = 40, sf = 28, va = 0, sa = 0, ba = 0, ua = 0, gr = 0, prev = 0;
  yield* blocks(n, (i, e) => {
    for (; i < e; i++) {
      if (!(i & 31)) {
        const t = i / sr, op = clamp(o.open(t) + (slow.v - 0.5) * 0.12, 0, 1);
        f = o.pitch(t) * (1 + 0.007 * Math.sin(TAU * 4.1 * t) * smooth(3, 5, t) + 0.05 * (slow.v - 0.5) + 0.02 * (waver.v - 0.5)); sf = o.sub(t); va = o.voice(t); sa = o.subAmp(t); ba = o.breath(t); ua = o.song(t); gr = o.growl(t);
        for (let k = 0; k < 6; k++) { const c = mix(base[k], up[k], op); fl[k].set(c, q[k]); fr[k].set(c * (1 + 0.013 * (k & 1 ? 1 : -1)), q[k]); }
        tilt.set(mix(260, 1500, op * va), 0.6);
      }
      const j = 1 + (jit.run() - 0.5) * 0.035 + (grit.run() - 0.5) * 0.09 * gr; slow.run(); waver.run();
      ph += f * j / sr; if (ph >= 1) ph -= 1; hi += f * 4.0 * (1 + (j - 1) * 0.3) / sr; if (hi >= 1) hi -= 1; sp += sf / sr; if (sp >= 1) sp -= 1;
      // Folds: open slowly, shut fast. The shutting is what rings the throat.
      const flow = ph < 0.62 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.62) : ph < 0.80 ? Math.cos(Math.PI / 2 * (ph - 0.62) / 0.18) : 0, slam = (flow - prev) * sr / 450; prev = flow;
      // Growl: every second pulse is weaker and the rate wavers, as in very large animals.
      const rough = 1 - gr * 0.55 * (0.5 + 0.5 * Math.sin(TAU * sp * 0.5 + 3 * grit.v)), nz = pink.run();
      gasp.run(nz);
      const src = tilt.run(slam * rough) * va + nz * va * 0.2 * flow + gasp.bp * ba * 1.7;
      const song = Math.sin(TAU * hi + 0.7 * Math.sin(TAU * ph)) * ua * (0.8 + 0.4 * jit.v) * 0.45;
      let l = 0, m = 0; for (let k = 0; k < 6; k++) { fl[k].run(src); fr[k].run(src); l += fl[k].bp * g[k]; m += fr[k].bp * g[k]; }
      // The sub carries a little of its own second and third harmonic, so small speakers still suggest it.
      const s0 = Math.sin(TAU * sp), low = (s0 + 0.22 * Math.sin(TAU * 2 * sp + 0.6) + 0.10 * Math.sin(TAU * 3 * sp)) * sa;
      L[i] = l * 4.6 + song * 0.75 + low * 0.42; R[i] = m * 4.6 + song * 0.75 + low * 0.42;
    }
  });
  return yield* finish([L, R], sr, { fadeIn: 0.05, fadeOut: 0.8, drive: 1.6 });
}
const CALL = { dur: 11.5, seed: 71, pitch: curve(0, 40, 2.4, 41, 4.4, 66, 6.0, 63, 7.6, 47, 9.6, 34, 11.5, 29), sub: curve(0, 23, 2.6, 36, 4.4, 33, 6.5, 31, 9.5, 25, 11.5, 22),
  subAmp: curve(0, 0, 1.6, 0.95, 3.0, 0.7, 4.6, 0.28, 7, 0.32, 9, 0.5, 11.2, 0), voice: curve(1.9, 0, 3.4, 0.8, 4.6, 1, 6.4, 0.85, 8.4, 0.6, 10.6, 0), open: curve(2, 0, 3.6, 0.35, 4.8, 0.95, 6.2, 0.7, 8, 0.25, 10, 0),
  breath: curve(1.2, 0, 2.2, 0.5, 3.2, 0.12, 6.6, 0.15, 8.6, 0.6, 9.6, 0.45, 11.3, 0), song: curve(3.2, 0, 4.6, 0.55, 5.8, 0.4, 7.4, 0.12, 8.4, 0), growl: curve(2, 0.9, 3.8, 0.35, 5, 0.15, 6.6, 0.4, 9, 1) };
const MOAN = { dur: 8, seed: 93, pitch: curve(0, 58, 1.2, 52, 3.0, 78, 4.2, 74, 5.6, 57, 8, 46), sub: curve(0, 29, 3, 39, 8, 25), subAmp: curve(0, 0, 1.2, 0.32, 5, 0.26, 7.6, 0),
  voice: curve(0.3, 0, 1.6, 0.6, 3.2, 0.75, 5, 0.45, 7, 0), open: curve(0, 0.1, 2.8, 0.65, 4.2, 0.5, 6.4, 0.05), breath: curve(0, 0.3, 1, 0.15, 4.5, 0.2, 5.8, 0.4, 7.6, 0),
  song: curve(0.8, 0, 2.6, 0.7, 4.2, 0.6, 6.4, 0), growl: curve(0, 0.3, 2.5, 0.05, 5, 0.15, 7, 0.6) };

// Short noise hits with a pitch: slabs of water slapping, canvas snapping.
function slap(out, sr, at, f, q, decay, amp, r, wrap = false) {
  const flt = new Svf(sr, f, q), n = decay * 5 * sr | 0, a0 = 0.0015 * sr, N = out.length; let j = at | 0;
  for (let i = 0; i < n; i++, j++) { if (j >= N) { if (!wrap) return; j -= N; } flt.run(r() * 2 - 1); out[j] += flt.bp * amp * Math.min(1, i / a0) * Math.exp(-i / (decay * sr)); }
}
// A bubble closing under falling water: a tiny sine that rises as it dies.
function bubble(out, sr, at, f, decay, amp, wrap) {
  const n = decay * 6 * sr | 0, N = out.length; let p = 0, j = at | 0;
  for (let i = 0; i < n; i++, j++) { if (j >= N) { if (!wrap) return; j -= N; } const u = i / (decay * sr); p += f * (1 + 0.12 * u) / sr; out[j] += Math.sin(TAU * p) * amp * Math.exp(-u) * Math.min(1, i / 24); }
}

// A mile of hide tearing up through cloud and water: pressure, a crack, a roar that breaks up into spray, one huge breath out.
function* burst(sr) {
  const n = 13 * sr, r = rng(501), out = [F(n), F(n)], T0 = 0.75, mono = new Pink(rng(502)), M = F(n);
  yield* blocks(n, (i, e) => { for (; i < e; i++) M[i] = mono.run(); });
  let p = 0; const thump = F(n), pre = curve(0, 0, T0 - 0.05, 0.5, T0 + 0.05, 0), body = curve(T0 - 0.02, 0, T0 + 0.18, 1, T0 + 1.6, 0.8, 5, 0.42, 9, 0.12, 13, 0);
  yield* blocks(n, (i, e) => { for (; i < e; i++) { const t = i / sr - T0; if (t < 0) continue; p += (26 + 48 * Math.exp(-t * 3.2)) / sr; thump[i] = Math.tanh(2.2 * Math.sin(TAU * p) * Math.exp(-t * 0.85) * Math.min(1, t / 0.012)) * 0.8; } });
  for (let c = 0; c < 2; c++) {
    const own = new Pink(rng(510 + c)), rr = rng(520 + c), lo = new Svf(sr, 90, 0.7), mid = new Svf(sr, 500, 0.6), top = new Svf(sr, 4200, 0.33), blow = new Svf(sr, 420, 1.6), crack = new Svf(sr, 1400, 0.5), press = new Svf(sr, 120, 0.8);
    const churn = new Drift(rr, 5.5, sr), churn2 = new Drift(rr, 13, sr), tear = new Drift(rr, 38, sr), sway = new Drift(rr, 1.3, sr), o = out[c];
    const spray = curve(T0, 0, T0 + 0.5, 0.55, 3, 1, 6, 0.55, 12.5, 0), vent = curve(T0 + 0.7, 0, T0 + 1.25, 1, T0 + 2.6, 0.55, T0 + 4.4, 0);
    let eb = 0, es = 0, ev = 0, ep = 0;
    yield* blocks(n, (i, e) => {
      for (; i < e; i++) {
        if (!(i & 63)) { const t = i / sr; eb = body(t); es = spray(t); ev = vent(t); ep = pre(t); mid.set(mix(260, 1050, eb) * (0.75 + 0.5 * sway.v), 0.6); lo.set(mix(48, 130, eb), 0.8); blow.set(mix(260, 640, ev), 1.3); press.set(mix(60, 420, smooth(0, T0, t)), 0.9); }
        const w = own.run() * 0.75 + M[i] * 0.45, a = churn.run(), b = churn2.run(), k = tear.run(), t = i / sr - T0; sway.run();
        lo.run(M[i]); mid.run(w); top.run(w); blow.run(w); crack.run(w); press.run(M[i]);
        o[i] = Math.tanh(1.15 * (thump[i] * 0.75 + lo.lp * 3.4 * eb * (0.45 + 0.9 * a) + mid.bp * 3.6 * eb * (0.4 + 0.8 * b) * (0.75 + 0.5 * k) + top.bp * 2.6 * es * (0.5 + 0.7 * k * a) * 0.8 + blow.bp * 1.5 * ev * (0.8 + 0.4 * k) + press.bp * 2.2 * ep + (t > 0 ? crack.bp * 5.5 * Math.exp(-t * 7) * Math.min(1, t / 0.004) : 0)));
      }
    });
    // Slabs of water coming off, thick at first and then in ones and twos.
    for (let k = 0; k < 420; k++) { const u = rr(), t = T0 + 0.1 + 9.5 * Math.pow(u, 1.9), size = rr(); slap(o, sr, t * sr, mix(1500, 170, size) * (0.7 + 0.6 * rr()), 0.9, mix(0.018, 0.13, size * size), mix(0.10, 0.55, size) * (1 - u * 0.75) * (0.3 + rr()), rr); if (!(k & 15)) yield; }
  }
  return yield* finish(out, sr, { fadeIn: 0.03, fadeOut: 1.5 });
}

// Water pouring off the body and falling a long way: a dense sheet, clumps, and single drops on top. Loops.
function* water(sr) {
  const n = 9 * sr, x = 0.5 * sr, out = [];
  for (let c = 0; c < 2; c++) {
    const r = rng(610 + c), pink = new Pink(rng(620 + c)), lo = new Svf(sr, 170, 0.6), mid = new Svf(sr, 900, 0.45), hi = new Svf(sr, 4300, 0.32), a = new Drift(r, 2.1, sr), b = new Drift(r, 17, sr), d = new Drift(r, 61, sr), B = F(n + x);
    yield* blocks(n + x, (i, e) => { for (; i < e; i++) { const w = pink.run(), s = a.run(), g = b.run(), h = d.run(); lo.run(w); mid.run(w); hi.run(w); B[i] = lo.lp * 0.55 * (0.6 + 0.8 * s) + mid.bp * 1.0 * (0.55 + 0.5 * s + 0.4 * g) + hi.bp * 1.25 * (0.45 + 0.5 * g + 0.6 * h * h); } });
    const o = seam(B, n);
    for (let k = 0; k < 2600; k++) { const u = r(); bubble(o, sr, r() * n, 380 * Math.pow(11, u), mix(0.016, 0.003, u), 0.13 * r() * r() * mix(1, 0.45, u), true); if (!(k & 127)) yield; }
    for (let k = 0; k < 240; k++) { const u = r(); slap(o, sr, r() * n, mix(260, 1700, u), 0.8, mix(0.07, 0.015, u), 0.22 * r(), r, true); if (!(k & 15)) yield; }
    out.push(o);
  }
  return yield* finish(out, sr, { loop: true });
}

// Re-entry: the head goes in, then the body keeps falling in behind it. Rolls like far thunder.
function* boom(sr) {
  const n = 11 * sr, out = [F(n), F(n)], hits = [[0, 1, 52], [0.55, 0.5, 44], [1.3, 0.62, 40], [2.5, 0.4, 36], [3.9, 0.26, 33]], low = F(n);
  for (const [at, amp, f] of hits) { let p = 0; const s = at * sr | 0; yield* blocks(n - s, (i, e) => { for (; i < e; i++) { const t = i / sr; p += (21 + (f - 21 + 30 * Math.exp(-t * 22)) * Math.exp(-t * 1.5)) / sr; low[s + i] += Math.tanh(2.6 * Math.sin(TAU * p) * Math.exp(-t * 1.25)) * amp * Math.min(1, t / 0.01); } }); }
  for (let c = 0; c < 2; c++) {
    const r = rng(710 + c), pink = new Pink(rng(720 + c)), roll = new Svf(sr, 200, 0.7), wash = new Svf(sr, 900, 0.5), fizz = new Svf(sr, 3800, 0.35), a = new Drift(r, 4.5, sr), b = new Drift(r, 11, sr), k = new Drift(r, 43, sr), o = out[c];
    const eR = curve(0, 0, 0.05, 1, 0.8, 0.75, 1.4, 0.95, 3, 0.55, 6, 0.24, 10.5, 0), eW = curve(0, 0, 0.12, 0.8, 1.2, 1, 3.5, 0.6, 8, 0.12, 10.5, 0), eF = curve(0.2, 0, 1.6, 0.7, 3.6, 0.8, 7, 0.25, 10.5, 0); let x = 0, y = 0, z = 0;
    yield* blocks(n, (i, e) => { for (; i < e; i++) {
      if (!(i & 63)) { const t = i / sr; x = eR(t); y = eW(t); z = eF(t); roll.set(mix(70, 340, Math.exp(-t * 0.7)), 0.8); wash.set(mix(380, 1300, y), 0.5); }
      const w = pink.run(), p = a.run(), q = b.run(), h = k.run(); roll.run(w); wash.run(w); fizz.run(w);
      o[i] = Math.tanh(low[i] * 0.95 + roll.lp * 3.2 * x * (0.35 + 1.1 * p) + wash.bp * 2.3 * y * (0.4 + 0.5 * q + 0.4 * h) + fizz.bp * 1.7 * z * (0.4 + 0.9 * h * q));
    } });
    for (let j = 0; j < 200; j++) { const u = r(), s = r(); slap(o, sr, (0.05 + 8 * u * u) * sr, mix(1100, 140, s), 0.8, mix(0.02, 0.15, s), mix(0.08, 0.42, s) * (1 - 0.7 * u), r); if (!(j & 15)) yield; }
  }
  return yield* finish(out, sr, { fadeIn: 0.002, fadeOut: 1.5 });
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
  const r = rng(900 + i * 13), dur = 5 + r() * 2, n = dur * sr, L = F(n), R = F(n), f0 = 46 + 34 * r(), a0 = 24 + 22 * r(), a1 = a0 * (1.35 + 0.5 * r());
  const rate = curve(0, a0, dur * 0.35, a1, dur * 0.6, a0 * 1.1, dur, a0 * 0.8), env = curve(0, 0, dur * 0.22, 0.9, dur * 0.5, 1, dur * 0.72, 0.25, dur * 0.85, 0), wob = new Drift(r, 6, sr), pink = new Pink(r), hp = new Svf(sr, 700, 0.6);
  const ml = [], mr = []; IRON.forEach((k, j) => { const f = f0 * k * (1 + 0.03 * (r() - 0.5)), d = 3.4 / (1 + j * 0.42), g = 0.35 + 0.65 * Math.min(1, j / 3) / (1 + Math.max(0, j - 3) * 0.12); ml.push(new Mode(sr, f, d, g * (0.6 + 0.8 * r()))); mr.push(new Mode(sr, f * 1.0017, d, g * (0.6 + 0.8 * r()))); });
  let ph = 0, g = 0, rt = a0;
  yield* blocks(n, (a, e) => { for (; a < e; a++) {
    if (!(a & 31)) { g = env(a / sr); rt = rate(a / sr); } const w = wob.run(); ph += rt * (0.9 + 0.2 * w) / sr; let kick = 0; if (ph >= 1) { ph -= 1; kick = 1; }
    hp.run(pink.run()); const x = (kick * (0.5 + w) * 1.0 + (ph - 0.5) * 0.010 + hp.bp * 0.035 * (1 - ph)) * g; let l = 0, m = 0; for (let k = 0; k < ml.length; k++) { l += ml[k].run(x); m += mr[k].run(x); }
    L[a] = l; R[a] = m;
  } });
  return yield* finish([L, R], sr, { fadeIn: 0.02, fadeOut: 0.6, drive: 1.3 });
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

// The space: walls of cloud kilometres apart. A few separate returns, each later, softer and darker, over a long dim tail.
function* canyon(sr) {
  const n = 6 * sr, out = [F(n), F(n)], slaps = [[0.46, 0.62, -0.7, 0.02], [0.83, 0.5, 0.75, 0.035], [1.38, 0.46, -0.3, 0.05], [1.93, 0.3, 0.5, 0.07], [2.75, 0.24, -0.6, 0.1], [3.7, 0.13, 0.4, 0.14]];
  for (let c = 0; c < 2; c++) {
    const r = rng(1401 + c), o = out[c], a = new Svf(sr, 260, 0.6), b = new Svf(sr, 900, 0.5), d = new Svf(sr, 3000, 0.5);
    yield* blocks(n, (i, e) => { for (; i < e; i++) { const t = i / sr, w = r() * 2 - 1, on = smooth(0.12, 0.6, t); a.run(w); b.run(w); d.run(w); o[i] = on * 0.05 * (a.lp * 3 * Math.exp(-t * 0.95) + b.bp * 1.1 * Math.exp(-t * 1.9) + d.bp * 0.55 * Math.exp(-t * 4.2)); } });
    for (const [at, amp, pan, w] of slaps) { const flt = new Svf(sr, 5200 / (1 + at * 2.4), 0.6), s = (at - w * 2) * sr | 0, m = w * 8 * sr | 0, k = amp * Math.sqrt(0.5 + 0.5 * pan * (c ? 1 : -1)) * 0.09 / Math.sqrt(w / 0.02); for (let i = 0; i < m && s + i < n; i++) { const u = i / sr / w - 2; flt.run(r() * 2 - 1); o[s + i] += flt.lp * k * (u < 0 ? Math.exp(-u * u * 2) : Math.exp(-u * 0.9)); } yield; }
  }
  // Unit energy, so the send level alone sets how loud the echo is.
  yield* finish(out, sr, { fadeOut: 1 }); let s = 0; for (const o of out) for (const x of o) s += x * x; const g = 1 / Math.sqrt(s / 2); for (const o of out) for (let i = 0; i < n; i++) o[i] *= g;
  return out;
}

const many = (name, count, fn) => Array.from({ length: count }, (_, i) => [name + i, sr => fn(sr, i)]);
export const COUNT = { creak: 6, groan: 4, clank: 5 };
export const FIRST = ['air', 'canyon', 'flap', 'water']; // enough for the wind to start
export const RECIPES = [['air', air], ['canyon', canyon], ['flap', flap], ['water', water], ['call', sr => voice(sr, CALL)], ['surge', surge], ['burst', burst], ['boom', boom], ['moan', sr => voice(sr, MOAN)], ['heart', heart], ...many('creak', COUNT.creak, creak), ...many('groan', COUNT.groan, groan), ...many('clank', COUNT.clank, clank)];
