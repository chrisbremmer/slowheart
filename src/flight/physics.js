// How the glider flies. Three things chase each other: the hands move the stick, the nose follows the stick, the path follows
// the nose. Speed is one store of energy that height, thrust, turns and boost trade with. Everything else (cloud floor, hide,
// moving air) only ever bends the path; nothing takes the controls away.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrap, ease, Spring, noise } from './maths.js';

export const CRUISE = 62;
const BANK = 1.12, TURN = 0.66, CLIMB = 0.72, DIVE = 0.87;    // full stick: 64 degrees of bank, 38 degrees a second at cruise, +41 and -50 degrees
const FALL = 16.5;                                             // metres/s^2 traded along a vertical path, more than g so that dives pay at this scale
const DRAG = 6.8e-4, PULL = 0.005;                            // above cruise speed fades slowly; below it the wing wins it back fast
const SKIM_FAR = 45, SKIM_NEAR = 4, FILL = 0.28, DRAIN = 0.36;
const TOUCH = 3.4;                                            // metres from the centre of mass to the hide at which the wing touches

export class Body {
  constructor(ctx) {
    this.ctx = ctx; this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.path = new THREE.Vector3(); this.air = new THREE.Vector3(); this.accel = new THREE.Vector3(); this.old = new THREE.Vector3();
    this.t1 = new THREE.Vector3(); this.t2 = new THREE.Vector3(); this.up = new THREE.Vector3(); this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.sx = new Spring(); this.sy = new Spring(); this.rollS = new Spring(); this.pitchS = new Spring(); this.deck = new Spring(); this.ahead = new Spring(); this.far = new Spring();
  }
  reset(world = true) {
    this.t = 0; this.pos.set(0, 95, 0); this.path.set(0, 0, -1); this.vel.set(0, 0, -CRUISE); this.old.copy(this.vel); this.air.set(0, 0, 0); this.accel.set(0, 0, 0);
    this.yaw = this.pitch = this.roll = this.turn = 0; this.speed = CRUISE; this.boost = 0.3; this.boosting = false; this.surge = 0; this.burst = 0; this.rest = 9; this.spent = false;
    this.skim = Infinity; this.skimKind = null; this.load = 1; this.buffet = 0; this.idle = 0; this.sinceTouch = 9; this.touched = 0; this.hide = null; this.kickOut = 0; this.sight = { worth: 0, bearing: 0, distance: 1e4 };
    for (const s of [this.sx, this.sy, this.rollS, this.pitchS]) s.set(0);
    this.deck.set(world ? this.top(0, 0) : 0); this.ahead.set(this.deck.x); this.far.set(this.deck.x); this.attitude();
  }
  // Cloud top under a point. Holes in the deck still have a floor for flying, so nobody falls through to the sea.
  top(x, z) { return Math.max(this.ctx.env.cloudHeight(x, z), -70); }

