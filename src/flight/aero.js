// The wing. Accelerations of a light glider in "game air": everything is a real flight equation, but gravity is 2.5 times
// stronger. That is the same as real flight played 1.6 times faster: at 62 m/s a 60 degree bank turns at 40 degrees a second
// and 300 m of height is worth 150 m/s, while every ratio between turn, load, height and speed stays true.
import { DEG, clamp } from './spring.js';
export const G = 25, CRUISE = 62;
export const ALPHA_1G = 4.2 * DEG;         // angle of attack that carries 1 g at cruise
export const CL_MAX = 4.2, ALPHA_STALL = 19 * DEG;
const CD0 = 0.045, CDI = 0.026, CD_SLIP = 1.6, CY = 3.0, FAST = 175;

export const pressure = V => (V / CRUISE) * (V / CRUISE);
// Lift coefficient, 1 = carries the weight at cruise. Straight, then rounds over; past the stall it sags instead of breaking.
export function lift(alpha) {
  const a = Math.abs(alpha) / ALPHA_1G, s = Math.sign(alpha), m = alpha < 0 ? CL_MAX * 0.6 : CL_MAX, k = a / m;
  const c = a / Math.pow(1 + k * k * k * k, 0.25); return s * (c - 0.6 * Math.max(0, a * ALPHA_1G / ALPHA_STALL - 1));
}
export function alphaFor(cl) { const m = cl < 0 ? CL_MAX * 0.6 : CL_MAX, k = clamp(Math.abs(cl) / m, 0, 0.93); return Math.sign(cl) * ALPHA_1G * k * m / Math.pow(1 - k * k * k * k, 0.25); }
// Load factor the wing can give at this speed with a little in hand, held under a limit the airframe likes.
export const loadAvailable = V => Math.min(4.6, 0.9 * CL_MAX * pressure(V));
// Drag in g. Shape drag grows with speed squared; the price of lift grows with load squared and shrinks with speed.
export function drag(V, load, slip, ground) {
  const q = pressure(V), over = Math.max(0, V - FAST) / 40;
  return q * (CD0 + CD_SLIP * slip * slip) + CDI * ground * load * load / Math.max(q, 0.3) + over * over * 0.8;
}
export const side = (V, slip) => pressure(V) * CY * slip;              // side force in g toward the nose
