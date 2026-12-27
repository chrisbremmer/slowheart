// The chase camera: an operator with a heavy rig, not a stick on the tail. Five habits, each on its own spring:
//   boom    where the rig hangs behind the glider; late in turns, so it swings wide
//   walk    when the creature is up, the operator walks round the glider until both are in the picture
//   mass    acceleration leaves the rig behind: boost pulls away from it, hard turns throw it outward
//   lens    opens with speed while the rig closes in, so the glider keeps its size and the world stretches
//   eye     composes the glider low in the frame, and gives the creature the rest of it: the head first, then what is left above the clouds
// It runs in the fixed simulation steps with the glider, so the two never drift apart by a part of a frame.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrap, ease, softPlus, Spring, noise } from './maths.js';

const DEG = Math.PI / 180, SPAN = 10.5;
const LENS = [58, 78], SIZE = [0.165, 0.145], WIDEST = 0.125; // field of view, and share of the frame width the span fills, at cruise and flat out, and with the lens pulled back for the creature
const TILT = 0.33, LOW = 0.36;                      // the rig looks down on the glider by this much, and holds it this far below centre
const EYES = 28, HEAD = 0.035;                      // points along the body the operator watches, and which of it is the head
const WALK = 40 * DEG, WALK_LATE = 100 * DEG, WALK_SLIM = 150 * DEG, WING = 15 * DEG, WING_DIVE = 10 * DEG, WING_LEAST = 9 * DEG, SINK = [24, 9];             // furthest walk round the glider, before and during the dive and there in a narrow picture; angle from which the wing is seen from above, in level flight and in a steep dive, and the least it comes to while the rig is still on its way; metres a second the rig comes down again afterwards, in a wide picture and in a narrow one, where coming down faster after a quick bank put a wing tip out of the picture
const BOOM = 7;                                     // how stiffly the boom follows the course: at 4.1 the picture was a third of a second behind the glider's path. The look into the turn has to be quicker than the boom, or the picture turns on after the glider has stopped
const PUNCH = 40, PUNCH_TIME = 0.13;                // boost opens the lens: degrees a second given to its spring, over this long
const PEEK = [3.5, 14];                                  // metres a second the rig may climb over the wing when it stands to the side, in a wide picture and in a narrow one. Faster than this the picture nods: the eye goes down after the rig
const GONE = 3, BACK = 4;                           // how fast the dive's own way of walking, and the eye, are given up once the tail is under
const WIDER = 11, ROOM = [27, 44], HOLD = 0.3;      // pull-back: most degrees of lens, for a creature that spreads over this many degrees; seconds the eye stays on the hole it left: long enough to see the cloud close, no longer, for the player is flying blind meanwhile
const SKY = 0.66, SKY_DIVE = 0.88;                                   // the horizon never climbs higher in the picture than this share of the way from its middle to its top, and in a dive no higher than the second: it stays in the picture
const REST = 45 * DEG, REST_SLIM = 26 * DEG, REST_FROM = 100 * DEG, AWAY = 5;  // round the glider: how far beside it the creature may stand in the picture, from where on that closes to nothing as it comes to stand right behind, and seconds the eye stays on what a player flies straight away from
const OFF = [62 * DEG, 30 * DEG], OFF_SLIM = [80 * DEG, 40 * DEG], SHARE = [0.65, 0.9];  // furthest the picture looks away from the flown course, for hands at rest and for hands that steer, and the same in a narrow picture, which sees so little to the sides that it has to turn further to show anything; share of it the operator walks, the rest the eye turns
const CLOSE = 30 * DEG, OPEN = 10 * DEG, SWING = 150 * DEG, SHOW = 1, BEYOND = [0.5, 0.9], GIVE = 12;  // a second: how fast that limit closes when a hand comes to the stick, and opens again, and opens for the two moments nobody may miss (the head bursting out, the tail going under); SHOW 0 never opens it for them; they open it only when what is to be seen stands so many radians further from the course than the limit, so that it cannot be in the picture otherwise; and how fast what is over it is given up
const LAG = [0.12, 0.1], DEEP = [0.55, 0.57];       // the eye is this many seconds behind a rig that pitches, by so many radians at most; lowest place of the glider in the picture (share of the way from the middle to the bottom edge) that the horizon is kept for, and lowest of all
const BURST = [2.6, 2.5], LAST = [16, 11];                    // seconds the head's burst is such a moment once it is out, and seconds before it is out. The tail's dive is one from so many seconds before it is under
const SIDE = 1;                                     // share of the rig's climb over the wing that the eye does not follow when the rig stands beside the glider
const DIVE = 0.38;                                  // the rig goes down with the glider by no more than this, so that a dive keeps its horizon
const fit = (x, m) => x - softPlus(x - m, 0.05) + softPlus(-x - m, 0.05), within = (x, lo, hi) => x - softPlus(x - hi, 0.05) + softPlus(lo - x, 0.05);
const soft = (x, m) => m * Math.tanh(x / m), full = see => smooth(0, 0.55, see);   // full: who looks round at all goes all the way, or the creature hangs on the edge of the picture
// The creature is this far round from the nose: how far off the line from lens to glider it should then stand. To the front the old walk, then no further
// out than REST, and in line with the glider once it is right behind: the operator ends up in front of the glider, which flies toward the lens.
const aside = (x, slim) => Math.min(x - soft(x * 0.66, WALK), lerp(REST, REST_SLIM, slim)) * Math.cos(clamp((x - REST_FROM) / (Math.PI - REST_FROM), 0, 1) * Math.PI / 2);