  step(dt) {
    const { ctx, pos, vel, path, t1, t2 } = this, stick = ctx.input.state, env = ctx.env;
    this.t += dt; this.sinceTouch += dt; this.kickOut = 0; this.old.copy(vel);
    const x = this.sx.to(clamp(stick.x, -1, 1), 13, 1, dt), y = this.sy.to(clamp(stick.y, -1, 1), 11, 1, dt);
    this.idle = Math.abs(stick.x) + Math.abs(stick.y) > 0.05 ? 0 : this.idle + dt;

    // What is near: cloud below, cloud ahead, hide.
    const v = this.speed, deck = this.deck.to(this.top(pos.x, pos.z), 9, 1, dt);
    this.ahead.to(this.top(pos.x + vel.x * 0.8, pos.z + vel.z * 0.8), 7, 1, dt); this.far.to(this.top(pos.x + vel.x * 2.2, pos.z + vel.z * 2.2), 5, 1, dt);
    const hide = this.hide = ctx.creature.project(pos);

    // Roll, and the turn that comes from it.
    const bankWant = -x * BANK + this.guide(hide) + this.sideStep(deck);
    this.roll = this.rollS.to(clamp(bankWant, -BANK, BANK), 4.4, 0.86, dt);
    const lean = Math.sin(this.roll) / Math.sin(BANK);
    const rate = TURN * lean * Math.pow(CRUISE / Math.max(v, 50), 0.55) * (1 + 0.22 * Math.max(0, y)) * (1 + 0.2 * this.favour(lean));
    this.yaw += (this.turn + rate) * 0.5 * dt; this.turn = rate;

    // Pitch, held between two limits: never climb into a stall, never dive deeper than the clouds allow.
    let want = y > 0 ? y * CLIMB : y * DIVE; want -= 0.05 * Math.abs(lean) ** 3;
    const most = lerp(0.03, CLIMB, smooth(37, 56, v)) * (1 - smooth(1050, 1300, pos.y)), least = this.floorPitch(deck, v);
    const nose = this.pitchS; nose.to(Math.max(Math.min(want, most), least), 2.9 * Math.pow(CRUISE / Math.max(v, CRUISE), 0.45), 0.92, dt); this.pitch = nose.x;

    // The path follows the nose, more loosely at speed, so fast turns slide a little.
    const cp = Math.cos(this.pitch); t1.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    path.lerp(t1, ease(lerp(5.2, 3.4, smooth(60, 160, v)), dt)).normalize();

    // Energy.
    const thrust = v < CRUISE ? Math.min(PULL * (CRUISE * CRUISE - v * v), 11) : -DRAG * (v * v - CRUISE * CRUISE) - 0.006 * Math.max(0, v - 150) ** 2;
    this.power(stick.boost, dt);
    const bleed = 5.4 * lean * lean * Math.pow(v / CRUISE, 0.8), push = 34 * this.surge + 46 * this.burst;
    this.speed = clamp(v + (thrust - FALL * path.y - bleed + push) * dt, 30, 215);

    // Air dragged along by the body: lift beside a rising flank, a slipstream beside a swimming one.
    const pull = 0.24 * smooth(260, 30, hide.distance); t2.copy(hide.velocity).multiplyScalar(pull); if (t2.length() > 26) t2.setLength(26);
    this.air.lerp(t2, ease(1.1, dt));

    this.avoid(hide, dt);
    vel.copy(path).multiplyScalar(this.speed).add(this.air);
    pos.addScaledVector(this.old, dt * 0.5).addScaledVector(vel, dt * 0.5);
    this.touch(hide, dt);

    // What it feels like.
    t1.copy(vel).sub(this.old).divideScalar(dt); this.accel.copy(t1);
    this.e.set(this.pitch, this.yaw, this.roll); this.up.set(0, 1, 0).applyEuler(this.e); t1.y += 9.81;
    this.load += (clamp(t1.dot(this.up) / 9.81, -3, 12) - this.load) * ease(9, dt);
    const cloudGap = pos.y - deck, inside = clamp(env.cloudDensity(pos), 0, 1);
    const rough = Math.max(smooth(4.4, 6.6, this.load), 0.8 * smooth(47, 36, this.speed), 0.45 * inside, 0.35 * smooth(16, 3, hide.distance), 0.3 * this.surge);
    this.buffet += (rough - this.buffet) * ease(5, dt);
    this.charge(Math.max(hide.distance, 0), cloudGap >= 0 ? cloudGap : -cloudGap * 1.6, dt);
    this.attitude();
  }

  // Boost: a hard shove that settles into a steady pull and lets go softly. It needs a little charge to light.
  power(held, dt) {
    if (held && !this.boosting && !this.spent && this.boost > 0.14 && this.rest > 0.7) { this.boosting = true; this.burst = 1; this.kickOut = 0.42; this.boost -= 0.06; }
    this.rest = this.boosting ? 0 : this.rest + dt;
    if (this.boosting && (!held || this.boost <= 0)) { this.boosting = false; this.spent = held; }
    if (!held) this.spent = false;
    if (this.boosting) this.boost = Math.max(0, this.boost - DRAIN * dt);
    this.surge += ((this.boosting ? 1 : 0) - this.surge) * ease(this.boosting ? 9 : 2.6, dt); this.burst *= Math.exp(-dt * 3);
  }
  charge(hide, cloud, dt) {
    this.skimKind = hide < cloud ? 'hide' : 'cloud'; this.skim = Math.min(hide, cloud);
    const near = clamp((SKIM_FAR - this.skim) / (SKIM_FAR - SKIM_NEAR), 0, 1);
    if (!this.boosting) this.boost = Math.min(1, this.boost + FILL * near * Math.sqrt(near) * dt);
  }

