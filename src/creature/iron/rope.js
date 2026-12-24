// Damped ropes hung from moving anchors, lying on a bent, moving body. No allocation while running.
// Every node keeps its own (s, theta) on the body, so one cheap linear lookup per step replaces a nearest-point search.
import { SPINE_N, BODY_LENGTH } from '../../core/shared.js';

const CARRY = 0.88, GRIP = 0.7; // share of the body's acceleration passed on; friction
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
    this.vx = F(); this.vy = F(); this.vz = F(); this.bx = F(); this.by = F(); this.bz = F(); this.dx = new Float64Array(n); this.dy = new Float64Array(n); this.dz = new Float64Array(n); this.lam = new Float64Array(n); this.up = new Float64Array(n);
    this.s = new Float64Array(n); this.th = F(); this.h = F(); this.nx = F(); this.ny = F(); this.nz = F(); this.R = F(); this.seg = F();
    chains.forEach((c, k) => this.seg.set(c.seg, this.chains[k].a + 1));
    this.g = new Float64Array(16); this.anchor = new Float64Array(chains.length * 3); this.first = true; this.turn = 0;
  }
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
  reset(roots) {
    this.first = true; this.turn = 0;
    this.chains.forEach((c, k) => {
      if (c.pin) { // from the ring to where it has grown in: one slack curve toward the belly, as long as the chain is
        let len = 0; for (let i = c.a + 1; i <= c.a + c.n; i++) len += this.seg[i]; const s0 = roots[k].s, t0 = roots[k].theta, [s1, t1] = c.pin, top = roots[k].height, D = Math.abs(s1 - s0) * BODY_LENGTH, R = this.hide.at((s0 + s1) / 2, (t0 + t1) / 2), side = Math.sign(t1 || 1), sag = 2 * Math.sqrt(Math.max(D * (len - Math.hypot(D, (t1 - t0) * R)), 0)) / Math.PI / R * side; let run = 0;
        for (let i = c.a; i <= c.a + c.n; i++) { run += this.seg[i]; const u = Math.min(run / len, 1), q = Math.min(run / (top * 1.35), 1), e = 1 - q * q * (3 - 2 * q); this.s[i] = s0 + (s1 - s0) * u; this.th[i] = t0 + (t1 - t0) * u + sag * Math.sin(Math.PI * u); this.h[i] = c.clear + (top - c.clear) * e; }
        return;
      }
      let s = roots[k].s; const top = roots[k].height; let run = 0;
      for (let i = c.a; i <= c.a + c.n; i++) {
        run += this.seg[i]; const q = Math.min(run / (top * 1.35), 1), e = 1 - q * q * (3 - 2 * q);
        this.s[i] = clamp(s, 0.002, 0.995); this.th[i] = roots[k].theta + Math.sin(run * 0.021 + k * 2.1) * 0.10 * Math.min(run / 40, 1); this.h[i] = c.clear + (top - c.clear) * e;
        s += this.seg[i] / BODY_LENGTH * (0.45 + 0.55 * q);
      }
    });
    this._seat();
  }
  // Put nodes back at their stored places on a body that has jumped, moving with it.
  _seat() {
    const d = this.spine.data;
    for (let i = 0; i < this.count; i++) {
      this._point(d, i, this.h[i]); this.x[i] = this.px[i] = this.ox; this.y[i] = this.py[i] = this.oy; this.z[i] = this.pz[i] = this.oz;
      const f = this.s[i] * (N - 1), a = 3 * W + Math.round(f) * 4; this.vx[i] = d[a]; this.vy[i] = d[a + 1]; this.vz[i] = d[a + 2]; this.bx[i] = d[a]; this.by[i] = d[a + 1]; this.bz[i] = d[a + 2]; this.locate(i);
    }
    this.old.set(d); this.first = false;
  }
  // All link lengths of one chain at once: they form a tridiagonal system, solved directly, so a long chain neither stretches nor gains energy.
  _lengths(a, e, pin) { // pin: the far end is held too
    const { x, y, z, seg, dx, dy, dz, lam, up } = this;
    for (let i = a + 1; i <= e; i++) {
      const qx = x[i] - x[i - 1], qy = y[i] - y[i - 1], qz = z[i] - z[i - 1], l = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-6; dx[i] = qx / l; dy[i] = qy / l; dz[i] = qz / l;
      const off = i > a + 1 ? -(dx[i] * dx[i - 1] + dy[i] * dy[i - 1] + dz[i] * dz[i - 1]) : 0, m = (i === a + 1 || (pin && i === e) ? 1 : 2) + (pin ? 0.012 : 1e-4) - off * (i > a + 1 ? up[i - 1] : 0);
      up[i] = i < e ? -(dx[i] * (x[i + 1] - x[i]) + dy[i] * (y[i + 1] - y[i]) + dz[i] * (z[i + 1] - z[i])) / (Math.sqrt((x[i + 1] - x[i]) ** 2 + (y[i + 1] - y[i]) ** 2 + (z[i + 1] - z[i]) ** 2) || 1e-6) / m : 0;
      lam[i] = (l - seg[i] - off * (i > a + 1 ? lam[i - 1] : 0)) / m;
    }
    for (let i = e - 1; i > a; i--) lam[i] -= up[i] * lam[i + 1];
    for (let i = a + 1, z1 = pin ? e - 1 : e; i <= z1; i++) { const p = lam[i], q = i < e ? lam[i + 1] : 0, j = i < e ? i + 1 : i; x[i] += dx[j] * q - dx[i] * p; y[i] += dy[j] * q - dy[i] * p; z[i] += dz[j] * q - dz[i] * p; }
  }
  // Two nodes `far` links apart come no closer than `part` of the chain between them.
  _jam(a, e, far, part, pin) {
    const { x, y, z, seg } = this;
    for (let i = a + far; i <= e; i++) {
      const p = i - far; let min = 0; for (let j = p + 1; j <= i; j++) min += seg[j]; min *= part; const dx = x[i] - x[p], dy = y[i] - y[p], dz = z[i] - z[p], l2 = dx * dx + dy * dy + dz * dz;
      if (l2 < min * min) { const l = Math.sqrt(l2) || 1e-6, f = (min - l) / l * 0.5, wp = p === a ? 0 : 1; x[p] -= dx * f * wp; y[p] -= dy * f * wp; z[p] -= dz * f * wp; if (!pin || i < e) { x[i] += dx * f; y[i] += dy * f; z[i] += dz * f; } }
    }
  }
  // Keep nodes on top of the hide, with friction against the skin's own movement at that very spot.
  _touch(a, e, clear, dt, first) {
    const { x, y, z, px, py, pz, bx, by, bz, h, nx, ny, nz } = this;
    for (let i = a + 1; i <= e; i++) {
      if (!first && h[i] > clear + 3) continue; this.locate(i); const gap = h[i] - clear; if (gap > 0.03) continue;
      const push = Math.max(-gap, 0); x[i] += nx[i] * push; y[i] += ny[i] * push; z[i] += nz[i] * push; h[i] += push;
      let tx = x[i] - px[i] - bx[i] * dt, ty = y[i] - py[i] - by[i] * dt, tz = z[i] - pz[i] - bz[i] * dt; const k = tx * nx[i] + ty * ny[i] + tz * nz[i];
      tx -= k * nx[i]; ty -= k * ny[i]; tz -= k * nz[i]; const l = Math.sqrt(tx * tx + ty * ty + tz * tz); if (l < 1e-9) continue;
      const f = Math.min(1, GRIP * (push + 0.0002) / l); x[i] -= tx * f; y[i] -= ty * f; z[i] -= tz * f;
    }
  }
  step(dt) {
    const d = this.spine.data, o = this.old, m = 32 * 4, { x, y, z, px, py, pz, vx, vy, vz, seg, h } = this;
    this.turn ^= 1; const jump = Math.hypot(d[m] - o[m], d[m + 1] - o[m + 1], d[m + 2] - o[m + 2]) > 12 + 400 * dt;
    if (this.first || jump) { this._seat(); return; }
    const A = this.anchor, inv = 1 / dt, { bx: ex, by: ey, bz: ez } = this;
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
          const wx = (qx - this.ox) * inv, wy = (qy - this.oy) * inv, wz = (qz - this.oz) * inv; ux += (wx - ex[i]) * CARRY; uy += (wy - ey[i]) * CARRY; uz += (wz - ez[i]) * CARRY; ex[i] = wx; ey[i] = wy; ez[i] = wz;
        }
        const w = clamp((60 - y[i]) / 140, 0, 1), q = 1 / (1 + (0.00038 + 0.0021 * w * w) * Math.sqrt(ux * ux + uy * uy + uz * uz) * dt);
        ux *= q; uy = uy * q - 9.81 * dt; uz *= q; px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; x[i] += ux * dt; y[i] += uy * dt; z[i] += uz * dt;
      }
      if (pin) { this.s[e] = pin[0]; this.th[e] = pin[1]; this._point(d, e, -0.5); x[e] = this.ox; y[e] = this.oy; z[e] = this.oz; this.locate(e); }
      this._jam(a, e, 2, 0.955, pin); this._jam(a, e, 5, 0.80, pin); // links jam against each other: a chain runs in curves, never in corners
      const l = pin ? e - 1 : e; this._lengths(a, e, pin); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt, true); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt); this._lengths(a, e, pin); this._touch(a, l, c.clear, dt);
      for (let i = a + 1; i <= e; i++) {
        const rx = (x[i] - px[i]) * inv - ex[i], ry = (y[i] - py[i]) * inv - ey[i], rz = (z[i] - pz[i]) * inv - ez[i], l = Math.sqrt(rx * rx + ry * ry + rz * rz), f = l > 45 ? 45 / l : 1;
        // A snap that jerks taut keeps only part of its kick: tons of iron do not twitch.
        const nx1 = ex[i] + rx * f, ny1 = ey[i] + ry * f, nz1 = ez[i] + rz * f, ax = nx1 - vx[i], ay = ny1 - vy[i], az = nz1 - vz[i], al = Math.sqrt(ax * ax + ay * ay + az * az), top = 260 * dt, q = al > top ? (top + (al - top) * 0.25) / al : 1;
        vx[i] += ax * q; vy[i] += ay * q; vz[i] += az * q;
      }
    }
    o.set(d);
  }
}
