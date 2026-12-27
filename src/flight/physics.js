// How the glider flies: arcade momentum. The stick asks for an angle, springs decide how it gets there, and speed is a thing
// you earn and keep. Order of a step: hands, bank, nose, path, speed, soft walls, position. Nothing takes the controls away,
// and nothing is changed at one stroke: every push, brake and shove is spread over time, so no frame ever jumps.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrap, ease, softPlus, Spring, noise } from './maths.js';
import { Fins, ribbon } from './fins.js';
import { Spine } from '../core/spine.js';

const DEG = Math.PI / 180;
export const T = {
  cruise: 62, minSpeed: 38, diveG: 28, climbG: 13,              // a real dive pays more than climbing costs
  dragLin: 0.085, dragQuad: 0.0008, recover: 0.55,              // extra speed lingers; lost speed comes back quickly
  dragOpen: 0.22, openNear: 40, openFar: 110,                   // but only where flying is close or earned: high, level and far from everything it is gone in a few seconds
  bankSlow: 60 * DEG, bankFast: 74 * DEG, rollW: 12.5, rollZ: 0.92, rudder: 0.5, pullInTurn: 0.25, turnBleed: 5, turnBleedFast: 0.16,
  climb: 38 * DEG, dive: 55 * DEG, diveFirst: 28 * DEG, diveHeld: [0.7, 2.0], pitchW: 6.2,   // diveFirst: what a push down asks for at first; the full dive comes as the stick is held, between so many seconds
  pitchWFast: 4.8, pitchZ: 0.9, gripSlow: 10.5, gripFast: 6, hands: 60,
  shove: 15, thrust: 36, thrustTop: 205, drain: 0.28, start: 0.6, light: 0.2, cost: 0.06, rest: 0.7, minBurn: 0.35, fullAt: 0.55,
  skimFar: 45, skimNear: 4, skimRate: 0.43, cloudFar: 26, cloudRate: 0.32, skimPower: 1, cloudPower: 3, wakeFar: 265, wakeRate: 0.15, wakePower: 0.95, passFar: 70, passNear: 12, passPay: 0.45, passOut: 30, passRate: 1.5, passWait: 2, seekPull: 0, seekFrom: 320, seekFull: 650, seekDeep: -1200, draftFar: 115, draftNear: 25,
  skin: 3.2, wallRate: 1.6, deckGap: 15, deckDip: 13.5, dipTime: 1.9, deckLook: 0.9, deckLow: -70, ceiling: 620, ceilingTop: 860,
  airRate: 0.052, airSlow: 0.018, airTop: 0.6, airWait: 1.2, spill: 0.45, bump: 42, upTime: 2.6, upSpeed: 30,
  dodge: 1.8, dodgeHeld: 0.85, dodgeLate: 1.8, under: -30, shoulder: 120, shoulderTop: 220, whiteOut: 3, // dodgeLate: seconds to spare over a quarter turn, which takes 2 s at cruise and 4 s flat out
};
const TURN = [[38, 0.92], [62, 0.86], [100, 0.64], [150, 0.45], [200, 0.36]]; // yaw rate at full bank, by speed
function turnRate(v) { if (v <= TURN[0][0]) return TURN[0][1]; for (let i = 1; i < TURN.length; i++) if (v < TURN[i][0]) return lerp(TURN[i - 1][1], TURN[i][1], (v - TURN[i - 1][0]) / (TURN[i][0] - TURN[i - 1][0])); return TURN[TURN.length - 1][1]; }
const hand = x => Number.isFinite(x) ? clamp(x, -1, 1) : 0;
const FAR = { distance: Infinity, s: 0.5, theta: 0, normal: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3() };

