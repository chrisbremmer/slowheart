// The one spline. It drives the drawn body (through uSpineTex) and every collision query.
import * as THREE from 'three';
import { SPINE_N, U } from './shared.js';

const N = SPINE_N;
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

export class Spine {
  constructor() {
    this.data = new Float32Array(N * 4 * 4);
    this.tex = new THREE.DataTexture(this.data, N, 4, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.needsUpdate = true;
    U.uSpineTex.value = this.tex;
    for (let i = 0; i < N; i++) this.set(i, 0, -2000, i * 12, 1, 0, 0, -1, 1, 0, 1, 0);
  }
  // Writers call set() for every sample and then commit(). Tangent points toward the head.
  set(i, x, y, z, scale, tx, ty, tz, stretch, ux, uy, uz, vx = 0, vy = 0, vz = 0) {
    const d = this.data, a = i * 4, r = N * 4;
    d[a] = x; d[a + 1] = y; d[a + 2] = z; d[a + 3] = scale;
    d[r + a] = tx; d[r + a + 1] = ty; d[r + a + 2] = tz; d[r + a + 3] = stretch;
    d[2 * r + a] = ux; d[2 * r + a + 1] = uy; d[2 * r + a + 2] = uz;
    d[3 * r + a] = vx; d[3 * r + a + 1] = vy; d[3 * r + a + 2] = vz;
  }
  commit() { this.tex.needsUpdate = true; }

  _row(s, row, comp) {
    const f = Math.min(Math.max(s, 0), 1) * (N - 1), i = Math.min(Math.floor(f), N - 2), t = f - i;
    const o = row * N * 4 + comp, d = this.data;
    const b = d[o + i * 4], c = d[o + (i + 1) * 4];
    const a = i === 0 ? 2 * b - c : d[o + (i - 1) * 4];
    const e = i === N - 2 ? 2 * c - b : d[o + (i + 2) * 4];
    return cr(a, b, c, e, t);
  }
  static makeFrame() {
    return { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(), vel: new THREE.Vector3(), scale: 1, stretch: 1 };
  }
  frame(s, out = Spine.makeFrame()) {
    out.pos.set(this._row(s, 0, 0), this._row(s, 0, 1), this._row(s, 0, 2)); out.scale = this._row(s, 0, 3);
    out.tan.set(this._row(s, 1, 0), this._row(s, 1, 1), this._row(s, 1, 2)).normalize(); out.stretch = this._row(s, 1, 3);
    out.up.set(this._row(s, 2, 0), this._row(s, 2, 1), this._row(s, 2, 2));
    out.up.addScaledVector(out.tan, -out.up.dot(out.tan)).normalize();
    out.right.crossVectors(out.tan, out.up);
    out.vel.set(this._row(s, 3, 0), this._row(s, 3, 1), this._row(s, 3, 2));
    return out;
  }
  // Nearest centreline parameter to a world point: coarse scan, then refine.
  nearest(p) {
    const d = this.data; let best = 0, bd = Infinity;
    for (let i = 0; i < N; i++) {
      const dx = d[i * 4] - p.x, dy = d[i * 4 + 1] - p.y, dz = d[i * 4 + 2] - p.z, q = dx * dx + dy * dy + dz * dz;
      if (q < bd) { bd = q; best = i; }
    }
    let lo = Math.max(best - 1, 0) / (N - 1), hi = Math.min(best + 1, N - 1) / (N - 1);
    const q = s => (this._row(s, 0, 0) - p.x) ** 2 + (this._row(s, 0, 1) - p.y) ** 2 + (this._row(s, 0, 2) - p.z) ** 2;
    for (let k = 0; k < 18; k++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (q(a) < q(b)) hi = b; else lo = a; }
    return (lo + hi) / 2;
  }
}
