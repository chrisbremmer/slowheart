// What a player sees on a steered flight: the keys of a flight plan, the player's own camera, the whole game in exact steps.
// Every sample is one moment drawn four times: as it is, without water and mist, without glider and creature, and without all of them.
// What changes between two of these pictures is what the thing left out adds, so a line can say what is hidden, how much of it, and by what.
import { THREE, SH, ctx, R, FPS, FAR, checks, f1, rng, report, begin, draw, pixels, picture, size, DepthEye } from './lib.js';
import { PLANS } from './plans.js';
import { Pilot, frameOf } from './film.js';

export const LIM = {
  long: 1,          // seconds: the glider, the picture or the body may be covered for a moment, but not for longer than this at a time
  glider: 50,       // percent of its contrast that the glider must keep behind water and mist
  mist: 20,         // percent of the picture that water and mist may change plainly
  veil: 40,         // percent of the body in the picture that they may rub out; in photos of breaching whales spray hides 5 to 10
  head: 40,         // percent of the skin of head and throat that water may change once the head is in clear air: more, and it looks like glass
  glass: 20,        // percent of that skin that may take on the color of what is behind the body
  thin: 1,          // percent of the body, inside its outline, that may be drawn with alpha below 1
  share: 0.3, ends: 0.5, burst: 2, dive: 2.5, // head and tail count as seen when this share of their skin towards the camera shows; asked of this share of the samples, in the seconds after the burst and before the dive
  warn: 2, white: 3, // seconds, of the 4.5 before the glider flies into a tower, for which its wall must have been in plain sight; and the longest stay inside
};
const AGAIN = 4.5, PLAIN = 24, EVERY = 30, WARM = 3, START = 14, HEAD = [0.012, 0.07], TAIL = [0.93, 0.99], V = () => new THREE.Vector3();
const without = (objects, fn) => { const was = objects.map(o => o.visible); for (const o of objects) o.visible = false; try { return fn(); } finally { objects.forEach((o, i) => { o.visible = was[i]; }); } };
const half = x => { const e = (x & 0x7c00) >> 10, f = x & 0x3ff; return e === 0 ? f / 1024 / 16384 : e === 31 ? 99 : 2 ** (e - 15) * (1 + f / 1024); };
const apart = (a, b, k) => Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2])); // largest difference of a color channel
const over = p => p.y - Math.max(ctx.env.cloudHeight(p.x, p.z), -40); // metres over the cloud tops; a hole counts as cloud at -40