export class Body {
  constructor(ctx) {
    const V = () => new THREE.Vector3(), S = () => new Spring();
    this.ctx = ctx; this.pos = V(); this.vel = V(); this.quat = new THREE.Quaternion(); this.accel = V(); this.path = V(); this.up = V();
    this.push = V(); this.main = V(); this.old = V(); this.safe = V(); this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.sx = S(); this.sy = S(); this.rollS = S(); this.nose = S(); this.deck = S(); this.sight = { worth: 0, bearing: 0, distance: 1e4 }; this.seek = { known: false, up: false, bearing: 0, distance: 1e4, x: 0, y: 0, z: 0 };
    this.fins = new Fins(); this.comb = { distance: Infinity, kind: 'fin', s: 0, theta: 0, normal: V(), velocity: V() }; this.fr = Spine.makeFrame();
  }
  reset(world = true) {
    this.t = 0; this.pos.set(0, 95, 0); this.push.set(0, 0, 0); this.vel.set(0, 0, -T.cruise); this.old.copy(this.vel); this.accel.set(0, 0, 0); this.path.set(0, 0, -1);
    for (const s of [this.sx, this.sy, this.rollS, this.nose]) s.set(0);
    this.yaw = this.pitch = this.roll = this.pathYaw = this.pathPitch = this.turn = this.pitchRate = 0;
    this.speed = T.cruise; this.pull = 0; this.load = 1; this.buffet = 0; this.idle = 0; this.idleX = 0; this.diveFor = 0; this.passMin = Infinity; this.passV = 0; this.passT = 0; this.passRest = 9; this.owed = 0; this.lump = 0; this.lumps = 0;
    this.boost = T.start; this.boosting = false; this.burn = 0; this.rest = 9; this.air = 0; this.spent = false; this.surge = 0; this.shoveA = this.shoveB = 0; this.lit = false; this.full = 1;
    this.skim = Infinity; this.skimKind = null; this.hide = FAR; this.gap = Infinity; this.draft = 0; this.contact = 0; this.sinceTouch = 9; this.touches = 0; this.kickOut = 0;
    this.spills = 0; this.dip = 0; this.gapDeck = 99; this.brunt = 0; this.sting = 0; this.stingB = 0; this.updraft = 0; this.fins.reset(); this.sight.worth = 0; this.sight.bearing = 0; this.sight.distance = 1e4; this.deck.set(world ? this.top(0, 0) : 0); this.tower = 0; this.round = 0; this.force = 0; this.white = 0; this.charging = 0; this.gain = 0; this.gainKind = null; this.tick = 0; const k = this.seek; k.known = k.up = false; k.bearing = 0; k.distance = 1e4; k.x = k.y = k.z = 0; this.attitude();
  }
  // Cloud top under a point. Holes in the deck still have a floor for flying, so nobody falls through to the sea.
  top(x, z) { return Math.max(this.ctx.env.cloudHeight(x, z) || 0, T.deckLow); }
  // The nearest hide. Far away the exact question is not worth asking.
  nearest() {
    const c = this.ctx.creature, d = c.spine?.data, p = this.pos; if (!d) return FAR; let q = Infinity;
    for (let i = 0; i < d.length / 4; i += 16) { const x = d[i] - p.x, y = d[i + 1] - p.y, z = d[i + 2] - p.z; q = Math.min(q, x * x + y * y + z * z); }
    if (this.tick++ % 8 === 0) this.find(d);
    return q < 420 * 420 ? c.project(p) : FAR;
  }
  // Where the creature is, for the words and marks of the interface and for hands that are off the stick: the nearest part of the body that
  // stands over the cloud tops, else the nearest part of its back under them. bearing: from the nose of the glider, 0 ahead, more to the left,
  // less to the right, as director.rising() counts. distance: metres over the ground to that part. Looked up at every eighth step of the flight.
  find(d) {
    const p = this.pos, k = this.seek; let best = Infinity, at = -1, up = false;
    for (let i = 2, n = d.length >> 4; i < n - 1; i += 2) {   // the first quarter of the spine's numbers is where its 128 places are
      const x = d[i * 4] - p.x, z = d[i * 4 + 2] - p.z, y = d[i * 4 + 1], q = x * x + z * z; if (!(q < 1e12)) continue; const over = y > -60 && y + 15 > this.top(d[i * 4], d[i * 4 + 2]);
      if (over === up ? q < best : over) { best = q; at = i; up = over; }
    }
    k.known = at >= 0; if (at < 0) return; k.up = up; k.x = d[at * 4]; k.y = d[at * 4 + 1]; k.z = d[at * 4 + 2]; k.distance = Math.sqrt(best); k.bearing = wrap(Math.atan2(p.x - k.x, p.z - k.z) - this.yaw);
  }

