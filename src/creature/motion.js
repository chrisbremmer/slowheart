// How the body moves. A lead point swims along one smooth path; every part of the body threads the path the lead
// point drew, so nothing slides, pinches or jumps. A slow swimming wave runs from behind the head to the tail.
//   cruise: the lead point is steered beside and below the player.
//   breach: the lead point follows a curve built from where it is now: up on the left, over, down on the right.
//   deep:   it sinks, and once every part is far below the clouds it may be moved near the player again, unseen.
import * as THREE from 'three';
import { SPINE_N, BODY_LENGTH } from '../core/shared.js';

export const TAIL_N = 16, TAIL_EXTRA = 0.12;       // fin streamers hang from samples past the tail tip, s = 1 .. 1.12
const L = BODY_LENGTH, N = SPINE_N, DS = L / (N - 1), GAP = 4, CAP = 1024, LEAD = 14, SEEN = -365;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

// Natural/clamped C2 cubic spline over uneven knots: second derivatives for one component.
function splineM(x, y, d0, d1) {
  const n = x.length, a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n), m = new Float64Array(n);
  b[0] = 1; b[n - 1] = 1;
  if (d0 !== null) { const h = x[1] - x[0]; b[0] = h / 3; c[0] = h / 6; r[0] = (y[1] - y[0]) / h - d0; }
  if (d1 !== null) { const h = x[n - 1] - x[n - 2]; b[n - 1] = h / 3; a[n - 1] = h / 6; r[n - 1] = d1 - (y[n - 1] - y[n - 2]) / h; }
  for (let i = 1; i < n - 1; i++) { const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i]; a[i] = h0 / 6; b[i] = (h0 + h1) / 3; c[i] = h1 / 6; r[i] = (y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0; }
  for (let i = 1; i < n; i++) { const w = a[i] / b[i - 1]; b[i] -= w * c[i - 1]; r[i] -= w * r[i - 1]; }
  m[n - 1] = r[n - 1] / b[n - 1]; for (let i = n - 2; i >= 0; i--) m[i] = (r[i] - c[i] * m[i + 1]) / b[i];
  return m;
}
function splineAt(x, y, m, t, k) { // k = 0 value, 1 first derivative, 2 second
  let i = 0; while (i < x.length - 2 && t > x[i + 1]) i++;
  const h = x[i + 1] - x[i], A = (x[i + 1] - t) / h, B = (t - x[i]) / h;
  if (k === 2) return A * m[i] + B * m[i + 1];
  if (k === 1) return (y[i + 1] - y[i]) / h - (3 * A * A - 1) / 6 * h * m[i] + (3 * B * B - 1) / 6 * h * m[i + 1];
  return A * y[i] + B * y[i + 1] + ((A * A * A - A) * m[i] + (B * B * B - B) * m[i + 1]) * h * h / 6;
}

// The arch in the player's frame at the moment of the call: x right, y up, z ahead (metres). The first point is
// where the nose breaks the clouds; z of all points grows with the player's speed.
const ARCH = [[-192, 5, 0], [-166, 185, 215], [-45, 332, 505], [140, 372, 810], [355, 280, 1115], [560, 20, 1390], [655, -210, 1515], [760, -400, 1705], [865, -455, 1965]];
const EMERGE = 0, APEX = 3, DIVE = 5;

export class Motion {
  constructor(spine, ctx) {
    this.spine = spine; this.ctx = ctx;
    this.path = new Float64Array(CAP * 4); this.p = new THREE.Vector3(); this.d = new THREE.Vector3(); this.w = new THREE.Vector3();
    this.pos = new Float64Array((N + TAIL_N + 1) * 3); this.old = new Float64Array(this.pos.length); this.roll = new Float64Array(N + TAIL_N + 1);
    this.kr = new Float32Array(N); this.ku = new Float32Array(N);       // bend toward the body's right and up, 1/m
    this.tail = new Float32Array((TAIL_N + 1) * 4 * 4);                 // same rows as the spine texture
    this.curve = new Float64Array(2048 * 3); this.curveN = 0; this.t1 = new THREE.Vector3(); this.t2 = new THREE.Vector3(); this.t3 = new THREE.Vector3(); this.fw = new THREE.Vector3(); this.p0 = new THREE.Vector3(); this.d0 = new THREE.Vector3(); this.aim = new THREE.Vector3(); this.course = new THREE.Vector3(); this.shift = new THREE.Vector3(); this.slip = new THREE.Vector3();
    this.reset();
  }
  reset() {
    this.t = 0; this.phase = 0.6; this.v = 88; this.acc = 0; this.bank = 0; this.w.set(0, 0, 0); this.mode = 'cruise'; this.tau = 1e9; this.T = null; this.fw.set(0, 0, -1); this.depth = -122;
    this.place(this.t1.set(-205, -235, -20), this.t2.set(0, 0.06, -1).normalize()); this.write(0);
  }
  // Lay the whole body out straight behind a point. Only ever used at the start or deep out of sight.
  place(p, d) {
    this.p.copy(p); this.d.copy(d); this.S = 2000 * GAP; this.k = 2000;
    for (let i = 0; i < CAP - 8; i++) { const n = this.k - i, o = (n % CAP) * 4, a = -i * GAP; this.path[o] = p.x + d.x * a; this.path[o + 1] = p.y + d.y * a - 0.00002 * a * a; this.path[o + 2] = p.z + d.z * a; this.path[o + 3] = 0; }
    this.jumped = true;
  }
  deep() { for (let i = 0; i <= N; i++) if (this.pos[Math.min(i, N - 1) * 3 + 1] > SEEN) return false; return true; }