export class ChaseCamera {
  constructor(ctx, body) {
    this.ctx = ctx; this.b = body; this.steady = false; // steady: no shake at all, for tests
    const V = () => new THREE.Vector3(), S = () => new Spring(); this.pos = V(); this.quat = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.d = V(); this.m = V(); this.m2 = V(); this.peekAt = V(); this.want = V(); this.upWas = V(); this.hole = V();
    for (const k of ['boomYaw', 'boomPitch', 'fov', 'dist', 'tilt', 'roll', 'lead', 'watch', 'poiYaw', 'poiPitch', 'lookYaw', 'lookPitch', 'orbit', 'floor', 'lift', 'headUp', 'wide', 'close', 'sky']) this[k] = S();
    this.mass = [S(), S(), S()]; this.push = [S(), S(), S()]; this.peek = [S(), S(), S()]; this.all = Object.values(this).filter(s => s instanceof Spring).concat(this.mass, this.push, this.peek);
  }
  reset() {
    for (const s of this.all) s.set(0);
    this.t = 0; this.trauma = 0; this.felt = 0; this.rumble = 0; this.seen = 0; this.punch = 0; this.armed = this.under = false; this.dive = 0; this.keep = 1; this.away = 0; this.restWas = 0; this.eyeWas = [0.85, 0.5, 0]; this.hid = 0; this.peekAt.set(0, 0, 0); this.hole.set(0, 0, 0); this.holeFor = 0; this.spread = 0; this.out = 0; this.excite = 0; this.hands = 0; this.moment = 0; this.shown = 0; this.burstFor = 0; this.gpWas = NaN; this.gpV = 0; this.off = lerp(OFF[0], OFF_SLIM[0], this.slim()); this.upWas.copy(this.b.up);
    this.boomYaw.set(this.b.yaw); this.fov.set(LENS[0]); this.tilt.set(TILT); this.dist.set(this.reach(LENS[0], SIZE[0]));
    this.lookPitch.set(Math.atan(LOW * Math.tan(LENS[0] * DEG / 2))); this.floor.set(this.b.deck.x); this.step(1e-6);
  }
  // Distance at which the span fills this share of the frame.
  reach(fov, share) { return SPAN / (2 * Math.tan(fov * DEG / 2) * this.aspect() * share); }
  aspect() { return clamp(this.ctx.camera?.aspect || 16 / 9, 0.9, 2.4); } // for the size of the glider
  shape() { return clamp(this.ctx.camera?.aspect || 16 / 9, 0.3, 4); }     // what the picture really is
  tall() { return 20 * smooth(1.3, 0.55, this.shape()); }                  // a picture taller than wide sees more up and down, or it would see too little to the sides
  slim() { return smooth(1.2, 0.6, this.shape()); }
  kick(a) { if (a > 0) this.trauma = clamp(Math.max(this.trauma, a) + 0.2 * Math.min(this.trauma, a), 0, 1); }

  breach() { this.excite = 1; }

