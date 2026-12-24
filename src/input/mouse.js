// Two ways to steer with one feel. Locked: movement pushes a virtual stick. A light push eases back to the centre by itself;
// a push to the end commits, and the turn then holds until the hand moves back.
// Not locked (refused, lost, sandboxed page): the pointer's place on the screen is the stick, with a dead zone.
import { Action, TICK, clamp1, curve, ease } from './shape.js';
const THROW = 250;             // pixels of movement from centre to full stick at sensitivity 1
const UNDO = 1.7, NOTCH = 0.12; // moving back against the stick counts for more, and the centre catches it: letting off levels the wings
const SLACK = 0.02;            // that starts after this much way back, so a trembling hand does not eat a held turn
const SOFT = 0.85;             // slope of the response at the centre; the flight model adds its own fine middle
const COMMIT = 0.85, LEAVE = 0.28, HOLD = 12; // a push this deep holds, until it is brought back below LEAVE or the hand rests for HOLD seconds
const RECENTRE = ease(0.8), YIELD = ease(0.16); // the second is used on an axis that a key is steering
const REACH = 0.38, DEAD = 0.07; // unlocked: full stick at this share of the smaller screen side; dead zone as a share of that
const MAX_EVENT = 400;         // some browsers report one huge jump as the lock begins
const ESCAPED = 1300, WAIT = 700, LONGEST = 30000; // ms: Chrome refuses the lock for 1.25 s after Escape; pauses between two requests after a refusal

export class Mouse {
  constructor(input, view) {
    this.input = input; this.view = view; this.boost = new Action(); this.tether = new Action();
    this.locked = false; this.pending = false; this.refused = 0; this.retryAt = 0; this.askedAt = 0; this.lostAt = -1e9; this.later = 0; this.again = false; this.releasing = false; this.touching = false;
    this.px = this.py = NaN; this.ax = this.ay = 0; this.x = this.y = 0; this.fresh = false; this.away = 0; this.outside = false; this.keyed = 0; this.travel = 0;
    this.stick = [0, 0]; this.notch = [0, 0]; this.back = [0, 0]; this.still = [0, 0]; this.depth = [0, 0]; this.held = [false, false]; this.raw = [0, 0];
    this.shown = { on: false, locked: false, cx: 0, cy: 0, px: 0, py: 0, reach: 1, dead: 0, held: false };
    const on = (t, n, f, o) => t.addEventListener(n, f, o);
    on(window, 'pointermove', e => this.onMove(e), true); on(window, 'pointerdown', e => this.onButton(e), true); on(window, 'pointerup', e => this.onButton(e), true); on(window, 'pointercancel', e => this.onButton(e), true);
    on(document.documentElement, 'pointerleave', e => { if (e.pointerType === 'touch') return; this.outside = true; this.away = 0; }); on(document.documentElement, 'pointerenter', e => { this.outside = false; if (!this.locked && e.pointerType !== 'touch' && this.away > 1.2) { this.px = e.clientX; this.py = e.clientY; this.anchor(); } this.away = 0; });
    // Ask for the lock on the press, so it is there while the button is still held. The click covers pages that swallow the press.
    on(window, 'mousedown', e => { if (e.button > 0 && this.input.onView(e)) e.preventDefault(); this.ask(e); }); on(window, 'click', e => this.ask(e));
    on(window, 'mouseup', e => { if (e.button > 2 && this.input.live) e.preventDefault(); }); // the side buttons would leave the page
    on(window, 'auxclick', e => { if (this.input.onView(e)) e.preventDefault(); });
    on(document, 'pointerlockchange', () => this.onLock()); on(document, 'pointerlockerror', () => this.onRefused());
    on(document, 'fullscreenchange', () => { if (this.retryAt < Infinity) this.retryAt = 0; }); // a page may say yes now
  }
  ask(e) { if (e.button === 0 && !this.touching && this.input.live && this.input.onView(e)) this.request(false); }
  // For the interface: call it from the click that starts or resumes, after game.start() or game.pause(false). It always tries,
  // whatever was refused before. True means the lock is held or on its way; false means the pointer's place steers.
  capture() { return this.request(true); }
  request(wanted) {
    const now = performance.now(); if (this.locked) return true;
    if (!this.input.live || !this.view.requestPointerLock) return false;
    if (this.pending && now < this.askedAt + 1500) return true;
    if (!wanted && now < this.retryAt) return false;
    if (now < this.lostAt + ESCAPED) { clearTimeout(this.later); this.later = setTimeout(() => this.request(true), this.lostAt + ESCAPED - now); return true; } // too soon after Escape: the same click still counts then
    this.pending = true; this.askedAt = now;
    try { this.view.requestPointerLock()?.catch(e => this.onRefused(e)); } catch (e) { this.onRefused(e); }
    return true;
  }
  // Clicks in flight ask again after a growing pause. A sandboxed page logs an error each time, so there only capture() asks.
  onRefused(e) { if (!this.pending) return; this.pending = false; this.retryAt = /sandbox/i.test(e?.message) ? Infinity : performance.now() + Math.min(WAIT * 2 ** this.refused, LONGEST); this.refused++; }
  onLock() {
    const was = this.locked; this.locked = document.pointerLockElement === this.view; this.pending = false;
    if (this.locked) {
      this.refused = this.retryAt = 0; this.fresh = true; this.centre(); if (!this.input.live) { this.free(); return; }
      for (let i = 0; i < 2; i++) { this.stick[i] = this.depth[i] = this.raw[i]; this.held[i] = Math.abs(this.raw[i]) > LEAVE; } // a turn already begun with the pointer goes on
    } else if (was) {
      this.anchor(); if (this.releasing) { this.releasing = false; return; }
      // Lost without our asking means Escape or another window. Chrome keeps that Escape to itself, so this is the pause key.
      const g = this.input.ctx.game; this.lostAt = performance.now(); if (!g?.started || g.paused) return;
      this.again = true; const e = new Event('lockloss', { cancelable: true });
      if (this.input.ctx.events.dispatchEvent(e)) g.pause(true);
    }
  }
  // Back in play after a pause that took the lock away. Browsers allow this without a click when we let go ourselves.
  resume() { if (this.again) { this.again = false; this.request(true); } }
  free() { clearTimeout(this.later); if (this.locked) { this.releasing = this.again = true; document.exitPointerLock(); } }