  breach(playerPos, yaw) {
    // Aim along the player's course over the last few seconds, not a passing swerve.
    const f = this.t1.set(-Math.sin(yaw), 0, -Math.cos(yaw)); if (this.mode === 'cruise' && f.dot(this.fw) > 0.8) f.copy(this.fw); const r = this.t2.set(-f.z, 0, f.x), sp = clamp(this.ctx?.flight?.speed || 66, 52, 82);
    this.fw.copy(f);
    const rel = this.t3.copy(this.p).sub(playerPos); let ahead = rel.dot(f), side = rel.dot(r);
    if ((ahead < -500 || ahead > 700 || Math.abs(side + 205) > 420 || this.d.dot(f) < 0.5) && this.deep()) {
      this.w.set(0, 0, 0); this.place(rel.copy(playerPos).addScaledVector(f, 235).addScaledVector(r, -225).setY(-330), f); this.v = 100;
    }
    // The nose needs time to reach the clouds; from far away it comes up later, still ahead of the player.
    let tau1 = 2.6; const e = new THREE.Vector3(), P = (i, tau) => e.copy(playerPos).setY(0).addScaledVector(r, ARCH[i][0]).addScaledVector(f, ARCH[i][2] + sp * tau + 500).setY(ARCH[i][1]).clone();
    for (let i = 0; i < 6; i++) tau1 = Math.max(2.6, P(EMERGE, tau1).distanceTo(this.p) / 112);
    const pts = [this.p.clone(), ...ARCH.map((_, i) => P(i, tau1))], n = pts.length, x = new Float64Array(n);
    for (let i = 1; i < n; i++) x[i] = x[i - 1] + pts[i].distanceTo(pts[i - 1]) * (i === 1 ? 1.03 : 1);
    const c = ['x', 'y', 'z'].map((a, j) => { const y = Float64Array.from(pts, p => p[a]); return { y, m: splineM(x, y, this.d[a], null) }; });
    // First stretch: a quintic that also keeps the bend the lead point has right now.
    const h = x[1], k0 = this.t3.crossVectors(this.w, this.d).multiplyScalar(1 / Math.max(this.v, 1)), K0 = [k0.x, k0.y, k0.z];
    const first = (j, t) => { const u = t / h, a = c[j].y[0], v0 = this.d.getComponent(j) * h, a0 = K0[j] * h * h, b = c[j].y[1], v1 = splineAt(x, c[j].y, c[j].m, h, 1) * h, a1 = c[j].m[1] * h * h;
      const u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u;
      return a * (1 - 10 * u3 + 15 * u4 - 6 * u5) + v0 * (u - 6 * u3 + 8 * u4 - 3 * u5) + a0 * (u2 - 3 * u3 + 3 * u4 - u5) / 2 + b * (10 * u3 - 15 * u4 + 6 * u5) + v1 * (-4 * u3 + 7 * u4 - 3 * u5) + a1 * (u3 - 2 * u4 + u5) / 2; };
    // Re-sample to equal steps along the curve, noting how far along each named point lies.
    let S = 0, prev = [pts[0].x, pts[0].y, pts[0].z], next = 0, count = 0, cur = [0, 0, 0]; const at = new Float64Array(n), total = x[n - 1], dt = 0.5; let node = 1;
    for (let t = 0; t <= total && count < 2046; t += dt) {
      for (let j = 0; j < 3; j++) cur[j] = t < h ? first(j, t) : splineAt(x, c[j].y, c[j].m, t, 0);
      const ds = Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
      while (next <= S + ds + 1e-9 && count < 2046) { const u = ds > 0 ? (next - S) / ds : 0; for (let j = 0; j < 3; j++) this.curve[count * 3 + j] = prev[j] + (cur[j] - prev[j]) * u; count++; next += GAP; }
      S += ds; while (node < n && t >= x[node] - dt) at[node++] = S; prev = cur.slice();
    }
    this.curveN = count; this.curveS = 0; this.mode = 'breach'; this.tau = 0;
    // When the nose is where: out of the clouds, over the top, back in; then the tail follows a body length later.
    const a1 = at[1 + EMERGE] + LEAD, aT = at[1 + APEX] + LEAD, a2 = at[1 + DIVE] + LEAD;
    this.T = Float64Array.of(0, tau1, tau1 + 7.7, tau1 + 16.0, tau1 + 27.3); this.A = Float64Array.of(0, a1, aT, a2, a2 + L); this.M = splineM(this.T, this.A, this.v, 118);
    this.rollAt = [a1, aT, a2]; this.aim.copy(playerPos).setY(0); this.course.copy(f).multiplyScalar(sp); this.shift.set(0, 0, 0); this.slip.set(0, 0, 0);
  }
  _curve(q, out) { const c = this.curve, f = clamp(q / GAP, 0, this.curveN - 1.001), i = Math.floor(f), t = f - i, a = Math.max(i - 1, 0) * 3, b = i * 3, d = (i + 1) * 3, e = Math.min(i + 2, this.curveN - 1) * 3;
    return out.set(cr(i ? c[a] : 2 * c[b] - c[d], c[b], c[d], c[e], t), cr(i ? c[a + 1] : 2 * c[b + 1] - c[d + 1], c[b + 1], c[d + 1], c[e + 1], t), cr(i ? c[a + 2] : 2 * c[b + 2] - c[d + 2], c[b + 2], c[d + 2], c[e + 2], t)); }

