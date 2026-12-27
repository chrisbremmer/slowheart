// Start-up, the frame loop and the test hooks (window.SH). Parts only talk through ctx.
import * as THREE from 'three';
import { U, steps } from './core/shared.js';
import { MOMENTS, moment } from './core/moments.js';
import { Director } from './core/director.js';
import { Autopilot } from './core/autopilot.js';
import { afterLoss, firstGuess, isChoice, Pace, remember, remember30, rememberLoss, seen30 } from './core/quality.js';
import { Env } from './env/env.js';
import { Creature } from './creature/creature.js';
import { Baker } from './creature/bake.js';
import { makeRustMaps } from './creature/iron/rust.js';
import { Flight } from './flight/flight.js';
import { Input } from './input/input.js';
import { buildGlider } from './glider/glider.js';
import { Fx } from './fx/fx.js';
import { bake as bakeSpray } from './fx/bake.js';
import { Audio } from './audio/audio.js';
import { Ui } from './ui/ui.js';
import { loadSettings } from './ui/settings.js';
import { Rehearsal } from './ui/rehearsal.js';

const params = new URLSearchParams(location.search), TEST = params.has('test');
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = false; renderer.setClearColor(0, 0);
renderer.info.autoReset = false; renderer.debug.checkShaderErrors = TEST; // each check is a question to the graphics card that waits for its answer
// The player's choices come first: every part may read ctx.settings and ctx.quality from its constructor on.
// Quality: ?q= in the address, then the player's own choice, then a measured guess. Tests always get 'high' unless they ask.
const settings = loadSettings(), pace = new Pace(seen30()), pixelRatio = () => TEST ? 1 : Math.max(0.5, Math.min(devicePixelRatio, 1920 / Math.max(innerWidth, 1), Math.sqrt(1920 * 1080 / Math.max(innerWidth * innerHeight, 1)), 1.5)); // about the pixels of a full HD screen at most, whatever the shape of the window
const auto = () => !TEST && !params.get('q') && !isChoice(settings.quality);
const guess = auto() ? firstGuess(renderer.getContext(), innerWidth * innerHeight * pixelRatio() ** 2 || undefined, matchMedia('(pointer: coarse)').matches) : null;
const forced = TEST || !!params.get('q'), quality = guess?.level || params.get('q') || (TEST ? 'high' : afterLoss(settings.quality)); pace.on = auto(); if (guess) { pace.reset(guess.step); renderer.resetState(); }
const ctx = { renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(62, 16 / 9, 1, 40000), U, time: 0, autoplay: params.has('auto'), settings, quality, replaying: false, test: TEST, events: new EventTarget() };
ctx.input = new Input(ctx); ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx);
ctx.env = new Env(ctx); ctx.creature = new Creature(ctx.director.pilot.view); ctx.flight = new Flight(ctx);
ctx.fx = new Fx(ctx);
// Shader programs that are asked for together are linked side by side, off this thread. So this comes first of all: a part may offer early() to ask for
// what its build() bakes with; the small bakes are rehearsed. Before either, the list of all programs the game is known to need. The sound is worked out meanwhile.
const first = new Rehearsal(ctx); await first.recall(quality); ctx.env.early?.(); first.early([r => { const b = new Baker(r); b.hide(8, 8); b.hide(8, 8, [0, 0, 1, 1]); b.tile(0, 8, 1); }, makeRustMaps, bakeSpray]);
ctx.audio = new Audio(ctx); ctx.ui = new Ui(ctx);
const parts = [ctx.input, ctx.autopilot, ctx.director, ctx.creature, ctx.flight, ctx.fx, ctx.audio];
let fixedCam = null;

