// Two ways to steer with one feel. Locked: movement pushes a virtual stick that eases back to the centre.
// Not locked (refused, lost, sandboxed page): the pointer's place on the screen is the stick, with a dead zone.
import { Action, TICK, clamp1, curve, ease } from './shape.js';
const THROW = 270;             // pixels of movement from centre to full stick at sensitivity 1
const UNDO = 1.7, NOTCH = 0.12; // moving back against the stick counts for more, and the centre catches it: letting off levels the wings
const SOFT = 0.48;             // slope of the response at the centre
const RECENTRE = ease(0.8), YIELD = ease(0.16); // the second is used on an axis that a key is steering
const REACH = 0.38, DEAD = 0.07; // unlocked: full stick at this share of the smaller screen side; dead zone as a share of that
const MAX_EVENT = 400;         // some browsers report one huge jump as the lock begins

export class Mouse {
  constructor(input, view) {
    this.input = input; this.view = view; this.boost = new Action(); this.tether = new Action();
    this.locked = false; this.pending = false; this.refused = 0; this.retryAt = 0; this.lostAt = 0; this.releasing = false; this.touching = false;
    this.px = this.py = NaN; this.ax = this.ay = 0; this.x = this.y = 0; this.fresh = false; this.away = 0; this.outside = false; this.keyed = 0; this.stick = [0, 0]; this.notch = [0, 0]; this.still = 0; this.depth = 0;
    const on = (t, n, f, o) => t.addEventListener(n, f, o);
    on(window, 'pointermove', e => this.onMove(e), true); on(window, 'pointerdown', e => this.onButton(e), true); on(window, 'pointerup', e => this.onButton(e), true); on(window, 'pointercancel', e => this.onButton(e), true);
    on(document.documentElement, 'pointerleave', e => { if (e.pointerType === 'touch') return; this.outside = true; this.away = 0; }); on(document.documentElement, 'pointerenter', e => { this.outside = false; if (!this.locked && e.pointerType !== 'touch' && this.away > 1.2) { this.px = e.clientX; this.py = e.clientY; this.anchor(); } this.away = 0; });
    // Ask for the lock on the press, so it is there while the button is still held. The click covers pages that swallow the press.
    on(window, 'mousedown', e => { if (e.button > 0 && this.input.onView(e)) e.preventDefault(); this.ask(e); }); on(window, 'click', e => this.ask(e));
    on(window, 'mouseup', e => { if (e.button > 2 && this.input.live) e.preventDefault(); }); // the side buttons would leave the page
    on(window, 'auxclick', e => { if (this.input.onView(e)) e.preventDefault(); });
    on(document, 'pointerlockchange', () => this.onLock()); on(document, 'pointerlockerror', () => this.onRefused());
  }
  ask(e) { if (e.button === 0 && !this.touching && this.input.live && this.input.onView(e)) this.capture(); }
  // Must run inside a click. Also for the interface: a Start or Resume button may call ctx.input.capture().
  capture() {
    const g = this.input.ctx.game;
    if (!g?.started || g.paused || this.locked || this.pending || this.refused >= 3 || performance.now() < this.retryAt || !this.view.requestPointerLock) return;
    this.pending = true;
    try { this.view.requestPointerLock()?.catch(() => this.onRefused()); } catch { this.onRefused(); }
  }
  // Chrome refuses for a second or so after Escape; that is not a lasting no. A page that may never lock is asked three times.
  onRefused() { if (!this.pending) return; this.pending = false; const now = performance.now(); if (now > this.lostAt + 2500 || !this.lostAt) this.refused++; this.retryAt = now + 700; }
  onLock() {
    const was = this.locked; this.locked = document.pointerLockElement === this.view; this.pending = false;
    if (this.locked) { this.refused = 0; this.fresh = true; this.centre(); if (!this.input.live) this.free(); }
    else if (was) {
      this.lostAt = performance.now(); this.anchor();
      // Lost without our asking means Escape or another window. Play goes on; the interface may choose to pause.
      if (!this.releasing && this.input.live) this.input.ctx.events.dispatchEvent(new Event('lockloss'));
      this.releasing = false;
    }
  }
  free() { if (this.locked) { this.releasing = true; document.exitPointerLock(); } }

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
      this.push(0, dx); this.push(1, dy); this.still = Math.max(0, this.still - jump * 0.08); // a resting hand trembles by a pixel; that must not hold the turn
    } else {
      const ox = this.px, oy = this.py; this.outside = false; this.see(e); if (!this.input.live || !(ox === ox)) return;
      const d = Math.hypot(this.px - ox, this.py - oy); if (d === 0) return;
      this.ax = drift(this.ax, innerWidth / 2, this.px - ox); this.ay = drift(this.ay, innerHeight / 2, this.py - oy); this.keyed = 0;
    }
    this.input.device = 'mouse';
  }
  // Moves the virtual stick on one axis. Works out the same however the movement is cut into events.
  push(i, d) {
    const st = this.stick, n = this.notch; if (!d) return; let v = st[i];
    if (d * v < 0) { const need = Math.abs(v) / UNDO, left = Math.abs(d) - need; if (left < 0) { st[i] = v + d * UNDO; this.measure(); return; } v = 0; d = Math.sign(d) * left; n[i] = Math.sign(d) * NOTCH; }
    if (n[i]) { if (d * n[i] < 0) n[i] = 0; else { const left = Math.abs(d) - Math.abs(n[i]); if (left < 0) { n[i] = -Math.sign(d) * left; d = 0; } else { d = Math.sign(d) * left; n[i] = 0; } } }
    st[i] = clamp1(v + d); this.measure();
  }
  measure() { this.depth = Math.max(Math.abs(this.stick[0]), Math.abs(this.stick[1])); } // how deep the last push went
  // Whatever place the pointer is in now counts as the centre, so taking over from a click, a key or a lost lock never throws
  // the glider to one side. Moving the pointer then walks that centre back to the middle of the screen.
  anchor() { this.ax = this.px === this.px ? this.px : innerWidth / 2; this.ay = this.py === this.py ? this.py : innerHeight / 2; this.keyed = 0; }

  tick() {
    this.boost.tick(); this.tether.tick(); const key = this.input.keyboard.dir;
    // The virtual stick holds a deep push longer than a light one before it eases home.
    this.still = Math.min(this.still + TICK, 1.6);
    const st = this.stick, late = this.still - 0.22 - 0.6 * this.depth, home = late > 0 ? RECENTRE * Math.min(1, late / 0.5) : 0;
    if (late > 0) this.notch[0] = this.notch[1] = 0;
    st[0] = settle(st[0], key[0] ? YIELD : home); st[1] = settle(st[1], key[1] ? YIELD : home);
    const lx = curve(st[0], SOFT), ly = curve(st[1], SOFT);
    if (this.locked) { this.x = lx; this.y = ly; return; }
    // A key held while the pointer rests hands over to the keys. A pointer that left the window lets go after a moment.
    if (key[0] || key[1]) { if ((this.keyed += TICK) > 0.3) this.anchor(); }
    if (this.outside && (this.away += TICK) > 1.2) this.anchor();
    let x = 0, y = 0;
    if (this.px === this.px) {
      const r = REACH * Math.min(innerWidth, innerHeight) / this.input.sensitivity; x = (this.px - this.ax) / r; y = (this.ay - this.py) / r;
      const m = Math.hypot(x, y), k = m <= DEAD ? 0 : (m - DEAD) / (1 - DEAD) / m; x = curve(x * k, SOFT); y = curve(y * k, SOFT);
    }
    this.x = clamp1(x + lx); this.y = clamp1(y + ly); // a stick left over from a lost lock fades out
  }
  centre() { this.stick[0] = this.stick[1] = this.notch[0] = this.notch[1] = 0; this.still = this.depth = 0; }
  reset() { this.centre(); this.x = this.y = 0; this.anchor(); }
  mask() { this.boost.mask(); this.tether.mask(); this.reset(); }
  release() { this.boost.release(); this.tether.release(); this.centre(); this.anchor(); }
}
// Never faster than the hand, and slower when both go the same way, so the glider always turns the way the hand moved.
const drift = (from, to, moved) => { const gap = to - from, most = Math.abs(moved) * (gap * moved > 0 ? 0.6 : 1); return from + Math.max(-most, Math.min(most, gap)); };
const settle = (v, k) => { if (!k || !v) return v; v -= v * k; const c = 0.05 * TICK; return Math.abs(v) <= c ? 0 : v - Math.sign(v) * c; };
