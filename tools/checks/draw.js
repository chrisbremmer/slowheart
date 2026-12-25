// Checks of what is drawn: smoke, surface against mesh, gaps, flicker, late compiles.
import { THREE, SH, ctx, R, gl, LENGTH, FPS, FAR, checks, f1, clamp, pct, rng, report, begin, sim, simTo, fly, straight, silent, draw, pixels, luma, picture, size, view, around, girth, DepthEye } from './lib.js';

// Every named moment in one pass through time. Black, blown out, flat, or a GL error fails.
checks.smoke = async () => {
  const LIM = { mean: [12, 235], black: 0.5, blown: 0.15, spread: 5 }, WARM = 14, r = report(), [w, h] = size(); let px, L; begin();
  for (const m of [...SH.MOMENTS].sort((a, b) => a.t - b.t)) {
    let bad = ''; try {
      const frames = Math.round(m.t * FPS) - Math.round(ctx.time * FPS); if (m.cam === 'chase') { ctx.env.reset(); sim(frames - WARM); SH.step(Math.min(Math.max(frames, 1), WARM), 1 / FPS); } else { sim(frames); const c = m.cam(ctx); view(c.pos, c.look, c.fov); ctx.env.reset(); draw(WARM); }
      px = pixels(px); L = luma(px, L); let sum = 0, sq = 0, black = 0, blown = 0; for (let i = 0; i < L.length; i++) { sum += L[i]; sq += L[i] * L[i]; if (L[i] < 3) black++; if (px[i * 4] > 251 && px[i * 4 + 1] > 251 && px[i * 4 + 2] > 251) blown++; }
      const n = L.length, mean = sum / n, spread = Math.sqrt(sq / n - mean * mean), err = gl.getError(), good = mean >= LIM.mean[0] && mean <= LIM.mean[1] && black / n <= LIM.black && blown / n <= LIM.blown && spread >= LIM.spread && !err;
      r.ok(good, `${m.name.padEnd(12)} mean ${f1(mean)}, spread ${f1(spread)}, black ${f1(black / n * 100)}%, blown ${f1(blown / n * 100)}%${err ? `, GL error ${err}` : ''}`); r.pictures.push(picture('smoke-' + m.name, px, w, h, null, 0.5));
    } catch (e) { r.ok(false, `${m.name}: ${e.message}`); }
  }
  r.note(`limits: mean ${LIM.mean}, spread over ${LIM.spread}, black under ${LIM.black * 100}%, blown under ${LIM.blown * 100}%`); r.sheet = 'smoke'; return r;
};

// Which meshes are hide? One group per pair of shaders; of the groups that fill a fair share of the views, the one that hugs project() best.
function hideFilter(eye, cams) {
  const tag = ctx.creature.object, marked = []; tag.traverse(o => { if (o.userData.hide) marked.push(o); }); if (marked.length) return o => marked.includes(o);
  const groups = new Map(), key = o => (o.material.vertexShader || '') + (o.material.fragmentShader || o.material.type); tag.traverse(o => { if (o.material && !Array.isArray(o.material)) { const k = key(o); if (!groups.has(k)) groups.set(k, { d: [], area: 0 }); } });
  const p = new THREE.Vector3(), e = new THREE.Vector3();
  for (const cam of cams) { const c = around(...cam); if (!c) continue; for (const [k, g] of groups) { const D = eye.shoot(o => key(o) === k); eye.eye(e); for (let i = 0; i < eye.w * eye.h; i++) { const z = D[i * 4]; if (z >= FAR) continue; g.area++; if (i % 31 === 0) g.d.push(Math.abs(ctx.creature.project(eye.ray(i % eye.w, Math.floor(i / eye.w), p).multiplyScalar(z).add(e)).distance)); } } }
  const top = Math.max(...[...groups.values()].map(g => g.area)); let best = null; for (const [k, g] of groups) if (g.area > top * 0.25 && (!best || pct(g.d, 0.5) < pct(groups.get(best).d, 0.5))) best = k;
  return o => key(o) === best;
}