  step(dt) {
    const b = this.b, G = b.pos, v = b.speed, path = b.path, P = this.pos, d = this.d, calm = this.ctx.settings?.reducedShake ? 1 : 0; this.t += dt;
    const by0 = this.boomYaw.x, heading = b.yaw + wrap(Math.atan2(-path.x, -path.z) - b.yaw) * smooth(0.05, 0.3, Math.hypot(path.x, path.z)), by = this.boomYaw.to(this.boomYaw.x + wrap(heading - this.boomYaw.x), BOOM, 1, dt);
    // The tail stays where it is while the player turns: what the operator aims at is held against the world, not dragged round with the glider.
    // Without this every turn during the dive swung the tail out of the picture, although it was still well within reach.
    // The same holds for the whole leap, and all the way round: a glider that turns its back on the creature turns under the rig like a model on a
    // table, and the creature stays where it was in the picture. Only what a player flies straight away from for seconds is let go (keep).
    // Hands on the stick: remembered for a while, so that the picture does not swing out and back between two presses of a key.
    const slim = this.slim(), act = Math.max(smooth(0.15, 0.95, Math.max(Math.abs(b.sx.x), Math.abs(b.sy.x))), 0.5 * b.surge); this.hands += (act - this.hands) * ease(act > this.hands ? 6 : 0.5, dt);
    const busy = this.hands, offTo = lerp(lerp(OFF[0], OFF_SLIM[0], slim), lerp(OFF[1], OFF_SLIM[1], slim), smooth(0.1, 0.6, busy)); const show = this.shown = SHOW * this.moment * smooth(offTo + BEYOND[0], offTo + BEYOND[1], Math.abs(this.poiYaw.x)), need = lerp(offTo, Math.PI, show); this.off += clamp(need - this.off, -CLOSE * dt, lerp(OPEN, SWING, show) * dt); const most = this.off, reach = this.reachO = most * lerp(lerp(SHARE[0], SHARE[1], slim), 1, show);
    const late = lerp(WALK_LATE, WALK_SLIM, slim), turned = by - by0, off0 = this.poiYaw.x; this.poiYaw.x -= turned * Math.max(this.dive, this.keep); if (Math.abs(this.orbit.x) > Math.PI) this.orbit.x = wrap(this.orbit.x);
    { const x = Math.abs(off0), r = this.round(x, slim), old = this.dive * (1 - r), o = this.orbit.x, lim = Math.max(Math.min(late, reach), Math.abs(o)), w = this.watch.x, moved = wrap(this.walk(this.poiYaw.x, busy, slim, late, w, r) - this.walk(off0, busy, slim, late, w, r)) * (1 - old) * this.keep; // the walk the turn has just asked for is taken at once, not chased. Going over from one way of walking to the other is not: that is eased
      this.orbit.x = clamp(o - turned * old * w * smooth(2.0, 1.5, x), -lim, lim) + moved;
      // and so is the turn of the eye: the creature has moved against the line from lens to glider by what the walk left over
      const r0 = this.restWas, r1 = r0 + (this.poiYaw.x - off0) - moved, E = this.eyeWas; this.lookYaw.x += (soft(E[0] * r1, E[1]) - soft(E[0] * r0, E[1])) * E[2] * this.keep; }
    this.observe(by, dt); const see = this.watch.x, wide = this.wide.x, off = this.poiYaw.x;

    // Lens first, since the distance hangs on it. Boost gives it a punch, spread over a few frames.
    const fast = smooth(60, 165, v); if (b.lit) this.punch = PUNCH_TIME;
    if (this.punch > 0) { const u = Math.min(this.punch, dt); this.punch -= dt; this.fov.v += PUNCH * (1 - 0.6 * calm) * u / PUNCH_TIME; }
    const fov = clamp(this.fov.to(Math.min(lerp(LENS[0], LENS[1], fast) + 5 * see * (1 - fast) + 3 * b.surge + WIDER * wide * (1 - 0.6 * fast) + this.tall(), 88), 3.2, 0.9, dt), 54, 92);
    const tanV = Math.tan(fov * DEG / 2), tanH = tanV * this.shape(), dist = this.dist.to(this.reach(fov, lerp(lerp(SIZE[0], SIZE[1], fast), WIDEST, wide)) * (1 + 0.05 * b.surge), 3.2, 1, dt);

    // Boom, and the walk round the glider. Busy hands get less of it: they need to see where they are going.
    const slope = Math.min(Math.asin(clamp(path.y, -1, 1)), 0.5 * (b.pitch + b.pathPitch)), bp = this.boomPitch.to(slope > 0 ? slope * lerp(0.62, 0.35, see) : soft(slope * 0.62, DIVE), 3.8, 1, dt);   // one law up and down: a good half of the slope
    // What has slipped behind is let go, slowly: catching up in a hurry on top of a turn makes a whip pan. In a narrow picture the
    // operator walks nearly all the way, so that glider and tail stand one behind the other instead of at opposite edges.
    const walk = this.walk(off, busy, slim, late, see);
    const gap = wrap(walk - this.orbit.x), orbit = this.orbit.to(this.orbit.x + gap, (Math.abs(walk) < Math.abs(this.orbit.x) ? lerp(1.45, 1, this.dive) : lerp(1.45, 3, slim * this.dive)) * lerp(1, 0.7, smooth(1.2, 2.4, Math.abs(gap))), 1, dt) - this.give(this.orbit, -reach, reach, dt), tilt = this.tilt.to(lerp(TILT, 0.30, see) + 0.06 * smooth(-0.1, -0.6, path.y), 1.8, 1, dt);
    const front = lerp(1, Math.cos(orbit), smooth(WALK, WALK + 0.5, Math.abs(orbit)));   // in front of the glider its climb is a slope down toward the lens, and its bank leans the other way
    const yaw = by + orbit, pitch = clamp(bp * front - tilt, -1.3, 0.6), cp = Math.cos(pitch); d.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);

