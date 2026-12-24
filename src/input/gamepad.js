// Standard-layout pads. Left stick or d-pad steers, A or right trigger boosts, X or left trigger is the tether.
// Browsers show a pad only after one of its buttons is pressed; until then nothing is polled.
import { Action, curve, deadZone } from './shape.js';
const INNER = 0.13, OUTER = 0.94, down = (p, i, at = 0.5) => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > at); };
export class Gamepad {
  constructor(input) {
    this.input = input; this.boost = new Action(); this.tether = new Action(); this.x = this.y = 0; this.count = 0; this.wait = 0;
    addEventListener('gamepadconnected', () => { this.count++; }); addEventListener('gamepaddisconnected', () => { this.count = Math.max(0, this.count - 1); this.release(); });
  }
  poll(dt) {
    if (!this.count || (this.wait -= dt) > 0) return; this.wait = 0.011; // about once a frame
    let p = null; for (const q of navigator.getGamepads()) if (q && q.connected && q.axes.length >= 2 && (!p || (q.mapping === 'standard' && p.mapping !== 'standard'))) p = q;
    if (!p) { this.release(); return; }
    const ax = p.axes[0], ay = -p.axes[1], k = deadZone(ax, ay, INNER, OUTER), std = p.mapping === 'standard';
    let x = curve(ax * k, 0.5), y = curve(ay * k, 0.5);
    if (std) { x = x || down(p, 15) - down(p, 14); y = y || down(p, 12) - down(p, 13); }
    this.x = x; this.y = y; this.boost.set('a', down(p, 0), true); this.boost.set('rt', std && down(p, 7, 0.25), true); this.tether.set('x', down(p, 2), true); this.tether.set('lt', std && down(p, 6, 0.25), true);
    if (x || y || this.boost.on) this.input.device = 'pad';
  }
  tick() { this.boost.tick(); this.tether.tick(); }
  reset() { this.x = this.y = 0; }
  // Polling stops while paused, so a button held into the pause must be pressed again.
  mask() { this.boost.mask(); this.tether.mask(); this.reset(); }
  release() { this.reset(); this.boost.release(); this.tether.release(); }
}
