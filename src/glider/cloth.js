// Doped linen: wing skins with a rolled leading edge, tail and fin. One mesh, its bulge and flutter come from the shader.
// The same bays are laid twice: finely for close pictures, then coarsely for the chase camera, as two stretches of one index list.
import * as THREE from 'three';
import { V, mix, clamp } from './kit.js';
import { wing, scoop, wingNormal, tail, tailNormal, fin, WRIST, TIP } from './shape.js';
export function buildCloth() {
  const P = [], N = [], T = [], F = [], B = [], G = [], I = []; let seed = 0.13;
  // fab = place across the bay 0..1, place along the rib 0..1, metres to the nearest rib, metres to the free edge. bay = seed, dye, bay width, rig. grain = which way its yarn runs, on the flat
  let lite = false; const bay = (S, Nf, u0, u1, nu, nv, dye, rig, wrap, side = 1) => { // wrap = radius of the spar the cloth is rolled round, 0 for none
    if (lite) { nu = 6; nv = nv > 16 ? 9 : 6; }
    seed = (seed * 1.618 + 0.37) % 1; const depth = typeof dye === 'function' ? dye : () => dye, o = P.length / 3, rows = wrap ? lite ? 3 : 7 : 0, yarn = S((u0 + u1) / 2, 1).sub(S((u0 + u1) / 2, 0)), gx = rig ? yarn.x : yarn.z, gy = rig ? yarn.z : yarn.y, gl = Math.hypot(gx, gy);
    for (let i = -rows; i <= nv; i++) for (let j = 0; j <= nu; j++) {
      const a = j / nu, u = mix(u0, u1, a), v = i <= 0 ? 0 : (i / nv), e0 = S(u0 + (u1 > u0 ? 1e-4 : -1e-4), v), e1 = S(u1 - (u1 > u0 ? 1e-4 : -1e-4), v), w = e0.distanceTo(e1), p = S(u, v), n = Nf(u, v), L = S(u, 0).distanceTo(S(u, 1));
      const t = S(u, Math.min(v + 0.02, 1)).sub(S(u, Math.max(v - 0.02, 0))).normalize(); t.addScaledVector(n, -t.dot(n)).normalize(); let d = (1 - v) * L;
      if (i < 0) { const f = -i / rows * 2.75, r = wrap; p.y += r * (Math.cos(f) - 1); p.z -= r * Math.sin(f); n.set(0, Math.cos(f), -Math.sin(f)); t.set(0, Math.sin(f), Math.cos(f)); }
      P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); T.push(t.x, t.y, t.z); F.push(a, i < 0 ? i / rows * 0.03 : v * (1 - (rig === 1 ? scoop(Math.min(u, 9.9999), side) : 0)), Math.min(a, 1 - a) * w, d); B.push(seed, depth(u, v), w, rig); G.push(gx / gl, gy / gl);
    }
    for (let i = 0; i < nv + rows; i++) for (let j = 0; j < nu; j++) { const a = o + i * (nu + 1) + j, b = a + nu + 1; if (u1 > u0 && S(u1, 0.5).x < S(u0, 0.5).x) I.push(a, a + 1, b, b, a + 1, b + 1); else I.push(a, b, a + 1, b, b + 1, a + 1); } // the front is always the upper side: the shader tells sunlit from sun-through by it
  };
  const dipped = u => clamp((u - 5.0) / 3.6, 0, 1); // how deep the cloth went into the red vat: tips fully, fading out over three or four bays; the shader lets it wick
  const lay = () => {
  for (const s of [-1, 1]) for (let r = 0; r < TIP; r++) bay((u, v) => wing(s, u, v), (u, v) => wingNormal(s, u, v), r, r + 1, 8, 24, dipped, 1, r < WRIST ? 0.0275 : 0, s);
  for (let r = -3; r < 3; r++) bay(tail, tailNormal, r, r + 1, 8, 16, u => clamp((Math.abs(u) - 0.3) / 2.2, 0, 1), 2, 0.0175);
  for (let r = 0; r < 3; r++) bay(fin, () => V(1, 0, 0), r, r + 1, 5, 12, (u, v) => 0.50 + 0.50 * v, 0, 0);
  };
  lay(); const fine = I.length; lite = true; seed = 0.13; lay();
  const g = new THREE.BufferGeometry(), a = (n, d, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(d), s));
  a('position', P, 3); a('normal', N, 3); a('aAlong', T, 3); a('aFab', F, 4); a('aBay', B, 4); a('aGrain', G, 2); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); g.userData = { close: [0, fine], afar: [0, fine], chase: [fine, I.length - fine] }; return g;
}