  onButton(e) {
    this.touching = e.pointerType === 'touch'; if (this.touching) return;
    const onView = this.locked || this.input.onView(e);
    if (e.type === 'pointerdown' && onView) { window.focus(); this.see(e); }
    this.buttons(e, onView);
  }
  // The buttons field is the truth, so a release that happened outside the window is caught by the next movement.
  buttons(e, mayPress) {
    const b = e.type === 'pointercancel' ? 0 : e.buttons, live = this.input.live;
    if (!(b & 1)) this.boost.set('left', false); else if (mayPress) this.boost.set('left', true, live);
    if (!(b & 2)) this.tether.set('right', false); else if (mayPress) this.tether.set('right', true, live);
  }
  see(e) { const first = !(this.px === this.px); this.px = e.clientX; this.py = e.clientY; if (first || !this.input.live) this.anchor(); }
  onMove(e) {
    if (e.pointerType === 'touch') return;
    this.buttons(e, e.button >= 0 && (this.locked || this.input.onView(e))); this.input.keyboard.heal(e);
    if (this.locked) {
      let dx = e.movementX || 0, dy = e.movementY || 0; const jump = Math.abs(dx) + Math.abs(dy);
      if (jump === 0 || !this.input.live) return;
      if (jump > MAX_EVENT || (this.fresh && jump > 150)) { this.fresh = false; return; }
      this.fresh = false; const g = this.input.sensitivity / THROW; dx *= g; dy *= -g;
      this.push(0, dx); this.push(1, dy); this.travel += jump;
    } else {
      const ox = this.px, oy = this.py; this.outside = false; this.see(e); if (!this.input.live || !(ox === ox)) return;
      const d = Math.hypot(this.px - ox, this.py - oy); if (d === 0) return;
      this.ax = drift(this.ax, innerWidth / 2, this.px - ox); this.ay = drift(this.ay, innerHeight / 2, this.py - oy); this.keyed = 0; this.travel += d;
    }
    if (this.travel > 12) this.input.use('mouse'); // a nudged table is not a change of device
  }
  // Moves the virtual stick on one axis. Works out the same however the movement is cut into events.
  push(i, d) {
    if (!d) return; const st = this.stick, n = this.notch, s = Math.sign(d); let a = Math.abs(st[i]), left = Math.abs(d);
    this.still[i] = Math.max(0, this.still[i] - left * 20); // a resting hand trembles by a pixel; that must not hold a light push
    if (st[i] * d < 0) {
      const plain = Math.min(left, a, Math.max(0, SLACK - this.back[i])); this.back[i] += left; a -= plain; left -= plain;
      const quick = Math.min(a, left * UNDO); a -= quick; left -= quick / UNDO; st[i] = -s * a; if (a > 0) { this.measure(i); return; }
      st[i] = 0; this.back[i] = 0; this.held[i] = false; n[i] = s * NOTCH;
    } else this.back[i] = Math.max(0, this.back[i] - left);
    if (n[i] * d < 0) n[i] = 0; else if (n[i]) { const caught = Math.min(left, Math.abs(n[i])); left -= caught; n[i] -= s * caught; }
    st[i] = clamp1(st[i] + s * left); this.measure(i);
  }
  measure(i) { const a = this.depth[i] = Math.abs(this.stick[i]); if (a >= COMMIT) this.held[i] = true; else if (a < LEAVE) this.held[i] = false; } // how deep the last push went
  // Whatever place the pointer is in now counts as the centre, so taking over from a click, a key or a lost lock never throws
  // the glider to one side. Moving the pointer then walks that centre back to the middle of the screen.
  anchor() { this.ax = this.px === this.px ? this.px : innerWidth / 2; this.ay = this.py === this.py ? this.py : innerHeight / 2; this.keyed = 0; }

