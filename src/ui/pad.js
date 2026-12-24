// Menus by gamepad: A or Start begins, Start pauses, Start or B goes back, stick or d-pad moves through the panel, A presses.
// Flying by pad belongs to src/input. A acts when it is let go, so the press that starts a flight never also boosts.
import { LatestPad } from '../input/latest.js';
const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15, FIRST = 380, NEXT = 130; // milliseconds until a held direction repeats
export class PadMenu {
  constructor(ui) {
    this.ui = ui; this.was = new Uint8Array(16); this.now = new Uint8Array(16); this.ready = false; this.dir = 0; this.again = 0; this.any = false; this.latest = new LatestPad(p => p.mapping === 'standard');
    addEventListener('gamepadconnected', () => { this.any = true; ui.padFound(true); });
    addEventListener('gamepaddisconnected', e => { const mine = this.latest.lost(e); this.any = this.find() !== null; if (mine || !this.any) ui.padFound(this.any, true); });
  }
  find() { return this.latest.find(); }
  // After a change of screen, a button that is still down has to be let go before it counts.
  clear() { this.ready = false; this.dir = 0; }
  poll(flying) {
    if (!this.any) return; const p = this.find(); if (!p) return;
    const { was, now } = this; let held = 0; for (let i = 0; i < 16; i++) { was[i] = now[i]; const b = p.buttons[i]; now[i] = b && b.pressed ? 1 : 0; }
    if (!this.ready) { this.ready = true; was.set(now); this.armed = false; return; }
    if (now[START] && !was[START]) return this.ui.padStart();
    if (flying) return;
    if (now[B] && !was[B]) return this.ui.padBack();
    if (now[A] && !was[A]) this.armed = true; else if (!now[A] && was[A] && this.armed) { this.armed = false; return this.press(); }
    const x = p.axes[0] || 0, y = p.axes[1] || 0, side = Math.abs(x) > Math.abs(y);
    if (now[UP] || (!side && y < -0.6)) held = UP; else if (now[DOWN] || (!side && y > 0.6)) held = DOWN; else if (now[LEFT] || (side && x < -0.6)) held = LEFT; else if (now[RIGHT] || (side && x > 0.6)) held = RIGHT;
    const t = performance.now(); if (!held) this.dir = 0; else if (held !== this.dir) { this.dir = held; this.again = t + FIRST; this.move(held); } else if (t > this.again) { this.again = t + NEXT; this.move(held); }
  }
  stops() { return [...this.ui.menuRoot().querySelectorAll('button,input')].filter(e => e.getClientRects().length && !(e.type === 'radio' && !e.checked)); }
  press() { const all = this.stops(), at = document.activeElement; (all.includes(at) ? at : all.find(e => e.classList.contains('plate')) || all[0])?.click(); }
  move(d) {
    const at = document.activeElement, step = d === UP || d === LEFT ? -1 : 1;
    if (d === LEFT || d === RIGHT) {
      if (at.type === 'range') { step > 0 ? at.stepUp() : at.stepDown(); at.dispatchEvent(new Event('input')); return; }
      if (at.type === 'radio') { const g = [...document.getElementsByName(at.name)], n = g[g.indexOf(at) + step]; if (n) { n.focus({ focusVisible: true }); n.click(); } return; }
      if (at.type === 'checkbox') { if (at.checked !== step > 0) at.click(); return; }
    }
    const all = this.stops(), i = all.indexOf(at), to = all[i < 0 ? 0 : Math.min(Math.max(i + step, 0), all.length - 1)]; to?.focus({ focusVisible: true }); to?.scrollIntoView({ block: 'nearest' });
  }
}