  step(h) {
    const { ctx, pos, vel, path, main } = this, i = ctx.input.state; this.t += h; this.sinceTouch += h; this.kickOut = 0; this.old.copy(vel); this.safe.copy(pos);
    const sx = hand(i.x), sy = hand(i.y), fast = clamp((this.speed - T.cruise) / 90, 0, 1);

    // Hands: a short soft edge on keys, a finer middle on analogue sticks.
    const hx = this.sx.to(sx, T.hands, 1, h), hy = this.sy.to(sy, T.hands, 1, h), ax = hx * (0.55 + 0.45 * Math.abs(hx)), ay = hy * (0.6 + 0.4 * Math.abs(hy));
    this.idle = Math.abs(sx) < 0.08 && Math.abs(sy) < 0.08 ? this.idle + h : 0; this.idleX = Math.abs(sx) < 0.08 ? this.idleX + h : 0;
    const skin = this.nearest(); this.fins.step(ctx.creature.motion, h); const fin = skin === FAR ? null : this.fins.nearest(pos), comb = skin === FAR ? null : ribbon(skin, ctx.creature.spine, this.fr, this.comb);
    let hit = skin; if (fin && fin.distance < hit.distance) hit = fin; if (comb && comb.distance < hit.distance) hit = comb; this.hide = hit; const n = hit.normal; this.gap = hit.distance - T.skin;

    // Bank, then the turn that the bank buys. A little rudder answers before the wings have rolled.
    const ask = clamp(-ax + this.guide() + this.sideStep() + this.goRound(h), -1, 1), bankMax = lerp(T.bankSlow, T.bankFast, fast), away = this.contact * 0.35 * this.sideOf(n);
    this.roll = this.rollS.to(ask * bankMax - away, T.rollW, T.rollZ, h);
    const lean = Math.sin(this.roll) / Math.sin(bankMax), turn = turnRate(this.speed) * (1 + T.pullInTurn * Math.max(0, ay) * Math.abs(lean)) * (1 + 0.2 * this.favour(lean));
    const turn0 = this.turn; this.turn += (turn * ((1 - T.rudder) * lean + T.rudder * ask) - this.turn) * ease(24, h); this.yaw += (turn0 + this.turn) * 0.5 * h;

    // Nose up and down. Slow wings lose the right to climb; the cloud deck and the ceiling lean on the target, not on the hands.
    // A push down is a shallow dive first, about as deep as the climb is steep; held, it steepens into the full one. A tap never throws the nose down.
    this.diveFor = clamp(this.diveFor + h * (ay < -0.05 ? smooth(0.05, 0.5, -ay) : -2.5), 0, T.diveHeld[1] + 0.5);
    let want = ay > 0 ? ay * T.climb * smooth(34, 54, this.speed) * (1 - 0.25 * Math.abs(lean)) : ay * lerp(T.diveFirst, T.dive, smooth(T.diveHeld[0], T.diveHeld[1], this.diveFor));
    this.dip += ((this.gapDeck < 50 ? hy : 0) - this.dip) * ease(1 / T.dipTime, h); // a fresh push goes down to the very tops; held, the cushion of air over them carries the wing again
    const here = this.top(pos.x, pos.z), look = lerp(1, 1.75, fast) * T.deckLook, then = this.topAhead(look);
    this.deck.to(here, 9, 1, h); this.depth = this.deck.x - pos.y; const alt = this.gapDeck = -this.depth;
    if (want > 0) want *= 1 - smooth(T.ceiling, T.ceilingTop, alt); want -= 0.12 * smooth(T.ceilingTop, T.ceilingTop + 200, alt);
    const floor = Math.max(here, then) + T.deckGap - T.deckDip * clamp((this.dip - hy) * 2.2, 0, 1), rise = (floor - pos.y) / (this.speed * look), tower = this.tower = 1 - smooth(70, 190, then - Math.max(pos.y, T.under)); // too tall to hop: 0, fly through it instead. What only stands over someone who is under the deck is no tower
    const need = Math.asin(clamp(rise, -0.82, 0.46)) * tower - (1 - tower) * 0.8, forced = need > want; if (forced) want = need;
    const p0 = this.pitch; this.pitch = this.nose.to(want, forced ? lerp(5, 4.4, fast) : lerp(T.pitchW, T.pitchWFast, fast), T.pitchZ, h); this.pitchRate = (this.pitch - p0) / h;

    // The path chases the nose: that gap is the drift.
    const grip = lerp(T.gripSlow, T.gripFast, fast) * (1 - 0.15 * this.surge);
    this.pathYaw += (this.yaw - this.pathYaw) * ease(grip, h); this.pathPitch += (this.pitch - this.pathPitch) * ease(grip * 1.25, h);
    const cp = Math.cos(this.pathPitch); path.set(-Math.sin(this.pathYaw) * cp, Math.sin(this.pathPitch), -Math.cos(this.pathYaw) * cp);

    // Close to the creature the air is already moving its way, so near is fast. Trailing it, a rising morning wind helps to keep up.
    const along = hit.velocity.dot(path); this.draft = Math.pow(smooth(T.draftFar, T.draftNear, this.gap), 1.2) * smooth(20, 60, along);
    const e = this.sight, ahead = Math.cos(e.bearing - this.yaw), trail = 20 * e.worth * smooth(250, 700, e.distance) * smooth(0.3, 0.9, ahead), behind = e.worth * smooth(0.1, -0.7, ahead) * smooth(60, 240, e.distance);
    const cruise = (T.cruise + Math.max(trail, Math.max(0, Math.min(along, 135) - T.cruise) * this.draft * 0.9)) * (1 - 0.08 * smooth(0, 30, this.depth));

    // Speed: slopes, drag, turn bleed, boost.
    const over = this.speed - cruise; const down = -Math.sin(this.pathPitch); let a = down * (down > 0 ? lerp(T.climbG, T.diveG, smooth(0.1, 0.6, down)) : T.climbG);
    const lost = 1 + (1 - this.surge) * 1.6 * behind, open = smooth(T.openNear, T.openFar, this.skim) * (1 - smooth(0.06, 0.3, Math.abs(down))) * (1 - this.surge); // safe flying is slow: low over the tops, close by the hide, in a dive or a climb the speed stays
    a -= over > 0 ? over * Math.max(T.dragLin * lost, lerp(T.dragLin, T.dragOpen, open)) + over * over * T.dragQuad * lost : over * T.recover;
    a -= Math.abs(lean) ** 3 * (T.turnBleed + T.turnBleedFast * Math.max(0, this.speed - T.cruise)) + 0.5 * this.contact * Math.max(0, this.speed - 45);
    const shove = this.power(!!i.boost, h); a += this.surge * T.thrust * (0.4 + 0.6 * this.full) * clamp((T.thrustTop - this.speed) / 90, 0, 1);
    this.pull += (a + shove / h - this.pull) * ease(9, h); this.speed = clamp(this.speed + a * h + shove, T.minSpeed, 230);

    main.copy(path).multiplyScalar(this.speed); this.wall(h, skin, fin, comb); this.wallCloud(h); this.thermal(h);
    vel.copy(main).add(this.push); pos.addScaledVector(this.old, h * 0.5).addScaledVector(vel, h * 0.5); // trapezoid: the same line at any rate
    this.push.multiplyScalar(Math.exp(-2.4 * h));
    if (!Number.isFinite(pos.x + pos.y + pos.z + this.speed + this.yaw + this.pitch + this.roll)) return this.rescue();

    const raw = ctx.env.cloudHeight(pos.x, pos.z) || 0; this.charge(this.gap, this.cloudGap(raw), raw, h); // over a hole there is nothing to skim
    this.accel.copy(vel).sub(this.old).divideScalar(h);
    const g1 = Math.hypot(this.turn * this.speed / 9.81, Math.cos(this.pathPitch) + this.pitchRate * this.speed / 9.81); this.load += (9 * Math.tanh(g1 / 9) - this.load) * ease(8, h);
    const rough = smooth(0.86, 1.08, Math.abs(lean)) * smooth(0.6, 1, Math.abs(ax)) * 0.5 + smooth(138, 185, this.speed) * 0.55 + smooth(2, 26, this.depth) * 0.8 + smooth(16, 2, this.gap) * 0.5 + 0.2 * this.surge + 0.7 * smooth(0, 1, this.updraft);
    this.buffet += (Math.min(rough, 1) - this.buffet) * ease(6, h); this.attitude();
  }
  // Something handed us a number that is not one. Level out where we last were.
  rescue() { const p = this.safe, x = p.x, y = p.y, z = p.z, b = this.boost, yaw = Number.isFinite(this.yaw) ? this.yaw : 0, t = this.t; this.reset(); this.t = t; if (Number.isFinite(x + y + z)) this.pos.set(x, y, z); this.yaw = this.pathYaw = yaw; this.boost = Number.isFinite(b) ? b : 0; this.path.set(-Math.sin(yaw), 0, -Math.cos(yaw)); this.vel.copy(this.path).multiplyScalar(this.speed); this.deck.set(this.top(this.pos.x, this.pos.z)); this.attitude(); }

