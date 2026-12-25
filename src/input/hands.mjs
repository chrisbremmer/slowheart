// A pretend page for headless tests: just enough window, document, canvas, gamepad and clock to run the real Input in node.
// Nothing here is a real device or a real browser. Call page() before importing input.js users; one page per process at a time.
export function page({ width = 1600, height = 900, coarse = false } = {}) {
  const make = tag => Object.assign(new EventTarget(), { tagName: tag, style: {}, closest: s => (s.split(',').includes(tag.toLowerCase()) ? {} : null) });
  const win = new EventTarget(), doc = Object.assign(new EventTarget(), { documentElement: make('HTML'), hidden: false, pointerLockElement: null, focused: true, hasFocus() { return this.focused; } });
  const view = make('CANVAS'), P = { now: 0, asks: 0, refuse: null, view, win, doc, pads: [], timers: [], frames: [], native: 0, x: width / 2, y: height / 2, buttons: 0 };
  const fire = (t, type, props = {}, target = view) => { const e = new Event(type, { cancelable: true }); for (const k in props) Object.defineProperty(e, k, { value: props[k] }); Object.defineProperty(e, 'composedPath', { value: () => [target] }); t.dispatchEvent(e); return e; };
  Object.assign(globalThis, { innerWidth: width, innerHeight: height, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win), matchMedia: () => ({ matches: coarse }) });
  const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  def('window', Object.assign(win, { focus() {} })); def('document', doc); def('navigator', { getGamepads: () => P.pads, userActivation: { isActive: true } }); def('performance', { now: () => P.now });
  def('setTimeout', (f, ms = 0) => { const t = { f, at: P.now + ms }; P.timers.push(t); return t; }); def('clearTimeout', t => { P.timers = P.timers.filter(q => q !== t); });
  def('requestAnimationFrame', f => P.frames.push(f)); def('cancelAnimationFrame', () => {});
  // The lock. P.refuse = an error name makes the page say no.
  view.requestPointerLock = () => { P.asks++; if (P.refuse) return Promise.reject(Object.assign(new Error(P.refuseText || 'no'), { name: P.refuse })); doc.pointerLockElement = view; fire(doc, 'pointerlockchange'); return Promise.resolve(); };
  doc.exitPointerLock = () => { if (doc.pointerLockElement) { doc.pointerLockElement = null; fire(doc, 'pointerlockchange'); } };
  const tick = async ms => { P.now += ms; for (const t of P.timers.filter(t => t.at <= P.now)) { P.timers = P.timers.filter(q => q !== t); t.f(); } const f = P.frames; P.frames = []; for (const g of f) g(P.now); await null; await null; await null; };
  const ptr = (type, extra = {}) => fire(win, type, { pointerType: 'mouse', button: -1, buttons: P.buttons, clientX: P.x, clientY: P.y, movementX: 0, movementY: 0, ...extra }, extra.target || view);
  Object.assign(P, {
    fire, tick,
    move(dx, dy = 0) { if (!doc.pointerLockElement) { P.x = Math.max(0, Math.min(width - 1, P.x + dx)); P.y = Math.max(0, Math.min(height - 1, P.y + dy)); } ptr('pointermove', { movementX: dx, movementY: dy }); },
    down(b = 0) { P.buttons |= [1, 4, 2][b]; ptr('pointerdown', { button: b }); fire(win, 'mousedown', { button: b }); },
    up(b = 0) { P.buttons &= ~[1, 4, 2][b]; ptr('pointerup', { button: b }); if (b === 0) fire(win, 'click', { button: b }); },
    async click() { P.down(); await null; await null; P.up(); await null; await null; },
    key(code, on = true, extra = {}) { return fire(win, on ? 'keydown' : 'keyup', { code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, repeat: false, isComposing: false, isTrusted: false, ...extra }); },
    touch(type, id, x, y) { return fire(win, type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, button: 0, buttons: 1 }); },
    // Escape as browsers do it under a lock: the lock goes, and only some of them also send the key.
    escape(sendsKey = false) { doc.pointerLockElement = null; fire(doc, 'pointerlockchange'); return sendsKey ? P.key('Escape') : null; },
    pad() { const p = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; P.pads = [null, p]; fire(win, 'gamepadconnected', { gamepad: p }); p.press = (i, on = true) => { p.buttons[i].pressed = on; p.buttons[i].value = +on; }; return p; },
  });
  return P;
}
// The part of ctx that the hands and the flight need, with the same game flow as main.js.
export function game(P, Input, Flight) {
  const ctx = { renderer: { domElement: P.view }, events: new EventTarget(), autoplay: true, time: 0, settings: { sensitivity: 1, invertY: false }, director: { phase: 'free' } };
  const n = { x: 1, y: 0, z: 0 }, spine = { data: new Float32Array(128 * 16) };
  ctx.env = { cloudHeight: () => 0, cloudDensity: () => 0 }; ctx.creature = { spine, project: () => ({ distance: 9000, s: 0.4, theta: 0, normal: ctx.V(1, 0, 0), velocity: ctx.V(0, 0, -90) }) };
  const say = t => ctx.events.dispatchEvent(new Event(t)), reset = () => { ctx.input.reset(); ctx.flight?.reset(); if (ctx.flight) ctx.flight.pos.y = 300; };
  ctx.game = { started: false, paused: false, pauses: 0, start() { if (this.started) return; this.started = true; ctx.autoplay = false; reset(); say('start'); }, restart() { reset(); this.pause(false); say('restart'); }, pause(on) { if (!this.started) return; if (on) this.pauses++; this.paused = on; say('pause'); } };
  ctx.input = new Input(ctx);
  if (Flight) ctx.flight = new Flight(ctx);
  // Real frames: events first, then the steps, as the browser does it. each(t, frame) moves the hands.
  ctx.fly = async (sec, each, hz = 60) => { const N = Math.round(sec * hz), h = 1 / hz, m = Math.max(1, Math.ceil(h * 120 - 1e-6)); for (let i = 0; i < N; i++) { each?.(i * h, i); await P.tick(1000 * h); if (ctx.game.paused) continue; for (let j = 0; j < m; j++) { ctx.time += h / m; ctx.input.step(h / m); ctx.flight?.step(h / m); } } return ctx.input.state; };
  return ctx;
}