// surface() against project(), and both against the drawn hide.
checks.surface = async () => {
  const LIM = 1.5, SHARE = 0.01, r = report(), rand = rng(7), C = ctx.creature, off = { self: [], off: [], s: [], normal: [] }; let worst = [0]; begin();
  const probe = new THREE.Vector3();
  for (const t of [12, 22, 28, 36]) {
    simTo(t);
    for (let i = 0; i < 700; i++) {
      const s = 0.01 + 0.97 * rand(), th = (rand() * 2 - 1) * Math.PI, a = C.surface(s, th), g = a.point.distanceTo(C.spine.frame(s).pos), q = C.project(a.point), e = Math.abs(q.distance); off.self.push(e); if (!(e <= worst[0])) worst = [e, s, th, t];
      off.s.push(Math.abs(q.s - s) * LENGTH); const d = 3 + 40 * rand(), q2 = C.project(probe.copy(a.point).addScaledVector(a.normal, d)); off.off.push(Math.abs(q2.distance - d) / (g + d) * 100);
      off.normal.push(Math.abs(a.normal.length() - 1) + (Math.abs(a.tangent.length() - 1)) + (a.velocity.toArray().every(Number.isFinite) ? 0 : 1) + (a.normal.dot(probe.copy(a.point).sub(C.spine.frame(s).pos)) > 0 ? 0 : 1));
    }
  }
  // Far off, nobody needs an exact figure, but a point outside must never read as inside, nor wildly near or far.
  let lies = 0, lie = null; const fr = C.spine.frame(0), fat = Math.max(...[0.05, 0.1, 0.2, 0.3, 0.4].map(girth)); for (let i = 0; i < 4000; i++) { probe.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(2 * 10 ** (1.7 + rand() * 1.8)).add(C.spine.frame(rand(), fr).pos); const true_ = probe.distanceTo(C.spine.frame(C.spine.nearest(probe), fr).pos); if (true_ < fat * 1.3) continue; const got = C.project(probe).distance; if (!(got > Math.max(0.01, (true_ - fat * 1.3) * 0.4) && got < true_ * 1.5 + 20)) { lies++; if (!lie || true_ < lie[0]) lie = [true_, got]; } }
  r.ok(lies === 0, `points far off the body: ${lies} of 4000 give a wrong distance${lie ? `, nearest one ${f1(lie[0])} m from the centre line reads ${f1(lie[1])}` : ''}`);
  const over = a => a.filter(x => !(x <= LIM)).length / a.length;
  r.ok(over(off.self) <= SHARE, `project(surface(s, theta)) is on the skin: median ${f1(pct(off.self, .5))}, 99th ${f1(pct(off.self, .99))}, worst ${f1(worst[0])} m (s=${f1(worst[1])}, theta=${f1(worst[2])}, t=${worst[3]}); limit ${LIM} for 99%`);
  r.ok(pct(off.s, .95) <= 25, `same place along the body: median ${f1(pct(off.s, .5))}, 95th ${f1(pct(off.s, .95))} m (limit 25)`); r.ok(pct(off.off, .95) <= 15, `3 to 43 m off the skin, distance is wrong by ${f1(pct(off.off, .5))}% of the way to the centre line, 95th ${f1(pct(off.off, .95))}% (limit 15)`); r.ok(Math.max(...off.normal) < 0.01, `normals and tangents unit length and outward, velocities finite: worst ${f1(Math.max(...off.normal))}`);
  // Drawn hide. Outward: a drawn pixel, put back into the world, must lie on project()'s skin. Inward: a surface() point facing the camera must not float in front of what is drawn.
  const [w, h] = [960, 540], small = new DepthEye(240, 135), eye = new DepthEye(w, h), hide = hideFilter(small, [[0.2, 1.6, 150, 0], [0.45, -0.9, 170, 0], [0.7, 1.2, 120, 0]]); let names = 0; small.dispose(); C.object.traverse(o => { if (o.material && hide(o)) names++; });
  const p = new THREE.Vector3(), e = new THREE.Vector3(), all = [], floats = [], bySeat = []; let worstCam = null;
  for (const t of [22, 28, 36]) {
    begin(); simTo(t);
    for (const [s, th, dist] of [[0.04, 1.5, 90], [0.12, -1.5, 60], [0.2, 0.5, 40], [0.3, 1.6, 120], [0.42, -0.6, 60], [0.55, 2.6, 80], [0.68, -1.6, 60], [0.82, 1.2, 50], [0.93, -0.8, 40]]) {
      const cam = around(s, th, dist, 10, 55); if (!cam) continue; const D = eye.shoot(hide), here = []; eye.eye(e);
      for (let y = 6; y < h; y += 17) for (let x = 6; x < w; x += 17) { const z = D[(y * w + x) * 4]; if (z >= 700) continue; const d = C.project(eye.ray(x, y, p).multiplyScalar(z).add(e)); if (d.s > 0.008 && d.s < 0.985) { here.push(Math.abs(d.distance)); all.push([Math.abs(d.distance), d.s, d.theta, t]); } }
      for (let i = 0; i < 260; i++) { const a = C.surface(clamp(s + (rand() - 0.5) * 0.12, 0.01, 0.98), th + (rand() - 0.5) * 2.4), toEye = p.copy(e).sub(a.point).normalize().dot(a.normal); if (toEye < 0.25) continue; const [x, y, z] = eye.pixel(a.point), xi = Math.floor(x), yi = Math.floor(y); if (z < 2 || xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue; let near = FAR; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) near = Math.min(near, D[((yi + j) * w + xi + k) * 4]); floats.push(Math.max(0, (near - z) * toEye)); }
      if (here.length) { const q = pct(here, .99); bySeat.push(q); if (!(q <= (worstCam?.q ?? 0))) worstCam = { q, ...cam }; }
    }
  }
  all.sort((a, b) => b[0] - a[0]); const d = all.map(a => a[0]), W = all[0] || [NaN];
  r.ok(d.length > 2000 && over(d) <= SHARE, `drawn hide (${names} meshes) against project(): ${d.length} pixels from ${bySeat.length} cameras, median ${f1(pct(d, .5))}, 99th ${f1(pct(d, .99))}, worst ${f1(W[0])} m (s=${f1(W[1])}, theta=${f1(W[2])}, t=${W[3]}); limit ${LIM} for 99%`);
  if (worstCam) r.note(`worst camera: 99th ${f1(worstCam.q)} m from ${worstCam.dist} m at s=${worstCam.s}, theta=${worstCam.theta}, t=${f1(worstCam.t)}`);
  r.ok(floats.length > 500 && over(floats) <= SHARE, `surface() floating in front of the drawn hide: 99th ${f1(pct(floats, .99))}, worst ${f1(Math.max(...floats))} m over ${floats.length} points; limit ${LIM} for 99%`);
  eye.dispose(); return r;
};