  // Cloud tops half way and at the end of the look-ahead, and under the path of the wing tips, so shoulders of cloud are cleared too.
  topAhead(look) {
    const { x, z } = this.pos, lx = this.vel.x * look, lz = this.vel.z * look, wx = 16 * Math.cos(this.pathYaw), wz = -16 * Math.sin(this.pathYaw);
    return Math.max(this.top(x + lx, z + lz), this.top(x + lx * 0.4 + wx, z + lz * 0.4 + wz), this.top(x + lx * 0.4 - wx, z + lz * 0.4 - wz));
  }

  // Boost: a shove spread over a fifth of a second that settles into a steady pull and lets go softly. Lighting it costs a
  // little, it never charges while it burns, and it needs a short rest, so it cannot be kept alight by skimming.
  // What the air alone gives back lights it again, but weakly (full, from fullAt of a bar on in full): the hard shove is for a bar that
  // was earned, or the free relights every few seconds carry a player past the creature they came to see.
  power(held, h) {
    this.lit = false;
    if (held && !this.boosting && !this.spent && this.boost > T.light && this.rest > T.rest) { this.boosting = this.lit = true; this.burn = 0; this.full = smooth(T.light, T.fullAt, this.boost); this.boost -= T.cost; this.shoveA += T.shove * this.full; this.kickOut = 0.4; }
    this.rest = this.boosting ? 0 : this.rest + h;
    if (this.boosting) { this.burn += h; this.boost = Math.max(0, this.boost - T.drain * h); if (this.boost <= 0 || (!held && this.burn > T.minBurn)) { this.boosting = false; this.spent = held; } }
    if (!held) this.spent = false;
    this.surge += ((this.boosting ? 1 : 0) - this.surge) * ease(this.boosting ? 14 : 3.5, h);
    const k = ease(18, h), m = this.shoveA * k; this.shoveA -= m; this.shoveB += m; const out = this.shoveB * k; this.shoveB -= out; return out;
  }
  // The closer, the faster. Clouds are the safe place to charge, so they pay less than the hide does, and only the last metres pay
  // well. The skin itself pays nothing: the prize is for the near miss.
  charge(hide, cloud, cloudTop, h) {
    const useHide = hide <= cloud; this.skim = Math.max(0, useHide ? hide : cloud); this.skimKind = this.skim < 200 ? (useHide ? this.hide.kind || 'hide' : 'cloud') : null;
    this.charging = this.boosting ? 0 : Math.pow(clamp(((useHide ? T.skimFar : T.cloudFar) - this.skim) / ((useHide ? T.skimFar : T.cloudFar) - T.skimNear), 0, 1), useHide ? T.skimPower : T.cloudPower) * (useHide ? T.skimRate * smooth(0.4, 2.2, hide) * smooth(0.5, 1.6, this.sinceTouch) : T.cloudRate * smooth(9, 3, this.depth));
    // Clear air gives a little back by itself: soon enough for the button to work again, then slowly, and never more than part of a charge, so
    // nobody has to search for it. Near misses pay eight to twenty times as much. Inside cloud and over holes the air gives nothing.
    this.air = this.boosting ? 0 : this.air + h; const free = lerp(T.airRate, T.airSlow, smooth(T.light, T.light + 0.15, this.boost)) * smooth(T.airWait, T.airWait + 1.5, this.air) * smooth(T.airTop + 0.02, T.airTop - 0.12, this.boost) * smooth(9, 3, this.depth) * Math.max(smooth(T.deckLow - 20, T.deckLow + 25, cloudTop), smooth(T.light + 0.1, T.light + 0.04, this.boost));   // but a bar too low to light fills anywhere outside the cloud, to a little over the mark: the button is never dead for long, and the bar never rests just under it
    // The air round the creature is its own: from wakeFar in, long before the near miss, it fills the bar, the faster the closer, and without the limit of
    // clear air. So the place to earn a boost is beside it, or over its back when it runs under the cloud, and a boost spent there is soon back.
    const wake = hide < T.wakeFar ? T.wakeRate * Math.pow(smooth(T.wakeFar, T.skimFar, hide), T.wakePower) * smooth(T.rest, T.rest + 0.8, this.air) * smooth(9, 3, this.depth) : 0;
    // A pass close by the hide pays in one lump, the moment the glider is clear of it again: the closer and the faster it was, the more, and nothing if it
    // touched. So the dangerous line is worth more than a dip in the cloud, also for a boosted pass that lasts a second and earns nothing meanwhile.
    this.passRest += h; this.lump = 0;
    if (hide < T.passFar && this.passRest > T.passWait) { if (hide < this.passMin) this.passMin = hide; this.passV = Math.max(this.passV, this.speed); this.passT += h; }
    if (this.passMin < T.passFar && hide > Math.min(this.passMin + T.passOut, T.passFar + 5)) { if (this.sinceTouch > this.passT + 0.5) { this.lump = T.passPay * smooth(T.passFar, T.passNear, this.passMin) * lerp(0.6, 1, smooth(70, 130, this.passV)); this.owed += this.lump; this.lumps++; } this.passMin = Infinity; this.passV = 0; this.passT = 0; this.passRest = 0; }
    const pay = this.boosting ? 0 : Math.min(this.owed, T.passRate * h); this.owed -= pay;
    const gain = Math.max(this.charging, free, wake); this.gain = this.boost < 1 ? gain + pay / h : 0; this.gainKind = this.gain <= 1e-4 ? null : pay > 0 ? 'pass' : gain === this.charging ? this.skimKind || 'cloud' : gain === wake ? 'wake' : 'air';
    this.boost = Math.min(1, this.boost + gain * h + pay);
  }
  cloudGap(top) { const y = this.pos.y - top; return y < -30 ? T.skimFar : Math.abs(y - 1); }