// ---- size ----
// New buffers cost a few frames, so while the window is being dragged the old picture is only stretched, with the right proportions.
// Loaded in a frame that is not shown yet the window is 0 x 0: a few pixels then, for no buffer may be empty. Being shown is a resize.
let sizeDue = 0, seenRatio = devicePixelRatio;
function resize() {
  sizeDue = 0; seenRatio = devicePixelRatio; const w = Math.max(innerWidth, 64), h = Math.max(innerHeight, 36);
  renderer.setPixelRatio(pixelRatio() * pace.scale); renderer.setSize(w, h, false); ctx.camera.aspect = w / h; ctx.camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(U.uRes.value); ctx.env.resize(U.uRes.value.x, U.uRes.value.y); pace.restart();
}
function onResize() {
  if (TEST) return resize(); if (lost) return;
  ctx.camera.aspect = Math.max(innerWidth, 1) / Math.max(innerHeight, 1); ctx.camera.updateProjectionMatrix(); sizeDue = performance.now() + 160;
  setTimeout(() => { if (!running && sizeDue && performance.now() >= sizeDue - 2) { resize(); if (SH.isReady && !lost) draw(); } }, 165); // paused: nobody else would do it
}
function reset() { ctx.time = 0; for (const p of parts) p.reset(); ctx.env.reset(); }
function simulate(dt) {
  const n = steps(dt), h = dt / n;
  for (let i = 0; i < n; i++) { ctx.time += h; ctx.input.step(h); if (ctx.autoplay) ctx.autopilot.step(h); ctx.director.step(h); ctx.creature.step(h); ctx.flight.step(h); }
  U.uTime.value = ctx.time; U.uDt.value = dt; ctx.creature.update(dt); ctx.env.update(dt);
  ctx.flight.updateCamera(ctx.camera, dt); ctx.glider.update(dt, ctx.flight); ctx.fx.update(dt); if (ctx.replaying) ctx.audio.follow(dt); else if (running) { ctx.audio.update(dt); ctx.ui.update(dt); }
}
function draw() {
  if (fixedCam) { ctx.camera.position.copy(fixedCam.pos); ctx.camera.up.set(0, 1, 0); ctx.camera.lookAt(fixedCam.look); ctx.camera.fov = fixedCam.fov; ctx.camera.updateProjectionMatrix(); }
  ctx.camera.updateMatrixWorld(); U.uCamPos.value.copy(ctx.camera.position); renderer.info.reset(); ctx.env.render(ctx.scene, ctx.camera);
}
// ---- the loop ----
const LONG = 250; // ms. Past this the page was away or the computer stalled: go on from where it stopped instead of catching up
// Safari shows a page inside another page at 20 to 30 pictures a second until it is clicked. That says nothing about the graphics card.
const HELD = self !== top && 'GestureEvent' in window;
const times = []; let running = false, lost = false, last = 0, due = 0;
const EVEN = !TEST && params.get('hz') !== 'free', ticks = []; let tick = 16.7, tickAt = 0, more = 0, late = 0; // ?hz=free draws on every tick of the screen, for comparison
// The screen's tick, from the time stamps of its frames: a low one of the last 90, moved to the nearest usual rate, so that one odd stamp changes nothing.
const RATES = [60, 72, 75, 90, 100, 120, 144, 165, 240], rate = ms => 1000 / RATES.reduce((a, b) => Math.abs(1000 / b - ms) < Math.abs(1000 / a - ms) ? b : a);
function loop(now) {
  if (!running) return; due = requestAnimationFrame(loop); if (last && now <= last) return; // switched off and on within one frame
  // A screen faster than the game can draw (120 Hz and up) gets every second or third of its ticks, always the same ones:
  // drawn as fast as possible, frames came 8 and 17 ms apart by turns, which the eye sees as stutter. The frame's time stamp is the screen's own tick.
  if (tickAt && now - tickAt > 3 && now - tickAt < 60) { ticks.push(now - tickAt); if (ticks.length > 90) ticks.shift(); tick = rate([...ticks].sort((a, b) => a - b)[ticks.length >> 3]); }
  tickAt = now; const every = EVEN ? Math.max(1, Math.floor(16.67 / tick + 0.25)) + more : 1;
  if (every > 1 && last && now - last < (every - 0.5) * tick) return;
  let raw = last ? now - last : 16.7; const gap = !last || raw > LONG; last = now; if (gap) { raw = 16.7; if (times.length) pace.restart(); }
  // A screen of 90 or 144 Hz asks for a frame in 11 or 14 ms. Where the game misses that often, it takes one tick more for good: even and slower beats fast and uneven.
  if (EVEN && every * tick < 15.5 && !gap) { late += ((raw > (every + 0.5) * tick ? 1 : 0) - late) * 0.005; if (late > 0.25) { more++; late = 0; } } // never on a screen of 60 or 120 Hz: there the picture quality gives way instead
  times.push(raw); if (times.length > 240) times.shift();
  if (devicePixelRatio !== seenRatio && !sizeDue) sizeDue = now;
  const calm = ctx.director.phase !== 'breach' && ctx.director.next - ctx.time > 4; if (!(HELD && !ctx.game.started) && pace.frame(raw - Math.max(0, every * tick - 16.7), calm)) paced();
  if (sizeDue && now >= sizeDue) resize();
  simulate(Math.min(raw / 1000, 1 / 20)); draw();
}
const run = on => { on = on && !lost; if (on === running) return; running = on; last = 0; cancelAnimationFrame(due); if (on) { pace.restart(); due = requestAnimationFrame(loop); } };
function paced() { resize(); const next = pace.advice(quality); if (next || pace.done) remember(next); if (pace.done && pace.is30) remember30(); const e = new Event('quality'); e.scale = pace.scale; ctx.events.dispatchEvent(e); }
document.addEventListener('visibilitychange', () => { last = 0; });
// The player's own choice of quality ends the automatic one. The level itself starts with the next page load, the full number of pixels at once.
ctx.events.addEventListener('settings', e => { if (e.key !== 'quality') return; const was = pace.scale; remember(null); pace.on = auto(); pace.reset(); if (pace.scale === was) return; if (running) sizeDue = 1; else { resize(); draw(); } });
// A lost graphics card takes every baked texture with it: stop, let the interface say so and offer a reload.
canvas.addEventListener('webglcontextlost', () => { lost = true; run(false); if (!forced && !document.hidden) rememberLoss(quality); ctx.audio.setPaused(true); document.exitPointerLock?.(); }); // the pointer comes back, or nobody could press the button
const pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
const r1 = x => Math.round(x * 10) / 10;