    // Mass. Along the path it is heavy, across it lighter.
    const a = b.accel, al = clamp(a.dot(path), -60, 60), M = this.mass, w = 2.5, lag = (a, p) => -(0.40 * clamp(a - p * al, -90, 90) + 0.36 * al * p) / (w * w);
    M[0].to(lag(a.x, path.x), w, 0.92, dt); M[1].to(lag(a.y, path.y), w, 0.92, dt); M[2].to(lag(a.z, path.z), w, 0.92, dt);
    P.copy(G).addScaledVector(d, -dist); P.x += M[0].x; P.y += M[1].x; P.z += M[2].x;
    this.seeWing(dist, dt); this.keepClear(dt); this.keepAbove(dt); this.passFins(dt);

    // Eye: from where the rig ended up, turn until the glider sits where the picture wants it, then share the frame with the creature.
    d.copy(G).sub(P); const gy = Math.atan2(-d.x, -d.z), gp = Math.atan2(d.y, Math.hypot(d.x, d.z)), side = Math.atan(lerp(lerp(0.54, 0.62, this.dive), 0.5, slim) * tanH), low = Math.atan((LOW + 0.1 * smooth(-0.15, -0.7, path.y)) * tanV), top = Math.atan(0.60 * tanV);
    const rest = wrap(by + off - gy), tp = this.poiPitch.x - gp, up = low + softPlus(tp - Math.atan(0.44 * tanV) - low, 0.05) + 0.4 * Math.min(0, tp + 0.1) + 0.5 * Math.min(0, tp + 0.3); // from high above it the eye goes down to it, and the glider up in the picture
    const all = this.round(Math.abs(off), slim), lead = this.lead.to(b.turn * lerp(0.18, 0.12, smooth(62, 100, v)) * (1 - all * see), 10, 1, dt), E = this.eyeWas; E[0] = lerp(0.85, 0.95, this.dive); E[1] = side; E[2] = lerp(see, full(see), all); this.restWas = rest;   // a rig that stands still against the world does not look into the turn
    // However the rig stands, the picture stays within the limit of the flown course.
    const g0 = wrap(gy + lead - heading), lo = -most - g0, hi = most - g0, calmer = 1 - 0.3 * (1 - this.dive) * smooth(0.1, 0.5, busy);
    const ly = this.lookYaw.to(within(soft(E[0] * rest, side) * E[2] * calmer, lo, hi), 1.8, 1, dt) - this.give(this.lookYaw, lo, hi, dt), lp = this.lookPitch.to(lerp(low, clamp(up, lerp(0.09, -0.2, smooth(-0.25, -0.6, tp)), top), see), 1.8, 1, dt), roll = this.roll.to(b.roll * front * lerp(lerp(0.2, 0.12, see), lerp(0.3, 0.2, see), slim) * (1 - 0.7 * Math.max(this.dive, this.keep * see) * smooth(0.1, 0.4, Math.abs(ly))), 3.4, 0.9, dt);   // a tilted picture would push a glider that sits to the side out of it

