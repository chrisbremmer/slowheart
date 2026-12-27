// Keys by physical position, so WASD also works on AZERTY. A key ramps the stick: a tap nudges, a hold commits.
import { Action, TICK, ease } from './shape.js';
const STEER = { KeyD: [0, 1], ArrowRight: [0, 1], KeyA: [0, -1], ArrowLeft: [0, -1], KeyW: [1, 1], ArrowUp: [1, 1], KeyS: [1, -1], ArrowDown: [1, -1] };
const BOOST = new Set(['ShiftLeft', 'ShiftRight', 'Space']), TETHER = new Set(['KeyE']);
const PRESS = ease(0.04), REVERSE = ease(0.035), LET_GO = ease(0.045);
const TEXT = /^(text|search|email|url|tel|password|number|date|time|month|week|datetime-local)$/;

export class Keyboard {
  constructor(input) {
    this.input = input; this.boost = new Action(); this.tether = new Action(); this.steer = new Map(); this.order = 0; this.dir = [0, 0]; this.x = 0; this.y = 0;
    addEventListener('keydown', e => this.onDown(e), true); addEventListener('keyup', e => this.onUp(e), true);
  }
  // Text fields always keep their keys. Buttons, sliders and lists keep them only while a menu is up.
  typing(e) {
    const t = e.composedPath()[0]; if (e.isComposing || !t || !t.closest) return e.isComposing;
    if (t.isContentEditable || t.closest('textarea') || (t.tagName === 'INPUT' && TEXT.test(t.type))) return true;
    return !this.input.live && !!t.closest('input,select,button,a,summary,[tabindex]');
  }
  onDown(e) {
    const c = e.code, ours = c in STEER || BOOST.has(c) || TETHER.has(c);
    // The Escape that took the pointer lock away has already paused the game. Where the browser also sends the key, it must not
    // resume it, and neither may the repeats of a held one.
    if (c === 'Escape' && (e.repeat || performance.now() < this.input.mouse.lostAt + 400)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    this.heal(e); if (!ours || this.typing(e)) return;
    if (e.ctrlKey || e.metaKey) return; // a browser shortcut
    const live = this.input.live; if (live || /Arrow|Space/.test(c)) e.preventDefault(); // no scrolling, no clicking a button that kept the focus
    if (c in STEER) { if (!this.steer.has(c)) this.steer.set(c, ++this.order); this.aim(); }
    else (TETHER.has(c) ? this.tether : this.boost).set(c, true, live && !e.repeat); // a repeat we never saw begin is the key that pressed Start
    if (live) this.input.use('keys');
  }
  onUp(e) {
    const c = e.code; this.heal(e);
    if (this.steer.delete(c)) this.aim(); this.boost.set(c, false); this.tether.set(c, false);
    if (this.input.live && c === 'Space' && !this.typing(e)) e.preventDefault();
    if (/^(Meta|OS)/.test(c)) this.release(); // macOS never reports keys let go while Command is down
  }
  // Windows reports only one of two Shift keys let go together; the modifier flag tells the truth.
  heal(e) { if (e.isTrusted && !e.shiftKey && !/^Shift/.test(e.code || '')) { this.boost.set('ShiftLeft', false); this.boost.set('ShiftRight', false); } }
  aim() { const newest = [0, 0]; this.dir[0] = this.dir[1] = 0; for (const [c, n] of this.steer) { const [axis, d] = STEER[c]; if (n > newest[axis]) { newest[axis] = n; this.dir[axis] = d; } } } // opposite keys: the newest wins
  tick() { this.boost.tick(); this.tether.tick(); this.x = ramp(this.x, this.dir[0]); this.y = ramp(this.y, this.dir[1]); }
  reset() { this.x = this.y = 0; }
  mask() { this.boost.mask(); this.tether.mask(); this.reset(); }
  release() { this.steer.clear(); this.aim(); this.boost.release(); this.tether.release(); }
}
const ramp = (v, to) => {
  if (to) return v + (to - v) * (v * to < 0 ? REVERSE : PRESS);
  v -= v * LET_GO; const c = 0.4 * TICK; return Math.abs(v) <= c ? 0 : v - Math.sign(v) * c; // reaches the centre, not just near it
};