  tick() {
    this.boost.tick(); this.tether.tick(); if (this.travel > 0) this.travel -= 20 * TICK; const key = this.input.keyboard.dir;
    const st = this.stick;
    for (let i = 0; i < 2; i++) { // each axis by itself, so a long turn does not also keep a stray bit of climb
      const hold = this.held[i] ? HOLD : 0.22 + 0.6 * this.depth[i]; this.still[i] = Math.min(this.still[i] + TICK, hold + 0.5);
      const late = this.still[i] - hold; if (late > 0) this.notch[i] = 0;
      st[i] = settle(st[i], key[i] ? YIELD : late > 0 ? RECENTRE * Math.min(1, late / 0.5) : 0); if (key[i]) this.held[i] = false;
    }
    const lx = curve(st[0], SOFT), ly = curve(st[1], SOFT);
    if (this.locked) { this.x = lx; this.y = ly; return; }
    // A key held while the pointer rests hands over to the keys. A pointer that left the window lets go after a moment.
    if (key[0] || key[1]) { if ((this.keyed += TICK) > 0.3) this.anchor(); }
    if (this.outside && (this.away += TICK) > 1.2) this.anchor();
    let x = 0, y = 0; this.raw[0] = this.raw[1] = 0;
    if (this.px === this.px) {
      const r = REACH * Math.min(innerWidth, innerHeight) / this.input.sensitivity; x = (this.px - this.ax) / r; y = (this.ay - this.py) / r;
      const m = Math.hypot(x, y), k = m <= DEAD ? 0 : (m - DEAD) / (1 - DEAD) / m; this.raw[0] = clamp1(x * k); this.raw[1] = clamp1(y * k); x = curve(x * k, SOFT); y = curve(y * k, SOFT);
    }
    this.x = clamp1(x + lx); this.y = clamp1(y + ly); // a stick left over from a lost lock fades out
  }
  // What the interface may draw: a ring at (cx, cy) and a dot at (px, py), in CSS pixels, y down. One object, refreshed when read.
  get guide() {
    const g = this.shown, st = this.stick; g.locked = this.locked; g.on = this.input.live && this.input.device === 'mouse' && (this.locked || (this.px === this.px && !this.outside));
    g.reach = REACH * Math.min(innerWidth, innerHeight) / (this.locked ? 1 : this.input.sensitivity); g.dead = this.locked ? 0 : g.reach * DEAD; g.held = this.locked && (this.held[0] || this.held[1]);
    if (this.locked) { g.cx = innerWidth / 2; g.cy = innerHeight / 2; g.px = g.cx + st[0] * g.reach; g.py = g.cy - st[1] * g.reach; }
    else { g.cx = this.ax; g.cy = this.ay; g.px = this.px === this.px ? this.px : this.ax; g.py = this.py === this.py ? this.py : this.ay; }
    return g;
  }
  centre() { for (const a of [this.stick, this.notch, this.back, this.still, this.depth]) a[0] = a[1] = 0; this.held[0] = this.held[1] = false; }
  reset() { this.centre(); this.x = this.y = this.raw[0] = this.raw[1] = 0; this.anchor(); }
  mask() { this.boost.mask(); this.tether.mask(); this.reset(); }
  release() { this.boost.release(); this.tether.release(); this.centre(); this.anchor(); }
}
// Never faster than the hand, and slower when both go the same way, so the glider always turns the way the hand moved.
const drift = (from, to, moved) => { const gap = to - from, most = Math.abs(moved) * (gap * moved > 0 ? 0.6 : 1); return from + Math.max(-most, Math.min(most, gap)); };
const settle = (v, k) => { if (!k || !v) return v; v -= v * k; const c = 0.05 * TICK; return Math.abs(v) <= c ? 0 : v - Math.sign(v) * c; };