// The title screen flies itself. start() hands over the controls; it must be called from a click or key so sound may begin.
ctx.game = {
  started: false, paused: false,
  start() { if (this.started || lost) return; this.started = true; ctx.autoplay = params.has('auto'); fixedCam = null; reset(); ctx.audio.start(); ctx.events.dispatchEvent(new Event('start')); },
  restart() { if (!this.started || lost) return; reset(); this.pause(false); ctx.events.dispatchEvent(new Event('restart')); },
  pause(on) { if (!this.started || lost) return; this.paused = on; ctx.audio.setPaused(on); run(!on); ctx.events.dispatchEvent(new Event('pause')); },
};
window.SH = {
  isReady: false, ctx, first, MOMENTS, run, step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { simulate(dt); draw(); } },
  // Jump to a named moment. Critics' cameras freeze the world and let temporal effects settle.
  // Nothing is heard or written while the flight is replayed: ctx.replaying is true.
  goto(name, camOverride) {
    const m = typeof name === 'number' ? { t: name, cam: 'chase' } : moment(name), cam = camOverride || m.cam; fixedCam = null; ctx.autoplay = true; ctx.replaying = true;
    try {
      reset(); const frames = Math.round(m.t * 60), warm = 45; let i = 0;
      if (!TEST) for (; i + 3 <= frames - 2 * warm; i += 3) simulate(1 / 20); // players wait for this: same steps of flight, fewer updates of wake and shadow
      for (; i < frames; i++) { simulate(1 / 60); if (cam === 'chase' && frames - i <= warm) draw(); }
      if (cam !== 'chase') { fixedCam = cam(ctx); ctx.env.reset(); for (let i = 0; i < warm; i++) draw(); }
    } finally { ctx.replaying = false; last = 0; } // reset() has silenced the sound; its next update() comes in where the flight now is
  },
  camera(pos, look, fov = 55) { fixedCam = pos ? { pos: new THREE.Vector3(...pos), look: new THREE.Vector3(...look), fov } : null; ctx.env.reset(); for (let i = 0; i < 45; i++) draw(); },
  advance(sec) { const n = Math.max(1, Math.round(sec * 60)); for (let i = 0; i < n; i++) { simulate(1 / 60); if (!fixedCam || n - i < 30) draw(); } },
  grab() { draw(); return canvas.toDataURL('image/jpeg', 0.93); },
  stats() { const f = ctx.flight; return { t: r1(ctx.time), phase: ctx.director.phase, quality, scale: pace.scale, fps: running ? r1(1000 / (times.reduce((a, b) => a + b, 0) / times.length || 1)) : null, speed: r1(f.speed), pos: f.pos.toArray().map(r1), skim: r1(Math.min(f.skim, 9999)), boost: r1(f.boost * 100) / 100, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs?.length }; },
  gpu() { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  // The clock is read here, not taken from the frame's own time stamp: a frame of 17 ms gets stamps 33 and 0 ms apart, which looks like a dropped frame and is none.
  // Plays from..to in real time and records every frame interval. Uncapped Chrome gives true cost; gl.finish keeps the GPU honest.
  async measure(from, to) {
    run(false); fixedCam = null; ctx.autoplay = true; reset(); while (ctx.time < from) simulate(1 / 60);
    const g = renderer.getContext(), px = new Uint8Array(4), dts = [], at = []; let prev = 0; const p0 = renderer.info.programs?.length;
    await new Promise(done => { const f = () => { const now = performance.now(); if (prev) { dts.push(now - prev); at.push(ctx.time); } prev = now; if (ctx.time >= to) return done(); simulate(Math.min(dts.at(-1) || 16.7, 50) / 1000); draw(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const buckets = {}; dts.forEach((d, i) => { const k = Math.floor(at[i] / 3) * 3; (buckets[k] ||= []).push(d); });
    const worst = dts.map((d, i) => [r1(d), r1(at[i])]).sort((a, b) => b[0] - a[0]).slice(0, 6);
    return { frames: dts.length, meanFps: r1(1000 * dts.length / dts.reduce((a, b) => a + b, 0)), ms: { median: r1(pct(dts, .5)), p95: r1(pct(dts, .95)), p99: r1(pct(dts, .99)), max: r1(Math.max(...dts)) }, over16_7: dts.filter(d => d > 17.2).length, worst_ms_at_s: worst, newProgramsDuringPlay: renderer.info.programs?.length - p0, perThreeSeconds: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, { median: r1(pct(v, .5)), p95: r1(pct(v, .95)) }])) };
  },
};
async function boot() {
  const wings = { object: ctx.flight.object, async build() { await ctx.flight.build(); ctx.glider = await buildGlider(ctx); ctx.flight.object.add(ctx.glider.object); } };
  // Each part: its share of the wait, the words, what to bring up to date before it is drawn for the first time, and from which point of its own
  // build() on it asks the graphics card for no more answers. From there on the card can finish the materials of the parts before it, unnoticed.
  const jobs = [[0.10, 'Folding wings', wings], [0.30, 'Gathering clouds', ctx.env, () => ctx.glider.update(1 / 60, ctx.flight)], [0.30, 'Waking something old', ctx.creature, () => ctx.creature.update(0), 0.6], [0.10, 'Raising spray', ctx.fx, null, 0]];
  let done = 0; const work = f => new Promise(r => setTimeout(r)).then(f); ctx.ui.build(); await first.breathe();
  for (const [share, text, part, look, calm = 2] of jobs) {
    ctx.ui.progress(done, text); await work(() => part.build(f => { ctx.ui.progress(done + share * f, text); if (f >= calm) first.now(); first.seek(part.object); })); done += share;
    if (part.object) ctx.scene.add(part.object); if (look) first.note(() => { look(); draw(); }); await first.breathe();
  }
  ctx.ui.progress(done, 'Almost there'); addEventListener('resize', onResize); resize();
  // Compile and draw everything once before play, so nothing compiles in the air.
  // Everything is drawn at full, also what would skip itself from here (no instances in view, an empty draw range, hidden until a hard turn):
  // the graphics card only finishes building a material at its first real draw, and in the air that is a stop of a tenth of a second.
  const all = first.play(() => {
    reset(); simulate(1 / 60); const kept = [];
    ctx.scene.traverse(o => { if (!o.isMesh && !o.isPoints && !o.isLine) return; const g = o.geometry, own = Object.hasOwn(o, 'onBeforeRender'); kept.push([o, o.frustumCulled, o.visible, own ? o.onBeforeRender : null, g.instanceCount, g.drawRange.start, g.drawRange.count]); o.frustumCulled = false; o.visible = true; if (own) o.onBeforeRender = () => {}; if (g.instanceCount === 0) g.instanceCount = 1; g.setDrawRange(0, Infinity); });
    draw(); draw();
    for (const [o, culled, seen, hook, n, start, count] of kept.reverse()) { o.frustumCulled = culled; o.visible = seen; if (hook) o.onBeforeRender = hook; if (n === 0) o.geometry.instanceCount = 0; o.geometry.setDrawRange(start, count); }
  }, f => ctx.ui.progress(done + 0.12 * f, 'Almost there'));
  // Fly to 20 s without drawing, past the moments the creature looks for its first leap, lays it (13.4 s; 18.3 s in a later way of moving) and
  // first leans away from the player (19.4 s): the first time each costs 5 to 10 ms more than later, and that would be one long frame in the air.
  reset(); for (const h = 1 / 60; ctx.time < 20;) { ctx.time += h; ctx.autopilot.step(h); ctx.director.step(h); ctx.creature.step(h); ctx.flight.step(h); }
  await all; first.end(); reset(); ctx.ui.progress(0.97, 'Almost there'); ctx.ui.ready(); SH.isReady = true; if (!TEST) { ctx.autoplay = true; run(true); }
}
boot().catch(e => { console.error(e); ctx.ui.failed('Slowheart could not start: ' + e.message); });
