// Left half: a stick appears under the thumb. Right half: hold to boost; a second finger there is the tether.
// The interface can draw the stick from ox, oy (origin), tx, ty (thumb) while active is true.
import { Action, clamp1, curve } from './shape.js';
const RADIUS = 62, DEAD = 0.06;
export class Touch {
  constructor(input, view) {
    this.input = input; this.boost = new Action(); this.tether = new Action(); this.active = false; this.id = -1; this.ox = this.oy = this.tx = this.ty = 0; this.x = this.y = 0; view.style.touchAction = 'none';
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this.onDown(e); }, true); addEventListener('pointermove', e => { if (e.pointerId === this.id && this.active) this.onMove(e); }, true);
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType === 'touch') this.onUp(e); }, true);
  }
  onDown(e) {
    if (!this.input.live || !this.input.onView(e)) return; this.input.device = 'touch';
    if (e.clientX < innerWidth / 2 && !this.active) { this.active = true; this.id = e.pointerId; this.ox = this.tx = e.clientX; this.oy = this.ty = e.clientY; }
    else (this.boost.down.size ? this.tether : this.boost).set(e.pointerId, true, true);
  }
  onMove(e) {
    this.tx = e.clientX; this.ty = e.clientY; const r = RADIUS / this.input.sensitivity; let x = this.tx - this.ox, y = this.ty - this.oy; const m = Math.hypot(x, y);
    if (m > r) { const k = (m - r) / m; this.ox += x * k; this.oy += y * k; x -= x * k; y -= y * k; } // the origin follows, so turning back is felt at once
    const n = Math.min(m, r) / r, k = n <= DEAD ? 0 : (n - DEAD) / (1 - DEAD) / n / r; this.x = curve(clamp1(x * k), 0.55); this.y = curve(clamp1(-y * k), 0.55);
  }
  onUp(e) { if (e.pointerId === this.id) this.drop(); this.boost.set(e.pointerId, false); this.tether.set(e.pointerId, false); }
  drop() { this.active = false; this.id = -1; this.x = this.y = 0; }
  tick() { this.boost.tick(); this.tether.tick(); }
  reset() { this.drop(); }
  mask() { this.boost.mask(); this.tether.mask(); this.drop(); }
  release() { this.boost.release(); this.tether.release(); this.drop(); }
}