// Pinholes: a pixel whose ray passes well through the flesh, by project(), before it meets anything drawn. Tested at the four sample points of 4x multisampling, so hairline cracks count.
checks.gaps = async () => {
  const DEEP = 2, r = report(), [w, h] = size(), n = w * h, eye = new DepthEye(w, h), p = new THREE.Vector3(), e = new THREE.Vector3(), dir = new THREE.Vector3(), C = ctx.creature, fr = C.spine.frame(0);
  // Depth at which the ray is DEEP under the skin, or Infinity if it never is before zMax.
  const flesh = (x, y, zMax, z = 1) => { eye.ray(x, y, dir); const len = dir.length(); for (let i = 0; i < 60 && z < zMax; i++) { const q = C.project(p.copy(dir).multiplyScalar(z).add(e)); let d = q.distance; if (d < -DEEP) { const out = p.distanceTo(C.spine.frame(q.s, fr).pos); if (out < 90) return z; d = out - 80; } z += Math.max((d + DEEP) * 0.7, 0.25) / len; } return Infinity; };
  const spots = hits => { const o = []; for (const i of hits) { const x = i % w, y = Math.floor(i / w); if (!o.some(q => Math.hypot(q[0] - x, q[1] - y) < 30)) o.push([x, y]); } return o; }; // near pixels count as one place
  let shots = 0, bad = 0, badShots = 0, specks = 0, nan = 0, tested = 0, covered = 0; const list = []; begin(); // one flight through all the times: only the camera moves, and the flight does not look at it
  for (const [t, seats] of [[20, [[0.03, 1.2, 60], [0.08, -1.4, 90], [0.15, 0.2, 50], [0.24, 1.8, 120], [0.35, -0.7, 70]]], [24, [[0.02, -0.6, 45], [0.075, 1.5, 35], [0.13, 2.6, 80], [0.2, 1.0, 26], [0.33, -1.9, 60], [0.5, 0.6, 90]]], [28, [[0.05, 3.0, 70], [0.1, 0.9, 25], [0.17, -1.8, 110], [0.27, 1.1, 170], [0.4, 0.3, 40], [0.55, -1.2, 60], [0.7, 1.5, 70]]], [34, [[0.12, -2.4, 60], [0.3, 0.1, 30], [0.48, 1.7, 50], [0.62, -0.5, 80], [0.8, 0.9, 50], [0.93, -1.3, 40]]], [41, [[0.4, -1.6, 90], [0.6, 2.2, 60], [0.75, 0.4, 35], [0.88, -2.8, 50], [0.96, 1.0, 45]]]]) {
    simTo(t);
    for (const [s, th, dist] of seats) {
      const cam = around(s, th, dist, dist * 0.3, 55, 0.012); if (!cam) continue; shots++; eye.shoot(null, false, true); const F = eye.spots(), cand = [], grid = [], hits = []; eye.eye(e);
      for (let i = 0, k = 0; i < n; i++, k += 4) { if (F[k] < FAR) covered++; if (F[k + 1] > 0) cand.push(i); if (F[k + 2] > 0) specks++; if (F[k + 3] > 0) nan++; }
      for (let y = 12; y < h; y += 24) for (let x = 12; x < w; x += 24) grid.push(y * w + x); // catches whole missing patches
      const open = (i, from, far) => { tested++; const z = F[i * 4]; if (flesh(i % w, Math.floor(i / w), z, from) < z - far) hits.push(i); }; // far: a deep fold that project() does not know is not a hole
      // A pinhole in the hide is ringed by hide. Gaps between leaves, links and rays of a fin are ringed by something else and are meant to be there.
      for (const i of cand) { const c = F[i * 4 + 1]; if (Math.abs(C.project(eye.ray(i % w, Math.floor(i / w), p).multiplyScalar(c).add(e)).distance) < 2.5) open(i, c, 8); }
      const holes = hits.length; for (const i of grid) open(i, 1, 25); const weight = holes + (hits.length - holes) * 576;
      if (hits.length) { badShots++; bad += weight; ctx.env.clouds?.reset(); draw(12); list.push({ cam, hits, weight, holes, px: pixels() }); list.sort((x, y) => y.weight - x.weight); for (const x of list.slice(2)) x.px = null; }
    }
  }
  const LIMIT = 3;
  r.ok(shots >= 15 && bad <= LIMIT, `about ${bad} see-through pixels in ${badShots} of ${shots} pictures (${tested} rays tested, ${f1(covered / 1e6)} million body pixels), limit ${LIMIT}`);
  for (const { cam, hits, holes } of list.slice(0, 5)) { const i = hits[0]; r.note(`t=${f1(cam.t)} camera s=${cam.s} theta=${cam.theta} ${cam.dist} m: ${holes} pinhole pixels and ${hits.length - holes} open grid points in ${spots(hits).length} places, first at x=${i % w} y=${h - 1 - Math.floor(i / w)}`); }
  r.ok(nan === 0, `not-a-number or infinite pixels: ${nan}`); r.note(`lone bright pixels before antialiasing: ${specks}, ${f1(specks / covered * 1e6)} per million`);
  for (const [k, { hits, px }] of list.slice(0, 2).entries()) { r.pictures.push(picture(`gaps-${k}`, px, w, h, g => { g.strokeStyle = '#f0f'; g.lineWidth = 2; for (const [x, y] of spots(hits)) { g.beginPath(); g.arc(x, h - 1 - y, 24, 0, 7); g.stroke(); } })); }
  eye.dispose(); return r;
};

