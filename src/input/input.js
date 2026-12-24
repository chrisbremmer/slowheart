// BASELINE input. state.x: +1 right, state.y: +1 climb, both -1..1. Works without pointer lock.
export class Input {
  constructor(ctx) { this.state = { x: 0, y: 0, boost: false, tether: false }; this.keys = new Set();
    addEventListener('keydown', e => { this.keys.add(e.code); if (/Arrow|Space/.test(e.code)) e.preventDefault(); }); addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear()); }
  reset() {}
  step(dt) { const k = this.keys, h = (...c) => c.some(x => k.has(x)) ? 1 : 0, s = this.state; s.x = h('KeyD', 'ArrowRight') - h('KeyA', 'ArrowLeft'); s.y = h('KeyS', 'ArrowDown') - h('KeyW', 'ArrowUp'); s.boost = !!h('ShiftLeft', 'Space'); }
}
