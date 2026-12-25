// Ash, brass and rigging: every hard part of the glider, and the list of wires.
import { V, Kit, MAT, RIG, curve, line, mix, clamp, smooth, rng } from './kit.js';
import { EYES, meet } from './pilot.js';
import { wing, span, wingNormal, tail, tailNormal, fin, gull, HINGE, WRIST, TIP } from './shape.js';
const W = { rig: RIG.WING }, T = { rig: RIG.TAIL }, under = true;
const oval = (a, b, n = 14, e = 1) => Array.from({ length: n }, (_, i) => { const t = i / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return [a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e]; });
export const MAST = V(0, 1.72, -0.62), KEEL = V(0, -0.62, -0.72);

export function buildFrame(lite = false) {
  const k = new Kit(lite), wires = [], wire = (a, ga, b, gb, r = 0.0028, sag = 0) => wires.push({ a, b, ga, gb, r, sag });
  // A wire end: ferrule, turnbuckle and eye, all in line with the wire.
  const turnbuckle = (at, dir, rig, s = 1) => k.turn(at, dir, [[0.0055, 0], [0.006, 0.02], [0.0035, 0.025], [0.0092, 0.038], [0.0092, 0.074], [0.0035, 0.087], [0.0055, 0.094], [0.0045, 0.12]].map(p => [p[0] * s, p[1] * s]), { sides: 6, rig });
  const rope = (a, ga, b, gb, r, sag) => { wire(a, ga, b, gb, r, sag); const d = b.clone().sub(a).normalize(); turnbuckle(a.clone().addScaledVector(d, 0.03), d, ga); };

  for (const s of [-1, 1]) {
    // Leading spar to the wrist: heavy, squared, a little proud of the root.
    const lead = []; for (let i = 0; i <= 18; i++) { const p = wing(s, i / 18 * WRIST, 0); p.y -= 0.027; lead.push(p); }
    lead.unshift(lead[0].clone().add(V(-s * 0.07, -0.012, 0.012)));
    k.tube(lead, { r: t => { const q = mix(0.026, 0.021, t); return [q, q]; }, sides: 10, e: 0.8, ...W, ao: 0.8, under });
    // Ribs and fingers under the cloth. Fingers are round, tapered and run past the hem to a brass ferrule.
    for (let r = 0; r <= TIP; r++) {
      const finger = r > WRIST, path = [], n = finger ? 18 : 14, end = finger ? 1.03 : 1.012;
      for (let i = 0; i <= n; i++) { const v = i / n * end, p = wing(s, r, Math.min(v, 1)), nn = wingNormal(s, r, Math.min(v, 0.99)); if (v > 1) p.addScaledVector(wing(s, r, 1).sub(wing(s, r, 0.98)).normalize(), (v - 1) * 2.4); p.addScaledVector(nn, r === TIP ? -0.012 : finger ? -0.013 : -0.0165); path.push(p); }
      const a = r === TIP ? 0.0235 : 0.0165, b = r === TIP ? 0.0085 : 0.0062;
      k.tube(path, { r: finger ? t => { const q = mix(a, b, t ** 0.8); return [q, q]; } : t => [0.0085, mix(0.0155, 0.0085, t) + 0.004 * Math.sin(Math.PI * t)], sides: finger ? 8 : 6, e: finger ? 1 : 0.55, ...W, ao: 0.75, under });
      const e = path.at(-1), d = path.at(-1).clone().sub(path.at(-2)).normalize(), q = finger ? b : 0.0085;
      if (finger) k.turn(e.clone().addScaledVector(d, -0.05), d, [[q * 1.05, 0], [q * 1.5, 0.003], [q * 1.5, 0.008], [q * 1.25, 0.012], [q * 1.25, 0.05], [q * 1.7, 0.056], [q * 1.7, 0.064], [q * 1.1, 0.072], [q * 0.6, 0.095], [0.0004, 0.098]], { sides: 9, ...W });
      if (!finger && r > 0) { const c = wing(s, r, 0), pl = c.clone().add(V(0, -0.027, 0.052)); for (const side of [-1, 1]) k.plate(pl.clone().add(V(side * 0.0125, 0, 0)), V(0, 0, 1), V(0, 1, 0), oval(0.046, 0.021, 12, 0.7), 0.003, { bevel: 0.0009, rig: RIG.WING, rivets: side * s > 0 ? [[-0.028, 0], [0.028, 0]] : [], rr: 0.005 }); }
    }
    // Rear spar under the ribs, bent up into the hand.
    const rear = []; for (let i = 0; i <= 30; i++) { const u = i / 30 * 7.9, v = u < 5 ? 0.60 : mix(0.60, 0.52, (u - 5) / 3), p = span(s, u, v); p.y -= u < 5 ? 0.052 : 0.04; rear.push(p); }
    k.tube(rear, { r: t => [mix(0.019, 0.010, t), mix(0.022, 0.011, t)], sides: 9, e: 0.7, ...W, ao: 0.7, under });
    for (let r = 1; r <= 7; r++) { const v = r < 5 ? 0.60 : mix(0.60, 0.52, (r - 5) / 3), p = wing(s, r, v); k.whip(p.clone().add(V(-0.02, -0.032, -0.012)), p.clone().add(V(0.02, -0.032, 0.012)), 0.026, { turns: 4, cord: 0.0048, ...W }); }
    // Thin battens between ribs, only felt through the cloth.
    for (let b = 0; b < 5; b++) { const path = []; for (let i = 0; i <= 10; i++) path.push(wing(s, b + 0.5, mix(0.02, 0.985, i / 14), -0.0075)); k.tube(path, { r: [0.0045, 0.0055], sides: 6, ...W, ao: 0.75, under }); }

    // The wrist: a cast brass knuckle where the spar meets the fingers.
    const wr = wing(s, WRIST, 0).add(V(0, -0.024, 0.0));
    k.turn(wr.clone().add(V(0, -0.052, 0)), V(0, 1, 0), [[0.0005, -0.012], [0.012, -0.010], [0.016, -0.004], [0.016, 0.006], [0.048, 0.010], [0.056, 0.016], [0.056, 0.026], [0.050, 0.032], [0.043, 0.036], [0.043, 0.070], [0.050, 0.074], [0.056, 0.080], [0.056, 0.089], [0.050, 0.095], [0.024, 0.100], [0.021, 0.112], [0.012, 0.119], [0.0005, 0.121]], { sides: 22, ...W });
    for (let j = 0; j < 9; j++) { const a = j / 9 * Math.PI * 2; k.rivet(wr.clone().add(V(Math.cos(a) * 0.041, 0.0445, Math.sin(a) * 0.041)), V(0, 1, 0), 0.006, RIG.WING); }
    for (let r = WRIST; r <= TIP; r++) { const a = wing(s, r, 0.018), b = wing(s, r, 0.075), d = b.clone().sub(a).normalize(); a.y -= 0.014; k.turn(a, d, [[0.018, -0.01], [0.0255, 0], [0.0275, 0.008], [0.0255, 0.016], [0.0225, 0.02], [0.0205, 0.085], [0.0235, 0.09], [0.0235, 0.1], [0.018, 0.104]], { sides: 10, ...W }); }
    k.turn(wing(s, 4.72, 0).add(V(0, -0.027, 0)), wing(s, 5, 0).sub(wing(s, 4.7, 0)), [[0.022, 0], [0.028, 0.003], [0.031, 0.01], [0.028, 0.017], [0.0265, 0.022], [0.0265, 0.10], [0.03, 0.105]], { sides: 12, ...W });

    // Longerons: from the prow, round the pilot, to the boom.
    const long = curve([V(s * 0.012, 0.03, -2.42), V(s * 0.09, -0.08, -2.05), V(s * 0.25, -0.13, -1.55), V(s * 0.345, -0.13, -0.95), V(s * 0.36, -0.11, -0.2), V(s * 0.30, -0.06, 0.55), V(s * 0.155, 0.01, 1.2), V(s * 0.045, 0.065, 1.75), V(s * 0.03, 0.08, 1.95)], 44);
    k.tube(long, { r: t => { const q = mix(0.016, 0.0235, Math.sin(Math.PI * clamp(t * 1.15, 0, 1))); return [q * 0.85, q * 1.15]; }, sides: 10, e: 0.55, ao: 0.85 });
    // Struts from the longeron to the wing, with brass shoes.
    const strut = (a, b, w0, w1, rg = RIG.WING) => { const d = b.clone().sub(a), L = d.length(); d.normalize(); k.tube(line(a, b, 10), { r: t => [w0 + (w1 - w0) * t - 0.3 * w0 * Math.abs(t - 0.5) + 0.002, (w0 + (w1 - w0) * t) * 1.75 * (1 - 0.35 * Math.abs(t * 2 - 1) ** 3)], sides: 10, up: V(0, 0, 1), rig: rg }); for (const [p, q] of [[a, d], [b, d.clone().negate()]]) k.turn(p, q, [[0.012, -0.01], [0.021, 0], [0.0235, 0.006], [0.0235, 0.012], [0.0205, 0.016], [0.0195, 0.075], [0.022, 0.079], [0.022, 0.086], [0.015, 0.09]], { sides: 10, rig: rg }); };
    const f2 = wing(s, 3, 0).add(V(0, -0.05, 0.03)), r2 = wing(s, 3, 0.6).add(V(0, -0.075, 0));
    strut(V(s * 0.35, -0.12, -0.92), f2, 0.012, 0.011); strut(V(s * 0.35, -0.105, -0.10), r2, 0.011, 0.010);
    rope(V(s * 0.35, -0.11, -0.12), 0, f2, 1, 0.0024, 0); rope(r2.clone().add(V(0, 0.01, 0)), 1, V(s * 0.35, -0.12, -0.90), 0, 0.0024, 0);
    // Flying and landing wires.
    const wa = wr.clone().add(V(0, -0.07, 0)), wb = wr.clone().add(V(0, 0.07, 0)), f7 = wing(s, 8, 0.5).add(V(0, 0.02, 0)), f7b = wing(s, 8, 0.5).add(V(0, -0.05, 0)), r4 = wing(s, 4, 0.6);
    rope(wa, 1, KEEL.clone(), 0, 0.0034); rope(r4.clone().add(V(0, -0.075, 0)), 1, KEEL.clone(), 0, 0.003); rope(f7b, 1, KEEL.clone(), 0, 0.0028);
    rope(wb, 1, MAST.clone(), 0, 0.0032); rope(r4.clone().add(V(0, 0.012, 0)), 1, MAST.clone(), 0, 0.0028); rope(f7, 1, MAST.clone().add(V(0, -0.04, 0)), 0, 0.0026);
    rope(wing(s, 9.9, 0.86).add(V(0, 0.01, 0)), 1, MAST.clone().add(V(0, -0.08, 0)), 0, 0.0022);
    // Warping lines run from the hand grip bar out to the last fingers, over a pulley; tail lines run aft.
    wire(V(s * 0.27, -0.05, -1.22), 4, wing(s, 4, 0.985).add(V(0, -0.05, 0)), 1, 0.002, 0.03); wire(wing(s, 4, 0.985).add(V(0, -0.05, 0)), 1, wing(s, 7, 0.97).add(V(0, -0.02, 0)), 1, 0.002, 0.01);
    wire(V(s * 0.31, -0.02, 0.46), 0, tail(s * 2.2, 0.62).add(V(0, 0.03, 0)), 2, 0.002, 0.015); wire(V(s * 0.31, -0.04, 0.46), 0, tail(s * 2.2, 0.62).add(V(0, -0.03, 0)), 2, 0.002, 0.02);
    for (const [p, a] of [[V(s * 0.31, -0.03, 0.47), V(1, 0, 0)], [wing(s, 4, 0.985).add(V(0, -0.05, 0)), V(0.2, 1, 0)]]) k.turn(p.clone().addScaledVector(a.clone().normalize(), -0.012), a, [[0.004, -0.006], [0.02, -0.002], [0.024, 0.001], [0.024, 0.005], [0.018, 0.010], [0.018, 0.014], [0.024, 0.019], [0.024, 0.023], [0.02, 0.026], [0.004, 0.030]], { sides: 14, rig: p.x * s > 1 ? 1 : 0 });
  }
  rope(V(0, 0.34, -2.52), 0, MAST.clone(), 0, 0.003); rope(HINGE.clone().add(V(0, 0.07, -0.02)), 0, MAST.clone(), 0, 0.003); rope(HINGE.clone().add(V(0, -0.04, -0.02)), 0, KEEL.clone().add(V(0, 0.02, 0.5)), 0, 0.003); rope(V(0, -0.06, -2.3), 0, KEEL.clone(), 0, 0.003);
  wire(fin(3, 1), 0, tail(2, 0.9).add(V(0, 0.01, 0)), 2, 0.002); wire(fin(3, 1), 0, tail(-2, 0.9).add(V(0, 0.01, 0)), 2, 0.002);

  // Loose threads at the old tears and here and there along the hem, sewn in a little way up so that they stay put when the cloth bulges, and three lacing ends come undone at the rib tips.
  const rag = rng(5), loose = (s, u, v, len, r) => { const a = wing(s, u, v); wires.push({ a, b: a.clone().add(V((rag() - 0.5) * 0.10, -0.02 - rag() * 0.04, len)), ga: 1, gb: 1, r, sag: 0, thread: 0.1 + 0.9 * rag() }); };
  for (const s of [-1, 1]) for (const u of s > 0 ? [2.44, 2.57, 4.10, 6.46, 6.55, 8.92] : [1.08, 4.46, 4.58, 7.45, 7.55]) loose(s, u, 0.975, 0.16 + rag() * 0.18, 0.0007 + rag() * 0.0006);
  for (const [s, u] of [[1, 3], [-1, 2], [-1, 6]]) loose(s, u, 0.996, 0.26 + rag() * 0.16, 0.0030);

  // Prow: the two rails run together and curl up like the neck of a lute.
  k.tube(curve([V(0, 0.0, -2.28), V(0, 0.03, -2.45), V(0, 0.13, -2.57), V(0, 0.27, -2.59), V(0, 0.37, -2.52), V(0, 0.385, -2.43), V(0, 0.34, -2.385), V(0, 0.295, -2.41)], 34), { r: t => { const q = mix(0.030, 0.0085, t ** 0.8); return [q * 0.8, q]; }, sides: 10, e: 0.8, up: V(1, 0, 0) });
  k.turn(V(0, -0.012, -2.23), V(0, 0.18, -1), [[0.034, 0], [0.041, 0.004], [0.043, 0.012], [0.040, 0.02], [0.0375, 0.026], [0.0345, 0.12], [0.038, 0.126], [0.038, 0.14], [0.03, 0.146]], { sides: 16 });
  k.turn(V(-0.016, 0.335, -2.425), V(1, 0, 0), [[0.0005, -0.004], [0.012, -0.003], [0.017, 0], [0.017, 0.032], [0.012, 0.035], [0.0005, 0.036]], { sides: 12 });
  // Bent-ash hoops: the front one carries the wing roots and the mast, the rear one closes the cradle.
  const hoop = (z, top, w, lean, q) => k.tube(curve([V(-0.352, -0.13, z), V(-0.40, 0.03, z + lean * 0.3), V(-w, 0.20, z + lean * 0.6), V(-w * 0.62, top - 0.09, z + lean), V(0, top, z + lean * 1.1), V(w * 0.62, top - 0.09, z + lean), V(w, 0.20, z + lean * 0.6), V(0.40, 0.03, z + lean * 0.3), V(0.352, -0.13, z)], 48), { r: [q * 1.4, q * 0.72], sides: 10, e: 0.5, up: V(0, 0, 1) });
  hoop(-1.04, 0.66, 0.405, 0.05, 0.0195); hoop(0.42, 0.41, 0.36, 0.06, 0.016);
  // Ridge pole between the hoops, off centre of the pilot's back, and the wing root rails.
  for (const s of [-1, 1]) { k.tube(curve([V(s * 0.395, 0.17, -1.04), V(s * 0.40, 0.21, -0.5), V(s * 0.375, 0.19, 0.1), V(s * 0.355, 0.17, 0.44), V(s * 0.25, 0.14, 0.95), V(s * 0.046, 0.118, 1.60)], 28), { r: t => [mix(0.015, 0.010, t), mix(0.018, 0.011, t)], sides: 9, e: 0.7 });
    k.tube(line(V(s * 0.36, -0.11, -0.3), V(s * 0.392, 0.2, -0.3), 5), { r: [0.009, 0.013], sides: 8, up: V(0, 0, 1) }); k.tube(line(V(s * 0.24, -0.03, 0.88), V(s * 0.265, 0.135, 0.9), 5), { r: [0.008, 0.011], sides: 8, up: V(0, 0, 1) }); }
  // Mast: a tapered streamlined post on a brass step, with a turned cap that gathers the wires.
  k.tube(line(V(0, 0.68, -0.965), MAST.clone().add(V(0, -0.02, 0)), 16), { r: t => { const q = 0.55 + 0.45 * Math.sin(Math.PI * mix(0.22, 0.86, t)); return [0.0205 * q, 0.036 * q]; }, sides: 12, up: V(0, 0, 1) });
  { const d = MAST.clone().sub(V(0, 0.68, -0.965)).normalize(); k.turn(V(0, 0.665, -0.97), d, [[0.05, -0.006], [0.056, 0], [0.056, 0.008], [0.045, 0.014], [0.034, 0.022], [0.031, 0.075], [0.035, 0.08], [0.035, 0.09], [0.024, 0.094]], { sides: 16 }); for (let j = 0; j < 6; j++) { const a = j / 6 * Math.PI * 2; k.rivet(V(Math.cos(a) * 0.047, 0.680 - Math.sin(a) * 0.0001, -0.965 + Math.sin(a) * 0.047), d, 0.0055); }
    k.turn(MAST.clone().addScaledVector(d, -0.10), d, [[0.018, 0], [0.025, 0.004], [0.025, 0.012], [0.021, 0.018], [0.020, 0.06], [0.034, 0.066], [0.038, 0.074], [0.038, 0.084], [0.030, 0.092], [0.034, 0.100], [0.034, 0.112], [0.022, 0.120], [0.012, 0.130], [0.015, 0.142], [0.013, 0.154], [0.0005, 0.162]], { sides: 16 }); }
  // Under the belly: a sprung landing skid on two pylons.
  k.tube(curve([V(0, -0.04, -2.26), V(0, -0.27, -1.9), V(0, -0.52, -1.35), V(0, -0.64, -0.7), V(0, -0.64, -0.1), V(0, -0.52, 0.45), V(0, -0.36, 0.8), V(0, -0.30, 0.92)], 34), { r: t => [0.024, 0.012 + 0.004 * Math.sin(Math.PI * t)], sides: 10, e: 0.65 });
  for (const s of [-1, 1]) for (const [z, w] of [[-0.95, 0.35], [-0.1, 0.355]]) k.tube(line(V(s * w, -0.13, z), V(s * 0.018, -0.63, z * 0.8 - 0.02), 6), { r: [0.009, 0.0155], sides: 9, up: V(0, 0, 1) });
  k.turn(KEEL.clone().add(V(0, -0.012, 0)), V(0, 1, 0), [[0.0005, -0.016], [0.02, -0.014], [0.034, -0.006], [0.036, 0.002], [0.036, 0.024], [0.028, 0.034], [0.014, 0.05], [0.0005, 0.052]], { sides: 14 });
  // Slats and the leather hammock the pilot lies in.
  for (let j = 0; j < 7; j++) { const z = mix(-1.0, 0.36, j / 6), w = 0.35 - 0.05 * smooth(-0.2, 0.5, z); k.tube(curve([V(-w, -0.115 + 0.05 * smooth(0, 0.6, z), z), V(0, -0.155 + 0.05 * smooth(0, 0.6, z), z), V(w, -0.115 + 0.05 * smooth(0, 0.6, z), z)], 8), { r: [0.019, 0.007], sides: 8, e: 0.6 }); }
  // Hand bar and foot bar.
  k.tube(curve([V(-0.33, -0.09, -1.17), V(-0.27, -0.05, -1.22), V(0, -0.03, -1.25), V(0.27, -0.05, -1.22), V(0.33, -0.09, -1.17)], 16), { r: [0.013, 0.013], sides: 9, rig: RIG.BAR });
  for (const s of [-1, 1]) { k.whip(V(s * 0.30, -0.068, -1.20), V(s * 0.16, -0.036, -1.238), 0.0155, { turns: 13, cord: 0.0052, rig: RIG.BAR, mat: MAT.TAN }); }
  k.tube(line(V(-0.235, -0.045, 0.832), V(0.235, -0.045, 0.832), 6), { r: [0.012, 0.012], sides: 8 }); for (const s of [-1, 1]) k.turn(V(s * 0.250, -0.045, 0.832), V(-s, 0, 0), [[0.0005, -0.006], [0.014, -0.004], [0.018, 0], [0.018, 0.02], [0.0135, 0.026]], { sides: 10 });
  // Boom with brass bands, and the tail hinge.
  k.tube(curve([V(0, 0.09, 1.25), V(0, 0.095, 1.8), V(0, 0.11, 2.2), V(0, 0.13, 2.47)], 16), { r: t => [mix(0.044, 0.026, t), mix(0.050, 0.028, t)], sides: 12, e: 0.85 });
  for (const [z, q] of [[1.56, 0.0485], [1.94, 0.043], [2.30, 0.034]]) k.turn(V(0, 0.092 + 0.022 * smooth(1.6, 2.4, z), z), V(0, 0.03, 1), [[q * 0.92, 0], [q * 1.12, 0.002], [q * 1.16, 0.006], [q * 1.12, 0.010], [q * 1.05, 0.013], [q * 1.05, 0.034], [q * 1.12, 0.037], [q * 1.16, 0.041], [q * 1.12, 0.045], [q * 0.92, 0.047]], { sides: 16 });
  k.turn(V(0, 0.09, 1.30), V(0, 0, -1), [[0.047, 0], [0.055, 0.004], [0.055, 0.03], [0.050, 0.036], [0.050, 0.052], [0.038, 0.064], [0.018, 0.070], [0.0004, 0.072]], { sides: 16 });
  k.tube(curve([V(-0.150, 0.012, 1.33), V(-0.06, 0.036, 1.33), V(0.06, 0.036, 1.33), V(0.150, 0.012, 1.33)], 10), { r: [0.017, 0.011], sides: 8, e: 0.65 });
  for (const z of [1.70, 1.31]) k.whip(V(0, 0.088, z), V(0, 0.094, z + 0.10), z > 1.5 ? 0.052 : 0.056, { turns: 13, cord: 0.0042 });
  k.turn(HINGE.clone().add(V(-0.05, 0, 0)), V(1, 0, 0), [[0.0005, -0.012], [0.012, -0.01], [0.016, -0.004], [0.016, 0.004], [0.027, 0.008], [0.029, 0.012], [0.029, 0.034], [0.025, 0.038], [0.025, 0.062], [0.029, 0.066], [0.029, 0.088], [0.027, 0.092], [0.016, 0.096], [0.016, 0.104], [0.012, 0.11], [0.0005, 0.112]], { sides: 14, ...T });
  for (let r = -3; r <= 3; r++) { const path = []; for (let i = 0; i <= 16; i++) { const v = i / 16, p = tail(r, Math.min(v, 1), -0.013); path.push(p); } const m = Math.abs(r) === 3; k.tube(path, { r: t => { const q = mix(m ? 0.0145 : 0.011, 0.005, t); return [q, q]; }, sides: 8, ...T, ao: 0.8, under });
    const e = path.at(-1), d = e.clone().sub(path.at(-2)).normalize(); k.turn(e.addScaledVector(d, -0.03), d, [[0.0055, 0], [0.0075, 0.002], [0.0075, 0.028], [0.004, 0.034], [0.0003, 0.035]], { sides: 8, ...T }); }
  // The tail's own leading spar: one bent stave from tip to tip through the hinge.
  for (const s of [-1, 1]) { const path = []; for (let i = 0; i <= 18; i++) path.push(tail(s * i / 6, 0, -0.0145)); k.tube(path, { r: t => { const q = mix(0.0165, 0.009, t); return [q, q]; }, sides: 9, ...T, ao: 0.8, under }); }
  { const path = []; for (let i = -3; i <= 3; i++) path.push(tail(i, 0.56, -0.026)); k.tube(curve(path, 24), { r: [0.0085, 0.0075], sides: 8, ...T, ao: 0.75, under }); }
  // Fin ribs.
  for (let r = 0; r <= 3; r++) { const path = []; for (let i = 0; i <= 12; i++) path.push(fin(r, i / 12 * 1.015)); k.tube(path, { r: t => { const q = mix(r === 0 ? 0.013 : 0.0105, 0.0055, t); return [q, q]; }, sides: 8, under }); k.turn(fin(r, 1.0), fin(r, 1).sub(fin(r, 0.95)), [[0.006, -0.02], [0.009, -0.016], [0.009, 0.012], [0.004, 0.022], [0.0003, 0.024]], { sides: 8 }); }
  // Goggles: two turned cups with bevelled rims and domed glass.
  for (const s of [-1, 1]) { const e = V(EYES.x * s, EYES.y, EYES.z), d = V(s * 0.16, -0.02, -1), P = { sides: 18, rig: RIG.PILOT }; k.turn(e, d, [[0.030, -0.022], [0.030, 0.004], [0.0325, 0.007], [0.0325, 0.013], [0.030, 0.016], [0.025, 0.016], [0.0235, 0.012]], P); k.turn(e, d, [[0.0245, 0.012], [0.018, 0.0155], [0.009, 0.0175], [0.0003, 0.018]], { ...P, sides: 14, mat: MAT.GLASS }); }
  k.turn(V(-0.008, EYES.y, EYES.z - 0.006), V(1, 0, 0), [[0.0005, -0.001], [0.006, 0], [0.006, 0.016], [0.0005, 0.017]], { sides: 7, rig: RIG.PILOT });
  // Leather: straps are laid on the finished body by casting rays at it.
  if (!lite) { const out = V(), lay = (pts, mid, w, close, m = MAT.TAN) => { // each point turns the strap's flat side to the body
      const n = pts.length, o = k.count, up = V(), t = V(), sd = V(), rim = [[-1, -0.3, -1, 0], [-1, 0.75, -0.8, 0.6], [-0.8, 1, 0, 1], [0.8, 1, 0, 1], [1, 0.75, 0.8, 0.6], [1, -0.3, 1, 0]]; k.next();
      for (let i = 0; i < n; i++) { const a = pts[close ? (i + n - 1) % n : Math.max(i - 1, 0)], b = pts[close ? (i + 1) % n : Math.min(i + 1, n - 1)]; t.copy(b).sub(a).normalize(); mid(pts[i], up); up.addScaledVector(t, -up.dot(t)).normalize(); sd.crossVectors(t, up);
        for (const [x, y, nx, ny] of rim) { out.copy(pts[i]).addScaledVector(sd, x * w).addScaledVector(up, y * 0.006); k.vert(out.x, out.y, out.z, sd.x * nx + up.x * ny, sd.y * nx + up.y * ny, sd.z * nx + up.z * ny, i * 0.02, x * w, m, RIG.PILOT, 0.85); } }
      for (let i = 0; i < (close ? n : n - 1); i++) for (let j = 0; j < 5; j++) { const a = o + i * 6 + j, b = o + ((i + 1) % n) * 6 + j; k.i.push(a, a + 1, b, b, a + 1, b + 1); } };
    const buckle = (p, up, along, w) => { const f = V().crossVectors(up, along).normalize(); k.plate(p.clone().addScaledVector(up, 0.008), along, f, oval(w * 0.8, w * 1.25, 12, 0.45), 0.005, { rig: RIG.PILOT, bevel: 0.0014 }); };
    const ring = (part, x, y, z, n, w, far, tilt = 0, m = MAT.TAN) => { const pts = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push(meet(part, r => [x + Math.cos(a) * r, y + Math.sin(a) * r, z + tilt * Math.sin(a) * r], far)); } lay(pts, (p, u) => u.set(p.x - x, p.y - y, 0), w, true, m); return pts; };
    const belt = ring(0, 0, 0.10, -0.125, 30, 0.020, 0.3); buckle(belt[8], V(-0.1, 1, 0).normalize(), V(1, 0, 0), 0.020);
    for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 18; i++) { const t = i / 18, x = s * mix(0.140, -0.105, t), z = mix(-0.71, -0.145, t); pts.push(meet(0, r => [x, r, z], 0.42)); pts[i].y += s > 0 ? 0.004 : 0; } lay(pts, (p, u) => u.set(p.x * 0.8, 1, 0), 0.0175, false); }
    k.turn(meet(0, r => [0, r, -0.387], 0.42).add(V(0, 0.005, 0)), V(0, 1, 0), [[0.018, -0.002], [0.030, 0.000], [0.032, 0.004], [0.030, 0.008], [0.022, 0.010], [0.014, 0.0125], [0.0004, 0.0135]], { sides: 16, rig: RIG.PILOT });
    for (const s of [-1, 1]) { const x = (s > 0 ? 0.125 : 0.110) * s; ring(3, x, 0.079, 0.486, 16, 0.012, 0.13, 0, MAT.DARK); for (const z of [0.560, 0.642]) { const q = ring(3, x, 0.08, z, 16, 0.0085, 0.13, 0.12, MAT.DARK)[4]; buckle(q, V(0, 1, 0), V(1, 0, 0), 0.0095); } }
    const band = []; for (let i = 0; i <= 20; i++) { const a = mix(-0.62, Math.PI + 0.62, i / 20); band.push(meet(1, r => { const z = Math.sin(a) * r; return [Math.cos(a) * r, 0.337 + 0.32 * Math.max(z, -0.02), -0.945 + z]; }, 0.2)); } lay(band, (p, u) => u.set(p.x, 0, p.z + 0.945), 0.0125, false); }
  // Instruments: a brass compass on the prow, a bedroll lashed behind the legs, a coil of line.
  k.turn(V(0, -0.02, -1.86), V(0, 1, 0.25), [[0.03, -0.03], [0.055, -0.02], [0.062, -0.01], [0.062, 0.022], [0.068, 0.026], [0.070, 0.032], [0.066, 0.038], [0.056, 0.040], [0.052, 0.036]], { sides: 20 }); k.turn(V(0, -0.02, -1.86), V(0, 1, 0.25), [[0.054, 0.036], [0.04, 0.043], [0.02, 0.047], [0.0005, 0.048]], { sides: 16, mat: MAT.GLASS });
  return { kit: k, wires };
}