  step(dt) {
    this.t += dt; this.tau += dt;
    const p0 = this.p0.copy(this.p), d0 = this.d0.copy(this.d), fl = this.ctx?.flight; let ds, rollWant;
    if (this.mode !== 'breach') this.steer(dt, fl);
    if (this.T && this.mode !== 'cruise' && this.tau < this.T[4]) { const v = splineAt(this.T, this.A, this.M, this.tau, 1); this.acc = clamp((v - this.v) / dt, -7, 7); this.v = v; }
    ds = this.v * dt;
    if (this.mode === 'breach') {
      this.curveS += ds; this._curve(this.curveS, this.p); this._curve(this.curveS + 2, this.d); this._curve(this.curveS - 2, this.t3); this.d.sub(this.t3).normalize();
      // If the player leaves the course the arch was aimed at, the whole flight drifts after them, slowly.
      if (fl) { const e = this.t1.copy(fl.pos).setY(0).sub(this.aim).addScaledVector(this.course, -this.tau), n = Math.hypot(this.course.x, this.course.z), turn = Math.max(-0.5, Math.min(0.5, (-Math.sin(fl.yaw) * -this.course.z + -Math.cos(fl.yaw) * this.course.x) / n)); e.x += -this.course.z / n * turn * 260; e.z += this.course.x / n * turn * 260;
        e.sub(this.shift).multiplyScalar(0.55 * smooth(0, 1.5, this.tau) * (1 - smooth(8, 13, this.tau))); if (e.length() > 34) e.setLength(34); this.slip.lerp(e, 1 - Math.exp(-dt / 1.3)); this.shift.addScaledVector(this.slip, dt); this.p.add(this.shift); this.d.multiplyScalar(this.v).add(this.slip).normalize(); ds = this.p.distanceTo(p0); }
      this.w.crossVectors(d0, this.d).multiplyScalar(1 / dt);
      const [a, b, c] = this.rollAt, s = this.curveS; rollWant = -0.5 * smooth(0, a, s) * (1 - smooth(a + 150, b, s)) + 0.32 * smooth(b, c, s) * (1 - smooth(c, c + 500, s));
      if (this.curveS > (this.curveN - 3) * GAP) this.mode = 'deep';
    } else {
      const a = this.w.length() * dt; if (a > 1e-9) this.d.applyAxisAngle(this.t3.copy(this.w).normalize(), a).normalize();
      this.p.addScaledVector(d0, ds / 2).addScaledVector(this.d, ds / 2); rollWant = clamp(this.w.y * 1.6, -0.3, 0.3);
    }
    this.bank += (rollWant - this.bank) * (1 - Math.exp(-dt / 1.1));
    // Record the drawn path at equal steps.
    const S1 = this.S + ds;
    while ((this.k + 1) * GAP <= S1) { this.k++; const u = (this.k * GAP - this.S) / ds, o = (this.k % CAP) * 4, q = this.path, a = u * u * (3 - 2 * u), b = u * (1 - u) * (1 - u) * ds, c = -u * u * (1 - u) * ds;
      q[o] = p0.x + (this.p.x - p0.x) * a + d0.x * b + this.d.x * c; q[o + 1] = p0.y + (this.p.y - p0.y) * a + d0.y * b + this.d.y * c; q[o + 2] = p0.z + (this.p.z - p0.z) * a + d0.z * b + this.d.z * c; q[o + 3] = this.bank; }
    this.S = S1; this.phase += dt * 0.0076 * this.v;
    if (this.mode === 'deep' && fl && this.deep()) {
      const f = this.fw.set(-Math.sin(fl.yaw), 0, -Math.cos(fl.yaw)); this.w.set(0, 0, 0); this.bank = 0; this.mode = 'cruise'; this.v = 85;
      this.place(this.t3.copy(fl.pos).addScaledVector(f, -60).add(this.t1.set(f.z * 260, 0, -f.x * 260)).setY(-480), f);
    }
    this.write(dt);
  }
  // Heavy steering: the turn rate itself changes slowly.
  steer(dt, fl) {
    const f = this.fw, want = this.t3; let speed = 78, up = 0;
    if (this.mode === 'breach' || this.mode === 'deep') { want.copy(this.d).setY(0).normalize(); if (fl) want.add(this.t1.set(-Math.sin(fl.yaw), 0, -Math.cos(fl.yaw)).multiplyScalar(0.5)); up = clamp((-470 - this.p.y) / 400, -0.35, 0.2); }
    else {
      if (fl) { const k = 1 - Math.exp(-dt / 3); f.x += (-Math.sin(fl.yaw) - f.x) * k; f.z += (-Math.cos(fl.yaw) - f.z) * k; f.y = 0; f.normalize(); }
      const px = fl ? fl.pos.x : 0, pz = fl ? fl.pos.z : 0, dx = this.p.x - px, dz = this.p.z - pz, ahead = dx * f.x + dz * f.z, side = -dx * f.z + dz * f.x;
      // Knowing when the next call comes lets it fall back and then gather speed, so the leap needs no jolt.
      const dir = this.ctx?.director, wait = dir ? dir.next - this.ctx.time : 99, run = clamp(wait, 0, 9.5), ff = wait < 9.5 && wait > -1 ? 38 - 4 * run : 0, station = 425 - 38 * run + 2 * run * run;
      want.copy(f); const e = clamp((-205 - side) / 420, -0.6, 0.6); want.x += -f.z * e; want.z += f.x * e;
      up = clamp((this.depth - this.p.y) / 420, -0.3, 0.3); speed = clamp((fl ? fl.speed : 64) + ff + clamp((station - ahead) * 0.16, -28, 30), 42, 116);
    }
    want.y = up; want.normalize(); this.t1.crossVectors(this.d, want).multiplyScalar(0.55); const m = this.v / 520; if (this.t1.length() > m) this.t1.setLength(m);
    this.w.lerp(this.t1, 1 - Math.exp(-dt / 0.9));
    this.acc += (clamp((speed - this.v) * 0.6, -7, 7) - this.acc) * (1 - Math.exp(-dt / 0.8)); this.v += this.acc * dt;
  }
  // The body on the path at this instant, plus the swimming wave.
  _at(i, dt) {
    const s = i * DS / L, q = this.S - LEAD - i * DS, f = q / GAP, n = Math.floor(f), t = f - n, P = this.path, a = ((n - 1) % CAP) * 4, b = (n % CAP) * 4, c = ((n + 1) % CAP) * 4, d = ((n + 2) % CAP) * 4;
    const o = i * 3, X = this.pos, g = j => (P[c + j] - P[a + j]) * (1 - t) + (P[d + j] - P[b + j]) * t, tx = g(0), ty = g(1), tz = g(2), h = Math.hypot(tx, tz) || 1;
    const env = smooth(0.07, 0.75, s) * (7 + 27 * s), ph = this.phase - s * L * 0.0068, side = env * Math.sin(ph), lift = env * 0.42 * Math.sin(ph * 0.83 + 1.1);
    const rx = -tz / h, rz = tx / h, ln = Math.hypot(tx, ty, tz) || 1, ux = -tx * ty / (h * ln), uy = h / ln, uz = -tz * ty / (h * ln);
    X[o] = cr(P[a], P[b], P[c], P[d], t) + rx * side + ux * lift; X[o + 1] = cr(P[a + 1], P[b + 1], P[c + 1], P[d + 1], t) + uy * lift; X[o + 2] = cr(P[a + 2], P[b + 2], P[c + 2], P[d + 2], t) + rz * side + uz * lift;
    this.roll[i] = cr(P[a + 3], P[b + 3], P[c + 3], P[d + 3], t) + side * 0.004;
  }
  write(dt) {
    const X = this.pos, O = this.old, M = N + TAIL_N + 1; O.set(X); for (let i = 0; i < M; i++) this._at(i, dt);
    const still = this.jumped || !(dt > 0); this.jumpedNow = still; this.jumped = false;
    const T = this.tail, row = (TAIL_N + 1) * 4;
    let ptx = 0, pty = 0, ptz = 0;
    for (let i = 0; i < M; i++) {
      const a = Math.max(i - 1, 0) * 3, b = i * 3, c = Math.min(i + 1, M - 1) * 3; let tx, ty, tz, span = c > b && b > a ? 2 : 1;
      if (i === N - 1) { tx = X[a] - X[b]; ty = X[a + 1] - X[b + 1]; tz = X[a + 2] - X[b + 2]; span = 1; } else { tx = X[a] - X[c]; ty = X[a + 1] - X[c + 1]; tz = X[a + 2] - X[c + 2]; }
      const l = Math.hypot(tx, ty, tz), st = l / (span * DS); tx /= l; ty /= l; tz /= l;
      const h = Math.hypot(tx, tz) || 1e-6, rx = -tz / h, rz = tx / h, ux = -rz * ty, uy = h, uz = rx * ty, cs = Math.cos(this.roll[i]), sn = Math.sin(this.roll[i]);
      const Ux = ux * cs + rx * sn, Uy = uy * cs, Uz = uz * cs + rz * sn, breath = 1 + 0.007 * Math.sin(this.t * 0.55 - i * 0.03) * smooth(0.02, 0.12, i / N) * (1 - smooth(0.3, 0.5, i / N));
      let vx, vy, vz; if (still) { vx = tx * this.v; vy = ty * this.v; vz = tz * this.v; } else { vx = (X[b] - O[b]) / dt; vy = (X[b + 1] - O[b + 1]) / dt; vz = (X[b + 2] - O[b + 2]) / dt; }
      const scale = breath / Math.sqrt(st);
      if (i < N) this.spine.set(i, X[b], X[b + 1], X[b + 2], scale, tx, ty, tz, st, Ux, Uy, Uz, vx, vy, vz);
      if (i >= N - 1 && i < N + TAIL_N) { const k = (i - N + 1) * 4; T[k] = X[b]; T[k + 1] = X[b + 1]; T[k + 2] = X[b + 2]; T[k + 3] = scale; T[row + k] = tx; T[row + k + 1] = ty; T[row + k + 2] = tz; T[row + k + 3] = st; T[2 * row + k] = Ux; T[2 * row + k + 1] = Uy; T[2 * row + k + 2] = Uz; T[3 * row + k] = vx; T[3 * row + k + 1] = vy; T[3 * row + k + 2] = vz; }
      // Bend at the sample before this one: how the tangent turns, seen from the body's own right and up.
      if (i > 0 && i <= N) { const j = i - 1, d = this.spine.data, u = 2 * N * 4 + Math.min(j, N - 1) * 4, tt = N * 4 + j * 4, kx = (ptx - tx) / DS, ky = (pty - ty) / DS, kz = (ptz - tz) / DS, Ax = d[u], Ay = d[u + 1], Az = d[u + 2], Bx = d[tt], By = d[tt + 1], Bz = d[tt + 2];
        this.ku[j] = kx * Ax + ky * Ay + kz * Az; this.kr[j] = kx * (By * Az - Bz * Ay) + ky * (Bz * Ax - Bx * Az) + kz * (Bx * Ay - By * Ax); }
      ptx = tx; pty = ty; ptz = tz;
    }
    this.spine.commit();
  }
}
