// When things happen. The opening: glide, a shape below, the breach, quiet flight, and round again for as long as the player flies.
// next: ctx.time of the coming breach. The creature gathers itself by it and its call sounds 9.5 s ahead, so it only ever moves before that.
import * as THREE from 'three';
import { Pilot } from './pilot.js';
export const BREACH_AT = 17, BREACH_AGAIN = 60;   // seconds to the first breach, and from one to the next
const SHAPE = 8;                    // the shape shows this long before each breach
const WAIT_AT = 12, WAIT_MOST = 6;  // last moment to hold the countdown for a player who could not see it, and the longest hold
const QUIET = 24;                   // at least this long between the tail going in and the next breach
const LONGEST = 50;                 // a breach is over after this, whatever the body does
const DECK = 140;                   // cloud tops above this belong to towers, metres
const ENDS = [{ part: 'head', s: 0.02, weight: 1 }, { part: 'tail', s: 0.97, weight: 0.6 }];

export class Director {
  constructor(ctx) {
    this.ctx = ctx; this.pilot = new Pilot(ctx); this.up = [false, false]; this.wet = [true, true]; this.reset();
    // Should the creature send its own splash, ours for the same end stays silent.
    ctx.events.addEventListener('splash', e => { this.wet[e.detail?.part === 'tail' ? 1 : 0] = true; });
  }
  reset() { this.pilot.reset(); this.next = BREACH_AT; this.since = -1; this.held = 0; this.course = null; this.phase = 'glide'; this.up.fill(false); this.wet.fill(true); }
  step(dt) {
    const { time, creature, flight } = this.ctx, left = this.next - time; this.pilot.step(dt, left, this.since < 0 ? -1 : this.up[0] ? 0 : time - this.since);
    if (left <= WAIT_AT && left > WAIT_AT - 0.5 && this.held < WAIT_MOST && !this.ready()) { this.next += dt; this.held += dt; }
    this.course = this.course === null ? flight.yaw : this.course + wrap(flight.yaw - this.course) * Math.min(1, dt / 3);
    if (time >= this.next) {
      this.since = time; this.held = 0; this.next = time + BREACH_AGAIN; this.up.fill(false); this.wet.fill(false);
      creature.breach(flight.pos.clone(), this.pilot.yaw);
    }
    if (this.since >= 0) { this.watch(0); this.watch(1); if (this.wet[1] || time - this.since > LONGEST) { this.since = -1; this.next = Math.max(this.next, time + QUIET); } }
    this.phase = this.since >= 0 ? 'breach' : this.next - time <= SHAPE ? 'shape' : time < BREACH_AT ? 'glide' : 'free';
  }
  // Out in clear air on a fairly steady line, so that the leap can be laid beside them and they will see it. The autopilot always is.
  ready() {
    const { env, flight: f, autoplay } = this.ctx; if (autoplay) return true;
    return f.pos.y > env.cloudHeight(f.pos.x, f.pos.z) - 10 && Math.abs(f.vel.y) < 0.6 * f.speed && Math.abs(wrap(f.yaw - this.course)) < 0.7;
  }
  // Which way the coming leap will break the clouds, seen from the player: 0 ahead, more to the left, less to the right. NaN when none is on its way.
  rising() {
    if (this.since < 0 || this.up[0]) return NaN; const { creature: c, flight: f } = this.ctx, m = c.motion, a = m?.arch, k = a ? Math.round(a.E) & (m.px.length - 1) : -1, x = k < 0 ? c.spine._row(0.02, 0, 0) : m.px[k], z = k < 0 ? c.spine._row(0.02, 0, 2) : m.pz[k];
    return wrap(Math.atan2(f.pos.x - x, f.pos.z - z) - f.yaw);
  }
  // Read from the spine: each end must rise well clear of the cloud, not just cross a gap in it, then fall through it, the head first.
  // What counts is the deck. A head that flies over or through the top of a tower on its way is not back in the clouds.
  watch(i) {
    if (this.wet[i]) return; const { creature, env, events, time } = this.ctx, sp = creature.spine, { part, s, weight } = ENDS[i], y = sp._row(s, 0, 1), top = Math.min(env.cloudHeight(sp._row(s, 0, 0), sp._row(s, 0, 2)), DECK);
    if (!this.up[i]) { this.up[i] = y > Math.max(top, 0) + 40; return; } if (i && !this.wet[0]) return;
    const fall = -sp._row(s, 3, 1); if (y > top || fall < 15) return;
    const x = sp._row(s, 0, 0), z = sp._row(s, 0, 2), strength = weight * Math.min(Math.max(fall / 85, 0.5), 1.25);
    events.dispatchEvent(new CustomEvent('splash', { detail: { part, s, strength, position: new THREE.Vector3(x, top, z), time } }));
  }
}
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