// The pictures of one moment and what they say. shoot() may be called at any time in a flight and leaves the game as it was.
export class Scene {
  constructor() { const [w, h] = size(); Object.assign(this, { w, h, n: w * h, eye: new DepthEye(w, h), wings: new DepthEye(w, h, ctx.flight.object), alpha: new Uint16Array(w * h * 4), px: {}, p: V(), q: V() }); }
  take(name) { draw(); this.px[name] = pixels(this.px[name]); }
  shoot() {
    this.pictures(); R.readRenderTargetPixels(this.eye.rt, 0, 0, this.w, this.h, this.alpha);
    return { t: ctx.time, ...this.glider(), ...this.body(), mist: this.mist() };
  }
  pictures() {
    const solid = [ctx.creature.object, ctx.flight.object], water = [ctx.fx.object];
    this.take('all'); without(solid, () => this.take('open')); without(water, () => { this.take('dry'); without(solid, () => this.take('dryOpen')); }); this.depth = this.eye.shoot();
  }
  // Percent of its contrast against its background that the glider keeps when water and mist are switched on.
  glider() {
    const { w, h, depth: D, eye, px } = this, G = this.wings.shoot(), [x, y, z] = eye.pixel(ctx.flight.pos), reach = z > 1 ? 12 / z / eye.m.ty * h / 2 : 0, x0 = Math.max(2, Math.floor(x - reach)), x1 = Math.min(w - 2, Math.ceil(x + reach)), y0 = Math.max(2, Math.floor(y - reach)), y1 = Math.min(h - 2, Math.ceil(y + reach));
    this.box = [x0, y0, x1, y1]; let wing = 0, near = 0; const mine = k => G[k] < FAR && G[k] < D[k] + 5; for (let j = y0; j < y1; j++) for (let i = x0, k = (j * w + x0) * 4; i < x1; i++, k += 4) if (mine(k)) { wing++; if (D[k] < FAR) near++; }
    // In front of the body the pictures without both would compare the glider with the sky behind the body: two more, without the glider alone.
    if (near > wing * 0.1) without([ctx.flight.object], () => { this.take('noWing'); without([ctx.fx.object], () => this.take('dryNoWing')); });
    const a = px.all, b = near > wing * 0.1 ? px.noWing : px.open, c = px.dry, d = near > wing * 0.1 ? px.dryNoWing : px.dryOpen; let sum = 0, kept = 0;
    for (let j = y0; j < y1; j++) for (let i = x0, k = (j * w + x0) * 4; i < x1; i++, k += 4) { if (!mine(k)) continue; const e = apart(c, d, k); if (e <= 10) continue; sum += e; kept += Math.min(apart(a, b, k), e); }
    return { wing, kept: sum ? kept / sum * 100 : 0, stands: wing ? sum / wing : 0 }; // stands: levels by which it stands out on average with water and mist off
  }
  // Percent of the picture that water and mist change plainly.
  mist() { const { all, dry } = this.px; let m = 0; for (let k = 0, e = this.n * 4; k < e; k += 4) if (apart(all, dry, k) > PLAIN) m++; return m / this.n * 100; }
  // Inside the outline of the body, two pixels from its edge. thin: percent with alpha below 1, a body like glass. veil: percent that stands out
  // from what is behind it when dry, but no longer with water and mist: they have rubbed it out.
  body() {
    const { w, h, depth: D, alpha } = this, { all, open, dry, dryOpen } = this.px, e = 8 * w, [x0, y0, x1, y1] = this.box; let body = 0, thin = 0, clear = 0, veil = 0;
    for (let y = 2; y < h - 2; y++) for (let x = 2, k = (y * w + 2) * 4; x < w - 2; x++, k += 4) {
      if (D[k] >= FAR || D[k - 8] >= FAR || D[k + 8] >= FAR || D[k - e] >= FAR || D[k + e] >= FAR) continue; body++; if (half(alpha[k + 3]) < 0.97) thin++;
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue; const d = apart(dry, dryOpen, k); if (d < 30) continue; clear++; if (apart(all, open, k) < d * 0.4) veil++; }
    return { body: body / this.n * 100, thin: body ? thin / body * 100 : 0, veil: clear > this.n * 0.03 ? veil / clear * 100 : 0 }; // of a body that takes up a fair part of the picture
  }
  // The skin of head and throat, every second pixel. wet: percent whose color water and mist change. through: percent whose color moves part of the
  // way from dry skin to what is behind the body, as in glass. gone: percent that moves most of the way, as in thick mist.
  head() {
    const { w, h, depth: D, eye, p, q } = this, { all, open, dry } = this.px, S = ctx.creature.spine.data, N = S.length / 16, near = Math.floor(0.16 * (N - 1)), next = Math.ceil(0.24 * (N - 1)), e = 8 * w; let skin = 0, wet = 0, through = 0, gone = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; eye.eye(q);
    for (let j = 0; j <= near; j++) { const [x, y, z] = eye.pixel(p.set(S[j * 4], S[j * 4 + 1], S[j * 4 + 2])), r = 75 / Math.max(z, 1) / eye.m.ty * h / 2; if (z < 1) continue; x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); }
    x0 = Math.max(2, Math.floor(x0)); y0 = Math.max(2, Math.floor(y0)); x1 = Math.min(w - 2, x1); y1 = Math.min(h - 2, y1);
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const k = (y * w + x) * 4, z = D[k]; if (z >= FAR || D[k - 8] >= FAR || D[k + 8] >= FAR || D[k - e] >= FAR || D[k + e] >= FAR) continue;
      eye.ray(x, y, p).multiplyScalar(z).add(q); let best = 4900, at = -1; for (let j = 0; j <= next; j++) { const d = (S[j * 4] - p.x) ** 2 + (S[j * 4 + 1] - p.y) ** 2 + (S[j * 4 + 2] - p.z) ** 2; if (d < best) { best = d; at = j; } } if (at < 0 || at > near) continue;
      skin++; const a = all[k] - dry[k], b = all[k + 1] - dry[k + 1], c = all[k + 2] - dry[k + 2], move = Math.hypot(a, b, c); if (move < 14) continue; wet++;
      const u = open[k] - dry[k], v = open[k + 1] - dry[k + 1], s = open[k + 2] - dry[k + 2], l = u * u + v * v + s * s; if (l < 900) continue; const m = (a * u + b * v + c * s) / l; if (m < 0.12 || Math.hypot(a - m * u, b - m * v, c - m * s) > 0.45 * move) continue; if (m < 0.6) through++; else gone++;
    }
    const of = x => skin ? x / skin * 100 : 0; return { skin: skin * 4, wet: of(wet), through: of(through), gone: of(gone) };
  }
  // How much of one end of the body can be seen, and what is in the way of the rest. Asks 70 places on its skin.
  end([s0, s1]) {
    const { eye, depth: D, w, h, p, q } = this, { all, open, dry, dryOpen } = this.px, cam = ctx.camera, r = { facing: 0, out: 0, self: 0, mist: 0, cloud: 0, seen: 0 }; q.set(0, 0, 0);
    for (let i = 0; i < 7; i++) for (let j = 0; j < 10; j++) {
      const a = ctx.creature.surface(s0 + (s1 - s0) * i / 6, (j / 5 - 1) * Math.PI); if (p.copy(cam.position).sub(a.point).normalize().dot(a.normal) < 0.15) continue; r.facing++; q.add(a.point);
      const [x, y, z] = eye.pixel(a.point), xi = Math.floor(x), yi = Math.floor(y); if (z < 1 || xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) { r.out++; continue; }
      const k = (yi * w + xi) * 4; if (D[k] < z - 12) r.self++; else if (apart(all, open, k) > 6) r.seen++; else if (apart(dry, dryOpen, k) > 6) r.mist++; else r.cloud++;
    }
    if (!r.facing) return { ...r, share: 0, why: 'turned away' }; q.divideScalar(r.facing); const [x, y, z] = eye.pixel(q), side = z < 1 ? 'behind the player' : [y < 0 ? 'below' : y > h ? 'above' : '', x < 0 ? 'to the left' : x > w ? 'to the right' : ''].filter(Boolean).join(' and ') || 'at its edge';
    const why = [['out', `outside the picture, ${side}`], ['cloud', 'behind cloud'], ['self', 'behind its own body'], ['mist', 'behind water and mist']].sort((a, b) => r[b[0]] - r[a[0]])[0][1]; return { ...r, share: r.seen / r.facing, why };
  }
  dispose() { this.eye.dispose(); this.wings.dispose(); }
}

