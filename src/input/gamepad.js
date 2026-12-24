// Standard-layout pads. Left stick or d-pad steers, A or right trigger boosts, X or left trigger is the tether.
// Start pauses. On the title A or Start begins; in the pause menu A, B or Start resumes.
// Browsers show a pad only after one of its buttons is pressed; until then nothing is polled.
import { Action, curve, deadZone } from './shape.js';
import { LatestPad } from './latest.js';
const INNER = 0.13, OUTER = 0.94, SOFT = 0.8, A = 0, B = 1, START = 9, down = (p, i, at = 0.5) => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > at); };
export class Gamepad {
  constructor(input) {
    this.input = input; this.boost = new Action(); this.tether = new Action(); this.x = this.y = 0; this.count = 0; this.wait = 0; this.watching = false; this.latest = new LatestPad(p => p.axes.length >= 2);
    this.a = this.b = this.start = false; this.menu = () => this.onMenu(); this.pause = () => input.command('pause');
    addEventListener('gamepadconnected', () => { this.count++; this.watch(); });
    addEventListener('gamepaddisconnected', e => { const mine = this.latest.lost(e); this.count = Math.max(0, this.count - 1); if (this.count && !mine) return; this.release(); if (input.live && input.device === 'pad') this.pause(); }); // an empty battery should not fly into the sea
  }
  find() { const p = this.latest.find(); if (this.latest.pressed) this.input.ctx.events.dispatchEvent(new Event('padpress')); return p; }
  poll(dt) {
    if (!this.count || (this.wait -= dt) > 0) return; this.wait = 0.011; // about once a frame
    const p = this.find(); if (!p) { this.release(); return; }
    const ax = p.axes[0], ay = -p.axes[1], k = deadZone(ax, ay, INNER, OUTER), std = p.mapping === 'standard';
    let x = curve(ax * k, SOFT), y = curve(ay * k, SOFT);
    if (std) { x = x || down(p, 15) - down(p, 14); y = y || down(p, 12) - down(p, 13); }
    this.x = x; this.y = y; this.press(p, true); if (x || y || this.boost.on) this.input.use('pad');
    const was = this.start; this.edges(p); if (this.start && !was) queueMicrotask(this.pause); // after this frame, not in the middle of a step
  }
  press(p, live) { const std = p.mapping === 'standard'; this.boost.set('a', down(p, A), live); this.boost.set('rt', std && down(p, 7, 0.25), live); this.tether.set('x', down(p, 2), live); this.tether.set('lt', std && down(p, 6, 0.25), live); }
  edges(p) { this.a = down(p, A); this.b = down(p, B); this.start = down(p, START); }
  // The simulation stands still in the pause menu, so there the pad is read once per drawn frame instead.
  watch() { if (!this.watching && this.count && !this.input.live) { this.watching = true; requestAnimationFrame(this.menu); } }
  onMenu() {
    this.watching = false; if (!this.count || this.input.live) return; const p = this.find(), { a, b, start } = this;
    if (p) {
      this.press(p, false); this.edges(p); const g = this.input.ctx.game, go = this.start && !start, yes = this.a && !a, back = this.b && !b;
      if (g && document.hasFocus()) { // not while the player is in another program
        if (!g.started) { if (go || yes) { this.input.use('pad'); this.input.command('start'); } }
        else if (g.paused) { if (go || yes || back) { this.input.use('pad'); this.input.command('resume'); } }
        else if (go) this.pause(); // the autopilot is flying
      }
    }
    this.watch();
  }
  tick() { this.boost.tick(); this.tether.tick(); }
  reset() { this.x = this.y = 0; }
  // A button held into the pause, or pressed in the menu, must be let go before it counts again.
  mask() { this.boost.mask(); this.tether.mask(); this.reset(); }
  release() { this.reset(); this.boost.release(); this.tether.release(); }
}
