// Checks of the simulation: spine, motion, determinism, clearance, reset.
import { THREE, SH, ctx, R, gl, LENGTH, FPS, checks, f1, clamp, pct, report, begin, sim, simTo, fly, straight, silent, draw, pixels, luma, picture, size, view, girth, DepthEye } from './lib.js';

// GPU shSpine against CPU Spine.frame, at 4096 places along the body, in several poses.
checks.spine = async () => {
  const LIMIT = 0.01, r = report(), { GLSL_SPINE } = await import(new URL('src/core/shared.js', document.baseURI).href), N = 4096, rows = 6;
  const rt = new THREE.WebGLRenderTarget(N, rows, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }), buf = new Float32Array(N * rows * 4);
  const mat = new THREE.ShaderMaterial({ depthTest: false, uniforms: { uSpineTex: ctx.U.uSpineTex }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'precision highp float;\n' + GLSL_SPINE + `void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float s = float(p.x) / ${(N - 1).toFixed(1)} * 1.02 - 0.01; SpineFrame f = shSpine(s);
      gl_FragColor = p.y == 0 ? vec4(f.pos, f.scale) : p.y == 1 ? vec4(f.tan, f.stretch) : p.y == 2 ? vec4(f.up, 1.0) : p.y == 3 ? vec4(f.right, 1.0) : p.y == 4 ? vec4(f.vel, 1.0) : vec4(f.pos + f.up * 58.0 + f.right * 58.0, 1.0); }` });
  const scene = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), cam = new THREE.Camera(); q.frustumCulled = false; scene.add(q);
  const worst = { pos: [0], skin: [0], dir: [0], vel: [0], scale: [0], unit: [0] }, up = (k, v, s) => { if (!(v <= worst[k][0])) worst[k] = [v, s, ctx.time]; }, f = ctx.creature.spine.frame(0), v = new THREE.Vector3();
  begin();
  for (const t of [0.1, 12, 17.1, 20, 24, 28, 34, 45]) {
    simTo(t); R.setRenderTarget(rt); R.render(scene, cam); gl.readPixels(0, 0, N, rows, gl.RGBA, gl.FLOAT, buf); R.setRenderTarget(null);
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1) * 1.02 - 0.01, at = row => { const k = (row * N + i) * 4; return v.set(buf[k], buf[k + 1], buf[k + 2]); }; ctx.creature.spine.frame(s, f);
      up('pos', at(0).distanceTo(f.pos), s); up('dir', at(1).distanceTo(f.tan), s); up('dir', at(2).distanceTo(f.up), s); up('dir', at(3).distanceTo(f.right), s); up('vel', at(4).distanceTo(f.vel), s);
      up('skin', at(5).distanceTo(f.pos.clone().addScaledVector(f.up, 58).addScaledVector(f.right, 58)), s); up('scale', Math.max(Math.abs(buf[i * 4 + 3] - f.scale), Math.abs(buf[(N + i) * 4 + 3] - f.stretch)), s);
      up('unit', Math.max(Math.abs(f.tan.length() - 1), Math.abs(f.up.length() - 1), Math.abs(f.tan.dot(f.up))), s);
    }
  }
  const say = k => `${worst[k][0].toExponential(1)}${worst[k].length > 1 ? ` at s=${f1(worst[k][1])} t=${f1(worst[k][2])}` : ''}`;
  r.ok(worst.pos[0] <= LIMIT, `centre line: ${say('pos')} m (limit ${LIMIT})`); r.ok(worst.skin[0] <= LIMIT, `point 82 m out on the frame: ${say('skin')} m (limit ${LIMIT})`);
  r.ok(worst.vel[0] <= LIMIT, `velocity: ${say('vel')} m/s (limit ${LIMIT})`); r.ok(worst.scale[0] <= 1e-4, `scale and stretch: ${say('scale')} (limit 1e-4)`); r.ok(worst.unit[0] <= 1e-4 && worst.dir[0] <= 1e-3, `directions differ by ${say('dir')}, not square or unit by ${say('unit')}`);
  rt.dispose(); mat.dispose(); return r;
};