// How the picture moves at a tile, and what its mean brightness does once that is followed. The movement is the median over pairs of frames two apart,
// so a patch that flashes cannot pass by claiming to have come from somewhere else: things keep their speed over a few sixtieths of a second.
function halve(L, w, h) { const W = w >> 1, H = h >> 1, o = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0, q = y * W, p = 2 * y * w; x < W; x++, p += 2) o[q + x] = (L[p] + L[p + 1] + L[p + w] + L[p + w + 1]) / 4; return o; }
function follower(F, w, h, TILE, W, H) {
  const w4 = w >> 2, h4 = h >> 2, Q = F.map(L => halve(halve(L, w, h), w >> 1, h >> 1)), cache = new Map(), mid = v => v.sort((x, y) => x - y)[v.length >> 1];
  // Best place in B for the n-pixel block of A at (x0, y0), near the shift (cx, cy): [dx, dy, difference of the means, mismatch].
  const seek = (A, B, W, H, x0, y0, n, cx, cy, rx, ry) => { let best = Infinity, bx = cx, by = cy, mean = 0, miss = Infinity; for (let dy = cy - ry; dy <= cy + ry; dy++) for (let dx = cx - rx; dx <= cx + rx; dx++) { if (x0 + dx < 0 || y0 + dy < 0 || x0 + dx + n > W || y0 + dy + n > H) continue; let sad = (Math.abs(dx - cx) + Math.abs(dy - cy)) * 0.05, sum = 0; for (let y = 0; y < n && sad < best; y++) for (let x = 0, a = (y0 + y) * W + x0, b = (y0 + y + dy) * W + x0 + dx; x < n; x++) { const d = A[a + x] - B[b + x]; sad += Math.abs(d); sum += d; } if (sad < best) { best = sad; bx = dx; by = dy; mean = sum / (n * n); miss = sad; } } return [bx, by, mean, miss]; };
  // Pixels from one frame to the one before, or null where the pairs do not agree (faster than 64 pixels a frame, or no such thing).
  const speed = (i, j) => { if (i < 0 || j < 0 || i >= W || j >= H) return null; const k = j * W + i; if (!cache.has(k)) { const X = [], Y = [], x = clamp((i * TILE >> 2) - 2, 0, w4 - 8), y = clamp((j * TILE >> 2) - 2, 0, h4 - 8); for (let f = 2; f < F.length; f += 2) { const m = seek(Q[f], Q[f - 2], w4, h4, x, y, 8, 0, 0, 32, 22); X.push(m[0] * 2); Y.push(m[1] * 2); } const vx = mid([...X]), vy = mid([...Y]), off = mid(X.map((q, o) => Math.hypot(q - vx, Y[o] - vy))); cache.set(k, off <= 4 ? [vx, vy] : null); } return cache.get(k); };
  // Every 8-pixel quarter takes whichever movement found at or beside the tile suits it best: at an outline there are two.
  const change = (A, B, tx, ty, V, sign) => { let sum = 0; for (const [ox, oy] of [[0, 0], [8, 0], [0, 8], [8, 8]]) { let best = [0, 0, 0, Infinity]; for (const [x, y] of V) { const m = seek(A, B, w, h, tx + ox, ty + oy, 8, x * sign, y * sign, 4, 4); if (m[3] < best[3]) best = m; } sum += best[2]; } return Math.abs(sum) / 4; };
  return (i, j, k) => { const seen = new Map(); let lost = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const v = speed(i + x, j + y); if (v) seen.set(v.join(), v); else lost++; } const V = [...seen.values()]; return V.length && lost < 3 ? Math.min(change(F[k], F[k - 1], i * TILE, j * TILE, V, 1), change(F[k - 1], F[k], i * TILE, j * TILE, V, -1)) : null; };
}

