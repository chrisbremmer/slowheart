// Arcade momentum flight. The stick asks for an angle, curves decide how it gets there, and speed is a thing you earn and keep.
// Order of a step: hands -> bank -> nose -> path -> speed -> soft walls -> position. Everything is a spring solved exactly.
import * as THREE from 'three';
import { T, turnRate } from './tuning.js';
import { Spring, clamp, lerp, smooth, wrap, ease, wobble, sway } from './springs.js';
import { ChaseCamera } from './camera.js';

const E = new THREE.Euler(0, 0, 0, 'YXZ');
const dirOf = (yaw, pitch, out) => { const c = Math.cos(pitch); return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c); };

export class Flight {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group();
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.push = new THREE.Vector3();                              // speed given by walls and wind, on top of our own
    this.main = new THREE.Vector3(); this.next = new THREE.Vector3(); this.n = new THREE.Vector3(); this.d = new THREE.Vector3();
    this.handX = new Spring(); this.handY = new Spring(); this.bank = new Spring(); this.nose = new Spring();
    this.chase = new ChaseCamera(this); this.reset();
  }
  async build() {}
  reset() {
    this.pos.set(0, 95, 0); this.push.set(0, 0, 0); this.time = 0;
    for (const s of [this.handX, this.handY, this.bank, this.nose]) s.set(0);
    this.yaw = this.pitch = this.roll = 0; this.pathYaw = this.pathPitch = 0; this.rate = 0; this.pitchRate = 0;
    this.speed = T.cruise; this.accel = 0; this.load = 1; this.slip = 0; this.buffet = 0;
    this.boost = 0.3; this.boosting = false; this.burn = 0; this.held = false; this.surge = 0;
    this.skim = Infinity; this.skimKind = null; this.charging = 0; this.hide = Infinity; this.draft = 0; this.touch = 0; this.touches = 0;
    this.deck = null; this.depth = -95; this.wall = 0; this.idle = 0;
    this.shake = 0; this.rumble = 0;
    this.vel.set(0, 0, -T.cruise); this.place(); this.chase.reset();
  }
  // Others ask for camera shake, 0..1.
  kick(amount) { this.shake = Math.min(1, Math.max(this.shake, amount)); }

  step(h) {
    const { input, env, creature } = this.ctx, i = input.state; this.time += h;
    const fast = clamp((this.speed - T.cruise) / 90, 0, 1);

    // Hands: a short soft edge on keys, a finer middle on analogue sticks.
    const hx = this.handX.step(clamp(i.x, -1, 1), T.hands, 1, h), hy = this.handY.step(clamp(i.y, -1, 1), T.hands, 1, h);
    const ax = hx * (0.55 + 0.45 * Math.abs(hx)), ay = hy * (0.6 + 0.4 * Math.abs(hy));
    this.idle = Math.abs(i.x) < 0.08 && Math.abs(i.y) < 0.08 ? this.idle + h : 0;

    // Bank, then the turn that the bank buys. A little rudder answers before the wings have rolled.
    const home = this.chase.homeTurn * smooth(1.0, 2.6, this.idle);          // hands off: lean gently back toward the creature
    const bankMax = lerp(T.bankSlow, T.bankFast, fast);
    this.roll = this.bank.step((-ax + home * 0.22) * bankMax, T.rollW, T.rollZ, h);
    const lean = Math.sin(this.roll) / Math.sin(bankMax), turn = turnRate(this.speed) * (1 + T.pullInTurn * Math.max(0, ay) * Math.abs(lean));
    this.rate += (turn * ((1 - T.rudder) * lean + T.rudder * (-ax + home * 0.22)) - this.rate) * ease(24, h);
    this.yaw += this.rate * h;

    // Nose up and down. Slow wings lose the right to climb; the cloud deck and the ceiling both lean on the target, not on the hands.
    let want = ay > 0 ? ay * T.climb * smooth(34, 54, this.speed) : ay * T.dive;
    want *= 1 - 0.25 * Math.abs(lean) * (ay > 0 ? 1 : 0);
    const look = T.deckLook * lerp(1, 1.5, fast);
    // Cloud tops here, half way and at the end of the look-ahead, and under the wing tips' path, so shoulders of cloud are cleared too.
    const px = this.pos.x, pz = this.pos.z, lx = this.vel.x * look, lz = this.vel.z * look, wx = 16 * Math.cos(this.pathYaw), wz = -16 * Math.sin(this.pathYaw);
    const here = Math.max(env.cloudHeight(px, pz), T.deckLow), then = Math.max(env.cloudHeight(px + lx, pz + lz), env.cloudHeight(px + lx * 0.4 + wx, pz + lz * 0.4 + wz), env.cloudHeight(px + lx * 0.4 - wx, pz + lz * 0.4 - wz), T.deckLow);
    if (!this.deck) this.deck = new Spring(here);
    this.deck.step(here, 9, 1, h); this.depth = this.deck.x - this.pos.y;
    const alt = -this.depth;
    want = want > 0 ? want * (1 - smooth(T.ceiling, T.ceilingTop, alt)) : want; want -= 0.12 * smooth(T.ceilingTop, T.ceilingTop + 200, alt);
    const floor = Math.max(here, then) + T.deckGap - T.deckDip * Math.max(0, -ay), rise = (floor - this.pos.y) / (this.speed * look);
    const tower = 1 - smooth(70, 190, then - this.pos.y);                     // too tall to hop: fly through it instead
    const need = Math.asin(clamp(rise, -0.75, 0.46)) * tower - (1 - tower) * 0.8;
    if (need > want) want = need;
    const p0 = this.pitch; this.pitch = this.nose.step(want, need >= want ? lerp(5, 3.9, fast) : lerp(T.pitchW, T.pitchWFast, fast), T.pitchZ, h); this.pitchRate = (this.pitch - p0) / h;

    // The path chases the nose: that gap is the drift.
    const grip = lerp(T.gripSlow, T.gripFast, fast) * (this.boosting ? 0.85 : 1), g = ease(grip, h);
    this.pathYaw += (this.yaw - this.pathYaw) * g; this.pathPitch += (this.pitch - this.pathPitch) * ease(grip * 1.25, h); this.slip = this.yaw - this.pathYaw;

    // The creature. Close to it the air is already moving its way, so near is fast.
    const hit = creature.project(this.pos), n = hit.normal, hv = hit.velocity; this.hide = hit.distance - T.body;
    dirOf(this.pathYaw, this.pathPitch, this.d);
    const along = hv.dot(this.d); this.draft = Math.pow(smooth(T.draftFar, T.draftNear, this.hide), 1.2) * smooth(20, 60, along);
    const cruise = (T.cruise + Math.max(0, Math.min(along, 135) - T.cruise) * this.draft * 0.9) * (1 - 0.08 * smooth(0, 30, this.depth));

    // Speed: slopes, drag, turn bleed, boost.
    let a = -Math.sin(this.pathPitch) * (this.pathPitch < 0 ? T.diveG : T.climbG); const over = this.speed - cruise;
    a -= over > 0 ? (over * T.dragLin + over * over * T.dragQuad) * (1 + (this.boosting ? 0 : 2.2) * this.chase.behind) : over * T.recover;
    a -= Math.abs(lean) ** 3 * (T.turnBleed + T.turnBleedFast * Math.max(0, this.speed - T.cruise));
    a += this.stepBoost(h, i.boost);
    this.accel += (a - this.accel) * ease(9, h); this.speed = Math.max(T.minSpeed, this.speed + a * h);

    this.main.copy(this.d).multiplyScalar(this.speed);
    this.wallHide(h, n, hv, hit); this.wallCloud(h, env, tower);
    this.next.copy(this.main).add(this.push);
    this.pos.addScaledVector(this.vel, h * 0.5).addScaledVector(this.next, h * 0.5); this.vel.copy(this.next);   // trapezoid: same line at any rate
    this.push.multiplyScalar(Math.exp(-2.4 * h));

    this.charge(h, env, hit);
    const g1 = Math.hypot(this.rate * this.speed / 9.81, Math.cos(this.pathPitch) + this.pitchRate * this.speed / 9.81); this.load += (9 * Math.tanh(g1 / 9) - this.load) * ease(8, h);
    const lim = smooth(0.86, 1.08, Math.abs(lean)) * smooth(0.6, 1, Math.abs(ax)) * 0.5 + smooth(138, 185, this.speed) * 0.55 + smooth(2, 26, this.depth) * 0.8 + smooth(16, 2, this.hide) * 0.5;
    this.buffet += (Math.min(lim, 1) - this.buffet) * ease(6, h);
    this.shake = Math.max(0, this.shake - h * (0.7 + 1.1 * this.shake)); this.touch = Math.max(0, this.touch - h);
    this.place(); this.chase.step(h);
  }

  // Boost lights with a punch, pushes while it lasts, and leaves its speed behind.
  stepBoost(h, want) {
    const press = want && !this.held; this.held = want;
    if (!this.boosting && ((press && this.boost >= T.light) || (want && this.boost >= T.relight))) { this.boosting = true; this.burn = 0; this.surge = 1; this.kick(0.42); this.chase.punch(); this.bank.v += (this.roll >= 0 ? 1 : -1) * 0.5; }
    let a = this.surge * T.punch; this.surge *= Math.exp(-h / T.punchTime);
    if (this.boosting) {
      this.burn += h; this.boost = Math.max(0, this.boost - T.drain * h); a += T.thrust * clamp((T.thrustTop - this.speed) / 90, 0, 1);
      if (this.boost <= 0 || (!want && this.burn > T.minBurn)) this.boosting = false;
    }
    return a;
  }

  // The hide lets you come as close as you like, but only slowly: too fast a closing speed is bent along the skin.
  wallHide(h, n, hv, hit) {
    const d = this.hide; if (d > 140) return;
    const m = this.main, closing = (m.x + this.push.x - hv.x) * n.x + (m.y + this.push.y - hv.y) * n.y + (m.z + this.push.z - hv.z) * n.z;
    const allowed = -(T.wallFloor + Math.max(0, d) * T.wallRate) + (d < 1.5 ? (1.5 - d) * 9 : 0), over = allowed - closing;
    if (over > 0) {
      const k = ease(12, h), before = m.length(), c = over * k;
      const share = clamp(-(m.x * n.x + m.y * n.y + m.z * n.z) / Math.max(over, 1e-3), 0, 1);     // what we fly into it turns the nose, what it does to us pushes
      m.addScaledVector(n, c * share); this.push.addScaledVector(n, c * (1 - share)); if (this.push.length() > 70) this.push.setLength(70);
      const after = m.length(); if (after < before) m.multiplyScalar(lerp(before, after, 0.35) / Math.max(after, 1));
      if (after > 5) {
        const yaw = Math.atan2(-m.x, -m.z), pitch = Math.asin(clamp(m.y / m.length(), -1, 1)); this.pathYaw += wrap(yaw - this.pathYaw); this.pathPitch = clamp(pitch, -1.1, 1.1);
        this.yaw += (this.pathYaw - this.yaw) * k * 0.8; const dp = (this.pathPitch - this.pitch) * k * 0.8; this.pitch += dp; this.nose.x += dp; this.speed = m.length();
      }
    }
    if (d < 0.8 && this.touch <= 0) { this.touch = 0.7; this.touches++; this.speed *= 0.84; this.push.addScaledVector(n, 13); this.kick(0.75); const s = Math.sign(n.x * Math.cos(this.yaw) - n.z * Math.sin(this.yaw)) || 1; this.bank.v -= s * 2.2; }
    if (d < 0) this.pos.addScaledVector(n, -d * ease(25, h)); if (d < -4) this.pos.addScaledVector(n, -4 - d);
  }

  // Deep cloud is thick air that lifts you out, and out sideways when the cloud is a tower.
  wallCloud(h, env, tower) {
    const deep = smooth(7, 45, this.depth); if (deep <= 0) return;
    const k = ease(2.4, h); const up = deep * lerp(6, 24, tower); this.push.y += Math.max(0, up - this.push.y) * k;
    if (this.depth > 40) {
      const e = 30, p = this.pos, gx = env.cloudHeight(p.x + e, p.z) - env.cloudHeight(p.x - e, p.z), gz = env.cloudHeight(p.x, p.z + e) - env.cloudHeight(p.x, p.z - e), l = Math.hypot(gx, gz);
      if (l > 4) { this.push.x -= gx / l * 16 * deep * k; this.push.z -= gz / l * 16 * deep * k; const side = (gx * Math.cos(this.yaw) - gz * Math.sin(this.yaw)) / l; this.yaw += side * 0.16 * deep * h; }
    }
  }

  charge(h, env, hit) {
    // Clouds are the safe place to charge, so they pay less than boost burns; only the hide can feed an endless one.
    const top = env.cloudHeight(this.pos.x, this.pos.z), dc = Math.abs(this.pos.y - T.body * 0.4 - top), over = Math.max(0, top - this.pos.y);
    const cloud = over > 30 ? 45 : dc, useHide = this.hide <= cloud; this.skim = Math.max(0, useHide ? this.hide : cloud); this.skimKind = this.skim < 200 ? (useHide ? hit.kind || 'hide' : 'cloud') : null;
    const c = clamp((T.skimFar - this.skim) / (T.skimFar - T.skimNear), 0, 1); this.charging = Math.pow(c, T.skimPower);
    this.boost = Math.min(1, this.boost + this.charging * (useHide ? T.skimRate : T.cloudRate) * h);
  }

  place() {
    const t = this.time, b = this.buffet, calm = 1 - smooth(0, 0.5, Math.abs(this.handX.x) + Math.abs(this.handY.x));
    E.set(this.pitch + b * 0.013 * wobble(t, 1) + 0.012 * calm * sway(t, 3), this.yaw + b * 0.008 * wobble(t, 2), this.roll + b * 0.035 * wobble(t, 3) + 0.03 * calm * sway(t, 1));
    this.quat.setFromEuler(E); this.object.position.copy(this.pos); this.object.quaternion.copy(this.quat);
  }
  // Once per frame, after the simulation. Writes the camera.
  updateCamera(camera, dt) { this.chase.write(camera); }
}