// 0 to 70 s at 1/60 s, 60 body points, centre line. "Seen" means the back is above the local cloud top less 30 m: jumps deep in cloud are only noted.
checks.motion = async () => {
  const LIM = { jump: 1.5, acc: 100, jerk: 200, bend: 1.5, stretch: [0.85, 1.15], up: 4, velErr: 6 };
  const r = report(), P = 60, STATIONS = 10, sp = ctx.creature.spine, S = i => (i + 0.5) / P, H = 6;
  let breachAt = null; const onBreach = () => { breachAt ??= ctx.time; }; ctx.events.addEventListener('breach', onBreach); begin();
  const rad = Array.from({ length: P }, (_, i) => girth(S(i))), hist = [], w = {}, worst = (k, v, i, t = ctx.time) => { if (!(w[k]?.v >= v)) w[k] = { v, s: S(i), t }; };
  const least = (k, v, i) => { if (!(w[k]?.v <= v)) w[k] = { v, s: S(i), t: ctx.time }; }, frame = sp.frame(0), perPoint = new Float64Array(P), hiddenJumps = new Set(), bends = [];
  const total = 70 * FPS, rest = LENGTH / 127; let pathMin = 9, pathMax = 0;
  for (let n = 0; n < total; n++) {
    sim(1); const now = { p: new Float64Array(P * 3), v: null, a: null, vel: new Float64Array(P * 3), up: new Float64Array(P * 3), seen: new Uint8Array(P) };
    for (let i = 0; i < P; i++) { sp.frame(S(i), frame); const k = i * 3; frame.pos.toArray(now.p, k); frame.vel.toArray(now.vel, k); frame.up.toArray(now.up, k); now.seen[i] = frame.pos.y + rad[i] > ctx.env.cloudHeight(frame.pos.x, frame.pos.z) - 30 ? 1 : 0; }
    const prev = hist.at(-1), len = (a, i) => Math.hypot(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
    if (prev) {
      now.v = now.p.map((x, k) => (x - prev.p[k]) * FPS);
      if (prev.v) for (let i = 0; i < P; i++) {
        const k = i * 3, seen = now.seen[i] || prev.seen[i], dv = Math.hypot(now.v[k] - prev.v[k], now.v[k + 1] - prev.v[k + 1], now.v[k + 2] - prev.v[k + 2]);
        if (seen) { worst('jump', dv, i); perPoint[i] = Math.max(perPoint[i], dv); } else if (dv > LIM.jump) { hiddenJumps.add(f1(ctx.time)); worst('hidden', dv, i); }
        const turn = Math.acos(clamp(now.up[k] * prev.up[k] + now.up[k + 1] * prev.up[k + 1] + now.up[k + 2] * prev.up[k + 2], -1, 1)) * 180 / Math.PI; if (seen) worst('up', turn, i);
        if (seen && dv < LIM.jump) worst('velErr', Math.hypot(now.v[k] - now.vel[k], now.v[k + 1] - now.vel[k + 1], now.v[k + 2] - now.vel[k + 2]), i);
        if (seen) worst('speed', len(now.v, i), i);
      }
    }
    hist.push(now); if (hist.length > 3 * H + 1) hist.shift();
    // Acceleration and jerk over 0.1 s steps: a 32-bit position a few km out is too coarse to difference three times over one frame.
    if (hist.length === 3 * H + 1 && n % 2 === 0) { const [a, b, c, d] = [0, H, 2 * H, 3 * H].map(j => hist[j]), h = H / FPS; for (let i = 0; i < P; i++) if (a.seen[i] || d.seen[i]) { const k = i * 3, q = o => [d.p[k + o] - 2 * c.p[k + o] + b.p[k + o], d.p[k + o] - 3 * c.p[k + o] + 3 * b.p[k + o] - a.p[k + o]], x = q(0), y = q(1), z = q(2); worst('acc', Math.hypot(x[0], y[0], z[0]) / (h * h), i); worst('jerk', Math.hypot(x[1], y[1], z[1]) / (h * h * h), i); } }
    if (n % 6 === 0) { // pose: bend radius, stretch, self-intersection
      const D = sp.data;
      for (let i = 1; i < 127; i++) {
        const a = (i - 1) * 4, b = i * 4, c = (i + 1) * 4, A = Math.hypot(D[b] - D[a], D[b + 1] - D[a + 1], D[b + 2] - D[a + 2]), B = Math.hypot(D[c] - D[b], D[c + 1] - D[b + 1], D[c + 2] - D[b + 2]), C = Math.hypot(D[c] - D[a], D[c + 1] - D[a + 1], D[c + 2] - D[a + 2]);
        const p = (A + B + C) / 2, area = Math.sqrt(Math.max(p * (p - A) * (p - B) * (p - C), 0)), R1 = area > 1e-6 ? A * B * C / (4 * area) : 1e9, near = rad[Math.min(P - 1, Math.floor(i / 127 * P))] * D[b + 3], at = i / 127 * P - 0.5; least('bend', R1 / near, at); least('bendR', R1, at); worst('long', A / rest, at); least('short', A / rest, at);
      }
      for (let i = 0; i < P; i++) for (let j = i + 1; j < P; j++) { const arc = (j - i) / P * LENGTH, sum = rad[i] + rad[j]; if (arc < sum * 1.6) continue; const d = Math.hypot(now.p[i * 3] - now.p[j * 3], now.p[i * 3 + 1] - now.p[j * 3 + 1], now.p[i * 3 + 2] - now.p[j * 3 + 2]) - sum; least('self', d, i); }
    }
    if (breachAt !== null && n % 3 === 0 && ctx.time < breachAt + 45) { // curvature vector at stations, for the travelling-bend test
      const row = new Float64Array(STATIONS * 3); for (let i = 0; i < STATIONS; i++) { const s = 0.04 + 0.92 * i / (STATIONS - 1), e = 0.03, a = sp.frame(clamp(s - e, 0, 1)).tan, b = sp.frame(clamp(s + e, 0, 1)).tan; b.sub(a).toArray(row, i * 3); } bends.push(row);
    }
  }
  ctx.events.removeEventListener('breach', onBreach);
  const at = k => w[k] ? `${f1(w[k].v)} (s=${f1(w[k].s)}, t=${f1(w[k].t)})` : 'none seen';
  r.ok(w.jump && w.jump.v <= LIM.jump, `velocity jump between frames: ${at('jump')} m/s, limit ${LIM.jump}; head / middle / tail ${[5, 30, 57].map(i => f1(perPoint[i])).join(' / ')}`);
  r.ok(w.acc && w.acc.v <= LIM.acc, `acceleration: ${at('acc')} m/s2, limit ${LIM.acc}`); r.ok(w.jerk && w.jerk.v <= LIM.jerk, `jerk: ${at('jerk')} m/s3, limit ${LIM.jerk}`);
  r.note(`top speed ${at('speed')} m/s; jumps while hidden in cloud: ${hiddenJumps.size ? `${at('hidden')} m/s at t=${[...hiddenJumps].slice(0, 5)}` : 'none'}`);
  r.ok(w.velErr && w.velErr.v <= LIM.velErr, `stored velocity row differs from real motion by ${at('velErr')} m/s, limit ${LIM.velErr}`); r.ok(w.up && w.up.v <= LIM.up, `skin roll per frame: ${at('up')} deg, limit ${LIM.up}`);
  r.ok(w.bend.v >= LIM.bend, `tightest bend: radius ${f1(w.bend.v)} x body radius (s=${f1(w.bend.s)}, t=${f1(w.bend.t)}), limit ${LIM.bend}; smallest radius ${at('bendR')} m`);
  r.ok(w.self.v > 0, `nearest two parts of the body: ${at('self')} m apart (negative is overlap)`); r.ok(w.short.v >= LIM.stretch[0], `shortest stretch of body: ${at('short')} x rest length, limit ${LIM.stretch[0]}`); r.ok(w.long.v <= LIM.stretch[1], `longest stretch of body: ${at('long')} x rest length, limit ${LIM.stretch[1]}`);
  // Delay of the bend from each station to the next, by cross-correlation of the curvature vectors.
  const n = bends.length, lags = [], L = 300;
  for (let i = 0; i + 1 < STATIONS && n; i++) {
    let best = [-2, 0]; for (let g = -L; g <= L; g++) { let xy = 0, xx = 0, yy = 0; for (let j = Math.max(0, -g); j < Math.min(n, n - g); j++) for (let o = 0; o < 3; o++) { const x = bends[j][i * 3 + o], y = bends[j + g][i * 3 + 3 + o]; xy += x * y; xx += x * x; yy += y * y; } const c = xy / Math.sqrt(xx * yy + 1e-30), cover = Math.min(1, (n - Math.abs(g)) / (n * 0.5)); if (c * cover > best[0]) best = [c * cover, g / 20]; }
    lags.push(best);
  }
  const sure = lags.filter(l => l[0] > 0.5), sum = sure.reduce((a, l) => a + l[1], 0), back = sure.filter(l => l[1] <= 0.05).length;
  r.ok(sure.length >= 6 && back === 0 && sum > 3, `bend travels head to tail: ${f1(sum)} s in all, step by step ${lags.map(l => (l[0] > 0.5 ? '' : '?') + f1(l[1])).join(' ')} s (? = weak match, 0 or less = wrong way)`);
  return r;
};

// Two runs to 28 s, the second after deliberate mess, must match in body, player, camera and picture.
checks.determinism = async () => {
  const r = report(), T = 28, run = () => {
    begin(); const log = []; for (let t = 0; t < T; t++) { if (t === T - 1) { sim(30); SH.step(30, 1 / FPS); } else sim(FPS); const f = ctx.flight; log.push({ spine: Float32Array.from(ctx.creature.spine.data), player: [...f.pos.toArray(), ...f.vel.toArray(), ...f.quat.toArray(), f.speed, f.boost], camera: [...ctx.camera.position.toArray(), ...ctx.camera.quaternion.toArray(), ctx.camera.fov] }); }
    return { log, px: pixels().slice() };
  };
  const a = run(); fly(s => { s.x = 0.7; s.y = -0.3; s.boost = true; }); SH.step(90, 1 / 47); SH.goto('wide'); const b = run(), [w, h] = size();
  for (const k of ['spine', 'player', 'camera']) { let worst = 0, first = null; a.log.forEach((x, t) => x[k].forEach((v, i) => { const d = Math.abs(v - b.log[t][k][i]); if (!(d <= 1e-3)) first ??= t + 1; if (!(d <= worst)) worst = d; })); r.ok(worst <= 1e-3, `${k}: largest difference ${worst.toExponential(1)}${first ? `, first apart at t=${first}` : ''} (limit 1e-3)`); }
  let sum = 0, big = 0; const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h * 4; i += 4) { const e = Math.max(Math.abs(a.px[i] - b.px[i]), Math.abs(a.px[i + 1] - b.px[i + 1]), Math.abs(a.px[i + 2] - b.px[i + 2])); sum += e; if (e > 8) big++; d[i] = d[i + 1] = d[i + 2] = Math.min(255, e * 16); }
  const ok = r.ok(sum / (w * h) <= 0.5 && big / (w * h) <= 0.001, `picture at ${T} s: mean difference ${f1(sum / (w * h))} of 255 (limit 0.5), ${f1(big / (w * h) * 1e6)} per million pixels differ by over 8 (limit 1000)`);
  if (!ok) r.pictures.push(picture('determinism-difference-x16', d, w, h)); return r;
};