// Neighbouring frames in a straight glide. A tile flickers when its mean brightness leaves the smooth trend of the frames round it
// AND following the picture's own movement does not explain it. The glider itself is hidden: its scarf may flap.
checks.flicker = async () => {
  const LEVEL = 2.5, SHARE = 0.002, PEAK = 10, T = 12, TILE = 16, r = report(), [w, h] = size(), W = Math.floor(w / TILE), H = Math.floor(h / TILE), n = W * H; const X = Array.from({ length: T }, (_, i) => i - (T - 1) / 2), s2 = X.reduce((a, x) => a + x * x, 0), s4 = X.reduce((a, x) => a + x ** 4, 0), den = T * s4 - s2 * s2;
  for (const [name, t] of [['glide', 5], ['shape', 13], ['breach-rise', 23], ['breach-over', 33]]) {
    begin(); simTo(t - 1); fly(straight); sim(30); ctx.env.reset(); const seen = ctx.flight.object.visible; ctx.flight.object.visible = false; SH.step(30, 1 / FPS);
    const F = [], M = []; let last; for (let k = 0; k < T; k++) { SH.step(1, 1 / FPS); last = pixels(last); const L = Uint8Array.from(luma(last)), m = new Float32Array(n); for (let y = 0; y < H * TILE; y++) for (let x = 0, o = y * w, q = Math.floor(y / TILE) * W; x < W * TILE; x++) m[q + (x >> 4)] += L[o + x]; for (let i = 0; i < n; i++) m[i] /= TILE * TILE; F.push(L); M.push(m); }
    ctx.flight.object.visible = seen;
    const whole = M.map(m => m.reduce((a, x) => a + x, 0) / n), trend = v => { let a = 0, b = 0, c = 0; v.forEach((y, i) => { a += y; b += y * X[i]; c += y * X[i] * X[i]; }); const q = (T * c - s2 * a) / den, k0 = (a - q * s2) / T; return v.map((y, i) => y - (k0 + b / s2 * X[i] + q * X[i] * X[i])); };
    const follow = follower(F, w, h, TILE, W, H), fast = new Set(), heat = new Float32Array(n), v = new Array(T); let raw = 0;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < T; k++) v[k] = M[k][i]; const e = trend(v), amp = Math.max(...e.map(Math.abs)); if (amp <= LEVEL) { heat[i] = amp; continue; } raw++;
      // Take the two frames with the largest step off the trend. Follow the patch from each to the other: real flicker differs both ways, while something
      // coming out from behind something else differs only one way.
      let k = 1; for (let j = 2; j < T; j++) if (Math.abs(e[j] - e[j - 1]) > Math.abs(e[k] - e[k - 1])) k = j; const c = follow(i % W, Math.floor(i / W), k); if (c === null) { fast.add(i); continue; } heat[i] = Math.min(amp, c); if (heat[i] <= LEVEL) continue;
      // An outline sweeping across: the tile goes one way only, to a brightness that a tile beside it already had. A flash comes back; a pop has no such neighbour.
      let hi = v[0], lo = v[0], drop = 0, rise = 0; for (const y of v) { hi = Math.max(hi, y); lo = Math.min(lo, y); drop = Math.max(drop, hi - y); rise = Math.max(rise, y - lo); }
      let a = Infinity, b = -Infinity; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = i % W + x, Y = Math.floor(i / W) + y; if ((x || y) && X >= 0 && Y >= 0 && X < W && Y < H) { const m = M[k - 1][Y * W + X]; a = Math.min(a, m); b = Math.max(b, m); } } if (Math.min(drop, rise) <= LEVEL && v[k] >= a - 1 && v[k] <= b + 1) heat[i] = LEVEL;
    }
    const order = [...heat.keys()].sort((a, b) => heat[b] - heat[a]), count = heat.reduce((a, x) => a + (x > LEVEL), 0), pump = Math.max(...trend(whole).map(Math.abs)), good = r.ok(count / n <= SHARE && heat[order[0]] <= PEAK && pump <= 0.5 && fast.size <= n * 0.15, `${name.padEnd(11)} t=${t}: ${count} of ${n} tiles flicker over ${LEVEL} levels (limit ${Math.floor(n * SHARE)}; ${raw} before following movement, ${fast.size} too fast to judge), worst ${f1(heat[order[0]])} (limit ${PEAK}), whole picture ${f1(pump)} (limit 0.5)`);
    if (count) r.note(`  worst tiles x,y=level: ${order.slice(0, 6).filter(i => heat[i] > LEVEL).map(i => `${(i % W) * TILE},${h - (Math.floor(i / W) + 1) * TILE}=${f1(heat[i])}`).join('  ')}`);
    r.pictures.push(picture(`flicker-${name}`, last, w, h, g => { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, w, h); for (const i of fast) { g.fillStyle = 'rgba(190,80,255,0.5)'; g.fillRect((i % W) * TILE, h - (Math.floor(i / W) + 1) * TILE, TILE - 1, TILE - 1); } for (let i = 0; i < n; i++) { const x = heat[i] / LEVEL; if (x < 0.25) continue; g.fillStyle = x > 1 ? `rgba(255,${Math.round(Math.max(0, 200 - x * 60))},0,0.9)` : `rgba(60,140,255,${f1(x * 0.7)})`; g.fillRect((i % W) * TILE, h - (Math.floor(i / W) + 1) * TILE, TILE - 1, TILE - 1); } }, 0.5));
  }
  return r;
};

