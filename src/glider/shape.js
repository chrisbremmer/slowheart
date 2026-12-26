// The lines of the craft. Nose toward -Z, right wing toward +X, metres. Everything that touches cloth asks these functions.
// The wing: six straight ribs out to a brass wrist, then four fingers and the curved leading spar fan out from it like a hand.
import { V, crAt, clamp, smooth, mix } from './kit.js';
export const RIBS = 11, WRIST = 5, TIP = 10;
const AX = [0.40, 0.86, 1.32, 1.78, 2.24, 2.70], AZ = [-1.04, -1.20, -1.31, -1.38, -1.42, -1.42];
const BX = [0.34, 0.90, 1.45, 2.00, 2.56, 3.10, 3.66, 4.20, 4.66, 5.00, 5.24], BZ = [1.02, 1.16, 1.25, 1.32, 1.38, 1.40, 1.36, 1.24, 1.02, 0.70, 0.26];
const GX = [0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4], GY = [0.20, 0.50, 0.84, 1.11, 1.28, 1.41, 1.56]; // rises all the way out, so that from behind the wing shows its cloth, not its edge
// Nothing sits quite where it was drawn: how far each rib is off at the spar and at the free edge, in metres, right wing and left.
const off = (base, d) => base.map((x, i) => x + d[i]), HAND = {
  1: { ax: off(AX, [0, -0.025, 0.040, -0.030, 0.030, 0]), bx: off(BX, [0, -0.045, 0.060, -0.040, 0.065, 0, 0.060, -0.045, 0.040, -0.020, 0]), bz: off(BZ, [0, 0.030, -0.025, 0.040, -0.030, 0.020, -0.035, 0.025, -0.025, 0.020, 0]) },
  '-1': { ax: off(AX, [0, 0.035, -0.020, 0.030, -0.040, 0]), bx: off(BX, [0, 0.055, -0.035, 0.050, -0.055, 0, -0.045, 0.060, -0.030, 0.020, 0]), bz: off(BZ, [0, -0.020, 0.035, -0.030, 0.035, -0.025, 0.030, -0.030, 0.020, -0.020, 0]) } };
export const gull = x => crAt(GY, clamp(Math.abs(x) / 0.9, 0, 5.999));
const CUT = [1.30, 0.66, 1.52, 0.84, 1.18, 1.40, 0.60, 1.26, 0.74, 1]; // cut by hand: no two hollows alike
const TORN = { 2: 0.055, 6: 0.075, '-4': 0.070, '-7': 0.050 }; // old tears in the free edge, hemmed again: bay (left side negative) and depth
const LEAN = [0.16, -0.26, 0.19, 0.32, -0.16, 0.22, -0.32, 0.13, -0.22, 0]; // and none deepest right in its middle
export const scoop = (u, side = 1) => { const b = Math.min(Math.floor(u), 9), a = u - Math.floor(u), h = a + LEAN[side > 0 ? b : 8 - b < 0 ? 9 : 8 - b] * a * (1 - a) * 1.6; return 4 * h * (1 - h) * (u > 9 ? 0.10 : u > 5 ? 0.085 : 0.055) * CUT[side > 0 ? b : (b * 7 + 3) % 10] + (TORN[side * b] || 0) * Math.max(0, 1 - Math.abs(a - 0.5) * 6) + 0.006 * (1 + Math.sin(u * 9.7 + side * 2)); }; // the free edge is cut in hollows between ribs
// Same as wing(), but v ignores the hollows, so lines of equal v run straight across the ribs.
export const span = (side, u, v, lift) => wing(side, u, Math.min(v / (1 - scoop(u, side)), 1), lift);
// u runs across the ribs (integers sit on a rib), v from the leading edge to the trailing edge.
export function wing(side, u, v, lift = 0) {
  const k = Math.min(u, WRIST), o = HAND[side], ax = crAt(o.ax, k), az = crAt(AZ, k), bx = crAt(o.bx, u), bz = crAt(o.bz, u);
  const bay = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2); v *= 1 - scoop(u, side); const f = clamp((u - WRIST) / 5, 0, 1), bow = 0.34 * f * f * Math.sin(Math.PI * Math.pow(v, 0.85)) + 0.05 * f * Math.sin(Math.PI * v);
  const dx = (bx - ax) / bay, dz = (bz - az) / bay, x = ax + (bx - ax) * v + dz * bow, z = az + (bz - az) * v - dx * bow;
  const camber = bay * (1 - 0.72 * f) * 0.30 * v * Math.pow(1 - v, 1.35) * (1 + 0.2 * (1 - v)), drop = v * bay * 0.055 * (1 - f * 0.8);
  return V(side * x, gull(x) + camber - drop + 0.10 * f * v * v + lift, z);
}
export function wingNormal(side, u, v) { const e = 0.012, a = wing(side, clamp(u - e, 0, TIP), v), b = wing(side, clamp(u + e, 0, TIP), v), c = wing(side, u, clamp(v - e, 0, 1)), d = wing(side, u, clamp(v + e, 0, 1)); if (v < 0.03 && u >= WRIST) return wingNormal(side, u, 0.04); return b.sub(a).multiplyScalar(side).cross(d.sub(c)).negate().normalize(); }

// The tail: a fluke. A leading spar swept back to each tip, ribs running aft from it side by side, a notch in the middle.
// u is -3..3 with a rib at every whole number, v runs from the spar to the free edge.
export const HINGE = V(0, 0.13, 2.46);
export function tail(u, v, lift = 0) {
  const w = Math.min(Math.abs(u) / 3, 1), s = Math.sign(u), a = Math.abs(u) - Math.floor(Math.abs(u)), x0 = 1.30 * w, z0 = 0.05 + 0.13 * w + 0.60 * Math.pow(w, 2.3);
  const x1 = x0 + 0.15 * w * w, z1 = 0.70 + 0.62 * w * (1 - 0.42 * w), k = v * (1 - 0.22 * a * (1 - a) * (1 - 0.4 * w)), chord = z1 - z0, x = x0 + (x1 - x0) * k;
  return V(s * x, HINGE.y + 0.34 * x + 0.07 * chord * Math.sin(Math.PI * Math.pow(k, 0.8)) + lift, HINGE.z + z0 + chord * k);
}
export function tailNormal(u, v) { const e = 0.02; v = clamp(v, 0.06, 0.97); const a = tail(u - e, v), b = tail(u + e, v), c = tail(u, v - e), d = tail(u, v + e); return b.sub(a).cross(d.sub(c)).negate().normalize(); }
// The fin: a small lateen sail standing on the boom.
export function fin(u, v) { // u 0..3 from the foremost rib to the last, v from the boom up
  const z = 1.62 + u * 0.24, top = [0.14, 0.42, 0.66, 0.80], h = crAt(top, u) * (1 - 0.0 * u), a = u - Math.floor(u), k = v * (1 - 0.16 * a * (1 - a));
  return V(0.0, 0.10 + 0.012 * u + h * k, z + k * (0.30 + 0.12 * u) + 0.02 * Math.sin(Math.PI * k));
}
export { mix, smooth };