// How close a hands-off player comes to the hide, and to anything drawn (fins, trees, chains), while it breaches.
checks.clearance = async () => {
  const LIM = { min: 8, far: 200 }, r = report(), eye = new DepthEye(128, 128), dir = new THREE.Vector3(), look = new THREE.Vector3();
  const flights = [['straight from the start', s => straight(s)], ['turned right, then straight', s => { straight(s); if (ctx.time > 6 && ctx.time < 9) s.x = 0.6; }], ['autopilot', null]];
  for (const [name, hands] of flights) {
    begin(); fly(hands); simTo(16.5); let hide = [1e9], drawn = [1e9], beside = 0, low = 1e9, high = -1e9; const pos = ctx.flight.pos;
    while (ctx.time < 52) {
      let d = 1e9; for (let i = 0; i < 20; i++) { sim(1); const q = ctx.creature.project(pos); d = q.distance; if (d < hide[0]) hide = [d, ctx.time, q.s, q.theta]; if (d < LIM.far) beside += 1 / FPS; low = Math.min(low, pos.y); high = Math.max(high, pos.y); }
      if (d < 220) for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.001, 1, 0], [0.001, -1, 0]]) {
        view(pos, look.set(x, y, z).add(pos), 90); const D = eye.shoot(); for (let i = 0; i < 128 * 128; i++) { const z = D[i * 4]; if (z < drawn[0]) { const m = z * eye.ray(i % 128, Math.floor(i / 128), dir).length(); if (m < drawn[0]) drawn = [m, ctx.time]; } }
      }
    }
    r.ok(hide[0] >= LIM.min && Math.min(hide[0], drawn[0]) >= LIM.min, `${name}: nearest hide ${f1(hide[0])} m (t=${f1(hide[1])}, s=${f1(hide[2])}, theta=${f1(hide[3])}), nearest anything drawn ${drawn[0] < 1e9 ? `${f1(drawn[0])} m (t=${f1(drawn[1])})` : 'never near'}; limit ${LIM.min}`);
    r.ok(hide[0] <= LIM.far, `${name}: within ${LIM.far} m for ${f1(beside)} s; player height ${f1(low)} to ${f1(high)} m`);
  }
  eye.dispose(); fly(null); return r;
};

// The player's restart, from the middle of the breach to a finished first frame.
checks.reset = async () => {
  const LIMIT = 2000, r = report(), first = () => new Promise(done => { const own = Object.getPrototypeOf(ctx.env).render; ctx.env.render = function (...a) { own.apply(this, a); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); delete ctx.env.render; done(performance.now()); }; });
  begin(); simTo(28); ctx.game.start(); ctx.game.pause(true); const ms = [];
  for (let i = 0; i < 3; i++) { sim(20 * FPS); const wait = first(), t0 = performance.now(); ctx.game.restart(); ms.push(await wait - t0); ctx.game.pause(true); }
  const time = ctx.time; ctx.game.started = false; ctx.game.paused = false; ctx.audio.setPaused?.(false); SH.run(false); fly(null);
  r.ok(Math.max(...ms) <= LIMIT, `restart to first finished frame: ${ms.map(m => f1(m)).join(', ')} ms (limit ${LIMIT})`); r.ok(time < 0.2, `clock after restart: ${f1(time)} s`); return r;
};