// Follows one number through a flight: its worst sample with the picture, and the longest time in a row that it stays past its limit.
class Track {
  constructor(scene, limit, up = true) { Object.assign(this, { scene, limit, up, worst: up ? -Infinity : Infinity, at: 0, run: 0, long: 0 }); }
  add(x, seconds) { if (this.up ? x > this.worst : x < this.worst) { this.worst = x; this.at = ctx.time; this.px = Uint8Array.from(this.scene.px.all); } this.run = (this.up ? x > this.limit : x < this.limit) ? this.run + seconds : 0; this.long = Math.max(this.long, this.run); }
  get ok() { return this.long <= LIM.long; }
}

// Towers of cloud. Remembers where the camera was, and when the glider flies into one looks back from there: was the wall in the picture, and drawn?
// A bright ball deep inside the wall answers that: it must not show. The same way of asking works for any way of drawing clouds. A tower entered again
// within the seconds looked back over is not asked about: the player has just been inside it.
export class Walls {
  constructor(looks = { left: 12 }) { // looks: how many times it may still look back, shared by several flights
    this.looks = looks; this.back = []; this.visits = []; this.now = null; this.last = -9; this.old = -1; this.group = new THREE.Group(); const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0, 9), fog: false, toneMapped: false }), g = new THREE.SphereGeometry(1, 12, 8);
    this.deep = new THREE.Mesh(g, m); this.deep.frustumCulled = false; this.deep.visible = false; this.group.add(this.deep); ctx.scene.add(this.group);
  }
  // After every step of the game.
  step() {
    const P = ctx.flight.pos, t = ctx.time, n = Math.floor(t * 4 + 1e-6); if (this.at) (this.prev ||= V()).copy(this.at); (this.at ||= V()).copy(P); if (n !== this.old) { this.old = n; const c = ctx.camera; this.back.push({ t, pos: c.position.clone(), quat: c.quaternion.clone(), fov: c.fov }); if (this.back.length > 18) this.back.shift(); }
    if (ctx.env.cloudDensity(P) > 0.5 && ctx.env.cloudHeight(P.x, P.z) > P.y + 60) { if (!this.now) { const since = t - this.last, ask = since >= AGAIN && this.looks.left-- > 0, dir = V().copy(P).sub(this.prev || P).normalize(); this.visits.push(this.now = { t, inside: 0, since, sight: ask ? this.sight(P.clone(), dir) : null }); } this.last = t; this.now.inside = t - this.now.t; } else if (this.now && t - this.last > 0.5) this.now = null;
  }
  // The place where the glider is first counted as inside lies under the drawn skin of the cloud, often tens of metres, or in a wisp at the edge of a
  // tower. So this asks about the nearest place that lies deep in the cloud (within 120 m, ahead first): the wall proper. From each of the last 18
  // places of the camera, a quarter of a second apart: was that place in the picture, the camera in clear air, and cloud drawn over it, so that a
  // bright ball there does not show? The seconds for which all three held count as warning, whether or not they were the last ones.
  sight(at, dir) {
    const c = ctx.camera, was = { pos: c.position.clone(), quat: c.quaternion.clone(), fov: c.fov }, p = V(), q = V(), [w, h] = size(), D = x => ctx.env.cloudDensity(x), set = o => { c.position.copy(o.pos); c.quaternion.copy(o.quat); c.fov = o.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(true); ctx.U.uCamPos.value.copy(c.position); };
    let deep = null, near = 1e9; for (const along of [0, 30, 60, 90, 120]) for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) for (const r of x || y || z ? [40, 80] : [0]) { q.copy(at).addScaledVector(dir, along); q.x += x * r; q.y += y * r; q.z += z * r; const d = q.distanceTo(at); if (d < near && D(q) >= 0.99) { near = d; deep = q.clone(); } }
    if (!deep) return { seen: null, why: 'a wisp or a thin edge: no place deep in cloud within 120 m', thin: true };
    const whys = {}, shot = ball => { ball.visible = !!ball.on; ctx.env.clouds?.reset(); draw(2); ball.visible = false; return pixels(); }; let seen = 0, view = null;
    try {
      for (const o of [...this.back].reverse()) {
        set(o); p.copy(deep).project(c); const ago = ctx.time - o.t, miss = (why, px) => { whys[why] = (whys[why] || 0) + 1; view ||= { px: px || shot(this.deep), x: (p.x + 1) / 2, y: (1 - p.y) / 2, ago, behind: p.z >= 1, ...this.ray(c.position, deep) }; };
        if (!(p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95)) { miss('outside the picture'); continue; } if (D(c.position) > 0.2) { miss('the camera is in cloud itself'); continue; }
        const far = c.position.distanceTo(deep), k = (Math.floor((p.y + 1) / 2 * h) * w + Math.floor((p.x + 1) / 2 * w)) * 4; this.deep.on = false; const plain = shot(this.deep); this.deep.position.copy(deep); this.deep.scale.setScalar(far * Math.tan(c.fov * Math.PI / 360) * 0.025); this.deep.on = true; const ball = shot(this.deep); this.deep.on = false;
        if (apart(plain, ball, k) > 25) miss('no cloud drawn over a place deep inside it', plain); else seen += 0.25;
      }
    } finally { set(was); ctx.env.clouds?.reset(); }
    return { seen, why: Object.entries(whys).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} x ${k}`).join(', '), view, moved: near };
  }
  // What the sky's own arithmetic says about the line of sight to the place: metres from the camera, metres of clear air just in front of the place
  // (0: the camera's line runs through cloud all the way to it), and metres of thick cloud on the 200 m behind it (little: the line only grazes the tower).
  ray(from, at) {
    const d = V().copy(at).sub(from), far = d.length(), q = V(), dens = m => ctx.env.cloudDensity(q.copy(from).addScaledVector(d, m / far)); let wall = 0, clear = 0, thick = 0;
    for (let m = far; m > 0 && dens(m) > 0.02; m -= 4) wall = far - m + 4; for (let m = far - wall - 4; m > 0 && dens(m) <= 0.02; m -= 8) clear += 8; for (let m = far; m < far + 200; m += 5) if (dens(m) > 0.5) thick += 5;
    return { far, wall, clear: Math.min(clear, far), thick };
  }
  // One line for the report; fails for a wall that came without warning, and for a stay inside that is too long.
  say(r, name) {
    if (this.now) this.now = null; if (!this.visits.length) return r.note(`${name}: never inside a tower`); const walls = this.visits.filter(v => v.sight && !v.sight.thin), late = walls.filter(v => v.sight.seen < LIM.warn).sort((a, b) => a.sight.seen - b.sight.seen)[0], long = this.visits.reduce((a, v) => v.inside > a.inside ? v : a), v = late || walls[0];
    if (v) r.ok(!late, `${name}: ${late ? 'flies into a tower without warning' : 'flies into a tower that was in plain sight'} (t=${f1(v.t)}): ${sightSays(v)}, at least ${LIM.warn}`); else r.note(`${name}: inside a tower ${this.visits.length} times, none of them a wall that was asked about (${this.visits.slice(0, 3).map(sightSays).join('; ')})`);
    if (late) { const pic = wallPicture(`${this.tag || 'towers'}-wall-${late.t.toFixed(1)}s`, late.sight); if (pic) r.pictures.push(pic); }
    r.ok(long.inside <= LIM.white, `${name}: longest stay inside a tower ${f1(long.inside)} s (t=${f1(long.t)}), limit ${LIM.white}`);
  }
  dispose() { this.group.removeFromParent(); this.deep.geometry.dispose(); this.deep.material.dispose(); }
}
// What the player saw the first time, counting back from the tower, that the wall was not in plain sight, with a ring round the place deep in the wall
// that was asked about. For whoever must decide whether a player could have seen it coming.
const sightSays = v => !v.sight ? (v.since < AGAIN ? `back inside ${f1(v.since)} s after leaving one, so not asked` : 'not looked back from') : v.sight.thin ? v.sight.why : `a place deep in the wall was in plain sight for ${f1(v.sight.seen)} s of the ${AGAIN} s before${v.sight.why ? '; else ' + v.sight.why : ''}`;
const wallSays = v => v.view ? `the place is ${f1(v.view.far)} m from the camera; the cloud begins ${f1(v.view.wall)} m before it, after ${f1(v.view.clear)} m of clear air; ${f1(v.view.thick)} m of thick cloud on the 200 m behind it` : '';
export function wallPicture(name, v) {
  if (!v.view) return null; const [w, h] = size(), { px, x, y, ago, behind } = v.view, cx = Math.min(Math.max(x, 0.03), 0.97) * w, cy = Math.min(Math.max(y, 0.05), 0.95) * h, off = behind || x < 0 || x > 1 || y < 0 || y > 1;
  return picture(name, px, w, h, g => { g.lineWidth = Math.max(2, w / 320); g.strokeStyle = '#ff3df2'; g.beginPath(); if (off) { g.moveTo(cx - w / 40, cy - w / 40); g.lineTo(cx + w / 40, cy + w / 40); g.moveTo(cx + w / 40, cy - w / 40); g.lineTo(cx - w / 40, cy + w / 40); } else g.arc(cx, cy, w / 28, 0, 7); g.stroke();
    g.font = `${Math.round(w / 45)}px sans-serif`; g.fillStyle = '#000a'; g.fillRect(0, 0, w, w / 30); g.fillStyle = '#fff'; g.fillText(`${f1(ago)} s before the glider is inside a tower. ${off ? 'Cross: the place deep in its wall is ' + (behind ? 'behind the player' : 'outside the picture') : 'Ring: a place deep in its wall'}. Of 18 looks back: ${v.why}`, 6, w / 42);
    g.fillStyle = '#000a'; g.fillRect(0, h - w / 30, w, w / 30); g.fillStyle = '#fff'; g.fillText(wallSays(v), 6, h - w / 110); });
}

// One flight plan from the coming of the shape to the tail's dive. steps: other keys than the plan's, for a trial.
export async function flown(name, steps = null) {
  const r = report(), S = new Scene(), pilot = new Pilot(name), walls = Object.assign(new Walls(), { tag: 'fly-' + name }), end = frameOf(pilot.plan.end), sp = ctx.creature.spine, f = sp.frame(0), up = s => over(sp.frame(s, f).pos), track = { glider: new Track(S, LIM.glider, false), mist: new Track(S, LIM.mist), veil: new Track(S, LIM.veil), head: new Track(S, LIM.head), thin: new Track(S, LIM.thin) };
  if (steps) pilot.plan.steps = steps; const heads = [], tails = [], saw = { mist: 0, wing: 0, body: 0 }; let burst = 0, dive = 0, high = false, next = frameOf(START), last = START - 0.5;
  try {
    for (let n = 0; n <= end && !(dive && ctx.time > dive + 1); n = frameOf(ctx.time)) {
      pilot.due(); pilot.step(next - n <= WARM); walls.step(); if (ctx.director.phase === 'breach' && !burst && up(0.02) > 10) { burst = ctx.time; next = Math.min(next, frameOf(burst) + WARM); }
      const tail = up(0.97), fall = -f.vel.y; if (burst && tail > 40) high = true; if (high && !dive && tail < 0) dive = ctx.time; if (frameOf(ctx.time) < next) continue;
      const x = S.shoot(), every = Math.min(ctx.time - last, 0.5); last = ctx.time; saw.mist = Math.max(saw.mist, x.mist); saw.wing = Math.max(saw.wing, x.wing); saw.body = Math.max(saw.body, x.body);
      if (x.wing > 60 && x.stands > 6) track.glider.add(x.kept, every); track.mist.add(x.mist, every); track.veil.add(x.veil, every); track.thin.add(x.thin, every); if (burst && ctx.time > burst + LIM.burst && up(0.02) > 20) { const g = S.head(); if (g.skin > S.n * 0.0006) track.head.add(g.wet, every); }
      const keep = (list, part) => list.push({ t: ctx.time, ...S.end(part), px: Uint8Array.from(S.px.all) }); if (burst && ctx.time <= burst + LIM.burst + 0.05) keep(heads, HEAD); if (high && !dive && fall > 0 && tail < fall * (LIM.dive + 0.5)) keep(tails, TAIL);
      next = frameOf(ctx.time) + (burst && ctx.time < burst + LIM.burst || high && !dive && fall > 0 && tail < fall * (LIM.dive + 1) ? EVERY / 2 : EVERY);
    }
  } finally { pilot.land(); walls.dispose(); }
  const shot = (what, px, t) => r.pictures.push(picture(`fly-${name}-${what}-${t.toFixed(1)}s`, px, S.w, S.h)), line = (what, T, text, unit, side) => { if (!r.ok(T.ok, `${text} ${f1(T.worst)}%${T.at ? ` (t=${f1(T.at)})` : ''}; ${side} ${T.limit}% for ${f1(T.long)} s at a time, limit ${LIM.long}`) && T.px) shot(what, T.px, T.at); };
  line('glider', track.glider, 'glider behind water and mist: keeps at least', '%', 'under'); line('mist', track.mist, 'water and mist over the picture: up to', '%', 'over'); line('veil', track.veil, 'water and mist over the body: rub out up to', '%', 'over');
  if (track.head.at) line('head', track.head, 'head and throat like glass: water changes up to', '%', 'over'); else r.note('head and throat: not in the picture in clear air'); line('thin', track.thin, 'see-through skin: alpha below 1 on up to', '%', 'over');
  const both = [['head', 'at the burst', burst, heads.filter(x => x.t <= burst + LIM.burst + 0.05), `the ${LIM.burst} s after it`], ['tail', 'at its dive', dive, tails.filter(x => x.t <= dive - 0.2 && x.t >= dive - LIM.dive), `the ${LIM.dive} s before it`]];
  for (const [part, when, t, list, span] of both) { if (!t) { r.ok(false, `${part} ${when}: never happened in this flight`); continue; } const good = list.filter(x => x.share >= LIM.share), bad = list.filter(x => x.share < LIM.share), whys = {}; for (const x of bad) whys[x.why] = (whys[x.why] || 0) + 1; const why = Object.entries(whys).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} x ${k}`).join(', '); if (!r.ok(list.length > 2 && good.length >= list.length * LIM.ends, `${part} ${when} (t=${f1(t)}): seen in ${good.length} of ${list.length} samples of ${span}, limit ${LIM.ends * 100}%${why ? `; else ${why}` : ''}`) && bad.length) shot(part, bad[bad.length >> 1].px, bad[bad.length >> 1].t); }
  walls.say(r, 'towers'); r.ok(saw.mist > 0.3 && saw.wing > 100 && saw.body > 1, `these pictures show what is asked about: water and mist ${f1(saw.mist)}% of the picture, glider ${saw.wing} pixels, body ${f1(saw.body)}%`); S.dispose(); return r;
}
for (const name of Object.keys(PLANS)) checks['fly-' + name] = () => flown(name);

