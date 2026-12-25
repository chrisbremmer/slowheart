// Damped ropes hung from moving anchors, lying on a bent, moving body. No allocation while running.
// Every node keeps its own (s, theta) on the body, so one cheap linear lookup per step replaces a nearest-point search.
import { SPINE_N, BODY_LENGTH } from '../../core/shared.js';

const CARRY = 0.90, GRIP = 0.7; // share of the body's acceleration passed on; friction
const SWAY = 0.55, SOAK = 5; // how fast iron comes to rest against the body, per second: in air, and deep in the cloud where nobody sees it turn round
const NEAR = 2, BEND2 = 0.968, WIDE = 6, BEND6 = 0.84; // links jam against each other: least distance between nodes 2 and 6 apart, as a share of the chain between them
const N = SPINE_N, W = N * 4, TAU = Math.PI * 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x;

// Radius of the hide over (s, angle), sampled once from creature.surface(), so any body shape works.
export class HideTable {
  constructor(creature, ns = 384, nt = 96) {
    this.ns = ns; this.nt = nt; this.r = new Float32Array((ns + 1) * nt);
    const f = creature.spine.frame(0), ang = new Float32Array(nt), rad = new Float32Array(nt);
    for (let i = 0; i <= ns; i++) {
      const s = Math.min(0.9995, Math.max(0.0005, i / ns)); creature.spine.frame(s, f);
      for (let j = 0; j < nt; j++) {
        const p = creature.surface(s, j / nt * TAU - Math.PI).point.clone().sub(f.pos), x = p.dot(f.right), y = p.dot(f.up);
        ang[j] = Math.atan2(x, y); rad[j] = Math.hypot(x, y) / f.scale;
      }
      // The angle that comes back may differ from the theta asked for (flattened bodies): resample on true angles.
      for (let j = 0; j < nt; j++) {
        const want = j / nt * TAU - Math.PI; let a = -1, b = -1, da = 1e9, db = 1e9;
        for (let k = 0; k < nt; k++) { let q = ang[k] - want; q -= Math.round(q / TAU) * TAU; if (q <= 0 && -q < da) { da = -q; a = k; } if (q > 0 && q < db) { db = q; b = k; } }
        this.r[i * nt + j] = a < 0 ? rad[b] : b < 0 ? rad[a] : (rad[a] * db + rad[b] * da) / (da + db);
      }
    }
    this.R = 0; this.ds = 0; this.dt = 0;
  }
  // Bilinear radius and its slopes, left in this.R, this.ds (per unit s), this.dt (per radian).
  at(s, theta) {
    const { ns, nt, r } = this, fs = clamp(s, 0, 1) * ns, i = Math.min(fs | 0, ns - 1), u = fs - i;
    let ft = (theta + Math.PI) / TAU * nt; if (ft < 0) ft += nt; const j0 = Math.floor(ft), v = ft - j0, j = j0 % nt, k = (j + 1) % nt;
    const a = r[i * nt + j], b = r[i * nt + k], c = r[(i + 1) * nt + j], d = r[(i + 1) * nt + k];
    this.ds = ((c - a) * (1 - v) + (d - b) * v) * ns; this.dt = ((b - a) * (1 - u) + (d - c) * u) * nt / TAU;
    return this.R = (a * (1 - v) + b * v) * (1 - u) + (c * (1 - v) + d * v) * u;
  }
}