// After loading, playing must not build shaders or send big blocks to the graphics card. Hooks sit under three.js, so nothing slips past.
checks.compile = async ({ keys }) => {
  // Part of a texture may be sent from a big array: then the size of the part counts, at most four numbers a pixel.
  const BIG = 1 << 20, r = report(), log = [], up = []; let frameBytes = 0, peak = [0, 0]; const bytes = a => { for (const x of a) if (x?.byteLength !== undefined) return x.byteLength; else if (x && typeof x === 'object' && x.width && x.height) return x.width * x.height * 4; return 0; }, undo = [];
  const hook = (name, fn) => { const own = gl[name]; gl[name] = function (...a) { fn(a); return own.apply(gl, a); }; undo.push(() => delete gl[name]); }, known = new Set((R.info.programs || []).map(p => p.cacheKey)), at = () => f1(ctx.time);
  hook('linkProgram', () => log.push(at())); for (const f of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'bufferData', 'bufferSubData', 'texStorage2D', 'texStorage3D']) hook(f, a => { const b = f.startsWith('texStorage') ? 0 : f === 'texSubImage2D' && a.length > 8 && a[8]?.BYTES_PER_ELEMENT ? Math.min(bytes(a), a[4] * a[5] * 4 * a[8].BYTES_PER_ELEMENT) : bytes(a); frameBytes += b; if (b >= BIG) up.push(`${f} ${f1(b / 1e6)} MB at t=${at()}`); });
  const play = (sec, every) => { const n = Math.round(sec * FPS / every); for (let i = 0; i < n; i++) { frameBytes = 0; sim(every - 1); SH.step(1, 1 / FPS); if (frameBytes > peak[0]) peak = [frameBytes, at()]; } };
  begin(); play(60, 3); simTo(90); SH.step(1, 1 / FPS); play(8, 6); const auto = log.length; // the opening, then the second breach
  ctx.game.start(); ctx.autoplay = false; for (const [key, sec] of [['Space', 1], ['ShiftLeft', 1], ['ArrowLeft', 1], ['ArrowDown', 1], ['ArrowUp', 2], ['KeyE', 0.5]]) { dispatchEvent(new KeyboardEvent('keydown', { code: key, key })); play(sec, 3); dispatchEvent(new KeyboardEvent('keyup', { code: key, key })); }
  ctx.game.pause(true); ctx.game.restart(); ctx.game.pause(true); play(1, 3); undo.forEach(f => f());
  const fresh = (R.info.programs || []).filter(p => !known.has(p.cacheKey)).map(p => p.name || p.type || 'unnamed'); ctx.game.started = false; ctx.game.paused = false; SH.run(false);
  r.ok(log.length === 0, `programs linked after loading: ${log.length}${log.length ? ` at t=${[...new Set(log)].slice(0, 8)} (${auto} in the opening, ${log.length - auto} under player control) ${fresh.slice(0, 6)}` : ''}; ${known.size} known at start`);
  r.ok(up.length === 0, `uploads of 1 MB or more after loading: ${up.length} ${up.slice(0, 4).join('; ')}`); r.ok(peak[0] < 2 * BIG, `most sent in one drawn frame: ${f1(peak[0] / 1e3)} kB at t=${peak[1]} (limit 2 MB)`); return r;
};
