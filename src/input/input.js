// The player's hands. Every device feeds one state: x +1 right, y +1 climb, boost, tether. Up climbs on every device
// unless ctx.settings.invertY is set; ctx.settings.sensitivity scales mouse and touch (1 is normal). Both are read live.
import { TICK, clamp1, ease } from './shape.js';
import { Keyboard } from './keyboard.js';
import { Mouse } from './mouse.js';
import { Gamepad } from './gamepad.js';
import { Touch } from './touch.js';
const SMOOTH = ease(0.022); // applied twice, so the stick has no corners; about 45 ms in all

export class Input {
  constructor(ctx) {
    this.ctx = ctx; this.state = { x: 0, y: 0, boost: false, tether: false }; this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'; // the last one used, for on-screen hints
    this.view = ctx.renderer.domElement; this.keyboard = new Keyboard(this); this.mouse = new Mouse(this, this.view); this.gamepad = new Gamepad(this); this.touch = new Touch(this, this.view);
    this.devices = [this.keyboard, this.mouse, this.gamepad, this.touch]; this.axis = { x: smoother(), y: smoother() }; this.acc = 0;
    const letGo = () => this.release();
    addEventListener('blur', letGo); addEventListener('pagehide', letGo); document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
    addEventListener('contextmenu', e => { if (this.onView(e)) e.preventDefault(); }); addEventListener('dragstart', e => { if (this.onView(e)) e.preventDefault(); });
    addEventListener('wheel', e => { if (this.onView(e)) e.preventDefault(); }, { passive: false });
    ctx.events.addEventListener('pause', () => { for (const d of this.devices) d.mask(); this.settle(); if (ctx.game.paused) this.mouse.free(); else this.mouse.resume(); this.gamepad.watch(); this.cursor(); });
    for (const n of ['start', 'restart']) ctx.events.addEventListener(n, () => { for (const d of this.devices) d.mask(); this.gamepad.watch(); this.cursor(); });
  }
  // The player has the controls: not on the title screen, not paused, not flown by the autopilot.
  get live() { const g = this.ctx.game; return !!g && g.started && !g.paused && !this.ctx.autoplay; }
  get sensitivity() { const s = +this.ctx.settings?.sensitivity; return s > 0 ? Math.min(Math.max(s, 0.1), 5) : 1; }
  // On the picture itself, or on a part of the interface that is only looked at.
  onView(e) { const t = e.composedPath()[0]; return t === this.view || !t?.closest || !t.closest('button,a,input,select,textarea,label,summary,dialog,[role=button],[role=dialog],[contenteditable]'); }
  capture() { return this.mouse.capture(); }
  use(name) { if (this.device !== name) this.device = name; this.mouse.travel = 0; }
  // Start, pause and resume from a device that has no click. The interface may listen for 'command' on ctx.events, read
  // event.action ('start', 'pause', 'resume'), and call preventDefault() to do it in its own way.
  command(action) {
    const g = this.ctx.game, boot = window.shBoot; if (!g || (boot && (!boot.ready || boot.failed)) || action !== (!g.started ? 'start' : g.paused ? 'resume' : 'pause')) return;
    const e = new Event('command', { cancelable: true }); e.action = action; if (!this.ctx.events.dispatchEvent(e)) return;
    if (action === 'start') g.start(); else g.pause(action === 'pause');
  }
  cursor() { this.view.style.cursor = this.live ? 'none' : ''; }
  release() { for (const d of this.devices) d.release(); }
  settle() { this.axis.x.zero(); this.axis.y.zero(); this.acc = 0; const s = this.state; s.x = s.y = 0; s.boost = s.tether = false; }
  reset() { for (const d of this.devices) d.reset(); this.settle(); }

  step(dt) {
    const s = this.state, { keyboard: k, mouse: m, gamepad: p, touch: t } = this;
    if (!this.live) { s.tether = false; if (!this.ctx.autoplay) { s.x = s.y = 0; s.boost = false; } return; } // the autopilot writes the rest itself
    p.poll(dt); const up = this.ctx.settings?.invertY ? -1 : 1;
    for (this.acc += dt; this.acc > TICK - 1e-9; this.acc -= TICK) {
      k.tick(); m.tick(); p.tick(); t.tick();
      this.axis.x.tick(clamp1(k.x + m.x + p.x + t.x)); this.axis.y.tick(clamp1(k.y + m.y + p.y + t.y) * up);
    }
    const f = Math.max(0, this.acc / TICK); s.x = this.axis.x.at(f); s.y = this.axis.y.at(f);
    s.boost = k.boost.on || m.boost.on || p.boost.on || t.boost.on; s.tether = k.tether.on || m.tether.on || p.tether.on || t.tether.on;
  }
}
const smoother = () => ({
  a: 0, v: 0, old: 0, zero() { this.a = this.v = this.old = 0; },
  tick(to) { this.old = this.v; this.a += (to - this.a) * SMOOTH; this.v += (this.a - this.v) * SMOOTH; if (to === 0 && Math.abs(this.a) + Math.abs(this.v) < 2e-4) this.a = this.v = 0; },
  at(f) { return clamp1(this.old + (this.v - this.old) * f); },
});
