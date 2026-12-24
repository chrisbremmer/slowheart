// The creature's fins, flukes and back ribbon as something to fly against: flat panels hung on the joints the creature's motion writes.
// Read from the same numbers the fins are drawn from (motion.extra: per fin a row of joints and a row of chord directions), so they never part.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './maths.js';
import { FINS, FIN_NODES } from '../creature/motion.js';

// By kind (pectoral, pelvic, fluke): widest chord, how much of it lies ahead of the spar, half the thickness at the root. As in creature/fins.js, outline().
const CHORD = [60, 36, 96], AHEAD = [0.30, 0.28, 0.45], THICK = [5, 2.5, 4], COUNT = FINS.length * 2, FAR = 420;
const wide = (kind, u) => CHORD[kind] * Math.max(0, 1 - u ** 2) ** 0.75;

export class Fins {
  constructor() {
    this.old = new Float32Array(COUNT * FIN_NODES * 3); this.vel = new Float32Array(COUNT * FIN_NODES * 3); this.known = false;
    this.hit = { distance: Infinity, kind: 'fin', s: 0.5, theta: 0, normal: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3() };
  }
  reset() { this.known = false; this.vel.fill(0); }
  // Once per step: how fast each joint moves. The first step after a start knows nothing yet and says: not at all.
  step(motion, h) {
    const E = motion?.extra; this.E = E; if (!E) return; const W = this.W = motion.W * 4, k = this.known ? 1 / h : 0;
    for (let i = 0, o = 0; i < COUNT; i++) for (let n = 0, x = (2 + i * 2) * W; n < FIN_NODES; n++, x += 4) for (let c = 0; c < 3; c++, o++) { this.vel[o] = (E[x + c] - this.old[o]) * k; this.old[o] = E[x + c]; }
    this.known = true;
  }
  // The nearest panel to p, or null when none is near.
  nearest(p) {
    const E = this.E, H = this.hit; if (!E) return null; let best = FAR, found = false;
    for (let i = 0; i < COUNT; i++) {
      const row = (2 + i * 2) * this.W, kind = i >> 1; { const x = E[row] - p.x, y = E[row + 1] - p.y, z = E[row + 2] - p.z, r = FINS[kind].len + 60 + best; if (x * x + y * y + z * z > r * r) continue; }
      for (let n = 0; n < FIN_NODES - 1; n++) {
        const a = row + n * 4, b = a + 4, c = a + this.W, dx = E[b] - E[a], dy = E[b + 1] - E[a + 1], dz = E[b + 2] - E[a + 2], px = p.x - E[a], py = p.y - E[a + 1], pz = p.z - E[a + 2], t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1), u = (n + t) / (FIN_NODES - 1), w = wide(kind, u);
        const cx = lerp(E[c], E[c + 4], t), cy = lerp(E[c + 1], E[c + 5], t), cz = lerp(E[c + 2], E[c + 6], t), qx = px - dx * t, qy = py - dy * t, qz = pz - dz * t, v = clamp(qx * cx + qy * cy + qz * cz, -w * AHEAD[kind], w * (1 - AHEAD[kind]));
        const ex = qx - cx * v, ey = qy - cy * v, ez = qz - cz * v, l = Math.hypot(ex, ey, ez), d = l - THICK[kind] * (1 - 0.8 * u); if (d >= best) continue;
        best = d; found = true; H.distance = d; H.s = FINS[kind].s; if (l > 1e-3) H.normal.set(ex / l, ey / l, ez / l); const o = (i * FIN_NODES + n) * 3, V = this.vel; H.velocity.set(lerp(V[o], V[o + 3], t), lerp(V[o + 1], V[o + 4], t), lerp(V[o + 2], V[o + 5], t));
      }
    }
    return found ? H : null;
  }
  // Where on the way from a to b a panel stands in it, 0..1, or 1 when none does. Panels count as a little larger than they are.
  blocks(a, b, grow = 4) {
    const E = this.E; if (!E) return 1; let first = 1; const gx = b.x - a.x, gy = b.y - a.y, gz = b.z - a.z, reach = Math.hypot(gx, gy, gz) + 60;
    for (let i = 0; i < COUNT; i++) {
      const row = (2 + i * 2) * this.W, kind = i >> 1; { const x = E[row] - a.x, y = E[row + 1] - a.y, z = E[row + 2] - a.z, r = FINS[kind].len + reach; if (x * x + y * y + z * z > r * r) continue; }
      for (let n = 0; n < FIN_NODES - 1; n++) {
        const p = row + n * 4, c = p + this.W, dx = E[p + 4] - E[p], dy = E[p + 5] - E[p + 1], dz = E[p + 6] - E[p + 2], cx = E[c], cy = E[c + 1], cz = E[c + 2], nx = dy * cz - dz * cy, ny = dz * cx - dx * cz, nz = dx * cy - dy * cx, den = nx * gx + ny * gy + nz * gz; if (Math.abs(den) < 1e-6) continue;
        const t = (nx * (E[p] - a.x) + ny * (E[p + 1] - a.y) + nz * (E[p + 2] - a.z)) / den; if (t <= 0 || t >= first) continue;
        const x = a.x + gx * t - E[p], y = a.y + gy * t - E[p + 1], z = a.z + gz * t - E[p + 2], l = Math.hypot(dx, dy, dz), s = (x * dx + y * dy + z * dz) / l; if (s < -grow || s > l + grow) continue;
        const w = wide(kind, clamp((n + s / l) / (FIN_NODES - 1), 0, 1)), v = x * cx + y * cy + z * cz; if (v > -w * AHEAD[kind] - grow && v < w * (1 - AHEAD[kind]) + grow) first = t;
      }
    }
    return first;
  }
}

// The ribbon down the back: hit is what creature.project() said about p. Turns it into the distance to the ribbon when that is nearer.
const RIBBON = s => 38 * smooth(0.42, 0.54, s) * (1 - smooth(0.90, 0.98, s));
export function ribbon(hit, spine, frame, out) {
  const H = RIBBON(hit.s), d = hit.distance; if (H < 4 || d > H + 60 || d < 0 || Math.abs(hit.theta) > 1.2 || !spine.frame) return null;
  spine.frame(hit.s, frame); const r = 50 * (1.1 - hit.s) + d, x = Math.sin(hit.theta) * r, up = Math.max(0, d - H * 0.8), l = Math.hypot(x, up) - 1.5; if (l >= d) return null; const sg = x < 0 ? -1 : 1, k = 1 / Math.max(Math.hypot(x, up), 1e-3);
  out.distance = l; out.s = hit.s; out.theta = hit.theta; out.velocity.copy(hit.velocity); out.normal.copy(frame.right).multiplyScalar(up > 0 ? x * k : sg).addScaledVector(frame.up, up * k).normalize(); return out;
}