  // Turns toward the part of the creature that is up come a little easier than turns away from it. Nobody notices; everybody
  // sees it more. sight is filled in by the camera, which looks for the creature anyway.
  favour(lean) { const e = this.sight; return e.worth * smooth(60, 200, e.distance) * clamp(lean * 2, -1, 1) * Math.sin(e.bearing - this.yaw); }
  // Hands off for a while: lean back toward the creature once it slips away to the side, and lean off its flank when that comes
  // close. Any touch of the stick ends both.
  // And when the creature is out of sight after its leap, a gentle lean toward where it runs under the cloud, for as long as nobody steers: boost and
  // nose are the player's, the course bends back to the animal. Not before a leap, which is laid beside the line they hold.
  guide() { return this.near() + this.lead(); }
  lead() {
    const k = this.seek, calm = smooth(0.8, 2.5, this.idleX); if (calm <= 0 || !k.known || k.y < T.seekDeep || this.ctx.director?.phase !== 'free') return 0;
    const x = this.pos.x - k.x, z = this.pos.z - k.z; return T.seekPull * calm * (1 - this.sight.worth) * clamp(wrap(Math.atan2(x, z) - this.yaw) * 1.2, -1, 1) * smooth(T.seekFrom, T.seekFull, Math.hypot(x, z));
  }
  near() {
    const calm = smooth(1.2, 3, this.idle); if (calm <= 0) return 0; const e = this.sight, off = wrap(e.bearing - this.yaw), n = this.hide.normal, v = this.vel, w = this.hide.velocity, closing = (w.x - v.x) * n.x + (w.y - v.y) * n.y + (w.z - v.z) * n.z;
    return calm * (0.12 * e.worth * clamp(off * 1.2, -1, 1) * smooth(240, 480, Math.min(e.distance, this.gap + 60)) * smooth(0.55, 1.1, Math.abs(off)) - 0.3 * clamp(4 * this.sideOf(n), -1, 1) * smooth(150, 60, this.gap) * smooth(-12, 4, closing));
  }
  // Hands off with a tower ahead: lean early and go round it.
  sideStep() {
    const calm = smooth(0.8, 2, this.idle); if (calm <= 0) return 0;
    const l = this.topAt(0.32, 340), r = this.topAt(-0.32, 340), c = this.topAt(0, 340); return 0.45 * calm * smooth(20, 120, Math.max(l, r, c) - this.pos.y) * clamp((r - l) / 90 + 0.2, -1, 1);
  }
  // A tower on the way: the wing leans round its lower side, early and softly, and harder than any stick once it is near, because
  // inside it or close before its shaded wall there is nothing to see. The shoulders of a tower rise gently for hundreds of metres;
  // looking only at the next few made the glider climb them until the wall filled the picture. A turn already flown counts:
  // who is swinging past a tower is left alone.
  goRound(h) {
    const v = this.speed, R = v / turnRate(v), a0 = clamp(this.turn * 0.7, -0.6, 0.6), y = this.pos.y, far = this.steep(a0, R, y), quarter = 1.57 / turnRate(v), late = smooth(quarter + T.dodgeLate + 1.2, quarter + T.dodgeLate, this.wallAt / v), k = Math.min(1, 2.5 * Math.abs(this.round)), need = smooth(0.14 - 0.09 * k, 0.38 - 0.2 * k, far) * (1 - this.tower * smooth(4, 12, this.depth) * smooth(T.shoulderTop, T.shoulder, this.deck.x)); let to = 0;   // once begun it is finished: half a dodge ends in the wall. Under the plain deck there is cloud on every side and nothing to go round; the shoulder of a tower, high over the deck, is a wall like any other, and a dodge is not given up for grazing it
    if (need > 0) {
      const near = smooth(200, 70, this.gap), hide = this.sideOf(this.hide.normal), l = 1.5 * near * Math.max(0, hide) + Math.max(this.steep(a0 + 0.45, R, y), 0.8 * this.steep(a0 + 0.9, R, y)), r = 1.5 * near * Math.max(0, -hide) + Math.max(this.steep(a0 - 0.45, R, y), 0.8 * this.steep(a0 - 0.9, R, y)), e = this.sight, lean = 0.5 * this.sx.x + 0.8 * clamp(-2 * this.round, -1, 1) - 0.9 * e.worth * smooth(2200, 1200, e.distance) * Math.sin(e.bearing - this.yaw); // hands, a dodge begun and the creature decide between sides that are alike: nobody should lose it to a cloud
      to = r - l - lean >= 0 ? 1 : -1; to *= need * (1 - near * Math.max(0, hide * to));   // the hide is a wall as well: no dodge ever presses the glider into it
    }
    this.round += (to - this.round) * ease(4, h); this.force += (late - this.force) * ease(late > this.force ? 5 : 2, h);
    return this.round * lerp(T.dodge, T.dodgeHeld, smooth(0.2, 0.5, Math.abs(this.sx.x)) * (1 - this.force));   // a hand on the stick is only overruled in the last moment that still allows a turn before the wall
  }
  // How steep the cloud stands over us on this bearing, height over distance. The far end counts less, and nothing beyond some 10 s of flight at all.
  steep(a, R, y) {
    let m = 0; this.wallAt = 1e9; for (let i = 0; i < 8; i++) { const d = (0.8 + i * 1.15) * R + 40, up = Math.max(this.topAt(a, d), this.topAt(a + 0.13, d), this.topAt(a - 0.13, d)) - y - 25; if (up > 0) { m = Math.max(m, up / d * (1 - 0.068 * i)); this.wallAt = Math.min(this.wallAt, d); } } return m;
  }
  topAt(a, d) { return this.top(this.pos.x - Math.sin(this.yaw + a) * d, this.pos.z - Math.cos(this.yaw + a) * d); }
  sideOf(n) { return clamp((n.x * Math.cos(this.yaw) - n.z * Math.sin(this.yaw)) * 1.5, -1, 1); }