    // Hands: slow breathing always, a tremble with speed and closeness, and the shake others ask for. Players may ask for less.
    this.trauma = Math.max(0, this.trauma * Math.exp(-dt * 0.9) - 0.42 * dt); this.felt += (this.trauma - this.felt) * ease(28, dt);
    this.rumble += (Math.max(0.55 * b.buffet, 0.35 * smooth(95, 170, v), 0.4 * b.surge, 0.4 * see * smooth(170, 30, b.gap)) - this.rumble) * ease(5, dt);
    const T = this.t, k = this.steady || calm ? 0 : this.felt ** 1.6 + 0.11 * this.rumble, h = calm ? 0.0012 : 0.0032;
    // The horizon stays in the picture. A rig that stands beside the glider climbs over its wing when that banks, and the eye went down after it by 24 degrees
    // in a second, until the picture was all cloud floor. Now the glider sinks in the picture instead, and only its own dive takes the horizon out.
    const px = gp + lp, sky = -Math.atan(lerp(SKY, SKY_DIVE, smooth(0, -0.3, bp)) * tanV);
    // The floor lifts the eye only until the glider is as low in the picture as it may sit: in a steep dive, where the rig has to stand high over the wing, the horizon goes after all.
    // And the nod: a rig that pitches fast leaves the eye behind for a moment, so that the glider moves in the picture, down to the second mark at most, and the picture pitches less fast.
    const rate = this.gpWas === this.gpWas ? (gp - this.gpWas) / dt : 0; this.gpWas = gp; this.gpV += (clamp(rate, -4, 4) - this.gpV) * ease(20, dt);
    // A rig that stands beside a banked glider climbs over its wing, and the eye went down after it: the nod after the tail, when the rig comes back round
    // a glider that is turning. What the climb alone adds to the pitch is not followed: the glider sinks in the picture for it, down to its lowest place.
    const K = this.peek, over = SIDE * smooth(0.05, 0.4, Math.abs(orbit)) * Math.max(0, Math.atan2(d.y + K[1].x, Math.hypot(d.x + K[0].x, d.z + K[2].x)) - gp);
    const r = lp + over + this.sky.to(softPlus(Math.min(sky, gp + Math.atan(DEEP[0] * tanV)) - px, 0.035) + fit(-LAG[0] * this.gpV, LAG[1]), 6, 1, dt), deepest = Math.atan(DEEP[1] * tanV);
    this.eyeP = gp + r - softPlus(r - deepest, 0.03);
    this.e.set(this.eyeP + h * noise(T * 0.31, 11) + 0.021 * k * noise(T * 8.3, 12) + 0.012 * k * noise(T * 3.1, 15), gy + ly + lead + h * noise(T * 0.27, 13) + 0.018 * k * noise(T * 7.4, 14), roll + 0.8 * h * noise(T * 0.23, 16) + 0.026 * k * noise(T * 6.1, 17));
    this.quat.setFromEuler(this.e); this.lens = fov;
  }

  // How far round the glider the operator wants to stand for a creature that far round from its nose. From the side on, and in the dive from where its
  // own walk ends, that goes all the way round.
  round(far, slim) { return this.keep * smooth(lerp(lerp(0.9, 0.45, slim), 1.75, this.dive), lerp(lerp(1.6, 1.0, slim), 2.1, this.dive), far); }   // a narrow picture cannot hold the glider and a creature abeam: there the operator sets out sooner
  walk(off, busy, slim, late, see, r) {
    const far = Math.abs(off), dive = this.dive; r ??= this.round(far, slim);
    return fit(lerp(soft(off * lerp(0.66, lerp(0.85, 0.95, slim), dive), lerp(WALK, late, dive)) * (1 - 0.4 * (1 - dive) * smooth(0.1, 0.5, busy)) * lerp(1, smooth(3.05, 2.1, far), dive) * see, Math.sign(off) * (far - aside(far, slim)) * full(see), r), this.reachO) * lerp(smooth(175 * DEG, 145 * DEG, far), 1, Math.max(slim, this.shown));   // not further than the limit; and what is right behind cannot be shown within it, so the rig does not jump from one side to the other as it passes
  }
  // What a spring holds over its limit goes quickly, not at once. Returns what it took.
  give(s, lo, hi, dt) { const over = s.x > hi ? s.x - hi : s.x < lo ? s.x - lo : 0, g = over * ease(GIVE, dt); s.x -= g; return g; }

  // Where is the creature, and is it worth a look? The head while it is out, or about to be; otherwise what stands above the clouds.
  // Once the head is under, more and more the tail end, so that both flukes go in inside the picture, then the hole they left, and
  // then the eye eases back. The lens opens as wide as the creature spreads, slowly, and closes again as it goes.
  observe(by, dt) {
    const s = this.ctx.creature.spine; if (!s) return; const b = this.b, G = b.pos, D = s.data, n = D.length / 16, V = n * 12, late = this.dive, keep = this.keep, rear = smooth(0.5, 0.25, this.out), Q = this.seenAt ||= new Float64Array(EYES * 3), O = this.hole; let sum = 0, all = 0, ax = 0, az = 0, al = 0, qx = 0, qy = 0, qz = 0, out = 0, edge = -1;
    for (let i = 0; i < EYES; i++) {
      const u0 = 0.01 + 0.97 * i / (EYES - 1), j = Math.round(u0 * (n - 1)) * 4, x = D[j] - G.x, y = D[j + 1] - G.y, z = D[j + 2] - G.z, l = Math.hypot(x, y, z) || 1, over = D[j + 1] + 30 - b.top(D[j], D[j + 2]), o = smooth(-60, 30, over); Q[i * 3] = 0; if (o <= 0) continue; if (edge < 0) edge = j;
      const u = o * Math.exp(-l / 900), f = (-Math.sin(by) * x - Math.cos(by) * z) / l, w = u * lerp(smooth(-0.95, 0, f), 1, keep) * lerp(1, (0.15 + 2.2 * u0 * u0) * lerp(smooth(-0.62, 0.1, f), 1, rear), late);   // the tail counts once it has come round to the front, not while it is still passing overhead
      out += smooth(0, 60, over); all += u; ax += x * u; az += z * u; al += l * u; sum += w; qx += x / l * w; qy += y / l * w; qz += z / l * w; Q[i * 3] = w; Q[i * 3 + 1] = Math.atan2(-x, -z); Q[i * 3 + 2] = Math.asin(y / l);
    }
    const rise = this.ctx.director?.rising?.(); if (rise === rise && rise !== undefined) this.excite = 1; else this.excite *= Math.exp(-dt / 5); // called and still to come, however long it takes: be ready for it
    this.out = out / EYES; const e = b.sight, k = Math.round(HEAD * (n - 1)) * 4, vy = D[V + k + 1], hx = D[k] - G.x, hy = D[k + 1] - G.y, hz = D[k + 2] - G.z, cloud = b.top(D[k], D[k + 2]), over = D[k + 1] - cloud, l = Math.hypot(hx, hy, hz) || 1;
    const head = this.headUp.to(smooth(-110 - 200 * this.excite, 10, over + clamp(vy, -60, 90) * 0.7) * lerp(smooth(-0.95, -0.2, (-Math.sin(by) * hx - Math.cos(by) * hz) / l), 1, keep) * smooth(1700, 1000, l), 3, 1, dt);

    // The two moments that are shown wherever they happen and whatever the hands do: the head from a little before it is out until it has been out for some seconds,
    // and the tail's last seconds over the cloud. For these the limit on looking away from the course opens.
    { const kt = Math.round(0.975 * (n - 1)) * 4, up = D[kt + 1] - b.top(D[kt], D[kt + 2]), sink = -D[V + kt + 1]; if (this.excite > 0.5 && vy > 5 && over < 0 && over + BURST[1] * vy > 0) this.burstFor = BURST[0]; else if (over > 0 || this.burstFor < BURST[0]) this.burstFor = Math.max(0, this.burstFor - dt);
      const to = Math.max(this.burstFor > 0 ? 1 : 0, this.dive > 0.5 && up > 0 && sink > 0 ? smooth(LAST[0], LAST[1], up / sink) : 0); this.moment += (to - this.moment) * ease(3, dt); }
    // Head up, then under: from there on it is the tail's scene, and the place where it goes in is remembered. The top of a tower on its way does not count.
    if (over > 60) this.armed = true; if (this.armed && D[k + 1] < Math.min(cloud, 140) && vy < 0) this.under = true; if (this.under) { if (this.out > 0.05) this.holeFor = HOLD; else this.under = this.armed = false; }
    this.holeFor = Math.max(0, this.holeFor - dt); this.dive += ((this.holeFor > 0 ? 1 : 0) - this.dive) * ease(this.holeFor > 0 ? 0.9 : GONE * lerp(1, 0.35, smooth(1.4, 2.6, Math.abs(this.orbit.x))), dt);   // from far round the glider the way back is long: more slowly, or it is a whip pan
    if (this.holeFor > 0 && edge >= 0) { const g = O.y ? ease(2.5, dt) : 1; O.x += (D[edge] - O.x) * g; O.z += (D[edge + 2] - O.z) * g; O.y = 20 + b.top(O.x, O.z) || 1; } else if (this.dive < 0.02) O.y = 0;
    if (O.y) { const x = O.x - G.x, y = O.y - G.y, z = O.z - G.z, q = Math.hypot(x, y, z) || 1, w = (lerp(0.7, 0.25, rear) + 0.5 * smooth(0.12, 0, this.out)) * smooth(0, 0.3, this.holeFor) * late * lerp(smooth(-0.9, -0.1, (-Math.sin(by) * x - Math.cos(by) * z) / q), 1, keep) * Math.exp(-q / 1800); sum += w; qx += x / q * w; qy += y / q * w; qz += z / q * w; }

    e.worth = 1 - Math.exp(-all * 1.2); if (all > 1e-3) { e.bearing = Math.atan2(-ax, -az); e.distance = al / all; }
    const c = lerp(1, 0.8, smooth(0.02, 0.15, this.out)) * head * (1 - 0.12 * this.wide.x) * (1 - late), m = sum > 1e-3 ? (1 - c) / Math.hypot(qx, qy, qz) : 0; qx = qx * m + hx / l * c; qy = qy * m + hy / l * c; qz = qz * m + hz / l * c;
    // A tower between the lens and the creature: then there is nothing to see over there, and the eye goes back to the way ahead.
    const E = this.ctx.env, qh = Math.hypot(qx, qz); let hid = 0; if (E.blocked && qh > 1e-3 && this.watch.x > 0.02) { const L = Math.min(360, 0.6 * Math.min(l, e.distance)), P = this.pos; hid = E.blocked(P, this.m2.set(P.x + qx / qh * L, P.y + 0.1 * L, P.z + qz / qh * L)); } this.hid += (hid - this.hid) * ease(2, dt);
    const worth = (1 - 0.85 * this.hid) * Math.max((1 - Math.exp(-sum * 1.6)) * Math.max(0.3 + 0.7 * smooth(0.02, 0.12, this.out), late), head) * (1 - 0.2 * Math.min(1, Math.abs(b.sx.x)));
    if (m > 0 || head > 0.02) { const ty = wrap(Math.atan2(-qx, -qz) - by), tp = Math.atan2(qy, Math.hypot(qx, qz)); if (this.seen < 0.02) { this.poiYaw.set(ty); this.poiPitch.set(tp); } this.poiYaw.to(this.poiYaw.x + wrap(ty - this.poiYaw.x), 2.4, 1, dt); if (Math.abs(this.poiYaw.x) > 3.5) this.poiYaw.x = wrap(this.poiYaw.x); this.poiPitch.to(tp, 2.4, 1, dt); }
    // How far round the eye the body reaches, in degrees.
    let far = 0, fs = 0; for (let i = 0; i < EYES; i++) { const w = Q[i * 3]; if (w <= 0) continue; const y = wrap(Q[i * 3 + 1] - by - this.poiYaw.x) * 0.7, p = Q[i * 3 + 2] - this.poiPitch.x; far += w * (y * y + p * p); fs += w; }
    this.spread = Math.sqrt(fs > 1e-3 ? far / fs : 0) / DEG * 2; this.wideTo = smooth(ROOM[0], ROOM[1], this.spread) * smooth(0.05, 0.2, this.out); this.wide.to(this.wideTo, 0.9, 1, dt);
    this.seen = worth; this.watch.to(worth, worth > this.watch.x ? lerp(1.8, 2.4, this.excite) * (1 - 0.35 * smooth(0.1, 0.5, this.hands)) : lerp(0.95, BACK * lerp(1, 0.35, smooth(1.4, 2.6, Math.abs(this.orbit.x))), smooth(0.03, 0, this.out) * smooth(0.3, 0.1, this.excite)), 1, dt);   // with nothing left over the cloud the eye goes back to the course at once
    // At their back while they fly straight on: after some seconds they mean to leave, and need to see where they are going. Turning brings it round again by itself.
    const back = smooth(1.9, 2.3, Math.abs(this.poiYaw.x)) * smooth(0.05, 0.3, worth); this.away = clamp(this.away + dt * (back * (1 - smooth(0.1, 0.3, Math.abs(b.turn))) - 2 * (1 - back)), 0, AWAY + 2);
    // A tower the wing is leaning round comes first: the lens goes back to where the glider is going until it is past.
    const wall = smooth(0.1, 0.4, Math.abs(b.round)), to = this.away < AWAY ? 1 - wall : 0; this.keep += (to - this.keep) * ease(to > this.keep ? 1.2 : lerp(0.8, 2.5, wall), dt);
  }
  // The wing is a thin thing: never look along it. Climbs over its plane when a bank or a pull-up would hide it.
  // Seen from the side, every roll of the wing swings that plane right through the lens. Jumping after a quick one is a jolt far worse than
  // a wing seen on edge for a moment, so there the rig may climb only so fast. A slow bank it still follows all the way.
  seeWing(dist, dt) {
    const P = this.pos, G = this.b.pos, w = this.upWas, u = this.m.copy(this.b.up).sub(w).multiplyScalar(0.07 / dt); w.copy(this.b.up); const l = u.length(); if (l > 0.5) u.multiplyScalar(0.5 / l); u.add(w); // where the wing will be when the rig gets there
    const rise = ((P.x - G.x) * u.x + (P.y - G.y) * u.y + (P.z - G.z) * u.z), side = smooth(0.05, 0.4, Math.abs(this.orbit.x)), more = softPlus(dist * Math.sin(lerp(WING, WING_DIVE, Math.max(side * (1 - this.watch.x), smooth(-0.1, -0.45, this.b.pitch)))) - rise, 0.6), K = this.peek, A = this.peekAt, was = A.length(); u.multiplyScalar(more); const less = u.length() < was; u.sub(A); const go = u.length(), climb = lerp(400, lerp(PEEK[0], PEEK[1], this.slim()), side), most = (less ? Math.min(lerp(SINK[0], SINK[1], this.slim()), climb) : climb) * dt; A.addScaledVector(u, go > most ? most / go : 1);
    P.x += K[0].to(A.x, 12, 1, dt); P.y += K[1].to(A.y, 12, 1, dt); P.z += K[2].to(A.z, 12, 1, dt);
    { const up = this.b.up, short = softPlus(dist * Math.sin(WING_LEAST) - ((P.x - G.x) * up.x + (P.y - G.y) * up.y + (P.z - G.z) * up.z), 0.15) * (1 - side); P.addScaledVector(up, short); }
  }
  // Never inside the hide, and never with the hide between lens and glider.
  keepClear(dt) {
    const b = this.b, P = this.pos, want = this.want.set(0, 0, 0), c = this.ctx.creature, near = b.gap < this.dist.x * 2.2 + 40, K = this.push;
    if (near) {
      const a = c.project(P); want.addScaledVector(a.normal, 9 + softPlus(a.distance - 9, 3) - a.distance);
      const h = c.project(this.m.copy(P).add(want).lerp(b.pos, 0.45)); want.addScaledVector(h.normal, 2 * (6 + softPlus(h.distance - 6, 2) - h.distance));
      const l = want.length(); if (l > 120) want.multiplyScalar(120 / l);
    }
    P.x += K[0].to(want.x, 9, 1, dt); P.y += K[1].to(want.y, 9, 1, dt); P.z += K[2].to(want.z, 9, 1, dt);
    if (near) { const a = c.project(P); if (a.distance < 6) P.addScaledVector(a.normal, softPlus(5 - a.distance, 0.4)); }
  }
  // A fin or fluke that comes between lens and glider: the rig closes in until it is on the glider's side of it, and falls back when it has gone by.
  passFins(dt) {
    const P = this.pos, G = this.b.pos, t = this.b.gap < 200 ? this.b.fins.blocks(G, P, 5) : 1, l = P.distanceTo(G), want = t < 1 ? Math.max(t * l - 3.5, 8) / l - 1 : 0, k = this.close.to(Math.min(0, want), want < this.close.x ? 16 : 2.2, 1, dt);
    if (k < -1e-4) P.sub(G).multiplyScalar(Math.max(1 + k, 0.1)).add(G);
  }
  // Skims the tops but stays above them. In a tower taller than the glider it stays with the glider instead.
  keepAbove(dt) {
    const P = this.pos, top = this.b.top(P.x, P.z), f = this.floor.to(top, 5, 1, dt) + 4, g = this.b.pos.y + 8, y = f - softPlus(f - g, 6);
    P.y += this.lift.to(y + softPlus(P.y - y, 5) - P.y, 4.5, 1, dt);
  }
  write(camera) { camera.position.copy(this.pos); camera.quaternion.copy(this.quat); if (Math.abs(camera.fov - this.lens) > 1e-4) { camera.fov = this.lens; camera.updateProjectionMatrix(); } }
}