// Head and throat at full size: streaks of water on them are thinner than a pixel of the small pictures. One plan, from after the burst until the head is under again.
checks.throat = async () => {
  const r = report(), S = new Scene(), pilot = new Pilot('mild'), sp = ctx.creature.spine, f = sp.frame(0), up = () => over(sp.frame(0.02, f).pos), wet = new Track(S, LIM.head), glass = new Track(S, LIM.glass); let burst = 0, next = 0, seen = 0, skin = 0;
  try {
    for (let n = 0; n < frameOf(50); n = frameOf(ctx.time)) {
      pilot.due(); pilot.step(burst > 0 && next - n <= WARM); if (!burst && ctx.director.phase === 'breach' && up() > 10) { burst = ctx.time; next = frameOf(burst + LIM.burst); }
      if (!burst || frameOf(ctx.time) < next) continue; if (up() < 20) { if (ctx.time > burst + 6) break; continue; }
      next = frameOf(ctx.time) + EVERY; S.pictures(); const g = S.head(); if (g.skin < S.n * 0.0006) continue; seen++; skin = Math.max(skin, g.skin); wet.add(g.wet, EVERY / FPS); glass.add(g.through + g.gone, EVERY / FPS);
    }
  } finally { pilot.land(); S.dispose(); }
  r.ok(seen > 9, `mild flight at ${S.w}x${S.h}: head and throat measured ${seen} times (at least 10), up to ${skin} pixels of skin`); if (!seen) return r;
  for (const [T, text] of [[wet, 'water changes the color of up to'], [glass, 'like glass, the color of what is behind it on up to']]) if (!r.ok(T.ok, `head and throat: ${text} ${f1(T.worst)}% of the skin (t=${f1(T.at)}); over ${T.limit}% for ${f1(T.long)} s at a time, limit ${LIM.long}`)) r.pictures.push(picture(`throat-${T === wet ? 'wet' : 'glass'}-${T.at.toFixed(1)}s`, T.px, S.w, S.h));
  return r;
};