  // The steepest dive that can still be rounded out on the cloud tops, and a rise to meet a bank ahead. Hands off, it keeps
  // a little more air underneath. Under the tops it turns into a gentle climb.
  floorPitch(deck, v) {
    const air = 11 * smooth(0.8, 2.5, this.idle), y = this.pos.y - air, room = y - deck;
    let s = room > 0 ? -Math.sqrt(2 * 15 * room) / v : Math.min(0.42, -room / 45) - 0.2 * smooth(60, 260, -room);
    s = Math.max(s, this.clear(this.ahead.x - y, v * 0.8), this.clear(this.far.x - y, v * 2.2));
    return Math.asin(clamp(s, -0.95, 0.5));
  }
  // Slope that clears a rise this far ahead. One too tall to clear is flown through, so its pull fades out.
  clear(rise, run) { return rise / Math.hypot(run, rise) - 2 * smooth(0.45, 0.9, rise / run); }
  // Deep in a tower, lean toward its thin side. Hands off, lean early and go round it.
  sideStep(deck) {
    const deep = smooth(20, 70, deck - this.pos.y), calm = smooth(0.8, 2, this.idle); if (deep + calm <= 0) return 0;
    const at = (a, d) => this.top(this.pos.x - Math.sin(this.yaw + a) * d, this.pos.z - Math.cos(this.yaw + a) * d); let lean = 0;
    if (deep > 0) lean = 0.4 * deep * clamp((at(-1.57, 60) - at(1.57, 60)) / 80, -1, 1);
    if (calm > 0) { const l = at(0.32, 340), r = at(-0.32, 340), c = at(0, 340); lean += 0.45 * calm * smooth(10, 110, Math.max(l, r, c) - this.pos.y) * clamp((r - l) / 90 + 0.2, -1, 1); }
    return lean;
  }
  // Turns toward the part of the creature that is up come a little easier than turns away from it. Nobody notices; everybody
  // sees it more. sight is filled in by the camera, which looks for the creature anyway.
  favour(lean) { const e = this.sight; return e.worth * smooth(60, 200, e.distance) * clamp(lean * 2, -1, 1) * Math.sin(e.bearing - this.yaw); }
  // Hands off for a while and the creature is up: ease onto a course beside it. Any touch of the stick ends it.
  guide(hide) {
    const w = smooth(1.2, 3.5, this.idle) * this.sight.worth; if (w <= 0) return 0;
    const v = hide.velocity; if (Math.hypot(v.x, v.z) < 15) return 0;
    const along = Math.atan2(-v.x, -v.z), off = clamp((this.sight.distance - 230) / 420, 0, 0.9) - 0.4 * smooth(130, 60, hide.distance);
    return clamp(wrap(along + wrap(this.sight.bearing - along) * off * 0.6 - this.yaw) * 1.1, -0.3, 0.3) * w;
  }

  // Coming in on the hide, the path bends along it. The limit is the closing speed that can still be braked in the room left.
  avoid(hide, dt) {
    const d = hide.distance; if (d > 90) return;
    const n = hide.normal, rel = this.t1.copy(this.path).multiplyScalar(this.speed).add(this.air).sub(hide.velocity), closing = -rel.dot(n);
    const over = closing - Math.sqrt(2 * 30 * Math.max(0, d - 4.2)); if (over <= 0) return;
    this.bend(n, over * ease(10, dt));
  }
  // Turns path and nose toward n without changing the airspeed.
  bend(n, dv) {
    const p = this.path, y0 = Math.atan2(-p.x, -p.z), p0 = Math.asin(clamp(p.y, -1, 1));
    p.multiplyScalar(this.speed).addScaledVector(n, dv).normalize();
    const flat = smooth(0.02, 0.3, Math.hypot(p.x, p.z));
    this.yaw += wrap(Math.atan2(-p.x, -p.z) - y0) * 0.85 * flat; this.pitchS.x = clamp(this.pitchS.x + (Math.asin(clamp(p.y, -1, 1)) - p0) * 0.85, -1.2, 1.2); this.pitch = this.pitchS.x;
  }
  // A touch: put back on the surface, slide along it, lose speed, shake. Never an end.
  touch(hide, dt) {
    const n = hide.normal, d = hide.distance; if (d >= TOUCH) return;
    const deep = TOUCH - d, hit = Math.max(0, -this.t1.copy(this.vel).sub(hide.velocity).dot(n));
    this.pos.addScaledVector(n, Math.min(deep, (25 + 4 * deep) * dt)); if (hit > 0) this.bend(n, hit * 1.12);
    this.vel.copy(this.path).multiplyScalar(this.speed).add(this.air);
    if (this.sinceTouch > 0.5) { this.touched = clamp(0.25 + hit / 40, 0.3, 1); this.speed *= 1 - 0.18 * this.touched; this.kickOut = Math.max(this.kickOut, this.touched); this.burst = 0; }
    this.sinceTouch = 0;
  }

  // The drawn attitude: nose, a little angle of attack under load, the buffet and the small unrest of real air.
  attitude() {
    const t = this.t, b = this.buffet;
    const p = this.pitch + 0.016 * (this.load - 1) + 0.007 * noise(t * 0.7, 1) + 0.011 * b * noise(t * 7.5, 2);
    const r = this.roll + 0.02 * noise(t * 0.55, 3) + 0.03 * b * noise(t * 6.2, 4), w = this.yaw + 0.008 * b * noise(t * 5.5, 5);
    this.quat.setFromEuler(this.e.set(p, w, r));
  }
}
