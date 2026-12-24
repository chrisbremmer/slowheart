// Flight: a real wing (aero.js) flown by a helpful pilot. The hands ask for a bank and a climb angle; the pilot turns that
// into angle of attack, the nose follows with its own inertia, the wing makes lift, and only lift, drag, thrust and gravity
// move the velocity. So: nose lags hands, velocity lags nose, height and speed trade, and turns cost speed.
import * as THREE from 'three';
import { Spring, DEG, clamp, mix, smooth, soft, wrap, wobble } from './spring.js';
import { G, CRUISE, ALPHA_1G, CL_MAX, pressure, lift, alphaFor, loadAvailable, drag, side } from './aero.js';
import { ChaseCamera } from './camera.js';
const V3 = () => new THREE.Vector3();
const UP_MAX = 42 * DEG, DOWN_MAX = 52 * DEG, SKIN = 4, REACH = 45;    // SKIN: closest the centre may get to hide. REACH: where charging starts
const CHARGE = 0.21, BURN = 0.27, IGNITE = 0.07, SPARE = 0.10;         // of the boost bar: per second skimming, per second burning, on ignition, least to light

export class Flight {
  constructor(ctx) {
    this.ctx = ctx; this.object = new THREE.Group();
    this.pos = V3(); this.vel = V3(); this.quat = new THREE.Quaternion();
    this.air = V3(); this.va = V3(); this.f = V3(); this.right = V3(); this.up = V3(); this.nose = V3(); this.acc = V3(); this.ext = V3(); this.cloudN = V3(); this.hideN = V3(); this.hideV = V3(); this.focus = V3();
    this.t1 = V3(); this.t2 = V3(); this.t3 = V3(); this.m = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.handX = new Spring(); this.handY = new Spring(); this.bank = new Spring(); this.alpha = new Spring(); this.slip = new Spring(); this.cloudH = new Spring(); this.ahead = new Spring(); this.deck = new Spring(); this.around = [0, 0, 0, 0];
    this.cam = new ChaseCamera(this); this.reset();
  }
  async build() {}
  reset() {
    this.pos.set(0, 95, 0); this.vel.set(0, 0, -CRUISE); this.air.set(0, 0, 0); this.time = 0;
    for (const s of [this.handX, this.handY, this.bank, this.slip]) s.set(0);
    this.alpha.set(ALPHA_1G); this.speed = this.airspeed = CRUISE; this.boost = 0.3; this.boosting = false; this.burnT = 0; this.thrust = 0; this.held = false;
    this.load = 1; this.buffet = 0; this.touching = 0; this.skim = Infinity; this.skimKind = null; this.hideDist = Infinity; this.cloudDist = 95; this.inCloud = 0; this.accel = 0;
    this.focusW = 0; this.hideN.set(0, 1, 0); this.hideV.set(0, 0, 0); this.cloudN.set(0, 1, 0);
    const env = this.ctx.env; this.cloudH.set(env.cloudHeight(this.pos.x, this.pos.z)); this.ahead.set(this.cloudH.x); this.turnstile = 0; for (let i = 0; i < 4; i++) this.around[i] = this.deckAt(i); this.deck.set(Math.min(...this.around)); this.wind(this.vel); this.place(); this.cam.reset();
  }
  // Axes of the airflow: f along the path, then right and up turned by the bank.
  wind(v) {
    const f = this.f.copy(v).normalize(), h = Math.max(Math.hypot(f.x, f.z), 1e-4), rx = -f.z / h, rz = f.x / h;
    const ux = -rz * f.y, uy = rz * f.x - rx * f.z, uz = rx * f.y, c = Math.cos(this.bank.x), s = Math.sin(this.bank.x);
    this.right.set(rx * c - ux * s, -uy * s, rz * c - uz * s); this.up.set(ux * c + rx * s, uy * c, uz * c + rz * s);
    this.gamma = Math.asin(clamp(f.y, -1, 1)); this.heading = Math.atan2(f.x, -f.z);
  }
  // Nose direction from the airflow axes. The wing sits on the hull at its cruise angle, so level cruise looks level.
  aim(out) { return out.copy(this.f).addScaledVector(this.up, Math.tan(this.alpha.x - ALPHA_1G)).addScaledVector(this.right, Math.tan(this.slip.x)).normalize(); }
  place() {
    const n = this.aim(this.nose), z = this.t1.copy(n).negate(), x = this.t2.crossVectors(this.up, z).normalize(), y = this.t3.crossVectors(z, x);
    this.quat.setFromRotationMatrix(this.m.makeBasis(x, y, z)); this.e.setFromQuaternion(this.quat, 'YXZ');
    this.yaw = this.e.y; this.pitch = this.e.x; this.roll = this.e.z; this.object.position.copy(this.pos); this.object.quaternion.copy(this.quat);
  }
  kick(amount) { this.cam.kick(amount); }                               // others ask for camera shake, 0..1