export class Ropes {
  // chains: [{ seg: Float32Array of segment lengths, clear: height of a resting chain's centre line }]
  constructor(spine, hide, chains) {
    this.spine = spine; this.hide = hide; this.old = new Float32Array(spine.data.length); let n = 0;
    this.chains = chains.map(c => { const o = { a: n, n: c.seg.length, clear: c.clear, pin: c.pin || null }; n += c.seg.length + 1; return o; });
    this.count = n; const F = () => new Float32Array(n);
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.z = new Float64Array(n);
    this.px = new Float64Array(n); this.py = new Float64Array(n); this.pz = new Float64Array(n);
    this.vx = F(); this.vy = F(); this.vz = F(); this.bx = F(); this.by = F(); this.bz = F(); this.dx = new Float64Array(n); this.dy = new Float64Array(n); this.dz = new Float64Array(n); this.lam = new Float64Array(n); this.up = new Float64Array(n); this.len = new Float64Array(n);
    this.s = new Float64Array(n); this.th = F(); this.h = F(); this.nx = F(); this.ny = F(); this.nz = F(); this.R = F(); this.seg = F();
    chains.forEach((c, k) => this.seg.set(c.seg, this.chains[k].a + 1));
    this.g = new Float64Array(16); this.anchor = new Float64Array(chains.length * 3); this.first = true; this.anchored = false; this.turn = 0;
    this.min2 = this._least(NEAR, BEND2); this.min6 = this._least(WIDE, BEND6);
  }
  _least(far, part) { const out = new Float64Array(this.count); for (const c of this.chains) for (let i = c.a + far; i <= c.a + c.n; i++) { let l = 0; for (let j = i - far + 1; j <= i; j++) l += this.seg[j]; out[i] = l * part; } return out; }
  // Body frame at s by linear interpolation of a spine table: g = pos 0-2, tan 3-5, up 6-8, right 9-11, metres per unit s, scale.
  _frame(d, s) {
    const f = clamp(s, 0, 1) * (N - 1), i = Math.min(f | 0, N - 2), t = f - i, u = 1 - t, a = i * 4, b = a + 4, g = this.g;
    g[0] = d[a] * u + d[b] * t; g[1] = d[a + 1] * u + d[b + 1] * t; g[2] = d[a + 2] * u + d[b + 2] * t; g[13] = d[a + 3] * u + d[b + 3] * t;
    let x = d[W + a] * u + d[W + b] * t, y = d[W + a + 1] * u + d[W + b + 1] * t, z = d[W + a + 2] * u + d[W + b + 2] * t, l = 1 / Math.sqrt(x * x + y * y + z * z);
    x *= l; y *= l; z *= l; g[3] = x; g[4] = y; g[5] = z;
    let p = d[2 * W + a] * u + d[2 * W + b] * t, q = d[2 * W + a + 1] * u + d[2 * W + b + 1] * t, r = d[2 * W + a + 2] * u + d[2 * W + b + 2] * t;
    const k = p * x + q * y + r * z; p -= k * x; q -= k * y; r -= k * z; l = 1 / Math.sqrt(p * p + q * q + r * r); p *= l; q *= l; r *= l;
    g[6] = p; g[7] = q; g[8] = r; g[9] = y * r - z * q; g[10] = z * p - x * r; g[11] = x * q - y * p;
    const ex = d[b] - d[a], ey = d[b + 1] - d[a + 1], ez = d[b + 2] - d[a + 2]; g[12] = Math.max(Math.sqrt(ex * ex + ey * ey + ez * ez) * (N - 1), 1);
    return g;
  }
  // Refresh a node's place on the body, height over the hide and the hide's normal.
  locate(i) {
    const g = this._frame(this.spine.data, this.s[i]);
    let dx = this.x[i] - g[0], dy = this.y[i] - g[1], dz = this.z[i] - g[2]; const al = dx * g[3] + dy * g[4] + dz * g[5];
    this.s[i] = clamp(this.s[i] - al / g[12], 0.002, 0.998); dx -= al * g[3]; dy -= al * g[4]; dz -= al * g[5];
    const a = dx * g[9] + dy * g[10] + dz * g[11], b = dx * g[6] + dy * g[7] + dz * g[8], r = Math.max(Math.sqrt(a * a + b * b), 1e-3), sn = a / r, cs = b / r, th = Math.atan2(a, b);
    const H = this.hide, R = H.at(this.s[i], th) * g[13], ka = H.ds * g[13] / g[12], kt = clamp(H.dt * g[13] / Math.max(R, 1), -1.5, 1.5);
    // Radial, minus the slope along the body (the tangent points to falling s) and round it.
    let nx = g[6] * cs + g[9] * sn, ny = g[7] * cs + g[10] * sn, nz = g[8] * cs + g[11] * sn; const kk = clamp(ka, -1.5, 1.5);
    nx += g[3] * kk - (g[9] * cs - g[6] * sn) * kt; ny += g[4] * kk - (g[10] * cs - g[7] * sn) * kt; nz += g[5] * kk - (g[11] * cs - g[8] * sn) * kt;
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); this.th[i] = th; this.R[i] = R; this.h[i] = (r - R) * l; this.nx[i] = nx * l; this.ny[i] = ny * l; this.nz[i] = nz * l;
  }
  // World point at a node's stored (s, theta) and height, on any spine table. Result in ox, oy, oz.
  _point(d, i, h) {
    const g = this._frame(d, this.s[i]), c = Math.cos(this.th[i]), n = Math.sin(this.th[i]), r = this.hide.at(this.s[i], this.th[i]) * g[13] + h;
    this.ox = g[0] + (g[6] * c + g[9] * n) * r; this.oy = g[1] + (g[7] * c + g[10] * n) * r; this.oz = g[2] + (g[8] * c + g[11] * n) * r;
  }
  // Lay every chain straight back along the hide from its anchor.
  reset(roots) { this.roots = roots; this.first = true; this.anchored = false; this.turn = 0; this._lay(roots); this._seat(); }
  _lay(roots) {
    this.chains.forEach((c, k) => {
      if (c.pin) { // from the ring to where it has grown in: one slack curve toward the belly, as long as the chain is
        let len = 0; for (let i = c.a + 1; i <= c.a + c.n; i++) len += this.seg[i]; const s0 = roots[k].s, t0 = roots[k].theta, [s1, t1] = c.pin, top = roots[k].height, D = Math.abs(s1 - s0) * BODY_LENGTH, R = this.hide.at((s0 + s1) / 2, (t0 + t1) / 2), side = Math.sign(t1 || 1), sag = 2 * Math.sqrt(Math.max(D * (len - Math.hypot(D, (t1 - t0) * R)), 0)) / Math.PI / R * side; let run = 0;
        for (let i = c.a; i <= c.a + c.n; i++) { run += this.seg[i]; const u = Math.min(run / len, 1), q = Math.min(run / (top * 2.2), 1), e = 1 - q * q * (3 - 2 * q); this.s[i] = s0 + (s1 - s0) * u; this.th[i] = t0 + (t1 - t0) * u + sag * Math.sin(Math.PI * u); this.h[i] = c.clear + (top - c.clear) * e; }
        return;
      }
      let s = roots[k].s; const top = roots[k].height; let run = 0;
      for (let i = c.a; i <= c.a + c.n; i++) {
        run += this.seg[i]; const q = Math.min(run / (top * 2.2), 1), e = 1 - q * q * (3 - 2 * q);
        this.s[i] = clamp(s, 0.002, 0.995); this.th[i] = roots[k].theta + Math.sin(run * 0.021 + k * 2.1) * 0.10 * Math.min(run / 40, 1); this.h[i] = c.clear + (top - c.clear) * e;
        s += this.seg[i] / BODY_LENGTH * (0.45 + 0.55 * q);
      }
    });
  }
  // Put nodes at their stored places, at rest against the body.
  _seat() {
    const d = this.spine.data;
    for (let i = 0; i < this.count; i++) {
      this._point(d, i, this.h[i]); this.x[i] = this.px[i] = this.ox; this.y[i] = this.py[i] = this.oy; this.z[i] = this.pz[i] = this.oz;
      this.locate(i);
    }
    // Hung in the air over a bent body the nodes are too near or too far apart: bring them together here, without speed. Left to the
    // next steps the chain would crack like a whip.
    const { x, y, z, px, py, pz } = this, dt = 1 / 120; this.grip = 0; this.vx.fill(0); this.vy.fill(0); this.vz.fill(0); this.bx.fill(0); this.by.fill(0); this.bz.fill(0);
    this.chains.forEach((c, k) => { const a = c.a, e = a + c.n, l = c.pin ? e - 1 : e; if (this.anchored) { const gx = this.anchor[k * 3] - x[a], gy = this.anchor[k * 3 + 1] - y[a], gz = this.anchor[k * 3 + 2] - z[a], m = c.n * 0.5; for (let i = a; i < a + m; i++) { const u = 1 - (i - a) / m, q = u * u * (3 - 2 * u); x[i] += gx * q; y[i] += gy * q; z[i] += gz * q; } }
      for (let n = 0; n < 30; n++) { this.turn ^= 1; for (let i = a; i <= e; i++) { px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; } if (n > 5 && n < 26) { this._jam(a, e, WIDE, this.min6, c.pin); this._jam(a, e, NEAR, this.min2, c.pin); } this._reach(a, e, c.pin); this._touch(a, l, c.clear, dt, true); }
      this._reach(a, e, c.pin); this._lengths(a, e, c.pin); for (let i = a; i <= e; i++) { px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; } });
    this.old.set(d); this.first = false; this.still = true; this.grip = GRIP;
  }
  // All link lengths of one chain at once: they form a tridiagonal system, solved directly, so a long chain neither stretches nor gains energy.
  _lengths(a, e, pin) { // pin: the far end is held too
    const { x, y, z, seg, dx, dy, dz, lam, up, len } = this, give = pin ? 0.012 : 1e-4; let X = x[a], Y = y[a], Z = z[a];
    for (let i = a + 1; i <= e; i++) { const qx = x[i] - X, qy = y[i] - Y, qz = z[i] - Z, l = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-6, r = 1 / l; X += qx; Y += qy; Z += qz; dx[i] = qx * r; dy[i] = qy * r; dz[i] = qz * r; len[i] = l; }
    let off = 0, u = 0, w = 0; // off: how this link pulls on the one before it
    for (let i = a + 1; i <= e; i++) {
      const m = 1 / ((i === a + 1 || (pin && i === e) ? 1 : 2) + give - off * u), next = i < e ? -(dx[i] * dx[i + 1] + dy[i] * dy[i + 1] + dz[i] * dz[i + 1]) : 0;
      lam[i] = w = (len[i] - seg[i] - off * w) * m; up[i] = u = next * m; off = next;
    }
    for (let i = e - 1; i > a; i--) lam[i] -= up[i] * lam[i + 1];
    for (let i = a + 1, z1 = pin ? e - 1 : e; i <= z1; i++) { const p = lam[i], q = i < e ? lam[i + 1] : 0, j = i < e ? i + 1 : i; x[i] += dx[j] * q - dx[i] * p; y[i] += dy[j] * q - dy[i] * p; z[i] += dz[j] * q - dz[i] * p; }
  }
  // Deep under the clouds nobody sees the chains: they ride along on the body just as they lie, and wake in time to hang freely when they come up.
  _deep(d) { for (let i = 16; i < 76; i += 4) if (d[i * 4 + 1] > -170) return false; return true; }
  _ride(d, dt) {
    const { x, y, z, px, py, pz, h } = this; for (let i = 0; i < this.count; i++) { px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; this._point(d, i, h[i]); x[i] = this.ox; y[i] = this.oy; z[i] = this.oz; }
    this.still = true;
  }
  // Two nodes `far` links apart come no closer than least[i], so a chain runs in curves, never in corners.
  _jam(a, e, far, least, pin) {
    const { x, y, z } = this;
    for (let i = a + far; i <= e; i++) {
      const p = i - far, min = least[i], dx = x[i] - x[p], dy = y[i] - y[p], dz = z[i] - z[p], l2 = dx * dx + dy * dy + dz * dz; if (l2 >= min * min) continue;
      const wp = p === a ? 0 : 1, wi = pin && i === e ? 0 : 1, l = Math.sqrt(l2) || 1e-6, f = (min - l) / l / Math.max(wp + wi, 1), m = i - (far >> 1);
      x[p] -= dx * f * wp; y[p] -= dy * f * wp; z[p] -= dz * f * wp; x[i] += dx * f * wi; y[i] += dy * f * wi; z[i] += dz * f * wi;
      if (far === 2) { const k = f * 0.9, ux = (x[i] + x[p]) * 0.5 - x[m], uy = (y[i] + y[p]) * 0.5 - y[m], uz = (z[i] + z[p]) * 0.5 - z[m], q = Math.min(k * 4, 0.5); x[m] += ux * q; y[m] += uy * q; z[m] += uz * q; } // and the joint between them gives way toward the straight line
    }
  }
  // The same from any start at all, however far off, but slower to settle: drawn along from one end, then from the other.
  _reach(a, e, pin) {
    const { x, y, z, seg } = this, pull = (i, j, l) => { const dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j], f = l / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6); x[i] = x[j] + dx * f; y[i] = y[j] + dy * f; z[i] = z[j] + dz * f; };
    if (pin) for (let i = e - 1; i > a; i--) pull(i, i + 1, seg[i + 1]); for (let i = a + 1, l = pin ? e - 1 : e; i <= l; i++) pull(i, i - 1, seg[i]);
  }
  // Whipped round so hard that the quick solution above left a corner or a stretched link?
  _wrong(a, e) {
    const { x, y, z, seg, min2 } = this;
    for (let i = a + 1; i <= e; i++) { const l = (x[i] - x[i - 1]) ** 2 + (y[i] - y[i - 1]) ** 2 + (z[i] - z[i - 1]) ** 2, s = seg[i]; if (l > 1.05 * s * s) return true; if (i > a + 1 && (x[i] - x[i - 2]) ** 2 + (y[i] - y[i - 2]) ** 2 + (z[i] - z[i - 2]) ** 2 < 0.93 * min2[i] * min2[i]) return true; }
    return false;
  }
  // Keep nodes on top of the hide, with friction against the skin's own movement at that very spot.
  _touch(a, e, clear, dt, first) {
    const { x, y, z, px, py, pz, bx, by, bz, h, nx, ny, nz } = this;
    for (let i = a + 1; i <= e; i++) {
      if (h[i] > clear + (first ? 6 : 1.2) && (!first || (i + this.turn) & 1)) continue; this.locate(i); // high ones take turns: they cannot come down that far in two steps
      const gap = h[i] - clear; if (gap > 0.03) continue;
      const push = Math.max(-gap, 0); x[i] += nx[i] * push; y[i] += ny[i] * push; z[i] += nz[i] * push; h[i] += push;
      let tx = x[i] - px[i] - bx[i] * dt, ty = y[i] - py[i] - by[i] * dt, tz = z[i] - pz[i] - bz[i] * dt; const k = tx * nx[i] + ty * ny[i] + tz * nz[i];
      tx -= k * nx[i]; ty -= k * ny[i]; tz -= k * nz[i]; const l = Math.sqrt(tx * tx + ty * ty + tz * tz); if (l < 1e-9) continue;
      const f = Math.min(1, this.grip * (push + 0.0002) / l); x[i] -= tx * f; y[i] -= ty * f; z[i] -= tz * f;
    }
  }
  step(dt) {
    if (!(dt > 0)) return; // no time, no motion: the speeds below are distances over dt
    const d = this.spine.data, o = this.old, m = 32 * 4, { x, y, z, px, py, pz, vx, vy, vz, seg, h } = this;
    this.turn ^= 1; const jump = Math.hypot(d[m] - o[m], d[m + 1] - o[m + 1], d[m + 2] - o[m + 2]) > 12 + 400 * dt;
    if (jump) { this.anchored = true; this._lay(this.roots); this._seat(); return; } // gone deep and come up elsewhere, out of sight
    if (this.asleep = this._deep(d)) { this._ride(d, dt); o.set(d); return; }
    const A = this.anchor, inv = 1 / dt, { bx: ex, by: ey, bz: ez } = this;
    if (this.still) { // just laid out: move along with the skin (its own speed table is wrong in the step of a jump)
      this.still = false; for (let i = 0; i < this.count; i++) { const hc = Math.min(h[i], 12); this._point(d, i, hc); const qx = this.ox, qy = this.oy, qz = this.oz; this._point(o, i, hc); vx[i] = ex[i] = (qx - this.ox) * inv; vy[i] = ey[i] = (qy - this.oy) * inv; vz[i] = ez[i] = (qz - this.oz) * inv; }
    }
    for (let k = 0; k < this.chains.length; k++) {
      const c = this.chains[k], a = c.a, e = a + c.n, pin = c.pin;
      px[a] = x[a]; py[a] = y[a]; pz[a] = z[a]; x[a] = A[k * 3]; y[a] = A[k * 3 + 1]; z[a] = A[k * 3 + 2];
      vx[a] = (x[a] - px[a]) * inv; vy[a] = (y[a] - py[a]) * inv; vz[a] = (z[a] - pz[a]) * inv;
      let lx = vx[a], ly = vy[a], lz = vz[a]; const mixv = 1 - Math.exp(-14 * dt);
      for (let i = a + 1; i <= e; i++) {
        // Joint friction: each link is slowed toward its neighbours. Air is thin for iron; the cloud sea is not.
        const j = i < e ? i + 1 : i, mx = (lx + vx[j]) * 0.5, my = (ly + vy[j]) * 0.5, mz = (lz + vz[j]) * 0.5; lx = vx[i]; ly = vy[i]; lz = vz[i];
        let ux = lx + (mx - lx) * mixv, uy = ly + (my - ly) * mixv, uz = lz + (mz - lz) * mixv;
        // Most of the body's own acceleration is passed straight on, so a hard turn swings the chain but does not fling it off.
        // Neighbours take turns, since the hide's own speed changes slowly from step to step.
        if ((i + this.turn) & 1) {
          const hc = Math.min(h[i], 12); this._point(d, i, hc); const qx = this.ox, qy = this.oy, qz = this.oz; this._point(o, i, hc);
          const wx = (qx - this.ox) * inv, wy = (qy - this.oy) * inv, wz = (qz - this.oz) * inv; const cx = wx - ex[i], cy = wy - ey[i], cz = wz - ez[i], hard = Math.min(Math.sqrt(cx * cx + cy * cy + cz * cz) * inv / 160, 1), k = CARRY + (1 - CARRY) * hard; ux += cx * k; uy += cy * k; uz += cz * k; ex[i] = wx; ey[i] = wy; ez[i] = wz;
        }
        const w = clamp((60 - y[i]) / 140, 0, 1), rest = Math.min((SWAY + SOAK * w * w) * dt, 0.5); ux += (ex[i] - ux) * rest; uy += (ey[i] - uy) * rest; uz += (ez[i] - uz) * rest;
        const q = 1 / (1 + (0.00038 + 0.0021 * w * w) * Math.sqrt(ux * ux + uy * uy + uz * uz) * dt);
        ux *= q; uy = uy * q - 9.81 * dt; uz *= q; px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; x[i] += ux * dt; y[i] += uy * dt; z[i] += uz * dt;
      }
      if (pin) { this.s[e] = pin[0]; this.th[e] = pin[1]; this._point(d, e, -0.5); x[e] = this.ox; y[e] = this.oy; z[e] = this.oz; this.locate(e); }
      this._jam(a, e, WIDE, this.min6, pin); this._jam(a, e, NEAR, this.min2, pin);
      const l = pin ? e - 1 : e; this._lengths(a, e, pin); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt, true); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt);
      for (let n = 0; n < 4 && this._wrong(a, e); n++) { this._jam(a, e, WIDE, this.min6, pin); this._jam(a, e, NEAR, this.min2, pin); this._reach(a, e, pin); this._touch(a, l, c.clear, dt); }
      for (let i = a + 1; i <= e; i++) {
        const rx = (x[i] - px[i]) * inv - ex[i], ry = (y[i] - py[i]) * inv - ey[i], rz = (z[i] - pz[i]) * inv - ez[i], l = Math.sqrt(rx * rx + ry * ry + rz * rz), f = l > 26 ? 26 / l : 1;
        // A snap that jerks taut keeps only part of its kick: tons of iron do not twitch.
        const nx1 = ex[i] + rx * f, ny1 = ey[i] + ry * f, nz1 = ez[i] + rz * f, ax = nx1 - vx[i], ay = ny1 - vy[i], az = nz1 - vz[i], al = Math.sqrt(ax * ax + ay * ay + az * az), top = 190 * dt, q = al > top ? (top + (al - top) * 0.12) / al : 1;
        vx[i] += ax * q; vy[i] += ay * q; vz[i] += az * q;
      }
    }
    o.set(d);
  }
}