  // The hide lets you come as close as you like, but only slowly: too fast a closing speed is bent along the skin. A touch is
  // the last of that push: it brakes, tips the wing away and shakes, all of it eased in. Fins and the ribbon are walls like the hide.
  wall(h, skin, fin, comb) {
    this.brunt *= Math.exp(-h / 0.9); let out = 0, near = 0; for (const w of [skin, fin, comb]) { if (!w) continue; const d = w.distance - T.skin; if (d > 140) continue; const o = this.wallHide(h, d, w.normal, w.velocity); if (d < 0.6) out = Math.min(out, o); near = Math.max(near, smooth(2.5, -0.5, d)); }
    this.contact += (near - this.contact) * ease(10, h);
    if (this.gap < 0.6) { if (this.sinceTouch > 0.6) this.touch(out); this.sinceTouch = 0; }
    const k = ease(9, h), m = this.sting * k; this.sting -= m; this.stingB += m; const a = this.stingB * k; this.stingB -= a; if (a > 1e-4) { this.speed = Math.max(this.speed - 0.5 * a, T.minSpeed); this.push.addScaledVector(this.hide.normal, a); }
  }
  // How hard it was is what the wall had to take out of the flight just before. A brush costs nothing but the shake; a hit spills charge, brakes and throws you off.
  touch(out) {
    const hard = smooth(12, 55, this.brunt); this.touches++; if (hard > 0.15 && this.boost > 0.05) this.spills++; this.kickOut = Math.max(this.kickOut, clamp(0.3 + Math.max(0, -out) / 40 + 0.6 * hard, 0.3, 0.95));
    this.boost = Math.max(0, this.boost - T.spill * hard); this.sting += T.bump * hard; if (hard > 0.3 && this.boosting) { this.boosting = false; this.spent = true; }
  }
  wallHide(h, d, n, hv) {
    const m = this.main, p = this.push, out = (m.x + p.x - hv.x) * n.x + (m.y + p.y - hv.y) * n.y + (m.z + p.z - hv.z) * n.z;
    const allowed = d > 0 ? -T.wallRate * d - 1.5 * smooth(0, 3, d) : Math.min(-9 * d, 45), over = softPlus(allowed - out, 1.5); if (over <= 1e-3) return out;
    const k = ease(12, h), before = m.length(), c = over * k, share = clamp(-(m.x * n.x + m.y * n.y + m.z * n.z) / over, 0, 1); this.brunt += c * share; // what we fly into it turns the nose, what it does to us pushes
    // Flown straight in, there is no way along the skin to be bent into: take the way the skin itself is going.
    const hn = hv.x * n.x + hv.y * n.y + hv.z * n.z, tx = hv.x - n.x * hn, ty = hv.y - n.y * hn, tz = hv.z - n.z * hn, tl = Math.hypot(tx, ty, tz) || 1, g = 0.8 * c * share * smooth(0, 20, tl) / tl; m.x += tx * g; m.y += ty * g; m.z += tz * g;
    m.addScaledVector(n, c * share); p.addScaledVector(n, c * (1 - share)); const l = p.length(); if (l > 150) p.multiplyScalar(150 / l);
    const after = m.length(); if (after > 5) {
      if (after < before) m.multiplyScalar(lerp(before, after, 0.35) / after);
      const flat = smooth(0.02, 0.3, Math.hypot(m.x, m.z) / m.length()), dy = wrap(Math.atan2(-m.x, -m.z) - this.pathYaw) * flat, pitch = clamp(Math.asin(clamp(m.y / m.length(), -1, 1)), -1.1, 1.1);
      this.pathYaw += dy; this.yaw += wrap(this.pathYaw - this.yaw) * k * 0.8; this.pathPitch = pitch; const dp = (pitch - this.pitch) * k * 0.8; this.pitch += dp; this.nose.x += dp; this.speed = Math.max(m.length(), T.minSpeed);
    }
    return out;
  }
  // Holes in the deck: warm air rises through them. Who sinks into one is carried up and out again, shaken, in one long breath.
  thermal(h) {
    const raw = this.ctx.env.cloudHeight(this.pos.x, this.pos.z), open = smooth(T.deckLow - 10, T.deckLow - 60, raw); if (this.updraft <= 0 && open > 0.5 && this.pos.y < T.deckLow + T.deckGap + 8) this.updraft = 1;
    if (this.updraft > 0) { this.updraft -= h / T.upTime; const u = Math.max(this.updraft, 0), want = T.upSpeed * smooth(0, 0.25, u) * smooth(1, 0.8, u); if (this.push.y < want) this.push.y += (want - this.push.y) * ease(4, h); }
  }
  // Deep cloud is thick air that lifts you out, the deeper the harder, and out sideways when the cloud is a tower.
  wallCloud(h) {
    const deep = smooth(5, 40, this.depth), inTower = this.depth > 40 ? Math.max(smooth(0, 0.3, 1 - this.tower), smooth(T.shoulder, T.shoulderTop, this.deck.x)) : 0;
    this.white = inTower > 0 ? this.white + h * inTower : Math.max(0, this.white - 2 * h); if (deep <= 0) return;   // white: seconds spent deep in a tower. Whoever keeps flying into it is turned and carried out the harder the longer it lasts
    const k = ease(2.4, h), p = this.pos, e = 30, more = 1 + T.whiteOut * smooth(0.3, 1.5, this.white); this.push.y += Math.max(0, deep * lerp(6, 26 + 44 * smooth(50, 170, this.depth), this.tower) - this.push.y) * k;
    if (this.depth > 40) {
      const gx = this.top(p.x + e, p.z) - this.top(p.x - e, p.z), gz = this.top(p.x, p.z + e) - this.top(p.x, p.z - e), l = Math.hypot(gx, gz);
      if (l > 4) {
        const s = 16 * deep * k / l * more, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), across = (gx * cy - gz * sy) / l, uphill = Math.max(0, -(gx * sy + gz * cy) / l) * (more - 1) / T.whiteOut; // flown straight up the slope nothing lay across to turn by: then the turn goes on to the side already begun
        this.push.x -= gx * s; this.push.z -= gz * s; this.yaw += (across + uphill * (across >= 0 ? 1 : -1)) * 0.5 * deep * more * h;
      }
    }
  }

  // The drawn attitude: nose and bank, the buffet, and the small unrest of real air when the hands are still.
  attitude() {
    const t = this.t, b = this.buffet, calm = 1 - smooth(0, 0.5, Math.abs(this.sx.x) + Math.abs(this.sy.x));
    this.e.set(this.pitch + 0.013 * calm * noise(t * 0.55, 1) + 0.013 * b * noise(t * 7.5, 2), this.yaw + 0.008 * b * noise(t * 5.5, 5), this.roll + 0.035 * calm * noise(t * 0.45, 3) + 0.035 * b * noise(t * 6.2, 4));
    this.quat.setFromEuler(this.e); this.up.set(0, 1, 0).applyQuaternion(this.quat);
  }
}