  // What is near: the hide, the cloud tops, and which part of the body is out in the open.
  sense(dt) {
    const { env, creature } = this.ctx, p = this.pos, d = creature.spine.data;
    let near = Infinity, sw = 0, sf = 0; const F = this.t1.set(0, 0, 0);
    for (let i = 0; i < 128; i += 4) {
      const x = d[i * 4], y = d[i * 4 + 1], z = d[i * 4 + 2], q = (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2; if (q < near) near = q;
      const w = smooth(-120, 50, y) * (1 - i / 220) / (1 + q / 90000); if (w <= 0) continue;
      // What lies ahead counts most, so the view follows the head down again instead of staring back along the body.
      const c = ((x - p.x) * this.f.x + (z - p.z) * this.f.z) / Math.sqrt(q + 1), k = w * (0.12 + 0.88 * smooth(-0.2, 0.75, c)); sw += w; sf += k; F.x += x * k; F.y += y * k; F.z += z * k;
    }
    if (sf > 1e-4) this.focus.copy(F).multiplyScalar(1 / sf); this.focusW = sw / (sw + 0.7);
    near = Math.sqrt(near); this.hideDist = Math.max(near - 90, 200);
    if (near < 320) { const h = creature.project(p); this.hideDist = h.distance; this.hideN.copy(h.normal); if (h.velocity) this.hideV.copy(h.velocity); }
    // Distance to a sloping cloud top, not just the height above it, so the side of a tower counts as close.
    const E = 9, h0 = env.cloudHeight(p.x, p.z), hx = (env.cloudHeight(p.x + E, p.z) - h0) / E, hz = (env.cloudHeight(p.x, p.z + E) - h0) / E;
    this.cloudH.to(h0, 14, 1, dt); const ha = env.cloudHeight(p.x + this.vel.x * 0.9, p.z + this.vel.z * 0.9); this.ahead.to(ha - p.y > 70 ? h0 : ha, 6, 1, dt);
    const a = this.around; this.turnstile = (this.turnstile + 1) % 4; a[this.turnstile] = this.deckAt(this.turnstile); this.deck.to(Math.min(a[0], a[1], a[2], a[3]), 3, 1, dt); this.cloudN.set(-hx, 1, -hz).normalize(); this.cloudDist = (p.y - this.cloudH.x) * this.cloudN.y;
    this.inCloud = mix(this.inCloud, env.cloudDensity(p), 1 - Math.exp(-dt * 8));
    const cloud = Math.max(this.cloudDist, 0), hide = this.hideDist - SKIN * 0.5;
    this.skim = Math.min(cloud, Math.max(hide, 0)); this.skimKind = this.skim > REACH * 2 ? null : hide < cloud ? 'hide' : 'cloud';
  }

  // The cloud deck round about, without any tower the glider is flying through: the lowest of four tops 180 m away, one read per step.
  deckAt(i) { return this.ctx.env.cloudHeight(this.pos.x + (i < 2 ? 360 * i - 180 : 0), this.pos.z + (i > 1 ? 360 * i - 900 : 0)); }

  step(dt) {
    const inp = this.ctx.input.state; this.time += dt; this.sense(dt);
    const hx = this.handX.to(clamp(inp.x, -1, 1), 16, 1, dt), hy = this.handY.to(clamp(inp.y, -1, 1), 14, 1, dt), t = this.time;

    // Forces that are not the wing: the air the creature drags along, the cushion over its hide, buoyancy in cloud.
    const nose = this.aim(this.nose), hd = this.hideDist, ext = this.ext.set(0, 0, 0);
    const draft = (1 - smooth(8, 75, hd)) * 0.5, along = Math.max(0, this.hideV.dot(this.f) / Math.max(this.hideV.length(), 1));
    const k = 1 - Math.exp(-dt * 1.6); this.air.x += (this.hideV.x * draft * along - this.air.x) * k; this.air.z += (this.hideV.z * draft * along - this.air.z) * k; this.air.y += (Math.max(this.hideV.y * draft * 1.5, -3) - this.air.y) * k;
    if (hd < 60) { // squeezed air: brakes a closing pass to a skim if it can, up to 2 g
      const closing = -(this.vel.dot(this.hideN) - this.hideV.dot(this.hideN)); let a = 0.35 * G * (1 - smooth(SKIN, 13, hd));
      if (closing > 0) a += Math.min(2 * G, 0.62 * closing * closing / Math.max(hd - SKIN, 1.5)) * (1 - smooth(30, 60, hd));
      ext.addScaledVector(this.hideN, a);
    }
    const cd = this.cloudDist, deep = smooth(-6, -50, cd), abyss = smooth(-110, -260, this.pos.y);
    const head = Math.min(this.cloudN.dot(this.f), 0); // a wall of cloud turns the path aside, it does not stop it
    ext.addScaledVector(this.cloudN, G * 1.3 * deep).addScaledVector(this.f, -head * G * 1.3 * deep); ext.y += G * 2.4 * abyss - (deep + abyss) * Math.min(this.vel.y, 0) * 0.5;
    this.vel.addScaledVector(ext, dt); this.touch();
    const va = this.va.copy(this.vel).sub(this.air); let V = Math.max(va.length(), 12); this.wind(va);
    // The nose has inertia: an outside push moves the path first, and the tail swings the nose after it.
    const lon = Math.max(nose.dot(this.f), 0.3); this.alpha.x = clamp(Math.atan(nose.dot(this.up) / lon) + ALPHA_1G, -0.3, 0.42); this.slip.x = clamp(Math.atan(nose.dot(this.right) / lon), -0.35, 0.35);

    // The pilot. Bank: no more than the wing can carry at this speed.
    const most = loadAvailable(V), bankMax = Math.min(Math.acos(clamp(1 / (0.74 * most), 0.25, 0.8)), mix(61 * DEG, 73 * DEG, smooth(70, 130, V)));
    let want = hx * (0.72 + 0.28 * Math.abs(hx)) * bankMax; const idle = 1 - smooth(0.05, 0.4, Math.abs(hx)), g = this.gamma;
    const bx = this.focus.x - this.pos.x, bz = this.focus.z - this.pos.z, far = Math.hypot(bx, bz), off = wrap(Math.atan2(bx, -bz) - this.heading);
    want += idle * this.focusW * smooth(260, 600, far) * soft(off, 1) * 15 * DEG;                                      // hands off and it is slipping out of sight: lean its way
    if (hd < 40) want += idle * soft(this.hideN.dot(this.right), 0.7) * (1 - smooth(8, 40, hd)) * 12 * DEG;             // and lean away from a wall of hide
    // Close over the clouds and sinking: the wing must lift before it may turn. A dive is never deeper than it can be pulled out of.
    const R = V * V / (2.0 * G), steepest = room => room > 0 ? -Math.acos(Math.max(1 - room / R, 0)) : Math.min(-room * 0.03, 30 * DEG);
    const flat = this.cloudN.y * this.cloudN.y, floor = Math.max(mix(-1.5, steepest(Math.min(cd / Math.max(this.cloudN.y, 0.3), this.pos.y - this.ahead.x) + 5), flat), steepest(this.pos.y - this.deck.x + 25));
    want *= 1 - 0.62 * smooth(0, 14 * DEG, floor - g + 0.02);
    const wr = 4.6 * clamp(Math.sqrt(V / CRUISE), 0.85, 1.35); this.bank.to(this.bank.x + clamp(want - this.bank.x, -0.95, 0.95), wr, 0.86, dt);
    // Climb: steep only while there is speed to pay for it.
    const energy = smooth(43, 74, V), topOut = mix(5 * DEG, UP_MAX, energy) - smooth(45, 36, V) * 14 * DEG; let gw = hy > 0 ? hy * topOut : hy * DOWN_MAX; gw = Math.min(gw, topOut);
    gw = Math.max(gw, floor);
    // Load needed for that path, then the angle of attack that gives it.
    const cb = Math.max(Math.cos(this.bank.x), 0.26), rate = clamp(1.7 * (gw - g), -0.95, 0.95), load = clamp((V * rate / G + Math.cos(g)) / cb, -0.4, most);
    const q = pressure(V), edge = smooth(0.7, 1, Math.max(load / most * smooth(1.6, 2.6, load), smooth(150, 200, V) * 0.95));
    this.buffet = Math.max(edge, this.inCloud * 0.55, (1 - smooth(6, 34, hd)) * 0.5, this.boosting ? 0.25 : 0);
    const n = 0.05 + this.buffet; // rough air: a flutter in roll, a little in pitch and yaw
    this.bank.v += wobble(t * 9, 3) * n * 1.9 * dt * 6; this.alpha.v += wobble(t * 11, 7) * n * 1.1 / Math.max(q, 0.6) * dt * 6; this.slip.v += wobble(t * 7, 5) * n * 0.6 * dt * 6;
    const wa = 6.2 * Math.pow(clamp(V / CRUISE, 0.7, 2.4), 0.6); this.alpha.to(alphaFor(load / Math.max(q, 0.2)), wa, 0.72, dt);
    this.slip.to(clamp(-this.bank.v * 0.045 * CRUISE / V, -0.12, 0.12), 0.72 * wa, 0.55, dt); // rolling in, the nose swings the wrong way first

    // Boost: a kick, then a surge that builds and dies away.
    const press = inp.boost && !this.held; this.held = inp.boost;
    if (!this.boosting && inp.boost && this.boost > SPARE && (press || this.burnT > 0.6)) { this.boosting = true; this.burnT = 0; this.boost -= IGNITE; this.kick(0.42); }
    this.burnT += dt; if (this.boosting && ((!inp.boost && this.burnT > 0.3) || this.boost <= 0)) { this.boosting = false; this.burnT = 0; }
    if (this.boosting) this.boost = Math.max(0, this.boost - BURN * dt);
    const push = this.boosting ? (28 + 38 * Math.exp(-this.burnT / 0.28)) * (1 - smooth(140, 215, V)) : 0; this.thrust += (push - this.thrust) * (1 - Math.exp(-dt * (this.boosting ? 22 : 5)));
    const near = 1 - smooth(4, REACH, this.skim), charge = Math.pow(near, 1.25) * (this.skimKind === 'cloud' ? 0.75 * (1 - smooth(-12, -45, cd)) : 1);
    this.boost = clamp(this.boost + (this.boosting ? 0 : charge * CHARGE * dt), 0, 1);

    // Rising morning air keeps a cruise going and helps a climb, but only up to cruise speed. It leans on you harder when you trail the creature.
    const pace = CRUISE + 16 * this.focusW * smooth(80, 420, bx * this.f.x + bz * this.f.z) * smooth(0.6, 0.9, Math.cos(off)), ground = mix(0.35, 1, smooth(4, 30, this.skim));
    const keep = V => clamp(G * drag(CRUISE, 1, 0, 1) + (pace - V) * 0.42, 0, 8.5);
    // Midpoint step: the forces are taken half way through.
    const a = this.acc, p0 = this.t1.copy(this.vel), v0 = this.t2.copy(va); this.forces(a, V, ground, keep);
    va.addScaledVector(a, dt / 2); V = Math.max(va.length(), 12); this.wind(va); this.forces(a, V, ground, keep);
    va.copy(v0).addScaledVector(a, dt); this.vel.copy(p0).addScaledVector(a, dt); this.pos.addScaledVector(p0, dt / 2).addScaledVector(this.vel, dt / 2);
    this.load = lift(this.alpha.x) * q; this.accel = a.dot(this.f); this.airspeed = va.length(); this.speed = this.vel.length(); this.wind(va); this.place(); this.touching = Math.max(0, this.touching - dt * 0.8);
    this.cam.step(dt);
  }
  forces(a, V, ground, keep) {
    const n = lift(this.alpha.x) * pressure(V), inCloud = 1 + this.inCloud * 0.8;
    a.copy(this.up).multiplyScalar(n * G).addScaledVector(this.right, side(V, this.slip.x) * G).addScaledVector(this.f, keep(V) + this.thrust - G * drag(V, n, this.slip.x, ground) * inCloud); a.y -= G;
  }
  // A glancing touch: slide along the hide, lose some speed, shake. Never a crash.
  touch() {
    if (this.hideDist > SKIN) return;
    const n = this.hideN, r = this.t1.copy(this.vel).sub(this.hideV), into = -r.dot(n);
    this.pos.addScaledVector(n, SKIN - this.hideDist); this.hideDist = SKIN; if (into <= 0) return;
    r.addScaledVector(n, into * 1.25 + 2); const hit = clamp(into / 45, 0, 1); const fresh = 1 - this.touching; r.multiplyScalar(1 - (0.08 + 0.25 * hit) * fresh); if (fresh > 0.3) this.kick((0.3 + 0.6 * hit) * fresh);
    this.touching = 1; this.vel.copy(r).add(this.hideV); if (this.vel.length() < 34) this.vel.setLength(34);
  }
  updateCamera(camera, dt) { this.cam.write(camera, dt); }              // once per frame, after the simulation
}