// Towers. The flight alone, without creature, water or drawing, runs some thousand times faster than life, and a tower does not care: so many flights fit in here.
// Hunters steer at the nearest tower with real keys and keep at it, whatever the game does about it. Wanderers turn, climb, dip and boost by lot, the same every time.
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const alone = () => { for (let i = 0; i < 2; i++) { ctx.time += 1 / 120; ctx.input.step(1 / 120); ctx.flight.step(1 / 120); } ctx.flight.updateCamera(ctx.camera, 1 / FPS); };
checks.towers = async () => {
  const LONG = 75, HUNTERS = 24, WANDERERS = 40, r = report(), rand = rng(11), P = ctx.flight.pos, b = ctx.flight.body, all = [], looks = { left: 12 }; let air = 0, close = 0;
  const fly = (name, hands) => { // hands(n, key) presses keys ten times a second
    const pilot = new Pilot('lazy', 1), walls = new Walls(looks), key = (c, on) => { if (on !== pilot.held.has(c)) pilot.press(on ? 'down' : 'up', c); }; pilot.plan.steps.length = 0;
    try { for (let n = 0; n < LONG * FPS; n++) { if (n % 6 === 0) hands(n, key); alone(); walls.step(); } } finally { air += ctx.time; for (const c of [...pilot.held]) key(c, false); pilot.land(); walls.dispose(); }
    for (const v of walls.visits) all.push({ ...v, name });
  };
  for (let i = 0; i < HUNTERS; i++) {
    let T = null, best = 0, since = 0, counted = false; const begun = Math.floor((i >> 1) * 0.6 * FPS), side = i % 2 ? 'KeyA' : 'KeyD', boosts = i % 3 === 2; // each starts with a turn of its own
    fly(`hunter ${i + 1}`, (n, key) => {
      if (n < begun) return key(side, true); if (n < begun + 6) key(side, false);
      if (T) { const far = Math.hypot(T.x - P.x, T.z - P.z); if (far < 700 && !counted) { counted = true; close++; } best = Math.min(best, far); if (far > best + 300 || n - since > 25 * FPS) T = null; }
      if (!T) { T = towersNear(P, b.yaw)[0] || null; best = Infinity; since = n; counted = false; if (!T) { key('KeyA', true); key('KeyD', false); return; } key('KeyA', false); }
      const e = wrap(Math.atan2(P.x - T.x, P.z - T.z) - b.yaw); key('KeyA', e > 0.05); key('KeyD', e < -0.05); key('Space', boosts && n % 180 < 120);
    });
  }
  for (let i = 0; i < WANDERERS; i++) { let until = 60, keys = []; fly(`wanderer ${i + 1}`, (n, key) => { if (n < until) return; for (const k of keys) key(k, false); keys = [[null, 'KeyA', 'KeyD'][Math.floor(rand() * 3)], [null, null, 'ArrowUp', 'ArrowDown'][Math.floor(rand() * 4)], rand() < 0.35 ? 'Space' : null].filter(Boolean); for (const k of keys) key(k, true); until = n + 30 + Math.floor(rand() * 200); }); }
  const inside = all.filter(v => v.inside > 0.1), walls = inside.filter(v => v.sight && !v.sight.thin), thin = inside.filter(v => v.sight?.thin), again = inside.filter(v => v.since < AGAIN), late = walls.filter(v => v.sight.seen < LIM.warn).sort((x, y) => x.sight.seen - y.sight.seen), long = [...inside].sort((x, y) => y.inside - x.inside), say = v => `${v.name}, t=${f1(v.t)}, ${f1(v.inside)} s inside: ${sightSays(v)}`;
  r.ok(close >= 20, `${f1(air / 60)} minutes in the air, ${HUNTERS} flights that hunt towers, ${WANDERERS} that wander; ${close} times within 700 m of a tower that was steered at (at least 20, or this proves nothing)`);
  r.ok(!late.length, `flown into a tower without warning: ${late.length} of ${walls.length} walls that were looked at (${inside.length} times inside in all: ${again.length} back within ${AGAIN} s of leaving one, ${thin.length} wisps or thin edges, ${inside.length - walls.length - again.length - thin.length} not looked at). A place deep in the wall must have been in plain sight for ${LIM.warn} of the ${AGAIN} s before`);
  for (const v of late.slice(0, 4)) { r.note('  ' + say(v)); if (v.sight.view) r.note('    ' + wallSays(v.sight)); const pic = wallPicture(`towers-${v.name.replace(' ', '-')}-${v.t.toFixed(1)}s`, v.sight); if (pic) r.pictures.push(pic); }
  for (const v of walls.filter(v => !late.includes(v)).slice(0, 12)) r.note('  ' + say(v));
  r.ok(!long.length || long[0].inside <= LIM.white, `longest stay inside a tower: ${long.length ? f1(long[0].inside) + ' s' : 'none'}, limit ${LIM.white} s`); for (const v of long.slice(0, 2)) r.note('  ' + say(v));
  r.note('not proven yet: no fault has been put in for this check (tools/checks/faults.mjs), so a pass says little');
  return r;
};
// The middles of the towers in front, nearest first: from each cloud top that stands 150 m above the glider uphill to its peak.
function towersNear(P, yaw) {
  const H = (x, z) => ctx.env.cloudHeight(x, z), found = [];
  for (let a = -1.4; a <= 1.4; a += 0.07) for (let d = 300; d < 3600; d += 40) {
    let x = P.x - Math.sin(yaw + a) * d, z = P.z - Math.cos(yaw + a) * d; if (H(x, z) < P.y + 150) continue;
    for (let i = 0; i < 60; i++) { let to = null, top = H(x, z); for (const [u, v] of [[30, 0], [-30, 0], [0, 30], [0, -30]]) if (H(x + u, z + v) > top) { top = H(x + u, z + v); to = [u, v]; } if (!to) break; x += to[0]; z += to[1]; }
    if (!found.some(t => Math.hypot(t.x - x, t.z - z) < 350)) found.push({ x, z, far: Math.hypot(x - P.x, z - P.z) }); break;
  }
  return found.sort((u, v) => u.far - v.far);
}
